#!/usr/bin/env node
// The detector's table at the 8 hop phases (beside npm test, not in it: about 40 minutes at 4 shards on a laptop).
//
//   node scripts/detector-phases.mjs [--label head] [--shards 4] [--phases 0,1,2,3,4,5,6,7] [--base main]
//                                    [--check-limits | --write-limits]
//
// A page start puts the engine's 512-sample hops anywhere against the music, and a row near a threshold can
// decide differently with where they fall. PAD8=k (test/harness/run.ts) starts the stream with k/8 of a hop of
// zeros; each phase runs the whole table (test/detector.test.ts, SHARD-ed over --shards processes) and writes
// dist/phase/<label>-p<k>.json. Per phase it prints the rows that pass, pass under a marked limit, and FAIL, and
// every problem: the sweep is red when it did not run or could not compare (scripts/phase-judge.mjs). With --base
// <label> (tables this script wrote, e.g. on main's checkout, copied into dist/phase) it prints INVARIANT A per
// phase. Exit 1 on any FAIL, problem or invariant A row.
//
// THE LIMIT TABLE (test/harness/limit-table.json): the checks main fails on each row at each phase that the row's own
// limit does not excuse, each under LIM_HOP_PHASE, LIM_BEATING_SUBS or LIM_PERCUSSION (test/harness/rows.ts applies
// them for the run's phase only; test/detector.test.ts fails a row whose table excuse is spare, so every sweep proves
// the table at the phases it runs). --check-limits (all 8 phases) also fails when the table differs from the one
// this sweep would write. When main's detector changes, rewrite it from a sweep of that detector:
//   node scripts/detector-phases.mjs --label main --write-limits [--base <the detector before>]
// (the run itself may be red on rows whose cells changed; the written table is then proved by a sweep with
// --check-limits). With --base, a check the base passes is never written: that is a regression, not a limit.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatTable, judgePhase, limitTableFrom } from './phase-judge.mjs';

const args = process.argv.slice(2);
function opt(name, def) { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; }
const label = opt('label', 'head');
const shards = Number(opt('shards', '4'));
const phases = opt('phases', '0,1,2,3,4,5,6,7').split(',').map(Number);
const base = opt('base', '');
const writeLimits = args.indexOf('--write-limits') >= 0, checkLimits = args.indexOf('--check-limits') >= 0;
if (!(Number.isInteger(shards) && shards >= 1)) throw new Error('detector-phases: --shards must be a whole number from 1, not ' + opt('shards'));
for (const k of phases) if (!(Number.isInteger(k) && k >= 0 && k <= 7)) throw new Error('detector-phases: a phase must be a whole number from 0 to 7, not ' + k);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'phase');
const tableFile = path.join(root, 'test', 'harness', 'limit-table.json');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, 'dist', 'test'), { recursive: true });
const bundle = path.join(out, 'detector.test.js');
const esb = spawnSync(path.join(root, 'node_modules', '.bin', 'esbuild'),
  ['test/detector.test.ts', '--bundle', '--platform=node', '--outfile=' + bundle, '--log-level=warning'], { cwd: root, stdio: 'inherit' });
if (esb.status !== 0) process.exit(esb.status || 1);

const stamp = label + '-' + Date.now().toString(36) + '-' + process.pid;
function shardFile(k, i, ext) { return path.join(root, 'dist', 'test', 'detector-' + label + '-p' + k + '-' + i + 'of' + shards + ext); }
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
function runShard(k, i) {
  return new Promise(function (resolve) {
    const env = Object.assign({}, process.env, { PAD8: String(k), QUIET: '1', SHARD: i + '/' + shards, TABLE_LABEL: label + '-p' + k, TABLE_STAMP: stamp });
    const log = fs.openSync(path.join(out, label + '-p' + k + '-' + i + '.log'), 'w');
    const p = spawn(process.execPath, ['--test', '--test-reporter=dot', bundle], { cwd: root, env: env, stdio: ['ignore', log, log] });
    p.on('close', function (code, signal) { fs.closeSync(log); resolve(code === null ? 'signal ' + signal : code); });
  });
}
let bad = 0;
const t0 = Date.now();
const byPhase = {}, baseByPhase = {};
for (const k of phases) {
  const s0 = Date.now();
  // A table left by an earlier run is never read as this run's
  for (let i = 0; i < shards; i++) for (const ext of ['.json', '.meta.json', '.md']) fs.rmSync(shardFile(k, i, ext), { force: true });
  const codes = await Promise.all(Array.from({ length: shards }, function (_, i) { return runShard(k, i); }));
  const sh = codes.map(function (code, i) { return { code: code, results: readJson(shardFile(k, i, '.json')), meta: readJson(shardFile(k, i, '.meta.json')) }; });
  let baseRows;
  if (base) {
    baseRows = readJson(path.join(out, base + '-p' + k + '.json'));
    baseByPhase[k] = baseRows || undefined;
  }
  const v = judgePhase({ stamp: stamp, shards: sh, base: baseRows });
  byPhase[k] = v.rows;
  fs.writeFileSync(path.join(out, label + '-p' + k + '.json'), JSON.stringify(v.rows, null, 1));
  console.log('phase ' + k + '/8: ' + v.rows.length + ' rows, ok ' + v.counts.ok + ', limit ' + v.counts.limit + ', FAIL ' + v.counts.FAIL +
    ', excused cells ' + v.rows.reduce(function (n, r) { return n + (r.table ? r.table.length : 0); }, 0) + ' (' + Math.round((Date.now() - s0) / 1000) + ' s)');
  for (const r of v.fails) console.log('  FAIL ' + r.name + ': ' + r.failures.concat((r.spare || []).map(function (x) { return 'spare excuse ' + x; })).join('; '));
  for (const pr of v.problems) console.log('  PROBLEM ' + pr);
  if (v.invA) {
    console.log('  INVARIANT A vs ' + base + ' at phase ' + k + '/8: rows ' + v.invA.rows.length + ', checks ' + v.invA.checks.length);
    for (const r of v.invA.rows) console.log('    - ' + r.name + ': ' + r.failures.join('; '));
    for (const c2 of v.invA.checks) console.log('    check ' + c2);
  }
  bad += v.bad;
}
if (writeLimits || checkLimits) {
  const prev = readJson(tableFile);
  const w = limitTableFrom(byPhase, prev, base ? baseByPhase : undefined);
  for (const n of w.notes) console.log('  limit table: ' + n);
  for (const pr of w.problems) console.log('  PROBLEM limit table: ' + pr);
  bad += w.problems.length;
  if (writeLimits) {
    fs.writeFileSync(tableFile, formatTable((prev && prev._how) || '', w.table.cells));
    console.log('limit table written: ' + w.table.cells.length + ' rows (' + path.relative(root, tableFile) + ')');
  } else {
    const same = JSON.stringify(prev && prev.cells) === JSON.stringify(w.table.cells);
    console.log('limit table: ' + (same ? 'the same as this sweep writes (' + w.table.cells.length + ' rows)' : 'DIFFERS from what this sweep writes'));
    if (!same) bad++;
  }
}
console.log('detector-phases: ' + phases.length + ' phases in ' + Math.round((Date.now() - t0) / 60000) + ' min' + (bad ? ', RED (' + bad + ')' : ', green'));
process.exit(bad ? 1 : 0);
