// The decks, the map, the story clock and the director together, on the made-up booth: what a scene is told each frame
// while decks jump, blend, come late and fall silent (the plan's review focus, end to end).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/visualizer/director';
import { Scene } from '../src/visualizer/scene';
import { HAND_OVERS, styleOf } from '../src/visualizer/transitions';
import { Chapter, Story } from '../src/visualizer/story';
import { buildMap } from '../src/visualizer/story/map';
import { at, Booth, TRACK, track } from './booth';

const NAMES = ['Horizon', 'Sign', 'Black Hole', 'Lattice', 'Nixie'];
const MAP = buildMap(TRACK);
function first(chapter: Chapter): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[0].fromBeat; }

/** A booth whose page is the real one but for the pictures. `seen` is every frame's story of the show on screen. */
class Page extends Booth {
  scenes: Scene[] = NAMES.map(function (name): Scene {
    return { name, kind: 'both', scene: null as never, camera: null as never, bloom: 1, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
  });
  director = new Director(this.scenes, 0, 5);
  seen: { scene: string; story: Story }[] = [];
  left: { scene: string; story: Story }[] = [];
  constructor(pairing: { [id: string]: string } = {}) { super(pairing); this.show = this.director; }
  frame(dt = 1 / 60): void {
    super.frame(dt);
    this.director.update(this.a, this.lead);
    const s = this.story;
    assert.ok(s.p >= 0 && s.p <= 1 && isFinite(s.beatsIn) && s.beatsIn >= 0, JSON.stringify(s));
    if (!this.director.cur.unseen) this.seen.push({ scene: this.on1, story: s }); // from its first frame on the screen
    if (this.director.prev) this.left.push({ scene: this.director.prev.scene.name, story: this.director.prev.frame.story });
  }
  get on1(): string { return this.director.cur.scene.name; }
  get story(): Story { return this.director.cur.frame.story; }
  /** The chapters entered since frame `from`, in order. */
  entered(from = 0): string[] { return this.seen.slice(from).filter(function (x) { return x.story.entered; }).map(function (x) { return x.story.chapter; }); }
}

test('one track is one scene and one story: every chapter of the map once, in order', function () {
  const b = new Page({ 'A|nobody|167': 'blackhole' });
  b.load(1, track('A'), { playing: true, onAir: true });
  b.beats(TRACK.beats.length - 4);
  const from = b.seen.findIndex(function (x) { return x.scene === 'Black Hole'; });
  assert.ok(from >= 0 && from < 60 * 20);
  assert.ok(b.seen.slice(from).every(function (x) { return x.scene === 'Black Hole' && x.story.source === 'decks'; }));
  assert.deepEqual(b.entered(from), MAP.chapters.map(function (c) { return c.chapter; }));
});

test('focus 1: after a jump the scene is in the right chapter at once, entered once; no intro plays again', function () {
  const b = new Page();
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('groove') + 8) });
  b.run(12);
  for (const to of ['drop', 'breakdown', 'peak', 'build', 'groove', 'outro', 'groove'] as Chapter[]) {
    const n = b.seen.length;
    b.cue(1, first(to) + 1);
    b.run(0.12);
    assert.equal(b.story.chapter, to, 'at once: a tenth of a second');
    b.run(1);
    assert.deepEqual(b.entered(n), [to]);
  }
  assert.equal(new Set(b.seen.slice(-400).map(function (x) { return x.scene; })).size, 1);
});

test('focus 2: the map comes late: from the microphone to the decks with no step back', function () {
  // each row: where the track is when its data comes, after how long
  for (const [beat, late] of [[4, 20], [first('groove') + 10, 25], [first('breakdown') - 60, 14]]) {
    const b = new Page();
    b.load(1, null, { playing: true, onAir: true, ms: at(beat) });
    b.run(late);
    assert.equal(b.story.source, 'microphone');
    const scene = b.on1, n = b.seen.length;
    b.data(1, track('A'));
    b.beats(100);
    assert.equal(b.story.source, 'decks');
    assert.ok(b.seen.slice(n).every(function (x) { return x.scene === scene; }), 'the scene stays');
    let was = b.seen[n - 1].story;
    for (const x of b.seen.slice(n)) {
      if (was.chapter !== 'intro') assert.notEqual(x.story.chapter, 'intro', 'the intro does not come again');
      if (x.story.chapter === was.chapter) assert.ok(x.story.p >= was.p - 1e-9, x.story.chapter + ' stepped back from ' + was.p + ' to ' + x.story.p);
      was = x.story;
    }
  }
});

test('focus 3: a blend is one change of scene, called off it is the old one again; a leaving scene never hears the new track', function () {
  const b = new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('outro') - 38) });
  b.beats(40);
  assert.equal(b.on1, 'Horizon');
  b.left = [];
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(0) }); b.set(1, { onAir: false });
  b.beats(60);
  assert.equal(b.on1, 'Sign');
  assert.deepEqual(b.entered(b.seen.findIndex(function (x) { return x.scene === 'Sign'; })), ['intro', 'groove'], 'its story begins with its own track');
  assert.equal(b.director.prev, null, 'the change is over');
  assert.ok(b.left.length > 60 && b.left.every(function (x) { return x.scene === 'Horizon' && x.story.chapter !== 'intro'; }));
  b.set(1, { onAir: true });
  b.set(2, { onAir: false });
  b.beats(50);
  assert.equal(b.on1, 'Horizon');
  assert.equal(b.lead!.analysis.title, 'A');
  assert.ok(b.seen.every(function (x) { return x.story.entered === false || x.story.from !== x.story.chapter; }));
});

