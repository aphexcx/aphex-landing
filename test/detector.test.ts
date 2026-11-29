// The detector's decisions on named signals, as one table: the tempo it
// reads, where the picture's beat lands against the kick, every breakdown,
// every drop, and the scene kinds the director plays. Each row also states
// what the show must decide on it; a row that decides otherwise fails.
//
// npm test prints the table and writes it to dist/test/.

import { after, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import { CALL_OFF, DROP_LATE, PHASE_MS, Row, rows } from './harness/rows';
import { bpmAt, intervals, median, phaseErrors, run, Run } from './harness/run';

interface Result {
  name: string;
  finding: string;
  limit: string;
  bpm: string;
  phase: string;
  breakdowns: string;
  drops: string;
  scenes: string;
  failures: string[];
}

const s1 = function (x: number): string { return x === Infinity ? 'end' : x.toFixed(1); };

/** A flash is called off when the breakdown comes back within 3 s of it. */
function drops(r: Run): { t: number; off: number }[] {
  const iv = intervals(r);
  return r.drops.map(function (t) {
    const back = iv.filter(function (b) { return b[0] > t && b[0] - t < 3; })[0];
    return { t: t, off: back ? back[0] : -1 };
  });
}

function judge(row: Row, r: Run): Result {
  const e = row.expect;
  const fails: string[] = [];
  const end = r.seconds;
  const bpm = bpmAt(r, end);
  if (e.bpm !== undefined && Math.abs(bpm - e.bpm) > 1) fails.push('tempo ' + bpm.toFixed(1) + ', not ' + e.bpm);
  let phase = '';
  if (e.phase) {
    const errs = phaseErrors(r, row.track.kickTimes, e.phase[0], e.phase[1]);
    const n = row.track.kickTimes.filter(function (t) { return t >= e.phase![0] && t <= e.phase![1]; }).length;
    const m = median(errs);
    phase = errs.length ? (m >= 0 ? '+' : '') + m.toFixed(0) + ' (' + errs.length + '/' + n + ' locked)' : 'never locked';
    if (!errs.length || errs.length < n / 2) fails.push('locked on ' + errs.length + ' of ' + n + ' kicks');
    else if (Math.abs(m) > PHASE_MS) fails.push('beat ' + m.toFixed(0) + ' ms off the kick');
  }
  const iv = intervals(r);
  const breakAt = function (t0: number, t1: number): boolean {
    return iv.some(function (b) { return b[0] < t1 && b[1] > t0; });
  };
  for (const w of e.peak || []) {
    if (breakAt(w[0], w[1])) fails.push('breakdown during the kick ' + s1(w[0]) + '-' + s1(w[1]));
  }
  for (const w of e.rest || []) {
    const whole = iv.some(function (b) { return b[0] <= w[0] && b[1] >= w[1]; });
    if (!whole) fails.push('no breakdown throughout ' + s1(w[0]) + '-' + s1(w[1]));
  }
  const ds = drops(r);
  const standing = ds.filter(function (d) { return d.off < 0; });
  if (e.drops) {
    for (const want of e.drops) {
      if (!standing.some(function (d) { return d.t >= want && d.t <= want + DROP_LATE; })) {
        fails.push('no drop at the return ' + want.toFixed(2));
      }
    }
    for (const d of standing) {
      if (!e.drops.some(function (want) { return d.t >= want && d.t <= want + DROP_LATE; })) {
        fails.push('false drop ' + d.t.toFixed(2));
      }
    }
  }
  if (e.noFlash && ds.length) fails.push(ds.length + ' drop flash(es)');
  for (const d of ds) {
    if (d.off < 0) continue;
    const lone = (e.lone || []).some(function (h) { return d.t >= h && d.t <= h + DROP_LATE; });
    if (!lone) fails.push('flash called off at ' + d.t.toFixed(2) + ' (no lone hit there)');
    else if (d.off - d.t > CALL_OFF) fails.push('lone hit at ' + d.t.toFixed(2) + ' called off only after ' + (d.off - d.t).toFixed(1) + ' s');
  }
  return {
    name: row.name,
    finding: row.finding || '',
    limit: row.limit || '',
    bpm: bpm.toFixed(1),
    phase: phase,
    breakdowns: iv.map(function (b) { return s1(b[0]) + '-' + s1(b[1]); }).join(', ') || 'none',
    drops: ds.map(function (d) { return d.t.toFixed(2) + (d.off >= 0 ? ' (called off ' + d.off.toFixed(2) + ')' : ''); }).join(', ') || 'none',
    scenes: r.scenes.map(function (c) { return s1(c.t) + ' ' + (c.kind === 'peak' ? 'P' : 'B') + ' ' + c.how; }).join(', ') || 'none',
    failures: fails,
  };
}

const results: Result[] = [];

for (const row of rows()) {
  test(row.name, row.limit ? { todo: row.limit } : {}, function () {
    const res = judge(row, run(row.track));
    results.push(res);
    assert.deepEqual(res.failures, [], row.name + ': ' + res.failures.join('; '));
  });
}

after(function () {
  const head = '| row | gate | BPM read | beat vs kick, ms | breakdowns (s) | drops (s) | scenes (s, kind, how) | verdict |\n' +
    '|---|---|---|---|---|---|---|---|\n';
  const body = results.map(function (r) {
    return '| ' + [r.name, r.finding, r.bpm, r.phase, r.breakdowns, r.drops, r.scenes,
      (r.failures.length ? (r.limit ? 'LIMIT (' + r.limit + '): ' : 'FAIL: ') + r.failures.join('; ') : 'ok')].join(' | ') + ' |';
  }).join('\n');
  const label = process.env.TABLE_LABEL || 'run';
  fs.mkdirSync('dist/test', { recursive: true });
  fs.writeFileSync('dist/test/detector-' + label + '.md', head + body + '\n');
  fs.writeFileSync('dist/test/detector-' + label + '.json', JSON.stringify(results, null, 1));
  console.log('\n' + head + body + '\n');
});
