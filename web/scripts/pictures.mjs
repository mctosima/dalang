// Icons, the link preview and the still picture shown until the stage is ready, made from the game's
// own art and stage:  node scripts/pictures.mjs
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { findChromium } from './chromium.mjs';

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
await page.goto(base + 'art.html');
for (const size of [180, 192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:#1b100b;overflow:hidden"><img src="${base}art/kayon.webp" style="position:absolute;height:${size * 1.04}px;top:${size * -0.02}px;left:50%;transform:translateX(-50%)"></body>`);
  await page.evaluate(() => document.images[0].decode());
  await page.screenshot({ path: `public/ikon-${size}.png` });
}
await page.setViewportSize({ width: 1200, height: 630 });
await page.goto(base + 'stage.html?view=opening&n=6&off=1');
await page.waitForFunction(() => window.stage);
await page.waitForTimeout(3500);
await page.screenshot({ path: 'public/pratinjau.jpg', type: 'jpeg', quality: 86 });
// the still: the real front page without its text, once for wide and once for tall windows
for (const [name, viewport, deviceScaleFactor] of [['lebar', { width: 1600, height: 900 }, 1], ['tinggi', { width: 390, height: 844 }, 2]]) {
  const p = await browser.newPage({ viewport, deviceScaleFactor });
  await p.route('**/api/config', (r) => r.fulfill({ json: { googleClientId: 'x', devLogin: false, ai: true } }));
  await p.route('**/api/me', (r) => r.fulfill({ status: 401, json: {} }));
  await p.route('**/api/stats', (r) => r.fulfill({ json: {} }));
  await p.addInitScript(() => localStorage.setItem('dalang-gambar', '0'));
  await p.goto(base);
  await p.addStyleTag({ content: 'main,#tirai{visibility:hidden!important}' });
  await p.waitForFunction(() => getComputedStyle(document.querySelector('canvas')).opacity === '1');
  await p.waitForTimeout(3000);
  const png = join(tmpdir(), `dalang-${name}.png`);
  await p.screenshot({ path: png });
  execFileSync('cwebp', ['-quiet', '-q', '72', '-m', '6', png, '-o', `public/art/tirai-${name}.webp`]);
}
await browser.close();
await server.close();
