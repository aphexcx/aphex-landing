// The Solines scene: update() keeps every uniform finite whatever the frame holds; its story (Frame.story) can enter any
// chapter from any other, holds each for as long as the music does, keeps the music's time and jumps only on the drop;
// and its own exit and entrance (moves: the sunset and the sunrise over its sea; transitions-interface.md) can run
// backwards, begin and end without a pop, and stay finite and bounded at any tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { chapterLook, FRONT_HOME, moveUniforms, rideAt, seaHeight, Solines, SUN_UNDER } from '../src/visualizer/scenes/solines';
import { Burning } from '../src/visualizer/scenes/fire';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { plan } from '../src/visualizer/transitions';

function colors() {
  return { a: new THREE.Color(1, 0.95, 0.8), b: new THREE.Color(1, 0.4, 0.1), c: new THREE.Color(0.6, 0.05, 0.1) };
}
const COLS = colors();

function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}

type Uniforms = { [k: string]: { value: unknown } };
/** The scene's own uniforms by name (every material has the same set). */
function own(s: Solines): Uniforms { return s.u as unknown as Uniforms; }

function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 || v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : v instanceof Float32Array ? Array.from(v)
    : [];
}

/** Every number of every uniform and of the camera, in a stable order: two scenes in the same state give the same list. */
function snap(s: Solines): number[] {
  const u = own(s);
  const out: number[] = [];
  for (const k of Object.keys(u).sort()) out.push(...numbers(u[k].value));
  return out.concat(s.camera.matrixWorld.toArray(), s.camera.projectionMatrix.toArray());
}

function badUniforms(s: Solines): string[] {
  const u = own(s);
  const bad = Object.keys(u).filter((k) => numbers(u[k].value).some((n) => !Number.isFinite(n)));
  if (s.camera.matrixWorld.toArray().concat(s.camera.projectionMatrix.toArray()).some((n) => !Number.isFinite(n))) bad.push('camera');
  return bad;
}

/** A scene entered with a fixed random draw, so two of them start alike (enter() draws the seed, and so the look). */
function fresh(): Solines {
  const r = Math.random;
  Math.random = () => 0.3;
  try {
    const s = new Solines();
    s.enter();
    s.resize(1920, 1080);
    return s;
  } finally {
    Math.random = r;
  }
}

/** Frame i of a steady run at `bpm`, 60 frames a second, with the change fields given (AT_REST otherwise). */
function tick(bpm: number, i: number, change: Partial<Frame> = {}, dt = 1 / 60): Frame {
  const time = 30 + i / 60;
  const beatPos = 37.3 + time * bpm / 60;
  const beatPhase = beatPos - Math.floor(beatPos);
  const a = audio({
    time, dt, bpm, beatPos, beatPhase, beatIndex: Math.floor(beatPos), beat: Math.exp(-beatPhase * 5),
    kick: Math.exp(-beatPhase * 6), barPhase: (beatPos / 4) % 1,
    onKick: beatPhase < bpm / 3600, onBeat: beatPhase < bpm / 3600,
  });
  return Object.assign({ audio: a, t: time - 30, beats: beatPos - 37.3, travel: (beatPos - 37.3) * 0.9, dt, colors: COLS,
    variant: Math.floor((beatPos - 37.3) / 16), story: STORY_AT_REST }, AT_REST, change) as Frame;
}

function mv(s: Solines): THREE.Vector4 { return s.u.uMove.value as THREE.Vector4; }
function mv2(s: Solines): THREE.Vector4 { return s.u.uMove2.value as THREE.Vector4; }

// ---- plain robustness ----

const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio yet (NaN bands)', { audio: audio({ bass: NAN, mid: NAN, high: NAN, kick: NAN, intensity: NAN, beatPhase: NAN }) }],
  ['dt NaN and t NaN', { dt: NAN, t: NAN }],
  ['change fields NaN, own', { exit: NAN, arrive: NAN, own: true, moment: 'break', moveBeats: NAN }],
  ['exit NaN with arrive 0.5, own', { exit: NAN, arrive: 0.5, own: true, moment: 'phrase', moveBeats: 3 }],
  ['a huge variant', { variant: 1e9 }],
];
for (const [name, over] of ROWS) {
  test('Solines: ' + name + ' leaves every uniform finite', function () {
    const s = fresh();
    for (let i = 0; i < 5; i++) {
      s.update(Object.assign(tick(128, i), over));
      assert.deepEqual(badUniforms(s), [], 'frame ' + i);
    }
  });
}

// ---- Its own exit and entrance ----

const OTHER: Scene = { name: 'Other', kind: 'both', scene: new THREE.Scene(), camera: new THREE.Camera(), bloom: 1,
  enter() { /* */ }, update() { /* */ }, resize() { /* */ } };

test('Solines moves: the sunset at a breakdown and a phrase, the sunrise at a drop, a breakdown, a return and a phrase, as the page plans them', function () {
  const s = new Solines();
  const rnd = () => 0.5;
  const brk = plan('break', s, OTHER, rnd, null);
  assert.ok(brk.outOwn && brk.out >= 8 && brk.style === 'fade', 'a breakdown: its own sunset, then a fade (it ends calm)');
  const phr = plan('phrase', s, OTHER, rnd, null);
  assert.ok(phr.outOwn && phr.style === 'fade' && phr.out === brk.out && phr.beats === 12, 'between two tracks: its slow sunset and a fade, in whole bars');
  const drop = plan('drop', OTHER, s, rnd, null);
  assert.ok(drop.inOwn && drop.style === 'cut' && drop.beats <= 1, 'a drop: the cut on the kick, its sunrise inside the beat');
  const into = plan('break', OTHER, s, rnd, null);
  assert.ok(into.inOwn && into.style === 'fade' && into.beats >= 9, 'a breakdown: a fade and its slow sunrise');
  const back = plan('return', OTHER, s, rnd, null);
  assert.ok(back.inOwn && back.style === 'fade' && back.beats === 4, 'a return: a fade and its own sunrise, one bar in all');
  const on = plan('phrase', OTHER, s, rnd, null);
  assert.ok(on.inOwn && on.style === 'fade' && on.into === into.into && on.inMoment === 'break', 'between two tracks: its slow sunrise');
  assert.ok(!plan('return', s, OTHER, rnd, null).outOwn, 'leaving at a return: the page\'s pick');
});

test('Solines moves: an own move changes the picture, and only while the page plays it as its own', function () {
  const rest = fresh(), own = fresh(), set = fresh();
  for (let i = 0; i < 3; i++) {
    rest.update(tick(128, i));
    own.update(tick(128, i, { exit: 0.5, own: true, moment: 'break', moveBeats: 8 }));
    set.update(tick(128, i, { exit: 0.5, own: false, moment: 'break', moveBeats: 16 }));
  }
  assert.ok(mv2(own).w === 1 && mv(own).x < 0.9 && mv2(own).z > 0.3, 'its own exit half done: the light is half gone from the sea');
  assert.deepEqual(snap(set), snap(rest), 'a shared hand-over running over it: its usual picture');
  assert.deepEqual(mv(rest).toArray().concat(mv2(rest).toArray()), [0, 0, 0, 0, 0, 0, 0, 0], 'at rest the move\'s uniforms are all 0');
});

const MOMENTS: Moment[] = ['drop', 'break', 'return', 'phrase'];

test('Solines moves: at exit 0 and arrive 1 every uniform is exactly its usual one, for every moment', function () {
  for (const m of MOMENTS) {
    const rest = fresh(), out = fresh(), into = fresh();
    for (let i = 0; i < 90; i++) {
      rest.update(tick(128, i));
      if (m !== 'drop') out.update(tick(128, i, { exit: 0, arrive: 1, own: true, moment: m, moveBeats: 8 }));
      into.update(tick(128, i, { exit: 0, arrive: 1, own: true, moment: m, moveBeats: 3 }));
      if (m !== 'drop') assert.deepEqual(snap(out), snap(rest), m + ': exit 0, frame ' + i);
      assert.deepEqual(snap(into), snap(rest), m + ': arrive 1, frame ' + i);
    }
  }
});

/** A change called off: the value (exit, or arrive) rises from 0 to `peak` over `up` frames and runs back over `down`. */
function calledOff(peak: number, up: number, down: number): (i: number) => number {
  return function (i) { return i < up ? peak * i / up : i < up + down ? peak * (1 - (i - up) / down) : 0; };
}

const CALLED_OFF: Array<[string, Partial<Frame>, 'exit' | 'arrive', number, number]> = [
  // name, the change, the side, the peak, its beats
  ['its sunset at a breakdown, called off at 0.6', { own: true, moment: 'break', moveBeats: 8 }, 'exit', 0.6, 8],
  ['its sunset at a phrase, called off at 0.6', { own: true, moment: 'phrase', moveBeats: 3 }, 'exit', 0.6, 3],
  ['its sunrise at a breakdown, called off at 0.4', { own: true, moment: 'break', moveBeats: 8 }, 'arrive', 0.4, 8],
  ['its sunrise at a return, called off at 0.4', { own: true, moment: 'return', moveBeats: 3 }, 'arrive', 0.4, 3],
  ['its sunrise at a phrase, called off at 0.4', { own: true, moment: 'phrase', moveBeats: 3 }, 'arrive', 0.4, 3],
  ['its sunrise at a drop, run back from 0.4', { own: true, moment: 'drop', moveBeats: 1 }, 'arrive', 0.4, 1],
];

