// Icons and the link preview, made from the game's own art and stage:  node scripts/pictures.mjs
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { findChromium } from './chromium.mjs';

const server = await createServer({ configFile: false, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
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
await page.waitForTimeout(4500);
await page.screenshot({ path: 'public/pratinjau.jpg', type: 'jpeg', quality: 86 });
await browser.close();
await server.close();
