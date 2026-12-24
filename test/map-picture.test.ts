// The pictures of the track maps (tools/map-drawing.ts), which he judges by eye and corrects: every chapter is there
// by name, at its place, with its bar and its minute; a boundary the map doubts says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { barOf, clock, picture, scaleOf, sheet } from '../tools/map-drawing';
import { madeUp, phrasesOf, Section } from './made-up-tracks';

const TRACK: Section[] = [['drums', 16], ['full', 32], ['pads', 32], ['full', 48], ['drums', 16]];

function clean(svg: string, name: string): void {
  assert.ok(!/NaN|undefined|Infinity|\[object/.test(svg), name + ': a number or a word is broken');
  // well formed: every tag that opens closes, in order
  const open: string[] = [];
  for (const t of svg.match(/<[^>]+>/g)!) {
    if (t[1] === '/') assert.equal(open.pop(), t.slice(2, -1), name);
    else if (!/\/>$/.test(t)) open.push(t.slice(1).split(/[ >]/)[0]);
  }
  assert.equal(open.length, 0, name);
}

/** The left edges of the chapters' blocks, by chapter. */
function blocks(svg: string): { chapter: string; x: number }[] {
  return (svg.match(/<rect class="chapter"[^>]*>/g) || []).map(function (r) {
    return { chapter: r.match(/data-chapter="(\w+)"/)![1], x: Number(r.match(/ x="([\d.]+)"/)![1]) };
  });
}

test('a picture shows every chapter by name, where it begins in bars and in minutes', function () {
  const a = madeUp(TRACK, { phrases: phrasesOf(TRACK), pickup: 2, voice: [[50, 8]] }), m = buildMap(a), svg = picture({ a, m, nr: 7 });
  clean(svg, 'one track');
  const x = scaleOf(a), found = blocks(svg);
  assert.deepEqual(found.map(function (b) { return b.chapter; }), m.chapters.map(function (c) { return c.chapter; }));
  m.chapters.forEach(function (c, i) {
    const want = x(i ? a.beats[c.fromBeat].ms : 0);
    assert.ok(Math.abs(found[i].x - want) < 0.6, `${c.chapter} is drawn at ${found[i].x}, not ${want}`);
    assert.ok(svg.includes(`>${c.chapter.toUpperCase()}`), c.chapter + ' is not named');
    assert.ok(new RegExp(`>(bar )?${barOf(a, c.fromBeat)}<`).test(svg), `${c.chapter}: no "bar ${barOf(a, c.fromBeat)}"`);
    if (i) assert.ok(svg.includes(`${clock(a.beats[c.fromBeat].ms)}<`), `${c.chapter}: no "${clock(a.beats[c.fromBeat].ms)}"`);
  });
  for (const label of ['Chorus 1', 'Down', 'Outro 1']) assert.ok(svg.includes(`>${label}<`), 'the phrase ' + label);
});

test('a boundary the map doubts is marked, a sure one is not', function () {
  const a = madeUp(TRACK), m: TrackMap = buildMap(a);
  const doubts = function (sure: number): number {
    m.chapters.forEach(function (c) { c.confidence = sure; });
    return (picture({ a, m, nr: 1 }).match(/class="doubt/g) || []).length;
  };
  assert.equal(doubts(0.95), 0);
  assert.equal(doubts(0.6), m.chapters.length - 1, 'half sure: every boundary but the track\'s own beginning');
  assert.equal(doubts(0.3), m.chapters.length - 1);
});

test('names with signs in them, a track without waveform, phrases or voice, a corrected map', function () {
  const a = madeUp(TRACK, { wave: false });
  a.title = 'One & Two <three> "four"'; a.artist = 'A & B';
  clean(picture({ a, m: buildMap(a), nr: 1 }), 'bare');
  assert.ok(picture({ a, m: buildMap(a), nr: 1 }).includes('One &amp; Two &lt;three&gt;'));
  const m = buildMap(a, [{ id: a.id, starts: [{ chapter: 'intro', bar: 1 }, { chapter: 'drop', bar: 20 }] }]);
  assert.ok(picture({ a, m, nr: 1 }).includes('corrected by hand'));
  const none: TrackAnalysis = Object.assign({}, a, { beats: [] });
  clean(picture({ a: none, m: buildMap(none), nr: 1 }), 'no grid');
});

test('the sheet has every track, all on one scale of minutes', function () {
  const long = madeUp(TRACK), short = madeUp([['drums', 8], ['full', 40], ['drums', 8]]);
  const svg = sheet([{ a: long, m: buildMap(long), nr: 1 }, { a: short, m: buildMap(short), nr: 2 }]);
  clean(svg, 'the sheet');
  const all = blocks(svg), cut = all.findIndex(function (b, i) { return i > 0 && b.chapter === 'intro'; });
  assert.equal(all.length, buildMap(long).chapters.length + buildMap(short).chapters.length);
  // 8 bars take the same room in both: the long one's groove begins after 16 bars, the short one's after 8
  const from = all[0].x;
  assert.ok(Math.abs((all[1].x - from) / 2 - (all[cut + 1].x - from)) < 1, 'not one scale');
});
