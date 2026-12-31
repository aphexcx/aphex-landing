// The decks in the page (src/visualizer/story/decks.ts), on a made-up booth: decks that say what the deck bridge would
// say, a director that only writes down what it is told, and a microphone that hears nothing in particular.
import test from 'node:test';
import assert from 'node:assert/strict';
import { beatAt, connectDecks, decode, Decks, SURE_MS } from '../src/visualizer/story/decks';
import { buildMap, storyAt } from '../src/visualizer/story/map';
import { at, Booth, heard, TRACK, track } from './booth';
import { madeUp } from './made-up-tracks';

const MAP = buildMap(TRACK);
/** The deck has just played into another chapter: the story stands at its edge until that is sure. */
function held(b: Booth): boolean {
  return MAP.chapters.some(function (c) { const e = at(c.fromBeat); return b.on[1].ms >= e - 6 && b.on[1].ms < e + SURE_MS + 25 && b.lead!.positionMs <= e; });
}
function first(chapter: string): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[0].fromBeat; }

test('the made-up track tells a whole story', function () {
  const got = MAP.chapters.map(function (c) { return c.chapter; });
  for (const c of ['intro', 'groove', 'breakdown', 'build', 'drop', 'peak', 'outro']) assert.ok(got.indexOf(c as never) >= 0, c + ' in ' + got.join(' '));
});

test('with no deck the frame is the microphone\'s, untouched', function () {
  const d = new Decks(function () { return 0; });
  const show = { cur: { scene: { name: 'x' } }, scenes: [], keyed: false, handOver: function () { assert.fail('no deck hands over'); } };
  for (let i = 0; i < 200; i++) {
    const a = heard(i / 60, 1 / 60, i / 30), was = Object.assign({}, a);
    assert.equal(d.step(a, show), null);
    assert.deepEqual(a, was);
  }
});

test('the lead\'s position is the deck\'s to a few milliseconds, whatever the messages\' delays', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, pitch: 1.03 });
  // half the messages come late: the helper's stamp says when they were true
  let late: (() => void)[] = [];
  const receive = b.decks.receive.bind(b.decks);
  let i = 0;
  b.decks.receive = function (m) { if (++i % 2) receive(m); else late.push(function () { receive(m); }); };
  b.run(2);
  b.run(20, function () {
    if (b.frames.length % 3 === 0) { late.forEach(function (f) { f(); }); late = []; }
    assert.ok(Math.abs(b.lead!.positionMs - b.on[1].ms) < 6 || held(b), b.lead!.positionMs + ' for ' + b.on[1].ms);
  });
});

test('the frame\'s beat clock is the track\'s: its beats, bars, phrases and tempo', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(60), pitch: 0.98 });
  b.run(2);
  let beats = 0, bars = 0, phrases = 0;
  b.beats(64, function () {
    const at0 = beatAt(TRACK.beats, b.on[1].ms), k = Math.floor(at0 + 1e-6);
    assert.ok(Math.abs(b.a.bpm - TRACK.bpm * 0.98) < 1e-9);
    const off = Math.abs(b.a.beatPhase - (at0 - Math.floor(at0)));
    assert.ok(Math.min(off, 1 - off) < 0.02, 'in phase: ' + b.a.beatPhase + ' for ' + at0);
    if (b.a.onBeat) { beats++; assert.equal(b.a.beatInBar, TRACK.beats[Math.round(at0)].bar - 1); }
    if (b.a.onBar) { bars++; assert.equal(TRACK.beats[Math.round(at0)].bar, 1); }
    if (b.a.onPhrase) { phrases++; assert.equal(MAP.chapters.some(function (c) { return (k - c.fromBeat) % 16 === 0 && k >= c.fromBeat && k < c.toBeat; }), true); }
  });
  assert.ok(Math.abs(beats - 63) <= 1 && Math.abs(bars - 16) <= 1 && phrases >= 3 && phrases <= 6, beats + ' ' + bars + ' ' + phrases);
});

// Many a file begins in the middle of a bar: its first chapter begins with that pickup, and its phrases do not. Some have lost the
// first beat of their first bar (three beats, and the groove a bar before a whole number of phrases later).
for (const pickup of [0, 1, 2, 3]) for (const bars of [16, 31]) test('an intro\'s phrases lie on bar lines and lead into the groove: ' + (pickup ? 'the grid begins on beat ' + (5 - pickup) + ' of a bar' : 'the grid begins on a bar line') + ', ' + bars + ' bars', function () {
  const t = madeUp([['drums', bars], ['full', 32], ['pads', 16], ['rise', 8], ['full', 32], ['drums', 16]], { bpm: TRACK.bpm, pickup, firstMs: 1700 });
  const c = buildMap(t).chapters, groove = c[1].fromBeat, b = new Booth();
  assert.deepEqual([c[0].chapter, c[0].fromBeat, c[1].chapter, groove], ['intro', 0, 'groove', pickup + 4 * bars]);
  b.load(1, t, { playing: true, onAir: true });
  const phrases: number[] = [];
  let was = NaN;
  b.run((t.beats[groove].ms + 9000) / 1000, function () {
    const k = Math.round(beatAt(t.beats, b.on[1].ms) - b.a.beatPhase) + 0; // (never -0)
    if (b.a.onPhrase && k >= 0) phrases.push(k); // (the count runs on evenly before the grid)
    if (!b.a.onBeat || b.frames.length < 30) return;
    assert.equal(((b.a.beatIndex % 4) + 4) % 4, b.a.beatInBar, 'beat ' + k + ' is number ' + b.a.beatIndex);
    if (k >= groove) assert.equal(b.a.beatIndex, k - groove);
    else assert.ok(was !== was || b.a.beatIndex === was + 1, 'beat ' + k + ' is number ' + b.a.beatIndex + ' after ' + was);
    if (pickup === 0 && bars === 16 && k < groove) assert.equal(b.a.beatIndex, k);
    was = b.a.beatIndex;
  });
  const want: number[] = [];
  for (let k = groove % 16; k < groove + 18; k += 16) want.push(k);
  assert.deepEqual(phrases, want);
  phrases.forEach(function (k) { assert.equal(t.beats[k].bar, 1); });
});

