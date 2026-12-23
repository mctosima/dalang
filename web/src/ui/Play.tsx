import { Eye, Flame, Eclipse, ScanEye, UserRoundCheck } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Snap, Table } from '../net/table';
import type { PowerKind, Side as Colour, TableState, View } from '../net/types';
import type { Voice } from '../net/voice';
import { effect, setMood } from '../sound';
import { camp, claimText, POWER, REASON, ROLE } from '../text';
import { Button, Card, cn, Face, Modal } from './kit';
import { ChatToggle, Menu, MusicButton, Plates, useNow, useUnread, useWide, VoiceControls, type Tag } from './Room';
import { Rules } from './Rules';
import { gesture, pulse, useInset, useScene } from './scene';
import { Chat, ClaimRow, History, naming, Panel, Secrets } from './Side';

const EMOTES = [['hormat', 'Memberi hormat'], ['geleng', 'Menggeleng'], ['tertawa', 'Tertawa']] as const;

export function Play({ snap, table, voice, level }: { snap: Snap; table: Table; voice: Voice; level: (id: string) => number }) {
  const s = snap.state!;
  const g = s.game!;
  const wide = useWide();
  const top = useRef<HTMLElement>(null);
  const dock = useRef<HTMLElement>(null);
  const side = useRef<HTMLElement>(null);
  const [tab, setTab] = useState('obrolan');
  const [sheet, setSheet] = useState(false);
  const [chosen, setChosen] = useState('');
  const [step, setStep] = useState('');
  const [pointing, setPointing] = useState(false);
  const rounds = g.rounds ?? [];
  const r = rounds.at(-1);
  const key = `${s.match}${g.phase}${rounds.length}${g.lurah}`;
  if (step !== key) {
    setStep(key);
    setChosen('');
  }
  const unread = useUnread(snap.chats, tab === 'obrolan' && (wide || sheet));
  useInset(top, 'top');
  useInset(dock, 'bottom', true, wide ? 58 : 34);
  useInset(side, 'right', wide);
  useCues(s);

  const voting = g.phase === 'voting';
  const busy = ['voting', 'discard', 'enact', 'veto', 'outcome'].includes(g.phase);
  const front = busy && r ? [r.lurah, r.carik] : g.phase === 'nominate' ? [g.lurah, ...snap.draft] : g.phase === 'power' ? [g.lurah] : [];
  useScene({
    seats: s.seats.map(({ id, puppet }) => ({ id, puppet, front: front.includes(id), fallen: g.players.find((p) => p.id === id)?.alive === false })),
    view: g.phase === 'reveal' || g.phase === 'outcome' ? 'shadow' : 'lit', focus: '', bright: g.bright / g.brightWin, dark: g.dark / g.darkWin,
  }, level);

  const choices = g.choices ?? [];
  const choose = (id: string) => {
    setChosen(id);
    if (g.phase === 'nominate') table.send({ t: 'draft', ids: [id] });
  };
  const point = (id: string) => {
    table.send({ t: 'emote', kind: 'tunjuk', id });
    setPointing(false);
  };
  const pending = g.pending ?? [];
  const tags: Record<string, Tag> = {};
  for (const p of g.players) {
    const office = p.id === (busy && r ? r.lurah : g.lurah) ? 'Lurah' : busy && r && p.id === r.carik ? 'Carik' : undefined;
    const known = p.role && p.id !== s.you ? ROLE[p.role] : undefined;
    const vote = !voting && r?.votes && ['nominate', 'discard', 'enact', 'veto'].includes(g.phase) ? r.votes[p.id] : undefined;
    tags[p.id] = {
      sub: g.phase === 'over' ? (wide ? ROLE[p.role!].name : ROLE[p.role!].name.replace('Sang ', '')) : office ?? (wide ? known?.name : known?.name.replace('Sang ', '')),
      tone: g.phase === 'over' ? (p.role === 'abdi' ? 'api' : 'merah') : office ? 'api' : 'merah',
      mark: !p.alive ? 'padam' : vote !== undefined ? (vote ? 'setuju' : 'menolak') : voting || g.phase === 'reveal' ? (pending.includes(p.id) ? undefined : voting ? 'sudah memilih' : 'siap') : undefined,
      ok: !p.alive ? undefined : vote ?? ((voting || g.phase === 'reveal') && !pending.includes(p.id) ? true : undefined),
      dim: !p.alive,
      pick: pointing ? (p.id !== s.you && p.alive ? () => point(p.id) : undefined) : choices.includes(p.id) ? () => choose(p.id) : undefined,
      picked: !pointing && chosen === p.id,
    };
  }
  const tabs: [string, string, ReactNode][] = [
    ['obrolan', unread ? `Obrolan (${unread})` : 'Obrolan', <Chat key="c" snap={snap} table={table} />],
    ['riwayat', 'Riwayat', <History key="h" s={s} />],
    ['rahasia', 'Peran saya', <Secrets key="s" s={s} />],
  ];

  return (
    <main>
      <h1 className="sr-only">Permainan di meja {s.code}</h1>
      <Plates snap={snap} level={level} tags={tags} />
      <header ref={top} className="aman-atas aman-sisi fixed inset-x-0 top-0 z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 pb-2 lg:right-88">
        <div className="flex items-center gap-1 rounded-kulit bg-kayu"><VoiceControls voice={voice} /><Menu s={s} table={table} /><MusicButton className="max-sm:hidden" /></div>
        <Tracks g={g} />
        <div className="flex items-center gap-1.5">
          <Clock deadline={snap.deadline} />
          {!wide && <ChatToggle unread={unread} onClick={() => setSheet(true)} />}
        </div>
        {!wide && !sheet && <LastLine snap={snap} />}
      </header>

      <section ref={dock} aria-label="Giliran" className="aman-bawah aman-sisi fixed inset-x-0 bottom-0 z-10 pt-3 lg:right-88">
        <div className="mx-auto w-fit max-w-full rounded-kulit border border-garis bg-kayu p-4">
          <Dock s={s} table={table} chosen={chosen} choose={choose} />
        </div>
        {g.you?.alive && g.phase !== 'over' && wide && (
          <div className="mt-2 flex justify-center gap-1">
            <Button kind="polos" aria-pressed={pointing} className={cn('min-h-9 px-3 text-sm', pointing && 'text-api')} onClick={() => setPointing(!pointing)}>{pointing ? 'Pilih orangnya di panggung' : 'Menunjuk'}</Button>
            {EMOTES.map(([kind, text]) => <Button key={kind} kind="polos" className="min-h-9 px-3 text-sm" onClick={() => table.send({ t: 'emote', kind })}>{text}</Button>)}
          </div>
        )}
      </section>

      {wide
        ? <aside ref={side} className="fixed inset-y-0 right-0 z-10 w-88 border-l border-garis bg-kayu"><Panel value={tab} onChange={setTab} tabs={tabs} /></aside>
        : <Modal title="Meja" open={sheet} onOpenChange={setSheet}><div className="-mx-5 -mb-5 h-[66dvh]"><Panel value={tab} onChange={setTab} tabs={tabs} /></div></Modal>}
    </main>
  );
}