for (const [name, change, side, peak, beats] of CALLED_OFF) {
  test('Solines moves: ' + name + ' ends as if it had never moved, and is a pure function of the value on the way', function () {
    const bpm = 128;
    const up = Math.max(2, Math.round(peak * beats * 3600 / bpm)), down = Math.round(4 * 3600 / bpm * peak);
    const v = calledOff(peak, up, down);
    // an arriving show is not seen before its move: it plays from arrive 0 (frame 0) on
    const fields = (i: number): Partial<Frame> => i >= up + down ? {}
      : Object.assign({}, change, side === 'exit' ? { exit: v(i), arrive: 1 } : { exit: 0, arrive: v(i) });
    const moved = fresh(), never = fresh();
    const seen: number[][] = [];
    for (let i = 0; i < up + down + 120; i++) {
      moved.update(tick(bpm, i, fields(i)));
      never.update(tick(bpm, i));
      seen.push(snap(moved));
      if (i >= up + down) assert.deepEqual(snap(moved), snap(never), 'back at rest, frame ' + (i - up - down));
    }
    // the same frame and the same value, reached without the way up and back: the same picture
    for (let k = 1; k < up + down; k += 5) {
      const direct = fresh();
      for (let i = 0; i < k; i++) direct.update(tick(bpm, i));
      direct.update(tick(bpm, k, fields(k)));
      assert.deepEqual(snap(direct), seen[k], 'frame ' + k + ' (value ' + v(k).toFixed(3) + ')');
    }
    // and on the way back the move's values are the ones it had at the same value on the way out
    for (let i = 1; i < up; i++) {
      const j = up + Math.round((1 - v(i) / peak) * down);
      if (j >= up + down || Math.abs(v(j) - v(i)) > 1e-12) continue;
      const a = fresh(), b = fresh();
      a.update(tick(bpm, 0, fields(i)));
      b.update(tick(bpm, 0, fields(j)));
      // (the two values are equal to within a few ulps: so are the move's, where a kept state would show whole)
      const A = mv(a).toArray().concat(mv2(a).toArray()), B = mv(b).toArray().concat(mv2(b).toArray());
      for (let q = 0; q < A.length; q++) assert.ok(Math.abs(A[q] - B[q]) < 1e-9, 'value ' + v(i) + ': ' + A + ' vs ' + B);
    }
  });
}

const WHOLE: Array<[string, Partial<Frame>, 'exit' | 'arrive', number]> = [
  ['its sunset at a breakdown', { own: true, moment: 'break', moveBeats: 8 }, 'exit', 8],
  ['its sunset at a phrase', { own: true, moment: 'phrase', moveBeats: 3 }, 'exit', 3],
  ['its sunrise at a drop', { own: true, moment: 'drop', moveBeats: 1 }, 'arrive', 1],
  ['its sunrise at a breakdown', { own: true, moment: 'break', moveBeats: 8 }, 'arrive', 8],
  ['its sunrise at a return', { own: true, moment: 'return', moveBeats: 3 }, 'arrive', 3],
  ['its sunrise at a phrase', { own: true, moment: 'phrase', moveBeats: 3 }, 'arrive', 3],
];

for (const bpm of [120, 128, 140, 174]) {
  for (const [name, change, side, beats] of WHOLE) {
    test('Solines moves: ' + name + ' at ' + bpm + ' BPM, with frames of dt 0 and a stall, is finite and bounded', function () {
      const s = fresh();
      const frames = Math.ceil(beats * 3600 / bpm);
      let clock = 0;
      for (let i = 0; i <= frames + 2; i++) {
        // every 7th frame the clock stands still (dt 0); half-way the page stalls for 1.5 s
        const stall = i === (frames >> 1);
        const dt = i % 7 === 3 ? 0 : stall ? 1.5 : 1 / 60;
        clock += dt * 60;
        const x = Math.min(1, clock / frames);
        s.update(tick(bpm, clock, Object.assign({}, change, side === 'exit' ? { exit: x, arrive: 1 } : { exit: 0, arrive: x }), dt));
        assert.deepEqual(badUniforms(s), [], 'frame ' + i);
        const a = mv(s), b = mv2(s);
        const sun = s.u.uSun.value;
        const lift = Math.max(0, sun.x + sun.y); // the top of the ball (the groove's sun)
        if (b.w === 0) {
          assert.deepEqual(a.toArray().concat(b.toArray()), [0, 0, 0, 0, 0, 0, 0, 0], 'home: no move');
          continue;
        }
        assert.ok(a.y >= 0.2 && a.y <= 0.55, 'the front\'s width: ' + a.y);
        assert.ok(a.x >= -a.y - 1e-9 && a.x <= FRONT_HOME + a.y + 1e-9, 'the front between the horizon and past the frame\'s edge: ' + a.x);
        assert.ok(a.z >= 0 && a.z <= 2.4 + 1e-9 && a.w >= 0 && a.w <= 2.5 + 1e-9, 'the crest: ' + a.z + ', ' + a.w);
        assert.ok(b.x >= 0 && b.x <= lift + SUN_UNDER + 1e-9, 'the sun no lower than under the horizon: ' + b.x);
        assert.ok(b.y >= 0 && b.y <= 1 && b.z >= 0 && b.z <= 1, 'the sunset and the light gone in 0..1');
      }
    });
  }
}

// What the shader does with the front (lineField): a bundle at s (0 the horizon, 1 the frame's edge) is drawn
// with lit * (1 + crest), its waves flung by 1 + fling.
function lightAt(a: THREE.Vector4, b: THREE.Vector4, s: number): number {
  if (!(b.w > 0)) return 1;
  const t = Math.min(1, Math.max(0, (s - (a.x - a.y)) / (2 * a.y)));
  const lit = 1 - t * t * (3 - 2 * t);
  const crest = Math.exp(-Math.pow((s - a.x) / (2 * a.y), 2));
  return lit * (1 + a.z * crest);
}

test('Solines moves: played as the page plays them at 174 BPM, no line of the sea and not the sun jumps in one frame', function () {
  const bpm = 174;
  const S: number[] = [];
  for (let s = 0.02; s <= 1.1001; s += 0.02) S.push(s); // to 1.1: the lower corners of a rolled camera
  for (const [name, change, side, beats] of WHOLE) {
    // an exit from rest to exit 1; an entrance from arrive 0 (as it is held through the hand-over) to rest
    const frames = Math.ceil(beats * 3600 / bpm);
    const lift = 0.19;
    let last: { L: number[]; sink: number; gone: number } | null = null;
    let worst = 0, worstSun = 0, worstGone = 0;
    for (let i = side === 'exit' ? -1 : 0; i <= frames + 1; i++) {
      const x = Math.max(0, Math.min(1, i / frames));
      const f = tick(bpm, i, i < 0 || (side === 'arrive' && i > frames) ? {}
        : Object.assign({}, change, side === 'exit' ? { exit: x, arrive: 1 } : { exit: 0, arrive: x }));
      const a = new THREE.Vector4(), b = new THREE.Vector4();
      moveUniforms(f, lift, a, b);
      const now = { L: S.map((s) => lightAt(a, b, s)), sink: b.x, gone: b.z };
      if (last) {
        for (let k = 0; k < S.length; k++) worst = Math.max(worst, Math.abs(now.L[k] - last.L[k]));
        worstSun = Math.max(worstSun, Math.abs(now.sink - last.sink));
        worstGone = Math.max(worstGone, Math.abs(now.gone - last.gone));
      }
      last = now;
    }
    const drop = change.moment === 'drop';
    // a drop is done inside one beat (20 frames at 174 BPM): sudden, still over several frames
    assert.ok(worst <= (drop ? 0.55 : 0.28), name + ': a line\'s light steps ' + worst.toFixed(3) + ' in a frame');
    assert.ok(worstSun <= (drop ? 0.06 : 0.025), name + ': the sun steps ' + worstSun.toFixed(4) + ' in a frame');
    assert.ok(worstGone <= (drop ? 0.06 : 0.04), name + ': the light gone steps ' + worstGone.toFixed(4) + ' in a frame');
  }
});

test('Solines moves: the sunset ends dark and the sunrise begins dark (the sea unlit, the sun under the horizon)', function () {
  for (const [name, change, side] of WHOLE) {
    const a = new THREE.Vector4(), b = new THREE.Vector4();
    moveUniforms(tick(128, 0, Object.assign({}, change, side === 'exit' ? { exit: 1, arrive: 1 } : { exit: 0, arrive: 0 })), 0.19, a, b);
    for (let s = 0.0; s <= 1.0; s += 0.05) assert.equal(lightAt(a, b, s), 0, name + ': a line lit at ' + s.toFixed(2));
    assert.ok(Math.abs(b.x - (0.19 + SUN_UNDER)) < 1e-12 && b.y === 1 && b.z === 1, name + ': the sun has set');
  }
});

test('Solines shaders: every smoothstep with literal edges has them in order (reversed edges are undefined in GLSL)', function () {
  const re = /smoothstep\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,/g;
  let n = 0;
  for (const m of new Solines().materials()) for (const src of [m.vertexShader, m.fragmentShader]) {
    let r: RegExpExecArray | null;
    while ((r = re.exec(src))) {
      n++;
      assert.ok(parseFloat(r[1]) < parseFloat(r[2]), 'smoothstep(' + r[1] + ', ' + r[2] + ', ...)');
    }
  }
  assert.ok(n > 30, 'found the smoothsteps: ' + n);
});

test('Solines shaders: what thin geometry hands its pixels is read inside it (a ribbon seen end on gave MSAA a number that is none, and the bloom made it a black frame)', function () {
  let n = 0;
  for (const m of new Solines().materials()) {
    if (m.vertexShader.includes('varying vec2 vUv')) continue; // a quad over the whole frame has no edges in it
    for (const src of [m.vertexShader, m.fragmentShader]) {
      const all = src.match(/^.*\bvarying\b.*;/gm) || [];
      assert.ok(all.length > 0, 'found the varyings');
      for (const line of all) { n++; assert.ok(/^\s*centroid varying /.test(line), line.trim()); }
    }
  }
  assert.ok(n >= 30, 'found the varyings: ' + n);
});

