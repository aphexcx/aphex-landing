// The guarded reload: a growing wait, then none; never a loop, also when the count cannot be kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countReload, readLog, reloadAfter, Store, takeRecovery, WAITS } from '../src/visualizer/recovery';

const MIN = 60 * 1000;
const NOW = 1795937695000;

const ROWS: Array<[string, number[] | null, number | null]> = [
  ['no reload yet: after 10 s of no picture', [], 10],
  ['one this hour: after a minute', [NOW - 5 * MIN], 60],
  ['two this hour: after five minutes', [NOW - 20 * MIN, NOW - 5 * MIN], 300],
  ['three this hour: never again', [NOW - 50 * MIN, NOW - 20 * MIN, NOW - 1 * MIN], null],
  ['four this hour: never again', [NOW - 55 * MIN, NOW - 50 * MIN, NOW - 20 * MIN, NOW - 1 * MIN], null],
  ['three, but the oldest over an hour ago: after five minutes', [NOW - 61 * MIN, NOW - 20 * MIN, NOW - 1 * MIN], 300],
  ['all over an hour ago: after 10 s again', [NOW - 3 * 60 * MIN, NOW - 2 * 60 * MIN, NOW - 61 * MIN], 10],
  ['a time in the future (the clock moved back) does not count as an hour ago', [NOW + 5 * MIN], 10],
  ['the count cannot be read: never', null, null],
];
for (const [name, log, want] of ROWS) {
  test('reload: ' + name, function () { assert.equal(reloadAfter(log, NOW), want); });
}

function store(): Store & { data: { [k: string]: string } } {
  const data: { [k: string]: string } = {};
  return {
    data, getItem: function (k) { return k in data ? data[k] : null; }, setItem: function (k, v) { data[k] = v; },
    removeItem: function (k) { delete data[k]; },
  };
}

test('reload: a page that keeps losing its picture reloads three times in an hour, then stops', function () {
  const s = store();
  let t = NOW, reloads = 0;
  for (let i = 0; i < 50; i++) { // a fresh page each time, which loses its picture at once
    const log = readLog(s);
    const wait = reloadAfter(log, t);
    if (wait === null) break;
    t += wait * 1000;
    assert.ok(countReload(s, log as number[], t));
    reloads++;
  }
  assert.equal(reloads, WAITS.length);
  assert.equal(reloadAfter(readLog(s), t), null);
  assert.equal(reloadAfter(readLog(s), t + 61 * MIN), WAITS[0], 'an hour later it may try again');
});

test('reload: storage that throws (a private window): no reload at all', function () {
  const no = function (): never { throw new Error('SecurityError'); };
  const bad: Store = { getItem: no, setItem: no, removeItem: no };
  assert.equal(readLog(bad), null);
  assert.equal(reloadAfter(readLog(bad), NOW), null);
  assert.equal(countReload(bad, [], NOW), false);
  assert.equal(countReload(null, [], NOW), false);
});

test('reload: storage that drops what is written: the reload is not counted, so not made', function () {
  const lossy: Store = { getItem: function () { return null; }, setItem: function () { /* full */ }, removeItem: function () { /* */ } };
  assert.equal(countReload(lossy, [], NOW), false);
});

test('reload: a garbled log counts as empty', function () {
  const s = store();
  s.data['aphex-live-reloads'] = '{"x":1}';
  assert.deepEqual(readLog(s), []);
  s.data['aphex-live-reloads'] = 'not json';
  assert.equal(readLog(s), null);
  s.data['aphex-live-reloads'] = '[1, "2", null, ' + NOW + ']';
  assert.deepEqual(readLog(s), [1, NOW]);
});

test('reload: the page a recovery reload opens goes straight to the show, however long it took; once', function () {
  const s = store();
  assert.equal(takeRecovery(s), false, 'a page opened by hand starts in setup');
  assert.ok(countReload(s, [], NOW));
  assert.equal(takeRecovery(s), true, 'the reloaded page: straight to the show');
  assert.equal(takeRecovery(s), false, 'the page opened by hand after it, even a second later: setup');
  assert.equal(readLog(s)!.length, 1, 'the count stays');
  assert.equal(takeRecovery(null), false);
});
