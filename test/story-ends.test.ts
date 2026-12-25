// What ends when a deck loads, leaves the air, stops or comes back, and when the lead passes: nothing the page remembers
// may outlive what it was about, and nothing off the air drives the screen. One table on the made-up booth; and a deck
// whose data cannot be used, which gives the clock to the microphone and never throws in a frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { beatAt, Decks } from '../src/visualizer/story/decks';
import { TrackAnalysis } from '../src/visualizer/story/map';
import { at, Booth, heard, MAP, TRACK, track } from './booth';
import { Chapter } from '../src/visualizer/story';

function start(chapter: Chapter, nth = 0): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[nth].fromBeat; }
const DROP = start('drop'), OUTRO = start('outro');

/** Deck 1 has led with track A for nine seconds and stands at `beat`; `known` false: nobody has its data. */
function led(beat: number, more: { mixer?: boolean; known?: boolean } = {}): Booth {
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' });
  const sec = more.known === false ? 12 : 9;
  b.load(1, more.known === false ? null : track('A'), { playing: true, onAir: more.mixer === false ? null : true, ms: at(Math.floor(beat)) + (beat % 1) * 60000 / TRACK.bpm - sec * 1000 });
  b.run(sec);
  assert.equal(b.calls.length, 1);
  return b;
}
/** For `sec` every frame is the microphone's: its tempo, a beat that goes on, no deck's breakdown or drop. */
function byEar(b: Booth, sec: number, what: string): void {
  let beat = b.a.beatPos;
  b.run(sec, function () {
    assert.equal(b.lead, null, what);
    assert.deepEqual([b.a.bpm, b.a.breakdown, b.a.onDrop, b.a.dropFlash], [120, false, false, 0], what);
    assert.ok(b.a.beatPos > beat && b.a.beatPos - beat < 0.1, what + ': the beat stepped ' + (b.a.beatPos - beat));
    beat = b.a.beatPos;
  });
}
/** Loads a track on a deck as the bridge says it: nothing at once, then its data. */
function next(b: Booth, n: number, name: string, wait = 0.3): void {
  const was = b.on[n];
  b.load(n, null, { playing: false, onAir: was.onAir, ms: 0 });
  b.run(wait);
  b.data(n, track(name));
}
const tos = function (b: Booth): (string | null)[] { return b.calls.map(function (c) { return c.to; }); };

