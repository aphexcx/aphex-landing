// The story clock from the microphone (src/visualizer/story.ts): rows of what the detector says, and the chapters it must give.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chapter, INTRO_BEATS, MAX_SCENE_SEC, Story, STORY_AT_REST, StoryClock, storyText } from '../src/visualizer/story';

/** The detector says: a breakdown, the kick back (no event), a drop, a build, no build after all, the drop was a lone hit, nothing arrives. */
type Ev = [number, 'bd' | 'kick' | 'drop' | 'build' | 'nobuild' | 'false' | 'dead'];
type Heard = Parameters<StoryClock['update']>[0];
interface Seg { chapter: Chapter; from: number; to: number; p0: number; p1: number; before: Chapter | null }

/** Runs a script of the detector's output at 60 frames a second; checks on every frame what must always hold. */
function run(script: Ev[], beats: number, o: { bpm?: number; start?: number; fps?: number; onOver?: (c: StoryClock, a: Heard) => void } = {}): { segs: Seg[]; over: number; last: Story } {
  const bpm = o.bpm || 128, fps = o.fps || 60, c = new StoryClock();
  let hears = true, bd = false, buildFrom = NaN, k = 0, origin = 0, prev = (o.start || 0) - 1e-9, over = NaN, was: Story | null = null;
  const segs: Seg[] = [];
  for (let i = 0; ; i++) {
    const time = i / fps, beat = (o.start || 0) + time * bpm / 60;
    if (beat > beats) break;
    let drop = false, off = false;
    while (k < script.length && script[k][0] <= beat) {
      const e = script[k++][1];
      if (e === 'bd') bd = true; else if (e === 'false') { bd = true; off = true; } else if (e === 'dead') { bd = false; hears = false; } else if (e === 'build') buildFrom = beat; else if (e === 'nobuild') buildFrom = NaN;
      else { bd = false; buildFrom = NaN; if (e === 'drop') { drop = true; origin = Math.floor(beat); } }
    }
    const whole = Math.floor(beat), onBeat = whole > Math.floor(prev), n = (((whole - origin) % 16) + 16) % 16;
    prev = beat;
    const a: Heard = { time, beatPos: beat, bpm, hasSignal: hears, breakdown: bd, onDrop: drop, onFalseReturn: off, onBar: onBeat && n % 4 === 0, onPhrase: onBeat && n === 0,
      build: buildFrom === buildFrom ? Math.min(1, 0.01 + (beat - buildFrom) / 32) : 0 };
    const s = c.update(a);
    const at = 'beat ' + beat.toFixed(2) + ' ' + s.chapter;
    assert.ok(s.p >= 0 && s.p <= 1 && s.beatsIn >= 0 && (s.beatsLeft === null || s.beatsLeft >= 0), at + ': p ' + s.p + ' in ' + s.beatsIn + ' left ' + s.beatsLeft);
    assert.ok(s.toDrop === null && s.toBreak === null, at + ': by ear nobody knows what comes');
    assert.equal(s.entered, !was || was.chapter !== s.chapter, at + ': entered on the frame the chapter changes, and only then');
    if (!was) assert.equal(s.from, null, 'nothing before the first chapter');
    else if (s.entered) assert.equal(s.from, was.chapter, at + ': from');
    else {
      assert.ok(s.p >= was.p, at + ': p ran backwards ' + was.p + ' -> ' + s.p);
      assert.ok(s.beatsIn >= was.beatsIn, at + ': beatsIn ran backwards');
    }
    if (s.entered) segs.push({ chapter: s.chapter, from: beat, to: beat, p0: s.p, p1: s.p, before: s.from });
    const g = segs[segs.length - 1];
    g.to = beat; g.p1 = s.p;
    if (c.over) { if (isNaN(over)) over = beat; if (o.onOver) o.onOver(c, a); }
    was = s;
  }
  return { segs, over, last: was! };
}
const names = function (r: { segs: Seg[] }): string { return r.segs.map(function (s) { return s.chapter; }).join(' '); };

