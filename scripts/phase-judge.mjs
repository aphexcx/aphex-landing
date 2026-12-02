// The verdict on one hop phase of the detector's sweep, from what its shards left (pure: no files, no processes;
// scripts/detector-phases.mjs runs the shards and reads their tables; test/detector-phases.test.ts tests this).
//
//   judgePhase({ stamp, shards: [{ code, results, meta }], base })
//     code     the shard's exit code;  results: the rows it recorded (null: it wrote no table);
//     meta     what it says of its run ({ stamp, expected }), or null;  base: undefined (not asked for) or the
//              base's rows at this phase (null: asked for and absent)
//   -> { rows, counts: { ok, limit, FAIL }, fails, problems, invA: { rows, checks } | null, bad }

const st = function (r) { return r.failures.length === 0 ? 'ok' : r.excused ? 'limit' : 'FAIL'; };

export function judgePhase(o) {
  const problems = [];
  let rows = [];
  for (const s of o.shards) if (s.results) rows = rows.concat(s.results);
  const counts = { ok: 0, limit: 0, FAIL: 0 };
  for (const r of rows) counts[st(r)]++;
  const fails = rows.filter(function (r) { return st(r) === 'FAIL'; });
  let invA = null;
  if (o.base) {
    const B = new Map(o.base.map(function (r) { return [r.name, r]; }));
    invA = { rows: [], checks: [] };
    for (const r of rows) {
      const b = B.get(r.name);
      if (!b) continue;
      if (st(b) === 'ok' && st(r) !== 'ok') invA.rows.push(r);
      for (const k of r.kinds) if (b.kinds.indexOf(k) < 0) invA.checks.push(r.name + ' [' + k + ']');
    }
  }
  return { rows: rows, counts: counts, fails: fails, problems: problems, invA: invA, bad: fails.length + (invA ? invA.rows.length : 0) + problems.length };
}
