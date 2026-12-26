// Galaxy tells one story across a track (two galaxies collide), and any chapter can follow any other at any moment:
// - whatever the frame holds, every number the shaders get is finite and the camera stands somewhere sane: never at
//   the heart, never inside the moon;
// - a chapter ends in the same picture whichever chapter came before it;
// - the logo is small through the story and from edge to edge through the whole drop;
// - what moves on the beat follows the music's clock, also when the music jumps;
// - its own exit covers the frame from any chapter and is gone without a trace when it is called off.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { ENC_END, ENC_FAR, ENC_HIT, Galaxy, HEAD_B, SIM_A, SIM_B, SIM_N, encounterAt, litAt } from '../src/visualizer/scenes/galaxy';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, U } from '../src/visualizer/scene';
import { CHAPTERS, Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Packed } from '../src/visualizer/stock';

const BPM = 138, DT = 1 / 60, STEP = DT * BPM / 60;
const s = new Galaxy();
s.resize(1920, 1080);
type Inner = {
  u: { [k: string]: { value: unknown } }; pose: { lr: number; az: number; el: number }; lv: { [k: string]: number };
  encA: number; encB: number; bVis: number; logo: THREE.Mesh; parts: { [k: string]: THREE.Object3D }; wv: Float32Array;
};
const g = s as unknown as Inner;

function audio(pos: number, c: Chapter, over: Partial<AudioFrame> = {}): AudioFrame {
  const bi = Math.floor(pos), ph = pos - bi, quiet = c === 'breakdown';
  return Object.assign({
    time: pos * 60 / BPM, dt: DT, bpm: BPM, beatPos: pos, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: (((bi % 4) + 4) % 4 + ph) / 4,
    beat: Math.exp(-ph * 5), kick: quiet ? 0 : Math.exp(-ph * 8), bass: 0.5, mid: 0.5, high: 0.4, level: 0.5, intensity: quiet ? 0.12 : 1, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: quiet, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false, build: 0, onBuild: false,
  }, over) as AudioFrame;
}
function colors() { return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) }; }

let pos = 0, from: Chapter | null = null;
/** It comes in on a side of the galaxy picked by chance: here by `seed`, so that a run can be had again. */
function enter(at = 100, seed = 1): void {
  const chance = Math.random;
  let n = seed * 0.6180339887;
  Math.random = function () { n += 0.7548776662; return n - Math.floor(n); };
  try { s.enter(); } finally { Math.random = chance; }
  pos = at; from = null;
}
/** Plays `beats` of a chapter `len` beats long, from `start` beats into it. */
function play(c: Chapter, beats: number, o: { len?: number; start?: number; drops?: number; frame?: Partial<Frame>; story?: Partial<Story>; audio?: Partial<AudioFrame>; each?: () => void } = {}): void {
  const len = o.len || 64, n = Math.max(1, Math.round(beats / STEP));
  for (let i = 0; i < n; i++) {
    const inn = (o.start || 0) + i * STEP;
    const story = Object.assign({}, STORY_AT_REST, { chapter: c, p: Math.min(1, inn / len), beatsIn: inn, beatsLeft: Math.max(0, len - inn), drops: o.drops || 0, entered: i === 0 && from !== c, from }, o.story || {});
    s.update(Object.assign({ audio: audio(pos, c, o.audio), t: pos * 60 / BPM, beats: pos, travel: pos * 0.8, dt: DT, colors: colors(), variant: Math.floor(pos / 16), story }, AT_REST, o.frame || {}) as Frame);
    if (o.each) o.each();
    pos += STEP;
  }
  from = c;
}
function numbers(v: unknown): number[] {
  if (typeof v === 'number') return [v];
  if (Array.isArray(v)) return ([] as number[]).concat(...v.map(numbers));
  if (v instanceof Float32Array) return Array.from(v);
  if (v && typeof (v as THREE.Vector3).toArray === 'function' && !(v as THREE.Texture).isTexture) return (v as THREE.Vector3).toArray() as number[];
  return [];
}
/** Names of the numbers that are not finite, and what is wrong with where the camera stands. */
function wrong(): string[] {
  const bad = Object.keys(g.u).filter(function (k) { return numbers(g.u[k].value).some(function (x) { return !Number.isFinite(x); }); });
  const cam = s.camera, r = cam.position.length();
  if (cam.matrixWorld.elements.some(function (x) { return !Number.isFinite(x); })) bad.push('the camera is nowhere');
  if (!(r > 5)) bad.push('the camera is at the heart: ' + r.toFixed(2));
  if (g.lv.moon > 0.003) {
    const above = cam.position.distanceTo(g.u.uMoonC.value as THREE.Vector3) - 22.42; // its radius and its highest ground
    if (above < 0.1) bad.push('the camera is in the moon: ' + above.toFixed(2));
  }
  return bad;
}
/** How much of the frame's width the logo takes. */
function logoWidth(): number {
  const d = s.camera.position.length();
  return 20 * g.logo.scale.x / (2 * d * Math.tan(s.camera.fov * Math.PI / 360) * s.camera.aspect);
}

test('Galaxy: any chapter follows any other, early or late in it, and nothing breaks on the way', function () {
  const bad: string[] = [];
  for (const a of CHAPTERS) for (const b of CHAPTERS) for (const start of [0, 40]) for (const seed of [1, 2, 3, 4]) {
    enter(100 + seed * 0.37, seed);
    play(a, 6, { start, drops: a === 'peak' ? 1 : 0, each: function () { wrong().forEach(function (w) { bad.push(a + ': ' + w); }); } });
    play(b, 24, { start, drops: 1, each: function () { wrong().forEach(function (w) { bad.push(a + ' > ' + b + ' (from beat ' + start + '): ' + w); }); } });
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 12), []);
});

test('Galaxy: neither the camera nor the logo jumps from one chapter to the next; only the drop may throw them', function () {
  const bad: string[] = [], p0 = new THREE.Vector3(), q0 = new THREE.Quaternion();
  for (const a of CHAPTERS) for (const b of CHAPTERS) for (const seed of [1, 2, 3]) {
    if (b === 'drop' || a === b) continue;
    enter(100, seed);
    play(a, 40, { len: 64, drops: a === 'peak' || a === 'drop' ? 1 : 0 });
    const cam = s.camera;
    p0.copy(cam.position); q0.copy(cam.quaternion);
    const l0 = g.logo.quaternion.clone();
    let far = 0, round = 0, logo = 0;
    play(b, 24, { len: 64, drops: a === 'drop' || a === 'peak' ? 1 : 0, each: function () {
      far = Math.max(far, cam.position.distanceTo(p0) / Math.max(cam.position.length(), p0.length()));
      round = Math.max(round, 2 * Math.acos(Math.min(1, Math.abs(q0.dot(cam.quaternion)))) * 180 / Math.PI);
      logo = Math.max(logo, 2 * Math.acos(Math.min(1, Math.abs(l0.dot(g.logo.quaternion)))) * 180 / Math.PI);
      p0.copy(cam.position); q0.copy(cam.quaternion); l0.copy(g.logo.quaternion);
    } });
    if (logo > 4) bad.push(a + ' > ' + b + ' (start ' + seed + '): the logo snaps round by ' + logo.toFixed(1) + ' degrees');
    if (far > 0.05 || round > 3.2) bad.push(a + ' > ' + b + ' (start ' + seed + '): a frame moves it ' + (far * 100).toFixed(1) + '% of its distance and turns it ' + round.toFixed(1) + ' degrees');
  }
  assert.deepEqual(bad, []);
});

