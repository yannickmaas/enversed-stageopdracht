// Render the obstacle models: node render_obst.js <outdir>  (local web server on port 8125 in this folder)
const { chromium } = require('playwright');
const fs = require('fs');
const OBST = [
  { n: 'Foodtruck', x: 430, y: 420, hw: 110, hh: 46, a: 0, col: '#3E8ED0' },
  { n: 'Hek', x: 250, y: 660, hw: 115, hh: 9, a: 0.22, col: '#17A3A3' },
  { n: 'Toiletten', x: 640, y: 790, hw: 62, hh: 74, a: 0, col: '#8C6BC8' },
  { n: 'Merch', x: 150, y: 330, hw: 60, hh: 42, a: 0, col: '#E0337A' },
];
(async () => {
  const out = process.argv[2];
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  p.on('pageerror', (e) => console.log('E:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('C:', m.text()); });
  await p.goto('http://127.0.0.1:8125/obstacles.html');
  await p.waitForFunction(() => window.__ready);
  const meta = {};
  for (const o of OBST) for (const g of [1, 0]) {
    const r = await p.evaluate(([o, g]) => window.renderObstacle(o, !!g), [o, g]);
    fs.writeFileSync(`${out}/${o.n}_${g}.png`, Buffer.from(r.url.split(',')[1], 'base64'));
    delete r.url; meta[o.n] = r;
  }
  fs.writeFileSync(`${out}/meta.json`, JSON.stringify(meta));
  await b.close();
  console.log(JSON.stringify(meta));
})();
