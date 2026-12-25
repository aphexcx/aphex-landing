// Black Hole's camera and beat state stays finite and well formed whatever the page hands it:
// no audio, a bpm of 0, a dt of 0, a long stall, a fresh entry, a drop, any variant, any chapter of its story from
// any other. Its story: the star explodes once, on a beat, at the beginning; the outro holds for minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ACROSS, FALL, Hole, MOTION, MOVES, blackHole, fallOf, novaBeat } from '../src/visualizer/scenes/black-hole';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { CHAPTERS, Chapter, STORY_AT_REST, Story } from '../src/visualizer/story';
import { at as whereIn, plan } from '../src/visualizer/transitions';
import type { ShadertoyScene } from '../src/visualizer/scenes/shadertoy-kit';

function audio(o: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  }, o) as AudioFrame;
}

function frame(t: number, a: AudioFrame, extra: Partial<Frame> = {}): Frame {
  return Object.assign({
    audio: a, t, beats: t * 2, travel: t * 2, dt: a.dt,
    colors: { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.6, 0.8), c: new THREE.Color(0.1, 0.1, 0.2) },
    variant: 0, story: STORY_AT_REST,
  }, extra) as Frame;
}

function finite(u: Hole['u']): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(u) as Array<keyof Hole['u']>) {
    const v = u[k].value as number | THREE.Vector2 | THREE.Vector3 | THREE.Vector4;
    const xs = typeof v === 'number' ? [v] : v.toArray();
    if (xs.some(function (x) { return !Number.isFinite(x); })) bad.push(k);
  }
  return bad;
}

const rows: Array<{ name: string; frames: Frame[] }> = [
  { name: 'no audio at all (silence, bpm 0, intensity 0)', frames: [0, 1, 2].map(function (t) { return frame(t, audio({ time: t, bpm: 0, intensity: 0, hasSignal: false, micState: 'off' })); }) },
  { name: 'dt of 0', frames: [frame(0, audio({ dt: 0 })), frame(0, audio({ dt: 0 }))] },
  { name: 'a long stall', frames: [frame(0, audio({})), frame(30, audio({ dt: 30 }), { dt: 30 })] },
  { name: 'the kick at full tilt, a drop, its flash', frames: [frame(0, audio({ kick: 1, beat: 1, bass: 2, intensity: 1.4, onDrop: true, dropFlash: 1 })), frame(0.1, audio({ kick: 1, beatPhase: 0.99, barPhase: 1, dropFlash: 1 }))] },
  { name: 'a breakdown', frames: [frame(0, audio({ breakdown: true, intensity: 0.05 })), frame(5, audio({ breakdown: true, intensity: 0.05, dt: 0.1 }))] },
  { name: 'odd variants and a huge travel', frames: [frame(0, audio({}), { variant: -7 }), frame(1, audio({}), { variant: 1e6, travel: 4095.9 })] },
  { name: 'a fresh entry (time goes back to 0)', frames: [frame(50, audio({})), frame(0, audio({}))] },
];

for (const row of rows) {
  test('black hole: ' + row.name, function () {
    const h = new Hole();
    for (const f of row.frames) h.update(f);
    assert.deepEqual(finite(h.u), []);
    const R = h.u.uCamR.value, U = h.u.uCamU.value, F = h.u.uCamF.value;
    assert.ok(Math.abs(R.length() - 1) < 1e-6 && Math.abs(U.length() - 1) < 1e-6 && Math.abs(F.length() - 1) < 1e-6, 'camera basis is unit');
    assert.ok(Math.abs(R.dot(U)) < 1e-6 && Math.abs(R.dot(F)) < 1e-6 && Math.abs(U.dot(F)) < 1e-6, 'camera basis is square');
    assert.ok(h.u.uTanH.value > 0.2 && h.u.uTanH.value < 1, 'field of view stays sane');
    assert.ok(h.u.uCamPos.value.length() > 10, 'camera stays well outside the hole');
    assert.ok(h.u.uCrown.value.w > 0 && h.u.uCrown.value.x > h.u.uCrown.value.w, 'inscription sits outside the Einstein ring');
  });
}

// ---- Its own exit and entrance (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): it falls into
// the hole and comes back out of it. What the contract asks of what the scene drives:
//  - while no own move plays it is exactly the usual show, whatever exit / arrive say;
//  - the move is a pure function of exit / arrive: a change called off leaves the show exactly where it was;
//  - at exit 0 and arrive 1 it is exactly the usual picture, and nothing comes on or goes in one frame;
//  - a whole move is finite and bounded at any tempo, with dt 0 and a stall.

/** A Hole made on a fixed random sequence (its entry seeds the disk's clock): two of them are the same show. */
function make(): Hole {
  const r = Math.random;
  let s = 12345;
  Math.random = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
  try {
    const h = new Hole();
    h.update(Object.assign(frame(0, audio({})), AT_REST)); // its first seen frame: t = 0
    return h;
  } finally {
    Math.random = r;
  }
}

/** The live beat at `bpm`, advanced by each frame's dt (a stall jumps it on, as the page's clock does). */
class Clock {
  beatPos = 0.37;
  time = 1 / 60;
  constructor(public bpm: number) {}
  step(dt: number, breakdown: boolean): AudioFrame {
    const before = this.beatPos;
    this.time += dt;
    this.beatPos += dt * this.bpm / 60;
    const bp = this.beatPos, fb = bp - Math.floor(bp), bi = Math.floor(bp);
    const onBeat = Math.floor(before) !== bi;
    return audio({
      time: this.time, dt, bpm: this.bpm, beatPos: bp, beatPhase: fb, beatIndex: bi, beatInBar: bi % 4,
      barPhase: ((bi % 4) + fb) / 4, beat: Math.exp(-fb * 5), kick: breakdown ? 0 : Math.exp(-fb * 8),
      bass: 0.6 + 0.3 * Math.sin(bp), intensity: breakdown ? 0.15 : 1, breakdown, onBeat,
      onKick: onBeat && !breakdown, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0,
    });
  }
}

interface Move { exit?: number; arrive?: number; moment?: Moment; own?: boolean; moveBeats?: number }
function moveFrame(a: AudioFrame, k: number, mv: Move | null): Frame {
  const f = Object.assign(frame(a.time, a, { beats: a.beatPos - 0.37, travel: 3 + k * 0.03, variant: Math.floor(k / 200) }), AT_REST) as Frame;
  if (mv) Object.assign(f, { exit: 0, arrive: 1, moment: 'break', own: true, moveBeats: 8 }, mv);
  return f;
}

/** Every value the scene drives (its uniforms), in a fixed order. */
function snap(h: Hole): number[] {
  const out: number[] = [];
  (Object.keys(h.u) as Array<keyof Hole['u']>).sort().forEach(function (k) {
    const v = h.u[k].value as number | THREE.Vector2 | THREE.Vector3 | THREE.Vector4;
    if (typeof v === 'number') out.push(v);
    else out.push.apply(out, v.toArray());
  });
  return out;
}

/** Runs a Hole from entry over n frames at bpm (frame k: its dt, a breakdown or not, the move or null). */
function run(bpm: number, n: number, at: (k: number) => { dt: number; bd: boolean; mv: Move | null }): number[][] {
  const h = make();
  const clk = new Clock(bpm);
  const snaps: number[][] = [];
  for (let k = 0; k < n; k++) {
    const w = at(k);
    h.update(moveFrame(clk.step(w.dt, w.bd), k, w.mv));
    snaps.push(snap(h));
  }
  return snaps;
}

test('black hole declares its own moves: a fall into the hole at a breakdown, out of it at a drop, a breakdown or a return', function () {
  assert.deepEqual(MOVES, {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 7, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  });
  assert.equal(blackHole().moves, MOVES, 'the scene the page builds carries them');
});

test('black hole: while no own move plays, nothing differs from the show simply playing, whatever exit and arrive say', function () {
  const cases: Array<{ name: string; mv: (x: number) => Move }> = [
    { name: 'a hand-over of the set, leaving', mv: function (x) { return { moment: 'phrase', own: false, exit: x, moveBeats: 4 }; } },
    { name: 'a hand-over of the set, arriving', mv: function (x) { return { moment: 'phrase', own: false, arrive: x, moveBeats: 4 }; } },
    { name: 'a drop, not own', mv: function (x) { return { moment: 'drop', own: false, arrive: x, moveBeats: 1 }; } },
    { name: 'own, at exit 0', mv: function () { return { moment: 'break', own: true, exit: 0 }; } },
    { name: 'own, at arrive 1', mv: function () { return { moment: 'return', own: true, arrive: 1, moveBeats: 3 }; } },
    { name: 'own drop entrance, at arrive 1', mv: function () { return { moment: 'drop', own: true, arrive: 1, moveBeats: 1 }; } },
  ];
  const dtOf = function (k: number): number { return k % 97 === 50 ? 0 : 1 / 60; };
  const A = run(128, 900, function (k) { return { dt: dtOf(k), bd: k > 450, mv: null }; });
  cases.forEach(function (c) {
    const B = run(128, 900, function (k) { return { dt: dtOf(k), bd: k > 450, mv: c.mv((k % 60) / 59) }; });
    B.forEach(function (sb, k) { assert.deepEqual(sb, A[k], c.name + ': frame ' + k); });
  });
});

