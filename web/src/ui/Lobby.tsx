import { Check, Copy, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Snap, Table } from '../net/table';
import type { Level, Speed } from '../net/types';
import type { Voice } from '../net/voice';
import { setMood } from '../sound';
import { LEVEL, SPEED } from '../text';
import { Button, Choice, Face, IconButton } from './kit';
import { Puppets } from './Home';
import { Menu, MusicButton, Plates, useUnread, VoiceControls, type Tag } from './Room';
import { useInset, useScene } from './scene';
import { Chat, Panel } from './Side';
import { useWide } from './Room';

const LEVELS = Object.entries(LEVEL) as [Level, string][];

export function Lobby({ snap, table, voice, level, onIntro }: { snap: Snap; table: Table; voice: Voice; level: (id: string) => number; onIntro: () => void }) {
  const s = snap.state!;
  const wide = useWide();
  const panel = useRef<HTMLElement>(null);
  const [tab, setTab] = useState('meja');
  const [skill, setSkill] = useState<Level>('sedang');
  const [copied, setCopied] = useState(false);
  const unread = useUnread(snap.chats, tab === 'obrolan');
  const host = s.host === s.you;
  const me = s.seats.find((p) => p.id === s.you);
  const voiced = s.seats.filter((p) => p.voice).length;
  const missing = Math.max(0, 5 - s.seats.length);
  const full = s.seats.length >= 10;
  useEffect(() => setMood(0), []);
  useInset(panel, wide ? 'right' : 'bottom', true, wide ? 0 : 44);
  useScene({ seats: s.seats.map(({ id, puppet }) => ({ id, puppet })), view: 'lit', focus: '', bright: 0, dark: 0 }, level);

  const share = async () => {
    const url = `${location.origin}/r/${s.code}`;
    if (!wide && navigator.share) {
      await navigator.share({ title: 'DALANG', text: 'Duduk di meja saya:', url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt('Salin tautan ini:', url);
    }
  };
  const tags: Record<string, Tag> = {};
  for (const p of s.seats) tags[p.id] = { sub: p.id === s.host ? 'Tuan rumah' : undefined, mark: p.voice ? 'AI bersuara' : p.bot ? 'bot' : undefined };

  const table_ = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p><span className="block text-sm text-abu">Kode meja</span><span className="font-judul text-4xl leading-none select-all">{s.code}</span></p>
          <Button onClick={() => void share()}>{copied ? <Check aria-hidden className="size-5" /> : <Copy aria-hidden className="size-5" />}<span aria-live="polite">{copied ? 'Tersalin' : 'Bagikan tautan'}</span></Button>
        </div>
        {host && (
          <section aria-labelledby="ai" className="space-y-3">
            <h2 id="ai" className="text-xl">Tambah pemain AI</h2>
            <Choice label="Tingkat kesulitan" value={skill} options={LEVELS} onChange={setSkill} />
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={full || voiced >= 2} onClick={() => table.send({ t: 'bot', kind: skill, on: true })}>AI bersuara ({voiced} dari 2)</Button>
              <Button disabled={full} onClick={() => table.send({ t: 'bot', kind: skill, on: false })}>Bot penulis</Button>
            </div>
          </section>
        )}
        <section aria-labelledby="duduk">
          <h2 id="duduk" className="text-xl">Yang sudah duduk</h2>
          <ul className="divide-y divide-garis">
            {s.seats.map((p) => (
              <li key={p.id} className="flex min-h-14 items-center gap-3 py-1.5">
                <Face puppet={p.puppet} />
                <p className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate font-bold">{p.name}</span>
                  <span className="text-sm text-abu">{p.voice ? 'AI bersuara' : p.bot ? 'Bot penulis' : p.id === s.host ? 'Tuan rumah' : p.online ? 'Pemain' : 'Terputus'}</span>
                </p>
                {p.bot && (host
                  ? <select aria-label={`Kesulitan ${p.name}`} value={p.level} onChange={(e) => table.send({ t: 'level', id: p.id, kind: e.target.value })} className="h-11 cursor-pointer rounded-kulit border border-tepi bg-papan px-2">
                      {LEVELS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                  : <span className="text-abu">{LEVEL[p.level!]}</span>)}
                {host && p.id !== s.you && <IconButton label={`Keluarkan ${p.name}`} onClick={() => table.send({ t: 'kick', id: p.id })}><Trash2 aria-hidden className="size-5" /></IconButton>}
              </li>
            ))}
          </ul>
        </section>
        {me && <Puppets value={me.puppet} taken={s.seats.filter((p) => !p.bot && p.id !== s.you).map((p) => p.puppet)} onPick={(puppet) => table.send({ t: 'puppet', puppet })} />}
        <Choice label={`Waktu berpikir: ${SPEED[s.speed][1]}`} disabled={!host} value={s.speed} options={(Object.keys(SPEED) as Speed[]).map((k) => [k, SPEED[k][0]])} onChange={(speed) => table.send({ t: 'settings', speed })} />
        <Choice label="Siapa yang bisa menemukan meja ini" disabled={!host} value={s.public ? 'umum' : 'tautan'} options={[['tautan', 'Hanya lewat tautan'], ['umum', 'Terbuka untuk umum']]} onChange={(v) => table.send({ t: 'settings', public: v === 'umum' })} />
        <p className="text-sm text-abu">Pemain AI membaca obrolan tulis, tetapi tidak mendengar obrolan suara.</p>
      </div>
      <div className="shrink-0 border-t border-garis p-3 aman-bawah">
        {host
          ? <Button kind="utama" className="w-full text-lg" disabled={missing > 0} onClick={() => table.send({ t: 'start' })}>{missing ? `Kurang ${missing} pemain lagi` : `Mulai dengan ${s.seats.length} pemain`}</Button>
          : <p role="status" className="py-2 text-center">{missing ? `Menunggu ${missing} pemain lagi.` : 'Menunggu tuan rumah memulai.'}</p>}
      </div>
    </div>
  );

  return (
    <main>
      <h1 className="sr-only">Meja {s.code}</h1>
      <Plates snap={snap} level={level} tags={tags} />
      <div className="aman-atas aman-sisi fixed top-0 left-0 z-10"><div className="flex items-center gap-1 rounded-kulit bg-kayu"><VoiceControls voice={voice} /><Menu s={s} table={table} onIntro={onIntro} /><MusicButton /></div></div>
      <aside ref={panel} className="fixed z-10 border-garis bg-kayu max-lg:inset-x-0 max-lg:bottom-0 max-lg:h-[56dvh] max-lg:border-t lg:inset-y-0 lg:right-0 lg:w-96 lg:border-l">
        <Panel value={tab} onChange={setTab} tabs={[['meja', 'Meja', table_], ['obrolan', unread ? `Obrolan (${unread})` : 'Obrolan', <Chat key="c" snap={snap} table={table} />]]} />
      </aside>
    </main>
  );
}
