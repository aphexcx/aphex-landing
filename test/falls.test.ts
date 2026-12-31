// A build that falls into a breakdown (story.ts, falls), in the shows whose builds begin or end in what only makes sense between a breakdown
// and a drop: Rain Window, Flythrough, Chamber and Machine (Sign has its own test beside its others). Every track here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AT_REST, Frame, Scene } from '../src/visualizer/scene';
import { falls, midway, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Chamber } from '../src/visualizer/scenes/chamber';
import { stateOf } from '../src/visualizer/scenes/flythrough';
import { Machine } from '../src/visualizer/scenes/machine';
import { at, dry, inside, Part, show, written } from './rain-window-player';

/** A build of `len` beats at beat `b` of it: one that falls, or (`drop`) one that leads to its drop. */
function build(b: number, len: number, drop = false): Story {
  return Object.assign({}, STORY_AT_REST, { chapter: 'build', p: b / len, beatsIn: b, beatsLeft: len - b, toDrop: drop ? len - b : 200 - b, toBreak: drop ? null : len - b, source: 'decks' }) as Story;
}

test('a build that falls is told from half way up to a show that asks for it, and no other moment of a story is touched', function () {
  assert.deepEqual([0, 16, 32].map(function (b) { return midway(build(b, 32), 0.5).p; }), [0.5, 0.75, 1]);
  const groove = Object.assign({}, STORY_AT_REST, { toBreak: 20 }) as Story, ear = Object.assign({}, STORY_AT_REST, { chapter: 'build', p: 0.3 }) as Story;
  for (const s of [build(8, 32, true), groove, ear, STORY_AT_REST]) {
    assert.equal(falls(s), false);
    assert.equal(midway(s, 0.5), s);
  }
});

test('Flythrough: a build that falls stays on the road from its first beat, and its lights do not fail at its end', function () {
  for (let b = 0; b <= 32; b += 0.5) {
    const s = stateOf(build(b, 32));
    assert.ok(s.fly === 0 && s.gates === 1, 'beat ' + b + ': ' + s.fly + ' of the way up to the clouds, the gates at ' + s.gates);
  }
  assert.equal(stateOf(build(0, 32, true)).fly, 1, 'one before a drop begins up there, where its breakdown was');
});

/** Shows a scene 16 beats of a groove and then a build of 32; `each` after every frame of the build. */
function played(scene: Scene, drop: boolean, each: (b: number) => void): void {
  scene.resize(1920, 1080);
  if (scene.enter) scene.enter();
  const dt = 1 / 60, step = dt * 140 / 60, colors = { a: new THREE.Color('#eaf7ff'), b: new THREE.Color('#3fb6ff'), c: new THREE.Color('#1b2dff') };
  let last: Story | null = null;
  for (let i = 0; i * step < 48; i++) {
    const beat = i * step, k = Math.floor(beat), ph = beat - k, was: Story | null = last;
    const s = beat < 16 ? Object.assign({}, STORY_AT_REST, { p: 0.7 + beat / 60, beatsIn: 48 + beat, beatsLeft: 16 - beat, toDrop: 200, source: 'decks' }) as Story : build(beat - 16, 32, drop);
    last = Object.assign({}, s, { entered: !was || was.chapter !== s.chapter, from: was && was.chapter });
    const audio = {
      time: i * dt, dt, bpm: 140, beatPos: beat, beatPhase: ph, beatIndex: k, beatInBar: k % 4, barPhase: (k % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 8),
      bass: 0.6, mid: 0.5, high: 0.4, level: 0.6, intensity: 1, dropFlash: 0, build: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
      onBeat: k > Math.floor(beat - step), onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false, onBuild: false, onFalseReturn: false,
    };
    scene.update(Object.assign({ audio, t: i * dt, beats: beat, travel: beat, dt, colors, frame: i + 1, variant: Math.floor(beat / 16), story: last }, AT_REST) as unknown as Frame);
    if (beat >= 16) each(beat - 16);
  }
}

test('Chamber: a build that falls comes into a hall that is lit in part, not into a dark one', function () {
  const front = function (drop: boolean): number { // how far off the nearest window that is lit is, a bar and a half into the build
    const c = new Chamber(), u = (c as unknown as { u: { uWin: { value: THREE.Vector4 } } }).u;
    let y = NaN;
    played(c, drop, function (b) { if (b < 6) y = u.uWin.value.y; });
    return y;
  };
  const fall = front(false), before = front(true);
  assert.ok(fall < 35 && before > 50, 'the light stands at ' + fall.toFixed(0) + ', in a build before a drop at ' + before.toFixed(0));
});

test('Machine: in a build that falls its panels stay on, and it is no colder than a third of the way up', function () {
  const m = new Machine(), own = m as unknown as { grid: number; s: { heat: number } };
  let least = 9, heat = 9;
  played(m, false, function (b) { least = Math.min(least, own.grid); if (b > 4) heat = Math.min(heat, own.s.heat); });
  assert.ok(least > 0.99 && heat > 0.5, 'panels ' + least + ', heat ' + heat);
});

test('Rain Window: a build that falls is the end of its groove: the way in, the word and the reveal wait for the breakdown, and only the storm rises', function () {
  const rest: Part[] = [['breakdown', 64], ['build', 32], ['drop', 16], ['peak', 40]];
  const falling = ([['intro', 32], ['groove', 48], ['build', 16], ['breakdown', 96], ['build', 32], ['drop', 16], ['peak', 48], ['build', 32]] as Part[]).concat(rest);
  const plain = ([['intro', 32], ['groove', 64], ['breakdown', 96], ['build', 32], ['drop', 16], ['peak', 80]] as Part[]).concat(rest);
  interface Row { b: number; told: string; inn: number; word: number; reveal: number; z: number; rain: number; wind: number }
  const run = function (track: Part[]): Row[] {
    const rows: Row[] = [], scene = dry(), own = scene as unknown as { inn: number; reveal: number };
    show(track, { scene, fps: 30, until: 350 }, function (s, b, p) {
      const look = inside(scene).look;
      rows.push({ b, told: s.chapter, inn: own.inn, word: written(p), reveal: own.reveal, z: scene.camera.position.z, rain: look.rain, wind: look.wind });
    });
    return rows;
  };
  const a = run(falling), z = run(plain);
  let most = 0;
  a.forEach(function (r, i) {
    const w = z[i];
    for (const k of ['inn', 'word', 'reveal', 'z'] as const) assert.ok(Math.abs(r[k] - w[k]) < 1e-6, k + ' at beat ' + r.b.toFixed(1) + ' (' + r.told + '): ' + r[k] + ', and with no such build ' + w[k]);
    if (!falls(at(falling, r.b))) return;
    assert.ok(r.wind >= w.wind - 1e-9 && r.rain >= w.rain - 1e-9, 'the storm sinks at beat ' + r.b);
    most = Math.max(most, r.wind - w.wind);
  });
  assert.ok(most > 0.05, 'the wind rises by ' + most);
});
