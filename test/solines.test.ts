// The Solines scene: update() keeps every uniform finite whatever the frame holds, and its own exit and entrance
// (moves: the sunset and the sunrise over its sea; transitions-interface.md) can run backwards, begin and end
// without a pop, and stay finite and bounded at any tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FRONT_HOME, Solines, SUN_UNDER, moveUniforms } from '../src/visualizer/scenes/solines';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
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

/** Every number of every uniform, in a stable order: two scenes in the same state give the same list. */
function snap(m: THREE.ShaderMaterial): number[] {
  const out: number[] = [];
  for (const k of Object.keys(m.uniforms).sort()) {
    const v = m.uniforms[k].value as unknown;
    if (typeof v === 'number') out.push(v);
    else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4) out.push(...v.toArray());
    else if (v instanceof THREE.Color) out.push(v.r, v.g, v.b);
    else if (v instanceof Float32Array) out.push(...Array.from(v));
  }
  return out;
}

function badUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
      : v instanceof THREE.Color ? [v.r, v.g, v.b]
      : v instanceof Float32Array ? Array.from(v)
      : [];
    if (nums.some((n) => !Number.isFinite(n))) bad.push(k);
  }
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
    variant: Math.floor((beatPos - 37.3) / 16) }, AT_REST, change) as Frame;
}

function mv(s: Solines): THREE.Vector4 { return s.material.uniforms.uMove.value as THREE.Vector4; }
function mv2(s: Solines): THREE.Vector4 { return s.material.uniforms.uMove2.value as THREE.Vector4; }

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
      assert.deepEqual(badUniforms(s.material), [], 'frame ' + i);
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
  assert.deepEqual(snap(set.material), snap(rest.material), 'a shared hand-over running over it: its usual picture');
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
      if (m !== 'drop') assert.deepEqual(snap(out.material), snap(rest.material), m + ': exit 0, frame ' + i);
      assert.deepEqual(snap(into.material), snap(rest.material), m + ': arrive 1, frame ' + i);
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
      seen.push(snap(moved.material));
      if (i >= up + down) assert.deepEqual(snap(moved.material), snap(never.material), 'back at rest, frame ' + (i - up - down));
    }
    // the same frame and the same value, reached without the way up and back: the same picture
    for (let k = 1; k < up + down; k += 5) {
      const direct = fresh();
      for (let i = 0; i < k; i++) direct.update(tick(bpm, i));
      direct.update(tick(bpm, k, fields(k)));
      assert.deepEqual(snap(direct.material), seen[k], 'frame ' + k + ' (value ' + v(k).toFixed(3) + ')');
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
        assert.deepEqual(badUniforms(s.material), [], 'frame ' + i);
        const a = mv(s), b = mv2(s);
        const lift = (s.material.uniforms.uLook2.value as THREE.Vector4).y;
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

test('Solines shader: every smoothstep with literal edges has them in order (reversed edges are undefined in GLSL)', function () {
  const src = new Solines().material.fragmentShader;
  const re = /smoothstep\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(src))) {
    n++;
    assert.ok(parseFloat(m[1]) < parseFloat(m[2]), 'smoothstep(' + m[1] + ', ' + m[2] + ', ...)');
  }
  assert.ok(n > 10, 'found the smoothsteps');
});
