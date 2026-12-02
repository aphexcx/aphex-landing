// Kick beats across a seam (round 2 of the kick test, the gate's r1 minors 3 and 4; round 3, r2 minor 3):
// the beat reading keeps nothing across a seam. Nothing arrives for a while (the beats in it skipped), a
// new input, a drop that moves the clock back onto its downbeat, a clock that steps back across a beat's
// edge, the page drawing no frame for a while (a hidden tab, a long hitch: the queued hops are thrown away
// and the clock offset measured again): after each,
// no beat is judged on hops from before it and the run of kick beats starts over (a clock stepping back
// within a beat is no seam: the beat being read goes on). One table; each seam made for real (the
// harness's stall and drop) or, where the harness cannot make it, on an engine fed hops at chosen places.
// Every lane of the kick beats (the clock's beat and its offbeat) is held to it.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { AudioEngine } from '../src/visualizer/audio';
import { run } from './harness/run';
import { SR, setRate, Track } from './harness/synth';

const BPM = 150;

interface Lane { shift: number; beat: number; run: number; maxT: number }
interface Engine {
  lanes: Lane[]; bpm: number; beatPos: number; frameDt: number; bassRef: number;
  judgeBeat(L: Lane, t: number): void; readBeat(t: number, now: number, eB: number, dB: number, click: number): void; use(inp: unknown): void;
}
/**
 * One beat judged: when (the signal's time), on which lane (its shift), which of the lane's beats, its peak's
 * time, the run after it, and the time of the first hop it was read from (0 where not recorded).
 */
interface Judged { at: number; lane: number; beat: number; peak: number; run: number; from: number }

/**
 * Records every beat the engine judges (its private judgeBeat, wrapped), and from which hop each lane's beat's
 * reading began (readBeat wrapped: a reading begins where the lane's beat changes).
 */
function recordJudged(e: Engine, log: Judged[]): void {
  const orig = e.judgeBeat, read = e.readBeat;
  const from = new Map<Lane, number>();
  e.readBeat = function (t: number, now: number, eB: number, dB: number, click: number): void {
    const before = e.lanes.map(function (L) { return L.beat; });
    read.call(e, t, now, eB, dB, click);
    e.lanes.forEach(function (L, i) { if (L.beat !== before[i] || !from.has(L)) from.set(L, t); });
  };
  e.judgeBeat = function (L: Lane, t: number): void {
    const beat = L.beat, peak = L.maxT;
    orig.call(e, L, t);
    log.push({ at: performance.now() / 1000, lane: L.shift, beat: beat, peak: peak, run: L.run, from: from.has(L) ? from.get(L)! : -1 });
  };
}

/** Bars b0 to b1 of a late-bass groove (its sub peaks 85 ms after the click) from t0. */
function lateBars(tr: Track, t0: number, bpm: number, b0: number, b1: number): void {
  const bs = 60 / bpm;
  for (let b = b0 * 4; b < b1 * 4; b++) {
    const t = t0 + b * bs;
    tr.lateKick(t, 0.6, 0.085, 50, 0.3);
    for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
    tr.rollNote(t + bs / 4, bs * 0.62, 0.15, 55, 0.04);
  }
}

/** A white-box engine fed hops directly at chosen clock places: a late kick's bass shape on every beat. */
function fedEngine(): { e: Engine; log: Judged[]; feed: (pos: number) => void; now: () => number } {
  const e = new AudioEngine() as unknown as Engine;
  e.bpm = BPM; e.frameDt = 0; e.bassRef = Math.pow(10, -1.2);
  const log: Judged[] = [];
  let clock = 0;
  const orig = e.judgeBeat;
  e.judgeBeat = function (L: Lane, t: number): void {
    const beat = L.beat, peak = L.maxT;
    orig.call(e, L, t);
    log.push({ at: clock, lane: L.shift, beat: beat, peak: peak, run: L.run, from: 0 });
  };
  const feed = function (pos: number): void {
    clock += 512 / 48000;
    const off = pos - Math.round(pos);
    // The bass: low before the beat (-30 dB), rising to its peak (-10 dB) 0.2 beat in, then falling away
    const dB = off < 0 ? -30 : off < 0.2 ? -30 + 100 * off : -10 - 40 * (off - 0.2);
    e.beatPos = pos;
    e.readBeat(clock, clock, Math.pow(10, dB / 10), dB, Math.abs(off) < 0.05 ? 10 : 0);
  };
  return { e: e, log: log, feed: feed, now: function () { return clock; } };
}

/** Feeds hops from clock place a to b (beats), a hop at a time (512 samples at 48 kHz, 150 BPM). */
function feedSpan(feed: (pos: number) => void, a: number, b: number): void {
  const step = 512 / 48000 * BPM / 60;
  for (let p = a; p < b; p += step) feed(p);
}

