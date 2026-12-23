import * as T from 'three';
import { maskFragment, maskVertex } from './glsl';

const U = 0.0021; // world units per drawing unit; a figure is about three units tall
const ATLAS = { w: 1200, h: 1500 };
const loader = new T.TextureLoader();

/** Number that follows its target like a weight on a spring. */
export class Spring {
  v = 0;
  constructor(public x: number, public to = x, public stiff = 60, public damp = 11) {}
  step(dt: number): number {
    this.v += ((this.to - this.x) * this.stiff - this.v * this.damp) * dt;
    return (this.x += this.v * dt);
  }
  snap(x: number) {
    this.x = this.to = x;
    this.v = 0;
  }
}

interface Skin {
  lit: T.MeshStandardMaterial;
  mask: T.ShaderMaterial;
  depth: T.MeshDepthMaterial;
}
const skins = new Map<string, Skin>();

function texture(url: string, color: boolean): T.Texture {
  const t = loader.load(url);
  t.anisotropy = 8;
  t.flipY = false;
  if (color) t.colorSpace = T.SRGBColorSpace;
  return t;
}

export function skin(puppet: number, fine: boolean): Skin {
  const key = puppet + (fine ? '' : '-s');
  let s = skins.get(key);
  if (s) return s;
  const map = texture(`/art/p${puppet}${fine ? '' : '-s'}.webp`, true);
  const surface = texture(`/art/p${puppet}${fine ? '-n' : '-sn'}.webp`, false);
  const lit = new T.MeshStandardMaterial({
    map, normalMap: surface, metalnessMap: surface, metalness: 1, roughness: 0.46, alphaTest: 0.5,
    alphaToCoverage: true, side: T.DoubleSide, envMapIntensity: 1.1, normalScale: new T.Vector2(2.4, 2.4),
  });
  lit.onBeforeCompile = (sh) => {
    // the surface texture keeps x and y of the normal and uses blue for metal
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replace(
        'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
        'vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 ); mapN.z = sqrt( max( 0.05, 1.0 - dot( mapN.xy, mapN.xy ) ) );'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.62, 0.3, texture2D( metalnessMap, vMetalnessMapUv ).b );');
  };
  const mask = new T.ShaderMaterial({
    vertexShader: maskVertex, fragmentShader: maskFragment, side: T.DoubleSide, uniforms: { map: { value: map }, uSolid: { value: 0 } },
  });
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.5, side: T.DoubleSide });
  s = { lit, mask, depth };
  skins.set(key, s);
  return s;
}

/** A leather piece cut from the atlas, slightly bent like dried hide. */
function piece(x: number, y: number, w: number, h: number, px: number, py: number, bend: number): T.BufferGeometry {
  const g = new T.PlaneGeometry(w * U, h * U, 10, 14);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = 1 - uv.getY(i);
    uv.setXY(i, (x + u * w) / ATLAS.w, (y + v * h) / ATLAS.h);
    pos.setXYZ(i, (u * w - px) * U, (py - v * h) * U, Math.sin(u * 3.1) * bend + Math.sin(v * 5) * bend * 0.6);
  }
  g.computeVertexNormals();
  return g;
}
const GEO = {
  body: piece(0, 0, 920, 1500, 440, 1500, 0.02),
  upper: piece(930, 10, 270, 480, 130, 60, 0.012),
  fore: piece(930, 500, 270, 480, 130, 60, 0.012),
  held: piece(930, 990, 270, 480, 130, 60, 0.012),
};

const horn = new T.MeshPhysicalMaterial({ color: '#c98a45', roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.15, emissive: '#3a1a06', emissiveIntensity: 0.5 });
const hornMask = new T.ShaderMaterial({ vertexShader: maskVertex, fragmentShader: maskFragment, uniforms: { map: { value: null }, uSolid: { value: 1 } } });
const curve = (pts: [number, number][]) => new T.CatmullRomCurve3(pts.map(([x, y]) => new T.Vector3((x - 440) * U, (1500 - y) * U, -0.035)));
const ROD = new T.TubeGeometry(curve([[454, 380], [436, 560], [452, 760], [434, 960], [450, 1160], [440, 1380], [440, 1760]]), 60, 0.02, 8);
const HAND_ROD = new T.CylinderGeometry(0.012, 0.009, 1.75, 6);
HAND_ROD.translate(0, -0.875, 0.02);

