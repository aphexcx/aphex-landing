// The adaptive quality, over the frame model the gate used: a frame that costs `fixed + cost x q^2` ms of
// work (the cost follows the pixels) is shown on the first refresh of the screen at or after its work is
// done, so its interval is the screen's period times a whole number, with a little jitter.
//
// THE PROPERTY: for every screen in {60, 50, 30 Hz} (and, judged against 60 a second, {75, 120, 144 Hz}), every
// start step, a fixed cost of 0 or 5 ms, a cost that crosses every refresh boundary at every step, and a share
// of heavier frames (none, rare, or enough to stutter), the governor comes to THE HIGHEST STEP THAT HOLDS THE
// SCREEN'S OWN RATE (the lowest step when none does) within SETTLE seconds and stays there; and after a change
// of scene cost, or of screen with or without a display event, it comes there again within the stated time.
// "Stays" allows the measuring sweeps the governor states (3 s each: every five minutes on a slow screen, and
// while no step holds the rate, its spacing doubling from one minute to eight); they are left out of the count,
// and must stay under 5% of the time. A step holds the rate when its frames are shown within the target (one
// period; on a screen faster than 60 Hz as many whole periods as 16.7 ms holds), all but a rare few: STUTTER or
// more of them late is a stutter an audience sees (Lattice on a 4K screen drops 7.6%), a rare late frame is
// not (a rare share is one late frame a second at most). Once on that step the governor never goes below it, and
// it steps at most CALM times after settling: a step up on trial that brings the late frames back is taken back,
// and its wait doubles. The same claims hold on every rate in RATES with timing jitter and a frame a second off
// the grid (the second table below): a threshold never hangs on one noisy interval.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quality, lateAfter, screenPeriod, secondPeriod, STEPS } from '../src/visualizer/quality';

const LAST = STEPS.length - 1;
const SETTLE = 70;       // seconds from the start or from a change of scene or of display
const SETTLE_NO_EVENT = 380; // ... from a screen that got faster without telling (its five-minute check)
const HOLD = 0.95;       // the share of the seconds after that spent on the right step
const STUTTER = 0.05;    // this share of a second's frames late, or more, is a stutter: 3 a second at 60 a second (one alone never is)
const CALM = 6;          // steps after settling, at most (three step-up tries; a try every wait of 8 s would be 20)

interface Phase {
  sec: number;
  hz: number;
  /** ms of work at full quality on top of `fixed`, or a function of the time (s) into the phase. */
  cost: number | ((t: number) => number);
  fixed?: number;
  /** A display event at the start of the phase (a new display: its size or ratio changed). */
  display?: boolean;
  /** A new scene at the start of the phase. */
  scene?: boolean;
  /** Each frame's work varies by up to this share, either way. */
  wobble?: number;
  /** That share of the frames (at random) does `factor` times the work: a late frame wherever it no longer fits a period. */
  spikes?: Spikes;
  /** The timing noise on each interval; without it, uniform within 0.2 ms either way (the table as it was built). */
  jitter?: Jitter;
  /** One frame a second comes this many ms after its refresh: off the screen's grid of periods. */
  offGrid?: number;
}
interface Spikes { share: number; factor: number }
/** Gaussian with this sigma (ms), or uniform within this (ms) either way; {} is none. */
interface Jitter { gauss?: number; uniform?: number }

