// Black Hole's camera and beat state stays finite and well formed whatever the page hands it:
// no audio, a bpm of 0, a dt of 0, a long stall, a fresh entry, a drop, any variant.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FALL, Hole, MOVES, blackHole, fallOf } from '../src/visualizer/scenes/black-hole';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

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
    variant: 0,
  }, extra) as Frame;
}

function finite(u: Hole['u']): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(u) as Array<keyof Hole['u']>) {
    const v = u[k].value as number | THREE.Vector3 | THREE.Vector4;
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
    const v = h.u[k].value as number | THREE.Vector3 | THREE.Vector4;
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
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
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
