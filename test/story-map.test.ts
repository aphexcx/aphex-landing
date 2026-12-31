// The track map (src/visualizer/story/map.ts): a track's chapters from its beat grid, its waveform and rekordbox's
// phrases, on made-up tracks; the story at any position of the deck; and the corrections, which win.
import test from 'node:test';
import assert from 'node:assert/strict';
import { falls } from '../src/visualizer/story';
import { buildMap, Correction, readAnalysis, storyAt, TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { correctionOf, unusable } from '../tools/map-drawing';
import { madeUp, Options, phrasesOf, Section } from './made-up-tracks';

/** 'intro 1, groove 17': each chapter and the bar it starts in (bar 1: the first downbeat; a pickup belongs to it). */
function chapters(m: TrackMap, a: TrackAnalysis): string {
  const downs = a.beats.map(function (b, i) { return b.bar === 1 ? i : -1; }).filter(function (i) { return i >= 0; });
  return m.chapters.map(function (c, i) {
    const bar = i === 0 ? 1 : downs.indexOf(c.fromBeat) + 1;
    return c.chapter + ' ' + (bar || 'OFF THE BAR LINE at beat ' + c.fromBeat);
  }).join(', ');
}

/** What holds for every map of every track. */
function whole(m: TrackMap, a: TrackAnalysis, name: string): void {
  assert.equal(m.id, a.id, name);
  assert.ok(m.chapters.length > 0, name + ': no chapters');
  assert.equal(m.chapters[0].fromBeat, 0, name + ': starts at the first beat');
  m.chapters.forEach(function (c, i) {
    assert.ok(c.toBeat > c.fromBeat, `${name}: ${c.chapter} is empty`);
    assert.ok(c.confidence >= 0 && c.confidence <= 1, `${name}: ${c.chapter} confidence ${c.confidence}`);
    if (c.chapter === 'drop') assert.ok(c.toBeat - c.fromBeat <= 16, name + ': a drop is 16 beats at most');
    if (i > 0) {
      assert.equal(c.fromBeat, m.chapters[i - 1].toBeat, name + ': no hole, no overlap');
      assert.notEqual(c.chapter, m.chapters[i - 1].chapter, name + ': the same chapter twice in a row');
      if (a.beats.length) assert.equal(a.beats[c.fromBeat].bar, 1, `${name}: ${c.chapter} is not on a bar line`);
    }
  });
  if (a.beats.length) assert.equal(m.chapters[m.chapters.length - 1].toBeat, a.beats.length, name + ': ends with the grid');
}

const PLAIN: Section[] = [['drums', 16], ['full', 32], ['pads', 16], ['rise', 16], ['full', 48], ['drums', 16]];
const PLAIN_MAP = 'intro 1, groove 17, breakdown 49, build 65, drop 81, peak 85, outro 129';

interface Case { name: string; track: Section[]; o?: Options; want: string }
const CASES: Case[] = [
  { name: 'a plain trance shape', track: PLAIN, want: PLAIN_MAP },
  { name: 'two breakdowns',
    track: [['drums', 16], ['full', 24], ['pads', 16], ['rise', 8], ['full', 32], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 41, build 57, drop 65, peak 69, breakdown 97, build 121, drop 129, peak 133, outro 161' },
  { name: 'percussion left in the breakdown',
    track: [['drums', 16], ['full', 32], ['perc', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a bass note held through the breakdown',
    track: [['drums', 16], ['full', 32], ['hum', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'no breakdown', track: [['drums', 16], ['full', 96], ['drums', 16]], want: 'intro 1, groove 17, outro 113' },
  { name: 'fills and a short dip are no breakdown',
    track: [['drums', 15], ['hush', 1], ['full', 15], ['hush', 1], ['full', 16], ['pads', 4], ['full', 31], ['hush', 1], ['full', 16], ['drums', 16]],
    want: 'intro 1, groove 17, outro 101' },
  { name: 'the kick back before the bass is still the build',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['roll', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a last bar of silence before the drop belongs to the build',
    track: [['drums', 16], ['full', 32], ['pads', 16], ['roll', 15], ['hush', 1], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 65, drop 81, peak 85, outro 113' },
  { name: 'a breakdown with no rise: its last 8 bars are the build',
    track: [['drums', 16], ['full', 32], ['pads', 32], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a breakdown of 8 bars keeps half of itself',
    track: [['drums', 16], ['full', 32], ['pads', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 53, drop 57, peak 61, outro 89' },
  { name: 'a lift in an opening of drums is part of the intro',
    track: [['drums', 24], ['pads', 8], ['full', 32], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 33, breakdown 65, build 89, drop 97, peak 101, outro 129' },
  { name: 'a quiet opening ends in a drop',
    track: [['pads', 24], ['rise', 8], ['full', 32], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, build 25, drop 33, peak 37, breakdown 65, build 89, drop 97, peak 101, outro 129' },
  { name: 'a long quiet opening: an intro, then it floats, then the way up to a drop',
    track: [['pads', 24], ['perc', 32], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, breakdown 25, build 57, drop 65, peak 69, outro 97' },
  { name: 'a groove that fills out later began with its bass',
    track: [['lean', 40], ['full', 24], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 9, breakdown 65, build 89, drop 97, peak 101, outro 129' },
  { name: 'the fill before a breakdown belongs to the groove',
    track: [['drums', 16], ['full', 31], ['hush', 1], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a rise of 32 bars: the build is its last 16',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['rise', 32], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 89, drop 105, peak 109, outro 137' },
  { name: 'a rise that falls back is not the build, the last one is',
    track: [['drums', 16], ['full', 32], ['pads', 16], ['rise', 8], ['pads', 8], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 81, drop 89, peak 93, outro 121' },
  { name: 'drums alone after the last breakdown are the outro, not a drop',
    track: [['drums', 16], ['full', 32], ['pads', 16], ['rise', 8], ['full', 32], ['pads', 8], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 65, drop 73, peak 77, outro 105' },
  { name: 'a track that never winds down: its last 16 bars',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 48]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a groove at half its weight for 8 bars is still the build',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['half', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'the build begins where the kick is back, also when nothing rises',
    track: [['drums', 16], ['full', 32], ['pads', 20], ['drums', 12], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 69, drop 81, peak 85, outro 113' },
  { name: '7 bars without kick and bass are a dip, with two half-loud bars before them too',
    track: [['drums', 16], ['full', 24], ['pads', 7], ['full', 33], ['half', 2], ['pads', 6], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, outro 121' },
  { name: 'a second break after 8 bars of groove is a dip',
    track: [['drums', 16], ['full', 32], ['pads', 16], ['rise', 8], ['full', 8], ['pads', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 65, drop 73, peak 77, outro 121' },
  { name: 'a groove that comes in after a gap, over a bass that was there from the first bar',
    track: [['most', 23], ['hush', 1], ['full', 32], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 25, breakdown 57, build 81, drop 89, peak 93, outro 121' },
  { name: 'the melody leaves, the kick and the bass go on: the outro is where the bass goes',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 32], ['lean', 16], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 129' },
  { name: 'a fade: the outro begins where it begins',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 40], ['fade', 24]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 121' },
  { name: 'a last groove that dips to half and comes back is not over',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 24], ['half', 8], ['full', 24]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 121' },
  { name: 'a long ending: the outro begins where the last groove ends',
    track: [['drums', 16], ['full', 32], ['pads', 16], ['rise', 8], ['full', 32], ['pads', 8], ['drums', 32]],
    want: 'intro 1, groove 17, breakdown 49, build 65, drop 73, peak 77, outro 105' },
  { name: 'silence after a track that never winds down: the last 16 bars that sound',
    track: [['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 48]], o: { tail: 8 },
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a riser over the last 4 bars of a groove is a build that falls into the breakdown',
    track: [['drums', 16], ['full', 28], ['lift', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 45, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'the same over its last 8 bars',
    track: [['drums', 16], ['full', 24], ['lift', 8], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 41, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'the kick stops and the riser goes on for 4 bars: the breakdown begins where it falls away',
    track: [['drums', 16], ['full', 28], ['surge', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 45, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'the kick stops half way up a riser of 8 bars',
    track: [['drums', 16], ['full', 24], ['lift', 4], ['surge', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 41, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'the kick stops as a riser of 8 bars begins',
    track: [['drums', 16], ['full', 24], ['surge', 8], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 41, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a peak that rises and falls into the second breakdown',
    track: [['drums', 16], ['full', 24], ['pads', 16], ['rise', 8], ['full', 28], ['lift', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 41, build 57, drop 65, peak 69, build 93, breakdown 97, build 121, drop 129, peak 133, outro 161' },
  { name: 'a hiss that sinks from the moment the kick stops is no riser',
    track: [['drums', 16], ['full', 32], ['crash', 4], ['pads', 20], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'one loud bar of hiss in a breakdown is no riser',
    track: [['drums', 16], ['full', 32], ['gust', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'nor does it hide the riser that fell away before it',
    track: [['drums', 16], ['full', 28], ['lift', 4], ['gust', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 45, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'nor is one at the end of a groove',
    track: [['drums', 16], ['full', 30], ['puff', 2], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a riser over the end of a groove of 12 bars: too short to say what is usual in it',
    track: [['drums', 16], ['full', 8], ['lift', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 29, build 53, drop 61, peak 65, outro 93' },
  { name: 'a hiss that goes on through the breakdown and falls away nowhere is no riser',
    track: [['drums', 16], ['full', 32], ['windy', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a crash inside a breakdown, 4 bars into it, does not put the breakdown off',
    track: [['drums', 16], ['full', 32], ['pads', 4], ['crash', 4], ['pads', 16], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'nor does a riser inside it',
    track: [['drums', 16], ['full', 32], ['pads', 4], ['surge', 4], ['pads', 16], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'nor a crash after a riser that fell where the breakdown began',
    track: [['drums', 16], ['full', 28], ['lift', 4], ['pads', 4], ['crash', 4], ['pads', 16], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 45, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a hiss that comes in 8 bars before a breakdown and stays through it is no riser: it falls nowhere',
    track: [['drums', 16], ['full', 24], ['haze', 8], ['air', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a little more hiss over the last 4 bars of a groove is no riser',
    track: [['drums', 16], ['full', 28], ['shine', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a groove of 8 bars, and a breakdown whose own hiss comes in with it and wanders: no riser, however far that hiss sinks now and then',
    track: [['drums', 16], ['full', 8], ['breeze', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 25, build 49, drop 57, peak 61, outro 89' },
  { name: 'one loud last bar is a fill, no riser',
    track: [['drums', 16], ['full', 31], ['puff', 1], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a riser that ends in a crash on the breakdown\'s first beat is one: the hiss falls away under it',
    track: [['drums', 16], ['full', 28], ['lift', 4], ['crash', 4], ['pads', 20], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 45, breakdown 49, build 73, drop 81, peak 85, outro 113' },
  { name: 'a riser before a short break that goes straight up to its drop is no build of its own',
    track: [['drums', 16], ['full', 28], ['lift', 4], ['pads', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 49, build 53, drop 57, peak 61, outro 89' },
  { name: 'a riser inside a groove that goes on is no build',
    track: [['drums', 16], ['full', 12], ['lift', 4], ['full', 24], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, breakdown 57, build 81, drop 89, peak 93, outro 121' },
  { name: 'the kick stops one bar before the riser ends, under a crash',
    track: [['drums', 16], ['full', 25], ['shine', 2], ['surge', 1], ['splash', 4], ['pads', 20], ['rise', 8], ['full', 32], ['drums', 16]],
    want: 'intro 1, groove 17, build 41, breakdown 45, build 69, drop 77, peak 81, outro 109' },
  { name: 'the sound half a beat behind the grid', track: PLAIN, o: { soundLate: 0.5 }, want: PLAIN_MAP },
  { name: 'three beats before the first downbeat', track: PLAIN, o: { pickup: 3, firstMs: 900 }, want: PLAIN_MAP },
  { name: 'silence after the end', track: PLAIN, o: { tail: 6 }, want: PLAIN_MAP },
];

// the kick stops and a soft riser goes on alone for 3 to 8 bars, to the same bar line; then silence, pads, or a crash.
// What comes after its last bar takes nothing from it, whether its bars are odd or even
const AFTER: [string, Section[]][] = [['silence', [['hush', 24]]], ['pads', [['pads', 24]]], ['a crash', [['splash', 4], ['pads', 20]]]];
for (const n of [3, 4, 5, 6, 7, 8]) for (const [what, after] of AFTER) CASES.push({
  name: `the kick stops, a riser goes on for ${n} bars, then ${what}`,
  track: [['drums', 16], ['full', 32 - n], ['swell', n], ...after, ['rise', 8], ['full', 32], ['drums', 16]],
  want: `intro 1, groove 17, build ${n > 5 ? 41 : 45}, breakdown 49, build 73, drop 81, peak 85, outro 113`,
});

type Phrases = [string, number][];
/** The same labels, every one of them a phrase (8 bars) late. */
function aPhraseLate(p: Phrases): Phrases {
  return p.map(function (x, i): [string, number] {
    return [x[0], i === 0 ? x[1] + 8 : i === p.length - 1 ? Math.max(4, x[1] - 8) : x[1]];
  });
}

test('a map: every made-up track, with right phrases, with none, and with phrases that are a phrase late', function () {
  const wrong: string[] = [];
  for (const c of CASES) {
    const right = phrasesOf(c.track);
    const ways: [string, Phrases | null][] = [['right phrases', right], ['no phrases', null], ['late phrases', aPhraseLate(right)]];
    for (const [how, phrases] of ways) {
      const a = madeUp(c.track, Object.assign({}, c.o, { phrases })), m = buildMap(a), name = `${c.name}, ${how}`;
      whole(m, a, name);
      if (chapters(m, a) !== c.want) wrong.push(`${name}:\n      ${chapters(m, a)}\n  not ${c.want}`);
      assert.equal(m.source, 'computed');
    }
  }
  assert.equal(wrong.length, 0, wrong.join('\n'));
});

test('a phrase settles the bar the waveform leaves open: the bass is back, the kick a bar later', function () {
  const track: Section[] = [['drums', 16], ['full', 32], ['pads', 16], ['rise', 8], ['hum', 1], ['full', 31], ['drums', 16]];
  const drop = function (phrases: Options['phrases']): string {
    const a = madeUp(track, { phrases });
    return chapters(buildMap(a), a).split(', ')[4];
  };
  assert.equal(drop([['Intro 1', 16], ['Chorus 1', 32], ['Down', 16], ['Up 3', 8], ['Chorus 1', 32], ['Outro 1', 16]]), 'drop 73');
  assert.equal(drop(null), 'drop 74');
});

test('rekordbox names the intro and the outro where the waveform shows no step', function () {
  const track: Section[] = [['full', 48], ['pads', 24], ['rise', 8], ['full', 48]];
  const a = madeUp(track, { phrases: [['Intro 1', 12], ['Chorus 1', 36], ['Down', 24], ['Up 3', 8], ['Chorus 1', 36], ['Outro 1', 12]] });
  assert.equal(chapters(buildMap(a), a), 'intro 1, groove 13, breakdown 49, build 73, drop 81, peak 85, outro 117');
  const none = madeUp(track);
  assert.equal(chapters(buildMap(none), none), 'intro 1, groove 9, breakdown 49, build 73, drop 81, peak 85, outro 113');
});

test('a phrase settles the first bar of a breakdown: the bass sinks a bar before the kick stops', function () {
  const track: Section[] = [['drums', 16], ['full', 28], ['half', 1], ['pads', 27], ['rise', 8], ['full', 32], ['drums', 16]];
  const a = madeUp(track, { phrases: [['Intro 1', 16], ['Chorus 1', 28], ['Down', 28], ['Up 3', 8], ['Chorus 1', 32], ['Outro 1', 16]] });
  assert.equal(chapters(buildMap(a), a).split(', ')[2], 'breakdown 45');
});

test('a phrase of another kind says that the build before a breakdown is 8 bars long, where only the last 4 rise', function () {
  const track: Section[] = [['drums', 16], ['full', 28], ['surge', 4], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]];
  const build = function (phrases: Options['phrases']): string {
    const a = madeUp(track, { phrases });
    return chapters(buildMap(a), a).split(', ').slice(2, 4).join(', ');
  };
  const rest: [string, number][] = [['Up 1', 24], ['Up 3', 8], ['Chorus 1', 32], ['Outro 1', 16]];
  assert.equal(build([['Intro 1', 16], ['Chorus 1', 24], ['Down', 8], ...rest]), 'build 41, breakdown 49');
  assert.equal(build([['Intro 1', 16], ['Chorus 1', 24], ['Chorus 1', 8], ...rest]), 'build 45, breakdown 49', 'the same kind again says nothing');
  assert.equal(build(null), 'build 45, breakdown 49');
});

test('confidence: right phrases raise it, late ones lower it, and a map without a waveform hardly has any', function () {
  const mean = function (o: Options): number {
    const m = buildMap(madeUp(PLAIN, o)).chapters.slice(1);
    return m.reduce(function (n, c) { return n + c.confidence; }, 0) / m.length;
  };
  const right = phrasesOf(PLAIN);
  const r = mean({ phrases: right }), n = mean({ phrases: null }), l = mean({ phrases: aPhraseLate(right) }), w = mean({ phrases: right, wave: false });
  const all = `right ${r.toFixed(2)}, none ${n.toFixed(2)}, late ${l.toFixed(2)}, no waveform ${w.toFixed(2)}`;
  assert.ok(r > n + 0.05 && n > l + 0.02 && l > w, all);
  assert.ok(r > 0.8 && w < 0.45, all);
});

test('a build whose rise can be measured is surer than one that is simply the last 8 bars', function () {
  const sure = function (track: Section[]): number {
    return buildMap(madeUp(track)).chapters.filter(function (c) { return c.chapter === 'build'; })[0].confidence;
  };
  const rise = sure([['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]]);
  const flat = sure([['drums', 16], ['full', 32], ['pads', 32], ['full', 32], ['drums', 16]]);
  assert.ok(rise > flat + 0.15, `rise ${rise.toFixed(2)}, flat ${flat.toFixed(2)}`);
});

test('no waveform: the phrases alone give the chapters', function () {
  for (const c of [CASES[0], CASES[1], CASES[4]]) {
    const a = madeUp(c.track, { wave: false, phrases: phrasesOf(c.track) }), m = buildMap(a);
    whole(m, a, c.name);
    assert.equal(chapters(m, a), c.want, c.name + ', phrases only');
  }
  // the labels of the other two moods: a chorus after a bridge is a drop
  const a = madeUp(PLAIN, { wave: false, mood: 'mid', phrases: [['Intro', 16], ['Verse 1', 32], ['Bridge', 32], ['Chorus', 48], ['Outro', 16]] });
  const m = buildMap(a);
  whole(m, a, 'mid mood');
  assert.equal(chapters(m, a), 'intro 1, groove 17, breakdown 49, build 73, drop 81, peak 85, outro 129');
});

test('a track with next to nothing still has a story', function () {
  const bare = madeUp(PLAIN, { wave: false });
  whole(buildMap(bare), bare, 'grid only');
  assert.equal(chapters(buildMap(bare), bare), 'intro 1, groove 17, outro 129');
  for (const bars of [1, 2, 3, 5, 9, 17]) {
    for (const wave of [true, false]) {
      const a = madeUp([['full', bars]], { wave, phrases: [['Intro', bars]] });
      whole(buildMap(a), a, `${bars} bars, wave ${wave}`);
    }
  }
  for (const cut of [0, 1, 3]) { // the grid has not arrived, or only its first beats
    const a = madeUp(PLAIN);
    a.beats = a.beats.slice(0, cut);
    const m = buildMap(a);
    whole(m, a, cut + ' beats');
    for (const ms of [-500, 0, 1e4, 1e7]) finite(storyAt(m, a, ms), `${cut} beats at ${ms}`);
  }
  const silent = madeUp([['hush', 64]]);
  silent.wave!.low.fill(0); silent.wave!.mid.fill(0); silent.wave!.high.fill(0);
  whole(buildMap(silent), silent, 'silence');
  const short = madeUp(PLAIN); // the waveform stops half way
  short.wave = { low: short.wave!.low.slice(0, 9000), mid: short.wave!.mid.slice(0, 9000), high: short.wave!.high.slice(0, 9000), perSecond: 150 };
  whole(buildMap(short), short, 'half a waveform');
  const none = madeUp(PLAIN);
  none.wave = { low: new Uint8Array(0), mid: new Uint8Array(0), high: new Uint8Array(0), perSecond: 150 };
  whole(buildMap(none), none, 'an empty waveform');
});

function finite(s: ReturnType<typeof storyAt>, name: string): void {
  assert.ok(s.p >= 0 && s.p <= 1, `${name}: p ${s.p}`);
  assert.ok(s.beatsIn >= 0 && isFinite(s.beatsIn), `${name}: beatsIn ${s.beatsIn}`);
  assert.ok(s.beatsLeft !== null && s.beatsLeft >= 0 && isFinite(s.beatsLeft), `${name}: beatsLeft ${s.beatsLeft}`);
  assert.ok(s.toDrop === null || (s.toDrop >= 0 && isFinite(s.toDrop)), `${name}: toDrop ${s.toDrop}`);
  assert.ok(s.vocal >= 0 && s.vocal <= 1, `${name}: vocal ${s.vocal}`);
}

const TWICE = CASES[1];

test('the story at a position: the chapter, how far, how long, and the way to the next drop', function () {
  const a = madeUp(TWICE.track, { pickup: 2, voice: [[45, 4]] }), m = buildMap(a);
  const at = function (bar: number, beat: number): ReturnType<typeof storyAt> { // beat 0 of a bar is its downbeat
    const i = 2 + (bar - 1) * 4 + beat, k = Math.floor(i);
    return storyAt(m, a, a.beats[k].ms + (i - k) * (a.beats[k + 1].ms - a.beats[k].ms));
  };
  const near = function (x: number | null, want: number, what: string): void { assert.ok(x !== null && Math.abs(x - want) < 0.02, `${what}: ${x}, not ${want}`); };
  let s = at(41, 0);
  assert.equal(s.chapter, 'breakdown');
  near(s.beatsIn, 0, 'beatsIn'); near(s.p, 0, 'p'); near(s.beatsLeft, 64, 'beatsLeft'); near(s.toDrop, 96, 'toDrop');
  assert.equal(s.drops, 0);
  s = at(49, 0.5);
  near(s.beatsIn, 32.5, 'beatsIn'); near(s.p, 32.5 / 64, 'p'); near(s.beatsLeft, 31.5, 'beatsLeft'); near(s.toDrop, 63.5, 'toDrop');
  s = at(65, 0);
  assert.equal(s.chapter, 'drop'); assert.equal(s.drops, 1);
  near(s.toDrop, 256, 'the drop after this one');
  s = at(69, 0);
  assert.equal(s.chapter, 'peak'); assert.equal(s.drops, 1);
  s = at(140, 0);
  assert.equal(s.chapter, 'peak'); assert.equal(s.drops, 2); assert.equal(s.toDrop, null, 'no drop ahead');
  assert.equal(at(20, 0).vocal, 0); assert.equal(at(46, 2).vocal, 1);
});

test('a build that falls into a breakdown says so, and every other build that a drop comes', function () {
  const a = madeUp([['drums', 16], ['full', 24], ['lift', 8], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]]), m = buildMap(a), said: string[] = [];
  for (let k = 0; k < a.beats.length; k++) {
    const s = storyAt(m, a, a.beats[k].ms), left = 192 - k;
    if (falls(s) && !said.length) assert.ok(s.toDrop! > s.beatsLeft! + 60, 'the drop it knows of is the one after the breakdown');
    if (falls(s)) said.push(s.chapter);
    // how far the breakdown is, every chapter before it knows; from its first beat on a drop comes first, and then none
    if (left > 0) assert.ok(Math.abs(s.toBreak! - left) < 0.02, 'at beat ' + k + ': ' + s.toBreak); else assert.equal(s.toBreak, null, 'at beat ' + k);
  }
  assert.deepEqual(said, new Array(32).fill('build'), 'for its 32 beats, and in no other chapter');
});

test('a jump, a loop, a needle search: the story is a function of the position and nothing else', function () {
  const a = madeUp(TWICE.track), m = buildMap(a), end = a.beats[a.beats.length - 1].ms;
  const inOrder: string[] = [];
  for (let ms = -2000; ms < end + 5000; ms += 97) { const s = storyAt(m, a, ms); finite(s, 'at ' + ms); inOrder.push(JSON.stringify(s)); }
  for (let k = inOrder.length - 1; k >= 0; k -= 7) assert.equal(JSON.stringify(storyAt(m, a, -2000 + 97 * k)), inOrder[k]);
  // continuous within a chapter, and p never runs back while the track plays on
  let last = storyAt(m, a, 0);
  for (let ms = 10; ms < end; ms += 10) {
    const s = storyAt(m, a, ms);
    if (s.chapter === last.chapter) assert.ok(s.beatsIn >= last.beatsIn && s.beatsIn - last.beatsIn < 0.05 && s.p >= last.p, 'a step at ' + ms);
    last = s;
  }
  assert.equal(storyAt(m, a, end + 60000).chapter, 'outro');
  assert.equal(storyAt(m, a, end + 60000).p, 1);
  assert.equal(storyAt(m, a, -5000).chapter, 'intro');
  for (const bad of [NaN, Infinity, -Infinity]) finite(storyAt(m, a, bad), String(bad));
});

test('a correction replaces the computed chapters', function () {
  const a = madeUp(PLAIN, { pickup: 1 });
  const fix = function (starts: Correction['starts'], id = a.id): Correction[] { return [{ id, starts }]; };
  let m = buildMap(a, fix([
    { chapter: 'intro', bar: 1 }, { chapter: 'groove', bar: 9 }, { chapter: 'breakdown', bar: 50 },
    { chapter: 'build', bar: 60 }, { chapter: 'drop', bar: 79 }, { chapter: 'outro', bar: 100 },
  ]));
  whole(m, a, 'corrected');
  assert.equal(chapters(m, a), 'intro 1, groove 9, breakdown 50, build 60, drop 79, peak 83, outro 100', 'a drop is 16 beats, then the peak');
  assert.equal(m.source, 'corrected');
  assert.ok(m.chapters.every(function (c) { return c.confidence === 1; }));
  // out of order, only from the middle on, twice the same
  m = buildMap(a, fix([{ chapter: 'drop', bar: 81 }, { chapter: 'breakdown', bar: 49 }, { chapter: 'breakdown', bar: 57 }]));
  whole(m, a, 'a rough correction');
  assert.equal(chapters(m, a), 'intro 1, breakdown 49, drop 81, peak 85');
  // the last one for a track wins; another track's, and one that says nothing, change nothing
  m = buildMap(a, fix([{ chapter: 'groove', bar: 1 }]).concat(fix([{ chapter: 'peak', bar: 1 }])));
  assert.equal(chapters(m, a), 'peak 1');
  for (const none of [fix([{ chapter: 'peak', bar: 1 }], 'Another|Nobody|300'), fix([]), []]) {
    assert.equal(buildMap(a, none).source, 'computed');
    assert.equal(chapters(buildMap(a, none), a), PLAIN_MAP);
  }
  // the deck and the library may disagree by a second on how long a track is
  const parts = a.id.split('|');
  const off = function (sec: number): string { return `${parts[0]}|${parts[1]}|${Number(parts[2]) + sec}`; };
  assert.equal(buildMap(a, fix([{ chapter: 'peak', bar: 1 }], off(1))).source, 'corrected');
  assert.equal(buildMap(a, fix([{ chapter: 'peak', bar: 1 }], off(-1))).source, 'corrected');
  assert.equal(buildMap(a, fix([{ chapter: 'peak', bar: 1 }], off(9))).source, 'computed');
});

test('the shapes a track can have are taken as a correction, a drop or a build left behind is refused', function () {
  const a = madeUp([['full', 140]]);
  const list = function (words: string): Correction['starts'] { // 'build 25, drop 33'
    return words.split(', ').map(function (w) { const [chapter, bar] = w.split(' '); return { chapter: chapter as Correction['starts'][0]['chapter'], bar: Number(bar) }; });
  };
  const right: [string, string, string][] = [
    ['a second build and drop straight after the peak', 'intro 1, build 25, drop 33, build 65, drop 73, outro 120', 'intro 1, build 25, drop 33, peak 37, build 65, drop 73, peak 77, outro 120'],
    ['the same, the peaks written', 'intro 1, build 25, drop 33, peak 37, build 65, drop 73, peak 77, outro 120', 'intro 1, build 25, drop 33, peak 37, build 65, drop 73, peak 77, outro 120'],
    ['the same, typed out of order', 'build 65, drop 73, intro 1, build 25, drop 33, outro 120', 'intro 1, build 25, drop 33, peak 37, build 65, drop 73, peak 77, outro 120'],
    ['a breakdown between', 'intro 1, build 25, drop 33, breakdown 57, build 65, drop 73', 'intro 1, build 25, drop 33, peak 37, breakdown 57, build 65, drop 73, peak 77'],
    ['three drops in a row', 'groove 1, build 17, drop 25, build 41, drop 49, build 65, drop 73', 'groove 1, build 17, drop 25, peak 29, build 41, drop 49, peak 53, build 65, drop 73, peak 77'],
    ['a second build as soon as the drop is over', 'build 25, drop 33, build 37, drop 45', 'intro 1, build 25, drop 33, build 37, drop 45, peak 49'],
    ['a build that falls into a breakdown', 'intro 1, groove 9, build 41, breakdown 49, build 57, drop 65', 'intro 1, groove 9, build 41, breakdown 49, build 57, drop 65, peak 69'],
    ['the same after a drop, the peak written and not', 'build 25, drop 33, build 57, breakdown 65, build 81, drop 89, peak 93, build 113, breakdown 121', 'intro 1, build 25, drop 33, peak 37, build 57, breakdown 65, build 81, drop 89, peak 93, build 113, breakdown 121'],
    ['a groove and a breakdown in one bar after a build: the later word', 'build 33, groove 37, breakdown 37, build 57, drop 65', 'intro 1, build 33, breakdown 37, build 57, drop 65, peak 69'],
    ['the same after a drop', 'build 25, drop 33, build 57, groove 65, breakdown 65, build 81, drop 89', 'intro 1, build 25, drop 33, peak 37, build 57, breakdown 65, build 81, drop 89, peak 93'],
    ['a groove and a drop in one bar after a second build', 'build 25, drop 33, build 57, groove 65, drop 65', 'intro 1, build 25, drop 33, peak 37, build 57, drop 65, peak 69'],
    ['a build and a groove in one bar: there is no build', 'groove 9, build 33, groove 33, breakdown 57, build 65, drop 73', 'intro 1, groove 9, breakdown 57, build 65, drop 73, peak 77'],
    ['a second drop with no build', 'build 25, drop 33, drop 73', 'intro 1, build 25, drop 33, peak 37, drop 73, peak 77'],
  ];
  const wrong: [string, string, RegExp][] = [
    ['a drop moved before its own build', 'breakdown 49, build 73, drop 69, outro 120', /build at bar 73.*after the drop at bar 69/],
    ['the same, another build and drop later', 'build 25, drop 21, build 65, drop 73', /build at bar 25.*after the drop at bar 21/],
    ['the same, a breakdown between', 'build 25, drop 21, breakdown 57, build 65, drop 73', /build at bar 25.*after the drop at bar 21/],
    ['a build left behind when its drop was taken out', 'build 25, drop 33, build 65, outro 120', /build at bar 65.*after the drop at bar 33/],
    ['a build left behind at the end', 'build 25, drop 33, build 65', /build at bar 65.*after the drop at bar 33/],
    ['a build that goes back into its groove, a breakdown later', 'groove 9, build 33, groove 37, breakdown 49, build 57, drop 65', /build at bar 33 leads to no drop and falls into no breakdown/],
    ['a build with nothing after it, and no drop before', 'groove 9, build 33', /build at bar 33 leads to no drop/],
    ['a breakdown and a groove in one bar after a build: the later word', 'groove 9, build 33, breakdown 37, groove 37, breakdown 57, build 65, drop 73', /build at bar 33 leads to no drop/],
    ['a drop and a groove in one bar: the drop is lost', 'groove 9, build 25, drop 33, groove 33, breakdown 57, build 65, drop 73', /drop at bar 33 is lost: the groove/],
    ['a drop, a groove and a breakdown in one bar', 'groove 9, build 25, drop 33, groove 33, breakdown 33, build 57, drop 65', /drop at bar 33 is lost/],
    ['a drop cut by the next one', 'build 25, drop 33, drop 35', /drop at bar 33 is cut/],
    ['a build of 16 bars before a breakdown', 'groove 9, build 33, breakdown 49, build 57, drop 65', /build at bar 33 leads to no drop/],
  ];
  const bad: string[] = [];
  for (const [name, typed, want] of right) {
    const file = [{ id: a.id, starts: list(typed) }], said = unusable(file, [a]), got = chapters(buildMap(a, file), a);
    if (said.length) bad.push(`${name}: refused: ${said.join('; ')}`);
    if (got !== want) bad.push(`${name}: ${got}`);
  }
  for (const [name, typed, want] of wrong) {
    const file = [{ id: a.id, starts: list(typed) }], said = unusable(file, [a]);
    if (said.length !== 1 || !want.test(said[0])) bad.push(`${name}: ${said.join('; ') || 'nothing said'}`);
    if (buildMap(a, file).source !== 'computed') bad.push(name + ': the map used it');
  }
  // no map the tool draws may be refused when it comes back as a correction
  for (const c of CASES) {
    const t = madeUp(c.track, Object.assign({ phrases: phrasesOf(c.track) }, c.o)), m = buildMap(t), file = [correctionOf(t, m)];
    if (unusable(file, [t]).length || chapters(buildMap(t, file), t) !== chapters(m, t)) bad.push(`${c.name}: its own map comes back as ${chapters(buildMap(t, file), t)}`);
  }
  assert.equal(bad.length, 0, '\n' + bad.join('\n'));
});

test('a slip in the corrections file never throws: the show plays the computed map, and the check names the slip', function () {
  const a = madeUp(PLAIN), good = { chapter: 'groove', bar: 9 };
  const entries: [string, unknown][] = [
    ['null', null], ['a number', 5], ['a word', 'drop at 81'], ['a list', [good]], ['nothing in it', {}],
    ['no id', { starts: [good] }], ['an id that is a number', { id: 5, starts: [good] }], ['an id that is a list', { id: [a.id], starts: [good] }],
    ['no starts', { id: a.id }], ['starts null', { id: a.id, starts: null }], ['starts an object', { id: a.id, starts: { drop: 81 } }],
    ['starts a word', { id: a.id, starts: 'drop' }], ['starts empty', { id: a.id, starts: [] }],
    ['a null start', { id: a.id, starts: [good, null] }], ['a start that is a number', { id: a.id, starts: [good, 81] }],
    ['a start without a bar', { id: a.id, starts: [good, { chapter: 'drop' }] }], ['a start without a chapter', { id: a.id, starts: [good, { bar: 81 }] }],
    ['a chapter misspelt', { id: a.id, starts: [good, { chapter: 'brakedown', bar: 49 }] }], ['a chapter in capitals', { id: a.id, starts: [good, { chapter: 'Drop', bar: 81 }] }],
    ['a chapter that is an object', { id: a.id, starts: [good, { chapter: {}, bar: 81 }] }],
    ['a bar in quotes', { id: a.id, starts: [good, { chapter: 'drop', bar: '81' }] }], ['bar 0', { id: a.id, starts: [good, { chapter: 'drop', bar: 0 }] }],
    ['a bar the track does not have', { id: a.id, starts: [good, { chapter: 'drop', bar: 811 }] }],
  ];
  const wrong: string[] = [];
  const look = function (name: string, file: unknown): void {
    try { if (buildMap(a, file as Correction[]).source !== 'computed') wrong.push(name + ': the map used it'); } catch (e) { wrong.push(name + ': buildMap threw ' + e); }
    try { if (!unusable(file, [a]).length) wrong.push(name + ': nothing said'); } catch (e) { wrong.push(name + ': the check threw ' + e); }
  };
  for (const [name, entry] of entries) look(name, [entry]);
  for (const file of [null, {}, 'x', 5]) look('the whole file is ' + JSON.stringify(file), file);
  assert.equal(wrong.length, 0, '\n' + wrong.join('\n'));
  // a good entry for the track still counts beside a bad one
  const both = [{ id: a.id, starts: [good] }, { id: a.id, starts: [null] }, null] as unknown as Correction[];
  assert.equal(chapters(buildMap(a, both), a), 'intro 1, groove 9');
});

test('a clean entry into the groove after a short quiet opening is sure', function () {
  const m = buildMap(madeUp([['pads', 8], ['full', 40], ['pads', 24], ['rise', 8], ['full', 32], ['drums', 16]]));
  assert.equal(m.chapters[1].chapter, 'groove');
  assert.ok(m.chapters[1].confidence >= 0.7, 'the groove: ' + m.chapters[1].confidence.toFixed(2));
});

test('a track from JSON: its bands and its voice are base64 there', function () {
  const a = madeUp(PLAIN, { phrases: phrasesOf(PLAIN), voice: [[50, 8]] });
  const b64 = function (u: Uint8Array): string { return Buffer.from(u).toString('base64'); };
  const json = JSON.parse(JSON.stringify(Object.assign({}, a, {
    wave: { low: b64(a.wave!.low), mid: b64(a.wave!.mid), high: b64(a.wave!.high), perSecond: 150 },
    vocal: { values: b64(a.vocal!.values), perSecond: a.vocal!.perSecond },
  })));
  assert.deepEqual(readAnalysis(json), a);
  const bare = readAnalysis(JSON.parse(JSON.stringify(Object.assign({}, a, { wave: null, phrases: null, vocal: null }))));
  assert.equal(bare.wave, null); assert.equal(bare.vocal, null);
});
