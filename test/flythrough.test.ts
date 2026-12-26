// The Flythrough scene, the night race: what is drawn and when.
// - Every pass mirrored under the ground turns its faces inside out, so it must cull the other side.
// - Every layer that scrolls with the travel comes TOWARD the camera, as the gates do.
// - Everything that keeps time with the beat follows the MUSIC's beat clock: on the road the gates pass on the kick at any
//   intensity, each logo is passed once on its downbeat, the leaping road lands on the downbeats, and a visit that began
//   0.4 beat later shows the same picture at the same live beat.
// - The story: any chapter can follow any other without a jump, every chapter holds for minutes, the logo is small until
//   the drop and as wide as the screen there with nothing before it, and a flash is a single hit.
// - update() never throws and keeps every uniform finite, whatever the frame holds.
// - The rivals are real cars: they stand on the road, their noses the way they go, and sink with the lights.
// - Its own exit and entrance (the race's lights) are drawn from exit and arrive alone: exactly the usual picture
//   at rest, the same state after a change that runs out and back, bounded at every tempo, nothing popping on.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { CAR_FS, CAR_LANE, CLOUD_FS, CLOUD_HI, DUST_VS, FLOOR_FS, Flythrough, HUBS, ROAD_FS, RUN_WRAP, SHELL_FS, SPARK_VS, STREAK_VS, TOWER_VS, leapY, lightsOn, litBase, stateOf, warp } from '../src/visualizer/scenes/flythrough';
import { AT_REST, Frame, Kind, Moment, Moves, Scene } from '../src/visualizer/scene';
import { CHAPTERS, Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { plan } from '../src/visualizer/transitions';
import { Packed } from '../src/visualizer/stock';

const BPM = 126;
const DT = 1 / 60;

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
/** The page's audio frame for a perfect clock at live beat `pos` (one phrase from beat 0). */
function audio(pos: number, intensity: number, over: Record<string, unknown> = {}): Frame['audio'] {
  const bi = Math.floor(pos);
  const ph = pos - bi;
  return Object.assign({
    time: pos * 60 / BPM, dt: DT, bpm: BPM, beatPos: pos, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: (((bi % 4) + 4) % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: 0.5, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5,
    intensity, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}

type U1<T> = { value: T };
type Solid = { uOff: U1<THREE.Vector3>; uSizeG: U1<THREE.Vector2>; uOn: U1<number>; uSink: U1<number> };
type Internals = {
  dist: number; lastVis: number; seg: { L: number; v: number }; passBeats: number; landBeats: number; mode: string; rate: number; free: number;
  burst: { t: number; x: number; y: number; z: number; run: number }; run: number; path: Float32Array; barrel: number;
  sparkU: { uBurstT: U1<number>; uBurstPos: U1<THREE.Vector3>; uSparkY: U1<number>; uSparkV: U1<number> }; sparks: THREE.Points; floor: THREE.Mesh; flash: THREE.Mesh;
  flashU: { uFlashK: U1<number> }; bgU: { uDest: U1<THREE.Vector4>; uSun: U1<THREE.Vector3> };
  gates: THREE.Mesh[]; gateU: Solid[]; titan: THREE.Mesh[]; titanU: Solid; titanAt: { z: number; w: number; k: number };
  fOff: THREE.InstancedBufferAttribute; fInfo: THREE.InstancedBufferAttribute; fRot: THREE.InstancedBufferAttribute;
  rOff: THREE.InstancedBufferAttribute; rInfo: THREE.InstancedBufferAttribute; rRot: THREE.InstancedBufferAttribute;
  flInfo: THREE.InstancedBufferAttribute; roofT: THREE.InstancedBufferAttribute; roofU: THREE.InstancedBufferAttribute; rivPos: THREE.BufferAttribute;
  carAt: THREE.InstancedBufferAttribute; carTurn: THREE.InstancedBufferAttribute; carSolid: THREE.InstancedBufferAttribute;
  u: { uLights: U1<THREE.Vector4>; uLitW: U1<THREE.Vector2>; uOpen: U1<number>; uGap: U1<number>; uRun: U1<number>; uTitan: U1<THREE.Vector4> };
};
function inner(s: Flythrough): Internals { return s as unknown as Internals; }
function gmod(x: number, y: number): number { return x - y * Math.floor(x / y); }

/** The story of chapter `ch`, `beats` into it, of `len` beats (0: as the microphone tells it, its length not known). */
function told(ch: Chapter, beats: number, len: number, drops = 0, more: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, {
    chapter: ch, beatsIn: beats, p: len ? Math.min(1, beats / len) : 1 - Math.exp(-beats / 40), beatsLeft: len ? Math.max(0, len - beats) : null,
    toDrop: len && ch === 'build' ? Math.max(0, len - beats) : null, drops, source: len ? 'decks' as const : 'microphone' as const,
  }, more);
}

/** Run a visit from live beat `from` to live beat `to` (frames at 60 a second). `onStep` sees every frame. */
function visit(s: Flythrough, from: number, to: number, intensity: number, sceneBeatsOffset: number,
  onStep?: (pos: number, a: Frame['audio']) => void): void {
  const n = Math.round((to - from) / (DT * BPM / 60));
  const step = (to - from) / n;   // ends exactly on `to`
  for (let i = 0; i <= n; i++) {
    const pos = i === n ? to : from + i * step;
    const a = audio(pos, intensity, { onBeat: Math.floor(pos) > Math.floor(pos - step) });
    const t = (pos - from) * 60 / BPM;
    s.update(Object.assign({ audio: a, t, beats: pos - from + sceneBeatsOffset, travel: (pos - from) * 0.8 + sceneBeatsOffset, dt: DT,
      colors: colors(), variant: 0, story: told('groove', pos - from, 0) }, AT_REST));
    if (onStep) onStep(pos, a);
  }
}

// ---- 1. Mirrored passes cull the other side --------------------------------------------------
test('Flythrough: every pass mirrored under the ground culls the other side (its faces turn inside out)', function () {
  const s = new Flythrough();
  const rows: Array<[string, number]> = [];
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m && m.uniforms && m.uniforms.uMirror && m.uniforms.uMirror.value === 1) rows.push([o.type + ' ro' + o.renderOrder, m.side]);
  });
  assert.ok(rows.length >= 8, 'the logos, the gates, the city, the road\'s tunnels and the rivals are mirrored');
  const wrong = rows.filter(function (r) { return r[1] !== THREE.BackSide && r[1] !== THREE.DoubleSide; }).map(function (r) { return r[0]; });
  assert.deepEqual(wrong, []);
});

// ---- 2. Every scrolling layer comes toward the camera ------------------------------------------
// The shipped GLSL expressions, evaluated: GLSL mod() is x - y * floor(x / y).
function glsl(src: string, re: RegExp, what: string): string {
  const m = re.exec(src);
  assert.ok(m, what + ': its line is not in the shader any more; update this test with it');
  return m![1];
}
function fn(expr: string, args: string[]): (...v: unknown[]) => number {
  // The expression is a line of this repo's own shader: plain arithmetic only, nothing else is evaluated
  assert.ok(/^[A-Za-z0-9_\s.+\-*/(),]+$/.test(expr), 'not plain arithmetic: ' + expr);
  // eslint-disable-next-line no-new-func
  const f = new Function(...args, 'gmod', 'return ' + expr.replace(/\bmod\(/g, 'gmod(') + ';') as (...v: unknown[]) => number;
  return function (...v: unknown[]): number { return f(...v, gmod); };
}

test('Flythrough: the streets, the speed lines, the dust and the towers come toward the camera with the travel (as the gates do)', function () {
  // A gate's z grows with the travel. Each layer's pattern must move the same way.
  const run = 37.3, dRun = 0.5;   // world units of travel, away from any wrap
  const street = fn(glsl(FLOOR_FS, /float zw = ([^;]+);/, 'the streets'), ['p', 'uRun']);
  // a street is where zw is a multiple of 64: follow the one near p.z = -50 as uRun grows
  const zStreet = function (u: number): number { const zw0 = street({ z: -50 }, u); return -50 + (Math.round(zw0 / 64) * 64 - zw0) / (street({ z: -49 }, u) - zw0); };
  const streak = fn(glsl(STREAK_VS, /float z = ([^;]+);/, 'the speed lines'), ['aS', 'span', 'uRun', 'speed']);
  const dust = fn(glsl(DUST_VS, /uDustAt\.z\) \* 44\.0, ([^;]+)\);/, 'the dust'), ['aS', 'span', 'uRun']);
  const tower = fn(glsl(TOWER_VS, /float z = ([^;]+);/, 'the towers'), ['aT', 'span', 'uRun']);
  const rows: Array<[string, number]> = [
    ['streets', zStreet(run + dRun) - zStreet(run)],
    ['speed lines', streak({ z: 0.3 }, 272, run + dRun, 1) - streak({ z: 0.3 }, 272, run, 1)],
    ['dust', dust({ z: 0.3 }, 136, run + dRun) - dust({ z: 0.3 }, 136, run)],
    ['towers', tower({ y: 0.3 }, 1088, run + dRun) - tower({ y: 0.3 }, 1088, run)],
  ];
  const away = rows.filter(function (r) { return !(r[1] > 0); }).map(function (r) { return r[0] + ' moves ' + r[1].toFixed(2); });
  assert.deepEqual(away, []);
});

test('Flythrough: every pattern that scrolls repeats exactly where the run wraps, so nothing pops there', function () {
  const bad: string[] = [];
  // the lengths each shader divides the running distance by
  const rows: Array<[string, string, RegExp]> = [
    ['streets, lamps, traffic and puddles', FLOOR_FS, /\bzw \/ ([0-9.]+)/g], ['the road', ROAD_FS, /\bvS(?: \+ [^;]*?\))?\)? \/ ([0-9.]+)/g],
    ['tunnels', SHELL_FS, /\b(?:vP\.z|arrow) \/ ([0-9.]+)/g], ['clouds', CLOUD_FS, /\bq(?:\.x|\.z)? \/ ([0-9.]+)/g], ['clouds, their glow', CLOUD_FS, /\(p\.z - uRun\) \/ ([0-9.]+)/g], ['clouds tearing past', CLOUD_FS, /\bz \/ ([0-9.]+)/g],
    ['the city in the cars\' paint', CAR_FS, /- uRun\) \/ ([0-9.]+)/g],
  ];
  for (const [name, src, re] of rows) {
    const found = Array.from(src.matchAll(re)).map(function (m) { return Number(m[1]); });
    assert.ok(found.length > 0, name + ': no scrolling pattern found; update this test with the shader');
    for (const n of found) if (Math.abs(gmod(RUN_WRAP / n + 0.5, 1) - 0.5) > 1e-9) bad.push(name + ': every ' + n);
  }
  for (const [name, src, speeds] of [['towers', TOWER_VS, [1]], ['speed lines', STREAK_VS, [1, 1.25, 1.5, 1.75]], ['dust', DUST_VS, [1]]] as Array<[string, string, number[]]>) {
    const span = Number(glsl(src, /float span = ([0-9.]+);/, name));
    for (const v of speeds) if (gmod(RUN_WRAP * v, span) !== 0) bad.push(name + ': every ' + span + ' at ' + v);
  }
  assert.deepEqual(bad, []);
});

test('Flythrough: a speed line is brightest at its head, the end nearest the camera', function () {
  const line = /vC = [^;]*\* \(([^()]*position\.y[^()]*)\);/.exec(STREAK_VS);
  assert.ok(line, 'the streak colour line is not in the shader any more; update this test with it');
  const glow = fn(line![1], ['position']);
  // the quad runs from z (position.y = 0) to z + len (position.y = 1): y = 1 is the end nearest the camera
  assert.ok(/z \+ position\.y \* len/.test(STREAK_VS), 'the streak geometry changed; update this test with it');
  assert.ok(glow({ y: 1 }) > glow({ y: 0 }), 'brighter at the head than at the tail');
});

