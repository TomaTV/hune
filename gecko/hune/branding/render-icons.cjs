const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const [svgPath, out, ...sizes] = process.argv.slice(2);
  const svg = fs.readFileSync(svgPath, 'utf8');
  for (const s of sizes.map(Number)) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace(/width="256" height="256"/, `width="${s}" height="${s}"`)}</body></html>`);
    await p.screenshot({ path: `${out}/icon${s}.png`, omitBackground: true });
  }
  await b.close();
})();
