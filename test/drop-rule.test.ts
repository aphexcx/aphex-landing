// A breakdown and a drop change the chapter of the story, never the show: whatever is on screen, whatever change is
// under way, however young the show is. (Until 2026-12-24 a drop brought in a new show, and this file held the table of
// when it might not; that rule is gone, and this is its opposite.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/visualizer/director';
import { Kind, Moves, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { AS_IT_IS } from '../src/visualizer/plain';
import { HAND_OVERS, OVER_DROP_FLASH, OWN_DROP_FLASH } from '../src/visualizer/transitions';

function show(name: string, kind: Kind, moves?: Moves): Scene {
  return { name, kind, moves, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
/** Drives a director at 60 frames a second, 128 BPM. */
class Sim {
  t = 0; b = 0; prev = -1e-9; bd = false;
  last!: AudioFrame;
  constructor(public d: Director) { this.step(); }
  step(drop = false): AudioFrame {
    this.t += 1 / 60; this.b += 128 / 3600;
    const bi = Math.floor(this.b), onBeat = bi > Math.floor(this.prev);
    this.prev = this.b;
    if (drop) this.bd = false;
    const a = { time: this.t, dt: 1 / 60, bpm: 128, beatPos: this.b, beatPhase: this.b - bi, beatIndex: bi, beatInBar: bi % 4, barPhase: 0, beat: 0,
      kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: this.bd ? 0.18 : 1, dropFlash: drop ? 1 : 0, micState: 'live', hasSignal: true,
      locked: true, confidence: 1, breakdown: this.bd, onBeat, onKick: false, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0,
      onDrop: drop, onBreakdown: false } as AudioFrame;
    this.last = a;
    this.d.update(a);
    return a;
  }
  beats(n: number): void { const end = this.b + n; while (this.b < end - 1e-9) this.step(); }
  until(pred: () => boolean): void { for (let i = 0; i < 6000 && !pred(); i++) this.step(); assert.ok(pred(), 'the state was reached'); }
}
const own = function (n: number, under: 'cut' | 'fade' | 'add') { return { own: n, under }; };
function cast(): Scene[] {
  return [show('A', 'peak', { exit: { break: own(8, 'fade') } }), show('G', 'break', { arrive: { break: own(12, 'fade') } }), show('K', 'both'), show('Q', 'peak')];
}
const named = function (d: Director, n: string): Scene { return d.scenes.filter(function (s) { return s.name === n; })[0]; };

/** What is on screen when the drop lands; true: a change of show is under way. */
const STATES: Array<{ name: string; change: boolean; reach: (s: Sim) => void }> = [
  { name: 'a show 2 beats old', change: false, reach: function (s) { s.beats(2); } },
  { name: 'a show in its groove', change: false, reach: function (s) { s.beats(40); } },
  { name: 'a show in a breakdown of 10 beats', change: false, reach: function (s) { s.beats(40); s.bd = true; s.beats(10); } },
  { name: 'a show in a breakdown of 100 beats', change: false, reach: function (s) { s.beats(40); s.bd = true; s.beats(100); } },
  { name: 'a rest show locked by a key, in a breakdown', change: false, reach: function (s) { s.d.lock(named(s.d, 'G'), false); s.beats(8); s.bd = true; s.beats(20); } },
  { name: 'a show in its outro', change: false, reach: function (s) { s.step(true); s.until(function () { return s.d.cur.clock.story.chapter === 'outro'; }); s.beats(3); } },
  { name: 'a hand-over, in the leaving show\'s own exit', change: true, reach: function (s) { over(s); s.until(function () { return !!s.d.prev && s.d.prev.frame.exit > 0.5; }); } },
  { name: 'a hand-over, in the MIX', change: true, reach: function (s) { over(s); s.until(function () { return s.d.mix > 0.3; }); } },
  { name: 'a hand-over, in the arriving show\'s own entrance', change: true, reach: function (s) { over(s); s.until(function () { return s.d.mix === 1 && s.d.cur.frame.arrive > 0.3; }); } },
  { name: 'a key\'s change', change: true, reach: function (s) { s.beats(20); s.d.jump(1, s.last); s.beats(0.4); } },
];
/** The decks hand over from A to G. */
function over(s: Sim): void { s.d.lock(named(s.d, 'A'), false); s.beats(20); s.d.lock(null, false); s.d.handOver('G', s.last); s.step(); }

for (const st of STATES) {
  test('a drop, and a breakdown right after it, change no show: ' + st.name, function () {
    for (let seed = 0; seed < 6; seed++) {
      const d = new Director(cast(), 0, seed);
      const s = new Sim(d);
      st.reach(s);
      assert.equal(!!d.change, st.change, 'the state is as the row says');
      const change = d.change, cur = d.cur, prev = d.prev, dir = change ? change.dir : 1;
      const seen = !cur.unseen, was = cur.clock.story, palette = d.paletteName();
      s.step(true);
      assert.equal(d.cur, cur, 'the same show'); assert.equal(d.prev, prev); assert.equal(d.change, change);
      if (change) assert.equal(change.dir, dir, 'a change under way goes on as it was');
      const now = d.cur.frame.story;
      if (seen) assert.deepEqual([now.chapter, now.entered, now.from, now.drops], ['drop', true, was.chapter, was.drops + 1]);
      else assert.deepEqual([now.chapter, now.entered], ['intro', false], 'a show nobody has seen yet has no drop');
      // the bang: an effect over the show; during a change the mixer is taken, and the page's flash is the bang
      assert.equal(d.view.over, !st.change);
      assert.equal(d.flash, st.change ? 1 : HAND_OVERS[d.view.style].flash * OVER_DROP_FLASH);
      if (!st.change) assert.notEqual(d.paletteName(), palette, 'new colours');
      s.bd = true;
      const settled = st.change ? 40 : 14;
      s.beats(settled);
      assert.equal(d.cur, cur, 'and the breakdown after it changes no show');
      assert.equal(d.change, null);
    }
  });
}

test('a show that draws its own bang keeps the page\'s hands off, also while a change goes on', function () {
  for (const during of [false, true]) {
    const shows = cast();
    for (const x of shows) x.story = { drop: 'own' };
    const d = new Director(shows, 0, 2), s = new Sim(d);
    if (during) { over(s); s.until(function () { return d.mix === 1 && !!d.change; }); } else s.beats(40);
    s.step(true);
    assert.equal(d.view.over, false);
    assert.equal(d.flash, OWN_DROP_FLASH);
    assert.equal(d.cur.frame.audio, s.last, 'it hears the sound as it is');
    assert.deepEqual(d.page, AS_IT_IS);
  }
});

test('a locked show whose story is told begins it again, and again: it never leaves and never sticks in its outro', function () {
  const d = new Director(cast(), 0, 2), s = new Sim(d);
  d.lock(named(d, 'K'), true); s.beats(4);
  for (let round = 0; round < 3; round++) {
    s.step(true);
    s.until(function () { return d.cur.clock.story.chapter === 'outro'; });
    const from = s.b;
    s.until(function () { return d.cur.clock.story.chapter === 'intro'; });
    assert.ok(s.b - from <= 17, 'its outro is 4 bars: ' + (s.b - from).toFixed(1));
    assert.deepEqual([d.cur.scene.name, d.change, d.cur.clock.story.drops, d.cur.clock.story.from], ['K', null, 0, 'outro']);
  }
});