// ---- 2b. The rush under a logo -----------------------------------------------------------------
test('Flythrough: the rush under a logo keeps every gate on its beat (the distance is continuous, increasing, the same each logo)', function () {
  const bad: string[] = [];
  const h = 1e-4;
  let last = warp(-20);
  for (let d = -20 + 0.01; d < 60; d += 0.01) {
    const w = warp(d);
    if (!(w > last)) bad.push('not increasing at ' + d.toFixed(2));
    if (w - last > 0.01 * 2.2 + 1e-6) bad.push('jumps at ' + d.toFixed(2));
    last = w;
    const each = warp(d + 8) - warp(d);
    if (Math.abs(each - warp(8) + warp(0)) > 1e-9) bad.push('a logo of ' + each.toFixed(4) + ' at ' + d.toFixed(2));
  }
  for (const g of [-8, 0, 8, 16, 8 * 125000]) {
    const sp = (warp(g + h) - warp(g - h)) / (2 * h);
    if (Math.abs(sp - 2.2) > 1e-3) bad.push('speed ' + sp.toFixed(3) + ' under the logo at ' + g);
    for (const away of [2, 4, 6]) {
      const sa = (warp(g + away + h) - warp(g + away - h)) / (2 * h);
      if (Math.abs(sa - 1) > 1e-3) bad.push('speed ' + sa.toFixed(3) + ' ' + away + ' beats after the logo at ' + g);
    }
  }
  assert.deepEqual(bad, []);
});

// ---- 3. The beat clock -----------------------------------------------------------------------
for (const I of [0.45, 0.5, 0.55, 0.6, 0.75, 1]) {
  test('Flythrough at intensity ' + I + ' in a groove: the gates pass on the kick (travel on the music\'s clock, no lag)', function () {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    visit(s, 16.4, 48.0, I, 0);
    const live = 48.0;
    const lag = gmod(live - inner(s).dist + 0.5, 1) - 0.5;   // beats the travel trails the live beat (mod 1)
    assert.ok(Math.abs(lag) < 1e-6, 'the travel is ' + lag.toFixed(3) + ' beat off the live beat');
    const gateLag = gmod(live - inner(s).dist + 4, 8) - 4;    // and on the 8-beat logo grid of the phrase
    assert.ok(Math.abs(gateLag) < 1e-6, 'the logos are ' + gateLag.toFixed(3) + ' beat off the phrase');
  });
}

for (const I of [0.5, 0.75, 1]) {
  test('Flythrough at intensity ' + I + ': each logo is passed once, on its downbeat', function () {
    const s = new Flythrough();
    s.enter();
    let last = inner(s).passBeats;
    const fired: number[] = [];
    visit(s, 3.3, 41.0, I, 0, function (pos) {
      const b = inner(s).passBeats;
      if (b < last) fired.push(pos);   // set back to 0 by a pass
      last = b;
    });
    const step = DT * BPM / 60;
    const expected = [8, 16, 24, 32, 40];
    assert.equal(fired.length, expected.length, 'passes at ' + fired.map(function (p) { return p.toFixed(2); }).join(', '));
    fired.forEach(function (p, i) { assert.ok(p >= expected[i] - 1e-9 && p < expected[i] + step + 1e-9, 'a pass at beat ' + p.toFixed(3) + ', not on ' + expected[i]); });
  });
}

test('Flythrough: a visit that began 0.4 beat later shows the same picture at the same live beat', function () {
  const runs = [16.0, 16.4].map(function (from, i) {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    visit(s, from, 48.0, 0.45, i * 7.3);   // a quiet groove; the scene's own counts differ as well
    return {
      camera: s.camera.position.toArray().concat(s.camera.quaternion.toArray()),
      logos: Array.from(inner(s).fOff.array as Float32Array),
      gates: Array.from(inner(s).rOff.array as Float32Array).filter(function (_x, k) { return (inner(s).rInfo.array as Float32Array)[Math.floor(k / 3) * 4] > 0; }),
      road: Array.from(inner(s).path),
    } as Record<string, number[]>;
  });
  for (const k of Object.keys(runs[0])) {
    const a = runs[0][k], b = runs[1][k];
    assert.ok(a.length === b.length && a.every(function (v, i) { return Math.abs(v - b[i]) < 1e-4; }), k + ' differ');
  }
});

test('Flythrough: in a build too, a visit that began later shows the same camera at the same live beat (its roll among the gates is on the music\'s phrase)', function () {
  // entered at two places of the same build, 26 beats in all, then met at the same live beats
  const run = function (from: number): number[][] {
    const s = new Flythrough(), seen: number[][] = [];
    s.enter();
    s.resize(1920, 1080);
    const n = Math.round((46 - from) / (DT * BPM / 60));
    for (let i = 0; i <= n; i++) {
      const pos = 46 - (n - i) * DT * BPM / 60;
      s.update(Object.assign({ audio: audio(pos, 0.6), t: i * DT, beats: pos - from, travel: pos - from, dt: DT, colors: colors(), variant: 0, story: told('build', pos - 20, 32) }, AT_REST));
      if (n - i < 120) seen.push(s.camera.quaternion.toArray());
    }
    return seen;
  };
  const a = run(36), b = run(36.4), c = run(41.7);
  let worst = 0;
  a.forEach(function (q, i) { q.forEach(function (v, k) { worst = Math.max(worst, Math.abs(v - b[i][k]), Math.abs(v - c[i][k])); }); });
  assert.equal(a.length, 120);
  assert.ok(worst < 1e-4, 'the camera differs by ' + worst.toFixed(4));
});

test('Flythrough: a loop of a build\'s last beats, or a step of the music\'s clock, does not jerk the camera\'s roll', function () {
  const roll = new THREE.Euler(0, 0, 0, 'YXZ');
  for (const back of [1, 2, 4, 7.3]) {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    let live = 28, last = NaN, worst = 0;
    for (let i = 0; i < 900; i++) {
      live += DT * BPM / 60;
      if (live >= 40) live -= back;            // the deck's loop: the music's beat and the story go back with it
      s.update(Object.assign({ audio: audio(live, 0.6, { time: i * DT }), t: i * DT, beats: i * DT, travel: i * DT, dt: DT, colors: colors(), variant: 0, story: told('build', live - 9, 32) }, AT_REST));
      roll.setFromQuaternion(s.camera.quaternion, 'YXZ');
      const swing = roll.z;
      if (i > 0) worst = Math.max(worst, Math.abs(swing - last));
      last = swing;
    }
    assert.ok(worst < 0.012, 'looping ' + back + ' beats: the roll steps by ' + worst.toFixed(4) + ' in one frame');
  }
});

// ---- 3b. Every way the travel leaves the music's clock and comes back --------------------------
const GLIDE_MAX = 2.5;     // the fastest the travel may move, gates a beat (one a beat is normal); the drop's snap aside
const REJOIN_BEATS = 32;   // back on the clock within this many beats of the road's return
interface Phase { ch: Chapter; beats: number; jump?: number; stall?: number; drops?: number }
/** Play chapters of a track through one visit on the page's clock and watch the travel. */
function play(phases: Phase[]): string[] {
  const s = new Flythrough();
  s.enter();
  s.resize(1920, 1080);
  const step = DT * BPM / 60;
  const bad: string[] = [];
  const say = function (x: string): void { if (bad.length < 6) bad.push(x); };
  let pos = 3.3, clock = 0, origin = 0, last = NaN, lastV = NaN, lastPass = 99, back = NaN, returned = 0, lastCh: Chapter | null = null;
  phases.forEach(function (p) {
    if (p.stall) pos += p.stall * BPM / 60 - step;   // one long frame (the clock keeps real time)
    if (p.jump) pos += p.jump;                       // the clock steps (a hidden page, a re-lock)
    if (p.ch === 'drop') origin = pos;               // a drop starts a new phrase where it lands
    const onClock = p.ch !== 'intro' && p.ch !== 'breakdown';
    const start = pos;
    if (onClock && !(back >= 0)) back = pos;
    if (!onClock) back = NaN;
    let first = true;
    while (pos < start + p.beats - 1e-9) {
      const rel = pos - origin;
      const dt = first && p.stall ? p.stall : DT;
      const quiet = p.ch === 'breakdown' || p.ch === 'build';
      clock += dt;   // the page's own time: no jump of the music moves it
      s.update(Object.assign({ audio: audio(rel, quiet ? 0.18 : 1, { breakdown: quiet, onDrop: p.ch === 'drop' && first, dt, time: clock }), t: clock, beats: pos, travel: pos,
        dt, colors: colors(), variant: 0, story: told(p.ch, pos - start, p.beats, p.drops || 0) }, AT_REST));
      const I = inner(s), snap = p.ch === 'drop' && first && lastCh !== 'drop';
      const tag = p.ch + ' at phrase beat ' + rel.toFixed(3);
      if (I.dist < last - 1e-9) say(tag + ': the travel went back');
      if (I.lastVis < lastV - 1e-9) say(tag + ': what is drawn went back');
      if (I.dist > last + 1e-9 && !(I.lastVis > lastV + 1e-12)) say(tag + ': still while the travel moves');
      if (!snap && last === last && (I.dist - last) / (dt * BPM / 60 + (first && p.jump ? 1e9 : 0)) > GLIDE_MAX + 1e-6) say(tag + ': moved ' + ((I.dist - last) / step).toFixed(2) + ' gates a beat');
      if (I.passBeats < lastPass && Math.min(gmod(rel, 1), 1 - gmod(rel, 1)) > dt * BPM / 60 + 1e-9) say(tag + ': a logo passed off the beat');
      const grid = p.ch === 'outro' ? Math.min(gmod(2 * I.dist - rel + 1e-6, 1), 1) < 3e-6 : Math.abs(gmod(rel - I.dist + 4, 8) - 4) < 1e-6;
      if (onClock && back >= 0 && I.mode === 'locked' && grid) { returned = Math.max(returned, pos - back); back = Infinity; }
      if (back === Infinity && onClock && I.mode === 'locked' && !grid && !(lastCh !== p.ch)) say(tag + ': off the clock again');
      last = I.dist; lastV = I.lastVis; lastPass = I.passBeats;
      lastCh = p.ch;
      pos += step;
      first = false;
    }
    if (onClock && back !== Infinity && p.beats >= REJOIN_BEATS) say(p.ch + ': not back on the clock');
    if (onClock) back = NaN;
  });
  if (returned > REJOIN_BEATS) say('on the clock only after ' + returned.toFixed(1) + ' beats');
  return bad;
}

for (const part of ['short', 'long']) test('Flythrough: every way the travel leaves the music\'s clock comes back with a bounded speed, no logo off the beat, never backwards (' + part + ' chapters)', function () {
  const rows: Array<[string, Phase[]]> = [];
  for (const L of part === 'short' ? [1, 4, 16, 33] : [64, 128]) {
    rows.push(['a breakdown of ' + L + ' then the groove', [{ ch: 'groove', beats: 16 }, { ch: 'breakdown', beats: L }, { ch: 'groove', beats: 48 }]]);
    rows.push(['a breakdown of ' + L + ' then the drop', [{ ch: 'groove', beats: 16.4 }, { ch: 'breakdown', beats: L }, { ch: 'drop', beats: 16, drops: 1 }, { ch: 'peak', beats: 48, drops: 1 }]]);
    rows.push(['a breakdown of ' + L + ', a build, the drop', [{ ch: 'groove', beats: 16 }, { ch: 'breakdown', beats: L }, { ch: 'build', beats: 32 }, { ch: 'drop', beats: 16, drops: 1 }, { ch: 'peak', beats: 40, drops: 1 }]]);
    rows.push(['an intro of ' + L, [{ ch: 'intro', beats: L }, { ch: 'groove', beats: 48 }]]);
    rows.push(['an outro of ' + L + ' called back', [{ ch: 'peak', beats: 16.7, drops: 1 }, { ch: 'outro', beats: L, drops: 1 }, { ch: 'groove', beats: 48 }]]);
  }
  if (part === 'short') for (const f of [0.7, 3, 7.6]) rows.push(['a second breakdown ' + f + ' beats into the way back', [{ ch: 'groove', beats: 16 }, { ch: 'breakdown', beats: 21 }, { ch: 'groove', beats: f }, { ch: 'breakdown', beats: 4 }, { ch: 'groove', beats: 48 }]]);
  for (const j of [0.37, 3.9, 13.3, 64.6]) rows.push(['the clock steps ' + j + ' beats forward', [{ ch: 'groove', beats: 16 }, { ch: 'groove', beats: 40, jump: j }]]);
  for (const g of [16.12, 16.3, 16.55, 16.8]) rows.push(['a sudden breakdown ' + (g - 16 + 0.3).toFixed(2) + ' into a beat', [{ ch: 'groove', beats: g }, { ch: 'breakdown', beats: 12 }, { ch: 'groove', beats: 48 }]]);
  for (const st of [0.3, 0.4, 0.5]) rows.push(['a ' + st + ' s frame (a stall)', [{ ch: 'groove', beats: 16 }, { ch: 'groove', beats: 40, stall: st }]]);
  const bad: string[] = [];
  for (const [name, phases] of rows) for (const b of play(phases)) bad.push(name + ': ' + b);
  assert.ok(rows.length >= 21, rows.length + ' rows');
  assert.deepEqual(bad.slice(0, 12), []);
});

