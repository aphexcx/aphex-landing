// Kick beats (the kick test, step 2b): the state's second reading of the kick, once a beat on the beat
// clock. kickBeat decides one read beat and returns the run of kick beats it makes; the engine counts a
// kick beat from the third in a row (KB_RUN) unless the kick test heard that kick already. Its truth
// table, each gate at its edge and one step past it (a beat at 150 BPM: 0.35 beat = 140 ms):
//
//   #   run before  last place  rise  stands  peak/room  click  place ms | run after  why
//   1   0           -           8     1       1.0        3      0        | 1          every gate exactly at its edge: a kick beat, the first of a run
//   2   0           -           7.99  1       1.0        3      0        | 0          the bass rose too little into its peak
//   3   0           -           8     1       0.99       3      0        | 0          the peak is under the room's loud bass level
//   4   0           -           8     1       1.0        2.99   0        | 0          no click near the beat (a beating sub, a pad)
//   5   0           -           8     1       1.0        3      140      | 1          the peak 0.35 beat in: still a peak
//   6   0           -           8     1       1.0        3      141      | 0          later: a level still rising when the window closes (a ramp)
//   7   0           -           8     1       1.0        3      -20      | 1          the peak just before the clock's beat (inside WIN, from -0.05 beat)
//   8   2           80          12    4       1.5        10     100      | 3          the place within 20 ms of the beat before: the third steady one
//   9   2           80          12    4       1.5        10     60       | 3          20 ms the other way: still steady
//   10  2           80          12    4       1.5        10     101      | 1          21 ms away: a new run (beating peaks drift 22 to 31 ms a beat)
//   11  5           80          12    4       1.5        10     85       | 6          a run goes on
//   12  5           80          7     4       1.5        10     85       | 0          a beat that is not a kick beat ends the run
//   13  0           85          12    4       1.5        10     85       | 1          the beat before was none: the run starts again, whatever its place
//   14  0           -           8     0.99    1.0        3      0        | 0          the peak no higher than the bass before the beat: a level the bass
//                                                                                    already had, back after a fall (a sidechain's duck), not a kick's rise
//
// Round 2 (the gate's r1): `rise` is from the lowest level BEFORE the peak (a fall across the beat is no
// rise), and `stands` is the peak over the bass between the last beat's window and this one's. What the
// reading keeps across a seam: test/kick-beat-seams.test.ts.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { kickBeat, KB_CLICK, KB_EDGE, KB_LEVEL, KB_PLACE, KB_RISE, KB_RUN, KB_STANDS, KB_WIN1 } from '../src/visualizer/audio';

interface TableRow { n: number; run: number; last: number; rise: number; stands: number; room: number; click: number; place: number; after: number; why: string }
const BPM = 150;
const TABLE: TableRow[] = [
  { n: 1, run: 0, last: 0, rise: 8, stands: 1, room: 1.0, click: 3, place: 0, after: 1, why: 'every gate at its edge' },
  { n: 2, run: 0, last: 0, rise: 7.99, stands: 1, room: 1.0, click: 3, place: 0, after: 0, why: 'too little rise' },
  { n: 3, run: 0, last: 0, rise: 8, stands: 1, room: 0.99, click: 3, place: 0, after: 0, why: 'under the room' },
  { n: 4, run: 0, last: 0, rise: 8, stands: 1, room: 1.0, click: 2.99, place: 0, after: 0, why: 'no click' },
  { n: 5, run: 0, last: 0, rise: 8, stands: 1, room: 1.0, click: 3, place: 140, after: 1, why: 'the peak 0.35 beat in' },
  { n: 6, run: 0, last: 0, rise: 8, stands: 1, room: 1.0, click: 3, place: 141, after: 0, why: 'a ramp at the window\'s end' },
  { n: 7, run: 0, last: 0, rise: 8, stands: 1, room: 1.0, click: 3, place: -20, after: 1, why: 'the peak just before the beat' },
  { n: 8, run: 2, last: 80, rise: 12, stands: 4, room: 1.5, click: 10, place: 100, after: 3, why: 'steady, 20 ms later' },
  { n: 9, run: 2, last: 80, rise: 12, stands: 4, room: 1.5, click: 10, place: 60, after: 3, why: 'steady, 20 ms earlier' },
  { n: 10, run: 2, last: 80, rise: 12, stands: 4, room: 1.5, click: 10, place: 101, after: 1, why: 'moved 21 ms: a new run' },
  { n: 11, run: 5, last: 80, rise: 12, stands: 4, room: 1.5, click: 10, place: 85, after: 6, why: 'a run goes on' },
  { n: 12, run: 5, last: 80, rise: 7, stands: 4, room: 1.5, click: 10, place: 85, after: 0, why: 'not a kick beat ends the run' },
  { n: 13, run: 0, last: 85, rise: 12, stands: 4, room: 1.5, click: 10, place: 85, after: 1, why: 'no run before: it starts again' },
  { n: 14, run: 0, last: 0, rise: 8, stands: 0.99, room: 1.0, click: 3, place: 0, after: 0, why: 'no higher than the bass before the beat' },
];

test('the table\'s edges are the engine\'s constants', function () {
  assert.equal(KB_RISE, 8);
  assert.equal(KB_STANDS, 1);
  assert.equal(KB_LEVEL, 1.0);
  assert.equal(KB_CLICK, 3);
  assert.equal(KB_PLACE, 20);
  assert.equal(KB_RUN, 3);
  // The last place a peak may lie at 150 BPM, in whole ms (the place is read in whole ms)
  assert.equal(Math.floor((KB_WIN1 - KB_EDGE) * 60000 / BPM + 1e-9), 140);
});

for (const r of TABLE) {
  test('kickBeat row ' + r.n + ': ' + r.why, function () {
    assert.equal(kickBeat(r.run, r.last, r.rise, r.stands, r.room, r.click, r.place, BPM), r.after);
  });
}

test('a run of steady kick beats reaches KB_RUN on the third, and a moving place never does', function () {
  let run = 0, last = 0;
  const steady: number[] = [];
  for (const place of [80, 85, 90, 95]) { run = kickBeat(run, last, 12, 4, 1.5, 10, place, BPM); last = place; steady.push(run); }
  assert.deepEqual(steady, [1, 2, 3, 4]);
  run = 0; last = 0;
  const drifting: number[] = [];
  for (const place of [0, 25, 50, 75, 100]) { run = kickBeat(run, last, 12, 4, 1.5, 10, place, BPM); last = place; drifting.push(run); }
  assert.deepEqual(drifting, [1, 1, 1, 1, 1]);
});
