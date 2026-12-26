// Rain Window's hint over another scene (Scene.hint, hints.ts): the storm is near. Rain hits the screen itself: drops that
// land, splash, sit there and bend the picture behind them, and now and then a heavy one runs down it. A breath of mist in
// the corners, thin rain in the air before the picture, a leaf blown across, and far lightning: once in a phrase at most,
// a flicker from above that is seen most of all in the drops.
//
// Screen units: y -1 to 1, x as wide as the picture is. The drops live here on the CPU (DROPS of them at the most); the
// glass of the scene itself (glass.ts, water.ts) has thousands and four passes of its own, which a hint has no time for.
// In the middle, where the leading scene as a rule has its word, only small ones land and none runs.

import * as THREE from 'three';
import { hintMaterial, hintQuad } from '../../hints';
import { Hint, HintFrame } from '../../scene';
import { c01, hash, Kit, lerp, mesh, quads } from './contract';
import { LEAF_AT, leafSheet, leafUniforms, SHAPES } from './leaves';

/** Most drops there are at once, the pieces of wet track they leave, the pieces of a bolt. */
export const DROPS = 230;
const TRACKS = 220, SEGS = 110;
/** No drop runs nearer to the middle than this: it would cross the word. */
const SIDES = 0.86;
/** Beats between two flashes of lightning, at least: it is a storm's, not the music's. */
export const CALM = 16;
/** No drop gets bigger. */
const MOST = 0.105;
/** The wet track behind a drop dries in so many seconds. */
const DRIES = 3.2;

interface Drop { x: number; y: number; r: number; seed: number; age: number; v: number; run: number; crit: number; dry: number }

