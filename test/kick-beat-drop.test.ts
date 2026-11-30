// A drop that a kick beat proves (round 3 of the kick test, the gate's r2 minor 2): the clock is not moved
// (the kick beat is read 0.4 beat after its beat), so the beat it lands in has already been published.
// Across such a drop each beat is published once (one onBeat), and a bar or a phrase starts only on a
// beat. In both orders the gate names: the drop inside the beat its kick beat was read on, and the drop
// after the next beat began (the full bass reached a moment later; forced here by holding the engine's
// fast bass level down until the clock has passed the next beat). And (the follow-up to the gate's r3
// minor 1) a kick beat that proves the waiting first kick while that kick's click is still under a
// quarter second old: the kick beat's peak lies 0.2 s or more after the click (so it is a second kick)
// and is read before the click's quarter second ends. Forced here: the counted kick beat is put in at
// that moment. Its sibling (the gate's PR 98 minor): a kick of the kick test's heard without the full bass
// while the first waits (it proves nothing), then 0.2 s or more later a kick beat counted as the bass
// comes in, inside that onset's quarter second. Forced the same way. The class: on a proven drop the
// click's branch is taken only when the proof is the kick test's own kick. A drop a kick beat proves
// leaves the clock where it is; a second kick of the kick test's that proves a waiting one (the normal
// groove's return in doubt) still lands its drop on a downbeat. One table.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { rows } from './harness/rows';
import { run } from './harness/run';
import { SR, setRate } from './harness/synth';

interface Eng { lastKick: number; bassFast: number; bassRef: number; beatKick: number; beatHeardAt: number; waitKick: number; inBreakdown: boolean }
interface Pub { t: number; pos: number; phase: number; beat: boolean; bar: boolean; phrase: boolean }

type Order = 'in the beat its kick beat was read on' | 'after the next beat began' | 'while the waiting kick\'s click is fresh' |
  'after a kick of the kick test\'s without the full bass' | 'on a second click of the kick test\'s';
interface Row { bpm: number; order: Order }
const TABLE: Row[] = [
  { bpm: 140, order: 'in the beat its kick beat was read on' },
  { bpm: 150, order: 'in the beat its kick beat was read on' },
  { bpm: 140, order: 'after the next beat began' },
  { bpm: 150, order: 'after the next beat began' },
  { bpm: 140, order: 'while the waiting kick\'s click is fresh' },
  { bpm: 150, order: 'while the waiting kick\'s click is fresh' },
  { bpm: 140, order: 'after a kick of the kick test\'s without the full bass' },
  { bpm: 150, order: 'after a kick of the kick test\'s without the full bass' },
  { bpm: 140, order: 'on a second click of the kick test\'s' },
  { bpm: 150, order: 'on a second click of the kick test\'s' },
];