test('breakdown, drop and intensity are the map\'s; the drop is on its own first beat, once', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('breakdown') - 8) });
  b.run(0.5);
  assert.equal(b.a.breakdown, false);
  let broke = 0, dropped = 0, atDrop = NaN;
  b.beats(first('drop') - first('breakdown') + 20, function () {
    if (b.a.onBreakdown) broke++;
    if (b.a.onDrop) { dropped++; assert.equal(b.a.dropFlash, 1); atDrop = beatAt(TRACK.beats, b.lead!.positionMs); }
    const c = b.chapter();
    assert.equal(b.a.breakdown, c === 'breakdown' || c === 'build', c);
    if (c === 'build') assert.ok(b.a.intensity < 0.3);
  });
  assert.deepEqual([broke, dropped], [1, 1]);
  assert.ok(atDrop - first('drop') >= 0 && atDrop - first('drop') < 0.045, String(atDrop)); // in the frame of its beat (one is 0.038 beats)
  assert.ok(b.a.intensity > 0.9 && b.a.dropFlash < 0.2);
});

test('the drop strikes in the first frame that the deck is in it, at any frame rate and pitch; the breakdown waits until that is sure', function () {
  for (const fps of [60, 50, 30]) for (const pitch of [0.94, 1, 1.08]) for (const off of [0, 3, 7, 12]) {
    const b = new Booth(), late: { [chapter: string]: number } = {}, what = fps + ' frames a second, pitch ' + pitch + ', from ' + off + ' ms on';
    const until = function (chapter: string): void {
      const edge = at(first(chapter));
      for (let i = 0; i < 9 * fps && late[chapter] === undefined; i++) {
        b.frame(1 / fps);
        if (chapter === 'drop' ? b.a.onDrop : b.a.onBreakdown) late[chapter] = (b.on[1].ms - edge) / pitch;
      }
    };
    b.load(1, track('A'), { playing: true, onAir: true, pitch, ms: at(first('drop') - 8) + off });
    until('drop');
    assert.ok(late.drop >= -3 && late.drop < 1000 / fps + 3, what + ': the drop ' + late.drop + ' ms after its beat'); // (the page knows where the deck is to 3 ms)
    b.cue(1, first('breakdown') - 8);
    until('breakdown');
    assert.ok(late.breakdown >= SURE_MS / pitch - 3 && late.breakdown < SURE_MS / pitch + 35 + 2000 / fps, what + ': the breakdown ' + late.breakdown + ' ms after its beat');
  }
});

test('a build that falls into a breakdown is still the groove to the page: its kick, its level, no breakdown; and at its end no drop strikes, the breakdown begins', function () {
  // bars: groove from 9, the riser from 33 (the kick is out from 37), the breakdown from 41, its own build from 57 to the drop at 65
  const a = madeUp([['drums', 8], ['full', 24], ['lift', 4], ['surge', 4], ['pads', 16], ['rise', 8], ['full', 24], ['drums', 8]]), m = buildMap(a), b = new Booth();
  assert.deepEqual(m.chapters.map(function (c) { return c.chapter + ' ' + (c.fromBeat / 4 + 1); }), ['intro 1', 'groove 9', 'build 33', 'breakdown 41', 'build 57', 'drop 65', 'peak 69', 'outro 89']);
  const beat = function (): number { return beatAt(a.beats, b.on[1].ms); };
  b.load(1, a, { playing: true, onAir: true, ms: a.beats[4 * 28].ms });
  b.run(0.5);
  const kicks: number[] = [], began: number[] = [], drops: number[] = [], told: string[] = [];
  let least = 9, flash = 0;
  b.beats(4 * 42, function () {
    const c = b.chapter(), at = beat();
    if (told[told.length - 1] !== c) told.push(c);
    if (b.a.onKick) kicks.push(Math.floor(at + 0.02) - 128);
    if (b.a.onBreakdown) began.push(Math.floor(at) - 160);
    if (b.a.onDrop) drops.push(Math.floor(at) - 256);
    if (at < 256) flash = Math.max(flash, b.a.dropFlash);
    if (at > 128 && at < 144) least = Math.min(least, b.a.intensity);
    if (at < 160) assert.equal(b.a.breakdown, false, 'at beat ' + at);
    else if (at > 160.3 && at < 256) assert.equal(b.a.breakdown, true, 'at beat ' + at);
  });
  assert.deepEqual(told, ['groove', 'build', 'breakdown', 'build', 'drop', 'peak']);
  assert.deepEqual(kicks.filter(function (k) { return k >= 0 && k < 128; }), Array.from({ length: 16 }, function (_, i) { return i; }), 'a kick on every beat of the build that the track has one on, and none after');
  assert.deepEqual([began, drops], [[0], [0]], 'the breakdown begins with its own first beat; the one drop is the one after it');
  assert.ok(flash < 0.01 && least > 0.9, 'flash ' + flash + ', level ' + least);
});