test('Galaxy: odd frames (no known lengths, a build of two beats, a breakdown of four minutes, silence) break nothing', function () {
  const rows: Array<[string, () => void]> = [
    ['no lengths known', function () { CHAPTERS.forEach(function (c) { play(c, 3, { story: { beatsLeft: null, toDrop: null, source: 'microphone' } }); }); }],
    ['a progress that is not a number', function () { CHAPTERS.forEach(function (c) { play(c, 1, { story: { p: NaN, beatsIn: NaN, beatsLeft: NaN } }); }); }],
    ['chapters of no length', function () { CHAPTERS.forEach(function (c) { play(c, 0.1, { story: { p: 1, beatsLeft: 0, beatsIn: 0 } }); }); }],
    ['a build of two beats', function () { play('breakdown', 8); play('build', 2, { len: 2 }); play('drop', 16, { len: 16, drops: 1 }); }],
    ['a breakdown of four minutes', function () { play('breakdown', 4 * BPM, { len: 4 * BPM }); }],
    ['silence', function () { play('groove', 4, { audio: { bpm: 0, kick: 0, beat: 0, bass: 0, mid: 0, high: 0, intensity: 0, hasSignal: false, micState: 'off' as AudioFrame['micState'] } }); }],
    ['odd variants', function () { play('groove', 1, { frame: { variant: -7 } }); play('peak', 1, { frame: { variant: 1e6 }, drops: 1 }); }],
    ['no time passes', function () { play('groove', 1, { frame: { dt: 0 } }); }],
  ];
  for (const [name, run] of rows) { enter(); run(); assert.deepEqual(wrong(), [], name); }
});

test('Galaxy: a chapter ends in the same picture whichever one came before it', function () {
  const read = function (): number[] { return Object.keys(g.lv).map(function (k) { return g.lv[k]; }).concat([g.encA, g.encB, g.bVis, g.pose.lr, g.pose.el]); };
  for (const c of CHAPTERS) {
    const drops = c === 'drop' || c === 'peak' || c === 'outro' ? 1 : 0, o = { len: 400, start: 100, drops, frame: { variant: 0 } };
    enter(); play(c, 60, o);
    const want = read(), last = want.length - 1;
    for (const a of CHAPTERS) {
      if (a === c) continue;
      enter(100); play(a, 8, { drops: a === 'peak' ? 1 : 0 }); pos = 100; play(c, 60, o);
      read().forEach(function (v, i) { assert.ok(Math.abs(v - want[i]) < (i >= last - 1 ? 0.3 : 0.12), c + // (the last two, how far and how high we are, sway by the way travelled)
        ' after ' + a + ': number ' + i + ' is ' + v.toFixed(3) + ', alone it is ' + want[i].toFixed(3)); });
    }
  }
});

test('Galaxy: the logo is small through the story and from edge to edge through the whole drop', function () {
  for (const c of CHAPTERS) {
    if (c === 'drop') continue;
    enter(); play(c, 60, { len: 64, drops: c === 'peak' ? 1 : 0 });
    assert.ok(logoWidth() < 0.34, c + ': the logo takes ' + logoWidth().toFixed(2) + ' of the width');
  }
  enter(); play('build', 32, { len: 32 });
  let least = 9;
  play('drop', 1, { len: 16, drops: 1 });
  play('drop', 15, { len: 16, start: 1, drops: 1, each: function () { least = Math.min(least, logoWidth()); } });
  assert.ok(least > 0.85, 'at its smallest in the drop: ' + least.toFixed(2));
});

test('Galaxy: the second galaxy starts under the moon\'s horizon, stands clear of it before the middle of the build, and the hearts meet at the drop', function () {
  /** How far above (+) or below (-) the horizon the second heart stands, in degrees. */
  const height = function (): number {
    const cam = s.camera.position, C = g.u.uMoonC.value as THREE.Vector3, B = new THREE.Vector3().setFromMatrixPosition((g.parts.other as THREE.Mesh).matrix);
    const down = C.clone().sub(cam), l = down.length(), a = Math.acos(down.normalize().dot(B.sub(cam).normalize()));
    return (a - Math.asin(22 / l)) * 180 / Math.PI;
  };
  enter(); play('breakdown', 60, { len: 60 }); play('build', 0.5, { len: 32 });
  assert.ok(height() < 0, 'as the build begins: ' + height().toFixed(1));
  play('build', 14.5, { len: 32, start: 0.5 });
  assert.ok(height() > 6, 'near the middle: ' + height().toFixed(1));
  play('build', 17, { len: 32, start: 15 });
  assert.ok(g.encB > 9 && g.encB < ENC_HIT, 'at the end of the build it is close: ' + g.encB.toFixed(1));
  play('drop', 16, { len: 16, drops: 1 });
  assert.ok(g.encB > ENC_HIT + 10, 'after the drop the tails are out: ' + g.encB.toFixed(1));
  assert.ok(encounterAt(0) === ENC_FAR && encounterAt(1) < ENC_HIT && ENC_END > ENC_HIT);
  for (let i = 1; i <= 100; i++) assert.ok(encounterAt(i / 100) >= encounterAt((i - 1) / 100), 'it never turns back');
});

/** How high the moon's horizon stands in the middle of the frame: 0 at its bottom edge or below it, 1 at its top. */
function horizon(): number {
  const cam = s.camera, m = cam.matrixWorld.elements, tan = Math.tan(cam.fov * Math.PI / 360), ro = cam.position.clone().sub(g.u.uMoonC.value as THREE.Vector3), out = ro.lengthSq() - 22 * 22;
  const up = new THREE.Vector3(m[4], m[5], m[6]), on = new THREE.Vector3(-m[8], -m[9], -m[10]), d = new THREE.Vector3();
  const hit = function (y: number): boolean { d.copy(on).addScaledVector(up, y * tan).normalize(); const b = ro.dot(d); return b < 0 && b * b > out; };
  if (g.lv.moon <= 0.003 || !hit(-1)) return 0;
  let lo = -1, hi = 1;
  for (let i = 0; i < 20; i++) { const y = (lo + hi) / 2; if (hit(y)) lo = y; else hi = y; }
  return 0.5 + lo / 2;
}

test('Galaxy: the moon is what a breakdown is about: in the frame within six beats, well in it soon after and to the end, under a logo that stands free but for the bars in a long one when it has set behind it', function () {
  const bad: string[] = [], at = new THREE.Vector3();
  let runs = 0;
  // from every chapter, before a drop and after one (the camera then comes from far out), from other views; null: the microphone, which knows no length
  for (const a of CHAPTERS) for (const len of [16, 24, 32, 64, 96, 164, 288, null]) for (const drops of [0, 1]) for (const from of [100, 116.5, 132]) {
    if (a === 'breakdown' || a === 'build' || (from > 100 && (len === null || len > 100))) continue;
    enter(from); play(a, 24, { len: 24, drops });
    const n = len || 128, name = a + ' > breakdown of ' + (len || 'unknown') + ' beats, ' + drops + ' drops, from ' + from + ': ';
    let seen = -1, inn = 0, low = 1, high = 0, free = 1, under = 0, last = 0;
    play('breakdown', n, { len: n, drops, story: len ? {} : { beatsLeft: null }, each: function () {
      inn += STEP;
      const h = horizon();
      if (h > 0 && seen < 0) seen = inn;
      const set = g.lv.set || 0;
      high = Math.max(high, h - 0.10 * set);
      if (inn < Math.min(10, 0.6 * n)) return;
      low = Math.min(low, h);
      // the logo's middle, a share of the frame's height over the horizon and under the top
      const y = 0.5 + at.setFromMatrixPosition(g.logo.matrixWorld).project(s.camera).y / 2;
      if (set < 0.02) free = Math.min(free, y - h, 1 - y);
      if (y + 0.03 < h) under += STEP;
      last = set;
    } });
    runs++;
    if (seen < 0 || seen > Math.min(6, 0.25 * n)) bad.push(name + 'first seen at beat ' + seen.toFixed(1));
    if (low < 0.27) bad.push(name + 'its horizon sinks to ' + low.toFixed(2) + ' of the frame');
    if (high > 0.5) bad.push(name + 'it takes ' + high.toFixed(2) + ' of the frame');
    if (free < 0.18) bad.push(name + 'the logo has ' + free.toFixed(2) + ' of the frame to itself');
    if (len && (len >= 72 ? under < 0.12 * n || under > 0.36 * n : len <= 32 && under > 0)) bad.push(name + 'the logo is behind the moon for ' + under.toFixed(1) + ' beats');
    if (len && last > 0.03) bad.push(name + 'the heart has not risen again: ' + last.toFixed(2));
  }
  assert.ok(runs > 100, 'runs: ' + runs);
  assert.deepEqual(bad.slice(0, 12), []);
});

