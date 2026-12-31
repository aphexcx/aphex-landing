// The track map: a track's chapters by beat, worked out from what a deck (or his library on this Mac) knows of the
// track, before the music gets there; and the story at any position of the deck. Everything here is a pure function.
//
// What decides, in this order: a correction he made by hand; the waveform; rekordbox's phrases. The phrases are a
// hint and no more (they are often a phrase off, and they have no word for a breakdown, a build or a drop): they
// raise or lower a boundary's confidence, settle a bar the waveform leaves open, and stand in when there is no
// waveform at all.
//
// How the waveform is read, bar by bar:
//   bass   how loud the low band is
//   kick   how hard the low and the mid band beat once per beat, wherever in the beat that falls (a grid can be off)
//   drive  the mean of the two: near 1 in a groove, near 0.4 in a breakdown
//   hiss   how loud the high band stays between the beats: a riser and a roll fill those gaps, hats do not
// The rules:
//   breakdown  8 bars or more without drive, after a groove of 12 bars or more (or 16 bars without drive, whatever
//              came before). The lift inside an opening of drums is not one
//   drop       the first bar where the kick AND the bass are back. A kick that comes back alone, or a groove at half
//              its weight that ends in a fill, is still the build
//   build      the end of a breakdown from where it starts to rise, 16 bars at most; its last 8 bars when nothing
//              rises; never more than half of it
//   the fall   the last 4 or 8 bars of a groove with a riser over them are a build too, one that leads to no drop: the
//              breakdown begins where the riser falls away, and that can be up to 8 bars after the kick has gone
//   intro      up to the first full groove. An opening of 16 bars or more without drive ends in a build and a drop,
//              and one much longer than that floats, as a breakdown does, before it builds
//   outro      from where the last groove loses its weight for good; else rekordbox's Outro; else the last 16 bars
// Every boundary is a bar line of the track's own grid.

import { Chapter, CHAPTERS, Told } from '../story';

export interface TrackAnalysis {
  /** `${title}|${artist}|${Math.round(durationSec)}` */
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  /** The track's own tempo. */
  bpm: number;
  /** The beat grid. */
  beats: { ms: number; bar: 1 | 2 | 3 | 4 }[];
  /** Band heights, 150 a second from rekordbox. */
  wave: { low: Uint8Array; mid: Uint8Array; high: Uint8Array; perSecond: number } | null;
  /** rekordbox's phrases, with its own labels ('Intro 1', 'Up 2', 'Verse 3'); `beat` is an index into `beats`. */
  phrases: { mood: 'high' | 'mid' | 'low'; endBeat: number; items: { beat: number; kind: string; fill: boolean }[] } | null;
  /** 0..4 per step. */
  vocal: { values: Uint8Array; perSecond: number } | null;
  /** Its key as his collection writes it, and the places he marked, as they were when a deck loaded it. (Only a deck tells these: the library's files are without.) */
  key?: string | null;
  cues?: Cue[] | null;
}

/** `hot`: 1 to 8 for the hot cues A to H, 0 for a memory point. `loopMs`: a saved loop's end. `color`: #rrggbb. */
export interface Cue { ms: number; hot: number; loopMs: number | null; color: string }

export interface MapChapter {
  chapter: Chapter;
  fromBeat: number;
  /** Exclusive. */
  toBeat: number;
  /** 0..1: how sure the chapter's beginning is. */
  confidence: number;
}

export interface TrackMap { id: string; chapters: MapChapter[]; source: 'computed' | 'corrected' }

/** Chapters he set by hand. Bar 1 is the first downbeat. No peak after a drop: the map makes it, 16 beats after the drop. */
export interface Correction { id: string; starts: { chapter: Chapter; bar: number }[] }

const DROP_BEATS = 16;      // the drop, then the peak (story.ts)
const BREAK_BARS = 8;       // the shortest breakdown
const BUILD_BARS = 8;       // a build nobody can measure
const BUILD_MOST = 16;      // the longest: over a longer rise the breakdown goes on, and the build is its last part
const FLOAT_BARS = 32;      // a quiet opening longer than this is an intro and then a breakdown
const LONG_BARS = 16;       // an opening this long without drive ends in a drop
const GROOVE_BARS = 12;     // a shorter groove cannot break down: what follows is a dip, unless it is LONG_BARS itself
const HISS = 0.3;           // so much hiss between the beats is plainly there, and so much less of it is plainly less
const RISER = 1.75;         // a riser's last 2 bars have this many times the groove's hiss (both and HISS: many a groove has none)
const STANDS = 1.15;        // and at the least so many times all the way, two bars at a time: under that it has not begun, or is over
const HALF_BARS = 16;       // how long the kick may be back at half weight before the drop
const OUTRO_BARS = 16;      // an outro nobody can see
const DRIVE = 0.61;         // the middle between a groove and a breakdown
const DRIVE_SOFT = 0.12;    // this far from it a bar is wholly the one or the other
const TURN = 2.2;           // what a change of state costs, in bars that then read wrong
const PHRASE_PULL = 0.4;    // what a phrase boundary takes off it: less than one clear bar, so the waveform wins
const BINS = 12;            // of a beat, for the kick

// ---- The grid --------------------------------------------------------------------------------------------------