/** What the microphone hears in every frame: the room's levels, and a kick of its own where the track has none, the whole time. */
const ROOM = { micState: 'live' as const, hasSignal: true, bass: 0.123, mid: 0.2, high: 0.3, level: 0.4, onKick: true, kick: 0.5 };
/** Of the next `n` beats: those with a kick, every kick beside the beat, and the highest and lowest bass and kick of the frames. */
function hits(b: Booth, n: number): { on: number; beside: number; bass: number[]; kick: number[] } {
  const r = { on: 0, beside: 0, bass: [9, -9], kick: [9, -9] };
  b.beats(n, function () {
    if (b.a.onKick) { if (b.a.onBeat) r.on++; else r.beside++; }
    for (const k of ['bass', 'kick'] as const) r[k] = [Math.min(r[k][0], b.a[k]), Math.max(r[k][1], b.a[k])];
  });
  return r;
}

for (const ear of [null, ROOM]) test('while a deck leads the kick is its track\'s, on its beat, and none in a breakdown; the levels are ' + (ear ? 'the room\'s, which a microphone hears' : 'the waveform\'s, with no microphone'), function () {
  const b = new Booth();
  b.ear = ear || {};
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 4) });
  b.run(1);
  const groove = hits(b, 16);
  assert.ok(groove.on >= 15 && groove.on <= 17 && groove.beside === 0, groove.on + ' kicks on 16 beats, ' + groove.beside + ' beside them');
  assert.ok(groove.kick[1] === 1 && groove.kick[0] < 0.05, 'it falls away between two beats: ' + groove.kick);
  b.cue(1, first('breakdown') + 4);
  b.run(0.5);
  const rest = hits(b, 8);
  assert.deepEqual([rest.on, rest.beside], [0, 0]);
  assert.ok(rest.kick[1] < 0.05, 'none is left over: ' + rest.kick);
  if (ear) assert.deepEqual([groove.bass, rest.bass], [[ear.bass, ear.bass], [ear.bass, ear.bass]]);
  else assert.ok(groove.bass[1] > 0.8 && rest.bass[1] < 0.4, 'bass ' + groove.bass + ', ' + rest.bass);
});

test('no kick where the track\'s bass stops for a bar of the groove, and none under a bass that comes in for a bar of the breakdown', function () {
  const low = Uint8Array.from(TRACK.wave!.low), stop = first('groove') + 8, held = first('breakdown') + 8;
  const fill = function (beat: number, v: number): void { low.fill(v, Math.floor((at(beat) - 40) * TRACK.wave!.perSecond / 1000), Math.floor((at(beat + 4) - 40) * TRACK.wave!.perSecond / 1000)); };
  fill(stop, 0);
  fill(held, 255);
  const made = Object.assign(track('A'), { wave: Object.assign({}, TRACK.wave, { low }) });
  assert.deepEqual(buildMap(made).chapters.map(function (c) { return [c.chapter, c.fromBeat]; }), MAP.chapters.map(function (c) { return [c.chapter, c.fromBeat]; }), 'the same story');
  const b = new Booth();
  b.ear = ROOM;
  b.load(1, made, { playing: true, onAir: true, ms: at(stop - 8) - 100 });
  b.beats(4);
  const on: number[] = [];
  const count = function (): void { if (b.a.onKick) on.push(Math.round(beatAt(TRACK.beats, b.on[1].ms))); };
  b.beats(12, count);
  assert.deepEqual(on, [-4, -3, -2, -1, 4, 5, 6, 7].map(function (n) { return stop + n; }));
  on.length = 0;
  b.cue(1, held - 2);
  b.beats(8, count);
  assert.deepEqual(on, []);
});

test('the kick follows the track, not the mixer: it goes on with the bass turned down and through a cut on the fader; with the channel down for good the ear has it within two seconds', function () {
  const b = new Booth();
  b.ear = Object.assign({}, ROOM, { bass: 0, onKick: false, kick: 0 }); // the bass is out: the room has none, and the ear hears no kick
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 4) });
  b.run(1);
  const out = hits(b, 8);
  assert.ok(out.on >= 7 && out.on <= 9 && out.bass[1] === 0, out.on + ' kicks on 8 beats, bass ' + out.bass);
  b.set(1, { onAir: false });
  const cut = hits(b, 3);
  assert.ok(cut.on >= 2, cut.on + ' kicks on the 3 beats of a cut');
  b.set(1, { onAir: true });
  b.beats(8);
  b.set(1, { onAir: false });
  b.run(2.1);
  assert.equal(b.chapter(), 'microphone');
  const down = hits(b, 8);
  assert.deepEqual([down.on, down.beside], [0, 0]);
});