interface Row { name: string; script: Ev[]; beats: number; bpm?: number; start?: number; chapters: string; at?: number[]; over?: number; drops?: number }
const long = MAX_SCENE_SEC * 128 / 60;
const ROWS: Row[] = [
  { name: 'a whole track: every chapter in its place, and the hand-over on a phrase line', script: [[64, 'bd'], [80, 'build'], [96, 'drop']], beats: 260,
    chapters: 'intro groove breakdown build drop peak outro', at: [0, 16, 64, 80, 96, 112, 240], over: 256, drops: 1 },
  { name: 'the build is not heard: the drop still comes', script: [[64, 'bd'], [96, 'drop']], beats: 130, chapters: 'intro groove breakdown drop peak', at: [0, 16, 64, 96, 112] },
  { name: 'two breakdowns: the second drop counts', script: [[64, 'bd'], [96, 'drop'], [160, 'bd'], [200, 'build'], [224, 'drop']], beats: 250,
    chapters: 'intro groove breakdown drop peak breakdown build drop peak', drops: 2 },
  { name: 'a dip of two bars: the groove goes on where it was', script: [[64, 'bd'], [68, 'kick']], beats: 120, chapters: 'intro groove breakdown groove' },
  { name: 'the kick back after a long breakdown, no event from the detector: the drop, at once', script: [[64, 'bd'], [128, 'kick']], beats: 180, chapters: 'intro groove breakdown drop peak', at: [0, 16, 64, 128, 144], drops: 1 },
  { name: 'the kick back out of a build, no event: the drop, however short the breakdown', script: [[64, 'bd'], [72, 'build'], [84, 'kick']], beats: 90, chapters: 'intro groove breakdown build drop', at: [0, 16, 64, 72, 84], drops: 1 },
  { name: 'five minutes in, a drop with no event: the scene stays for its peak', script: [[600, 'bd'], [664, 'kick']], beats: 700, chapters: 'intro groove breakdown drop peak' },
  { name: 'the input dies in a breakdown: it floats on, and hands over in the end', script: [[64, 'bd'], [100, 'dead']], beats: 64 + MAX_SCENE_SEC * 128 / 60 + 40, chapters: 'intro groove breakdown outro' },
  { name: 'the next breakdown comes in the outro: the track was not over', script: [[64, 'bd'], [96, 'drop'], [246, 'bd'], [280, 'drop']], beats: 420, chapters: 'intro groove breakdown drop peak outro breakdown drop peak', drops: 2 },
  { name: 'the kick comes and goes inside a breakdown: one breakdown', script: [[64, 'bd'], [71, 'kick'], [77, 'bd'], [81, 'kick'], [87, 'bd'], [128, 'drop']], beats: 140, chapters: 'intro groove breakdown drop' },
  { name: 'a build that was none: the breakdown goes on', script: [[64, 'bd'], [80, 'build'], [84, 'nobuild'], [96, 'drop']], beats: 100, chapters: 'intro groove breakdown build breakdown drop' },
  { name: 'a breakdown in the intro waits for its end', script: [[6, 'bd'], [60, 'drop']], beats: 70, chapters: 'intro breakdown drop', at: [0, 16, 60] },
  { name: 'a drop in the intro does not wait', script: [[2, 'bd'], [7, 'drop']], beats: 30, chapters: 'intro drop peak', at: [0, 7, 23] },
  { name: 'a build in the intro does not wait', script: [[2, 'bd'], [5, 'build'], [12, 'drop']], beats: 20, chapters: 'intro build drop' },
  { name: 'a two-beat build', script: [[64, 'bd'], [94, 'build'], [96, 'drop']], beats: 100, chapters: 'intro groove breakdown build drop' },
  { name: 'a lone hit taken for a drop: back in the breakdown where it was, then the real drop, the first', script: [[64, 'bd'], [80, 'drop'], [88, 'false'], [128, 'drop']], beats: 150, chapters: 'intro groove breakdown drop breakdown drop peak', drops: 1 },
  { name: 'a four-minute breakdown stays a breakdown', script: [[64, 'bd'], [64 + 240 * 128 / 60, 'drop']], beats: 64 + 240 * 128 / 60 + 4, chapters: 'intro groove breakdown drop' },
  { name: 'a drop in the outro: it is a drop, and the scene stays', script: [[64, 'bd'], [96, 'drop'], [241, 'bd'], [250, 'drop']], beats: 262, chapters: 'intro groove breakdown drop peak outro breakdown drop', drops: 2 },
  { name: 'no breakdown for five minutes: the outro on a phrase line, then the hand-over', script: [], beats: long + 40, chapters: 'intro groove outro', at: [0, 16, 640], over: 656 },
  { name: 'a breakdown that never ends hands over too', script: [[64, 'bd']], beats: 64 + long + 40, chapters: 'intro groove breakdown outro' },
  // A breakdown's length counts from where the music's began, whatever chapter the story was in when it was noticed
  { name: 'a build out of the intro that was none, the kick back after 4 bars; later a dip of 6 bars: no drop in either', start: 40,
    script: [[41, 'bd'], [44, 'build'], [47, 'nobuild'], [49, 'kick'], [100, 'bd'], [115, 'kick']], beats: 140, chapters: 'intro build breakdown groove breakdown groove', drops: 0 },
  { name: '8 bars of breakdown, noticed while the intro still plays, no event: the drop', start: 40, script: [[42, 'bd'], [66, 'kick']], beats: 70, chapters: 'intro breakdown drop', at: [40, 56, 66], drops: 1 },
  { name: 'a scene that comes in inside a breakdown, the kick back at once: a dip as far as it knows, no drop', start: 40, script: [[40, 'bd'], [58, 'kick']], beats: 80, chapters: 'intro breakdown groove', drops: 0 },
  { name: 'the kick comes and goes in one breakdown: its length counts from its first beat', script: [[64, 'bd'], [70, 'kick'], [75, 'bd'], [92, 'kick']], beats: 100, chapters: 'intro groove breakdown drop', drops: 1 },
  { name: 'the scene comes in between two beats', script: [[64, 'bd'], [96, 'drop']], start: 3.4, beats: 130, chapters: 'intro groove breakdown drop peak', at: [3.4, 19.4, 64, 96, 112] },
];
for (const row of ROWS) for (const bpm of [row.bpm || 128]) {
  test('story from the microphone: ' + row.name, function () {
    const r = run(row.script, row.beats, { bpm, start: row.start });
    assert.equal(names(r), row.chapters);
    (row.at || []).forEach(function (b, i) { assert.ok(Math.abs(r.segs[i].from - b) < 0.1, r.segs[i].chapter + ' began at ' + r.segs[i].from.toFixed(2) + ', not ' + b); });
    if (row.over !== undefined) assert.ok(Math.abs(r.over - row.over) < 0.1, 'told at ' + r.over);
    else if (row.chapters.indexOf('outro') < 0) assert.ok(isNaN(r.over), 'not told yet');
    if (row.drops !== undefined) assert.equal(r.last.drops, row.drops);
  });
}

