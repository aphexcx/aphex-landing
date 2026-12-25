// The glass and all that is on it: the rain that lands and runs (Water, on the CPU), the mist and what wipes it away (the
// film), the word a finger writes in it, the cracks, the pieces; and the light that comes through it into the room.
//
// Passes of its own: the film (a sheet that remembers where it was wiped until it has misted over again), the drops as a
// height, the light behind each place of the glass and that light smeared away from the sun (the shafts).

import * as THREE from 'three';
import { U } from '../../scene';
import { LETTERS } from '../../logo';
import { ease, mod } from '../kit';
import { ADD, alone, BAR, BLOW, c01, FULL_VS, full, hash, Kit, lerp, mat, mesh, Now, OVER, Part, PLAIN, POST, quads, SHEET, target, TAU, WIN, WORD_W, WORD_Y } from './contract';

// ---------------------------------------------------------------------------
// The word: when each place of it is written

/** The strokes in the order a finger writes them (LETTERS' polygons, flat), each along its length. */
const STROKES = 14;
let strokeTex: THREE.DataTexture | null = null;
/** 0..1 over the logo's box: when the finger comes past here (the nearest stroke's place in line, and how far along it). */
function strokeTexture(): THREE.DataTexture {
  if (strokeTex) return strokeTex;
  const W = 512, H = 128, data = new Uint8Array(W * H * 4);
  const bars = LETTERS.reduce(function (all: number[][][], l) { return all.concat(l); }, []);
  const boxes = bars.map(function (b) {
    const xs = b.map(function (q) { return q[0]; }), ys = b.map(function (q) { return q[1]; });
    return [Math.min.apply(null, xs), Math.max.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, ys)];
  });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = (x + 0.5) / W * 1200, py = 300 - (y + 0.5) / H * 300;
    let best = 0, bd = Infinity;
    bars.forEach(function (b, i) { const k = far(b, px, py); if (k < bd) { bd = k; best = i; } });
    const q = boxes[best], w = q[1] - q[0], h = q[3] - q[2];
    let u = w > h ? (px - q[0]) / w : (py - q[2]) / h;
    if (best === 0) u = px < 106 ? 0.5 * (270 - py) / 240 : 0.5 + 0.5 * (py - 30) / 240;   // the A: up one leg, down the other
    const o = (y * W + x) * 4;
    data[o] = Math.round(255 * (best + c01(u)) / STROKES); data[o + 3] = 255;
  }
  strokeTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  strokeTex.minFilter = strokeTex.magFilter = THREE.LinearFilter;
  strokeTex.needsUpdate = true;
  return strokeTex;
}
/** How far (x, y) is outside a polygon; 0 inside. */
function far(b: number[][], x: number, y: number): number {
  let d = Infinity, inside = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
    const ax = b[j][0], ay = b[j][1], ex = b[i][0] - ax, ey = b[i][1] - ay, t = c01(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    d = Math.min(d, Math.hypot(ax + ex * t - x, ay + ey * t - y));
    if ((b[i][1] > y) !== (ay > y) && x < (ax - b[i][0]) * (y - b[i][1]) / (ay - b[i][1]) + b[i][0]) inside = !inside;
  }
  return inside ? 0 : d;
}
/** The word's lower edges on the glass, where its water gathers and drips: x from, x to, y. */
const LEDGES: number[][] = LETTERS.reduce(function (all: number[][], l) {
  l.forEach(function (b) {
    b.forEach(function (q, i) {
      const r = b[(i + 1) % b.length];
      if (q[1] === r[1] && q[1] === Math.max.apply(null, b.map(function (z) { return z[1]; }))) {
        const k = WORD_W / 600;
        all.push([(Math.min(q[0], r[0]) - 600) * k, (Math.max(q[0], r[0]) - 600) * k, WORD_Y + (150 - q[1]) * k]);
      }
    });
  });
  return all;
}, []);

// ---------------------------------------------------------------------------
// The water on the glass

const DROPS = 1500, WIPES = 4096;
/** A wipe this old has misted over again (seconds, the film's own time constant). */
const MIST_BACK = 7;

/** The drops: they land, swallow what they touch, and run when they are too heavy, leaving a trail of small ones. */
export class Water {
  n = 0;
  x = new Float32Array(DROPS); y = new Float32Array(DROPS); r = new Float32Array(DROPS);
  /** How fast it runs down; 0: it sits. The size at which it lets go. How far it has run since it left a bead. */
  v = new Float32Array(DROPS); crit = new Float32Array(DROPS); run = new Float32Array(DROPS); seed = new Float32Array(DROPS);
  /** What was wiped since the last flush: x0, y0, x1, y1, half width, age in seconds. */
  wipes = new Float32Array(WIPES * 6);
  wiped = 0;
  private head = new Int16Array(40 * 20);
  private next = new Int16Array(DROPS);
  private due = 0;
  private sd = 1;

  rnd(): number { this.sd = (this.sd * 16807) % 2147483647; return this.sd / 2147483647; }

  /** A glass it has rained on for a while already. */
  begin(seed: number): void {
    this.sd = 1 + Math.floor(seed) % 2147483646;
    this.n = 0; this.wiped = 0; this.due = 0;
    const T = 16, dt = 1 / 12;
    for (let t = 0; t < T; t += dt) {
      const from = this.wiped;
      this.step(dt, 0.9, 0.35, 0);
      for (let i = from; i < this.wiped; i++) this.wipes[i * 6 + 5] = T - t;
    }
  }

