// Everything you hear except the other players: lines of the AI players, effects and music.
// The instruments are synthesised here, so there are no recordings to load or to license.

import { Gamelan } from './music';

let ctx: AudioContext | undefined;
let master: GainNode;
/** The page's only audio context. 48 kHz because the voice relay speaks Opus at that rate. */
export function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    const limit = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.connect(limit).connect(ctx.destination);
    ctx.onstatechange = music;
  }
  return ctx;
}
export const output = () => (audio(), master);

const unlock = () => {
  if (audio().state === 'suspended') void ctx!.resume();
  if (ctx!.state === 'running') for (const e of ['pointerdown', 'keydown']) removeEventListener(e, unlock);
};
for (const e of ['pointerdown', 'keydown']) addEventListener(e, unlock);

export interface Prefs {
  speech: boolean;
  effects: boolean;
  music: boolean;
  /** of the music, 0 to 1 */
  volume: number;
}
const saved = (() => {
  try {
    const { v, ...p } = JSON.parse(localStorage.getItem('suara') ?? '{}') as Partial<Prefs> & { v?: number };
    if (v !== 2) delete p.music; // music used to be off for everybody, so that was no choice
    return p as Partial<Prefs>;
  } catch {
    return {};
  }
})();
let prefs: Prefs = { speech: true, effects: true, music: true, volume: 0.6, ...saved };
const subs = new Set<() => void>();
export const sound = {
  subscribe: (f: () => void) => (subs.add(f), () => void subs.delete(f)),
  get: () => prefs,
  set(p: Partial<Prefs>) {
    prefs = { ...prefs, ...p };
    try {
      localStorage.setItem('suara', JSON.stringify({ ...prefs, v: 2 }));
    } catch {
      /* private window: the choice lasts until the page closes */
    }
    if (!prefs.speech) hush();
    music();
    subs.forEach((f) => f());
  },
};

// ---------- instruments ----------

function strike(freq: number, at: number, loud: number, decay: number, partials: [ratio: number, amount: number, decay: number][]) {
  const c = audio();
  for (const [ratio, amount, d] of partials) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = freq * ratio;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud * amount, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay * d);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + decay * d + 0.05);
  }
}
const saron = (f: number, at: number, loud: number) => strike(f, at, loud, 1.5, [[1, 1, 1], [2.76, 0.32, 0.45], [5.4, 0.14, 0.2], [1.004, 0.5, 0.9]]);
const gong = (f: number, at: number, loud: number) => strike(f, at, loud, 6, [[1, 1, 1], [1.013, 0.8, 1], [1.49, 0.35, 0.6], [2.02, 0.3, 0.45], [2.74, 0.16, 0.3]]);
function rattle(at: number, loud: number, length = 0.09) {
  const c = audio();
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * length), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = c.createBufferSource();
  const f = c.createBiquadFilter();
  const g = c.createGain();
  f.type = 'bandpass';
  f.frequency.value = 5200;
  f.Q.value = 1.4;
  g.gain.value = loud;
  s.buffer = b;
  s.connect(f).connect(g).connect(master);
  s.start(at);
}
const SCALE = [1, 1.149, 1.32, 1.516, 1.741]; // five nearly equal steps, as a slendro gamelan is tuned
const note = (i: number, base = 293) => base * SCALE[((i % 5) + 5) % 5] * 2 ** Math.floor(i / 5);