test('black hole: a change called off (exit 0 to 0.6 and back, arrive 0 to 0.4 and back) ends exactly where it never moved, frame for frame', function () {
  const cases: Array<{ name: string; mv: (x: number) => Move }> = [
    { name: 'its fall at a breakdown, called off', mv: function (x) { return { moment: 'break', exit: 0.6 * x, moveBeats: 8 }; } },
    { name: 'its way out at a breakdown, called off', mv: function (x) { return { moment: 'break', arrive: 0.4 * x, moveBeats: 12 }; } },
    { name: 'its way out at a return, called off', mv: function (x) { return { moment: 'return', arrive: 0.4 * x, moveBeats: 3 }; } },
    { name: 'its drop entrance, called off', mv: function (x) { return { moment: 'drop', arrive: 0.4 * x, moveBeats: 1 }; } },
  ];
  // the move goes out over frames 100..300 and back over 300..420; then it simply plays on
  const xOf = function (k: number): number { return k < 100 || k >= 420 ? -1 : k < 300 ? (k - 100) / 200 : (420 - k) / 120; };
  const bdOf = function (k: number): boolean { return k > 80 && k < 440; };
  const A = run(140, 600, function (k) { return { dt: 1 / 60, bd: bdOf(k), mv: null }; });
  cases.forEach(function (c) {
    const B = run(140, 600, function (k) { const x = xOf(k); return { dt: 1 / 60, bd: bdOf(k), mv: x < 0 ? null : c.mv(x) }; });
    let moved = false;
    for (let k = 0; k < 600; k++) {
      if (xOf(k) > 0 && B[k].join() !== A[k].join()) moved = true;
      if (k >= 420 || k < 100) assert.deepEqual(B[k], A[k], c.name + ': frame ' + k);
    }
    assert.ok(moved, c.name + ': the move showed');
  });
});

test('black hole: its fall is a pure function of the value: the same value out and back is the same picture', function () {
  // time held (dt 0), so only the move's value changes: out from 0 to 1 and back, in steps of 1/64
  [{ moment: 'break' as Moment, side: 'exit' }, { moment: 'drop' as Moment, side: 'arrive' }, { moment: 'return' as Moment, side: 'arrive' }].forEach(function (c) {
    const h = make();
    const a = audio({ time: 5, dt: 0, beatPhase: 0.3, barPhase: 0.4, beat: 0.5, kick: 0.4, bass: 0.7 });
    const f = function (x: number): Frame {
      const mv: Move = c.side === 'exit' ? { moment: c.moment, exit: x } : { moment: c.moment, arrive: 1 - x };
      return Object.assign(frame(5, a, { dt: 0 }), AT_REST, { own: true, moveBeats: 4 }, mv);
    };
    h.update(Object.assign(frame(5, a, { dt: 0 }), AT_REST));
    const rest = snap(h);
    const out: string[] = [];
    for (let i = 0; i <= 64; i++) { h.update(f(i / 64)); out.push(snap(h).join()); }
    for (let i = 64; i >= 0; i--) { h.update(f(i / 64)); assert.equal(snap(h).join(), out[i], c.moment + ' ' + c.side + ': at ' + i + '/64 on the way back'); }
    assert.equal(out[0], rest.join(), c.moment + ': its first value is the usual picture');
    assert.notEqual(out[64], out[0], c.moment + ': the move moves');
  });
});

test('black hole: a whole fall and a whole way out are finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const moves: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; bd: boolean }> = [
    { name: 'the fall at a breakdown', moment: 'break', side: 'exit', beats: 8, bd: true },
    { name: 'bursting open on a drop', moment: 'drop', side: 'arrive', beats: 1, bd: false },
    { name: 'the way out at a breakdown', moment: 'break', side: 'arrive', beats: 12, bd: true },
    { name: 'the way out at a return', moment: 'return', side: 'arrive', beats: 3, bd: false },
  ];
  const worst: string[] = [];
  [120, 128, 140, 174].forEach(function (bpm) {
    moves.forEach(function (mvd) {
      const h = make(), twin = make();
      const clk = new Clock(bpm), clk2 = new Clock(bpm);
      let start = -1;
      let prev: { d: number; lit: number; F: THREE.Vector3 } | null = null;
      let stepD = 0, stepLit = 0, stepView = 0;
      for (let k = 0; k < 900; k++) {
        // dt 0 twice, a stall of 3 s in the middle of the move, else 60 frames a second
        const dt = k === 120 || k === 121 ? 0 : k === 160 ? 3 : 1 / 60;
        const a = clk.step(dt, mvd.bd);
        if (k === 100) start = a.beatPos;
        let mv: Move | null = null;
        if (k >= 100) {
          // as the director runs it: linear in beats over the move's length, then held at its end
          const x = Math.min(1, (a.beatPos - start) / mvd.beats);
          mv = mvd.side === 'exit' ? { moment: mvd.moment, exit: x, moveBeats: mvd.beats } : { moment: mvd.moment, arrive: x, moveBeats: mvd.beats };
        }
        const fr = moveFrame(a, k, mv);
        h.update(fr);
        twin.update(moveFrame(clk2.step(dt, mvd.bd), k, null));
        const tag = bpm + ' ' + mvd.name + ' frame ' + k + ': ';
        assert.deepEqual(finite(h.u), [], tag + 'finite');
        const R = h.u.uCamR.value, U = h.u.uCamU.value, F = h.u.uCamF.value, P = h.u.uCamPos.value;
        assert.ok(Math.abs(R.length() - 1) < 1e-6 && Math.abs(U.length() - 1) < 1e-6 && Math.abs(F.length() - 1) < 1e-6, tag + 'camera basis is unit');
        assert.ok(Math.abs(R.dot(U)) < 1e-6 && Math.abs(R.dot(F)) < 1e-6 && Math.abs(U.dot(F)) < 1e-6, tag + 'camera basis is square');
        const d = P.length();
        assert.ok(d >= FALL.END - 1e-9 && d < 35, tag + 'the camera between the end of its fall and its usual distance: ' + d);
        assert.ok(F.dot(P) < -0.8 * d, tag + 'it looks at the hole');
        assert.ok(h.u.uTanH.value > 0.2 && h.u.uTanH.value < 1, tag + 'field of view stays sane');
        assert.ok(h.u.uCrown.value.w > 0 && h.u.uCrown.value.x > h.u.uCrown.value.w, tag + 'inscription sits outside the Einstein ring');
        const lit = h.u.uLit.value;
        assert.ok(lit >= 0 && lit <= 1 && h.u.uBright.value <= 1.2 && h.u.uJet.value >= 0, tag + 'light bounded');
        if (fallOf(fr) === 0) assert.deepEqual(snap(h), snap(twin), tag + 'out of its move it is exactly the usual show');
        // nothing comes on or goes in one frame (not the stall, nor dt 0, nor an entrance's first frame, where the
        // show comes on screen): how far the hole grows, the light changes and the view turns in one frame of 60 a second
        if (prev && dt > 0 && dt < 0.1 && !(k === 100 && mvd.side === 'arrive')) {
          stepD = Math.max(stepD, Math.abs(Math.log(d / prev.d)));
          stepLit = Math.max(stepLit, Math.abs(lit - prev.lit));
          stepView = Math.max(stepView, F.angleTo(prev.F));
        }
        prev = { d, lit, F: F.clone() };
      }
      const P = h.u.uCamPos.value;
      if (mvd.side === 'exit') {
        assert.ok(Math.abs(P.length() - FALL.END) < 1e-9, bpm + ' ' + mvd.name + ': fallen in at its end');
        assert.equal(h.u.uLit.value, 0, bpm + ' ' + mvd.name + ': all it draws out at its end');
      } else {
        assert.deepEqual(snap(h), snap(twin), bpm + ' ' + mvd.name + ': exactly the usual show at its end');
      }
      const hard = mvd.moment === 'drop';
      worst.push(bpm + ' ' + mvd.name + ' ' + stepD.toFixed(3) + '/' + stepLit.toFixed(3) + '/' + stepView.toFixed(3));
      // a drop bursts open within its beat (still over several frames); every other move glides
      assert.ok(stepD <= (hard ? 0.3 : 0.1), bpm + ' ' + mvd.name + ': the hole grows by ' + stepD.toFixed(3) + ' (log) in one frame');
      assert.ok(stepLit <= (hard ? 0.3 : 0.1), bpm + ' ' + mvd.name + ': the light changes by ' + stepLit.toFixed(3) + ' in one frame');
      assert.ok(stepView <= (hard ? 0.25 : 0.1), bpm + ' ' + mvd.name + ': the view turns ' + stepView.toFixed(3) + ' rad in one frame');
    });
  });
  console.log('black hole: worst one-frame steps (log distance / light / view, rad): ' + worst.join('; '));
});

