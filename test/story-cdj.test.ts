// The decks in the page against what a CDJ-3000 and the bridge really say (cdj.ts): positions run past the end of a loop,
// a stopped deck that seems to play for a moment, a network that drops out, data that comes part by part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { Chapter } from '../src/visualizer/story';
import { SURE_MS } from '../src/visualizer/story/decks';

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
    decks[1].playing = decks[1].onAir = true; decks[0].onAir = false;
    r.run(22);
    decks[0].onAir = true;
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

test('a kick is never closer to the last than a quarter of a second: in a roll of any length, and where the two decks\' beats meet at a hand-over', function () {
  const gaps = function (r: Rig, sec: number): { n: number; least: number } {
    const at: number[] = [];
    r.each = function () { if (r.a.onKick) at.push(r.t); };
    r.run(sec);
    return { n: at.length, least: at.slice(1).reduce(function (m, x, i) { return Math.min(m, x - at[i]); }, Infinity) };
  };
  const beat = BEAT / 1000, from = first('groove') + 8;
  for (const len of [0.125, 0.25, 0.5, 1]) {
    const { r, decks: [c] } = rig(from - 4);
    r.run(4 * beat - 0.05);
    c.loop = [ms(from), ms(from) + len * BEAT];
    const g = gaps(r, 16 * beat);
    assert.ok(g.least > 0.25 && g.n >= 8, 'a loop of ' + len + ': ' + g.n + ' kicks on 16 beats, ' + g.least + ' s apart at the least');
  }
  for (const behind of [15, 30]) for (let moment = 0; moment < 26; moment++) { // the leading deck goes off at any moment of its beat
    const { r, decks: [a, b] } = rig(first('groove'), 0);
    b.playing = b.onAir = false;
    r.run(8 * beat);
    b.ms = ms(12) + ((a.ms - BASE.beats[0].ms) % BEAT) - behind; b.playing = b.onAir = true;
    r.run(2 * beat + moment * 0.017);
    a.onAir = false;
    const g = gaps(r, 12 * beat);
    assert.equal(r.lead!.analysis.title, 'B');
    assert.ok(g.least > 0.25 && g.n >= 11, 'the next track ' + behind + ' ms behind: ' + g.n + ' kicks on 12 beats, ' + g.least + ' s apart at the least');
  }
});

