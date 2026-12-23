import { Popover } from '@base-ui/react/popover';
import { Tabs } from '@base-ui/react/tabs';
import { MessageSquareQuote, Send } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Snap, Table } from '../net/table';
import type { Claim, Note, Side as Colour, TableState } from '../net/types';
import { camp, claimText, mix, POWER, REASON, ROLE } from '../text';
import { Button, button, cn, Face, IconButton } from './kit';

export const naming = (s: TableState) => (id?: string) => (id === s.you ? 'Anda' : (s.game?.players ?? s.seats).find((p) => p.id === id)?.name ?? s.seats.find((p) => p.id === id)?.name ?? 'seseorang');

export function Panel({ tabs, value, onChange }: { tabs: [id: string, title: string, body: ReactNode][]; value: string; onChange: (v: string) => void }) {
  return (
    <Tabs.Root value={value} onValueChange={(v) => onChange(v as string)} className="flex h-full min-h-0 flex-col">
      <Tabs.List className="flex shrink-0 border-b border-garis px-2">
        {tabs.map(([id, title]) => (
          <Tabs.Tab key={id} value={id} className="min-h-12 cursor-pointer border-b-3 border-transparent px-3 text-abu hover:text-tulang data-[active]:border-api data-[active]:font-bold data-[active]:text-tulang">
            {title}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {tabs.map(([id, , body]) => <Tabs.Panel key={id} value={id} className="min-h-0 flex-1 outline-offset-[-3px]">{body}</Tabs.Panel>)}
    </Tabs.Root>
  );
}

export function Chat({ snap, table }: { snap: Snap; table: Table }) {
  const s = snap.state!;
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const last = snap.chats.at(-1)?.id;
  useLayoutEffect(() => {
    if (stuck.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last]);
  const name = naming(s);
  const ghost = s.game && s.game.phase !== 'over' && s.game.you && !s.game.you.alive;
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    stuck.current = true;
    table.send({ t: 'chat', text });
    setText('');
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={list} role="log" aria-label="Obrolan" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3"
        onScroll={(e) => (stuck.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 60)}>
        {snap.chats.length === 0 && <p className="text-abu">Belum ada yang bicara. Sapa meja ini.</p>}
        <ul className="space-y-2.5">
          {snap.chats.map((m) => {
            const seat = s.seats.find((p) => p.id === m.by);
            return (
              <li key={m.id} className="flex gap-2.5">
                {seat ? <Face puppet={seat.puppet} className="size-9" /> : <span className="size-9 shrink-0" />}
                <div className="min-w-0">
                  <p className="text-sm text-abu">{m.name}{m.ghost && ' (sudah padam)'}</p>
                  <p className={cn('break-words leading-snug', m.claim && 'border-l-3 border-api pl-2')}>{m.claim ? claimText(m.claim, name) : m.text}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <form onSubmit={send} className="flex shrink-0 gap-1.5 border-t border-garis p-3 aman-bawah">
        {s.game?.you?.alive && s.game.phase !== 'over' && s.game.phase !== 'reveal' && <Claims s={s} table={table} />}
        <input aria-label="Tulis pesan" placeholder={ghost ? 'Hanya terbaca oleh yang padam…' : 'Tulis pesan…'} value={text} maxLength={280} autoComplete="off" enterKeyHint="send"
          onChange={(e) => setText(e.target.value)} className="h-11 min-w-0 flex-1 rounded-kulit border border-tepi bg-malam px-3 text-base placeholder:text-abu" />
        <IconButton label="Kirim" type="submit"><Send aria-hidden className="size-5" /></IconButton>
      </form>
    </div>
  );
}

/** Statements the AI players understand as well: what I saw, whom I trust, whom I suspect. */
function Claims({ s, table }: { s: TableState; table: Table }) {
  const [open, setOpen] = useState(false);
  const g = s.game!;
  const name = naming(s);
  const seen = (g.you?.notes ?? []).filter((n, i, all) => all.findLastIndex((o) => o.kind === n.kind && o.target === n.target) === i);
  const say = (c: Partial<Claim>) => {
    table.send({ t: 'claim', kind: c.kind, id: c.target, side: c.side, dark: c.dark ?? 0 });
    setOpen(false);
  };
  const small = button('biasa', 'min-h-10 px-3');
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<IconButton label="Buat pernyataan"><MessageSquareQuote aria-hidden className="size-5" /></IconButton>} />
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="start" className="z-50">
          <Popover.Popup className="max-h-[60dvh] w-[min(92vw,22rem)] overflow-y-auto rounded-kulit border border-tepi bg-kayu p-4 transition-opacity duration-150 data-[starting-style]:opacity-0">
            <Popover.Title className="text-lg">Pernyataan Anda</Popover.Title>
            <Popover.Description className="mb-3 text-sm text-abu">Tampil di obrolan dan dipertimbangkan pemain AI. Boleh jujur, boleh tidak.</Popover.Description>
            {seen.map((n) => <ClaimRow key={n.kind + n.target} n={n} name={name} say={say} />)}
            {(['curiga', 'percaya'] as const).map((kind) => (
              <div key={kind} className="mt-3">
                <p className="mb-1.5 text-sm text-abu">{kind === 'curiga' ? 'Saya curiga pada' : 'Saya percaya'}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.players.filter((p) => p.alive && p.id !== s.you).map((p) => <button key={p.id} type="button" className={small} onClick={() => say({ kind, target: p.id })}>{p.name}</button>)}
                </div>
              </div>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function ClaimRow({ n, name, say }: { n: Note; name: (id?: string) => string; say: (c: Partial<Claim>) => void }) {
  const of = n.kind === 'carik' ? 2 : 3;
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-sm text-abu">
        {n.kind === 'lurah' && `Babak ${n.round}, sebagai Lurah saya mengambil`}
        {n.kind === 'carik' && `Babak ${n.round}, sebagai Carik saya menerima`}
        {n.kind === 'intip' && 'Tiga lakon berikutnya'}
        {n.kind === 'terawang' && `Kubu ${name(n.target)}`}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {n.kind === 'terawang'
          ? (['terang', 'gelap'] as const).map((side) => <Button key={side} className="min-h-10 px-3" onClick={() => say({ kind: n.kind, target: n.target, side })}>{camp(side)}</Button>)
          : Array.from({ length: of + 1 }, (_, dark) => <Button key={dark} className="min-h-10 px-3" onClick={() => say({ kind: n.kind, dark })}>{mix(dark, of)}</Button>)}
      </div>
    </div>
  );
}

export const Tile = ({ side, className }: { side: Colour; className?: string }) => (
  <img src={`/art/kartu-${side}.webp`} alt={side} width={480} height={680} className={cn('inline-block h-9 w-auto rounded-[3px]', className)} />
);

export function History({ s }: { s: TableState }) {
  const g = s.game!;
  const name = naming(s);
  const rounds = [...(g.rounds ?? [])].reverse();
  return (
    <div className="h-full overflow-y-auto overscroll-contain px-4 py-3" tabIndex={0} aria-label="Riwayat babak">
      {g.phase === 'over' && g.reason && <p className="mb-3">{REASON[g.reason]}</p>}
      {rounds.length === 0 && <p className="text-abu">Babak pertama belum dimulai.</p>}
      <ol className="space-y-4">
        {rounds.map((r) => {
          const no = Object.entries(r.votes ?? {}).filter(([, v]) => !v).map(([id]) => name(id));
          return (
            <li key={r.n} className="border-b border-garis pb-4">
              <div className="flex gap-3">
                {r.lakon ? <Tile side={r.lakon} className="h-14" /> : <span className="h-14 w-10 shrink-0 rounded-[3px] border border-dashed border-garis" />}
                <div className="min-w-0 leading-snug">
                  <p><strong>Babak {r.n}.</strong> Lurah {name(r.lurah)}{r.special && ' (ditunjuk)'}, Carik {name(r.carik)}</p>
                  {r.voted && <p className="text-abu">{r.passed ? 'Lolos' : 'Ditolak'}{no.length ? `. Menolak: ${no.join(', ')}` : ', semua setuju'}</p>}
                  {!r.voted && <p className="text-abu">Sedang dipilih</p>}
                  {r.vetoed && <p className="text-abu">Kedua lakon dibatalkan atas kesepakatan.</p>}
                  {r.chaos && <p className="text-abu">Goro-goro: lakon {r.lakon} tampil sendiri.</p>}
                  {r.powerOn && r.power && <p className="text-abu">{POWER[r.power].name}: {name(r.powerOn)}</p>}
                  {r.drawn && <p className="text-abu">Lurah mengambil {mix(r.drawn.filter((t) => t === 'gelap').length, 3)}{r.given && `, Carik menerima ${mix(r.given.filter((t) => t === 'gelap').length, 2)}`}.</p>}
                  {(g.claims ?? []).filter((c) => c.round === r.n && (c.kind === 'lurah' || c.kind === 'carik')).map((c, i) => <p key={i}>{name(c.by)}: "{claimText(c, name)}"</p>)}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function Secrets({ s }: { s: TableState }) {
  const g = s.game!;
  const name = naming(s);
  const me = g.you;
  if (!me) return null;
  const friends = g.players.filter((p) => p.role && p.id !== me.id && g.phase !== 'over');
  return (
    <div className="h-full overflow-y-auto overscroll-contain px-4 py-3" tabIndex={0} aria-label="Catatan rahasia Anda">
      <div className="flex gap-3">
        <img src={`/art/kartu-${me.role}.webp`} alt="" width={480} height={680} className="h-28 w-auto rounded-[5px]" />
        <div>
          <p className="font-judul text-xl">{ROLE[me.role].name}</p>
          <p className="leading-snug text-abu">{ROLE[me.role].goal}</p>
        </div>
      </div>
      {friends.length > 0 && (
        <ul className="mt-4 space-y-2">
          {friends.map((p) => <li key={p.id} className="flex items-center gap-2"><Face puppet={p.puppet} className="size-9" />{p.name} adalah {ROLE[p.role!].name}.</li>)}
        </ul>
      )}
      <h3 className="mt-5 mb-2 text-lg">Yang hanya Anda tahu</h3>
      {!me.notes?.length && <p className="text-abu">Belum ada. Catatan muncul setelah Anda menjadi Lurah atau Carik.</p>}
      <ul className="space-y-3">
        {me.notes?.map((n, i) => (
          <li key={i}>
            <p className="mb-1 text-abu">
              {n.kind === 'lurah' && `Babak ${n.round}, Anda mengambil${n.given ? ' dan menyerahkan dua di kanan' : ''}`}
              {n.kind === 'carik' && `Babak ${n.round}, Anda menerima`}
              {n.kind === 'intip' && `Setelah babak ${n.round}, tiga lakon berikutnya`}
              {n.kind === 'terawang' && `${name(n.target)} ada di kubu ${camp(n.side)}`}
            </p>
            <div className="flex items-center gap-1.5">
              {n.tiles?.map((t, k) => <Tile key={k} side={t} className="h-12" />)}
              {n.given && <span className="mx-1 h-8 border-l border-garis" />}
              {n.given?.map((t, k) => <Tile key={k} side={t} className="h-12" />)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
