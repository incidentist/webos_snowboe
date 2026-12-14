// node render.js in.svg out.png size  (renders an SVG with Chrome; run from the harness folder that has playwright)
const { chromium } = require('playwright');
(async () => {
  const [inp, out, size] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const p = await b.newPage({ viewport: { width: +size, height: +size } });
  await p.goto('file://' + require('path').resolve(inp));
  await p.screenshot({ path: out, omitBackground: true });
  await b.close();
})();
