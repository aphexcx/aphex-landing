// Rain Window's breeze (rain-window/breeze.ts): how the meadow and the tree hear the beat. A front of wind sets out with every beat and runs
// through what grows there: no plant moves because the kick does, none at the same moment as one further on, and none ever jumps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frame } from '../src/visualizer/scene';
import { BLOWS, Breeze, BREEZE, FRONTS, FROM, STRIDE, swingAt } from '../src/visualizer/scenes/rain-window/breeze';
import { TREE } from '../src/visualizer/scenes/rain-window/contract';
import { meadow } from '../src/visualizer/scenes/rain-window/grass';
import { dry, Player, told } from './rain-window-player';

/** How many beats after it set out a front gets to a place `way` beats of it further on, and how far what stands there is bent now (breezeAt() in the shader, without its gaps). */
function bentAt(b: Breeze, way: number): number {
  let sum = 0;
  for (let i = 0; i < FRONTS; i++) sum += b.uFronts.value[i].x * swingAt(b.since + i - way);
  return sum;
}
/** The music as the breeze hears it: a clock at `bpm`, how hard it goes, and by how much the beat is off (a cue, a deck that takes over). */
function heard(beat: number, intensity: number): Frame['audio'] { return { beatPhase: beat - Math.floor(beat), beatIndex: Math.floor(beat), intensity } as Frame['audio']; }
const DT = 1 / 60, HALF_WAY = 5.5;

test('Rain Window, the breeze: a front sets out with every beat and gets to each place later the further off it is; what it passes bends and swings back', function () {
  for (const bpm of [100, 124, 150, 174]) {
    const b = new Breeze(), step = DT * bpm / 60;
    // it has been still, and then the music goes: the first strong front runs in from the left, and what it has not reached stands as it stood
    let beat = 7.99;
    for (; beat < 40; beat += step) b.go(heard(beat, 0), step, 0.2);
    const from = beat, most = [2, 5, 8].map(function () { return [0, 0]; });
    for (; beat < from + 14; beat += step) {
      b.go(heard(beat, 1), step, 0.2);
      [2, 5, 8].forEach(function (way, i) { const x = bentAt(b, way); if (x > 0.62 && !most[i][1]) most[i] = [x, beat]; });
    }
    assert.ok(most.every(function (m) { return m[1] > 0; }), bpm + ': it gets to all three: ' + JSON.stringify(most));
    for (const i of [1, 2]) assert.ok(Math.abs(most[i][1] - most[i - 1][1] - 3) < 0.1, bpm + ': three beats further on it comes three beats later: ' + (most[i][1] - most[i - 1][1]).toFixed(2));
  }
  const all = Array.from({ length: 400 }, function (_, i) { return swingAt(i / 100); }), top = all.indexOf(Math.max(...all)) / 100;
  assert.ok(top > 0.5 && top < 1 && Math.max(...all) > 0.9 && Math.max(...all) < 1.1, 'laid over within a beat, at ' + top);
  assert.ok(Math.min(...all) < -0.05 && Math.min(...all) > -0.3 && all[0] === 0 && all[399] === 0, 'a little beyond the upright, and then at rest');
});

test('Rain Window, the breeze: no plant is ever jerked: no frame bends any place by more than a front that runs over it does, not where one beat meets the next, not on a cue, and the wind never turns back', function () {
  for (const bpm of [80, 124, 150, 174]) for (const off of [0, 0.3, 0.5, 0.8]) {
    const b = new Breeze(), step = DT * bpm / 60, at = [0, 0.4, 1.7, HALF_WAY, 9.9], was = at.map(function () { return 0; });
    let beat = 3.2, last = -1, count = 0, ran = 0;
    for (let n = 0; n < 4000; n++) {
      if (n === 2000) beat += off;                       // (the deck jumps)
      b.go(heard(beat, n % 1200 < 700 ? 0.9 : 0.1), step, 0.3);
      if (last >= 0) {
        const goes = b.since - last + (b.since < last ? 1 : 0);
        if (b.since < last) count++;
        ran += goes;
        assert.ok(goes > 0.55 * step && goes < 1.45 * step, bpm + ', frame ' + n + ': it runs on ' + (goes / step).toFixed(2) + ' times as fast as the music');
      }
      last = b.since;
      at.forEach(function (way, i) { const x = bentAt(b, way); if (n > 0) assert.ok(Math.abs(x - was[i]) < 4.2 * step * 1.4, bpm + ', frame ' + n + ', ' + way + ' beats on: ' + (x - was[i]).toFixed(3)); was[i] = x; });
      beat += step;
    }
    const phase = beat - step, lag = Math.abs(((phase - Math.floor(phase) - b.since + 1.5) % 1) - 0.5);
    assert.ok(lag < 1e-6, bpm + ': and it is on the beat again: ' + lag);
    assert.ok(Math.abs(count - ran) < 1, 'one front a beat: ' + count + ' in ' + ran.toFixed(1));
  }
});