test('a track mixed in on a loop brings its scene, also when the loop holds none of its four-bar lines', function () {
  for (const [from, len] of [[0, 8], [4, 4], [8, 4], [8, 8], [5, 1]]) {
    const { r, decks: [, b] } = rig(first('outro'), from);
    b.onAir = b.playing = false;
    r.run(12);
    b.loop = [ms(from), ms(from + len)]; b.playing = b.onAir = true; r.cdjs[0].onAir = false;
    r.run(12);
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
    decks[1].playing = decks[1].onAir = true; decks[0].onAir = false;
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

// ---- Rolls: a short loop over, or right at, the beginning of a chapter, CUE tapped before it, two cues in turn. The deck
// crosses the line at every turn: what is told of it, to the page and to the shows, comes about once a bar at the most (a deck
// that was stopped or cut off meanwhile: not within a second); and the drop he lets go into is told

/** The bar a beat is the first of, as he counts them: from 1. */
const barOf = (beat: number): number => BASE.beats.slice(0, beat + 1).filter(function (b) { return b.bar === 1; }).length;
/** A beat of the track as a time, also between two beats. */
const time = (b: number): number => ms(Math.floor(b)) + (b - Math.floor(b)) * BEAT;
const PHASES = [0, 0.006, 0.012, 0.018, 0.024];

/** When (on the page's beats) a chapter begins for whom, from now on; how long after the deck came to a drop's first beat it struck; and how far the story ran back. */
interface Told { at: number[]; late: number[]; drop: number[]; flash: number[]; breakdown: number[]; phrase: number[]; colours: number[]; effect: number[]; begins: number[]; back: number }
function listen(r: Rig, chapter: Chapter = 'drop'): Told {
  const n: Told = { at: [], late: [], drop: [], flash: [], breakdown: [], phrase: [], colours: [], effect: [], begins: [], back: 0 };
  let flash = r.a.dropFlash, colours = r.director.paletteName(), over: unknown = null, was = r.director.cur.clock.story;
  let came = NaN, there = false, on = true, place = 0; // the deck itself: when it came to the first beat of a drop, by playing, a cue or his hand
  r.each = function () {
    const deck = r.cdjs[0], heard = deck.playing && deck.onAir, here = MAP.chapters.some(function (x) { return x.chapter === 'drop' && deck.ms >= ms(x.fromBeat) && deck.ms < ms(x.fromBeat + 1); });
    if (here && (!there || deck.ms < place || heard && !on)) came = r.t;
    there = here; place = deck.ms; on = heard;
    const a = r.a, s = r.director.cur.clock.story, o = r.director.view.over, at = a.beatPos;
    if (a.onDrop) { n.drop.push(at); n.at.push(r.t); n.late.push(r.t - came); }
    if (a.onBreakdown) n.breakdown.push(at);
    if (a.onPhrase) n.phrase.push(at);
    if (a.dropFlash > flash + 0.05) n.flash.push(at);
    if (r.director.paletteName() !== colours) n.colours.push(at);
    if (o && !over) n.effect.push(at);
    if (s.chapter === chapter && was.chapter !== chapter) n.begins.push(at);
    if (s.chapter === chapter && was.chapter === chapter) n.back = Math.max(n.back, was.beatsIn - s.beatsIn);
    flash = a.dropFlash; colours = r.director.paletteName(); over = o; was = s;
  };
  return n;
}
/** Nothing of it came twice within a bar (less a packet of beat-link's that is up to a beat ahead). */
function onceABar(n: Told, what: string): void {
  for (const k of ['drop', 'flash', 'breakdown', 'phrase', 'colours', 'effect', 'begins'] as const)
    for (let i = 1; i < n[k].length; i++) assert.ok(n[k][i] - n[k][i - 1] > 3, what + ': ' + k + ' at ' + n[k].map(function (x) { return x.toFixed(2); }).join(', '));
}
/** Two drops are a second apart at the least. (The page's beat stands while the leading deck does) */
function seconds(n: Told, what: string): void {
  for (let i = 1; i < n.at.length; i++) assert.ok(n.at[i] - n.at[i - 1] > 1, what + ': drops at ' + n.at.map(function (x) { return x.toFixed(2); }).join(', ') + ' s');
}
/** A drop strikes as the deck comes to it (as soon as that is sure), or not at all: a flash later in the beat is off the music. */
function onTime(n: Told, what: string, most = 0.17): void {
  for (const x of n.late) assert.ok(!(x > most), what + ': struck ' + n.late.map(function (y) { return y.toFixed(2); }).join(', ') + ' s after the deck came to the drop');
}
/** The deck plays from ten beats before `line`, turns in a loop of `len` beats of which `before` lie before the line, for `held` beats, and is let go. */
function roll(o: { line: number; len: number; before: number; held: number; phase?: number; pitch?: number; chapter?: Chapter }): { n: Told; let: number; r: Rig } {
  const { r, decks: [c] } = rig(o.line - 10), beat = BEAT / 1000 / (o.pitch || 1);
  c.precisePhase = o.phase || 0; c.pitch = o.pitch || 1;
  r.run(6 * beat);
  const n = listen(r, o.chapter);
  c.loop = [time(o.line - o.before), time(o.line - o.before + o.len)];
  r.run((4 - o.before + o.held + 0.05) * beat); // (just round the turn)
  c.loop = null;
  const at = r.a.beatPos;
  r.run(Math.max(7, o.before + 3) * beat);
  return { n, let: at, r };
}

test('a roll over a drop: the drop, its flash, its burst and new colours once a bar at the most; and the drop he lets go into', function () {
  for (const [len, before] of [[0.25, 0.125], [0.5, 0.25], [0.5, 0.125], [1, 0.8], [1, 0.75], [1, 0.5], [1, 0.25], [2, 1.75], [2, 1.5], [2, 1], [3, 1]]) for (const pitch of [1, 1.06, 0.94]) for (const phase of PHASES) {
    const held = len === 3 ? 12 : 16, what = 'a loop of ' + len + ', ' + before + ' of it before the drop, pitch ' + pitch + ', phase ' + phase;
    const { n, let: at } = roll({ line: first('drop'), len, before, held, phase, pitch });
    onceABar(n, what); onTime(n, what);
    // let go at the loop's beginning, the drop is `before` beats on: it is told, or has been in the last bar. (With less than half
    // a beat of the build in it the loop is the drop's own sound: it may never have been left)
    if (before >= 0.5) assert.ok(n.drop.some(function (x) { return x > at + before - 3.9 && x < at + before + 0.6; }), what + ': let go at ' + at.toFixed(2) + ', drops at ' + n.drop.map(function (x) { return x.toFixed(2); }).join(', '));
    assert.equal(n.drop.length, n.flash.length); assert.equal(n.drop.length, n.effect.length); assert.equal(n.drop.length, n.colours.length); assert.equal(n.drop.length, n.begins.length);
  }
});

test('a roll that ends on the drop, held for long, at any pitch: once he lets go it drops, whatever a late packet said before', function () {
  for (const len of [0.25, 0.5, 1, 2]) for (const pitch of [1, 1.04, 1.06, 0.96]) for (const phase of PHASES) for (const status of [0, 0.07, 0.13]) {
    const { r, decks: [c] } = rig(first('drop') - 10), beat = BEAT / 1000 / pitch, drop = first('drop');
    c.precisePhase = phase; c.statusPhase = status; c.pitch = pitch;
    r.run(6 * beat);
    const n = listen(r);
    c.loop = [time(drop - len), time(drop)];
    r.run(20 * beat);
    c.loop = null;
    r.run(3 * beat);
    const what = 'a loop of ' + len + ', pitch ' + pitch + ', phase ' + phase + ': drops at ' + n.drop.map(function (x) { return (x - r.a.beatPos + 3).toFixed(2); }).join(', ') + ' after he let go';
    onceABar(n, what);
    assert.ok(n.drop.length && r.a.beatPos - n.drop[n.drop.length - 1] < 3 + 3.9, what);
  }
});

test('a roll right at the drop, his loop\'s beginning: one drop, and the story does not run back at every turn', function () {
  for (const len of [0.25, 0.5, 1, 2, 3]) for (const pitch of [1, 1.06]) for (const phase of PHASES) {
    const { n, r } = roll({ line: first('drop'), len, before: 0, held: 12, phase, pitch }), what = 'a loop of ' + len + ', pitch ' + pitch;
    const deck = (r.cdjs[0].ms - ms(first('drop'))) / BEAT;
    assert.deepEqual([n.drop.length, n.flash.length, n.begins.length, n.effect.length], [1, 1, 1, 1], what);
    assert.ok(n.back < 0.05, what + ': it ran back by ' + n.back);
    assert.ok(Math.abs(r.director.cur.clock.story.beatsIn - deck) < 0.2, what + ': let go, it is with the deck: ' + r.director.cur.clock.story.beatsIn);
  }
});

test('in a roll the story plays on through the chapter\'s first bar, at the deck\'s pitch: what burst there runs out', function () {
  for (const len of [0.5, 1]) for (const pitch of [1, 1.06, 0.8]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first('drop') - 6);
    c.precisePhase = phase; c.pitch = pitch;
    r.run(4 * BEAT / 1000);
    c.loop = [time(first('drop')), time(first('drop') + len)];
    let from = NaN, was = -1;
    r.each = function () {
      const s = r.director.cur.clock.story;
      if (s.chapter !== 'drop') return;
      if (from !== from) from = r.t - s.beatsIn * BEAT / 1000 / pitch;
      const heard = (r.t - from) * 1000 * pitch / BEAT;
      // (up to a beat ahead: beat-link takes the beat packet of a short loop's turn for the next beat)
      assert.ok(s.beatsIn >= was && s.beatsIn > Math.min(3.8, heard) - 0.1 && s.beatsIn < heard + 1.1, 'a loop of ' + len + ', pitch ' + pitch + ': ' + s.beatsIn + ' beats in after ' + heard);
      was = s.beatsIn;
    };
    r.run(12 * BEAT / 1000);
    assert.ok(was > 3.7 && was < 3.81, 'it waits at ' + was);
  }
});

test('a roll over the beginning of a breakdown, a build or a peak, or on a phrase line: once a bar at the most', function () {
  for (const chapter of ['breakdown', 'build', 'peak'] as Chapter[]) for (const [len, before] of [[0.5, 0.25], [1, 0.5], [2, 1], [1, 0]]) for (const phase of PHASES) {
    const { n } = roll({ line: first(chapter), len, before, held: 16, phase, chapter });
    onceABar(n, chapter + ', a loop of ' + len);
    assert.ok(n.begins.length >= 1);
  }
  for (const [len, before] of [[0.5, 0], [1, 0], [1, 0.5], [2, 1]]) for (const phase of PHASES) {
    const { n } = roll({ line: first('groove') + 16, len, before, held: 16, phase });
    onceABar(n, 'a phrase line, a loop of ' + len);
    assert.ok(n.phrase.length >= 1);
  }
});

test('a roll in the middle of a chapter is followed: the last beats of a build come round and round', function () {
  for (const len of [1, 2]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first('drop') - 10);
    c.precisePhase = phase;
    r.run(4 * BEAT / 1000);
    c.loop = [time(first('drop') - 4), time(first('drop') - 4 + len)];
    let turns = 0, was = 0;
    r.each = function () {
      const s = r.director.cur.clock.story, off = Math.abs(s.beatsIn - ((c.ms - ms(first('build'))) / BEAT));
      assert.equal(s.chapter, 'build');
      assert.ok(off < 0.3 || Math.abs(off - len) < 0.3 || Math.abs(off - 1) < 0.3, 'the story is with the deck (or a late packet, or a beat packet, ahead of its turn): off by ' + off);
      if (s.beatsIn < was - 0.5) turns++;
      was = s.beatsIn;
    };
    r.run(14 * BEAT / 1000);
    assert.ok(turns >= 12 / len - 1, 'a loop of ' + len + ': it came round ' + turns + ' times');
  }
});

test('a drop played again strikes again: loops of four beats and more, and a cue back', function () {
  const drop = first('drop');
  for (const [len, before] of [[4, 1], [4, 2], [4, 3], [8, 4], [16, 14]]) for (const phase of PHASES) {
    const { n } = roll({ line: drop, len, before, held: 3 * len, phase }), what = 'a loop of ' + len + ', ' + before + ' before';
    onceABar(n, what);
    assert.deepEqual([n.drop.length, n.flash.length, n.colours.length, n.begins.length], [4, 4, 4, 4], what); // three turns, and let go
  }
  for (const after of [2, 4, 6, 15]) for (const to of [-1, -2, -4, -8, -20]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(drop - 6);
    c.precisePhase = phase;
    r.run((6 + after) * BEAT / 1000);
    const n = listen(r);
    c.ms = time(drop + to);
    r.run((3 - to) * BEAT / 1000);
    // (from two beats into it back to one or two before it, that is a roll: the bar is not over)
    assert.equal(n.drop.length, after - to < 4 ? 0 : 1, after + ' beats into the drop, cued to ' + to);
  }
});

test('a fake: he stops half a beat into the drop, waits, and plays from a beat or two before it: it drops', function () {
  // (a shorter stop is his hand on CUE; and after 1.1 s, from one beat before, the page hears that it plays when the drop is over)
  for (const wait of [0.8, 0.9, 1.4, 1.8, 2.5]) for (const to of [-1, -2]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first('drop') - 6);
    c.precisePhase = phase;
    r.run(6.5 * BEAT / 1000);
    c.playing = false; c.ms = time(first('drop') + to);
    r.run(wait);
    const n = listen(r);
    c.playing = true;
    r.run((2 - to) * BEAT / 1000);
    assert.deepEqual([n.drop.length, n.flash.length], [1, 1], 'after ' + wait + ' s, from ' + to);
  }
});