/** On phones the newest line stands under the header; speech bubbles would hide the puppets. */
function LastLine({ snap }: { snap: Snap }) {
  const now = useNow(1000);
  const m = snap.chats.at(-1);
  if (!m?.heard || now - m.heard > 6500) return null;
  return (
    <p key={m.id} className="muncul absolute inset-x-3 top-full line-clamp-3 rounded-kulit bg-tulang px-3 py-1.5 text-base leading-snug text-malam">
      <strong>{m.name}:</strong> {m.claim ? claimText(m.claim, naming(snap.state!)) : m.text}
    </p>
  );
}

/** Sounds, gestures and light that follow from a change of the table. */
function useCues(s: TableState) {
  const g = s.game!;
  const old = useRef<View | null>(null);
  useEffect(() => {
    const was = old.current;
    old.current = g;
    setMood(g.dark / g.darkWin);
    if (!was) return;
    if (g.phase === 'over' && was.phase !== 'over') effect(ROLE[g.you!.role].side === g.winner ? 'menang' : 'kalah');
    else if (g.bright > was.bright || g.dark > was.dark) {
      effect(g.bright > was.bright ? 'terang' : 'gelap');
      pulse(g.bright > was.bright);
    } else if (g.players.some((p, i) => !p.alive && was.players[i]?.alive)) {
      effect('padam');
      pulse(false);
    }
    const a = was.rounds?.at(-1);
    const b = g.rounds?.find((r) => r.n === a?.n);
    if (a && b?.voted && !a.voted) {
      effect('suara');
      for (const [id, yes] of Object.entries(b.votes ?? {})) setTimeout(() => gesture(id, yes ? 'setuju' : 'tolak'), Math.random() * 350);
    }
    const mine = (v: View) => (v.pending ?? []).includes(s.you) && v.phase !== 'outcome' && v.phase !== 'over';
    if (mine(g) && (was.phase !== g.phase || !mine(was))) {
      effect('giliran');
      if (document.hidden) document.title = '(Giliran Anda) DALANG';
    }
    if (g.phase === 'power' && was.phase !== 'power') gesture(g.lurah, 'hormat');
  }, [g, s.you]);
  useEffect(() => {
    const f = () => !document.hidden && (document.title = 'DALANG');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
}

const ICON: Record<Exclude<PowerKind, ''>, typeof Eye> = { intip: Eye, terawang: ScanEye, tunjuk: UserRoundCheck, padam: Flame };

function Tracks({ g }: { g: View }) {
  const slot = 'grid aspect-[5/7] w-[1.3rem] place-items-center overflow-hidden rounded-[3px] sm:w-8';
  return (
    <div className="order-last flex w-full items-end justify-center gap-2.5 rounded-kulit border border-garis bg-kayu px-2 py-1.5 sm:order-none sm:w-auto sm:gap-5 sm:px-4">
      <div role="img" aria-label={`Lakon terang ${g.bright} dari ${g.brightWin}`}>
        <p className="mb-0.5 text-center text-sm leading-none">Terang</p>
        <div className="flex gap-1">
          {Array.from({ length: g.brightWin }, (_, i) => i < g.bright ? <Card key={i} art="terang" className={cn(slot, 'jatuh')} /> : <span key={i} className={cn(slot, 'border border-tepi bg-malam/70')} />)}
        </div>
      </div>
      <div className="pb-1 text-center" role="img" aria-label={`Penolakan berturut-turut ${g.rejects} dari ${g.maxRejects}`} title="Tiga penolakan berturut-turut: goro-goro">
        <p className="mb-1.5 text-sm leading-none text-abu">Tolak</p>
        <div className="flex justify-center gap-1">{Array.from({ length: g.maxRejects }, (_, i) => <span key={i} className={cn('size-2.5 rounded-full border border-tepi', i < g.rejects ? 'border-merah bg-merah' : 'bg-malam/70')} />)}</div>
      </div>
      <div role="img" aria-label={`Lakon gelap ${g.dark} dari ${g.darkWin}`}>
        <p className="mb-0.5 text-center text-sm leading-none">Gelap</p>
        <div className="flex gap-1">
          {Array.from({ length: g.darkWin }, (_, i) => {
            const kind = g.powers[i];
            const Icon = kind ? ICON[kind] : undefined;
            return i < g.dark ? <Card key={i} art="gelap" className={cn(slot, 'jatuh')} />
              : <span key={i} title={kind ? `${POWER[kind].name}: ${POWER[kind].does}` : undefined} className={cn(slot, 'border bg-malam/70', i >= 3 ? 'border-merah' : 'border-tepi')}>{Icon ? <Icon aria-hidden className="size-4 text-abu" /> : i === g.darkWin - 1 ? <Eclipse aria-hidden className="size-4 text-merah" /> : null}</span>;
          })}
        </div>
      </div>
    </div>
  );
}

function Clock({ deadline }: { deadline: number | null }) {
  useNow(500);
  if (deadline === null) return null;
  const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  return <p aria-label="Sisa waktu" role="timer" className={cn('min-w-16 rounded-kulit border border-garis bg-kayu px-2 text-center font-judul text-2xl/10 tabular-nums', left <= 10 && 'text-merah')}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>;
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="text-center text-xl leading-tight sm:text-2xl">{children}</h2>;
const Hint = ({ children }: { children: ReactNode }) => <p className="mx-auto mt-1 max-w-[52ch] text-center leading-snug text-abu">{children}</p>;
const Row = ({ children }: { children: ReactNode }) => <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{children}</div>;

function Dock({ s, table, chosen, choose }: { s: TableState; table: Table; chosen: string; choose: (id: string) => void }) {
  const g = s.game!;
  const me = g.you!;
  const name = naming(s);
  const r = g.rounds?.at(-1);
  const mine = (g.pending ?? []).includes(s.you);
  const waiting = (g.pending ?? []).map(name).join(', ');

  if (g.phase === 'over') return <Ending s={s} table={table} />;
  if (g.phase === 'reveal') return <RoleCard s={s} table={table} mine={mine} />;
  if (g.phase === 'outcome' && r) {
    const note = me.notes?.findLast((n) => n.round === r.n && (n.kind === 'lurah' || n.kind === 'carik'));
    const told = g.claims?.some((c) => c.by === s.you && c.round === r.n && c.kind === note?.kind);
    return (
      <div aria-live="polite">
        <div className="flex items-center justify-center gap-4">
          <Card art={r.lakon as Colour} label={`Lakon ${r.lakon}`} className="jatuh w-16 sm:w-20" />
          <div>
            <h2 className="text-2xl leading-tight">{r.chaos ? 'Goro-goro!' : ''} Lakon {r.lakon} tampil</h2>
            <p className="mt-1 max-w-[42ch] leading-snug text-abu">
              {r.chaos ? 'Tiga kali ditolak, jadi lakon teratas tampil sendiri. Kuasanya hangus.' : `Dipilih Lurah ${name(r.lurah)} dan Carik ${name(r.carik)}. `}
              {r.power && `Lurah mendapat kuasa ${POWER[r.power].name.toLowerCase()}.`}
              {!r.chaos && g.danger && r.lakon === 'gelap' && ' Mulai sekarang, Carik yang ternyata Sang Dalang membuat Bayang langsung menang.'}
            </p>
          </div>
        </div>
        {note && !told && me.alive && <ClaimRow n={note} name={name} say={(c) => table.send({ t: 'claim', kind: c.kind, dark: c.dark ?? 0 })} />}
        <Row>{mine ? <Button kind="utama" onClick={() => table.send({ t: 'ready' })}>Lanjut</Button> : <p className="text-abu">Menunggu {waiting || 'yang lain'}.</p>}</Row>
      </div>
    );
  }
  if (!me.alive) return <><Title>Wayang Anda sudah padam</Title><Hint>Anda masih bisa menonton dan mengobrol dengan sesama yang padam.</Hint></>;

  switch (g.phase) {
    case 'nominate':
      if (!mine) return <><Title>{name(g.lurah)} menjadi Lurah</Title><Hint>Lurah sedang memilih Carik. Sampaikan pendapat Anda sekarang.</Hint></>;
      return (
        <>
          <Title>Anda Lurah. Siapa Cariknya?</Title>
          <Hint>{g.danger ? 'Hati-hati: bila Carik ini Sang Dalang dan ia terpilih, Bayang langsung menang.' : 'Pilih orang yang Anda percaya untuk mementaskan lakon.'}</Hint>
          <Faces s={s} ids={g.choices ?? []} barred={g.barred ?? []} chosen={chosen} choose={choose} />
          <Row><Button kind="utama" disabled={!chosen} onClick={() => table.send({ t: 'pick', id: chosen })}>{chosen ? `Ajukan ${name(chosen)}` : 'Pilih seorang Carik'}</Button></Row>
        </>
      );
    case 'voting':
      return (
        <>
          <Title>Lurah {name(r!.lurah)}, Carik {name(r!.carik)}</Title>
          <Hint>{g.danger ? 'Awas, sudah tiga lakon gelap. Carik yang ternyata Sang Dalang mengakhiri permainan.' : g.rejects === 2 ? 'Bila ditolak lagi, terjadi goro-goro.' : 'Suara dibuka bersamaan setelah semua memilih.'}</Hint>
          <Row>
            {([[true, 'Setuju'], [false, 'Tolak']] as const).map(([yes, text]) => (
              <Button key={text} kind={me.vote === yes ? 'utama' : 'biasa'} aria-pressed={me.vote === yes} className="min-w-32 text-lg" onClick={() => table.send({ t: 'vote', yes })}>{text}</Button>
            ))}
          </Row>
          {me.vote !== undefined && <p className="mt-2 text-center text-abu">Menunggu {waiting}.</p>}
        </>
      );
    case 'discard':
    case 'enact': {
      const first = g.phase === 'discard';
      if (!mine) return <><Title>{first ? `Lurah ${name(r!.lurah)} memeriksa tiga lakon` : `Carik ${name(r!.carik)} memilih lakon`}</Title><Hint>{first ? 'Satu akan dibuang diam-diam.' : 'Satu dari dua lakon akan tampil.'}</Hint></>;
      return (
        <>
          <Title>{first ? 'Buang satu lakon' : 'Pentaskan satu lakon'}</Title>
          <Hint>{first ? 'Dua sisanya diserahkan kepada Carik. Hanya Anda yang tahu apa yang dibuang.' : 'Yang lain dibuang diam-diam.'}</Hint>
          <Hand tiles={me.hand ?? []} action={first ? 'Buang' : 'Pentaskan'} onPick={(side) => table.send({ t: first ? 'remove' : 'stage', side })} />
          {me.canVeto && <Row><Button onClick={() => table.send({ t: 'veto' })}>Usulkan batal keduanya</Button></Row>}
        </>
      );
    }
    case 'veto':
      if (!mine) return <><Title>Carik ingin membatalkan kedua lakon</Title><Hint>Menunggu jawaban Lurah {name(r!.lurah)}.</Hint></>;
      return (
        <>
          <Title>{name(r!.carik)} ingin membatalkan keduanya</Title>
          <Hint>Bila Anda setuju, tidak ada lakon yang tampil dan hitungan penolakan bertambah satu.</Hint>
          <Row><Button kind="utama" onClick={() => table.send({ t: 'answer', yes: true })}>Setuju batal</Button><Button onClick={() => table.send({ t: 'answer', yes: false })}>Harus dipentaskan</Button></Row>
        </>
      );
    case 'power': {
      const kind = r!.power as Exclude<PowerKind, ''>;
      if (!mine) return <><Title>Lurah {name(r!.lurah)} memakai kuasa {POWER[kind].name.toLowerCase()}</Title><Hint>{POWER[kind].does}</Hint></>;
      if (kind === 'intip')
        return (
          <>
            <Title>Tiga lakon berikutnya</Title>
            <Hint>Hanya Anda yang melihatnya. Urutannya tidak berubah.</Hint>
            <div className="mt-3 flex justify-center gap-2">{me.hand?.map((t, i) => <Card key={i} art={t} label={`Lakon ${t}`} />)}</div>
            <Row><Button kind="utama" onClick={() => table.send({ t: 'use' })}>Sudah saya lihat</Button></Row>
          </>
        );
      const ask = { terawang: 'Kubu siapa yang ingin Anda lihat?', tunjuk: 'Siapa Lurah berikutnya?', padam: 'Siapa yang Anda padamkan?' }[kind];
      const verb = { terawang: 'Terawang', tunjuk: 'Tunjuk', padam: 'Padamkan' }[kind];
      return (
        <>
          <Title>{ask}</Title>
          <Hint>{kind === 'padam' ? 'Bila ia Sang Dalang, Abdi langsung menang. Bila bukan, perannya tetap rahasia.' : kind === 'terawang' ? 'Anda melihat kubunya, bukan perannya. Hasilnya tersimpan di "Peran saya".' : 'Setelah itu giliran kembali ke urutan biasa.'}</Hint>
          <Faces s={s} ids={g.choices ?? []} barred={[]} chosen={chosen} choose={choose} />
          <Row><Button kind={kind === 'padam' ? 'bahaya' : 'utama'} disabled={!chosen} onClick={() => table.send({ t: 'use', id: chosen })}>{chosen ? `${verb} ${name(chosen)}` : 'Pilih seorang pemain'}</Button></Row>
        </>
      );
    }
  }
  return null;
}

function Faces({ s, ids, barred, chosen, choose }: { s: TableState; ids: string[]; barred: string[]; chosen: string; choose: (id: string) => void }) {
  const seats = s.seats.filter((p) => ids.includes(p.id) || barred.includes(p.id));
  return (
    <div className="mt-3 flex flex-wrap justify-center gap-1.5">
      {seats.map((p) => (
        <button key={p.id} type="button" disabled={barred.includes(p.id)} aria-pressed={chosen === p.id} onClick={() => choose(p.id)}
          className={cn('flex w-19 cursor-pointer flex-col items-center gap-1 rounded-kulit border-2 bg-papan p-1.5 text-sm leading-tight disabled:cursor-not-allowed disabled:opacity-45', chosen === p.id ? 'border-api' : 'border-transparent hover:border-tepi')}>
          <Face puppet={p.puppet} className="size-12" />
          <span className="w-full truncate">{p.name}</span>
          {barred.includes(p.id) && <span className="text-xs">baru menjabat</span>}
        </button>
      ))}
    </div>
  );
}

/** Two steps on purpose: a slip of the thumb must not decide a round. */
export function Hand({ tiles, action, onPick }: { tiles: Colour[]; action: string; onPick: (s: Colour) => void }) {
  const [at, setAt] = useState(-1);
  return (
    <>
      <div className="mt-3 flex justify-center gap-2 sm:gap-3">
        {tiles.map((t, i) => (
          <button key={i} type="button" aria-pressed={at === i} aria-label={`Lakon ${t}`} onClick={() => setAt(i)}
            className={cn('cursor-pointer rounded-[7%/5%] transition-transform duration-150 motion-reduce:transition-none', at === i ? '-translate-y-2 outline-3 outline-offset-2 outline-api' : 'hover:-translate-y-1')}>
            <Card art={t} className="w-20 sm:w-28" />
          </button>
        ))}
      </div>
      <Row><Button kind="utama" disabled={at < 0} onClick={() => onPick(tiles[at])}>{at < 0 ? 'Pilih satu lakon' : `${action} lakon ${tiles[at]}`}</Button></Row>
    </>
  );
}

function RoleCard({ s, table, mine }: { s: TableState; table: Table; mine: boolean }) {
  const [open, setOpen] = useState(false);
  const g = s.game!;
  const role = ROLE[g.you!.role];
  const friends = g.players.filter((p) => p.role && p.id !== s.you);
  return (
    <div className="flex items-center justify-center gap-5 max-sm:flex-col max-sm:gap-3">
      <button type="button" onClick={() => setOpen(true)} aria-label={open ? `Peran Anda: ${role.name}` : 'Buka kartu peran'} className="shrink-0 cursor-pointer rounded-[7%/5%] [perspective:900px]">
        <span className="balik relative block" data-terbuka={open}>
          <Card art={open ? g.you!.role : 'back'} className="w-28 sm:w-40" />
          <Card art="back" className="absolute inset-0 w-full [transform:rotateY(180deg)]" />
        </span>
      </button>
      <div className="max-w-[38ch] max-sm:text-center" aria-live="polite">
        <h2 className="text-2xl leading-tight">{open ? `Anda ${role.name}` : 'Peran Anda ada di kartu ini'}</h2>
        {open && <p className="leading-snug">Di Secret Hitler: <span translate="no">{role.asal}</span></p>}
        <p className="mt-1 leading-snug text-abu">{open ? role.goal : 'Pastikan tidak ada yang melihat layar Anda, lalu buka.'}</p>
        {open && friends.length > 0 && <p className="mt-2 leading-snug">{friends.map((p) => `${p.name} (${ROLE[p.role!].name})`).join(', ')} ada di pihak Anda.</p>}
        {open && g.you!.role === 'dalang' && friends.length === 0 && <p className="mt-2 leading-snug">Para Bayang mengenal Anda, tetapi Anda tidak mengenal mereka.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2 max-sm:justify-center">
          {!open ? <Button kind="utama" onClick={() => setOpen(true)}>Buka kartu</Button>
            : mine ? <Button kind="utama" onClick={() => table.send({ t: 'ready' })}>Saya siap</Button>
            : <p role="status">Menunggu {(g.pending ?? []).map(naming(s)).join(', ')}.</p>}
          <Modal wide title="Cara main" trigger={<Button kind="polos">Cara main</Button>}><Rules /></Modal>
        </div>
      </div>
    </div>
  );
}

function Ending({ s, table }: { s: TableState; table: Table }) {
  const g = s.game!;
  const won = ROLE[g.you!.role].side === g.winner;
  return (
    <div className="text-center">
      <h2 className="text-3xl leading-tight sm:text-4xl">Kubu {camp(g.winner)} menang</h2>
      <p className="mx-auto mt-1 max-w-[46ch] leading-snug text-abu">{REASON[g.reason!]} {won ? 'Anda di pihak yang menang.' : 'Anda di pihak yang kalah.'}</p>
      <ul className="mt-3 flex flex-wrap justify-center gap-1.5">
        {g.players.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-kulit bg-papan py-1 pr-3 pl-1 text-left text-sm leading-tight">
            <Face puppet={p.puppet} className="size-9" />
            <span><span className="block max-w-24 truncate font-bold">{p.name}</span><span className={p.role === 'abdi' ? 'text-api' : 'text-merah'}>{ROLE[p.role!].name}</span></span>
          </li>
        ))}
      </ul>
      <Row>
        {s.host === s.you ? <Button kind="utama" onClick={() => table.send({ t: 'again' })}>Main lagi</Button> : <p className="text-abu">Menunggu tuan rumah untuk main lagi.</p>}
        <Button onClick={() => table.send({ t: 'leave' })}>Keluar dari meja</Button>
      </Row>
    </div>
  );
}
