// The decks in the page against what a CDJ-3000 and the bridge really say (cdj.ts): positions run past the end of a loop,
// a stopped deck that seems to play for a moment, a network that drops out, data that comes part by part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { Chapter } from '../src/visualizer/story';

const PAIRS = { 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' };
function first(x: Chapter): number { return MAP.chapters.filter(function (c) { return c.chapter === x; })[0].fromBeat; }
/** The page with a deck for each beat given, playing its own track from there on the air. */
function rig(...from: number[]): { r: Rig; decks: Cdj[] } {
  const r = new Rig(PAIRS);
  const decks = from.map(function (beat, i) {
    const c = new Cdj(i + 1);
    r.send({ t: 'track', deck: i + 1, analysis: named('AB'[i]) });
    c.ms = ms(beat); c.playing = c.onAir = true;
    return c;
  });
  r.cdjs = decks;
  return { r, decks };
}
/** Every change of what the screen is told, from now on. */
function trace(r: Rig): string[] {
  const out: string[] = [];
  let was = '';
  r.each = function () {
    const s = r.director.prev || r.director.cur, k = s.scene.name + ' ' + s.clock.story.chapter;
    if (k !== was) out.push(k);
    was = k;
  };
  return out;
}

test('a loop on the last beats before a drop never drops; let go, the drop is there within a tenth of a second', function () {
  const drop = first('drop');
  for (const packets of [false, true]) for (const len of [16, 8, 4, 2, 1]) for (const phase of [0, 0.006, 0.012, 0.018, 0.024]) {
    const { r, decks: [c] } = rig(drop - 24);
    c.beatPackets = packets; c.precisePhase = phase;
    r.run(24 * BEAT / 1000 - 0.3);
    c.loop = [ms(drop - len), ms(drop)];
    const said = trace(r);
    r.run(Math.max(16, 3 * len) * BEAT / 1000);
    assert.deepEqual([r.drops.length, said], [0, ['Horizon build']], 'a loop of ' + len + ', beat packets ' + packets);
    c.loop = null;
    let gone = NaN;
    r.each = function () { if (gone !== gone && c.ms > ms(drop)) gone = r.t; };
    r.run((len + 2) * BEAT / 1000);
    assert.equal(r.drops.length, 1);
    assert.ok(r.drops[0] - gone < 0.11, 'the drop ' + (r.drops[0] - gone) + ' s late');
  }
});

test('CUE on the leading deck: its story ends where it played, whatever its cue point is', function () {
  for (const mixer of [false, true]) for (const cue of ['intro', 'drop'] as Chapter[]) for (const phase of [0, 0.05, 0.1, 0.15]) {
    const { r, decks: [a] } = rig(first('outro') + 4);
    r.mixer = mixer; a.statusPhase = phase;
    r.run(1.5);
    if (!mixer) { // the next track is running
      const b = new Cdj(2); b.ms = ms(0); b.playing = true; r.cdjs.push(b);
      r.send({ t: 'track', deck: 2, analysis: named('B') });
    }
    r.run(8);
    const said = trace(r);
    a.playing = false; a.ms = ms(first(cue));
    r.run(1.9);
    assert.deepEqual([r.drops.length, said], [0, ['Horizon outro']], (mixer ? 'mixer' : 'no mixer') + ', cue in the ' + cue);
  }
});

test('the decks\' network drops out for a while in a blend: the same track leads, the same scene stays', function () {
  for (const gap of [0.7, 0.9, 2.4, 2.6, 5, 20]) for (const second of [0, 1]) for (const late of [0.02, 0.1, 0.4]) {
    const { r, decks } = rig(first('outro'), 0);
    decks[1].playing = decks[1].onAir = false;
    r.run(12);
    decks[1].playing = decks[1].onAir = true;
    r.run(22);
    assert.equal(r.director.cur.scene.name, 'Sign');
    const n = r.log.length;
    decks[0].link = decks[1].link = false;
    r.run(gap);
    if (gap >= 2) assert.equal(r.lead, null, 'the microphone within two seconds');
    decks[1 - second].link = true;
    r.run(late);
    decks[second].link = true;
    r.run(12);
    assert.deepEqual(r.log.slice(n).filter(function (x) { return /hand-over/.test(x); }), [], gap + ' s, deck ' + (2 - second) + ' first');
    assert.equal(r.lead!.analysis.title, 'B');
  }
});

test('the bridge joins the network again: the data comes part by part, and neither the scene nor the chapter changes', function () {
  const { r, decks: [a] } = rig(first('breakdown') - 8);
  r.ear = { breakdown: true };
  r.run(4);
  a.link = false;
  r.run(5);
  const said = trace(r);
  r.send({ t: 'devices', decks: [], mixer: false });
  r.run(1);
  r.send({ t: 'devices', decks: [{ n: 1, name: 'CDJ-3000' }], mixer: true });
  a.link = true;
  r.run(0.4);
  r.send({ t: 'track', deck: 1, analysis: null }); // found again: what it holds, and no data yet
  r.run(3);
  for (const more of [{ wave: null, phrases: null, vocal: null }, { wave: null, vocal: null }, { vocal: null }, {}]) { r.send({ t: 'track', deck: 1, analysis: named('A', more) }); r.run(0.4); }
  assert.deepEqual(said, ['Horizon breakdown']);
  assert.equal(r.log.length, 1, r.log.join(' / '));
  assert.equal(r.director.cur.frame.story.source, 'decks');
});

test('a roll shorter than a beat leaves the page\'s beat at its own pace', function () {
  for (const len of [4, 2, 1, 0.75, 0.5, 0.25, 0.125]) {
    const { r, decks: [c] } = rig(first('groove') + 8);
    r.run(3);
    const from = Math.ceil((c.ms - BASE.beats[0].ms) / BEAT);
    c.ms = ms(from);
    c.loop = [ms(from), ms(from + len)];
    let was = r.a.beatPos, slow = 0, most = 0;
    const b0 = was;
    r.each = function () { const v = (r.a.beatPos - was) / (0.017 * BASE.bpm / 60); was = r.a.beatPos; slow = v < 0.5 ? slow + 1 : 0; most = Math.max(most, slow); };
    r.run(8 * BEAT / 1000);
    assert.ok(Math.abs(r.a.beatPos - b0 - 8) < (len < 0.2 ? 1.5 : 0.8) && most * 17 < 260, 'a loop of ' + len + ': ' + (r.a.beatPos - b0) + ' beats of 8, ' + most * 17 + ' ms under half speed');
  }
});

test('a track mixed in on a loop brings its scene, also when the loop holds none of its four-bar lines', function () {
  for (const [from, len] of [[0, 8], [4, 4], [8, 4], [8, 8], [5, 1]]) {
    const { r, decks: [, b] } = rig(first('outro'), from);
    b.onAir = b.playing = false;
    r.run(12);
    b.loop = [ms(from), ms(from + len)]; b.playing = b.onAir = true;
    r.run(9);
    assert.equal(r.director.cur.scene.name, 'Sign', 'a loop of ' + len + ' from ' + from);
  }
});

test('a stopped deck that is searched through tells no story', function () {
  const { r, decks: [a] } = rig(first('peak') + 4);
  r.run(4);
  const said = trace(r);
  a.playing = false;
  r.run(0.4); // the player has said that it stands
  for (let i = 0; i < 14; i++) { r.run(0.1); a.ms = ms(first('drop') - 2 + i / 4); } // jogged over the drop
  assert.deepEqual([r.drops.length, said], [0, ['Horizon peak']]);
});

test('the network drops out just before the lead was to pass: it still passes, whichever deck is heard first', function () {
  for (const second of [0, 1]) {
    const { r, decks } = rig(first('outro') + 1, 2);
    decks[1].playing = decks[1].onAir = false;
    r.run(9);
    decks[1].playing = decks[1].onAir = true;
    r.run(1);
    assert.equal(r.director.cur.scene.name, 'Horizon', 'deck 2 is not at its line yet');
    decks[0].link = decks[1].link = false;
    r.run(3);
    decks[1 - second].link = true;
    r.run(0.1);
    decks[second].link = true;
    r.run(14);
    assert.equal(r.director.cur.scene.name, 'Sign', 'deck ' + (2 - second) + ' first');
  }
});

test('a stopped track is loaded over the one that plays, in the bridge\'s own order and timing: it never has the screen until it is started', function () {
  const drop = ms(first('drop'));
  for (const answer of [0.005, 0.06, 0.15, 0.5]) for (let k = 0; k < 29; k++) for (const two of [false, true]) {
    const { r, decks: [a, b] } = two ? rig(0, 4) : rig(0), what = (two ? 'two decks' : 'one deck') + ', data after ' + answer + ' s, status packets ' + k * 7 + ' ms on';
    a.statusPhase = k * 0.007; // from every phase of its packets against the bridge's tick
    a.ms = drop - 9250;
    if (two) b.playing = b.onAir = false;
    r.run(4);
    if (two) b.playing = b.onAir = true;
    r.run(5); // run on, the old track is at its drop in a moment
    assert.equal(r.lead!.analysis.title, 'A', what);
    a.load(named('C'), answer, 0, false);
    r.each = function () {
      if (a.told !== 'C') return; // the bridge cannot know yet
      assert.ok(r.lead ? two && r.lead.analysis.title === 'B' : true, what + ': ' + (r.lead && r.lead.analysis.title) + ' leads');
      assert.ok(!r.a.onDrop && !r.a.breakdown, what);
    };
    r.run(2);
    assert.equal(r.lead ? r.lead.analysis.title : 'the microphone', two ? 'B' : 'the microphone', what);
    r.each = null;
    if (!two) { a.playing = true; r.run(1); assert.equal(r.lead!.analysis.title, 'C', what); }
  }
});

// ---- Rolls: a loop of less than four beats held over, or right at, the beginning of a chapter. The music arrives there
// once: the page and the shows are told so once, however often the deck's position crosses the line

/** What the page and the shows are told of a chapter's beginning, counted from now on. */
interface Told { drops: number; flashes: number; breakdowns: number; phrases: number; colours: number; effects: number; begins: number; back: number }
function count(r: Rig, chapter: Chapter): Told {
  const n: Told = { drops: 0, flashes: 0, breakdowns: 0, phrases: 0, colours: 0, effects: 0, begins: 0, back: 0 };
  let flash = r.a.dropFlash, colours = r.director.paletteName(), over: unknown = null, was = r.director.cur.clock.story, frame = r.frames;
  r.each = function () {
    const a = r.a, s = r.director.cur.clock.story, o = r.director.view.over;
    if (a.onDrop) n.drops++;
    if (a.onBreakdown) n.breakdowns++;
    if (a.onPhrase) n.phrases++;
    if (a.dropFlash > flash + 0.05) n.flashes++;
    if (r.director.paletteName() !== colours) n.colours++;
    if (o && !over) n.effects++;
    if (s.chapter === chapter && (was.chapter !== chapter || s.beatsIn < was.beatsIn - 0.2)) n.begins++;
    if (s.chapter === chapter && was.chapter === chapter && s.beatsIn < was.beatsIn - 0.02) n.back++;
    flash = a.dropFlash; colours = r.director.paletteName(); over = o; was = s; frame++;
  };
  return n;
}
/** The bar a beat is the first of, as he counts them: from 1. */
const barOf = (beat: number): number => BASE.beats.slice(0, beat + 1).filter(function (b) { return b.bar === 1; }).length;
/** A beat of the track as a time, also between two beats. */
const time = (b: number): number => ms(Math.floor(b)) + (b - Math.floor(b)) * BEAT;
/** The deck plays up to a loop of `len` beats of which `before` lie before `line`, turns in it for `turns`, and is let go. */
function roll(line: number, len: number, before: number, turns: number, phase: number, held?: (n: Told) => void, chapter: Chapter = 'drop'): Told {
  const { r, decks: [c] } = rig(line - 10);
  c.precisePhase = phase;
  r.run(8 * BEAT / 1000);
  const n = count(r, chapter);
  c.loop = [time(line - before), time(line - before + len)];
  r.run((2 + (turns - 1) * len + 0.2) * BEAT / 1000);
  if (held) held(n);
  c.loop = null;
  r.run((len + 6) * BEAT / 1000);
  return n;
}
const PHASES = [0, 0.006, 0.012, 0.018, 0.024];

test('a roll over a drop, or right at it: one drop, one flash, one burst, new colours once, and the story never runs back', function () {
  for (const [len, before] of [[0.25, 0.125], [0.25, 0], [0.5, 0.25], [0.5, 0.125], [0.5, 0], [1, 0.75], [1, 0.5], [1, 0.25], [1, 0], [2, 1.5], [2, 1], [2, 0], [3, 1]]) for (const phase of PHASES) {
    const what = 'a loop of ' + len + ', ' + before + ' of it before the drop, phase ' + phase;
    const n = roll(first('drop'), len, before, 8, phase, function (x) { assert.ok(x.drops <= 1 && x.flashes <= 1 && x.begins <= 1, what + ', held: ' + JSON.stringify(x)); });
    assert.deepEqual([n.drops, n.flashes, n.colours, n.effects, n.begins, n.back], [1, 1, 1, 1, 1, 0], what + ': ' + JSON.stringify(n));
  }
});

test('a roll over the beginning of a breakdown, a build or a peak: it begins once', function () {
  for (const chapter of ['breakdown', 'build', 'peak'] as Chapter[]) for (const [len, before] of [[0.5, 0.25], [1, 0.5], [2, 1], [1, 0]]) for (const phase of PHASES) {
    const n = roll(first(chapter), len, before, 8, phase, undefined, chapter), what = chapter + ', a loop of ' + len + ': ' + JSON.stringify(n);
    assert.deepEqual([n.begins, n.breakdowns, n.back], [1, chapter === 'breakdown' ? 1 : 0, 0], what);
  }
});

test('a roll on a phrase line, in the middle of a chapter too: one phrase', function () {
  for (const line of [first('groove') + 16, first('drop')]) for (const [len, before] of [[0.5, 0], [1, 0], [1, 0.5], [2, 1]]) for (const phase of PHASES) {
    const n = roll(line, len, before, 8, phase);
    assert.equal(n.phrases, 1, 'beat ' + line + ', a loop of ' + len + ', ' + before + ' before: ' + JSON.stringify(n));
  }
});

test('a drop that is truly played again strikes again: a loop of four beats or more, and a cue back', function () {
  const drop = first('drop');
  for (const [len, before] of [[4, 1], [4, 2], [4, 3], [8, 4], [16, 14]]) for (const phase of PHASES) {
    const n = roll(drop, len, before, 4, phase), what = 'a loop of ' + len + ', ' + before + ' before: ' + JSON.stringify(n);
    assert.deepEqual([n.drops, n.flashes, n.colours, n.begins, n.phrases], [4, 4, 4, 4, len < 16 ? 4 : 5], what); // (let go in the long one, it plays on to the next line)
  }
  for (const after of [0.6, 2, 6, 15]) for (const back of [4, 8, 32]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(drop - 6);
    c.precisePhase = phase;
    r.run((6 + after) * BEAT / 1000);
    const n = count(r, 'drop');
    c.ms = time(drop + after - back);
    if (drop + after - back >= drop) continue; // not back over the line
    r.run((back + 3) * BEAT / 1000);
    assert.deepEqual([n.drops, n.flashes, n.begins], [1, 1, 1], after + ' beats into the drop, back by ' + back + ': ' + JSON.stringify(n));
  }
  // out of a roll at the drop, and back to eight beats before it
  const { r, decks: [c] } = rig(drop - 6);
  r.run(6 * BEAT / 1000);
  c.loop = [time(drop), time(drop + 0.5)];
  r.run(6 * BEAT / 1000);
  c.loop = null; c.ms = time(drop - 8);
  const n = count(r, 'drop');
  r.run(2 * BEAT / 1000);
  assert.equal(r.director.cur.clock.story.chapter, 'build', 'it is told where it is');
  r.run(9 * BEAT / 1000);
  assert.deepEqual([n.drops, n.flashes], [1, 1]);
});

test('a roll at the drop, his hand on the fader or on CUE meanwhile: still one drop', function () {
  const drop = first('drop');
  for (const cut of [0.1, 0.25]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(drop - 6);
    c.precisePhase = phase;
    r.run(4 * BEAT / 1000);
    const n = count(r, 'drop');
    c.loop = [time(drop - 0.5), time(drop + 0.5)];
    r.run(3 * BEAT / 1000);
    for (let i = 0; i < 12; i++) { c.onAir = i % 2 === 1; r.run(cut); } // the fader, cut in and out
    assert.deepEqual([n.drops, n.flashes, n.begins], [1, 1, 1], 'the fader, every ' + cut + ' s: ' + JSON.stringify(n));
  }
  for (const phase of PHASES) { // CUE tapped: it plays from a quarter beat before the drop, stops, and is back there
    const { r, decks: [c] } = rig(drop - 6);
    c.precisePhase = phase;
    r.run(4 * BEAT / 1000);
    const n = count(r, 'drop');
    r.run(3 * BEAT / 1000);
    for (let i = 0; i < 6; i++) { c.playing = false; c.ms = time(drop - 0.25); r.run(0.21); c.playing = true; r.run(0.45); }
    assert.deepEqual([n.drops, n.flashes, n.begins], [1, 1, 1], 'CUE: ' + JSON.stringify(n));
  }
});

test('in a roll the story plays on from the chapter\'s first beat, so what burst there runs out, and waits a few beats in', function () {
  for (const [len, before] of [[0.25, 0], [0.5, 0.25], [1, 0], [2, 1]]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first('drop') - 6);
    c.precisePhase = phase;
    r.run(4 * BEAT / 1000);
    c.loop = [time(first('drop') - before), time(first('drop') - before + len)];
    let at = NaN, was = -1;
    r.each = function () {
      const s = r.director.cur.clock.story;
      if (s.chapter !== 'drop') return;
      if (at !== at) at = r.t;
      const heard = (r.t - at) * 1000 / BEAT;
      // (up to a beat ahead: beat-link takes the beat packet of a short loop's turn for the next beat)
      assert.ok(s.beatsIn >= was && s.beatsIn > Math.min(3.5, heard) - 0.1 && s.beatsIn < heard + 1.1, 'a loop of ' + len + ': ' + s.beatsIn + ' beats in after ' + heard);
      was = s.beatsIn;
    };
    r.run(12 * BEAT / 1000);
    assert.ok(was > 3.4 && was < 3.5, 'it waits at ' + was);
  }
});

