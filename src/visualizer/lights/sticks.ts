// The sticks in the light language (language.ts): lamps as tall as a person that stand on the floor, lit in sections one over the other. They are the
// only lights that can show something rise, so that is their part: how high the music stands.
//
//   intro      a glow at the foot that swells and sinks with the room's breath, and comes up higher as it goes on
//   groove     on the beat a column jumps up from the foot and falls back: the sticks in turn; four bars later all of them, the outer ones half a
//              beat behind; in turn again; and one light going up in every bar
//   breakdown  one soft light drifts slowly up and down each stick, another one the other way, in the two colours
//   build      the column fills up from the foot, all of it in the one colour everything rises into, and light runs up through it, twice as fast on
//              the last bars. Dark before the drop
//   drop       all of it with the hit; then every beat drives a new colour up from the foot
//   peak       a light runs up on every beat, the sticks in turn; down as well as up; out from the middle; columns with the kick. Dark for the breath
//              before a line
//   outro      the column sinks into the next intro's glow
//
// A section has a height, 0 at the lower end to 1 at the upper one, and its stick a place among the sticks (`out`: every other one, counted from the booth,
// is one of the `odd` ones). They are bare LEDs that one looks straight into: so their colours have most of the white taken out, as the ceiling's have.
//
// They reach the lamps by radio, some forty times a second: a light goes up over two beats, or over one, and never faster than a section in a frame or two.

import { Cell, Plot, Rgb } from './plot';
import { bang, blend, clamp01, climb, crest, deep, left, lerp, mod, Now, Put, round, smooth, stretch, wave } from './shapes';

/** The part of a column that is lit: all of it below `top`, with a soft end. */
function under(high: number, top: number): number { return 1 - smooth((high - top) / 0.14 + 0.5); }
/** A light that goes up the stick, `x` of the way (0 to 1): bright where it is, and a tail below it. */
function comet(high: number, x: number): number { const d = 1.25 * x - 0.05 - high; return d < 0 ? crest(d, 0.12) : left(d, 5); }

/** How high the glow stands at rest, and what is lit of it here. */
function breath(n: Now, c: Cell, odd: boolean, high: number): [Rgb, number] {
  const top = high * (0.65 + 0.35 * wave(n.beat / 16 - (odd ? 0.25 : 0)));
  return [blend(n.c, n.b, clamp01(c.high / Math.max(0.1, high))), 0.42 * under(c.high, top)];
}

/** How high the column of a groove jumps, `x` beats into the beat `k`, and whether a light goes up it instead. */
function jump(figure: number, odd: boolean, k: number, x: number): number {
  return figure === 1 ? left(x - (odd ? 0.5 : 0), 1.8) : (mod(k, 2) === 1) === odd ? left(x, 1.5) : 0;
}

