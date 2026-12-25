// The hints of a scene over another one (hints.ts): when there is one, whose, and how strong, on the made-up booth with the real
// Decks and the real Director; and what every scene's own hint has to keep to.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Director } from '../src/visualizer/director';
import { FADE, GLSL_HINT, GONE, GROW, Hints, OFF, REST } from '../src/visualizer/hints';
import { Hint, HintFrame, Scene } from '../src/visualizer/scene';
import { MIXED_SEC, RELEASE_SEC } from '../src/visualizer/story/decks';
import { Chapter } from '../src/visualizer/story';
import { readyText } from '../src/visualizer/warmup';
import { at, Booth, MAP, track } from './booth';
import { SCENES } from './scenes';

function first(chapter: Chapter): number { return MAP.chapters.filter(function (c) { return c.chapter === chapter; })[0].fromBeat; }
const OUTRO = first('outro'), DROP = first('drop');

// ---------------------------------------------------------------------------
// When there is a hint, whose it is, and how strong

const NAMES = ['Horizon', 'Sign', 'Black Hole', 'Lattice', 'Nixie'];
/** One frame of the page, as far as a hint goes. */
interface Seen { t: number; beat: number; what: string; level: number; told: number; own: HintFrame['own'] | null; on: string; mix: number; leaves: string; exit: number }