test('Solines shaders: no pow() of a bare difference (a rounding takes it under zero: not a number on Metal)', function () {
  for (const m of new Solines().materials()) for (const src of [m.vertexShader, m.fragmentShader]) {
    const bad = src.match(/pow\(\s*(?:1\.0 - (?!clamp|uPhase)[^,]*|sin\([^,]*|cos\([^,]*),/g) || [];
    assert.deepEqual(bad.filter((b) => !b.startsWith('pow(1.0 - fb')), []);
  }
});

// ---- The camera rides what the shaders draw: the sea's height and the ride's way are written twice, and agree ----

const SHADERS = new Solines().materials().reduce((o: string[], m) => o.concat(m.vertexShader, m.fragmentShader), []);
/** A GLSL function's text from the scene's shaders, run as JavaScript (floats, vec2 and the built-ins they use). */
function shaderFn(name: string, args: string[], env: Record<string, unknown>): (...a: unknown[]) => unknown {
  const re = new RegExp('(float|vec2) ' + name + '\\(');
  const src = SHADERS.filter((x) => re.test(x))[0] || '';
  const at = src.search(re);
  assert.ok(at >= 0, name + ' is in the shader');
  let i = src.indexOf('{', at), depth = 0;
  const from = i;
  do { depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0; i++; } while (depth > 0);
  const body = src.slice(from, i).replace(/\/\/[^\n]*/g, '').replace(/\bfloat (\w+) =/g, 'let $1 =');
  const math = 'const sin = Math.sin, cos = Math.cos, exp = Math.exp, abs = Math.abs, min = Math.min, max = Math.max, DZ = 3.2, TAU = 6.28318531, sq = (x) => x * x, vec2 = (x, y) => ({ x, y }),' +
    'clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };';
  return new Function(...Object.keys(env), math + 'return function (' + args.join(',') + ') ' + body + ';')(...Object.values(env)) as (...a: unknown[]) => unknown;
}

test('Solines: the ride the camera takes is the ride the shaders draw', function () {
  const hillAt = shaderFn('hillAt', ['since'], {});
  const ride = shaderFn('rideAt', ['s', 'since'], { hillAt }), bank = shaderFn('bankAt', ['s'], {});
  for (let s = 0; s < 64; s += 1.7) for (const since of [0, 0.5, 3, 8, 999]) {
    const a = rideAt(s, since), b = ride(s, since) as { x: number; y: number };
    assert.ok(Math.abs(a.x - b.x) < 1e-5 && Math.abs(a.y - b.y) < 1e-5 && Math.abs(a.bank - (bank(s) as number)) < 1e-5, 's ' + s + ', since ' + since);
    assert.ok(a.y > 2.5, 'over the water: ' + a.y);
  }
});

test('Solines: the sea the camera floats on is the sea the shaders draw', function () {
  const uSwp = new THREE.Vector4(1.1, 2.3, 0.4, 5.1), uSwa = new THREE.Vector4(1.4, 0.4, 0.2, 0.5), uGiant = new THREE.Vector4(20, 13, 34, 30);
  const env = { uSwp, uSwa, uGiant };
  const crest = shaderFn('crest', ['a'], {}), giantAt = shaderFn('giantAt', ['p'], env);
  const sea = shaderFn('seaAt', ['p'], Object.assign({ crest, giantAt }, env));
  for (let x = -40; x <= 40; x += 9) for (let d = -4; d < 200; d += 5.3) {
    assert.ok(Math.abs(seaHeight(x, d, uSwp, uSwa, uGiant) - (sea({ x, y: d }) as number)) < 1e-4, 'x ' + x + ', d ' + d);
  }
});

// ---- Its story ----

const BPM = 140;
/** What the microphone hears in each chapter. */
function heard(c: Chapter, p: number): Partial<Frame['audio']> {
  return c === 'breakdown' ? { intensity: 0.12, kick: 0, bass: 0.1 } : c === 'build' ? { intensity: 0.2 + 0.6 * p, kick: 0.4 } : { intensity: 1 };
}

/** Plays chapters one after another ([chapter, beats, p at its end]) and calls `each` after every frame. */
function play(s: Solines, chapters: Array<[Chapter, number, number?]>, each: (f: Frame, beat: number) => void, over: Partial<Story> = {}): void {
  let i = 0, drops = 0, from: Chapter | null = null;
  for (const [chapter, beats, end] of chapters) {
    if (chapter === 'drop') drops++;
    const frames = Math.max(1, Math.round(beats * 3600 / BPM));
    for (let k = 0; k < frames; k++, i++) {
      const inn = k * BPM / 3600, p = (end === undefined ? 1 : end) * k / frames;
      const story: Story = Object.assign({}, STORY_AT_REST, { chapter, p, beatsIn: inn, drops, entered: k === 0, from }, over);
      const f = tick(BPM, i, { story });
      Object.assign(f.audio, heard(chapter, p));
      s.update(f);
      each(f, i * BPM / 3600);
    }
    from = chapter;
  }
}

/** The numbers whose jump would be seen as one: the camera, the sun, the glass, the lines, the giant wave. */
function seen(s: Solines): number[] {
  const u = s.u, m = s.camera;
  return [m.position.y / 10, m.rotation.x, m.rotation.y, m.rotation.z, m.fov / 60, ...u.uSun.value.toArray(), ...u.uSun2.value.toArray(), u.uGlass.value.x, u.uGlass.value.y, u.uGlass.value.z,
    u.uAir.value.x, u.uAir.value.y, u.uAir.value.z / 4, u.uReach.value / 40, u.uGlass.value.w, u.uRide.value.z, u.uRide.value.w, u.uGiant.value.x / 20, u.uAiry.value.x, u.uAiry.value.y];
}

test('Solines: any chapter can follow any other: nothing on screen jumps, but on the drop', function () {
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (a === b) continue;
    const s = fresh();
    let last: number[] | null = null, worst = 0;
    play(s, [[a, 6], [b, 14]], function (f, beat) {
      assert.deepEqual(badUniforms(s), [], a + ' to ' + b + ' at beat ' + beat.toFixed(2));
      const now = seen(s);
      if (last && beat > 0.1) now.forEach(function (x, i) { worst = Math.max(worst, Math.abs(x - last![i])); });
      last = now;
    });
    if (a !== 'drop' && b !== 'drop') assert.ok(worst < 0.09, a + ' to ' + b + ': the largest step in a frame is ' + worst.toFixed(3));
  }
});

test('Solines: lights, sizes and shares stay in their own range through every change of chapter', function () {
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    const s = fresh();
    play(s, [[a, 5], [b, 2], [a, 2], [b, 6]], function () {
      const u = s.u;
      for (const v of [u.uLine.value, u.uSun2.value, u.uAiry.value, u.uSpark.value, u.uSwa.value]) assert.ok(v.toArray().every((x) => x >= 0), a + ' to ' + b + ': a light under zero ' + v.toArray());
      assert.ok(u.uSun.value.y > 0.2 && u.uSun.value.w > 0.3 && u.uGlass.value.y > 0.2, 'sizes');
      for (const x of [u.uSun.value.z, u.uGlass.value.z, u.uGlass.value.w, u.uAir.value.x, u.uAir.value.w, u.uRide.value.z, u.uRail.value.z, u.uCrest.value]) assert.ok(x >= 0 && x <= 1, a + ' to ' + b + ': a share of ' + x);
      assert.ok(u.uGiant.value.y > 5, 'the crest ahead of us');
    });
  }
});

test('Solines: on its first frame a new chapter looks as if the old one had gone on: nothing switches by a chapter\'s name but the drop', function () {
  // light, camera and sizes, all of them, the kick's share too, wherever in a beat the change comes
  const all = (s: Solines): number[] => {
    const u = s.u, m = s.camera;
    return [m.position.x / 10, m.position.y / 10, m.rotation.x, m.rotation.y, m.rotation.z, m.fov / 60, s.bloom, s.split, u.uCrest.value,
      ...[u.uSwa, u.uAir, u.uSun, u.uSun2, u.uGlass, u.uAiry, u.uRail, u.uBub, u.uMove, u.uMove2].reduce((o: number[], x) => o.concat(x.value.toArray()), []).map((x) => x > 50 ? x / 1000 : x > 5 ? x / 40 : x),
      u.uReach.value / 40, u.uLine.value.x, u.uLine.value.y, Math.log2(u.uLine.value.z + 0.5) / 10, u.uLine.value.w,
      u.uSweep.value.y, u.uSweep.value.w, u.uRide.value.z, u.uRide.value.w, u.uSpark.value.x, u.uSpark.value.z, u.uSpark.value.w * Math.exp(-0.34 * u.uRide.value.y), u.uLens.value.y, u.uLens.value.z];
  };
  for (const a of CHAPTERS) for (const b of CHAPTERS) for (const beats of [9.1, 9.35, 9.8]) for (const turn of [0, 1]) for (const late of a === 'breakdown' ? [0.6, 1, 2] : [0.6]) {
    if (a === b && !turn || b === 'drop' && a !== b) continue;    // (late: how far through it; 2 is its end after a drop)
    const stay = fresh(), go = fresh();
    const n = Math.round(beats * 3600 / BPM), drops = a === 'drop' || a === 'peak' || late === 2 ? 1 : 0;
    const old = (i: number): Partial<Story> => ({ chapter: a, p: Math.min(1, late) * i / n, beatsIn: i * BPM / 3600, drops });
    const loud = { intensity: 1, kick: 0.8 };
    for (let i = 0; i < n; i++) { at1(stay, i, old(i), loud, { variant: 2 }); at1(go, i, old(i), loud, { variant: 2 }); }
    at1(stay, n, old(n), loud, { variant: 2 });
    at1(go, n, a === b ? old(n) : { chapter: b, p: 0, beatsIn: 0, drops, entered: true, from: a }, loud, { variant: 2 + turn });
    const x = all(stay), y = all(go);
    x.forEach((v, k) => assert.ok(Math.abs(v - y[k]) < 0.03, a + ' to ' + b + (turn ? ' as a phrase turns' : '') + ' after ' + beats + ' beats: number ' + k + ' goes from ' + v.toFixed(3) + ' to ' + y[k].toFixed(3) + ' in one frame'));
  }
});

test('Solines: a chapter that ends at once, one with no length and a story with holes in it leave every number finite', function () {
  const NAN = Number.NaN;
  for (const c of CHAPTERS) {
    const s = fresh();
    play(s, [['groove', 1], [c, 0.02], ['peak', 0.02], [c, 1]], () => assert.deepEqual(badUniforms(s), [], c));
    const h = fresh();
    play(h, [[c, 1]], () => assert.deepEqual(badUniforms(h), [], c + ' with NaN'), { p: NAN, beatsIn: NAN, drops: NAN });
  }
});

test('Solines: every chapter is a state that holds: after four minutes in it the picture still moves, and is where it was meant to be', function () {
  for (const c of CHAPTERS) {
    const s = fresh();
    let from: number[] = [], to: number[] = [];
    const beats = 4 * BPM;
    play(s, [[c, beats]], function (f, beat) {
      if (beat < beats - 8) return;
      if (!from.length) from = snap(s);
      to = snap(s);
    });
    assert.ok(from.some((x, i) => Math.abs(x - to[i]) > 1e-3), c + ' still moves');
    assert.deepEqual(badUniforms(s), [], c);
    assert.ok(s.camera.position.y > 0.6 && s.camera.position.y < 45, c + ': the camera over the water: ' + s.camera.position.y);
  }
});

test('Solines: each chapter shows its own picture', function () {
  const at = (c: Chapter, p: number, since = 20, drops = c === 'drop' || c === 'peak' ? 1 : 0) => chapterLook(c, { p, since, pos: 5, drops, view: 0 });
  assert.ok(Math.pow(2, at('intro', 0).count) <= 1.01 && at('intro', 1).count >= 10, 'the intro: from one line to all of them');
  assert.ok(at('intro', 1).sunY + at('intro', 1).sunR < 0 && at('groove', 0).sunY > 0, 'the sun rises with the groove');
  assert.ok(at('breakdown', 0.5).lift === 1 && at('breakdown', 0.5).a === 0 && at('breakdown', 0.5).speed < 0.3, 'the breakdown: the lines in the air over a still sea, floating');
  assert.ok(at('build', 0).giant === 0 && at('build', 1).giant > 15 && at('build', 1).crest < at('build', 0.6).crest, 'the build: a giant wave, nearer and nearer');
  assert.ok(at('build', 0.4).a > at('build', 0).a * 2, 'and each wave taller than the last before it');
  assert.ok(at('build', 0.3).rail === 0 && at('build', 0.9).rail === 1 && at('build', 0.9).laid === 1, 'with the rails laid up to its crest');
  assert.ok(at('drop', 0, 0).word === 1 && at('drop', 0, 0).wordW > 0.95 && at('drop', 0, 0).glass === 0 && at('peak', 0.5).word === 1, 'the drop: the sun is the logo, wide, and stays so');
  assert.ok(at('groove', 0.5).word === 0 && at('groove', 0.5).glass === 1 && at('groove', 0.5).glassW < 0.35, 'before it a small glass logo');
  assert.ok(at('outro', 0.5).ride === 0 && at('outro', 0.5).word === 0 && at('outro', 0.5).d > 0.3 && at('outro', 1).dusk > 0.3, 'the outro: off the ride, slow waves to the sun, never dark');
  assert.ok(at('build', 1, 20, 1).giant > at('build', 1).giant && at('breakdown', 1, 20, 1).tall > at('breakdown', 1).tall, 'the second time is bigger');
});

test('Solines: a long chapter goes somewhere: early, middle and late are three pictures', function () {
  for (const drops of [0, 1]) {
    const at = (p: number) => chapterLook('breakdown', { p, since: 999, pos: 5, drops, view: 0 });
    const [a, b, c] = [at(0.06), at(0.5), at(0.95)], wide = (l: typeof a) => (drops ? l.wordW : l.glassW) / Math.tan(l.fov * Math.PI / 360);
    assert.ok(a.reach > 60 && b.reach < 40 && c.reach < 0, 'the lights: far off, coming, over us');
    assert.ok(c.pitch - a.pitch > 0.3 && c.pitch > b.pitch + 0.15, 'we tip up into them');
    assert.ok(c.tall > b.tall + 0.4 && c.tall > a.tall + 0.4, 'at the end they stand as rays');
    const logo = (l: typeof a) => drops ? l.sunY : l.glassY, off = (l: typeof a) => Math.abs(Math.atan(logo(l)) - l.pitch) / (l.fov * Math.PI / 360);
    assert.ok(logo(a) < 0.13 && logo(c) > 0.5 && off(c) < 0.25, 'the logo rises from the horizon into the middle of their crown');
    if (!drops) assert.ok(logo(a) < -0.2 && logo(at(0.4)) > 0.08, 'the first time out of the water: it has gone under with the sun');
    if (!drops) assert.ok(chapterLook('breakdown', { p: 42 / 288, since: 999, pos: 42, drops, view: 0, beats: 42, len: 288 }).glassY > 0.1, 'and in the longest breakdown it does not stay away longer');
    assert.ok(wide(c) > 0.97 * wide(a) && wide(c) < 0.95, 'it does not shrink on its way, and leaves the drop its size: ' + wide(a).toFixed(2) + ' ' + wide(c).toFixed(2));
    assert.ok(b.pitch > a.pitch + 0.12, 'by the middle we are looking up');
    assert.ok(drops ? c.hot > 2 * a.hot : c.dark < 0.1 && a.dark > 0.25, 'and takes light as it rises');
    for (let p = 0; p <= 1; p += 0.02) assert.ok(logo(at(p)) < -0.02 || off(at(p)) < 0.62, 'on its way it stays well inside the frame: ' + p.toFixed(2) + ' ' + off(at(p)).toFixed(2));
  }
  const g = (p: number) => chapterLook('groove', { p, since: 999, pos: 5, drops: 0, view: 0 });
  assert.ok(g(1).sunY > g(0).sunY + 0.08 && g(1).a > 1.5 * g(0).a, 'the groove: the sun climbs, the waves rise');
  // and it never runs back, whatever the music's position does with it
  let last = chapterLook('breakdown', { p: 0, since: 999, pos: 0, drops: 0, view: 0 });
  for (let p = 0.02; p <= 1; p += 0.02) { const n = chapterLook('breakdown', { p, since: 999, pos: 0, drops: 0, view: 0 }); assert.ok(n.reach <= last.reach && n.pitch >= last.pitch && n.glassY >= last.glassY && n.dark <= last.dark); last = n; }
});

test('Solines: the build only rises: the giant wave grows and comes nearer with every step of p', function () {
  let last = chapterLook('build', { p: 0, since: 999, pos: 0, drops: 0, view: 0 });
  for (let p = 0.02; p <= 1.0001; p += 0.02) {
    const now = chapterLook('build', { p, since: 999, pos: 0, drops: 0, view: 0 });
    assert.ok(now.giant >= last.giant && now.crest <= last.crest && now.speed >= last.speed, 'at p ' + p.toFixed(2));
    last = now;
  }
});

test('Solines: the giant wave swallows the sun and the glass, and neither comes out from behind it before the drop', function () {
  for (const drops of [0, 1]) {
    const s = fresh();
    let hid = 0;
    play(s, [['build', 64]], function (f, beat) {
      const u = s.u, y = s.camera.position.y, d = u.uGiant.value.y;
      if (beat < 40) return;                                             // from 62% on
      const crest = (seaHeight(0, d, u.uSwp.value, new THREE.Vector4(), u.uGiant.value) - y) / d; // the crest as the camera sees it
      const half = drops ? u.uSun.value.w * 0.2 : u.uSun.value.y;         // the letters' own half height, or the ball's
      assert.ok(u.uSun.value.x + half < crest + 0.05, 'beat ' + beat.toFixed(1) + ': the sun\'s top ' + (u.uSun.value.x + half).toFixed(3) + ' over the crest ' + crest.toFixed(3));
      assert.ok(u.uGlass.value.z < 0.01 || u.uGlass.value.x + u.uGlass.value.y * 0.2 < crest + 0.05, 'beat ' + beat.toFixed(1) + ': the glass');
      hid++;
    }, { drops });
    assert.ok(hid > 500, 'looked at ' + hid + ' frames');
  }
});

test('Solines moves: coming in at the story\'s beginning, its line of light is lit from the first frame, and the groove after it never goes dark', function () {
  const s = fresh();
  let last: number[] | null = null, worst = 0;
  // as the page brings a show in after another: held at 0 through the hand-over, then its own entrance, over a short intro
  play(s, [['intro', 8], ['groove', 8]], function (f, beat) { /* the story alone, to compare with */ void f; void beat; });
  const held = fresh();
  for (let i = 0; i < 16 * 3600 / BPM; i++) {
    const beat = i * BPM / 3600, intro = beat < 8;
    at1(held, i, { chapter: intro ? 'intro' : 'groove', p: intro ? beat / 8 : (beat - 8) / 64, beatsIn: intro ? beat : beat - 8 }, {},
      { own: true, moment: 'phrase', moveBeats: 8, arrive: Math.max(0, Math.min(1, (beat - 4) / 8)) });
    const a = mv(held), b = mv2(held);
    if (intro) assert.deepEqual(a.toArray().concat(b.toArray()), [0, 0, 0, 0, 0, 0, 0, 0], 'the intro is not darkened, beat ' + beat.toFixed(2));
    assert.ok(b.z < 0.35 && b.x < 0.2, 'beat ' + beat.toFixed(2) + ': the light gone ' + b.z.toFixed(2) + ', the sun sunk ' + b.x.toFixed(2));
    const now = [b.x, b.y, b.z];
    if (last) now.forEach(function (x, k) { worst = Math.max(worst, Math.abs(x - last![k])); });
    last = now;
  }
  assert.ok(worst < 0.03, 'nothing jumps: ' + worst.toFixed(3));
  const groove = fresh();
  at1(groove, 0, { chapter: 'groove' }, {}, { own: true, moment: 'phrase', moveBeats: 8, arrive: 0 });
  assert.equal(mv2(groove).y, 1, 'into the middle of a track it still comes with its sunrise');
});

test('Solines moves: coming in on its own drop, the word is there on the hit and the sea is lit: the drop is the entrance', function () {
  const s = fresh();
  for (let i = 0; i < 40; i++) {
    const beat = i * BPM / 3600;
    at1(s, i, { chapter: 'drop', p: beat / 16, beatsIn: beat, drops: 1, entered: i === 0 }, { onDrop: i === 0 },
      Object.assign({ own: true, moment: 'drop' as Moment, moveBeats: 1 }, { arrive: Math.min(1, beat) }));
    assert.deepEqual(mv(s).toArray().concat(mv2(s).toArray()), [0, 0, 0, 0, 0, 0, 0, 0], 'beat ' + beat.toFixed(2) + ': nothing sunk, nothing dark');
    assert.ok(s.u.uSun.value.z === 1 && s.u.uSun.value.w > 0.9, 'the word, wide');
  }
  // the show before it plays its groove: this one still comes in with its sunrise
  const g = fresh();
  at1(g, 0, { chapter: 'peak', p: 0.3, beatsIn: 30, drops: 1 }, {}, { own: true, moment: 'phrase', moveBeats: 8, arrive: 0 });
  assert.equal(mv2(g).y, 1);
});

test('Solines moves: leaving from the climb, the wave lies down as the sun sets and the glass is left over a level sea', function () {
  const s = fresh();
  play(s, [['build', 40, 0.8]], () => { /* */ });
  assert.ok(s.u.uGiant.value.x > 12 && s.u.uGlass.value.z < 0.01, 'on the climb');
  const story: Story = Object.assign({}, STORY_AT_REST, { chapter: 'build' as Chapter, p: 0.8, beatsIn: 40 });
  s.update(tick(BPM, 1100, { story, own: true, moment: 'phrase', moveBeats: 8, exit: 1 }));
  assert.ok(s.u.uGiant.value.x === 0 && s.u.uGlass.value.z === 1 && s.camera.position.y < 5, 'at the end of the exit');
  s.update(tick(BPM, 1101, { story, own: true, moment: 'phrase', moveBeats: 8, exit: 0 }));
  assert.ok(s.u.uGiant.value.x > 12 && s.u.uGlass.value.z < 0.01, 'called off: the wave stands again');
});

test('Solines: the glass logo faces us at its own height, wherever the sun stands: it stays in the dusk as the sun sets, and is not squashed high over a sun that is gone', function () {
  for (const m of new Solines().materials()) {
    const src = m.fragmentShader, own = /vec2 glassP\(vec3 dir\) \{([^}]*)\}/.exec(src);
    if (!own) { assert.ok(!/glassP/.test(src)); continue; }
    assert.ok(/facing\(dir, uGlass\.x\)/.test(own[1]) && !/uSun|uMove/.test(own[1]), own[1]);
    assert.ok(!/glassP\((q|bq)\)/.test(src), 'and is asked by the direction, not by a place on the sun\'s plane');
  }
});

