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
import { parseOptions, shardEnv } from './phase-judge.mjs';
import { settle } from './phase-files.mjs';

const parsed = parseOptions(process.argv.slice(2), process.env);
for (const pr of parsed.problems) console.log('detector-phases: ' + pr);
if (parsed.problems.length) process.exit(2);
const o = parsed.o;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'phase');
const tableFile = path.join(root, 'test', 'harness', 'limit-table.json');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, 'dist', 'test'), { recursive: true });
const tableText = fs.readFileSync(tableFile, 'utf8');
const bundle = path.join(out, 'detector.test.js');
const esb = spawnSync(path.join(root, 'node_modules', '.bin', 'esbuild'),
  ['test/detector.test.ts', '--bundle', '--platform=node', '--outfile=' + bundle, '--log-level=warning'], { cwd: root, stdio: 'inherit' });
if (esb.status !== 0) process.exit(esb.status || 1);

const stamp = o.label + '-' + Date.now().toString(36) + '-' + process.pid;
function shardFile(k, i, ext) { return path.join(root, 'dist', 'test', 'detector-' + o.label + '-p' + k + '-' + i + 'of' + o.shards + ext); }
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
function runShard(k, i) {
  return new Promise(function (resolve) {
    const log = fs.openSync(path.join(out, o.label + '-p' + k + '-' + i + '.log'), 'w');
    const p = spawn(process.execPath, ['--test', '--test-reporter=dot', bundle], { cwd: root, env: shardEnv(process.env, k, i, o, stamp), stdio: ['ignore', log, log] });
    p.on('close', function (code, signal) { fs.closeSync(log); resolve(code === null ? 'signal ' + signal : code); });
  });
}
const t0 = Date.now();
const shards = {};
for (const k of o.phases) {
  const s0 = Date.now();
  // A table left by an earlier run is never read as this run's
  for (let i = 0; i < o.shards; i++) for (const ext of ['.json', '.meta.json', '.md']) fs.rmSync(shardFile(k, i, ext), { force: true });
  const codes = await Promise.all(Array.from({ length: o.shards }, function (_, i) { return runShard(k, i); }));
  shards[k] = codes.map(function (code, i) { return { code: code, results: readJson(shardFile(k, i, '.json')), meta: readJson(shardFile(k, i, '.meta.json')) }; });
  console.log('phase ' + k + '/8: the shards exited ' + codes.join(', ') + ' (' + Math.round((Date.now() - s0) / 1000) + ' s)');
}
const r = settle({ dir: out, tableFile: tableFile, tableText: tableText, label: o.label, base: o.base, phases: o.phases,
  writeLimits: o.writeLimits, checkLimits: o.checkLimits, stamp: stamp, shards: shards });
for (const line of r.lines) console.log(line);
console.log('detector-phases: ' + o.phases.length + ' phases in ' + Math.round((Date.now() - t0) / 60000) + ' min' + (r.bad ? ', RED (' + r.bad + ')' : ', green'));
process.exit(r.bad ? 1 : 0);
