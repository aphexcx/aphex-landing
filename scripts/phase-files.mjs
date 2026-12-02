// The sweep's last step (scripts/detector-phases.mjs runs the shards, then calls settle): judge what the shards left at
// each phase, then write the phase tables and (--write-limits) the limit table. Callable with any folder, so
// test/detector-phases.test.ts runs it on made-up shard outputs in a temp folder.
//
//   settle({ dir, tableFile, tableText, label, base, phases, writeLimits, checkLimits, stamp, shards: { [k]: shard[] } })
//     dir: dist/phase (the phase tables, <label>-p<k>.json, and the base's);  tableFile: the limit table;
//     tableText: that file as the sweep read it before its shards ran;  shards[k]: what each shard of phase k left
//   -> { lines, written, bad }   (lines to print; the files written; bad > 0: the sweep is red)
import fs from 'node:fs';
import path from 'node:path';
import { formatTable, judgePhase, limitTableFrom } from './phase-judge.mjs';

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

export function settle(o) {
  const lines = [], written = [];
  let bad = 0;
  const byPhase = {}, baseByPhase = {};
  for (const k of o.phases) {
    let baseRows;
    if (o.base) {
      baseRows = readJson(path.join(o.dir, o.base + '-p' + k + '.json'));
      baseByPhase[k] = baseRows || undefined;
    }
    const v = judgePhase({ stamp: o.stamp, shards: o.shards[k] || [], base: baseRows });
    byPhase[k] = v.rows;
    const f = path.join(o.dir, o.label + '-p' + k + '.json');
    fs.writeFileSync(f, JSON.stringify(v.rows, null, 1));
    written.push(f);
    lines.push('phase ' + k + '/8: ' + v.rows.length + ' rows, ok ' + v.counts.ok + ', limit ' + v.counts.limit + ', FAIL ' + v.counts.FAIL +
      ', excused cells ' + v.rows.reduce(function (n, r) { return n + (r.table ? r.table.length : 0); }, 0));
    for (const r of v.fails) lines.push('  FAIL ' + r.name + ': ' + r.failures.concat((r.spare || []).map(function (x) { return 'spare excuse ' + x; })).join('; '));
    for (const pr of v.problems) lines.push('  PROBLEM ' + pr);
    if (v.invA) {
      lines.push('  INVARIANT A vs ' + o.base + ' at phase ' + k + '/8: rows ' + v.invA.rows.length + ', checks ' + v.invA.checks.length);
      for (const r of v.invA.rows) lines.push('    - ' + r.name + ': ' + r.failures.join('; '));
      for (const c2 of v.invA.checks) lines.push('    check ' + c2);
    }
    bad += v.bad;
  }
  if (o.writeLimits || o.checkLimits) {
    const prev = readJson(o.tableFile);
    const w = limitTableFrom(byPhase, prev, o.base ? baseByPhase : undefined);
    for (const n of w.notes) lines.push('  limit table: ' + n);
    for (const pr of w.problems) lines.push('  PROBLEM limit table: ' + pr);
    bad += w.problems.length;
    if (o.writeLimits) {
      fs.writeFileSync(o.tableFile, formatTable((prev && prev._how) || '', w.table.cells));
      written.push(o.tableFile);
      lines.push('limit table written: ' + w.table.cells.length + ' rows (' + o.tableFile + ')');
    } else {
      const same = JSON.stringify(prev && prev.cells) === JSON.stringify(w.table.cells);
      lines.push('limit table: ' + (same ? 'the same as this sweep writes (' + w.table.cells.length + ' rows)' : 'DIFFERS from what this sweep writes'));
      if (!same) bad++;
    }
  }
  return { lines: lines, written: written, bad: bad };
}
