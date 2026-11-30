// The Logo Tunnel scene: update() never throws and keeps every uniform finite, whatever the frame
// holds; and everything that keeps time with the beat follows the MUSIC's beat clock, not the scene's
// own count (a scene comes on mid-beat, so f.beats is off the music by a fraction of a beat).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tunnel } from '../src/visualizer/scenes/logo-tunnel';
import { Frame, Scene } from '../src/visualizer/scene';

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20.3, beatPhase: 0.3, beatIndex: 20, beatInBar: 0, barPhase: 0.075,
    beat: 0.6, kick: 0.5, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
function frame(over: Partial<Frame> = {}): Frame {
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0 }, over);
}

type Uniforms = Record<string, { value: unknown }>;
function uniformsOf(s: Scene): Uniforms {
  return (s as unknown as { mat: THREE.ShaderMaterial }).mat.uniforms as Uniforms;
}
function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements)
    : [];
}

const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0 }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio({ intensity: NAN, beatPos: NAN, beatPhase: NAN, bpm: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['no colours', { colors: undefined as unknown as Frame['colors'] }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 9e4, audio: audio({ beatPos: 1e6 + 0.3 }) }],
];

for (const [name, over] of ROWS) {
  test('Logo Tunnel update() with ' + name + ': no throw, every uniform finite', function () {
    const s = tunnel();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    const u = uniformsOf(s);
    const bad = Object.keys(u).filter((k) => numbers(u[k].value).some((n) => !Number.isFinite(n)));
    assert.deepEqual(bad, []);
  });
}

test('Logo Tunnel: the scene\'s own beat count moves nothing (only the music\'s clock does)', function () {
  // The same live moment, seen by a scene that came on at beat 0 and by one that came on at beat 0.4
  const runs = [20, 19.6].map(function (beats) {
    const s = tunnel();
    s.enter();
    (s as unknown as { rollDir: number }).rollDir = 1;   // enter() picks a random roll direction and shaft;
    (s as unknown as { u: Uniforms }).u.uN.value = 8;    // pin them so only the beat count differs
    for (let i = 0; i < 3; i++) s.update(frame({ beats: beats }));
    const u = uniformsOf(s);
    const out: Record<string, number[]> = {};
    for (const k of Object.keys(u)) out[k] = numbers(u[k].value);
    return out;
  });
  assert.deepEqual(runs[0], runs[1]);
});

test('Logo Tunnel: the portal clicks one dash on the music\'s beat, not on the scene\'s', function () {
  const s = tunnel();
  s.enter();
  const u = (s as unknown as { u: Uniforms }).u;
  s.update(frame({ beats: 7.6, audio: audio({ beatPos: 40.0, beatPhase: 0 }) }));
  const atBeat = Math.abs(u.uRingRot.value as number);
  s.update(frame({ beats: 7.85, audio: audio({ beatPos: 40.25, beatPhase: 0.25 }) }));
  const quarter = Math.abs(u.uRingRot.value as number);
  s.update(frame({ beats: 8.3, audio: audio({ beatPos: 40.7, beatPhase: 0.7 }) }));
  const rest = Math.abs(u.uRingRot.value as number);
  assert.equal(atBeat, 40);
  assert.equal(quarter, 41);   // the click is over a quarter of the music's beat
  assert.equal(rest, 41);      // and it rests until the next one, whatever the scene's count does
});
