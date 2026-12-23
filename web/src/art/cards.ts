// The cards of the game, cut from the same painted leather as the puppets.
import { BONE, GOLD, type Hide, INK, ellipse, mix, ribbon, smooth, spiral, type P } from './pen';

export const CARD = { w: 480, h: 680 };
const flat = { holes: 0 } as const;

function round(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}

/** Both halves of a shape that is drawn once for the right side; x is measured from the middle. */
function both(draw: (m: (x: number) => number) => void): void {
  for (const s of [1, -1]) draw((x) => 240 + x * s);
}

function ground(h: Hide, outer: string, inner: string): void {
  h.plate(round(6, 6, 468, 668, 30), outer, { width: 34, edge: 9, inset: 21, dot: 3.4, holes: 15 });
  h.plate(round(44, 44, 392, 592, 16), inner, { width: 70, bands: 7, edge: 5, holes: 0 });
  both((m) => {
    for (const [y, s] of [[84, 1], [596, -1]] as const) {
      const curl = spiral(0, 0, 34, 5, 0.4, 1.2).map(([a, b]): P => [m(150 + a * 0.9), y + b * s]);
      h.plate(ribbon(curl, (t) => 13 - 9 * t), GOLD, { ...flat, width: 6, edge: 2.5 });
    }
  });
}

const flame = (cx: number, base: number, k: number): string =>
  smooth([[cx, base], [cx - 58 * k, base - 52 * k], [cx - 46 * k, base - 128 * k], [cx - 8 * k, base - 190 * k], [cx + 6 * k, base - 262 * k, 1], [cx + 44 * k, base - 170 * k], [cx + 60 * k, base - 76 * k]]);

function lamp(h: Hide, y: number, k = 1): void {
  both((m) => {
    h.plate(ribbon([[m(20 * k), y + 46 * k], [m(96 * k), y + 30 * k], [m(132 * k), y - 26 * k], [m(104 * k), y - 62 * k], [m(80 * k), y - 40 * k]], (t) => (24 - 16 * t) * k), GOLD, { ...flat, width: 9, edge: 3 });
  });
  h.plate(smooth([[240 - 112 * k, y, 1], [240 + 112 * k, y, 1], [240 + 84 * k, y + 52 * k], [240 + 26 * k, y + 82 * k], [240 - 26 * k, y + 82 * k], [240 - 84 * k, y + 52 * k]]), GOLD, { width: 24, edge: 5, holes: 17, inset: 13, dot: 3 });
  h.plate(smooth([[240 - 22 * k, y + 80 * k, 1], [240 + 22 * k, y + 80 * k, 1], [240 + 56 * k, y + 128 * k, 1], [240 - 56 * k, y + 128 * k, 1]]), GOLD, { ...flat, width: 14, edge: 4 });
  h.flower(240, y + 40 * k, 20 * k);
}

function burning(h: Hide, y: number, k = 1): void {
  h.plate(flame(240, y + 4, k), '#d8431f', { ...flat, width: 22 * k, edge: 5, bands: 5, light: '#f2792c' });
  h.plate(flame(240, y + 4, k * 0.64), '#f3a22e', { ...flat, width: 16 * k, edge: 3, light: '#ffd976' });
  h.plate(flame(240, y + 2, k * 0.32), '#fff2c2', { ...flat, width: 8 * k, edge: 0, light: '#fffbe8' });
}

/** A light story: the lamp stands high and the dawn opens like a fan behind it. */
function terang(h: Hide): void {
  ground(h, '#c9802c', '#f4dfae');
  for (let i = -6; i <= 6; i++) {
    const a = -Math.PI / 2 + i * 0.235;
    const long = i % 2 === 0 ? 212 : 184;
    const at = (r: number, s: number): P => [240 + Math.cos(a + s) * r, 372 + Math.sin(a + s) * r];
    h.plate(smooth([at(96, -0.07), at(long * 0.72, -0.1), at(long, 0), at(long * 0.72, 0.1), at(96, 0.07)]), i % 2 === 0 ? '#e0632a' : '#eba93c', { width: 14, edge: 4, holes: 15, inset: 9, dot: 2.3 });
  }
  h.plate(ellipse(240, 372, 122), '#f9ecc6', { width: 34, edge: 5, holes: 15, inset: 12, light: '#fffaea' });
  burning(h, 416, 0.86);
  lamp(h, 414, 1.02);
  h.line('M88 566H392', GOLD, 5);
}

