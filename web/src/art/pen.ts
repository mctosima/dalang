// Drawing kit for painted, pierced leather. Used at build time only (scripts/render-art.mjs);
// the game loads the finished pictures.

export type P = [x: number, y: number, corner?: 1];

/** Smooth curve through points (Catmull-Rom as Béziers). A third value of 1 makes a sharp corner. */
export function smooth(pts: P[], closed = true, k = 1): string {
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = b[2] ? b : [b[0] + ((c[0] - a[0]) / 6) * k, b[1] + ((c[1] - a[1]) / 6) * k];
    const c2 = c[2] ? c : [c[0] - ((e[0] - b[0]) / 6) * k, c[1] - ((e[1] - b[1]) / 6) * k];
    d += `C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${c[0]} ${c[1]}`;
  }
  return closed ? d + 'Z' : d;
}

const svgNS = 'http://www.w3.org/2000/svg';
export function sample(d: string, gap: number): { x: number; y: number; a: number }[] {
  const p = document.createElementNS(svgNS, 'path');
  p.setAttribute('d', d);
  const len = p.getTotalLength();
  const n = Math.max(2, Math.round(len / gap));
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (len * i) / n;
    const q = p.getPointAtLength(s);
    const r = p.getPointAtLength(Math.min(len, s + 0.5));
    const l = p.getPointAtLength(Math.max(0, s - 0.5));
    return { x: q.x, y: q.y, a: Math.atan2(r.y - l.y, r.x - l.x) };
  });
}

/** A tapering band along a centre line: arms, curls, tails, smoke, horns. */
export function ribbon(line: P[], width: (t: number) => number): string {
  const s = sample(smooth(line, false), 7);
  const side = (sign: number) =>
    s.map(({ x, y, a }, i): P => {
      const w = width(i / (s.length - 1)) / 2;
      return [x + Math.sin(a) * w * sign, y - Math.cos(a) * w * sign];
    });
  const left = side(1);
  const right = side(-1).reverse();
  return 'M' + [...left, ...right].map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L') + 'Z';
}