interface Seam { seam: string; check: () => void }
const SEAMS: Seam[] = [
  {
    seam: 'the page draws no frame for 2 s (a hidden tab or a long hitch: the hops queued in it are dropped)',
    check: function () {
      // A late-bass groove at 150 BPM, no frame drawn from 18.95 to 20.95 s (mid-beat); the audio goes on
      const was = SR; setRate(48000);
      const log: Judged[] = [];
      try {
        const tr = new Track(30, 131);
        lateBars(tr, 0.5, 150, 0, 18);
        let wrapped = false;
        run(tr, { renderStalls: [[18.95, 20.95]], probe: function (_t, eng) { if (!wrapped) { recordJudged(eng as unknown as Engine, log); wrapped = true; } } });
      } finally { setRate(was); }
      const after = log.filter(function (j) { return j.at >= 20.95; });
      assert.ok(after.length > 10, 'beats are read after the gap');
      // The frame after the gap keeps the last second of hops (from 19.95 s): no reading begun before is judged
      const stale = after.filter(function (j) { return j.from < 19.9 || j.peak < 19.9; });
      assert.deepEqual(stale, [], 'no beat judged after the gap was read from hops before the ones it kept');
      for (const j of after.slice(0, 2)) assert.ok(j.run <= 1, 'the run starts over after the gap (lane ' + j.lane + ', its first beat after it: run ' + j.run + ')');
    },
  },
  {
    seam: 'nothing arrives for 2.9 s (an input stall, the beats in it skipped)',
    check: function () {
      // The gate's case: a late-bass groove at 150 BPM, the input dead from 18.95 to 21.85 s (mid-beat)
      const was = SR; setRate(48000);
      const log: Judged[] = [];
      try {
        const tr = new Track(30, 131);
        lateBars(tr, 0.5, 150, 0, 18);
        let wrapped = false;
        run(tr, { stalls: [[18.95, 21.85]], probe: function (_t, eng) { if (!wrapped) { recordJudged(eng as unknown as Engine, log); wrapped = true; } } });
      } finally { setRate(was); }
      const after = log.filter(function (j) { return j.at > 21.85; });
      assert.ok(after.length > 10, 'beats are read after the stall');
      const stale = after.filter(function (j) { return j.from < 21.85 || j.peak < 21.85; });
      assert.deepEqual(stale, [], 'no beat judged after the stall was read from hops before its end');
      for (const j of after.slice(0, 2)) assert.ok(j.run <= 1, 'the run starts over after the stall (lane ' + j.lane + ', its first beat after it: run ' + j.run + ')');
    },
  },
  {
    seam: 'a new input (use)',
    check: function () {
      // The input changes 0.3 beat into beat 4, after its bass peaked
      const { e, log, feed, now } = fedEngine();
      feedSpan(feed, -0.5, 4.3);
      assert.ok(e.lanes[0].run >= 3, 'a run of steady kick beats before the new input');
      const was = log.length, at = now();
      e.use({ ctx: { sampleRate: 48000 }, proc: {}, nodes: [] });
      feedSpan(feed, 4.3, 5.45);
      const after = log.slice(was);
      assert.deepEqual(after.filter(function (j) { return j.peak < at; }), [], 'no beat judged after the new input holds a peak from before it');
      for (const j of after.slice(0, 2)) assert.ok(j.run <= 1, 'the run starts over (lane ' + j.lane + ', its first beat after it: run ' + j.run + ')');
      const five = after.filter(function (j) { return j.lane === 0 && j.beat === 5; });
      assert.equal(five.length === 1 && five[0].run, 1, 'the next whole beat is read and starts a new run');
    },
  },
  {
    seam: 'a drop moves the clock back onto its downbeat',
    check: function () {
      // A late-bass groove, a breakdown on a pad, and the return 0.3 beat off the clock the groove left (the
      // gate's case): the drop comes 0.42 beat into a beat already read, and moves the clock back onto it
      const bpm = 128, bs = 60 / bpm, bar = 4 * bs;
      const was = SR; setRate(48000);
      const log: Judged[] = [];
      let drop = -1, dropBeat = NaN;
      try {
        const back = 0.5 + 24 * bar + 0.3 * bs;
        const tr = new Track(back + 8 * bar + 1, 137);
        lateBars(tr, 0.5, bpm, 0, 16);
        tr.pad(0.5 + 16 * bar, back, 0.05);
        lateBars(tr, back, bpm, 0, 8);
        let wrapped = false;
        run(tr, {
          probe: function (t, eng, _d, f) {
            if (!wrapped) { recordJudged(eng as unknown as Engine, log); wrapped = true; }
            if (f.onDrop && drop < 0) { drop = t; dropBeat = Math.round(f.beatPos); }
          },
        });
      } finally { setRate(was); }
      assert.ok(drop > 0, 'the return drops');
      const after = log.filter(function (j) { return j.at > drop; });
      const own = after.filter(function (j) { return j.lane === 0; });
      assert.equal(own[0].beat, dropBeat, 'the drop\'s own beat is read');
      for (const j of after.slice(0, 2)) assert.ok(j.peak >= drop - 0.02, 'from hops after the drop only (lane ' + j.lane + ': its peak at ' + j.peak.toFixed(3) + ', the drop at ' + drop.toFixed(3) + ')');
    },
  },
  {
    seam: 'the clock steps back across a beat\'s edge',
    check: function () {
      const { e, log, feed } = fedEngine();
      feedSpan(feed, -0.5, 3.52);   // three beats read, the fourth just begun (n = 4 from 3.5)
      const runBefore = e.lanes[0].run;
      assert.ok(runBefore >= 3, 'a run before the step');
      feed(3.49);                   // the clock steps back across 3.5: beat 3's side again
      feedSpan(feed, 3.53, 4.45);   // and on: beat 4 is read whole
      const four = log.filter(function (j) { return j.lane === 0 && j.beat === 4; });
      assert.equal(four.length, 1, 'beat 4 is judged once');
      assert.equal(four[0].run, runBefore + 1, 'and goes on with the run');
    },
  },
];

for (const s of SEAMS) test('a seam starts the reading over: ' + s.seam, s.check);
