import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clothFragment, clothVertex, finishFragment, flameFragment, floorFragment, gatherFragment, maskFragment, maskVertex, screenVertex, spreadFragment } from './glsl';
import { DEPTH, flat, hall, surface } from './material';
import { Puppet3D, Spring, type Gesture, type Look } from './puppet';

export type View = 'opening' | 'lit' | 'shadow' | 'close';
export interface StageSeat {
  id: string;
  puppet: number;
  /** steps into the light */
  front?: boolean;
  fallen?: boolean;
}
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** What one picture may cost. The stage starts at the level that suits the device and goes down by
 *  itself when frames come too slowly. */
interface Quality {
  pixels: number;
  mask: number;
  taps: number;
  /** the reflection in the floor is redrawn every so many frames */
  mirror: number;
  fps: number;
}
const LEVELS: Quality[] = [
  { pixels: 2.0e6, mask: 3072, taps: 26, mirror: 2, fps: 60 },
  { pixels: 1.25e6, mask: 2048, taps: 18, mirror: 2, fps: 60 },
  { pixels: 0.8e6, mask: 2048, taps: 14, mirror: 3, fps: 60 },
  { pixels: 0.5e6, mask: 1024, taps: 10, mirror: 4, fps: 30 },
];
const REMEMBER = 'dalang-gambar';

const CLOTH = { w: 19, h: 8.4, y: 4.05 };
/** The lamp hangs high when we stand beside it and low when we only see its shadows. */
const LAMP_LIT = new T.Vector3(0, 4.75, 4.9);
const LAMP_PHONE = new T.Vector3(0, 5.75, 4.9); // clear of the small row at the back
const LAMP_SHADOW = new T.Vector3(0, 2.55, 5.6);

function startLevel(): number {
  const small = Math.min(innerWidth, innerHeight) < 600 || (navigator.hardwareConcurrency ?? 8) <= 4;
  let last = 0;
  try {
    last = (Number(localStorage.getItem(REMEMBER)) || 0) - 1; // give the device another chance each visit
  } catch { /* storage may be closed */ }
  return Math.min(LEVELS.length - 1, Math.max(small ? 1 : 0, last));
}

export class Stage {
  private r: T.WebGLRenderer;
  private scene = new T.Scene();
  private cam = new T.PerspectiveCamera(36, 1, 0.1, 80);
  private level = startLevel();
  private q = LEVELS[this.level];
  private dpr = 1;
  private quad = new FullScreenQuad();
  private picture: T.WebGLRenderTarget;
  private glare: T.WebGLRenderTarget[] = [];
  private gather: T.ShaderMaterial;
  private spread: T.ShaderMaterial;
  private finish: T.ShaderMaterial;
  private count = 0;
  private pace = { n: 0, sum: 0, from: 0 };
  private gone = false;
  private warmed = false;
  /** Resolves when every shader is built and the first picture stands. */
  readonly ready: Promise<void>;
  private maskTarget: T.WebGLRenderTarget;
  private at = LAMP_SHADOW.clone();
  private maskCam = new T.PerspectiveCamera(96, 2, 0.3, 9);
  private lampMatrix = new T.Matrix4();
  private title?: T.Mesh;
  private mirrorTarget: T.WebGLRenderTarget;
  private mirrorCam = new T.PerspectiveCamera();
  private cloth: T.ShaderMaterial;
  private flame: T.ShaderMaterial;
  private floor: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private lamp = new T.SpotLight('#ffb46a', 0, 30, 1.4, 0.6, 1.15);
  private glow = new T.PointLight('#ff9a4a', 0, 14, 1.8);
  private sky = new T.HemisphereLight('#24304f', '#170a05', 0.35);
  private lampModel = new T.Group();
  private dust: T.Points<T.BufferGeometry, T.ShaderMaterial>;
  private puppets = new Map<string, Puppet3D>();
  private seats: StageSeat[] = [];
  private view: View = 'opening';
  private focus = '';
  private eye = { x: new Spring(0, 0, 9, 6), y: new Spring(3, 3, 9, 6), z: new Spring(-12, -12, 9, 6), tx: new Spring(0, 0, 9, 6), ty: new Spring(3, 3, 9, 6), tz: new Spring(0, 0, 9, 6) };
  private power = new Spring(1, 1, 5, 4);
  private soot = new Spring(0, 0, 4, 4);
  private dawn = new Spring(0, 0, 3, 3.5);
  private flare = 0;
  private veil = 0;
  private pointer = new T.Vector2();
  private last = 0;
  private time = 0;
  private raf = 0;
  private width = 1;
  private height = 1;
  private inset = { top: 0, bottom: 0, right: 0 };
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Called every frame with the position of each seat's label in CSS pixels. */
  onFrame?: (spots: Map<string, Spot>) => void;
  private spots = new Map<string, Spot>();

