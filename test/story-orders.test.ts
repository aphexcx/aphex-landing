// The deck bridge says two things of a deck on two ways that know nothing of each other: where it is (40 times a second, of
// a deck that stands 5 times: the first word can be a fifth of a second away) and what it holds (with the deck's next status, and the track's data when its player has answered: after a tenth
// of a second, or seconds, or half a minute). Here every order of them the bridge can produce, at a load, when it finds a
// deck, and at a late answer: what the page makes of them is the same in each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TrackAnalysis } from '../src/visualizer/story/map';
import { at, Booth, MAP, track } from './booth';
import { Chapter } from '../src/visualizer/story';

function start(chapter: Chapter, nth = 0): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[nth].fromBeat; }

/** When what is said, in seconds after the event; `again`: that nothing is known yet is said once more just before the data. */
interface Order { pos: number; holds: number; data: number; again: boolean }
const ORDERS: Order[] = [];
for (const pos of [0, 0.3]) for (const holds of [0, 0.12, 0.25, 0.6]) for (const data of [0.02, 0.4, 2.1]) for (const again of [false, true]) ORDERS.push({ pos, holds, data: holds + data, again });
const word = function (o: Order): string { return 'position after ' + o.pos + ' s, what it holds after ' + o.holds + ', its data after ' + o.data.toFixed(2) + (o.again ? ', null just before' : ''); };

/** The bridge tells of deck n in this order, from now on. */
function tell(b: Booth, n: number, o: Order, analysis: TrackAnalysis | null): void {
  b.on[n].from = b.t + o.pos;
  b.later(o.holds, function () { b.tells(n, null); });
  if (o.again) b.later(o.data - 0.01, function () { b.tells(n, null); });
  if (analysis) b.later(o.data, function () { b.data(n, analysis); });
}
function booth(): Booth { return new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' }); }
const tos = function (b: Booth): (string | null)[] { return b.calls.map(function (c) { return c.to; }); };
/** The network is gone for `sec`, and the bridge finds the decks again: each in its order. */
function found(b: Booth, sec: number, orders: Order[], known: (TrackAnalysis | null)[]): void {
  b.alive = false; b.run(sec);
  const first = Math.min(...orders.map(function (o) { return Math.min(o.pos, o.holds); }));
  b.later(first, function () { b.alive = true; });
  b.run(first + 0.001);
  orders.forEach(function (o, i) { tell(b, i + 1, Object.assign({}, o, { pos: o.pos - first, holds: o.holds - first, data: o.data - first }), known[i]); });
}

test('orders: the next track is loaded on the deck that leads', function () {
  for (const o of ORDERS) for (const how of ['stopped first', 'over the playing one']) {
    const b = booth();
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(100) }); b.run(9);
    if (how === 'stopped first') { b.set(1, { playing: false }); b.run(1); }
    b.puts(1, null, { playing: how !== 'stopped first', onAir: true, ms: at(2) });
    tell(b, 1, o, track('B'));
    b.run(3); b.set(1, { playing: true }); b.run(8);
    assert.deepEqual([tos(b), b.lead && b.lead.analysis.title], [['horizon', 'sign'], 'B'], how + ': ' + word(o));
    assert.ok(!b.frames.some(function (f) { return f.a.onDrop; }), 'no drop is played: ' + word(o));
  }
});

test('orders: a known track after one nobody knew, also with a key\'s scene on the screen', function () {
  for (const o of ORDERS) for (const playing of [false, true]) {
    const b = booth();
    b.load(1, null, { playing: true, onAir: true, ms: at(100) }); b.run(12);
    b.scene = 'picked'; b.show.keyed = true;
    b.puts(1, null, { playing, onAir: true, ms: at(2) });
    tell(b, 1, o, track('B'));
    b.run(3); b.set(1, { playing: true }); b.run(8);
    assert.deepEqual(tos(b), [null, 'sign'], (playing ? 'over the playing one: ' : 'stopped first: ') + word(o));
  }
});

test('orders: the bridge finds the decks again while a track plays: no new track, known or not', function () {
  for (const o of ORDERS) for (const known of [true, false]) for (const sec of [1.2, 4]) {
    const b = booth();
    b.load(1, known ? track('A') : null, { playing: true, onAir: true, ms: at(60) }); b.run(12);
    const n = b.calls.length;
    b.scene = 'picked'; b.show.keyed = true;
    found(b, sec, [o], [known ? track('A') : null]);
    b.run(15);
    assert.equal(b.calls.length, n, (known ? 'known' : 'unknown') + ', ' + sec + ' s away: ' + word(o));
    assert.equal(!!b.lead, known);
  }
});

test('orders: he plugs the Mac in while a deck plays: one scene, that track\'s', function () {
  for (const o of ORDERS) {
    const b = booth();
    b.alive = false;
    b.puts(1, track('A'), { playing: true, onAir: true, ms: at(60) }); b.run(1);
    found(b, 0.1, [o], [track('A')]);
    b.run(8);
    assert.deepEqual([tos(b), b.lead && b.lead.analysis.title], [['horizon'], 'A'], word(o));
  }
});