test('Galaxy: a float of four minutes over the moon never stands still: the ground goes by, the horizon rises, sinks and tilts, and we go on round the galaxy', function () {
  const ground = function (): THREE.Vector2 { return (g.u.uMoonAt.value as THREE.Vector2).clone(); };
  /** How far we bank against the moon's ground. */
  const bank = function (): number { const m = s.camera.matrixWorld.elements, U = g.u.uMoonU.value as THREE.Vector3; return Math.asin(m[0] * U.x + m[1] * U.y + m[2] * U.z); };
  for (const drops of [0, 1]) {
    enter(); play('groove', 16); play('breakdown', 24, { len: 560, drops });
    for (let from = 24; from < 536; from += 32) {
      const g0 = ground(), az = g.pose.az;
      let lo = 1, hi = 0, left = 1, right = -1;
      play('breakdown', 32, { len: 560, start: from, drops, each: function () { const h = horizon(), b = bank(); lo = Math.min(lo, h); hi = Math.max(hi, h); left = Math.min(left, b); right = Math.max(right, b); } });
      const g1 = ground(), way = Math.hypot((g1.x - g0.x + 72) % 72, (g1.y - g0.y + 72) % 72);
      assert.ok(way > 0.6, 'beat ' + from + ': the ground goes by ' + way.toFixed(2));
      if (from < 400) assert.ok(hi - lo + right - left > 0.03, 'beat ' + from + ': the horizon moves ' + (hi - lo).toFixed(3) + ' and tilts ' + (right - left).toFixed(3)); // (then it comes to rest for the build)
      assert.ok(Math.abs(g.pose.az - az) > 0.01, 'beat ' + from + ': round the galaxy by ' + Math.abs(g.pose.az - az).toFixed(3));
    }
  }
});

test('Galaxy: the moon rises and sinks, it never jumps: into a breakdown on any half beat, out of it early on any half beat, back into it by a cue', function () {
  const bad: string[] = [], still = { kick: 0, beat: 0 }; // (a kick nudges us on: not what is asked here)
  let was = 0, most = 0;
  const each = function (): void { const h = horizon(); most = Math.max(most, Math.abs(h - was)); was = h; };
  const run = function (name: string, f: () => void): void { was = horizon(); most = 0; f(); if (most > 0.02) bad.push(name + ': in one frame ' + most.toFixed(3) + ' of the height'); };
  for (const a of CHAPTERS) for (let half = 0; half < 24; half++) {
    if (a === 'breakdown' || a === 'drop') continue;
    const drops = a === 'peak' || a === 'outro' ? 1 : 0, name = ' (' + half / 2 + ' beats)';
    enter(100 + half / 2, half + 1); play(a, 8 + half / 2, { len: 64, drops, audio: still });
    run(a + ' > breakdown' + name, function () { play('breakdown', half / 2 + 0.5, { len: 64, drops, audio: still, each }); });
    run('breakdown > ' + a + name, function () { play(a, 3, { len: 64, drops, audio: still, each }); });
    run(a + ' > back into the breakdown' + name, function () { play('breakdown', 14, { len: 64, start: 30, drops, audio: still, each }); });
  }
  assert.deepEqual(bad.slice(0, 12), []);
});

test('Galaxy: the build finds the moon where it always stood: what we bow to it in the breakdown is gone by its end', function () {
  for (const len of [32, 96, 288]) for (const drops of [0, 1]) {
    enter(); play('groove', 16); play('breakdown', len, { len, drops });
    const m = s.camera.matrixWorld.elements, up = g.u.uMoonU.value as THREE.Vector3, down = Math.asin(m[8] * up.x + m[9] * up.y + m[10] * up.z);
    assert.ok(Math.abs(down - 0.13) < 0.03, 'a breakdown of ' + len + ' beats ends looking down by ' + down.toFixed(3)); // (0.02 of it is our breathing)
  }
});

test('Galaxy: a deck that loops inside a chapter never throws the picture, and a roll on the drop is one hit', function () {
  const cam = s.camera, p0 = new THREE.Vector3();
  for (const c of CHAPTERS) for (const loop of [0.5, 4, 16]) {
    const drops = c === 'drop' || c === 'peak' || c === 'outro' ? 1 : 0, len = c === 'drop' ? 16 : 64, at = c === 'drop' ? Math.min(loop, 12) : 40;
    enter(); play(c, at, { len, drops });
    p0.copy(cam.position);
    let far = 0, lit = 0, most = 0, hits = 0, last = g.u.uSince.value as number;
    const each = function (): void {
      far = Math.max(far, cam.position.distanceTo(p0) / cam.position.length()); p0.copy(cam.position);
      const n = g.u.uLit.value as number, since = g.u.uSince.value as number;
      if (n < most) lit++;
      most = Math.max(most, n);
      if (since < last - 1) hits++;
      last = since;
    };
    for (let i = 0; i < 24 / loop; i++) play(c, loop, { len, start: at - loop, drops, each });
    assert.ok(far < 0.06, c + ' looping ' + loop + ' beats: a frame moves the camera by ' + (far * 100).toFixed(1) + '% of its distance');
    assert.equal(lit, 0, c + ' looping ' + loop + ' beats: a star went out');
    assert.equal(hits, 0, c + ' looping ' + loop + ' beats: hit again');
  }
  // a roll over the line from the build into the drop: into the drop twice a beat, and one hit
  enter(); play('build', 32, { len: 32 });
  let hits = 0, last = 1e4;
  for (let i = 0; i < 12; i++) {
    play('drop', 0.25, { len: 16, drops: 1, each: function () { const n = g.u.uSince.value as number; if (n < last - 1) hits++; last = n; } });
    play('build', 0.25, { len: 32, start: 31.75, each: function () { last = g.u.uSince.value as number; } });
  }
  assert.equal(hits, 1);
});

test('Galaxy: the last two beats of a build looped eight times, and a build of two beats after an outro', function () {
  enter(); play('breakdown', 32, { len: 32 }); play('build', 32, { len: 32 });
  const p0 = s.camera.position.clone();
  let far = 0, back = 0, was = g.encB;
  const each = function (): void { far = Math.max(far, s.camera.position.distanceTo(p0) / p0.length()); p0.copy(s.camera.position); back = Math.max(back, was - g.encB); was = g.encB; };
  for (let i = 0; i < 8; i++) play('build', 2, { len: 32, start: 30, each });
  assert.ok(far < 0.03, 'a frame moves the camera by ' + (far * 100).toFixed(1) + '%');
  assert.ok(back < 0.02, 'the other galaxy flies backwards: ' + back.toFixed(3));
  assert.deepEqual(wrong(), []);
  enter(); play('outro', 40, { drops: 1 }); play('build', 2, { len: 2, drops: 1, each: function () { assert.deepEqual(wrong(), []); } }); play('drop', 16, { len: 16, drops: 2 });
  assert.ok(logoWidth() > 0.85, 'the logo has the frame at the end of that drop: ' + logoWidth().toFixed(2));
});

