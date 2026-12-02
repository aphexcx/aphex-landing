// The verdict on one hop phase of the detector's sweep, from what its shards left, and the limit table written from a
// whole sweep (pure: no files, no processes; scripts/phase-files.mjs reads and writes the files, from these;
// test/detector-phases.test.ts tests both).
//
//   judgePhase({ stamp, shards: [{ code, results, meta }], base })
//     stamp    this run's own stamp;  code: the shard's exit code;  results: the rows it recorded (null: no table);
//     meta     what it says of its run ({ stamp, expected, recorded, total, only }), or null;  base: undefined (not
//              asked for), the base's rows at this phase, or null (asked for and absent)
//   -> { rows, counts: { ok, limit, FAIL }, fails, problems, invA: { rows, checks } | null, bad }
// The sweep is red when it did not run or could not compare: no shard, a shard that wrote no table, a table from
// another run, fewer rows recorded than the shard chose, a part of the table (ROWS) or fewer rows chosen than the
// table has, a row recorded twice, a row that threw (no verdict), a shard that exited non-zero with no FAIL recorded,
// --base asked for and absent, a row of the base missing here or here missing from the base, a row of the base that
// threw. Each is a problem that names its shard or row; scripts/phase-files.mjs writes nothing from a phase with one.
// A row on the trade list (its result's `trade`) worse than the base is an accepted trade (tradeAt), not an
// invariant A row; limitTableFrom writes its checks there as that trade's cells; spareTrades names a listed row worse
// at no phase.

/** A row's status: ok, limit (every failure excused), FAIL (a failure no limit excuses, or a spare excuse). */
export function status(r) {
  if (r.spare && r.spare.length) return 'FAIL';
  return r.failures.length === 0 ? 'ok' : r.excused ? 'limit' : 'FAIL';
}

/** What a row fails: its failures, then each spare excuse of the limit table. */
export function says(r) {
  return r.failures.concat((r.spare || []).map(function (x) { return 'spare excuse ' + x; })).join('; ');
}

const threw = function (r) { return r.kinds.indexOf('threw') >= 0; };
/** The checks a row fails beyond its own limit (each result's `own`; '*': every one is its own). */
const beyondOwn = function (r) { const own = r.own || []; return r.kinds.filter(function (x) { return own.indexOf('*') < 0 && own.indexOf(x) < 0; }); };

/**
 * A row on the trade list (test/harness/rows.ts TRADES; its result's `trade`: the limit that names the trade) at one
 * phase against the base's row there: when it fails a check there that the base passes (inside its own limit too: a
 * row whose own limit excuses every check is still worse), it is worse on purpose: null when not, else `worse` (those
 * checks) and `cell` (every check it fails there beyond its own limit: the trade's cell, a row having one excuse per
 * phase; none when its own limit excuses them all). A row not on the list, or no base row: null.
 */
export function tradeAt(r, b) {
  if (!r.trade || !b) return null;
  const worse = r.kinds.filter(function (x) { return b.kinds.indexOf(x) < 0; });
  return worse.length ? { worse: worse.slice().sort(), cell: beyondOwn(r).slice().sort() } : null;
}

/**
 * A listed row worse than the base at no phase of a whole sweep (all 8, every base phase there): a spare acceptance,
 * a problem (as a spare excuse is). Anything less than the whole sweep compared: no verdict here, also for a row
 * compared at fewer than all 8 phases (its row or its base row missing or thrown at one: PR 104's gate, minor 3).
 */
export function spareTrades(byPhase, base) {
  const ks = Object.keys(byPhase).sort();
  if (base === undefined || ks.join(',') !== '0,1,2,3,4,5,6,7' || !ks.every(function (k) { return base && Array.isArray(base[k]); })) return [];
  const listed = new Map(), worse = new Set(), compared = new Map();
  for (const k of ks) {
    const B = new Map(base[k].map(function (b) { return [b.name, b]; }));
    for (const r of byPhase[k]) {
      if (!r.trade) continue;
      listed.set(r.name, r.trade);
      const b = B.get(r.name);
      if (!b || threw(b) || threw(r)) continue; // no comparison at this phase
      compared.set(r.name, (compared.get(r.name) || 0) + 1);
      if (tradeAt(r, b)) worse.add(r.name);
    }
  }
  const out = [];
  for (const [n, lim] of listed) if (!worse.has(n) && compared.get(n) === ks.length) out.push(n + ' (' + lim + ') is worse than the base at no phase: a spare acceptance (take it off the trade list)');
  return out;
}