// Gate r1 (PR 69) MAJOR: Buffer A keeps half of its last picture in every frame, and a show that is not seen is not
// updated, so when the same instance is brought back with no enter() (a return), the first frames of its own
// entrance (held fallen in: black) showed the disk it left with. The class: everything it draws, and the history
// it blends with, must follow its move: all there at rest, gone when it has fallen in, decided from the FRAME
// (never from a count of updates or a gap in time), whatever came before. uLit is that one control: it multiplies
// everything traced (the disk, the jets, APHEX, the stars) and is Buffer A's weight on its history.
test('black hole: everything it draws and the history it blends with follow its move, decided from the frame whatever came before', function () {
  const bright = audio({ beatPhase: 0.2, barPhase: 0.3, beat: 0.6, kick: 0.5, bass: 0.8, intensity: 0.15, breakdown: true });
  const at = function (t: number, mv: Partial<Frame> | null): Frame {
    return Object.assign(frame(t, Object.assign({}, bright, { time: t })), AT_REST, mv || {}) as Frame;
  };
  const rest = function (h: Hole, t0: number, n: number): number { for (let k = 0; k < n; k++) h.update(at(t0 + k / 60, null)); return t0 + n / 60; };
  const own = { own: true, moveBeats: 3 };
  type Row = { name: string; before: (h: Hole) => number; mv: Partial<Frame> | null; lit: number | 'between' };
  const rows: Row[] = [
    { name: 'at rest', before: function (h) { return rest(h, 0, 60); }, mv: null, lit: 1 },
    { name: 'a set hand-over leaving (not own), exit 0.7', before: function (h) { return rest(h, 0, 60); }, mv: { moment: 'phrase', exit: 0.7, moveBeats: 4 }, lit: 1 },
    { name: 'a set hand-over arriving (not own), arrive 0', before: function () { return 0; }, mv: { moment: 'phrase', arrive: 0, moveBeats: 4 }, lit: 1 },
    { name: 'own, at exit 0', before: function (h) { return rest(h, 0, 60); }, mv: Object.assign({ moment: 'break', exit: 0 }, own), lit: 1 },
    { name: 'own, at arrive 1', before: function (h) { return rest(h, 0, 60); }, mv: Object.assign({ moment: 'return', arrive: 1 }, own), lit: 1 },
    { name: 'own fall, half way', before: function (h) { return rest(h, 0, 60); }, mv: Object.assign({ moment: 'break', exit: 0.5 }, own), lit: 1 },
    { name: 'own fall, the light going out (exit 0.85)', before: function (h) { return rest(h, 0, 60); }, mv: Object.assign({ moment: 'break', exit: 0.85 }, own), lit: 'between' },
    { name: 'own fall, fallen in (exit 1, held through the hand-over)', before: function (h) { return rest(h, 0, 60); }, mv: Object.assign({ moment: 'break', exit: 1 }, own), lit: 0 },
    { name: 'a key mid-fall: its fall carried on at 0.95, moment kept', before: function (h) { return rest(h, 0, 60); }, mv: Object.assign({ moment: 'break', exit: 0.95 }, own), lit: 'between' },
    { name: 'a new slot (enter, t 0): its entrance at a breakdown held at arrive 0', before: function () { return 0; }, mv: Object.assign({ moment: 'break', arrive: 0 }, own), lit: 0 },
    { name: 'a drop: its entrance at arrive 0', before: function () { return 0; }, mv: Object.assign({ moment: 'drop', arrive: 0 }, own, { moveBeats: 1 }), lit: 0 },
    { name: 'the same instance back after 4 s unseen, no enter(): its return entrance held at arrive 0', before: function (h) { return rest(h, 0, 180) + 4; }, mv: Object.assign({ moment: 'return', arrive: 0 }, own), lit: 0 },
    { name: 'cut away bright by a drop (no exit of its own), back 1 s later with no enter(): its return at arrive 0', before: function (h) { return rest(h, 10, 60) + 1; }, mv: Object.assign({ moment: 'return', arrive: 0 }, own), lit: 0 },
    { name: 'its entrance called off at 0.4 before it went unseen, back with no enter() at arrive 0', before: function (h) {
      let t = rest(h, 0, 30);
      for (let k = 0; k <= 40; k++) { h.update(at(t, Object.assign({ moment: 'break', arrive: Math.min(k, 40 - k) / 50 }, own))); t += 1 / 60; }
      return t + 3;
    }, mv: Object.assign({ moment: 'return', arrive: 0 }, own), lit: 0 },
    { name: 'back with no enter(), out of the hole half way', before: function (h) { return rest(h, 0, 120) + 2; }, mv: Object.assign({ moment: 'return', arrive: 0.5 }, own), lit: 1 },
  ];
  rows.forEach(function (row) {
    const h = make();
    const t = row.before(h);
    const f = at(t, row.mv);
    h.update(f);
    const lit = h.u.uLit.value;
    if (row.lit === 'between') assert.ok(lit > 0 && lit < 1, row.name + ': between, ' + lit);
    else assert.equal(lit, row.lit, row.name);
    // from the frame alone: a show fed nothing but this frame decides the same
    const fresh = make();
    fresh.update(Object.assign({}, f));
    assert.equal(fresh.u.uLit.value, lit, row.name + ': the same from the frame alone');
  });
});

// ---- Its story (src/visualizer/story.ts): the chapters, from any to any ----

/** A chapter's frame of the story `beatsIn` beats into `len`, from the decks or from the microphone (nothing known ahead). */
function tell(chapter: Chapter, beatsIn: number, len: number, o: Partial<Story> = {}): Story {
  const decks = o.source !== 'microphone';
  return Object.assign({
    chapter, p: len > 0 ? Math.min(1, beatsIn / len) : 1, beatsIn, beatsLeft: decks ? Math.max(0, len - beatsIn) : null,
    toDrop: decks && (chapter === 'breakdown' || chapter === 'build') ? Math.max(0, len - beatsIn) : null,
    drops: chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0, vocal: 0, source: 'decks', entered: false, from: null,
  }, o) as Story;
}

/** Plays a list of chapters ([name, beats in it, beats it is said to have, beats into it to begin at]) through a Hole. */
interface Part { ch: Chapter; beats: number; len?: number; from?: number }
function play(parts: Part[], bpm: number, source: 'decks' | 'microphone', each: (h: Hole, f: Frame, s: Story, k: number) => void): Hole {
  const h = make0();
  const clk = new Clock(bpm);
  let k = 0, last: Chapter | null = null, t = 0;
  parts.forEach(function (part) {
    const per = bpm / 60 / 60, len = part.len === undefined ? part.beats : part.len;
    for (let b = 0; b <= part.beats; b += per) {
      const a = clk.step(1 / 60, part.ch === 'breakdown' || part.ch === 'build');
      const s = tell(part.ch, (part.from || 0) + b, len, { source, entered: last !== part.ch, from: last });
      const f = Object.assign(frame(t, a, { beats: k * per, travel: k * per, variant: Math.floor(k * per / 16) }), AT_REST, { story: s }) as Frame;
      h.update(f);
      each(h, f, s, k);
      last = part.ch; k++; t += 1 / 60;
    }
  });
  return h;
}
function make0(): Hole {
  const r = Math.random;
  Math.random = function () { return 0.37; };
  try { return new Hole(); } finally { Math.random = r; }
}
/** What must hold of the picture in every frame of every chapter. */
function sound(h: Hole, tag: string): void {
  const u = h.u;
  const bad = finite(u);
  if (bad.length) assert.fail(tag + 'not finite: ' + bad.join(', '));
  const R = u.uCamR.value, U = u.uCamU.value, F = u.uCamF.value, d = u.uCamPos.value.length();
  assert.ok(Math.abs(R.length() - 1) < 1e-6 && Math.abs(U.length() - 1) < 1e-6 && Math.abs(F.length() - 1) < 1e-6 &&
    Math.abs(R.dot(U)) < 1e-6 && Math.abs(R.dot(F)) < 1e-6 && Math.abs(U.dot(F)) < 1e-6, tag + 'camera basis is square');
  assert.ok(d > 3 && d < 160, tag + 'the camera outside the hole and in reach of it: ' + d);
  assert.ok(u.uTanH.value > 0.2 && u.uTanH.value < 1.2, tag + 'field of view stays sane: ' + u.uTanH.value);
  assert.ok(u.uMass.value >= 0 && u.uMass.value <= 1 && u.uLit.value === 1 && u.uKeep.value >= 0 && u.uKeep.value < 0.95, tag + 'mass, light, history bounded');
  assert.ok(u.uOuter.value >= 20 && u.uReach.value > 0 && u.uReach.value < 28, tag + 'the disk: ' + u.uReach.value);
  assert.ok(u.uBright.value > 0.05 && u.uBright.value < 1.6 && u.uDustLit.value >= 0 && u.uJet.value >= 0, tag + 'light bounded');
}

test('black hole: every chapter from every other, at any point of it, is sound on its first frame and after', function () {
  for (const source of ['decks', 'microphone'] as const) for (const a of CHAPTERS) for (const b of CHAPTERS) for (const at of [0, 0.5, 0.98]) {
    const len = b === 'drop' ? 16 : 32;
    play([{ ch: a, beats: 3, len: 32 }, { ch: b, beats: 3, len, from: at * len }], 138, source, function (h, _f, s) {
      sound(h, source + ' ' + a + ' to ' + b + ' at ' + at + ' (' + s.chapter + ' ' + s.beatsIn.toFixed(2) + '): ');
    });
  }
});

test('black hole: chapters far longer or shorter than any it expects are sound, and none ends black', function () {
  const rows: Array<{ name: string; parts: Part[] }> = [
    { name: 'a breakdown of four minutes', parts: [{ ch: 'groove', beats: 4 }, { ch: 'breakdown', beats: 550 }] },
    { name: 'a build of two beats', parts: [{ ch: 'breakdown', beats: 8 }, { ch: 'build', beats: 2 }, { ch: 'drop', beats: 4, len: 16 }] },
    { name: 'a chapter of no length', parts: [{ ch: 'build', beats: 1, len: 0 }, { ch: 'intro', beats: 1, len: 0 }, { ch: 'outro', beats: 1, len: 0 }] },
    { name: 'an intro of one beat, then the groove', parts: [{ ch: 'intro', beats: 1 }, { ch: 'groove', beats: 8 }] },
    { name: 'an outro held for five minutes', parts: [{ ch: 'peak', beats: 8 }, { ch: 'outro', beats: 700, len: 64 }] },
  ];
  for (const row of rows) {
    const h = play(row.parts, 138, 'decks', function (x, _f, s) { sound(x, row.name + ' (' + s.chapter + ' ' + s.beatsIn.toFixed(1) + '): '); });
    if (row.name.indexOf('build') < 0) assert.ok(h.u.uDim.value === 1, row.name + ': its light is on at the end');
  }
  // the outro held: the camera comes near, and stays out of the hole
  const h = play([{ ch: 'outro', beats: 600, len: 64 }], 138, 'decks', function () { /* */ });
  const d = h.u.uCamPos.value.length();
  assert.ok(d > 6 && d < 9, 'the outro holds the camera near the hole, not in it: ' + d);
  assert.ok(h.u.uReach.value > 4 && h.u.uDustLit.value > 0.5 && h.u.uBright.value > 0.25, 'and there is still a ring of fire, and dust falling in');
});

