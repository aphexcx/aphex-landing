// Dancing Cubes: the wall. Some thirteen thousand glossy cubes, always the same ones, tell one story (story.ts).
//
//   intro      black; one cube drops into the light, close by; then a row; the row is the logo's middle; then they are
//              everywhere
//   groove     a flight through a lattice of cubes that dance, some to the bass, some to the hats; the small logo leads,
//              and now and then it runs ahead, the cubes close behind it, and it is gone for three bars
//   breakdown  the cubes let go and float like ice in deep water, turning slowly, with light shining through them; the
//              great block with a beast in it drifts across before the logo, whose light burns on in the ice
//   build      row on row they are stacked into a wall, until it hides the sky and the logo; its light burns in the cracks
//   drop       the wall bursts, and its cubes hang in the air as the logo, as wide as the wall was
//   peak       the open space behind it: a sea of cubes in giant waves; the logo changes colour cube by cube on the bar,
//              dives under the sea, its light running on below, and comes up out of it as a phrase begins
//   outro      the waves settle into a wide floor, and rows of it are tapped softly, like a piano playing itself; the logo
//              goes down into it once, and comes up again
//
// How it is made: every cube is one instance, and every chapter is a formation: a plain function that says where cube
// i stands, how big it is, how it is turned and what it is made of. When the chapter changes, what is left between
// where a cube was and where it now belongs runs out over a few beats, each cube in its own time. So any chapter can
// follow any other at any moment, and nothing ever jumps.
//
// It began as a port of 'dancing cubes' by sclavel, shadertoy.com/view/MsdBR8, which is built on 'Raymarched
// Reflections' by Shane, shadertoy.com/view/4dt3zn: the flight through the lattice, each cube's size from the music,
// the lights at the eye and the colouring of the groove are theirs.

import * as THREE from 'three';
import { AudioFrame } from '../audio';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { LETTERS } from '../logo';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { Stock } from '../stock';
import { DancingCubesHint } from './dancing-cubes-hint';
import { ease, pageRenderer } from './kit';
import { Moment } from './logo-away';

const TAU = Math.PI * 2;
function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; } // (a NaN is 0)
function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
function sq(x: number): number { return x * x; }
/** A colour at its strongest, and never so dark that it does not carry (the shader's full()). */
function full(c: THREE.Color, out: THREE.Vector3): THREE.Vector3 {
  const m = Math.max(c.r, c.g, c.b, 0.05), l = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / m, k = clamp01((0.16 - l) / 0.84);
  return out.set(lerp(c.r / m, 1, k), lerp(c.g / m, 1, k), lerp(c.b / m, 1, k));
}
/** A push that comes with a beat and is gone before the next: up within three frames, `ph` through the beat. */
function pulse(ph: number): number { return Math.exp(-ph * 5) * (1 - Math.exp(-ph * 20)) * 1.7; }
function num(x: number | null | undefined, or: number): number { return typeof x === 'number' && isFinite(x) ? x : or; }

// ---------------------------------------------------------------------------------------------------------------
// The cubes: who stands where, in every formation
// ---------------------------------------------------------------------------------------------------------------
/** The sea and the floor are NX x NZ cubes, SP apart: that is how many cubes there are beside the logo's own. */
export const NX = 128, NZ = 96, SP = 0.5;
export const NE = NX * NZ;
/** Floats an instance: place (3), half its size, its turn (a quaternion), hue, glow, how much it is ice, its shade. */
export const STRIDE = 12;
/** The lattice reaches this far ahead of the eye; the haze is thick there. */
const FAR = 20;
/** The wall: how far, its bricks' pitch, its rows and columns. */
export const WALL_Z = -9, PITCH = 0.62, ROWS = 18, COLS = 36;
/** How big a cube of the lattice is at the least, by its band: the bass big, the mids between, the hats small and bright. */
const BODY = [0.15, 0.1, 0.05];
/** The sea's and the floor's level. */
const SEA = -2.6;
/** Where the logo hangs in the lattice and in the ice (straight ahead of the eye at rest). */
const HOME = 5.5;
/** The strips of the floor that are its keys: KEY cubes wide. */
const KEY = 4, KEYS = NX / KEY;
/** How far a breaking wave comes round over us, in radians: past the top, and down. */
const LIP = 3.6;
const BEAMS = 128, DUST = 900;
/** How many blocks of the ice have something frozen in them: the great one (the first), and two smaller ones; a part of their picture is so wide. */
export const HOLDS = 3;
const PART = 1024;
/** What the great block holds: before the first drop, and after it. */
const BEASTS = ['mammoth', 'triceratops'];
/** How much of its block a frozen body fills. */
const FILLS = 0.9;
/**
 * The great block's way through a breakdown: how far along it, then to its side (it comes from this one and leaves on the
 * other), up and towards us. It comes out of the deep, hangs beside the logo, drifts across before it, hangs on its
 * other side and goes by beside us.
 */
export const WAY: number[][] = [[-0.2, 9, -9, -19], [0, 7.6, -6.6, -16], [0.22, 5, -2.6, -10.4], [0.4, 4.1, -0.9, -7.6], [0.535, 3.3, -0.2, -6.6], [0.59, 0, 0, -6.2], [0.645, -3.3, 0.1, -5.9], [0.76, -4.1, 0.3, -5.6], [0.88, -4.3, 1.1, -4.2], [1, -4.4, 2.1, -1.2], [1.25, -4.7, 3.4, 4], [2, -5, 6, 10]];
/** Where on it the block is as a breakdown goes on (a short one has it beside us sooner, and to its end). */
export function gone(s: Story): number {
  const short = clamp01(1.2 - lengthOf(s, 32) / 160);
  return lerp(0.1 + 0.3 * short, 1 - 0.14 * short, clamp01(s.p));
}
/** How far the logo has drawn back to let it pass between us and itself, 0..1. */
function madeWay(q: number): number { return ease((q - 0.3) / 0.16) * (1 - ease((q - 0.74) / 0.14)); }
/** The share of the smaller blocks of ice that may drift across before the logo. */
const DRIFTERS = 0.3;
const GREAT = 1.45;
/** A cube's corner, from its middle, in halves of its side. */
const REACH = 1.74;
/** No giant comes nearer to the eye than this. */
const NEAREST = 5.5;
/** A place on that way at q, smooth. */
export function onTheWay(q: number, out: THREE.Vector3): THREE.Vector3 {
  const W = WAY, x = Math.max(W[0][0], Math.min(W[W.length - 1][0], q));
  let i = 0;
  while (i < W.length - 2 && x > W[i + 1][0]) i++;
  const a = W[i], b = W[i + 1], h = b[0] - a[0], u = (x - a[0]) / h, u2 = u * u, u3 = u2 * u;
  const bend = function (j: number, k: number): number { const p = W[Math.max(0, j - 1)], n = W[Math.min(W.length - 1, j + 1)]; return (n[k] - p[k]) / (n[0] - p[0]); };
  const at = function (k: number): number { return (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * h * bend(i, k) + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * h * bend(i + 1, k); };
  return out.set(at(1), at(2), at(3));
}

export interface Plan {
  rnd: Float32Array;                      // a random number a cube, 0..1
  delay: Float32Array;                    // its own time when the chapter changes, 0..1
  // the lattice: columns of cells along the flight, each a run of `len` cells that wraps
  cx: Float32Array; cy: Float32Array; k: Int16Array; start: Int16Array; len: Int16Array; fam: Uint8Array; rank: Float32Array;
  // the ice: places on rings round the logo, sizes, the axis it turns on
  ang: Float32Array; ring: Float32Array; high: Float32Array; ice: Float32Array; axis: Float32Array; lane: Uint8Array;
  // the wall: a brick's place and its turn (-1: no brick)
  turn: Float32Array; bx: Float32Array; by: Float32Array;
  // the burst: where a piece starts and where it hangs, and its size there
  sx: Float32Array; sy: Float32Array; hx: Float32Array; hy: Float32Array; hz: Float32Array; hs: Float32Array;
  // the sea
  gx: Uint8Array; gz: Uint8Array;
  // the few giants: far off in the deep, and over the horizon of the sea
  giants: number[];
  // the blocks of the ice that have something frozen in them
  holds: number[];
  // the logo's cubes: column, row and layer
  voxels: Array<[number, number, number]>;
}

/** A small seeded random source (mulberry32): the cubes are the same cubes every night. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The logo's cells: 16 of its SVG units a side, so its bars are three cubes thick; three layers deep. */
function voxels(): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let gy = -7; gy <= 7; gy++) for (let gx = -37; gx <= 37; gx++) {
    const x = 600 + gx * 16, y = 150 - gy * 16;
    const on = LETTERS.some(function (polys) { return polys.some(function (p) {
      let c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
      }
      return c;
    }); });
    if (on) for (let l = 0; l < 3; l++) out.push([gx, gy, l]);
  }
  return out;
}

export function planCubes(): Plan {
  const rnd = seeded(20270101);
  const f = function (n = 1): Float32Array { return new Float32Array(NE * n); };
  const p: Plan = {
    rnd: f(), delay: f(), cx: f(), cy: f(), k: new Int16Array(NE), start: new Int16Array(NE), len: new Int16Array(NE), fam: new Uint8Array(NE), rank: f(),
    ang: f(), ring: f(), high: f(), ice: f(), axis: f(3), lane: new Uint8Array(NE), turn: f().fill(-1), bx: f(), by: f(),
    sx: f(), sy: f(), hx: f(), hy: f(), hz: f(), hs: f(), gx: new Uint8Array(NE), gz: new Uint8Array(NE), giants: [], holds: [], voxels: voxels(),
  };
  // ---- the lattice: every column the eye can see, nearest first, until the cubes run out ----
  const cells: Array<[number, number, number, number, number, number]> = [];
  for (let cx = -24; cx < 24; cx++) for (let cy = -24; cy < 24; cy++) {
    const r = Math.hypot(cx + 0.5, (cy + 0.5) / 0.75);
    const start = Math.max(-2, Math.floor(r / 1.1 - 2.5));
    if (start > FAR - 3) continue;
    const len = Math.ceil((FAR - start) / 3) * 3; // whole families, so the colours meet where a column wraps
    for (let k = 0; k < len; k++) cells.push([cx, cy, k, start, len, r]);
  }
  // by columns from the middle out; the last ones, in the corners of the haze, go without
  cells.sort(function (a, b) { return a[5] - b[5] || a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; });
  while (cells.length > NE) { const last = cells[cells.length - 1]; while (cells.length && cells[cells.length - 1][0] === last[0] && cells[cells.length - 1][1] === last[1]) cells.pop(); }
  for (let i = 0; i < NE; i++) {
    p.rnd[i] = rnd(); p.delay[i] = rnd();
    const c = cells[i] || [0, 0, 0, 0, 0, 0]; // (len 0: it has no place in the lattice)
    p.cx[i] = c[0] + 0.5; p.cy[i] = c[1] + 0.5; p.k[i] = c[2]; p.start[i] = c[3]; p.len[i] = c[4];
    p.fam[i] = (((c[0] + c[1] + c[2] + c[3]) % 3) + 3) % 3;
    const d = Math.hypot(c[0] + 0.5, c[1] + 0.5, c[3] + c[2] + 0.5 - HOME);
    p.rank[i] = clamp01(Math.pow(clamp01((d - 1.5) / 18), 0.8) * 0.86 + 0.14 * p.rnd[i]);
    const z = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - z * z);
    p.axis[i * 3] = s * Math.cos(a); p.axis[i * 3 + 1] = z; p.axis[i * 3 + 2] = s * Math.sin(a);
  }
  // ---- the ice: a cube floats off to its own side of the logo, near its own height ----
  const order = Array.from({ length: NE }, function (_, i) { return i; });
  const az = order.map(function (i) { return p.len[i] ? Math.atan2(-(p.start[i] + p.k[i] + 0.5 - HOME), p.cx[i]) : (rnd() * 2 - 1) * Math.PI; });
  order.slice().sort(function (a, b) { return az[a] - az[b]; }).forEach(function (i, n) { p.ang[i] = (n / NE) * TAU - Math.PI + (rnd() - 0.5) * 0.1; });
  const big: number[] = [];
  for (let i = 0; i < NE; i++) {
    const h = rnd();
    p.lane[i] = Math.floor(rnd() * 3);
    p.ice[i] = h < 0.62 ? 0 : h < 0.8 ? 0.016 + 0.04 * rnd() * rnd() : h < 0.97 ? 0.1 + 0.19 * rnd() : 0.36 + 0.5 * rnd();
    for (let t = 0; t < 30; t++) {
      p.ring[i] = 2.6 + 15 * Math.sqrt(rnd());
      p.high[i] = Math.max(-8, Math.min(8, p.cy[i] * 0.5 + (rnd() - 0.5) * 7));
      // the way from the eye to the logo stays open, whatever the ring turns through it; but a few of the smaller ones drift across it
      const open = 0.75 + p.ice[i] * 1.5;
      if (p.ring[i] < 8.2 && Math.abs(p.high[i]) < open) { const off = (p.high[i] < 0 ? -1 : 1) * (open + rnd() * 1.5); if (p.ice[i] >= 0.3 || p.rnd[i] > DRIFTERS) p.high[i] = off; }
      if (p.ice[i] < 0.3) break;
      const x = p.ring[i] * Math.cos(p.ang[i]), z = p.ring[i] * Math.sin(p.ang[i]);
      if (!big.some(function (j) { return Math.hypot(x - p.ring[j] * Math.cos(p.ang[j]), p.high[i] - p.high[j], z - p.ring[j] * Math.sin(p.ang[j])) < (p.ice[i] + p.ice[j]) * 1.9; })) break;
    }
    if (p.ice[i] >= 0.3) big.push(i);
  }
  big.filter(function (_, n) { return n % 9 === 4; }).slice(0, 14).forEach(function (i, n) { // and a few giants, far off in the deep
    p.ice[i] = 1.3 + 1.5 * rnd(); p.ring[i] = 13 + 4 * rnd(); p.ang[i] = n * 2.4; p.high[i] = (n % 2 ? 1 : -1) * (2.5 + 3.5 * rnd()); p.lane[i] = 0;
    p.giants.push(i);
  });
  // the first giant has the mammoth in it, two of the big ones have a fish; those go round the logo above and below it
  p.holds = [p.giants[0]].concat(big.filter(function (i) { return p.giants.indexOf(i) < 0; }).slice(0, HOLDS - 1));
  p.holds.slice(1).forEach(function (i, n) { p.ice[i] = 0.66 - 0.06 * n; p.ring[i] = 4.7 + 0.5 * n; p.ang[i] = 2.6 + 2.7 * n; p.high[i] = n ? -1.95 : 2; p.lane[i] = 0; });
  // ---- the wall: its bricks are cubes of the ice's middle size; laid row on row, one row to the right, the next to the left ----
  const bricks = order.filter(function (i) { return p.ice[i] > 0.09 && p.ice[i] < 0.3; }).sort(function (a, b) { return p.delay[a] - p.delay[b]; }).slice(0, ROWS * COLS);
  bricks.forEach(function (i, n) {
    const row = Math.floor(n / COLS), col = n % COLS, along = (row % 2 ? COLS - 1 - col : col) / COLS;
    p.bx[i] = (col - (COLS - 1) / 2 + (row % 2 ? 0.25 : -0.25)) * PITCH;
    p.by[i] = (row - (ROWS - 1) / 2) * PITCH;
    p.turn[i] = clamp01((row + 0.12 + 0.8 * along + 0.16 * (rnd() - 0.5)) / ROWS);
  });
  // ---- the burst: a piece hangs anywhere but before the letters ----
  for (let i = 0; i < NE; i++) {
    const brick = p.turn[i] >= 0;
    p.sx[i] = brick ? p.bx[i] : (rnd() - 0.5) * COLS * PITCH;
    p.sy[i] = brick ? p.by[i] : (rnd() - 0.5) * ROWS * PITCH;
    const z = brick ? -3 - 17 * rnd() : -2.2 - 24 * Math.pow(rnd(), 0.7);
    let u = p.sx[i] / (COLS * PITCH * 0.5) * 1.05 + (rnd() - 0.5) * 0.5, v = p.sy[i] / (ROWS * PITCH * 0.5) * 0.62 + (rnd() - 0.5) * 0.3;
    if (z > -10.5) { const keep = 0.3 + (brick ? 0.1 : 0.03); if (Math.abs(v) < keep) v = (v < 0 ? -1 : 1) * (keep + 0.3 * rnd()); }
    if (Math.abs(u) > 1.15) u = 1.15 * Math.sign(u) * (0.6 + 0.4 * rnd());
    p.hx[i] = u * 0.95 * -z; p.hy[i] = v * -z; p.hz[i] = z;
    p.hs[i] = brick ? 0.16 + 0.13 * rnd() : 0.018 + 0.09 * Math.pow(rnd(), 3);
  }
  // some of the bricks fly by the eye
  bricks.filter(function (_, n) { return n % 13 === 5; }).forEach(function (i) {
    const a = rnd() * TAU, r = 1.1 + 1.6 * rnd();
    p.hx[i] = r * 1.5 * Math.cos(a); p.hy[i] = r * Math.sin(a); p.hz[i] = 3.5;
  });
  // ---- the sea: what hangs to the left falls to the left ----
  order.slice().sort(function (a, b) { return p.hx[a] - p.hx[b]; }).forEach(function (i, n) { p.gx[i] = Math.floor(n / NZ); });
  const byColumn: number[][] = Array.from({ length: NX }, function () { return []; });
  for (let i = 0; i < NE; i++) byColumn[p.gx[i]].push(i);
  byColumn.forEach(function (c) { c.sort(function (a, b) { return p.hz[a] - p.hz[b]; }).forEach(function (i, n) { p.gz[i] = n; }); });
  // the giants leave the sea; their places in it are the ones farthest out, where nobody misses them
  p.giants.forEach(function (i, n) {
    const j = byColumn[n % 2 ? NX - 1 : 0][n], gx = p.gx[i], gz = p.gz[i];
    p.gx[i] = p.gx[j]; p.gz[i] = p.gz[j]; p.gx[j] = gx; p.gz[j] = gz;
  });
  return p;
}

// ---------------------------------------------------------------------------------------------------------------
// The picture's settings, chapter by chapter
// ---------------------------------------------------------------------------------------------------------------
/** The camera, the logo's place and the light: one number each, so that all of it eases alike. */
export interface Pose {
  x: number; y: number; z: number; yaw: number; pitch: number; roll: number; fov: number;
  /** The logo, as the eye sees it: right, up, ahead, its width, how it is turned. */
  lx: number; ly: number; ld: number; lw: number; lyaw: number; ltilt: number;
  /** Lights: from the sky, at the eye, from the logo; how the logo and the edges of the cubes glow. */
  sun: number; lamp: number; back: number; lit: number; edge: number;
  /** The air: the haze behind the logo, deep water, a horizon, stars, where the haze begins and ends. */
  haze: number; water: number; horizon: number; stars: number; fogA: number; fogB: number;
  /** The light in the wall's cracks; how much the ground is a field (its sides dark); the page's bloom. */
  crack: number; field: number; bloom: number;
  /** All of the air's light; the halo round the letters. */
  air: number; halo: number;
  /** The lamps over the first cube; how far the sky's light comes from straight above. */
  studio: number; above: number;
  /** The beams of light, each kind by its own measure: over the first cube, out of the cracks, through the burst, over the keys. */
  cone: number; blades: number; rays: number; keys: number;
  /** The dust in the light; how the picture shakes; how much the kick moves the logo, and how much the bar's light that runs through it shows. */
  dust: number; shake: number; beat: number; sweep: number;
  /**
   * How far a long chapter has come on its way, 0..1, so that its end is a place its beginning was not: down into the
   * deep (the breakdown), out of the narrow corridor into a wide hall (the groove), towards the dawn (the peak), from
   * the wide floor to a causeway in the dark (the outro).
   */
  deep: number; hall: number; dawn: number; path: number;
  /** How far the logo has run ahead, the cubes closed behind it; how far it is down under the sea or the floor. */
  lost: number; under: number;
}
const REST: Pose = {
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 53.13, lx: 0, ly: 0, ld: HOME, lw: 3, lyaw: 0, ltilt: 0,
  sun: 0.25, lamp: 1, back: 1, lit: 1, edge: 1, haze: 1, water: 0, horizon: 0, stars: 0, fogA: 1, fogB: FAR + 1, crack: 0, field: 0, bloom: 0.8, air: 1, halo: 1, studio: 0, above: 0,
  cone: 0, blades: 0, rays: 0, keys: 0, dust: 1, shake: 0, beat: 1, sweep: 1, deep: 0, hall: 0, dawn: 0, path: 0, lost: 0, under: 0,
};
const KEYS_OF = Object.keys(REST) as Array<keyof Pose>;
const AHEAD: Pose = Object.assign({}, REST), FLIGHT: Story = Object.assign({}, STORY_AT_REST), LOOKING = ['x', 'y', 'yaw', 'pitch', 'roll', 'fov'] as const;
/** So far the logo runs ahead of us into the lattice when the cubes close behind it. */
const AHEAD_BY = 7.5;
/** In a long intro the lattice is whole after so many beats. */
const FILLED = 96;