/** Every kick from now on, `fps` frames a second: the beat of deck n's own track it is on, and how far behind that beat the deck is (ms). */
function kicks(b: Booth, n: number, fps: number, sec: number): { beats: number[]; late: number[]; level: number } {
  const r = { beats: [] as number[], late: [] as number[], level: 0 };
  for (const end = b.t + sec - 1e-9; b.t < end;) {
    b.frame(1 / fps);
    r.level = Math.max(r.level, b.a.kick);
    if (!b.a.onKick) continue;
    const beat = Math.floor(beatAt(TRACK.beats, b.on[n].ms + 8)); // (the page knows where the deck is to a few milliseconds)
    r.beats.push(beat);
    r.late.push(Math.round(b.on[n].ms - at(beat)));
  }
  return r;
}
/** The same track with a loud bass in a bar at the beginning of its first breakdown. */
function bassy(name: string): typeof TRACK {
  const w = TRACK.wave!, low = Uint8Array.from(w.low), rest = first('breakdown');
  low.fill(255, Math.floor(at(rest) * w.perSecond / 1000), Math.floor(at(rest + 6) * w.perSecond / 1000));
  return Object.assign(track(name), { wave: Object.assign({}, w, { low }) });
}
const FPS = [60, 30, 20], SEC = 60 / TRACK.bpm;
/** The kick is the deck's that is heard: on the beats of its own grid, by its own chapters, while it plays. What is told of it, and what is wrong: nothing. */
const KICKS: { what: string; run(fps: number): { got: ReturnType<typeof kicks>; want: number[]; most?: number; may?: number } }[] = [
  { what: 'a fast track, 178 BPM: on every beat', run: function (fps) {
    const b = new Booth(), from = first('groove') + 8;
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(from) - 100, pitch: 1.29 });
    const got = kicks(b, 1, fps, 24.5 * SEC / 1.29 + 0.1);
    return { got, want: Array.from({ length: 24 }, function (_, n) { return from + n; }), may: from + 24 };
  } },
  { what: 'a drop: from its very first beat', run: function (fps) {
    const b = new Booth(), drop = first('drop');
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(drop - 6) - 100 });
    return { got: kicks(b, 1, fps, 10 * SEC), want: [0, 1, 2, 3].map(function (n) { return drop + n; }) };
  } },
  { what: 'a breakdown: none from its first beat on, though it has a bass', run: function (fps) {
    const b = new Booth(), rest = first('breakdown');
    b.load(1, bassy('A'), { playing: true, onAir: true, ms: at(rest - 6) - 100 });
    b.run(1);
    return { got: kicks(b, 1, fps, 8 * SEC), want: [rest - 3, rest - 2, rest - 1] };
  } },
  { what: 'the deck is stopped on a bass hit: none after it', run: function (fps) {
    const b = new Booth(), hit = first('groove') + 12;
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(hit - 3) - 100 });
    while (b.on[1].ms < at(hit) + 8) b.frame(1 / fps);
    b.set(1, { playing: false });
    return { got: kicks(b, 1, fps, 2), want: [] };
  } },
  { what: 'CUE: the deck stops, and stands on the beat of its cue point: none', run: function (fps) {
    const b = new Booth(), from = first('groove') + 40;
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(from) - 100 });
    b.run(1.7 * SEC + 0.1);
    b.set(1, { playing: false, ms: at(from - 24) });
    return { got: kicks(b, 1, fps, 2), want: [] };
  } },
  { what: 'the leading deck is stopped in its groove, the other is heard in its breakdown: none', run: function (fps) {
    const b = new Booth();
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 9) });
    b.run(4);
    b.load(2, bassy('B'), { playing: true, onAir: true, ms: at(first('breakdown') + 1) });
    b.run(0.3);
    b.set(1, { playing: false });
    return { got: kicks(b, 2, fps, 1.9), want: [] };
  } },
  { what: 'the leading deck is stopped in its breakdown, the other is heard in its groove: the other\'s', run: function (fps) {
    const b = new Booth(), from = first('groove') + 1;
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('breakdown') + 9) });
    b.run(4);
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(from) + 60 });
    b.set(1, { playing: false });
    return { got: kicks(b, 2, fps, 4 * SEC), want: [1, 2, 3, 4].map(function (n) { return from + n; }) };
  } },
  { what: 'the waveform comes four seconds late, in a breakdown: no old kick comes back', run: function (fps) {
    const b = new Booth(), late = track('B');
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 9) - 100 });
    b.load(2, Object.assign({}, late, { wave: null }), { playing: true, onAir: true, ms: at(first('breakdown') + 1) });
    while (b.a.kick < 0.8) b.frame(1 / fps);
    b.set(1, { playing: false });
    b.run(4);
    b.data(2, late);
    return { got: kicks(b, 2, fps, 2), want: [], most: 0 };
  } },
  { what: 'a cue onto a beat, from the middle of one: that beat or the next, none beside them', run: function (fps) {
    const b = new Booth(), to = first('groove') + 16;
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 41) - 100 });
    b.run(1.7 * SEC + 0.1);
    b.cue(1, to);
    return { got: kicks(b, 1, fps, 4.5 * SEC), want: [1, 2, 3, 4].map(function (n) { return to + n; }), may: to };
  } },
  { what: 'a cue to between two beats, ahead of the deck: the next beat, none where it lands', run: function (fps) {
    const b = new Booth(), to = first('groove') + 40;
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 9) - 100 });
    b.run(1.7 * SEC + 0.1);
    b.set(1, { ms: at(to) + 0.5 * SEC * 1000 });
    return { got: kicks(b, 1, fps, 4 * SEC), want: [1, 2, 3, 4].map(function (n) { return to + n; }) };
  } },
];
test('the kick is the heard deck\'s own: at each beat of its grid that it plays over, by its own chapter there, and nothing else', function () {
  const wrong: string[] = [];
  for (const row of KICKS) for (const fps of FPS) {
    const { got, want, most = 1, may } = row.run(fps), frame = 1000 / fps;
    const late = got.late.filter(function (x) { return x < -8 || x > 1.3 * frame + 8; });
    if (String(got.beats.filter(function (x) { return x !== may; })) !== String(want) || late.length || got.level > most)
      wrong.push(row.what + ', ' + fps + ' frames a second: on ' + got.beats + ' for ' + want + ', behind the beat by ' + got.late + ' ms, highest ' + got.level.toFixed(2));
  }
  assert.deepEqual(wrong, []);
});