test('a roll in the middle of a chapter is followed: the last beats of a build come round and round', function () {
  for (const len of [1, 2]) for (const phase of PHASES) {
    const n = roll(first('drop') - len, len, 0, 8, phase, function (x) { assert.equal(x.drops, 0); assert.ok(x.back >= 6, 'it went back ' + x.back + ' times'); }, 'build');
    assert.equal(n.drops, 1, 'let go, it drops');
  }
});

test('the drop has been, he goes back and rolls over it: one more drop', function () {
  for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first('drop') - 2);
    c.precisePhase = phase;
    r.run(12 * BEAT / 1000);
    c.ms = time(first('drop') - 5);
    const n = count(r, 'drop');
    r.run(4 * BEAT / 1000);
    c.loop = [time(first('drop') - 0.5), time(first('drop') + 0.5)];
    r.run(9 * BEAT / 1000);
    assert.deepEqual([n.drops, n.flashes, n.begins], [1, 1, 1], JSON.stringify(n));
  }
});

test('a backspin out of a drop: the story goes back with the deck', function () {
  for (const phase of PHASES) for (const steps of [16, 34, 36, 38, 40, 42]) {
    const { r, decks: [c] } = rig(first('drop') - 4);
    c.precisePhase = phase;
    r.run(5 * BEAT / 1000);
    assert.equal(r.director.cur.clock.story.chapter, 'drop');
    const n = count(r, 'drop');
    for (let i = 0; i < steps; i++) { c.ms -= 0.5 * BEAT; r.run(0.03); } // up to twenty beats back in little more than a second
    r.run(0.15); // it plays on from there
    assert.equal(r.director.cur.clock.story.chapter, 'build', 'after ' + steps / 2 + ' beats back');
    assert.equal(n.drops, 0);
  }
});