/** The bars of a track: the beat each one starts on, and `total` beats. */
interface Grid { starts: number[]; total: number }

function gridOf(a: TrackAnalysis): Grid {
  const starts: number[] = [];
  const total = a.beats.length || Math.max(1, Math.floor(a.durationSec * a.bpm / 60) || 1);
  if (a.beats.length) a.beats.forEach(function (b, i) { if (b.bar === 1) starts.push(i); });
  else for (let i = 0; i < total; i += 4) starts.push(i);
  if (!starts.length) starts.push(0);
  return { starts, total };
}

/** Where a beat lies, also past the end of the grid. */
function msOf(a: TrackAnalysis, beat: number): number {
  const n = a.beats.length;
  return beat < n ? a.beats[beat].ms : a.beats[n - 1].ms + (beat - n + 1) * (60000 / (a.bpm > 0 ? a.bpm : 120));
}

/** The beat at a position, with its fraction; held inside the track. */
function beatAt(a: TrackAnalysis, ms: number, total: number): number {
  const n = a.beats.length;
  if (!(ms > 0)) return 0; // also NaN
  if (n < 2) return Math.min(total, Math.max(0, (ms - (n ? a.beats[0].ms : 0)) * (a.bpm > 0 ? a.bpm : 120) / 60000));
  if (ms <= a.beats[0].ms) return 0;
  let lo = 0, hi = n - 1; // the last beat at or before ms
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a.beats[mid].ms <= ms) lo = mid; else hi = mid - 1; }
  const from = msOf(a, lo), len = msOf(a, lo + 1) - from;
  return Math.min(total, lo + (len > 0 ? Math.min(1, (ms - from) / len) : 0));
}

// ---- What each bar sounds like ----------------------------------------------------------------------------------

interface Bars {
  bass: number[];
  drive: number[];
  /** All three bands together: how much is going on. */
  weight: number[];
  /** The mean of weight and bass: what an opening gains and an ending loses. */
  body: number[];
  /** What climbs through a build: the highs first, then the mids and the kick. */
  air: number[];
  /** What is left of the highs where they are quietest in the beat. */
  hiss: number[];
}

function mean(v: number[], from = 0, to = v.length): number {
  let s = 0, n = 0;
  for (let i = Math.max(0, from); i < Math.min(v.length, to); i++) { s += v[i]; n++; }
  return n ? s / n : 0;
}
function part(v: number[], q: number): number {
  const s = v.slice().sort(function (x, y) { return x - y; });
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}
function clamp01(x: number): number { return x > 0 ? Math.min(1, x) : 0; }

/** null: no waveform, or one with nothing in it. */
function listen(a: TrackAnalysis, g: Grid): Bars | null {
  const w = a.wave;
  if (!w || !a.beats.length || !(w.perSecond > 0) || !w.low.length) return null;
  const level = [[], [], []] as number[][], pulse = [[], [], []] as number[][], floor: number[] = [];
  const bands = [w.low, w.mid, w.high], fold = new Float64Array(BINS);
  g.starts.forEach(function (from, b) {
    const to = b + 1 < g.starts.length ? g.starts[b + 1] : g.total;
    bands.forEach(function (d, k) {
      fold.fill(0); // the bar's beats laid over each other: what comes once per beat stays, the rest evens out
      for (let i = from; i < to; i++) {
        const x0 = msOf(a, i) * w.perSecond / 1000, step = (msOf(a, i + 1) * w.perSecond / 1000 - x0) / BINS;
        for (let j = 0; j < BINS; j++) {
          const p = Math.floor(x0 + j * step), q = Math.max(p + 1, Math.floor(x0 + (j + 1) * step));
          let s = 0;
          for (let x = p; x < q; x++) s += x >= 0 && x < d.length ? d[x] : 0;
          fold[j] += s / (q - p) / (to - from);
        }
      }
      let lo = Infinity, hi = 0, all = 0;
      for (let j = 0; j < BINS; j++) { lo = Math.min(lo, fold[j]); hi = Math.max(hi, fold[j]); all += fold[j] / BINS; }
      level[k].push(all);
      pulse[k].push(hi - lo);
      if (k === 2) floor.push(lo);
    });
  });
  const over = function (v: number[], most = 1.2): number[] { const ref = Math.max(4, part(v, 0.85)); return v.map(function (x) { return Math.min(most, x / ref); }); };
  if (part(level[0], 0.85) < 4) return null;
  const bass = over(level[0]), mid = over(level[1]), high = over(level[2]), kl = over(pulse[0]), km = over(pulse[1]);
  const highs = over(level[2], 2); // a riser goes well over the groove's highs
  const kick = bass.map(function (_, b) { return (Math.min(1, kl[b]) + Math.min(1, km[b])) / 2; });
  return {
    bass,
    drive: bass.map(function (x, b) { return (Math.min(1, x) + kick[b]) / 2; }),
    weight: bass.map(function (x, b) { return (x + mid[b] + high[b]) / 3; }),
    body: bass.map(function (x, b) { return (4 * x + mid[b] + high[b]) / 6; }),
    air: bass.map(function (_, b) { return 0.6 * highs[b] + 0.2 * mid[b] + 0.2 * kick[b]; }),
    hiss: over(floor, 3),
  };
}

