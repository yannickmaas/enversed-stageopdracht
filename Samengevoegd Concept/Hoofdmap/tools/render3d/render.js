// Render the case models to PNG frames: node render.js <outdir> [frames]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const out = process.argv[2], N = +(process.argv[3] || 12);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 480, height: 400 } });
  p.on('pageerror', (e) => console.log('E:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('C:', m.text()); });
  await p.goto('http://127.0.0.1:8125/models.html');
  await p.waitForFunction(() => window.__ready);
  for (const name of ['sendcloud', 'alpheios', 'krammer', 'midpoint'])
    for (const lit of [0, 1])
      for (let i = 0; i < N; i++) {
        const url = await p.evaluate(([n, t, l]) => window.renderFrame(n, t, !!l), [name, i / N, lit]);
        fs.writeFileSync(`${out}/${name}_${lit}_${String(i).padStart(2, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
      }
  await b.close();
  console.log('done');
})();
