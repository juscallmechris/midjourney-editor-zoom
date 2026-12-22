# Midjourney Editor Zoom

Deep zoom (up to 1600%) and pan for Midjourney's image editor on midjourney.com, so you can paint masks and erase fine details up close.

## Controls (while the editor is open)
- **Ctrl + mouse wheel over the image** (or a trackpad pinch): zoom in and out toward the cursor. Plain scrolling is left alone.
- **Space + drag** or **middle-mouse drag**: move around the zoomed image (nothing gets painted while moving)
- **Double-press a mouse thumb button** (back/forward) over the zoomed photo: back to normal size
- **+ / −** keys: zoom in / out, **0**: back to normal size
- Toolbar in the bottom-right corner: −, zoom %, +, Fit. Click the % to jump to 400%.

## iPad (Safari)
- **Pinch with two fingers** to zoom, **drag with two fingers** to move. One finger paints as usual.
- If you use an Apple Pencil, the toolbar switches to **Finger: move** on its own: the Pencil paints and one finger moves the image. Tap the button to switch back.
- When you start a pinch, the first finger may leave a small dot on the mask. Use the editor's undo if that happens.

Keys do nothing while you're typing in the prompt box. The script only changes how the editor is shown in your browser; it never submits or sends anything.

## Extra tools (toolbar)
- **◦ slider ●**: brush size (PC: **[** and **]**). Works once Midjourney's Select brush is open.
- **↶ ↷**: undo / redo. iPad: quick **two-finger tap** to undo.
- **Before**: hold to see the original photo (PC: hold **\\**).
- **⛶**: full screen, hides the left sidebar.
- **Saved prompts**: chips above the "Describe changes" box. ☆ Save prompt, tap to reuse, × to remove.
- **Mini-map**: shows where you are while zoomed in; tap or drag on it to move.

## Install on a computer (Chrome or Edge)
1. Download and unzip `midjourney-editor-zoom-chrome.zip` (or use the `extension` folder of this repo).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
3. Reload midjourney.com. After an update, click the reload ⟳ on the add-on's card.

## Install on iPad (Safari + Userscripts app)
1. Install the free **Userscripts** app from the App Store and turn it on in Settings → Safari → Extensions (allow it on midjourney.com).
2. Save `midjourney-editor-zoom.user.js` into the Userscripts folder in the Files app.
3. Open midjourney.com in Safari and open the editor.

Or, on a computer with Tampermonkey/Violentmonkey, install `dist/midjourney-editor-zoom.user.js`.

See `CHANGELOG.md` for the version history.
