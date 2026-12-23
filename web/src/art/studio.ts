// Runs in a headless browser for scripts/render-art.mjs. Draws every atlas and hands back images.
import { CAST } from './cast';
import { CARD, CARDS, kayon } from './cards';
import { drawBody, drawForearm, drawUpperArm } from './figure';
import { GOLD, Hide, ellipse, ribbon, spiral } from './pen';

export const ATLAS = { w: 1200, h: 1500 };
/** Where each part sits on the atlas, in atlas pixels (1 drawing unit = 1 pixel). */
const PARTS: [draw: (h: Hide, i: number) => void, x: number, y: number][] = [
  [drawBody, 0, 0],
  [drawUpperArm, 930, 10],
  [(h, i) => drawForearm(h, i, false), 930, 500],
  [(h, i) => drawForearm(h, i, true), 930, 990],
];

function sheet(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const;
}

/** Carved scroll work for the wooden frame; repeats every 1024 pixels. */
function carving(surface: boolean): HTMLCanvasElement {
  const [out, c] = sheet(1024, 256);
  const h = new Hide(c, surface).frame(1, 0, 0);
  h.fill('M0 0H1024V256H0Z', '#4a120c');
  const flat = { holes: 0, edge: 5 } as const;
  for (let k = -1; k < 5; k++) {
    const x = k * 256 + 128;
    const up = k % 2 ? 1 : -1;
    h.plate(ribbon(spiral(x, 128 + up * 14, 96, 10, up * 1.5, up * 1.35), (t) => 30 - 20 * t), '#8f2a18', { ...flat, width: 10 });
    for (let l = 0; l < 5; l++) {
      const a = -up * (0.2 + l * 0.62);
      const from: [number, number] = [x + Math.cos(a) * 92, 128 + up * 14 + Math.sin(a) * 80];
      const to: [number, number] = [x + Math.cos(a) * 136, 128 + up * 14 + Math.sin(a) * 122];
      h.plate(ribbon([from, [(from[0] + to[0]) / 2 + 10, (from[1] + to[1]) / 2], to], (t) => Math.sin(Math.PI * Math.min(1, t + 0.12)) * 30 + 2), GOLD, { ...flat, width: 8, edge: 3 });
    }
    h.plate(ellipse(x, 128 + up * 14, 22), GOLD, { ...flat, width: 12 });
  }
  for (const y of [9, 247]) h.line(`M-20 ${y}H1050`, GOLD, 12);
  return out;
}

function paint(i: number, surface: boolean): HTMLCanvasElement {
  const [out, o] = sheet(ATLAS.w, ATLAS.h);
  for (const [draw, x, y] of PARTS) {
    const [part, c] = sheet(draw === drawBody ? 920 : 270, draw === drawBody ? 1500 : 480);
    const h = new Hide(c, surface).frame(1, 0, 0);
    draw(h, i);
    o.drawImage(part, x, y);
  }
  return out;
}

/** Height and metal become a normal map with metalness in blue. */
function surfaceMap(src: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = src;
  const [soft, s] = sheet(w, h);
  s.fillStyle = '#000';
  s.fillRect(0, 0, w, h);
  s.filter = 'blur(1.1px)';
  s.drawImage(src, 0, 0);
  const a = s.getImageData(0, 0, w, h);
  const out = s.createImageData(w, h);
  const at = (x: number, y: number) => a.data[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) / 255;
      const dy = (at(x, y + 1) - at(x, y - 1)) / 255;
      const n = 1 / Math.hypot(dx * 2.2, dy * 2.2, 1);
      out.data[k] = 127.5 - dx * 2.2 * n * 127.5;
      out.data[k + 1] = 127.5 + dy * 2.2 * n * 127.5;
      out.data[k + 2] = a.data[k];
      out.data[k + 3] = 255;
    }
  s.putImageData(out, 0, 0);
  return soft;
}

