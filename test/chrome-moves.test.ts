// Chrome's own exit and entrance (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): it leaves through
// the mirror (the chrome sinks into the black floor, a seam of light where it cuts the surface, ripples running out)
// and comes in by rising out of it (bursting up on a drop). What the contract asks of everything the scene drives:
//  - while no own move plays it is exactly the usual show, whatever exit and arrive say;
//  - a move is a pure function of exit / arrive: a change called off leaves the show exactly where it was;
//  - at exit 0 and arrive 1 it is exactly the usual picture, and nothing enters the picture in one frame;
//  - a whole move is finite and bounded at any tempo, with dt 0 and a stall; the exit ends with the logo under the
//    floor (the bare stage for the fade), the entrance exactly at rest;
//  - all of that in every chapter of its story, over the floor and under it.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Hero, Pose, SINK, sinkDepth } from '../src/visualizer/scenes/chrome';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';

const FLOOR_Y = -2.0;

/** Chrome made and entered on a fixed random sequence (its dust, sparks and start): two of them are the same show. */
function make(): Hero {
  const r = Math.random;
  let s = 12345;
  Math.random = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
  try {
    const h = new Hero();
    h.resize(1920, 1080);
    h.enter();
    return h;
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
/** The story held in one chapter: `b` beats into it, half way through. */
function chapterAt(c: Chapter, b: number): Story {
  return Object.assign({}, STORY_AT_REST, { chapter: c, p: 0.5, beatsIn: b, drops: c === 'drop' || c === 'peak' || c === 'outro' ? 1 : 0 });
}
/** (the groove here is held on its 42nd beat: from the next one on the story itself takes the logo down, which chrome-story.test.ts plays) */
function frame(a: AudioFrame, k: number, mv: Move | null, story: Story = chapterAt('groove', Math.min(a.beatPos, 42))): Frame {
  const f = Object.assign({ audio: a, t: a.time, beats: a.beatPos - 0.37, travel: 3 + k * 0.03, dt: a.dt, colors: COLORS, variant: Math.floor(k / 200), story }, AT_REST) as Frame;
  if (mv) Object.assign(f, { exit: 0, arrive: 1, moment: 'break', own: true, moveBeats: 8 }, mv);
  return f;
}

function push(out: number[], v: unknown): void {
  if (typeof v === 'number') out.push(v);
  else if (Array.isArray(v)) v.forEach(function (x) { push(out, x); });
  else if (v && typeof (v as { toArray?: unknown }).toArray === 'function') out.push.apply(out, (v as { toArray(): number[] }).toArray());
}
/**
 * Every value the scene drives: every uniform of every material (each uniform object once: the scene's own set is
 * shared by all its materials), the camera, and every object's place.
 */
function snap(h: Hero): number[] {
  const out: number[] = [];
  const seenU = new Set<THREE.IUniform>();
  h.scene.updateMatrixWorld(true);
  h.scene.traverse(function (o) {
    push(out, o.matrixWorld.elements);
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m || !m.uniforms) return;
    Object.keys(m.uniforms).sort().forEach(function (name) {
      const u = m.uniforms[name];
      if (seenU.has(u)) return;
      seenU.add(u);
      push(out, u.value);
    });
  });
  push(out, h.camera.position);
  push(out, h.camera.quaternion);
  out.push(h.camera.fov);
  return out;
}
/** The move's own values: the seam, the ripples, and the logo's height and turn. */
function move(h: Hero): number[] {
  const u = (h as unknown as { S: { uSink: { value: THREE.Vector4 } } }).S.uSink.value;
  const x = h as unknown as { logoRig: THREE.Group; eul: THREE.Euler };
  return [u.x, u.y, u.z, x.logoRig.matrix.elements[13], x.eul.y];
}
/** How far down the whole exit takes the logo, from where it is now. */
function depthOf(h: Hero): number { return sinkDepth((h as unknown as { shown: Pose }).shown); }
/** The lowest and highest point of the real logo in the world (its box's corners, as drawn this frame). */
const BOX = (function () { const g = new THREE.Box3(); return g; })();
function logoSpan(h: Hero): [number, number] {
  const logo = (h as unknown as { logo: THREE.Mesh }).logo;
  logo.updateMatrixWorld(true);
  if (!logo.geometry.boundingBox) logo.geometry.computeBoundingBox();
  BOX.copy(logo.geometry.boundingBox!).applyMatrix4(logo.matrixWorld);
  return [BOX.min.y, BOX.max.y];
}

/** Runs a Chrome of its own from entry over `n` frames at `bpm` (frame k: dt, breakdown, the move or null). */
function run(bpm: number, n: number, at: (k: number) => { dt: number; bd: boolean; mv: Move | null }, each?: (h: Hero, k: number) => void): { snaps: number[][]; moves: number[][] } {
  const h = make();
  const clk = new Clock(bpm);
  const snaps: number[][] = [], moves: number[][] = [];
  for (let k = 0; k < n; k++) {
    const w = at(k);
    h.update(frame(clk.step(w.dt, w.bd), k, w.mv));
    snaps.push(snap(h));
    moves.push(move(h));
    if (each) each(h, k);
  }
  return { snaps, moves };
}

test('Chrome declares its own moves: through the mirror at a breakdown and a phrase, out of it at every entrance', function () {
  assert.deepEqual(make().moves, {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  });
});

test('while no own move plays, nothing differs from the show simply playing, whatever exit and arrive say', function () {
  const cases: Array<{ name: string; mv: (x: number) => Move }> = [
    { name: 'a hand-over of the set, leaving', mv: function (x) { return { moment: 'return', own: false, exit: x, moveBeats: 4 }; } },
    { name: 'a hand-over of the set, arriving', mv: function (x) { return { moment: 'phrase', own: false, arrive: x, moveBeats: 4 }; } },
    { name: 'a drop, not own', mv: function (x) { return { moment: 'drop', own: false, arrive: x, moveBeats: 1 }; } },
    { name: 'own, at exit 0', mv: function () { return { moment: 'break', own: true, exit: 0 }; } },
    { name: 'own, at arrive 1', mv: function () { return { moment: 'return', own: true, arrive: 1, moveBeats: 3 }; } },
    { name: 'own drop entrance, at arrive 1', mv: function () { return { moment: 'drop', own: true, arrive: 1, moveBeats: 1 }; } },
  ];
  const dtOf = function (k: number): number { return k % 97 === 50 ? 0 : 1 / 60; };
  const A = run(128, 420, function (k) { return { dt: dtOf(k), bd: k > 250, mv: null }; });
  A.moves.forEach(function (m, k) { assert.deepEqual(m.slice(0, 3), [0, SINK.RING_R0 + SINK.RING_R1, 0], 'the seam and the ripples at rest, frame ' + k); });
  cases.forEach(function (c) {
    const B = run(128, 420, function (k) { return { dt: dtOf(k), bd: k > 250, mv: c.mv((k % 60) / 59) }; });
    B.snaps.forEach(function (sb, k) { assert.deepEqual(sb, A.snaps[k], c.name + ': frame ' + k); });
  });
});

test('in the groove the logo is well above the mirror until the story takes it down: the move\'s cut and the glints\' fade never touch the usual picture', function () {
  let low = Infinity;
  // every shot and look (variants), with and without the kick, through a breakdown
  run(140, 3000, function (k) { return { dt: 1 / 60, bd: k % 1000 > 700, mv: null }; }, function (h) { low = Math.min(low, logoSpan(h)[0]); });
  // the shader cuts the real logo at FLOOR_Y and fades a glint below FLOOR_Y + 0.25: both are exactly nothing here
  assert.ok(low > FLOOR_Y + 0.25, 'the lowest point of the logo at rest: ' + low.toFixed(3));
});

test('a change called off (exit 0 to 0.6 and back, arrive 0 to 0.4 and back) ends exactly where it never moved, frame for frame', function () {
  const cases: Array<{ name: string; mv: (x: number) => Move }> = [
    { name: 'its exit at a breakdown, called off', mv: function (x) { return { moment: 'break', exit: 0.6 * x, moveBeats: 8 }; } },
    { name: 'its exit at a phrase, called off', mv: function (x) { return { moment: 'phrase', exit: 0.6 * x, moveBeats: 4 }; } },
    { name: 'its entrance at a breakdown, called off', mv: function (x) { return { moment: 'break', exit: 0, arrive: 0.4 * x, moveBeats: 8 }; } },
    { name: 'its entrance at a return, called off', mv: function (x) { return { moment: 'return', exit: 0, arrive: 0.4 * x, moveBeats: 3 }; } },
    { name: 'its entrance at a phrase, called off', mv: function (x) { return { moment: 'phrase', exit: 0, arrive: 0.4 * x, moveBeats: 4 }; } },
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
        // (the logo's height and turn are its usual sway plus the move's: the move's share is compared)
        const key = String(x);
        const m = B.moves[k].map(function (v, i) { return i < 3 ? v : v - A.moves[k][i]; });
        if (seen[key]) {
          m.forEach(function (v, i) { assert.ok(Math.abs(v - seen[key][i]) < 1e-12, c.name + ': the same move at ' + key + ' out and back (value ' + i + ': ' + v + ' vs ' + seen[key][i] + ')'); });
        } else seen[key] = m;
      }
      if (k >= 420 || k < 100) assert.deepEqual(B.snaps[k], A.snaps[k], c.name + ': frame ' + k);
    }
    assert.ok(moved, c.name + ': the move showed');
  });
});

