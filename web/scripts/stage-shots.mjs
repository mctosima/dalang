// Pictures of the 3D stage for a quick look:  node scripts/stage-shots.mjs OUTDIR "name|WxH|query" …
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { findChromium } from './chromium.mjs';

const [out, ...shots] = process.argv.slice(2);
const server = await createServer({ configFile: false, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
await Promise.all(shots.map(async (shot) => {
  const [name, size, query] = shot.split('|');
  const [width, height] = size.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1 });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(name, m.text().slice(0, 600)));
  page.on('pageerror', (e) => console.log(name, e.message));
  await page.goto(`${base}stage.html?${query}`);
  await page.waitForTimeout(4500);
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (++n, performance.now() - t > 1000 ? r(n) : requestAnimationFrame(f)); f(); }));
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, 'fps', fps);
}));
await browser.close();
await server.close();
