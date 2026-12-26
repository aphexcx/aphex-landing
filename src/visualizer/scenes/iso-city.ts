// Iso City: the first party of the year. A toy city seen from above, and the Aphex logo as its airship.
//
// The story (story.ts): blocks push up out of bare ground (intro); a busy day, the towers bouncing on the beat
// (groove); night falls, the windows light up one by one and the logo settles on a square the city clears for it
// (breakdown); the towers climb a step every bar, with searchlights and lifts (build); the logo shoots up and the wave
// that runs out from it turns every roof to neon (drop); every roof is a dance floor, with fireworks over the towers
// (peak); before dawn the smoke drifts and the windows go dark street by street (outro).
//
// The logo is one of the city's things, and others go before it: a bank of cotton-wool clouds drifts over it once in the
// groove, the party and the dawn (bankFor), the plane crosses it on every other round, and the towers of a build climb
// until it is behind them: the drop throws it up over their roofs.
//
// It began as a port of 'Genuary 2025 day 5' by Kali, shadertoy.com/view/X3KcWR: an isometric fractal city. His fractal
// (cir1, his maths) is the plan this city stands on: its lines are etched in the bare ground and the square, and it says where the city stands high.
//
// How it is made: one tile of 12 x 12 blocks that repeats, so the camera can travel for ever. Every part of every
// building is one instance of a box or a cylinder. A building is one texel of a small texture written every frame:
// its height, how many of its windows are lit, its neon, its party. The heights are springs, so any chapter can follow
// any other at any moment: the city moves there by itself. The sun is a shadow map of the scene's own.
//
// What it is made of (live/iso-city/, CREDITS.md): the blocks are painted wood, their grain a photograph; what drives, floats
// and flies between them are scans of real wooden toys; the dancers are eight real figures, the trees two scanned ones. All of
// it is drawn as often as it is needed from one mesh each.

import * as THREE from 'three';
import { AudioFrame } from '../audio';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { logoGeometry } from '../logo';
import { Chapter } from '../story';
import { IsoCityHint } from './iso-city-hint';
import { journey, pageRenderer } from './kit';
import { Stock } from '../stock';

// ---------------------------------------------------------------------------------------------------------------
// The city's plan: BLOCKS x BLOCKS blocks of 4 x 4 lots of one unit, a street of one unit between blocks
// ---------------------------------------------------------------------------------------------------------------
const BLOCKS = 12;
const PITCH = 5;                  // a block and its street
export const CITY = BLOCKS * PITCH; // the city repeats every CITY units in x and z
const LOTS = BLOCKS * 4;
const STATE_W = 64, STATE_H = 32; // the buildings' texture: one texel each
const RAIL_AT = [25, 45], RAIL_Y = 0.95; // the avenues the monorail runs over (along z, along x), and how high
const CANAL = 40;                 // the canal takes this street, along z

/** What an instance is made of (iSty.x). */
const K = { GRID: 0, GLASS: 1, RIBBON: 2, FINS: 3, OLD: 4, METAL: 5, TRACK: 5.3, CLOTH: 6, LAMP: 7, SCREEN: 8, CRANE: 9, WHEEL: 10 };

export interface Building {
  x: number; z: number;     // its middle, in the tile
  h: number;                // its height by day
  r: number;                // half its width
  top: number;              // how far its chimneys and masts stand over its roof
  climb: number;            // how much of a build it climbs (0..1)
  order: number;            // 0..1: its own place among its neighbours when things happen one by one
  street: number;           // the street it stands on (the outro's order)
  beat: 0 | 1;              // which of two beats it bounces on
  bounce: number;
  turn: number;             // its turn in an intro: 0 rises first
  y: number; v: number;     // its height now, a spring
  neon: number;
  lead: number;             // 1: it is one of the roofs that lead the party just now
  party: number;
  lit: number;
}

export interface Parts { lot: number[]; box: number[]; y: number[]; sty: number[] }
export interface Roof { b: number; x: number; z: number; hx: number; hz: number; f: number; a: number; many?: number; round: boolean }
export interface Plan {
  sights: Array<[number, number, boolean]>; // what the camera travels between: the stages, the wheels, the parks, the canal, the high quarters; true: people party there
  squares: Array<[number, number]>; // the middles of the blocks a square can take: no landmark, no rail, no canal
  buildings: Building[];
  boxes: Parts;
  tubes: Parts;
  roofs: Roof[];            // the open roofs, where people can dance
  lots: Float32Array;       // per lot: its building, its kind of ground (0 built, 1 park, 2 square, 3 yard)
  trees: number[];          // ten numbers a tree: its building's middle and texel, its place from there (x, z), the height it stands at (share, more), its seed, its height
  masts: Array<[number, number, number]>; // where a searchlight stands: building, offset x, z
  stacks: Array<[number, number, number, number]>; // chimneys: building, offset x, z, height above the roof line
}

/** A small seeded random source (mulberry32): the city is the same city every night. */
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

/** Kali's cir1 (his maths), read as how tall the city stands at a block. */
function kali(x: number, y: number): number {
  let kx = 1000, ky = 1000;
  for (let i = 0; i < 7; i++) {
    const c = Math.min(5, Math.max(0.3, x * y));
    x = Math.abs(x) / c - 1; y = Math.abs(y) / c - 1;
    kx = Math.min(kx, Math.abs(x)); ky = Math.min(ky, Math.abs(y));
  }
  return Math.exp(-0.5 * kx) - Math.exp(-ky) * 0.1;
}

/** Builds the city: which building stands where, and every part of it. */
export function planCity(): Plan {
  const rnd = seeded(20270101);
  const buildings: Building[] = [];
  const boxes: Parts = { lot: [], box: [], y: [], sty: [] };
  const tubes: Parts = { lot: [], box: [], y: [], sty: [] };
  const roofs: Roof[] = [];
  const masts: Plan['masts'] = [];
  const trees: number[] = [];
  const stacks: Plan['stacks'] = [];
  const lots = new Float32Array(LOTS * LOTS * 4);
  const squares: Plan['squares'] = [];
  const sights: Plan['sights'] = [[CANAL, 13, true], [CANAL, 38, true], [22, 27, false], [18, 52, false], [52, 47, false]];
  const pick = function <T>(a: T[]): T { return a[Math.min(a.length - 1, Math.floor(rnd() * a.length))]; };

  // the building under construction
  let id = 0, bx = 0, bz = 0, seed = 0;
  function found(x: number, z: number, h: number, climb: number): void {
    id = buildings.length; bx = x; bz = z; seed = rnd();
    // the street it stands on: the nearest one (0..11 along z, 12..23 along x)
    const lx = Math.round(x / PITCH), lz = Math.round(z / PITCH);
    const street = Math.abs(x - lx * PITCH) <= Math.abs(z - lz * PITCH) ? lx % BLOCKS : BLOCKS + lz % BLOCKS;
    buildings.push({ x, z, h, r: 0, top: 0, climb, order: rnd(), street, turn: 0,
      beat: (Math.floor(x / PITCH) + Math.floor(z / PITCH)) % 2 as 0 | 1, bounce: 0.5 + rnd() * 0.5, y: h, v: 0, neon: 0, lead: 1, party: 0, lit: 0 });
  }
  /** One part: middle, half sizes, from f0 * height + a0 up to f1 * height + a1; `open`: a roof to dance on. */
  function part(to: Parts, x: number, z: number, hx: number, hz: number, f0: number, a0: number, f1: number, a1: number, kind: number, o: { taper?: number; open?: boolean; seed?: number } = {}): void {
    to.lot.push(bx, bz, (id % STATE_W + 0.5) / STATE_W, (Math.floor(id / STATE_W) + 0.5) / STATE_H);
    to.box.push(x, z, hx, hz);
    to.y.push(f0, a0, f1, a1);
    to.sty.push(kind, o.seed === undefined ? seed : o.seed, o.taper === undefined ? 1 : o.taper, (o.open ? 1 : 0) + (to === tubes ? 2 : 0));
    if (o.open) roofs.push({ b: id, x, z, hx, hz, f: f1, a: a1, round: to === tubes });
    if (f1 >= 0.7) buildings[id].top = Math.max(buildings[id].top, a1);
    buildings[id].r = Math.max(buildings[id].r, Math.min(1.2, Math.max(Math.abs(x) + hx, Math.abs(z) + hz)));
  }
  const box = part.bind(null, boxes), tube = part.bind(null, tubes);

  /** What stands on a roof: machines, a water tower, a stair house, an antenna. */
  function roofThings(x: number, z: number, hx: number, hz: number, f: number, a: number, many: number): void {
    for (let i = 0; i < many; i++) {
      const s = 0.05 + rnd() * 0.06, sx = (rnd() < 0.5 ? -1 : 1) * (hx - s - 0.07), sz = (rnd() * 2 - 1) * (hz - s - 0.07);
      const r = rnd();
      if (r < 0.5) { // an air machine with its fan
        box(x + sx, z + sz, s, s * 0.8, f, a, f, a + 0.07 + rnd() * 0.05, K.METAL, { seed: rnd() });
      } else if (r < 0.72) { // a water tower on its legs
        tube(x + sx, z + sz, 0.02, 0.02, f, a, f, a + 0.09, K.METAL, { seed: rnd() });
        tube(x + sx, z + sz, 0.075, 0.075, f, a + 0.09, f, a + 0.22, K.METAL, { seed: rnd() });
        tube(x + sx, z + sz, 0.085, 0.085, f, a + 0.22, f, a + 0.29, K.METAL, { taper: 0.05, seed: rnd() });
      } else if (r < 0.9) { // the stair house
        box(x + sx, z + sz, s * 1.1, s * 1.1, f, a, f, a + 0.14, K.GRID, { seed: rnd() });
      } else {
        tube(x + sx, z + sz, 0.012, 0.012, f, a, f, a + 0.5, K.METAL, { taper: 0.4 });
        box(x + sx, z + sz, 0.018, 0.018, f, a + 0.5, f, a + 0.54, K.LAMP);
      }
    }
  }
  function spire(x: number, z: number, r: number, f: number, a: number, len: number): void {
    tube(x, z, r, r, f, a, f, a + len, K.METAL, { taper: 0.1 });
    box(x, z, 0.022, 0.022, f, a + len, f, a + len + 0.05, K.LAMP);
  }
  /** A tower: k is its size (1 for one lot, 2 for four). */
  function tower(x: number, z: number, h: number, k: number): void {
    found(x, z, h, 0.55 + rnd() * 0.45);
    const s = k === 2 ? 1.9 : 1, w = 0.4 * s;
    const face = pick([K.GRID, K.GLASS, K.RIBBON, K.FINS, K.GLASS]);
    const type = Math.floor(rnd() * 6);
    if (type === 0) { // a slab on a podium
      const nx = rnd() < 0.5 ? w : w * 0.62, nz = nx === w ? w * 0.62 : w;
      box(0, 0, w * 1.1, w * 1.1, 0, 0, 0, 0.3 * s, K.GRID);
      box(0, 0, nx, nz, 0, 0.3 * s, 1, 0, face, { open: true });
      roofThings(0, 0, nx, nz, 1, 0, 1 + k);
    } else if (type === 1) { // set back twice, with a spire
      box(0, 0, w * 1.08, w * 1.08, 0, 0, 0.45, 0, face, { open: k === 2 });
      box(0, 0, w * 0.82, w * 0.82, 0.45, 0, 0.78, 0, face);
      box(0, 0, w * 0.55, w * 0.55, 0.78, 0, 1, 0, face);
      box(0, 0, w * 0.36, w * 0.36, 1, 0, 1, 0.12 * s, K.METAL, { taper: 0.4 });
      spire(0, 0, 0.035 * s, 1, 0.12 * s, 0.7 * s);
      if (k === 2) masts.push([id, w * 0.95, w * 0.95]);
    } else if (type === 2) { // twins with a bridge
      const g = w * 0.52, t = w * 0.46;
      box(0, 0, w * 1.08, w * 1.08, 0, 0, 0, 0.22 * s, K.GRID);
      box(-g, 0, t, w * 0.8, 0, 0.22 * s, 1, 0, face, { open: k === 2 });
      box(g, 0, t, w * 0.8, 0, 0.22 * s, 0.82, 0, face, { open: k === 2, seed: seed * 0.97 });
      box(0, 0, w * 0.2, w * 0.2, 0.55, 0, 0.55, 0.12 * s, K.GLASS);
      roofThings(-g, 0, t, w * 0.8, 1, 0, k);
      roofThings(g, 0, t, w * 0.8, 0.82, 0, k);
    } else if (type === 3) { // round
      tube(0, 0, w * 1.05, w * 1.05, 0, 0, 0, 0.25 * s, K.GRID);
      tube(0, 0, w * 0.88, w * 0.88, 0, 0.25 * s, 0.92, 0, face === K.FINS ? K.RIBBON : face);
      tube(0, 0, w * 0.96, w * 0.96, 0.92, 0, 0.92, 0.1 * s, K.METAL, { open: true });
      tube(0, 0, w * 0.4, w * 0.4, 0.92, 0.1 * s, 1, 0.05, K.GLASS);
      if (k === 2) spire(0, 0, 0.03, 1, 0.05, 0.6);
      masts.push([id, w * 0.6, 0]);
    } else if (type === 4) { // a crown that narrows to a point
      box(0, 0, w, w, 0, 0, 0.84, 0, face);
      box(0, 0, w * 0.9, w * 0.9, 0.84, 0, 0.84, 0.08 * s, K.METAL);
      box(0, 0, w * 0.86, w * 0.86, 0.84, 0.08 * s, 1, 0.2 * s, K.GLASS, { taper: 0.08 });
      spire(0, 0, 0.02 * s, 1, 0.18 * s, 0.35 * s);
    } else { // stacked, each floor plan shifted
      const q = w * 0.14;
      box(-q, q, w * 0.9, w * 0.9, 0, 0, 0.36, 0, face, { open: k === 2 });
      box(q, -q, w * 0.82, w * 0.82, 0.36, 0, 0.7, 0, pick([K.GLASS, K.RIBBON, K.GRID]), { open: k === 2 });
      box(-q, -q * 0.4, w * 0.7, w * 0.7, 0.7, 0, 1, 0, face, { open: true });
      roofThings(-q, -q * 0.4, w * 0.7, w * 0.7, 1, 0, 1 + k);
    }
  }
  /** A house of a few floors. */
  function mid(x: number, z: number, wx: number, wz: number, h: number): void {
    found(x, z, h, 0.25 + rnd() * 0.5);
    const face = pick([K.GRID, K.GRID, K.RIBBON, K.OLD, K.FINS]);
    const notch = rnd();
    if (notch < 0.3 && wx > 0.6) { // an L round a yard
      box(-wx * 0.45, 0, wx * 0.5, wz, 0, 0, 1, 0, face, { open: true });
      box(wx * 0.5, wz * 0.45, wx * 0.45, wz * 0.5, 0, 0, 0.72, 0, face, { open: true });
      roofThings(-wx * 0.45, 0, wx * 0.5, wz, 1, 0, 3);
    } else {
      box(0, 0, wx, wz, 0, 0, 1, 0, face, { open: true });
      if (notch > 0.72) box(wx * 0.2, -wz * 0.2, wx * 0.5, wz * 0.5, 1, 0, 1, 0.2, face, { seed: rnd() });
      roofThings(0, 0, wx, wz, 1, 0, wx * wz > 0.4 ? 4 : 2);
    }
    if (rnd() < 0.09) { // a sign on the roof
      const alongX = rnd() < 0.5, l = Math.min(0.8, (alongX ? wx : wz) * 0.92);
      box(alongX ? 0 : -wx * 0.85, alongX ? -wz * 0.85 : 0, alongX ? l : 0.02, alongX ? 0.02 : l, 1, 0.08, 1, 0.62, K.SCREEN, { seed: rnd() });
    }
  }
  /** Four little houses with hipped roofs. */
  function cottages(x: number, z: number): void {
    found(x, z, 0.32 + rnd() * 0.22, 0.12);
    for (let i = 0; i < 4; i++) {
      const cx = (i % 2 ? 0.24 : -0.24), cz = (i < 2 ? 0.24 : -0.24), s = rnd(), hx = 0.15 + rnd() * 0.05, hz = 0.15 + rnd() * 0.05;
      const f = 0.7 + rnd() * 0.5;
      box(cx, cz, hx, hz, 0, 0, f, 0, K.OLD, { seed: s });
      box(cx, cz, hx * 1.14, hz * 1.14, f, 0, f, 0.15, K.METAL, { taper: 0.25, seed: 0.1 + s * 0.2 });
      if (rnd() < 0.5) box(cx + hx * 0.5, cz, 0.025, 0.025, f, 0, f, 0.2, K.OLD, { seed: s });
    }
  }
  function works(x: number, z: number): void { // tanks, pipes and chimneys
    found(x, z, 0.75 + rnd() * 0.4, 0.3);
    box(0, 0, 0.95, 0.95, 0, 0, 0, 0.06, K.METAL, { seed: 0.9 });
    for (let i = 0; i < 3; i++) {
      const r = 0.2 + rnd() * 0.12, tx = -0.6 + i * 0.6, tz = -0.5;
      tube(tx, tz, r, r, 0, 0.06, 0.8 + rnd() * 0.3, 0, K.METAL, { seed: rnd() });
      tube(tx, tz, r * 0.94, r * 0.94, 0.8, 0.02, 0.8, 0.2, K.METAL, { taper: 0.3, seed: rnd() });
    }
    box(0.1, 0.45, 0.72, 0.32, 0, 0.06, 0.7, 0, K.RIBBON);
    for (let i = 0; i < 4; i++) box(-0.44 + i * 0.36, 0.45, 0.16, 0.32, 0.7, 0, 0.7, 0.16, K.GLASS, { taper: 0.35 }); // a saw-tooth roof
    box(0, -0.1, 0.8, 0.035, 0, 0.36, 0, 0.43, K.METAL, { seed: 0.35 });
    box(0, -0.02, 0.8, 0.025, 0, 0.22, 0, 0.27, K.METAL, { seed: 0.6 });
    for (let i = 0; i < 2; i++) {
      const sx = 0.62 + i * 0.22, top = 1.0 + rnd() * 0.5;
      tube(sx, -0.1 - i * 0.1, 0.075, 0.075, 0, 0.06, 1, top, K.METAL, { taper: 0.7, seed: 0.2 });
      box(sx, -0.1 - i * 0.1, 0.02, 0.02, 1, top, 1, top + 0.04, K.LAMP);
      stacks.push([id, sx, -0.1 - i * 0.1, top]);
    }
  }
  function tree(x: number, z: number, s: number): void {
    trees.push(bx, bz, (id % STATE_W + 0.5) / STATE_W, (Math.floor(id / STATE_W) + 0.5) / STATE_H, x, z, 0, 0, rnd(), 0.4 * s);
    buildings[id].r = Math.max(buildings[id].r, Math.min(1.2, Math.max(Math.abs(x), Math.abs(z)) + 0.1 * s));
  }
  function wheel(x: number, z: number): void { // a big wheel, on the beat
    found(x, z, 3.4, 0.35);
    const R = 1.45, hub = 0.5;
    box(0, 0, 1.0, 0.5, 0, 0, 0, 0.08, K.METAL, { seed: 0.8, open: true });
    for (let s = -1; s <= 1; s += 2) for (let q = -1; q <= 1; q += 2) box(q * 0.32, s * 0.3, 0.035, 0.035, 0, 0.08, hub, 0, K.METAL, { seed: 0.3 });
    const n = 24;
    for (let i = 0; i < n; i++) {
      const an = i / n;
      // K.WHEEL reads its box as (angle, distance from the hub, half length along, half depth) and its y as (hub, half radial, 0, light)
      for (let s = -1; s <= 1; s += 2) boxes.lot.push(bx, bz, (id % STATE_W + 0.5) / STATE_W, (Math.floor(id / STATE_W) + 0.5) / STATE_H),
        boxes.box.push(an, R, R * Math.PI / n * 1.02, 0.02), boxes.y.push(hub, 0.028, s * 0.16, 1), boxes.sty.push(K.WHEEL, an, 1, 0);
      if (i % 2 === 0) {
        boxes.lot.push(bx, bz, (id % STATE_W + 0.5) / STATE_W, (Math.floor(id / STATE_W) + 0.5) / STATE_H);
        boxes.box.push(an, R * 0.5, 0.012, 0.012); boxes.y.push(hub, R * 0.5, 0, 0.5); boxes.sty.push(K.WHEEL, an, 1, 0);
        boxes.lot.push(bx, bz, (id % STATE_W + 0.5) / STATE_W, (Math.floor(id / STATE_W) + 0.5) / STATE_H);
        boxes.box.push(an, R + 0.12, 0.09, 0.1); boxes.y.push(hub, 0.08, 0, 0.25); boxes.sty.push(K.WHEEL, an, 1, 1);
      }
    }
  }
  function stage(x: number, z: number): void { // the party's stage: a wall of light under a truss, and the crowd's ground before it
    found(x, z, 1.5, 0.35);
    box(0, -1.35, 1.7, 0.5, 0, 0, 0, 0.16, K.METAL, { seed: 0.9 });
    box(0, -1.72, 1.35, 0.03, 0, 0.2, 0.92, 0, K.SCREEN, { seed: 0.5 });
    box(-1.72, -1.5, 0.2, 0.04, 0, 0.2, 0.72, 0, K.SCREEN, { seed: 0.21 }); box(1.72, -1.5, 0.2, 0.04, 0, 0.2, 0.72, 0, K.SCREEN, { seed: 0.79 });
    for (let s = -1; s <= 1; s += 2) {
      box(s * 1.48, -1.0, 0.045, 0.045, 0, 0, 1, 0.1, K.METAL, { seed: 0.4 }); box(s * 1.48, -1.75, 0.045, 0.045, 0, 0, 1, 0.1, K.METAL, { seed: 0.4 });
      box(s * 1.3, -0.95, 0.08, 0.07, 0.35, 0, 0.9, 0, K.METAL, { seed: 0.72 }); // the speakers
      box(s * 1.48, -1.0, 0.03, 0.03, 1, 0.1, 1, 0.16, K.LAMP);
      masts.push([id, s * 1.4, -1.4]);
    }
    box(0, -1.0, 1.55, 0.05, 1, 0, 1, 0.09, K.METAL, { seed: 0.4 }); box(0, -1.75, 1.55, 0.05, 1, 0, 1, 0.09, K.METAL, { seed: 0.4 });
    box(0, -1.38, 1.6, 0.45, 1, 0.09, 1, 0.13, K.METAL, { seed: 0.7 });
    box(0, 1.0, 0.24, 0.2, 0, 0, 0, 0.2, K.METAL, { seed: 0.7 }); // the mixing desk
    roofs.push({ b: id, x: 0, z: 0.25, hx: 1.8, hz: 1.0, f: 0, a: 0, many: 190, round: false });
  }
  function crane(x: number, z: number, h: number): void {
    // on the building just founded: a mast beside it and a jib that turns; its roof has no pool, garden or landing place
    const u = (id % STATE_W + 0.5) / STATE_W, v = (Math.floor(id / STATE_W) + 0.5) / STATE_H, what = seed * 23 % 1, plain = what < 0.62 ? seed + (0.64 - what) / 23 : seed;
    for (let o = boxes.lot.length - 4; o >= 0 && boxes.lot[o + 2] === u && boxes.lot[o + 3] === v; o -= 4) if (boxes.sty[o + 1] === seed) boxes.sty[o + 1] = plain;
    const a = 0.75;
    box(x, z, 0.03, 0.03, 0, 0, 1, a, K.METAL, { seed: 0.42 });
    const j = function (o: number, hx: number, hz: number, a0: number, a1: number, lamp?: boolean): void {
      box(x, z, hx, hz, 1, a + a0, 1, a + a1, K.CRANE, { seed: h, taper: 1 });
      boxes.sty[boxes.sty.length - 1] = o; if (lamp) boxes.sty[boxes.sty.length - 4] = K.CRANE;
    };
    j(0.42, 0.55, 0.02, 0, 0.04); j(-0.26, 0.14, 0.03, 0, 0.04); j(-0.36, 0.05, 0.045, -0.09, 0.02); j(0.0, 0.035, 0.04, -0.05, 0.12); j(0.7, 0.006, 0.006, -0.42, 0); j(0.7, 0.04, 0.03, -0.48, -0.42);
  }

  // ---- The blocks ----
  const special: { [k: string]: string } = { '2,3': 'park', '8,1': 'park', '5,9': 'park', '10,6': 'park', '0,7': 'park', '3,7': 'wheel', '9,10': 'wheel', '6,4': 'square', '1,10': 'square', '11,3': 'square', '4,6': 'stage', '7,2': 'stage', '0,3': 'stage', '10,8': 'stage' };
  for (let j = 0; j < BLOCKS; j++) for (let i = 0; i < BLOCKS; i++) {
    const x0 = i * PITCH + 0.5, z0 = j * PITCH + 0.5; // the block's corner
    const what = special[i + ',' + j] || '';
    const first = buildings.length;
    const u = 2 * Math.PI / BLOCKS;
    // how tall the block stands: two high quarters in the tile, broken up by his fractal
    const high = 0.5 + 0.28 * Math.cos(u * (i - 4)) * Math.cos(u * (j - 5)) + 0.26 * Math.cos(2 * u * (i - 5) + 1) * Math.cos(u * (j - 4)) + 0.9 * (kali(i * 0.37 - 2, j * 0.41 - 2.2) - 0.72);
    let ground = 0;
    if (what) sights.push([x0 + 2, z0 + 2, what === 'stage' || what === 'wheel']);
    if (!what && [CANAL].concat(RAIL_AT[0]).every(function (q) { return Math.abs(x0 + 2 - q) > 3; }) && Math.abs(z0 + 2 - RAIL_AT[1]) > 3) squares.push([x0 + 2, z0 + 2]);
    if (what === 'park') {
      ground = 1;
      found(x0 + 2, z0 + 2, 1, 0);
      for (let n = 0; n < 34; n++) {
        const an = rnd() * 6.283, r = 0.95 + rnd() * 0.95, tx = Math.cos(an) * r, tz = Math.sin(an) * r;
        tree(tx, tz, 0.8 + rnd() * 0.9);
      }
      for (let c = 0; c < 4; c++) for (let n = 0; n < 3; n++) tree((c % 2 ? 1 : -1) * (1.55 + rnd() * 0.3), (c < 2 ? 1 : -1) * (1.55 + rnd() * 0.3), 1 + rnd() * 0.8);
      tube(0.95, -0.2, 0.2, 0.2, 0, 0, 0, 0.05, K.METAL, { seed: 0.8 }); // a bandstand
      for (let n = 0; n < 6; n++) box(0.95 + Math.cos(n * 1.047) * 0.17, -0.2 + Math.sin(n * 1.047) * 0.17, 0.01, 0.01, 0, 0.05, 0, 0.26, K.METAL, { seed: 0.8 });
      tube(0.95, -0.2, 0.23, 0.23, 0, 0.26, 0, 0.4, K.METAL, { taper: 0.05, seed: 0.1 });
    } else if (what === 'wheel') {
      ground = 2;
      wheel(x0 + 2, z0 + 1.5);
      found(x0 + 2, z0 + 3.4, 0.3, 0.1);
      for (let n = 0; n < 6; n++) { // the fair's stalls
        box(-1.6 + n * 0.62, 0.05, 0.2, 0.16, 0, 0, 1, 0, K.CLOTH, { seed: rnd() });
        box(-1.6 + n * 0.62, 0.05, 0.23, 0.19, 1, 0, 1, 0.13, K.CLOTH, { taper: 0.1, seed: rnd() });
      }
      for (let n = 0; n < 7; n++) tree(-1.8 + n * 0.6, -3.1, 0.9 + rnd() * 0.4);
    } else if (what === 'stage') {
      ground = 2;
      stage(x0 + 2, z0 + 2);
      found(x0 + 2, z0 + 3.8, 0.3, 0.05);
      for (let n = 0; n < 7; n++) box(-1.65 + n * 0.55, 0, 0.17, 0.12, 0, 0, 1, 0, K.CLOTH, { seed: rnd() });
    } else if (what === 'square') {
      ground = 2;
      found(x0 + 2, z0 + 2, 1.7, 0.2);
      box(0, 0, 0.34, 0.34, 0, 0, 0, 0.1, K.METAL, { seed: 0.7 });
      box(0, 0, 0.16, 0.16, 0, 0.1, 1, 0, K.FINS, { taper: 0.55 });
      box(0, 0, 0.09, 0.09, 1, 0, 1, 0.2, K.GLASS, { taper: 0 });
      for (let n = 0; n < 8; n++) { tree(-1.75 + n * 0.5, 1.75, 1); tree(-1.75 + n * 0.5, -1.75, 1); }
      for (let c = 0; c < 4; c++) { found(x0 + (c % 2 ? 3.45 : 0.55), z0 + 2, 0.5, 0.1); if (c < 2) { box(0, 0, 0.35, 0.9, 0, 0, 1, 0, K.OLD, { open: true }); roofThings(0, 0, 0.35, 0.9, 1, 0, 3); } }
    } else if (high < 0.3) {
      if (rnd() < 0.5) {
        ground = 3;
        for (let n = 0; n < 4; n++) works(x0 + 1 + (n % 2) * 2, z0 + 1 + (n >> 1) * 2);
      } else for (let n = 0; n < 16; n++) {
        if (rnd() < 0.82) cottages(x0 + 0.5 + n % 4, z0 + 0.5 + (n >> 2)); else mid(x0 + 0.5 + n % 4, z0 + 0.5 + (n >> 2), 0.42, 0.42, 0.7 + rnd() * 0.5);
      }
    } else {
      // quarters of 2 x 2 lots, each one big tower, four lots, or two halves
      for (let q = 0; q < 4; q++) {
        const qx = x0 + 1 + (q % 2) * 2, qz = z0 + 1 + (q >> 1) * 2;
        const h = high * (0.75 + rnd() * 0.6);
        const r = rnd();
        if (h > 0.6 && r < 0.4) tower(qx, qz, 1.5 + h * 1.9 + (rnd() < 0.16 ? 1.0 : 0), 2);
        else if (r < 0.5) mid(qx, qz, 0.92, 0.92, 0.5 + h * 0.9);
        else if (r < 0.64) { mid(qx - 0.5, qz, 0.44, 0.94, 0.5 + h * 1.2); mid(qx + 0.5, qz, 0.44, 0.94, 0.45 + h * 0.8); }
        else if (r < 0.76) { mid(qx, qz - 0.5, 0.94, 0.44, 0.5 + h * 1.2); mid(qx, qz + 0.5, 0.94, 0.44, 0.45 + h * 0.8); }
        else for (let n = 0; n < 4; n++) {
          const lx = qx - 0.5 + n % 2, lz = qz - 0.5 + (n >> 1), hh = h * (0.7 + rnd() * 0.7);
          if (hh > 0.42 && rnd() < 0.55) tower(lx, lz, 0.9 + hh * 1.9, 1); else mid(lx, lz, 0.43, 0.43, 0.4 + hh * 1.0);
        }
        if (h > 0.45 && rnd() < 0.24) crane(rnd() < 0.5 ? 0.42 : -0.42, 0.42, rnd());
      }
    }
    // which building each lot of the block belongs to: the nearest one
    for (let n = 0; n < 16; n++) {
      const lx = x0 + 0.5 + n % 4, lz = z0 + 0.5 + (n >> 2);
      let best = first, bd = 1e9;
      for (let k = first; k < buildings.length; k++) {
        const d = Math.max(Math.abs(buildings[k].x - lx), Math.abs(buildings[k].z - lz));
        if (d < bd) { bd = d; best = k; }
      }
      const o = ((j * 4 + (n >> 2)) * LOTS + i * 4 + n % 4) * 4;
      lots[o] = best; lots[o + 1] = ground;
    }
  }
  // ---- The monorail: a beam on pylons over two of the avenues, all the way round the tile ----
  for (let line = 0; line < 2; line++) for (let k = 0; k < BLOCKS; k++) {
    const at = RAIL_AT[line], mid = k * PITCH + PITCH / 2;
    found(line ? mid : at, line ? at : mid, 1, 0);
    box(0, 0, line ? PITCH / 2 : 0.15, line ? 0.15 : PITCH / 2, 0, RAIL_Y - 0.09, 0, RAIL_Y, K.TRACK, { seed: 0.55 });
    for (let e = -1; e <= 1; e += 2) box(line ? e * 1.25 : 0, line ? 0 : e * 1.25, 0.04, 0.04, 0, 0, 0, RAIL_Y - 0.09, K.METAL, { seed: 0.7 });
  }
  // ---- The roof gardens: small trees round their edge ----
  const p = boxes;
  for (let o = 0; o < p.lot.length; o += 4) {
    const what = p.sty[o + 1] * 23 % 1, hx = p.box[o + 2], hz = p.box[o + 3];
    if (p.sty[o] > 4.5 || p.sty[o + 3] !== 1 || what < 0.22 || what >= 0.5 || Math.min(hx, hz) < 0.3) continue; // (an open roof the city's shader makes a garden of, and a large one)
    const n = 3 + Math.floor((hx + hz) * 4);
    for (let k = 0; k < n; k++) {
      const an = (k + 0.7 * rnd()) / n * 6.283, c = Math.cos(an), q = Math.sin(an), m = 0.6 / Math.max(Math.abs(c), Math.abs(q));
      trees.push(p.lot[o], p.lot[o + 1], p.lot[o + 2], p.lot[o + 3], p.box[o] + c * m * hx, p.box[o + 1] + q * m * hz, p.y[o + 2], p.y[o + 3], rnd(), 0.17 + 0.09 * rnd());
    }
  }
  return { buildings, boxes, tubes, roofs, lots, trees, masts, stacks, squares, sights };
}

