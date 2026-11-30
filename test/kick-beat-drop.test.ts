// A drop that a kick beat proves (round 3 of the kick test, the gate's r2 minor 2): the clock is not moved
// (the kick beat is read 0.4 beat after its beat), so the beat it lands in has already been published.
// Across such a drop each beat is published once (one onBeat), and a bar or a phrase starts only on a
// beat. In both orders the gate names: the drop inside the beat its kick beat was read on, and the drop
// after the next beat began (the full bass reached a moment later; forced here by holding the engine's
// fast bass level down until the clock has passed the next beat). One table.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { rows } from './harness/rows';
import { run } from './harness/run';
import { SR, setRate } from './harness/synth';

interface Eng { lastKick: number; bassFast: number; bassRef: number; beatHeardAt: number; beatKickBeat: number; waitKick: number; inBreakdown: boolean }
interface Pub { t: number; pos: number; phase: number; beat: boolean; bar: boolean; phrase: boolean }

type Order = 'in the beat its kick beat was read on' | 'after the next beat began';
interface Row { bpm: number; order: Order }
const TABLE: Row[] = [
  { bpm: 140, order: 'in the beat its kick beat was read on' },
  { bpm: 150, order: 'in the beat its kick beat was read on' },
  { bpm: 140, order: 'after the next beat began' },
  { bpm: 150, order: 'after the next beat began' },
];

function check(row: Row): void {
  const name = 'the kick in, as the doubt window\'s proof reads it: a late-bass groove @' + row.bpm;
  const r = rows().filter(function (x) { return x.name === name; })[0];
  assert.ok(r, 'row ' + name);
  const back = r.track.returns[0];
  const pubs: Pub[] = [];
  let drop = -1, dropPos = 0, byClick = true, first = -1;
  const was = SR; setRate(48000);
  try {
    run(r.track, {
      probe: function (t, engine, _d, f) {
        const e = engine as unknown as Eng;
        if (f.onDrop && drop < 0 && t > back) { drop = t; dropPos = f.beatPos; byClick = t - e.lastKick < 0.25; }
        if (row.order === 'after the next beat began' && drop < 0 && t > back && e.waitKick >= 0 && e.inBreakdown) {
          // The first kick back waits; keep the full bass away until a kick beat was counted and the clock is
          // early in a later beat (no kick of the kick test's fresh), then let the kick beat prove it there
          if (first < 0 && e.beatHeardAt > e.waitKick) first = e.beatKickBeat;
          const ph = f.beatPos - Math.floor(f.beatPos);
          if (first >= 0 && Math.floor(f.beatPos) > first && ph >= 0.02 && ph < 0.3 && t - e.lastKick >= 0.25) { e.bassFast = e.bassRef; e.beatHeardAt = t; }
          else e.bassFast = 0;
        }
        pubs.push({ t: t, pos: f.beatPos, phase: f.beatPhase, beat: f.onBeat, bar: f.onBar, phrase: f.onPhrase });
      },
    });
  } finally { setRate(was); r.done && r.done(); }
  assert.ok(drop > 0, 'the return drops');
  assert.equal(byClick, false, 'a kick beat proves it (the kick test heard no kick in the last quarter second)');
  if (row.order === 'after the next beat began') assert.ok(dropPos - Math.floor(dropPos) < 0.3, 'the drop lands early in a beat (at ' + dropPos.toFixed(3) + ')');
  else assert.ok(dropPos - Math.floor(dropPos) >= 0.3, 'the drop lands late in its beat (at ' + dropPos.toFixed(3) + ')');
  const near = pubs.filter(function (p) { return Math.abs(p.pos - dropPos) <= 4; });
  const beats = near.filter(function (p) { return p.beat; }).map(function (p) { return Math.floor(p.pos); });
  assert.deepEqual(beats, Array.from(new Set(beats)), 'each beat is published once across the drop: ' + beats.join(', '));
  const offBeat = near.filter(function (p) { return (p.bar || p.phrase) && p.phase > 0.1; });
  assert.deepEqual(offBeat.map(function (p) { return p.pos.toFixed(3); }), [], 'no bar or phrase starts off the beat');
}

for (const row of TABLE) test('a drop a kick beat proves publishes each beat once: ' + row.order + ' @' + row.bpm, function () { check(row); });
