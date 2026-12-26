// The hints of a scene over another one (hints.ts): when there is one, whose, and how strong, on the made-up booth with the real
// Decks and the real Director; and what every scene's own hint has to keep to.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Director } from '../src/visualizer/director';
import { FADE, GLSL_HINT, GROW, Hints, OFF, REST, Screen } from '../src/visualizer/hints';
import { Hint, HintFrame, OwnTrack, Scene } from '../src/visualizer/scene';
import { beatAt, MIXED_SEC, RELEASE_SEC } from '../src/visualizer/story/decks';
import { Chapter } from '../src/visualizer/story';
import { readyText } from '../src/visualizer/warmup';
import { at, Booth, MAP, TRACK, track } from './booth';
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
      if (s.what.endsWith('leaving') && (!was || was.what !== s.what) ) assert.ok(s.told > 0.95, 'it begins whole: ' + s.told);
      was = s;
    }
  }
}
const on = { playing: true, onAir: true };
/** Deck 1 plays track A from this beat, and has the screen; what was shown on the way there does not count. */
function led(from: number, p = new Page(), onAir: boolean | null = true): Page { p.load(1, track('A'), { playing: true, onAir, master: true, ms: at(from) - 9000 }); p.run(9); p.seen.length = 0; p.entered.length = 0; return p; }

