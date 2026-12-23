import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../net/api';
import type { Config, OpenRoom, Stats, User } from '../net/types';
import { ROLE, SPEED } from '../text';
import { CAST } from '../art/cast';
import { button, Button, cn, Confirm, Face, Modal, Problem } from './kit';
import { Rules } from './Rules';
import { useInset, useScene, useStageState } from './scene';

const HERO = [1, 8, 3, 10, 5, 0].map((puppet) => ({ id: `hero${puppet}`, puppet }));
const say = (e: unknown) => (e instanceof ApiError ? e.message : 'Ada yang tidak beres, coba lagi.');

declare global {
  interface Window {
    google?: { accounts: { id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void } } };
  }
}

function GoogleButton({ id, onUser }: { id: string; onUser: (u: User) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    const draw = () => {
      if (gone || !ref.current || !window.google) return;
      window.google.accounts.id.initialize({
        client_id: id, use_fedcm_for_button: true,
        callback: (r: { credential: string }) => {
          setError('');
          api<User>('POST', '/api/auth/google', { credential: r.credential }).then(onUser, (e) => setError(say(e)));
        },
      });
      window.google.accounts.id.renderButton(ref.current, { theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'rectangular', locale: 'id', width: 280 });
    };
    if (window.google) draw();
    else {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = draw;
      s.onerror = () => !gone && setError('Tombol Google tidak bisa dimuat. Matikan pemblokir untuk situs ini, lalu muat ulang.');
      document.head.append(s);
    }
    return () => void (gone = true);
  }, [id, onUser]);
  return (
    <div>
      <div ref={ref} className="min-h-11 [color-scheme:light]" />
      <Problem>{error}</Problem>
    </div>
  );
}

export function SignIn({ config, onUser }: { config: Config; onUser: (u: User) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const dev = (e: FormEvent) => {
    e.preventDefault();
    api<User>('POST', '/api/auth/dev', { name }).then(onUser, (x) => setError(say(x)));
  };
  return (
    <div className="flex flex-col items-center gap-3">
      {config.googleClientId ? <GoogleButton id={config.googleClientId} onUser={onUser} />
        : !config.devLogin && <p className="text-abu">Login Google sedang disiapkan. Silakan kembali sebentar lagi.</p>}
      {config.devLogin && (
        <form onSubmit={dev} className="flex gap-2">
          <Field label="Nama (login uji lokal)" value={name} onChange={setName} autoComplete="nickname" maxLength={18} />
          <Button kind="utama" type="submit">Masuk</Button>
        </form>
      )}
      <Problem>{error}</Problem>
    </div>
  );
}

function Field({ label, value, onChange, className, ...p }: { label: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  return (
    <input aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false}
      className={cn('h-11 min-w-0 rounded-kulit border border-tepi bg-malam px-3 text-base placeholder:text-abu', className)} {...p} />
  );
}

export function Home({ user, config, go, onUser }: { user: User | null; config: Config | null; go: (path: string) => void; onUser: (u: User | null) => void }) {
  const dock = useRef<HTMLDivElement>(null);
  const stage = useStageState();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useScene({ seats: HERO, view: 'opening', focus: '', bright: 0, dark: 0 });
  useInset(dock, 'bottom');

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ code: string }>('POST', '/api/rooms', { public: false, speed: 'normal' });
      go('/r/' + r.code);
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(false);
    }
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    const c = (code.match(/[a-z0-9]{4,6}\/?$/i)?.[0] ?? '').replace('/', '').toUpperCase(); // a pasted link works too
    if (c) go('/r/' + c);
    else setError('Kode meja terdiri dari 4 huruf, misalnya KELR.');
  };

  return (
    <main className="fixed inset-0 flex flex-col justify-end">
      <h1 className={cn('text-center text-[clamp(4rem,16vw,9rem)] leading-none', stage === 'none' ? 'mb-auto pt-[18dvh]' : 'sr-only')}>DALANG</h1>
      <div ref={dock} className="aman-bawah aman-sisi relative z-10 flex flex-col items-center gap-4 pt-5 text-center">
        <p className="max-w-[46ch] text-lg leading-snug">
          Temukan Sang Dalang sebelum lampunya padam. Peran rahasia untuk 5 sampai 10 orang, dengan cara main persis Secret Hitler di panggung wayang.
        </p>
        {!config ? <p className="min-h-11 text-abu" role="status">Menyalakan blencong…</p>
          : !user ? <SignIn config={config} onUser={onUser} />
          : (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button kind="utama" onClick={open} disabled={busy} className="px-6 text-lg">{busy ? 'Membuka…' : 'Buka meja baru'}</Button>
              <form onSubmit={join} className="flex gap-2">
                <Field label="Kode meja" value={code} onChange={(v) => (setCode(v), setError(''))} autoComplete="off" autoCapitalize="characters" className="w-32 uppercase placeholder:normal-case" />
                <Button type="submit">Masuk</Button>
              </form>
              <Tables go={go} />
            </div>
          )}
        <Problem>{error}</Problem>
        <nav className="flex flex-wrap items-center justify-center gap-1">
          <Modal wide title="Cara main" trigger={<Button kind="polos">Cara main</Button>}><Rules /></Modal>
          {user && <Profile user={user} onUser={onUser} />}
        </nav>
      </div>
    </main>
  );
}

