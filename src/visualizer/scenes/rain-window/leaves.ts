// Leaves, wherever one is seen by itself: torn off by the storm and blown across the picture, slapped onto the wet glass,
// drifting down on a good day; and a line of birds over the lake. What a leaf looks like, near and far, is here too: the
// tree (tree.ts) and the whirl up in the storm (air.ts) are made of the same scanned ones.

import * as THREE from 'three';
import { mod } from '../kit';
import { groundAt, hash, Kit, lerp, mat, mesh, Now, OVER, Part, POST, TREE } from './contract';
import { GLASS } from './glass';

/** How many shapes of leaf the scan has, and how many vec4 each takes (shape.f in tree.bin.gz: 22 numbers of 24). */
export const SHAPES = 15;
const EACH = 6;
const known = new WeakMap<Kit, { [name: string]: THREE.IUniform }>();
/** The leaves' shapes, filled in once the file is there, and their pictures: the same for every part that asks. */
export function leafUniforms(kit: Kit): { [name: string]: THREE.IUniform } {
  const had = known.get(kit);
  if (had) return had;
  const all = Array.from({ length: SHAPES * EACH }, function () { return new THREE.Vector4(); });
  kit.stock.model('tree.bin.gz', function (p) {
    const f = p.numbers('shape.f');
    for (let k = 0; k < SHAPES; k++) for (let i = 0; i < 22; i++) all[k * EACH + (i >> 2)].setComponent(i & 3, f[k * 22 + i]);
  });
  const own = { uShape: { value: all }, uLeaf: { value: kit.stock.picture('leaf.webp', { colour: true }) }, uLeafN: { value: kit.stock.picture('leaf-n.webp') } };
  known.set(kit, own);
  return own;
}
/** One leaf's sheet: x -1..1 across it, y 0..1 from its stem to its tip; `over`: how far the sheet goes past the leaf. */
export function leafSheet(across: number, along: number, over = 0): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], ix: number[] = [];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) at.push((i / across * 2 - 1) * (1 + over), lerp(-over * 0.25, 1 + over * 0.25, j / along), 0);
  for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) { const a = j * (across + 1) + i, b = a + across + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(ix);
  return g;
}
/** Where a leaf's sheet lies (for a vertex). Goes after LIT. */
export const LEAF_AT = /* glsl */ `
uniform vec4 uShape[${SHAPES * EACH}];
vec2 leafEdge(int o, float y) {   // how far the leaf reaches to the left and to the right of its middle at y
  vec4 d = uShape[o + 3], e = uShape[o + 4]; vec2 f = uShape[o + 5].xy; float h = clamp(y, 0.0, 1.0) * 4.0;
  return h < 1.0 ? mix(d.xy, d.zw, h) : h < 2.0 ? mix(d.zw, e.xy, h - 1.0) : h < 3.0 ? mix(e.xy, e.zw, h - 2.0) : mix(e.zw, f, h - 3.0);
}
/** Shape k at q (x -1..1 across, y 0..1 along): its place (the leaf 1 long, its stem at 0), its normal, its place in the picture. */
void leafAt(int k, vec2 q, out vec3 p, out vec3 n, out vec2 t) {
  int o = k * ${EACH}; vec4 a = uShape[o], b = uShape[o + 1], c = uShape[o + 2]; vec2 e = leafEdge(o, q.y);
  float x = mix(e.x, e.y, q.x * 0.5 + 0.5) * 1.03, y = q.y;
  p = vec3(x, y, x * (b.w + c.y * x + c.z * y) + y * (c.x + c.w * y));
  n = normalize(vec3(-(b.w + 2.0 * c.y * x + c.z * y), -(c.x + c.z * x + 2.0 * c.w * y), 1.0));
  t = a.xy * x + a.zw * y + b.xy;
}
vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 spun(vec3 v, vec3 a, float by) { return v * cos(by) + cross(a, v) * sin(by) + a * dot(a, v) * (1.0 - cos(by)); }
`;
/** How a leaf takes the light (for a fragment). Goes after LIT. */
export const LEAF_LIT = /* glsl */ `
uniform sampler2D uLeaf;
vec4 leafPic(vec2 t) { return texture2D(uLeaf, vec2(t.x * ${(2048 / 1680).toFixed(5)}, t.y)); }
/** Its edge as sharp as the screen allows, however small it is drawn. */
float leafCut(float a) { return clamp((a - 0.5) / max(fwidth(a), 0.05) + 0.5, 0.0, 1.0); }
/**
 * n: its normal on the side we see; upper: 1 when that is its waxy upper side; vein: 1 on a vein; v: to the eye; ao: how
 * much of the sky it sees; sun: how much of the sun gets to it. What comes through a leaf is a clear yellow green, darker
 * where the veins are; what comes off it is dull green and, on the wax and on the wet, the sky's own light.
 */
vec3 leafLit(vec3 base, float vein, vec3 n, float upper, vec3 v, float ao, float sun, float wet) {
  vec3 s = sunWay(), S = uSunC * uSunAt.z * 2.6;
  float l = max(lum(base), 0.02), ns = dot(n, s), nv = clamp(dot(n, v), 0.02, 1.0);
  base = mix(base, uLand / max(lum(uLand), 0.02) * l, 0.22);
  vec3 off = mix(mix(base, vec3(l) * vec3(0.96, 1.06, 0.84), 0.4) * 1.2, base, upper) * mix(1.0, 0.70, wet);
  vec3 thru = base / l * vec3(0.90, 1.04, 0.45) * mix(0.135, 0.205, clamp(l * 5.0, 0.0, 1.0)) * (1.0 - 0.6 * vein) * mix(1.0, 0.8, wet);
  vec3 col = off * (skyLight(n) * ao + S * sun * max(ns, 0.0));
  col += thru * (S * sun * (max(-ns, 0.0) + 0.45 * pow(max(dot(-v, s), 0.0), 8.0)) + skyLight(-n) * 0.42 * ao);
  float rough = mix(mix(0.62, 0.40, upper) + 0.2 * vein, 0.20, 0.8 * wet), f = 0.04 + 0.96 * pow(1.0 - nv, 5.0), a = rough * rough;
  col += skyLight(reflect(-v, n)) * f * (1.0 - rough) * 1.5 * mix(1.0, 2.2, wet) * ao;
  vec3 h = unit(s + v);
  col += S * sun * smoothstep(0.0, 0.15, ns) * min(ggx(max(dot(n, h), 0.0), a), 30.0) * (0.04 + 0.96 * pow(1.0 - max(dot(h, v), 0.0), 5.0)) * 0.2;
  return col;
}
`;
/** The same leaf near enough to see its veins and how it is bent between them: normal (xy), vein (z). */
export const LEAF_NEAR = /* glsl */ `
uniform sampler2D uLeafN;
vec3 leafBent(vec2 t) { vec3 b = texture2D(uLeafN, vec2(t.x * ${(2048 / 1680).toFixed(5)}, t.y)).rgb; return vec3((b.xy * 2.0 - 1.0) * vec2(1.0, -1.0), b.z); }
`;