test('Flythrough: a long frame (0.3 to 0.5 s, which the page passes on whole) is not taken for a clock step: the groove stays locked', function () {
  const bad: string[] = [];
  for (const st of [0.3, 0.4, 0.5]) {
    const s = new Flythrough();
    s.enter();
    visit(s, 16.0, 24.3, 1, 0);
    const pos = 24.3 + st * BPM / 60;
    s.update(Object.assign({ audio: audio(pos, 1, { dt: st }), t: 9, beats: pos, travel: pos, dt: st, colors: colors(), variant: 0, story: told('groove', pos - 16, 0) }, AT_REST));
    if (inner(s).mode !== 'locked') bad.push(st + ' s: mode ' + inner(s).mode);
    const lag = Math.abs(gmod(pos - inner(s).dist + 4, 8) - 4);
    if (lag > 1e-6) bad.push(st + ' s: ' + lag.toFixed(3) + ' beat off the clock');
  }
  assert.deepEqual(bad, []);
});

test('Flythrough: a glide that starts just short of a logo lands it on the next beat, not two beats on for a downbeat', function () {
  const s = new Flythrough();
  const seg = (s as unknown as { segment(d: number, l: number, speed: number, downbeat: boolean): void });
  const rows: string[] = [];
  for (const short of [0.02, 0.05, 0.1, 0.2]) {
    for (const l of [5.5, 5.9, 6.0, 6.2]) {   // beat 8 (a downbeat) is two beats on from beat 6
      seg.segment.call(s, 16 - short, l, 1, true);
      const L = inner(s).seg.L;
      if (L !== Math.floor(l) + 1) rows.push(short + ' short at beat ' + l + ': lands on beat ' + L + ' at ' + inner(s).seg.v.toFixed(3) + ' gates a beat');
    }
  }
  assert.deepEqual(rows, []);
});

// ---- 3c. What the far plane would cut, and whether the sparks reach the screen -------------
test('Flythrough: the far plane lies beyond everything each stream draws, to the end of its rise and fade (nothing is cut by it)', function () {
  const s = new Flythrough();
  s.enter();
  s.resize(1920, 1080);
  // The towers: from the shipped GLSL (their span and where they start) and the scene's own instances
  const span = Number(glsl(TOWER_VS, /float span = ([0-9.]+);/, 'the towers\' span'));
  const z0 = Number(glsl(TOWER_VS, /float z = ([0-9.]+) - mod\(/, 'where the towers start'));
  let geo: THREE.BufferGeometry | null = null;
  s.scene.traverse(function (o) { const g = (o as THREE.Mesh).geometry; if (g && g.getAttribute('aT') && !geo) geo = g; });
  const aT = geo!.getAttribute('aT'), aU = geo!.getAttribute('aU');
  let xMax = 0, hMax = 0, dMax = 0;
  for (let i = 0; i < aT.count; i++) { xMax = Math.max(xMax, Math.abs(aT.getX(i)) + aT.getZ(i) / 2); hMax = Math.max(hMax, aU.getX(i) + aU.getW(i)); dMax = Math.max(dMax, aT.getW(i)); }
  const rows: Record<string, number> = {};
  const far = function (name: string, pts: THREE.Vector3[]): void {
    for (const p of pts) rows[name] = Math.max(rows[name] || 0, -p.clone().applyMatrix4(s.camera.matrixWorldInverse).z);
  };
  visit(s, 16.0, 60.0, 1, 0, function (pos) {
    if (Math.round(pos * 60) % 7) return;
    const tw: THREE.Vector3[] = [];
    for (const x of [-xMax, xMax]) for (const y of [-hMax, 0, hMax]) tw.push(new THREE.Vector3(x, y, z0 - span - dMax / 2));
    far('towers (and their mirror images)', tw);
    const ro = inner(s).rOff.array as Float32Array, gb: THREE.Vector3[] = [];
    for (let i = 0; i < ro.length; i += 3) for (const x of [-24, 24]) gb.push(new THREE.Vector3(ro[i] + x, ro[i + 1] + 17, ro[i + 2]));
    far('gates of light', gb);
    const lb: THREE.Vector3[] = [];
    inner(s).gates.forEach(function (g, j) { if (g.visible) lb.push(inner(s).gateU[j >> 1].uOff.value.clone()); });
    far('logos', lb);
  });
  const bad = Object.keys(rows).filter(function (k) { return !(rows[k] < s.camera.far); }).map(function (k) { return k + ' reaches ' + rows[k].toFixed(0) + ', the far plane is at ' + s.camera.far; });
  assert.deepEqual(bad, []);
});

/** Where spark i is t seconds after a strike: the same sums as SPARK_VS (checked against its lines below). */
function sparkAt(a: number[], t: number, at: THREE.Vector3, foot: number, v: number): THREE.Vector3 {
  const ang = a[0] * 6.2831853;
  const dir = [Math.cos(ang) * 1.8, Math.abs(Math.sin(ang))];
  const k = 1.6 + a[3] * 1.4;
  const e = (1 - Math.exp(-k * t)) / k;
  const ahead = v * (0.8 + a[2] * 0.9) * (1 - Math.exp(-(3 + a[3] * 1.6) * t));
  const side = 0.8 + a[1] * 2.5 + (8 + a[1] * 26) * e;
  const p = new THREE.Vector3(at.x + dir[0] * side, at.y + dir[1] * side - 14 * t * t, at.z - ahead);
  p.y = Math.max(p.y, foot + 0.15);
  return p;
}
test('Flythrough: the sparks of a landing reach the screen at 126 to 150 BPM, ahead of the camera, and the camera flies through them', function () {
  for (const line of ['float e = (1.0 - exp(-k * t)) / k;', 'float ahead = uSparkV * (0.8 + aS.z * 0.9) * (1.0 - exp(-(3.0 + aS.w * 1.6) * t));',
    'vec3 p = uBurstPos + vec3(dir * (0.8 + aS.y * 2.5 + (8.0 + aS.y * 26.0) * e), -ahead);', 'p.y -= 14.0 * t * t;']) {
    assert.ok(SPARK_VS.indexOf(line) >= 0, 'SPARK_VS changed (' + line + '): update sparkAt() with it');
  }
  const rows: string[] = [];
  for (const bpm of [126, 150]) {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    const aS = inner(s).sparks.geometry.getAttribute('aS');
    const seen = new Set<number>(), through = new Set<number>();
    const step = DT * bpm / 60;
    for (let pos = 9.3; pos < 15.9; pos += step) {
      s.update(Object.assign({ audio: audio(pos, 1, { bpm, time: pos * 60 / bpm }), t: pos * 60 / bpm, beats: pos, travel: pos, dt: DT, colors: colors(), variant: 0,
        story: told('peak', 40 + pos, 128, 1) }, AT_REST));
      const I = inner(s), T = I.sparkU.uBurstT.value;
      if (T >= 1.7) continue;
      s.camera.updateMatrixWorld();
      for (let i = 0; i < aS.count; i += 3) {
        const p = sparkAt([aS.getX(i), aS.getY(i), aS.getZ(i), aS.getW(i)], T, I.sparkU.uBurstPos.value, I.sparkU.uSparkY.value, I.sparkU.uSparkV.value);
        const v = p.clone().applyMatrix4(s.camera.matrixWorldInverse), c = p.clone().project(s.camera);
        if (v.z < -s.camera.near && Math.abs(c.x) <= 1 && Math.abs(c.y) <= 1) seen.add(i);
        else if (seen.has(i) && v.z > 0) through.add(i);
      }
    }
    const all = Math.ceil(aS.count / 3);
    if (seen.size < all * 0.5) rows.push(bpm + ' BPM: only ' + seen.size + ' of ' + all + ' sparks on screen');
    if (through.size < all * 0.2) rows.push(bpm + ' BPM: the camera flies through only ' + through.size + ' of ' + all);
  }
  assert.deepEqual(rows, []);
});

// ---- 3d. The story ----------------------------------------------------------------------------
/** Plays chapters one after another at `bpm`; `each` sees every frame, the first at the music's beat `begin`. The kick's frame lands anywhere in the beat. */
function tell(s: Flythrough, bpm: number, rows: Array<{ ch: Chapter; beats: number; drops?: number; from?: number; mic?: boolean; len?: number }>,
  each: (x: { pos: number; ch: Chapter; inside: number; row: number; first: boolean }) => void, sound: (ch: Chapter, p: number) => number = level, begin = 0): void {
  const step = bpm * DT / 60;
  let pos = begin, prev: Chapter | null = null;
  rows.forEach(function (r, row) {
    const at = r.from || 0, start = pos;
    for (let i = 0; pos < start + r.beats - 1e-9; i++, pos += step) {
      const inside = at + pos - start, len = r.mic ? 0 : r.len || at + r.beats;
      const st = told(r.ch, inside, len, r.drops || 0, { entered: i === 0, from: prev });
      s.update(Object.assign({ audio: audio(pos, sound(r.ch, st.p), { bpm, time: pos * 60 / bpm, breakdown: r.ch === 'breakdown' || r.ch === 'build' }),
        t: pos * 60 / bpm, beats: pos, travel: pos, dt: DT, colors: colors(), variant: Math.floor(pos / 16), story: st }, AT_REST));
      each({ pos, ch: r.ch, inside, row, first: i === 0 });
    }
    prev = r.ch;
  });
}
function level(ch: Chapter, p: number): number { return ch === 'breakdown' ? 0.12 : ch === 'build' ? 0.2 + 0.6 * p : 1; }
const DROPS: Record<Chapter, number> = { intro: 0, groove: 0, breakdown: 0, build: 0, drop: 1, peak: 1, outro: 1 };

for (const from of CHAPTERS) {
  test('Flythrough: any chapter can follow ' + from + ' at any moment: nothing jumps but the drop, and the camera stays over the road and upright', function () {
    const bad: string[] = [];
    const step = 145 * DT / 60;
    for (const to of CHAPTERS) for (const again of [0, 1]) for (const into of [0, 23.4]) {
      if (from === to) continue;
      const s = new Flythrough();
      s.enter();
      s.resize(1920, 1080);
      const tag = from + ' to ' + to + (into ? ' (cued ' + into + ' beats in)' : '') + (again ? ' the second time' : '');
      let y = NaN, fov = NaN, roll = 0, lastUp = 1;
      const q = new THREE.Vector3();
      tell(s, 145, [{ ch: from, beats: 13.3, from: 5, len: 32, drops: DROPS[from] + again }, { ch: to, beats: 44, from: into, len: 64, drops: DROPS[to] + again }], function (x) {
        const c = s.camera, I = inner(s);
        if (![c.position.x, c.position.y, c.fov, c.quaternion.x, c.quaternion.w].every(Number.isFinite)) { bad.push(tag + ': not finite'); return; }
        const free = x.ch === 'drop' && x.inside - into < 1.2;                  // the drop is there at once, under its flash
        if (!free && !x.first && Math.abs(c.position.y - y) > 9) bad.push(tag + ': the camera jumps ' + (c.position.y - y).toFixed(1) + ' at ' + x.pos.toFixed(2));
        if (!free && x.first && x.row === 1 && Math.abs(c.position.y - y) > 9) bad.push(tag + ': the camera jumps ' + (c.position.y - y).toFixed(1) + ' as the chapter changes');
        if (!free && Math.abs(c.fov - fov) > 9) bad.push(tag + ': the view jumps ' + (c.fov - fov).toFixed(1) + ' at ' + x.pos.toFixed(2));
        // the road under it: never through it
        const k = 10, under = I.path[k * 4 + 1];
        if (I.mode !== 'free' && c.position.y < under + 0.5) bad.push(tag + ': under the road by ' + (under - c.position.y).toFixed(1) + ' at ' + x.pos.toFixed(2));
        y = c.position.y; fov = c.fov;
        q.set(0, 1, 0).applyQuaternion(c.quaternion);
        lastUp = q.y; roll = I.barrel;
      });
      if (roll !== 0 && to !== 'peak') bad.push(tag + ': left in a roll');
      if (to !== 'peak' && lastUp < 0.8) bad.push(tag + ': ends tilted, up is ' + lastUp.toFixed(2));
    }
    assert.ok(step > 0);
    assert.deepEqual(Array.from(new Set(bad)).slice(0, 10), []);
  });
}

test('Flythrough: a short breakdown (the decks know its length) is over the clouds by its middle, a long one as before', function () {
  const at: Array<[number, number]> = [];
  for (const len of [8, 16, 64]) {
    const s = new Flythrough();
    s.enter();
    let over = NaN;
    tell(s, 145, [{ ch: 'groove', beats: 16, len: 16 }, { ch: 'breakdown', beats: len }], function (x) {
      if (x.ch === 'breakdown' && over !== over && s.camera.position.y > CLOUD_HI) over = x.inside;
    });
    at.push([len, over]);
  }
  assert.ok(at[0][1] < 4 && at[1][1] < 8, 'over the clouds after: ' + JSON.stringify(at));
  assert.ok(at[2][1] > 7 && at[2][1] < 14, 'a long one takes its time: ' + JSON.stringify(at));
});

test('Flythrough: the cars stand on the road with their noses the way they go, in every chapter and over every change', function () {
  const bad: string[] = [];
  const s = new Flythrough();
  s.enter();
  const was: number[][] = [];
  const chapters: Chapter[] = ['intro', 'groove', 'breakdown', 'build', 'drop', 'peak', 'outro'];
  tell(s, 145, chapters.map(function (ch) { return { ch, beats: 32, drops: DROPS[ch] }; }), function (x) {
    const I = inner(s), tag = x.ch + ' ' + x.inside.toFixed(2);
    for (let i = 0; i < I.carAt.count; i++) {
      const p = [I.carAt.getX(i), I.carAt.getY(i), I.carAt.getZ(i)], t = [I.carTurn.getX(i), I.carTurn.getY(i), I.carTurn.getZ(i), I.carTurn.getW(i)];
      if (!p.concat(t).every(Number.isFinite)) { bad.push(tag + ': car ' + i + ' not finite'); continue; }
      if (s.look.fly === 0) {
        const f = (40 - p[2]) / 4, k = Math.floor(f), m = function (o: number): number { return I.path[k * 4 + o] + (I.path[k * 4 + 4 + o] - I.path[k * 4 + o]) * (f - k); };
        const road = m(1) + (p[0] - m(0)) * m(3);
        if (p[1] < road - 0.12 || p[1] > road + (s.look.leap > 0 ? 6 : 0.12)) bad.push(tag + ': car ' + i + ' ' + (p[1] - road).toFixed(2) + ' over the road');
        if (Math.abs(p[0] - m(0)) > CAR_LANE + 0.01) bad.push(tag + ': car ' + i + ' is off the road');
        if (Math.abs(t[0]) > 1.2) bad.push(tag + ': car ' + i + ' stands across the road, ' + t[0].toFixed(2));
        // its nose, 9.6 units on (yaw and pitch as the shader turns it): in the same lane of the same road, at its height
        const nz = p[2] - 9.6 * Math.cos(t[0]) * Math.cos(t[1]), nx = p[0] - 9.6 * Math.sin(t[0]) * Math.cos(t[1]), ny = p[1] + 9.6 * Math.sin(t[1]);
        const g = (40 - nz) / 4, j = Math.floor(g), n = function (o: number): number { return I.path[j * 4 + o] + (I.path[j * 4 + 4 + o] - I.path[j * 4 + o]) * (g - j); };
        const strays = nx - n(0) - (p[0] - m(0)), over = ny - n(1) - (nx - n(0)) * n(3);
        if (Math.abs(strays) > 2.2) bad.push(tag + ': the nose of car ' + i + ' leaves its lane by ' + strays.toFixed(1));
        if (Math.abs(over) > (s.look.leap > 0 ? 9 : 0.4)) bad.push(tag + ': the nose of car ' + i + ' is ' + over.toFixed(1) + ' over the road');
      }
      const w = was[i];
      if (w && !(x.ch === 'drop' && x.inside < 0.1)) {
        const turn = Math.abs(Math.atan2(Math.sin(t[0] - w[0]), Math.cos(t[0] - w[0])));
        if (turn > 0.2 || Math.abs(t[1] - w[1]) > 0.2) bad.push(tag + ': car ' + i + ' snaps round by ' + turn.toFixed(2) + ', ' + (t[1] - w[1]).toFixed(2));
      }
      was[i] = t;
    }
  });
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 12), []);
});

