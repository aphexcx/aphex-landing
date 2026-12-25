// What ?demo's loop does to the detector (src/visualizer/demo.ts, src/visualizer/audio.ts), on its own sound (test/harness/demo-sound.ts),
// over two loops. Its riser is there so that the detector hears the build, and it must not teach the engine a loud level
// the rest of the loop does not have: that level is forgotten over two minutes, and every scene's highs with it.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { DemoSource } from '../src/visualizer/demo';
import { demoSound } from './harness/demo-sound';
import { buildsOf, run } from './harness/run';

const BAR = 240 / 126, FROM = 0.1; // the demo's tempo, and when it begins
for (const rate of [44100, 48000]) test('the demo at ' + rate + ' Hz: each loop\'s build is heard, and the highs after it are as bright as before', function () {
  const part: { [name: string]: { sum: number; n: number } } = {};
  const r = run(demoSound(rate, FROM + 2 * DemoSource.BARS * BAR), { sampleRate: rate, probe: function (t, _engine, _director, f) {
    const bar = (t - FROM) / BAR, loop = Math.floor(bar / DemoSource.BARS), at = bar % DemoSource.BARS;
    const name = at >= 4 && at < DemoSource.BREAK ? 'groove' : at >= DemoSource.BREAK + 3 && at < DemoSource.BUILD ? 'calm' : at >= DemoSource.DROP + 2 ? 'peak' : '';
    if (!name || loop > 1) return;
    const p = part[name + ' ' + (loop + 1)] ||= { sum: 0, n: 0 };
    p.sum += f.high;
    p.n++;
  } });
  const high = function (name: string): number { return part[name].sum / part[name].n; };
  const builds = buildsOf(r).map(function (b) { return (b.from - FROM) / BAR; });
  assert.ok(builds.length === 2 && builds.every(function (b, i) { const at = b - i * DemoSource.BARS; return at >= DemoSource.BUILD && at < DemoSource.DROP - 1.5; }), 'builds at bar ' + builds.map(function (b) { return b.toFixed(1); }).join(', '));
  // The peaks have 0.85 of the first groove's highs (0.845 at least, over 8 noises and hop phases at both rates); with a riser 16 dB too loud they had 0.13
  for (const name of ['peak 1', 'groove 2', 'peak 2']) assert.ok(high(name) > 0.75 * high('groove 1'), name + ' ' + high(name).toFixed(2) + ' against ' + high('groove 1').toFixed(2));
  assert.ok(high('calm 1') < 0.5 * high('groove 1'), 'the breakdown before the build is calm: ' + high('calm 1').toFixed(2));
});
