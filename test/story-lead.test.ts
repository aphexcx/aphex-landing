// When the lead passes from the track whose story is on the screen to the next one (passes() in decks.ts), as one table on
// the made-up booth. Deck 1 leads; deck 2 comes on the air at once in every row, at the beat given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { beatAt } from '../src/visualizer/story/decks';
import { storyAt } from '../src/visualizer/story/map';
import { at, Booth, MAP, TRACK, track } from './booth';
import { Chapter } from '../src/visualizer/story';

function start(chapter: Chapter, nth = 0): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[nth].fromBeat; }
const DROP = start('drop'), DROP2 = start('drop', 1), OUTRO = start('outro');

interface Row {
  name: string;
  /** The beats decks 1 and 2 are at when deck 2 comes on. */
  old: number;
  new: number;
  mixer?: false;
  /** The beat of deck 2 at which the DJ presses MASTER on it (left out: he does not, and deck 1 stays the tempo master). */
  master?: number;
  /** What the DJ does, by the beat deck 2 is at. */
  then?: [number, (b: Booth) => void][];
  /** For how many beats it is watched. */
  watch: number;
  /** Every hand-over: the beat deck 2 is at, the chapter deck 1 is in, and whether it is on a drop. */
  want: [number, RegExp, 'line' | 'drop'][];
}
const off = function (n: number) { return function (b: Booth): void { b.set(n, { onAir: false }); }; };
const stop = function (n: number) { return function (b: Booth): void { b.set(n, { playing: false }); }; };
/** Deck 1 is stopped, and the tempo master passes by itself to the other deck that plays (the CDJ-3000's manual, page 67). */
const over = function (b: Booth): void { b.set(1, { playing: false }); b.set(2, { master: true }); };

const ROWS: Row[] = [
  // The old track tells its story to its outro
  { name: 'a long blend from the old track\'s peak, MASTER pressed as it begins: at the first line in its outro', old: OUTRO - 42, new: 0, master: 0, watch: 70, want: [[48, /outro/, 'line']] },
  { name: 'brought in when the outro is on, MASTER at once: at the next line', old: OUTRO + 3, new: 5, master: 5, watch: 30, want: [[16, /outro/, 'line']] },
  // and through the outro until he has gone over to the new one
  { name: 'MASTER pressed late in the blend: at the next line after it', old: OUTRO - 10, new: 0, master: 37, watch: 60, want: [[48, /outro/, 'line']] },
  { name: 'MASTER pressed on a line: on that line', old: OUTRO - 10, new: 0, master: 32.1, watch: 60, want: [[32, /outro/, 'line']] },
  { name: 'MASTER taken back before the line: the old track has not ended', old: OUTRO - 10, new: 0, master: 34, then: [[44, function (b) { b.set(1, { master: true }); }]], watch: 60, want: [] },
  { name: 'MASTER never pressed, the old deck stopped: it passes by itself, and the scene at the next line', old: OUTRO - 10, new: 0, then: [[46, over]], watch: 70, want: [[48, /outro/, 'line']] },
  { name: 'MASTER never pressed, the old deck\'s fader pulled and left running: off the air, the same', old: OUTRO - 10, new: 0, then: [[46, off(1)]], watch: 70, want: [[52, /outro/, 'line']] },
  { name: 'MASTER never pressed and both faders up: the old scene stays', old: OUTRO - 10, new: 0, watch: 60, want: [] },
  { name: 'brought in on the old track\'s drop: the drop is not cut', old: DROP + 2, new: 0, watch: 100, want: [] },
  { name: 'brought in in its build: neither the build nor the drop is cut', old: DROP - 30, new: 0, watch: 100, want: [] },
  // He mixes on the drop
  { name: 'the new track\'s drop, over the old one\'s peak: on the drop', old: DROP + 40, new: DROP - 20, watch: 60, want: [[DROP, /peak/, 'drop']] },
  { name: 'the old track\'s build goes into the new one\'s drop', old: DROP2 - 24, new: DROP - 20, watch: 60, want: [[DROP, /build/, 'drop']] },
  { name: 'a double drop: the new one\'s', old: DROP2 - 20, new: DROP - 20, watch: 60, want: [[DROP, /build|drop/, 'drop']] },
  { name: 'on the air only after its drop began: nothing to mix on', old: DROP + 30, new: DROP + 3, watch: 60, want: [] },
  // The old deck goes
  { name: 'a hard cut on a line: at the first bar after it is sure', old: DROP + 40, new: 6, then: [[16, off(1)]], watch: 40, want: [[24, /peak/, 'line']] },
  { name: 'a hard cut between two lines: at the next line', old: DROP + 20, new: 6, then: [[20, off(1)]], watch: 40, want: [[32, /peak/, 'line']] },
  { name: 'the old deck stops in its build', old: DROP2 - 24, new: 0, then: [[5, stop(1)]], watch: 40, want: [[16, /build/, 'line']] },
  { name: 'a cut on the new track\'s drop: on the drop', old: DROP + 40, new: DROP - 20, then: [[DROP - 0.1, off(1)]], watch: 60, want: [[DROP, /peak/, 'drop']] },
  // The new track is pulled out
  { name: 'pulled out before the lead passed: nothing', old: DROP + 40, new: 0, then: [[30, off(2)]], watch: 60, want: [] },
  { name: 'pulled out in the hand-over: back at once', old: OUTRO + 1, new: 14, master: 14, then: [[20, off(2)]], watch: 60, want: [[16, /outro/, 'line'], [24.6, /outro/, 'line']] },
  // Without a mixer
  { name: 'no mixer: 128 beats of the new one, with the old one in its outro', mixer: false, old: OUTRO - 8, new: 0, watch: 150, want: [[128, /outro/, 'line']] },
  { name: 'no mixer: MASTER on the new one, with the old one in its outro', mixer: false, old: OUTRO - 8, new: 0, master: 20, watch: 60, want: [[32, /outro/, 'line']] },
  { name: 'no mixer: not on a drop nobody may hear', mixer: false, old: DROP + 40, new: DROP - 20, watch: 60, want: [] },
  { name: 'no mixer: the old deck stops', mixer: false, old: DROP + 40, new: 0, then: [[20, stop(1)]], watch: 40, want: [[32, /peak/, 'line']] },
  // No line to come to
  { name: 'a track held in a loop without a line of its own: after four bars', old: OUTRO + 1, new: 4, master: 4, then: [8, 12, 16, 20].map(function (t): [number, (b: Booth) => void] { return [t, function (b) { b.cue(2, 4); }]; }), watch: 24, want: [[NaN, /outro/, 'line']] },
];

