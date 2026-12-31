// The light language: what the rig does in each chapter of the track's story, for every show alike, in the colours the picture has at
// that moment. A pure function of the story, the beat and the rig: whatever chapter follows whatever, and however the deck jumps,
// the same moment looks the same. The engine (engine.ts) puts the chapters' looks one after the other and turns them into DMX.
//
//   intro      the room breathes: one slow swell runs from side to side over the ceiling; the heads come up on the wall behind the DJ.
//              Where the track has its kick already, the bars beside the booth beat with it, and more and more of the others
//   groove     the bars carry the beat, one side against the other, another figure every four bars; the heads hold a look, go to the
//              next one through the last bar of the four, and arrive on the line
//   breakdown  no beat at all: the heads sweep slowly under the ceiling and carry it, the bars go from one colour to the other in long
//              low waves. A long one goes somewhere: wider, brighter
//   build      the light runs in from the outermost bars to the booth, a step a beat, then two, then four; everything rises into one
//              colour, the heads draw together under the ceiling's middle; and when the drop is known, its last beat and a half is DARK
//   drop       the hit: every lamp, the big bar over the DJ too; then the whole room on every beat, the heads wide, one side against the
//              other; and the hit once more in the middle
//   peak       a chase across the row of bars and the big bar, there and back; the heads fan out and in on the bar lines. Before every
//              line it holds its breath for a beat, all but the bar over the DJ, and is hit again; and the heads take to the other side
//   outro      the groove thins out, the outermost bars first, into the breath of the next track's intro. It can be held
//
// And on the lines, every 32 beats, where the music changes, the accent that the picture has (accent.ts), over whatever the chapter does:
//
//   crash      every lamp at once in the brightest colour, and down over three beats; over the crowd the picture's figure rolls on: a ring,
//              shafts that turn, two curtains
//   soft       a slow wave from the booth over the crowd, eight beats long, and the heads swell with it; nothing of it is sharp
//   lift       a run from the outermost bars in to the booth, up the sticks, and from the walls to the middle of the ceiling
//
// Levels here are what the eye sees, 0 to 1; the light is their square. Every fall is a slow one, by the measure of the flash limit
// (guard.ts): so the sharp changes it allows are all left for the hits.

import { ceilingOf, REST } from './ceiling';
import { sticksOf } from './sticks';
import { add, Cell, Plot, Rgb, Vec } from './plot';
import { bang, blend, clamp01, climb, crest, DARK, DARK_FROM, left, lerp, mod, Now, Put, round, smooth, stretch, wave } from './shapes';

export interface Look {
  /** Red, green and blue of each cell. */
  light: Float32Array;
  /** Where each cell's lamp looks: a point in the room (the heads'; the others cannot turn). */
  aim: Vec[];
  /** Over all of it: 0 is the dark before a drop. */
  open: number;
}
export function noLook(plot: Plot): Look { return { light: new Float32Array(3 * plot.cells.length), aim: plot.cells.map(function (c) { return c.at; }), open: 1 }; }