const DROP_VS = /* glsl */ `
attribute vec4 aDrop; // where, how big, how far it is drawn out
attribute vec3 aHow;  // its own number, seconds since it landed, how much of it is there
varying vec2 vQ; varying vec4 vD; varying vec3 vC;
void main() {
  float r = aDrop.z, age = aHow.y, hit = exp(-age * 8.0);
  // it lands flat and wide, and pulls itself together; while its splash runs outwards the sheet is larger
  float wide = 1.0 + 0.60 * hit * cos(age * 26.0), ring = age < 0.34 && r > 0.016 ? age / 0.34 : 1.0;
  vec2 p = position.xy * (ring < 1.0 ? 2.7 : 1.45);
  if (p.y > 0.0) p.y *= 1.0 + 0.9 * aDrop.w;
  vQ = p; vD = vec4(aHow.x, aDrop.w, r * wide, aHow.z); vC = vec3(aDrop.xy, ring);
  vec2 g = aDrop.xy + p * r * wide;
  gl_Position = vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0);
}`;
const DROP_FS = /* glsl */ `
uniform vec4 uStorm;   // the lightning: how bright, where (x, y)
varying vec2 vQ; varying vec4 vD; varying vec3 vC;
vec2 fold(vec2 p) { return clamp(1.0 - abs(1.0 - mod(p, 2.0)), 0.002, 0.998); }
/** One lump of water at c, w wide: its height, and which way that falls off. */
vec3 lump(vec2 p, vec2 c, float w) { vec2 q = (p - c) / w; float s = max(1.0 - dot(q, q), 0.0); return vec3(s * s, 4.0 * q * s / w); }
void main() {
  vec2 p = vQ, asp = vec2(uHintRes.y / uHintRes.x, 1.0);
  float seed = vD.x, tail = vD.y, big = smoothstep(0.016, 0.045, vD.z);
  if (p.y > 0.0) { float t = p.y / (1.0 + 0.9 * tail); p.x *= 1.0 + tail * 0.75 * t * t; p.y = t; }    // one that runs is drawn out behind
  p.x *= 1.0 + 0.15 * clamp(p.y, -1.0, 1.0) * big;                                                      // a heavy one hangs
  // no drop on a screen is round: it is two or three that have run together
  float a = seed * 6.283, b = a + 2.1 + 1.6 * fract(seed * 7.3), part_ = big * (1.0 - 0.7 * tail);
  vec3 f = lump(p, vec2(0.0), 1.42) + part_ * (0.85 * lump(p, 0.62 * vec2(cos(a), sin(a)), 0.78 + 0.22 * fract(seed * 3.1)) + 0.75 * lump(p, 0.80 * vec2(cos(b), sin(b)), 0.62 + 0.2 * fract(seed * 5.7)));
  float edge = 0.20 + 0.10 * part_, h = f.x;
  float aa = max(fwidth(h), 1e-4), in_ = smoothstep(edge - aa, edge + aa, h) * vD.w;
  // where in it this place is: 0 its middle, 1 its edge, however it is shaped
  float e = clamp(1.0 - (sqrt(max(h, 0.0)) - sqrt(edge)) / (1.0 - sqrt(edge)), 0.0, 1.0);
  vec2 way = unit(f.yz), away = (vQ * vD.z) * asp;
  float shade = 0.34 * smoothstep(0.0, edge, lump(p + vec2(0.05, -0.12), vec2(0.0), 1.55).x) * vD.w;     // what it takes from the picture round it
  // the splash: a ring of water that runs outwards, and is gone
  float r_ = length(vQ), ringAt = mix(0.9, 2.5, sqrt(vC.z)), ring = vC.z < 1.0 ? smoothstep(0.24, 0.0, abs(r_ - ringAt + 0.10 * sin(atan(vQ.y, vQ.x + 1e-5) * 7.0 + seed))) * (1.0 - vC.z) * 0.8 : 0.0;
  if (in_ + shade + ring < 0.004) discard;
  // the world upside down in it, and the nearer its edge the more of the world
  float bow = 0.62 + 0.36 * e * e * e;
  vec2 to = (vC.xy * asp + 1.0) * 0.5 + (away - way * e * bow * asp) * 0.5;
  vec2 px = to * uHintRes;
  float lod = clamp(log2(max(length(dFdx(px)), length(dFdy(px))) + 1.0) - 0.6, 0.0, 6.0);
  vec3 c = behind(fold(to), lod), round_ = behind(vec2(0.5), 9.0);
  float up = way.y, rim = smoothstep(0.55, 1.0, e);
  c *= 1.15 - 0.95 * rim * smoothstep(-0.6, 0.7, up);                                                   // its upper edge is dark
  c += (round_ * 0.70 + vec3(0.020, 0.025, 0.032)) * rim * smoothstep(0.35, -0.85, up);                 // its lower one holds the light of all there is
  vec2 s = p - vec2(-0.30, 0.40);
  c += (round_ * 1.4 + vec3(0.07, 0.077, 0.09)) * smoothstep(0.20, 0.04, length(s * vec2(1.0, 1.6)));   // a window's worth of it as a spark
  // the lit sky stands in every drop, upside down as all else, and where the strike is a point of it
  vec2 l = unit(uStorm.yz - vC.xy);
  c += vec3(0.66, 0.78, 1.0) * uStorm.x * (0.012 + 0.20 * smoothstep(0.15, -0.95, p.y) + 0.85 * smoothstep(0.28, 0.0, length(p + l * 0.62)) + 0.60 * rim * max(dot(way, -l), 0.0));
  // (the ring bends what is behind it, and shines a little)
  vec2 n = unit(vQ) * sign(r_ - ringAt);
  vec3 wet = behind(gl_FragCoord.xy / uHintRes - n * asp * 0.012, 1.0) * 1.10 + round_ * 0.10 + vec3(0.012, 0.014, 0.018);
  float under = max(shade, ring);
  gl_FragColor = vec4(c * in_ + wet * ring * (1.0 - in_), in_ + under * (1.0 - in_));
}`;