// ---- The plan's review focus ------------------------------------------------------------------------------------

test('focus 1: a cue, a loop and a needle search land in the right chapter at once; the page\'s beats never run back', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(4) });
  b.run(1);
  const jumps: [string, number][] = [];
  for (const c of MAP.chapters) { jumps.push([c.chapter, c.fromBeat], [c.chapter, c.toBeat - 6]); }
  jumps.reverse().push(['intro', 0], ['drop', first('drop') + 3]);
  let beat = b.a.beatPos;
  const steady = function (): void {
    const step = b.a.beatPos - beat;
    assert.ok(step >= 0 && step < 0.1, 'the beat clock stepped ' + step);
    beat = b.a.beatPos;
  };
  for (const [chapter, to] of jumps) {
    b.cue(1, to);
    b.run(0.12, steady);
    assert.equal(b.chapter(), chapter, 'a jump to beat ' + to);
    b.beats(4, steady); // (away from a chapter's first bar: test/story-cdj.test.ts, the rolls)
  }
  // an eight-beat loop, round and round over a chapter's edge: the chapter is where the deck is, the beats go on
  const edge = first('breakdown');
  b.cue(1, edge - 5);
  for (let i = 0; i < 8; i++) {
    b.beats(1.5, steady); assert.equal(b.chapter(), 'groove');
    b.beats(6.5, steady); assert.equal(b.chapter(), 'breakdown');
    b.cue(1, edge - 5);
  }
  assert.deepEqual(b.calls.length, 1, 'the scene stays the track\'s');
});

test('focus 2: a track without data plays by the microphone; its map takes over when it comes, its own scene at a four-bar line', function () {
  const b = new Booth({ 'A|nobody|167': 'blackhole' });
  b.load(1, null, { playing: true, onAir: true, ms: at(32) });
  b.run(9);
  assert.equal(b.lead, null);
  assert.equal(b.calls.length, 0, 'its data is waited for');
  b.run(2);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), [null], 'a new track, a new scene');
  b.beats(20);
  b.data(1, track('A'));
  b.run(0.1);
  assert.equal(b.chapter(), storyAt(MAP, TRACK, b.on[1].ms).chapter);
  b.beats(17);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), [null, 'blackhole']);
  b.beats(64);
  assert.equal(b.calls.length, 2);
  // a track with a grid only (no waveform, no phrases) still has a story
  const bare = new Booth();
  bare.load(1, Object.assign(track('B'), { wave: null, phrases: null, vocal: null }), { playing: true, onAir: true });
  bare.run(3);
  assert.notEqual(bare.lead, null);
  // and one with nothing at all is the microphone's
  const none = new Booth();
  none.load(1, Object.assign(track('C'), { beats: [] }), { playing: true, onAir: true });
  none.run(3);
  assert.equal(none.lead, null);
});

test('focus 3: a long blend hands over once, at a four-bar line of the new track; pulled out, the old scene comes back', function () {
  const b = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('outro')) });
  b.run(3);
  b.load(2, track('B'), { playing: true, ms: at(1) });
  b.run(2);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon'], 'a deck off the air is nothing yet');
  b.set(2, { onAir: true });
  b.beats(17);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon'], 'both on the air: he is mixing');
  b.set(1, { onAir: false });
  b.beats(21);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon', 'sign']);
  const line = beatAt(TRACK.beats, b.on[2].ms) - (b.t - b.calls[1].t) * TRACK.bpm / 60;
  assert.ok(line % 16 < 0.6, 'handed over at beat ' + line);
  b.set(1, { onAir: true });
  b.beats(48);
  assert.equal(b.calls.length, 2, 'both on the air: no more');
  b.set(2, { onAir: false });
  b.beats(17);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon', 'sign', 'horizon'], 'called off');
  assert.equal(b.lead!.analysis.title, 'A');
  // pulled out inside the hand-over: it turns round as soon as that is sure, not four bars later
  const e = new Booth({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  e.load(1, track('A'), { playing: true, onAir: true, ms: at(first('outro')) });
  e.run(12);
  e.load(2, track('B'), { playing: true, onAir: true, ms: at(8) });
  e.set(1, { onAir: false });
  e.beats(8.5);
  assert.equal(e.scene, 'sign');
  e.set(1, { onAir: true });
  e.set(2, { onAir: false });
  e.run(2.1);
  assert.equal(e.scene, 'horizon');
  e.set(2, { onAir: true });
  e.set(1, { onAir: false });
  e.beats(9);
  assert.equal(e.scene, 'horizon', 'and it is four bars to the next');
  e.beats(23);
  assert.equal(e.scene, 'sign');
  // and tracks with no scene of their own: the one that was on the screen
  const c = new Booth();
  c.load(1, track('A'), { playing: true, onAir: true, ms: at(first('outro')) });
  c.run(3);
  const was = c.scene;
  c.load(2, track('B'), { playing: true, onAir: true, ms: at(1) });
  c.set(1, { onAir: false });
  c.beats(20);
  assert.notEqual(c.scene, was);
  c.set(1, { onAir: true });
  c.set(2, { onAir: false });
  c.beats(20);
  assert.equal(c.scene, was);
});

