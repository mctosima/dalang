import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Side, TableState } from '../net/types';
import { CAST } from '../art/cast';
import { effect, setMood } from '../sound';
import { ROLE } from '../text';
import { Button, Card, cn } from './kit';
import { Hand } from './Play';
import { MusicButton, Plates, useWide, type Tag } from './Room';
import { Kamus } from './Rules';
import { gesture, pulse, useInset, useScene, useStageState } from './scene';

// The first visit to a table opens with this: the puppets act out the game in six short scenes, one
// of which the visitor plays. Every scene names its counterpart in Secret Hitler.

const SEEN = 'dalang-pembuka';
export function introSeen(): boolean {
  try {
    return !!localStorage.getItem(SEEN);
  } catch {
    return false;
  }
}

const SEATS = [1, 8, 3, 10, 5, 0, 7].map((puppet) => ({ id: `wayang${puppet}`, puppet, name: CAST[puppet].name, bot: false, online: true }));
const id = (i: number) => SEATS[i].id;
const [LURAH, CARIK] = [2, 4];
const SNAP = { state: { seats: SEATS, you: '', voice: {} } as unknown as TableState, chats: [] };
const VOTES = [true, true, true, false, true, false, true];
const PARTS = ['abdi', 'abdi', 'abdi', 'bayang', 'dalang', 'bayang', 'abdi'] as const;
const WHO = {
  abdi: 'Paling banyak, tetapi tidak tahu peran siapa pun.',
  bayang: 'Saling mengenal, dan tahu siapa Sang Dalang.',
  dalang: 'Menyamar. Di meja 7 orang ke atas, ia tidak tahu siapa Bayangnya.',
};
const LAST = 5;

const Same = ({ children }: { children: ReactNode }) => <p className="mt-3 text-abu">Di Secret Hitler: <span className="text-tulang" translate="no">{children}</span></p>;

