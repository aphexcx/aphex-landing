// Chillwave Planet: gravity lets go. A small dark moon with a silver river on it, under a giant planet.
//
// It began as a port of 'chillwave planet' by z0rg, shadertoy.com/view/ftV3zK (Creative Commons
// Attribution-NonCommercial-ShareAlike 3.0): the glossy river winding to the horizon, the neon grid, the marbled planet
// with its dark lower half and the light bars in the sky are his picture. Here that picture is a world one can fly
// through: the moon is a cratered ball, the planet has a surface, an air and a ring.
//
// Its story across one track (story.ts names the chapters):
//   intro      we sink toward the dark moon; far below, a silver river begins to shine
//   groove     the planet rises, huge, and lights the plain; we skim along the river, the ground pulsing under us
//   breakdown  moon gravity: we hang high over the plain, rising and sinking, among glowing dust and drifting stones; a rock
//              passes close by, then a man in a spacesuit, the planet in his visor, then a second rock
//              (after a drop: silver rain falls from the ring and fills the river again)
//   build      the planet comes closer; the man goes up toward it; stones and sand lift off and follow, the boulders on
//              the banks hop on the beat and tear loose; the river shakes
//   drop       gravity lets go: the whole river shoots into the sky and winds round the planet; the logo is as wide as it
//   peak       the river is a shining ring now, and we surf along it (after a second drop: two rings)
//   outro      the planet has sunk; only its ring stands over the horizon, a thin arc over the dark plain; the man is
//              back on his feet there, looking up at it, and we go by
//
// The word is a body among the others, not a sign in front of them (sinks, tucks): once in a long groove it goes down into the
// river, where the plain ends, and comes up again; in the breakdown the first rock passes right before it, and then the man; stones and boulders fly
// before it as they come; and on the ring, once in 64 beats, it sets behind the planet and rises from behind it again.
//
// How it is built. Every chapter is a pure function of the story (lookOf): a list of numbers that says where the camera,
// the planet, the ring and the logo stand and how much of everything there is. After a change of chapter what is shown goes
// from where it stood to that target, so any chapter can follow any other, at any moment, without a jump. The camera
// is always at the origin; the moon is a mesh under it that rolls by, and the sky with the planet and the ring is one
// function of a ray (heavens), which the picture, the river, the logo's metal and the man's visor all look into.
// The stones, the soil and the man are real: scans and photographs from files (live/chillwave-planet/; near.ts has their light).

import * as THREE from 'three';
import { logoGeometry, LOGO_WIDTH } from '../logo';
import { Frame, GLSL_COMMON, Moves, Scene, U } from '../scene';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { GREAT_SCANS, inside, man, MAN_FS, MAN_VS, NEAR_ROCK_FS, NEAR_VS, ROCK_FS, rockA, rockB, SCANS, Spot, STANDS_VS, SURFACE, VISOR_FS } from './chillwave-planet/near';
import { ChillwaveHint } from './chillwave-planet/hint';
import { Packed, Stock } from '../stock';
import { pageRenderer } from './kit';

// ---- The world's sizes (world units; the camera skims the river at about 2.5) ----
export const MOON_R = 1800;          // the moon's radius: small enough to see it curve
export const PLANET_R = 400;         // the planet's radius
export const TILE = 192;             // the baked ground repeats after this many units...
export const TILE_BIG = 9;           // ...and is laid over itself this many times larger, for the hills and the great craters
export const ROLL_WRAP = TILE * TILE_BIG; // the way rolled over the moon wraps here: every reader repeats in it
export const RIVER_TURNS = [6, 13, 23, 31, 53]; // the river's bends and widths: whole turns in ROLL_WRAP
export const GRID = 6;               // units between two lines of light on the ground
export const JET = 24;               // units between two pairs of fountains; pair n fires on beat n of the bar
export const JET_SETS = 8;           // sets of drops: pair n has set n mod this, a divisor of the pairs in the whole way (72)
export const STONE_FIELD = 216;      // the stones repeat along the way after this many units
export const GREAT_FIELD = 432;      // and the boulders after this many
export const SOIL = [62, 13];        // the photographed soil repeats this many times in a TILE: at its own size, and as broad lumps
export const BOX_Y = 46, BOX_Z = 96;   // the box of dust round the camera, up and along: its ways wrap at 100 of them
export const RING_RUN = STONE_FIELD * 256, RING_TURNS = 16; // the way run along the ring wraps here, after this many turns of it
const BAKE = 2048;                   // texels of the baked ground, a side
const NIGHT_SINK = 700;              // how far the planet sinks as night falls (its own exit)

const clamp01 = function (x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; };
function smooth(a: number, b: number, x: number): number { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }
const g = function (x: number): string { return x.toFixed(6); };
/** The noise frequency nearest to `f` a unit that repeats over the whole way round the moon (the noise repeats after 64). */
export function per(f: number): number { return Math.max(1, Math.round(f * ROLL_WRAP / 64)) * 64 / ROLL_WRAP; }
const w = function (f: number): string { return per(f).toFixed(9); };

// ---- The story as numbers ----

/** Everything a chapter sets. Lengths in world units, angles in radians, amounts 0..1 unless said. */
const KEYS = [
  'lh',                      // the log of the height over the moon
  'yaw', 'pitch', 'roll', 'fov',
  'px', 'py', 'pz',          // the planet's middle, from the camera
  'nx', 'ny', 'nz',          // the planet's pole: its belts and its ring lie across it
  'sx', 'sy', 'sz',          // toward the sun
  'ring', 'ringIn', 'ringOut', 'sweep', // the ring: how solid, its edges in planet radii, how much of its round is there
  'ring2', 'sweep2',         // the second ring (after a second drop)
  'haze', 'stars', 'nebula', 'bars', // the dusk on the horizon, the stars, the clouds between them, the light bars
  'planet', 'heat',          // the planet's light, the glow in its veins
  'river', 'shine', 'grid', 'pulse', // how full the river is, how far its shine has come, the grid, how hard the beat hits the ground
  'dust', 'sand', 'rain',    // glowing dust in the air, sand streaming up, silver rain
  'jets',                    // the fountains along the river
  'lift', 'quake',           // how far gravity has gone (stones), how hard the river shakes
  'speed', 'surf',           // units a beat; 0 over the moon, 1 on the ring
  'way',                     // which way round the ring we surf: 1 with the planet on our left, -1 on our right
  'hang',                    // stones that hang in the air round us
  'ax', 'ay', 'as',          // the first rock that passes close by: where on the screen (half widths, half heights), its radius (half heights)
  'bx', 'by', 'bs',          // the second
  'mx', 'my', 'ms', 'mt',    // the man: the same, and how far he has turned
  'lx', 'ly', 'lw', 'lit', 'float', // the logo: where on the screen (half heights), how wide (share of the screen), its light, how freely it drifts
  'sink',                    // how far the logo has gone down into the river (1: under it)
  'tuck',                    // how far it is on its way behind the planet (1: behind it)
  'bob',                     // how far we rise and sink (share of the height)
  'wake',                    // how dark its own entrance begins: the page holds that beginning for as long as the hand-over takes
] as const;
type Key = typeof KEYS[number];
export type Look = Record<Key, number>;

/** A pole that puts the camera `height` over the ring's plane, as near to `n` as that allows. */
function poleFor(p: number[], n: number[], height: number): number[] {
  const d = Math.hypot(p[0], p[1], p[2]), q = [p[0] / d, p[1] / d, p[2] / d];
  const k = n[0] * q[0] + n[1] * q[1] + n[2] * q[2];
  const u = [n[0] - k * q[0], n[1] - k * q[1], n[2] - k * q[2]], l = Math.hypot(u[0], u[1], u[2]);
  const b = -height / d, a = Math.sqrt(1 - b * b) / l;
  return [u[0] * a + q[0] * b, u[1] * a + q[1] * b, u[2] * a + q[2] * b];
}

const REST: Look = {
  lh: Math.log(2.6), yaw: 0, pitch: 0.09, roll: 0, fov: 56,
  px: 0, py: 225, pz: -1120, nx: 0.24, ny: 0.86, nz: 0.45, sx: -0.3, sy: 0.88, sz: 0.36,
  ring: 0, ringIn: 1.38, ringOut: 2.15, sweep: 0, ring2: 0, sweep2: 0,
  haze: 0.75, stars: 0.5, nebula: 0.45, bars: 1, planet: 1, heat: 0.25,
  river: 1, shine: 1, grid: 1, pulse: 1, dust: 0.25, sand: 0, rain: 0, jets: 1, lift: 0, quake: 0, speed: 5, surf: 0, way: 1, hang: 0,
  ax: -1.62, ay: -0.1, as: 0, bx: -1.62, by: 0.3, bs: 0, mx: 1.5, my: 0.62, ms: 0.42, mt: -2.05,
  lx: 0, ly: -0.02, lw: 0.3, lit: 0.55, float: 0.25, sink: 0, tuck: 0, bob: 0.06, wake: 0.6,
};
const CHAPTER: Record<Chapter, Partial<Look>> = {
  intro: { wake: 0, jets: 0, py: -640, haze: 0.3, stars: 1, nebula: 1, bars: 0, planet: 0.25, heat: 0, grid: 0.1, pulse: 0.5, dust: 0.12, speed: 3, lit: 0.45, lw: 0.2, float: 0.5, bob: 0 },
  groove: {},
  breakdown: { jets: 0, hang: 1, lh: Math.log(150), pitch: -0.125, fov: 58, px: -60, py: 95, pz: -1000, haze: 0.6, stars: 0.7, nebula: 0.9, bars: 0, heat: 0.35, grid: 0.22, pulse: 0.12, dust: 1,
    lift: 0.13, speed: 1.6, lx: 0, ly: -0.12, lw: 0.24, lit: 0.55, float: 1, bob: 0.2 },
  build: { hang: 1, stars: 0.7, nebula: 0.6, dust: 0.6, sand: 1, pulse: 0.8, bob: 0.03, lw: 0.24, lit: 0.6 },
  drop: { wake: 0, jets: 0, hang: 1, lh: Math.log(5), pitch: 0.2, fov: 60, haze: 0.42, stars: 0.8, nebula: 0.8, bars: 0, planet: 1.1, heat: 0.8, grid: 1, pulse: 1.2, dust: 0.5, lift: 1, speed: 3, ring: 1,
    lw: 0.76, lit: 1, float: 0.12, bob: 0.02 },
  peak: { jets: 0, lh: Math.log(1100), pitch: 0, fov: 62, px: -470, py: -50, pz: -310, sx: 0.55, sy: 0.62, sz: -0.2, ring: 1, ringIn: 1.2, ringOut: 2.35, haze: 0, stars: 0.9, nebula: 1, bars: 0,
    planet: 1.1, heat: 0.55, river: 0, grid: 0, dust: 0.3, speed: 14, surf: 1, lx: 0.42, ly: 0.3, lw: 0.27, lit: 0.85, float: 0.4, bob: 0 },
  outro: { jets: 0, lh: Math.log(4.5), pitch: 0.13, fov: 58, py: -470, nx: 0.1, ny: 0.2, nz: 0.97, sx: -0.2, sy: 0.6, sz: 0.75, ring: 1, ringIn: 2.13, ringOut: 2.26, haze: 0.2, stars: 0.9, nebula: 0.55,
    bars: 0, planet: 0.3, heat: 0, river: 0, grid: 0.3, pulse: 0.55, dust: 0.3, speed: 2.4, ly: 0.0, lw: 0.22, lit: 0.45, float: 0.5, bob: 0.08 },
};
// The camera of a groove and of a peak changes with every phrase (Frame.variant)
const GROOVES: Partial<Look>[] = [
  {},
  { lh: Math.log(1.5), pitch: 0.13, roll: 0.05, fov: 62, px: 90, py: 250, lx: -0.04, lw: 0.33 },   // skimming the water
  { lh: Math.log(8), pitch: 0.02, roll: -0.04, px: -120, py: 205, ly: 0.05, lw: 0.28 },           // over the banks: the river from above
  { lh: Math.log(3.6), pitch: 0.11, yaw: 0.1, roll: -0.06, fov: 51, px: 60, py: 235, pz: -1080, lw: 0.36 }, // a longer lens
];
interface Surf { p: number[]; n: number[]; height: number; look: Partial<Look> }
const SURFS: Surf[] = [
  { p: [-470, -50, -310], n: [0.2, 0.96, 0.16], height: 11, look: {} },                                                    // low along the ring, the planet beside us
  { p: [-330, -40, -760], n: [-0.18, 0.93, 0.34], height: 90, look: { pitch: 0.02, fov: 58, lx: 0.62, ly: 0.42, lw: 0.28 } }, // higher: the ring sweeps out round the planet
  { p: [440, 30, -290], n: [0.24, 0.95, 0.1], height: 6, look: { way: -1, fov: 66, roll: -0.05, sx: -0.6, sy: 0.6, sz: -0.12, lx: -0.6, ly: 0.36 } }, // the other way round, down in the spray
  { p: [-30, -190, -1010], n: [0.10, 0.96, 0.10], height: 70, look: { pitch: 0.03, fov: 62, ringOut: 2.85, sx: 0.86, sy: 0.42, sz: 0.12, heat: 0.7, lx: 0, ly: 0.72, lw: 0.28 } }, // the whole planet before us, half in the light, its ring all round it
  { p: [-620, -150, -560], n: [0.12, 0.9, 0.42], height: 210, look: { pitch: -0.03, fov: 54, lx: 0.8, ly: 0.5, lw: 0.25 } }, // far out: the ring's whole sweep
];

/** Turns the sun by `t` radians round the zenith: from the right (x) toward us (z). */
function sunBy(L: Look, t: number): void {
  const c = Math.cos(t), k = Math.sin(t), x = L.sx, z = L.sz;
  L.sx = x * c - z * k; L.sz = x * k + z * c;
}

/** Is there room for the first `n` of the 64 beats that are running? The decks know how long a chapter is; by ear nobody does. */
function room(s: Readonly<Story>, n: number): boolean { return s.beatsLeft === null || Math.max(0, s.beatsIn) % 64 + s.beatsLeft >= n; }
/** A groove that is longer than 64 beats: in each 64 after the first the word goes down into the river, and is up again on a phrase's first beat. How far down it is. */
export function sinks(s: Readonly<Story>): number {
  const b = Math.max(0, s.beatsIn), at = b % 64;
  return b >= 64 && room(s, 32) ? smooth(6, 17, at) * (1 - smooth(22, 32, at)) : 0;
}
/** On the ring it sets behind the planet in every 64 beats, and has risen again on the first beat of the next. How far behind it is. */
export function tucks(s: Readonly<Story>): number {
  const at = Math.max(0, s.beatsIn) % 64;
  return room(s, 64) ? smooth(39, 49, at) * (1 - smooth(54, 64, at)) : 0;
}

/** How far a ring has wound round the planet, `b` beats into the drop that made it. */
export function sweepAt(b: number): number { return smooth(2.7, 13.8, b); }

/**
 * Where everything stands in a chapter: a pure function of the story and the phrase. A chapter's own rise and fall (the
 * sinking of the intro, the pull of the build, the drop's picture unfolding) follows its progress or its beats.
 */
