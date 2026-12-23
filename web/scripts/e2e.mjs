// Plays one whole game in three real browsers (two desktops, one phone) with AI players at the
// table, against a temporary local backend. Budi's browser has no WebGL and Citra's asks for less motion. Checks voice chat on both paths and keeps screenshots.
//   npm run e2e [folder for screenshots]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { findChromium } from './chromium.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'dalang-'));
execFileSync('go', ['build', '-o', join(tmp, 'dalang'), '.'], { cwd: '../backend', stdio: 'inherit' });
const port = 20000 + Math.floor(Math.random() * 20000);
process.env.DALANG_API = `http://127.0.0.1:${port}`;
const vite = await createServer({ server: { port: 0, host: 'localhost' }, logLevel: 'error' });
await vite.listen();
const base = vite.resolvedUrls.local[0].replace('127.0.0.1', 'localhost');
const backend = spawn(join(tmp, 'dalang'), {
  env: { ...process.env, PORT: port, DB_PATH: join(tmp, 'db.sqlite'), DEV_LOGIN: '1', GOOGLE_CLIENT_ID: 'uji', DEV_SPEED: process.env.DEV_SPEED ?? '10', ORIGINS: base.replace(/\/$/, '') }, stdio: ['ignore', 'pipe', 'inherit'],
});
backend.stdout.on('data', (d) => /level=(WARN|ERROR)/.test(d) && process.stdout.write(d));
const browser = await chromium.launch({
  executablePath: findChromium(),
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];
const check = (ok, what) => (console.log(ok ? 'ok  ' : 'FAIL', what), ok || problems.push(what));
const until = async (f, ms = 15000, gap = 150) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, gap))) if (await f()) return true;
  return false;
};

async function person(name, size, { flat = false, still = false, fresh = false } = {}) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: size.width < 600 ? 2 : 1, hasTouch: size.width < 600, isMobile: size.width < 600, permissions: ['microphone'], reducedMotion: still ? 'reduce' : 'no-preference' });
  if (flat) await ctx.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest); }; });
  if (!fresh) await ctx.addInitScript(() => localStorage.setItem('dalang-pembuka', '1')); // knows the game already
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && !(flat && /WebGL/.test(m.text())) && !/401/.test(m.text()) && problems.push(`${name}: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
  return { name, page, shot };
}
const login = async (p, path = '') => {
  await p.page.goto(base + path);
  await p.page.getByLabel('Nama (login uji lokal)').fill(p.name);
  await p.page.getByRole('button', { name: 'Masuk', exact: true }).click();
};

// Google is played by the test: its page sends the browser straight back, and the signed token is
// swapped for a test login. (The server's own check of real tokens is tested in Go.)
const google = async (p, path) => {
  let asked;
  await p.page.route('https://accounts.google.com/**', (r) => {
    asked = new URL(r.request().url()).searchParams;
    const to = asked.get('redirect_uri') + '#' + new URLSearchParams({ state: asked.get('state'), id_token: 'a.b.c' });
    return r.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(to)})</script>` });
  });
  await p.page.route('**/api/auth/google', (r) => {
    const sent = r.request().postDataJSON();
    check(sent.credential === 'a.b.c' && sent.nonce === asked.get('nonce'), 'Google sign-in brings back the token and the nonce');
    return r.continue({ url: r.request().url().replace('google', 'dev'), postData: JSON.stringify({ name: p.name }) });
  });
  await p.page.goto(base + path);
  await p.page.getByRole('button', { name: 'Masuk dengan Google' }).click();
  await p.page.getByText('Kode meja').first().waitFor();
  check(p.page.url() === base + path, 'and returns to the table of the invitation');
};