test('black hole: the beat its star explodes on: half way through what is left of the intro, on a bar, eight bars in at most', function () {
  const rows: Array<[number, number, number]> = [
    // from, to, the beat
    [0, 16, 8], [0, 32, 16], [0, 64, 32], [0, 128, 32], [32, 64, 48], [40, 64, 52], [3, 16, 8], [60, 64, 62], [14, 16, 15], [0, 2, 1],
  ];
  rows.forEach(function (r) { assert.equal(novaBeat(r[0], r[1]), r[2], r[0] + ' to ' + r[1]); });
});

test('black hole: its star explodes once, at the beginning of its story, whatever the music does', function () {
  const rows: Array<{ name: string; parts: Part[]; source?: 'microphone'; at: number | null }> = [
    { name: 'an intro of 32 beats', parts: [{ ch: 'intro', beats: 32 }, { ch: 'groove', beats: 16 }], at: 16 },
    { name: 'from the microphone', parts: [{ ch: 'intro', beats: 16 }, { ch: 'groove', beats: 16 }], source: 'microphone', at: 8 },
    { name: 'it comes in half way through the intro', parts: [{ ch: 'intro', beats: 32, len: 64, from: 32 }, { ch: 'groove', beats: 8 }], at: 16 },
    { name: 'the music jumps on before it: at once', parts: [{ ch: 'intro', beats: 4, len: 32 }, { ch: 'breakdown', beats: 8, len: 32 }], at: 4 },
    { name: 'the DJ goes back to the start: not again', parts: [{ ch: 'intro', beats: 32 }, { ch: 'groove', beats: 8 }, { ch: 'intro', beats: 32 }, { ch: 'groove', beats: 4 }], at: 16 },
    { name: 'it comes in after the intro: the hole is there', parts: [{ ch: 'groove', beats: 16 }, { ch: 'intro', beats: 32 }], at: null },
  ];
  for (const row of rows) {
    const blasts: number[] = [];
    let star = 0, before = -1;
    play(row.parts, 120, row.source || 'decks', function (h, _f, _s, k) {
      const R = h.u.uStar.value.x;
      if (R > 0) star++;
      if (before > 0 && R === 0) blasts.push(k * 2 / 60);
      before = R;
      assert.ok(R > 0 || h.u.uMass.value === 1, row.name + ': no star, no hole');
    });
    if (row.at === null) { assert.equal(star, 0, row.name); continue; }
    assert.equal(blasts.length, 1, row.name + ': once');
    assert.ok(Math.abs(blasts[0] - row.at) < 0.1, row.name + ': at beat ' + blasts[0]);
  }
});

test('black hole: the picture moves without a jolt through a whole track, save on the drop\'s first beats', function () {
  const parts: Part[] = [{ ch: 'intro', beats: 32 }, { ch: 'groove', beats: 64 }, { ch: 'breakdown', beats: 64 }, { ch: 'build', beats: 32 },
    { ch: 'drop', beats: 16 }, { ch: 'peak', beats: 96 }, { ch: 'outro', beats: 64 }];
  let pos: THREE.Vector3 | null = null, F = new THREE.Vector3(), worst = { turn: 0, near: 0, at: '' };
  play(parts, 138, 'decks', function (h, _f, s) {
    const p = h.u.uCamPos.value, f = h.u.uCamF.value;
    if (pos && !(s.chapter === 'drop' && s.beatsIn < 2) && !(s.chapter === 'build' && s.beatsLeft! < 3)) {
      const turn = f.angleTo(F), near = Math.abs(Math.log(p.length() / pos.length()));
      if (turn > worst.turn) { worst.turn = turn; worst.at = s.chapter + ' ' + s.beatsIn.toFixed(1); }
      worst.near = Math.max(worst.near, near);
    }
    pos = p.clone(); F = f.clone();
  });
  console.log('black hole: the largest turn of the view in a frame ' + worst.turn.toFixed(4) + ' rad (' + worst.at + '), the largest step nearer ' + worst.near.toFixed(4) + ' (log)');
  assert.ok(worst.turn < 0.06, 'the view turns ' + worst.turn.toFixed(4) + ' rad in one frame at ' + worst.at);
  assert.ok(worst.near < 0.06, 'the camera comes ' + worst.near.toFixed(4) + ' (log) nearer in one frame');
});

test('black hole: APHEX is small through the story and stands across the picture at the drop', function () {
  const big: { [ch: string]: number } = {}, small: { [ch: string]: number } = {};
  play([{ ch: 'intro', beats: 32 }, { ch: 'groove', beats: 32 }, { ch: 'breakdown', beats: 32 }, { ch: 'build', beats: 32 }, { ch: 'drop', beats: 15.9, len: 16 },
    { ch: 'peak', beats: 32 }, { ch: 'outro', beats: 32 }], 138, 'decks', function (h, _f, s) {
    const u = h.u;
    if (u.uBig.value.w > 0.5) big[s.chapter] = Math.max(big[s.chapter] || 0, u.uBig.value.z);
    if (u.uSignGlow.value > 0.3) small[s.chapter] = Math.max(small[s.chapter] || 0, u.uCrown.value.z);
  });
  assert.deepEqual(Object.keys(big), ['drop'], 'the wordmark stands only at the drop');
  assert.ok(big.drop > 0.65, 'and takes most of the picture\'s width: ' + big.drop);
  for (const ch of ['intro', 'groove', 'breakdown', 'build'] as Chapter[]) assert.ok(small[ch] > 0.3 && small[ch] < 0.8, ch + ': the inscription is there, and small: ' + small[ch]);
});

test('black hole: it comes in at the beginning of its story as light on a star, never out of a hole that is not there', function () {
  // its entrance (12 beats, or 4) runs on past the star's end: no jump of the camera there, and the light is on in three beats
  for (const beats of [4, 12]) for (const len of [16, 32]) {
    const h = make0(), clk = new Clock(138), per = 138 / 3600;
    let last: { d: number; F: THREE.Vector3 } | null = null, lit = 0;
    for (let k = 0; k * per < 20; k++) {
      const b = k * per, a = clk.step(1 / 60, false), x = Math.min(1, b / beats);
      const s = b < len ? tell('intro', b, len, { entered: k === 0 }) : tell('groove', b - len, 64);
      h.update(Object.assign(frame(k / 60, a, { story: s }), AT_REST, x < 1 ? { moment: 'break', own: true, arrive: x, moveBeats: beats } : {}) as Frame);
      const d = h.u.uCamPos.value.length(), F = h.u.uCamF.value.clone(), tag = beats + '-beat entrance, ' + len + '-beat intro, beat ' + b.toFixed(2) + ': ';
      assert.ok(d > 20, tag + 'the camera stands off: ' + d);
      assert.ok(h.u.uLit.value >= lit, tag + 'the light only comes');
      if (b >= 3.1) assert.equal(h.u.uLit.value, 1, tag + 'and is on after three beats');
      if (last) assert.ok(Math.abs(Math.log(d / last.d)) < 0.05 && F.angleTo(last.F) < 0.03, tag + 'no jump');
      lit = h.u.uLit.value; last = { d, F };
    }
  }
});

// ---- The classes a fresh critic found (2026-12-24) ----

/** Frame by frame through any run of the story: `at(k)` gives the story of frame k; a Hole that was shown before goes on in `h`. */
function steps(n: number, bpm: number, at: (k: number) => Story, each: (h: Hole, k: number) => void, h = make0(), hz = 60): Hole {
  const clk = new Clock(bpm);
  for (let k = 0; k < n; k++) {
    const a = clk.step(1 / hz, false);
    h.update(Object.assign(frame(k / hz, a, { dt: 1 / hz, story: at(k) }), AT_REST) as Frame);
    each(h, k);
  }
  return h;
}

test('black hole: a loop never strobes the picture: at most one flash in two seconds, and the dark before a drop lifts slowly', function () {
  for (const bpm of [120, 130, 174]) for (const loop of [0.25, 0.5, 1, 2, 4]) {
    const per = bpm / 3600, name = bpm + ' BPM, a loop of ' + loop + ' beats ';
    let flashes = 0, before = 0, last = -1e9, dim = 1;
    steps(1200, bpm, function (k) { return tell('drop', (k * per) % loop, 16, { entered: k === 0 }); }, function (h, k) {
      const b = h.u.uBang.value;
      if (b > before + 0.5) { flashes++; assert.ok(k - last >= 118, name + 'on the drop: a flash ' + (k - last) + ' frames after the last'); last = k; }
      before = b;
    });
    assert.ok(flashes >= 1, name + 'on the drop: it bursts');
    steps(1200, bpm, function (k) { return tell('build', 32 - loop + (k * per) % loop, 32); }, function (h) {
      const d = h.u.uDim.value;
      assert.ok(d - dim < 0.03, name + 'at the end of the build: the light jumps from ' + dim + ' to ' + d);
      dim = d;
    });
  }
});