  private cell(x: number, y: number): number {
    const i = Math.max(0, Math.min(39, Math.floor((x + 9) / 0.45))), j = Math.max(0, Math.min(19, Math.floor((y + 4.5) / 0.45)));
    return j * 40 + i;
  }
  private index(): void {
    this.head.fill(-1);
    for (let i = 0; i < this.n; i++) { const c = this.cell(this.x[i], this.y[i]); this.next[i] = this.head[c]; this.head[c] = i; }
  }
  add(x: number, y: number, r: number, crit: number, v = 0): number {
    if (this.n >= DROPS) return -1;                      // (it dries faster than that: see step())
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.r[i] = r; this.v[i] = v; this.crit[i] = crit; this.run[i] = 0; this.seed[i] = this.rnd() * 100;
    return i;
  }
  private take(i: number): void {
    const j = --this.n;
    if (i !== j) for (const a of [this.x, this.y, this.r, this.v, this.crit, this.run, this.seed]) a[i] = a[j];
  }
  private wipe(x0: number, y0: number, x1: number, y1: number, w: number): void {
    if (this.wiped >= WIPES) return;
    this.wipes.set([x0, y0, x1, y1, w, 0], this.wiped++ * 6);
  }

  /** `rain` drops land, the ones that sit let go above their size (`heavy`: they get bigger first), `dry`: they shrink. */
  step(dt: number, rain: number, heavy: number, dry: number): void {
    const big = lerp(0.105, 0.17, heavy);
    this.index();
    this.due += dt * rain * 62;
    while (this.due >= 1) {
      this.due -= 1;
      const x = lerp(WIN[0], WIN[1], this.rnd()), y = lerp(WIN[2], WIN[3], this.rnd()), u = this.rnd(), r = (rain < 0.12 ? 0.05 : 0.026) + 0.075 * u * u * u;
      const hit = this.near(x, y, r * 0.6, -1);
      if (hit >= 0) this.r[hit] = Math.cbrt(this.r[hit] ** 3 + r ** 3);
      else this.add(x, y, r, big * lerp(0.75, 1.25, this.rnd()));
    }
    for (let i = this.n - 1; i >= 0; i--) {
      this.r[i] -= dt * dry * (0.006 + 0.010 * c01((this.n - 700) / 500));   // the fuller the glass, the faster
      if (this.r[i] < 0.012) { this.take(i); continue; }
      if (this.v[i] === 0) { if (this.r[i] > this.crit[i]) this.v[i] = 0.05; else continue; }
      this.roll(i, dt);
    }
  }

  /** The drop whose middle lies within its own radius (and `pad`) of here; -1: none. */
  private near(x: number, y: number, pad: number, not: number): number {
    const c = this.cell(x, y), ci = c % 40, cj = Math.floor(c / 40);
    for (let j = Math.max(0, cj - 1); j <= Math.min(19, cj + 1); j++) for (let i = Math.max(0, ci - 1); i <= Math.min(39, ci + 1); i++) {
      for (let k = this.head[j * 40 + i]; k >= 0; k = this.next[k]) {
        if (k === not || k >= this.n) continue;
        const d = this.r[k] * 0.8 + pad, dx = this.x[k] - x, dy = this.y[k] - y;
        if (dx * dx + dy * dy < d * d) return k;
      }
    }
    return -1;
  }

  private roll(i: number, dt: number): void {
    // it runs in fits: a stretch of the glass holds it, the next one lets it go
    const fit = hash(this.seed[i] + Math.floor(this.y[i] * 1.7)), want = (0.5 + 26 * Math.max(0, this.r[i] - 0.07)) * (fit < 0.22 ? 0.12 : 0.5 + 1.2 * fit);
    this.v[i] += (want - this.v[i]) * Math.min(1, dt * 5);
    const x0 = this.x[i], y0 = this.y[i], go = this.v[i] * dt;
    const x1 = x0 + go * 0.35 * (hash(this.seed[i] * 1.7 + Math.floor(y0 * 3.1)) - 0.5), y1 = y0 - go;
    this.x[i] = x1; this.y[i] = y1;
    this.wipe(x0, y0 + this.r[i] * 0.5, x1, y1, this.r[i] * 0.92);
    // what it touches it swallows
    for (let tries = 0; tries < 3; tries++) {
      const k = this.near(x1, y1, this.r[i] * 0.75, i);
      if (k < 0 || k >= this.n) break;
      this.r[i] = Math.min(0.24, Math.cbrt(this.r[i] ** 3 + this.r[k] ** 3));
      this.r[k] = 0;   // gone at the next step
      this.x[k] = 99;
    }
    this.run[i] += go;
    if (this.run[i] > this.r[i] * (1.6 + 2.4 * hash(this.seed[i] + this.run[i]))) {
      this.run[i] = 0;
      const b = this.r[i] * (0.16 + 0.26 * this.rnd());
      this.r[i] = Math.cbrt(Math.max(1e-6, this.r[i] ** 3 - 1.5 * b ** 3));
      if (b > 0.012) this.add(x1 + (this.rnd() - 0.5) * this.r[i] * 0.5, y1 + this.r[i] * 1.5, b, 0.13);
    }
    if (this.r[i] < 0.062) { this.v[i] = 0; this.crit[i] = 0.12; }
    if (this.y[i] < WIN[2] - 0.3) this.r[i] = 0;
  }