/** Where a drop has run the glass is wet: the picture is drawn a little aside there, and one edge of it shines. */
const TRACK_VS = /* glsl */ `
attribute vec4 aSeg; attribute vec2 aHow; // from, to; half its width, how wet it still is
varying vec2 vP; varying vec4 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = unit(b - a), n = vec2(-u.y, u.x);
  vec2 g = mix(a, b, position.x * 0.5 + 0.5) + u * position.x * aHow.x + n * position.y * aHow.x;
  vP = vec2(dot(g - a, u), dot(g - a, n)); vL = vec4(length(b - a), aHow, 0.0);
  gl_Position = vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0);
}`;
const TRACK_FS = /* glsl */ `
varying vec2 vP; varying vec4 vL;
void main() {
  float across = vP.y / max(vL.y, 1e-5), end = abs(vP.x - clamp(vP.x, 0.0, vL.x)) / max(vL.y, 1e-5), d = length(vec2(across, end));
  float k = smoothstep(1.0, 0.45, d) * vL.z;
  if (k < 0.004) discard;
  vec2 uv = gl_FragCoord.xy / uHintRes;
  vec3 c = behind(uv - vec2(across * 0.016 * uHintRes.y / uHintRes.x, 0.0), 1.0);
  gl_FragColor = vec4((c * (1.04 + 0.30 * across) + (behind(vec2(0.5), 9.0) * 0.12 + vec3(0.006, 0.007, 0.009)) * smoothstep(0.2, 0.9, across)) * k, k);
}`;

/** The rain in the air: streaks near enough to be soft, each falls through in a quarter of a second. */
const STREAKS = 70;
const RAIN_VS = /* glsl */ `
varying vec2 vQ; varying float vK;
void main() {
  float i = float(gl_InstanceID), life = 0.22 + 0.16 * hash11(i * 1.7), t = uHintT / life + hash11(i * 3.1), n = mod(floor(t), 997.0), f = fract(t);
  float a = hash21(vec2(i, n)), b = hash21(vec2(n * 1.3, i + 40.0)), near = hash21(vec2(i + 9.0, n * 0.7)), asp = uHintRes.x / uHintRes.y;
  float long_ = mix(0.10, 0.30, near), on = step(b, 0.85 * uHint);
  vec2 way = unit(vec2(-0.13, -1.0)), at = vec2((a * 2.0 - 1.0) * asp * 1.1, 1.3 - f * 2.7);
  vec2 g = at + way * position.y * long_ + vec2(way.y, -way.x) * position.x * mix(0.0016, 0.0042, near);
  vQ = position.xy; vK = on * mix(0.20, 0.10, near);
  gl_Position = vec4(g.x / asp, g.y, 0.0, 1.0);
}`;
const RAIN_FS = /* glsl */ `
uniform vec4 uStorm;
varying vec2 vQ; varying float vK;
void main() {
  float k = vK * (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y);
  vec3 c = behind(gl_FragCoord.xy / uHintRes + vec2(0.0, 0.05), 5.0) * 1.3 + vec3(0.030, 0.036, 0.045) + vec3(0.5, 0.6, 0.8) * uStorm.x;
  gl_FragColor = vec4(c * k, k * 0.8);
}`;

/** The mist in the corners, and the light of the far strike: it comes from above, through cloud. */
const AIR_FS = /* glsl */ `
uniform vec4 uStorm;
void main() {
  vec2 q = vUv - 0.5;
  float r = length(q * vec2(1.02, 0.96));
  float cloud = 0.6 * vnoise(vUv * vec2(3.1, 2.3) + vec2(uHintT * 0.03, 7.0)) + 0.4 * vnoise(vUv * vec2(8.0, 6.1) - vec2(uHintT * 0.05, 3.0));
  float mist = uHint * 0.62 * smoothstep(0.50, 0.74, r + 0.16 * (cloud - 0.5));
  vec3 fog = behind(vUv, 5.5) * 0.92 + behind(vec2(0.5), 9.0) * 0.10 + vec3(0.0030, 0.0036, 0.0044);
  vec3 light = vec3(0.0);
  if (uStorm.x > 0.0) {
    vec2 to = vec2((vUv.x * 2.0 - 1.0) * uHintRes.x / uHintRes.y - uStorm.y, vUv.y * 2.0 - 1.0 - 1.15);
    float fall = exp(-dot(to * vec2(0.62, 1.05), to * vec2(0.62, 1.05))) * (0.35 + 1.1 * cloud);
    light = (vec3(0.075, 0.097, 0.145) + behind(vUv, 0.0) * vec3(0.50, 0.58, 0.72)) * fall * uStorm.x;
  }
  gl_FragColor = vec4(fog * mist + light, mist);
}`;