const ROWS: { name: string; run: (b: Booth) => void; from?: number; known?: false; mixer?: false }[] = [
  // ---- The deck that leads loads another track
  { name: 'it loads the next track and leaves it stopped: the microphone', run: function (b) {
    b.set(1, { playing: false }); b.run(1);
    next(b, 1, 'B');
    byEar(b, 12, 'the new track stands still');
    b.set(1, { playing: true }); b.run(1);
    assert.deepEqual([tos(b), b.lead!.analysis.title], [['horizon', 'sign'], 'B']);
  } },
  { name: 'pulled off the air it plays on, loads the next and is tried in the headphones: the microphone', run: function (b) {
    b.set(1, { onAir: false }); b.run(2.1);
    byEar(b, 3, 'off the air');
    next(b, 1, 'B');
    b.set(1, { playing: true, ms: at(DROP - 6) });
    byEar(b, 10, 'over its drop, in the headphones');
    b.set(1, { ms: at(2) }); byEar(b, 2, 'searched');
    b.set(1, { onAir: true }); b.run(1);
    assert.deepEqual([tos(b), b.lead!.analysis.title], [['horizon', 'sign'], 'B']);
  } },
  { name: 'stopped, loaded and tried in the headphones within two seconds', run: function (b) {
    b.set(1, { playing: false, onAir: false }); b.run(0.4);
    next(b, 1, 'B');
    b.set(1, { playing: true, ms: at(DROP - 6) });
    byEar(b, 10, 'over its drop, in the headphones');
  } },
  { name: 'loaded over the playing track, on the air: a new track, a new scene', run: function (b) {
    b.run(4);
    b.load(1, null, { playing: true, onAir: true, ms: at(2) }); b.run(0.3);
    b.data(1, track('B')); b.run(1);
    assert.deepEqual([tos(b), b.lead!.analysis.title], [['horizon', 'sign'], 'B']);
  } },
  { name: 'a track nobody knew is followed by a known one: that one\'s own scene', known: false, run: function (b) {
    b.set(1, { playing: false }); b.run(0.5);
    next(b, 1, 'B'); b.run(4);
    b.set(1, { playing: true }); b.run(1);
    assert.deepEqual(tos(b), [null, 'sign']);
  } },
  // ---- It leaves the air, and comes back
  { name: 'off the air with nobody else on it: the microphone; back again: the same scene', run: function (b) {
    b.set(1, { onAir: false }); b.run(2.1);
    byEar(b, 8, 'off the air');
    b.set(1, { onAir: true }); b.run(1);
    assert.deepEqual([tos(b), b.lead!.analysis.title], [['horizon'], 'A']);
  } },
  { name: 'off the air and searched through while the next deck waits for its line: no story, and the beat that is heard', from: DROP + 20, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(1) }); b.run(0.5);
    b.set(1, { onAir: false }); b.run(2.1);
    b.set(1, { ms: at(DROP - 1) + 30000 / TRACK.bpm }); // half a beat off the other's
    let n = 0;
    b.beats(8, function () {
      if (b.calls.length > 1) return;
      assert.deepEqual([b.a.onDrop, b.a.breakdown], [false, false]);
      const d = Math.abs(b.a.beatPhase - beatAt(TRACK.beats, b.on[2].ms) % 1);
      if (++n > 40) assert.ok(Math.min(d, 1 - d) < 0.1, 'the beat of deck 2, not ' + d);
    });
    assert.ok(n > 60);
    b.beats(12);
    assert.deepEqual(tos(b), ['horizon', 'sign']);
  } },
  { name: 'a cut of three seconds on its fader does not shut out the deck that came after it', from: OUTRO - 40, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(1) }); b.run(1);
    b.set(1, { onAir: false }); b.run(2.6);
    assert.equal(b.calls.length, 1, 'deck 2 is not at its line yet');
    b.set(1, { onAir: true }); b.beats(60);
    assert.deepEqual(tos(b), ['horizon'], 'he goes on mixing');
    b.set(1, { onAir: false }); b.beats(22);
    assert.deepEqual(tos(b), ['horizon', 'sign']);
  } },
  // ---- A deck that comes back tells where it is now, not where it was when it left
  ...(['groove', 'peak', 'breakdown', 'outro'] as Chapter[]).map(function (where) {
    return { name: 'deck 2 is pulled just before its drop and comes back in its ' + where + ': no drop', from: DROP + 18, run: function (b: Booth): void {
      b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 7) }); b.beats(3);
      b.set(2, { onAir: false }); b.run(2.2); // two seconds on it is off for good: in the first beat of its drop
      b.set(2, { ms: at(start(where) + 5) }); b.run(0.5);
      b.set(2, { onAir: true });
      b.beats(5, function () { assert.ok(!b.a.onDrop && b.a.dropFlash < 0.5, 'a false drop'); });
      assert.deepEqual(tos(b), ['horizon']);
    } };
  }),
  ...([['breakdown', 'peak'], ['drop', 'groove'], ['build', 'outro'], ['outro', 'groove'], ['groove', 'breakdown']] as [Chapter, Chapter][]).map(function (x) {
    return { name: 'the leading deck leaves in its ' + x[0] + ' and comes back in its ' + x[1] + ': that, from the first frame', from: start(x[0]) - 4, run: function (b: Booth): void {
      b.set(1, { onAir: false }); b.run(2.2); // two seconds on it is off for good: in the first beat of that chapter
      byEar(b, 1, 'off the air');
      b.load(2, track('B'), { playing: true, onAir: false, ms: at(15) });
      b.set(1, { ms: at(start(x[1]) + 5) }); b.run(0.2);
      b.set(1, { onAir: true }); b.set(2, { onAir: true });
      b.beats(3, function () {
        if (b.calls.length > 1) return; // rightly: from the outro, at deck 2's line
        assert.equal(b.chapter(), x[1]);
        assert.deepEqual([b.a.breakdown, b.a.onDrop], [x[1] === 'breakdown', false]);
        assert.ok(b.a.dropFlash < 0.01);
      });
      if (x[1] !== 'outro') assert.deepEqual(tos(b), ['horizon'], 'deck 2 stood at its line');
    } };
  }),
  { name: 'deck 2 plays into its drop off the air, is stopped, cued to its groove and brought on within two seconds: no drop', from: DROP + 18, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 5) }); b.beats(4.5);
    b.set(2, { onAir: false }); b.beats(1);
    b.set(2, { playing: false }); b.run(0.4);
    b.set(2, { ms: at(start('groove') + 5) }); b.run(0.3);
    b.set(2, { playing: true, onAir: true });
    b.beats(5, function () { assert.ok(!b.a.onDrop && b.a.dropFlash < 0.5, 'a false drop'); });
    assert.deepEqual(tos(b), ['horizon']);
  } },
  { name: 'deck 2 plays into its drop off the air, is cued to two beats before it and brought on: the drop, when it comes', from: DROP + 18, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 5) }); b.beats(4.5);
    b.set(2, { onAir: false }); b.beats(1);
    b.set(2, { ms: at(DROP - 2), onAir: true });
    b.beats(1.8);
    assert.deepEqual(tos(b), ['horizon'], 'not before its drop');
    b.beats(1);
    assert.deepEqual([tos(b), b.calls[1] && b.calls[1].drop], [['horizon', 'sign'], true]);
  } },
  { name: 'the same, just after the leading track\'s own drop: that is no matter of deck 2', from: DROP - 6.5, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 5) }); b.beats(4.5);
    b.set(2, { onAir: false }); b.beats(1);
    b.set(2, { playing: false }); b.run(0.4);
    b.set(2, { ms: at(start('groove') + 5) }); b.run(0.3);
    assert.equal(b.chapter(), 'drop');
    assert.ok(b.a.dropFlash > 0.4, 'it has just struck');
    b.set(2, { playing: true, onAir: true });
    b.beats(5, function () { assert.ok(!b.a.onDrop, 'a false drop'); });
    assert.deepEqual(tos(b), ['horizon']);
  } },
  { name: 'deck 2 comes to its drop too soon after a hand-over and is cued back a little: its drop takes the lead when it may', from: DROP + 18, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 5) }); b.beats(5.5);
    b.load(3, track('C'), { playing: true, onAir: true, ms: at(DROP - 14) });
    assert.deepEqual(tos(b), ['horizon', 'sign'], 'deck 2 dropped');
    b.beats(14.5); // deck 3 is in its drop, not four bars after the last
    b.cue(3, DROP - 2); b.beats(3);
    assert.deepEqual([tos(b), b.calls[2] && b.calls[2].drop], [['horizon', 'sign', 'blackhole'], true]);
  } },
  { name: 'the leading track just goes into its outro and is jumped back sixteen beats: it is not over', from: OUTRO - 6, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(16) + 60000 / TRACK.bpm * 7.5 }); // its line is two beats after the outro's
    b.beats(6.5); b.cue(1, OUTRO - 16);
    b.beats(8);
    assert.deepEqual(tos(b), ['horizon'], 'he made it longer');
  } },
  { name: 'the leading deck goes back out of a chapter\'s first beats and is stopped, its cue point in the outro: it is not over', from: start('breakdown') - 2, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(16) + 60000 / TRACK.bpm * 11.5 }); // its line is four and a half beats on
    b.beats(3); b.cue(1, start('breakdown') - 3); b.beats(0.3);
    b.set(1, { playing: false, ms: at(OUTRO + 4) });
    b.beats(3); // (its line has gone by; two seconds after the stop the track is over)
    assert.deepEqual(tos(b), ['horizon']);
  } },
  { name: 'the lead passes two beats after the old track\'s phrase line, on the new one\'s: that is a phrase line too', from: OUTRO - 6, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: b.on[1].ms - at(OUTRO - 6) + at(24) });
    b.later(120 / TRACK.bpm, function () { b.set(1, { onAir: false }); }); // (off for sure two seconds on: between the two lines)
    const lines: string[] = [];
    b.beats(12, function () { if (b.a.onPhrase) lines.push(b.lead!.analysis.title); });
    assert.deepEqual([tos(b), lines], [['horizon', 'sign'], ['A', 'B']]);
  } },
  // ---- The deck that waits for its line leaves
  { name: 'the waiting deck is pulled out and comes again later: at its line, not at once', from: OUTRO + 2, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(2) }); b.beats(6);
    b.set(2, { onAir: false }); b.beats(14);
    b.set(2, { onAir: true, ms: at(5) }); b.set(1, { onAir: false }); b.beats(9);
    assert.equal(b.calls.length, 1, 'beat 14 is no line');
    b.beats(4);
    assert.deepEqual(tos(b), ['horizon', 'sign']);
  } },
  { name: 'another deck comes while one waits: it waits for a line of its own', from: OUTRO + 2, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(4) }); b.beats(2);
    for (let i = 0; i < 6; i++) { b.beats(2); b.cue(2, 4); } // held in a loop with no line in it
    b.load(3, track('C'), { playing: true, onAir: true, ms: at(2) }); b.set(1, { onAir: false }); b.beats(8);
    assert.equal(b.calls.length, 1, 'beat 10 is no line');
    b.beats(8);
    assert.deepEqual(tos(b), ['horizon', 'blackhole']);
  } },
  // ---- The lead passes
  ...[1, 2, 6, 14].map(function (ago) {
    return { name: 'a double drop, ' + ago + ' beats after the old track\'s own: the new one\'s drop flashes', from: DROP + ago - 8, run: function (b: Booth): void {
      b.load(2, track('B'), { playing: true, onAir: true, ms: at(DROP - 8) });
      let drops = 0;
      b.beats(9, function () { if (b.calls.length > 1 && b.a.onDrop) { drops++; assert.equal(b.a.dropFlash, 1); assert.equal(b.a.beatInBar, 0); } });
      assert.deepEqual([tos(b), b.calls[1].drop, drops], [['horizon', 'sign'], true, 1]);
    } };
  }),
  { name: 'from the old track\'s breakdown into the new one\'s: that begins too', from: start('breakdown') + 2, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(start('breakdown') + 9) }); b.run(0.5);
    b.set(1, { playing: false });
    let begins = 0;
    b.beats(24, function () { if (b.calls.length > 1 && b.a.onBreakdown) begins++; });
    assert.deepEqual([tos(b), begins], [['horizon', 'sign'], 1]);
  } },
  // ---- The keys win
  { name: 'a track that comes again has the scene a key gave it, also four bars later', from: OUTRO + 2, run: function (b) {
    b.scene = 'picked';
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(8) });
    b.set(1, { playing: false, onAir: false }); b.beats(20); b.run(3);
    b.set(2, { ms: at(OUTRO + 2) }); b.beats(4);
    b.load(1, null, { playing: false, onAir: false }); b.run(0.3); b.data(1, track('A'));
    b.set(1, { playing: true, onAir: true, ms: at(8) }); b.set(2, { onAir: false }); b.beats(60);
    assert.deepEqual(tos(b), ['horizon', 'sign', 'picked']);
  } },
  { name: 'a key pressed before the track\'s data came: the key\'s scene stays', known: false, run: function (b) {
    b.scene = 'picked'; b.show.keyed = true;
    b.data(1, track('A')); b.beats(40);
    assert.deepEqual(tos(b), [null]);
  } },
];