// ---------------------------------------------------------------------------
// Torn off, in the air

const TORN = 340, DRIFT = 16;
const TORN_VS = /* glsl */ `
attribute vec4 aSeed; attribute float aWho;   // four numbers of its own; under 0: one that only drifts down on a good day
uniform vec3 uFoot;
uniform vec2 uTorn;      // how many are in the air: torn off in the storm, let go on a good day (0 to 1)
varying vec3 vP, vN; varying vec2 vT; varying vec2 vK;
void main() {
  int k = int(aSeed.w * ${(SHAPES - 0.01).toFixed(2)});
  vec3 q, n, c; vec2 t; leafAt(k, position.xy, q, n, t);
  q -= vec3(0.0, 0.45, 0.0);                    // it turns about its middle
  float T = uAir.z, size = mix(0.085, 0.15, fract(aSeed.w * 13.7)), there, r1 = fract(aSeed.x * 91.7), r2 = fract(aSeed.y * 57.3 + 0.21);
  float rock = T * mix(4.5, 8.0, r1) + r2 * 40.0;                       // it rocks from side to side, each time over its edge
  if (aWho < 0.0) {
    rock *= 0.55;
    float way = T * mix(0.055, 0.085, r1) + aSeed.y, f = fract(way), h = hash11(floor(way) + aSeed.z * 311.0);
    c = uFoot + vec3(mix(-3.2, 1.8, h), mix(7.0, 5.2, r2) - f * 8.2, mix(-3.0, 2.5, fract(h * 17.0)));
    c += vec3(2.7 * f + 0.45 * sin(rock), 0.10 * cos(2.0 * rock), 0.35 * sin(rock + 1.3));
    there = smoothstep(0.0, 0.05, f) * smoothstep(1.0, 0.95, f) * smoothstep(0.0, 0.1, uTorn.y - aSeed.x);
  } else {
    // they come in gusts: many at once, then few. (uGust.x is how far the wind has blown: they stand still when it does)
    float gang = floor(aSeed.y * 5.0), deep = mix(2.6, 27.0, pow(aSeed.x, 1.3));
    float way = uGust.x * mix(0.040, 0.026, aSeed.x) + gang * 0.2 + 0.16 * r1, f = fract(way), h = hash11(floor(way) * 3.7 + aSeed.z * 577.0), h2 = fract(h * 37.7);
    float wide = deep * 1.7 + 5.0;
    c = vec3(uStand.x + (f - 0.5) * wide + (h2 - 0.5) * 2.0, uStand.y + deep * mix(-0.10, 0.27, h) + wide * 0.10 * (0.5 - f), uStand.z - deep + 0.30 * (f - 0.5) * min(wide, 9.0));
    if (r2 > 0.68) c = uFoot + vec3(mix(-2.2, 2.0, h) + f * 13.0, mix(3.4, 7.6, h2) - 2.6 * f * f, mix(-2.0, 1.5, r1) + f * 8.0);   // these are the tree's own
    c.y += 0.55 * sin(f * 11.0 + h * 40.0) + 0.22 * sin(f * 29.0 + h2 * 40.0);
    c += vec3(0.10, 0.0, 0.16) * sin(rock) - vec3(0.0, 0.10, 0.0) * cos(2.0 * rock);
    there = smoothstep(0.0, 0.04, f) * smoothstep(1.0, 0.94, f) * smoothstep(0.0, 0.06, uTorn.x - fract(aSeed.z * 7.13 + h * 0.31));
  }
  // half of them rock, as a sheet of paper falls; the others go head over heels round their own length
  vec3 axis = normalize(vec3(sin(r2 * 50.0), 0.35 * cos(r1 * 80.0), cos(r2 * 50.0)));
  float turn = aWho < 0.0 ? 0.9 * sin(rock) + aSeed.z * 6.0 : r1 > 0.45 ? T * mix(7.0, 15.0, r2) * (aSeed.z > 0.5 ? 1.0 : -1.0) + r2 * 20.0 : 1.25 * sin(rock);
  float over = r2 * 6.0 + 0.8 * sin(rock * 0.5 + 1.0) + T * (r1 - 0.5) * (aWho < 0.0 ? 1.0 : 3.0);
  const vec3 LONG = vec3(0.0, 1.0, 0.0);
  q = spun(spun(q, LONG, turn), axis, over); n = spun(spun(n, LONG, turn), axis, over);
  vP = c + q * size * there; vN = n; vT = t; vK = vec2(fract(aSeed.w * 71.0), there);
  gl_Position = there > 0.001 && vP.y > groundAt(vP.xz) ? projectionMatrix * viewMatrix * vec4(vP, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const TORN_FS = /* glsl */ `
