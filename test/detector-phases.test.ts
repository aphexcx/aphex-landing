// The detector sweep's verdict on one hop phase (scripts/phase-judge.mjs), on small made-up shard outputs: the sweep is
// red when it did not run or could not compare (PR 101 round 2, the gate's major 2), and green only when every shard
// ran this time, recorded every row it chose, and the base (when asked for) was there and fully compared.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
// A plain ES module beside the sweep script (no types)
// @ts-ignore
import { judgePhase } from '../scripts/phase-judge.mjs';

interface R { name: string; failures: string[]; kinds: string[]; excused: boolean }
const ok = function (name: string): R { return { name: name, failures: [], kinds: [], excused: false }; };
const fail = function (name: string, kind: string): R { return { name: name, failures: [kind + ' failed'], kinds: [kind], excused: false }; };
const STAMP = 'run-7';
interface Shard { code: number; results: R[] | null; meta: { stamp: string; expected: number } | null }
function shard(results: R[] | null, o: { code?: number; stamp?: string; expected?: number } = {}): Shard {
  return { code: o.code === undefined ? 0 : o.code, results: results, meta: results ? { stamp: o.stamp || STAMP, expected: o.expected === undefined ? results.length : o.expected } : null };
}

interface Case { name: string; shards: Shard[]; base?: R[] | null; bad: boolean; says?: RegExp }
const CASES: Case[] = [
  { name: 'every shard ran this time and recorded every row it chose: green', shards: [shard([ok('a')]), shard([ok('b')])], bad: false },
  { name: 'a row FAILs: red, and the FAIL is named', shards: [shard([fail('a', 'rest')], { code: 1 }), shard([ok('b')])], bad: true, says: /a/ },
  { name: 'a shard exited non-zero with no FAIL recorded', shards: [shard([ok('a')], { code: 1 }), shard([ok('b')])], bad: true, says: /shard 0.*exited 1/ },
  { name: 'a shard wrote no table', shards: [shard(null, { code: 1 }), shard([ok('b')])], bad: true, says: /shard 0.*no table/ },
  { name: 'a shard\'s table is an earlier run\'s (stale stamp)', shards: [shard([ok('a')], { stamp: 'run-6' }), shard([ok('b')])], bad: true, says: /shard 0.*run-6/ },
  { name: 'a row threw before it was recorded (fewer rows than the shard chose)', shards: [shard([ok('a')], { expected: 2, code: 1 }), shard([ok('b')])], bad: true, says: /shard 0.*1 of 2/ },
  { name: '--base asked for and absent', shards: [shard([ok('a')])], base: null, bad: true, says: /no base/ },
  { name: 'a row of the base missing here', shards: [shard([ok('a')]), shard([ok('b')])], base: [ok('a'), ok('b'), ok('c')], bad: true, says: /c/ },
  { name: 'invariant A: a row right on the base fails here', shards: [shard([fail('a', 'peak')], { code: 1 })], base: [ok('a')], bad: true, says: /a/ },
  { name: 'the base compared in full, nothing worse: green', shards: [shard([ok('a')]), shard([ok('b')])], base: [ok('a'), fail('b', 'rest')], bad: false },
];

for (const c of CASES) {
  test('detector-phases verdict: ' + c.name, function () {
    const v = judgePhase({ stamp: STAMP, shards: c.shards, base: c.base });
    const said = v.problems.concat(v.fails.map(function (r: R) { return 'FAIL ' + r.name; }), v.invA ? v.invA.rows.map(function (r: R) { return 'invariant A ' + r.name; }) : []).join('\n');
    assert.equal(v.bad > 0, c.bad, c.name + ': bad ' + v.bad + ' (' + said + ')');
    if (c.says) assert.match(said, c.says);
  });
}

// The limit table's writer (scripts/phase-judge.mjs limitTableFrom): only the checks a row fails beyond its own limit,
// only at the phases where it fails them, never a check the base passes (a regression is not a limit)
// @ts-ignore
import { limitTableFrom } from '../scripts/phase-judge.mjs';
interface W extends R { own: string[] }
const w = function (name: string, kinds: string[], own: string[] = []): W { return { name: name, failures: kinds.map(function (k) { return k + ' failed'; }), kinds: kinds, excused: false, own: own }; };
function sweep(perPhase: (k: number) => W[]): { [k: string]: W[] } { const o: { [k: string]: W[] } = {}; for (let k = 0; k < 8; k++) o[k] = perPhase(k); return o; }

test('limit table: a row failing at two phases gets those phases only, with the checks it fails there', function () {
  const t = limitTableFrom(sweep(function (k) { return [w('late bass @128', k === 1 ? ['peak', 'drop'] : k === 2 ? ['peak'] : []), w('steady @120', [])]; }), null);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.table.cells, [{ row: 'late bass @128', limit: 'LIM_HOP_PHASE', phases: { 1: ['drop', 'peak'], 2: ['peak'] } }]);
});
test('limit table: a check the row\'s own limit excuses is not the table\'s', function () {
  const t = limitTableFrom(sweep(function (k) { return [w('compressed @140', k === 3 ? ['phase', 'rest'] : ['phase'], ['phase']), w('swell', ['drop'], ['*'])]; }), null);
  assert.deepEqual(t.table.cells, [{ row: 'compressed @140', limit: 'LIM_HOP_PHASE', phases: { 3: ['rest'] } }]);
});
test('limit table: with a base, a check the base passes is a regression and is not written', function () {
  const head = sweep(function (k) { return [w('M1 class 1: snares', ['rest']), w('kick-only guard: cut', k === 4 ? ['peak'] : [])]; });
  const base = sweep(function () { return [w('M1 class 1: snares', ['rest']), w('kick-only guard: cut', [])]; });
  const t = limitTableFrom(head, null, base);
  assert.deepEqual(t.table.cells.map(function (c: { row: string; limit: string }) { return c.row + ' ' + c.limit; }), ['M1 class 1: snares LIM_PERCUSSION']);
  assert.match(t.problems.join('\n'), /phase 4: kick-only guard: cut fails peak, which the base passes/);
});