test('his hand on the fader, on CUE or on two cues at the drop: no drop at every touch', function () {
  const drop = first('drop'), beat = BEAT / 1000;
  const up = function (phase: number): { r: Rig; c: Cdj; n: Told } {
    const { r, decks: [c] } = rig(drop - 6);
    c.precisePhase = phase;
    r.run(4 * beat);
    return { r, c, n: listen(r) };
  };
  for (const phase of PHASES) {
    for (const cut of [0.09, 0.25, 0.4, 0.5]) for (const before of [0.25, 0.5]) {
      const { r, c, n } = up(phase);
      c.loop = [time(drop - before), time(drop + before)];
      r.run(3 * beat);
      for (let i = 0; i < 24; i++) { c.onAir = i % 2 === 1; r.run(cut); }
      seconds(n, 'the fader, every ' + cut + ' s'); onTime(n, 'the fader, every ' + cut + ' s');
      assert.ok(n.drop.length >= 1);
    }
    for (const on of [0.2, 0.3, 0.45]) for (const off of [0.21, 0.4, 0.5]) { // it plays from a quarter beat before the drop, stops, and is back there
      const { r, c, n } = up(phase);
      r.run(3 * beat);
      for (let i = 0; i < 10; i++) { c.playing = false; c.ms = time(drop - 0.25); r.run(off); c.playing = true; r.run(on); }
      seconds(n, 'CUE, ' + off + ' s off, ' + on + ' s on'); onTime(n, 'CUE', 0.37); // (that it plays again is told with the next status)
    }
    for (const far of [1, 2, 4, 8, 40]) for (const every of [0.4, 0.5, 1]) {
      const { r, c, n } = up(phase);
      r.run(2.5 * beat);
      for (let i = 0; i < 24; i++) { c.ms = time(i % 2 ? drop : drop - far); r.run(every * beat); }
      seconds(n, 'two cues, ' + far + ' beats apart, every ' + every + ' beat'); onTime(n, 'two cues, ' + far + ' beats apart, every ' + every + ' beat');
    }
  }
});