try {
  const [a, b, c] = await Promise.all([person('Ayu', { width: 1440, height: 810 }, { fresh: true }), person('Budi', { width: 1280, height: 720 }, { flat: true }), person('Citra', { width: 390, height: 844 }, { still: true })]);
  await login(a);
  await a.page.getByRole('button', { name: 'Buka meja baru' }).waitFor();
  await a.page.waitForTimeout(shots ? 3500 : 300);
  await a.shot('01-depan');
  await a.page.getByRole('button', { name: 'Buka meja baru' }).click();
  await a.page.waitForURL(/\/r\//);
  const code = a.page.url().split('/r/')[1];

  // the first visit to a table opens with the intro, once
  const next = (name) => a.page.getByRole('button', { name, exact: true }).click();
  for (const [title, press] of [['Malam ini ada yang berkhianat', 'Mulai'], ['Tiga peran rahasia', 'Lanjut'], ['Lurah mengajukan Carik, semua memilih', 'Lanjut']]) {
    await a.page.getByRole('heading', { name: title }).waitFor();
    await next(press);
  }
  await next('Lakon terang');
  await next('Buang lakon terang');
  await a.page.getByText('satu-satunya lakon terang').waitFor();
  await next('Lanjut');
  await next('Lanjut');
  check(await a.page.locator('dt', { hasText: 'Carik' }).locator('xpath=following-sibling::dd').innerText() === 'Chancellor', 'the intro ends with the words of Secret Hitler');
  await next('Duduk di meja');
  await a.page.getByText('Kode meja').first().waitFor();
  check(await a.page.evaluate(() => localStorage.getItem('dalang-pembuka')) === '1', 'the intro is remembered');
  check(await until(() => a.page.evaluate(() => import('/src/sound.ts').then((m) => m.playing())), 6000), 'the music plays after the first click');
  await next('Musik latar');
  check(!(await a.page.evaluate(() => import('/src/sound.ts').then((m) => m.playing()))), 'and stops at the press of a button');
  await Promise.all([google(b, 'r/' + code), login(c, 'r/' + code)]);
  for (const name of [/AI bersuara/, /AI bersuara/, /Bot penulis/, /Bot penulis/]) await a.page.getByRole('button', { name }).click();
  check(await a.page.getByRole('button', { name: /AI bersuara \(2 dari 2\)/ }).isDisabled(), 'only two AI players may speak');
  await a.page.getByRole('button', { name: 'Mulai dengan 7 pemain' }).waitFor();

  // voice chat, direct path
  for (const p of [a, b, c]) await p.page.getByRole('button', { name: 'Ikut bicara' }).click();
  const hears = (p, q) => p.page.evaluate((n) => { const s = table.snap.state; const id = s.seats.find((x) => x.name === n).id; return voice.level(id) > 0.02; }, q.name);
  const relays = (p) => p.page.evaluate(() => [...voice.peers.values()].filter((x) => x.relay).length);
  for (const [p, q] of [[a, b], [b, c], [c, a]]) check(await until(() => hears(p, q)), `${p.name} hears ${q.name} directly`);
  check((await relays(a)) === 0, 'private table: nobody needs the server for voice');
  await a.page.waitForTimeout(shots ? 1500 : 0);
  await Promise.all([a.shot('02-lobi'), c.shot('03-lobi-hp')]);

  // the same through the server, as in public rooms
  for (const p of [a, b]) await p.page.getByRole('button', { name: 'Tinggalkan obrolan suara' }).click();
  await c.page.getByRole('button', { name: 'Tinggalkan obrolan suara' }).click();
  await a.page.getByText('Terbuka untuk umum').click();
  await b.page.waitForFunction(() => table.snap.state.public);
  for (const p of [a, b]) await p.page.getByRole('button', { name: 'Ikut bicara' }).click();
  check(await until(() => hears(b, a)), 'Budi hears Ayu through the server');
  check((await relays(a)) === 1, 'public table: voice goes through the server');
  for (const p of [a, b]) await p.page.getByRole('button', { name: 'Tinggalkan obrolan suara' }).click();
  await b.page.getByRole('tab', { name: /Obrolan/ }).click();
  await b.page.getByLabel('Tulis pesan').fill('Halo semua, siap main?');
  await b.page.keyboard.press('Enter');
  check(await until(() => a.page.getByRole('tab', { name: 'Obrolan (1)' }).count()), 'chat arrives and is counted as unread');

  await a.page.getByRole('button', { name: 'Mulai dengan 7 pemain' }).click();
  const taken = new Set();
  const once = async (p, n, wait = 900) => {
    if (!shots || taken.has(n)) return;
    taken.add(n);
    await p.page.waitForTimeout(wait);
    await p.shot(n);
  };
  const click = async (p, name, opt = {}) => {
    const el = p.page.getByRole('button', { name, ...opt }).first();
    if (!(await el.count()) || !(await el.isEnabled().catch(() => false))) return false;
    return el.click({ timeout: 1500 }).then(() => true, () => false);
  };
  let done = 0;
  const play = async (p, tag) => {
    for (let i = 0; i < 1200; i++) {
      const g = await p.page.evaluate(() => { const s = table.snap.state; return s.game && { phase: s.game.phase, mine: (s.game.pending ?? []).includes(s.you), n: s.game.rounds?.length ?? 0, dark: s.game.dark, vote: s.game.you.vote, alive: s.game.you.alive }; });
      if (!g) { await p.page.waitForTimeout(100); continue; }
      if (g.phase === 'over') { done++; await once(p, `${tag}-akhir`, 2500); return g; }
      if (g.phase === 'reveal' && g.mine) {
        if (await click(p, 'Buka kartu', { exact: true })) await once(p, `${tag}-peran`);
        await click(p, 'Saya siap');
      } else if (g.phase === 'nominate' && g.mine) {
        await p.page.getByRole('region', { name: 'Giliran' }).locator('button[aria-pressed]:enabled').first().click({ timeout: 1500 }).catch(() => {});
        await once(p, `${tag}-lurah`);
        await click(p, /^Ajukan/);
      } else if (g.phase === 'voting' && g.mine) {
        await once(p, `${tag}-pilih`);
        await click(p, 'Setuju', { exact: true });
      } else if ((g.phase === 'discard' || g.phase === 'enact') && g.mine) {
        await click(p, /^Lakon/);
        await once(p, `${tag}-lakon`, 300);
        await click(p, /^(Buang|Pentaskan) lakon/);
      } else if (g.phase === 'veto' && g.mine) await click(p, 'Harus dipentaskan');
      else if (g.phase === 'power' && g.mine) {
        await p.page.getByRole('region', { name: 'Giliran' }).locator('button[aria-pressed]:enabled').first().click({ timeout: 800 }).catch(() => {});
        await once(p, `${tag}-kuasa`);
        (await click(p, /^(Terawang|Tunjuk|Padamkan) /)) || (await click(p, 'Sudah saya lihat'));
      } else if (g.phase === 'outcome') {
        await once(p, `${tag}-tampil-${g.dark ? 'gelap' : 'terang'}`, 1100);
        if (g.mine) await click(p, 'Lanjut', { exact: true });
      }
      await p.page.waitForTimeout(60);
    }
    return null;
  };
  const ends = await Promise.all([play(a, '10-a'), play(b, '20-b'), play(c, '30-hp')]);
  check(ends.every(Boolean), 'the game reaches its end in every browser');
  check((await a.page.getByText(/Kubu (Abdi|Bayang) menang/).count()) > 0, 'the result is shown');
  await a.page.getByRole('tab', { name: 'Riwayat' }).click();
  if (shots) await a.page.waitForTimeout(500);
  await a.shot('40-riwayat');
  await a.page.getByRole('button', { name: 'Main lagi' }).click();
  check(await until(() => b.page.getByText('Kode meja').count()), 'everybody returns to the lobby');
} catch (e) {
  problems.push(String(e.message ?? e).slice(0, 900));
} finally {
  await browser.close();
  await vite.close();
  backend.kill();
  rmSync(tmp, { recursive: true, force: true });
}
for (const p of new Set(problems)) console.log('PROBLEM', p);
process.exit(problems.length ? 1 : 0);