export type Effect = 'giliran' | 'suara' | 'terang' | 'gelap' | 'padam' | 'buka' | 'menang' | 'kalah';
export function effect(kind: Effect) {
  if (!prefs.effects || audio().state !== 'running') return;
  const t = audio().currentTime + 0.02;
  switch (kind) {
    case 'giliran':
      saron(note(7), t, 0.12);
      saron(note(9), t + 0.14, 0.12);
      break;
    case 'suara':
      for (let i = 0; i < 4; i++) rattle(t + i * 0.09, 0.35);
      break;
    case 'buka':
      gong(98, t, 0.3);
      rattle(t, 0.3, 0.2);
      break;
    case 'terang':
      [0, 2, 4, 5, 7, 9].forEach((n, i) => saron(note(n), t + i * 0.09, 0.1));
      gong(110, t + 0.55, 0.32);
      break;
    case 'gelap':
      gong(58, t, 0.5);
      gong(61.5, t + 0.04, 0.4);
      for (let i = 0; i < 7; i++) rattle(t + i * 0.07, 0.4 - i * 0.04);
      break;
    case 'padam':
      gong(52, t, 0.55);
      [9, 7, 5, 4, 2, 0].forEach((n, i) => saron(note(n, 220), t + 0.2 + i * 0.16, 0.08));
      break;
    case 'menang':
      [0, 2, 4, 5, 4, 5, 7, 9, 10].forEach((n, i) => saron(note(n), t + i * 0.16, 0.11));
      gong(110, t + 1.45, 0.4);
      break;
    case 'kalah':
      [5, 4, 2, 1, 0].forEach((n, i) => saron(note(n, 220), t + i * 0.3, 0.1));
      gong(55, t + 1.5, 0.5);
  }
}

// ---------- music ----------

let gamelan: Gamelan | undefined;
let mood = 0;
let others = () => false;
/** 0 calm to 1 dark */
export function setMood(dark: number) {
  mood = dark;
  if (gamelan) gamelan.mood = dark;
}
/** Lets the music step back while somebody speaks in the voice chat. */
export const heed = (f: () => boolean) => void (others = f);
/** Browsers allow sound only after the first click or key; until then this waits. */
export const playing = () => !!gamelan?.running;
function music() {
  if (!prefs.music || ctx?.state !== 'running') return gamelan?.stop();
  gamelan ??= new Gamelan(ctx, master);
  gamelan.mood = mood;
  gamelan.volume = prefs.volume;
  gamelan.talking = () => !!now || others();
  gamelan.start();
}

// ---------- lines of the AI players ----------

let now: { id: string; meter?: AnalyserNode; stop: () => void } | undefined;
const line2: { id: string; mp3: ArrayBuffer }[] = [];
const wave = new Float32Array(512);
export function meterLevel(a: AnalyserNode): number {
  a.getFloatTimeDomainData(wave);
  let s = 0;
  for (const v of wave) s += v * v;
  return Math.min(1, Math.sqrt(s / wave.length) * 5.5);
}
export function newMeter(): AnalyserNode {
  const a = audio().createAnalyser();
  a.fftSize = 512;
  return a;
}

export function speak(id: string, mp3: ArrayBuffer) {
  if (!prefs.speech) return;
  if (line2.length < 3) line2.push({ id, mp3 });
  if (!now) void nextLine();
}
async function nextLine() {
  const l = line2.shift();
  if (!l) return;
  now = { id: l.id, stop: () => {} };
  try {
    const buffer = await audio().decodeAudioData(l.mp3);
    const s = audio().createBufferSource();
    const meter = newMeter();
    s.buffer = buffer;
    s.connect(meter).connect(master);
    now = { id: l.id, meter, stop: () => s.stop() };
    s.onended = finished;
    s.start();
  } catch {
    finished();
  }
}
function finished() {
  now = undefined;
  void nextLine();
}
/** The browser reads the line itself when Microsoft's voices did not answer in time. */
export function speakLocally(id: string, text: string, who?: 'andi' | 'gadis') {
  if (!prefs.speech || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'id-ID';
  u.voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith('id')) ?? null;
  u.pitch = who === 'andi' ? 0.75 : 1.25;
  const me = { id, stop: () => speechSynthesis.cancel() };
  u.onstart = () => void (now = me);
  u.onend = u.onerror = () => now === me && finished();
  speechSynthesis.speak(u);
}
function hush() {
  line2.length = 0;
  now?.stop();
}
/** How loud the AI player is right now, 0 to 1. */
export function speechLevel(id: string): number {
  if (now?.id !== id) return 0;
  return now.meter ? meterLevel(now.meter) : 0.35 + 0.25 * Math.sin(performance.now() / 70);
}