export function judgePhase(o) {
  const problems = [];
  let rows = [];
  if (!o.shards.length) problems.push('no shard ran');
  // Every row of the table chosen by exactly one shard: each shard says how many rows the table has and which it chose
  let chose = 0, whole = true;
  const totals = [];
  o.shards.forEach(function (s, i) {
    const who = 'shard ' + i + ' of ' + o.shards.length;
    if (!Array.isArray(s.results)) { problems.push(who + ': no table (it exited ' + s.code + ')'); whole = false; return; }
    rows = rows.concat(s.results);
    if (!s.meta) { problems.push(who + ': no stamp beside its table (not this run\'s)'); whole = false; }
    else if (s.meta.stamp !== o.stamp) { problems.push(who + ': its table is from run ' + (s.meta.stamp || '(none)') + ', not this run (' + o.stamp + ')'); whole = false; }
    else {
      if (s.meta.expected !== s.results.length) problems.push(who + ': recorded ' + s.results.length + ' of ' + s.meta.expected + ' rows it chose (a row was lost before it was recorded)');
      if (s.meta.only) problems.push(who + ': ran only the rows ROWS=' + s.meta.only + ' chose, not the whole table');
      if (!Number.isInteger(s.meta.total)) { problems.push(who + ': does not say how many rows the table has'); whole = false; }
      chose += s.meta.expected;
      totals.push(s.meta.total);
    }
    if (s.code !== 0 && !s.results.some(function (r) { return status(r) === 'FAIL'; })) problems.push(who + ': exited ' + s.code + ' with no FAIL recorded');
  });
  if (whole && totals.length) {
    if (!totals.every(function (t) { return t === totals[0]; })) problems.push('the shards saw tables of different lengths (' + totals.join(', ') + ')');
    else if (chose !== totals[0]) problems.push('the shards chose ' + chose + ' of the table\'s ' + totals[0] + ' rows');
  }
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.name)) problems.push('a row recorded twice: ' + r.name);
    seen.add(r.name);
    if (threw(r)) problems.push(r.name + ' threw (no verdict): ' + r.failures.join('; '));
  }
  const counts = { ok: 0, limit: 0, FAIL: 0 };
  for (const r of rows) counts[status(r)]++;
  const fails = rows.filter(function (r) { return status(r) === 'FAIL'; });
  // Invariant A over every row, both ways: the base must be the base detector's run of this table's rows
  let invA = null;
  if (o.base === null) problems.push('no base table for this phase (--base was asked for)');
  else if (o.base !== undefined && !Array.isArray(o.base)) problems.push('the base table for this phase is not a list of rows');
  else if (o.base !== undefined) {
    const B = new Map();
    for (const b of o.base) {
      if (B.has(b.name)) problems.push('a row of the base recorded twice: ' + b.name);
      B.set(b.name, b);
      if (threw(b)) problems.push('a row of the base threw: ' + b.name + ' (no verdict to compare)');
    }
    for (const b of o.base) if (!seen.has(b.name)) problems.push('a row of the base is missing here: ' + b.name);
    invA = { rows: [], checks: [], trades: [] };
    for (const r of rows) {
      const b = B.get(r.name);
      if (!b) { problems.push('a row here is missing from the base: ' + r.name + ' (the base must be its detector\'s run of this table\'s rows)'); continue; }
      if (threw(b)) continue; // named above: no verdict on the base side, nothing to compare
      // A row on the trade list worse than the base here: an accepted trade, not an invariant A row (its cells excuse it)
      const t = threw(r) ? null : tradeAt(r, b);
      if (t) { invA.trades.push({ row: r, limit: r.trade, kinds: t.worse }); continue; }
      if (status(b) === 'ok' && status(r) !== 'ok') invA.rows.push(r);
      for (const k of r.kinds) if (b.kinds.indexOf(k) < 0) invA.checks.push(r.name + ' [' + k + ']');
    }
  }
  return { rows: rows, counts: counts, fails: fails, problems: problems, invA: invA, bad: fails.length + (invA ? invA.rows.length : 0) + problems.length };
}

/**
 * The limit a new cell of the table gets: M1's class, the two-tone beating at 2.5 Hz, the other two-tone rows (their
 * swells counted as kicks: the lanes' trade, PR 102), or the hop phase's.
 */
export function limitFor(name) {
  if (/^(M1: |M1 class [13]: |gate PR77 M[13]: |gate r5 M1: )/.test(name)) return 'LIM_PERCUSSION';
  if (/beating at 2\.5 Hz/.test(name)) return 'LIM_BEATING_SUBS';
  if (/^a breakdown on two tones \(.*\) beating at /.test(name)) return 'LIM_LANE_TRADE';
  return 'LIM_HOP_PHASE';
}