test('Rain Window, the breeze: the meadow does not hear the kick: whatever that does, every number of the wind stays as it was', function () {
  const run = function (kick: (n: number) => number): number[][] {
    const scene = dry(), own = scene as unknown as { breeze: Breeze; uGust: { value: THREE.Vector4 } }, p = new Player(150, scene), frame = p.frame.bind(p), out: number[][] = [];
    let n = 0;
    p.frame = function (s, dt) { const f = frame(s, dt); Object.assign(f.audio, { kick: kick(n), onKick: kick(n) > 0.9 }); n++; return f; };
    p.play('drop', 16, 2, { len: 16, each: function () { out.push(own.uGust.value.toArray().concat(own.breeze.uFronts.value.map(function (q) { return q.x; }))); } });
    return out;
  };
  const a = run(function () { return 0; }), b = run(function (n) { return n % 7 === 0 ? 1 : 0.3; });
  assert.ok(a.length > 300);
  assert.deepEqual(a, b);
  assert.ok(a[a.length - 1].slice(4).filter(function (x) { return x > 0.2; }).length >= FRONTS - 1, 'and it blows');
});

test('Rain Window, the breeze: a scene that comes in has no wind out there yet, one that is entered anew neither', function () {
  const scene = dry(), p = new Player(140, scene), fronts = (scene as unknown as { breeze: Breeze }).breeze.uFronts.value;
  p.step(told('peak', 10, 64, 2));
  assert.ok(fronts.every(function (f) { return f.x === 0; }));
  p.play('peak', 20, 2, { into: 10, len: 64 });
  assert.ok(fronts[0].x > 0);
  scene.enter();
  assert.ok(fronts.every(function (f) { return f.x === 0; }));
});

test('Rain Window, the breeze: the shader swings a plant as this file does, and there are fronts enough for the plant that is furthest off', function () {
  const glsl = /return ([\d.]+) \* sin\(([\d.]+) \* a\) \* exp\(-([\d.]+) \* a\) \* smoothstep\(0\.0, ([\d.]+), a\) \* \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), a\)\);/.exec(BREEZE);
  assert.ok(glsl, 'swings() is written as it was');
  const [most, turn, damped, soft, up, rest] = glsl.slice(1).map(Number), smoothstep = function (a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let a = 0; a <= 3; a += 0.01) assert.ok(Math.abs(most * Math.sin(turn * a) * Math.exp(-damped * a) * smoothstep(0, soft, a) * (1 - smoothstep(up, rest, a)) - swingAt(a)) < 2e-3, 'at ' + a.toFixed(2));
  // (the crookedness of a front, and what answers late: breezeAt(), stalk())
  let far = 0;
  for (const [x, , z] of meadow().concat([[TREE[0] + 8, 0, TREE[1] + 8]])) far = Math.max(far, (x * BLOWS[0] + z * BLOWS[1] + FROM + 1.15) / STRIDE + 0.45);
  assert.ok(far + 3 <= FRONTS, 'the last front that still moves something set out ' + (far + 3).toFixed(1) + ' beats ago, and ' + FRONTS + ' are kept');
  assert.ok(new THREE.Vector2(BLOWS[0], BLOWS[1]).length() > 0.999 && new THREE.Vector2(BLOWS[0], BLOWS[1]).length() < 1.001);
});
