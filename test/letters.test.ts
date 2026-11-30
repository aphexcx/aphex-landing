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
// 4. (bead al-s7x) The show's own exit and entrance (transitions-interface.md): with no own move, or at exit 0 and
//    arrive 1, the whole scene is its usual one; a move run part way and back (exit 0 to 0.6 to 0, arrive 0 to 0.4
//    to 0) leaves the scene exactly where it would be had it never moved, frame for frame; every level is
//    monotone in the move and exact at its ends; a whole exit and a whole entrance stay finite and bounded at 120,
//    128, 140 and 174 BPM, with a frame of dt 0 and a stall; an entrance lands with one lock-in, a move run back
//    with none.
// 5. (PR 62 gate r1) Three classes, one table each: the light of what happens to the word (its lock-in's sparks,
//    streak, shockwave and hologram flash and ripple, a kick's sparks and ring) is seen only as much as the word is
//    home (0 at home 0, exactly the usual at home 1); every member the choreography keeps between frames is, on
//    the first frame of an entrance, what a fresh entrance has, whichever way the show comes in (a new slot with
//    enter(); its old slot brought back with no enter(); an exit called off that never left); and no piece goes
//    into the floor in any move, whatever its turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Choreo, pieceShapes, FLOOR_WRAP, FLOOR_GRID, FLOOR_NOISE, Letters, OwnMove } from '../src/visualizer/scenes/letters';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';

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

// ---- 4. The show's own exit and entrance (bead al-s7x) ----

// The scene is made whole here (its constructor draws the logo on a canvas for the spark origins): a canvas
// whose every pixel is covered is enough for that.
(globalThis as unknown as { document: unknown }).document = {
  createElement: function () {
    const c = {
      width: 0, height: 0,
      getContext: function () {
        const nop = function (): void { /* */ };
        return {
          fillStyle: '', save: nop, restore: nop, translate: nop, scale: nop, beginPath: nop, moveTo: nop, lineTo: nop,
          closePath: nop, fill: nop,
          getImageData: function () { return { data: new Uint8ClampedArray(c.width * c.height * 4).fill(255) }; },
        };
      },
    };
    return c;
  },
};

type Move = Partial<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>>;
const COLORS = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.35, 0.45, 0.6), c: new THREE.Color(0.05, 0.08, 0.13) };

/**
 * The music at time t: a steady beat at bpm with its kick, the bar and the phrase, a drop at dropAt. The scenes
 * here come on at T0, `p0` beats into a phrase (a drop's kick is the phrase's one, as audio.ts has it).
 */
const T0 = 10;
function clock(t: number, prevT: number, bpm: number, intensity: number, dropAt: number, p0: number): AudioFrame {
  const bps = bpm / 60, at = (x: number): number => 1024 + p0 + (x - T0) * bps;
  const bp = at(t), bi = Math.floor(bp), ph = bp - bi;
  const crossed = t > prevT && Math.floor(at(prevT)) !== bi;
  const drop = dropAt >= 0 && prevT < dropAt && t >= dropAt;
  const sinceDrop = dropAt >= 0 && t >= dropAt ? t - dropAt : 99;
  return {
    time: t, dt: Math.max(0, t - prevT), bpm, beatPos: bp, beatPhase: ph, beatIndex: bi,
    beatInBar: ((bi % 4) + 4) % 4, barPhase: ((((bi % 4) + 4) % 4) + ph) / 4, beat: Math.exp(-ph * 5),
    kick: intensity > 0.3 ? Math.exp(-ph * 8) : 0, bass: 0.7, mid: 0.5, high: 0.4, level: 0.6, intensity,
    dropFlash: sinceDrop < 99 ? Math.exp(-sinceDrop / 0.7) : 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: intensity < 0.3, onBeat: crossed, onKick: crossed && intensity > 0.3,
    onBar: crossed && bi % 4 === 0, onPhrase: crossed && bi % 16 === 0, onDrop: drop, onBreakdown: false,
  };
}

/** One frame of the scene: its time, and the change's fields over AT_REST. */
function frameAt(t: number, prevT: number, bpm: number, intensity: number, dropAt: number, mv: Move, p0 = 0): Frame {
  const a = clock(t, prevT, bpm, intensity, dropAt, p0);
  const st = t - T0;
  return Object.assign({
    audio: a, t: st, beats: st * bpm / 60, travel: 300 + st * bpm / 60 * Math.min(1, 0.12 + 0.9 * intensity),
    dt: a.dt, colors: COLORS, variant: 6,
  }, AT_REST, mv) as Frame;
}

// Everything the scene holds that a frame can change: every number, flag, vector, colour, quaternion and matrix
// reachable from it (its scene graph, uniforms, materials, lights, camera and its own state), in a fixed order.
// Left out: ids (they differ between two scenes), geometry and textures (made once), functions, and the scratch
// vectors a frame writes before it reads them (the choreography's v1, v2, q2, q3, e1; the scene's tmpC).
const SKIP = new Set(['uuid', 'id', 'parent', 'geometry', 'image', 'source', 'data', '_listeners', 'userData', 'onBeforeCompile',
  'v1', 'v2', 'q2', 'q3', 'e1', 'tmpC']);
function walk(o: unknown, path: string, seen: Set<unknown>, vals: number[], paths: string[] | null): void {
  if (typeof o === 'number') { vals.push(o); if (paths) paths.push(path); return; }
  if (typeof o === 'boolean') { vals.push(o ? 1 : 0); if (paths) paths.push(path); return; }
  if (!o || typeof o !== 'object' || seen.has(o)) return;
  if (ArrayBuffer.isView(o) || o instanceof THREE.BufferGeometry || o instanceof THREE.Texture || o instanceof THREE.RenderTarget) return;
  if (o instanceof Map || o instanceof Set) return;
  seen.add(o);
  for (const k of Object.keys(o)) {
    if (SKIP.has(k)) continue;
    walk((o as Record<string, unknown>)[k], path + '.' + k, seen, vals, paths);
  }
}
function snap(s: Letters, paths: string[] | null = null): number[] {
  const vals: number[] = [];
  walk(s, 'letters', new Set(), vals, paths);
  return vals;
}
function firstDiff(a: number[], b: number[], s: Letters, tol: number): string | null {
  if (a.length !== b.length) return 'the scene holds ' + a.length + ' values, its twin ' + b.length;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (!(d <= tol * (1 + Math.abs(b[i])))) {
      const paths: string[] = [];
      snap(s, paths);
      return paths[i] + ': ' + a[i] + ' (its twin ' + b[i] + ')';
    }
  }
  return null;
}

type MoveAt = (beat: number) => Move;
interface Plan { secs: number; mv: MoveAt; dropAt?: number; intensity?: (beat: number) => number }

/**
 * Two scenes on one clock, frame for frame, each with its own moves: the first frame from `compareFrom` on that
 * they differ in. (From the frame after the move is back: three's camera.matrix holds the last frame's look until
 * the renderer brings it up to date, so on the very frame the move returns it still has the moved one.)
 */
function twins(bpm: number, a: Plan, b: Plan, compareFrom: number): string | null {
  const sa = new Letters(), sb = new Letters();
  sa.enter(); sb.enter();
  const n = Math.round(a.secs * FPS);
  let prev = T0 - DT;
  for (let i = 0; i < n; i++) {
    const t = T0 + i * DT;
    const beat = (t - T0) * bpm / 60;
    const ia = a.intensity ? a.intensity(beat) : 0.9, ib = b.intensity ? b.intensity(beat) : 0.9;
    sa.update(frameAt(t, prev, bpm, ia, a.dropAt ?? -1, a.mv(beat)));
    sb.update(frameAt(t, prev, bpm, ib, b.dropAt ?? -1, b.mv(beat)));
    prev = t;
    if (beat >= compareFrom + 1.01 * DT * bpm / 60) {
      const d = firstDiff(snap(sa), snap(sb), sa, 1e-9);
      if (d) return 'beat ' + beat.toFixed(2) + ': ' + d;
    }
  }
  return null;
}