// ---- Groove or not -----------------------------------------------------------------------------------------------

/** A run of bars with drive (full) or without; `to` is exclusive. */
interface Run { full: boolean; from: number; to: number }

/**
 * The cheapest way to read the bars as runs: every bar that reads against its run costs up to 1, every change TURN.
 * So a fill, a dip and a lone hit stay inside their run; and inside the track a run without drive has BREAK_BARS.
 */
function runsOf(drive: number[], phraseAt: boolean[]): Run[] {
  const n = drive.length, against = [[0], [0]]; // sums of the cost of reading bars as [no drive, full]
  drive.forEach(function (d, i) {
    const full = clamp01((d - DRIVE + DRIVE_SOFT) / (2 * DRIVE_SOFT));
    against[0].push(against[0][i] + full);
    against[1].push(against[1][i] + 1 - full);
  });
  // best[to][s]: the cheapest reading of the bars before `to` that ends in a run of s. A run of s that begins at
  // `from` costs open(from, s) + against[s][to], so only the cheapest beginning so far has to be kept.
  const best: [number, number][] = [[0, 0]], came: [number, number][] = [[0, 0]], from0 = [0, 0], least = [0, 0];
  const open = function (from: number, s: number): number {
    return best[from][1 - s] + TURN - (phraseAt[from] ? PHRASE_PULL : 0) - against[s][from];
  };
  const begin = function (from: number, s: number): void {
    const cost = open(from, s);
    if (cost < least[s]) { least[s] = cost; from0[s] = from; }
  };
  for (let to = 1; to <= n; to++) {
    if (to > 1) begin(to - 1, 1);
    if (to < n && to - BREAK_BARS > 0) begin(to - BREAK_BARS, 0);
    if (to === n) for (let from = Math.max(1, n - BREAK_BARS); from < n; from++) begin(from, 0); // the last run may be short
    best.push([least[0] + against[0][to], least[1] + against[1][to]]);
    came.push([from0[0], from0[1]]);
  }
  const runs: Run[] = [];
  for (let to = n, s = best[n][1] <= best[n][0] ? 1 : 0; to > 0; s = 1 - s) {
    const from = came[to][s];
    runs.unshift({ full: s === 1, from, to });
    to = from;
  }
  return runs;
}

// ---- The boundaries ----------------------------------------------------------------------------------------------

interface Start { chapter: Chapter; bar: number; confidence: number }

/** rekordbox's phrases on the bars: where they begin, and what they say. */
interface Labels { at: boolean[]; kind: string[]; any: boolean }

function labelsOf(a: TrackAnalysis, g: Grid): Labels {
  const at: boolean[] = g.starts.map(function () { return false; }), kind = g.starts.map(function () { return ''; });
  const items = a.phrases ? a.phrases.items : [];
  items.forEach(function (p, i) {
    const from = nearestBar(g, p.beat), to = i + 1 < items.length ? nearestBar(g, items[i + 1].beat) : g.starts.length;
    at[from] = true;
    for (let b = from; b < to; b++) kind[b] = p.kind.split(' ')[0]; // 'Up 2' is an Up
  });
  return { at, kind, any: items.length > 0 };
}

function nearestBar(g: Grid, beat: number): number {
  let best = 0;
  g.starts.forEach(function (s, b) { if (Math.abs(s - beat) < Math.abs(g.starts[best] - beat)) best = b; });
  return best;
}

/** How sure a boundary is: how clear the step in the sound is (0..1), and whether rekordbox has a phrase there. */
function sure(step: number, bar: number, labels: Labels): number {
  return clamp01(0.35 + 0.4 * clamp01(step) + (!labels.any ? 0 : labels.at[bar] ? 0.2 : -0.1));
}

/** The first bar with the whole bass, from the bar the kick is back: it may knock alone, or at half weight, for a while first. */
function landing(s: Bars, run: Run, labels: Labels): number {
  const bass = function (from: number): number { // over 8 bars, those with drive only: a fill says nothing
    const v: number[] = [];
    for (let b = from; b < Math.min(from + 8, run.to); b++) if (s.drive[b] >= DRIVE) v.push(s.bass[b]);
    return mean(v);
  };
  const last = Math.min(run.from + HALF_BARS + 1, run.to - 8);
  let whole = bass(run.from), best = run.from, most = -1;
  for (let b = run.from + 1; b <= last; b++) whole = Math.max(whole, bass(b));
  const half = bass(run.from) < 0.9 * whole;
  for (let b = Math.max(0, run.from - 1); b <= (half ? last : Math.min(last, run.from + 4)); b++) {
    const early = b <= run.from && labels.at[b] && s.bass[b] >= 0.75 * whole; // the bass is back, the kick a bar behind it
    if ((s.drive[b] < DRIVE && !early) || bass(b) < 0.9 * whole) continue;
    const step = stepAt(s.bass, b) + (labels.at[b] ? 0.1 : 0) + (b === run.from ? 0.05 : 0);
    if (step > most) { most = step; best = b; }
  }
  return best;
}

/** How far a value steps up at a bar: two bars against the two before. */
function stepAt(v: number[], b: number): number { return mean(v, b, b + 2) - mean(v, b - 2, b); }

