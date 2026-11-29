// The Lattice scene: update() never throws and keeps every uniform finite,
// whatever the frame holds; the journey's wrap never shows; and the shader
// asks GLSL for nothing it leaves undefined (smoothstep with its edges reversed).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lattice } from '../src/visualizer/scenes/lattice';
import { Frame } from '../src/visualizer/scene';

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