test('Galaxy: a bar\'s pattern goes by the music\'s count, which a drop sets anew; shown again after a while away it stands as a fresh one', function () {
  // a drop on a beat that is no multiple of anything: beatIndex 0, beatPos runs on
  enter(203.4); play('drop', 6, { len: 16, drops: 1, frame: {}, each: undefined, audio: {} });
  const at = pos, f = function (index: number): void {
    s.update(Object.assign({ audio: Object.assign(audio(at, 'drop'), { beatIndex: index }), t: at * 60 / BPM, beats: at, travel: at * 0.8, dt: DT, colors: colors(), variant: 1, story: Object.assign({}, STORY_AT_REST, { chapter: 'drop', p: 0.4, beatsIn: 6, drops: 1, from: 'build' }) }, AT_REST) as Frame);
  };
  f(0); const a = g.u.uSweep.value as number, b = g.u.uPopBeat.value as number;
  f(8); assert.equal(g.u.uSweep.value, a); assert.equal(g.u.uPopBeat.value, b);
  f(4); assert.notEqual(g.u.uSweep.value, a);
  // left in the outro, shown again without enter() a minute on, in a breakdown
  const read = function (): number[] { return Object.keys(g.lv).map(function (k) { return g.lv[k]; }).concat([g.encA, g.encB, g.bVis, g.pose.el, s.camera.position.length(), g.u.uSince.value as number]); };
  enter(100, 5); play('outro', 60, { drops: 1 }); pos = 400; play('breakdown', STEP, { start: 20 });
  const back = read();
  enter(400, 5); play('breakdown', STEP, { start: 20 });
  read().forEach(function (v, i) { assert.ok(Math.abs(v - back[i]) < 0.02 * Math.max(1, Math.abs(v)), 'number ' + i + ': ' + back[i] + ', fresh ' + v); });
});

test('Galaxy: nothing lights up or goes out from one frame to the next where a chapter ends', function () {
  const lamps = function (): number { return (g.u.uLamp.value as THREE.Vector4[]).reduce(function (n, v) { return n + v.w; }, 0) * (g.u.uCloud.value as number); };
  // cut out of an early intro: the stars that have not caught yet come up over some beats
  enter(); play('intro', 3, { len: 60, audio: { kick: 0 } }); // (a kick lights the dust: not what is asked here)
  let lit = g.u.uLit.value as number, light = lamps(), up = 0, more = 0;
  play('groove', 12, { audio: { kick: 0, beat: 0 }, each: function () {
    up = Math.max(up, (g.u.uLit.value as number) - lit); lit = g.u.uLit.value as number;
    more = Math.max(more, lamps() - light); light = lamps();
  } });
  assert.ok(up <= 3 && lit === 90, 'stars in one frame: ' + up);
  assert.ok(more < 0.5, 'light in the dust in one frame: ' + more.toFixed(2));
  // out of the peak: the flying stars fade
  for (const c of ['groove', 'breakdown', 'outro'] as Chapter[]) {
    enter(); play('drop', 16, { len: 16, drops: 1 }); play('peak', 30, { drops: 1 });
    let was = g.u.uBurst.value as number, step = 0;
    play(c, 6, { drops: 1, each: function () { const n = g.u.uBurst.value as number; step = Math.max(step, Math.abs(n - was)); was = n; } });
    assert.ok(step < 0.05 && was < 0.01, c + ': in one frame ' + step.toFixed(2) + ', left ' + was.toFixed(2));
  }
});

test('Galaxy: after a drop the giant stays whole: a second build brings a new galaxy and never plays the collision backwards', function () {
  enter(); play('drop', 16, { len: 16, drops: 1 }); play('peak', 128, { len: 128, drops: 1 }); play('breakdown', 48, { len: 48, drops: 1 });
  let ours = 99, back = 0, was = -99;
  play('build', 32, { len: 32, drops: 1, each: function () {
    ours = Math.min(ours, g.encA);
    if (g.bVis > 0.05) { if (g.encB < was - 1e-6) back = Math.max(back, was - g.encB); was = g.encB; }
  } });
  assert.ok(ours > ENC_END - 1.5, 'our galaxy went back to ' + ours.toFixed(1));
  assert.equal(back, 0);
  assert.ok(g.encB > 9 && g.encB < ENC_HIT, 'the new one is close: ' + g.encB.toFixed(1));
});

test('Galaxy: the encounter is real: every star finite, the tails reach far out, most stars stay with the hearts', function () {
  const d = (g.u.uSim.value as THREE.DataTexture).image.data as unknown as Float32Array, n = SIM_A + SIM_B;
  let far = 0, near = 0, bad = 0;
  for (let i = 0; i < n; i++) {
    const o = (ENC_END * SIM_N + (i < SIM_A ? i : i - SIM_A + HEAD_B)) * 4, r = Math.hypot(d[o], d[o + 1], d[o + 2]);
    if (!Number.isFinite(r)) bad++;
    if (r > 70) far++;
    if (r < 25) near++;
  }
  assert.equal(bad, 0);
  assert.ok(far > n * 0.04, 'in the tails: ' + far);
  assert.ok(near > n * 0.25, 'round the heart: ' + near);
});

test('Galaxy: the first cloud: one star alone, then more and more, all of them before the groove', function () {
  assert.equal(litAt(0), 0);
  assert.equal(litAt(0.02), 1);
  assert.equal(litAt(0.1), 1);
  assert.equal(litAt(1), 90);
  for (let i = 1; i <= 200; i++) assert.ok(litAt(i / 200) >= litAt((i - 1) / 200));
  // they catch on the beat: never between two
  enter(); let last = 0;
  play('intro', 32, { len: 32, each: function () {
    const lit = g.u.uLit.value as number;
    if (lit !== last && last > 0) assert.ok(pos - Math.floor(pos) < 1.5 * STEP, 'a star caught at ' + pos.toFixed(2));
    last = lit;
  } });
  assert.ok(last > 60, 'lit: ' + last);
});

test('Galaxy: every kick sends one wave out on the music\'s clock; a jump of the music leaves none of the old place', function () {
  enter(100); play('groove', 12);
  assert.ok(Math.abs((g.u.uPulse.value as number) - (64 + (pos - STEP) % 64)) < 1e-6);
  assert.ok(g.wv.filter(function (x) { return x > 0.3; }).length >= 12);
  pos = 500.7; // a cue into another place, past the beat's kick
  play('groove', STEP);
  assert.equal(g.wv.filter(function (x) { return x > 0; }).length, 0);
  pos = 520; play('breakdown', 20);
  assert.ok(g.wv.every(function (x) { return x < 0.05; }), 'no kick, no wave');
});

test('Galaxy: in the groove every beat of the clock sends its wave and lifts the arms, also where the ear misses the kick or hears it early', function () {
  const deaf: Array<[string, (ph: number) => number]> = [['never heard', function () { return 0; }], ['heard before the beat', function (ph) { return ph > 0.85 ? 0.9 : 0; }]];
  for (const [name, heard] of deaf) {
    enter(100); play('intro', 16, { len: 16, audio: { kick: 0 } });
    const first = pos, light: number[] = [];
    for (let i = 0; i < 8 / STEP; i++) {
      play('groove', STEP, { len: 64, start: i * STEP, audio: { kick: heard(pos - Math.floor(pos)) } });
      if (i % 26 === 3 || i % 26 === 20) light.push(g.u.uArmLift.value as number);
    }
    const waves = [0, 1, 2, 3, 4, 5, 6].map(function (n) { return g.wv[(Math.round(first) + n) % 16]; });
    assert.ok(waves.every(function (x) { return x > 0.45; }), 'a kick ' + name + ': waves of the first seven beats ' + waves.map(function (x) { return x.toFixed(2); }).join(' '));
    assert.ok(light.every(function (x, i) { return i % 2 === 1 || x > light[i + 1] + 0.1; }), 'a kick ' + name + ': the arms on the beat and between two ' + light.map(function (x) { return x.toFixed(2); }).join(' '));
  }
});

