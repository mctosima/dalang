// The moving picture at the top of the README:  node scripts/readme-pictures.mjs ../docs/dalang.webp
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { findChromium } from './chromium.mjs';

const out = process.argv[2];
const tmp = mkdtempSync(join(tmpdir(), 'dalang-'));
const size = { width: 1120, height: 560 };
const server = await createServer({ configFile: false, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: size });
const page = await ctx.newPage();
await page.goto(server.resolvedUrls.local[0] + 'stage.html?view=opening&n=7&off=1');
await page.waitForFunction(() => window.stage);
await page.waitForTimeout(4000);
const frames = [];
let running = true;
const camera = (async () => {
  while (running) {
    const at = Date.now();
    const png = await page.screenshot({ type: 'png' });
    frames.push({ at, png });
    await new Promise((r) => setTimeout(r, Math.max(0, 80 - (Date.now() - at))));
  }
})();
const seats = (front) => page.evaluate((front) => stage.setSeats(Array.from({ length: 7 }, (_, i) => ({ id: 'p' + i, puppet: (i * 5 + 1) % 12, front: front.includes(i), fallen: false }))), front);
await page.waitForTimeout(1500);
await page.evaluate(() => stage.setView('lit', ''));
await page.waitForTimeout(2300);
await seats([2, 4]);
await page.waitForTimeout(1300);
await page.evaluate(() => { stage.gesture('p2', 'hormat'); stage.gesture('p4', 'tertawa'); stage.gesture('p6', 'tunjuk', 'p2'); });
await page.waitForTimeout(1700);
await page.evaluate(() => stage.setView('shadow', ''));
await page.waitForTimeout(1500);
await page.evaluate(() => { stage.pulse(true); stage.gesture('p2', 'setuju'); stage.gesture('p4', 'setuju'); });
await page.waitForTimeout(1700);
running = false;
await camera;
await browser.close();
await server.close();
frames.forEach((f, i) => writeFileSync(join(tmp, `${String(i).padStart(3, '0')}-${(frames[i + 1]?.at ?? f.at + 900) - f.at}.png`), f.png));
execFileSync('uv', ['run', '--with', 'pillow', 'python', '-c', `
import glob, sys
from PIL import Image
files = sorted(glob.glob(sys.argv[1] + '/*.png'))
frames = [Image.open(f).convert('RGB').resize((960, 480), Image.LANCZOS) for f in files]
frames[0].save(sys.argv[2], save_all=True, append_images=frames[1:], duration=[int(f[:-4].rsplit('-', 1)[1]) for f in files], loop=0, quality=66, method=4)
print(len(files), 'frames')
`, tmp, out], { stdio: 'inherit' });
rmSync(tmp, { recursive: true });
