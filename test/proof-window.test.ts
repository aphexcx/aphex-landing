// The proof window (round 4): a return from a breakdown waits two bars for its proof, and in doubt a
// first kick waits two bars for its second. Each window has its ways out: proven (another kick with the full bass),
// called off or forgotten (none within two bars), lost (nothing arrives), and for a first kick in
// doubt (round 5) the doubt running out while it is fresh. On every way out, every field the window
// arms, saves or suppresses is settled. Table-driven over the exits and the tempos.
//
//   field           entry (first kick back)      proven               called off                lost (no input)
//   backKick        the kick                     -1                   -1                        -1
//   backBreakSince  the breakdown's breakSince   -1                   -1                        -1
//   backLastDrop    lastDrop before the flash    -1e9                 -1e9                      -1e9
//   breakSince      as before (read only in a breakdown)  as before   the breakdown's again     as before
//   lowSince        -1 (lowNext: a return waits) lowNext: -1, or this frame if low   -1 (lowNext: in a breakdown)   -1 (lowNext: nothing heard)
//   lastDrop        the flash's time             the flash's (spent)  as before the flash       as before the flash
//   lastWrong       as before                    as before            now                       as before
//   waitKick        -1                           -1                   -1                        -1
//   inBreakdown     false                        false                true                      false
//   (what the show does on each is PR 54's director's: its own rules and suites)
//
//   doubt window  entry (a first kick)   proven (a second)    forgotten (two bars)   lost    the doubt runs out (its first kick fresh)
//   waitKick      the kick               -1, the drop now     -1                     -1      the kick: it waits on for its second
//   inBreakdown   true                   false                true                   false   true
//   backKick      -1                     -1 (stands at once)  -1                     -1      -1
//   lowSince      -1 (in a breakdown)    lowNext              -1                     -1      -1
//
// How a waiting return ends (returnVerdict, round 5's M2: the proof wants the full bass, as the doubt
// window's does), first matching row; a kick has the full bass with a signal, the bass over 0.55 of the
// room's loud level, in its quarter second:
//
//   #  hearing  another kick  full bass  two bars passed | verdict      why
//   1  no       -             -          -               | lost         no input, no verdict (round 4)
//   2  yes      yes           yes        -               | proven       the drums are back
//   3  yes      -             -          yes             | called off   two bars and no kick with the full bass: a lone hit
//   4  yes      -             -          no              | (waits on)   a thump, a snare or nothing yet: it proves nothing
//
// kickTimes keeps its own 2.5 s memory and is never touched by a window.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { run } from './harness/run';
import { DOUBT_SEC } from './harness/rows';
import { setRate, Track } from './harness/synth';
import { AudioEngine, AudioFrame, returnVerdict } from '../src/visualizer/audio';
import { Director } from '../src/visualizer/director';
import { Scene } from '../src/visualizer/scene';

const T0 = 0.5;
const PROOF_BEATS = 8;
const TEMPOS = [85, 120, 128, 140, 159];

interface Fields {
  t: number; backKick: number; backBreakSince: number; backLastDrop: number; lowSince: number; breakSince: number; lastDrop: number;
  lastWrong: number; waitKick: number; inBreakdown: boolean; kicks: number;
  onDrop: boolean; onBreakdown: boolean; onFalseReturn: boolean; breakdown: boolean;
  scene: string; kind: string; role: string;
}

function snapshot(t: number, e: AudioEngine, d: Director, f: AudioFrame): Fields {
  const x = e as unknown as Record<string, number | boolean | number[]>;
  const y = d as unknown as { cur: { scene: Scene; role: string } };
  return {
    t: t, backKick: x.backKick as number, backBreakSince: x.backBreakSince as number, backLastDrop: x.backLastDrop as number,
    lowSince: x.lowSince as number, breakSince: x.breakSince as number, lastDrop: x.lastDrop as number, lastWrong: x.lastWrong as number,
    waitKick: x.waitKick as number, inBreakdown: x.inBreakdown as boolean, kicks: (x.kickTimes as number[]).length,
    onDrop: f.onDrop, onBreakdown: f.onBreakdown, onFalseReturn: !!f.onFalseReturn, breakdown: f.breakdown,
    scene: y.cur.scene.name, kind: y.cur.scene.kind, role: y.cur.role,
  };
}