test('Galaxy: its own exit takes the whole frame from any chapter, and called off it leaves nothing behind', function () {
  for (const c of CHAPTERS) {
    const o = { len: 200, start: 60, drops: c === 'peak' ? 1 : 0 };
    enter(); play(c, 8, o);
    assert.equal(g.parts.flood.visible, false, c + ': nothing of it at rest');
    const out = function (x: number): void { play(c, STEP, Object.assign({}, o, { start: 68, frame: { own: true, moment: 'phrase', moveBeats: 4, exit: x } })); };
    for (let i = 1; i <= 40; i++) { out(i / 40); assert.deepEqual(wrong(), [], c + ' on its way out'); }
    assert.ok((g.u.uFlood.value as number) > 0.999, c + ': the light has the frame');
    assert.ok(s.camera.position.length() < 19 && (c === 'drop' || logoWidth() < 0.95), c + ': we have fallen into the heart: ' + s.camera.position.length().toFixed(1));
    for (let i = 39; i >= 0; i--) out(i / 40);
    assert.equal(g.parts.flood.visible, false, c + ': gone again');
    const r = s.camera.position.length(), r0 = Math.exp(g.pose.lr);
    assert.ok(Math.abs(r / r0 - 1) < 0.05, c + ': back where the chapter has us: ' + r.toFixed(1) + ' of ' + r0.toFixed(1));
  }
});

test('Galaxy: it comes in through the dark as its story begins, out of the light in the middle of a track', function () {
  const come = function (c: Chapter): number {
    enter(); let most = 0;
    for (let i = 0; i <= 40; i++) { play(c, STEP, { len: 200, start: i * STEP, frame: { own: true, moment: 'phrase', moveBeats: 8, exit: 0, arrive: i / 40 } }); most = Math.max(most, g.u.uFlood.value as number); assert.deepEqual(wrong(), []); }
    assert.equal(g.parts.flood.visible, false, c + ': the light is gone when it has come in');
    return most;
  };
  assert.equal(come('intro'), 0);
  assert.ok(come('groove') > 0.99);
});

test('Galaxy: nothing it draws switches in one frame at the first or the last frame of its own exit and entrance, also when the chapter changes in the middle', function () {
  const measures = ['uFlood', 'uLogoOn', 'uVeil', 'uBurst', 'uRays', 'uDeep', 'uBeacon', 'uCloud', 'uMeteors', 'uNebI', 'uDisc', 'uRiver'];
  const read = function (): number[] { return measures.map(function (k) { return g.u[k].value as number; }).concat([s.camera.fov / 30, Math.log(s.camera.position.length()) * 1.5]); };
  const bad: string[] = [];
  const follow = function (name: string, run: (each: () => void) => void): void {
    let was: number[] | null = null;
    run(function () {
      const now = read();
      if (was) now.forEach(function (v, i) { if (Math.abs(v - was![i]) > 0.12) bad.push(name + ': ' + (measures[i] || (i === measures.length ? 'the lens' : 'the way to the heart')) + ' ' + was![i].toFixed(2) + ' > ' + v.toFixed(2)); });
      was = now;
    });
  };
  const N = 110, quiet = { kick: 0, beat: 0 }; // 8 beats
  for (const c of CHAPTERS) for (const next of CHAPTERS) {
    if (c === 'drop' || next === 'drop') continue; // a drop may hit at once
    const drops = c === 'peak' || c === 'outro' ? 1 : 0;
    follow('exit, ' + c + ' > ' + next, function (each) {
      enter(); play(c, 30, { len: 64, drops, audio: quiet }); play(c, STEP, { len: 64, start: 30, drops, audio: quiet, each });
      for (let i = 0; i <= N; i++) play(i < N / 2 ? c : next, STEP, { len: 64, start: i < N / 2 ? 30 + i * STEP : (i - N / 2) * STEP, drops, audio: quiet, each, frame: { own: true, moment: 'phrase', moveBeats: 8, exit: i / N } });
    });
    follow('entrance, ' + c + ' > ' + next, function (each) {
      enter();
      for (let i = 0; i <= N; i++) play(i < N / 2 ? c : next, STEP, { len: 64, start: i < N / 2 ? i * STEP : (i - N / 2) * STEP, drops, audio: quiet, each, frame: { own: true, moment: 'phrase', moveBeats: 8, exit: 0, arrive: i / N } });
      play(next, 2, { len: 64, start: N / 2 * STEP, drops, audio: quiet, each });
    });
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 12), []);
});

test('Galaxy: a chapter that lasts for minutes goes somewhere: early, in the middle and late are three pictures', function () {
  const at = function (c: Chapter, p: number, drops: number): number[] {
    const len = 240;
    enter(); play(c, 40, { len, start: p * len, drops, frame: { variant: 0 } });
    const cam = s.camera.position, up = Math.atan2(cam.y, Math.hypot(cam.x, cam.z));
    return [Math.log(cam.length()) * 2, up * 2, g.encA / 10, g.lv.grow * 2, g.lv.heart, (g.u.uSunA.value as THREE.Vector3).dot(g.u.uMoonU.value as THREE.Vector3) * 4 * g.lv.moon];
  };
  for (const [c, drops] of [['groove', 0], ['breakdown', 0], ['breakdown', 1], ['peak', 1]] as Array<[Chapter, number]>) {
    const a = at(c, 0.05, drops), b = at(c, 0.45, drops), d = at(c, 0.8, drops);
    const apart = function (x: number[], y: number[]): number { return x.reduce(function (n, v, i) { return n + Math.abs(v - y[i]); }, 0); };
    assert.ok(apart(a, b) > 0.35 && apart(b, d) > 0.3, c + ' (' + drops + ' drops): early to middle ' + apart(a, b).toFixed(2) + ', middle to late ' + apart(b, d).toFixed(2));
  }
});

test('Galaxy: a layer of added light is laid over by its light alone: its alpha has added up with every sprite', function () {
  for (const k of ['gas', 'veils', 'rays']) {
    const m = (g.parts[k] as THREE.Mesh).material as THREE.ShaderMaterial;
    assert.equal(m.blending, THREE.AdditiveBlending, k);
    assert.ok(m.defines && 'BEHIND' in m.defines && /#ifdef BEHIND[^#]*c\.a = 1\.0;/.test(m.fragmentShader), k + ' multiplies its light by the alpha of its layer');
  }
  for (const k of ['disc', 'cloud']) assert.ok(!('BEHIND' in (((g.parts[k] as THREE.Mesh).material as THREE.ShaderMaterial).defines || {})), k + ' needs its alpha: what shines through it');
});

test('Galaxy: from any chapter into any other, on the beat or between two, nothing seen comes or goes in one frame but with a drop', function () {
  // what the frame is made of, without the kick's own pulse (the kick is held still; the ring on each bar's first beat is a pulse too)
  const names = ['uLogoOn', 'uVeil', 'uBurst', 'uRays', 'uDeep', 'uBeacon', 'uCloud', 'uCloudGlow', 'uMeteors', 'uNebI', 'uDisc', 'uDim', 'uRiver', 'uMerge', 'uBurn', 'uCrack', 'uPops', 'uGrow', 'uBVis', 'uBridge', 'uWaveI', 'uSpikes', 'uForm', 'uOthI', 'uBlaze', 'uTails', 'uShade'];
  const read = function (): number[] {
    return names.map(function (k) { return g.u[k].value as number; }).concat([s.bloom * 2, s.split, s.camera.fov / 30, logoWidth() * 2, g.lv.moon, (g.lv.moon > 0.5 ? 2 * g.lv.moon - 1 : 0) * (g.u.uSunA.value as THREE.Vector3).dot(g.u.uMoonU.value as THREE.Vector3)]); // (half way up it is still under the frame)
  };
  const more = ['bloom', 'split', 'the lens', 'the logo\'s width', 'the moon', 'the light over the moon'];
  const bad: string[] = [];
  for (const a of CHAPTERS) for (const b of CHAPTERS) for (const half of [0, 0.5]) for (const start of [0, 30]) {
    if (a === b || b === 'drop') continue;
    const still = { kick: 0, beat: 0, intensity: 0.8 }, drops = a === 'drop' || a === 'peak' ? 1 : 0;
    enter(100 + half, 2); play(a, 20, { len: 64, drops, audio: still });
    let was = read();
    play(b, 6, { len: 64, start, drops, audio: still, each: function () {
      const now = read();
      now.forEach(function (v, i) { if (Math.abs(v - was[i]) > 0.13) bad.push(a + ' > ' + b + (half ? ' between two beats' : '') + (start ? ' into its middle' : '') + ': ' + (names[i] || more[i - names.length]) + ' ' + was[i].toFixed(2) + ' > ' + v.toFixed(2)); });
      was = now;
    } });
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 20), []);
});

