// Neon Echo's hint over another scene (Scene.hint, hints.ts): its street. Three of its small neon signs hang at the upper left,
// dead at first; one after another, each on a beat of its own track, they buzz, flicker and catch. At the lower right one of
// its cruisers stands in the wet, chrome and a fin, a long tube of neon over the pavement behind it, and its paint takes up
// every light that comes on. A little rain falls through the light. As it leaves the tubes flicker and go out, one by one.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, Inset, landing, PARTS, quads } from './hint-parts';

/** The eye over the road, in the scene's units, and how much of the world a unit before it is as high as the picture. */
const EYE = 3.7, LENS = 0.8;
/** The cruiser's middle: how far to the right (at 16:9) and ahead, and how it is turned. Its part of the screen. */
const CAR_X = 0.505, CAR_Z = -13.8, YAW = 0.10, PART_W = 0.66, PART_H = 0.42;
/** The long tube: how far to the side, how high, and from where to where it runs. */
const TUBE_X = 7.6, TUBE_Y = 2.55, TUBE_NEAR = 8.4, TUBE_FAR = 17.5;
/** The tubes that catch: the three signs, then the long one. How many beats one takes to catch, and how many streaks of rain. */
const SIGNS = 3, TUBES = SIGNS + 1, CATCH = 2.5, RAIN = 30;
/** Each sign: its place from the upper left corner, half its size. */
const AT = [[0.125, -0.120, 0.064], [0.285, -0.145, 0.042], [0.395, -0.165, 0.028]];
/** In which turn they catch: the nearest sign, the long tube, the others. */
const TURN = [0, 2, 3, 1];

const LIGHTS = PARTS + /* glsl */ `
uniform float uTubes[${TUBES}];   // how brightly each burns: the three signs, the long tube
vec3 gas(int i) { return i == 0 ? mix(hue(uHintB), vec3(0.36), 0.08) : i == 1 ? mix(hue(uHintC), hue(uHintB), 0.35) * 1.15 : i == 2 ? mix(hue(uHintA), hue(uHintB), 0.25) : mix(hue(uHintA), hue(uHintC), 0.40); }
/** The reddest colour the show has: for tail lights. */
vec3 reddest() {
  const vec3 R = vec3(1.0, -0.5, -0.5); vec3 r = vec3(dot(uHintA, R), dot(uHintB, R), dot(uHintC, R));
  return mix(r.x >= r.y && r.x >= r.z ? hue(uHintA) : r.y >= r.z ? hue(uHintB) : hue(uHintC), vec3(0.75, 0.05, 0.04), 0.55);
}
`;

const SIGN_VS = /* glsl */ `
uniform vec4 uSign[${SIGNS}];   // its middle, half its size, whether it is there
varying vec2 vP; flat varying int vI;
void main() {
  vI = gl_InstanceID; vec4 s = uSign[vI]; vP = position.xy * vec2(2.5, 2.2);
  vec2 at = s.xy + vP * s.z * vec2(1.0, 1.0 - 0.055 * vP.x);                  // (it hangs aslant to us: its left side is the nearer one)
  gl_Position = s.w > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SIGN_FS = LIGHTS + /* glsl */ `