const clamp = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** A move that runs from 0 towards 1 over its beats from `from`, up to `peak`, then back to 0 in `back` beats. */
function excursion(from: number, beats: number, peak: number, back: number): (beat: number) => number {
  return function (b: number): number {
    const up = peak * beats;
    if (b < from) return 0;
    if (b < from + up) return (b - from) / beats;
    return clamp(peak - (b - from - up) * peak / back);
  };
}
const REST: MoveAt = () => ({});
const OWN_EXIT = (x: (b: number) => number): MoveAt => (b) => ({ own: true, moment: 'break', moveBeats: 8, exit: x(b), arrive: 1 });
const OWN_IN = (moment: Moment, beats: number, x: (b: number) => number): MoveAt => (b) => ({ own: true, moment, moveBeats: beats, exit: 0, arrive: x(b) });

test('Letters: at rest the scene is its usual one (an own move at exit 0 or arrive 1; a change it is not own for)', () => {
  const quiet = (b: number): number => (b < 8 ? 0.9 : 0.2);   // the music goes into a breakdown half way
  const rows: Array<[string, MoveAt]> = [
    ['own exit at exit 0', () => ({ own: true, moment: 'break', moveBeats: 8, exit: 0, arrive: 1 })],
    ['own drop entrance at arrive 1', () => ({ own: true, moment: 'drop', moveBeats: 1, exit: 0, arrive: 1 })],
    ['own phrase entrance at arrive 1', () => ({ own: true, moment: 'phrase', moveBeats: 3, exit: 0, arrive: 1 })],
    ['own return entrance at arrive 1', () => ({ own: true, moment: 'return', moveBeats: 3, exit: 0, arrive: 1 })],
    // the page's hand-over runs exit / arrive over its MIX: the show draws its usual picture under it
    ['a phrase exit it is not own for', (b) => ({ own: false, moment: 'phrase', moveBeats: 4, exit: clamp(b / 4), arrive: 1 })],
    ['a manual entrance it is not own for', (b) => ({ own: false, moment: 'manual', moveBeats: 1, exit: 0, arrive: clamp(b) })],
    ['a break exit it is not own for', (b) => ({ own: false, moment: 'break', moveBeats: 16, exit: clamp(b / 16), arrive: 1 })],
  ];
  const bad: string[] = [];
  for (const [name, mv] of rows) {
    const d = twins(128, { secs: 8, mv, intensity: quiet }, { secs: 8, mv: REST, intensity: quiet }, 0);
    if (d) bad.push(name + ': ' + d);
  }
  assert.deepEqual(bad, []);
});

test('Letters: a move run part way and back leaves the scene where it would be had it never moved, frame for frame', () => {
  const bad: string[] = [];
  for (const bpm of [120, 174]) {
    // a breakdown's change called off: the exit to 0.6 and back within 4 beats, the kick back meanwhile
    const brk = (b: number): number => (b < 2 ? 0.9 : b < 7 ? 0.2 : 0.9);
    const exitBack = excursion(2, 8, 0.6, 4);
    let d = twins(bpm, { secs: 9, mv: (b) => (b >= 2 && b < 2 + 4.8 + 4 ? OWN_EXIT(exitBack)(b) : {}), intensity: brk },
      { secs: 9, mv: REST, intensity: brk }, 2 + 4.8 + 4);
    if (d) bad.push(bpm + ' BPM, exit 0 to 0.6 and back: ' + d);
    // an entrance called off (a return the music takes back), or interrupted (its arrive runs back to 0)
    for (const [moment, beats] of [['return', 3], ['phrase', 3], ['drop', 1]] as Array<[Moment, number]>) {
      const inBack = excursion(1, beats, 0.4, 3);
      d = twins(bpm, { secs: 7, mv: OWN_IN(moment, beats, inBack) }, { secs: 7, mv: OWN_IN(moment, beats, () => 0) }, 1 + 0.4 * beats + 3);
      if (d) bad.push(bpm + ' BPM, ' + moment + ' entrance 0 to 0.4 and back: ' + d);
    }
  }
  assert.deepEqual(bad, []);
});

