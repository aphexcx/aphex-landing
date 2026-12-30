// The room's LED ceiling in the light language (language.ts): what its zones do in each chapter. It is the one light that can carry a shape over the
// whole crowd, so it does not beat with the bars: it carries what they begin on, over the heads of the people, and gives the room its colour.
//
//   intro      the stage's slow swell goes on over the crowd, from the booth to the back
//   groove     a soft wave a bar: out from the booth; four bars later from side to side; then in rings from the middle
//   breakdown  two colours drift through each other like northern lights, and here and there a zone comes up in the brightest one, as a star does.
//              A long one opens: brighter, and more stars
//   build      a ring closes: it runs in from the walls to the middle, and what it has passed is in the one colour everything rises into. Dark before the drop
//   drop       all of it with the hit; then on every beat a new colour rolls out from the booth over the crowd
//   peak       a wave a bar under the chase, another way every four bars; dark for the breath every eight bars, and all of it with the hit after that
//   outro      it goes out from the back to the booth, into the next intro's swell
//
// A zone has a colour and a place and nothing else. Its place is three numbers (plot.ts): `u` from the left (-1) to the right (1), `far` from the booth
// (0) to the back (1), `rim` from the middle (0) to the wall (1). Zones that nobody has placed yet have them too, by their order in the file.
//
// The waves are wide and slow on purpose: a ceiling over the whole crowd is the strongest flash in the room (guard.ts), and its sharp changes are kept
// for the hits, where the stage's are.

import { Cell, Plot, Rgb } from './plot';
import { bang, blend, clamp01, climb, crest, left, lerp, mod, Now, Put, round, smooth, wave } from './shapes';

/** All of the ceiling's levels go through this one number: how bright it is beside the stage. Nobody has seen both together yet: it is the one to turn. */
export const BRIGHT = 0.9;

/** A number of its own for each zone, 0 to 1. */
function own(k: number): number { const x = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); }

/** Where a wave is that crosses the ceiling once in a turn of `x`, from outside it to outside it. */
function front(x: number, wide: number): number { return lerp(-wide, 1 + wide, x - Math.floor(x)); }
/** The ways a wave goes, and how much of it a zone has. */
const WAYS: Array<(c: Cell, bars: number) => number> = [
  function (c, bars) { return crest(c.far - front(bars, 0.4), 0.4); },                                        // out from the booth
  function (c, bars) { return crest((c.u + 1) / 2 - 0.5 + 0.5 * Math.cos(Math.PI * bars), 0.4); },             // from side to side, a bar each way
  function (c, bars) { return crest(c.rim - front(bars, 0.45), 0.45); },                                      // in rings from the middle
  function (c, bars) { return crest(1 - c.far - front(bars, 0.4), 0.4); },                                    // in from the back
];

function breath(n: Now, lift: number, c: Cell): [Rgb, number] {
  return [blend(n.c, n.b, wave(n.beat / 64 + 0.25 * c.u)), lerp(0.24, 0.36, lift) * (0.72 + 0.28 * wave(n.beat / 16 - 0.45 * c.far))];
}

/** The look of one zone, the `k`th of them. */
function zone(n: Now, c: Cell, k: number): [Rgb, number] {
  const full = lerp(0.35, 1, n.energy), bars = n.beatsIn / 4;
  switch (n.chapter) {
    case 'intro': return breath(n, smooth(n.p), c);
    case 'groove': {
      const phrase = Math.max(0, Math.floor(n.beatsIn / 16)), hit = WAYS[phrase % 3](c, bars) * full;
      return [blend(n.c, blend(n.b, n.a, 0.25 * hit), 0.15 + 0.85 * hit), 0.30 + 0.28 * hit + 0.10 * left(n.beatsIn - 16 * phrase, 0.7)];
    }
    case 'breakdown': {
      const way = smooth(n.p), sky = 0.5 + 0.28 * Math.sin(2 * Math.PI * (n.beat / 32 + 0.55 * c.u + 0.2 * c.far)) + 0.22 * Math.sin(2 * Math.PI * (n.beat / 44 - 0.7 * c.far + 0.3 * c.u));
      const star = lerp(0.5, 1, way) * Math.pow(wave(n.beat / lerp(20, 12, own(k)) + own(k + 90)), 6);
      return [blend(blend(n.c, n.b, sky), n.a, 0.75 * star), lerp(0.22, 0.27, way) + lerp(0.12, 0.22, way) * sky + 0.24 * star];
    }
    case 'build': {
      const { q, rate, one } = climb(n), r = lerp(1.3, -0.1, smooth(q)), at = n.beat * rate / 2, step = left(at - Math.floor(at), 1.2); // (half as many steps as the bars take)
      const past = smooth((c.rim - r) / 0.35), ring = crest(c.rim - r, 0.38);
      return [blend(blend(n.c, n.b, smooth(2 * q)), one, Math.max(past, 0.8 * ring)), lerp(lerp(0.24, 0.18, q), 0.24 + 0.34 * q * q, past) + (0.34 + 0.12 * q) * ring * (0.75 + 0.25 * step)];
    }
    case 'drop': {
      const b = Math.max(0, n.beatsIn), beat = Math.floor(n.beat + 1e-6), x = Math.max(0, n.beat - beat), flash = Math.max(bang(b), b >= 8 ? bang(b - 8) : 0);
      const come = smooth((x / 0.8 * 1.3 - c.far) / 0.3), odd = mod(beat, 2) === 1;                           // this beat's colour has come as far as here, over the last one's
      return [blend(blend(odd ? n.c : n.b, odd ? n.b : n.c, come), n.a, flash), Math.max(0.52 + 0.20 * crest(c.far - x / 0.8 * 1.3, 0.4), flash)];
    }
    case 'peak': {
      const { phrase, lift, breathes } = round(n), more = clamp01((n.drops - 1) / 2), turn = phrase % 8, fresh = 1 - smooth((n.beatsIn - 8) / 16);
      if (breathes) return [n.b, 0];
      const under = turn % 2 === 0 ? n.c : n.b, over = turn >= 4 ? n.a : turn % 2 === 0 ? n.b : n.c, hit = WAYS[turn % 4](c, bars) * full;
      return [blend(blend(under, over, hit), n.a, Math.max(0.2 * hit, 0.8 * lift)), Math.max(0.36 + 0.06 * more + 0.08 * fresh + 0.28 * hit + 0.08 * full * left(n.bar - Math.floor(n.bar), 2.4), lift)];
    }
    case 'outro': {
      const gone = Math.max(1 - Math.exp(-Math.max(0, n.beatsIn) / 28), smooth(n.p)), lives = smooth((1.3 - 1.3 * gone - 0.5 * c.far) / 0.35), [hue, level] = breath(n, 0, c);
      return [blend(hue, n.b, 0.5 * lives), Math.max(level, 0.44 * lives)];
    }
  }
}

/** The ceiling's look of this moment. */
export function ceilingOf(n: Now, plot: Plot, put: Put): void {
  for (let i = plot.stage; i < plot.cells.length; i++) { const [colour, level] = zone(n, plot.cells[i], i - plot.stage); put(i, colour, BRIGHT * level); }
}

/** At rest: a last warm glow over the room, enough to find one's way by. */
export const REST: Rgb = [0.055, 0.02, 0.004];