test('two or three cues in turn, one of them at the drop, the others anywhere in the track: never a strobe', function () {
  const drop = first('drop'), beat = BEAT / 1000, peak = first('peak');
  const sets = [[drop, peak + 8], [drop, peak + 16], [drop, first('outro') + 8], [drop, first('breakdown') + 8], [drop, drop + 8], [drop - 0.25, drop + 8], [drop - 0.25, peak + 8], [drop - 0.25, drop + 8, first('groove') + 8]];
  for (const cues of sets) for (const every of [0.33, 0.5, 0.75, 1]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(drop - 6);
    c.precisePhase = phase;
    r.run(4 * beat);
    const n = listen(r);
    r.run(2.5 * beat);
    for (let i = 0; i < 30; i++) { c.ms = time(cues[i % cues.length]); r.run(every * beat); }
    onTime(n, 'cues ' + cues.map(function (x) { return x - drop; }).join(', ') + ' from the drop, every ' + every + ' beat');
    if (cues[0] === drop && cues[1] >= peak) assert.ok(n.at.length > 2, 'and it does strike again: ' + n.at.length + ' times, every ' + every);
    for (let i = 1; i < n.at.length; i++) assert.ok(n.at[i] - n.at[i - 1] > 0.9, 'cues ' + cues.map(function (x) { return x - drop; }).join(', ') + ' from the drop, every ' + every + ' beat: drops at ' + n.at.map(function (x) { return x.toFixed(2); }).join(', ') + ' s');
  }
});

test('he comes back to the drop too soon after it struck: it does not strike late, and the story is in the drop a beat on', function () {
  const drop = first('drop');
  for (const away of [0.2, 0.3, 0.45]) for (const back of [0.45, 0.55, 0.7, 0.8]) for (const phase of PHASES) {
    if (back <= away) continue;
    const { r, decks: [c] } = rig(drop - 4);
    c.precisePhase = phase;
    r.run(4 * BEAT / 1000);
    const n = listen(r);
    r.run(away); c.ms = time(first('peak') + 8);
    r.run(back - away); c.ms = time(drop);
    r.run(3 * BEAT / 1000);
    assert.deepEqual([n.at.length, r.director.cur.clock.story.chapter], [1, 'drop'], 'away after ' + away + ' s, back after ' + back);
    onTime(n, 'away after ' + away + ' s, back after ' + back);
    // with the deck; or, when it was away too shortly to be followed, a beat or so ahead, in the first bar told to its end
    assert.ok(r.director.cur.clock.story.beatsIn > 2.7 && r.director.cur.clock.story.beatsIn < 3.95, 'three beats on: ' + r.director.cur.clock.story.beatsIn);
  }
});