test('black hole: nothing big goes in one frame when the music calls its chapter off', function () {
  const read = function (h: Hole): { [k: string]: number } {
    const u = h.u;
    return { rope: u.uStream.value.w, guest: u.uGuest.value.w, twin: u.uTwin.value.w, chirp: u.uChirp.value.x, wordmark: u.uBig.value.w,
      dust: u.uDustLit.value, jets: u.uJet.value, rocks: u.uRocks.value.y, sparks: u.uBurst.value.y, blast: u.uRocks.value.z };
  };
  const per = 138 / 3600;
  for (const from of ['build', 'drop'] as Chapter[]) for (const drops of [0, 1]) for (const p of [0.1, 0.4, 0.7, 0.95]) for (const to of CHAPTERS) {
    if (to === from || to === 'drop') continue; // into the drop everything goes under its flash
    const len = from === 'drop' ? 16 : 32;
    let last: { [k: string]: number } | null = null;
    steps(240, 138, function (k) {
      return k < 120 ? tell(from, p * len + (k - 120) * per, len, { drops }) : tell(to, (k - 120) * per, 32, { drops });
    }, function (h, k) {
      const now = read(h);
      if (last && k >= 120) for (const n of Object.keys(now)) {
        assert.ok(last[n] - now[n] <= 0.25 * last[n] + 0.12, from + ' at ' + p + ' (drops ' + drops + ') to ' + to + ', frame ' + (k - 120) + ': ' + n +
          ' goes from ' + last[n].toFixed(3) + ' to ' + now[n].toFixed(3));
      }
      last = now;
    });
  }
});

test('black hole: coming into the middle of a drop throws nothing: no jump of the camera, no wordmark all at once, no flash', function () {
  let d0 = 0, w0 = 0;
  steps(200, 138, function (k) { return k < 60 ? tell('peak', 40 + k * 0.038, 64) : tell('drop', 8 + (k - 60) * 0.038, 16); }, function (h, k) {
    const d = h.u.uCamPos.value.length(), w = h.u.uBig.value.w;
    if (k > 0) assert.ok(Math.abs(Math.log(d / d0)) < 0.05 && w - w0 < 0.1, 'frame ' + k + ': the camera from ' + d0 + ' to ' + d + ', the wordmark from ' + w0 + ' to ' + w);
    assert.ok(h.u.uBang.value < 0.01, 'frame ' + k + ': a flash');
    d0 = d; w0 = w;
  });
});

test('black hole: a new visit that begins with the star shows nothing of the last one', function () {
  const h = make0();
  steps(600, 138, function (k) { return tell('outro', k * 0.038, 64); }, function () { /* */ }, h);
  steps(700, 138, function (k) { return tell('intro', k * 0.038, 32); }, function (x, k) {
    assert.ok(x.u.uRocks.value.y < 0.01, 'frame ' + k + ': rocks ' + x.u.uRocks.value.y);
    if (x.u.uStar.value.x > 0) assert.equal(x.u.uDustLit.value, 0, 'frame ' + k + ': no dust while there is only the star');
  }, h);
});

test('black hole: the second hole keeps well off the camera on its way in, wherever the camera stands', function () {
  let worst = Infinity;
  const per = 138 / 3600;
  for (const len of [16, 32, 64]) for (let a = 0; a < 12; a++) {
    const before = a * 8;
    steps(Math.floor((before + len) / per), 138, function (k) {
      const b = k * per;
      return b < before ? tell('breakdown', b, 200, { drops: 1 }) : tell('build', b - before, len, { drops: 1 });
    }, function (h) {
      const t = h.u.uTwin.value, c = h.u.uCamPos.value;
      if (t.w > 0.02) worst = Math.min(worst, Math.hypot(t.x - c.x, t.y - c.y, t.z - c.z) / t.w);
    });
  }
  assert.ok(worst > 4.5, 'its shadow never fills the picture: at its nearest ' + worst.toFixed(2) + ' of its own radii off');
});

test('black hole: its trails are as long at any frame rate', function () {
  const left = [60, 120, 30].map(function (hz) {
    const h = steps(hz * 6, 138, function (k) { return tell('breakdown', k * 138 / 60 / hz, 64); }, function () { /* */ }, make0(), hz);
    return Math.pow(h.u.uKeep.value, hz / 10);
  });
  assert.ok(Math.abs(left[1] - left[0]) < 0.01 && Math.abs(left[2] - left[0]) < 0.01, 'what is left of a picture after a tenth of a second at 60, 120 and 30 a second: ' + left.join(', '));
});

// ---- The one fix round of pull request 111 (2026-12-24) ----

/** The shader's own functions (MOTION: plain sums on floats) as JavaScript. */
interface Motion {
  dustAt(sx: number, sy: number, sz: number, sw: number, time: number, reach: number, fallen: number, share: number): number[];
  sparkAt(sx: number, sy: number, sz: number, age: number, thin: number): number[];
  ropeAt(sx: number, sw: number, head: number, len: number, flow: number, az0: number): number[];
}
function motion(): Motion {
  const js = MOTION.replace(/\/\/.*$/gm, '')
    .replace(/vec4 (\w+)\(([^)]*)\) \{/g, function (_m, name, args) { return 'function ' + name + '(' + args.replace(/float /g, '') + ') {'; })
    .replace(/\bfloat (\w+) =/g, 'let $1 =');
  return new Function(`const TAU = 6.2831853, { exp, cos, sin, pow, sqrt, floor, max, min } = Math, vec4 = (...a) => a, fract = (x) => x - floor(x),
    clamp = (x, a, b) => min(max(x, a), b), mix = (a, b, t) => a + (b - a) * t, keplerian = (r) => 0.70710678 / (r * sqrt(r)),
    smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    ${js}; return { dustAt, sparkAt, ropeAt };`)() as Motion;
}
const SEEDS: number[][] = [];
for (let i = 0; i < 48; i++) SEEDS.push([(i * 0.6180339 + 0.013) % 1, (i * 0.7548776 + 0.21) % 1, (i * 0.5698402 + 0.37) % 1, (i * 0.8191725 + 0.004) % 1]);

test('black hole: a streak says how its point moved: from where the point was the frame before, and what falls goes inward', function () {
  const M = motion();
  // where each point of a system is, by the state the scene gives its shader: this frame's, and the last one's as the shader is told it
  interface System { name: string; at: (h: Hole, s: number[], was: boolean) => number[]; lit: (h: Hole) => number; way: (h: Hole, s: number[], now: number[], before: number[]) => number }
  const radius = function (p: number[]): number { return Math.hypot(p[0], p[1], p[2]); };
  const systems: System[] = [
    { name: 'the dust', lit: function (h) { return h.u.uDustLit.value; }, at: function (h, s, was) {
      const d = h.u.uDust.value, w = h.u.uDustWas.value;
      return was ? M.dustAt(s[0], s[1], s[2], s[3], w.x, w.y, w.z, d.w) : M.dustAt(s[0], s[1], s[2], s[3], d.x, d.y, d.z, d.w);
    }, way: function (h, s, now, before) { // the falling part inward, the rest the way the gas turns (its angle runs down)
      if (s[3] < h.u.uDust.value.w) return Math.hypot(before[0], before[2]) - Math.hypot(now[0], now[2]);
      return before[2] * now[0] - before[0] * now[2];
    } },
    { name: 'the sparks', lit: function (h) { return h.u.uBurst.value.y; }, at: function (h, s, was) {
      const b = h.u.uBurst.value;
      return M.sparkAt(s[0], s[1], s[2], was ? h.u.uBurstWas.value : b.x, b.z);
    }, way: function (_h, _s, now, before) { return radius(now) - radius(before); } },
    { name: 'the rope', lit: function (h) { return h.u.uStream.value.w; }, at: function (h, s, was) {
      const r = h.u.uStream.value, w = h.u.uStreamWas.value;
      return was ? M.ropeAt(s[0], s[3], w.x, w.y, w.z, h.u.uStreamAt.value) : M.ropeAt(s[0], s[3], r.x, r.y, r.z, h.u.uStreamAt.value);
    }, way: function (h, _s, now, before) { // along its way, 0 far out to 1 in the hole
      const r = h.u.uStream.value, w = h.u.uStreamWas.value;
      return (r.x - r.y * now[3]) - (w.x - w.y * before[3]);
    } },
  ];
  const per = 138 / 3600;
  const track = function (build: number, p: (x: number) => number): Array<(k: number) => Story> {
    // a whole track, its build of `build` beats (p: how the build's progress is told), then the drop and what follows
    return [function (k) {
      let b = k * per;
      if (b < 16) return tell('intro', b, 16);
      b -= 16; if (b < 24) return tell('groove', b, 24);
      b -= 24; if (b < 16) return tell('breakdown', b, 16);
      b -= 16; if (b < build) return tell('build', b, build, { p: p(b / build) });
      b -= build; if (b < 16) return tell('drop', b, 16);
      b -= 16; if (b < 16) return tell('peak', b, 16);
      return tell('outro', b - 16, 32);
    }];
  };
  const plays: Array<{ name: string; beats: number; at: (k: number) => Story }> = [
    { name: 'a build of 32 beats', beats: 150, at: track(32, function (x) { return x; })[0] },
    { name: 'a build of 8 beats', beats: 120, at: track(8, function (x) { return x; })[0] },
    { name: 'a build of 64 beats', beats: 130, at: track(64, function (x) { return x; })[0] },
    { name: 'a build told in steps (the microphone)', beats: 100, at: track(32, function (x) { return Math.floor(x * 6) / 6; })[0] },
    { name: 'a loop on two beats of the build', beats: 40, at: function (k) { const b = k * per; return tell('build', b < 20 ? b : 18 + (b % 2), 32); } },
  ];
  const seen: { [name: string]: number } = {};
  for (const pl of plays) {
    const before: { [name: string]: { at: number[][]; lit: number; share: number } } = {};
    let chapter = '';
    steps(Math.floor(pl.beats / per), 138, pl.at, function (h, k) {
      const now = pl.at(k), turned = now.chapter !== chapter;
      chapter = now.chapter;
      for (const sy of systems) {
        const at = SEEDS.map(function (s) { return sy.at(h, s, false); }), b = before[sy.name], tag = pl.name + ', ' + now.chapter + ' ' + now.beatsIn.toFixed(2) + ', ' + sy.name + ': ';
        if (b && b.lit > 0.001 && sy.lit(h) > 0.001 && !turned) SEEDS.forEach(function (s, i) {
          if (Math.abs(at[i][3] - b.at[i][3]) > 0.5) return; // it began its way again: no streak (FROM)
          if (sy.name === 'the dust' && s[3] < h.u.uDust.value.w !== s[3] < b.share) return; // a grain that falls from now on, or no more: it begins anew
          const was = sy.at(h, s, true), off = Math.hypot(was[0] - b.at[i][0], was[1] - b.at[i][1], was[2] - b.at[i][2]);
          assert.ok(off < 1e-6, tag + 'its streak begins ' + off + ' from where the point was');
          assert.ok(sy.way(h, s, at[i], b.at[i]) >= -1e-7, tag + 'it goes the wrong way, by ' + sy.way(h, s, at[i], b.at[i]));
          seen[sy.name] = (seen[sy.name] || 0) + 1;
        });
        before[sy.name] = { at, lit: sy.lit(h), share: h.u.uDust.value.w };
      }
    });
  }
  for (const sy of systems) assert.ok(seen[sy.name] > 10000, sy.name + ' was looked at: ' + seen[sy.name]);
});

