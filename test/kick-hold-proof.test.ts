// The hold's proof ends where the groove ends (PR 102's gate, minors 1 and 2). A single kick beat counts within
// KB_HOLD beats of a kick beat a run of KB_RUN proved (a flat bass top or a fill breaks a run the groove goes on
// through). That proof outlived the groove: entering a breakdown kept it, and so did a lane's skipped beat, so for
// the rest of the hold ONE kick beat (run 1) left the breakdown at once, without the run of KB_RUN that the
// breakdown's exit promises. The proof is dropped where the groove ends: each way into a breakdown and a lane's
// seam (a skipped beat), as kbOver drops it at the reading's seams.
//
// One table, on the engine whole (update(), fed band energies through the fake Web Audio, test/fakes.ts). The
// groove: a hat on every beat and a kick whose bass swells 20 dB over 0.3 beat to its peak, too slow a rise for
// the kick test (its bass jump stays under its threshold: it hears none of these kicks), so the kick beats alone
// hear the groove, as on the six tracks of the groove fix.
//
//   #   bpm  the groove ends                         then                                      | the page          (main)
//   P1  100  silence: the breakdown 3 s in           its bass and hats back, one kick 4.2 s    | stays in the      (left on the kick)
//                                                    after the proof (0.85 s after the entry)  | breakdown
//   P2   88  kickless (its bass and hats on): the    one kick 5.42 s after the proof, inside   | stays in the      (left on the kick)
//            breakdown 5.39 s after the proof        its hold (5.45 s)                         | breakdown
//   P3  100  never: the clock steps 1.4 beat on      the groove on: its kicks now on lane 1    | no single kick    (the first, run 1,
//            (lane 0 skips a beat, lane 1 does not)                                            | beat counts       counts)
//   P4  100  silence; a return on a kick the kick    one kick 3 s after the proof the run      | stays in the      (left on the kick)
//            test hears, a run of three without the  made                                      | breakdown
//            full bass while it waits, called off
//   P5  100  silence: the breakdown 3 s in           its bass and hats back, three steady      | left on the third (the same: the
//                                                    kicks 9 beats after the proof             | kick              guard)

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { flush, install, reset, world } from './fakes';
import { AudioEngine, KB_HOLD, KB_RUN } from '../src/visualizer/audio';

install();

const FPS = 60;
const FLOOR = -30;   // dB: the groove's bass between its kicks
const PEAK = -10;    // dB: a kick's bass at its peak
const RISE = 0.3;    // beat: from the kick's start to its peak (20 dB: too slow a rise for the kick test)

interface Lane { shift: number; run: number; maxT: number }
interface Engine { beatPos: number; beatKick: number; lastKick: number; lanes: Lane[]; judgeBeat(L: Lane, t: number): void }

/**
 * A kick's bass (dB) `x` beats after its start, its peak `peak` dB: the swell to its peak, the peak held, then a fall
 * to the floor. A sharp kick (one the kick test hears) jumps to its peak at once and holds it 0.25 beat.
 */
function kickDb(x: number, peak = PEAK, sharp = false): number {
  if (x < 0 || x > 1) return -Infinity;
  const rise = sharp ? 0 : RISE, held = sharp ? 0.25 : 0.04;
  if (x < rise) return FLOOR + (peak - FLOOR) * x / rise;
  if (x < rise + held) return peak;
  return Math.max(FLOOR, peak - 80 * (x - rise - held));
}

interface Song {
  bpm: number;
  kicks: number[];               // the kicks' starts (beats from the groove's first beat)
  texture: [number, number][];   // spans (beats) with the groove's bass floor and its hats
  quiet?: number[];              // kicks whose peak is QUIET dB: at the room's loud level, without the full bass
  sharp?: number[];              // kicks the kick test hears, with the full bass
}
const QUIET = -14;

/** The band energies (bass, mid, high: mean square) of the hop ending at t s; beat 0 lies at T0. */
const T0 = 0.5;
function gen(s: Song): (t: number) => [number, number, number] {
  const bs = 60 / s.bpm;
  return function (t: number): [number, number, number] {
    const b = (t - T0) / bs;
    const on = s.texture.some(function (w) { return b >= w[0] && b < w[1]; });
    let dB = on ? FLOOR : -Infinity;
    for (const k of s.kicks) dB = Math.max(dB, kickDb(b - k));
    for (const k of s.quiet || []) dB = Math.max(dB, kickDb(b - k, QUIET));
    for (const k of s.sharp || []) dB = Math.max(dB, kickDb(b - k, -5, true));
    // The hat on every beat of the texture: the clock's onsets, and the kick's click
    const u = b - Math.round(b);
    const hat = on && Math.abs(u) * bs < 0.012;
    const bass = dB === -Infinity ? 0 : Math.pow(10, dB / 10);
    return on ? [bass, hat ? 0.03 : 0.003, hat ? 0.008 : 0.0008] : [bass, 0, 0];
  };
}