/** How long this chapter is in beats, as far as it is known. */
export function lengthOf(s: Story, or: number): number {
  if (s.beatsLeft !== null && isFinite(s.beatsLeft)) return Math.max(1, s.beatsIn + s.beatsLeft);
  return s.p > 0.02 && s.p < 1 ? Math.max(1, s.beatsIn / s.p) : Math.max(or, s.beatsIn);
}
/** The intro's steps in beats: one cube until `row`, a row until `all`, the letters until `out`, then everywhere. */
export function introSteps(s: Story): { row: number; all: number; out: number; end: number } {
  const n = lengthOf(s, 16);
  return { row: Math.min(8, n * 0.3), all: Math.min(18, n * 0.5), out: Math.min(32, n * 0.7), end: n };
}
/** How much of the lattice has come in an intro, 0..1. */
export function introFill(s: Story): number {
  const t = introSteps(s);
  return clamp01((s.beatsIn - lerp(t.all, t.out, 0.5)) / Math.max(1, Math.min(FILLED, t.end) - 1 - lerp(t.all, t.out, 0.5)));
}
/** How much of the wall is laid, 0..1: whole a little before the build ends, quicker towards its end. */
export function laid(p: number): number { return Math.pow(clamp01(p / 0.93), 1.25); }

/**
 * The rounds in which the logo goes away: once in every 64 beats of the flight (an intro flies once its lattice is whole)
 * and of the peak, once in a long outro. The round at beat b of the chapter, its first beat, and the beat the chapter must
 * last to, so that it is back as a phrase begins; null: it stays.
 */
export function awayRound(chapter: Chapter, b: number): { round: number; first: number; end: number } | null {
  if (chapter === 'outro') return { round: 0, first: 44, end: 96 };
  if (chapter !== 'intro' && chapter !== 'groove' && chapter !== 'peak') return null;
  // (a peak's round is a beat longer: its logo is up half a beat after the line, and a new round has it up at once)
  const from = chapter === 'intro' ? FILLED : 0, round = Math.floor((b - from - (chapter === 'peak' ? 1 : 0)) / 64), x = from + 64 * round;
  return round < 0 ? null : chapter === 'peak' ? { round, first: x + 45, end: x + 66 } : { round, first: x + 34, end: x + 56 };
}
/** How far away it is then: `lost` in the flight, `under` in the peak and the outro. It goes and comes back over beats. */
export function awayAt(chapter: Chapter, b: number): { lost: number; under: number } {
  const r = awayRound(chapter, b), x = r ? b - r.first : 0;
  const span = function (gone: number, back: number, to: number): number { return x > 0 ? ease(x / gone) * (1 - ease((x - back) / (to - back))) : 0; };
  return chapter === 'peak' ? { lost: 0, under: span(5.5, 16.5, 19.5) } : chapter === 'outro' ? { lost: 0, under: span(7, 16, 21) } : { lost: span(7, 13, 22), under: 0 };
}
/** Whether the chapter is long enough for it, as far as anybody knows: by ear nobody does, and it goes. */
function awayFits(s: Story): boolean { const r = awayRound(s.chapter, s.beatsIn); return !!r && (s.beatsLeft === null || r.end <= lengthOf(s, 64) + 1e-6); }

/** The picture a chapter asks for: a plain function of the story, the look (it changes every phrase) and the clocks; `block`: where on its way the great block is; `away`: the logo goes away in this round (update() decides that once). */
export function poseOf(s: Story, look: number, beat: number, aspect: number, out: Pose, block = gone(s), away = awayFits(s)): Pose {
  Object.assign(out, REST);
  const b = Math.max(0, num(s.beatsIn, 0)), p = clamp01(s.p), v = ((look % 4) + 4) % 4, more = s.drops > 1 ? 1 : 0;
  const w = function (n: number, at = 0): number { return Math.sin((beat / n + at) * TAU); };
  /** The logo's width when it is `share` of the picture's. */
  const wide = function (share: number): number { return share * Math.min(aspect, 2.2) * out.ld * 2 * Math.tan(out.fov * Math.PI / 360); };
  out.lyaw = 0.2 * w(32); out.ltilt = 0.1 * w(48, 0.3);
  if (away) Object.assign(out, awayAt(s.chapter, b));
  switch (s.chapter) {
    case 'intro': {
      const t = introSteps(s), q = clamp01(b / (t.out * 1.12)), fill = introFill(s);
      const row = clamp01((b - t.row) / Math.max(1, t.all * 0.94 - t.row)); // how far the row reaches: it stays in the picture
      out.ld = Math.max(HOME * Math.exp(-3.3 * (1 - q * q * (3 - 2 * q))), row > 0 ? 3.5 / aspect * row + 0.3 + 0.12 * ease(row * 6) : 0);
      out.z = -(HOME - out.ld);
      out.lyaw *= q; out.ltilt = lerp(0.42, out.ltilt, ease(q * 1.4));
      out.lamp = lerp(0.12, 1, fill); out.back = lerp(0, 1, fill); out.haze = lerp(0.12, 1, fill); out.edge = lerp(0.2, 1, fill); out.lit = ease((q - 0.2) * 1.8);
      out.sun = lerp(1.3, 0, ease(q)); out.fogB = lerp(8, FAR + 1, ease(fill * 1.5)); out.bloom = lerp(0.6, 0.8, q);
      out.studio = 1 - ease((b - t.all) / Math.max(1, t.out - t.all)); out.above = 1 - fill; out.cone = 1 - ease((b - t.row) / Math.max(1, t.out - t.row)); out.dust = lerp(0.25, 1, fill);
      // a long intro: once they are everywhere the flight begins to look about, as it will in the groove
      const late = ease((b - Math.min(FILLED, t.end)) / 16);
      if (late > 0) { poseOf(Object.assign(FLIGHT, s, { chapter: 'groove' }), look, beat, aspect, AHEAD); for (const k of LOOKING) out[k] = lerp(out[k], AHEAD[k], late); }
      out.ld += AHEAD_BY * out.lost; // (as wide as it was: it is farther away)
      out.air = lerp(0.12, 1, fill); out.halo = ease((b - lerp(t.all, t.out, 0.5)) / Math.max(1, 0.7 * (t.out - t.all)));
      break;
    }
    case 'groove':
      out.hall = p; out.haze = lerp(0.75, 1.35, p);
      out.lamp = lerp(0.75, 1, p); out.back = lerp(0.6, 1.1, p); out.sun = 0; // (no light from the sky: no shadow map to draw)
      out.roll = [0.32, 0.75, 0.2, 0.5][v] * w([64, 96, 64, 80][v], [0, 0.2, 0.5, 0.7][v]);
      out.yaw = 0.1 * w(48, 0.1); out.pitch = 0.07 * w(56, 0.4);
      out.x = 0.3 * w(40); out.y = 0.22 * w(36, 0.25);
      out.fov = [53, 58, 48, 64][v]; out.ld = [5.5, 5.2, 6.2, 5][v];
      out.lw = wide([0.36, 0.32, 0.38, 0.34][v]);
      out.lx = [0, 0.5, 0, -0.5][v]; out.ly = [0, 0.15, -0.1, 0.1][v];
      out.ld += AHEAD_BY * out.lost;
      break;
    case 'breakdown':
      out.y = 0.35 * w(64); out.x = 0.3 * w(88, 0.2); out.z = 0.4; out.deep = p; out.pitch = lerp(0.2, -0.05, ease(p)) + 0.04 * w(72, 0.6); out.roll = 0.06 * w(80); out.fov = 50;
      out.ld = 6.1 + 4.6 * madeWay(block); out.lw = wide(lerp(0.28, 0.36, p)); out.ly = lerp(-0.7, 0.15, ease(p)) + 0.1 * w(32); out.air = lerp(1.25, 0.5, p); out.lyaw = 0.3 * w(64);
      out.water = 1; out.beat = 0; out.dust = 1.6; out.lamp = 0.12; out.back = lerp(0.4, 2.2, p); out.sun = lerp(1.25, 0.6, p) + 0.3 * more; out.edge = 0.25; out.haze = 0.4; out.fogA = 2; out.fogB = 20; out.bloom = 0.9;
      break;
    case 'build': {
      const l = laid(p), up = ease(p * 1.1);
      out.y = lerp(-0.7, 0, up); out.pitch = lerp(-0.1, 0.0, up); out.z = lerp(0.4, -0.5, ease((p - 0.3) / 0.7)); out.fov = 53;
      out.roll = 0.03 * w(32) * (1 - p);
      const back = ease(p * 4);
      out.ld = lerp(6.1, 12.5, back); out.lw = wide(lerp(0.32, 0.9, ease((l - 0.62) / 0.3))); out.ly = lerp(-0.25, 0.9, back) * (1 - ease((l - 0.62) / 0.3));
      out.lyaw *= 1 - p; out.ltilt *= 1 - p;
      out.shake = p * p; out.blades = ease((p - 0.3) / 0.6) * (0.35 + p); out.beat = ease(p * 3); out.dust = 1.6 - 0.6 * p;
      out.deep = 1; out.water = 1 - ease(p * 2.2); out.haze = 0.5 + 2.2 * l; out.sun = lerp(0.7, 0.16, ease(p * 1.15)); out.lamp = lerp(0.3, 0.34, p); out.back = lerp(1.8, 0.8, ease(p * 2)); out.edge = lerp(0.3, 0.55, p);
      out.crack = ease((p - 0.12) / 0.75) * (0.5 + 0.9 * p); out.air = lerp(0.5, 0.6, p); out.fogA = lerp(2, 8, p); out.fogB = lerp(20, 34, ease(p * 2)); out.bloom = 0.85;
      break;
    }
    case 'drop': {
      const hit = Math.exp(-b * 1.4);
      out.sweep = 0.25; out.rays = Math.exp(-b * 1.1); out.shake = 1.4 * Math.exp(-b * 1.2);
      out.fov = 53 + 17 * hit; out.z = -0.5 + 1.3 * ease(b / 16); out.roll = 0.05 * w(32) * (1 - hit);
      out.ld = 8.6 - 1.2 * hit; out.lw = wide(0.86); out.lyaw = 0.09 * w(16); out.ltilt = 0.05 * w(12, 0.3);
      out.sun = 0.6; out.lamp = 0.55; out.back = 1; out.haze = 1; out.bloom = 0.62; out.halo = 0.7; out.stars = 1; out.horizon = 0.5 * ease((b - 4) / 10); out.fogA = 4; out.fogB = 34;
      break;
    }
    case 'peak':
      out.y = [-1.4, 1.9, 0.9, -1.2][v] + 0.2 * w(16); out.x = (v === 2 ? 0.4 : 1.2) * w(64); out.pitch = [0.04, -0.2, 0.02, 0.05][v];
      out.roll = [0.06, 0.03, 0.2, 0.12][v] * w(32); out.fov = [56, 52, 66, 60][v];
      out.ld = [13, 13, 10.5, 12][v]; out.lw = wide([0.5, 0.48, 0.33, 0.54][v] + 0.04 * more); out.ly = [3.6, 2.9, 1.1, 3.8][v]; out.lx = v === 2 ? 2 : 0; out.lyaw = 0.12 * w(32); out.ltilt = 0.06 * w(24, 0.2);
      out.dawn = p; out.sun = lerp(0.95, 1.3, p); out.lamp = 0.5; out.back = 2; out.haze = 1.1; out.stars = 1; out.horizon = lerp(0.6, 1.9, p); out.field = 1; out.fogA = 8; out.fogB = 42; out.bloom = 0.85;
      break;
    case 'outro':
      out.keys = 1;
      out.y = 0.35 + 0.15 * w(64); out.x = 0.8 * w(96); out.pitch = -0.12; out.roll = 0.02 * w(64); out.fov = 52;
      out.path = ease((p - 0.25) / 0.75); out.ld = lerp(11, 16, p); out.lw = wide(lerp(0.36, 0.25, p)); out.ly = lerp(1.15, 1.7, p); out.lyaw = 0.14 * w(64); out.ltilt = 0.03 * w(48, 0.3);
      out.sun = lerp(0.5, 0.2, p); out.lamp = 0.22; out.back = 1.5; out.haze = 0.5; out.stars = lerp(0.6, 1.2, p); out.horizon = lerp(0.6, 0.15, p); // the night gets deeper
      out.field = 1; out.fogA = 6; out.fogB = 34; out.edge = 0.8; out.bloom = 0.8;
      out.yaw = [0, 0.24, -0.1, -0.22][v]; out.y += [0, 1.2, -0.7, 0.6][v]; out.pitch += [0, -0.1, 0.07, -0.05][v];
      break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The shaders
// ---------------------------------------------------------------------------------------------------------------
/** The air every part of the picture shares: what the haze fades to, what a mirror sees where there is no cube. */
const AIR = /* glsl */ `
uniform vec3 uGlowDir, uSunDir;
uniform float uPale;   // how far the letters' light is held back in a pale palette
uniform vec4 uAir;     // the haze behind the logo, deep water, a horizon, stars
uniform vec4 uFog;     // where the haze begins and ends; how much of the air is left (its own exit); the bang
float sq(float x) { return x * x; }
vec3 air(vec3 d) {
  float au = max(dot(d, uGlowDir), 0.0);
  float a4 = sq(au * au), a12 = a4 * a4 * a4;
  vec3 c = uColC * 0.03 + uColB * 0.01;
  c += uColB * (0.065 * a12 + 0.22 * pow(max(a12, 0.0), 10.0)) * (0.8 + 0.4 * uBass) * uAir.x;
  float up = d.y * 0.5 + 0.5, s = max(dot(d, uSunDir), 0.0);
  vec3 w = mix(uColC * 0.015, uColC * 0.10 + uColB * 0.10, smoothstep(0.2, 1.0, up)) + uColB * 0.16 * sq(s * s) + mix(uColA, uColB, 0.4) * 0.36 * pow(max(s, 0.0), 40.0);
  c = mix(c, c * 0.5 + w, uAir.y);
  c += (uColB * 0.13 * exp(-abs(d.y) * 12.0) + uColC * 0.08 * exp(-abs(d.y) * 3.5)) * uAir.z;
  return c * uFog.z + uColB * uFog.w * (0.25 + 0.75 * au * au);
}
float foggy(float dist) { return smoothstep(uFog.x, uFog.y, dist); }
// light through moving water: a net of bright lines
float web(vec2 p, float t) {
  vec2 q = p + 0.35 * vec2(sin(p.y * 1.7 + t), cos(p.x * 1.3 - t * 0.8));
  float a = abs(sin(q.x * 1.9 + sin(q.y * 1.1 + t * 0.6))), b = abs(sin(q.y * 1.7 + cos(q.x * 1.4 - t * 0.5)));
  return pow(max(1.0 - min(a, b), 0.0), 6.0);
}
`;

/** Where a cube of the instances stands, in the picture, in the shadow map and in the reflections alike. */
const PLACE = /* glsl */ `
attribute vec4 iPos, iRot, iCol;
attribute vec2 iSty;   // a random number; 1: one of the logo's cubes, -1, -2..: a block with something frozen in it
uniform vec3 uMove;    // its own exit and entrance: the front's progress, its soft width, the mode
uniform vec3 uLogoPos;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
// ---- its own exit and entrance: a front out of the logo through the cubes ----
// A cube's turn comes at its share of the move: MOVE_R0 from the logo at 0, one e^MOVE_LN times further at 1: the
// width, spaced as the perspective shows them; each takes the width (uMove.y) to go or to come, so none does in one frame.
#define MOVE_R0 3.0
#define MOVE_LN 2.0794415
// How far a cube dl from the logo is gone: 0 as usual, 1 gone. Mode 1 (uMove.z): the front takes the cubes as it
// passes (its exit; its gathering is that exit run back). Mode 2: the front brings them out of the logo.
float moveGone(float dl) {
  float ec = (1.0 - uMove.y) * clamp(log(max(dl, MOVE_R0) / MOVE_R0) / MOVE_LN, 0.0, 1.0);
  float s = smoothstep(ec, ec + uMove.y, uMove.x);
  return uMove.z < 1.5 ? s : 1.0 - s;
}
// Its half size now; x: as the front has it, y: how its edges flare as the front passes
vec2 sized() {
  if (uMove.z < 0.5 || iSty.y > 0.5) return vec2(iPos.w, 0.0);
  float g = moveGone(length(iPos.xyz - uLogoPos));
  return vec2(iPos.w * (1.0 + 1.6 * g * (1.0 - g)) * (1.0 - g * g), 4.0 * g * (1.0 - g));
}
`;

const CUBE_VS = /* glsl */ `
${PLACE}
varying vec3 vW, vN, vL, vM;
flat varying vec4 vC, vQ;
flat varying vec4 vR;   // random, half size, logo (or what is frozen in it), flare
void main() {
  vec2 h = sized();
  vC = iCol; vQ = iRot; vR = vec4(iSty.x, max(h.x, 1e-4), iSty.y, h.y);
  vL = position; vM = normal;
  vN = turn(iRot, normal);
  vW = iPos.xyz + turn(iRot, position * h.x);
  gl_Position = h.x > 0.0005 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const CUBE_FS = /* glsl */ `
#define HOLDS ${HOLDS}
${AIR}
varying vec3 vW, vN, vL, vM;
flat varying vec4 vC, vQ;
flat varying vec4 vR;
uniform samplerCube uEnv;
uniform sampler2D uShadow;
uniform mat4 uShadowMat;
uniform vec3 uLogoPos, uLogoX, uLogoY, uLogoZ, uLampPos, uTint;
uniform vec4 uLight;    // sun, lamp, the logo's light, the edges' glow
uniform vec4 uWall;     // the light in the cracks, how much of a field, how the logo is lit, half its width
uniform float uPix, uWave;
uniform vec3 uStudio;    // the lamps of the intro; how dark the bodies are under them; how far the bar's light shows in the letters
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec2 onLogo(vec3 p) { vec3 d = p - uLogoPos; return vec2(dot(d, uLogoX), dot(d, uLogoY)) / uWall.w; }

// the light from the sky, in a few turned taps
float sunlit(vec3 p, vec3 n) {
  vec3 q = (uShadowMat * vec4(p + n * 0.05, 1.0)).xyz;
  if (q.x < 0.01 || q.x > 0.99 || q.y < 0.01 || q.y > 0.99 || q.z > 1.0) return 1.0;
  float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * TAU, s = 0.0;
  for (int i = 0; i < 6; i++) {
    float r = sqrt((float(i) + 0.5) / 6.0) * 1.8 / 2048.0, t = a + float(i) * 2.399963;
    s += step(q.z - 0.0012, texture2D(uShadow, q.xy + r * vec2(cos(t), sin(t))).r);
  }
  return s / 6.0;
}
float ggx(float nh, float r) { float a2 = sq(r * r); return a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0)); }

// the logo's three colours (0, 1, 2, and what lies between them): every one reads as light
vec3 full(vec3 c) { // a colour at its strongest, and never so dark that it does not carry
  c /= max(max(c.r, max(c.g, c.b)), 0.05);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(c, vec3(1.0), clamp((0.16 - l) / 0.84, 0.0, 1.0));
}
vec3 letterCol(float h) {
  vec3 c = h < 1.0 ? mix(uColA, full(uColB), h) : mix(full(uColB), full(uColC), min(h - 1.0, 1.0));
  return c * clamp(0.6 / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-3), 0.0, 1.6); // each to the same light: the pale ones held back, so that they stay cubes, the deep ones lifted
}

// what stands on a cube's face: a frame, a grid of nine, rings, rivets; .x: a groove, .y: a plate a little apart
vec2 pattern(vec2 q, float r, float px) {
  float k = floor(r * 9.0), w = 0.022 + px * 0.9, m = max(abs(q.x), abs(q.y)), see = 1.0 - smoothstep(0.05, 0.16, px);
  if (see <= 0.0) return vec2(0.0);
  float d = 1.0, plate = 0.0;
  if (k < 2.0) { d = abs(m - 0.7); plate = step(m, 0.7); }
  else if (k < 4.0) { d = min(abs(abs(q.x) - 0.333), abs(abs(q.y) - 0.333)); plate = step(m, 0.333); }
  else if (k < 5.0) { float l = length(q); d = min(abs(l - 0.62), abs(l - 0.3)); plate = step(l, 0.62); }
  else if (k < 6.0) { d = abs(m - 0.7); d = min(d, abs(length(abs(q) - 0.42) - 0.06)); plate = step(m, 0.7); }
  else if (k < 7.0) { d = min(abs(m - 0.72), min(abs(m - 0.5), abs(m - 0.28))); }
  return vec2((1.0 - smoothstep(w * 0.4, w * 1.4, d)) * see * min(1.0, 0.03 / w), plate * see);
}

