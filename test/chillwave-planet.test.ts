// Chillwave Planet: its story chapter by chapter, and what every show promises: any chapter can follow any other and can
// be held for minutes, it keeps every number finite whatever the page feeds it, what repeats repeats without a seam,
// what moves on the beat follows the music's clock, and its own exit and entrance leave no trace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import * as C from '../src/visualizer/scenes/chillwave-planet';
import { GREAT_SCANS, man, rockA, rockB, SCANS, Spot } from '../src/visualizer/scenes/chillwave-planet/near';
import { Packed } from '../src/visualizer/stock';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { plan } from '../src/visualizer/transitions';
import { warmFrame } from '../src/visualizer/warmup';

type Show = C.ChillwavePlanet;
const colors = { a: new THREE.Color(1, 0.9, 0.75), b: new THREE.Color(1, 0.35, 0), c: new THREE.Color(0.6, 0, 0.05) };
const ASPECT = 16 / 9;

function audio(over: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 128, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0.6, mid: 0.5, high: 0.4, level: 0.5, intensity: 0.9, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, over);
}
/** The music's clock at `beat`. */
function clock(bpm: number, beat: number, dt: number): AudioFrame {
  const bi = Math.floor(beat), ph = beat - bi, bar = ((bi % 4) + 4) % 4;
  return audio({ time: beat * 60 / bpm, dt, bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bar, barPhase: (bar + ph) / 4, beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 8) });
}
function tell(chapter: Chapter, beatsIn: number, length: number, more: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn, p: length > 0 ? Math.min(1, beatsIn / length) : 0,
    drops: chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0 }, more);
}
function show(): Show { const s = C.chillwavePlanet(); s.resize(1920, 1080); s.enter(); return s; }
let kept: Show | null = null;
/** One show entered again and again, for the long tables (that a new visit is a fresh show's is a test of its own, below). */
function again(): Show { if (!kept) kept = show(); kept.enter(); return kept; }
interface Playing { length?: number; bpm?: number; dt?: number; variant?: number | ((beat: number) => number); more?: Partial<Story>; change?: (at: number) => Partial<Frame>; each?: (at: number, f: Frame) => void }
/** Plays `beats` of a chapter from the music's beat `from`; `each` sees every frame. Returns the beat it ends on. */
function play(s: Show, chapter: Chapter, from: number, beats: number, o: Playing = {}): number {
  const bpm = o.bpm || 138, dt = o.dt || 1 / 60, step = dt * bpm / 60, n = Math.round(beats / step);
  for (let i = 0; i < n; i++) {
    const at = i * step, beat = from + at;
    const f = Object.assign({ audio: clock(bpm, beat, dt), t: beat * 60 / bpm, beats: beat, travel: beat, dt, colors,
      variant: typeof o.variant === 'function' ? o.variant(beat) : o.variant || 0, story: tell(chapter, at, o.length === undefined ? beats : o.length, Object.assign({ entered: i === 0 }, o.more)) },
      AT_REST, o.change ? o.change(at) : {}) as Frame;
    s.update(f);
    if (o.each) o.each(at, f);
  }
  return from + n * step;
}
/** Every number the shaders read, by uniform, and the camera. */
function read(s: Show): Record<string, number[]> {
  const out: Record<string, number[]> = { camera: s.camera.matrixWorld.toArray().concat(s.camera.projectionMatrix.toArray()) };
  for (const k of Object.keys(s.uniforms)) {
    const v = s.uniforms[k].value as unknown;
    if (typeof v === 'number') out[k] = [v];
    else if (v && typeof (v as { toArray?: unknown }).toArray === 'function' && !(v as { isTexture?: boolean }).isTexture) out[k] = (v as { toArray(): number[] }).toArray();
  }
  return out;
}
function finite(s: Show, what: string): void {
  const u = read(s);
  for (const k of Object.keys(u)) assert.ok(u[k].every(Number.isFinite), what + ': ' + k + ' is ' + u[k]);
}
function near(a: number, b: number, eps: number, what: string): void { assert.ok(Math.abs(a - b) <= eps, what + ': ' + a + ' and ' + b); }

// ---------------------------------------------------------------------------------------------------------------
// The shaders
// ---------------------------------------------------------------------------------------------------------------
function materials(s: Show): THREE.ShaderMaterial[] {
  const out = new Set<THREE.ShaderMaterial>();
  [s.scene as THREE.Object3D].concat(s.passScenes()).forEach(function (g) {
    g.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) out.add(m); });
  });
  return Array.from(out);
}
function bare(src: string): string { return src.replace(/\/\/[^\n]*/g, ''); }

test('Chillwave Planet: every uniform a shader declares is fed', function () {
  const all = materials(show());
  assert.ok(all.length >= 9, 'found the materials: ' + all.length);
  for (const m of all) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) {
    const re = /uniform\s+(?:highp\s+)?\w+\s+([^;]+);/g;
    let d: RegExpExecArray | null;
    while ((d = re.exec(src))) for (const n of d[1].split(',').map(function (x) { return x.trim(); })) assert.ok(n in m.uniforms, n + ' is declared and not fed');
  }
});

test('Chillwave Planet: no smoothstep has its edges the wrong way round (GLSL leaves that undefined)', function () {
  let seen = 0;
  for (const m of materials(show())) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) {
    const re = /\b(smoothstep|fall)\((-?[\d.]+), (-?[\d.]+),/g;
    let d: RegExpExecArray | null;
    while ((d = re.exec(src))) { seen++; assert.ok(parseFloat(d[2]) < parseFloat(d[3]), d[0]); }
  }
  assert.ok(seen > 50, 'found them: ' + seen);
});

