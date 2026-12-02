// The groove unheard: the kick beats read in lanes. On six of ten real tracks the page rested in its calm shows
// while the full groove played: the beat clock sat on the offbeat (the offbeat's hats and bass outweighed a kick
// that makes no jump under a full bass), or the kick stood under a dB over the full-level rolling bass before it.
// One mechanism, one table per class, each on an engine fed hops at chosen places on its beat clock (150 BPM:
// a beat is 400 ms, 0.1 beat 40 ms): the kick beats it counts, and where.
//
//   the offbeat lane and its room gate: a kick half a beat from the clock's beat is read on the offbeat lane,
//     against KB_LANE_ROOM of the room's loud level (a rolling or offbeat bass with no kick peaks at 1.1 to 1.4)
//   the gap: a peak stands over the bass in the KB_GAP0 beat before its beat, not over the last beat's tail
//   the hold: within KB_HOLD beats of a kick beat its run proved, a single kick beat counts
// The place's 40 ms and the loud relief are kickBeat's own (test/kick-beat.test.ts). The kick effects and the
// drop's flash stay on the kick test: the last test here, on a row of the table (test/harness/rows.ts).

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { AudioEngine, KB_GAP0, KB_HOLD, KB_LANE_ROOM, KB_LANES, KICK_WAIT } from '../src/visualizer/audio';
import { run } from './harness/run';
import { kickLaneRows } from './harness/rows';
import { SR, setRate } from './harness/synth';

const BPM = 150;
const HOP = 512 / 48000;
/** The harness's frame (60 fps). */
const FRAME_DT = 1 / 60;

interface Engine {
  bpm: number; frameDt: number; bassRef: number; beatPos: number; beatKick: number; lastKick: number; beatKickTimes: number[];
  readBeat(t: number, now: number, eB: number, dB: number, click: number): void; kbOver(): void;
}

/**
 * A kick's bass in the band, `x` beats from its start: a floor (dB) before it, a rise to `peak` `at` beat in, the
 * peak held for two hops (so a hop lands on it), then a fall.
 */
function kickDb(x: number, peak: number, floor = -30, at = 0.2): number {
  if (x < 0) return floor;
  if (x < at) return floor + (peak - floor) * x / at;
  if (x < at + 0.06) return peak;
  return Math.max(floor, peak - 40 * (x - at - 0.06));
}

interface Hop { dB: number; click: number }
/**
 * Feeds an engine hops from clock place `from` to `to` (beats), one hop at a time, the bass level and the click
 * of each from `shape(pos)`; `at(pos, e)` is called before each hop (a seam). The room's loud bass level is
 * `ref` dB. Returns the kick beats it counted, as clock places of their peaks.
 */
function feed(shape: (pos: number) => Hop, ref: number, from = -0.5, to = 10, at?: (pos: number, e: Engine) => void): number[] {
  const e = new AudioEngine() as unknown as Engine;
  e.bpm = BPM; e.frameDt = 0; e.bassRef = Math.pow(10, ref / 10);
  const step = HOP * BPM / 60;
  let clock = 0;
  const t0 = -from * 60 / BPM;
  for (let p = from; p < to; p += step) {
    clock = t0 + p * 60 / BPM;
    if (at) at(p, e);
    const h = shape(p);
    e.beatPos = p;
    e.readBeat(clock, clock, Math.pow(10, h.dB / 10), h.dB, h.click);
  }
  return e.beatKickTimes.map(function (t) { return (t - t0) * BPM / 60; });
}

/** A kick on every beat at clock place `phase` + n: its bass rising to `peak` dB, its click at its start. */
function kicks(phase: number, peak: number, click = 10): (pos: number) => Hop {
  return function (pos: number): Hop {
    const x = pos - phase - Math.floor(pos - phase + 0.5);
    return { dB: kickDb(x, peak), click: Math.abs(x) < 0.05 ? click : 0 };
  };
}

/** The room's loud bass level (dB) that a peak at `peak` dB is `over` times. */
function ref(peak: number, over: number): number { return peak - 10 * Math.log10(over); }

test('the lanes are the clock\'s beat and its offbeat; off the beat a peak is read against 1.6 of the room', function () {
  assert.deepEqual(KB_LANES, [0, 0.5]);
  assert.equal(KB_LANE_ROOM, 1.6);
  assert.equal(KB_GAP0, -0.2);
  assert.equal(KB_HOLD, 8);
});