function rand(seed: number): () => number {
  let s = seed;
  return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Timing noise for one interval (ms). */
function noise(j: Jitter | undefined, r: () => number): number {
  if (!j) return (r() - 0.5) * 0.4;
  if (j.gauss) return j.gauss * Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  if (j.uniform) return (r() - 0.5) * 2 * j.uniform;
  return 0;
}

/**
 * The highest step that holds the screen's own rate (60 a second at most), else the lowest. A frame holds it when
 * it is shown within the target: one period, or on a screen faster than 60 Hz as many whole periods as 16.7 ms
 * holds (two at 120 Hz, one at 75 Hz, two at 144 Hz).
 */
function best(hz: number, cost: number, fixed: number, spikes?: Spikes): number {
  const a = allowed(hz);
  for (let L = 0; L <= LAST; L++) {
    const work = fixed + cost * STEPS[L] * STEPS[L];
    if (work <= a && !(spikes && spikes.share >= STUTTER && work * spikes.factor > a)) return L;
  }
  return LAST;
}

/** The longest a frame may take on a screen and be on time: as many whole periods as the target holds (one at least). */
function allowed(hz: number): number {
  const p = 1000 / hz;
  return Math.max(1, Math.floor(Math.max(p, 1000 / 60) / p + 0.05)) * p;
}

interface Run { levels: number[]; measuring: boolean[]; changes: number }

/** Plays the phases; the level the governor is on at every whole second. */
function play(phases: Phase[], start: number, seed?: number): Run {
  const g = new Quality();
  g.level = start;
  const r = rand(seed || 7);
  let t = 0, changes = 0, offSec = -1, spikeSec = -1;
  const levels: number[] = [];
  const measuring: boolean[] = [];
  for (const ph of phases) {
    if (ph.display) g.displayChanged();
    if (ph.scene) g.sceneChanged();
    const P = 1000 / ph.hz;
    const t0 = t, end = t + ph.sec;
    while (t < end) {
      const cost = typeof ph.cost === 'number' ? ph.cost : ph.cost(t - t0);
      let work = (ph.fixed || 0) + cost * g.q * g.q;
      if (ph.wobble) work *= 1 + (r() - 0.5) * 2 * ph.wobble;
      // No draw without spikes: the other rows play as before. A rare share (under STUTTER) is a rare late frame,
      // one a second at most: the generator's draws cluster now and then, and a cluster is a burst (its own row)
      if (ph.spikes && r() < ph.spikes.share && (ph.spikes.share >= STUTTER || Math.floor(t) > spikeSec)) { work *= ph.spikes.factor; spikeSec = Math.floor(t); }
      let ms = P * Math.max(1, Math.ceil(work / P - 1e-9)) + noise(ph.jitter, r);
      if (ph.offGrid && Math.floor(t) > offSec) { ms += ph.offGrid; offSec = Math.floor(t); }
      const before = Math.floor(t);
      t += ms / 1000;
      for (let s = before + 1; s <= Math.floor(t); s++) { levels[s] = g.level; measuring[s] = g.measuring; }
      if (g.frame(t, ms)) changes++;
    }
  }
  return { levels, measuring, changes };
}

/**
 * It is on `want` from `from` + settle (HOLD of the seconds after: a step up tried and taken back counts
 * against it) and is still there at the end (8 of the last 10 seconds).
 */
function settles(run: Run, want: number, from: number, settle: number, end: number): string | null {
  let on = 0, n = 0, meas = 0, late = 0, lateN = 0;
  for (let s = from + settle; s < end; s++) {
    if (run.measuring[s]) { meas++; continue; }
    n++;
    if (run.levels[s] === want) on++;
    if (s >= end - 10) { lateN++; if (run.levels[s] === want) late++; }
  }
  if (meas > 0.05 * (end - from - settle)) return meas + ' s measuring';
  if (late < lateN - 2) return 'not on step ' + want + ' at the end (steps ' + run.levels.slice(end - 10, end).join(',') + ')';
  if (on / n < HOLD) return 'on step ' + want + ' only ' + on + ' of ' + n + ' s after settling';
  return null;
}

// ---- THE PROPERTY, over the whole table ----
const SCREENS = [60, 50, 30];
const FAST = [75, 120, 144]; // screens faster than 60 a second, judged against 60 a second (the property only)
const FIXED = [0, 5];
function costsCrossing(hz: number, fixed: number): number[] {
  const p = 1000 / hz, out: number[] = [];
  for (let L = 0; L <= LAST; L++) {
    for (let k = 1; k <= 3; k++) {
      const c = (k * p - fixed) / (STEPS[L] * STEPS[L]);
      if (c > 0) out.push(c * 0.985, c * 1.015); // just under and just over the boundary, at this step
    }
  }
  out.push(1); // a trivial scene
  return out;
}

// The share of heavier frames: none (the table as it was), rare, or a stutter. The stutters keep clear of the
// STUTTER edge on every screen: a second's count of late frames varies, and at 30 a second the smallest lost
// second is 2 late of 28 (7%), so a share near the edge is lost on some seconds and held on others.
const SPIKES: Array<Spikes | undefined> = [
  undefined,
  { share: 0.0005, factor: 2 },  // the 1080p page: 2 to 4 late frames in 110 s
  { share: 0.003, factor: 3 },   // a rare late frame, about one in six seconds
  { share: 0.1, factor: 2 },     // one frame in ten twice as heavy
  { share: 0.12, factor: 1.3 },  // one in eight a little heavier: late only near a boundary
  { share: 0.18, factor: 2 },    // just under the share the mean alone sees (one in five)
];

/** Seconds below `want` (a lower quality) after first reaching it, leaving out the measuring sweeps. */
function under(run: Run, want: number, end: number): number {
  let reached = false, n = 0;
  for (let s = 1; s < end; s++) {
    if (run.measuring[s]) continue;
    if (run.levels[s] === want) reached = true;
    else if (reached && run.levels[s] > want) n++;
  }
  return n;
}

/** Steps from `from` to `end`, leaving out the measuring sweeps. */
function steps(run: Run, from: number, end: number): number {
  let n = 0;
  for (let s = from + 1; s < end; s++) if (!run.measuring[s] && !run.measuring[s - 1] && run.levels[s] !== run.levels[s - 1]) n++;
  return n;
}

for (const hz of SCREENS.concat(FAST)) {
  for (const fixed of FIXED) {
    test('the property: a ' + hz + ' Hz screen, fixed ' + fixed + ' ms, every start step, every cost across every boundary, every share of late frames', function (t) {
      const fails: string[] = [];
      let runs = 0;
      for (const spikes of SPIKES) {
        for (const cost of costsCrossing(hz, fixed)) {
          for (let start = 0; start <= LAST; start++) {
            const want = best(hz, cost, fixed, spikes);
            const run = play([{ sec: 160, hz, cost, fixed, spikes }], start);
            runs++;
            const below = under(run, want, 160), n = steps(run, SETTLE, 160);
            const why = settles(run, want, 0, SETTLE, 160) ||
              (below ? below + ' s below step ' + want + ' after reaching it' : null) ||
              (n > CALM ? n + ' steps after settling' : null);
            if (why) fails.push((spikes ? spikes.share * 100 + '% of frames x' + spikes.factor + ', ' : '') + 'cost ' + cost.toFixed(2) + ' from step ' + start + ': ' + why);
          }
        }
      }
      t.diagnostic(runs + ' runs, ' + fails.length + ' fail');
      assert.deepEqual(fails.slice(0, 8), [], fails.length + ' of ' + runs + ' runs fail');
    });
  }
}

// ---- THE PROPERTY on every rate the governor knows, with timing noise and a frame off the grid ----
// Every rate in RATES x the share axis x timing jitter (none; Gaussian 0.2, 0.35, 0.5 ms; uniform 0.6 and 1.0 ms:
// all inside FIT_MS) x one frame a second off the grid (none; one, 0.4 of a period after its refresh: off the grid,
// under the late line). On the costs that carry the property's two claims: a 2 ms scene, and 0.6 and 0.985 of the
// time a frame may take: every frame on time at full quality, so a scene with no stutter ends at full quality (no
// false step down) and the stutter rows step down to best(); from the top step and from the lowest.
const ALL_RATES = [24, 25, 30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 165, 240];
const JITTERS: Jitter[] = [{}, { gauss: 0.2 }, { gauss: 0.35 }, { gauss: 0.5 }, { uniform: 0.6 }, { uniform: 1.0 }];
function jitterName(j: Jitter): string { return j.gauss ? 'sigma ' + j.gauss : j.uniform ? 'uniform ' + j.uniform : 'no jitter'; }
for (const hz of ALL_RATES) {
  test('the property with timing noise and a frame off the grid: a ' + hz + ' Hz screen, every share of late frames, every jitter', function (t) {
    const fails: string[] = [];
    let runs = 0;
    const P = 1000 / hz, a = allowed(hz);
    for (const spikes of SPIKES) {
      for (const jitter of JITTERS) {
        for (const off of [0, 0.4 * P]) {
          for (const cost of [2, 0.6 * a, 0.985 * a]) {
            for (const start of [0, LAST]) {
              const want = best(hz, cost, 0, spikes);
              const run = play([{ sec: 160, hz, cost, spikes, jitter, offGrid: off || undefined }], start);
              runs++;
              const below = under(run, want, 160), n = steps(run, SETTLE, 160);
              const why = settles(run, want, 0, SETTLE, 160) ||
                (below ? below + ' s below step ' + want + ' after reaching it' : null) ||
                (n > CALM ? n + ' steps after settling' : null);
              if (why) fails.push((spikes ? spikes.share * 100 + '% of frames x' + spikes.factor + ', ' : '') + jitterName(jitter) + (off ? ', a frame off the grid' : '') + ', cost ' + cost.toFixed(2) + ' from step ' + start + ': ' + why);
            }
          }
        }
      }
    }
    t.diagnostic(runs + ' runs, ' + fails.length + ' fail');
    assert.deepEqual(fails.slice(0, 8), [], fails.length + ' of ' + runs + ' runs fail');
  });
}

// ---- After a change: of the scene's cost, or of the screen with or without a display event ----
interface Change { name: string; a: Phase; b: Phase; settle?: number }
const CHANGES: Change[] = [];
for (const hz of SCREENS) {
  for (const ca of [6, 33, 90]) {
    for (const cb of [6, 33, 90]) {
      if (ca === cb) continue;
      CHANGES.push({ name: hz + ' Hz, a scene costing ' + ca + ' then one costing ' + cb, a: { sec: 150, hz, cost: ca }, b: { sec: 200, hz, cost: cb, scene: true } });
    }
  }
}
for (const [ha, hb] of [[60, 30], [30, 60], [60, 50], [50, 60], [50, 30], [30, 50]]) {
  for (const c of [6, 21, 33, 45, 90]) {
    CHANGES.push({ name: ha + ' to ' + hb + ' Hz with a display event, cost ' + c, a: { sec: 150, hz: ha, cost: c }, b: { sec: 200, hz: hb, cost: c, display: true } });
    CHANGES.push({
      name: ha + ' to ' + hb + ' Hz with no display event, cost ' + c, a: { sec: 150, hz: ha, cost: c }, b: { sec: 520, hz: hb, cost: c },
      settle: hb > ha ? SETTLE_NO_EVENT : SETTLE + 80,
    });
  }
}
test('after a change of scene or of screen, with or without a display event: the right step again', function (t) {
  const fails: string[] = [];
  for (const ch of CHANGES) {
    for (const start of [0, LAST]) {
      const run = play([ch.a, ch.b], start);
      const want = best(ch.b.hz, ch.b.cost as number, ch.b.fixed || 0);
      const why = settles(run, want, ch.a.sec, ch.settle || SETTLE, ch.a.sec + ch.b.sec);
      if (why) fails.push(ch.name + ' (from step ' + start + '): ' + why);
    }
  }
  t.diagnostic(CHANGES.length * 2 + ' runs, ' + fails.length + ' fail');
  assert.deepEqual(fails.slice(0, 8), [], fails.length + ' of ' + CHANGES.length * 2 + ' fail');
});

// ---- The gate's three cases (round 1 on 265f736), by name ----
test('G1: a 60 Hz screen and a scene costing 33 ms: 60 a second at step 3, not 30 a second at full quality', function () {
  const run = play([{ sec: 160, hz: 60, cost: 33 }], 0);
  assert.equal(settles(run, 3, 0, SETTLE, 160), null);
});
test('G1 with a fixed cost: 5 ms + 25 ms on a 60 Hz screen', function () {
  const run = play([{ sec: 160, hz: 60, cost: 25, fixed: 5 }], 0);
  assert.equal(settles(run, best(60, 25, 5), 0, SETTLE, 160), null);
});
test('G2: pushed to the lowest step on a 60 Hz screen, then a 30 Hz projector with a light scene: full quality', function () {
  const run = play([{ sec: 90, hz: 60, cost: 120 }, { sec: 200, hz: 30, cost: 8, display: true, scene: true }], 0);
  assert.equal(run.levels[89], LAST, 'the heavy scene took it to the lowest step');
  assert.equal(settles(run, 0, 90, SETTLE, 290), null);
});
test('G4: from 50 Hz back to 60 Hz with no display event, a scene whose frames sometimes miss: it steps down to hold 60', function () {
  const run = play([{ sec: 120, hz: 50, cost: 8 }, { sec: 300, hz: 60, cost: 15.6, wobble: 0.12 }], 0);
  // 15.6 +- 12% at full quality misses 60 Hz on about one frame in five (a mean near 20 ms: fine against a
  // 50 Hz pace held over, lost against 60); one step down (11.3 +- 12%) holds it
  assert.equal(settles(run, 1, 120, SETTLE, 420), null);
});

test('a 60 Hz screen, one frame in ten late (two periods), the rest on time, for a minute: one step down, every frame on time', function () {
  // 10 ms of work fits a 60 Hz period at full quality; one frame in ten does twice that (20 ms: two periods, a
  // picture shown twice). The mean is 1.1 periods: never lost (over 1.2), never held (1.08 or under), so a
  // judge of the mean alone stays at full quality for ever. One step down (7.2 ms, its heavy frames 14.5) holds
  // every frame on time.
  const run = play([{ sec: 60, hz: 60, cost: 10, spikes: { share: 0.1, factor: 2 } }], 0);
  assert.equal(settles(run, 1, 0, 10, 60), null);
});
test('a 120 Hz screen, one frame in ten slips a refresh (25 ms), the rest on time (16.7 ms), for a minute: one step down', function () {
  // The same scene on a 120 Hz screen (a MacBook's own, a 120 Hz TV): 10 ms of work shows at the second refresh
  // (16.7 ms, 60 a second), its heavy frames (20 ms) at the third (25 ms), later than 60 a second allows. One
  // step down (7.2 ms, its heavy frames 14.5) shows every frame within 16.7 ms.
  const run = play([{ sec: 60, hz: 120, cost: 10, spikes: { share: 0.1, factor: 2 } }], 0);
  assert.equal(best(120, 10, 0, { share: 0.1, factor: 2 }), 1);
  assert.equal(settles(run, 1, 0, 10, 60), null);
});

// ---- The gate's rows on PR 51 (round 1 on a8b0757): a second's period read from its raw intervals ----
// A threshold hung on one noisy sample: the second's period was inferred from its minimum interval with every
// interval on the grid, so timing jitter well inside FIT_MS or one frame off the grid read a faster harmonic (a
// 50 Hz screen as 100 Hz), every on-time frame counted as late, and a scene that never misses a refresh fell to
// the lowest step; on a 120 Hz screen the fallback to the raw minimum put the line under frames on time, and one
// frame off the grid hid the very stutter of 25 ms. Each row: it comes to `want`, never goes below it, and calm.
interface GateRow { name: string; ph: Phase; want: number }
const GATE51: GateRow[] = [
  { name: 'G1: a 2 ms scene on a 50 Hz screen, Gaussian jitter of 0.2 ms', ph: { sec: 160, hz: 50, cost: 2, jitter: { gauss: 0.2 } }, want: 0 },
  { name: 'G1: a 2 ms scene on a 48 Hz screen, Gaussian jitter of 0.2 ms', ph: { sec: 160, hz: 48, cost: 2, jitter: { gauss: 0.2 } }, want: 0 },
  { name: 'G1: a 2 ms scene on a 30 Hz screen, Gaussian jitter of 0.3 ms', ph: { sec: 160, hz: 30, cost: 2, jitter: { gauss: 0.3 } }, want: 0 },
  { name: 'G1: a 2 ms scene on a 30 Hz screen, Gaussian jitter of 0.4 ms', ph: { sec: 160, hz: 30, cost: 2, jitter: { gauss: 0.4 } }, want: 0 },
  { name: 'G1: a 2 ms scene on a 30 Hz screen, uniform jitter of 0.6 ms', ph: { sec: 160, hz: 30, cost: 2, jitter: { uniform: 0.6 } }, want: 0 },
  { name: 'G1: a 2 ms scene on a 50 Hz screen, one frame a second at 21.5 ms', ph: { sec: 160, hz: 50, cost: 2, jitter: {}, offGrid: 1.5 }, want: 0 },
  { name: 'G1: a 2 ms scene on a 30 Hz screen, one frame a second at 37.3 ms', ph: { sec: 160, hz: 30, cost: 2, jitter: {}, offGrid: 4 }, want: 0 },
  { name: 'G1: a 2 ms scene on a 30 Hz screen, one frame a second at 41.8 ms', ph: { sec: 160, hz: 30, cost: 2, jitter: {}, offGrid: 8.5 }, want: 0 },
  { name: 'G1: a 2 ms scene on a 30 Hz screen, one frame a second at 49.5 ms', ph: { sec: 160, hz: 30, cost: 2, jitter: {}, offGrid: 16.2 }, want: 0 },
  { name: 'G2: 120 Hz, 10 ms with one frame in ten twice as heavy, Gaussian jitter of 0.4 ms: one step down, no more', ph: { sec: 160, hz: 120, cost: 10, spikes: { share: 0.1, factor: 2 }, jitter: { gauss: 0.4 } }, want: 1 },
  { name: 'G2: 120 Hz, 10 ms with one frame in ten twice as heavy, Gaussian jitter of 0.5 ms: one step down, no more', ph: { sec: 160, hz: 120, cost: 10, spikes: { share: 0.1, factor: 2 }, jitter: { gauss: 0.5 } }, want: 1 },
  { name: 'G2: 120 Hz, 9 ms with 20% wobble (every frame within 16.7 ms), Gaussian jitter of 0.4 ms', ph: { sec: 160, hz: 120, cost: 9, wobble: 0.2, jitter: { gauss: 0.4 } }, want: 0 },
  { name: 'G2: 120 Hz, 9 ms with 20% wobble (every frame within 16.7 ms), Gaussian jitter of 0.5 ms', ph: { sec: 160, hz: 120, cost: 9, wobble: 0.2, jitter: { gauss: 0.5 } }, want: 0 },
  { name: 'G2: 120 Hz, 16.7 ms frames and one in ten at 25 ms, one frame a second off the grid (18.7 ms): one step down', ph: { sec: 160, hz: 120, cost: 10, spikes: { share: 0.1, factor: 2 }, jitter: {}, offGrid: 2 }, want: 1 },
  { name: 'G3: a 100 Hz screen, every frame at full quality two refreshes (20 ms, 50 a second): down to one refresh', ph: { sec: 160, hz: 100, cost: 15, jitter: {} }, want: 2 }, // no jitter: 20 / 16.67 sits a hair under BAD
];
test('the gate\'s rows on PR 51: a second\'s period never read from one raw sample (G1 slow screens, G2 the 120 Hz panel, G3 100 Hz)', function () {
  assert.equal(best(100, 15, 0), 2);
  const fails: string[] = [];
  for (const row of GATE51) {
    let bad = 0, first = '';
    for (let seed = 1; seed <= 10; seed++) { // ten runs each, as the gate counted them
      const run = play([row.ph], 0, seed * 7919);
      const below = under(run, row.want, 160), n = steps(run, SETTLE, 160);
      const why = settles(run, row.want, 0, SETTLE, 160) || (below ? below + ' s below step ' + row.want : null) || (n > CALM ? n + ' steps after settling' : null);
      if (why) { bad++; if (!first) first = why + ' (steps ' + run.levels.slice(1, 160).join('') + ')'; }
    }
    if (bad) fails.push(row.name + ': ' + bad + ' of 10 runs; ' + first);
  }
  assert.deepEqual(fails, []);
});

test('gate r2 (1): a long spell on the edge, then the window moves to a 1080p projector: full quality again without waiting out the old back-off', function () {
  // Ten minutes on the edge (full quality misses 60, one step down holds) back the step-up tries off to their
  // longest wait. Then a display event and the same scene at 1920x1080 in place of 2880x1620: 0.44 of the
  // pixels, so full quality holds; no new scene comes (a locked scene) to start the tries small again.
  const run = play([{ sec: 600, hz: 60, cost: 21 }, { sec: 200, hz: 60, cost: 21 * (1920 * 1080) / (2880 * 1620), display: true }], 0);
  assert.equal(run.levels[599], 1, 'on the edge: one step down');
  assert.equal(settles(run, 0, 600, SETTLE, 800), null);
});

// ---- The screen's period from the intervals ----
const PERIODS: Array<[string, number[], number]> = [
  ['one refresh of a 60 Hz screen', [16.67], 1000 / 60],
  ['one of 120 Hz', [8.33, 8.34], 1000 / 120],
  ['33 ms alone reads as 30 Hz (and is then measured)', [33.33], 1000 / 30],
  ['33 and 50 ms: two and three refreshes of 60 Hz', [33.33, 50], 1000 / 60],
  ['33 and 67 ms: 30 Hz', [33.33, 66.67, 33.4], 1000 / 30],
  ['20 and 40 ms: 50 Hz', [20, 40, 20.1], 1000 / 50],
  ['41.7 ms: 24 Hz', [41.67], 1000 / 24],
  ['20.8 and 41.7: 48 Hz', [20.83, 41.67], 1000 / 48],
];
for (const [name, xs, want] of PERIODS) {
  test('the period: ' + name, function () { assert.ok(Math.abs(screenPeriod(xs) - want) < 0.05, String(screenPeriod(xs))); });
}

// ---- A second's period: from the proven one and a share of the second, never from one interval ----
function times(x: number, n: number): number[] { const out: number[] = []; for (let i = 0; i < n; i++) out.push(x); return out; }
const SECOND_PERIODS: Array<[string, number[], number, number]> = [
  ['a 50 Hz screen with jitter: the proven 20 ms, whatever its shortest interval', [19.3, 20.4, 20.9, 19.4, 20.1, 19.8, 20.6, 19.5], 20, 20],
  ['a 50 Hz screen with a frame at 21.5 ms: 20, not 144 Hz', times(20, 49).concat([21.5]), 20, 20],
  ['a 30 Hz screen with a frame at 49.5 ms: 33.3, not 60 Hz', times(1000 / 30, 29).concat([49.5]), 1000 / 30, 1000 / 30],
  ['a 120 Hz screen proven as 60 Hz, one frame in ten at 25 ms: 120 Hz', times(1000 / 60, 54).concat(times(25, 6)), 1000 / 60, 1000 / 120],
  ['... and one frame off the grid (18.7 ms): still 120 Hz', times(1000 / 60, 53).concat(times(25, 6), [18.7]), 1000 / 60, 1000 / 120],
  ['a 60 Hz screen with one frame at 21.5 ms: 60 Hz', times(1000 / 60, 59).concat([21.5]), 1000 / 60, 1000 / 60],
  ['a 60 Hz screen, a few frames late (two periods): 60 Hz, not 120', times(1000 / 60, 55).concat(times(1000 / 30, 2)), 1000 / 60, 1000 / 60],
  ['a second off every grid: the proven period, never its shortest interval', [12.1, 19.9, 23.4, 14.2, 21.0, 13.0, 18.9, 22.2], 1000 / 60, 1000 / 60],
  ['a 100 Hz screen, every frame two refreshes (20 ms): the proven 10 ms', times(20, 50), 10, 10],
];
for (const [name, xs, proven, want] of SECOND_PERIODS) {
  test('a second\'s period: ' + name, function () { assert.ok(Math.abs(secondPeriod(xs, proven) - want) < 0.01, String(secondPeriod(xs, proven))); });
}

// ---- A late frame on every screen ----
test('a late frame on every rate the governor knows: later than 60 a second allows, and never mistaken for a whole number of periods', function () {
  // On a screen of period p a frame is shown after a whole number of periods. It is on time when that is within
  // the target (16.7 ms, or one period on a slower screen), late when it is more; the line between lies more than
  // FIT_MS (1.2 ms: an interval that close to a whole number of periods is taken for it) from every whole number.
  const fails: string[] = [];
  for (const r of [24, 25, 30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 165, 240]) {
    const p = 1000 / r, target = Math.max(p, 1000 / 60), after = lateAfter(p);
    for (let k = 1; k * p < 200; k++) {
      const x = k * p, late = x > target + 0.01;
      if ((x > after) !== late) fails.push(r + ' Hz: ' + k + ' periods (' + x.toFixed(1) + ' ms) taken as ' + (late ? 'on time' : 'late'));
      if (Math.abs(x - after) <= 1.2) fails.push(r + ' Hz: the line (' + after.toFixed(2) + ' ms) within 1.2 ms of ' + k + ' periods');
    }
  }
  assert.deepEqual(fails, []);
});

// ---- Behaviour kept from the first round ----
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
test('five late frames in a row at each new scene (its shaders warming up), after a hitch or not, wherever a second starts: the quality stays', function () {
  // Three late frames in one second lose it, and a step down takes two lost seconds in a row: five in a row
  // make at most one (3 and 2), wherever the edge of a second falls. A hitch (a shader compiling, 250 ms or
  // more) is no pacing and leaves a second with fewer frames, but not with a larger share of late ones: one late
  // frame beside it never loses the second. (The 1080p walk shows Galaxy's start as three late frames in a third
  // of a second.)
  const P = 1000 / 60;
  const fails: string[] = [];
  for (const hitch of [0, 400, 700]) {
    for (let shift = 0; shift < 60; shift++) {
      const g = new Quality();
      let t = 0, changes = 0;
      for (let i = 0; i < shift; i++) { t += P / 1000; g.frame(t, P); }
      for (let scene = 0; scene < 15; scene++) {
        g.sceneChanged();
        for (let i = 0; i < 240; i++) {
          const ms = i === 0 && hitch ? hitch : i < (hitch ? 6 : 5) ? 2 * P : P;
          t += ms / 1000;
          if (g.frame(t, ms)) changes++;
        }
      }
      if (changes) fails.push((hitch ? 'a ' + hitch + ' ms hitch, ' : 'no hitch, ') + 'shifted by ' + shift + ' frames: ' + changes + ' changes');
    }
  }
  assert.deepEqual(fails, []);
});
test('sustained 4 frames a second: it steps down as far as it can', function () {
  const run = play([{ sec: 90, hz: 60, cost: 250 }], 0);
  assert.equal(run.levels[89], LAST);
});
test('a scene heavy for 6 s of every 18: it settles, not flapping', function () {
  const run = play([{ sec: 360, hz: 60, cost: function (t: number) { return t % 18 < 6 ? 30 : 8; } }], 0);
  let ch = 0;
  for (let i = 181; i < 360; i++) if (run.levels[i] !== run.levels[i - 1]) ch++;
  assert.ok(ch <= 4, ch + ' changes in the last three minutes');
});
test('a 120 Hz screen: judged against 60 a second (a scene of 12 ms keeps full quality, untouched)', function () {
  const run = play([{ sec: 120, hz: 120, cost: 12 }], 0);
  assert.equal(run.changes, 0);
  assert.equal(run.levels[119], 0);
});