// ---------------------------------------------------------------------------------------------------------------
// The shaders
// ---------------------------------------------------------------------------------------------------------------

/** What every shader of the city shares: the state's texture, the light, the logo's place on the screen. */
const SHARED = /* glsl */ `
uniform sampler2D uState;   // a building: height, windows lit, neon, party
uniform vec4 uTile;         // the ground point in the middle of the picture (x, z), the city's period, 1 / period
uniform float uClock;       // the music's beat position, mod 64 (it runs on through every cue and loop): for what turns and sways
uniform float uBars;        // beats since the last phrase line the music set, mod 64: for what has its place in a bar
uniform float uLift;        // how far the lifts have run
uniform mat4 uSunMat;       // world -> the shadow map
uniform vec3 uSunDir, uSunCol, uSkyCol, uStreetCol, uMistCol;
uniform vec3 uHa, uHb, uHc; // the palette's colours at full strength
uniform vec4 uMood;         // night, dawn, party, build
uniform vec4 uWaveA, uWaveB; // a ring of light on the ground: middle (x, z), radius, strength
uniform vec4 uFrontC;       // its own exit and entrance: the front's middle (x, z), radius, width (width 0: none)
uniform vec4 uFire[4];      // a firework's light: where, and how strong
uniform vec3 uFireCol[4];
uniform vec4 uShip;         // the logo: its middle in the world, and its half width
uniform vec4 uShipMat;      // screen (heights from the middle) -> logo plane, 2 x 2
uniform vec4 uShipAt;       // the logo's middle on the screen, how much darker the city is behind it, its light on the city
uniform vec4 uMist;         // how thick, its height, its drift (x, z)

float sdown(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); } // 1 below lo, 0 above hi
vec2 near(vec2 p) { vec2 d = p - uTile.xy; return uTile.xy + d - uTile.z * floor(d * uTile.w + 0.5); } // the copy the camera sees
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}
uniform vec4 uSquare;  // the square the city clears for the logo: its middle (x, z), its half width, how far it is there
uniform float uSquareD; // its half depth
uniform vec4 uSquareB; // which way it lies (cos, sin), how far the build has filled its dial, the plan's glow
// how much of the city stands at a ground point while its own exit or entrance plays
float standing(vec2 w) {
  if (uFrontC.w <= 0.0) return 1.0;
  float s = clamp((uFrontC.z - length(w - uFrontC.xy)) / uFrontC.w, 0.0, 1.0);
  return s * s * (3.0 - 2.0 * s);
}
// 0 on the square, 1 off it: nothing drives over it
float offSquare(vec2 w) {
  vec2 d = w - uSquare.xy; d = abs(vec2(dot(d, uSquareB.xy), dot(d, vec2(-uSquareB.y, uSquareB.x)))) - vec2(uSquare.z, uSquareD) - 0.7;
  return max(smoothstep(0.0, 0.5, max(d.x, d.y)), 1.0 - uSquare.w);
}
`;

const PLACE = /* glsl */ `
attribute vec4 iLot;  // the building's middle (x, z), its texel
attribute vec4 iBox;  // the part's middle (x, z) from there, its half sizes
attribute vec4 iY;    // from iY.x * height + iY.y up to iY.z * height + iY.w
attribute vec4 iSty;  // kind, seed, how wide its top is (1: as its foot), 1: a roof to dance on (+ 2: a round part)
void place(out vec3 w, out vec3 n, out vec3 l, out vec3 dim, out vec4 st) {
  st = texture2D(uState, iLot.zw);
  float H = max(st.x, 0.0), s = min(1.0, H * 2.5);
  vec2 at = near(iLot.xy);
  n = normal;
  if (iSty.x > 9.5) { // the big wheel: a part stands at an angle round the hub, and the whole turns a sixteenth a beat
    float a = (iBox.x + uClock / 32.0) * TAU, c = cos(a), q = sin(a);
    vec2 r = vec2(position.x * iBox.z, (position.y * 2.0 - 1.0) * iY.y);
    if (iSty.w > 0.5) { vec2 k = r; r = vec2(0.0); w = vec3(c * iBox.y + k.x, q * iBox.y + k.y - 0.06, 0.0); } // a cabin hangs level
    else { w = vec3(c * (iBox.y + r.y) + q * r.x, q * (iBox.y + r.y) - c * r.x, 0.0); n = vec3(c * normal.y + q * normal.x, q * normal.y - c * normal.x, normal.z); } // x along the rim, y away from the hub
    w.y = w.y * s + iY.x * H; w.x *= s;
    l = vec3(position.x * iBox.z, position.y * iY.y * 2.0, position.z * iBox.w); dim = vec3(iBox.z, iBox.w, iY.y * 2.0);
    w.z = position.z * iBox.w + iY.z; w.xz += at; w.y -= 0.03 * (1.0 - s);
    return;
  }
  float y0 = iY.x * H + iY.y * s, y1 = iY.z * H + iY.w * s, hh = max(y1 - y0, 1e-3);
  float t = mix(1.0, iSty.z > 0.999 || iSty.x > 8.5 ? 1.0 : iSty.z, position.y);
  l = vec3(position.x * iBox.z * t, position.y * hh, position.z * iBox.w * t);
  dim = vec3(iBox.zw, hh);
  if (abs(normal.y) < 0.5 && iSty.z < 0.999 && iSty.x < 8.5) n = normalize(vec3(normal.x, (1.0 - iSty.z) * min(iBox.z, iBox.w) / hh, normal.z));
  vec3 p = vec3(l.x, y0 + l.y, l.z);
  if (iSty.x > 8.5) { // a crane's jib turns about its mast
    float a = iSty.y * TAU + sin(uClock * TAU / 32.0 + iSty.y * 40.0) * 1.3;
    p.x += iSty.w; p.xz = rot(a) * p.xz; n.xz = rot(a) * n.xz;
  }
  w = vec3(at + iBox.xy, 0.0).xzy + p;
  w.y -= 0.03 * (1.0 - s); // a building that has gone lies under the ground
}
`;

const CITY_VS = SHARED + PLACE + /* glsl */ `
varying vec3 vW, vL;
varying vec4 vSh;
flat varying vec3 vN, vDim;
flat varying vec4 vSt, vSty;
varying vec3 vNs;
void main() {
  vec3 w, n, l, dim; vec4 st;
  place(w, n, l, dim, st);
  vW = w; vL = l; vN = n; vNs = n; vDim = dim; vSt = st; vSty = iSty;
  vSh = uSunMat * vec4(w + n * 0.035, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const SHADOW_VS = SHARED + PLACE + /* glsl */ `