test('a drop he came to too soon, and its cue once more: that one strikes', function () {
  const drop = first('drop');
  for (const again of [0.84, 0.85, 0.86]) for (const phase of PHASES) { // seconds after it struck; the first beat he came to at 0.45 lasts to 0.885
    const { r, decks: [c] } = rig(drop - 4);
    c.precisePhase = phase;
    while (!r.a.onDrop) r.run(0.001);
    const n = listen(r);
    r.run(0.15); c.ms = time(first('peak') + 8);
    r.run(0.3); c.ms = time(drop); // too soon
    r.run(again - 0.45); c.ms = time(drop);
    r.run(1.5 * BEAT / 1000);
    assert.equal(n.at.length, 1, 'again after ' + again + ' s');
    onTime(n, 'again after ' + again + ' s');
  }
});

test('out of a chapter\'s first beats into a loop that ends on the drop: no late packet sets it off', function () {
  const drop = first('drop');
  for (const where of ['peak', 'outro', 'breakdown'] as Chapter[]) for (const into of [0.5, 1.5, 3]) for (const len of [1, 2]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first(where) - 4);
    c.precisePhase = phase;
    r.run((4 + into) * BEAT / 1000);
    c.loop = [time(drop - len), time(drop)]; c.ms = time(drop - len);
    const n = listen(r);
    r.run(8 * BEAT / 1000);
    assert.equal(n.at.length, 0, into + ' beats into the ' + where + ', a loop of ' + len);
    c.loop = null;
    r.run((len + 1) * BEAT / 1000);
    assert.equal(n.at.length, 1, 'let go, it drops');
    onTime(n, 'let go');
  }
});

test('a cue back to the drop out of any chapter\'s first beats: it drops, on time', function () {
  for (const where of ['peak', 'outro', 'groove', 'breakdown'] as Chapter[]) for (const into of [0.5, 1, 2, 3]) for (const to of [-0.5, -1, -2, -4]) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(first(where) - 4);
    c.precisePhase = phase;
    r.run((4 + into) * BEAT / 1000);
    c.ms = time(first('drop') + to);
    const n = listen(r);
    r.run((1 - to) * BEAT / 1000);
    assert.equal(n.at.length, 1, into + ' beats into the ' + where + ', cued to ' + to);
    assert.ok((r.t - n.at[0]) * 1000 / BEAT > 0.65, 'on time: ' + (1 - (r.t - n.at[0]) * 1000 / BEAT) + ' beats after its beat');
  }
});

test('one cue out of a drop: another drop he comes to strikes, for the page and for every show; the same one within its first bar does not', function () {
  const [one, two] = MAP.chapters.filter(function (c) { return c.chapter === 'drop'; }).map(function (c) { return c.fromBeat; });
  // from: where in which drop he is; to: where the cue is; at: the drop it comes to
  const rows: { what: string; from: number; into: number; to: number; at: number; strikes: number }[] = [
    { what: 'from the second drop to two beats before the first', from: two, into: 0.5, to: one - 2, at: one, strikes: 1 },
    { what: 'and a beat before it', from: two, into: 1.5, to: one - 1, at: one, strikes: 1 },
    { what: 'from the second drop\'s first bar onto the first one\'s first beat', from: two, into: 2.5, to: one, at: one, strikes: 1 },
    { what: 'from the middle of the second drop onto the first one\'s first beat', from: two, into: 9, to: one, at: one, strikes: 1 },
    { what: 'from the first drop\'s first bar onto the second one\'s first beat', from: one, into: 2.5, to: two, at: two, strikes: 1 },
    { what: 'from the middle of the first drop onto the second one\'s first beat', from: one, into: 9, to: two, at: two, strikes: 1 },
    { what: 'from the first drop to two beats before the second', from: one, into: 1, to: two - 2, at: two, strikes: 1 },
    { what: 'onto the other drop within 0.9 s of the last strike: without its flash, never late', from: two, into: 0.5, to: one, at: one, strikes: 0 },
    { what: 'into the middle of the other drop', from: two, into: 9, to: one + 5, at: one, strikes: 0 },
    { what: 'the same drop again from its first bar', from: two, into: 2, to: two - 1, at: two, strikes: 0 },
    { what: 'the same drop again from later', from: two, into: 6, to: two - 2, at: two, strikes: 1 },
    { what: 'onto the same drop\'s first beat while it plays', from: two, into: 9, to: two, at: two, strikes: 0 },
  ];
  const wrong: string[] = [];
  for (const row of rows) for (const phase of PHASES) {
    const { r, decks: [c] } = rig(row.from - 6);
    c.precisePhase = phase;
    r.run((6 + row.into) * BEAT / 1000);
    c.ms = time(row.to);
    const n = listen(r), page = r.each!;
    let entered = 0, was = r.director.cur.clock.story.chapter, begun = 0;
    r.each = function () { // a show goes by the chapter's name, or by the story's own word that it has begun
      page();
      const s = r.director.cur.clock.story;
      if (s.chapter === 'drop' && s.entered && s.beatsIn < 1) entered++;
      if (s.chapter === 'drop' && was !== 'drop') begun++;
      was = s.chapter;
    };
    r.run((Math.max(0, row.at - row.to) + 3) * BEAT / 1000);
    const told = r.director.cur.clock.story, deck = (c.ms - ms(row.at)) / BEAT, got = [n.drop.length, n.flash.length, n.colours.length, entered, begun];
    if (String(got) !== String([0, 0, 0, 0, 0].map(function () { return row.strikes; })) || n.late.some(function (x) { return x > 0.17; }) || told.chapter !== 'drop' || (row.strikes && Math.abs(told.beatsIn - deck) > 0.2))
      wrong.push(row.what + ', phase ' + phase + ': onDrop, flash, colours, entered, begun ' + got + ' for ' + row.strikes + ', late ' + n.late.map(function (x) { return x.toFixed(2); }) + ', then ' + told.chapter + ' at ' + told.beatsIn.toFixed(2) + ', the deck at ' + deck.toFixed(2));
  }
  assert.deepEqual(wrong, []);
});