export function spiral(cx: number, cy: number, r0: number, r1: number, from: number, turns: number): P[] {
  const n = Math.ceil(Math.abs(turns) * 14);
  return Array.from({ length: n + 1 }, (_, i): P => {
    const t = i / n;
    const a = from + turns * Math.PI * 2 * t;
    const r = r0 + (r1 - r0) * t ** 0.8;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
}

export const ellipse = (cx: number, cy: number, rx: number, ry = rx) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;

type RGB = [number, number, number];
export const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

export const GOLD = '#e2a93b';
export const INK = '#1c0d07';
export const BONE = '#f6e6c6';

export type Pattern = 'kawung' | 'parang' | 'truntum' | 'ceplok' | 'kotak' | 'sisik' | 'anyam' | 'urat';

export interface PlateOptions {
  bands?: number; // painted gradation steps from the edge inwards
  width?: number; // width of the gradation
  edge?: number; // gold rim
  holes?: number; // spacing of the row of punched dots inside the rim, 0 for none
  inset?: number;
  dot?: number;
  pattern?: Pattern;
  scale?: number;
  angle?: number;
  light?: string;
}

export class Hide {
  private punched: { x: number; y: number; cut: () => void }[] = [];
  /** surface = true draws the same shapes as data: red is metal, green is height. */
  constructor(readonly c: CanvasRenderingContext2D, readonly surface = false) {
    c.lineJoin = c.lineCap = 'round';
  }
  private tone(color: string, metal = color === GOLD): string {
    if (!this.surface) return color;
    const [r, g, b] = rgb(color);
    const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
    return metal ? `rgb(255 ${Math.round(150 + l * 70)} 0)` : `rgb(0 ${Math.round(70 + l * 80)} 0)`;
  }

  /** One painted piece of leather with a gold rim and, usually, a row of punched dots. */
  plate(d: string, color: string, o: PlateOptions = {}): this {
    const { bands = 4, width = 26, edge = 5, holes = 13, inset = 12, dot = 2.7, light } = o;
    const c = this.c;
    const path = new Path2D(d);
    const deep = mix(color, INK, 0.58);
    const pale = light ?? mix(color, BONE, 0.24);
    // whatever was punched into the layers below ends where this piece covers it
    this.punched = this.punched.filter(({ x, y }) => !this.inside(path, x, y));
    const metal = color === GOLD;
    c.fillStyle = this.tone(pale, metal);
    c.fill(path);
    c.save();
    c.clip(path);
    for (let i = 0; i < bands; i++) {
      c.strokeStyle = this.tone(mix(deep, pale, i / bands), metal);
      c.lineWidth = 2 * width * (1 - i / bands);
      c.stroke(path);
    }
    c.restore();
    if (o.pattern) this.pattern(d, o.pattern, color, o.scale ?? 1, o.angle ?? 0);
    if (edge) {
      c.strokeStyle = this.tone(INK);
      c.lineWidth = edge + 3;
      c.stroke(path);
      c.strokeStyle = this.tone(GOLD);
      c.lineWidth = edge;
      c.stroke(path);
      c.strokeStyle = this.tone(mix(GOLD, BONE, 0.6), true);
      c.lineWidth = edge * 0.3;
      c.stroke(path);
    }
    if (holes) this.dots(d, holes, inset, dot);
    return this;
  }

  /** Punched dots that follow the inside of an outline; every fourth one is a longer slit. */
  dots(d: string, gap: number, inset: number, r: number, slit = 4): this {
    const path = new Path2D(d);
    sample(d, gap).forEach(({ x, y, a }, i) => {
      for (const s of [1, -1]) {
        const px = x - Math.sin(a) * inset * s;
        const py = y + Math.cos(a) * inset * s;
        if (!this.inside(path, px, py) || !this.inside(path, px - Math.sin(a) * r * 2 * s, py + Math.cos(a) * r * 2 * s)) continue;
        this.hole(px, py, i % slit === 0 ? r * 2.1 : r, r, a);
        break;
      }
    });
    return this;
  }

  base = 1;
  ox = 0;
  oy = 0;
  /** Sets the drawing scale and offset of this part on its canvas. */
  frame(scale: number, ox: number, oy: number): this {
    [this.base, this.ox, this.oy] = [scale, ox, oy];
    this.c.setTransform(scale, 0, 0, scale, ox * scale, oy * scale);
    return this;
  }
  private inside(path: Path2D, x: number, y: number): boolean {
    return this.c.isPointInPath(path, (x + this.ox) * this.base, (y + this.oy) * this.base);
  }

  hole(x: number, y: number, rx: number, ry = rx, a = 0): this {
    const c = this.c;
    c.beginPath();
    c.ellipse(x, y, rx + 1.4, ry + 1.4, a, 0, 7);
    c.fillStyle = this.tone(INK);
    c.fill();
    this.punched.push({
      x,
      y,
      cut: () => {
        c.beginPath();
        c.ellipse(x, y, rx, ry, a, 0, 7);
        c.fill();
      },
    });
    return this;
  }

  /** Cuts a whole shape or, with a width, a slit along a line. */
  cut(d: string, width = 0): this {
    const p = new Path2D(d);
    this.c.strokeStyle = this.tone(INK);
    this.c.lineWidth = width + 3;
    this.c.stroke(p);
    const pts = sample(d, 6);
    const mid = pts[pts.length >> 1];
    this.punched.push({
      x: mid.x,
      y: mid.y,
      cut: () => {
        if (width) {
          this.c.lineWidth = width;
          this.c.stroke(p);
        } else this.c.fill(p);
      },
    });
    return this;
  }

  line(d: string, color: string, width: number): this {
    this.c.strokeStyle = this.tone(color);
    this.c.lineWidth = width;
    this.c.stroke(new Path2D(d));
    return this;
  }
  fill(d: string, color: string): this {
    this.c.fillStyle = this.tone(color);
    this.c.fill(new Path2D(d));
    return this;
  }

  /** Flower of slits, the typical filler of pierced leather. */
  flower(x: number, y: number, r: number, petals = 8, color?: string): this {
    if (color) {
      this.fill(ellipse(x, y, r * 1.25), color);
      this.line(ellipse(x, y, r * 1.25), GOLD, 3);
    }
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      this.hole(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, r * 0.3, r * 0.13, a);
    }
    return this.hole(x, y, r * 0.16);
  }

  /** Repeating cloth pattern, painted and pierced, clipped to an outline. */
  pattern(d: string, kind: Pattern, color: string, scale = 1, angle = 0): this {
    const c = this.c;
    const path = new Path2D(d);
    const dark = this.tone(mix(color, INK, 0.45), false);
    const s = 34 * scale;
    c.save();
    c.clip(path);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const marks: [number, number, number, number, number][] = [];
    for (let i = -60; i < 60; i++)
      for (let j = -60; j < 60; j++) {
        const u = (i + (kind === 'sisik' && j % 2 ? 0.5 : 0)) * s;
        const v = j * s * (kind === 'sisik' ? 0.62 : 1);
        const x = 450 + u * cos - v * sin;
        const y = 800 + u * sin + v * cos;
        if (x < -60 || y < -60 || x > 1100 || y > 1700) continue;
        const odd = (i + j) & 1;
        c.fillStyle = dark;
        c.strokeStyle = dark;
        c.lineWidth = 3;
        switch (kind) {
          case 'kawung':
            for (let q = 0; q < 4; q++) {
              const a = angle + Math.PI / 4 + (q * Math.PI) / 2;
              marks.push([x + Math.cos(a) * s * 0.33, y + Math.sin(a) * s * 0.33, s * 0.21, s * 0.1, a]);
            }
            break;
          case 'parang':
            c.beginPath();
            c.ellipse(x, y, s * 0.55, s * 0.16, angle + 0.9, 0, 7);
            c.fill();
            if (!odd) marks.push([x, y, s * 0.3, s * 0.07, angle + 0.9]);
            break;
          case 'truntum':
            for (let q = 0; q < 4; q++) marks.push([x, y, s * 0.3, 2, angle + (q * Math.PI) / 4]);
            break;
          case 'ceplok':
            if (odd) break;
            c.beginPath();
            c.arc(x, y, s * 0.62, 0, 7);
            c.stroke();
            for (let q = 0; q < 6; q++) {
              const a = angle + (q * Math.PI) / 3;
              marks.push([x + Math.cos(a) * s * 0.36, y + Math.sin(a) * s * 0.36, s * 0.17, s * 0.08, a]);
            }
            marks.push([x, y, 3, 3, 0]);
            break;
          case 'kotak':
            if (odd) c.fillRect(x - s / 2, y - s / 2, s, s);
            else marks.push([x, y, s * 0.12, s * 0.12, 0]);
            break;
          case 'sisik':
            c.beginPath();
            c.arc(x, y, s * 0.5, 0.1, Math.PI - 0.1);
            c.stroke();
            marks.push([x, y + s * 0.2, s * 0.16, s * 0.07, Math.PI / 2]);
            break;
          case 'anyam':
            marks.push([x, y, odd ? s * 0.36 : s * 0.1, odd ? s * 0.1 : s * 0.36, angle]);
            break;
          case 'urat':
            marks.push([x, y, s * 0.42, s * 0.09, angle + (odd ? 0.5 : -0.5)]);
        }
      }
    c.restore();
    for (const [x, y, rx, ry, a] of marks) {
      const e = 14 * Math.min(1, scale + 0.2);
      const ok = [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].every(([dx, dy]) => this.inside(path, x + dx, y + dy));
      if (ok) this.hole(x, y, rx, ry, a);
    }
    return this;
  }

  /** Cuts everything that was collected. Call once per part, last. */
  finish(): void {
    const c = this.c;
    c.save();
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = c.strokeStyle = '#000';
    for (const p of this.punched) p.cut();
    c.restore();
    this.punched = [];
  }
}
