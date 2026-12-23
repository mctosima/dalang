import { Switch } from '@base-ui/react/switch';
import { Check, LogOut, MessageCircle, Mic, MicOff, Music, PhoneOff, Settings2, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Table } from '../net/table';
import type { ChatMsg, TableState } from '../net/types';
import { Voice } from '../net/voice';
import { effect, heed, sound, speak, speakLocally, speechLevel } from '../sound';
import { claimText } from '../text';
import { Intro, introSeen } from './Intro';
import { Button, cn, Confirm, IconButton, Modal } from './kit';
import { Lobby } from './Lobby';
import { Play } from './Play';
import { Rules } from './Rules';
import { gesture, plate, useScene, useStageState } from './scene';
import { naming } from './Side';

export function useWide(): boolean {
  const q = '(min-width: 1024px)';
  return useSyncExternalStore((f) => {
    const m = matchMedia(q);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, () => matchMedia(q).matches);
}

export function Room({ code, go }: { code: string; go: (p: string) => void }) {
  const [link, setLink] = useState<{ table: Table; voice: Voice } | null>(null);
  useEffect(() => {
    document.documentElement.classList.add('di-meja');
    return () => document.documentElement.classList.remove('di-meja');
  }, []);
  useEffect(() => {
    const table = new Table(code);
    const voice = new Voice(table);
    const off = [
      table.on('speech', (e) => speak(e.id, e.mp3)),
      table.on('chat', (m) => m.speech === 'browser' && m.text && speakLocally(m.by, m.text, m.voice)),
      table.on('emote', (e) => gesture(e.by, e.kind, e.id || undefined)),
    ];
    setLink({ table, voice });
    if (import.meta.env.DEV) Object.assign(window, { table, voice });
    return () => {
      off.forEach((f) => f());
      voice.dispose();
      table.dispose();
      setLink(null);
    };
  }, [code]);
  return link ? <Connected key={code} {...link} go={go} /> : null;
}

function Connected({ table, voice, go }: { table: Table; voice: Voice; go: (p: string) => void }) {
  const snap = useSyncExternalStore(table.subscribe, table.get);
  const level = useRef((id: string) => Math.max(voice.level(id), speechLevel(id))).current;
  const s = snap.state;
  const [intro, setIntro] = useState(() => !introSeen());
  if (intro && s?.game) setIntro(false); // the game does not wait for readers
  useEffect(() => {
    heed(() => Object.keys(table.get().state?.voice ?? {}).some((id) => voice.level(id) > 0.05));
    return () => heed(() => false);
  }, [table, voice]);
  useEffect(() => {
    if (snap.status === 'closed' && !snap.reason) go('/');
  }, [snap.status, snap.reason, go]);
  useEffect(() => {
    if (!snap.error) return;
    const t = setTimeout(() => table.clearError(), 5000);
    return () => clearTimeout(t);
  }, [snap.error, table]);
  if (snap.status === 'closed') return <Message title="Meja ini tertutup untuk Anda" text={(snap.reason || 'Anda sudah keluar') + '.'} go={go} />;
  if (!s) return <Message title={snap.status === 'lost' ? 'Koneksi terputus' : 'Mencari meja…'} text={snap.status === 'lost' ? 'Mencoba menyambung lagi. Tempat duduk Anda tetap disimpan.' : ''} go={go} />;
  return (
    <>
      {s.game ? <Play snap={snap} table={table} voice={voice} level={level} /> : intro ? <Intro end="Duduk di meja" onDone={() => setIntro(false)} />
        : <Lobby snap={snap} table={table} voice={voice} level={level} onIntro={() => setIntro(true)} />}
      {snap.status === 'lost' && <p role="status" className="fixed inset-x-0 top-16 z-30 mx-auto w-fit rounded-kulit border border-merah bg-kayu px-4 py-2">Koneksi terputus. Menyambung lagi…</p>}
      <div aria-live="assertive" className="pointer-events-none fixed inset-x-0 top-28 z-30 flex justify-center px-4">
        {snap.error && <p key={snap.error.n} className="muncul rounded-kulit border border-merah bg-kayu px-4 py-2">{snap.error.text[0].toUpperCase() + snap.error.text.slice(1)}.</p>}
      </div>
    </>
  );
}

function Message({ title, text, go }: { title: string; text: string; go: (p: string) => void }) {
  useScene({ seats: [], view: 'shadow', focus: '', bright: 0, dark: 0 });
  return (
    <main className="fixed inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center">
      <h1 className="text-3xl">{title}</h1>
      <p role="status" className="max-w-[40ch] first-letter:uppercase">{text}</p>
      <Button onClick={() => go('/')}>Kembali ke depan</Button>
    </main>
  );
}

// ---------- shared by lobby and play ----------

export function VoiceControls({ voice }: { voice: Voice }) {
  const v = useSyncExternalStore(voice.subscribe, voice.get);
  if (!v.on)
    return (
      <Modal title="Suara belum tersambung" open={!!v.error} onOpenChange={() => void voice.stop()}
        trigger={<Button kind="biasa" disabled={v.busy} onClick={(e) => (e.preventDefault(), void voice.start())}><Mic aria-hidden className="size-5" /><span className="max-sm:sr-only">{v.busy ? 'Menyambung…' : 'Ikut bicara'}</span></Button>}>
        <p>{v.error}</p>
      </Modal>
    );
  return (
    <div className="flex">
      <IconButton label={v.muted ? 'Nyalakan mikrofon' : 'Bisukan mikrofon'} aria-pressed={v.muted} onClick={() => voice.mute(!v.muted)} className={v.muted ? 'text-merah' : 'text-api'}>
        {v.muted ? <MicOff aria-hidden className="size-5" /> : <Mic aria-hidden className="size-5" />}
      </IconButton>
      <IconButton label="Tinggalkan obrolan suara" onClick={() => voice.stop()}><PhoneOff aria-hidden className="size-5" /></IconButton>
    </div>
  );
}

export function MusicButton({ className }: { className?: string }) {
  const { music } = useSyncExternalStore(sound.subscribe, sound.get);
  return (
    <IconButton label="Musik latar" aria-pressed={music} onClick={() => sound.set({ music: !music })} className={cn('relative', music ? 'text-api' : 'text-abu', className)}>
      <Music aria-hidden className="size-5" />
      {!music && <span aria-hidden className="absolute h-0.5 w-6 rotate-45 bg-current" />}
    </IconButton>
  );
}

export function Menu({ s, table, onIntro }: { s: TableState; table: Table; onIntro?: () => void }) {
  const p = useSyncExternalStore(sound.subscribe, sound.get);
  const running = s.game && s.game.phase !== 'over';
  const silent = !p.speech && !p.effects && !p.music;
  return (
    <Modal title="Pengaturan" trigger={<IconButton label="Pengaturan"><Settings2 aria-hidden className="size-5" /></IconButton>}>
      <div className="divide-y divide-garis">
        {([['speech', 'Suara pemain AI'], ['effects', 'Efek suara'], ['music', 'Musik latar']] as const).map(([k, title]) => (
          <label key={k} className="flex min-h-13 cursor-pointer items-center justify-between gap-4">
            {title}
            <Switch.Root checked={p[k]} onCheckedChange={(on) => (sound.set({ [k]: on }), on && k === 'effects' && effect('giliran'))}
              className="h-7 w-12 cursor-pointer rounded-full border border-tepi bg-malam p-0.5 transition-colors duration-150 data-[checked]:border-api data-[checked]:bg-api">
              <Switch.Thumb className="block size-5 rounded-full bg-tulang transition-transform duration-150 data-[checked]:translate-x-5 data-[checked]:bg-malam" />
            </Switch.Root>
          </label>
        ))}
        <label className={cn('flex min-h-13 items-center justify-between gap-4', !p.music && 'text-abu')}>
          Volume musik
          <input type="range" min={0.1} max={1} step={0.1} value={p.volume} disabled={!p.music} onChange={(e) => sound.set({ volume: Number(e.target.value) })} className="h-11 w-40 cursor-pointer accent-api disabled:cursor-not-allowed disabled:opacity-45" />
        </label>
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm text-abu">{silent ? <VolumeX aria-hidden className="size-4" /> : <Volume2 aria-hidden className="size-4" />}{silent ? 'Semua suara mati, kecuali obrolan suara.' : 'Obrolan suara diatur lewat tombol mikrofon.'}</p>
      <details className="mt-4 border-t border-garis pt-2">
        <summary className="min-h-11 cursor-pointer content-center text-lg">Cara main</summary>
        <Rules />
      </details>
      {onIntro && <Button kind="polos" className="-ml-4 text-lg" onClick={onIntro}>Putar pembuka lagi</Button>}
      <div className="mt-4 border-t border-garis pt-4">
        {running
          ? <Confirm title="Tinggalkan permainan?" text="Bot akan menggantikan Anda. Selama permainan berjalan, Anda bisa duduk lagi lewat tautan yang sama." action="Tinggalkan"
              onConfirm={() => location.assign('/')} trigger={<Button><LogOut aria-hidden className="size-5" />Tinggalkan permainan</Button>} />
          : <Button onClick={() => table.send({ t: 'leave' })}><LogOut aria-hidden className="size-5" />Keluar dari meja</Button>}
      </div>
    </Modal>
  );
}

export function ChatToggle({ unread, onClick }: { unread: number; onClick: () => void }) {
  return (
    <Button onClick={onClick} aria-label={unread ? `Obrolan, ${unread} pesan baru` : 'Obrolan'}>
      <MessageCircle aria-hidden className="size-5" />{unread > 0 && <span className="font-bold text-api tabular-nums">{unread}</span>}
    </Button>
  );
}

/** Counts messages that arrived while the chat was not visible. */
export function useUnread(chats: ChatMsg[], visible: boolean): number {
  const last = chats.at(-1)?.id ?? 0;
  const [seen, setSeen] = useState(last);
  if (visible && seen !== last) setSeen(last);
  return visible ? 0 : chats.filter((c) => c.id > seen).length;
}

export interface Tag {
  /** office or known role, shown under the name */
  sub?: string;
  tone?: 'api' | 'merah';
  mark?: string;
  /** yes or no, drawn as a small sign on phones */
  ok?: boolean;
  dim?: boolean;
  pick?: () => void;
  picked?: boolean;
}

/** Name plates that follow the puppets on the 3D stage, or a plain grid when there is no stage. */
export function Plates({ snap, level, tags }: { snap: { state: TableState | null; chats: ChatMsg[] }; level: (id: string) => number; tags: Record<string, Tag> }) {
  const s = snap.state!;
  const flat = useStageState() === 'none';
  const name = naming(s);
  const now = useNow(1000);
  const wide = useWide();
  const said = new Map<string, ChatMsg>(); // the latest lines float above their speakers for a moment
  if (wide) for (const m of snap.chats.slice(-3)) if (m.heard && now - m.heard < 6500) said.set(m.by, m);
  return (
    <ul aria-label="Pemain" className={flat ? 'fixed inset-x-0 top-20 z-0 mx-auto flex max-w-3xl flex-wrap justify-center gap-2 p-4 lg:right-88' : 'contents'}>
      {s.seats.map((p) => {
        const t = tags[p.id] ?? {};
        const talk = said.get(p.id);
        const Plate = t.pick ? 'button' : 'div';
        return (
          <li key={p.id} ref={flat ? undefined : plate(p.id)} className={flat ? '' : 'pointer-events-none fixed top-0 left-0 z-0 size-0'}>
            {talk && !flat && (
              <p className="muncul absolute bottom-1 left-0 w-max max-w-44 -translate-x-1/2 border border-malam/40 rounded-kulit bg-tulang px-2.5 py-1.5 text-sm leading-tight text-malam max-lg:max-w-32">
                <span className="line-clamp-4">{talk.claim ? claimText(talk.claim, name) : talk.text}</span>
              </p>
            )}
            <Plate
              {...(t.pick ? { type: 'button' as const, onClick: t.pick, 'aria-pressed': !!t.picked } : {})}
              className={cn(
                flat ? 'flex min-w-28 flex-col items-center rounded-kulit bg-kayu p-2'
                  : 'pointer-events-auto absolute left-[calc(var(--w,80px)/-2)] flex h-[calc(var(--h,160px)+2.6rem)] w-(--w,80px) flex-col items-center justify-end rounded-kulit',
                t.pick && 'cursor-pointer border-2 border-dashed border-api/70 hover:border-solid', t.picked && 'border-solid border-api', !t.pick && 'border-2 border-transparent')}
            >
              <span className={cn('flex w-max max-w-36 flex-col items-center rounded-[4px] bg-malam/85 px-2 py-0.5 text-center text-sm leading-tight max-lg:max-w-18 max-lg:px-1.5 max-lg:text-[0.8rem]', t.dim && 'opacity-60')}>
                <span className="flex max-w-full items-center gap-1">
                  <Talking id={p.id} level={level} voice={s.voice[p.id]} />
                  {!wide && t.ok !== undefined && (t.ok ? <Check aria-label={t.mark} className="size-3.5 shrink-0 text-api" /> : <X aria-label={t.mark} className="size-3.5 shrink-0 text-merah" />)}
                  <span className="truncate font-bold">{p.id !== s.you ? p.name : wide ? `${p.name} (Anda)` : 'Anda'}</span>
                </span>
                {t.sub && <span className={t.tone === 'merah' ? 'font-bold text-merah' : 'font-bold text-api'}>{t.sub}</span>}
                {((t.mark && (wide || t.ok === undefined)) || !p.online) && <span className="text-tulang">{p.online ? t.mark : 'terputus'}</span>}
              </span>
            </Plate>
          </li>
        );
      })}
    </ul>
  );
}

function Talking({ id, level, voice }: { id: string; level: (id: string) => number; voice?: { muted: boolean } }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const t = setInterval(() => {
      if (ref.current) ref.current.style.opacity = level(id) > 0.06 ? '1' : '0.35';
    }, 120);
    return () => clearInterval(t);
  }, [id, level]);
  if (!voice) return null;
  return <span ref={ref} className="shrink-0">{voice.muted ? <MicOff aria-label="dibisukan" className="size-3.5 text-merah" /> : <Mic aria-label="di obrolan suara" className="size-3.5 text-api" />}</span>;
}

export function useNow(every: number): number {
  const [now, set] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}
