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
interface Shard { code: number; results: R[] | null; meta: { stamp: string; expected: number; total?: number } | null }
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
    // Each shard also says how many rows the whole table has: here every row its shards chose
    const total = c.shards.reduce(function (n, s) { return n + (s.meta ? s.meta.expected : 0); }, 0);
    for (const s of c.shards) if (s.meta && s.meta.total === undefined) s.meta.total = total;
    const v = judgePhase({ stamp: STAMP, shards: c.shards, base: c.base });
    const said = v.problems.concat(v.fails.map(function (r: R) { return 'FAIL ' + r.name; }), v.invA ? v.invA.rows.map(function (r: R) { return 'invariant A ' + r.name; }) : []).join('\n');
    assert.equal(v.bad > 0, c.bad, c.name + ': bad ' + v.bad + ' (' + said + ')');
    if (c.says) assert.match(said, c.says);
  });
}

// The limit table's writer (scripts/phase-judge.mjs limitTableFrom): only the checks a row fails beyond its own limit,
// only at the phases where it fails them, never a check the base passes (a regression is not a limit)
// @ts-ignore
import { limitFor, limitTableFrom, spareTrades } from '../scripts/phase-judge.mjs';
interface W extends R { own: string[] }
const w = function (name: string, kinds: string[], own: string[] = []): W { return { name: name, failures: kinds.map(function (k) { return k + ' failed'; }), kinds: kinds, excused: false, own: own }; };
function sweep(perPhase: (k: number) => W[]): { [k: string]: W[] } { const o: { [k: string]: W[] } = {}; for (let k = 0; k < 8; k++) o[k] = perPhase(k); return o; }
/** The limit table as it is now (the writer takes its limits' names and its note): here an empty one. */
const PREV = { _how: 'the limit table (made up)', cells: [] };

test('limit table: a row failing at two phases gets those phases only, with the checks it fails there', function () {
  const t = limitTableFrom(sweep(function (k) { return [w('late bass @128', k === 1 ? ['peak', 'drop'] : k === 2 ? ['peak'] : []), w('steady @120', [])]; }), PREV);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.table.cells, [{ row: 'late bass @128', limit: 'LIM_HOP_PHASE', phases: { 1: ['drop', 'peak'], 2: ['peak'] } }]);
});
test('limit table: a check the row\'s own limit excuses is not the table\'s', function () {
  const t = limitTableFrom(sweep(function (k) { return [w('compressed @140', k === 3 ? ['phase', 'rest'] : ['phase'], ['phase']), w('swell', ['drop'], ['*'])]; }), PREV);
  assert.deepEqual(t.table.cells, [{ row: 'compressed @140', limit: 'LIM_HOP_PHASE', phases: { 3: ['rest'] } }]);
});
test('limit table: with a base, a check the base passes is a regression and is not written', function () {
  const head = sweep(function (k) { return [w('M1 class 1: snares', ['rest']), w('kick-only guard: cut', k === 4 ? ['peak'] : [])]; });
  const base = sweep(function () { return [w('M1 class 1: snares', ['rest']), w('kick-only guard: cut', [])]; });
  const t = limitTableFrom(head, PREV, base);
  assert.deepEqual(t.table.cells.map(function (c: { row: string; limit: string }) { return c.row + ' ' + c.limit; }), ['M1 class 1: snares LIM_PERCUSSION']);
  assert.match(t.problems.join('\n'), /phase 4: kick-only guard: cut fails peak, which the base passes/);
});

// PR 101 round 3, ONE CLASS: nothing is written from a run with a problem, and a comparison that was asked for and
// cannot be made is a problem, never a skip. The sweep's last step (scripts/phase-files.mjs settle: judge every phase,
// then write) on made-up shard outputs in a temp folder, the options (parseOptions), the shards' environment
// (shardEnv) and the limit table's load (applyLimitTable). Each case names the place it holds; the controls show
// that a clean run still writes.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
// @ts-ignore
import { formatTable, parseOptions, shardEnv, status, verdictCell } from '../scripts/phase-judge.mjs';
// @ts-ignore
import { settle } from '../scripts/phase-files.mjs';
import { applyLimitTable, Row } from './harness/rows';

