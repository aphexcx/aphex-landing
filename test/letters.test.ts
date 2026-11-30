// The Letters scene (gate round 2 of PR 28).
// 1. Every per-visit envelope (the bang, the phrase's break, the flourish, the impacts) is continuous at every
//    entry phase: whatever beat of the phrase the scene comes on at, as a drop or not, on each pattern, no piece
//    moves or turns further in one frame than it does in a drop entry's own fastest frame, and a lock-in impact
//    fires only when the pieces are home, at most once per lock-in.
// 2. A wrapped travel value only feeds patterns whose period divides the wrap: the floor's grid and noise layers
//    repeat across FLOOR_WRAP, so the floor never jumps where its scroll wraps.
// 3. (round 3) No level leaves a piece away from home: with the intensity at every level from 0 to 1 in steps of
//    0.05, and changing during the move (ramps up and down across bar 4, steps), on every pattern and entry phase,
//    no piece jumps over the bound in one frame and every piece is upright again when the phrase says home.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Choreo, pieceShapes, FLOOR_WRAP, FLOOR_GRID, FLOOR_NOISE } from '../src/visualizer/scenes/letters';
import { AudioFrame } from '../src/visualizer/audio';

const FPS = 60, BPM = 126, BPS = BPM / 60, DT = 1 / FPS;
// the last frame step before each phrase end (wider than one frame's step, so no phrase end is stepped over)
const END = 16 - DT * BPS * 1.01;
const SHAPES = pieceShapes();

type Level = (rel: number) => number;
const FULL: Level = () => 0.9;

function audio(rel: number, prevRel: number, drop: boolean, intensity = 0.9): AudioFrame {
  const bi = Math.floor(rel);
  const crossed = Math.floor(prevRel) !== bi;
  return {
    time: 0, dt: DT, bpm: BPM, beatPos: 1000 + rel, beatPhase: rel - bi, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: 0, beat: Math.exp(-(rel - bi) * 5), kick: 0, bass: 0.8, mid: 0.6, high: 0.5, level: 0.7, intensity,
    dropFlash: drop ? 1 : 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: crossed, onKick: false, onBar: crossed && bi % 4 === 0, onPhrase: crossed && bi % 16 === 0,
    onDrop: drop, onBreakdown: false,
  };
}

interface Run {
  maxMove: number; maxTurn: number; impacts: Array<{ beat: number; p16: number; apart: number }>;
  crooked: number;   // the largest turn away from upright at the end of the phrase, in radians
  ends: number;      // phrase ends the run crossed
  checked: number;   // phrase ends at which the upright check ran
}

/** Enter the scene at phrase position p16 (a drop resets the phrase to 0, as audio.ts does) and play 20 beats. */
function run(p16: number, drop: boolean, pattern: number, level: Level = FULL): Run {
  const ch = new Choreo();
  ch.enter();
  ch.pattern = pattern;
  const pos = SHAPES.map(() => new THREE.Vector3()), quat = SHAPES.map(() => new THREE.Quaternion());
  const ppos = SHAPES.map(() => new THREE.Vector3()), pquat = SHAPES.map(() => new THREE.Quaternion());
  let rel = drop ? 0 : p16, prev = rel - DT * BPS;
  const out: Run = { maxMove: 0, maxTurn: 0, impacts: [], crooked: 0, ends: 0, checked: 0 };
  let lastChecked = -1;
  const upright = new THREE.Quaternion();
  const frames = Math.round(20 / BPS * FPS);
  for (let n = 0; n < frames; n++) {
    const t = n * DT;
    ch.step(audio(rel, prev, drop && n === 0, level(rel)), n * DT * BPS, t, n === 0 ? 0 : DT, 200 + n * DT * BPS);
    const ph = ((rel % 16) + 16) % 16;
    const atEnd = ph > END && n > 0;
    const phrase = Math.floor(rel / 16);
    if (atEnd && phrase !== lastChecked) { out.checked++; lastChecked = phrase; }
    if (n > 0 && Math.floor(prev / 16) !== phrase) out.ends++;
    for (let i = 0; i < SHAPES.length; i++) {
      ch.place(SHAPES[i], t, 0, 0, pos[i], quat[i]);
      if (n > 0) {
        out.maxMove = Math.max(out.maxMove, pos[i].distanceTo(ppos[i]));
        out.maxTurn = Math.max(out.maxTurn, quat[i].angleTo(pquat[i]));
      }
      ppos[i].copy(pos[i]); pquat[i].copy(quat[i]);
      if (atEnd) out.crooked = Math.max(out.crooked, quat[i].angleTo(upright));
    }
    if (ch.impact) out.impacts.push({ beat: rel, p16: ((rel % 16) + 16) % 16, apart: ch.apart });
    prev = rel;
    rel += DT * BPS;
  }
  return out;
}

