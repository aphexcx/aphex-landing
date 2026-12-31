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
const on = function (n: number) { return function (b: Booth): void { b.set(n, { onAir: true }); }; };
const stop = function (n: number) { return function (b: Booth): void { b.set(n, { playing: false }); }; };
/** The mixer's LOW knob of a deck's channel: all the way down, and in the middle, where the bass is as recorded. */
const turn = function (n: number, low: number) { return function (b: Booth): void { b.decks.turned(n, low); }; };
const cut = function (n: number) { return function (b: Booth): void { b.decks.turned(n, 0); }; };
const up = function (n: number) { return function (b: Booth): void { b.decks.turned(n, 64); }; };
const both = function (...all: ((b: Booth) => void)[]) { return function (b: Booth): void { all.forEach(function (x) { x(b); }); }; };
/** He mixes as one does: the new track comes in with its bass cut, over one that has it. */
const MIXING: [number, (b: Booth) => void] = [0, both(up(1), cut(2))];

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
  // The mixer's LOW knobs are known: the bass swap (the new one's up, the old one's cut) says which track is the first one now
  { name: 'the bass swap, both on the air: at the new track\'s next bar line', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), cut(1))]], watch: 60, want: [[24, /peak/, 'line']] },
  { name: 'the new one\'s LOW comes up first, the old one\'s goes down two bars later: with that one', old: DROP + 34, new: 0, then: [MIXING, [13, up(2)], [21, cut(1)]], watch: 60, want: [[24, /peak/, 'line']] },
  { name: 'the old one\'s LOW was never touched, and goes to nothing within one frame, as a hand does it on a real mixer; then the new one\'s comes up: the bass swap', old: DROP + 34, new: 0, then: [[0, cut(2)], [20, both(turn(1, 63), turn(1, 41), turn(1, 18), cut(1))], [21.5, both(turn(2, 2), turn(2, 30), up(2))]], watch: 60, want: [[24, /peak/, 'line']] },
  { name: 'the bass swap in the old one\'s build: the same', old: DROP2 - 30, new: 0, then: [MIXING, [9, both(up(2), cut(1))]], watch: 40, want: [[12, /build/, 'line']] },
  { name: 'LOW up on both: none', old: OUTRO - 42, new: 0, then: [MIXING, [21, up(2)]], watch: 90, want: [] },
  { name: 'the old one\'s LOW cut while the new one\'s still is: none', old: OUTRO - 42, new: 0, then: [MIXING, [21, cut(1)]], watch: 90, want: [] },
  { name: 'the old one\'s LOW cut, and nobody knows the new one\'s: none', old: OUTRO - 42, new: 0, then: [[0, up(1)], [21, cut(1)]], watch: 90, want: [] },
  { name: 'the bass swap and back before the bar line: none', old: DROP + 34, new: 0, then: [MIXING, [20.7, both(up(2), cut(1))], [23, both(up(1), cut(2))]], watch: 40, want: [] },
  { name: 'the bass swap and a swap back within four bars: back at once', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), cut(1))], [30.5, both(up(1), cut(2))]], watch: 60, want: [[24, /peak/, 'line'], [30.5, /breakdown/, 'line']] },
  { name: 'the bass swap, back, and once more, all within four bars: the third waits until they are over', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), cut(1))], [30.5, both(up(1), cut(2))], [33, both(up(2), cut(1))]], watch: 60, want: [[24, /peak/, 'line'], [30.5, /breakdown/, 'line'], [48, /breakdown|build/, 'line']] },
  { name: 'the bass swap and a swap back later: at the old track\'s next bar line', old: DROP + 36, new: 0, then: [MIXING, [21, both(up(2), cut(1))], [45, both(up(1), cut(2))]], watch: 60, want: [[24, /peak/, 'line'], [48, /peak|breakdown|build/, 'line']] },
  { name: 'the new track\'s drop with the swap not yet made: on the drop, and it stays, also once the swap is made', old: DROP + 40, new: DROP - 20, then: [[DROP - 20, both(up(1), cut(2))], [DROP + 22, both(up(2), cut(1))]], watch: 60, want: [[DROP, /peak/, 'drop']] },
  { name: 'the same, and the old one\'s LOW is heard of only after the drop', old: DROP + 40, new: DROP - 20, then: [[DROP - 20, cut(2)], [DROP + 3, up(1)]], watch: 60, want: [[DROP, /peak/, 'drop']] },
  { name: 'the same, and the new one\'s LOW is heard of only after the drop, on its way up', old: DROP + 40, new: DROP - 20, then: [[DROP - 20, up(1)], [DROP + 3, function (b) { b.decks.turned(2, 2); }], [DROP + 4, both(up(2), cut(1))]], watch: 60, want: [[DROP, /peak/, 'drop']] },
  { name: 'the new track is in his headphones only, its LOW up, and the old one\'s is cut: none', old: DROP + 34, new: 0, then: [[0, both(off(2), up(1), up(2))], [21, cut(1)]], watch: 40, want: [] },
  { name: 'the bass swap, and the mixer\'s cable is pulled before the bar line: none', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), cut(1))], [22, function (b) { b.decks.unplugged(); }]], watch: 40, want: [] },
  { name: 'no mixer on the network, but its knobs are known: the bass swap', mixer: false, old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), cut(1))]], watch: 60, want: [[24, /peak/, 'line']] },
  { name: 'no mixer on the network, and the bass swap right before the new track\'s drop: on the drop', mixer: false, old: DROP + 40, new: DROP - 20, then: [[DROP - 20, both(up(1), cut(2))], [DROP - 0.3, both(up(2), cut(1))]], watch: 40, want: [[DROP, /peak/, 'drop']] },
  { name: 'the bass swap in the last bar before the new track\'s drop: on the drop, and not before it', old: DROP + 40, new: DROP - 20, then: [[DROP - 20, both(up(1), cut(2))], [DROP - 2.5, both(up(2), cut(1))]], watch: 40, want: [[DROP, /peak/, 'drop']] },
  { name: 'the bass swap in the drop\'s first beats: the drop has the lead already, and it stays', old: DROP + 40, new: DROP - 20, then: [[DROP - 20, both(up(1), cut(2))], [DROP + 1.5, both(up(2), cut(1))]], watch: 60, want: [[DROP, /peak/, 'drop']] },
  { name: 'the bass swap in the last four bars before the new track\'s drop: it waits for the drop', old: DROP + 28, new: DROP - 32, then: [[DROP - 32, both(up(1), cut(2))], [DROP - 9, both(up(2), cut(1))]], watch: 60, want: [[DROP, /peak|breakdown/, 'drop']] },
  { name: 'the bass swap five bars before it: at the bar line, and the new show is there for its drop', old: DROP + 28, new: DROP - 32, then: [[DROP - 32, both(up(1), cut(2))], [DROP - 21, both(up(2), cut(1))]], watch: 60, want: [[DROP - 20, /peak/, 'line']] },
  { name: 'the bass swap before the new track\'s drop, and back before it: the drop has the lead all the same, as ever', old: DROP + 28, new: DROP - 32, then: [[DROP - 32, both(up(1), cut(2))], [DROP - 9, both(up(2), cut(1))], [DROP - 5, both(up(1), cut(2))]], watch: 40, want: [[DROP, /peak|breakdown/, 'drop']] },
  { name: 'the new one\'s LOW was up all along, and the old one\'s is killed for a bar: no swap was meant, the old show is back with its bass', old: DROP + 34, new: 0, then: [[0, both(up(1), up(2))], [22, cut(1)], [26.5, up(1)]], watch: 60, want: [[24, /peak/, 'line'], [26.5, /peak|breakdown/, 'line']] },
  { name: 'LOW up on both on the new track\'s drop, and he cuts the new one\'s: the drop is not cut, the bass has its say four bars on', old: DROP + 40, new: DROP - 20, then: [[DROP - 20, both(up(1), up(2))], [DROP + 1.5, cut(2)]], watch: 60, want: [[DROP, /peak/, 'drop'], [DROP + 16, /breakdown|build|peak/, 'line']] },
  { name: 'LOW up on the new one, cut on the old one, and the new one\'s fader is flicked for a beat on the bar line: none', old: DROP + 34, new: 0, then: [[0, both(off(2), up(1), up(2))], [21, cut(1)], [23.6, function (b) { b.set(2, { onAir: true }); }], [24.9, off(2)]], watch: 40, want: [] },
  { name: 'LOW up on the new one, cut on the old one, and two flicks of the new one\'s fader a second and a half apart: none', old: DROP + 34, new: 0, then: [[0, both(off(2), up(1), up(2))], [21, cut(1)], [24.7, on(2)], [24.95, off(2)], [28.1, on(2)], [28.35, off(2)]], watch: 40, want: [] },
  { name: 'the bass swap, the old fader down, its LOW back in the middle for the next track, and that fader is flicked: the new show stays', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), cut(1))], [26, off(1)], [28, up(1)], [30.1, on(1)], [30.35, off(1)]], watch: 60, want: [[24, /peak/, 'line']] },
  { name: 'LOW a little under eleven o\'clock on the new one: not up yet, none', old: DROP + 34, new: 0, then: [MIXING, [21, both(turn(2, 47), cut(1))]], watch: 40, want: [] },
  { name: 'LOW at eleven o\'clock on the new one: the bass swap', old: DROP + 34, new: 0, then: [MIXING, [21, both(turn(2, 48), cut(1))]], watch: 40, want: [[24, /peak/, 'line']] },
  { name: 'LOW a little over half past nine on the old one: not cut yet, none', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), turn(1, 33))]], watch: 40, want: [] },
  { name: 'LOW at half past nine on the old one: the bass swap', old: DROP + 34, new: 0, then: [MIXING, [21, both(up(2), turn(1, 32))]], watch: 40, want: [[24, /peak/, 'line']] },
  // No line to come to
  { name: 'the bass swap to a track held in a loop without a bar line: after four bars, and back at once with the old one\'s LOW', old: DROP + 34, new: 5, then: ([[5, both(up(1), cut(2))], [6, both(up(2), cut(1))], [28, up(1)]] as [number, (b: Booth) => void][]).concat([7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30, 32.5].map(function (t): [number, (b: Booth) => void] { return [t, function (b) { b.cue(2, 5); }]; })).sort(function (x, y) { return x[0] - y[0]; }), watch: 28, want: [[NaN, /./, 'line'], [NaN, /./, 'line']] },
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

