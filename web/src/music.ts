// The background music: a small Javanese gamelan that plays by itself. It follows the form of a
// ketawang (kethuk and kempyang, kenong on 8 and 16, kempul on 12, the great gong on 16), with
// melodies written for this game. Bright evenings are
// in slendro; the more dark lakon have been staged, the more often it turns to pelog.
// The instruments are drawn into short buffers once, so playing costs next to nothing.

type Partial = [ratio: number, amount: number, seconds: number];
/** Metal rings as a few fading tones that are not quite in tune with each other. */
const METAL = {
  gong: { attack: 0.03, partials: [[1, 1, 7], [1.019, 0.7, 7], [1.5, 0.22, 4], [1.99, 0.34, 3.4], [2.73, 0.12, 2], [3.9, 0.05, 1]] },
  kempul: { attack: 0.016, partials: [[1, 1, 3.4], [1.012, 0.5, 3.4], [1.51, 0.25, 2], [2.02, 0.24, 1.6], [2.8, 0.08, 0.9]] },
  kenong: { attack: 0.006, partials: [[1, 1, 2.4], [1.005, 0.4, 2.2], [1.52, 0.2, 1.1], [2.9, 0.12, 0.5]] },
  kethuk: { attack: 0.003, partials: [[1, 1, 0.2], [1.58, 0.5, 0.12], [2.6, 0.2, 0.06]] },
  slenthem: { attack: 0.014, partials: [[1, 1, 3.4], [1.004, 0.3, 3], [2.72, 0.05, 0.6]] },
  saron: { attack: 0.004, partials: [[1, 1, 1.7], [1.004, 0.4, 1.4], [2.76, 0.26, 0.5], [5.4, 0.09, 0.17]] },
  gender: { attack: 0.007, partials: [[1, 1, 1.9], [2.74, 0.1, 0.4], [5.3, 0.025, 0.1]] },
  bonang: { attack: 0.004, partials: [[1, 1, 1], [1.51, 0.28, 0.5], [2.41, 0.16, 0.28], [3.3, 0.06, 0.14]] },
} satisfies Record<string, { attack: number; partials: Partial[] }>;
type Metal = keyof typeof METAL;
/** the pitch each buffer is drawn at; others are reached by playing it faster or slower */
const DRAWN: Record<Metal, number> = { gong: 73, kempul: 147, kenong: 330, kethuk: 311, slenthem: 180, saron: 380, gender: 440, bonang: 520 };

const cents = (...c: number[]) => c.map((v) => 2 ** (v / 1200));
const SLENDRO = cents(0, 240, 480, 720, 960);
const PELOG = cents(0, 120, 270, 670, 785);
const BASE = 293;

/** Four groups of four; the last note falls together with the gong. */
const LINES = [
  [1, 0, 1, -1, 1, 0, 2, 1, 2, 2, 3, 2, 1, 2, 1, 0],
  [2, 3, 2, 1, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 3, 2],
  [4, 3, 2, 3, 5, 4, 3, 2, 4, 3, 2, 1, 2, 1, 0, -1],
  [0, 1, 2, 1, 3, 2, 1, 2, 4, 5, 4, 3, 2, 3, 1, 0],
  [-1, 0, 2, 1, 2, 3, 2, 0, 3, 4, 3, 2, 1, 0, 1, -1],
];

export class Gamelan {
  private c: BaseAudioContext;
  private bus: GainNode;
  private dry: GainNode;
  private wet: GainNode;
  private rings = new Map<Metal, AudioBuffer>();
  private drum?: AudioBuffer;
  private breath?: AudioBuffer;
  private seats = new Map<string, AudioNode>();
  private next = 0;
  private beat = 0;
  private line = 0;
  private scale = SLENDRO;
  private flute = false;
  private timer = 0;
  private level = 0;
  /** 0 calm to 1 dark */
  mood = 0;
  volume = 0.6;
  /** says whether somebody is speaking; the music then steps back */
  talking = () => false;

