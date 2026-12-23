import * as T from 'three';

// Wood, bronze, gold and leather all use this one shader, because every extra shader makes the first
// visit slower. A second texture holds the slope of the surface in red and green and metal in blue.

/** How bright the hall is that gold and bronze reflect; shared by all of them. */
export const hall = { value: 0.42 };

const pixel = (r: number, g: number, b: number) => {
  const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
const white = pixel(255, 255, 255);
const smooth = [pixel(128, 128, 0), pixel(128, 128, 255)];

/** Lamps of an imaginary hall, as soft spots of light around the stage. */
const HALL = /* glsl */ `
uniform float uHall, uGain;
vec3 lampSpot(vec3 r, vec3 at, vec3 color, float width, float blur){
  float w = width + blur; return color * exp(-(1. - dot(r, at)) / (w * w)) * (width * width) / (w * w); }
vec3 hallLight(vec3 r, float rough){
  float b = rough * rough * 1.1;
  return vec3(.0035, .002, .0022)
    + lampSpot(r, normalize(vec3(0., 6., 5.)), vec3(26., 11.3, 3.5), .10, b)
    + lampSpot(r, normalize(vec3(0., 1., -7.)), vec3(3.4, 1.05, .27), .4, b)
    + lampSpot(r, normalize(vec3(-8., 3., 3.)), vec3(9., 2.3, .38), .14, b)
    + lampSpot(r, normalize(vec3(8., 3., 3.)), vec3(9., 2.3, .38), .14, b)
    + lampSpot(r, normalize(vec3(0., 9., 9.)), vec3(.19, .37, .94), .34, b);
}
`;

function shared(this: T.MeshStandardMaterial, sh: T.WebGLProgramParametersWithUniforms) {
  sh.uniforms.uHall = hall;
  sh.uniforms.uGain = { value: this.userData.gain };
  sh.fragmentShader = HALL + sh.fragmentShader
    .replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replace(
      'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
      'vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 ); mapN.z = sqrt( max( 0.05, 1.0 - dot( mapN.xy, mapN.xy ) ) );'))
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix( 1.0, 0.485, texture2D( metalnessMap, vMetalnessMapUv ).b );')
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      vec3 seen = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
      radiance += hallLight( normalize( mix( seen, inverseTransformDirection( geometryNormal, viewMatrix ), material.roughness * material.roughness ) ), material.roughness ) * uHall * uGain;
      irradiance += hallLight( inverseTransformDirection( geometryNormal, viewMatrix ), 1.0 ) * 3.14159 * uHall * uGain;`);
}

export interface Surface {
  map?: T.Texture;
  /** slope and metal; plain stuff leaves it out and says how metallic it is */
  normal?: T.Texture;
  metal?: number;
  color?: string;
  glow?: string;
  relief?: number;
  /** of the part that is not metal; metal is about half as rough */
  roughness: number;
  /** how strongly it reflects the hall */
  gain: number;
}

export function surface({ map = white, normal, metal = 0, color = '#ffffff', glow = '#000000', relief = 1, roughness, gain }: Surface): T.MeshStandardMaterial {
  const slope = normal ?? smooth[metal ? 1 : 0];
  const m = new T.MeshStandardMaterial({
    map, normalMap: slope, metalnessMap: slope, metalness: 1, roughness, color, emissive: glow, normalScale: new T.Vector2(relief, relief),
    alphaTest: 0.5, alphaToCoverage: true, side: T.DoubleSide,
  });
  m.userData.gain = gain;
  m.onBeforeCompile = shared.bind(m);
  m.customProgramCacheKey = () => 'panggung';
  return m;
}
/** One colour, no texture. */
export const flat = (color: string, metal: number, roughness: number, gain = 1, glow?: string) =>
  surface({ color, metal, roughness: metal ? roughness / 0.485 : roughness, gain, glow });

/** Shadow of solid things, with the same shader as the shadow of cut leather. */
export const cutDepth = (map: T.Texture) => new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.5, side: T.DoubleSide });
export const DEPTH = cutDepth(white);