test('Flythrough: no car hides the far logo: where one stands before its letters it is seen through', function () {
  const bad: string[] = [];
  let before = 0;
  const s = new Flythrough();
  s.enter();
  s.resize(1920, 1080);
  const v = new THREE.Vector3();
  const chapters: Chapter[] = ['groove', 'peak', 'outro'];
  tell(s, 145, chapters.map(function (ch) { return { ch, beats: 96, drops: DROPS[ch] }; }), function (x) {
    const I = inner(s), D = I.bgU.uDest.value, L = (s as unknown as { u: { uLight: { value: THREE.Vector3 } } }).u.uLight.value, eye = s.camera.position;
    if (D.y < 0.9 || I.barrel > 0) return;
    // the logo on the screen at the road's end: its foot's middle, and its own two axes (the camera rolls)
    const at = function (side: number, up: number): THREE.Vector3 { return new THREE.Vector3(L.x + side * D.x * 900, eye.y + up * 0.43 * D.x * 900, -900).project(s.camera); };
    const o = at(0, 0), ax = at(1, 0).sub(o), ay = at(0, 1).sub(o), det = ax.x * ay.y - ax.y * ay.x;
    for (let i = 0; i < I.carAt.count; i++) {
      if (I.carTurn.getW(i) < 0.5) continue;
      v.set(I.carAt.getX(i), I.carAt.getY(i) + 2.4, I.carAt.getZ(i)).project(s.camera);      // the car's roof
      v.sub(o);
      const across = (v.x * ay.y - v.y * ay.x) / det, up = (ax.x * v.y - ax.y * v.x) / det;      // -1 to 1 over the word, 0 to 1 up it
      if (Math.abs(across) > 1 || up < 0.2 || up > 0.95) continue;
      before++;
      if (I.carSolid.getX(i) > 0.35) bad.push(x.ch + ' ' + x.inside.toFixed(2) + ': car ' + i + ' stands before the logo, ' + I.carSolid.getX(i).toFixed(2) + ' solid');
    }
  });
  assert.ok(before > 50, 'cars do come before the logo in these chapters: ' + before);
  const g = new Flythrough();
  g.enter();
  tell(g, 145, [{ ch: 'intro', beats: 32 }], function (x) {
    for (let i = 0; i < inner(g).carSolid.count; i++) if (inner(g).carSolid.getX(i) !== 1) bad.push('intro ' + x.inside.toFixed(2) + ': car ' + i + ' on the grid is only ' + inner(g).carSolid.getX(i).toFixed(2) + ' solid');
  });
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 10), []);
});

test('Flythrough: the car in its file stands on its wheels, its rear at 0 and its nose ahead, and its wheels turn about their own hubs', function () {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'live', 'flythrough', 'car.bin.gz')));
  const file = new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const p = file.places('car.p'), k = file.numbers('car.m');
  const lo = HUBS.map(function () { return [Infinity, Infinity, Infinity]; }), hi = HUBS.map(function () { return [-Infinity, -Infinity, -Infinity]; });
  for (let i = 0; i * 3 < p.length; i++) for (let q = 0; q < 3; q++) {
    const w = k[i * 4 + 1];
    lo[w][q] = Math.min(lo[w][q], p[i * 3 + q]); hi[w][q] = Math.max(hi[w][q], p[i * 3 + q]);
  }
  HUBS.slice(1).forEach(function (h, i) {
    for (const q of [1, 2]) assert.ok(Math.abs((lo[i + 1][q] + hi[i + 1][q]) / 2 - h[q]) < 0.02, 'wheel ' + (i + 1) + ' turns about ' + h + ', its middle is ' + (lo[i + 1][q] + hi[i + 1][q]) / 2);
    assert.ok(Math.sign(h[0]) === Math.sign(lo[i + 1][0] + hi[i + 1][0]), 'wheel ' + (i + 1) + ' is on its own side');
    assert.ok(Math.abs(lo[i + 1][1]) < 0.02, 'and stands on the road: ' + lo[i + 1][1]);
  });
  assert.ok(Math.abs(hi[0][2]) < 0.05 && lo[0][2] < -9, 'its rear end is at 0, its nose ahead: ' + lo[0][2] + ' to ' + hi[0][2]);
});

/** Half the width of a logo `half` units to a side at the camera's distance `z`, as a share of the picture's half width. */
function share(s: Flythrough, half: number, z: number): number {
  return half / (z * Math.tan(s.camera.fov * Math.PI / 360) * s.camera.aspect);
}
test('Flythrough: the logo is small through the story and as wide as the screen at the drop, with nothing standing before it', function () {
  const s = new Flythrough();
  s.enter();
  s.resize(1920, 1080);
  const widest: Record<string, number> = {}, bad: string[] = [];
  let hold = Infinity, most = 0;
  tell(s, 145, [{ ch: 'intro', beats: 32 }, { ch: 'groove', beats: 32 }, { ch: 'breakdown', beats: 32 }, { ch: 'build', beats: 32 }, { ch: 'drop', beats: 16, drops: 1 },
    { ch: 'peak', beats: 64, drops: 1 }, { ch: 'outro', beats: 64, drops: 1 }], function (x) {
    const I = inner(s);
    let w = 0;
    if (I.bgU.uDest.value.y > 0.05) w = share(s, I.bgU.uDest.value.x, 1);
    I.gates.forEach(function (g, j) {
      const u = I.gateU[j >> 1], o = u.uOff.value;
      if (j % 2 === 0 && g.visible && u.uOn.value > 0.05 && -o.z > 12) {
        const c = o.clone().project(s.camera);
        if (Math.abs(c.x) < 1.2 && Math.abs(c.y) < 1) w = Math.max(w, share(s, 5 * u.uSizeG.value.x, -o.z));
      }
    });
    if (x.ch !== 'drop') { widest[x.ch] = Math.max(widest[x.ch] || 0, w); return; }
    if (x.inside > 0.6 && x.inside < 12.5) {
      const t = share(s, 5 * I.titanU.uSizeG.value.x, I.titanAt.z);
      hold = Math.min(hold, t); most = Math.max(most, t);
      if (!I.titan[0].visible) bad.push('the great gate is not there at ' + x.inside.toFixed(1));
      if (!(I.u.uOpen.value > 0.97)) bad.push('the city stands before it at ' + x.inside.toFixed(1));
    }
  });
  for (const ch of Object.keys(widest)) if (widest[ch] > 0.5) bad.push('in the ' + ch + ' a logo is ' + (100 * widest[ch]).toFixed(0) + '% of the screen');
  if (hold < 0.8 || most > 1.06) bad.push('at the drop it is ' + (100 * hold).toFixed(0) + ' to ' + (100 * most).toFixed(0) + '% of the screen');
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 8), [], JSON.stringify(widest));
});