  constructor(c: BaseAudioContext, out: AudioNode) {
    this.c = c;
    this.bus = c.createGain();
    this.bus.gain.value = 0;
    this.dry = c.createGain();
    this.wet = c.createGain();
    this.wet.gain.value = 0.42;
    const hall = c.createConvolver();
    hall.buffer = this.hall();
    this.dry.connect(this.bus);
    this.wet.connect(hall).connect(this.bus);
    this.bus.connect(out);
  }

  /** Draws the instruments with pauses in between, so that the page stays smooth. */
  async prepare(breath: () => Promise<unknown> = () => new Promise((r) => setTimeout(r, 30))) {
    for (const k of Object.keys(METAL) as Metal[]) {
      this.rings.set(k, this.ring(k));
      await breath();
    }
    this.drum = this.skin();
    this.breath = this.noise(1);
  }

  get running() {
    return !!this.timer;
  }
  start() {
    if (this.timer) return;
    if (!this.breath) {
      if (!this.rings.size) void this.prepare().then(() => this.wanted && this.start());
      this.wanted = true;
      return;
    }
    this.next = this.c.currentTime + 1.2;
    this.beat = 0;
    this.timer = window.setInterval(this.tick, 250);
    this.tick();
  }
  stop() {
    this.wanted = false;
    clearInterval(this.timer);
    this.timer = 0;
    this.fade(0, 0.25);
  }
  private wanted = false;

  private fade(to: number, slow: number) {
    if (Math.abs(to - this.level) < 0.004) return;
    this.level = to;
    this.bus.gain.setTargetAtTime(to, this.c.currentTime, slow);
  }

  private tick = () => {
    if (document.hidden) {
      this.fade(0, 0.3);
      this.next = Math.max(this.next, this.c.currentTime + 1.2);
      return;
    }
    const quiet = this.talking();
    this.fade(this.volume * (quiet ? 0.3 : 1), quiet ? 0.12 : 0.9);
    this.play(this.c.currentTime + 1.3);
  };

  /** Writes down all beats up to the given time. */
  play(until: number) {
    while (this.next < until) {
      const i = this.beat % 16;
      if (i === 0) this.turn();
      const slow = [1.05, 1.1, 1.18][i - 13] ?? 1; // the piece leans back before the gong
      const d = (0.94 - 0.1 * this.mood) * slow;
      this.next = Math.max(this.next, this.c.currentTime + d);
      this.write(i, this.next, d);
      this.next += d;
      this.beat++;
    }
  }

  private turn() {
    let n = Math.floor(Math.random() * LINES.length);
    if (n === this.line) n = (n + 1) % LINES.length;
    this.line = n;
    this.scale = Math.random() < (this.mood - 0.15) * 1.8 ? PELOG : SLENDRO;
    this.flute = this.beat > 0 && Math.random() < 0.55;
  }

  private pitch(i: number) {
    return BASE * this.scale[((i % 5) + 5) % 5] * 2 ** Math.floor(i / 5);
  }

