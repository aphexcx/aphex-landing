// The detector's decisions on named signals, as one table: the tempo it
// reads, where the picture's beat lands against the kick, every breakdown,
// every drop and every call-off. Each row also states what the show must
// decide on it; a row that decides otherwise fails. The director (PR 54's)
// runs on every frame and its changes are recorded, but its own rules (how
// long a show stays, how a change looks) are judged by its own suites.
//
// npm test prints the table and writes it to dist/test/.

import { after, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import { B_BEATS, BUILD_OVER, callOff, DROP_LATE, PHASE_MS, Row, rows } from './harness/rows';
import { inRoom } from './harness/room';
import { SR, setRate } from './harness/synth';
// A plain ES module beside the sweep script (no types)
// @ts-ignore
import { verdictCell } from '../scripts/phase-judge.mjs';

/** What a wrong return may cost: two called off inside this long is a storm. */
const STORM_SEC = 20;

/** Kick effects (onKick) heard this long after a real kick count as on it. */
const KICK_LATE = 0.12;

/** A kick the engine heard counts as that real kick from this long before it to this long after (s). */
const HEARD_EARLY = 0.02, HEARD_LATE = 0.08;
import { bpmAt, buildsOf, drops, intervals, median, phaseErrors, run, Run } from './harness/run';

interface Result {
  name: string;
  finding: string;
  limit: string;
  bpm: string;
  phase: string;
  breakdowns: string;
  drops: string;
  scenes: string;
  /** The builds it heard, each with its top. */
  builds: string;
  /** The real kicks the engine heard, of all the row's kicks. */
  heard: string;
  share: number;
  /** Invariant B: beats from the start of steady drums to the last moment of breakdown in them (0: none). */
  outBeats: number | null;
  failures: string[];
  /** Every failure is one the row's marked limit names. */
  excused?: boolean;
  /** The checks a limit of the table excuses here that the row passes (a spare excuse: the row fails for it). */
  spare?: string[];
  /** The checks the row's own limit excuses ('*': every one), for the limit table's writer. */
  own?: string[];
  /** The checks the limit table excuses on the row at this run's hop phase. */
  table?: string[];
  /** The limit of the trade the row is on (test/harness/rows.ts TRADES), for the sweep's comparison with its base. */
  trade?: string;
  /** The frames that said onBreakdown (s), and the seconds the director played break scenes after 6 s. */
  onBreakdown: number[];
  restSec: number;
  /** The kind of each failure (tempo, phase: the beat on the kick or locked on it, kickfx, peak, rest, drop, falsedrop, lone, storm, flash, kicks, heard, B, frame, return, build). */
  kinds: string[];
}

const s1 = function (x: number): string { return x === Infinity ? 'end' : x.toFixed(1); };

/** Runs of the row's kicks no more than 3.5 beats apart, at least 8 long: where steady drums play. */
function drumWindows(row: Row): [number, number][] {
  const e = row.expect;
  if (e.drums) return e.drums;
  const ks = row.track.kickTimes.slice().sort(function (a, b) { return a - b; });
  const gap = e.bpm ? 3.5 * 60 / e.bpm : 1.6;
  const out: [number, number][] = [];
  let i0 = 0;
  for (let i = 1; i <= ks.length; i++) {
    if (i === ks.length || ks[i] - ks[i - 1] > gap) {
      if (i - i0 >= 8) out.push([ks[i0], ks[i - 1]]);
      i0 = i;
    }
  }
  return out;
}

function judge(row: Row, r: Run): Result {
  const e = row.expect;
  const fails: string[] = [];
  const kinds: string[] = [];
  const fail = function (kind: string, msg: string): void { fails.push(msg); if (kinds.indexOf(kind) < 0) kinds.push(kind); };
  const end = r.seconds;
  const bpm = bpmAt(r, end);
  if (e.bpm !== undefined) {
    const want = e.octave ? [e.bpm, e.bpm * 2, e.bpm / 2] : [e.bpm];
    if (!want.some(function (w) { return Math.abs(bpm - w) <= 1; })) fail('tempo', 'tempo ' + bpm.toFixed(1) + ', not ' + e.bpm + (e.octave ? ' (or double or half)' : ''));
  }
  let phase = '';
  if (e.phase) {
    const beatKicks = e.onBeat || row.track.kickTimes;
    const errs = phaseErrors(r, beatKicks, e.phase[0], e.phase[1]);
    const n = beatKicks.filter(function (t) { return t >= e.phase![0] && t <= e.phase![1]; }).length;
    const m = median(errs);
    phase = errs.length ? (m >= 0 ? '+' : '') + m.toFixed(0) + ' (' + errs.length + '/' + n + ' locked)' : 'never locked';
    if (!errs.length || errs.length < n / 2) fail('phase', 'locked on ' + errs.length + ' of ' + n + ' kicks');
    else if (Math.abs(m) > (e.phaseMs || PHASE_MS)) fail('phase', 'beat ' + m.toFixed(0) + ' ms off the kick');
    // The kick effects (onKick: the Particles burst, the kick envelope) fire on kicks
    const ks = row.track.kickTimes;
    const nk = ks.filter(function (t) { return t >= e.phase![0] && t <= e.phase![1]; }).length;
    const off = r.kicks.filter(function (t) {
      return t >= e.phase![0] && t <= e.phase![1] && !ks.some(function (k) { return t >= k && t - k <= KICK_LATE; });
    }).length;
    if (off > 0.1 * nk) fail('kickfx', off + ' kick effects off the ' + nk + ' kicks');
  }
  const iv = intervals(r);
  const breakAt = function (t0: number, t1: number): boolean {
    return iv.some(function (b) { return b[0] < t1 && b[1] > t0; });
  };
  for (const w of e.peak || []) {
    if (breakAt(w[0], w[1])) fail('peak', 'breakdown during the kick ' + s1(w[0]) + '-' + s1(w[1]));
  }
  for (const w of e.rest || []) {
    const whole = iv.some(function (b) { return b[0] <= w[0] && b[1] >= w[1]; });
    if (!whole) fail('rest', 'no breakdown throughout ' + s1(w[0]) + '-' + s1(w[1]));
  }
  const ds = drops(r, e.bpm || 120);
  const standing = ds.filter(function (d) { return d.off < 0; });
  const late = e.dropLate || DROP_LATE;
  if (e.drops) {
    for (const want of e.drops) {
      if (!standing.some(function (d) { return d.t >= want && d.t <= want + late; })) {
        fail('drop', 'no drop at the return ' + want.toFixed(2));
      }
    }
    for (const d of standing) {
      if (!e.drops.some(function (want) { return d.t >= want && d.t <= want + late; })) {
        fail('falsedrop', 'false drop ' + d.t.toFixed(2));
      }
    }
  }
  if (e.noFlash && ds.length) fail('flash', ds.length + ' drop flash(es)');
  if (e.noKicksFrom !== undefined) {
    const k = r.kicks.filter(function (t) { return t >= e.noKicksFrom!; }).length;
    if (k) fail('kicks', k + ' kick effects where there is no kick');
  }
  if (e.maxFlashes !== undefined && ds.length > e.maxFlashes) fail('flash', ds.length + ' drop flashes (at most ' + e.maxFlashes + ')');
  // Over every row: a wrong return costs one flash, never a storm
  const off = ds.filter(function (d) { return d.off >= 0; });
  for (let i = 1; i < off.length; i++) {
    if (off[i].t - off[i - 1].t < STORM_SEC) { fail('storm', 'two returns called off within ' + STORM_SEC + ' s (' + off[i - 1].t.toFixed(2) + ', ' + off[i].t.toFixed(2) + ')'); break; }
  }
  for (const d of ds) {
    if (d.off < 0) continue;
    const lone = (e.lone || []).some(function (h) { return d.t >= h && d.t <= h + DROP_LATE; });
    if (!lone) fail('lone', 'flash called off at ' + d.t.toFixed(2) + ' (no lone hit there)');
    else if (d.off - d.t > callOff(e.bpm || 120)) fail('lone', 'lone hit at ' + d.t.toFixed(2) + ' called off only after ' + (d.off - d.t).toFixed(1) + ' s');
  }
  // Every frame says one thing: never onBreakdown with breakdown false, never two of onDrop, onBreakdown, onFalseReturn
  if (r.faults.length) fail('frame', r.faults.length + ' frame(s) contradict themselves, the first at ' + r.faults[0].toFixed(2));
  if (e.oneReturn !== undefined) {
    const from = e.oneReturn - 0.05;
    const bd = r.breakdownEvents.filter(function (t) { return t >= from; });
    const fr = r.falseReturns.filter(function (t) { return t >= from; });
    if (bd.length) fail('return', 'onBreakdown at ' + bd.map(function (t) { return t.toFixed(2); }).join(', ') + ' after the return');
    if (fr.length) fail('return', 'the return called off at ' + fr[0].toFixed(2));
  }
  // Which real kicks the engine heard
  const all = row.track.kickTimes;
  let nHeard = 0;
  for (const k of all) if (r.heard.some(function (h) { return h >= k - HEARD_EARLY && h <= k + HEARD_LATE; })) nHeard++;
  const share = all.length ? nHeard / all.length : 1;
  if (e.heard !== undefined && share < e.heard) fail('heard', 'heard ' + nHeard + ' of ' + all.length + ' kicks (under ' + Math.round(e.heard * 100) + ' %)');
  // Invariant B: out of the breakdown within B_BEATS of steady drums starting, and out to their end
  let outBeats: number | null = null;
  const beatSec = 60 / (e.bpm || 120);
  for (const w of drumWindows(row)) {
    let lastIn = -1;
    for (let i = 0; i < r.times.length; i++) if (r.times[i] >= w[0] && r.times[i] <= w[1] && r.breakdown[i] === 1) lastIn = r.times[i];
    const b = lastIn < 0 ? 0 : (lastIn - w[0]) / beatSec;
    outBeats = outBeats === null ? b : Math.max(outBeats, b);
    if (b > B_BEATS) fail('B', 'in a breakdown ' + b.toFixed(1) + ' beats into the drums from ' + w[0].toFixed(1) + (lastIn >= w[1] - 2 * beatSec ? ' (to their end)' : ''));
  }
  // Every row: the build is a rise inside a breakdown that says when it starts, and none is heard in the drums
  const bs = buildsOf(r);
  if (r.buildFaults.length) fail('build', r.buildFaults.length + ' frame(s) of a build that contradict themselves, the first at ' + r.buildFaults[0].toFixed(2));
  for (const w of drumWindows(row)) {
    const b = bs.filter(function (x) { return x.from < w[1] && x.to > w[0] + BUILD_OVER; })[0];
    if (b) fail('build', 'a build in the drums ' + s1(w[0]) + '-' + s1(w[1]) + ': ' + s1(b.from) + '-' + s1(b.to));
  }
  if (e.builds) {
    const left = bs.slice();
    for (const want of e.builds) {
      const i = left.findIndex(function (x) { return x.from >= want.from && x.from <= want.by; });
      const said = 'the build from ' + s1(want.from) + ' to ' + s1(want.until);
      if (i < 0) { fail('build', said + ' is not heard by ' + s1(want.by)); continue; }
      const x = left.splice(i, 1)[0];
      if (x.to < want.until - 0.05) fail('build', said + ' is given up at ' + s1(x.to));
      if (x.to > want.until + (want.over || BUILD_OVER)) fail('build', said + ' goes on to ' + s1(x.to));
      if (x.top < 0.5) fail('build', said + ' rises to ' + x.top.toFixed(2) + ' only');
    }
    for (const x of left) fail('build', 'a build where there is none: ' + s1(x.from) + '-' + s1(x.to));
  }
  return {
    name: row.name,
    finding: row.finding || '',
    limit: row.limit || '',
    bpm: bpm.toFixed(1),
    phase: phase,
    breakdowns: iv.map(function (b) { return s1(b[0]) + '-' + s1(b[1]); }).join(', ') || 'none',
    drops: ds.map(function (d) { return d.t.toFixed(2) + (d.off >= 0 ? ' (called off ' + d.off.toFixed(2) + ')' : ''); }).join(', ') || 'none',
    builds: bs.map(function (b) { return s1(b.from) + '-' + s1(b.to) + ' to ' + b.top.toFixed(2); }).join(', ') || 'none',
    scenes: r.scenes.map(function (c) { return s1(c.t) + ' ' + (c.kind === 'peak' ? 'P' : 'B') + ' ' + c.how; }).join(', ') || 'none',
    onBreakdown: r.breakdownEvents,
    restSec: r.peakScene.reduce(function (n, p, i) { return n + (p === 0 && r.times[i] > 6 ? 1 / r.fps : 0); }, 0),
    heard: nHeard + '/' + all.length,
    share: share,
    outBeats: outBeats,
    failures: fails,
    kinds: kinds,
  };
}

const results: Result[] = [];

/** No limit excuses a build heard wrongly, not even a row's own limit that names no kinds. */
const NEVER_EXCUSED = 'build';

/**
 * The checks a row's own marked limit excuses: every one ('*') when it names none, those of limitKinds, or none.
 * The limit table's (row.phaseLimit, this run's hop phase only) are apart: a limit excuses only the cells main fails,
 * at the phases where it fails them, so each check the table excuses here must fail here, or the excuse is spare.
 */
function ownExcuse(row: Row): string[] {
  return !row.limit ? [] : row.limitKinds || ['*'];
}

// SHARD=i/n runs every n-th row from the i-th (for parallel runs); ROWS=<regexp> runs the rows it matches
const shard = (process.env.SHARD || '0/1').split('/').map(Number);
const only = process.env.ROWS ? new RegExp(process.env.ROWS) : null;
const all = rows();
const chosen = all.filter(function (row, i) { return i % shard[1] === shard[0] && (!only || only.test(row.name)); });
// The sweep (scripts/detector-phases.mjs) reads this run's stamp, how many rows it chose of how many the table has,
// and its ROWS beside its table
const tableLabel = (process.env.TABLE_LABEL || 'run') + (process.env.SHARD ? '-' + shard[0] + 'of' + shard[1] : '');

for (const row of chosen) {
  test(row.name, function () {
    const was = SR;
    setRate(row.sampleRate || 48000);
    let res: Result;
    try {
      let r: Run;
      try { r = run(row.room ? inRoom(row.track, SR, row.room.name, row.room.seed) : row.track, { sampleRate: row.sampleRate }); } finally { setRate(was); }
      res = judge(row, r);
    } catch (e) {
      // A row that throws is recorded as a FAIL (with its own limit, and its signal dropped), so a sweep names it as a row
      // that threw, never as a row that is not there
      results.push({ name: row.name, finding: row.finding || '', limit: '', bpm: '', phase: '', breakdowns: '', drops: '', scenes: '', builds: '', heard: '',
        share: 0, outBeats: null, failures: ['the row threw: ' + String(e)], kinds: ['threw'], excused: false, own: ownExcuse(row), trade: row.trade, onBreakdown: [], restSec: 0 });
      if (row.done) row.done();
      throw e;
    }
    // A marked limit excuses the checks it names (all of them if it names none), and the limit table the checks main
    // fails at this hop phase; nothing else
    const own = ownExcuse(row), table = row.phaseLimit ? row.phaseLimit.kinds : [];
    res.own = own;
    res.table = table;
    res.trade = row.trade;
    if (row.phaseLimit) res.limit = (res.limit ? res.limit + '; ' : '') + row.phaseLimit.limit;
    res.excused = res.failures.length > 0 && res.kinds.every(function (k) { return k !== NEVER_EXCUSED && (own.indexOf('*') >= 0 || own.indexOf(k) >= 0 || table.indexOf(k) >= 0); });
    const spare = table.filter(function (k) { return res.kinds.indexOf(k) < 0 || own.indexOf('*') >= 0 || own.indexOf(k) >= 0; });
    res.spare = spare;
    results.push(res);
    if (row.done) row.done();
    if (!res.excused) assert.deepEqual(res.failures, [], row.name + ': ' + res.failures.join('; '));
    assert.deepEqual(spare, [], row.name + ': a spare excuse, the limit table excuses checks it passes (or its own limit excuses) at this hop phase: ' + spare.join(', '));
  });
}

after(function () {
  const head = '| row | gate | BPM read | beat vs kick, ms | kicks heard | B, beats | breakdowns (s) | drops (s) | builds (s) | scenes (s, kind, how) | verdict |\n' +
    '|---|---|---|---|---|---|---|---|---|---|---|\n';
  const body = results.map(function (r) {
    return '| ' + [r.name, r.finding, r.bpm, r.phase, r.heard, r.outBeats === null ? '' : r.outBeats.toFixed(1), r.breakdowns, r.drops, r.builds, r.scenes,
      verdictCell(r)].join(' | ') + ' |';
  }).join('\n');
  const label = tableLabel;
  fs.mkdirSync('dist/test', { recursive: true });
  fs.writeFileSync('dist/test/detector-' + label + '.md', head + body + '\n');
  fs.writeFileSync('dist/test/detector-' + label + '.json', JSON.stringify(results, null, 1));
  fs.writeFileSync('dist/test/detector-' + label + '.meta.json', JSON.stringify({ stamp: process.env.TABLE_STAMP || '', expected: chosen.length, recorded: results.length,
    total: all.length, only: process.env.ROWS || '' }));
  if (!process.env.QUIET) console.log('\n' + head + body + '\n');
});