test('a dip gives the groove its place back; the peak too, and its 32 bars run on', function () {
  const g = run([[64, 'bd'], [68, 'kick']], 120).segs;
  assert.ok(g[3].p0 > g[1].p1, 'the groove went on from ' + g[1].p1.toFixed(2) + ' at ' + g[3].p0.toFixed(2));
  const r = run([[64, 'bd'], [96, 'drop'], [150, 'bd'], [154, 'kick']], 260);
  assert.equal(names(r), 'intro groove breakdown drop peak breakdown peak outro');
  assert.ok(Math.abs(r.segs[7].from - 240) < 0.1, 'the outro 32 bars after the peak began: ' + r.segs[7].from);
});

// A lone hit can arrive in every chapter the detector's breakdown can last into: it was no drop in any of them
const HITS: Array<{ in: Chapter; script: Ev[]; hit: number; then: string; start?: number }> = [
  { in: 'intro', script: [[1, 'bd']], hit: 4, then: 'intro drop intro breakdown drop' },             // called off inside the intro's 16 beats
  { in: 'intro', script: [[1, 'bd']], hit: 12, then: 'intro drop breakdown drop' },                   // called off after them
  { in: 'breakdown', script: [[64, 'bd']], hit: 90, then: 'intro groove breakdown drop breakdown drop' },
  { in: 'build', script: [[64, 'bd'], [80, 'build']], hit: 90, then: 'intro groove breakdown build drop breakdown drop' },
  { in: 'build', script: [[1, 'bd'], [4, 'build']], hit: 9, then: 'intro build drop breakdown drop' }, // a build out of the intro
  { in: 'outro', script: [[64, 'bd']], hit: 710, then: 'intro groove breakdown outro drop outro drop' }, // of a breakdown of five minutes
];
for (const h of HITS) {
  test('a lone hit in the ' + h.in + ' (beat ' + h.hit + ') is no drop: the next one is the first', function () {
    const r = run(h.script.concat([[h.hit, 'drop'], [h.hit + 5, 'false'], [h.hit + 14, 'drop']]), h.hit + 18);
    assert.equal(names(r), h.then);
    assert.equal(r.last.drops, 1);
    assert.equal(r.segs.filter(function (s) { return s.chapter === 'drop'; })[0].before, h.in);
  });
}