interface Evening { name: string; run(p: Page): void; shown: string[]; from?: number; page?: () => Page; }
const EVENINGS: Evening[] = [
  { name: 'a mix over the outro: the new scene hints, the scene changes when the old fader is down, the old one lingers', from: OUTRO - 40, shown: ['Sign coming', 'Horizon leaving'], run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) }));
    p.run(MIXED_SEC - 0.1);
    assert.equal(p.what, '', 'a flick of the fader is no mix');
    p.beats(18);
    assert.ok(p.level > 0.3 && p.level < 0.7, 'half way after four bars: ' + p.level);
    p.beats(GROW);
    assert.deepEqual([p.what, p.level], ['Sign coming', 1], 'whole after a phrase');
    p.beats(8);
    assert.equal(p.director.cur.scene.name, 'Horizon', 'both are heard: the picture is the old track\'s');
    p.set(1, { onAir: false });
    p.beats(30);
    assert.deepEqual([p.director.cur.scene.name, p.what], ['Sign', 'Horizon leaving']);
    p.beats(FADE);
    assert.equal(p.what, '', 'gone after a phrase');
  } },
  { name: 'the old scene has a long exit of its own: the coming hint stays through it, then the other lies over what is left', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO - 20, run: function (p) {
    p.scenes[0].moves = { exit: { phrase: { own: 12, under: 'fade' } } };
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(42);
    p.set(1, { onAir: false }); p.beats(7);
    const n = p.seen.length;
    p.beats(40);
    const out = p.seen.slice(n).filter(function (s) { return s.leaves === 'Horizon' && s.exit > 0 && s.mix === 0; });
    assert.ok(out.length > 100 && out.every(function (s) { return s.what === 'Sign coming' && s.level === 1; }), 'whole, until the new picture comes: ' + out.length);
  } },
  { name: 'the same, and nobody knows what comes: the old scene\'s own hint comes up as it goes out, over the dark it leaves', shown: ['Horizon leaving'], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon' }); }, run: function (p) {
    p.scenes[0].moves = { exit: { phrase: { own: 12, under: 'fade' } } };
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(8); p.set(1, { onAir: false }); p.beats(50);
    const dark = p.seen.filter(function (s) { return s.leaves === 'Horizon' && s.exit > 0.99 && s.mix < 0.1; });
    assert.ok(dark.length > 3 && dark.every(function (s) { return s.level > 0.9; }));
    assert.ok(p.seen.every(function (s) { return !s.what || s.leaves !== 'Horizon' || s.exit > 0.7; }), 'not over the scene itself');
  } },
  { name: 'he only listens to the next track in his headphones: none', shown: [], from: OUTRO - 24, run: function (p) {
    p.load(2, track('B'), { playing: true, onAir: false, ms: at(0) }); p.beats(60);
  } },
  { name: 'the next track has the same scene as the one that was coming: its hint begins anew', shown: ['Sign coming'], from: DROP + 40, page: function () { return new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'sign', 'C|nobody|167': 'sign' }); }, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 6);
    p.load(3, track('C'), Object.assign({}, on, { ms: at(0) })); p.run(MIXED_SEC); p.beats(OFF + 8);
    assert.deepEqual(p.entered, ['Sign', 'Sign'], 'as if never shown before');
    assert.ok(p.level < 0.4, 'a quarter of its way, not whole: ' + p.level);
    p.beats(GROW);
    assert.equal(p.level, 1);
  } },
  { name: 'the scene breaks while it hints: its hint is gone on that frame', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 6);
    p.director.markBroken(p.scenes[1], p.a); p.frame();
    assert.equal(p.what, '');
    p.beats(20);
    assert.equal(p.what, '');
    p.seen.length = 0; p.seen.push(...[{ what: 'Sign coming', level: 0 } as Seen]); // (hold() is about fades, and this is none)
  } },
  { name: 'the mix is called off: the hint goes, the scene stays', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 6);
    p.set(2, { onAir: false }); p.run(RELEASE_SEC - 0.1);
    assert.equal(p.level, 1, 'a cut on the fader is none yet');
    p.run(0.2); p.beats(OFF + 0.5);
    assert.equal(p.what, '');
    p.beats(20);
    assert.equal(p.director.cur.scene.name, 'Horizon');
  } },
  { name: 'cuts on the fader, half a second each: the hint does not flicker', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 6);
    const low = function (n: number): number { return Math.max(...p.seen.slice(-n).map(function (s) { return s.own!.low; })); };
    for (let i = 0; i < 8; i++) { p.set(2, { onAir: false }); p.run(0.5); assert.equal(low(20), 0, 'it is not heard while the fader is down'); p.set(2, { onAir: true }); p.run(0.5); assert.equal(p.level, 1); assert.ok(low(28) > 0.5); }
  } },
  { name: 'another track is loaded on the incoming deck: its hint goes, and the new one\'s comes when it is on the air', shown: ['Sign coming', 'Black Hole coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW);
    p.load(2, track('C'), { playing: false, onAir: true, ms: at(0) }); p.beats(OFF + 0.5);
    assert.equal(p.what, '');
    p.set(2, { playing: true }); p.beats(24);
    assert.deepEqual(p.entered, ['Sign', 'Black Hole']);
  } },
  { name: 'a hot cue on the incoming deck: the hint goes on', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 6);
    const n = p.seen.length;
    p.cue(2, 70); p.beats(6); p.cue(2, 20); p.beats(6);
    assert.ok(p.seen.slice(n).every(function (s) { return s.level === 1; }));
    assert.deepEqual(p.entered, ['Sign'], 'it did not begin again');
  } },
  { name: 'a mix on the drop, both still heard: the old scene lingers with the cut, and a rest of it stays until its fader is down', shown: ['Sign coming', 'Horizon leaving'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(DROP - 20) })); p.beats(20.5);
    assert.equal(p.director.cur.scene.name, 'Sign');
    p.beats(FADE + 8);
    assert.ok(p.what === 'Horizon leaving' && Math.abs(p.level - REST * REST * (3 - 2 * REST)) < 0.01, 'a rest of it: ' + p.level);
    p.set(1, { onAir: false }); p.run(RELEASE_SEC); p.beats(FADE * REST + 1);
    assert.equal(p.what, '');
  } },
  { name: 'after a drop the old track is cut on its fader and brought back: it is a mix again, and nothing jumps', shown: ['Sign coming', 'Horizon leaving', 'Horizon coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(DROP - 20) })); p.beats(40);
    p.set(1, { onAir: false }); p.run(6); p.set(1, { onAir: true }); p.beats(20);
  } },
  { name: 'the same sooner, and pulled again: it falls back to what was left of it', shown: ['Sign coming', 'Horizon leaving', 'Horizon coming', 'Horizon leaving'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(DROP - 20) })); p.beats(25);
    p.set(1, { onAir: false }); p.run(2.2); p.set(1, { onAir: true }); p.beats(12);
    p.set(1, { onAir: false }); p.beats(12);
  } },
  { name: 'a mix of a few beats: a trace before, the fade after', shown: ['Sign coming', 'Horizon leaving'], from: OUTRO, run: function (p) {
    p.beats(2);
    p.load(2, track('B'), Object.assign({}, on, { ms: at(8) })); p.beats(4);
    p.set(1, { playing: false }); p.beats(50);
    const top = function (w: string): number { return Math.max(0, ...p.seen.filter(function (s) { return s.what === w; }).map(function (s) { return s.level; })); };
    assert.ok(top('Sign coming') < 0.6 && top('Horizon leaving') > 0.9, 'before ' + top('Sign coming') + ', after ' + top('Horizon leaving'));
  } },
  { name: 'a blend of three minutes: it holds, through the old track\'s outro too', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 6);
    const n = p.seen.length;
    for (let i = 0; i < 6; i++) { p.cue(1, i % 2 ? OUTRO : DROP + 40); p.cue(2, 0); p.beats(32); } // (the made-up track is not that long)
    assert.ok(p.seen.slice(n).every(function (s) { return s.level === 1; }));
  } },
  { name: 'the hand-over is called off in the middle of the change: it runs back, and the old scene has no hint over itself', shown: ['Sign coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(8) })); p.beats(20); p.set(1, { onAir: false }); p.beats(5.5);
    p.set(1, { onAir: true }); p.set(2, { onAir: false }); p.beats(40);
    assert.deepEqual([p.director.cur.scene.name, p.what], ['Horizon', '']);
  } },
  { name: 'the next track mixed in while the last one still lingers: the coming one has the turn, and the other has only its own time', shown: ['Sign coming', 'Horizon leaving', 'Black Hole coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(8); p.set(1, { onAir: false }); p.beats(24);
    assert.equal(p.what, 'Horizon leaving');
    p.load(3, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(40);
    assert.equal(p.what, 'Black Hole coming');
    p.set(3, { onAir: false }); p.run(RELEASE_SEC + 0.1); p.beats(20);
    assert.equal(p.what, '', 'what was over is over');
  } },
  { name: 'both tracks have the same scene: it does not hint over itself', shown: [], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon', 'B|nobody|167': 'horizon' }); }, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(20); p.set(1, { onAir: false }); p.beats(50);
    assert.equal(p.director.cur.scene.name, 'Horizon');
    assert.deepEqual(p.entered, [], 'nor is one made ready');
  } },
  { name: 'the same track on the second deck, another scene picked with a key: that track\'s scene will not come, and does not hint', shown: [], from: DROP + 40, run: function (p) {
    p.director.jump(p.scenes[3], p.a); p.beats(4);
    p.load(2, track('A'), Object.assign({}, on, { ms: at(DROP + 40) })); p.beats(24);
    assert.equal(p.director.cur.scene.name, 'Lattice');
  } },
  { name: 'after a drop the old deck gets another track, one with no scene of its own: the old scene\'s hint goes with its track', shown: ['Sign coming', 'Horizon leaving'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(DROP - 20) })); p.beats(20.5 + FADE + 4);
    assert.equal(p.what, 'Horizon leaving');
    p.load(1, track('D'), Object.assign({}, on, { ms: at(0) })); p.beats(FADE * REST + 2);
    assert.equal(p.what, '');
  } },
  { name: 'a track with no scene of its own: nobody knows which one comes, so none before; the old one lingers after', shown: ['Horizon leaving'], from: OUTRO - 20, page: function () { return new Page({ 'A|nobody|167': 'horizon' }); }, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(20); p.set(1, { onAir: false }); p.beats(30);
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
  { name: 'a scene locked with a key: the next one will not come, and does not hint; nor is the locked one\'s hint made up for later', shown: ['Sign coming'], from: OUTRO - 20, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(20);
    p.director.lock(p.scenes[0], false); p.beats(OFF + 0.5);
    assert.deepEqual([p.what, p.director.cur.scene.name], ['', 'Horizon']);
    p.set(1, { onAir: false }); p.beats(40);
    p.director.lock(null, false); p.director.jump(1, p.a); p.beats(20);
  } },
  { name: 'the cable comes out while a hint shows: it goes; back again, it comes again', shown: ['Sign coming'], from: DROP + 40, run: function (p) {
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(24);
    p.alive = false; p.run(1); p.beats(OFF + 0.5);
    assert.equal(p.what, '');
    p.alive = true; p.beats(GROW + 8);
    assert.deepEqual([p.what, p.level], ['Sign coming', 1]);
  } },
  { name: 'the first track of the night, and the last: none', shown: [], from: 20, run: function (p) {
    p.beats(30);
    p.cue(1, OUTRO + 10); p.beats(20); p.set(1, { playing: false }); p.beats(20);
  } },
  { name: 'a hint that throws: it is not shown again, its scene comes all the same', shown: [], from: OUTRO - 20, run: function (p) {
    p.bad = 'Sign';
    const e = console.error; console.error = function () { /* */ };
    try { p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(30); } finally { console.error = e; }
    assert.deepEqual([p.hints.silent, p.entered], [['Sign'], ['Sign']]);
    p.seen.length = 0;
    p.scenes[0].hint = undefined; // (the other end is not this row's)
    p.set(1, { onAir: false }); p.beats(30);
    assert.equal(p.director.cur.scene.name, 'Sign');
  } },
];
for (const e of EVENINGS) test('hints: ' + e.name, function () {
  const p = led(e.from === undefined ? 100 : e.from, e.page ? e.page() : undefined);
  e.run(p);
  assert.deepEqual(p.shown(), e.shown);
  p.hold();
});