function range(a: number, b: number): number[] { const out: number[] = []; for (let i = a; i < b; i++) out.push(i); return out; }

interface Row {
  n: string;
  why: string;
  song: Song;
  until: number;                // beats: the run ends here
  step?: number;                // beat: P3's clock step, from the first frame 0.4 to 0.5 into a beat after `stepAfter`
  stepAfter?: number;
  left: number | null;          // the kick after the groove (0: the first) on whose beat the breakdown is left; null: stays
  calledOff?: boolean;          // P5: the breakdown is entered again by a return called off
}

const G = 32; // the groove's beats before its end
const ROWS: Row[] = [
  {
    n: 'P1', why: 'the reviewer\'s case: in through silence at 100 BPM, one kick inside the hold',
    // Silence from beat 32 (the breakdown 3 s in, about beat 37); the bass and hats back from beat 37.3;
    // one kick at beat 38 (its peak 4.2 s after the proven one, the hold 4.8 s)
    song: { bpm: 100, kicks: range(0, G).concat([38]), texture: [[-1, G], [37.3, 60]] },
    until: 44, left: null,
  },
  {
    n: 'P2', why: 'in through quiet (kickless) at 88 BPM, one kick inside the hold',
    // The kicks stop after beat 31 (the bass and hats go on): kickless 3.5 beats after the proven peak, the
    // breakdown 3 s later (5.39 s after it); one kick 0.05 beat early on beat 39, its peak 5.42 s after the
    // proven one (the hold 5.45 s), read 0.4 beat after its beat
    song: { bpm: 88, kicks: range(0, G).concat([38.95]), texture: [[-1, 60]] },
    until: 44, left: null,
  },
  {
    n: 'P3', why: 'a skipped beat on one lane: the clock steps 1.4 beat on mid-beat (lane 0 skips, lane 1 not)',
    song: { bpm: 100, kicks: range(0, 60), texture: [[-1, 60]] },
    until: 50, step: 1.4, stepAfter: 30, left: null,
  },
  {
    n: 'P4', why: 'in again when a return is called off: one kick inside the hold of a run heard while it waited',
    // As P1, the bass and hats back from beat 37.3; a kick the kick test hears with the full bass on beat 38 (a
    // return opens and waits two bars for its proof); three steady kicks without the full bass on beats 40 to 42
    // (their run proves a kick beat, not the return); the return called off on beat 46; one kick on beat 47
    song: { bpm: 100, kicks: range(0, G).concat([47]), texture: [[-1, G], [37.3, 60]], sharp: [38], quiet: [40, 41, 42] },
    until: 52, left: null, calledOff: true,
  },
  {
    n: 'P5', why: 'the guard: in through silence, then a run of KB_RUN leaves the breakdown on its third kick',
    // As P1, the bass and hats back from beat 38.3; three kicks from beat 40 (9 beats after the proven one)
    song: { bpm: 100, kicks: range(0, G).concat([40, 41, 42]), texture: [[-1, G], [38.3, 60]] },
    until: 46, left: 2,
  },
];

interface Seen { t: number; breakdown: boolean }
interface Beat { t: number; peak: number; lane: number; run: number; counted: boolean }

async function play(row: Row): Promise<{ seen: Seen[]; beats: Beat[]; stepAt: number; e: Engine }> {
  reset();
  const s = row.song, bs = 60 / s.bpm;
  world.gen = gen(s);
  const engine = new AudioEngine();
  engine.start();
  await flush();
  world.gesture = true; engine.poke(); world.gesture = false;
  await flush();
  const e = engine as unknown as Engine;
  const beats: Beat[] = [];
  const judge = e.judgeBeat;
  e.judgeBeat = function (L: Lane, t: number): void {
    const before = e.beatKick;
    judge.call(e, L, t);
    if (L.run > 0) beats.push({ t: t, peak: L.maxT, lane: L.shift, run: L.run, counted: e.beatKick !== before });
  };
  const seen: Seen[] = [];
  let stepAt = -1;
  const end = Math.round((T0 + row.until * bs) * FPS);
  for (let n = Math.round(world.t * FPS) + 1; n <= end; n++) {
    world.t = n / FPS;
    world.contexts.forEach(function (c) { c.advance(); });
    const f = engine.update(world.t, 1 / FPS);
    seen.push({ t: world.t, breakdown: f.breakdown });
    if (row.step !== undefined && stepAt < 0 && world.t > T0 + (row.stepAfter as number) * bs) {
      const ph = e.beatPos - Math.floor(e.beatPos);
      if (ph >= 0.4 && ph < 0.5) { e.beatPos += row.step; stepAt = world.t; }
    }
    if (Math.floor(world.t / 3) > Math.floor((n - 1) / FPS / 3)) (engine as unknown as { watchdog(t: number): void }).watchdog(world.t);
    await flush();
  }
  return { seen: seen, beats: beats, stepAt: stepAt, e: e };
}