test('focus 3: whatever the faders do, at most one hand-over per four bars, and none without need', function () {
  let back = 0, all = 0;
  for (let n = 1; n <= 40; n++) {
    let seed = n * 7919;
    const rnd = function (): number { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const b = new Booth();
    b.load(1, track('A'), { playing: true, onAir: true });
    b.load(2, track('B'), { playing: true, onAir: false, ms: 7000 });
    b.load(3, track('C'), { playing: false, onAir: false });
    let beat = b.a.beatPos;
    for (let i = 0; i < 200; i++) {
      const what = rnd();
      b.set(1 + Math.floor(rnd() * 3), what < 0.6 ? { onAir: rnd() < 0.5 } : what < 0.8 ? { playing: rnd() < 0.7 } : { ms: rnd() * 150000 });
      b.run(rnd() * 1.5, function () { assert.ok(b.a.beatPos >= beat && b.a.beatPos - beat < 0.15, 'seed ' + n + ': the beat stepped ' + (b.a.beatPos - beat)); beat = b.a.beatPos; });
    }
    // one sooner than four bars is one taken back: to the scene before, and never twice running
    all += b.calls.length;
    for (let i = 1; i < b.calls.length; i++) {
      const gap = b.calls[i].beat - b.calls[i - 1].beat;
      if (gap >= 15.4) continue;
      back++;
      assert.equal(b.calls[i].scene, b.calls[i - 1].before, 'seed ' + n + ': hand-over ' + i + ' after ' + gap + ' beats');
      assert.ok(i < 2 || b.calls[i - 1].beat - b.calls[i - 2].beat >= 15.4, 'seed ' + n + ': two in a row');
    }
  }
  assert.ok(back > 5 && all > 200, back + ' of ' + all);
  // a cut on the lead's fader (half a second, again and again) is nothing
  const c = new Booth();
  c.load(1, track('A'), { playing: true, onAir: true });
  c.load(2, track('B'), { playing: true, onAir: true, ms: 9000 });
  c.beats(40);
  const n = c.calls.length;
  for (let i = 0; i < 40; i++) { c.set(1 + i % 2, { onAir: i % 4 < 2 }); c.run(0.5); c.set(1 + i % 2, { onAir: true }); c.run(0.5); }
  assert.equal(c.calls.length, n);
});

test('focus 5: the helper dies: the microphone within two seconds, the same scene when it is back', function () {
  for (const how of ['silent', 'restarted']) {
    const b = new Booth({ 'A|nobody|167': 'horizon' });
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove')) });
    b.load(2, track('B'), { playing: true, onAir: false, ms: at(4) });
    b.run(5);
    const died = b.t;
    b.alive = false;
    let gone = NaN, beat = b.a.beatPos;
    b.run(6, function () {
      if (!b.lead && gone !== gone) gone = b.t - died;
      assert.ok(b.a.beatPos >= beat && b.a.beatPos - beat < 0.1, 'the beats go on: ' + (b.a.beatPos - beat));
      beat = b.a.beatPos;
    });
    assert.ok(gone > 0.5 && gone < 2, 'gone after ' + gone);
    assert.equal(b.a.bpm, 120, 'the microphone\'s tempo');
    b.scene = 'other'; // the microphone's story, or a key, has moved on
    b.alive = true;
    if (how === 'restarted') { b.helper = 3; b.decks.receive({ t: 'track', deck: 1, ref: b.on[1].ref, analysis: null }); b.run(1); b.decks.receive({ t: 'track', deck: 1, ref: b.on[1].ref, analysis: track('A') }); }
    b.say();
    b.run(0.1);
    assert.equal(b.lead && b.lead.analysis.title, 'A', how);
    assert.ok(Math.abs(b.lead!.positionMs - b.on[1].ms) < 20);
    b.beats(40, function () { assert.ok(b.lead, 'it leads on: ' + how); });
    assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon'], 'the same track: no new scene');
  }
});

// ---- The rest of the lead's rules -------------------------------------------------------------------------------

test('without a mixer the lead passes when the old deck stops, at a bar of the new track', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: null, ms: at(100) });
  b.run(2);
  b.load(2, track('B'), { playing: true, onAir: null, ms: at(3) });
  b.beats(60);
  assert.equal(b.calls.length, 1, 'the old deck plays on: it leads');
  b.set(1, { playing: false });
  b.run(1);
  b.set(1, { playing: true });
  b.run(3);
  assert.equal(b.calls.length, 1, 'a second\'s stop is no end');
  b.beats(1.5);
  b.set(1, { playing: false });
  b.run(4.5);
  assert.equal(b.calls.length, 2);
  const beat = beatAt(TRACK.beats, b.on[2].ms) - (b.t - b.calls[1].t) * TRACK.bpm / 60;
  assert.ok(beat % 4 < 0.6, 'at beat ' + beat);
  assert.equal(b.lead!.analysis.title, 'B');
});