/** Kicks and hats from t0 to t1 at the tempo. */
function drums(tr: Track, bpm: number, t0: number, t1: number): void {
  for (let t = t0; t < t1; t += 60 / bpm) { tr.kick(t, 0.6); tr.hat(t + 30 / bpm, 0.05); }
}

/** A groove, a breakdown on a held sub and a pad, and the first kick back at t0 (the breakdown material goes on). */
function base(bpm: number, secs: number, sub = true): { tr: Track; t0: number; win: number } {
  const bar = 240 / bpm;
  const b1 = Math.ceil(16 / bar), b2 = b1 + Math.ceil(12 / bar);
  const stop = T0 + b1 * bar, t0 = T0 + b2 * bar;
  const tr = new Track(t0 + secs, 501);
  drums(tr, bpm, T0, stop);
  if (sub) tr.sub(stop, t0 + secs, 0.3, 45);
  tr.pad(stop, t0 + secs, 0.05);
  tr.kick(t0, 0.6);
  return { tr: tr, t0: t0, win: PROOF_BEATS * 60 / bpm };
}

function drive(tr: Track, stalls?: [number, number][]): Fields[] {
  const out: Fields[] = [];
  setRate(48000);
  run(tr, { stalls: stalls, probe: function (t, e, d, f) { out.push(snapshot(t, e, d, f)); } });
  return out;
}

const near = function (a: number, b: number, tol: number): boolean { return Math.abs(a - b) <= tol; };

// The verdict's table, each row a test over every combination of the facts it decides
const VERDICTS: { n: number; hearing: boolean | null; kick: boolean | null; bass: boolean | null; late: boolean | null; want: ReturnType<typeof returnVerdict>; why: string }[] = [
  { n: 1, hearing: false, kick: null, bass: null, late: null, want: 'lost', why: 'nothing heard' },
  { n: 2, hearing: true, kick: true, bass: true, late: null, want: 'proven', why: 'another kick with the full bass' },
  { n: 3, hearing: true, kick: null, bass: null, late: true, want: 'called off', why: 'two bars with no kick with the full bass' },
  { n: 4, hearing: true, kick: null, bass: null, late: false, want: null, why: 'a thump, a snare or nothing yet' },
];
const verdictCombos = function (): boolean[][] {
  const out: boolean[][] = [];
  for (let m = 0; m < 16; m++) out.push([0, 1, 2, 3].map(function (i) { return (m >> i & 1) === 1; }));
  return out;
};
const firstVerdict = function (c: boolean[]): typeof VERDICTS[number] {
  return VERDICTS.filter(function (r) { return [r.hearing, r.kick, r.bass, r.late].every(function (v, i) { return v === null || v === c[i]; }); })[0];
};
test('the verdict table covers every combination of its facts', function () {
  for (const c of verdictCombos()) assert.ok(firstVerdict(c), JSON.stringify(c));
});
for (const row of VERDICTS) {
  test('returnVerdict, row ' + row.n + ': ' + row.why + ' -> ' + (row.want || 'waits on'), function () {
    let seen = 0;
    for (const c of verdictCombos()) {
      if (firstVerdict(c) !== row) continue;
      seen++;
      assert.equal(returnVerdict(c[0], c[1], c[2], c[3]), row.want, JSON.stringify(c));
    }
    assert.ok(seen > 0);
  });
}

/** The return's window: its entry frame, the frames inside it, and its exit frame. */
function returnWindow(fs: Fields[], t0: number): { entry: Fields; inside: Fields[]; exit: Fields; after: Fields[]; before: Fields } {
  const i = fs.findIndex(function (f) { return f.t >= t0 && f.backKick >= 0; });
  assert.ok(i > 0, 'the first kick back opens a return');
  let j = i;
  while (j < fs.length && fs[j].backKick >= 0) j++;
  assert.ok(j < fs.length, 'the return ends');
  return { before: fs[i - 1], entry: fs[i], inside: fs.slice(i + 1, j), exit: fs[j], after: fs.slice(j + 1) };
}