test('a jump away in a chapter\'s first beats, a backspin, a build of one bar: the story is with the deck a bar later at the most', function () {
  const drop = first('drop'), beat = BEAT / 1000;
  for (const phase of PHASES) {
    for (const to of [drop - 16, first('groove') + 8, first('breakdown') + 4]) {
      const { r, decks: [c] } = rig(drop - 6);
      c.precisePhase = phase;
      r.run(6.5 * beat);
      c.ms = time(to);
      r.run(3.8 * beat);
      const s = r.director.cur.clock.story, chapter = MAP.chapters.filter(function (x) { return x.fromBeat <= to + 3; }).slice(-1)[0];
      assert.deepEqual([s.chapter, Math.abs(s.beatsIn - (to + 3.8 - chapter.fromBeat)) < 0.2], [chapter.chapter, true], 'to beat ' + to);
    }
    for (const steps of [16, 34, 36, 38, 40, 42]) {
      const { r, decks: [c] } = rig(drop - 4);
      c.precisePhase = phase;
      r.run(5 * beat);
      const n = listen(r);
      for (let i = 0; i < steps; i++) { c.ms -= 0.5 * BEAT; r.run(0.03); } // up to twenty beats back in little more than a second
      r.run(1.2);
      assert.deepEqual([r.director.cur.clock.story.chapter, n.drop.length], ['build', 0], 'after ' + steps / 2 + ' beats back');
    }
    const starts = MAP.chapters.map(function (x) { return { chapter: x.chapter, bar: barOf(x.fromBeat) }; });
    starts.filter(function (x) { return x.chapter === 'build'; })[0].bar = barOf(drop) - 1; // its map, cut by hand
    for (const [from, len] of [[1, 1], [2, 1], [2, 2], [4, 3], [4, 0.5]]) {
      const q = new Rig(PAIRS), e = new Cdj(1);
      q.page.setLocal(PAIRS, [{ id: 'A|nobody|167', starts }]);
      assert.equal(q.page.trouble(), '');
      q.send({ t: 'track', deck: 1, analysis: named('A') });
      e.precisePhase = phase; e.ms = ms(drop - 10); e.playing = e.onAir = true; q.cdjs = [e];
      q.run(5.5 * beat);
      assert.equal(q.director.cur.clock.story.chapter, 'breakdown');
      const n = listen(q);
      e.loop = [time(drop - from), time(drop - from + len)];
      q.run(12 * beat);
      assert.deepEqual([n.drop.length, q.director.cur.clock.story.chapter], [0, 'build'], 'a build of one bar, a loop of ' + len);
      e.loop = null;
      q.run((from + 2) * beat);
      assert.equal(n.drop.length, 1);
    }
  }
});

// ---- The drop on its beat: a deck that has played steadily up to it strikes in the frame of its first beat. What a jump, a stop
// or a loop has just moved is waited for (SURE_MS), and a loop that turned at this very line is known for one

/** From now on: how far the deck was past the drop's first beat in the frame it struck (ms of the room's time), and the scene then. */
function struck(r: Rig, c: Cdj, line = first('drop')): number[] {
  const at: number[] = [];
  r.each = function () { if (r.a.onDrop) at.push(Math.round((c.ms - ms(line)) / c.pitch)); };
  return at;
}
const FRAME = 17; // (the booth's)

test('a deck that plays up to a drop strikes it in the frame of its first beat, at any pitch, from any phase of its packets, on every drop', function () {
  const drops = MAP.chapters.filter(function (c) { return c.chapter === 'drop'; }).map(function (c) { return c.fromBeat; }), got: number[] = [];
  for (const line of drops) for (const before of [5, 12]) for (const packets of [false, true]) for (const pitch of [1, 1.06]) for (const phase of PHASES) for (const off of [0, 8]) {
    const { r, decks: [c] } = rig(line - before);
    c.beatPackets = packets; c.precisePhase = phase; c.pitch = pitch; c.ms -= off;
    const at = struck(r, c, line);
    r.run((before + 2) * BEAT / 1000 / pitch);
    assert.equal(at.length, 1, 'from ' + before + ' beats before it, pitch ' + pitch + ': struck at ' + at);
    got.push(at[0]);
  }
  got.sort(function (x, y) { return x - y; });
  assert.ok(got[0] >= -4 && got[got.length - 1] <= FRAME + 2, 'after its beat by ' + got[0] + ' to ' + got[got.length - 1] + ' ms, in the middle ' + got[got.length >> 1]);
});

