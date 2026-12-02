// The verdict on one hop phase of the detector's sweep, from what its shards left, and the limit table written from a
// whole sweep (pure: no files, no processes; scripts/detector-phases.mjs runs the shards and reads and writes the
// files; test/detector-phases.test.ts tests both).
//
//   judgePhase({ stamp, shards: [{ code, results, meta }], base })
//     stamp    this run's own stamp;  code: the shard's exit code;  results: the rows it recorded (null: no table);
//     meta     what it says of its run ({ stamp, expected, recorded }), or null;  base: undefined (not asked for),
//              the base's rows at this phase, or null (asked for and absent)
//   -> { rows, counts: { ok, limit, FAIL }, fails, problems, invA: { rows, checks } | null, bad }
// The sweep is red when it did not run or could not compare: a shard that wrote no table, a table from another run,
// fewer rows recorded than the shard chose, a shard that exited non-zero with no FAIL recorded, --base asked for and
// absent, a row of the base missing here. Each is a problem that names its shard or row.

/** A row's status: ok, limit (every failure excused), FAIL (a failure no limit excuses, or a spare excuse). */
export function status(r) {
  if (r.spare && r.spare.length) return 'FAIL';
  return r.failures.length === 0 ? 'ok' : r.excused ? 'limit' : 'FAIL';
}

export function judgePhase(o) {
  const problems = [];
  let rows = [];
  o.shards.forEach(function (s, i) {
    const who = 'shard ' + i + ' of ' + o.shards.length;
    if (!s.results) { problems.push(who + ': no table (it exited ' + s.code + ')'); return; }
    rows = rows.concat(s.results);
    if (!s.meta) problems.push(who + ': no stamp beside its table (not this run\'s)');
    else if (s.meta.stamp !== o.stamp) problems.push(who + ': its table is from run ' + (s.meta.stamp || '(none)') + ', not this run (' + o.stamp + ')');
    else if (s.meta.expected !== s.results.length) problems.push(who + ': recorded ' + s.results.length + ' of ' + s.meta.expected + ' rows it chose (a row was lost before it was recorded)');
    if (s.code !== 0 && !s.results.some(function (r) { return status(r) === 'FAIL'; })) problems.push(who + ': exited ' + s.code + ' with no FAIL recorded');
  });
  const counts = { ok: 0, limit: 0, FAIL: 0 };
  for (const r of rows) counts[status(r)]++;
  const fails = rows.filter(function (r) { return status(r) === 'FAIL'; });
  let invA = null;
  if (o.base === null) problems.push('no base table for this phase (--base was asked for)');
  else if (o.base) {
    const B = new Map(o.base.map(function (r) { return [r.name, r]; }));
    const H = new Set(rows.map(function (r) { return r.name; }));
    for (const b of o.base) if (!H.has(b.name)) problems.push('a row of the base is missing here: ' + b.name);
    invA = { rows: [], checks: [] };
    for (const r of rows) {
      const b = B.get(r.name);
      if (!b) continue;
      if (status(b) === 'ok' && status(r) !== 'ok') invA.rows.push(r);
      for (const k of r.kinds) if (b.kinds.indexOf(k) < 0) invA.checks.push(r.name + ' [' + k + ']');
    }
  }
  return { rows: rows, counts: counts, fails: fails, problems: problems, invA: invA, bad: fails.length + (invA ? invA.rows.length : 0) + problems.length };
}

/** The limit a new cell of the table gets: M1's class, the two-tone beating at 2.5 Hz, or the hop phase's. */
export function limitFor(name) {
  if (/^(M1: |M1 class [13]: |gate PR77 M[13]: |gate r5 M1: )/.test(name)) return 'LIM_PERCUSSION';
  if (/beating at 2\.5 Hz/.test(name)) return 'LIM_BEATING_SUBS';
  return 'LIM_HOP_PHASE';
}

/**
 * The limit table from a whole sweep of main's detector (all 8 phases): for every row and phase, the checks it fails
 * that its own limit does not excuse (each result's `own`). A row keeps its limit's name from the previous table; a new
 * one is named by limitFor and listed in `notes`. With a base sweep (base[k]: rows), a check the base passes at that
 * phase is never written (it would excuse a regression) and is a problem instead.
 *   limitTableFrom(byPhase: { [k]: rows }, prev: { cells } | null, base?: { [k]: rows })
 *   -> { table: { cells: [{ row, limit, phases: { k: kinds } }] }, notes, problems }
 */