  constructor(private canvas: HTMLCanvasElement) {
    this.r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
    this.r.debug.checkShaderErrors = import.meta.env.DEV; // asking costs a wait per shader
    this.r.toneMapping = T.NoToneMapping;
    this.r.outputColorSpace = T.LinearSRGBColorSpace; // the finishing pass converts
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = T.PCFShadowMap;
    this.r.shadowMap.autoUpdate = false; // once a frame, not once a pass
    this.scene.background = new T.Color('#050203');
    this.scene.fog = new T.FogExp2('#050203', 0.018);

    this.maskTarget = new T.WebGLRenderTarget(this.q.mask, this.q.mask / 2, { type: T.HalfFloatType, format: T.RGFormat, depthBuffer: true });
    this.maskCam.layers.set(1);

    this.cloth = new T.ShaderMaterial({
      vertexShader: clothVertex, fragmentShader: clothFragment, side: T.DoubleSide,
      uniforms: {
        uMask: { value: this.maskTarget.texture }, uLampMatrix: { value: this.lampMatrix }, uLamp: { value: this.at.clone() },
        uFlame: { value: new T.Color('#ff9d4d') }, uDawn: { value: new T.Color(0, 0, 0) }, uPower: { value: 16 }, uSoot: { value: 0 },
        uTime: { value: 0 }, uSize: { value: 0.034 }, uTaps: { value: this.q.taps }, uTexel: { value: 0.8 / this.q.mask }, uWind: { value: this.still ? 0 : 1 },
      },
    });
    const cloth = new T.Mesh(new T.PlaneGeometry(CLOTH.w, CLOTH.h), this.cloth);
    cloth.position.y = CLOTH.y;
    this.scene.add(cloth);

    this.mirrorTarget = new T.WebGLRenderTarget(512, 512, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
    this.floor = new T.Mesh(new T.PlaneGeometry(60, 40), new T.ShaderMaterial({
      vertexShader: clothVertex, fragmentShader: floorFragment, uniforms: { uMirror: { value: this.mirrorTarget.texture }, uView: { value: new T.Vector2(1, 1) }, uTime: { value: 0 } },
    }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -1.25;
    this.scene.add(this.floor);

    this.lamp.target.position.set(0, 1.7, 0);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.002;
    this.lamp.shadow.radius = 4;
    this.lamp.shadow.camera.near = 0.6;
    this.scene.add(this.lamp, this.lamp.target, this.glow, this.sky);

    this.flame = new T.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 c = modelViewMatrix * vec4(0.,0.,0.,1.); c.xy += position.xy; gl_Position = projectionMatrix * c; }',
      fragmentShader: flameFragment, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPower: { value: 1 }, uFlame: { value: new T.Color('#ff7a26') } },
    });
    this.build();
    this.dust = this.motes();
    this.scene.add(this.dust);

    this.picture = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
    const pass = (fragmentShader: string, uniforms: Record<string, T.IUniform>) =>
      new T.ShaderMaterial({ vertexShader: screenVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.gather = pass(gatherFragment, { uFrom: { value: null }, uPixel: { value: new T.Vector2() }, uCut: { value: 0 } });
    this.spread = pass(spreadFragment, { uFrom: { value: null }, uPixel: { value: new T.Vector2() } });
    this.spread.transparent = true;
    this.spread.blending = T.AdditiveBlending;
    for (let i = 0; i < 5; i++) this.glare.push(new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false }));
    this.finish = pass(finishFragment, {
      tDiffuse: { value: this.picture.texture }, uGlare: { value: this.glare[0].texture }, uTime: { value: 0 }, uVeil: { value: 0 }, uVignette: { value: 0.85 }, uView: { value: new T.Vector2(1, 1) },
    });