test('Solines: what dims lines before the logo asks whether the logo is seen: never on the water, never where the giant wave stands before it', function () {
  const s = fresh();
  const seen1 = (): (t: number, e: number) => number => shaderFn('skySeen', ['t', 'e'], { uGiant: s.u.uGiant.value, uEye: s.u.uEye.value }) as (t: number, e: number) => number;
  let looked = 0;
  play(s, [['drop', 4], ['peak', 4], ['build', 64]], function (f) {
    if (f.story.chapter !== 'build' || f.story.p < 0.62 || f.audio.beatPhase > 0.04) return;
    const sky = seen1(), sun = s.u.uSun.value;
    for (let x = -0.9; x <= 0.91; x += 0.3) for (const y of [-0.18, 0, 0.18]) { looked++; const v = sky(x * sun.w, sun.x + y * sun.w); assert.ok(v < 0.05, 'p ' + f.story.p.toFixed(2) + ': the word\'s box at ' + x.toFixed(1) + ', ' + y + ' is called sky: ' + v.toFixed(2)); }
    assert.ok(sky(0, 1.6) > 0.99, 'high over the crest is sky');
  }, { drops: 1 });
  assert.ok(looked > 200, 'looked at ' + looked);
  play(s, [['drop', 6]], () => { /* */ });
  assert.ok(seen1()(0.5, s.u.uSun.value.x) > 0.99, 'at the drop the word stands in the open sky');
  // and every line says how much it is in the air: those on the water never stand before the sky
  const lines = new Solines().materials().filter((m) => /void look\(float u, vec3 p\)/.test(m.vertexShader));
  assert.equal(lines.length, 5, 'the lines, their mirror, the track, the arches, the sparks');
  for (const m of lines) { assert.ok(/gAir = /.test(m.vertexShader), 'says how much it is in the air'); assert.ok(/clearOf\(gl_FragCoord\.xy, vAir\)/.test(m.fragmentShader)); }
  for (const m of new Solines().materials()) assert.ok(!/clearOf\(gl_FragCoord\.xy\)/.test(m.fragmentShader), 'no mask without the question');
});

