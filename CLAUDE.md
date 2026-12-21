# Release rules

- Every change bumps the version in BOTH `extension/manifest.json` and `const VERSION` in `extension/app.js`, and adds a `CHANGELOG.md` entry.
- Then run `node build.js` and commit `dist/midjourney-editor-zoom.user.js` and `dist/midjourney-editor-zoom.meta.js` with the change.
