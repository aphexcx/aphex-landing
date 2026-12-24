// The pictures of the track maps (tools/map-drawing.ts), which he judges by eye and corrects: every chapter is there
// by name, at its place, with its bar and its minute; a boundary the map doubts says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildMap, Correction, TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { barOf, clock, correctionOf, picture, scaleOf, sheet, unusable } from '../tools/map-drawing';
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
  // the track's own beginning is no boundary, and a peak's is just the drop's and 16 beats
  const lines = m.chapters.filter(function (c, i) { return i > 0 && c.chapter !== 'peak'; }).length;
  assert.equal(doubts(0.6), lines, 'half sure: every boundary');
  assert.equal(doubts(0.3), lines);
});

test('two drops close together: their flags, and the tags of what lies between them, do not touch', function () {
  const a = madeUp([['drums', 120], ['full', 32], ['pads', 8], ['full', 12], ['pads', 8], ['full', 32], ['drums', 60]]), m = buildMap(a);
  assert.equal(m.chapters.filter(function (c) { return c.chapter === 'drop'; }).length, 2, 'the track has two drops');
  m.chapters.forEach(function (c) { c.confidence = 0.4; });
  const boxes = (picture({ a, m, nr: 1 }).match(/data-box="[^"]+"/g) || []).map(function (g) { return g.slice(10, -1).split(' ').map(Number); });
  assert.ok(boxes.length >= 8, 'flags and tags: ' + boxes.length);
  boxes.forEach(function (p, i) {
    boxes.slice(i + 1).forEach(function (q) {
      assert.ok(p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1], `${p} touches ${q}`);
    });
  });
});

test('a map as a correction to edit: written back as it is it gives the same chapters, one bar changed only that one', function () {
  const a = madeUp(TRACK, { pickup: 2 }), m = buildMap(a), c = correctionOf(a, m);
  const starts = function (x: TrackMap): number[] { return x.chapters.map(function (k) { return k.fromBeat; }); };
  const again = buildMap(a, [c]), want = starts(m);
  assert.equal(again.source, 'corrected');
  assert.deepEqual(again.chapters.map(function (k) { return k.chapter; }), m.chapters.map(function (k) { return k.chapter; }));
  assert.deepEqual(starts(again), want);
  c.starts[1].bar += 4;
  want[1] += 16;
  assert.deepEqual(starts(buildMap(a, [c])), want);
});

test('a drop moved alone stays a whole drop, whatever peak stands beside it in the file', function () {
  const a = madeUp(TRACK, { pickup: 2 }), m = buildMap(a); // build 73, drop 81, peak 85
  const written = correctionOf(a, m).starts, copy = written.filter(function (s) { return s.chapter !== 'peak'; });
  const at = copy.findIndex(function (s) { return s.chapter === 'drop'; });
  const withPeak = function (bar: number): Correction['starts'] { // an older file, or one typed by hand
    return copy.slice(0, at + 1).concat([{ chapter: 'peak', bar }], copy.slice(at + 1));
  };
  const files: [string, Correction['starts']][] = [["the tool's own entry", written], ['with the peak it once wrote', withPeak(85)], ['with a peak typed far off', withPeak(99)]];
  const wrong: string[] = [];
  for (const [name, starts] of files) {
    for (const by of [0, 2, 4, 8, 12, -2, -4, -8]) {
      const moved = starts.map(function (s) { return s.chapter === 'drop' ? { chapter: s.chapter, bar: s.bar + by } : s; });
      const file = [{ id: a.id, starts: moved }], c = buildMap(a, file).chapters, i = c.findIndex(function (k) { return k.chapter === 'drop'; });
      const got = c.map(function (k) { return k.chapter + ' ' + barOf(a, k.fromBeat); }).join(', ');
      const good = i > 0 && barOf(a, c[i].fromBeat) === 81 + by && c[i].toBeat - c[i].fromBeat === 16 && c[i + 1].chapter === 'peak'
        && c.filter(function (k) { return k.chapter === 'peak'; }).length === 1;
      if (!good) wrong.push(`${name}, moved by ${by}: ${got}`);
      if (unusable(file).length) wrong.push(`${name}, moved by ${by}: named as a slip: ${unusable(file).join('; ')}`);
    }
  }
  if (written.length !== copy.length) wrong.push('the tool writes a peak that the map makes from the drop by itself');
  assert.equal(wrong.length, 0, '\n' + wrong.join('\n'));
});