/**
 * Where the way up to the drop begins, and how clearly it rises. In the last bars before the drop: level up to some
 * bar and a climb from there, or a climb (or a new level) all the way; whichever fits best. `back`: the kick's return.
 */
function buildStart(s: Bars, from: number, drop: number, back: number): { bar: number; rise: number } {
  const most = Math.max(1, Math.min(BUILD_MOST, Math.floor((drop - from) / 2))), plain = Math.min(BUILD_BARS, most);
  const open = drop - most, last = drop - (drop - from > 8 ? 1 : 0); // the last bar is often a hush
  const calm = mean(s.air, Math.max(from, open - BUILD_MOST), open);
  let bar = drop - plain, rise = 0, least = Infinity;
  for (let len = most - most % 4; len >= Math.max(4, plain - plain % 4); len -= 4) {
    const at = drop - len, line = climb(s.air, at, last), before = at > open ? mean(s.air, open, at) : calm;
    const up = Math.max(line.end, mean(s.air, at, last)) - before, left = spread(s.air, open, at) + line.left;
    if (line.slope < -0.01 || up < 0.2 || left > 0.8 * least - 0.01) continue; // a shorter one must fit clearly better
    least = left; bar = at; rise = clamp01(up / 0.5) * clamp01(1.4 - left / (0.02 * most));
  }
  if (rise < 0.2) { bar = drop - plain; rise = 0; }
  if (back < bar) bar = Math.max(back, open); // the kick is back: that is the build
  return { bar, rise };
}

/** The squares left over a level line. */
function spread(v: number[], from: number, to: number): number {
  const m = mean(v, from, to);
  let s = 0;
  for (let i = from; i < to; i++) s += (v[i] - m) * (v[i] - m);
  return s;
}

/** The straight line through the bars: its slope, where it ends, and the squares left over. */
function climb(v: number[], from: number, to: number): { slope: number; end: number; left: number } {
  const m = mean(v, from, to), c = (from + to - 1) / 2;
  let xy = 0, xx = 0;
  for (let i = from; i < to; i++) { xy += (i - c) * (v[i] - m); xx += (i - c) * (i - c); }
  const slope = xx ? xy / xx : 0;
  return { slope, end: m + slope * (to - 1 - c), left: spread(v, from, to) - slope * xy };
}

/** The end of the opening inside the first groove: the bar where the bass and the rest come in over the drums. */
function openingEnd(s: Bars, run: Run, usual: number, labels: Labels): { bar: number; step: number } {
  let last = run.from; // up to where the usual bass is in: what comes on top of it later is the groove filling out
  while (last < run.to && mean(s.bass, last, last + 8) < 0.85 * usual) last++;
  last = Math.min(last + 8, run.to - 4); // that mean already holds the bars after the step
  let bar = -1, most = 0.1, sum = 0, n = 0; // sum, n: the bass so far, in the bars with drive
  for (let b = run.from; b <= Math.min(run.from + 64, run.to - 4); b++) {
    const more = n > 0 && sum / n < 0.92 * mean(s.bass, b, b + 8); // the bass itself is fuller from here on
    if (s.drive[b] >= DRIVE) { sum += s.bass[b]; n++; }
    if (b > last) { // nothing found yet: the first clear return counts, however late it comes
      if (bar >= 0) break;
      if (!more) continue;
      last = Math.min(b + 8, run.to - 4);
    }
    if (b < run.from + 4 || s.drive[b] < DRIVE) continue;
    const step = mean(s.body, b, b + 8) - mean(s.body, run.from, b), sharp = stepAt(s.body, b);
    const score = step + 0.5 * Math.max(0, sharp) + (labels.at[b] ? 0.05 : 0);
    if (step > 0.1 && score > most) { most = score; bar = b; }
  }
  let at = bar; // the sharpest step around it
  for (let b = Math.max(run.from + 4, bar - 2); bar >= 0 && b <= Math.min(run.to - 4, bar + 2); b++) if (stepAt(s.body, b) + (labels.at[b] ? 0.1 : 0) > stepAt(s.body, at) + (labels.at[at] ? 0.1 : 0)) at = b;
  return { bar: at, step: bar < 0 ? 0 : clamp01((most - 0.1) / 0.3) };
}

/** Where a long quiet opening stops being the intro: its greatest step up on a line of 8 bars. */
function floatStart(s: Bars, from: number, build: number, labels: Labels): { bar: number; step: number } {
  let bar = from + LONG_BARS, most = -1;
  for (let b = bar; b <= Math.min(from + 2 * FLOAT_BARS, build - BREAK_BARS); b++) {
    if ((b - from) % 8 && !labels.at[b]) continue;
    const step = mean(s.weight, b, b + 8) - mean(s.weight, b - 8, b) + (labels.at[b] ? 0.05 : 0);
    if (step > most) { most = step; bar = b; }
  }
  return { bar, step: clamp01(most / 0.4) };
}

/**
 * The first bar of a breakdown. The last bars before one are often a fill: when a phrase ends within two bars, the
 * breakdown begins there. Or the bass sinks a bar before the kick stops: then rekordbox's phrase says so.
 */
