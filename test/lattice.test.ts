// The Lattice scene: update() never throws and keeps every uniform finite,
// whatever the frame holds; the journey's wrap never shows; the shader
// asks GLSL for nothing it leaves undefined (smoothstep with its edges reversed);
// and its own exit and entrance (moves) can run backwards, begin and end without
// a pop, and stay finite and bounded at any tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lattice } from '../src/visualizer/scenes/lattice';
import { AT_REST, Frame, Moment, Scene, ShaderScene } from '../src/visualizer/scene';
import { plan } from '../src/visualizer/transitions';

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
function frame(over: Partial<Frame> = {}): Frame {
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0 }, over);
}

const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio({ intensity: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['no colours', { colors: undefined as unknown as Frame['colors'] }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 4095.99 }],
];

function finiteUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector3 || v instanceof THREE.Vector4 || v instanceof THREE.Vector2 ? v.toArray()
      : v instanceof THREE.Color ? [v.r, v.g, v.b]
      : v instanceof THREE.Matrix3 ? Array.from(v.elements)
      : [];
    if (nums.some((n) => !Number.isFinite(n))) bad.push(k);
  }
  return bad;
}

for (const [name, over] of ROWS) {
  test('Lattice update() with ' + name + ': no throw, every uniform finite', function () {
    const s = lattice();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    assert.deepEqual(finiteUniforms(s.material), []);
  });
}

test('Lattice: the director wrapping travel by 4096 beats does not move the camera', function () {
  const s = lattice();
  s.enter();
  const z = (travel: number): number => {
    s.update(frame({ travel, beats: 20 }));
    return (s.material.uniforms.uCamPos.value as THREE.Vector3).z;
  };
  for (const x of [0, 0.3, 17.7, 100.25]) assert.ok(Math.abs(z(4096 + x) - z(x)) < 1e-6, 'at travel ' + x);
});

test('Lattice: the kick shove follows the live beat, wherever between two beats the scene began', function () {
  const s = lattice();
  s.enter();
  const z = (sceneBeats: number): number => {
    s.update(frame({ travel: 50, beats: sceneBeats, audio: audio({ beatPos: 120.25, beatPhase: 0.25, intensity: 1 }) }));
    return (s.material.uniforms.uCamPos.value as THREE.Vector3).z;
  };
  assert.ok(Math.abs(z(7.0) - z(7.6)) < 1e-9, 'the scene\'s own beat count must not move the shove');
});

test('Lattice shader: every smoothstep with literal edges has them in order (reversed edges are undefined in GLSL)', function () {
  const src = lattice().material.fragmentShader;
  const re = /smoothstep\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(src))) {
    n++;
    assert.ok(parseFloat(m[1]) < parseFloat(m[2]), 'smoothstep(' + m[1] + ', ' + m[2] + ', ...)');
  }
  assert.ok(n > 5, 'found the smoothsteps');
});

// ---- Its own exit and entrance (moves; artifacts/aphex-landing/briefs-20261128/transitions-interface.md) ----

const COLS = colors();

/** A scene entered with a fixed random draw, so two of them start alike (enter() picks the first look at random). */
function fresh(): ShaderScene {
  const r = Math.random;
  Math.random = () => 0.3;
  try {
    const s = lattice();
    s.enter();
    s.resize(1920, 1080);
    return s;
  } finally {
    Math.random = r;
  }
}

/** Every number of every uniform, in a stable order: two scenes in the same state give the same list. */
function snap(m: THREE.ShaderMaterial): number[] {
  const out: number[] = [];
  for (const k of Object.keys(m.uniforms).sort()) {
    const v = m.uniforms[k].value as unknown;
    if (typeof v === 'number') out.push(v);
    else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4) out.push(...v.toArray());
    else if (v instanceof THREE.Color) out.push(v.r, v.g, v.b);
    else if (v instanceof THREE.Matrix3) out.push(...Array.from(v.elements));
  }
  return out;
}