/** A dark story: smoke curls around a swallowed moon. */
function gelap(h: Hide): void {
  ground(h, '#5e1216', '#1b1420');
  h.plate(ellipse(240, 306, 150), '#8c1c1c', { width: 60, bands: 7, edge: 6, holes: 15, inset: 13, light: '#c8371f' });
  h.plate(ellipse(256, 294, 116), '#120c14', { ...flat, width: 30, edge: 5, light: '#1a1220' });
  const smoke = (pts: P[], w: number, c: string) => h.plate(ribbon(pts, (t) => Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)) * w + 3), c, { width: 14, edge: 4, holes: 17, inset: 9, dot: 2.3 });
  both((m) => {
    smoke([[m(30), 600], [m(150), 560], [m(178), 460], [m(112), 404], [m(56), 444], [m(92), 484], [m(120), 462]], 54, '#3a2a4a');
    smoke([[m(10), 612], [m(70), 566], [m(74), 512], [m(28), 486], [m(6), 520]], 40, '#54305a');
    smoke([[m(172), 400], [m(186), 300], [m(150), 214], [m(172), 150], [m(128), 128]], 34, '#3a2a4a');
  });
  both((m) => {
    h.plate(smooth([[m(14), 318, 1], [m(44), 286], [m(86), 276, 1], [m(70), 312], [m(38), 330]]), '#f0b23c', { ...flat, width: 9, edge: 3, light: '#ffe9a6' });
    h.plate(ellipse(m(48), 304, 8, 11), INK, { ...flat, width: 3, edge: 0, light: INK });
  });
  for (let i = -3; i <= 3; i++)
    h.plate(smooth([[240 + i * 25 - 12, 356 + Math.abs(i) * -5, 1], [240 + i * 25 + 12, 356 + Math.abs(i) * -5, 1], [240 + i * 25, 396 - Math.abs(i) * 7, 1]]), BONE, { ...flat, width: 5, edge: 2.5 });
}

/** The mountain of life that opens and closes every night at the shadow theatre, in our own design. */
export function kayon(h: Hide): void {
  const leaf = (k: number, dy = 0): string =>
    smooth([[240, 48 + dy + (1 - k) * 300, 1], [240 + 72 * k, 176 + (1 - k) * 190], [240 + 176 * k, 330 + (1 - k) * 80], [240 + 158 * k, 470], [240 + 92 * k, 548 - (1 - k) * 60, 1], [240 - 92 * k, 548 - (1 - k) * 60, 1], [240 - 158 * k, 470], [240 - 176 * k, 330 + (1 - k) * 80], [240 - 72 * k, 176 + (1 - k) * 190]]);
  h.plate(leaf(1), '#a3231b', { width: 40, edge: 8, holes: 14, inset: 17, dot: 3.4 });
  h.plate(leaf(0.8), '#174a4a', { width: 40, edge: 4, holes: 0 });
  h.plate(ribbon([[240, 520], [236, 420], [244, 330], [240, 220], [240, 150]], (t) => 34 - 26 * t), '#8a5a2a', { ...flat, width: 9, edge: 3.5 });
  both((m) => {
    for (const [y, r, len] of [[440, 30, 96], [372, 27, 88], [306, 23, 68], [246, 18, 46]] as const) {
      h.plate(ribbon([[m(2), y + 18], [m(len * 0.6), y + 4], [m(len), y - 22]], (t) => 13 - 8 * t), '#8a5a2a', { ...flat, width: 5, edge: 2.5 });
      const curl = spiral(0, 0, r, 5, 2.4, 1.1).map(([a, b]): P => [m(len + a), y - 24 + b]);
      h.plate(ribbon(curl, (t) => 14 - 9 * t), GOLD, { ...flat, width: 6, edge: 2.5 });
      for (const [dx, dy, a] of [[-26, 30, 0.9], [12, 30, 0.2], [-34, -8, 2.2]] as const) {
        const x = len + dx;
        const leafy: P[] = [[m(x), y + dy], [m(x + Math.cos(a) * 14 - 8), y + dy + Math.sin(a) * 14], [m(x + Math.cos(a) * 34), y + dy + Math.sin(a) * 20, 1], [m(x + Math.cos(a) * 14 + 8), y + dy + Math.sin(a) * 4]];
        h.plate(smooth(leafy), '#5d9a45', { ...flat, width: 5, edge: 2.5 });
      }
    }
  });
  h.plate(flame(240, 220, 0.5), '#e86a26', { ...flat, width: 10, edge: 3, light: '#ffc04d' });
  h.plate(smooth([[156, 548, 1], [324, 548, 1], [350, 628, 1], [130, 628, 1]]), '#c9802c', { width: 22, edge: 6, holes: 14, inset: 12 });
  h.plate(smooth([[204, 548, 1], [276, 548, 1], [270, 500], [240, 474, 1], [210, 500]]), '#e7b64a', { width: 12, edge: 4, holes: 12, inset: 9, dot: 2.3 });
}