/** The first argument of each call of `name` in a source (balanced parentheses). */
function firstArguments(src: string, name: string): string[] {
  const out: string[] = [], re = new RegExp('\\b' + name + '\\(', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 1, i = m.index + m[0].length, from = i;
    for (; depth > 0 && !(depth === 1 && src[i] === ','); i++) { if (src[i] === '(') depth++; else if (src[i] === ')') depth--; }
    out.push(src.slice(from, i));
  }
  return out;
}
test('Chillwave Planet: no power has a base that rounding can push under zero, no root an argument that can be', function () {
  // 1 - dot(a, b) of two unit vectors is under zero by a rounding when they are the same: a NaN, and through the page's
  // bloom one pixel of it blanked the whole picture
  let powers = 0, roots = 0;
  for (const m of materials(show())) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) {
    const own = src.slice(src.indexOf('vec3 pal('));  // from the page's shared code on
    for (const a of firstArguments(own, 'pow')) { powers++; assert.ok(/^(sat|max|clamp|1\.0 - (sat|clamp))\(/.test(a), 'pow(' + a + ')'); }
    for (const a of firstArguments(own, 'sqrt')) { roots++; assert.ok(/^(max\(|1\.0 \+ d \* d|1\.0 \+ slant|face)/.test(a), 'sqrt(' + a + ')'); }
  }
  assert.ok(powers > 20 && roots > 5, powers + ' powers, ' + roots + ' roots');
});

// ---------------------------------------------------------------------------------------------------------------
// What repeats, repeats without a seam
// ---------------------------------------------------------------------------------------------------------------
const TAU = Math.PI * 2;
/** `wrap` of the way, read at `scale` by something that repeats every `period`. */
const WRAPS: Array<{ name: string; wrap: number; scale: number; period: number }> = [
  { name: 'the way over the moon -> the baked ground', wrap: C.ROLL_WRAP, scale: 1 / C.TILE, period: 1 },
  { name: 'the way over the moon -> the ground nine times larger', wrap: C.ROLL_WRAP, scale: 1 / (C.TILE * C.TILE_BIG), period: 1 },
  { name: 'the way over the moon -> the grid', wrap: C.ROLL_WRAP, scale: 1 / C.GRID, period: 1 },
  { name: 'the way over the moon -> the stones', wrap: C.ROLL_WRAP, scale: 1 / C.STONE_FIELD, period: 1 },
  { name: 'the way over the moon -> the fountains, and which beat of the bar each fires on', wrap: C.ROLL_WRAP, scale: 1 / C.JET, period: 4 },
  { name: 'the way along the ring -> the stones', wrap: C.RING_RUN, scale: 1 / C.STONE_FIELD, period: 1 },
  { name: 'the way along the ring -> its turn', wrap: C.RING_RUN, scale: TAU * C.RING_TURNS / C.RING_RUN, period: TAU },
  // the slowest and the finest step of a mote's own speed (twentieths)
  { name: 'the dust\'s ways -> its box, up', wrap: 100 * C.BOX_Y, scale: 1 / 20, period: C.BOX_Y },
  { name: 'the dust\'s ways -> its box, along', wrap: 100 * C.BOX_Z, scale: 1 / 20, period: C.BOX_Z },
];
C.RIVER_TURNS.forEach(function (n) { WRAPS.push({ name: 'the way over the moon -> the river, ' + n + ' turns', wrap: C.ROLL_WRAP, scale: TAU / C.ROLL_WRAP * n, period: TAU }); });
[0.04, 0.1, 0.16, 0.21, 0.34, 0.5, 0.8, 0.9, 2, 2.9, 3.7].forEach(function (f) { WRAPS.push({ name: 'the way over the moon -> noise at ' + f, wrap: C.ROLL_WRAP, scale: C.per(f), period: 64 }); });
for (const r of WRAPS) test('wrap is seamless: ' + r.name, function () {
  const turns = r.wrap * r.scale / r.period;
  near(turns, Math.round(turns), 1e-6, 'whole repeats');
  assert.ok(Math.round(turns) >= 1);
});

test('Chillwave Planet: every noise the moon\'s ground reads along the way repeats with it', function () {
  const moon = materials(show()).filter(function (m) { return /varying vec2 vMap/.test(m.fragmentShader); });
  assert.equal(moon.length, 1);
  const src = bare(moon[0].fragmentShader);
  let seen = 0;
  const re = /(?:vMap \* |q\.y \* |q \* vec2\([\d.]+, )([\d.]+)/g;
  let d: RegExpExecArray | null;
  while ((d = re.exec(src))) {
    const f = parseFloat(d[1]);
    if (f === 7) continue; // the glass beads: whole cells, which wrap by themselves
    const turns = f * C.ROLL_WRAP / 64;
    assert.ok(Math.abs(turns - Math.round(turns)) < 1e-4, d[0] + ' repeats ' + turns + ' times'); seen++;
  }
  assert.ok(seen >= 10, 'found them: ' + seen);
});

// ---------------------------------------------------------------------------------------------------------------
// Any chapter after any other
// ---------------------------------------------------------------------------------------------------------------
const VARIANTS = [0, 1, 2, 3, 4];
/** How far a number may move in one frame of 60 a second, away from the drop's own bang. */
const RANGE: Partial<Record<keyof C.Look, number>> = { way: 2, lh: 7, px: 700, py: 2600, pz: 1000, fov: 20, speed: 14, yaw: 1, pitch: 1.2, roll: 0.3, ax: 3, ay: 2, bx: 3, by: 2, mx: 3, my: 3, mt: 7 };
for (const from of CHAPTERS) test('Chillwave Planet: any chapter can follow ' + from + ', without a jump, a camera in the ground or one in the planet', function () {
  for (const to of CHAPTERS) for (const variant of VARIANTS) {
    const s = again();
    let beat = play(s, from, 0.3, 5, { length: 32, variant });
    let was = Object.assign({}, s.look);
    beat = play(s, to, beat, 24, { length: 32, variant, each: function (at) {
      const L = s.look, name = from + ' to ' + to + ' (view ' + variant + ') at ' + at.toFixed(2);
      (Object.keys(L) as Array<keyof C.Look>).forEach(function (k) {
        const most = (to === 'drop' ? 0.18 : 0.05) * (RANGE[k] || 1);
        assert.ok(Math.abs(L[k] - was[k]) <= most, name + ': ' + k + ' went from ' + was[k] + ' to ' + L[k]);
      });
      assert.ok(height(s) >= 1.4, name + ': the camera is at ' + height(s));
      const P = s.uniforms.uPlanet.value as THREE.Vector4, far = Math.hypot(P.x, P.y, P.z);
      assert.ok(far > C.PLANET_R * 1.12, name + ': the planet is ' + far + ' away');
      was = Object.assign({}, L);
    } });
    finite(s, from + ' to ' + to);
  }
});

test('Chillwave Planet: a change stays between what was shown and where it goes, whatever the chapters are', function () {
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to) continue; // that is a loop (below)
    const s = again();
    const beat = play(s, from, 0.3, 7, { length: 9 });
    const start = Object.assign({}, s.look);
    // where the new chapter's own targets go while the change is drawn out
    const lo = Object.assign({}, start), hi = Object.assign({}, start), keys = Object.keys(start) as Array<keyof C.Look>;
    play(s, to, beat, 20, { length: 24, each: function (at, f) {
      const t = C.lookOf(f.story, 0);
      keys.forEach(function (k) { lo[k] = Math.min(lo[k], t[k]); hi[k] = Math.max(hi[k], t[k]); });
      keys.forEach(function (k) { assert.ok(s.look[k] >= lo[k] - 1e-9 && s.look[k] <= hi[k] + 1e-9, from + ' to ' + to + ' at ' + at.toFixed(2) + ': ' + k + ' is ' + s.look[k] + ', not in ' + lo[k] + ' to ' + hi[k]); });
    } });
  }
});

/** Plays `beats` of a looped piece of a chapter: its place goes from `a` to `b` and back to `a`, again and again. */
function looped(s: Show, chapter: Chapter, from: number, a: number, b: number, times: number, length: number, each: (at: number) => void): number {
  const dt = 1 / 60, step = dt * 138 / 60, n = Math.round((b - a) * times / step);
  for (let i = 0; i < n; i++) {
    const at = i * step, beat = from + at, inn = a + at % (b - a);
    s.update(Object.assign({ audio: clock(138, beat, dt), t: beat * 60 / 138, beats: beat, travel: beat, dt, colors, variant: 0,
      story: tell(chapter, inn, length, { toDrop: chapter === 'build' ? length - inn : null }) }, AT_REST) as Frame);
    each(at);
  }
  return from + n * step;
}
for (const size of [0.5, 1, 2, 4]) test('Chillwave Planet: a DJ loops the last ' + size + ' beats of the build eight times: the picture waits, it does not run back', function () {
  const s = show();
  const beat = play(s, 'build', 0, 32, { length: 32 });
  const d = function (): number { return Math.hypot(s.look.px, s.look.py, s.look.pz); };
  let far = d(), lift = s.look.lift;
  const end = looped(s, 'build', beat, 32 - size, 32, 8, 32, function (at) {
    assert.ok(d() <= far + 1e-6 && s.look.lift >= lift - 1e-9, 'at ' + at.toFixed(2)); far = d(); lift = s.look.lift;
  });
  finite(s, 'after the loop');
  // and then the drop comes as it always does
  play(s, 'drop', end, 16);
  near(s.look.sweep, 1, 1e-6, 'the ring'); assert.ok(s.look.lw > 0.72);
});
test('Chillwave Planet: a bar of the drop looped: the river goes on winding round the planet', function () {
  const s = show();
  const beat = play(s, 'drop', 0, 8, { length: 16 });
  let sweep = s.look.sweep, hit = (s.uniforms.uFlood.value as THREE.Vector4).x;
  looped(s, 'drop', beat, 4, 8, 3, 16, function (at) {
    const h = (s.uniforms.uFlood.value as THREE.Vector4).x;
    assert.ok(s.look.sweep >= sweep - 1e-9 && h >= hit, 'at ' + at); sweep = s.look.sweep; hit = h;
  });
  near(sweep, 1, 1e-6, 'it closes');
});
test('Chillwave Planet: after a loop of the drop the picture stays ahead of the music (it does not go back to meet it) until a search or the next chapter', function () {
  const s = show();
  let beat = play(s, 'drop', 0, 6, { length: 16 });
  beat = looped(s, 'drop', beat, 4, 6, 2, 16, function () { /* */ });
  const hit = function (): number { return (s.uniforms.uFlood.value as THREE.Vector4).x; };
  near(hit(), 10, 0.1, 'four beats of loops were played on');
  const go = function (from: number, beats: number, each: (inn: number) => void): void {
    for (let i = 0; i * 0.04 < beats; i++) {
      const dt = 0.04 * 60 / 138, inn = from + i * 0.04; beat += 0.04;
      s.update(Object.assign({ audio: clock(138, beat, dt), t: beat * 60 / 138, beats: beat, travel: beat, dt, colors, variant: 0, story: tell('drop', inn, 16) }, AT_REST) as Frame);
      each(inn);
    }
  };
  let last = hit();
  go(6, 4, function (inn) { assert.ok(hit() >= last - 1e-9 && hit() > inn + 3.8, 'ahead at ' + inn); last = hit(); });
  go(14, 1, function (inn) { near(hit(), inn, 1e-6, 'a jump on to another place is that place'); });
});
test('Chillwave Planet: a deck jumps into the middle of any chapter: the show is there within the bar, without a jump of the picture', function () {
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to) continue;
    const s = again();
    let beat = play(s, from, 0, 20, { length: 64 });
    let was = Object.assign({}, s.look);
    const keys = Object.keys(was) as Array<keyof C.Look>;
    const dt = 1 / 60, step = dt * 138 / 60, n = Math.ceil(C.CUE / step) + 2;
    for (let i = 0; i < n; i++, beat += step) {
      const story = tell(to, 9 + i * step, 32, { entered: i === 0 });
      s.update(Object.assign({ audio: clock(138, beat, dt), t: beat * 60 / 138, beats: beat, travel: beat, dt, colors, variant: 0, story }, AT_REST) as Frame);
      const L = s.look;
      if (to !== 'drop') for (const k of keys) assert.ok(Math.abs(L[k] - was[k]) <= 0.09 * (RANGE[k] || 1), from + ' to ' + to + ': ' + k + ' went from ' + was[k] + ' to ' + L[k]);
      was = Object.assign({}, L);
      if (i === n - 1) { const t = C.lookOf(story, 0); for (const k of keys) near(L[k], t[k], 1e-6, from + ' to ' + to + ': ' + k); }
    }
  }
});