/**
 * The limit table from a whole sweep of main's detector (all 8 phases): for every row and phase, the checks it fails
 * that its own limit does not excuse (each result's `own`). A row keeps its limit's name from the previous table (at
 * each phase); a new one is named by limitFor and listed in `notes`. With a base sweep (base[k]: rows), a check the
 * base passes at that phase is never written (it would excuse a regression) and is a problem instead, unless the row
 * is on the trade list: then that phase's checks are a cell of the trade's limit (tradeAt), so one row can hold
 * the trade's cell at some phases and its usual limit's at others; a listed row worse at no phase is a problem
 * (spareTrades). A base phase that is not there is a problem, and no cell comes from that phase. The previous table
 * must be readable (its limits' names and its note).
 *   limitTableFrom(byPhase: { [k]: rows }, prev: { _how, cells }, base?: { [k]: rows | null })
 *   -> { table: { _how, cells: [{ row, limit, phases: { k: kinds } }] }, notes, problems }
 */
export function limitTableFrom(byPhase, prev, base) {
  const problems = [], notes = [];
  const ks = Object.keys(byPhase).sort();
  if (ks.join(',') !== '0,1,2,3,4,5,6,7') problems.push('the limit table needs all 8 phases, not ' + (ks.join(',') || 'none'));
  const readable = !!prev && typeof prev === 'object' && Array.isArray(prev.cells) && typeof prev._how === 'string' && prev._how.length > 0;
  if (!readable) problems.push('the limit table as it is now could not be read (it names the limits and holds the note)');
  const tradeLimits = new Set();
  for (const k of ks) for (const r of byPhase[k]) if (r.trade) tradeLimits.add(r.trade);
  // The previous table's names: per row and phase, and each row's usual (not a trade's) limit
  const prevAt = new Map(), prevUsual = new Map(), prevPairs = new Set();
  for (const c of readable ? prev.cells : []) {
    prevPairs.add(c.row + '\n' + c.limit);
    for (const k of Object.keys(c.phases || {})) prevAt.set(c.row + '\n' + k, c.limit);
    if (!tradeLimits.has(c.limit)) prevUsual.set(c.row, c.limit);
  }
  const cells = new Map();
  for (const k of ks) {
    let B = null;
    if (base !== undefined) {
      if (!base || !Array.isArray(base[k])) { problems.push('phase ' + k + ': no base table (--base was asked for): no cells from this phase'); continue; }
      B = new Map(base[k].map(function (r) { return [r.name, r]; }));
    }
    for (const r of byPhase[k]) {
      if (threw(r)) { problems.push('phase ' + k + ': ' + r.name + ' threw'); continue; }
      if (!r.own) { problems.push('phase ' + k + ': ' + r.name + ' has no `own` (a table from before the limit table: run the sweep again)'); continue; }
      let kinds = beyondOwn(r), lim = null;
      if (B) {
        const b = B.get(r.name);
        if (!b || threw(b)) {
          // No verdict on the base side: nothing to compare, so no cell (judgePhase names the row as well)
          if (kinds.length) problems.push('phase ' + k + ': ' + r.name + (!b ? ' has no row in the base' : ': its row in the base threw') + ' (no comparison): no cell from it');
          continue;
        }
        const t = tradeAt(r, b);
        if (t) { lim = r.trade; kinds = t.cell; }
        else {
          const reg = kinds.filter(function (x) { return b.kinds.indexOf(x) < 0; });
          for (const x of reg) problems.push('phase ' + k + ': ' + r.name + ' fails ' + x + ', which the base passes: a regression, not a limit');
          kinds = kinds.filter(function (x) { return reg.indexOf(x) < 0; });
        }
      }
      if (!kinds.length) continue;
      if (!lim) {
        // The name the previous table gave this row at this phase; with a base, never a trade's where it is no trade
        const p = prevAt.get(r.name + '\n' + k);
        lim = p && (!B || !tradeLimits.has(p)) ? p : prevUsual.get(r.name) || limitFor(r.name);
      }
      const key = r.name + '\n' + lim;
      if (!cells.has(key)) {
        if (!prevPairs.has(key)) notes.push('new in the table: ' + r.name + ' (' + lim + ')');
        cells.set(key, { row: r.name, limit: lim, phases: {} });
      }
      cells.get(key).phases[k] = kinds.slice().sort();
    }
  }
  for (const pr of spareTrades(byPhase, base)) problems.push(pr);
  for (const key of prevPairs) if (!cells.has(key)) notes.push('out of the table (no row of this name fails beyond its own limit under this limit: it passes now, or it was renamed or removed): ' + key.replace('\n', ' (') + ')');
  const list = Array.from(cells.values()).sort(function (a, b) { return a.limit < b.limit ? -1 : a.limit > b.limit ? 1 : a.row < b.row ? -1 : a.row > b.row ? 1 : 0; });
  return { table: { _how: readable ? prev._how : '', cells: list }, notes: notes, problems: problems };
}