test('black hole: a move that began under the star is light alone to its end, and only that move', function () {
  const per = 138 / 3600;
  // an exit that begins in the intro, across the explosion, by the music or by a jump; one that is called off after it
  const exits: Array<{ name: string; intro: number; leave: number; beats: number; back?: number; jump?: number }> = [
    { name: 'across the explosion', intro: 16, leave: 4, beats: 8 },
    { name: 'it explodes near its end', intro: 16, leave: 1, beats: 8 },
    { name: 'a short one', intro: 32, leave: 14.5, beats: 3 },
    { name: 'the music jumps on in the middle of it', intro: 32, leave: 4, beats: 8, jump: 8 },
    { name: 'called off after the explosion', intro: 16, leave: 5, beats: 8, back: 10 },
  ];
  for (const e of exits) {
    const h = make0(), clk = new Clock(138);
    let last: { d: number; F: THREE.Vector3; lit: number } | null = null;
    for (let k = 0; k * per < e.leave + e.beats + 6; k++) {
      const b = k * per, a = clk.step(1 / 60, false);
      let x = Math.max(0, Math.min(1, (b - e.leave) / e.beats));
      if (e.back !== undefined && b > e.back) x = Math.max(0, (e.back - e.leave) / e.beats - (b - e.back) / 4);
      const story = b < e.intro && !(e.jump !== undefined && b >= e.jump) ? tell('intro', b, e.intro) : tell('groove', b - Math.min(e.intro, e.jump || e.intro), 64);
      h.update(Object.assign(frame(k / 60, a, { story }), AT_REST, x > 0 ? { moment: 'break', own: true, exit: x, moveBeats: e.beats } : {}) as Frame);
      const d = h.u.uCamPos.value.length(), F = h.u.uCamF.value.clone(), lit = h.u.uLit.value;
      if (last && x > 0 && b < (e.back || Infinity)) assert.ok(lit <= last.lit + 1e-9, e.name + ', exit ' + x.toFixed(3) + ': its light comes back on, from ' + last.lit.toFixed(3) + ' to ' + lit.toFixed(3));
      if (last && lit > 0 && last.lit > 0) assert.ok(Math.abs(Math.log(d / last.d)) < 0.08 && F.angleTo(last.F) < 0.05, e.name + ', beat ' + b.toFixed(2) + ', exit ' + x.toFixed(3) + ': the camera from ' + last.d.toFixed(1) + ' to ' + d.toFixed(1));
      last = { d, F, lit };
    }
  }
  // the same instance back later: it comes in as a fresh one does, out of the hole
  const pasts: Array<{ name: string; until: number; leave: boolean; off?: boolean; unseen?: number }> = [
    { name: 'it began with the star, and played on', until: 60, leave: false },
    { name: 'it began with the star, and left after it', until: 60, leave: true },
    { name: 'it left under the star', until: 6, leave: true },
    { name: 'its entrance under the star was called off, lit', until: 6, leave: false, off: true },
    { name: 'its entrance under the star was called off, lit, three frames ago', until: 6, leave: false, off: true, unseen: 3 },
  ];
  for (const p of pasts) for (const at of [0.05, 0.1, 0.25, 0.5, 0.9]) {
    const old = make0(), fresh = make0(), clk = new Clock(138);
    let k = 0;
    const give = function (h: Hole, a: AudioFrame, s: Story, mv: Partial<Frame>): void { h.update(Object.assign(frame(k / 60, a, { frame: k, story: s }), AT_REST, mv) as Frame); };
    for (; k * per < p.until; k++) {
      const b = k * per, x = p.leave ? Math.max(0, 1 - (p.until - b) / 4) : 0;
      give(old, clk.step(1 / 60, false), b < 16 ? tell('intro', b, 16) : tell('groove', b - 16, 64), x > 0 ? { moment: 'break', own: true, exit: x, moveBeats: 4 }
        : p.off ? { moment: 'break', own: true, arrive: Math.max(0, Math.min(b, p.until - 0.5 - b) / 12), moveBeats: 12 } : {});
    }
    k += p.unseen || 600; // unseen: for ten seconds, if nothing else is said
    for (const arrive of [0, at]) {
      const a = clk.step(1 / 60, false), mv = { moment: 'break' as Moment, own: true, arrive, moveBeats: 12 };
      give(old, a, tell('groove', 40, 64), mv); give(fresh, a, tell('groove', 40, 64), mv);
      k++;
    }
    const tag = p.name + ', back at arrive ' + at + ': ', d = old.u.uCamPos.value.length(), dn = fresh.u.uCamPos.value.length();
    assert.equal(old.u.uLit.value, fresh.u.uLit.value, tag + 'the light of a fresh one');
    if (at <= 0.5) assert.ok(Math.abs(Math.log(d / dn)) < 0.35, tag + 'as deep in the hole as a fresh one: ' + d.toFixed(1) + ' and ' + dn.toFixed(1));
  }
});

test('black hole: a glide whose target turns brakes: the camera never comes much nearer the hole than a chapter asks', function () {
  let low = Infinity, at = '';
  for (const bpm of [120, 174]) for (const a of CHAPTERS) for (const len of [1, 2, 4]) for (const b of CHAPTERS) {
    const per = bpm / 3600;
    steps(Math.floor(len / per) + 240, bpm, function (k) { const x = k * per; return x < len ? tell(a, x, len) : tell(b, x - len, 32); }, function (h) {
      const d = h.u.uCamPos.value.length();
      if (d < low) { low = d; at = len + ' beats of ' + a + ', then ' + b + ' at ' + bpm; }
    });
  }
  assert.ok(low > 4.2, 'the nearest: ' + low.toFixed(2) + ' (' + at + ')');
});

// ---- After pull request 111 (bead al-czo) ----

test('black hole: the star its story begins with is seen when it comes in after another show, also in the microphone\'s short intro', function () {
  // the page's own change between two tracks, from a show with no moves of its own and from one with a long exit; the
  // scene is first drawn as the hand-over begins, and its story counts from there
  const plain = { name: 'plain', kind: 'both', bloom: 1 } as unknown as Scene;
  const long = { name: 'long', kind: 'both', bloom: 1, moves: { exit: { break: { own: 8, under: 'fade' } } } } as unknown as Scene;
  const per = 138 / 3600;
  for (const from of [plain, long]) for (const len of [16, 32, 64]) {
    const pl = plan('phrase', from, blackHole(), function () { return 0.3; }, null), h = make0(), clk = new Clock(138);
    let first = Infinity, full = Infinity, falls = Infinity, before = 0;
    for (let k = 0; k * per < len; k++) {
      const b = k * per, pos = pl.out + b, w = pos < pl.beats ? whereIn(pl, pos) : null;
      const mv: Partial<Frame> = w ? { moment: pl.inMoment, own: pl.inOwn, arrive: w.arrive, moveBeats: pl.inOwn ? pl.into : pl.mix } : {};
      h.update(Object.assign(frame(k / 60, clk.step(1 / 60, false), { story: tell('intro', b, len, { entered: k === 0, source: len === 16 ? 'microphone' : 'decks' }) }), AT_REST, mv) as Frame);
      const seen = h.u.uLit.value * (w ? w.p : 1); // the scene's own light, through the page's hand-over
      assert.ok(seen >= before - 1e-9, from.name + ', an intro of ' + len + ', beat ' + b.toFixed(2) + ': the light only comes, ' + before.toFixed(3) + ' to ' + seen.toFixed(3));
      if (h.u.uStar.value.x === 0) break;
      before = seen;
      if (seen > 0.1) first = Math.min(first, b);
      if (seen > 0.9) full = Math.min(full, b);
      if (h.u.uMass.value > 0) falls = Math.min(falls, b);
    }
    const tag = 'after a ' + from.name + ' show, an intro of ' + len + ': ';
    assert.ok(first < 1, tag + 'its first light at beat ' + first.toFixed(1));
    assert.ok(full < 4, tag + 'its full light at beat ' + full.toFixed(1));
    assert.ok(falls - full > 2, tag + 'the star stands in full light for ' + (falls - full).toFixed(1) + ' beats before it falls in');
  }
});

test('black hole: a fresh show begins its sparks with no streak from a place they never were', function () {
  for (const beatsIn of [0.05, 0.3, 0.45]) {
    const h = make0();
    h.update(Object.assign(frame(0, new Clock(138).step(1 / 60, false), { story: tell('drop', beatsIn, 16) }), AT_REST) as Frame);
    assert.equal(h.u.uBurstWas.value, h.u.uBurst.value.x, 'first drawn ' + beatsIn + ' beats into a drop');
  }
});