test('he mixes on the drop: the new track\'s scene is on the screen within a beat of it, in its drop', function () {
  const b = new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('drop') + 6) });
  b.beats(20);
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(first('drop') - 24) });
  b.beats(23.5);
  assert.deepEqual([b.on1, b.story.chapter, b.director.change], ['Horizon', 'peak', null]);
  const n = b.seen.length;
  let drops = 0;
  b.beats(1.8, function () { if (b.a.onDrop) drops++; });
  assert.deepEqual([b.on1, b.story.chapter, b.story.drops > 0, b.director.prev, drops], ['Sign', 'drop', true, null, 1]);
  assert.deepEqual(b.entered(n), ['drop']);
  b.beats(20);
  assert.equal(b.story.chapter, 'peak');
});

test('focus 4: a build of two bars, a breakdown of minutes, a track with none of it', function () {
  const rows: [Chapter, number][][] = [
    [['intro', 1], ['breakdown', 5], ['build', 30], ['drop', 31]],
    [['intro', 1], ['breakdown', 2]],
    [['groove', 1]],
    [['intro', 1], ['build', 2], ['drop', 4], ['breakdown', 8], ['build', 9], ['drop', 10], ['outro', 14]],
  ];
  for (const r of rows) {
    const b = new Page();
    b.decks.setLocal({}, [{ id: 'A|nobody|167', starts: r.map(function (x) { return { chapter: x[0], bar: x[1] }; }) }]);
    b.load(1, track('A'), { playing: true, onAir: true });
    b.run(100); // frame() holds p to 0..1 and every number finite
    assert.equal(b.lead!.map.source, 'corrected');
  }
});

test('focus 5: the cable is pulled in a breakdown: the story goes on by ear in it, and by the decks when they are back', function () {
  const b = new Page({ 'A|nobody|167': 'nixie' });
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('breakdown') - 24) });
  b.beats(34);
  assert.deepEqual([b.story.chapter, b.story.source, b.on1], ['breakdown', 'decks', 'Nixie']);
  b.alive = false;
  b.ear = { breakdown: true };
  const n = b.seen.length;
  b.run(2);
  assert.deepEqual([b.story.chapter, b.story.source], ['breakdown', 'microphone']);
  b.run(3);
  b.alive = true;
  b.run(1);
  assert.equal(b.story.source, 'decks');
  assert.ok(b.seen.slice(n).every(function (x) { return x.scene === 'Nixie'; }));
  let was = b.seen[n].story;
  for (const x of b.seen.slice(n)) { if (x.story.chapter === was.chapter) assert.ok(x.story.p >= was.p - 1e-9, 'back from ' + was.p + ' to ' + x.story.p); was = x.story; }
});

test('a scene locked by the page\'s address keeps the screen through every hand-over, and follows each track\'s story', function () {
  const b = new Page({ 'B|nobody|167': 'sign' });
  b.director.lock(b.scenes[2], true);
  b.run(3);
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('outro') + 2) });
  b.beats(20);
  assert.deepEqual([b.on1, b.story.chapter], ['Black Hole', 'outro']);
  b.load(2, track('B'), { playing: true, onAir: true }); b.set(1, { onAir: false });
  b.beats(20);
  assert.deepEqual([b.on1, b.story.chapter], ['Black Hole', 'intro']);
});

test('a page opened in the middle of a set: the track\'s scene is there from the first picture, told by its deck', function () {
  const b = new Page({ 'A|nobody|167': 'nixie' });
  b.director.open = false; // the scenes are being made ready
  b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('breakdown') - 8) });
  b.run(8);
  assert.equal(b.seen.length, 0);
  b.director.open = true;
  b.run(1);
  assert.deepEqual([b.seen[0].scene, b.seen[0].story.source, b.seen[0].story.chapter], ['Nixie', 'decks', 'breakdown']);
  assert.ok(b.seen.every(function (x) { return x.scene === 'Nixie'; }));
  assert.equal(b.director.prev, null, 'with no change to look at');
});

test('on a mix on the drop the page flashes once: only the share the hand-over leaves it, none under a show\'s own drop', function () {
  for (const own of [false, true]) for (let seed = 1; seed <= 12; seed++) {
    const b = new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' });
    b.director = new Director(b.scenes, 0, seed);
    b.show = b.director;
    if (own) b.scenes[1].story = { drop: 'own' };
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(first('drop') + 6) });
    b.beats(20);
    b.load(2, track('B'), { playing: true, onAir: true, ms: at(first('drop') - 12) });
    let style = '', flash = NaN;
    b.beats(13, function () { const c = b.director.change; if (b.a.onDrop && c) { style = c.plan.style; flash = b.director.flash; } });
    assert.ok(HAND_OVERS[styleOf(style as never)].energy === 'hard', 'a hard hand-over: ' + style);
    assert.equal(flash, own ? 0 : HAND_OVERS[styleOf(style as never)].flash, style + (own ? ', its own drop' : ''));
  }
});

test('a scene picked with a key stays when the track\'s data comes after it; the next track has its own again', function () {
  const b = new Page({ 'A|nobody|167': 'nixie', 'B|nobody|167': 'sign' });
  b.load(1, null, { playing: true, onAir: true, ms: at(first('outro') - 90) });
  b.run(20);
  b.director.jump(b.scenes[3], b.a); // Shift and an arrow
  b.run(1);
  assert.equal(b.on1, 'Lattice');
  b.data(1, track('A'));
  b.beats(40);
  assert.deepEqual([b.on1, b.story.source], ['Lattice', 'decks']);
  b.load(2, track('B'), { playing: true, onAir: true, ms: at(2) }); b.set(1, { onAir: false });
  b.beats(60);
  assert.equal(b.on1, 'Sign');
});
