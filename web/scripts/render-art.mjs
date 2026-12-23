// Renders all puppet pictures into public/art. Run after changing src/art:  npm run art
//   npm run art -- --contact out.png 0,1,2,3 [shadow]   writes only a contact sheet
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { findChromium } from './chromium.mjs';

const server = await createServer({ configFile: false, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const open = async () => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(e.message));
    await page.goto(base + 'art.html');
    await page.waitForFunction(() => window.count);
    return page;
  };
  const save = (file, dataUrl) => writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  const at = process.argv.indexOf('--contact');
  if (at > 0) {
    const [out, ids, mode] = process.argv.slice(at + 1);
    const page = await open();
    await save(out, await page.evaluate(([i, s]) => window.contact(i, s), [ids.split(',').map(Number), mode === 'shadow']));
  } else if (process.argv.includes('--cards')) {
    const page = await open();
    for (const [name, data] of Object.entries(await page.evaluate(() => window.extras()))) await save(`public/art/${name}`, data);
  } else {
    await mkdir('public/art', { recursive: true });
    const pages = await Promise.all([open(), open(), open(), open()]);
    const count = await pages[0].evaluate(() => window.count);
    for (const [name, data] of Object.entries(await pages[0].evaluate(() => window.extras()))) await save(`public/art/${name}`, data);
    let next = 0;
    await Promise.all(
      pages.map(async (page) => {
        while (next < count) {
          const files = await page.evaluate((i) => window.puppet(i), next++);
          for (const [name, data] of Object.entries(files)) await save(`public/art/${name}`, data);
        }
      }),
    );
  }
} finally {
  await browser.close();
  await server.close();
}
