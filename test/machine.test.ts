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
import { Chapter, CHAPTERS, STORY_AT_REST, Story, StoryClock } from '../src/visualizer/story';
import { BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { ADRIFT, BANDS, Machine, POWER, State, stateOf, WAY, wayOf, wholeOf } from '../src/visualizer/scenes/machine';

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
        return { u: u[k], v: Array.isArray(v) ? v.map(function (e) { return e.clone(); }) : v && typeof v.clone === 'function' ? v.clone() : v };
      });
    } else {
      initial.forEach(function (e) {
        const v = e.v as { clone?: () => unknown } | number | null;
        if (Array.isArray(e.v)) e.v.forEach(function (x, i) { e.u.value[i].copy(x); });
        else if (v && typeof v === 'object' && typeof v.clone === 'function') e.u.value.copy(v);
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
  const f = Object.assign({ audio: a, t: a.time, beats: a.beatPos - 0.37, travel: 3 + k * 0.03, dt: a.dt, colors: COLORS, variant: Math.floor(k / 200), story: STORY_AT_REST as Story }, AT_REST) as Frame;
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
    else if (Array.isArray(v)) v.forEach(function (e) { out.push.apply(out, e.toArray()); });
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

test('Machine leaves and comes in by its own moves at every moment: it powers down and up, and slams on at a drop', function () {
  const m = make();
  assert.deepEqual(m.moves, {
    exit: { break: { own: 11, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  });
  assert.deepEqual(m.story, { drop: 'own' }, 'it tells its own story and draws its own bang');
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

// ---- The story -------------------------------------------------------------------------------------------------

const DT = 1 / 60;
/** The kick is out in a breakdown; it comes back through a build. */
function heard(a: AudioFrame, ch: Chapter, p: number): AudioFrame {
  const i = ch === 'breakdown' ? 0.12 : ch === 'build' ? 0.2 + 0.6 * p : 1;
  return Object.assign(a, { intensity: i, kick: a.kick * i });
}
interface Part { chapter: Chapter; beats: number; from?: number; p?: number; drops?: number }
/** A Machine that plays these parts one after another, a jump at each: `see` gets it after every frame. */
function tell(parts: Part[], bpm: number, see: (m: Machine, a: AudioFrame, s: Story, k: number) => void, enterAt = 0.37, intensity = -1): Machine {
  const m = make();
  const clk = new Clock(bpm);
  clk.beatPos = enterAt;
  let from: Chapter | null = null, k = 0, drops = 0;
  parts.forEach(function (part) {
    if (part.chapter === 'drop') drops++;
    const start = clk.beatPos, b0 = part.from || 0;
    let entered = true;
    while (clk.beatPos - start < part.beats) {
      const a = clk.step(k === 0 ? 0 : DT, part.chapter === 'breakdown');
      const beatsIn = b0 + Math.max(0, clk.beatPos - start);
      const p = part.p !== undefined ? part.p : Math.min(1, beatsIn / (b0 + part.beats));
      const s: Story = { chapter: part.chapter, p, beatsIn, beatsLeft: null, toDrop: null, drops: part.drops !== undefined ? part.drops : drops, vocal: 0, source: 'microphone', entered, from };
      heard(a, part.chapter, p);
      if (intensity >= 0) a.intensity = intensity;
      m.update(Object.assign(frame(a, k, null), { story: s }));
      see(m, a, s, k);
      entered = false;
      k++;
    }
    from = part.chapter;
  });
  return m;
}
const u = function (m: Machine, name: string): any { return uniformsOf(m)[name].value; };
/** The logo's width on screen (a share of the frame's), and the furthest its corners reach (1: the frame's edge). */
function logoOnScreen(m: Machine): { width: number; reach: number } {
  const logo = m.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0];
  m.camera.updateMatrixWorld();
  const v = [[-5, -1.25], [-5, 1.25], [5, -1.25], [5, 1.25]].map(function (c) {
    return new THREE.Vector3(c[0], c[1], 0).applyMatrix4(logo.matrixWorld).project(m.camera);
  });
  const x = v.map(function (q) { return q.x; });
  return { width: (Math.max.apply(null, x) - Math.min.apply(null, x)) / 2, reach: Math.max.apply(null, v.map(function (q) { return Math.max(Math.abs(q.x), Math.abs(q.y)); })) };
}

test('every chapter sets a finite, bounded state for any progress and any number of drops', function () {
  const max: { [k: string]: number } = { hub: 0, speed: 4, gimbal: 6, torch: 3, close: 6 };
  CHAPTERS.forEach(function (chapter) {
    [0, 1, 2, 3, 9].forEach(function (drops) {
      for (let p = -0.5; p <= 1.5; p += 0.05) {
        const s = stateOf(Object.assign({}, STORY_AT_REST, { chapter, p, drops })) as State & { [k: string]: number };
        Object.keys(s).forEach(function (n) {
          assert.ok(Number.isFinite(s[n]), chapter + ' ' + n);
          const hi = max[n] !== undefined ? max[n] : 1.6, lo = n === 'hub' ? -8 : 0;
          assert.ok(s[n] >= lo - 1e-9 && s[n] <= hi + 1e-9, chapter + ' p ' + p.toFixed(2) + ' drops ' + drops + ': ' + n + ' = ' + s[n]);
        });
      }
    });
  });
});

test('any chapter follows any other at any moment: everything stays finite, and it ends where that chapter stands', function () {
  const pairs: Array<[Chapter, Chapter]> = [];
  CHAPTERS.forEach(function (a) { CHAPTERS.forEach(function (b) { pairs.push([a, b]); }); });
  pairs.forEach(function (c) {
    // cut in the middle of a beat, straight into the middle of the other (a cue on a deck)
    const m = tell([{ chapter: c[0], beats: 5.6, p: 0.4, drops: 1 }, { chapter: c[1], beats: 26, from: c[1] === 'drop' ? 3 : 0, p: 0.7, drops: 1 }], 140, function (mm, _a, _s, k) {
      snap(mm).forEach(function (n, i) { assert.ok(Number.isFinite(n), c.join(' to ') + ': value ' + i + ' at frame ' + k); });
    });
    const want = stateOf(Object.assign({}, STORY_AT_REST, { chapter: c[1], p: 0.7, drops: 1 }));
    const near = function (name: string, got: number, w: number): void { assert.ok(Math.abs(got - w) < 0.03, c.join(' to ') + ': ' + name + ' ' + got + ', wanted ' + w); };
    near('the overload', u(m, 'uOver'), want.over);
    near('the claws', u(m, 'uOpen'), want.open);
    near('the hub', u(m, 'uHubZ'), want.hub);
    near('the grid', (u(m, 'uGrid').x - POWER.OFF) / (POWER.REST - POWER.OFF), c[1] === 'build' ? 0.04 + 0.96 * 0.7 : want.grid);
    near('the torch', u(m, 'uTorch').w, want.torch);
  });
});

test('the logo: small through the story, as wide as the frame from the drop, never out of it', function () {
  const parts: Part[] = [{ chapter: 'intro', beats: 32 }, { chapter: 'groove', beats: 80 }, { chapter: 'breakdown', beats: 80 }, { chapter: 'build', beats: 32 },
    { chapter: 'drop', beats: 16 }, { chapter: 'peak', beats: 80 }, { chapter: 'outro', beats: 64 }, { chapter: 'breakdown', beats: 40 }, { chapter: 'drop', beats: 16 }, { chapter: 'peak', beats: 40 }];
  tell(parts, 138, function (m, _a, s) {
    const l = logoOnScreen(m), at = s.chapter + ' ' + s.beatsIn.toFixed(1) + ': ' + (l.width * 100).toFixed(0) + '%';
    assert.ok(l.reach < 1.04, 'inside the frame at ' + at + ', reach ' + l.reach.toFixed(2));
    if (s.chapter === 'build' && s.p > 0.33) { if (s.p > 0.7) assert.ok(l.width < 0.02, 'drawn into the core at ' + at); return; }   // (the core draws it in: the table at this file's end)
    if (s.chapter === 'breakdown' ? s.beatsIn > 14 : s.chapter !== 'drop' && s.chapter !== 'peak' && s.chapter !== 'outro') assert.ok(l.width > 0.11 && l.width < 0.42, 'small at ' + at);
    if (s.chapter === 'drop' ? s.beatsIn > 3 : s.chapter === 'peak') assert.ok(l.width > 0.72, 'big at ' + at);
    if (s.chapter === 'outro') assert.ok(l.width > 0.33, 'still there at ' + at);
  });
});

test('the build brings the grid back a step on every beat, and all of it is on at the end', function () {
  let last = -1, moved = 0, between = 0;
  tell([{ chapter: 'breakdown', beats: 24 }, { chapter: 'build', beats: 32 }], 128, function (m, a, s) {
    const g = u(m, 'uGrid').x as number;
    if (s.chapter === 'build') {
      assert.ok(g >= last - 1e-9, 'it never goes back: ' + g + ' after ' + last);
      if (s.beatsIn > 4) { if (a.beatPhase < 0.4) moved += g - last; else between += g - last; }
    }
    last = g;
  });
  assert.ok(moved > 10 * between, 'it moves on the beat (' + moved.toFixed(3) + '), not between two (' + between.toFixed(3) + ')');
  assert.ok((last - POWER.OFF) / (POWER.REST - POWER.OFF) > 0.93, 'all of it on: ' + last);
});

test('the core moves on every kick, in every chapter with a kick, and never flashes twice in a beat', function () {
  CHAPTERS.forEach(function (chapter) {
    const b0 = chapter === 'drop' ? 9 : 0;
    const seen: { [beat: number]: { lo: number; hi: number; peaks: number; last: number; up: boolean } } = {};
    tell([{ chapter, beats: 24, from: b0, p: 0.8, drops: 1 }], 138, function (m, a, s) {
      if (s.beatsIn < b0 + 8) return;
      const lum = u(m, 'uCoreI') as number;
      const e = seen[a.beatIndex] || (seen[a.beatIndex] = { lo: lum, hi: lum, peaks: 0, last: lum, up: false });
      e.lo = Math.min(e.lo, lum); e.hi = Math.max(e.hi, lum);
      if (lum > e.last + 0.002 && !e.up) { e.up = true; e.peaks++; }
      if (lum < e.last - 0.002) e.up = false;
      e.last = lum;
    });
    Object.keys(seen).slice(1, -1).forEach(function (b) {
      const e = seen[Number(b)];
      assert.ok(e.peaks <= 1, chapter + ': the core flashes ' + e.peaks + ' times in beat ' + b);
      if (chapter !== 'breakdown') assert.ok(e.hi - e.lo > 0.08 * e.hi, chapter + ': the core moves on the kick, ' + e.lo.toFixed(2) + '..' + e.hi.toFixed(2));
    });
  });
});

test('its beat patterns are the music\'s: a scene that came in at another moment shows the same beat', function () {
  const names = ['uBeatM', 'uChase', 'uBeatN', 'uWave', 'uGlint', 'uPulse'];
  const at = function (enterAt: number): number[] {
    let out: number[] = [];
    tell([{ chapter: 'groove', beats: 40.5 - enterAt }], 125, function (m, a) {
      if (a.beatPos < 39.99 || out.length) return;
      out = names.reduce(function (all: number[], n) { const v = u(m, n); return all.concat(typeof v === 'number' ? [v] : v.toArray()); }, [a.beatPos]);
    }, enterAt);
    return out;
  };
  const a = at(0), b = at(12.5);   // 12.5 beats: a whole number of frames at 125 BPM, so both see the same moment
  assert.equal(a.length, b.length);
  a.forEach(function (v, i) { assert.ok(Math.abs(v - b[i]) < 1e-6, 'value ' + i + ': ' + v + ' and ' + b[i]); });
});

test('a chapter held for four minutes stays whole and keeps moving, and the camera stays inside the shaft while there is one', function () {
  (['breakdown', 'outro', 'peak'] as Chapter[]).forEach(function (chapter) {
    let still = 0, worst = 0;
    let last: number[] | null = null;
    tell([{ chapter, beats: 560, p: 1, drops: 1 }], 140, function (m, _a, _s, k) {
      const c = m.camera.position;
      if (!(u(m, 'uApart') > 0)) worst = Math.max(worst, Math.hypot(c.x, c.y));   // (come apart: another test below)
      if (k % 120 !== 0) return;
      snap(m).forEach(function (n, i) { assert.ok(Number.isFinite(n), chapter + ': value ' + i + ' at frame ' + k); });
      const moves = [u(m, 'uZm') as number, u(m, 'uFlow') as number, c.x, c.y];
      const was = last;
      if (was && moves.every(function (n, i) { return Math.abs(n - was[i]) < 1e-3; })) still++;
      last = moves;
    });
    assert.equal(still, 0, chapter + ': it never stands still');
    assert.ok(worst < 4.45, chapter + ': the camera keeps clear of the blocks (they reach in to 4.67): ' + worst.toFixed(2));
  });
});

test('the held breath before a drop comes only when the drop is known, in its last beat', function () {
  const at = function (toDrop: number | null, chapter: Chapter): { grip: number; panel: number } {
    const m = make(), clk = new Clock(138);
    const s = Object.assign({}, STORY_AT_REST, { chapter, p: 0.95, beatsIn: 30, toDrop }) as Story;
    m.update(Object.assign(frame(heard(clk.step(0, false), chapter, 0.95), 0, null), { story: s }));
    return { grip: u(m, 'uGrip'), panel: u(m, 'uGrid').w };
  };
  const open = at(null, 'build');
  assert.equal(open.grip, 0, 'no drop known: no breath');
  assert.equal(at(1, 'build').grip, 0, 'a beat before: not yet');
  assert.ok(at(0.2, 'build').grip > 0.99 && at(0.2, 'build').panel < 0.15 * open.panel, 'in the last half beat: dark');
  assert.equal(at(0.2, 'breakdown').grip, 0, 'only a build holds its breath');
});

test('an angle that wraps shows nothing: the gimbals, the spin and the torch pass their wraps without a jump', function () {
  const story = Object.assign({}, STORY_AT_REST, { chapter: 'peak', p: 0.5, beatsIn: 40, drops: 1 }) as Story;
  const turns = Math.PI * 2;
  [{ field: 'gimbal', wrap: turns * 100 }, { field: 'aim', wrap: turns * 100 }, { field: 'orbit', wrap: turns }, { field: 'spin', wrap: turns }, { field: 'turnA', wrap: turns }].forEach(function (c) {
    const m = make(), clk = new Clock(138);
    const go = function (k: number): number[] {
      m.update(Object.assign(frame(clk.step(1 / 60, false), k, null), { story }));
      const out: number[] = m.camera.position.toArray().concat(u(m, 'uTorch').toArray());
      (u(m, 'uGimM') as THREE.Matrix4[]).forEach(function (e, i) {
        // a point of each ring, its own turn included
        const a = (u(m, 'uGimA') as THREE.Vector3).getComponent(i);
        out.push.apply(out, new THREE.Vector3(Math.cos(a), Math.sin(a), 0).applyMatrix4(e).toArray());
      });
      const spin = u(m, 'uSpin') as number, turn = u(m, 'uTurn').x as number;
      return out.concat([Math.cos(spin), Math.sin(spin), Math.cos(turn), Math.sin(turn)]);
    };
    for (let k = 0; k < 90; k++) go(k);
    const it = m as unknown as { [f: string]: number };
    it[c.field] = c.wrap - 1e-4;
    let last = go(90), wrapped = false;
    for (let k = 91; k < 110; k++) {
      const v = go(k);
      if (it[c.field] < c.wrap / 2) wrapped = true;
      v.forEach(function (n, i) { assert.ok(Math.abs(n - last[i]) < 0.25, c.field + ': value ' + i + ' jumps from ' + last[i] + ' to ' + n); });
      last = v;
    }
    if (c.field !== 'orbit' && c.field !== 'spin') assert.ok(wrapped, c.field + ' went over its wrap');
  });
  // in the shaders the shaft's spin is only ever an angle on its own: a share of it would jump as it wraps
  shaders().forEach(function (src) { assert.ok(!/u(Spin|Turn(\.[xy])?|RingRot)\s*[*\/]|[*\/]\s*u(Spin|Turn|RingRot)\b/.test(src), 'no share of a wrapped angle'); });
});
/** Every shader of the scene. */
function shaders(): string[] {
  const out: string[] = [];
  make().scene.traverse(function (o) {
    const mats = (o as THREE.Mesh).material;
    (Array.isArray(mats) ? mats : mats ? [mats] : []).forEach(function (x) { out.push((x as THREE.ShaderMaterial).vertexShader, (x as THREE.ShaderMaterial).fragmentShader); });
  });
  return out;
}

test('the drop hits at full strength at once, though the sound\'s intensity is still low', function () {
  const parts: Part[] = [{ chapter: 'breakdown', beats: 24 }, { chapter: 'build', beats: 16 }, { chapter: 'drop', beats: 8 }];
  let seen = 0;
  tell(parts, 138, function (m, a, s) {
    if (s.chapter !== 'drop') return;
    seen++;
    assert.ok(u(m, 'uLive') >= 0.95, 'at ' + s.beatsIn.toFixed(2));
    if (a.beatPhase < 0.1 && s.beatsIn > 0.5) assert.ok(u(m, 'uWave').y > 0.6, 'the wave of light at ' + s.beatsIn.toFixed(2) + ': ' + u(m, 'uWave').y);
  }, 0.37, 0.15);
  assert.ok(seen > 100);
});

test('no ring crosses the logo as it comes out of the core, and the thrown rings are out of sight when they turn back', function () {
  tell([{ chapter: 'build', beats: 16 }, { chapter: 'drop', beats: 6 }], 138, function (m, _a, s) {
    if (s.chapter !== 'drop') return;
    const R = u(m, 'uGimR') as THREE.Vector3;
    if (Math.abs(s.beatsIn - 0.7) < 0.03) assert.ok(Math.min(R.x, R.y, R.z) > 13, 'behind the wall (8.6) as they turn: ' + R.toArray());
    if (s.beatsIn > 5) assert.ok(Math.max(R.x, R.y, R.z) < 7, 'round the logo again: ' + R.toArray());
  });
});

/** How many of the points round the three gimbals stand before the giant logo's letters, of how many. */
function gimbalsOver(m: Machine): { over: number; points: number } {
  const logo = m.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0];
  const inv = logo.matrixWorld.clone().invert(), eye = m.camera.position.clone().applyMatrix4(inv);
  let over = 0, points = 0;
  for (let g = 0; g < 3; g++) for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2, R = (u(m, 'uGimR') as THREE.Vector3).getComponent(g);
    const p = new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0).applyMatrix4(u(m, 'uGimM')[g]).applyMatrix4(inv);
    points++;
    if (p.z <= 0.3 || p.z >= eye.z - 0.1) continue;   // behind the letters, or behind us
    const t = eye.z / (eye.z - p.z), x = eye.x + (p.x - eye.x) * t, y = eye.y + (p.y - eye.y) * t;   // where it stands on the logo's plane
    if (Math.abs(x) < 5 && Math.abs(y) < 1) over++;
  }
  return { over, points };
}

test('no hoop passes in front of the giant logo\'s letters, in any look and any stretch', function () {
  let over = 0, points = 0;
  const worst: { [k: string]: number } = {};
  tell([{ chapter: 'drop', beats: 16 }, { chapter: 'peak', beats: 280 }, { chapter: 'outro', beats: 64 }], 138, function (m, _a, s, k) {
    if (k % 6 !== 0 || (s.chapter === 'drop' && s.beatsIn < 0.7)) return;
    const g = gimbalsOver(m);
    over += g.over; points += g.points;
    if (g.over) { const w = s.chapter + ' ' + Math.floor(s.beatsIn / 16) * 16; worst[w] = (worst[w] || 0) + g.over; }
  });
  assert.ok(over / points < 0.002, 'over the letters: ' + (100 * over / points).toFixed(2) + '% ' + JSON.stringify(worst));
});

// ---- What a night does to a scene: loops, wraps, jumps, a return ------------------------------------------------

/** A Machine driven frame by frame with a story and a beat of the test's own making (a deck can loop and jump). */
function drive(frames: Array<{ s: Partial<Story>; dt?: number }>, bpm: number, see: (m: Machine, k: number, a: AudioFrame) => void, m = make(), clk = new Clock(bpm)): Machine {
  frames.forEach(function (f, k) {
    const s = Object.assign({}, STORY_AT_REST, { source: 'decks' }, f.s) as Story;
    const a = heard(clk.step(f.dt === undefined ? DT : f.dt, s.chapter === 'breakdown'), s.chapter, s.p);
    m.update(Object.assign(frame(a, k, null), { story: s }));
    see(m, k, a);
  });
  return m;
}
/** The frames of `beats` of a chapter from `from`, each a sixtieth of a second: its length and the drop ahead known. */
function stretch(chapter: Chapter, len: number, from: number, beats: number, bpm: number, before: Chapter | null, drops = 0): Array<{ s: Partial<Story> }> {
  const out: Array<{ s: Partial<Story> }> = [], per = DT * bpm / 60;
  for (let b = from, k = 0; b < from + beats - 1e-9; b += per, k++) {
    out.push({ s: { chapter, p: Math.min(1, b / len), beatsIn: b, beatsLeft: Math.max(0, len - b), toDrop: chapter === 'build' ? Math.max(0, len - b) : null, drops, entered: k === 0 && before !== null && before !== chapter, from: before } });
  }
  return out;
}

test('a DJ loops the last 2 beats of the build eight times: what has come on stays on, nothing turns back or piles up', function () {
  let frames = stretch('breakdown', 32, 0, 32, 138, 'groove').concat(stretch('build', 32, 0, 32, 138, 'breakdown'));
  const n = frames.length;
  for (let i = 0; i < 8; i++) frames = frames.concat(stretch('build', 32, 30, 2, 138, 'build'));
  let grid = -1, turn = NaN, top = 0;
  drive(frames, 138, function (m, k) {
    const g = u(m, 'uGrid').x as number, t = u(m, 'uTurn').x as number;
    if (k >= n) {
      assert.ok(g >= grid - 1e-9, 'the grid goes back at frame ' + k + ': ' + grid + ' to ' + g);
      let d = t - turn; if (d < -Math.PI) d += 2 * Math.PI;
      assert.ok(d >= -1e-9, 'the rings turn back at frame ' + k + ': ' + d);
      top = Math.max(top, u(m, 'uCoreI') as number);
    }
    grid = g; turn = t;
    snap(m).forEach(function (v, i) { assert.ok(Number.isFinite(v), 'value ' + i + ' at frame ' + k); });
  });
  assert.ok(top < 3, 'the core does not pile up: ' + top);
});

test('a loop of half a beat over the last beat, or over the drop\'s first beat, is no strobe', function () {
  // inside the held breath: the light may fall and rise at most once a beat
  let frames = stretch('build', 32, 20, 11, 138, 'breakdown');
  const n = frames.length;
  for (let i = 0; i < 16; i++) frames = frames.concat(stretch('build', 32, 31.1, 0.5, 138, 'build'));
  let turns = 0, up = false, last = NaN;
  drive(frames, 138, function (m, k) {
    const v = u(m, 'uGrip') as number;
    if (k > n + 20) { if (v > last + 0.2 && !up) { up = true; turns++; } if (v < last - 0.2) up = false; }
    last = v;
  });
  assert.ok(turns <= 8, 'the dark comes ' + turns + ' times in 8 beats');
  // over the hit itself: half of it the build, half of it the drop, sixteen times
  frames = stretch('build', 32, 24, 7.75, 138, 'breakdown');
  for (let i = 0; i < 16; i++) frames = frames.concat(stretch('drop', 16, 0, 0.25, 138, 'build', 1), stretch('build', 32, 31.75, 0.25, 138, 'drop'));
  let hits = 0; last = 1;
  drive(frames, 138, function (m) { const v = u(m, 'uBurst') as number; if (v > 0.8 && last <= 0.8) hits++; last = v; });
  assert.ok(hits >= 1 && hits <= 9, 'hits in 8 beats: ' + hits);
});

test('a drop taken back inside its first beat: the thrown rings run out and come home, they never jump', function () {
  const frames = stretch('build', 32, 20, 12, 138, 'breakdown').concat(stretch('drop', 16, 0, 0.4, 138, 'build', 1), stretch('breakdown', 64, 10, 24, 138, 'drop'));
  let last: number[] | null = null;
  drive(frames, 138, function (m, k) {
    const R = (u(m, 'uGimR') as THREE.Vector3).toArray();
    if (last) R.forEach(function (r, i) { assert.ok(Math.abs(r - last![i]) < 1.7, 'ring ' + i + ' at frame ' + k + ': ' + last![i].toFixed(2) + ' to ' + r.toFixed(2)); });
    last = R;
  });
  assert.ok(Math.max.apply(null, last!) < 3.2, 'home round the core: ' + last);
});

test('the block adrift: a long breakdown has one that covers the core; it drifts, and it comes and goes out of the frame only', function () {
  let covered = 0, nearest = 99, seen = 0;
  // where its eight corners stand on the screen: true when any of it can be seen
  const inFrame = function (m: Machine): boolean {
    const M4 = u(m, 'uHulkM') as THREE.Matrix4;
    m.camera.updateMatrixWorld();
    let l = 9, r = -9, b = 9, t = -9, front = false;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? 0.95 : -0.95, i & 2 ? 1.35 : -1.75, i & 4 ? 0.9 : -0.9).applyMatrix4(M4);
      const z = v.clone().applyMatrix4(m.camera.matrixWorldInverse).z;
      if (z > -0.1) continue;
      front = true;
      v.project(m.camera);
      l = Math.min(l, v.x); r = Math.max(r, v.x); b = Math.min(b, v.y); t = Math.max(t, v.y);
    }
    return front && l < 1 && r > -1 && b < 1 && t > -1;
  };
  const ways: Array<{ name: string; frames: Array<{ s: Partial<Story> }> }> = [
    { name: 'a long one', frames: stretch('breakdown', 200, 0, 200, 145, 'peak') },
    { name: 'the build comes while it crosses', frames: stretch('breakdown', 48, 0, 48, 145, 'groove').concat(stretch('build', 32, 0, 32, 145, 'breakdown')) },
    { name: 'the DJ loops 4 beats while it crosses', frames: [0, 1, 2, 3, 4, 5].reduce(function (all, _x) { return all.concat(stretch('breakdown', 120, 40, 4, 145, 'breakdown')); }, stretch('breakdown', 120, 0, 44, 145, 'groove')).concat(stretch('breakdown', 120, 44, 60, 145, 'breakdown')) },
    { name: 'a cue into the middle of a breakdown', frames: stretch('groove', 64, 0, 8, 145, 'intro').concat(stretch('breakdown', 120, 50, 60, 145, 'groove')) },
  ];
  ways.forEach(function (w) {
    let was = false, last: THREE.Vector3 | null = null, lastIn = false, ch: unknown = null;
    drive(w.frames, 145, function (m, k) {
      const hulk = m.scene.children[1], now = hulk.visible;
      const at = new THREE.Vector3().setFromMatrixPosition(u(m, 'uHulkM')), eye = m.camera.position;
      const inside = now && inFrame(m);
      if (now && !was) assert.ok(!inside, w.name + ': it comes in from outside the frame (frame ' + k + ')');
      if (!now && was) assert.ok(!lastIn, w.name + ': it has left the frame before it is gone (frame ' + k + ')');
      if (now) {
        seen++;
        nearest = Math.min(nearest, at.distanceTo(eye));
        if (at.clone().sub(eye).normalize().dot((u(m, 'uCoreP') as THREE.Vector3).clone().sub(eye).normalize()) > 0.985) covered++;
        if (last && was) assert.ok(at.distanceTo(last) < 0.9, w.name + ': it drifts, it does not jump: ' + at.distanceTo(last).toFixed(2) + ' at frame ' + k);
      }
      was = now; last = at; lastIn = inside; ch = w.frames[k].s.chapter;
    });
    void ch;
  });
  assert.ok(seen > 1000 && covered > 240, 'it covers the core for seconds: ' + covered + ' of ' + seen + ' frames');
  assert.ok(nearest > 2.7, 'clear of the camera (its own reach is 1.9): ' + nearest.toFixed(2));
  drive(stretch('breakdown', ADRIFT.FIRST - 2, 0, ADRIFT.FIRST - 2, 145, 'groove'), 145, function (m) { assert.equal(m.scene.children[1].visible, false, 'a short breakdown has none'); });
});

test('nothing in the shaders jumps where a scroll or a clock wraps', function () {
  const src = shaders().join('\n');
  // everything that scrolls with the shaft repeats a whole number of times in the lap that uZm wraps at
  const scrolls = src.match(/mod\([^;]*uZm[^;]*?,\s*(SLEN|[\d.]+)\s*\)/g) || [];
  assert.ok(scrolls.length >= 4, 'the scrolls were found: ' + scrolls.length);
  scrolls.forEach(function (c) {
    const per = /,\s*(SLEN|[\d.]+)\s*\)$/.exec(c)![1];
    if (per !== 'SLEN') assert.equal(64 % Number(per), 0, 'a lap is not a whole number of ' + c);
  });
  // the dice that are thrown per beat repeat a whole number of times in the count that wraps
  const dice = src.match(/mod\((uBeatN - back|bn), ([\d.]+)\)/g) || [];
  assert.ok(dice.length >= 4);
  dice.forEach(function (c) { assert.equal(4072 % Number(/, ([\d.]+)\)$/.exec(c)![1]), 0, c); });
  assert.ok(/mod\(floor\(cyc\), 256\.0\)/.test(src), 'the vents\' turns repeat with the beat clock');
  // the core's clock has no period to wrap at: it turns round
  const m = make(), it = m as unknown as { flow: number };
  const story = { chapter: 'peak' as Chapter, p: 0.5, beatsIn: 40, drops: 1, from: 'drop' as Chapter };
  [2047.9, 4095.9].forEach(function (at) {
    let last = NaN;
    drive(Array.from({ length: 30 }, function () { return { s: story }; }), 138, function (mm, k) {
      if (k === 2) { it.flow = at; last = NaN; return; }
      const v = u(mm, 'uFlow') as number;
      if (last === last) assert.ok(Math.abs(v - last) < 0.2, 'the core\'s clock at ' + at + ': ' + last + ' to ' + v);
      last = v;
    }, m);
  });
});