    addEventListener('pointermove', this.onPointer, { passive: true });
    document.addEventListener('visibilitychange', this.onVisible);
    this.hang(LAMP_SHADOW);
    this.resize();
    this.aim(true);
    this.ready = this.warm();
  }

  /** Builds the shaders one by one with a breath in between. All at once they would freeze a browser
   *  that prepares them on the way to the screen, such as Firefox, for seconds. */
  private async warm() {
    const breath = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 4)));
    await breath();
    const waiting = new Map<T.Material, T.Object3D[]>();
    this.scene.traverse((o) => {
      const m = (o as T.Mesh).material as T.Material | undefined;
      if (!m) return;
      const kind = m instanceof T.MeshStandardMaterial ? this.plain : m; // these share one shader
      waiting.set(kind, [...(waiting.get(kind) ?? []), o]);
      o.visible = false;
    });
    for (const m of [this.finish, this.gather, this.spread]) {
      this.pass(m, this.glare[1]);
      await breath();
    }
    for (const things of waiting.values()) {
      if (this.gone) return;
      for (const o of things) o.visible = true;
      this.frame(0);
      await breath();
    }
    if (this.gone) return;
    this.warmed = true;
    this.resize();
    this.loop();
  }

  // ---------- what the game calls ----------

  setSeats(seats: StageSeat[]) {
    for (const [id, p] of this.puppets) {
      const s = seats.find((q) => q.id === id);
      if (!s || s.puppet !== p.puppet) {
        this.scene.remove(p.root);
        this.puppets.delete(id);
        this.spots.delete(id);
      }
    }
    const fine = !(Math.min(innerWidth, innerHeight) < 600) && seats.length < 7;
    for (const s of seats) {
      if (!this.puppets.has(s.id)) {
        const p = new Puppet3D(s.puppet, fine);
        this.puppets.set(s.id, p);
        this.scene.add(p.root);
      }
      this.puppets.get(s.id)!.fallen = !!s.fallen;
    }
    this.seats = seats;
    this.arrange();
  }

  setView(view: View, focus = '') {
    if (view === this.view && focus === this.focus) return;
    const crossing = (view === 'opening' || view === 'shadow') !== (this.view === 'opening' || this.view === 'shadow');
    this.view = view;
    this.focus = focus;
    if (crossing) {
      // the camera slips through the cloth: a flash of its warm light hides the jump
      this.veil = this.still ? 0.35 : 1;
      this.hang(view === 'opening' || view === 'shadow' ? LAMP_SHADOW : LAMP_LIT);
      this.aim(true);
      this.eye.z.x *= 0.55;
      this.eye.z.v = 0;
    } else this.aim(this.still);
    this.arrange();
  }

  /** How far the night has gone towards dawn and towards darkness, both 0 to 1. */
  setNight(bright: number, dark: number) {
    this.power.to = 1 + bright * 0.2 - dark * 0.5;
    this.soot.to = dark;
    this.dawn.to = bright;
  }

  /** The lamp flares up or nearly goes out for a moment. */
  pulse(bright: boolean) {
    this.flare = bright ? 1.3 : -1;
  }

  voice(id: string, level: number) {
    const p = this.puppets.get(id);
    if (p) p.voice = level;
  }

  gesture(id: string, kind: Gesture, target?: string) {
    const to = target ? this.puppets.get(target)?.root.position : undefined;
    this.puppets.get(id)?.act(kind, this.time, to);
  }

  /** Room taken by the interface, so that the picture is centred in what is left. */
  setInset(top: number, bottom: number, right: number) {
    if (this.inset.top === top && this.inset.bottom === bottom && this.inset.right === right) return;
    this.inset = { top, bottom, right };
    this.resize();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    removeEventListener('pointermove', this.onPointer);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.gone = true;
    for (const t of [this.picture, this.maskTarget, this.mirrorTarget, ...this.glare]) t.dispose();
    this.r.dispose();
  }

  /** Letters cut from leather, held against the cloth: the name of the game is a shadow too. */
  setTitle(text: string) {
    const draw = () => {
      const c = document.createElement('canvas');
      c.width = 2048;
      c.height = 512;
      const o = c.getContext('2d')!;
      o.font = '400 400px "Sirin Stencil"';
      o.textAlign = 'center';
      o.textBaseline = 'middle';
      o.letterSpacing = '26px';
      o.fillText(text, 1037, 262);
      // rows of punched holes along the middle of the strokes
      o.globalCompositeOperation = 'destination-out';
      for (let y = 30; y < 500; y += 21) for (let x = 20; x < 2040; x += 21) {
        o.beginPath();
        o.ellipse(x + ((y / 21) & 1) * 10, y, 3.4, 3.4, 0, 0, 7);
        o.fill();
      }
      const map = new T.CanvasTexture(c);
      map.generateMipmaps = true;
      const m = new T.Mesh(new T.PlaneGeometry(9.6, 2.4), new T.ShaderMaterial({
        vertexShader: maskVertex, fragmentShader: maskFragment, side: T.DoubleSide, uniforms: { map: { value: map }, uSolid: { value: 0 } },
      }));
      m.scale.x = -1; // read from the other side of the cloth
      m.layers.set(1);
      this.title = m;
      this.scene.add(m);
      this.arrange();
    };
    void document.fonts.load('400 400px "Sirin Stencil"', text).then(draw, draw);
  }

  private hang(at: T.Vector3) {
    this.at.copy(at);
    this.maskCam.position.copy(at);
    this.maskCam.lookAt(at.x, at.y, 0);
    this.maskCam.updateMatrixWorld();
    this.maskCam.updateProjectionMatrix();
    this.lampMatrix.multiplyMatrices(this.maskCam.projectionMatrix, this.maskCam.matrixWorldInverse);
    this.lamp.position.copy(at);
    this.glow.position.set(at.x, at.y + 0.3, at.z + 0.2);
    this.lampModel.position.set(at.x, at.y - 0.3, at.z);
  }

  // ---------- layout ----------

  private get free() {
    const w = Math.max(200, this.width - this.inset.right);
    const h = Math.max(200, this.height - this.inset.top - this.inset.bottom);
    return { w, h, tall: w < 620 || w / h < 0.95 };
  }

  private arrange() {
    const n = this.seats.length;
    const { tall } = this.free;
    if (this.view !== 'opening' && this.view !== 'shadow') this.hang(tall ? LAMP_PHONE : LAMP_LIT);
    const opening = this.view === 'opening';
    if (this.title) {
      this.title.visible = opening;
      this.title.position.set(0, tall ? 5.1 : 4.55, 0.3);
      this.title.scale.set(tall ? -0.66 : -0.9, tall ? 0.66 : 0.9, 1);
    }
    if (!n) return;
    const rows = tall && n > 5 && !opening ? 2 : 1;
    const perRow = Math.ceil(n / rows);
    const front = this.seats.filter((s) => s.front);
    const rest = this.seats.filter((s) => !s.front);
    const span = tall ? 1.55 : 2;
    const wing = front.length ? (front.length * span) / 2 + 0.55 : 0;
    this.seats.forEach((s, i) => {
      const row = rows === 2 && i < perRow ? 1 : 0; // the first ones stand on the upper trunk
      const k = rows === 2 ? (row ? i : i - perRow) : i;
      const count = rows === 2 ? (row ? perRow : n - perRow) : n;
      const gap = tall ? (rows === 2 ? 1.36 : 1.3) : Math.min(1.8, 14.5 / n);
      const mid = (k - (count - 1) / 2) * gap;
      const size = tall ? 0.72 : n > 8 ? 0.94 : 1.04;
      let look: Look = { x: mid, y: row ? 2.32 : 0, z: row ? 0.95 : 1.25, size, face: mid <= 0.01 ? 1 : -1 };
      if (opening) {
        // two sides facing each other; far ones are close to the cloth and sharp
        const x = (i - (n - 1) / 2) * (tall ? 1.5 : 2.75);
        look = { x, y: 0.05, z: i % 2 ? 0.75 : 0.4, size: tall ? 0.72 : 0.9, face: x <= 0.01 ? 1 : -1 };
      } else if (tall && front.length) {
        // phones: the others watch from above, small; the pair stands large in front
        if (s.front) {
          const x = (front.indexOf(s) - (front.length - 1) / 2) * 1.9;
          look = { x, y: 0, z: 1.7, size: 0.9, face: x <= 0.01 ? 1 : -1 };
        } else {
          const r = rest.indexOf(s);
          const lines = rest.length > 5 ? 2 : 1;
          const per = Math.ceil(rest.length / lines);
          const line = Math.floor(r / per);
          const inLine = line === lines - 1 ? rest.length - per * (lines - 1) : per;
          const x = ((r % per) - (inLine - 1) / 2) * (6.6 / Math.max(4, per));
          look = { x, y: 3.35 + (lines - 1 - line) * 1.75, z: 0.8, size: 0.44, face: x <= 0.01 ? 1 : -1 };
        }
      } else if (s.front) {
        const x = (front.indexOf(s) - (front.length - 1) / 2) * span;
        look = { x, y: tall ? (rows === 2 ? 1.05 : 0.8) : 0.62, z: 2, size: tall ? 0.84 : 1.12, face: x <= 0.01 ? 1 : -1 };
      } else if (front.length && rows === 1) {
        // the others make room in the middle
        const r = rest.indexOf(s);
        const left = r < Math.ceil(rest.length / 2);
        const place = left ? r : rest.length - 1 - r;
        const many = Math.ceil(rest.length / 2);
        const step = Math.min(1.5, (Math.min(7.4, n * 0.9 + 0.6) - wing) / Math.max(1, many - 0.6));
        const x = wing + (many - 1 - place) * step + 0.5;
        look = { ...look, x: left ? -x : x, y: -0.12, size: size * 0.9, face: left ? 1 : -1 };
      }
      if (this.view === 'shadow') look.z = s.front ? 0.3 : 0.45; // close to the cloth, so the shadows are crisp
      this.puppets.get(s.id)?.place(look);
    });
    this.aim(false);
  }

  private aim(jump: boolean) {
    const { w, h, tall } = this.free;
    const tan = Math.tan(T.MathUtils.degToRad(this.cam.fov / 2));
    // field of view of the free part of the window
    const fit = (width: number, height: number) =>
      Math.max(width / (2 * tan * (w / this.height)), height / (2 * tan * (h / this.height)));
    const n = Math.max(1, this.seats.length);
    let [x, y, z, tx, ty, tz] = [0, 3, 12, 0, 2.9, 0];
    if (this.view === 'opening') {
      z = -fit(tall ? 8.2 : 20.4, tall ? 9 : 10.6);
      [y, ty] = [1.25, tall ? 3 : 2.75];
    } else if (this.view === 'shadow') {
      const front = this.seats.filter((s) => s.front).length;
      const upper = tall && front && n - front > 5;
      z = -fit(tall ? (n ? 8.4 : 9.4) : 15.4, tall && n ? (upper ? 8 : 6.4) : 7);
      [y, ty] = [2.5, tall && n ? (upper ? 3.2 : 2.5) : 2.7];
    } else if (this.view === 'close') {
      const p = this.puppets.get(this.focus);
      const l = p?.look ?? { x: 0, y: 0, z: 1, size: 1, face: 1 };
      z = l.z + fit(2.7 * l.size, 3.7 * l.size);
      [x, tx, y, ty, tz] = [l.x + 0.5, l.x, l.y + 1.9 * l.size, l.y + 1.75 * l.size, l.z];
    } else {
      const rows = tall && n > 5 ? 2 : 1;
      const front = this.seats.filter((s) => s.front).length;
      const count = Math.ceil(n / rows);
      const span = tall ? (front ? 7.2 : Math.max(6, count * 1.36 + 1)) : Math.max(11.5, Math.min(16.4, n * 1.8 + 1.6));
      const upper = tall && front && n - front > 5;
      z = 1.2 + fit(span, tall ? (upper ? 7.4 : front ? 5.9 : rows === 2 ? 5.6 : 3.8) : 6.3);
      [y, ty] = [3.1, tall ? (upper ? 3.1 : front ? 2.35 : rows === 2 ? 2.2 : 1.5) : 2.55];
    }
    const e = this.eye;
    const set = (s: Spring, v: number) => (jump ? s.snap(v) : (s.to = v));
    set(e.x, x), set(e.y, y), set(e.z, z), set(e.tx, tx), set(e.ty, ty), set(e.tz, tz);
  }

  resize = () => {
    this.width = this.canvas.clientWidth || innerWidth;
    this.height = this.canvas.clientHeight || innerHeight;
    this.dpr = !this.warmed ? 64 / this.width : Math.min(devicePixelRatio, 2, Math.sqrt(this.q.pixels / (this.width * this.height)));
    this.r.setPixelRatio(this.dpr);
    this.r.setSize(this.width, this.height, false);
    this.cam.aspect = this.width / this.height;
    // shift the picture into the free area
    this.cam.setViewOffset(this.width, this.height, this.inset.right / 2, (this.inset.bottom - this.inset.top) / 2, this.width, this.height);
    this.cam.updateProjectionMatrix();
    const px = this.r.getDrawingBufferSize(new T.Vector2());
    this.floor.material.uniforms.uView.value.copy(px);
    this.finish.uniforms.uView.value.copy(px);
    this.picture.setSize(px.x, px.y);
    this.glare.forEach((t, i) => t.setSize(Math.max(2, px.x >> (i + 1)), Math.max(2, px.y >> (i + 1))));
    this.mirrorTarget.setSize(Math.round(px.x / 3), Math.round(px.y / 3));
    this.arrange();
    this.aim(false);
  };

  // ---------- things on the stage ----------

  private plain = flat('#4a1a10', 0, 0.55);

  private build() {
    const load = (f: string, color: boolean) => {
      const t = new T.TextureLoader().load(`/art/${f}`);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = 4;
      if (color) t.colorSpace = T.SRGBColorSpace;
      return t;
    };
    const [map, normal] = [load('ukir.webp', true), load('ukir-n.webp', false)];
    const gilded = surface({ map, normal, relief: 2.2, roughness: 0.7, gain: 1 });
    /** the ornament repeats along the wood */
    const along = <G extends T.BufferGeometry>(g: G, times: number): G => {
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * times);
      return g;
    };
    // Everything that never moves by itself is melted into one mesh per material: a few draws, not hundreds.
    const parts = new Map<string, { m: T.Material; parent: T.Object3D; shadow: boolean; list: T.BufferGeometry[] }>();
    const mesh = (g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0, turn: [number, number, number] = [0, 0, 0], shadow = true, parent: T.Object3D = this.scene) => {
      const key = [m.uuid, parent.uuid, shadow].join();
      const one = g.clone().applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(...turn)), new T.Vector3(1, 1, 1)));
      if (!parts.has(key)) parts.set(key, { m, parent, shadow, list: [] });
      parts.get(key)!.list.push(one);
    };
    // frame of carved, gilded wood
    const top = CLOTH.y + CLOTH.h / 2;
    const beam = new T.BoxGeometry(CLOTH.w + 2.4, 0.95, 0.42);
    along(beam, 5);
    mesh(beam, gilded, 0, top + 0.3, 0);
    mesh(beam, gilded, 0, -0.42, 0);
    const post = along(new T.BoxGeometry(CLOTH.h + 2.2, 0.95, 0.46), 2.4);
    for (const s of [-1, 1]) mesh(post, gilded, s * (CLOTH.w / 2 + 0.32), CLOTH.y, 0, [0, 0, Math.PI / 2]);
    // red hem of the cloth
    const hem = flat('#7d1512', 0, 0.85);
    for (const y of [top - 0.35, 0.28]) for (const z of [0.012, -0.012]) mesh(new T.PlaneGeometry(CLOTH.w, 0.42), hem, 0, y, z, [0, 0, 0], false);

    // banana trunks that hold the puppets
    const bark = document.createElement('canvas');
    bark.width = 1024;
    bark.height = 256;
    const c = bark.getContext('2d')!;
    c.fillStyle = '#4d5a2c';
    c.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 1500; i++) {
      const g = Math.random();
      c.fillStyle = `rgb(${60 + g * 84} ${66 + g * 78} ${26 + g * 48} / .3)`;
      c.fillRect(Math.random() * 1024 - 100, Math.random() * 256, 80 + Math.random() * 420, 0.6 + Math.random() * 2.4);
    }
    for (let i = 0; i < 26; i++) {
      c.fillStyle = `rgb(60 40 16 / ${0.12 + Math.random() * 0.3})`;
      c.fillRect(Math.random() * 1024, Math.random() * 256, 30 + Math.random() * 160, 2 + Math.random() * 7);
    }
    const barkMap = new T.CanvasTexture(bark);
    barkMap.colorSpace = T.SRGBColorSpace;
    barkMap.wrapS = barkMap.wrapT = T.RepeatWrapping;
    barkMap.repeat.set(1, 4);
    barkMap.rotation = Math.PI / 2;
    const trunk = surface({ map: barkMap, roughness: 0.42, gain: 1 });
    const log = new T.CylinderGeometry(0.52, 0.56, 21, 28, 1);
    mesh(log, trunk, 0, -0.42, 1.35, [0, 0, Math.PI / 2]);

    // bronze: gongs at the sides, small kettles in front of the audience
    const bronze = flat('#a8743a', 1, 0.3, 1.6);
    const wood = this.plain;
    const gong = (radius: number) =>
      new T.LatheGeometry([[0, 0.34], [0.12, 0.33], [0.2, 0.24], [0.24, 0.14], [0.55, 0.11], [0.92, 0.08], [1, 0], [0.94, -0.3], [0.9, -0.3]].map(([x, y]) => new T.Vector2(x * radius, y * radius)), 72);
    for (const s of [-1, 1])
      for (const [r, x, y, z] of [[1.45, 10.9, 1.15, -3.1], [0.95, 9.1, 0.35, -5.2]] as const) {
        mesh(gong(r), bronze, s * x, y, z, [-Math.PI / 2 + 0.05, 0, s * -0.5]);
        for (const p of [-1, 1]) mesh(new T.CylinderGeometry(0.09, 0.13, 4.3, 12), wood, s * x + p * (r + 0.35), 0.75, z);
        mesh(new T.CylinderGeometry(0.11, 0.11, r * 2 + 1.3, 12), wood, s * x, 2.85, z, [0, 0, Math.PI / 2]);
      }
    const kettle = new T.LatheGeometry([[0, 0.36], [0.07, 0.35], [0.12, 0.25], [0.3, 0.2], [0.42, 0.1], [0.43, -0.12], [0.34, -0.3]].map(([x, y]) => new T.Vector2(x, y)), 40);
    for (let i = 0; i < 14; i++) {
      const side = i < 7 ? -1 : 1;
      const k = i % 7;
      mesh(kettle, bronze, side * (3.1 + k * 0.98), -0.72, -4.9 - (k % 2) * 0.12);
    }
    for (const s of [-1, 1]) mesh(along(new T.BoxGeometry(7.3, 0.34, 1.05), 3), gilded, s * 6.05, -1.05, -4.95);

    // the lamp: a bronze bowl on chains
    const bowl = new T.LatheGeometry([[0, -0.46], [0.1, -0.44], [0.14, -0.34], [0.3, -0.24], [0.44, -0.06], [0.47, 0.02], [0.42, 0.03], [0.3, -0.08], [0, -0.12]].map(([x, y]) => new T.Vector2(x, y)), 48);
    mesh(bowl, bronze, 0, 0, 0, [0, 0, 0], false, this.lampModel);
    for (const a of [0.3, 2.4, 4.5]) {
      for (let k = 0; k < 16; k++) {
        mesh(new T.TorusGeometry(0.045, 0.012, 6, 12), bronze, Math.cos(a) * 0.42 * (1 - k / 17), 0.1 + k * 0.15, Math.sin(a) * 0.42 * (1 - k / 17), [0, a + (k % 2) * 1.57, 0], false, this.lampModel);
      }
    }
    const fire = new T.Mesh(new T.PlaneGeometry(1.15, 1.35), this.flame);
    fire.position.y = 0.5;
    this.lampModel.add(fire);
    this.scene.add(this.lampModel);

    // pillars and far lamps of the hall, for depth on both sides
    const pillar = new T.CylinderGeometry(0.34, 0.4, 13, 10);
    for (const x of [-13.5, 13.5, -9, 9]) for (const z of [-9.5, 9]) mesh(pillar, wood, x * (z > 0 ? 1.1 : 1), 5, z * 1.2, [0, 0, 0], false);
    for (const { m, parent, shadow, list } of parts.values()) {
      const o = new T.Mesh(mergeGeometries(list), m);
      o.customDepthMaterial = DEPTH;
      o.castShadow = shadow;
      o.receiveShadow = true;
      parent.add(o);
    }
  }

  private motes() {
    const n = 220;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (Math.random() - 0.5) * [17, 7, 8][i % 3] + [0, 3.4, 2.6][i % 3]), 3));
    g.setAttribute('seed', new T.BufferAttribute(Float32Array.from({ length: n }, () => Math.random()), 1));
    return new T.Points(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uPower: { value: 1 }, uLamp: { value: this.at } },
      vertexShader: `attribute float seed; uniform float uTime, uScale; uniform vec3 uLamp; varying float vA;
        void main(){ vec3 p = position; p.x += sin(uTime * .13 + seed * 40.) * .7; p.y = mod(p.y + uTime * (.03 + seed * .06), 7.); p.z += cos(uTime * .11 + seed * 71.) * .5;
        vec4 v = viewMatrix * vec4(p, 1.); float d = distance(p, uLamp); vA = (.35 + .65 * sin(uTime * (.6 + seed) + seed * 50.)) / (1. + d * d * .16);
        gl_PointSize = uScale * (1.2 + seed * 2.6) * 9. / -v.z; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform float uPower; varying float vA; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(1., .62, .3) * smoothstep(.5, 0., d) * vA * uPower * 1.3, 1.); }`,
    }));
  }

  // ---------- frame ----------

  private onPointer = (e: PointerEvent) => this.pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  private onVisible = () => {
    cancelAnimationFrame(this.raf);
    if (!document.hidden) {
      this.last = this.pace.from = this.pace.n = this.pace.sum = 0;
      if (this.warmed) this.loop();
    }
  };

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now() / 1000;
    const gap = now - this.last;
    if (gap < 1 / this.q.fps - 0.004) return; // fast displays ask more often than the eye needs
    this.frame(this.last ? Math.min(0.05, gap) : 0.016);
    if (this.last) this.watch(gap, now);
    this.last = now;
  };

  /** Goes one level down when a second of frames was too slow, and remembers it for the next visit. */
  private watch(gap: number, now: number) {
    const p = this.pace;
    if (!p.from) p.from = now;
    if (now - p.from < 1.5 || gap > 0.5) return; // the first moments and long pauses say nothing
    p.sum += gap;
    if (++p.n < 45) return;
    const slow = p.sum / p.n > 1.45 / this.q.fps;
    p.n = p.sum = 0;
    if (!slow || this.level === LEVELS.length - 1) return;
    this.q = LEVELS[++this.level];
    p.from = 0;
    try {
      localStorage.setItem(REMEMBER, String(this.level));
    } catch { /* storage may be closed */ }
    this.maskTarget.setSize(this.q.mask, this.q.mask / 2);
    this.cloth.uniforms.uTaps.value = this.q.taps;
    this.cloth.uniforms.uTexel.value = 0.8 / this.q.mask;
    this.resize();
  }

  private frame(dt: number) {
    const t = (this.time += dt);
    const calm = this.still ? 0.15 : 1;
    const flick = 1 + calm * (0.05 * Math.sin(t * 9.1) + 0.045 * Math.sin(t * 13.7 + 1) + 0.05 * Math.sin(t * 3.3 + 2) * Math.sin(t * 1.9));
    this.flare *= Math.exp(-dt * 1.7);
    const power = Math.max(0.12, this.power.step(dt) * flick + this.flare * 0.62);
    const dawn = this.dawn.step(dt);
    const soot = this.soot.step(dt);
    const u = this.cloth.uniforms;
    u.uTime.value = t;
    const near = this.view === 'opening' || this.view === 'shadow';
    u.uPower.value = (near ? 36 : 16) * power;
    u.uSoot.value = soot;
    u.uLamp.value.set(this.at.x + calm * 0.035 * Math.sin(t * 7.3), this.at.y + calm * 0.03 * Math.sin(t * 9.7), this.at.z);
    u.uFlame.value.setRGB(1, 0.6 - soot * 0.13 + dawn * 0.06, 0.27 - soot * 0.13 + dawn * 0.08);
    u.uDawn.value.setRGB(0.34, 0.25, 0.27).multiplyScalar(dawn * dawn * 0.9 + dawn * 0.12);
    this.lamp.color.copy(u.uFlame.value);
    this.lamp.intensity = 30 * power;
    this.glow.color.copy(u.uFlame.value);
    this.glow.intensity = 5 * power;
    this.sky.color.setRGB(0.05 + dawn * 0.42, 0.07 + dawn * 0.3, 0.16 + dawn * 0.28);
    this.sky.intensity = 0.7 + dawn * 1.5;
    hall.value = 0.22 + 0.26 * power + dawn * 0.2;
    this.flame.uniforms.uTime.value = t * (this.still ? 0.25 : 1);
    this.flame.uniforms.uPower.value = Math.min(1.5, power);
    this.dust.material.uniforms.uTime.value = t * calm;
    this.dust.material.uniforms.uPower.value = power;
    this.dust.material.uniforms.uScale.value = this.height * this.dpr * 0.0022;

    for (const p of this.puppets.values()) p.update(dt, t * (this.still ? 0.3 : 1));

    const e = this.eye;
    const sway = this.still ? 0 : 1;
    const z = e.z.step(dt);
    this.cam.position.set(e.x.step(dt) + sway * (this.pointer.x * 0.35 * Math.sign(z) + Math.sin(t * 0.17) * 0.12), e.y.step(dt) + sway * (-this.pointer.y * 0.16 + Math.sin(t * 0.23) * 0.05), z);
    this.cam.lookAt(e.tx.step(dt), e.ty.step(dt), e.tz.step(dt));
    this.cam.updateMatrixWorld();

    // 1. what the lamp sees  2. the mirrored hall  3. the picture
    this.r.setRenderTarget(this.maskTarget);
    this.r.setClearColor(0x000000, 0);
    const bg = this.scene.background;
    this.scene.background = null;
    this.r.clear();
    this.r.render(this.scene, this.maskCam);
    this.scene.background = bg;
    // from the audience side the shadows on the wood hardly show
    if (this.count % (near ? 6 : 1) === 0) this.r.shadowMap.needsUpdate = true;
    if (this.count++ % this.q.mirror === 0) this.mirror();
    this.finish.uniforms.uTime.value = t;
    this.veil = Math.max(0, this.veil - dt * 1.35);
    this.finish.uniforms.uVeil.value = this.veil * this.veil * (3 - 2 * this.veil);
    this.r.setRenderTarget(this.picture);
    this.r.clear();
    this.r.render(this.scene, this.cam);
    // glare around the flame: gathered into ever smaller pictures, then spread back
    this.gather.uniforms.uCut.value = 1.15;
    this.glare.forEach((to, i) => {
      const from = i ? this.glare[i - 1] : this.picture;
      this.gather.uniforms.uFrom.value = from.texture;
      this.gather.uniforms.uPixel.value.set(1 / from.width, 1 / from.height);
      this.pass(this.gather, to);
      this.gather.uniforms.uCut.value = 0;
    });
    this.r.autoClear = false;
    for (let i = this.glare.length - 1; i > 0; i--) {
      this.spread.uniforms.uFrom.value = this.glare[i].texture;
      this.spread.uniforms.uPixel.value.set(1 / this.glare[i].width, 1 / this.glare[i].height);
      this.pass(this.spread, this.glare[i - 1]);
    }
    this.r.autoClear = true;
    this.pass(this.finish, null);
    this.report();
  }

  private pass(m: T.ShaderMaterial, to: T.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.quad.render(this.r);
  }

  private mirror() {
    const y = this.floor.position.y;
    const m = this.mirrorCam;
    m.projectionMatrix.copy(this.cam.projectionMatrix);
    // reflect the camera in the floor plane; flipping the scene keeps triangle winding simple
    const flip = new T.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * y, 0);
    m.matrixAutoUpdate = false;
    m.matrixWorldInverse.copy(this.cam.matrixWorldInverse).multiply(flip);
    m.matrixWorld.copy(m.matrixWorldInverse).invert();
    m.matrixWorldAutoUpdate = false;
    this.floor.visible = false;
    this.r.setRenderTarget(this.mirrorTarget);
    this.r.clear();
    this.r.render(this.scene, m);
    this.r.setRenderTarget(null);
    this.floor.visible = true;
  }

  private tmp = new T.Vector3();
  private foot = new T.Vector3();
  private report() {
    if (!this.onFrame) return;
    const through = this.view === 'shadow' || this.view === 'opening';
    for (const [id, p] of this.puppets) {
      p.head(this.tmp);
      this.foot.copy(p.root.position);
      if (through)
        for (const v of [this.tmp, this.foot]) { // where the lamp throws it onto the cloth
          const at = this.at;
          const k = at.z / (at.z - v.z);
          v.set(at.x + (v.x - at.x) * k, at.y + (v.y - at.y) * k, 0);
        }
      this.tmp.project(this.cam);
      this.foot.project(this.cam);
      const sx = (this.tmp.x * 0.5 + 0.5) * this.width;
      const top = (0.5 - this.tmp.y * 0.5) * this.height;
      const bottom = (0.5 - this.foot.y * 0.5) * this.height;
      const spot = this.spots.get(id) ?? { x: 0, y: 0, w: 0, h: 0 };
      spot.x = sx;
      spot.y = top;
      spot.h = Math.max(40, bottom - top);
      spot.w = spot.h * 0.5;
      this.spots.set(id, spot);
    }
    this.onFrame(this.spots);
  }
}
