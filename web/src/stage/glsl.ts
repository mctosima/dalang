export const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }
`;

/** The cloth. Both faces are computed from the light that reaches it: reflected on the lamp side,
 *  transmitted on the audience side. The shadow is an area-light shadow: the further a puppet is
 *  from the cloth, the wider its soft edge. */
export const clothVertex = /* glsl */ `
varying vec3 vWorld; varying vec2 vUv;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

export const clothFragment = /* glsl */ `
uniform sampler2D uMask; uniform mat4 uLampMatrix; uniform vec3 uLamp; uniform vec3 uFlame; uniform vec3 uDawn;
uniform float uPower, uSoot, uTime, uSize, uTaps, uTexel, uWind;
varying vec3 vWorld; varying vec2 vUv;
${NOISE}
vec2 disc(int i, float n, float turn){ float r = sqrt((float(i) + .5) / n); float a = float(i) * 2.39996 + turn; return r * vec2(cos(a), sin(a)); }
float shade(vec3 p, float turn){
  vec4 c = uLampMatrix * vec4(p, 1.); vec2 uv = c.xy / c.w * .5 + .5;
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return 1.;
  float found = 0., height = 0.;
  for (int i = 0; i < 12; i++) { vec2 s = texture2D(uMask, uv + disc(i, 12., turn) * uSize * .6).rg; found += s.r; height += s.g; }
  if (found < .01) return 1.;
  height = height / found;
  float gap = height / max(.4, uLamp.z - height);
  float radius = max(uTexel, uSize * gap);
  float lit = 0.; int n = int(uTaps);
  for (int i = 0; i < 40; i++) { if (i >= n) break; lit += 1. - texture2D(uMask, uv + disc(i, uTaps, turn) * radius).r; }
  return mix(.045, 1., lit / uTaps);
}
void main(){
  vec3 p = vWorld;
  float turn = hash(gl_FragCoord.xy) * 6.283;
  vec3 toLamp = uLamp - p; float d2 = dot(toLamp, toLamp);
  float cosine = max(0., toLamp.z) / sqrt(d2);
  float light = uPower * cosine / d2 * shade(p, turn);
  // weave: two thread directions, irregular, plus the slow folds of hanging cloth
  vec2 t = vUv * vec2(1150., 500.);
  float fade = clamp(1.6 - fwidth(t.x) * 1.1, 0., 1.);
  float weave = 1. + fade * .13 * (sin(t.x * 3.14159) * sin(t.y * 3.14159) + .6 * (noise(t * vec2(.06, 1.)) + noise(t * vec2(1., .06)) - 1.));
  float fold = 1. + .05 * sin(p.x * 1.7 + sin(p.y * .8 + uTime * .22 * uWind)) + .05 * (fbm(vec2(p.x * .55, p.y * .16)) - .5);
  vec3 cloth = vec3(.93, .86, .74) * (.94 + .12 * fbm(p.xy * 1.6));
  vec3 col = cloth * uFlame * light * weave * fold;
  // dawn seeps in behind the cloth from below, soot creeps in from the edges
  float low = exp(-max(0., p.y) * .42);
  col += cloth * uDawn * (low * .9 + .16) * (gl_FrontFacing ? .55 : 1.);
  vec2 e = abs(vUv - .5) * 2.;
  float edge = max(pow(e.x, 2.2), pow(e.y, 2.6));
  float grime = smoothstep(1.25 - uSoot * .95, 1.5 - uSoot * .55, edge + fbm(p.xy * vec2(.9, .7) + 3.) * .75);
  col *= 1. - grime * .93 * smoothstep(0., .15, uSoot);
  if (!gl_FrontFacing) { col = pow(col, vec3(1.05, 1.16, 1.3)); }
  gl_FragColor = vec4(col, 1.);
}`;