test('shown again without enter(), it is the scene a fresh one is', function () {
  const keep = ['uSpin', 'uTurn', 'uZm', 'uZb', 'uRingRot', 'uFlow', 'uGimM', 'uGimA', 'uTorch', 'uHulkM', 'uHulkInv', 'uCamWorld', 'uProjInv', 'uLogoInv', 'uCoreL', 'uTwistDir', 'uWave', 'uSurge', 'uTime', 'uTravel'];   // what runs free of the story
  (['intro', 'groove', 'breakdown', 'build', 'outro'] as Chapter[]).forEach(function (chapter) {
    const first = [{ s: { chapter, p: 0.3, beatsIn: 9, entered: true, from: null, toDrop: chapter === 'build' ? 20 : null } }];
    const values = function (m: Machine): { [n: string]: number[] } {
      const out: { [n: string]: number[] } = {};
      Object.keys(uniformsOf(m)).forEach(function (n) {
        const v = u(m, n);
        if (keep.indexOf(n) < 0) out[n] = typeof v === 'number' ? [v] : v && typeof v.toArray === 'function' ? v.toArray() : [];
      });
      return out;
    };
    let fresh: { [n: string]: number[] } = {};
    drive(first, 138, function (m) { fresh = values(m); });
    // the same frame to one that was last seen in the middle of a drop, with its breath held and its rings thrown
    const old = make();
    drive(stretch('build', 32, 28, 4, 138, 'breakdown').concat(stretch('drop', 16, 0, 0.5, 138, 'build', 1)), 138, function () { /* it was on */ }, old);
    drive(first, 138, function (m) {
      const got = values(m);
      Object.keys(fresh).forEach(function (n) { fresh[n].forEach(function (v, i) { assert.ok(Math.abs(v - got[n][i]) < 1e-6, chapter + ': ' + n + '[' + i + '] is ' + got[n][i] + ', a fresh one has ' + v); }); });
    }, old);
  });
});

