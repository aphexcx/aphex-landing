// The accent on the line (src/visualizer/accent.ts, story/lines.ts): every 32 beats, where the music changes, the picture and the lamps are struck
// once. Which beats those are, on made-up tracks; that a strike comes on every one of them and never between, from the decks (test/cdj.ts plays
// them) and by ear; none beside a drop's own; and what the page and the lamps make of it, under the flash limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lightOf, Values } from '../src/rig/dmx';
import { defaultRig, Fixture, Rig as RigFile } from '../src/rig/rig';
import { AudioFrame } from '../src/visualizer/audio';
import { Accent, FIGURES, LASTS, pageAccent, strikeOf, Strikes } from '../src/visualizer/accent';
import { Engine, RATE } from '../src/visualizer/lights/engine';
import { countSharp, MOST } from '../src/visualizer/lights/guard';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Decks } from '../src/visualizer/story/decks';
import { between, LINE_BEATS, linesOf } from '../src/visualizer/story/lines';
import { TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { heard } from './booth';
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { colours, given, mapped, partsOf, play, Sent, shows, TRACK } from './lights-player';

// ---- Which beats are lines ----

/** A made-up track: 120 BPM, its first bar line on beat `first`, its bands at another height from each beat of `turns` on, these chapters. */
function track(beats: number, first: number, turns: number[], chapters: Array<[Chapter, number]>, phrases: number[] = []): { a: TrackAnalysis; map: TrackMap } {
  const n = beats * 75, band = function (k: number): Uint8Array { return Uint8Array.from({ length: n }, function (_, i) { const at = turns.filter(function (t) { return t <= i / 75; }).length; return 60 + ((at * (k + 1)) % 2) * 90; }); };
  const grid = Array.from({ length: beats }, function (_, i) { return { ms: i * 500, bar: ((((i - first) % 4) + 4) % 4 + 1) as 1 | 2 | 3 | 4 }; });
  return {
    a: { id: 'x|y|1', title: 'x', artist: 'y', durationSec: beats / 2, bpm: 120, beats: grid, wave: { low: band(0), mid: band(1), high: band(2), perSecond: 150 },
      phrases: phrases.length ? { mood: 'high', endBeat: beats, items: phrases.map(function (beat) { return { beat, kind: 'Up', fill: false }; }) } : null, vocal: null },
    map: { id: 'x|y|1', source: 'computed', chapters: chapters.map(function (c, i) { return { chapter: c[0], fromBeat: c[1], toBeat: i + 1 < chapters.length ? chapters[i + 1][1] : beats, confidence: 1 }; }) },
  };
}

test('a line every 32 beats, on every edge of the map but a peak\'s: its lines are counted from the drop, not from sixteen beats after it', function () {
  const lines = linesOf(BASE, MAP), first = BASE.beats.findIndex(function (b) { return b.bar === 1; });
  assert.deepEqual(lines, Array.from({ length: lines.length }, function (_, i) { return first + 32 * i; }));
  assert.ok(lines[lines.length - 1] > BASE.beats.length - 36, 'to the end of the track');
  MAP.chapters.forEach(function (c) { assert.equal(lines.indexOf(c.fromBeat) >= 0, c.chapter !== 'peak', c.chapter + ' at ' + c.fromBeat); });
});

test('where two edges are no whole number of 32 beats apart, one step is another one, and it stands where the sound turns', function () {
  // A breakdown of 212 beats before its drop: 6 times 32 and 20. The sound turns every 32 beats, and once after 52
  for (const [turns, odd] of [[[64, 96, 148, 180, 212, 244], 148], [[64, 96, 128, 160, 212, 244], 212]] as Array<[number[], number]>) {
    const { a, map } = track(400, 0, [...turns, 276, 308, 340, 372], [['groove', 0], ['breakdown', 64], ['build', 228], ['drop', 276], ['peak', 292]]), lines = linesOf(a, map);
    assert.ok(lines.indexOf(64) >= 0 && lines.indexOf(276) >= 0, 'both edges are lines: ' + lines);
    assert.equal(lines.indexOf(228), -1, 'a build has no edge of its own');
    assert.ok(lines.indexOf(odd) >= 0, 'where the sound turns: ' + lines);
    lines.forEach(function (b, i) { if (i) assert.ok(b - lines[i - 1] === 32 || b === odd || lines[i - 1] === odd, 'only that step is another one: ' + lines); });
    assert.equal(lines.filter(function (b, i) { return i > 0 && b - lines[i - 1] !== 32; }).length, 1, String(lines));
  }
});

test('between two edges a whole number of 32 beats apart every line is 32 from the one before, whatever the sound and the phrases say in between', function () {
  // The sound turns, and rekordbox has a phrase begin, halfway between the lines all the way through: a drop at 32, an outro at 224
  const half = [48, 80, 112, 144, 176, 208], { a, map } = track(300, 0, half, [['intro', 0], ['drop', 32], ['peak', 48], ['outro', 224]], half);
  assert.deepEqual(linesOf(a, map), [0, 32, 64, 96, 128, 160, 192, 224, 256, 288]);
});

test('from edge to edge, however far they are apart: 32 all the way where that fits, else one odd step and no more; back from the first edge and on from the last there is none', function () {
  for (const chapter of ['breakdown', 'drop'] as const) for (let bars = 4; bars <= 40; bars++) for (const off of [2, 4, 6]) {
    // (the sound and the phrases call for lines `off` bars beside the right ones, from the track's first beat to its last)
    const from = 52, to = from + 4 * bars, beats = to + 100, wrong = Array.from({ length: Math.ceil(beats / 32) }, function (_, i) { return from % 32 + 4 * off + 32 * i; }).filter(function (b) { return b < beats; });
    const { a, map } = track(beats, 0, wrong, [['intro', 0], [chapter, from], ['outro', to]], wrong), lines = linesOf(a, map), said = chapter + ' of ' + bars + ' bars: ' + lines;
    assert.deepEqual(lines.filter(function (b) { return b <= from; }), [20, 52], said);
    assert.deepEqual(lines.filter(function (b) { return b >= to; }), [to, to + 32, to + 64, to + 96], said);
    const odd = lines.slice(1).map(function (b, i) { return b - lines[i]; }).filter(function (d) { return d !== LINE_BEATS; });
    assert.equal(odd.length, bars % 8 ? 1 : 0, said);
    odd.forEach(function (d) { assert.ok(d >= 16 && d <= 48, said); });
  }
});

test('an intro is counted back from its end: with a pickup, or a first bar that is none, its lines are the groove\'s all the same', function () {
  const { a, map } = track(300, 3, [], [['intro', 0], ['groove', 127], ['outro', 223]]), lines = linesOf(a, map);
  assert.deepEqual(lines, [31, 63, 95, 127, 159, 191, 223, 255, 287]);
});

test('rekordbox\'s phrases say where the odd step stands when the sound does not', function () {
  const { a, map } = track(300, 0, [], [['intro', 0], ['groove', 32], ['breakdown', 176]], [32, 64, 112, 144, 176]);
  assert.deepEqual(linesOf(a, map).filter(function (b) { return b <= 176; }), [0, 32, 64, 112, 144, 176]);
});

test('no waveform, no bar line, or chapters closer than two lines: it still answers', function () {
  const { a, map } = track(200, 0, [], [['groove', 0], ['breakdown', 8], ['groove', 40]]);
  assert.deepEqual(linesOf(Object.assign({}, a, { wave: null }), map), [8, 40, 72, 104, 136, 168]);
  assert.deepEqual(linesOf(Object.assign({}, a, { beats: a.beats.map(function (b) { return { ms: b.ms, bar: 2 as const }; }) }), map), []);
});

test('where the music is between two lines, also before the first and after the last', function () {
  const { a, map } = track(300, 3, [], [['intro', 0], ['groove', 127], ['outro', 223]]), lines = linesOf(a, map);
  const at = function (b: number) { return between(lines, map, b)!; };
  assert.deepEqual(at(127.5), { nth: 3, since: 0.5, left: 31.5, on: { chapter: 'groove', first: true }, next: { chapter: 'groove', first: false } });
  assert.deepEqual([at(190).left, at(190).next, at(200).next], [1, { chapter: 'groove', first: false }, { chapter: 'outro', first: true }]);
  assert.deepEqual([at(10).nth, at(10).since, at(10).left], [-1, 11, 21]);
  assert.deepEqual([at(330).nth, at(330).since, at(330).left], [9, 11, 21]);
  const fall = between([64], track(300, 0, [], [['groove', 0], ['build', 32], ['breakdown', 64], ['build', 128], ['drop', 160]]).map, 64.2)!;
  assert.deepEqual([fall.on, fall.next.built], [{ chapter: 'breakdown', first: true, built: true }, undefined]);
  assert.equal(between([], map, 5), null);
});

// ---- The strikes ----

interface Struck { beat: number; kind: string; figure: number; t: number }
/** Follows the page's strikes: one entry for each. */
function counted(): { hits: Struck[]; see: (a: Accent | null, beat: number, t: number) => void } {
  let was: Accent | null = null;
  const hits: Struck[] = [];
  return { hits, see: function (a, beat, t) { if (a && (!was || a.since < was.since)) hits.push({ beat: beat - a.since, kind: a.kind, figure: a.figure, t }); was = a; } };
}
/** The model of a player, the page's decks and the director, with the picture's strikes. */
function booth(from: number): { r: Rig; d: Cdj; hits: Struck[] } {
  const r = new Rig(), d = new Cdj(1), s = new Strikes(), c = counted();
  r.cdjs.push(d);
  d.load(named('played'), 0, ms(from), true);
  Object.assign(d, { onAir: true, master: true });
  r.each = function () { c.see(s.step(r.a.beatPos, r.page.between, r.director.cur.clock.story, r.a.intensity), d.ms / BEAT, r.t); };
  return { r, d, hits: c.hits };
}
const LINES = linesOf(BASE, MAP);
function chapterOf(beat: number): Chapter { return MAP.chapters.filter(function (c) { return c.fromBeat <= beat; }).pop()!.chapter; }

test('from the decks: a whole track, a strike on every line and never between; none where a drop strikes by itself; each chapter its own', function () {
  const { r, hits } = booth(1);
  r.run((LINES[LINES.length - 1] + 8) * BEAT / 1000);
  const want = LINES.filter(function (b) { return b > 1 && chapterOf(b) !== 'drop'; }), zero = ms(0) / BEAT;
  assert.ok(want.length >= 8 && want.length < LINES.length - 1, 'the track has lines, and drops: ' + want);
  assert.deepEqual(hits.map(function (h) { return Math.round(h.beat - zero); }), want);
  hits.forEach(function (h) {
    assert.ok(Math.abs(h.beat - zero - Math.round(h.beat - zero)) < 0.08, 'on the beat: ' + h.beat);
    const b = Math.round(h.beat - zero), c = chapterOf(b), first = MAP.chapters.some(function (x) { return x.fromBeat === b; });
    assert.equal(h.kind, c === 'build' ? 'lift' : c === 'breakdown' && !first ? 'soft' : h.kind === 'soft' && c === 'intro' ? 'soft' : 'crash', c + ' at ' + b);
  });
  const crashes = hits.map(function (h) { return h.figure; });
  assert.equal(new Set(crashes).size, FIGURES, 'every figure has its turn');
});

test('a loop over a line strikes once a bar at the most, a roll no more often; and let go it goes on with the next line', function () {
  for (const len of [0.25, 0.5, 1, 2, 4]) {
    const line = LINES[2], { r, d, hits } = booth(line - 6), at = ms(line);
    r.run(2);
    d.loop = [at - len * BEAT / 2, at + len * BEAT / 2];
    r.run(8);
    hits.forEach(function (h, i) { if (i) assert.ok(h.t - hits[i - 1].t > 3.7 * BEAT / 1000, 'loop of ' + len + ': ' + (h.t - hits[i - 1].t).toFixed(2) + ' s apart'); });
    assert.ok(hits.length >= 1, 'loop of ' + len);
    d.loop = null;
    const n = hits.length;
    r.run((32 * BEAT) / 1000 + 1);
    assert.ok(hits.length > n && Math.abs(hits[hits.length - 1].beat - ms(LINES[3]) / BEAT) < 0.1, 'loop of ' + len + ', the next line');
  }
});

test('a cue onto a line strikes, a cue between two lines does not; a deck that stands still on one strikes nothing', function () {
  const { r, d, hits } = booth(LINES[1] + 4);
  r.run(2);
  assert.equal(hits.length, 0);
  d.ms = ms(LINES[2]);
  r.run(1);
  assert.equal(hits.length, 1, 'onto the line');
  d.ms = ms(LINES[2] + 12);
  r.run(3);
  assert.equal(hits.length, 1, 'between two');
  d.playing = false;
  r.run(0.5); // (its status says so five times a second)
  d.ms = ms(LINES[3]);
  r.run(3);
  assert.equal(hits.length, 1, 'standing on one');
});

/** The microphone's frame at beat `b` of its clock, whose count began at `origin`. */
function ear(b: number, origin: number, more: Partial<AudioFrame> = {}): AudioFrame {
  const k = Math.floor(b);
  return Object.assign(heard(b / 2, 1 / 60, b), { beatIndex: k - origin, beatInBar: (((k - origin) % 4) + 4) % 4, micState: 'live' as const, hasSignal: true, intensity: 1 }, more);
}
const SHOW = { cur: { scene: { name: 'x' } }, scenes: [], keyed: false, handOver: function () { /* */ } };

test('a deck stopped just after a line: what is in the air runs out at the music\'s pace, on the screen and in the lamps', function () {
  const { r, d } = booth(LINES[2] - 2), s = new Strikes(), e = new Engine(defaultRig());
  let seen: Accent | null = null, light = 0;
  r.each = function () {
    const story = r.director.cur.clock.story;
    seen = s.step(r.a.beatPos, r.page.between, story, r.a.intensity, 0, r.a.dt * r.a.bpm / 60);
    e.step(r.t, r.a.dt, { story, beatPos: r.a.beatPos, bar: r.a.beatInBar + r.a.beatPhase, bpm: r.a.bpm, energy: r.a.intensity, colors: colours(1), between: r.page.between });
    light = given(e, shows(e, e.frame));
  };
  r.run(2.6 * BEAT / 1000);
  assert.ok(seen && (seen as Accent).kind === 'crash' && light > 0.6, 'it is struck: ' + light);
  d.playing = false;
  const beat = r.a.beatPos;
  r.run(1.6);
  assert.ok(r.a.beatPos - beat < 1.3, 'the page\'s beat stands still meanwhile: ' + (r.a.beatPos - beat));
  assert.ok(!seen || (seen as Accent).since > 3, 'the picture');
  assert.ok(light < 0.45, 'the lamps: ' + light);
});

test('by ear: on every 32nd beat of its own count, from the drop on from there, and in a silent room on none', function () {
  const run = function (more: Partial<AudioFrame>): number[] {
    const decks = new Decks(function () { return 0; }), s = new Strikes(), c = counted();
    for (let b = 5; b < 200; b += 1 / 30) {
      const dropped = b >= 86, a = ear(b, dropped ? 86 : 0, more);
      decks.step(a, SHOW);
      const chapter: Chapter = b < 70 ? 'groove' : !dropped ? 'breakdown' : b < 102 ? 'drop' : 'peak';
      c.see(s.step(a.beatPos, decks.between, Object.assign({}, STORY_AT_REST, { chapter, beatsIn: chapter === 'drop' ? b - 86 : 40, drops: dropped ? 1 : 0 }), a.intensity), b, b / 2);
    }
    return c.hits.map(function (h) { return Math.round(h.beat); });
  };
  assert.deepEqual(run({}), [32, 64, 86 + 32, 86 + 64, 86 + 96]);
  assert.deepEqual(run({ hasSignal: false }), []);
});

test('a drop ends what is still in the air of the line before it, and is never struck twice', function () {
  const s = new Strikes(), line = function (since: number) { return { nth: 1, since, left: 32 - since, on: { chapter: null, first: false }, next: { chapter: null, first: false } }; };
  const say = function (chapter: Chapter, beatsIn: number): Story { return Object.assign({}, STORY_AT_REST, { chapter, beatsIn, drops: 1 }) as Story; };
  assert.ok(s.step(100, line(0), say('breakdown', 20), 0.2));
  assert.ok(s.step(101.5, line(1.5), say('breakdown', 21.5), 0.2));
  assert.equal(s.step(102, line(0), say('drop', 0), 1), null, 'the ear hears the drop two beats after a line');
  assert.equal(s.step(102.2, line(0.2), say('drop', 0.2), 1), null);
  assert.equal(strikeOf({ chapter: 'drop', first: true }, say('build', 60), 0.2), null, 'the decks\' line is the drop\'s before the story has turned');
});

test('what each chapter is struck with, on its first beat and later, by the decks\' word and by the story\'s', function () {
  const rows: Array<[Chapter, boolean, number, string]> = [
    ['intro', false, 1, 'crash'], ['intro', false, 0.2, 'soft'], ['groove', true, 1, 'crash'], ['groove', false, 1, 'crash'], ['breakdown', true, 0.9, 'crash'], ['breakdown', false, 0.2, 'soft'],
    ['build', true, 0.2, 'lift'], ['build', false, 0.2, 'lift'], ['peak', false, 1, 'crash'], ['outro', true, 1, 'crash'], ['outro', false, 1, 'crash'],
  ];
  const s = { p: 0.5, drops: 2 }, much = function (c: Chapter): number { return strikeOf({ chapter: c, first: false }, { chapter: c, p: 0.5, drops: 2 }, 1)!.much; };
  for (const [chapter, first, energy, kind] of rows) {
    assert.equal(strikeOf({ chapter, first }, Object.assign({ chapter: 'groove' as Chapter }, s), energy)!.kind, kind, chapter + ' by the decks: the story turns a moment later');
    assert.equal(strikeOf({ chapter: null, first: false }, Object.assign({ chapter }, s), energy)!.kind, chapter === 'breakdown' ? 'soft' : kind, chapter + ' by ear');
  }
  assert.equal(strikeOf({ chapter: 'breakdown', first: true, built: true }, { chapter: 'build', p: 1, drops: 0 }, 1), null, 'a build that falls into a breakdown: nothing hits');
  assert.ok(much('peak') > much('groove') && much('groove') > much('outro'), 'the peak is the strongest');
});

test('told ahead, for the lamps: struck as long before the line as their light takes, on the same line, once', function () {
  const s = new Strikes(), at: number[] = [], ahead = 0.14;
  let was: Accent | null = null;
  for (let b = 20; b < 100; b += 0.0583) {
    const since = b % LINE_BEATS, a = s.step(b, { nth: Math.floor(b / LINE_BEATS), since, left: LINE_BEATS - since, on: { chapter: 'groove', first: false }, next: { chapter: 'groove', first: false } }, Object.assign({}, STORY_AT_REST, { chapter: 'groove' as Chapter }), 1, ahead);
    if (a && (!was || a.since < was.since)) at.push(b);
    was = a;
  }
  assert.equal(at.length, 3);
  at.forEach(function (b, i) { const early = 32 * (i + 1) - b; assert.ok(early > ahead - 0.06 && early <= ahead + 1e-9, 'struck ' + early.toFixed(3) + ' of a beat before'); });
});

// ---- What the page does with it ----

test('the page\'s part of it is one change: up at once (a soft one in two beats), then only down, and nothing is left at its end', function () {
  for (const kind of ['crash', 'soft', 'lift'] as const) {
    const look = function (since: number) { return pageAccent({ kind, much: 1, figure: 0, since }); };
    let turns = 0, up = true;
    for (let s = 0; s < LASTS[kind] - 0.02; s += 0.02) {
      const a = look(s), b = look(s + 0.02);
      assert.ok(a.zoom >= 1 && a.glow >= 1 && a.split >= 0 && a.bend >= 0, 'no corner is uncovered');
      if ((b.glow > a.glow + 1e-9) !== up) { up = !up; turns++; }
    }
    assert.ok(turns <= 2, kind + ' turns ' + turns + ' times');
    const end = look(LASTS[kind] - 1e-6);
    assert.ok(end.glow < 1.001 && end.zoom < 1.0005 && end.split < 1e-4 && end.bend < 1e-4, kind + ' ends with a step');
  }
  assert.ok(pageAccent({ kind: 'crash', much: 1, figure: 0, since: 0 }).zoom > 1.03, 'a crash jolts');
  assert.equal(pageAccent({ kind: 'soft', much: 1, figure: 0, since: 2 }).zoom, 1, 'a soft one does not');
  assert.deepEqual(pageAccent(null), { glow: 1, zoom: 1, split: 0, front: 0, bend: 0 });
});

// ---- The lamps ----

for (const [what, zones] of [['the stage alone', []], ['with a ceiling', mapped()]] as const) test('the lamps are struck on the lines, ' + what + ': in a groove and a peak with the beat and brighter than any beat before it, in a breakdown with nothing sharp', function () {
  const e = new Engine(defaultRig(), zones.slice()), sent = play(e, { palette: 1 }), light = function (from: number, to: number, roof = false): number { return Math.max(...sent.filter(function (s) { return s.beat >= from && s.beat < to; }).map(function (s) { return given(e, s.light, roof); })); };
  const begins = TRACK.map(function (_, i) { return TRACK.slice(0, i).reduce(function (n, p) { return n + p[1]; }, 0); }), of = function (c: Chapter): number { return begins[TRACK.findIndex(function (p) { return p[0] === c; })]; };
  const lines: Array<[string, number]> = [['the groove\'s second', of('groove') + 32], ['the peak\'s first', of('peak') + 16]];
  for (const [name, line] of lines) for (const roof of zones.length ? [false, true] : [false]) {
    const hit = light(line - 0.05, line + 0.35, roof), usual = light(line - 9, line - 1.2, roof);
    assert.ok(hit > (roof ? 0.5 : 0.62) && hit > 1.3 * usual, name + (roof ? ', the ceiling' : '') + ': ' + hit.toFixed(2) + ' against ' + usual.toFixed(2));
  }
  const calm = of('breakdown'), soft = sent.filter(function (s) { return s.beat > calm + 8 && s.beat < calm + 31; });
  assert.equal(countSharp(soft, e.plot.shares).all, 0, 'a breakdown is calm');
});

test('a crash does not light a head that is still on its way: it stays as much dimmer than one that has arrived as it is without the crash', function () {
  // Two rooms on the same line. A scene sends the heads to the DJ: in the one long before, in the other a moment before the line
  const way = function (f: Fixture, rig: RigFile, v: Values): { pan: number; tilt: number } { const l = lightOf(f, rig.profiles[f.profile], v); return { pan: l.pan!, tilt: l.tilt! }; };
  for (const [what, line] of [['a groove', 16 + 32], ['a breakdown\'s first beat', 16 + 36], ['a peak', 116 + 16]] as Array<[string, number]>) {
    const room = function (from: number): { e: Engine; sent: Sent[] } { const e = new Engine(defaultRig()); return { e, sent: play(e, { from: line - 12, to: line + 2, each: function (beat, said) { if (beat >= from) said.look(0, 0.2, 0); } }) }; };
    const there = room(0), late = room(line - 0.3), rig = there.e.plot.rig;
    let seen = 0, brightest = 0;
    there.sent.forEach(function (a, k) {
      const b = late.sent[k], va: Values = {}, vb: Values = {};
      if (a.beat < line) return;
      a.bytes.forEach(function (x, i) { va[i + 1] = x; vb[i + 1] = b.bytes[i]; });
      there.e.plot.cells.forEach(function (c, i) {
        if (c.kind !== 'head') return;
        const f = rig.fixtures[c.fixture], to = way(f, rig, va), now = way(f, rig, vb), off = Math.max(Math.abs(to.pan - now.pan) * Math.abs(Math.sin(now.tilt * Math.PI / 180)), Math.abs(to.tilt - now.tilt));
        const of = function (s: Sent): number { return Math.max(s.light[3 * i], s.light[3 * i + 1], s.light[3 * i + 2]); };
        brightest = Math.max(brightest, of(a));
        if (off < 40) return; // (from 37 degrees on it is dimmed to 0.4; a lamp cannot show more than all it has)
        seen++;
        assert.ok(of(b) <= 0.5 * of(a), what + ', ' + (a.beat - line).toFixed(2) + ' beats after the line, ' + f.id + ' ' + off.toFixed(0) + ' degrees off: ' + of(b).toFixed(2) + ' against ' + of(a).toFixed(2));
      });
    });
    assert.ok(seen > 10 && brightest > 0.6, what + ': ' + seen + ' moments of a head on its way, ' + brightest.toFixed(2));
  }
});

test('the hold key on a line keeps the look, not the accent: the room does not stand at its brightest', function () {
  const groove = 16, line = groove + 32;
  for (const at of [line - 0.05, line + 0.5, line + 2]) {
    const e = new Engine(defaultRig());
    let held = false;
    const sent = play(e, { to: line + 12, each: function (beat) { if (!held && beat >= at) { held = true; e.key('hold'); } } }), light = function (from: number, to: number): number { return Math.max(...sent.filter(function (s) { return s.beat >= from && s.beat < to; }).map(function (s) { return given(e, s.light); })); };
    assert.ok(light(at + 2, line + 12) < 1.2 * light(line - 16, line - 1), 'held at ' + (at - line) + ': ' + light(at + 2, line + 12).toFixed(2));
  }
});

test('an accent never becomes a fourth sharp change: over every line, with a hand hammering the flash key, at any speed', function () {
  for (const bpm of [120, 140, 170]) for (const every of [0.11, 0.17, 0.26]) {
    const e = new Engine(defaultRig(), mapped());
    let down = false;
    const sent = play(e, { bpm, each: function (beat) { const near = ((beat % 32) + 32) % 32, on = (near > 28 || near < 4) && Math.floor(beat * 60 / bpm / every) % 2 === 0; if (on !== down) { e.key(on ? 'flash' : 'flash-end'); down = on; } } });
    assert.ok(sent.length > 100 * RATE / 4);
    for (const share of [[e.plot.shares[0]], [e.plot.shares[1]], ...partsOf(e).slice(0, 8).map(function (p) { return [p]; })]) assert.ok(countSharp(sent, share).most <= MOST, bpm + ' beats a minute, a tap every ' + every + ' s');
  }
});