export function lookOf(s: Readonly<Story>, variant: number): Look {
  const L: Look = Object.assign({}, REST, CHAPTER[s.chapter]);
  const p = clamp01(s.p), b = Math.max(0, s.beatsIn), view = function (n: number): number { return ((Math.floor(variant) % n) + n) % n; };
  // What the drops have left: the ring stays for the rest of the track. A second one makes a second ring.
  const had = s.drops > 0, twice = s.drops > 1;
  if (had) L.ring = Math.max(L.ring, 0.9);
  if (L.ring > 0) L.sweep = 1; // a ring that is not there yet has not begun to wind either
  if (s.chapter === 'intro') {
    const k = 1 - (1 - p) * (1 - p);
    L.lh = mix(Math.log(560), Math.log(17), k);
    L.pitch = mix(-0.86, -0.13, k);
    L.fov = mix(50, 56, k);
    L.py = mix(-1900, -640, k); // the planet stays behind the moon's edge
    L.shine = smooth(-0.1, 0.7, p);
    L.haze = 0.16 + 0.3 * p * p;
    L.grid = 0.02 + 0.3 * smooth(0.45, 1, p);
    L.ly = mix(0.52, 0.12, k);
  } else if (s.chapter === 'groove') {
    // A groove can last for minutes: the planet goes on rising and nearing all through it, and its light comes round
    Object.assign(L, GROOVES[view(GROOVES.length)]);
    const k = smooth(0, 1, p);
    L.py -= 120 * (1 - k); L.pz -= 330 * (1 - k);
    sunBy(L, 0.9 * (k - 0.5));
    L.heat = mix(0.1, 0.5, k); L.jets = mix(0.6, 1.25, k); L.bars = mix(0.5, 1.1, k); L.nebula = mix(0.3, 0.75, k); L.speed *= mix(0.85, 1.25, k); L.sink = sinks(s);
  } else if (s.chapter === 'breakdown') {
    // Two minutes of it must not be one picture: we climb all the way, from low over the plain until the moon is a curved
    // edge far below and the whole planet hangs before us, and its day passes over it
    const k = smooth(0, 1, p) * 0.6 + p * 0.4;
    L.lh = mix(Math.log(44), Math.log(310), k);
    L.pitch = mix(-0.09, -0.12, k);
    L.px = mix(-170, 60, k); L.py = mix(215, 5, k); L.pz = mix(-1130, -960, k);
    L.sx = mix(-0.75, 0.85, k); L.sy = mix(0.5, 0.45, k); L.sz = mix(0.05, 0.35, k);
    L.heat = mix(0.15, 0.7, k); L.nebula = mix(0.6, 1.3, k); L.stars = mix(0.45, 0.95, k); L.haze = mix(0.75, 0.45, k); L.dust = mix(0.7, 1.05, k);
    L.ly = mix(-0.02, -0.36, k);
    const a = rockA(p), c = rockB(p), m = man(p, false);
    L.ax = a.x; L.ay = a.y; L.as = a.size; L.bx = c.x; L.by = c.y; L.bs = c.size; L.mx = m.x; L.my = m.y; L.ms = m.size; L.mt = m.turn;
    if (had) { L.rain = 1; L.lw = 0.26; L.lh += 0.35; L.pitch -= 0.05; L.py -= 40; }
  } else if (s.chapter === 'build') {
    // It comes nearer with the build's progress, and the last of it fastest
    const k = p * p * (0.45 + 0.55 * p);
    L.lh = mix(Math.log(13), Math.log(3.2), smooth(0, 0.85, p));
    L.pitch = mix(-0.02, 0.27, smooth(0, 1, p));
    L.fov = mix(57, 66, k);
    L.pz = mix(-1000, -395, k); // at its end the planet is the sky
    L.py = mix(225, 300, k);
    L.haze = mix(0.7, 1, p);
    L.planet = mix(1, 1.35, p);
    L.pulse = mix(0.6, 1.2, p);
    L.bars = 1 - p;
    L.heat = mix(0.35, 1.1, k);
    L.lift = mix(0.13, 1, p);
    L.quake = mix(0.1, 1, p);
    L.jets = smooth(0.1, 0.9, p) * 1.5;
    L.speed = mix(1.5, 7, p);
    L.grid = mix(0.3, 1.1, p);
    L.ly = mix(0.04, 0.02, p);
    const m = man(p, true);
    L.mx = m.x; L.my = m.y; L.ms = m.size; L.mt = m.turn;
    // The last beat before a drop that is known to come: everything holds its breath
    if (s.toDrop !== null && s.toDrop >= 0) { const hush = smooth(1.1, 0.25, s.toDrop); L.planet *= 1 - 0.6 * hush; L.grid *= 1 - 0.85 * hush; L.haze *= 1 - 0.6 * hush; L.sand *= 1 - 0.7 * hush; }
  } else if (s.chapter === 'drop') {
    // The hit: the planet as wide as the logo. Then its picture unfolds: it moves back, we float up, the ring winds round it
    const back = smooth(1, 12, b), up = smooth(0.5, 16, b);
    L.pz = mix(-690, -1010, back);
    L.py = mix(255, 265, back);
    L.pitch = mix(0.29, 0.2, back);
    L.lh = mix(Math.log(3.4), Math.log(24), up);
    L.river = 1 - smooth(0.4, 4.5, b);
    L.pulse = 1.2;
    L.ly = 0.12;
    L.mx = 1.2; L.my = 2.6; L.ms = 0.5; L.mt = -5; // the hit throws the man up past us
    if (twice) { L.ring = 1; L.ring2 = 1; L.sweep2 = sweepAt(b); } else L.sweep = sweepAt(b);
  } else if (s.chapter === 'peak') {
    const c = SURFS[view(SURFS.length)], n = poleFor(c.p, c.n, c.height);
    Object.assign(L, c.look, { px: c.p[0], py: c.p[1], pz: c.p[2], nx: n[0], ny: n[1], nz: n[2] });
    // The peak is the longest of all: the sun comes round from behind the planet into our faces' side, the ring spreads,
    // everything runs faster
    const k = smooth(0, 1, p);
    sunBy(L, L.way * (1.15 * k - 0.5));
    L.heat = mix(0.35, 0.85, k); L.nebula = mix(0.7, 1.35, k); L.speed = mix(11.5, 18, k); L.ringOut += 0.35 * k; L.dust = mix(0.2, 0.6, k); L.planet *= mix(0.9, 1.15, k); L.tuck = tucks(s);
    if (twice) { L.ring2 = L.sweep2 = 1; L.nebula *= 1.2; }
  } else {
    // The arc sinks a little as the track winds down, and stays
    L.py = -470 - 60 * p;
    L.ringOut = 2.26 - 0.03 * p;
    if (twice) { L.ring2 = 0.8; L.sweep2 = 1; }
  }
  return L;
}
/** Beats over which a change into the chapter is drawn out; a new phrase's camera in the same chapter takes TURN. */
export const GLIDE: Record<Chapter, number> = { intro: 8, groove: 18, breakdown: 14, build: 8, drop: 0.9, peak: 11, outro: 18 };
export const TURN = 7;
/** Beats for a chapter that a deck jumps into past its beginning: there within the bar. */
export const CUE = 4;
/** A jump back of at most this many beats inside a chapter is a DJ's loop. */
export const LOOP = 16;
/** Seconds undrawn after which the page's coming back to this show is a new visit. */
export const AWAY = 1.5;
/** Beats over which a jump to another place of the same chapter is drawn out. */
export const SEEK = 3;
/** The share that is left of what was shown, `x` 0..1 of the way through the glide. */
function left(x: number): number { const t = 1 - clamp01(x); return t * t * t * (1 + 3 * (1 - t) + 6 * (1 - t) * (1 - t)); }

/**
 * How far night has fallen: its own exit, or its own entrance played backwards from `wake`. 0 while no own move of its plays (also on
 * a frame without the change fields, or a broken one). A pure function of the frame, so a change that runs back runs the
 * picture back with it.
 */
export function nightOf(f: Frame, wake = 1): number {
  const n = !f.own ? 0 : f.exit > 0 ? f.exit : (1 - f.arrive) * wake;
  return n > 0 ? Math.min(1, n) : 0;
}

// ---- GLSL: noise, the ground, the sky ----

// 1 up to lo, 0 from hi on (smoothstep with its edges the wrong way round is undefined)
const FALL = /* glsl */ `
float fall(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }
`;
const NOISE = FALL + /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
float sat(float x) { return clamp(x, 0.0, 1.0); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return textureLod(uNoise, (i + f + 0.5) / 64.0, 0.0).r; }
float fbm(vec3 p, int o) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < o; i++) { v += a * n3(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; }
  return v;
}
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
`;

// The ground, baked once: height, its two slopes and its shade, over a tile that repeats
const BAKE_FS = /* glsl */ `
varying vec2 vUv;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(h21(a), h21(vec2(b.x, a.y)), f.x), mix(h21(vec2(a.x, b.y)), h21(b), f.x), f.y);
}
// Craters on a grid of n cells a side: a bowl with a flat floor, a rim, and what it threw out around it
vec2 craters(vec2 uv, float n, float share, float seed) {
  vec2 p = uv * n, i = floor(p), f = p - i;
  vec2 sum = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y)), id = mod(i + c, n) + seed;
    float a = h21(id + 3.7);
    if (a > share) continue;
    float b = h21(id + 11.3), r = mix(0.16, 0.5, b * b);
    vec2 v = f - c - 0.5 - (vec2(h21(id + 21.1), h21(id + 37.9)) - 0.5) * 0.7;
    float d = length(v) / r, an = atan(v.y, v.x + 1e-5);
    d *= 1.0 + 0.05 * sin(an * 5.0 + a * 40.0) + 0.03 * sin(an * 11.0 + b * 90.0);
    float bowl = d < 1.0 ? max(d * d - 1.0, -0.62) : 0.0;
    float rim = 0.34 * exp(-(d - 1.0) * (d - 1.0) * (d < 1.0 ? 26.0 : 9.0));
    float worn = 0.35 + 0.65 * h21(id + 51.7);
    sum.x += (bowl + rim) * r * worn;
    float rays = pow(max(0.0, 0.5 + 0.5 * sin(an * 9.0 + b * 60.0)), 3.0) * exp(-max(d - 1.0, 0.0) * 1.3) * step(0.85, d);
    sum.y += (rays * 0.6 + 0.5 * exp(-abs(d - 1.0) * 6.0) - 0.35 * step(d, 0.8)) * smoothstep(0.7, 1.0, worn);
  }
  return sum;
}
vec2 ground(vec2 uv) {
  float h = 0.0, a = 1.0;
  for (int o = 0; o < 6; o++) { float n = 8.0 * exp2(float(o)); h += (vn(uv * n + float(o) * 7.0, n) - 0.5) * a; a *= 0.46; }
  vec2 s = vec2(h * 1.5, 0.0);
  float n = 5.0;
  for (int k = 0; k < 4; k++) {
    vec2 c = craters(uv + 0.137 * float(k), n, k == 0 ? 0.5 : 0.6, 5.0 * float(k));
    s += vec2(c.x * 0.34 * ${g(TILE)} / n, c.y * (k == 0 ? 0.5 : 0.35));
    n = floor(n * 2.7);
  }
  return s;
}
void main() {
  float e = 1.0 / ${g(BAKE)};
  vec2 c = ground(vUv);
  float x = ground(fract(vUv + vec2(e, 0.0))).x - ground(fract(vUv - vec2(e, 0.0))).x;
  float y = ground(fract(vUv + vec2(0.0, e))).x - ground(fract(vUv - vec2(0.0, e))).x;
  gl_FragColor = vec4(c.x, vec2(x, y) / (2.0 * e * ${g(TILE)}), c.y);
}`;

// Places on the moon are p = (across, along the way), the way rolled by wrapped at ROLL_WRAP
const LAND = /* glsl */ `
uniform sampler2D uGround;
const float RK = ${g(2 * Math.PI / ROLL_WRAP)};
float riverX(float z) { return 10.0 * sin(z * RK * ${g(RIVER_TURNS[0])}) + 6.0 * sin(z * RK * ${g(RIVER_TURNS[1])} + 1.3) + 2.2 * sin(z * RK * ${g(RIVER_TURNS[2])} + 4.0); }
float riverW(float z) { return 3.3 + 0.8 * sin(z * RK * ${g(RIVER_TURNS[3])}) + 0.5 * sin(z * RK * ${g(RIVER_TURNS[4])} + 2.0); }
// How far from the water's edge (negative in the water)
float shore(vec2 p) {
  float d = riverX(p.y + 0.5) - riverX(p.y - 0.5);
  return abs(p.x - riverX(p.y)) / sqrt(1.0 + d * d) - riverW(p.y);
}
// Height, slopes, shade: the small tile, and the same nine times larger away from the river
vec4 land(vec2 p, vec4 near, vec4 far, float s) {
  float a = smoothstep(0.0, 11.0, s), b = smoothstep(8.0, 130.0, s);
  vec4 r;
  r.x = near.x * a * 0.8 + (far.x * ${g(TILE_BIG * 0.9)} + 6.0) * b + 0.45 * smoothstep(0.0, 1.6, s);
  r.yz = near.yz * a * 0.8 + far.yz * 0.9 * b;
  r.w = near.w * a + far.w * b;
  return r;
}
vec4 landLod(vec2 p, float unit) {
  float l = log2(max(unit, 1e-3) * ${g(BAKE / TILE)});
  return land(p, textureLod(uGround, p / ${g(TILE)}, max(l, 0.0)), textureLod(uGround, p / ${g(ROLL_WRAP)} + vec2(0.31, 0.0), max(l - ${g(Math.log2(TILE_BIG))}, 0.0)), shore(p));
}
`;

const SKY = /* glsl */ `
uniform vec4 uPlanet;            // its middle from the camera, its radius
uniform vec3 uPole, uE1, uE2;    // its pole, and two axes across it (the ring begins at uE1 and winds toward uE2)
uniform vec3 uPoleB, uE1B, uE2B; // the second ring's
uniform vec4 uRing, uRingB;      // inner and outer edge (planet radii), how solid, how far it has wound round
uniform vec3 uSun;
uniform vec4 uAir;               // the dusk's light, the stars', the clouds', the light bars'
uniform vec4 uBall;              // the planet's light, the glow in its veins, its spin, the ring's turn
uniform vec4 uBang;              // toward where the river leaves the ground, the flash of the hit
uniform vec4 uHit;               // the beat on the ring, the beat on the sky, how far below eye level the horizon is, night
uniform vec4 uMoonlet;           // the little moon that goes round it: its middle from the planet's, its radius
uniform vec2 uStarAt;            // a shooting star: its flight (0..1, over 1: none), its seed
uniform float uPx;               // the angle of a pixel
uniform float uSkyTime;