test('a lone hit taken for a drop: the breakdown goes on from where it was, not from its start', function () {
  const g = run([[64, 'bd'], [80, 'drop'], [88, 'false']], 110).segs;
  assert.ok(g[4].p0 > g[2].p1, 'from ' + g[2].p1.toFixed(2) + ' on, at ' + g[4].p0.toFixed(2));
});

test('the frame rate does not matter: the same chapters at 24, 60 and 144 frames a second and at 85 to 170 BPM', function () {
  for (const fps of [24, 60, 144]) for (const bpm of [85, 128, 170]) {
    const r = run([[64, 'bd'], [80, 'build'], [96, 'drop']], 250, { fps, bpm });
    assert.equal(names(r), 'intro groove breakdown build drop peak outro', fps + ' fps, ' + bpm + ' BPM');
  }
});

test('a scene that stays although its story is told begins it again', function () {
  const r = run([[64, 'bd'], [96, 'drop']], 290, { onOver: function (c, a) { c.again(a); } });
  assert.equal(names(r), 'intro groove breakdown drop peak outro intro groove');
  assert.equal(r.last.drops, 0);
});

test('a key back to a scene in its outro: it plays on, with its time anew', function () {
  const c = new StoryClock();
  let s = c.story;
  const step = function (b: number, o: Partial<Heard> = {}): void {
    s = c.update(Object.assign({ time: b * 60 / 128, beatPos: b, bpm: 128, hasSignal: true, breakdown: false, onDrop: false, onBar: b % 4 === 0, onPhrase: b % 16 === 0 }, o));
  };
  for (let b = 0; b <= 648; b++) step(b);
  assert.equal(s.chapter, 'outro');
  c.stay({ time: 649 * 60 / 128, beatPos: 649, bpm: 128, hasSignal: true, breakdown: false, onDrop: false, onBar: false, onPhrase: false });
  for (let b = 650; b <= 1200; b++) { step(b); assert.equal(s.chapter, 'groove'); }
  // and after a drop it is the peak, with its 32 bars anew
  step(1201, { onDrop: true });
  let b = 1202;
  for (; s.chapter !== 'outro'; b++) step(b);
  c.stay({ time: b * 60 / 128, beatPos: b, bpm: 128, hasSignal: true, breakdown: false, onDrop: false, onBar: false, onPhrase: false });
  for (const end = b + 120; ++b < end;) { step(b); assert.equal(s.chapter, 'peak'); }
});

test('the decks fall silent in the sixth minute of a groove: the five minutes count anew', function () {
  const c = new StoryClock();
  const groove: Told = { chapter: 'groove', p: 0.5, beatsIn: 700, beatsLeft: 700, toDrop: null, drops: 0, vocal: 0 };
  let s = c.story;
  for (let b = 0; b <= 1500; b++) {
    s = c.update({ time: b * 60 / 128, beatPos: b, bpm: 128, hasSignal: true, breakdown: false, onDrop: false, onBar: b % 4 === 0, onPhrase: b % 16 === 0 }, b < 800 ? groove : null);
    if (b < 800 + 640) assert.equal(s.chapter, b < 16 ? 'intro' : 'groove', 'at beat ' + b);
  }
  assert.equal(s.chapter, 'outro');
});

test('a show that is leaving runs its last chapter out: no new chapter, no jump, never past its end', function () {
  const c = new StoryClock();
  c.update({ time: 0, beatPos: 0, bpm: 128, hasSignal: true, breakdown: false, onDrop: true, onBar: true, onPhrase: true });
  let was = c.story;
  for (let i = 0; i < 40; i++) {
    const s = c.coast(0.5);
    assert.ok(!s.entered && s.chapter === 'drop' && s.p >= was.p && s.p <= 1 && s.beatsLeft! >= 0);
    was = s;
  }
  assert.equal(was.p, 1); assert.equal(was.beatsLeft, 0); assert.equal(was.beatsIn, 20);
});