test('a whole exit and a whole entrance are finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const moves: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; bd: boolean }> = [
    { name: 'through the mirror at a breakdown', moment: 'break', side: 'exit', beats: 8, bd: true },
    { name: 'through the mirror at a phrase', moment: 'phrase', side: 'exit', beats: 4, bd: false },
    { name: 'bursting up on a drop', moment: 'drop', side: 'arrive', beats: 1, bd: false },
    { name: 'out of the mirror at a breakdown', moment: 'break', side: 'arrive', beats: 8, bd: true },
    { name: 'out of the mirror at a return', moment: 'return', side: 'arrive', beats: 3, bd: false },
    { name: 'out of the mirror at a phrase', moment: 'phrase', side: 'arrive', beats: 4, bd: false },
  ];
  [120, 128, 140, 174].forEach(function (bpm) {
    moves.forEach(function (mvd) {
      const label = bpm + ' BPM, ' + mvd.name;
      const h = make();
      const ref = make();                      // the same show simply playing, beside it
      const clk = new Clock(bpm), clkR = new Clock(bpm);
      let start = -1, prev: number[] | null = null, prevM = -1;
      let worstSeam = 0, worstRip = 0;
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
        h.update(frame(a, k, mv));
        ref.update(frame(clkR.step(dt, mvd.bd), k, null));
        snap(h).forEach(function (n, i) { assert.ok(Number.isFinite(n), label + ': value ' + i + ' at frame ' + k + ' is ' + n); });
        const v = move(h), r = move(ref);
        const dy = v[3] - r[3];               // the move's own share of the logo's height
        assert.ok(v[0] >= 0 && v[0] <= 1, label + ': the seam within 0..1: ' + v[0]);
        assert.ok(v[1] >= SINK.RING_R0 && v[1] <= SINK.RING_R0 + SINK.RING_R1, label + ': the ripples\' radius bounded: ' + v[1]);
        assert.ok(v[2] >= 0 && v[2] <= 1, label + ': the ripples within 0..1: ' + v[2]);
        // (the back-out ease's highest point: 4 c^3 / (27 (c + 1)^2) of the depth, a tenth)
        const over = 4 * Math.pow(SINK.BACK, 3) / (27 * Math.pow(SINK.BACK + 1, 2)) * depthOf(h);
        assert.ok(dy <= over + 1e-9 && dy >= -depthOf(h) - 1e-9, label + ': the logo between a tenth over its place and fully sunk: ' + dy);
        assert.ok(h.camera.fov > 20 && h.camera.fov < 80, label + ': the field of view: ' + h.camera.fov);
        if (prev && prevM >= 0) {
          const dm = Math.abs(m - prevM);
          if (dm === 0) assert.deepEqual(v.slice(0, 3), prev.slice(0, 3), label + ': the move holds while its value does');
          // nothing comes in or goes in one frame: how far the seam and the ripples move in one frame of 60 a
          // second (not the move's first frame, where it comes on screen, nor the stall)
          else if (k !== 100 && k !== 160 && dt > 0) {
            worstSeam = Math.max(worstSeam, Math.abs(v[0] - prev[0]));
            worstRip = Math.max(worstRip, Math.abs(v[2] - prev[2]));
          }
        }
        prev = v; prevM = m;
      }
      const end = move(h), endR = move(ref);
      if (mvd.side === 'exit') {
        // the bare stage for the fade: the whole logo under the floor, the seam and the ripples gone
        assert.ok(logoSpan(h)[1] < FLOOR_Y, label + ': the top of the logo at the end: ' + logoSpan(h)[1].toFixed(3));
        assert.deepEqual([end[0], end[2]], [0, 0], label + ': nothing of the move left on the floor at its end');
      } else {
        assert.deepEqual(snap(h), snap(ref), label + ': exactly the usual show at its end');
        assert.deepEqual(end, endR, label + ': exactly at rest');
      }
      // a drop is sudden by its nature (inside one beat), the others gradual
      const most = mvd.moment === 'drop' ? 0.4 : 0.2;
      assert.ok(worstSeam <= most, label + ': the seam moves ' + worstSeam.toFixed(3) + ' of its full light in one frame');
      assert.ok(worstRip <= most, label + ': the ripples move ' + worstRip.toFixed(3) + ' of their full light in one frame');
    });
  });
});

