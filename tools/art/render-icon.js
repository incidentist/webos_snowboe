// node render-icon.js in.svg out.png size: render a square SVG at any size with Chrome (scales the 64x64 viewBox).
const { chromium } = require('playwright');
(async () => {
  const [inp, out, size] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const p = await b.newPage({ viewport: { width: +size, height: +size } });
  const svg = require('fs').readFileSync(inp, 'utf8').replace('width="64" height="64"', `width="${size}" height="${size}"`);
  await p.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
  await p.screenshot({ path: out, omitBackground: true });
  await b.close();
})();