test('without a mixer a newer deck takes over after 128 beats, once the old track is in its last chapter', function () {
  const last = MAP.chapters[MAP.chapters.length - 1];
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: null, ms: at(last.fromBeat - 160) });
  b.run(1.5);
  b.load(2, track('B'), { playing: true, onAir: null, ms: at(0) });
  b.beats(150);
  assert.equal(b.calls.length, 1, 'not before the old track\'s last chapter');
  b.beats(30);
  assert.equal(b.calls.length, 2);
  assert.equal(b.lead!.analysis.title, 'B');
  const c = new Booth();
  c.load(1, track('A'), { playing: true, onAir: null, ms: at(last.fromBeat - 40) });
  c.run(1.5);
  c.load(2, track('B'), { playing: true, onAir: null, ms: at(0) });
  c.beats(60);
  assert.equal(c.calls.length, 1, 'nor before 128 beats of the new one');
});

test('a track taken off the air with nobody else on it gives the lead back to the microphone', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(64) });
  b.run(3);
  b.set(1, { onAir: false });
  b.run(1.9);
  assert.notEqual(b.lead, null, 'a cut on the fader is none');
  b.run(0.3);
  assert.equal(b.lead, null);
  b.set(1, { playing: true, onAir: true });
  b.run(1);
  assert.notEqual(b.lead, null);
  assert.equal(b.calls.length, 1, 'the same track goes on: the same scene');
  // also one nobody has data for
  const c = new Booth();
  c.load(1, null, { playing: true, onAir: true });
  c.run(12);
  c.set(1, { playing: false });
  c.run(3);
  c.set(1, { playing: true });
  c.run(3);
  assert.equal(c.calls.length, 1);
});

test('a new track on the same deck is a new scene; the same track on a second deck is not', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(64) });
  b.run(3);
  b.load(2, track('A'), { playing: true, onAir: true, ms: b.on[1].ms });
  b.beats(20);
  assert.equal(b.calls.length, 1);
  b.set(1, { playing: false });
  b.set(2, { playing: false });
  b.run(3);
  b.load(2, track('B'), { onAir: true });
  b.run(1);
  b.set(2, { playing: true });
  b.run(1);
  assert.equal(b.calls.length, 2);
  assert.equal(b.lead!.analysis.title, 'B');
});

test('a scene picked by a key stays: the pairing is asked once per track', function () {
  const b = new Booth({ 'A|nobody|167': 'horizon' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(4) });
  b.run(3);
  b.scene = 'picked';
  b.beats(100);
  b.decks.setLocal({ 'A|nobody|167': 'horizon' }, []);
  b.beats(40);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon']);
});

test('a correction replaces the computed chapters', function () {
  const b = new Booth();
  b.decks.setLocal({}, [{ id: 'A|nobody|167', starts: [{ chapter: 'intro', bar: 1 }, { chapter: 'breakdown', bar: 3 }] }]);
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(20) });
  b.run(0.2);
  assert.equal(b.lead!.map.source, 'corrected');
  assert.equal(b.chapter(), 'breakdown');
});

test('a page opened in the middle of a blend follows the tempo master', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(300) });
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(40), master: true });
  b.run(20);
  assert.equal(b.lead!.analysis.title, 'B');
  assert.equal(b.calls.length, 1);
  // what the helper knows comes in over some moments: the deck heard last is not the newer one
  const c = new Booth();
  c.load(1, track('A'), { playing: true, onAir: true, ms: at(300), master: true });
  c.run(0.4);
  c.load(2, track('B'), { playing: true, onAir: true, ms: at(40) });
  c.run(20);
  assert.equal(c.lead!.analysis.title, 'A');
  assert.equal(c.calls.length, 1);
});

test('a pairing holds for the track by the deck\'s data too, whose length may be a second off', function () {
  const b = new Booth({ 'A|nobody|168': 'horizon' });
  b.load(1, track('A'), { playing: true, onAir: true });
  b.run(1);
  assert.deepEqual(b.calls.map(function (c) { return c.to; }), ['horizon']);
});

test('after a cue off the beat the page is on the deck\'s beats again within half a second', function () {
  const b = new Booth();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(60) });
  b.run(3);
  for (const off of [0.2, 0.5, 0.8]) {
    b.set(1, { ms: at(Math.round(100 + 200 * off)) + (off + b.a.beatPhase) * 60000 / TRACK.bpm });
    b.run(0.5);
    const d = Math.abs(b.a.beatPhase - beatAt(TRACK.beats, b.on[1].ms) % 1);
    assert.ok(Math.min(d, 1 - d) < 0.03, off + ': ' + d);
  }
});

test('a mistake in Afik\'s two files is left out and said, and costs nothing else', function () {
  const show = { cur: { scene: { name: 'Horizon' } }, scenes: [{ name: 'Horizon' }, { name: 'Black Hole' }], keyed: false, handOver: function () { /* */ } };
  const good = { id: 'A|nobody|167', starts: [{ chapter: 'intro', bar: 1 }, { chapter: 'drop', bar: 9 }] };
  const rows: [unknown, unknown, RegExp | null][] = [
    [{ x: 'horizon', y: 'Black Hole', z: 'blackhole' }, [good], null],
    [{}, [], null],
    [undefined, [good], /pairing.json cannot be read/],
    [[], [good], /pairing.json cannot be read/],
    [{ x: 'horizn' }, [good], /no scene of the show: horizn/],
    [{}, undefined, /corrections.json cannot be read/],
    [{}, [good, { starts: good.starts }], /entry 2 /],
    [{}, [null, good], /entry 1 /],
    [{}, [{ id: 'x', starts: [{ chapter: 'dorp', bar: 4 }] }, good], /entry 1 /],
    [{}, [{ id: 'x', starts: [{ chapter: 'drop' }] }, good], /entry 1 /],
    [{}, [{ id: good.id, starts: [{ chapter: 'intro', bar: 1 }, { chapter: 'dorp', bar: 9 }] }], /entry 1 /],
  ];
  for (const [pairing, corrections, says] of rows) {
    let t = 0;
    const d = new Decks(function () { return t; });
    d.setLocal(pairing, corrections);
    d.receive({ t: 'track', deck: 1, ref: 'x1', analysis: track('A') });
    d.receive({ t: 'pos', deck: 1, ref: 'x1', ms: 1000, bpm: TRACK.bpm, playing: true, onAir: true, master: true, at: 0 });
    t = 0.01;
    const lead = d.step(heard(t, 1 / 60, 0), show);
    assert.equal(lead && lead.map.source, Array.isArray(corrections) && corrections.indexOf(good) >= 0 ? 'corrected' : 'computed');
    if (says) assert.match(d.trouble(), says); else assert.equal(d.trouble(), '');
  }
});

