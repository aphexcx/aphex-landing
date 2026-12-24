// ?demo's drum machine after its timer stalls (a hidden tab).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeContext, install, reset, world } from './fakes';
import { DemoSource } from '../src/visualizer/demo';
import { DROP_BEATS, INTRO_BEATS, OUTRO_BEATS, PEAK_BEATS } from '../src/visualizer/story';

install();

/** A DemoSource whose 50 ms timer the test fires by hand. */
function makeDemo(): { demo: DemoSource; ctx: FakeContext; tick: () => void } {
  reset();
  const g = globalThis as unknown as { setInterval: (fn: () => void, ms: number) => unknown };
  const real = g.setInterval;
  let fn: () => void = function () { /* */ };
  g.setInterval = function (f: () => void) { fn = f; return 0; };
  const demo = new DemoSource();
  g.setInterval = real;
  return { demo, ctx: demo.ctx as unknown as FakeContext, tick: fn };
}

function step(demo: DemoSource): number { return (demo as unknown as { step: number }).step; }

interface GapRow { name: string; gap: number }

const GAPS: GapRow[] = [
  { name: 'a ten-minute gap', gap: 600 },
  { name: 'a five-second gap', gap: 5 },
  { name: 'no gap', gap: 0 },
];

for (const row of GAPS) {
  test('demo after ' + row.name + ': schedules only the window ahead and keeps its place in the loop', function (t) {
    const { demo, ctx, tick } = makeDemo();
    ctx.currentTime = 0;
    for (let x = 0.05; x <= 2; x += 0.05) { ctx.currentTime = x; tick(); }
    const before = world.sources;
    ctx.currentTime = 2 + row.gap;
    tick();
    const burst = world.sources - before;
    t.diagnostic(burst + ' sounds at once after the gap; step ' + step(demo));
    assert.ok(burst <= 8, 'sounds scheduled at once after the gap: ' + burst);
    // Its place in the arrangement is where it would be had it never stalled
    const sixteenth = 60 / 126 / 4;
    const want = Math.ceil((ctx.currentTime + 0.2 - 0.1) / sixteenth);
    assert.ok(Math.abs(step(demo) - want) <= 1, 'step ' + step(demo) + ', want about ' + want);
  });
}

test('the demo is one whole track: a scene tells its story in it and hands over as it comes round', function () {
  assert.ok(DemoSource.BREAK < DemoSource.BUILD && DemoSource.BUILD < DemoSource.DROP && DemoSource.DROP < DemoSource.BARS);
  // the drop and the peak and the outro of the microphone's rules, to the bar
  assert.equal((DemoSource.BARS - DemoSource.DROP) * 4, DROP_BEATS + PEAK_BEATS + OUTRO_BEATS);
  assert.ok(DemoSource.BREAK * 4 > INTRO_BEATS);
});