test('Flythrough: at the peak the road lands on a roof on every downbeat, and flies between', function () {
  for (const wild of [0, 1]) for (let n = -3; n < 40; n++) {
    assert.ok(Math.abs(leapY(4 * n, wild) - leapY(4 * n + 0.8, wild)) < 1e-9, 'flat on roof ' + n);
    const top = Math.max(leapY(4 * n, wild), leapY(4 * n + 4, wild));
    assert.ok(leapY(4 * n + 2.3, wild) > Math.min(top, (leapY(4 * n, wild) + leapY(4 * n + 4, wild)) / 2) + 10, 'in the air after roof ' + n);
  }
  const s = new Flythrough();
  s.enter();
  const at: number[] = [];
  let last = 99;
  tell(s, 145, [{ ch: 'peak', beats: 40, from: 16, len: 128, drops: 1 }], function (x) {
    const b = inner(s).landBeats;
    if (b < last) at.push(x.pos);
    last = b;
  });
  const step = 145 * DT / 60;
  assert.ok(at.length >= 9, at.length + ' landings');
  assert.deepEqual(at.filter(function (p) { return gmod(p + 1e-9, 4) > step + 1e-6; }), [], 'landings off the downbeat');
});

for (const ch of CHAPTERS) {
  test('Flythrough: the ' + ch + ' holds for four minutes: finite, over the road, and it moves with every kick', function () {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    const bad: string[] = [];
    let beat = -1, moved = 0, prev = '', still = 0;
    tell(s, 145, [{ ch, beats: 580, drops: DROPS[ch], mic: ch !== 'build' }], function (x) {
      const c = s.camera, I = inner(s);
      if (![c.position.x, c.position.y, c.fov].every(Number.isFinite)) bad.push('not finite at ' + x.pos.toFixed(1));
      if (I.mode !== 'free' && c.position.y < I.path[41]) bad.push('under the road at ' + x.pos.toFixed(1));
      if (Math.floor(x.pos) !== beat) {
        beat = Math.floor(x.pos);
        const now = c.position.toArray().concat(c.quaternion.toArray(), Array.from(I.rOff.array as Float32Array).slice(0, 30), [I.u.uRun.value]).map(function (n) { return n.toFixed(3); }).join();
        if (now === prev) still++; else moved++;
        prev = now;
      }
    });
    if (still > 2) bad.push(still + ' beats with nothing moving');
    assert.ok(moved > 500);
    assert.deepEqual(bad.slice(0, 5), []);
  });
}

test('Flythrough: a flash is a single hit: one on the drop, a smaller one through the gate, and none anywhere else', function () {
  const s = new Flythrough();
  s.enter();
  const hits: string[] = [];
  let last = 0, rising = false;
  tell(s, 145, [{ ch: 'intro', beats: 16 }, { ch: 'groove', beats: 32 }, { ch: 'breakdown', beats: 32 }, { ch: 'build', beats: 32 }, { ch: 'drop', beats: 16, drops: 1 },
    { ch: 'peak', beats: 64, drops: 1 }, { ch: 'outro', beats: 32, drops: 1 }], function (x) {
    const f = inner(s).flash.visible ? inner(s).flashU.uFlashK.value : 0;
    if (f > last + 1e-6) { if (!rising) hits.push(x.ch + ' ' + x.inside.toFixed(1)); rising = true; } else rising = false;
    if (x.ch === 'drop' && x.inside > 0.75 && f > 0.02) hits.push('still bright ' + x.inside.toFixed(2));
    last = f;
  });
  assert.deepEqual(hits, ['drop 0.0', 'peak 0.0']);
});

test('Flythrough: nothing that shows switches in one frame, at any change of chapter or at either end of its own moves (a drop may)', function () {
  // every number that decides how light or how large something is, with how much of its range one frame may move it
  const read = function (s: Flythrough): Record<string, number> {
    const x = s as unknown as Record<string, Record<string, U1<number>>> & { look: Record<string, number>; ramp: { k: number; end: number }; clouds: THREE.Mesh };
    const I = inner(s), o: Record<string, number> = {};
    for (const k of ['city', 'road', 'gates', 'signs', 'dest', 'destOn', 'destFire', 'core', 'cloud', 'dawn', 'streak', 'rivals', 'beams', 'works', 'motes', 'aurora', 'open', 'gap', 'burn', 'lift', 'line']) o[k] = x.look[k];
    o.fov = s.camera.fov / 60;
    o.high = s.camera.position.y / 400;
    o.road2 = x.roadU.uRoad.value; o.under = x.floorU.uRoadLow.value; o.lamps = x.lineU.uLamps.value / 5; o.tunnel = x.shellU.uTunnel.value; o.shreds = x.shredU.uShred.value;
    o.roadEnd = 60 / (60 + Math.max(-x.roadU.uRoadEnd.value, 0));   // as the eye sees it: near the horizon a long way is a few pixels
    o.gate = I.titan[0].visible ? I.titanU.uOn.value : 0; o.gateLight = I.u.uTitan.value.w / 2;
    o.flash = I.flash.visible ? I.flashU.uFlashK.value : 0;
    const tops = Array.from(I.roofU.array as Float32Array).filter(function (_n, i) { return i % 4 === 0; });
    o.roof = Math.max(...tops) / 200 * ((x as unknown as { roofs: THREE.Mesh }).roofs.visible ? 1 : 0);
    return o;
  };
  const bad: string[] = [];
  const step = 145 * DT / 60;
  const look = function (tag: string, s: Flythrough, last: Record<string, number> | null, except: string[] = []): Record<string, number> {
    const now = read(s);
    if (last) for (const k of Object.keys(now)) if (except.indexOf(k) < 0 && Math.abs(now[k] - last[k]) > 0.13) bad.push(tag + ': ' + k + ' ' + last[k].toFixed(2) + ' to ' + now[k].toFixed(2));
    return now;
  };
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (const at of [0.7, 9.4, 15.2]) {
    if (from === to || to === 'drop') continue;
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    let last: Record<string, number> | null = null;
    tell(s, 145, [{ ch: from, beats: at + 0.4, len: 16, drops: DROPS[from] }, { ch: to, beats: 7, len: 64, drops: DROPS[to] }], function (x) {
      // (the drop itself hits at once, and so does the way through its gate)
      // (and on a build's last beat its lights fail: in seven frames, on purpose)
      const hit = (x.ch === 'drop' && x.inside < 1) || (from === 'drop' && at > 14 && x.pos < at + 2.4) || (x.ch === 'build' && x.row === 0 && x.inside > 14.9);
      // (the great gate's light beats with the kick)
      last = look(from + ' to ' + to + ' at ' + x.pos.toFixed(2), s, hit ? null : last, gmod(x.pos, 1) < step ? ['gateLight'] : []);
    });
  }
  // its own moves, from the middle of every chapter: the first frame and the last, and all between
  for (const ch of CHAPTERS) for (const side of ['exit', 'arrive'] as const) {
    if (ch === 'drop' && side === 'arrive') continue;
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    let last: Record<string, number> | null = null;
    const B = side === 'exit' ? 8 : 6;
    for (let i = 0; i < Math.round(24 / step); i++) {
      const pos = i * step, x = (pos - 8) / B;
      const own = side === 'exit' ? x > 0 : x < 1, v = Math.max(0, Math.min(1, x));
      s.update(Object.assign({ audio: audio(pos, level(ch, 0.5), { bpm: 145, time: pos * 60 / 145 }), t: i * DT, beats: pos, travel: pos, dt: DT, colors: colors(), variant: 0,
        story: told(ch, 2 + pos * 0.5, 0, DROPS[ch], { p: Math.min(1, 0.2 + pos * 0.01) }) }, AT_REST,
        own ? { own: true, moment: 'break' as Moment, moveBeats: B, exit: side === 'exit' ? v : 0, arrive: side === 'arrive' ? v : 1 } : {}));
      last = look(ch + ', its own ' + side + ' at ' + x.toFixed(2), s, pos < 3 ? null : last, gmod(pos, 1) < step ? ['gateLight'] : []);
    }
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 14), [], bad.length + ' in all');
});

/** The beats of the music on which more lamps are told to light. */
function lampsLit(begin: number, rows: Parameters<typeof tell>[2]): Array<{ pos: number; row: number; from: number; to: number }> {
  const s = new Flythrough();
  s.enter();
  const at: Array<{ pos: number; row: number; from: number; to: number }> = [];
  let last = 0;
  tell(s, 145, rows, function (x) {
    const n = (s as unknown as { lampsTo: number }).lampsTo;
    if (n > last) at.push({ pos: x.pos, row: x.row, from: last, to: n });
    last = n;
  }, level, begin);
  return at;
}
const offBeat = function (x: { pos: number }): boolean { return gmod(x.pos + 1e-9, 1) > 145 * DT / 60 + 1e-6; };
test('Flythrough: the lamps over the start line come on one by one, each on a beat of the music, whatever the intro\'s length and wherever between two beats it starts', function () {
  for (const len of [16, 32, 44, 61]) for (const begin of [0, 3.3, 7.62]) {
    const at = lampsLit(begin, [{ ch: 'intro', beats: len }]);
    const tag = 'an intro of ' + len + ' from beat ' + begin;
    assert.equal(at.length, 5, tag + ': ' + at.length + ' lamps');
    assert.deepEqual(at.filter(function (x) { return x.to !== x.from + 1; }), [], tag + ': one at a time');
    assert.deepEqual(at.filter(offBeat), [], tag + ': off the beat');
  }
});

test('Flythrough: a deck cued back into the intro while the start line still stands lights its lamps on a beat too', function () {
  for (const begin of [0, 0.41]) {
    const at = lampsLit(begin, [{ ch: 'intro', beats: 20, len: 32 }, { ch: 'groove', beats: 0.77 }, { ch: 'intro', beats: 10, from: 19.3, len: 32 }]);
    assert.ok(at.some(function (x) { return x.row === 2; }), 'they come on again');
    assert.deepEqual(at.filter(offBeat), [], 'off the beat');
  }
});

test('Flythrough: fireworks once in the air burn out, whatever the music does', function () {
  const s = new Flythrough();
  s.enter();
  const shells = (s as unknown as { worksU: { uShell: U1<THREE.Vector4[]> } }).worksU.uShell.value;
  let last = shells.map(function (x) { return x.w; }), up = 0;
  const cut: string[] = [];
  tell(s, 145, [{ ch: 'peak', beats: 17.3, from: 20, len: 128, drops: 2 }, { ch: 'breakdown', beats: 3, drops: 2 }, { ch: 'peak', beats: 2, from: 40, len: 128, drops: 2 }, { ch: 'outro', beats: 12, drops: 2 }], function (x) {
    const now = shells.map(function (q) { return q.w; });
    now.forEach(function (w, i) {
      if (last[i] < 0 && w >= 0) up++;
      if (last[i] >= 0 && last[i] < 2.7 && !(w > last[i])) cut.push('shell ' + i + ' at ' + x.pos.toFixed(2));
    });
    last = now;
  });
  assert.ok(up >= 8, up + ' went up');
  assert.deepEqual(cut, []);
});