/** The page but for its pictures: the made-up booth, the real decks, director and hints. Every scene has a hint that only counts. */
class Page extends Booth {
  scenes: Scene[] = NAMES.map((name): Scene => {
    const hint: Hint = { scene: new THREE.Scene(), camera: null as never, enter: () => { this.entered.push(name); }, update: () => { if (this.bad === name) throw new Error('no'); } };
    return { name, kind: 'both', scene: null as never, camera: null as never, bloom: 1, hint, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
  });
  director = new Director(this.scenes, 0, 5);
  hints = new Hints();
  entered: string[] = [];
  bad = '';
  seen: Seen[] = [];
  constructor(pairing: { [id: string]: string } = { 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'blackhole' }) { super(pairing); this.show = this.director; }
  frame(dt = 1 / 60): void {
    super.frame(dt);
    const d = this.director;
    d.update(this.a, this.lead);
    this.hints.update(this.a, this.decks.coming, this.decks.leaving, d, d.cur.frame.colors);
    const n = this.hints.now;
    this.seen.push({ t: this.t, beat: this.a.beatPos, what: n ? n.scene.name + ' ' + n.frame.side : '', level: n ? n.frame.level * n.seen : 0, told: n ? n.frame.level : 0, own: n ? n.frame.own : null, on: d.cur.scene.name, mix: d.mix, leaves: d.prev ? d.prev.scene.name : '', exit: d.prev ? d.prev.frame.exit : 0 });
  }
  /** Every hint there was from frame `from` on, in order, once each. */
  shown(from = 0): string[] { return this.seen.slice(from).map(function (s) { return s.what; }).filter(function (w, i, all) { return w && w !== all.slice(0, i).reverse().filter(Boolean)[0]; }); }
  get what(): string { return this.seen[this.seen.length - 1].what; }
  get level(): number { return this.seen[this.seen.length - 1].level; }
  hold(): void { /* whatever happened: what must be true of every frame */
    let was: Seen | null = null;
    for (const s of this.seen) {
      assert.ok(s.level >= 0 && s.level <= 1, 'a level of ' + s.level);
      if (s.what) {
        const [, name] = /^(.*) (coming|leaving)$/.exec(s.what)!;
        const share = s.on === name ? s.mix : s.leaves === name ? 1 - Math.max(s.mix, s.exit) : 0;
        assert.ok(share < 0.5, name + ' hints while it is ' + share.toFixed(2) + ' of the picture');
      }
      // nothing comes or goes in one frame, but where the picture itself changes
      if (was && Math.abs(s.mix - was.mix) < 0.1 && Math.abs(s.exit - was.exit) < 0.1) assert.ok(Math.abs(s.level - was.level) < 0.03 + 2.1 * Math.max(Math.abs(s.mix - was.mix), Math.abs(s.exit - was.exit)), was.what + ' ' + was.level.toFixed(2) + ' to ' + s.what + ' ' + s.level.toFixed(2) + ' in one frame at ' + s.t.toFixed(1) + ' s');
      // what a hint is told only ever goes one way: a coming one's level up, until it is called off, a leaving one's down from the whole
      if (was && was.what === s.what && s.what.endsWith('leaving')) assert.ok(s.told <= was.told + 1e-9, 'a leaving one comes up again: ' + was.told + ' to ' + s.told);
      if (s.what.endsWith('leaving') && (!was || was.what !== s.what) && !this.again) assert.ok(s.told > 0.99, 'it begins whole: ' + s.told);
      was = s;
    }
  }
  /** (a row in which a hint goes out of the picture and is there again) */
  again = false;
}
const on = { playing: true, onAir: true };
/** Deck 1 plays track A from this beat, and has the screen; what was shown on the way there does not count. */
function led(from: number, p = new Page()): Page { p.load(1, track('A'), Object.assign({}, on, { master: true, ms: at(from) - 9000 })); p.run(9); p.seen.length = 0; p.entered.length = 0; return p; }

interface Evening { name: string; run(p: Page): void; shown: string[]; from?: number; page?: () => Page; }
const EVENINGS: Evening[] = [
  { name: 'a mix over the outro: the new scene hints, the scene changes, the old one lingers', from: OUTRO - 24, shown: ['Sign coming', 'Horizon leaving'], run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) }));
    p.run(MIXED_SEC - 0.1);
    assert.equal(p.what, '', 'a flick of the fader is no mix');
    p.beats(GROW + 3);
    assert.deepEqual([p.what, p.level], ['Sign coming', 1], 'whole after four bars');
    p.beats(8);
    assert.equal(p.director.cur.scene.name, 'Horizon', 'the picture is the old track\'s');
    p.set(2, { master: true });
    p.beats(60);
    assert.deepEqual([p.director.cur.scene.name, p.what], ['Sign', 'Horizon leaving']);
    assert.ok(Math.abs(p.level - REST * REST * (3 - 2 * REST)) < 0.01, 'a rest of it, as long as the old deck is heard: ' + p.level);
    p.set(1, { playing: false });
    p.run(RELEASE_SEC); p.beats(GONE + 1);
    assert.equal(p.what, '');
  } },
  { name: 'the old scene has a long exit of its own: the coming hint stays through it, then the other lies over what is left', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO - 20, run: function (p) {
    p.scenes[0].moves = { exit: { phrase: { own: 12, under: 'fade' } } };
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(33);
    const n = p.seen.length;
    p.beats(40);
    const out = p.seen.slice(n).filter(function (s) { return s.leaves === 'Horizon' && s.exit > 0 && s.mix === 0; });
    assert.ok(out.length > 100 && out.every(function (s) { return s.what === 'Sign coming' && s.level === 1; }), 'whole, until the new picture comes: ' + out.length);
  } },
  { name: 'the same, and nobody knows what comes: the old scene\'s own hint comes up as it goes out, over the dark it leaves', shown: ['Horizon leaving'], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon' }); }, run: function (p) {
    p.scenes[0].moves = { exit: { phrase: { own: 12, under: 'fade' } } };
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(60);
    const dark = p.seen.filter(function (s) { return s.leaves === 'Horizon' && s.exit > 0.99 && s.mix < 0.1; });
    assert.ok(dark.length > 3 && dark.every(function (s) { return s.level > 0.9; }));
    assert.ok(p.seen.every(function (s) { return !s.what || s.leaves !== 'Horizon' || s.exit > 0.5; }), 'not over the scene itself');
  } },
  { name: 'he only listens to the next track in his headphones: none', shown: [], from: OUTRO - 24, run: function (p) {
    p.load(2, track('B'), { playing: true, onAir: false, ms: at(0) }); p.beats(60);
  } },
  { name: 'no mixer on the network: none before the change, for nobody knows what is heard; the old scene lingers after it', shown: ['Horizon leaving'], from: OUTRO - 20, run: function (p) {
    p.set(1, { onAir: null });
    p.load(2, track('B'), { playing: true, onAir: null, ms: at(0) }); p.beats(24);
    assert.equal(p.what, '');
    p.set(2, { master: true }); p.beats(40);
  } },
  { name: 'the mix is called off: the hint goes, the scene stays', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
    p.set(2, { onAir: false }); p.run(RELEASE_SEC - 0.1);
    assert.equal(p.level, 1, 'a cut on the fader is none yet');
    p.run(0.2); p.beats(OFF + 0.5);
    assert.equal(p.what, '');
    p.beats(20);
    assert.equal(p.director.cur.scene.name, 'Horizon');
  } },
  { name: 'cuts on the fader, half a second each: the hint does not flicker', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
    for (let i = 0; i < 8; i++) { p.set(2, { onAir: false }); p.run(0.5); p.set(2, { onAir: true }); p.run(0.5); assert.equal(p.level, 1); }
  } },
  { name: 'another track is loaded on the incoming deck: its hint goes, and the new one\'s comes when it is on the air', shown: ['Sign coming', 'Black Hole coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
    p.load(2, track('C'), { playing: false, onAir: true, ms: at(0) }); p.beats(OFF + 0.5);
    assert.equal(p.what, '');
    p.set(2, { playing: true }); p.beats(24);
    assert.deepEqual(p.entered, ['Sign', 'Black Hole']);
  } },
  { name: 'a hot cue on the incoming deck: the hint goes on', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(20);
    const n = p.seen.length;
    p.cue(2, 70); p.beats(6); p.cue(2, 20); p.beats(6);
    assert.ok(p.seen.slice(n).every(function (s) { return s.level === 1; }));
    assert.deepEqual(p.entered, ['Sign'], 'it did not begin again');
  } },
  { name: 'a mix on the drop: the hint is gone and the old scene lingers with the cut', shown: ['Sign coming', 'Horizon leaving'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(DROP - 20) })); p.beats(20.5);
    assert.equal(p.director.cur.scene.name, 'Sign');
    p.beats(3);
    assert.equal(p.what, 'Horizon leaving');
  } },
  { name: 'a mix of a few beats, the old deck stopped at once: a trace before, the fade after', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO, run: function (p) {
    p.beats(2);
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(10) })); p.beats(4);
    p.set(1, { playing: false }); p.beats(50);
    const top = function (w: string): number { return Math.max(0, ...p.seen.filter(function (s) { return s.what === w; }).map(function (s) { return s.level; })); };
    assert.ok(top('Sign coming') < 0.6 && top('Horizon leaving') > 0.9, 'before ' + top('Sign coming') + ', after ' + top('Horizon leaving'));
  } },
  { name: 'a blend of three minutes: it holds', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(20);
    const n = p.seen.length;
    for (let i = 0; i < 6; i++) { p.cue(1, DROP + 40); p.cue(2, 0); p.beats(32); } // (the made-up track is not that long)
    assert.ok(p.seen.slice(n).every(function (s) { return s.level === 1; }));
  } },
  { name: 'the hand-over is called off in the middle of the change: it runs back, and the old scene has no hint over itself', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(33);
    p.set(2, { onAir: false }); p.beats(40);
    assert.deepEqual([p.director.cur.scene.name, p.what], ['Horizon', '']);
  } },
  { name: 'the new track is pulled out soon after the change, and he goes back to the old one', shown: ['Sign coming', 'Horizon leaving', 'Horizon coming', 'Sign leaving'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(41);
    assert.equal(p.director.cur.scene.name, 'Sign');
    p.beats(5);
    p.set(2, { onAir: false }); p.set(1, { master: true }); p.beats(40);
    assert.deepEqual([p.director.cur.scene.name, p.what], ['Horizon', '']);
  } },
  { name: 'the next track mixed in while the last one still lingers: the coming one first, the other is not taken up again', shown: ['Sign coming', 'Horizon leaving', 'Black Hole coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(56);
    assert.equal(p.what, 'Horizon leaving');
    p.load(3, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(30);
    assert.equal(p.what, 'Black Hole coming');
    p.set(3, { onAir: false }); p.run(RELEASE_SEC + 0.1); p.beats(20);
    assert.equal(p.what, '', 'what was over is over');
  } },
  { name: 'the old track is cut on its fader and brought back, again and again: it is not coming, and its hint only falls', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(46);
    for (const sec of [1.5, 3, 4]) { p.set(1, { onAir: false }); p.run(sec); p.set(1, { onAir: true }); p.beats(6); }
    p.cue(1, OUTRO); p.beats(40);
    assert.equal(p.director.cur.scene.name, 'Sign');
    assert.ok(p.seen.slice(-60).every(function (s) { return s.what !== 'Horizon coming'; }));
  } },
  { name: 'he goes back to the old track (MASTER on it again): then it is coming', shown: ['Sign coming', 'Horizon leaving', 'Horizon coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(46);
    p.set(1, { onAir: false }); p.run(3); p.beats(30);
    p.cue(1, 40); p.set(1, { onAir: true, master: true }); p.beats(24);
  } },
  { name: 'the network drops out for a moment after the change: the same', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(46);
    p.alive = false; p.run(1.5); p.alive = true; p.beats(30);
  } },
  { name: 'a third deck comes on as the lead passes: its hint has the turn, and the old one\'s is not made up for later', shown: ['Sign coming', 'Black Hole coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(31);
    p.load(3, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(50);
    p.set(1, { playing: false }); p.beats(10);
    p.set(3, { onAir: false }); p.beats(30);
    assert.equal(p.director.cur.scene.name, 'Sign');
  } },
  { name: 'three decks: the hint and the scene are the tempo master\'s, whatever came on after it', shown: ['Sign coming', 'Black Hole coming', 'Sign coming', 'Black Hole coming'], from: OUTRO - 60, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(16);
    p.load(3, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(20);
    assert.equal(p.what, 'Black Hole coming');
    p.set(2, { master: true }); p.beats(60);
    assert.equal(p.director.cur.scene.name, 'Sign');
    p.set(3, { onAir: false }); p.beats(1);
  } },
  { name: 'the lead passes under a lock: when it lets go, the locked scene\'s hint is not made up for', shown: ['Sign coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(14);
    p.director.lock(p.scenes[0], false); p.set(2, { master: true }); p.beats(40);
    p.director.lock(null, false); p.director.jump(1, p.a); p.beats(20);
  } },
  { name: 'both tracks have the same scene: it does not hint over itself', shown: [], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'horizon' }); }, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(70);
    assert.equal(p.director.cur.scene.name, 'Horizon');
    assert.deepEqual(p.entered, [], 'nor is one made ready');
  } },
  { name: 'the same track on the second deck, another scene picked with a key: that track\'s scene will not come, and does not hint', shown: [], from: DROP + 40, run: function (p) {
    p.director.jump(p.scenes[3], p.a); p.beats(4);
    p.load(2, track('A'), Object.assign({}, on, { ms: at(DROP + 40) })); p.beats(24);
    assert.equal(p.director.cur.scene.name, 'Lattice');
  } },
  { name: 'the old deck has another track, one with no scene of its own: the old scene\'s hint goes with its track', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign' }); }, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(50);
    assert.equal(p.what, 'Horizon leaving');
    p.load(1, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(GONE + 1);
    assert.equal(p.what, '');
  } },
  { name: 'a track with no scene of its own: nobody knows which one comes, so none before; the old one lingers after', shown: ['Horizon leaving'], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon' }); }, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(60);
  } },
  { name: 'the next track\'s data comes late: its hint begins with it', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, null, Object.assign({}, on, { ms: at(0) })); p.beats(20);
    assert.equal(p.what, '');
    p.data(2, track('B')); p.beats(20);
  } },
  { name: 'the next scene is broken: no hint of it', shown: [], from: DROP + 40, run: function (p) {
    p.director.markBroken(p.scenes[1], p.a);
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
  } },
  { name: 'a scene locked with a key: the next one will not come, and does not hint', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
    p.director.lock(p.scenes[3], false); p.beats(OFF + 0.5);
    assert.deepEqual([p.what, p.director.cur.scene.name], ['', 'Lattice']);
    p.beats(24);
    assert.equal(p.what, '');
  } },
  { name: 'the cable comes out while a hint shows: it goes; back again, it comes again', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
    p.alive = false; p.run(1); p.beats(OFF + 0.5);
    assert.equal(p.what, '');
    p.alive = true; p.beats(40);
    assert.deepEqual([p.what, p.level], ['Sign coming', 1]);
  } },
  { name: 'the first track of the night, and the last: none', shown: [], from: 20, run: function (p) {
    p.beats(30);
    p.cue(1, OUTRO + 10); p.beats(20); p.set(1, { playing: false }); p.beats(20);
  } },
  { name: 'a hint that throws: it is not shown again, its scene comes all the same', shown: [], from: OUTRO - 20, run: function (p) {
    p.bad = 'Sign';
    const e = console.error; console.error = function () { /* */ };
    try { p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(0) })); p.beats(30); } finally { console.error = e; }
    assert.deepEqual([p.hints.silent, p.entered], [['Sign'], ['Sign']]);
    p.seen.length = 0;
    p.scenes[0].hint = undefined; // (the other end is not this row's)
    p.beats(30);
    assert.equal(p.director.cur.scene.name, 'Sign');
  } },
];
for (const e of EVENINGS) test('hints: ' + e.name, function () {
  const p = led(e.from === undefined ? 100 : e.from, e.page ? e.page() : undefined);
  e.run(p);
  assert.deepEqual(p.shown(), e.shown);
  p.hold();
});