export interface Look {
  x: number;
  y: number;
  z: number;
  size: number;
  face: 1 | -1;
}

export type Gesture = 'tunjuk' | 'hormat' | 'geleng' | 'tertawa' | 'setuju' | 'tolak';

export class Puppet3D {
  readonly root = new T.Group();
  readonly masks: T.Mesh[] = [];
  private tilt = new T.Group();
  private arms: { up: T.Group; fore: T.Group; upTo: Spring; foreTo: Spring }[] = [];
  private pos = { x: new Spring(0, 0, 34, 10.5), y: new Spring(0, 0, 34, 10.5), z: new Spring(0, 0, 34, 10.5), s: new Spring(1, 1, 40, 11) };
  private lean = new Spring(0, 0, 50, 7);
  private flip = new Spring(1, 1, 46, 11);
  private seed = Math.random() * 100;
  private gesture?: { kind: Gesture; until: number; aim: number };
  private placed = false;
  voice = 0;
  private loud = 0;
  fallen = false;
  look: Look = { x: 0, y: 0, z: 1, size: 1, face: 1 };

  constructor(public puppet: number, fine: boolean) {
    const s = skin(puppet, fine);
    const add = (geo: T.BufferGeometry, parent: T.Object3D, z: number) => {
      const m = new T.Mesh(geo, s.lit);
      m.customDepthMaterial = s.depth;
      m.castShadow = m.receiveShadow = true;
      m.position.z = z;
      const q = new T.Mesh(geo, s.mask);
      q.layers.set(1);
      m.add(q);
      this.masks.push(q);
      parent.add(m);
      return m;
    };
    const rod = (geo: T.BufferGeometry, parent: T.Object3D) => {
      const m = new T.Mesh(geo, horn);
      m.castShadow = true;
      const q = new T.Mesh(geo, hornMask);
      q.layers.set(1);
      m.add(q);
      parent.add(m);
      return m;
    };
    this.root.add(this.tilt);
    const arm = (x: number, y: number, z: number, held: boolean) => {
      const up = new T.Group();
      const fore = new T.Group();
      up.position.set((x - 440) * U, (1500 - y) * U, z);
      fore.position.set(0, -250 * U, held ? 0.02 : -0.02);
      add(GEO.upper, up, 0);
      add(held ? GEO.held : GEO.fore, fore, 0);
      up.add(fore);
      this.tilt.add(up);
      const stick = rod(HAND_ROD, fore);
      stick.position.set(0, -250 * U, 0);
      this.arms.push({ up, fore, upTo: new Spring(0, 0, 44, 7.5), foreTo: new Spring(0, 0, 52, 7) });
      return stick;
    };
    this.sticks = [arm(292, 588, -0.05, false), arm(596, 588, 0.05, true)];
    add(GEO.body, this.tilt, 0);
    rod(ROD, this.tilt);
  }
  private sticks: T.Mesh[];

  place(l: Look) {
    this.look = l;
    this.pos.x.to = l.x;
    this.pos.y.to = l.y;
    this.pos.z.to = l.z;
    this.pos.s.to = l.size;
    this.flip.to = l.face;
    if (!this.placed) {
      this.placed = true;
      this.pos.x.snap(l.x);
      this.pos.z.snap(l.z);
      this.pos.s.snap(l.size);
      this.flip.snap(l.face);
      this.pos.y.snap(l.y - 3.6); // rises from behind the trunk
      this.pos.y.to = l.y;
    }
  }

