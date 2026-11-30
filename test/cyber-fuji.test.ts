// The Cyber Fuji scene: update() never throws and keeps every uniform finite; no level leaves a thing away
// from home; no wrapped value shows its cut; the drawn floor never runs backwards; and beat moves follow the
// live beat clock, not the scene's own count.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CyberFuji } from '../src/visualizer/scenes/cyber-fuji';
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
function u(s: CyberFuji, name: string): unknown {
  return s.material.uniforms[name] ? s.material.uniforms[name].value : undefined;
}
function num(s: CyberFuji, name: string): number { return u(s, name) as number; }
function vec(s: CyberFuji, name: string): number[] { return (u(s, name) as THREE.Vector2 | THREE.Vector4).toArray(); }

const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 4095.99, audio: audio({ beatPos: 9e4 + 0.5, beatPhase: 0.5 }) }],
];

function finiteUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
      : v instanceof THREE.Color ? [v.r, v.g, v.b]
      : [];
    if (nums.some((n) => !Number.isFinite(n))) bad.push(k);
  }
  return bad;
}

for (const [name, over] of ROWS) {
  test('Cyber Fuji update() with ' + name + ': no throw, every uniform finite', function () {
    const s = new CyberFuji();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    assert.deepEqual(finiteUniforms(s.material), []);
  });
}

// Run the scene for a while at one steady state of the music, sampling the beat clock as the page would.
function settle(s: CyberFuji, over: Record<string, unknown>, seconds: number, end = 0): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i <= steps; i++) {
    const t = 10 + i / 60;
    const beatPos = end + i / 60 * 2.1; // 126 BPM from the beat given, never negative
    const ph = beatPos - Math.floor(beatPos);
    const bar = ((Math.floor(beatPos) % 4) + 4) % 4;
    s.update(frame({ t, audio: audio(Object.assign({ beatPos, beatPhase: ph, barPhase: (bar + ph) / 4, kick: Math.exp(-ph * 4.3), beat: Math.exp(-ph * 5), onPhrase: false }, over)) }));
  }
}

test('Cyber Fuji: no level leaves the sun away from home (up unless the page says breakdown)', function () {
  for (const intensity of [0.3, 0.5, 0.65, 0.75, 0.9, 1.1]) {
    const s = new CyberFuji();
    s.enter();
    settle(s, { intensity, breakdown: false }, 8);
    assert.ok(Math.abs(num(s, 'uBat') - 1) < 1e-3, 'intensity ' + intensity + ': battery ' + num(s, 'uBat'));
    settle(s, { intensity: 0.18, breakdown: true }, 20);
    assert.ok(num(s, 'uBat') < 0.01, 'a breakdown sets the sun: battery ' + num(s, 'uBat'));
  }
});

test('Cyber Fuji: the clouds\' bob is out and back on the bar, at any level', function () {
  for (const intensity of [0.3, 0.65, 1]) {
    const s = new CyberFuji();
    s.enter();
    for (const bar of [0, 0.5, 0.9999]) {
      s.update(frame({ audio: audio({ intensity, barPhase: bar }) }));
      assert.ok(Math.abs(num(s, 'uCloudBob')) < 1e-3, 'intensity ' + intensity + ' at bar phase ' + bar + ': ' + num(s, 'uCloudBob'));
    }
  }
});

test('Cyber Fuji: the floor\'s light wave has no cut where the beat wraps', function () {
  for (const intensity of [0.3, 0.65, 1]) {
    const s = new CyberFuji();
    s.enter();
    s.update(frame({ audio: audio({ intensity, beatPhase: 0.9999 }) }));
    const before = vec(s, 'uWave')[1];
    s.update(frame({ audio: audio({ intensity, beatPhase: 0 }) }));
    const after = vec(s, 'uWave')[1];
    assert.ok(before < 0.01 && after < 0.01, 'intensity ' + intensity + ': ' + before + ' then ' + after);
  }
});

test('Cyber Fuji: integrated phases wrap at exactly the period of what they drive', function () {
  const s = new CyberFuji();
  s.enter();
  settle(s, { intensity: 1, breakdown: false }, 400);
  assert.ok(num(s, 'uStripe') >= 0 && num(s, 'uStripe') < Math.PI * 2 / 100, 'sun stripes (sin of 100 x) ' + num(s, 'uStripe'));
  assert.ok(num(s, 'uCloudX') >= 0 && num(s, 'uCloudX') < 4, 'clouds (mod 4) ' + num(s, 'uCloudX'));
});

test('Cyber Fuji: the kick\'s jolt never moves the floor in depth (the drawn floor never runs backwards)', function () {
  const s = new CyberFuji();
  s.enter();
  const ys: number[] = [];
  for (let i = 0; i < 30; i++) {
    const ph = i / 30;
    s.update(frame({ audio: audio({ intensity: 1, beatPhase: ph, kick: Math.exp(-ph * 4.3) }) }));
    ys.push(vec(s, 'uJolt')[1]);
  }
  assert.ok(Math.max(...ys) - Math.min(...ys) < 1e-9, 'depth jolt moved: ' + Math.min(...ys) + '..' + Math.max(...ys));
});

test('Cyber Fuji: beat moves follow the live beat, wherever between two beats the scene began', function () {
  const at = (sceneBeats: number): number[] => {
    const s = new CyberFuji();
    s.enter();
    s.uSeed.value = 3;
    s.update(frame({ beats: sceneBeats, audio: audio({ beatPos: 120.25, beatPhase: 0.25, barPhase: 0.0625, intensity: 1 }) }));
    return vec(s, 'uWave').concat(vec(s, 'uJolt'), vec(s, 'uBt'), [num(s, 'uCloudBob')]);
  };
  assert.deepEqual(at(7.0), at(7.6));
});