test('between two chapters every value stays between what the two of them set', function () {
  CHAPTERS.forEach(function (from) {
    CHAPTERS.forEach(function (to) {
      if (from === to) return;
      const A = stateOf(Object.assign({}, STORY_AT_REST, { chapter: from, p: 0.5, drops: 1 })) as State & { [n: string]: number };
      const B = stateOf(Object.assign({}, STORY_AT_REST, { chapter: to, p: 0.5, drops: 1 })) as State & { [n: string]: number };
      const one = function (chapter: Chapter, before: Chapter, k: number): { s: Partial<Story> } { return { s: { chapter, p: 0.5, beatsIn: 1 + k * 0.03, drops: 1, entered: k === 0, from: before } }; };
      const frames = Array.from({ length: 400 }, function (_x, k) { return one(from, to, k); }).concat(Array.from({ length: 200 }, function (_x, k) { return one(to, from, k); }));
      drive(frames, 138, function (m, k) {
        if (k < 400) return;
        const s = (m as unknown as { s: { [n: string]: number } }).s;
        Object.keys(A).forEach(function (n) {
          assert.ok(s[n] >= Math.min(A[n], B[n]) - 0.02 && s[n] <= Math.max(A[n], B[n]) + 0.02, from + ' to ' + to + ': ' + n + ' is ' + s[n] + ', outside ' + A[n] + '..' + B[n]);
        });
      });
    });
  });
});