  act(kind: Gesture, now: number, towards?: T.Vector3) {
    let aim = -1.5;
    if (towards) {
      const dx = (towards.x - this.pos.x.x) * this.look.face;
      if (dx < 0) this.flip.to = -this.look.face; // turn around to point at somebody behind
      aim = Math.atan2(Math.abs(dx), -(towards.y + 1.8 - (this.pos.y.x + 1.9))) * -1;
    }
    this.gesture = { kind, until: now + (kind === 'tunjuk' ? 2.6 : 1.8), aim };
  }

  update(dt: number, t: number) {
    const n = (f: number, o = 0) => Math.sin(t * f + this.seed + o) * 0.6 + Math.sin(t * f * 2.17 + this.seed * 1.7 + o) * 0.4;
    this.loud += (this.voice - this.loud) * Math.min(1, dt * 14);
    const v = this.loud;
    let [bu, bf, fu, ff] = [0.16 + n(0.7) * 0.05, -0.22 + n(0.9, 2) * 0.07, -0.2 + n(0.6, 1) * 0.06, -0.95 + n(0.8, 3) * 0.09];
    let lean = n(0.5, 4) * 0.018;
    let hop = 0;
    if (v > 0.02) { // the hand dances with the voice
      const beat = Math.sin(t * 9.5 + this.seed);
      fu -= v * (0.55 + 0.25 * beat);
      ff += v * 0.55 * Math.sin(t * 7.1 + this.seed);
      bu += v * 0.2 * beat;
      lean += v * 0.05 * Math.sin(t * 5.3);
      hop = v * 0.07 * Math.abs(beat);
    }
    const g = this.gesture;
    if (g) {
      if (t > g.until) {
        this.gesture = undefined;
        this.flip.to = this.look.face;
      } else {
        const w = Math.sin(t * 11);
        if (g.kind === 'tunjuk') [fu, ff, lean] = [g.aim + w * 0.02, 0.02, 0.05];
        else if (g.kind === 'hormat') [fu, ff, bu, bf, lean] = [-0.75, -2.1, -0.5, -2, 0.16];
        else if (g.kind === 'geleng') [ff, lean] = [-1.5 + w * 0.5, w * 0.06];
        else if (g.kind === 'tertawa') [lean, hop, bu] = [-0.06 + w * 0.035, Math.abs(w) * 0.09, 0.4 + w * 0.2];
        else if (g.kind === 'setuju') [fu, ff] = [-2.5, -0.35 + w * 0.08];
        else [fu, ff, lean] = [-0.9 + w * 0.12, -0.5 + w * 0.5, -0.07];
      }
    }
    if (this.fallen) [bu, bf, fu, ff, lean, hop] = [0.3, 0.1, 0.35, 0.2, -1.36, 0];
    const [back, front] = this.arms;
    back.upTo.to = bu;
    back.foreTo.to = bf;
    front.upTo.to = fu;
    front.foreTo.to = ff;
    // the arms lag behind when the figure is carried across the stage
    const drag = this.pos.x.v * 0.05 * this.look.face;
    for (const a of this.arms) {
      a.up.rotation.z = -(a.upTo.step(dt) + drag);
      a.fore.rotation.z = -(a.foreTo.step(dt) + drag * 0.7);
    }
    this.lean.to = lean - this.pos.x.v * 0.035 * this.look.face;
    this.tilt.rotation.z = this.lean.step(dt) * -1;
    const s = this.pos.s.step(dt);
    const f = this.flip.step(dt);
    this.root.scale.set(s * (Math.abs(f) < 0.06 ? 0.06 * Math.sign(f || 1) : f), s, s);
    this.root.position.set(this.pos.x.step(dt), this.pos.y.step(dt) + hop, this.pos.z.step(dt));
    this.root.updateMatrixWorld();
    // the thin sticks always hang down from the hands
    this.sticks.forEach((stick, i) => {
      const a = this.arms[i];
      stick.rotation.z = -(a.up.rotation.z + a.fore.rotation.z + this.tilt.rotation.z) + 0.05;
    });
  }

  /** World position of the head, for labels. */
  head(out: T.Vector3): T.Vector3 {
    return out.set(this.root.position.x, this.root.position.y + 3.1 * this.pos.s.x, this.root.position.z);
  }
}
