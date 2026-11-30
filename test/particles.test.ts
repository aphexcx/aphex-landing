// Particles' own exit and entrance (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): the logo comes
// apart into its sparks on a slow wind as it leaves (and the wind brings them back as it comes in); on a drop it
// bursts out of one point of light. What the contract asks of what the scene drives (its uniforms and its camera):
//  - while no own move plays it is exactly the usual show, whatever exit / arrive say;
//  - a move is a pure function of exit / arrive: a change called off leaves the show exactly where it never moved;
//  - a whole move is finite and bounded at the tempos of a set, with frames of dt 0 and a stall, and ends at home.
// The streaks reach back 50 ms (LAG in the scene): for that moment after a move is home, a spark's streak still shows
// the way it came (the state a moment ago, uPe, and the camera a moment ago, uPrevVP); then that too is the usual one.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Particles } from '../src/visualizer/scenes/particles';

type Rnd = () => number;
function lcg(seed: number): Rnd {
  let s = seed;
  return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
function withRandom<T>(r: Rnd, fn: () => T): T {
  const o = Math.random;
  Math.random = r;
  try { return fn(); } finally { Math.random = o; }
}

interface Show { p: Particles; rnd: Rnd }
const made: Particles[] = [];
/** Particles made once per slot (sampling its sparks takes a while) and entered afresh on a fixed random sequence,
 *  each with its own: two shows got this way play the same frames alike. */
function show(slot: number): Show {
  if (!made[slot]) made[slot] = withRandom(lcg(99), function () { const p = new Particles(); p.resize(1920, 1080); return p; });
  const p = made[slot];
  const rnd = lcg(4242);
  withRandom(rnd, function () { p.enter(); });
  (p as unknown as { trav: number }).trav = 0;   // the journey's distance is the one thing enter() carries on
  return { p, rnd };
}
function update(s: Show, f: Frame): void { withRandom(s.rnd, function () { s.p.update(f); }); }

/** Everything the scene drives, as numbers: its uniforms (sparks, sky, glow card) and its camera. */
function drawn(s: Show): Record<string, number[]> {
  const o = s.p as unknown as Record<'u' | 'sky' | 'card', Record<string, THREE.IUniform>>;
  const out: Record<string, number[]> = {};
  for (const set of ['u', 'sky', 'card'] as const) {
    for (const k of Object.keys(o[set])) {
      const v = o[set][k].value;
      out[set + '.' + k] = typeof v === 'number' ? [v] : (v as { toArray(): number[] }).toArray();
    }
  }
  out['camera.world'] = s.p.camera.matrixWorld.toArray();
  out['camera.projection'] = s.p.camera.projectionMatrix.toArray();
  return out;
}
/** The same, less the streak's tail (the state and the camera a moment ago). */
function withoutTail(d: Record<string, number[]>): Record<string, number[]> {
  const o = Object.assign({}, d);
  delete o['u.uPa']; delete o['u.uPb']; delete o['u.uPc']; delete o['u.uPd']; delete o['u.uPe']; delete o['u.uPrevVP'];
  return o;
}

/** The live beat at `bpm`, advanced by each frame's dt (a stall jumps it on, as the page's clock does). */
class Clock {
  beatPos = 16.37;
  time = 0;
  constructor(public bpm: number) {}
  step(dt: number, breakdown: boolean, dropFlash = 0): AudioFrame {
    const before = this.beatPos;
    this.time += dt;
    this.beatPos += dt * this.bpm / 60;
    const bp = this.beatPos, fb = bp - Math.floor(bp), bi = Math.floor(bp);
    const onBeat = Math.floor(before) !== bi;
    return {
      time: this.time, dt, bpm: this.bpm, beatPos: bp, beatPhase: fb, beatIndex: bi, beatInBar: bi % 4,
      barPhase: ((bi % 4) + fb) / 4, beat: Math.exp(-fb * 5), kick: breakdown ? 0 : Math.exp(-fb * 8),
      bass: 0.6 + 0.3 * Math.sin(bp), mid: 0.5, high: 0.4 + 0.3 * Math.cos(bp * 2), level: 0.5,
      intensity: breakdown ? 0.15 : 1, dropFlash, micState: 'live', hasSignal: true, locked: true, confidence: 1,
      breakdown, onBeat, onKick: onBeat && !breakdown, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0,
      onDrop: false, onBreakdown: false,
    };
  }
}

const COLORS = { a: new THREE.Color(1, 0.3, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };
function frame(a: AudioFrame, change: Partial<Frame>): Frame {
  return Object.assign({ audio: a, t: a.time, beats: a.beatPos - 16.37, travel: (a.beatPos - 16.37) * 0.9, dt: a.dt,
    colors: COLORS, variant: Math.floor(a.beatPos / 16) }, AT_REST, change);
}
/** Its own move's uniform now: (how far apart on the wind, how far the burst still is in its point, 0, 0). */
function move(s: Show): number[] { return drawn(s)['u.uSe']; }

test('Particles declares its own moves where it has one worth seeing', function () {
  const m = withRandom(lcg(1), function () { return new Particles(); }).moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, phrase: { own: 3, under: 'fade' } });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': everything it drives is exactly that of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in on a drop (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Particles at rest, ' + name + ': exactly its usual picture', function () {
    const a = show(0), b = show(1);
    const ca = new Clock(128), cb = new Clock(128);
    for (let i = 0; i < 150; i++) {
      const breakdown = i >= 100;
      update(a, frame(ca.step(1 / 60, breakdown), {}));
      update(b, frame(cb.step(1 / 60, breakdown), change));
      assert.deepEqual(drawn(b), drawn(a), 'frame ' + i);
    }
    assert.deepEqual(move(a), [0, 0, 0, 0]);
  });
}

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved: from the frame its value is home again everything but the streak's tail, and from
// 50 ms later everything, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number, boolean]> = [
  ['its exit at a breakdown, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6, true],
  ['its exit at a phrase, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 3 }; }, 0.6, false],
  ['its entrance at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.4, true],
  ['its entrance at a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4, false],
  ['its entrance on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4, false],
];
for (const [name, change, peak, breakdown] of RUN_BACK) {
  test('Particles runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = show(0), moved = show(1);
    const cs = new Clock(128), cm = new Clock(128);
    const N = 60;
    let differed = false;
    for (let i = 0; i <= 2 * N + 40; i++) {
      // to the peak over N frames, back over N, then 40 frames at rest
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      // an exit runs back to exit 0; an entrance runs back to arrive 0 (then it is not shown), and drawn again
      // later it is simply playing: from then on both are the show that never moved
      const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
      update(still, frame(cs.step(1 / 60, breakdown), {}));
      update(moved, frame(cm.step(1 / 60, breakdown), c));
      const m = drawn(moved), s = drawn(still);
      if (i > 0 && i < 2 * N && JSON.stringify(m) !== JSON.stringify(s)) differed = true;
      if (entrance ? i > 2 * N : i >= 2 * N) assert.deepEqual(withoutTail(m), withoutTail(s), 'frame ' + i);
      if (i >= 2 * N + 6 || (!entrance && i === 0)) assert.deepEqual(m, s, 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: everything finite, the move's values in
// their bounds and on its side (the wind, or on a drop the burst), its end exactly the show's usual picture.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; breakdown: boolean }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8, breakdown: true },
  { name: 'exit at a phrase', moment: 'phrase', side: 'exit', beats: 3, breakdown: false },
  { name: 'entrance at a breakdown', moment: 'break', side: 'arrive', beats: 8, breakdown: true },
  { name: 'entrance at a return', moment: 'return', side: 'arrive', beats: 3, breakdown: false },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1, breakdown: false },
];
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Particles, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, ends at home', function () {
      const s = show(1), ref = show(0);
      const cs = new Clock(bpm), cr = new Clock(bpm);
      const spb = 60 / bpm;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      let step = 0, moved = 0, doneAt = -1;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        if (done && doneAt < 0) doneAt = i;
        const change: Partial<Frame> = done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        // a drop: the page's drop flash as the director's clock has it (1 on the kick, decaying)
        const flash = m.moment === 'drop' ? Math.exp(-cs.time / 0.7) : 0;
        update(s, frame(cs.step(dt, m.breakdown, flash), change));
        update(ref, frame(cr.step(dt, m.breakdown, flash), {}));
        const d = drawn(s);
        const bad = Object.keys(d).filter(function (k) { return d[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const [apart, point, z0, z1] = d['u.uSe'];
        assert.ok(apart >= 0 && apart <= 1 && point >= 0 && point <= 1 && z0 === 0 && z1 === 0, 'uSe ' + d['u.uSe']);
        // the wind, or on a drop the burst: never both
        assert.ok(m.moment === 'drop' ? apart === 0 : point === 0, 'side ' + d['u.uSe']);
        if (apart > 0.5 || point > 0.5) moved++;
        assert.ok(d['card.uGlow'][0] >= 0 && d['sky.uShaft'][0] >= 0 && d['u.uAperture'][0] > 0 && d['u.uMaxStreak'][0] > 0, 'levels');
        const cam = s.p.camera.position;
        assert.ok(cam.length() < 30, 'camera ' + cam.toArray());
        if (done) assert.deepEqual(withoutTail(d), withoutTail(drawn(ref)), 'at home after the move, frame ' + i);
        if (done && i >= doneAt + 6) assert.deepEqual(d, drawn(ref), 'at home after the move and its streaks, frame ' + i);
      }
      assert.ok(moved > 0, 'the move showed at all');
    });
  }
}