test('no pass can make a NaN of equal edges: every width taken from a derivative has a floor', function () {
  shaders().forEach(function (src) {
    (src.match(/(float|vec2) (w|cw|ww) = [^;]*fwidth\([^;]*;/g) || []).forEach(function (line) { assert.ok(/1e-\d/.test(line), line); });
  });
});

// ---- Nothing switches in one frame where there is a measure to fade it by; every part reads its own place --------

/** A shader's text as the compiler sees it with these names defined (#ifdef, #else, #endif). */
function resolved(src: string, defs: string[]): string {
  const keep: boolean[] = [];
  return src.split('\n').filter(function (line) {
    const m = /^#(ifdef|else|endif)\s*(\w*)/.exec(line);
    if (!m) return keep.every(function (k) { return k; });
    if (m[1] === 'ifdef') keep.push(defs.indexOf(m[2]) >= 0);
    else if (m[1] === 'else') keep.push(!keep.pop());
    else keep.pop();
    return false;
  }).join('\n');
}
function mainOf(src: string): string { return src.slice(src.lastIndexOf('void main()')); }
function vertexOf(m: Machine, child: number): string { return ((m.scene.children[child] as THREE.Mesh).material as THREE.ShaderMaterial).vertexShader; }

test('every light of the sparks and the arcs goes with the measure that fades them, and no gliding value meets a hard edge', function () {
  const sparks = shaders().filter(function (s) { return /float on = [^;]*uSparks/.test(s); });
  assert.equal(sparks.length, 1, 'the sparks\' shader');
  const lights = (mainOf(sparks[0]).match(/vCol = [^;]*;/g) || []).filter(function (l) { return !/vCol = vec3\(0\.0\);/.test(l); });
  assert.ok(lights.length >= 2);
  lights.forEach(function (l) { assert.ok(/\* on\b/.test(l), 'it ignores the power, the intensity and the sparks\' share: ' + l); });
  shaders().forEach(function (s) {
    // a value that glides, compared with an edge: what hangs on it pops as it passes
    [/step\([^;]*?, uSparks\)/, /step\([^;]*?, uArcs[^)]*\)/, /step\(uLamp\.x/, /uLamp\.x\s*[<>]/].forEach(function (re) { const hit = re.exec(s); assert.ok(!hit, 'a hard edge on a gliding value: ' + (hit && hit[0])); });
  });
});

test('the block adrift is lit from where it is, not from where the shaft\'s first ring has scrolled to', function () {
  const main = mainOf(resolved(vertexOf(make(), 1), ['HULK']));
  // the place its power, its lamp and its breath are worked out for: the last z0 before they are
  const places = main.slice(0, main.indexOf('powerAt(')).match(/\bz0 = [^;]+;/g)!;
  const own = /uHulkM\[3\]\.z/.test(places[places.length - 1]);
  const smooth = function (a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let seen = 0;
  // the shaft's scroll wraps during the crossing for one of these four starts
  [0, 8, 16, 24].forEach(function (from) {
    let last = NaN;
    const m = make();
    drive(stretch('breakdown', 200, 0, 90, 145, 'groove'), 145, function (mm, k) {
      if (k === 2) (mm as unknown as { dist: number }).dist = from;
      if (!mm.scene.children[1].visible) { last = NaN; return; }
      const z = own ? (u(mm, 'uHulkM') as THREE.Matrix4).elements[14] : -(((-(u(mm, 'uZm') as number)) % 64 + 64) % 64);
      const lamp = 1 - 0.7 * smooth(-6, -2.5, z);   // lampAt's share by depth
      seen++;
      if (last === last) assert.ok(Math.abs(lamp / last - 1) < 0.12, 'its lamp goes from ' + last.toFixed(2) + ' to ' + lamp.toFixed(2) + ' in one frame (' + k + ')');
      last = lamp;
    }, m);
  });
  assert.ok(seen > 2000);
  const dead = main.indexOf('gr = 0.0;');
  assert.ok(dead > 0 && dead < main.indexOf('vPow = '), 'it has no grid of its own: set before its lights are worked out');
});

test('no change of chapter between two beats switches anything seen in one frame (a drop alone may)', function () {
  const plate = function (m: Machine): number {
    const p = m.scene.children.filter(function (o) { const g = (o as THREE.Mesh).geometry as THREE.PlaneGeometry; return g && g.type === 'PlaneGeometry' && g.parameters.width > 5; })[0];
    return p.visible ? p.scale.y : 0;
  };
  /** What the audience sees of it, by name: [value, how much of it may change in one frame]. */
  const watch = function (m: Machine): { [n: string]: [number, number] } {
    const out: { [n: string]: [number, number] } = { fov: [m.camera.fov, 1], plate: [plate(m), 0.13], x: [m.camera.position.x, 0.15], y: [m.camera.position.y, 0.15], z: [m.camera.position.z, 0.35] };   // (z: a twentieth of its way between the shaft and the core)
    [['uCoreI', 0.15], ['uHeat', 0.13], ['uLive', 0.13], ['uPulse', 0.13], ['uOver', 0.13], ['uOpen', 0.13], ['uMetal', 0.13], ['uSparks', 0.13], ['uArcs', 0.13], ['uGrip', 0.13], ['uHubZ', 0.25]].forEach(function (e) { out[e[0]] = [u(m, e[0] as string) as number, e[1] as number]; });
    const logo = m.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0];
    out['the star'] = [(u(m, 'uStar') as THREE.Vector2).x, 0.2]; out['the shaft apart'] = [u(m, 'uApart'), 0.06]; out['the split'] = [m.split, 0.06]; out['the logo'] = [logo.scale.x, 0.06];
    ['uFrost', 'uClimb'].forEach(function (n) { if (uniformsOf(m)[n]) out[n] = [u(m, n) as number, 0.13]; });
    ['uGrid', 'uLamp', 'uAir', 'uLogoK', 'uTorch'].forEach(function (n) { (u(m, n).toArray() as number[]).forEach(function (v, i) { out[n + '[' + i + ']'] = [v, n === 'uGrid' && i === 1 ? 0.2 : 0.13]; }); });
    out['the wave'] = [u(m, 'uWave').y, 0.13]; out['the shock'] = [u(m, 'uShock').y, 0.13]; out['loose parts'] = [u(m, 'uLoose').x, 0.13];
    (u(m, 'uGimR').toArray() as number[]).forEach(function (v, i) { out['ring ' + i] = [v, 0.45]; });
    return out;
  };
  const faults: string[] = [];
  // every chapter from its beginning, and the two places a long peak goes to (a cue can land in them, and leave from them)
  const spots: Array<{ ch: Chapter; at: number }> = CHAPTERS.map(function (ch) { return { ch, at: 0 }; }).concat([{ ch: 'peak', at: 88 }, { ch: 'peak', at: 150 }]);
  spots.forEach(function (A) {
    spots.forEach(function (B) {
      if (A === B || B.ch === 'drop') return;
      const from = A.ch, to = B.ch;
      const m = make(), clk = new Clock(120), per = DT * 2;
      let last: { [n: string]: [number, number] } = {};
      for (let k = 0; k < 304 + 40; k++) {
        const now = k < 304, ch = now ? from : to, a = clk.step(DT, ch === 'breakdown');
        a.intensity = 0.3;   // quiet, and the same on both sides: only the chapter changes
        const beatsIn = now ? 2 + A.at + k * per : B.at + (k - 304) * per;
        const s: Story = { chapter: ch, p: now ? 0.97 : 0.03, beatsIn, beatsLeft: null, toDrop: from === 'build' && now ? 0.4 : null, drops: 1, vocal: 0, source: 'microphone', entered: k === 0 || (k === 304 && from !== to), from: k < 304 ? null : from };
        m.update(Object.assign(frame(a, 0, null), { story: s }));
        const seen = watch(m);
        // the first frames of the new chapter lie between two beats (the change is at 10.5)
        if (k >= 304 && k < 316) Object.keys(seen).forEach(function (n) {
          const d = Math.abs(seen[n][0] - last[n][0]);
          if (d > seen[n][1]) faults.push(from + ' ' + A.at + ' to ' + to + ' ' + B.at + ', frame ' + (k - 304) + ': ' + n + ' ' + last[n][0].toFixed(2) + ' to ' + seen[n][0].toFixed(2));
        });
        last = seen;
      }
    });
  });
  assert.deepEqual(faults.slice(0, 10), [], faults.length + ' switches');
});

test('the plate behind the small logo opens and shuts, it does not switch what is behind it on and off', function () {
  const m = make(), clk = new Clock(138);
  const mesh = m.scene.children.filter(function (o) { const g = (o as THREE.Mesh).geometry as THREE.PlaneGeometry; return g && g.type === 'PlaneGeometry' && g.parameters.width > 5; })[0] as THREE.Mesh;
  const writes: { [v: string]: boolean } = {};
  let last = NaN;
  for (let k = 0; k < 500; k++) {
    const ch: Chapter = k < 120 ? 'peak' : 'groove';
    m.update(Object.assign(frame(clk.step(DT, false), 0, null), { story: { chapter: ch, p: 0.5, beatsIn: 20 + k * 0.03, beatsLeft: null, toDrop: null, drops: 1, vocal: 0, source: 'microphone', entered: k === 0 || k === 120, from: k < 120 ? null : 'peak' } as Story }));
    const h = mesh.visible ? mesh.scale.y : 0;
    if (last === last) assert.ok(Math.abs(h - last) < 0.12, 'its height at frame ' + k + ': ' + last + ' to ' + h);
    last = h;
    writes[String((mesh.material as THREE.ShaderMaterial).depthWrite)] = true;
  }
  assert.deepEqual(Object.keys(writes), ['true'], 'solid whenever it is there');
  assert.ok(last > 0.5, 'shut again behind the small logo');
});

test('the drop\'s shock hands over to the bar\'s on a bar line, wherever in a bar the drop began', function () {
  // a drop on the bar line, a little after it (a late map, a beat clock pulled forward), and in the middle of a bar
  [0, 0.05, 0.1, 0.2, 0.5, 1.3, 2.5, 3.9].forEach(function (late) {
    const m = make(), clk = new Clock(138);
    clk.beatPos = 8 + late;
    let last = NaN, most = 0, bars = 0;
    drive(stretch('drop', 16, 0, 16, 138, 'build', 1).concat(stretch('peak', 64, 0, 8, 138, 'drop', 1)), 138, function (mm, k) {
      const v = u(mm, 'uShock').y as number, b = k * DT * 138 / 60;
      if (b > 7 && b < 12) most = Math.max(most, Math.abs(v - last));
      if (b > 12 && v > 0.1 && last <= 0.1) bars++;
      last = v;
    }, m, clk);
    assert.ok(most < 0.13, 'a drop ' + late + ' beats into its bar: the shock steps by ' + most.toFixed(3) + ' in one frame');
    assert.ok(bars >= 2, 'and every bar after it has its own: ' + bars);
  });
});

// ---- A long chapter goes somewhere ------------------------------------------------------------------------------

/** What the audience can tell the time by: the core's half height on screen, the frost, the heat's front, the core's heat. */
function mark(m: Machine): { core: number; frost: number; climb: number; heat: number } {
  const cam = m.camera, d = cam.position.z - (u(m, 'uCoreP') as THREE.Vector3).z;
  return { core: 1.55 / (d * Math.tan(cam.fov * Math.PI / 360)), frost: u(m, 'uFrost'), climb: u(m, 'uClimb'), heat: u(m, 'uHeat') };
}

test('early, middle and late in a long breakdown and a long groove are three different places', function () {
  const at = function (chapter: Chapter, len: number, before: Chapter): Array<ReturnType<typeof mark>> {
    const out: Array<ReturnType<typeof mark>> = [], want = [0.08, 0.5, 0.94];
    drive(stretch(chapter, len, 0, len, 145, before), 145, function (m, k) { if (out.length < 3 && k * DT * 145 / 60 >= want[out.length] * len) out.push(mark(m)); });
    return out;
  };
  const b = at('breakdown', 200, 'groove');
  assert.ok(b[1].core > 1.15 * b[0].core && b[2].core > 1.5 * b[1].core && b[2].core > 0.45, 'the core comes nearer: ' + b.map(function (x) { return x.core.toFixed(2); }));
  assert.ok(b[0].frost < 0.1 && b[1].frost > 0.3 && b[1].frost < 0.8 && b[2].frost > 0.9, 'the frost grows: ' + b.map(function (x) { return x.frost.toFixed(2); }));
  const g = at('groove', 132, 'intro');
  assert.ok(g[0].climb < 0.15 && g[1].climb > 0.35 && g[1].climb < 0.65 && g[2].climb > 0.85, 'the heat climbs: ' + g.map(function (x) { return x.climb.toFixed(2); }));
  assert.ok(g[2].heat > g[0].heat + 0.2, 'and the core with it');
});

test('a loop of 4 beats in the middle of a long chapter does not take us back up, nor the frost, nor the heat', function () {
  ([['breakdown', 'groove', 200], ['groove', 'intro', 132]] as Array<[Chapter, Chapter, number]>).forEach(function (c) {
    let frames = stretch(c[0], c[2], 0, 100, 145, c[1]);
    const n = frames.length;
    for (let i = 0; i < 8; i++) frames = frames.concat(stretch(c[0], c[2], 96, 4, 145, c[0]));
    let last: ReturnType<typeof mark> & { dive: number } | null = null;
    drive(frames, 145, function (m, k) {
      const now = Object.assign(mark(m), { dive: (m as unknown as { dive: number }).dive });
      if (k >= n) {
        assert.ok(now.frost >= last!.frost - 1e-9, 'the frost at frame ' + k);
        assert.ok(now.climb >= last!.climb - 1e-9, 'the heat at frame ' + k);
        // (it may wait above the core while the block crosses: never by more than a breath a frame)
        assert.ok(now.dive >= last!.dive - 1e-3, 'the way down at frame ' + k + ': ' + last!.dive + ' to ' + now.dive);
      }
      last = now;
    });
  });
});

test('a breakdown of 8 beats and one of 240: whole, clear of the hub, and the build takes over without a jump', function () {
  [8, 240].forEach(function (len) {
    let z = NaN, y = NaN, size = NaN;
    const m0 = make();
    const logo = m0.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0];
    drive(stretch('groove', 64, 56, 8, 138, 'intro').concat(stretch('breakdown', len, 0, len, 138, 'groove'), stretch('build', 32, 0, 32, 138, 'breakdown'), stretch('drop', 16, 0, 8, 138, 'build', 1)), 138, function (m, k) {
      snap(m).forEach(function (v, i) { assert.ok(Number.isFinite(v), len + ' beats: value ' + i + ' at frame ' + k); });
      const c = m.camera.position, core = (u(m, 'uCoreP') as THREE.Vector3).z;
      assert.ok(c.z - core > 6.5, len + ' beats: clear of the claws (they reach 2 before the core), ' + (c.z - core).toFixed(2) + ' at frame ' + k);
      assert.ok(c.z - logo.position.z > 3.4, len + ' beats: clear of the logo, ' + (c.z - logo.position.z).toFixed(2) + ' at frame ' + k);
      if (z === z && !(u(m, 'uBurst') > 0.001)) {
        assert.ok(Math.abs(c.z - z) < 0.16, len + ' beats: the camera at frame ' + k + ': ' + z.toFixed(2) + ' to ' + c.z.toFixed(2));
        assert.ok(Math.abs(logo.position.y - y) < 0.05 && Math.abs(logo.scale.x - size) < 0.03, len + ' beats: the logo at frame ' + k);
      }
      z = c.z; y = logo.position.y; size = logo.scale.x;
    }, m0);
    if (len === 240) assert.ok((m0 as unknown as { dive: number }).dive < 0.05, 'back up in the shaft by the drop');
  });
});