test('hints: the microphone alone: none, also over the page\'s own change of scene', function () {
  const p = new Page();
  p.ear = { hasSignal: true };
  p.run(20);
  p.director.handOver(null, p.a); // its story is told
  p.beats(60);
  assert.deepEqual(p.shown(), []);
});

test('hints: a hint hears its own track while the other one leads', function () {
  const p = led(first('breakdown') + 6), b = track('B'), w = b.wave!;
  p.load(2, b, Object.assign({}, on, { ms: at(DROP + 2) }));
  p.beats(20);
  const from = p.seen.length;
  p.beats(4);
  const low = Math.max(...p.seen.slice(from).map(function (s) { return s.own!.low; }));
  assert.ok(p.a.breakdown && low > 0.8, 'the leading track is in its breakdown, and the kick of the other one is there: ' + low);
  assert.ok(w.low.length > 0);
});

test('hints: the lengths are the ones agreed with the design', function () { assert.deepEqual([GROW, FADE, REST, OFF, GONE, MIXED_SEC], [16, 32, 0.35, 4, 8, 1]); });

test('hints: the opening page names a scene whose hint would not run, beside the ones that will not play', function () {
  const r = { done: true, ready: 23, dropped: 1, total: 24, fetching: [], left: ['X (it would not run)'] };
  assert.equal(readyText(r, false), '23 scenes ready · WILL NOT PLAY: X (it would not run) · reload the page to try again');
  assert.equal(readyText(Object.assign({}, r, { left: [] }), false, ['Sign', 'Nixie']), '23 scenes ready · WITHOUT THEIR HINTS: Sign, Nixie');
});