// ---- From the decks: what the track's map says at the deck's position (a made-up map; story/map.ts has its own tests) ----
type Told = NonNullable<Parameters<StoryClock['update']>[1]>;
const MAP: Array<[Chapter, number, number]> = [['intro', 0, 64], ['groove', 64, 128], ['breakdown', 128, 192], ['build', 192, 208], ['drop', 208, 224],
  ['peak', 224, 320], ['breakdown', 320, 352], ['build', 352, 354], ['drop', 354, 370], ['peak', 370, 450], ['outro', 450, 600]];
function toldAt(pos: number): Told {
  const m = MAP.filter(function (c) { return pos >= c[1] && pos < c[2]; })[0] || MAP[MAP.length - 1];
  const drop = MAP.filter(function (c) { return c[0] === 'drop' && c[1] > pos; })[0];
  return { chapter: m[0], p: Math.min(1, (pos - m[1]) / (m[2] - m[1])), beatsIn: pos - m[1], beatsLeft: Math.max(0, m[2] - pos), toDrop: drop ? drop[1] - pos : null, toBreak: null,
    drops: MAP.filter(function (c) { return c[0] === 'drop' && c[1] <= pos; }).length, vocal: 0 };
}
/** A clock fed by hand, one frame of 1/30 beat at a time, with the claims that hold on every frame. */
class Deck {
  c = new StoryClock(); b = 0; pos = 0; was: Story | null = null; entries = 0; bd = false;
  /** The story follows a deck this many beats after it (SURE_MS in decks.ts). */
  late = 0;
  frame(decks: boolean, o: Partial<Heard> = {}): Story {
    this.b += 1 / 30; this.pos += 1 / 30;
    const whole = Math.floor(this.b + 1e-9), on = whole > Math.floor(this.b - 1 / 30 + 1e-9);
    const s = this.c.update(Object.assign({ time: this.b * 60 / 128, beatPos: this.b, bpm: 128, hasSignal: true, breakdown: this.bd, onDrop: false, onBar: on && whole % 4 === 0, onPhrase: on && whole % 16 === 0 }, o), decks ? toldAt(this.pos - this.late) : null);
    assert.ok(s.p >= 0 && s.p <= 1 && s.beatsIn >= -1e-9, s.chapter + ' p ' + s.p + ' in ' + s.beatsIn);
    assert.equal(s.entered, !this.was || this.was.chapter !== s.chapter, 'entered exactly when the chapter changes, at ' + this.pos.toFixed(1));
    assert.equal(s.source, decks ? 'decks' : 'microphone');
    if (s.entered) this.entries++;
    this.was = s;
    return s;
  }
  beats(n: number, decks: boolean, each?: (s: Story, was: Story) => void): void {
    for (let i = 0; i < Math.round(n * 30); i++) { const w = this.was; const s = this.frame(decks); if (each && w) each(s, w); }
  }
}