  /** A knock on the glass (the kick): some of the drops that nearly run let go. */
  knock(share: number): void {
    for (let i = 0; i < this.n; i++) if (this.v[i] === 0 && this.r[i] > this.crit[i] * 0.72 && this.rnd() < share) this.v[i] = 0.05;
  }
  /** The word drips: a drop hangs at one of its lower edges and runs. */
  drip(): void {
    const e = LEDGES[Math.floor(this.rnd() * LEDGES.length)];
    this.add(lerp(e[0], e[1], this.rnd()), e[2] - 0.02, 0.075 + 0.035 * this.rnd(), 0, 0.05);
  }
}
// The drops, as a height over the glass: red the height, green the height times the drop's size on the screen
const DROP_VS = /* glsl */ `
attribute vec4 aDrop; // x, y, size, how fast it runs
attribute float aSeed;
uniform float uShake, uLens;   // uLens: over 0 out in the rain, where the same water runs down the camera's own glass
varying vec2 vQ; varying vec3 vD;
void main() {
  float tail = clamp(aDrop.w * 0.35, 0.0, 1.0);
  vQ = position.xy * 1.25;
  if (uLens > 0.0) {
    float size = aDrop.z * 1.7 * step(fract(aSeed), 0.30), high = 3.9;
    vec2 g = aDrop.xy * vec2(1.0, 0.92) + vQ * size * vec2(1.0, 1.0 + (vQ.y > 0.0 ? 1.5 * tail : 0.1));
    gl_Position = vec4(g.x / (high * uRes.x / uRes.y), g.y / high, 0.0, 1.0);
    vD = vec3(aSeed, tail, size * 0.5 / high);
    return;
  }
  vec2 g = aDrop.xy + vQ * aDrop.z * vec2(1.0, 1.0 + (vQ.y > 0.0 ? 1.5 * tail : 0.1));
  g.y -= aDrop.z * 0.10 * uShake * (0.5 + 0.5 * sin(aSeed * 9.0));
  vec4 v = viewMatrix * vec4(g, 0.0, 1.0);
  gl_Position = projectionMatrix * v;
  vD = vec3(aSeed, tail, aDrop.z * projectionMatrix[1][1] * 0.5 / max(-v.z, 0.05));
}`;
const DROP_FS = /* glsl */ `
varying vec2 vQ; varying vec3 vD;
void main() {
  vec2 q = vQ;
  float a = atan(q.y, q.x);
  q *= 1.0 + 0.075 * sin(a * 2.0 + vD.x) + 0.035 * sin(a * 3.0 + vD.x * 2.7);
  q.x /= mix(1.0, 0.5, vD.y * smoothstep(0.0, 1.1, q.y));
  float h = max(1.0 - dot(q, q), 0.0);
  gl_FragColor = vec4(h, h * vD.z, 0.0, 1.0);
}`;
// The cracks, into the same picture: blue is how much of a crack is here. Each grows from the blow outwards as its turn comes.
const CRACK_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow;   // its turn (0 to 1), its half width
varying vec2 vK;
void main() {
  float grown = clamp((uAloft.z - aHow.x) / 0.035, 0.0, 1.0);
  vec2 a = aSeg.xy, b = mix(aSeg.xy, aSeg.zw, grown), u = normalize(aSeg.zw - aSeg.xy), n = vec2(-u.y, u.x);
  float per = projectionMatrix[1][1] * 0.5 * uRes.y / max(uEye.z, 0.3), w = max(aHow.y, 0.9 / per) * step(0.001, grown);   // never thinner than a pixel
  vec2 g = mix(a, b, position.x * 0.5 + 0.5) + n * position.y * w;
  vK = vec2(position.y, (position.x * 0.5 + 0.5) * grown * length(aSeg.zw - aSeg.xy) * 7.0 + aHow.x * 90.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 0.0, 1.0);
}`;
const CRACK_FS = 'varying vec2 vK; void main() { float k = 0.25 + 1.1 * vnoise(vec2(vK.y, 3.0)); gl_FragColor = vec4(0.0, 0.0, k * smoothstep(k, 0.0, abs(vK.x)), 1.0); }';   // thick here, a hair there

// The film: 1 where the mist has just been wiped away. A drop's way is a capsule; the whole sheet mists over again.
const WIPE_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow; // half width, how clear
varying vec2 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = length(b - a) > 1e-5 ? normalize(b - a) : vec2(0.0, -1.0), n = vec2(-u.y, u.x);
  float w = aHow.x * 1.3;
  vec2 g = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec2(dot(g - a, u), dot(g - a, n));
  vL = vec3(length(b - a), aHow);
  gl_Position = vec4(g / SHEET, 0.0, 1.0);
}`;
const WIPE_FS = /* glsl */ `
varying vec2 vP; varying vec3 vL;
void main() {
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5);
  float c = smoothstep(1.2, 0.75, d) * vL.z;
  gl_FragColor = vec4(c, c, 0.0, 1.0);
}`;
const FADE_FS = 'uniform float uKeep; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uKeep); }';