const BOLT_VS = /* glsl */ `
attribute vec4 aSeg; attribute vec2 aHow; // from, to; half its width, how bright
varying vec2 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = unit(b - a), n = vec2(-u.y, u.x);
  float w = aHow.x * 9.0;
  vec2 g = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec2(dot(g - a, u), dot(g - a, n)); vL = vec3(length(b - a), aHow);
  gl_Position = vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0);
}`;
const BOLT_FS = /* glsl */ `
uniform vec4 uStorm;
varying vec2 vP; varying vec3 vL;
void main() {
  // (where two pieces of the line meet each gives way to the other: added up, every joint was a bright dot)
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5), k = max(min(2.5 * vL.y, 0.5 * vL.x), 1e-6);
  float c = (smoothstep(1.3, 0.3, d) * 1.7 + 0.16 * exp(-d * 0.7) * smoothstep(9.0, 6.0, d)) * smoothstep(-k, k, vP.x) * smoothstep(-k, k, vL.x - vP.x);
  gl_FragColor = vec4(vec3(0.72, 0.82, 1.0) * c * vL.z * uStorm.w, 0.0);
}`;

const LEAF_VS = LEAF_AT + /* glsl */ `
uniform vec4 uLeafIs;   // where it is, how big, its number
uniform vec3 uLeafTurn;
varying vec2 vT; varying vec3 vN;
void main() {
  vec3 p, n; vec2 t;
  leafAt(int(uLeafIs.w), position.xy, p, n, t);
  p -= vec3(0.0, 0.45, 0.0);
  const vec3 LONG = vec3(0.0, 1.0, 0.0), DEEP = vec3(0.0, 0.0, 1.0), WIDE = vec3(1.0, 0.0, 0.0);
  p = spun(spun(spun(p, LONG, uLeafTurn.x), WIDE, uLeafTurn.y), DEEP, uLeafTurn.z);
  n = spun(spun(spun(n, LONG, uLeafTurn.x), WIDE, uLeafTurn.y), DEEP, uLeafTurn.z);
  vT = t; vN = n;
  vec2 g = uLeafIs.xy + p.xy * uLeafIs.z * (1.0 + 0.35 * p.z);
  gl_Position = vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0);
}`;
const LEAF_FS = /* glsl */ `
uniform sampler2D uLeaf;
uniform vec4 uStorm;
varying vec2 vT; varying vec3 vN;
void main() {
  vec4 c = texture2D(uLeaf, vec2(vT.x * ${(2048 / 1680).toFixed(5)}, vT.y), 1.0);
  float a = smoothstep(0.35, 0.65, c.a) * 0.94;
  if (a < 0.01) discard;
  vec3 light = behind(vec2(0.5, 0.8), 8.0) * 1.5 + behind(gl_FragCoord.xy / uHintRes, 6.0) * 0.8 + vec3(0.045, 0.050, 0.055) + vec3(0.8, 0.95, 1.2) * uStorm.x;
  gl_FragColor = vec4(c.rgb * light * (0.45 + 0.75 * abs(vN.z)) * a, a);
}`;

