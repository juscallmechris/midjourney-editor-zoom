// ==UserScript==
// @name         Midjourney Editor Zoom
// @version      1.8.0
// @description  Deep zoom (up to 1600%) and pan for Midjourney's image editor, plus pinch-to-zoom on iPad, so you can mask and erase fine details.
// @match        https://www.midjourney.com/*
// @match        https://midjourney.com/*
// @match        https://alpha.midjourney.com/*
// @run-at       document-idle
// @inject-into  content
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      raw.githubusercontent.com
// @updateURL    https://raw.githubusercontent.com/juscallmechris/midjourney-editor-zoom/main/dist/midjourney-editor-zoom.meta.js
// @downloadURL  https://raw.githubusercontent.com/juscallmechris/midjourney-editor-zoom/main/dist/midjourney-editor-zoom.user.js
// ==/UserScript==

// Midjourney Editor Zoom: deep zoom and pan for the image editor on midjourney.com.
// It only changes how the editor is shown in your own browser. It sends nothing and submits nothing.
(function () {
  'use strict';
  if (window.__mjZoomLoaded) return;
  window.__mjZoomLoaded = true;

  var VERSION = '1.8.0';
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
    if (!stage.hasAttribute('data-mjz-stage')) {
      document.querySelectorAll('[data-mjz-stage]').forEach(function (el) { el.removeAttribute('data-mjz-stage'); });
      stage.setAttribute('data-mjz-stage', '');
    }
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
    if (s <= 1) mapSrc = '';
    updateMap();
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
      // No magnifying-glass cursor over the photo (zooming is Ctrl + wheel now). Canvases keep the brush cursor.
      '[data-mjz-stage] img,img[data-mjz-stage],[data-mjz-stage] a,[data-mjz-stage] div{cursor:default!important}' +
      'html.mjz-grab,html.mjz-grab *{cursor:grab!important}html.mjz-grabbing,html.mjz-grabbing *{cursor:grabbing!important}';
    document.documentElement.appendChild(css);

    bar = document.createElement('div');
    bar.id = 'mjz-bar';
    bar.className = 'mjz-idle';
    pct = document.createElement('span');
    pct.className = 'mjz-pct';
    pct.textContent = '100%';
    var help = document.createElement('span');
    help.className = 'mjz-help';
    help.textContent = 'Ctrl+wheel: zoom · Space+drag: move';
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
    buildExtras();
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
      !(e.target && ours(e.target));
  }
  function block(e) { e.preventDefault(); e.stopImmediatePropagation(); }

  window.addEventListener('wheel', function (e) {
    // Ctrl + wheel (or a trackpad pinch, which Chrome reports as Ctrl + wheel) zooms the photo.
    // A plain wheel is left to Midjourney.
    if (!overEditor(e)) return;
    if (!(e.ctrlKey || e.metaKey)) {
      // Plain wheel over the photo: keep Midjourney from grabbing it, so the page scrolls normally.
      e.stopImmediatePropagation();
      return;
    }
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
  // Mouse side (thumb) buttons: while zoomed in over the photo, double-press either one to go back
  // to normal size. Single presses there are held back so they don't leave the page by accident.
  var lastSide = 0, sideHeld = false;
  ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'auxclick'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (e.button !== 3 && e.button !== 4) return;
      var down = type === 'pointerdown' || type === 'mousedown';
      // Once a press started while zoomed, hold back the rest of it too (even after Fit),
      // or its release would still go "back" a page.
      if (!(sideHeld && !down) && (!stage || s <= 1 || !overEditor(e))) return;
      block(e);
      if (type === 'auxclick') sideHeld = false;
      if (type !== 'pointerdown') return;
      sideHeld = true;
      var now = Date.now();
      if (now - lastSide < 450) { lastSide = 0; reset(); } else lastSide = now;
    }, true);
  });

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
    // pointercancel first, so editors that drop cancelled strokes don't leave a dot.
    ['pointercancel', 'pointerup'].forEach(function (type) {
      try {
        t.target.dispatchEvent(new PointerEvent(type, {
          pointerId: id, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true,
          clientX: t.x, clientY: t.y, button: 0, buttons: 0
        }));
      } catch (_) {}
    });
    endingSite = false;
  }
  var tap = null; // two-finger tap to undo: {t0, x, y, max, moved}
  function startGesture() {
    gesture = centroid();
    if (!tap) tap = { t0: Date.now(), x: gesture.cx, y: gesture.cy, d: gesture.d, max: 0, moved: false };
    tap.max = Math.max(tap.max, touches.size);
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
    if (tap && (Math.hypot(c.cx - tap.x, c.cy - tap.y) > 10 || (tap.d && Math.abs(c.d - tap.d) > 12))) tap.moved = true;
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
    if (touches.size === 0) {
      if (tap && tap.max === 2 && !tap.moved && Date.now() - tap.t0 < 350) undo();
      gesture = null; tap = null;
    }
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

  // =====================================================================
  // ---------- extras: brush size, compare, undo/redo, saved prompts, full screen, mini-map ----------
  // These work by finding Midjourney's own controls on the page. If one can't be found,
  // its button is greyed out, and hovering/long-pressing it says so.

  function isVisible(el) { return !!(el && el.isConnected && visible(el)); }
  function labelOf(el) {
    return ((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '') + ' ' +
      (el.textContent || '')).trim().toLowerCase();
  }
  function ours(el) { return !!(el.closest && el.closest('#mjz-bar,#mjz-prompts,#mjz-map,#mjz-info')); }

  // --- brush size ---
  function findBrushSlider() {
    var cands = [].slice.call(document.querySelectorAll('input[type=range],[role=slider]'))
      .filter(function (el) { return !ours(el) && isVisible(el); });
    if (!cands.length) return null;
    for (var i = 0; i < cands.length; i++) {
      var p = cands[i], txt = '';
      for (var up = 0; up < 4 && p; up++, p = p.parentElement) txt += ' ' + labelOf(p);
      if (/brush|size/.test(txt)) return cands[i];
    }
    return cands.length === 1 ? cands[0] : null;
  }
  function sliderInfo(el) {
    if (el.tagName === 'INPUT') return { min: +el.min || 0, max: +(el.max || 100), val: +el.value, step: +el.step || 1 };
    return { min: +(el.getAttribute('aria-valuemin') || 0), max: +(el.getAttribute('aria-valuemax') || 100),
      val: +(el.getAttribute('aria-valuenow') || 0), step: 1 };
  }
  function setSlider(el, v) {
    var inf = sliderInfo(el);
    v = Math.min(inf.max, Math.max(inf.min, v));
    if (el.tagName === 'INPUT') {
      var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // Custom sliders (role=slider) follow the arrow keys.
      var n = Math.round(Math.abs(v - inf.val) / inf.step), key = v > inf.val ? 'ArrowRight' : 'ArrowLeft';
      for (var i = 0; i < n && i < 200; i++) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: key, code: key, bubbles: true, cancelable: true }));
      }
    }
  }
  function nudgeBrush(dir) {
    var el = findBrushSlider();
    if (!el) { flash(brushWrap, 'Open Select first: the brush size control appears there'); return; }
    var inf = sliderInfo(el);
    var step = Math.max(inf.step, Math.round((inf.max - inf.min) / 20 / inf.step) * inf.step);
    setSlider(el, inf.val + dir * step);
    syncBrush();
  }
  var brushWrap, brushRange;
  function syncBrush() {
    if (!brushWrap) return;
    var el = findBrushSlider();
    brushWrap.classList.toggle('mjz-off', !el);
    if (el && document.activeElement !== brushRange) {
      var inf = sliderInfo(el);
      brushRange.min = inf.min; brushRange.max = inf.max; brushRange.step = inf.step; brushRange.value = inf.val;
    }
  }

  // --- undo / redo ---
  function findButton(re, notRe) {
    var bs = document.querySelectorAll('button,[role=button]');
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (ours(b) || !isVisible(b)) continue;
      var l = labelOf(b);
      if (re.test(l) && !(notRe && notRe.test(l))) return b;
    }
    return null;
  }
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform) || /Macintosh/.test(navigator.userAgent);
  function sendKey(key, shift) {
    var opts = { key: key, code: 'Key' + key.toUpperCase(), bubbles: true, cancelable: true,
      shiftKey: !!shift, ctrlKey: !isMac, metaKey: isMac };
    var t = (stage && stage.querySelector('canvas')) || document.activeElement || document.body;
    t.dispatchEvent(new KeyboardEvent('keydown', opts));
    t.dispatchEvent(new KeyboardEvent('keyup', opts));
  }
  function undo() {
    var b = findButton(/\bundo\b/);
    if (b) b.click(); else sendKey('z');
  }
  function redo() {
    var b = findButton(/\bredo\b/);
    if (b) b.click(); else sendKey('z', true);
  }

  // --- before / after compare (hold) ---
  // Remembers the first photo shown on each job page as the "original". While held, it is laid
  // over the editor (and selection layers are hidden), so you see the before picture in place.
  var originals = {}, compareImg = null, hiddenLayers = [];
  function mainPhoto() {
    if (!stage) return null;
    var best = null, ba = 0, imgs = stage.querySelectorAll('img');
    if (stage.tagName === 'IMG') return stage;
    for (var i = 0; i < imgs.length; i++) { var a = area(imgs[i].getBoundingClientRect()); if (a > ba) { ba = a; best = imgs[i]; } }
    return best;
  }
  function jobKey() { var m = location.pathname.match(/\/jobs\/([^/?#]+)/); return m ? m[1] : location.pathname; }
  function rememberOriginal() {
    var p = mainPhoto();
    if (p && p.currentSrc && !originals[jobKey()]) originals[jobKey()] = p.currentSrc;
  }
  function compareOn() {
    if (!stage || compareImg) return;
    rememberOriginal();
    stage.querySelectorAll('canvas').forEach(function (c) { hiddenLayers.push([c, c.style.visibility]); c.style.visibility = 'hidden'; });
    var src = originals[jobKey()], p = mainPhoto();
    if (src && p && p.currentSrc !== src) {
      var r = p.getBoundingClientRect();
      compareImg = document.createElement('img');
      compareImg.src = src;
      compareImg.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;object-fit:' +
        (getComputedStyle(p).objectFit || 'fill') + ';left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
      // Keep the overlay inside the editor area.
      var c = clipRect();
      compareImg.style.clipPath = 'inset(' + Math.max(0, c.top - r.top) + 'px ' + Math.max(0, r.right - c.right) + 'px ' +
        Math.max(0, r.bottom - c.bottom) + 'px ' + Math.max(0, c.left - r.left) + 'px)';
      document.documentElement.appendChild(compareImg);
    } else {
      compareImg = document.createElement('span'); // nothing newer yet: just the selection is hidden
    }
    if (compareBtn) compareBtn.classList.add('mjz-on');
  }
  function compareOff() {
    hiddenLayers.forEach(function (h) { h[0].style.visibility = h[1]; });
    hiddenLayers = [];
    if (compareImg) { compareImg.remove(); compareImg = null; }
    if (compareBtn) compareBtn.classList.remove('mjz-on');
  }
  var compareBtn;
  function holdButton(label, title, on, off) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.title = title;
    var down = function (e) { e.preventDefault(); e.stopPropagation(); on(); };
    var up = function (e) { e.stopPropagation(); off(); };
    b.addEventListener('pointerdown', down);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { b.addEventListener(t, up); });
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    return b;
  }

  // --- full screen: hide Midjourney's left sidebar (and use the browser's full screen where allowed) ---
  var fullOn = false, hiddenNav = null;
  function findSidebar() {
    var links = document.querySelectorAll('a,button');
    for (var i = 0; i < links.length; i++) {
      if (ours(links[i]) || !/^\s*explore\s*$/i.test(links[i].textContent || '')) continue;
      var el = links[i], pick = null;
      while (el && el !== document.body) {
        var r = el.getBoundingClientRect();
        if (r.width > innerWidth * 0.35) break;
        if (r.height > innerHeight * 0.6) pick = el;
        el = el.parentElement;
      }
      if (pick) return pick;
    }
    return null;
  }
  function setFull(on) {
    fullOn = on;
    try { localStorage.setItem('mjz-full', on ? '1' : '0'); } catch (_) {}
    if (on) {
      var nav = findSidebar();
      if (nav && nav !== hiddenNav) { hiddenNav = nav; nav.style.setProperty('display', 'none', 'important'); }
      var de = document.documentElement, req = de.requestFullscreen || de.webkitRequestFullscreen;
      if (req && !(document.fullscreenElement || document.webkitFullscreenElement)) { try { var pr = req.call(de); if (pr && pr.catch) pr.catch(function () {}); } catch (_) {} }
    } else {
      if (hiddenNav) { hiddenNav.style.removeProperty('display'); hiddenNav = null; }
      var ex = document.exitFullscreen || document.webkitExitFullscreen;
      if (ex && (document.fullscreenElement || document.webkitFullscreenElement)) { try { var p2 = ex.call(document); if (p2 && p2.catch) p2.catch(function () {}); } catch (_) {} }
    }
    if (fullBtn) fullBtn.classList.toggle('mjz-on', on);
    if (stage && s > 1) setTimeout(function () { clampPan(); apply(); }, 50);
  }
  var fullBtn;

  // --- saved prompts (a row of chips above the "Describe changes" box) ---
  var prompts = [];
  try { prompts = JSON.parse(localStorage.getItem('mjz-prompts') || '[]'); } catch (_) {}
  var promptBar = null;
  function savePrompts() { try { localStorage.setItem('mjz-prompts', JSON.stringify(prompts)); } catch (_) {} }
  function findEditBox() {
    var tas = document.querySelectorAll('textarea,[contenteditable=true]');
    var fallback = null;
    for (var i = 0; i < tas.length; i++) {
      var t = tas[i];
      if (ours(t) || !isVisible(t)) continue;
      var ph = (t.getAttribute('placeholder') || t.getAttribute('aria-label') || '').toLowerCase();
      if (/describe|change|edit/.test(ph)) return t;
      if (!/imagine/.test(ph) && stage && t.getBoundingClientRect().left >= clipRect().right - 5) fallback = t;
    }
    return fallback;
  }
  function boxText(t) { return t.tagName === 'TEXTAREA' ? t.value : t.textContent; }
  function setBoxText(t, v) {
    t.focus();
    if (t.tagName === 'TEXTAREA') {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, v);
      t.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      document.execCommand('selectAll'); document.execCommand('insertText', false, v);
    }
  }
  function renderPrompts() {
    promptBar.textContent = '';
    var save = document.createElement('button');
    save.type = 'button'; save.className = 'mjz-save'; save.textContent = '☆ Save prompt';
    save.title = 'Save what is in the edit box for one-tap reuse';
    save.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var t = findEditBox(), v = t && boxText(t).trim();
      if (!v) { flash(save, 'Type a prompt in the edit box first'); return; }
      prompts = [v].concat(prompts.filter(function (p) { return p !== v; })).slice(0, 20);
      savePrompts(); renderPrompts();
    });
    promptBar.appendChild(save);
    prompts.forEach(function (p, i) {
      var chip = document.createElement('span');
      chip.className = 'mjz-chip';
      var use = document.createElement('button');
      use.type = 'button'; use.textContent = p.length > 40 ? p.slice(0, 38) + '…' : p; use.title = p;
      use.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); var t = findEditBox(); if (t) setBoxText(t, p); });
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'mjz-del'; del.textContent = '×'; del.title = 'Remove this saved prompt';
      del.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (confirm('Remove this saved prompt?\n\n' + p)) { prompts.splice(i, 1); savePrompts(); renderPrompts(); }
      });
      chip.append(use, del);
      promptBar.appendChild(chip);
    });
  }
  function placePrompts() {
    var t = stage && findEditBox();
    if (!t) { promptBar.hidden = true; return; }
    var r = t.getBoundingClientRect(), box = r;
    // Use the box's frame (the rounded panel around it) when it's just a little bigger than the text field.
    var pr = t.parentElement && t.parentElement.getBoundingClientRect();
    if (pr && pr.width >= r.width && pr.height < r.height * 3 + 80 && pr.top >= r.top - 80) box = pr;
    promptBar.hidden = false;
    promptBar.style.left = Math.max(4, box.left) + 'px';
    promptBar.style.width = Math.max(160, box.width) + 'px';
    promptBar.style.top = Math.max(4, box.top - promptBar.offsetHeight - 6) + 'px';
  }

  // --- mini-map ---
  var map, mapView;
  function mapSource() {
    var p = mainPhoto();
    if (p && p.currentSrc) return p.currentSrc;
    var c = stage && (stage.tagName === 'CANVAS' ? stage : stage.querySelector('canvas'));
    try { return c ? c.toDataURL('image/jpeg', 0.5) : ''; } catch (_) { return ''; }
  }
  var mapSrc = '';
  function updateMap() {
    if (!map) return;
    if (!stage || s <= 1) { map.hidden = true; return; }
    var c = clipRect(), r = stage.getBoundingClientRect();
    var src = mapSrc || (mapSrc = mapSource());
    var w = 140, h = Math.max(40, Math.round(w * r.height / r.width));
    map.hidden = false;
    map.style.width = w + 'px'; map.style.height = h + 'px';
    map.style.left = (c.left + 10) + 'px'; map.style.top = (c.top + 10) + 'px';
    map.style.backgroundImage = src ? 'url("' + src.replace(/"/g, '%22') + '")' : 'none';
    var x0 = Math.max(0, (c.left - r.left) / r.width), y0 = Math.max(0, (c.top - r.top) / r.height);
    var x1 = Math.min(1, (c.right - r.left) / r.width), y1 = Math.min(1, (c.bottom - r.top) / r.height);
    mapView.style.left = (x0 * w) + 'px'; mapView.style.top = (y0 * h) + 'px';
    mapView.style.width = Math.max(4, (x1 - x0) * w) + 'px'; mapView.style.height = Math.max(4, (y1 - y0) * h) + 'px';
  }
  function mapJump(e) {
    // Tap or drag on the mini-map to move there.
    var m = map.getBoundingClientRect(), r = stage.getBoundingClientRect(), c = clipRect();
    var fx = (e.clientX - m.left) / m.width, fy = (e.clientY - m.top) / m.height;
    tx += (c.left + c.width / 2) - (r.left + fx * r.width);
    ty += (c.top + c.height / 2) - (r.top + fy * r.height);
    clampPan(); apply();
  }

  // --- little helpers ---
  function flash(el, msg) {
    if (!el) return;
    var old = el.title; el.title = msg;
    var tip = document.createElement('div');
    tip.className = 'mjz-tip'; tip.textContent = msg;
    var r = el.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(innerWidth - 268, r.left)) + 'px';
    tip.style.top = Math.max(8, r.top - 44) + 'px';
    document.documentElement.appendChild(tip);
    setTimeout(function () { tip.remove(); el.title = old; }, 2200);
  }

  var EXTRA_CSS =
    '#mjz-bar{flex-wrap:wrap;max-width:min(560px,calc(100vw - 24px));justify-content:center}' +
    '#mjz-bar .mjz-sep{width:1px;height:22px;background:rgba(255,255,255,.18);margin:0 2px}' +
    '#mjz-bar .mjz-on{background:#e8533f!important}' +
    '#mjz-bar .mjz-brush{display:inline-flex;align-items:center;gap:4px}' +
    '#mjz-bar .mjz-brush input{width:90px;accent-color:#e8533f}' +
    '#mjz-bar .mjz-off{opacity:.4}' +
    '#mjz-bar.mjz-idle>.mjz-sep,#mjz-bar.mjz-idle>.mjz-brush{display:none!important}' +
    '#mjz-prompts{position:fixed;z-index:2147483646;display:flex;flex-wrap:wrap;gap:6px;max-height:84px;overflow:auto;' +
    'font:12px/1 system-ui,sans-serif}#mjz-prompts[hidden]{display:none!important}' +
    '#mjz-prompts button{all:unset;cursor:pointer;padding:7px 10px;border-radius:14px;background:rgba(40,40,46,.95);color:#fff;' +
    'box-shadow:0 1px 4px rgba(0,0,0,.4);white-space:nowrap}' +
    '#mjz-prompts .mjz-save{background:rgba(232,83,63,.9)}' +
    '#mjz-prompts .mjz-chip{display:inline-flex}#mjz-prompts .mjz-chip>button:first-child{border-radius:14px 0 0 14px;padding-right:6px}' +
    '#mjz-prompts .mjz-del{border-radius:0 14px 14px 0;padding-left:6px;opacity:.7}' +
    '#mjz-map{position:fixed;z-index:2147483646;background:#222 center/100% 100% no-repeat;border:1px solid rgba(255,255,255,.5);' +
    'border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.5);overflow:hidden;touch-action:none;cursor:pointer}' +
    '#mjz-map[hidden]{display:none!important}' +
    '#mjz-map>div{position:absolute;border:2px solid #e8533f;box-sizing:border-box;background:rgba(232,83,63,.15)}' +
    '.mjz-tip{position:fixed;z-index:2147483647;max-width:260px;padding:8px 10px;border-radius:8px;background:#000;color:#fff;font:12px/1.3 system-ui,sans-serif}' +
    '@media (pointer:coarse){#mjz-prompts button{padding:10px 12px;font-size:14px}#mjz-bar .mjz-brush input{width:120px}}';

  function buildExtras() {
    var st = document.createElement('style');
    st.textContent = EXTRA_CSS;
    document.documentElement.appendChild(st);

    var sep = function () { var d = document.createElement('span'); d.className = 'mjz-sep'; return d; };
    brushWrap = document.createElement('span');
    brushWrap.className = 'mjz-brush';
    brushWrap.title = 'Brush size ( [ and ] )';
    brushRange = document.createElement('input');
    brushRange.type = 'range';
    brushRange.addEventListener('input', function (e) {
      e.stopPropagation();
      var el = findBrushSlider();
      if (el) setSlider(el, +brushRange.value); else flash(brushWrap, 'Open Select first: the brush size control appears there');
    });
    ['pointerdown', 'mousedown', 'touchstart'].forEach(function (t) { brushRange.addEventListener(t, function (e) { e.stopPropagation(); }); });
    brushWrap.append(btn('◦', 'Smaller brush ( [ )', function () { nudgeBrush(-1); }), brushRange,
      btn('●', 'Bigger brush ( ] )', function () { nudgeBrush(1); }));

    compareBtn = holdButton('Before', 'Hold to see the original ( hold \\ )', compareOn, compareOff);
    fullBtn = btn('⛶', 'Full screen: hide the sidebar', function () { setFull(!fullOn); });

    bar.append(sep(), brushWrap, sep(),
      btn('↶', 'Undo', undo), btn('↷', 'Redo', redo),
      compareBtn, fullBtn);

    promptBar = document.createElement('div');
    promptBar.id = 'mjz-prompts';
    promptBar.hidden = true;
    renderPrompts();
    document.documentElement.appendChild(promptBar);

    map = document.createElement('div');
    map.id = 'mjz-map';
    map.hidden = true;
    mapView = document.createElement('div');
    map.appendChild(mapView);
    var dragging = false;
    map.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); dragging = true; try { map.setPointerCapture(e.pointerId); } catch (_) {} mapJump(e); });
    map.addEventListener('pointermove', function (e) { if (dragging) { e.stopPropagation(); mapJump(e); } });
    map.addEventListener('pointerup', function () { dragging = false; });
    document.documentElement.appendChild(map);

    try { if (localStorage.getItem('mjz-full') === '1') fullOn = true; } catch (_) {}
  }

  function extrasTick() {
    syncBrush();
    if (stage) rememberOriginal();
    placePrompts();
    if (fullOn && stage && (!hiddenNav || !hiddenNav.isConnected)) { hiddenNav = null; var nav = findSidebar(); if (nav) { hiddenNav = nav; nav.style.setProperty('display', 'none', 'important'); } }
    if (fullBtn) fullBtn.classList.toggle('mjz-on', fullOn);
  }

  // PC keys: [ ] brush size, hold \ to compare.
  window.addEventListener('keydown', function (e) {
    if (!stage || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '[') { block(e); nudgeBrush(-1); }
    else if (e.key === ']') { block(e); nudgeBrush(1); }
    else if (e.key === '\\') { block(e); if (!e.repeat) compareOn(); }
  }, true);
  window.addEventListener('keyup', function (e) { if (e.key === '\\') compareOff(); }, true);
  window.addEventListener('blur', compareOff);
  // =====================================================================

  // Keep the toolbar at the bottom middle of the photo area, so it doesn't cover Midjourney's panels.
  function positionBar() {
    if (!bar) return;
    if (!stage) { bar.style.left = ''; bar.style.right = ''; bar.style.bottom = ''; return; }
    var c = clipRect();
    var w = bar.offsetWidth;
    bar.style.right = 'auto';
    bar.style.left = Math.max(8, Math.min(innerWidth - w - 8, c.left + c.width / 2 - w / 2)) + 'px';
    bar.style.bottom = Math.max(8, innerHeight - c.bottom + 8) + 'px';
  }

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


  // ---------- update check ----------
  // Every 15 minutes (at most), compare with the newest version on GitHub. If there's a newer one,
  // show a small "Update" banner; clicking it opens the install page in Tampermonkey / Userscripts.
  var RAW = 'https://raw.githubusercontent.com/juscallmechris/midjourney-editor-zoom/main/dist/';
  function newer(a, b) {
    a = a.split('.').map(Number); b = b.split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
    return false;
  }
  function getText(url, cb) {
    var gm = (typeof GM !== 'undefined' && GM && GM.xmlHttpRequest) ? GM.xmlHttpRequest :
      (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);
    if (gm) {
      gm({ method: 'GET', url: url, onload: function (r) { if (r.status === 200) cb(r.responseText); } });
    } else {
      fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (x) { if (x) cb(x); }).catch(function () {});
    }
  }
  function showUpdate(v) {
    if (document.getElementById('mjz-update')) return;
    var a = document.createElement('a');
    a.id = 'mjz-update';
    a.href = RAW + 'midjourney-editor-zoom.user.js';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Midjourney Editor Zoom ' + v + ' is ready · Update';
    a.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;' +
      'border-radius:20px;background:#e8533f;color:#fff;font:600 13px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 16px rgba(0,0,0,.4)';
    a.addEventListener('click', function () { setTimeout(function () { a.remove(); }, 500); });
    document.documentElement.appendChild(a);
  }
  function checkUpdate() {
    var last = 0;
    try { last = +localStorage.getItem('mjz-update-check') || 0; } catch (_) {}
    if (Date.now() - last < 15 * 60 * 1000) {
      try { var known = localStorage.getItem('mjz-update-latest'); if (known && newer(known, VERSION)) showUpdate(known); } catch (_) {}
      return;
    }
    try { localStorage.setItem('mjz-update-check', String(Date.now())); } catch (_) {}
    getText(RAW + 'midjourney-editor-zoom.meta.js?t=' + Date.now(), function (txt) {
      var m = txt.match(/@version\s+([\d.]+)/);
      if (!m) return;
      try { localStorage.setItem('mjz-update-latest', m[1]); } catch (_) {}
      if (newer(m[1], VERSION)) showUpdate(m[1]);
    });
  }

  function fullTick() { tick(); extrasTick(); positionBar(); }

  function start() {
    buildBar();
    fullTick();
    setInterval(fullTick, 700);
    window.addEventListener('resize', function () { if (stage && s > 1) { clampPan(); apply(); } });
    console.log('[Midjourney Editor Zoom] v' + VERSION + ' loaded');
    checkUpdate();
    setInterval(checkUpdate, 15 * 60 * 1000 + 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  // For testing and troubleshooting from the console.
  window.__mjZoom = { version: VERSION, state: function () { return { s: s, tx: tx, ty: ty, stage: stage, clip: clip }; }, zoomAt: zoomAt, reset: reset };
})();