export function limitTableFrom(byPhase, prev, base) {
  const problems = [], notes = [];
  const ks = Object.keys(byPhase).sort();
  if (ks.join(',') !== '0,1,2,3,4,5,6,7') problems.push('the limit table needs all 8 phases, not ' + ks.join(','));
  const prevLimit = new Map(((prev && prev.cells) || []).map(function (c) { return [c.row, c.limit]; }));
  const cells = new Map();
  for (const k of ks) {
    const B = base && base[k] ? new Map(base[k].map(function (r) { return [r.name, r]; })) : null;
    for (const r of byPhase[k]) {
      if (!r.own) { problems.push('phase ' + k + ': ' + r.name + ' has no `own` (a table from before the limit table: run the sweep again)'); continue; }
      if (r.kinds.indexOf('threw') >= 0) { problems.push('phase ' + k + ': ' + r.name + ' threw'); continue; }
      let kinds = r.kinds.filter(function (x) { return r.own.indexOf('*') < 0 && r.own.indexOf(x) < 0; });
      if (B) {
        const b = B.get(r.name);
        const reg = kinds.filter(function (x) { return !b || b.kinds.indexOf(x) < 0; });
        for (const x of reg) problems.push('phase ' + k + ': ' + r.name + ' fails ' + x + ', which the base passes: a regression, not a limit');
        kinds = kinds.filter(function (x) { return reg.indexOf(x) < 0; });
      }
      if (!kinds.length) continue;
      if (!cells.has(r.name)) {
        const lim = prevLimit.get(r.name) || limitFor(r.name);
        if (!prevLimit.has(r.name)) notes.push('new in the table: ' + r.name + ' (' + lim + ')');
        cells.set(r.name, { row: r.name, limit: lim, phases: {} });
      }
      cells.get(r.name).phases[k] = kinds.slice().sort();
    }
  }
  for (const n of prevLimit.keys()) if (!cells.has(n)) notes.push('out of the table (it passes at every phase now): ' + n);
  const list = Array.from(cells.values()).sort(function (a, b) { return a.limit < b.limit ? -1 : a.limit > b.limit ? 1 : a.row < b.row ? -1 : a.row > b.row ? 1 : 0; });
  return { table: { cells: list }, notes: notes, problems: problems };
}

/** The limit table's file: its note, then one cell per line (sorted as limitTableFrom sorts them). */
export function formatTable(how, cells) {
  return '{\n "_how": ' + JSON.stringify(how) + ',\n "cells": [\n' + cells.map(function (c) { return '  ' + JSON.stringify(c); }).join(',\n') + '\n ]\n}\n';
}

/** A row's cell in the markdown table: ok, LIMIT (the limit) and its failures, or FAIL and its failures. */
export function verdictCell(r) {
  return r.failures.length ? (r.excused ? 'LIMIT (' + r.limit + '): ' : 'FAIL: ') + r.failures.join('; ') : 'ok';
}

/**
 * The sweep's options from its arguments and environment (scripts/detector-phases.mjs), each refusal a problem that
 * names the option.  parseOptions(argv, env) -> { o: { label, shards, phases, base, writeLimits, checkLimits }, problems }
 */
export function parseOptions(argv, env) {
  const problems = [];
  function opt(name, def) { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; }
  const o = {
    label: opt('label', 'head'), shards: Number(opt('shards', '4')), phases: opt('phases', '0,1,2,3,4,5,6,7').split(',').map(Number),
    base: opt('base', ''), writeLimits: argv.indexOf('--write-limits') >= 0, checkLimits: argv.indexOf('--check-limits') >= 0,
  };
  if (!(Number.isInteger(o.shards) && o.shards >= 1)) problems.push('--shards must be a whole number from 1, not ' + opt('shards'));
  for (const k of o.phases) if (!(Number.isInteger(k) && k >= 0 && k <= 7)) problems.push('a phase must be a whole number from 0 to 7, not ' + k);
  return { o: o, problems: problems };
}

/** The environment of shard i of n at phase k (the sweep's own variables over the caller's). */
export function shardEnv(env, k, i, o, stamp) {
  return Object.assign({}, env, { PAD8: String(k), QUIET: '1', SHARD: i + '/' + o.shards, TABLE_LABEL: o.label + '-p' + k, TABLE_STAMP: stamp });
}