test('brought in on the drop: it is up within the first beat, whatever the entrance\'s length, and the sparks are thrown from where the logo is', function () {
  [{ bpm: 128, moment: 'drop' as Moment, beats: 1 }, { bpm: 174, moment: 'drop' as Moment, beats: 1 }, { bpm: 138, moment: 'phrase' as Moment, beats: 4 }, { bpm: 138, moment: 'phrase' as Moment, beats: 8 }].forEach(function (c) {
    const label = c.bpm + ' BPM, a ' + c.moment + ' of ' + c.beats + ' beats';
    const h = make(), ref = make();
    const clk = new Clock(c.bpm), clkR = new Clock(c.bpm);
    const S = function (x: Hero): { uSparkAt: { value: THREE.Vector4 }; uSparkAge: { value: number } } { return (x as unknown as { S: { uSparkAt: { value: THREE.Vector4 }; uSparkAge: { value: number } } }).S; };
    let start = NaN, under = 0;
    for (let k = 0; k < 300; k++) {
      const a = clk.step(1 / 60, false), aR = clkR.step(1 / 60, false);
      if (k === 0) start = a.beatPos;
      const inn = a.beatPos - start;
      const st = function (): Story { return Object.assign(chapterAt('drop', inn), { p: Math.min(1, inn / 16), entered: k === 0 }); };
      [a, aR].forEach(function (x) { x.onDrop = k === 0; x.dropFlash = Math.exp(-k / 60 / 0.7); });
      const x = Math.min(1, inn / c.beats);
      h.update(frame(a, k, { moment: c.moment, exit: 0, arrive: x, moveBeats: c.beats }, st()));
      ref.update(frame(aR, k, null, st()));
      if (k === 0) assert.equal(S(h).uSparkAge.value, 0, label + ': the drop fires the sparks on its first frame');
      const y = move(h)[3], origin = S(h).uSparkAt.value.y;
      assert.ok(Math.abs(origin - Math.max(y, FLOOR_Y + 0.05)) < 1e-9, label + ': the sparks leave the logo, or the surface while it is under: ' + origin + ' against ' + y);
      if (logoSpan(h)[1] < FLOOR_Y) under++;
      if (inn >= 1) assert.ok(Math.abs(y - move(ref)[3]) < 1e-9, label + ': in its place from the second beat on');
    }
    assert.ok(under > 0, label + ': the entrance began with the logo under the mirror');
    assert.deepEqual(snap(h), snap(ref), label + ': exactly the usual show at the end, sparks and all');
  });
});