/** Frame i of a steady run at `bpm`, 60 frames a second, with the change fields given (AT_REST otherwise). */
function tick(bpm: number, i: number, change: Partial<Frame> = {}, dt = 1 / 60): Frame {
  const time = 30 + i / 60;
  const beatPos = 37.3 + time * bpm / 60;
  const beatPhase = beatPos - Math.floor(beatPos);
  const a = audio({
    time, dt, bpm, beatPos, beatPhase, beatIndex: Math.floor(beatPos), beat: Math.exp(-beatPhase * 5),
    kick: Math.exp(-beatPhase * 6), onKick: beatPhase < bpm / 3600, onBeat: beatPhase < bpm / 3600,
  });
  return Object.assign({ audio: a, t: time - 30, beats: beatPos - 37.3, travel: (beatPos - 37.3) * 0.9, dt, colors: COLS, variant: 1 },
    AT_REST, change) as Frame;
}

function gone(s: ShaderScene): THREE.Vector3 { return s.material.uniforms.uGone.value as THREE.Vector3; }

const OTHER: Scene = { name: 'Other', kind: 'break', scene: new THREE.Scene(), camera: new THREE.Camera(), bloom: 1,
  enter() { /* */ }, update() { /* */ }, resize() { /* */ } };

test('Lattice moves: its own exit at a breakdown, its own entrances at a drop, a return and a phrase, as the page plans them', function () {
  const s = lattice();
  const rnd = () => 0.5;
  const out = plan('break', s, OTHER, rnd, null);
  assert.ok(out.outOwn && out.out >= 8 && out.style === 'fade', 'a breakdown: its own exit, then a fade (it ends calm)');
  const drop = plan('drop', OTHER, s, rnd, null);
  assert.ok(drop.inOwn && drop.style === 'cut' && drop.beats <= 1, 'a drop: the cut on the kick, its own entrance inside the beat');
  for (const m of ['return', 'phrase'] as Moment[]) {
    const p = plan(m, OTHER, s, rnd, null);
    assert.ok(p.inOwn && p.style === 'fade' && p.into === 3 && p.beats === (m === 'return' ? 4 : 8), m + ': a fade and its own entrance, in whole bars');
  }
  const on = plan('phrase', s, OTHER, rnd, null);
  assert.ok(on.outOwn && on.out === out.out && on.outMoment === 'break', 'between two tracks: the same great exit');
});

test('Lattice moves: an own move changes the picture, and only while the page plays it as its own', function () {
  const rest = fresh(), own = fresh(), set = fresh();
  for (let i = 0; i < 3; i++) {
    rest.update(tick(128, i));
    own.update(tick(128, i, { exit: 0.5, own: true, moment: 'break', moveBeats: 8 }));
    set.update(tick(128, i, { exit: 0.5, own: false, moment: 'break', moveBeats: 16 }));
  }
  assert.ok(gone(own).x > gone(rest).x + 10, 'its own exit half done: the front is well ahead of us');
  assert.deepEqual(snap(set.material), snap(rest.material), 'the shared hand-over running over it: its usual picture');
});

const MOMENTS: Moment[] = ['drop', 'break', 'return', 'phrase'];

