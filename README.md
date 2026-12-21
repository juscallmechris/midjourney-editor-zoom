# Midjourney Editor Zoom

Deep zoom (up to 1600%) and pan for Midjourney's image editor on midjourney.com, so you can paint masks and erase fine details up close.

## Controls (while the editor is open)
- **Mouse wheel / trackpad scroll over the image**: zoom in and out toward the cursor
- **Space + drag** or **middle-mouse drag**: move around the zoomed image (nothing gets painted while moving)
- **+ / −** keys: zoom in / out, **0**: back to normal size
- Toolbar in the bottom-right corner: −, zoom %, +, Fit. Click the % to jump to 400%.

Keys do nothing while you're typing in the prompt box. The script only changes how the editor is shown in your browser; it never submits or sends anything.

## Install on a computer (Chrome or Edge)
1. Download and unzip `midjourney-editor-zoom-chrome.zip` (or use the `extension` folder of this repo).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
3. Reload midjourney.com. After an update, click the reload ⟳ on the add-on's card.

Or, with Tampermonkey/Violentmonkey, install `dist/midjourney-editor-zoom.user.js`.

See `CHANGELOG.md` for the version history.