test('orders: the player answers late, for a track that leads unknown: its scene at a four-bar line, not in a build or a drop, never over a key', function () {
  for (const o of ORDERS.filter(function (x) { return x.pos === 0; })) for (const key of [false, true]) {
    const b = booth(), late = 12 + o.data;
    // when the answer comes the track is in its build
    b.load(1, null, { playing: true, onAir: true, ms: at(start('build') + 4) - late * 1000 }); b.run(12);
    assert.deepEqual(tos(b), [null]);
    if (key) { b.scene = 'picked'; b.show.keyed = true; }
    tell(b, 1, o, track('A'));
    b.run(o.data + 0.2);
    assert.equal(b.calls.length, 1, 'not at once: ' + word(o));
    b.beats(start('peak') - start('build') + 20, function () { if (b.calls.length > 1) return; assert.ok(b.lead, 'its deck leads: ' + word(o)); });
    assert.deepEqual(tos(b), key ? [null] : [null, 'horizon'], word(o));
    if (!key) assert.ok(b.frames.filter(function (f) { return f.t <= b.calls[1].t; }).slice(-1)[0].a.beatInBar === 0, 'on a bar');
  }
});

test('orders: two decks are found again in a blend, whichever is known first: the next one takes over as ever', function () {
  const some = ORDERS.filter(function (o) { return o.holds < 0.5; });
  for (const o of some) for (const p of some.filter(function (_, i) { return i % 14 === 0; })) for (const how of ['drop', 'outro']) {
    const b = booth();
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(how === 'drop' ? start('drop') + 18 : start('outro') - 60) }); b.run(5);
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(how === 'drop' ? start('drop') - 40 : 2) }); b.run(1);
    found(b, 3, [o, p], [track('A'), track('B')]);
    b.beats(how === 'drop' ? 34 : 30);
    if (how === 'outro') { b.set(1, { onAir: false }); b.beats(24); }
    assert.deepEqual(tos(b), ['horizon', 'sign'], how + ', deck 1: ' + word(o) + '; deck 2: ' + word(p));
    if (how === 'drop') assert.equal(b.calls[1].drop, true);
  }
});

test('orders: the next track\'s positions come before its name, from its drop: the old track\'s story does not go there', function () {
  for (const holds of [0.1, 0.25, 0.6]) for (const off of [0, 30, 70]) {
    const b = booth();
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(start('drop') + 18) }); b.run(9);
    b.puts(1, null, { playing: true, onAir: true, ms: at(start('drop', 1) + off) - 100 });
    b.later(holds, function () { b.tells(1, null); });
    const chapter = b.chapter();
    b.run(holds - 0.02, function () { assert.deepEqual([b.lead && b.lead.analysis.title, b.chapter(), b.a.onDrop], ['A', chapter, false]); });
    b.run(1);
    assert.equal(b.lead, null, 'its name is here, its data is not');
  }
});

// ---- A track loaded stopped, at its cue, on a deck that was playing. The deck says that it stands only with its first
// position, up to a fifth of a second after its name; its data can be here before that. Nothing of the track before may
// be taken for the new one's meanwhile: not that it played, not that it was on the air, not where it was

test('orders: a stopped track is loaded over the one that plays and leads: from its name on, the microphone; its scene when it is started', function () {
  for (const o of ORDERS) for (const onAir of [true, null]) {
    const b = booth(), what = (onAir ? 'a mixer: ' : 'no mixer: ') + word(o);
    b.load(1, track('A'), { playing: true, onAir, ms: at(start('drop')) - 9130 }); b.run(9); // an eighth of a second on is its drop
    b.puts(1, null, { playing: false, onAir, ms: at(0) });
    tell(b, 1, o, track('B'));
    let named = false;
    b.later(o.holds, function () { named = true; });
    b.run(5, function () { if (named) assert.deepEqual([b.lead && b.lead.analysis.title, b.a.bpm, b.a.onDrop, b.a.breakdown, b.a.dropFlash], [null, 120, false, false, 0], what); });
    assert.deepEqual(tos(b), ['horizon'], what);
    b.set(1, { playing: true }); b.run(1);
    assert.deepEqual([tos(b), b.lead && b.lead.analysis.title], [['horizon', 'sign'], 'B'], what);
  }
});

test('orders: a stopped track is loaded on one deck while the other plays: that one has the screen, the stopped one never', function () {
  for (const o of ORDERS) for (const onAir of [true, null]) for (const led of [true, false]) {
    const b = booth(), what = (onAir ? 'a mixer, ' : 'no mixer, ') + (led ? 'over the leading track: ' : 'over the track that led before: ') + word(o);
    b.load(1, track('A'), { playing: true, onAir, ms: at(start('peak') + 2) }); b.run(9);
    b.load(2, track('B'), { playing: true, onAir, ms: at(2) }); b.run(2);
    if (!led) { b.set(1, { playing: false }); b.run(12); b.set(1, { playing: true }); b.run(3); }
    assert.equal(b.lead!.analysis.title, led ? 'A' : 'B', what);
    b.set(1, { ms: at(start('drop')) - 130 }); b.run(0.08); // an eighth of a second on is its drop
    b.puts(1, null, { playing: false, onAir, ms: at(0) });
    tell(b, 1, o, track('C'));
    let named = false;
    b.later(o.holds, function () { named = true; });
    b.run(16, function () { if (named) assert.ok(b.lead ? b.lead.analysis.title === 'B' : led, what); });
    assert.deepEqual([tos(b), b.lead && b.lead.analysis.title], [['horizon', 'sign'], 'B'], what);
  }
});
