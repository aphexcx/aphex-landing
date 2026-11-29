// /live/'s ?q= option: a value that is not a number counts as absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixedQuality } from '../src/visualizer/options';

const ROWS: Array<[string | null, number | null]> = [
  [null, null],      // no q: automatic quality
  ['auto', null],
  ['', null],
  ['high', null],
  ['NaN', null],
  ['Infinity', null],
  ['0.5', 0.5],
  ['1', 1],
  ['0.1', 0.3],      // clamped to 0.3..1
  ['2', 1],
  ['.75', 0.75],
  [' 0.5 ', 0.5],
  ['1foo', null],
  ['50%', null],
];

for (const [q, want] of ROWS) {
  test('?q=' + q + ' gives ' + (want === null ? 'automatic quality' : want), function () {
    assert.equal(fixedQuality(q), want);
  });
}