function breakStart(s: Bars, gap: number, since: number, to: number, labels: Labels): number {
  const most = Math.min(gap + 2, to - BREAK_BARS);
  for (let b = gap; b <= most; b++) if ((b - since) % 8 === 0) return b; // 8 bars and 8 bars since the groove began
  if (labels.at[gap - 1] && s.bass[gap - 1] < 0.8 * mean(s.bass, gap - 9, gap - 1)) return gap - 1;
  for (let b = gap; b <= most; b++) if (labels.at[b]) return b;
  return gap;
}

/**
 * The build that falls into a breakdown: a riser over the end of the groove that began at `since`. `gap`: where the kick
 * leaves; `to`: where the next groove begins. Null: there is none, and the breakdown begins at `gap`.
 */
function fallAt(s: Bars, since: number, gap: number, to: number, labels: Labels): { build: number; gap: number; rise: number } | null {
  const usual = function (b: number): number { return part(s.hiss.slice(Math.max(since, b - 24), Math.max(since, b - 8)), 0.5); }; // the groove's own, up to 8 bars before b
  const over = function (from: number, to: number, b: number): number { return (mean(s.hiss, from, to) + HISS) / (usual(b) + HISS); };
  const top = function (b: number): number { return mean(s.hiss, b - 2, b); };
  // A riser that ends at b: its last 2 bars stand far over the groove, each of them, up to the last
  const riser = function (b: number): boolean { return over(b - 2, b, b) >= RISER && over(b - 2, b - 1, b) >= STANDS && s.hiss[b - 1] >= 0.75 * top(b); };
  // The kick has gone at `gap`, and the riser may go on from there without a break: up to the line of 4 bars, or of a phrase,
  // where most of it falls away. (A calm bar or two, and what comes is a sound of the breakdown's own; what sinks from there on is a crash.)
  // No pair of bars looks past b: what comes after the riser is no part of it
  const falls = function (b: number): number { return top(b) - mean(s.hiss, b, b + 2); };
  const goesOn = function (b: number): boolean { for (let i = gap; i < b; i += 2) if (over(i, Math.min(i + 2, b), b) < STANDS) return false; return b < gap + 2 || top(b) >= mean(s.hiss, gap, gap + 2); };
  let end = gap;
  for (let b = gap + 1; b <= gap + BREAK_BARS; b++) if (((b - since) % 4 === 0 || labels.at[b]) && falls(b) > Math.max(HISS, falls(end)) && riser(b) && goesOn(b)) end = b;
  // (a shorter break goes straight up to its drop, a shorter groove says nothing of what is usual)
  if (to - end < LONG_BARS || end - since < LONG_BARS || !riser(end)) return null;
  // and the hiss is gone soon after: at once, or under the crash that the breakdown begins with. One that stays is the track's air
  let least = Infinity;
  for (let i = end; i < end + BREAK_BARS - 1; i++) least = Math.min(least, mean(s.hiss, i, i + 2));
  if (top(end) - least < HISS) return null;
  // 8 bars, where the first 4 of them rise already or rekordbox hears another part begin there; else 4
  const early = mean(s.hiss, end - 8, end - 4) - usual(end) >= HISS, other = labels.at[end - 8] && labels.kind[end - 8] !== labels.kind[end - 9];
  return { build: end - (early || other ? 8 : 4), gap: end, rise: over(end - 2, end, end) };
}

/** Where the last groove loses its weight for good, a whole number of 4 bars after it began. -1: it does not. */
function windDown(s: Bars, from: number, to: number, end: number, labels: Labels): { bar: number; step: number } {
  let bar = -1, most = 0.12, step = 0;
  for (let b = Math.max(from + 8, Math.min(to, end - 2 * OUTRO_BARS - 2)); b <= Math.min(to, end - 8); b++) {
    if (b !== to && (b - from) % 4 && !labels.at[b]) continue;
    let left = mean(s.body, b, Math.min(end, b + 8)); // the most there still is, over 8 bars: it has to be gone for good
    for (let k = b + 1; k + 8 <= end; k++) left = Math.max(left, mean(s.body, k, k + 8));
    const down = mean(s.body, Math.max(from, b - 16), b) - left;
    const score = down + (labels.at[b] ? 0.05 : 0) + ((b - from) % 8 ? 0 : 0.02);
    if (down > 0.12 && score > most) { most = score; bar = b; step = clamp01(down / 0.3); }
  }
  const whole = mean(s.bass, Math.max(from, bar - 32), bar - 16);
  if (bar < 0 || mean(s.bass, bar - 6, bar - 2) > whole - 0.08) return { bar, step }; // whole up to there, but for a fill
  // the bass sank before that: a fade, or a last break. Back to where it began, on a line of 8 bars or a phrase's
  while (bar > from + 8 && mean(s.bass, bar - 2, bar) < whole - 0.08) bar--;
  for (let d = 0; d <= 3; d++) for (const b of [bar - d, bar + d]) if ((b - from) % 8 === 0 || labels.at[b]) return { bar: b, step };
  return { bar, step };
}