export class RainHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** The lightning as the shaders see it: the light in the clouds, where it is, the bolt itself. */
  readonly uStorm = { value: new THREE.Vector4() };
  readonly drops: Drop[] = [];
  private tracks: { x0: number; y0: number; x1: number; y1: number; w: number; age: number }[] = [];
  private uLeafIs = { value: new THREE.Vector4() };
  private uLeafTurn = { value: new THREE.Vector3() };
  private dropGeo = quads(DROPS, { aDrop: 4, aHow: 3 });
  private trackGeo = quads(TRACKS, { aSeg: 4, aHow: 2 });
  private boltGeo = quads(SEGS, { aSeg: 4, aHow: 2 });
  private leaf: THREE.Mesh;
  private bolt: THREE.Mesh;
  private sd = 1;
  private due = 0;
  private fresh = true;
  private high = 0;          // the track's highs, a little behind: a hat stands out over it
  private struck = 99;       // seconds since the last strike
  private quiet = 0;         // beats until there may be another
  private blown = 99;        // seconds since the leaf came in
  private nextLeaf = 0;      // beats until the next
  private wide = 16 / 9;

  constructor(kit: Kit) {
    const s = { uStorm: this.uStorm };
    const streaks = quads(STREAKS, {}), sheet = leafSheet(4, 8);
    streaks.instanceCount = STREAKS;
    sheet.instanceCount = 1; // (one leaf: of a geometry that does not say how many the GPU draws none)
    // from the back: the wet tracks (the lightning's light lies over them too), the light and the mist, the bolt, the rain, a leaf, the drops
    this.bolt = mesh(this.boltGeo, hintMaterial(BOLT_VS, BOLT_FS, s), 2);
    this.leaf = mesh(sheet, hintMaterial(LEAF_VS, LEAF_FS, Object.assign({ uLeafIs: this.uLeafIs, uLeafTurn: this.uLeafTurn }, s, leafUniforms(kit))), 4);
    const air = hintQuad(AIR_FS, s);
    air.renderOrder = 1;
    this.scene.add(mesh(this.trackGeo, hintMaterial(TRACK_VS, TRACK_FS), 0), air, this.bolt, mesh(streaks, hintMaterial(RAIN_VS, RAIN_FS, s), 3), this.leaf,
      mesh(this.dropGeo, hintMaterial(DROP_VS, DROP_FS, s), 5));
    this.enter();
  }

  private rnd(): number { this.sd = (this.sd * 16807) % 2147483647; return this.sd / 2147483647; }

  enter(): void {
    this.sd = 90210;
    this.drops.length = this.tracks.length = 0;
    this.due = this.high = 0;
    this.fresh = true;
    this.struck = this.blown = 99;
    this.uStorm.value.set(0, 0, 1, 0);
    this.leaf.visible = this.bolt.visible = false;
  }

  /** A drop hits the screen: it stays where it fell, its splash lies round it, and one that is there already takes it in. */
  private land(level: number): void {
    const u = this.rnd(), x = (this.rnd() * 2 - 1) * this.wide, y = this.rnd() * 2.1 - 1.0;
    const middle = c01(1.5 - Math.hypot(x / 0.95, y / 0.42));      // the word is there: only small ones
    const r = lerp(0.011 + 0.056 * u * u * u + (u > 0.88 ? 0.024 : 0), 0.010, middle);
    if (middle > 0 && this.rnd() < 0.75 * middle) return;
    const on = this.drops.filter(function (d) { return Math.hypot(d.x - x, d.y - y) < d.r + 0.6 * r; })[0];
    if (on) { on.r = Math.min(MOST, Math.cbrt(on.r ** 3 + r ** 3)); on.age = Math.min(on.age, 0.05); return; }
    this.add(x, y, r);
    for (let i = Math.floor(r * 90 * this.rnd() + (r > 0.03 ? 2 : 0)); i > 0; i--) {
      const a = this.rnd() * 6.283, far = r * (1.5 + 2.2 * this.rnd());
      this.add(x + Math.cos(a) * far, y + Math.sin(a) * far, r * lerp(0.07, 0.22, this.rnd()) * (0.6 + 0.4 * level));
    }
  }
  private add(x: number, y: number, r: number): void {
    if (this.drops.length < DROPS && r > 0.002) this.drops.push({ x, y, r, seed: this.rnd() * 100, age: 0, v: 0, run: 0, crit: lerp(0.058, 0.098, this.rnd()), dry: 0 });
  }

  private rain(dt: number, level: number, hats: number, beat: boolean): void {
    this.due += dt * level * (6 + 22 * hats);
    while (this.due >= 1) { this.due -= 1; this.land(level); }
    // as many as the hint is strong: with too many about the oldest dry
    const over = c01((this.drops.length - 12 - (DROPS - 50) * level) / 20);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      d.r -= dt * (0.0006 + 0.012 * over * (d.v > 0 ? 0 : 1));
      if (d.v === 0 && Math.abs(d.x) > SIDES && (d.r > d.crit || (beat && d.r > 0.034 && d.age > 1.2 && this.rnd() < 0.16 * level))) d.v = 0.04;
      if (d.v > 0) {
        // in fits: here the glass holds it, there it lets it go
        const hold = 0.25 + 1.5 * hash(Math.floor(d.y * 7) + d.seed), want = (0.10 + 9 * d.r) * hold;
        d.v += (want - d.v) * Math.min(1, dt * (want > d.v ? 2.5 : 9));
        const x0 = d.x, y0 = d.y;
        d.y -= d.v * dt;
        d.x += (hash(Math.floor(d.y * 9) + d.seed * 3) - 0.5) * 0.5 * d.v * dt;
        if (Math.abs(d.x) < SIDES) d.x = SIDES * Math.sign(d.x);
        d.run += y0 - d.y;
        const mine = this.tracks.filter(function (s) { return s.x1 === x0 && s.y1 === y0; })[0];
        if (mine && mine.y0 - mine.y1 < 0.05) { mine.x1 = d.x; mine.y1 = d.y; mine.age = 0; }
        else { if (this.tracks.length >= TRACKS) this.tracks.shift(); this.tracks.push({ x0, y0, x1: d.x, y1: d.y, w: d.r * 0.55, age: 0 }); }
        if (d.run > 0.09 * (0.6 + hash(d.seed + Math.floor(d.y * 5)))) { d.run = 0; d.r *= 0.965; this.add(d.x + (this.rnd() - 0.5) * d.r * 0.5, d.y + d.r * 2.1, d.r * lerp(0.10, 0.26, this.rnd())); }
        for (const o of this.drops) if (o !== d && o.y < d.y && Math.hypot(o.x - d.x, o.y - d.y) < d.r + o.r * 0.5) { d.r = Math.min(MOST, Math.cbrt(d.r ** 3 + o.r ** 3)); o.r = 0; }
      }
      if (d.r < 0.0022 || d.y < -1.25) d.r = 0;
    }
    for (let i = this.drops.length - 1; i >= 0; i--) if (this.drops[i].r <= 0) this.drops.splice(i, 1);
    for (const s of this.tracks) s.age += dt;
    this.tracks = this.tracks.filter(function (s) { return s.age < DRIES; });
  }

  /** The bolt: a jagged line from over the picture down to a third of it, with an arm or two. */
  private strike(): void {
    const side = this.rnd() < 0.5 ? -1 : 1, x0 = side * this.wide * lerp(0.42, 0.86, this.rnd()), G = this.boltGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, A = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    let n = 0;
    const line = (x: number, y: number, dx: number, dy: number, parts: number, w: number, light: number, arms: number): void => {
      let lean = 0;
      for (let i = 0; i < parts && n < SEGS; i++) {
        const f = i / parts, l = lerp(0.6, 1.4, this.rnd()) / parts;
        lean = lean * 0.55 + (this.rnd() - 0.5) * 1.5;
        const x1 = x + dx * l + lean * Math.abs(dy) * l * 0.9, y1 = y + dy * l;
        G.setXYZW(n, x, y, x1, y1); A.setXY(n++, w * (1 - 0.6 * f), light * (1 - 0.75 * f * f));
        if (arms > 0 && i > 3 && this.rnd() < 0.16) { arms--; line(x1, y1, (this.rnd() < 0.5 ? -1 : 1) * 0.30, dy * 0.42, 14, w * 0.5, light * 0.5, 0); }
        x = x1; y = y1;
      }
    };
    line(x0, 1.08, -side * 0.12, -lerp(0.75, 1.15, this.rnd()), 44, 0.0030, 1, 3);
    this.boltGeo.instanceCount = Math.max(1, n);
    G.needsUpdate = A.needsUpdate = true;
    this.uStorm.value.y = x0;
    this.struck = 0;
  }

  update(h: HintFrame): void {
    const o = h.own, dt = Math.min(0.1, h.dt), beats = dt * o.bpm / 60, res = (this.leaf.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.wide = res.x / Math.max(1, res.y);
    if (this.fresh) {
      this.fresh = false;
      this.quiet = h.side === 'leaving' ? 5 : 8;
      this.nextLeaf = h.side === 'leaving' ? 5 : 12;
      if (h.side === 'leaving') for (let i = 0; i < 90; i++) this.rain(0.1, 1, 0.3, false);   // it was out in the storm a moment ago
    }
    // its own track's hats bring the rain down, whoever leads
    const hats = c01((o.high - this.high - 0.04) * 3.5);
    this.high += (o.high - this.high) * Math.min(1, dt * 5);
    if (dt > 0) this.rain(dt, h.level, hats, o.onBeat);

    // Lightning: on a beat of its track, once in a phrase at the most, and only once the hint is well there
    this.quiet -= beats;
    this.struck += dt;
    if (o.onBeat && this.quiet <= 0 && h.level > 0.5) { this.strike(); this.quiet = CALM + 8 * this.rnd(); }
    const t = this.struck, on = Math.min(1, h.level * 1.4);
    // it comes up in three frames, sinks, comes up once more, weaker, and dies away
    const glow = Math.min(1, t / 0.05) * Math.exp(-t * 7) + 0.55 * c01((t - 0.17) / 0.05) * Math.exp(-Math.max(0, t - 0.17) * 5.5);
    this.uStorm.value.x = t < 1.6 ? on * glow * c01((1.6 - t) / 0.4) : 0;
    this.uStorm.value.w = t < 0.5 ? on * Math.min(1, t / 0.03) * Math.exp(-Math.max(0, t - 0.05) * 9) * (t > 0.10 && t < 0.15 ? 0.35 : 1) : 0;
    this.bolt.visible = this.uStorm.value.w > 0.004;

    // A leaf, every now and then: in at one side, over its length again and again, out at the other
    this.nextLeaf -= beats;
    this.blown += dt;
    if (o.onBeat && this.nextLeaf <= 0 && h.level > 0.45) { this.blown = 0; this.nextLeaf = 18 + 14 * this.rnd(); this.uLeafIs.value.w = Math.floor(this.rnd() * (SHAPES - 0.01)); this.uLeafIs.value.z = lerp(0.13, 0.22, this.rnd()); this.leafWay = [this.rnd() * 1.2 - 0.25, this.rnd() < 0.5 ? 1 : -1, this.rnd() * 6]; }
    const f = this.blown / 2.1, w = this.leafWay;
    this.leaf.visible = f < 1;
    if (f < 1) {
      this.uLeafIs.value.x = w[1] * lerp(-this.wide - 0.3, this.wide + 0.3, f + 0.05 * Math.sin(f * 9 + w[2]));
      this.uLeafIs.value.y = w[0] - 0.55 * f * f + 0.10 * Math.sin(f * 11 + w[2]) + (Math.abs(w[0]) < 0.35 ? 0.45 : 0);
      this.uLeafTurn.value.set(this.blown * 8.5 + w[2], this.blown * 2.3, w[2] + this.blown * 1.7 * w[1]);
    }
    this.lay(h.level);
  }
  private leafWay = [0, 1, 0];

  /** What lies on the screen goes into the buffers. */
  private lay(level: number): void {
    const D = this.dropGeo.getAttribute('aDrop') as THREE.InstancedBufferAttribute, H = this.dropGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute, there = c01(level / 0.08);
    this.drops.forEach(function (d, i) { D.setXYZW(i, d.x, d.y, d.r, c01(d.v * 1.6)); H.setXYZ(i, d.seed, d.age, there); });
    this.dropGeo.instanceCount = this.drops.length;
    const S = this.trackGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, W = this.trackGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    this.tracks.forEach(function (s, i) { S.setXYZW(i, s.x0, s.y0, s.x1, s.y1); W.setXY(i, s.w * (1 - 0.4 * s.age / DRIES), 0.85 * there * c01((DRIES - s.age) / DRIES * 1.6)); });
    this.trackGeo.instanceCount = this.tracks.length;
    D.needsUpdate = H.needsUpdate = S.needsUpdate = W.needsUpdate = true;
  }
}