function check(row: Row): void {
  const click = row.order === 'on a second click of the kick test\'s';
  const name = 'the kick in, as the doubt window\'s proof reads it: ' + (click ? 'a normal groove' : 'a late-bass groove') + ' @' + row.bpm;
  const r = rows().filter(function (x) { return x.name === name; })[0];
  assert.ok(r, 'row ' + name);
  const back = r.track.returns[0];
  const pubs: Pub[] = [];
  let drop = -1, dropPos = 0, byClick = true, first = -1, armed = -1, forced = false, prevPos = 0, step = 0, waitingAtDrop = false;
  let onset = -1, kickAtDrop = -1, beatAtDrop = false;
  const was = SR; setRate(48000);
  try {
    run(r.track, {
      probe: function (t, engine, _d, f) {
        const e = engine as unknown as Eng;
        if (f.onDrop && drop < 0 && t > back) {
          drop = t; dropPos = f.beatPos; step = f.beatPos - prevPos;
          byClick = t - e.lastKick < 0.25; waitingAtDrop = armed >= 0 && e.lastKick === armed;
          kickAtDrop = e.lastKick; beatAtDrop = f.onBeat;
        }
        prevPos = f.beatPos;
        if (row.order === 'while the waiting kick\'s click is fresh' && drop < 0 && t > back && e.inBreakdown) {
          if (armed < 0 && e.waitKick >= 0) armed = e.waitKick;
          // A kick beat counted now, its peak just before this frame and 0.2 s or more after the waiting click
          if (armed >= 0 && !forced && e.lastKick === armed && t - armed >= 0.205 && t - armed < 0.232) {
            e.beatKick = t - 0.004; e.beatHeardAt = t; e.bassFast = Math.max(e.bassFast, e.bassRef); forced = true;
          }
        }
        if (row.order === 'after a kick of the kick test\'s without the full bass' && drop < 0 && t > back && e.inBreakdown) {
          if (armed < 0 && e.waitKick >= 0) armed = e.waitKick;
          // A kick of the kick test's 0.1 s after the waiting one, heard without the full bass (held down);
          // then a kick beat counted 0.2 s or more after it, as the bass comes in, inside its quarter second
          if (armed >= 0 && onset < 0 && t - armed >= 0.1) { e.lastKick = t; onset = t; }
          if (onset >= 0 && !forced) {
            if (t - onset >= 0.205 && t - onset < 0.232) { e.beatKick = t - 0.004; e.beatHeardAt = t; e.bassFast = Math.max(e.bassFast, e.bassRef); forced = true; }
            else e.bassFast = 0;
          }
        }
        if (row.order === 'after the next beat began' && drop < 0 && t > back && e.waitKick >= 0 && e.inBreakdown) {
          // The first kick back waits; keep the full bass away until a kick beat was counted and the clock is
          // early in a later beat (no kick of the kick test's fresh), then let the kick beat prove it there
          if (first < 0 && e.beatHeardAt > e.waitKick) first = Math.floor(f.beatPos);
          const ph = f.beatPos - Math.floor(f.beatPos);
          if (first >= 0 && Math.floor(f.beatPos) > first && ph >= 0.02 && ph < 0.3 && t - e.lastKick >= 0.25) { e.bassFast = e.bassRef; e.beatHeardAt = t; }
          else e.bassFast = 0;
        }
        pubs.push({ t: t, pos: f.beatPos, phase: f.beatPhase, beat: f.onBeat, bar: f.onBar, phrase: f.onPhrase });
      },
    });
  } finally { setRate(was); r.done && r.done(); }
  assert.ok(drop > 0, 'the return drops');
  if (click) {
    // A second kick of the kick test's proves it: the drop lands on a downbeat (the clock moves onto it)
    assert.ok(byClick, 'a kick of the kick test\'s proves it');
    assert.ok(Math.abs(dropPos - Math.round(dropPos)) < 1e-9 && beatAtDrop, 'the drop lands on a downbeat and starts a beat there (at ' + dropPos.toFixed(3) + ')');
    return;
  }
  if (row.order === 'while the waiting kick\'s click is fresh') {
    assert.ok(forced, 'the kick beat was put in inside the waiting click\'s quarter second');
    assert.ok(byClick && waitingAtDrop, 'the kick beat proves it while the waiting kick\'s click is still fresh');
  } else if (row.order === 'after a kick of the kick test\'s without the full bass') {
    assert.ok(forced, 'the kick beat was put in inside the onset\'s quarter second');
    assert.ok(byClick && kickAtDrop === onset && kickAtDrop !== armed, 'the kick beat proves it while that onset (not the waiting kick) is still fresh');
  } else assert.equal(byClick, false, 'a kick beat proves it (the kick test heard no kick in the last quarter second)');
  if (row.order === 'after the next beat began') assert.ok(dropPos - Math.floor(dropPos) < 0.3, 'the drop lands early in a beat (at ' + dropPos.toFixed(3) + ')');
  if (row.order === 'in the beat its kick beat was read on') assert.ok(dropPos - Math.floor(dropPos) >= 0.3, 'the drop lands late in its beat (at ' + dropPos.toFixed(3) + ')');
  // The clock goes on through the drop frame as through any frame (1/60 s of beats, give or take a phase pull)
  assert.ok(Math.abs(step - row.bpm / 3600) < 0.05, 'the drop leaves the clock where it is (it moved ' + step.toFixed(3) + ' beat in that frame)');
  const near = pubs.filter(function (p) { return Math.abs(p.pos - dropPos) <= 4; });
  const beats = near.filter(function (p) { return p.beat; }).map(function (p) { return Math.floor(p.pos); });
  assert.deepEqual(beats, Array.from(new Set(beats)), 'each beat is published once across the drop: ' + beats.join(', '));
  const offBeat = near.filter(function (p) { return (p.bar || p.phrase) && p.phase > 0.1; });
  assert.deepEqual(offBeat.map(function (p) { return p.pos.toFixed(3); }), [], 'no bar or phrase starts off the beat');
}

for (const row of TABLE) test('a drop a kick beat proves publishes each beat once: ' + row.order + ' @' + row.bpm, function () { check(row); });