function back(h: Hide): void {
  h.plate(round(6, 6, 468, 668, 30), '#7c1a18', { width: 34, edge: 9, inset: 21, dot: 3.4, holes: 15 });
  h.plate(round(44, 44, 392, 592, 16), '#32100f', { width: 40, edge: 5, holes: 0, pattern: 'kawung', scale: 1.15 });
  kayon(h);
}

function abdi(h: Hide): void {
  ground(h, '#1f5a58', '#d9c48f');
  for (const r of [170, 132]) h.plate(ellipse(240, 316, r), r > 150 ? '#1f6d6a' : '#f7e8c0', { width: 26, edge: 5, holes: 16, inset: 13, light: r > 150 ? undefined : '#fffaea' });
  burning(h, 344, 0.7);
  lamp(h, 342, 0.8);
  // two open hands guard the flame
  both((m) => {
    const finger = (pts: P[], w: number) => h.plate(ribbon(pts, (t) => w * (1 - 0.45 * t)), '#c98a4e', { ...flat, width: 7, edge: 3 });
    h.plate(ribbon([[m(58), 636], [m(118), 590], [m(140), 520]], () => 50), '#c98a4e', { width: 14, edge: 4, holes: 0 });
    h.plate(ribbon([[m(74), 624], [m(112), 596]], () => 60), GOLD, { width: 9, edge: 4, holes: 13, inset: 9 });
    finger([[m(148), 540], [m(182), 460], [m(168), 372]], 24);
    finger([[m(140), 532], [m(162), 446], [m(150), 392]], 23);
    finger([[m(126), 530], [m(140), 456], [m(128), 416]], 21);
    finger([[m(116), 544], [m(88), 496], [m(66), 484]], 22);
  });
}