/** The spans (s) of the run the page spends in its breakdown. */
function spans(seen: Seen[]): [number, number][] {
  const out: [number, number][] = [];
  for (const x of seen) {
    if (x.breakdown && (!out.length || out[out.length - 1][1] >= 0)) out.push([x.t, -1]);
    else if (!x.breakdown && out.length && out[out.length - 1][1] < 0) out[out.length - 1][1] = x.t;
  }
  return out;
}

for (const row of ROWS) {
  test('the hold\'s proof ends where the groove ends, row ' + row.n + ': ' + row.why, async function () {
    const s = row.song, bs = 60 / s.bpm;
    const { seen, beats, stepAt } = await play(row);
    const at = function (b: number): number { return T0 + b * bs; };
    // The groove is heard on the kick beats alone: runs prove its kicks, the kick test hears none of them
    const grooveRuns = beats.filter(function (x) { return x.counted && x.run >= KB_RUN && x.t < (stepAt > 0 ? stepAt : at(G)); });
    assert.ok(grooveRuns.length >= 8, 'the groove\'s kick beats are counted by their runs: ' + grooveRuns.length);
    const bd = spans(seen);
    if (row.step !== undefined) {
      assert.ok(stepAt > 0, 'the clock stepped');
      const after = beats.filter(function (x) { return x.t > stepAt; });
      const first = after.filter(function (x) { return x.counted; })[0];
      assert.ok(first, 'the groove is counted again after the step');
      assert.equal(after[0].run, 1, 'the first kick beat read after the step starts a run (lane ' + after[0].lane + ')');
      assert.ok(after[0].peak - grooveRuns[grooveRuns.length - 1].peak <= KB_HOLD * bs, 'inside the hold of the groove\'s last proven kick beat');
      assert.ok(first.run >= KB_RUN, 'no single kick beat counts until a run proves one again: the first counted after the step has run ' + first.run + ' (lane ' + first.lane + ')');
      assert.deepEqual(bd.filter(function (w) { return w[1] < 0 || w[1] > at(G - 8); }), [], 'the page stays out of its breakdown: ' + JSON.stringify(bd));
      return;
    }
    // In: the breakdown begins after the groove (P5: a return opens on the sharp kick, and is called off two bars
    // later: the breakdown begins again), and the kicks after the last entry lie inside the hold or past it
    const inBd = bd.filter(function (w) { return w[0] > at(G - 1); });
    assert.equal(inBd.length, row.calledOff ? 2 : 1, 'the breakdowns after the groove: ' + JSON.stringify(bd));
    if (row.calledOff) {
      assert.ok(Math.abs(inBd[0][1] - at((s.sharp as number[])[0])) < 0.1, 'a return opens on the sharp kick (left ' + inBd[0][1].toFixed(3) + ' s)');
      assert.ok(Math.abs(inBd[1][0] - at((s.sharp as number[])[0] + 8)) < 0.1, 'and is called off two bars later (in again ' + inBd[1][0].toFixed(3) + ' s)');
    }
    const last = inBd[inBd.length - 1], entry = last[0];
    // The proof the hold reads: the last kick beat a run proved before the entry (P5: the run heard while the return waited)
    const proofs = beats.filter(function (x) { return x.counted && x.run >= KB_RUN && x.t < entry; });
    const proof = proofs[proofs.length - 1].peak;
    if (row.calledOff) assert.ok(proof > inBd[0][1], 'a run proved a kick beat while the return waited (its peak ' + proof.toFixed(3) + ' s)');
    const lateBeats = beats.filter(function (x) { return x.t > entry; });
    assert.ok(lateBeats.length >= (row.left === null ? 1 : KB_RUN), 'the kicks after the entry are read as kick beats: ' + JSON.stringify(lateBeats));
    const firstPeak = lateBeats[0].peak;
    if (row.left === null) {
      assert.ok(firstPeak - proof <= KB_HOLD * bs, 'the single kick lies inside the hold (' + (firstPeak - proof).toFixed(3) + ' s after the proof, the hold ' + (KB_HOLD * bs).toFixed(3) + ' s)');
      assert.equal(lateBeats[0].run, 1, 'its run is one');
      assert.equal(last[1], -1, 'the page stays in its breakdown (entered ' + entry.toFixed(3) + ' s, left ' + last[1].toFixed(3) + ' s; the kick read ' + lateBeats[0].t.toFixed(3) + ' s)');
    } else {
      assert.ok(firstPeak - proof > KB_HOLD * bs, 'the run starts past the hold');
      const third = lateBeats.filter(function (x) { return x.run === KB_RUN; })[0];
      assert.ok(third, 'a run of ' + KB_RUN + ' after the entry');
      assert.ok(Math.abs(last[1] - third.t) < 0.05, 'the page leaves its breakdown on the run\'s third kick (left ' + last[1].toFixed(3) + ' s, the third kick read ' + third.t.toFixed(3) + ' s)');
    }
  });
}
