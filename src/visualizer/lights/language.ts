// The light language: what the rig does in each chapter of the track's story, for every show alike, in the colours the picture has at
// that moment. A pure function of the story, the beat and the rig: whatever chapter follows whatever, and however the deck jumps,
// the same moment looks the same. The engine (engine.ts) puts the chapters' looks one after the other and turns them into DMX.
//
//   intro      the room breathes: one slow swell runs from side to side over the ceiling; the heads come up on the wall behind the DJ
//   groove     the bars carry the beat, one side against the other, another figure every four bars; the heads hold a look and
//              change it on those lines, dipped while they move
//   breakdown  no beat at all: the heads sweep slowly under the ceiling, the bars go from one colour to the other in long waves
//   build      the light runs in from the outermost bars to the booth, a step a beat, then two, then four; everything rises into one
//              colour, the heads draw together under the ceiling's middle; and when the drop is known, its last beat and a half is DARK
//   drop       the hit: every lamp, the big bar over the DJ too; then the whole room on every beat, the heads wide
//   peak       a chase across the row of bars and the big bar, there and back; the heads fan out and in on the bar lines
//   outro      the groove thins out, the outermost bars first, into the breath of the next track's intro. It can be held
//
// Levels here are what the eye sees, 0 to 1; the light is their square.

import { Chapter } from '../story';
import { add, Cell, Plot, Rgb, Vec } from './plot';

/** A moment of the show, as far on as the lights are told ahead (engine.ts). */
export interface Now {
  chapter: Chapter;
  p: number;
  beatsIn: number;
  /** Beats until the drop; null: nobody knows. */
  toDrop: number | null;
  drops: number;
  /** The music's beats, whole on the beat; and how far into its bar it is, 0 to 4. */
  beat: number;
  bar: number;
  /** How much the music is there, 0 to 1. */
  energy: number;
  /** The scene's own colours, each as full as it goes: the brightest one, the one it is known by, the deep one. */
  a: Rgb; b: Rgb; c: Rgb;
}