vec3 solidLook(vec3 V, vec3 N, vec3 p, vec3 a, float m1, float px, float edge, vec3 hue, float glow, float lit) {
  // glossy: Shane's diffuse, specular and falloff in the palette, with mirrors
  vec2 q = a.x >= m1 ? p.yz : (a.y >= m1 ? p.zx : p.xy);
  vec2 pt = pattern(q, vR.x, px) * (1.0 - max(vR.z, 0.0));
  float rough = mix(0.2, 0.36, pt.y);
  // no body is so light that its edges and the letters would not stand out from it, and a pale one takes some of B, or it were grey
  float pale = dot(hue, vec3(0.3, 0.6, 0.1));
  vec3 bod = mix(hue, uColB, 0.6 * smoothstep(0.45, 0.85, pale));
  vec3 obj = uStudio.y * (bod * min(1.0, 0.26 / max(dot(bod, vec3(0.3, 0.6, 0.1)), 0.05)) + 0.015) * (1.0 - 0.6 * pt.x) * mix(1.0, 0.75, pt.y);
  float ao = vC.w * mix(1.0, smoothstep(-1.3, 1.0, p.y) * 0.85 + 0.15, uWall.y);
  vec3 col = vec3(0.0), ld = uLampPos - vW;
  float l = max(length(ld), 1e-3);
  ld /= l;
  float att = uLight.y / (1.0 + l * 0.2 + l * l * 0.08);
  col += (obj * (max(dot(N, ld), 0.0) + 0.08) * 1.5 + mix(uColA, vec3(1.0), 0.5) * pow(max(dot(reflect(-ld, N), -V), 0.0), 18.0) * 1.1) * att * ao;
  float nl = max(dot(N, uSunDir), 0.0), sh = nl > 0.0 && uLight.x > 0.01 ? sunlit(vW, N) : 0.0;
  vec3 h = normalize(uSunDir - V * 1.0001), sunCol = mix(uColA, vec3(1.0), 0.4);
  col += (obj * (0.10 * ao + 1.3 * nl * sh) + sunCol * min(ggx(max(dot(N, h), 0.0), rough), 6.0) * nl * sh * 0.16) * sunCol * uLight.x;
  // the logo's light on them
  vec3 bd = uLogoPos - uLogoZ * 0.6 - vW;
  float bl = max(length(bd), 1e-3), bs = bl * 2.5 / max(uWall.w, 0.5);
  bd /= bl;
  col += uColB * (max(dot(N, bd), 0.0) * 0.2 + pow(max(dot(reflect(-bd, N), -V), 0.0), 16.0) * 1.4) / (1.0 + bs * bs * 0.08) * (0.6 + 0.8 * uKick) * uLight.z * ao;
  // mirrors: the cubes around it, and the logo itself, sharp
  vec3 R = reflect(V, N);
  float fr = 0.06 + 0.94 * pow(max(1.0 - max(dot(-V, N), 0.0), 0.0), 5.0);
  vec3 mir = textureLod(uEnv, R, rough * 4.0).rgb;
  if (uStudio.x > 0.001) { // two long lamps, over it and beside it
    vec2 s1 = R.xz / max(R.y, 0.05), s2 = R.xy / max(R.z, 0.05);
    float over = (1.0 - smoothstep(0.75, 0.95, abs(s1.x))) * (1.0 - smoothstep(0.30, 0.42, abs(s1.y - 0.35))) * step(0.05, R.y);
    float side = (1.0 - smoothstep(0.10, 0.16, abs(s2.x + 0.95))) * (1.0 - smoothstep(0.7, 0.9, abs(s2.y))) * step(0.05, R.z);
    mir += mix(uColA, vec3(1.0), 0.5) * (over * 2.4 + side * 2.0) * uStudio.x * uPale;
  }
  float den = dot(R, uLogoZ), tp = dot(uLogoPos - vW, uLogoZ) / (abs(den) > 1e-3 ? den : 1e-3);
  if (tp > 0.0 && vR.z < 0.5) {
    vec2 lq = onLogo(vW + R * tp);
    vec2 uv = vec2(lq.x * 0.5 + 0.5, lq.y * 2.0 + 0.5);
    vec2 inb = smoothstep(vec2(0.0), vec2(0.03), uv) * (1.0 - smoothstep(vec2(0.97), vec2(1.0), uv));
    vec2 g = textureLod(uLogo, uv, 2.0 + rough * 6.0).rg * inb.x * inb.y;
    mir += uTint * (g.r * 2.4 + g.g * 0.5) * uWall.z * uPale;
  }
  col += mir * mix(fr, 1.0, 0.11) * mix(0.4, 1.0, ao) * (1.0 - 0.6 * pt.x);
  // the light behind the wall comes through its cracks: brightest where the letters stand behind it
  if (uWall.x > 0.001) {
    float k = dot(uLogoPos - cameraPosition, uLogoZ) / min(dot(V, uLogoZ), -1e-3);
    vec2 lq = onLogo(cameraPosition + V * k);
    vec2 uv = clamp(vec2(lq.x * 0.5 + 0.5, lq.y * 2.0 + 0.5), 0.0, 1.0);
    float m = textureLod(uLogo, uv, 2.5).r * step(abs(lq.x), 1.0) * step(abs(lq.y), 0.25);
    float wide = exp(-dot(lq * vec2(0.8, 2.2), lq * vec2(0.8, 2.2)));
    float side = 1.0 - smoothstep(0.35, 0.95, abs(N.z));
    float soft = textureLod(uLogo, uv, 5.0).r * step(abs(lq.x), 1.0) * (1.0 - smoothstep(0.2, 0.27, abs(lq.y)));
    float lk = side * exp(-(p.z + 1.0) * 0.8) + 0.18 * edge;
    col += mix(uColB, mix(uColA, vec3(1.0), 0.3), m) * lk * (0.10 * wide + 3.4 * m) * uWall.x * (0.7 + 0.6 * uKick);
    col += mix(hue, mix(uColA, uColB, 0.5), 0.5) * soft * 0.16 * uWall.x * (0.6 + 0.8 * uKick); // ice still, a little: it lets light through
  }
  col += hue * (1.0 - 0.5 * smoothstep(0.5, 0.95, pale)) * (edge * (0.06 + glow) + pt.x * (0.03 + 0.7 * glow) + mix(0.05, 0.30, uWall.y) * glow * (0.3 + 0.7 * pt.y)) * uLight.w * lit;
  return col;
}

// ---- the ice ----
uniform sampler2D uIce, uIceN, uCracks;  // real ice: its grains and their clouds, how its skin stands, the cracks and bubbles of a frozen lake
uniform sampler2D uFrozen;               // what is frozen in some of the blocks, drawn from the eye, each on its own part of the picture
uniform mat4 uFrozenAt[HOLDS];           // a place in the world, on that picture
uniform vec4 uFrozenOn[HOLDS];           // that part's corner and size; how much of the thing is there; how many of its points one of the screen covers
// the two ways along a face (f: which one), and a turn of the skin there
vec2 along(vec3 q, vec3 f) { return f.x > 0.5 ? q.yz : (f.y > 0.5 ? q.zx : q.xy); }
vec3 lifted(vec2 b, vec3 f) { return f.x > 0.5 ? vec3(0.0, b) : (f.y > 0.5 ? vec3(b.y, 0.0, b.x) : vec3(b, 0.0)); }
// what the ray from p (in the cube's own measure) meets of the frozen thing: it is flat to the eye, in the cube's middle. The ray bends less
// than the light's own does: else every side of the block shows a beast of its own, and one sees two heads
vec4 frozen(vec3 p, vec3 r, vec3 d, int k, float flat0) {
  vec3 b = mix(d, r, 0.35), q = p - b * dot(p, d) / max(dot(b, d), 0.25);
  vec4 c = uFrozenAt[k] * vec4(vW + turn(vQ, (q - p) * vR.y), 1.0), on = uFrozenOn[k];
  vec2 uv = c.xy / max(c.w, 1e-3) * 0.5 + 0.5, in01 = step(vec2(0.004), uv) * step(uv, vec2(0.996));
  return textureLod(uFrozen, on.xy + clamp(uv, 0.004, 0.996) * (k == 0 ? 2.0 : 1.0) * vec2(1.0 / 3.0, 0.5), on.w + flat0) * in01.x * in01.y * on.z;
}
// light above the knee is held down, and never comes past the top
vec3 hold(vec3 c, float knee, float top) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return l > knee ? c * (knee + (top - knee) * (1.0 - exp(-(l - knee) / (top - knee)))) / l : c;
}
// The eye looks into the block: through its skin at the grains and the cracks that hang in it at their own depths, at the white heart
// of ice that froze from the outside in, at what is frozen there, and at the light behind it
vec3 iceLook(vec3 V, vec3 N, vec3 p, vec3 a, float m1, float px, float edge, vec3 tint) {
  vec4 inv = vec4(-vQ.xyz, vQ.w);
  vec3 d = turn(inv, V), f = a.x >= m1 ? vec3(1.0, 0.0, 0.0) : (a.y >= m1 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));
  float see = (1.0 - smoothstep(0.025, 0.10, px)) * step(vR.z, 0.5), r1 = fract(vR.x * 91.7), r2 = fract(vR.x * 53.3), r3 = fract(vR.x * 17.9);
  // each block is another piece of the ice: a big one shows more of it
  float scale = 0.20 + 0.07 * min(vR.y, 1.6), facing = max(abs(dot(V, N)), 0.08), flat0 = max(-log2(facing) - 0.4, 0.0), lod = log2(max(px * scale * 2048.0, 1.0)) + flat0;
  vec2 own = vec2(r1, r2) * 7.0 + f.yz * 0.37;
  vec2 bump = (textureLod(uIceN, along(p, f) * scale + own, lod).xy * 2.0 - 1.0) * see * smoothstep(0.05, 0.4, facing), bent = (textureLod(uIceN, along(p, f) * scale + own, lod + 2.0).xy * 2.0 - 1.0) * see;
  vec3 wob = 0.05 * sin(p.yzx * vec3(5.0, 7.0, 6.0) + vR.x * 40.0) + 0.02 * sin(p.zxy * 17.0 + vR.x * 90.0);
  vec3 n = normalize(vM + wob * 0.9 + lifted(bent, f) * 0.5);
  vec3 r = refract(d, n, 0.765);
  r += vec3(1e-4) * (1.0 - step(1e-4, abs(r)));
  vec3 tt = (sign(r) - p) / r;
  float t = max(min(tt.x, min(tt.y, tt.z)), 0.0);
  // where the ray leaves: near an edge the two faces run into each other, as in ice that has begun to melt
  vec3 e = clamp(p + r * t, -1.0, 1.0), share = exp(-(tt - vec3(t)) * 9.0), en = -sign(r) * share;
  // it goes out, or is thrown back where it falls too flat on that face; the one runs into the other
  vec3 ne = normalize(en + wob * 0.6 + vec3(1e-4));
  float ci = -dot(ne, r), out2 = 1.0 - 1.708 * (1.0 - ci * ci);
  vec3 wo = turn(vQ, mix(reflect(r, ne), 1.307 * r + (1.307 * ci - sqrt(max(out2, 0.0))) * ne, smoothstep(0.0, 0.25, out2)));
  wo /= max(length(wo), 1e-3);
  // ---- what hangs in it ----
  float slant = max(abs(dot(r, f)), 0.2);
  vec3 q1 = p + r * (0.10 / slant), q2 = p + r * min(0.55 / slant, t), q3 = p + r * min(1.25 / slant, t);
  float g1 = textureLod(uIce, along(q1, f) * scale + own, lod).r, g2 = textureLod(uIce, along(q2, f) * scale * 0.8 + own + 0.43, lod + 0.5).r;
  float grain = mix(0.42, g1 * 0.62 + g2 * 0.38, see);
  // (the photograph is read on a window of its own for every block, never past its rim)
  float fine = 0.9 + 0.5 * min(vR.y, 1.5);
  vec2 win = vec2(0.155, 0.23) * fine, c1 = win + (1.0 - 2.0 * win) * vec2(r2, r3), c2 = win + (1.0 - 2.0 * win) * vec2(r3, r1);
  vec2 k1 = along(q1 + r * 0.12, f), k2 = along(q3, f);
  if (r1 > 0.5) { k1 = k1.yx; k2 = -k2; }
  float lodC = log2(max(px * win.x * 2048.0, 1.0)) + 0.6 * flat0;
  float crack = (textureLod(uCracks, c1 + clamp(k1, -1.0, 1.0) * win, lodC).r + 0.8 * textureLod(uCracks, c2 + clamp(k2, -1.0, 1.0) * win, lodC + 0.7).r) * see;
  // a crack that goes right through: a silver sheet, seen where the light catches it
  vec3 nf = normalize(vec3(r1 - 0.5, 0.35 + r2, 0.45 - r3));
  float nr = dot(nf, r), tf = ((r3 - 0.5) * 0.7 - dot(p, nf)) / (abs(nr) > 0.05 ? nr : 0.05);
  vec3 qf = p + r * clamp(tf, 0.0, t);
  float sheet = textureLod(uIce, qf.xz * 0.23 + own.yx, lod + 1.0).r;
  sheet = smoothstep(0.42, 0.75, sheet) * (1.0 - smoothstep(0.55, 1.05, length(qf.xz - vec2(r2 - 0.5, r1 - 0.5)))) * step(0.0, tf) * step(tf, t) * see;
  // the white heart
  vec3 near = p - r * dot(p, r);
  float heart = 1.0 - smoothstep(0.15, 0.85 + 0.25 * r3, length(near) + 0.35 * (0.5 - g2) * see);
  // ---- the light in it ----
  float light = max(dot(wo, uSunDir), 0.0), l2 = light * light, into = 0.35 + 0.65 * (0.5 + 0.5 * N.y);
  float thin = 1.0 - 0.6 * smoothstep(0.5, 1.5, vR.y);
  vec3 white = mix(tint, vec3(1.0), 0.45), deep = exp(-t * (0.5 + 1.2 * vR.y) * (1.25 - tint / max(max(tint.r, max(tint.g, tint.b)), 0.05)));
  float seam = smoothstep(0.15, 0.9, share.x + share.y + share.z - 1.0);
  vec3 through = textureLod(uEnv, wo, 1.5 + 1.5 * grain * see + 3.0 * seam).rgb * deep;
  float held = vR.z < -0.5 ? 1.0 : 0.0, milk = heart * (0.30 + 0.45 * r2) * mix(1.0, 0.35, held);
  float cloud = clamp((0.10 + 0.95 * grain * grain) * (0.6 + 0.8 * r1) * mix(0.35, 0.55 - 0.2 * held, see) + 0.55 * milk, 0.0, 0.85);
  vec3 col = through * (1.0 - 0.75 * cloud) * 1.25;
  col += tint * 0.22 * (1.0 - smoothstep(0.03, 0.10, vR.y)) * into * uLight.x; // a crumb is all white edges
  col += (tint * (0.04 + 0.30 * grain * into) + white * milk * 0.16 * into + tint * (0.55 * sq(l2) + 0.22 * l2) * (0.35 + 1.05 * grain)) * uLight.x * 1.2 * thin;
  // however the light falls through it, it stays darker than the letters, in a palette of deep colours too
  float word = 0.35 + 0.65 * min(dot(uTint, vec3(0.2126, 0.7152, 0.0722)) * uPale / 0.6, 1.0);
  col = vR.z > 0.5 ? col : hold(col, 0.2 * word, 0.42 * word) * mix(1.0, 0.62 + 0.9 * grain, see);
  col += white * (0.21 * crack * (0.35 + 0.65 * into + l2) + 0.20 * sheet * (0.3 + 1.2 * l2 + 0.5 * into) + 0.13 * seam * (0.4 + l2)) * uLight.x * word;
  float shade = 1.0;
  if (held > 0.5) {
    vec4 th = frozen(p, r, d, int(-vR.z - 0.5), flat0);
    float veil = 1.0 - 0.55 * cloud - 0.35 * min(crack, 1.0);
    col = mix(col, col * (1.0 - th.a) + th.rgb * mix(vec3(1.0), deep, 0.35), veil);
    shade = 1.0 - min(1.0, 1.5 * frozen(p, r, d, int(-vR.z - 0.5), flat0 + 2.0).a);   // (and a little round it)
  }
  // the letters behind it shine on in the ice, soft and bent; what is frozen in it stands dark before them
  float shine = 0.0;
  {
    vec3 to = V + (turn(vQ, wob + lifted(bent, f) * 0.6) + 0.10 * wo) * step(vR.z, 0.5);
    float k = dot(uLogoPos - cameraPosition, uLogoZ) / min(dot(to, uLogoZ), -1e-3);
    vec2 lq = onLogo(cameraPosition + to * k), uv = clamp(vec2(lq.x * 0.5 + 0.5, lq.y * 2.0 + 0.5), 0.0, 1.0);
    vec2 on = 1.0 - smoothstep(vec2(0.9, 0.2), vec2(1.0, 0.25), abs(lq));
    shine = (0.6 * textureLod(uLogo, uv, 4.2).r + 0.5 * textureLod(uLogo, uv, 5.2).r) * on.x * on.y * step(length(vW - cameraPosition) + 0.4, k) * step(vR.z, 0.5);
  }
  float net = web(vW.xz * 0.8 + vW.y * 0.3, uTime * 0.7);
  col += mix(tint, vec3(1.0), 0.3) * net * max(N.y, 0.0) * 0.35 * uLight.x * uAir.y * mix(1.0, 0.5 + 0.8 * grain, see);
  // ---- its skin ----
  vec3 Ns = normalize(N + turn(vQ, lifted(bump, f) * 0.35 + wob * 0.4));
  float fr = 0.04 + 0.5 * pow(max(1.0 - max(dot(-V, Ns), 0.0), 0.0), 5.0); // (it is no mirror: the letters are a soft light in its side)
  col = mix(col, textureLod(uEnv, reflect(V, Ns), 2.5).rgb * 1.2, fr);
  col += mix(tint, vec3(1.0), 0.5) * edge * (0.10 + 0.25 * max(dot(N, uSunDir), 0.0)) * (1.0 - 0.5 * see * (1.0 - g1)) * uLight.x;
  vec3 h = normalize(uSunDir - V * 1.0001);
  col += mix(uColA, vec3(1.0), 0.6) * min(ggx(max(dot(Ns, h), 0.0), 0.16), 20.0) * max(dot(Ns, uSunDir), 0.0) * 0.12 * uLight.x;
  return vR.z > 0.5 ? col : hold(col, 0.3 * word, 0.5 * word) + uTint * uPale * uWall.z * shine * shade * (0.35 + 0.5 * grain);
}

