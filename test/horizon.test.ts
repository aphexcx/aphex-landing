// Horizon never throws and never hands its shader a NaN or an Infinity, whatever the frame: no audio at all,
// a bpm of 0, a dt of 0, a kick on every frame, any variant, travel at the director's wrap.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { horizon } from '../src/visualizer/scenes/horizon';
import { Frame } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

function audio(over: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0.5, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.8, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, over);
}

interface Row {
  name: string;
  /** The audio for frame i (null: none at all), and the frame's own fields. */
  audio: (i: number) => AudioFrame | null;
  frame?: (i: number) => Partial<Frame>;
}

const ROWS: Row[] = [
  { name: 'no audio frame at all', audio: () => null },
  { name: 'a bpm of 0 and a dt of 0', audio: () => audio({ bpm: 0, dt: 0 }), frame: () => ({ dt: 0 }) },
  { name: 'a kick and a drop on every frame', audio: () => audio({ onKick: true, kick: 1, onDrop: true, dropFlash: 1, intensity: 1.1 }) },
  { name: 'a negative beat index and phase', audio: () => audio({ beatIndex: -37, beatPhase: 0.99 }) },
  { name: 'negative and huge variants', audio: () => audio({}), frame: (i) => ({ variant: i % 2 ? -7 : 1e9 }) },
  { name: 'travel at the director wrap', audio: () => audio({}), frame: (i) => ({ travel: 4095.9 + i * 0.01, beats: 1e5 + i }) },
  { name: 'a long dt stall', audio: () => audio({ dt: 0.5 }), frame: () => ({ dt: 0.5 }) },
];

function finite(name: string, v: unknown): void {
  if (typeof v === 'number') assert.ok(Number.isFinite(v), name + ' is ' + v);
  else if (v instanceof THREE.Vector4) [v.x, v.y, v.z, v.w].forEach(function (x, k) { assert.ok(Number.isFinite(x), name + '[' + k + '] is ' + x); });
}

for (const row of ROWS) {
  test('horizon: ' + row.name, function () {
    const s = horizon();
    s.resize(0, 0);
    s.resize(1, 1);
    s.enter();
    const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.1, 0, 0.4) };
    const u = (s as unknown as { u: Record<string, { value: unknown }> }).u;
    const before = Object.keys(u).map(function (k) { return u[k].value; });
    for (let i = 0; i < 600; i++) {
      const f: Frame = Object.assign({ audio: row.audio(i) as AudioFrame, t: i / 60, beats: i / 30, travel: i / 30, dt: 1 / 60, colors, variant: Math.floor(i / 60) }, row.frame ? row.frame(i) : {});
      s.update(f);
      if (i === 300) s.enter(); // re-entered mid-run, as the director does
    }
    Object.keys(u).forEach(function (k) { finite(k, u[k].value); });
    // the same uniform objects (vectors, textures) throughout: nothing made per frame
    Object.keys(u).forEach(function (k, i) { if (typeof before[i] === 'object') assert.equal(u[k].value, before[i], k + ' was replaced'); });
  });
}