test('Solines shaders: no shader reads the story\'s own uniforms: they snap on a change of chapter, the scene\'s numbers glide', function () {
  for (const m of new Solines().materials()) for (const src of [m.vertexShader, m.fragmentShader]) {
    const own = src.slice(src.indexOf('precision highp float;'));
    assert.deepEqual(own.match(/\bu(Chapter|ChapterP|Build|ToDrop|Drops|Vocal)\b/g) || [], []);
  }
});

test('Solines shaders: no share of the scene\'s state is cut at a threshold: what cross-fades does so everywhere', function () {
  for (const m of new Solines().materials()) for (const src of [m.vertexShader, m.fragmentShader]) {
    const own = src.slice(src.indexOf('precision highp float;')).replace(/\/\/[^\n]*/g, '');
    assert.deepEqual(own.match(/(?<!smooth)step\([\d.]+, u(?:Sun|Glass|Air|Rail|Line|Crest)\b[^)]*\)/g) || [], []);
  }
});

test('Solines: in the intro a line once lit stays lit as we travel, and none comes on in one frame', function () {
  const s = fresh();
  const lit = new Map<string, number>();
  let worst = 0, on = 0;
  const litAt = shaderFn('litAt', ['order', 'count'], {}) as (order: number, count: number) => number;
  play(s, [['intro', 16], ['groove', 1], ['outro', 1], ['intro', 64]], function (f, beat) {
    if (f.story.entered) lit.clear();
    if (f.story.chapter !== 'intro' || f.story.beatsIn < 5) return;       // (into a second intro the lines go out first)
    const e = s.u.uEye.value, count = s.u.uLine.value.z;
    const order = shaderFn('orderOf', ['n', 'k', 'rnd'], { uEye: e, uFirst: s.u.uFirst.value }) as (n: number, k: number, rnd: number) => number;
    for (let n = 1; n < 40; n++) for (const k of [0, 2, 4]) {
      const v = litAt(order(n, k, 0.5), count), id = (e.w + n) + ':' + k, was = lit.get(id);
      if (was !== undefined) { worst = Math.max(worst, Math.abs(v - was)); assert.ok(v > was - 1e-6, 'bundle ' + id + ' goes out again at beat ' + beat.toFixed(2)); }
      lit.set(id, v);
      if (v > 0.99) on++;
    }
  });
  assert.ok(s.u.uEye.value.w >= 5, 'we travelled: ' + s.u.uEye.value.w);
  assert.ok(on > 1000 && worst < 0.2, 'the largest step in a frame is ' + worst.toFixed(2));
});

test('Solines: whatever came before and however long the intro is, a line of light is always seen on its water', function () {
  const litAt = shaderFn('litAt', ['order', 'count'], {}) as (order: number, count: number) => number;
  for (const from of CHAPTERS) for (const beats of from === 'peak' || from === 'intro' ? [8, 16, 64, 256] : [8, 32]) {
    if (from === 'intro' && beats !== 64 && beats !== 256) continue;
    const s = fresh();
    let darkest = 1, where = 0, frame = 0;
    play(s, from === 'intro' ? [['intro', beats]] : [[from, 6.4], ['intro', beats]], function (f) {
      if (f.story.chapter !== 'intro' || frame++ % 12) return;
      const e = s.u.uEye.value, line = s.u.uLine.value;
      const order = shaderFn('orderOf', ['n', 'k', 'rnd'], { uEye: e, uFirst: s.u.uFirst.value }) as (n: number, k: number, rnd: number) => number;
      let best = 0;
      for (let n = 1; n < 24; n++) {
        const d = n * 3.2 - e.z, x = Math.min(1, Math.max(0, (d - 0.8) / 2.6)), near = x * x * (3 - 2 * x);   // as the shader shows it: not under us, not lost in the haze
        for (const k of [0, 1, 2, 3, 4]) best = Math.max(best, litAt(order(n, k, 0.9), line.z) * near * Math.exp(-d * 0.021));
      }
      best *= Math.min(1, line.x);
      if (best < darkest) { darkest = best; where = f.story.beatsIn; }
    });
    assert.ok(darkest > 0.3, from + ' into an intro of ' + beats + ' beats: at beat ' + where.toFixed(1) + ' the brightest line is ' + darkest.toFixed(2));
  }
});

test('Solines: a scene that comes in again counts its intro\'s first line anew, and a cue from the drop to the intro inside its entrance does not dim it', function () {
  const s = fresh();
  play(s, [['groove', 9], ['intro', 9], ['groove', 2]], () => { /* */ });
  const f = fresh();
  at1(s, 90000, { chapter: 'groove' }); at1(f, 90000, { chapter: 'groove' });
  assert.equal(s.u.uFirst.value, f.u.uFirst.value);
  const c = fresh();
  for (let i = 0; i < 200; i++) {
    const beat = i * BPM / 3600, drop = beat < 2;
    at1(c, i, { chapter: drop ? 'drop' : 'intro', p: 0, beatsIn: drop ? beat : beat - 2, drops: 1 }, { onDrop: i === 0 }, { own: true, moment: 'phrase', moveBeats: 8, arrive: Math.min(1, beat / 8) });
    assert.equal(mv2(c).z, 0, 'beat ' + beat.toFixed(2) + ': the light gone from the sea');
  }
});