test('the exit works from every chapter: the logo and the ball end on the far side of the mirror, no light of the move left, and a change called off leaves no trace', function () {
  CHAPTERS.forEach(function (c) {
    const st = function (k: number): Story { return chapterAt(c, 8 + k * 138 / 3600); };
    const h = make(), back = make(), ref = make();
    const clks = [new Clock(138), new Clock(138), new Clock(138)];
    const quiet = c === 'breakdown';
    for (let k = 0; k < 420; k++) {
      const x = k < 100 ? 0 : Math.min(1, (k - 100) / 200);
      h.update(frame(clks[0].step(1 / 60, quiet), k, k < 100 ? null : { moment: 'phrase', exit: x, moveBeats: 8 }, st(k)));
      const y = k < 100 || k >= 300 ? 0 : k < 200 ? (k - 100) / 200 : (300 - k) / 200;
      back.update(frame(clks[1].step(1 / 60, quiet), k, y > 0 ? { moment: 'phrase', exit: y, moveBeats: 8 } : null, st(k)));
      ref.update(frame(clks[2].step(1 / 60, quiet), k, null, st(k)));
      snap(h).forEach(function (n, i) { assert.ok(Number.isFinite(n), c + ': value ' + i + ' at frame ' + k + ' is ' + n); });
    }
    const B = (h as unknown as { S: { uBallC: { value: THREE.Vector4 } } }).S.uBallC.value;
    assert.ok(logoSpan(h)[1] < FLOOR_Y, c + ': the logo\'s last point at the end: ' + logoSpan(h)[1].toFixed(3));
    if (c === 'peak') assert.ok(B.y + B.w < FLOOR_Y, c + ': the ball\'s last point at the end: ' + (B.y + B.w).toFixed(3));
    assert.deepEqual([move(h)[0], move(h)[2]], [0, 0], c + ': nothing of the move left on the floor');
    assert.deepEqual(snap(back), snap(ref), c + ': called off, it is where it never moved');
  });
});

