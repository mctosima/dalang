import { audio, meterLevel, newMeter, output } from '../sound';
import type { Table } from './table';
import type { TableState } from './types';

// Voice chat. In private rooms browsers talk to each other directly (WebRTC); whoever cannot be
// reached that way gets the voice through the game server. In public rooms everything goes through
// the server, because a direct connection would show strangers each other's IP address.

interface Peer {
  /** restarts of a failed direct connection */
  tries: number;
  pc?: RTCPeerConnection;
  el?: HTMLAudioElement;
  meter?: AnalyserNode;
  relay: boolean;
  timer: number;
  ice: RTCIceCandidateInit[];
  decoder?: AudioDecoder;
  gain?: GainNode;
  at: number;
  n: number;
}
export interface VoiceSnap {
  on: boolean;
  busy: boolean;
  muted: boolean;
  error?: string;
}

const FRAME = 1920; // 40 ms at 48 kHz
const OPUS = 0;
const MULAW = 1;

export class Voice {
  snap: VoiceSnap = { on: false, busy: false, muted: false };
  private subs = new Set<() => void>();
  private peers = new Map<string, Peer>();
  private mic?: MediaStream;
  private meter?: AnalyserNode;
  private tap?: { node: AudioWorkletNode; source: MediaStreamAudioSourceNode };
  private encoder?: AudioEncoder;
  private quiet = 0;
  private stamp = 0;
  private off: (() => void)[];
  private relayed = '';

  constructor(private table: Table) {
    this.off = [
      table.on('state', (s) => this.sync(s)),
      table.on('rtc', (e) => void this.signal(e.id, e.data)),
      table.on('frame', (e) => this.play(e.id, e.data)),
    ];
  }

  subscribe = (f: () => void) => (this.subs.add(f), () => void this.subs.delete(f));
  get = () => this.snap;
  private set(p: Partial<VoiceSnap>) {
    this.snap = { ...this.snap, ...p };
    this.subs.forEach((f) => f());
  }

  async start() {
    if (this.snap.on || this.snap.busy) return;
    this.set({ busy: true, error: undefined });
    try {
      if (!navigator.mediaDevices) throw new DOMException('', 'NotSupportedError');
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      await audio().resume();
      this.meter = newMeter();
      audio().createMediaStreamSource(this.mic).connect(this.meter);
      this.mic.getAudioTracks()[0].onended = () => this.stop();
      this.set({ on: true, busy: false, muted: false });
      this.table.send({ t: 'voice', on: true, muted: false });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      this.release();
      this.set({
        on: false, busy: false,
        error: name === 'NotAllowedError' ? 'Mikrofon belum diizinkan. Buka izin situs di bilah alamat, lalu coba lagi.'
          : name === 'NotFoundError' ? 'Mikrofon tidak ditemukan di perangkat ini.'
          : 'Mikrofon tidak bisa dibuka di peramban ini.',
      });
    }
  }

  stop() {
    if (this.snap.on) this.table.send({ t: 'voice', on: false });
    this.release();
    this.set({ on: false, busy: false, muted: false });
  }

  mute(muted: boolean) {
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.set({ muted });
    this.table.send({ t: 'voice', on: true, muted });
  }

  dispose() {
    this.off.forEach((f) => f());
    this.release();
  }

  private release() {
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.mic?.getTracks().forEach((t) => t.stop());
    this.tap?.node.disconnect();
    this.tap?.source.disconnect();
    if (this.encoder?.state === 'configured') this.encoder.close();
    this.mic = this.meter = this.tap = this.encoder = undefined;
    this.relayed = '';
  }

  /** How loud somebody is right now, 0 to 1. */
  level(id: string): number {
    if (id === this.table.snap.state?.you) return this.meter && !this.snap.muted ? meterLevel(this.meter) : 0;
    const p = this.peers.get(id);
    return p?.meter && !p.el?.muted ? meterLevel(p.meter) : 0;
  }

