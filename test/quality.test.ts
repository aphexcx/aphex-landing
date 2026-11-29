// The adaptive quality, over frame-time traces of a vsync display: it comes back up, settles, and measures
// against the display's own cadence.
//
// The traces are modelled, not recorded: a frame that costs c ms of GPU time at quality q costs c*q*q (the
// work follows the pixels), and a display of period P shows it after P*ceil(c*q*q/P), with a little jitter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quality, STEPS } from '../src/visualizer/quality';

/** cost: GPU ms a frame at full quality, or a function of the time (s) into the phase. */
interface Phase { sec: number; hz: number; cost: number | ((t: number) => number); display?: boolean }
interface Run { qs: number[]; changes: number; lostSec: number; seconds: number; final: number }

function rand(seed: number): () => number {
  let s = seed;
  return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Plays the phases through a governor; per second: its quality, and whether that second kept the pacing. */
function play(phases: Phase[], g: Quality, fromSec?: number): Run {
  const r = rand(7);
  let t = 0, changes = 0;
  const qs: number[] = [];
  let lostSec = 0, seconds = 0;
  for (const ph of phases) {
    if (ph.display) g.displayChanged();
    const P = 1000 / ph.hz;
    const start = t, end = t + ph.sec;
    let secT = Math.floor(t), secSum = 0, secN = 0;
    while (t < end) {
      const cost = typeof ph.cost === 'number' ? ph.cost : ph.cost(t - start);
      const work = cost * g.q * g.q;
      const ms = P * Math.max(1, Math.ceil(work / P - 1e-9)) + (r() - 0.5) * 0.4;
      t += ms / 1000;
      secSum += ms; secN++;
      if (g.frame(t, ms)) changes++;
      if (Math.floor(t) !== secT) {
        qs.push(g.q);
        if (t >= (fromSec || 0)) { seconds++; if (secSum / secN > 1.2 * Math.max(P, 1000 / 60)) lostSec++; }
        secT = Math.floor(t); secSum = 0; secN = 0;
      }
    }
  }
  return { qs, changes, lostSec, seconds, final: g.q };
}

interface Row {
  name: string;
  phases: Phase[];
  /** The quality it must end on. */
  final: number;
  /** At most this many changes over the run. */
  changes: number;
  /** Seconds after this one are judged: at most `lost` of them may miss the pacing. */
  from: number;
  lost: number;
  check?: (run: Run) => void;
}

const MIN = 60;
const ROWS: Row[] = [
  {
    name: 'a light scene after a heavy one (60 Hz): it comes back up to full',
    phases: [{ sec: 60, hz: 60, cost: 40 }, { sec: 180, hz: 60, cost: 8 }],
    final: 1, changes: 16, from: 0, lost: 25,
    check: function (run) {
      assert.ok(Math.min.apply(null, run.qs.slice(0, 60)) < 0.7, 'the heavy scene lowered it');
      const back = run.qs.indexOf(1, 60);
      assert.ok(back > 0 && back < 60 + 60, 'full quality again ' + (back - 60) + ' s into the light scene');
    },
  },
  {
    name: 'a scene on the edge (60 Hz): it settles one step down, and tries less and less often',
    phases: [{ sec: 10 * MIN, hz: 60, cost: 21 }],
    final: STEPS[1], changes: 20, from: 30, lost: 20,
    check: function (run) {
      // the last ten minutes' tries are at least two minutes apart
      let tries = 0;
      for (let i = 1; i < run.qs.length; i++) if (run.qs[i] > run.qs[i - 1] && i > 5 * MIN) tries++;
      assert.ok(tries <= 3, tries + ' tries in the second five minutes');
    },
  },
  {
    name: 'a 120 Hz display, a light scene: full quality, untouched',
    phases: [{ sec: 120, hz: 120, cost: 6 }],
    final: 1, changes: 0, from: 0, lost: 0,
  },
  {
    name: 'a 120 Hz display, a scene that keeps 60 a second: full quality, untouched',
    phases: [{ sec: 120, hz: 120, cost: 12 }],
    final: 1, changes: 0, from: 0, lost: 0,
  },
  {
    name: 'a 120 Hz display, a scene that cannot keep 60: one step down, and it stays there',
    phases: [{ sec: 5 * MIN, hz: 120, cost: 20 }],
    final: STEPS[1], changes: 14, from: 20, lost: 14,
  },
  {
    name: 'a 30 Hz screen (4K over an old HDMI), a light scene: full quality, after two steps down for a few seconds',
    phases: [{ sec: 120, hz: 30, cost: 8 }],
    final: 1, changes: 3, from: 0, lost: 0,
    check: function (run) { assert.ok(Math.min.apply(null, run.qs) >= STEPS[2], 'never below ' + STEPS[2]); },
  },
  {
    name: 'a 50 Hz screen, a light scene: full quality, after two steps down for a few seconds',
    phases: [{ sec: 120, hz: 50, cost: 8 }],
    final: 1, changes: 3, from: 0, lost: 0,
    check: function (run) { assert.ok(Math.min.apply(null, run.qs) >= STEPS[2], 'never below ' + STEPS[2]); },
  },
  {
    name: 'a 144 Hz display, a light scene: full quality, untouched',
    phases: [{ sec: 120, hz: 144, cost: 5 }],
    final: 1, changes: 0, from: 0, lost: 0,
  },
  {
    name: 'the browser drops to 30 a second (saving energy) with no display event: no needless drop',
    phases: [{ sec: 60, hz: 60, cost: 8 }, { sec: 240, hz: 30, cost: 8 }],
    final: 1, changes: 3, from: 0, lost: 0,
    check: function (run) { assert.ok(Math.min.apply(null, run.qs) >= STEPS[2], 'never below ' + STEPS[2]); },
  },
  {
    name: 'and back to 60 a second with no display event: the heavier scene that comes next is stepped down',
    phases: [{ sec: 60, hz: 30, cost: 8 }, { sec: 20, hz: 60, cost: 8 }, { sec: 120, hz: 60, cost: 30 }],
    final: STEPS[2], changes: 14, from: 120, lost: 4,
  },
  {
    name: 'sustained 4 frames a second: it steps down as far as it can',
    phases: [{ sec: 60, hz: 60, cost: 250 }],
    final: STEPS[STEPS.length - 1], changes: 6, from: 0, lost: 60,
  },
  {
    name: 'a scene heavy for 6 s of every 18: it settles, not flapping',
    phases: [{ sec: 6 * MIN, hz: 60, cost: function (t: number) { return t % 18 < 6 ? 30 : 8; } }],
    final: STEPS[2], changes: 24, from: 0, lost: 60,
    check: function (run) {
      let ch = 0;
      for (let i = 3 * MIN + 1; i < run.qs.length; i++) if (run.qs[i] !== run.qs[i - 1]) ch++;
      assert.ok(ch <= 4, ch + ' changes in the last three minutes');
    },
  },
  {
    name: 'a machine that never keeps up, from the first frame (60 Hz): it finds the cadence and steps down',
    phases: [{ sec: 120, hz: 60, cost: 30 }],
    final: STEPS[2], changes: 12, from: 40, lost: 4,
  },
  {
    name: 'the window moves from a 60 Hz panel to a 30 Hz screen: no needless drop',
    phases: [{ sec: 60, hz: 60, cost: 8 }, { sec: 120, hz: 30, cost: 8, display: true }],
    final: 1, changes: 3, from: 0, lost: 0,
  },
  {
    name: 'the window moves from a 120 Hz panel to a 60 Hz projector: no needless drop',
    phases: [{ sec: 60, hz: 120, cost: 6 }, { sec: 120, hz: 60, cost: 6, display: true }],
    final: 1, changes: 0, from: 0, lost: 0,
  },
];

for (const row of ROWS) {
  test(row.name, function (t) {
    const run = play(row.phases, new Quality(), row.from);
    t.diagnostic('ends at ' + run.final + ', ' + run.changes + ' changes, ' + run.lostSec + ' of ' + run.seconds + ' s lost the pacing');
    assert.equal(run.final, row.final, 'ends at ' + run.final);
    assert.ok(run.changes <= row.changes, run.changes + ' changes');
    assert.ok(run.lostSec <= row.lost, run.lostSec + ' of ' + run.seconds + ' seconds lost the pacing');
    if (row.check) row.check(run);
  });
}

test('a hitch (a shader compiling) does not lower the quality', function () {
  const g = new Quality();
  let t = 0;
  for (let i = 0; i < 60 * 30; i++) {
    const ms = i % 300 === 150 ? 400 : 1000 / 60;
    t += ms / 1000;
    g.frame(t, ms);
  }
  assert.equal(g.q, 1);
});