test('Solines: the drop\'s first frame is the drop, whole, also when the engine sets its beat clock back on it', function () {
  const s = fresh();
  const n = Math.round(20 * 3600 / BPM);
  for (let i = 0; i < n; i++) at1(s, i, { chapter: 'build', p: 0.9 * i / n, beatsIn: i * BPM / 3600 });
  const f = tick(BPM, n, { story: Object.assign({}, STORY_AT_REST, { chapter: 'drop' as Chapter, p: 0, beatsIn: 0, drops: 1, entered: true, from: 'build' as Chapter }) });
  f.audio.beatPos = Math.floor(f.audio.beatPos - 0.3); f.audio.beatPhase = 0; f.audio.beatIndex = 0; f.audio.onDrop = true;
  s.update(f);
  const u = s.u;
  assert.ok(u.uLens.value.z > 2.5, 'the bang');
  assert.ok(u.uSun.value.z === 1 && u.uSun.value.w > 0.9 && u.uGiant.value.x === 0 && u.uRide.value.z === 1 && u.uGlass.value.z === 0, 'and the word, the ride, no wave: word ' + u.uSun.value.z + ', wave ' + u.uGiant.value.x.toFixed(1));
});

test('Solines: on the drop the sun is the logo inside half a beat, whatever came before', function () {
  for (const a of CHAPTERS) {
    if (a === 'drop') continue;
    const s = fresh();
    play(s, [[a, 4], ['drop', 0.5]], () => { /* */ });
    assert.ok(s.u.uSun.value.z > 0.99 && s.u.uSun.value.w > 0.9 && s.u.uGlass.value.z < 0.01 && s.u.uRide.value.z > 0.99, 'from ' + a);
  }
});

test('Solines: the light draws in for the last beat before a drop the decks know of, and only then', function () {
  const light = (toDrop: number | null, chapter: Chapter = 'build'): number => {
    const s = fresh();
    play(s, [[chapter, 4, 0.9]], () => { /* */ }, { toDrop });
    return s.u.uLine.value.x;
  };
  assert.ok(light(0.05) < 0.4 * light(3), 'just before it');
  assert.equal(light(1.5), light(null), 'not two beats before, and not when nobody knows');
  assert.equal(light(0.05, 'groove'), light(null, 'groove'), 'in a build only');
});

test('Solines: a voice makes the northern lights swell, softly', function () {
  const quiet = fresh(), sung = fresh();
  let step = 0, last = 0;
  play(quiet, [['breakdown', 12]], () => { /* */ });
  play(sung, [['breakdown', 12]], function () { if (last) step = Math.max(step, sung.u.uAir.value.y - last); last = sung.u.uAir.value.y; }, { vocal: 1 });
  assert.ok(sung.u.uAir.value.y > quiet.u.uAir.value.y * 1.3 && sung.u.uAir.value.z > quiet.u.uAir.value.z * 1.15);
  assert.ok(step > 0 && step < 0.05, 'no flash as it begins');
});

test('Solines: waves and ride keep the music\'s time: a crest under us on every bar, an arch over us on every bar', function () {
  const s = fresh();
  let bars = 0;
  play(s, [['groove', 40], ['drop', 16], ['peak', 24]], function (f, beat) {
    if (beat < 4) return;
    const pos = f.audio.beatIndex + f.audio.beatPhase;
    const wrap = (x: number, n: number): number => { const m = ((x % n) + n) % n; return Math.min(m, n - m); };
    assert.ok(wrap(s.u.uSwp.value.x / (2 * Math.PI) * 4 - pos, 4) < 1e-6, 'the swell is on the bar');
    // the ride runs ahead by the kick's push, never by more than half a beat, and stands on the beat as the beat comes
    assert.ok(wrap(s.u.uRide.value.x - pos, 4) < 0.5, 'the ride is with the bar');
    if (f.audio.beatPhase < 1e-9 || f.audio.onBeat && f.audio.beatPhase < 0.02) { bars++; assert.ok(wrap(s.u.uRide.value.x - pos, 4) < 0.03, 'and on the beat'); }
  });
  assert.ok(bars > 20, 'heard beats: ' + bars);
});

/** One frame of a story given whole, at frame i of the clock. */
function at1(s: Solines, i: number, story: Partial<Story>, sound: Partial<Frame['audio']> = {}, change: Partial<Frame> = {}): Frame {
  const f = tick(BPM, i, Object.assign({ story: Object.assign({}, STORY_AT_REST, story) }, change));
  Object.assign(f.audio, heard(story.chapter || 'groove', story.p || 0), sound);
  s.update(f);
  return f;
}

test('Solines: the drop\'s bang is its own, one hit, gone inside a beat and a half, and never without a drop', function () {
  assert.equal(new Solines().story.drop, 'own', 'the page adds no flash');
  const s = fresh();
  const light: number[] = [];
  play(s, [['build', 8], ['drop', 8], ['peak', 8]], function (f, beat) { if (beat >= 8) light.push(s.u.uLens.value.z); else assert.ok(s.u.uLens.value.z < 1e-3, 'before it'); });
  assert.ok(light[0] > 2, 'on the first frame: ' + light[0]);
  for (let i = 1; i < light.length; i++) assert.ok(light[i] <= light[i - 1] + 1e-9, 'it only fades: one hit');
  assert.ok(light[Math.round(1.5 * 3600 / BPM)] < 0.01, 'gone after a beat and a half');
  const g = fresh();
  play(g, [['breakdown', 4], ['peak', 6]], () => assert.ok(g.u.uLens.value.z < 1e-3 && g.u.uSpark.value.w === 0, 'a peak with no drop behind it has no bang'));
});

test('Solines: a drop that comes again starts at the top; a loop inside the drop rides on; a clock set back in the peak brings no second hill', function () {
  const s = fresh();
  play(s, [['groove', 2], ['drop', 12]], () => { /* */ });
  assert.ok(s.u.uRide.value.y > 11, 'twelve beats after the drop');
  const next = Math.round(14 * 3600 / BPM);
  at1(s, next, { chapter: 'drop', p: 0.5, beatsIn: 8, drops: 1 });
  assert.ok(s.u.uRide.value.y > 11, 'a loop of four beats: no way back up the hill');
  at1(s, next + 1, { chapter: 'drop', p: 0, beatsIn: 0, drops: 2 }, { onDrop: true });
  assert.ok(s.u.uRide.value.y < 1, 'a drop: at the top again: ' + s.u.uRide.value.y);
  const p = fresh();
  play(p, [['drop', 16], ['peak', 8]], () => { /* */ });
  const f = tick(BPM, Math.round(24 * 3600 / BPM), { story: Object.assign({}, STORY_AT_REST, { chapter: 'peak' as Chapter, p: 0.1, beatsIn: 8, drops: 1 }) });
  f.audio.beatPos -= 300;
  p.update(f);
  assert.ok(p.u.uRide.value.y > 8, 'no second hill in the peak: ' + p.u.uRide.value.y);
});

test('Solines: the DJ loops the last beats of the build: the wave does not sink back, nothing jumps, and nothing piles up', function () {
  for (const [len, loop] of [[32, 1], [32, 2], [32, 4], [8, 2]]) {
    const s = fresh();
    let i = 0, crest = 1e9, giant = 0, last: number[] | null = null, way = -1, worst = 0;
    const step = (inn: number): void => {
      at1(s, i++, { chapter: 'build', p: Math.min(1, inn / len), beatsIn: inn, beatsLeft: len - inn, toDrop: len - inn });
      const u = s.u, now = seen(s);
      if (i > 60) {
        assert.ok(u.uGiant.value.y <= crest + 1e-6 && u.uGiant.value.x >= giant - 1e-6, len + ' beats, loop of ' + loop + ': the wave sank back at ' + inn.toFixed(2));
        now.forEach(function (x, k) { worst = Math.max(worst, Math.abs(x - last![k])); });
        const d = (((u.uWay.value - way) % 3200) + 3200) % 3200;
        assert.ok(d < 40, 'the water runs on, never back: ' + d);
      }
      crest = u.uGiant.value.y; giant = u.uGiant.value.x; last = now; way = u.uWay.value;
      assert.deepEqual(badUniforms(s), []);
    };
    const per = BPM / 3600;
    for (let b = 0; b < len; b += per) step(b);
    for (let r = 0; r < 8; r++) for (let b = len - loop; b < len; b += per) step(b);
    assert.ok(worst < 0.12, len + ' beats, loop of ' + loop + ': the largest step in a frame is ' + worst.toFixed(3));
    assert.ok(s.u.uGiant.value.x > 20 && s.camera.position.y < 45, 'still at the top of the climb');
  }
});

