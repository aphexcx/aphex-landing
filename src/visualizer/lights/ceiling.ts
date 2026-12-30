// The room's LED ceiling in the light language (language.ts): what its zones do in each chapter. It is the one light that can carry a shape over the
// whole crowd, so it does not beat with the bars: it carries what they begin on, over the heads of the people, and gives the room its colour.
//
//   intro      the stage's slow swell goes on over the crowd, from the booth to the back
//   groove     a soft wave a bar, from its first beat, the way the stage's bars go: from side to side; four bars later out from the booth; in from the back;
//              across from the left to the right
//   breakdown  two colours drift through each other like northern lights, and here and there a zone comes up in the brightest one, as a star does.
//              A long one opens: brighter, and so are the stars
//   build      a ring closes: it runs in from the walls to the middle through most of the build, and what it has passed is in the one colour everything
//              rises into, wave after wave running in behind it. Dark before the drop
//   drop       all of it with the hit; then on every beat a new colour rolls out from the booth over the crowd
//   peak       a wave a bar over the chase and in its direction, another way every four bars; dark for the breath every eight bars, and all of it with the
//              hit after that
//   outro      it goes out from the back to the booth, into the next intro's swell
//
// A zone has a colour and a place and nothing else. Its place is four numbers (plot.ts): `u` from the left (-1) to the right (1), `far` how far from the
// booth (0 to 1), `rim` from the middle (0) to the wall (1), `turn` which way from the middle. Zones that nobody has placed yet have them too, by their
// order in the file; and where the zones are strips side by side, each a cable long, the waves go across the strips.
//
// The waves are wide and slow on purpose: a ceiling over the whole crowd is the strongest flash in the room (guard.ts), and its sharp changes are kept
// for the hits, where the stage's are. No quarter of it, what one person has over them, changes sharply more than three times in a second either.

import { Cell, Plot, Rgb } from './plot';
import { bang, blend, clamp01, climb, crest, left, lerp, mod, Now, Put, round, smooth, stretch, wave } from './shapes';

/** A number of its own for each zone, 0 to 1. */
function own(k: number): number { const x = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); }

/** Where a wave is that crosses the ceiling once in a turn of `x`: on the bar's first beat it is there at once, at the end it has gone over the edge. */
function front(x: number, wide: number, from = -0.1): number { return lerp(from, 1 + wide, x - Math.floor(x)); }
/** The ways a wave goes over the ceiling, `bars` bars on, and how much of it a zone has. */
type Way = (c: Cell, bars: number) => number;
const out: Way = function (c, bars) { return crest(c.far - front(bars, 0.4), 0.4); };                         // from the booth
const back: Way = function (c, bars) { return crest(1 - c.far - front(bars, 0.4), 0.4); };                    // and in to it
const sides: Way = function (c, bars) { return crest((c.u + 1) / 2 - 0.5 + 0.5 * Math.cos(Math.PI * bars), 0.4); }; // to the right in one bar, to the left in the next
const across: Way = function (c, bars) { return crest((c.u + 1) / 2 - front(bars, 0.4), 0.4); };              // to the right in every bar
const rings: Way = function (c, bars) { return crest(c.rim - front(bars, 0.45, 0.1), 0.45); };                     // from the middle
const lighthouse: Way = function (c, bars) { const age = mod(bars / 2 - c.turn, 1); return lerp(0.4, left(age, 5) * smooth(age / 0.05), smooth(c.rim / 0.5)); }; // round the room, once in two bars
/** Four bars each, and each the way that the stage's bars take in them: the groove's four figures, the peak's eight (language.ts). */
const GROOVE = [sides, out, back, across], PEAK = [sides, out, lighthouse, back, sides, rings, lighthouse, back];

function breath(n: Now, lift: number, c: Cell): [Rgb, number] {
  return [blend(n.c, n.b, wave(n.beat / 64 + 0.25 * c.u)), lerp(0.27, 0.38, lift) * (0.72 + 0.28 * wave(n.beat / 16 - 0.45 * c.far))];
}