  private write(i: number, t: number, d: number) {
    const m = LINES[this.line];
    const at = m[i];
    const full = this.beat >= 16; // the first round is played by a few only
    // the frame: gong, kenong, kempul and the short kethuk
    if (i === 15) this.hit('gong', this.pitch(at < 2 ? at : at - 5) / 4, t, 0.5, 0);
    if (i === 7 || i === 15) this.hit('kenong', this.pitch(at), t, 0.13, 0.35);
    if (i === 11) this.hit('kempul', this.pitch(at) / 2, t, 0.2, -0.3);
    if (i % 4 === 1) this.hit('kethuk', this.pitch(1), t, 0.05, 0.45);
    else if (i % 2 === 0) this.hit('kethuk', this.pitch(4) * 2, t, 0.012, 0.45); // the small kempyang
    // the melody, low and soft, with the brighter saron on the strong beats
    this.hit('slenthem', this.pitch(at) / 2, t, 0.21, -0.15);
    if (i % 2 || this.mood > 0.6) this.hit('saron', this.pitch(at), t, i % 4 === 3 ? 0.055 : 0.035, 0.2);
    if (!full) return;
    // the peking says every note twice, an octave higher
    for (const k of [0, 1]) this.hit('saron', this.pitch(at) * 2, t - (d * k) / 2, 0.011, 0.3);
    // gender and bonang walk ahead of the melody and arrive with it
    const from = m[Math.max(0, i - 1)];
    const walk = [[2, 1, 0], [1, 2, 0], [0, 1, -1], [2, 0, 1]][(i * 7 + this.line) % 4];
    if (i % 2) {
      walk.forEach((w, k) => this.hit('gender', this.pitch(at + 5 + w), t - (d * (3 - k)) / 4, 0.036 + k * 0.006, -0.4));
      this.hit('gender', this.pitch(at + 5), t, 0.06, -0.4);
    } else if (Math.random() < 0.7) this.hit('gender', this.pitch(from + 5), t - d / 2, 0.032, -0.4);
    if (i % 4 >= 2) {
      this.hit('bonang', this.pitch(m[i - (i % 2)] + 5), t - d / 2, 0.022, 0.5);
      this.hit('bonang', this.pitch(at + 5), t, 0.028, 0.5);
    }
    // the drum keeps low, and grows restless when the night grows dark
    const drums: Record<number, number> = { 3: 0.7, 6: 0.55, 7: 0.8, 11: 0.6, 13: 0.6, 14: 0.75, 15: 1 };
    if (drums[i]) this.tap(t, 0.13 * drums[i], 1);
    if (this.mood > 0.45 && i % 2 === 0) this.tap(t - d / 2, 0.05 + this.mood * 0.05, 1.5);
    if (this.flute && i === 7) this.phrase(t + d, d, m);
  }

  private hit(k: Metal, f: number, t: number, loud: number, pan: number) {
    const s = this.c.createBufferSource();
    const g = this.c.createGain();
    s.buffer = this.rings.get(k)!;
    s.playbackRate.value = f / DRAWN[k];
    g.gain.value = loud * (0.88 + Math.random() * 0.24);
    s.connect(g).connect(this.seat(pan));
    s.start(Math.max(0, t + (Math.random() - 0.5) * 0.014)); // nobody plays like a clock
  }
  private tap(t: number, loud: number, rate: number) {
    const s = this.c.createBufferSource();
    const g = this.c.createGain();
    s.buffer = this.drum!;
    s.playbackRate.value = rate * (0.97 + Math.random() * 0.06);
    g.gain.value = loud;
    s.connect(g).connect(this.seat(0.1));
    s.start(Math.max(0, t));
  }
  private seat(pan: number): AudioNode {
    const key = String(pan);
    let p = this.seats.get(key);
    if (!p) {
      const s = this.c.createStereoPanner();
      s.pan.value = pan;
      s.connect(this.dry);
      s.connect(this.wet);
      this.seats.set(key, (p = s));
    }
    return p;
  }

