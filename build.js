// Builds dist/midjourney-editor-zoom.user.js (iPad Safari Userscripts app, Tampermonkey, Violentmonkey) from the extension files.
const fs = require('fs');
const path = require('path');
const ext = path.join(__dirname, 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
const app = fs.readFileSync(path.join(ext, 'app.js'), 'utf8');

const RAW = 'https://raw.githubusercontent.com/juscallmechris/midjourney-editor-zoom/main/dist';
const matches = manifest.content_scripts[0].matches.map((m) => `// @match        ${m}`).join('\n');

const header = `// ==UserScript==
// @name         Midjourney Editor Zoom
// @version      ${manifest.version}
// @description  ${manifest.description}
${matches}
// @run-at       document-idle
// @inject-into  content
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      raw.githubusercontent.com
// @updateURL    ${RAW}/midjourney-editor-zoom.meta.js
// @downloadURL  ${RAW}/midjourney-editor-zoom.user.js
// ==/UserScript==
`;
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
const out = path.join(__dirname, 'dist', 'midjourney-editor-zoom.user.js');
fs.writeFileSync(out, header + '\n' + app);
fs.writeFileSync(path.join(__dirname, 'dist', 'midjourney-editor-zoom.meta.js'), header);
console.log('wrote', out, fs.statSync(out).size, 'bytes');