// What the glass and the light through it share: where the word is, where the wood is, how misted the glass is
export const GLASS = /* glsl */ `
uniform sampler2D uFilm, uStroke, uSdf;
uniform vec4 uGlass;  // mist, out of focus, casements open, a breath on it (a voice)
uniform vec4 uWord;   // how much is written, how clear, how much it blazes, its swell
/** The word's edge: under 0 in it, and how much of it is written here (x: distance in glass units, y: 0..1). */
vec2 wordAt(vec2 g) {
  vec2 p = (g - WORD.xy) / WORD.z;
  p += 0.0045 * (vec2(vnoise(g * 5.0), vnoise(g * 5.0 + 31.0)) - 0.5) + 0.002 * (vec2(vnoise(g * 21.0), vnoise(g * 21.0 + 7.0)) - 0.5);
  if (abs(p.x) > 1.0 || abs(p.y) > 0.25) return vec2(1.0, 0.0);
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  return vec2((texture2D(uSdf, uv).r - 0.5) * 0.25 * WORD.z, smoothstep(0.0, 0.012, uWord.x * 1.02 - texture2D(uStroke, uv).r));
}
float wordMask(vec2 g) { vec2 w = wordAt(g); return smoothstep(0.012, -0.012, w.x) * w.y; }
/** 1 on the glass, 0 behind wood or wall. */
float paneAt(vec2 g) {
  vec2 a = smoothstep(vec2(0.0), vec2(0.03), min(g - WIN.xz, WIN.yw - g));
  return a.x * a.y * smoothstep(0.0, 0.03, abs(abs(g.x) - POST) - 0.2) * smoothstep(0.0, 0.03, abs(g.y - BAR) - 0.14);
}
float clearAt(vec2 g) { return texture2D(uFilm, g / SHEET * 0.5 + 0.5).r; }
/** How misted it is here: wiped by the drops, thicker towards the wood, patchy. */
float mistAt(vec2 g) {
  float c = clearAt(g), side = step(POST, abs(g.x));
  float wood = min(min(abs(abs(g.x) - POST), WIN.y - abs(g.x)), min(abs(g.y - BAR), g.y - WIN.z));
  float m = uGlass.x + uGlass.w * exp(-dot(g - WORD.xy, g - WORD.xy) * 0.08);
  m *= 0.82 + 0.3 * vnoise(g * 0.7 + 3.0) + 0.35 * exp(-wood * 1.6);
  float round_ = exp(-pow(length((g - WORD.xy) / vec2(4.0, 1.9)), 4.0));   // a breath of it stays round the word
  m = max(m * mix(0.25, 1.0, smoothstep(0.2, 0.6, uGlass.x)), 0.62 * round_ * smoothstep(0.0, 0.3, uGlass.x));
  return clamp(m, 0.0, 1.0) * (1.0 - smoothstep(0.08, 0.6, c)) * (1.0 - side * uGlass.z);
}
`;

