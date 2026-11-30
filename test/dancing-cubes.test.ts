// Dancing Cubes (src/visualizer/scenes/dancing-cubes.ts): the three classes its second read found.
// 1. Maths GLSL leaves undefined (a NaN on some GPUs, spread by the bloom into a black blot).
// 2. Wrap periods that must agree, or the lattice jumps when a locked scene runs past one.
// 3. A scene that must never throw or go non-finite, whatever the page hands it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { DancingCubes } from '../src/visualizer/scenes/dancing-cubes';
import type { Frame } from '../src/visualizer/scene';

const SRC = readFileSync('src/visualizer/scenes/dancing-cubes.ts', 'utf8');
const FRAG = (SRC.match(/const FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/) || [])[1] || '';
const CODE = FRAG.replace(/\/\/[^\n]*/g, '');

test('the shader was found', () => {
  assert.ok(FRAG.length > 1000);
});

/** One row per undefined operation: what to find, and what each call's arguments must satisfy. */
const UNDEFINED_MATHS: Array<[string, RegExp, (args: string) => boolean]> = [
  // smoothstep(e0, e1, x) is undefined for e0 >= e1
  ['smoothstep edges in order', /smoothstep\(([^,]+),([^,]+),/g, (a) => {
    const [e0, e1] = a.split('|').map((x) => x.trim());
    const n0 = Number(e0.replace(/\.$/, '.0')), n1 = Number(e1.replace(/\.$/, '.0'));
    return Number.isNaN(n0) || Number.isNaN(n1) ? true : n0 < n1;
  }],
  // pow(x, y) is undefined for x < 0: its base must be clamped at the source
  ['pow of a clamped base', /pow\(([^,]+(?:\([^()]*\)[^,]*)*),/g, (a) => /^max\(/.test(a.trim()) || a.trim() === 'aura'],
  // no guard after the fact (it blacks out whole parts on Metal)
  ['no isnan / isinf', /\b(isnan|isinf)\(/g, () => false],
  // no normalize of a vector that can be zero (the gradient is divided by a floored length instead)
  ['no normalize of the gradient', /normalize\((e\.xyy[^;]*)\)/g, () => false],
];

for (const [name, re, ok] of UNDEFINED_MATHS) {
  test('shader: ' + name, () => {
    for (const m of CODE.matchAll(re)) {
      const args = m.length > 2 ? m[1] + '|' + m[2] : (m[1] || '');
      assert.ok(ok(args), name + ': ' + m[0]);
    }
  });
}

test('wrap periods agree: the lattice, its 3 families, the sparks and the camera', () => {
  const wrap = Number((FRAG.match(/#define WRAP ([\d.]+)/) || [])[1]);
  const sparkCell = Number((FRAG.match(/const float S = ([\d.]+);/) || [])[1]);
  const sparkWrap = Number((FRAG.match(/vec3 hc = mod\(c, ([\d.]+)\)/) || [])[1]);
  const camWrap = Number((SRC.match(/Math\.floor\(z \/ (\d+)\) \* (\d+)/) || [])[1]);
  assert.equal(wrap % 3, 0, 'WRAP must be a multiple of the three families');
  assert.equal(sparkWrap, Math.round(wrap / sparkCell), 'the sparks wrap with the lattice');
  assert.ok(Number.isInteger(sparkWrap));
  assert.equal(camWrap, wrap, 'the camera wraps where the lattice repeats');
});

function vecs(sc: DancingCubes): number[] {
  const u = sc.material.uniforms;
  const out: number[] = [];
  for (const k of ['uCamPos', 'uCamR', 'uCamU', 'uCamF', 'uLogoPos', 'uLogoX', 'uLogoY', 'uLogoZ', 'uLightPos', 'uBackPos']) {
    const v = u[k].value as THREE.Vector3;
    out.push(v.x, v.y, v.z);
  }
  for (const k of ['uFocal', 'uRound', 'uPhrase', 'uRoute', 'uClear', 'uWave', 'uGain']) out.push(u[k].value as number);
  return out;
}

const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.6, 0.7), c: new THREE.Color(0.1, 0.1, 0.2) };
type Audio = Frame['audio'];
const quiet = { bpm: 0, beatPhase: 0, beatIndex: 0, barPhase: 0, kick: 0, intensity: 0, dropFlash: 0 } as unknown as Audio;

/** Whatever the page can hand the scene: no audio, a dt of 0, a bpm of 0, no variant, odd sizes. */
const HOSTILE: Array<[string, Partial<Frame>]> = [
  ['no audio at all', { audio: null as unknown as Audio }],
  ['dt 0, bpm 0', { audio: quiet, dt: 0 }],
  ['no variant', { audio: quiet, variant: undefined as unknown as number }],
  ['no travel, no t', { audio: quiet, travel: undefined as unknown as number, t: undefined as unknown as number }],
  ['a travel that jumped back', { audio: quiet, travel: 3 }],
];

test('enter, update and resize are safe and finite with whatever the page hands them', () => {
  const sc = new DancingCubes();
  for (const [w, h] of [[0, 0], [1, 1], [3840, 2160]]) sc.resize(w, h);
  sc.enter();
  for (const [name, f] of HOSTILE) {
    sc.update(Object.assign({ audio: quiet, t: 1, beats: 1, travel: 100, dt: 1 / 60, colors, variant: 0 }, f) as Frame);
    assert.ok(vecs(sc).every(Number.isFinite), name);
  }
});

test('three hours at 126 BPM: finite, a unit view, no whip, the travel wrap at 4096 crossed', () => {
  const sc = new DancingCubes();
  sc.enter();
  const u = sc.material.uniforms;
  const prev = new THREE.Vector3().copy(u.uCamF.value as THREE.Vector3);
  const a = { ...(quiet as object) } as Record<string, number>;
  let travel = 4000, worst = 0;
  for (let i = 0; i < 60 * 60 * 60 * 3; i++) {
    const dt = 1 / 60, beats = i * dt * 2.1;
    travel += dt * 2.1;
    if (travel > 4096) travel -= 4096;
    a.bpm = 126; a.beatPhase = beats % 1; a.beatIndex = Math.floor(beats); a.barPhase = (beats / 4) % 1;
    a.kick = Math.exp(-(beats % 1) * 4); a.intensity = Math.floor(beats / 64) % 3 ? 1 : 0.1;
    a.dropFlash = beats % 96 < 2 ? 1 - (beats % 96) / 2 : 0;
    sc.update({ audio: a as unknown as Audio, t: i * dt, beats, travel, dt, colors, variant: Math.floor(beats / 16) });
    const F = u.uCamF.value as THREE.Vector3;
    if (i > 0) worst = Math.max(worst, Math.acos(Math.min(1, F.dot(prev)))); // frame 0 places the camera
    prev.copy(F);
    if (i % 4999 === 0) {
      assert.ok(vecs(sc).every(Number.isFinite), 'frame ' + i);
      assert.ok(Math.abs(F.length() - 1) < 1e-6, 'unit view');
      assert.ok((u.uCamPos.value as THREE.Vector3).z < 960, 'camera wrapped');
    }
  }
  assert.ok(worst < 0.05, 'the view never turns more than 0.05 rad in a frame: ' + worst);
});

// 4. A wrapped value never makes a jump: what a wrapping clock feeds is the same just either side of its wrap.
/** Every term the bar's or the phrase's position feeds through (1 - x) must also fade in from x = 0. */
const WRAPPING_CLOCKS: Array<[string, RegExp]> = [
  ['the bar shell (uBar)', /[^\n]*\(1\.0 - uBar\)[^\n]*/g],
  ['the phrase shell (uPhrase)', /[^\n]*\(1\.0 - uPhrase\)[^\n]*/g],
];
for (const [name, re] of WRAPPING_CLOCKS) {
  test('wrap: ' + name + ' fades in from the wrap, so nothing jumps there', () => {
    const lines = CODE.match(re) || [];
    assert.ok(lines.length > 0, name + ': found');
    const clock = name.includes('uBar') ? 'uBar' : 'uPhrase';
    for (const l of lines) assert.match(l, new RegExp('smoothstep\\(0\\.0, [\\d.]+, ' + clock + '\\)'), l.trim());
  });
}

test('wrap: the light wave through the letters is dark at both ends of the bar, so it does not jump at the wrap', () => {
  const width = Number((FRAG.match(/exp\(-sq\(\(q\.x - uWave\) \* ([\d.]+)\)\)/) || [])[1]);
  assert.ok(width > 0);
  const sc = new DancingCubes();
  sc.enter();
  for (const bar of [0, 0.9999]) {
    const a = { ...(quiet as object), bpm: 126, barPhase: bar, intensity: 0.65 } as unknown as Audio;
    sc.update({ audio: a, t: 1, beats: 1, travel: 10, dt: 1 / 60, colors, variant: 0 });
    const wave = sc.material.uniforms.uWave.value as number;
    for (const edge of [-2.5, 2.5]) {
      const lit = Math.exp(-Math.pow((edge - wave) * width, 2));
      assert.ok(lit < 0.01, 'bar ' + bar + ': the wave lights the letter edge at ' + edge + ' by ' + lit.toFixed(3));
    }
  }
});

test('drawn: the camera never runs backwards, also when the tracker pulls the beat phase back', () => {
  const sc = new DancingCubes();
  sc.enter();
  const u = sc.material.uniforms;
  const a = { ...(quiet as object), bpm: 126, intensity: 0.65 } as Record<string, number>;
  let travel = 0, prevZ = -1, phase = 0;
  for (let i = 0; i < 60 * 120; i++) {
    const dt = 1 / 60;
    travel += dt * 2.1 * Math.min(1, 0.12 + 0.9 * a.intensity);
    phase += dt * 2.1;
    if (i % 600 === 300) phase -= 0.3;            // a tempo re-lock pulls the phase back
    a.beatPhase = ((phase % 1) + 1) % 1;
    a.intensity = [0.3, 0.65, 0.75, 0.9][Math.floor(i / 1800) % 4];
    sc.update({ audio: a as unknown as Audio, t: i * dt, beats: phase, travel, dt, colors, variant: 0 });
    const z = (u.uCamPos.value as THREE.Vector3).z;
    if (prevZ >= 0 && !(prevZ - z > 900)) assert.ok(z >= prevZ - 1e-9, 'frame ' + i + ': z ' + prevZ.toFixed(4) + ' -> ' + z.toFixed(4));
    prevZ = z;
  }
});
