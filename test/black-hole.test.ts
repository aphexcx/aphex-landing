// Black Hole's camera and beat state stays finite and well formed whatever the page hands it:
// no audio, a bpm of 0, a dt of 0, a long stall, a fresh entry, a drop, any variant.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Hole } from '../src/visualizer/scenes/black-hole';
import { Frame } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

function audio(o: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  }, o) as AudioFrame;
}

function frame(t: number, a: AudioFrame, extra: Partial<Frame> = {}): Frame {
  return Object.assign({
    audio: a, t, beats: t * 2, travel: t * 2, dt: a.dt,
    colors: { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.6, 0.8), c: new THREE.Color(0.1, 0.1, 0.2) },
    variant: 0,
  }, extra) as Frame;
}

function finite(u: Hole['u']): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(u) as Array<keyof Hole['u']>) {
    const v = u[k].value as number | THREE.Vector3 | THREE.Vector4;
    const xs = typeof v === 'number' ? [v] : v.toArray();
    if (xs.some(function (x) { return !Number.isFinite(x); })) bad.push(k);
  }
  return bad;
}

const rows: Array<{ name: string; frames: Frame[] }> = [
  { name: 'no audio at all (silence, bpm 0, intensity 0)', frames: [0, 1, 2].map(function (t) { return frame(t, audio({ time: t, bpm: 0, intensity: 0, hasSignal: false, micState: 'off' })); }) },
  { name: 'dt of 0', frames: [frame(0, audio({ dt: 0 })), frame(0, audio({ dt: 0 }))] },
  { name: 'a long stall', frames: [frame(0, audio({})), frame(30, audio({ dt: 30 }), { dt: 30 })] },
  { name: 'the kick at full tilt, a drop, its flash', frames: [frame(0, audio({ kick: 1, beat: 1, bass: 2, intensity: 1.4, onDrop: true, dropFlash: 1 })), frame(0.1, audio({ kick: 1, beatPhase: 0.99, barPhase: 1, dropFlash: 1 }))] },
  { name: 'a breakdown', frames: [frame(0, audio({ breakdown: true, intensity: 0.05 })), frame(5, audio({ breakdown: true, intensity: 0.05, dt: 0.1 }))] },
  { name: 'odd variants and a huge travel', frames: [frame(0, audio({}), { variant: -7 }), frame(1, audio({}), { variant: 1e6, travel: 4095.9 })] },
  { name: 'a fresh entry (time goes back to 0)', frames: [frame(50, audio({})), frame(0, audio({}))] },
];

for (const row of rows) {
  test('black hole: ' + row.name, function () {
    const h = new Hole();
    for (const f of row.frames) h.update(f);
    assert.deepEqual(finite(h.u), []);
    const R = h.u.uCamR.value, U = h.u.uCamU.value, F = h.u.uCamF.value;
    assert.ok(Math.abs(R.length() - 1) < 1e-6 && Math.abs(U.length() - 1) < 1e-6 && Math.abs(F.length() - 1) < 1e-6, 'camera basis is unit');
    assert.ok(Math.abs(R.dot(U)) < 1e-6 && Math.abs(R.dot(F)) < 1e-6 && Math.abs(U.dot(F)) < 1e-6, 'camera basis is square');
    assert.ok(h.u.uTanH.value > 0.2 && h.u.uTanH.value < 1, 'field of view stays sane');
    assert.ok(h.u.uCamPos.value.length() > 10, 'camera stays well outside the hole');
    assert.ok(h.u.uCrown.value.w > 0 && h.u.uCrown.value.x > h.u.uCrown.value.w, 'inscription sits outside the Einstein ring');
  });
}