function shrink(c: HTMLCanvasElement, f: number): HTMLCanvasElement {
  const [out, o] = sheet(Math.round(c.width * f), Math.round(c.height * f));
  o.imageSmoothingQuality = 'high';
  o.drawImage(c, 0, 0, out.width, out.height);
  return out;
}

/** Colour bleeds into the transparent holes, otherwise mipmaps get dark fringes. */
function bleed(c: HTMLCanvasElement): HTMLCanvasElement {
  const [out, o] = sheet(c.width, c.height);
  for (const r of [16, 8, 4, 2]) {
    o.filter = `blur(${r}px)`;
    for (let k = 0; k < 4; k++) o.drawImage(c, 0, 0);
  }
  o.filter = 'none';
  o.drawImage(c, 0, 0);
  const col = o.getImageData(0, 0, c.width, c.height);
  const alpha = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  for (let k = 3; k < col.data.length; k += 4) col.data[k] = Math.max(alpha.data[k], 1); // 0 would drop the colour
  o.putImageData(col, 0, 0);
  return out;
}

const url = (c: HTMLCanvasElement, q: number) => c.toDataURL('image/webp', q);

Object.assign(window, {
  count: CAST.length,
  puppet(i: number) {
    const color = paint(i, false);
    const surface = surfaceMap(paint(i, true));
    const [face, f] = sheet(288, 288);
    f.imageSmoothingQuality = 'high';
    f.drawImage(color, 150, 60, 560, 560, 0, 0, 288, 288);
    const full = bleed(color);
    return {
      [`p${i}.webp`]: url(full, 0.88),
      [`p${i}-n.webp`]: url(surface, 0.86),
      [`p${i}-s.webp`]: url(shrink(full, 0.5), 0.86),
      [`p${i}-sn.webp`]: url(shrink(surface, 0.5), 0.84),
      [`face${i}.webp`]: url(face, 0.86),
    };
  },
  extras: () => ({
    ...Object.fromEntries(Object.entries(CARDS).map(([name, draw]) => {
      const [c, o] = sheet(CARD.w, CARD.h);
      const h = new Hide(o).frame(1, 0, 0);
      draw(h);
      // the holes stay dark instead of transparent: cards lie on a table, not in front of a lamp
      return [`kartu-${name}.webp`, url(c, 0.88)];
    })),
    'kayon.webp': (() => {
      const [c, o] = sheet(CARD.w, CARD.h);
      const h = new Hide(o).frame(1, 0, 0);
      kayon(h);
      h.finish();
      return url(c, 0.88);
    })(),
    'ukir.webp': url(carving(false), 0.85), 'ukir-n.webp': url(surfaceMap(carving(true)), 0.85) }),
  /** Contact sheet for a quick look: painted on the left half, shadow on the right half. */
  contact(ids: number[], shadow: boolean) {
    const [c, o] = sheet(ids.length * 470, 780);
    o.fillStyle = shadow ? '#f0b768' : '#20140d';
    o.fillRect(0, 0, c.width, c.height);
    ids.forEach((i, k) => {
      const atlas = paint(i, false);
      const [one, q] = sheet(1100, 1500);
      const arm = (sx: number, sy: number, up: number, el: number, prop: boolean) => {
        q.save();
        q.translate(sx, sy);
        q.rotate(up);
        q.save();
        q.translate(0, 250);
        q.rotate(el);
        q.drawImage(atlas, 930, prop ? 990 : 500, 270, 480, -130, -60, 270, 480);
        q.restore();
        q.drawImage(atlas, 930, 10, 270, 480, -130, -60, 270, 480);
        q.restore();
      };
      arm(286, 590, 0.25, -0.3, false);
      q.drawImage(atlas, 0, 0, 920, 1500, 0, 0, 920, 1500);
      arm(600, 590, -0.35, -1.25, true);
      if (shadow) {
        q.globalCompositeOperation = 'source-in';
        q.fillStyle = '#1d0c05';
        q.fillRect(0, 0, 1100, 1500);
      }
      o.drawImage(one, k * 470 + 10, 10, 1100 * 0.5, 750);
    });
    return c.toDataURL('image/png');
  },
});
