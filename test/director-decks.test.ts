// The director with a deck that leads: the show on screen is told by its own track's map, the leaving one by none,
// and no microphone rule changes a show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/visualizer/director';
import { Lead } from '../src/visualizer/story/decks';
import { Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { buildMap, TrackAnalysis } from '../src/visualizer/story/map';
import { Story } from '../src/visualizer/story';
import { madeUp } from './made-up-tracks';

const BPM = 138;
function show(name: string): Scene {
  return { name, kind: 'both', scene: null as never, camera: null as never, bloom: 1, moves: { exit: { phrase: { own: 8, under: 'fade' } } },
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
const TRACK = madeUp([['drums', 16], ['full', 32], ['pads', 24], ['rise', 8], ['full', 48], ['drums', 16]], { bpm: BPM });
const NEXT = madeUp([['drums', 32], ['full', 32], ['pads', 16], ['rise', 8], ['full', 32]], { bpm: BPM });

/** A deck and a director, 60 frames a second; the beat clock is the deck's. */
class Set1 {
  t = 0; b = 0; last!: AudioFrame; log: Story[] = [];
  d: Director;
  lead: Lead | null = null;
  constructor(names: string[]) { this.d = new Director(names.map(show), 0, 5); }
  play(a: TrackAnalysis, beat: number): void { this.lead = { map: buildMap(a), analysis: a, positionMs: a.beats[0].ms + beat * 60000 / BPM }; }
  get at(): number { return (this.lead!.positionMs - this.lead!.analysis.beats[0].ms) * BPM / 60000; }
  step(): void {
    this.t += 1 / 60; const was = Math.floor(this.b); this.b += BPM / 3600;
    const bi = Math.floor(this.b), on = bi > was;
    const a = { time: this.t, dt: 1 / 60, bpm: BPM, beatPos: this.b, beatPhase: this.b - bi, beatIndex: bi, beatInBar: bi % 4, barPhase: 0, beat: 0, kick: 0, bass: 0,
      mid: 0, high: 0, level: 0, intensity: 1, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: on, onKick: false,
      onBar: on && bi % 4 === 0, onPhrase: on && bi % 16 === 0, onDrop: false, onBreakdown: false } as AudioFrame;
    this.last = a;
    if (this.lead) this.lead.positionMs += 1000 / 60;
    this.d.update(a, this.lead);
    this.log.push(this.d.cur.frame.story);
  }
  beats(n: number, each?: () => void): void { const end = this.b + n; while (this.b < end) { this.step(); if (each) each(); } }
}

test('a whole track from the deck: every chapter of its map in order, one show, one bang on its drop, the outro held', function () {
  const s = new Set1(['A', 'B', 'C']);
  s.play(TRACK, 0);
  const show0 = s.d.cur.scene;
  let bangs = 0, was = false;
  s.beats(144 * 4 + 400, function () {
    assert.equal(s.d.cur.scene, show0); assert.equal(s.d.change, null);
    const now = s.d.view.over;
    if (now && !was) { bangs++; assert.equal(s.d.cur.frame.story.chapter, 'drop'); }
    was = now;
  });
  const chapters = s.log.filter(function (x) { return x.entered; }).map(function (x) { return x.chapter; });
  assert.deepEqual(chapters, s.lead!.map.chapters.map(function (c) { return c.chapter; }));
  assert.ok(chapters.indexOf('build') > 0 && chapters.indexOf('drop') > 0);
  assert.equal(bangs, chapters.filter(function (c) { return c === 'drop'; }).length);
  assert.equal(s.log[s.log.length - 1].chapter, 'outro');
  assert.ok(s.log.every(function (x) { return x.source === 'decks'; }));
});

test('the lead passes: the old show keeps its own chapter through its exit, the new one begins its intro as it is seen', function () {
  const s = new Set1(['A', 'B', 'C']);
  s.d.lock(s.d.scenes[0], true); s.step(); s.beats(4); s.d.lock(null, false);
  s.play(TRACK, 132 * 4);
  s.beats(8);
  assert.equal(s.d.cur.frame.story.chapter, 'outro');
  s.play(NEXT, 16);
  assert.equal(s.d.handOver('b', s.last), true);
  let out = 0, seen = false, p = 0;
  s.beats(40, function () {
    const prev = s.d.prev;
    if (prev) { out++; const st = prev.frame.story; assert.equal(st.chapter, 'outro'); assert.ok(!st.entered && st.p >= p); p = st.p; }
    const cur = s.d.cur.frame.story;
    if (s.d.mix > 0 && !seen) { seen = true; assert.deepEqual([cur.chapter, cur.entered, cur.from, cur.source], ['intro', true, null, 'decks']); assert.ok(cur.beatsIn < 1 && cur.p < 0.05, 'from its beginning, also where the track is half through its own'); }
  });
  assert.ok(out > 100 && seen);
  assert.deepEqual([s.d.change, s.d.cur.scene.name], [null, 'B']);
});

test('the new track is pulled out in the middle of the exit: the old show is back, told by its own track again', function () {
  const s = new Set1(['A', 'B', 'C']);
  s.play(TRACK, 60 * 4);
  s.beats(8);
  const old = s.d.cur.scene, at = s.at;
  s.play(NEXT, 0);
  s.d.handOver(null, s.last);
  s.beats(5);
  assert.ok(s.d.prev && s.d.prev.scene === old);
  s.play(TRACK, at + 5);
  s.d.handOver(old.name, s.last);
  s.beats(8);
  assert.deepEqual([s.d.change, s.d.cur.scene], [null, old]);
  const st = s.d.cur.frame.story, m = s.lead!.map.chapters.filter(function (c) { return c.fromBeat <= s.at && c.toBeat > s.at; })[0];
  assert.equal(st.chapter, m.chapter);
  assert.ok(Math.abs(st.beatsIn - (s.at - m.fromBeat)) < 0.2);
});

test('a cue into the middle of a drop: the drop chapter, no bang and no new colours', function () {
  const s = new Set1(['A']);
  s.play(TRACK, 100);
  s.beats(4);
  const drop = s.lead!.map.chapters.filter(function (c) { return c.chapter === 'drop'; })[0].fromBeat, colours = s.d.paletteName();
  s.play(TRACK, drop + 6);
  s.step();
  assert.equal(s.d.cur.frame.story.chapter, 'drop'); assert.equal(s.d.cur.frame.story.entered, true);
  assert.equal(s.d.view.over, false); assert.equal(s.d.paletteName(), colours);
});

test('the decks fall silent for good in a peak: the microphone ends the scene 32 bars later, not at once', function () {
  const s = new Set1(['A', 'B']);
  s.play(TRACK, 0);
  const peak = s.lead!.map.chapters.filter(function (c) { return c.chapter === 'peak'; })[0].fromBeat;
  s.play(TRACK, peak + 100);
  s.beats(8);
  s.lead = null;
  const from = s.b;
  while (!s.d.change && s.b < from + 400) s.step();
  assert.ok(s.b - from >= 128 && s.b - from <= 128 + 32 + 1, 'handed over ' + (s.b - from).toFixed(1) + ' beats after the decks went');
});