export interface Look {
  /** Red, green and blue of each cell. */
  light: Float32Array;
  /** Where each cell's lamp looks: a point in the room (the heads'; the others cannot turn). */
  aim: Vec[];
  /** Over all of it: 0 is the dark before a drop. */
  open: number;
}
export function noLook(plot: Plot): Look { return { light: new Float32Array(3 * plot.cells.length), aim: plot.cells.map(function (c) { return c.at; }), open: 1 }; }

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function smooth(x: number): number { x = clamp01(x); return x * x * (3 - 2 * x); }
function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
function mod(x: number, n: number): number { return ((x % n) + n) % n; }
/** A slow swell, 0 to 1 and back in one turn of x. */
function wave(x: number): number { return 0.5 - 0.5 * Math.cos(2 * Math.PI * x); }
/** What is left of a hit, `x` beats after it. */
function left(x: number, k: number): number { return x < 0 ? 0 : Math.exp(-k * x); }
export function blend(a: Rgb, b: Rgb, k: number): Rgb { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
function along(from: Vec, way: Vec, k: number): Vec { return [from[0] + way[0] * k, from[1] + way[1] * k, from[2] + way[2] * k]; }

// ---- Where the heads look ----

/** The middle of the ceiling; `wide`: how far each head's spot stays from it, on the head's own side (below 0: on the other). */
function ceiling(plot: Plot, c: Cell, wide: number): Vec { return along([0, plot.height, 0], plot.right, c.u * wide * plot.radius); }
/** Up and out like the ribs of a fan; `lean`: over the crowd. */
function fan(plot: Plot, c: Cell, wide: number, lean: number): Vec { return along(along(add(c.at, [0, 3, 0]), plot.right, 3 * wide * (0.25 * c.side + 0.75 * c.u)), plot.front, 3 * lean); }
/** The wall behind the DJ. */
function wall(plot: Plot, c: Cell, high: number): Vec { return along(along([plot.booth[0], plot.height * high, plot.booth[2]], plot.front, -1.2), plot.right, c.u * 0.55 * plot.radius); }
/** Over the heads of the crowd. */
function overCrowd(plot: Plot, c: Cell): Vec { return along(along([plot.crowd[0], plot.height * 0.85, plot.crowd[2]], plot.front, 1.2), plot.right, -c.u * 0.5 * plot.radius); }

/** The looks the heads hold through a groove, one for each four bars. */
const HOLDS: Array<(plot: Plot, c: Cell) => Vec> = [
  function (p, c) { return fan(p, c, 0.45, 0.35); },
  function (p, c) { return ceiling(p, c, -0.55); },      // across, each to the other side
  overCrowd,
  function (p, c) { return ceiling(p, c, 0.25); },
];
/** Beats a head has for the way from one of them to the next, and how far it is dimmed for as long. */
const MOVE = 4, DIP = 0.55;

// ---- The chapters ----

/** What one cell does: a colour at a level (0 to 1, as the eye sees it; up to 1.4 with the white LEDs on top). */
type Put = (i: number, colour: Rgb, level: number) => void;

/** The breath: what the intro begins with and the outro ends in. */
function breath(n: Now, plot: Plot, lift: number, put: Put, aim: Vec[]): void {
  plot.cells.forEach(function (c, i) {
    const swell = wave(n.beat / 16 - 0.22 * c.u), hue = blend(n.c, n.b, wave(n.beat / 64 + 0.15 * c.u));
    if (c.kind === 'bar') put(i, hue, lerp(0.30, 0.52, lift) * (0.45 + 0.55 * swell));
    else if (c.kind === 'big') put(i, n.b, lerp(0.10, 0.26, lift) * (0.6 + 0.4 * wave(n.beat / 16)));
    else { put(i, n.c, lerp(0.20, 0.42, lift) * (0.7 + 0.3 * wave(n.beat / 16 + 0.25 * c.u))); aim[i] = wall(plot, c, 0.55 + 0.12 * wave(n.beat / 32 + 0.1 * c.u)); }
  });
}

/** The bars' figures of a groove: how much of the beat's hit a bar has, `x` beats into the beat `k`. */
const FIGURES: Array<(c: Cell, k: number, x: number) => number> = [
  function (c, k, x) { return (mod(k, 2) === 0) === (c.side < 0) ? left(x, 2.6) : 0; },             // left, right
  function (c, _, x) { return left(x - 0.5 * c.out, 3.2); },                                        // from the booth outwards on every beat
  function (c, k, x) { return (mod(k, 2) === 0) === (c.out < 0.4) ? left(x, 2.6) : 0; },            // the inner ones, the outer ones
  function (c, k, x) { return left(mod(k, 4) + x - (c.side < 0 ? 1 - c.out : 1 + c.out) * 1.5, 1.6); }, // one run from the left to the right in a bar
];

function groove(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const phrase = Math.max(0, Math.floor(n.beatsIn / 16)), into = n.beatsIn - 16 * phrase, k = Math.floor(n.bar), x = n.bar - k;
  const figure = FIGURES[phrase % FIGURES.length], full = lerp(0.35, 1, n.energy) * lerp(0.85, 1, smooth(n.p));
  const go = phrase ? smooth(into / MOVE) : 1, dip = phrase ? 1 - DIP * Math.sin(Math.PI * clamp01(into / MOVE)) : 1;
  plot.cells.forEach(function (c, i) {
    if (c.kind === 'bar') {
      const hit = figure(c, k, x) * full;
      put(i, blend(n.c, blend(n.b, n.a, 0.25 * hit), clamp01(0.15 + 1.6 * hit)), 0.30 + 0.62 * hit);
    } else if (c.kind === 'big') put(i, n.b, 0.24 + 0.34 * full * left(n.bar, 0.9));                 // the bar's first beat, over the DJ
    else {
      const was = HOLDS[mod(phrase - 1, HOLDS.length)](plot, c), to = HOLDS[phrase % HOLDS.length](plot, c), even = c.out * 3 % 2 < 1;
      aim[i] = [lerp(was[0], to[0], go), lerp(was[1], to[1], go), lerp(was[2], to[2], go)];
      put(i, even === (phrase % 2 === 0) ? n.b : n.c, (0.46 + 0.08 * wave(n.beat / 8)) * dip);
    }
  });
}

function breakdown(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const air = smooth(n.beatsIn / 16);
  plot.cells.forEach(function (c, i) {
    const swell = wave(n.beat / 16 - 0.3 * c.u);
    if (c.kind === 'bar') put(i, blend(n.c, n.b, wave(n.beat / 32 + 0.25 * c.u)), 0.16 + 0.36 * swell);
    else if (c.kind === 'big') put(i, n.b, 0.10 + 0.10 * wave(n.beat / 16));
    else {
      // Two slow turns under the ceiling, each side its own way round; one goes round in eight bars
      const t = 2 * Math.PI * (n.beat / 32 + 0.09 * c.out) * c.side;
      const on = along(along([0, plot.height, 0], plot.right, (0.16 * c.side + 0.3 * Math.sin(t)) * plot.radius), plot.front, 0.34 * Math.cos(t) * plot.radius);
      aim[i] = on;
      put(i, blend(n.b, n.a, 0.55 * wave(n.beat / 32 + 0.2 * c.out)), lerp(0.40, 0.60, air) * (0.75 + 0.25 * wave(n.beat / 16 + 0.3 * c.u)));
    }
  });
}

/** The last of the light goes over this stretch before a drop (beats), and stays away until it: the lamps are dark, the heads turn to where the drop has them. */
export const DARK_FROM = 2.25, DARK = 1.5;

function build(n: Now, plot: Plot, put: Put, aim: Vec[]): number {
  // How far up: by the drop's own beat where it is known (the way is as long as the chapter), else as far as the ear says
  const q = clamp01(n.toDrop === null ? n.p : n.beatsIn / Math.max(1, n.beatsIn + n.toDrop - DARK)), rise = q * q;
  const rate = q < 0.4 ? 1 : q < 0.72 ? 2 : 4, at = n.beat * rate, k = Math.floor(at), x = at - k;
  const one = blend(n.b, n.a, smooth(1.2 * q - 0.2));
  const open = n.toDrop === null ? 1 : smooth((n.toDrop - DARK) / (DARK_FROM - DARK));
  plot.cells.forEach(function (c, i) {
    if (c.kind === 'bar') {
      const step = mod(k, 4), here = Math.round((1 - c.out) * 3), age = mod(step - here, 4) + x;     // from the outermost in to the booth
      put(i, blend(blend(n.c, n.b, smooth(2 * q)), one, smooth(q)), lerp(0.20, 0.62, rise) + lerp(0.42, 0.36, q) * left(age, lerp(1.4, 1.0, q)));
    } else if (c.kind === 'big') put(i, one, 0.10 + 0.55 * Math.pow(smooth((q - 0.35) / 0.65), 1.5));
    else {
      const wide = lerp(0.55, 0.05, smooth(q)), t = 2 * Math.PI * n.beat / lerp(32, 16, q) * c.side, round = 0.25 * (1 - q) * plot.radius;
      aim[i] = open > 0.02 ? along(along(ceiling(plot, c, wide), plot.right, round * Math.sin(t)), plot.front, round * Math.cos(t)) : fan(plot, c, 1, 0.55);
      put(i, one, lerp(0.42, 0.90, rise));
    }
  });
  return open;
}

/** The fans the heads go between in a peak, a bar each, and in how many beats. (They all lean over the crowd: a head that passes straight over itself has to turn half round.) */
const FANS = [[1, 0.55], [0.3, 0.45], [0.75, 0.9], [0.5, 0.4]], SWING = 2.5;
function swing(n: Now, plot: Plot, c: Cell, bars: number): Vec {
  const bar = Math.max(0, Math.floor(bars)), k = smooth((bars - bar) * 4 / SWING), was = FANS[mod(bar - 1, FANS.length)], to = FANS[bar % FANS.length];
  return bar === 0 ? fan(plot, c, to[0], to[1]) : fan(plot, c, lerp(was[0], to[0], k), lerp(was[1], to[1], k));
}

/**
 * The drop's own light: all of it for a third of a beat, then down over three. (Every fall here is a slow one, by the measure of the flash limit: so its
 * sharp changes are all left for the beats' own hits.)
 */
function bang(b: number): number { return 1 - smooth((b - 0.35) / 3.4); }

function drop(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const b = Math.max(0, n.beatsIn), k = Math.floor(b), x = b - k, hit = bang(b), again = b >= 8 ? 0.7 * bang(b - 8) : 0, flash = Math.max(hit, again);
  plot.cells.forEach(function (c, i) {
    const odd = mod(k + (c.side < 0 ? 0 : 1), 2) === 1;
    if (c.kind === 'head') {
      aim[i] = b < 8 ? fan(plot, c, 1, 0.55) : swing(n, plot, c, (b - 8) / 4);
      put(i, blend(k % 8 < 4 ? n.b : n.c, n.a, flash), Math.max(0.86, 1.15 * flash));
    } else if (c.kind === 'big') put(i, blend(n.b, n.a, 0.4 + 0.6 * flash), Math.max(0.56 + 0.30 * left(x, 1.5), 1.2 * flash));
    else put(i, blend(odd ? n.b : n.c, n.a, Math.max(0.7 * flash, 0.25 * left(x, 2))), Math.max(0.50 + 0.46 * left(x, 1.6), 1.2 * flash)); // the whole room on every beat, its two sides in two colours that change places
  });
}

/** What is left in a lamp of the chase that went over it: `row` its place in it (0 to 1), `q` how far through its bar, `steps` to a bar. There in one bar, back in the next. */
function chase(row: number, q: number, bar: number, steps: number): number {
  const go = function (b: number): number { return Math.floor((mod(b, 2) === 0 ? row : 1 - row) * (steps - 0.01)); };
  const at = q * steps, s = go(bar), age = at >= s ? at - s : at + steps - go(bar - 1);
  return left(age * 8 / steps, 0.75);
}

function peak(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const more = clamp01((n.drops - 1) / 2), full = lerp(0.4, 1, n.energy), phrase = Math.max(0, Math.floor(n.beatsIn / 16));
  const k = Math.floor(n.bar), x = n.bar - k, bar = Math.round((n.beatsIn - n.bar) / 4), kick = left(x, 2.8);
  plot.cells.forEach(function (c, i) {
    const row = phrase % 4 === 1 ? c.out : phrase % 4 === 3 ? 1 - c.out : c.row;                    // across; from the booth outwards; across; from both ends in
    if (c.kind === 'head') {
      aim[i] = swing(n, plot, c, n.beatsIn / 4 + 2);                                                // (where the drop has left them)
      put(i, mod(Math.round(c.out * 3) + bar, 2) === 0 ? n.b : blend(n.c, n.a, 0.25), 0.62 + 0.10 * more + 0.12 * kick * full);
    } else {
      const run = chase(row, n.bar / 4, bar, 8) * full, big = c.kind === 'big';
      const own = mod(phrase, 2) === 0 ? n.c : n.b, other = mod(phrase, 2) === 0 ? n.b : n.c;
      put(i, blend(blend(own, other, clamp01(1.5 * run)), n.a, 0.55 * run * run), (big ? 0.26 : 0.30) + (0.20 + 0.06 * more) * kick * full + 0.48 * run);
    }
  });
}

function outro(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const gone = Math.max(1 - Math.exp(-Math.max(0, n.beatsIn) / 28), smooth(n.p)), k = Math.floor(n.bar), x = n.bar - k;
  breath(n, plot, 0, put, aim);
  plot.cells.forEach(function (c, i) {
    if (c.kind !== 'bar') return;
    const lives = smooth((1.25 - gone * 1.25 - 0.55 * c.out) / 0.3), hit = FIGURES[0](c, k, x) * lerp(0.35, 1, n.energy) * lives; // the outermost ones rest first
    put(i, blend(n.c, n.b, clamp01(0.3 + hit)), Math.max(0.30 * (0.45 + 0.55 * wave(n.beat / 16 - 0.22 * c.u)), 0.75 * hit));
  });
}

/** The look of this moment, written into `to`. */
export function lookOf(n: Now, plot: Plot, to: Look): Look {
  const light = to.light, aim = to.aim;
  const put: Put = function (i, colour, level) {
    const l = Math.min(1.4, Math.max(0, level)), v = l * l;
    light[3 * i] = colour[0] * v; light[3 * i + 1] = colour[1] * v; light[3 * i + 2] = colour[2] * v;
  };
  to.open = 1;
  switch (n.chapter) {
    case 'intro': breath(n, plot, smooth(n.p), put, aim); break;
    case 'groove': groove(n, plot, put, aim); break;
    case 'breakdown': breakdown(n, plot, put, aim); break;
    case 'build': to.open = build(n, plot, put, aim); break;
    case 'drop': drop(n, plot, put, aim); break;
    case 'peak': peak(n, plot, put, aim); break;
    case 'outro': outro(n, plot, put, aim); break;
  }
  return to;
}

/** Nobody plays, or the page is gone: a warm low light at the bars, the heads on the floor before them, amber over the DJ. */
export function restLook(plot: Plot, to: Look): Look {
  plot.cells.forEach(function (c, i) {
    const l = c.kind === 'bar' ? 0.13 : c.kind === 'head' ? 0.06 : 0.12, w: Rgb = c.kind === 'big' ? [1, 0.55, 0] : [1, 0.34, 0.05];
    for (let j = 0; j < 3; j++) to.light[3 * i + j] = w[j] * l;
    to.aim[i] = along([c.at[0], 0, c.at[2]], plot.front, 1);
  });
  to.open = 1;
  return to;
}