/** The chapters' starts, from the waveform. */
function fromWave(s: Bars, labels: Labels): Start[] {
  const n = s.bass.length, runs = runsOf(s.drive, labels.at);
  // a groove is a run with drive that has the bass, not the drums alone
  const usual = part(s.bass.filter(function (_, b) { return s.drive[b] >= DRIVE; }), 0.5);
  const grooves = runs.filter(function (r) {
    let k = 0;
    for (let b = r.from; b < r.to; b++) if (s.drive[b] >= DRIVE && s.bass[b] >= 0.85 * usual) k++;
    return r.full && k >= 4;
  });
  if (!grooves.length) return bare(n, labels);
  let end = n; // the last bar that sounds
  while (end > 1 && s.weight[end - 1] < 0.1) end--;

  const out: Start[] = [{ chapter: 'intro', bar: 0, confidence: 0.9 }];
  const stepUp = function (b: number): number { return (mean(s.drive, b, b + 4) - mean(s.drive, b - 4, b) + mean(s.bass, b, b + 4) - mean(s.bass, b - 4, b)) / 0.7; };
  const land = function (gap: number, run: Run, breaks: boolean): number {
    const drop = landing(s, run, labels), build = buildStart(s, gap, drop, run.from);
    if (breaks) out.push({ chapter: 'breakdown', bar: gap, confidence: sure(-stepUp(gap), gap, labels) });
    out.push({ chapter: 'build', bar: build.bar, confidence: build.rise ? sure(0.2 + 0.8 * build.rise, build.bar, labels) : labels.at[build.bar] ? 0.45 : 0.3 });
    const c = sure(stepUp(drop), drop, labels);
    out.push({ chapter: 'drop', bar: drop, confidence: c });
    return drop;
  };

  // the opening
  const first = grooves[0], lead = runs.filter(function (r) { return r.to === first.from && !r.full; })[0];
  let since: number; // the bar the groove (or the peak) that plays now began in
  if (lead && first.from - lead.from >= LONG_BARS) {
    since = land(lead.from, first, lead.from >= BREAK_BARS);
    const build = out[out.length - 2];
    if (lead.from < BREAK_BARS && build.bar - lead.from > FLOAT_BARS) {
      const f = floatStart(s, lead.from, build.bar, labels);
      out.splice(1, 0, { chapter: 'breakdown', bar: f.bar, confidence: Math.min(0.7, sure(f.step, f.bar, labels)) });
    }
  }
  else {
    const open = openingEnd(s, first, usual, labels);
    since = open.bar >= 0 ? open.bar : first.from ? landing(s, first, labels) : 0;
    let c = sure(open.bar >= 0 ? open.step : stepUp(since), since, labels);
    if (since < 4) { // the groove is there from the first bar: rekordbox's Intro, or half of what there is
      const intro = labels.kind.findIndex(function (k) { return k !== 'Intro'; }), room = Math.floor((first.to - first.from) / 2);
      since = intro >= 4 && intro <= Math.min(32, room) ? intro : Math.min(room, 8);
      c = labels.at[since] ? 0.5 : 0.3;
    }
    if (since > 0) out.push({ chapter: 'groove', bar: since, confidence: c });
    else out[0].chapter = 'groove';
  }

  // every stretch without drive between two grooves
  for (let i = 1; i < grooves.length; i++) {
    let from = grooves[i - 1].to, to = grooves[i].from; // the runs may hold a bar or two of groove at their ends
    while (from < to && s.drive[from] >= DRIVE + DRIVE_SOFT) from++;
    while (to > from && s.drive[to - 1] >= DRIVE + DRIVE_SOFT) to--;
    if (to - from < BREAK_BARS) continue;
    const gap = breakStart(s, from, since, to, labels), len = to - gap;
    if (len < LONG_BARS && gap - since < GROOVE_BARS) continue;
    const fall = fallAt(s, since, gap, to, labels);
    if (fall) out.push({ chapter: 'build', bar: fall.build, confidence: sure(fall.rise - 1, fall.build, labels) });
    since = land(fall ? fall.gap : gap, grooves[i], true);
  }

  // the end
  const last = grooves[grooves.length - 1], from = since + 4;
  const down = windDown(s, since, last.to, end, labels);
  const said = labels.kind.indexOf('Outro', Math.max(from + 4, 1));
  let bar: number, c: number;
  if (down.bar >= 0) { bar = down.bar; c = sure(down.step, bar, labels); }
  else if (said >= 0 && end - said >= 4) { bar = said; c = 0.5; }
  else { bar = Math.max(end - OUTRO_BARS, Math.ceil((from + end) / 2)); c = 0.3; }
  if (bar > since && bar < n) out.push({ chapter: 'outro', bar, confidence: c });
  return out;
}