void main() {
  vec3 w, n, l, dim; vec4 st;
  place(w, n, l, dim, st);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const SHADOW_FS = 'void main() { gl_FragColor = vec4(1.0); }';

const LIGHT = /* glsl */ `
uniform sampler2DShadow uShadow;
uniform vec3 uLampAt, uView; // the lamp whose shine lies on the lacquer, and the way the camera looks
float gloss(vec3 n, vec3 w, float hard) {
  vec3 l = uLampAt - w; l *= inversesqrt(max(dot(l, l), 1e-4));
  vec3 h = l - uView; h *= inversesqrt(max(dot(h, h), 1e-4));
  return pow(max(dot(n, h), 0.0), hard);
}
float sunlit(vec4 sh) {
  vec3 p = sh.xyz;
  if (any(lessThan(p, vec3(0.0))) || any(greaterThan(p, vec3(1.0)))) return 1.0;
  float e = 0.7 / 2048.0, s = 0.0;
  s += texture(uShadow, p + vec3(-e, -e, 0.0)); s += texture(uShadow, p + vec3(e, -e, 0.0));
  s += texture(uShadow, p + vec3(-e, e, 0.0)); s += texture(uShadow, p + vec3(e, e, 0.0));
  return s * 0.25;
}
// Kali's cir1 (his maths), folded three times and no further: the level lines of its y trap, as clean traces 0..1
float traces(vec2 p) {
  float ky = 1000.;
  for (int i = 0; i < 3; i++) {
    p = abs(p) / clamp(p.x * p.y, .3, 5.) - 1.;
    ky = min(ky, abs(p.y));
  }
  float b = exp(-ky) * 5.0, w = clamp(fwidth(b), 1e-4, 0.3);
  return (1.0 - smoothstep(-w, w, abs(fract(b) - 0.5) - 0.12)) * (1.0 - smoothstep(0.12, 0.3, w));
}
float rings(vec2 w) {
  float a = (length(w - uWaveA.xy) - uWaveA.z) * 1.1, b = (length(w - uWaveB.xy) - uWaveB.z) * 1.1;
  return min(exp(-a * a) * uWaveA.w + exp(-b * b) * uWaveB.w, 1.5);
}
// where the picture is, in the logo's plane (x -1..1, y -0.25..0.25)
vec2 shipPlane() {
  vec2 s = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y - uShipAt.xy;
  return vec2(dot(uShipMat.xy, s), dot(uShipMat.zw, s));
}
float sdLogo(vec2 q) {
  vec2 b = vec2(1.0, 0.25), c = clamp(q, -b, b);
  return (texture2D(uSdf, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(q - c);
}
// all the light on a surface but its own
vec3 lit(vec3 alb, vec3 n, vec3 w, float sun, float ao) {
  float cloud = vnoise(w.xz * 0.11 + uMist.zw * 2.6) * 0.65 + vnoise(w.xz * 0.27 + uMist.zw * 3.4) * 0.35;
  vec3 L = uSunCol * max(dot(n, uSunDir), 0.0) * sun * (1.0 - 0.5 * smoothstep(0.48, 0.66, cloud)) * mix(1.0, 0.15 + 2.0 * smoothstep(0.8, 5.0, w.y), uMood.y);
  L += uSkyCol * (0.55 + 0.45 * n.y) * ao;
  L += uStreetCol * exp(-max(w.y, 0.0) * 1.7) * (0.75 - 0.35 * n.y);
  for (int i = 0; i < 4; i++) {
    vec3 d = uFire[i].xyz - w;
    float q = dot(d, d);
    L += uFireCol[i] * uFire[i].w * (0.35 + 0.65 * max(dot(n, d) * inversesqrt(q + 1e-3), 0.0)) / (1.0 + q * 0.03);
  }
  vec2 s = uWaveA.xy - w.xz; // the logo's own light falls where its rings start
  L += uHa * uShipAt.w * exp(-dot(s, s) / (uShip.w * uShip.w * 0.9)) * (0.3 + 0.7 * max(n.y, 0.0));
  return alb * L;
}
// the streets lie in a haze, and before dawn a mist drifts through them; behind the logo the city steps back
vec3 finish(vec3 col, vec3 w) {
  float deep = exp(-max(w.y, 0.0) * 0.55);
  col = mix(col, uSkyCol * 0.16, deep * 0.35);
  if (uMist.x > 0.001) {
    vec2 q = w.xz * 0.23 + uMist.zw; float m = 0.0, k = 0.5;
    for (int i = 0; i < 4; i++) { m += k * vnoise(q); q = mat2(0.8, 0.6, -0.6, 0.8) * q * 2.03 - uMist.zw * 0.6; k *= 0.5; }
    float f = uMist.x * exp(-max(w.y, 0.0) / uMist.y) * smoothstep(0.2, 0.75, m) * standing(w.xz);
    col = mix(col, uMistCol, clamp(f, 0.0, 0.92));
  }
  vec2 q = shipPlane();
  float d = sdLogo(q);
  float r = length(q * vec2(0.8, 2.0));
  float back = smoothstep(-0.3, 0.1, dot(w - uShip.xyz, uView)); // (what stands or flies before the logo keeps its light)
  col *= 1.0 - uShipAt.z * sdown(0.35, 1.5, r) * back;
  col *= 1.0 - 0.55 * sdown(0.0, 0.1, d) * back;
  return min(max(col, 0.0), vec3(24.0));
}
`;

const CITY_FS = /* glsl */ `
uniform sampler2D uSdf, uGrain, uBase; // the grain of maple, its gloss, scratched enamel: how light each is beside its mean (0.5)
varying vec3 vW, vL;
varying vec4 vSh;
flat varying vec3 vN, vDim;
flat varying vec4 vSt, vSty;
varying vec3 vNs;
` + SHARED + LIGHT + /* glsl */ `
// 1 between a and b, its edges w wide; far away it fades to its share
float span(float x, float a, float b, float w) {
  w = max(w, 1e-4);
  float v = smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
  return mix(v, b - a, smoothstep(0.25, 0.7, w));
}
vec3 stone(float s) { // what the walls are made of: his copper, concrete, dark metal, the palette's own
  vec3 cop = vec3(0.62, 0.33, 0.19) * mix(vec3(1.0), 0.3 + 0.7 * uHb, 0.35);
  vec3 con = vec3(0.42, 0.41, 0.42) * mix(vec3(1.0), 0.45 + 0.6 * uHa, 0.5);
  vec3 drk = vec3(0.1, 0.11, 0.14) + 0.06 * uHc;
  vec3 own = uHb * 0.34 + 0.05;
  return s < 0.3 ? cop : s < 0.58 ? con : s < 0.82 ? drk : own;
}
void main() {
  float kind = vSty.x, seed = vSty.y;
  vec3 n = normalize(vNs);
  float night = uMood.x, party = uMood.z;
  float up = standing(vW.xz);
  float sun = sunlit(vSh);
  float ao = mix(0.45, 1.0, smoothstep(0.0, 1.4, vW.y));
  vec3 alb = stone(fract(seed * 7.13)), glow = vec3(0.0);
  float ring = rings(vW.xz);
  vec3 hue = fract(seed * 13.7) < 0.62 ? uHb : fract(seed * 13.7) < 0.93 ? uHc : uHa; // the logo keeps A
  hue *= 0.5 / max(dot(hue, vec3(0.2126, 0.7152, 0.0722)), 0.5);
  float beat = exp(-uPhase * 3.5);
  // the photographed wood: its grain runs up a wall and along a roof (read here, before any branch: its mip level needs the neighbours)
  bool roof = n.y > 0.7, turned = fract(seed * 61.0) < 0.5;
  vec2 gu = roof ? (turned ? vL.xz : vL.zx) : vec2(vDim.z - vL.y, vSty.w > 1.5 ? vL.x - vL.z : abs(vN.x) > 0.5 ? vL.z : vL.x);
  vec3 grain = texture2D(uGrain, gu / 4.0 + vec2(seed * 13.7, seed * 7.3)).rgb * 2.0;
  vec3 bareWood = vec3(0.52, 0.37, 0.22) * mix(vec3(1.0), 0.45 + 0.55 * uHa, 0.4) * grain.r;
  float felt = texture2D(uBase, gu / 2.5 + seed).g * 2.0;
  float shine = 0.0; // how much of the lamp the surface throws back
  if (kind > 9.5) { // the wheel
    alb = vec3(0.25);
    float wv = 0.5 + 0.5 * cos((seed * 3.0 - uClock * 0.25) * TAU);
    glow = mix(uHb, uHa, wv) * (vSty.w > 0.5 ? 0.5 : wv * wv) * (0.12 + 1.2 * night + party) * vSt.y;
  } else if (kind > 8.5) { // a crane
    alb = mix(vec3(0.5, 0.33, 0.08), uHb * 0.5, 0.6);
  } else if (kind > 7.5) { // a lit sign: a level that jumps on the beat, once a bar in a breakdown
    float u = abs(vN.x) > 0.5 ? vL.z / vDim.y : vL.x / vDim.x, v = vL.y / vDim.z;
    float calm = uChapter > 1.5 && uChapter < 2.5 ? 1.0 : 0.0, step_ = floor(uBars * mix(1.0, 0.25, calm)), pulse = mix(beat, 0.5, calm);
    u *= abs(vN.x) > 0.5 ? -sign(vN.x) : sign(vN.z); // left to right, from whichever side it is seen
    float inside = step(0.03, v) * step(abs(u), 0.97);
    alb = vec3(0.05);
    if (vDim.x > 1.0) { // the stage's wall: rays behind the word, and the word on every beat
      vec2 q = vec2(u, (v - 0.52) * vDim.z / vDim.x), l = logo(q * 1.18);
      float a = atan(q.y, q.x + 1e-4) / TAU, r = length(q);
      float rays = smoothstep(0.25, 0.5, abs(fract(a * 12.0 + uClock / 16.0) - 0.5)), wave = 0.5 + 0.5 * cos((r * 2.5 - uPhase * (1.0 - calm) - uClock * 0.125 * calm) * TAU);
      glow = mix(uHb, uHc, rays) * (0.1 + 0.5 * rays * wave) + uHb * wave * wave * 0.25;
      glow = mix(glow, uHa * (0.9 + 0.9 * pulse), l.r) + uHa * l.g * 0.15 * pulse;
      glow *= inside * (0.3 + 0.7 * max(night, party)) * (1.0 - 0.75 * uMood.y);
    } else {
      float bars = step(fract(u * 2.5 + 0.5), 0.8) * step(v, 0.15 + 0.85 * abs(sin(floor(u * 2.5 + 0.5) * 2.1 + seed * 30.0 + step_ * 1.7)));
      glow = mix(uHa, uHb, v) * bars * inside * (0.2 + 0.6 * night + 0.6 * party) * (0.6 + 0.4 * pulse) * (1.0 - 0.6 * uMood.y);
    }
  } else if (kind > 6.5) { // a lamp on a mast
    alb = vec3(0.05); glow = mix(vec3(1.0, 0.1, 0.05), uHb, 0.35) * (0.4 + 2.6 * exp(-fract((uBars + floor(seed * 4.0)) * 0.25) * 5.0)) * (0.3 + night);
  } else if (kind > 5.5) { // the stalls' striped cloth
    float along = (vDim.x > vDim.y ? vL.x : vL.z) * 11.0 + 0.5, fa = max(fwidth(along), 1e-3), band = span(fract(along), 0.25, 0.75, fa);
    alb = mix(vec3(0.5, 0.47, 0.42), fract(seed * 5.0) < 0.5 ? uHb * 0.42 + 0.02 : uHc * 0.4 + 0.05, band) * mix(1.0, felt, 0.7);
    glow = alb * (0.12 * night + 0.25 * party);
    if (vSty.z > 0.999 && !roof) { // a stall: under its awning the open front, a lamp inside, the wooden counter
      float v = vL.y / vDim.z, fv = max(fwidth(v), 1e-3), open = sdown(0.62, 0.62 + fv, v), counter = sdown(0.3, 0.3 + fv, v);
      alb = mix(alb, mix(vec3(0.035), bareWood, counter), open);
      glow = mix(glow, mix(vec3(1.0, 0.6, 0.28), uHa, 0.35) * (1.0 - counter) * smoothstep(0.2, 0.62, v) * (0.03 + 0.5 * night), open);
    }
  } else if (kind > 5.1) { // the railway: a wooden track with two grooves
    float across = vDim.x < vDim.y ? vL.x : vL.z, fa = max(fwidth(across), 1e-4);
    alb = bareWood * 1.1 * (roof ? 1.0 - 0.65 * sdown(0.014, 0.014 + fa, abs(abs(across) - 0.085)) : 0.75);
    shine = 0.4;
  } else if (roof) { // a roof
    vec2 p = vL.xz, h = vDim.xy;
    bool isRound = vSty.w > 1.5;
    float e = isRound ? h.x - length(p) : min(h.x - abs(p.x), h.y - abs(p.y));
    float fw = max(fwidth(p.x) + fwidth(p.y), 1e-4);
    float rim = sdown(0.03, 0.03 + fw, e);
    alb = mix(alb, vec3(0.3), 0.35) * 0.85 * mix(1.0, grain.r, 0.9);
    shine = 0.5 * grain.g;
    float open = isRound ? vSty.w - 2.0 : vSty.w;
    float what = fract(seed * 23.0);
    if (kind < 4.5 && open > 0.5) {
      if (what < 0.14) { // a pool
        float d = max(abs(p.x) - h.x * 0.45, abs(p.y) - h.y * 0.32);
        float in_ = sdown(0.0, fw, d);
        alb = mix(alb, vec3(0.5), sdown(0.04, 0.04 + fw, d));
        alb = mix(alb, uHb * 0.3 + vec3(0.0, 0.08, 0.1), in_);
        glow += uHb * in_ * (0.08 + 0.5 * night) * (0.7 + 0.5 * vnoise(p * 14.0 + uTime * 0.6)) * vSt.y;
      } else if (what < 0.22) { // a landing place
        float r = length(p), R = min(h.x, h.y) * 0.62;
        float c = sdown(0.0, fw, abs(r - R) - 0.018);
        float dot_ = sdown(0.0, fw, abs(r - R * 0.3) - 0.014);
        alb = mix(alb, vec3(0.6), max(c, dot_) * 0.7);
      } else if (what < 0.5) { // a garden
        float g = sdown(0.0, fw, max(abs(p.x) - h.x * 0.7, abs(p.y) - h.y * 0.7));
        alb = mix(alb, (vec3(0.08, 0.17, 0.07) + uHc * 0.06) * felt * felt * (0.85 + 0.4 * vnoise(p * 6.0)), g);
        shine *= 1.0 - g;
      } else if (what < 0.62) { // solar cells
        vec2 q = p / vec2(0.16, 0.1), f = fract(q);
        float cell = span(f.x, 0.06, 0.94, fwidth(q.x)) * span(f.y, 0.1, 0.9, fwidth(q.y)) * sdown(0.0, fw, max(abs(p.x) - h.x * 0.8, abs(p.y) - h.y * 0.8));
        alb = mix(alb, vec3(0.02, 0.03, 0.08) + uHc * 0.03, cell);
      }
    }
    // the paint is rubbed off along the edges, where hands have held the block
    float worn = max(rim * 0.8, sdown(0.02, 0.075, e + (grain.g - 1.0) * 0.12 + 0.05 * vnoise(p * 5.0 + seed * 40.0)));
    alb = mix(alb, bareWood, worn * step(kind, 4.5) * 0.85);
    // the drop: a line of neon round the roof. The party: its floor is lit, and changes on the beat
    float line = sdown(0.0, fw, abs(e - 0.07) - 0.016) * step(isRound ? 0.15 : 0.24, min(h.x, h.y));
    glow += hue * line * vSt.z * (1.0 + 1.1 * beat);
    if (open > 0.5 && vSt.w > 0.001) {
      vec2 g = vec2(max(floor(h.x * 2.0 / 0.17), 1.0), max(floor(h.y * 2.0 / 0.17), 1.0));
      vec2 q = (p / (2.0 * h) + 0.5) * g, id = floor(q), f = fract(q);
      vec2 fq = max(fwidth(q), 1e-3);
      float tile = span(f.x, 0.07, 0.93, fq.x) * span(f.y, 0.07, 0.93, fq.y) * step(0.1, e);
      float b = floor(uClock), r = hash21(id + seed * 91.0 + b * 3.1), r2 = hash21(id * 1.7 + seed * 37.0 + b * 1.3);
      vec3 c = r2 < 0.4 ? uHb : r2 < 0.7 ? uHa * 0.8 : uHc;
      float pat = fract(seed * 41.0) < 0.5 ? step(0.45, r) : step(0.5, fract((id.x + id.y + b) * 0.5) + 0.25 * r);
      glow += c * tile * vSt.w * (0.05 + pat * (0.14 + 0.5 * beat));
      alb *= 1.0 - 0.7 * vSt.w * tile;
    }
    glow += uHb * ring * 0.03;
  } else if (kind > 4.5) { // plain metal: tanks, machines, pipes
    vec3 m = fract(seed * 3.3) < 0.5 ? vec3(0.4) : alb;
    alb = m * (0.75 + 0.25 * span(fract(vL.y * 9.0), 0.1, 0.9, fwidth(vL.y * 9.0))) * mix(1.0, grain.b, 0.9);
    shine = 1.2 * grain.b;
    glow += uHb * vSt.z * 0.25 * sdown(0.0, 0.03, vDim.z - vL.y);
  } else { // a wall with its windows
    bool isRound = vSty.w > 1.5;
    float hw = isRound ? vDim.x * 3.14159 : abs(vN.x) > 0.5 ? vDim.y : vDim.x;
    float u = isRound ? atan(vL.z, vL.x) * vDim.x : abs(vN.x) > 0.5 ? vL.z : vL.x;
    float v = vDim.z - vL.y;                    // down from the roof: a tower that climbs pushes its floors up
    vec2 cs = kind < 0.5 ? vec2(0.115, 0.13) : kind < 1.5 ? vec2(0.1, 0.16) : kind < 2.5 ? vec2(0.17, 0.12) : kind < 3.5 ? vec2(0.085, 0.2) : vec2(0.1, 0.12);
    float cols = max(1.0, floor(2.0 * hw / cs.x));
    vec2 g = vec2((u + hw) / (2.0 * hw) * cols, (v - 0.05) / cs.y);
    vec2 id = floor(g), f = fract(g);
    vec2 fg = vec2(isRound ? fwidth(vL.x) + fwidth(vL.z) : fwidth(u), fwidth(v)) / vec2(2.0 * hw / cols, cs.y);
    fg = max(fg, vec2(1e-3));
    vec4 m = kind < 0.5 ? vec4(0.2, 0.8, 0.22, 0.82) : kind < 1.5 ? vec4(0.05, 0.95, 0.05, 0.9) : kind < 2.5 ? vec4(0.03, 0.97, 0.3, 0.85) : kind < 3.5 ? vec4(0.28, 0.98, 0.06, 0.95) : vec4(0.25, 0.75, 0.25, 0.75);
    float pane = span(f.x, m.x, m.y, fg.x) * span(f.y, m.z, m.w, fg.y) * step(0.05, v) * step(0.0, id.y);
    float face = abs(vN.x) > 0.5 ? 3.0 : 7.0; // the two walls of a corner keep different hours
    float wh = hash21(id + vec2(seed * 251.0, seed * 97.0 + face)), wh2 = fract(wh * 57.31);
    // glass by day: the sky in it, a pane here and there in the sun
    vec3 glass = uSkyCol * (0.25 + 0.5 * sdown(0.0, 1.0, v / max(vDim.z, 0.1))) * (0.5 + wh * 0.6) + uSunCol * sun * pow(max(wh2 - 0.86, 0.0) * 7.0, 2.0) * 0.35 * max(dot(n, uSunDir), 0.0);
    // lit from inside, one by one; brighter under the ceiling, a blind half down here and there
    float floor_ = hash21(vec2(id.y * 1.3 + seed * 77.0, seed * 31.0)); // a whole floor keeps the same hours
    float hrs = mix(wh, floor_, fract(seed * 5.3) < 0.5 ? 0.45 : 0.15);
    float on = smoothstep(hrs - 0.004, hrs + 0.004, vSt.y * 1.02 - 0.01);
    float blind = wh2 < 0.25 ? step(0.5, f.y) : 1.0;
    vec3 warm = mix(vec3(1.0, 0.62, 0.3), uHa, 0.35);
    vec3 cool = mix(vec3(0.75, 0.88, 1.0), uHb, 0.45);
    vec3 lampCol = wh2 > 0.95 ? uHb : fract(seed * 19.0) < 0.68 ? warm : cool;
    vec3 room = lampCol * (0.1 + 0.9 * wh2 * wh2) * (1.3 - 0.7 * f.y) * blind;
    alb *= (0.86 + 0.14 * span(fract(g.y), 0.08, 0.92, fg.y)) * mix(1.0, grain.r, 0.95);
    float rubbed = sdown(0.012, 0.05, min(isRound ? 1.0 : hw - abs(u), v) + (grain.g - 1.0) * 0.1 + 0.035 * vnoise(vec2(u, v) * 5.0 + seed * 40.0));
    alb = mix(alb, bareWood, rubbed * 0.85);
    glow += pane * on * room * (0.2 + 0.85 * night);
    // a lift in a glass shaft
    if (fract(seed * 17.0) < 0.42 && vDim.z > 1.2 && kind < 3.5) {
      float su = hw * (fract(seed * 29.0) - 0.5) * 0.9, fu = max(fwidth(u), 1e-4);
      float shaft = sdown(0.0, fu, abs(u - su) - 0.045) * smoothstep(1.2, 1.6, vDim.z);
      float run = uLift + seed * 9.0, tri = abs(fract(run) * 2.0 - 1.0);
      float cab = v - 0.12 - (vDim.z - 0.25) * (tri * tri * (3.0 - 2.0 * tri));
      float car = sdown(0.0, fu, abs(cab) - 0.07);
      float tail = exp(-abs(cab) * 5.0) * uMood.w;
      pane *= 1.0 - shaft;
      alb = mix(alb, vec3(0.03), shaft * 0.8);
      glow = mix(glow, uHa * (car * 1.8 + tail * 0.9 + 0.05) * (0.35 + 0.65 * max(night, uMood.w)), shaft);
    }
    // neon: the roof's edge, and up the corners of some
    float fv = max(fwidth(v), 1e-4), fc = max(fwidth(u), 1e-4);
    float top = sdown(0.0, fv, abs(v - 0.028) - 0.013);
    float corner = isRound || fract(seed * 11.0) > 0.45 ? 0.0 : sdown(0.0, fc, abs(hw - abs(u) - 0.014) - 0.01);
    glow += hue * max(top, corner * 0.6) * vSt.z * (0.9 + 1.0 * beat) * step(0.24, max(vDim.x, vDim.y));
    glow += uHb * pane * ring * 0.22;
    vec3 body = lit(alb, n, vW, sun, ao);
    vec3 pcol = glass * ao + lit(vec3(0.02), n, vW, sun, ao);
    float lamp = gloss(n, vW, 28.0) * (0.35 + 0.65 * sun);
    vec3 col = mix(body, pcol, pane) + uSunCol * lamp * mix(0.10 * grain.g, 0.45, pane) + glow * up;
    gl_FragColor = vec4(finish(col, vW), 1.0);
    return;
  }
  gl_FragColor = vec4(finish(lit(alb, n, vW, sun, ao) + uSunCol * gloss(n, vW, 28.0) * shine * 0.16 * (0.35 + 0.65 * sun) + glow * up, vW), 1.0);
}`;

const GROUND_VS = SHARED + /* glsl */ `
varying vec3 vW; varying vec4 vSh;
void main() {
  vec3 w = vec3(uTile.x + position.x * 60.0, 0.0, uTile.y + position.z * 60.0);
  vW = w; vSh = uSunMat * vec4(w + vec3(0.0, 0.03, 0.0), 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const GROUND_FS = /* glsl */ `
#define CANAL_AT ${CANAL.toFixed(1)}
uniform sampler2D uSdf, uLots, uBase, uTable; // sandpaper, felt, plywood (how light beside their mean: 0.5); the table top
varying vec3 vW; varying vec4 vSh;
` + SHARED + LIGHT + /* glsl */ `
void main() {
  vec2 w = vW.xz;
  vec2 fw2 = max(fwidth(w), vec2(1e-4)); float fw = max(fw2.x, fw2.y);
  float night = uMood.x;
  vec2 t = mod(w, uTile.z);
  vec2 s = abs(mod(t + 2.5, 5.0) - 2.5);        // from the middle of the nearest streets
  vec2 bl = mod(t, 5.0) - 0.5;                  // in the block: 0..4
  float street = max(sdown(0.38, 0.38 + fw, s.x), sdown(0.38, 0.38 + fw, s.y));
  float curb = max(sdown(0.5, 0.5 + fw, s.x), sdown(0.5, 0.5 + fw, s.y)) * (1.0 - street);
  ivec2 li = ivec2(clamp(floor(t / 5.0) * 4.0 + clamp(floor(bl), 0.0, 3.0), 0.0, 47.0));
  vec4 lot = texelFetch(uLots, li, 0);
  float inBlock = step(0.5, s.x) * step(0.5, s.y);
  vec4 st = texelFetch(uState, ivec2(int(mod(lot.x, 64.0)), int(lot.x) / 64), 0);
  float built = smoothstep(0.02, 0.35, st.x);
  float up = standing(w);
  // his plan, etched in the ground
  float etched = traces((mod(w, 15.0) - 7.5) * 0.13);
  vec3 cop = vec3(0.3, 0.17, 0.11) * mix(vec3(1.0), 0.3 + 0.7 * uHb, 0.35);
  vec3 paper = texture2D(uBase, w / 3.0).rgb * 2.0, felt = texture2D(uBase, w / 2.5 + 0.37).rgb * 2.0, ply = texture2D(uBase, w.yx / 5.0).rgb * 2.0;
  vec3 board = texture2D(uTable, w / 12.0).rgb;
  vec3 bare = mix(mix(cop, vec3(0.1, 0.11, 0.13), 0.6) * dot(board, vec3(4.0)), board * 2.6 * mix(vec3(1.0), 0.4 + 0.8 * uHa, 0.4), 0.25 + 0.55 * uSquareB.w) * (0.85 + 0.4 * etched); // (the table is seen while the plan lies on it)
  // a street: asphalt, a curb, a dashed line, crossings
  vec3 road = vec3(0.055, 0.057, 0.066) * paper.r;
  bool alongZ = s.x < s.y;
  float across = alongZ ? s.x : s.y, along = alongZ ? w.y : w.x, off = alongZ ? s.y : s.x;
  float dash = sdown(0.012, 0.012 + fw, across) * smoothstep(0.5, 0.5 + fw * 4.0, abs(fract(along * 2.5) - 0.5) + 0.25) * step(0.62, off);
  float cross_ = step(0.52, off) * step(off, 0.66) * smoothstep(0.0, fw * 9.0, abs(fract(across * 9.0) - 0.5) - 0.2) * step(across, 0.36);
  road += vec3(0.3) * max(dash, cross_ * 0.8);
  vec3 pave = vec3(0.2, 0.2, 0.21);
  float bare1 = 1.0 - built;
  vec3 alb = mix(bare, vec3(0.12, 0.12, 0.13) + 0.05 * etched, built * 0.7);
  if (lot.y > 0.5 && lot.y < 1.5) { // a park: grass, paths, a pond
    vec2 c = bl - 2.0; float r = length(c);
    vec3 grass = (vec3(0.05, 0.11, 0.045) + uHc * 0.035) * felt.g * felt.g * (0.8 + 0.4 * vnoise(w * 2.0));
    float path = sdown(0.0, fw, abs(r - 1.45) - 0.05) + sdown(0.0, fw, min(abs(c.x - c.y), abs(c.x + c.y)) - 0.06) * step(1.45, r);
    float pond = sdown(0.0, fw, length(c * vec2(1.0, 1.35)) - 0.62 - 0.1 * sin(atan(c.y, c.x) * 3.0));
    vec3 pk = mix(grass, vec3(0.28, 0.24, 0.2), min(path, 1.0));
    pk = mix(pk, uHb * 0.05 + vec3(0.01, 0.03, 0.05), pond);
    alb = mix(alb, pk, built);
  } else if (lot.y > 1.5) {
    vec2 q = bl * 2.0, f = fract(q); vec2 fq = fwidth(q);
    float slab = smoothstep(0.03, 0.03 + max(fq.x, fq.y), min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    alb = mix(alb, vec3(0.27, 0.23, 0.19) * ply.b * (0.7 + 0.3 * slab), built);
  }
  alb = mix(alb, mix(bare, pave, 0.35 + 0.65 * up), curb);
  alb = mix(alb, road, street * (1.0 - 0.75 * uSquareB.w));
  // the canal, between its quays; the cross streets go over it on bridges
  float cx = abs(t.x - CANAL_AT);
  float water = sdown(0.4, 0.4 + fw, cx) * smoothstep(0.42, 0.42 + fw, s.y);
  float waves = 0.0;
  if (water > 0.0) {
    waves = vnoise(vec2(w.x * 9.0 + uTime * 0.5, w.y * 2.6 - uTime * 0.35)) * 0.6 + vnoise(vec2(w.x * 21.0 - uTime * 0.7, w.y * 6.0 + uTime * 0.3)) * 0.4;
    alb = mix(alb, uHb * 0.035 + vec3(0.008, 0.02, 0.035), water);
  }
  alb *= 1.0 - 0.3 * uSquareB.w * bare1 * min(night * 1.4, 1.0);
  float sun = sunlit(vSh);
  vec3 glow = vec3(0.0);
  float ring = rings(w), beat = exp(-uPhase * 3.5);
  // the bare ground is the plan of the city to come: every lot drawn in light, lit by the ring that runs out on the kick
  vec2 lf = abs(fract(bl) - 0.5);
  float outl = smoothstep(0.455, 0.455 + fw, max(lf.x, lf.y)) * (1.0 - smoothstep(0.475, 0.475 + fw, max(lf.x, lf.y))) * inBlock;
  float plan = uSquareB.w * bare1;
  glow += (uHb * outl * (0.3 + 1.1 * ring) + mix(uHb, uHa, 0.4) * etched * (0.05 + 0.75 * ring)) * plan;
  glow += uHb * etched * ring * 0.12 * inBlock * (1.0 - plan);
  // the lamps along the curbs
  vec2 lp = vec2(across - 0.46, (fract(along * 0.8) - 0.5) * 1.25);
  float lamp = exp(-lp.x * lp.x * 4.0) * (0.68 + 0.24 * cos(lp.y / 1.25 * TAU));
  if (water > 0.0) { // it carries the light of the houses on its quays, broken by the waves
    float house = hash21(vec2(floor(w.y * 3.0), step(0.0, t.x - CANAL_AT)));
    vec3 c = house < 0.4 ? mix(vec3(1.0, 0.62, 0.3), uHa, 0.35) : house < 0.7 ? uHb : uHc;
    glow += water * (c * smoothstep(0.52, 0.9, waves) * smoothstep(0.3, 0.9, fract(house * 7.0)) * (0.05 + 0.5 * night + 0.7 * uMood.z) + uSkyCol * smoothstep(0.55, 0.8, waves) * 0.5) * up;
    glow += uHb * water * ring * 0.25;
  }
  glow += mix(uHb, uHa, 0.35) * lamp * (1.0 - water) * (0.015 + 0.13 * night) * (1.0 - inBlock) * (1.0 - uSquareB.w) * up;
  // the square under the logo: slabs in his pattern, a lit rim, and the dial the build fills
  if (uSquare.w > 0.001) {
    vec2 d = w - uSquare.xy; d = vec2(dot(d, uSquareB.xy), dot(d, vec2(-uSquareB.y, uSquareB.x)));
    vec2 hb = vec2(uSquare.z, uSquareD) + 0.7, q = abs(d) - hb + 0.4;
    float e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.4;
    float in_ = sdown(0.0, fw, e) * uSquare.w;
    float l2 = traces(d / uSquare.z * 1.05 + 0.02);
    vec3 sq = mix(vec3(0.2, 0.19, 0.2), cop * 1.2, 0.4) * 0.6;
    alb = mix(alb, sq, in_);
    glow = mix(glow, uHb * (0.02 + l2 * (0.16 + 0.25 * beat * uInt) + uMood.w * (0.1 + 0.3 * beat) * (0.35 + l2)), in_);
    float turn = fract(atan(d.x * 0.62, d.y) / TAU + 1.0);
    float rim = sdown(0.0, fw, abs(e + 0.12) - 0.035);
    float ticks = step(0.12, abs(fract(turn * 48.0) - 0.5));
    glow += (uHa * step(turn, uSquareB.z) * 1.6 + uHb * 0.28) * rim * ticks * uSquare.w;
  }
  vec3 col = lit(alb, vec3(0.0, 1.0, 0.0), vW, sun, mix(0.55, 1.0, max(bare1, street * 0.3))) + glow;
  gl_FragColor = vec4(finish(col * (0.25 + 0.75 * max(up, 0.0)), vW), 1.0);
}`;

/** The scanned toys: what every one of them shares. */
const TOY = /* glsl */ `
uniform vec4 uToy; // its size in the city, and in its own measure half its length, half its width, its height
varying vec2 vUv; varying vec3 vL, vN, vW; varying vec4 vSh; flat varying float vSeed; varying float vAlong;
`;
/** The cars: toys that keep to their lanes, a lamp in front, a red one behind. */
const CAR_VS = SHARED + TOY + /* glsl */ `
attribute vec4 iCar; // which street, where along it, its speed, its seed
uniform float uDrive;
void main() {
  bool z = fract(iCar.w * 3.0) < 0.5; float dirn = fract(iCar.w * 7.0) < 0.5 ? 1.0 : -1.0;
  float a = iCar.y + dirn * uDrive * iCar.z;
  vec2 p = z ? vec2(iCar.x + dirn * 0.17, a) : vec2(a, iCar.x - dirn * 0.17);
  p = near(p);
  vec3 b = position * uToy.x, n = normal;
  if (dirn < 0.0) { b.xz = -b.xz; n.xz = -n.xz; }
  if (!z) { b.xz = vec2(b.z, -b.x); n.xz = vec2(n.z, -n.x); }
  vec3 w = vec3(p.x, 0.0, p.y) + b * min(1.0, standing(p) * (1.0 - uShade) * offSquare(p));
  vUv = uv; vL = position; vN = n; vSeed = iCar.w; vAlong = 2.5; vW = w; vSh = uSunMat * vec4(w + n * 0.03, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const TOY_FS = /* glsl */ `
uniform sampler2D uSdf, uToys;
` + SHARED + TOY + LIGHT + /* glsl */ `
void main() {
  if (abs(vAlong) < 0.46) discard; // a boat under a bridge
  vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-4)), p = texture2D(uToys, vUv).rgb * 0.7;
  // the photograph's own paint; what is brightly painted leans to the palette, more so by night
  float hi = max(p.r, max(p.g, p.b)), lo = min(p.r, min(p.g, p.b)), bright = smoothstep(0.45, 0.85, (hi - lo) / max(hi, 1e-3));
  vec3 own = (fract(vSeed * 17.0) < 0.6 ? uHb : uHc) * hi * 0.9 + 0.03;
  float dark = max(uMood.x, uMood.z);
  vec3 alb = mix(p, own, bright * mix(0.12, 0.75, dark)), glow = alb * 0.10 * dark;
  float sun = sunlit(vSh);
  vec3 q = vL / vec3(uToy.z, uToy.w, uToy.y); // -1..1 across, 0..1 up, -1..1 along
  #ifdef CAR
    float lamp = smoothstep(0.4, 0.5, abs(q.x)) * smoothstep(0.16, 0.24, vL.y / 0.15) * (1.0 - smoothstep(0.5, 0.6, vL.y / 0.15));
    glow += lamp * (uHa * 1.8 * smoothstep(0.86, 0.93, q.z) + vec3(1.6, 0.06, 0.03) * smoothstep(0.86, 0.93, -q.z)) * (0.25 + 0.95 * uMood.x);
  #endif
  #ifdef PLANE
    alb *= 1.0 - 0.2 * dark; glow = alb * 0.38 * dark;
    float blink = exp(-uPhase * 4.0);
    glow += (q.x > 0.0 ? vec3(1.8, 0.05, 0.03) : uHb * 1.6) * smoothstep(0.93, 0.97, abs(q.x)) * (0.15 + blink) * dark;
  #endif
  vec3 col = lit(alb, n, vW, sun, 0.9) + uSunCol * gloss(n, vW, 36.0) * 0.35 * (0.3 + 0.7 * sun) + glow;
  gl_FragColor = vec4(finish(col, vW), 1.0);
}`;
/** The plane's two propellers at this beat: a point of it and its normal. */
const PROPELLERS = /* glsl */ `
void propellers(inout vec3 b, inout vec3 n, float beats) {
  vec3 ax = vec3(0.0, 0.2955, 0.9553); // the engines lean back a little
  if (abs(b.x) > 0.14 && b.y > 0.15 && dot(b, ax) > 0.085) {
    vec3 hub = b.x < 0.0 ? vec3(-0.198, 0.237, 0.031) : vec3(0.211, 0.229, 0.031), q = b - hub;
    float a = beats * 6.2831853 * (b.x < 0.0 ? 2.0 : -2.0), c = cos(a), s = sin(a);
    b = hub + q * c + cross(ax, q) * s + ax * dot(ax, q) * (1.0 - c);
    n = n * c + cross(ax, n) * s + ax * dot(ax, n) * (1.0 - c);
  }
}
`;
/** The plane: it flies its rounds over the roofs, its propellers turning on the beat. */
const PLANE_VS = SHARED + TOY + PROPELLERS + /* glsl */ `
uniform mat4 uPlane;
void main() {
  vec3 b = position, n = normal; propellers(b, n, uClock);
  vec4 w = uPlane * vec4(b, 1.0);
  vUv = uv; vL = position; vN = mat3(uPlane) * n; vSeed = 0.1; vAlong = 2.5; vW = w.xyz; vSh = uSunMat * vec4(w.xyz, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
/** The streak a car's lights leave on the street. */
const TRAIL_VS = SHARED + /* glsl */ `
attribute vec4 iCar;
uniform float uDrive;
varying vec2 vQ; flat varying float vSeed; varying float vUp;
void main() {
  bool z = fract(iCar.w * 3.0) < 0.5; float dirn = fract(iCar.w * 7.0) < 0.5 ? 1.0 : -1.0;
  float a = iCar.y + dirn * uDrive * iCar.z;
  vec2 p = z ? vec2(iCar.x + dirn * 0.17, a) : vec2(a, iCar.x - dirn * 0.17);
  p = near(p);
  vQ = position.xz;
  vec2 b = vec2(position.x * 0.13, position.z > 0.0 ? position.z * 0.75 : position.z * 1.25);
  if (dirn < 0.0) b = -b;
  if (!z) b = vec2(b.y, -b.x);
  vSeed = iCar.w; vUp = standing(p) * (1.0 - uShade) * offSquare(p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x + b.x, 0.012, p.y + b.y, 1.0);
}`;
const TRAIL_FS = /* glsl */ `
varying vec2 vQ; flat varying float vSeed; varying float vUp;
` + SHARED + /* glsl */ `
void main() {
  float x = exp(-vQ.x * vQ.x * 5.0) * (1.0 - vQ.x * vQ.x);
  float front = vQ.y > 0.0 ? pow(max(1.0 - vQ.y, 0.0), 2.0) : 0.0;
  float back = vQ.y <= 0.0 ? pow(max(1.0 + vQ.y, 0.0), 2.0) * exp(-vQ.x * vQ.x * 9.0) : 0.0;
  vec3 c = fract(vSeed * 5.0) < 0.5 ? uHb : mix(uHb, uHa, 0.6);
  gl_FragColor = vec4((uHa * front * 0.4 + c * back * 0.75) * x * vUp * (0.6 + 0.4 * uMood.x), 1.0);
}`;

/** A figure (live/iso-city/folk.bin.gz): eight people, each in three poses with the same points: arms down (0), a hand before the chest (1), arms up (2). */
const FIGURE = /* glsl */ `
attribute vec4 aP0, aP1, aP2; // 12000 to a metre; and how light its cloth, its skin, its hair is
attribute vec3 aN0, aN1, aN2;
vec3 figure(float w, out vec3 n) {
  float a = min(w, 1.0), b = max(w - 1.0, 0.0);
  n = mix(mix(aN0, aN1, a), aN2, b);
  return mix(mix(aP0.xyz, aP1.xyz, a), aP2.xyz, b) / 12000.0 * vec3(1.3, 1.0, 1.3);
}
// painted like the figures of a model railway: a shirt, trousers, skin and hair
vec3 paint(float s, vec3 shirt) {
  float y = aP0.y / 12000.0, tone = aP0.w / 20316.0, arm = smoothstep(0.24, 0.3, abs(aP0.x) / 12000.0) * step(0.65, y);
  vec3 legs = fract(s * 29.0) < 0.5 ? vec3(0.05, 0.06, 0.1) : fract(s * 29.0) < 0.8 ? vec3(0.3, 0.26, 0.2) : uHc * 0.3 + 0.03;
  vec3 skin = mix(vec3(0.5, 0.33, 0.23), vec3(0.2, 0.11, 0.07), fract(s * 53.0) * fract(s * 53.0)) * (0.15 + 0.85 * tone);
  return y > 1.44 ? skin : y > 0.95 || arm > 0.5 ? mix(shirt, skin, arm * step(y, 1.05)) : legs;
}
`;
/** The people on the roofs: they come with the party and jump on the beat. */
const PEOPLE_VS = SHARED + FIGURE + /* glsl */ `
attribute vec4 iLot; // the building's middle, its texel
attribute vec4 iMan; // where on its roof (x, z), the roof's height (share, more)
attribute vec2 iWho; // seed, size
varying vec3 vC, vW, vN;
void main() {
  vec4 st = texture2D(uState, iLot.zw);
  // one after another as the party comes. A quiet roof stays at 0.37 or 0.44, one that leads at 0.85 or 1 (raise()): nobody's turn lies there, or they would stay half-grown
  float t = iWho.x < 0.6 ? iWho.x * 0.3 : 0.5 + (iWho.x - 0.6) * 0.42;
  float k = smoothstep(t, t + 0.18, st.w);
  float ph = uPhase + (fract(iWho.x * 7.0) - 0.5) * 0.16;
  float hop = abs(sin(PI * ph)), who = fract(iWho.x * 57.0);
  vec3 n, p = figure(who > 0.25 ? 2.0 - 0.45 * (1.0 - hop) : who > 0.1 ? 1.0 : 0.3 * hop, n);
  hop *= 1.0 + 0.4 * fract(iWho.x * 3.0);
  p.y *= 1.0 - 0.06 * max(1.0 - 3.0 * hop, 0.0); // the knees give as they land
  float a = iWho.x * TAU + sin(uClock * PI * 0.5 + iWho.x * 20.0) * 0.5; p.xz = rot(a) * p.xz; n.xz = rot(a) * n.xz;
  vec2 at = near(iLot.xy);
  vec3 w = vec3(at.x + iMan.x, st.x * iMan.z + iMan.w, at.y + iMan.y) + p * iWho.y * k + vec3(0.0, 0.055 * hop * k, 0.0);
  if (k < 0.01) w.y = -1.0;
  float shirt = fract(iWho.x * 11.0);
  vC = paint(iWho.x, shirt < 0.3 ? uHa * 0.6 : shirt < 0.6 ? uHb * 0.75 : shirt < 0.85 ? uHc * 0.7 + 0.06 : vec3(0.5));
  vN = n; vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const PEOPLE_FS = /* glsl */ `
uniform sampler2D uSdf;
varying vec3 vC, vW, vN;
` + SHARED + LIGHT + /* glsl */ `
void main() {
  vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-4));
  vec3 under = (vC * 1.15 + mix(uHb, uHa, 0.5) * 0.2) * uMood.z * (0.7 + 0.4 * exp(-uPhase * 3.0)); // the floor lights them from below
  gl_FragColor = vec4(finish(lit(vC + 0.02, n, vW, 1.0, 1.0) + under * (0.8 - 0.25 * n.y), vW), 1.0);
}`;

/** The crowd that comes to the square while the logo is down there: it fills through the night, and hops in the build. */
const CROWD_VS = SHARED + FIGURE + /* glsl */ `
attribute vec4 iMan; // where on the square (across, along: -1..1), seed, size
uniform vec4 uCrowd; // how many of them are here, how high they hop, how many hold up a light, how large they are (they go together)
uniform vec4 uCrowdAt; // the square as it was while the logo stood on it: its middle, its half width, its half depth
varying vec3 vC, vW, vN; varying float vPhone;
void main() {
  float s = iMan.z, k = smoothstep(s * 0.94, s * 0.94 + 0.06, uCrowd.x);
  vec2 hb = uCrowdAt.zw + 0.52, q = iMan.xy * hb;
  // they stand round the letters, not under them, and so far off that no raised hand is before the word
  vec2 in_ = abs(q) / vec2(uCrowdAt.z + 0.3, uCrowdAt.w * 0.8 + 0.5);
  float m = max(in_.x, in_.y);
  if (m < 1.0) q *= 1.0 / max(m, 0.001);
  q = clamp(q, -hb, hb);
  float ph = uPhase + (fract(s * 7.0) - 0.5) * 0.16, hop = abs(sin(PI * ph)) * uCrowd.y;
  float holds = smoothstep(-0.05, 0.05, uCrowd.z - fract(s * 23.0)); // a light in a raised hand
  vec3 n, p = figure(max(2.0 * holds, uCrowd.y * (1.2 + 0.8 * abs(sin(PI * ph)))), n);
  float a = s * TAU * 3.0 + sin(uClock * PI * 0.25 + s * 20.0) * 0.4; p.xz = rot(a) * p.xz; n.xz = rot(a) * n.xz;
  vPhone = holds * smoothstep(0.95, 1.15, (aP2.y - aP0.y) / 12000.0) * step(0.0, aP2.x); // (what goes up furthest is a hand)
  p += n * inversesqrt(max(dot(n, n), 1e-4)) * 0.09 * vPhone; // the light in it is larger than the hand
  vec2 w2 = uCrowdAt.xy + uSquareB.xy * q.x + vec2(-uSquareB.y, uSquareB.x) * q.y;
  k *= standing(w2) * uCrowd.w;
  vec3 w = vec3(w2.x, 0.0, w2.y) + p * iMan.w * k + vec3(0.0, 0.06 * hop * k, 0.0);
  if (k < 0.02) w.y = -1.0;
  vC = paint(s, fract(s * 11.0) < 0.4 ? uHb * 0.55 : fract(s * 11.0) < 0.7 ? uHa * 0.4 : uHc * 0.55 + 0.08);
  vN = n; vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const CROWD_FS = /* glsl */ `
uniform sampler2D uSdf;
varying vec3 vC, vW, vN; varying float vPhone;
` + SHARED + LIGHT + /* glsl */ `
void main() {
  vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-4));
  vec3 glow = (mix(uHb, uHa, 0.3) * 0.10 + vC * mix(uHb, uHa, 0.5) * 0.9) * (0.75 - 0.4 * n.y); // the square and the letters light them
  glow += mix(uHa, vec3(1.0, 0.8, 0.5), 0.4) * smoothstep(0.4, 1.0, vPhone) * 2.4;
  gl_FragColor = vec4(finish(lit(vC + 0.03, n, vW, 1.0, 1.0) + glow, vW), 1.0);
}`;

/** The trees (live/iso-city/trees.bin.gz): scanned trees as a model railway has them, flock on a wooden trunk. */
const TREE_VS = SHARED + /* glsl */ `
attribute vec4 iLot; // the building's middle, its texel
attribute vec4 iPut; // where from there (x, z), the height it stands at (share, more)
attribute vec2 iHow; // seed, height
varying vec2 vUv; varying vec3 vL, vN, vW; varying vec4 vSh; flat varying float vSeed;
void main() {
  vec4 st = texture2D(uState, iLot.zw);
  float H = max(st.x, 0.0), s = min(1.0, H * 2.5) * (iPut.z + iPut.w > 0.0 ? 1.0 - smoothstep(0.02, 0.3, st.w) : 1.0); // a roof garden makes room for the party
  vec3 p = position, n = normal;
  p.xz += 0.012 * p.y * vec2(sin(uTime * 1.1 + iHow.x * 40.0), cos(uTime * 0.9 + iHow.x * 70.0));
  float a = iHow.x * TAU * 5.0; p.xz = rot(a) * p.xz; n.xz = rot(a) * n.xz;
  vec2 at = near(iLot.xy);
  vec3 w = vec3(at.x + iPut.x, H * iPut.z + iPut.w * min(1.0, H * 2.5) - 0.03 * (1.0 - s), at.y + iPut.y) + p * iHow.y * s;
  vUv = uv; vL = position; vN = n; vSeed = iHow.x; vW = w; vSh = uSunMat * vec4(w + n * 0.03, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const TREE_FS = /* glsl */ `
uniform sampler2D uSdf, uBase;
varying vec2 vUv; varying vec3 vL, vN, vW; varying vec4 vSh; flat varying float vSeed;
` + SHARED + LIGHT + /* glsl */ `
void main() {
  vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-4));
  float top = smoothstep(0.35, 0.75, abs(n.y)); // seen from above on top, from the side below
  float flock = mix(texture2D(uBase, vec2(vL.x + vL.z, vL.y * 1.4) * 0.5 + vSeed).r, texture2D(uBase, vL.xz * 0.7 + vSeed).r, top) * 2.0, crown = step(0.5, vUv.y);
  float kind = fract(vSeed * 5.0);
  vec3 leaf = mix(vec3(0.06, 0.2, 0.05), vec3(0.12, 0.23, 0.04), fract(vSeed * 31.0)) * mix(vec3(1.0), 0.5 + 1.0 * uHc, 0.2);
  leaf = kind > 0.86 ? mix(leaf, uHb * 0.35, 0.4) : leaf; // one in seven in the palette's colour
  vec3 alb = mix(vec3(0.24, 0.15, 0.09), leaf * flock * flock * flock, crown) * mix(0.35 + 0.9 * vUv.x, 0.12 + 1.35 * vUv.x * vUv.x, crown);
  vec3 glow = uHb * uMood.z * 0.06 * exp(-uPhase * 3.5) * crown;
  // little lamps hang in the crown by night, a third of them brighter with each beat in turn
  vec3 q = vL * 8.0 + vSeed * 7.0, id = floor(q), off = vec3(hash21(id.xy + id.z * 7.1), hash21(id.yz + id.x * 3.7), hash21(id.zx + id.y * 5.3));
  float lamp = sdown(0.16, 0.30, length(fract(q) - 0.3 - 0.4 * off)) * step(0.35, fract(off.x * 17.0)) * crown;
  float turn = step(fract(off.y * 9.0 + floor(uClock) / 3.0), 0.334) * exp(-uPhase * 3.0);
  glow += (off.z < 0.6 ? mix(vec3(1.0, 0.6, 0.28), uHa, 0.4) : uHb) * lamp * smoothstep(0.35, 0.9, uMood.x) * (0.55 + 0.5 * turn);
  gl_FragColor = vec4(finish(lit(alb, n, vW, sunlit(vSh), 0.35 + 0.65 * vUv.x) + glow, vW), 1.0);
}`;

/** What runs on lines round the tile: the toy trains on their track, the boats on the canal (they go under the bridges). */
const RUN_VS = SHARED + TOY + /* glsl */ `
attribute vec4 iRun;  // which line (0, 1: the rails, 2: the canal), where along it, its place behind its engine, seed
uniform vec3 uRun;    // how far the trains and the boats have come; 1: the trains run (their track stands)
void main() {
  float line = iRun.x, dirn = fract(iRun.w * 7.0) < 0.5 ? 1.0 : -1.0;
  bool boat = line > 1.5;
  float a = iRun.y + dirn * ((boat ? uRun.y : uRun.x) - iRun.z);
  vec3 b = position * uToy.x, n = normal;
  if (dirn < 0.0) { b.xz = -b.xz; n.xz = -n.xz; }
  if (boat) { float k = 0.05 * sin(uTime * 1.1 + iRun.w * 40.0); b.y += k * b.x - 0.07 + 0.01 * sin(uTime * 1.7 + iRun.w * 20.0); }
  float base = boat ? 0.0 : ${RAIL_Y.toFixed(3)} - 0.012;
  vec2 p = near(line < 0.5 ? vec2(${RAIL_AT[0].toFixed(1)}, a) : !boat ? vec2(a, ${RAIL_AT[1].toFixed(1)}) : vec2(${CANAL.toFixed(1)} + dirn * 0.19, a));
  if (line > 0.5 && !boat) { b.xz = vec2(b.z, -b.x); n.xz = vec2(n.z, -n.x); }
  float s = standing(p) * (boat ? 1.0 - uShade : uRun.z) * offSquare(p);
  vec3 w = vec3(p.x, base * s - 0.05 * (1.0 - s), p.y) + b * s;
  vUv = uv; vL = position; vN = n; vSeed = iRun.w; vW = w; vSh = uSunMat * vec4(w + n * 0.03, 1.0);
  vAlong = boat ? mod(w.z + 2.5, 5.0) - 2.5 : 2.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

/** The logo: a slab of letters with a dark glass roof, a lit rim and a slit of light round its walls. */
const LOGO_VS = SHARED + /* glsl */ `
varying vec3 vP, vNw, vW;
void main() {
  vP = vec3(position.xy / 5.0, position.z);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vNw = mat3(uLogoN) * normal;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const LOGO_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform vec4 uGlow;  // the rim's, the slit's, the sheen's place, how much of the letters is lit
uniform float uPale; // how much a pale palette's light is held back, so that the letters never burn out
uniform float uCap;  // the most light the letters may have
varying vec3 vP, vNw, vW;
` + SHARED + LIGHT + /* glsl */ `
void main() {
  vec3 n = normalize(vNw);
  vec2 q = vP.xy;
  float edge = -(texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  float top = smoothstep(0.55, 0.9, n.y), side = clamp(vP.z / 0.35, -1.0, 1.0);
  float fw = max(fwidth(q.x), 1e-5);
  vec3 face = mix(uHa, vec3(1.0), 0.5 * (1.0 - min(uHa.x, min(uHa.y, uHa.z))));
  vec3 glass = mix(uHc, uHb, 0.5 + 1.6 * q.y) * 0.09 + uHa * 0.02;
  vec2 pg = abs(fract(q * 24.0) - 0.5), pw = max(fwidth(q) * 24.0, vec2(1e-3));
  float panel = max(smoothstep(0.5 - 1.5 * pw.x, 0.5, pg.x), smoothstep(0.5 - 1.5 * pw.y, 0.5, pg.y)) * smoothstep(0.012, 0.03, edge) * sdown(0.2, 0.5, pw.x);
  float sw = (q.x - q.y * 1.5 - uGlow.z) * 6.0, sheen = exp(-sw * sw);
  float rim = sdown(0.009, 0.009 + max(fw * 1.5, 0.003), edge);
  float inner = sdown(0.01, 0.045, edge) * (1.0 - rim);
  vec3 roof = glass + uHb * panel * 0.08 + uHa * sheen * (0.12 + 0.2 * uInt) * (1.0 - rim)
    + mix(uHa, face, 0.45) * rim * uGlow.x + mix(uHb, face, 0.75) * inner * (0.36 + 0.7 * uGlow.w) + face * (0.16 + 0.3 * uGlow.w) * (0.75 + 1.2 * q.y) * (1.0 - rim);
  float slit = sdown(0.05, 0.18, abs(side + 0.1));
  float wx = q.x * 90.0 + q.y * 90.0;
  float win = step(0.6, fract(wx)) * step(0.8, hash11(floor(wx) + floor(uClock) * 7.1)) * step(abs(side - 0.5), 0.16) * sdown(0.25, 0.6, fwidth(wx));
  vec3 wall = uHc * 0.03 + 0.012 + uSunCol * 0.05 * max(dot(n, uSunDir), 0.0)
    + uHb * slit * uGlow.y + uHa * win * 0.7 + uHa * smoothstep(0.82, 1.0, side) * 0.3;
  vec3 hv = normalize(uSunDir - uView);
  vec3 glint = uHa * pow(max(dot(n, hv), 0.0), 40.0) * 0.5;
  vec3 col = (mix(wall, roof, top) + glint) * uPale;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col *= min(1.0, uCap / max(lum, 1e-3));
  gl_FragColor = vec4(col, 1.0);
}`;
/** The light that falls from its underside: the letters again and again, each lower and fainter. */
const FALL_VS = SHARED + /* glsl */ `
attribute float iDown;
varying vec2 vQ; varying float vD;
uniform float uFall;
void main() {
  vQ = position.xy * vec2(1.0, 0.25); vD = iDown;
  vec4 w = modelMatrix * vec4(vQ * 5.0 * (1.0 + iDown * 0.12), 0.0, 1.0);
  w.y -= 0.02 + iDown * uFall;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FALL_FS = /* glsl */ `
varying vec2 vQ; varying float vD;
uniform vec4 uGlow; uniform float uFallAmt;
` + SHARED + /* glsl */ `
void main() {
  vec2 l = texture2D(uLogo, vec2(vQ.x * 0.5 + 0.5, vQ.y * 2.0 + 0.5)).rg;
  gl_FragColor = vec4(mix(uHb, uHa, 0.4) * mix(l.r, l.g, 0.3 + 0.7 * vD) * exp(-vD * 3.0) * (1.0 - vD) * uFallAmt, 1.0);
}`;

/** Lanterns that people let go from the square and the roofs round it: they float up through a breakdown. */
const LANTERN_VS = SHARED + /* glsl */ `
attribute vec4 iLan; // where from (x, z, from the square's middle), seed, how fast
uniform vec3 uRight, uUp; uniform float uLanterns;
varying vec2 vQ; flat varying float vSeed; varying float vA;
void main() {
  float t = fract(uTime * 0.021 * iLan.w + iLan.z * 7.0), s = iLan.z;
  vec3 w = vec3(uSquare.x + iLan.x, 0.3 + t * 9.0, uSquare.y + iLan.y);
  w.xz += vec2(sin(uTime * 0.31 + s * 30.0), cos(uTime * 0.27 + s * 50.0)) * (0.15 + 0.7 * t) + vec2(1.1, 0.5) * t;
  vQ = position.xy; vSeed = s;
  vA = smoothstep(s, s + 0.12, uLanterns * 1.12) * smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.8, 1.0, t)) * standing(w.xz);
  vec3 o = (uRight * position.x + uUp * position.y) * 0.2;
  gl_Position = projectionMatrix * viewMatrix * vec4(w + o, 1.0);
  if (vA <= 0.0) gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
}`;
const LANTERN_FS = /* glsl */ `
varying vec2 vQ; flat varying float vSeed; varying float vA;
` + SHARED + /* glsl */ `
void main() {
  vec2 q = vQ * vec2(1.0, 0.85), b = abs(q) - vec2(0.17 + 0.05 * q.y, 0.24);
  float body = sdown(-0.03, 0.03, max(b.x, b.y)), halo = exp(-dot(q, q) * 7.0) * sdown(0.7, 1.0, length(vQ));
  float flame = 0.8 + 0.2 * sin(uTime * 2.3 + vSeed * 80.0);
  vec3 c = mix(vec3(1.0, 0.55, 0.2), vSeed < 0.33 ? uHa : uHb, vSeed < 0.6 ? 0.45 : 0.15);
  gl_FragColor = vec4(c * (body * (1.1 - 0.9 * q.y) * 1.5 + halo * 0.22) * flame * vA, 1.0);
}`;

/** The searchlights. */
const BEAM_VS = SHARED + /* glsl */ `
attribute vec4 iLot; attribute vec4 iMast; // offset x, z (a big one: which corner of the square), seed, 1: a big one
uniform vec3 uSee; uniform vec2 uBeams; // how bright, how wild
varying vec2 vQ; flat varying float vSeed; varying float vA;
void main() {
  vec4 st = texture2D(uState, iLot.zw);
  vec2 at = near(iLot.xy) + iMast.xy;
  vec3 foot = vec3(at.x, st.x, at.y);
  float s = iMast.z, a = s * TAU + uClock * TAU / 16.0 * (s < 0.5 ? 1.0 : -1.0), lean = 0.28 + 0.2 * sin(uClock * TAU / 32.0 + s * 30.0);
  bool big = iMast.w > 0.5;
  if (big) { // from the far corners and the two ends of the square, out and up, swinging over two bars: never across the letters
    vec2 c = iMast.xy * (vec2(uSquare.z, uSquareD) + 0.55);
    at = uSquare.xy + uSquareB.xy * c.x + vec2(-uSquareB.y, uSquareB.x) * c.y;
    foot = vec3(at.x, 0.05, at.y);
    vec2 o = uSquareB.xy * iMast.x - vec2(-uSquareB.y, uSquareB.x) * 0.35;
    a = atan(o.y, o.x) + 0.4 * sin(uClock * TAU / 8.0 + s * TAU); lean = 0.42 + 0.16 * sin(uClock * TAU / 16.0 + s * 9.0);
  }
  vec3 d = normalize(vec3(cos(a) * lean, 1.0, sin(a) * lean));
  float len = big ? 17.0 : 12.0;
  vec3 side = cross(d, uSee); side *= inversesqrt(max(dot(side, side), 1e-4));
  vQ = vec2(position.x, position.y);
  float along = position.y * len, wide = big ? 0.12 + along * 0.1 : 0.045 + along * 0.06;
  vec3 w = foot + d * along + side * position.x * wide;
  vSeed = s; vA = uBeams.x * smoothstep(s * 0.7, s * 0.7 + 0.3, uBeams.x) * standing(at) * (big ? uSquare.w * 1.3 : step(0.4, st.x));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const BEAM_FS = /* glsl */ `
varying vec2 vQ; flat varying float vSeed; varying float vA;
` + SHARED + /* glsl */ `
void main() {
  float x = 1.0 - vQ.x * vQ.x;
  float y = pow(max(1.0 - vQ.y, 0.0), 1.6);
  vec3 c = vSeed < 0.5 ? uHa : mix(uHa, uHb, 0.7);
  gl_FragColor = vec4(c * x * x * (y * 0.32 + 0.9 * exp(-vQ.y * 40.0)) * vA, 1.0);
}`;

/** The fireworks: SHELLS shells, each a slot that fires every few beats and bursts on the beat. */
const SHELLS = 10, SPARKS = 230;
const FIRE_VS = SHARED + /* glsl */ `
attribute vec4 iSpark; // direction (x, y, z), seed
attribute float iShell;
uniform vec4 uShell[${SHELLS}];  // where it bursts, its age in beats from the burst (under 0: it climbs)
uniform vec4 uShellCol[${SHELLS}]; // colour, how big
uniform vec3 uSee, uRight, uUp;
varying vec2 vQ; varying vec3 vCol;
vec3 at(vec4 sh, float size, float t) { // a spark t beats after the burst: fast, then hanging, then falling
  float r = size * (1.0 - exp(-t * 2.4)) * (0.72 + 0.28 * fract(iSpark.w * 13.0));
  return sh.xyz + iSpark.xyz * r - vec3(0.0, 0.22 * t * t, 0.0);
}
void main() {
  int k = int(iShell + 0.5);
  vec4 sh = uShell[k], c = uShellCol[k];
  float t = sh.w;
  gl_Position = vec4(3.0, 3.0, 3.0, 1.0); vQ = vec2(0.0); vCol = vec3(0.0);
  if (c.w <= 0.0 || t > 4.0) return;
  vec3 now, old; float bright;
  if (t < 0.0) { // it climbs: a few sparks trail up
    float u = fract(iSpark.w * 31.0) * 0.35, q = 1.0 + t - u * 0.5;
    if (q < 0.0 || iSpark.w > 0.25) return;
    now = sh.xyz - vec3(0.0, (1.0 - q) * (1.0 - q) * 7.0, 0.0); old = now - vec3(0.0, 0.25, 0.0);
    bright = 0.7 * (1.0 - u * 2.5);
  } else {
    now = at(sh, c.w, t); old = at(sh, c.w, max(t - 0.16, 0.0));
    float life = 2.0 + 1.8 * fract(iSpark.w * 7.0);
    bright = exp(-t * 1.1) * 2.6 * (1.0 - smoothstep(life * 0.7, life, t));
    bright *= 0.75 + 0.25 * sin(iSpark.w * 90.0 + t * 9.0);
  }
  vec2 a = vec2(dot(now, uRight), dot(now, uUp)), b = vec2(dot(old, uRight), dot(old, uUp));
  vec2 d = a - b; float L = length(d); vec2 dir = L > 1e-5 ? d / L : vec2(1.0, 0.0);
  float s = 0.03 + 0.02 * exp(-max(t, 0.0) * 3.0);
  vec2 q = position.xy * vec2(0.5 * L + s, s);
  vQ = position.xy;
  vec2 o = -dir * 0.5 * L + dir * q.x + vec2(-dir.y, dir.x) * q.y;
  vCol = c.rgb * bright * mix(1.0, 1.6, step(0.8, fract(iSpark.w * 17.0)));
  gl_Position = projectionMatrix * viewMatrix * vec4(now + uRight * o.x + uUp * o.y, 1.0);
}`;
const FIRE_FS = /* glsl */ `
varying vec2 vQ; varying vec3 vCol;
void main() { float r = 1.0 - vQ.y * vQ.y, h = smoothstep(-1.0, 1.0, vQ.x); gl_FragColor = vec4(vCol * r * r * h * (1.0 - vQ.x * vQ.x * 0.6), 1.0); }`;

/** How large the clouds that throw the shadows are: these lie before their clouds in the picture, so they grow as the bank comes in, and go as it leaves. */
export const SHADE_SIZE = 'sdown(0.95, 1.2, abs(uBank.x))';
/** The clouds: cotton wool on threads, as over a model railway. A bank of them drifts across the picture, higher than the logo and the plane. */
const COTTON_VS = SHARED + /* glsl */ `
attribute vec4 iCloud; // its place in the bank (across, in picture widths; up, in heights), its size, its seed
attribute float iShell; // 0 the wool itself, up to 1 the fluff round it
uniform vec3 uRight, uUp, uView;
uniform vec4 uBank; // where the bank's middle is (across, in picture widths; up, in heights), the picture's height, its shape
uniform float uBankH; // how high it hangs
varying vec3 vL, vN, vW; varying vec4 vSh; flat varying float vShell, vSeed;
void main() {
  float s = iCloud.z * uBank.z * COTTON_SIZE, a = iCloud.w * TAU + 0.3 * sin((uClock / 32.0 + iCloud.w * 3.0) * TAU);
  vec3 c = vec3(uTile.x, 0.0, uTile.y) + uRight * ((uBank.x + iCloud.x) * uBank.z * uBank.w) + uUp * ((uBank.y + iCloud.y + 0.006 * sin((uClock / 16.0 + iCloud.w * 5.0) * TAU)) * uBank.z);
  #ifdef SHADE
    float high = 0.42 * uBankH; // (so low that the shadow lies on the streets beside the cloud, in the picture)
  #else
    float high = uBankH + iCloud.w * 1.5;
  #endif
  c += uView * ((high - c.y) / min(uView.y, -0.05));
  vec3 p = position + normal * (iShell * 0.075), n = normal;
  p.xz = rot(a) * p.xz; n.xz = rot(a) * n.xz;
  vec3 w = c + p * s;
  vL = position; vN = n; vW = w; vShell = iShell; vSeed = iCloud.w; vSh = uSunMat * vec4(w + n * 0.05, 1.0);
  gl_Position = abs(uBank.x) > 1.2 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const COTTON_FS = /* glsl */ `
uniform sampler2D uSdf;
varying vec3 vL, vN, vW; varying vec4 vSh; flat varying float vShell, vSeed;
` + SHARED + LIGHT + /* glsl */ `
void main() {
  bool thread = vL.y > 1.1;
  vec2 g = vec2(vL.x + vL.z * 0.73, vL.y - vL.z * 0.41) + vSeed * 17.0;
  float strand = vnoise(g * vec2(31.0, 17.0) + 2.0 * vnoise(g * 9.0)) * 0.6 + vnoise(g.yx * vec2(53.0, 23.0)) * 0.4;
  float a = 1.0;
  #ifdef FLUFF
    a = thread ? 0.0 : 0.6 * (1.0 - vShell) * clamp((strand - 0.30 - 0.35 * vShell) * 3.0, 0.0, 1.0);
    if (a < 0.01) discard;
  #endif
  vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-4));
  float dark = max(uMood.x, uMood.z), sun = sunlit(vSh), low = 1.0 - smoothstep(0.0, 0.55, vL.y);
  vec3 alb = thread ? vec3(0.3) : vec3(0.60, 0.59, 0.58) * (0.70 + 0.55 * strand);
  vec3 col = lit(alb, n, vW, sun, 1.0 - 0.6 * low);
  col += alb * uSunCol * 0.12 * (0.5 + 0.5 * dot(n, uSunDir)); // the light goes into the wool and comes out again
  vec2 q = shipPlane();
  float beat = exp(-uPhase * 4.0), under = max(0.55 - 0.6 * n.y, 0.0);
  col += alb * under * (mix(uHb, uHc, 0.4) * (0.10 * dark + 0.30 * uMood.z) // the city under it, and the logo it hides
    + uHa * sdown(0.3, 1.5, length(q * vec2(0.8, 2.0))) * (0.10 + 0.55 * dark) * (0.6 + 0.4 * beat));
  gl_FragColor = vec4(0.72 * (1.0 - exp(-1.15 * min(max(col, 0.0), vec3(6.0)))), a); // (under the light where the page's bloom begins: white wool, no lamp)
}`;

/** Smoke: from the chimneys at any hour, and from the roofs after the party. */
const SMOKE_VS = SHARED + /* glsl */ `
attribute vec4 iLot; attribute vec4 iPuff; // offset x, z, height over the roof line, seed
uniform vec3 uRight, uUp; uniform vec2 uSmoke; // the chimneys', the roofs'
varying vec2 vQ; varying float vA; flat varying float vSeed;
void main() {
  vec4 st = texture2D(uState, iLot.zw);
  vec2 at = near(iLot.xy);
  float chimney = step(0.001, iPuff.z), amt = mix(uSmoke.y, uSmoke.x, chimney);
  float t = fract(uTime * (0.045 + 0.02 * iPuff.w) + iPuff.w * 7.0);
  float size = mix(0.12, 0.85, t) * mix(1.5, 1.0, chimney);
  vec3 w = vec3(at.x + iPuff.x, st.x + iPuff.z, at.y + iPuff.y) + vec3(0.55, 1.5, 0.25) * t * mix(1.3, 1.0, chimney) + vec3(sin(uTime * 0.3 + iPuff.w * 20.0) * 0.2 * t, 0.0, 0.0);
  vQ = position.xy; vSeed = iPuff.w;
  vA = amt * smoothstep(0.0, 0.12, t) * (1.0 - t) * (1.0 - t) * step(0.2, st.x) * standing(at);
  gl_Position = projectionMatrix * viewMatrix * vec4(w + (uRight * position.x + uUp * position.y) * size, 1.0);
}`;
const SMOKE_FS = /* glsl */ `
varying vec2 vQ; varying float vA; flat varying float vSeed;
` + SHARED + /* glsl */ `
void main() {
  float r = dot(vQ, vQ);
  float n = vnoise(vQ * 2.2 + vSeed * 40.0 + vec2(0.0, -uTime * 0.25)) * 0.65 + vnoise(vQ * 5.0 - vSeed * 9.0) * 0.35;
  float a = vA * sdown(0.0, 1.0, r + (n - 0.5) * 0.9) * 0.6;
  vec3 c = uSkyCol * 0.9 + uSunCol * 0.12 + uStreetCol * 0.1;
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
}`;

// ---------------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------------
const SHADOW = 2048;
const BASE_AZ = 0.6;
// The camera's place runs over many copies of the tile before it wraps: the mist and the clouds do not repeat with it
export const RANGE = CITY * 16;

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }   // NaN: 0
function ease(x: number): number { const c = clamp01(x); return c * c * (3 - 2 * c); }
function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
function mod64(x: number): number { return x - 64 * Math.floor(x / 64); }
function wrap(d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); }
function approach(cur: number, target: number, rate: number, dt: number): number { return cur + (target - cur) * (1 - Math.exp(-dt * rate)); }
function hash(n: number): number { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }

/** How far the drop's wave has run, `b` beats into the drop: it starts on the second beat, when the flash is gone, and goes a step a beat. */
export function dropWave(b: number): number {
  const t = b - 1, k = Math.floor(t);
  return t < 0 ? -9 : 6 * (k + 1 - Math.pow(1 - (t - k), 2.2)) + 0.5 * t;
}

/** A box from the ground up: x and z -1..1, y 0..1; `floor`: with its underside (the wheel's parts turn it up). */
function boxGeometry(floor: boolean): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 1, 2);
  g.translate(0, 0.5, 0);
  const idx = Array.from(g.index!.array as ArrayLike<number>);
  const nor = g.attributes.normal;
  const keep: number[] = [];
  for (let i = 0; i < idx.length; i += 3) if (floor || nor.getY(idx[i]) > -0.5) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  g.setIndex(keep);
  g.deleteAttribute('uv');
  return g;
}
function tubeGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false);
  g.translate(0, 0.5, 0);
  const idx = Array.from(g.index!.array as ArrayLike<number>);
  const nor = g.attributes.normal;
  const keep: number[] = [];
  for (let i = 0; i < idx.length; i += 3) if (nor.getY(idx[i]) > -0.5) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  g.setIndex(keep);
  g.deleteAttribute('uv');
  return g;
}
/** A cloud of cotton wool: balls of it pressed together, flat underneath, half its width 1; and the thread it hangs on. */
function cotton(): THREE.BufferGeometry {
  const balls = [[0, 0.3, 0, 0.46], [-0.42, 0.2, 0.05, 0.36], [0.42, 0.22, -0.04, 0.37], [-0.74, 0.12, 0, 0.24], [0.74, 0.13, 0.04, 0.25], [0.14, 0.52, 0.05, 0.3], [-0.2, 0.5, -0.08, 0.28],
    [0, 0.2, 0.32, 0.3], [-0.3, 0.18, -0.3, 0.28], [0.36, 0.16, 0.3, 0.27], [0.32, 0.18, -0.32, 0.28], [-0.56, 0.14, 0.24, 0.2], [0.58, 0.3, 0.16, 0.22]];
  const at = function (x: number, y: number, z: number): number { return hash(x * 1.7 + y * 57.3 + z * 131.9); };
  const noise = function (x: number, y: number, z: number): number {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = ease(x - i), v = ease(y - j), w = ease(z - k);
    const side = function (d: number): number { return lerp(lerp(at(i, j, k + d), at(i + 1, j, k + d), u), lerp(at(i, j + 1, k + d), at(i + 1, j + 1, k + d), u), v); };
    return lerp(side(0), side(1), w);
  };
  const pos: number[] = [], nor: number[] = [], ball = new THREE.IcosahedronGeometry(1, 6).attributes.position;
  balls.forEach(function (b, n) {
    for (let i = 0; i < ball.count; i += 3) {
      const p: number[] = [], q: number[] = [];
      let hidden = true;
      for (let c = i; c < i + 3; c++) {
        const x = ball.getX(c), y = ball.getY(c), z = ball.getZ(c), m = 0.72 + 0.36 * noise(x * 2.3 + n * 9, y * 2.3, z * 2.3) + 0.2 * noise(x * 5.5, y * 5.5 + n * 7, z * 5.5);
        const px = b[0] + x * b[3] * m, py = b[1] + y * b[3] * m, pz = b[2] + z * b[3] * m;
        if (!balls.some(function (o, k) { return k !== n && Math.hypot(px - o[0], py - o[1], pz - o[2]) < o[3] * 0.72; })) hidden = false;
        // its light turns softly over the whole cloud, not ball by ball
        const nx = x + 0.45 * px, ny = y + 0.45 * (py - 0.15), nz = z + 0.45 * pz, l = Math.hypot(nx, ny, nz) || 1;
        p.push(px, py < 0.02 ? 0.02 + (py - 0.02) * 0.3 : py * 0.8, pz * 0.8); q.push(nx / l, ny / l, nz / l);
      }
      if (!hidden) { pos.push.apply(pos, p); nor.push.apply(nor, q); }
    }
  });
  for (let k = 0; k < 3; k++) { // the thread, a prism of three sides
    const a = [k, k + 1].map(function (i) { return [0.006 * Math.cos(i * 2.0944), 0.006 * Math.sin(i * 2.0944)]; });
    for (const [e, y] of [[0, 0.5], [1, 0.5], [1, 14], [0, 0.5], [1, 14], [0, 14]]) { pos.push(a[e][0], y, a[e][1]); nor.push(Math.cos((k + 0.5) * 2.0944), 0, Math.sin((k + 0.5) * 2.0944)); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
function instanced(base: THREE.BufferGeometry, attrs: { [name: string]: [ArrayLike<number>, number] }, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.index);
  Object.keys(base.attributes).forEach(function (k) { g.setAttribute(k, base.attributes[k]); });
  Object.keys(attrs).forEach(function (k) { g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(attrs[k][0]), attrs[k][1])); });
  g.instanceCount = count;
  return g;
}

/** The toys as they lie in toys.bin.gz: how large each stands in the city, and in its own measure half its length, half its width, its height. */
export const TOYS = {
  taxi: [1.05, 0.164, 0.091, 0.153], police: [1.05, 0.168, 0.094, 0.132], car: [1.05, 0.164, 0.092, 0.148], pickup: [1.05, 0.165, 0.091, 0.156],
  bus: [1.1, 0.267, 0.087, 0.209], fire: [1.0, 0.375, 0.092, 0.528], engine: [1.35, 0.216, 0.101, 0.25], wagonA: [1.35, 0.206, 0.104, 0.27], wagonB: [1.35, 0.202, 0.103, 0.277],
  boat: [0.74, 0.328, 0.233, 0.431], guard: [0.76, 0.318, 0.207, 0.415], plane: [2.5, 0.28, 0.326, 0.351],
};

/** What stands on a roof, or goes up through it: middles (x, z) and half sizes, from the building's middle. */
export function onRoof(plan: Plan, r: Roof): number[][] {
  const out: number[][] = [], b = plan.buildings[r.b], u = (r.b % STATE_W + 0.5) / STATE_W, v = (Math.floor(r.b / STATE_W) + 0.5) / STATE_H, at = r.f * b.h + r.a;
  for (const p of [plan.boxes, plan.tubes]) for (let o = 0; o < p.lot.length; o += 4) {
    if (p.lot[o + 2] !== u || p.lot[o + 3] !== v || p.sty[o] > 8.5) continue; // (another building's; a crane's jib, a wheel)
    if (p.y[o] * b.h + p.y[o + 1] < at + 0.12 && p.y[o + 2] * b.h + p.y[o + 3] > at + 0.02) out.push([p.box[o], p.box[o + 1], p.box[o + 2], p.box[o + 3]]);
  }
  return out;
}

/** How many people there are to choose from (folk.bin.gz). */
const FIGURES = 8;

/** The bank of clouds: each one's place in it (across, in picture widths; up, in heights), its size, its seed. Its middle is as wide as the logo and hides it; some hang higher and lower. */
const BANK = [[-0.47, 0.04, 0.13, 0.13], [-0.3, -0.07, 0.22, 0.71], [-0.13, 0.0, 0.28, 0.37], [0.0, -0.1, 0.24, 0.05], [0.09, -0.02, 0.3, 0.92], [0.27, -0.08, 0.23, 0.55], [0.4, 0.02, 0.15, 0.24], [0.53, -0.04, 0.09, 0.83],
  [-0.6, 0.2, 0.1, 0.62], [-0.38, -0.36, 0.13, 0.29], [-0.16, 0.27, 0.11, 0.47], [0.2, -0.38, 0.1, 0.77], [0.31, 0.24, 0.13, 0.08], [0.6, -0.27, 0.12, 0.41]];
/** It sets out from the left edge on these beats of a chapter, and again every PASS_EVERY; PASS beats later it has gone out over the right one. */
const PASS_AT: { [c in Chapter]?: number } = { groove: 16, peak: 64, outro: 24 }, PASS_EVERY = 96, PASS = 32, OUT = 1.2;
/** How far a bank is on its way across, 0 to 1 (-1: none is on its way): not where the chapter is known to end before it is out. */
export function bankFor(s: { chapter: Chapter; beatsIn: number; beatsLeft: number | null }): number {
  const from = PASS_AT[s.chapter];
  if (from === undefined || s.beatsIn < from) return -1;
  const x = (s.beatsIn - from) % PASS_EVERY;
  return x > PASS || (s.beatsLeft !== null && s.beatsLeft < PASS - x) ? -1 : x / PASS;
}

/** What a chapter asks of the picture: every value is glided to, so any chapter can follow any other. */
interface Look {
  zoom: number;     // the picture's height, in world units
  elev: number;     // how steeply the camera looks down
  night: number;
  dawn: number;
  lit: number;      // the share of windows that are lit
  tall: number;     // how much taller than by day the climbing towers stand
  ship: number;     // the logo's width, as a share of the picture's
  sx: number; sy: number; // where it is on the screen, in picture heights from the middle
  land: number;     // 1: on its square
  beams: number;
  drive: number;    // the traffic
  pan: number;      // how fast the city slides under the camera
  mist: number;
}

/** The first party of the year. */
export class IsoCity implements Scene {
  name = 'Iso City';
  kind: Kind = 'both';
  bloom = 0.6;
  split = 1;
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 120);
  /**
   * Its own exit and entrance: the city itself. Leaving, it sinks into the ground from the edges of the picture in to
   * the logo, its lights going out, until the logo hangs alone over the dark ground in its own light. Coming in, it
   * rises out of the ground round the logo and spreads to the edges.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  /** It tells its own story, and its drop is its own bang: the logo shoots up and the wave runs out from it. */
  story = { drop: 'own' as const };
  readonly plan = planCity();
  /** The buildings' texels, as the shaders read them: height, windows, neon, party. */
  readonly state = new Float32Array(STATE_W * STATE_H * 4);
  private stateTex = new THREE.DataTexture(this.state, STATE_W, STATE_H, THREE.RGBAFormat, THREE.FloatType);
  private shadowScene = new THREE.Scene();
  private shadowCam = new THREE.OrthographicCamera(-20, 20, 20, -20, 1, 90);
  private shadowRt: THREE.WebGLRenderTarget;
  readonly u = {
    uState: { value: this.stateTex as THREE.Texture },
    uTile: { value: new THREE.Vector4(0, 0, CITY, 1 / CITY) },
    uClock: { value: 0 },
    uBars: { value: 0 },
    uSunMat: { value: new THREE.Matrix4() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Vector3() },
    uSkyCol: { value: new THREE.Vector3() },
    uStreetCol: { value: new THREE.Vector3() },
    uMistCol: { value: new THREE.Vector3() },
    uHa: { value: new THREE.Vector3(1, 1, 1) },
    uHb: { value: new THREE.Vector3(1, 1, 1) },
    uHc: { value: new THREE.Vector3(1, 1, 1) },
    uMood: { value: new THREE.Vector4() },
    uWaveA: { value: new THREE.Vector4() },
    uWaveB: { value: new THREE.Vector4() },
    uFrontC: { value: new THREE.Vector4() },
    uFire: { value: [0, 1, 2, 3].map(function () { return new THREE.Vector4(); }) },
    uFireCol: { value: [0, 1, 2, 3].map(function () { return new THREE.Vector3(); }) },
    uShip: { value: new THREE.Vector4() },
    uShipMat: { value: new THREE.Vector4(1, 0, 0, 1) },
    uShipAt: { value: new THREE.Vector4() },
    uMist: { value: new THREE.Vector4(0, 1, 0, 0) },
    uShadow: { value: null as THREE.Texture | null },
    uLots: { value: null as THREE.Texture | null },
    uSquare: { value: new THREE.Vector4() },
    uSquareD: { value: 1 },
    uSquareB: { value: new THREE.Vector4(1, 0, 0, 0) },
    uDrive: { value: 0 },
    uRun: { value: new THREE.Vector3() },
    uLift: { value: 0 },
    uLanterns: { value: 0 },
    uCrowd: { value: new THREE.Vector4() },
    uCrowdAt: { value: new THREE.Vector4(0, 0, 1, 1) },
    uShade: { value: 0 },
    uLogoN: { value: new THREE.Matrix3() },
    uGlow: { value: new THREE.Vector4() },
    uView: { value: new THREE.Vector3() },
    uPale: { value: 1 },
    uCap: { value: 6 },
    uFall: { value: 1 },
    uFallAmt: { value: 0 },
    uSee: { value: new THREE.Vector3() },
    uLampAt: { value: new THREE.Vector3(0, 20, 0) },
    uPlane: { value: new THREE.Matrix4() },
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uBeams: { value: new THREE.Vector2() },
    uShell: { value: Array.from({ length: SHELLS }, function () { return new THREE.Vector4(0, 0, 0, 99); }) },
    uShellCol: { value: Array.from({ length: SHELLS }, function () { return new THREE.Vector4(); }) },
    uSmoke: { value: new THREE.Vector2() },
    uBank: { value: new THREE.Vector4(OUT + 0.1, 0, 10, 16 / 9) },
    uBankH: { value: 10 },
  };
  private logo: THREE.Mesh;
  private fall: THREE.Mesh;
  /** What it is made of: scanned toys, photographed wood, enamel, sandpaper, felt and a table (live/iso-city/CREDITS.md). */
  private stock = new Stock('iso-city');
  /** Over another scene: a corner of the toy city (iso-city-hint.ts), of the same toys and people. */
  hint: IsoCityHint;
  /** Everybody who dances, a list for each of the eight figures, ten numbers a dancer (iLot, iMan, iWho); which of them are on which roof; and those the picture shows. */
  readonly dancers: Float32Array[] = [];
  readonly floors: Array<{ r: Roof; from: number[]; to: number[] }> = [];
  readonly onRoofs: Array<{ g: THREE.InstancedBufferGeometry; buf: THREE.InstancedInterleavedBuffer }> = [];
  load(): Promise<void> { return this.stock.load(); }

  // ---- What it keeps between frames ----
  private aspect = 16 / 9;
  private fresh = true;           // no frame since enter()
  private look: Look = { zoom: 10, elev: 0.6, night: 0, dawn: 0, lit: 0.1, tall: 0, ship: 0.3, sx: 0, sy: 0.1, land: 0, beams: 0, drive: 1, pan: 1, mist: 0 };
  private shipV = 0; private shipX = 0.3; // the logo's size, a spring
  private panX = 22; private panZ = 27;
  private az = BASE_AZ;
  private lastJ = -1;
  private variant = NaN;
  private sight = 0;              // where the camera is going
  private seen: number[] = [];    // and where it has just been
  private drive = 0;
  private dark = 0;               // how many streets have gone dark in the outro
  private crowd = 0;              // how many people have come to the square
  private stays = 1;              // and, as they go, how large they still are
  private climb = 0;              // the step the build stands on
  private grown = Infinity;       // how many buildings the intro has pushed up
  private bar = NaN; private beatN = NaN;
  private was: Chapter | null = null; private at = 0; private p = 0; // the chapter, the beats into it and how far it is, as of the last frame
  private lamp = { face: 0.06, hit: 0, scrim: 0.6, pool: 1, heat: 0, street: 1 }; // the letters' own light and its beat, the dark behind them, their light on the city, the build's glow, the street lamps
  private neon = 0; private party = 0;
  private swing = 0;              // how much the towers bounce
  private square = { x: 0, z: 0, yaw: 0 };
  private quarter = 0;            // the side the camera looks from; held while the logo is down on its square, and through a drop
  private azV = 0;
  private swallow = 0;            // how far the towers of a build may stand before the logo
  private bank = { x: OUT + 0.1, v: 0 }; // the clouds: where their bank is across the picture, and how fast it drifts (a beat)
  private round = 0;              // the beat of its rounds the plane is on, less the music's running beat
  private away = 1;               // how far the plane is off: 0 on its round over the roofs, 1 out of the picture
  private veer = 0;               // how fast its round grows as it flies off (a second)
  private dip = 0;
  private ring = [99, 99]; private ringPow = [0, 0];
  private mistX = 0;
  private fired: number[] = Array.from({ length: SHELLS }, function () { return NaN; });
  private live: number[] = Array.from({ length: SHELLS }, function () { return 0; });
  private sky = Array.from({ length: SHELLS }, function () { return new THREE.Vector4(); }); // where each shell went up (x, z), its colour, its size
  private R = new THREE.Vector3(); private Up = new THREE.Vector3(); private F = new THREE.Vector3();
  private m4 = new THREE.Matrix4(); private tmp = new THREE.Vector3(); private tmp2 = new THREE.Vector3();

  constructor() {
    const plan = this.plan, u = this.u, scene = this.scene, shadowScene = this.shadowScene;
    if (plan.buildings.length > STATE_W * STATE_H) throw new Error('more buildings than texels: ' + plan.buildings.length);
    this.stateTex.minFilter = this.stateTex.magFilter = THREE.NearestFilter;
    const lots = new THREE.DataTexture(plan.lots, LOTS, LOTS, THREE.RGBAFormat, THREE.FloatType);
    lots.needsUpdate = true;
    u.uLots.value = lots;
    this.shadowRt = new THREE.WebGLRenderTarget(SHADOW, SHADOW, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const depth = new THREE.DepthTexture(SHADOW, SHADOW, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.shadowRt.depthTexture = depth;
    u.uShadow.value = depth;

    const stock = this.stock;
    const uniforms = Object.assign({}, U, u, {
      uGrain: { value: stock.picture('grain.webp', { repeat: true }) }, uBase: { value: stock.picture('base.webp', { repeat: true }) },
      uTable: { value: stock.picture('table.webp', { repeat: true, colour: true }) }, uToys: { value: stock.picture('toys.webp', { colour: true }) },
    }) as unknown as { [k: string]: THREE.IUniform };
    const EXTRA = 'uniform float uShade; uniform mat3 uLogoN;\n';
    function material(vs: string, fs: string, o: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
      return new THREE.ShaderMaterial(Object.assign({ uniforms, vertexShader: GLSL_COMMON + EXTRA + vs, fragmentShader: GLSL_COMMON + fs }, o));
    }
    function add(g: THREE.BufferGeometry, m: THREE.Material, order: number, to = scene): THREE.Mesh {
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false;
      to.add(mesh);
      return mesh;
    }
    const light = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const cityMat = material(CITY_VS, CITY_FS), shadowMat = material(SHADOW_VS, SHADOW_FS);
    const parts = function (p: Parts, base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
      return instanced(base, { iLot: [p.lot, 4], iBox: [p.box, 4], iY: [p.y, 4], iSty: [p.sty, 4] }, p.lot.length / 4);
    };
    const box = boxGeometry(false), boxes = parts(plan.boxes, boxGeometry(true)), tubes = parts(plan.tubes, tubeGeometry());
    add(boxes, cityMat, 0); add(tubes, cityMat, 1);
    add(boxes, shadowMat, 0, shadowScene); add(tubes, shadowMat, 1, shadowScene);
    const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    add(flat, material(GROUND_VS, GROUND_FS), 2);

    // the toys: each kind one mesh, drawn as often as it is there, and once more for its shadow
    const rnd = seeded(7), models: Array<[THREE.InstancedBufferGeometry, string]> = [];
    // some of them, and the people, once more for the scene's hint: the same buffers in a shape of their own (the GPU holds them once)
    const kept: { [name: string]: THREE.BufferGeometry } = {}, people = Array.from({ length: FIGURES }, function () { return new THREE.BufferGeometry(); });
    for (const k of ['engine', 'wagonA', 'wagonB', 'plane']) kept[k] = new THREE.BufferGeometry();
    const same = function (to: THREE.BufferGeometry, from: THREE.InstancedBufferGeometry): void {
      Object.keys(from.attributes).forEach(function (k) { const a = from.attributes[k]; if (!(a instanceof THREE.InstancedBufferAttribute || (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute)) to.setAttribute(k, a); });
      to.setIndex(from.index);
    };
    this.hint = new IsoCityHint({ toys: kept, people, uToys: uniforms.uToys, uGrain: uniforms.uGrain, figure: FIGURE, propellers: PROPELLERS });
    const toy = function (name: keyof typeof TOYS, vs: string, attr: string, at: number[], define = ''): void {
      const g = new THREE.InstancedBufferGeometry(), q = TOYS[name];
      if (attr) g.setAttribute(attr, new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
      g.instanceCount = attr ? at.length / 4 : 1;
      models.push([g, name]);
      const own = { uniforms: Object.assign({}, uniforms, { uToy: { value: new THREE.Vector4(q[0], q[1], q[2], q[3]) } }) };
      add(g, material(vs, define + TOY_FS, own), 3);
      add(g, material(vs, SHADOW_FS, own), 3, shadowScene);
    };
    // the traffic: every lane has one speed, so that no car drives through the one before it
    const cars: number[] = [], kinds: { [k: string]: number[] } = { taxi: [], police: [], car: [], pickup: [], bus: [], fire: [] };
    for (let line = 0; line < BLOCKS; line++) for (let lane = 0; lane < 4; lane++) {
      const along = lane < 2, on = lane % 2 === 0, many = 9 + Math.floor(rnd() * 3), speed = 0.5 + 0.25 * Math.floor(rnd() * 3), from = rnd() * CITY;
      if (line * PITCH === CANAL && along) continue; // no car drives in the canal
      for (let i = 0; i < many; i++) {
        let seed = rnd();
        while ((seed * 3) % 1 < 0.5 !== along || (seed * 7) % 1 < 0.5 !== on) seed = rnd(); // (as the shader reads its way out of its seed)
        const r = rnd(), at = [line * PITCH, from + (i + 0.6 * rnd()) * CITY / many, speed, seed];
        cars.push.apply(cars, at);
        kinds[r < 0.27 ? 'taxi' : r < 0.35 ? 'police' : r < 0.6 ? 'car' : r < 0.82 ? 'pickup' : r < 0.95 ? 'bus' : 'fire'].push(at[0], at[1], at[2], at[3]);
      }
    }
    Object.keys(kinds).forEach(function (k) { toy(k as keyof typeof TOYS, CAR_VS, 'iCar', kinds[k], '#define CAR\n'); });
    add(instanced(flat, { iCar: [cars, 4] }, cars.length / 4), material(TRAIL_VS, TRAIL_FS, light), 10);

    // the people: eight figures; which of the eight, where on which roof, how large (scaled from metres)
    const figure = function (g: THREE.InstancedBufferGeometry, k: number): void {
      stock.model('folk.bin.gz', function (p) {
        for (let i = 0; i < 3; i++) {
          g.setAttribute('aP' + i, new THREE.BufferAttribute(p.numbers('m' + k + '.p' + i) as Int16Array, 4));
          g.setAttribute('aN' + i, new THREE.BufferAttribute(p.numbers('m' + k + '.n' + i) as Int8Array, 4, true));
        }
        g.setIndex(new THREE.BufferAttribute(p.numbers('m' + k + '.i') as Uint16Array, 1));
        same(people[k], g);
      });
    };
    const folk: number[][] = Array.from({ length: FIGURES }, function () { return []; });
    this.floors = plan.roofs.map(function (r) {
      const area = r.hx * r.hz * 4, n = r.many || Math.min(26, Math.floor(area * 9));
      const b = plan.buildings[r.b], from = folk.map(function (q) { return q.length; });
      const built = onRoof(plan, r);
      for (let i = 0; i < n; i++) {
        let px = 0, pz = 0, free = false;
        for (let tries = 0; tries < 24 && !free; tries++) {
          px = rnd() * 2 - 1; pz = rnd() * 2 - 1;
          if (r.round) { // between the round penthouse and the edge
            const an = px * Math.PI, lo = 0.42 * r.hx + 0.06, hi = r.hx - 0.08, d = Math.sqrt(lerp(lo * lo, hi * hi, (pz + 1) / 2));
            px = Math.cos(an) * d; pz = Math.sin(an) * d;
          } else { px *= r.hx - 0.1; pz *= r.hz - 0.1; }
          free = built.every(function (q) { return Math.abs(r.x + px - q[0]) > q[2] + 0.05 || Math.abs(r.z + pz - q[1]) > q[3] + 0.05; });
        }
        if (!free) continue; // no room left between the machines
        folk[Math.min(FIGURES - 1, Math.floor(rnd() * FIGURES))].push(b.x, b.z, (r.b % STATE_W + 0.5) / STATE_W, (Math.floor(r.b / STATE_W) + 0.5) / STATE_H, r.x + px, r.z + pz, r.f, r.a, rnd(), 0.14 + rnd() * 0.028);
      }
      return { r, from, to: folk.map(function (q) { return q.length; }) };
    });
    this.dancers = folk.map(function (q) { return new Float32Array(q); });
    const peopleMat = material(PEOPLE_VS, PEOPLE_FS), crowdMat = material(CROWD_VS, CROWD_FS);
    this.dancers.forEach((all, k) => {
      const g = new THREE.InstancedBufferGeometry(), buf = new THREE.InstancedInterleavedBuffer(new Float32Array(all.length), 10);
      buf.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iLot', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('iMan', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('iWho', new THREE.InterleavedBufferAttribute(buf, 2, 8));
      g.instanceCount = 0;
      figure(g, k); add(g, peopleMat, 4);
      this.onRoofs.push({ g, buf });
    });
    for (let k = 0; k < FIGURES; k++) {
      const crowd: number[] = [], g = new THREE.InstancedBufferGeometry();
      for (let i = k; i < 620; i += FIGURES) crowd.push(rnd() * 2 - 1, rnd() * 2 - 1, (i + rnd()) / 620, 0.122 + rnd() * 0.024);
      g.setAttribute('iMan', new THREE.InstancedBufferAttribute(new Float32Array(crowd), 4));
      g.instanceCount = crowd.length / 4;
      figure(g, k); add(g, crowdMat, 4);
    }

    // the trees: two kinds in the parks and squares, a small one on the roofs
    const wood: { [k: string]: number[] } = { wide: [], round: [], small: [] };
    for (let i = 0; i < plan.trees.length; i += 10) wood[plan.trees[i + 6] + plan.trees[i + 7] > 0 ? 'small' : plan.trees[i + 8] < 0.5 ? 'wide' : 'round'].push(...plan.trees.slice(i, i + 10));
    const treeMat = material(TREE_VS, TREE_FS), treeShade = material(TREE_VS, SHADOW_FS);
    Object.keys(wood).forEach(function (k) {
      const g = new THREE.InstancedBufferGeometry(), buf = new THREE.InstancedInterleavedBuffer(new Float32Array(wood[k]), 10);
      g.setAttribute('iLot', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('iPut', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('iHow', new THREE.InterleavedBufferAttribute(buf, 2, 8));
      g.instanceCount = wood[k].length / 10;
      stock.model('trees.bin.gz', function (p) { p.into(g, k); });
      add(g, treeMat, 3); add(g, treeShade, 3, shadowScene);
    });

    // the trains (an engine and four wagons with cars on them), the boats, and the plane
    const train: { [k: string]: number[] } = { engine: [], wagonA: [], wagonB: [] }, boats: { [k: string]: number[] } = { boat: [], guard: [] };
    for (let line = 0; line < 2; line++) for (let k = 0; k < 4; k++) for (let c = 0; c < 5; c++) {
      train[c === 0 ? 'engine' : c % 2 ? 'wagonA' : 'wagonB'].push(line, k * 15 + line * 7, c * TOYS.engine[0] * 0.424, line ? 0.06 : 0.115); // (its seed says which way it goes: one line, one way)
    }
    for (let k = 0; k < 14; k++) boats[k % 3 ? 'boat' : 'guard'].push(2, k * CITY / 14 + rnd(), 0, rnd());
    [train, boats].forEach(function (q) { Object.keys(q).forEach(function (k) { toy(k as keyof typeof TOYS, RUN_VS, 'iRun', q[k]); }); });
    toy('plane', PLANE_VS, '', [], '#define PLANE\n');
    stock.model('toys.bin.gz', function (p) { models.forEach(function (m) { p.into(m[0], m[1]); if (kept[m[1]]) same(kept[m[1]], m[0]); }); });

    // the clouds, their fluff, and their shadows on the city
    const wool = cotton(), put: number[] = [], shell: number[] = [], LAYERS = 5;
    for (let k = 1; k <= LAYERS; k++) for (const b of BANK) { put.push.apply(put, b); shell.push(k / (LAYERS + 1)); }
    const clouds = instanced(wool, { iCloud: [BANK.reduce(function (a, b) { return a.concat(b); }, []), 4], iShell: [BANK.map(function () { return 0; }), 1] }, BANK.length);
    add(clouds, material('#define COTTON_SIZE 1.0\n' + COTTON_VS, COTTON_FS), 6); add(clouds, material('#define SHADE\n#define COTTON_SIZE ' + SHADE_SIZE + '\n' + COTTON_VS, SHADOW_FS), 4, shadowScene);
    add(instanced(wool, { iCloud: [put, 4], iShell: [shell, 1] }, shell.length), material('#define COTTON_SIZE 1.0\n' + COTTON_VS, '#define FLUFF\n' + COTTON_FS, { transparent: true, depthWrite: false }), 8);

    // the logo, lying flat over the city
    const letters = logoGeometry({ depth: 0.62, bevel: 0.04 });
    this.logo = add(letters, material(LOGO_VS, LOGO_FS), 5);
    this.logo.matrixAutoUpdate = false;
    const shade = add(letters, new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: SHADOW_FS }), 2, shadowScene);
    shade.matrix = this.logo.matrix;
    const quad = new THREE.PlaneGeometry(2, 2);
    const FALLS = 40;
    this.fall = add(instanced(quad, { iDown: [Array.from({ length: FALLS }, function (_, i) { return i / (FALLS - 1); }), 1] }, FALLS), material(FALL_VS, FALL_FS, Object.assign({ side: THREE.DoubleSide }, light)), 11);
    this.fall.matrix = this.logo.matrix;

    // lanterns, searchlights, smoke, fireworks
    const lan: number[] = [];
    for (let i = 0; i < 170; i++) { const an = rnd() * 6.283, r = 1.5 + 8 * Math.sqrt(rnd()); lan.push(Math.cos(an) * r, Math.sin(an) * r, (i + rnd()) / 170, 0.8 + rnd() * 0.5); }
    add(instanced(quad, { iLan: [lan, 4] }, lan.length / 4), material(LANTERN_VS, LANTERN_FS, light), 12);
    const tex = function (b: number): number[] { const q = plan.buildings[b]; return [q.x, q.z, (b % STATE_W + 0.5) / STATE_W, (Math.floor(b / STATE_W) + 0.5) / STATE_H]; };
    const stand = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
    const bl: number[] = [], bm: number[] = [];
    [[1, 0.2], [-1, 0.2], [1, -1], [-1, -1]].forEach(function (c, i) { bl.push(0, 0, 0, 0); bm.push(c[0], c[1], i / 4 + 0.06, 1); });
    plan.masts.slice(0, 40).forEach(function (m) { bl.push.apply(bl, tex(m[0])); bm.push(m[1], m[2], rnd(), 0); });
    add(instanced(stand, { iLot: [bl, 4], iMast: [bm, 4] }, bm.length / 4), material(BEAM_VS, BEAM_FS, Object.assign({ side: THREE.DoubleSide }, light)), 12);
    const sl: number[] = [], sp: number[] = [];
    plan.stacks.forEach(function (s) { for (let i = 0; i < 5; i++) { sl.push.apply(sl, tex(s[0])); sp.push(s[1], s[2], s[3], (i + rnd() * 0.6) / 5); } });
    plan.roofs.forEach(function (r) { if (rnd() < 0.3) for (let i = 0; i < 2; i++) { sl.push.apply(sl, tex(r.b)); sp.push(r.x, r.z, 0, rnd()); } });
    add(instanced(quad, { iLot: [sl, 4], iPuff: [sp, 4] }, sp.length / 4), material(SMOKE_VS, SMOKE_FS, { transparent: true, depthWrite: false }), 9);
    const sd: number[] = [], sh: number[] = [];
    for (let k = 0; k < SHELLS; k++) for (let i = 0; i < SPARKS; i++) {
      const y = 1 - 2 * (i + 0.5) / SPARKS, r = Math.sqrt(1 - y * y), an = i * 2.39996 + k;
      sd.push(Math.cos(an) * r, y, Math.sin(an) * r, rnd()); sh.push(k);
    }
    add(instanced(quad, { iSpark: [sd, 4], iShell: [sh, 1] }, sh.length), material(FIRE_VS, FIRE_FS, light), 13);
  }

  /** The shadow map's scene: it is made ready with the rest (warmup.ts). */
  passScenes(): THREE.Object3D[] { return [this.shadowScene]; }

  resize(w: number, h: number): void { if (w > 0 && h > 0) this.aspect = w / h; }

  enter(): void {
    this.fresh = true;
    // over one of the high quarters each time
    const spots: Array<[number, number]> = [[22, 27], [47, 22], [18, 52], [52, 47]];
    const s = spots[Math.min(spots.length - 1, Math.floor(Math.random() * spots.length))];
    this.panX = RANGE / 2 + s[0]; this.panZ = RANGE / 2 + s[1];
    this.lastJ = -1;
    this.variant = NaN;
    this.seen = [];
    this.dip = 0;
    this.ring = [99, 99];
    this.fired.fill(NaN); this.live.fill(0);
  }

  /** The next sight: the nearest one that is some way off and that it has not just seen. */
  private setOut(party: boolean): void {
    let best = 1e9, at = this.sight;
    this.plan.sights.forEach((q, i) => {
      const d = Math.hypot(wrap(q[0] - this.panX), wrap(q[1] - this.panZ));
      const far = party && q[2] ? d * 0.5 : d;
      if (d > 5 && far < best && this.seen.indexOf(i) < 0) { best = far; at = i; }
    });
    this.sight = at;
    this.seen.push(at);
    if (this.seen.length > 7) this.seen.shift();
  }

  /** An intro begins: the buildings stand in line, out from the middle of the picture, a little out of order. */
  private line(): void {
    const far = (b: Building): number => Math.hypot(wrap(b.x - this.panX), wrap(b.z - this.panZ)) + (b.order - 0.5) * 3;
    this.plan.buildings.map(function (b) { return { b, d: far(b) }; }).sort(function (p, q) { return p.d - q.d; }).forEach(function (e, i) { e.b.turn = i; });
    this.grown = 0;
  }

  /** What each chapter asks for. */
  private ask(f: Frame, p: number): Look {
    const s = f.story, v = f.variant, more = Math.min(2, Math.max(0, s.drops - 1));
    const sway = Math.sin(f.t * 0.23), sway2 = Math.sin(f.t * 0.31 + 1);
    const looks: { [c in Chapter]: Look } = {
      intro: { zoom: lerp(8.5, 11, p), elev: lerp(0.98, 0.64, ease(p)), night: lerp(0.9, 0, ease(p * 1.1)), dawn: 0.12 * (1 - ease(p * 1.4)), lit: 0.1, tall: 0, ship: 0.24, sx: 0.12 * sway, sy: 0.17, land: 0, beams: 0, drive: 0.6, pan: 0, mist: 0 },
      groove: { zoom: [10, 8.6, 11.4, 9.2][v & 3], elev: [0.6, 0.54, 0.68, 0.58][v & 3], night: 0, dawn: 0, lit: 0.12, tall: 0, ship: 0.3, sx: 0.2 * sway, sy: 0.15 + 0.05 * sway2, land: 0, beams: 0, drive: 1, pan: 1, mist: 0 },
      breakdown: { zoom: 8.8, elev: 0.52, night: 1, dawn: 0, lit: 0.12 + 0.8 * ease(Math.max(p, s.beatsIn / 64)), tall: 0, ship: 0.38, sx: 0, sy: -0.03, land: 1, beams: 0, drive: 0.7, pan: 0, mist: 0 },
      build: { zoom: lerp(9.2, 10, p), elev: lerp(0.52, 0.55, p), night: 1, dawn: 0, lit: 0.92, tall: this.climb, ship: 0.38, sx: 0, sy: -0.04, land: 1, beams: ease(0.25 + p), drive: 1 + p, pan: 0, mist: 0 },
      drop: { zoom: 13.5, elev: 0.62, night: 1, dawn: 0, lit: 0.95, tall: 0.75 + 0.15 * more, ship: 0.86, sx: 0, sy: 0.02, land: 0, beams: 0.7, drive: 1.6, pan: 0.4, mist: 0 },
      peak: { zoom: [10.5, 7.6, 12.4, 8.8][v & 3], elev: [0.62, 0.68, 0.62, 0.58][v & 3], night: 1, dawn: 0, lit: 0.55, tall: 0.75 + 0.15 * more, ship: 0.42, sx: 0.12 * sway, sy: 0.2, land: 0, beams: more > 0 ? 0.95 : 0.45, drive: 1.4, pan: 1.1, mist: 0 },
      outro: { zoom: 11.5, elev: 0.6, night: 0.96, dawn: 0.32 * ease(p), lit: 0.95, tall: 0.6, ship: 0.28, sx: 0.1 * sway, sy: 0.16 + 0.03 * sway2, land: 0, beams: 0, drive: 0.35, pan: 0.45, mist: 1 },
    };
    return looks[s.chapter];
  }

  update(f: Frame): void {
    const a: AudioFrame = f.audio, s = f.story, u = this.u, L = this.look;
    const dt = f.dt > 0 ? f.dt : 0;
    const int = clamp01(a.intensity), bps = a.bpm > 0 ? a.bpm / 60 : 2;
    const ph = clamp01(a.beatPhase), hit = Math.exp(-ph * 4);
    const first = this.fresh;
    this.fresh = false;
    const ch = s.chapter;

    // ---- The music's beats and bars: the build climbs a step on each bar, the intro pushes blocks up on each beat ----
    const bn = Math.floor(a.beatPos), bar = Math.floor(a.beatIndex / 4); // (the bars and the phrases begin anew on a drop's downbeat, the beat runs on)
    const newBeat = bn !== this.beatN, newBar = bar !== this.bar;
    this.beatN = bn; this.bar = bar;
    // how far the chapter is: a DJ's loop inside it never takes back what has grown; a cue far back begins it anew
    const anew = first || s.entered || ch !== this.was || s.beatsIn < this.at - 16;
    this.was = ch; this.at = s.beatsIn;
    const p = this.p = anew ? clamp01(s.p) : Math.max(this.p, clamp01(s.p));
    if (ch === 'build') { if (newBar || anew || (newBeat && p > 0.75)) this.climb = 0.12 + 0.95 * p; } else this.climb = 0;
    if (ch === 'intro') {
      if (first || (anew && p < 0.5)) this.line(); // (come back to near its end, the city that stands stays)
      if (newBeat || anew) this.grown = Math.max(this.grown, Math.floor(1 + 30 * p + 115 * Math.pow(p, 2.6)));
    } else if (this.grown < this.plan.buildings.length) this.grown = first ? Infinity : this.grown + dt * bps * this.plan.buildings.length * (ch === 'drop' ? 1.2 : 0.25); // the rest of it rises, on out to the edges

    // ---- What the chapter asks for, glided to ----
    const T = this.ask(f, p);
    const fast = ch === 'drop' ? 5 : 1;
    const g = function (cur: number, target: number, rate: number): number { return first ? target : approach(cur, target, rate, dt); };
    L.zoom = g(L.zoom, T.zoom, 0.8 * fast); L.elev = g(L.elev, T.elev, 0.6 * fast);
    L.night = g(L.night, T.night, 0.45 * fast); L.dawn = g(L.dawn, T.dawn, 0.3);
    L.lit = g(L.lit, T.lit, 1.2); L.tall = g(L.tall, T.tall, 9);
    L.sx = g(L.sx, T.sx, 1.2 * fast); L.sy = g(L.sy, T.sy, 1.0 * fast);
    const landWas = L.land, down = T.land > 0;
    L.land = g(L.land, T.land, T.land > 0 ? 0.5 : ch === 'drop' ? 9 : 2.5);   // (only a drop throws it up)
    L.beams = g(L.beams, T.beams, 1.2); L.drive = g(L.drive, T.drive, 1.5); L.pan = g(L.pan, T.pan, 0.8); L.mist = g(L.mist, T.mist, 0.35);
    const wantNeon = ch === 'drop' || ch === 'peak' ? 1 : ch === 'outro' ? 0.12 : 0;
    this.neon = g(this.neon, wantNeon, wantNeon > 0.5 ? 12 : 0.5);
    this.party = g(this.party, ch === 'peak' ? 1 : ch === 'drop' ? 0.85 * ease((s.beatsIn - 3) / 4) : 0, ch === 'peak' || ch === 'drop' ? 3 : 0.9);
    // the logo's size: a spring, so the drop throws it up past its size
    if (first) { this.shipX = T.ship; this.shipV = 0; } else {
      const w = ch === 'drop' ? 15 : 4.5, z = ch === 'drop' ? 0.55 : 1, steps = Math.max(1, Math.ceil(dt / 0.02)), h = dt / steps;
      for (let i = 0; i < steps; i++) { this.shipV += (w * w * (T.ship - this.shipX) - 2 * z * w * this.shipV) * h; this.shipX += this.shipV * h; }
    }
    const zoom = Math.min(L.zoom, 25 / this.aspect) * (1 - 0.03 * a.dropFlash) * (1 - 0.014 * hit * int * this.neon); // never more than the tile, whatever the screen's shape

    // the lights: a drop hits at once, any other chapter takes over within a beat
    const D = ch === 'drop', lamp = this.lamp, soon = D ? 1e3 : 6;
    lamp.face = g(lamp.face, D ? 0.45 : ch === 'peak' ? 0.22 : 0.06, soon); lamp.hit = g(lamp.hit, D ? 0.4 : ch === 'peak' ? 0.2 * int : 0, soon);
    lamp.scrim = g(lamp.scrim, D ? 0.72 : down ? 0.4 : 0.6, soon); lamp.pool = g(lamp.pool, D ? 2 : 1, soon);
    lamp.heat = g(lamp.heat, ch === 'build' ? Math.max(0.15, p) : 0, soon); this.split = g(this.split, D ? lerp(1, 0.3, ease((s.beatsIn - 1) / 2)) : lerp(0.5, 0.3, L.night), soon); // the page's colour split tears a night of small lit windows, and a day of small toys, into colours: less of it, but for the drop's first beat
    lamp.street = g(lamp.street, D ? 0.15 + 0.85 * ease((s.beatsIn - 1) / 5) : 1, soon);

    // ---- The camera: the city slides under it from sight to sight; a phrase turns it ----
    const j = journey(f);
    let ds = first || this.lastJ < 0 ? 0 : j - this.lastJ;
    if (!(ds >= 0 && ds < 8)) ds = 0;
    this.lastJ = j;
    const v = f.variant;
    // each phrase it sets out for the nearest sight it has not just seen, pushed on by the beat, and stays round it
    if (first || v !== this.variant) this.setOut(ch === 'peak');
    this.variant = v;
    const to = this.plan.sights[this.sight];
    const below = 0.17 * zoom / Math.sin(L.elev), sa = Math.sin(this.az), ca = Math.cos(this.az); // it looks past the sight, which then stands below the logo
    const ex = wrap(to[0] - sa * below + 1.3 * Math.sin(f.t * 0.19) - this.panX), ez = wrap(to[1] - ca * below + 1.3 * Math.sin(f.t * 0.23 + 2) - this.panZ), far = Math.hypot(ex, ez);
    if (far > 1e-3) {
      const go = Math.min(far, ds * L.pan * (0.12 + 0.95 * ease(far / 6))) / far;
      this.panX += ex * go; this.panZ += ez * go;
    }
    this.panX -= RANGE * Math.floor(this.panX / RANGE); this.panZ -= RANGE * Math.floor(this.panZ / RANGE);
    // the azimuth: his angle; other phrases turn a quarter; while the logo is down it swings gently round the square
    if ((!down && ch !== 'drop') || first) this.quarter = Math.floor(v / 2) * Math.PI / 2;
    const quarter = this.quarter;
    const azT = ch === 'breakdown' ? quarter + 0.3 + 0.24 * Math.sin(f.t * 0.11) : ch === 'build' ? quarter + 0.3 + 0.35 * p : quarter + BASE_AZ + (ch === 'peak' ? 0.12 * Math.sin(f.t * 0.17) : 0);
    if (first) { this.az = azT; this.azV = 0; } else { // it leans into a turn and out of it
      let da = azT - this.az; da = Math.atan2(Math.sin(da), Math.cos(da));
      const n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
      for (let i = 0; i < n; i++) { this.azV += (1.7 * da - 2.6 * this.azV) * h; this.az += this.azV * h; da -= this.azV * h; }
    }
    const az = this.az, el = L.elev;
    const sE = Math.sin(el), cE = Math.cos(el), sA = Math.sin(az), cA = Math.cos(az);
    const R = this.R.set(cA, 0, -sA), Up = this.Up.set(-sE * sA, cE, -sE * cA), F = this.F.set(-cE * sA, -sE, -cE * cA);

    // ---- The logo: an airship over the roofs, or down on the square the city clears for it ----
    if (a.onKick) this.dip += 0.16 * int;
    this.dip -= this.dip * Math.min(1, dt * 7);
    // the square: chosen as the logo starts down, straight along the streets
    if ((T.land > 0 && landWas < 0.03) || (first && T.land > 0)) {
      this.square.yaw = quarter;
      let best = 1e9;
      for (const q of this.plan.squares) {
        const far = Math.hypot(wrap(q[0] - this.panX), wrap(q[1] - this.panZ));
        if (far < best) { best = far; this.square.x = q[0]; this.square.z = q[1]; }
      }
    }
    if (down) { // the camera drifts to the square, then round it
      const k = first ? 1 : 1 - Math.exp(-dt * 0.55 * Math.min(1, s.beatsIn / 10));
      this.panX += wrap(this.square.x + 1.3 * Math.sin(f.t * 0.13) - this.panX) * k;
      this.panZ += wrap(this.square.z + 1.1 * Math.sin(f.t * 0.17 + 1) - this.panZ) * k;
      this.panX -= RANGE * Math.floor(this.panX / RANGE); this.panZ -= RANGE * Math.floor(this.panZ / RANGE);
    }
    const land = ease(L.land);
    const wide = zoom * this.aspect * this.shipX * (1 + 0.035 * hit * int * (ch === 'drop' || ch === 'peak' ? 1 : 0.4)); // its width in the world
    const half = wide / 2, scale = half / 5;
    const thick = 0.31 * scale * (1 + 0.6 * land);
    const hover = lerp((ch === 'intro' ? lerp(2.8, 6.2, ease(p)) : 6.2) + 9 * Math.min(1, L.tall * 1.6) + 0.12 * Math.sin(f.t * 0.5) - this.dip, 0.16 + thick, land);
    // its place on the screen: its own in the air, the square's when it is down; then the world point there at its height
    const tx = this.panX, tz = this.panZ;
    const at = this.tmp.set(wrap(this.square.x - tx), 0.16 + thick, wrap(this.square.z - tz));
    const px = lerp(L.sx * zoom, at.dot(R), land), py = lerp(L.sy * zoom, at.dot(Up), land);
    at.set(tx, 0, tz).addScaledVector(R, px).addScaledVector(Up, py);
    at.addScaledVector(F, (at.y - hover) / -F.y);
    const lx = at.x, lz = at.z;
    let yawD = this.square.yaw - az; yawD = Math.atan2(Math.sin(yawD), Math.cos(yawD));
    const yaw = az + yawD * land;
    const deep = 1 / Math.max(0.3, sE); // stretched along the floor, so that it reads true on the screen
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    // logo x -> along the floor, logo y -> away along the floor, logo z -> up
    this.m4.set(cy * scale, -sy * scale * deep, 0, lx, 0, 0, scale * (1 + 0.6 * land), hover, -sy * scale, -cy * scale * deep, 0, lz, 0, 0, 0, 1);
    this.logo.matrix.copy(this.m4); this.logo.matrixWorldNeedsUpdate = true;
    (this.fall as THREE.Mesh).matrixWorldNeedsUpdate = true;
    this.shadowScene.traverse(function (o) { o.matrixWorldNeedsUpdate = true; });
    u.uLogoN.value.set(cy, -sy / deep, 0, 0, 0, 1, -sy, -cy / deep, 0);
    u.uShip.value.set(lx, hover, lz, half);
    // the logo's plane from the screen: its two axes as they lie on the screen, inverted
    const ax = this.tmp2.set(cy, 0, -sy); const a11 = ax.dot(R) * half / zoom, a21 = ax.dot(Up) * half / zoom;
    ax.set(-sy * deep, 0, -cy * deep); const a12 = ax.dot(R) * half / zoom, a22 = ax.dot(Up) * half / zoom;
    const det = a11 * a22 - a12 * a21;
    u.uShipMat.value.set(a22 / det, -a12 / det, -a21 / det, a11 / det);
    ax.set(lx - tx, hover, lz - tz);
    u.uShipAt.value.set(ax.dot(R) / zoom, ax.dot(Up) / zoom, lamp.scrim, (0.06 + 0.5 * L.night) * (0.35 + 0.65 * hit * int) * lamp.pool);

    // ---- The camera's own matrices ----
    const cam = this.camera;
    cam.top = zoom / 2; cam.bottom = -zoom / 2; cam.right = zoom * this.aspect / 2; cam.left = -cam.right;
    cam.updateProjectionMatrix();
    cam.position.set(tx, 0, tz).addScaledVector(F, -50);
    cam.quaternion.setFromRotationMatrix(this.m4.makeBasis(R, Up, this.tmp2.copy(F).negate()));
    cam.updateMatrixWorld(true);
    u.uTile.value.set(tx, tz, CITY, 1 / CITY);
    u.uSee.value.copy(F); u.uRight.value.copy(R); u.uUp.value.copy(Up); u.uView.value.copy(F);
    u.uClock.value = ((a.beatPos % 64) + 64) % 64;
    u.uBars.value = (((a.beatIndex + ph) % 64) + 64) % 64;

    // ---- The rings of light: one starts under the logo on every beat, the one before it runs out ----
    if (newBeat && !first && ch !== 'breakdown') {
      this.ring[1] = this.ring[0]; this.ringPow[1] = this.ringPow[0];
      this.ring[0] = 0; this.ringPow[0] = 0.35 + 0.65 * int;
    }
    for (let i = 0; i < 2; i++) this.ring[i] = Math.min(64, this.ring[i] + dt * bps);
    // on the ground: right under a logo that hangs low, behind it as the camera sees it when it is high
    const high = clamp01((hover - 3) / 3) * (1 - land), back = (hover - 1) / -F.y * high;
    const gx = lx + F.x * back, gz = lz + F.z * back;
    const rw = [u.uWaveA.value, u.uWaveB.value];
    for (let i = 0; i < 2; i++) rw[i].set(gx, gz, this.ring[i] * 8, this.ringPow[i] * Math.exp(-this.ring[i] * 1.1));

    if (ch === 'drop' && s.beatsIn >= 1 && s.beatsIn < 9) rw[1].set(gx, gz, dropWave(s.beatsIn), 1.5);

    // ---- Its own exit and entrance: a front round the logo; the city stands inside it ----
    const fallen = f.own ? clamp01(f.exit > 0 ? f.exit : 1 - f.arrive) : 0;
    const reach = 0.5 * Math.hypot(zoom * this.aspect, zoom / sE) + 9;
    if (fallen > 0) {
      const e = (1 - fallen) * (1 + 0.5 * fallen), mb = f.moveBeats > 0 ? f.moveBeats : 1;
      const width = reach * Math.min(0.5, 0.15 + 0.3 / Math.max(mb, 0.25));
      u.uFrontC.value.set(tx, tz, e * (reach + width), width);
    } else u.uFrontC.value.set(0, 0, 0, 0);

    // ---- The plane: once round the picture in eight bars, under the letters and the next time across them; it clears off before a drop ----
    // (its rounds are the chapter's own beats: where these begin anew, at a chapter's line or a cue, it flies off over the edge and comes back on its place)
    const astray = mod64(s.beatsIn - a.beatPos - this.round + 32) - 32, lost = Math.abs(astray) > 0.5;
    if (first || (lost && this.away > 0.93)) this.round = mod64(s.beatsIn - a.beatPos);
    else if (!lost) this.round += Math.max(-dt * bps / 8, Math.min(dt * bps / 8, astray));
    const wantAway = ch === 'drop' ? 1 : ch === 'build' ? ease((p - 0.6) / 0.3) : ch === 'intro' ? 1 - ease((p - 0.55) / 0.35) : ch === 'outro' ? ease((p - 0.35) / 0.4) : 0;
    const speed = (D ? 1.5 : 0.55) * dt, way = g(this.away, lost ? 1 : wantAway, D ? 14 : lost ? 5 : 1.1) - this.away, was = this.away;
    this.away += first ? way : Math.max(-speed, Math.min(speed, way)); // (in a drop at its fastest: out of the picture in a fifth of a second)
    this.veer = first || dt <= 0 ? 0 : g(this.veer, 1.3 * (this.away - was) / dt, 6);
    this.fly(1 + 1.3 * Math.max(this.away, fallen), 8 + 9 * Math.min(1, L.tall * 1.6), sE, zoom, bps, u.uShipAt.value.y, mod64(a.beatPos + this.round)); // (over the airship and over every roof, whatever they do)

    // ---- The clouds: a bank of them drifts over the logo and on, by the chapter's beats ----
    const pass = bankFor(s), want = pass < 0 ? NaN : lerp(-OUT, OUT, pass), C = this.bank, beats = dt * bps, pace = 2 * OUT / PASS;
    if (first) { C.x = pass < 0 ? OUT + 0.1 : want; C.v = pace; }
    else if (Math.abs(C.x) >= OUT) { if (pass >= 0 && pass < 0.06) { C.x = Math.min(want, -OUT + 0.02); C.v = pace; } } // (a new one begins at the edge, never in the picture)
    else {
      // with its beats; where the music has gone elsewhere, on and out ahead of the wind, in a drop within a beat
      const off = want - C.x, vT = off > -0.15 && off < 0.15 ? pace + Math.max(-pace, Math.min(pace, off * 2)) : D ? 2.4 : 0.35;
      C.v += (vT - C.v) * (1 - Math.exp(-beats * (D ? 9 : 2)));
      C.x = Math.min(OUT + 0.1, C.x + C.v * beats);
    }
    u.uBank.value.set(C.x, L.sy + 1.3 * ease(fallen), zoom, this.aspect); // (as the city goes or comes they are drawn up on their threads, or let down)
    u.uBankH.value = 10.6 + 9 * Math.min(1, L.tall * 1.6); // (over the plane)

    // ---- The last beat before a drop that is known: the city holds its breath, only the logo is lit ----
    const breath = ch === 'build' && s.toDrop !== null && s.toDrop < 1 ? ease((1 - s.toDrop) * 6) : 0;

    // ---- The buildings ----
    this.raise(f, first, land, hover, half * deep, sE, cE, breath, newBeat || anew, anew);

    // ---- The light ----
    this.daylight(f, hit, int);
    u.uStreetCol.value.multiplyScalar((1 - 0.85 * breath) * lamp.street);
    u.uSunCol.value.multiplyScalar(1 - 0.9 * fallen); u.uSkyCol.value.multiplyScalar(1 - 0.7 * fallen);

    // ---- The rest ----
    this.drive = (this.drive + dt * bps * L.drive * 1.1) % (CITY * 4);
    u.uDrive.value = this.drive;
    u.uRun.value.set((u.uRun.value.x + dt * bps * L.drive * 1.6) % CITY, (u.uRun.value.y + dt * bps * L.drive * 0.22) % CITY, g(u.uRun.value.z, this.grown >= this.plan.buildings.length ? 1 : 0, 1.5));
    u.uLift.value = (u.uLift.value + dt * bps * (ch === 'build' ? 0.25 + 0.35 * p : ch === 'breakdown' || ch === 'outro' ? 0.06 : 0.125)) % 1;
    // lanterns go up in a breakdown, many more in the second one
    u.uLanterns.value = g(u.uLanterns.value, ch === 'breakdown' ? ease(s.beatsIn / 24) * (s.drops > 0 ? 1 : 0.45) : 0, ch === 'breakdown' ? 0.8 : 1.6);
    // people come to the square through the night, and hop as the build goes on
    if (first || this.stays <= 0) { this.crowd = 0; this.stays = 1; }
    if (down) { this.crowd = g(this.crowd, ch === 'breakdown' ? 0.15 + 0.6 * ease(Math.max(p, s.beatsIn / 96)) : 1, 0.8); this.stays = Math.min(1, this.stays + 2.2 * dt); }
    else this.stays = this.crowd > 0.01 ? Math.max(0, this.stays - 2.2 * dt) : 0;
    u.uCrowd.value.set(this.crowd, g(u.uCrowd.value.y, ch === 'build' ? 0.25 + 0.75 * p : down ? 0 : 1, 6), g(u.uCrowd.value.z, ch === 'breakdown' ? 0.4 + 0.5 * clamp01(s.vocal) : 0.5, 3), this.stays);
    u.uShade.value = approach(u.uShade.value, ch === 'intro' ? 1 - ease((p - 0.25) * 2) : 0, first ? 99 : 1.5, first ? 1 : dt);
    this.mistX = (this.mistX + dt * 0.06) % 4096;
    u.uMist.value.set(L.mist * 1.15, 1.35, this.mistX, this.mistX * 0.4);
    u.uMood.value.set(L.night, L.dawn, this.party, lamp.heat);
    u.uSquare.value.set(tx + wrap(this.square.x - tx), tz + wrap(this.square.z - tz), half, land);
    u.uSquareD.value = half * deep * 0.25;
    const held = u.uCrowdAt.value; // (glided: the logo breathes, and grows as it lands)
    held.set(u.uSquare.value.x, u.uSquare.value.y, down ? (this.crowd < 0.02 ? half : g(held.z, half, 3)) : held.z, down ? (this.crowd < 0.02 ? u.uSquareD.value : g(held.w, u.uSquareD.value, 3)) : held.w);
    u.uSquareB.value.set(Math.cos(this.square.yaw), -Math.sin(this.square.yaw), ch === 'build' ? p : 0, g(u.uSquareB.value.w, ch === 'intro' ? 1 : 0, ch === 'intro' ? 4 : 1.2));
    u.uGlow.value.set(0.85 + 0.6 * hit * int + 0.5 * a.dropFlash, 0.7 + 0.9 * hit * int + 1.2 * lamp.heat, -1.6 + 3.2 * a.barPhase, lamp.face + lamp.hit * hit);
    u.uFall.value = Math.max(0.6, Math.min(hover, 5.5));
    u.uFallAmt.value = (0.012 + 0.045 * L.night) * (0.4 + 0.6 * hit * int + (ch === 'build' ? p : 0) + (ch === 'drop' ? 5 * Math.exp(-s.beatsIn * 1.2) : 0)) * (1 - 0.7 * land);
    u.uBeams.value.set(L.beams * (1 - breath), 0);
    u.uSmoke.value.set(0.35 + 0.45 * L.mist, 0.8 * L.mist);
    this.fireworks(f, first, (1 - fallen) * (1 - fallen));
    this.stateTex.needsUpdate = true;
    this.dance(zoom);
    this.shadows();
  }

  /** The dancers the picture shows: those on the roofs in view, while there is a party. */
  private dance(zoom: number): void {
    const n = this.onRoofs.map(function () { return 0; }), R = this.R, Up = this.Up, half = zoom * this.aspect / 2;
    if (this.party > 0.001) for (const q of this.floors) {
      const r = q.r, b = this.plan.buildings[r.b], big = Math.max(r.hx, r.hz) * 1.42 + 0.3, x = wrap(b.x - this.panX) + r.x, z = wrap(b.z - this.panZ) + r.z;
      if (Math.abs(x * R.x + z * R.z) > half + big || Math.abs(x * Up.x + z * Up.z + (b.y * r.f + r.a) * Up.y) > zoom / 2 + big + 0.3) continue; // (0.3: the bounce)
      for (let k = 0; k < n.length; k++) if (q.to[k] > q.from[k]) { (this.onRoofs[k].buf.array as Float32Array).set(this.dancers[k].subarray(q.from[k], q.to[k]), n[k]); n[k] += q.to[k] - q.from[k]; }
    }
    this.onRoofs.forEach(function (o, k) {
      o.g.instanceCount = n[k] / 10;
      if (n[k]) { o.buf.clearUpdateRanges(); o.buf.addUpdateRange(0, n[k]); o.buf.needsUpdate = true; }
    });
  }

  /** The plane's place on its round (`beat`: a round is 32 beats), `out` times as wide as the round over the roofs; its nose along the way, leaning into the turn. Every other round it takes the short way, over the letters at the height `word` of the picture. */
  private fly(out: number, high: number, sE: number, zoom: number, bps: number, word: number, beat: number): void {
    const an = beat / 32 * 2 * Math.PI, rx = 0.42 * zoom * this.aspect * out, across = beat >= 32; // (the two ways part and meet over the top edge)
    const ry = (across ? lerp(Math.max(0.1, 0.35 - word / 2), 0.54, clamp01((out - 1) * 2)) : 0.54) * zoom * out; // (under the letters or over them, up the sides, out over the top edge; where it flies off, always the long way)
    const at = this.tmp.set(this.panX, 0, this.panZ).addScaledVector(this.R, Math.sin(an) * rx).addScaledVector(this.Up, (0.54 * out + 0.16) * zoom - ry * (1 - Math.cos(an)));
    at.addScaledVector(this.F, (at.y - high) / -this.F.y);
    const grows = this.veer / out / (bps * Math.PI / 16); // (as the round grows it flies outward too: per radian of its way)
    const vx = Math.cos(an) * rx + Math.sin(an) * rx * grows, vy = (Math.sin(an) * ry - Math.cos(an) * ry * grows) / sE, sA = Math.sin(this.az), cA = Math.cos(this.az); // along the ground: to the right, and toward the camera
    const hx = this.R.x * vx + sA * vy, hz = this.R.z * vx + cA * vy, l = Math.hypot(hx, hz) || 1, nx = hx / l, nz = hz / l, lean = 0.38, c = Math.cos(lean), s = Math.sin(lean);
    const k = TOYS.plane[0], ux = -nz * s, uz = nx * s; // (up leans to the right of the way, the inside of the turn)
    // its own axes: x to its left, y up, z along its nose
    this.u.uPlane.value.set((c * nz) * k, ux * k, nx * k, at.x, (uz * nx - ux * nz) * k, c * k, 0, at.y, (-c * nx) * k, uz * k, nz * k, at.z, 0, 0, 0, 1);
  }

  /** Every building's texel: where its spring takes its height, its windows, its neon, its party. */
  private raise(f: Frame, first: boolean, land: number, hover: number, deepHalf: number, sE: number, cE: number, breath: number, step: boolean, anew: boolean): void {
    const a = f.audio, s = f.story, ch = s.chapter, L = this.look, st = this.state, B = this.plan.buildings;
    const dt = f.dt > 0 ? f.dt : 0, tx = this.panX, tz = this.panZ, int = clamp01(a.intensity);
    const ph = clamp01(a.beatPhase), bn = Math.floor(a.beatPos);
    // one step of a damped spring, exact for any dt: x' = m0 x + m1 v, v' = m2 x + m3 v (about the target)
    const w = 11, z = 0.5, wd = w * Math.sqrt(1 - z * z), ex = Math.exp(-z * w * dt), c = Math.cos(wd * dt), sn = Math.sin(wd * dt);
    const m0 = ex * (c + z * w / wd * sn), m1 = ex * sn / wd, m2 = -ex * w * w / wd * sn, m3 = ex * (c - z * w / wd * sn);
    // the bounce: every other block on every other beat
    const swing = ch === 'peak' ? 0.13 : ch === 'drop' ? 0.12 : ch === 'groove' ? 0.085 : ch === 'breakdown' ? 0 : 0.045;
    this.swing = first ? swing : approach(this.swing, swing, 3, dt);
    const amp = this.swing;
    const env = Math.exp(-ph * 5) * (1 - Math.exp(-ph * 30)) * 1.5 * (0.4 + 0.6 * int) * amp;
    // the drop's wave: out from the logo a step a beat, past the edges of the picture inside two bars
    const inDrop = ch === 'drop' ? s.beatsIn : ch === 'peak' ? 99 : -1;
    const wave = inDrop < 0 ? -9 : dropWave(inDrop);
    const sq = this.square, cq = Math.cos(sq.yaw), sqn = Math.sin(sq.yaw), W = this.u.uShip.value.w;
    const hw = W + 0.7, hd = deepHalf * 0.25 + 0.7, tan = sE / cE; // the square's half sizes
    const cs = Math.max(0.2, Math.cos(sq.yaw - this.az)), ss = Math.sin(sq.yaw - this.az), vx = Math.sin(this.az), vz = Math.cos(this.az);
    // how far toward the camera the square reaches, seen `l` to the right of its middle (-99: it is not there)
    const near = function (l: number): number {
      let hi = (hd - l * ss) / cs, lo = (-hd - l * ss) / cs;
      if (Math.abs(ss) > 1e-3) { const p = (l * cs + hw) / ss, q = (l * cs - hw) / ss; hi = Math.min(hi, Math.max(p, q)); lo = Math.max(lo, Math.min(p, q)); } else if (Math.abs(l * cs) > hw) return -99;
      return hi < lo ? -99 : hi;
    };
    const fr = this.u.uFrontC.value, before = ch === 'build' ? ease((this.climb - 0.42) / 0.45) : 0; // (a step a bar, as the towers climb)
    const swallow = this.swallow = first ? before : approach(this.swallow, before, before > this.swallow ? 9 : 3, dt);
    if (ch !== 'outro') this.dark = 0; else if (step) this.dark = Math.max(anew ? 0 : this.dark, Math.floor(clamp01(this.p * 1.08 + s.beatsIn / 256) * 24));
    const dark = this.dark;
    const phrase = Math.floor(a.beatIndex / 16) % 4096, share = s.drops > 1 ? 0.42 : 0.3, kP = 1 - Math.exp(-dt * 2.5);
    const kL = 1 - Math.exp(-dt * (ch === 'outro' ? 6 : 1.5)), kN = 1 - Math.exp(-dt * 10), kNd = 1 - Math.exp(-dt * 0.8);
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      const dx = wrap(b.x - tx), dz = wrap(b.z - tz), wx = tx + dx, wz = tz + dz;
      // the intro: out from the middle, one after another
      const up = b.turn < this.grown ? 1 : 0;
      const ring = b.climb > 0.2 && L.tall > 0 ? ease((16 - Math.hypot(wrap(b.x - sq.x), wrap(b.z - sq.z))) / 9) : 0; // round the square they climb highest
      let h = b.h * up * (1 + L.tall * (b.climb * 1.2 + ring * 0.25)) + up * L.tall * ring * (1.3 + 1.3 * b.order);
      // the square the logo comes down on, and nothing in front of it that would hide it: until a build's towers climb before it
      if (land > 0.001) {
        const ox = wrap(b.x - sq.x), oz = wrap(b.z - sq.z);
        const ax = Math.abs(ox * cq - oz * sqn) - hw, ay = Math.abs(ox * sqn + oz * cq) - hd;
        let cap = 99;
        if (ax < b.r && ay < b.r) cap = 0;
        else {
          const l = ox * this.R.x + oz * this.R.z, front = ox * vx + oz * vz;
          const n = Math.max(near(l), near(l - b.r), near(l + b.r));
          if (n > -99 && front > n) { if (front - n < 9) h = lerp(h, Math.max(h, (front - n + 2 * hd + 0.6) * tan), swallow * land * up); cap = Math.max(0.12, Math.max(0.3, (front - b.r - n + 0.5) * tan) - b.top); }
        }
        if (cap < h) h = lerp(h, cap > 0 ? lerp(cap, h, swallow) : 0, land);
      }
      // the city keeps clear of an airship that hangs low
      if (land < 0.5 && h > hover - 0.7 && hover < 8) {
        const ox = wrap(wx - this.u.uShip.value.x), oz = wrap(wz - this.u.uShip.value.z);
        if (Math.abs(ox * this.R.x + oz * this.R.z) < W + b.r && Math.abs(ox * vx + oz * vz) < deepHalf * 0.25 + b.r) h = Math.max(0, hover - 0.7);
      }
      if (first) { b.y = h; b.v = 0; } else { const x = b.y - h; b.y = h + m0 * x + m1 * b.v; b.v = m2 * x + m3 * b.v; }
      if (b.y < 0) { b.y = 0; if (b.v < 0) b.v = -b.v * 0.2; }
      const d = Math.hypot(wx - this.u.uWaveA.value.x, wz - this.u.uWaveA.value.y);
      const hitBy = d < wave ? 1 : 0;
      const nT = ch === 'outro' ? 0.1 : ch === 'drop' || ch === 'peak' ? hitBy : 0;
      b.neon = first ? nT : b.neon + (nT - b.neon) * (nT > b.neon ? kN : kNd);
      b.party = first ? this.party * hitBy : b.party + Math.min(1.6 * dt, (this.party * (ch === 'drop' || ch === 'peak' ? hitBy : 1) - b.party) * (this.party * hitBy > b.party ? kN : kNd)); // (no faster: people come with it)
      const lT = ch === 'outro' ? 1 : hash(i * 7.31 + phrase * 3.7) < share ? 1 : 0.2;
      b.lead = first ? lT : b.lead + (lT - b.lead) * kP;
      let lit = L.lit * (0.22 + 0.62 * b.order);
      if (ch === 'outro' && (b.street * 7 + 5) % 24 < dark) lit = 0.035 + 0.05 * b.order;
      // dark until the drop's wave comes by, then on at once
      b.lit = ch === 'drop' ? (d >= wave ? lit * 0.06 : inDrop < 12 || first ? lit : b.lit + (lit - b.lit) * kL) : first ? lit : b.lit + (lit - b.lit) * kL;
      const q = (d - wave) / 2.4, bump = inDrop >= 1 && inDrop < 12 ? Math.exp(-q * q) * Math.exp(-(inDrop - 1) * 0.07) : 0;
      let rise = 1;
      if (fr.w > 0) { const e = clamp01((fr.z - Math.hypot(wx - fr.x, wz - fr.y)) / fr.w); rise = e * e * (3 - 2 * e); }
      const o = i * 4;
      st[o] = (b.y * (1 + ((bn + b.beat) % 2 === 0 ? env * b.bounce : 0)) + bump * 0.9 * Math.min(1, b.y)) * rise;
      st[o + 1] = b.lit * rise * (1 - 0.93 * breath);
      st[o + 2] = (b.neon * b.lead + bump * 1.5) * rise;
      st[o + 3] = b.party * (0.3 + 0.7 * b.lead) * rise;
    }
  }

  /** Day, night, the drop's neon night and the hour before dawn, in the palette's colours. */
  private daylight(f: Frame, hit: number, int: number): void {
    const u = this.u, L = this.look, n = L.night, d = L.dawn;
    const full = function (c: THREE.Color, out: THREE.Vector3): THREE.Vector3 {
      const m = Math.max(c.r, c.g, c.b, 1e-3); out.set(c.r / m, c.g / m, c.b / m);
      return out;
    };
    const A = full(f.colors.a, u.uHa.value), B = full(f.colors.b, u.uHb.value), C = full(f.colors.c, u.uHc.value);
    const pale = Math.min(1, 0.76 / Math.max(0.2126 * A.x + 0.7152 * A.y + 0.0722 * A.z, 1e-3));
    u.uPale.value = lerp(1, pale, clamp01((this.shipX - 0.42) / 0.3)); // held back only when it fills the picture
    // letters as wide as the picture stay under the light where the page's bloom begins (0.75, main.ts): over it all of
    // them bloom at once on each beat, a grey veil over the city. The drop's first beat blazes
    const s = f.story, big = clamp01((this.shipX - 0.45) / 0.25) * (s.chapter === 'drop' ? ease(s.beatsIn - 1) : 1);
    u.uCap.value = 0.74 * Math.pow(8, 1 - big);
    const tint = function (out: THREE.Vector3, r: number, g: number, b: number, h: THREE.Vector3, k: number, amt: number): THREE.Vector3 {
      return out.set(lerp(r, h.x, k), lerp(g, h.y, k), lerp(b, h.z, k)).multiplyScalar(amt);
    };
    const x = this.tmp, day = (1 - n) * (1 - d);
    tint(u.uSunCol.value, 1.0, 0.68, 0.42, A, 0.24, 2.0 * day);
    u.uSunCol.value.add(tint(x, 0.35, 0.5, 0.95, C, 0.45, 0.42 * n * (1 - 0.6 * d))).add(tint(x, 1.0, 0.56, 0.44, B, 0.25, 0.95 * d));
    tint(u.uSkyCol.value, 0.3, 0.5, 0.75, B, 0.45, 0.42 * day);
    u.uSkyCol.value.add(tint(x, 0.1, 0.16, 0.4, C, 0.5, 0.16 * n)).add(tint(x, 0.5, 0.4, 0.62, B, 0.4, 0.2 * d));
    tint(u.uStreetCol.value, 1.0, 0.6, 0.3, B, 0.45, 0.42 * n * (0.75 + 0.35 * hit * int) * (1 - 0.6 * d));
    tint(u.uMistCol.value, 0.3, 0.4, 0.75, B, 0.3, 0.07 + 0.16 * d);
    // the light comes from the left, over the viewer's shoulder, and goes round a little with the hours
    const an = this.az + Math.PI * 0.62 + 0.35 * Math.sin(f.t * 0.05), el = 0.85 - 0.45 * d;
    u.uSunDir.value.set(-Math.sin(an) * Math.cos(el), Math.sin(el), -Math.cos(an) * Math.cos(el)).normalize();
    // the lamp's shine on the flat roofs wanders slowly through the picture
    const z = L.zoom, wx = 0.5 * z * Math.sin(f.t * 0.11), wy = 0.35 * z * Math.cos(f.t * 0.083);
    u.uLampAt.value.set(this.panX, 0, this.panZ).addScaledVector(this.R, wx).addScaledVector(this.Up, wy);
    u.uLampAt.value.set(u.uLampAt.value.x + this.F.x * 16, 4 - this.F.y * 16, u.uLampAt.value.z + this.F.z * 16);
  }

  /** The shells: each slot climbs for a beat, bursts on the beat and hangs, beside the logo; after a second drop they go up in pairs. While the city comes or goes they are as bright as it stands (`stands`), so a move cuts none of them. */
  private fireworks(f: Frame, first: boolean, stands: number): void {
    const a = f.audio, s = f.story, u = this.u, big = s.chapter === 'drop', on = s.chapter === 'peak' || (big && s.beatsIn > 5), pairs = s.drops > 1;
    const every = 8, many = pairs ? SHELLS : 6;
    const zoom = Math.min(this.look.zoom, 25 / this.aspect), col = [u.uHb.value, u.uHc.value, u.uHa.value];
    const lights: Array<{ i: number; k: number }> = [];
    for (let k = 0; k < SHELLS; k++) {
      const off = pairs ? [0, 0, 4, 4, 2, 2, 6, 6, 5, 5][k] : [0, 4, 2, 6, 1, 5, 3, 7, 0, 4][k], pos = a.beatIndex + a.beatPhase + 1 - off; // it climbs for the beat before its own
      const n = Math.floor(pos / every), age = pos - n * every - 1, sky = this.sky[k];
      if (n !== this.fired[k]) {
        this.fired[k] = n; this.live[k] = on && !first && k < many && age < -0.5 ? 1 : 0;
        const twin = pairs ? k >> 1 : k, r = function (q: number): number { return hash(twin * 17.3 + n * 3.71 + q); };
        // left and right in turn, clear of the letters: beside a small logo, over and under the big one
        const side = k % 2 ? 1 : -1, h = 13;
        const x = side * (big ? 0.12 + 0.34 * r(2) : 0.29 + 0.17 * r(2)) * zoom * this.aspect, y = (big ? 0.4 + 0.06 * r(3) : 0.02 + 0.36 * r(3)) * zoom;
        const c = this.tmp.set(this.panX, 0, this.panZ).addScaledVector(this.R, x).addScaledVector(this.Up, y);
        c.addScaledVector(this.F, (c.y - h) / -this.F.y);
        sky.set(c.x, c.z, Math.floor(r(4) * 2.4), (2.6 + 1.6 * r(5)) * zoom / 10 * (pairs ? 1.15 : 1));
      }
      const sh = u.uShell.value[k], sc = u.uShellCol.value[k];
      if (!this.live[k]) { sh.w = 99; sc.w = 0; continue; }
      sh.set(this.panX + wrap(sky.x - this.panX), 13, this.panZ + wrap(sky.y - this.panZ), age);
      const q = col[sky.z];
      sc.set(q.x * stands, q.y * stands, q.z * stands, sky.w);
      if (age >= 0 && age < 3) lights.push({ i: Math.exp(-age * 1.6), k });
    }
    lights.sort(function (p, q) { return q.i - p.i; });
    for (let i = 0; i < 4; i++) {
      const l = lights[i];
      if (!l) { u.uFire.value[i].set(0, 0, 0, 0); continue; }
      const sh = u.uShell.value[l.k];
      u.uFire.value[i].set(sh.x, 9, sh.z, l.i * 1.5 * stands);
      u.uFireCol.value[i].copy(col[this.sky[l.k].z]);
    }
  }

  /** The sun's shadow map, drawn before the picture. */
  private shadows(): void {
    const cam = this.shadowCam, L = this.look, sun = this.u.uSunDir.value;
    const wide = Math.min(L.zoom * this.aspect, 25), need = 0.5 * Math.hypot(wide, wide / this.aspect / Math.sin(L.elev)) + 3;
    const size = Math.ceil(need / 3) * 3, texel = 2 * size / SHADOW;
    cam.left = cam.bottom = -size; cam.right = cam.top = size; cam.near = 1; cam.far = 100;
    cam.updateProjectionMatrix();
    cam.up.set(0, 1, 0);
    // held to whole texels, so that the shadows' edges do not crawl as the city slides
    this.m4.lookAt(sun, this.tmp.set(0, 0, 0), cam.up);
    const X = this.tmp.setFromMatrixColumn(this.m4, 0), Y = this.tmp2.setFromMatrixColumn(this.m4, 1);
    const px = X.x * this.panX + X.z * this.panZ, py = Y.x * this.panX + Y.z * this.panZ;
    const sx = Math.round(px / texel) * texel - px, sy = Math.round(py / texel) * texel - py;
    cam.position.set(this.panX, 0, this.panZ).addScaledVector(X, sx).addScaledVector(Y, sy).addScaledVector(sun, 50);
    cam.quaternion.setFromRotationMatrix(this.m4);
    cam.updateMatrixWorld(true);
    this.u.uSunMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const r = pageRenderer;
    if (!r) return;
    const was = r.getRenderTarget();
    r.setRenderTarget(this.shadowRt);
    r.clear(true, true, false);
    r.render(this.shadowScene, cam);
    r.setRenderTarget(was);
  }
}