test('Galaxy: in every chapter each frame writes every number that the parts in the picture read: a mark set on them is gone a frame later', function () {
  // given once and for all; the camera's own matrices are three's to write
  const once = ['uSdf', 'uNoise', 'uVol', 'uSim', 'uMoonTex', 'uGround', 'uRockTex', 'uProbeTex', 'uHW', 'uSpikes', 'uCamWorld', 'uProjInv', 'tSoft', 'uSpin', 'uNearFade', 'uMaxPx'], MARK = 12345.5;
  const page = Object.keys(U).map(function (k) { return U[k as keyof typeof U] as unknown; }); // the page's to write
  type Box = { value: unknown };
  /** The numbers read by what is in the picture now, by part and name: the scene's and the parts' own. */
  const inPicture = function (): Array<[string, Box]> {
    const seen = new Set<Box>(), out: Array<[string, Box]> = [];
    for (const part of Object.keys(g.parts)) {
      if (!g.parts[part.replace(' soft', '')].visible) continue;
      const m = (g.parts[part] as THREE.Mesh).material as THREE.ShaderMaterial, text = (m.vertexShader + m.fragmentShader).replace(/uniform[^;]*;/g, '');
      for (const k of Object.keys(m.uniforms)) {
        const box = m.uniforms[k] as Box;
        if (seen.has(box) || page.indexOf(box) >= 0 || once.indexOf(k) >= 0 || !new RegExp('\\b' + k + '\\b').test(text)) continue;
        if (k === 'uBlobC' && !('FLOWN' in (m.defines || {}))) continue; // only the encounter's sprites have the other galaxy's colour
        seen.add(box); out.push([part + ': ' + k, box]);
      }
    }
    return out;
  };
  const left: string[] = [];
  let least = 999;
  for (const c of CHAPTERS) {
    const drops = c === 'drop' || c === 'peak' || c === 'outro' ? 1 : 0;
    enter(); play(c, 12, { len: 64, start: c === 'drop' ? 0 : 24, drops });
    const undo: Array<() => void> = [], boxes = inPicture().filter(function (b) { return !(b[1].value instanceof Float32Array); });
    least = Math.min(least, boxes.length);
    for (const [, box] of boxes) {
      const v = box.value;
      if (typeof v === 'number') { undo.push(function () { if (box.value === MARK) box.value = v; }); box.value = MARK; }
      else for (const o of (Array.isArray(v) ? v : [v]) as THREE.Vector3[]) { const was = o.toArray(); undo.push(function () { if (o.toArray()[0] === MARK) o.fromArray(was as [number, number, number]); }); o.fromArray(was.map(function () { return MARK; }) as [number, number, number]); }
    }
    play(c, STEP, { len: 64, start: c === 'drop' ? 12 : 36, drops });
    for (const [name, box] of boxes) if (numbers(box.value).some(function (x) { return x === MARK; })) left.push(c + ', ' + name);
    undo.forEach(function (f) { f(); });
  }
  assert.ok(least > 45, 'numbers found in the poorest chapter: ' + least);
  assert.deepEqual(left, []);
  // the waves of the kicks: one list for the disc and the far sky, all of it new when the scene comes in
  assert.equal(g.u.uDeepWv.value, g.u.uWv.value);
  enter(); g.wv.fill(MARK); play('groove', STEP);
  assert.ok(Array.from(g.wv).every(function (x) { return x <= 1; }), 'waves of another visit are left');
});

test('Galaxy: the whole cloud glows at the end of the intro, and more on a kick and with a voice', function () {
  const glow = function (over: Partial<AudioFrame>, vocal: number): number { enter(); play('intro', 56, { len: 60, audio: over, story: { vocal } }); return g.u.uCloudGlow.value as number; };
  const still = glow({ kick: 0 }, 0);
  assert.ok(still > 0.5, 'it glows: ' + still.toFixed(2));
  assert.ok(glow({ kick: 1 }, 0) > still + 0.2, 'a kick');
  assert.ok(glow({ kick: 0 }, 1) > still + 0.2, 'a voice');
  enter(); play('intro', 4, { len: 60 });
  assert.ok((g.u.uCloudGlow.value as number) < 0.05, 'cold as it begins');
});

test('Galaxy: what follows the intro does not open in the dark: what the cloud loses the spiral already has, on each of the first eight beats', function () {
  // shares of the light each has when it has the picture to itself; the disc's shader takes uDisc twice, and a thick disc shines more
  const cloud = function (): number { return (g.u.uCloud.value as number) * (g.u.uCloudGlow.value as number) / 0.75; };
  const disc = function (): number { return Math.pow(g.u.uDisc.value as number, 2) * (g.u.uThick.value as number); };
  const still = { kick: 0, beat: 0 }, bad: string[] = [];
  // most tracks go into a groove, some straight into a breakdown or a build; and it may come between two beats
  for (const next of ['groove', 'breakdown', 'build'] as Chapter[]) for (const len of [16, 64, 128]) for (const half of [0, 0.5]) {
    const name = 'intro of ' + len + ' > ' + next;
    enter(100 + half); play('intro', len, { len, audio: still });
    const before = cloud();
    const glow = g.u.uCloudGlow.value as number;
    let ember = 1, most = 0;
    assert.ok(before > 0.9 && disc() === 0, 'the intro ends in the cloud alone: ' + before.toFixed(2));
    for (let beat = 0; beat < 8; beat++) {
      let least = 9;
      play(next, 1, { len: 64, start: beat, audio: still, each: function () {
        least = Math.min(least, cloud() + disc()); most = Math.max(most, disc());
        if ((g.u.uCloud.value as number) > 0) ember = Math.min(ember, (g.u.uCloudGlow.value as number) / glow);
      } });
      if (least < 0.75 * before) bad.push(name + ', beat ' + (beat + 1) + ': ' + least.toFixed(2) + ' of the light');
    }
    if (most > 1.05) bad.push(name + ': the spiral outshines the logo that is still coming: ' + most.toFixed(2) + ' of its light');
    if (ember < 0.5) bad.push(name + ': the last dust hangs dark before the spiral, its glow at ' + ember.toFixed(2));
    assert.ok(g.u.uCloud.value === 0 && disc() > 0.9, name + ': after two bars the spiral has the picture: ' + disc().toFixed(2) + ', cloud ' + (g.u.uCloud.value as number).toFixed(2));
  }
  assert.deepEqual(bad, []);
});