// ---------------------------------------------------------------------------
// Who may have a hint: only a track that a mixer calls, or called, on the air. Nobody else knows what is heard

/** What a mixer says of a deck: on the air, off it, or nothing (there is none, or it does not know). */
type Air = true | false | null;
interface Who { mixer: string; coming: Air; then?: Air; old?: false; want: string[] }
// Deck 1 leads; deck 2 plays the next track beside it, `coming` is what is said of it, and `then` what is said of it 12 beats later.
// After that deck 1 stops, the lead passes, and the old scene may linger. `old`: the mixer that appears calls deck 1 off the air at once
const WHO: Who[] = [
  { mixer: 'there', coming: true, want: ['Sign coming', 'Horizon leaving'] },
  { mixer: 'there', coming: false, want: [] },                                   // in his headphones; and with nothing on the air nobody leads
  { mixer: 'there', coming: null, want: [] },
  { mixer: 'never there', coming: null, want: [] },
  { mixer: 'appears', coming: null, then: true, want: ['Sign coming', 'Horizon leaving'] },
  { mixer: 'appears', coming: null, then: false, want: [] },                      // it has played for long: it is in his headphones all the same
  { mixer: 'appears', coming: null, then: true, old: false, want: ['Sign coming'] },   // it led while nobody knew what was heard, and no mixer ever called it on the air
  { mixer: 'goes', coming: true, then: null, want: ['Sign coming'] },             // and what was on the air then is not known to be now
  { mixer: 'there', coming: true, then: false, want: ['Sign coming'] },
  { mixer: 'there', coming: false, then: true, want: ['Sign coming', 'Horizon leaving'] },
];
const air = function (a: Air): string { return a === true ? 'on the air' : a === false ? 'off the air' : 'not known'; };
for (const w of WHO) test('hints: who may have one: a mixer ' + w.mixer + ', the next track ' + air(w.coming) + (w.then === undefined ? '' : ', then ' + air(w.then)) + (w.old === false ? ' and the old one off it' : '') + ': ' + (w.want.join(', ') || 'none'), function () {
  const p = led(OUTRO - 40, undefined, w.mixer === 'never there' || w.mixer === 'appears' ? null : true);
  p.load(2, track('B'), { playing: true, onAir: w.coming, ms: at(0) }); p.beats(12);
  if (w.then !== undefined) { p.set(1, { onAir: w.mixer === 'goes' ? null : w.old !== false }); p.set(2, { onAir: w.then }); }
  p.beats(20);
  if (w.mixer === 'goes') assert.equal(p.what, '', 'the mixer is gone, and the hint with it');
  p.set(1, { playing: false }); p.beats(60);
  assert.deepEqual(p.shown(), w.want);
  p.hold();
});
test('hints: a mixer that goes while the old scene lingers takes its hint along, for good; one that was not there at the change brings none', function () {
  const p = led(OUTRO - 20), tell = function (x: Air): void { for (const n of [1, 2]) p.set(n, { onAir: x }); };
  p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(12); p.set(1, { playing: false }); p.beats(16);
  assert.equal(p.what, 'Horizon leaving');
  tell(null); p.beats(OFF + 0.5);
  assert.equal(p.what, '');
  tell(true); p.beats(20);
  assert.equal(p.what, '');
  // without one both decks play on after the change: there is nobody to say that the old one is heard
  const q = led(OUTRO - 8, undefined, null);
  q.load(2, track('B'), { playing: true, onAir: null, ms: at(0) }); q.beats(150);
  assert.deepEqual([q.director.cur.scene.name, q.shown()], ['Sign', []]);
});

// ---------------------------------------------------------------------------
// A hint moves to its own track's beat, whichever track leads

