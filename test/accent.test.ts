// The accent on the line (src/visualizer/accent.ts, story/lines.ts): every 32 beats, where the music changes, the picture and the lamps are struck
// once. Which beats those are, on made-up tracks; that a strike comes on every one of them and never between, from the decks (test/cdj.ts plays
// them) and by ear; none beside a drop's own; and what the page and the lamps make of it, under the flash limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lightOf, Values } from '../src/rig/dmx';
import { defaultRig, Fixture, Rig as RigFile } from '../src/rig/rig';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AudioFrame } from '../src/visualizer/audio';
import { Accent, FIGURES, LASTS, pageAccent, Shares, strikeOf, Strikes } from '../src/visualizer/accent';
import { Engine, RATE } from '../src/visualizer/lights/engine';
import { countSharp, MOST } from '../src/visualizer/lights/guard';
import { aim, Vec } from '../src/visualizer/lights/plot';
import { Director } from '../src/visualizer/director';
import { Scene } from '../src/visualizer/scene';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Decks } from '../src/visualizer/story/decks';
import { between, LINE_BEATS, linesOf } from '../src/visualizer/story/lines';
import { TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { heard } from './booth';
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { colours, given, mapped, Part, partsOf, play, Sent, shows, TRACK } from './lights-player';
import { SCENES } from './scenes';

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

/** The rule itself, beat by beat: a line is every 32nd beat from the last drop, or from where a groove began; before the first of those, back from it. */
function ruled(starts: number[], beats: number): number[] {
  return Array.from({ length: beats }, function (_, b) { return b; }).filter(function (b) { const from = starts.filter(function (x) { return x <= b; }).pop(); return (((b - (from === undefined ? starts[0] : from)) % 32) + 32) % 32 === 0; });
}
const HALF = Array.from({ length: 40 }, function (_, i) { return 16 + 32 * i; });

for (const [what, chapters, beats, starts, want] of [
  // (the read of #251: the lines came at 48, 80, 112)
  ['from a drop at 32 on it is 64, 96, 128, and on through the outro', [['intro', 0], ['drop', 32], ['peak', 48], ['outro', 224]], 300, [32], [0, 32, 64, 96, 128, 160, 192, 224, 256, 288]],
  ['a peak has none of its own, a breakdown and a build go on in the count of the groove, and the next drop begins it anew', [['intro', 0], ['groove', 32], ['breakdown', 80], ['build', 128], ['drop', 160], ['peak', 176], ['outro', 240]], 280, [32, 160], [0, 32, 64, 96, 128, 160, 192, 224, 256]],
  ['a breakdown with eight beats more than one thinks: the drop puts the count right', [['intro', 0], ['groove', 32], ['breakdown', 96], ['build', 168], ['drop', 200], ['peak', 216]], 280, [32, 200], [0, 32, 64, 96, 128, 160, 192, 200, 232, 264]],
  ['the second drop begins it anew too', [['intro', 0], ['groove', 32], ['build', 64], ['drop', 96], ['peak', 112], ['breakdown', 160], ['build', 176], ['drop', 212], ['peak', 228]], 280, [32, 96, 212], [0, 32, 64, 96, 128, 160, 192, 212, 244, 276]],
  ['an intro is counted back from the groove, whatever its own length and with a pickup', [['intro', 0], ['groove', 127], ['outro', 223]], 300, [127], [31, 63, 95, 127, 159, 191, 223, 255, 287]],
  ['without a groove before it a first breakdown is counted back from the drop', [['intro', 0], ['breakdown', 20], ['build', 60], ['drop', 84], ['peak', 100]], 160, [84], [20, 52, 84, 116, 148]],
  ['a groove after a groove begins it anew', [['intro', 0], ['groove', 16], ['breakdown', 80], ['groove', 124]], 200, [16, 124], [16, 48, 80, 112, 124, 156, 188]],
  ['a track that begins with its groove: from its first bar line, not from the pickup', [['groove', 0], ['outro', 99]], 140, [3], [3, 35, 67, 99, 131]],
  ['no groove and no drop at all: from its first bar line', [['intro', 0], ['breakdown', 40]], 100, [3], [3, 35, 67, 99]],
] as Array<[string, Array<[Chapter, number]>, number, number[], number[]]>) test('every 32 beats from the last drop, or from where a groove begins: ' + what, function () {
  const first = starts[0] % 4, { a, map } = track(beats, first, HALF, chapters, HALF), lines = linesOf(a, map);
  assert.deepEqual(lines, want);
  assert.deepEqual(lines, ruled(starts, beats), 'by the rule, beat by beat');
  assert.deepEqual(linesOf(Object.assign({}, a, { wave: null, phrases: null }), map), lines, 'neither the sound nor rekordbox\'s phrases move one');
});

test('the made-up track of the players\' model: its lines are its drops\' and its first groove\'s', function () {
  const starts = MAP.chapters.filter(function (c) { return c.chapter === 'groove' || c.chapter === 'drop'; }).map(function (c) { return c.fromBeat; });
  assert.ok(starts.length >= 2);
  assert.deepEqual(linesOf(BASE, MAP), ruled(starts, BASE.beats.length));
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
    const look = function (since: number) { return pageAccent({ kind, much: 1, figure: 0, since, n: 1 }); };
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
  assert.ok(pageAccent({ kind: 'crash', much: 1, figure: 0, since: 0, n: 1 }).zoom > 1.03, 'a crash jolts');
  assert.equal(pageAccent({ kind: 'soft', much: 1, figure: 0, since: 2, n: 1 }).zoom, 1, 'a soft one does not');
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
  // Two rooms on the same line. A scene sends the heads to the DJ's feet: in the one long before, in the other a moment before the line
  for (const [what, line] of [['a groove', 48], ['a peak', 132]] as Array<[string, number]>) {
    const room = function (from: number): { e: Engine; sent: Sent[] } { const e = new Engine(defaultRig()); return { e, sent: play(e, { from: line - 12, to: line + 2, each: function (beat, said) { if (beat >= from) said.look(0, 0, 0); } }) }; };
    const there = room(0), late = room(line - 0.3), rig = there.e.plot.rig, point: Vec = [rig.booth.x, 0, rig.booth.z];
    let seen = 0, brightest = 0;
    there.sent.forEach(function (a, k) {
      const b = late.sent[k], v: Values = {};
      if (a.beat < line) return;
      b.bytes.forEach(function (x, i) { v[i + 1] = x; });
      there.e.plot.cells.forEach(function (c, i) {
        if (c.kind !== 'head') return;
        const f = rig.fixtures[c.fixture], l = lightOf(f, rig.profiles[f.profile], v), now = { pan: l.pan!, tilt: l.tilt! }, to = aim(rig, c, point, now);
        const off = Math.max(Math.abs(to.pan - now.pan) * Math.abs(Math.sin(now.tilt * Math.PI / 180)), Math.abs(to.tilt - now.tilt)), of = function (s: Sent): number { return Math.max(s.light[3 * i], s.light[3 * i + 1], s.light[3 * i + 2]); };
        brightest = Math.max(brightest, of(a));
        if (off < 40) return; // (from 37 degrees on it is dimmed to 0.4)
        seen++;
        assert.ok(of(b) <= 0.45 * of(a), what + ', ' + (a.beat - line).toFixed(2) + ' beats after the line, ' + f.id + ' ' + off.toFixed(0) + ' degrees off: ' + of(b).toFixed(2) + ' against ' + of(a).toFixed(2));
      });
    });
    assert.ok(seen > 10 && brightest > 0.6, what + ': ' + seen + ' moments of a head on its way, ' + brightest.toFixed(2));
  }
});

test('a line a bar before the drop (the breakdown was four beats longer than a count of 32): it is a lift, the dark before the drop holds, and nothing is a fourth sharp change', function () {
  const parts: Part[] = [['intro', 16], ['groove', 32], ['breakdown', 32], ['build', 36], ['drop', 16], ['peak', 24]], drop = 116;
  for (const bpm of [120, 140, 170]) {
    const e = new Engine(defaultRig(), mapped()), sent = play(e, { track: parts, bpm, from: 60 }), light = function (from: number, to: number): number[] { return sent.filter(function (s) { return s.beat >= from && s.beat < to; }).map(function (s) { return given(e, s.light); }); };
    assert.ok(Math.max(...light(drop - 1, drop - 0.3)) < 0.02, 'dark before the drop: ' + Math.max(...light(drop - 1, drop - 0.3)));
    assert.ok(Math.max(...light(drop, drop + 0.4)) > 0.9, 'and then the hit');
    for (const share of e.plot.shares) assert.ok(countSharp(sent, [share]).most <= MOST, bpm + ' beats a minute');
  }
  const s = new Strikes(), at = function (beat: number, chapter: Chapter): Accent | null { return s.step(beat, { nth: 3, since: beat < drop ? beat - 112 : beat - drop, left: beat < drop ? drop - beat : 32, on: { chapter: beat < drop ? 'build' : 'drop', first: beat >= drop }, next: { chapter: 'drop', first: true } }, Object.assign({}, STORY_AT_REST, { chapter, beatsIn: chapter === 'drop' ? beat - drop : 32 }), 0.2); };
  assert.deepEqual([at(112.1, 'build')!.kind, at(115.9, 'build')!.kind, at(116, 'build'), at(116.1, 'drop')], ['lift', 'lift', null, null], 'and on the screen the drop ends it');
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

// ---- Who draws it ----

/** The shows that draw the line's accent themselves (OwnStory.accent). */
const THEIR_OWN = ['Rain Window'];
const isOwn = function (s: { name: string }): boolean { return THEIR_OWN.includes(s.name); };
const RAIN = SCENES[SCENES.length - 1], OTHERS = SCENES.filter(function (s) { return !isOwn(s); });
/** What the page does with the accent once the director has moved, before it draws (main.ts): it gives back the page's share. */
function sharing(): (a: Accent | null, d: Director) => Accent | null {
  const s = new Shares();
  return function (a, d) { return s.take(a, d.shown(), d.cur, d.prev); };
}
/** A show as the director sees it: its name, its exits and entrances, and what it says of its drops and its accents. */
function told(s: Scene): Scene {
  return { name: s.name, kind: 'both', scene: null as never, camera: null as never, bloom: 1, moves: s.moves, story: s.story, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
/** A director with these shows, the first of them on the screen. */
function stage(shows: Scene[]): Director {
  const d = new Director(shows.map(told), 0, 5);
  d.open = false; d.handOver(shows[0].name, heard(0, 1 / 30, 0)); d.open = true;
  assert.equal(d.cur.scene.name, shows[0].name);
  return d;
}

test('every show gets the page\'s accent on every line, the same as ever, but one that says it draws its own: over that one the page draws none of it, and hands it the accent', function () {
  assert.deepEqual(SCENES.filter(function (s) { return s.story && s.story.accent; }).map(function (s) { return s.name; }), THEIR_OWN);
  const kinds: Array<Accent | null> = [null, { kind: 'crash', much: 0.8, figure: 0, since: 0, n: 1 }, { kind: 'crash', much: 1, figure: 2, since: 0.1, n: 1 }, { kind: 'soft', much: 1, figure: 1, since: 0.2, n: 1 }, { kind: 'lift', much: 0.9, figure: 0, since: 0, n: 1 }];
  for (const scene of SCENES) for (const a of kinds) {
    const d = stage([scene]), page = sharing()(a, d), own = isOwn(scene), what = scene.name + ', ' + (a ? a.kind : 'no accent');
    assert.equal(page, own ? null : a, what + ': the page draws');
    assert.deepEqual(pageAccent(page), pageAccent(own ? null : a), what + ': the jolt, the split, the bloom');
    assert.equal(d.cur.frame.accent, own ? a : null, what + ': in its Frame');
  }
});

/** One accent as it was drawn: the beat of its line, by whom, and on how many frames. */
interface Drawn { line: number; by: string; frames: number }
/** Its own exit has begun to go dark (Rain Window's: from beat 4.8 of its eight on): it cannot show one that begins now. */
const closed = function (s: Director['cur']): boolean { return s.frame.own && s.frame.exit > 0.6; };
interface Watch { all: Drawn[]; wrong: string[]; see: (a: Accent | null, page: Accent | null, d: Director, beat: number) => void }
/**
 * Looks at every frame as the page draws it: who draws the accent on it, and who should. The rule: the show with the larger share of the picture as the line falls (at
 * the half the one that comes) has it, by the page or by itself, and has it to its end, or until it has left the screen itself; nobody else has any of it. One whose own
 * exit has already taken its picture into the dark does not get it: the page does.
 */
function watch(what: string): Watch {
  const all: Drawn[] = [], wrong: string[] = [];
  let was: Accent | null = null, has: Director['cur'] | null = null;
  return { all, wrong, see: function (a, page, d, beat) {
    const share = function (s: Director['cur'] | null): number { return s === d.cur ? d.mix : s && s === d.prev ? 1 - d.mix : 0; }, slots = [d.cur].concat(d.prev || []);
    if (a && (!was || a.since < was.since)) {
      const on = d.prev && share(d.prev) > 0.5 ? d.prev : d.cur;
      has = isOwn(on.scene) && !closed(on) ? on : null;
      all.push({ line: beat - a.since, by: has ? has.scene.name : 'the page', frames: 0 });
    }
    was = a;
    const x = all[all.length - 1], here = what + ', ' + (a ? 'the ' + a.kind + ' ' + a.since.toFixed(2) + ' beats old, the new show at ' + d.mix.toFixed(2) : 'no accent') + ': ';
    const by = slots.filter(function (s) { return !!s.frame.accent && share(s) > 0; }).map(function (s) { return s.scene.name; }).concat(page ? ['the page'] : []);
    const want = !a ? [] : !has ? ['the page'] : share(has) > 0 ? [has.scene.name] : [];
    if (by.join() !== want.join()) wrong.push(here + 'drawn by ' + (by.join(' and ') || 'nobody') + ', not by ' + (want.join() || 'nobody'));
    if (page && page !== a) wrong.push(here + 'the page has another one than the line\'s');
    slots.forEach(function (s) { if (s.frame.accent && (s.frame.accent !== a || !isOwn(s.scene))) wrong.push(here + s.scene.name + ' is handed what is not its own'); });
    if (a && by.length === 1) x.frames++;
  } };
}

/** `from` hands over to `to` on beat 40, with a line `at` beats into it, in this kind of chapter; `back`: after so many beats it is called off. */
function handedOver(from: Scene, to: Scene, at: number, chapter: Chapter, back = 0): { all: Drawn[]; wrong: string[]; beats: number } {
  const d = stage([from, to]), s = new Strikes(), share = sharing(), on = { chapter, first: false }, story = Object.assign({}, STORY_AT_REST, { chapter });
  const w = watch(from.name + ' to ' + to.name + ', the line ' + at + ' beats in' + (back ? ', called off after ' + back : ''));
  let beats = 0;
  for (let i = 0, b = 34; b < 54 + at; b = 34 + ++i / 15) {
    const a = heard(b / 2, 1 / 30, b), was = b - 1 / 15, since = b - 40 - at;
    if (was < 40 && b >= 40) { d.handOver(to.name, a); beats = d.change!.plan.beats; }
    if (back && was < 40 + back && b >= 40 + back) d.handOver(from.name, a);
    d.update(a);
    const x = s.step(b, since < 0 ? null : { nth: 1, since, left: 32 - since, on, next: on }, story, 1, 0, 1 / 15);
    w.see(x, share(x, d), d, b);
  }
  return { all: w.all, wrong: w.wrong, beats };
}

test('a hand-over into a show that draws its own accents, and out of it, from and to every other show, with a line on any of its beats or just before it: at every moment it is drawn once, by the show that is on the screen as it falls, to its end', function () {
  const wrong: string[] = [], by: { [who: string]: number } = {};
  let n = 0;
  for (const other of OTHERS) for (const [from, to] of [[other, RAIN], [RAIN, other]]) for (let at = -4, beats = 1; at < beats; at++, n++) {
    const r = handedOver(from, to, at, n % 2 ? 'breakdown' : 'groove'), x = r.all[0], who = x && x.by + (from === RAIN ? ', out' : ', in');
    beats = r.beats;
    wrong.push(...r.wrong.slice(0, 1));
    if (r.all.length !== 1 || !(x.frames > 3)) wrong.push(from.name + ' to ' + to.name + ', the line ' + at + ' beats in: ' + r.all.length + ' accents, drawn on ' + (x ? x.frames : 0) + ' frames');
    if (who) by[who] = (by[who] || 0) + 1;
  }
  assert.deepEqual(wrong.slice(0, 8), [], wrong.length + ' wrong in ' + n + ' hand-overs');
  assert.ok(n > 700 && by['the page, in'] > 150 && by['Rain Window, in'] > 100 && by['Rain Window, out'] > 150 && by['the page, out'] > 250, n + ' hand-overs: ' + JSON.stringify(by));
});

test('a hand-over that is called off, into and out of a show that draws its own accents: the same', function () {
  const wrong: string[] = [];
  for (const other of [OTHERS[0], OTHERS[2], OTHERS[7]]) for (const [from, to] of [[other, RAIN], [RAIN, other]]) for (const back of [3, 7.5, 8.6, 9.6, 13]) for (let at = -2; at < 18; at++) {
    const r = handedOver(from, to, at, at % 2 ? 'breakdown' : 'groove', back);
    wrong.push(...r.wrong.slice(0, 1));
    if (r.all.length !== 1 || !(r.all[0].frames > 3)) wrong.push(from.name + ' to ' + to.name + ', called off after ' + back + ', the line ' + at + ' beats in: ' + r.all.length + ' accents');
  }
  assert.deepEqual(wrong.slice(0, 8), [], wrong.length + ' wrong');
});

test('all the other shows among themselves: the page draws every accent whole, whatever hand-over is under way, and none of them is handed any', function () {
  OTHERS.forEach(function (from, i) {
    for (const at of [0, 4, 7, 8, 9, 10, 14]) {
      const to = OTHERS[(i + 1 + at) % OTHERS.length], r = handedOver(from, to, at, at % 2 ? 'breakdown' : 'groove');
      assert.deepEqual(r.wrong, []);
      assert.deepEqual(r.all.map(function (x) { return x.by; }), ['the page']);
      assert.ok(r.all[0].frames > 85, from.name + ' to ' + to.name + ': ' + r.all[0].frames + ' frames');
    }
  });
});

/**
 * As he mixes: two players and a mixer (test/cdj.ts), the old track on deck 1, the new one on deck 2, which stands on beat 64 of its track as the lead passes. By the
 * faders the old one goes down some bars before; by the bass swap both stay up and the LOW knobs change places. `at`: the new track's line lies so many beats on.
 */
function mixed(from: string, to: string, how: 'faders' | 'bass', at: number): { all: Drawn[]; wrong: string[]; passed: number[]; beats: number } {
  const r = new Rig({ 'old|nobody|167': from, 'new|nobody|167': to }, SCENES.map(function (s) { return s.name; })), s = new Strikes(), share = sharing(), w = watch(from + ' to ' + to + ', by the ' + how + ', the line ' + at + ' beats in');
  r.director.scenes.forEach(function (x, i) { Object.assign(x, { moves: SCENES[i].moves, story: SCENES[i].story }); });
  const one = new Cdj(1), two = new Cdj(2), passed: number[] = [], on2 = function (): number { return (two.ms - ms(0)) / BEAT; };
  r.cdjs.push(one, two);
  one.load(named('old'), 0, ms(312), true); two.load(named('new'), 0, ms(40), true);   // (the old one in its peak, its lines 16 beats from the new one's)
  Object.assign(one, { onAir: true, master: true });
  if (how === 'bass') { r.page.turned(1, 64); r.page.turned(2, 0); }
  let was: Director['cur'] | null = null, beats = 0;
  r.each = function () {
    const d = r.director, m = r.page.between;
    if (was && d.cur !== was) { passed.push(on2()); beats = d.change!.plan.beats; }
    if (r.t > 1) was = d.cur;                              // (the first of them has come on)
    // (a track's lines stand on its bar lines, and so does the lead: to have one on any beat the new one's are all moved by as much)
    const since = m ? (m.since - (r.lead && r.lead.analysis.title === 'new' ? at : 0) + 32) % 32 : 0, x = s.step(r.a.beatPos, m && Object.assign({}, m, { since, left: 32 - since }), d.cur.clock.story, r.a.intensity, 0, r.a.dt * r.a.bpm / 60), page = share(x, d);
    if (on2() > 62.5) w.see(x, page, d, on2());
  };
  const until = function (beat: number): void { r.run((beat - on2()) * BEAT / 1000); };
  until(44);
  two.onAir = true;
  until(how === 'faders' ? 54 : 62.5);
  if (how === 'faders') one.onAir = false; else { r.page.turned(2, 64); r.page.turned(1, 0); }
  until(64 + at + 12);
  return { all: w.all, wrong: w.wrong, passed, beats };
}

test('from the decks, by the faders and by the bass swap, into Rain Window and out of it: a line on the hand-over\'s first beat, in its middle, where the pictures mix, and on its last beat is drawn once', function () {
  const wrong: string[] = [];
  for (const how of ['faders', 'bass'] as const) for (const [from, to] of [['Chamber', 'Rain Window'], ['Rain Window', 'Chamber']]) for (const at of [0, 4, 5, 7, 8, 9, 10, 12, 15]) {
    const r = mixed(from, to, how, at), what = from + ' to ' + to + ', by the ' + how + ', the line ' + at + ' beats in: ', x = r.all[r.all.length - 1];
    assert.ok(r.passed.length === 1 && Math.abs(r.passed[0] - 64) < 0.6 && r.beats === 16, what + 'the lead passes at ' + r.passed + ', for ' + r.beats + ' beats');
    assert.ok(x && Math.abs(x.line - 64 - at) < 0.2, what + 'the line is at ' + (x && x.line));
    wrong.push(...r.wrong.slice(0, 1));
    const on = at < 9 ? from : to, who = on === 'Rain Window' && (to === on || at < 5) ? on : 'the page'; // (8 beats of the old one's exit, Rain Window's going dark from 4.8 on; two in which the pictures mix, 6 of the new one's entrance)
    if (r.all.length !== 1 || (at !== 9 && x.by !== who) || !(x.frames > 3)) wrong.push(what + r.all.length + ' accents, by ' + x.by + ' on ' + x.frames + ' frames');
  }
  assert.deepEqual(wrong.slice(0, 8), [], wrong.length + ' wrong');
});

test('Rain Window for both tracks: nothing changes hands, and every line is its own', function () {
  for (const how of ['faders', 'bass'] as const) for (const at of [0, 4, 9, 15]) {
    const r = mixed('Rain Window', 'Rain Window', how, at);
    assert.deepEqual([r.passed, r.wrong], [[], []], how);
    assert.ok(r.all.length === 1 && r.all[0].by === 'Rain Window' && r.all[0].frames > 60, how + ', ' + at + ': ' + JSON.stringify(r.all));
  }
});

test('the page shares the accent out before the shows are drawn, and draws and grades with its own share only', function () {
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'visualizer', 'main.ts'), 'utf8'), draw = main.slice(main.indexOf('draw: function (a: AudioFrame, now: number, dt: number, accent: Accent | null)'), main.indexOf('faults: function (): number'));
  const share = draw.indexOf('shares.take(accent, director.shown(), cur, director.prev)'), drawn = draw.indexOf('director.drawSeen('), over = draw.indexOf('composite(a, now, dt, cur, director.prev, page)');
  assert.ok(share > 0 && drawn > share && over > drawn, [share, drawn, over].join(' '));
});