test('Chillwave Planet: a search to another place of the same chapter goes there', function () {
  const s = show();
  const beat = play(s, 'intro', 0, 60, { length: 64 });
  const low = height(s);
  play(s, 'intro', beat, 6, { length: 640 }); // back to its first beats
  assert.ok(height(s) > low * 8, low + ' to ' + height(s));
});

test('Chillwave Planet: the page comes back to it without entering it: it shows what a fresh show shows', function () {
  const at = function (ch: Chapter, t: number): Frame {
    return Object.assign({ audio: clock(138, 300.25, 1 / 60), t, beats: t * 2.3, travel: 700, dt: 1 / 60, colors, variant: 2, story: tell(ch, 9, 64) }, AT_REST) as Frame;
  };
  for (const ch of CHAPTERS) for (const t of [0, 40, 90]) {
    const back = show();
    play(back, 'peak', 0, 20); // it left the screen in a peak, at about t 9
    back.update(at(ch, t));
    const fresh = show();
    fresh.update(at(ch, t));
    assert.deepEqual(read(back), read(fresh), ch + ' at ' + t);
  }
});

test('Chillwave Planet: nothing that is seen switches in one frame, but at a drop', function () {
  // every measure of light, amount and place that the shaders read, followed over every change of chapter and of view
  const SEEN: Array<[string, number, number]> = []; // uniform, component, the most it may move in a frame
  const add = function (k: string, n: number[], most: number[]): void { n.forEach(function (j, i) { SEEN.push([k, j, most[i]]); }); };
  add('uAir', [0, 1, 2, 3], [0.06, 0.06, 0.06, 0.06]); add('uRing', [0, 1, 2, 3], [0.06, 0.06, 0.06, 0.06]); add('uRingB', [2, 3], [0.06, 0.06]);
  add('uBall', [0, 1], [0.06, 0.08]); add('uRoll', [3], [0.06]); add('uWater', [0, 1], [0.08, 0.06]); add('uGridK', [0, 3], [0.06, 0.06]);
  add('uStone', [2], [0.13]); add('uFlood', [1], [0.09]); add('uJet', [1], [0.08]); add('uDust', [0, 1, 2], [0.14, 0.14, 0.14]); add('uBang', [3], [1e-3]);
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (to === 'drop') continue; // it may hit at once
    const s = again(), a = from === to ? 0 : 1;
    const beat = play(s, from, 0.3, 5, { length: 32, variant: a });
    let was = read(s), fov = s.camera.fov;
    play(s, to, beat, 26, { length: 40, variant: function (b) { return b - beat > 13 ? 4 : a; }, each: function (at) {
      const u = read(s);
      for (const [k, j, most] of SEEN) assert.ok(Math.abs(u[k][j] - was[k][j]) <= most, from + ' to ' + to + ' at ' + at.toFixed(2) + ': ' + k + '[' + j + '] went from ' + was[k][j] + ' to ' + u[k][j]);
      assert.ok(Math.abs(s.camera.fov - fov) < 2.6, from + ' to ' + to + ' at ' + at.toFixed(2) + ': the view opened from ' + fov + ' to ' + s.camera.fov);
      // the stones and the dust change over from the ground to the ring only while none is to be seen
      if (u.uStone[3] !== was.uStone[3]) assert.ok(u.uStone[2] < 0.05 && was.uStone[2] < 0.05 && u.uDust[0] < 0.05, 'the change-over is seen: ' + u.uStone[2] + ', ' + u.uDust[0]);
      if (u.uFlow[3] !== was.uFlow[3]) assert.ok(u.uDust[0] < 0.05 && was.uDust[0] < 0.05, 'the dust jumps');
      was = u; fov = s.camera.fov;
    } });
  }
});

test('Chillwave Planet: a deck jumps out of the middle of a drop: the water goes with it and never flashes back', function () {
  const s = show();
  const beat = play(s, 'drop', 0, 5, { length: 16 });
  let flood = (s.uniforms.uFlood.value as THREE.Vector4).y, jets = 0;
  play(s, 'groove', beat, 20, { length: 64, variant: function (b) { return Math.floor(b / 4); }, each: function (at) { // (phrases come quickly here)
    const w = (s.uniforms.uFlood.value as THREE.Vector4).y, j = (s.uniforms.uJet.value as THREE.Vector2).y;
    assert.ok(w <= flood + 1e-9, 'at ' + at.toFixed(2)); flood = w;
    assert.ok(Math.abs(j - jets) < 0.06, 'the fountains come back gently, at ' + at.toFixed(2) + ': ' + jets + ' to ' + j); jets = j;
  } });
  assert.ok(flood === 0 && jets > 0.5);
});

test('Chillwave Planet, a second drop: the river goes to the second ring from the first frame on, and a ring never unwinds as it comes', function () {
  const s = show();
  let beat = play(s, 'peak', 0, 8, { more: { drops: 1 } });
  beat = play(s, 'breakdown', beat, 32, { more: { drops: 1 } });
  beat = play(s, 'build', beat, 32, { more: { drops: 1 } });
  let sweep = 0;
  play(s, 'drop', beat, 16, { more: { drops: 2 }, each: function (at) {
    const E = s.uniforms.uEntry.value as THREE.Vector3, P = s.uniforms.uPlanet.value as THREE.Vector4, N = s.uniforms.uPoleB.value as THREE.Vector3;
    const off = (E.x - P.x) * N.x + (E.y - P.y) * N.y + (E.z - P.z) * N.z;
    near(off, 0, 1e-6, 'where the river meets the ring lies in the second ring\'s plane, at ' + at);
    const w = (s.uniforms.uRingB.value as THREE.Vector4).w;
    assert.ok(w >= sweep - 1e-9, 'it only winds on, at ' + at + ': ' + sweep + ' to ' + w); sweep = w;
    near((s.uniforms.uRing.value as THREE.Vector4).w, 1.2, 1e-9, 'and the first ring is whole');
  } });
  near(sweep, 1.2, 1e-6, 'whole');
});

test('Chillwave Planet: every chapter can be held for four minutes', function () {
  for (const ch of CHAPTERS) {
    const s = again();
    play(s, ch, 4, 560, { length: 32, dt: 1 / 20, variant: function (b) { return Math.floor(b / 16); } });
    finite(s, ch);
  }
});

const FRAMES: Array<{ name: string; frames: Array<{ a: Partial<AudioFrame>; variant: number; dt: number; t: number; story?: Partial<Story> }> }> = [
  { name: 'no audio at all: bpm 0, dt 0', frames: [0, 0, 0].map(function (t) { return { a: { bpm: 0, dt: 0, intensity: 0, hasSignal: false }, variant: 0, dt: 0, t }; }) },
  { name: 'stalls of half a second, after hours of phrases', frames: [1, 2, 3].map(function (i) { return { a: { dt: 0.5 }, variant: 1e6 + i, dt: 0.5, t: i / 2 }; }) },
  { name: 'a phrase number below zero', frames: [-3, -2].map(function (v, i) { return { a: {}, variant: v, dt: 1 / 60, t: i }; }) },
  { name: 'beats before the chapter began, and a drop that is late', frames: [-2, -1].map(function (b, i) { return { a: {}, variant: 0, dt: 1 / 60, t: i, story: { beatsIn: b, p: 0, toDrop: b } }; }) },
];
for (const row of FRAMES) test('Chillwave Planet, every chapter: ' + row.name, function () {
  for (const ch of CHAPTERS) {
    const s = show();
    for (const fr of row.frames) {
      s.update(Object.assign({ audio: audio(fr.a), t: fr.t, beats: 0, travel: 0, dt: fr.dt, colors, variant: fr.variant, story: tell(ch, 1, 0, fr.story) }, AT_REST) as Frame);
      finite(s, ch);
    }
  }
});