// ---------------------------------------------------------------------------
// What every scene's hint has to keep to

/** The scenes that have no hint yet. A scene that gets one leaves this list; nothing is ever added to it. */
const OWED = ['Galaxy', 'Chamber', 'Lattice', 'Flythrough', 'Logo Tunnel', 'Chrome', 'Particles', 'Zoom Through', 'Neon Echo', 'Horizon', 'Letters', 'Black Hole', 'Iso City', 'Nixie',
  'Chillwave Planet', 'Solines', 'Shaderlamp', 'Fractal Pyramid', 'Cyber Fuji', 'Dancing Cubes', 'Liquid Metal', 'Sign'];

test('hints: the scenes here are the ones the page builds, and each has a hint or is still owed one', function () {
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'visualizer', 'main.ts'), 'utf8'), list = main.slice(main.indexOf('const builders'), main.indexOf('const scenes: Scene[]'));
  const built = (list.match(/new \w+\(\)|\b(lattice|tunnel|infiniteZoom|horizon|blackHole|nixie|chillwavePlanet|fractalPyramid|liquidMetal)\b/g) || []).length;
  assert.equal(SCENES.length, built, 'test/scenes.ts has every scene of main.ts');
  assert.deepEqual(SCENES.map(function (s) { return s.name; }).filter(function (_, i) { return !SCENES[i].hint; }).sort(), OWED.slice().sort(), 'a scene with a hint is not owed one, and none has lost its own');
});

