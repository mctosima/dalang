import { useCallback, useEffect, useState } from 'react';
import { api } from './net/api';
import { fromGoogle } from './net/google';
import type { Config, User } from './net/types';
import { Home, SignIn } from './ui/Home';
import { Intro } from './ui/Intro';
import { Button } from './ui/kit';
import { Room } from './ui/Room';
import { Rules } from './ui/Rules';
import { SceneCanvas, useScene } from './ui/scene';

function usePath(): [string, (to: string) => void] {
  const [path, set] = useState(location.pathname);
  useEffect(() => {
    const f = () => set(location.pathname);
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  const go = useCallback((to: string) => {
    if (to !== location.pathname) history.pushState(null, '', to);
    set(to);
  }, []);
  return [path, go];
}

export function App() {
  const [path, go] = usePath();
  const [config, setConfig] = useState<Config | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    fromGoogle()
      .then((u) => Promise.all([api<Config>('GET', '/api/config'), u ?? api<User>('GET', '/api/me').catch((e) => (e.status === 401 ? null : Promise.reject(e)))]))
      .then(([c, u]) => (setUser(u), setConfig(c)), (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const code = path.match(/^\/r\/([A-Za-z0-9]{4,6})\/?$/)?.[1]?.toUpperCase();
  return (
    <>
      <SceneCanvas />
      {error ? <Notice title="Panggung belum siap" text={error} action="Coba lagi" onAction={() => location.reload()} />
        : path === '/cara-main' ? <RulesPage go={go} />
        : path === '/pembuka' ? <Intro end="Ke panggung" onDone={() => go('/')} />
        : code && config && user ? <Room key={code} code={code} go={go} />
        : code && config ? (
          <Notice title={`Anda diundang ke meja ${code}`} text="Masuk dulu supaya tempat duduk Anda tersimpan."><SignIn config={config} onUser={setUser} /></Notice>
        ) : code ? null : <Home user={user} config={config} go={go} onUser={setUser} />}
    </>
  );
}

function Notice({ title, text, action, onAction, children }: { title: string; text: string; action?: string; onAction?: () => void; children?: React.ReactNode }) {
  useScene({ seats: [], view: 'shadow', focus: '', bright: 0, dark: 0 });
  return (
    <main className="fixed inset-0 grid place-content-center justify-items-center gap-4 p-6 text-center">
      <div className="rounded-kulit border border-garis bg-kayu p-6">
        <h1 className="text-3xl">{title}</h1>
        <p className="mt-2 mb-5 max-w-[40ch]">{text}</p>
        {children ?? <Button kind="utama" onClick={onAction}>{action}</Button>}
      </div>
    </main>
  );
}

function RulesPage({ go }: { go: (p: string) => void }) {
  useScene({ seats: [], view: 'shadow', focus: '', bright: 0, dark: 0 });
  return (
    <main className="relative z-10 mx-auto max-w-4xl p-4 sm:py-10">
      <div className="rounded-kulit border border-garis bg-kayu p-5 sm:p-9">
        <h1 className="mb-4 text-4xl">Cara main DALANG</h1>
        <Rules />
        <Button kind="utama" className="mt-8" onClick={() => go('/')}>Ke panggung</Button>
      </div>
    </main>
  );
}