test('black hole: a loop that starts a hair before the drop does not pump the picture dark', function () {
  const per = 138 / 3600;
  for (const early of [0.03, 0.06, 0.12]) for (const loop of [0.5, 1, 2]) {
    const name = 'a loop of ' + loop + ' beats from ' + early + ' before the drop: ';
    let dim = 1, burst = false;
    steps(900, 138, function (k) { const b = k * per < 4 ? k * per - 4 : ((k * per) % loop) - early; return b < 0 ? tell('build', 32 + b, 32) : tell('drop', b, 16); }, function (h, k) {
      const d = h.u.uDim.value;
      if (h.u.uBang.value > 2) burst = true;
      if (burst && k > 180) assert.ok(d > 0.6, name + 'the light falls to ' + d.toFixed(2) + ' in frame ' + k);
      assert.ok(dim - d < 0.08, name + 'the light falls from ' + dim.toFixed(2) + ' to ' + d.toFixed(2) + ' in one frame');
      dim = d;
    });
  }
});

test('black hole: what is lit stays lit: a star that explodes, or music that moves on, while the page brings the scene in', function () {
  // the page's own change between two tracks, from its hand-over on (the scene is first drawn as that begins). Through
  // the hand-over the entrance stands at its very beginning, and under the star the scene is lit there
  const show = { name: 'long', kind: 'both', bloom: 1, moves: { exit: { break: { own: 8, under: 'fade' } } } } as unknown as Scene;
  const per = 138 / 3600;
  const rows: Array<{ name: string; from: number; len: number; leave?: { at: number; to: Chapter }; off?: number }> = [
    { name: 'an intro of 16 beats, first drawn at 12: it explodes in the middle of the hand-over', from: 12, len: 16 },
    { name: 'first drawn at 10 of 16', from: 10, len: 16 },
    { name: 'an intro of 8 beats', from: 0, len: 8 },
    { name: 'the music goes to the groove at beat 2', from: 0, len: 16, leave: { at: 2, to: 'groove' } },
    { name: 'to the build at beat 2', from: 0, len: 32, leave: { at: 2, to: 'build' } },
    { name: 'to the drop at beat 2', from: 0, len: 16, leave: { at: 2, to: 'drop' } },
    { name: 'to the breakdown at beat 3.5', from: 0, len: 64, leave: { at: 3.5, to: 'breakdown' } },
    { name: 'called off after the explosion', from: 0, len: 16, off: 11 },
    { name: 'called off after the explosion, in the hand-over', from: 12, len: 16, off: 3 },
    { name: 'called off before it', from: 0, len: 32, off: 6 },
  ];
  for (const row of rows) {
    const pl = plan('phrase', show, blackHole(), function () { return 0.3; }, null), h = make0(), clk = new Clock(138);
    let pos = pl.out, last: { d: number; F: THREE.Vector3 } | null = null, blast = 0;
    for (let k = 0; k * per < 24 && pos >= pl.out; k++) {
      const b = k * per, w = pos < pl.beats ? whereIn(pl, pos) : null, left = row.leave && b >= row.leave.at, inside = row.from + b;
      const story = left ? tell(row.leave!.to, b - row.leave!.at, 32, { drops: row.leave!.to === 'drop' ? 1 : 0 }) : inside < row.len ? tell('intro', inside, row.len) : tell('groove', inside - row.len, 64);
      const mv: Partial<Frame> = w ? { moment: pl.inMoment, own: pl.inOwn, arrive: w.arrive, moveBeats: pl.into } : {};
      h.update(Object.assign(frame(k / 60, clk.step(1 / 60, false), { story }), AT_REST, mv) as Frame);
      const tag = row.name + ', beat ' + b.toFixed(2) + ' (arrive ' + (w ? w.arrive.toFixed(2) : 'done') + ', the page shows ' + (w ? w.p.toFixed(2) : '1') + ' of it): ';
      const d = h.u.uCamPos.value.length(), F = h.u.uCamF.value.clone();
      if (h.u.uStar.value.x === 0) blast++;
      assert.equal(h.u.uLit.value, 1, tag + 'its light');
      if (last && h.u.uBang.value < 1) assert.ok(Math.abs(Math.log(d / last.d)) < 0.08 && F.angleTo(last.F) < 0.05, tag + 'the camera from ' + last.d.toFixed(1) + ' to ' + d.toFixed(1));
      last = { d, F };
      pos += row.off !== undefined && b >= row.off ? -2 * per : per; // called off, it runs back at twice the pace
    }
    if (row.name !== 'called off before it') assert.ok(blast > 0, row.name + ': it exploded on the way');
  }
});

// ---- After pull request 123 (bead al-cai) ----

test('black hole: a page that stands still in a change is no scene that was unseen: nothing of it jumps', function () {
  // as main.ts gives it: after a stall the time has run on in full, the frame's own dt is half a second at most, and the
  // frame number is the next one. The star explodes at beat 8; the entrance runs from beat 4 to 16
  const per = 138 / 3600;
  for (const side of ['arrive', 'exit'] as const) for (const at of [2, 5, 8.5, 9, 11, 14]) for (const stall of [0.6, 0.8, 3, 60]) {
    const h = make0(), clk = new Clock(138), leave = 6, beats = 8;
    let t = 0, b = 0, last: { d: number; lit: number; F: THREE.Vector3 } | null = null, stood = false;
    for (let n = 1; b < 16; n++) {
      const now = !stood && b >= at, dt = now ? Math.min(stall, 0.5) : 1 / 60;
      if (now) { stood = true; t += stall; b += dt * 138 / 60; } else { t += 1 / 60; b += per; }
      const mv: Partial<Frame> = side === 'arrive' ? (b < 16 ? { moment: 'break', own: true, arrive: Math.max(0, Math.min(1, (b - 4) / 12)), moveBeats: 12 } : {})
        : b > leave && b < leave + beats ? { moment: 'break', own: true, exit: (b - leave) / beats, moveBeats: beats } : {};
      if (side === 'exit' && b >= leave + beats) break;
      h.update(Object.assign(frame(t, clk.step(dt, false), { frame: n, story: b < 16 ? tell('intro', b, 16) : tell('groove', b - 16, 64) }), AT_REST, mv) as Frame);
      const d = h.u.uCamPos.value.length(), lit = h.u.uLit.value, F = h.u.uCamF.value.clone();
      const tag = side + ', stood still for ' + stall + ' s at beat ' + at + ', beat ' + b.toFixed(2) + ': ';
      if (side === 'arrive') assert.equal(lit, 1, tag + 'its light');
      else if (last) assert.ok(lit <= last.lit + 1e-9, tag + 'its light comes back on, from ' + last.lit.toFixed(2) + ' to ' + lit.toFixed(2));
      // (over a stall the camera glides half a second on)
      if (last && h.u.uBang.value < 1 && lit > 0) assert.ok(Math.abs(Math.log(d / last.d)) < (now ? 0.5 : 0.08) && F.angleTo(last.F) < (now ? 0.3 : 0.05), tag + 'the camera from ' + last.d.toFixed(1) + ' to ' + d.toFixed(1));
      last = { d, lit, F };
    }
  }
});

test('black hole: a scene come back to is as a fresh one, however short it was gone and however slow the frame it is back on', function () {
  const rows: Array<{ name: string; seen: number; gone: number; dt: number; again?: boolean }> = [
    { name: 'one frame unseen, back on a frame twice as long', seen: 30, gone: 1, dt: 2 / 60 },
    { name: 'three unseen, back on one of a tenth of a second', seen: 30, gone: 3, dt: 0.1 },
    { name: 'ten seconds unseen, back on a stall', seen: 30, gone: 600, dt: 0.5 },
    { name: 'a visit of one frame, then a new one', seen: 1, gone: 1, dt: 1 / 60, again: true },
    { name: 'a visit of one frame, and a new one much later', seen: 1, gone: 600, dt: 1 / 60, again: true },
  ];
  for (const row of rows) {
    const old = make0(), fresh = make0(), clk = new Clock(138), move = { moment: 'break' as Moment, own: true, moveBeats: 12 };
    let n = 1;
    // its entrance under the star, called off
    for (; n <= row.seen; n++) old.update(Object.assign(frame((n - 1) / 60, clk.step(1 / 60, false), { frame: n, story: tell('intro', 2 + n * 0.03, 16) }), AT_REST, move, { arrive: 0.01 * Math.max(0, 1 - n / row.seen) }) as Frame);
    n += row.gone;
    const t = row.again ? 0 : (n - 1) / 60 + row.dt, a = clk.step(row.dt, false);
    for (const h of [old, fresh]) h.update(Object.assign(frame(t, a, { frame: n, story: tell('groove', 40, 64) }), AT_REST, move, { arrive: 0 }) as Frame);
    assert.equal(old.u.uLit.value, fresh.u.uLit.value, row.name + ': the light of a fresh one');
    assert.ok(Math.abs(Math.log(old.u.uCamPos.value.length() / fresh.u.uCamPos.value.length())) < 0.35, row.name + ': as deep in the hole');
  }
});

// ---- The way through a long breakdown (bead al-esm) ----