function checkEntry(w: ReturnType<typeof returnWindow>): void {
  const e = w.entry;
  assert.ok(e.onDrop, 'the first kick back after a long breakdown flashes');
  assert.equal(e.inBreakdown, false);
  assert.equal(e.lowSince, -1, 'the return starts with no low time');
  assert.ok(e.backBreakSince > 0 && e.t - e.backBreakSince > 6, 'it saves the breakdown it ended');
  assert.equal(e.backLastDrop, w.before.lastDrop, 'it saves the drop before its flash');
  assert.ok(near(e.lastDrop, e.t, 1e-9), 'its flash is the drop');
  assert.equal(e.waitKick, -1);
  assert.equal(e.kind, 'peak', 'the first kick back cuts to a peak show');
  assert.equal(e.role, 'peak');
  for (const f of w.inside) {
    assert.equal(f.lowSince, -1, 'nothing counts towards a breakdown while the return waits (' + f.t.toFixed(2) + ')');
    assert.equal(f.inBreakdown, false);
    assert.equal(f.onBreakdown || f.onFalseReturn || f.onDrop, false, 'no event inside the window (' + f.t.toFixed(2) + ')');
    assert.equal(f.scene, e.scene, 'no second scene inside the window');
  }
}

function checkSettled(x: Fields): void {
  assert.equal(x.backKick, -1);
  assert.equal(x.backBreakSince, -1, 'the saved breakSince is let go');
  assert.equal(x.backLastDrop, -1e9, 'the saved drop is let go');
  assert.equal(x.waitKick, -1);
}

