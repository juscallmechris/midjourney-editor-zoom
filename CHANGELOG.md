# Changelog

## 1.8.0
- Update check: every 15 minutes the script compares itself with the newest version on GitHub. If a newer one exists, an orange "Update" banner appears at the top of Midjourney; click it to install. (Tampermonkey and Userscripts also keep updating in the background on their own schedule.)

## 1.7.0
- A plain mouse wheel over the photo now scrolls the page like anywhere else (Midjourney no longer grabs it). Only Ctrl + wheel zooms the photo.
- No more magnifying-glass cursor over the photo. The Select brush cursor is unchanged.

## 1.6.0
- Mouse thumb (back/forward) buttons: while zoomed in, double-press either one over the photo to go back to normal size. While zoomed, single presses over the photo no longer leave the page. When not zoomed in, they work as usual.

## 1.5.0
- PC: zooming now needs Ctrl + mouse wheel over the photo (a trackpad pinch also works). A plain wheel scrolls as usual. Ctrl + wheel elsewhere on the page still zooms the whole page.

## 1.4.0
- Brush size: slider plus ◦ / ● buttons in the toolbar, and [ / ] keys on PC. It drives Midjourney's own brush size control, which appears after tapping Select.
- Before: hold the button (or hold \ on PC) to see the original photo in place, with the selection hidden.
- Undo / Redo buttons; on iPad, a quick two-finger tap undoes.
- Saved prompts: chips above the "Describe changes" box. ☆ Save prompt stores what's typed; tap a chip to reuse it; × removes it.
- Full screen (⛶): hides Midjourney's left sidebar and uses the browser's full screen where allowed. Remembered between visits.
- Mini-map in the top-left of the photo while zoomed in; tap or drag on it to jump around.
- Toolbar moved to the bottom middle of the photo area so it doesn't cover Midjourney's panels.
- Starting a pinch now cancels the first finger's stroke instead of finishing it, so fewer stray dots.

## 1.3.0
- Finds the editor even before you tap Select: on editor pages (/jobs, /edit) the photo is a plain image, not a canvas, so the largest photo is zoomed too.
- When Select adds its mask layer while you're zoomed in, the mask joins the zoom and you stay at the same zoom level and spot.
- Status report also says whether the page counts as an editor page.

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