/** The look of one zone, the `k`th of them. */
function zone(n: Now, c: Cell, k: number): [Rgb, number] {
  const full = lerp(0.35, 1, n.energy), bars = n.count / 4; // (what comes again and again goes by the music's bars)
  switch (n.chapter) {
    case 'intro': return breath(n, smooth(n.p), c);
    case 'groove': {
      const { nth, into } = stretch(n.count, 16), hit = GROOVE[nth % 4](c, bars) * full;
      return [blend(n.c, blend(n.b, n.a, 0.25 * hit), 0.15 + 0.85 * hit), 0.28 + 0.05 * smooth(n.p) + 0.30 * hit + 0.10 * left(into, 0.7)];
    }
    case 'breakdown': {
      const way = smooth(n.p), sky = 0.5 + 0.28 * Math.sin(2 * Math.PI * (n.beat / 32 + 0.55 * c.u + 0.2 * c.far)) + 0.22 * Math.sin(2 * Math.PI * (n.beat / 44 - 0.7 * c.far + 0.3 * c.u));
      const star = lerp(0.5, 1, way) * Math.pow(wave(n.beat / lerp(28, 18, own(k)) + own(k + 90)), 60); // (about one zone in fifteen at a time, a beat or two long)
      return [blend(blend(n.c, n.b, sky), n.a, 0.75 * star), lerp(0.18, 0.21, way) + lerp(0.18, 0.30, way) * sky + 0.32 * star];
    }
    case 'build': {
      const { q, rate, one } = climb(n), r = lerp(1.3, -0.3, q);                                     // (the ring is in the middle with a fifth of the way to go)
      const at = n.toDrop === null ? n.beat / 2 : -n.toDrop * Math.min(2, rate) / 2;                         // (counted from the drop: so they go on evenly where they double)
      const past = smooth((c.rim - r) / 0.35), ring = crest(c.rim - r, 0.38), run = wave(1.2 * c.rim + at); // (and behind it wave after wave runs in, one in two beats, then one a beat)
      return [blend(blend(n.c, n.b, smooth(2 * q)), one, Math.max(past, 0.8 * ring)), Math.max(lerp(lerp(0.24, 0.18, q), 0.26 + 0.24 * q * q + (0.10 + 0.14 * q) * run, past), (0.52 + 0.14 * q) * ring)];
    }
    case 'drop': {
      const b = Math.max(0, n.beatsIn), beat = Math.floor(n.beat + 1e-6), x = Math.max(0, n.beat - beat), flash = Math.max(bang(b), bang(n.count - 8));
      const come = smooth((1.7 * x - c.far) / 0.7), odd = mod(beat, 2) === 1; // this beat's colour has come as far as here, over the last one's (with a soft edge: a hard one would be a flash on every beat)
      const alike = 1 - smooth((Math.max(...n.b.map(function (v, j) { return Math.abs(v - n.c[j]); })) - 0.2) / 0.3), other = blend(n.c, n.a, 0.6 * alike); // (two reds after each other are no new colour: then the bright one is in it)
      return [blend(blend(odd ? other : n.b, odd ? n.b : other, come), n.a, flash), Math.max(0.52 + 0.14 * crest(c.far + 0.2 - 1.7 * x, 0.45), flash)];
    }
    case 'peak': {
      const { phrase, lift, breathes } = round(n), more = clamp01((n.drops - 1) / 2), turn = phrase % 8, fresh = 1 - smooth((n.count - 8) / 16);
      if (breathes) return [n.b, 0];
      const under = turn % 2 === 0 ? n.c : n.b, over = turn >= 4 ? n.a : turn % 2 === 0 ? n.b : n.c, hit = PEAK[turn](c, bars) * full;
      return [blend(blend(under, over, hit), n.a, Math.max(0.2 * hit, 0.8 * lift)), Math.max(0.36 + 0.06 * more + 0.08 * fresh + 0.28 * hit + 0.08 * full * left(n.bar - Math.floor(n.bar), 2.4), lift)];
    }
    case 'outro': {
      const gone = Math.max(1 - Math.exp(-Math.max(0, n.beatsIn) / 28), smooth(n.p)), lives = smooth((1.3 - 1.3 * gone - 0.5 * c.far) / 0.35), [hue, level] = breath(n, 0, c);
      return [blend(hue, n.b, 0.5 * lives), Math.max(level, 0.44 * lives)];
    }
  }
}

/** A colour with most of its white taken out, and its hue kept: these lights have no white of their own, and small bright dots over one's head look paler than a lit wall. */
function deep(c: Rgb): Rgb { const w = 0.7 * Math.min(c[0], c[1], c[2]), top = Math.max(c[0], c[1], c[2]) - w; return top > 1e-3 ? [(c[0] - w) / top, (c[1] - w) / top, (c[2] - w) / top] : c; }

/** The ceiling's look of this moment. (The brightest colour stays as it is: it is the hits' and the stars'.) */
export function ceilingOf(now: Now, plot: Plot, put: Put): void {
  const n = Object.assign({}, now, { b: deep(now.b), c: deep(now.c) });
  for (let i = plot.stage; i < plot.cells.length; i++) { const [colour, level] = zone(n, plot.cells[i], i - plot.stage); put(i, colour, level); }
}

/** At rest: a last warm glow over the room, enough to find one's way by. */
export const REST: Rgb = [0.068, 0.025, 0.005];