for (const r of ROWS) test('what ends: ' + r.name, function () { r.run(led(r.from === undefined ? 100 : r.from, r)); });

test('a load leaves nothing of the old track on its deck: every field is as on a deck that was never heard', function () {
  const decks = new Decks(function () { return 100; });
  const deck = function (): { [field: string]: unknown } { return (decks as unknown as { decks: { [field: string]: unknown }[] }).decks[0]; };
  decks.receive({ t: 'track', deck: 1, ref: 'first', analysis: null });
  const never = Object.assign({}, deck()), fields = Object.keys(never).filter(function (f) { return ['n', 'ref', 'load'].indexOf(f) < 0; });
  assert.ok(fields.length > 15);
  for (const ref of ['next', null, 'first']) {
    const load = deck().load as number;
    for (const f of fields) deck()[f] = 'the old track\'s';
    decks.receive({ t: 'track', deck: 1, ref, analysis: null });
    for (const f of fields) assert.deepEqual([f, deck()[f]], [f, never[f]]);
    assert.deepEqual([deck().n, deck().ref], [1, ref]);
    assert.ok(deck().load as number > load, 'another load');
  }
});

test('data that cannot be used: the microphone, never a throw in a frame, and one word in the console', function (t) {
  const bad: [string, TrackAnalysis][] = [
    ['one beat', Object.assign(track('B'), { beats: TRACK.beats.slice(0, 1) })],
    ['no beat', Object.assign(track('B'), { beats: [] })],
    ['beats that are none', Object.assign(track('B'), { beats: [null, null, null] as never })],
    ['no list of beats', Object.assign(track('B'), { beats: undefined as never })],
    ['a waveform that is none', Object.assign(track('B'), { wave: { perSecond: 150 } as never })],
  ];
  for (const [what, analysis] of bad) for (const late of [true, false]) {
    const said: string[] = [];
    const e = t.mock.method(console, 'error', function (x: unknown) { said.push(String(x)); }), w = t.mock.method(console, 'warn', function (x: unknown) { said.push(String(x)); });
    const b = new Booth({ 'B|nobody|167': 'sign' });
    b.load(1, late ? null : analysis, { playing: true, onAir: true, ms: at(30) });
    if (late) { b.run(12); b.data(1, analysis); }
    b.run(1);
    b.data(1, Object.assign({}, analysis)); // more of its data: the same grid again
    byEar(b, 14, what + (late ? ', late' : ''));
    assert.deepEqual(tos(b), late ? [null, 'sign'] : ['sign'], what);
    assert.equal(said.length, 1, what + ': ' + said.join(' / '));
    e.mock.restore(); w.mock.restore();
  }
});