void main() {
  vec3 V = vW - cameraPosition;
  float dist = max(length(V), 1e-3);
  V /= dist;
  vec3 N = normalize(vN);
  vec3 p = clamp(vL, -1.0, 1.0), a = abs(p);
  float m1 = max(a.x, max(a.y, a.z)), m3 = min(a.x, min(a.y, a.z)), m2 = a.x + a.y + a.z - m1 - m3;
  float px = dist * uPix / vR.y;                 // a pixel, in the cube's own units (its half size is 1)
  float edge = smoothstep(0.88 - px, 0.97, m2) / (1.0 + px * 5.0);
  float fog = foggy(dist);
  fog *= 1.0 - 0.4 * smoothstep(0.95, 1.4, vR.y) * (vR.z < -0.5 ? 1.0 : 1.0 - vC.z);  // (the giants are bodies in the haze, not flat boards; in the ice they go under in it like the rest)
  if (fog > 0.985 && vR.z < 0.5) { gl_FragColor = vec4(air(V), 1.0); return; } // the haze hides it: nothing of it is worth its light
  vec3 col;
  if (vR.z > 0.5) {
    // ---- one of the logo's cubes: once it is lit it glows; its front is what the room reads ----
    float lit = min(uWall.z, 1.0) * min(vC.w, 1.0);
    vec3 c = letterCol(vC.x), dark = vec3(0.0);
    if (lit < 0.99) dark = solidLook(V, N, p, a, m1, px, edge, uColA, vC.y * 0.5, 1.0);
    vec2 lq = onLogo(vW);
    float front = smoothstep(0.5, 0.95, dot(N, uLogoZ));
    c = mix(c, vec3(1.0), 0.05 * front);
    float wv = exp(-sq((lq.x * 2.5 - uWave) * 1.6));
    col = c * (0.24 + 0.62 * front - 0.30 * edge * front + 0.32 * uKick + 0.40 * wv * uStudio.z) * (0.82 + 0.30 * vR.x) * (0.85 + vC.y);
    vec3 R = reflect(V, N);
    float fr = 0.05 + 0.95 * pow(max(1.0 - max(dot(-V, N), 0.0), 0.0), 5.0);
    vec3 h = normalize(uSunDir - V * 1.0001);
    float nl = max(dot(N, uSunDir), 0.0);
    col += c * 0.25 * nl * uLight.x + mix(uColA, vec3(1.0), 0.6) * min(ggx(max(dot(N, h), 0.0), 0.3), 4.0) * nl * 0.3 * uLight.x;
    col += textureLod(uEnv, R, 2.0).rgb * fr * 0.8;
    if (vC.z > 0.001) col = mix(col, iceLook(V, N, p, a, m1, px, edge, uColA) + c * (0.32 + 0.3 * front), 0.75 * vC.z);
    col = mix(dark, col, lit);
  } else {
    vec3 hue = pal(vC.x / 3.0);
    float glow = vC.y + 1.2 * vR.w;
    col = vC.z < 0.999 ? solidLook(V, N, p, a, m1, px, edge, hue, glow, 1.0) : vec3(0.0);
    if (vC.z > 0.001) {
      vec3 tint = mix(hue, uColB, 0.45) + 0.05;
      col = mix(col, iceLook(V, N, p, a, m1, px, edge, tint) + tint * edge * glow * 0.5, vC.z);
    }
  }
  col = mix(col, air(V), fog * (vR.z > 0.5 ? 0.15 : 1.0)); // (the letters show through the haze)
  gl_FragColor = vec4(col, 1.0);
}`;

/** The cubes as a mirror sees them, on a small cube map: their colour, their edges and the air. */
const ENV_VS = /* glsl */ `
${PLACE}
varying vec3 vW, vN, vL;
flat varying vec4 vC;
flat varying float vLogo;
void main() {
  vec2 h = sized();
  vC = iCol; vL = position; vLogo = iSty.y;
  vN = turn(iRot, normal);
  vW = iPos.xyz + turn(iRot, position * h.x);
  gl_Position = h.x > 0.02 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const ENV_FS = /* glsl */ `
${AIR}
varying vec3 vW, vN, vL;
flat varying vec4 vC;
flat varying float vLogo;
uniform vec4 uLight, uWall;
uniform vec3 uLogoPos;
void main() {
  vec3 V = vW - cameraPosition;
  float dist = max(length(V), 1e-3);
  V /= dist;
  vec3 N = normalize(vN), a = abs(vL);
  float m = a.x + a.y + a.z - max(a.x, max(a.y, a.z)) - min(a.x, min(a.y, a.z));
  vec3 hue = pal(vC.x / 3.0), bd = uLogoPos - vW;
  vec3 col = hue * min(1.0, 0.26 / max(dot(hue, vec3(0.3, 0.6, 0.1)), 0.05)) * (0.2 * uLight.y + 1.1 * max(dot(N, uSunDir), 0.0) * uLight.x + 0.05) * vC.w;
  col += uColB * max(dot(N, bd / max(length(bd), 1e-3)), 0.0) * 0.4 / (1.0 + dot(bd, bd) * 0.08) * uLight.z;
  col += hue * smoothstep(0.8, 1.0, m) * (0.1 + vC.y) * uLight.w;
  col = mix(col, air(V) * 1.2 + hue * 0.05, vC.z * 0.7);
  if (vLogo > 0.5) col = uColA * 0.8 * uWall.z;
  gl_FragColor = vec4(mix(col, air(V), foggy(dist)), 1.0);
}`;

/** What is frozen in a block: a scanned body in the block's middle, lit by the light from above, by the letters, and by the light that moves in the water. */
const FROZEN_VS = /* glsl */ `
${PLACE.replace('attribute vec4 iPos, iRot, iCol;\nattribute vec2 iSty;', 'uniform vec4 iPos, iRot;\nuniform vec2 iSty;')}
varying vec3 vW, vN;
varying vec2 vUv;
void main() {
  vN = turn(iRot, normal); vUv = uv;
  vW = iPos.xyz + turn(iRot, position * ${FILLS.toFixed(2)} * sized().x);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FROZEN_FS = /* glsl */ `
${AIR}
varying vec3 vW, vN;
varying vec2 vUv;
uniform sampler2D uSkin;
uniform vec3 uLogoPos, uLogoZ;
uniform vec4 uLight, uWall;
void main() {
  vec3 V = (vW - cameraPosition) / max(length(vW - cameraPosition), 1e-3), N = vN / max(length(vN), 1e-3), skin = texture2D(uSkin, vUv).rgb;
  vec3 bd = uLogoPos - vW;
  float bl = max(length(bd), 1e-3), sun = max(dot(N, uSunDir) * 0.6 + 0.4, 0.0), up = 0.5 + 0.5 * N.y, near = max(dot(N, -V), 0.0);
  float net = web(vW.xz * 0.8 + vW.y * 0.3, uTime * 0.7);
  vec3 white = mix(mix(uColB, uColC, 0.3), vec3(1.0), 0.72);
  vec3 col = skin * white * (0.05 + 0.20 * up + 1.35 * sun * sun + 0.32 * near * near + 0.9 * net * max(N.y, 0.0)) * (0.7 + 1.05 * uLight.x);
  col += skin * uColA * max(dot(N, bd / bl) * 0.7 + 0.3, 0.0) * 0.9 / (1.0 + bl * bl * 0.10) * uLight.z * 0.4;
  col += white * pow(max(1.0 - near, 0.0), 3.0) * max(dot(V, uSunDir), 0.0) * 0.35 * uLight.x;
  gl_FragColor = vec4(col, 1.0);
}`;

/** The shadow map keeps depths only. */
const SHADOW_VS = /* glsl */ `
${PLACE}
void main() {
  vec2 h = sized();
  gl_Position = h.x > 0.02 ? projectionMatrix * viewMatrix * vec4(iPos.xyz + turn(iRot, position * h.x), 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SHADOW_FS = 'void main() { gl_FragColor = vec4(1.0); }';

/** What is behind everything: the haze, the water's skin far above, the stars of the open space. */
const SKY_VS = /* glsl */ `
uniform vec3 uCamR, uCamU, uCamF;
uniform vec2 uFrame;
varying vec3 vD;
void main() {
  vD = uCamF + uCamR * position.x * uFrame.x + uCamU * position.y * uFrame.y;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;
const SKY_FS = /* glsl */ `
${AIR}
varying vec3 vD;
uniform float uFine;   // 0 in the mirrors' small map
void main() {
  vec3 d = vD / max(length(vD), 1e-3);
  vec3 col = air(d);
  if (uAir.y > 0.001 && d.y > 0.02) {
    // the water's skin, far above: the light breaks in it, and falls in slow shafts
    vec2 q = d.xz / (d.y + 0.12);
    float n = web(q * 1.3, uTime * 0.35) + 0.6 * web(q * 2.9 + 3.1, uTime * 0.5);
    col += mix(uColA, uColB, 0.5) * n * smoothstep(0.1, 0.8, d.y) * 0.22 * uAir.y;
  }
  if (uFine > 0.5 && uAir.w > 0.001) {
    // stars, and slow curtains of light over the horizon
    vec3 g = d * 90.0, c = floor(g);
    float h = hash21(c.xy + c.z * 17.3), s = step(0.985, h) * (1.0 - smoothstep(0.0, 0.45, length(fract(g) - 0.5)));
    col += mix(uColA, vec3(1.0), 0.5) * s * (0.35 + 0.30 * sin(uTime * (1.0 + 3.0 * fract(h * 91.0)) + h * 400.0)) * uAir.w * smoothstep(-0.02, 0.15, d.y);
    float x = atan(d.x, -d.z), cur = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i), wv = 0.22 + 0.10 * fi + 0.07 * sin(x * (2.0 + fi) + uTime * 0.11 + fi * 2.1) + 0.03 * sin(x * 7.0 - uTime * 0.2 + fi);
      float y = d.y - wv, ray = 0.65 + 0.35 * sin(x * (34.0 + 9.0 * fi) + 3.0 * sin(x * 5.0 + uTime * 0.17));
      cur += smoothstep(-0.015, 0.01, y) * exp(-max(y, 0.0) * 9.0) * ray * (0.6 - 0.15 * fi);
    }
    col += mix(uColC, uColB, 0.45 + 0.35 * sin(x * 2.0)) * cur * 0.17 * uAir.w * uAir.z * (0.8 + 0.4 * uBass);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

/** Behind the letters: a dark plate, so that they read from the back of the room; then their halo and their rays. */
const HALO_VS = /* glsl */ `
uniform vec3 uLogoPos, uLogoX, uLogoY, uLogoZ;
uniform vec4 uWall;
uniform float uBack;
varying vec2 vP;
varying vec3 vW;
void main() {
  vP = position.xy * vec2(1.9, 1.15);
  vW = uLogoPos + (uLogoX * vP.x + uLogoY * vP.y) * uWall.w - uLogoZ * uBack * uWall.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const HALO_FS = /* glsl */ `
varying vec2 vP;
varying vec3 vW;
uniform sampler2D uSdf;
uniform vec4 uWall;
uniform float uPlate, uHalo, uPale;
uniform vec3 uTint;   // the letters' colour just now
float sdf(vec2 p) {
  vec2 b = vec2(1.0, 0.25), q = clamp(p, -b, b);
  return (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25 + length(p - q);
}
void main() {
  float sd = max(sdf(vP), 0.0);
  vec2 e = smoothstep(vec2(0.0), vec2(0.35, 0.3), vec2(1.9, 1.15) - abs(vP));
  float rim = e.x * e.y * (1.0 - smoothstep(0.45, 1.0, length(vP / vec2(1.9, 1.15)))); // (round: its picture is a rectangle)
  if (uPlate > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.72 * exp(-sd * 11.0) * rim * min(uHalo, 1.0)); return; }
  vec2 box = smoothstep(vec2(0.0), vec2(0.08, 0.06), vec2(1.0, 0.25) - abs(vP)); // (the glow's own picture ends in a box: it fades before that)
  vec3 col = uTint * (exp(-sd * 45.0) * 0.12 + textureLod(uLogo, clamp(vec2(vP.x * 0.5 + 0.5, vP.y * 2.0 + 0.5), 0.0, 1.0), 1.0).g * box.x * box.y * 0.16) * (0.85 + 0.3 * uKick);
  float len = (0.035 + 0.025 * uKick + 0.02 * uDrop) * 1.5, acc = 0.0, w = 1.5;
  for (int i = 1; i <= 8; i++) {
    vec2 rp = vP * (1.0 - float(i) * len), uv = vec2(rp.x * 0.5 + 0.5, rp.y * 2.0 + 0.5);
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) acc += textureLod(uLogo, uv, 2.0 + 0.45 * float(i)).g * w;
    w *= 0.8;
  }
  col += mix(uTint, uColB, 0.35) * acc * smoothstep(0.0, 0.03, sd) * 0.055 * (0.6 + 0.35 * uKick + 0.25 * uBeat);
  gl_FragColor = vec4(col * rim * uHalo * uPale, 1.0);
}`;

/** Beams of light: the lamp of the intro, the shafts in the water, what burns out of the cracks, the keys that sound. */
const BEAM_VS = /* glsl */ `
attribute vec4 iA, iB;   // from, and half its width there; to, and half its width there
attribute vec4 iC;       // colour, strength at the start; at the end it is 0
varying vec2 vP;
flat varying vec4 vC;
void main() {
  vec3 ax = iB.xyz - iA.xyz, at = mix(iA.xyz, iB.xyz, position.y);
  vec3 sd = cross(ax, at - cameraPosition);
  sd /= max(length(sd), 1e-4);
  vP = position.xy; vC = iC;
  gl_Position = iC.w > 0.0 ? projectionMatrix * viewMatrix * vec4(at + sd * position.x * mix(iA.w, iB.w, position.y), 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BEAM_FS = /* glsl */ `
varying vec2 vP;
flat varying vec4 vC;
void main() {
  float x = 1.0 - vP.x * vP.x, y = 1.0 - vP.y;
  float grain = 0.82 + 0.18 * sin(vP.x * 9.0 + vC.w * 40.0 + uTime * 0.6);
  gl_FragColor = vec4(vC.rgb * vC.w * x * x * y * y * smoothstep(0.0, 0.04, vP.y) * grain, 1.0);
}`;

/** Dust in the light: motes in the flight, bubbles and snow in the water, embers after the burst. */
const DUST_VS = /* glsl */ `
attribute vec4 iSeed;
uniform vec4 uDust;   // how far the flight has come, how far they have risen, strength, their size
uniform vec4 uAir;
varying vec3 vCol;
void main() {
  vec3 box = vec3(16.0, 10.0, 16.0);
  vec3 p = iSeed.xyz * box;
  p.x += 0.4 * sin(uTime * (0.2 + 0.3 * iSeed.w) + iSeed.x * 40.0);
  p.y += uDust.y * (0.5 + 0.25 * floor(iSeed.w * 4.0)) + 0.2 * sin(uTime * (0.4 + iSeed.x) + iSeed.z * 40.0);
  p.z += uDust.x;
  vec3 c = cameraPosition + vec3(0.0, 0.0, -7.0);
  p = c + mod(p - c + box * 0.5, box) - box * 0.5;
  vec4 v = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * v;
  float d = max(-v.z, 0.05), r = 0.012 * (0.6 + 1.2 * iSeed.w * iSeed.w) * uDust.w, s = r * uRes.y * projectionMatrix[1][1] / d, big = max(s, 2.2);
  gl_PointSize = min(big, 40.0);
  float tw = 0.5 + 0.5 * sin(uTime * (2.0 + 5.0 * iSeed.y) + iSeed.x * 60.0);
  float e = (0.5 + 1.2 * uHigh * tw + 1.2 * uKick * step(0.85, iSeed.w)) * sq(s / big) * smoothstep(0.3, 1.2, d) * (1.0 - smoothstep(9.0, 14.0, d));
  vCol = mix(uColA, uColB, iSeed.x) * e * uDust.z;
}`.replace('attribute vec4 iSeed;', 'float sq(float x) { return x * x; }\nattribute vec4 iSeed;');
const DUST_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(vCol * sqr(1.0 - r), 1.0);
}`.replace('varying vec3 vCol;', 'varying vec3 vCol;\nfloat sqr(float x) { return x * x; }');

// ---------------------------------------------------------------------------------------------------------------
// Its own exit and entrance
// ---------------------------------------------------------------------------------------------------------------
/** Its own move's front (MOVE_R0 and MOVE_LN in the shader): from the clearing's edge (3) deep into the haze (24). */
export const MOVE_R0 = 3.0;
export const MOVE_LN = Math.log(8);
/**
 * Its own move's front, as the shader's moveGone() reads it: m = (progress p, soft width w, mode). `fall` is how far
 * the picture is from the usual one (0..1); `burst` the drop's entrance (the front brings the cubes); else the front
 * takes them (the exit, and the gathering run back). The width is a share of the move, wider for a shorter one.
 */
export function setMove(m: THREE.Vector3, fall: number, burst: boolean, beats: number): void {
  const x = clamp01(fall); // (a NaN is no move)
  if (x === 0) { m.set(0, 0.5, 0); return; }
  const w = Math.min(0.45, Math.max(0.12, 0.4 / Math.sqrt(beats >= 1 ? beats : 1)));
  // the burst comes out of the logo fast from the kick and slows; the exit and the gathering glide
  m.set(burst ? 1 - Math.pow(x, 1.5) : x * x * (3 - 2 * x), w, burst ? 2 : 1);
}

// ---------------------------------------------------------------------------------------------------------------
// The show
// ---------------------------------------------------------------------------------------------------------------
/** A cube with soft edges: its bevel's normals run from one face to the next, so it shades as if it were round there. */
export function softCube(bevel: number, seg: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const inner = 1 - bevel;
  // each face is a grid whose outer ring bends round the edge half way to its neighbour
  const line: number[] = [];
  for (let i = 0; i <= seg; i++) line.push(-1 - (seg - i) / seg); // -2..-1: the bevel
  for (let i = 0; i <= seg; i++) line.push(1 + i / seg);          // 1..2
  const at = function (t: number): [number, number] { // place along the face's side, and the angle bent
    const s = Math.sign(t), k = Math.abs(t) - 1;
    return [s * inner, s * k * Math.PI / 4];
  };
  const n = line.length;
  for (let ax = 0; ax < 3; ax++) for (let sg = -1; sg <= 1; sg += 2) {
    const base = pos.length / 3, u = (ax + 1) % 3, v = (ax + 2) % 3;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [cu, au] = at(line[i]), [cv, av] = at(line[j]);
      const d = [0, 0, 0];
      d[ax] = sg; d[u] = Math.tan(au); d[v] = Math.tan(av);
      const l = Math.hypot(d[0], d[1], d[2]);
      const c = [0, 0, 0];
      c[ax] = sg * inner; c[u] = cu; c[v] = cv;
      for (let k = 0; k < 3; k++) { nor.push(d[k] / l); pos.push(c[k] + d[k] / l * bevel); }
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const q = base + j * n + i;
      if (sg > 0) idx.push(q, q + 1, q + n + 1, q, q + n + 1, q + n); else idx.push(q, q + n + 1, q + 1, q, q + n, q + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Something that happens in whole steps on the music's clock: a quarter turn a beat, half a turn a bar. */
class Steps {
  private at = NaN; private n = 0; private on = false;
  /** `i`: the beat's or bar's number, `x`: how far through it, `want`: whether it goes on. Returns the steps done. */
  go(i: number, x: number, want: boolean): number {
    if (i !== this.at) { if (this.on) this.n++; this.on = want; this.at = i; }
    return this.n + (this.on ? ease(x) : 0);
  }
  reset(): void { this.at = NaN; this.n = 0; this.on = false; }
}

const SHADOW = 2048, ENV = 256;
const ABOVE = new THREE.Vector3(0.12, 1, 0.22), AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1);

export class DancingCubes implements Scene {
  name = 'Dancing Cubes';
  kind: Kind = 'peak';
  bloom = 0.8;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(REST.fov, 16 / 9, 0.02, 160);
  /** Half of the page's colour split: its edges are thin bright lines, which the whole of it tears into three. */
  split = 0.5;
  /** It draws its own drop: the burst. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance (transitions-interface.md): the cubes part and gather around the logo, whatever they
   * are just then: a lattice, ice, a wall, a sea. Leaving, one last shell goes out of the logo: each cube swells as
   * it comes, its edges flare, and it is gone, out to the haze, until the logo hangs alone in its light. Coming in
   * they gather out of the haze, the far ones first (the exit run back); on a drop they burst out of the logo.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };

  readonly plan = planCubes();
  readonly N = NE + this.plan.voxels.length;
  /** Every cube as it is drawn: STRIDE floats each, the logo's last. */
  readonly cubes = new Float32Array(this.N * STRIDE);
  private target = new Float32Array(this.N * STRIDE); // where the chapter wants it (used while a change runs out)
  private off = new Float32Array(this.N * 3);         // what was left between the two when the chapter changed
  private last = new Float32Array(this.N * 3);        // where each was drawn the frame before
  private drift = new Float32Array(this.N * 3);       // how fast each went then, against its new place: it carries on, and slows
  private first = new Float32Array(this.N * 3);       // its new place on the frame of the change, to see how fast that goes
  private aged = 0; private lastStep = 0;             // frames since the change; the beats of the frame before
  private was = new Float32Array(this.N * STRIDE);    // what it looked like then
  private epoch = new Int32Array(NE);                 // which copy of its place a cube stands in (it changes where it wraps)
  private since = Infinity;                           // beats since the change, while it runs out
  private changeAt = -1e9; private changeFor = 0; private spread = 0; // the change that runs out: since when, how long, how unlike

  readonly pose: Pose = Object.assign({}, REST);
  private want: Pose = Object.assign({}, REST);
  private left: Pose = Object.assign({}, REST);       // the pose when the chapter changed: it blends from that one
  private poseAt = -1e9; private poseFor = 1;

  private leave = new Moment();                       // whether the logo goes away in this round
  private fresh = true;
  private lastT = 0;
  private chapter: Chapter | null = null;
  private lastIn = 0;
  private look = -1; private seed = 0;
  private clock = 0;                                  // beats, never backwards: what the easing runs on
  private flown = 0; private drawn = 0; private speed = 0.7;
  private orbit = [0, 0, 0]; private pace = 0.02;
  private swell = 0;                                  // the waves' own clock
  private rise = 0;                                   // how far the motes have risen
  private grown = new Float32Array(NE).fill(1);       // a cube that begins again at the far end grows out of nothing
  private share = [1, 0, 0, 0]; private waves = [1, 0, 0, 0]; private curl = 0; private risen = 0; private tall = 0;
  private dance = [0, 0, 0, 0];
  private route = 0;                                  // which colour each family has: it goes round, a step a phrase
  private cued = false;                               // it came into the middle of this chapter
  private fell = new Float32Array(this.N - NE);       // how far each of the letters' cubes has fallen on while the count stood still, in beats
  private hops = new Uint8Array(this.N - NE);         // 1: it hops on this beat
  private alone = true;                               // the first cube is alone on this beat, and rolls
  private laidTo = 0;                                 // how much of the wall stood last
  private bang = 0;
  private bars = new Steps(); private quarters = new Steps(); private slides = new Steps();
  private layerC = new Float32Array(64); private layerS = new Float32Array(64); private layerQ = new Float32Array(128);
  private keyAge = new Float32Array(KEYS * 2); private keyVel = new Float32Array(KEYS * 2); // each key's last two strokes
  private C = new THREE.Vector3(); private X = new THREE.Vector3(1, 0, 0); private Y = new THREE.Vector3(0, 1, 0); private Z = new THREE.Vector3(0, 0, 1);
  private F = new THREE.Vector3(0, 0, -1); private LQ = new THREE.Quaternion();
  private q0 = new THREE.Quaternion(); private v0 = new THREE.Vector3(); private v1 = new THREE.Vector3();
  /** The beams: from, to and colour, twelve floats each; the last is how bright. */
  readonly beamAt = new Float32Array(BEAMS * 12);

  private buffer = new THREE.InstancedInterleavedBuffer(this.cubes, STRIDE);
  private beamBuffer = new THREE.InstancedInterleavedBuffer(this.beamAt, 12);
  private shadowCam = new THREE.OrthographicCamera(-16, 16, 16, -16, 1, 80);
  private shadowRt = new THREE.WebGLRenderTarget(SHADOW, SHADOW, { depthBuffer: true, type: THREE.UnsignedByteType });
  private shadowScene = new THREE.Scene();
  private envRt = new THREE.WebGLCubeRenderTarget(ENV, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private envCams = new THREE.CubeCamera(0.1, 60, this.envRt);
  private envScene = new THREE.Scene();
  private envFace = 0; private envWarm = false;
  private stock = new Stock('dancing-cubes');         // the real things: live/dancing-cubes/
  /** Its hint over another scene (hints.ts). */
  hint: DancingCubesHint;
  private frozenRt = new THREE.WebGLRenderTarget(3 * PART, 2 * PART, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private frozenScene = new THREE.Scene();
  private frozenCams = Array.from({ length: HOLDS }, function () { return new THREE.PerspectiveCamera(30, 1, 0.1, 60); });
  private bodies: THREE.Mesh[] = [];                  // the mammoth and the triceratops, one of them in the great block; the two fishes
  private keeps = 0; private there = 1;               // which of the two it is, and how much of it is there (it changes only when none is)
  private aspect = 16 / 9;

  readonly u = Object.assign({
    uGlowDir: { value: new THREE.Vector3(0, 0, -1) }, uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uAir: { value: new THREE.Vector4(1, 0, 0, 0) }, uFog: { value: new THREE.Vector4(1, FAR + 1, 1, 0) },
    uMove: { value: new THREE.Vector3(0, 0.5, 0) },
    uLogoPos: { value: this.C }, uLogoX: { value: this.X }, uLogoY: { value: this.Y }, uLogoZ: { value: this.Z },
    uLampPos: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector4(0, 1, 1, 1) }, uWall: { value: new THREE.Vector4(0, 0, 1, 1.5) },
    uPix: { value: 0.001 }, uHalo: { value: 1 }, uPale: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uStudio: { value: new THREE.Vector3(0, 1, 1) }, uWave: { value: 0 }, uEnv: { value: this.envRt.texture }, uShadow: { value: null as THREE.Texture | null }, uShadowMat: { value: new THREE.Matrix4() },
    uDust: { value: new THREE.Vector4(0, 0, 1, 1) },
    uIce: { value: this.stock.picture('ice.webp', { repeat: true }) }, uIceN: { value: this.stock.picture('ice-n.webp', { repeat: true }) }, uCracks: { value: this.stock.picture('cracks.webp') },
    uFrozen: { value: this.frozenRt.texture }, uFrozenAt: { value: Array.from({ length: HOLDS }, function () { return new THREE.Matrix4(); }) },
    uFrozenOn: { value: Array.from({ length: HOLDS }, function (_, k) { return new THREE.Vector4(k ? 2 / 3 : 0, k > 1 ? 0.5 : 0, 0, 0); }) },
  }, U);

  constructor() {
    const depth = new THREE.DepthTexture(SHADOW, SHADOW);
    depth.type = THREE.UnsignedIntType;
    this.shadowRt.depthTexture = depth;
    this.u.uShadow.value = depth;
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.beamBuffer.setUsage(THREE.DynamicDrawUsage);

    const sty = new Float32Array(this.N * 2);
    const rnd = seeded(7);
    for (let i = 0; i < this.N; i++) { sty[i * 2] = i < NE ? this.plan.rnd[i] : rnd(); sty[i * 2 + 1] = i < NE ? 0 : 1; }
    this.plan.holds.forEach(function (i, k) { sty[i * 2 + 1] = -1 - k; });
    const style = new THREE.InstancedBufferAttribute(sty, 2);
    const inst = function (g0: THREE.BufferGeometry, b: THREE.InstancedInterleavedBuffer, names: string[], n: number): THREE.InstancedBufferGeometry {
      const g = new THREE.InstancedBufferGeometry();
      g.index = g0.index;
      Object.keys(g0.attributes).forEach(function (k) { g.setAttribute(k, g0.attributes[k]); });
      names.forEach(function (k, i) { g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, 4, i * 4)); });
      g.instanceCount = n;
      return g;
    };
    const names = ['iPos', 'iRot', 'iCol'];
    const soft = inst(softCube(0.11, 1), this.buffer, names, NE), plain = inst(new THREE.BoxGeometry(2, 2, 2), this.buffer, names, this.N);
    soft.setAttribute('iSty', style); plain.setAttribute('iSty', style);
    // the logo's cubes are the last ones: finer, for the one that is seen from close by
    const fine = new THREE.InstancedBufferGeometry(), round = softCube(0.11, 3);
    fine.index = round.index;
    Object.keys(round.attributes).forEach(function (k) { fine.setAttribute(k, round.attributes[k]); });
    const buffer = this.buffer;
    names.forEach(function (k, i) { fine.setAttribute(k, new THREE.InterleavedBufferAttribute(buffer, 4, NE * STRIDE + i * 4)); });
    fine.setAttribute('iSty', new THREE.InstancedBufferAttribute(sty.slice(NE * 2), 2));
    fine.instanceCount = this.N - NE;

    const u = this.u;
    const mat = function (vs: string, fs: string, o: THREE.ShaderMaterialParameters = {}, own: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
      return new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, u, own), vertexShader: GLSL_COMMON + vs, fragmentShader: GLSL_COMMON + fs }, o));
    };
    const add = function (to: THREE.Scene, o: THREE.Mesh | THREE.Points, order: number): void { o.frustumCulled = false; o.renderOrder = order; to.add(o); };
    const flat = new THREE.PlaneGeometry(2, 2);
    const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as THREE.ShaderMaterialParameters;

    const skyOwn = { uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) }, uCamF: { value: this.F }, uFrame: { value: new THREE.Vector2(1, 1) }, uFine: { value: 1 } };
    this.sky = new THREE.Mesh(flat, mat(SKY_VS, SKY_FS, { depthTest: false, depthWrite: false }, skyOwn));
    add(this.scene, this.sky, -10);
    const cube = mat(CUBE_VS, CUBE_FS);
    add(this.scene, new THREE.Mesh(fine, cube), -2); // the letters first: what is behind them is then not painted
    add(this.scene, new THREE.Mesh(soft, cube), -1);
    const plate = { uPlate: { value: 1 }, uBack: { value: 0.07 } }, halo = { uPlate: { value: 0 }, uBack: { value: 0.0 } };
    add(this.scene, new THREE.Mesh(flat, mat(HALO_VS, HALO_FS, { transparent: true, depthWrite: false }, plate)), 1);
    add(this.scene, new THREE.Mesh(flat, mat(HALO_VS, HALO_FS, glow, halo)), 2);
    const strip = new THREE.BufferGeometry();
    strip.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    strip.setIndex([0, 1, 2, 2, 1, 3]);
    this.beamGeo = inst(strip, this.beamBuffer, ['iA', 'iB', 'iC'], BEAMS);
    add(this.scene, new THREE.Mesh(this.beamGeo, mat(BEAM_VS, BEAM_FS, Object.assign({ side: THREE.DoubleSide }, glow))), 3);
    const seeds = new Float32Array(DUST * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
    const dust = new THREE.BufferGeometry();
    dust.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(DUST * 3), 3));
    dust.setAttribute('iSeed', new THREE.Float32BufferAttribute(seeds, 4));
    add(this.scene, new THREE.Points(dust, mat(DUST_VS, DUST_FS, glow)), 4);

    this.envSky = new THREE.Mesh(flat, mat(SKY_VS, SKY_FS, { depthTest: false, depthWrite: false }, { uCamR: { value: new THREE.Vector3() }, uCamU: { value: new THREE.Vector3() }, uCamF: { value: new THREE.Vector3() }, uFrame: { value: new THREE.Vector2(1, 1) }, uFine: { value: 0 } }));
    add(this.envScene, this.envSky, -10);
    add(this.envScene, new THREE.Mesh(plain, mat(ENV_VS, ENV_FS, { side: THREE.DoubleSide })), 0);
    add(this.shadowScene, new THREE.Mesh(plain, mat(SHADOW_VS, SHADOW_FS, { side: THREE.DoubleSide })), 0);
    const stock = this.stock, holds = this.plan.holds;
    this.bodies = BEASTS.concat('boxfish', 'puffer').map(function (name, n) {
      const g = new THREE.BufferGeometry(), i = holds[Math.max(0, n - 1)];
      stock.model(name + '.bin.gz', function (p) { p.into(g, name); });
      return new THREE.Mesh(g, mat(FROZEN_VS, FROZEN_FS, { side: THREE.DoubleSide }, { iPos: { value: new THREE.Vector4() }, iRot: { value: new THREE.Vector4(0, 0, 0, 1) }, iSty: { value: new THREE.Vector2(sty[i * 2], 0) }, uSkin: { value: stock.picture(name + '.webp', { colour: true }) } }));
    });
    for (const b of this.bodies) add(this.frozenScene, b, 0);
    this.hint = new DancingCubesHint(softCube(0.11, 3), this.u, this.bodies.slice(0, BEASTS.length).map(function (b) { return { shape: b.geometry, skin: (b.material as THREE.ShaderMaterial).uniforms.uSkin }; }));
  }
  load(): Promise<void> { return this.stock.load(); }
  private sky: THREE.Mesh;
  private envSky: THREE.Mesh;
  private beamGeo: THREE.InstancedBufferGeometry;

  /** What it draws by itself, for the page's warm-up. */
  passScenes(): THREE.Object3D[] { return [this.shadowScene, this.envScene, this.frozenScene]; }

  enter(): void {
    this.seed = Math.floor(Math.random() * 4);
    this.fresh = true;
  }

  resize(w: number, h: number): void {
    this.aspect = w > 0 && h > 0 ? w / h : 16 / 9;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * The story as this show tells it: when a chapter's place goes back by up to four bars (a loop on the decks), what was
   * built, laid or thrown stays so, and goes on when the music passes that place again. Further back it is a jump.
   *
   * An intro counts from the moment the show came in, which may fall anywhere in a beat. What lands in it lands on the
   * beat, so here its count is moved to the nearest beat of the music, at once as the intro begins. Where the beat clock
   * is set anew later (the decks take over), the count goes half as fast again, or half as fast, until it is in step.
   *
   * This count can stand still while the music plays (a loop, a deck that is held). So what moves ON the beat takes its
   * place in the beat from `ph`, and who takes part is settled as a beat of the music begins (`turned`), so that nobody
   * begins or ends in the middle of one; and a cube that has begun to fall falls on with the music (`run`).
   */
  private hear(s: Story, first: boolean, ph: number, beat: number, step: number): Story {
    // the microphone does not know when a build ends, and its p has often come only two thirds of the way when the drop falls: the wall must stand by then
    const ear = s.chapter === 'build' && s.source === 'microphone' ? 1.55 : 1;
    const h = this.heard, b = Math.max(0, num(s.beatsIn, 0)), back = this.told - b, p = clamp01(s.p * ear), n = lengthOf(s, 16);
    // two breakdowns (or builds, or peaks) are two chapters, though they share a name: the drops before them tell them apart
    const same = s.chapter === h.chapter && num(s.drops, 0) === num(h.drops, 0), held = !first && same && back > 0 && back <= (s.chapter === 'drop' ? 8.5 : 16.5);
    this.other = !same;
    const wasP = h.p, was = h.beatsIn, jump = first || !same || Math.abs(back) > 1.5;
    Object.assign(h, s);
    if (!held) { // (a loop leaves the count and its lag where they are)
      if (jump) this.lag = 0;
      const off = ph - b - this.lag, most = jump ? 1 : 0.5 * (b - this.told);
      this.lag += Math.max(-most, Math.min(most, off - Math.round(off)));
      this.told = b;
    }
    h.beatsIn = s.chapter === 'intro' ? this.told + this.lag : this.told; h.p = held ? Math.max(p, wasP) : p;
    this.turned = jump && !held ? 2 : beat !== this.beat || ph < this.phase - 0.5 ? 1 : 0; // (a loop of one beat has the same number again)
    this.run = this.turned < 2 && h.beatsIn === was ? step : 0;
    this.beat = beat; this.phase = ph;
    h.beatsLeft = s.beatsLeft === null ? null : Math.max(0, n - h.beatsIn);
    return h;
  }
  private heard: Story = Object.assign({}, STORY_AT_REST);
  private other = false;                              // the story is in another chapter than a frame ago
  private told = 0; private lag = 0;                  // the story's own count, and how far the music's beats lie from it
  private turned = 0;                                 // 1: a beat of the music begins with this frame; 2: the story begins or jumps
  private run = 0;                                    // the beats that pass in this frame while the count stands still
  private beat = 0; private phase = 0;                // that beat's number, and how far into it the last frame was

  update(f: Frame): void {
    const a = f.audio, dt = Math.min(0.5, Math.max(0, num(f.dt, 0)));
    const bpm = num(a && a.bpm, 0), step = dt * bpm / 60;
    const ph = clamp01(num(a && a.beatPhase, 0)), int = clamp01(num(a && a.intensity, 0.5));
    const pos = num(a && a.beatIndex, 0) + ph, t = num(f.t, 0); // bars and phrases count on this one: it starts anew on a drop
    // (the director may come back to it without enter(): its clock then starts again, and so does all of it)
    const first = this.fresh || t < this.lastT, s = this.hear(f.story, first, ph, Math.floor(num(a && a.beatIndex, 0)), step), ch = s.chapter, bIn = s.beatsIn;
    this.lastT = t;
    if (first) { this.chapter = null; this.clock = this.flown = this.drawn = this.swell = this.rise = this.lastStep = this.aged = this.bang = this.laidTo = 0; this.changeAt = this.poseAt = -1e9; this.orbit.fill(0); this.bars.reset(); this.quarters.reset(); this.slides.reset(); this.look = -1; this.grown.fill(1); this.aside.fill(1); this.since = Infinity; }
    this.fresh = false;
    this.clock += step;
    // the beat, on the music's clock: a push that is there on the beat and gone before the next
    const hit = pulse(ph);
    const look = (((num(f.variant, 0) + this.seed) % 4) + 4) % 4;

    // ---- What changed: the chapter, a jump within it, or the look (only the camera minds that one) ----
    const jumped = Math.abs(bIn - this.lastIn - step) > 1.5;
    const changed = !first && (this.other || jumped);
    const from = this.chapter;
    const turned = look !== this.look;
    if (first || changed) this.cued = bIn > 4; // a deck was cued into the middle of a chapter: it gets there at once, not at the chapter's own pace
    this.look = look;

    // ---- The paces ----
    const goal = ch === 'intro' ? 0.7 * introFill(s) : ch === 'groove' ? [0.72, 1.05, 0.6, 1.35][look] : ch === 'breakdown' || ch === 'build' || ch === 'drop' ? 0.02 : ch === 'peak' ? [1.1, 0.7, 1.7, 1.4][look] : 0.1;
    this.speed = first ? goal : goal + (this.speed - goal) * Math.exp(-step / 2.5);
    this.flown += step * this.speed;
    const want = this.flown + (1 - Math.pow(1 - ph, 3) - ph) * int * this.speed * 0.8; // a shove on every beat
    this.drawn = first ? want : Math.max(this.drawn, want);                             // never backwards
    const turnGoal = ch === 'breakdown' ? (s.drops > 0 ? 0.045 : 0.026) : ch === 'build' ? 0.03 + 0.22 * Math.pow(clamp01(s.p), 2) : 0.02;
    this.pace = first ? turnGoal : turnGoal + (this.pace - turnGoal) * Math.exp(-step / 2);
    for (let i = 0; i < 3; i++) this.orbit[i] = (this.orbit[i] + step * this.pace * [0.75, 1, 1.3][i]) % TAU;
    this.swell += step;
    const full = ch === 'intro' && introFill(s) >= 1; // an intro whose lattice is whole flies on like the groove
    // how much of each: it gets there in so many beats, and is exactly there then
    const g = function (x: number, to: number, beats: number): number { return first ? to : x < to ? Math.min(to, x + step / beats) : Math.max(to, x - step / beats); };
    for (let i = 0; i < 4; i++) {
      this.share[i] = g(this.share[i], ch === 'peak' ? (i === look ? 1 : 0) : i === 0 ? 1 : 0, 6);
      this.waves[i] = ease(this.share[i]);
      this.dance[i] = g(this.dance[i], (ch === 'groove' || full) && i === look ? 1 : 0, 3);
    }
    this.curl = ease(this.share[2]);
    this.risen = g(this.risen, ch === 'peak' ? 1 : 0, ch === 'outro' && !this.cued ? 16 : this.cued ? 3 : 6);
    this.tall = ease(this.risen) * (s.drops > 1 ? 1.2 : 1) * lerp(0.85, 1.15, clamp01(this.pose.dawn));

    const wantHue = ((Math.floor(num(f.variant, 0)) % 3) + 3) % 3, ahead = (((wantHue - this.route) % 3) + 3) % 3;
    this.route = first || ahead <= step / 4 ? wantHue : (this.route + step / 4) % 3;

    // ---- The camera, the logo's place, the light ----
    const round = awayRound(ch, bIn);
    this.leave.decide(round ? round.round : -1, bIn, round ? round.first : Infinity, lengthOf(s, 64), awayFits(s), step, first || changed);
    poseOf(s, look, this.clock, this.aspect, this.want, first || changed ? gone(s) : this.gone, this.leave.comes);
    const P = this.pose, W = this.want, Lf = this.left;
    if (first) { for (const k of KEYS_OF) P[k] = Lf[k] = W[k]; this.poseAt = -1e9; }
    else {
      if (changed || (turned && (ch === 'groove' || ch === 'peak' || ch === 'outro' || full))) {
        for (const k of KEYS_OF) Lf[k] = P[k];
        this.poseAt = this.clock;
        this.poseFor = !changed ? 6 : ch === 'drop' ? 0.35 : this.cued ? 3 : ch === 'breakdown' || ch === 'outro' ? 8 : ch === 'peak' ? 6 : 4;
      }
      const got = ease((this.clock - this.poseAt) / this.poseFor);
      for (const k of KEYS_OF) P[k] = k === 'ld' || k === 'lw' ? Lf[k] * Math.pow(W[k] / Lf[k], got) : lerp(Lf[k], W[k], got); // (a distance by its ratio: an even zoom)
    }
    this.rise = (this.rise + step * (0.02 + 0.05 * clamp01(this.pose.water))) % 40; // (every mote rises a whole number of times in that)
    this.place(P, pos, hit, int);
    if (P.keys > 0) this.play(pos);

    // ---- The cubes ----
    if (changed) {
      this.changeAt = this.clock;
      const slow = this.cued && ch !== 'drop' ? [2, 1] : ch === 'breakdown' ? [5, 5] : ch === 'peak' ? [3, 4] : ch === 'outro' ? [5, 3] : ch === 'drop' ? [0.6, 0] : from === 'breakdown' && ch === 'build' ? [2, 0] : [3, 2];
      this.changeFor = slow[0]; this.spread = slow[1];
      this.was.set(this.cubes);
    }
    const since = this.clock - this.changeAt, settled = first || since > this.changeFor + this.spread;
    this.since = settled ? Infinity : since;
    this.anew = first || changed;
    if (first || changed) this.flying.fill(0);
    if (changed) { this.grown.fill(1); this.aside.fill(1); } // (what it looked like when the chapter changed has all of that in it)
    if (!changed) for (let i = 0, o = 0; i < this.last.length; i += 3, o += STRIDE) { this.last[i] = this.cubes[o]; this.last[i + 1] = this.cubes[o + 1]; this.last[i + 2] = this.cubes[o + 2]; }
    const T = settled ? this.cubes : this.target;
    this.form(T, f, s, a, hit, int, ph, pos, step);
    this.chapter = ch; this.lastIn = bIn;
    if (!settled) this.runOut(T, since, changed, step);
    this.stepAside(step, ch);
    this.lastStep = step;
    // the mammoth is in the great block until the first drop, then the triceratops: they change places while neither can be seen
    const beast = ch === 'breakdown' || ch === 'build' ? (s.drops > 0 ? 1 : 0) : this.keeps;
    this.there = first ? 1 : Math.max(0, Math.min(1, this.there + (beast === this.keeps ? 0.5 : -0.5) * step));
    if (first || this.there === 0) this.keeps = beast;
    this.buffer.needsUpdate = true;
    this.shine(f, hit);
    this.paint(f, s, a, hit, int, step);
    this.aim();
    this.passes(first);
  }

  /** The camera from the pose, and the logo ahead of it. */
  private place(P: Pose, pos: number, hit: number, int: number): void {
    const cam = this.camera, kick = hit * int * P.beat, shake = 0.035 * P.shake * hit;
    // over the sea the eye rides the waves: up a crest, down into the trough, never into the cubes
    let ride = 0;
    this.ringZ = P.z - P.ld;
    const open = this.tall * (1 - this.curl);
    if (open > 0.001) {
      let top = -9;
      for (let i = 0; i < 11; i++) { const z = 1.5 - i * 0.8, h = SEA + this.water(P.x, z, z - this.drawn, pos / 4 * TAU) * this.tall + 1.8 - i * 0.12; top = Math.max(top, h); }
      const k = 0.5 + 0.5 * Math.max(-1, Math.min(1, (P.y - top) / 0.8)); // a soft maximum
      ride = (lerp(top, P.y, k) + 0.4 * k * (1 - k) - P.y) * clamp01(open);
    }
    cam.position.set(P.x + shake * Math.sin(this.clock * 23), P.y + ride + shake * Math.cos(this.clock * 29), P.z);
    cam.quaternion.setFromAxisAngle(AX_Y, -P.yaw).multiply(this.q0.setFromAxisAngle(AX_X, P.pitch)).multiply(this.q0.setFromAxisAngle(AX_Z, P.roll));
    if (cam.fov !== P.fov) { cam.fov = P.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    this.X.set(1, 0, 0).applyQuaternion(cam.quaternion); this.Y.set(0, 1, 0).applyQuaternion(cam.quaternion);
    this.F.set(0, 0, -1).applyQuaternion(cam.quaternion);
    this.C.copy(cam.position).addScaledVector(this.F, P.ld * (1 - 0.03 * kick)).addScaledVector(this.X, P.lx).addScaledVector(this.Y, P.ly - 0.8 * ride);
    if (open > 0.001) {
      // over the crests between it and the eye: as high as the highest of them asks
      const q = cam.position, D = q.z - this.C.z, low = this.C.y - P.lw * 0.1 - q.y;
      let need = 0;
      for (let i = 3; i < 24; i++) { const d = i * D / 24, z = q.z - d; for (let k = -1; k < 2; k++) need = Math.max(need, (SEA + this.water(q.x + k * P.lw * 0.4 * i / 24, z, z - this.drawn, pos / 4 * TAU) * this.tall + 0.3 - q.y) / d * D - low); }
      this.C.y += Math.min(need, 5) * open;
    }
    if (P.under > 0) { // down under the cubes: deeper than it is high, whatever the water does over it
      const top = SEA + (this.tall > 0.001 ? this.water(this.C.x, this.C.z, this.C.z - this.drawn, pos / 4 * TAU) * this.tall : 0), down = top - P.lw * 0.115 - 1.3;
      this.level = top;
      this.C.y = lerp(this.C.y, Math.min(down, this.C.y), P.under);
    }
    this.LQ.copy(cam.quaternion).multiply(this.q0.setFromAxisAngle(AX_Y, P.lyaw)).multiply(this.q0.setFromAxisAngle(AX_X, P.ltilt + 0.06 * kick));
    this.X.set(1, 0, 0).applyQuaternion(this.LQ); this.Y.set(0, 1, 0).applyQuaternion(this.LQ); this.Z.set(0, 0, 1).applyQuaternion(this.LQ);
  }

  /**
   * Which copy of its place cube i stands in, when the flight has brought it to copy `e`. It goes over behind the eye
   * and begins again at the far end, where it grows out of nothing; but not while it is still on its way there from
   * the chapter before, when it may be anywhere.
   */
  private copy(i: number, e: number, step: number): number {
    if (this.anew) return (this.epoch[i] = e);
    if (e !== this.epoch[i] && !(this.since - this.plan.delay[i] * this.spread < this.changeFor)) { this.epoch[i] = e; this.grown[i] = 0; }
    else if (this.grown[i] < 1) this.grown[i] = Math.min(1, this.grown[i] + step * 0.6);
    return this.epoch[i];
  }
  private anew = true;                                // this frame every cube takes its place afresh

  /**
   * How much of a cube may be left (0..1) where it would fill the lens: all of it from two steps away. For cubes on their
   * way: where they belong, nothing is in the way. (They may pass before the letters.)
   */
  private clear(x: number, y: number, z: number, half: number): number {
    const e = this.camera.matrixWorld.elements, q = this.camera.position, dx = x - q.x, dy = y - q.y, dz = z - q.z, d = -(dx * e[8] + dy * e[9] + dz * e[10]);
    return clamp01(((d > 0.05 ? d : Math.sqrt(dx * dx + dy * dy + dz * dz)) - half - 0.6) / 1.8); // (behind the eye too: some come from there)
  }
  /**
   * The cubes on their way step aside for the lens: each shrinks and grows again at its own pace, never
   * at once. (The burst may fly at the lens.)
   */
  private stepAside(step: number, ch: Chapter): void {
    const A = this.cubes, U = this.aside, d = this.plan.delay, pace = step * 3;
    for (let i = 0, o = 0; i < NE; i++, o += STRIDE) {
      const going = ch !== 'drop' && (this.since - d[i] * this.spread < this.changeFor || (ch === 'build' && this.flying[i] === 1));
      if (!going && U[i] === 1) continue;
      const want = going ? this.clear(A[o], A[o + 1], A[o + 2], A[o + 3]) : 1;
      U[i] = want < U[i] ? Math.max(want, U[i] - pace) : Math.min(want, U[i] + pace);
      A[o + 3] *= U[i];
    }
  }
  private aside = new Float32Array(NE).fill(1);       // how much of each is left while it steps aside
  private flying = new Uint8Array(NE);                // 1: a brick between the ice and its place
  private level = SEA;                                // how high the cubes stand over the logo while it is down under them

  /** What is left of the change before runs out, each cube in its own time. */
  private runOut(T: Float32Array, since: number, start: boolean, step: number): void {
    const A = this.cubes, O = this.off, B = this.was, V = this.drift, E = this.last, T0 = this.first, d = this.plan.delay, dur = Math.max(1e-3, this.changeFor), sp = this.spread;
    this.aged = start ? 0 : this.aged + 1;
    const before = start && this.lastStep > 1e-6 ? 1 / this.lastStep : 0, now = this.aged === 1 && step > 1e-6 ? 1 / step : 0;
    for (let i = 0; i < this.N; i++) {
      const o = i * STRIDE, j = i * 3, own = i < NE ? d[i] * sp : 0;
      const x = (since - own) / dur, w = x <= 0 ? 1 : x >= 1 ? 0 : 1 - x * x * (3 - 2 * x);
      if (start) {
        for (let k = 0; k < 3; k++) { const v = i < NE ? (A[o + k] - E[j + k]) * before : 0; // (the letters go with their frame)
          V[j + k] = v > 14 ? 14 : v > -14 ? v : -14; O[j + k] = B[o + k] + V[j + k] * step - T[o + k]; T0[j + k] = T[o + k]; }
      } else if (now && i < NE) for (let k = 0; k < 3; k++) V[j + k] -= (T[o + k] - T0[j + k]) * now; // against how fast its new place goes
      if (w === 0) { for (let k = 0; k < STRIDE; k++) A[o + k] = T[o + k]; continue; }
      const v = 1 - w;
      // it glides on the way it went: a slow one for a beat or two, a fast one is soon stopped
      const vv = Math.sqrt(V[j] * V[j] + V[j + 1] * V[j + 1] + V[j + 2] * V[j + 2]), tau = vv > 2 ? 3 / vv : 1.5, g = start ? 0 : tau * (1 - Math.exp(-since / tau)) * w;
      A[o] = T[o] + O[j] * w + V[j] * g; A[o + 1] = T[o + 1] + O[j + 1] * w + V[j + 1] * g; A[o + 2] = T[o + 2] + O[j + 2] * w + V[j + 2] * g;
      A[o + 3] = T[o + 3] * v + B[o + 3] * w;
      const dot = T[o + 4] * B[o + 4] + T[o + 5] * B[o + 5] + T[o + 6] * B[o + 6] + T[o + 7] * B[o + 7], sg = dot < 0 ? -w : w;
      let qx = T[o + 4] * v + B[o + 4] * sg, qy = T[o + 5] * v + B[o + 5] * sg, qz = T[o + 6] * v + B[o + 6] * sg, qw = T[o + 7] * v + B[o + 7] * sg;
      const l = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
      if (l > 1e-4) { qx /= l; qy /= l; qz /= l; qw /= l; } else { qx = qy = qz = 0; qw = 1; }
      A[o + 4] = qx; A[o + 5] = qy; A[o + 6] = qz; A[o + 7] = qw;
      const hd = B[o + 8] - T[o + 8]; // the families' colours go round every 3: the short way
      A[o + 8] = T[o + 8] + (i < NE ? hd - 3 * Math.round(hd / 3) : hd) * w;
      for (let k = 9; k < STRIDE; k++) A[o + k] = T[o + k] * v + B[o + k] * w;
    }
  }

  /** Every cube where the chapter wants it. */
  private form(T: Float32Array, f: Frame, s: Story, a: AudioFrame, hit: number, int: number, ph: number, pos: number, step: number): void {
    switch (s.chapter) {
      case 'intro': this.lattice(T, f, a, hit, int, ph, pos, step, introFill(s)); break;
      case 'groove': this.lattice(T, f, a, hit, int, ph, pos, step, 2); break;
      case 'breakdown': this.ice(T, f, s, 1, step); break;
      case 'build': this.ice(T, f, s, 1 - ease(clamp01(s.p) * 1.6), step); this.wall(T, s, ph, hit); break;
      case 'drop': this.burst(T, Math.max(0, num(s.beatsIn, 0)), hit, pos / 4 - Math.floor(pos / 4)); break;
      default: this.sea(T, s, a, hit, int, pos, step); this.monoliths(T, f, s, hit, int);
    }
    this.letters(T, f, s, hit, int, ph, pos);
  }

  /** The flight through the lattice; `fill`: how much of it has come (an intro), from 1 on all of it. */
  private lattice(T: Float32Array, f: Frame, a: AudioFrame, hit: number, int: number, ph: number, pos: number, step: number, fill: number): void {
    const p = this.plan, S = this.drawn, C = this.C, X = this.X, Y = this.Y, Z = this.Z;
    const bass = Math.min(1.2, num(a && a.bass, 0)), mid = Math.min(1.2, num(a && a.mid, 0)), high = Math.min(1.2, num(a && a.high, 0));
    const lvl = [bass, mid, high], dance = 0.3 + 0.7 * int, t = num(f.t, 0);
    const bar = Math.floor(pos / 4), barX = pos / 4 - bar, phrase = Math.max(-9, Math.floor(pos / 16) % 4096), phr = pos / 16 - Math.floor(pos / 16);
    const D = this.dance, whole = fill >= 1, off = pulse((ph + 0.5) % 1); // the hats: half a beat after the kick
    // whole layers turn, half a turn a bar, one this way, the next that way; rows slide by a cell; every cube turns
    const turns = this.bars.go(bar, barX * 2, whole && this.look === 1) * Math.PI;
    const quarter = this.quarters.go(Math.floor(pos), ph * 1.7, whole && this.look === 3) * Math.PI / 2;
    const slide = this.slides.go(bar, barX * 2.4, whole && this.look === 2);
    const sl = (slide % 2 < 1 ? slide % 1 : 1 - slide % 1);
    const g0 = Math.floor(S) - 6, lc = this.layerC, ls = this.layerS, lq = this.layerQ;
    const twist = 0.05 * Math.sin(this.clock * TAU / 64) * D[0] + 0.02 * Math.sin(this.clock * TAU / 48) * D[3];
    for (let i = 0; i < 64; i++) {
      const g = g0 + i, z = S - g - 0.5, an = ((g & 1) ? turns : -turns) + twist * (z + 2);
      lc[i] = Math.cos(an); ls[i] = Math.sin(an); lq[i * 2] = Math.sin(an / 2); lq[i * 2 + 1] = Math.cos(an / 2);
    }
    // a quarter turn about its family's axis
    const qs = Math.sin(quarter / 2), qc = Math.cos(quarter / 2);
    const hw = this.pose.lw / 2, hh = hw * 0.25, route = this.route, taken = ease(phr * 8), lost = this.pose.lost, ld = this.pose.ld, hall = clamp01(this.pose.hall), many = 1.5 + 4 * hall;
    const barRing = barX * 26, barAmp = (1 - barX) * clamp01(barX / 0.06), phrRing = phr * 34, phrAmp = (1 - phr) * clamp01(phr / 0.03);
    for (let i = 0; i < NE; i++) {
      const o = i * STRIDE, len = p.len[i];
      const r = p.rnd[i], fam = p.fam[i];
      if (!len) { for (let k = 0; k < STRIDE; k++) T[o + k] = 0; T[o + 7] = 1; T[o + 2] = -FAR; T[o + 8] = fam; T[o + 11] = 1; continue; }
      let u = p.k[i] + 0.5 - S;
      const ep = this.copy(i, Math.floor(u / len), step);
      u -= ep * len;
      const layer = Math.max(0, Math.min(63, p.start[i] + p.k[i] - ep * len - g0));
      const x0 = p.cx[i] + ((Math.floor(p.cy[i]) & 1) ? sl : -sl), y0 = p.cy[i];
      let x = x0 * lc[layer] - y0 * ls[layer], y = x0 * ls[layer] + y0 * lc[layer], z = -(p.start[i] + u);
      const dx = x - C.x, dy = y - C.y, dz = z - C.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      // how big it is: its band, the kick, and the shells that go out of the logo on the bar and on the phrase
      let q = (dl - barRing) / 1.6; q = 1 - q * q * 0.39; const shell = q > 0 ? q * q * barAmp : 0;
      q = (dl - phrRing) / 2.4; q = 1 - q * q * 0.39; const big = q > 0 ? q * q * phrAmp : 0;
      let e = 0.06 + 0.44 * lvl[fam] * r * r * dance + (fam === 0 ? 0.3 * hit * (0.4 + 0.6 * r) : fam === 2 ? 0.2 * off * (0.4 + 0.6 * r) : 0) * dance + (0.24 * shell + 0.3 * big) * dance
        + 0.07 * Math.sin(t * 0.8 + r * TAU) * (1.1 - dance);
      // the clearing the logo flies in: a tunnel from the eye to it, a room around it
      const qx = Math.abs(dx * X.x + dy * X.y + dz * X.z), qy = Math.abs(dx * Y.x + dy * Y.y + dz * Y.z), qz = dx * Z.x + dy * Z.y + dz * Z.z;
      const far = qz > 0 ? Math.min(1, qz / 4) : 0;
      let cl = Math.max(qx - lerp(hw + 0.8, 1.35, far) - 2.5 * hall, qy - lerp(hh + 1.0, 0.85, far) - 1.6 * hall);
      if (qz < 0) cl = Math.max(cl, -qz - 2.6);
      cl = clamp01(cl / 1.1); cl = cl * cl * (3 - 2 * cl);
      if (lost > 0) cl = lerp(cl, 1, lost * ease((ld - qz - 3.2) / 1.6)); // it has run ahead: they close behind it (not right before the eye)
      let half = Math.min(BODY[fam] + e * (fam === 2 ? 0.42 : 0.6), 0.45) * cl - 0.11 * (1 - cl);
      half *= this.grown[i];
      const lead = 0.22 + 0.78 * lerp(clamp01(many - ((i * 7 + (phrase + 9) * 13) % 10)), clamp01(many - ((i * 7 + (phrase + 10) * 13) % 10)), taken); // some of them lead, others each phrase
      let glow = (0.35 * lvl[fam] + (fam === 0 ? 0.8 * hit : fam === 2 ? 0.6 * off : 0)) * int * lead * (1 - 0.45 * lost) + 1.1 * shell + 0.8 * big;
      // the kick's cubes are pushed outwards on it
      if (fam === 0) { const j = 0.07 * hit * int; x += x * j / (1 + Math.abs(x)); y += y * j / (1 + Math.abs(y)); }
      if (fill < 1) {
        const k = clamp01((fill * 1.08 - p.rank[i]) / 0.08), d = 1 - k;
        y += d * d * 7; half *= Math.min(1, k * 2.5); glow += k > 0 && k < 1 ? 1.2 * k * d * 4 : 0;
      }
      T[o] = x; T[o + 1] = y; T[o + 2] = z; T[o + 3] = half > 0 ? half : 0;
      const zs = lq[layer * 2], zc = lq[layer * 2 + 1]; // the layer's turn about z, then its own quarter
      if (fam === 0) { T[o + 4] = zc * qs; T[o + 5] = zs * qs; T[o + 6] = zs * qc; T[o + 7] = zc * qc; }
      else if (fam === 1) { T[o + 4] = -zs * qs; T[o + 5] = zc * qs; T[o + 6] = zs * qc; T[o + 7] = zc * qc; }
      else { T[o + 4] = 0; T[o + 5] = 0; T[o + 6] = zs; T[o + 7] = zc; }
      T[o + 8] = fam + route; T[o + 9] = fam === 2 ? glow * 1.5 + 0.25 * int : glow; T[o + 10] = 0; T[o + 11] = fam === 1 ? 0.6 : 1;
    }
  }

  /**
   * The ice: every cube on its slow ring round the logo, bobbing and turning; `soft`: how much it is ice still.
   * Three blocks have something frozen in them, and the others make room for those: the great one comes up out of the
   * deep on the right of the logo (on the left the next time), drifts across before it and goes by beside us.
   */
  private ice(T: Float32Array, f: Frame, s: Story, soft: number, step: number): void {
    const p = this.plan, t = num(f.t, 0), more = s.drops > 0 ? 1.3 : 1, voice = clamp01(num(s.vocal, 0));
    const cy = -0.25, cz = 0.4 - 6.1, deep = clamp01(this.pose.deep), grow = lerp(0.62, 1.3, deep), near = lerp(1.25, 0.86, deep);
    const H = this.holdAt, side = s.drops > 0 ? -1 : 1, n = lengthOf(s, 32), to = s.chapter === 'build' ? 1 + clamp01(s.p) * Math.min(1, n / 32) : gone(s);
    // (from the microphone a chapter's length is a guess, and may change: it glides to where it should be)
    const q = this.gone = this.anew && !(this.chapter === 'breakdown' && s.chapter === 'build') ? to : this.gone + Math.max(-0.04 * step, Math.min(0.04 * step, to - this.gone)), v = onTheWay(q, this.v0);
    H[0] = v.x * side; H[1] = v.y + 0.1 * Math.sin(t * 0.23); H[2] = v.z; H[3] = GREAT * REACH;
    { // as it crosses it is at the logo's own height, as we see that
      const E = this.camera.position, C = this.C, u = (E.z - H[2]) / Math.max(1, E.z - C.z), mid = ease(1.3 - Math.abs(v.x) / 3);
      H[1] = lerp(H[1], E.y + (C.y - E.y) * u, mid * 0.85);
    }
    for (let k = 1; k < HOLDS; k++) {
      const i = p.holds[k], an = p.ang[i] + this.orbit[p.lane[i]];
      H[k * 4] = p.ring[i] * Math.cos(an); H[k * 4 + 1] = cy + p.high[i] + 0.15 * Math.sin(t * 0.27 + k * 2); H[k * 4 + 2] = cz + p.ring[i] * Math.sin(an); H[k * 4 + 3] = p.ice[i] * REACH;
      const dx = H[k * 4] - H[0], dy = H[k * 4 + 1] - H[1], dz = H[k * 4 + 2] - H[2], room = H[3] + H[k * 4 + 3], d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
      if (d < room) { H[k * 4] += dx * (room / d - 1); H[k * 4 + 1] += dy * (room / d - 1); H[k * 4 + 2] += dz * (room / d - 1); } // (the great one goes first)
    }
    for (let i = 0; i < NE; i++) {
      const o = i * STRIDE, r = p.rnd[i], an = p.ang[i] + this.orbit[p.lane[i]], R = p.ring[i] * (p.ice[i] > 1 ? near : 1), sz = p.ice[i], big = sz > 1;
      const slow = sz > 0.3 ? 0.35 : 1;
      const spin = (r * 40 + t * (0.12 + 0.3 * r) * slow) * 0.5, sn = Math.sin(spin), j = i * 3;
      const half = sz * more * (big ? 1 : sz > 0.07 ? grow : 1);
      let x = R * Math.cos(an) + 0.15 * Math.sin(t * 0.31 + r * 50), y = cy + p.high[i] + 0.22 * Math.sin(t * (0.25 + 0.2 * r) + r * 90), z = cz + R * Math.sin(an);
      let left = 1, moved = false;
      if (half > 0) {
        for (let k = HOLDS * 4 - 4; k >= 0; k -= 4) { // room for the three (the great one last): it is pushed aside, or is gone where it would have to go round (it changes sides there)
          const dx = x - H[k], dy = y - H[k + 1], dz = z - H[k + 2], room = H[k + 3] + half * REACH, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < room * room) { const d = Math.sqrt(d2) + 1e-4, w = (room / d - 1) * soft; x += dx * w; y += dy * w; z += dz * w; left = Math.min(left, lerp(1, ease((d / room - 0.2) / 0.3), soft)); moved = true; }
        }
        if (half > 0.9) { const dz = z - 0.4, d = Math.sqrt(x * x + y * y + dz * dz) + 1e-4; if (d < NEAREST) { const w = NEAREST / d; x *= w; y *= w; z = 0.4 + dz * w; } } // no giant is a roof over us
        if (half > 0.06) for (let k = 0; k < HOLDS * 4; k += 4) { // and none hangs before what is in them
          const hx = H[k], hy = H[k + 1], hz = H[k + 2] - 0.4, hh = hx * hx + hy * hy + hz * hz, u = (x * hx + y * hy + (z - 0.4) * hz) / hh;
          if (u <= 0.05 || u >= 1) continue;
          const px = x - hx * u, py = y - hy * u, pz = z - 0.4 - hz * u, wide = H[k + 3] * 0.5 * u;
          left = Math.min(left, lerp(1, ease((Math.sqrt(px * px + py * py + pz * pz) - wide - half * 0.6) / (half + 0.15)), soft));
        }
        if (moved) {
          left = Math.min(left, lerp(1, this.clear(x, y, z, half), soft)); // (nor is it pushed into the lens)
          for (let k = 0; k < HOLDS * 4; k += 4) { // between two of them it is as small as the gap
            const dx = x - H[k], dy = y - H[k + 1], dz = z - H[k + 2], gap = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - H[k + 3]) / (half * REACH);
            if (gap < 1) left = Math.min(left, lerp(1, gap, soft));
          }
        }
      }
      T[o] = x; T[o + 1] = y; T[o + 2] = z; T[o + 3] = half * left;
      T[o + 4] = p.axis[j] * sn; T[o + 5] = p.axis[j + 1] * sn; T[o + 6] = p.axis[j + 2] * sn; T[o + 7] = Math.cos(spin);
      T[o + 8] = p.fam[i] + (s.drops > 0 ? 1 : 0); T[o + 9] = 0.08 + 0.5 * voice * r; T[o + 10] = soft; T[o + 11] = 1;
    }
    for (let k = 0; k < HOLDS; k++) {
      const i = p.holds[k], o = i * STRIDE, x = H[k * 4], y = H[k * 4 + 1], z = H[k * 4 + 2];
      T[o] = x; T[o + 1] = y; T[o + 2] = z; T[o + 3] = H[k * 4 + 3] / REACH;
      // a side of the great one is turned to us; its beast looks at the letters, and at us as it goes by
      const eye = Math.atan2(-x, 0.4 - z), turned = (k ? 0 : lerp(-0.32, 0.34, ease(q))) + (k ? 0.4 : 0.06) * Math.sin(t * 0.17 + k * 1.9), yaw = (k ? k > 1 : side > 0) ? eye + Math.PI + turned : eye - turned;
      this.q1.setFromAxisAngle(AX_Y, yaw).multiply(this.q0.setFromAxisAngle(AX_Z, 0.13 * Math.sin(t * 0.21 + k * 2) + (k ? 0 : 0.07 * side))).multiply(this.q0.setFromAxisAngle(AX_X, 0.1 * Math.sin(t * 0.16 + k)));
      T[o + 4] = this.q1.x; T[o + 5] = this.q1.y; T[o + 6] = this.q1.z; T[o + 7] = this.q1.w;
    }
  }
  private gone = 0;                                   // how far the great block is on its way
  private holdAt = new Float32Array(HOLDS * 4);       // where the blocks with something in them are, and how far others keep off
  private q1 = new THREE.Quaternion();

  /** Which beast is in the great block. */
  beast(): string { return BEASTS[this.keeps]; }
  /** What is frozen in the blocks is drawn from the eye, each on its own part of a picture (the ice bends that picture): how each is looked at, and how much of it is there. */
  private aim(): void {
    const A = this.cubes, holds = this.plan.holds, eye = this.camera.position, e = this.camera.matrixWorld.elements;
    for (let k = 0; k < HOLDS; k++) {
      const o = holds[k] * STRIDE, on = this.u.uFrozenOn.value[k], cam = this.frozenCams[k], half = A[o + 3], R = Math.max(1e-3, half * FILLS * 1.28);
      const dx = A[o] - eye.x, dy = A[o + 1] - eye.y, dz = A[o + 2] - eye.z, D = Math.sqrt(dx * dx + dy * dy + dz * dz), ahead = -(dx * e[8] + dy * e[9] + dz * e[10]);
      on.z = A[o + 10] > 0.001 && half > 0.02 && ahead > -half * 1.8 && D > R * 1.05 ? (k ? 1 : this.there) : 0;
      if (on.z <= 0) { on.w = 0; this.u.uFrozenAt.value[k].identity(); continue; }
      const wide = k ? PART : 2 * PART;
      cam.position.copy(eye); cam.lookAt(A[o], A[o + 1], A[o + 2]);
      cam.fov = 2 * Math.asin(R / D) * 180 / Math.PI; cam.near = Math.max(0.01, D - R * 1.1); cam.far = D + R * 1.1;
      cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      this.u.uFrozenAt.value[k].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      on.w = Math.max(0, Math.log2(wide * D * this.u.uPix.value / (2 * R)));
      const m = (this.bodies[k ? k + 1 : this.keeps].material as THREE.ShaderMaterial).uniforms;
      m.iPos.value.set(A[o], A[o + 1], A[o + 2], half); m.iRot.value.set(A[o + 4], A[o + 5], A[o + 6], A[o + 7]);
    }
  }
  /** `first`: the scene comes in, or is made ready: each of the bodies is drawn once, too small to be seen, so that the card has them long before the ice comes. */
  private freeze(r: THREE.WebGLRenderer, first: boolean): void {
    const rt = this.frozenRt, B = this.bodies, col = r.getClearColor(this.clearWas), alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    rt.scissorTest = true;
    if (first) { rt.viewport.set(0, 0, PART, PART); rt.scissor.set(0, 0, PART, PART); r.setRenderTarget(rt); r.render(this.frozenScene, this.frozenCams[0]); }
    for (let k = 0; k < HOLDS; k++) {
      const on = this.u.uFrozenOn.value[k], x = on.x * 3 * PART, y = on.y * 2 * PART, wide = k ? PART : 2 * PART;
      if (on.z <= 0) continue;
      for (let n = 0; n < B.length; n++) B[n].visible = n === (k ? k + 1 : this.keeps);
      rt.viewport.set(x, y, wide, wide); rt.scissor.set(x, y, wide, wide);
      r.setRenderTarget(rt);
      r.render(this.frozenScene, this.frozenCams[k]);
    }
    for (const b of B) b.visible = true;
    r.setClearColor(col, alpha);
  }
  private clearWas = new THREE.Color();

  /** The wall: a brick leaves the ice, comes over its place and is set down hard; the light spurts where it lands. */
  private wall(T: Float32Array, s: Story, ph: number, hit: number): void {
    const p = this.plan, n = lengthOf(s, 32), pr = clamp01(s.p);
    const beatP = 1 / n, shoved = pr + ((1 - Math.pow(1 - ph, 3)) - ph) * beatP * 0.45; // more of them land on the beat
    const L = this.laidTo = laid(shoved), fly = Math.min(0.3, Math.max(0.05, 6 / n));
    const end = clamp01((pr - 0.8) / 0.2), press = end * end, sink = ease((pr - 0.35) / 0.5);
    for (let i = 0; i < NE; i++) {
      const o = i * STRIDE, turn = p.turn[i], r = p.rnd[i];
      if (turn < 0) { // what is no brick thins out before the wall
        T[o + 3] *= 1 - 0.92 * sink * (T[o + 2] > WALL_Z ? 1 : 0.4);
        continue;
      }
      const x = (L * (1 + fly) - turn) / fly;
      if (x <= 0) continue;
      const bx = p.bx[i], by = p.by[i];
      // over its place by 0.8, then down
      const g = ease(x / 0.8), d = clamp01((x - 0.8) / 0.2), fall = d * d;
      const push = press * (0.5 * hit * r * r + 0.02 * Math.sin(this.clock * 31 + r * 60)) + 0.05 * Math.sin(r * 91);
      T[o] = lerp(T[o], bx * (1 + 0.012 * press), g);
      T[o + 1] = lerp(T[o + 1], by * (1 + 0.012 * press) + (1 - fall) * 1.7, g);
      T[o + 2] = lerp(T[o + 2], WALL_Z + push + (1 - fall) * 0.25, g);
      T[o + 3] = lerp(T[o + 3], PITCH * 0.475, g);
      this.flying[i] = g < 0.97 ? 1 : 0;
      // its turn runs out on the way
      const sg = T[o + 7] < 0 ? -1 : 1;
      let qx = T[o + 4] * sg * (1 - g), qy = T[o + 5] * sg * (1 - g), qz = T[o + 6] * sg * (1 - g), qw = T[o + 7] * sg * (1 - g) + g;
      const l = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
      qx /= l; qy /= l; qz /= l; qw /= l;
      T[o + 4] = qx; T[o + 5] = qy; T[o + 6] = qz; T[o + 7] = qw;
      const age = (x - 1) * fly * n; // beats since it was set down, about
      T[o + 9] = lerp(T[o + 9], 0.06 + (d >= 1 ? 1.6 * Math.exp(-Math.max(0, age) * 2.2) : 0) + 0.25 * press * hit, g);
      T[o + 10] *= 1 - g;
    }
  }

  /** The burst: every piece thrown from the wall to where it hangs, some past the eye; then almost no time passes. */
  private burst(T: Float32Array, b: number, hit: number, barX: number): void {
    const p = this.plan, k = 1 - Math.exp(-b * 2.1), drift = 1 + 0.010 * b + 0.03 * hit * k, swirl = 0.016 * b;
    const C = this.C, ring = barX * 24, amp = (1 - barX) * clamp01(barX / 0.06) * clamp01((b - 3) * 4);
    const c = Math.cos(swirl), sn = Math.sin(swirl);
    for (let i = 0; i < NE; i++) {
      const o = i * STRIDE, j = i * 3, brick = p.turn[i] >= 0, r = p.rnd[i];
      const by = p.hz[i] > 0, e = by ? clamp01(b * (0.9 + r * 0.6)) : k;
      const hx = p.hx[i] * drift, hy = p.hy[i] * drift;
      T[o] = lerp(p.sx[i], hx * c - hy * sn, e); T[o + 1] = lerp(p.sy[i], hx * sn + hy * c, e); T[o + 2] = lerp(WALL_Z, p.hz[i], by ? e * e : e);
      T[o + 3] = by && e >= 1 ? 0 : brick ? lerp(PITCH * 0.475, p.hs[i], e) : p.hs[i] * clamp01(b * 5);
      if (!brick && r > 0.93) { // some never hang: once the burst is over they stream past us, round the letters, to the end
        if (b < 1.2) T[o + 3] *= clamp01((1.2 - b) * 3); // (they thin out where they are, and begin again on their way)
        else {
          const q = (r * 97.3 + b * 0.2) % 1, w = r * 977;
          T[o] = 8.6 * Math.cos(w); T[o + 1] = (3.1 + (r * 41 % 1)) * Math.sin(w); T[o + 2] = -28 + 31 * q;
          T[o + 3] = (0.06 + 0.1 * (r * 13.7 % 1)) * clamp01(q * 6) * clamp01((1 - q) * 12) * clamp01((b - 1.2) * 1.5);
        }
      }
      const an = ((brick ? 3 : 7) * e * (0.4 + r) + b * 0.16 * (0.3 + r)) * 0.5, s = Math.sin(an);
      T[o + 4] = p.axis[j] * s; T[o + 5] = p.axis[j + 1] * s; T[o + 6] = p.axis[j + 2] * s; T[o + 7] = Math.cos(an);
      const dx = T[o] - C.x, dy = T[o + 1] - C.y, dz = T[o + 2] - C.z, q = (Math.sqrt(dx * dx + dy * dy + dz * dz) - ring) / 2, sh = q > -1.6 && q < 1.6 ? sq(1 - q * q * 0.39) * amp : 0;
      T[o + 3] *= 1 + 0.35 * sh;
      T[o + 8] = p.fam[i]; T[o + 9] = 0.15 + 0.7 * Math.exp(-b * 1.2) + 0.6 * hit * (r > 0.65 ? 1 : 0.1) + 1.3 * sh; T[o + 10] = 0; T[o + 11] = 1;
    }
  }

  /** How high the sea stands at x, z (`wz`: the same place in the sea's own measure), before how tall it is just now. */
  private water(x: number, z: number, wz: number, ringPh: number): number {
    const W = this.waves, c = this.swell;
    let h = 0, sx = 0, sz = 0;
    // a swell that rolls towards us, sharp at its crest
    if (W[0] > 0.001) { const q = wz * 0.40 - c * 0.39 + 0.7 * Math.sin(x * 0.11 + c * 0.05), v = Math.exp(1.4 * (Math.sin(q) - 1)); h += W[0] * v * 3.9; sz += W[0] * v * 1.4 * Math.cos(q) * 0.40 * 3.9; }
    // rings from under the logo, one a bar
    if (W[1] > 0.001) { const dz = z - this.ringZ, d = Math.sqrt(x * x + dz * dz) + 0.01, q = d * 0.62 - ringPh, v = Math.exp(1.5 * (Math.cos(q) - 1)), am = 2.7 * Math.exp(-d * 0.035); h += W[1] * v * am; const k = -W[1] * v * 1.5 * Math.sin(q) * 0.62 * am / d; sx += k * x; sz += k * dz; }
    // small waves, for the ride inside a breaking one
    if (W[2] > 0.001) { const q = wz * 0.8 + x * 0.6 - c * 0.7; h += W[2] * (0.35 + 0.35 * Math.sin(q)); }
    // two swells that cross
    if (W[3] > 0.001) { const q = wz * 0.33 + x * 0.26 - c * 0.42, q2 = wz * 0.36 - x * 0.3 - c * 0.33, v = Math.exp(1.2 * (Math.sin(q) - 1)), v2 = Math.exp(1.2 * (Math.sin(q2) - 1)); h += W[3] * (v + v2) * 1.9; sz += W[3] * (v * Math.cos(q) * 0.33 + v2 * Math.cos(q2) * 0.36) * 2.3; sx += W[3] * (v * Math.cos(q) * 0.26 - v2 * Math.cos(q2) * 0.3) * 2.3; }
    this.slopeX = sx; this.slopeZ = sz;
    return h;
  }
  private slopeX = 0; private slopeZ = 0;
  private ringZ = -13;                                // where the rings rise: under the logo at rest, so that a kick does not shake them

  /** The sea of cubes, and the floor it settles into. */
  private sea(T: Float32Array, s: Story, a: AudioFrame, hit: number, int: number, pos: number, step: number): void {
    // (how far the letters are through the surface: 0 clear of it, or all of them below; 1 half way)
    const under = this.pose.under, C = this.C, wide = this.pose.lw * 0.42, high2 = this.pose.lw * 0.115 + 0.6, through = under > 0 ? clamp01(1 - Math.abs(C.y - this.level) / high2) : 0, bulge = 0.9 * through * through * (3 - 2 * through), barX = pos / 4 - Math.floor(pos / 4);
    const p = this.plan, S = this.drawn, tall = this.tall, floor = s.chapter === 'outro', depth = NZ * SP;
    const mid = Math.min(1.2, num(a && a.mid, 0)), high = Math.min(1.2, num(a && a.high, 0));
    const path = clamp01(this.pose.path), edge = lerp(34, 5, path);
    const ringPh = pos / 4 * TAU, beatN = Math.floor(pos), curl = this.curl, bx = clamp01((pos - beatN) / 0.6), hop = 4 * bx * (1 - bx);
    for (let i = 0; i < NE; i++) {
      const o = i * STRIDE, r = p.rnd[i];
      const x0 = (p.gx[i] - NX / 2 + 0.5) * SP;
      let u = p.gz[i] * SP + S;
      const ep = this.copy(i, Math.floor(u / depth), step);
      u -= ep * depth;
      const z0 = u - depth + 4, wz = z0 - S; // wz: its place in the sea itself
      let h = 0, sx = 0, sz = 0, glow = 0;
      if (tall > 0.001) {
        h = this.water(x0, z0, wz, ringPh); sx = this.slopeX; sz = this.slopeZ;
        h *= tall; sx *= tall; sz *= tall;
        const crest = clamp01((h - 1.5) / 2);
        // on every beat some of them jump, more on the crests; the hats' cubes sparkle
        const jump = ((p.gx[i] * 7 + p.gz[i] * 13 + (beatN % 11 + 11) * 5) % 11) < 2 ? hop * int * (0.25 + 0.6 * crest) * tall : 0;
        h += jump;
        glow = (crest * crest * 0.45 + 1.0 * jump + (p.fam[i] === 2 ? 0.35 * high * r : 0.12 * mid * r)) * tall;
      }
      if (under > 0) {
        // the logo goes down through it, or comes up: the cubes over it rise with it and shine, and a ring runs out from there
        const ax = Math.max(0, Math.abs(x0 - C.x) - wide), az = z0 - C.z, d = Math.sqrt(ax * ax + az * az * 0.8);
        if (d < 9) { const over = Math.exp(-d * d * 0.35); h += bulge * over + 0.5 * bulge * Math.sin(d * 1.7 - pos * TAU / 4) * Math.exp(-d * 0.45); glow += under * over * (floor ? 0.9 + 0.8 * hit : 0.5); }
        // and while it is down there a ring of light runs out over the cubes from it on every bar, and lifts them
        const e = (d - 22 * barX) / 1.7, ring = under * Math.exp(-e * e) * (1 - barX * barX) * Math.min(1, barX * 8); h += 0.55 * ring; glow += (floor ? 3 : 0.5) * ring; // (over the sea there is light enough)
      }
      if (floor) {
        // a key goes down from the near end to the far one, and comes up slowly
        const e = this.pressed(Math.floor(p.gx[i] / KEY), z0);
        if (e > 0) { h -= 0.3 * e; glow += 2.4 * e; }
        if (p.gx[i] % KEY === 0) h -= 0.05; // the gap between two keys
      }
      // it leans with the water (half the angle, the way a quaternion wants it)
      if (path > 0) { const over = Math.abs(x0) - edge; if (over > 0) { h -= Math.min(12, over * (0.5 + 0.18 * over)); glow *= Math.max(0, 1 - over * 0.25); } }
      let small = 1, x = x0, y = SEA + h, hx = 0.35 * sz / (1 + 0.28 * sz * sz), hz = -0.35 * sx / (1 + 0.28 * sx * sx);
      if (curl > 0.001) {
        // a wave that breaks over us: from the left the sea bends up, and its lip comes down on the other side
        const Rb = 5.2 / curl, all = Math.min(0, (x0 - 2) / Rb), an = Math.max(all, -LIP), rr = Rb - h * 0.8;
        if (all < 0) { x = 2 + rr * Math.sin(an); y = SEA + Rb - rr * Math.cos(an); }
        const spray = an - all; // beyond the lip it is thrown off and thins out
        if (spray > 0) { x += Rb * spray * 0.5; y -= Rb * spray * spray * 0.35; small = Math.max(0, 1 - spray * 0.9) * (0.35 + 0.4 * r); glow += 0.5 * small; } hz += an * 0.5; hx *= 1 - curl * (all < 0 ? 1 : 0);
      }
      T[o] = x; T[o + 1] = y; T[o + 2] = z0;
      T[o + 3] = SP * 0.46 * this.grown[i] * small;
      if (hz > 0.4 || hz < -0.4) { const sZ = Math.sin(hz), cZ = Math.cos(hz), l = 1 / Math.sqrt(1 + hx * hx); T[o + 4] = hx * cZ * l; T[o + 5] = hx * sZ * l; T[o + 6] = sZ * l; T[o + 7] = cZ * l; }
      else { const l = 1 / Math.sqrt((1 + hx * hx) * (1 + hz * hz)); T[o + 4] = hx * l; T[o + 5] = hx * hz * l; T[o + 6] = hz * l; T[o + 7] = l; }
      const hc = clamp01(h / 3.2);
      const wet = 2 - 1.9 * hc * Math.min(1, tall) + (s.drops > 1 ? 1 : 0);
      T[o + 8] = floor ? lerp(Math.floor(p.gx[i] / KEY) % 7 === 0 ? 1 : 2, wet, Math.min(1, tall * 2)) : wet; T[o + 9] = glow; T[o + 10] = 0; T[o + 11] = 0.55 + 0.45 * clamp01(0.35 + h * 0.3);
    }
  }

  /** Over the horizon the giants hang and turn, a quarter of the sky each side of the logo; they breathe with the beat. */
  private monoliths(T: Float32Array, f: Frame, s: Story, hit: number, int: number): void {
    const p = this.plan, t = num(f.t, 0), low = s.chapter === 'outro' ? 1 : 0, dawn = clamp01(this.pose.dawn);
    p.giants.forEach(function (i, n) {
      const o = i * STRIDE, j = i * 3, r = p.rnd[i], side = n % 2 ? 1 : -1, an = (r * 40 + t * 0.09 * (0.5 + r)) * 0.5, sn = Math.sin(an);
      const far = 27 + 9 * ((n * 0.37) % 1) - 9 * dawn;
      T[o] = side * far * ((side > 0 ? 0.86 : 0.8) + 0.075 * n); // (clear of the letters, however near they come)
      T[o + 1] = SEA + 5.2 + 5.5 * r + 0.5 * Math.sin(t * 0.2 + r * 30) - 1.5 * low; T[o + 2] = -far;
      T[o + 3] = p.ice[i] * (1 + 0.05 * hit * int) * (0.85 + 0.4 * dawn) * (1 - low); // (over the floor there is nothing but the night)
      T[o + 4] = p.axis[j] * sn; T[o + 5] = p.axis[j + 1] * sn; T[o + 6] = p.axis[j + 2] * sn; T[o + 7] = Math.cos(an);
      T[o + 8] = p.fam[i]; T[o + 9] = 0.2 + 0.6 * hit * int; T[o + 10] = 0; T[o + 11] = 1;
    });
  }

  /** How far key k is down at z, 0..1. */
  private pressed(k: number, z: number): number {
    let e = 0;
    for (let j = k; j < 2 * KEYS; j += KEYS) { // its last two strokes: a new one does not cut the one before
      const age = this.keyAge[j] - Math.max(0, 2 - z) * 0.022, v = this.keyVel[j];
      if (age > 0 && v > 0) e = Math.max(e, (1 - Math.exp(-age * 14)) * Math.exp(-age * 1.1) * v);
    }
    return e;
  }

  /** The tune the floor plays: a note on every half beat, a chord on the beat; which keys are down, and since when. */
  private play(pos: number): void {
    const A = this.keyAge, V = this.keyVel;
    A.fill(99); V.fill(0);
    const now = Math.floor(pos * 2);
    for (let n = now - 9; n <= now; n++) {
      const age = pos - n / 2, on = ((n % 2) + 2) % 2 === 0, bar = Math.floor(n / 8), st = ((n % 8) + 8) % 8;
      const root = [0, 5, 3, 7][((bar % 4) + 4) % 4], up = [0, 2, 4, 6, 7, 6, 4, 2][st] + (((bar % 8) + 8) % 8 > 3 ? [0, 1, 0, 2, 0, 1, 0, -1][st] : 0);
      const put = function (k: number, v: number): void { const q = ((k % KEYS) + KEYS) % KEYS; if (age < A[q]) { A[q + KEYS] = A[q]; V[q + KEYS] = V[q]; A[q] = age; V[q] = v; } };
      put(KEYS / 2 - 5 + root + up, on ? 0.8 : 0.55);
      if (st === 0) { put(KEYS / 2 - 9 + root, 1); put(KEYS / 2 + 5 + root, 0.7); }
      if (st === 4) { put(KEYS / 2 - 7 + root, 0.8); }
    }
  }

  /** The logo's own cubes. */
  private letters(T: Float32Array, f: Frame, s: Story, hit: number, int: number, ph: number, pos: number): void {
    const vx = this.plan.voxels, C = this.C, X = this.X, Y = this.Y, Z = this.Z, Q = this.LQ, V = this.pose.lw / 75;
    const ch = s.chapter, b = s.beatsIn, t = num(f.t, 0), kick = hit * int * this.pose.beat; // (b: an intro may begin a little before its first beat)
    const st = introSteps(s), ice = ch === 'breakdown' ? 1 : ch === 'build' ? 1 - ease(clamp01(s.p) * 3) : 0;
    const bar = Math.floor(pos / 4), barX = pos / 4 - bar;
    const loose = ch === 'drop' ? 1 - ease(b / 1.7) : 0, since = this.turned > 1 ? ph : 0; // (beats since the music's beat began, where it is settled who takes part)
    if (this.turned > 1) this.fell.fill(0);
    if (this.turned) this.alone = b - since < Math.floor(st.row) + 1 - 1e-6;
    for (let n = 0; n < vx.length; n++) {
      const i = NE + n, o = i * STRIDE, gx = vx[n][0], gy = vx[n][1], gl = vx[n][2];
      const h = (Math.sin(gx * 12.9898 + gy * 78.233 + gl * 37.7) * 43758.5453) % 1, r = h < 0 ? h + 1 : h;
      let lx = gx * V, ly = gy * V, lz = (gl - 1) * V, half = V * (0.455 + 0.03 * kick * r), hue = 0, glow = 0.25;
      let ax = 0, ay = 0; // its own turns, about the logo's x and y
      if (gl === 2) lz += V * 0.35 * kick * (r > 0.6 ? 1 : 0.15);
      if (ch === 'intro') {
        // one cube; the row it stands in, outwards; then the other rows
        const at = gx === 0 && gy === 0 ? (gl === 2 ? -0.1 : st.row) : gy === 0 ? lerp(st.row, st.all * 0.94, Math.abs(gx) / 37) : lerp(st.all, st.out, clamp01((Math.abs(gy) - 1) / 7 + 0.12 * r));
        const hero = gx === 0 && gy === 0, d = hero ? 1.2 : 0.7, land = Math.floor(at * 4) / 4 + (hero ? 1.25 : 0.75), x0 = b - land + d, x = x0 + (x0 > 0 ? this.fell[n] += this.run : 0), over = (hero ? 7 : gy === 0 ? 8 : 26) * V; // (the eye is close to the row: it falls from just above)
        if (x <= 0) { half = 0; ly += over; } // it waits over its place
        else {
          const k = x / d, fall = k < 1 ? 1 - k * k : 0, bounce = k >= 1 ? 0.12 * Math.exp(-(k - 1) * 3) * Math.abs(Math.sin((k - 1) * 5)) : 0;
          ly += over * fall + V * 4 * bounce;
          half *= Math.min(1, x * 6);
          glow += 1.2 * Math.exp(-Math.max(0, x - d) * 2) * (k >= 1 ? 1 : 0);
          // on every beat the row hops, and the first cube rolls over while it is alone; the hop runs out along the row
          const q = clamp01(ph * 1.5 - Math.abs(gx) * 0.012);
          if (this.turned) this.hops[n] = gy === 0 && x - d - since > -1e-6 ? 1 : 0;
          if (this.hops[n]) ly += V * (hero ? 0.75 : 0.45) * q * (1 - q) * 4 * (0.4 + 0.6 * int);
          if (hero && this.alone) ax = ease(q) * Math.PI / 2;
        }
      } else if (ch === 'breakdown') {
        const w = V * 0.28;
        lx += w * Math.sin(t * 0.7 + r * 40); ly += w * Math.sin(t * 0.6 + r * 70 + gx * 0.15); lz += w * Math.sin(t * 0.5 + gx * 0.2);
        ax = 0.12 * Math.sin(t * 0.5 + r * 30); ay = 0.12 * Math.sin(t * 0.43 + r * 60); half *= 0.93;
      } else if (ch === 'drop') {
        if (loose > 0) { const e = loose * loose; lx += (r - 0.5) * 9 * e + lx * 0.25 * e; ly += (((r * 7.3) % 1) - 0.5) * 7 * e; lz += (((r * 3.7) % 1) - 0.2) * 5 * e; ax = e * 9 * (r - 0.5); ay = e * 9 * (((r * 5.1) % 1) - 0.5); }
        glow = 0.2 + 0.4 * Math.exp(-b * 0.8);
      } else if (ch === 'peak') {
        // on the bar a wave goes through the letters: each cube turns over and shows the next colour
        const x = clamp01((barX * 2.2 - (gx + 37) / 74 - 0.15 * r) / 0.22);
        ay = Math.PI * ease(x); hue = (((bar + (x > 0.5 ? 0 : -1)) % 3) + 3) % 3; glow = 0.25 + 1.4 * x * (1 - x);
        lz += V * 2.2 * x * (1 - x);
      } else if (ch === 'outro') {
        const x = ph - Math.abs(gx) * 0.01, tap = x > 0 ? Math.exp(-x * 5) * (1 - Math.exp(-x * 30)) : 0;
        lz -= V * 0.8 * tap * (((gx + 74 + Math.floor(pos) * 5) % 9) < 2 ? 1 : 0); glow = 0.2;
      }
      T[o] = C.x + X.x * lx + Y.x * ly + Z.x * lz; T[o + 1] = C.y + X.y * lx + Y.y * ly + Z.y * lz; T[o + 2] = C.z + X.z * lx + Y.z * ly + Z.z * lz;
      T[o + 3] = half > 0 ? half : 0;
      if (ax === 0 && ay === 0) { T[o + 4] = Q.x; T[o + 5] = Q.y; T[o + 6] = Q.z; T[o + 7] = Q.w; }
      else {
        const sx = Math.sin(ax / 2), cx = Math.cos(ax / 2), sy = Math.sin(ay / 2), cy = Math.cos(ay / 2);
        const px = sx * cy, py = cx * sy, pz = sx * sy, pw = cx * cy; // about x, then about y
        T[o + 4] = Q.w * px + Q.x * pw + Q.y * pz - Q.z * py; T[o + 5] = Q.w * py - Q.x * pz + Q.y * pw + Q.z * px;
        T[o + 6] = Q.w * pz + Q.x * py - Q.y * px + Q.z * pw; T[o + 7] = Q.w * pw - Q.x * px - Q.y * py - Q.z * pz;
      }
      T[o + 8] = hue; T[o + 9] = glow; T[o + 10] = ice; T[o + 11] = 1;
    }
  }

  /** How far its own exit or entrance has it away from its usual picture: 0 at home, 1 gone. */
  private away(f: Frame): number { return f.own ? clamp01(f.exit > 0 ? f.exit : 1 - f.arrive) : 0; }

  /** The beams of light. */
  private shine(f: Frame, hit: number): void {
    const P = this.pose, B = this.beamAt, A = f.colors.a, Bc = f.colors.b, t = num(f.t, 0), stay = 1 - this.away(f);
    let n = 0;
    const put = function (x0: number, y0: number, z0: number, w0: number, x1: number, y1: number, z1: number, w1: number, k: number, e: number): void {
      e *= stay; // its own exit takes them with the cubes
      if (n >= BEAMS || !(e > 0.001)) return;
      const o = n++ * 12;
      B[o] = x0; B[o + 1] = y0; B[o + 2] = z0; B[o + 3] = w0; B[o + 4] = x1; B[o + 5] = y1; B[o + 6] = z1; B[o + 7] = w1;
      B[o + 8] = lerp(A.r, Bc.r, k); B[o + 9] = lerp(A.g, Bc.g, k); B[o + 10] = lerp(A.b, Bc.b, k); B[o + 11] = e;
    };
    const h = function (i: number): number { const x = Math.sin(i * 91.17) * 43758.5453; return x - Math.floor(x); };
    // the lamp the first cube drops into
    const D = P.ld, C = this.C;
    put(C.x, C.y + 2.2 * D, C.z, 0.10 * D, C.x, C.y - 0.95 * D, C.z, 0.5 * D, 0.3, 0.42 * P.cone);
    const water = P.water;
    // one great shaft behind the letters, and thinner ones round it
    put(6, 11, -13, 1.1, -3.5, -8, -10, 3.4, 0.55, 0.30 * water * (0.8 + 0.2 * Math.sin(t * 0.2)));
    if (water > 0.01) for (let i = 0; i < 16; i++) {
      const x = (h(i) - 0.5) * 26 + 1.5 * Math.sin(t * 0.05 + i), z = -4 - 14 * h(i + 40);
      put(x + 3, 9, z, 0.25 + 0.5 * h(i + 9), x - 2.5, -7, z + 1.5, 0.9 + 1.4 * h(i + 20), 0.7, 0.11 * water * (0.45 + 0.55 * Math.sin(t * (0.13 + 0.1 * h(i + 3)) + i * 2.1)));
    }
    if (P.blades > 0.001) {
      // out of the cracks, as far as the wall stands: blades of light that lean away from the middle
      const L = this.laidTo, e = P.blades * (0.35 + 0.65 * hit);
      for (let i = 0; i < 70; i++) {
        const row = Math.floor(h(i + 7) * ROWS), col = Math.floor(h(i + 70) * COLS);
        const x = (col - COLS / 2 + (row % 2 ? 0.25 : -0.25)) * PITCH, y = (row - ROWS / 2 + 1) * PITCH, k = 0.5 + 0.5 * Math.sin(t * (0.5 + h(i)) + i * 1.7);
        put(x, y, WALL_Z + 0.3, 0.02, x * 1.22, y * 1.3, WALL_Z + 3.4 + 1.5 * h(i + 3), 0.16, 0.35, 0.38 * e * k * clamp01((L - (row + 1) / ROWS) * 12));
      }
    }
    if (P.rays > 0.001) for (let i = 0; i < 40; i++) { // through the hole, past us
      const an = i / 40 * TAU + h(i) * 0.12, r = 1 + 3.2 * h(i + 5), e = P.rays * (0.4 + 0.6 * h(i + 11));
      put(this.C.x + r * 1.6 * Math.cos(an), this.C.y + r * 0.45 * Math.sin(an), this.C.z - 0.4, 0.05, r * 8 * Math.cos(an), r * 4.4 * Math.sin(an), -1.5, 0.5, 0.45, 0.45 * e);
    }
    if (P.keys > 0.001) for (let k = 0; k < KEYS; k++) {
      // over a key that sounds, light rises
      const x = (k * KEY + KEY / 2 - NX / 2) * SP;
      for (let j = 0; j < 3; j++) { const z = -3.5 - 4.5 * j, e = this.pressed(k, z); if (e > 0.02) put(x, SEA, z, 0.9, x, SEA + 1.4 + 1.8 * e, z, 0.9, 0.3 + 0.2 * j, 0.13 * e * P.keys); }
    }
    for (let i = n; i < BEAMS; i++) B[i * 12 + 11] = 0;
    this.beamBuffer.needsUpdate = true;
  }

  /** The uniforms: the lights and the air. */
  private paint(f: Frame, s: Story, a: AudioFrame, hit: number, int: number, step: number): void {
    const u = this.u, P = this.pose, cam = this.camera, b = Math.max(0, num(s.beatsIn, 0));
    const away = this.away(f), kick = hit * int;
    setMove(u.uMove.value, away, f.exit > 0 ? false : f.moment === 'drop', f.moveBeats);
    // the burst's own bang: one hit, gone within two beats; in the palette's second colour, so the letters read in it
    this.bang = s.chapter === 'drop' ? 0.9 * Math.exp(-b * 4.5) : this.bang * Math.exp(-step * 4.5);
    const bang = this.bang;
    u.uAir.value.set(P.haze * (1 - 0.5 * away), P.water, P.horizon, P.stars * (1 - away));
    u.uFog.value.set(P.fogA, Math.max(P.fogA + 1, P.fogB), (1 - 0.75 * away) * P.air, bang + (u.uMove.value.z > 1.5 ? 0.5 * away * away : 0));
    u.uHalo.value = P.halo * P.lit * (1 - ease(P.under * 1.4)); // (it goes down with them)
    // the letters' colour, for their halo and their mirror image: the mean of what the cubes show
    let n1 = 0, n2 = 0;
    for (let i = NE; i < this.N; i += 6) { const h = this.cubes[i * STRIDE + 8]; n1 += Math.max(0, 1 - Math.abs(h - 1)); n2 += clamp01(h - 1); }
    const n = Math.ceil((this.N - NE) / 6), k1 = n1 / n, k2 = n2 / n, k0 = 1 - k1 - k2;
    const Bf = full(f.colors.b, this.v0), Cf = full(f.colors.c, this.v1), A = f.colors.a, tint = u.uTint.value;
    tint.set(A.r * k0 + Bf.x * k1 + Cf.x * k2, A.g * k0 + Bf.y * k1 + Cf.y * k2, A.b * k0 + Bf.z * k1 + Cf.z * k2);
    u.uPale.value = Math.min(1.6, 0.6 / Math.max(0.2126 * tint.x + 0.7152 * tint.y + 0.0722 * tint.z, 1e-3));
    u.uStudio.value.set(P.studio, 1 - 0.6 * P.studio, P.beat * P.sweep);
    u.uLight.value.set(P.sun, P.lamp * (1 + 0.35 * kick), P.back, P.edge);
    u.uWall.value.set(P.crack, P.field, P.lit, Math.max(0.05, P.lw / 2));
    u.uGlowDir.value.copy(this.C).addScaledVector(this.Z, -1.2).sub(cam.position).normalize();
    const bx = num(a && a.barPhase, 0) * TAU;
    u.uWave.value = -4.5 + 9 * clamp01(num(a && a.barPhase, 0)); // off the letters at both ends of the bar
    this.v0.set(1, 0, 0).applyQuaternion(cam.quaternion); this.v1.set(0, 1, 0).applyQuaternion(cam.quaternion);
    u.uLampPos.value.copy(cam.position).addScaledVector(this.v1, 1 + 0.35 * Math.sin(bx)).addScaledVector(this.F, -0.5).addScaledVector(this.v0, 0.9 * Math.cos(bx));
    const water = clamp01(P.water), field = clamp01(P.field);
    // the light of the sky: over the shoulder; in the water from high behind the logo; over the sea from behind it, low
    u.uSunDir.value.set(lerp(lerp(-0.45, 0.22, water), 0.35, field), lerp(lerp(0.75, 0.46, water), 0.62, field), lerp(lerp(0.6, -0.86, water), -0.72, field)).normalize().lerp(ABOVE, P.above).normalize();
    const tan = Math.tan(cam.fov * Math.PI / 360);
    u.uPix.value = 2 * tan / Math.max(1, U.uRes.value.y);
    const own = (this.sky.material as THREE.ShaderMaterial).uniforms;
    own.uCamR.value.copy(this.v0); own.uCamU.value.copy(this.v1); own.uFrame.value.set(tan * this.aspect, tan);
    u.uDust.value.set(this.drawn % 16, this.rise, P.dust * (1 - 0.7 * away), 1 + 0.5 * water);
    this.bloom = P.bloom;
  }

  /** The shadow map and the mirrors, drawn before the picture. */
  private passes(first: boolean): void {
    const cam = this.shadowCam, sun = this.u.uSunDir.value, field = clamp01(this.pose.field), size = lerp(9.5, 17, field);
    cam.left = cam.bottom = -size; cam.right = cam.top = size; cam.near = 1; cam.far = 90;
    cam.updateProjectionMatrix();
    cam.position.set(0, lerp(0, -1.5, field), lerp(-7, -11, field)).addScaledVector(sun, 40);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.v0.set(0, lerp(0, -1.5, field), lerp(-7, -11, field)));
    cam.updateMatrixWorld(true);
    this.u.uShadowMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const r = pageRenderer;
    if (!r) return;
    const was = r.getRenderTarget(), face0 = r.getActiveCubeFace();
    if (this.u.uLight.value.x > 0.01) { r.setRenderTarget(this.shadowRt); r.render(this.shadowScene, cam); }
    this.freeze(r, first);
    // one face of the mirrors' map a frame (all six when the scene comes in)
    const cc = this.envCams;
    if (cc.coordinateSystem !== r.coordinateSystem) { cc.coordinateSystem = r.coordinateSystem; cc.updateCoordinateSystem(); }
    cc.position.copy(this.camera.position).lerp(this.C, 0.45);
    if (field > 0) cc.position.y = lerp(cc.position.y, 1.2, field);
    cc.updateMatrixWorld(true);
    const own = (this.envSky.material as THREE.ShaderMaterial).uniforms;
    for (let k = first || !this.envWarm ? 6 : 1; k > 0; k--) {
      const c = cc.children[this.envFace] as THREE.PerspectiveCamera, e = c.matrixWorld.elements;
      own.uCamR.value.set(e[0], e[1], e[2]); own.uCamU.value.set(e[4], e[5], e[6]); own.uCamF.value.set(-e[8], -e[9], -e[10]);
      own.uFrame.value.set(1 / c.projectionMatrix.elements[0], 1 / c.projectionMatrix.elements[5]);
      r.setRenderTarget(this.envRt, this.envFace);
      r.render(this.envScene, c);
      this.envFace = (this.envFace + 1) % 6;
    }
    this.envWarm = true;
    r.setRenderTarget(was, face0);
  }
}