export function Intro({ end, onDone }: { end: string; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [drop, setDrop] = useState<Side | ''>('');
  const wide = useWide();
  const flat = useStageState() === 'none';
  const top = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useInset(dock, 'bottom', true, 40);
  useInset(top, 'top', !wide); // on a phone the buttons would stand on the heads of the back row
  const front = step === 2 || step === 3;
  useScene({
    seats: SEATS.map(({ id: who, puppet }, i) => ({ id: who, puppet, front: front && (i === LURAH || i === CARIK), fallen: step === 4 && i === 5 })),
    view: step === 0 || step === LAST ? 'shadow' : 'lit', focus: '', bright: step === 4 ? 0.4 : 0, dark: step === 4 ? 0.5 : 0,
  });
  useEffect(() => {
    setMood(step === 4 ? 0.5 : 0);
    if (moved.current) head.current?.focus(); // so that a screen reader reads the new scene
    moved.current = true;
    if (step !== 2) return;
    const t = VOTES.map((yes, i) => setTimeout(() => gesture(id(i), yes ? 'setuju' : 'tolak'), 1100 + i * 90));
    const s = setTimeout(() => effect('suara'), 1100);
    return () => [...t, s].forEach(clearTimeout);
  }, [step]);

  const go = (to: number) => {
    setDrop('');
    setStep(to);
  };
  const done = () => {
    try {
      localStorage.setItem(SEEN, '1');
    } catch { /* then it opens again next time */ }
    onDone();
  };
  const discard = (side: Side) => {
    setDrop(side);
    effect('gelap');
    pulse(false);
    gesture(id(CARIK), 'geleng');
  };

  const tags: Record<string, Tag> = {};
  SEATS.forEach((p, i) => {
    const role = PARTS[i];
    if (step === 1) tags[p.id] = { sub: ROLE[role].name.replace('Sang ', ''), tone: role === 'abdi' ? 'api' : 'merah' };
    if (front) tags[p.id] = { sub: i === LURAH ? 'Lurah' : i === CARIK ? 'Carik' : undefined, tone: 'api', ...(step === 2 && { mark: VOTES[i] ? 'setuju' : 'menolak', ok: VOTES[i] }) };
    if (step === 4 && i === 5) tags[p.id] = { mark: 'padam', dim: true };
  });

  const scene: { title: string; body: ReactNode } = [
    {
      title: 'Malam ini ada yang berkhianat',
      body: (
        <>
          <p>Sebagian orang di meja ini diam-diam bekerja untuk Sang Dalang. Dengarkan, curigai, dan temukan mereka sebelum lampu blencong padam.</p>
          <p className="mt-2">Cara mainnya persis permainan papan <span translate="no">Secret Hitler</span>. Yang berbeda hanya nama dan dunianya.</p>
        </>
      ),
    },
    {
      title: 'Tiga peran rahasia',
      body: (
        <ul className="grid gap-3 sm:grid-cols-3">
          {(['abdi', 'bayang', 'dalang'] as const).map((r) => (
            <li key={r} className="flex items-start gap-3">
              <Card art={r} className="w-14 shrink-0 sm:w-18" />
              <p className="leading-snug">
                <strong className="block font-judul text-lg leading-tight font-normal">{ROLE[r].name}</strong>
                <span className="text-abu">Di Secret Hitler: <span className="text-tulang" translate="no">{ROLE[r].asal}</span></span>
                <span className="mt-1 block">{WHO[r]}</span>
              </p>
            </li>
          ))}
        </ul>
      ),
    },
    {
      title: 'Lurah mengajukan Carik, semua memilih',
      body: (
        <>
          <p>Jabatan Lurah berputar setiap babak. Lurah mengajukan satu orang sebagai Carik, lalu semua memilih setuju atau tolak bersamaan. Kalau lebih dari separuh setuju, pasangan itu menjabat.</p>
          <p className="mt-2">Tiga penolakan berturut-turut membuat lakon teratas tampil sendiri. Itu disebut goro-goro.</p>
          <Same>Lurah = President, Carik = Chancellor, setuju dan tolak = Ja! dan Nein!</Same>
        </>
      ),
    },
    {
      title: drop ? 'Lakon gelap tampil' : 'Coba: Anda Lurah, buang satu lakon',
      body: !drop ? (
        <>
          <p>Lurah mengambil tiga lakon dan membuang satu diam-diam. Carik menerima dua sisanya dan mementaskan satu.</p>
          <Hand tiles={['gelap', 'terang', 'gelap']} action="Buang" onPick={discard} />
        </>
      ) : (
        <div className="flex items-start gap-4">
          <Card art="gelap" label="Lakon gelap" className="jatuh w-18 shrink-0 sm:w-22" />
          <div>
            <p>
              {drop === 'gelap'
                ? <>Anda memberi {SEATS[CARIK].name} satu terang dan satu gelap, tetapi ia mementaskan yang gelap. Lalu ia berkata, “Saya menerima dua gelap.” Anda tahu ia berbohong. Pemain lain tidak.</>
                : <>Anda membuang satu-satunya lakon terang, jadi {SEATS[CARIK].name} terpaksa mementaskan yang gelap. Pemain lain tidak melihat itu. Mereka hanya bisa menebak siapa yang salah.</>}
            </p>
            <p className="mt-2">Itulah inti permainannya. Tumpukan berisi 6 lakon terang dan 11 gelap, jadi orang jujur pun kadang terpaksa.</p>
            <Same>lakon = policy</Same>
          </div>
        </div>
      ),
    },
    {
      title: 'Siapa yang menang?',
      body: (
        <>
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <div>
              <h2 className="text-lg text-api">Kubu Abdi</h2>
              <p>Lima lakon terang tampil, atau Sang&nbsp;Dalang dipadamkan.</p>
            </div>
            <div>
              <h2 className="text-lg text-merah">Kubu Bayang</h2>
              <p>Enam lakon gelap tampil, atau Sang&nbsp;Dalang terpilih sebagai Carik setelah tiga lakon gelap.</p>
            </div>
          </div>
          <p className="mt-3">Sebagian lakon gelap memberi Lurah kuasa: mengintip tumpukan, menerawang kubu pemain, menunjuk Lurah berikutnya, atau memadamkan seseorang. Yang padam tidak boleh bicara atau memilih lagi.</p>
        </>
      ),
    },
    {
      title: 'Kamus untuk pemain Secret Hitler',
      body: (
        <>
          <Kamus />
          <p className="mt-3 text-abu">Kamus ini juga ada di “Cara main”, termasuk saat permainan berjalan.</p>
        </>
      ),
    },
  ][step];
  const wait = step === 3 && !drop; // the scene goes on by playing it

  return (
    <main>
      {step > 0 && step < LAST && !flat && <Plates snap={SNAP} level={silent} tags={tags} />}
      <div ref={top} className="aman-atas aman-sisi fixed top-0 right-0 z-10 flex items-center gap-1.5">
        <MusicButton className="bg-kayu" />
        {step < LAST && <Button onClick={done}>Lewati</Button>}
      </div>
      <section ref={dock} aria-labelledby="adegan" className="aman-bawah aman-sisi fixed inset-x-0 bottom-0 z-10">
        <div className="mx-auto flex max-h-[72dvh] w-full max-w-3xl flex-col rounded-kulit border border-garis bg-kayu">
          <div key={`${step}${drop}`} className="muncul min-h-0 overflow-y-auto overscroll-contain p-4 leading-snug sm:p-6 sm:pb-4">
            <h1 id="adegan" ref={head} tabIndex={-1} className="mb-2 text-2xl leading-tight outline-none sm:text-3xl">{scene.title}</h1>
            {scene.body}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-garis p-3 sm:px-6">
            <p className={cn('mr-auto text-abu tabular-nums', step === 0 && 'max-sm:sr-only')}>{step + 1} dari {LAST + 1}</p>
            {step === 0
              ? <Button onClick={() => go(LAST)}>Saya sudah bisa Secret Hitler</Button>
              : <Button onClick={() => go(step - 1)}>Kembali</Button>}
            {step === LAST ? <Button kind="utama" onClick={done}>{end}</Button>
              : <Button kind={wait ? 'biasa' : 'utama'} onClick={() => go(step + 1)}>{step ? 'Lanjut' : 'Mulai'}</Button>}
          </div>
        </div>
      </section>
    </main>
  );
}
const silent = () => 0;
