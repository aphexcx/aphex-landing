#!/usr/bin/env node
// The detector's table at the 8 hop phases (beside npm test, not in it: about 8 x 2 to 4 minutes on a laptop).
//
//   node scripts/detector-phases.mjs [--label head] [--shards 4] [--phases 0,1,2,3,4,5,6,7] [--base main]
//
// A page start puts the engine's 512-sample hops anywhere against the music, and a row near a threshold can
// decide differently with where they fall. PAD8=k (test/harness/run.ts) starts the stream with k/8 of a hop of
// zeros; each phase runs the whole table (test/detector.test.ts, SHARD-ed over --shards processes) and writes
// dist/phase/<label>-p<k>.json. It prints, per phase, the rows that pass, pass under a marked limit, and FAIL.
// With --base <label> (tables written the same way, e.g. by this script on main's checkout copied into
// dist/phase), it prints INVARIANT A per phase: the rows right on the base and not right here at that phase,
// and the checks they newly fail. Exit 1 on any unexcused FAIL or any invariant A row.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
function opt(name, def) { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; }
const label = opt('label', 'head');
const shards = Number(opt('shards', '4'));
const phases = opt('phases', '0,1,2,3,4,5,6,7').split(',').map(Number);
const base = opt('base', '');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'dist', 'phase');
fs.mkdirSync(out, { recursive: true });
const bundle = path.join(out, 'detector.test.js');
const esb = spawnSync(path.join(root, 'node_modules', '.bin', 'esbuild'),
  ['test/detector.test.ts', '--bundle', '--platform=node', '--outfile=' + bundle, '--log-level=warning'], { cwd: root, stdio: 'inherit' });
if (esb.status !== 0) process.exit(esb.status || 1);

function runShard(k, i) {
  return new Promise(function (resolve) {
    const env = Object.assign({}, process.env, { PAD8: String(k), QUIET: '1', SHARD: i + '/' + shards, TABLE_LABEL: label + '-p' + k });
    const p = spawn(process.execPath, ['--test', '--test-reporter=dot', bundle], { cwd: root, env: env, stdio: ['ignore', 'ignore', 'inherit'] });
    p.on('close', resolve);
  });
}
const st = function (r) { return r.failures.length === 0 ? 'ok' : r.excused ? 'limit' : 'FAIL'; };
let bad = 0;
const t0 = Date.now();
for (const k of phases) {
  const s0 = Date.now();
  await Promise.all(Array.from({ length: shards }, function (_, i) { return runShard(k, i); }));
  let all = [];
  for (let i = 0; i < shards; i++) {
    const f = path.join(root, 'dist', 'test', 'detector-' + label + '-p' + k + '-' + i + 'of' + shards + '.json');
    all = all.concat(JSON.parse(fs.readFileSync(f, 'utf8')));
  }
  fs.writeFileSync(path.join(out, label + '-p' + k + '.json'), JSON.stringify(all, null, 1));
  const c = { ok: 0, limit: 0, FAIL: 0 };
  for (const r of all) c[st(r)]++;
  console.log('phase ' + k + '/8: ' + all.length + ' rows, ok ' + c.ok + ', limit ' + c.limit + ', FAIL ' + c.FAIL + ' (' + Math.round((Date.now() - s0) / 1000) + ' s)');
  for (const r of all) if (st(r) === 'FAIL') console.log('  FAIL ' + r.name + ': ' + r.failures.join('; '));
  bad += c.FAIL;
  if (base) {
    const bf = path.join(out, base + '-p' + k + '.json');
    if (!fs.existsSync(bf)) { console.log('  (no base table ' + bf + ')'); continue; }
    const B = new Map(JSON.parse(fs.readFileSync(bf, 'utf8')).map(function (r) { return [r.name, r]; }));
    const a = [], checks = [];
    for (const r of all) {
      const b = B.get(r.name);
      if (!b) continue;
      if (st(b) === 'ok' && st(r) !== 'ok') a.push(r);
      for (const kind of r.kinds) if (b.kinds.indexOf(kind) < 0) checks.push(r.name + ' [' + kind + ']');
    }
    console.log('  INVARIANT A vs ' + base + ' at phase ' + k + '/8: rows ' + a.length + ', checks ' + checks.length);
    for (const r of a) console.log('    - [' + st(r) + '] ' + r.name + ': ' + r.failures.join('; '));
    for (const c2 of checks) console.log('    check ' + c2);
    bad += a.length;
  }
}
console.log('detector-phases: ' + phases.length + ' phases in ' + Math.round((Date.now() - t0) / 60000) + ' min');
process.exit(bad ? 1 : 0);