// The offbeat lane and its room gate (a kick's peak -10 dB, its click at its start; 10 beats read)
//
//   #   the kick lies                peak/room  click | kick beats  why
//   O1  on the clock's beat          1.0        10    | yes         the clock's own lane, as before
//   O2  on the clock's beat          0.98       10    | no          under the room's loud level
//   O3  on the clock's offbeat       1.65       10    | yes         the offbeat lane: the clock half a beat off the kick (main: none)
//   O4  on the clock's offbeat       1.55       10    | no          an offbeat or rolling bass at 1.1 to 1.5 of the room is no kick
//   O5  on the clock's offbeat       2          0     | no          no click: no kick on any lane
interface LaneRow { n: string; phase: number; over: number; click: number; kick: boolean; why: string }
const LANES: LaneRow[] = [
  { n: 'O1', phase: 0, over: 1.0, click: 10, kick: true, why: 'on the clock\'s beat: the clock\'s own lane' },
  { n: 'O2', phase: 0, over: 0.98, click: 10, kick: false, why: 'on the clock\'s beat, under the room\'s loud level' },
  { n: 'O3', phase: 0.5, over: 1.65, click: 10, kick: true, why: 'on the clock\'s offbeat at 1.65 of the room: the offbeat lane' },
  { n: 'O4', phase: 0.5, over: 1.55, click: 10, kick: false, why: 'on the clock\'s offbeat at 1.55 of the room: an offbeat bass, no kick' },
  { n: 'O5', phase: 0.5, over: 2, click: 0, kick: false, why: 'on the clock\'s offbeat with no click' },
];
for (const r of LANES) {
  test('the offbeat lane, row ' + r.n + ': ' + r.why, function () {
    const got = feed(kicks(r.phase, -10, r.click), ref(-10, r.over));
    if (!r.kick) { assert.deepEqual(got, [], 'no kick beat'); return; }
    // From the third steady one, every kick: its peak 0.2 beat after it, on its own lane
    assert.ok(got.length >= 6, 'kick beats counted: ' + got.length);
    for (const p of got) assert.ok(Math.abs(p - r.phase - Math.round(p - r.phase) - 0.2) < 0.03, 'a kick beat at the kick\'s peak (clock place ' + p.toFixed(3) + ')');
  });
}

// The gap: the bass a peak stands over is the bass in the KB_GAP0 (0.2) beat before its beat's window, not the last
// beat's tail (a kick beat on the clock's beat, its peak -10 dB at 1.2 of the room: no loud relief; 10 beats read)
//
//   #   held bass between the beats      | kick beats  why
//   G1  none                             | yes         the floor, 20 dB under the peak
//   G2  -10.5 dB from 0.5 to 0.75 beat   | yes         the last beat's bass, 0.5 dB under the peak, ends before the gap (main: none)
//   G3  -10.5 dB from 0.8 to 0.95 beat   | no          the bass just before the beat, as loud: the peak does not stand
//   G4  -10.5 dB from 0.5 to 0.86 beat   | no          ending inside the gap
//   G5  -11 dB from 0.8 to 0.95 beat     | yes         1 dB under the peak just before the beat: stands
interface GapRow { n: string; held: [number, number, number] | null; kick: boolean; why: string }
const GAPS: GapRow[] = [
  { n: 'G1', held: null, kick: true, why: 'no bass between the beats' },
  { n: 'G2', held: [-10.5, 0.5, 0.75], kick: true, why: 'the last beat\'s bass, as loud, ends before the gap' },
  { n: 'G3', held: [-10.5, 0.8, 0.95], kick: false, why: 'the bass just before the beat, as loud' },
  { n: 'G4', held: [-10.5, 0.5, 0.86], kick: false, why: 'the last beat\'s bass ending inside the gap' },
  { n: 'G5', held: [-11, 0.8, 0.95], kick: true, why: 'the bass just before the beat, 1 dB under the peak' },
];
for (const r of GAPS) {
  test('the gap, row ' + r.n + ': ' + r.why, function () {
    const k = kicks(0, -10);
    const shape = function (pos: number): Hop {
      const h = k(pos);
      if (!r.held) return h;
      const u = pos - Math.floor(pos); // beats after the clock's beat
      return u >= r.held[1] && u < r.held[2] ? { dB: Math.max(h.dB, r.held[0]), click: h.click } : h;
    };
    const got = feed(shape, ref(-10, 1.2));
    if (r.kick) assert.ok(got.length >= 6, 'kick beats counted: ' + got.length);
    else assert.deepEqual(got, [], 'no kick beat');
  });
}

