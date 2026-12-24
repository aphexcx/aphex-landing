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
  b.load(1, more.known === false ? null : track('A'), { playing: true, onAir: more.mixer === false ? null : true, ms: at(beat) - sec * 1000 });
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
    assert.deepEqual(tos(b), ['horizon', 'sign'], 'in the outro');
  } },
  // ---- The deck that waits for its line leaves
  { name: 'the waiting deck is pulled out and comes again later: at its line, not at once', from: OUTRO + 2, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(2) }); b.beats(6);
    b.set(2, { onAir: false }); b.beats(14);
    b.set(2, { onAir: true, ms: at(5) }); b.beats(9);
    assert.equal(b.calls.length, 1, 'beat 14 is no line');
    b.beats(4);
    assert.deepEqual(tos(b), ['horizon', 'sign']);
  } },
  { name: 'another deck comes while one waits: it waits for a line of its own', from: OUTRO + 2, run: function (b) {
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(4) }); b.beats(2);
    for (let i = 0; i < 6; i++) { b.beats(2); b.cue(2, 4); } // held in a loop with no line in it
    b.load(3, track('C'), { playing: true, onAir: true, ms: at(2) }); b.beats(8);
    assert.equal(b.calls.length, 1, 'beat 10 is no line');
    b.beats(8);
    assert.deepEqual(tos(b), ['horizon', 'blackhole']);
  } },
  // ---- The lead passes
  ...[2, 6, 14].map(function (ago) {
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
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(8) }); b.beats(20);
    b.set(1, { playing: false, onAir: false }); b.run(3);
    b.set(2, { ms: at(OUTRO + 2) }); b.beats(4);
    b.load(1, null, { playing: false, onAir: false }); b.run(0.3); b.data(1, track('A'));
    b.set(1, { playing: true, onAir: true, ms: at(8) }); b.beats(60);
    assert.deepEqual(tos(b), ['horizon', 'sign', 'picked']);
  } },
  { name: 'a key pressed before the track\'s data came: the key\'s scene stays', known: false, run: function (b) {
    b.scene = 'picked'; b.show.keyed = true;
    b.data(1, track('A')); b.beats(40);
    assert.deepEqual(tos(b), [null]);
  } },
];

for (const r of ROWS) test('what ends: ' + r.name, function () { r.run(led(r.from === undefined ? 100 : r.from, r)); });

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

test('a fault nobody thought of, inside the frame: the microphone goes on, one word in the console', function (t) {
  const said: string[] = [];
  t.mock.method(console, 'error', function (x: unknown) { said.push(String(x)); });
  let now = 0;
  const d = new Decks(function () { return now; }), show = { cur: { scene: { name: 'x' } }, scenes: [], keyed: false, handOver: function () { /* */ } };
  d.setLocal({}, []);
  const a = track('A');
  d.receive({ t: 'track', deck: 1, analysis: a });
  let lead = 0;
  for (let i = 0; i < 300; i++) {
    now += 1 / 60;
    d.receive({ t: 'pos', deck: 1, ms: 5000 + now * 1000, bpm: 138, playing: true, onAir: true, master: true, at: now });
    if (i === 100) Object.defineProperty(a, 'beats', { get: function () { throw new Error('gone'); } });
    if (d.step(heard(now, 1 / 60, now * 2), show)) lead++;
  }
  assert.ok(lead > 90 && lead <= 101, 'led ' + lead + ' frames');
  assert.equal(said.length, 1, said.join(' / '));
});