export const maskVertex = /* glsl */ `
varying vec2 vUv; varying float vHeight;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vHeight = w.z; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const maskFragment = /* glsl */ `
uniform sampler2D map; uniform float uSolid; varying vec2 vUv; varying float vHeight;
void main(){ if (uSolid < .5 && texture2D(map, vUv).a < .5) discard; gl_FragColor = vec4(1., vHeight, 0., 1.); }`;

export const flameFragment = /* glsl */ `
uniform float uTime, uPower; uniform vec3 uFlame; varying vec2 vUv;
${NOISE}
void main(){
  vec2 p = vUv * 2. - 1.; p.y = p.y * .5 + .5;
  float up = p.y;
  p.x += (noise(vec2(up * 2.4 - uTime * 2.1, uTime * .5)) - .5) * .5 * up;
  p.x += (noise(vec2(up * 6. - uTime * 4.6, 7.)) - .5) * .2 * up * up;
  float wide = .3 * pow(max(0., up + .02), .42) * pow(max(0., 1. - up * (1.16 - .22 * uPower)), .8);
  float body = smoothstep(wide, wide * .25, abs(p.x)) * smoothstep(0., .05, up);
  float core = smoothstep(wide * .55, 0., abs(p.x)) * smoothstep(.75, .1, up);
  float blue = smoothstep(.17, .02, up) * body;
  vec3 col = uFlame * body * 5. + vec3(1., .78, .42) * core * 11. + vec3(.12, .25, 1.) * blue * 1.6;
  gl_FragColor = vec4(col * (.4 + .6 * uPower), body);
}`;

export const floorFragment = /* glsl */ `
uniform sampler2D uMirror; uniform vec2 uView; uniform float uTime; varying vec3 vWorld; varying vec2 vUv;
${NOISE}
void main(){
  vec2 plank = vec2(vWorld.x * 1.1, vWorld.z * .16);
  float row = floor(plank.x); float seam = smoothstep(.0, .02, fract(plank.x)) * smoothstep(1., .98, fract(plank.x));
  float grain = fbm(vec2(vWorld.x * 9. + row * 7., vWorld.z * .7 + row * 31.));
  vec3 wood = mix(vec3(.05, .022, .011), vec3(.13, .06, .026), grain) * (.75 + .5 * hash(vec2(row, 3.))) * (.35 + .65 * seam);
  vec3 toEye = normalize(cameraPosition - vWorld);
  float fresnel = .06 + .72 * pow(1. - max(0., toEye.y), 3.2);
  vec2 uv = gl_FragCoord.xy / uView; uv.x += (grain - .5) * .012; 
  float far = clamp(abs(vWorld.z) * .16, 0., 1.);
  vec3 mirror = vec3(0.);
  for (int i = 0; i < 7; i++) { float o = (float(i) - 3.) / 3.; mirror += textureLod(uMirror, uv + vec2(0., o * .02 * (.4 + far)), 1.2 + far * 2.6).rgb * (1. - abs(o) * .5); }
  mirror /= 5.;
  gl_FragColor = vec4(wood * .35 + mirror * fresnel * (.55 + .45 * seam) * (.7 + .5 * grain), 1.);
}`;

export const finishFragment = /* glsl */ `
uniform sampler2D tDiffuse, uGlare; uniform float uTime, uVeil, uVignette; uniform vec2 uView; varying vec2 vUv;
${NOISE}
vec3 filmic(vec3 x){ x *= .82; return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  vec2 c = vUv - .5; float r = dot(c, c);
  vec3 col = vec3(texture2D(tDiffuse, vUv + c * r * .006).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - c * r * .006).b);
  col += texture2D(uGlare, vUv).rgb * .085;
  col *= 1. - uVignette * smoothstep(.12, .62, r * 1.5);
  col = filmic(col);
  col = pow(col, vec3(1. / 2.2));
  col += (hash(vUv * uView + fract(uTime) * 91.) - .5) * .035;
  col = mix(col, vec3(1., .88, .66), uVeil);
  gl_FragColor = vec4(col, 1.);
}`;

export const screenVertex = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/** Half the size, four soft samples; the first time only what is brighter than uCut. */
export const gatherFragment = /* glsl */ `
uniform sampler2D uFrom; uniform vec2 uPixel; uniform float uCut; varying vec2 vUv;
vec3 at(vec2 o){ vec3 c = min(texture2D(uFrom, vUv + o * uPixel).rgb, vec3(24.)); float l = max(c.r, max(c.g, c.b)); return c * max(0., l - uCut) / max(l, .0001); }
void main(){ gl_FragColor = vec4((at(vec2(-1.)) + at(vec2(1., -1.)) + at(vec2(-1., 1.)) + at(vec2(1.))) * .25, 1.); }`;

/** Added onto the next larger picture through a small tent. */
export const spreadFragment = /* glsl */ `
uniform sampler2D uFrom; uniform vec2 uPixel; varying vec2 vUv;
vec3 at(float x, float y){ return texture2D(uFrom, vUv + vec2(x, y) * uPixel).rgb; }
void main(){ gl_FragColor = vec4((at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.) + 2. * (at(0., -1.) + at(0., 1.) + at(-1., 0.) + at(1., 0.)) + 4. * at(0., 0.)) / 16. * .8, 1.); }`;