/** The limit table's file: its note, then one cell per line (sorted as limitTableFrom sorts them). */
export function formatTable(how, cells) {
  return '{\n "_how": ' + JSON.stringify(how) + ',\n "cells": [\n' + cells.map(function (c) { return '  ' + JSON.stringify(c); }).join(',\n') + '\n ]\n}\n';
}

/** A row's cell in the markdown table: ok, LIMIT (the limit) and its failures, or FAIL and what it fails (a spare excuse too). */
export function verdictCell(r) {
  const st = status(r);
  return st === 'ok' ? 'ok' : (st === 'limit' ? 'LIMIT (' + r.limit + '): ' : 'FAIL: ') + says(r);
}

/** The sweep's options: each takes a value but the two of the limit table. */
const OPTIONS = { label: true, shards: true, phases: true, base: true, 'write-limits': false, 'check-limits': false };
/** A label or a base names files in dist/phase. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

/**
 * The sweep's options from its arguments and environment (scripts/detector-phases.mjs), each refusal a problem that
 * names the option: an unknown option, an option twice, an option with no value, a phase that is empty, not 0 to 7 or
 * twice, a label or base that is not a plain name, --write-limits with --check-limits or on fewer than 8 phases, ROWS
 * set (the sweep runs the whole table). Nothing falls back to a default once an option is given.
 *   parseOptions(argv, env) -> { o: { label, shards, phases, base, writeLimits, checkLimits }, problems }
 */
export function parseOptions(argv, env) {
  const problems = [], v = {};
  const o = { label: 'head', shards: 4, phases: [0, 1, 2, 3, 4, 5, 6, 7], base: '', writeLimits: false, checkLimits: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], name = a.slice(0, 2) === '--' ? a.slice(2) : '';
    if (!has(OPTIONS, name)) { problems.push('unknown option ' + JSON.stringify(a)); continue; }
    if (has(v, name)) problems.push('--' + name + ' given twice');
    if (!OPTIONS[name]) { v[name] = true; continue; }
    const x = argv[i + 1];
    if (x === undefined || x.slice(0, 2) === '--') { problems.push('--' + name + ' needs a value'); v[name] = null; continue; }
    v[name] = x;
    i++;
  }
  for (const n of ['label', 'base']) {
    if (typeof v[n] !== 'string') continue;
    if (NAME.test(v[n])) o[n] = v[n];
    else problems.push('--' + n + ' ' + JSON.stringify(v[n]) + ': a name of letters, digits, ".", "_" and "-" (it names files in dist/phase)');
  }
  if (typeof v.shards === 'string') {
    if (/^[1-9][0-9]*$/.test(v.shards)) o.shards = Number(v.shards);
    else problems.push('--shards ' + JSON.stringify(v.shards) + ': a whole number from 1');
  }
  if (typeof v.phases === 'string') {
    const said = '--phases ' + JSON.stringify(v.phases) + ': ';
    o.phases = [];
    for (const tok of v.phases.split(',')) {
      if (tok === '') problems.push(said + 'an empty phase');
      else if (!/^[0-7]$/.test(tok)) problems.push(said + JSON.stringify(tok) + ' is not a phase from 0 to 7');
      else if (o.phases.indexOf(Number(tok)) >= 0) problems.push(said + 'phase ' + tok + ' twice');
      else o.phases.push(Number(tok));
    }
  }
  o.writeLimits = v['write-limits'] === true;
  o.checkLimits = v['check-limits'] === true;
  if (o.writeLimits && o.checkLimits) problems.push('--write-limits or --check-limits, not both');
  const lim = o.writeLimits ? '--write-limits' : o.checkLimits ? '--check-limits' : '';
  if (lim && o.phases.slice().sort().join(',') !== '0,1,2,3,4,5,6,7') problems.push(lim + ' needs all 8 phases, not --phases ' + v.phases);
  if (env.ROWS) problems.push('ROWS is set (' + JSON.stringify(env.ROWS) + '): the sweep runs the whole table (unset it)');
  return { o: o, problems: problems };
}

/**
 * The environment of shard i of n at phase k: the sweep's own variables over the caller's. The writer's shards
 * (--write-limits) load the rows without the old limit table (NO_LIMIT_TABLE=1: it may name a row renamed or
 * removed since, test/harness/rows.ts applyLimitTable); every other run loads it, also when the caller had it set.
 */
export function shardEnv(env, k, i, o, stamp) {
  const e = Object.assign({}, env, { PAD8: String(k), QUIET: '1', SHARD: i + '/' + o.shards, TABLE_LABEL: o.label + '-p' + k, TABLE_STAMP: stamp });
  if (o.writeLimits) e.NO_LIMIT_TABLE = '1';
  else delete e.NO_LIMIT_TABLE;
  return e;
}
