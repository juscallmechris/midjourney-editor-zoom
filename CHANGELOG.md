# Changelog

## 1.2.0
- The toolbar now always shows on midjourney.com. When it can't find the editor it shows "Zoom: no editor found"; tap it to see what the script sees on the page (for troubleshooting).
- Editor detection no longer skips large, full-screen canvases (only ones you can't touch), so a full-screen editor on iPad can be found.

## 1.1.0
- iPad/iPhone Safari: pinch with two fingers to zoom, drag with two fingers to move. One finger still paints.
- "Finger: paint / Finger: move" toolbar button. It switches to "move" by itself the first time an Apple Pencil touches the image, so the Pencil paints and fingers only navigate.
- Bigger toolbar buttons on touch screens.
- Moving is less restricted: the image only has to stay over the middle of the editor, so zooming near an edge keeps that spot under your cursor or fingers.
- Userscript now runs in the content world (works with the Userscripts app on iPad).

## 1.0.0
- First version: wheel zoom toward the cursor up to 1600%, Space/middle-mouse drag to pan, +/−/0 keys, and a small zoom toolbar.
- Brush strokes stay aligned with the cursor while zoomed (tested on a mock editor).