function play(r: Row): void {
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
  assert.equal(b.scene, r.want.length % 2 ? 'sign' : 'horizon');
}
for (const r of ROWS) test('the lead: ' + r.name, function () { play(r); });

test('the lead: the bass swap in the intro of a track that begins in the middle of a bar: on its own bar line all the same', function () {
  for (const late of [1, 2, 3]) { // beats missing before its first
    const cutOff = Object.assign(track('B'), { beats: TRACK.beats.slice(late) }), b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(DROP + 34) - 9000 }); b.run(9);
    b.load(2, cutOff, { playing: true, onAir: true, ms: at(4) });
    both(up(1), cut(2))(b); b.beats(4.6); both(up(2), cut(1))(b);
    const n = b.calls.length;
    b.beats(5, function () { if (b.calls.length === n) return; const on = beatAt(TRACK.beats, b.on[2].ms); if (b.scene === 'sign' && b.t === b.calls[n].t) assert.ok(on % 4 < 0.1, late + ' missing: at beat ' + (on % 4 + 1) + ' of the bar'); });
    assert.equal(b.scene, 'sign');
  }
});

test('the lead: the bass swap goes to the deck that has the bass, not to the newest; and to a track without a beat grid', function () {
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(DROP + 34) - 9000 }); b.run(9);
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(0) }); b.beats(6);
  b.load(3, track('C'), { playing: true, onAir: true, ms: at(0) });
  both(up(1), cut(2), cut(3))(b); b.beats(8);
  both(up(2), cut(1))(b); b.beats(5);
  assert.equal(b.scene, 'sign');
  const c = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  c.load(1, track('A'), { playing: true, onAir: true, ms: at(DROP + 34) - 9000 }); c.run(9);
  c.load(2, Object.assign(track('B'), { beats: [] }), { playing: true, onAir: true });
  both(up(1), cut(2))(c); c.beats(12); assert.equal(c.scene, 'horizon');
  both(up(2), cut(1))(c); c.beats(1);
  assert.equal(c.scene, 'sign');
});