test('he mixes on a drop: the next track\'s, both on the air, has the lead and the screen in the frame of its first beat', function () {
  const drop = first('drop');
  for (const phase of PHASES) {
    const { r, decks: [, b] } = rig(first('groove') + 8, drop - 20);
    b.precisePhase = phase;
    r.run(16 * BEAT / 1000);
    assert.equal(r.director.cur.scene.name, 'Horizon');
    const at = struck(r, b);
    r.run(6 * BEAT / 1000);
    assert.equal(at.length, 1);
    assert.ok(at[0] >= -4 && at[0] <= FRAME + 2, 'after its beat by ' + at + ' ms');
    assert.equal(r.lead!.analysis.title, 'B');
  }
});

/** Both decks drop on one beat, the second one's drop `behind` ms after the leading one's (below 0: before it): who strikes, each with how long after its own beat (ms), and if the old show ever told of its drop. */
function double(o: { start: number; behind: number; phase: number; off: number; from?: number; mixer?: boolean; low?: number; more?: (r: Rig, a: Cdj, b: Cdj) => void }): { who: string[]; late: number[]; old: boolean } {
  const drop = first('drop'), { r, decks: [a, b] } = rig(drop - (o.from || Math.max(20, o.start + 4)), drop - o.start), got = { who: [] as string[], late: [] as number[], old: false };
  r.mixer = o.mixer !== false;
  a.precisePhase = o.phase; b.precisePhase = (7 * o.phase + 0.011) % 0.03; b.statusPhase = 0.13; b.playing = false; a.ms -= o.off;
  if (o.low) { r.page.turned(1, 80); r.page.turned(2, 0); }
  r.each = function () {
    if (r.director.cur.scene.name === 'Horizon' && r.director.cur.clock.story.chapter === 'drop') got.old = true;
    if (!r.a.onDrop) return;
    const x = r.lead!.analysis.title;
    got.who.push(x); got.late.push(Math.round((x === 'A' ? a : b).ms - ms(drop)));
  };
  const to = function (beats: number): void { while (a.ms < ms(drop) - beats * BEAT + o.behind) r.step(); };
  to(o.start); b.playing = true;
  if (o.low) { to(o.low); r.page.turned(2, 80); r.page.turned(1, 0); }
  if (o.more) { to(0.5); o.more(r, a, b); }
  to(-2);
  return got;
}

test('a double drop: both tracks drop on one beat, and it strikes once, the drop of the one that comes in', function () {
  const wrong: string[] = [];
  for (const [start, low] of [[2, 0], [4, 0], [5, 0], [24, 0], [24, 10], [24, 3], [36, 26]]) for (const behind of [-35, -10, 0, 5, 12, 20, 35]) for (const phase of PHASES) for (const off of [0, 6, 12]) {
    const { who, late, old } = double({ start, behind, phase, off, low }), most = start < 5.5 ? 130 : FRAME + 2; // (that a deck was started is told up to half a beat late)
    if (String(who) !== 'B' || !(late[0] >= -4 && late[0] <= most) || old) wrong.push('started ' + start + ' beats before' + (low ? ', the bass over ' + low + ' before' : '') + ', ' + behind + ' ms behind: ' + who + ' struck, ' + late + ' ms after the beat' + (old ? ', and the old show told of its own' : ''));
  }
  assert.deepEqual([wrong.length, wrong.slice(0, 12)], [0, []]);
});

test('the leading track\'s drop waits for no deck that does not take the lead on this beat', function () {
  const rows: { what: string; most: number; from?: number; mixer?: boolean; more?: (r: Rig, a: Cdj, b: Cdj) => void }[] = [
    { what: 'no mixer: nobody knows what is heard', most: FRAME + 2, mixer: false },
    { what: 'the lead passed less than four bars ago', most: FRAME + 2, from: 12 },
    { what: 'the other deck is off the air', most: FRAME + 2, more: function (r, a, b) { b.onAir = false; } },
    { what: 'it is stopped, half a beat before', most: FRAME + 2, more: function (r, a, b) { b.playing = false; } },
    { what: 'it is in a loop that ends on its drop', most: FRAME + 2, more: function (r, a, b) { b.loop = [ms(first('drop') - 4), ms(first('drop'))]; } },
    { what: 'it is cued into the middle of its drop, just before', most: FRAME + 2, more: function (r, a, b) { while (a.ms < ms(first('drop')) - 50) r.step(); b.ms = ms(first('drop') + 6); } },
    { what: 'its drop is a beat later', most: FRAME + 2, more: function (r, a, b) { b.ms -= BEAT; } },
    { what: 'it is stopped a tenth of a second before it, and nobody knows yet: it was waited for', most: 200, more: function (r, a, b) { while (b.ms < ms(first('drop')) - 100) r.step(); b.playing = false; } },
  ], wrong: string[] = [];
  for (const row of rows) for (const start of row.from ? [4] : [4, 24]) for (const phase of PHASES) for (const off of [0, 6, 12]) {
    const { who, late } = double({ start, behind: 0, phase, off, from: row.from, mixer: row.mixer, more: row.more });
    if (who[0] !== 'A' || !(late[0] >= -4 && late[0] <= row.most)) wrong.push(row.what + ', started ' + start + ' before: ' + who + ' struck, ' + late + ' ms after the beat');
  }
  assert.deepEqual([wrong.length, wrong.slice(0, 12)], [0, []]);
});