varying vec3 vP, vN; varying vec2 vT; varying vec2 vK;
void main() {
  vec4 c = leafPic(vT); float a = leafCut(c.a);
  if (a < 0.02) discard;
  vec3 v = unit(uStand - vP), n = unit(vN), b = leafBent(vT); float up = step(0.0, dot(n, v));
  n = bumped(up > 0.5 ? n : -n, vP, vT, (up * 2.0 - 1.0) * 0.9 * b.xy);
  vec3 base = c.rgb * mix(vec3(0.85, 0.95, 0.9), vec3(1.35, 1.05, 0.7), vK.x * vK.x);
  gl_FragColor = vec4(hazed(leafLit(base, b.z, n, up, v, 1.0, shadeAt(vP), uGust.w), vP), a);
}`;

// ---------------------------------------------------------------------------
// On the glass

const SLAPS = 6;
// The room's space: the leaf lies on the outside of the pane, a little water holds it there and stands round its edge
const SLAP_VS = /* glsl */ `
attribute vec4 aAt, aHow;   // where on the glass, how it is turned, how long; which shape (under 0: its underside is on the glass), how far it is off the glass, its lee, how much it flaps
varying vec3 vG, vN; varying vec2 vT, vE; varying vec4 vH;
void main() {
  float side = aHow.x < 0.0 ? -1.0 : 1.0; int k = int(abs(aHow.x) - 0.5);
  vec3 q, n; vec2 t; leafAt(k, position.xy, q, n, t);
  vec2 e = leafEdge(k * ${EACH}, position.y);
  vE = vec2(min(q.x - e.x, e.y - q.x), min(q.y, 1.0 - q.y));      // how far inside the leaf's edge
  float off = aHow.y, flat_ = 1.0 - smoothstep(0.0, 0.12, off);
  q.z = q.z * mix(1.0, 0.10, flat_) + 0.10 * aHow.w * pow(max(q.y - 0.35, 0.0), 1.5) * flat_;   // its tip lifts in the wind
  n = normalize(vec3(n.xy * mix(1.0, 0.25, flat_), n.z));
  q.y -= 0.5; q.x *= side; n.x *= side; q.z *= side;
  float c = cos(aAt.z), s = sin(aAt.z);
  q = vec3(c * q.x - s * q.y, s * q.x + c * q.y, q.z); n = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z);
  float tilt = min(off * 3.0, 2.2); vec3 axis = vec3(cos(aHow.z), sin(aHow.z), 0.0);
  q = spun(q, axis, tilt); n = spun(n, axis, tilt);
  vG = vec3(aAt.xy, -0.03 - off) + vec3(q.xy, min(q.z, off * 0.9 + 0.02) - 0.1 * tilt) * aAt.w;
  vN = n; vT = t; vH = vec4(side, flat_, fract(abs(aAt.w) * 71.0), aAt.w);
  gl_Position = aAt.w > 0.001 ? projectionMatrix * viewMatrix * vec4(vG, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SLAP_FS = /* glsl */ `
uniform sampler2D uView;
varying vec3 vG, vN; varying vec2 vT, vE; varying vec4 vH;
void main() {
  float in_ = min(vE.x, vE.y);
  vec4 c = leafPic(vT); float a = leafCut(c.a) * step(-0.02, in_);
  vec2 g = uEye.xy + (vG.xy - uEye.xy) * (uEye.z / max(uEye.z - vG.z, 0.01)), scr = gl_FragCoord.xy / uRes;   // where the way to it goes through the pane
  vec3 v = unit(uEye - vG), n = unit(vN), b = leafBent(vT);
  if (dot(n, v) < 0.0) n = -n;
  n = bumped(n, vG, vT, vH.x * 0.8 * b.xy);
  // the water round it: a rim that bends what is behind it, bright below, dark above
  float high = textureLod(uLeaf, vec2(vT.x * ${(2048 / 1680).toFixed(5)}, vT.y), 3.4).a * smoothstep(-0.022, -0.012, in_), w = smoothstep(0.02, 0.16, high) * vH.y;
  vec2 out_ = -vec2(dFdx(high), dFdy(high)); out_ /= max(length(out_), 1e-5);
  vec3 rim = textureLod(uView, clamp(scr - out_ * 0.02, 0.01, 0.99), 2.5).rgb * (0.30 + 0.85 * smoothstep(0.02, 0.30, high)) * (1.0 - 0.45 * out_.y)
    + (uHaze * 0.5 + uBolt.z * 0.8) * smoothstep(0.8, 1.0, -out_.y * 0.8 - out_.x * 0.6) * 0.5;
  // the leaf: seen from inside against the light, so most of what we see comes through it; the fire finds its near side
  vec3 behind = mix(textureLod(uView, scr, 6.0).rgb, textureLod(uView, vec2(0.5, 0.62), 9.0).rgb, 0.6), base = c.rgb * mix(vec3(0.85, 0.95, 0.9), vec3(1.25, 1.02, 0.75), vH.z * vH.z);
  float l = max(lum(base), 0.02);
  base = mix(base, l * vec3(0.92, 1.22, 0.36), 0.45);          // (freshly torn off: green)
  vec3 thru = base / l * vec3(0.95, 1.0, 0.60) * mix(0.16, 0.42, smoothstep(0.03, 0.24, l)) * (1.0 - 0.72 * b.z);
  vec3 col = (thru * (behind * 1.65 + uBolt.z * 0.3 + uSunC * uSunAt.z * 0.35) + base * (fireOn(vG, n) * 0.8 + uHaze * 0.25)) * (1.0 - 0.45 * b.z);
  // where it touches the pane it is dark and sharp; where air is between them the pane's own shine lies over it
  float air = smoothstep(0.35, 0.75, vnoise(vT * vec2(26.0, 17.0) + vH.z * 40.0)) * (0.4 + 0.6 * smoothstep(0.02, 0.14, in_));
  float wet = pow(clamp(dot(n, normalize(vec3(-0.30, 0.42, 0.85))), 0.0, 1.0), 18.0);
  col *= 1.0 - 0.25 * (1.0 - air); col += (uHaze * 0.45 + uBolt.z * 0.6 + uFire * 0.10) * (wet * (0.12 + 0.42 * air) + 0.05 * air);
  col *= 0.75 + 0.25 * smoothstep(0.0, 0.05, in_);
  // the mist on our side of the pane lies over it
  float m = mistAt(g) * 0.45; vec3 fog = textureLod(uView, scr, 5.6).rgb * 0.75 + uHaze * 0.05;
  col = mix(rim, col, a); col = mix(col, mix(fog, col, 0.25), m);
  float all_ = max(a, w * 0.92) * paneAt(g) * (1.0 - uVeil.x);
  if (all_ < 0.01) discard;
  gl_FragColor = vec4(col * all_, all_);
}`;
/** A leaf on the glass: 0 none, 1 on its way to it, 2 it sticks, 3 torn off again; for how many seconds already; and so on. */
interface Slap { state: number; t: number; x: number; y: number; to: number; turn: number; long: number; kind: number; stays: number; next: number; from: number; slip: number; seed: number; off: number; axis: number }

// ---------------------------------------------------------------------------
// The birds: a line of them, low over the water, far out

const BIRDS = 7;
const BIRD_VS = /* glsl */ `
attribute vec4 aBird;    // its place in the line, and three numbers of its own
uniform vec2 uBirds;     // where the first of them is (m), the beat's own phase
varying vec3 vP;
void main() {
  float beat_ = 6.2832 * (uBirds.y - 0.06 * aBird.x) + aBird.y, up = sin(beat_), w = abs(position.x);
  float flap = (0.62 * up + 0.12) * smoothstep(0.0, 0.25, w) + 0.45 * sin(beat_ - 0.9) * smoothstep(0.45, 1.0, w);   // the hand follows the arm
  vec3 p = vec3(position.x * cos(0.5 * flap), position.y + 0.75 * sin(flap) * w, position.z) * 0.85;
  vec3 c = vec3(uBirds.x - aBird.x * 2.5 - aBird.z, LAKE + 1.2 + 0.4 * aBird.w - 0.08 * up, -72.0 - aBird.x * 1.6 + 3.0 * aBird.y);
  vP = c + vec3(-p.z * 0.9 + p.x * 0.42, p.y, p.x * 0.9 + p.z * 0.42);      // they fly to the right, and a little away
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const BIRD_FS = 'varying vec3 vP; void main() { gl_FragColor = vec4(hazed(uLand * 0.10 + vec3(0.012) + uHaze * 0.05, vP), 1.0); }';
function bird(): THREE.InstancedBufferGeometry {
  // body and neck along z (its head at -z), the wings along x, swept back
  const p = [0, 0.02, -0.62, 0, 0.05, -0.58, 0.035, 0, -0.35, 0, 0.09, -0.22, -0.035, 0, -0.35, 0.07, 0, 0, 0, 0.10, 0.02, -0.07, 0, 0, 0, -0.07, 0, 0, 0.03, 0.36, 0.06, 0.01, 0.48, -0.06, 0.01, 0.48,
    0.05, 0.05, -0.12, 0.48, 0.05, -0.20, 1.0, 0.05, 0.02, 0.50, 0.05, 0.08, 0.05, 0.05, 0.14, -0.05, 0.05, -0.12, -0.48, 0.05, -0.20, -1.0, 0.05, 0.02, -0.50, 0.05, 0.08, -0.05, 0.05, 0.14];
  const i = [0, 2, 1, 0, 1, 4, 1, 2, 3, 1, 3, 4, 2, 5, 3, 4, 3, 7, 3, 5, 6, 3, 6, 7, 2, 8, 5, 4, 7, 8, 0, 8, 2, 0, 4, 8, 5, 9, 6, 7, 6, 9, 5, 8, 9, 7, 9, 8, 9, 10, 11, 12, 13, 16, 13, 15, 16, 13, 14, 15, 17, 21, 18, 18, 21, 20, 18, 20, 19];
  const g = new THREE.InstancedBufferGeometry(), a = new Float32Array(BIRDS * 4);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i);
  for (let k = 0; k < BIRDS; k++) a.set([k, hash(k * 3.1 + 2) - 0.5, 2.5 * hash(k * 5.7), hash(k * 7.3 + 4)], k * 4);
  g.setAttribute('aBird', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = BIRDS;
  return g;
}

export class Leaves implements Part {
  outside: THREE.Object3D[];
  room: THREE.Object3D[];
  private uTorn = { value: new THREE.Vector2() };
  private uBirds = { value: new THREE.Vector2() };
  private slaps: Slap[] = Array.from({ length: SLAPS }, function () { return { state: 0, t: 0, x: 0, y: 0, to: 0, turn: 0, long: 1, kind: 1, stays: 0, next: 0, from: 0, slip: 1, seed: 0, off: 0, axis: 0 }; });
  private at = new THREE.InstancedBufferAttribute(new Float32Array(SLAPS * 4), 4);
  private how = new THREE.InstancedBufferAttribute(new Float32Array(SLAPS * 4), 4);
  private pane: THREE.Mesh;
  private torn: THREE.Mesh;
  private birds: THREE.Mesh;
  private since = 99;      // beats since the last one hit the glass
  private slapped = 0;     // how many have, so far

  /** `glass`: the uniforms of the glass (Glass.uniforms); `view`: the picture outside. */
  constructor(kit: Kit, glass: { [name: string]: THREE.IUniform }, view: THREE.Texture) {
    const own = leafUniforms(kit), foot = { value: new THREE.Vector3(TREE[0], groundAt(TREE[0], TREE[1]), TREE[1]) };
    const g = leafSheet(2, 5), all = TORN + DRIFT, seed = new Float32Array(all * 4), who = new Float32Array(all);
    for (let i = 0; i < all; i++) { for (let j = 0; j < 4; j++) seed[i * 4 + j] = hash(i * 4.13 + j * 1.37 + 0.5); who[i] = i < TORN ? 1 : -1; }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.setAttribute('aWho', new THREE.InstancedBufferAttribute(who, 1));
    g.instanceCount = all;
    this.torn = mesh(g, mat(kit, LEAF_AT + TORN_VS, LEAF_LIT + LEAF_NEAR + TORN_FS, Object.assign({ uTorn: this.uTorn, uFoot: foot }, own), { side: THREE.DoubleSide, alphaToCoverage: true }), 6);
    this.birds = mesh(bird(), mat(kit, BIRD_VS, BIRD_FS, { uBirds: this.uBirds }, { side: THREE.DoubleSide }), 6);
    this.outside = [this.torn, this.birds];
    const s = leafSheet(12, 18, 0.45);
    this.at.setUsage(THREE.DynamicDrawUsage); this.how.setUsage(THREE.DynamicDrawUsage);
    s.setAttribute('aAt', this.at); s.setAttribute('aHow', this.how); s.instanceCount = SLAPS;
    this.pane = mesh(s, mat(kit, LEAF_AT + SLAP_VS, GLASS + LEAF_LIT + LEAF_NEAR + SLAP_FS, Object.assign({ uView: { value: view } }, own, glass), Object.assign({}, OVER, { depthWrite: false })), 1);
    this.room = [this.pane];
  }
  enter(): void { this.since = 99; this.slapped = 0; for (const s of this.slaps) s.state = 0; }

  update(n: Now): void {
    const L = n.look, a = n.f.audio, low = L.aloft < 0.01, storm = Math.max(0, Math.min(1, (L.wind - 0.35) / 0.45)) * Math.min(1, n.wet * 1.5) * (1 - L.aloft);
    this.uTorn.value.set(storm, low ? Math.max(0, (n.day - 0.6) / 0.4) : 0);
    this.torn.visible = storm > 0.01 || this.uTorn.value.y > 0.01;
    this.birds.visible = n.day > 0.55 && low;
    this.uBirds.value.set(11 * mod(n.clock + 1, 37) - 85, mod(a.beatPos, 64));   // a line of them, and then for a while none
    this.onTheGlass(n, storm);
  }

  /** Now and then a strong beat of the storm throws one against the pane. */
  private onTheGlass(n: Now, storm: number): void {
    const a = n.f.audio, seen = n.through > 0.02 && !n.finale;
    if (!seen || n.cut) for (const s of this.slaps) s.state = 0;
    this.pane.visible = seen;
    if (!seen) return;
    this.since += n.beats;
    if (a.onBeat && storm > 0.3 && this.since > 5 && mod(a.beatIndex, 2) === 0 && hash(a.beatIndex * 0.73 + this.slapped * 1.9) < 0.42) this.slap();
    for (let i = 0; i < SLAPS; i++) {
      const s = this.slaps[i];
      if (!s.state) { this.at.setW(i, 0); continue; }
      s.t += n.dt;
      let flap = 0;
      if (s.state === 1) {
        // it comes out of the dark in a tenth of a second and stops dead
        s.off = 7 * Math.max(0, 1 - s.t / 0.13);
        if (s.t >= 0.13) { s.state = 2; s.t = 0; s.off = 0; }
      } else if (s.state === 2) {
        // it hangs, the water under it lets go, it slides a bit, and holds again
        s.slip = Math.min(1, s.slip + n.dt / 0.34);
        s.y = lerp(s.from, s.to, s.slip * s.slip * (3 - 2 * s.slip));
        if (s.slip < 1) s.turn += n.dt * 0.5 * (hash(s.seed + s.next) - 0.5);
        if (s.t > s.next) { s.next = s.t + 0.5 + 1.9 * hash(s.seed + s.t); s.from = s.y; s.to = s.y - 0.08 - 0.75 * Math.pow(hash(s.seed * 1.7 + s.t), 2.5); s.slip = 0; }
        flap = 0.4 + 0.6 * Math.sin(n.clock * 21 + s.seed) * Math.sin(n.clock * 13.7 + s.seed * 2);
        if ((s.t > s.stays && a.onBeat) || s.y < -3.7) { s.state = 3; s.t = 0; }
      } else {
        // the wind gets under it: it peels, and is gone
        const k = s.t / 0.5;
        s.off = 0.25 * Math.min(1, k * 2.5) + 9 * Math.pow(Math.max(0, k - 0.3), 2);
        s.x += n.dt * 26 * k * k; s.y += n.dt * 7 * k; s.turn -= n.dt * 7 * k;
        if (k >= 1.4) s.state = 0;
      }
      this.at.setXYZW(i, s.x, s.y, s.turn, s.state ? s.long : 0);
      this.how.setXYZW(i, s.kind, s.off, s.axis, storm * flap);
    }
    this.at.needsUpdate = this.how.needsUpdate = true;
  }
  private slap(): void {
    const s = this.slaps.find(function (q) { return !q.state; });
    if (!s) return;
    let r = 0;
    const h = function (k: number): number { return hash(r * 3.37 + k * 1.71 + 0.3); };
    for (let tries = 0; tries < 5; tries++) {
      r = ++this.slapped;
      // never on the word, on a post or on the bar: beside it, in a casement, or under it
      const where = h(1), side = h(2) < 0.5 ? -1 : 1;
      if (where < 0.5) { s.x = side * lerp(3.05, POST - 0.75, h(3)); s.y = lerp(-0.6, 2.3, h(4)); }
      else if (where < 0.75) { s.x = side * lerp(POST + 0.8, 7.6, h(3)); s.y = lerp(-1.0, 2.3, h(4)); }
      else { s.x = lerp(-3.2, 3.2, h(3)); s.y = lerp(-2.4, -1.4, h(4)); }
      // and not where one hangs already, nor in the way one slides
      let free = true;
      for (const q of this.slaps) if (q !== s && q.state && Math.abs(q.x - s.x) < 1.5 && Math.abs(q.y - s.y) < 2.6) free = false;
      if (free) break;
    }
    s.seed = r * 7.7; s.state = 1; s.t = 0; s.off = 7; s.turn = 6.28 * h(5); s.long = lerp(0.95, 1.4, h(6)); s.kind = (1 + Math.floor(h(7) * (SHAPES - 0.01))) * (h(8) < 0.4 ? -1 : 1);
    s.stays = 3.5 + 5 * h(9); s.next = 0.7 + h(10); s.from = s.to = s.y; s.slip = 1; s.axis = 6.28 * h(11);
    this.since = 0;
  }
}