function materials(h: Hint): THREE.ShaderMaterial[] { const out: THREE.ShaderMaterial[] = []; h.scene.traverse(function (o) { const m = (o as THREE.Mesh).material; if (m) out.push(...(Array.isArray(m) ? m : [m]) as THREE.ShaderMaterial[]); }); return out; }
function sound(t: number, beat: number, was: number): AudioFrame {
  const k = Math.floor(beat), hat = Math.exp(-((beat * 2) % 1) * 6);
  return { time: t, dt: 1 / 60, bpm: 140, beatPos: beat, beatPhase: beat - k, beatIndex: k, beatInBar: k % 4, barPhase: (beat % 4) / 4, beat: Math.exp(-(beat - k) * 5), kick: Math.exp(-(beat - k) * 9), bass: 0.8, mid: 0.5, high: hat, level: 0.8, intensity: 0.9,
    dropFlash: 0, build: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: k > was, onKick: k > was, onBar: k > was && k % 4 === 0, onPhrase: k > was && k % 16 === 0, onDrop: false, onBreakdown: false, onBuild: false, onFalseReturn: false };
}
const COLORS = { a: new THREE.Color('#ffffff'), b: new THREE.Color('#3fb6ff'), c: new THREE.Color('#1b2dff') };
/** Everything a hint hands the GPU: its uniforms and its buffers, as far as they are drawn. */
function given(h: Hint): number[] {
  const out: number[] = [];
  h.scene.traverse(function (o) {
    out.push(o.visible ? 1 : 0, ...o.position.toArray(), ...o.scale.toArray());
    const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
    if (!g) return;
    const n = g.instanceCount;
    if (n !== undefined && isFinite(n)) out.push(n);
    Object.keys(g.attributes).forEach(function (k) { const a = g.attributes[k] as THREE.InstancedBufferAttribute; if (a.isInstancedBufferAttribute) { assert.ok(!isFinite(n) || n <= a.count, k + ': ' + n + ' instances of ' + a.count); for (let i = 0; i < Math.min(a.count, n) * a.itemSize; i++) out.push(a.array[i]); } });
  });
  for (const m of materials(h)) Object.keys(m.uniforms).forEach(function (k) {
    const v = m.uniforms[k].value;
    if (typeof v === 'number') out.push(v); else if (v && typeof v.toArray === 'function' && !v.isTexture) out.push(...v.toArray());
  });
  return out;
}
/** Plays a hint through: it comes over `beats`, or it is there and goes. */
function play(h: Hint, side: HintFrame['side'], beats: number, each?: () => void): void {
  h.enter();
  let was = -1;
  for (let i = 0; i < beats * 60 * 60 / 140; i++) {
    const t = i / 60, beat = t * 140 / 60, a = sound(t, beat, was);
    was = Math.floor(beat);
    h.update({ level: side === 'coming' ? Math.min(1, beat / GROW) : Math.max(0, 1 - beat / FADE), side, t, beats: beat, dt: 1 / 60, audio: a, own: { low: a.bass, mid: a.mid, high: a.high }, colors: COLORS });
    if (each) each();
  }
}