test('Chillwave Planet: a new phrase inside a chapter without its own views changes nothing at once', function () {
  for (const ch of ['intro', 'breakdown', 'build', 'drop', 'outro'] as Chapter[]) for (const p of [0.1, 0.5, 0.9]) {
    assert.deepEqual(C.lookOf(tell(ch, p * 32, 32), 1), C.lookOf(tell(ch, p * 32, 32), 2), ch);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The story
// ---------------------------------------------------------------------------------------------------------------
const deg = 180 / Math.PI;
/** The highest point of the planet over the moon's edge, in degrees (negative: hidden behind it). */
function planetOver(s: Show): number {
  const P = s.uniforms.uPlanet.value as THREE.Vector4, d = Math.hypot(P.x, P.y, P.z);
  return (Math.asin(P.y / d) + Math.asin(P.w / d) + (s.uniforms.uHit.value as THREE.Vector4).z) * deg;
}
function height(s: Show): number { return (s.uniforms.uRoll.value as THREE.Vector4).z; }

test('Chillwave Planet, intro: we sink toward the moon, its river begins to shine, and the planet is not there yet', function () {
  const s = show();
  let last = Infinity, shine = 0;
  const first: number[] = [];
  play(s, 'intro', 0, 32, { each: function () {
    if (!first.length) first.push(height(s));
    assert.ok(height(s) <= last + 1e-6, 'never up'); last = height(s);
    const w = (s.uniforms.uWater.value as THREE.Vector4).x;
    assert.ok(w >= shine - 1e-9); shine = w;
    assert.ok(planetOver(s) < 0.5, 'the planet is behind the moon\'s edge: ' + planetOver(s));
  } });
  assert.ok(first[0] > 400 && last < 25, 'from ' + first[0] + ' down to ' + last);
  assert.ok(shine > 0.95);
});

test('Chillwave Planet, groove: the planet rises after an intro, and every view has it over the plain', function () {
  const s = again();
  let beat = play(s, 'intro', 0, 32);
  beat = play(s, 'groove', beat, 24);
  assert.ok(planetOver(s) > 20, 'risen: ' + planetOver(s));
  assert.ok(height(s) < 4, 'and we skim low');
  for (const v of VARIANTS) { const q = again(); play(q, 'groove', 0, 4, { variant: v }); assert.ok(planetOver(q) > 20 && height(q) < 12, 'view ' + v); }
});

test('Chillwave Planet: a long chapter is a way, not a picture: early, middle and late are places apart', function () {
  // what the crowd sees of a chapter: where the planet stands and how large it is, how high the moon's edge, where its light is
  const seen = function (ch: Chapter, p: number, variant: number): number[] {
    const L = C.lookOf(tell(ch, p * 160, 160), variant), d = Math.hypot(L.px, L.py, L.pz), tan = Math.tan(L.fov / 2 / deg);
    const el = Math.asin(L.py / d) - L.pitch, dip = Math.acos(C.MOON_R / (C.MOON_R + Math.exp(L.lh))), sun = new THREE.Vector3(L.sx, L.sy, L.sz).normalize();
    const lit = -(sun.x * L.px + sun.y * L.py + sun.z * L.pz) / d; // how much of its day side we see
    const out = [Math.tan(el) / tan, Math.tan(Math.asin(C.PLANET_R / d)) / tan, L.px / d / tan, lit, L.heat, L.speed / 18];
    if (L.surf < 0.5) out.push(Math.tan(-dip - L.pitch) / tan);
    return out;
  };
  const rows: Array<[Chapter, number]> = [['groove', 0.25], ['breakdown', 0.6], ['peak', 0.3]]; // the least one third of the way must change
  for (const [ch, least] of rows) for (const v of VARIANTS) {
    const at = [0.08, 0.5, 0.92].map(function (p) { return seen(ch, p, v); });
    for (const [a, b] of [[0, 1], [1, 2]]) {
      const way = at[a].reduce(function (sum, x, i) { return sum + Math.abs(x - at[b][i]); }, 0);
      assert.ok(way > least, ch + ' view ' + v + ', ' + ['early', 'middle'][a] + ' to ' + ['middle', 'late'][a] + ': only ' + way.toFixed(3));
    }
  }
});

test('Chillwave Planet, breakdown: high over the plain, rising and sinking slowly', function () {
  const s = show();
  let beat = play(s, 'groove', 0, 4), up = 0, down = 0, low = Infinity, high = 0, last = 0;
  beat = play(s, 'breakdown', beat, 16);
  play(s, 'breakdown', beat, 96, { length: 128, more: { entered: false }, each: function () {
    const h = height(s);
    if (last) { if (h > last) up++; else down++; assert.ok(Math.abs(h / last - 1) < 0.01, 'gently'); }
    last = h; low = Math.min(low, h); high = Math.max(high, h);
  } });
  assert.ok(low > 25 && high / low > 1.3, low + ' to ' + high);
  assert.ok(up > 300 && down > 300, 'both ways');
});

test('Chillwave Planet, build: the planet comes nearer all the way, the stones let go, the river shakes; the last beat holds its breath', function () {
  let far = Infinity, lift = 0, quake = 0;
  for (let i = 0; i <= 40; i++) {
    const L = C.lookOf(tell('build', i * 0.8, 32), 0), d = Math.hypot(L.px, L.py, L.pz);
    assert.ok(d <= far && L.lift >= lift && L.quake >= quake); far = d; lift = L.lift; quake = L.quake;
  }
  assert.ok(far < 520 && lift === 1 && quake === 1);
  const start = C.lookOf(tell('build', 0, 32), 0), end = C.lookOf(tell('build', 32, 32), 0);
  for (const k of ['planet', 'haze', 'grid', 'pulse', 'speed', 'jets'] as Array<keyof C.Look>) assert.ok(end[k] > start[k], 'more ' + k + ' at its end: it rises');
  const open = C.lookOf(tell('build', 31.8, 32), 0), hush = C.lookOf(tell('build', 31.8, 32, { toDrop: 0.2 }), 0);
  assert.ok(hush.planet < open.planet * 0.6 && hush.grid < open.grid * 0.5, 'dark before the hit');
  // a build whose end is not known never goes dark: it may wait at its end for as long as it likes
  assert.deepEqual(C.lookOf(tell('build', 90, 32, { toDrop: null }), 0), C.lookOf(tell('build', 32, 32, { toDrop: null }), 0));
});

test('Chillwave Planet, drop: the logo is as wide as the planet at the hit and holds; the river leaves its bed and winds round the planet', function () {
  const s = show();
  const beat = play(s, 'build', 0, 32);
  let least = 9, sweep = 0;
  play(s, 'drop', beat, 16, { each: function (at) {
    const L = s.look, tan = Math.tan(s.camera.fov / 2 / deg);
    if (at > 1) least = Math.min(least, L.lw);
    if (at > 1 && at < 1.2) { // the logo's width against the planet's, both as shares of the picture
      const P = s.uniforms.uPlanet.value as THREE.Vector4, d = Math.hypot(P.x, P.y, P.z), wide = Math.tan(Math.asin(P.w / d)) / (tan * ASPECT);
      assert.ok(L.lw / wide > 0.85 && L.lw / wide < 1.5, 'logo ' + L.lw + ', planet ' + wide);
    }
    assert.ok(L.sweep >= sweep - 1e-9, 'the ring only grows'); sweep = L.sweep;
  } });
  assert.ok(least > 0.72, 'it holds: ' + least);
  near(sweep, 1, 1e-6, 'the ring is whole');
  assert.ok((s.uniforms.uRoll.value as THREE.Vector4).w < 0.01, 'the bed is dry');
  assert.ok(height(s) > 20, 'and we have floated up');
});

test('Chillwave Planet, peak: on the ring, close over it, with the planet beside us', function () {
  for (const v of VARIANTS) {
    const s = again();
    let beat = play(s, 'drop', 0, 16, { variant: v });
    beat = play(s, 'peak', beat, 12, { variant: v });
    const P = s.uniforms.uPlanet.value as THREE.Vector4, N = s.uniforms.uPole.value as THREE.Vector3, ring = s.uniforms.uRing.value as THREE.Vector4;
    const over = -(P.x * N.x + P.y * N.y + P.z * N.z), r = Math.sqrt(P.x * P.x + P.y * P.y + P.z * P.z - over * over) / C.PLANET_R;
    assert.ok(over > 3 && over < 220, 'view ' + v + ': ' + over + ' over the ring');
    assert.ok(r > ring.x && r < ring.y, 'view ' + v + ': over the ring itself: ' + r);
  }
});

test('Chillwave Planet, peak: the ring\'s water comes toward us with its stones, whichever way round we surf', function () {
  for (const v of VARIANTS) {
    const s = show();
    let beat = play(s, 'peak', 0, 4, { variant: v, length: 64 });
    const turn0 = (s.uniforms.uBall.value as THREE.Vector4).w, run0 = s.uniforms.uRingRun.value as number, from = Math.floor(beat);
    beat = play(s, 'peak', beat, Math.max(1, from + 2 - beat), { variant: v, length: 64, more: { beatsIn: 5 } });
    const turn = (s.uniforms.uBall.value as THREE.Vector4).w, run = s.uniforms.uRingRun.value as number;
    const N = s.uniforms.uPole.value as THREE.Vector3, X = s.uniforms.uFX.value as THREE.Vector3, back = s.uniforms.uFZ.value as THREE.Vector3;
    const d = Math.atan2(Math.sin(turn - turn0), Math.cos(turn - turn0));
    const flow = new THREE.Vector3().crossVectors(N, X).multiplyScalar(d); // what turns by d about the pole goes this way under us
    assert.ok(flow.dot(back) > 0, 'view ' + v + ': the ring runs away from us');
    assert.ok(run > run0, 'and the stones come');
    if (v !== 3) assert.ok(back.z > 0.2, 'view ' + v + ': we look the way we go: ' + back.z); // (view 3 looks at the planet as we slide by)
  }
});

test('Chillwave Planet, peak: from view to view, phrase after phrase, the camera never goes through the planet', function () {
  const s = show();
  let worst = Infinity;
  play(s, 'peak', 0, 200, { length: 256, dt: 1 / 30, variant: function (b) { return Math.floor(b / 16); }, each: function () {
    const P = s.uniforms.uPlanet.value as THREE.Vector4; worst = Math.min(worst, Math.hypot(P.x, P.y, P.z) / C.PLANET_R);
  } });
  assert.ok(worst > 1.12, 'as near as ' + worst + ' of its radius');
});

test('Chillwave Planet, outro: only the ring stands over the horizon, for as long as it lasts', function () {
  for (const p of [0, 0.5, 1]) {
    const L = C.lookOf(tell('outro', p * 64, 64), 0), P = new THREE.Vector3(L.px, L.py, L.pz), d = P.length();
    assert.ok((Math.asin(P.y / d) + Math.asin(C.PLANET_R / d)) * deg < -1, 'the planet is down');
    const n = new THREE.Vector3(L.nx, L.ny, L.nz).normalize(), up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
    const top = P.clone().addScaledVector(up, L.ringOut * C.PLANET_R).normalize();
    assert.ok(Math.asin(top.y) * deg > 12, 'the arc stands: ' + Math.asin(top.y) * deg);
    assert.ok(L.ring > 0.9 && L.stars > 0.5 && L.lit > 0.3, 'and it is not a black screen');
  }
});

test('Chillwave Planet: what a drop made stays, and a second one makes more', function () {
  assert.equal(C.lookOf(tell('groove', 4, 32, { drops: 0 }), 0).ring, 0, 'no ring before the first drop');
  for (const ch of CHAPTERS) if (ch !== 'intro') assert.ok(C.lookOf(tell(ch, 4, 32, { drops: 1 }), 0).ring > 0.8, ch);
  const calm = C.lookOf(tell('breakdown', 20, 64, { drops: 1 }), 0), first = C.lookOf(tell('breakdown', 20, 64, { drops: 0 }), 0);
  assert.ok(calm.rain > 0 && calm.river === 1 && calm.lh > first.lh, 'the second breakdown: silver rain, a river again, higher up');
  const one = C.lookOf(tell('peak', 20, 64, { drops: 1 }), 0), two = C.lookOf(tell('peak', 20, 64, { drops: 2 }), 0);
  assert.ok(one.ring2 === 0 && two.ring2 === 1, 'two rings after the second drop');
  const again = C.lookOf(tell('drop', 1, 16, { drops: 2 }), 0);
  assert.ok(again.sweep === 1 && again.sweep2 === 0, 'and the first is whole while the second winds round');
});

test('Chillwave Planet: the logo is small through the story and always whole in the picture', function () {
  const s = again();
  let beat = 0;
  for (const ch of CHAPTERS) for (const v of VARIANTS) {
    beat = play(s, ch, beat, 16, { length: 64, variant: v, more: { drops: v > 1 ? 2 : 1 }, each: function (at) {
      const L = s.look;
      assert.ok(Math.abs(L.lx) / ASPECT + L.lw < 0.97, ch + ' ' + v + ': across ' + L.lx + ' as wide as ' + L.lw);
      assert.ok(Math.abs(L.ly) + L.lw * ASPECT * 0.25 < 0.95, ch + ' ' + v + ': up ' + L.ly);
      if (at > 14 && ch !== 'drop') assert.ok(L.lw < 0.4, ch + ': small, ' + L.lw);
    } });
  }
});

test('Chillwave Planet: what pulses, pulses on the music\'s clock, whenever the show came in', function () {
  const of = function (t0: number, phase: number): number[] {
    const s = show();
    for (let i = 0; i < 30; i++) {
      const beat = 40 + phase + (i - 29) / 30;
      s.update(Object.assign({ audio: clock(120, beat, 1 / 60), t: t0 + i / 60, beats: t0 * 2 + i / 30, travel: 0, dt: 1 / 60, colors, variant: 0, story: tell('groove', 9, 64) }, AT_REST) as Frame);
    }
    const h = s.uniforms.uHit.value as THREE.Vector4, k = s.uniforms.uGridK.value as THREE.Vector4;
    return [h.x, h.y, k.y];
  };
  for (const ph of [0.02, 0.3, 0.8]) assert.deepEqual(of(0, ph).map(function (x) { return x.toFixed(9); }), of(77.31, ph).map(function (x) { return x.toFixed(9); }));
  const hit = of(0, 0.02), rest = of(0, 0.8);
  assert.ok(hit[1] > rest[1] * 4 && hit[2] > rest[2] * 4, 'hard on the beat, gone before the next');
});

test('Chillwave Planet: the fountains fire on the bar the page counts, also after a drop that began its bars anew', function () {
  // the beat's place on the clock says beat 2 of a bar; the page's bar (counted from the drop) says beat 0
  const s = show();
  const a = Object.assign(clock(138, 46.1, 1 / 60), { beatInBar: 0, barPhase: 0.1 / 4 });
  s.update(Object.assign({ audio: a, t: 0, beats: 0, travel: 0, dt: 1 / 60, colors, variant: 0, story: tell('groove', 30, 64) }, AT_REST) as Frame);
  const jet = s.uniforms.uJet.value as THREE.Vector2;
  near(jet.x, 0.1, 1e-9, 'a tenth of a beat into the bar'); assert.ok(jet.y > 0.5);
  for (const ch of ['intro', 'breakdown', 'drop', 'peak', 'outro'] as Chapter[]) { const q = show(); play(q, ch, 0, 1, { length: 64 }); assert.equal((q.uniforms.uJet.value as THREE.Vector2).y, 0, ch + ' has none'); }
});

/** The fountains' own lines out of the shader, as a function: which pair a drop stands in, its age and how high it is. */
function fountain(): (roll: number, seedY: number, c: number, k: number, bar: number, strength: number) => { n: number; age: number; high: number } {
  const src = materials(show()).map(function (m) { return bare(m.vertexShader); }).filter(function (v) { return v.indexOf('uniform vec2 uJet') >= 0; });
  assert.equal(src.length, 1);
  const from = src[0].indexOf('if (seed.w > 0.', src[0].indexOf('uFlood.y < 0.01')), body = src[0].slice(src[0].indexOf('}', from) + 1, src[0].indexOf('if (age < 0.0', from));
  assert.ok(body.indexOf('high =') > 0, 'found them');
  const js = body.replace(/\bfloat /g, 'var ').replace(/uRoll\.y/g, 'roll').replace(/seed\.y/g, 'seedY').replace(/uJet\.x/g, 'bar').replace(/uJet\.y/g, 'strength');
  return Function('floor', 'mod', 'max', 'min', 'return function (roll, seedY, c, k, bar, strength) {' + js + '; return { n: n, age: age, high: high }; };')(
    Math.floor, function (x: number, y: number) { return x - y * Math.floor(x / y); }, Math.max, Math.min);
}
const DROPS = Array.from({ length: 400 }, function (_, i) { return (i + 0.5) / 400; });

test('Chillwave Planet: a drop belongs to its fountain for as long as that stands before us, also where the way begins again', function () {
  const at = fountain();
  // over every fountain's line, once round the whole way; the last line is where the way wraps
  for (let line = C.JET; line <= C.ROLL_WRAP; line += C.JET) {
    let kept = 0;
    for (const y of DROPS) {
      const a = at(line - 0.01, y, 0.5, 0, 0, 1).n, b = at((line + 0.01) % C.ROLL_WRAP, y, 0.5, 0, 0, 1).n, round = C.ROLL_WRAP / C.JET;
      if (a * C.JET <= line) continue; // its fountain has just gone by under us: the drop goes to a new one, far away
      kept++;
      assert.equal(b % round, a % round, 'at ' + line + ' the drop of ' + y + ' changes from fountain ' + a + ' to ' + b);
    }
    assert.ok(kept > DROPS.length * 0.8, 'at ' + line + ': ' + kept);
  }
  // a new one is taken so far away that it is not drawn there yet (it fades in nearer than 6.6 fountains)
  for (const y of DROPS) for (const roll of [0.01, 23.9, 700]) { const far = at(roll, y, 0.5, 0, 0, 1).n * C.JET - roll; assert.ok(far > 0 && far < C.JET * 8.01, 'ahead of us: ' + far); }
  const next = DROPS.map(function (y) { return [at(23.99, y, 0.5, 0, 0, 1).n, at(24.01, y, 0.5, 0, 0, 1).n * C.JET - 24.01]; }).filter(function (q) { return q[0] === 1; });
  assert.ok(next.length > 10 && next.every(function (q) { return q[1] > C.JET * 6.6; }), 'it comes where nothing is seen');
});

test('Chillwave Planet: every drop of a fountain is down again before it leaps the next time, however hard the build throws it', function () {
  const at = fountain();
  let top = 0;
  for (const strength of [0.3, 0.6, 1, 1.25, 1.5]) for (const c of DROPS) for (const k of [0, 0.5, 1]) {
    const n = at(0, 0.3, c, k, 0, strength).n;
    assert.ok(at(0, 0.3, c, k, n % 4 + 4 - 1e-6, strength).high <= 0, 'strength ' + strength + ', drop ' + c + ': it vanishes ' + at(0, 0.3, c, k, n % 4 + 4 - 1e-6, strength).high.toFixed(2) + ' up in the air');
    for (let b = 0; b < 4; b += 0.25) top = Math.max(top, at(0, 0.3, c, k, n % 4 + b, strength).high);
  }
  assert.ok(top > 6.5, 'and the build still throws them high: ' + top);
});

test('Chillwave Planet: the drop is one flash: it falls from its first frame and never comes back', function () {
  const s = show();
  const flash = function (): number { return (s.uniforms.uBang.value as THREE.Vector4).w; };
  let beat = play(s, 'build', 0, 32, { each: function () { assert.ok(flash() < 1e-9, 'none before it'); } }), last = Infinity, first = 0;
  beat = play(s, 'drop', beat, 16, { each: function (at) { if (at === 0) first = flash(); assert.ok(flash() <= last); last = flash(); } });
  assert.ok(first > 1 && last < 1e-6, first + ' to ' + last);
  play(s, 'peak', beat, 32, { each: function () { assert.ok(flash() < 1e-6); } });
  const late = show();
  play(late, 'groove', 0, 1);
  late.update(Object.assign({ audio: clock(138, 9, 1 / 60), t: 0.45, beats: 1, travel: 1, dt: 1 / 60, colors, variant: 0, story: tell('drop', 7, 16) }, AT_REST) as Frame);
  assert.ok((late.uniforms.uBang.value as THREE.Vector4).w < 0.001, 'a deck that jumps into the middle of a drop makes no flash');
});

test('Chillwave Planet: the little moon never touches the planet, the ring\'s plane apart, nor comes near the camera', function () {
  for (const ch of ['groove', 'breakdown', 'build', 'drop', 'peak'] as Chapter[]) for (const v of VARIANTS) {
    const s = again();
    play(s, ch, 0, 230, { length: 64, dt: 1 / 10, variant: v, each: function (at) {
      const m = s.uniforms.uMoonlet.value as THREE.Vector4, P = s.uniforms.uPlanet.value as THREE.Vector4;
      const d = Math.hypot(m.x, m.y, m.z), me = Math.hypot(P.x + m.x, P.y + m.y, P.z + m.z);
      assert.ok(d - m.w > C.PLANET_R * 1.1, ch + ': ' + d + ' from its middle');
      assert.ok(me > m.w * 2.5, ch + ' view ' + v + ' at ' + at.toFixed(1) + ': ' + me + ' from us');
    } });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The page's side: its own exit and entrance, the warm-up, the baked ground
// ---------------------------------------------------------------------------------------------------------------
test('Chillwave Planet declares its story and its own night, and the engine plays them', function () {
  const s: Scene & { story?: unknown } = C.chillwavePlanet();
  assert.deepEqual(s.story, { drop: 'own' });
  assert.deepEqual(s.moves, {
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 16, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 4, under: 'fade' } },
  });
  const peak: Scene = Object.assign(C.chillwavePlanet(), { moves: { exit: { break: { own: 8, under: 'fade' as const } } } });
  const rise = plan('break', peak, s, function () { return 0.3; }, null);
  assert.ok(rise.inOwn && rise.into === 16 && rise.out === 8 && rise.style === 'fade', JSON.stringify(rise));
  const fall = plan('return', s, peak, function () { return 0.3; }, null);
  assert.ok(fall.outOwn && fall.out === 3 && fall.style === 'add', JSON.stringify(fall));
});

const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over over it as it leaves', { exit: 0.5, moment: 'drop', own: false, moveBeats: 1 }],
  ['the set\'s hand-over over it as it comes in', { arrive: 0.3, moment: 'manual', own: false, moveBeats: 1 }],
  ['its own exit at its first frame', { exit: 0, moment: 'return', own: true, moveBeats: 3 }],
  ['its own entrance at its last frame', { arrive: 1, moment: 'break', own: true, moveBeats: 16 }],
  ['a broken frame', { exit: NaN, arrive: NaN, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) test('Chillwave Planet at rest, ' + name + ': exactly as it plays', function () {
  const a = show(), b = show();
  play(a, 'groove', 20, 2); play(b, 'groove', 20, 2, { change: function () { return change; } });
  assert.deepEqual(read(b), read(a));
});

const WAYS: Array<[string, (v: number) => Partial<Frame>]> = [
  ['its exit', function (v) { return { exit: v, moment: 'phrase' as Moment, own: true, moveBeats: 4 }; }],
  ['its entrance', function (v) { return { arrive: 1 - v, moment: 'break' as Moment, own: true, moveBeats: 16 }; }],
];
for (const [name, change] of WAYS) for (const ch of CHAPTERS) test('Chillwave Planet, ' + ch + ': ' + name + ' darkens it, and called off it leaves no trace', function () {
  const still = show(), moved = show();
  const seen: Array<Record<string, number[]>> = [];
  play(still, ch, 0, 12, { length: 64, each: function () { seen.push(read(still)); } });
  const n = seen.length;
  let i = 0, dark = 0, last: Record<string, number[]> | null = null;
  play(moved, ch, 0, 12, { length: 64, change: function (at) { return change(at < 5 ? at / 5 : at < 10 ? (10 - at) / 5 : 0); }, each: function (at) {
    const u = read(moved);
    dark = Math.max(dark, u.uHit[3]);
    if (last) for (const k of ['uAir', 'uBall', 'uSign', 'uHit']) for (let j = 0; j < 4; j++) {
      if (k === 'uBall' && j > 1 || k === 'uSign' && j === 2 || k === 'uHit' && j < 3) continue; // turns, the sheen, the beat
      assert.ok(Math.abs(u[k][j] - last[k][j]) < 0.35, ch + ': ' + k + '[' + j + '] jumped at ' + at);
    }
    last = u;
    if (at === 0 || at >= 10.05) assert.deepEqual(u, seen[i], ch + ' at ' + at);
    i++;
  } });
  assert.equal(i, n);
  // the page holds an entrance's first frame through the whole hand-over: the show is seen from there on, and an intro whole
  if (name === 'its exit') assert.ok(dark > 0.9, 'night fell: ' + dark);
  else if (ch === 'intro' || ch === 'drop') assert.equal(dark, 0, 'the descent, and the hit, are their own entrance');
  else assert.ok(dark > 0.4 && dark < 0.65, 'half a night: ' + dark);
});

test('Chillwave Planet: the end of its exit is dark, not black: stars, and a light on the horizon or of the ring', function () {
  for (const ch of CHAPTERS) for (const v of VARIANTS) {
    const s = again();
    play(s, ch, 0, 1, { length: 32, variant: v, change: function () { return { exit: 1, own: true, moment: 'phrase', moveBeats: 4 }; } });
    const air = s.uniforms.uAir.value as THREE.Vector4, ring = s.uniforms.uRing.value as THREE.Vector4, ball = s.uniforms.uBall.value as THREE.Vector4;
    assert.ok(air.y > 1, ch + ': the stars are at their brightest');
    assert.ok(air.x > 0.25 || ring.z > 0.25, ch + ' view ' + v + ': an ember is left: ' + air.x + ', ' + ring.z);
    assert.ok(ball.x < 0.15, ch + ': and the planet has gone out');
  }
});

test('Chillwave Planet: no second logo in a hand-over: it comes once the last show is gone, and goes before the next one comes', function () {
  const sign = function (s: Show): THREE.Object3D { return s.scene.children.filter(function (o) { return (o as THREE.Mesh).geometry instanceof THREE.ExtrudeGeometry; })[0]; };
  const seen = function (ch: Chapter, change: Partial<Frame>): number {
    const s = show(); play(s, ch, 0, 1, { length: 32, change: function () { return change; } });
    return sign(s).visible ? sign(s).scale.x : 0;
  };
  for (const ch of ['intro', 'groove', 'peak', 'outro'] as Chapter[]) {
    const full = seen(ch, {});
    assert.ok(full > 0.1, ch);
    // the page holds arrive at 0 for as long as it mixes the two pictures, and exit at 1
    assert.equal(seen(ch, { arrive: 0, own: true, moment: 'phrase', moveBeats: 4 }), 0, ch + ': as it comes');
    assert.equal(seen(ch, { exit: 1, own: true, moment: 'phrase', moveBeats: 4 }), 0, ch + ': as it goes');
    near(seen(ch, { arrive: 0.5, own: true, moment: 'phrase', moveBeats: 4 }), full, 1e-9, ch + ': there soon');
    near(seen(ch, { exit: 0.5, own: true, moment: 'phrase', moveBeats: 4 }), full, 1e-9, ch + ': there for long');
  }
});

test('Chillwave Planet: it can come in on its own drop: the hit, the light and the letters are there on the first frame', function () {
  const s = show();
  play(s, 'drop', 200, 1, { length: 16, change: function (at) { return { arrive: Math.min(1, at), own: true, moment: 'drop', moveBeats: 1 }; }, each: function (at) {
    const sign = s.uniforms.uSignX.value as THREE.Vector3, tan = Math.tan(s.camera.fov / 2 / deg);
    near(sign.length() / (40 * tan * ASPECT), 0.76, 1e-6, 'as wide as it gets, at ' + at);
    assert.equal((s.uniforms.uHit.value as THREE.Vector4).w, 0, 'no night');
    if (at === 0) assert.ok((s.uniforms.uBang.value as THREE.Vector4).w > 1, 'its flash');
  } });
});

test('Chillwave Planet: the page\'s warm-up leaves it unentered: its first real frame is a fresh show\'s', function () {
  const live = Object.assign({ audio: clock(138, 8, 1 / 60), t: 4, beats: 8, travel: 40, dt: 1 / 60, colors, variant: 0, story: STORY_AT_REST }, AT_REST) as Frame;
  const first = Object.assign({ audio: clock(138, 40, 1 / 60), t: 0, beats: 0, travel: 900, dt: 1 / 60, colors, variant: 3, story: tell('intro', 0, 32, { entered: true }) }, AT_REST) as Frame;
  const fresh = C.chillwavePlanet(); fresh.resize(1920, 1080); fresh.enter(); fresh.update(first);
  for (const entered of [true, false]) { // (the page enters a show before it shows it; this one does not lean on that)
    const warmed = C.chillwavePlanet(); warmed.resize(1920, 1080); warmed.enter(); warmed.update(warmFrame(live)); warmed.update(warmFrame(live)); if (entered) warmed.enter(); warmed.update(first);
    assert.deepEqual(read(warmed), read(fresh), entered ? 'entered' : 'not entered');
  }
});

test('Chillwave Planet: the ground is baked once, and again when the GPU gives its context back', function () {
  let renders = 0, back: (() => void) | null = null;
  const page = { name: 'the page\'s target' } as unknown as THREE.WebGLRenderTarget;
  let target: unknown = page;
  const r = {
    getRenderTarget: function () { return target; }, setRenderTarget: function (t: unknown) { target = t; }, render: function () { assert.notEqual(target, page); renders++; },
    domElement: { addEventListener: function (type: string, fn: () => void) { assert.equal(type, 'webglcontextrestored'); assert.equal(back, null, 'one listener'); back = fn; } },
  } as unknown as THREE.WebGLRenderer;
  const s = new C.ChillwavePlanet(function () { return r; });
  s.resize(1920, 1080); s.enter();
  play(s, 'groove', 0, 1);
  assert.equal(renders, 1); assert.equal(target, page, 'the page\'s target is put back');
  back!();
  play(s, 'groove', 1, 1);
  assert.equal(renders, 2);
  assert.ok(s.passScenes().length === 1, 'and its pass is checked with the rest');
});

// ---------------------------------------------------------------------------------------------------------------
// The real things: the rocks that pass close by, the man, the boulders, their files
// ---------------------------------------------------------------------------------------------------------------
/** How far a round thing on the picture is from the logo's box, in half heights (0: it touches it). `slim`: how wide it is for its height. */
function fromLogo(L: C.Look, s: Spot, slim: number): number {
  const x = Math.max(0, Math.abs(s.x * ASPECT - L.lx) - L.lw * ASPECT - s.size * slim), y = Math.max(0, Math.abs(s.y - L.ly) - L.lw * ASPECT * 0.25 - s.size);
  return Math.hypot(x, y);
}
/** Is any of it in the picture? */
function seen(s: Spot): boolean { return s.size > 0.012 && Math.abs(s.x) * ASPECT - s.size < ASPECT && Math.abs(s.y) - s.size < 1; }
const things = function (L: C.Look): Array<[string, Spot, number]> {
  return [['the first rock', { x: L.ax, y: L.ay, size: L.as }, 1], ['the second rock', { x: L.bx, y: L.by, size: L.bs }, 1], ['the man', { x: L.mx, y: L.my, size: L.ms }, 0.6]];
};

test('Chillwave Planet: in the breakdown the first rock passes right before the logo, and then the man, one at a time, and each goes on; in the build and beside the second rock it stands free', function () {
  for (const drops of [0, 1]) {
    const before: Record<string, number[]> = {};
    for (const ch of ['breakdown', 'build'] as Chapter[]) for (let p = 0; p <= 1; p += 0.005) {
      const L = C.lookOf(tell(ch, p * 64, 64, { drops }), 0), on = things(L).filter(function (q) { return seen(q[1]) && fromLogo(L, q[1], q[2]) <= 0; });
      assert.ok(on.length < 2, ch + ' at ' + p.toFixed(3) + ': ' + on.map(function (q) { return q[0]; }).join(' and '));
      for (const q of on) (before[ch + ', ' + q[0]] = before[ch + ', ' + q[0]] || []).push(p);
    }
    assert.deepEqual(Object.keys(before), ['breakdown, the first rock', 'breakdown, the man'], 'what comes before it');
    const rock = before['breakdown, the first rock'], him = before['breakdown, the man'];
    assert.ok(rock[0] > 0.12 && rock[rock.length - 1] < 0.52 && him[0] > 0.44 && him[him.length - 1] < 0.92, 'the rock from ' + rock[0].toFixed(2) + ' to ' + rock[rock.length - 1].toFixed(2) + ', the man from ' + him[0].toFixed(2) + ' to ' + him[him.length - 1].toFixed(2));
  }
});

test('Chillwave Planet, breakdown: two rocks come from far off, pass close by one after the other and are gone; the man comes between them', function () {
  for (const [name, way] of [['the first', rockA], ['the second', rockB]] as Array<[string, (p: number) => Spot]>) {
    let was = way(0), large = 0;
    assert.ok(!seen(was) && !seen(way(1)), name + ' is not there as it begins, and gone as it ends');
    for (let p = 0; p <= 1; p += 0.004) {
      const s = way(p);
      if (seen(s)) { assert.ok(s.size >= was.size - 1e-9, name + ' only comes nearer, at ' + p); if (Math.abs(s.x) * ASPECT + s.size * 0.5 < ASPECT) large = Math.max(large, s.size); }
      assert.ok(Math.hypot(s.x - was.x, s.y - was.y) < 0.09, name + ' goes slowly, at ' + p);
      was = s;
    }
    assert.ok(large > 0.35, name + ' comes close: ' + large);
  }
  const from = function (way: (p: number) => Spot): number { let p = 0; while (!seen(way(p)) || way(p).size < 0.2) p += 0.01; return p; };
  assert.ok(from(rockA) < from(function (p) { return man(p, false); }) && from(function (p) { return man(p, false); }) < from(rockB), 'one after the other');
  assert.ok(!seen(man(0, false)), 'the man is not there from the first');
});

test('Chillwave Planet: the man goes from the breakdown into the build without a step, up and away, and the drop throws him out of the picture', function () {
  assert.deepEqual(man(1, false), man(0, true));
  let was = man(0, true);
  for (let p = 0.02; p <= 1; p += 0.02) { const m = man(p, true); assert.ok(m.y > was.y && m.size < was.size, 'at ' + p); was = m; }
  const s = show();
  let beat = play(s, 'breakdown', 0, 64);
  beat = play(s, 'build', beat, 32);
  assert.ok(seen(things(s.look)[2][1]), 'there to the last beat of the build');
  play(s, 'drop', beat, 1.5, { length: 16 });
  assert.ok(!seen(things(s.look)[2][1]), 'gone a beat after the hit');
});

test('Chillwave Planet: outside the breakdown and the build neither the rocks nor the man are to be seen', function () {
  for (const ch of ['intro', 'groove', 'peak', 'outro'] as Chapter[]) for (const v of VARIANTS) for (const p of [0, 0.5, 1]) {
    for (const [name, s] of things(C.lookOf(tell(ch, p * 32, 32), v))) assert.ok(!seen(s), ch + ': ' + name);
  }
});

test('Chillwave Planet, outro: the man stands on the plain beside the way, clear of the logo, and we go by him once', function () {
  const s = show(), him = s.scene.children.filter(function (o) { return o instanceof THREE.Group; })[1];
  let beat = play(s, 'peak', 0, 40), was = 1e9, large = 0, there = 0;
  beat = play(s, 'outro', beat, 90, { length: 39, each: function (at) {
    if (!him.visible) return;
    const far = -him.position.z, x = him.position.x / far;
    there++; assert.ok(far <= was + 0.6, 'nearer and nearer, at ' + at + ': ' + was + ' to ' + far); was = far;
    if (far > 14) assert.ok(x > 0.05, 'on the right of the way, at ' + at);
    if (at < 39) large = Math.max(large, 3.1 / far);
  } });
  assert.ok(there > 600 && large > 0.12, 'there for ' + there + ' frames, ' + large);
  assert.ok(!him.visible, 'and then he is behind us');
  // a deck jumps out of the outro while he stands there: he goes over two beats, not in a frame
  beat = play(s, 'peak', beat, 12); beat = play(s, 'outro', beat, 30, { length: 39 });
  let size = him.scale.x; assert.ok(him.visible && size > 1.5, 'there again, the next time');
  play(s, 'groove', beat, 3, { each: function (at) { const now = him.visible ? him.scale.x : 0; assert.ok(size - now < 0.1, 'at ' + at + ': ' + size + ' to ' + now); size = now; } });
  assert.equal(size, 0, 'he belongs to the outro');
});

test('Chillwave Planet: the stones are the 1500 they always were, the boulders stand well off the river, on both banks', function () {
  const l = C.looseSeeds(), g = C.greatSeeds();
  assert.equal(l.seen.length + l.specks.length, 1500);
  assert.ok(l.seen.length > 150 && l.seen.length < 500, 'the fine mesh is for few: ' + l.seen.length);
  assert.ok(g.length >= 24 && g.filter(function (s) { return s[0] < 0; }).length === g.length / 2);
  for (const s of g) assert.ok(Math.abs(s[0]) - s[2] > 14, 'room for the river and for us: ' + s);
  for (const wrap of [C.ROLL_WRAP, C.RING_RUN]) near(wrap / C.GREAT_FIELD, Math.round(wrap / C.GREAT_FIELD), 1e-9, 'the boulders repeat without a seam');
  for (const n of C.SOIL) assert.equal(n, Math.round(n), 'the soil repeats whole in the tile, along the way and across');
});

test('Chillwave Planet: the shade under the stones is drawn on the plain and before the sky, which it must not darken', function () {
  const all: Array<{ order: number; m: THREE.ShaderMaterial }> = [];
  show().scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) all.push({ order: o.renderOrder, m }); });
  const sky = all.filter(function (x) { return /uSignShade;/.test(x.m.fragmentShader); }), dark = all.filter(function (x) { return x.m.blendDst === THREE.SrcColorFactor; });
  assert.ok(sky.length === 1 && dark.length === 2);
  for (const d of dark) assert.ok(!d.m.transparent && !sky[0].m.transparent && d.order > 1 && d.order < sky[0].order, 'three sorts by this order only among what is not transparent');
});

test('Chillwave Planet: what the scene takes out of its model files is in them, whole', function () {
  const open = function (f: string): Packed { const b = zlib.gunzipSync(fs.readFileSync('live/chillwave-planet/' + f)); return new Packed(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
  const check = function (p: Packed, name: string): THREE.BufferGeometry {
    const g = p.into(new THREE.BufferGeometry(), name), n = g.getAttribute('position').count, ix = g.index!.array;
    assert.ok(n > 100 && g.getAttribute('normal').count === n && g.getAttribute('uv').count === n, name);
    let most = 0; for (let i = 0; i < ix.length; i++) most = Math.max(most, ix[i]);
    assert.ok(most === n - 1 && ix.length % 3 === 0, name + ': its faces');
    return g;
  };
  const rocks = open('rocks.bin.gz'), suit = open('suit.bin.gz');
  for (const r of SCANS) for (const m of ['b', 'c']) { const g = check(rocks, 'r' + r + m); g.computeBoundingSphere(); near(g.boundingSphere!.radius, 1, 0.12, r + ': its radius is 1'); }
  for (const r of GREAT_SCANS) check(rocks, 'r' + r + 'a');
  for (const r of ['05', '02']) assert.ok(check(rocks, 'r' + r + 'd').index!.count / 3 > 15000, r + ' is fine enough to come close');
  for (const part of ['suit', 'visor']) { const g = check(suit, part); assert.equal(suit.numbers(part + '.w').length, g.getAttribute('position').count, part + ': which limb each point is of'); }
  const limbs = new Set(Array.from(suit.numbers('suit.w'))); assert.deepEqual(Array.from(limbs).sort(), [0, 1, 2], 'the body and two arms');
});

test('Chillwave Planet: what lights the scanned things reads no direction that can be no number (a normal cut short by a triangle\'s edge)', function () {
  let seen0 = 0;
  for (const m of materials(show())) {
    if (!/uSkin|signMirror\(vPos, r,/.test(m.fragmentShader)) continue;
    seen0++;
    assert.ok(!/(^|[^d] )varying /m.test(bare(m.fragmentShader).slice(m.fragmentShader.indexOf('vec3 pal('))), 'every varying is taken inside the triangle');
    const own = bare(m.fragmentShader).split('void main() {').pop()!;
    assert.ok(!/normalize\(/.test(own), 'unit(), which knows a length of nothing');
  }
  assert.ok(seen0 >= 13, 'found them: ' + seen0);
});