test('the block adrift passes between us and the logo, however near we have come', function () {
  let seen = 0;
  [64, 120, 200].forEach(function (len) {
    const m0 = make(), logo = m0.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0];
    drive(stretch('breakdown', len, 0, len, 138, 'groove').concat(stretch('build', 32, 0, 24, 138, 'breakdown')), 138, function (m, k) {
      if (!m.scene.children[1].visible) return;
      const at = new THREE.Vector3().setFromMatrixPosition(u(m, 'uHulkM'));
      if (Math.hypot(at.x, at.y - logo.position.y) > 5) return;   // beside the plate
      seen++;
      assert.ok(at.z - 1.9 > logo.position.z, len + ' beats, frame ' + k + ': the block at ' + at.z.toFixed(2) + ' runs into the logo at ' + logo.position.z.toFixed(2));
    }, m0);
  });
  assert.ok(seen > 300);
});

test('the steam thins out towards the block adrift: no flat sheet of it is cut by the block in a straight line', function () {
  const steam = shaders().filter(function (s) { return /fbm3\(vec3\(vQ/.test(s) && /\* vS\.y;/.test(s); });
  assert.equal(steam.length, 1, 'the steam\'s shader');
  assert.ok(/d \*= smoothstep\([^;]*uHulkInv \* vec4\(vAt, 1\.0\)/.test(mainOf(steam[0])), 'its density goes by the distance to the block');
});

// ---- A long peak goes somewhere: the star, and the shaft come apart ----------------------------------------------

/**
 * Where the shaft's blocks stand, worked out as BLOCK_VS does it (the test below holds its lines to this): each block's
 * middle, how far it reaches, and how far it has gone out to its band (0 in the shaft, 1 in the band).
 */
function blocksOf(m: Machine, time: number): Array<{ at: THREE.Vector3; reach: number; go: number }> {
  const mod = function (a: number, n: number): number { return ((a % n) + n) % n; };
  const smooth = function (x: number): number { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
  const TAU = Math.PI * 2, step = TAU / 16, apart = u(m, 'uApart') as number, zm = u(m, 'uZm') as number, cz = (u(m, 'uCoreP') as THREE.Vector3).z;
  const turn = u(m, 'uTurn') as THREE.Vector2, lean = new THREE.Matrix4(), axis = new THREE.Vector3();
  const out: Array<{ at: THREE.Vector3; reach: number; go: number }> = [];
  for (let r = 0; r < 32; r++) {
    const z0 = -mod(r * 2 - zm, 64), n = r + 32 * ((u(m, 'uZb') as number) - Math.floor((r * 2 - zm) / 64)), rank = Math.floor(-z0 / 2), band = Math.floor(rank * 0.25);
    const go = smooth(apart * 1.5 - 0.5 * Math.min(1, z0 > cz ? (z0 - cz) / (POWER.NEAR - cz) : (cz - z0) / (cz - POWER.FAR)));
    const R = BANDS.OUT - BANDS.STEP * band, big = 1 + (BANDS.SIZE * R - 1) * go;
    const twist = (u(m, 'uTwistDir') as number) * (n * TAU * 78 / 4096 + 2.3 * Math.sin(n * TAU * 40 / 4096));
    const even = mod(twist + step / 2, step) - step / 2 - mod(Math.floor(rank * 0.5), 2) * step * 0.25;
    const over = band > 5.5 ? (u(m, 'uSwing') as THREE.Vector4).x : 0, to = u(m, 'uSwing') as THREE.Vector4, mix = function (a: number, b: number): number { return a + (b - a) * over; };
    const dir = mix(BANDS.AXIS * Math.sin(band * 0.4 + 0.07 * time), to.w);
    lean.makeRotationAxis(axis.set(Math.cos(dir), Math.sin(dir), 0), go * mix(BANDS.LEAN + BANDS.MORE * band + BANDS.SWAY * Math.sin(0.09 * time + band * 0.4), band > 6.5 ? to.y : to.z));
    const rin = 6 + 1.45 * (u(m, 'uOver') as number), rr = rin + (R - rin) * go + 1.3 * big * (1 - 0.65 * go);
    for (let k = 0; k < 16; k++) {
      const a = k * step + twist + (u(m, 'uSpin') as number) + (mod(n, 2) < 0.5 ? turn.x : turn.y) - go * even + (band > 5.5 ? go * (u(m, 'uRoll') as number) : 0);
      const at = new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, 0).applyMatrix4(lean);
      at.z += z0 + (cz - z0) * go;
      out.push({ at, reach: 1.25 * big, go });
    }
  }
  return out;
}
/** The drop and the long peak after it, the page's clock `late` seconds in. */
function longPeak(beats: number, late: number, see: (m: Machine, b: number, k: number, time: number) => void): void {
  const clk = new Clock(145);
  clk.time = late;
  const frames = stretch('drop', 16, 0, 16, 145, 'build', 2).concat(stretch('peak', beats, 0, beats, 145, 'drop', 2));
  drive(frames, 145, function (m, k, a) { if (frames[k].s.chapter === 'peak') see(m, frames[k].s.beatsIn!, k, a.time); }, make(), clk);
}

test('a long peak has three places, each for some phrases, and its first 48 beats are as the drop left them', function () {
  const seen: { [b: number]: { star: number; apart: number; z: number; width: number; split: number } } = {};
  longPeak(208, 0, function (m, b) {
    const star = u(m, 'uStar') as THREE.Vector2, l = logoOnScreen(m);
    if (b <= 48) assert.ok(star.x === 1 && star.y === 0 && u(m, 'uApart') === 0 && m.split === 1, 'nothing of it at beat ' + b);
    assert.ok(l.reach < 1.04 && l.width > 0.4, 'the logo at beat ' + b.toFixed(1) + ': ' + (100 * l.width).toFixed(0) + '% of the frame, reach ' + l.reach.toFixed(2));
    if (!seen[Math.floor(b)]) seen[Math.floor(b)] = { star: star.y, apart: u(m, 'uApart'), z: m.camera.position.z, width: l.width, split: m.split };
  });
  for (let b = 68; b < 111; b++) assert.ok(seen[b].star > 0.95 && seen[b].apart === 0 && seen[b].width > 0.72, 'the star in the shaft at beat ' + b + ': ' + JSON.stringify(seen[b]));
  for (let b = 127; b < 176; b++) assert.ok(seen[b].star > 0.95 && seen[b].apart > 0.95 && seen[b].z > 6, 'out in the open at beat ' + b + ': ' + JSON.stringify(seen[b]));
  assert.ok(seen[112].apart < 0.1 && seen[114].apart > 0.1 && seen[118].apart > 0.5, 'it opens from the phrase line on');
  assert.ok(seen[190].apart > 0.02 && seen[193].apart === 0, 'and is shut on one');
  for (let b = 198; b < 208; b++) assert.ok(Math.abs(seen[b].star - WAY.REST) < 0.05 && seen[b].apart === 0 && seen[b].z < 1 && seen[b].split === 1, 'home again at beat ' + b + ': ' + JSON.stringify(seen[b]));
});

test('the way through a long peak: on the phrases, whole at every beat of ten minutes, without a step anywhere', function () {
  const per = 174 / 60 / 60;
  let last = wayOf(0, 1500), open = 0;
  for (let b = 0; b < 1500; b += per) {
    const w = wayOf(b, 1500), s = stateOf(Object.assign({}, STORY_AT_REST, { chapter: 'peak', p: 1, beatsIn: b, beatsLeft: 1500 - b, drops: 2 })) as State & { [k: string]: number };
    [w.star, w.apart, w.near].forEach(function (v) { assert.ok(v >= 0 && v <= 1, 'at beat ' + b + ': ' + JSON.stringify(w)); });
    assert.ok(w.apart <= WAY.STOP || w.star >= WAY.REST, 'the shaft is apart only round a star');
    assert.ok(Math.abs(w.star - last.star) < 0.01 && Math.abs(w.apart - last.apart) < 0.01 && Math.abs(w.near - last.near) < 0.01, 'a step at beat ' + b);
    Object.keys(s).forEach(function (n) { assert.ok(Number.isFinite(s[n]) && s[n] >= 0 && s[n] <= 2, n + ' at beat ' + b + ': ' + s[n]); });
    if (w.apart > 0.9) open += per;
    last = w;
  }
  assert.ok(open > 300, 'it goes there again and again: ' + open.toFixed(0) + ' beats of 1500');
  [WAY.FIRST, WAY.LAP, WAY.TURN, WAY.APART, WAY.HOME].forEach(function (n) { assert.equal(n % 16, 0, 'a phrase'); });
  assert.deepEqual(wayOf(-3, null), { star: 0, apart: 0, near: 0, swing: 0 });
});

test('the shaft opens only for a chapter that leaves it open for two phrases or more: never by the microphone, which cannot know', function () {
  const most = function (len: number | null, beats: number): number { let v = 0; for (let b = 0; b < beats; b += 0.25) v = Math.max(v, wayOf(b, len).apart); return v; };
  [48, 80, 112, 128, 144, 159].forEach(function (len) { assert.equal(most(len, len), 0, 'a peak of ' + len + ' beats'); });
  assert.equal(most(null, 600), 0, 'from the microphone');
  [160, 176, 208, 336].forEach(function (len) {
    let open = 0;
    for (let b = 0; b < len; b += 0.25) if (wayOf(b, len).apart > 0.9) open += 0.25;
    assert.ok(open >= (len < 176 ? 24 : 40), 'a peak of ' + len + ' beats is open for ' + open);
  });
  // a second time round only when there is room for it too
  for (let b = 192; b < 336; b++) assert.equal(wayOf(b, 336).apart, 0, 'beat ' + b + ' of 336');
});

test('come apart, no block stands before the letters but in the two bands that swing over, and none comes near us, whenever the show began', function () {
  // the lines of the shader that blocksOf() follows
  const main = mainOf(vertexOf(make(), 0)), all = vertexOf(make(), 0), turn = all.slice(all.indexOf('mat3 bandTurn('), all.indexOf('float hash31('));
  ['if (band > 5.5) { dir = mix(dir, uSwing.w, uSwing.x); lean = mix(lean, band > 6.5 ? uSwing.y : uSwing.z, uSwing.x); }', 'sin(band * 0.4 + 0.07 * uTime);', ' * band + ', ' * sin(0.09 * uTime + band * 0.4);', 'turnAbout(vec3(cos(dir), sin(dir), 0.0), go * lean)'].forEach(function (line) { assert.ok(turn.indexOf(line) >= 0, 'the shader has changed, change blocksOf() with it: ' + line); });
  ['mat3 T = bandTurn(band, go);', 'if (band > 5.5) a2 += go * uRoll;', 'float rank = floor(-z0 / SP), band = floor(rank * 0.25);', 'float go = clamp(uApart * 1.5 - 0.5 * awayAt(z0), 0.0, 1.0);', '* band, big = mix(1.0, ',
    'float a2 = ang - go * (mod(twist(n) + PI / PER, TAU / PER) - PI / PER - mod(floor(rank * 0.5), 2.0) * TAU / PER * 0.25);', 'er * (mix(rin, R, go) + lq.y * big * (1.0 - 0.65 * go))',
    'w = T * q + vec3(0.0, 0.0, mix(z0, uCoreP.z, go));'].forEach(function (line) { assert.ok(main.indexOf(line) >= 0, 'the shader has changed, change blocksOf() with it: ' + line); });
  [0, 120, 777, 1300, 2400, 3500].forEach(function (late) {
    let most = 0, near = 99, looked = 0, gap = 99, touch = 99, over = 0, points = 0;
    longPeak(400, late, function (m, b, k, time) {
      if (k % 11 || !(u(m, 'uApart') > 0)) return;
      looked++;
      const g = gimbalsOver(m);
      over += g.over; points += g.points;
      const logo = m.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0];
      const inv = logo.matrixWorld.clone().invert(), eye = m.camera.position.clone().applyMatrix4(inv), covered: { [cell: number]: boolean } = {};
      const all = blocksOf(m, time);
      // settled, the 64 blocks of a band stand side by side, none inside another
      if (b % 192 > 132 && b % 192 < 170) for (let i = 0; i < 512; i += 1) {
        const q = all[i];
        let next = 99;
        all.forEach(function (o, j) { if (j !== i && o.reach === q.reach) next = Math.min(next, o.at.distanceTo(q.at)); });
        gap = Math.min(gap, next / q.reach);
      }
      const swung = (u(m, 'uSwing') as THREE.Vector4).x;
      all.forEach(function (q) {
        near = Math.min(near, q.at.distanceTo(m.camera.position) - q.reach);
        const l = q.at.clone().applyMatrix4(inv);
        // how far it is from the letters themselves (a box in the logo's own frame): a band may not run through their ends
        touch = Math.min(touch, Math.hypot(Math.max(0, Math.abs(l.x) - 5), Math.max(0, Math.abs(l.y) - 1.2), Math.max(0, Math.abs(l.z) - 0.35)) * logo.scale.x - q.reach);
        if (l.z <= 0.3 || l.z >= eye.z - 0.1) return;   // behind the letters, or behind us
        if (swung > 0.001 && q.reach < 1.25 * BANDS.SIZE * (BANDS.OUT - 5.5 * BANDS.STEP)) return;   // one of the two that swing over
        const t = eye.z / (eye.z - l.z), x = eye.x + (l.x - eye.x) * t, y = eye.y + (l.y - eye.y) * t, r = q.reach * t / logo.scale.x;
        for (let i = 0; i < 50; i++) for (let j = 0; j < 12; j++) if (Math.hypot(-4.9 + i * 0.2 - x, -1.1 + j * 0.2 - y) < r) covered[i * 12 + j] = true;
      });
      most = Math.max(most, Object.keys(covered).length / 600);
    });
    assert.ok(looked > 100, 'it was apart');
    assert.ok(most < 0.04, 'the clock at ' + late + ' s: ' + (100 * most).toFixed(1) + '% of the letters covered');
    assert.ok(over / points < 0.002, 'the clock at ' + late + ' s: the gimbals over the letters, ' + (100 * over / points).toFixed(2) + '%');
    assert.ok(touch > 0.1, 'the clock at ' + late + ' s: a block ' + touch.toFixed(2) + ' from the letters');
    assert.ok(near > 2.5, 'the clock at ' + late + ' s: a block ' + near.toFixed(2) + ' from us');
    assert.ok(gap > 1.5 && gap < 1.8, 'the blocks of a band stand evenly (64 round it are 1.68 apart, by their reach): ' + gap.toFixed(2));
  });
});

test('cues into a long peak and out of it, from every chapter and on every half beat: no block that can be seen jumps, and none hits us', function () {
  const spots: Array<{ chapter: Chapter; at: number }> = CHAPTERS.filter(function (c) { return c !== 'drop'; }).map(function (chapter) { return { chapter, at: 6 }; });
  const faults: string[] = [];
  let shown = 0;
  [88, 120, 150, 184].forEach(function (into) {
    spots.forEach(function (o) {
      [0, 0.5].forEach(function (half) {
        // the other chapter, the cue into the peak, and before it has settled (or after) the cue back out
        [3, 9].forEach(function (stay) {
          const part = function (chapter: Chapter, from: number, beats: number, before: Chapter): Array<{ s: Partial<Story> }> { return stretch(chapter, 208, from + half, beats, 145, before, 2); };
          const frames = part(o.chapter, o.at, 4, 'intro').concat(part('peak', into, stay, o.chapter), part(o.chapter, o.at, 8, 'peak'));
          const name = o.chapter + ' to the peak at ' + (into + half) + ' for ' + stay + ' beats and back';
          let last: THREE.Vector3[] = [], z = NaN;
          drive(frames, 145, function (m, k, a) {
            if (k < 60) return;
            const now = blocksOf(m, a.time), eye = m.camera.position.z;
            if (z === z && Math.abs(eye - z) > 0.36) faults.push(name + ': the camera goes ' + (eye - z).toFixed(2) + ' in frame ' + k);
            z = eye;
            const seen = now.map(function (q) { return q.at.clone().project(m.camera); });
            seen.forEach(function (p, i) {
              const q = last[i];
              if (now[i].go > 0 && now[i].at.distanceTo(m.camera.position) - now[i].reach < 1.5) faults.push(name + ': a block at us in frame ' + k);
              if (!q || p.z > 0.9995 || q.z > 0.9995 || p.z < -1 || q.z < -1 || Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(q.x), Math.abs(q.y)) > 1) return;
              shown++;
              if (Math.hypot(p.x - q.x, p.y - q.y) > 0.3) faults.push(name + ': a block jumps ' + Math.hypot(p.x - q.x, p.y - q.y).toFixed(2) + ' of the screen in frame ' + k);
            });
            last = seen;
          });
        });
      });
    });
  });
  assert.ok(shown > 1e5);
  assert.deepEqual(faults.slice(0, 12), [], faults.length + ' faults');
});

// ---- A long peak's end: a show that leaves, a chapter that is over, decks that fall silent -----------------------

/** The frames of `beats` of a peak of `len` beats from `from`, and then `on` beats of it coasting, as a show that is leaving does. */
function leaving(len: number, from: number, beats: number, on: number): Array<{ s: Partial<Story> }> {
  const frames = stretch('peak', len, from, beats, 145, 'drop', 2), clock = new StoryClock(), per = DT * 145 / 60;
  clock.story = Object.assign({}, STORY_AT_REST, { source: 'decks' }, frames[frames.length - 1].s) as Story;
  for (let b = 0; b < on; b += per) frames.push({ s: clock.coast(per) });
  return frames;
}

test('a show that leaves near the end of a peak never opens a shaft that was to stay shut', function () {
  const faults: string[] = [];
  [130, 144, 159, 322, 336, 351].forEach(function (len) {
    [16, 8, 2, 0.5].forEach(function (left) {
      let most = 0;
      drive(leaving(len, len - 40, 40 - left, 32 + left), 145, function (m) { most = Math.max(most, u(m, 'uApart')); });
      if (most > 0) faults.push('a peak of ' + len + ' beats, left ' + left + ' beats before its end: apart ' + most.toFixed(2));
    });
  });
  assert.deepEqual(faults, []);
});

test('a peak that ends while the shaft would be apart has shut it on its last beat: the next chapter begins inside it', function () {
  const faults: string[] = [];
  [160, 168, 176, 184, 191, 208, 368].forEach(function (len) {
    let open = 0, then = -1, z = 0;
    drive(stretch('peak', len, len - 72, 72, 145, 'drop', 2).concat(stretch('breakdown', 64, 0, 1, 145, 'peak', 2)), 145, function (m, k) {
      if (k * DT * 145 / 60 < 72) open = Math.max(open, u(m, 'uApart'));
      else if (then < 0) { then = u(m, 'uApart'); z = m.camera.position.z; }
    });
    if (open < 0.95) faults.push(len + ' beats: it never opened, ' + open.toFixed(2));
    if (then > 0.02 || z > 1) faults.push(len + ' beats: apart ' + then.toFixed(2) + ' on the breakdown\'s first frame, the camera at ' + z.toFixed(1));
  });
  assert.deepEqual(faults, []);
});

test('the decks fall silent while the shaft is apart: it stays so, and shuts on the line it was to shut on', function () {
  const frames = stretch('peak', 208, 100, 100, 145, 'drop', 2);
  frames.forEach(function (f) { if (f.s.beatsIn! > 140) f.s = Object.assign({}, f.s, { beatsLeft: null, source: 'microphone' }); });
  let least = 1, after = 1;
  drive(frames, 145, function (m, k) {
    const b = frames[k].s.beatsIn!;
    if (b > 130 && b < 174) least = Math.min(least, u(m, 'uApart'));
    if (b > 194) after = u(m, 'uApart');
  });
  assert.ok(least > 0.95, 'it shuts in the middle of the phrases: ' + least.toFixed(2));
  assert.equal(after, 0);
});

test('every peak from 100 to 400 beats, left on any beat and run on for 32: the way has no step, opens in no short one, and is shut at the end', function () {
  const faults: string[] = [], per = 0.5, clock = new StoryClock();
  for (let len = 100; len <= 400; len++) {
    const told = function (b: number): Story { return Object.assign({}, STORY_AT_REST, { source: 'decks', chapter: 'peak', beatsIn: b, beatsLeft: Math.max(0, len - b), p: b / len, drops: 2 }) as Story; };
    // played to its end, as the decks tell it
    const known: Array<number | null> = [];
    let whole: number | null = null, most = 0;
    for (let b = 0.3; b < len; b += per) {
      whole = wholeOf(whole, told(b));
      known.push(whole);
      const apart = wayOf(b, whole).apart;
      most = Math.max(most, apart);
      if (Math.abs(wayOf(b + per, whole).apart - apart) > 0.09) faults.push(len + ': a step at beat ' + b);
    }
    const opens = [0, 1].some(function (lap) { return len - WAY.FIRST - lap * WAY.LAP >= WAY.APART + WAY.OPEN; });
    if (opens ? most < 0.95 : most > 0) faults.push(len + ': open to ' + most);
    if (wayOf(len, whole).apart > 1e-6) faults.push(len + ': open at its end, ' + wayOf(len, whole).apart);
    // and left on every beat of it: the story runs on, past the chapter's end with nothing left of it
    for (let k = 1; k < known.length; k += 2) {
      const at = 0.3 + k * per;
      let w = known[k], last = wayOf(at, w).apart;
      clock.story = told(at);
      for (let on = 0; on < 32; on += per) {
        const s = clock.coast(per);
        w = wholeOf(w, s);
        const now = wayOf(s.beatsIn, w).apart;
        if (Math.abs(now - last) > 0.09) faults.push(len + ', left on beat ' + at + ': a step at ' + s.beatsIn);
        if (s.beatsIn > len && now > 0) faults.push(len + ', left on beat ' + at + ': open past its end, at ' + s.beatsIn);
        last = now;
      }
    }
  }
  assert.deepEqual(faults.slice(0, 8), [], faults.length + ' faults');
});

// ---- The logo is a part of the machine: covered, drawn in, and back again -----------------------------------------
const logoOf = function (m: Machine): THREE.Object3D { return m.scene.children.filter(function (o) { return Array.isArray((o as THREE.Mesh).material); })[0]; };
/** What hides the logo: the core (1: it is drawn in), the gimbals (1: they turn round it), the two bands (1: they roll by before it). */
function hides(m: Machine): { core: number; gimbals: number; bands: number } {
  const s = (m as unknown as { s: State }).s;
  return { core: s.into, gimbals: s.gyro, bands: (u(m, 'uSwing') as THREE.Vector4).x };
}
/** From beat `from` of the made-up track on, and after `lead` beats a hot cue onto beat `cue`: a deck, through the page's own deck code. */
function onDeck(from: number, lead: number, cue: number | null, beats: number, each: (m: Machine, s: Story, cued: boolean) => void): void {
  const r = new Rig({ 'A|nobody|167': 'machine' }), c = new Cdj(1), m = make();
  r.send({ t: 'track', deck: 1, analysis: named('A') });
  c.ms = ms(from); c.playing = c.onAir = true; r.cdjs = [c];
  let cued = false, k = 0;
  r.each = function () {
    const s = r.director.cur.clock.story;
    m.update(Object.assign(frame(r.a, k++, null), { t: r.t, variant: Math.floor(r.a.beatIndex / 16), story: s }));
    if (s.source === 'decks') each(m, s, cued);
  };
  r.run(lead * BEAT / 1000);
  if (cue !== null) { c.ms = ms(cue); cued = true; }
  r.run(beats * BEAT / 1000);
}
const begins = function (c: Chapter): number { return MAP.chapters.filter(function (x) { return x.chapter === c; })[0].fromBeat; };

test('the logo is covered or gone from time to time, by the chapter\'s own beats, and is back when the table says', function () {
  const table: Array<[Chapter, number, number, 'core' | 'gimbals' | 'none']> = [
    ['intro', 4, 31, 'none'],
    ['groove', 5, 26.5, 'none'], ['groove', 34, 58.5, 'gimbals'],
    ['breakdown', 5, 27, 'none'],
    ['build', 3, 10, 'none'], ['build', 23, 31.9, 'core'],                              // the core draws it in
    ['drop', 1.2, 15.9, 'none'],                                                       // and throws it out
    ['peak', 1, 47, 'none'], ['outro', 3, 31, 'none'],
  ];
  const seen = table.map(function () { return 0; }), faults: string[] = [];
  let last: { [k: string]: number } | null = null, home = false;
  onDeck(0, 383, null, 0, function (m, s) {
    const h = hides(m), b = s.beatsIn, logo = logoOf(m);
    table.forEach(function (row, i) {
      if (s.chapter !== row[0] || b < row[1] || b > row[2]) return;
      seen[i]++;
      const ok = row[3] === 'none' ? h.core < 0.02 && h.gimbals < 0.02 && h.bands === 0 && logo.visible : row[3] === 'core' ? h.core > 0.95 && logoOnScreen(m).width < 0.012 : h.gimbals > 0.95;
      if (!ok && faults.length < 8) faults.push(row[0] + ' ' + b.toFixed(1) + ': wanted ' + row[3] + ', is ' + JSON.stringify(h));
      // turning round it, they stand clear of the plate and of us
      if (row[3] === 'gimbals') {
        const R = u(m, 'uGimR') as THREE.Vector3, at = new THREE.Vector3().setFromMatrixPosition(u(m, 'uGimM')[0]);
        const plate = Math.hypot(Math.hypot(5.75, 1.75) * logo.scale.x, at.z - logo.position.z) + 0.14;   // (a ring is as thick as that)
        if (!(Math.min(R.x, R.y, R.z) > plate && at.z + Math.max(R.x, R.y, R.z) < m.camera.position.z - 1) && faults.length < 8) faults.push('groove ' + b.toFixed(1) + ': rings of ' + R.toArray().map(function (x) { return x.toFixed(2); }) + ' round a plate of ' + plate.toFixed(2) + ' at ' + at.z.toFixed(2) + ', we at ' + m.camera.position.z.toFixed(2));
      }
    });
    if (s.chapter === 'breakdown' && b > 4) home = home || h.gimbals < 0.05;
    const now: { [k: string]: number } = { core: h.core, gimbals: h.gimbals, 'its size': logo.scale.x, 'its place': logo.position.z / 6 };
    if (last && !(s.chapter === 'drop' && b < 2)) for (const k of Object.keys(now)) if (Math.abs(now[k] - last[k]) > 0.05 && faults.length < 8) faults.push(s.chapter + ' ' + b.toFixed(2) + ': ' + k + ' goes from ' + last[k].toFixed(3) + ' to ' + now[k].toFixed(3) + ' in a frame');
    last = now;
  });
  assert.deepEqual(faults, []);
  seen.forEach(function (n, i) { assert.ok(n > 20, table[i].join(' ') + ' was played: ' + n + ' frames'); });
  assert.ok(home, 'the gimbals are home round the core');
});

test('one hot cue onto any chapter\'s first beat while the logo is covered or gone: nothing of it switches in a frame', function () {
  const faults: string[] = [];
  let looked = 0;
  // (28 beats before the cue: a scene brought in in the middle of a groove has 16 beats of its own intro first)
  for (const [from, what, least] of [[begins('groove') + 45.4, 'gimbals', 0.95], [begins('groove') + 30.3, 'gimbals', 0.3], [begins('build') + 27.4, 'core', 0.95], [begins('build') + 16.4, 'core', 0.3]] as Array<[number, 'gimbals' | 'core', number]>) for (const to of CHAPTERS) {
    let last: { [k: string]: number } | null = null, there = 0;
    onDeck(from - 28, 28, begins(to), 9, function (m, s, cued) {
      const h = hides(m), logo = logoOf(m), R = u(m, 'uGimR') as THREE.Vector3, at = new THREE.Vector3().setFromMatrixPosition(u(m, 'uGimM')[0]);
      const now: { [k: string]: number } = { core: h.core, gimbals: h.gimbals, 'the logo\'s size': logo.scale.x, 'the logo\'s place': logo.position.z / 6, 'the rings\' size': R.x / 6, 'the rings\' place': at.z / 6 };
      if (!cued) there = h[what];
      // (the rings go home round the core, seven units back, in a quarter of a second at the fastest: half a unit in the middle frame, and as much in the ones beside it)
      if (cued && last && !(s.chapter === 'drop' && s.beatsIn < 2)) { looked++; for (const k of Object.keys(now)) if (Math.abs(now[k] - last[k]) > (k === 'the rings\' place' ? 0.1 : 0.08) && faults.length < 8) faults.push(from + ' to the ' + to + ', at beat ' + s.beatsIn.toFixed(2) + ' of the ' + s.chapter + ': ' + k + ' ' + last[k].toFixed(2) + ' to ' + now[k].toFixed(2)); }
      last = now;
    });
    assert.ok(there > least, 'the logo is covered before the cue from beat ' + from + ': the ' + what + ' ' + there.toFixed(2));
  }
  // the two bands swing over only in a peak longer than the made-up track's
  for (const leaves of [150, 135]) for (const to of CHAPTERS) {
    const peak = stretch('peak', 208, 0, leaves, 145, 'drop', 2), next = stretch(to, 32, 0, 9, 145, 'peak', 2);
    let last = 0;
    drive(peak.concat(next), 145, function (m, k) {
      const x = hides(m).bands, name = 'beat ' + leaves + ' of a long peak to the ' + to;
      if (k === peak.length - 1) assert.ok(x > (leaves === 150 ? 0.95 : 0.3), name + ': the bands are there before the cue: ' + x.toFixed(2));
      const on = k < peak.length ? -1 : next[k - peak.length].s.beatsIn!;
      if (on >= 0 && !(to === 'drop' && on < 2) && Math.abs(x - last) > 0.08 && faults.length < 8) faults.push(name + ', ' + on.toFixed(2) + ' beats on: the bands ' + last.toFixed(2) + ' to ' + x.toFixed(2));
      last = x;
    });
  }
  assert.ok(looked > 4000);
  assert.deepEqual(faults, []);
});

test('in a long peak two bands swing over, stand before the letters for four bars and swing back before the shaft shuts', function () {
  let least = 1, frames = 0, stepped = 0, was = -1, away = 0;
  [208, 192, 400].forEach(function (beats) {
    was = -1;
    longPeak(beats, 300, function (m, b, k, time) {
      const x = (u(m, 'uSwing') as THREE.Vector4).x;
      if (was >= 0) stepped = Math.max(stepped, Math.abs(x - was));
      was = x;
      if (x > 0.001) { away++; assert.ok((u(m, 'uApart') as number) > 0.85, 'only while the shaft is wide open: ' + beats + ' beats, at ' + b.toFixed(1)); }
      const c = (b - WAY.FIRST) % WAY.LAP;
      if (beats < 400 && (c < WAY.SWING - 0.5 || c > WAY.SWING + 38)) assert.ok(x < 0.03, 'the letters are clear at beat ' + b.toFixed(1) + ' of ' + beats);
      if (k % 9 || c < WAY.SWING + 13 || c > WAY.SWING + 23 || b > beats - 60) return;
      // how much of the letters' box the blocks of the two bands cover, as we see it
      frames++;
      const logo = logoOf(m), inv = logo.matrixWorld.clone().invert(), eye = m.camera.position.clone().applyMatrix4(inv), covered: { [cell: number]: boolean } = {};
      blocksOf(m, time).forEach(function (q) {
        const l = q.at.clone().applyMatrix4(inv);
        if (l.z <= 0.3 || l.z >= eye.z - 0.1) return;
        const t = eye.z / (eye.z - l.z), r = q.reach * t / logo.scale.x * 0.95;
        for (let i = 0; i < 50; i++) for (let j = 0; j < 12; j++) if (Math.hypot(-4.9 + i * 0.2 - eye.x - (l.x - eye.x) * t, -1.1 + j * 0.2 - eye.y - (l.y - eye.y) * t) < r) covered[i * 12 + j] = true;
      });
      least = Math.min(least, Object.keys(covered).length / 600);
    });
  });
  assert.ok(frames > 20 && away > 200, 'it was looked at: ' + frames);
  assert.ok(least > 0.6, 'at the least ' + (100 * least).toFixed(0) + '% of the word is behind them');
  assert.ok(stepped < 0.03, 'over beats: ' + stepped.toFixed(3) + ' in a frame');
  assert.equal(wayOf(WAY.FIRST + WAY.SWING + 14, null).swing, 0, 'never by the microphone, which cannot know');
  // whatever the chapter's length, the shaft stands wide open as long as they are over, and a peak with no room for them has none
  for (let whole = 100; whole <= 400; whole += 1) {
    let most = 0;
    for (let b = 0; b <= whole; b += 0.25) { const w = wayOf(b, whole); most = Math.max(most, w.swing); if (w.swing > 0) assert.ok(w.apart > 0.99, 'a peak of ' + whole + ' beats, at ' + b + ': ' + JSON.stringify(w)); }
    assert.ok(whole < 176 ? most === 0 : most > 0.99, 'a peak of ' + whole + ' beats: ' + most);
  }
});

test('after one hot cue back to a long chapter\'s own first beat, each moment comes again where the track\'s count says', function () {
  const faults: string[] = [];
  const cue = function (chapter: Chapter, len: number, leaves: number, before: Chapter, on: number, see: (m: Machine, b: number, first: boolean) => void): void {
    const a = stretch(chapter, len, 0, leaves, 145, before, 1), z = stretch(chapter, len, 0, on, 145, chapter, 1);
    drive(a.concat(z), 145, function (m, k) { if (k >= a.length) see(m, z[k - a.length].s.beatsIn!, k === a.length); });
  };
  [40, 100].forEach(function (leaves) {
    cue('groove', 136, leaves, 'intro', 60, function (m, b) {
      const g = hides(m).gimbals, want = b > 34 && b < 58 ? 1 : b > 4 && b < 26 ? 0 : -1;
      if (want >= 0 && Math.abs(g - want) > 0.05) faults.push('the groove left on ' + leaves + ', beat ' + b.toFixed(1) + ' after: the gimbals ' + g.toFixed(2));
    });
  });
  [0.2, 0.45, 0.6, 0.9].forEach(function (p) {
    cue('build', 32, 32 * p, 'breakdown', 30, function (m, b) {
      const w = logoOnScreen(m).width;
      if (b > 5 && b < 9 && w < 0.11) faults.push('the build left on ' + 32 * p + ', beat ' + b.toFixed(1) + ' after: the word should be on its plate, it is ' + w.toFixed(3) + ' wide');
      if (b > 23 && w > 0.02) faults.push('the build left on ' + 32 * p + ', beat ' + b.toFixed(1) + ' after: the word should be in the core');
    });
  });
  [150, 100].forEach(function (leaves) {
    cue('peak', 208, leaves, 'drop', 158, function (m, b) {
      const x = hides(m).bands;
      if (b > 139 && b < 151 && x < 0.9) faults.push('the peak left on ' + leaves + ', beat ' + b.toFixed(1) + ' after: the bands ' + x.toFixed(2));
      if (b > 6 && b < 126 && x > 0.05) faults.push('the peak left on ' + leaves + ', beat ' + b.toFixed(1) + ' after: the bands ' + x.toFixed(2) + ' too soon');
    });
  });
  // the block adrift sets out on beat 28 of the track's count: out of the frame before, and in the middle of its way 22 beats on
  [30, 44, 60, 100, 118].forEach(function (leaves) {
    let last: THREE.Vector3 | null = null;
    cue('breakdown', 240, leaves, 'peak', 52, function (m, b) {
      const drift = (m as unknown as { drift: number }).drift, at = new THREE.Vector3().setFromMatrixPosition(u(m, 'uHulkM'));
      if (b > 26 && b < 27.8 && drift <= 1) faults.push('the breakdown left on ' + leaves + ', beat ' + b.toFixed(1) + ' after: the block is still there');
      if (b > 49 && b < 51 && !(Math.abs(drift) < 0.1)) faults.push('the breakdown left on ' + leaves + ', beat ' + b.toFixed(1) + ' after: the block should be before the word, it is at ' + drift.toFixed(2));
      if (drift <= 1 && last && at.distanceTo(last) > 0.9) faults.push('the breakdown left on ' + leaves + ', beat ' + b.toFixed(1) + ' after: the block jumps');
      last = drift <= 1 ? at : null;
    });
  });
  assert.deepEqual(faults.filter(function (f, i) { return i === 0 || f.slice(0, 26) !== faults[i - 1].slice(0, 26); }).slice(0, 12), []);
});

test('whether the two bands swing over is decided before their first beat and kept: no length told late, lost or passed begins them half way', function () {
  const faults: string[] = [], per = DT * 145 / 60;
  const go = function (name: string, left: (b: number) => number | null, comes: boolean, jump: [number, number] | null = null): void {
    const frames = stretch('drop', 16, 0, 16, 145, 'build', 2);
    let back = false;
    for (let b = 0, k = 0; b < 200; b += per, k++) {
      if (jump && !back && b >= jump[0]) { b = jump[1]; back = true; }
      frames.push({ s: { chapter: 'peak', p: Math.min(0.9, b / 208), beatsIn: b, beatsLeft: left(b), drops: 2, entered: k === 0, from: 'drop' } });
    }
    let most = 0, was = 0;
    drive(frames, 145, function (m, k) {
      const x = hides(m).bands, b = frames[k].s.beatsIn!;
      if (frames[k].s.chapter === 'peak' && Math.abs(x - was) > 0.03) faults.push(name + ', beat ' + b.toFixed(1) + ': ' + was.toFixed(2) + ' to ' + x.toFixed(2));
      was = x; most = Math.max(most, x);
    });
    if ((most > 0.05) !== comes) faults.push(name + ': they ' + (comes ? 'do not come' : 'come (' + most.toFixed(2) + ')'));
  };
  go('208 beats, known', function (b) { return 208 - b; }, true);
  go('from the microphone, 200 beats', function () { return null; }, false);
  go('from the microphone, which holds a peak for 128, and runs on', function (b) { return Math.max(0, 128 - b); }, false);
  go('from the microphone, the decks take over on beat 142', function (b) { return b < 142 ? 128 - Math.min(128, b) : 208 - b; }, false);
  go('208 beats, and the decks fall silent on beat 140', function (b) { return b < 140 ? 208 - b : null; }, true);
  go('208 beats, a hot cue of eight back from beat 144', function (b) { return 208 - b; }, true, [144, 136]);
  go('208 beats, a hot cue of eight back from beat 132', function (b) { return 208 - b; }, true, [132, 124]);
  assert.deepEqual(faults.slice(0, 8), []);
});
