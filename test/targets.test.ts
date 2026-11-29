// The scene render targets: bounded whatever the window and the ratio, and a fixed way down when the GPU refuses them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { climbDown, PIXEL_BUDGET, RUNGS, Rung, targetBytes, targetSize } from '../src/visualizer/targets';

const MiB = 1048576;

// window (CSS px), device pixel ratio, quality -> size on the first rung (4 samples, half-float), and MiB
const SIZES: Array<[string, number, number, number, number, number, number]> = [
  // name, cssW, cssH, ratio, quality, -> w, h
  ['1080p screen', 1920, 1080, 1, 1, 1920, 1080],
  ['1080p screen, lowest quality', 1920, 1080, 1, 0.44, 844, 475],
  ['Retina laptop panel (ratio 2, capped at 1.5)', 1512, 982, 2, 1, 2268, 1473],
  ['4K screen in "looks like 1080p" (ratio 2)', 1920, 1080, 2, 1, 2880, 1620],
  ['1080p window at ratio 1.5', 1920, 1080, 1.5, 1, 2880, 1620],
  ['4K screen at ratio 1: the budget', 3840, 2160, 1, 1, 2880, 1620],
  ['4K screen at ratio 1, quality 0.72', 3840, 2160, 1, 0.72, 2073, 1166],
  ['2560x1440 at ratio 1.5: the budget', 2560, 1440, 1.5, 1, 2880, 1620],
  ['5K at ratio 2: the budget', 2560, 1440, 2, 1, 2880, 1620],
  ['ultrawide 3440x1440 at ratio 1: the budget, same shape', 3440, 1440, 1, 1, 3338, 1397],
  ['8K at ratio 1: the budget', 7680, 4320, 1, 1, 2880, 1620],
  ['a missing ratio counts as 1', 1280, 720, 0, 1, 1280, 720],
  ['a tiny window', 1, 1, 1, 0.44, 2, 2],
];

for (const [name, cw, ch, r, q, w, h] of SIZES) {
  test('size: ' + name + ' -> ' + w + 'x' + h, function () {
    const s = targetSize(cw, ch, r, q, 1);
    assert.deepEqual([s.w, s.h], [w, h]);
    assert.ok(s.w * s.h <= PIXEL_BUDGET, 'within the budget');
  });
}

test('size: no window and no ratio asks more than the budget', function () {
  for (const cw of [320, 1024, 1920, 2560, 3840, 5120, 7680, 15360]) {
    for (const ch of [240, 768, 1080, 1440, 2160, 2880, 4320]) {
      for (const r of [0.5, 1, 1.25, 1.5, 2, 3]) {
        const s = targetSize(cw, ch, r, 1, 1);
        assert.ok(s.w * s.h <= PIXEL_BUDGET, cw + 'x' + ch + '@' + r + ' asks ' + s.w + 'x' + s.h);
      }
    }
  }
});

// bytes of the two scene targets (estimate) for a size and a rung
const BYTES: Array<[string, number, number, Rung, number]> = [
  ['the gate\'s case: 3840x2160, 4 samples, half-float, unbounded', 3840, 2160, RUNGS[0], 949.2],
  ['the same screen within the budget', 2880, 1620, RUNGS[0], 533.9],
  ['1080p, 4 samples, half-float', 1920, 1080, RUNGS[0], 237.3],
  ['the budget, 2 samples', 2880, 1620, RUNGS[1], 320.4],
  ['the budget, no multisampling', 2880, 1620, RUNGS[2], 106.8],
  ['the plainest rung (a quarter of the pixels, 8-bit)', 1440, 810, RUNGS[5], 17.8],
];
for (const [name, w, h, rung, mib] of BYTES) {
  test('bytes: ' + name + ' ~ ' + mib + ' MiB', function () {
    assert.equal(Math.round(targetBytes(w, h, rung) / MiB * 10) / 10, mib);
  });
}

test('bytes: the 4-sample color alone at 3840x2160 is the gate\'s 506 MiB, and 285 within the budget', function () {
  const colorOnly = function (w: number, h: number): number { return 2 * w * h * 4 * 8 / MiB; };
  assert.equal(Math.round(colorOnly(3840, 2160)), 506);
  assert.equal(Math.round(colorOnly(2880, 1620)), 285);
});

// The way down: which rung is chosen when the GPU refuses some, and the order it tries them in
interface Gpu { name: string; refuses: (r: Rung) => boolean; from?: number; chosen: number; tried: number }
const GPUS: Gpu[] = [
  { name: 'every rung completes: the first', refuses: function () { return false; }, chosen: 0, tried: 1 },
  { name: 'at most 2 samples for half-float', refuses: function (r) { return r.samples > 2; }, chosen: 1, tried: 2 },
  { name: 'no multisampling at all', refuses: function (r) { return r.samples > 0; }, chosen: 2, tried: 3 },
  { name: 'out of memory above half the pixels', refuses: function (r) { return r.pixels > 0.5; }, chosen: 3, tried: 4 },
  { name: 'out of memory above a quarter of the pixels', refuses: function (r) { return r.pixels > 0.25; }, chosen: 4, tried: 5 },
  { name: 'half-float color cannot be drawn into', refuses: function (r) { return r.float; }, chosen: 5, tried: 6 },
  { name: 'nothing completes: nothing can be drawn', refuses: function () { return true; }, chosen: -1, tried: 6 },
  { name: 'a later allocation starts where the last one settled', refuses: function () { return false; }, from: 2, chosen: 2, tried: 1 },
];
for (const g of GPUS) {
  test('the way down: ' + g.name, function () {
    const seen: Rung[] = [];
    const i = climbDown(g.from || 0, function (r) { seen.push(r); return !g.refuses(r); });
    assert.equal(i, g.chosen);
    assert.equal(seen.length, g.tried);
    // a fixed order: neither the samples nor the pixels ever go back up
    for (let k = 1; k < seen.length; k++) {
      assert.ok(seen[k].samples <= seen[k - 1].samples && seen[k].pixels <= seen[k - 1].pixels);
    }
  });
}

test('the way down: fewer samples first, then fewer pixels, then a plainer format', function () {
  const firstFewerPixels = RUNGS.findIndex(function (r) { return r.pixels < 1; });
  const firstPlain = RUNGS.findIndex(function (r) { return !r.float; });
  assert.ok(RUNGS.slice(0, firstFewerPixels).every(function (r, i, a) { return i === 0 || r.samples < a[i - 1].samples; }));
  assert.equal(RUNGS[firstFewerPixels - 1].samples, 0, 'pixels go only once the samples are gone');
  assert.ok(firstPlain > firstFewerPixels, 'the format goes last');
});
