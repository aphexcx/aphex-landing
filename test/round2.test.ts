// PR 54 round 2 (the gate's G1 to G9): rows that were red on 988821217767e6411214c74f97fcf6c78122d2de.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director, MIN_SHOW_BEATS, Slot } from '../src/visualizer/director';
import { Frame, Kind, Moment, Moves, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { HAND_OVERS, HandOver, MOMENTS, plan } from '../src/visualizer/transitions';

interface Spy extends Scene { updates: number; enters: number; throwOnEnter?: number }
function show(name: string, kind: Kind, moves?: Moves, throwOnEnter?: number): Spy {
  const s: Spy = {
    name, kind, moves, scene: null as never, camera: null as never, bloom: 1, updates: 0, enters: 0, throwOnEnter,
    enter: function () { s.enters++; if (s.throwOnEnter !== undefined && s.enters >= s.throwOnEnter) throw new Error(name + ' will not enter'); },
    update: function () { s.updates++; }, resize: function () { /* */ },
  };
  return s;
}
const own = function (n: number, under: 'cut' | 'fade' | 'add') { return { own: n, under }; };
function counter(): () => number { let i = 0; return function () { i = (i + 1) % 97; return i / 97; }; }

function frame(time: number, bpm: number, bd: boolean, beatPos: number, extra?: Partial<AudioFrame>): AudioFrame {
  const bi = Math.floor(beatPos);
  return Object.assign({
    time, dt: 1 / 60, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: bd ? 0.18 : 1, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: bd, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, extra || {});
}
/** A clock that the rows drive frame by frame at 60 a second. */
class Clock {
  t = 0; b = 0; prev = -1e-9;
  constructor(public d: Director, public bpm = 128) { }
  step(bd: boolean, extra?: Partial<AudioFrame>): AudioFrame {
    this.t += 1 / 60; this.b += this.bpm / 60 / 60;
    const bi = Math.floor(this.b), onBeat = bi > Math.floor(this.prev);
    this.prev = this.b;
    const a = frame(this.t, this.bpm, bd, this.b, Object.assign({ onBeat, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0 }, extra || {}));
    this.d.update(a);
    return a;
  }
  run(beats: number, bd: (b: number) => boolean, each?: () => void): void { const end = this.b + beats; while (this.b < end) { this.step(bd(this.b)); if (each) each(); } }
}
/** Which shows are seen this frame: the arriving one once the MIX begins, the leaving one until it ends. */
function seenNow(d: Director): { cur: boolean; prev: boolean } { return { cur: !d.prev || d.mix > 0, prev: !!d.prev && d.mix < 1 }; }

// ---- G1: a show is updated and drawn on a frame if and only if it is seen ----
test('G1: the arriving show is not updated or drawn during the leaving show\'s own exit, nor the leaving one during the arriving one\'s own entrance', function () {
  const A = show('A', 'peak', { exit: { break: own(8, 'cut') } });
  const R = show('R', 'break', { arrive: { break: own(8, 'cut') } });
  const d = new Director([A, R], 0, 1);
  const c = new Clock(d);
  d.lock(A, true); c.run(4, function () { return false; }); d.lock(null, false);
  c.run(MIN_SHOW_BEATS + 4, function () { return false; });
  let out = 0, inn = 0, mix = 0;
  const drawn = new Map<Scene, number>();
  c.run(30, function () { return true; }, function () {
    const before = new Map<Scene, number>([[A, A.updates], [R, R.updates]]);
    const drew = d.drawSeen(frame(c.t, 128, true, c.b), function (s: Slot) { drawn.set(s.scene, (drawn.get(s.scene) || 0) + 1); });
    if (!d.change || !d.prev) return;
    const p = d.mix;
    const arriving = d.cur.scene as Spy, leaving = d.prev.scene as Spy;
    if (p === 0) { out++; assert.equal(arriving.updates, before.get(arriving), 'OUT: the arriving show is not updated'); assert.equal(!!drew.cur, false, 'OUT: nor drawn'); assert.equal(!!drew.prev, true); }
    else if (p === 1) { inn++; assert.equal(leaving.updates, before.get(leaving), 'IN: the leaving show is not updated'); assert.equal(!!drew.prev, false, 'IN: nor drawn'); assert.equal(!!drew.cur, true); }
    else { mix++; assert.ok(!!drew.cur && !!drew.prev, 'MIX: both'); }
  });
  assert.ok(out > 100 && inn > 100, 'OUT ' + out + ' and IN ' + inn + ' frames were seen');
});

test('G1: a show seen for the first time starts its clocks there (t and beats 0), entered once before', function () {
  const A = show('A', 'peak', { exit: { break: own(8, 'cut') } });
  const R = show('R', 'break');
  const d = new Director([A, R], 0, 1);
  const c = new Clock(d);
  d.lock(A, true); c.run(4, function () { return false; }); d.lock(null, false);
  c.run(MIN_SHOW_BEATS + 4, function () { return false; });
  let first: Frame | null = null;
  const entered = R.enters; // R opened the page; this visit enters it once more, before it is seen
  let enteredWhenSeen = -1;
  c.run(30, function () { return true; }, function () {
    if (!first && d.cur.scene === R && (d.mix > 0 || !d.change)) enteredWhenSeen = R.enters;
    // first seen: its MIX begins, or (a cut under the exit) the change is over
    if (!first && d.cur.scene === R && (d.mix > 0 || !d.change)) first = Object.assign({}, d.cur.frame);
  });
  assert.ok(first, 'R was seen');
  assert.equal(first!.t, 0); assert.equal(first!.beats, 0);
  assert.equal(enteredWhenSeen, entered + 1, 'entered once for this visit, before it was first seen');
});

test('G1: the leaving show breaks during OUT: the frame says the arriving show was not drawn, so it is not shown', function () {
  const A = show('A', 'peak', { exit: { break: own(8, 'cut') } });
  const R = show('R', 'break');
  const d = new Director([A, R, show('P', 'peak')], 0, 1);
  const c = new Clock(d);
  d.lock(A, true); c.run(4, function () { return false; }); d.lock(null, false);
  c.run(MIN_SHOW_BEATS + 4, function () { return false; });
  c.run(3, function () { return true; });
  assert.ok(d.change && d.mix === 0, 'in OUT');
  const drew = d.drawSeen(frame(c.t, 128, true, c.b), function (s: Slot) { if (s.scene === A) throw new Error('A breaks'); });
  assert.equal(d.prev, null, 'A is gone');
  assert.equal(d.complete(drew), false, 'what would be composited was not drawn this frame');
});

// ---- G2: every plan is finite and inside its moment ----
test('G2: plan() over every moment, hand-over and own length gives finite lengths inside the moment', function () {
  const names: HandOver[] = HAND_OVERS.map(function (h) { return h.name; });
  const moments: Moment[] = ['drop', 'break', 'return', 'phrase', 'manual'];
  const lens = [0, 1, 8, 32];
  const unders: Array<'cut' | 'fade' | 'add'> = ['cut', 'fade', 'add'];
  let n = 0;
  for (const m of moments) {
    const M = MOMENTS[m];
    const check = function (pl: ReturnType<typeof plan>, what: string): void {
      n++;
      for (const k of ['out', 'mix', 'into', 'beats'] as const) assert.ok(isFinite(pl[k]) && pl[k] >= 0, what + ': ' + k + ' ' + pl[k]);
      assert.ok(pl.beats > 0 && pl.beats >= M.lo - 1e-9 && pl.beats <= M.hi + 1e-9, what + ': beats ' + pl.beats);
      assert.ok(Math.abs(pl.out + pl.mix + pl.into - pl.beats) < 1e-9, what + ': the parts make the change');
    };
    for (const h of names) check(plan(m, show('a', 'peak'), show('b', 'peak'), counter(), null, h), m + ' look=' + h);
    for (const ol of lens) for (const il of lens) for (const u of unders) for (const v of unders) {
      const ex = ol ? { exit: { break: own(ol, u), return: own(ol, u), phrase: own(ol, u) } } : undefined;
      const ar = il ? { arrive: { drop: own(il, v), break: own(il, v), return: own(il, v), phrase: own(il, v) } } : undefined;
      check(plan(m, show('a', 'peak', ex), show('b', 'peak', ar), counter(), null), m + ' own ' + ol + u + '/' + il + v);
    }
  }
  assert.ok(n > 800, 'plans checked: ' + n);
});

// ---- G3: a drop is seen on its own frame, also when the beat clock snaps back to its downbeat ----
for (const phase of [0.1, 0.2, 0.35]) {
  test('G3: a drop heard ' + phase + ' of a beat late: the new show is on screen on the drop\'s frame', function () {
    const d = new Director([show('r', 'break'), show('p1', 'peak'), show('p2', 'peak')], 0, 2);
    let t = 0;
    for (let b = 0.01; b < 200 + phase; b += 128 / 3600) { t += 1 / 60; d.update(frame(t, 128, b > 100, b)); }
    const before = d.cur.scene;
    t += 1 / 60;
    d.update(frame(t, 128, false, 200, { onDrop: true, dropFlash: 1 })); // the detector rounds the clock down to the downbeat
    assert.notEqual(d.cur.scene, before, 'a new show');
    assert.ok(d.mix > 0, 'and it is seen on this frame: mix ' + d.mix);
  });
}

// ---- G4: begin() ends, whatever enters ----
test('G4: every other scene broken and the current one refusing to enter again: the change gives up, the page does not hang', function () {
  const A = show('A', 'break'), B = show('B', 'peak', undefined, 2), C = show('C', 'peak', undefined, 1), D = show('D', 'peak', undefined, 1);
  const d = new Director([A, B, C, D], 0, 3);
  const dd = d as unknown as { pick: (k: string) => Scene };
  const pick = dd.pick.bind(d);
  let calls = 0;
  dd.pick = function (k: string): Scene { if (++calls > 1000) throw new Error('begin() does not end'); return pick(k); };
  const c = new Clock(d);
  c.run(2, function () { return false; });
  d.lock(B, true); c.step(false); d.lock(null, false);       // A to B, A still most on screen
  d.jump(C, frame(c.t, 128, false, c.b));                    // C will not enter, nor B again
  assert.ok(d.alive, 'a scene is still drawn');
});

// ---- G5: a locked show gets the drop's flash ----
test('G5: after a drop whose hand-over took the whole flash, a drop on a locked show flashes again', function () {
  const r = show('r', 'break'), p = show('p', 'peak', { arrive: { drop: 'white-out' } });
  const d = new Director([r, p], 0, 4);
  const c = new Clock(d);
  c.run(24, function () { return true; });
  c.step(false, { onDrop: true });
  assert.equal(d.flash, 0, 'the white-out is its own flash');
  c.run(8, function () { return false; });
  d.lock(r, true);
  c.run(30, function () { return true; });
  c.step(false, { onDrop: true });
  assert.equal(d.flash, 1, 'the locked show gets the page\'s flash');
});

// ---- G6: a rest show never outlives its drop (the whole class: test/drop-rule.test.ts) ----
for (const way of ['a phrase change in a long breakdown', 'a key in a breakdown'] as const) {
  test('G6: ' + way + ', then a real drop 8 beats later: a new peak show on the drop', function () {
    const d = new Director([show('r1', 'break'), show('r2', 'break'), show('p1', 'peak'), show('p2', 'peak')], 0, 5);
    const c = new Clock(d, 120);
    if (way === 'a phrase change in a long breakdown') {
      const at = d.cur;
      while (d.cur === at || d.change) c.step(true);      // the change after the longest a show plays
    } else {
      c.run(40, function () { return true; });
      d.jump(d.scenes.filter(function (s) { return s.kind === 'break' && s !== d.cur.scene; })[0], frame(c.t, 120, true, c.b));
      while (d.change) c.step(true);
    }
    c.run(8, function () { return true; });
    c.step(false, { onDrop: true });
    assert.ok(d.change && d.change.plan.moment === 'drop' && d.cur.scene.kind === 'peak', 'a drop change to a peak show');
  });
}

// ---- G7: a field of the contract never jumps while its show is on screen ----
const MOVES: Array<{ name: string; who: 'leaving' | 'arriving' }> = [
  { name: 'an own exit (8 beats, at a breakdown)', who: 'leaving' },
  { name: 'an own entrance (12 beats, at a breakdown)', who: 'arriving' },
];
for (const mv of MOVES) for (const at of [0.25, 0.5, 0.9]) for (const by of ['a drop', 'a key', 'the change called off'] as const) {
  test('G7: ' + mv.name + ' interrupted at ' + at + ' by ' + by + ': no field it reads jumps while it is drawn', function () {
    const A = show('A', 'peak', { exit: { break: own(8, 'cut') } });
    const G = show('G', 'break', { arrive: { break: own(12, 'cut') } });
    const P = show('P', 'peak'), K = show('K', 'peak');
    const d = new Director([A, G, P, K], 0, 6);
    const c = new Clock(d);
    d.lock(A, true); c.run(4, function () { return false; }); d.lock(null, false);
    c.run(MIN_SHOW_BEATS + 4, function () { return false; });
    const watched = mv.who === 'leaving' ? A : G;
    let last: { exit: number; arrive: number; own: boolean; moment: string | null } | null = null;
    let interrupted = false, kick = false, worst = 0, drawnAfter = 0;
    const watch = function (): void {
      const s = seenNow(d);
      const slot = d.cur.scene === watched && s.cur ? d.cur : d.prev && d.prev.scene === watched && s.prev ? d.prev : null;
      if (!slot) { last = null; return; }
      const f = slot.frame;
      if (last) {
        worst = Math.max(worst, Math.abs(f.exit - last.exit), Math.abs(f.arrive - last.arrive));
        // own and moment may change only where the show is at rest on one side (a move begins or has ended)
        const rest = (last.exit === 0 && last.arrive === 1) || (f.exit === 0 && f.arrive === 1);
        if (!rest) { assert.equal(f.own, last.own, 'own changed while drawn'); assert.equal(f.moment, last.moment, 'moment changed while drawn'); }
      }
      if (interrupted) drawnAfter++;
      last = { exit: f.exit, arrive: f.arrive, own: f.own, moment: f.moment };
    };
    for (let i = 0; i < 60 * 40; i++) {
      const v = mv.who === 'leaving' ? (d.prev && d.prev.scene === A ? d.prev.frame.exit : 0) : (d.cur.scene === G && d.change ? d.cur.frame.arrive : 0);
      if (!interrupted && d.change && d.change.plan.moment === 'break' && v >= at && v < 1) {
        interrupted = true;
        if (by === 'a drop') { c.step(false, { onDrop: true }); watch(); continue; }
        if (by === 'a key') { d.jump(K, frame(c.t, 128, true, c.b)); }
        if (by === 'the change called off') kick = true;
      }
      c.step(!kick);
      watch();
    }
    assert.ok(interrupted, 'the move was interrupted');
    assert.ok(worst < 0.08, 'the largest step of exit or arrive while drawn: ' + worst.toFixed(3));
    void drawnAfter;
  });
}

// ---- G9: the called-off rehearsal plays the first show's exit ----
test('G9: ?look=calloff&scene=a,b rehearses a\'s exit (a on screen, its change to b called off)', function () {
  const a = show('a', 'peak', { exit: { break: own(8, 'cut') } }), b = show('b', 'break');
  const d = new Director([show('r', 'break'), a, b], 0, 7);
  assert.equal(d.rehearse('calloff', [a, b]), true);
  const c = new Clock(d);
  let aLeft = false, ranBack = false;
  c.run(160, function () { return false; }, function () {
    if (d.change && d.prev && d.prev.scene === a && d.prev.frame.exit > 0) { aLeft = true; if (d.change.dir < 0) ranBack = true; }
  });
  assert.ok(aLeft && ranBack, 'a played its exit and it ran back');
});

test('G2: ?look=cut rehearses (no NaN, no hang)', function () {
  const d = new Director([show('a', 'peak'), show('b', 'break')], 0, 8);
  assert.equal(d.rehearse('cut', d.scenes.slice()), true);
  const c = new Clock(d);
  let changes = 0, was: Scene | null = null;
  c.run(120, function () { return false; }, function () {
    assert.ok(isFinite(d.mix), 'mix is a number');
    if (d.cur.scene !== was) { changes++; was = d.cur.scene; }
  });
  assert.ok(changes >= 3, 'it changes again and again: ' + changes);
});