function Tables({ go }: { go: (p: string) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<OpenRoom[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const load = () => !document.hidden && api<OpenRoom[] | null>('GET', '/api/rooms').then((l) => (setList(l ?? []), setError('')), (e) => setError(say(e)));
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [open]);
  return (
    <Modal title="Meja terbuka" open={open} onOpenChange={setOpen} trigger={<Button>Meja terbuka</Button>}>
      <Problem>{error}</Problem>
      {!list && !error && <div className="h-16 rounded-kulit bg-papan" role="status" aria-label="Memuat daftar meja" />}
      {list?.length === 0 && <p className="text-abu">Belum ada meja yang dibuka untuk umum. Buka meja baru, lalu aktifkan "Terbuka untuk umum" di pengaturannya.</p>}
      <ul className="divide-y divide-garis">
        {list?.map((r) => (
          <li key={r.code} className="flex items-center gap-3 py-3">
            <div className="flex -space-x-3">{r.puppets.slice(0, 4).map((p) => <Face key={p} puppet={p} className="border border-kayu" />)}</div>
            <p className="min-w-0 flex-1">
              <span className="block truncate font-bold">Meja {r.host}</span>
              <span className="text-abu tabular-nums">{r.seats} dari 10 kursi, {SPEED[r.speed][0].toLowerCase()}</span>
            </p>
            <Button kind="utama" onClick={() => go('/r/' + r.code)}>Duduk</Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Profile({ user, onUser }: { user: User; onUser: (u: User | null) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user.name);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) api<Stats>('GET', '/api/stats').then(setStats, (e) => setError(say(e)));
  }, [open]);
  const save = (p: { name?: string; puppet?: number }) => {
    setError('');
    api<User>('PATCH', '/api/me', p).then(onUser, (e) => setError(say(e)));
  };
  const leave = (method: string, path: string) => api(method, path).then(() => onUser(null), (e) => setError(say(e)));
  return (
    <Modal wide title="Profil" open={open} onOpenChange={setOpen}
      trigger={<Button kind="polos"><Face puppet={user.puppet} className="size-7" />{user.name}</Button>}>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => (e.preventDefault(), save({ name }))}>
        <label className="grid gap-1 text-sm text-abu">
          Nama di meja
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={18} autoComplete="nickname" className="h-11 rounded-kulit border border-tepi bg-malam px-3 text-base text-tulang" />
        </label>
        <Button type="submit" disabled={name.trim() === user.name}>Simpan nama</Button>
      </form>
      <Problem>{error}</Problem>
      <Puppets value={user.puppet} onPick={(puppet) => save({ puppet })} />
      <h3 className="mt-6 mb-2 text-xl">Catatan pertunjukan</h3>
      {!stats ? <div className="h-20 rounded-kulit bg-papan" role="status" aria-label="Memuat statistik" /> : (
        <>
          <p className="tabular-nums">{stats.games ? `${stats.games} kali bermain, ${stats.wins} kali menang.` : 'Belum ada permainan yang selesai.'}</p>
          <ul className="text-abu tabular-nums">
            {(['abdi', 'bayang', 'dalang'] as const).map((r) => stats.roles?.[r] && <li key={r}>Sebagai {ROLE[r].name}: menang {stats.roles[r][1]} dari {stats.roles[r][0]}</li>)}
          </ul>
          {!!stats.top?.length && (
            <table className="mt-4 w-full text-left tabular-nums">
              <caption className="mb-1 text-left text-abu">Papan juara, dari meja dengan sedikitnya {stats.minHumans} orang</caption>
              <thead className="text-abu"><tr><th className="py-1 font-medium">Pemain</th><th className="font-medium">Menang</th><th className="font-medium">Main</th></tr></thead>
              <tbody>
                {stats.top.map((t, i) => (
                  <tr key={i} className={t.you ? 'font-bold text-api' : ''}>
                    <td className="border-t border-garis py-1.5"><span className="flex items-center gap-2"><Face puppet={t.puppet} className="size-8" />{t.name}</span></td>
                    <td className="border-t border-garis">{t.wins}</td><td className="border-t border-garis">{t.games}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      <div className="mt-6 flex flex-wrap gap-2 border-t border-garis pt-4">
        <Button onClick={() => void leave('POST', '/api/auth/logout')}>Keluar</Button>
        <Confirm title="Hapus akun?" text="Nama, wayang, dan catatan permainan Anda dihapus dari server. Ini tidak bisa dibatalkan." action="Hapus akun"
          onConfirm={() => void leave('DELETE', '/api/me')} trigger={<button type="button" className={button('bahaya')}>Hapus akun</button>} />
      </div>
    </Modal>
  );
}

export function Puppets({ value, taken = [], onPick }: { value: number; taken?: number[]; onPick: (p: number) => void }) {
  return (
    <fieldset className="mt-4">
      <legend className="mb-1.5 text-sm text-abu">Wayang Anda: <span className="text-tulang">{CAST[value].name}, {CAST[value].title.toLowerCase()}</span></legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1.5">
        {CAST.map((c, i) => (
          <button key={c.name} type="button" aria-pressed={i === value} disabled={taken.includes(i)} onClick={() => onPick(i)} title={c.name} aria-label={`${c.name}, ${c.title}`}
            className={cn('cursor-pointer rounded-kulit border-2 bg-papan disabled:cursor-not-allowed disabled:opacity-25', i === value ? 'border-api' : 'border-transparent hover:border-tepi')}>
            <Face puppet={i} className="aspect-square h-auto w-full" />
          </button>
        ))}
      </div>
    </fieldset>
  );
}