function between(a: Vec, b: Vec, k: number): Vec { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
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

/** The looks the heads hold through a groove, one for each four bars (three of them against the bars' four figures: it takes 48 bars until both come again). */
const HOLDS: Array<(plot: Plot, c: Cell) => Vec> = [
  function (p, c) { return fan(p, c, 0.45, 0.35); },
  function (p, c) { return ceiling(p, c, -0.55); },      // across, each to the other side
  overCrowd,
];
function hold(plot: Plot, c: Cell, phrase: number): Vec { return HOLDS[mod(phrase, HOLDS.length)](plot, c); }
/** Beats a head has for the way from one of them to the next, before the line it arrives on, and how far it is dimmed for as long. */
const MOVE = 4, DIP = 0.4;

// ---- The chapters ----

/** The bars, the heads and the big bar (after them come the sticks, sticks.ts, and the ceiling's zones, ceiling.ts). */
function stage(plot: Plot): Cell[] { return plot.lamps === plot.cells.length ? plot.cells : plot.cells.slice(0, plot.lamps); }

/** The breath: what the intro begins with and the outro ends in. (Small bars have no dimmer and only 256 steps: lower than this a swell would come in stairs.) */
function breath(n: Now, plot: Plot, lift: number, put: Put, aim: Vec[]): void {
  stage(plot).forEach(function (c, i) {
    const swell = wave(n.beat / 16 - 0.22 * c.u), hue = blend(n.c, n.b, wave(n.beat / 64 + 0.15 * c.u));
    if (c.kind === 'bar') put(i, hue, lerp(0.32, 0.50, lift) * (0.6 + 0.4 * swell));
    else if (c.kind === 'big') put(i, n.b, lerp(0.12, 0.26, lift) * (0.6 + 0.4 * wave(n.beat / 16)));
    else { put(i, n.c, lerp(0.22, 0.44, lift) * (0.7 + 0.3 * wave(n.beat / 16 + 0.25 * c.u))); aim[i] = wall(plot, c, 0.55 + 0.12 * wave(n.beat / 32 + 0.1 * c.u)); }
  });
}

function intro(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const lift = smooth(n.p), kick = smooth((n.energy - 0.3) / 0.4), x = n.bar - Math.floor(n.bar), go = n.ends === null ? 0 : smooth(1 - n.ends / MOVE);
  breath(n, plot, lift, put, aim);
  stage(plot).forEach(function (c, i) {
    if (c.kind === 'head') aim[i] = between(aim[i], hold(plot, c, 0), go);                          // (they are where the groove has them when it begins)
    else if (c.kind === 'bar') {
      const hit = kick * smooth((0.25 + 1.2 * lift - c.out) / 0.25) * left(x, 2.6);
      if (hit > 0.02) put(i, blend(n.c, n.b, clamp01(0.3 + hit)), Math.max(lerp(0.32, 0.50, lift) * (0.6 + 0.4 * wave(n.beat / 16 - 0.22 * c.u)), 0.24 + 0.42 * hit));
    }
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
  const { nth: phrase, into } = stretch(n.count, 16), k = Math.floor(n.bar), x = n.bar - k;
  const figure = FIGURES[phrase % FIGURES.length], full = lerp(0.35, 1, n.energy) * lerp(0.85, 1, smooth(n.p));
  const go = (into - 16 + MOVE) / MOVE, dip = 1 - DIP * Math.sin(Math.PI * clamp01(go)), land = left(into, 0.7);
  stage(plot).forEach(function (c, i) {
    if (c.kind === 'bar') {
      const hit = figure(c, k, x) * full;
      put(i, blend(n.c, blend(n.b, n.a, 0.25 * hit), clamp01(0.15 + 1.6 * hit)), 0.32 + 0.60 * hit);
    } else if (c.kind === 'big') put(i, blend(n.b, n.a, 0.6 * land), 0.24 + 0.34 * full * left(n.bar, 0.9) + 0.25 * land); // the bar's first beat, over the DJ, and more of it on the line
    else {
      const even = Math.round(c.out * 3) % 2 === 0;
      aim[i] = between(hold(plot, c, phrase), hold(plot, c, phrase + 1), smooth(go));
      put(i, even === (phrase % 2 === 0) ? n.b : n.c, (0.54 + 0.06 * wave(n.beat / 8)) * dip + 0.18 * land);
    }
  });
}

function breakdown(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const air = smooth(n.beatsIn / 16), way = smooth(n.p);
  stage(plot).forEach(function (c, i) {
    const swell = wave(n.beat / 16 - 0.3 * c.u);
    if (c.kind === 'bar') put(i, blend(n.c, n.b, wave(n.beat / 32 + 0.25 * c.u)), 0.20 + lerp(0.12, 0.26, way) * swell);
    else if (c.kind === 'big') put(i, blend(n.b, n.a, 0.5 * way), lerp(0.10, 0.22, way) + 0.10 * wave(n.beat / 16));
    else {
      // Two slow turns under the ceiling, each side its own way round; one goes round in eight bars
      const t = 2 * Math.PI * (n.beat / 32 + 0.09 * c.out) * c.side;
      aim[i] = along(along([0, plot.height, 0], plot.right, (0.16 * c.side + lerp(0.2, 0.36, way) * Math.sin(t)) * plot.radius), plot.front, lerp(0.24, 0.4, way) * Math.cos(t) * plot.radius);
      put(i, blend(n.b, n.a, 0.55 * wave(n.beat / 32 + 0.2 * c.out)), lerp(0.42, lerp(0.54, 0.68, way), air) * (0.75 + 0.25 * wave(n.beat / 16 + 0.3 * c.u)));
    }
  });
}

function build(n: Now, plot: Plot, put: Put, aim: Vec[]): number {
  const { q, rate, one } = climb(n), rise = q * q, at = n.beat * rate, open = n.toDrop === null ? 1 : smooth((n.toDrop - DARK) / (DARK_FROM - DARK));
  stage(plot).forEach(function (c, i) {
    if (c.kind === 'bar') {
      const age = mod(at - 3 * (1 - c.out), 4);                                                    // from the outermost in to the booth, evenly however many there are
      put(i, blend(blend(n.c, n.b, smooth(2 * q)), one, smooth(q)), lerp(0.22, 0.62, rise) + lerp(0.42, 0.36, q) * left(age, lerp(1.4, 1.0, q)));
    } else if (c.kind === 'big') put(i, one, 0.10 + 0.55 * Math.pow(smooth((q - 0.35) / 0.65), 1.5));
    else {
      const wide = lerp(0.55, 0.05, smooth(q)), t = 2 * Math.PI * n.beat / 32 * c.side, round = 0.25 * (1 - q) * plot.radius;
      aim[i] = open > 0.02 ? along(along(ceiling(plot, c, wide), plot.right, round * Math.sin(t)), plot.front, round * Math.cos(t)) : swing(plot, c, 0);
      put(i, one, lerp(0.42, 0.90, rise));
    }
  });
  return open;
}

/** The fans the heads go between from a drop on, a bar each, and in how many beats. (They all lean over the crowd: a head that passes straight over itself has to turn half round.) */
const FANS = [[1, 0.55], [0.3, 0.45], [0.75, 0.9], [0.5, 0.4]], SWING = 2.5;
/** And in every other eight bars of a peak, across: each to a spot on the other side of the ceiling (the share of the room's radius it lies out). */
const CROSS = [-0.55, -0.2, -0.4, -0.05];
/** The bars of it that a drop has before its peak. (They change four bars into the peak and every eight from there: on its lines, which are counted from the drop.) */
const BEFORE = 3;
function swing(plot: Plot, c: Cell, bars: number): Vec {
  const across = function (bar: number): boolean { return bar >= BEFORE && Math.floor((bar - BEFORE + 4) / 8) % 2 === 1; };
  const at = function (bar: number): Vec {
    if (across(bar)) return ceiling(plot, c, CROSS[bar % 4]);
    const f = FANS[mod(bar, 4)];
    return fan(plot, c, f[0], f[1]);
  };
  const bar = Math.max(0, Math.floor(bars));
  return bar === 0 ? at(0) : between(at(bar - 1), at(bar), smooth((bars - bar) * 4 / (across(bar) !== across(bar - 1) ? 4 : SWING)));
}

function drop(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const b = Math.max(0, n.beatsIn), k = Math.floor(n.beat + 1e-6), x = Math.max(0, n.beat - k), flash = Math.max(bang(b), bang(n.count - 8)); // (the hit is the story's word, the one in the middle the music's)
  stage(plot).forEach(function (c, i) {
    const odd = mod(k + (c.side < 0 ? 0 : 1), 2) === 1;                                             // the room's two sides are in two colours that change places on every beat
    if (c.kind === 'head') {
      aim[i] = swing(plot, c, Math.max(0, n.count - 4) / 4);
      put(i, blend(odd ? n.c : n.b, n.a, flash), Math.max(0.64 + (odd ? 0.36 : 0.12) * left(x, 1.6), 1.15 * flash));
    } else if (c.kind === 'big') put(i, blend(n.b, n.a, 0.4 + 0.6 * flash), Math.max(0.56 + 0.30 * left(x, 1.5), 1.2 * flash));
    else put(i, blend(odd ? n.b : n.c, n.a, Math.max(0.7 * flash, 0.25 * left(x, 2))), Math.max(0.50 + 0.46 * left(x, 1.6), 1.2 * flash));
  });
}

/** What is left in a lamp of the chase that went over it: `row` its place in it (0 to 1), `q` how far through its bar, `steps` to a bar. There in one bar, back in the next. */
function chase(row: number, q: number, bar: number, steps: number): number {
  const go = function (b: number): number { return Math.floor((mod(b, 2) === 0 ? row : 1 - row) * (steps - 0.01)); };
  const at = q * steps, s = go(bar), age = at >= s ? at - s : at + steps - go(bar - 1);
  return left(age * 8 / steps, 0.75);
}

function peak(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const more = clamp01((n.drops - 1) / 2), full = lerp(0.4, 1, n.energy), { phrase, breathes } = round(n);
  const k = Math.floor(n.bar), x = n.bar - k, bar = Math.round((n.count - n.bar) / 4), kick = left(x, 2.4);
  const fresh = 1 - smooth((n.count - 8) / 16);                                                   // (it does not sag as the drop ends)
  // Eight phrases until all of it comes again: four ways across the row, each in two dresses, and then with the brightest colour as the one that runs
  const turn = phrase % 8, own = turn % 2 === 0 ? n.c : n.b, other = turn >= 4 ? n.a : turn % 2 === 0 ? n.b : n.c;
  stage(plot).forEach(function (c, i) {
    if (c.kind === 'head') {
      aim[i] = swing(plot, c, n.count / 4 + BEFORE);                                              // (from where the drop has left them)
      if (breathes) { put(i, n.b, 0); return; }
      put(i, mod(Math.round(c.out * 3) + bar, 2) === 0 ? n.b : blend(n.c, n.a, 0.25), 0.66 + 0.08 * more + 0.08 * fresh + 0.14 * kick * full);
      return;
    }
    const big = c.kind === 'big', from = big ? 0 : 0.25 + 0.75 * c.out;                             // (the booth is where the outward ones begin)
    const run = chase(turn % 4 === 1 ? from : turn % 4 === 3 ? 1 - from : c.row, n.bar / 4, bar, 8) * full;
    if (breathes) { put(i, n.a, big ? 0.5 : 0); return; }
    put(i, blend(blend(own, other, clamp01(1.5 * run)), n.a, 0.55 * run * run), (big ? 0.32 : 0.38) + 0.10 * fresh + (0.22 + 0.06 * more) * kick * full + 0.44 * run);
  });
}

function outro(n: Now, plot: Plot, put: Put, aim: Vec[]): void {
  const gone = Math.max(1 - Math.exp(-Math.max(0, n.beatsIn) / 28), smooth(n.p)), k = Math.floor(n.bar), x = n.bar - k;
  breath(n, plot, 0, put, aim);
  stage(plot).forEach(function (c, i) {
    if (c.kind !== 'bar') return;
    // The outermost ones rest first; the two beside the booth beat for as long as the track does
    const lives = Math.max(smooth((1.25 - gone * 1.25 - 0.55 * c.out) / 0.3), c.out === 0 ? 0.55 : 0), hit = FIGURES[0](c, k, x) * smooth((n.energy - 0.2) / 0.5) * lives;
    put(i, blend(n.c, n.b, clamp01(0.3 + hit)), Math.max(0.32 * (0.6 + 0.4 * wave(n.beat / 16 - 0.22 * c.u)), 0.75 * hit));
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
    case 'intro': intro(n, plot, put, aim); break;
    case 'groove': groove(n, plot, put, aim); break;
    case 'breakdown': breakdown(n, plot, put, aim); break;
    case 'build': to.open = build(n, plot, put, aim); break;
    case 'drop': drop(n, plot, put, aim); break;
    case 'peak': peak(n, plot, put, aim); break;
    case 'outro': outro(n, plot, put, aim); break;
  }
  sticksOf(n, plot, put);
  ceilingOf(n, plot, put);
  stage(plot).forEach(function (c, i) { if (c.hung) aim[i] = [aim[i][0], plot.height - aim[i][1], aim[i][2]]; });
  return to;
}

/** The accent of the line, over the light that is there; `left`: how much of it the dark before a drop, or a scene's, leaves. A lamp is taken over as far as the accent is bright on it: light, not a mix with what was. */
export function struck(n: Now, plot: Plot, light: Float32Array, left = 1): void {
  const h = n.hit;
  if (!h) return;
  const s = h.since, down = bang(s), slow = smooth(s / 2.5) * (1 - smooth((s - 3) / 7)), rises = 1 - smooth((s - 1) / 5), out = 1.5 * (1 - Math.exp(-0.9 * s)) - 0.1;
  plot.cells.forEach(function (c, i) {
    const zone = c.kind === 'zone', stick = c.kind === 'stick';
    let level: number, colour = n.a;
    if (h.kind === 'crash') {
      const way = !zone ? 1 : h.figure === 0 ? crest(c.rim - out, 0.45) : h.figure === 1 ? wave(3 * c.turn + s / 4) : crest(Math.abs(c.u) - out, 0.45);
      level = down * (zone ? 0.65 + 0.28 * Math.max(way, 1 - smooth(s / 0.5)) : c.kind === 'head' ? 1.05 : 1.15);
      colour = blend(n.b, n.a, smooth(1.6 * down));
    } else if (h.kind === 'soft') level = slow * (zone ? 0.85 * crest(c.far - 0.21 * s + 0.2, 0.5) : c.kind === 'head' ? 0.66 : stick ? 0.6 * crest(c.high - 0.21 * s + 0.3, 0.5) : 0.45 * crest(c.out - 0.21 * s + 0.3, 0.6));
    else level = rises * (zone ? 0.7 * crest(1 - c.rim - 0.5 * s, 0.5) : stick ? 0.95 * crest(c.high - 0.5 * s, 0.4) : c.kind === 'bar' ? 0.95 * crest(1 - c.out - 0.5 * s, 0.5) : 0.45 * smooth(s));
    level *= h.much;
    const v = level * level * left, k = Math.min(1, v);
    for (let j = 0; j < 3; j++) light[3 * i + j] = light[3 * i + j] * (1 - k) + colour[j] * v;
  });
}

/** Nobody plays, or the page is gone: a warm low light at the bars, the heads on the floor before them, amber over the DJ, the sticks lit at their feet, a last glow on the ceiling. */
export function restLook(plot: Plot, to: Look): Look {
  stage(plot).forEach(function (c, i) {
    const l = c.kind === 'bar' ? 0.13 : c.kind === 'head' ? 0.06 : 0.12, w: Rgb = c.kind === 'big' ? [1, 0.55, 0] : [1, 0.34, 0.05];
    for (let j = 0; j < 3; j++) to.light[3 * i + j] = w[j] * l;
    to.aim[i] = along([c.at[0], 0, c.at[2]], plot.front, 1);
  });
  for (let i = plot.lamps; i < plot.stage; i++) { const l = 0.13 * (1 - smooth(plot.cells[i].high / 0.35)); to.light.set([l, 0.34 * l, 0.05 * l], 3 * i); }
  for (let i = plot.stage; i < plot.cells.length; i++) to.light.set(REST, 3 * i);
  to.open = 1;
  return to;
}