test('Flythrough: a DJ loops: nothing piles up, no flash fires twice, the great gate never backs away, and the picture stays between its two ends', function () {
  const loop = function (ch: Chapter, len: number, at: number, beats: number, times: number, drops: number) {
    const r: Array<{ ch: Chapter; beats: number; from: number; len: number; drops: number }> = [];
    for (let i = 0; i < times; i++) r.push({ ch, beats, from: at, len, drops });
    return r;
  };
  const rows: Array<[string, Array<{ ch: Chapter; beats: number; from?: number; len?: number; drops?: number }>]> = [
    ['the last 2 beats of a build', [{ ch: 'breakdown', beats: 20 }, { ch: 'build', beats: 32 }, ...loop('build', 32, 30, 2, 8, 0), { ch: 'drop', beats: 16, drops: 1 }]],
    ['the last beat of a build', [{ ch: 'build', beats: 32 }, ...loop('build', 32, 31, 1, 12, 0), { ch: 'drop', beats: 16, drops: 1 }]],
    ['the drop\'s last 4 beats', [{ ch: 'drop', beats: 16, drops: 1 }, ...loop('drop', 16, 12, 4, 6, 1), { ch: 'peak', beats: 20, drops: 1 }]],
    ['the drop\'s first beat', [...loop('drop', 16, 0, 1, 8, 1), { ch: 'drop', beats: 15, from: 1, len: 16, drops: 1 }, { ch: 'peak', beats: 8, drops: 1 }]],
    ['the intro\'s last 4 beats', [{ ch: 'intro', beats: 32 }, ...loop('intro', 32, 28, 4, 8, 0), { ch: 'groove', beats: 16 }]],
    ['a 2-beat build after an outro', [{ ch: 'outro', beats: 30, drops: 1 }, { ch: 'build', beats: 2, drops: 1 }, { ch: 'drop', beats: 16, drops: 2 }]],
    ['breakdowns of 2 beats between grooves of 2', [0, 1, 2, 3, 4, 5].reduce(function (r, _i) { return r.concat([{ ch: 'groove', beats: 2 }, { ch: 'breakdown', beats: 2 }]); }, [] as Array<{ ch: Chapter; beats: number }>)],
  ];
  const bad: string[] = [];
  for (const [name, chapters] of rows) {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    let run = -1, gate = Infinity, flashes = 0, last = 0, y = NaN, drops = 0;
    tell(s, 145, chapters, function (x) {
      const I = inner(s), L = (s as unknown as { look: Record<string, number> }).look;
      for (const k of Object.keys(L)) if (!Number.isFinite(L[k]) || (k !== 'pitch' && k !== 'sunY' && L[k] < -1e-9)) bad.push(name + ': ' + k + ' is ' + L[k]);
      if (I.run < run - 1e-9) bad.push(name + ': the road runs back');
      if (x.first && x.ch === 'drop' && x.inside < 0.01 && drops === 0) { gate = Infinity; drops++; }
      if (x.ch === 'drop' && I.titanAt.z > gate + 1e-9) bad.push(name + ': the great gate backs away');
      if (x.ch === 'drop') gate = I.titanAt.z;
      const f = I.flash.visible ? I.flashU.uFlashK.value : 0;
      if (f > last + 0.05) flashes++;
      if (Math.abs(s.camera.position.y - y) > 9 && x.ch !== 'drop') bad.push(name + ': the camera jumps ' + (s.camera.position.y - y).toFixed(1));
      run = I.run; last = f; y = s.camera.position.y;
    });
    if (flashes > 2) bad.push(name + ': ' + flashes + ' flashes');
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 10), []);
});

test('Flythrough: shown again without enter() (the director took it back later), it is as a fresh one, frame for frame', function () {
  const bad: string[] = [];
  for (const left of ['peak', 'breakdown', 'build', 'drop'] as Chapter[]) for (const met of ['groove', 'drop', 'outro', 'intro'] as Chapter[]) {
    const old = new Flythrough(), fresh = new Flythrough();
    for (const s of [old, fresh]) { s.enter(); s.resize(1920, 1080); }
    tell(old, 145, [{ ch: 'groove', beats: 9 }, { ch: left, beats: 14.7, len: 32, drops: 1 }], function () { /* */ });
    const step = 145 * DT / 60;
    for (let i = 0; i < 90 && bad.length < 4; i++) {
      const pos = 400 + i * step;
      const f = Object.assign({ audio: audio(pos, 1, { bpm: 145, time: pos * 60 / 145 }), t: i * DT, beats: i * step, travel: i * step, dt: DT, colors: colors(), variant: 1,
        story: told(met, i * step, 32, 1) }, AT_REST);
      old.update(f); fresh.update(f);
      const d = firstDiff(snap(old), snap(fresh));
      if (d) bad.push('left in ' + left + ', met in ' + met + ', frame ' + i + ': ' + d);
    }
  }
  assert.deepEqual(bad, []);
});

test('Flythrough: the build brings the gates closer together all the way, and with the drop known its lights fail on the last beat', function () {
  let gap = Infinity;
  for (let p = 0.62; p <= 1; p += 0.02) {
    const L = stateOf(told('build', p * 32, 32, 0, { toDrop: null }));
    const now = L.stride / (1 + Math.min(L.dense, 1) + 2 * Math.max(L.dense - 1, 0));
    assert.ok(now < gap + 1e-9, 'the gates draw apart at ' + p.toFixed(2));
    gap = now;
  }
  assert.ok(gap < 6, 'at the end one every ' + gap.toFixed(1));
  assert.ok(stateOf(told('build', 31.6, 32)).gates < 0.1, 'the lights fail on the last beat');
  assert.equal(stateOf(told('build', 31.6, 32, 0, { toDrop: null })).gates, 1, 'they stay on when nobody knows the drop');
});

test('Flythrough: the second time round is bigger: higher over more lanterns, the great gate on fire, more fireworks', function () {
  const a = stateOf(told('breakdown', 20, 64, 0)), b = stateOf(told('breakdown', 20, 64, 1));
  assert.ok(b.floatY > a.floatY && b.motes > a.motes && b.aurora > a.aurora);
  assert.ok(stateOf(told('peak', 20, 128, 2)).works > stateOf(told('peak', 20, 128, 1)).works);
  for (const drops of [1, 2]) {
    const s = new Flythrough();
    s.enter();
    tell(s, 145, [{ ch: 'drop', beats: 4, drops }], function () { /* */ });
    const burn = (s as unknown as { fireU: { uBurnT: U1<number> } }).fireU.uBurnT.value;
    assert.equal(burn, drops - 1, 'drop ' + drops + ': the great gate burns ' + burn);
  }
});

test('Flythrough: a chapter that can last for minutes goes somewhere with the story: its end is not its beginning', function () {
  const far: Record<string, string[]> = {
    groove: ['dest', 'destFire', 'streak'], breakdown: ['holes', 'motes', 'dest', 'destOn', 'city'], peak: ['alt', 'works', 'dawn'], outro: ['sunY', 'dawn'],
  };
  for (const ch of Object.keys(far) as Chapter[]) {
    const at = function (p: number): Record<string, number> { return stateOf(told(ch, p * 160, 160, DROPS[ch])) as unknown as Record<string, number>; };
    const a = at(0.05), b = at(0.5), c = at(0.95);
    for (const k of far[ch]) {
      assert.ok(c[k] > a[k] + 0.04, ch + ': ' + k + ' goes from ' + a[k].toFixed(2) + ' to ' + c[k].toFixed(2));
      assert.ok(b[k] >= a[k] - 1e-9 && c[k] >= b[k] - 1e-9, ch + ': ' + k + ' turns back');
    }
  }
});

test('Flythrough: it says that it tells its own story and draws its own drop', function () {
  assert.deepEqual(new Flythrough().story, { drop: 'own' });
});

// ---- 4. Robust whatever the frame holds -------------------------------------------------------
const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio(20.3, 0, { bpm: 0, kick: 0, beat: 0 }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio(20.3, NAN, { beatPos: NAN, beatPhase: NAN, bpm: NAN, beatIndex: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['a breakdown', { audio: audio(20.3, 0.18, { breakdown: true }) }],
  ['a drop', { audio: audio(0, 1, { onDrop: true, dropFlash: 1, beatIndex: 0, beatPhase: 0 }) }],
  ['hours into a set', { t: 4e4, beats: 9e4, travel: 9e4, audio: audio(1e6 + 0.3, 0.9) }],
  ['no story at all', { story: undefined as unknown as Story }],
  ['a story of NaN', { story: told('build', NAN, NAN, NAN, { p: NAN, toDrop: NAN }) }],
  ['a chapter of no length', { story: told('build', 0, 0, 0, { p: 1, toDrop: 0, beatsLeft: 0 }) }],
  ['a peak hours long', { story: told('peak', 1e5, 0, 40) }],
  ['a drop met on its last beat', { story: told('drop', 15.9, 16, 1) }],
  // its own exit and entrance, whatever their fields hold
  ['its own exit at its end', { own: true, moment: 'break', exit: 1, arrive: 1, moveBeats: 8 }],
  ['its own entrance at its start, on a drop', { own: true, moment: 'drop', exit: 0, arrive: 0, moveBeats: 1, audio: audio(0, 1, { onDrop: true, dropFlash: 1, beatIndex: 0, beatPhase: 0 }) }],
  ['its own move with NaN fields', { own: true, moment: 'break', exit: NAN, arrive: NAN, moveBeats: NAN }],
  ['its own entrance with no beats', { own: true, moment: 'phrase', exit: 0, arrive: 0.5, moveBeats: 0 }],
  ['its own entrance with a huge length', { own: true, moment: 'phrase', exit: 0, arrive: 0.5, moveBeats: 1e9 }],
  ['its own move out of range', { own: true, moment: 'return', exit: -3, arrive: 7, moveBeats: -2 }],
];
function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements)
    : [];
}
for (const [name, over] of ROWS) {
  test('Flythrough update() with ' + name + ': no throw, every uniform and instance value finite', function () {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    const base = { audio: audio(20.3, 0.9), t: 10, beats: 20, travel: 20, dt: DT, colors: colors(), variant: 0 };
    for (let i = 0; i < 3; i++) s.update(Object.assign({}, base, over) as Frame);
    const bad: string[] = [];
    s.scene.traverse(function (o) {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!m || !m.uniforms) return;
      for (const k of Object.keys(m.uniforms)) if (numbers(m.uniforms[k].value).some(function (n) { return !Number.isFinite(n); })) bad.push(k);
    });
    const I = inner(s);
    const arrays = [I.fOff, I.fInfo, I.fRot, I.rOff, I.rInfo, I.rRot, I.flInfo, I.roofT, I.roofU, I.rivPos].map(function (x) { return x.array; }).concat([I.path]) as Float32Array[];
    arrays.forEach(function (arr) { if (Array.from(arr).some(function (n) { return !Number.isFinite(n); })) bad.push('instances'); });
    if (!s.camera.position.toArray().every(Number.isFinite)) bad.push('camera');
    assert.deepEqual(Array.from(new Set(bad)), []);
  });
}

// ---- 5. Its own exit and entrance: the race's lights (transitions-interface.md) -------------------------------
function stub(name: string, kind: Kind, moves?: Moves): Scene {
  return { name, kind, moves, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}

test('Flythrough: its moves are taken by the engine as declared (lights out at a breakdown, ignition coming in; between two tracks its lights out too)', function () {
  const fly = new Flythrough();
  const rest = stub('rest', 'break'), peak = stub('peak', 'peak');
  const r = function () { return 0.3; };
  const rows: Array<[string, Moment, Scene, Scene, Record<string, unknown>]> = [
    ['leaving at a breakdown', 'break', fly, rest, { outOwn: true, out: 8, style: 'fade' }],
    ['leaving between two tracks', 'phrase', fly, peak, { outOwn: true, out: 8, style: 'fade', outMoment: 'break' }],
    ['coming in on a drop', 'drop', rest, fly, { inOwn: true, into: 1, style: 'cut', beats: 1 }],
    ['coming in at a return', 'return', rest, fly, { inOwn: true, into: 3, style: 'fade' }],
    ['coming in at a phrase', 'phrase', peak, fly, { inOwn: true, into: 6, style: 'fade', beats: 8 }],
  ];
  const bad: string[] = [];
  for (const [name, m, from, to, want] of rows) {
    const pl = plan(m, from, to, r, null) as unknown as Record<string, unknown>;
    for (const k of Object.keys(want)) if (pl[k] !== want[k]) bad.push(name + ': ' + k + ' ' + pl[k] + ' (want ' + want[k] + ')');
  }
  assert.deepEqual(bad, []);
});

/** Every number the scene hands the GPU: every uniform of every material, which meshes are drawn, the instances, the camera. */
function snap(s: Flythrough): number[] {
  const out: number[] = [];
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    out.push(o.visible ? 1 : 0);
    if (!m || !m.uniforms) return;
    for (const k of Object.keys(m.uniforms).sort()) for (const n of numbers(m.uniforms[k].value)) out.push(n);
  });
  const I = inner(s);
  for (const arr of [I.fOff, I.fInfo, I.rOff, I.rInfo, I.flInfo, I.rivPos].map(function (x) { return x.array; }) as Float32Array[]) for (const n of arr) out.push(n);
  for (const n of s.camera.position.toArray()) out.push(n);
  out.push(s.camera.fov);
  return out;
}
function firstDiff(a: number[], b: number[]): string {
  if (a.length !== b.length) return 'length ' + a.length + ' vs ' + b.length;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return 'value ' + i + ': ' + a[i] + ' vs ' + b[i];
  return '';
}
type Move = Partial<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>>;
/**
 * Plays scenes side by side on one clock at 60 frames a second, live beats `from` to `to` at `bpm`; `move(pos)` gives
 * each scene's change fields (null: a frame without them, as before the contract), `music(pos)` the audio's extras.
 */