test('Solines: the way through the breakdown: of 8 beats or of 240, with the DJ looping in it, it only goes on, never jumps, and hands over to the build', function () {
  for (const drops of [0, 1]) for (const [len, loop] of [[8, 0], [8, 2], [32, 4], [160, 8], [240, 0]]) {
    const s = fresh(), name = len + ' beats, loop of ' + loop, per = BPM / 3600;
    let i = 0, there = 0, reach = 1e9, logo = 0, last: number[] | null = null, worst = 0;
    const step = (chapter: Chapter, inn: number, of: number): void => {
      at1(s, i++, { chapter, p: Math.min(1, inn / of), beatsIn: inn, beatsLeft: of - inn, drops }, heard(chapter, inn / of));
      const u = s.u, now = seen(s);
      if (last) now.forEach(function (x, k) { worst = Math.max(worst, Math.abs(x - last![k])); });
      last = now;
      assert.deepEqual(badUniforms(s), [], name);
      if (chapter !== 'breakdown') return;
      const high = drops ? u.uSun.value.x : u.uGlass.value.x;
      if ((there += per) > 12) assert.ok(u.uReach.value <= reach + 1e-6 && high >= logo - 1e-3, name + ': the way back at ' + inn.toFixed(2));
      reach = u.uReach.value; logo = high;
    };
    for (let b = 0; b < 20; b += per) step('groove', b, 20);
    const mid = 0.62 * len;                                              // (where the lights and the logo are on their way)
    for (let b = 0; b < mid; b += per) step('breakdown', b, len);
    for (let r = 0; r < 8 && loop; r++) for (let b = mid - loop; b < mid; b += per) step('breakdown', b, len);
    for (let b = mid; b < len; b += per) step('breakdown', b, len);
    if (len > 8 || loop) assert.ok(logo > 0.45 && s.camera.rotation.x > 0.4 && s.u.uReach.value < 4, name + ': it arrives in the crown: ' + logo.toFixed(2));
    for (let b = 0; b < 16; b += per) step('build', b, 32);
    assert.ok(worst < 0.09, name + (drops ? ', the second time' : '') + ': the largest step in a frame is ' + worst.toFixed(3));
    assert.ok(s.u.uAir.value.x === 0 && s.camera.rotation.x < 0.3, name + ': and in the build the lines are the sea again');
  }
});

test('Solines: a deck that jumps far back in the build goes back down', function () {
  const s = fresh();
  play(s, [['build', 60, 0.95]], () => { /* */ });
  assert.ok(s.u.uGiant.value.x > 18);
  for (let i = 0; i < 400; i++) at1(s, Math.round(60 * 3600 / BPM) + i, { chapter: 'build', p: 0.1, beatsIn: 6 });
  assert.ok(s.u.uGiant.value.x < 1, 'at 10% there is no giant wave: ' + s.u.uGiant.value.x);
});

test('Solines: looped beats make the count of the bars run back: waves and ride still only run forward', function () {
  const s = fresh();
  play(s, [['drop', 16], ['peak', 4]], () => { /* */ });
  let ride = s.u.uRide.value.x, i = Math.round(20 * 3600 / BPM), slowest = 1e9, fastest = -1e9;
  at1(s, i++, { chapter: 'peak', p: 0.1, beatsIn: 4, drops: 1 });
  ride = s.u.uRide.value.x;
  for (let k = 0; k < 3000; k++, i++) {
    const back = 3 * Math.floor(k / 77);                                 // every two beats the count jumps three back
    const f = tick(BPM, i, { story: Object.assign({}, STORY_AT_REST, { chapter: 'peak' as Chapter, p: 0.2, beatsIn: 20, drops: 1 }) });
    f.audio.beatIndex -= back;
    s.update(f);
    const d = ((s.u.uRide.value.x - ride + 32) % 64 + 64) % 64 - 32;
    slowest = Math.min(slowest, d); fastest = Math.max(fastest, d);
    ride = s.u.uRide.value.x;
  }
  assert.ok(slowest > 0, 'the ride never runs back: ' + slowest);
  assert.ok(fastest < 0.2, 'and never leaps: ' + fastest);
});

test('Solines: the phrase and the bar are counted from the drop, wherever in the old phrase it came', function () {
  const s = fresh();
  play(s, [['groove', 7]], () => { /* */ });
  for (let k = 0; k < 90; k++) {
    const f = tick(BPM, 300 + k, { story: Object.assign({}, STORY_AT_REST, { chapter: 'drop' as Chapter, p: k / 411, beatsIn: k * BPM / 3600, drops: 1 }) });
    const first = Math.floor(tick(BPM, 300).audio.beatPos);              // the engine sets its count to the drop's beat
    f.audio.beatIndex = Math.floor(f.audio.beatPos) - first;
    f.audio.onDrop = k === 0;
    s.update(f);
    const count = f.audio.beatIndex + f.audio.beatPhase, off = ((s.u.uRide.value.x - count) % 16 + 24) % 16 - 8;
    assert.ok(Math.abs(off) < 0.5, 'the ride at ' + count.toFixed(2) + ' beats of the new phrase: off by ' + off.toFixed(2));
  }
});

test('Solines: a scene the director comes back to without entering it shows what a fresh one shows', function () {
  for (const was of CHAPTERS) for (const c of CHAPTERS) {
    const back = fresh(), first = fresh();
    play(back, [[was, 6], ['peak', 3]], () => { /* */ });
    const story = { chapter: c, p: 0.4, beatsIn: 9, drops: 1, entered: false };
    at1(back, 9000, story); at1(first, 9000, story);
    assert.deepEqual(snap(back), snap(first), was + ', away, then ' + c);
    at1(back, 9001, story); at1(first, 9001, story);
    assert.deepEqual(snap(back), snap(first), 'and its next frame');
  }
});

test('Solines: no clock that wraps is seen to: every chapter over three laps of its own clock, frame by frame', function () {
  for (const c of CHAPTERS) {
    const s = fresh();
    let one: number[] | null = null, two: number[] | null = null, worst = 0, where = 0, which = 0;
    for (let i = 0; i < 200 * 3600 / BPM; i++) { // (one view held, without the kick and its push: those changes are meant)
      const beat = i * BPM / 3600;
      at1(s, i, { chapter: c, p: 0.5, beatsIn: beat, drops: 1 }, { kick: 0, beat: 0, intensity: 0 }, { variant: 1 });
      const now = seen(s);
      if (one && two && beat > 14) now.forEach(function (x, k) { const d = Math.abs(x - 2 * one![k] + two![k]); if (d > worst) { worst = d; where = beat; which = k; } });
      two = one; one = now;
    }
    assert.ok(worst < 0.006, c + ': a jolt of ' + worst.toFixed(4) + ' in number ' + which + ' at beat ' + where.toFixed(2));
  }
});

test('Solines: the numbers of every chapter repeat on their 64 beats', function () {
  for (const c of CHAPTERS) for (let pos = 0; pos < 64; pos += 3.3) for (const p of [0, 0.5, 1]) {
    const a = chapterLook(c, { p, since: 20, pos, drops: 1, view: 1 }), b = chapterLook(c, { p, since: 20, pos: pos + 64, drops: 1, view: 1 });
    for (const k of Object.keys(a) as Array<keyof typeof a>) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, c + ': ' + k + ' at ' + pos);
  }
});

test('Solines shaders: what runs on a wrapped clock repeats on it (the ride\'s 64 beats, the 1000 bundles of the water)', function () {
  let beats = 0, laps = 0;
  for (const m of new Solines().materials()) for (const src of [m.vertexShader, m.fragmentShader]) {
    const text = src.replace(/\/\/[^\n]*/g, '');
    for (const r of text.matchAll(/\bs \* TAU \/ ([^;,)]+)/g)) { beats++; assert.ok(/^\d+\.0/.test(r[1]) && 64 % parseFloat(r[1]) === 0, 'a period of ' + r[1] + ' beats'); }
    assert.ok(!/uRide\.x\)? \* (?!2\.0|0\.5|TAU|RIDE)/.test(text), 'the ride\'s beat times a bare number');
    for (const r of text.matchAll(/\bw \* vec2\(([\d.]+), ([\d.]+)\)/g)) { laps++; const n = parseFloat(r[2]) * 3200; assert.ok(Math.abs(n - Math.round(n)) < 1e-6, 'noise at ' + r[2] + ' a unit: ' + n + ' laps'); }
    for (const r of text.matchAll(/\bwaves\(w, vec2\((-?[\d.]+), (-?[\d.]+)\)/g)) for (const k of [r[1], r[2]]) { laps++; const n = parseFloat(k) * 3200; assert.ok(Math.abs(n - Math.round(n)) < 1e-6, 'a tile of waves at ' + k + ' a unit: ' + n + ' laps'); }
    for (const r of text.matchAll(/mod\([^;]*?- uWay([^,]*), ([\d.]+)\)/g)) { laps++; assert.ok(r[1].trim() === '' && 3200 % parseFloat(r[2]) === 0, 'a box of ' + r[2] + r[1]); }
  }
  assert.ok(beats > 5 && laps > 12, 'found them: ' + beats + ', ' + laps);
});

test('Solines: a new count of the bars is followed softly, and a jump of the beat clock is no travel', function () {
  const s = fresh();
  let i = 0;
  const run = (n: number, shift: number, index: number): number => {
    let worst = 0, last = s.u.uSwp.value.x, way = s.u.uWay.value;
    for (let k = 0; k < n; k++, i++) {
      const f = tick(BPM, i);
      f.audio.beatPos += shift; f.audio.beatIndex += index;
      s.update(f);
      const turn = Math.abs(Math.atan2(Math.sin(s.u.uSwp.value.x - last), Math.cos(s.u.uSwp.value.x - last)));
      if (k > 0 || shift === 0) worst = Math.max(worst, i > 1 ? turn : 0);
      if (i > 1) assert.ok(Math.abs(s.u.uWay.value - way) < 8, 'the way over the water steps ' + (s.u.uWay.value - way));
      last = s.u.uSwp.value.x; way = s.u.uWay.value;
    }
    return worst;
  };
  run(120, 0, 0);
  assert.ok(run(240, 0, 2) < 0.2, 'half a bar off: the swell glides there');
  run(10, 500, 502);
  assert.deepEqual(badUniforms(s), []);
});

// ---- the Sun's time-lapse, and the wind's waves ----