interface FR { name: string; failures: string[]; kinds: string[]; excused: boolean; own?: string[]; table?: string[]; spare?: string[]; limit?: string }
const fr = function (name: string, kinds: string[], own: string[] = []): FR {
  return { name: name, failures: kinds.map(function (k) { return k + ' failed'; }), kinds: kinds, excused: own.indexOf('*') >= 0 && kinds.length > 0, own: own, table: [], spare: [] };
};
const threw = function (name: string): FR { return { name: name, failures: ['the row threw: Error: made up'], kinds: ['threw'], excused: false }; };
/** The rows as the writer's shards record them (no table applied: a check main fails beyond the row's own limit is a FAIL). */
function world(k: number): FR[] {
  return [fr('steady @120', []), fr('late bass @128', k === 1 ? ['peak', 'drop'] : k === 2 ? ['peak'] : []), fr('M1 class 1: snares @128', ['rest']), fr('swell', ['drop'], ['*'])];
}
/** The same rows as a sweep with the table applied records them (each check beyond the row's own limit excused by the table). */
function checked(k: number): FR[] {
  return world(k).map(function (r) {
    const beyond = r.kinds.filter(function (x) { return (r.own || []).indexOf('*') < 0 && (r.own || []).indexOf(x) < 0; });
    return beyond.length ? Object.assign({}, r, { excused: true, table: beyond }) : r;
  });
}
const EVERY = [0, 1, 2, 3, 4, 5, 6, 7];
const atAll = function (kinds: string[]): { [k: string]: string[] } { const o: { [k: string]: string[] } = {}; for (const k of EVERY) o[k] = kinds; return o; };
const EXACT = [{ row: 'late bass @128', limit: 'LIM_HOP_PHASE', phases: { 1: ['drop', 'peak'], 2: ['peak'] } }, { row: 'M1 class 1: snares @128', limit: 'LIM_PERCUSSION', phases: atAll(['rest']) }];
const HOW = 'the limit table (made up for the test)';
const TABLES: { [k: string]: string } = {
  exact: formatTable(HOW, EXACT),
  // An older table: the sweep's own would differ, so a table written by mistake can be seen on disk
  outdated: formatTable(HOW, [{ row: 'late bass @128', limit: 'LIM_HOP_PHASE', phases: { 1: ['drop', 'peak'] } }, EXACT[1]]),
  // A row renamed since the table was written (the table names the old name)
  renamed: formatTable(HOW, [{ row: 'late bass @128 (old name)', limit: 'LIM_HOP_PHASE', phases: { 1: ['drop', 'peak'], 2: ['peak'] } }, EXACT[1]]),
  broken: '<<<<<<< HEAD\n' + formatTable(HOW, EXACT) + '=======\n',
};
const STAMP3 = 'run-9';
interface FShard { code: number; results: FR[] | null; meta: { stamp: string; expected: number; recorded: number; total: number; only: string } | null }
/** Two shards' outputs of a whole table (row j in shard j % 2), each as the shard leaves them. */
function shardsOf(rows: FR[], o: { crash?: number; stamp?: string } = {}): FShard[] {
  return [0, 1].map(function (i) {
    if (o.crash === i) return { code: 1, results: null, meta: null };
    const mine = rows.filter(function (_, j) { return j % 2 === i; });
    return { code: mine.some(function (r) { return status(r) === 'FAIL'; }) ? 1 : 0, results: mine,
      meta: { stamp: o.stamp || STAMP3, expected: mine.length, recorded: mine.length, total: rows.length, only: '' } };
  });
}
interface Tmp { dir: string; out: string; tableFile: string; tableText: string }
interface Out { said: string; bad: boolean; /** settle ran under --write-limits */ write?: boolean }
interface Sweep { label?: string; base?: string; phases?: number[]; write?: boolean; check?: boolean; shards?: (k: number) => FShard[] | undefined }
function sweep3(t: Tmp, s: Sweep): Out {
  const phases = s.phases || EVERY;
  const shards: { [k: string]: FShard[] } = {};
  for (const k of phases) {
    const x = s.shards ? s.shards(k) : shardsOf(s.check ? checked(k) : world(k));
    if (x) shards[k] = x;
  }
  const r = settle({ dir: t.out, tableFile: t.tableFile, tableText: t.tableText, label: s.label || 'main', base: s.base || '', phases: phases,
    writeLimits: !!s.write, checkLimits: !!s.check, stamp: STAMP3, shards: shards });
  return { said: r.lines.join('\n'), bad: r.bad > 0, write: !!s.write };
}
function opts(argv: string[], env: { [k: string]: string } = {}): Out {
  const p = parseOptions(argv, env);
  return { said: p.problems.join('\n'), bad: p.problems.length > 0 };
}
const put = function (t: Tmp, rel: string, rows: FR[]): void { fs.writeFileSync(path.join(t.dir, rel), JSON.stringify(rows)); };
const NOW_ROWS = [{ name: 'steady @120' }, { name: 'late bass @128' }] as unknown as Row[];
const GONE = { cells: [{ row: 'gone row', limit: 'LIM_HOP_PHASE', phases: { 0: ['peak'] } }] };
function load(env: { [k: string]: string }): Out {
  const rs = NOW_ROWS.map(function (r) { return Object.assign({}, r); });
  try { applyLimitTable(rs, 0, GONE, env); } catch (e) { return { said: String(e), bad: true }; }
  return { said: 'loaded; phaseLimit on ' + rs.filter(function (r) { return r.phaseLimit; }).length + ' rows', bad: false };
}