const PATTERNS = [0, 1, 2, 3];
const ENTRIES = [0, 3, 6.5, 10.3, 12.5, 15.2];
const LOCKED = 0.15;   // under this the pieces count as home

// The bound: a drop entry's own fastest frame, on any pattern (a drop is the scene's hardest legitimate move).
// TOL: where the frames fall inside a beat changes one frame's step at the fastest moment (the rush home that
// lands on the one) by up to about a tenth, so a run entered at another sub-beat phase gets that much room.
const TOL = 1.12;
const DROPS = PATTERNS.map((pat) => run(0, true, pat));
const MOVE_BOUND = Math.max(...DROPS.map((r) => r.maxMove));
const TURN_BOUND = Math.max(...DROPS.map((r) => r.maxTurn));

for (const pat of PATTERNS) {
  for (const p16 of ENTRIES) {
    for (const drop of [false, true]) {
      test('Letters: entry at p16 ' + p16 + (drop ? ' on a drop' : ' (no drop)') + ', pattern ' + pat + ': no jump, impacts only when home', () => {
        const r = run(p16, drop, pat);
        assert.ok(r.maxMove <= MOVE_BOUND * TOL, 'a piece moved ' + r.maxMove.toFixed(3) + ' in one frame (bound ' + MOVE_BOUND.toFixed(3) + ')');
        assert.ok(r.maxTurn <= TURN_BOUND * TOL, 'a piece turned ' + r.maxTurn.toFixed(3) + ' rad in one frame (bound ' + TURN_BOUND.toFixed(3) + ')');
        for (const im of r.impacts) assert.ok(im.apart < LOCKED, 'an impact fired at p16 ' + im.p16.toFixed(2) + ' with the pieces apart (' + im.apart.toFixed(2) + ')');
        for (let k = 1; k < r.impacts.length; k++) {
          const gap = r.impacts[k].beat - r.impacts[k - 1].beat;
          assert.ok(gap >= 2, 'two impacts ' + gap.toFixed(2) + ' beats apart (p16 ' + r.impacts[k - 1].p16.toFixed(2) + ' and ' + r.impacts[k].p16.toFixed(2) + ')');
        }
      });
    }
  }
}

test('Letters: the bound is a real move (a drop entry bursts and lands)', () => {
  assert.ok(MOVE_BOUND > 0.1 && MOVE_BOUND < 3, 'move bound ' + MOVE_BOUND);
  for (const r of DROPS) assert.ok(r.impacts.length >= 1, 'a drop entry lands with an impact');
});