// The hold: three steady kick beats on the clock's beat (beats 0 to 2: a run proves its kick beat), silence, then
// one kick at beat `k` (its run starts again: one). It counts within KB_HOLD (8) beats of the proven one; a seam
// (kbOver) ends the hold. Its peak -10 dB at 1.2 of the room.
//
//   #   the single kick       | counted  why
//   H1  beat 3, 60 ms earlier | yes      the next beat, its place moved past 40 ms: run 1, inside the hold (main: no)
//   H2  beat 9                | yes      7 beats after the proven one
//   H3  beat 11               | no       9 beats after: the hold is over
//   H4  beat 4, after a seam  | no       a seam at beat 2.6 ends the hold
//   H5  beat 4, no run before | no       a single kick beat with no run proven before it never counts
interface HoldRow { n: string; k: number; at: number; seam: boolean; run: boolean; counted: boolean; why: string }
const HOLDS: HoldRow[] = [
  { n: 'H1', k: 3, at: 0.05, seam: false, run: true, counted: true, why: 'the next beat, its place moved 60 ms' },
  { n: 'H2', k: 9, at: 0.2, seam: false, run: true, counted: true, why: '7 beats after the proven one' },
  { n: 'H3', k: 11, at: 0.2, seam: false, run: true, counted: false, why: '9 beats after the proven one' },
  { n: 'H4', k: 4, at: 0.2, seam: true, run: true, counted: false, why: 'after a seam' },
  { n: 'H5', k: 4, at: 0.2, seam: false, run: false, counted: false, why: 'no run proven before it' },
];
for (const r of HOLDS) {
  test('the hold, row ' + r.n + ': ' + r.why, function () {
    const shape = function (pos: number): Hop {
      const n = Math.floor(pos + 0.5), x = pos - n;
      const steady = r.run && n >= 0 && n <= 2;
      if (!steady && n !== r.k) return { dB: -30, click: 0 };
      return { dB: kickDb(x, -10, -30, n === r.k ? r.at : 0.2), click: Math.abs(x) < 0.05 ? 10 : 0 };
    };
    let cut = false;
    const got = feed(shape, ref(-10, 1.2), -0.5, r.k + 1, function (pos, e) { if (r.seam && !cut && pos >= 2.6) { cut = true; e.kbOver(); } });
    const single = got.filter(function (p) { return p > r.k - 0.5; });
    if (r.run && !r.seam) assert.equal(got.filter(function (p) { return p < 2.5; }).length, 1, 'the run proves its kick beat on beat 2');
    assert.equal(single.length, r.counted ? 1 : 0, 'the single kick at beat ' + r.k + (r.counted ? ' counts' : ' does not count'));
  });
}

test('a kick beat on any lane fires no kick effects and no flash: both stay on the kick test\'s kick', function () {
  const row = kickLaneRows().filter(function (x) { return /a breakdown on a pad, then the groove back/.test(x.name); })[0];
  assert.ok(row, 'the offbeat return row');
  const was = SR;
  setRate(48000);
  const testKick: number[] = [], clicks: number[] = [], beatKick: number[] = [], flashes: { t: number; kickAgo: number }[] = [];
  let lk = -1e9, bk = -1e9;
  let r: ReturnType<typeof run>;
  try {
    r = run(row.track, {
      probe: function (t, eng, _d, f) {
        const e = eng as unknown as Engine;
        if (e.lastKick !== lk) { lk = e.lastKick; testKick.push(t); clicks.push(e.lastKick); }
        if (e.beatKick !== bk) { bk = e.beatKick; beatKick.push(t); }
        if (f.onDrop) flashes.push({ t: t, kickAgo: t - e.lastKick });
      },
    });
  } finally { setRate(was); }
  // The lanes heard the groove (kick beats counted all through it), the kick test hardly a kick
  assert.ok(beatKick.length > 60, 'kick beats counted: ' + beatKick.length);
  assert.ok(testKick.length < 5, 'the kick test\'s kicks: ' + testKick.length);
  // Every frame that fires the kick effects is the frame of a kick the kick test heard, the frame its click (lastKick)
  // falls in: the effects fire on the click, and the kick test may hear the kick's bass up to KICK_WAIT after it (PR 77)
  assert.equal(r.kicks.length, clicks.length, 'the kick effects fire on the kick test\'s kicks only (frames ' + r.kicks.join(', ') + '; clicks ' + clicks.join(', ') + ')');
  r.kicks.forEach(function (t, i) { assert.ok(t >= clicks[i] && t - clicks[i] < FRAME_DT + HOP, 'the kick effects at ' + t.toFixed(3) + ' s, the kick test\'s kick\'s click at ' + clicks[i].toFixed(3) + ' s'); });
  testKick.forEach(function (t, i) { assert.ok(t - clicks[i] < KICK_WAIT + FRAME_DT + HOP, 'the kick test hears the kick of ' + clicks[i].toFixed(3) + ' s at ' + t.toFixed(3) + ' s, within KICK_WAIT of its click'); });
  // The drop's flash comes on the kick test's kick (heard within the quarter second), at the return
  assert.equal(flashes.length, 1, 'one flash');
  assert.ok(flashes[0].kickAgo < 0.25, 'on the kick test\'s kick (' + flashes[0].kickAgo.toFixed(3) + ' s before)');
  assert.ok(Math.abs(flashes[0].t - row.track.returns[0]) < 0.25, 'at the return');
  if (row.done) row.done();
});