// The scene changes when the new deck is the tempo master (decks.ts): by then its track is often past its own intro
const COMES_IN: { at: number; want: string }[] = [
  { at: 0, want: 'intro@0 groove@64' },
  { at: 40, want: 'intro@40 groove@64 breakdown@128' },     // as long as the track's own lasts
  { at: 50, want: 'intro@50 groove@66 breakdown@128' },     // and 16 beats at the least: the groove's line does not cut it short
  { at: 63, want: 'intro@63 groove@79 breakdown@128' },
  { at: 64, want: 'intro@64 groove@80 breakdown@128' },     // the track grooves: the scene has its 16 beats
  { at: 90, want: 'intro@90 groove@106 breakdown@128' },
  { at: 104, want: 'intro@104 groove@120 breakdown@128' },
  { at: 109, want: 'intro@109 breakdown@128' },             // not a groove of a few beats: the intro goes on to the line
  { at: 112, want: 'intro@112 breakdown@128' },
  { at: 120, want: 'intro@120 breakdown@128' },             // fewer to the next line: what is left, and the breakdown on its line
  { at: 127, want: 'intro@127 breakdown@128' },
  { at: 130, want: 'breakdown@130 build@192' },             // any other chapter: there
  { at: 200, want: 'build@200 drop@208' },
  { at: 212, want: 'drop@212 peak@224' },
  { at: 230, want: 'peak@230 breakdown@320' },
  { at: 460, want: 'outro@460' },
];
for (const r of COMES_IN) for (const late of [0, 0.17]) test('decks: a scene that comes in at beat ' + r.at + ' of its track' + (late ? ', told a moment late' : '') + ': ' + r.want, function () {
  const d = new Deck(), got: string[] = [];
  d.pos = r.at + late; d.late = late;
  const n = r.want.split(' ').length, end = MAP.filter(function (c) { return c[1] > r.at; }).map(function (c) { return c[1]; });
  let was: Story | null = null;
  for (let i = 0; i < 30 * 100 && got.length <= n; i++) {
    const s = d.frame(true);
    if (s.entered) got.push(s.chapter + '@' + Math.round(d.pos));
    if (was && !s.entered) assert.ok(s.p >= was.p && s.beatsIn >= was.beatsIn, 'forward only');
    if (s.chapter === 'intro') {
      if (!was) assert.ok(s.p < 0.01 && s.beatsIn < 0.1, 'it begins at its beginning: p ' + s.p);
      if (!was && r.at < 48) assert.ok(Math.abs(s.beatsLeft! - (64 - r.at)) < 0.3, 'and lasts as long as the track\'s: ' + s.beatsLeft);
      assert.ok(Math.abs(s.beatsIn / (s.beatsIn + s.beatsLeft!) - s.p) < 0.03, 'p, the beats in and the beats left are of one intro: ' + s.p + ', ' + s.beatsIn + ' and ' + s.beatsLeft);
    } else if (was && was.chapter === 'intro') assert.ok(was.p > 0.95, 'and is told to its end: ' + was.p);
    was = s;
  }
  assert.equal(got.slice(0, n).join(' '), r.want);
  assert.ok(end.length || got.length === 1);
});

test('decks: the intro a scene has late is over at a jump out of the groove, and does not come again', function () {
  const d = new Deck();
  d.pos = 70;
  d.beats(5, true);
  assert.equal(d.was!.chapter, 'intro');
  d.pos = 209; d.frame(true);
  assert.equal(d.was!.chapter, 'drop');
  d.pos = 72; d.frame(true);
  assert.equal(d.was!.chapter, 'groove');
  // a cue inside the groove: it goes on, and ends with the line that is nearer now
  const e = new Deck();
  e.pos = 70;
  e.beats(4, true);
  e.pos = 120;
  e.beats(1, true);
  assert.deepEqual([e.was!.chapter, Math.round(e.was!.beatsLeft!)], ['intro', 7]);
  e.beats(7.1, true);
  assert.equal(e.was!.chapter, 'breakdown');
});

// (found on a real track: the scene's intro kept the length the track's had before the cue)
const CUES_ON: { after: number; to: number; want: string }[] = [
  { after: 20, to: 60, want: 'intro groove@64' },      // it has had its 16 beats: the groove comes on its line
  { after: 20, to: 40, want: 'intro groove@64' },
  { after: 4, to: 60, want: 'intro groove@72' },       // it has not: what is left of them
  { after: 4, to: 126, want: 'intro breakdown@128' },  // and no other line waits for it
  { after: 20, to: 70, want: 'intro groove@70' },      // over the groove's line: the same
  { after: 4, to: 70, want: 'intro groove@82' },
];
for (const r of CUES_ON) test('decks: a cue forward in the track\'s intro, ' + r.after + ' beats after the scene came in, to beat ' + r.to + ': ' + r.want, function () {
  const d = new Deck(), got: string[] = [];
  d.pos = 10;
  const each = function (s: Story): void { if (s.entered) got.push(s.chapter + (s.chapter === 'intro' ? '' : '@' + Math.round(d.pos))); };
  each(d.frame(true));
  d.beats(r.after, true, each);
  d.pos = r.to;
  d.beats(28, true, each);
  assert.equal(got.join(' '), r.want);
});