vec3 silver() { return mix(uColA, vec3(1.0), 0.62); }
vec3 deep() { return uColC * clamp(0.13 / (0.05 + dot(uColC, vec3(0.2126, 0.7152, 0.0722))), 0.36, 1.35); } // C, as light in every palette
// The planet's skin at n (its own axes, y its pole): belts and storms, marbled. x: tone, y: the veins
vec2 skin(vec3 n, int q) {
  vec3 p = vec3(n.x, n.y * 2.3, n.z) * 1.9 + 11.0;
  int o = q > 1 ? 5 : 3;
  float w1 = fbm(p * 1.2, o), w2 = fbm(p * 1.2 + 31.0, o);
  vec3 r = p + 2.1 * vec3(w1 - 0.5, 0.42 * (w2 - 0.5), w2 - 0.5);
  float v = fbm(r * 1.7, q > 1 ? 7 : 4);
  float belts = 0.5 + 0.5 * sin(n.y * 17.0 + 5.0 * (w1 - 0.5) + 1.5 * (v - 0.5));
  float k = fbm(r * 1.15 + 50.0, q > 1 ? 5 : 3), line = max(1.0 - abs(k * 2.0 - 0.97) * 5.0, 0.0) * smoothstep(0.36, 0.60, w2);
  float fine = q > 1 ? fbm(r * 9.0, 5) - 0.48 : 0.0;
  return vec2(sat(0.02 + 0.80 * smoothstep(0.24, 0.74, v + 0.16 * fine) + 0.26 * (belts - 0.5) + 0.55 * fine), line);
}
float bandsAt(float r, float seed, float px) {
  float d = 0.0, w = 0.0, f = 7.0, a = 1.0;
  for (int i = 0; i < 5; i++) { float k = a * (1.0 - smoothstep(0.25, 0.9, px * f)); d += k * n3(vec3(r * f, seed, 3.0 + float(i) * 5.0)); w += a; f *= 2.9; a *= 0.72; }
  return d / w;
}
// How much ring lies between a point of the planet's skin and the sun
float ringShade(vec3 n) {
  float up = dot(n, uPole), s = dot(uSun, uPole);
  if (up * s > 0.0 || abs(s) < 1e-3) return 0.0;
  float r = length(n + uSun * (-up / s));
  return smoothstep(uRing.x, uRing.x + 0.04, r) * fall(uRing.y - 0.04, uRing.y, r) * uRing.z * smoothstep(1.0, 1.2, uRing.w) * (0.35 + 0.65 * n3(vec3(r * 22.0, 1.0, 3.0)));
}
vec3 ballAt(vec3 n, vec3 rd, int q) {
  vec3 m = vec3(dot(n, uE1), dot(n, uPole), dot(n, uE2));
  float c = cos(uBall.z), s = sin(uBall.z);
  m.xz = mat2(c, -s, s, c) * m.xz;
  vec2 k = skin(m, q);
  float sun = dot(n, uSun), day = smoothstep(-0.10, 0.62, sun);
  day *= 1.0 - 0.75 * ringShade(n);
  vec3 toM = uMoonlet.xyz - n * uPlanet.w;            // the little moon's shadow
  float ahead = dot(toM, uSun);
  if (ahead > 0.0) day *= 1.0 - 0.9 * fall(uMoonlet.w * 0.7, uMoonlet.w * 1.25, length(toM - uSun * ahead));
  vec3 col = mix(uColC * 0.16, uColC * 0.8 + uColB * 0.10, smoothstep(0.05, 0.45, k.x));
  col = mix(col, uColB * 0.95, smoothstep(0.38, 0.8, k.x));
  col = mix(col, mix(uColA, uColB, 0.25), smoothstep(0.74, 1.08, k.x) * 0.8);
  col *= 1.0 - 0.72 * k.y * k.y;                      // the dark cracks between the belts
  float face = max(dot(-rd, n), 0.0), rim = pow(1.0 - sat(face), 3.2);
  col *= day * uBall.x * (0.28 + 0.50 * sqrt(face));
  col += (uColC * 0.028 + uColB * 0.006) * (1.0 - day);                                    // the night side is not nothing
  col += mix(uColB, uColA, 0.45) * (pow(sat(k.y), 6.0) + 0.10 * k.y) * uBall.y * (0.35 + 0.9 * uHit.y) * (1.0 - 0.55 * day); // the glow in the veins
  col += mix(uColB, uColA, 0.35) * rim * (0.05 + 0.9 * day) * uBall.x;                     // its air
  return col;
}
// The planet as moving water mirrors it: its broad colours, its day and its edge, no veins
vec3 softBall(vec3 n, vec3 rd) {
  float day = smoothstep(-0.10, 0.62, dot(n, uSun)), broad = n3(vec3(dot(n, uE1), dot(n, uPole) * 2.4, dot(n, uE2)) * 1.7 + 4.0);
  vec3 col = mix(uColC * 0.35, mix(uColB, uColA, 0.18), smoothstep(0.25, 0.75, broad)) * 0.62 * day;
  return (col + mix(uColB, uColA, 0.35) * pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), 3.0) * 0.8 * day) * uBall.x + deep() * 0.03;
}
// What a mirror up here sees of the sky: the planet, its light in the air, little else
vec3 mirrorSky(vec3 ro, vec3 rd) {
  vec3 oc = ro - uPlanet.xyz;
  float b = dot(oc, rd), d = sqrt(max(dot(oc, oc) - b * b, 0.0));
  vec3 col = mix(deep(), uColB, 0.3) * (0.015 + 0.16 * uAir.z * pow(sat(n3(rd * 3.1 + 5.0)), 2.0) * (0.4 + 0.6 * sat(0.5 + 0.5 * dot(rd, uSun))));
  if (b < 0.0) {
    float k = fall(uPlanet.w * 0.99, uPlanet.w * 1.01, d);
    if (k > 0.0) { float t = -b - sqrt(max(uPlanet.w * uPlanet.w - d * d, 0.0)); col = mix(col, softBall(normalize(oc + rd * t), rd), k); }
    col += mix(uColB, uColA, 0.4) * 0.35 * exp(-max(d - uPlanet.w, 0.0) / (uPlanet.w * 0.09)) * uBall.x * (1.0 - k);
  }
  return col;
}
// A ring: rgb and how much it hides; t: how far along the ray (negative: missed)
vec4 ringAt(vec3 ro, vec3 rd, vec3 pole, vec3 e1, vec3 e2, vec4 ring, float seed, int q, out float t) {
  t = -1.0;
  if (ring.z < 0.003) return vec4(0.0);
  vec3 oc = ro - uPlanet.xyz;
  float down = dot(rd, pole);
  if (abs(down) < 1e-5) return vec4(0.0);
  t = -dot(oc, pole) / down;
  if (t <= 0.0) return vec4(0.0);
  vec3 p = (oc + rd * t) / uPlanet.w;
  float r = length(p);
  if (r < ring.x - 0.05 || r > ring.y + 0.05) return vec4(0.0);
  vec2 c = vec2(dot(p, e1), dot(p, e2)) / r;
  float a = fract(atan(c.y, c.x) / TAU);
  // a pixel here, across the ring: along the ray's slant it is much longer
  vec3 out3 = p / r;
  float slant = abs(dot(rd - pole * down, out3)) / abs(down);
  float px = uPx * t / uPlanet.w * (1.0 + slant);
  float edge = max(px, 0.006);
  float d = smoothstep(ring.x - edge, ring.x + edge, r) * fall(ring.y - edge, ring.y + edge, r);
  float across = (r - ring.x) / max(ring.y - ring.x, 1e-3);
  float bands = bandsAt(r, seed, px);
  float body = smoothstep(0.20, 0.72, bands + 0.12 * sin(across * 3.14));
  float gap = 1.0 - 0.9 * (fall(0.010, 0.018, abs(across - 0.62)) + 0.8 * fall(0.004, 0.010, abs(across - 0.31))) * (1.0 - smoothstep(0.004, 0.02, px));
  float turn = uBall.w;
  vec2 cs = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * c;     // the ring's own ground, turning
  vec2 w = cs * r * uPlanet.w;
  // it winds on from its beginning: the tip is a thin thread that widens behind itself (ring.w runs on to 1.2: whole)
  float lag = ring.w - a, tip = smoothstep(0.0, 0.17, lag) * 1.3;
  float wound = smoothstep(0.0, 0.03, lag);
  d *= fall(tip - 0.26, tip + 0.01, abs(across - 0.5) * 2.0);
  float head = exp(-abs(lag) * 26.0) * smoothstep(0.0, 0.04, ring.w) * fall(1.0, 1.15, ring.w);
  float solid = d * gap * (0.16 + 0.84 * body) * wound;
  // the planet's shadow across it
  float s = dot(p, uSun);
  float shadow = s < 0.0 ? smoothstep(0.93, 1.06, length(p - uSun * s)) : 1.0;
  float glint = pow(sat(0.5 + 0.5 * dot(normalize(rd + vec3(1e-5)), uSun)), 4.0);
  // light runs round it on the beat
  float wave = pow(sat(0.5 + 0.5 * cos((a * 9.0 + 0.6 * r) * TAU - uPhase * TAU)), 10.0) * uHit.x;
  float hue = smoothstep(0.50, 0.60, n3(vec3(r * 6.3 + seed * 2.7, 2.0, 8.0))) * 0.9;  // a few bands carry the palette's strongest colour
  vec3 vivid = mix(uColB, uColA, 0.08) * 1.15;
  vec3 tint = mix(mix(silver(), mix(uColB, uColA, 0.35), 0.40 * n3(vec3(r * 9.0, seed + 9.0, 1.0)) + 0.1), vivid, hue);
  vec3 col = tint * (0.16 + 0.42 * body * body + 0.6 * glint) * (0.10 + 0.90 * shadow);
  col += silver() * wave * (0.3 + 0.7 * body) * 0.55;
  if (q > 1) {
    float nearby = exp(-t * t / 32000.0);
    if (nearby > 0.004) {
      // close by it is what it always was: water. Long swells and ripples with the sky in them
      float fp = uPx * t * sqrt(1.0 + slant);
      float k1 = 1.0 - smoothstep(5.0, 20.0, fp), k2 = 1.0 - smoothstep(1.0, 4.0, fp), k3 = 1.0 - smoothstep(0.25, 1.0, fp);
      vec3 z1 = vec3(w * 0.055, uSkyTime * 0.22), z2 = vec3(w * 0.26, uSkyTime * 0.5), z3 = vec3(w * 1.1, uSkyTime * 0.9);
      float e = 0.35;
      vec2 g1 = vec2(n3(z1 + vec3(e, 0.0, 0.0)) - n3(z1 - vec3(e, 0.0, 0.0)), n3(z1 + vec3(0.0, e, 0.0)) - n3(z1 - vec3(0.0, e, 0.0)));
      vec2 g2 = vec2(n3(z2 + vec3(e, 0.0, 0.0)) - n3(z2 - vec3(e, 0.0, 0.0)), n3(z2 + vec3(0.0, e, 0.0)) - n3(z2 - vec3(0.0, e, 0.0)));
      vec2 g3 = vec2(n3(z3 + vec3(e, 0.0, 0.0)) - n3(z3 - vec3(e, 0.0, 0.0)), n3(z3 + vec3(0.0, e, 0.0)) - n3(z3 - vec3(0.0, e, 0.0)));
      float k4 = 1.0 - smoothstep(0.06, 0.3, fp);
      vec3 z4 = vec3(w * 3.7, uSkyTime * 1.6);
      vec2 g4 = vec2(n3(z4 + vec3(e, 0.0, 0.0)) - n3(z4 - vec3(e, 0.0, 0.0)), n3(z4 + vec3(0.0, e, 0.0)) - n3(z4 - vec3(0.0, e, 0.0)));
      vec2 sl = (g1 * 0.30 * k1 + g2 * 0.44 * k2 + g3 * 0.46 * k3 + g4 * 0.34 * k4) * 0.85;
      sl = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * sl;
      float side = down < 0.0 ? 1.0 : -1.0;
      vec3 n = normalize(pole * side - e1 * sl.x - e2 * sl.y);
      vec3 rf = reflect(rd, n);
      rf += pole * side * max(0.0, 0.02 - dot(rf, pole * side));
      float fres = 0.30 + 0.70 * pow(1.0 - sat(dot(-rd, n)), 3.0);
      vec3 wet = mirrorSky(ro + rd * t, normalize(rf)) * mix(silver(), vivid, hue * 0.7) * fres * (0.30 + 0.95 * body);
      float spark = pow(sat(dot(normalize(rf), uSun)), 60.0);
      wet += silver() * spark * 1.6 * shadow;
      // foam where the swells break, drawn out along the way
      vec2 way = cs * 34.0;                            // along the ring: long; across it: short
      float across1 = r * uPlanet.w;
      float foam = n3(vec3(across1 * 0.45 + 2.0 * g1.x, way * 0.8)) * 0.55 + n3(vec3(across1 * 1.7, way * 1.9 + 9.0)) * 0.45 * k2 + 0.225 * (1.0 - k2);
      foam = smoothstep(0.58, 0.90, foam) * (0.45 + 0.75 * n3(vec3(w * 1.7, 7.0)) * k3);
      wet += vivid * hue * (0.05 + 0.13 * body) * (0.3 + 0.7 * shadow);
      wet += tint * (0.035 * body + 0.55 * foam) * (0.25 + 0.75 * shadow);
      vec3 bead = h33(vec3(floor(w * 2.2), 5.0));            // it glitters
      wet += silver() * step(0.965, bead.x) * fall(0.05, 0.34, length(fract(w * 2.2) - 0.35 - 0.3 * bead.yz)) * pow(sat(0.5 + 0.5 * sin(uSkyTime * 5.0 + bead.y * 60.0)), 6.0) * k3 * 1.6 * shadow;
      wet += silver() * wave * (0.10 + 0.7 * foam);
      col = mix(col, wet, nearby);
      solid = mix(solid, d * wound * (0.72 + 0.28 * body) * gap, nearby);
    }
  }
  col += silver() * head * 0.8 * d;
  return vec4(col * ring.z, min(solid * ring.z + head * d * 0.4 * ring.z, 1.0));
}
vec3 starField(vec3 d, float n, float share, float gain) {
  vec3 p = d * n, i = floor(p), h = h33(i + 7.0);
  if (h.x > share) return vec3(0.0);
  vec3 c = normalize(i + 0.3 + 0.4 * h33(i + 31.0)) * n;
  float size = n * uPx, mag = pow(sat(h.y), 5.0);
  float r = size * (0.62 + 0.9 * mag), e = length(p - c) / r;
  float tw = 0.75 + 0.25 * sin(uSkyTime * (1.5 + 5.0 * h.z) + h.y * 60.0) * (1.0 + 1.6 * uHigh);
  return mix(mix(vec3(1.0), uColB, 0.45), uColA, h.z) * exp(-e * e) * (0.10 + 1.9 * mag) * tw * gain;
}
// The drop's one flash
vec3 bangAt(vec3 rd) { return uBang.w < 0.002 ? vec3(0.0) : silver() * uBang.w * (0.10 + 1.5 * exp(-acos(clamp(dot(rd, uBang.xyz), -1.0, 1.0)) * 3.2)); }
// The dusk along the horizon: over the eye's level by e radians, toward the planet the strongest
vec3 duskAt(vec3 rd) {
  float e = max(asin(clamp(rd.y, -1.0, 1.0)) + uHit.z, 0.0);
  float to = 0.5 + 0.5 * dot(normalize(rd.xz + vec2(1e-5, 0.0)), normalize(uPlanet.xz + vec2(0.0, -1e-3)));
  vec3 col = mix(uColB, deep(), 0.40) * exp(-e * 8.5) * 0.46 * (0.18 + 0.82 * to * to);
  col += deep() * exp(-e * 2.6) * 0.30 * (0.35 + 0.65 * to);
  col += mix(uColA, uColB, 0.35) * exp(-e * 46.0) * 0.62 * to * to * to * to;
  return col * uAir.x;
}
// Everything beyond the moon. q: 2 the picture, 1 and 0 a mirror's share of it
vec3 heavens(vec3 ro, vec3 rd, int q) {
  vec3 oc = ro - uPlanet.xyz;
  float b = dot(oc, rd), d = sqrt(max(dot(oc, oc) - b * b, 0.0)), R = uPlanet.w;
  float ahead = step(b, 0.0), soft = max(uPx * abs(b), 0.2);
  float ball = ahead * fall(R - soft, R + soft, d);
  float tp = ball > 0.0 ? -b - sqrt(max(R * R - d * d, 0.0)) : 1e9;
  vec3 col = vec3(0.0);
  float e = asin(clamp(rd.y, -1.0, 1.0)) + uHit.z;
  if (ball < 1.0) {
    if (q > 1) {
      col += (starField(rd, 24.0, 0.13, 1.5) + starField(rd, 57.0, 0.12, 0.8) + starField(rd.zxy, 118.0, 0.15, 0.42)) * uAir.y;
      // a band of far stars and clouds across the sky
      vec3 m = normalize(vec3(0.42, 0.60, -0.68));
      float l = dot(rd, m), band = exp(-l * l * 9.0);
      vec3 z = rd * 2.6;
      float w = fbm(z + 3.0, 4), c1 = fbm(z * 1.6 + 2.6 * (w - 0.5) + 9.0, 6), c2 = fbm(z * 3.1 + 3.4 * (w - 0.5) + 27.0, 5);
      float cloud = smoothstep(0.36, 0.78, c1) * (0.35 + 0.65 * band), lane = smoothstep(0.44, 0.62, c2);
      vec3 neb = (mix(deep(), uColB, smoothstep(0.40, 0.75, c2)) * cloud * 0.32 + uColA * pow(sat(cloud), 3.0) * 0.12) * (1.0 - 0.75 * lane * band);
      neb += mix(deep(), uColB, 0.4) * band * 0.03;
      col += neb * uAir.z;
      if (uStarAt.x < 1.0) {
        vec3 s0 = normalize(vec3(-0.75 + 0.9 * hash11(uStarAt.y), 0.42 + 0.25 * hash11(uStarAt.y + 3.0), -1.0)), dir = normalize(vec3(1.0, -0.42, 0.1));
        vec3 hd = normalize(s0 + dir * uStarAt.x * 0.9);
        vec3 rel = rd - hd;
        float along = -dot(rel, dir), off = length(rel + dir * along);
        float trail = step(0.0, along) * exp(-along * 9.0) * exp(-off * off / (uPx * uPx * 2.5)) + exp(-dot(rel, rel) / (uPx * uPx * 7.0));
        col += silver() * trail * smoothstep(0.0, 0.08, uStarAt.x) * (1.0 - uStarAt.x) * 2.2;
      }
    }
    // the planet's light in the thin air round it
    float air = max((b < 0.0 ? d : length(oc)) - R, 0.0) / R; // behind us: from where we stand
    vec3 to = normalize(ro + rd * max(-b, 0.0) - uPlanet.xyz);
    float lit = smoothstep(-0.35, 0.7, dot(to, uSun));
    col += (mix(uColB, uColA, 0.45) * exp(-air * 26.0) * 0.60 * lit + mix(uColC, uColB, 0.45) * exp(-air * 5.5) * 0.19 * (0.25 + 0.75 * lit)) * uBall.x * (1.0 + 0.3 * uHit.y);
    // z0rg's light bars, rising from the horizon behind the planet: an equaliser as wide as the sky
    if (uAir.w > 0.003 && e > 0.0) {
      float az = atan(rd.x, -rd.z) - atan(uPlanet.x, -uPlanet.z), cell = 0.052;
      float id = floor(az / cell), x = abs(fract(az / cell) - 0.5) * cell;
      float n = abs(id + 0.5);
      float lvl = 0.10 + 0.30 * uBass * exp(-n * 0.09) + 0.26 * uMid * (0.5 + 0.5 * sin(id * 2.3 + uSkyTime * 1.7)) + 0.16 * uHigh * hash11(id + 40.0) + 0.10 * uHit.y;
      float top = lvl * (0.75 + 0.5 * hash11(id + 9.0)) * 1.5;
      float soft2 = max(uPx, 0.0011);
      float bar = (exp(-x * x / (soft2 * soft2 * 1.6)) + 0.10 * exp(-x / 0.006)) * fall(top * 0.55, top, e) * fall(0.5, 1.35, abs(az));
      col += mix(uColB, uColA, 0.3 + 0.5 * hash11(id)) * bar * 0.55 * uAir.w * (0.5 + 0.7 * uHit.y) * (1.0 - 0.6 * smoothstep(0.0, top, e));
    }
  }
  if (q > 1) {
    vec3 om = oc - uMoonlet.xyz;
    float bm = dot(om, rd), dm = sqrt(max(dot(om, om) - bm * bm, 0.0)), sm = max(uPx * abs(bm), 0.05);
    float km = bm < 0.0 ? fall(uMoonlet.w - sm, uMoonlet.w + sm, dm) : 0.0;
    float tm = -bm - sqrt(max(uMoonlet.w * uMoonlet.w - dm * dm, 0.0));
    if (km > 0.0 && tm < tp) {
      vec3 mn = normalize(om + rd * tm);
      float spots = fbm(mn * 5.0 + 3.0, 4);
      float mday = smoothstep(-0.05, 0.5, dot(mn, uSun));
      if (ball > 0.0) { col = mix(col, ballAt(normalize(oc + rd * tp), rd, q), ball); ball = 0.0; } // the planet behind it
      col = mix(col, col * 0.35 + mix(silver(), uColB, 0.45) * 0.50 * mday * (0.45 + 0.9 * spots) * uBall.x, km * max(mday, 0.75));
    }
  }
  float t1, t2;
  vec4 r1 = ringAt(ro, rd, uPole, uE1, uE2, uRing, 1.0, q, t1);
  vec4 r2 = ringAt(ro, rd, uPoleB, uE1B, uE2B, uRingB, 2.0, q > 1 ? 1 : q, t2);
  if (t1 > tp) col = mix(col, r1.rgb, r1.a);
  if (t2 > tp) col = mix(col, r2.rgb, r2.a);
  if (ball > 0.0) col = mix(col, ballAt(normalize(oc + rd * tp), rd, q), ball);
  if (t2 < tp) col = mix(col, r2.rgb, r2.a);
  if (t1 < tp) col = mix(col, r1.rgb, r1.a);
  vec3 dusk = duskAt(rd);
  col = col * (1.0 - sat(dot(dusk, vec3(0.5)))) + dusk;
  return col;
}
`;

// The logo as a mirror sees it: a ray against its plane, the letters' neon and face
const SIGN = /* glsl */ `
uniform sampler2D uSdf;
uniform vec4 uTuck;                   // the planet, where the logo goes behind it: its middle, its radius (0: the logo is before it)
/** Does the planet stand before what is at v? */
bool hidden(vec3 v) { float b = dot(uTuck.xyz, normalize(v)); return uTuck.w > 0.0 && b > 0.0 && dot(uTuck.xyz, uTuck.xyz) - b * b < uTuck.w * uTuck.w; }
uniform vec3 uSignAt, uSignX, uSignY; // its middle, its two axes (each as long as a logo unit)
uniform vec4 uSign;                   // its light, how full its face is, the sheen's place, the hit of the drop
float signDist(vec2 p) {
  vec2 b = vec2(1.0, 0.25), q = clamp(p, -b, b);
  return (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(p - q);
}
vec3 signGlow(vec2 p, float d, float soft) {
  float tube = abs(d + 0.013), w = 0.0045 + soft;
  vec3 neon = mix(pal(p.x * 0.18 + 0.08), vec3(1.0), 0.35 + 0.3 * uSign.x);
  return neon * (exp(-tube * tube / (w * w)) * (0.0045 / w) * 1.5 + 0.13 * exp(-tube * 40.0)) * (0.35 + 0.85 * uSign.x);
}
vec4 signMirror(vec3 ro, vec3 rd, float soft) {
  vec3 n = cross(uSignX, uSignY);
  float k = dot(rd, n), t = dot(uSignAt - ro, n) / (abs(k) < 1e-6 ? 1e-6 : k);
  if (t <= 0.0) return vec4(0.0);
  vec3 v = ro + rd * t - uSignAt;
  vec2 p = vec2(dot(v, uSignX) / dot(uSignX, uSignX), dot(v, uSignY) / dot(uSignY, uSignY));
  if (abs(p.x) > 1.4 || abs(p.y) > 0.65) return vec4(0.0);
  float d = signDist(p), body = fall(-soft, soft, d);
  vec3 face = mix(uColB, uColA, sat(p.y * 2.2 + 0.55)) * uSign.y;
  return vec4(signGlow(p, d, soft) + face * body, body);
}
`;

// ---- The moon ----

const MOON_VS = /* glsl */ `
uniform vec4 uRoll;  // where on the moon we are (across, along), how high, the river's fullness
varying vec3 vPos;
varying vec2 vMap;
void main() {
  // position: (arc from the point under us, its direction, the mesh's own step there)
  float s = position.x, a = position.y;
  vec2 dir = vec2(sin(a), cos(a));                 // across, along
  vec2 p = uRoll.xy + dir * s;
  float h = landLod(p, position.z).x;
  float th = s / ${g(MOON_R)}, r = ${g(MOON_R)} + h;
  vec3 w = vec3(dir.x * sin(th) * r, cos(th) * r - ${g(MOON_R)} - uRoll.z, -dir.y * sin(th) * r);
  vPos = w;
  vMap = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const MOON_FS = /* glsl */ `
uniform vec4 uRoll;
uniform vec4 uWater; // how far the shine has come (0..1), how hard it shakes, the way the water has run, kick waves' strength
uniform vec4 uGridK; // the grid's light, the ground's pulse, beats since the drop's hit, the light of the sky on the ground
uniform vec3 uKey;   // toward the light the planet throws
uniform sampler2D uSoil, uSoilN; // photographed moon soil: how light it is with its hollows, and its bumps
varying vec3 vPos;
varying vec2 vMap;
void main() {
  float dist = length(vPos);
  vec3 V = vPos / dist;
  vec3 up = normalize(vPos + vec3(0.0, ${g(MOON_R)} + uRoll.z, 0.0));
  float s = shore(vMap);
  vec4 G = land(vMap, texture2D(uGround, vMap / ${g(TILE)}), texture2D(uGround, vMap / ${g(ROLL_WRAP)} + vec2(0.31, 0.0)), s);
  // finer than the baked tile, near the camera: the soil at its own size, and the same as broad lumps, turned by a quarter
  vec2 q1 = vMap / ${g(TILE)} * ${g(SOIL[0])}, q2 = vMap.yx / ${g(TILE)} * ${g(SOIL[1])};
  vec3 b1 = texture2D(uSoilN, q1).rgb * 2.0 - 1.0, b2 = texture2D(uSoilN, q2).rgb * 2.0 - 1.0;
  float near = exp(-dist / 70.0), bank = smoothstep(0.0, 2.0, s), earth = smoothstep(0.0, 0.7, s);
  vec2 sl = G.yz + (vec2(-b1.x, b1.y) / max(b1.z, 0.3) * 1.05 + vec2(b2.y, -b2.x) / max(b2.z, 0.3) * 0.40) * near * earth;
  vec3 n0 = normalize(vec3(-sl.x, 1.0, sl.y));
  vec3 n = normalize(n0 + (up - vec3(0.0, 1.0, 0.0)) * n0.y);
  // light from the planet: low, from ahead, with the long shadows of the crater walls
  float sun = dot(n, uKey), flat0 = max(dot(up, uKey), 0.02);
  float shade = 1.0;
  if (dist < 260.0) {
    vec2 step2 = vec2(uKey.x, -uKey.z);
    float len = length(step2) + 1e-4, tanE = max(uKey.y, 0.05) / len;
    step2 /= len;
    float h0 = G.x, t = 0.35, pxu = dist * uPx * 3.0;
    for (int i = 0; i < 9; i++) {
      float h = landLod(vMap + step2 * t, max(pxu, t * 0.12)).x;
      shade = min(shade, 0.5 + (h0 + 0.05 + t * tanE - h) / (0.10 + t * 0.10));
      t *= 1.62;
    }
    shade = mix(sat(shade), 1.0, smoothstep(150.0, 260.0, dist));
  }
  float tone = 0.5 + 0.5 * n3(vec3(vMap * ${w(0.21)}, 1.0));
  float sea = smoothstep(-0.35, 0.45, textureLod(uGround, vMap / ${g(ROLL_WRAP)} + vec2(0.62, 0.4), 5.0).x + 0.7 * (n3(vec3(vMap * ${w(0.04)}, 3.0)) - 0.5));
  vec3 soil = mix(mix(deep(), uColB, 0.28), vec3(dot(mix(deep(), uColB, 0.4), vec3(0.4))), 0.45) * (0.10 + 0.12 * tone + 0.24 * G.w) * (0.38 + 0.72 * sea);
  soil *= mix(1.0, pow(max(texture2D(uSoil, q1).r * 2.12, 0.0), 2.4) * sat(0.30 + texture2D(uSoil, q2).r * 1.50), sat(near * 1.6) * earth);
  vec3 lightCol = mix(uColB, uColA, 0.55);
  float lit = max(sun, 0.0); lit = lit * lit * 1.5 + 0.25 * lit;
  vec3 col = soil * lightCol * lit * shade * 3.0 * uGridK.w;
  col += soil * (deep() * 0.34 + uColB * 0.10) * (0.4 + 0.6 * n.y) * (0.45 + 0.55 * uGridK.w);
  float graze = pow(1.0 - sat(dot(-V, n)), 4.0);
  col += lightCol * graze * shade * 0.10 * uGridK.w * smoothstep(-0.2, 0.8, dot(V, uKey)) * (0.3 + 0.7 * tone);
  // a glitter of glass beads in the dust
  vec2 gc = vMap * 7.0, gi = floor(gc);
  vec3 gh = h33(vec3(mod(gi, ${g(TILE * 7)}), 3.0));
  float gl = step(0.93, gh.x) * fall(0.0, 0.30, length(fract(gc) - 0.3 - 0.4 * gh.yz)) * pow(sat(0.5 + 0.5 * sin(dot(V, vec3(170.0, 90.0, 130.0)) + gh.y * 50.0)), 12.0);
  col += lightCol * gl * exp(-dist / 16.0) * 1.6 * shade * uGridK.w * bank;
  // the beat: rings of light that run out from under us, one a beat (the music's own clock)
  float ring = 0.0, high = 1.0 + uRoll.z / 14.0, out1 = sqrt(max(dist * dist - uRoll.z * uRoll.z, 0.0)) / high;
  for (int k = 0; k < 4; k++) {
    float age = uPhase + float(k), at = 2.0 + age * 19.0 + age * age * 3.0;
    ring += exp(-abs(out1 - at) / (0.9 + age * 1.6)) * exp(-age * 0.8);
  }
  ring *= uWater.w;
  if (uGridK.z < 12.0) { // the drop's hit: a wall of light that crosses the whole plain
    float at = 2.0 + uGridK.z * 75.0;
    ring += 2.6 * exp(-abs(dist - at) / (3.0 + uGridK.z * 7.0)) * exp(-uGridK.z * 0.45);
  }
  // the grid, laid over the hills
  vec2 gp = abs(fract(vMap / ${g(GRID)} - 0.5) - 0.5) * ${g(GRID)}, gw = fwidth(vMap) * 0.9 + 1e-4;
  vec2 core = 1.0 - smoothstep(vec2(0.018), vec2(0.035) + gw, gp);
  core *= min(vec2(1.0), 0.06 / gw);
  float lines = max(core.x, core.y), glow = max(exp(-gp.x * 4.5), exp(-gp.y * 4.5));
  float reach = exp(-dist / (90.0 + uRoll.z * 2.0));
  vec3 neon = mix(uColB, uColA, 0.15 + 0.35 * sat(ring));
  col += neon * bank * reach * uGridK.x * (lines * (0.62 + 0.55 * uGridK.y + 2.2 * ring) + glow * (0.050 + 0.07 * uGridK.y + 0.42 * ring));
  col += neon * soil * ring * 1.6 * exp(-dist / 120.0) * bank * (0.3 + 0.7 * max(dot(n, -V), 0.0)) * (0.3 + uGridK.x);

  // the river lights its banks
  float from = smoothstep(0.0, 0.25, uWater.x * 1.3 - 1.02 + sat(dist / (90.0 + uRoll.z * 2.2)));  // its shine begins far away and comes to us
  col += silver() * from * uRoll.w * exp(-max(s, 0.0) / (2.2 + uRoll.z * 0.022)) * (0.022 + 0.10 * soil) * (0.6 + 0.4 * uGridK.w + 2.0 * ring);

  // the river
  float aa = max(fwidth(s), 0.02);
  float ragged = (n3(vec3(vMap * ${w(0.9)}, 4.0)) - 0.5) * 0.9 + (n3(vec3(vMap * ${w(3.7)}, 9.0)) - 0.5) * 0.25;
  float drained = (1.0 - uRoll.w) * 7.5 + (1.0 - uRoll.w) * 2.0 * ragged;     // it runs dry from its banks to its middle
  float wet = fall(-aa, aa, s + ragged * 0.35 + drained) * step(0.001, uRoll.w);
  float bed = fall(-0.6, 0.4, s + ragged * 0.5);
  if (bed > 0.0) {
    // the dry bed: smooth dark silt, a last silver in its cracks
    float cr = abs(n3(vec3(vMap * ${w(0.8)}, 2.0)) - 0.5) * 2.0, cr2 = abs(n3(vec3(vMap * ${w(2.9)}, 6.0)) - 0.5) * 2.0;
    float vein = exp(-cr * 26.0) + 0.5 * exp(-cr2 * 18.0) * near;
    vec3 dry = soil * lightCol * (0.12 + 1.3 * max(sun, 0.0) * shade) * uGridK.w + soil * 0.10 + mix(uColB, uColA, 0.5) * vein * (0.035 + 0.10 * uGridK.x + 0.7 * ring) * exp(-dist / 140.0);
    col = mix(col, dry, bed);
  }
  if (wet > 0.0) {
    float t = uTime, fp = dist * uPx * 6.0;
    float k1 = 1.0 - smoothstep(0.6, 3.0, fp), k2 = 1.0 - smoothstep(0.15, 0.7, fp), k0 = 1.0 - smoothstep(6.0, 26.0, fp);
    vec2 q = vec2(vMap.x, vMap.y - uWater.z);
    float e = 0.3;
    vec3 a0 = vec3(q * vec2(0.20, ${w(0.1)}), t * 0.25), a1 = vec3(q * vec2(0.9, ${w(0.5)}), t * 0.6), a2 = vec3(q * vec2(3.2, ${w(2)}), t * 1.1);
    vec2 r0 = vec2(n3(a0 + vec3(e, 0.0, 0.0)) - n3(a0 - vec3(e, 0.0, 0.0)), n3(a0 + vec3(0.0, e, 0.0)) - n3(a0 - vec3(0.0, e, 0.0)));
    vec2 r1 = vec2(n3(a1 + vec3(e, 0.0, 0.0)) - n3(a1 - vec3(e, 0.0, 0.0)), n3(a1 + vec3(0.0, e, 0.0)) - n3(a1 - vec3(0.0, e, 0.0)));
    vec2 r2 = vec2(n3(a2 + vec3(e, 0.0, 0.0)) - n3(a2 - vec3(e, 0.0, 0.0)), n3(a2 + vec3(0.0, e, 0.0)) - n3(a2 - vec3(0.0, e, 0.0)));
    vec2 rp = r0 * 0.05 * k0 + r1 * 0.05 * k1 + r2 * 0.05 * k2;
    // the build shakes it: standing waves, as on a drum
    float qk = uWater.y;
    rp += qk * 0.17 * k1 * vec2(cos(vMap.x * 4.4) * sin(vMap.y * RK * 1128.0), sin(vMap.x * 4.4) * cos(vMap.y * RK * 1128.0)) * sin(uPhase * TAU * 2.0) ;
    rp += qk * 0.10 * r1 * k1;
    vec3 wn = normalize(up + vec3(-rp.x, 0.0, rp.y));
    vec3 rf = reflect(V, wn);
    rf = normalize(rf + up * max(0.0, 0.015 - dot(rf, up)));
    float fres = 0.40 + 0.60 * pow(1.0 - sat(dot(-V, wn)), 3.0);
    vec3 sky = heavens(vPos, rf, 1);
    // the logo in it: smeared up and down, as lights are on moving water
    vec4 sg = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      vec3 sn = normalize(up + vec3(-rp.x * 0.22, 0.0, rp.y * 0.5 + (float(i) - 1.5) * 0.020));
      sg += signMirror(vPos, reflect(V, sn), 0.030) * 0.25;
    }
    sky = mix(sky, sg.rgb * 1.5, sg.a * 0.8) + sg.rgb * 1.5 * (1.0 - sg.a * 0.8);
    vec3 w = sky * mix(vec3(1.0), silver(), 0.6) * fres * 1.25;
    // its own silver: long threads carried along by the current
    float thread = n3(vec3(q.x * 2.1 + 3.0 * r0.x, q.y * ${w(0.16)}, 3.0)) * 0.6 + n3(vec3(q.x * 5.3, q.y * ${w(0.34)}, 8.0)) * 0.4 * k1 + 0.2 * (1.0 - k1);
    thread = smoothstep(0.42, 0.86, thread);
    float mid = fall(-2.4, 0.0, s);
    w = w * (0.35 + 0.65 * from) + silver() * from * (0.075 + 0.50 * thread * (0.35 + 0.65 * mid)) * (0.55 + 0.45 * uGridK.w);
    // the beat runs away along it, and its edges are lit
    w += silver() * ring * (0.12 + 0.60 * thread) * exp(-dist / 260.0);
    w += neon * exp(-abs(s + ragged * 0.35 + drained) * 5.0) * (0.10 + 0.5 * ring) * from * exp(-dist / 160.0);
    col = mix(col, w, wet);
  }
  // the far ground lies in the dusk
  float fog = 1.0 - exp(-max(dist - 30.0, 0.0) / 420.0);
  vec3 level = normalize(vec3(V.x, -sin(uHit.z), V.z));
  col = mix(col, duskAt(level) * 0.7, fog * sat(0.30 + uAir.x * 0.5) * exp(-uRoll.z / 130.0));
  gl_FragColor = vec4((col + bangAt(V) * 0.6) * (1.0 - 0.88 * uHit.w), 1.0);
}`;

const SKY_VS = /* glsl */ `
uniform vec3 uR, uUp, uF; // the camera's axes, right and up as long as half the picture
varying vec3 vRay;
varying vec2 vAt;
void main() { vAt = position.xy; vRay = uF + uR * position.x + uUp * position.y; gl_Position = vec4(position.xy, 0.999999, 1.0); }`;
const SKY_FS = /* glsl */ `
varying vec3 vRay;
varying vec2 vAt;
uniform vec4 uSignBox;  // the logo on the screen: its middle, half its width and height
uniform float uSignShade; // how far the sky keeps back behind it, so that it always stands on dark
void main() {
  vec3 rd = normalize(vRay);
  vec2 off = max(abs(vAt - uSignBox.xy) - uSignBox.zw * vec2(0.9, 0.7), 0.0) / vec2(0.20, 0.34);
  float back = 1.0 - uSignShade * exp(-dot(off, off) * 2.2);
  gl_FragColor = vec4((heavens(vec3(0.0), rd, 2) * back + bangAt(rd)) * (1.0 - 0.2 * uHit.w), 1.0);
}`;

// ---- The logo ----

const SIGN_VS = /* glsl */ `
varying vec3 vPos, vN, vObj;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPos = w.xyz; vObj = position;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const SIGN_FS = /* glsl */ `
uniform vec3 uSignZ;
varying vec3 vPos, vN, vObj;
void main() {
  if (hidden(vPos)) discard;
  vec3 V = normalize(vPos), n = normalize(vN);
  vec2 p = vObj.xy / ${g(LOGO_WIDTH / 2)};
  float fres = pow(1.0 - sat(dot(-V, n)), 3.0);
  vec3 col = mirrorSky(vPos, reflect(V, n)) * (0.10 + 0.5 * fres);
  if (vObj.z > 0.0 && dot(n, uSignZ) > 0.6) {
    float d = signDist(p), px = fwidth(p.x) * 0.7;
    float h = sat(p.y * 2.4 + 0.5);
    float lines = 0.82 + 0.18 * smoothstep(0.2, 0.5, abs(fract(p.y * 46.0 + uSkyTime * 0.35) - 0.5)) * (1.0 - smoothstep(0.004, 0.012, px));
    vec3 face = mix(mix(deep() * 1.6, uColB, sat(h * 1.8)), uColA, sat(h * 1.9 - 0.75));
    col += face * lines * uSign.y * (0.45 + 0.55 * h);
    col += signGlow(p, d, px);
    float sheen = exp(-abs(p.x + p.y * 2.5 - uSign.z) * 9.0);
    col += silver() * sheen * (0.10 + 0.5 * uSign.x) * lines;
    col += silver() * uSign.w * (0.6 + 0.4 * h);
  } else {
    col += mix(uColB, uColA, 0.4) * pow(sat(dot(n, uSun)), 2.0) * 0.35 * uBall.x;
    col += mix(uColB, uColA, 0.5) * 0.05 * uSign.x;
  }
  gl_FragColor = vec4(col, 1.0);
}`;
// The light it throws round itself: a sheet behind it, added
const HALO_FS = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  if (hidden(vPos)) discard;
  vec2 p = (vUv - 0.5) * vec2(3.2, 1.6);
  float d = max(signDist(p), 0.0);
  vec2 e = sat2((0.5 - abs(vUv - 0.5)) * 5.0);
  float k = (0.20 * exp(-d * 20.0) + 0.07 * exp(-d * 5.5)) * e.x * e.y;
  gl_FragColor = vec4(mix(uColB, uColA, 0.45) * k * (0.25 + 0.65 * uSign.x + 0.9 * uSign.w), 1.0);
}`;

// ---- What flies: the stones, the dust, the river in the air ----

// What the flying things read of the sky
const LIT_FS = /* glsl */ `
uniform vec4 uHit, uBall;
uniform vec3 uSun;
uniform float uSkyTime;
vec3 silver() { return mix(uColA, vec3(1.0), 0.62); }
`;
const LIT = LIT_FS + /* glsl */ `
uniform vec4 uSignBox; // the logo on the screen: its middle, half its width and height
// 0 before the logo, 1 clear of it
float clear(vec3 at) {
  vec4 c = projectionMatrix * viewMatrix * vec4(at, 1.0);
  if (c.w <= 0.0 || c.w > 42.0) return 1.0;
  vec2 d = max(abs(c.xy / c.w - uSignBox.xy) - uSignBox.zw, 0.0) / vec2(0.07, 0.12);
  return smoothstep(0.0, 1.0, length(d));
}
`;

/** Where a stone is: its middle, its radius, its place on the map, how high over that it hangs, how loose it is, how far it has turned. */
const STONE_AT = /* glsl */ `
attribute vec4 seed;
uniform vec4 uRoll;
uniform vec4 uStone;  // how far gravity has gone, beats since the drop's hit, their size, 1 on the ring
uniform vec3 uFX, uFY, uFZ; // the ring's axes where we are: outward, up, back along the way
uniform float uRingRun;
uniform vec2 uHang;   // how far some of them have risen to hang round us, how far those have turned
uniform vec4 uManAt;  // the man on the picture: his middle, half his height, how far off he is (0: not there)
float besideHim(vec3 at, float r) { // r: the radius of what stands there
  vec4 c = projectionMatrix * viewMatrix * vec4(at, 1.0);
  if (uManAt.w <= 0.0 || c.w <= 0.0) return 1.0;
  float d = length((c.xy / c.w - uManAt.xy) * vec2(uRes.x / uRes.y, 1.0)) - r * projectionMatrix[1][1] / c.w;
  return mix(smoothstep(0.85, 1.25, d / uManAt.z), 1.0, smoothstep(1.2, 1.8, c.w / uManAt.w));
}
struct Stone { vec3 at; float size; vec2 map; float up, loose, turned; };
`;
/** Stones on the ground, or on the ring: they repeat along the way. */
const LOOSE = STONE_AT + /* glsl */ `
Stone stoneAt() {
  float a = fract(seed.w * 57.3), b = fract(seed.w * 713.9), c = fract(seed.w * 1931.7);
  float along = mod(seed.y * ${g(STONE_FIELD)} - (uStone.w > 0.5 ? uRingRun : uRoll.y), ${g(STONE_FIELD)}) - 12.0;
  float size = (0.05 + 0.13 * a + 1.15 * pow(sat(b), 9.0)) * uStone.z * fall(${g(STONE_FIELD - 60)}, ${g(STONE_FIELD - 12)}, along);
  vec3 at;
  float spin = 0.0, turned = 0.0, up = 0.0, hung = 0.0; // how loose it is, how far it has turned, how high over its place
  vec2 p = uRoll.xy;
  if (uStone.w > 0.5) {
    float side = (seed.x * 2.0 - 1.0);
    side = sign(side) * (2.5 + 58.0 * side * side);
    float hop = 0.5 + 0.5 * sin(uSkyTime * (0.4 + a) + 40.0 * c);
    at = uFX * side + uFY * (0.35 + (1.0 + 4.0 * b) * hop * c - uStone.y) - uFZ * along;
    spin = 1.0; up = 1e3;
    turned = uSkyTime;
  } else {
    float side = (seed.x * 2.0 - 1.0);
    p = vec2(riverX(uRoll.y + along) + sign(side) * (4.6 + 70.0 * side * side), uRoll.y + along);
    float th = along / ${g(MOON_R)};
    // each lets go at its own moment, small ones first; then it drifts up toward the planet
    float go = clamp((uStone.x - 0.10 - 0.62 * mix(a, b, 0.5)) / 0.28, 0.0, 1.0);
    up = go * go * (2.0 + 26.0 * a) + go * sin(uSkyTime * (0.35 + 0.5 * a) + c * 40.0) * 0.8;
    if (uStone.x > 0.04) up += (1.0 - go) * max(0.0, sin(uSkyTime * (0.5 + 0.4 * c) + seed.w * 90.0)) * 1.5 * step(0.55, c) * smoothstep(0.04, 0.12, uStone.x);
    float hit = max(uStone.y, 0.0);
    float gone = 1.0 - exp(-hit * (0.25 + 0.5 * c));
    up += gone * (30.0 + 190.0 * a);
    float h = landLod(p, max(0.4, along * 0.0375)).x; // (as fine as the plain's own mesh is there)
    at = vec3(p.x - uRoll.x + sign(side) * gone * 40.0 * c, h + up - uRoll.z - ${g(MOON_R)} * (1.0 - cos(th)), -along - gone * 60.0 * (b - 0.3));
    if (fract(seed.w * 91.3) < 0.09) {
      // one in eleven hangs in the air round us, wherever we are
      float far = 9.0 + 0.55 * max(along, 0.0), k = smoothstep(0.0, 1.0, uHang.x);
      vec3 air = vec3(sign(side) * (5.0 + 40.0 * abs(side)), (c - 0.5) * 34.0 + 2.2 * sin(uSkyTime * (0.12 + 0.12 * a) + b * 40.0) + gone * (30.0 + 120.0 * a), -far);
      at = mix(at, air, k);
      size = mix(size, (0.22 + 0.75 * b * b) * uStone.z * smoothstep(0.0, 20.0, along), k);
      go = max(go, 0.6 * k);
      up += uHang.y;
      hung = 60.0 * k; // (far from its place on the ground: it throws no shade there)
    }
    spin = min(go + gone, 1.0);
    turned = up * 0.45; // it turns as it rises: one on the ground lies still, however long the show has played
  }
  size *= 1.3; // (a scan fills less of its ball than the round stones did that these places were made for)
  // none may ever fill the picture, or stand before the man; before the logo they may
  size *= smoothstep(1.2, 5.0, length(at)) * besideHim(at, size);
  return Stone(at, size, p, up + hung, spin, turned);
}
`;
/** The boulders on the banks (seed: how far from the river, where along the way, radius, a number of its own). They hop on the beat before gravity lets them go. */
const GREAT = STONE_AT + /* glsl */ `
Stone stoneAt() {
  float a = fract(seed.w * 57.3), b = fract(seed.w * 713.9), c = fract(seed.w * 1931.7), out1 = sign(seed.x);
  float along = mod(seed.y * ${g(GREAT_FIELD)} - (uStone.w > 0.5 ? uRingRun : uRoll.y), ${g(GREAT_FIELD)}) - 24.0;
  float size = seed.z * uStone.z * fall(270.0, 380.0, along), up = 0.0, loose = 1.0, turned = uSkyTime * 0.22;
  vec3 at;
  vec2 p = uRoll.xy;
  if (uStone.w > 0.5) {
    up = 1e3;
    size *= 0.60;
    at = uFX * (seed.x + out1 * 6.0) + uFY * (size * 0.4 + 5.0 * c * (0.5 + 0.5 * sin(uSkyTime * (0.25 + 0.3 * a) + 40.0 * c)) - uStone.y) - uFZ * along;
  } else {
    p = vec2(riverX(uRoll.y + along) + seed.x, uRoll.y + along);
    float th = along / ${g(MOON_R)}, from = 0.26 + 0.40 * a, go = clamp((uStone.x - from) / 0.30, 0.0, 1.0);
    up = go * go * (5.0 + 17.0 * b) + go * 0.7 * sin(uSkyTime * (0.25 + 0.3 * c) + c * 40.0);
    up += (1.0 - go) * smoothstep(from - 0.14, from, uStone.x) * 4.0 * uPhase * (1.0 - uPhase) * size * 0.16; // a hop a beat
    turned = up * 0.09;
    float gone = 1.0 - exp(-max(uStone.y, 0.0) * (0.22 + 0.4 * c));
    up += gone * (30.0 + 150.0 * a);
    at = vec3(p.x - uRoll.x + out1 * gone * 34.0 * c, landLod(p, max(1.0, along * 0.0375)).x + 0.16 * size + up - uRoll.z - ${g(MOON_R)} * (1.0 - cos(th)), -along - gone * 50.0 * (b - 0.3));
    loose = min(go + gone, 1.0);
  }
  size *= besideHim(at, size);
  return Stone(at, size, p, up, loose, turned);
}
`;
/** A scanned stone, turned its own way. */
const STONE_VS = /* glsl */ `
varying vec3 vPos, vN, vRock;
varying vec2 vT;
varying vec2 vHot;
void main() {
  Stone s = stoneAt();
  vec3 h = vec3(fract(seed.w * 217.1), fract(seed.w * 431.7), fract(seed.w * 97.3)), ax = normalize(h - 0.5 + 1e-3);
  // it lies on its broad side, turned any way and a little tilted; loose, it tumbles from there about an axis of its own
  float an = s.turned * (0.25 + 0.9 * h.z), co = cos(an), si = sin(an), yaw = h.x * TAU, ti = 0.5 * (h.y - 0.5);
  mat3 lie = mat3(cos(yaw), 0.0, -sin(yaw), 0.0, 1.0, 0.0, sin(yaw), 0.0, cos(yaw)) * mat3(cos(ti), sin(ti), 0.0, -sin(ti), cos(ti), 0.0, 0.0, 0.0, 1.0);
  vec3 q0 = lie * position, n0 = lie * normal, q = q0 * co + cross(ax, q0) * si + ax * dot(ax, q0) * (1.0 - co);
  vN = n0 * co + cross(ax, n0) * si + ax * dot(ax, n0) * (1.0 - co);
  vPos = s.at + q * s.size;
  vRock = position * 2.0 + h * 30.0;
  vT = uv;
  vHot = vec2(s.loose, smoothstep(-0.05, 0.55, s.up / max(s.size, 1e-3) + q.y + 0.10)); // dark at its foot, where it lies in the soil
  gl_Position = s.size < 0.002 ? vec4(3.0, 3.0, 3.0, 1.0) : projectionMatrix * viewMatrix * vec4(vPos, 1.0);
}`;
/** The shade a stone throws on the plain, away from the planet's low light: a sheet on the ground that darkens what is there. position: across -1..1, along 0..1. */
const SHADE_VS = /* glsl */ `
uniform vec3 uKey;
uniform vec4 uGridK;
varying vec4 vS; // across, along, how dark, a number of its own
void main() {
  Stone s = stoneAt();
  vec2 to = vec2(uKey.x, -uKey.z); float len = length(to) + 1e-4, slant = len / max(uKey.y, 0.05);
  to /= len;
  float lift = min(s.up * slant, 60.0), reach = min(slant * 0.75, 4.0) * s.size;
  float back = lift - 0.9 * s.size + (reach + 1.8 * s.size) * position.y;
  vec2 m = s.map - to * back + vec2(to.y, -to.x) * position.x * s.size * 1.25, d = m - uRoll.xy;
  vec3 p = vec3(d.x, landLod(m, 0.4).x + 0.03 - uRoll.z - dot(d, d) * ${g(0.5 / MOON_R)}, -d.y);
  float dark = exp(-s.up * 0.16) * min(uGridK.w * 1.4, 1.0) * (1.0 - uStone.w) * smoothstep(-0.6, 0.6, shore(m)) * fall(90.0, 170.0, length(d));
  vS = vec4(position.xy, dark, seed.w * 90.0);
  vec4 c = projectionMatrix * viewMatrix * vec4(p, 1.0), near = projectionMatrix * viewMatrix * vec4(p * 0.982, 1.0); // before the ground it lies on
  gl_Position = s.size < 0.05 || dark < 0.01 || s.up > 40.0 || near.w < 0.1 ? vec4(3.0, 3.0, 3.0, 1.0) : vec4(c.xy, near.z / near.w * c.w, c.w);
}`;
const SHADE_FS = /* glsl */ `
varying vec4 vS;
void main() {
  float e = 0.5 * (n3(vec3(vS.xy * vec2(2.2, 3.0), vS.w)) - 0.5) + 0.25 * (n3(vec3(vS.xy * vec2(6.0, 8.0), vS.w)) - 0.5);
  float side = abs(vS.x) / mix(0.95, 0.55, vS.y);
  float k = fall(0.45, 0.95, side + e) * smoothstep(0.0, 0.14, vS.y) * fall(0.55, 1.0, vS.y + 0.6 * e);
  gl_FragColor = vec4(vec3(1.0 - 0.80 * k * vS.z * (1.0 - 0.45 * vS.y)), 1.0);
}`;

// Points of light drawn as streaks, from where each was a moment ago to where it is
const STREAK = /* glsl */ `
attribute vec4 seed;
uniform float uShutter;
varying vec4 vQ;
varying vec3 vCol;
void none() { gl_Position = vec4(3.0, 3.0, 3.0, 1.0); vQ = vec4(0.0, 0.0, 1.0, 0.0); vCol = vec3(0.0); }
void streak(vec3 now, vec3 old, float size, vec3 light) {
  none();
  mat4 m = projectionMatrix * viewMatrix;
  vec4 a = m * vec4(now, 1.0), b = m * vec4(old, 1.0);
  if (a.w < 0.4 || b.w < 0.4) return;
  float asp = uRes.x / uRes.y;
  vec2 pa = a.xy / a.w * vec2(asp, 1.0), pb = b.xy / b.w * vec2(asp, 1.0);
  if (abs(pa.x) > asp + 0.5 || abs(pa.y) > 1.5) return;
  vec2 d = pa - pb;
  float L = length(d);
  vec2 dir = L > 1e-5 ? d / L : vec2(1.0, 0.0);
  L = min(L, 0.8);
  float real = size * projectionMatrix[1][1] / a.w, r = clamp(real, 1.5 / uRes.y, 0.055);
  float k = min(1.0, real * real / (r * r)) * smoothstep(0.4, 2.0, a.w) / (1.0 + 260.0 * r * r);
  k /= 1.0 + 0.32 * L / r;
  vec2 q = position.xy * vec2(0.5 * L + 2.0 * r, 2.0 * r);
  vec2 p = pa - dir * 0.5 * L + dir * q.x + vec2(-dir.y, dir.x) * q.y;
  vQ = vec4(q, r, 0.5 * L);
  vCol = light * k;
  gl_Position = vec4(p.x / asp, p.y, a.z / a.w, 1.0);
}
`;
const STREAK_FS = /* glsl */ `
uniform float uNightDim;
varying vec4 vQ;
varying vec3 vCol;
void main() {
  float d = length(vec2(max(abs(vQ.x) - vQ.w, 0.0), vQ.y)) / vQ.z;
  gl_FragColor = vec4(vCol * exp(-1.8 * d * d) * uNightDim, 1.0);
}`;
/** The soil that runs off a boulder as it tears loose: grains that fall from its underside, slowly, as things fall here, until it is clean. */
const SHED_VS = STREAK.replace('attribute vec4 seed;', 'attribute vec4 grain;') + /* glsl */ `
void main() {
  Stone s = stoneAt();
  float run = smoothstep(0.1, 0.9, s.up) * fall(8.0, 24.0, s.up);
  if (uStone.w > 0.5 || s.size < 0.05 || run < 0.01) { none(); return; }
  float life = 1.5 + 1.7 * grain.x, age = fract(uSkyTime / life + grain.y) * life, was = max(age - 0.05, 0.0), an = grain.z * TAU, r = s.size * 0.8 * sqrt(max(grain.w, 0.0));
  vec3 from = s.at + vec3(cos(an) * r, -s.size * (0.62 - 0.35 * grain.w), sin(an) * r);
  vec3 now = from - vec3(0.0, 0.3 * age + 0.9 * age * age, 0.0), old = from - vec3(0.0, 0.3 * was + 0.9 * was * was, 0.0);
  if (now.y < s.at.y - s.up - 0.16 * s.size) { none(); return; } // it has reached the plain
  streak(now, old, 0.045 + 0.10 * grain.x * grain.x, mix(uColB, uColA, 0.20) * 0.42 * run * smoothstep(0.0, 0.12, age) * (1.0 - age / life) * (0.15 + 0.85 * clear(now)));
}`;
/** The dust that hangs in the air, the sand that streams up in the build, the silver rain: one box round the camera. */
const DUST_VS = /* glsl */ `
uniform vec4 uRoll;
uniform vec4 uDust; // hanging dust, sand going up, rain, speed (units a second)
uniform vec4 uFlow; // how far the sand has risen, how far the rain has fallen, the way drifted, 1 on the ring
uniform vec3 uFX, uFY, uFZ;
float tw(float x) { return floor(x * 20.0 + 0.5) / 20.0; } // the ways wrap at 100 boxes: twentieths of them repeat
void main() {
  float a = fract(seed.w * 57.3), b = fract(seed.w * 713.9), c = fract(seed.w * 1931.7);
  float kind = seed.w * 3.0;
  vec3 box = vec3(74.0, ${g(BOX_Y)}, ${g(BOX_Z)}), p, vel = vec3(0.0, 0.0, uDust.w);
  float light, size;
  vec3 col = mix(uColA, uColB, b);
  float drift = uFlow.z * tw(0.7 + 0.6 * c);
  if (kind < 1.4) {
    float here = clamp((uDust.x * 1.15 - a) * 8.0, 0.0, 1.0); // more dust: more grains, each fading in
    if (here <= 0.0) { none(); return; }
    p = seed.xyz * box;
    p.y += 1.7 * sin(uSkyTime * (0.16 + 0.22 * a) + 40.0 * b);
    p.x += 1.4 * sin(uSkyTime * (0.13 + 0.17 * c) + 90.0 * a);
    p.z += drift;
    vel *= 0.7 + 0.6 * c;
    float big = pow(max(c, 0.0), 3.4);
    size = 0.03 + 0.045 * a + 0.50 * big;
    light = (0.55 + 0.45 * sin(uSkyTime * (0.7 + 2.0 * a) + 60.0 * c)) * mix(1.1, 0.20, smoothstep(0.0, 0.3, big)) * here * (1.0 + 0.9 * uHit.y + uVocal);
  } else if (kind < 2.6) {
    float here = clamp((uDust.y * 1.15 - a) * 8.0, 0.0, 1.0);
    if (here <= 0.0) { none(); return; }
    float k = tw(0.5 + 1.2 * b);
    p = seed.xyz * box + vec3(0.0, uFlow.x * k, drift);
    vel += vec3(0.0, 30.0 * k * uDust.y * (0.3 + uBuild), 0.0);
    size = 0.028 + 0.05 * c * c;
    light = 1.5 * (0.35 + 0.65 * uBuild) * here;
  } else {
    if (uDust.z < 0.01) { none(); return; }
    p = seed.xyz * box + vec3(0.0, -uFlow.y * tw(0.8 + 0.4 * b), drift);
    vel += vec3(0.0, -9.0 * (0.8 + 0.4 * b), 0.0);
    size = 0.03;
    light = 0.9 * uDust.z * smoothstep(0.0, 0.3, a);
    col = silver();
  }
  p = mod(p, box);
  vec3 e = min(p, box - p) / box;                       // gone before the box's sides
  float fade = smoothstep(0.0, 0.08, min(e.x, min(e.y, e.z)));
  p -= box * vec3(0.5, 0.5, 1.0) - vec3(0.0, 0.0, 6.0);
  vec3 old = p - vel * uShutter;
  if (uFlow.w > 0.5) { p = uFX * p.x + uFY * (p.y * 0.5 + 9.0) + uFZ * p.z; old = uFX * old.x + uFY * (old.y * 0.5 + 9.0) + uFZ * old.z; }
  else { float low = p.y + uRoll.z; fade *= smoothstep(0.0, 1.2, low); }
  streak(p, old, size, col * light * fade * (0.15 + 0.85 * clear(p)));
}`;
/** The river in the air: drops along its whole length that rise at the hit, and the drops of the column. */
const COLUMN = /* glsl */ `
uniform vec3 uFoot, uEntry, uAlong; // where the column leaves the ground, where it meets the ring, the way it runs there
uniform vec4 uFlood;                // beats since the hit, how much of it is drawn, the ring's width where it meets it
vec3 course(float q) {
  float far = length(uEntry - uFoot);
  vec3 a = uFoot, b = uFoot + vec3(0.03, 0.30, -0.10) * far, c = uEntry - uAlong * far * 0.55, d = uEntry;
  float t = q * q * (0.35 + 0.65 * q), s = 1.0 - t;                 // slow near us, where it is large
  return a * s * s * s + b * 3.0 * s * s * t + c * 3.0 * s * t * t + d * t * t * t;
}
// what torn, falling water mirrors: the planet as one soft light, and the deep sky (many sheets lie over each other here)
vec3 glimpse(vec3 rd, vec3 toBall, vec3 dark, vec3 light) { return mix(dark, light, smoothstep(0.55, 1.0, dot(rd, toBall))); }
float headAt(float b) { return 1.12 * (1.0 - pow(clamp(1.0 - b / 3.4, 0.0, 1.0), 2.2)); }
float tailAt(float b) { float x = clamp((b - 4.5) / 7.0, 0.0, 1.0); return x * x; }
float wideAt(float q) { return mix(5.6, uFlood.z, pow(max(q, 0.0), 4.0)) * (1.0 - 0.22 * exp(-(q - 0.35) * (q - 0.35) * 14.0)); }
`;
const SPRAY_VS = /* glsl */ `
uniform vec4 uRoll;
uniform vec2 uJet; // beats into the bar (0..4), the fountains' strength
void main() {
  float b = uFlood.x;
  float a = fract(seed.w * 57.3), c = fract(seed.w * 713.9), k = fract(seed.w * 1931.7);
  vec3 col = mix(silver(), mix(uColB, uColA, 0.4), a * 0.7);
  if (uFlood.y < 0.01) {
    if (seed.w > 0.63 || uJet.y < 0.01) { none(); return; }
    // a pair stands at every JET units of the way; pair n leaps on beat n of the bar, and falls slowly, as things fall here.
    // A drop keeps to its pair until that has gone by under us; then it goes to the one farthest ahead, where none is seen
    float next = floor(uRoll.y / ${g(JET)}) + 1.0, n = next + mod(floor(seed.y * ${g(JET_SETS)}) - next, ${g(JET_SETS)}), z = n * ${g(JET)}, along = z - uRoll.y;
    float age = mod(uJet.x - mod(n, 4.0), 4.0) - 0.35 * k * k;
    // thrown harder, it is also drawn down harder: the fastest is on the ground again before its next leap
    float force = 0.6 + 0.4 * uJet.y, pull = 1.9 * max(force, 1.0), v = (2.6 + 4.2 * c) * force, high = v * age - pull * age * age;
    if (age < 0.0 || high < 0.0) { none(); return; }
    float side = seed.x < 0.5 ? -1.0 : 1.0, th = seed.z * TAU, out1 = 0.22 * a + (0.12 + 0.50 * a * a) * age;
    vec3 at = vec3(riverX(z) + side * (riverW(z) + 0.7) - uRoll.x, 0.35 - uRoll.z - along * along * ${g(0.5 / MOON_R)}, -along);
    float was = max(age - 0.05, 0.0);
    vec3 now = at + vec3(cos(th) * out1, high, sin(th) * out1), old = at + vec3(cos(th) * out1, v * was - pull * was * was, sin(th) * out1);
    streak(now, old, 0.022 + 0.034 * a * a, col * 1.05 * min(uJet.y, 1.0) * exp(-age * 0.45) * smoothstep(0.02, 0.40, age) * (0.30 + 0.70 * smoothstep(0.0, 1.6, high)) * fall(${g(JET * 5)}, ${g(JET * 6.6)}, along) * smoothstep(5.0, 16.0, along) * (0.2 + 0.8 * clear(now)));
    return;
  }
  if (seed.w < 0.42) {
    // the whole river leaves its bed
    float along = 1.0 + 150.0 * seed.y * seed.y, z = uRoll.y + along;
    float lag = 0.15 + along * 0.004 + 0.9 * k * k, age = b - lag;
    if (age < 0.0) { none(); return; }
    float v = 7.0 + 24.0 * c, wob = age - 0.05;
    float side = (seed.x * 2.0 - 1.0) * riverW(z);
    vec3 at = vec3(riverX(z) + side - uRoll.x, -uRoll.z - along * along * ${g(0.5 / MOON_R)}, -along);
    vec3 now = at + vec3(side * 0.10 * age, v * age + 2.2 * age * age, -age * 6.0 * a), old = at + vec3(side * 0.10 * wob, v * wob + 2.2 * wob * wob, -wob * 6.0 * a);
    streak(now, old, 0.035 + 0.09 * a * a, col * 0.50 * exp(-age * 0.42) * smoothstep(0.0, 0.1, age) * uFlood.y * (0.25 + 0.75 * clear(now)));
    return;
  }
  // the column: drops that climb it, thrown out a little round it
  float run = fract(seed.x + b * (0.10 + 0.08 * c)), q = run * 1.02;
  if (q > headAt(b) || q < tailAt(b)) { none(); return; }
  float dq = 0.010, wide = wideAt(q);
  vec3 now = course(q), old = course(max(q - dq, 0.0)), dir = normalize(now - old + vec3(0.0, 1e-4, 0.0));
  vec3 x = normalize(cross(dir, vec3(0.2, 0.1, 1.0))), y = cross(dir, x);
  float an = seed.y * TAU + q * 9.0 - b * 1.4, r = wide * (0.35 + 1.15 * pow(max(seed.z, 0.0), 1.6));
  vec3 off = (x * cos(an) + y * sin(an)) * r;
  float dist = length(now);
  streak(now + off, old + off * 0.995, (0.03 + 0.05 * a) * (1.0 + dist * 0.016), col * 0.55 * uFlood.y);
}`;
/** The column itself: sheets of water wound round each other. */
const SHEET_VS = /* glsl */ `
attribute vec4 seed; // which sheet
varying vec3 vPos, vN;
varying vec4 vS;     // along, across, which, light
void main() {
  float q = position.x * 1.02, v = position.y, b = uFlood.x;
  vec3 now = course(q), nx = course(min(q + 0.004, 1.03)), dir = normalize(nx - now + vec3(0.0, 1e-4, 0.0));
  vec3 x = normalize(cross(dir, vec3(0.2, 0.1, 1.0))), y = cross(dir, x);
  float wide = wideAt(q), an = seed.x * TAU + q * (6.0 + 5.0 * seed.y) - b * (0.7 + 0.5 * seed.z);
  float r = wide * (0.15 + 0.55 * seed.w) * (1.0 + 0.25 * sin(q * 40.0 - b * 5.0 + seed.x * 30.0));
  float a2 = an + v * (0.9 + 0.5 * seed.y);
  vec3 rad = x * cos(a2) + y * sin(a2);
  vec3 p = now + (x * cos(an) + y * sin(an)) * r + rad * wide * 0.62 - (x * cos(an) + y * sin(an)) * wide * 0.3;
  vPos = p;
  vN = rad;
  vS = vec4(q, v, seed.x * 40.0, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SHEET_FS = /* glsl */ `
varying vec3 vPos, vN;
varying vec4 vS;
void main() {
  float b = uFlood.x, q = vS.x;
  float a = n3(vec3(q * 34.0 - b * 3.2, vS.y * 2.2, vS.z)), c = n3(vec3(q * 90.0 - b * 8.0, vS.y * 6.0, vS.z + 5.0));
  float torn = a * 0.65 + c * 0.35;
  float body = smoothstep(0.34, 0.70, torn + 0.30 * (1.0 - vS.y * vS.y) - 0.10);
  if (body < 0.01) discard;
  float ends = fall(headAt(b) - 0.10, headAt(b), q + 0.10 * (torn - 0.5)) * smoothstep(tailAt(b) - 0.02, tailAt(b) + 0.08, q + 0.08 * (torn - 0.5)) * fall(0.97, 1.02, q);
  float alpha = body * ends * uFlood.y * 0.75;
  if (alpha < 0.012) discard;
  vec3 V = normalize(vPos), n = normalize(vN + 0.9 * (vec3(a, c, n3(vec3(q * 60.0, vS.y * 4.0, b))) - 0.5));
  if (dot(n, V) > 0.0) n = -n;
  float fres = 0.35 + 0.65 * pow(1.0 - sat(dot(-V, n)), 2.0);
  vec3 col = glimpse(reflect(V, n), normalize(uPlanet.xyz), deep() * 0.05, mix(uColB, uColA, 0.3) * 0.55 * uBall.x) * fres * 1.4;
  float bright = smoothstep(0.54, 0.84, torn);
  col += silver() * 1.05 * bright * bright + mix(deep(), uColB, 0.6) * 0.09;
  col += silver() * exp(-abs(q - headAt(b)) * 30.0) * 0.8;
  gl_FragColor = vec4(col * alpha * (1.0 - uHit.w), alpha);
}`;

/** The river as it leaves its bed: walls of water that rise along its whole length, lean outward, let go and are gone. */
const WALL_VS = /* glsl */ `
attribute vec4 seed; // x: which bank
uniform vec4 uRoll;
varying vec3 vPos, vN;
varying vec4 vS;     // along, up, share of its height, its age in beats
varying float vClear;
void main() {
  float a = position.x, v = position.y * 0.5 + 0.5, b = uFlood.x;
  float along = -6.0 + 300.0 * a * a, side = seed.x < 0.5 ? -1.0 : 1.0, z = uRoll.y + along;
  float age = max(b - 0.05 - 0.0035 * max(along, 0.0), 0.0);  // it tears loose at our feet first, and runs to the horizon in a beat
  float crest = 0.65 * n3(vec3(z * ${w(0.12)}, seed.w * 40.0, 3.0)) + 0.35 * n3(vec3(z * ${w(0.5)}, seed.w * 90.0, 7.0));
  float tall = (30.0 + 26.0 * seed.y) * (1.0 - exp(-age * 0.85)) * (0.35 + 1.05 * crest), loose = max(age - 1.5, 0.0);
  float y = 4.0 * loose * loose + tall * v;
  float lean = 0.34 + 0.30 * seed.z;
  vec3 p = vec3(riverX(z) + side * (riverW(z) * (0.7 + 0.25 * seed.y) + lean * y + 0.006 * y * y) - uRoll.x, y - uRoll.z - along * along * ${g(0.5 / MOON_R)}, -along - loose * loose * 3.0 * (0.4 + v));
  vPos = p;
  vN = normalize(vec3(-side, lean, 0.15));
  vS = vec4(z, y, v, age);
  vClear = clear(p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const WALL_FS = /* glsl */ `
varying vec3 vPos, vN;
varying vec4 vS;
varying float vClear;
void main() {
  float b = uFlood.x, age = vS.w;
  float rise = vS.y - b * 9.0;
  float show = smoothstep(0.0, 0.12, age) * uFlood.y * 0.8 * smoothstep(3.0, 11.0, length(vPos)) * (0.10 + 0.90 * vClear);
  if (show < 0.01 || age > 5.7) discard;                 // before anything that costs
  float a = n3(vec3(vS.x * ${w(0.42)}, rise * 0.13, 1.0)), c = n3(vec3(vS.x * ${w(1.7)}, rise * 0.42, 5.0));
  if (a * 0.5 + c * 0.32 + 0.18 + 0.34 * (1.0 - vS.z) - 0.04 < 0.37) discard; // no water here, whatever the finest noise says
  float e = n3(vec3(vS.x * ${w(5)}, rise * 1.1, 9.0));
  float torn = a * 0.5 + c * 0.32 + e * 0.18;
  float body = smoothstep(0.36, 0.72, torn + 0.34 * (1.0 - vS.z) - 0.04);
  float crest = smoothstep(0.56, 0.86, torn);
  float alpha = show * body * (0.55 + 0.45 * crest) * fall(0.70, 1.0, vS.z + 0.30 * (torn - 0.5)) * fall(2.4, 5.0, age + 1.2 * (torn - 0.5));
  if (alpha < 0.012) discard;
  vec3 V = normalize(vPos), n = normalize(vN + 0.9 * (vec3(a, c, e) - 0.5));
  if (dot(n, V) > 0.0) n = -n;
  float fres = 0.30 + 0.70 * pow(1.0 - sat(dot(-V, n)), 2.0);
  vec3 col = glimpse(reflect(V, n), normalize(uPlanet.xyz), deep() * 0.05, mix(uColB, uColA, 0.3) * 0.55 * uBall.x) * fres * 1.3;
  col += silver() * 1.15 * crest * crest + mix(deep(), uColB, 0.6) * 0.10 * (1.0 - crest);
  col += silver() * smoothstep(0.55, 0.95, vS.z) * 0.22 * (0.3 + crest); // the top catches the light
  gl_FragColor = vec4(col * alpha * (1.0 - uHit.w), alpha);
}`;

// ---- The scene ----

/** A small seeded random source, so the world is the same every night. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** `n` copies of a geometry, each with four seeds 0..1. */
function many(geo: THREE.BufferGeometry, n: number, seed: number): THREE.InstancedBufferGeometry {
  const r = rng(seed), d = new Float32Array(n * 4), out = new THREE.InstancedBufferGeometry();
  for (let i = 0; i < d.length; i++) d[i] = r();
  out.index = geo.index;
  Object.keys(geo.attributes).forEach(function (k) { out.setAttribute(k, geo.attributes[k]); });
  out.setAttribute('seed', new THREE.InstancedBufferAttribute(d, 4));
  out.instanceCount = n;
  return out;
}
/** One copy of a geometry at every seed (the geometry may come later: a scan still on its way). */
function at(seeds: number[][], geo?: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const out = new THREE.InstancedBufferGeometry();
  if (geo) { out.index = geo.index; Object.keys(geo.attributes).forEach(function (k) { out.setAttribute(k, geo.attributes[k]); }); }
  out.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(([] as number[]).concat(...seeds)), 4));
  out.instanceCount = seeds.length;
  return out;
}
/** The loose stones' seeds: those one sees as stones (the large ones, and those that will hang round us), and the specks. */
export function looseSeeds(): { seen: number[][]; specks: number[][] } {
  const r = rng(7), seen: number[][] = [], specks: number[][] = [], fract = function (x: number): number { return x - Math.floor(x); };
  for (let i = 0; i < 1500; i++) {
    const s = [r(), r(), r(), r()], w = Math.fround(s[3]);
    (fract(w * 91.3) < 0.09 || Math.pow(fract(w * 713.9), 9) > 0.18 ? seen : specks).push(s);
  }
  return { seen, specks };
}
/** The boulders: how far from the river's middle (its sign: which bank), where along the way (0..1), radius, a number of its own. */
export function greatSeeds(): number[][] {
  const r = rng(29), out: number[][] = [], n = 30;
  for (let i = 0; i < n; i++) {
    const size = 1.5 + 3.6 * Math.pow(r(), 1.7), far = 16 + size * 1.6 + 46 * Math.pow(r(), 1.4);
    out.push([(i % 2 ? 1 : -1) * far, (i + 0.15 + 0.7 * r()) / n, size, r()]);
  }
  return out;
}
/** The moon's mesh: rings round the point under the camera, close together near it. position = (arc, direction, step). */
function moonGeometry(rings: number, sides: number): THREE.BufferGeometry {
  const pos = new Float32Array((rings * sides + 1) * 3), idx: number[] = [];
  const far = MOON_R * 1.5, near = 0.5, k = Math.log(far / near) / (rings - 1);
  pos[2] = near;
  for (let i = 0; i < rings; i++) {
    const s = near * Math.exp(k * i), unit = Math.max(s * k, s * 2 * Math.PI / sides);
    for (let j = 0; j < sides; j++) {
      const o = (1 + i * sides + j) * 3;
      pos[o] = s; pos[o + 1] = (j + (i % 2) * 0.5) / sides * 2 * Math.PI; pos[o + 2] = unit;
    }
  }
  for (let j = 0; j < sides; j++) idx.push(0, 1 + j, 1 + (j + 1) % sides);
  for (let i = 0; i + 1 < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const a = 1 + i * sides + j, b = 1 + i * sides + (j + 1) % sides, c = a + sides, d = b + sides;
      if (i % 2) idx.push(a, d, b, a, c, d); else idx.push(a, c, b, b, c, d);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setIndex(idx);
  return out;
}
/** Grains of soil that run off each boulder. */
const SHED = 90;
/** A long strip: position = (0..1 along, -1..1 across). */
function strip(along: number, across: number): THREE.BufferGeometry {
  const out = new THREE.PlaneGeometry(1, 2, along, across);
  out.translate(0.5, 0, 0);
  return out;
}
function noiseTexture(): THREE.Data3DTexture {
  const n = 64, d = new Uint8Array(n * n * n), r = rng(0x51a7);
  for (let i = 0; i < d.length; i++) d[i] = Math.floor(r() * 256);
  const t = new THREE.Data3DTexture(d, n, n, n);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const V3 = THREE.Vector3;

export class ChillwavePlanet implements Scene {
  name = 'Chillwave Planet';
  kind = 'break' as const;
  bloom = 0.8;
  /** How much of the page's colour split it takes: its stars are points, which the whole split tears in three. */
  split = 0.3;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.12, 7000);
  /** It tells its own story, and its drop is its own bang. */
  story = { drop: 'own' as const };
  // Its own exit and entrance: night falls, the planet rises. A plain hand-over goes under both. On a drop (a mix on the
  // decks) it is there at once, with its own hit.
  moves: Moves = {
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 16, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 4, under: 'fade' } },
  };
  /** What is shown now: the chapter's target and what is left of the way to it. */
  look: Look = lookOf(STORY_AT_REST, 0);
  uniforms: Record<string, THREE.IUniform>;

  private held: Look = Object.assign({}, this.look); // what was shown when the last change began
  private gone = 1e9;      // beats since the last change of chapter or phrase
  private over = 1;        // beats that change is drawn out over
  private fresh = true;    // the next frame is this visit's first
  private told: Story = Object.assign({}, STORY_AT_REST); // the story as this show tells it: a DJ's loop does not run it back
  private sunk = 0; private tucked = 0; // how far the word is down in the groove, and behind the planet in the peak
  private place = 0;       // where in its chapter the music was, a frame ago
  private lastVariant = 0;
  private lastT = 0;
  private roll = 0;        // the way rolled over the moon
  private side = 0;        // where across it we are
  private run = 0;         // the way the water has run
  private rise = 0; private fall = 0; private drift = 0; private ringRun = 0; private turned = 0; private tumble = 0;
  private spin = 0;
  private hit = 99;        // beats since the drop's hit
  private feet = 0;        // where along the way the man stands in the outro
  private stands = 0;      // how much of him is there
  private back = 1;        // the stones' size as they come back after a drop
  private poured = 0;      // how much of the river in the air is drawn
  private calm = 1;        // how far the fountains are back after it
  private star = 9; private starSeed = 0;
  private sheen = 0;
  private aspect = 16 / 9;
  private baker: THREE.Scene;
  private bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private ground: THREE.WebGLRenderTarget;
  private baked = false;
  private listening = false;
  private sign: THREE.Mesh; private halo: THREE.Mesh;
  private stock = new Stock('chillwave-planet'); // live/chillwave-planet/
  private stones: THREE.Object3D[] = []; private shades: THREE.Object3D[] = []; // (the shades: what is only on the plain)
  private rocks: THREE.Mesh[] = []; private man = new THREE.Group(); private watcher = new THREE.Group();
  /** Its hint over another scene (hints.ts). */
  hint!: ChillwaveHint;
  private spray: THREE.Mesh; private sheets: THREE.Mesh; private walls: THREE.Mesh; private moon: THREE.Mesh;

  constructor(private getRenderer: () => THREE.WebGLRenderer | null = function () { return pageRenderer; }) {
    this.ground = new THREE.WebGLRenderTarget(BAKE, BAKE, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
    const v3 = function (): THREE.IUniform { return { value: new V3() }; }, v4 = function (): THREE.IUniform { return { value: new THREE.Vector4() }; }, f1 = function (): THREE.IUniform { return { value: 0 }; };
    const u = this.uniforms = {
      uNoise: { value: noiseTexture() }, uGround: { value: this.ground.texture },
      uPlanet: v4(), uPole: v3(), uE1: v3(), uE2: v3(), uPoleB: v3(), uE1B: v3(), uE2B: v3(), uRing: v4(), uRingB: v4(), uSun: v3(), uAir: v4(), uBall: v4(), uHit: v4(), uBang: v4(), uMoonlet: v4(),
      uStarAt: { value: new THREE.Vector2() }, uPx: f1(), uSkyTime: f1(),
      uSignAt: v3(), uSignX: v3(), uSignY: v3(), uSignZ: v3(), uSign: v4(), uTuck: v4(),
      uRoll: v4(), uWater: v4(), uGridK: v4(), uKey: v3(), uR: v3(), uUp: v3(), uF: v3(),
      uSignBox: v4(), uSignShade: f1(), uHang: { value: new THREE.Vector2() }, uStone: v4(), uFX: v3(), uFY: v3(), uFZ: v3(), uRingRun: f1(), uShutter: f1(), uNightDim: f1(), uDust: v4(), uFlow: v4(),
      uManAt: v4(), uFeet: { value: new THREE.Vector2() }, uLimbs: v4(), uArms: { value: new THREE.Vector2() },
      uSoil: { value: this.stock.picture('soil.webp', { repeat: true }) }, uSoilN: { value: this.stock.picture('soil-n.webp', { repeat: true }) },
      uJet: { value: new THREE.Vector2() }, uFoot: v3(), uEntry: v3(), uAlong: v3(), uFlood: v4(),
    } as Record<string, THREE.IUniform>;
    const all = Object.assign({}, U, u);
    const material = function (vs: string, fs: string, more: THREE.ShaderMaterialParameters): THREE.ShaderMaterial {
      return new THREE.ShaderMaterial(Object.assign({ uniforms: all, vertexShader: GLSL_COMMON + vs, fragmentShader: GLSL_COMMON + fs }, more));
    };
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false; m.renderOrder = order;
      this.scene.add(m);
      return m;
    };
    const glow: THREE.ShaderMaterialParameters = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    const quad = new THREE.PlaneGeometry(2, 2);
    this.moon = add(moonGeometry(230, 480), material(NOISE + LAND + MOON_VS, NOISE + LAND + SKY + SIGN + MOON_FS, { side: THREE.DoubleSide }), 1);
    this.stand(all, add);
    this.sign = add(logoGeometry({ depth: 0.55, bevel: 0.05 }), material(SIGN_VS, NOISE + SKY + SIGN + SIGN_FS, {}), 0);
    add(quad, material(SKY_VS, NOISE + SKY + SKY_FS, { depthWrite: false }), 5); // after the solid things: what they hide costs nothing
    this.halo = add(new THREE.PlaneGeometry(1.6 * LOGO_WIDTH, 0.8 * LOGO_WIDTH), material('varying vec2 vUv; varying vec3 vPos; void main() { vUv = uv; vPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      FALL + 'float sat(float x) { return clamp(x, 0.0, 1.0); } vec2 sat2(vec2 x) { return clamp(x, 0.0, 1.0); }' + SIGN + HALO_FS, glow), 11);
    const water: THREE.ShaderMaterialParameters = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    const banks = many(strip(200, 24), 4, 77), bank = banks.getAttribute('seed') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < 4; i++) bank.setX(i, i % 2); // two on each bank
    this.walls = add(banks, material(NOISE + LAND + LIT + COLUMN + WALL_VS, NOISE + SKY + COLUMN + WALL_FS, water), 9);
    this.sheets = add(many(strip(220, 14), 7, 21), material(NOISE + LIT + COLUMN + SHEET_VS, NOISE + SKY + COLUMN + SHEET_FS, water), 10);
    this.spray = add(many(quad, 26000, 33), material(NOISE + LAND + LIT + STREAK + COLUMN + SPRAY_VS, STREAK_FS, glow), 12);
    add(many(quad, 12000, 55), material(LIT + STREAK + DUST_VS, STREAK_FS, glow), 13);
    this.baker = new THREE.Scene();
    const bq = new THREE.Mesh(quad, new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BAKE_FS, depthTest: false, depthWrite: false }));
    bq.frustumCulled = false;
    this.baker.add(bq);
  }

  /** The real things: the stones on the plain and on the ring, the boulders, the shade they throw, the two rocks that pass close by, the man. */
  private stand(all: Record<string, THREE.IUniform>, add: (geo: THREE.BufferGeometry, mat: THREE.Material, order: number) => THREE.Mesh): void {
    const stock = this.stock;
    const made = function (vs: string, fs: string, own: Record<string, THREE.IUniform>, how: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
      return new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, all, own), vertexShader: GLSL_COMMON + inside(vs), fragmentShader: GLSL_COMMON + inside(fs) }, how));
    };
    const face = function (name: string): Record<string, THREE.IUniform> { return { uSkin: { value: stock.picture(name + '.webp') }, uSkinN: { value: stock.picture(name + '-n.webp') } }; };
    const packs: Record<string, Array<(p: Packed) => void>> = {}; // (each file is unpacked once, for all that is taken out of it)
    const scan = function (g: THREE.BufferGeometry, file: string, name: string, more?: (p: Packed) => void): THREE.BufferGeometry {
      if (!packs[file]) { const all: Array<(p: Packed) => void> = packs[file] = []; stock.model(file, function (p) { for (const take of all) take(p); }); }
      packs[file].push(function (p) { p.into(g, name); if (more) more(p); });
      return g;
    };
    const worn = function (name: string): THREE.BufferGeometry { const g = new THREE.BufferGeometry(); return scan(g, 'suit.bin.gz', name, function (p) { g.setAttribute('limb', new THREE.BufferAttribute(p.numbers(name + '.w') as Uint8Array, 1)); }); };
    const loose = looseSeeds(), great = greatSeeds();
    // the specks take the lightest mesh of a scan, what one sees as a stone the middle one, a boulder the whole
    const share = function (seeds: number[][], k: number, n: number): number[][] { return seeds.filter(function (_, i) { return i % n === k; }); };
    SCANS.forEach((name, k) => {
      const own = face('rock' + name), stone = made(NOISE + LAND + LIT + LOOSE + STONE_VS, NOISE + LIT_FS + SURFACE + ROCK_FS, own), g = GREAT_SCANS.indexOf(name);
      this.stones.push(add(scan(at(share(loose.specks, k, SCANS.length)), 'rocks.bin.gz', 'r' + name + 'c'), stone, 0), add(scan(at(share(loose.seen, k, SCANS.length)), 'rocks.bin.gz', 'r' + name + 'b'), stone, 0));
      if (g >= 0) this.stones.push(add(scan(at(share(great, g, GREAT_SCANS.length)), 'rocks.bin.gz', 'r' + name + 'a'), made(NOISE + LAND + LIT + GREAT + STONE_VS, NOISE + LIT_FS + SURFACE + ROCK_FS, own), 0));
    });
    // (not `transparent`: three would draw them after the sky, and where a sheet stands out over the horizon it would darken that)
    const dark: THREE.ShaderMaterialParameters = { depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor };
    const sheet = function (n: number, m: number): THREE.BufferGeometry { const q = new THREE.PlaneGeometry(2, 1, n, m); q.translate(0, 0.5, 0); return q; };
    this.shades.push(add(at(loose.seen, sheet(2, 5)), made(NOISE + LAND + LIT + LOOSE + SHADE_VS, NOISE + SHADE_FS, {}, dark), 2), add(at(great, sheet(6, 14)), made(NOISE + LAND + LIT + GREAT + SHADE_VS, NOISE + SHADE_FS, {}, dark), 2));
    const r = rng(91), grain: number[] = [], shed = at(([] as number[][]).concat(...great.map(function (s) { return Array.from({ length: SHED }, function () { return s; }); })), new THREE.PlaneGeometry(2, 2));
    for (let i = 0; i < great.length * SHED * 4; i++) grain.push(r());
    shed.setAttribute('grain', new THREE.InstancedBufferAttribute(new Float32Array(grain), 4));
    this.shades.push(add(shed, made(NOISE + LAND + LIT + GREAT + SHED_VS, STREAK_FS, {}, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 12));
    for (const name of ['05', '02']) this.rocks.push(add(scan(new THREE.BufferGeometry(), 'rocks.bin.gz', 'r' + name + 'd'), made(NEAR_VS, NOISE + LIT_FS + SURFACE + NEAR_ROCK_FS, face('rock' + name)), 0));
    const suit = worn('suit'), visor = worn('visor'), dress = face('suit'), mirror = NOISE + SKY + SIGN + 'vec3 unit(vec3 v) { return v / max(length(v), 1e-6); }' + VISOR_FS, both = { side: THREE.DoubleSide };
    const still = { uLimbs: { value: new THREE.Vector4(0.02, -0.05, 0.06, 0.02) }, uArms: { value: new THREE.Vector2(-0.45, -0.32) } };
    this.man.add(add(suit, made(MAN_VS, NOISE + LIT_FS + SURFACE + MAN_FS, dress, both), 0), add(visor, made(MAN_VS, mirror, {}, both), 0));
    this.watcher.add(add(suit, made(NOISE + LAND + STANDS_VS, NOISE + LIT_FS + SURFACE + MAN_FS, Object.assign({}, dress, still), both), 0), add(visor, made(NOISE + LAND + STANDS_VS, mirror, still, both), 0));
    this.scene.add(this.man, this.watcher);
    this.hint = new ChillwaveHint({ suit, visor, dress }, ['05', '02'].map((name, i) => ({ shape: this.rocks[i].geometry, face: face('rock' + name) })), { uSkin: all.uSoil, uSkinN: all.uSoilN });
  }

  /** The files it is made of (live/chillwave-planet/). */
  load(): Promise<void> { return this.stock.load(); }

  /** The graphs it renders by itself (the ground's baking): the page's warm-up compiles and checks them too. */
  passScenes(): THREE.Object3D[] { return [this.baker]; }

  enter(): void { this.fresh = true; }

  resize(w: number, h: number): void { this.aspect = w / h; this.camera.aspect = this.aspect; }

  /** The ground is baked once, on the first frame; again when the GPU gives its context back (its pictures are gone then). */
  private bake(): void {
    const r = this.getRenderer();
    if (this.baked || !r) return;
    if (!this.listening && r.domElement) {
      this.listening = true;
      r.domElement.addEventListener('webglcontextrestored', () => { this.baked = false; });
    }
    this.baked = true;
    const was = r.getRenderTarget();
    r.setRenderTarget(this.ground);
    r.render(this.baker, this.bakeCam);
    r.setRenderTarget(was);
  }

  update(f: Frame): void {
    this.bake();
    this.step(f);
  }

  /** The scene's own state and every uniform, from one frame. */
  step(f: Frame): void {
    const a = f.audio, s = f.story || STORY_AT_REST, u = this.uniforms;
    const beats = Math.max(0, f.dt) * Math.max(0, a.bpm) / 60, dt = Math.max(0, f.dt);
    const L = this.look, was = this.told;
    // A visit begins with enter(), and also when the page comes back to this show after leaving it undrawn for a while
    // (its clock has run on, or starts again): nobody saw where it stood, so it shows what a fresh show would
    if (Math.abs(f.t - this.lastT - dt) > AWAY) this.fresh = true;
    const first = this.fresh;
    this.lastT = f.t;

    // ---- The story as we tell it ----
    // A DJ loops the last beats of a build, or a bar of the drop: the picture then waits (or plays on), it does not run
    // back. A jump of more than four bars is a search for another place: we go there.
    const same = !this.fresh && s.chapter === was.chapter && s.drops === was.drops;
    const step = s.beatsIn - this.place - beats;             // how far the music's place in the chapter jumped
    const sought = same && (step > 2 || step < -LOOP);
    // back a little: from then on our place stays ahead of the music's by the beats that were looped, until the chapter
    // changes or a search (only the drop's unfolding reads it: a river that is in the air is not poured back)
    const loop = same && !sought && s.beatsIn < was.beatsIn;
    this.place = s.beatsIn;
    const now: Story = Object.assign({}, s);
    if (loop) {
      now.p = Math.max(s.p, was.p);
      now.beatsIn = was.beatsIn + beats;
      if (s.toDrop !== null && was.toDrop !== null) now.toDrop = Math.min(s.toDrop, was.toDrop);
    }
    this.told = now;
    const to = lookOf(now, f.variant);
    // (what comes round in a long chapter keeps the music's own count, not ours, which stays ahead of it after a loop: the word goes away on
    // the phrase, whatever the DJ did before. In a loop it follows that count back and forth no faster than it goes by itself)
    const mine = s.chapter === 'groove' ? sinks(s) : 0, behind = s.chapter === 'peak' ? tucks(s) : 0, most = 0.2 * beats;
    if (this.fresh || !same || sought) { this.sunk = mine; this.tucked = behind; }
    else { this.sunk += Math.max(-most, Math.min(most, mine - this.sunk)); this.tucked += Math.max(-most, Math.min(most, behind - this.tucked)); }
    to.sink = this.sunk; to.tuck = this.tucked;

    // ---- Where we are: from what was shown when the last change began, to the target; always between the two ----
    if (this.fresh) {
      this.fresh = false;
      this.gone = 1e9; this.over = 1;
      KEYS.forEach((k) => { this.held[k] = L[k] = to[k]; });
      this.roll = 0; this.side = riverX(0); this.run = this.rise = this.fall = this.drift = this.ringRun = this.turned = this.tumble = 0; this.spin = 0.6;
      this.hit = 99;
      this.star = 9; this.starSeed = 0; this.back = 1; this.poured = 0; this.calm = 1;
    } else {
      const turn = f.variant !== this.lastVariant && (s.chapter === 'groove' || s.chapter === 'peak');
      if (!same || turn || sought) {
        Object.assign(this.held, L);
        this.gone = 0; this.over = !same ? (s.beatsIn > 2 ? Math.min(CUE, GLIDE[s.chapter]) : GLIDE[s.chapter]) : sought ? SEEK : TURN;
      } else this.gone += beats;
      const w = left(this.gone / this.over);
      KEYS.forEach((k) => { L[k] = to[k] + (this.held[k] - to[k]) * w; });
      if (f.variant !== this.lastVariant && this.star >= 1) { this.star = 0; this.starSeed = (this.starSeed + 1.618) % 97; } else this.star = Math.min(9, this.star + beats / 7);
    }
    this.lastVariant = f.variant;
    this.hit = s.chapter === 'drop' ? Math.max(0, now.beatsIn) : Math.min(99, this.hit + beats);

    const night = nightOf(f, L.wake), day = 1 - night, pulse = a.beat * a.intensity;
    // ---- Ways and turns: they add up, and wrap where every reader of them repeats ----
    const push = (1 - Math.pow(1 - a.beatPhase, 3) - a.beatPhase) * Math.min(1, a.intensity); // a shove on the beat
    const way = L.speed * beats;
    this.roll = (this.roll + way * (1 - L.surf)) % ROLL_WRAP;
    this.ringRun = (this.ringRun + way) % RING_RUN;
    // the ring's own turn: under us it comes toward us, as its stones do; seen from the ground it runs the way the river ran up
    const round = 0.35 * (1 - L.surf) - L.way * L.surf;
    this.turned = (this.turned + way * round + RING_RUN) % RING_RUN;
    this.tumble = (this.tumble + dt * 0.5 * L.hang) % 1e4;
    this.run = (this.run + dt * (3 + 9 * L.quake + 30 * smooth(0.2, 0, Math.abs(this.hit - 2) / 40))) % ROLL_WRAP;
    this.rise = (this.rise + dt * (4 + 26 * L.sand * L.lift)) % (100 * BOX_Y);
    this.fall = (this.fall + dt * 9) % (100 * BOX_Y);
    this.drift = (this.drift + dt * 0.4 + way * 0.55) % (100 * BOX_Z);
    this.spin = (this.spin + dt * 0.012) % (2 * Math.PI);
    const roll = this.roll + push * L.speed * 0.45 * (1 - L.surf), ringRun = this.ringRun + push * L.speed * 0.45;
    // we follow the river's bends a little late, and lean into them
    const want = riverX(roll + 9), h = Math.max(1.4, Math.exp(L.lh) * (1 + L.bob * Math.sin(f.t * 0.42) * 0.8 + L.bob * 0.2 * Math.sin(f.t * 0.97 + 1)));
    this.side += (want - this.side) * (1 - Math.exp(-dt * 1.6));
    const lean = (riverX(roll + 40) - riverX(roll + 4)) / 36 * (1 - L.surf);
    const shake = L.quake * L.quake * 0.006 + 0.02 * Math.exp(-this.hit * 1.3);
    const jx = shake * (Math.sin(f.t * 61) + Math.sin(f.t * 47 + 2)), jy = shake * (Math.sin(f.t * 53 + 1) + Math.sin(f.t * 71));

    // ---- The camera ----
    const free = L.float * 0.02;
    const yaw = L.yaw + lean * 0.22 + free * Math.sin(f.t * 0.23), pitch = L.pitch + free * 0.8 * Math.sin(f.t * 0.31 + 2) + 0.004 * pulse * L.pulse;
    const roll3 = L.roll - lean * 0.16 + free * 1.2 * Math.sin(f.t * 0.19 + 4);
    const cam = this.camera;
    cam.fov = L.fov + 1.6 * pulse * L.pulse * (0.3 + 0.7 * L.surf) + 9 * Math.exp(-this.hit * 1.6);
    cam.aspect = this.aspect;
    cam.position.set(0, 0, 0);
    cam.rotation.set(pitch + jy, -yaw + jx, roll3, 'YXZ');
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const tan = Math.tan(cam.fov * Math.PI / 360);
    const R = u.uR.value as THREE.Vector3, Up = u.uUp.value as THREE.Vector3, F = u.uF.value as THREE.Vector3;
    R.set(1, 0, 0).applyQuaternion(cam.quaternion); Up.set(0, 1, 0).applyQuaternion(cam.quaternion); F.set(0, 0, -1).applyQuaternion(cam.quaternion);

    // ---- The sky ----
    const sinkBy = night * night * NIGHT_SINK;
    const P = u.uPlanet.value as THREE.Vector4;
    P.set(L.px, L.py - sinkBy * (1 - L.surf), L.pz, PLANET_R);
    this.axes('', new V3(L.nx, L.ny, L.nz));
    this.axes('B', new V3(L.nx - 0.62, L.ny * 0.8, L.nz + 0.30));
    // (night leaves embers: the page may hold the end of an exit for a bar, and it is never a black screen)
    u.uRing.value.set(L.ringIn, L.ringOut, L.ring * (1 - 0.7 * night), L.sweep * 1.2);
    u.uRingB.value.set(L.ringOut + 0.12, L.ringOut + 0.42, L.ring2 * (1 - 0.7 * night), L.sweep2 * 1.2);
    (u.uSun.value as THREE.Vector3).set(L.sx, L.sy, L.sz).normalize();
    // the little moon: once round in about 90 seconds, across its face on our side
    const mo = f.t * 0.07 + 2.2, mr = PLANET_R * 1.16, E1 = u.uE1.value as THREE.Vector3, E2 = u.uE2.value as THREE.Vector3, PN = u.uPole.value as THREE.Vector3;
    const mx = Math.cos(mo) * mr, mz = Math.sin(mo) * mr, my = mr * (0.32 + 0.05 * Math.sin(mo + 0.6)); // always above the ring and us
    u.uMoonlet.value.set(E1.x * mx + E2.x * mz + PN.x * my, E1.y * mx + E2.y * mz + PN.y * my, E1.z * mx + E2.z * mz + PN.z * my, 17);
    const dip = Math.acos(MOON_R / (MOON_R + Math.max(h, 0.1)));
    u.uAir.value.set(mix(L.haze, 0.3 * (1 - L.surf), night), mix(L.stars, 1.25, night), L.nebula * (1 - 0.6 * night), L.bars * day);
    u.uBall.value.set(L.planet * (1 - 0.92 * night), L.heat * day * (1 + 0.7 * s.vocal), this.spin, (this.turned + push * L.speed * 0.45 * round) * 2 * Math.PI * RING_TURNS / RING_RUN);
    u.uHit.value.set((0.25 + 0.75 * pulse) * Math.min(1, L.pulse), pulse * L.pulse, dip, night * 0.97);
    u.uStarAt.value.set(this.star, this.starSeed);
    u.uPx.value = 2 * tan / Math.max(1, U.uRes.value.y);
    u.uSkyTime.value = f.t;

    // ---- The ground ----
    const lamp = u.uKey.value as THREE.Vector3;
    lamp.set(P.x, P.y + PLANET_R * 0.8, P.z).normalize();
    // the planet's light falls on the plain once it stands over the horizon
    const over = smooth(-0.15, 0.30, lamp.y);
    lamp.y = Math.max(lamp.y, 0.10); lamp.normalize();
    u.uRoll.value.set(this.side, roll, h, clamp01(L.river));
    u.uWater.value.set(L.shine, L.quake, this.run, L.pulse * (0.12 + 0.88 * Math.min(1, a.intensity)));
    u.uGridK.value.set(L.grid * day, L.pulse * pulse, this.hit, (0.13 + 0.87 * over * L.planet + 0.08 * L.ring) * day);
    this.moon.visible = L.surf < 0.995 || h < 700;

    // ---- What flies ----
    const onRing = L.surf > 0.5;
    const N = u.uPole.value as THREE.Vector3, FX = u.uFX.value as THREE.Vector3, FY = u.uFY.value as THREE.Vector3, FZ = u.uFZ.value as THREE.Vector3;
    FY.copy(N);
    FX.set(-P.x, -P.y, -P.z).addScaledVector(N, -(-P.x * N.x - P.y * N.y - P.z * N.z)).normalize(); // outward from the planet
    FZ.crossVectors(FX, FY).multiplyScalar(L.way < 0 ? -1 : 1);                                         // back along the way we surf
    const over2 = -(P.x * N.x + P.y * N.y + P.z * N.z);                                                 // how high over the ring we are
    const swap = Math.min(1, Math.abs(L.surf - 0.5) * 2.4) * Math.min(1, Math.abs(L.way) * 1.8); // gone while the ground, or the way, changes
    // the hit throws every stone up and away; they are back on the ground (or on the ring) a while after
    const thrown = this.hit < 13;
    this.back = thrown ? 0 : Math.min(1, this.back + beats / 6);
    u.uStone.value.set(L.lift, onRing ? over2 : thrown ? this.hit : -1, (thrown ? 1 - smooth(9, 13, this.hit) : smooth(0, 1, this.back)) * (onRing ? smooth(160, 40, over2) : smooth(700, 90, h)) * swap, onRing ? 1 : 0);
    // The outro: the man is back on the plain, on his feet, looking up at the ring; we come from behind him and go by
    if (s.chapter === 'outro' && (first || (was.chapter !== 'outro' && this.stands < 0.01))) this.feet = (this.roll + 116) % ROLL_WRAP;
    this.stands = s.chapter === 'outro' ? (first ? 1 : Math.min(1, this.stands + beats / 4)) : first ? 0 : Math.max(0, this.stands - beats / 2);
    const ahead = ((this.feet - roll + 40 + ROLL_WRAP) % ROLL_WRAP) - 40, him = !onRing && ahead > -6 && ahead < 130 ? this.stands : 0, feet = u.uFeet.value as THREE.Vector2;
    this.watcher.visible = him > 0.01;
    feet.set(riverX(this.feet) + 13, this.feet);
    this.watcher.position.set(feet.x - this.side, -h - ahead * ahead / (2 * MOON_R), -ahead);
    this.watcher.rotation.set(0.15, 2.35, 0, 'XYZ'); // (he leans back a little to look up)
    this.watcher.scale.setScalar(1.6 * him);
    const lying = u.uStone.value.z > 0.001;
    for (const m of this.stones) m.visible = lying;
    for (const m of this.shades) m.visible = lying && !onRing;
    this.near(f, Math.tan(L.fov * Math.PI / 360), pitch, yaw, roll3);
    u.uRingRun.value = ringRun;
    u.uHang.value.set(L.hang, this.tumble);
    const bps = a.bpm / 60;
    u.uShutter.value = 1 / 50;
    u.uNightDim.value = 1 - 0.6 * night;
    u.uDust.value.set(L.dust * swap, L.sand * swap, L.rain * swap, L.speed * bps * (onRing ? 3 : 1));
    u.uFlow.value.set(this.rise, this.fall, this.drift * (onRing ? 4 : 1), onRing ? 1 : 0);
    // the river in the air
    // (a deck that leaves a drop in its middle takes the water with it, over three beats; the fountains wait for that)
    this.poured = s.chapter === 'drop' ? 1 : Math.max(0, this.poured - beats / 3);
    const flood = smooth(15, 12.5, this.hit) * this.poured;
    this.calm = flood >= 0.01 ? 0 : Math.min(1, this.calm + beats / 2);
    const jets = L.jets * (1 - L.surf) * Math.min(1, a.intensity * 1.3) * smooth(60, 25, h) * this.calm * day;
    u.uJet.value.set(a.barPhase * 4, jets);
    this.sheets.visible = flood > 0.001;
    this.walls.visible = flood > 0.001 && this.hit < 7.5; // the last of them has let go by then
    this.spray.visible = flood > 0.001 || jets > 0.01;
    const ax = s.drops > 1 ? 'B' : '', e1 = u['uE1' + ax].value as THREE.Vector3, e2 = u['uE2' + ax].value as THREE.Vector3, ringB = ax ? u.uRingB.value : u.uRing.value;
    const mid = (ringB.x + ringB.y) / 2 * PLANET_R;
    (u.uEntry.value as THREE.Vector3).set(P.x + e1.x * mid, P.y + e1.y * mid, P.z + e1.z * mid);
    (u.uAlong.value as THREE.Vector3).copy(e2);
    (u.uFoot.value as THREE.Vector3).set(riverX(roll + 62) - this.side, -h - 62 * 62 / (2 * MOON_R), -62);
    u.uFlood.value.set(this.hit, flood * day, (ringB.y - ringB.x) * 0.42 * PLANET_R, 0);

    const foot = u.uFoot.value as THREE.Vector3, far = foot.length();
    u.uBang.value.set(foot.x / far, foot.y / far, foot.z / far, 1.6 * Math.exp(-this.hit * 6) * day);

    // ---- The logo: placed on the screen, turned a little in space ----
    // (two logos at once read as none: it comes as its own entrance begins to move, and goes as its own exit ends)
    const here = !f.own || f.moment === 'drop' ? 1 : f.exit > 0 ? 1 - smooth(0.6, 1, f.exit) : f.arrive >= 0 ? smooth(0, 0.3, f.arrive) : 1;
    // (it goes down where the plain ends: before it does it moves off that far; behind the planet it is further off, and smaller)
    const D = mix(40, 230, smooth(0, 0.18, L.sink)), lw = L.lw * (1 - 0.28 * L.tuck), half = Math.max(1e-3, here) * lw * tan * this.aspect * D;
    this.sign.visible = this.halo.visible = here > 0.002;
    u.uSignShade.value = here * mix(0.5, 0.3, smooth(0.4, 0.75, L.lw));
    const at = u.uSignAt.value as THREE.Vector3;
    at.copy(F).addScaledVector(R, L.lx * tan).addScaledVector(Up, (L.ly - 0.85 * L.sink) * tan);
    if (L.tuck > 0) {
      // behind the planet: from its place along the shortest way toward the planet's middle, until its rim is well before all of it
      const to = new V3(P.x, P.y, P.z).normalize(), from = at.clone().normalize(), wide = Math.atan(half / D) + 0.05, apart = Math.acos(Math.min(1, to.dot(from)));
      const stop = Math.max(0, Math.asin(Math.min(1, PLANET_R / Math.hypot(P.x, P.y, P.z))) - wide), turn = new V3().crossVectors(from, to).normalize();
      at.copy(from.applyAxisAngle(turn, L.tuck * Math.max(0, apart - stop)));
      at.divideScalar(Math.max(0.05, at.dot(F)));
    }
    const px = at.dot(R) / tan / this.aspect, py = at.dot(Up) / tan; // (where that is on the picture, in half widths and half heights)
    u.uTuck.value.set(P.x, P.y, P.z, PLANET_R * smooth(0, 0.12, L.tuck)); // (it has set out before it is behind anything; and where a cue leaves it before the planet, the planet lets go of it bit by bit)
    at.multiplyScalar(D);
    at.y += Math.sin(f.t * 0.6) * 0.25 * L.float * D / 40;
    const m = this.sign, k = half / (LOGO_WIDTH / 2) * (1 + 0.02 * pulse * L.pulse);
    m.position.copy(at);
    m.quaternion.copy(cam.quaternion);
    m.rotateY(L.float * 0.22 * Math.sin(f.t * 0.37) + 0.05 * Math.sin(f.t * 0.21));
    m.rotateX(L.float * 0.10 * Math.sin(f.t * 0.29 + 1));
    m.rotateZ(-roll3 * 0.7 + L.float * 0.05 * Math.sin(f.t * 0.33 + 2));
    m.scale.setScalar(k);
    m.updateMatrixWorld();
    const SX = u.uSignX.value as THREE.Vector3, SY = u.uSignY.value as THREE.Vector3, SZ = u.uSignZ.value as THREE.Vector3;
    SX.set(1, 0, 0).applyQuaternion(m.quaternion).multiplyScalar(half); SY.set(0, 1, 0).applyQuaternion(m.quaternion).multiplyScalar(half); SZ.set(0, 0, 1).applyQuaternion(m.quaternion);
    (u.uSignBox.value as THREE.Vector4).set(px, py, lw, lw * this.aspect * 0.25);
    // the page's own bloom swells with the drop: held back while the water is before us, so the letters keep their edges
    this.bloom = 0.8 - 0.32 * Math.exp(-this.hit * 0.5);
    this.split = 0.3 + 0.4 * Math.exp(-this.hit * 1.5);
    this.sheen = mix(-2.2, 2.2, smooth(0, 0.5, a.barPhase));
    const bang = Math.exp(-this.hit * 0.9);
    u.uSign.value.set(clamp01(L.lit * (0.70 + 0.40 * pulse) + 0.4 * bang) * (1 - 0.35 * smooth(0.4, 0.75, L.lw)), (0.05 + 0.50 * L.lit * L.lit + 0.2 * bang) * (1 - 0.5 * night), this.sheen, 0.22 * bang);
    this.halo.position.copy(at).addScaledVector(SZ, -0.6 * k);
    this.halo.quaternion.copy(m.quaternion); this.halo.scale.setScalar(k);

    R.multiplyScalar(tan * this.aspect); Up.multiplyScalar(tan);
  }

  /** The two rocks and the man: set on the picture where the look says, as far off as their size there makes them. `tan`: half the picture's height at 1. */
  private near(f: Frame, tan: number, pitch: number, yaw: number, roll: number): void {
    const L = this.look, t = f.t, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, -yaw, roll, 'YXZ')); // (without the shaking of the build: it is the ground that shakes)
    const put = (o: THREE.Object3D, s: Spot, radius: number): void => {
      o.visible = s.size > 0.012 && Math.abs(s.x) < 1 + 1.25 * s.size / this.aspect && Math.abs(s.y) < 1 + 1.25 * s.size;
      if (!o.visible) return;
      const far = radius / (s.size * tan);
      o.position.set(s.x * tan * this.aspect, s.y * tan, -1).multiplyScalar(far).applyQuaternion(q);
      o.scale.setScalar(radius);
    };
    const [a, b] = this.rocks;
    put(a, { x: L.ax, y: L.ay + 0.012 * Math.sin(t * 0.31), size: L.as }, 3.2);
    put(b, { x: L.bx, y: L.by + 0.012 * Math.sin(t * 0.27 + 2), size: L.bs }, 2.6);
    a.rotation.set(0.4 + this.tumble * 0.13, this.tumble * 0.21, 0.3);
    b.rotation.set(1.1 - this.tumble * 0.10, 2 + this.tumble * 0.17, -0.4);
    const m = this.man, u = this.uniforms;
    // as the build takes us down to the plain he falls slower than we do, and then we have him beside us again
    const w = left(this.gone / this.over), lag = this.told.chapter === 'build' ? 1.1 * w * (1 - w) : 0;
    put(m, { x: L.mx + 0.010 * Math.sin(t * 0.23 + 1), y: L.my + lag + 0.018 * Math.sin(t * 0.37), size: L.ms }, 1.6);
    u.uManAt.value.set(L.mx, L.my + lag, Math.max(L.ms, 0.01), m.visible ? 1.6 / (L.ms * tan) : 0);
    m.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16 + 0.10 * Math.sin(t * 0.17), L.mt, 0.27 + 0.12 * Math.sin(t * 0.13 + 2), 'ZXY')));
    u.uLimbs.value.set(0.42 + 0.12 * Math.sin(t * 0.43), 0.86 + 0.12 * Math.sin(t * 0.37 + 2), 0.78 + 0.16 * Math.sin(t * 0.43 + 0.9), 1.18 + 0.14 * Math.sin(t * 0.37 + 3));
    u.uArms.value.set(-0.34 + 0.12 * Math.sin(t * 0.33 + 1), 0.52 + 0.13 * Math.sin(t * 0.29));
  }

  /** The planet's or the second ring's axes from a pole: E1 to the right as we see it, where the river meets the ring. */
  private axes(which: string, n: THREE.Vector3): void {
    const u = this.uniforms, N = u['uPole' + which].value as THREE.Vector3, a = u['uE1' + which].value as THREE.Vector3, b = u['uE2' + which].value as THREE.Vector3;
    N.copy(n).normalize();
    a.set(1, 0, 0).addScaledVector(N, -N.x).normalize();
    b.crossVectors(N, a);
  }
}

/** The river's middle across the moon, as the GLSL has it. */
export function riverX(z: number): number {
  const k = 2 * Math.PI / ROLL_WRAP;
  return 10 * Math.sin(z * k * RIVER_TURNS[0]) + 6 * Math.sin(z * k * RIVER_TURNS[1] + 1.3) + 2.2 * Math.sin(z * k * RIVER_TURNS[2] + 4);
}

export function chillwavePlanet(): ChillwavePlanet { return new ChillwavePlanet(); }