test('Letters: every level of the own move is monotone in it, exact at its ends, and lands a group a beat', () => {
  const m = new OwnMove();
  const f = Object.assign({}, AT_REST) as Frame;
  const LEVELS = ['beams', 'gates', 'floor', 'sky', 'chrome', 'lamps'] as const;
  const copy = (): OwnMove => Object.assign(new OwnMove(), m, { fly: m.fly.slice(), land: m.land.slice(), lit: m.lit.slice() });
  const rest = (): string[] => {
    const bad: string[] = [];
    if (m.drift !== 0 || m.entering || m.punch !== 0 || m.ghost !== 0) bad.push('drift/entering/punch/ghost not at rest');
    for (const k of LEVELS) if (m[k] !== 1) bad.push(k + ' ' + m[k]);
    for (let g = 0; g < 3; g++) if (m.fly[g] !== 0 || m.lit[g] !== 0) bad.push('group ' + g + ' fly ' + m.fly[g] + ' lit ' + m.lit[g]);
    return bad;
  };
  m.read(f);
  assert.deepEqual(rest(), [], 'AT_REST');
  // the exit: everything goes one way as the word comes undone
  Object.assign(f, { own: true, moment: 'break', moveBeats: 8, arrive: 1 });
  let prev: OwnMove | null = null;
  for (let i = 0; i <= 200; i++) {
    f.exit = i / 200;
    m.read(f);
    if (i === 0) assert.deepEqual(rest(), [], 'exit 0');
    if (prev) {
      assert.ok(m.drift >= prev.drift && m.ghost >= prev.ghost, 'exit ' + f.exit + ': the drift or the hologram went back');
      for (const k of LEVELS) assert.ok(m[k] <= prev[k], 'exit ' + f.exit + ': ' + k + ' came back up');
    }
    prev = copy();
  }
  assert.equal(m.drift, 1, 'undone at exit 1');
  for (const k of LEVELS) assert.equal(m[k], 0, k + ' is out at exit 1');
  // the entrances: everything goes the other way as the word comes together
  for (const [moment, beats] of [['drop', 1], ['phrase', 3], ['return', 3], ['return', 1.71]] as Array<[Moment, number]>) {
    Object.assign(f, { own: true, moment, moveBeats: beats, exit: 0 });
    prev = null;
    const landed = [-1, -1, -1];
    for (let i = 0; i <= 600; i++) {
      f.arrive = i / 600;
      m.read(f);
      const tag = moment + ' over ' + beats + ' beats, arrive ' + f.arrive.toFixed(3);
      if (i === 0) for (let g = 0; g < 3; g++) assert.equal(m.fly[g], 1, tag + ': group ' + g + ' starts out');
      if (i === 600) assert.deepEqual(rest(), [], tag);
      if (prev && i < 600) {
        for (let g = 0; g < 3; g++) assert.ok(m.fly[g] <= prev.fly[g], tag + ': group ' + g + ' flew back out');
        for (const k of LEVELS) assert.ok(m[k] >= prev[k], tag + ': ' + k + ' went down');
        assert.ok(m.ghost <= prev.ghost && m.punch <= prev.punch, tag + ': the hologram or the punch came back up');
      }
      for (let g = 0; g < 3; g++) if (landed[g] < 0 && m.fly[g] === 0) landed[g] = f.arrive;
      prev = copy();
    }
    if (beats >= 3) {
      // a landing on each beat of the move: the outer letters, then P and E, the H on the last
      for (let g = 0; g < 3; g++) assert.ok(Math.abs(landed[g] - (g + 1) / 3) < 2 / 600, moment + ': group ' + g + ' landed at ' + landed[g]);
    } else if (beats <= 1) {
      for (let g = 0; g < 3; g++) assert.equal(landed[g], 1, moment + ': group ' + g + ' lands with the others at the end of its one beat');
    }
  }
  // the moves declared: the exit at a breakdown, the entrances on a drop (under a cut), a phrase and a return
  assert.deepEqual(new Letters().moves, {
    exit: { break: { own: 8, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, phrase: { own: 3, under: 'fade' }, return: { own: 3, under: 'fade' } },
  });
});

// The fastest a piece may move or turn in one frame of a move: the slam's own landing (it lands at full speed: its
// flight of one beat, from its farthest start, at twice its mean speed), or the phrase's own fastest frame. A jump
// (a piece put out or home in one frame) is many times more.
const FLY_MAX = Math.max(...SHAPES.map((p) => p.fly.length()));
const SPIN_MAX = Math.max(...SHAPES.map((p) => Math.abs(p.spin)));
const stepBound = (bpm: number): number => Math.max(MOVE_BOUND * TOL, 2 * 1.1 * FLY_MAX * bpm / 60 / FPS);
const turnBound = (bpm: number): number => Math.max(TURN_BOUND * TOL, 2 * 1.1 * SPIN_MAX * bpm / 60 / FPS);

/**
 * A whole move played at bpm, with a frame of dt 0 and a stall in it: every value finite and bounded. The scene
 * comes on at T0 as the engine brings it (on a drop, on the drop's kick), the move from `start` beats on.
 */
function whole(bpm: number, mv: MoveAt, beats: number, drop: boolean, start: number): string[] {
  const s = new Letters();
  s.enter();
  const pcs = (s as unknown as { pieces: Array<{ mesh: THREE.Mesh }> }).pieces;
  const bad: string[] = [];
  const bps = bpm / 60;
  const end = (start + beats + 3) / bps;
  const prevPos = pcs.map(() => new THREE.Vector3());
  const prevQ = pcs.map(() => new THREE.Quaternion());
  let t = T0, prev = T0 - DT, n = 0, maxStep = 0, maxTurn = 0, zeroDt = 0, stalls = 0;
  const dropAt = drop ? T0 : -1;
  while (t < T0 + end) {
    const beat = (t - T0) * bps;
    s.update(frameAt(t, prev, bpm, 0.9, dropAt, mv(beat - start)));
    const vals = snap(s);
    for (let i = 0; i < vals.length; i++) {
      if (!Number.isFinite(vals[i])) { const p: string[] = []; snap(s, p); bad.push('beat ' + beat.toFixed(2) + ': ' + p[i] + ' = ' + vals[i]); break; }
    }
    const stalled = t - prev > 0.05;
    for (let i = 0; i < pcs.length; i++) {
      const q = pcs[i].mesh.position;
      if (Math.abs(q.x) > 24 || q.y < -1.75 || q.y > 16 || q.z < -40 || q.z > 9) bad.push('beat ' + beat.toFixed(2) + ': piece ' + i + ' at ' + q.toArray().map((v) => v.toFixed(2)).join(', '));
      if (n > 0 && !stalled) {
        maxStep = Math.max(maxStep, q.distanceTo(prevPos[i]));
        maxTurn = Math.max(maxTurn, pcs[i].mesh.quaternion.angleTo(prevQ[i]));
      }
      prevPos[i].copy(q); prevQ[i].copy(pcs[i].mesh.quaternion);
    }
    const fov = s.camera.fov;
    if (!(fov >= 30 && fov <= 56)) bad.push('beat ' + beat.toFixed(2) + ': fov ' + fov);
    n++;
    prev = t;
    // one frame of dt 0 a third of the way in, one stall of 0.4 s two thirds of the way in
    const k = (beat - start) / beats, half = bps * DT / beats / 2;
    if (zeroDt === 0 && Math.abs(k - 0.33) < half) zeroDt++;
    else if (stalls === 0 && Math.abs(k - 0.66) < half) { stalls++; t += 0.4; }
    else t += DT;
  }
  if (zeroDt !== 1 || stalls !== 1) bad.push(bpm + ' BPM: the run had ' + zeroDt + ' frames of dt 0 and ' + stalls + ' stalls');
  if (maxStep > stepBound(bpm)) bad.push(bpm + ' BPM: a piece moved ' + maxStep.toFixed(3) + ' in one frame (bound ' + stepBound(bpm).toFixed(3) + ')');
  if (maxTurn > turnBound(bpm)) bad.push(bpm + ' BPM: a piece turned ' + maxTurn.toFixed(3) + ' rad in one frame (bound ' + turnBound(bpm).toFixed(3) + ')');
  return bad;
}

for (const bpm of [120, 128, 140, 174]) {
  test('Letters: a whole own exit and a whole own entrance at ' + bpm + ' BPM (dt 0 and a stall): finite and bounded', () => {
    const bad: string[] = [];
    const ramp = (beats: number) => (b: number): number => clamp(b / beats);
    bad.push(...whole(bpm, (b) => (b < 0 ? {} : OWN_EXIT(ramp(8))(b)), 8, false, 1));
    bad.push(...whole(bpm, OWN_IN('drop', 1, ramp(1)), 1, true, 0));
    bad.push(...whole(bpm, OWN_IN('phrase', 3, ramp(3)), 3, false, 1));   // after the hand-over's beat
    bad.push(...whole(bpm, OWN_IN('return', 3, ramp(3)), 3, false, 1));
    assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
  });
}

test('Letters: an own entrance lands with one lock-in, wherever in the phrase it comes; a move run back lands none', () => {
  /** The scene comes on p0 beats into a phrase and plays for some beats: its lock-ins and its bang. */
  const play = (mv: MoveAt, drop: boolean, beats: number, p0: number): { impacts: number[]; maxB: number } => {
    const s = new Letters();
    s.enter();
    const ch = (s as unknown as { ch: Choreo }).ch;
    const out = { impacts: [] as number[], maxB: 0 };
    const bpm = 128, bps = bpm / 60;
    let prev = T0 - DT;
    for (let i = 0; i < Math.round(beats / bps * FPS); i++) {
      const t = T0 + i * DT, beat = i * DT * bps;
      s.update(frameAt(t, prev, bpm, 0.9, drop ? T0 : -1, mv(beat), p0));
      if (ch.impact) out.impacts.push(beat);
      out.maxB = Math.max(out.maxB, ch.B);
      prev = t;
    }
    return out;
  };
  // [moment, its beats, the hand-over's beats before it (the engine's MIX), where in the phrase the change starts]
  const ROWS: Array<[Moment, number, number, number]> = [
    ['drop', 1, 0, 0],                                        // a drop's kick is the phrase's one
    ['phrase', 3, 1, 0],                                      // a phrase's change starts on the phrase line
    ['return', 3, 1, 0], ['return', 3, 1, 4], ['return', 3, 1, 8], ['return', 3, 1, 12],   // a return on any bar line
  ];
  const bad: string[] = [];
  for (const [moment, beats, mix, p0] of ROWS) {
    const tag = moment + ' from beat ' + p0 + ' of the phrase';
    const lands = mix + beats;
    const r = play(OWN_IN(moment, beats, (b) => clamp((b - mix) / beats)), moment === 'drop', lands + 6, p0);
    if (r.impacts.length !== 1) bad.push(tag + ': lock-ins at ' + r.impacts.map((b) => b.toFixed(2)).join(', '));
    else if (Math.abs(r.impacts[0] - lands) > 0.05) bad.push(tag + ': the lock-in at beat ' + r.impacts[0].toFixed(2) + ', not where it lands (' + lands + ')');
    if (r.maxB !== 0) bad.push(tag + ': the entering burst played under the own entrance');
    const back = play(OWN_IN(moment, beats, excursion(mix, beats, 0.4, 3)), moment === 'drop', lands + 6, p0);
    if (back.impacts.length) bad.push(tag + ', run back: lock-ins at ' + back.impacts.map((b) => b.toFixed(2)).join(', '));
  }
  // an exit run back: the phrase's own lock-ins as a scene that never moved has them, and no more
  for (const p0 of [0, 4, 8, 12]) {
    const exitBack = play(OWN_EXIT(excursion(0, 8, 0.6, 4)), false, 12, p0).impacts.map((b) => b.toFixed(3)).join(', ');
    const never = play(REST, false, 12, p0).impacts.map((b) => b.toFixed(3)).join(', ');
    if (exitBack !== never) bad.push('exit run back from beat ' + p0 + ': lock-ins at ' + exitBack + ' (never moved: ' + never + ')');
  }
  // a plain entrance (one it is not own for) bursts and lands as before
  const plain = play((b) => ({ own: false, moment: 'manual', moveBeats: 1, exit: 0, arrive: clamp(b) }), true, 4, 0);
  if (!(plain.maxB > 1)) bad.push('the plain drop entrance did not burst');
  assert.deepEqual(bad, []);
});

// ---- 5. Round 2 of PR 62 ----

type Uniforms = Record<string, { value: unknown }>;
interface Inside {
  ch: Choreo; sparkU: Uniforms; flareU: Uniforms; floorU: Uniforms; ghostU: Uniforms;
  pieces: Array<{ mesh: THREE.Mesh; letter: number }>;
}
const inside = (s: Letters): Inside => s as unknown as Inside;
const num = (u: Uniforms, k: string): number => u[k].value as number;
const vy = (u: Uniforms, k: string): number => (u[k].value as THREE.Vector2).y;

test('Letters: the light of what happens to the word is seen only as much as the word is home (class table)', () => {
  // Two scenes on one clock: both come on in bar 4 and lock in on the one (beat 4) with the kick on every beat; from
  // beat 3.5 one holds its own exit at x (the word home by 1 - drift), the other rests. Every row is the light of
  // something that happens to the word, worked out from the uniforms; it must be home x what the resting one shows.
  // (The floor's reflection draws the same materials with the same uniforms, so it follows each row.)
  const ROWS: Array<[string, (s: Letters) => number]> = [
    ['sparks (their amount)', (s) => { const u = inside(s).sparkU; return u.uAmt ? num(u, 'uAmt') : NaN; }],
    ['sparks (their colours carry no part of it)', (s) => { const u = inside(s).sparkU; return (u.uHot.value as THREE.Color).r + (u.uCool.value as THREE.Color).g; }],
    ['the lock-in streak', (s) => num(inside(s).flareU, 'uAmt')],
    ['the floor shockwave', (s) => vy(inside(s).floorU, 'uShock')],
    ['the floor kick ring (over the floor level)', (s) => vy(inside(s).floorU, 'uRing') / Math.max(inside(s).ch.mv.floor, 1e-9)],
    ['the hologram lock-in flash', (s) => num(inside(s).ghostU, 'uAmt') - inside(s).ch.mv.ghost - 0.1 - 0.32 * clamp(inside(s).ch.apart)],
    ['the hologram lock-in ripple', (s) => { const a = (s as unknown as { last: AudioFrame }).last; return num(inside(s).ghostU, 'uRipple') - 0.6 * inside(s).ch.mv.ghost - 0.4 * a.kick * a.intensity; }],
  ];
  // which rows are the same at every home (the colours: the amount carries home)
  const FLAT = new Set(['sparks (their colours carry no part of it)']);
  const bad: string[] = [];
  const lit = ROWS.map(() => 0);
  for (const [x, home] of [[0, 1], [0.5, 0.5], [1, 0]]) {
    const sa = new Letters(), sb = new Letters();
    sa.enter(); sb.enter();
    let prev = T0 - DT;
    for (let i = 0; i < Math.round(7 / (128 / 60) * FPS); i++) {
      const t = T0 + i * DT, beat = i * DT * 128 / 60;
      const fa = frameAt(t, prev, 128, 0.9, -1, beat >= 3.5 && x > 0 ? { own: true, moment: 'break', moveBeats: 8, exit: x, arrive: 1 } : {}, 12);
      const fb = frameAt(t, prev, 128, 0.9, -1, {}, 12);
      (sa as unknown as { last: AudioFrame }).last = fa.audio; (sb as unknown as { last: AudioFrame }).last = fb.audio;
      sa.update(fa); sb.update(fb);
      prev = t;
      if (beat < 3.6) continue;
      if (Math.abs(inside(sa).ch.mv.home - home) > 1e-12) { bad.push('x ' + x + ': home ' + inside(sa).ch.mv.home); break; }
      ROWS.forEach(([name, get], k) => {
        const moved = get(sa), rest = get(sb);
        lit[k] = Math.max(lit[k], Math.abs(rest));
        const want = FLAT.has(name) ? rest : rest * home;
        if (!(Math.abs(moved - want) <= 1e-9 * (1 + Math.abs(rest)))) bad.push('home ' + home + ', beat ' + beat.toFixed(2) + ': ' + name + ' ' + moved + ' (want ' + want + ')');
      });
    }
  }
  ROWS.forEach(([name], k) => { if (!(lit[k] > 0.05)) bad.push(name + ': never lit in the run (' + lit[k] + ')'); });
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
});

/** The members the choreography keeps between frames, as one list of numbers (its own clock left out: declared). */
const CARRIED = new Set(['lastBeats']);
function members(ch: Choreo, paths: string[] | null = null): number[] {
  const vals: number[] = [];
  const seen = new Set<unknown>();
  for (const k of Object.keys(ch)) {
    if (SKIP.has(k) || CARRIED.has(k) || k === 'mv') continue;
    walk((ch as unknown as Record<string, unknown>)[k], 'ch.' + k, seen, vals, paths);
  }
  return vals;
}

test('Letters: on the first frame of an entrance its choreography is a fresh one, whichever way the show comes in (class table)', () => {
  const BPM = 128, BPS = BPM / 60;
  const ENTER = 3, MIX = 1;                                  // its own return entrance: a beat's hand-over, then 3
  const arriveAt = (b: number): number => clamp((b - MIX) / ENTER);
  /** One visit plan: frames at beat b of the clock, each seen or not, with its move. */
  interface Visit { p0: number; enter: boolean; seen: (b: number) => boolean; mv: (b: number) => Move; from: number; secs: number }
  /** Play a visit; return the members on the first frame of the entrance (at beat `from`) and what the landing did. */
  const play = (v: Visit) => {
    const s = new Letters();
    s.enter();
    const ch = inside(s).ch;
    let first: number[] | null = null, firstPaths: string[] = [];
    const out = { first: [] as number[], paths: [] as string[], impacts: [] as number[], apartAtLanding: NaN, sparksAlive: 0 };
    for (let i = 0; i < Math.round(v.secs * FPS); i++) {
      const t = T0 + i * DT, b = i * DT * BPS;
      if (!v.seen(b)) continue;                            // the page works out only the shows it shows (its clock runs on)
      s.update(frameAt(t, t - DT, BPM, 0.9, -1, v.mv(b), v.p0));
      if (b >= v.from && !first) {
        firstPaths = [];
        first = members(ch, firstPaths);
        // bursts of the last visit still alive (one fired on this very frame is the new visit's)
        const bt = inside(s).sparkU.uBT.value as number[];
        out.sparksAlive = bt.filter((x) => x > -99 && x < t - T0 - 1e-9 && (t - T0) - x < 1.5).length;
      }
      if (b >= v.from && ch.impact) out.impacts.push(b - v.from);
      if (b >= v.from + MIX + ENTER && !(out.apartAtLanding === out.apartAtLanding)) out.apartAtLanding = ch.apart;
    }
    out.first = first || []; out.paths = firstPaths;
    return out;
  };
  const bad: string[] = [];
  const STEP = DT * BPS;                                   // beats a frame
  for (const P of [0, 4, 8, 12]) {
    for (const L of [0, 4, 8, 12]) {
      // (b) its old slot brought back with no enter(): it played from the phrase line, left at a breakdown (its own
      // exit of 8 beats ending L beats into a phrase), was not seen, and comes back P beats into a later phrase
      const exitFrom = 16 + L - 8, gone = 16 + L, back = gone + 4 + ((((P - L - 4) % 16) + 16) % 16);
      // (a) a new slot with enter(), on the same beat of the same phrase as (b)'s first frame back
      const off = Math.ceil(back / STEP - 1e-9) * STEP - back;
      const fresh = play({ p0: P + off, enter: true, seen: () => true, mv: (b) => OWN_IN('return', ENTER, (x) => arriveAt(x + off))(b), from: 0, secs: 6 / BPS });
      if (fresh.impacts.length !== 1 || Math.abs(fresh.impacts[0] + off - MIX - ENTER) > 0.05) bad.push('new slot at ' + P + ': lock-ins ' + fresh.impacts.map((x) => x.toFixed(2)));
      const old = play({
        p0: 0, enter: false,
        seen: (b) => b < gone || b >= back,
        mv: (b) => (b < exitFrom ? {} : b < gone ? OWN_EXIT((x) => clamp((x - exitFrom) / 8))(b) : OWN_IN('return', ENTER, (x) => arriveAt(x - back))(b)),
        from: back, secs: (back + 6) / BPS,
      });
      const tag = 'left at ' + L + ', back at ' + P;
      if (old.impacts.length !== 1 || Math.abs(old.impacts[0] - MIX - ENTER) > 0.05) bad.push(tag + ': lock-ins at ' + old.impacts.map((x) => x.toFixed(2)).join(', '));
      if (!(old.apartAtLanding < 0.15)) bad.push(tag + ': apart ' + old.apartAtLanding.toFixed(2) + ' where it lands');
      if (old.sparksAlive) bad.push(tag + ': ' + old.sparksAlive + ' spark bursts of the last visit alive');
      for (let k = 0; k < fresh.first.length; k++) {
        if (old.first.length !== fresh.first.length) { bad.push(tag + ': member count'); break; }
        if (Math.abs(old.first[k] - fresh.first[k]) > 1e-9 * (1 + Math.abs(fresh.first[k]))) { bad.push(tag + ': ' + fresh.paths[k] + ' ' + old.first[k] + ' (fresh ' + fresh.first[k] + ')'); break; }
      }
    }
  }
  // (c) an exit called off that never left: back at exit 0 it is the scene that never moved
  const brk = (b: number): number => (b < 2 ? 0.9 : b < 7 ? 0.2 : 0.9);
  const exitBack = excursion(2, 8, 0.6, 4);
  const d = twins(BPM, { secs: 7, mv: (b) => (b >= 2 && b < 10.8 ? OWN_EXIT(exitBack)(b) : {}), intensity: brk },
    { secs: 7, mv: REST, intensity: brk }, 10.8);
  if (d) bad.push('exit called off: ' + d);
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
});

test('Letters: no piece goes into the floor in any own move, whatever its turn (class table)', () => {
  const corner = new THREE.Vector3();
  const lowest = (m: THREE.Mesh): number => {
    const bb = m.geometry.boundingBox!;
    let low = Infinity;
    for (let c = 0; c < 8; c++) {
      corner.set(c & 1 ? bb.max.x : bb.min.x, c & 2 ? bb.max.y : bb.min.y, c & 4 ? bb.max.z : bb.min.z).applyQuaternion(m.quaternion).add(m.position);
      low = Math.min(low, corner.y);
    }
    return low;
  };
  const ramp = (beats: number) => (b: number): number => clamp(b / beats);
  const MOVES: Array<[string, MoveAt, number]> = [
    ['exit', (b) => (b < 0 ? {} : OWN_EXIT(ramp(8))(b)), 8],
    ['drop', OWN_IN('drop', 1, ramp(1)), 1],
    ['phrase', OWN_IN('phrase', 3, ramp(3)), 3],
    ['return', OWN_IN('return', 3, ramp(3)), 3],
  ];
  const bad: string[] = [];
  for (const [name, mv, beats] of MOVES) {
    for (const variant of [4, 5, 6, 7]) {
      for (const p0 of [0, 8]) {
        const s = new Letters();
        s.enter();
        let prev = T0 - DT, worst = Infinity, at = '';
        for (let i = 0; i < Math.round((beats + 2) / (174 / 60) * FPS); i++) {
          const t = T0 + i * DT, b = i * DT * 174 / 60;
          const f = frameAt(t, prev, 174, 0.9, name === 'drop' ? T0 : -1, mv(b), p0);
          f.variant = variant;
          s.update(f);
          prev = t;
          inside(s).pieces.forEach((p, k) => { const y = lowest(p.mesh); if (y < worst) { worst = y; at = 'piece ' + k + ' at beat ' + b.toFixed(2); } });
        }
        if (worst < -1.75 - 1e-6) bad.push(name + ', variant ' + variant + ', from ' + p0 + ': ' + at + ' reaches ' + worst.toFixed(3) + ' (the floor is at -1.75)');
      }
    }
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
});

// ---- 6. Round 3 of PR 62: every way Letters comes to be seen again (one table) ----
// Ways: a new slot with enter(); its old slot back with no enter(); an own exit called off before it went unseen;
// an own exit called off after it went unseen (2 to 14 unseen beats, the rehearsal's 12.6 among them); a set
// hand-over called off; a key that settles it mid-change (seen, after it went unseen, or mid-entrance). Crossed with
// the phrase position at the frame it is seen again and with what it did on its last seen frame (at rest, a kick's
// pop alive, a lock-in's flash alive, in its phrase's break). Claims, every row: no entering burst starts from that
// frame on; every lock-in is one a never-moved Letters fires too, or the true landing of an entrance; a show that
// went unseen shows on that frame what a fresh show shows (the choreography's members and its own per-visit state;
// carried on purpose: the kick chase's next letter, the spark slot, the camera's sway clock and the beams' angles);
// a show seen all along is, from the frame its move is gone, the never-moved Letters exactly; the word is assembled
// where an entrance ends, and where an exit comes home its phrase is the never-moved one's.

interface Visible { pops: number[]; pieces: Array<{ glow: number }>; shake: number; kickAt: number; sweepAt: number; kickRing: number; lastVariant: number; cam: Record<string, number>; camT: Record<string, number> }
const vis = (s: Letters): Visible => s as unknown as Visible;
/** What a show shows of its last visit: the choreography's members and its own per-visit state, as numbers. */
function visit(s: Letters, t: number, paths: string[] | null = null): number[] {
  const ch = inside(s).ch, v = vis(s);
  const vals = members(ch, paths);
  const add = (name: string, x: number): void => { vals.push(x); if (paths) paths.push(name); };
  v.pops.forEach((x, i) => add('pops.' + i, x));
  v.pieces.forEach((p, i) => add('glow.' + i, p.glow));
  add('shake', v.shake); add('kickAt', v.kickAt); add('sweepAt', v.sweepAt); add('kickRing', v.kickRing); add('lastVariant', v.lastVariant);
  for (const k of ['yaw', 'h', 'dist', 'roll', 'fov']) { add('cam.' + k, v.cam[k]); add('camT.' + k, v.camT[k]); }
  const bt = inside(s).sparkU.uBT.value as number[];
  add('sparks of the last visit alive', bt.filter((x) => x > -99 && x < t - 1e-9 && t - x < 1.5).length);
  return vals;
}

type Way = 'new slot' | 'old slot back' | 'exit called off, seen' | 'exit called off, unseen' | 'set hand-over called off' | 'key, seen' | 'key, unseen' | 'key, mid-entrance';
interface Row {
  way: Way; name: string; p0: number; secs: number;
  at: (b: number) => { seen: boolean; mv: Move; int: number };
  enterAt?: number;          // the page calls enter() (a new slot) just before this beat; the slot's clock starts there
  B0: number;                // the beat of the frame it is seen again (or, seen all along, the frame its move is gone)
  unseen: boolean;           // it went unseen before B0
  landing?: number;          // an entrance's end: its lock-in, the word assembled
  homeAt?: number;           // an exit's end: its phrase is the never-moved one's
}

function playRow(r: Row): string[] {
  const BPM = 128, BPS = BPM / 60;
  const s = new Letters(), tw = new Letters();
  s.enter(); tw.enter();
  const bad: string[] = [];
  const twImp: number[] = [], sImp: number[] = [];
  let firstDone = false, slot0 = T0, entered = false, landChecked = false, homeChecked = false, lastIn: Move = {};
  for (let i = 0; i < Math.round(r.secs * FPS); i++) {
    const t = T0 + i * DT, b = i * DT * BPS;
    const at = r.at(b);
    tw.update(frameAt(t, t - DT, BPM, at.int, -1, {}, r.p0));
    if (inside(tw).ch.impact) twImp.push(b);
    if (r.enterAt !== undefined && !entered && b >= r.enterAt) { s.enter(); entered = true; slot0 = t; }
    if (!at.seen) continue;
    const f = frameAt(t, t - DT, BPM, at.int, -1, at.mv, r.p0);
    if (entered) { f.t = t - slot0; f.beats = (t - slot0) * BPS; }   // a new slot's clock starts at its enter()
    // the values a show carries on purpose from visit to visit, as they were before this frame
    const before: Record<string, number> = {};
    for (const k of ['chase', 'slot', 'camClock']) before[k] = (s as unknown as Record<string, number>)[k];
    s.update(f);
    lastIn = at.mv;
    const ch = inside(s).ch;
    if (ch.impact) sImp.push(b);
    if (b >= r.B0 - 1e-9 && ch.B > 0) bad.push(r.name + ': an entering burst at beat ' + b.toFixed(2) + ' (B ' + ch.B.toFixed(2) + ')');
    // seen all along: compared from the frame after its move is gone (three's camera.matrix lags lookAt a frame)
    const cmpAt = r.unseen || r.enterAt !== undefined ? r.B0 : r.B0 + 1.01 * DT * BPS;
    if (b >= cmpAt - 1e-9 && !firstDone) {
      firstDone = true;
      const fl = 'own ' + !!f.own + ', exit ' + f.exit.toFixed(2) + ', arrive ' + f.arrive.toFixed(2) + ', ' + (f.moment || 'no moment') + ', p16 ' + (((r.p0 + b) % 16 + 16) % 16).toFixed(1);
      if (r.unseen || r.enterAt !== undefined) {
        // what a fresh show shows on this frame: a new instance, entered, its plain-entrance burst not armed
        const ref = new Letters();
        ref.enter();
        (inside(ref).ch as unknown as { entering: boolean }).entering = false;
        for (const k of Object.keys(before)) (ref as unknown as Record<string, number>)[k] = before[k];
        ref.update(f);
        const paths: string[] = [];
        const got = visit(s, f.t, paths), want = visit(ref, f.t);
        for (let k = 0; k < want.length; k++) {
          if (!(Math.abs(got[k] - want[k]) <= 1e-9 * (1 + Math.abs(want[k])))) { bad.push(r.name + ' [' + fl + ']: ' + paths[k] + ' ' + got[k] + ' (a fresh show: ' + want[k] + ')'); break; }
        }
      } else {
        // seen all along: from the frame its move is gone it is the never-moved Letters, exactly
        const d = firstDiff(snap(s), snap(tw), s, 1e-9);
        if (d) bad.push(r.name + ' [' + fl + ']: ' + d);
      }
    }
    if (r.landing !== undefined && !landChecked && b >= r.landing) {
      landChecked = true;
      if (!(ch.apart < 0.15)) bad.push(r.name + ': apart ' + ch.apart.toFixed(2) + ' where the entrance ends');
    }
    if (r.homeAt !== undefined && !homeChecked && b >= r.homeAt) {
      homeChecked = true;
      if (Math.abs(ch.E - inside(tw).ch.E) > 0.02) bad.push(r.name + ': its phrase ' + ch.E.toFixed(3) + ' where its exit comes home (never moved: ' + inside(tw).ch.E.toFixed(3) + ')');
    }
  }
  void lastIn;
  if (!firstDone) bad.push(r.name + ': never seen again');
  // every lock-in from B0 on is the never-moved Letters' or the entrance's landing
  const half = 0.6 * DT * BPS;
  for (const x of sImp) {
    if (x < r.B0 - 1e-9) continue;
    const twin = twImp.some((y) => Math.abs(y - x) < half);
    const land = r.landing !== undefined && Math.abs(x - r.landing) < 2 * half;
    if (!twin && !land) bad.push(r.name + ': a lock-in at beat ' + x.toFixed(2) + ' that a never-moved Letters does not fire');
  }
  if (r.landing !== undefined && !sImp.some((x) => Math.abs(x - r.landing!) < 2 * half)) bad.push(r.name + ': no lock-in where the entrance lands');
  return bad;
}

/** Every row of the table. */
function seenAgainRows(): Row[] {
  const rows: Row[] = [];
  const ENTER = 3, MIX = 1;
  // what it did on its last seen frame: where in the phrase that frame is, and how loud the music was before it
  const LAST: Array<[string, number, number]> = [['at rest', 4.5, 0.2], ['a pop alive', 5.1, 0.9], ['a lock-in alive', 0.1, 0.9], ['in its break', 10.5, 0.9]];
  const mod16 = (x: number): number => ((x % 16) + 16) % 16;
  const ownIn = (moment: Moment, beats: number, from: number): ((b: number) => Move) => (b) => ({ own: true, moment, moveBeats: beats, exit: 0, arrive: clamp((b - from - (moment === 'drop' ? 0 : MIX)) / beats) });
  const ownOut = (x: number): Move => ({ own: true, moment: 'break', moveBeats: 8, exit: clamp(x), arrive: 1 });
  for (const [lastName, Lp, lint] of LAST) {
    const L = 32 + Lp;                                   // its last seen frame (p0 0: p16 of L is Lp)
    const pre = (b: number): number => (b < L ? lint : 0.9);
    for (const P of [0, 4, 8, 12]) {
      // a new slot with enter(), and its old slot back with no enter(): unseen from L, seen again at B0, P into a phrase
      let G = mod16(P - Lp); if (G < 4) G += 16;
      const B0 = L + G;
      for (const way of ['new slot', 'old slot back'] as Way[]) {
        const inn = ownIn('return', ENTER, B0);
        rows.push({ way, name: way + ', last ' + lastName + ', back at ' + P, p0: 0, secs: (B0 + 8) / (128 / 60), B0, unseen: true,
          enterAt: way === 'new slot' ? B0 - 0.5 : undefined, landing: B0 + MIX + ENTER,
          at: (b) => ({ seen: b < L || b >= B0, mv: b < B0 ? {} : inn(b), int: pre(b) }) });
      }
      // a key mid-entrance: the old slot back, then at arrive 0.5 the page settles it (AT_REST)
      {
        const inn = ownIn('return', ENTER, B0), snapAt = B0 + MIX + ENTER / 2;
        rows.push({ way: 'key, mid-entrance', name: 'key mid-entrance, last ' + lastName + ', back at ' + P, p0: 0, secs: (B0 + 8) / (128 / 60), B0, unseen: true,
          landing: snapAt, at: (b) => ({ seen: b < L || b >= B0, mv: b < B0 || b >= snapAt ? {} : inn(b), int: pre(b) }) });
      }
      // a key after it went unseen: it left by its own exit (seen to the end of the hand-over at L), the page settles it at B0
      {
        let g = mod16(P - Lp); if (g < 1) g += 16;
        const K = L + g;
        rows.push({ way: 'key, unseen', name: 'key after unseen, last ' + lastName + ', at ' + P, p0: 0, secs: (K + 6) / (128 / 60), B0: K, unseen: true, homeAt: K + 2,
          at: (b) => ({ seen: b < L || b >= K, mv: b < L - 9 || b >= K ? {} : ownOut((b - (L - 9)) / 8), int: pre(b) }) });
      }
    }
    // an own exit called off after it went unseen: out 8 and a beat's hand-over seen, U beats unseen, then it is seen
    // at exit 1 as the change runs back, and comes home in 2.5 beats (U 3.6 and 11: the rehearsal's 12.6 and a 20)
    for (const U of [2, 3.6, 6, 11, 14]) {
      const B0 = L + U;
      rows.push({ way: 'exit called off, unseen', name: 'exit called off after ' + U + ' unseen beats, last ' + lastName, p0: 0, secs: (B0 + 7) / (128 / 60), B0, unseen: true, homeAt: B0 + 3,
        at: (b) => ({ seen: b < L || b >= B0, mv: b < L - 9 ? {} : b < B0 ? ownOut((b - (L - 9)) / 8) : b < B0 + 0.3 ? ownOut(1) : b < B0 + 2.8 ? ownOut(1 - (b - B0 - 0.3) / 2.5) : {}, int: b < L - 9 ? lint : b < B0 ? (lint < 0.5 ? 0.15 : 0.9) : 0.9 }) });
    }
    // seen all along: an own exit called off (to 0.6 and back in 4 beats), a set hand-over called off, a key mid-exit
    for (const bk of [1, 4]) {
      const B0 = L + 4.8 + bk;
      rows.push({ way: 'exit called off, seen', name: 'exit called off seen (back in ' + bk + '), last ' + lastName, p0: 0, secs: (B0 + 4) / (128 / 60), B0, unseen: false,
        at: (b) => ({ seen: true, mv: b < L || b >= B0 ? {} : ownOut(b < L + 4.8 ? (b - L) / 8 : 0.6 - (b - L - 4.8) * 0.6 / bk), int: pre(b) }) });
    }
    rows.push({ way: 'set hand-over called off', name: 'set hand-over called off, last ' + lastName, p0: 0, secs: (L + 8) / (128 / 60), B0: L + 4, unseen: false,
      at: (b) => ({ seen: true, mv: b < L || b >= L + 4 ? {} : { own: false, moment: 'return', moveBeats: 4, exit: b < L + 2 ? (b - L) / 4 : 0.5 - (b - L - 2) / 4, arrive: 1 }, int: pre(b) }) });
    rows.push({ way: 'key, seen', name: 'key mid-exit seen, last ' + lastName, p0: 0, secs: (L + 8) / (128 / 60), B0: L + 4, unseen: false,
      at: (b) => ({ seen: true, mv: b < L || b >= L + 4 ? {} : ownOut((b - L) / 8), int: pre(b) }) });
  }
  // a new slot by a drop (the drop's kick is the phrase's one) and by a phrase change (from the phrase line)
  rows.push({ way: 'new slot', name: 'new slot by a drop', p0: 0, secs: 52 / (128 / 60), B0: 48, unseen: true, enterAt: 47.9, landing: 49,
    at: (b) => ({ seen: b < 36.5 || b >= 48, mv: b < 48 ? {} : ownIn('drop', 1, 48)(b), int: 0.9 }) });
  rows.push({ way: 'new slot', name: 'new slot by a phrase change', p0: 0, secs: 56 / (128 / 60), B0: 48, unseen: true, enterAt: 47.9, landing: 52,
    at: (b) => ({ seen: b < 36.5 || b >= 48, mv: b < 48 ? {} : ownIn('phrase', 3, 48)(b), int: 0.9 }) });
  return rows;
}

test('Letters: every way it comes to be seen again (class table)', () => {
  const rows = seenAgainRows();
  const bad: string[] = [];
  const ways = new Set<string>();
  // faults by way and by claim: rows failing / rows of the way
  const tally: Record<string, Record<string, number>> = {};
  const kind = (m: string): string => (m.indexOf('entering burst') >= 0 ? 'a burst' : m.indexOf('lock-in') >= 0 ? 'a lock-in' : m.indexOf('a fresh show') >= 0 ? 'not fresh' : m.indexOf('where the entrance ends') >= 0 ? 'not assembled' : m.indexOf('its phrase') >= 0 ? 'phrase off' : m.indexOf('never seen') >= 0 ? 'never seen' : 'not the never-moved one');
  for (const r of rows) {
    ways.add(r.way);
    const got = playRow(r);
    const t = tally[r.way] || (tally[r.way] = { rows: 0 });
    t.rows++;
    const kinds = new Set(got.map(kind));
    kinds.forEach((k) => { t[k] = (t[k] || 0) + 1; });
    bad.push(...got);
  }
  assert.equal(ways.size, 8, 'every way is in the table');
  assert.ok(rows.length >= 100, rows.length + ' rows');
  assert.deepEqual(bad.slice(0, 16), [], bad.length + ' faults in ' + rows.length + ' rows; rows failing by way and claim: ' + JSON.stringify(tally));
});

test('Letters: a lock-in or a kick does not light a piece that is out (a row of the home table)', () => {
  // a lock-in late in an own exit, a kick's pop on frame 0 of a drop entrance: the edges' flash is seen as much as home
  const bad: string[] = [];
  for (const [name, mv, p0] of [
    ['exit 0.9 at a lock-in', (b: number): Move => (b >= 3.5 ? OWN_EXIT(() => 0.9)(b) : {}), 12],
    ['a drop entrance on a kick', (b: number): Move => (b >= 3.98 ? OWN_IN('drop', 1, (x) => clamp(x - 3.98))(b) : {}), 12],
  ] as Array<[string, (b: number) => Move, number]>) {
    const s = new Letters();
    s.enter();
    for (let i = 0; i < Math.round(5 / (128 / 60) * FPS); i++) {
      const t = T0 + i * DT, b = i * DT * 128 / 60;
      s.update(frameAt(t, t - DT, 128, 0.9, -1, mv(b), p0));
      const home = inside(s).ch.mv.home, lit = inside(s).ch.mv.lit;
      (s as unknown as { pieces: Array<{ glow: number; pulse: { value: number }; group: number }> }).pieces.forEach((p, k) => {
        const want = Math.max(p.glow * home, lit[p.group]);
        if (Math.abs(p.pulse.value - want) > 1e-12) bad.push(name + ', beat ' + b.toFixed(2) + ', piece ' + k + ': pulse ' + p.pulse.value.toFixed(3) + ' at home ' + home.toFixed(3) + ' (want ' + want.toFixed(3) + ')');
      });
    }
  }
  assert.deepEqual(bad.slice(0, 8), [], bad.length + ' faults');
});

// ---- 7. Round 4 of PR 62: two rows of 'seen again', where it is seen all along through its entrance's start ----
// A visit is cleared once, on its first frame; a frame held at arrive 0 (the hand-over before its own entrance, or a
// called-off entrance run back down to 0 while it still fills the screen) clears nothing: the camera, the colour
// routing, the beams, the bar's sweep and the choreography's level glide on, and a kick's pop decays as it does.
interface Glide { cam: Record<string, number>; w: number[][]; beamAng: number[]; sweepAt: number; pops: number[] }
const glide = (s: Letters): Glide => s as unknown as Glide;

test('Letters: held at the start of its own entrance it clears nothing more (seen-again rows, round 4)', () => {
  const BPM = 128, BPS = BPM / 60, ENTER = 3, MIX = 1;
  const bad: string[] = [];
  // the largest step of a glide in one frame (each eases by 1 - exp(-dt k) of what is left, at most its full range)
  const STEP = { yaw: 0.05, h: 0.2, dist: 0.1, fov: 0.2, w: 0.04, beam: 0.15, amp: 1 - Math.exp(-DT / 0.25) + 1e-9 };
  // Row 1: a return into Letters (a beat's hand-over, then 3), called off at arrive 0.67 just before a phrase line:
  // the variant steps at the line, the change runs back (arrive to 0, then the hand-over back to 0)
  // Row 2: a kick inside the hand-over at arrive 0, and the music's level stepping there
  const ROWS: Array<[string, number, (b: number) => number, (b: number) => number]> = [
    ['a return called off across a phrase line', 13.5, (b) => (b < MIX ? 0 : b < MIX + 2 ? (b - MIX) / ENTER : clamp((MIX + 2 - (b - MIX - 2)) / ENTER - MIX / ENTER)), () => 0.9],
    ['a kick in the hand-over, the level stepping', 2.6, (b) => clamp((b - MIX) / ENTER), (b) => (b < 0.7 ? 0.9 : 0.4)],
  ];
  for (const [name, p0, arrive, level] of ROWS) {
    const s = new Letters();
    s.enter();
    const pcs = inside(s).pieces;
    const prevPos = pcs.map(() => new THREE.Vector3());
    let prev: { cam: Record<string, number>; w: number[][]; beam: number[]; sweepAt: number; amp: number; pops: number[] } | null = null;
    let kicked = -1;
    for (let i = 0; i < Math.round(6 / BPS * FPS); i++) {
      const t = T0 + i * DT, b = i * DT * BPS;
      const ar = arrive(b);
      const f = frameAt(t, t - DT, BPM, level(b), -1, { own: true, moment: 'return', moveBeats: ENTER, exit: 0, arrive: ar }, p0);
      f.variant = 6 + Math.floor((p0 + b) / 16);                  // the page bumps it on every phrase line
      s.update(f);
      const g = glide(s), ch = inside(s).ch;
      const now = { cam: Object.assign({}, g.cam), w: g.w.map((x) => x.slice()), beam: g.beamAng.slice(), sweepAt: g.sweepAt, amp: ch.amp, pops: g.pops.slice() };
      const tag = name + ', beat ' + b.toFixed(2) + ' (arrive ' + ar.toFixed(2) + ')';
      if (prev && i > 0) {
        if (Math.abs(now.cam.yaw - prev.cam.yaw) > STEP.yaw) bad.push(tag + ': the camera turned ' + (now.cam.yaw - prev.cam.yaw).toFixed(3) + ' rad in a frame');
        if (Math.abs(now.cam.h - prev.cam.h) > STEP.h) bad.push(tag + ': the camera rose ' + (now.cam.h - prev.cam.h).toFixed(3) + ' in a frame');
        if (Math.abs(now.cam.dist - prev.cam.dist) > STEP.dist) bad.push(tag + ': the camera moved ' + (now.cam.dist - prev.cam.dist).toFixed(3) + ' in a frame');
        if (Math.abs(now.cam.fov - prev.cam.fov) > STEP.fov) bad.push(tag + ': the lens changed ' + (now.cam.fov - prev.cam.fov).toFixed(3) + ' deg in a frame');
        for (let k = 0; k < now.w.length; k++) for (let c = 0; c < 3; c++) if (Math.abs(now.w[k][c] - prev.w[k][c]) > STEP.w) { bad.push(tag + ': colour role ' + k + ' jumped'); k = now.w.length; break; }
        for (let k = 0; k < now.beam.length; k++) if (Math.abs(now.beam[k] - prev.beam[k]) > STEP.beam) { bad.push(tag + ': beam ' + k + ' jumped ' + (now.beam[k] - prev.beam[k]).toFixed(3)); break; }
        if (now.sweepAt < prev.sweepAt) bad.push(tag + ': the bar sweep was cut');
        if (Math.abs(now.amp - prev.amp) > STEP.amp) bad.push(tag + ': the level jumped ' + (now.amp - prev.amp).toFixed(3));
        for (let k = 0; k < 5; k++) if (prev.pops[k] > 0.5 && now.pops[k] < prev.pops[k] * 0.8) bad.push(tag + ': letter ' + k + "'s pop was wiped (" + prev.pops[k].toFixed(2) + ' to ' + now.pops[k].toFixed(2) + ')');
        // (the frame a kick pops a letter is the kick's own step, as at rest; any other frame of the hand-over is small)
        const popped = now.pops.some((x, k) => x > prev!.pops[k] + 1e-9);
        if (!popped) pcs.forEach((p, k) => { const d = p.mesh.position.distanceTo(prevPos[k]); if (ar <= 0 && b < MIX && d > 0.12) bad.push(tag + ': piece ' + k + ' moved ' + d.toFixed(3) + ' in a frame of the hand-over'); });
      }
      if (kicked < 0 && now.pops.some((x) => x > 0.85)) kicked = b;   // the first pop (it reads 0.9 after its frame's decay)
      pcs.forEach((p, k) => prevPos[k].copy(p.mesh.position));
      prev = now;
    }
    if (name.indexOf('kick') >= 0 && !(kicked >= 0 && kicked < MIX)) bad.push(name + ': no kick in the hand-over (the row does not test what it says)');
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
});