/** What a place on the Sun shows whose light at step i of the time-lapse is `light(i)`. */
function sunShows(s: Solines, light: (i: number) => number): number {
  const all = (s as unknown as { sun: THREE.Texture[] }).sun, w = s.u.uSunW.value as THREE.Vector3;
  const at = [s.u.uSunA.value, s.u.uSunB.value, s.u.uSunC.value].map(function (t) { const i = all.indexOf(t as THREE.Texture); assert.ok(i >= 0, 'a step of the time-lapse'); return light(i); });
  assert.ok(Math.abs(w.x + w.y + w.z - 1) < 1e-9 && Math.min(w.x, w.y, w.z) >= 0, 'shares of one picture: ' + w.toArray());
  return at[0] * w.x + at[1] * w.y + at[2] * w.z;
}

test('Solines: the Sun\'s time-lapse runs on with the music and never jumps, over the end of its loop too', function () {
  for (const chapter of ['groove', 'outro'] as Chapter[]) {
    const s = fresh(), n = (s as unknown as { sun: THREE.Texture[] }).sun.length;
    // two places whose light goes up and down once in the loop, a quarter of it apart: together they tell how far it has come
    let way = 0, was = 0, most = 0, least = 9;
    for (let i = 0; i < 60 * 60; i++) {
      s.update(tick(140, i, { story: Object.assign({}, STORY_AT_REST, { chapter, p: 0.5, beatsIn: 20 + i * 140 / 3600 }) }));
      const at = Math.atan2(sunShows(s, function (k) { return Math.sin(k / n * 2 * Math.PI); }), sunShows(s, function (k) { return Math.cos(k / n * 2 * Math.PI); }));
      const step = Math.atan2(Math.sin(at - was), Math.cos(at - was)) / (2 * Math.PI) * n;
      if (i > 0) { way += step; most = Math.max(most, step); least = Math.min(least, step); }
      was = at;
    }
    assert.ok(least >= -1e-6 && most < 0.12, chapter + ': steps of the time-lapse in a frame: ' + least + ' to ' + most);
    assert.ok(Math.abs(way / n - 140 / 64) < 0.05, chapter + ': a loop lasts 64 beats: ' + way / n + ' loops in a minute at 140');
  }
});

test('Solines: the Sun\'s pictures hold the part of the sky that the shader reads from them, and every one is as large', function () {
  const files = fs.readdirSync('live/solines').filter(function (f) { return f.endsWith('.webp'); });
  assert.equal(files.length, 48);
  const box = /vec2\(\(p\.x \+ ([\d.]+)\) \/ ([\d.]+), \(([\d.]+) - p\.y\) \/ ([\d.]+)\)/.exec(SHADERS[1])!.slice(1).map(Number);
  assert.ok(Math.abs(box[0] * 2 - box[1]) < 1e-9, 'the Sun is in the middle');
  for (const f of files) {
    const b = fs.readFileSync('live/solines/' + f);                         // the size stands in the head of a WebP's picture
    assert.equal(b.toString('latin1', 8, 16), 'WEBPVP8 ', f);
    const w = b.readUInt16LE(26) & 0x3fff, h = b.readUInt16LE(28) & 0x3fff;
    assert.ok(w === 2340 && Math.abs(w / h - box[1] / box[3]) < 2e-3, f + ' is ' + w + ' x ' + h);
  }
});

test('Solines: the tile of wind waves is level, one steep on average, the slopes of one surface, and knows their squares', function () {
  const t = fresh().u.uWind.value as THREE.DataTexture, d = t.image.data as unknown as Uint16Array, n = t.image.width, half = THREE.DataUtils.fromHalfFloat;
  let x = 0, y = 0, both = 0, seam = 0, inside = 0;
  for (let i = 0; i < n * n; i++) {
    const a = half(d[i * 4]), b = half(d[i * 4 + 1]);
    x += a; y += b; both += a * a + b * b;
    if (i % 97 === 0) assert.ok(Math.abs(half(d[i * 4 + 2]) - a * a) < 0.01 + a * a * 0.01 && Math.abs(half(d[i * 4 + 3]) - b * b) < 0.01 + b * b * 0.01, 'the squares at ' + i);
  }
  for (let j = 0; j < n; j++) { seam += Math.abs(half(d[j * n * 4]) - half(d[(j * n + n - 1) * 4])); inside += Math.abs(half(d[(j * n + 200) * 4]) - half(d[(j * n + 199) * 4])); }
  assert.ok(Math.abs(x) / (n * n) < 1e-3 && Math.abs(y) / (n * n) < 1e-3, 'it does not lean');
  assert.ok(Math.abs(both / (n * n) - 1) < 0.01, 'its slopes: ' + both / (n * n));
  // of one surface: how the slope to the side changes ahead is how the slope ahead changes to the side
  let ab = 0, aa = 0, bb = 0;
  for (let j = 1; j < n - 1; j += 3) for (let i = 1; i < n - 1; i += 3) {
    const k = j * n + i, a = half(d[(k + n) * 4]) - half(d[(k - n) * 4]), b = half(d[(k + 1) * 4 + 1]) - half(d[(k - 1) * 4 + 1]);
    ab += a * b; aa += a * a; bb += b * b;
  }
  assert.ok(ab / Math.sqrt(aa * bb) > 0.98, 'a surface: ' + ab / Math.sqrt(aa * bb));
  assert.ok(seam < inside * 1.5, 'no seam where it repeats: ' + seam + ' against ' + inside);
});

// ---- the fire on the word (fire.ts) ----

/** How the fire is told to burn in a frame, and whether it is drawn. */
function burns(s: Solines): { tall: number; on: boolean; b: Burning } {
  const seen: Array<{ tall: number; on: boolean; b: Burning }> = [];
  (s as unknown as { fire: { draw(b: Burning, on: boolean): void } }).fire.draw = function (b, on) { seen.push({ tall: b.tall, on, b }); };
  return new Proxy({} as { tall: number; on: boolean; b: Burning }, { get: function (_, k) { return (seen[seen.length - 1] as unknown as Record<string, unknown>)[k as string]; } });
}
/** The highest place a flame can reach, in halves of the word from its middle: the top edge, and the tallest flame's frame on it. */
const reach = function (tall: number): number { return 0.2 + 0.925 * tall * 1.05 * 1.3; };

test('Solines: the word burns when it is there and not before, and no flame grows past the fire\'s own picture', function () {
  const s = fresh(), f = burns(s);
  let i = 0, most = 0;
  const play = function (chapter: Chapter, drops: number, n: number): void {
    for (let k = 0; k < n; k++, i++) s.update(tick(146, i, { story: Object.assign({}, STORY_AT_REST, { chapter, drops, p: k / n, beatsIn: k * 146 / 3600, entered: k === 0 }) }));
  };
  play('groove', 0, 200);
  assert.ok(!f.on && s.u.uBurn.value === 0, 'the groove has no burning word');
  play('drop', 1, 1);
  assert.ok(f.on && f.tall > 0.24, 'on the drop\'s first frame it burns, high: ' + f.tall);
  for (const [c, d] of [['drop', 1], ['peak', 1], ['breakdown', 1], ['drop', 2], ['peak', 2]] as Array<[Chapter, number]>) for (let k = 0; k < 4; k++) { play(c, d, 100); assert.ok(f.on && f.tall > 0 && Number.isFinite(f.b.t), c); most = Math.max(most, f.tall); }
  assert.ok(most <= 0.45, 'no tip is cut: ' + most);
  play('outro', 2, 900);
  assert.ok(!f.on && s.u.uBurn.value === 0, 'and in the outro it is out');
  // when nothing burns the fire is not drawn, and its last picture stays: the shader may look at it by the fire's share only
  const sky = SHADERS.filter(function (x) { return x.includes('float fireAt('); });
  assert.equal(sky.length, 1);
  assert.deepEqual((sky[0].match(/ = fireAt\([^;]*;/g) || []).map(function (x) { return x.includes(') * uBurn *'); }), [true], 'it is read once, by its share');
});

test('Solines: the giant wave puts the fire out before it hides the word, the drop lights it again, and no flame shows over the horizon once the word has set', function () {
  const s = fresh(), f = burns(s);
  let i = 0, was = 1, out = 0;
  const step = function (chapter: Chapter, drops: number, p: number, beatsIn: number, entered: boolean): number {
    s.update(tick(146, i++, { story: Object.assign({}, STORY_AT_REST, { chapter, drops, p, beatsIn, entered }) }));
    return s.u.uBurn.value;
  };
  for (let k = 0; k < 400; k++) step('breakdown', 1, k / 400, k * 146 / 3600, k === 0);
  assert.ok(f.on && s.u.uBurn.value === 1, 'the ember of the breakdown burns');
  for (let k = 0, n = 32 * 25; k < n; k++) {
    const now = step('build', 1, k / n, k * 146 / 3600, k === 0);
    assert.ok(now <= was + 1e-9 && was - now < 0.05, 'it goes out, and not in a step: ' + was + ' to ' + now);
    was = now;
    if (k / n > 0.5) { out++; assert.ok(now === 0 && !f.on, 'out at ' + (k / n).toFixed(2)); }
  }
  assert.ok(out > 300);
  assert.ok(step('drop', 2, 0, 0, true) === 1 && f.on, 'on the drop\'s first frame it burns whole');
  const t = fresh(), h = burns(t), peak = Object.assign({}, STORY_AT_REST, { chapter: 'peak', drops: 1, p: 0.5, beatsIn: 40 });
  for (let i = 0; i < 300; i++) t.update(tick(146, i, { story: peak, exit: i < 200 ? 0 : Math.min(1, (i - 200) / 90), own: i >= 200, moment: 'break', moveBeats: 8 }));
  assert.ok(t.u.uBurn.value === 0 && mv2(t).y === 1 && t.u.uSun.value.x - mv2(t).x + t.u.uSun.value.w * reach(h.tall) < 0, 'the last flame is under the horizon');
});

test('Solines: the page is told of the fire\'s own pass, so a shader of it that would not run is named as the page opens', function () {
  const s = new Solines(), all = s.passScenes();
  let n = 0;
  all.forEach(function (o) { o.traverse(function (m) { if ((m as THREE.Mesh).material) n++; }); });
  assert.equal(n, 2, 'its two sheets of flames');
});