/** The chapters' starts, from rekordbox's phrases alone. */
function fromPhrases(labels: Labels): Start[] {
  const n = labels.kind.length, sureness = 0.35, out: Start[] = [{ chapter: 'intro', bar: 0, confidence: sureness }];
  const calm = function (k: string): boolean { return k === 'Down' || k === 'Up' || k === 'Bridge'; };
  let b = labels.kind.findIndex(function (k) { return k !== 'Intro' && k !== ''; });
  if (b < 0) return bare(n, labels);
  if (b > 0) out.push({ chapter: 'groove', bar: b, confidence: sureness });
  else out[0].chapter = 'groove';
  while (b < n && labels.kind[b] !== 'Outro') {
    if (!calm(labels.kind[b])) { b++; continue; }
    const from = b;
    let down = false;
    while (b < n && calm(labels.kind[b])) { down = down || labels.kind[b] !== 'Up'; b++; }
    if (!down || b - from < BREAK_BARS || b >= n || labels.kind[b] === 'Outro' || from === 0) continue; // only Up: the groove goes on
    const half = Math.floor((b - from) / 2);
    let up = b;
    while (up > b - half && labels.kind[up - 1] === 'Up') up--;
    out.push({ chapter: 'breakdown', bar: from, confidence: sureness }, { chapter: 'build', bar: up < b ? up : b - Math.min(BUILD_BARS, half), confidence: sureness - 0.1 }, { chapter: 'drop', bar: b, confidence: sureness });
  }
  const last = out[out.length - 1].bar, outro = b < n ? b : Math.max(n - OUTRO_BARS, Math.ceil((last + n) / 2));
  if (outro > last && outro < n) out.push({ chapter: 'outro', bar: outro, confidence: b < n ? sureness : 0.2 });
  return out;
}

/** Nothing to go by but the length. */
function bare(n: number, labels: Labels): Start[] {
  if (n < 4) return [{ chapter: 'groove', bar: 0, confidence: 0.1 }];
  const edge = Math.min(LONG_BARS, Math.floor(n / 4)), c = labels.any ? 0.2 : 0.1;
  return [{ chapter: 'intro', bar: 0, confidence: c }, { chapter: 'groove', bar: edge, confidence: c }, { chapter: 'outro', bar: n - edge, confidence: c }];
}

/** Starts to chapters: in order, each up to the next, a drop's 16 beats and then the peak. */
function chaptersOf(starts: Start[], g: Grid): MapChapter[] {
  const out: MapChapter[] = [];
  const add = function (chapter: Chapter, fromBeat: number, confidence: number): void {
    const last = out[out.length - 1];
    if (last && last.fromBeat === fromBeat) out.pop(); // two starts in one bar: the later word
    if (!out.length || out[out.length - 1].chapter !== chapter) out.push({ chapter, fromBeat, toBeat: g.total, confidence });
  };
  starts.forEach(function (s, i) {
    const from = s.bar === 0 ? 0 : g.starts[s.bar]; // the pickup belongs to the first chapter
    add(s.chapter, from, s.confidence);
    const over = g.starts.filter(function (b) { return b > from && b - g.starts[s.bar] >= DROP_BEATS; })[0];
    const next = i + 1 < starts.length ? g.starts[starts[i + 1].bar] : g.total;
    if (s.chapter === 'drop' && over !== undefined && over < next) add('peak', over, s.confidence);
  });
  out.forEach(function (c, i) { if (i + 1 < out.length) c.toBeat = out[i + 1].fromBeat; });
  return out;
}

// ---- The interface -----------------------------------------------------------------------------------------------

/** The same track, from two sources: they may round its length to different seconds. */
export function sameTrack(a: string, b: string): boolean {
  const i = a.lastIndexOf('|'), j = b.lastIndexOf('|');
  return a === b || (i > 0 && a.slice(0, i) === b.slice(0, j) && Math.abs(Number(a.slice(i + 1)) - Number(b.slice(j + 1))) <= 2);
}

/**
 * A correction as somebody typed it: its starts in order, and in words every slip in it. One with a slip is not used,
 * for half a correction could lose a drop. Whatever stands in the file, this never throws.
 * `bars`: how many the track has, where that is known.
 */
export function readCorrection(typed: unknown, bars = Infinity): Correction & { slips: string[] } {
  const c = (typed || {}) as { id?: unknown; starts?: unknown }, slips: string[] = [], starts: Correction['starts'] = [];
  const id = typeof c.id === 'string' ? c.id : '';
  if (!id) slips.push('no id');
  else if (!Array.isArray(c.starts) || !c.starts.length) slips.push('no starts');
  else c.starts.forEach(function (t: unknown, i) {
    const s = (t || {}) as { chapter?: unknown; bar?: unknown }, chapter = s.chapter as Chapter;
    if (CHAPTERS.indexOf(chapter) < 0) slips.push(`start ${i + 1}: there is no chapter ${JSON.stringify(s.chapter)}`);
    else if (typeof s.bar !== 'number' || !(s.bar >= 1 && s.bar <= bars)) slips.push(`${chapter} at bar ${JSON.stringify(s.bar)}: the track has no such bar`);
    // the peak after a drop is made from the drop: one that stands here is what was left behind when the drop was moved
    else if (chapter !== 'peak' || !starts.length || starts[starts.length - 1].chapter !== 'drop') starts.push({ chapter, bar: Math.round(s.bar) });
  });
  starts.sort(function (x, y) { return x.bar - y.bar; });
  // Checked as the chapters it makes: of two starts in one bar the later word counts (chaptersOf). Only a drop stays, whatever comes
  // after it in its bar: that it is lost is a slip
  const made = starts.filter(function (s, i) { return s.chapter === 'drop' || i + 1 === starts.length || starts[i + 1].bar !== s.bar; });
  made.forEach(function (s, i) {
    const next = made[i + 1];
    // every build leads to a drop or falls into a breakdown. One right after a drop that does neither: that drop was moved, or its own taken away (said there)
    if (s.chapter === 'build' && !leads(s.bar, made.slice(i).filter(function (q) { return q.chapter !== 'build'; })[0]) && !(i > 0 && made[i - 1].chapter === 'drop')) slips.push(`the build at bar ${s.bar} leads to no drop and falls into no breakdown`);
    if (s.chapter !== 'drop' || !next) return;
    if (next.bar === s.bar) slips.push(`the drop at bar ${s.bar} is lost: the ${next.chapter} begins in the same bar`);
    else if (next.bar < s.bar + DROP_BEATS / 4) slips.push(`the drop at bar ${s.bar} is cut: the ${next.chapter} begins at bar ${next.bar}`);
    // a second build may follow the peak, if it leads to a drop of its own or falls into a breakdown; else its drop was moved or taken away
    else if (next.chapter === 'build' && !leads(next.bar, made[i + 2])) slips.push(`the build at bar ${next.bar} comes after the drop at bar ${s.bar} and leads to no drop`);
  });
  return { id, starts, slips };
}

