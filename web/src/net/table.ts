import { socketUrl } from './api';
import type { ChatMsg, EmoteKind, TableState } from './types';

export interface Snap {
  status: 'connecting' | 'open' | 'lost' | 'closed';
  /** why the server closed the door for good */
  reason?: string;
  state: TableState | null;
  /** performance.now() at which the clock acts */
  deadline: number | null;
  chats: ChatMsg[];
  draft: string[];
  error?: { text: string; about: string; n: number };
}
export interface Events {
  emote: { by: string; kind: EmoteKind; id: string };
  chat: ChatMsg;
  speech: { id: string; mp3: ArrayBuffer };
  frame: { id: string; data: Uint8Array };
  rtc: { id: string; data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit } };
  state: TableState;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** One seat at one table: keeps the connection alive and holds the latest picture of the table. */
export class Table {
  snap: Snap = { status: 'connecting', state: null, deadline: null, chats: [], draft: [] };
  private subs = new Set<() => void>();
  private handlers: { [K in keyof Events]?: Set<(e: Events[K]) => void> } = {};
  private ws?: WebSocket;
  private tries = 0;
  private timer = 0;
  private beat = 0;
  private heard = 0;
  private errors = 0;
  private done = false;

  constructor(readonly code: string) {
    addEventListener('online', this.now);
    document.addEventListener('visibilitychange', this.now);
    this.beat = window.setInterval(() => {
      if (this.ws?.readyState !== WebSocket.OPEN) return;
      if (performance.now() - this.heard > 50_000) this.ws.close(); // half-open connection
      else this.send({ t: 'ping' });
    }, 20_000);
    this.open();
  }

  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  };
  get = () => this.snap;
  private set(p: Partial<Snap>) {
    this.snap = { ...this.snap, ...p };
    for (const f of this.subs) f();
  }
  on<K extends keyof Events>(k: K, f: (e: Events[K]) => void): () => void {
    const set = ((this.handlers[k] as Set<(e: Events[K]) => void> | undefined) ??= new Set() as never) as Set<(e: Events[K]) => void>;
    set.add(f);
    return () => void set.delete(f);
  }
  private emit<K extends keyof Events>(k: K, e: Events[K]) {
    (this.handlers[k] as Set<(e: Events[K]) => void> | undefined)?.forEach((f) => f(e));
  }

  private now = () => {
    if (this.snap.status === 'lost' && !document.hidden) {
      clearTimeout(this.timer);
      this.open();
    }
  };

  private open() {
    if (this.done) return;
    const ws = (this.ws = new WebSocket(socketUrl(this.code)));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.heard = performance.now();
      this.tries = 0;
    };
    ws.onmessage = (e) => {
      this.heard = performance.now();
      if (typeof e.data === 'string') this.receive(JSON.parse(e.data));
      else {
        const raw = new Uint8Array(e.data as ArrayBuffer);
        const id = hex(raw.subarray(1, 9));
        if (raw[0] === 1) this.emit('frame', { id, data: raw.slice(9) });
        else if (raw[0] === 2) this.emit('speech', { id, mp3: raw.slice(9).buffer });
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws || this.done) return;
      if ([4000, 4001, 4003, 4004].includes(e.code)) {
        this.set({ status: 'closed', reason: e.code === 4000 ? undefined : e.reason });
        return;
      }
      this.set({ status: 'lost' });
      this.timer = window.setTimeout(() => this.open(), Math.min(8000, 400 * 2 ** this.tries++) + Math.random() * 300);
    };
  }

  private receive(m: { t: string } & Record<string, never>) {
    switch (m.t) {
      case 'state': {
        const state = m as unknown as TableState;
        const old = this.snap.state?.game;
        const moved = old?.phase !== state.game?.phase || old?.lurah !== state.game?.lurah;
        this.set({ status: 'open', state, deadline: state.left === null ? null : performance.now() + state.left, draft: moved ? [] : this.snap.draft });
        this.emit('state', state);
        break;
      }
      case 'chats':
        this.set({ chats: m.list ?? [] });
        break;
      case 'chat': {
        const msg: ChatMsg = { ...(m.msg as ChatMsg), heard: Date.now() };
        this.set({ chats: [...this.snap.chats.slice(-150), msg] });
        this.emit('chat', msg);
        break;
      }
      case 'emote':
        this.emit('emote', m as unknown as Events['emote']);
        break;
      case 'draft':
        this.set({ draft: m.ids ?? [] });
        break;
      case 'voice':
        if (this.snap.state) {
          const state = { ...this.snap.state, voice: m.voice as TableState['voice'] };
          this.set({ state });
          this.emit('state', state);
        }
        break;
      case 'rtc':
        this.emit('rtc', m as unknown as Events['rtc']);
        break;
      case 'error':
        this.set({ error: { text: m.text, about: m.about, n: ++this.errors } });
    }
  }

  send(m: { t: string; [k: string]: unknown }) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
  sendFrame(b: Uint8Array<ArrayBuffer>) {
    if (this.ws?.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 20_000) this.ws.send(b);
  }
  clearError() {
    this.set({ error: undefined });
  }

  dispose() {
    this.done = true;
    clearTimeout(this.timer);
    clearInterval(this.beat);
    removeEventListener('online', this.now);
    document.removeEventListener('visibilitychange', this.now);
    this.ws?.close();
  }
}
