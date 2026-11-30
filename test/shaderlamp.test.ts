// The Shaderlamp scene: update() never throws and keeps every uniform finite, whatever the frame holds
// (and a bad frame does not poison what it carries to the next); the DRAWN journey (the camera round the
// torus, the facets' flow) never runs backwards, also when the music's beat clock is re-set at a drop or
// the intensity falls; the light that swings across the logo never jumps; only the music's clock moves
// anything on the beat; and the director's 4096-beat travel blocks never show.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Shaderlamp } from '../src/visualizer/scenes/shaderlamp';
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

function finiteUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector3 || v instanceof THREE.Vector2 ? v.toArray()
      : v instanceof THREE.Matrix3 ? Array.from(v.elements)
      : [];
    if (nums.some((n) => !Number.isFinite(n))) bad.push(k);
  }
  return bad;
}

const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio({ intensity: NAN, kick: NAN, beatPhase: NAN, barPhase: NAN, beatIndex: NAN, bpm: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['hours into a set', { t: 4e4, beats: 9e4, travel: 4095.99, audio: audio({ beatPos: 3e5, beatIndex: 3e5 }) }],
];

for (const [name, over] of ROWS) {
  test('Shaderlamp update() with ' + name + ': no throw, every uniform finite, and the next good frame too', function () {
    const s = new Shaderlamp();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    assert.deepEqual(finiteUniforms(s.material), []);
    for (let i = 0; i < 3; i++) s.update(frame({ travel: 21 + i * 0.01 }));
    assert.deepEqual(finiteUniforms(s.material), [], 'a bad frame must not poison the scene');
  });
}

/** Plays frames at 60 a second through a scripted stretch of music; returns the drawn camera angle and the
 *  flow, unwrapped, and the swing light, one entry per frame. */
function play(s: Shaderlamp, beats: number, script: (k: number, t: number) => { travelRate: number; intensity: number; dropAt?: number }) {
  const dt = 1 / 60, bps = 126 / 60;
  let travel = 300.2, beatPos = 77.42, origin = 64, t = 0;
  const ang: number[] = [], flow: number[] = [], sweep: number[] = [], tilt: number[] = [];
  let a0 = 0, f0 = 0, aU = 0, fU = 0;
  for (let k = 0; k < beats / bps / dt; k++, t += dt) {
    const sc = script(k, t);
    travel += dt * bps * sc.travelRate;
    beatPos += dt * bps;
    let onDrop = false;
    if (sc.dropAt === k) { beatPos = Math.round(beatPos); origin = beatPos; onDrop = true; }   // as audio.ts does at a drop
    const bi = Math.floor(beatPos), rel = Math.floor(beatPos - origin);
    s.update(frame({ t: 10 + t, dt, travel, audio: audio({ beatPos, beatPhase: beatPos - bi, beatIndex: rel, beatInBar: ((rel % 4) + 4) % 4,
      barPhase: ((((rel % 4) + 4) % 4) + beatPos - bi) / 4, intensity: sc.intensity, onDrop, kick: 0.5, onKick: false }) }));
    const a = s.material.uniforms.uCamAng.value as number, f = s.material.uniforms.uFlow.value as number;
    if (k > 0) {
      let da = a - a0; da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2;
      let df = f - f0; df -= Math.round(df);
      aU += da; fU += df;
    }
    a0 = a; f0 = f;
    ang.push(aU); flow.push(fU); sweep.push(s.material.uniforms.uSweep.value as number);
    // the logo's tilt against the camera: how its face turns, whatever the camera does
    const lr = (s.material.uniforms.uLogoRot.value as THREE.Matrix3).elements, cr = (s.material.uniforms.uCamRot.value as THREE.Matrix3).elements;
    tilt.push(lr[0] * cr[0] + lr[1] * cr[1] + lr[2] * cr[2]);
  }
  return { ang, flow, sweep, tilt };
}
function minStep(xs: number[]): number { let m = Infinity; for (let i = 1; i < xs.length; i++) m = Math.min(m, xs[i] - xs[i - 1]); return m; }
function maxJump(xs: number[]): number { let m = 0; for (let i = 1; i < xs.length; i++) m = Math.max(m, Math.abs(xs[i] - xs[i - 1])); return m; }

test('Shaderlamp: the drawn journey never runs backwards when a drop re-sets the beat clock mid-beat', function () {
  const s = new Shaderlamp();
  s.enter();
  const r = play(s, 8, (k) => ({ travelRate: 1, intensity: 1, dropAt: 60 }));
  assert.ok(minStep(r.ang) >= -1e-9, 'camera angle stepped back by ' + (-minStep(r.ang)).toFixed(4) + ' rad');
  assert.ok(minStep(r.flow) >= -1e-9, 'flow stepped back by ' + (-minStep(r.flow)).toFixed(4));
});

test('Shaderlamp: the drawn journey never runs backwards while the intensity falls (breakdown, from 1.1 and from 0.65)', function () {
  for (const from of [1.1, 0.9, 0.65]) {
    const s = new Shaderlamp();
    s.enter();
    let inten = from;
    const r = play(s, 12, () => {
      inten += (1 - Math.exp(-(1 / 60) / 1.5)) * (0.18 - inten);    // audio.ts's fall
      return { travelRate: Math.min(1, 0.12 + 0.9 * inten), intensity: inten };   // director.ts's travel
    });
    assert.ok(minStep(r.ang) >= -1e-9, 'from ' + from + ': camera stepped back by ' + (-minStep(r.ang)).toExponential(2));
  }
});

test('Shaderlamp: the light swinging across the logo and the logo\'s sway never jump (a drop re-sets the phrase; the 8-beat wrap)', function () {
  for (const dropAt of [100, 150, 200, 250, 300, 350]) {
    const s = new Shaderlamp();
    s.enter();
    const r = play(s, 20, () => ({ travelRate: 1, intensity: 1, dropAt }));
    // at 126 BPM the swing moves at most 1.2 * 2 pi * (2.1 / 8) per second = 0.033 a frame; a jump is up to 2.4
    assert.ok(maxJump(r.sweep) < 0.12, 'drop at frame ' + dropAt + ': the swing jumped by ' + maxJump(r.sweep).toFixed(3));
    // the logo's own sway moves its face by up to 6e-4 a frame; the old per-bar sway jumped by 1e-2 at a drop
    assert.ok(maxJump(r.tilt) < 3e-3, 'drop at frame ' + dropAt + ': the logo\'s sway jumped by ' + maxJump(r.tilt).toExponential(2));
  }
});

test('Shaderlamp: the scene\'s own beat count moves nothing; the live clock does', function () {
  const at = (sceneBeats: number, phase: number) => {
    const s = new Shaderlamp();
    s.enter();
    s.update(frame({ travel: 50, beats: sceneBeats, audio: audio({ beatPos: 120 + phase, beatPhase: phase, beatIndex: 8, intensity: 1 }) }));
    const u = s.material.uniforms;
    return [u.uCamAng.value as number, u.uFlow.value as number, u.uBP.value as number, u.uSweep.value as number];
  };
  assert.deepEqual(at(7.0, 0.25), at(7.6, 0.25));
  assert.notDeepEqual(at(7.0, 0.25), at(7.0, 0.5));
});

test('Shaderlamp: a travel 4096 beats on (the director\'s next block) draws the same camera and flow', function () {
  for (const x of [0, 0.3, 17.7, 100.25]) {
    const a = new Shaderlamp(), b = new Shaderlamp();
    a.enter(); b.enter();
    a.update(frame({ travel: x })); b.update(frame({ travel: 4096 + x }));
    const ua = a.material.uniforms, ub = b.material.uniforms;
    assert.ok(Math.abs((ua.uCamAng.value as number) - (ub.uCamAng.value as number)) < 1e-6, 'angle at ' + x);
    assert.ok(Math.abs((ua.uFlow.value as number) - (ub.uFlow.value as number)) < 1e-6, 'flow at ' + x);
  }
});