test('the lead: a third track\'s drop takes the lead at once, also while the bass swap waits for its own', function () {
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(DROP + 34) - 9000 }); b.run(9);
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 40) }); b.beats(2);
  b.load(3, track('C'), { playing: true, onAir: true, ms: at(DROP - 30) });
  both(up(1), cut(2), cut(3))(b); b.beats(24);
  both(up(2), cut(1))(b); b.beats(5);
  assert.equal(b.scene, 'horizon', 'the swap waits: its track drops in a few beats');
  b.beats(2);
  assert.deepEqual([b.scene, b.calls[b.calls.length - 1].drop], ['blackhole', true]);
});

test('the lead: with every knob known and no LOW cut the table is the one without knobs, to the row', function () {
  const known = both(up(1), up(2)), plain = ROWS.filter(function (r) { return !/LOW|bass|swap/.test(r.name); });
  assert.equal(plain.length, 23);
  for (const r of plain) play(Object.assign({}, r, { then: ([[r.new, known]] as [number, (b: Booth) => void][]).concat(r.then || []) }));
});

test('the lead: the stats say in a word what decides: the bass, once two channels\' LOW knobs are known, else the faders', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(8) }); b.run(1);
  assert.match(b.decks.line(), /^deck 1 at [0-9.]+ · lead: faders$/);
  b.decks.turned(1, 64); assert.match(b.decks.line(), /faders$/);
  b.decks.turned(2, 0); assert.match(b.decks.line(), /lead: bass$/);
  b.decks.unplugged(); assert.match(b.decks.line(), /faders$/);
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