  /** The suling sings over the second half and rests on the note of the gong. */
  private phrase(t: number, d: number, m: number[]) {
    const c = this.c;
    const end = m[15] + 5;
    const notes: [step: number, beats: number][] = [[m[9] + 5, 1.5], [m[11] + 6, 2], [m[13] + 5, 1.2], [end + 1, 0.8], [end, 2.6]];
    const o = c.createOscillator();
    const soft = c.createBiquadFilter();
    const g = c.createGain();
    const air = c.createBufferSource();
    const band = c.createBiquadFilter();
    const airy = c.createGain();
    const shake = c.createOscillator();
    const depth = c.createGain();
    o.type = 'triangle';
    soft.type = 'lowpass';
    soft.frequency.value = 1900;
    air.buffer = this.breath!;
    air.loop = true;
    band.type = 'bandpass';
    band.Q.value = 5;
    airy.gain.value = 0.16;
    shake.frequency.value = 5.1;
    g.gain.setValueAtTime(0, t);
    let at = t;
    notes.forEach(([step, beats], i) => {
      const f = this.pitch(step);
      const long = beats * d;
      if (i) o.frequency.setTargetAtTime(f, at, 0.028);
      else o.frequency.setValueAtTime(f * 0.97, at), o.frequency.setTargetAtTime(f, at, 0.05);
      band.frequency.setTargetAtTime(f * 2, at, 0.03);
      g.gain.setTargetAtTime(0.042, at, 0.09);
      g.gain.setTargetAtTime(i === notes.length - 1 ? 0 : 0.022, at + long * 0.62, 0.22);
      depth.gain.setTargetAtTime(0, at, 0.02);
      depth.gain.setTargetAtTime(f * 0.009, at + long * 0.35, 0.18);
      at += long;
    });
    shake.connect(depth).connect(o.frequency);
    o.connect(soft).connect(g);
    air.connect(band).connect(airy).connect(g);
    g.connect(this.seat(-0.2));
    for (const n of [o, air, shake]) {
      n.start(t);
      n.stop(at + 1.6);
    }
  }

  // ---------- drawing the instruments ----------

  private ring(k: Metal): AudioBuffer {
    const { attack, partials } = METAL[k] as { attack: number; partials: Partial[] };
    const rate = this.c.sampleRate;
    const n = Math.ceil(rate * Math.max(...partials.map((p) => p[2])));
    const b = this.c.createBuffer(1, n, rate);
    const d = b.getChannelData(0);
    const sum = partials.reduce((s, p) => s + p[1], 0);
    for (const [ratio, amount, seconds] of partials) {
      // a resonator gives a fading sine for two multiplications a sample
      const w = (2 * Math.PI * DRAWN[k] * ratio) / rate;
      const r = Math.exp(-6.9 / (seconds * rate));
      const a = 2 * r * Math.cos(w);
      let y1 = 0;
      let y2 = -Math.sin(w) / r;
      const loud = amount / sum;
      for (let i = 0; i < n; i++) {
        const y = a * y1 - r * r * y2;
        d[i] += y * loud;
        y2 = y1;
        y1 = y;
      }
    }
    const rise = Math.ceil(attack * rate);
    for (let i = 0; i < rise; i++) d[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / rise);
    const tail = Math.ceil(0.05 * rate);
    for (let i = 0; i < tail; i++) d[n - 1 - i] *= i / tail;
    return b;
  }
  private skin(): AudioBuffer {
    const rate = this.c.sampleRate;
    const b = this.c.createBuffer(1, Math.ceil(rate * 0.5), rate);
    const d = b.getChannelData(0);
    let phase = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / rate;
      phase += (2 * Math.PI * (82 + 46 * Math.exp(-t * 26))) / rate;
      d[i] = Math.sin(phase) * Math.exp(-t * 9) * Math.min(1, t * 400) * (1 - i / d.length) + (Math.random() - 0.5) * 0.25 * Math.exp(-t * 160);
    }
    return b;
  }
  private noise(seconds: number): AudioBuffer {
    const b = this.c.createBuffer(1, Math.ceil(this.c.sampleRate * seconds), this.c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  /** The echo of an open wooden pavilion. */
  private hall(): AudioBuffer {
    const rate = this.c.sampleRate;
    const b = this.c.createBuffer(2, Math.ceil(rate * 1.9), rate);
    for (const ch of [0, 1]) {
      const d = b.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / rate;
        low += (Math.random() * 2 - 1 - low) * (0.5 * Math.exp(-t * 1.6) + 0.06); // treble dies first
        d[i] = low * Math.exp(-t * 3.4) * Math.min(1, t * 90);
      }
    }
    return b;
  }
}