test('Galaxy: the kick is seen from the first beat of the groove: on the first two it lights the dust as much as in the intro, and what is left after them ever more', function () {
  const glow = function (c: Chapter, start: number, kick: number): number { // the dust's light in the middle of the chapter's next beat
    play(c, 0.5, { len: 64, start, audio: c === 'groove' ? { kick: 0, beat: kick } : { kick, beat: 0 } }); // on a real track the ear misses the groove's kick: its beat is the clock's
    return (g.u.uCloud.value as number) * (g.u.uCloudGlow.value as number);
  };
  /** The dust's light without a kick and what a kick adds to it, `beat` beats into the groove (-1: at the end of the intro). */
  const adds = function (beat: number): { still: number; kick: number } {
    const at = function (kick: number): number {
      enter(); play('intro', 63.5, { len: 64, audio: { kick: 0, beat: 0 } });
      if (beat < 0) return glow('intro', 63.5, kick);
      play('intro', 0.5, { len: 64, start: 63.5, audio: { kick: 0, beat: 0 } });
      if (beat > 0) play('groove', beat, { len: 64, audio: { kick: 0, beat: 0 } });
      return glow('groove', beat, kick);
    };
    const still = at(0);
    return { still, kick: at(1) - still };
  };
  const intro = adds(-1), groove = [0, 1, 2, 3].map(adds), share = intro.kick / intro.still;
  assert.ok(share > 0.3 && share < 0.6, 'the intro swells with it: ' + share.toFixed(2));
  groove.forEach(function (x, i) {
    assert.ok(x.kick / x.still > share + 0.1, 'beat ' + (i + 1) + ': a kick adds ' + (x.kick / x.still).toFixed(2) + ' of the dust\'s light, in the intro ' + share.toFixed(2));
    if (i < 2) assert.ok(x.kick > 0.9 * intro.kick, 'beat ' + (i + 1) + ': it adds ' + x.kick.toFixed(2) + ', in the intro ' + intro.kick.toFixed(2));
  });
});

test('Galaxy: no code of the scene stands behind a comment on its line, where it would never run', function () {
  // code after which a comment ends as code ends (a statement's ; or a brace): prose behind code never does
  const dead = function (l: string): boolean { return /^\s*[^\s/*].*?\/\/.*[;{}]\s*$/.test(l); };
  assert.ok(dead('    a.b = 1; // because c.d = 2;') && dead('    f(); // now if (x) {') && dead('  look(); // up cam.lookAt(show.look);'), 'it sees a statement of any kind');
  assert.ok(!dead('    a.b = 1; // this.far = 1 at the end') && !dead('    // a line of prose; it ends so;') && !dead('    a.b = 1; // one thing; another'), 'it lets prose be');
  const lines = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'visualizer', 'scenes', 'galaxy.ts'), 'utf8').split('\n');
  assert.deepEqual(lines.map(function (l, i) { return (i + 1) + ': ' + l; }).filter(function (l) { return dead(l.replace(/^\d+: /, '')); }), []);
});

// ------------------------------------------------------------------ Voyager
/** Where a point stands on the screen (-1..1 each way) and how far off. */
function onScreen(p: THREE.Vector3): { x: number; y: number; far: number } {
  const far = p.distanceTo(s.camera.position), q = p.clone().project(s.camera);
  return { x: q.x, y: q.y, far };
}

test('Galaxy: Voyager glides past in a breakdown that has time for it: in from the right, once right before the letters, clear of the ground, never a jump, gone before the next chapter', function () {
  const at = new THREE.Vector3(), was = new THREE.Vector3(), bad: string[] = [];
  for (const [len, drops] of [[96, 0], [160, 1], [288, 0]] as Array<[number, number]>) {
    enter(); play('groove', 16, { drops });
    let seen = 0, shown = false, near = 99, over = 0, first = 0;
    play('breakdown', len, { len, drops, each: function () {
      const now = g.parts.probe.visible, name = len + ' beats, ' + drops + ' drops: ';
      if (now) {
        at.setFromMatrixPosition(g.parts.probe.matrix);
        const q = onScreen(at), stand = at.distanceTo(g.u.uMoonC.value as THREE.Vector3) - 22;
        if (!shown && q.x < 1.05) bad.push(name + 'it pops up at ' + q.x.toFixed(2));
        const seenAt = at.clone().applyMatrix4(s.camera.matrixWorldInverse); // from where we are: the moon carries it, and may itself still be coming
        if (shown && was.distanceTo(seenAt) > 0.12 + 0.06 * q.far) bad.push(name + 'it jumps by ' + was.distanceTo(seenAt).toFixed(2) + ', ' + q.far.toFixed(1) + ' off');
        was.copy(seenAt);
        if (stand < 0.9 * 0.42) bad.push(name + 'it is in the ground: ' + stand.toFixed(2));
        // its dish goes by before the word: its middle over the letters
        const box = new THREE.Box3(), word = g.logo.geometry.boundingBox || (g.logo.geometry.computeBoundingBox(), g.logo.geometry.boundingBox!);
        for (const x of [word.min.x, word.max.x]) for (const y of [word.min.y, word.max.y]) box.expandByPoint(new THREE.Vector3(x, y, 0).applyMatrix4(g.logo.matrixWorld).project(s.camera));
        const dish = new THREE.Vector3(0, 0, 1).applyMatrix4(g.parts.probe.matrix).project(s.camera);
        if (dish.x > box.min.x && dish.x < box.max.x && Math.abs(dish.y - (box.min.y + box.max.y) / 2) < 0.12) { over += STEP; if (!first) first = seen * STEP; }
        near = Math.min(near, q.far); seen++;
      }
      shown = now;
    } });
    if (over < 3 || over > 14 || first < 20) bad.push(len + ' beats, ' + drops + ' drops: its dish is before the letters for ' + over.toFixed(1) + ' beats, from beat ' + first.toFixed(0) + ' of its way');
    if (seen * STEP < 60 || near > 4) bad.push(len + ' beats: seen for ' + (seen * STEP).toFixed(0) + ', nearest ' + near.toFixed(1));
    if (len === 96 && shown) bad.push('it is still there as the build begins');
  }
  enter(); play('groove', 16); let any = false;
  play('breakdown', 32, { len: 32, each: function () { any = any || g.parts.probe.visible; } });
  assert.ok(!any, 'there is no time for it in 32 beats');
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 8), []);
});

/** All the corners of the real Voyager (live/galaxy/things.bin.gz), in its own frame. */
const VOYAGER = (function (): Float32Array {
  const b = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'live', 'galaxy', 'things.bin.gz')));
  return new Packed(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer).places('voyager.p');
})();
/**
 * What of the whole Voyager is in the picture: '' when nothing of it can be (all its corners lie beyond one side of what the
 * camera sees, so no strut between two of them crosses it either) and when all of it is smaller than a pixel.
 */
function inPicture(): string {
  const e = new THREE.Matrix4().multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse).multiply(g.parts.probe.matrix).elements;
  const beyond = [Infinity, Infinity, Infinity, Infinity, Infinity], lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], at = [0, 0, 0, 0];
  for (let i = 0; i < VOYAGER.length; i += 3) {
    for (let r = 0; r < 4; r++) at[r] = e[r] * VOYAGER[i] + e[4 + r] * VOYAGER[i + 1] + e[8 + r] * VOYAGER[i + 2] + e[12 + r];
    const w = at[3];
    [at[0] - w, -at[0] - w, at[1] - w, -at[1] - w, -w].forEach(function (d, k) { beyond[k] = Math.min(beyond[k], d); });
    for (let k = 0; k < 2; k++) { const q = Math.max(-1, Math.min(1, at[k] / Math.max(w, 0.1))); lo[k] = Math.min(lo[k], q); hi[k] = Math.max(hi[k], q); }
  }
  const wide = 960 * (hi[0] - lo[0]), high = 540 * (hi[1] - lo[1]);
  return beyond.some(function (d) { return d > 0; }) || Math.max(wide, high) < 1 ? '' : wide.toFixed(0) + 'x' + high.toFixed(0) + ' pixels of it';
}
const flight = g as unknown as { passed: number };