/** The look of one section. */
function section(n: Now, c: Cell, odd: boolean): [Rgb, number] {
  const full = lerp(0.35, 1, n.energy), k = Math.floor(n.bar), x = n.bar - k, h = c.high;
  switch (n.chapter) {
    case 'intro': return breath(n, c, odd, lerp(0.22, 0.5, smooth(n.p)));
    case 'groove': {
      const figure = stretch(n.count, 16).nth % 4, ground = 0.18 + 0.08 * smooth(n.p);
      if (figure === 3) { const up = comet(h, (n.bar / 4 + (odd ? 0.5 : 0)) % 1) * full; return [blend(n.c, blend(n.b, n.a, 0.3 * up), up), 0.30 * under(h, ground) + 0.62 * up * (1 - 0.4 * under(h, ground))]; }
      const hit = jump(figure, odd, k, x) * full, top = ground + 0.74 * hit;
      return [blend(n.c, blend(n.b, n.a, 0.3 * hit), clamp01(1.4 * h)), (0.34 + 0.36 * hit) * under(h, top)];
    }
    case 'breakdown': {
      const way = smooth(n.p), turn = n.beat / 32 + (odd ? 0.5 : 0), one = crest(h - 0.1 - 0.8 * wave(turn), lerp(0.3, 0.45, way)), other = crest(h - 0.1 - 0.8 * wave(turn * 0.75 + 0.4), 0.35);
      return [blend(n.c, blend(n.b, n.a, 0.5 * way * one), one / Math.max(0.01, one + 0.7 * other)), Math.max(lerp(0.46, 0.66, way) * one, 0.34 * other)];
    }
    case 'build': {
      const { q, top, rate, one } = climb(n), at = top === null ? n.beat / 2 : -top * Math.min(2, rate) / 2; // (counted from the top, as the ceiling's waves are)
      const full = under(h, lerp(0.16, 1.1, q)), run = Math.pow(wave(at - 0.9 * h), 2);
      return [blend(blend(n.c, n.b, smooth(2 * q)), one, Math.max(smooth(q), 0.6 * run)), full * (lerp(0.30, 0.60, q * q) + (0.12 + 0.16 * q) * run)];
    }
    case 'drop': {
      const beat = Math.floor(n.beat + 1e-6), y = Math.max(0, n.beat - beat), flash = Math.max(bang(Math.max(0, n.beatsIn)), bang(n.count - 8));
      const come = smooth((1.8 * y - h) / 0.35), turn = mod(beat + (odd ? 1 : 0), 2) === 1;
      return [blend(blend(turn ? n.c : n.b, turn ? n.b : n.c, come), n.a, Math.max(flash, 0.5 * crest(h - 1.8 * y + 0.1, 0.2))), Math.max(0.46 + 0.30 * crest(h - 1.8 * y + 0.15, 0.3), 1.05 * flash)];
    }
    case 'peak': {
      const { phrase, breathes } = round(n), more = clamp01((n.drops - 1) / 2), turn = phrase % 8, own = turn % 2 === 0 ? n.c : n.b, other = turn >= 4 ? n.a : turn % 2 === 0 ? n.b : n.c;
      if (breathes) return [n.a, 0];
      const two = (mod(k, 2) + x) / 2, mine = odd ? (two + 0.5) % 1 : two;                             // a light takes two beats: so one goes on every beat, on the sticks in turn
      const run = full * (turn % 4 === 0 ? comet(h, mine) : turn % 4 === 1 ? comet(mod(Math.floor(n.bar / 2), 2) === 1 !== odd ? 1 - h : h, two)
        : turn % 4 === 2 ? comet(Math.abs(2 * h - 1), mine) : under(h, 0.08 + 0.95 * left(x, 2.2)));
      return [blend(blend(own, other, clamp01(1.4 * run)), n.a, 0.4 * run * run), 0.28 + 0.05 * more + (0.42 + 0.05 * more) * run];
    }
    case 'outro': {
      const gone = Math.max(1 - Math.exp(-Math.max(0, n.beatsIn) / 28), smooth(n.p)), [hue, level] = breath(n, c, odd, lerp(0.7, 0.22, gone));
      const hit = jump(0, odd, k, x) * smooth((n.energy - 0.2) / 0.5) * (1 - gone);
      return [blend(hue, n.b, hit), Math.max(level, 0.5 * hit * under(h, 0.2 + 0.6 * hit))];
    }
  }
}

/** The sticks' look of this moment. (The brightest colour stays as it is: it is the hits'.) */
export function sticksOf(now: Now, plot: Plot, put: Put): void {
  if (plot.lamps === plot.stage) return;
  const n = Object.assign({}, now, { b: deep(now.b), c: deep(now.c) });
  const cells = plot.cells.slice(plot.lamps, plot.stage), others = new Set(cells.map(function (c) { return c.fixture; })).size - 1;
  cells.forEach(function (c, k) { const [colour, level] = section(n, c, Math.round(c.out * others) % 2 === 1); put(plot.lamps + k, colour, level); });
}