function bayang(h: Hide): void {
  ground(h, '#2b2140', '#0f0b16');
  // a face made of nothing: only the eyes and the grin catch the light
  h.plate(smooth([[240, 128, 1], [318, 186], [366, 290], [350, 412], [296, 502], [240, 540, 1], [184, 502], [130, 412], [114, 290], [162, 186]]), '#3b2d5c', { width: 56, bands: 7, edge: 5, holes: 15, inset: 14 });
  both((m) => {
    h.plate(ribbon([[m(44), 164], [m(110), 122], [m(150), 146], [m(142), 196], [m(112), 188]], (t) => 40 - 30 * t), '#4d3a78', { ...flat, width: 10, edge: 4 });
    h.plate(smooth([[m(18), 322, 1], [m(58), 280], [m(106), 262, 1], [m(94), 312], [m(54), 336]]), '#f0a62c', { ...flat, width: 10, edge: 4, light: '#ffe08a' });
    h.plate(ellipse(m(62), 302, 9, 15), INK, { ...flat, width: 4, edge: 0, light: INK });
    h.line(smooth([[m(14), 272], [m(60), 238], [m(116), 226]], false), GOLD, 8);
    const curl = spiral(0, 0, 26, 4, 0, 1.3).map(([a, b]): P => [m(70 + a), 400 + b]);
    h.plate(ribbon(curl, (t) => 11 - 7 * t), GOLD, { ...flat, width: 5, edge: 2 });
  });
  h.plate(smooth([[164, 440, 1], [240, 462], [316, 440, 1], [282, 492], [240, 504], [198, 492]]), '#7c1616', { ...flat, width: 12, edge: 4 });
  for (let i = -2; i <= 2; i++) h.plate(smooth([[240 + i * 25 - 11, 459 - Math.abs(i) * 4, 1], [240 + i * 25 + 11, 459 - Math.abs(i) * 4, 1], [240 + i * 25, 484 - Math.abs(i) * 5, 1]]), BONE, { ...flat, width: 4, edge: 2 });
}

function dalang(h: Hide): void {
  ground(h, '#7c1418', '#1a0c0c');
  h.plate(ellipse(240, 220, 150), '#d8922c', { width: 60, bands: 7, edge: 6, holes: 15, inset: 13, light: '#ffd984' });
  // the hand comes from above; from every finger hangs a thread
  const skin = '#8c5a34';
  h.plate(ribbon([[240, 40], [240, 96], [240, 150]], () => 84), '#b3261f', { width: 24, edge: 5, holes: 14, inset: 12 });
  h.plate(ribbon([[240, 128], [240, 152]], () => 104), GOLD, { width: 12, edge: 4, holes: 13, inset: 9 });
  h.plate(smooth([[194, 154], [286, 154], [306, 206], [292, 254], [240, 266], [188, 254], [174, 206]]), skin, { ...flat, width: 24, edge: 5 });
  const tips: [number, number][] = [[128, 296], [184, 336], [240, 350], [296, 336], [352, 280]];
  const roots: [number, number][] = [[184, 206], [204, 246], [238, 254], [272, 246], [298, 200]];
  tips.forEach(([x, y], i) => {
    const [rx, ry] = roots[i];
    h.line(`M${x} ${y}L${240 + (x - 240) * 0.72} 566`, BONE, 3.5);
    h.plate(ribbon([[rx, ry], [(rx + x) / 2 + (x - 240) * 0.12, (ry + y) / 2 - 8], [x, y]], (t) => 31 - 11 * t), skin, { ...flat, width: 9, edge: 4 });
    h.plate(ellipse(x, y - 6, 7, 10), mix(skin, BONE, 0.6), { ...flat, width: 3, edge: 2 });
  });
  // five small figures below
  for (let i = 0; i < 5; i++) {
    const x = 240 + (tips[i][0] - 240) * 0.72 + (i - 2) * 16;
    const y = 566;
    const c = ['#2f7d78', '#c8472f', '#e2a93b', '#5d9a45', '#6a4a8c'][i];
    h.plate(smooth([[x - 8, y - 10], [x + 8, y - 10], [x + 24, y + 52, 1], [x - 24, y + 52, 1]]), c, { width: 7, edge: 3, holes: 11, inset: 7, dot: 1.8 });
    h.plate(ellipse(x, y - 22, 13), c, { ...flat, width: 5, edge: 3 });
    h.plate(smooth([[x - 13, y - 30, 1], [x, y - 54, 1], [x + 13, y - 30, 1]]), GOLD, { ...flat, width: 4, edge: 2 });
  }
}

export const CARDS: Record<string, (h: Hide) => void> = { terang, gelap, back, abdi, bayang, dalang };