test('Galaxy: nothing of Voyager is in the picture on the first frame it is drawn, nor on the last, from any view and in a breakdown of any length', function () {
  const bad: string[] = [];
  let visits = 0;
  // a breakdown and the build after it, in beats, from the shortest to the longest a track has. The camera sways with the time: three times of it
  const lengths = [[16, 16], [24, 24], [32, 32], [48, 32], [64, 32], [64, 64], [80, 64], [96, 32], [100, 32], [128, 64], [136, 64], [144, 32], [160, 48], [164, 32], [180, 32], [208, 48], [240, 32], [272, 32], [288, 64]];
  lengths.forEach(function ([len, build], n) {
    for (let variant = 0; variant < 5; variant++) {
      const drops = (n + variant) % 2, start = 40 + 70 * ((n + 2 * variant) % 3), frame = { variant };
      const name = len + ' beats, view ' + variant + ', ' + drops + ' drops, from beat ' + start + ': ';
      let drawn = false, seen = 0, last = '';
      const each = function (): void {
        const now = g.parts.probe.visible;
        if (now && !drawn) { visits++; const first = inPicture(); if (first) bad.push(name + 'it comes with ' + first); }
        if (!now && drawn && last) bad.push(name + 'it goes with ' + last);
        if (now) { seen++; last = flight.passed > 74 ? inPicture() : 'all'; } // (all its corners, for the frames that can be its last)
        drawn = now;
      };
      enter(start, variant + 1);
      play('groove', 16, { drops, frame }); play('breakdown', len, { len, drops, frame, each }); play('build', build, { len: build, drops, frame, each });
      if ((len >= 64) !== (seen > 0)) bad.push(name + 'drawn on ' + seen + ' frames');
      if (drawn) bad.push(name + 'it is still there as the drop comes');
    }
  });
  assert.deepEqual(bad.slice(0, 12), []);
  assert.ok(visits >= 60, 'it came ' + visits + ' times');
});

test('Galaxy: Voyager never streaks: whatever hot cue comes, on or back, no frame moves it further across the picture than its ordinary visit does, and it comes and goes unseen', function () {
  const bad: string[] = [], few: number[] = [];
  for (let i = 0; i < VOYAGER.length; i += 3 * 23) few.push(VOYAGER[i], VOYAGER[i + 1], VOYAGER[i + 2]); // enough of it for how it moves
  let was: Float64Array | null = null;
  /** How far this frame has moved it, in pixels of 1920x1080: the corner that moved most of those in the picture now, from wherever it was, in the picture or out of it. */
  const moved = function (): number {
    const e = new THREE.Matrix4().multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse).multiply(g.parts.probe.matrix).elements;
    const now = new Float64Array(few.length / 3 * 2);
    let most = 0;
    for (let i = 0, k = 0; i < few.length; i += 3, k += 2) {
      const x = few[i], y = few[i + 1], z = few[i + 2], w = Math.max(0.01, e[3] * x + e[7] * y + e[11] * z + e[15]); // (behind us: thousands of pixels off)
      const px = now[k] = 960 * (1 + (e[0] * x + e[4] * y + e[8] * z + e[12]) / w), py = now[k + 1] = 540 * (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w);
      if (was && px > 0 && px < 1920 && py > 0 && py < 1080) most = Math.max(most, Math.hypot(px - was[k], py - was[k + 1]));
    }
    was = now;
    return most;
  };
  /** The furthest it moves in a frame through a breakdown of `len` beats, with a cue from beat `at` to beat `to`, and the build after it. */
  const run = function (len: number, at: number, to: number, view: number): number {
    const name = 'cue ' + at + ' > ' + to + ' of ' + len + ', view ' + view + ': ', frame = { variant: view };
    let most = 0, drawn = false, last = '';
    const each = function (): void {
      const now = g.parts.probe.visible;
      if (!now) { if (drawn && last) bad.push(name + 'it goes with ' + last); was = null; }
      else {
        if (!drawn) { const first = inPicture(); if (first) bad.push(name + 'it comes with ' + first); }
        most = Math.max(most, moved());
        last = flight.passed > 70 || flight.passed < 5 ? inPicture() : 'all';
      }
      drawn = now;
    };
    enter(40 + 37 * view, view + 1);
    play('groove', 16, { frame });
    if (at > 0) play('breakdown', at, { len, frame, each });
    play('breakdown', len - to, { len, start: to, frame, each }); play('build', 32, { len: 32, frame, each });
    if (drawn) bad.push(name + 'it is still there as the drop comes');
    return most;
  };
  const plain = Math.max(run(96, 0, 0, 0), run(96, 0, 0, 2), run(160, 0, 0, 4));
  assert.ok(plain > 8 && plain < 20, 'played through, a frame moves it at most ' + plain.toFixed(1) + ' pixels');
  const cues = [[96, 12, 76], [96, 24, 80], [96, 14, 22], [96, 13, 40], [96, 20, 50], [96, 30, 60], [96, 45, 70], [96, 0, 30], [96, 2, 30], [96, 40, 12], [96, 80, 16], [64, 15, 40], [160, 12, 40], [160, 16, 120], [240, 12, 212], [288, 14, 214], [240, 30, 140], [288, 150, 20], [288, 60, 260]];
  cues.forEach(function ([len, at, to], i) {
    const most = run(len, at, to, i % 5);
    if (most > 1.3 * plain) bad.push('cue ' + at + ' > ' + to + ' of ' + len + ', view ' + i % 5 + ': a frame moves it by ' + most.toFixed(0) + ' pixels, played through by ' + plain.toFixed(0));
  });
  assert.deepEqual(bad, []);
});

test('Galaxy: the record on Voyager turns and sparks on the music\'s beat, wherever in a beat the visit began', function () {
  const read = function (from: number, own: Partial<Frame>): number[] {
    enter(from); play('breakdown', 141.25 - from, { len: 200 }); play('breakdown', STEP, { len: 200, start: 141.25 - from, frame: own });
    const r = g.u.uRecord.value as THREE.Vector2;
    return [r.x, r.y];
  };
  const a = read(100, {}), b = read(100.4, { beats: 7.7 }); // (the scene's own count says something else)
  assert.ok(Math.abs(Math.sin(a[0] - b[0])) < 0.05, 'how far it has turned: ' + a[0] + ' and ' + b[0]);
  assert.ok(Math.abs(a[1] - b[1]) < 0.05, 'the beat on it');
});

test('Galaxy: the flight over the ground begins at Tycho, after a drop at Clavius, and is not thrown back by a cue inside the breakdown', function () {
  const at = function (): THREE.Vector2 { return (g.u.uMoonAt.value as THREE.Vector2).clone(); };
  enter(); play('groove', 16); play('breakdown', 1, { len: 96 });
  const tycho = at(); assert.ok(tycho.distanceTo(new THREE.Vector2(9.35, 4.75)) < 0.3, 'Tycho: ' + tycho.toArray());
  enter(); play('peak', 16, { drops: 1 }); play('breakdown', 1, { len: 96, drops: 1 });
  const clavius = at(); assert.ok(clavius.distanceTo(new THREE.Vector2(10.35, 11.3)) < 0.3, 'Clavius: ' + clavius.toArray());
  const before = at(); play('breakdown', 1, { len: 96, start: 40, drops: 1 });
  assert.ok(at().distanceTo(before) < 0.3, 'a cue on: ' + at().distanceTo(before));
});
