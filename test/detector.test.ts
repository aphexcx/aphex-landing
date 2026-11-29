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
import { SR, setRate } from './harness/synth';

/** What a wrong return may cost: two called off inside this long is a storm. */
const STORM_SEC = 20;

/** Kick effects (onKick) heard this long after a real kick count as on it. */
const KICK_LATE = 0.12;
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
    // The kick effects (onKick: the Particles burst, the kick envelope) fire on kicks
    const ks = row.track.kickTimes;
    const off = r.kicks.filter(function (t) {
      return t >= e.phase![0] && t <= e.phase![1] && !ks.some(function (k) { return t >= k && t - k <= KICK_LATE; });
    }).length;
    if (off > 0.1 * n) fails.push(off + ' kick effects off the ' + n + ' kicks');
  }
  const iv = intervals(r);
  const breakAt = function (t0: number, t1: number): boolean {
    return iv.some(function (b) { return b[0] < t1 && b[1] > t0; });
  };
  for (const w of e.peak || []) {
    if (breakAt(w[0], w[1])) fails.push('breakdown during the kick ' + s1(w[0]) + '-' + s1(w[1]));
  }
  // The director's scenes follow: peak scenes while the kick plays, break scenes in a breakdown
  const sceneIs = function (w: [number, number], peak: number): boolean {
    for (let i = 0; i < r.times.length; i++) {
      if (r.times[i] >= w[0] && r.times[i] <= w[1] && r.peakScene[i] !== peak) return false;
    }
    return true;
  };
  for (const w of e.peak || []) if (!sceneIs(w, 1)) fails.push('a break scene during the kick ' + s1(w[0]) + '-' + s1(w[1]));
  for (const w of e.rest || []) if (!sceneIs(w, 0)) fails.push('a peak scene in the breakdown ' + s1(w[0]) + '-' + s1(w[1]));
  for (const w of e.rest || []) {
    const whole = iv.some(function (b) { return b[0] <= w[0] && b[1] >= w[1]; });
    if (!whole) fails.push('no breakdown throughout ' + s1(w[0]) + '-' + s1(w[1]));
  }
  const ds = drops(r);
  const standing = ds.filter(function (d) { return d.off < 0; });
  const late = e.dropLate || DROP_LATE;
  if (e.drops) {
    for (const want of e.drops) {
      if (!standing.some(function (d) { return d.t >= want && d.t <= want + late; })) {
        fails.push('no drop at the return ' + want.toFixed(2));
      }
    }
    for (const d of standing) {
      if (!e.drops.some(function (want) { return d.t >= want && d.t <= want + late; })) {
        fails.push('false drop ' + d.t.toFixed(2));
      }
    }
  }
  if (e.noFlash && ds.length) fails.push(ds.length + ' drop flash(es)');
  if (e.noKicksFrom !== undefined) {
    const k = r.kicks.filter(function (t) { return t >= e.noKicksFrom!; }).length;
    if (k) fails.push(k + ' kick effects where there is no kick');
  }
  if (e.maxFlashes !== undefined && ds.length > e.maxFlashes) fails.push(ds.length + ' drop flashes (at most ' + e.maxFlashes + ')');
  // Over every row: a wrong return costs one flash, never a storm
  const off = ds.filter(function (d) { return d.off >= 0; });
  for (let i = 1; i < off.length; i++) {
    if (off[i].t - off[i - 1].t < STORM_SEC) { fails.push('two returns called off within ' + STORM_SEC + ' s (' + off[i - 1].t.toFixed(2) + ', ' + off[i].t.toFixed(2) + ')'); break; }
  }
  for (const d of ds) {
    // A drop is a hard cut to a peak scene; a lone hit goes back to the break scene it interrupted
    const cut = r.scenes.filter(function (c) { return Math.abs(c.t - d.t) < 0.02 && c.how === 'cut' && c.kind === 'peak'; })[0];
    if (!cut) fails.push('no hard cut at the drop ' + d.t.toFixed(2));
    if (d.off >= 0) {
      const back = r.scenes.filter(function (c) { return Math.abs(c.t - d.off) < 0.02; })[0];
      if (!back || !cut || back.how !== 'back' || back.name !== cut.from) fails.push('the lone hit at ' + d.t.toFixed(2) + ' did not go back to its break scene');
    }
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
    const was = SR;
    setRate(row.sampleRate || 48000);
    let r: Run;
    try { r = run(row.track, { sampleRate: row.sampleRate }); } finally { setRate(was); }
    const res = judge(row, r);
    results.push(res);
    assert.deepEqual(res.failures, [], row.name + ': ' + res.failures.join('; '));
  });
}

after(function () {
  const head = '| row | gate | BPM read | beat vs kick, ms | breakdowns (s) | drops (s) | scenes (s, kind, how) | verdict |\n' +
    '|---|---|---|---|---|---|---|---|\n';
  const body = results.map(function (r) {
    return '| ' + [r.name, r.finding, r.bpm, r.phase, r.breakdowns, r.drops, r.scenes,
      r.failures.length ? (r.limit ? 'LIMIT (' + r.limit + '): ' : 'FAIL: ') + r.failures.join('; ') : 'ok'].join(' | ') + ' |';
  }).join('\n');
  const label = process.env.TABLE_LABEL || 'run';
  fs.mkdirSync('dist/test', { recursive: true });
  fs.writeFileSync('dist/test/detector-' + label + '.md', head + body + '\n');
  fs.writeFileSync('dist/test/detector-' + label + '.json', JSON.stringify(results, null, 1));
  console.log('\n' + head + body + '\n');
});