/** Where a deck of the booth is in its beat, 0 to 1. */
function phase(p: Page, n: number): number { const b = beatAt(TRACK.beats, p.on[n].ms); return b - Math.floor(b); }
/** Deck 2 comes on half a beat beside deck 1, near this beat of its track. */
function half(p: Page, beat: number): void { p.load(2, track('B'), Object.assign({}, on, { ms: at(beat) + ((phase(p, 1) + 0.5) % 1) * 60000 / TRACK.bpm })); }
interface Apart { name: string; side: 'coming' | 'leaving'; deck: 1 | 2; run(p: Page): void; from: number; heard: boolean }
const APART: Apart[] = [
  { name: 'the next track, over the one that leads', side: 'coming', deck: 2, from: DROP + 40, heard: true, run: function (p) { half(p, DROP + 40); p.beats(24); } },
  { name: 'the same, with a hot cue on it', side: 'coming', deck: 2, from: DROP + 40, heard: true, run: function (p) { half(p, DROP + 40); p.beats(12); p.set(2, { ms: at(DROP + 41) + 200 }); p.beats(12); } },
  { name: 'the old one after a mix on the drop, both heard', side: 'leaving', deck: 1, from: DROP + 40, heard: true, run: function (p) { half(p, DROP - 20); p.beats(44); } },
  { name: 'the old one with its fader down, its deck plays on', side: 'leaving', deck: 1, from: DROP + 40, heard: false, run: function (p) { half(p, 0); p.beats(12); p.set(1, { onAir: false }); p.beats(40); } },
  { name: 'the old one, its deck stopped: its beat runs on', side: 'leaving', deck: 1, from: DROP + 40, heard: false, run: function (p) { half(p, 0); p.beats(12); p.set(1, { playing: false }); p.beats(40); } },
  { name: 'the old one, another track on its deck: its beat runs on', side: 'leaving', deck: 1, from: DROP + 40, heard: false, run: function (p) { half(p, 0); p.beats(12); p.load(1, track('C'), { playing: false, onAir: false }); p.beats(40); } },
];
for (const r of APART) test('hints: the decks half a beat apart, ' + r.name + ': every beat its hint gets is its own track\'s', function () {
  const p = led(r.from), sec = 60 / TRACK.bpm, seen: { t: number; ph: number; own: OwnTrack; lead: number }[] = [];
  // where its track is, or would be if it had played on: from the last frame its deck was seen playing it
  let ref = '', pos = NaN;
  const frame = p.frame.bind(p);
  p.frame = function (dt = 1 / 60): void {
    frame(dt);
    const d = p.on[r.deck];
    if (d) { ref = ref || d.ref; pos = d.ref === ref && d.playing ? beatAt(TRACK.beats, d.ms) : pos + dt / sec; }
    const n = p.hints.now;
    if (n && n.frame.side === r.side) seen.push({ t: p.t, ph: pos - Math.floor(pos), own: Object.assign({}, n.frame.own), lead: p.a.beatPhase });
  };
  r.run(p);
  assert.ok(seen.length > 300, 'it was there: ' + seen.length + ' frames');
  assert.ok(seen.some(function (x) { return Math.abs(x.lead - x.ph) > 0.3 && Math.abs(x.lead - x.ph) < 0.7; }), 'and the two tracks were apart');
  const off = function (x: number): number { return Math.min(x, 1 - x); };
  for (const x of seen) {
    assert.ok(off(Math.abs(x.own.beatPhase - x.ph)) < 0.08, 'at ' + x.t.toFixed(2) + ' its phase is ' + x.own.beatPhase + ', its track\'s ' + x.ph);
    if (x.own.onBeat || x.own.onBar || x.own.onKick) assert.ok(x.own.onBeat && off(x.ph) < 0.08, 'at ' + x.t.toFixed(2) + ' a beat at ' + x.ph.toFixed(2) + ' of its track\'s');
    assert.equal(x.own.onBar, x.own.onBeat && x.own.beatInBar === 0);
    if (!r.heard) assert.deepEqual([x.own.low, x.own.mid, x.own.high, x.own.onKick], [0, 0, 0, false], 'nothing of it is heard, and the new track is not its own');
  }
  const got = seen.filter(function (x) { return x.own.onBeat; }).length, long = (seen[seen.length - 1].t - seen[0].t) / sec;
  assert.ok(Math.abs(got - long) <= 2, got + ' beats in ' + long.toFixed(1));
  if (r.heard) assert.ok(seen.some(function (x) { return x.own.low > 0.8; }), 'its own levels');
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

test('hints: the lengths are the ones Afik was told: phrases of 32 beats', function () { assert.deepEqual([GROW, FADE, REST, OFF, MIXED_SEC], [32, 32, 0.35, 4, 1]); });

test('hints: the opening page names a scene whose hint would not run, beside the ones that will not play', function () {
  const r = { done: true, ready: 23, dropped: 1, total: 24, fetching: [], left: ['X (it would not run)'] };
  assert.equal(readyText(r, false), '23 scenes ready · WILL NOT PLAY: X (it would not run) · reload the page to try again');
  assert.equal(readyText(Object.assign({}, r, { left: [] }), false, ['Sign', 'Nixie']), '23 scenes ready · WITHOUT THEIR HINTS: Sign, Nixie');
});

// ---------------------------------------------------------------------------
// What every scene's hint has to keep to

/** The scenes that have no hint yet. A scene that gets one leaves this list; nothing is ever added to it. */
const OWED = ['Flythrough', 'Logo Tunnel', 'Neon Echo', 'Chillwave Planet',
  'Solines', 'Cyber Fuji', 'Dancing Cubes', 'Sign'];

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
/** Its own track at this beat, a kick on every one: `was` is the beat it was at a frame ago. */
function own(beat: number, was: number): OwnTrack {
  const k = Math.floor(beat), on = k > Math.floor(was), hat = Math.exp(-((beat * 2) % 1) * 6);
  return { low: Math.exp(-(beat - k) * 4), mid: 0.5, high: hat, bpm: 140, beatPos: beat, beatPhase: beat - k, beatInBar: k % 4, bar: Math.floor(k / 4), onBeat: on, onBar: on && k % 4 === 0, onKick: on };
}
/** Everything a hint hands the GPU: its uniforms and its buffers, as far as they are drawn. */
function given(h: Hint): number[] {
  const out: number[] = [];
  h.scene.traverse(function (o) {
    out.push(o.visible ? 1 : 0, ...o.position.toArray(), ...o.scale.toArray());
    const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
    if (!g) return;
    const n = g.instanceCount;
    if (g.isInstancedBufferGeometry) { assert.ok(isFinite(n), 'a geometry of instances says how many: without a number the GPU draws none'); out.push(n); }
    Object.keys(g.attributes).forEach(function (k) { const a = g.attributes[k] as THREE.InstancedBufferAttribute; if (a.isInstancedBufferAttribute) { assert.ok(n <= a.count, k + ': ' + n + ' instances of ' + a.count); for (let i = 0; i < Math.min(a.count, n) * a.itemSize; i++) out.push(a.array[i]); } });
  });
  for (const m of materials(h)) Object.keys(m.uniforms).forEach(function (k) {
    const v = m.uniforms[k].value;
    if (typeof v === 'number') out.push(v); else if (v && typeof v.toArray === 'function' && !v.isTexture) out.push(...v.toArray());
  });
  return out;
}
/** Plays a hint through: it comes over `beats`, or it is there and goes. Its track begins at beat `from`; the one that leads is `apart` beats beside it. */
function play(h: Hint, side: HintFrame['side'], beats: number, each?: (o: OwnTrack) => void, from = 0, apart = 0.5): void {
  h.enter();
  let was = from - 1e-6;
  for (let i = 0; i < beats * 60 * 60 / 140; i++) {
    const t = i / 60, b = t * 140 / 60, beat = from + b, o = own(beat, was);
    h.update({ level: side === 'coming' ? Math.min(1, b / GROW) : Math.max(0, 1 - b / FADE), side, t, dt: 1 / 60, audio: sound(t, b + apart, Math.floor(b + apart - 140 / 3600)), own: o, colors: COLORS });
    was = beat;
    if (each) each(o);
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
      assert.ok(!/\bpow\s*\(\s*0?\.5\s*[-+]\s*0?\.5\s*\*\s*(sin|cos)/.test(code), 'a power of a wave that can be a hair under 0: max(..., 0.0)');
    }
    Object.keys(m.uniforms).forEach(function (k) { assert.ok(['uLogo', 'uSdf'].indexOf(k) < 0, k); });
  }
  h.enter();
  h.update({ level: 1, side: 'coming', t: 0, dt: 0, audio: Object.assign(sound(0, 0, 0), { dt: 0 }), own: Object.assign(own(0, 0), { low: 0, onBeat: false, onBar: false, onKick: false }), colors: COLORS });
  for (const x of given(h)) assert.ok(isFinite(x), 'the warm-up\'s call: ' + x);
  for (const side of ['coming', 'leaving'] as const) {
    play(h, side, 64, function () { for (const x of given(h)) assert.ok(isFinite(x) && Math.abs(x) < 1e7, 'a number that is none, or is far out: ' + x); });
    const once = given(h);
    play(h, 'coming', 9);
    play(h, side, 64);
    assert.deepEqual(given(h), once, side + ': enter() is as if never shown before');
    for (const apart of [0, 0.27, 0.73]) { play(h, side, 64, undefined, 0, apart); assert.deepEqual(given(h), once, side + ': the beat of the track that leads, ' + apart + ' beside its own, is nothing to it'); }
  }
});

function hintOf(name: string): Hint { return SCENES.filter(function (s) { return s.name === name; })[0].hint!; }
/** What is seen to strike: whatever goes from nothing to something, on a beat (to be seen it may take a frame more). */
function strikes(name: string, what: { [name: string]: () => number }): void {
  const h = hintOf(name), all: { [name: string]: number } = {};
  for (const side of ['coming', 'leaving'] as const) for (const from of [0, 0.3, 0.8, 5.55]) {
    const was: { [name: string]: number } = {};
    Object.keys(what).forEach(function (k) { was[k] = 0; });
    play(h, side, 96, function (o) {
      Object.keys(what).forEach(function (k) {
        const v = what[k]();
        if (v > 0 && !(was[k] > 0)) { all[k] = (all[k] || 0) + 1; assert.ok(o.beatPhase < 0.08, k + ' at ' + o.beatPhase.toFixed(2) + ' of a beat, ' + side + ' from ' + from); }
        was[k] = v;
      });
    }, from);
  }
  assert.deepEqual(Object.keys(what).filter(function (k) { return !all[k]; }), [], 'it was seen to');
}
test('the hint of Machine: sparks and steam begin on a beat of its own track, whenever it came in', function () {
  const u = materials(hintOf('Machine')).map(function (m) { return m.uniforms; }), of = function (n: string): THREE.IUniform { return u.filter(function (x) { return x[n]; })[0][n]; };
  strikes('Machine', { sparks: function () { return of('uShower').value.some(function (v: THREE.Vector4) { return v.z < 0.02; }) ? 1 : 0; }, steam: function () { return of('uSteam').value.w > 0 && of('uSteam').value.w < 1 ? 1 : 0; } });
});
test('the hint of Rain Window: lightning and a leaf begin on a beat of its own track, whenever it came in', function () {
  const h = hintOf('Rain Window'), storm = materials(h).filter(function (m) { return m.uniforms.uStorm; })[0].uniforms.uStorm;
  const leaf = h.scene.children.filter(function (o) { return ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uLeaf; })[0];
  strikes('Rain Window', { lightning: function () { return storm.value.w; }, leaf: function () { return leaf.visible ? 1 : 0; } });
});
/** The first uniform of a hint with this name. */
function uniformOf(name: string, u: string): THREE.IUniform { return materials(hintOf(name)).filter(function (m) { return m.uniforms[u]; })[0].uniforms[u]; }
test('the hints of Horizon, Nixie and Galaxy: a bead, a tube, a rolling numeral and a kick\'s wave begin on a beat of their own track, a bead on a bar line, whenever they came in', function () {
  const bead = uniformOf('Horizon', 'uBead'), face = uniformOf('Nixie', 'uFace'), disc = uniformOf('Galaxy', 'uDisc');
  strikes('Horizon', { bead: function () { return bead.value.y; } });
  strikes('Galaxy', { wave: function () { return disc.value.z; } });
  strikes('Nixie', { numeral: function () { return face.value.some(function (f: THREE.Vector4) { return f.z < 0.12; }) ? 1 : 0; } });
  // the Moon and the tubes go step by step: between two beats nothing new begins
  const eclipse = uniformOf('Horizon', 'uEclipse'), burn = function (): number { return face.value.filter(function (f: THREE.Vector4) { return f.w > 1e-3; }).length; };
  let beads = 0, on = false, moon = eclipse.value.x, lit = 0, steps = 0;
  play(hintOf('Horizon'), 'coming', 96, function (o) {
    const now = bead.value.y > 0;
    if (now && !on) { beads++; assert.ok(o.beatInBar === 0 && o.beatPhase < 0.08, 'a bead on beat ' + o.beatInBar + ' of a bar'); }
    if (o.beatPhase > 0.7) assert.ok(Math.abs(eclipse.value.x - moon) < 1e-3, 'the Moon rests before the next beat');
    on = now; moon = eclipse.value.x;
  }, 0.4);
  play(hintOf('Nixie'), 'coming', 48, function (o) {
    const now = burn();
    if (now > lit) { steps++; assert.ok(o.beatPhase < 0.12, 'a tube strikes at ' + o.beatPhase.toFixed(2) + ' of a beat'); }
    lit = now;
  }, 0.4);
  assert.ok(beads >= 3 && steps >= 3, beads + ' beads, ' + steps + ' tubes');
});
test('the hint of Machine: its ring and its panels stand where its track is, whichever fraction of a beat it came in on', function () {
  const h = hintOf('Machine'), ring = materials(h).filter(function (m) { return m.uniforms.uRing; })[0].uniforms.uRing, got: number[][] = [];
  for (const from of [8, 8.13, 8.5, 8.97, 9.4, 11.99]) {
    let there: number[] | null = null;
    play(h, 'coming', 24, function (o) { if (!there && o.beatPos >= 27.9) there = [ring.value.x, ring.value.w - o.beatPos]; }, from);
    got.push(there!);
  }
  for (const g of got) for (let i = 0; i < 2; i++) assert.ok(Math.abs(g[i] - got[0][i]) < 1e-3, 'as in the first: ' + g + ' and ' + got[0]);
});
/** Plays a hint whole, for `beats` of its own track, with a hot cue at each of `cues`: at this beat of the evening it goes on so many beats from where it was. */
function cued(h: Hint, side: HintFrame['side'], cues: { [beat: number]: number }, beats: number, each: (o: OwnTrack, moved: boolean) => void): void {
  h.enter();
  let off = 0, was = -1e-6; const left = Object.keys(cues).map(Number).sort(function (a, b) { return a - b; });
  for (let i = 0; i < beats * 60 * 60 / 140; i++) {
    const t = i / 60, b = t * 140 / 60, jump = left.length > 0 && b >= left[0];
    if (jump) off += cues[left.shift()!];
    // (a deck that jumps back is on another beat too: its frame says so if that beat has just begun)
    const beat = b + off, o = own(beat, jump ? beat - 140 / 3600 : was);
    h.update({ level: side === 'coming' ? 1 : Math.max(0.3, 1 - b / FADE), side, t, dt: 1 / 60, audio: sound(t, b, Math.floor(b - 140 / 3600)), own: o, colors: COLORS });
    was = beat;
    each(o, jump);
  }
}
const CUES: { [beat: number]: number }[] = [{}, { 5.4: 1.7 }, { 9.3: -6.6, 21.2: 16.4 }, { 2.5: 0.5, 10.9: 2.3, 18.1: -1 }, { 11.2: 32, 11.9: -32 }];
test('the hint of Liquid Metal: the drop strikes and the horse breaks out on a bar line of its own track, and through hot cues neither jumps nor is gone in one frame', function () {
  const h = hintOf('Liquid Metal') as unknown as { struck: number; horse: { age: number; len: number }; uAt: { value: THREE.Vector4 }; uHow: { value: THREE.Vector4 }; uDrop: { value: THREE.Vector4[] } };
  let strikes_ = 0, horses = 0;
  for (const side of ['coming', 'leaving'] as const) for (const cues of CUES) {
    let struck = false, out = false, at: number[] = [], drop: number[] = [];
    cued(hintOf('Liquid Metal'), side, cues, 72, function (o) {
      const now = h.struck >= 0, there = h.horse.age < h.horse.len, a = h.uAt.value, d = h.uDrop.value[0], say = ' (' + side + ', cues ' + JSON.stringify(cues) + ', beat ' + o.beatPos.toFixed(2) + ')';
      if (now && !struck) { strikes_++; assert.ok(o.beatInBar === 0 && o.beatPhase < 0.08, 'it strikes on a bar line' + say); assert.ok(drop[2] > 0 && drop[1] < -0.40, 'and it had come down to the metal' + say + ' ' + drop); }
      if (there && !out) { horses++; assert.ok(o.beatInBar === 0 && o.beatPhase < 0.08, 'it breaks out on a bar line' + say); }
      if (there && out) assert.ok(Math.hypot(a.x - at[0], a.z - at[1]) < 0.03 && Math.abs(h.uHow.value.y - at[2]) < 0.12, 'the horse jumps' + say);
      if (d.z > 0 && drop[2] > 0) assert.ok(Math.abs(d.y - drop[1]) < 0.17, 'the drop jumps by ' + (d.y - drop[1]) + say);
      if (!(d.z > 0) && drop[2] > 0) assert.ok(h.struck > 0 && h.struck < 0.2, 'the drop is gone and has not struck' + say);
      struck = now; out = there; at = [a.x, a.z, h.uHow.value.y]; drop = [d.x, d.y, d.z];
    });
  }
  assert.ok(strikes_ >= 20 && horses >= 20, strikes_ + ' drops, ' + horses + ' horses');
});
test('the hint of Zoom Through: a shell a bar, on the bar line; back again as it leaves; and through hot cues no shell jumps', function () {
  const h = hintOf('Zoom Through') as unknown as { trip: number }, near = function (x: number): number { return Math.abs(x - Math.round(x)); };
  for (const side of ['coming', 'leaving'] as const) for (const cues of CUES) {
    let last = NaN, since = 0, first = NaN, on = 0;
    cued(hintOf('Zoom Through'), side, cues, 64, function (o, moved) {
      const say = ' (' + side + ', cues ' + JSON.stringify(cues) + ', beat ' + o.beatPos.toFixed(2) + ')';
      if (last === last) assert.ok(Math.abs(h.trip - last) < 0.06, 'it jumps by ' + (h.trip - last) + ' of a shell' + say); else first = h.trip;
      since = moved ? 0 : since + 1;
      if (o.onBar && since > 8 * 60 * 60 / 140) { on++; assert.ok(near(h.trip) < 0.04, 'a new shell on the bar line: ' + h.trip + say); }
      last = h.trip;
    });
    assert.ok(on >= 4 && (side === 'coming' ? last - first : first - last) > 12, on + ' bars, ' + (last - first) + ' shells, ' + side);
  }
  // what a shell looks like hangs on how far out it is and on nothing else: so on the bar line it is just where the next one was
  const src = materials(hintOf('Zoom Through')).filter(function (m) { return m.uniforms.uNebula; })[0].fragmentShader, loop = src.slice(src.indexOf('for (int i = 0;'), src.indexOf('// the point itself'));
  assert.ok(/float k = uFall\.x \+ float\(i\)/.test(loop));
  assert.equal((loop.match(/uFall\.x|float\(i\)/g) || []).length, 2, 'by k alone');
});

// ---------------------------------------------------------------------------
// No body of a hint is there, is elsewhere or is gone from one frame to the next

/** A body on the screen: its middle and half its size, in heights of the picture from the middle; how much of it one sees (0 to 1). `into`: how high the metal stands that it falls into: there it may go in one frame. */
interface Body { x: number; y: number; r: number; seen: number; into?: number }
type Bodies = { [name: string]: Body };
const WIDE = 16 / 9 / 2;
/** How much of a body lies in the picture: 0 when it is out of it, or is nothing. */
function inside(b: Body | undefined): number {
  if (!b || !(b.r > 0) || !(b.seen > 0)) return 0;
  const part = function (at: number, half: number): number { return Math.max(0, Math.min(1, (half - Math.abs(at) + b.r) / (2 * b.r))); };
  return part(b.x, WIDE) * part(b.y, 0.5) * b.seen;
}
/** One frame of an evening, as a hint's bodies stood in it. */
interface Shot { beat: number; level: number; bodies: Bodies }
/** Plays a hint through the page's own mechanism: it comes for `on` beats, then its scene comes in, or (`back`) its track is taken off the air; or it leaves. A cue of so many beats at `at`. */
function evening(name: string, of: (h: Hint) => Bodies, how: { side: 'coming' | 'leaving'; bpm: number; on: number; back?: boolean; cue?: number; at?: number }): Shot[] {
  const scene = SCENES.filter(function (s) { return s.name === name; })[0], other = { name: 'under it' } as Scene, hints = new Hints(), out: Shot[] = [], dt = 1 / 60;
  let off = 0, was = -1e-6, cued_ = false;
  for (let i = 0; i < (how.on + 60) * 60 * 60 / how.bpm; i++) {
    const t = i * dt, b = t * how.bpm / 60, jump = how.cue !== undefined && !cued_ && b >= how.at!;
    if (jump) { cued_ = true; off = how.cue!; }
    const beat = b + 32 + off, o = Object.assign(own(beat, jump ? beat - how.bpm / 3600 : was + 32 + off), { bpm: how.bpm });
    was = b;
    const tease = { key: how.side, scene: name, heard: how.side === 'coming', own: o }, on = b < how.on, gone = how.side === 'leaving' && b < 4; // (the old scene goes over four beats)
    const screen: Screen = { cur: { scene: other }, prev: gone ? { scene, frame: { exit: 0 } } : null, mix: gone ? b / 4 : 1, follows: true, named: function () { return scene; } };
    hints.update(Object.assign(sound(t, b, Math.floor(b - how.bpm / 3600)), { bpm: how.bpm }), how.side === 'coming' && on ? tease : null, how.side === 'leaving' ? tease : null, screen, COLORS);
    if (hints.now) {
      const seen = hints.now.seen, bodies = of(hints.now.hint);
      for (const k of Object.keys(bodies)) bodies[k].seen *= seen; // (the page fades it in over the scene that has just come)
      out.push({ beat: b, level: hints.now.frame.level * seen, bodies });
    }
    else if (out.length) break;
  }
  return out;
}
/** The hints whose bodies stand in this table, and where they stand: read from what the hint hands its shaders. */
const BODIES: { [name: string]: (h: Hint) => Bodies } = {
  'Liquid Metal': function (hint) {
    const h = hint as unknown as { uAt: U4; uHow: U4; uHump: U4; uDrop: { value: THREE.Vector4[] }; uHang: U4; uSplash: U4; uRise: { value: number }; stall: Seen; basin: Seen; uHintLevel?: number }, a = h.uAt.value, s = h.uSplash.value, out: Bodies = {};
    // the horse stands in the metal (its middle 0.85 of its size under it at its lowest): what is over it is seen, and only where there is metal
    const over = Math.max(0, Math.min(1, (a.z / h.uHow.value.x + 0.62) / 0.7));
    out.horse = { x: a.x, y: -0.36, r: 0.13, seen: over * h.stall.uSeen.value };
    out.crown = { x: s.x, y: -0.40, r: 0.03 + 0.05 * Math.sqrt(s.z), seen: h.basin.uSeen.value * crown(s.z) };
    // (the drop hangs, and then it falls: one body)
    const d = h.uDrop.value[0], g = h.uHang.value, level = Math.min(1, h.uRise.value * 6);
    out.drop = d.z > 0 ? { x: d.x, y: d.y, r: d.z, seen: level, into: -0.42 } : { x: g.x, y: g.y, r: g.z, seen: g.w * level };
    h.uDrop.value.slice(1).forEach(function (b, i) { out['bead' + i] = { x: b.x, y: b.y, r: b.z, seen: level * b.z / 0.0095 }; });
    out.metal = { x: 0, y: -0.62 + 0.18 * h.uRise.value, r: 0.09, seen: 1 };
    return out;
  },
  'Zoom Through': function (hint) {
    const h = hint as unknown as { uFall: U4; webb: THREE.Mesh; inset: Seen }, m = h.webb.matrix.elements, f = h.uFall.value;
    return { webb: { x: m[12], y: m[13], r: 0.21, seen: h.inset.uSeen.value }, nebula: { x: WIDE - 0.155, y: 0.355, r: 0.2 * f.w, seen: Math.min(1, f.w * 3) } };
  },
  'Iso City': function (hint) {
    const h = hint as unknown as { uClub: U3; uYard: U3; uSky: U3; uLaid: { value: number[] }; men: { uMan: U4 }[]; cars: { uRide: U3; mesh: THREE.Mesh }[]; club: Seen; yard: Seen; sky: Seen }, out: Bodies = {};
    // (the toy city as its eye sees it: a place along x, up and along z from the middle of a thing)
    const at = function (from: THREE.Vector3, x: number, y: number, z: number): { x: number; y: number } { const k = Math.SQRT1_2, s = Math.sin(0.6), c = Math.cos(0.6); return { x: from.x + (x - z) * k, y: from.y - (x + z) * k * s + y * c }; };
    const club = h.uClub.value, yard = h.uYard.value, sky = h.uSky.value;
    out.roof = { x: club.x, y: club.y - 0.05, r: 0.15, seen: h.club.uSeen.value };
    // (where a dancer stands: its hop is struck on the beat, and stays on it through a cue)
    h.men.forEach(function (m, i) { const u = m.uMan.value; out['dancer' + i] = Object.assign(at(club, u.x * 0.128, 0.04, u.y * 0.128), { r: 0.045, seen: h.club.uSeen.value * u.w }); });
    h.uLaid.value.forEach(function (k, i) { out['piece' + i] = Object.assign(at(yard, 0, 0.10 * (1 - k), -(i - 2.5) * 0.155), { r: 0.06, seen: h.yard.uSeen.value * k }); });
    h.cars.forEach(function (c, i) { out['car' + i] = Object.assign(at(yard, 0, 0.03, -c.uRide.value.x), { r: 0.05, seen: c.mesh.visible ? h.yard.uSeen.value : 0 }); });
    out.plane = { x: sky.x, y: sky.y, r: 0.11, seen: h.sky.uSeen.value };
    return out;
  },
};
interface U3 { value: THREE.Vector3 }
interface U4 { value: THREE.Vector4 }
interface Seen { uSeen: { value: number } }
/** How much of the crown, the column and their beads there is at this age (liquid-metal-hint.ts). */
function crown(a: number): number { return a <= 0 || a >= 2.75 ? 0 : Math.min(1, Math.max(Math.sin(Math.PI * Math.min(1, a / 1.6)), Math.min(1, (a - 0.35) * 3) * Math.min(1, (2.75 - a) * 3))); }
/** The least a body may move or change in a frame, whatever it does elsewhere: a pixel of 1080; and how much more than in plain play is too much. */
const PIXEL = 1 / 1080;
/** The largest move of each body from a frame to the next while it is in the picture, and the largest change of how much of it is there. */
function largest(shots: Shot[]): { [body: string]: { move: number; change: number; at: number } } {
  const out: { [body: string]: { move: number; change: number; at: number } } = {};
  let was: Bodies = {}, before: Bodies = {};
  for (const s of shots) {
    for (const k of Object.keys(s.bodies)) {
      const a = was[k], b = s.bodies[k], m = out[k] = out[k] || { move: 0, change: 0, at: 0 }, i0 = inside(a), i1 = inside(b);
      const fell = !!a && a.into !== undefined && i1 === 0 && !!before[k] && a.y + 1.6 * (a.y - before[k].y) - a.r < a.into; // (its next step takes it into the metal)
      if (!fell && Math.abs(i1 - i0) > m.change) { m.change = Math.abs(i1 - i0); m.at = s.beat; }
      if (i0 > 0.02 && i1 > 0.02) m.move = Math.max(m.move, Math.hypot(b.x - a.x, b.y - a.y));
    }
    before = was; was = s.bodies;
  }
  // what is left on the last frame goes in one frame too
  for (const k of Object.keys(was)) if (inside(was[k]) > out[k].change) { out[k].change = inside(was[k]); out[k].at = shots[shots.length - 1].beat + 0.01; }
  return out;
}
for (const name of Object.keys(BODIES)) {
  const of = BODIES[name], all = function (how: Parameters<typeof evening>[2]): ReturnType<typeof largest> { const s = evening(name, of, how); assert.ok(s.length > 60, 'it was there'); return largest(s); };
  const check = function (got: ReturnType<typeof largest>, plain: ReturnType<typeof largest> | null, say: string): void {
    for (const k of Object.keys(got)) {
      assert.ok(got[k].change < 0.30, name + ': the ' + k + ' is there, or gone, by ' + (100 * got[k].change).toFixed(0) + '% of it in one frame, at beat ' + got[k].at.toFixed(2) + say);
      if (plain) assert.ok(got[k].move < Math.max(1.35 * plain[k].move, 0.012) + PIXEL, name + ': the ' + k + ' moves by ' + (got[k].move * 1080).toFixed(0) + ' pixels in one frame, in plain play by ' + (plain[k].move * 1080).toFixed(0) + say);
    }
  };
  test('hints: no body jumps or stands there at once: ' + name + ', mixed in, and leaving to its last frame', function () {
    for (const bpm of [120, 140]) { check(all({ side: 'coming', bpm, on: 90 }), null, ', mixed in at ' + bpm); check(all({ side: 'leaving', bpm, on: 0 }), null, ', leaving at ' + bpm); }
  });
  test('hints: no body jumps or stands there at once: ' + name + ', the mix taken back from a full hint: nothing is left on its last frame', function () {
    for (const bpm of [120, 128]) for (let on = 34; on < 66; on += 1.3) check(all({ side: 'coming', bpm, on, back: true }), null, ', taken back at beat ' + on.toFixed(1) + ' at ' + bpm);
  });
  if (name === 'Liquid Metal') test('hints: Liquid Metal, the mix taken back: the horse is gone while there is still metal to go under', function () {
    let most = 0;
    for (let on = 34; on < 66; on += 0.7) for (const s of evening(name, of, { side: 'coming', bpm: 128, on, back: true })) {
      const horse = inside(s.bodies.horse), rise = (s.bodies.metal.y + 0.62) / 0.18;
      most = Math.max(most, horse);
      assert.ok(horse < 0.05 || rise > 0.7, 'taken back at beat ' + on.toFixed(1) + ' it stands ' + (100 * horse).toFixed(0) + '% out of ' + (100 * rise).toFixed(0) + '% of the metal');
    }
    assert.ok(most > 0.8, 'it was out');
  });
  test('hints: no body jumps or stands there at once: ' + name + ', one hot cue on its own track with the hint full', function () {
    const plain = all({ side: 'coming', bpm: 128, on: 90 });
    for (const cue of [16, -16, 5.4, -2.7, 33]) for (let at = 40; at < 72; at += 1.3) check(all({ side: 'coming', bpm: 128, on: 90, cue, at }), plain, ', a cue of ' + cue + ' at beat ' + at.toFixed(1));
  });
}
test('the hint of Iso City: the train and the plane set off on a bar line of its own track, a dancer comes on a beat, and through hot cues they go on', function () {
  const h = hintOf('Iso City') as unknown as { ride: number; flight: number; here: number; laid: number; there: number[] };
  let trains = 0, planes = 0;
  for (const side of ['coming', 'leaving'] as const) for (const cues of CUES) {
    let ride = NaN, flight = NaN;
    cued(hintOf('Iso City'), side, cues, 72, function (o) {
      const say = ' (' + side + ', cues ' + JSON.stringify(cues) + ', beat ' + o.beatPos.toFixed(2) + ')', on = o.beatInBar === 0 && o.beatPhase < 0.08;
      if (h.ride >= 0 && !(ride >= 0)) { trains++; assert.ok(on, 'the train sets off on a bar line' + say); } else if (h.ride >= 0) assert.ok(h.ride - ride < 0.05 && h.ride > ride, 'it goes on' + say); else assert.ok(!(ride < 7.9), 'it is gone on its way' + say);
      if (h.flight >= 0 && !(flight >= 0)) { planes++; assert.ok(on, 'the plane sets off on a bar line' + say); } else if (h.flight >= 0) assert.ok(h.flight - flight < 0.05 && h.flight > flight, 'it goes on' + say); else assert.ok(!(flight < 7.4), 'it is gone on its way' + say);
      ride = h.ride; flight = h.flight;
    });
  }
  assert.ok(trains >= 15 && planes >= 15, trains + ' trains, ' + planes + ' planes');
  let was = 0, came = 0;
  play(hintOf('Iso City'), 'coming', 40, function (o) { if (h.here !== was) { came++; assert.ok(o.beatPhase < 0.08, 'a dancer at ' + o.beatPhase.toFixed(2) + ' of a beat'); } was = h.here; }, 0.4);
  assert.equal(came, 6);
});