// The light through the glass, small: the sun behind each place of it, for the shafts
const SOURCE_FS = /* glsl */ `
varying vec2 vUv;
void main() {
  vec3 d = ray(vUv);
  float t = -uEye.z / min(d.z, -1e-3);
  vec2 g = uEye.xy + d.xy * t, q = plane(d);
  float s = 0.0;
  if (uEye.z > 0.1) {
    float near = exp(-length((q - uSunAt.xy) * vec2(0.8, 1.0)) * 3.2), m = mistAt(g), w = wordMask(g);
    s = paneAt(g) * near * mix(mix(0.55, 0.10, m), 0.6 + 1.1 * uWord.z, w);
  }
  gl_FragColor = vec4(s, s, s, 1.0);
}`;
const SMEAR_FS = /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uCentre;
uniform float uLong;
varying vec2 vUv;
void main() {
  vec2 step_ = (uCentre - vUv) * uLong / 20.0;
  float j = dither(gl_FragCoord.xy), s = 0.0, a = 0.0;
  for (int i = 0; i < 20; i++) {
    float f = (float(i) + j) / 20.0, w = 1.0 - 0.75 * f;
    s += texture2D(uFrom, vUv + step_ * (float(i) + j)).r * w;
    a += w;
  }
  gl_FragColor = vec4(vec3(s / a), 1.0);
}`;

// The glass itself, and the wall round it
const PANE_FS = /* glsl */ `
uniform sampler2D uView, uBeads;
uniform float uThrough, uLens;  // 0 out in the storm, 1 behind the glass; the rain on the camera's own glass out there
varying vec2 vUv;
vec3 soft(vec2 uv, float lod) {
  if (lod < 0.4) return textureLod(uView, uv, lod).rgb;
  float r = exp2(lod) * 1.1, a = dither(gl_FragCoord.xy) * 6.2832;
  vec3 s = textureLod(uView, uv, lod).rgb;
  for (int i = 0; i < 8; i++) {
    float k = (float(i) + 0.5) / 8.0;
    vec2 o = vec2(cos(a + float(i) * 2.399), sin(a + float(i) * 2.399)) * sqrt(k) * r;
    s += textureLod(uView, uv + o / uRes, max(lod - 0.6, 0.0)).rgb;
  }
  return s / 9.0;
}
/** Its own exit: the mist closes from the corners inwards, the word's place last, and then it is dark. */
vec3 veiled(vec3 col, vec2 scr) {
  if (uVeil.x > 0.0) {
    float r = length((scr - vec2(0.5, 0.52)) * vec2(1.25, 1.0)) + 0.10 * (fbm(scr * 5.0) - 0.5);
    float k = smoothstep(0.0, 0.42, r - 1.05 + 1.60 * uVeil.x);
    col = mix(col, soft(scr, 6.0) * 0.62 + uHaze * 0.05, k * 0.96);
  }
  return col * (1.0 - uVeil.y);
}
/** Small beads that sit in the mist, one to a cell: the way to its middle in its own size (xy) and whether it is here. */
vec3 beads(vec2 g, float s, float seed, float wet) {
  const mat2 turn = mat2(0.883, 0.469, -0.469, 0.883);   // the cells lie askew, and many are empty: no rows
  vec2 c = turn * g * s + seed, i = floor(c), f = fract(c) - 0.5;
  float a = hash21(i + seed), b = hash21(i + seed + 19.7), k = hash21(i + seed + 41.3), e = hash21(i + seed + 63.1);
  float grown = smoothstep(b * 0.8, b * 0.8 + 0.2, 1.0 - clearAt((i + 0.5 - seed) / s * turn));
  float r = mix(0.07, 0.27, k * k) * grown * wet * step(0.34, e);
  vec2 q = ((f - (vec2(a, b) - 0.5) * (0.94 - 2.0 * r)) / max(r, 1e-3)) * turn;
  float px = r / s * uRes.y * 0.5 / max(uTan.y * uEye.z, 0.1);   // its size on the screen
  return vec3(q, smoothstep(1.0, 0.75, length(q)) * smoothstep(0.7, 1.8, px));
}
/** What a drop shows at q (its middle 0, its rim 1): the whole view, small and upside down. */
vec3 lens(vec2 uv, vec2 q) {
  float r = min(length(q), 1.0);
  vec2 at = mix(uv, vec2(0.5, 0.42), 0.30) - q * (0.24 + 0.20 * r * r) * vec2(uRes.y / uRes.x * 1.5, 1.0);
  vec3 c = textureLod(uView, clamp(at, 0.01, 0.99), 2.0).rgb;
  c *= (1.05 + 0.55 * smoothstep(0.1, -0.7, q.y)) * (1.0 - 0.85 * smoothstep(0.66, 1.0, r));                          // it darkens at the rim
  float s = max(1.0 - length(q - vec2(-0.32, 0.42)) * 3.6, 0.0);
  return c + (uHaze * 0.35 + uBolt.z * 0.9 + uSunC * uSunAt.z * 0.9) * s * s;   // and one window of light on its shoulder
}
/** The big drops over what is behind them. */
vec3 wetted(vec3 col, vec2 scr, float much) {
  vec2 px = 1.0 / uRes, h = texture2D(uBeads, scr).rg;
  if (h.x < 0.02) return col;
  vec2 gr = vec2(texture2D(uBeads, scr + vec2(px.x, 0.0)).r - texture2D(uBeads, scr - vec2(px.x, 0.0)).r,
                 texture2D(uBeads, scr + vec2(0.0, px.y)).r - texture2D(uBeads, scr - vec2(0.0, px.y)).r) * 0.5 * uRes.y;
  vec2 q = -gr * (h.y / h.x) * 0.5;
  return mix(col, lens(scr, q / max(length(q), 1.0)), smoothstep(0.10, 0.26, h.x) * much);
}
void main() {
  vec2 scr = gl_FragCoord.xy / uRes;
  vec3 d = ray(scr), open = textureLod(uView, scr, 0.0).rgb;
  if (uLens > 0.0) open = wetted(open, scr, uLens);
  if (uThrough <= 0.0) { gl_FragColor = vec4(veiled(open, scr), 1.0); return; }
  float t = -uEye.z / min(d.z, -1e-3);
  vec2 g = uEye.xy + d.xy * t;
  vec2 in2 = min(g - WIN.xz, WIN.yw - g);
  vec3 col;
  if (min(in2.x, in2.y) < -0.02) {
    // the wall
    float e = max(-min(in2.x, in2.y), 0.0);
    col = (uHaze * 0.05 + vec3(0.004)) * (0.5 + 0.5 * vnoise(g * 3.0)) * exp(-e * 0.9);
    col = mix(open, col, uThrough);
  } else {
    float m = mistAt(g);
    vec2 w = wordAt(g);
    float word = smoothstep(0.014, -0.014, w.x) * w.y * uWord.y;
    m *= 1.0 - word;
    // the mist: the view, spread; it holds a little light of its own
    vec3 clear_ = soft(scr, 4.3 * uGlass.y), fog = soft(scr, 5.6);
    if (uGlass.y > 0.02 && uLamps > 0.01) {            // out of focus each lamp is a disc
      float wide = 0.060 * uGlass.y, asp = uRes.x / uRes.y;
      for (int i = 0; i < LAMPS; i++) {
        vec3 l = lampAt(i);
        float own = 0.45 + 0.85 * hash11(float(i) * 9.3);
        vec2 o = (scr - toScreen(l.xy)) * vec2(asp, 1.0), m = (scr - toScreen(vec2(l.x, -0.030 - 1.3 * l.y))) * vec2(asp, 0.55);
        float r = length(o) / (wide * own), k = length(m) / (wide * own);
        float disc = smoothstep(1.0, 0.86, r) * (0.55 + 0.45 * r * r) + 0.30 * smoothstep(1.0, 0.55, k);   // (and in the lake)
        vec3 c = lampCol(i) * l.z * disc * 0.26 * min(1.0, uGlass.y * 1.5) / (0.6 + 0.6 * own);
        clear_ += c; fog += c * 0.75;
      }
    }
    fog /= 1.0 + 0.9 * lum(fog);                       // (it spreads the sun, it does not become one)
    fog = mix(fog, vec3(lum(fog)) * vec3(0.92, 1.0, 1.08), 0.25 * (1.0 - uSky.x)) * (mix(0.78, 0.52, uSky.x) + 0.12 * vnoise(g * 40.0)) + uHaze * mix(0.05, 0.015, uSky.x);
    col = mix(clear_, fog, m);
    // the word: the light comes through it
    vec3 bright = clear_ * (1.0 + 0.8 * uWord.z) + uGlow * uWord.z * (0.12 + 0.80 * lum(clear_)) * uWord.w;
    col = mix(col, bright, word);
    // water pushed aside by the finger stands along its edge
    float lip = exp(-sq((w.x - 0.022) / 0.016)) * w.y * uWord.y * smoothstep(0.2, 0.7, uGlass.x + 0.3) * (0.4 + 0.9 * vnoise(g * 14.0));
    col = mix(col, soft(scr + vec2(0.0, 0.05), 2.5) * 0.7 + uGlow * (0.05 + 0.10 * uWord.z), lip * 0.7);
    // the beads in the mist
    float wet = smoothstep(0.05, 0.5, uGlass.x) * (1.0 - step(POST, abs(g.x)) * uGlass.z);
    vec3 b1 = beads(g, 5.5, 3.0, wet), b2 = beads(g + 0.37, 11.0, 57.0, wet);
    vec3 b3 = beads(g, 21.0, 11.0, wet);
    if (b3.z > 0.001) col = mix(col, lens(scr, b3.xy), b3.z * 0.6 * (1.0 - 0.6 * word));
    if (b2.z > 0.001) col = mix(col, lens(scr, b2.xy), b2.z * 0.75 * (1.0 - 0.6 * word));
    if (b1.z > 0.001) col = mix(col, lens(scr, b1.xy), b1.z * 0.9 * (1.0 - 0.6 * word));
    // the drops
    col = wetted(col, scr, 1.0 - step(POST, abs(g.x)) * uGlass.z);
    // the cracks: a bright broken edge, and beside it the view a little out of place
    if (uAloft.z > 0.0) {
      float k = min(texture2D(uBeads, scr).b, 1.0);
      if (k > 0.01) {
        float s = hash21(floor(g * 9.0)), side = texture2D(uBeads, scr + vec2(2.0, 1.0) / uRes).b - texture2D(uBeads, scr - vec2(2.0, 1.0) / uRes).b;
        vec3 broken = textureLod(uView, clamp(scr + vec2(0.05, 0.09) * (s - 0.5) + side * 0.06, 0.01, 0.99), 1.0).rgb;
        broken = broken * (0.7 + 1.1 * s) + (uHaze * 0.55 + uGlow * 0.10 + uBolt.z * 1.2 + uSunC * uSunAt.z * 0.8) * (0.35 + s * s);
        col = mix(col, broken, smoothstep(0.05, 0.6, k) * paneAt(g));
      }
    }
    col = mix(open, col, uThrough * mix(1.0 - paneAt(g), 1.0, uAloft.w));
  }
  gl_FragColor = vec4(veiled(col, scr), 1.0);
}`;
// The window in pieces: each turns away from the blow, into the room and past us, with the bit of mist and word it had
const SHARD_VS = /* glsl */ `
attribute vec3 aMid;   // the piece's middle on the glass, and a number of its own
attribute vec3 aCorner;
uniform float uBroke;  // seconds since
varying vec2 vG; varying vec3 vC, vN; varying float vR;
void main() {
  float r = aMid.z, far = length(aMid.xy - BLOW), near = exp(-far * 0.30);
  vec2 away = (aMid.xy - BLOW) / max(far, 0.05);
  float s = 1.9 * (1.0 - exp(-uBroke * 0.9));          // it bursts, then hangs
  vec3 mid = vec3(aMid.xy, 0.0) + vec3(away * (0.6 + 2.6 * fract(r * 7.3)) * (0.35 + near), (0.5 + 3.0 * near) * (0.25 + fract(r * 3.1))) * s;
  mid.y -= 0.35 * uBroke * uBroke;
  vec3 axis = normalize(vec3(fract(r * 11.3) - 0.5, fract(r * 5.7) - 0.5, 0.6 * fract(r * 2.3) + 0.05));
  float a = (1.0 + 5.0 * fract(r * 13.7)) * s, c = cos(a), n = sin(a);
  vec3 v = vec3(position.xy - aMid.xy, 0.0), z = vec3(0.0, 0.0, 1.0);
  v = v * c + cross(axis, v) * n + axis * dot(axis, v) * (1.0 - c);
  vN = z * c + cross(axis, z) * n + axis * axis.z * (1.0 - c);
  vG = position.xy; vC = aCorner; vR = r;
  gl_Position = projectionMatrix * viewMatrix * vec4(mid + v, 1.0);
}`;
const SHARD_FS = /* glsl */ `
uniform sampler2D uView;
uniform float uBroke;
varying vec2 vG; varying vec3 vC, vN; varying float vR;
void main() {
  if (paneAt(vG) < 0.5) discard;
  vec2 scr = gl_FragCoord.xy / uRes;
  vec3 n = normalize(vN);
  float rim = smoothstep(0.07, 0.0, min(vC.x, min(vC.y, vC.z))), w = wordMask(vG);
  vec3 behind = textureLod(uView, clamp(scr + n.xy * 0.42, 0.01, 0.99), 1.5).rgb;
  float glint = pow(abs(n.x * 0.6 + n.y * 0.7 + n.z * 0.3), 18.0);
  vec3 col = behind * 0.75 + uHaze * 0.06 + (mix(uGlow, vec3(1.0), 0.5)) * (0.26 * rim + 1.1 * glint) * (0.45 + uBolt.z * 0.9) + uGlow * w * (0.45 + 0.5 * uBolt.z);
  float a = clamp(0.62 + 0.3 * rim + 0.5 * w + 0.5 * glint, 0.0, 1.0) * smoothstep(3.6, 2.2, uBroke);
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
// The shafts, laid over the room
const SHAFT_FS = /* glsl */ `
uniform sampler2D uShafts;
uniform float uShaft, uFind;
uniform vec4 uBeam;    // the one ray: from (the sun), to (the picture), on the screen
varying vec2 vUv;
void main() {
  vec2 scr = gl_FragCoord.xy / uRes;
  vec2 e = 0.75 / vec2(textureSize(uShafts, 0));
  float s = 0.25 * (texture2D(uShafts, scr + e).r + texture2D(uShafts, scr - e).r + texture2D(uShafts, scr + vec2(e.x, -e.y)).r + texture2D(uShafts, scr + vec2(-e.x, e.y)).r);
  float dust = 0.7 + 0.6 * fbm(scr * vec2(5.0, 3.0) + vec2(uAir.z * 0.03, -uAir.z * 0.02));
  if (uFind > 0.0) {
    vec2 asp = vec2(uRes.x / uRes.y, 1.0), a = uBeam.xy * asp, u = uBeam.zw * asp - a, p = scr * asp - a;
    float l = max(length(u), 1e-3), x = dot(p, u) / (l * l), off = abs(p.x * u.y - p.y * u.x) / l, wide = mix(0.012, 0.085, clamp(x, 0.0, 1.2));
    s += uFind * 1.25 * smoothstep(1.0, 0.30, off / wide) * smoothstep(0.0, 0.06, x) * smoothstep(1.12, 0.95, x);
  }
  gl_FragColor = vec4(mix(uSunC, uGlow, 0.35) * s * uShaft * dust * (1.0 - uVeil.x) * (1.0 - uVeil.y), 1.0);
}`;
/**
 * How the window breaks: rings and spokes round the blow, crooked. `cracks`: x0, y0, x1, y1, its turn (0 to 1), its half
 * width; `shards`: three corners each. The shards' sides are the cracks.
 */
export function fracture(): { cracks: number[][]; shards: number[][][] } {
  let k = 77;
  const rnd = function (): number { k = (k * 16807) % 2147483647; return k / 2147483647; };
  const R = [0, 0.30, 0.72, 1.3, 2.1, 3.1, 4.5, 6.3, 9, 12.5], N = 19, at: number[][][] = [];
  const spoke = Array.from({ length: N }, function (_, j) { return (j + 0.7 * (rnd() - 0.5)) / N * TAU; });
  R.forEach(function (r, i) { at.push(spoke.map(function (a) { const t = a + 0.16 * (rnd() - 0.5), q = r * (1 + 0.30 * (rnd() - 0.5)); return i ? [BLOW[0] + Math.cos(t) * q, BLOW[1] + Math.sin(t) * q] : BLOW; })); });
  const cracks: number[][] = [], shards: number[][][] = [], last = R.length - 1;
  for (let i = 0; i < last; i++) for (let j = 0; j < N; j++) {
    const a = at[i][j], b = at[i + 1][j], c = at[i + 1][(j + 1) % N], d = at[i][(j + 1) % N], first = j === 3 || j === 11;
    cracks.push([a[0], a[1], b[0], b[1], first ? 0.012 * i : 0.14 + 0.52 * i / last + 0.26 * rnd(), first ? 0.016 : 0.010]);
    if (i > 0) cracks.push([a[0], a[1], d[0], d[1], 0.26 + 0.55 * i / last + 0.13 * rnd(), 0.009]);
    if (i === 0) shards.push([a, b, c]); else if (rnd() < 0.5) shards.push([a, b, c], [a, c, d]); else shards.push([a, b, d], [b, c, d]);
  }
  const inside = function (t: number[][]): boolean { return t.some(function (q) { return q[0] > WIN[0] && q[0] < WIN[1] && q[1] > WIN[2] && q[1] < WIN[3]; }); };
  return { cracks, shards: shards.filter(inside) };
}

/** Uniforms the glass shares with what stands in the room (the sun through it lies on the sill): goes with the GLASS shader text. */
export interface GlassUniforms { [name: string]: THREE.IUniform; uGlass: { value: THREE.Vector4 }; uWord: { value: THREE.Vector4 } }

export class Glass implements Part {
  water = new Water();
  /** For the room's shaders. */
  uniforms: GlassUniforms = { uFilm: { value: null as THREE.Texture | null }, uStroke: { value: strokeTexture() as THREE.Texture }, uSdf: U.uSdf, uGlass: { value: new THREE.Vector4() }, uWord: { value: new THREE.Vector4() } };
  /** Where the sun is on the screen; the one ray (from the sun to the picture on the sill, on the screen) and how much of it is there. */
  uCentre = { value: new THREE.Vector2(0.5, 0.6) };
  uBeam = { value: new THREE.Vector4() };
  uFind = { value: 0 };
  uShaft = { value: 0 };
  uBroke = { value: 99 };     // seconds since the window broke
  uLens = { value: 0 };
  uShake = { value: 0 };
  uThrough = { value: 1 };
  private uKeep = { value: 0 };
  private fresh = true;       // the film is still to be made from the water's past
  private drops = target(16, 16);
  private film = target(2048, 1024);
  private rays = [target(16, 16), target(16, 16), target(16, 16)];
  private dropPass = new THREE.Scene();
  private filmPass = new THREE.Scene();
  private sourcePass: THREE.Scene;
  private smears: THREE.Scene[];
  private dropGeo = quads(DROPS, { aDrop: 4, aSeed: 1 });
  private wipeGeo = quads(WIPES, { aSeg: 4, aHow: 2 });
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  cracks: THREE.Mesh;
  shards: THREE.Mesh;
  room: THREE.Object3D[];
  passes: THREE.Object3D[];

  /** `view`: the picture outside; `camera`: the room's. */
  constructor(kit: Kit, view: THREE.Texture, private camera: THREE.Camera) {
    const g = this.uniforms;
    g.uFilm.value = this.film.texture;
    this.dropPass.add(mesh(this.dropGeo, mat(kit, DROP_VS, DROP_FS, { uShake: this.uShake, uLens: this.uLens }, ADD)));
    const broken = fracture(), lines = quads(broken.cracks.length, { aSeg: 4, aHow: 2 });
    broken.cracks.forEach(function (c, i) { (lines.getAttribute('aSeg') as THREE.InstancedBufferAttribute).setXYZW(i, c[0], c[1], c[2], c[3]); (lines.getAttribute('aHow') as THREE.InstancedBufferAttribute).setXY(i, c[4], c[5]); });
    lines.instanceCount = broken.cracks.length;
    this.cracks = mesh(lines, mat(kit, CRACK_VS, CRACK_FS, {}, Object.assign({}, ADD, { side: THREE.DoubleSide })));
    this.dropPass.add(this.cracks);

    this.filmPass.add(full(new THREE.ShaderMaterial({ uniforms: { uKeep: this.uKeep }, vertexShader: FULL_VS, fragmentShader: FADE_FS,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false }), 0));
    this.filmPass.add(mesh(this.wipeGeo, mat(kit, WIPE_VS, WIPE_FS, {}, Object.assign({}, ADD, { blendEquation: THREE.MaxEquation, side: THREE.DoubleSide })), 1));

    this.sourcePass = alone(full(mat(kit, FULL_VS, GLASS + SOURCE_FS, g, PLAIN)));
    this.smears = [0.62, 0.62 / 20].map((long, i) => alone(full(mat(kit, FULL_VS, SMEAR_FS, { uFrom: { value: this.rays[i].texture }, uCentre: this.uCentre, uLong: { value: long } }, PLAIN))));

    const pane = full(mat(kit, FULL_VS, GLASS + PANE_FS, Object.assign({ uView: { value: view }, uBeads: { value: this.drops.texture }, uThrough: this.uThrough, uLens: this.uLens }, g), PLAIN), -10);
    const pg = new THREE.BufferGeometry(), at: number[] = [], mid: number[] = [], corner: number[] = [];
    broken.shards.forEach(function (t, i) {
      const x = (t[0][0] + t[1][0] + t[2][0]) / 3, y = (t[0][1] + t[1][1] + t[2][1]) / 3;
      t.forEach(function (q, k) { at.push(q[0], q[1], 0); mid.push(x, y, 1 + hash(i * 1.7)); corner.push(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0); });
    });
    pg.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    pg.setAttribute('aMid', new THREE.Float32BufferAttribute(mid, 3));
    pg.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 3));
    this.shards = mesh(pg, mat(kit, SHARD_VS, GLASS + SHARD_FS, Object.assign({ uView: { value: view }, uBroke: this.uBroke }, g), Object.assign({ depthWrite: false }, OVER)), 9);
    const shafts = full(mat(kit, FULL_VS, SHAFT_FS, { uShafts: { value: this.rays[2].texture }, uShaft: this.uShaft, uFind: this.uFind, uBeam: this.uBeam }, ADD), 20);
    this.room = [pane, this.shards, shafts];
    this.passes = [this.dropPass, this.filmPass, this.sourcePass as THREE.Object3D].concat(this.smears);
  }

  resize(w: number, h: number): void {
    this.drops.setSize(w, h);
    for (const r of this.rays) r.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
  }
  enter(): void { this.water.begin(4711); this.fresh = true; }

  /** What the water did in this frame goes into the buffers. */
  update(n: Now): void {
    const w = this.water, D = this.dropGeo.getAttribute('aDrop') as THREE.InstancedBufferAttribute, S = this.dropGeo.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < w.n; i++) { D.setXYZW(i, w.x[i], w.y[i], w.r[i], w.v[i]); S.setX(i, w.seed[i]); }
    this.dropGeo.instanceCount = Math.max(1, w.n);
    D.needsUpdate = S.needsUpdate = true;
    const G = this.wipeGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, H = this.wipeGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < w.wiped; i++) { const o = i * 6, q = w.wipes; G.setXYZW(i, q[o], q[o + 1], q[o + 2], q[o + 3]); H.setXY(i, q[o + 4], Math.exp(-q[o + 5] / MIST_BACK)); }
    if (!w.wiped) { G.setXYZW(0, 99, 99, 99, 99); H.setXY(0, 0, 0); }
    this.wipeGeo.instanceCount = Math.max(1, w.wiped);
    G.needsUpdate = H.needsUpdate = true;
    w.wiped = 0;
    this.uKeep.value = this.fresh ? 0 : Math.exp(-n.dt / MIST_BACK);
    this.fresh = false;
  }
  draw(r: THREE.WebGLRenderer): void {
    const pass = function (to: THREE.WebGLRenderTarget, s: THREE.Scene, cam: THREE.Camera, clear: boolean): void {
      r.setRenderTarget(to);
      if (clear) { r.setClearColor(0x000000, 0); r.clear(); }
      r.render(s, cam);
    };
    pass(this.film, this.filmPass, this.flat, false);
    pass(this.drops, this.dropPass, this.camera, true);
    pass(this.rays[0], this.sourcePass, this.flat, false);
    pass(this.rays[1], this.smears[0], this.flat, false);
    pass(this.rays[2], this.smears[1], this.flat, false);
  }
}