function side(scenes: Flythrough[], from: number, to: number, bpm: number, move: (pos: number, k: number) => Move | null,
  music: (pos: number) => Record<string, unknown>, onFrame: (pos: number) => void, dtAt?: (i: number) => number): void {
  const step = bpm / 60 / 60;
  const n = Math.round((to - from) / step);
  for (let i = 0; i <= n; i++) {
    const pos = from + (to - from) * i / n;
    const dt = dtAt ? dtAt(i) : DT;
    const a = audio(pos, 0.9, Object.assign({ bpm, time: pos * 60 / bpm, dt }, music(pos)));
    scenes.forEach(function (s, k) {
      const f = { audio: a, t: pos * 60 / bpm, beats: pos, travel: pos * 0.8, dt, colors: colors(), variant: 0 } as Frame;
      const m = move(pos, k);
      s.update(m ? Object.assign(f, AT_REST, m) : f);
    });
    onFrame(pos);
  }
}
function fresh(n: number): Flythrough[] {
  const r: Flythrough[] = [];
  for (let i = 0; i < n; i++) { const s = new Flythrough(); s.enter(); s.resize(1920, 1080); r.push(s); }
  return r;
}

test('Flythrough: at rest (AT_REST, or an own move at exit 0 and arrive 1) it hands the GPU exactly its usual numbers, frame for frame', function () {
  // 0: the usual frame (no change fields); 1: AT_REST; 2, 3: an own exit and an own entrance at their resting ends
  const s = fresh(4);
  const moves: Array<Move | null> = [null, {}, { own: true, moment: 'break', moveBeats: 8, exit: 0, arrive: 1 }, { own: true, moment: 'phrase', moveBeats: 6, exit: 0, arrive: 1 }];
  const bad: string[] = [];
  // a groove, a breakdown and the kick back: the usual picture through all of the scene's own modes
  side(s, 12.3, 60, 126, function (_p, k) { return moves[k]; }, function (p) { return { breakdown: p > 30 && p < 44 }; }, function (p) {
    const ref = snap(s[0]);
    for (let k = 1; k < 4; k++) { const d = firstDiff(ref, snap(s[k])); if (d && bad.length < 5) bad.push('scene ' + k + ' at beat ' + p.toFixed(2) + ': ' + d); }
  });
  assert.deepEqual(bad, []);
});

test('Flythrough: an own exit run 0 to 0.6 and back to 0 leaves it exactly as if it had never moved, frame for frame', function () {
  for (const bpm of [120, 174]) {
    const s = fresh(2);
    const start = 20, turn = start + 0.6 * 8, back = turn + 0.6 * 8 / Math.max(1, 0.6 * 8 / 4);
    const exitAt = function (p: number): number { return p < start ? 0 : p < turn ? (p - start) / 8 : Math.max(0, 0.6 - (p - turn) * Math.max(1, 0.6 * 8 / 4) / 8); };
    let moved = 0, after = 0, home = false;
    const bad: string[] = [];
    side(s, 8, back + 24, bpm, function (p, k) {
      if (k === 0) return {};
      const e = exitAt(p);
      return p >= start && p <= back && e > 0 ? { own: true, moment: 'break', moveBeats: 8, exit: e, arrive: 1 } : {};
    }, function (p) { return { breakdown: p >= start && p < turn, intensity: p >= start && p < turn ? 0.2 : 0.9 }; }, function (p) {
      const d = firstDiff(snap(s[0]), snap(s[1]));
      if (p > start + 0.5 && p < back - 0.5 && d) moved++;
      home = home || (p > turn && exitAt(p) === 0);   // back at exactly 0: from here on, the same
      if (home) { after++; if (d && bad.length < 5) bad.push(bpm + ' BPM, beat ' + p.toFixed(2) + ': ' + d); }
    });
    assert.ok(moved > 100, bpm + ' BPM: the exit shows (' + moved + ' frames differ)');
    assert.ok(after > 100);
    assert.deepEqual(bad, []);
  }
});

test('Flythrough: an own entrance run 0 to 0.4 and back to 0 is as if it never moved, then comes in the same, frame for frame', function () {
  for (const bpm of [120, 174]) {
    const s = fresh(2);
    // 1 holds at arrive 0 (the arriving show waiting through the leaving one's exit); 0 goes to 0.4 and back first
    const start = 20, turn = start + 0.4 * 6, back = turn + 0.4 * 6, go = back + 8;
    const arriveAt = function (p: number, k: number): number {
      if (p >= go) return Math.min(1, (p - go) / 6);
      if (k === 1 || p < start) return 0;
      return p < turn ? (p - start) / 6 : Math.max(0, 0.4 - (p - turn) / 6);
    };
    let moved = 0, after = 0, home = false;
    const bad: string[] = [];
    side(s, 8, go + 14, bpm, function (p, k) {
      const ar = arriveAt(p, k);
      return ar < 1 ? { own: true, moment: 'phrase', moveBeats: 6, exit: 0, arrive: ar } : {};
    }, function () { return {}; }, function (p) {
      const d = firstDiff(snap(s[0]), snap(s[1]));
      if (p > start + 0.5 && p < back - 0.5 && d) moved++;
      home = home || (p > turn && arriveAt(p, 0) === 0);   // back at exactly 0: from here on, the same
      if (home) { after++; if (d && bad.length < 5) bad.push(bpm + ' BPM, beat ' + p.toFixed(2) + ': ' + d); }
    });
    assert.ok(moved > 50, bpm + ' BPM: the entrance shows (' + moved + ' frames differ)');
    assert.ok(after > 100);
    assert.deepEqual(bad, []);
  }
});

test('Flythrough: lights out ends dark with every logo sunk under the ground and the light behind the far one; arrive 0 begins there', function () {
  const ends: Array<[string, Move]> = [
    ['exit 1', { own: true, moment: 'break', moveBeats: 8, exit: 1, arrive: 1 }],
    ['arrive 0, a drop', { own: true, moment: 'drop', moveBeats: 1, exit: 0, arrive: 0 }],
    ['arrive 0, a phrase', { own: true, moment: 'phrase', moveBeats: 6, exit: 0, arrive: 0 }],
  ];
  const bad: string[] = [];
  for (const [name, m] of ends) {
    const s = fresh(1)[0];
    side([s], 10, 30, 126, function (p) { return p > 20 ? m : {}; }, function () { return {}; }, function () { /* */ });
    const L = inner(s).u.uLights.value, W = inner(s).u.uLitW.value;
    for (let ahead = -40; ahead <= 1000; ahead += 1) if (litBase(L, W, ahead) !== 0) { bad.push(name + ': lit ' + litBase(L, W, ahead) + ' at ' + ahead); break; }
    if (L.w !== 1) bad.push(name + ': gathered ' + L.w);
    const fi = inner(s).fInfo.array as Float32Array, ri = inner(s).rInfo.array as Float32Array;
    for (let i = 0; i < 2; i++) if (fi[i * 4] !== 0) bad.push(name + ': outline ' + i + ' ' + fi[i * 4]);
    for (let i = 0; i < ri.length; i += 4) if (ri[i] !== 0) { bad.push(name + ': rib ' + i / 4 + ' ' + ri[i]); break; }
    for (let i = 0; i < inner(s).carTurn.count; i++) if (inner(s).carTurn.getW(i) !== 0) bad.push(name + ': car ' + i + ' still stands, ' + inner(s).carTurn.getW(i));
    inner(s).gateU.forEach(function (g, j) {
      if (g.uOn.value !== 0) bad.push(name + ': logo ' + j + ' lit ' + g.uOn.value);
      // sunk, its top (1 logo unit over its middle) is under the ground
      if (!(g.uOff.value.y - g.uSink.value + 1.03 * g.uSizeG.value.x < 0)) bad.push(name + ': logo ' + j + ' not under the ground');
    });
  }
  assert.deepEqual(bad, []);
});

/** The lights (with their flare) at each distance ahead, every 2 world units out to the far plane. */
function lights(s: Flythrough): number[] {
  const u = (s as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
  const r: number[] = [];
  for (let ahead = 0; ahead <= 1000; ahead += 2) r.push(lightsOn(u.uLights.value, u.uLitW.value, ahead));
  return r;
}
const TEMPI = [120, 128, 140, 174];
// Each moment's own move as the page plays it: exit and arrive linear in beats, a stall and frames of dt 0 inside it;
// the call-off runs the exit back at the page's speed (4 beats at most)
// `step`: the most a light may change in one frame (at least 3 frames to come on or go out, a drop's at least 2)
const MOVES: Array<{ name: string; beats: number; field: 'exit' | 'arrive'; moment: Moment; back?: number; step: number }> = [
  { name: 'lights out at a breakdown', beats: 8, field: 'exit', moment: 'break', step: 0.34 },
  { name: 'lights out called off at 0.6', beats: 8, field: 'exit', moment: 'break', back: 0.6, step: 0.34 },
  { name: 'ignition on a drop', beats: 1, field: 'arrive', moment: 'drop', step: 0.5 },
  { name: 'ignition at a return', beats: 3, field: 'arrive', moment: 'return', step: 0.34 },
  { name: 'ignition at a return beside an own exit', beats: 12 / 7, field: 'arrive', moment: 'return', step: 0.34 },
  { name: 'ignition at a phrase', beats: 6, field: 'arrive', moment: 'phrase', step: 0.34 },
];

test('Flythrough: a whole own exit and entrance is finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const bad: string[] = [];
  for (const bpm of TEMPI) for (const mv of MOVES) {
    const s = fresh(1)[0];
    const start = 16, len = mv.back ? mv.beats * mv.back * 2 : mv.beats;
    // exit, or arrive: linear in beats; a call-off runs it back as fast as it came
    const value = function (p: number): number {
      const x = (p - start) / mv.beats;
      return mv.back ? (x < mv.back ? x : Math.max(0, 2 * mv.back - x)) : Math.min(1, x);
    };
    let fovLo = 999, fovHi = -999;
    side([s], 8, start + len + 4, bpm, function (p) {
      if (p < start || p > start + len) return {};
      const v = Math.max(0, Math.min(1, value(p)));
      return mv.field === 'exit' ? { own: true, moment: mv.moment, moveBeats: mv.beats, exit: v, arrive: 1 } : { own: true, moment: mv.moment, moveBeats: mv.beats, exit: 0, arrive: v };
    }, function (p) { return mv.moment === 'drop' && Math.abs(p - start) < 1e-9 ? { onDrop: true, dropFlash: 1 } : {}; }, function () {
      const v = snap(s);
      if (v.some(function (n) { return !Number.isFinite(n); })) bad.push(mv.name + ' at ' + bpm + ': not finite');
      const ri = inner(s).rInfo.array as Float32Array, fi = inner(s).fInfo.array as Float32Array;
      for (let i = 0; i < ri.length; i += 4) if (ri[i] < 0 || ri[i] > 12) { bad.push(mv.name + ' at ' + bpm + ': rib ' + ri[i]); break; }
      for (let i = 0; i < fi.length; i += 4) if (fi[i] < 0 || fi[i] > 12) { bad.push(mv.name + ' at ' + bpm + ': outline ' + fi[i]); break; }
      inner(s).gateU.forEach(function (g) {
        const u = g as unknown as { uOn: { value: number }; uSink: { value: number } };
        if (u.uOn.value < 0 || u.uOn.value > 2.61 || u.uSink.value < 0 || u.uSink.value > 40) bad.push(mv.name + ' at ' + bpm + ': gate ' + u.uOn.value + ' ' + u.uSink.value);
      });
      fovLo = Math.min(fovLo, s.camera.fov); fovHi = Math.max(fovHi, s.camera.fov);
    }, function (i) { return i % 7 === 3 ? 0 : i === 40 ? 0.5 : DT; });
    if (fovLo < 50 || fovHi > 110) bad.push(mv.name + ' at ' + bpm + ': fov ' + fovLo.toFixed(1) + '..' + fovHi.toFixed(1));
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 8), []);
});