for (const bpm of TEMPOS) {
  test('the return\'s window, proven by the next beat @' + bpm, function () {
    const b = base(bpm, 16);
    drums(b.tr, bpm, b.t0 + 60 / bpm, b.t0 + 15);
    const fs = drive(b.tr);
    const w = returnWindow(fs, b.t0);
    checkEntry(w);
    const x = w.exit;
    checkSettled(x);
    assert.equal(x.onFalseReturn, false);
    assert.equal(x.inBreakdown, false);
    assert.ok(x.lowSince < 0 || near(x.lowSince, x.t, 1e-9), 'no low time from before the proof');
    assert.ok(near(x.lastDrop, w.entry.t, 1e-9), 'the drop is spent');
    assert.equal(x.lastWrong, w.entry.lastWrong);
    assert.equal(x.scene, w.entry.scene, 'the peak scene the drop cut to stays');
    assert.ok(x.kicks >= 2, 'kickTimes runs on');
    for (const f of w.after) {
      assert.equal(f.onBreakdown || f.onFalseReturn || f.onDrop, false, 'nothing more after the proof (' + f.t.toFixed(2) + ')');
      assert.equal(f.scene, w.entry.scene);
    }
  });

  test('the return\'s window, proven at its last moment, then steady kicks @' + bpm, function () {
    const b = base(bpm, 16 + 6);
    drums(b.tr, bpm, b.t0 + b.win - 0.1, b.t0 + 20);
    const fs = drive(b.tr);
    const w = returnWindow(fs, b.t0);
    checkEntry(w);
    checkSettled(w.exit);
    assert.equal(w.exit.onFalseReturn, false);
    assert.ok(w.exit.t - w.entry.t > b.win - 0.2, 'the proof came late in the window');
    for (const f of w.after) {
      assert.equal(f.onBreakdown || f.onFalseReturn || f.onDrop, false, 'nothing more after the proof (' + f.t.toFixed(2) + ')');
      assert.equal(f.scene, w.entry.scene, 'one peak scene: no second cut (' + f.t.toFixed(2) + ')');
    }
  });

  test('the return\'s window, called off: a lone hit, then the real return within the doubt @' + bpm, function () {
    const b = base(bpm, b0secs(bpm));
    const tR = b.t0 + b.win + 4;
    drums(b.tr, bpm, tR, tR + 10);
    const fs = drive(b.tr);
    const w = returnWindow(fs, b.t0);
    checkEntry(w);
    const x = w.exit;
    checkSettled(x);
    assert.ok(x.onFalseReturn, 'called off');
    assert.ok(x.t - w.entry.backKick > b.win && x.t - w.entry.backKick < b.win + 0.05, 'two bars after the hit');
    assert.equal(x.inBreakdown, true);
    assert.equal(x.breakdown, true);
    assert.equal(x.onBreakdown, false, 'the breakdown goes on: no new one');
    assert.equal(x.breakSince, w.entry.backBreakSince, 'the breakdown as it was before the hit');
    assert.equal(x.lowSince, -1, 'in a breakdown nothing counts towards one');
    assert.equal(x.lastDrop, w.entry.backLastDrop, 'the drop is not spent');
    assert.ok(near(x.lastWrong, x.t, 1e-9));
    // The real return, inside the doubt: it waits for its second kick and drops with it
    const drop = fs.filter(function (f) { return f.t > x.t && f.onDrop; });
    assert.equal(drop.length, 1, 'one drop at the real return');
    assert.ok(drop[0].t > tR && drop[0].t < tR + 60 / bpm + 0.3, 'on its second kick');
    assert.equal(drop[0].backKick, -1, 'a proven return stands at once');
    assert.equal(fs.filter(function (f) { return f.t > x.t && f.onFalseReturn; }).length, 0, 'never a second call-off');
  });

  for (const sub of [true, false]) test('the return\'s window ' + (sub ? 'over a held sub' : 'over a pad') + ', a kick 12 dB down two beats after the first proves nothing: called off @' + bpm, function () {
    const b = base(bpm, b0secs(bpm), sub);
    b.tr.kick(b.t0 + 2 * 60 / bpm, 0.6 * Math.pow(10, -12 / 20));
    const fs = drive(b.tr);
    const w = returnWindow(fs, b.t0);
    checkEntry(w);
    const x = w.exit;
    checkSettled(x);
    assert.ok(x.onFalseReturn, 'called off');
    assert.ok(x.t - w.entry.backKick > b.win && x.t - w.entry.backKick < b.win + 0.05, 'two bars after the hit');
    assert.equal(x.inBreakdown, true);
    assert.equal(x.lastDrop, w.entry.backLastDrop, 'the drop is not spent');
    assert.ok(w.inside.some(function (f) { return f.t > b.t0 + 2 * 60 / bpm; }), 'the quiet kick came inside the window');
  });

  test('the return\'s window, lost: the input stalls while it waits @' + bpm, function () {
    const b = base(bpm, 10);
    const fs = drive(b.tr, [[b.t0 + 0.6, b.t0 + 4]]);
    const w = returnWindow(fs, b.t0);
    checkEntry(w);
    const x = w.exit;
    checkSettled(x);
    assert.equal(x.onFalseReturn, false, 'no verdict without input');
    assert.equal(x.inBreakdown, false, 'nothing arrives: no breakdown');
    assert.ok(x.lowSince < 0 || near(x.lowSince, x.t, 1e-9), 'time without input never counts');
    assert.equal(x.lastDrop, w.entry.backLastDrop, 'the drop is not spent');
    assert.equal(x.lastWrong, w.entry.lastWrong);
    assert.ok(x.t > b.t0 + 0.6 + 0.9 && x.t < b.t0 + 0.6 + 1.2, 'when the engine stops hearing');
  });

  // The doubt window: after a called-off hit, a first kick waits inside the breakdown for its second
  for (const exit of ['proven', 'forgotten', 'lost']) {
    test('the doubt window, ' + exit + ' @' + bpm, function () {
      const b = base(bpm, b0secs(bpm));
      const tA = b.t0 + b.win + 3; // the hit at t0 is called off at t0 + win; this first kick is in doubt
      b.tr.kick(tA, 0.6);
      if (exit === 'proven') drums(b.tr, bpm, tA + 60 / bpm, tA + 8);
      const fs = drive(b.tr, exit === 'lost' ? [[tA + 0.5, tA + 4]] : undefined);
      const i = fs.findIndex(function (f) { return f.t >= tA && f.waitKick >= 0; });
      assert.ok(i > 0, 'a first kick in doubt waits');
      const e = fs[i];
      assert.equal(e.inBreakdown, true);
      assert.equal(e.onDrop, false, 'no flash for a first kick in doubt');
      assert.equal(e.backKick, -1);
      let j = i;
      while (j < fs.length && fs[j].waitKick >= 0) j++;
      assert.ok(j < fs.length, 'the wait ends');
      for (const f of fs.slice(i, j)) assert.equal(f.onBreakdown || f.onFalseReturn || f.onDrop, false, 'no event while it waits');
      const x = fs[j];
      checkSettled(x);
      if (exit === 'proven') {
        assert.ok(x.onDrop, 'the second kick drops');
        assert.equal(x.inBreakdown, false);
        assert.ok(near(x.lastDrop, x.t, 1e-9));
        for (const f of fs.slice(j + 1)) if (f.t < tA + 8) assert.equal(f.onFalseReturn || f.onBreakdown, false, 'it stands while the drums play');
      } else if (exit === 'forgotten') {
        assert.equal(x.onDrop, false);
        assert.equal(x.inBreakdown, true, 'the breakdown goes on');
        assert.ok(x.t - e.waitKick > b.win && x.t - e.waitKick < b.win + 0.05, 'two bars after the kick');
        assert.equal(x.scene, e.scene);
      } else {
        assert.equal(x.onDrop, false);
        assert.equal(x.inBreakdown, false, 'nothing arrives: no breakdown');
        assert.ok(x.t > tA + 0.5 + 0.9 && x.t < tA + 0.5 + 1.2, 'when the engine stops hearing');
      }
    });
  }
}