test('the lead: three decks: it passes to the tempo master, not to one that came on the air after it', function () {
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' });
  b.load(1, track('A'), { playing: true, onAir: true, master: true, ms: at(OUTRO) - 9000 }); b.run(9);
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(0) }); b.beats(6);
  b.load(3, track('C'), { playing: true, onAir: true, ms: at(0) }); b.beats(6);
  assert.equal(b.scene, 'horizon');
  b.set(2, { master: true }); b.beats(17);
  assert.equal(b.scene, 'sign');
});

for (const r of ROWS) test('the lead: ' + r.name, function () {
  const mixer = r.mixer !== false, b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  b.load(1, track('A'), { playing: true, onAir: mixer || null, master: true, ms: at(r.old) - 9000 });
  b.run(9);
  assert.equal(b.scene, 'horizon');
  const first = b.calls.length;
  b.load(2, track('B'), { playing: true, onAir: mixer || null, ms: at(r.new) });
  const got: [number, string, string][] = [], todo = (r.then || []).slice();
  if (r.master !== undefined) { todo.push([r.master, function (x) { x.set(2, { master: true }); }]); todo.sort(function (x, y) { return x[0] - y[0]; }); }
  let gone = 0;
  b.beats(r.watch, function () {
    gone += 1 / 60 * TRACK.bpm / 60;
    const beat = beatAt(TRACK.beats, b.on[2].ms);
    for (const c of b.calls.slice(first + got.length)) got.push([beat, storyAt(MAP, TRACK, b.on[1].ms).chapter, c.drop ? 'drop' : 'line']);
    if (todo.length && gone + r.new >= todo[0][0]) todo.shift()![1](b);
  });
  const text = JSON.stringify(got);
  assert.equal(got.length, r.want.length, text);
  r.want.forEach(function (w, i) {
    if (w[0] === w[0]) assert.ok(got[i][0] - w[0] > -0.1 && got[i][0] - w[0] < 0.6, 'at beat ' + w[0] + ': ' + text);
    assert.match(got[i][1], w[1], text);
    assert.equal(got[i][2], w[2], text);
  });
  if (r.want.length === 1) assert.equal(b.scene, 'sign');
  if (r.want.length === 2) assert.equal(b.scene, 'horizon');
});