/** A build at `bar` leads to a drop, or falls into a breakdown before it is as long as no build is. */
function leads(bar: number, next?: Correction['starts'][0]): boolean {
  return !!next && (next.chapter === 'drop' || (next.chapter === 'breakdown' && next.bar - bar < BUILD_MOST));
}

export function buildMap(a: TrackAnalysis, corrections: Correction[] = []): TrackMap {
  const g = gridOf(a), n = g.starts.length, typed: unknown[] = Array.isArray(corrections) ? corrections : [];
  for (let i = typed.length - 1; i >= 0; i--) { // the last word on a track wins
    const c = readCorrection(typed[i], n);
    if (c.slips.length || !sameTrack(c.id, a.id)) continue;
    const starts = c.starts.map(function (s) { return { chapter: s.chapter, bar: s.bar - 1, confidence: 1 }; });
    if (starts[0].bar > 0) starts.unshift({ chapter: 'intro', bar: 0, confidence: 1 });
    return { id: a.id, chapters: chaptersOf(starts, g), source: 'corrected' };
  }
  const labels = labelsOf(a, g), s = listen(a, g);
  const starts = n < 4 ? bare(n, labels) : s ? fromWave(s, labels) : labels.any ? fromPhrases(labels) : bare(n, labels);
  return { id: a.id, chapters: chaptersOf(starts, g), source: 'computed' };
}

/** The i-th chapter is a build that falls into a breakdown (story.ts, falls). */
export function fallsAt(map: TrackMap, i: number): boolean {
  const next = map.chapters[i + 1];
  return map.chapters[i].chapter === 'build' && !!next && next.chapter === 'breakdown';
}

export function storyAt(map: TrackMap, a: TrackAnalysis, positionMs: number): Told {
  const all = map.chapters, total = all[all.length - 1].toBeat, beat = beatAt(a, positionMs, total);
  let at = 0, toDrop: number | null = null, toBreak: number | null = null, drops = 0;
  for (let i = 0; i < all.length; i++) {
    if (all[i].fromBeat <= beat) { at = i; if (all[i].chapter === 'drop') drops++; }
    else if (all[i].chapter === 'drop') { toDrop = all[i].fromBeat - beat; break; }
    else if (all[i].chapter === 'breakdown' && toBreak === null) toBreak = all[i].fromBeat - beat;
  }
  const c = all[at];
  return {
    chapter: c.chapter, p: clamp01((beat - c.fromBeat) / (c.toBeat - c.fromBeat)),
    beatsIn: beat - c.fromBeat, beatsLeft: Math.max(0, c.toBeat - beat), toDrop, toBreak, drops, vocal: vocalAt(a, positionMs),
  };
}

/** How much a voice sounds: rekordbox's 0..4 steps, evened out over a fifth of a second so it does not flicker. */
function vocalAt(a: TrackAnalysis, ms: number): number {
  const v = a.vocal;
  if (!v || !isFinite(ms)) return 0;
  const x = ms / 1000 * v.perSecond, half = 0.1 * v.perSecond;
  let s = 0, n = 0;
  for (let i = Math.floor(x - half); i <= Math.floor(x + half); i++) { s += i >= 0 && i < v.values.length ? v.values[i] : 0; n++; }
  return clamp01(s / n / 4);
}

/** A TrackAnalysis as the socket and the files in ~/.aphex-live/analysis carry it: there a Uint8Array is base64. */
export function readAnalysis(json: unknown): TrackAnalysis {
  const j = json as TrackAnalysis & { wave: Record<'low' | 'mid' | 'high', string> | null; vocal: { values: string } | null };
  const bytes = function (s: string): Uint8Array {
    const raw = atob(s), out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };
  return Object.assign({}, j as TrackAnalysis, {
    wave: j.wave && { low: bytes(j.wave.low), mid: bytes(j.wave.mid), high: bytes(j.wave.high), perSecond: (j.wave as { perSecond: number }).perSecond },
    vocal: j.vocal && { values: bytes(j.vocal.values), perSecond: j.vocal.perSecond },
  });
}
