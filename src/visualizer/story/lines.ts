// The lines of a track: the beats, one every 32, on which its music changes (a crash, a new part, an instrument more or less).
// What the page does on them is accent.ts's.
//
// They are counted from the map's edges, for there the music changes for sure. A peak and a build have no edge of their own: a
// peak's lines are counted from its drop, and a build's go on from the breakdown before it. From one edge to the next every step is 32
// beats, whatever the sound does in between. Only where the two are no whole number of 32 beats apart ONE step is shorter or longer, and
// it stands where the sound itself turns: the waveform says where, and rekordbox's phrases help. Nobody knows where the count of an intro
// begins: it is laid back from the intro's end.

import { Chapter } from '../story';
import { TrackAnalysis, TrackMap } from './map';

/** Beats from one line to the next. */
export const LINE_BEATS = 32;

/** A line: the chapter it stands in (null: nobody knows, that is the story's to say), whether that begins on it, and whether it comes out of a build. */
export interface Stand { chapter: Chapter | null; first: boolean; built?: boolean }
/** Where the music is between two of its lines: beats since the last one and until the next, and which it was (they count up). */
export interface Between { nth: number; since: number; left: number; on: Stand; next: Stand }

/** Bars from one line to the next; the shortest and the longest step where the track has an odd one. */
const STEP = 8, SHORT = 4, LONG = 12;
/** What it is worth that rekordbox has a phrase begin on a line, against the greatest change of the track (0.5) or the least (-0.5) on it. */
const PHRASE = 0.3;
/** Bars on either side of a bar line whose sound is compared. */
const SIDE = 2;

/** How much the sound changes at each of the bar lines, by its rank among them: -0.5 the least, 0.5 the most. All 0 without a waveform. */
function changes(a: TrackAnalysis, bars: number[]): number[] {
  const w = a.wave, n = bars.length;
  if (!w || !(w.perSecond > 0) || n < 2) return bars.map(function () { return 0; });
  const at = bars.map(function (b) { return Math.round(a.beats[b].ms * w.perSecond / 1000); }), sum = new Array<number>(n).fill(0);
  for (const band of [w.low, w.mid, w.high]) {
    const upTo = new Float64Array(band.length + 1), of = function (i: number): number { return upTo[Math.max(0, Math.min(band.length, at[i]))]; };
    for (let i = 0; i < band.length; i++) upTo[i + 1] = upTo[i] + band[i];
    const usual = Math.max(1, upTo[band.length] / Math.max(1, band.length));
    for (let i = SIDE; i + SIDE < n; i++) sum[i] += Math.abs((of(i + SIDE) - of(i)) / Math.max(1, at[i + SIDE] - at[i]) - (of(i) - of(i - SIDE)) / Math.max(1, at[i] - at[i - SIDE])) / usual;
  }
  const order = sum.map(function (_, i) { return i; }).sort(function (x, y) { return sum[x] - sum[y] || x - y; }), rank = new Array<number>(n).fill(0);
  order.forEach(function (i, k) { rank[i] = k / (n - 1) - 0.5; });
  return rank;
}

/** The track's lines, as beats of its grid, in their order. */
export function linesOf(a: TrackAnalysis, map: TrackMap): number[] {
  const bars: number[] = [];
  a.beats.forEach(function (b, i) { if (b.bar === 1) bars.push(i); });
  if (!bars.length) return [];
  const near = function (beat: number): number { let k = 0; bars.forEach(function (b, i) { if (Math.abs(b - beat) < Math.abs(bars[k] - beat)) k = i; }); return k; };
  const phrases = new Set((a.phrases ? a.phrases.items : []).map(function (p) { return near(p.beat); })), out: number[] = [];
  const worth = changes(a, bars).map(function (v, i) { return v + (phrases.has(i) ? PHRASE : 0); });
  const edges = map.chapters.filter(function (c) { return c.chapter !== 'peak' && c.chapter !== 'build'; }).map(function (c) { return near(c.fromBeat); });
  // The bar lines from `from` until `to`, one every STEP; but the step number `k` is `odd` bars
  const laid = function (from: number, to: number, k = -1, odd = STEP): number[] { const on: number[] = []; for (let b = from, i = 0; b < to; b += i++ === k ? odd : STEP) on.push(b); return on; };
  edges.forEach(function (from, e) {
    const last = e + 1 === edges.length, to = last ? bars.length : edges[e + 1], over = (to - from) % STEP;
    let on = laid(e === 0 && !last ? from + over : from, to), most = -Infinity;
    // The odd step: of all places for it the one whose lines are worth the most (where nothing tells them apart, the last)
    if (e > 0 && !last) for (const odd of [over, over + STEP]) if (odd >= SHORT && odd <= LONG && odd !== STEP) for (let k = Math.floor((to - from - odd) / STEP); k >= 0; k--) {
      const way = laid(from, to, k, odd), v = way.reduce(function (sum, b) { return sum + worth[b]; }, 0);
      if (v > most) { most = v; on = way; }
    }
    on.forEach(function (b) { out.push(bars[b]); });
  });
  return out.filter(function (b, i) { return i === 0 || b > out[i - 1]; });
}

/** Where beat `at` is between the track's lines. Before the first one, and after the last, they go on every 32 beats. */
export function between(lines: number[], map: TrackMap, at: number): Between | null {
  if (!lines.length) return null;
  const n = lines.length;
  let i = -1;
  while (i + 1 < n && lines[i + 1] <= at) i++;
  if (i < 0) i = Math.floor((at - lines[0]) / LINE_BEATS); else if (i === n - 1) i += Math.floor((at - lines[i]) / LINE_BEATS);
  const beat = function (k: number): number { return k < 0 ? lines[0] + k * LINE_BEATS : k < n ? lines[k] : lines[n - 1] + (k - n + 1) * LINE_BEATS; };
  // (the map's edge and the line on it are the same bar line, but for a pickup before the track's first one)
  const stand = function (k: number): Stand {
    const b = beat(k), c = map.chapters, i = Math.max(0, c.filter(function (x) { return x.fromBeat <= b; }).length - 1), first = b - c[i].fromBeat < 4;
    return first && i > 0 && c[i - 1].chapter === 'build' ? { chapter: c[i].chapter, first, built: true } : { chapter: c[i].chapter, first };
  };
  return { nth: i, since: at - beat(i), left: beat(i + 1) - at, on: stand(i), next: stand(i + 1) };
}
