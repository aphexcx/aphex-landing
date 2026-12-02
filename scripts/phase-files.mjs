// The sweep's last step, the one place that decides what it writes (scripts/detector-phases.mjs runs the shards, then
// calls settle; test/detector-phases.test.ts calls it on made-up shard outputs in a temp folder). First it reads and
// judges everything and collects every problem of the run; only then does it write, and nothing from a problem:
//   - <label>-p<k>.json only for a phase with no problem (an earlier file there is left as it was, and named): the
//     phase table records that label's own run, its red rows (FAIL, invariant A) included; the comparison is not in it;
//   - the limit table (--write-limits) only from a GREEN run: one value, `green`, gives the exit code and decides this
//     write; a red run (a problem, an invariant A row, anything that makes `bad`) leaves the file as it was.
// A comparison that was asked for and cannot be made (--base and no base table, a row on one side only, a base row
// that threw; the limit table unreadable, or changed on disk while the shards ran) is a problem, never a skip.
//
//   settle({ dir, tableFile, tableText, label, base, phases, writeLimits, checkLimits, stamp, shards: { [k]: shard[] } })
//     dir: dist/phase (the phase tables, <label>-p<k>.json, and the base's);  tableFile: the limit table;
//     tableText: that file as the sweep read it before its shards ran;  shards[k]: what each shard of phase k left
//   -> { lines, problems, written, bad, green }   (lines to print; every problem; the files written; green = bad 0)
// Under --write-limits the shards ran without the old table, so their FAILs are the new table's cells, not a red: the
// run is red on a problem or an invariant A row. Otherwise every FAIL is red, and under --check-limits a table that
// differs from the one this sweep would write. invA.checks (a check the base passes on a row that is not ok on the
// base, or that this run's row fails inside its own limit) are printed, not counted: invariant A is over rows, a
// check inside a row's own limit is excused by that limit by design (the limit table never takes one), and a check
// beyond it is counted already, as a FAIL or (--write-limits --base) as a regression problem.
import fs from 'node:fs';
import path from 'node:path';
import { formatTable, judgePhase, limitTableFrom, says, spareTrades } from './phase-judge.mjs';

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

export function settle(o) {
  const lines = [], problems = [], writes = [], written = [];
  let bad = 0, invARows = 0;
  const byPhase = {}, baseByPhase = o.base ? {} : undefined;
  // 1. Read and judge every phase (nothing is written here)
  for (const k of o.phases) {
    let baseRows;
    if (o.base) {
      baseRows = readJson(path.join(o.dir, o.base + '-p' + k + '.json'));
      baseByPhase[k] = baseRows;
    }
    const v = judgePhase({ stamp: o.stamp, shards: o.shards[k] || [], base: baseRows });
    byPhase[k] = v.rows;
    lines.push('phase ' + k + '/8: ' + v.rows.length + ' rows, ok ' + v.counts.ok + ', limit ' + v.counts.limit + ', FAIL ' + v.counts.FAIL +
      ', excused cells ' + v.rows.reduce(function (n, r) { return n + (r.table ? r.table.length : 0); }, 0));
    if (o.writeLimits) lines.push('  (--write-limits: the shards ran without the old table; its ' + v.counts.FAIL + ' FAIL rows are the new table\'s cells at this phase)');
    else for (const r of v.fails) lines.push('  FAIL ' + r.name + ': ' + says(r));
    for (const pr of v.problems) { lines.push('  PROBLEM phase ' + k + ': ' + pr); problems.push('phase ' + k + ': ' + pr); }
    if (v.invA) {
      lines.push('  INVARIANT A vs ' + o.base + ' at phase ' + k + '/8: rows ' + v.invA.rows.length + ', checks ' + v.invA.checks.length + ', accepted trades ' + v.invA.trades.length);
      for (const r of v.invA.rows) lines.push('    - ' + r.name + ': ' + says(r));
      for (const x of v.invA.trades) lines.push('  ACCEPTED TRADE (' + x.limit + ') at phase ' + k + ': ' + x.row.name + ': ' + x.kinds.join(', '));
      for (const c2 of v.invA.checks) lines.push('    check ' + c2);
    }
    invARows += v.invA ? v.invA.rows.length : 0;
    bad += (o.writeLimits ? 0 : v.fails.length) + (v.invA ? v.invA.rows.length : 0);
    const f = path.join(o.dir, o.label + '-p' + k + '.json');
    if (!v.problems.length) writes.push({ file: f, text: JSON.stringify(v.rows, null, 1) });
    else lines.push('  ' + path.basename(f) + ' NOT written (this phase had a problem)' + (fs.existsSync(f) ? '; the one there is from an earlier run' : ''));
  }
  // A plain --base run says a spare acceptance too (the limit table's writer and checker say it from limitTableFrom)
  if (o.base && !o.writeLimits && !o.checkLimits) for (const pr of spareTrades(byPhase, baseByPhase)) problems.push('trade list: ' + pr);
  // 2. The limit table, from the table as the shards ran with it
  let table = null, count = 0;
  if (o.writeLimits || o.checkLimits) {
    let now = null;
    try { now = fs.readFileSync(o.tableFile, 'utf8'); } catch (e) { now = null; }
    if (now !== o.tableText) problems.push('limit table: the limit table changed during the sweep (its shards ran with the one read at its start): ' + o.tableFile);
    let prev = null;
    try { prev = JSON.parse(o.tableText); } catch (e) { prev = null; }
    const w = limitTableFrom(byPhase, prev, baseByPhase);
    for (const n of w.notes) lines.push('  limit table: ' + n);
    for (const pr of w.problems) problems.push('limit table: ' + pr);
    if (o.writeLimits) { table = formatTable(w.table._how, w.table.cells); count = w.table.cells.length; }
    else {
      const same = !!prev && JSON.stringify(prev.cells) === JSON.stringify(w.table.cells);
      lines.push('limit table: ' + (same ? 'the same as this sweep writes (' + w.table.cells.length + ' rows)' : 'DIFFERS from what this sweep writes'));
      if (!same) bad++;
    }
  }
  for (const pr of problems) if (pr.slice(0, 12) === 'limit table:' || pr.slice(0, 11) === 'trade list:') lines.push('  PROBLEM ' + pr);
  bad += problems.length;
  // 3. One verdict for the run: it gives the exit code (bad) and decides the limit table's write, nothing beside it
  const green = bad === 0;
  // 4. Write: a phase table only from a phase with no problem, the limit table only from a green run
  for (const w of writes) { fs.writeFileSync(w.file, w.text); written.push(w.file); }
  if (table !== null) {
    if (!green) lines.push('limit table NOT written: the run is red (' + problems.length + ' problem(s), ' + invARows + ' invariant A row(s)); ' + o.tableFile + ' is as it was');
    else { fs.writeFileSync(o.tableFile, table); written.push(o.tableFile); lines.push('limit table written: ' + count + ' rows (' + o.tableFile + ')'); }
  }
  return { lines: lines, problems: problems, written: written, bad: bad, green: green };
}
