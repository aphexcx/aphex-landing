// Liquid Metal: everything that moves on the beat follows the MUSIC's beat clock, never the scene's own count.
// A scene comes on between two beats nearly always; a pulse timed by its own count would land beside the kick.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';
import { ShadertoyDesc, ShadertoyScene } from '../src/visualizer/scenes/shadertoy-kit';
import { liquidMetal } from '../src/visualizer/scenes/liquid-metal';

function audio(o: Partial<AudioFrame> = {}): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 1, dropFlash: 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, o) as AudioFrame;
}

/** A frame of the live beat `a`, for a scene that came on `sceneBeats` beats ago (its own count). */
function frame(a: AudioFrame, sceneBeats: number): Frame {
  const sec = sceneBeats * 60 / a.bpm;
  return {
    audio: a, t: sec, beats: sceneBeats, travel: 100 + sceneBeats, dt: 1 / 60,
    colors: { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.5, 0.5), c: new THREE.Color(0.1, 0.1, 0.1) }, variant: 0,
  };
}

function onFrame(s: ShadertoyScene): (f: Frame, s: ShadertoyScene) => void {
  return (s as unknown as { desc: ShadertoyDesc }).desc.onFrame as (f: Frame, s: ShadertoyScene) => void;
}

// What the scene drives from the beat (deterministic on a frame; the random splash spot is not compared)
const BEAT_UNIFORMS = ['lmPhase', 'lmSweep', 'lmLift', 'lmThump'];

test('beat uniforms follow the live beat, whatever beat the scene came on at', function () {
  const lives: AudioFrame[] = [
    audio({ beatPhase: 0.25, barPhase: 0.3125, beat: Math.exp(-1.25), beatInBar: 1 }),
    audio({ beatPhase: 0, barPhase: 0, beat: 1, kick: 1, onBeat: true, onKick: true, onBar: true }),
    audio({ beatPhase: 0.7, barPhase: 0.925, beat: Math.exp(-3.5), beatInBar: 3, intensity: 0.2, breakdown: true }),
  ];
  lives.forEach(function (live) {
    const seen: string[] = [];
    [0, 0.4, 2.7, 13.55].forEach(function (cameOnAgo) {
      const s = liquidMetal();
      onFrame(s)(frame(live, cameOnAgo), s);
      seen.push(JSON.stringify(BEAT_UNIFORMS.map(function (n) { return s.uniforms[n].value; })));
      assert.equal(s.uniforms.lmPhase.value, live.beatPhase, 'lmPhase is the music\'s beat phase');
    });
    assert.deepEqual(seen, seen.map(function () { return seen[0]; }), 'same live beat, same beat uniforms: ' + seen.join(' | '));
  });
});

test('no pass reads the scene\'s own beat count (aphexBeats, or aphexJourney, which is built on it)', function () {
  const own = /aphexBeats|aphexJourney/g;
  const header = new ShadertoyScene({ name: 'Bare', kind: 'both', bloom: 0, passes: [{ id: 'image', glsl: 'void mainImage(out vec4 c, in vec2 f) { c = vec4(0.0); }' }] });
  const base = (header.passes[0].material.fragmentShader.match(own) || []).length;
  liquidMetal().passes.forEach(function (p) {
    const n = (p.material.fragmentShader.match(own) || []).length;
    assert.equal(n, base, 'pass ' + p.id + ' reads the scene\'s own beat count ' + (n - base) + ' time(s)');
  });
});
