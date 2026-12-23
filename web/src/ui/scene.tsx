import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { Gesture } from '../stage/puppet';
import type { Stage, StageSeat, View } from '../stage/stage';

// One 3D stage lives behind every page. Pages describe what should be on it; the stage itself is
// loaded after the first paint and may be missing altogether on a device without WebGL.

interface Wish {
  seats: StageSeat[];
  view: View;
  focus: string;
  bright: number;
  dark: number;
}
let stage: Stage | undefined;
let state: 'loading' | 'ready' | 'none' = 'loading';
let wish: Wish = { seats: [], view: 'opening', focus: '', bright: 0, dark: 0 };
let inset = { top: 0, bottom: 0, right: 0 };
let loud: ((id: string) => number) | undefined;
const subs = new Set<() => void>();
const plates = new Map<string, HTMLElement>();
const sizes = new WeakMap<HTMLElement, string>();

function apply() {
  if (!stage) return;
  stage.setInset(inset.top, inset.bottom, inset.right);
  stage.setView(wish.view, wish.focus);
  stage.setSeats(wish.seats);
  stage.setNight(wish.bright, wish.dark);
}

function onFrame(spots: Map<string, { x: number; y: number; w: number; h: number }>) {
  for (const [id, s] of spots) {
    stage?.voice(id, loud?.(id) ?? 0);
    const el = plates.get(id);
    if (!el) continue;
    el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`;
    const size = `${Math.round(s.w / 4) * 4}x${Math.round(s.h / 4) * 4}`;
    if (sizes.get(el) !== size) {
      sizes.set(el, size);
      el.style.setProperty('--w', `${Math.round(s.w / 4) * 4}px`);
      el.style.setProperty('--h', `${Math.round(s.h / 4) * 4}px`);
    }
  }
}

export function SceneCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    const canvas = ref.current!;
    const set = (s: typeof state) => {
      state = s;
      document.documentElement.classList.toggle('tanpa-panggung', s === 'none');
      subs.forEach((f) => f());
    };
    import('../stage/stage')
      .then(async ({ Stage }) => {
        if (gone) return;
        stage = new Stage(canvas);
        stage.onFrame = onFrame;
        stage.setTitle('DALANG');
        apply();
        await stage.ready;
        if (!gone) set('ready');
      })
      .catch((e) => {
        // a new version was published while this page was loading: start over, once
        if (e instanceof TypeError && /import/i.test(e.message) && !sessionStorage.getItem('muat-ulang')) {
          sessionStorage.setItem('muat-ulang', '1');
          location.reload();
          return;
        }
        console.warn('3D stage not available', e);
        if (!gone) set('none');
      });
    const resize = () => stage?.resize();
    addEventListener('resize', resize);
    return () => {
      gone = true;
      removeEventListener('resize', resize);
      stage?.dispose();
      stage = undefined;
    };
  }, []);
  const s = useStageState();
  return <canvas ref={ref} aria-hidden className={`fixed inset-0 h-dvh w-full transition-opacity duration-700 ${s === 'ready' ? 'opacity-100' : 'opacity-0'}`} />;
}

export const useStageState = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state);

export function useScene(w: Wish, level?: (id: string) => number) {
  const key = JSON.stringify(w);
  useLayoutEffect(() => {
    wish = JSON.parse(key) as Wish;
    loud = level;
    apply();
  }, [key, level]);
}

/** Reports the room an element takes at one side of the window, so that the picture stays centred. */
export function useInset(ref: RefObject<HTMLElement | null>, side: 'top' | 'bottom' | 'right', on = true, extra = 0) {
  useLayoutEffect(() => {
    const el = ref.current;
    const put = (v: number) => {
      inset = { ...inset, [side]: v };
      stage?.setInset(inset.top, inset.bottom, inset.right);
    };
    if (!el || !on) {
      put(0);
      return;
    }
    const measure = () => {
      const r = el.getBoundingClientRect();
      put(Math.round(side === 'top' ? r.bottom : side === 'bottom' ? innerHeight - r.top : innerWidth - r.left) + extra);
    };
    const o = new ResizeObserver(measure);
    o.observe(el);
    addEventListener('resize', measure);
    measure();
    return () => {
      o.disconnect();
      removeEventListener('resize', measure);
      put(0);
    };
  }, [ref, side, on, extra]);
}

export const plate = (id: string) => (el: HTMLElement | null) => {
  if (el) plates.set(id, el);
  else plates.delete(id);
};
export const gesture = (id: string, kind: Gesture, to?: string) => stage?.gesture(id, kind, to);
export const pulse = (bright: boolean) => stage?.pulse(bright);
