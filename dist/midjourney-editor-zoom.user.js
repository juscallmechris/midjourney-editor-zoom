// ==UserScript==
// @name         Midjourney Editor Zoom
// @version      1.0.0
// @description  Deep zoom (up to 1600%) and pan for Midjourney's image editor, so you can mask and erase fine details.
// @match        https://www.midjourney.com/*
// @match        https://midjourney.com/*
// @match        https://alpha.midjourney.com/*
// @run-at       document-idle
// @inject-into  page
// @grant        none
// @updateURL    https://raw.githubusercontent.com/juscallmechris/midjourney-editor-zoom/main/dist/midjourney-editor-zoom.meta.js
// @downloadURL  https://raw.githubusercontent.com/juscallmechris/midjourney-editor-zoom/main/dist/midjourney-editor-zoom.user.js
// ==/UserScript==

// Midjourney Editor Zoom: deep zoom and pan for the image editor on midjourney.com.
// It only changes how the editor is shown in your own browser. It sends nothing and submits nothing.
(function () {
  'use strict';
  if (window.__mjZoomLoaded) return;
  window.__mjZoomLoaded = true;

  var VERSION = '1.0.0';
  var MIN = 1, MAX = 16, STEP = 1.25;
  var MIN_CANVAS_AREA = 120000; // ignore thumbnails and small canvases

  var stage = null;   // element that gets scaled (holds the image and mask layers)
  var clip = null;    // editor area that clips the zoomed image
  var clipOld = null; // clip's original inline overflow
  var s = 1, tx = 0, ty = 0;
  var spaceDown = false, pan = null;
  var bar, pct;

  // ---------- finding the editor ----------
  function visible(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    var cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return null;
    return r;
  }
  function area(r) { return Math.max(0, r.width) * Math.max(0, r.height); }
  function overlap(a, b) {
    var w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    var h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 ? w * h : 0;
  }
  function findEditor() {
    var best = null, bestA = 0, bestR = null;
    var canvases = document.querySelectorAll('canvas');
    for (var i = 0; i < canvases.length; i++) {
      if (bar && bar.contains(canvases[i])) continue;
      var r = visible(canvases[i]);
      if (!r) continue;
      var a = area(r);
      // Skip full-page background canvases (animated backdrops etc.).
      if (a > 0.85 * innerWidth * innerHeight) continue;
      if (a > bestA) { best = canvases[i]; bestA = a; bestR = r; }
    }
    if (!best || bestA < MIN_CANVAS_AREA) return null;

    // All image/canvas layers stacked over the main canvas belong to the editor stage.
    var layers = [best];
    var media = document.querySelectorAll('canvas, img, video, svg');
    for (var j = 0; j < media.length; j++) {
      var m = media[j];
      if (m === best) continue;
      var mr = visible(m);
      if (!mr) continue;
      var ov = overlap(mr, bestR);
      if (ov > 0.5 * area(mr) && area(mr) > 0.25 * bestA) layers.push(m);
    }
    var union = bestR.width * bestR.height;
    layers.forEach(function (l) { union = Math.max(union, area(l.getBoundingClientRect())); });

    // Lowest common ancestor of the layers; if that turns out to be a big page container,
    // fall back to the highest ancestor of the main canvas that is still about the image's size.
    var lca = best.parentElement;
    while (lca && !layers.every(function (l) { return lca.contains(l); })) lca = lca.parentElement;
    var st = lca;
    if (!st || st === document.body || area(st.getBoundingClientRect()) > 2 * union) {
      st = best;
      var p = best.parentElement;
      while (p && p !== document.body && area(p.getBoundingClientRect()) <= 1.3 * union) { st = p; p = p.parentElement; }
    }

    // Clip area: the nearest ancestor clearly bigger than the stage (the editor workspace).
    var sa = area(st.getBoundingClientRect());
    var c = st.parentElement;
    while (c && c !== document.body && area(c.getBoundingClientRect()) < 1.15 * sa) c = c.parentElement;
    if (!c || c === document.body || c === document.documentElement) c = st.parentElement;
    return { stage: st, clip: c };
  }

  // ---------- applying the zoom ----------
  function apply() {
    if (!stage) return;
    if (s === 1 && tx === 0 && ty === 0) {
      stage.style.removeProperty('translate');
      stage.style.removeProperty('scale');
    } else {
      // Separate translate/scale properties, so the site's own `transform` is left alone.
      stage.style.setProperty('translate', tx + 'px ' + ty + 'px', 'important');
      stage.style.setProperty('scale', String(s), 'important');
    }
    if (clip) {
      if (s > 1) {
        if (clipOld === null) clipOld = clip.style.overflow || '';
        clip.style.setProperty('overflow', 'hidden', 'important');
      } else if (clipOld !== null) {
        clip.style.overflow = clipOld;
        clipOld = null;
      }
    }
    if (pct) pct.textContent = Math.round(s * 100) + '%';
  }

  function zoomAt(newS, cx, cy) {
    if (!stage) return;
    newS = Math.min(MAX, Math.max(MIN, newS));
    if (newS === 1) { reset(); return; }
    var r = stage.getBoundingClientRect();
    if (cx == null) { var c = clipRect(); cx = c.left + c.width / 2; cy = c.top + c.height / 2; }
    var fx = (cx - r.left) / r.width, fy = (cy - r.top) / r.height;
    s = newS;
    apply();
    // Measure, then shift so the spot under the cursor stays put (works with any transform-origin).
    var n = stage.getBoundingClientRect();
    tx += (cx - fx * n.width) - n.left;
    ty += (cy - fy * n.height) - n.top;
    clampPan();
    apply();
  }

  function clipRect() { return (clip || stage).getBoundingClientRect(); }

  function clampPan() {
    // Keep the zoomed image covering the editor area as long as it is big enough to.
    var c = clipRect();
    var r = stage.getBoundingClientRect();
    var dx = 0, dy = 0;
    if (r.width >= c.width) {
      if (r.left > c.left) dx = c.left - r.left;
      else if (r.right < c.right) dx = c.right - r.right;
    }
    if (r.height >= c.height) {
      if (r.top > c.top) dy = c.top - r.top;
      else if (r.bottom < c.bottom) dy = c.bottom - r.bottom;
    }
    tx += dx; ty += dy;
  }

  function reset() {
    s = 1; tx = 0; ty = 0;
    apply();
  }

  function detach() {
    if (stage) reset();
    stage = null; clip = null; clipOld = null;
    pan = null;
    if (bar) bar.hidden = true;
  }

  // ---------- toolbar ----------
  function btn(label, title, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn(); });
    return b;
  }
  function buildBar() {
    var css = document.createElement('style');
    css.textContent =
      '#mjz-bar{position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:4px;' +
      'padding:6px;border-radius:12px;background:rgba(20,20,24,.92);color:#fff;font:13px/1 system-ui,sans-serif;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.35);user-select:none}' +
      '#mjz-bar[hidden]{display:none!important}' +
      '#mjz-bar button{all:unset;cursor:pointer;min-width:30px;height:30px;padding:0 8px;border-radius:8px;' +
      'text-align:center;line-height:30px;background:rgba(255,255,255,.08);box-sizing:border-box}' +
      '#mjz-bar button:hover{background:rgba(255,255,255,.2)}' +
      '#mjz-bar .mjz-pct{min-width:52px;text-align:center;font-variant-numeric:tabular-nums}' +
      '#mjz-bar .mjz-help{font-size:12px;opacity:.75;padding:0 4px}' +
      '.mjz-grab,.mjz-grab *{cursor:grab!important}.mjz-grabbing,.mjz-grabbing *{cursor:grabbing!important}';
    document.documentElement.appendChild(css);

    bar = document.createElement('div');
    bar.id = 'mjz-bar';
    bar.hidden = true;
    pct = document.createElement('span');
    pct.className = 'mjz-pct';
    pct.textContent = '100%';
    var help = document.createElement('span');
    help.className = 'mjz-help';
    help.textContent = 'Wheel: zoom · Space+drag: move';
    bar.append(
      btn('−', 'Zoom out ( - )', function () { zoomAt(s / STEP); }),
      pct,
      btn('+', 'Zoom in ( + )', function () { zoomAt(s * STEP); }),
      btn('Fit', 'Back to normal size ( 0 )', reset),
      help
    );
    pct.title = 'Click for 400%';
    pct.style.cursor = 'pointer';
    pct.addEventListener('click', function (e) { e.stopPropagation(); zoomAt(s === 4 ? 1 : 4); });
    document.documentElement.appendChild(bar);
  }

  // ---------- input ----------
  function typing(e) {
    var t = e.target;
    return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  }
  function overEditor(e) {
    if (!stage) return false;
    var c = clipRect();
    return e.clientX >= c.left && e.clientX <= c.right && e.clientY >= c.top && e.clientY <= c.bottom &&
      !(bar && bar.contains(e.target));
  }
  function block(e) { e.preventDefault(); e.stopImmediatePropagation(); }

  window.addEventListener('wheel', function (e) {
    if (!overEditor(e)) return;
    block(e);
    // Trackpads send many small deltas; mouse wheels send big ones.
    var d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    var f = Math.pow(1.0018, -d);
    f = Math.min(1.6, Math.max(1 / 1.6, f));
    zoomAt(s * f, e.clientX, e.clientY);
  }, { capture: true, passive: false });

  window.addEventListener('keydown', function (e) {
    if (!stage || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      if (!spaceDown) { spaceDown = true; document.documentElement.classList.add('mjz-grab'); }
      block(e);
    } else if (e.key === '+' || e.key === '=') { block(e); zoomAt(s * STEP); }
    else if (e.key === '-' || e.key === '_') { block(e); zoomAt(s / STEP); }
    else if (e.key === '0') { block(e); reset(); }
  }, true);
  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space' && spaceDown) {
      spaceDown = false;
      document.documentElement.classList.remove('mjz-grab');
      if (!typing(e)) block(e);
    }
  }, true);
  window.addEventListener('blur', function () {
    spaceDown = false; pan = null;
    document.documentElement.classList.remove('mjz-grab', 'mjz-grabbing');
  });

  // Panning: Space + drag, or drag with the middle mouse button.
  // While panning, the site never sees the pointer, so nothing gets painted.
  function onDown(e) {
    if (!overEditor(e)) return;
    if (!(spaceDown || e.button === 1)) return;
    block(e);
    if (e.type === 'pointerdown' || (e.type === 'mousedown' && !pan)) {
      pan = { x: e.clientX, y: e.clientY, tx: tx, ty: ty };
      document.documentElement.classList.add('mjz-grabbing');
    }
  }
  function onMove(e) {
    if (!pan) return;
    block(e);
    tx = pan.tx + (e.clientX - pan.x);
    ty = pan.ty + (e.clientY - pan.y);
    clampPan();
    apply();
  }
  function onUp(e) {
    if (!pan) return;
    block(e);
    if (e.type === 'pointerup' || e.type === 'pointercancel' || e.type === 'mouseup') {
      pan = null;
      document.documentElement.classList.remove('mjz-grabbing');
    }
  }
  ['pointerdown', 'mousedown'].forEach(function (t) { window.addEventListener(t, onDown, true); });
  ['pointermove', 'mousemove'].forEach(function (t) { window.addEventListener(t, onMove, true); });
  ['pointerup', 'pointercancel', 'mouseup'].forEach(function (t) { window.addEventListener(t, onUp, true); });
  window.addEventListener('auxclick', function (e) { if (e.button === 1 && overEditor(e)) block(e); }, true);
  window.addEventListener('click', function (e) { if (spaceDown && overEditor(e)) block(e); }, true);

  // ---------- keep up with the page ----------
  function tick() {
    if (stage && (!stage.isConnected || !visible(stage))) detach();
    if (!stage) {
      var found = findEditor();
      if (found) {
        stage = found.stage; clip = found.clip; s = 1; tx = 0; ty = 0;
        bar.hidden = false;
        apply();
      }
    } else if (s !== 1 && stage.style.getPropertyValue('scale') !== String(s)) {
      apply(); // the site rewrote the element's style; put the zoom back
    }
  }

  function start() {
    buildBar();
    tick();
    setInterval(tick, 700);
    window.addEventListener('resize', function () { if (stage && s > 1) { clampPan(); apply(); } });
    console.log('[Midjourney Editor Zoom] v' + VERSION + ' loaded');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  // For testing and troubleshooting from the console.
  window.__mjZoom = { version: VERSION, state: function () { return { s: s, tx: tx, ty: ty, stage: stage, clip: clip }; }, zoomAt: zoomAt, reset: reset };
})();