/** Plays 32 beats of a groove, a breakdown of `len` and 24 beats of a build; `beat` says where in the breakdown the music is after a frame. */
function through(len: number, source: 'decks' | 'microphone', each: (h: Hole, chapter: Chapter, b: number) => void, beat: (b: number) => number = function (b) { return b; }): void {
  const per = 136 / 3600, h = make0(), clk = new Clock(136); // (quiet all through: the beat's push on the camera is not what is looked at)
  let k = 0;
  const give = function (ch: Chapter, b: number, L: number, o: Partial<Story> = {}): void {
    h.update(Object.assign(frame(k / 60, clk.step(1 / 60, true), { story: tell(ch, b, L, Object.assign({ source }, o)) }), AT_REST) as Frame);
    k++; each(h, ch, b);
  };
  for (let b = 0; b < 32; b += per) give('groove', 32 + b, 64);
  // from the microphone nobody knows how long it is: p nears 1 and never gets there (story.ts)
  for (let b = 0; b < len; b = beat(b + per)) give('breakdown', b, len, source === 'microphone' ? { p: 1 - Math.exp(-b / 40) } : {});
  for (let b = 0; b < 24; b += per) give('build', b, 32);
}
const elevation = function (h: Hole): number { const c = h.u.uCamPos.value; return Math.asin(c.y / c.length()); };

test('black hole: a long breakdown is a way: in to the disk, along its underside, in to the inner rim, up high, and down to the build', function () {
  for (const len of [96, 160, 272]) {
    const at = new Map<number, { elev: number; dist: number }>();
    let last = { elev: 0, dist: 0 }, least = Infinity, where = 0;
    through(len, 'decks', function (h, ch, b) {
      if (ch !== 'breakdown') return;
      const u = h.u, room = Math.atan((1 - u.uHoleAt.value.y) * 2 * u.uTanH.value) - u.uCrown.value.x - u.uCrown.value.y;
      if (room < least) { least = room; where = b; }
      last = { elev: elevation(h), dist: h.u.uCamPos.value.length() };
      const x = Math.round(b / len * 100);
      if (!at.has(x)) at.set(x, last);
    });
    const tag = 'a breakdown of ' + len + ' beats: ', begin = at.get(6)!, early = at.get(20)!, mid = at.get(56)!, late = at.get(78)!, end = at.get(94)!;
    assert.ok(early.elev > 0.08, tag + 'over the disk at a fifth of it: ' + early.elev.toFixed(2));
    assert.ok(mid.elev < -0.1, tag + 'under the disk in its middle: ' + mid.elev.toFixed(2));
    assert.ok(late.dist < 8.5 && late.dist > 5.5, tag + 'at the inner rim late in it: ' + late.dist.toFixed(1));
    assert.ok(end.elev > begin.elev + 0.25, tag + 'its end is no place its beginning was: from ' + begin.elev.toFixed(2) + ' to ' + end.elev.toFixed(2) + ' over the disk');
    assert.ok(last.elev > 0.35 && last.dist > 11, tag + 'the build begins near where it ends: ' + last.elev.toFixed(2) + ', ' + last.dist.toFixed(1));
    // the letters stand clear of the top edge (light bends more near the hole than the angles say: five degrees to spare)
    assert.ok(least > 0.087, tag + 'the inscription comes within ' + (least * 57.3).toFixed(1) + ' degrees of the top edge at beat ' + where.toFixed(0));
  }
});

test('black hole: the way through a breakdown is gentle: any length, loops, cues, and into the build', function () {
  const once = function (from: number, to: number, times: number): (b: number) => number { let n = 0; return function (b) { return b >= from && n < times ? (n++, to) : b; }; };
  const rows: Array<{ name: string; len: number; source?: 'microphone'; beat?: (b: number) => number }> = [
    ...[4, 8, 16, 24, 32, 48, 64, 96, 160, 272].map(function (len) { return { name: len + ' beats', len }; }),
    ...[8, 32, 64, 100, 200].map(function (len) { return { name: len + ' beats from the microphone', len, source: 'microphone' as const }; }),
    { name: '160, a loop of 32 at 96, four times', len: 160, beat: once(96, 64, 4) },
    { name: '160, a loop of 4 at 80, sixteen times', len: 160, beat: once(80, 76, 16) },
    { name: '160, a loop of one beat at the rim, sixteen times', len: 160, beat: once(126, 125, 16) },
    { name: '160, a cue from 140 back to its start', len: 160, beat: once(140, 0, 1) },
    { name: '160, a cue from 20 to 120', len: 160, beat: once(20, 120, 1) },
  ];
  for (const row of rows) {
    let last: { d: number; e: number; F: THREE.Vector3 } | null = null;
    through(row.len, row.source || 'decks', function (h, ch, b) {
      const d = h.u.uCamPos.value.length(), e = elevation(h), F = h.u.uCamF.value.clone(), tag = row.name + ', ' + ch + ' ' + b.toFixed(1) + ': ';
      if (last && ch === 'breakdown') {
        // a second of it, at most: a third nearer or farther, twenty degrees up or down
        assert.ok(Math.abs(Math.log(d / last.d)) * 60 < 0.33, tag + 'the camera from ' + last.d.toFixed(2) + ' to ' + d.toFixed(2) + ' in a frame');
        assert.ok(Math.abs(e - last.e) * 60 < 0.35 && F.angleTo(last.F) * 60 < 0.45, tag + 'it turns ' + (F.angleTo(last.F) * 60).toFixed(2) + ' a second');
      } else if (last) assert.ok(Math.abs(Math.log(d / last.d)) * 60 < 0.7 && Math.abs(e - last.e) * 60 < 0.7 && F.angleTo(last.F) * 60 < 1.2, tag + 'no jerk into the build');
      if (ch === 'breakdown') assert.ok(d > 5.5, tag + 'not nearer than the inner rim: ' + d.toFixed(1));
      last = { d, e, F };
    }, row.beat);
  }
});

// ---- After pull request 141 (bead al-6o1) ----

test('black hole: a camera that goes through the disk: no point or rock is hidden, or free, from one frame to the next', function () {
  const across = new Function('const smoothstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };' +
    ACROSS.replace(/\bfloat (?=\w+\()/, 'function ').replace(/\bfloat /g, '') + '; return across;')() as (eye: number, y: number) => number;
  for (const y of [-2, -0.1, 0.1, 2]) for (const eye of [-9, -0.6, 0.6, 9]) assert.equal(across(eye, y), eye * y < 0 ? 1 : 0, 'clear of the disk it is as it was: an eye at ' + eye + ', a point at ' + y);
  for (const row of [['decks', 64], ['decks', 160], ['decks', 272], ['microphone', 24], ['microphone', 32], ['microphone', 48]] as Array<['decks' | 'microphone', number]>) {
    let last = NaN, through0 = 0;
    through(row[1], row[0], function (h, ch, b) {
      const eye = h.u.uCamPos.value.y;
      if (eye * last < 0) through0++;
      if (last === last) for (const y of [-0.2, 0.2]) {
        const was = across(last, y), is = across(eye, y);
        assert.ok(Math.abs(is - was) < 0.25, row.join(' ') + ', ' + ch + ' ' + b.toFixed(1) + ': a point at ' + y + ' hidden ' + was.toFixed(2) + ', then ' + is.toFixed(2) + ' (the eye from ' + last.toFixed(3) + ' to ' + eye.toFixed(3) + ')');
      }
      last = eye;
    });
    assert.equal(through0, 2, row.join(' ') + ': it goes through the disk and back');
  }
});

test('black hole: from under the disk the inscription is lit against the gas before it, and from over it as ever', function () {
  for (const len of [96, 160, 272]) {
    let least = Infinity, where = 0, last = NaN;
    through(len, 'decks', function (h, ch, b) {
      const glow = h.u.uSignGlow.value, e = elevation(h);
      if (ch !== 'breakdown') return;
      if (last === last) assert.ok(Math.abs(glow - last) < 0.02, len + ' beats, ' + b.toFixed(1) + ': its light steps from ' + last.toFixed(2) + ' to ' + glow.toFixed(2));
      if (e > 0 && b > 24) assert.ok(Math.abs(glow - 0.5) < 0.02, len + ' beats, ' + b.toFixed(1) + ', over the disk: ' + glow.toFixed(2));
      if (e < -0.12 && glow < least) { least = glow; where = b; }
      last = glow;
    });
    assert.ok(least > 1, len + ' beats: under the disk its light is ' + least.toFixed(2) + ' at beat ' + where.toFixed(0));
  }
});

// ---- After pull request 156 (bead al-3ji): what no test here can run (the ray loop) is held by the shader's own text ----

test('black hole: a ray that ends in thick gas loses the letters only on its way in, and one line says so', function () {
  const trace = (blackHole() as ShadertoyScene).desc.common!.split('vec4 traceHole(')[1], end = trace.split('vec3 d = normalize(vel);');
  // the loop's last line: on its way in, straight on lies the hole (letters there are a ghost in its shadow); on its way
  // out nothing is before it but the letters, and the gas only dims them (the peak from high over the disk)
  assert.match(end[0], /if \(Result\.a > 0\.99\) \{ blind = dot\(pos, vel\) < 0\.0; break; \}\n  \}\n/, 'set where the loop ends');
  assert.match(end[1], /^\s*if \(!signDone && !captured && !blind\) \{/, 'and asked where the letters are looked for beyond the loop');
  assert.equal(trace.match(/\bblind\b/g)!.length, 3, 'made, set and asked once');
  assert.equal(trace.match(/0\.99\b/g)!.length, 1, 'how thick is thick is written once');
});

test('black hole: every shader that asks what stands before a point blends it across the disk', function () {
  let asked = 0;
  blackHole().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    for (const text of m ? [m.vertexShader, m.fragmentShader] : []) {
      const rule = /float behind\(vec3 w\) \{([\s\S]*?)\n\}/.exec(text);
      if (!rule) continue;
      asked++;
      assert.ok(text.includes(ACROSS), 'the text the test above runs');
      assert.match(rule[1], /return max\(past, across\(uCamPos\.y, w\.y\)\);/, 'and its use');
    }
  });
  assert.ok(asked >= 5, 'the rocks and four systems of points: ' + asked);
});
