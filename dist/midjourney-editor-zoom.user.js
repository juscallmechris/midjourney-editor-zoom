// ==UserScript==
// @name         Midjourney Editor Zoom
// @version      1.3.0
// @description  Deep zoom (up to 1600%) and pan for Midjourney's image editor, plus pinch-to-zoom on iPad, so you can mask and erase fine details.
// @match        https://www.midjourney.com/*
// @match        https://midjourney.com/*
// @match        https://alpha.midjourney.com/*
// @run-at       document-idle
// @inject-into  content
// @noframes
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

  var VERSION = '1.3.0';
  var MIN = 1, MAX = 16, STEP = 1.25;
  var MIN_CANVAS_AREA = 120000; // ignore thumbnails and small canvases

  var stage = null;   // element that gets scaled (holds the image and mask layers)
  var clip = null;    // editor area that clips the zoomed image
  var clipOld = null; // clip's original inline overflow
  var s = 1, tx = 0, ty = 0;
  var spaceDown = false, pan = null;
  var bar, pct, fingerBtn, info, statusBtn;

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
  function editorPage() {
    // /jobs/... is the image view with the Edit panel; /edit is the editor itself.
    return /^\/(jobs|edit)(\/|$)|edit/i.test(location.pathname);
  }
  // A canvas (e.g. the selection mask) showed up over the editor but outside what we zoom.
  function strayCanvas() {
    var c = clipRect(), cs = document.querySelectorAll('canvas');
    for (var i = 0; i < cs.length; i++) {
      if (stage.contains(cs[i]) || (bar && bar.contains(cs[i]))) continue;
      var r = visible(cs[i]);
      if (r && area(r) >= MIN_CANVAS_AREA && overlap(r, c) > 0.5 * area(r) &&
          getComputedStyle(cs[i]).pointerEvents !== 'none') return true;
    }
    return false;
  }
  function findEditor() {
    var best = null, bestA = 0, bestR = null;
    var canvases = document.querySelectorAll('canvas');
    for (var i = 0; i < canvases.length; i++) {
      if (bar && bar.contains(canvases[i])) continue;
      var r = visible(canvases[i]);
      if (!r) continue;
      var a = area(r);
      // Skip decorative canvases you can't interact with (animated page backdrops etc.).
      if (getComputedStyle(canvases[i]).pointerEvents === 'none') continue;
      if (a > bestA) { best = canvases[i]; bestA = a; bestR = r; }
    }
    if ((!best || bestA < MIN_CANVAS_AREA) && editorPage()) {
      // Midjourney's editor shows the photo as a plain <img> until you start selecting;
      // on editor pages, zoom the largest photo too.
      best = null; bestA = 0;
      var imgs = document.querySelectorAll('img');
      for (var k = 0; k < imgs.length; k++) {
        var ir = visible(imgs[k]);
        if (!ir) continue;
        var ia = area(ir);
        if (ia > bestA) { best = imgs[k]; bestA = ia; bestR = ir; }
      }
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
    // Don't let the image be dragged away: it always stays over the middle of the editor area.
    // (Looser than "always cover the area", so zooming in near an edge keeps that spot under the cursor.)
    var c = clipRect();
    var r = stage.getBoundingClientRect();
    var mx = c.left + c.width / 2, my = c.top + c.height / 2;
    if (r.left > mx) tx -= r.left - mx; else if (r.right < mx) tx += mx - r.right;
    if (r.top > my) ty -= r.top - my; else if (r.bottom < my) ty += my - r.bottom;
  }

  function reset() {
    s = 1; tx = 0; ty = 0;
    apply();
  }

  function detach() {
    if (stage) reset();
    stage = null; clip = null; clipOld = null;
    pan = null;
    setIdle(true);
  }

  // When no editor is found, the toolbar shrinks to one status button. Tapping it lists
  // what the script sees on the page, so a screenshot tells us why the editor wasn't found.
  function setIdle(idle) {
    if (!bar) return;
    bar.classList.toggle('mjz-idle', idle);
    if (!idle && info) info.hidden = true;
  }
  function report() {
    var lines = ['Midjourney Editor Zoom v' + VERSION, 'Page: ' + location.pathname,
      'Screen: ' + innerWidth + '×' + innerHeight + ', touch: ' + (navigator.maxTouchPoints || 0)];
    var cs = document.querySelectorAll('canvas');
    lines.push('Canvases: ' + cs.length);
    for (var i = 0; i < cs.length && i < 8; i++) {
      var r = cs[i].getBoundingClientRect(), st = getComputedStyle(cs[i]);
      lines.push(' • ' + Math.round(r.width) + '×' + Math.round(r.height) + ' at ' + Math.round(r.left) + ',' + Math.round(r.top) +
        (st.pointerEvents === 'none' ? ', no touch' : '') + (st.display === 'none' || st.visibility === 'hidden' ? ', hidden' : ''));
    }
    var big = 0, imgs = document.querySelectorAll('img');
    for (var j = 0; j < imgs.length; j++) { var ir = imgs[j].getBoundingClientRect(); if (ir.width * ir.height > MIN_CANVAS_AREA) big++; }
    lines.push('Large images: ' + big + ' of ' + imgs.length + ', editor page: ' + (editorPage() ? 'yes' : 'no'));
    return lines.join('\n');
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
      '#mjz-bar .mjz-touch{display:none}' +
      '#mjz-bar .mjz-status{display:none}#mjz-bar.mjz-idle>*{display:none!important}' +
      '#mjz-bar.mjz-idle>.mjz-status{display:inline-block!important;opacity:.7;font-size:12px}' +
      '#mjz-info{position:fixed;right:12px;bottom:70px;z-index:2147483647;max-width:min(420px,90vw);white-space:pre-wrap;' +
      'padding:12px;border-radius:12px;background:rgba(20,20,24,.95);color:#fff;font:12px/1.5 ui-monospace,monospace}' +
      '#mjz-info[hidden]{display:none!important}' +
      '@media (pointer:coarse){#mjz-bar{gap:6px;padding:8px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom))}' +
      '#mjz-bar button{min-width:44px;height:44px;line-height:44px;font-size:16px}' +
      '#mjz-bar .mjz-touch{display:inline-block}#mjz-bar .mjz-mouse{display:none}}' +
      '.mjz-grab,.mjz-grab *{cursor:grab!important}.mjz-grabbing,.mjz-grabbing *{cursor:grabbing!important}';
    document.documentElement.appendChild(css);

    bar = document.createElement('div');
    bar.id = 'mjz-bar';
    bar.className = 'mjz-idle';
    pct = document.createElement('span');
    pct.className = 'mjz-pct';
    pct.textContent = '100%';
    var help = document.createElement('span');
    help.className = 'mjz-help';
    help.textContent = 'Wheel: zoom · Space+drag: move';
    help.classList.add('mjz-mouse');
    fingerBtn = btn('', 'What one finger does on the image', function () { setFingerMove(!fingerMove); });
    fingerBtn.classList.add('mjz-touch');
    setFingerMove(fingerMove);
    statusBtn = btn('Zoom: no editor found', 'Tap to see what the zoom script sees on this page', function () {
      info.hidden = !info.hidden;
      if (!info.hidden) info.textContent = report();
    });
    statusBtn.classList.add('mjz-status');
    info = document.createElement('div');
    info.id = 'mjz-info';
    info.hidden = true;
    document.documentElement.appendChild(info);
    bar.append(
      statusBtn,
      btn('−', 'Zoom out ( - )', function () { zoomAt(s / STEP); }),
      pct,
      btn('+', 'Zoom in ( + )', function () { zoomAt(s * STEP); }),
      btn('Fit', 'Back to normal size ( 0 )', reset),
      fingerBtn,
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
    if (e.pointerType === 'touch' || !overEditor(e)) return;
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


  // ---------- touch (iPad / iPhone) ----------
  // Two fingers: pinch to zoom and drag to move. One finger keeps painting,
  // unless "Finger: move" is on (turned on by itself once an Apple Pencil is used),
  // in which case the Pencil paints and fingers only zoom and move.
  var fingerMove = false;
  try { fingerMove = localStorage.getItem('mjz-finger-move') === '1'; } catch (_) {}
  function setFingerMove(on) {
    fingerMove = on;
    try { localStorage.setItem('mjz-finger-move', on ? '1' : '0'); } catch (_) {}
    if (fingerBtn) {
      fingerBtn.textContent = on ? 'Finger: move' : 'Finger: paint';
      fingerBtn.title = on ? 'One finger moves the image; the Pencil paints. Tap to let fingers paint.'
        : 'One finger paints; two fingers zoom and move. Tap to make fingers move only.';
    }
  }

  var touches = new Map(); // pointerId -> {x, y, target}
  var gesture = null;      // {cx, cy, d} of the last frame while zooming/moving
  var endingSite = false;  // true while we hand the site its own pointerup
  var swallowed = new Set(); // touch pointers the site must not see anymore

  function centroid() {
    var x = 0, y = 0, n = 0, pts = [];
    touches.forEach(function (t) { x += t.x; y += t.y; n++; pts.push(t); });
    var d = n >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    return { cx: x / n, cy: y / n, d: d };
  }
  function endSitePointer(id, t) {
    // The first finger already reached the editor as a brush stroke; end it there.
    endingSite = true;
    try {
      t.target.dispatchEvent(new PointerEvent('pointerup', {
        pointerId: id, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true,
        clientX: t.x, clientY: t.y, button: 0, buttons: 0
      }));
    } catch (_) {}
    endingSite = false;
  }
  function startGesture() {
    gesture = centroid();
    touches.forEach(function (t, id) {
      if (!swallowed.has(id)) { endSitePointer(id, t); swallowed.add(id); }
    });
  }

  window.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'pen' && !fingerMove && stage && overEditor(e)) setFingerMove(true);
    if (e.pointerType !== 'touch' || !stage) return;
    if (!gesture && !overEditor(e)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, target: e.target });
    if (gesture || fingerMove || touches.size >= 2) {
      block(e);
      swallowed.add(e.pointerId);
      startGesture();
    }
  }, true);

  window.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return;
    var t = touches.get(e.pointerId);
    t.x = e.clientX; t.y = e.clientY;
    if (!gesture) return;
    block(e);
    var c = centroid();
    if (gesture.d > 0 && c.d > 0) zoomAt(s * (c.d / gesture.d), gesture.cx, gesture.cy);
    if (stage && s > 1) {
      tx += c.cx - gesture.cx; ty += c.cy - gesture.cy;
      clampPan(); apply();
    }
    gesture = c;
  }, true);

  function touchEnd(e) {
    if (e.pointerType !== 'touch' || endingSite) return;
    var was = swallowed.has(e.pointerId);
    touches.delete(e.pointerId);
    swallowed.delete(e.pointerId);
    if (was) block(e);
    if (touches.size === 0) gesture = null;
    else if (gesture) gesture = centroid(); // a finger lifted: keep going without a jump
  }
  window.addEventListener('pointerup', touchEnd, true);
  window.addEventListener('pointercancel', touchEnd, true);

  // Keep the site's own touch handlers and Safari's page zoom out of the way during a gesture.
  function touchBlock(e) {
    if (!stage || (bar && bar.contains(e.target))) return;
    var multi = e.touches && e.touches.length >= 2;
    if (gesture || multi || (fingerMove && e.type === 'touchstart' && overEditor(e.touches[0]))) block(e);
  }
  ['touchstart', 'touchmove'].forEach(function (t) {
    window.addEventListener(t, touchBlock, { capture: true, passive: false });
  });
  window.addEventListener('touchend', function (e) { if (gesture || swallowed.size) block(e); }, true);
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (t) {
    window.addEventListener(t, function (e) { if (stage) e.preventDefault(); }, { capture: true, passive: false });
  });

  // ---------- keep up with the page ----------
  function tick() {
    if (stage && (!stage.isConnected || !visible(stage))) detach();
    if (!stage) {
      var found = findEditor();
      if (found) {
        stage = found.stage; clip = found.clip; s = 1; tx = 0; ty = 0;
        setIdle(false);
        apply();
      }
    } else if (s === 1) {
      // Not zoomed: follow the editor as it changes (e.g. photo -> selection canvas).
      var f = findEditor();
      if (f && (f.stage !== stage || f.clip !== clip)) { stage = f.stage; clip = f.clip; apply(); }
    } else if (strayCanvas()) {
      // A new layer (e.g. the selection mask) appeared outside the zoomed part. Re-detect so it
      // zooms together with the photo, and keep the same zoom level and spot.
      var c = clipRect(), r = stage.getBoundingClientRect();
      var cx = c.left + c.width / 2, cy = c.top + c.height / 2;
      var fx = (cx - r.left) / r.width, fy = (cy - r.top) / r.height, keep = s;
      reset();
      tick();
      if (stage) {
        var r2 = stage.getBoundingClientRect();
        var px = r2.left + fx * r2.width, py = r2.top + fy * r2.height;
        zoomAt(keep, px, py);
        tx += cx - px; ty += cy - py;
        clampPan(); apply();
      }
    } else if (stage.style.getPropertyValue('scale') !== String(s)) {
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