test('Lattice moves: at exit 0 and arrive 1 every uniform is exactly its usual one, for every moment', function () {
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
  ['its exit at a breakdown, called off at 0.6', { own: true, moment: 'break', moveBeats: 8 }, 'exit', 0.6, 8],
  ['its entrance at a return, called off at 0.4', { own: true, moment: 'return', moveBeats: 3 }, 'arrive', 0.4, 3],
  ['its entrance at a phrase, called off at 0.4', { own: true, moment: 'phrase', moveBeats: 3 }, 'arrive', 0.4, 3],
  ['its entrance at a drop, run back from 0.4', { own: true, moment: 'drop', moveBeats: 1 }, 'arrive', 0.4, 1],
];

for (const [name, change, side, peak, beats] of CALLED_OFF) {
  test('Lattice moves: ' + name + ' ends as if it had never moved, and is a pure function of the value on the way', function () {
    const bpm = 128;
    const up = Math.round(peak * beats * 3600 / bpm), down = Math.round(4 * 3600 / bpm * peak);
    const v = calledOff(peak, up, down);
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
    for (let k = 1; k < up + down; k += 7) {
      const direct = fresh();
      for (let i = 0; i < k; i++) direct.update(tick(bpm, i));
      direct.update(tick(bpm, k, fields(k)));
      assert.deepEqual(snap(direct.material), seen[k], 'frame ' + k + ' (value ' + v(k).toFixed(3) + ')');
    }
  });
}

const WHOLE: Array<[string, Partial<Frame>, 'exit' | 'arrive', number]> = [
  ['its exit at a breakdown', { own: true, moment: 'break', moveBeats: 8 }, 'exit', 8],
  ['its entrance at a drop', { own: true, moment: 'drop', moveBeats: 1 }, 'arrive', 1],
  ['its entrance at a return', { own: true, moment: 'return', moveBeats: 3 }, 'arrive', 3],
  ['its entrance at a phrase', { own: true, moment: 'phrase', moveBeats: 3 }, 'arrive', 3],
];
const PZ = 3.0 * 1.4 * 64;

for (const bpm of [120, 128, 140, 174]) {
  for (const [name, change, side, beats] of WHOLE) {
    test('Lattice moves: ' + name + ' at ' + bpm + ' BPM, with frames of dt 0 and a stall, is finite and bounded', function () {
      const s = fresh();
      const frames = Math.ceil(beats * 3600 / bpm);
      let clock = 0;
      for (let i = 0; i <= frames + 2; i++) {
        // every 7th frame the clock stands still (dt 0); half-way the page stalls for 1.5 s
        const stall = i === (frames >> 1);
        const dt = i % 7 === 3 ? 0 : stall ? 1.5 : 1 / 60;
        clock += dt * 60;
        const x = Math.min(1, clock / frames);
        const f = tick(bpm, clock, Object.assign({}, change, side === 'exit' ? { exit: x, arrive: 1 } : { exit: 0, arrive: x }), dt);
        s.update(f);
        assert.deepEqual(finiteUniforms(s.material), [], 'frame ' + i);
        const g = gone(s), bore = s.material.uniforms.uBore.value as THREE.Vector4, cam = s.material.uniforms.uCamPos.value as THREE.Vector3;
        assert.ok(g.x >= -18 - 1e-9 && g.x <= 90 + 1e-9 && g.y > 0, 'the front within its path: ' + g.x);
        assert.ok(bore.x > 0 && bore.y > 0 && bore.x <= 13 + 1e-6 && bore.y <= 13 + 1e-6, 'the bore within its looks and the slam: ' + bore.toArray());
        assert.ok(cam.z <= 0 && cam.z >= -PZ, 'the camera inside the world\'s period: ' + cam.z);
      }
    });
  }
}

test('Lattice moves: the front, the camera and the bore move without a step anywhere in a move, and land on their usual values', function () {
  for (const [name, change, side] of WHOLE) {
    const rest = fresh();
    rest.update(tick(128, 0));
    const restSnap = snap(rest.material);
    let last: number[] | null = null;
    const N = 600;
    for (let k = 0; k <= N; k++) {
      const x = k / N;
      const s = fresh();
      s.update(tick(128, 0, Object.assign({}, change, side === 'exit' ? { exit: x, arrive: 1 } : { exit: 0, arrive: x })));
      const g = gone(s).x, cam = (s.material.uniforms.uCamPos.value as THREE.Vector3).z;
      const bore = (s.material.uniforms.uBore.value as THREE.Vector4).x;
      if (last) {
        const dz = Math.abs(cam - last[1]) % PZ;
        assert.ok(Math.abs(g - last[0]) < 0.6, name + ': the front steps ' + (g - last[0]) + ' at ' + x);
        assert.ok(Math.min(dz, PZ - dz) < 0.2, name + ': the camera steps ' + (cam - last[1]) + ' at ' + x);
        assert.ok(Math.abs(bore - last[2]) < 0.05, name + ': the bore steps at ' + x);
      }
      last = [g, cam, bore];
      // its usual picture where the move begins (exit 0) or ends (arrive 1)
      if ((side === 'exit' && k === 0) || (side === 'arrive' && k === N)) assert.deepEqual(snap(s.material), restSnap, name + ': its usual picture at the end');
    }
  }
});

test('Lattice moves: the front is behind us from the start, before any update() (no smoothstep with equal edges)', function () {
  const s = lattice();
  const before = gone(s).toArray();
  s.enter();
  s.update(tick(128, 0));
  assert.ok(before[1] > 0, 'the band is not empty: ' + before);
  assert.deepEqual(before, gone(s).toArray(), 'the same front as a show that simply plays');
});