  private drop(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    p.pc?.close();
    if (p.el) p.el.srcObject = null;
    if (p.decoder?.state === 'configured') p.decoder.close();
    p.gain?.disconnect();
    this.peers.delete(id);
  }

  private sync(s: TableState) {
    if (!this.snap.on) return;
    if (!s.voice[s.you]) {
      this.table.send({ t: 'voice', on: true, muted: this.snap.muted }); // the connection was renewed
      for (const id of [...this.peers.keys()]) this.drop(id);
      this.relayed = '';
      return;
    }
    const others = Object.keys(s.voice).filter((id) => id !== s.you);
    for (const id of this.peers.keys()) if (!others.includes(id)) this.drop(id);
    for (const id of others) if (!this.peers.has(id)) this.meet(id, s);
    // the living must not hear the extinguished; the server guards the relayed path the same way
    const players = s.game && s.game.phase !== 'over' ? s.game.players : [];
    const alive = (id: string) => players.find((p) => p.id === id)?.alive ?? true;
    for (const [id, p] of this.peers) if (p.el) p.el.muted = alive(s.you) && !alive(id);
    this.updateRelay();
  }

  private meet(id: string, s: TableState): Peer {
    const p: Peer = { relay: s.public || !('RTCPeerConnection' in window), tries: 0, timer: 0, ice: [], at: 0, n: 0 };
    this.peers.set(id, p);
    if (p.relay) return p;
    const pc = (p.pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] }));
    this.mic?.getTracks().forEach((t) => pc.addTrack(t, this.mic!));
    pc.onicecandidate = (e) => e.candidate && this.table.send({ t: 'rtc', id, data: { ice: e.candidate.toJSON() } });
    pc.ontrack = (e) => {
      p.el ??= new Audio();
      p.el.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      p.el.autoplay = true;
      void p.el.play().catch(() => {});
      p.meter = newMeter();
      audio().createMediaStreamSource(p.el.srcObject as MediaStream).connect(p.meter);
      const now = this.table.snap.state;
      if (now) this.sync(now);
    };
    const settle = () => {
      const relay = pc.connectionState !== 'connected';
      if (relay !== p.relay) {
        p.relay = relay;
        this.updateRelay();
      }
    };
    p.timer = window.setTimeout(settle, 6000); // no direct way found: speak through the server
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') settle();
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        settle();
        // look for a direct way again a few times, ever later; until then the server carries the voice
        if (pc.connectionState === 'failed' && s.you < id && p.tries < 3) window.setTimeout(() => this.peers.get(id) === p && pc.connectionState === 'failed' && void this.offer(id, p, true), 3000 * 4 ** p.tries++);
      }
    };
    if (s.you < id) void this.offer(id, p);
    return p;
  }

  private async offer(id: string, p: Peer, iceRestart = false) {
    try {
      await p.pc!.setLocalDescription(await p.pc!.createOffer({ iceRestart }));
      this.table.send({ t: 'rtc', id, data: { sdp: p.pc!.localDescription } });
    } catch {
      /* the connection was closed meanwhile; the relay takes over */
    }
  }

  private async signal(id: string, data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) {
    const s = this.table.snap.state;
    if (!s || !this.snap.on) return;
    const p = this.peers.get(id) ?? this.meet(id, s);
    if (!p.pc) return;
    try {
      if (data.sdp) {
        await p.pc.setRemoteDescription(data.sdp);
        for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c);
        if (data.sdp.type === 'offer') {
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          this.table.send({ t: 'rtc', id, data: { sdp: p.pc.localDescription } });
        }
      } else if (data.ice) {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.ice);
        else p.ice.push(data.ice);
      }
    } catch (e) {
      console.warn('voice signalling', e);
    }
  }

  // ---------- the way through the server ----------

  private updateRelay() {
    const ids = [...this.peers].filter(([, p]) => p.relay).map(([id]) => id).sort();
    if (ids.join() === this.relayed) return;
    this.relayed = ids.join();
    this.table.send({ t: 'relay', ids });
    if (ids.length) void this.listen();
  }

  private async listen() {
    if (this.tap || !this.mic) return;
    const mic = this.mic;
    await audio().audioWorklet.addModule('/voice-worklet.js');
    if (this.tap || this.mic !== mic) return;
    const source = audio().createMediaStreamSource(mic);
    const node = new AudioWorkletNode(audio(), 'blocks', { numberOfOutputs: 0 });
    node.port.onmessage = (e: MessageEvent<Float32Array<ArrayBuffer>>) => this.pack(e.data);
    source.connect(node);
    this.tap = { node, source };
    const config: AudioEncoderConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 24000, opus: { frameDuration: 40000 } };
    if ('AudioEncoder' in window && (await AudioEncoder.isConfigSupported(config).catch(() => null))?.supported) {
      this.encoder = new AudioEncoder({
        output: (chunk) => {
          const b = new Uint8Array(chunk.byteLength + 1);
          b[0] = OPUS;
          chunk.copyTo(b.subarray(1));
          this.table.sendFrame(b);
        },
        error: () => (this.encoder = undefined), // the plain codec below takes over
      });
      this.encoder.configure(config);
    }
  }

  private pack(block: Float32Array<ArrayBuffer>) {
    if (!this.relayed || this.snap.muted) return;
    let loud = 0;
    for (const v of block) loud += v * v;
    this.quiet = Math.sqrt(loud / FRAME) < 0.004 ? this.quiet + 1 : 0;
    if (this.quiet > 12) return; // half a second of silence is not worth sending
    this.stamp += 40_000;
    if (this.encoder?.state === 'configured') {
      const data = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: FRAME, numberOfChannels: 1, timestamp: this.stamp, data: block });
      this.encoder.encode(data);
      data.close();
      return;
    }
    const b = new Uint8Array(FRAME / 3 + 1);
    b[0] = MULAW;
    for (let i = 0; i < FRAME / 3; i++) {
      const v = Math.max(-1, Math.min(1, (block[i * 3] + block[i * 3 + 1] + block[i * 3 + 2]) / 3));
      b[i + 1] = (v < 0 ? 128 : 0) | Math.round((Math.log1p(255 * Math.abs(v)) / Math.log(256)) * 127);
    }
    this.table.sendFrame(b);
  }

  private play(id: string, data: Uint8Array) {
    const p = this.peers.get(id);
    if (!p || !this.snap.on) return;
    if (data[0] === MULAW) {
      const pcm = new Float32Array(data.length - 1);
      for (let i = 0; i < pcm.length; i++) {
        const b = data[i + 1];
        pcm[i] = ((256 ** ((b & 127) / 127) - 1) / 255) * (b & 128 ? -1 : 1);
      }
      this.schedule(p, pcm, 16000);
      return;
    }
    if (!('AudioDecoder' in window)) return;
    if (p.decoder?.state !== 'configured') {
      p.decoder = new AudioDecoder({
        output: (a) => {
          const pcm = new Float32Array(a.numberOfFrames);
          a.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' });
          this.schedule(p, pcm, a.sampleRate);
          a.close();
        },
        error: () => (p.decoder = undefined),
      });
      p.decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
    }
    p.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.n++ * 40_000, data: data.slice(1) }));
  }

  private schedule(p: Peer, pcm: Float32Array<ArrayBuffer>, rate: number) {
    const c = audio();
    if (!p.gain) {
      p.gain = c.createGain();
      p.meter = newMeter();
      p.gain.connect(p.meter);
      p.gain.connect(output());
    }
    if (p.at > c.currentTime + 0.45) return; // too far behind: skip a little to catch up
    if (p.at < c.currentTime + 0.01) p.at = c.currentTime + 0.1;
    const b = c.createBuffer(1, pcm.length, rate);
    b.copyToChannel(pcm, 0);
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(p.gain);
    s.start(p.at);
    p.at += b.duration;
  }
}