type FileWant = 'same' | 'absent' | 'written';
interface Case3 { name: string; table?: string; before?: (t: Tmp) => void; act: (t: Tmp) => Out; bad: boolean; says?: RegExp[]; never?: RegExp; files?: { [rel: string]: FileWant }; after?: (t: Tmp) => void }
const CASES3: Case3[] = [
  // Controls: a clean run writes (the writer's run: its FAILs are the new table's cells, not a red)
  { name: 'control: a clean --write-limits run writes every phase table and the new limit table', act: function (t) { return sweep3(t, { write: true }); }, bad: false,
    files: { 'phase/main-p0.json': 'written', 'phase/main-p7.json': 'written', 'limit-table.json': 'written' },
    after: function (t) { assert.deepEqual(JSON.parse(fs.readFileSync(t.tableFile, 'utf8')).cells, EXACT); } },
  { name: 'control: a clean --check-limits run with --base: green, the phase tables written, the limit table untouched', table: 'exact',
    act: function (t) { return sweep3(t, { check: true, base: 'old' }); }, bad: false, files: { 'phase/main-p3.json': 'written', 'limit-table.json': 'same' } },
  // (a) the gate's major: --write-limits wrote the table whatever the run's problems
  { name: '(a) --write-limits and a crashed shard: the limit table byte-identical, that phase\'s table not written',
    act: function (t) { return sweep3(t, { write: true, shards: function (k) { return shardsOf(world(k), { crash: k === 3 ? 1 : undefined }); } }); }, bad: true,
    says: [/phase 3: shard 1 of 2: no table/, /limit table NOT written/], files: { 'limit-table.json': 'same', 'phase/main-p3.json': 'absent', 'phase/main-p2.json': 'written' } },
  { name: '(b) --write-limits with --phases 0,1: the limit table not written', act: function (t) { return sweep3(t, { write: true, phases: [0, 1] }); }, bad: true,
    says: [/all 8 phases/], files: { 'limit-table.json': 'same' } },
  // (c) the gate's major: --base asked for and a base phase missing skipped the regression guard
  { name: '(c) --base asked for, its table at phase 5 missing: a problem, that phase\'s table and the limit table not written',
    before: function (t) { fs.rmSync(path.join(t.out, 'old-p5.json')); }, act: function (t) { return sweep3(t, { write: true, base: 'old' }); }, bad: true,
    says: [/phase 5: no base table/], files: { 'limit-table.json': 'same', 'phase/main-p5.json': 'absent', 'phase/main-p4.json': 'written' } },
  { name: '(c) the writer: --base asked for and base[5] absent gives a problem and no cells from phase 5',
    act: function () {
      const head: { [k: string]: FR[] } = {}, base: { [k: string]: FR[] } = {};
      for (const k of EVERY) { head[k] = world(k); if (k !== 5) base[k] = world(k); }
      const w = limitTableFrom(head, JSON.parse(TABLES.exact), base);
      const at5 = w.table.cells.filter(function (c: { phases: { [k: string]: string[] } }) { return c.phases['5']; }).length;
      return { said: w.problems.join('\n') + (at5 ? '\nCELLS AT PHASE 5: ' + at5 : ''), bad: w.problems.length > 0 };
    }, bad: true, says: [/phase 5: no base table/], never: /CELLS AT PHASE 5/ },
  // (d) minor 3: a row that threw is named as one, and nothing is written from its run
  { name: '(d) a row that threw, under --write-limits: the limit table not written, the problem says it threw',
    act: function (t) { return sweep3(t, { write: true, shards: function (k) { return shardsOf(world(k).concat([k === 2 ? threw('late sub @140') : fr('late sub @140', [])])); } }); }, bad: true,
    says: [/phase 2: late sub @140 threw/], never: /has no `own`/, files: { 'limit-table.json': 'same' } },
  // (e) a phase with a problem leaves <label>-p<k>.json as it was (a later --base cannot read a short or foreign table)
  { name: '(e) a phase whose shard table is another run\'s neither writes nor overwrites its phase table',
    before: function (t) { fs.writeFileSync(path.join(t.out, 'main-p4.json'), 'EARLIER'); },
    act: function (t) { return sweep3(t, { shards: function (k) { return shardsOf(checked(k), { stamp: k === 4 ? 'run-6' : undefined }); } }); }, bad: true,
    says: [/phase 4: shard 0 of 2: its table is from run run-6/], files: { 'phase/main-p4.json': 'same', 'phase/main-p3.json': 'written' } },
  { name: '(e) a phase with a crashed shard writes no phase table',
    act: function (t) { return sweep3(t, { shards: function (k) { return shardsOf(checked(k), { crash: k === 4 ? 0 : undefined }); } }); }, bad: true,
    says: [/phase 4: shard 0 of 2: no table/], files: { 'phase/main-p4.json': 'absent', 'phase/main-p5.json': 'written' } },
  // (f) minor 5: each option refused by name (an option's default is never a silent skip)
  { name: '(f) --base with no value', act: function () { return opts(['--base']); }, bad: true, says: [/--base needs a value/] },
  { name: '(f) --base followed by another option', act: function () { return opts(['--base', '--write-limits']); }, bad: true, says: [/--base needs a value/] },
  { name: '(f) --phases ""', act: function () { return opts(['--phases', '']); }, bad: true, says: [/--phases "": an empty phase/] },
  { name: '(f) --phases 1,,2', act: function () { return opts(['--phases', '1,,2']); }, bad: true, says: [/--phases "1,,2": an empty phase/] },
  { name: '(f) --phases 0,0', act: function () { return opts(['--phases', '0,0']); }, bad: true, says: [/--phases "0,0": phase 0 twice/] },
  { name: '(f) control (refused on 0ca5eeb too): --phases 8', act: function () { return opts(['--phases', '8']); }, bad: true, says: [/0 to 7/] },
  { name: '(f) an unknown option (--check-limit, a typo that skipped the table\'s check)', act: function () { return opts(['--check-limit']); }, bad: true, says: [/unknown option "--check-limit"/] },
  { name: '(f) --write-limits and --check-limits together', act: function () { return opts(['--write-limits', '--check-limits']); }, bad: true, says: [/not both/] },
  { name: '(f) --write-limits on some phases', act: function () { return opts(['--write-limits', '--phases', '0,1']); }, bad: true, says: [/--write-limits needs all 8 phases/] },
  { name: '(f) --label with no value', act: function () { return opts(['--label']); }, bad: true, says: [/--label needs a value/] },
  { name: '(f) --label that leaves dist/phase', act: function () { return opts(['--label', '../x']); }, bad: true, says: [/--label "\.\.\/x"/] },
  { name: '(f) control (refused on 0ca5eeb too): --shards 0', act: function () { return opts(['--shards', '0']); }, bad: true, says: [/--shards/] },
  { name: '(f) ROWS set in the environment (the sweep runs the whole table)', act: function () { return opts([], { ROWS: 'late' }); }, bad: true, says: [/ROWS/] },
  { name: '(f) control: the groove lane\'s command is taken as it is written',
    act: function () {
      const p = parseOptions(['--label', 'main', '--shards', '4', '--write-limits', '--base', 'old'], {});
      assert.deepEqual(p.o, { label: 'main', shards: 4, phases: EVERY, base: 'old', writeLimits: true, checkLimits: false });
      return { said: p.problems.join('\n'), bad: p.problems.length > 0 };
    }, bad: false },
  // (g) minor 2: a row renamed or removed while the table names it
  { name: '(g) the writer regenerates a table that names a renamed row, with no edit by hand', table: 'renamed', act: function (t) { return sweep3(t, { write: true }); }, bad: false,
    says: [/out of the table .*: late bass @128 \(old name\)/, /new in the table: late bass @128 \(LIM_HOP_PHASE\)/], files: { 'limit-table.json': 'written' },
    after: function (t) { assert.deepEqual(JSON.parse(fs.readFileSync(t.tableFile, 'utf8')).cells, EXACT); } },
  { name: '(g) without --write-limits the load still fails by name', act: function () { return load({}); }, bad: true, says: [/no row named gone row/] },
  { name: '(g) the writer\'s shards load the rows without the old table (NO_LIMIT_TABLE=1)', act: function () { return load({ NO_LIMIT_TABLE: '1' }); }, bad: false, says: [/phaseLimit on 0 rows/] },
  { name: '(g) the shards\' environment: NO_LIMIT_TABLE=1 under --write-limits only, never inherited',
    act: function () {
      const w = shardEnv({ PATH: '/bin' }, 3, 1, { label: 'main', shards: 4, writeLimits: true }, 'st');
      const n = shardEnv({ PATH: '/bin', NO_LIMIT_TABLE: '1' }, 3, 1, { label: 'main', shards: 4, writeLimits: false }, 'st');
      return { said: 'write ' + w.NO_LIMIT_TABLE + ', other ' + n.NO_LIMIT_TABLE + ', SHARD ' + w.SHARD + ', PAD8 ' + w.PAD8, bad: false };
    }, bad: false, says: [/^write 1, other undefined, SHARD 1\/4, PAD8 3$/] },
  // The rest of the class (the sweep's own list): every read that can be missing, stale or short, every skip
  { name: 'a row of the head missing from the base (a short base): a problem, not a row left out of invariant A', table: 'exact',
    before: function (t) { put(t, 'phase/old-p6.json', world(6).filter(function (r) { return r.name !== 'late bass @128'; })); },
    act: function (t) { return sweep3(t, { check: true, base: 'old' }); }, bad: true,
    says: [/phase 6: a row here is missing from the base: late bass @128/], files: { 'phase/main-p6.json': 'absent', 'limit-table.json': 'same' } },
  { name: 'a row of the base that threw: a problem (no verdict to compare)', table: 'exact',
    before: function (t) { put(t, 'phase/old-p2.json', world(2).map(function (r) { return r.name === 'steady @120' ? threw(r.name) : r; })); },
    act: function (t) { return sweep3(t, { check: true, base: 'old' }); }, bad: true, says: [/phase 2: a row of the base threw: steady @120/] },
  { name: 'the limit table changed on disk during the sweep: not written over',
    before: function (t) { fs.writeFileSync(t.tableFile, TABLES.renamed); }, act: function (t) { return sweep3(t, { write: true }); }, bad: true,
    says: [/limit table changed during the sweep/], files: { 'limit-table.json': 'same' } },
  { name: 'the limit table cannot be read (a merge left its markers): not written over', table: 'broken', act: function (t) { return sweep3(t, { write: true }); }, bad: true,
    says: [/limit table .*could not be read/], files: { 'limit-table.json': 'same' } },
  { name: 'the limit table cannot be read, under --check-limits: named', table: 'broken', act: function (t) { return sweep3(t, { check: true }); }, bad: true,
    says: [/limit table .*could not be read/] },
  { name: 'a shard ran a part of the table (ROWS): a problem, its phase not written', table: 'exact',
    act: function (t) {
      return sweep3(t, { shards: function (k) {
        const sh = shardsOf(checked(k));
        if (k === 0) for (const s of sh) { s.results = s.results!.filter(function (r) { return /late|steady/.test(r.name); }); s.meta!.expected = s.meta!.recorded = s.results.length; s.meta!.only = 'late|steady'; }
        return sh;
      } });
    }, bad: true, says: [/phase 0: shard 0 of 2: ran only the rows ROWS=late\|steady chose/], files: { 'phase/main-p0.json': 'absent', 'phase/main-p1.json': 'written' } },
  { name: 'the shards chose fewer rows than the table has: a problem', table: 'exact',
    act: function (t) { return sweep3(t, { shards: function (k) { const sh = shardsOf(checked(k)); if (k === 6) for (const s of sh) s.meta!.total = 5; return sh; } }); }, bad: true,
    says: [/phase 6: the shards chose 4 of the table's 5 rows/], files: { 'phase/main-p6.json': 'absent' } },
  { name: 'a phase no shard ran: a problem, not an empty green phase', table: 'exact',
    act: function (t) { return sweep3(t, { shards: function (k) { return k === 7 ? undefined : shardsOf(checked(k)); } }); }, bad: true,
    says: [/phase 7: no shard ran/], files: { 'phase/main-p7.json': 'absent' } },
  { name: 'a row of the head that threw: a problem, its phase not written (a later --base would read it as main\'s FAIL)',
    act: function (t) { return sweep3(t, { shards: function (k) { return shardsOf(checked(k).concat([k === 2 ? threw('late sub @140') : fr('late sub @140', [])])); } }); }, bad: true,
    says: [/phase 2: late sub @140 threw/], files: { 'phase/main-p2.json': 'absent', 'phase/main-p1.json': 'written' } },
  { name: 'a row recorded twice: a problem (a comparison by name would see one of them)',
    act: function (t) { return sweep3(t, { shards: function (k) { return shardsOf(k === 1 ? checked(1).concat([fr('steady @120', [])]) : checked(k)); } }); }, bad: true,
    says: [/phase 1: a row recorded twice: steady @120/], files: { 'phase/main-p1.json': 'absent' } },
  // Minor 4: a row red only for a spare excuse says so wherever its verdict is printed
  { name: 'minor 4: the invariant A log names a spare excuse',
    act: function (t) {
      return sweep3(t, { base: 'old', shards: function (k) {
        return shardsOf(checked(k).map(function (r) { return k === 3 && r.name === 'steady @120' ? Object.assign({}, r, { table: ['peak'], spare: ['peak'] }) : r; }));
      } });
    }, bad: true, says: [/ {4}- steady @120: spare excuse peak/] },
  { name: 'minor 4: the markdown verdict of a row red only for a spare excuse', act: function () { return { said: verdictCell({ name: 'x', failures: [], kinds: [], excused: false, spare: ['peak'], limit: '' }), bad: false }; },
    bad: false, says: [/^FAIL: spare excuse peak$/] },
  // Round 4 (the gate's round 3 major): the value that makes the run red is the value that decides the write. A row
  // with its own limit, ok on the base and 'limit' here, is an invariant A row and no problem (the writer strips the
  // row's own checks before it compares): the run is red, so the limit table is not written; the phase table is
  { name: '(round 4) --write-limits --base: an own-limited row ok on the base and limit here at phase 2 (invariant A, no problem): red, the limit table byte-identical',
    before: function (t) { for (const k of EVERY) put(t, 'phase/old-p' + k + '.json', world(k).concat([fr('cut groove @128', [], ['phase'])])); },
    act: function (t) {
      return sweep3(t, { write: true, base: 'old', shards: function (k) {
        return shardsOf(world(k).concat([k === 2 ? Object.assign(fr('cut groove @128', ['phase'], ['phase']), { excused: true }) : fr('cut groove @128', [], ['phase'])]));
      } });
    }, bad: true, says: [/INVARIANT A vs old at phase 2\/8: rows 1/, /limit table NOT written/], never: /PROBLEM/,
    files: { 'limit-table.json': 'same', 'phase/main-p2.json': 'written' } },
  // Round 4, minor 2: a base row that is missing or threw is named as such by the writer, never as a check it passes
  { name: '(round 4, minor 2) the writer names a base row that is missing or threw as such',
    act: function () {
      const head: { [k: string]: FR[] } = {}, base: { [k: string]: FR[] } = {};
      for (const k of EVERY) {
        head[k] = world(k);
        base[k] = k === 1 ? world(1).filter(function (r) { return r.name !== 'late bass @128'; }) : k === 2 ? world(2).map(function (r) { return r.name === 'late bass @128' ? threw(r.name) : r; }) : world(k);
      }
      const w = limitTableFrom(head, JSON.parse(TABLES.exact), base);
      return { said: w.problems.join('\n'), bad: w.problems.length > 0 };
    }, bad: true, says: [/phase 1: late bass @128 has no row in the base/, /phase 2: late bass @128: its row in the base threw/], never: /late bass @128 fails \w+, which the base passes/ },
];

function snapshot(dir: string): Map<string, Buffer> {
  const m = new Map<string, Buffer>();
  (function walk(rel: string): void {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(r); else m.set(r, fs.readFileSync(path.join(dir, r)));
    }
  })('');
  return m;
}

/** Runs a case in a temp folder of its own: the limit table, the base's tables, the case's own setup, then its act. */
function inTemp(c: Case3, fn: (t: Tmp, r: Out, was: Map<string, Buffer>) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-r3-'));
  try {
    const t: Tmp = { dir: dir, out: path.join(dir, 'phase'), tableFile: path.join(dir, 'limit-table.json'), tableText: TABLES[c.table || 'outdated'] };
    fs.mkdirSync(t.out);
    fs.writeFileSync(t.tableFile, t.tableText);
    for (const k of EVERY) put(t, 'phase/old-p' + k + '.json', world(k));
    if (c.before) c.before(t);
    const was = snapshot(dir);
    fn(t, c.act(t), was);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

for (const c of CASES3) {
  test('nothing written from a run with a problem: ' + c.name, function () {
    inTemp(c, function (t, r, was) {
      // The files first (what a run with a problem must not write), then the verdict, then the words
      for (const rel of Object.keys(c.files || {})) {
        const f = path.join(t.dir, rel), want = c.files![rel];
        const now = fs.existsSync(f) ? fs.readFileSync(f) : null, before = was.get(rel) || null;
        if (want === 'absent') assert.equal(now, null, rel + ' was written');
        else if (want === 'same') assert.ok(before !== null && now !== null && before.equals(now), rel + ' changed (or is gone)');
        else assert.ok(now !== null && (before === null || !before.equals(now)), rel + ' was not written');
      }
      assert.equal(r.bad, c.bad, c.name + ': bad ' + r.bad + '\n' + r.said);
      for (const re of c.says || []) assert.match(r.said, re);
      if (c.never) assert.doesNotMatch(r.said, c.never);
      if (c.after) c.after(t);
    });
  });
}

// Round 4, the general form: every case above where settle() is red under --write-limits leaves the limit table
// byte-identical (whatever made it red: a problem, an invariant A row, or anything added later)
test('nothing written from a run with a problem: (round 4) every red --write-limits run of the table above leaves the limit table byte-identical', function () {
  const red: string[] = [];
  for (const c of CASES3) {
    inTemp(c, function (t, r, was) {
      if (!r.write || !r.bad) return;
      red.push(c.name);
      assert.ok(was.get('limit-table.json')!.equals(fs.readFileSync(t.tableFile)), c.name + ': the limit table was written by a red --write-limits run');
    });
  }
  assert.ok(red.length >= 7, 'red --write-limits runs in the table: ' + red.length + '\n' + red.join('\n'));
});

// PR 102 (the groove unheard): THE TRADE LIST. A detector change that makes some rows worse on purpose names them in
// test/harness/rows.ts (TRADES: a limit of the table -> the rows it trades); each row the shards record carries its
// trade's limit (`trade`). Under --base, from that one list:
//   a. a listed row worse than the base at a phase (a check beyond its own limit the base passes there): its checks
//      there become a cell of the trade's limit at that phase; it is an accepted trade, not an invariant A row and not
//      a regression problem, in the write run and in a plain --base run alike;
//   b. a row not on the list that gets worse: a regression, as ever (an invariant A row, a problem, red, nothing written);
//   c. a listed row worse at no phase: a problem (a spare acceptance, as a spare excuse is);
//   d. worse at 3 of 8 phases: cells at those 3 only;
//   e. a listed row that also fails a check the base fails too: where it is not worse (phase 3) that check is a cell
//      of the row's usual limit, as for any row (main the same); where it is worse (phase 6) the row's one excuse at
//      that phase is the trade's, and the check main fails too goes with it (a row has one excuse per phase).
//   g. (PR 102's gate, minor 3) a base row that threw at a phase: no comparison there (no accepted trade, no cell), and
//      a row with such a phase gets no spare verdict (not every base phase is there for it);
//   h. a trade merged before (the list is a PR's own: once merged, its rows come off it and live on as cells of its
//      limit): off the list, they keep their limit's name under --base and are no problem; and a new cell of a row of
//      the merged trade's class with no name before (the 4 Hz two-tone row once its own limit excuses only its late
//      drop: PR 102's gate, minor 4) gets that limit's name from limitFor, by the row's name;
//   i. (PR 77) a new list beside a merged trade's cells: the new list's rows take its own limit where they are
//      worse than the base, and the merged trade's rows keep theirs.
interface TR extends FR { trade?: string }
const TRADE = 'LIM_LANE_TRADE', KICK_TRADE = 'LIM_KICK_ONLY';
const tr = function (name: string, kinds: string[]): TR { return Object.assign(fr(name, kinds), { trade: TRADE }); };
const quiet = function (): TR[] { return [fr('steady @120', [])]; };
type Cells = { row: string; limit: string; phases: { [k: string]: string[] } }[];
interface TradeCase {
  name: string; head: (k: number) => TR[]; base: (k: number) => TR[]; cells: Cells; accepted: number[]; invA: number; problems: RegExp | null;
  prev?: Cells;         // the limit table before the run (none: an empty one)
  red?: boolean;        // the write run is red for a problem judgePhase names (beside limitTableFrom's)
  more?: () => void;    // a further check of the case
}
const at = function (ks: number[], kinds: string[]): { [k: string]: string[] } { const o: { [k: string]: string[] } = {}; for (const k of ks) o[k] = kinds; return o; };
const PAD = 'what must still rest: a sidechained pad @100', TONES = 'a breakdown on two tones beating at 2 Hz @128', GUARD = 'kick-only guard: cut';
const TONES4 = 'a breakdown on two tones (60 and 64 Hz) beating at 4 Hz, then the return @128';
const threwRow = function (name: string): TR { return Object.assign(fr(name, ['threw']), { trade: TRADE }); };
const TRADE_CASES: TradeCase[] = [
  { name: 'a. a listed row worse at every phase: the trade\'s cells, an accepted trade, no invariant A row',
    head: function () { return quiet().concat([tr(PAD, ['drop', 'rest'])]); }, base: function () { return quiet().concat([tr(PAD, [])]); },
    cells: [{ row: PAD, limit: TRADE, phases: atAll(['drop', 'rest']) }], accepted: EVERY, invA: 0, problems: null },
  { name: 'b. a row not on the list worse: a regression, as ever',
    head: function (k) { return quiet().concat([fr(GUARD, k === 4 ? ['peak'] : [])]); }, base: function () { return quiet().concat([fr(GUARD, [])]); },
    cells: [], accepted: [], invA: 1, problems: /phase 4: kick-only guard: cut fails peak, which the base passes/ },
  { name: 'c. a listed row worse at no phase: a spare acceptance',
    head: function () { return quiet().concat([tr(TONES, [])]); }, base: function () { return quiet().concat([tr(TONES, [])]); },
    cells: [], accepted: [], invA: 0, problems: /two tones beating at 2 Hz @128 \(LIM_LANE_TRADE\) is worse than the base at no phase/ },
  { name: 'd. a listed row worse at 3 of 8 phases: cells at those 3 only',
    head: function (k) { return quiet().concat([tr(PAD, [2, 5, 7].indexOf(k) >= 0 ? ['rest'] : [])]); }, base: function () { return quiet().concat([tr(PAD, [])]); },
    cells: [{ row: PAD, limit: TRADE, phases: at([2, 5, 7], ['rest']) }], accepted: [2, 5, 7], invA: 0, problems: null },
  { name: 'e. a listed row that also fails a check the base fails too: its usual limit where it is not worse, the trade\'s where it is',
    head: function (k) { return quiet().concat([tr(PAD, k === 3 ? ['drop'] : k === 6 ? ['drop', 'rest'] : [])]); },
    base: function (k) { return quiet().concat([tr(PAD, k === 3 || k === 6 ? ['drop'] : [])]); },
    cells: [{ row: PAD, limit: 'LIM_HOP_PHASE', phases: at([3], ['drop']) }, { row: PAD, limit: TRADE, phases: at([6], ['drop', 'rest']) }], accepted: [6], invA: 0, problems: null },
  // f (found by the first real write run: the 4 Hz two-tone row, whose own limit excuses every check): worse is any
  // check it fails that the base passes, inside its own limit too; its cells hold only checks beyond its own limit
  { name: 'f. a listed row whose own limit excuses every check, ok on the base and failing here: worse, an accepted trade, no cell',
    head: function (k) { return quiet().concat([Object.assign(fr(TONES, k >= 1 ? ['rest', 'drop'] : []), { own: ['*'], excused: k >= 1, trade: TRADE })]); },
    base: function () { return quiet().concat([Object.assign(fr(TONES, []), { own: ['*'], trade: TRADE })]); },
    cells: [], accepted: [1, 2, 3, 4, 5, 6, 7], invA: 0, problems: null },
  { name: 'g. a base row that threw at a phase: no comparison there, and no spare verdict for that row',
    head: function () { return quiet().concat([tr(PAD, ['rest'])]); },
    base: function (k) { return quiet().concat([k === 2 ? threwRow(PAD) : tr(PAD, [])]); },
    cells: [{ row: PAD, limit: TRADE, phases: at([0, 1, 3, 4, 5, 6, 7], ['rest']) }], accepted: [0, 1, 3, 4, 5, 6, 7], invA: 0,
    problems: /phase 2: what must still rest: a sidechained pad @100: its row in the base threw \(no comparison\): no cell from it/, red: true,
    more: function () {
      // The same row passing at every phase, its base row thrown at phase 2: compared at 7 phases only, so no verdict
      const head: { [k: string]: TR[] } = {}, base: { [k: string]: TR[] } = {};
      for (const k of EVERY) { head[k] = [tr(PAD, [])]; base[k] = [k === 2 ? threwRow(PAD) : tr(PAD, [])]; }
      assert.deepEqual(spareTrades(head, base), [], 'no spare acceptance from a sweep compared at 7 phases');
    } },
  { name: 'h. a trade merged before: its rows, off the list, keep their limit\'s name under --base and are no problem',
    head: function () { return quiet().concat([fr(PAD, ['rest']), fr(TONES4, ['drop', 'rest'], ['drop'])]); },
    base: function () { return quiet().concat([fr(PAD, ['rest']), fr(TONES4, ['drop', 'rest'], ['drop'])]); },
    prev: [{ row: PAD, limit: TRADE, phases: atAll(['rest']) }],
    cells: [{ row: TONES4, limit: TRADE, phases: atAll(['rest']) }, { row: PAD, limit: TRADE, phases: atAll(['rest']) }],
    accepted: [], invA: 0, problems: null,
    more: function () { assert.equal(limitFor(TONES4), TRADE, 'the 4 Hz two-tone row\'s new cell is named by its class'); } },
  { name: 'i. a new list beside a merged trade\'s cells: its rows take their own limit, the merged trade\'s rows keep theirs',
    prev: [{ row: PAD, limit: TRADE, phases: atAll(['rest']) }],
    head: function () { return quiet().concat([fr(PAD, ['rest']), Object.assign(fr(GUARD, ['falsedrop', 'peak']), { trade: KICK_TRADE })]); },
    base: function () { return quiet().concat([fr(PAD, ['rest']), Object.assign(fr(GUARD, []), { trade: KICK_TRADE })]); },
    cells: [{ row: GUARD, limit: KICK_TRADE, phases: atAll(['falsedrop', 'peak']) }, { row: PAD, limit: TRADE, phases: atAll(['rest']) }], accepted: EVERY, invA: 0, problems: null },
];
/** The rows as a sweep with `cells` applied records them at phase k (a check a cell excuses there: excused). */
function withCells(rows: TR[], k: number, cells: Cells): TR[] {
  return rows.map(function (r) {
    const c = cells.filter(function (x) { return x.row === r.name && x.phases[k]; })[0];
    return c ? Object.assign({}, r, { excused: true, table: c.phases[k], limit: c.limit }) : r;
  });
}
for (const c of TRADE_CASES) {
  test('the trade list: ' + c.name, function () {
    const head: { [k: string]: TR[] } = {}, base: { [k: string]: TR[] } = {};
    for (const k of EVERY) { head[k] = c.head(k); base[k] = c.base(k); }
    // The writer's cells and problems (all 8 phases, with the base)
    const prev = c.prev ? { _how: PREV._how, cells: c.prev } : PREV;
    const t = limitTableFrom(head, prev, base);
    assert.deepEqual(t.table.cells, c.cells, 'the cells');
    if (c.problems) assert.match(t.problems.join('\n'), c.problems); else assert.deepEqual(t.problems, [], 'no problem');
    // Each phase's verdict, as the write run's shards record the rows (no table) and as a plain --base run does (the table)
    for (const plain of [false, true]) {
      const acc: number[] = [];
      let inv = 0;
      for (const k of EVERY) {
        const rows = plain ? withCells(head[k], k, c.cells) : head[k];
        const v = judgePhase({ stamp: STAMP, shards: [{ code: 0, results: rows, meta: { stamp: STAMP, expected: rows.length, total: rows.length } }], base: base[k] });
        inv += v.invA.rows.length;
        if ((v.invA.trades || []).length) acc.push(k);
      }
      const run = plain ? 'a plain --base run' : 'the write run';
      assert.deepEqual(acc, c.accepted, run + ': the phases with an accepted trade');
      assert.equal(inv, c.invA, run + ': invariant A rows');
    }
    // The whole run in a temp folder: a write run with the base writes the trade's cells when, and only when, it is green
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-trade-'));
    try {
      const out = path.join(dir, 'phase'), tableFile = path.join(dir, 'limit-table.json'), tableText = formatTable(HOW, c.prev || []);
      fs.mkdirSync(out);
      fs.writeFileSync(tableFile, tableText);
      for (const k of EVERY) fs.writeFileSync(path.join(out, 'main-p' + k + '.json'), JSON.stringify(base[k]));
      const shards: { [k: string]: FShard[] } = {};
      for (const k of EVERY) shards[k] = shardsOf(head[k]);
      const r = settle({ dir: out, tableFile: tableFile, tableText: tableText, label: 'head', base: 'main', phases: EVERY, writeLimits: true, checkLimits: false, stamp: STAMP3, shards: shards });
      const green = !c.red && !c.problems && c.invA === 0;
      assert.equal(r.green, green, 'the write run: ' + r.lines.join('\n'));
      assert.deepEqual(JSON.parse(fs.readFileSync(tableFile, 'utf8')).cells, green ? c.cells : c.prev || [], 'the limit table on disk');
      const traded = c.head(0).filter(function (x) { return x.trade; })[0];
      if (c.accepted.length) assert.match(r.lines.join('\n'), new RegExp('ACCEPTED TRADE \\(' + traded.trade + '\\) at phase ' + c.accepted[0] + ': ' + traded.name));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    if (c.more) c.more();
  });
}
// PR 104's gate, minor 3: a listed row that a broken shard left out of one phase is not compared there either, so it
// gets no spare verdict (a verdict needs the row compared at all 8 phases); worse at another phase, it is no problem.
test('the trade list: a listed row missing from one phase of the run (a broken shard) gets no spare verdict', function () {
  const head: { [k: string]: TR[] } = {}, base: { [k: string]: TR[] } = {};
  for (const k of EVERY) { head[k] = k === 2 ? quiet() : quiet().concat([tr(PAD, [])]); base[k] = quiet().concat([tr(PAD, [])]); }
  assert.deepEqual(spareTrades(head, base), [], 'no spare acceptance from a row compared at 7 phases');
  // The same row present at all 8 and worse at none: a spare acceptance, as ever
  head[2] = quiet().concat([tr(PAD, [])]);
  assert.match(spareTrades(head, base).join('\n'), /sidechained pad @100 \(LIM_LANE_TRADE\) is worse than the base at no phase/);
});