test('Flythrough: in its own moves no light comes on or goes out in one frame, at 120 to 174 BPM (a drop within two)', function () {
  const rows: string[] = [];
  const bad: string[] = [];
  for (const mv of MOVES) {
    let worst = 0, where = '';
    // an entrance also from off the beat (after a leaving show's own exit), at the fastest tempo
    const runs: Array<[number, number]> = [];
    for (const bpm of TEMPI) runs.push([bpm, 0]);
    if (mv.field === 'arrive') runs.push([174, 2 / 7], [174, 0.64]);
    for (const [bpm, ph] of runs) {
      const s = fresh(1)[0];
      const start = 16 + ph, len = mv.back ? mv.beats * mv.back * 2 : mv.beats;
      let last: number[] | null = null;
      side([s], 12, start + len + 1, bpm, function (p) {
        // outside its run the move holds its ends, as the page does (an entrance waits at 0, an exit leaves at 1)
        const x = Math.max(0, (p - start) / mv.beats);
        // the call-off runs back at the page's speed: max(1, done / 4) beats a beat
        const v = mv.back ? (x < mv.back ? x : Math.max(0, mv.back - (x - mv.back) * Math.max(1, mv.back * mv.beats / 4))) : Math.min(1, x);
        return mv.field === 'exit' ? { own: true, moment: mv.moment, moveBeats: mv.beats, exit: v, arrive: 1 } : { own: true, moment: mv.moment, moveBeats: mv.beats, exit: 0, arrive: v };
      }, function () { return {}; }, function (p) {
        const now = lights(s);
        if (last) for (let i = 0; i < now.length; i++) if (Math.abs(now[i] - last[i]) > worst) { worst = Math.abs(now[i] - last[i]); where = bpm + ' BPM from ' + ph.toFixed(2) + ', beat ' + (p - start).toFixed(3) + ' of the move, ' + i * 2 + ' ahead'; }
        last = now;
      });
    }
    rows.push(mv.name + ' ' + worst.toFixed(3) + ' (' + where + ')');
    if (worst > mv.step) bad.push(mv.name + ': a light changes by ' + worst.toFixed(3) + ' in one frame (bound ' + mv.step + ')');
  }
  console.log('# fastest light change in one frame: ' + rows.join('; '));
  assert.deepEqual(bad, [], rows.join('; '));
});

// ---- 6. Every beat-shaped part of its moves is on the MUSIC's beat, whatever beat the move starts on ----------------
// After a leaving show's own exit the entrance starts off the beat (Galaxy's return: 16/7 beats in; a 4-beat own phrase
// exit: 40/11). The ignition's leaps and flares must still land on the music's beats; the exit's parts are not
// beat-shaped, so they must not depend on where the move starts at all.
const PHASES = [0, 2 / 7, 0.64];
type Lv = { u: { uLights: { value: THREE.Vector4 } } };
test('Flythrough: the ignition leaps and flares on the music\'s beats, whatever beat its entrance starts on', function () {
  const ENTRANCES: Array<{ name: string; B: number; moment: Moment }> = [
    { name: 'drop', B: 1, moment: 'drop' }, { name: 'return beside an own exit', B: 12 / 7, moment: 'return' },
    { name: 'return', B: 3, moment: 'return' }, { name: 'phrase', B: 6, moment: 'phrase' },
  ];
  const bad: string[] = [];
  let leaps = 0, peaks = 0;
  for (const bpm of [120, 174]) for (const e of ENTRANCES) for (const ph of PHASES) {
    const s = fresh(1)[0];
    const start = 16 + ph, end = start + e.B, frame = bpm / 3600;
    const ys: number[] = [], zs: number[] = [], ps: number[] = [];
    side([s], 12, end + 1, bpm, function (p) {
      const ar = Math.max(0, Math.min(1, (p - start) / e.B));
      return { own: true, moment: e.moment, moveBeats: e.B, exit: 0, arrive: ar };
    }, function () { return {}; }, function (p) {
      const L = (s as unknown as Lv).u.uLights.value;
      ys.push(L.y); zs.push(L.z); ps.push(p);
    });
    const tag = e.name + ' from ' + ph.toFixed(3) + ' of a beat at ' + bpm + ' BPM';
    // a leap: the front's step per frame grows again (the move's own start aside); it must cross a whole beat
    // (a restart can span two frames: the frame that crosses the beat carries only part of the new step; count its first)
    const leapAt: number[] = [];
    let was = false;
    for (let i = 2; i < ys.length; i++) {
      const a = ys[i - 1] - ys[i - 2], b = ys[i] - ys[i - 1];
      // (both steps wholly inside the move: the frame that holds its start is only part of a step)
      const grows = b > 1e-9 && b > a * 1.05 && ps[i - 2] >= start - 1e-9 && ps[i] < end;
      if (grows && !was) {
        // the step that grows is the frame's from ps[i - 1] to ps[i]: a whole beat must lie in it (either end counts)
        const k = Math.ceil(ps[i - 1] - 1e-9);
        leaps++; leapAt.push(k);
        if (k > ps[i] + 1e-9) bad.push(tag + ': a leap at ' + ps[i].toFixed(3) + ', off the beat');
      }
      was = grows;
    }
    for (let k = Math.floor(start) + 1; k < end - 1e-9; k++) if (leapAt.indexOf(k) < 0) bad.push(tag + ': no leap on beat ' + k);
    // a flare's peak: within a frame of a whole beat
    for (let i = 1; i + 1 < zs.length; i++) {
      if (zs[i] > 0.01 && zs[i] > zs[i - 1] && zs[i] >= zs[i + 1]) {
        peaks++;
        if (Math.abs(ps[i] - Math.round(ps[i])) > frame + 1e-9) bad.push(tag + ': a flare peaks at ' + ps[i].toFixed(3) + ', off the beat');
      }
    }
  }
  assert.ok(leaps > 20 && peaks > 10, leaps + ' leaps, ' + peaks + ' flare peaks seen');
  assert.deepEqual(bad.slice(0, 8), []);
});

test('Flythrough: lights out is not beat-shaped: it draws the same whatever beat it starts on', function () {
  const curves: number[][] = [];
  for (const ph of PHASES) {
    const s = fresh(1)[0];
    const start = 16 + ph, c: number[] = [];
    side([s], 12, start + 9, 126, function (p) {
      const ex = Math.max(0, Math.min(1, (p - start) / 8));
      return { own: true, moment: 'break', moveBeats: 8, exit: ex, arrive: 1 };
    }, function () { return {}; }, function (p) {
      const L = (s as unknown as Lv).u.uLights.value;
      if (p >= start && p <= start + 8) c.push(L.x, L.w);
    });
    curves.push(c);
  }
  // the same samples of the move (each run's frames are the move's own beats, shifted by the phase)
  const n = Math.min(curves[0].length, curves[1].length, curves[2].length);
  let worst = 0;
  for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(curves[0][i] - curves[1][i]), Math.abs(curves[0][i] - curves[2][i]));
  assert.ok(n > 400 && worst < 0.02, n + ' samples, worst difference ' + worst);
});

// ---- 7. The ignition run forward, called off, and resumed (the gate's r2 m2 and m3) ----------------------------------
// arrive advancing, falling (a called-off or interrupted entrance runs back), and falling then advancing again, from
// five beat phases at 174 BPM: no light changes faster than the bound; while arrive falls the front never moves forward
// and no flare rises; an entrance ending just after a beat lets its flare go without a jump.
test('Flythrough: the ignition forward, called off and resumed: nothing pops, the retreat only retreats, no flare fires in it', function () {
  const bad: string[] = [];
  const rows: string[] = [];
  const bpm = 174, rate = function (B: number, at: number): number { return Math.max(1, at * B / 4) / B; };
  for (const B of [1, 12 / 7, 3, 6]) for (const ph of [0, 0.08, 2 / 7, 0.38, 0.64]) for (const kind of ['forward', 'calloff', 'resume', 'twice']) {
    const s = fresh(1)[0];
    const start = 16 + ph;
    // arrive as the director moves it: forward 1/B a beat; called off at 0.7, back at its undo speed; resumed at 0.3
    // the turns: called off at 0.7; resumed at 0.3; ('twice') called off again at 0.9, after it passed where it first turned
    const turns = kind === 'forward' ? [] : kind === 'calloff' ? [0.7] : kind === 'resume' ? [0.7, 0.3] : [0.7, 0.3, 0.9];
    let ar = 0, dir = 1, last = start;
    const at: Array<[number, number]> = [];
    side([s], 12, start + 3 * B + 8, bpm, function (p) {
      const db = Math.max(0, p - Math.max(last, start)); last = Math.max(last, p);
      if (p > start) {
        if (dir > 0) { ar = Math.min(1, ar + db / B); if (at.length < turns.length && ar >= turns[at.length]) { dir = -1; at.push([p, ar]); } }
        else { ar = Math.max(0, ar - db * rate(B, 0.7)); if (at.length < turns.length && ar <= turns[at.length]) { dir = 1; at.push([p, ar]); } }
      }
      return { own: true, moment: 'return', moveBeats: B, exit: 0, arrive: ar };
    }, function () { return {}; }, (function () {
      let prevAr = 0, prevY = -1, prevZ = 0, prevL: number[] | null = null;
      return function () {
        const u = (s as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
        const L = u.uLights.value, W = u.uLitW.value;
        const now: number[] = [];
        for (let a = 0; a <= 1000; a += 5) now.push(lightsOn(L, W, a));
        const tag = 'B ' + B.toFixed(2) + ' from ' + ph.toFixed(2) + ' ' + kind + ' at arrive ' + ar.toFixed(3);
        if (prevL) {
          let w = 0; for (let i = 0; i < now.length; i++) w = Math.max(w, Math.abs(now[i] - prevL[i]));
          if (w > (B <= 1 ? 0.5 : 0.34)) bad.push(tag + ': a light changes by ' + w.toFixed(3) + ' in one frame');
        }
        if (ar < prevAr && ar > 0) {
          if (L.y > prevY + 1e-9) bad.push(tag + ': the front moves forward while arrive falls');
          if (L.z > prevZ + 1e-9) bad.push(tag + ': a flare rises while arrive falls');
        }
        prevAr = ar; prevY = L.y; prevZ = L.z; prevL = now;
      };
    })());
    rows.push(B.toFixed(2) + '/' + ph.toFixed(2) + '/' + kind);
  }
  assert.ok(rows.length === 80);
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 10), []);
});

test('Flythrough: enter() starts an entrance fresh, whatever an earlier one left (a called-off return cut short, then a drop)', function () {
  const [a, b] = fresh(2);
  // a: a return's ignition called off at 0.7 and left mid-retreat: the show leaves the screen, no more updates
  side([a], 12, 20, 174, function (p) {
    const ar = p < 16 ? 0 : p < 18.1 ? Math.min(1, (p - 16) / 3) : Math.max(0, 0.7 - (p - 18.1) / 3);
    return { own: true, moment: 'return', moveBeats: 3, exit: 0, arrive: ar };
  }, function () { return {}; }, function () { /* */ });
  a.enter(); b.enter();
  // both come in again on a drop whose first seen frame is already a little way in: the lights must match frame for frame
  const bad: string[] = [];
  side([a, b], 40.03, 42, 174, function (p) {
    return { own: true, moment: 'drop', moveBeats: 1, exit: 0, arrive: Math.min(1, Math.max(0, p - 40)) };
  }, function () { return {}; }, function (p) {
    const ua = (a as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
    const ub = (b as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
    const d = firstDiff(ua.uLights.value.toArray().concat(ua.uLitW.value.toArray()), ub.uLights.value.toArray().concat(ub.uLitW.value.toArray()));
    if (d && bad.length < 3) bad.push('beat ' + p.toFixed(3) + ': ' + d);
  });
  assert.deepEqual(bad, []);
});
