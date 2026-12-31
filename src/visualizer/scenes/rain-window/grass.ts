// What grows on our side of the lake: every blade of grass by itself, the seed heads over it, the flowers in it, the reeds
// at the water. grow() says where each one stands, the same every time; the shaders bend it, light it and open the flowers.
//
// A blade is a ribbon on a curve of three points (Bezier), as in the open meadows of games: blades grow in tufts that share a
// lean and a height; far off a blade is never thinner than a pixel, so that the meadow does not crawl; and its light is
// worked out at its few vertices, not at its pixels: there are more vertices to a blade than it is pixels wide.

import * as THREE from 'three';
import { BLOWS, BREEZE } from './breeze';
import { c01, groundAt, Kit, LAKE, lerp, mat, mesh, Now, shoreAt, TAU, WIN } from './contract';

// ---------------------------------------------------------------------------
// Where the meadow is what (the ground's shader has the path as GLSL too: LIE)

const smooth = function (a: number, b: number, x: number): number { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Smooth noise on the ground, 0..1. */
export function noiseAt(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const h = function (a: number, b: number): number { let k = Math.imul(a, 374761393) + Math.imul(b, 668265263) | 0; k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };
  return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
}
/** The trodden path from the house to the pier: how far a place is from its middle (m); large where there is none. */
export const PATH_END = 21.6;
export function pathMid(z: number): number { return 1.7 - 9.3 * Math.pow(c01((-z - 1) / (PATH_END - 1)), 1.35) + 0.32 * Math.sin(z * 0.62); }
export function pathAt(x: number, z: number): number {
  return Math.abs(x - pathMid(z)) * 0.9 + 3 * c01((-z - PATH_END) / 1.5);
}
/** Where the pier begins on our shore, how it runs (x for one metre out), and how high its deck lies. */
export const PIER = { x: -7.85, z: -21.3, slant: -0.082, deck: LAKE + 0.65 };
/** What every shader of the land shares. Goes after LIT. */
export const ALL_LAND = /* glsl */ `
/** What we leave behind goes away into the cloud as we rise. */
vec3 risen(vec3 c) { return mix(c, vec3(0.10, 0.12, 0.15), smoothstep(0.10, 0.55, uAloft.x)); }
/** From p to the eye. */
vec3 eyeWay(vec3 p) { return unit(uStand - p); }
/** What still water on the land shows, looked at along v: the sky and the sun on the way back. sun: shadeAt() there. */
vec3 stillAt(vec3 v, vec3 n, float sun) {
  vec3 back = reflect(-v, n);
  vec3 sky = mix(uHaze * 1.05, uZenith * 1.7, smoothstep(0.05, 0.75, back.y)) * mix(0.75, 1.0, vnoise(back.xz * 5.0 + uAir.w * 8.0)) + uBolt.z * vec3(0.5, 0.56, 0.66);
  float to = max(dot(back, sunWay()), 0.0);                  // the sun in it, small and hard, and a little of its glow: the rest of a puddle shows the sky
  return sky + uSunC * uSunAt.z * (5.0 * pow(to, 1400.0) + 0.24 * pow(to, 90.0)) * sun;
}
`;
export const LIE = /* glsl */ `
float pathAt(vec2 p) {
  float t = clamp((-p.y - 1.0) / ${(PATH_END - 1).toFixed(1)}, 0.0, 1.0);
  return abs(p.x - (1.7 - 9.3 * pow(t, 1.35) + 0.32 * sin(p.y * 0.62))) * 0.9 + 3.0 * clamp((-p.y - ${PATH_END.toFixed(1)}) / 1.5, 0.0, 1.0);
}
`;
/** How high the grass stands at a place (m), and how thick, 0..1. */
export function lieAt(x: number, z: number, o: { h: number; c: number }): { h: number; c: number } {
  const n = noiseAt(x * 0.21 + 40, z * 0.26 + 7), m = noiseAt(x * 0.8 + 3, z * 0.8 + 90), d = pathAt(x, z), t = -z / shoreAt(x);
  const bay = 0.075 * noiseAt(x * 0.33 + 11, 5.5);      // (where it leaves the shore to the stones, and where it hangs over the water)
  const trod = smooth(0.26, 0.95, d + 0.55 * (m - 0.5)), wet = 1 - smooth(0.915 - bay, 0.985 - bay, t + 0.02 * (m - 0.5));
  o.h = lerp(0.20, 0.60, smooth(0.25, 0.75, n)) * (0.75 + 0.5 * m) * lerp(0.42, 1, smooth(3.5, 9, -z)) * lerp(0.20, 1, trod) * lerp(0.45, 1, wet);
  // (where we look at the pier it is so low, trodden and grazed, that one sees the pier leave the shore over it)
  const see = (1 - smooth(1.7, 3.4, Math.abs(x - 0.325 * z) * 28 / (4 - z))) * smooth(7.5, 11, -z);
  if (see > 0) o.h = Math.min(o.h, lerp(o.h, 0.03 + 0.36 * Math.max(0, 1.75 - 2.9 * t - LAKE * Math.pow(Math.min(t, 1), 1.6)), see));
  o.c = lerp(0.03 + 0.5 * smooth(0.60, 0.80, noiseAt(x * 1.9 + 21, z * 1.1 + 4)), 1, trod) * lerp(0.03, 1, wet);
  return o;
}

/** One lot of plants: its places, and what its shader needs to know of each, by name (4 bytes each). */
export interface Lot { n: number; foot: Float32Array; more: { [name: string]: Uint8Array } }
/** reeds: from which blade of blades[1] on they are reeds and sedge, and how many of the first heads stand on those. */
export interface Grown { blades: Lot[]; heads: Lot; flowers: Lot[]; reeds: [number, number] }
/** Metres that a byte of 255 stands for: a height, a width. */
const TALL = 2.4, WIDE = 0.03;
/** From how far off a blade has fewer bends: tuft by tuft, by its distance from the house. */
const RINGS = [8.5, 14], BENDS = [4, 3, 2];
/** And there are fewer of them there, each a little broader: at a pixel's width nobody can count them. */
const FEWER = [1, 0.9, 0.62], BROADER = [1, 1.1, 1.3];
/** The low grass between the tufts: how many blades a patch of it has. Far off the high grass before it hides it. */
const LOW = [30, 15, 7];

let once: Grown | null = null;
/** The whole meadow, each plant in its place: the same every time, so it is grown once. */
export function grow(): Grown { return once || (once = planted()); }
function planted(): Grown {
  let k = 20261;
  const rnd = function (): number { k ^= k << 13; k ^= k >>> 17; k ^= k << 5; return (k >>> 0) / 4294967296; };
  const lot = function (cap: number, names: string[]): Lot { const more: Lot['more'] = {}; names.forEach(function (s) { more[s] = new Uint8Array(cap * 4); }); return { n: 0, foot: new Float32Array(cap * 3), more }; };
  const b8 = function (x: number): number { return x <= 0 ? 0 : x >= 1 ? 255 : Math.round(x * 255); };
  const put = function (l: Lot, name: string, a: number, b: number, c: number, d: number): void { const q = l.more[name], i = l.n * 4; q[i] = b8(a); q[i + 1] = b8(b); q[i + 2] = b8(c); q[i + 3] = b8(d); };
  const stand = function (l: Lot, x: number, y: number, z: number): void { const i = l.n * 3; l.foot[i] = x; l.foot[i + 1] = y; l.foot[i + 2] = z; };
  const blades = [lot(90000, ['aHow', 'aWho']), lot(80000, ['aHow', 'aWho']), lot(100000, ['aHow', 'aWho'])];
  const heads = lot(12000, ['aHow', 'aWho', 'aHead']), flowers = [0, 1, 2, 3, 4].map(function () { return lot(4200, ['aHow', 'aWho', 'aHead']); });
  const lie = { h: 0, c: 0 };
  const FINE = [6, 7, 8, 9, 13], BROAD = [0, 1, 2, 3, 4, 5], DRY = [10, 11, 12, 13];
  const turn = function (a: number): number { return a / TAU - Math.floor(a / TAU); };
  // (a tuft stands on a level piece of the slope: its middle's height, and how it falls to x and to z)
  let cx = 0, cz = 0, cy = 0, gx = 0, gz = 0;
  const tuft = function (x: number, z: number): void { cx = x; cz = z; cy = groundAt(x, z); gx = (groundAt(x + 0.1, z) - cy) * 10; gz = (groundAt(x, z + 0.1) - cy) * 10; };
  const blade = function (l: Lot, dx: number, dz: number, h: number, w: number, a: number, bow: number, lean: number, col: number, top: number, floor: number): void {
    const y = cy + gx * dx + gz * dz, how = l.more.aHow, who = l.more.aWho, i = l.n * 4;
    if (y < floor || i >= how.length) return;
    stand(l, cx + dx, y, cz + dz);
    how[i] = Math.min(255, h / TALL * 255); how[i + 1] = Math.min(255, w / WIDE * 255 + 0.5); how[i + 2] = turn(a) * 255; how[i + 3] = bow * 255;
    who[i] = lean * 255; who[i + 1] = (col + 0.5) * 15.9375; who[i + 2] = top / TALL * 255; who[i + 3] = rnd() * 255;
    l.n++;
  };

  /** A place `d` metres off, across all that the camera ever sees there: most of them in the middle, where it looks most. */
  const across = function (d: number): number { const u = rnd() * 2 - 1; return u * (rnd() < 0.78 ? 0.68 * d + 1.2 : 1.02 * d + 1.6); };
  // ---- The grass, tuft by tuft
  for (let i = 0; i < 11600; i++) {
    const d = 2.6 + 23.3 * rnd(), x = across(d), z = -d;
    lieAt(x, z, lie);
    if (rnd() > lie.c) continue;
    tuft(x, z);
    const ring = d < RINGS[0] ? 0 : d < RINGS[1] ? 1 : 2, l = blades[ring], top = lie.h, dryness = smooth(0.52, 0.8, noiseAt(x * 0.3 + 70, z * 0.3 + 31));
    const low = rnd() < 0.30, sort = low ? 0 : rnd() < 0.10 + 0.36 * dryness ? 2 : rnd() < 0.42 ? 1 : 0, cols = sort === 2 ? DRY : sort === 1 ? BROAD : FINE;
    const r = (low ? 0.24 : 0.06 + 0.13 * rnd()) * (1 + 0.035 * d), a0 = rnd() * TAU, lx = Math.cos(a0) * 0.45, lz = Math.sin(a0) * 0.45, out = 0.35 + 0.5 * rnd(), h0 = top * (low ? 0.62 : 0.82 + 0.42 * rnd()), col0 = Math.floor(rnd() * cols.length), count = low ? LOW[ring] : (17 + Math.floor(17 * rnd())) * FEWER[ring];
    for (let j = 0; j < count; j++) {
      const a = rnd() * TAU, ca = Math.cos(a), sa = Math.sin(a), q = Math.sqrt(rnd()), ax = ca * q * out + lx, az = sa * q * out + lz;
      const w = (sort === 1 ? 0.0065 + 0.0055 * rnd() : 0.003 + 0.003 * rnd()) * BROADER[ring], h = h0 * (0.62 + 0.5 * rnd());
      blade(l, ca * q * r, sa * q * r, h, w, Math.atan2(az, ax) + (rnd() - 0.5) * 0.9, sort === 2 ? 0.15 + 0.3 * rnd() : 0.25 + 0.65 * rnd(), 0.10 + 0.42 * q * out + 0.16 * rnd(), cols[(col0 + (rnd() < 0.35 ? 1 : 0)) % cols.length], top, LAKE + 0.03);
    }
  }
  // ---- Sedge on the bank and reeds in the shallows, in clumps with water between them
  const reedsFrom = blades[1].n;
  for (let i = 0; i < 190; i++) {
    const x = (rnd() * 2 - 1) * 21, s = shoreAt(x), wet = rnd() < 0.6, thick = noiseAt(x * 0.42 + 3.3, 8.1);
    if (thick < 0.42 || (x > -11.6 && x < -4.9)) continue;                         // (the pier has its place there)
    const z = -s * (wet ? 0.985 + 0.055 * rnd() : 0.945 + 0.045 * rnd()), r = 0.14 + 0.52 * rnd() * rnd(), tall = wet ? 0.75 + 0.95 * rnd() : 0.5 + 0.35 * rnd(), n = 20 + Math.floor(40 * rnd()), a0 = rnd() * TAU;
    tuft(x, z);
    for (let j = 0; j < n; j++) {
      const a = rnd() * TAU, q = Math.sqrt(rnd()), dx = Math.cos(a) * q * r * 1.5, dz = Math.sin(a) * q * r, px = x + dx, pz = z + dz, h = tall * (0.45 + 0.65 * rnd()) * (1.12 - 0.62 * q * q);
      blade(blades[1], dx, dz, h, 0.009 + 0.010 * rnd(), rnd() < 0.7 ? a : a0, wet ? 0.12 + 0.5 * rnd() * rnd() : 0.5 + 0.5 * rnd(), wet ? 0.04 + 0.42 * q * q * (0.4 + 0.6 * rnd()) + 0.05 * rnd() : 0.25 + 0.5 * q, rnd() < 0.26 ? DRY[Math.floor(rnd() * 3)] : BROAD[Math.floor(rnd() * 6)], tall * 0.62, LAKE - 0.5);
      if (wet && rnd() < 0.10 && heads.n < 2000) {
        stand(heads, px, groundAt(px, pz), pz); put(heads, 'aHow', h * 1.12 / TALL, 0.004 / WIDE, turn(a), 0.35 * rnd()); put(heads, 'aWho', 0.08 + 0.12 * rnd(), 12.5 / 16, tall * 0.5 / TALL, rnd());
        put(heads, 'aHead', rnd() < 0.5 ? 0.5 / 5 : 2.5 / 5, 0.24, 0.55 + 0.4 * rnd(), 0.35 * rnd()); heads.n++;
      }
    }
  }
  const reeds: [number, number] = [reedsFrom, heads.n];
  // ---- Seed heads: they stand over the grass, in patches
  for (let i = 0; i < 16500 && heads.n < 11500; i++) {
    const d = 4.2 + 21 * Math.pow(rnd(), 1.15), x = across(d), z = -d;
    lieAt(x, z, lie);
    const p = noiseAt(x * 0.38 + 17, z * 0.38 + 53);
    if (rnd() > lie.c * smooth(0.36, 0.74, p) * 0.9 + 0.03 * lie.c || lie.h < 0.12) continue;
    const y = groundAt(x, z), kind = Math.min(4, Math.floor(5 * noiseAt(x * 0.6 + 5, z * 0.6 + 8) + rnd() * 1.6 - 0.8 + 0.0)), h = lie.h * (1.12 + 0.55 * rnd()) + 0.06;
    if (y < LAKE + 0.05) continue;
    stand(heads, x, y, z); put(heads, 'aHow', h / TALL, (0.0022 + 0.0012 * rnd()) / WIDE, rnd(), 0.06 + 0.34 * rnd()); put(heads, 'aWho', 0.05 + 0.22 * rnd(), rnd() < 0.6 ? 14.5 / 16 : 13.5 / 16, lie.h / TALL, rnd());
    put(heads, 'aHead', (Math.max(0, kind) + 0.5) / 5, 0.09 + 0.10 * rnd(), rnd(), rnd()); heads.n++;
  }
  // ---- The flowers, in drifts of one kind each, and strays
  const flower = function (kind: number, x: number, z: number, early: number): void {
    const l = flowers[kind];
    lieAt(x, z, lie);
    if (l.n * 3 >= l.foot.length || rnd() > lie.c * 1.2 || lie.h < 0.07) return;
    const y = groundAt(x, z);
    if (y < LAKE + 0.06) return;
    const h = (lie.h * (0.92 + 0.42 * rnd()) + 0.05) * [0.92, 1.08, 0.9, 1][kind], size = [0.030, 0.034, 0.026, 0.042][kind] * (0.75 + 0.5 * rnd());
    const a = rnd() * TAU, near = 0.45 + 0.5 * rnd(), tx = Math.cos(a) * 0.75 * rnd(), tz = Math.sin(a) * 0.75 * rnd() + near;     // it looks up, and a little to where there is room: every way, but oftener to us
    stand(l, x, y, z); put(l, 'aHow', h / TALL, 0.0026 / WIDE, rnd(), 0.15 + 0.4 * rnd()); put(l, 'aWho', 0.05 + 0.24 * rnd(), rnd() < 0.7 ? 14.5 / 16 : 8.5 / 16, lie.h / TALL, rnd());
    put(l, 'aHead', size / 0.08, tx * 0.35 + 0.5, tz * 0.35 + 0.5, early); l.n++;
  };
  for (let i = 0; i < 200; i++) {
    const d = 4.6 + 19.5 * Math.pow(rnd(), 0.85), x = (rnd() * 2 - 1) * (0.85 * d + 1), z = -d, q = rnd(), kind = q < 0.24 ? 0 : q < 0.66 ? 1 : q < 0.90 ? 2 : 3;
    const rx = 0.5 + 1.7 * rnd(), rz = 0.35 + 1.0 * rnd(), n = Math.floor((22 + 70 * rnd()) * (kind === 3 ? 0.45 : 1));
    for (let j = 0; j < n; j++) { const a = rnd() * TAU, r = Math.pow(rnd(), 0.75); flower(rnd() < 0.93 ? kind : Math.floor(rnd() * 3), x + Math.cos(a) * r * rx, z + Math.sin(a) * r * rz, rnd()); }
  }
  for (let i = 0; i < 1300; i++) { const d = 4.2 + 20 * rnd(); flower(Math.floor(rnd() * 3), across(d), -d, rnd()); }
  // ---- Rosettes of broad leaves, where the grass is short: along the path, before the house
  for (let i = 0; i < 1500; i++) {
    const d = 3 + 17 * rnd(), path = rnd() < 0.55, z = -d, x = path ? pathMid(z) + (rnd() < 0.5 ? -1 : 1) * (0.34 + 0.9 * rnd()) : across(d), l = flowers[4];
    lieAt(x, z, lie);
    if (lie.h > 0.24 || lie.c < 0.10 || d > PATH_END || noiseAt(x * 1.3 + 9, z * 1.3 + 60) < 0.52) continue;
    stand(l, x, groundAt(x, z), z); put(l, 'aHow', (0.02 + 0.03 * rnd()) / TALL, 0.002 / WIDE, rnd(), 0.2); put(l, 'aWho', 0.1, 14.5 / 16, 0.5 * lie.h / TALL, rnd()); put(l, 'aHead', 0, 0.5, 0.5, 0); l.n++;
  }
  return { blades, heads, flowers, reeds };
}

/** Every plant's foot, one row each: x, y, z, and what it is (0..2 grass, 3 seed heads, 4..7 flowers, 8 broad leaves, 9 reeds: they alone may stand in the lake). */
export function meadow(): number[][] {
  const g = grow(), all: number[][] = [];
  g.blades.concat([g.heads], g.flowers).forEach(function (l, kind) { for (let i = 0; i < l.n; i++) all.push([l.foot[i * 3], l.foot[i * 3 + 1], l.foot[i * 3 + 2], (kind === 1 && i >= g.reeds[0]) || (kind === 3 && i < g.reeds[1]) ? 9 : kind]); });
  return all;
}

// ---------------------------------------------------------------------------
// Shaders

/** The curve of a stalk in the wind, and the light in the grass. Goes after LIT, in a vertex shader. */
const STALK = ALL_LAND + BREEZE + /* glsl */ `
attribute vec3 aFoot; attribute vec4 aHow, aWho;   // (height, width, where it leans to, how it bows), (lean, its strip in the picture, how high the grass stands round it, its own number)
float blown, bent, sheen = 1.0;                    // how hard the gust blows here now, how far the breeze has bent it (stalk() finds them); how much of the gray sky a wet blade shows
/** shadeAt() with one look: there are so many blades that no one sees the edge of a shade on one. */
float shadeOn(vec3 p) {
  vec4 q = uShadeM * vec4(p, 1.0);
  vec3 c = q.xyz / q.w * 0.5 + 0.5;
  return c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0 ? patchAt(p.xz) : patchAt(p.xz) * texture(uShade, c - vec3(0.0, 0.0, 0.0012));
}
float pixelAt(vec3 p) { return 2.0 * uTan.y * max(distance(p, uStand), 0.3) / uRes.y; }
/** The three points of the curve: the foot, b1, b2. The gust leans it over, it trembles in it, and with every beat a front of the breeze comes by and lays it over. */
void stalk(float h, float flex, out vec3 b1, out vec3 b2) {
  float t = uAir.z, k = aWho.w, g = gustAt(aFoot.xz), a = aHow.z * TAU;
  blown = g; bent = breezeAt(aFoot.xz, 0.16 * fract(k * 13.7) + 0.12 * h);   // (a tall one answers later)
  vec2 w = vec2(${BLOWS[0].toFixed(3)}, ${BLOWS[1].toFixed(3)}), f = vec2(cos(a), sin(a));
  float at = dot(aFoot.xz, w);
  float push = flex * (0.16 * uGust.y + 1.05 * g + (0.035 + 0.17 * g) * sin(t * (2.6 + 1.9 * k) + k * 40.0 - at * 1.3) + (0.20 + 0.09 * fract(k * 5.1)) * bent);
  vec2 lean = f * aWho.x * (1.0 + 0.55 * uGust.w) + w * push + vec2(-w.y, w.x) * flex * (0.02 + 0.13 * g) * sin(t * (3.7 + 2.9 * fract(k * 7.3)) + k * 91.0);
  vec3 up = unit(vec3(lean.x, 1.0, lean.y));
  float bow = aHow.w * (0.75 + 0.45 * uGust.w);
  b1 = aFoot + unit(vec3(0.35 * lean.x, 1.0, 0.35 * lean.y)) * h * 0.55;
  vec2 to = unit(vec3(lean + f * 0.12, 0.0)).xy;
  b2 = aFoot + up * h * (1.0 - 0.18 * bow) + vec3(to.x, -0.75, to.y) * bow * h * 0.34;
}
vec3 on(vec3 a, vec3 b, vec3 c, float t) { return mix(mix(a, b, t), mix(b, c, t), t); }
vec3 along(vec3 a, vec3 b, vec3 c, float t) { return unit(mix(b - a, c - b, t)); }
/**
 * The light on a thing in the meadow at p, as two parts, so that its picture can be laid over it at the pixel: how much of its own colour
 * comes back (much), and what shines on it (more). under: how far below the top of the grass it is (m); thin, through: how
 * much light comes through it and in which colour. The low sun comes from before us, through the grass that stands there.
 */
void meadowLight(vec3 p, vec3 n, float rough, float under, float thin, vec3 through, out vec3 much, out vec3 more) {
  vec3 v = eyeWay(p), s = sunWay();
  float wet = uGust.w, open = exp(-max(under, 0.0) * 7.0), ao = mix(0.30, 0.10, uSky.x) + mix(0.90, 0.90, uSky.x) * open;
  vec3 sun = uSunC * uSunAt.z * 2.6 * exp(-max(under, 0.0) * 9.0) * shadeOn(p);
  float ns = dot(n, s), nv = clamp(dot(n, v), 0.02, 1.0), to = clamp(dot(-v, s), 0.0, 1.0), to2 = to * to;
  much = skyLight(n) * ao + sun * max(ns, 0.0);
  much += thin * through * (sun * (0.25 + 0.60 * max(-ns, 0.0) + 0.55 * to2 * to2 * to2) + skyLight(-n) * 0.40 * ao);
  much *= 1.0 + 0.26 * bent * open;                      // (a blade laid over shows its pale side: so one sees the wind run)
  much *= mix(1.0, 0.70, wet) * mix(1.8, 1.0, uSky.x);   // (the eye opens to the gloom of the storm)
  rough = mix(rough, 0.28, 0.75 * wet);
  vec3 h = unit(s + v);
  float edge = 0.04 + (1.0 - rough) * 0.6 * edgeOn(nv, 5.0), a = max(rough * rough, 0.02);
  more = skyLight(reflect(-v, n)) * edge * ao * mix(0.6, 1.0, wet) + sun * max(ns, 0.0) * min(ggx(max(dot(n, h), 0.0), a), 12.0) * (0.04 + 0.96 * edgeOn(dot(h, v), 5.0)) * 0.25;
  // rain on every blade: the gray sky lies on the meadow, and where a gust lays the grass over it shines, a wave that runs
  more += sheen * wet * (1.0 - uSky.x) * open * (uHaze * 0.8 + uZenith * 0.5) * (0.15 + 0.75 * blown * blown) * (0.45 + 0.55 * abs(n.y));
  // the air between, and the cloud we rise into
  float d = distance(p, uStand), air = exp(-d * mix(0.0016, 0.0075, uAir.x)), up = smoothstep(0.10, 0.55, uAloft.x);
  much *= air * (1.0 - up);
  more = mix(mix(uHaze * mix(0.62, 0.9, uSky.x) + uBolt.z * 0.06, more, air), vec3(0.10, 0.12, 0.15), up);
}
/** The land's own tint in this hour, over a green from a photograph: lum 1. */
vec3 hourTint(float k) { return mix(vec3(1.0), uLand / max(lum(uLand), 1e-4) * vec3(1.35, 0.80, 1.9), k); }
`;

const BLADE_VS = /* glsl */ `
varying vec2 vT; varying vec3 vMuch, vMore; varying vec2 vPick;   // (its strip, how small it is drawn)
void main() {
  float t = position.y, h = aHow.x * ${TALL.toFixed(2)}, k = aWho.w;
  vec3 b1, b2; stalk(h, 1.0, b1, b2);
  vec3 p = on(aFoot, b1, b2, t), T = along(aFoot, b1, b2, t), v = unit(uStand - p);
  // its flat side faces where it leans; seen edge on it turns a little to us, and it is never thinner than a pixel
  float a = aHow.z * TAU + (k - 0.5) * 1.6, px = pixelAt(p);
  vec3 s0 = vec3(-sin(a), 0.0, cos(a)), sv = unit(cross(T, v));
  vec3 S = unit(mix(s0 * (dot(s0, sv) < 0.0 ? -1.0 : 1.0), sv, 0.55));
  float w0 = aHow.y * ${WIDE.toFixed(3)} * 0.5, taper = (1.0 - t * t * t) * (0.7 + 0.3 * smoothstep(0.0, 0.25, t)), w = max(w0 * taper, px * (t > 0.99 ? 0.12 : mix(0.55, 0.72, smoothstep(11.0, 17.0, -aFoot.z))));
  vec3 n = unit(cross(S, T));
  if (dot(n, v) < 0.0) n = -n;
  n = unit(n + S * position.x * 0.55);
  p += S * position.x * w;
  float far = smoothstep(9.0, 24.0, distance(p, uStand)), under = aWho.z * ${TALL.toFixed(2)} * (0.86 + 0.28 * fract(k * 5.7)) - (p.y - aFoot.y);
  meadowLight(p, n, 0.55, under, 0.85, vec3(0.92, 1.22, 0.38), vMuch, vMore);
  // no two alike, and the root darker and paler than the tip
  vec3 own = mix(vec3(1.10, 0.98, 0.66), vec3(0.80, 1.02, 0.84), fract(k * 3.31)) * mix(0.78 + 0.44 * fract(k * 9.17), 1.0, 0.5 * far);
  float dry = step(9.9 / 16.0, aWho.y) * step(aWho.y, 12.9 / 16.0);
  float reed = step(0.0085, w0 * 2.0) * step(1.0, step(9.0, distance(aFoot.xz, vec2(0.0))) * smoothstep(0.93, 0.95, -aFoot.z / shoreAt(aFoot.x)));   // (what stands at the water is a duller green)
  own = mix(own * mix(vec3(0.88, 1.06, 0.56), vec3(0.74, 0.88, 0.52), reed) * hourTint(0.35), own * vec3(1.02, 0.95, 0.72), dry);
  vMuch *= own * mix(0.55, 1.12, t);
  vT = vec2(position.x, t); vPick = vec2(aWho.y, clamp(log2(26.0 * px / max(2.0 * w, 1e-5)), 0.0, 3.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
/** In the storm a colour is little more than its gray. (A blade seen edge on is thinner than a pixel.) */
const GRAYED = /* glsl */ `
vec3 sane(vec3 c) { return clamp(c, 0.0, 24.0); }
vec3 grayed(vec3 c) { return mix(c, lum(c) * vec3(0.90, 1.0, 1.10), 0.62 * uSky.z); }
`;
const BLADE_FS = GRAYED + /* glsl */ `
uniform sampler2D uBlades;
varying vec2 vT; varying vec3 vMuch, vMore; varying vec2 vPick;
void main() {
  vec3 c = textureLod(uBlades, vec2(vPick.x + vT.x * 0.40 / 16.0, 0.03 + 0.94 * vT.y), vPick.y).rgb;
  gl_FragColor = vec4(sane(grayed(c) * vMuch * (1.0 - 0.16 * (1.0 - min(abs(vT.x), 1.0))) + vMore), 1.0);
}`;

// Seed heads: a stalk, and at its end the photographed head, twice, crosswise. aHead: which one, how long (m / 0.5), how
// it is turned, how much it hangs. position: across, along, and what it is: 0 the stalk, 1 and 2 the head's two leaves
const HEAD_VS = /* glsl */ `
attribute vec4 aHead;
varying vec2 vT; varying vec3 vMuch, vMore; varying vec3 vPick;
void main() {
  float t = position.y, h = aHow.x * ${TALL.toFixed(2)}, k = aWho.w, part = position.z;
  vec3 b1, b2; stalk(h, 0.62, b1, b2);
  vec3 end = along(aFoot, b1, b2, 1.0), p, T;
  float size = aHead.y * 0.5 * 2.0;
  if (part < 0.5) { p = on(aFoot, b1, b2, t); T = along(aFoot, b1, b2, t); }
  else {   // the head goes on where the stalk ends, and hangs with its own weight
    vec3 c1 = b2 + end * size * 0.5, c2 = b2 + end * size * 0.8 + vec3(end.x * 0.4, -0.30 * aHead.w * aHead.w - 0.15 * uGust.w, end.z * 0.4) * size;
    p = on(b2 - end * size * 0.12, c1, c2, t); T = along(b2, c1, c2, t);
  }
  vec3 v = unit(uStand - p), sv = unit(cross(T, v)), n;
  float px = pixelAt(p), a = aHead.z * TAU + part * 1.57;
  vec3 S = sv, s0 = unit(vec3(cos(a), 0.0, sin(a)));
  if (part > 0.5) S = unit(mix(s0 * (dot(s0, sv) < 0.0 ? -1.0 : 1.0), sv, 0.45));
  float w = part < 0.5 ? max(aHow.y * ${WIDE.toFixed(3)} * 0.5, 0.42 * px) : size * 0.19;
  n = unit(cross(S, T));
  if (dot(n, v) < 0.0) n = -n;
  p += S * position.x * w;
  float under = aWho.z * ${TALL.toFixed(2)} - (p.y - aFoot.y);
  meadowLight(p, n, 0.7, under, part < 0.5 ? 0.35 : 0.62, vec3(1.15, 1.08, 0.72), vMuch, vMore);
  float rust = step(0.5, aHead.x * 5.0 - 1.9) * step(aHead.x * 5.0, 2.9) * step(size, 0.21) * step(fract(k * 4.9), 0.34);   // (one kind is sorrel, red with seed)
  vMuch *= (0.50 + 0.45 * fract(k * 9.17)) * mix(vec3(1.0), vec3(0.95, 0.56, 0.42), rust) * mix(vec3(1.08, 0.94, 0.66), vec3(0.98, 0.90, 0.80), fract(k * 3.7));
  vT = vec2(position.x, t); vPick = vec3(part, part < 0.5 ? aWho.y : (floor(aHead.x * 5.0) + 0.5) * 96.0 / 1024.0, clamp(log2(26.0 * px / max(2.0 * w, 1e-5)), 0.0, 3.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const HEAD_FS = GRAYED + /* glsl */ `
uniform sampler2D uBlades, uMeadow;
varying vec2 vT; varying vec3 vMuch, vMore; varying vec3 vPick;
void main() {
  if (vPick.x < 0.5) { gl_FragColor = vec4(sane(grayed(textureLod(uBlades, vec2(vPick.y + vT.x * 0.35 / 16.0, 0.03 + 0.94 * vT.y), vPick.z).rgb) * vMuch + vMore), 1.0); return; }
  vec4 c = texture2D(uMeadow, vec2(vPick.y + vT.x * 45.0 / 1024.0, 0.996 - 0.492 * vT.y));
  gl_FragColor = vec4(sane(grayed(c.rgb) * vMuch + vMore), clamp(c.a * 1.25, 0.0, 1.0));
}`;

// A flower. aHead: how big (radius / 0.08), where it looks (x and z, 0.5 is straight up), how early it opens. position and
// aPart: 0 the stalk (across, along), 1 a leaf (across, along, which), 2 a petal (how far out, where round, its petal's own middle)
/** How far the day must be for the first flowers to come up, and how long after them the last. (One in ten braves the storm, closed.) */
const FIRST = 0.18, SPREAD = 0.44;
const FLOWER_VS = /* glsl */ `
attribute vec4 aHead; attribute float aPart;
uniform vec4 uKind;    // which picture; how big its leaves; how flat it opens; which leaf
varying vec2 vT; varying vec3 vMuch, vMore; varying vec4 vPick;
void main() {
  float day = uSky.x, k = aWho.w, come = smoothstep(0.0, 0.16, day - ${FIRST} - ${SPREAD} * aHead.w + 0.55 * step(aHead.w, 0.10)), open = smoothstep(0.0, 0.20, day - 0.21 - 0.20 * fract(k * 6.7) - 0.05 * aHead.w);
  float t = position.y, h = aHow.x * ${TALL.toFixed(2)} * mix(0.15, 1.0, come), under;
  vec3 b1, b2; stalk(h, 0.75, b1, b2);
  vec3 p, n, T, v, tone = vec3(1.25, 1.15, 0.5); float thin = 0.3, px;
  if (aPart < 0.5) {
    p = on(aFoot, b1, b2, t); T = along(aFoot, b1, b2, t); v = unit(uStand - p); px = pixelAt(p);
    vec3 S = unit(cross(T, v)); n = unit(v + S * position.x * 0.8);
    p += S * position.x * max(aHow.y * ${WIDE.toFixed(3)} * 0.5, 0.42 * px);
    vPick = vec4(0.0, aWho.y, 2.0, 0.0);
  } else if (aPart < 1.5) {
    float s = position.z, at = min(0.12 + 0.24 * s + 0.12 * fract(k * 5.3), 0.6), a = (k * 7.0 + s * 0.38) * TAU, len = mix(0.075, 0.13, fract(k * 11.0 + s * 0.37)) * uKind.y;
    vec2 f = vec2(cos(a), sin(a));
    float rise = mix(0.25, 1.0, fract(k * 17.0 + s * 0.61));
    vec3 q = on(aFoot, b1, b2, at), out_ = vec3(f.x, rise, f.y), S = vec3(-f.y, 0.0, f.x);
    T = unit(vec3(f.x, rise - 1.3 * t, f.y)); p = q + len * (out_ * t - vec3(0.0, 0.65 * t * t, 0.0));
    n = unit(cross(S, T)); v = unit(uStand - p); if (dot(n, v) < 0.0) n = -n;
    p += S * position.x * len * 0.20 + vec3(0.0, abs(position.x) * len * 0.07, 0.0); n = unit(n + S * position.x * 0.4); thin = 0.8;
    vPick = vec4(1.0, 0.0, 0.0, 0.0);
  } else {
    // the head: every petal bends for itself, from a bud that stands upright to an open bowl
    vec2 look = (aHead.yz - 0.5) / 0.35;
    vec3 up = unit(mix(along(aFoot, b1, b2, 1.0), unit(vec3(look.x, 0.85, look.y)), 0.85)), ex = unit(cross(up, vec3(0.31, 0.12, 0.94))), ez = cross(ex, up);
    float R = aHead.x * 0.08 * mix(0.15, 1.0, come), r = position.x, mid = position.z, own = fract(sin(mid * 91.7 + k * 57.0) * 437.5), a = mid + (position.y - mid) * mix(0.42, 1.0, open) + k * TAU;
    float lift = mix(1.38, uKind.z + 0.42 * (own - 0.45), open), curl = mix(-0.25, 0.55 * own - 0.15, open), body = min(r, 0.26), blade = max(r - 0.26, 0.0);
    float fly = lift + curl * blade * 1.3;
    vec3 way = ex * cos(a) + ez * sin(a);
    p = b2 + up * 0.10 * R + R * (way * (body * mix(0.5, 1.0, open) + blade * cos(fly)) + up * (blade * sin(fly) + 0.09 * (1.0 - r / 0.26) * step(r, 0.26)));
    n = unit(up * cos(fly) - way * sin(fly)); v = unit(uStand - p);
    if (dot(n, v) < 0.0) n = -n;
    thin = 0.62; tone = vec3(1.08, 1.03, 0.92);
    vPick = vec4(2.0, open, r, k);
    T = up;
  }
  under = aWho.z * ${TALL.toFixed(2)} * 0.9 - (p.y - aFoot.y);
  sheen = 0.22;                                          // (a broad leaf lies open to all of it)
  meadowLight(p, n, 0.6, under, thin, tone, vMuch, vMore);
  if (aPart < 1.5) vMuch *= vec3(0.80, 1.0, 0.55) * hourTint(0.3) * mix(1.0, 0.35 + 0.65 * t, step(0.5, aPart));
  vT = aPart > 1.5 ? vec2(cos(position.y), sin(position.y)) * position.x : vec2(position.x, t);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FLOWER_FS = GRAYED + /* glsl */ `
uniform sampler2D uBlades, uMeadow;
uniform vec4 uKind;
varying vec2 vT; varying vec3 vMuch, vMore; varying vec4 vPick;
void main() {
  vec4 c;
  if (vPick.x < 0.5) c = vec4(textureLod(uBlades, vec2(vPick.y + vT.x * 0.35 / 16.0, 0.03 + 0.94 * vT.y), vPick.z).rgb, 1.0);
  else if (vPick.x < 1.5) c = texture2D(uMeadow, vec2((480.0 + 112.0 * (uKind.w + 0.5) + vT.x * 54.0) / 1024.0, 0.996 - 0.492 * vT.y));
  else {
    c = texture2D(uMeadow, vec2((uKind.x + 0.5) * 0.25, 0.25) + vec2(vT.x, vT.y * 2.0) * 0.1225);
    float l = lum(c.rgb), petal = smoothstep(0.30, 0.40, vPick.z);
    if (uKind.x < 0.5) c.rgb = mix(c.rgb, uColB / max(lum(uColB), 0.05) * l, 0.38 * petal);                  // the pink ones lean to the palette
    else if (uKind.x < 1.5) c.rgb = mix(c.rgb * vec3(1.35, 1.25, 0.5), mix(vec3(1.0, 0.98, 0.93), uGlow, 0.13) * min(l * 2.5, 0.92), petal * step(0.16, vPick.w));   // daisies, and one in six as it was photographed
    c.rgb *= mix(vec3(0.75, 0.9, 0.55), vec3(1.0), 0.25 + 0.75 * vPick.y);                                   // a bud is greener
  }
  gl_FragColor = vec4(sane(grayed(c.rgb) * vMuch + vMore), clamp((c.a - 0.12) * 1.5, 0.0, 1.0));
}`;

/** A ribbon: `bends` pieces and a point. (across, along) as x and y, `z` as it is. */
function ribbon(bends: number, z: number, from: number, pos: number[], idx: number[], pointed: boolean): number {
  const rows = pointed ? bends : bends + 1;
  for (let i = 0; i < rows; i++) pos.push(-1, i / bends, z, 1, i / bends, z);
  for (let i = 0; i + 1 < rows; i++) { const a = from + i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  if (pointed) { const a = from + (rows - 1) * 2; pos.push(0, 1, z); idx.push(a, a + 1, a + 2); }
  return from + rows * 2 + (pointed ? 1 : 0);
}
/** A piece of the meadow: what stands in it, as one thing to draw, and where: a box, and in it the wedge between two directions from the house (left, right). */
interface Plot { it: THREE.Mesh; x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; left: number; right: number; out: Uint32Array | null }
/** How many plots lie side by side, how far to each side they reach (x for one metre away from the house and two more). */
const ACROSS = 6, ASIDE = 1.1;
/**
 * Sorts a lot into plots, the near ones first (what is behind them is then not drawn), each a strip between two distances
 * (`far`: where they end) and two directions. `draw` makes the thing to draw of one: its shape and what it is made of.
 * In a plot of flowers the early ones come first, and Plot.out says how many are as early as that (0..255).
 */
function plots(l: Lot, far: number[], columns: number, early: boolean, draw: (strip: number, g: THREE.InstancedBufferGeometry) => THREE.Mesh): Plot[] {
  const n = (far.length + 1) * columns, E = early ? 256 : 1, which = new Uint32Array(l.n), count = new Uint32Array(n * E + 1), all: Plot[] = [];
  for (let i = 0; i < l.n; i++) {
    const x = l.foot[i * 3], d = -l.foot[i * 3 + 2];
    let s = 0;
    while (s < far.length && d >= far[s]) s++;
    which[i] = (s * columns + Math.max(0, Math.min(columns - 1, Math.floor((x / (d + 2) / ASIDE + 1) / 2 * columns)))) * E + (early ? l.more.aHead[i * 4 + 3] : 0);
    count[which[i] + 1]++;
  }
  for (let c = 0; c < n * E; c++) count[c + 1] += count[c];
  const to = count.slice(), foot = new Float32Array(l.n * 3), names = Object.keys(l.more), from = names.map(function (k) { return new Uint32Array(l.more[k].buffer); }), more = names.map(function () { return new Uint32Array(l.n); });
  const box = Array.from({ length: n }, function () { return [99, -99, 99, -99, 99, -99, -99]; });
  for (let i = 0; i < l.n; i++) {
    const j = to[which[i]]++, b = box[Math.floor(which[i] / E)];
    for (let k = 0; k < 3; k++) { const v = foot[j * 3 + k] = l.foot[i * 3 + k]; if (v < b[k * 2]) b[k * 2] = v; if (v > b[k * 2 + 1]) b[k * 2 + 1] = v; }
    b[6] = Math.max(b[6], l.foot[i * 3 + 1] + l.more.aHow[i * 4] / 255 * TALL);
    for (let k = 0; k < names.length; k++) more[k][j] = from[k][i];
  }
  for (let c = 0; c < n; c++) {
    const a = count[c * E], z = count[(c + 1) * E], b = box[c];
    if (a === z) continue;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot.subarray(a * 3, z * 3), 3));
    names.forEach(function (k, i) { g.setAttribute(k, new THREE.InstancedBufferAttribute(new Uint8Array(more[i].buffer, a * 4, (z - a) * 4), 4, true)); });
    g.instanceCount = z - a;
    // (the wind lays a stalk over; a seed head goes on where its stalk ends)
    const col = c % columns, edge = function (k: number): number { return (k / columns * 2 - 1) * ASIDE; };
    all.push({ it: draw(Math.floor(c / columns), g), left: col ? edge(col) : -99, right: col < columns - 1 ? edge(col + 1) : 99, x0: b[0] - 0.4, x1: b[1] + 0.8, y0: b[2] - 0.05, y1: b[6] + (l.more.aHead ? 0.25 : 0.03), z0: b[4] - 0.4, z1: b[5] + 0.6, out: early ? count.slice(c * E + 1, (c + 1) * E + 1).map(function (x) { return x - a; }) : null });
  }
  return all;
}
/** One shape, for all plots of a kind to share. */
class Shape {
  private pos: THREE.BufferAttribute;
  private part: THREE.BufferAttribute | null;
  private idx: THREE.BufferAttribute;
  constructor(pos: number[], idx: number[], part?: number[]) {
    this.pos = new THREE.Float32BufferAttribute(pos, 3); this.idx = new THREE.Uint16BufferAttribute(idx, 1); this.part = part ? new THREE.Float32BufferAttribute(part, 1) : null;
  }
  on(g: THREE.InstancedBufferGeometry): THREE.InstancedBufferGeometry {
    g.setAttribute('position', this.pos); if (this.part) g.setAttribute('aPart', this.part);
    g.setIndex(this.idx);
    return g;
  }
}
/** Where the petals of each head part, round its middle (as its photograph has them, y down), or how many even ones. */
const PETALS: Array<number[] | number> = [[0.90, 2.164, 3.325, 4.712, 5.95], [0.375, 0.724, 1.134, 1.588, 2.042, 2.44, 2.749, 3.133, 3.52, 3.927, 4.581, 5.05, 5.411, 5.821, 6.178], 22, 17, 0];
/** (which picture, how big its leaves, how flat it opens, which leaf); the last has leaves alone. */
const KINDS = [[0, 1, 0.30, 1], [1, 1, 0.22, 2], [2, 1, 0.45, 0], [3, 1, 0.35, 2], [0, 1.35, 0, 0]];

/** A flower's shape: its stalk, two leaves (the rosettes: seven), its petals; `fine`: before the house, each petal of eight pieces and not of two (from the room a flower is ten pixels wide). */
function flower(kind: number, fine: boolean): Shape {
  const pos: number[] = [], idx: number[] = [], part: number[] = [], P = PETALS[kind], gaps = typeof P === 'number' ? Array.from({ length: P }, function (_, j) { return j / P * TAU; }) : P;
  const R = fine ? [0, 0.26, 0.5, 0.76, 1.0] : [0, 0.45, 1.0], S = fine ? 2 : 1;
  let at = ribbon(fine ? 4 : 2, 0, 0, pos, idx, false);
  for (let j = 0; j < at; j++) part.push(0);
  for (let j = 0; j < (kind === 4 ? 7 : fine ? 2 : 1); j++) { const to = ribbon(fine ? 3 : 2, j, at, pos, idx, false); for (; at < to; at++) part.push(1); }
  gaps.forEach(function (a, j) {
    const b = j + 1 < gaps.length ? gaps[j + 1] : gaps[0] + TAU, mid = (a + b) / 2;
    for (let r = 0; r < R.length; r++) for (let s = 0; s <= S; s++) { pos.push(R[r], a + (b - a) * s / S, mid); part.push(2); }
    for (let r = 0; r + 1 < R.length; r++) for (let s = 0; s < S; s++) { const q = at + r * (S + 1) + s; idx.push(q, q + 1, q + S + 2, q, q + S + 2, q + S + 1); }
    at += R.length * (S + 1);
  });
  return new Shape(pos, idx, part);
}

/** All that grows, to draw outside: only the plots that the camera sees, and from the room only what the window shows. */
export class Growth {
  outside: THREE.Object3D[];
  private all: Plot[] = [];
  constructor(private kit: Kit, grown: Grown = grow()) {
    const own = { uBlades: { value: kit.stock.picture('blades.webp', { colour: true }) }, uMeadow: { value: kit.stock.picture('meadow.webp', { colour: true }) } };
    const blade = mat(kit, STALK + BLADE_VS, BLADE_FS, own, { side: THREE.DoubleSide }), cut = { side: THREE.DoubleSide, alphaToCoverage: true };
    grown.blades.forEach((l, i) => {
      const pos: number[] = [], idx: number[] = []; ribbon(BENDS[i], 0, 0, pos, idx, true);
      const shape = new Shape(pos, idx);
      this.all.push(...plots(l, [[4.4, 5.6, 7], [11, 14.5], [18]][i], ACROSS, false, function (_, g) { return mesh(shape.on(g), blade, 5); }));
    });
    {
      const pos: number[] = [], idx: number[] = [], head = mat(kit, STALK + HEAD_VS, HEAD_FS, own, cut);
      ribbon(3, 2, ribbon(3, 1, ribbon(4, 0, 0, pos, idx, false), pos, idx, false), pos, idx, false);
      const shape = new Shape(pos, idx);
      this.all.push(...plots(grown.heads, [12], 3, false, function (_, g) { return mesh(shape.on(g), head, 6); }));
    }
    grown.flowers.forEach((l, i) => {
      const m = mat(kit, STALK + FLOWER_VS, FLOWER_FS, Object.assign({ uKind: { value: new THREE.Vector4(...KINDS[i]) } }, own), cut), shape = [flower(i, true), flower(i, false)];
      this.all.push(...plots(l, i === 4 ? [] : [7.5], 4, i < 4, function (strip, g) { return mesh(shape[strip].on(g), m, 6); }));
    });
    this.outside = this.all.map(function (p) { return p.it; });
  }
  /** Which plots are drawn in this frame. `here`: whether there is any land to be seen. */
  update(n: Now, here: boolean): void {
    const c = this.kit.outside, o = c.position, m = c.matrixWorld.elements, th = Math.tan(c.fov * Math.PI / 360) * 1.02, tw = th * c.aspect, e = this.kit.shared.uEye.value as THREE.Vector3;
    // (the window as the room's eye sees it: how far to the side and down for each metre away; a little more, for the drops that bend the view)
    const inside = n.through > 0 && e.z > 0.3, l = (WIN[0] - e.x) / e.z - 0.05, r = (WIN[1] - e.x) / e.z + 0.05, b = (WIN[2] - e.y) / e.z - 0.03;
    const come = Math.min(255, Math.max(0.10, (c01(n.look.day) - FIRST) / SPREAD) * 255 | 0);     // (the flower's shader says the same: `come`)
    for (const p of this.all) {
      if (p.out) (p.it.geometry as THREE.InstancedBufferGeometry).instanceCount = p.out[come];
      let out = here ? 255 : 0;                         // a bit for each side that all corners so far lie beyond
      for (let i = 0; i < 8 && out; i++) {
        const Z = i & 4 ? p.z1 : p.z0, x = (i & 1 ? Math.min(p.x1, p.right * (2 - Z) + 1.4) : Math.max(p.x0, p.left * (2 - Z) - 1)) - o.x, y = (i & 2 ? p.y1 : p.y0) - o.y, z = Z - o.z;
        const far = -(m[8] * x + m[9] * y + m[10] * z), side = m[0] * x + m[1] * y + m[2] * z, up = m[4] * x + m[5] * y + m[6] * z;
        out &= (far < 0.1 ? 1 : 0) | (side < -tw * far ? 2 : 0) | (side > tw * far ? 4 : 0) | (up < -th * far ? 8 : 0) | (up > th * far ? 16 : 0)
          | (inside ? (x < l * -z ? 32 : 0) | (x > r * -z ? 64 : 0) | (y < b * -z ? 128 : 0) : 0);
      }
      p.it.visible = here && !out && !(p.out && !p.out[come]);
    }
  }
}