// The scene's own intro, the one of its track, and the microphone's are one state: whatever tells the story, in whatever
// order, every frame has a story, and its chapter is the map's. It may differ in two ways only: the scene still has its
// own 16 beats, or the microphone has led it out of its intro and the track is still in its own.
const ORDERS: { [key: string]: (d: Deck) => void } = {
  'the decks play 6 beats': function (d) { d.beats(6, true); },
  'the cable is out for 6 beats': function (d) { d.beats(6, false); },
  'the cable is out for 20 beats': function (d) { d.beats(20, false); },
  'a cue back to beat 10': function (d) { d.pos = 10; d.beats(3, true); },
  'a cue on to beat 40': function (d) { d.pos = 40; d.beats(3, true); },
  'a cue on to beat 80': function (d) { d.pos = 80; d.beats(3, true); },
  'another track from its start': function (d) { d.beats(1, false); d.pos = 0; d.beats(3, true); },
  'the breakdown': function (d) { d.pos = 140; d.beats(3, true); },
};
for (const from of [0, 30, 70]) test('the scene comes in at beat ' + from + ', then any four things in any order: every frame has a story, and its chapter is the map\'s', function () {
  const names = Object.keys(ORDERS);
  for (let n = 0; n < Math.pow(names.length, 4); n++) {
    const row = [0, 1, 2, 3].map(function (i) { return names[Math.floor(n / Math.pow(names.length, i)) % names.length]; });
    const d = new Deck(), update = d.c.update.bind(d.c);
    let was: Story | null = null, out = false;       // out: the microphone has led it out of its intro, and the track is still in its own
    d.c.update = function (a: Heard, told: Told | null = null): Story {
      const s = update(a, told), where = row.join(', ') + ': at beat ' + d.pos.toFixed(1) + ', ' + d.b.toFixed(1) + ' beats after the scene came in: ';
      if (!told) out = out || s.chapter !== 'intro';
      else {
        if (told.chapter !== 'intro') out = false;
        const own = s.chapter === 'intro' && told.chapter === 'groove' && d.b < INTRO_BEATS + 4;
        if (s.chapter !== told.chapter && !own && !(out && s.chapter === 'groove')) assert.fail(where + s.chapter + ', and the map says ' + told.chapter);
        if (was && was.source === 'microphone' && was.chapter !== 'intro' && s.chapter === 'intro') assert.fail(where + 'a second intro as the decks are back');
      }
      if (![s.p, s.beatsIn, s.beatsLeft || 0].every(isFinite)) assert.fail(where + 'p ' + s.p + ', beats ' + s.beatsIn + ' and ' + s.beatsLeft);
      return was = s;
    };
    d.pos = from;
    d.beats(2, true);
    for (const what of row) ORDERS[what](d);
  }
});

test('decks: wherever the deck jumps, the right chapter on the next frame, entered once, and no intro again', function () {
  const d = new Deck();
  d.beats(10, true);
  for (const to of [130, 40, 209, 355, 1, 599, 200, 352.5, 100, 353.9, 700, 64]) {
    const from: Chapter = d.was!.chapter, before = d.entries;
    d.pos = to;
    const s = d.frame(true), t = toldAt(d.pos);
    assert.deepEqual([s.chapter, s.p, s.drops, s.toDrop, s.beatsIn], [t.chapter, t.p, t.drops, t.toDrop, t.beatsIn], 'at ' + to);
    assert.equal(d.entries - before, from === t.chapter ? 0 : 1);
    if (from !== t.chapter) assert.equal(s.from, from);
  }
  assert.ok(!d.c.over);
});

test('decks: a loop of a bar round a chapter\'s edge, and hours of the outro: the map\'s word, and no microphone rule ends the scene', function () {
  const d = new Deck();
  d.pos = 126;
  for (let i = 0; i < 8; i++) { d.beats(4, true); d.pos = 126; }
  assert.equal(d.entries, 1 + 2 * 8 - 1, 'in and out of the breakdown with the loop');
  d.pos = 460;
  d.beats(1500, true);
  assert.ok(d.was!.chapter === 'outro' && d.was!.p === 1 && !d.c.over);
});

test('the decks take over a scene under way: no step back, the same chapter still reaches its end, and no second intro', function () {
  for (const heard of [4, 30, 90]) for (const at of [2, 40, 62, 66, 100, 127, 140, 215, 300, 460]) {
    const d = new Deck();
    d.beats(heard, false);
    const mic = d.was!;
    d.pos = at;
    const s = d.frame(true), t = toldAt(d.pos), where = heard + ' beats heard, the deck at ' + at;
    const want = t.chapter === 'intro' && mic.chapter !== 'intro' ? 'groove' : t.chapter;
    assert.equal(s.chapter, want, where);
    if (want === mic.chapter) { assert.ok(s.p >= mic.p - 1e-9 && s.p - mic.p < 0.1, where + ': p ' + mic.p.toFixed(3) + ' -> ' + s.p.toFixed(3)); assert.ok(s.beatsIn >= mic.beatsIn - 1e-9, where); }
    // to the end of that chapter, and well into the next
    const here = d.entries;
    let top = 0;
    d.beats(260, true, function (n, w) {
      if (n.chapter === w.chapter) { assert.ok(n.p >= w.p - 1e-9 && n.beatsIn >= w.beatsIn - 1e-9, where + ': back at ' + d.pos.toFixed(1)); if (d.entries === here) top = n.p; }
      assert.ok(n.chapter !== 'intro' || want === 'intro', where + ': an intro again');
    });
    if (want !== 'outro') assert.ok(top > 0.95, where + ': ' + want + ' only reached ' + top.toFixed(2));
  }
});