test('a roll in a build of one bar never drops, wherever in it; let go, the drop is there', function () {
  // (its map: the build is cut to its last bar by hand)
  const drop = first('drop'), starts = MAP.chapters.map(function (x) { return { chapter: x.chapter, bar: barOf(x.fromBeat) }; });
  const build = starts.filter(function (x) { return x.chapter === 'build'; })[0];
  build.bar = barOf(drop) - 1;
  for (const [from, len] of [[1, 1], [2, 1], [2, 2], [4, 3], [4, 0.5]]) for (const phase of PHASES) {
    const r = new Rig(PAIRS), c = new Cdj(1);
    r.page.setLocal(PAIRS, [{ id: 'A|nobody|167', starts }]);
    assert.equal(r.page.trouble(), '');
    r.send({ t: 'track', deck: 1, analysis: named('A') });
    c.precisePhase = phase; c.ms = ms(drop - 10); c.playing = c.onAir = true; r.cdjs = [c];
    r.run(5.5 * BEAT / 1000);
    assert.equal(r.director.cur.clock.story.chapter, 'breakdown');
    const n = count(r, 'drop');
    c.loop = [time(drop - from), time(drop - from + len)];
    r.run(12 * BEAT / 1000);
    assert.deepEqual([n.drops, r.director.cur.clock.story.chapter], [0, 'build'], 'from ' + from + ' beats before the drop, a loop of ' + len);
    c.loop = null;
    r.run((from + 2) * BEAT / 1000);
    assert.deepEqual([n.drops, n.flashes], [1, 1]);
  }
});
