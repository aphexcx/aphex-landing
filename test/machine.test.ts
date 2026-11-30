// Machine's own exit and entrance (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): at a breakdown
// it powers down (its light runs down the shaft into the core, the modules draw back into the walls); it powers back
// up at a return or a phrase, and slams on at a drop. What the contract asks of what the scene drives:
//  - while no own move plays it is exactly the usual show (the move's uniforms at rest, whatever exit/arrive say);
//  - a move is a pure function of exit / arrive: a change called off leaves the show exactly where it was;
//  - at exit 0 and arrive 1 it is exactly the usual picture, and nothing enters the picture in one frame;
//  - a whole move is finite and bounded at any tempo, with dt 0 and a stall.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Machine, POWER } from '../src/visualizer/scenes/machine';

function uniformsOf(m: Machine): { [name: string]: THREE.IUniform } {
  return ((m.scene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
}

// The scene's uniforms are one set, shared by every instance and carried from one to the next (the page has one
// Machine). Its entry snaps its smoothed values as v += (target - v) * 1, which is not exact to the last bit from
// another starting v: so every run here starts from the uniforms as the module made them.
let initial: Array<{ u: THREE.IUniform; v: unknown }> | null = null;

/** Machine made and entered on a fixed random sequence from the module's first uniforms: two of them are the same show. */
function make(): Machine {
  const r = Math.random;
  let s = 12345;
  Math.random = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
  try {
    const m = new Machine();
    const u = uniformsOf(m);
    if (!initial) {
      initial = Object.keys(u).map(function (k) {
        const v = u[k].value;
        return { u: u[k], v: v && typeof v.clone === 'function' ? v.clone() : v };
      });
    } else {
      initial.forEach(function (e) {
        const v = e.v as { clone?: () => unknown } | number | null;
        if (v && typeof v === 'object' && typeof v.clone === 'function') e.u.value.copy(v);
        else e.u.value = v;
      });
    }
    m.resize(1920, 1080);
    m.enter();
    return m;
  } finally {
    Math.random = r;
  }
}

/** The live beat at `bpm`, advanced by each frame's dt (a stall jumps it on, as the page's clock does). */
class Clock {
  beatPos = 0.37;
  time = 0;
  constructor(public bpm: number) {}
  step(dt: number, breakdown: boolean): AudioFrame {
    const before = this.beatPos;
    this.time += dt;
    this.beatPos += dt * this.bpm / 60;
    const bp = this.beatPos, fb = bp - Math.floor(bp), bi = Math.floor(bp);
    const onBeat = Math.floor(before) !== bi;
    const inten = breakdown ? 0.15 : 1;
    return {
      time: this.time, dt, bpm: this.bpm, beatPos: bp, beatPhase: fb, beatIndex: bi, beatInBar: bi % 4,
      barPhase: ((bi % 4) + fb) / 4, beat: Math.exp(-fb * 5), kick: breakdown ? 0 : Math.exp(-fb * 8), bass: 0.6 + 0.3 * Math.sin(bp),
      mid: 0.5, high: 0.4 + 0.3 * Math.cos(bp * 2), level: 0.5, intensity: inten, dropFlash: 0, micState: 'live', hasSignal: true,
      locked: true, confidence: 1, breakdown, onBeat, onKick: onBeat && !breakdown, onBar: onBeat && bi % 4 === 0,
      onPhrase: onBeat && bi % 16 === 0, onDrop: false, onBreakdown: false,
    } as unknown as AudioFrame;
  }
}

const COLORS = { a: new THREE.Color(1, 0.3, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };

interface Move { exit?: number; arrive?: number; moment?: Moment; own?: boolean; moveBeats?: number }
function frame(a: AudioFrame, k: number, mv: Move | null): Frame {
  const f = Object.assign({ audio: a, t: a.time, beats: a.beatPos - 0.37, travel: 3 + k * 0.03, dt: a.dt, colors: COLORS, variant: Math.floor(k / 200) }, AT_REST) as Frame;
  if (mv) Object.assign(f, { exit: 0, arrive: 1, moment: 'break', own: true, moveBeats: 8 }, mv);
  return f;
}

/** Every value the scene drives: its own uniforms, the camera and the logo. */
function snap(m: Machine): number[] {
  const out: number[] = [];
  const mesh = m.scene.children[0] as THREE.Mesh;
  const u = (mesh.material as THREE.ShaderMaterial).uniforms;
  Object.keys(u).sort().forEach(function (name) {
    const v = u[name].value;
    if (typeof v === 'number') out.push(v);
    else if (v && typeof v.toArray === 'function') out.push.apply(out, v.toArray());
  });
  const cam = m.camera;
  out.push.apply(out, cam.position.toArray());
  out.push.apply(out, cam.quaternion.toArray());
  out.push(cam.fov);
  return out;
}
function pow(m: Machine): THREE.Vector4 {
  const mesh = m.scene.children[0] as THREE.Mesh;
  return (mesh.material as THREE.ShaderMaterial).uniforms.uPow.value as THREE.Vector4;
}
const REST = [POWER.REST, 0, 0, 1];

test('Machine declares its own moves: a power-down at a breakdown, a slam on a drop, a power-up at a return or a phrase', function () {
  const m = make();
  assert.deepEqual(m.moves, {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  });
});

test('at rest the front is past both ends of the shaft, stagger and width included: every piece runs exactly as usual', function () {
  // the shader's power is clamp((front - min(dn, 1) - jit) / W): with dn <= 1 and jit <= J it is exactly 1 at rest
  assert.ok((POWER.REST - 1 - POWER.J) / POWER.W >= 1, 'clamped to exactly 1 at rest');
  // and shut down, every piece is exactly off: the front is below the core (dn >= 0, jit >= 0)
  assert.ok(POWER.OFF < 0, 'clamped to exactly 0 when shut down');
});

/**
 * Runs a Machine of its own from entry over `n` frames at `bpm` (frame k: dt, breakdown, the move or null for
 * simply playing) and records what it drives after each frame. The scene's uniforms are one set shared by every
 * instance (the page has one Machine), so two runs are made one after the other, never interleaved.
 */
function run(bpm: number, n: number, at: (k: number) => { dt: number; bd: boolean; mv: Move | null }): { snaps: number[][]; pows: number[][] } {
  const s = make();
  const clk = new Clock(bpm);
  const snaps: number[][] = [], pows: number[][] = [];
  for (let k = 0; k < n; k++) {
    const w = at(k);
    s.update(frame(clk.step(w.dt, w.bd), k, w.mv));
    snaps.push(snap(s));
    pows.push(pow(s).toArray());
  }
  return { snaps, pows };
}

test('while no own move plays, nothing differs from the show simply playing, whatever exit and arrive say', function () {
  const cases: Array<{ name: string; mv: (x: number) => Move }> = [
    { name: 'a hand-over of the set, leaving', mv: function (x) { return { moment: 'phrase', own: false, exit: x, moveBeats: 4 }; } },
    { name: 'a hand-over of the set, arriving', mv: function (x) { return { moment: 'return', own: false, arrive: x, moveBeats: 4 }; } },
    { name: 'a drop, not own', mv: function (x) { return { moment: 'drop', own: false, arrive: x, moveBeats: 1 }; } },
    { name: 'own, at exit 0', mv: function () { return { moment: 'break', own: true, exit: 0 }; } },
    { name: 'own, at arrive 1', mv: function () { return { moment: 'return', own: true, arrive: 1 }; } },
    { name: 'own drop entrance, at arrive 1', mv: function () { return { moment: 'drop', own: true, arrive: 1, moveBeats: 1 }; } },
  ];
  const dtOf = function (k: number): number { return k % 97 === 50 ? 0 : 1 / 60; };
  const A = run(128, 400, function (k) { return { dt: dtOf(k), bd: k > 250, mv: null }; });
  A.pows.forEach(function (p) { assert.deepEqual(p, REST, 'the move at rest'); });
  cases.forEach(function (c) {
    const B = run(128, 400, function (k) { return { dt: dtOf(k), bd: k > 250, mv: c.mv((k % 60) / 59) }; });
    B.snaps.forEach(function (sb, k) { assert.deepEqual(sb, A.snaps[k], c.name + ': frame ' + k); });
  });
});

test('a change called off (exit 0 to 0.6 and back, arrive 0 to 0.4 and back) ends exactly where it never moved, frame for frame', function () {
  const cases: Array<{ name: string; mv: (x: number) => Move }> = [
    { name: 'its exit at a breakdown, called off', mv: function (x) { return { moment: 'break', exit: 0.6 * x, moveBeats: 8 }; } },
    { name: 'its entrance at a return, called off', mv: function (x) { return { moment: 'return', exit: 0, arrive: 0.4 * x, moveBeats: 3 }; } },
    { name: 'its entrance at a phrase, called off', mv: function (x) { return { moment: 'phrase', exit: 0, arrive: 0.4 * x, moveBeats: 6 }; } },
    { name: 'its drop entrance, called off', mv: function (x) { return { moment: 'drop', exit: 0, arrive: 0.4 * x, moveBeats: 1 }; } },
  ];
  // the move goes out over frames 100..300 and back over 300..420 (it rises to its turn, then falls back to 0);
  // both ways a ratio of whole numbers, so a value met on the way out is the same double on the way back
  const xOf = function (k: number): number { return k < 100 || k >= 420 ? -1 : k < 300 ? (k - 100) / 200 : (420 - k) / 120; };
  const bdOf = function (k: number): boolean { return k > 80 && k < 440; };
  const A = run(140, 600, function (k) { return { dt: 1 / 60, bd: bdOf(k), mv: null }; });
  cases.forEach(function (c) {
    const B = run(140, 600, function (k) { const x = xOf(k); return { dt: 1 / 60, bd: bdOf(k), mv: x < 0 ? null : c.mv(x) }; });
    const seen: { [x: string]: number[] } = {};
    let moved = false;
    for (let k = 0; k < 600; k++) {
      const x = xOf(k);
      if (x > 0) {
        if (B.snaps[k].join() !== A.snaps[k].join()) moved = true;
        // a pure function of the value: the same value on the way out and on the way back, the same move
        const key = String(x);
        if (seen[key]) assert.deepEqual(B.pows[k], seen[key], c.name + ': the same move at ' + key + ' out and back');
        else seen[key] = B.pows[k];
      }
      if (k >= 420 || k < 100) assert.deepEqual(B.snaps[k], A.snaps[k], c.name + ': frame ' + k);
    }
    assert.ok(moved, c.name + ': the move showed');
  });
});

test('a whole exit and a whole entrance are finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const moves: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; bd: boolean }> = [
    { name: 'power-down at a breakdown', moment: 'break', side: 'exit', beats: 8, bd: true },
    { name: 'slam on at a drop', moment: 'drop', side: 'arrive', beats: 1, bd: false },
    { name: 'power-up at a return', moment: 'return', side: 'arrive', beats: 3, bd: false },
    { name: 'power-up at a phrase', moment: 'phrase', side: 'arrive', beats: 6, bd: false },
  ];
  [120, 128, 140, 174].forEach(function (bpm) {
    moves.forEach(function (mvd) {
      const s = make();
      const clk = new Clock(bpm);
      let start = -1, prevM = -1, prevP: number[] | null = null;
      let worstStep = 0, worstPiece = 0;
      for (let k = 0; k < 900; k++) {
        // dt 0 twice, a stall of 3 s in the middle of the move, else 60 frames a second
        const dt = k === 120 || k === 121 ? 0 : k === 160 ? 3 : 1 / 60;
        const a = clk.step(dt, mvd.bd);
        if (k === 100) start = a.beatPos;
        let mv: Move | null = null;
        let m = 0;
        if (k >= 100) {
          // as the director runs it: linear in beats over the move's length, then held at its end
          const x = Math.min(1, (a.beatPos - start) / mvd.beats);
          mv = mvd.side === 'exit' ? { moment: mvd.moment, exit: x, moveBeats: mvd.beats } : { moment: mvd.moment, exit: 0, arrive: x, moveBeats: mvd.beats };
          m = mvd.side === 'exit' ? x : 1 - x;
        }
        s.update(frame(a, k, mv));
        const v = snap(s);
        v.forEach(function (n, i) { assert.ok(Number.isFinite(n), bpm + ' ' + mvd.name + ': value ' + i + ' at frame ' + k + ' is ' + n); });
        const p = pow(s).toArray();
        assert.ok(p[0] >= POWER.OFF - 1e-12 && p[0] <= POWER.REST, 'the front within the shaft: ' + p[0]);
        assert.ok(p[1] >= 0 && p[1] <= POWER.BAND + 1e-12, 'the band bounded: ' + p[1]);
        assert.ok(p[2] >= 0 && p[2] <= POWER.SLAM, 'the slam bounded: ' + p[2]);
        assert.ok(p[3] >= 0 && p[3] <= 1, 'the beat light bounded: ' + p[3]);
        assert.ok(s.camera.fov > 30 && s.camera.fov < 110, 'the camera\'s field of view: ' + s.camera.fov);
        // nothing jumps: the move's values change no faster than the move's own value allows
        if (prevP && prevM >= 0) {
          const dm = Math.abs(m - prevM);
          const step = Math.max(Math.abs(p[0] - prevP[0]) / (POWER.REST - POWER.OFF), Math.abs(p[1] - prevP[1]) / POWER.BAND, Math.abs(p[3] - prevP[3]));
          if (dm > 0) worstStep = Math.max(worstStep, step / dm);
          else assert.equal(step, 0, 'the move holds while its value does');
          // a piece of the machine at the front: how far its power moves in one frame of 60 a second (not the
          // move's first frame, where it comes on screen, nor the stall)
          if (k !== 100 && k !== 160 && dt > 0) worstPiece = Math.max(worstPiece, Math.abs(p[0] - prevP[0]) / POWER.W);
        }
        prevP = p; prevM = m;
      }
      // the move's whole length ran: an exit ends shut down, an entrance ends exactly at rest
      const end = pow(s).toArray();
      if (mvd.side === 'exit') assert.equal(end[0], POWER.OFF, bpm + ' ' + mvd.name + ': shut down at its end');
      else assert.deepEqual(end, REST, bpm + ' ' + mvd.name + ': exactly the usual show at its end');
      assert.ok(worstStep < 6, bpm + ' ' + mvd.name + ': the steepest step of the move, per unit of its value: ' + worstStep.toFixed(2));
      assert.ok(worstPiece <= 0.5, bpm + ' ' + mvd.name + ': nothing comes on or goes in one frame: a piece moves ' + worstPiece.toFixed(2) + ' of its way in a frame');
    });
  });
});
