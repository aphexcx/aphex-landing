// When the lead passes from the track whose story is on the screen to the next one (passes() in decks.ts), as one table on
// the made-up booth. Deck 1 leads; deck 2 comes on the air at once in every row, at the beat given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { beatAt } from '../src/visualizer/story/decks';
import { storyAt } from '../src/visualizer/story/map';
import { at, Booth, MAP, TRACK, track } from './booth';
import { madeUp } from './made-up-tracks';
import { Chapter } from '../src/visualizer/story';

function start(chapter: Chapter, nth = 0): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[nth].fromBeat; }
const DROP = start('drop'), DROP2 = start('drop', 1), OUTRO = start('outro');

interface Row {
  name: string;
  /** The beats decks 1 and 2 are at when deck 2 comes on. */
  old: number;
  new: number;
  mixer?: false;
  /** What the DJ does, by the beat deck 2 is at. */
  then?: [number, (b: Booth) => void][];
  /** For how many beats it is watched. */
  watch: number;
  /** Every hand-over: the beat deck 2 is at, the chapter deck 1 is in, and whether it is on a drop. */
  want: [number, RegExp, 'line' | 'drop'][];
}
const off = function (n: number) { return function (b: Booth): void { b.set(n, { onAir: false }); }; };
const stop = function (n: number) { return function (b: Booth): void { b.set(n, { playing: false }); }; };

const ROWS: Row[] = [
  // While both are on the air he is mixing, and the old scene stays: the scene is the new track's when only that is heard
  { name: 'a long blend over the old track\'s peak and outro, both faders up: the old scene stays', old: OUTRO - 42, new: 0, watch: 90, want: [] },
  { name: 'the same, until the old fader goes down between two lines: at the next line', old: OUTRO - 42, new: 0, then: [[56, off(1)]], watch: 70, want: [[64, /outro/, 'line']] },
  { name: 'the old fader goes down right before a line: at the first bar line once that is sure', old: OUTRO - 42, new: 0, then: [[47, off(1)]], watch: 70, want: [[52, /outro/, 'line']] },
  { name: 'the old deck is stopped with its fader up: the same', old: OUTRO - 42, new: 0, then: [[56, stop(1)]], watch: 70, want: [[64, /outro/, 'line']] },
  { name: 'MASTER pressed on the new deck, both on the air: that is no word on what is heard', old: OUTRO - 10, new: 0, then: [[20, function (b) { b.set(2, { master: true }); }]], watch: 50, want: [] },
  { name: 'a cut on the old fader, under two seconds: none', old: OUTRO - 10, new: 0, then: [[20, off(1)], [23, function (b) { b.set(1, { onAir: true }); }]], watch: 50, want: [] },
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
  { name: 'pulled out in the hand-over, the old fader up again: back at once', old: OUTRO + 1, new: 8, then: [[8.5, off(1)], [18, function (b) { b.set(1, { onAir: true }); b.set(2, { onAir: false }); }]], watch: 60, want: [[16, /outro/, 'line'], [22.6, /outro/, 'line']] },
  // Without a mixer
  { name: 'a mixer, and 150 beats of both in the old one\'s outro: he is still mixing', old: OUTRO - 8, new: 0, watch: 150, want: [] },
  { name: 'no mixer: 128 beats of the new one, with the old one in its outro', mixer: false, old: OUTRO - 8, new: 0, watch: 150, want: [[128, /outro/, 'line']] },
  { name: 'no mixer: not on a drop nobody may hear', mixer: false, old: DROP + 40, new: DROP - 20, watch: 60, want: [] },
  { name: 'no mixer: the old deck stops', mixer: false, old: DROP + 40, new: 0, then: [[20, stop(1)]], watch: 40, want: [[32, /peak/, 'line']] },
  // No line to come to
  { name: 'a track held in a loop without a line of its own: after four bars', old: OUTRO + 1, new: 4, then: [[4.5, off(1)] as [number, (b: Booth) => void]].concat([8, 12, 16, 20].map(function (t): [number, (b: Booth) => void] { return [t, function (b) { b.cue(2, 4); }]; })), watch: 30, want: [[NaN, /outro/, 'line']] },
];

test('the lead: three decks on the air: when the leading one goes, to the newest of the others', function () {
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(OUTRO) - 9000 }); b.run(9);
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(0) }); b.beats(6);
  b.load(3, track('C'), { playing: true, onAir: true, ms: at(0) }); b.beats(20);
  assert.equal(b.scene, 'horizon');
  b.set(1, { onAir: false }); b.beats(21);
  assert.equal(b.scene, 'blackhole');
});

for (const r of ROWS) test('the lead: ' + r.name, function () {
  const mixer = r.mixer !== false, b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  b.load(1, track('A'), { playing: true, onAir: mixer || null, master: true, ms: at(r.old) - 9000 });
  b.run(9);
  assert.equal(b.scene, 'horizon');
  const first = b.calls.length;
  b.load(2, track('B'), { playing: true, onAir: mixer || null, ms: at(r.new) });
  const got: [number, string, string][] = [], todo = (r.then || []).slice();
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

// The new track's file begins in the middle of a bar: its four-bar lines are the music's all the same
for (const pickup of [0, 1, 2, 3]) for (const bars of [16, 31]) test('the lead passes on a downbeat of the new track\'s intro: ' + pickup + ' beats before its first bar line, then ' + bars + ' bars', function () {
  const t = madeUp([['drums', bars], ['full', 32], ['pads', 16], ['rise', 8], ['full', 32], ['drums', 16]], { bpm: TRACK.bpm, pickup }), groove = pickup + 4 * bars;
  // The old fader goes down between two lines: at the next one. Right before a line: at the first bar line once that is sure
  for (const [down, want] of [[groove - 40, groove - 32], [groove - 33, groove - 28]]) {
    const b = new Booth({ 'A|nobody|167': 'horizon', [t.id]: 'sign' });
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(OUTRO) - 9000 });
    b.run(9);
    b.load(2, t, { playing: true, onAir: true, ms: t.beats[groove - 60].ms });
    const n = b.calls.length;
    let got = NaN;
    b.beats(54, function () {
      const beat = beatAt(t.beats, b.on[2].ms);
      if (beat >= down) b.on[1].onAir = false;
      if (got !== got && b.calls.length > n) got = beat;
    });
    assert.equal(b.scene, 'sign');
    assert.ok(got - want > -0.1 && got - want < 0.6, 'down at ' + down + ': at beat ' + got + ', not ' + want);
    assert.equal(t.beats[Math.floor(got + 0.1)].bar, 1);
  }
});
