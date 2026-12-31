// A change of show: what the two shows declare and the moment decide its parts (transitions.ts), and the
// director plays them on the music's clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLEAR_BEATS, Director } from '../src/visualizer/director';
import { Kind, Moment, Moves, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { at, HAND_OVERS, HandOver, MOMENTS, OVER_DROP_FLASH, pickHandOver, plan, splitLevel } from '../src/visualizer/transitions';

function show(name: string, kind: Kind, moves?: Moves): Scene {
  return { name, kind, moves, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
function counter(): () => number { let i = 0; return function () { i = (i + 1) % 97; return i / 97; }; }
const near = function (a: number, b: number): boolean { return Math.abs(a - b) < 1e-9; };

// ---- plan(): the parts of a change ----
interface PlanRow {
  name: string;
  moment: Moment;
  from?: Moves;
  to?: Moves;
  style: HandOver | Array<HandOver | 'set'> | 'set';
  out?: number;
  mix?: number;
  into?: number;
  beats?: number;
}
const own = function (n: number, under: 'cut' | 'fade' | 'add') { return { own: n, under }; };
const PLANS: PlanRow[] = [
  { name: 'nothing declared, a drop: a hard hand-over of the set, one beat', moment: 'drop', style: 'set', out: 0, into: 0, beats: 1 },
  { name: 'nothing declared, a breakdown: a slow one of the set', moment: 'break', style: 'set', out: 0, into: 0 },
  { name: 'nothing declared, a return', moment: 'return', style: 'set', out: 0, into: 0 },
  { name: 'nothing declared, a phrase: whole bars', moment: 'phrase', style: 'set', out: 0, into: 0 },
  { name: 'nothing declared, a key: one beat', moment: 'manual', style: 'set', beats: 1 },
  { name: 'a drop with the arriving show\'s own entrance: a cut on the kick, then the entrance', moment: 'drop', to: { arrive: { drop: own(1, 'fade') } }, style: 'cut', out: 0, mix: 0, into: 1, beats: 1 },
  { name: 'a drop with a short own entrance: it stretches to the beat', moment: 'drop', to: { arrive: { drop: own(0.25, 'add') } }, style: 'cut', mix: 0, into: 1, beats: 1 },
  { name: 'a drop with a named hard hand-over', moment: 'drop', to: { arrive: { drop: 'white-out' } }, style: 'white-out', beats: 1 },
  { name: 'a drop: the leaving show has no exit, whatever it says', moment: 'drop', from: { exit: { drop: own(4, 'fade') } } as unknown as Moves, style: 'set', out: 0, beats: 1 },
  { name: 'two own shows meet in a breakdown: exit, the arriving show\'s under, entrance', moment: 'break', from: { exit: { break: own(8, 'cut') } }, to: { arrive: { break: own(12, 'fade') } }, style: 'fade', out: 8, mix: 1, into: 12, beats: 21 },
  { name: 'an own exit with a cut, too short for a breakdown: it stretches to 8 beats', moment: 'break', from: { exit: { break: own(4, 'cut') } }, style: 'cut', out: 8, mix: 0, into: 0, beats: 8 },
  { name: 'an own exit with a fade, too short: the fade gets the rest', moment: 'break', from: { exit: { break: own(4, 'fade') } }, style: 'fade', out: 4, mix: 4, beats: 8 },
  { name: 'an own exit too long for a breakdown: it shrinks to 32 beats', moment: 'break', from: { exit: { break: own(40, 'cut') } }, style: 'cut', out: 32, beats: 32 },
  { name: 'two own parts too long for a return: all shrink in proportion', moment: 'return', from: { exit: { return: own(3, 'add') } }, to: { arrive: { return: own(3, 'fade') } }, style: 'fade', out: 12 / 7, mix: 4 / 7, into: 12 / 7, beats: 4 },
  { name: 'an own entrance at a phrase: rounded up to two bars, the fade gets the rest', moment: 'phrase', to: { arrive: { phrase: own(6, 'fade') } }, style: 'fade', out: 0, mix: 2, into: 6, beats: 8 },
  { name: 'an own exit and a named entrance: the exit, then the named hand-over', moment: 'break', from: { exit: { break: own(4, 'cut') } }, to: { arrive: { break: 'luma-melt' } }, style: 'luma-melt', out: 4, mix: 16, into: 0, beats: 20 },
  { name: 'both named: the arriving show\'s word wins', moment: 'phrase', from: { exit: { phrase: 'push' } }, to: { arrive: { phrase: 'logo-iris' } }, style: 'logo-iris', beats: 8 },
  { name: 'the leaving show\'s word when the arriving says nothing', moment: 'return', from: { exit: { return: 'rgb-split' } }, style: 'rgb-split', beats: 4 },
  { name: 'a long named hand-over fits a return', moment: 'return', to: { arrive: { return: 'logo-iris' } }, style: 'logo-iris', mix: 4, beats: 4 },
  { name: 'a name of the wrong energy is not taken', moment: 'return', to: { arrive: { return: 'luma-melt' } } as unknown as Moves, style: 'set' },
  { name: 'an unknown name is not taken', moment: 'break', to: { arrive: { break: 'swirl' } } as unknown as Moves, style: 'set' },
  { name: 'an own part of no beats, of NaN beats or a bad under is not taken', moment: 'break', from: { exit: { break: own(0, 'cut') } }, to: { arrive: { break: { own: NaN, under: 'fade' } } }, style: 'set', out: 0, into: 0 },
  { name: 'an own part with an unknown under is not taken', moment: 'break', to: { arrive: { break: { own: 4, under: 'wipe' } } } as unknown as Moves, style: 'set', into: 0 },
  { name: 'a key takes no declaration', moment: 'manual', from: { exit: { phrase: own(4, 'cut') } }, to: { arrive: { phrase: own(4, 'cut') } }, style: 'set', out: 0, into: 0, beats: 1 },
];
for (const row of PLANS) {
  test('plan: ' + row.name, function () {
    const M = MOMENTS[row.moment];
    const pl = plan(row.moment, show('a', 'peak', row.from), show('b', 'peak', row.to), counter(), null);
    if (row.style === 'set') {
      const h = HAND_OVERS.filter(function (x) { return x.name === pl.style; })[0];
      assert.equal(h.energy, M.energy, pl.style + ' is of the moment\'s energy');
    } else assert.equal(pl.style, row.style);
    for (const k of ['out', 'mix', 'into', 'beats'] as const) {
      if (row[k] !== undefined) assert.ok(near(pl[k], row[k] as number), k + ' ' + pl[k] + ', not ' + row[k]);
    }
    assert.ok(near(pl.out + pl.mix + pl.into, pl.beats), 'the parts make the change');
    assert.ok(pl.beats >= M.lo - 1e-9 && pl.beats <= M.hi + 1e-9, 'within the moment: ' + pl.beats);
    if (M.bars) assert.ok(pl.beats === 4 || pl.beats === 8, 'whole bars: ' + pl.beats);
  });
}

// ---- at(): the three parts in a row ----
test('at: the ends are exactly the two pictures; OUT shows the leaving show, IN the arriving one', function () {
  const rows = [
    plan('break', show('a', 'peak', { exit: { break: own(8, 'fade') } }), show('b', 'break', { arrive: { break: own(12, 'fade') } }), counter(), null),
    plan('drop', show('a', 'peak'), show('b', 'peak', { arrive: { drop: own(1, 'cut') } }), counter(), null),
    plan('return', show('a', 'peak'), show('b', 'peak'), counter(), null),
    plan('phrase', show('a', 'peak', { exit: { phrase: own(3, 'cut') } }), show('b', 'peak'), counter(), null),
  ];
  for (const pl of rows) {
    const s = at(pl, 0);
    if (pl.out > 0 || pl.mix > 0) assert.deepEqual([s.exit, s.p], [0, 0], pl.style + ' at 0');
    assert.equal(s.arrive, 0);
    const e = at(pl, pl.beats);
    assert.deepEqual([e.exit, e.arrive, e.p], [1, 1, 1], pl.style + ' at the end');
    let last = at(pl, 0);
    for (let x = 0; x <= pl.beats; x += pl.beats / 400) {
      const v = at(pl, x);
      assert.ok(v.exit >= last.exit - 1e-12 && v.arrive >= last.arrive - 1e-12 && v.p >= last.p - 1e-12, 'never back while going on');
      if (x < pl.out) assert.ok(v.p === 0 && v.arrive === 0, 'OUT: only the leaving picture');
      if (x > pl.out + pl.mix + 1e-9) assert.ok(v.p === 1 && v.exit === 1, 'IN: only the arriving picture');
      last = v;
    }
  }
});

// ---- the set's pick: never the same twice in a row, reproducible from a seed ----
test('pick: never the same hand-over twice in a row, and the same seed gives the same picks', function () {
  for (const e of ['hard', 'slow', 'medium'] as const) {
    let last: HandOver | null = null;
    const r = counter();
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const h = pickHandOver(e, r, last);
      assert.notEqual(h, last);
      seen.add(h);
      last = h;
    }
    assert.equal(seen.size, HAND_OVERS.filter(function (x) { return x.energy === e; }).length, 'every one of the energy comes up');
  }
  const run = function (seed: number): string[] {
    const s = [show('p1', 'peak'), show('p2', 'peak'), show('p3', 'peak'), show('r1', 'break'), show('r2', 'break')];
    const d = new Director(s, 0, seed);
    const out: string[] = [];
    for (let i = 0; i < 40; i++) {
      const c = d.change;
      d.jump(1, frame(i, 128, false, i * 2));
      if (d.change && d.change !== c) out.push(d.change.plan.style); // a key back to the show on screen turns the change, it plans none
    }
    return out;
  };
  assert.deepEqual(run(7), run(7));
  assert.notDeepEqual(run(7), run(8));
  const r7 = run(7);
  for (let i = 1; i < r7.length; i++) assert.notEqual(r7[i], r7[i - 1], 'no repeat at ' + i);
});

// ---- the director plays it ----
function frame(time: number, bpm: number, bd: boolean, beatPos: number, extra?: Partial<AudioFrame>): AudioFrame {
  const bi = Math.floor(beatPos);
  return Object.assign({
    time, dt: 1 / 60, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: bd ? 0.18 : 1, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: bd, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, extra || {});
}
/** Drives a director at 60 frames a second; `bdAt(beat)` is the breakdown flag, `dropAt` beats of drops. */
function drive(d: Director, bpm: number, from: number, to: number, bdAt: (b: number) => boolean, dropAt: number[], each?: (b: number) => void): number {
  let t = from * 60 / bpm;
  let prev = from - 1e-9;
  for (;;) {
    t += 1 / 60;
    const b = t * bpm / 60;
    if (b > to) return t;
    const bi = Math.floor(b), onBeat = bi > Math.floor(prev);
    const drop = dropAt.some(function (x) { return x > prev && x <= b; });
    d.update(frame(t, bpm, bdAt(b) && !drop, b, { onBeat, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0, onDrop: drop }));
    prev = b;
    if (each) each(b);
  }
}

for (const bpm of [120, 128, 140, 150, 160, 175]) {
  test('drop at ' + bpm + ' BPM: the show stays, and a shared drop effect plays over it from the drop\'s own frame, done within one beat', function () {
    const styles = new Set<number>();
    for (let trial = 0; trial < 12; trial++) {
      const s = [show('p1', 'peak'), show('p2', 'peak'), show('p3', 'peak'), show('r1', 'break')];
      const d = new Director(s, 0, trial);
      const drop = 200.37;
      let startedAt = -1, wholeAt = -1, before: Scene | null = null, last = 0;
      drive(d, bpm, 0, 220, function (b) { return b > 140 && b < drop; }, [drop], function (b) {
        assert.equal(d.change, null, 'no change of show at beat ' + b.toFixed(2));
        const v = d.view;
        if (b < drop) { before = d.cur.scene; assert.ok(!v.over && v.p === 1, 'nothing over the show before the drop'); return; }
        assert.equal(d.cur.scene, before, 'the same show');
        if (startedAt < 0) {
          startedAt = b;
          assert.ok(v.over && v.p > 0, 'the effect is seen on the drop\'s frame');
          assert.equal(HAND_OVERS[v.style].energy, 'hard');
          assert.equal(d.flash, HAND_OVERS[v.style].flash * OVER_DROP_FLASH, 'the page\'s flash keeps the effect\'s share');
          styles.add(v.style);
        } else if (wholeAt < 0) assert.ok(!v.over || v.p > last, 'it runs on');
        last = v.p;
        if (wholeAt < 0 && !v.over) wholeAt = b;
      });
      assert.ok(startedAt >= 0 && startedAt - drop < 1 / 60 * bpm / 60 + 1e-9, 'started on the drop at ' + startedAt);
      assert.ok(wholeAt > 0 && wholeAt - startedAt <= 1 + 1e-9, 'whole ' + (wholeAt - startedAt).toFixed(3) + ' beats after the drop\'s frame');
    }
    assert.ok(styles.size >= 3, 'different effects over the nights: ' + styles.size);
  });
}

test('what plays over a show on its drop is the show\'s word: one effect by name, the page\'s pick, or its own bang', function () {
  for (const word of [undefined, 'any', 'own', 'shockwave', 'white-out'] as const) {
    const a = show('a', 'peak');
    if (word) a.story = { drop: word };
    const d = new Director([a], 0, 3);
    let over = false, style = '', flash = NaN;
    drive(d, 128, 0, 110, function (b) { return b > 64 && b < 100; }, [100], function (b) {
      if (b >= 100 && !(flash === flash)) { over = d.view.over; style = HAND_OVERS[d.view.style].name; flash = d.flash; }
    });
    if (word === 'own') { assert.equal(over, false, 'nothing over it'); assert.equal(flash, 0, 'and no flash of the page\'s'); }
    else { assert.equal(over, true, String(word)); if (word && word !== 'any') assert.equal(style, word); }
  }
});

test('a key while a drop\'s effect plays: the change of show has the mixer', function () {
  const s = [show('a', 'peak'), show('b', 'peak')];
  const d = new Director(s, 0, 3);
  let t = 0;
  t = drive(d, 128, 0, 100.3, function (b) { return b > 64 && b < 100; }, [100]);
  assert.equal(d.view.over, true);
  d.jump(1, frame(t, 128, false, 100.3));
  assert.equal(d.view.over, false);
  assert.ok(d.change);
});

test('a lock and a key are never held back by the minimum (I7)', function () {
  const s = [show('p1', 'peak'), show('p2', 'peak'), show('p3', 'peak'), show('r1', 'break')];
  const d = new Director(s, 0, 1);
  let b = 0;
  const step = function (): void { b += 128 / 60 / 60; d.update(frame(b * 60 / 128, 128, false, b)); };
  for (let i = 0; i < 30; i++) step();
  for (const target of [s[0], s[1], s[2]]) {
    d.jump(target, frame(b * 60 / 128, 128, false, b));
    // at once; during a MIX, once that MIX has reached its nearer end (within CLEAR_BEATS: no picture jumps)
    let frames = 0;
    while (d.cur.scene !== target && frames < 60) { step(); frames++; }
    assert.equal(d.cur.scene, target, 'the key changes the show');
    assert.ok(frames <= Math.ceil(CLEAR_BEATS * 3600 / 128), 'within ' + CLEAR_BEATS + ' of a beat: ' + frames + ' frames');
    step();
  }
  for (let i = 0; i < 40; i++) step(); // p3 has fully come in
  d.lock(s[1], false);
  step();
  assert.equal(d.cur.scene, s[1], 'the lock changes the show in its frame');
  assert.ok(d.change && d.change.plan.moment === 'manual' && d.change.plan.beats === 1, 'in one beat');
});

/** `leave` on screen and settled, then a hand-over to `come` from a bar line (beat 12). */
function handing(d: Director, leave: Scene, come: Scene): number {
  d.lock(leave, true);
  const t = drive(d, 128, 0, 12.01, function () { return false; }, []);
  d.lock(null, false);
  assert.equal(d.handOver(come.name, frame(t, 128, false, 12.01)), true);
  return t;
}

test('a scene breaks in the middle of a change: the healthy one takes the screen at once (I8)', function () {
  for (const which of ['coming', 'going'] as const) {
    const s = [show('p1', 'peak', { exit: { break: own(8, 'fade') } }), show('r1', 'break', { arrive: { break: own(8, 'fade') } }), show('r2', 'break')];
    const d = new Director(s, 0, 3);
    handing(d, s[0], s[1]);
    drive(d, 128, 12.01, 16, function () { return false; }, []);
    assert.ok(d.change && d.prev, 'a change is under way');
    const going = d.prev!.scene, coming = d.cur.scene;
    d.markBroken(which === 'coming' ? coming : going, frame(40, 128, true, 20));
    assert.equal(d.change, null, 'no change is left half done');
    assert.notEqual(d.cur.scene, which === 'coming' ? coming : going, 'the broken one is gone');
    assert.equal(d.cur.scene, which === 'coming' ? going : coming, 'the healthy one of the two has the screen');
    assert.equal(d.cur.frame.exit, 0);
  }
});

test('a hand-over called off (the DJ pulls the new track out): the own exit runs back to 0 without a pop, and the show plays on (I3)', function () {
  const s = [show('p1', 'peak', { exit: { break: own(8, 'fade') } }), show('r1', 'break'), show('r2', 'break')];
  const d = new Director(s, 0, 5);
  handing(d, s[0], s[1]);
  let peak = 0, lastExit = 0, worst = 0, calledOff = -1;
  drive(d, 128, 12.01, 52, function () { return false; }, [], function (b) {
    const f = d.prev && d.prev.scene === s[0] ? d.prev.frame : d.cur.scene === s[0] ? d.cur.frame : null;
    if (!f) return;
    worst = Math.max(worst, Math.abs(f.exit - lastExit));
    lastExit = f.exit;
    peak = Math.max(peak, f.exit);
    if (calledOff < 0 && f.exit >= 0.6) { calledOff = b; assert.equal(d.handOver('P1', frame(b * 60 / 128, 128, false, b)), true); }
  });
  assert.ok(calledOff > 0 && peak >= 0.6 && peak < 0.7, 'the exit reached ' + peak.toFixed(2));
  assert.equal(d.cur.scene, s[0], 'p1 is the show again');
  assert.equal(d.change, null);
  assert.equal(d.cur.frame.exit, 0, 'its exit is back at 0');
  assert.ok(worst < 0.05, 'no frame jumps the exit: worst step ' + worst.toFixed(3));
});

test('the frames of two own shows meeting: who plays which part, which of its moves, and over how many beats', function () {
  const s = [show('p1', 'peak', { exit: { phrase: own(3, 'cut'), break: own(8, 'cut') } }), show('r1', 'break', { arrive: { break: own(12, 'fade'), phrase: own(12, 'fade') } })];
  const d = new Director(s, 0, 2);
  handing(d, s[0], s[1]);
  let sawOut = false, sawIn = false;
  drive(d, 128, 12.01, 60, function () { return false; }, [], function () {
    if (!d.change || !d.prev) return;
    const o = d.prev.frame, i = d.cur.frame;
    // the longer of its two exits (the breakdown's); of two as long, the phrase's
    assert.equal(o.moment, 'break'); assert.equal(i.moment, 'phrase');
    assert.equal(o.own, true); assert.equal(i.own, true);
    assert.equal(o.moveBeats, 8); assert.equal(i.moveBeats, 12);
    if (o.exit > 0 && o.exit < 1) { sawOut = true; assert.equal(i.arrive, 0, 'the entrance waits for the exit'); assert.equal(d.mix, 0); }
    if (i.arrive > 0 && i.arrive < 1) { sawIn = true; assert.equal(o.exit, 1, 'the exit is over'); assert.equal(d.mix, 1); }
  });
  assert.ok(sawOut && sawIn);
  assert.equal(d.cur.scene, s[1]);
  assert.deepEqual([d.cur.frame.exit, d.cur.frame.arrive, d.cur.frame.moment, d.cur.frame.own, d.cur.frame.moveBeats], [0, 1, null, false, 0]);
});

test('the microphone\'s hand-over starts on a bar line and ends on one (I6)', function () {
  const s = [show('p1', 'peak'), show('p2', 'peak'), show('p3', 'peak'), show('r1', 'break')];
  for (let trial = 0; trial < 6; trial++) {
    const d = new Director(s, 0, trial);
    let began = -1, ended = -1, was = false;
    drive(d, 124, 0, 300, function (b) { return b > 64 && b < 96; }, [96], function (b) {
      const ph = !!d.change && d.change.plan.moment === 'phrase';
      if (ph && !was && began < 0) began = b;
      if (!ph && was && began > 0 && ended < 0) ended = b;
      was = ph;
    });
    const fr = 124 / 60 / 60; // one frame's beats
    assert.ok(began > 0 && ended > 0, 'a hand-over happened');
    assert.ok(began - Math.floor(began / 4) * 4 < fr + 1e-9, 'began on a bar line: ' + began);
    assert.ok(ended - Math.floor(ended / 4) * 4 < fr + 1e-9, 'ended on a bar line: ' + ended);
  }
});

test('a change that begins between beats: the mixer gets where in its beat the MIX began (push steps on the music\'s beats)', function () {
  const s = [show('r1', 'break'), show('p1', 'peak'), show('p2', 'peak')];
  for (const late of [0, 1 / 3, 0.7]) for (const by of ['a key', 'the decks'] as const) {
    const d = new Director(s, 0, 3);
    const flip = 30 + late;
    const t = drive(d, 128, 0, flip, function () { return false; }, []);
    const a = frame(t, 128, false, flip);
    if (by === 'a key') d.jump(1, a); else d.handOver(null, a);
    let seen = -1;
    drive(d, 128, flip, flip + 0.2, function () { return false; }, [], function () { seen = d.view.phase; });
    const fr = 128 / 60 / 60;
    const off = Math.abs(seen - late), wrap = Math.min(off, 1 - off);
    assert.ok(wrap <= fr + 1e-9, by + ' began ' + late.toFixed(3) + ' into its beat: the MIX\'s phase ' + seen.toFixed(3));
  }
});

test('a rehearsal (?look=): one hand-over again and again between the two shows; a called-off change; an unknown word', function () {
  const s = [show('p1', 'peak'), show('p2', 'peak'), show('r1', 'break'), show('r2', 'break')];
  const d = new Director(s, 0, 4);
  assert.equal(d.rehearse('swirl', [s[0], s[2]]), false);
  assert.equal(d.rehearse('white-out', [s[0], s[2]]), true);
  const styles: string[] = [], shows: string[] = [];
  drive(d, 128, 0, 200, function (b) { return b > 40 && b < 120; }, [], function () {
    if (d.change && styles.length < 40 && (!shows.length || shows[shows.length - 1] !== d.cur.scene.name)) { styles.push(d.change.plan.style); shows.push(d.cur.scene.name); }
  });
  assert.ok(shows.length >= 4, 'changes: ' + shows.join(' '));
  assert.ok(styles.every(function (x) { return x === 'white-out'; }), 'only the white-out: ' + styles.join(' '));
  for (let i = 1; i < shows.length; i++) assert.notEqual(shows[i], shows[i - 1]);
  assert.ok(shows.every(function (n) { return n === 'p1' || n === 'r1'; }), 'between the two shows: ' + shows.join(' '));
  const c = new Director(s, 0, 4);
  c.rehearse('calloff', [s[0], s[2]]);
  let peak = 0, back = false;
  drive(c, 128, 0, 120, function () { return false; }, [], function () {
    if (c.change) { peak = Math.max(peak, c.mix); if (c.change.dir < 0) back = true; }
  });
  assert.ok(back && peak > 0 && peak < 1, 'it ran back before the end: ' + peak.toFixed(2));
});

test('however a show comes in, the first frame it is drawn has its story entered, from nothing, at beat 0: also after two quick keys', function () {
  for (let gap = 1; gap <= 24; gap++) for (const how of ['keys', 'decks', 'own exit'] as const) {
    const names = ['a', 'b', 'c', 'd'], bad: string[] = [], known = new Set<string>();
    const s = names.map(function (n) {
      const x = show(n, 'both', how === 'own exit' ? { exit: { phrase: own(4, 'cut') } } : undefined);
      let was = -1;
      x.enter = function () { was = -1; };
      x.update = function (f) { const st = f.story; if (was < 0 && !(st.entered && st.from === null && st.beatsIn === 0 && f.t === 0)) bad.push(n + ' first drawn in ' + st.chapter + ', entered ' + st.entered + ', beat ' + st.beatsIn); was = 1; known.add(n); };
      return x;
    });
    const d = new Director(s, 0, gap);
    let frames = 0;
    drive(d, 128, 0, 40, function () { return false; }, [], function (b) {
      const a = frame(b * 60 / 128, 128, false, b);
      d.drawSeen(a, function () { /* */ });
      frames++;
      if (frames === 100 || frames === 100 + gap) { if (how === 'keys') d.jump(1, a); else d.handOver(null, a); }
    });
    assert.deepEqual(bad, [], how + ', ' + gap + ' frames apart');
    assert.ok(known.size >= 2);
  }
});

test('the show has not begun: no story runs, a scene locked from the URL is there at once; the first picture begins it', function () {
  const s = [show('a', 'both'), show('b', 'both')];
  const d = new Director(s, 0, 1);
  d.open = false;
  const other = s.filter(function (x) { return x !== d.cur.scene; })[0];
  d.lock(other, true);
  drive(d, 128, 0, 60, function () { return false; }, [], function () {
    assert.deepEqual([d.cur.scene, d.change, d.cur.frame.story.entered, d.cur.frame.story.beatsIn], [other, null, false, 0]);
    assert.ok(d.cur.frame.audio, 'the warm-up can draw it');
  });
  d.open = true;
  let first = true;
  drive(d, 128, 60, 64, function () { return false; }, [], function () {
    const f = d.cur.frame;
    if (first) assert.deepEqual([f.story.chapter, f.story.entered, f.story.from, f.t], ['intro', true, null, 0]);
    first = false;
  });
  assert.ok(Math.abs(d.cur.frame.story.beatsIn - 4) < 0.1);
});

test('the next show is the one shown longest ago, whatever brought the others in', function () {
  const s = ['a', 'b', 'c', 'd', 'e'].map(function (n) { return show(n, n < 'c' ? 'peak' : 'break'); });
  const d = new Director(s, 0, 2);
  const order: Scene[] = [d.cur.scene];
  let b = 0;
  for (let i = 0; i < 20; i++) {
    const a = frame(b * 60 / 128, 128, false, b);
    const rest = s.filter(function (x) { return x !== d.cur.scene; });
    const longest = rest.slice().sort(function (x, y) { return order.lastIndexOf(x) - order.lastIndexOf(y); })[0];
    if (i % 5 === 3) d.jump(s[(i * 7) % 5] === d.cur.scene ? 1 : s[(i * 7) % 5], a);
    else {
      d.handOver(null, a);
      if (order.indexOf(longest) >= 0) assert.equal(d.cur.scene, longest, 'hand-over ' + i); else assert.ok(order.indexOf(d.cur.scene) < 0, 'one nobody has seen yet');
    }
    order.push(d.cur.scene);
    drive(d, 128, b, b + 40, function () { return false; }, []);
    b += 40;
  }
});

// ---- The page's colour split, and how much of it a show takes ----
test('a show that says nothing about the colour split has the page\'s to the bit; with 0 only the lens\'s fringe is left', function () {
  for (const beat of [0, 0.3, 1]) for (const intensity of [0, 0.18, 0.77, 1.1]) for (const drop of [0, 0.4, 1]) for (const plain of [0, 0.006]) {
    assert.equal(splitLevel(beat, intensity, drop, plain, 1), 0.004 + 0.02 * beat * intensity + 0.05 * drop + plain); // as it was before Scene.split
    assert.equal(splitLevel(beat, intensity, drop, plain, 0), 0.004);
    const half = splitLevel(beat, intensity, drop, plain, 0.5), all = splitLevel(beat, intensity, drop, plain, 1);
    assert.ok(Math.abs(half - 0.004 - (all - 0.004) / 2) < 1e-12);
  }
  assert.ok(/uAberr\.value = splitLevel\(h\.beat, h\.intensity, a\.dropFlash, page\.split \+ hit\.split, director\.split\);/.test(readFileSync('src/visualizer/main.ts', 'utf8')), 'the page draws with it, on the beat: a roll of kicks does not shake it');
});

test('the colour split through a hand-over: each show has its say by its share of the picture, and what it sets in a frame counts in that frame', function () {
  for (const [a, b] of [[undefined, undefined], [undefined, 0], [0, undefined], [0.2, 0.8]] as Array<[number | undefined, number | undefined]>) {
    const s = [show('a', 'both', { exit: { phrase: own(4, 'fade') } }), show('b', 'both')];
    if (a !== undefined) s[0].split = a;
    if (b !== undefined) s[1].split = b;
    const from = a === undefined ? 1 : a, to = b === undefined ? 1 : b;
    const d = new Director(s, 0, 1);
    handing(d, s[0], s[1]);
    let last = NaN, out = false, mixed = false;
    drive(d, 128, 12.01, 32, function () { return false; }, [], function () {
      const now = d.split;
      if (d.prev && d.mix === 0) { out = true; assert.equal(now, from, 'the leaving show alone'); }
      if (d.prev && d.mix > 0 && d.mix < 1) { mixed = true; assert.ok(Math.abs(now - (from + (to - from) * d.mix)) < 1e-12); }
      if (from === to) assert.equal(now, from);
      assert.ok(!(Math.abs(now - last) > 0.05), 'no step: ' + last + ' -> ' + now);
      last = now;
    });
    assert.ok(out && mixed);
    assert.equal(d.split, to);
    s[1].split = 0.35;
    assert.equal(d.split, 0.35, 'as it was last set');
  }
});