for (const s of SCENES) if (s.hint) test('the hint of ' + s.name + ': a few small draws with the page\'s own picture, no logo, no number that is none, and the same again for a second time', function () {
  const h = s.hint!, all = materials(h);
  assert.ok(all.length > 0 && all.length <= 8, all.length + ' draws: a hint is a few things');
  for (const m of all) {
    assert.ok(m instanceof THREE.ShaderMaterial && m.fragmentShader.startsWith(GLSL_HINT) && m.vertexShader.startsWith(GLSL_HINT), 'made by hintMaterial or hintQuad');
    assert.ok(!m.depthTest && !m.depthWrite && m.transparent, 'over the picture, without depth');
    for (const glsl of [m.vertexShader, m.fragmentShader]) {
      const code = glsl.slice(GLSL_HINT.length).replace(/\/\/.*|\/\*[^]*?\*\//g, '');
      assert.ok(!/uLogo|uSdf|\blogo\w*\s*\(/.test(code), 'the word on the screen is the leading scene\'s');
      for (const n of code.matchAll(/\bnormalize\s*\(([^;]*)/g)) assert.ok(/,\s*-?[1-9]\d*\.\d*\)\)/.test(n[1]), 'unit() has an answer for no length: normalize(' + n[1]);
      assert.ok(!/\/\s*length\s*\(/.test(code), 'a division by a length that can be 0: unit()');
      assert.ok(!/\bpow\s*\(\s*(1\.0\s*-|[a-z.]+\s*-)/.test(code), 'a power of what can be a hair under 0');
    }
    Object.keys(m.uniforms).forEach(function (k) { assert.ok(['uLogo', 'uSdf'].indexOf(k) < 0, k); });
  }
  h.enter();
  h.update({ level: 1, side: 'coming', t: 0, beats: 0, dt: 0, audio: Object.assign(sound(0, 0, 0), { dt: 0 }), own: { low: 0, mid: 0, high: 0 }, colors: COLORS });
  for (const x of given(h)) assert.ok(isFinite(x), 'the warm-up\'s call: ' + x);
  for (const side of ['coming', 'leaving'] as const) {
    play(h, side, 64, function () { for (const x of given(h)) assert.ok(isFinite(x) && Math.abs(x) < 1e7, 'a number that is none, or is far out: ' + x); });
    const once = given(h);
    play(h, 'coming', 9);
    play(h, side, 64);
    assert.deepEqual(given(h), once, side + ': enter() is as if never shown before');
  }
});