// The page at aphex.cx is newer than the bridge on the Mac whenever something was merged since that was started. (Every booth here speaks as a
// bridge did before it told sync, cue, loop and pitch.)
test('a bridge older than the page: what it does not say yet changes nothing of the story, and the stats show the deck without it', function () {
  const run = function (more: object): Booth {
    const b = new Booth(), receive = b.decks.receive.bind(b.decks);
    b.decks.receive = function (m) { receive(m.t === 'pos' ? Object.assign({}, m, more) : m); };
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('drop') - 32) });
    b.beats(64);
    return b;
  };
  const old = run({}), now = run({ synced: true, cued: false, loop: null, pitch: 0 });
  const story = function (b: Booth): unknown[] { return b.frames.map(function (f) { return [f.lead && f.lead.positionMs, f.a.beatPos, f.a.onDrop, f.a.kick]; }); };
  assert.ok(old.lead);
  assert.deepEqual(story(old), story(now));
  const shown = old.decks.shown().filter(function (d) { return d.n === 1; })[0];
  assert.deepEqual([shown.leads, shown.title, shown.synced, shown.loop, shown.pitch], [true, 'A', false, null, null]);
});

// ---- The socket ---------------------------------------------------------------------------------------------------

test('a frame of the socket is read, its bytes from base64; anything else is nothing', function () {
  const b64 = function (u: Uint8Array): string { return Buffer.from(u).toString('base64'); };
  const w = TRACK.wave!, v = TRACK.vocal!;
  const json = JSON.stringify({ t: 'track', deck: 2, ref: 'x', analysis: Object.assign({}, TRACK, {
    wave: { low: b64(w.low), mid: b64(w.mid), high: b64(w.high), perSecond: w.perSecond }, vocal: { values: b64(v.values), perSecond: v.perSecond } }) });
  assert.deepEqual(decode(json), { t: 'track', deck: 2, ref: 'x', analysis: TRACK });
  assert.deepEqual(decode('{"t":"track","deck":1,"ref":"x","analysis":null}'), { t: 'track', deck: 1, ref: 'x', analysis: null });
  for (const x of ['', 'nonsense', '7', 'null', '{"t":"later"}', '{}']) assert.equal(decode(x), null, x);
});

test('a socket that closes is opened again, and the pairing is read before the first track', async function (t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const g = globalThis as unknown as Record<string, unknown>;
  const kept = { WebSocket: g.WebSocket, fetch: g.fetch };
  const sockets: { url: string; onopen: () => void; onmessage: (e: { data: string }) => void; onclose: () => void }[] = [];
  g.WebSocket = function (this: { url: string }, url: string) { this.url = url; sockets.push(this as never); };
  let answer: () => void = function () { /* */ };
  g.fetch = function (url: string) {
    return new Promise(function (resolve) {
      const say = function (): void { resolve({ ok: url.indexOf('pairing') > 0, text: function () { return Promise.resolve('{ "A|nobody|167": "horizon" }'); } }); };
      const before = answer; answer = function () { before(); say(); };
    });
  };
  const flush = async function (): Promise<void> { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  try {
    const { decks } = connectDecks({ own: true, http: '', ws: 'ws://127.0.0.1:1' });
    const calls: (string | null)[] = [];
    const show = { cur: { scene: { name: 'x' } }, scenes: [{ name: 'Horizon' }], keyed: false, handOver: function (n: string | null) { calls.push(n); } };
    sockets[0].onopen();
    sockets[0].onmessage({ data: '{"t":"track","deck":1,"ref":"x","analysis":' + JSON.stringify(Object.assign({}, track('A'), { wave: null, vocal: null })) + '}' });
    sockets[0].onmessage({ data: '{"t":"pos","deck":1,"ref":"x","ms":500,"bpm":138,"playing":true,"onAir":true,"master":true,"at":1}' });
    decks.step(heard(1, 1 / 60, 2), show);
    assert.deepEqual(calls, [], 'the files are still on their way');
    answer();
    await flush();
    assert.notEqual(decks.step(heard(1, 1 / 60, 2), show), null);
    assert.deepEqual(calls, ['horizon']);
    sockets[0].onclose();
    assert.equal(sockets.length, 1);
    t.mock.timers.tick(1000);
    assert.equal(sockets.length, 2);
    sockets[1].onclose(); // nobody there yet
    t.mock.timers.tick(1000);
    assert.equal(sockets.length, 3);
  } finally { Object.assign(g, kept); }
});