/** Makes a field of a track's data throw from `when` on (seconds). */
function breaks(o: TrackAnalysis, field: 'beats' | 'wave', when: number, now: () => number): TrackAnalysis {
  const v = o[field];
  return Object.defineProperty(o, field, { get: function () { if (now() > when) throw new Error('gone'); return v; } });
}
for (const where of ['beats', 'wave'] as const) test('a fault inside a frame, in the leading track\'s ' + where + ': the microphone has that very frame, no beat is lost or told twice, one word in the console', function (t) {
  const said: string[] = [];
  t.mock.method(console, 'error', function (x: unknown) { said.push(String(x)); });
  for (let k = 0; k < 30; k++) { // on every frame of a beat
    said.length = 0;
    let now = 0, beat = NaN, first = NaN, beats = 0, lead = 0;
    const when = 6 + k / 60 + 0.005, clock = function (): number { return now; }, d = new Decks(clock);
    const show = { cur: { scene: { name: 'x' } }, scenes: [], keyed: false, handOver: function () { /* */ } };
    d.setLocal({}, []);
    d.receive({ t: 'track', deck: 1, ref: 'x', analysis: breaks(track('A'), where, when, clock) });
    for (let i = 0; i < 480; i++) {
      now += 1 / 60;
      d.receive({ t: 'pos', deck: 1, ref: 'x', ms: at(start('breakdown')) - 2000 + now * 1000, bpm: 138, playing: true, onAir: true, master: true, at: now });
      const f = heard(now, 1 / 60, now * 2);
      if (d.step(f, show)) lead++;
      if (now > when) assert.deepEqual([f.bpm, f.breakdown], [120, false], 'the microphone\'s, at ' + now);
      if (i > 60) {
        assert.ok(f.beatPos > beat && f.beatPos - beat < 0.066, 'at ' + now + ' s, the fault at ' + when + ': the beat stepped ' + (f.beatPos - beat));
        if (first !== first) first = beat;
        if (f.onBeat) beats++;
      }
      beat = f.beatPos;
    }
    assert.equal(beats, Math.floor(beat) - Math.floor(first), 'beats told, the fault at ' + when);
    assert.ok(lead > 350 && lead < 392, 'led ' + lead + ' frames');
    assert.equal(said.length, 1, said.join(' / '));
  }
});

test('a deck whose data throws is given up until it loads again; the others go on, at once', function (t) {
  t.mock.method(console, 'error', function () { /* */ });
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' }), clock = function (): number { return b.t; };
  b.load(1, breaks(track('A'), 'beats', 6, clock), { playing: true, onAir: true, ms: at(60) });
  b.load(2, track('B'), { playing: true, onAir: false, ms: at(start('groove')) });
  b.run(5);
  assert.equal(b.lead!.analysis.title, 'A');
  b.run(1.5);
  b.set(2, { onAir: true });
  b.set(1, { onAir: false });
  b.beats(24);
  assert.equal(b.lead && b.lead.analysis.title, 'B', 'the sound one leads');
  b.run(3);
  assert.equal(b.lead && b.lead.analysis.title, 'B');
  b.data(1, track('A')); // more of the same load
  b.set(2, { onAir: false }); b.run(3);
  assert.equal(b.lead, null, 'given up until it loads');
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(60) }); b.run(8);
  assert.equal(b.lead && b.lead.analysis.title, 'A');
});