// ---- The floor's wrap ----
// A copy of the floor shader's value noise (lh, vnoiseT): the lattice's y index repeats every `per` cells.
function fract(x: number): number { return x - Math.floor(x); }
function lh(x: number, y: number): number {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoiseT(x: number, y: number, per: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const y0 = ((iy % per) + per) % per, y1 = (((iy + 1) % per) + per) % per;
  const m0 = lh(ix, y0) + (lh(ix + 1, y0) - lh(ix, y0)) * ux;
  const m1 = lh(ix, y1) + (lh(ix + 1, y1) - lh(ix, y1)) * ux;
  return m0 + (m1 - m0) * uy;
}

test('Letters: every floor pattern fed by the wrapped scroll repeats across the wrap', () => {
  for (const cell of FLOOR_GRID) assert.ok(Number.isInteger(FLOOR_WRAP / cell), 'grid cell ' + cell + ' does not divide ' + FLOOR_WRAP);
  for (const n of FLOOR_NOISE) {
    assert.ok(n.tiled, n.name + ': the noise does not tile, so it jumps where the scroll wraps');
    for (let k = 0; k < n.octaves; k++) {
      const per = FLOOR_WRAP * n.scale * Math.pow(2, k);
      assert.ok(Math.abs(per - Math.round(per)) < 1e-9, n.name + ' octave ' + k + ': ' + per + ' cells per wrap is not whole');
      // the value just before and just after the wrap (the scroll jumps by FLOOR_WRAP world units) is the same
      for (const [x, y] of [[0.3, 1.7], [-5.2, 9.9], [12.1, -3.3]]) {
        const before = vnoiseT(x * n.scale * Math.pow(2, k), y * n.scale * Math.pow(2, k), Math.round(per));
        const after = vnoiseT(x * n.scale * Math.pow(2, k), (y + FLOOR_WRAP) * n.scale * Math.pow(2, k), Math.round(per));
        assert.ok(Math.abs(before - after) < 1e-9, n.name + ' octave ' + k + ' at (' + x + ', ' + y + '): ' + before + ' then ' + after);
      }
    }
  }
});

// ---- Round 3: no level leaves a piece away from home ----
const LEVELS: number[] = [];
for (let k = 0; k <= 20; k++) LEVELS.push(k * 0.05);
const LEVEL_ENTRIES = [0, 6.5, 12.5, 15.2];
const CROOKED = 0.12;   // radians: at the end of the phrase every piece is upright again (the lean while apart is gone)

function check(name: string, r: Run): string[] {
  const bad: string[] = [];
  if (r.maxMove > MOVE_BOUND * TOL) bad.push(name + ': moved ' + r.maxMove.toFixed(3) + ' in one frame');
  if (r.maxTurn > TURN_BOUND * TOL) bad.push(name + ': turned ' + r.maxTurn.toFixed(3) + ' rad in one frame');
  if (r.checked < r.ends) bad.push(name + ': ' + (r.ends - r.checked) + ' of ' + r.ends + ' phrase ends stepped over unchecked');
  if (r.crooked > CROOKED) bad.push(name + ': ' + (r.crooked * 180 / Math.PI).toFixed(0) + ' deg from upright at the end of the phrase');
  for (const im of r.impacts) if (im.apart >= LOCKED) bad.push(name + ': impact with the pieces apart');
  return bad;
}

for (const pat of PATTERNS) {
  test('Letters: every intensity from 0 to 1, pattern ' + pat + ': no jump, upright at the end of the phrase', () => {
    const bad: string[] = [];
    for (const lv of LEVELS) {
      for (const p16 of LEVEL_ENTRIES) bad.push(...check('intensity ' + lv.toFixed(2) + ' entry ' + p16, run(p16, false, pat, () => lv)));
      bad.push(...check('intensity ' + lv.toFixed(2) + ' drop', run(0, true, pat, () => lv)));
    }
    assert.deepEqual(bad.slice(0, 12), [], bad.length + ' failures');
  });
  test('Letters: the intensity changing during the move, pattern ' + pat + ': no jump, upright at the end of the phrase', () => {
    // in phrase beats from the entry: ramps across bar 4 (p16 12 to 16) and steps in the middle of it
    const bar4 = (rel: number) => ((rel % 16) + 16) % 16;
    const PROFILES: Array<[string, Level]> = [
      ['ramp up across bar 4', (r) => { const q = bar4(r); return q < 12 ? 0.3 : q < 16 ? 0.3 + (q - 12) / 4 * 0.6 : 0.9; }],
      ['ramp down across bar 4', (r) => { const q = bar4(r); return q < 12 ? 0.9 : q < 16 ? 0.9 - (q - 12) / 4 * 0.7 : 0.2; }],
      ['step down in bar 4', (r) => (bar4(r) < 13.3 ? 0.9 : 0.4)],
      ['step up in bar 4', (r) => (bar4(r) < 13.3 ? 0.4 : 0.9)],
      ['step down in the break', (r) => (bar4(r) < 10 ? 0.9 : 0.35)],
      ['quiet room (0.65)', () => 0.65],
    ];
    const bad: string[] = [];
    for (const [name, lv] of PROFILES) {
      for (const p16 of [0, 6.5, 12.5, 15.2]) bad.push(...check(name + ' entry ' + p16, run(p16, false, pat, lv)));
      bad.push(...check(name + ' drop', run(0, true, pat, lv)));
    }
    assert.deepEqual(bad.slice(0, 12), [], bad.length + ' failures');
  });
}