test('the decks fall silent in any chapter: the microphone goes on in it, forward only, and does not end the scene at once', function () {
  for (const at of [20, 100, 160, 200, 212, 300, 353, 440, 560]) {
    const d = new Deck();
    if (at === 20) d.beats(20, true); // from its first beat on
    d.pos = at;
    d.beats(1, true);
    const deck = d.was!, where = 'silent at ' + at;
    d.bd = deck.chapter === 'breakdown' || deck.chapter === 'build';
    const s = d.frame(false);
    if (at === 20) assert.equal(s.chapter, 'groove', where + ': the track\'s long intro is a groove to the microphone');
    else if (at === 100) assert.equal(s.chapter, 'intro', where + ': the scene has only just come in');
    else if (deck.chapter === 'build') assert.equal(s.chapter, 'breakdown', where + ': nobody hears a build');
    else { assert.equal(s.chapter, deck.chapter, where); assert.ok(s.p >= deck.p && s.drops === deck.drops, where); }
    d.beats(15, false, function (n, w) { if (n.chapter === w.chapter) assert.ok(n.p >= w.p, where); assert.ok(!d.c.over, where + ': taken for told'); });
    if (at === 560) { d.beats(20, false); assert.ok(d.c.over, 'an outro of the microphone\'s length later it hands over'); }
  }
});

test('the decks fall silent in a build that falls into a breakdown: to the ear that is a groove, and its kick is no drop', function () {
  for (const drops of [0, 1]) {
    const c = new StoryClock(), heard: string[] = [];
    for (let i = 0; i < 30 * 40; i++) {
      const b = i / 30, on = i % 30 === 0;
      const s = c.update({ time: b * 60 / 128, beatPos: b, bpm: 128, hasSignal: true, breakdown: false, onDrop: false, onBar: on && b % 4 === 0, onPhrase: on && b % 16 === 0 },
        b < 20 ? { chapter: b < 8 ? 'groove' : 'build', p: b < 8 ? 0.9 : (b - 8) / 32, beatsIn: b < 8 ? 60 + b : b - 8, beatsLeft: b < 8 ? 8 - b : 40 - b, toDrop: 200 - b, toBreak: 40 - b, drops, vocal: 0 } : null);
      if (heard[heard.length - 1] !== s.chapter) heard.push(s.chapter);
      assert.equal(s.drops, drops, 'at beat ' + b);
    }
    assert.deepEqual(heard, ['intro', 'build', drops ? 'peak' : 'groove']);
  }
});

test('the stats say what comes at the end of a build: a drop, or the breakdown it falls into', function () {
  const s = Object.assign({}, STORY_AT_REST, { chapter: 'build', p: 0.5, beatsIn: 16, beatsLeft: 15.5, toDrop: 15.5, source: 'decks' }) as Story;
  assert.match(storyText(s), /^BUILD 50% .* · drop in 16 · /);
  const falls = storyText(Object.assign({}, s, { toBreak: 15.5, toDrop: 211.5 }));
  assert.match(falls, /^BUILD 50% .* · breakdown in 16 · /);
  assert.doesNotMatch(falls, /drop in/);
});

test('a cable that comes and goes every two seconds: chapters do not flicker', function () {
  const d = new Deck();
  d.pos = 66;
  for (let i = 0; i < 12; i++) d.beats(4.3, i % 2 === 0, function (n, w) { if (n.chapter === w.chapter) assert.ok(n.p >= w.p - 1e-9); });
  assert.deepEqual([d.entries, d.was!.chapter], [2, 'groove'], 'its intro, and then the groove, whoever tells it');
});