/** Long enough for a called-off hit and a return within the doubt after it. */
function b0secs(bpm: number): number { return PROOF_BEATS * 60 / bpm + 16; }

// Round 5's G2: the doubt runs out in the quarter second its first kick is fresh. The kick it deferred
// waits on for its second kick: no drop when the doubt runs out, a drop on the second kick.
for (const bpm of TEMPOS) {
  test('the doubt window, the doubt runs out while its first kick waits: that kick waits on for its second @' + bpm, function () {
    const secs = PROOF_BEATS * 60 / bpm + DOUBT_SEC + 12;
    const off = drive(base(bpm, secs).tr).filter(function (f) { return f.onFalseReturn; })[0];
    assert.ok(off, 'the lone hit is called off');
    const b = base(bpm, secs); // the same signal, then a first kick 0.1 s before the doubt runs out
    const tA = off.t + DOUBT_SEC - 0.1;
    b.tr.kick(tA, 0.6);
    drums(b.tr, bpm, tA + 60 / bpm, tA + 8);
    const fs = drive(b.tr);
    const i = fs.findIndex(function (f) { return f.t >= tA && f.waitKick >= 0; });
    assert.ok(i > 0, 'the first kick waits, in doubt');
    assert.ok(fs[i].t - off.t < DOUBT_SEC, 'it came while the doubt lasted');
    const drop = fs.filter(function (f) { return f.t > off.t && f.onDrop; });
    assert.equal(drop.length, 1, 'one drop');
    assert.ok(drop[0].t > tA + 60 / bpm - 0.05, 'the drop on the second kick, not when the doubt runs out (' + (drop[0].t - tA).toFixed(3) + ' s after the first kick)');
    for (const f of fs) {
      if (f.t < fs[i].t || f.t >= drop[0].t) continue;
      assert.equal(f.inBreakdown, true, 'it waits in the breakdown (' + f.t.toFixed(2) + ')');
      assert.equal(f.waitKick, fs[i].waitKick, 'the first kick waits on (' + f.t.toFixed(2) + ')');
      assert.equal(f.onBreakdown || f.onFalseReturn || f.onDrop, false, 'no event while it waits');
    }
    checkSettled(drop[0]);
    assert.equal(drop[0].inBreakdown, false);
  });
}
