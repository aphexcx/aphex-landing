#!/usr/bin/env node
// The detector's table at the 8 hop phases (beside npm test, not in it: about 40 minutes at 4 shards on a laptop).
//
//   node scripts/detector-phases.mjs [--label head] [--shards 4] [--phases 0,1,2,3,4,5,6,7] [--base main]
//                                    [--check-limits | --write-limits]
//
// A page start puts the engine's 512-sample hops anywhere against the music, and a row near a threshold can
// decide differently with where they fall. PAD8=k (test/harness/run.ts) starts the stream with k/8 of a hop of
// zeros; each phase runs the whole table (test/detector.test.ts, SHARD-ed over --shards processes). At the end
// scripts/phase-files.mjs judges every phase, collects every problem of the run, and only then writes: a phase's
// table dist/phase/<label>-p<k>.json only when that phase had no problem, the limit table only from a green run (no
// problem, no invariant A row: the one value that gives the exit code). Per phase it prints the rows that pass, pass under a marked limit, and FAIL, and every problem: the sweep is
// red when it did not run or could not compare (scripts/phase-judge.mjs). With --base <label> it prints INVARIANT A
// per phase, over every row both ways: the base is the base detector's run of THIS table's rows (e.g. main's
// src/visualizer/audio.ts in a checkout of this test/), its dist/phase/<base>-p<k>.json copied in; a row on one
// side only, a base phase that is not there, a base row that threw is a problem. Exit 1 on any FAIL, problem or
// invariant A row; exit 2 when an option is refused (each by name; nothing runs).
//
// THE LIMIT TABLE (test/harness/limit-table.json): the checks main fails on each row at each phase that the row's own
// limit does not excuse, each under LIM_HOP_PHASE, LIM_BEATING_SUBS or LIM_PERCUSSION (test/harness/rows.ts applies
// them for the run's phase only; test/detector.test.ts fails a row whose table excuse is spare, so every sweep proves
// the table at the phases it runs). --check-limits (all 8 phases) also fails when the table differs from the one
// this sweep would write. When main's detector changes, rewrite it from a sweep of that detector:
//   node scripts/detector-phases.mjs --label main --write-limits [--base <the detector before>]
// Its shards run without the old table (NO_LIMIT_TABLE=1, so a row renamed or removed since cannot stop them), so
// their FAILs are the new table's cells: the run is red only on a problem or an invariant A row, and then the table
// is not written. With --base, a check the base passes is never written: that is a regression, not a limit. The
// written table is then proved by a sweep with --check-limits.
//
// THE TRADE LIST (test/harness/rows.ts TRADES): rows a detector change makes worse on purpose, under the limit that
// says what the audience sees. Under --base a listed row worse than the base at a phase is an ACCEPTED TRADE: in a
// --write-limits run its checks there become a cell of that limit (and no regression problem), and in every run it is
// not an invariant A row. A row not on a list that gets worse is a regression, as ever; a listed row worse at no phase
// of a whole sweep is a problem (a spare acceptance). A PR with no trade has an empty list.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgePhase, parseOptions, shardEnv } from './phase-judge.mjs';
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
// The limit table as the shards run with it (the bundle holds it); compared again before anything is written
let tableText;
try { tableText = fs.readFileSync(tableFile, 'utf8'); } catch (e) { console.log('detector-phases: cannot read the limit table ' + tableFile + ': ' + e.message); process.exit(2); }
const stamp = o.label + '-' + Date.now().toString(36) + '-' + process.pid;
// This run's own bundle: another sweep in this folder cannot change the code its later phases load
const bundle = path.join(out, 'detector-' + stamp + '.test.js');
const esb = spawnSync(path.join(root, 'node_modules', '.bin', 'esbuild'),
  ['test/detector.test.ts', '--bundle', '--platform=node', '--outfile=' + bundle, '--log-level=warning'], { cwd: root, stdio: 'inherit' });
// This run's bundle goes with the run, however it ends (an error, or Ctrl-C / a kill: they end through exit too)
process.on('exit', function () { fs.rmSync(bundle, { force: true }); });
process.on('SIGINT', function () { process.exit(130); });
process.on('SIGTERM', function () { process.exit(143); });
if (esb.status !== 0) {
  console.log('detector-phases: esbuild ' + (esb.error ? 'could not be started: ' + esb.error.message : 'exited ' + (esb.status === null ? 'on signal ' + esb.signal : esb.status)));
  process.exit(esb.status || 1);
}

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
  const v = judgePhase({ stamp: stamp, shards: shards[k] });
  console.log('phase ' + k + '/8 ran: ok ' + v.counts.ok + ', limit ' + v.counts.limit + ', FAIL ' + v.counts.FAIL + ', problems ' + v.problems.length +
    ' (the shards exited ' + codes.join(', ') + '; ' + Math.round((Date.now() - s0) / 1000) + ' s)');
}
const r = settle({ dir: out, tableFile: tableFile, tableText: tableText, label: o.label, base: o.base, phases: o.phases,
  writeLimits: o.writeLimits, checkLimits: o.checkLimits, stamp: stamp, shards: shards });
for (const line of r.lines) console.log(line);
console.log('detector-phases: ' + o.phases.length + ' phases in ' + Math.round((Date.now() - t0) / 60000) + ' min' + (r.bad ? ', RED (' + r.bad + ')' : ', green'));
process.exit(r.bad ? 1 : 0);