/** What must not strike before the 70 ms are over, or at all: `strikes` is how often, `late` the least and the most a strike comes after the deck is on the drop. */
const WAITS: { what: string; strikes: number; late?: [number, number]; run(r: Rig, c: Cdj, at: () => number[]): number[] }[] = [
  { what: 'CUE, its cue point on the drop: the deck is stopped there', strikes: 0, run: function (r, c, at) {
    r.run(1); const n = at(); c.playing = false; c.ms = ms(first('drop')); r.run(1.9); return n;
  } },
  { what: 'and played from there', strikes: 1, late: [0, 420], run: function (r, c, at) { // (that it plays is told with its next status: a fifth of a second)
    r.run(1); c.playing = false; c.ms = ms(first('drop')); r.run(1); const n = at(); c.playing = true; r.run(1); return n;
  } },
  { what: 'a cue point a hundredth of a second before the drop, stopped there', strikes: 0, run: function (r, c, at) {
    r.run(1); const n = at(); c.playing = false; c.ms = ms(first('drop')) - 10; r.run(1.9); return n;
  } },
  { what: 'a hot cue onto the drop, playing', strikes: 1, late: [SURE_MS - 5, 142], run: function (r, c, at) {
    r.run(1); const n = at(); c.ms = ms(first('drop')); r.run(1); return n;
  } },
  { what: 'a hot cue three beats before it', strikes: 1, late: [SURE_MS - 5, 130], run: function (r, c, at) {
    r.run(1); const n = at(); c.ms = ms(first('drop') - 3); r.run(2); return n;
  } },
  { what: 'a needle search across it', strikes: 0, run: function (r, c, at) {
    const n = at(); for (let b = -40; b < 40; b += 3) { r.run(0.04); c.ms = ms(first('drop') + b) + 200; } r.run(0.05); return n;
  } },
  { what: 'a loop of four beats that ends on it, turning', strikes: 0, run: function (r, c, at) {
    c.loop = [ms(first('drop') - 4), ms(first('drop'))]; c.ms = ms(first('drop') - 4); const n = at(); r.run(40 * BEAT / 1000); return n;
  } },
  { what: 'a loop of eight beats that ends on it, from before its first end', strikes: 0, run: function (r, c, at) {
    c.loop = [ms(first('drop') - 8), ms(first('drop'))]; const n = at(); r.run(57 * BEAT / 1000); return n;
  } },
  { what: 'the same, set by the button in the last half second before it', strikes: 0, run: function (r, c, at) {
    const n = at(); while (c.ms < ms(first('drop')) - 260) r.run(0.001); c.loop = [ms(first('drop') - 8), ms(first('drop'))]; r.run(40 * BEAT / 1000); return n;
  } },
  { what: 'the same of a player that does not tell of its loops: its first end, for all anybody knows, is the drop; no other is', strikes: 1, run: function (r, c, at) {
    c.tells = false; c.loop = [ms(first('drop') - 8), ms(first('drop'))]; const n = at(); r.run(57 * BEAT / 1000); return n;
  } },
  { what: 'and let go', strikes: 1, late: [SURE_MS - 5, 130], run: function (r, c, at) {
    c.loop = [ms(first('drop') - 8), ms(first('drop'))]; r.run(26 * BEAT / 1000); c.loop = null; const n = at(); r.run(9 * BEAT / 1000); return n;
  } },
  { what: 'the deck is off the air', strikes: 0, run: function (r, c, at) {
    c.onAir = false; const n = at(); r.run(18 * BEAT / 1000); return n;
  } },
  { what: 'it is stopped a tenth of a second before the drop', strikes: 0, run: function (r, c, at) {
    const n = at(); while (c.ms < ms(first('drop')) - 100) r.run(0.001); c.playing = false; r.run(1.5); return n;
  } },
];
test('what only touches a drop does not strike it, and a cue onto it strikes no later than before', function () {
  const wrong: string[] = [];
  for (const row of WAITS) for (const phase of [0, 0.006, 0.012, 0.024]) for (const status of [0, 0.07, 0.13]) { // (at 0.018 this booth loses a packet just as he presses CUE: that one drop does come, as it did)
    const { r, decks: [c] } = rig(first('drop') - 16);
    c.precisePhase = phase; c.statusPhase = status;
    const got = row.run(r, c, function () { return struck(r, c); });
    if (got.length !== row.strikes || (row.late && !(got[0] >= row.late[0] && got[0] <= row.late[1]))) wrong.push(row.what + ', phase ' + phase + ', status ' + status + ': struck ' + got.length + ' times for ' + row.strikes + ', ' + got + ' ms after its beat');
  }
  assert.deepEqual(wrong, []);
});