uniform vec4 uSign[${SIGNS}];
varying vec2 vP; flat varying int vI;
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
/** A tube, d from its middle: glass that is dark, and burns white in a coloured halo. */
vec4 tube(float d, float px, vec3 c, float on, vec3 room) {
  float glass = smoothstep(0.050 + px, 0.050 - px, d), core = smoothstep(0.030 + px, 0.012, d);
  vec3 col = glass * (room * 0.16 + 0.012 + room * 0.25 * smoothstep(0.02 + px, 0.0, abs(d - 0.026))) * (1.0 - on);
  col += on * (mix(c, vec3(0.36), 0.62) * core * 2.9 + c * (glass * 1.5 + exp(-d * 9.0) * 0.42 + exp(-d * 3.2) * 0.05));
  return vec4(col, glass);
}
void main() {
  vec4 s = uSign[vI]; vec2 p = vP; float px = 1.3 / (uHintRes.y * s.z), on = uTubes[vI], kick = 1.0 + 0.18 * uHintBeat;
  vec3 room = min(behind(vec2(0.5), 7.0), 1.5), c = gas(vI);
  vec2 b = abs(p) - vec2(1.0, 0.76) + 0.10; float box = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.10, mark;
  if (vI == 0) mark = min(seg(p, vec2(-0.46, -0.40), vec2(0.46, -0.40)), min(seg(p, vec2(-0.46, -0.40), vec2(0.0, 0.42)), seg(p, vec2(0.46, -0.40), vec2(0.0, 0.42))));
  else if (vI == 1) { float x = clamp(p.x, -0.62, 0.62), k = abs(fract(x / 0.62 + 0.25) - 0.5) * 4.0 - 1.0; mark = length(vec2(p.x - x, (p.y - 0.30 * k) * 0.46)); }
  else { mark = 9.0; for (int i = 0; i < 3; i++) { float x = -0.42 + 0.40 * float(i); mark = min(mark, min(seg(p, vec2(x, 0.38), vec2(x + 0.26, 0.0)), seg(p, vec2(x, -0.38), vec2(x + 0.26, 0.0)))); } }
  // the box: a dark board, a rim of metal, its arm to the wall
  float in_ = smoothstep(px, -px, box - 0.09), rim = smoothstep(0.035 + px, 0.035 - px, abs(box - 0.075)), arm = smoothstep(0.03 + px, 0.03 - px, abs(p.y - 0.45)) * step(p.x, -1.0) * smoothstep(-2.4, -1.9, p.x);
  vec3 col = (room * 0.035 + 0.004 + c * on * 0.05) * in_; float al = 0.90 * in_;
  col = mix(col, room * 0.16 + 0.015 + c * on * 0.30, max(rim, arm)); al = max(al, max(rim, arm));
  vec4 a = tube(mark, px, c, on * kick, room), f = tube(abs(box + 0.09), px, mix(c, gas((vI + 1) % 3), 0.75), smoothstep(0.35, 0.8, on) * kick * 0.8, room);
  float window = smoothstep(2.5, 1.5, abs(p.x)) * smoothstep(2.2, 1.35, abs(p.y));
  col = col * (1.0 - 0.8 * max(a.a, f.a)) + (a.rgb + f.rgb) * window;
  gl_FragColor = vec4(col, max(al, max(a.a, f.a) * 0.9)) * smoothstep(0.0, 0.10, uHint);
}`;

/** The long tube over the pavement, seen along the street. */
const LONG_VS = /* glsl */ `
varying vec2 vP;
uniform vec3 uFrom, uTo;   // its near end and its far one: where, and how thick a unit is there, in heights of the picture
uniform float uSide;       // how far the whole of it still is beyond the edge
void main() {
  vec2 lo = min(uFrom.xy, uTo.xy) - 0.10, hi = max(uFrom.xy, uTo.xy) + 0.10; vP = mix(lo, hi, position.xy * 0.5 + 0.5);
  gl_Position = uHint > 0.0 ? vec4((vP.x + uSide) * 2.0 * uHintRes.y / uHintRes.x, vP.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LONG_FS = LIGHTS + /* glsl */ `
varying vec2 vP;
uniform vec3 uFrom, uTo;
void main() {
  vec2 pa = vP - uFrom.xy, ba = uTo.xy - uFrom.xy; float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0), unit_ = mix(uFrom.z, uTo.z, t), px = 1.3 / uHintRes.y;
  float d = length(pa - ba * t), r = max(0.062 * unit_, px), on = uTubes[${SIGNS}] * (1.0 + 0.18 * uHintBeat); vec3 c = gas(${SIGNS}), room = min(behind(vec2(0.5), 7.0), 1.5);
  float glass = smoothstep(r + px, r - px, d), core = smoothstep(0.6 * r + px, 0.2 * r, d), board = smoothstep(px, -px, abs(d) - 2.2 * r) * 0.75;
  // its holders, a unit and a half apart
  float hold_ = smoothstep(0.42, 0.46, abs(fract(t * 6.0) - 0.5)) * smoothstep(px, -px, d - 1.5 * r);
  vec3 col = (room * 0.05 + 0.006 + c * on * 0.16) * board * (1.0 - glass) + glass * (room * 0.18 + 0.012) * (1.0 - min(on, 1.0));
  col += on * (mix(c, vec3(0.36), 0.62) * core * 2.7 + c * (glass * 1.4 + exp(-d / r * 0.60) * 0.38 + exp(-d * 30.0) * 0.045)) * (1.0 - 0.75 * hold_);
  vec2 e = min(vP - (min(uFrom.xy, uTo.xy) - 0.10), (max(uFrom.xy, uTo.xy) + 0.10) - vP); float window = smoothstep(0.0, 0.07, min(e.x, e.y));
  gl_FragColor = vec4(col * window, max(glass, board)) * smoothstep(0.0, 0.10, uHint);
}`;

const STREET = LIGHTS + /* glsl */ `
uniform vec4 uCar;    // where its middle stands from the eye, its yaw
/** What is seen from w along r, spread by b: the picture before us, the signs across the road, the long tube beside it, the wet road below. */
vec3 sees(vec3 w, vec3 r, float b) {
  vec2 at = vec2(w.x, w.y - ${EYE.toFixed(1)}) / max(-w.z, 1.0) / ${LENS.toFixed(2)} * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5;
  vec3 see = behind(mix(at, vec2(0.5), 0.45) + r.xy * vec2(0.34, 0.40) * (1.0 - 0.35 * r.z), 2.5 + 10.0 * b); see = see / (1.0 + 0.45 * see);
  vec3 room = min(behind(vec2(0.5), 7.0), 1.2), o = see * mix(0.15, 1.0, smoothstep(-0.05, 0.12, r.y)) * 0.8 + (room * 0.45 + 0.04) * exp(-sq((r.y - 0.34) / (0.09 + b)));
  // the long tube on this side, and its sisters over the shops of the other
  float side = r.x < 0.0 ? -1.0 : 1.0, t = (side * ${TUBE_X.toFixed(1)} - w.x) / (side * max(abs(r.x), 0.02)), s = 0.07 + b * t; vec3 q = w + r * t;
  float line = exp(-sq((abs(q.y) - ${TUBE_Y.toFixed(2)}) / s)) * 0.12 / (0.05 + 0.6 * s) * exp(-t * 0.02);
  o += (side > 0.0 ? gas(${SIGNS}) * uTubes[${SIGNS}] * 2.4 : gas(1) * (uTubes[0] + uTubes[1]) * 0.8) * line;
  // the signs across the road
  for (int i = 0; i < ${SIGNS}; i++) {
    vec3 l = unit(vec3(-5.6 + 1.1 * float(i), 6.4, -9.0 - 6.0 * float(i)) - w); float k = 1.0 - dot(r, l), wide = 0.004 + 0.8 * b * b;
    o += gas(i) * uTubes[i] * exp(-k / wide) * 0.012 / (0.004 + 0.5 * wide) * 1.6;
  }
  return o;
}
vec3 place(vec3 p) { float c = cos(uCar.w), s = sin(uCar.w); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
`;
// (centroid: at an edge a value is not guessed beyond the polygon, where one small and end-on goes wild)
const CAR_VS = STREET + /* glsl */ `
attribute vec4 aPart;     // what it is made of there (32 times 0 paint, 1 chrome, 2 rubber, 3 headlight, 4 tail light, 5 seats, 6 glass), how open to the light, white
centroid varying vec3 vN, vW, vPart;
void main() { vPart = vec3(aPart.x / 32.0, aPart.y / 255.0, aPart.z / 255.0); vN = place(normal); vW = place(position) + uCar.xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const CAR_FS = STREET + /* glsl */ `
uniform float uBrake;
centroid varying vec3 vN, vW, vPart;
void main() {
  vec3 V = unit(vW - vec3(0.0, ${EYE.toFixed(1)}, 0.0)), N = unit(vN); if (dot(N, V) > 0.0) N = unit(N - V * dot(N, V) * 1.02);
  float kind = floor(vPart.x + 0.5), ao = clamp(vPart.y, 0.0, 1.0), rim = pow(clamp(1.0 + dot(N, V), 0.0, 1.0), 5.0);
  vec3 R = reflect(V, N), room = min(behind(vec2(0.5), 7.0), 1.5);
  // the light that falls on it: the picture's, the signs', the long tube's
  vec3 fall = room * (0.20 + 0.25 * max(N.y, 0.0)) + 0.030 + gas(${SIGNS}) * uTubes[${SIGNS}] * sq(clamp(N.x * 0.6 + 0.4, 0.0, 1.0)) * (0.35 + 0.35 * max(N.y, 0.0));
  for (int i = 0; i < ${SIGNS}; i++) fall += gas(i) * uTubes[i] * sq(clamp(-N.x * 0.5 + 0.35 * N.y + 0.25, 0.0, 1.0)) * 0.28;
  vec3 seen = sees(vW, R, kind < 0.5 || kind > 5.5 ? 0.010 : kind < 1.5 ? 0.02 : 0.2) * (0.25 + 0.75 * ao), col, paint = mix(vec3(0.015), hue(uHintB) * 0.38, 0.45);
  if (kind < 0.5) col = fall * paint * ao * ao * 1.6 + seen * mix(0.30, 1.0, rim) * mix(vec3(1.0), paint * 2.2 + 0.3, 0.35);
  else if (kind < 1.5) col = seen * 1.0 + fall * 0.22;                                       // chrome
  else if (kind < 2.5) col = fall * mix(0.05, 0.75, vPart.z) * (0.3 + 0.7 * ao) + seen * 0.03;
  else if (kind < 3.5) col = seen * 0.6 + fall * 0.7;
  else if (kind < 4.5) col = seen * 0.12 + reddest() * (1.5 + 2.6 * uBrake) * (0.6 + 0.4 * max(-dot(N, V), 0.0));
  else if (kind < 5.5) col = fall * 0.10 * ao;
  else col = seen * mix(0.10, 0.55, rim) + 0.002;                                              // its panes: what they mirror
  gl_FragColor = vec4(min(col, 10.0), 1.0);
}`;
/** The piece of wet road it stands on. */
const WET_VS = STREET + /* glsl */ `
varying vec3 vW;
void main() { vW = vec3(uCar.x + position.x * 6.5, 0.0, uCar.z + 1.5 + position.y * 7.5); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const WET_FS = STREET + /* glsl */ `
uniform float uBrake;
varying vec3 vW;
void main() {
  vec3 p = vW - uCar.xyz; float c = cos(uCar.w), s = sin(uCar.w); p.xz = vec2(c * p.x - s * p.z, c * p.z + s * p.x);   // on the car's own axes
  vec2 e = max(abs(p.xz) - vec2(1.05, 3.1), 0.0); float under = exp(-1.9 * dot(e, e));
  // small waves of rain on it: the lights in it are torn
  vec2 g = vW.xz * vec2(1.6, 3.2); float n1 = vnoise(g + uHintT * 0.7), n2 = vnoise(g * 2.3 - uHintT * 0.9);
  vec3 V = unit(vW - vec3(0.0, ${EYE.toFixed(1)}, 0.0)), N = unit(vec3((n1 - 0.5) * 0.10, 1.0, (n2 - 0.5) * 0.22)), R = reflect(V, N); float fr = 0.10 + 0.9 * pow(clamp(1.0 + dot(N, V), 0.0, 1.0), 4.0);
  vec3 col = sees(vW, R, 0.035) * fr * (1.0 - 0.85 * under);
  // its tail lamps in the wet: two smears toward us
  float back_ = max(p.z - 3.4, 0.0), at = abs(abs(p.x) - 1.02); col += reddest() * exp(-sq(at / (0.22 + 0.10 * back_))) * exp(-back_ * 0.55) * smoothstep(3.0, 3.8, p.z) * (0.45 + 0.8 * n2) * (0.7 + 1.1 * uBrake);
  // it ends softly, well inside its part of the screen
  float left = vW.x / max(-vW.z, 1.0) / ${LENS.toFixed(2)} - (0.5 * uHintRes.x / uHintRes.y - ${PART_W.toFixed(2)});
  float fade = smoothstep(1.0, 0.35, length((vW.xz - uCar.xz - vec2(0.0, 1.5)) / vec2(5.4, 7.0))) * smoothstep(0.01, 0.16, left);
  gl_FragColor = vec4(min(col, 3.0) * fade, clamp(0.25 + 0.65 * under, 0.0, 1.0) * fade);
}`;

/** Rain: thin streaks that fall aslant, seen where they pass before a light. */
const RAIN_VS = /* glsl */ `
varying vec2 vP; varying float vL; flat varying int vI;
void main() {
  float i = float(gl_InstanceID), wide = 0.5 * uHintRes.x / uHintRes.y; vI = gl_InstanceID; vP = position.xy;
  vec4 h = vec4(hash11(i * 1.31 + 1.0), hash11(i * 2.17 + 5.0), hash11(i * 0.73 + 11.0), hash11(i * 3.7 + 17.0));
  float lap = fract(uHintT * (0.75 + 0.5 * h.z) + h.w), side = mod(i, 2.0) < 1.0 ? -1.0 : 1.0;
  vec2 way = unit(vec2(-0.10, -1.0)), at = vec2(side * (wide - 0.50 * h.x * h.x - 0.01) - 0.10 * lap, 0.58 - 1.16 * lap) + way * position.y * (0.022 + 0.020 * h.y) + vec2(1.0, -0.10) * position.x * 1.6 / uHintRes.y;
  vL = smoothstep(h.y, h.y + 0.2, uHint * 1.2) * (0.4 + 0.6 * h.z);
  gl_Position = vL > 0.0 ? vec4(at.x / wide, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const RAIN_FS = LIGHTS + /* glsl */ `
varying vec2 vP; varying float vL; flat varying int vI;
void main() {
  float a = smoothstep(1.0, 0.2, abs(vP.x)) * smoothstep(-1.0, 0.9, -vP.y) * smoothstep(1.0, 0.9, abs(vP.y)); int k = vI % 2 == 0 ? vI % 3 : ${SIGNS};
  vec3 c = gas(k) * (0.12 + 0.75 * min(uTubes[k], 1.0)) + min(behind(gl_FragCoord.xy / uHintRes, 5.0), 1.0) * 0.25;
  gl_FragColor = vec4(c * a * vL, 0.0);
}`;

function hash(x: number): number { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

export class NeonEchoHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uTubes = { value: new Array<number>(TUBES).fill(0) };
  private uSign = { value: Array.from({ length: SIGNS }, function () { return new THREE.Vector4(); }) };
  private uFrom = { value: new THREE.Vector3() }; private uTo = { value: new THREE.Vector3() }; private uSide = { value: 0 };
  private uCar = { value: new THREE.Vector4() };
  private uBrake = { value: 0 };
  private inset = new Inset(1200, 760);
  private caught = new Array<number>(TUBES).fill(0);   // how far each tube has caught: 0 dead, 1 burns
  private many = 0;                                    // how many of them are to burn: it changes on a beat
  private fresh = true;
  private size: THREE.Vector2;

  /** The scene's cruiser and its panes: they are there once the scene is loaded. */
  constructor(car: THREE.BufferGeometry, panes: THREE.BufferGeometry) {
    const own = { uTubes: this.uTubes, uCar: this.uCar, uBrake: this.uBrake };
    const add = (n: number, vs: string, fs: string, u: Record<string, THREE.IUniform>): THREE.Mesh => {
      const m = new THREE.Mesh(quads(n), hintMaterial(vs, fs, Object.assign({ uTubes: this.uTubes }, u)));
      m.frustumCulled = false; m.renderOrder = this.scene.children.length;
      this.scene.add(m);
      return m;
    };
    const first = add(1, LONG_VS, LONG_FS, { uFrom: this.uFrom, uTo: this.uTo, uSide: this.uSide });
    this.inset.lay.renderOrder = 1; this.scene.add(this.inset.lay);
    add(SIGNS, SIGN_VS, SIGN_FS, { uSign: this.uSign });
    add(RAIN, RAIN_VS, RAIN_FS, {});
    const wet = this.inset.add(new THREE.PlaneGeometry(2, 2), WET_VS, WET_FS, own), m = wet.material as THREE.ShaderMaterial;
    m.blending = THREE.CustomBlending; m.depthTest = m.depthWrite = false; m.side = THREE.DoubleSide; wet.renderOrder = -1;
    for (const g of [car, panes]) (this.inset.add(g, CAR_VS, CAR_FS, own).material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    this.inset.eye.position.y = EYE;
    this.size = (first.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.enter();
  }

  enter(): void { this.caught.fill(0); this.many = 0; this.fresh = true; this.uTubes.value.fill(0); this.uBrake.value = 0; }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), step = h.dt * o.bpm / 60 / CATCH;
    // the tubes: one more, or one less, on a beat
    const want = h.level <= 0.10 ? 0 : Math.min(TUBES, Math.ceil((h.level - 0.10) / 0.19));
    if (this.fresh) { this.many = want; for (let i = 0; i < TUBES; i++) this.caught[i] = TURN[i] < want ? 1 : 0; }
    else if (o.onBeat && want !== this.many && this.settled()) this.many += Math.sign(want - this.many);
    this.fresh = false;
    for (let i = 0; i < TUBES; i++) {
      this.caught[i] = clamp01(this.caught[i] + (TURN[i] < this.many ? step : -step));
      this.uTubes.value[i] = this.light(i, this.caught[i], h.t, o);
    }
    const down = 1 - landing(h.level * 5);
    for (let i = 0; i < SIGNS; i++) this.uSign.value[i].set(-wide + AT[i][0], 0.5 + AT[i][1] + 0.30 * down, AT[i][2], h.level > 0 ? 1 : 0);

    // the cruiser rolls up to the kerb from beyond the right edge; it brakes on its track's kick
    const come = landing((h.level - 0.02) / 0.5), off = 1 - come, x = (wide - 0.889 + CAR_X) * -CAR_Z * LENS;
    this.uCar.value.set(x + 6.5 * off, 0, CAR_Z + 4.5 * off, YAW + 0.10 * off);
    this.uBrake.value = h.dt > 0 ? (o.onKick ? 1 : this.uBrake.value * Math.exp(-h.dt * 6)) : 0;
    const end = (v: THREE.Vector3, z: number): void => { v.set(TUBE_X / (z * LENS) + wide - 0.889, (TUBE_Y - EYE) / (z * LENS), 1 / (z * LENS)); };
    end(this.uFrom.value, TUBE_NEAR); end(this.uTo.value, TUBE_FAR); this.uSide.value = 0.6 * (1 - landing(h.level * 4));
    this.inset.draw(wide - PART_W, -0.5, PART_W, PART_H, LENS, come > 0 ? 1 : 0);
  }

  /** The one before has caught, or gone out: they do it one after another. */
  private settled(): boolean { return this.caught.every(function (x) { return x <= 0 || x >= 1; }); }

  /** A tube's light: dead, then it buzzes and flickers and catches (x, 0 to 1), then it burns; the second sign has a bad tube, that drops out for a moment every fourth bar. */
  private light(i: number, x: number, t: number, o: HintFrame['own']): number {
    if (x <= 0) return 0;
    const on = hash(i * 13 + Math.floor(t * 17)) < 0.12 + 0.85 * x * x ? 1 : 0;
    if (x < 1) return on * (0.35 + 0.65 * x) + (1 - on) * 0.06;
    const bad = i === 1 && ((o.bar % 4) + 4) % 4 === 3 && o.beatInBar === 2;
    return bad && hash(Math.floor(o.beatPhase * 9) + 3) < 0.55 ? 0.12 : 1;
  }
}