test('no fragment shader takes exp() of a bare varying: MSAA extrapolates varyings past a triangle, and the exponent turns positive', function () {
  // (the light shafts' exp(-vAlong * 40) overflowed the half-float target in the drop entrance's camera: a NaN that
  // the bloom spread over the whole frame; a varying is clamped to its own range before an exponential reads it)
  const h = make();
  let shaders = 0, exps = 0;
  h.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m || !m.fragmentShader) return;
    shaders++;
    const fs = m.fragmentShader.replace(/\/\/[^\n]*/g, '');   // the code, not its comments
    const varyings = (fs.match(/varying\s+\w+\s+([^;]+);/g) || []).join(',').replace(/varying\s+\w+\s+/g, '').replace(/;/g, '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    let i = fs.indexOf('exp(');
    while (i >= 0) {
      // the exponential's argument, by its balanced brackets
      let depth = 0, j = i + 3;
      for (; j < fs.length; j++) { if (fs[j] === '(') depth++; else if (fs[j] === ')') { depth--; if (depth === 0) break; } }
      const arg = fs.slice(i + 4, j).replace(/\s+/g, '');
      exps++;
      varyings.forEach(function (v) {
        // the varying alone or one of its components, with or without a constant factor, either side
        const one = '\\(?' + v + '(\\.[xyzw]+)?\\)?';
        const bare = new RegExp('^-?' + one + '(\\*[\\d.]+)?$|^-?[\\d.]+\\*' + one + '$');
        assert.ok(!bare.test(arg), 'exp(' + arg + ') takes the varying ' + v + ' bare');
      });
      i = fs.indexOf('exp(', j);
    }
  });
  assert.ok(shaders > 18 && exps > 20, 'read ' + shaders + ' shaders and ' + exps + ' exponentials');
});

test('the drawn logo never goes back against the move: down as it leaves, up as it comes in (the drop\'s overshoot aside)', function () {
  [{ moment: 'break' as Moment, side: 'exit' }, { moment: 'phrase' as Moment, side: 'arrive' }, { moment: 'return' as Moment, side: 'arrive' }].forEach(function (c) {
    const h = make();
    const clk = new Clock(128);
    let last = NaN;
    for (let k = 0; k <= 400; k++) {
      const x = k / 400;
      // dt 0 throughout: the usual sway stands still, so the logo's height is the move's alone
      h.update(frame(clk.step(0, false), 0, c.side === 'exit' ? { moment: c.moment, exit: x } : { moment: c.moment, exit: 0, arrive: x }));
      const y = move(h)[3];
      if (k > 0) assert.ok(c.side === 'exit' ? y <= last : y >= last, c.moment + ' ' + c.side + ': the logo turns back at ' + x + ' (' + last + ' to ' + y + ')');
      last = y;
    }
  });
});