test('the check names a correction that loses a drop, cuts it, or builds after it', function () {
  const a = madeUp(TRACK), bars = a.beats.length / 4;
  const base: Correction['starts'] = [{ chapter: 'intro', bar: 1 }, { chapter: 'groove', bar: 17 }, { chapter: 'breakdown', bar: 49 }];
  const table: [string, Correction['starts'], RegExp][] = [
    ['lost', [{ chapter: 'drop', bar: 81 }, { chapter: 'outro', bar: 81 }], /drop at bar 81.*lost/],
    ['cut', [{ chapter: 'drop', bar: 81 }, { chapter: 'breakdown', bar: 83 }], /drop at bar 81.*cut/],
    ['before its build', [{ chapter: 'build', bar: 73 }, { chapter: 'drop', bar: 69 }], /build at bar 73.*after the drop/],
    ['past the end', [{ chapter: 'drop', bar: bars + 1 }], new RegExp('drop at bar ' + (bars + 1))],
  ];
  for (const [name, more, want] of table) {
    const file = [{ id: a.id, starts: base.concat(more) }], said = unusable(file, [a]);
    assert.ok(said.length === 1 && want.test(said[0]), `${name}: ${said.join('; ') || 'nothing said'}`);
    assert.equal(buildMap(a, file).source, 'computed', name + ': the show does not play it');
  }
  assert.deepEqual(unusable([{ id: a.id, starts: base.concat([{ chapter: 'drop', bar: 81 }, { chapter: 'outro', bar: 85 }]) }], [a]), []);
});

test('the tool makes no folder it then refuses', function () {
  const root = path.join(__dirname, '..', '..'), inside = path.join(root, 'dist', 'refused', 'maps');
  const run = spawnSync('node', [path.join(root, 'tools', 'map-picture.mjs'), 'none.json', '--out', inside], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stderr);
  assert.ok(/outside/.test(run.stderr), run.stderr);
  assert.ok(!fs.existsSync(path.join(root, 'dist', 'refused')), 'the folder is there');

  // nor one outside the repo when it refuses the corrections
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maps-')), at = function (name: string): string { return path.join(tmp, name); };
  const a = madeUp(TRACK, { wave: false });
  fs.writeFileSync(at('track.json'), JSON.stringify(a));
  fs.writeFileSync(at('fix.json'), JSON.stringify([{ id: a.id, starts: [{ chapter: 'Drop', bar: 81 }] }]));
  const no = spawnSync('node', [path.join(root, 'tools', 'map-picture.mjs'), at('track.json'), '--corrections', at('fix.json'), '--out', at('out')], { encoding: 'utf8' });
  assert.equal(no.status, 1, no.stderr);
  assert.ok(/no chapter "Drop"/.test(no.stderr), no.stderr);
  assert.ok(!fs.existsSync(at('out')), 'an empty folder is left');
});

test('a slip in the corrections file is named', function () {
  assert.deepEqual(unusable([{ id: 'A|B|100', starts: [{ chapter: 'drop', bar: 9 }] }]), []);
  const slips = unusable([{ starts: [] }, { id: 'A|B|100' }, { id: 'C|D|100', starts: [{ chapter: 'brakedown', bar: 9 }, { chapter: 'drop', bar: 0 }] }]);
  assert.equal(slips.length, 4, slips.join('; '));
  assert.ok(slips[2].includes('brakedown') && slips[2].includes('C|D'), slips[2]);
  assert.equal(unusable({}).length, 1);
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
