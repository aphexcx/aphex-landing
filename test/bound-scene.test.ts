// A scene bound to its track (Scene.bound) comes with that track and by the operator's hand, and never by chance: every way in which the page picks a
// scene by itself, many times over; its own track, whatever was on the screen before; and always a picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director, nameKey } from '../src/visualizer/director';
import { AudioFrame } from '../src/visualizer/audio';
import { Scene } from '../src/visualizer/scene';
import { Cdj, MAP, ms, named, Rig } from './cdj';
import { SCENES } from './scenes';

/** The page's scenes, by name and mark alone. */
const ALL = SCENES.map(function (s) { return { name: s.name, bound: !!s.bound }; }), BOUND = ALL.filter(function (s) { return s.bound; }).map(function (s) { return s.name; });
const stubs = function (of: { name: string; bound: boolean }[] = ALL): Scene[] {
  return of.map(function (s) { return { name: s.name, bound: s.bound, kind: 'both', scene: null, camera: null, bloom: 1, enter() { /* */ }, update() { /* */ }, resize() { /* */ } }; }) as unknown as Scene[];
};

test('the scenes that are bound to their track', function () { assert.deepEqual(BOUND, ['Rain Window']); });

/** A director, and a frame of plain music for it. */
class Page {
  t = 0; shown: string[] = [];
  constructor(readonly d: Director, readonly dt = 0.1) { this.see(); }
  frame(more: Partial<AudioFrame> = {}): AudioFrame {
    this.t += this.dt;
    const b = this.t * 2, k = Math.floor(b), on = Math.floor(b - 2 * this.dt) < k;
    return Object.assign({ time: this.t, dt: this.dt, bpm: 120, beatPos: b, beatPhase: b - k, beatIndex: k, beatInBar: k % 4, barPhase: (b % 4) / 4, beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.65, dropFlash: 0, build: 0,
      micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: on, onKick: on, onBar: on && k % 4 === 0, onPhrase: on && k % 16 === 0, onDrop: false, onBreakdown: false, onBuild: false, onFalseReturn: false }, more) as AudioFrame;
  }
  run(sec: number): void { for (const end = this.t + sec; this.t < end;) { this.d.update(this.frame()); this.see(); } }
  see(): void {
    assert.ok(this.d.alive, 'there is a picture');
    const n = this.d.cur.scene.name;
    if (n !== this.shown[this.shown.length - 1]) this.shown.push(n);
  }
}
const fresh = function (): Page { return new Page(new Director(stubs(), 0)); };
/** On the screen, whole. */
const current = function (p: Page): Scene { return p.d.cur.scene; };

/** What was on the screen, over many rolls. */
const WAYS: [string, () => string[]][] = [
  ['the page opens', function () { const out: string[] = []; for (let i = 0; i < 600; i++) out.push(current(fresh()).name); return out; }],
  ['a track without a scene of its own, one after another', function () {
    const out: string[] = [];
    for (let i = 0; i < 20; i++) { const p = fresh(); for (let n = 0; n < 60; n++) { p.d.handOver(null, p.frame()); p.run(10); } out.push(...p.shown); }
    return out;
  }],
  ['a track whose scene is not there', function () { const out: string[] = []; for (let i = 0; i < 600; i++) { const p = fresh(); p.d.handOver('No Such Scene', p.frame()); p.run(1); out.push(...p.shown); } return out; }],
  ['by ear, for hours', function () { const out: string[] = []; for (let i = 0; i < 6; i++) { const p = fresh(); p.run(4 * 3600); assert.ok(p.shown.length > 30, String(p.shown.length)); out.push(...p.shown); } return out; }],
  ['the scene on the screen breaks', function () { const out: string[] = []; for (let i = 0; i < 40; i++) { const p = fresh(); for (let n = 0; n < 18; n++) { p.d.markBroken(current(p), p.frame()); p.run(0.5); } out.push(...p.shown); } return out; }],
  ['the next scene does not come in', function () {
    const out: string[] = [];
    for (let i = 0; i < 600; i++) { const p = fresh(), s = p.d.scenes.filter(function (x) { return !x.bound && x !== current(p); })[i % 20]; s.enter = function () { throw new Error('made up'); }; const was = console.error; console.error = function () { /* it says so */ }; try { p.d.handOver(s.name, p.frame()); p.run(1); } finally { console.error = was; } out.push(...p.shown); }
    return out;
  }],
  ['a rehearsal of no scene in particular', function () { const out: string[] = []; for (let i = 0; i < 8; i++) { const p = fresh(); p.d.rehearse('phrase', []); p.run(1200); out.push(...p.shown); } return out; }],
  // And where a bound one is there, rightly, and its track's time is over: every road on which the page keeps a scene, or takes one back
  ['another track takes over while the page is still loading', function () {
    return after(function (p) { p.d.open = false; p.run(1); p.d.handOver(BOUND[0], p.frame()); p.run(1); assert.equal(current(p).name, BOUND[0]); p.d.handOver(null, p.frame()); p.run(1); p.d.open = true; });
  }],
  ['the scene after it breaks while it comes in', function () {
    return after(function (p) { p.d.handOver(BOUND[0], p.frame()); p.run(20); p.d.handOver(null, p.frame()); p.run(1); assert.equal(p.d.prev!.scene.name, BOUND[0]); p.d.markBroken(current(p), p.frame()); });
  }],
  ['the scene after it breaks while it waits for the change before', function () {
    return after(function (p) {
      p.d.handOver(BOUND[0], p.frame());
      for (let i = 0; i < 400 && !(p.d.mix > 0.5 && p.d.mix < 1); i++) p.run(0.1); // (before its middle that change runs back)
      p.d.handOver(null, p.frame());
      const waits = (p.d as unknown as { next: { scene: Scene } | null }).next;
      assert.ok(waits, 'it waits');
      p.d.markBroken(waits.scene, p.frame());
      p.run(4);
    });
  }],
];
/** What is on the screen from then on, once the track of the bound scene is over in this way. */
function after(way: (p: Page) => void): string[] {
  const out: string[] = [];
  for (let i = 0; i < 400; i++) { const p = fresh(); way(p); p.shown = []; p.see(); p.run(8); out.push(...p.shown); }
  return out;
}
for (const [what, roll] of WAYS) test('a bound scene never comes by chance: ' + what, function () {
  const seen = roll(), names = ALL.map(function (s) { return s.name; }).filter(function (n) { return seen.indexOf(n) >= 0; });
  assert.ok(seen.length > 100, what + ': ' + seen.length + ' rolls');
  assert.deepEqual(names, ALL.filter(function (s) { return !s.bound; }).map(function (s) { return s.name; }), 'every other one does');
});

test('the operator\'s hand brings it: by its key, by a step to it, by a lock', function () {
  for (const name of BOUND) for (const how of ['key', 'step', 'lock']) {
    const p = fresh(), all = p.d.scenes, i = all.map(function (s) { return s.name; }).indexOf(name);
    if (how === 'key') p.d.jump(all[i], p.frame());
    else if (how === 'lock') p.d.lock(all[i], true);
    else { p.d.jump(all[(i + all.length - 1) % all.length], p.frame()); p.run(5); p.d.jump(1, p.frame()); }
    p.run(5);
    assert.equal(current(p).name, name, how);
  }
});

test('its own track keeps the bound scene: while the page is loading, and when the one a key brings breaks', function () {
  const p = fresh();
  p.d.open = false;
  p.d.handOver(BOUND[0], p.frame()); p.run(1); p.d.open = true; p.run(20);
  assert.equal(current(p).name, BOUND[0]);
  p.d.jump(1, p.frame()); p.run(0.2);
  assert.equal(p.d.prev!.scene.name, BOUND[0]);
  p.d.markBroken(current(p), p.frame()); p.run(1);
  assert.equal(current(p).name, BOUND[0]);
  const q = fresh(), first = current(q);
  q.d.open = false;
  q.d.handOver(null, q.frame());
  assert.equal(current(q), first, 'any other scene that is there already stays for a track without one');
});

test('there is always a picture: the other scene stays where only a bound one is left, and a bound one plays where nothing else can', function () {
  const two = function (): Scene[] { return stubs([{ name: 'Bound', bound: true }, { name: 'Free', bound: false }]); };
  for (let i = 0; i < 40; i++) {
    const p = new Page(new Director(two(), 0));
    assert.equal(current(p).name, 'Free');
    p.d.handOver(null, p.frame());
    p.run(1300); // (and its story, told to the end, begins again)
    assert.deepEqual(p.shown, ['Free']);
    assert.equal(p.d.handOver('Bound', p.frame()), true);
    p.run(20);
    p.d.markBroken(p.d.scenes[1], p.frame());
    p.d.handOver(null, p.frame());
    p.run(20);
    assert.deepEqual(p.shown, ['Free', 'Bound'], 'it stays, its track is over and there is no other');
    const q = new Page(new Director(two(), 0));
    q.d.markBroken(q.d.scenes[1], q.frame());
    q.run(1);
    assert.equal(current(q).name, 'Bound', 'better than no picture');
  }
});

// ---- From the decks: B is the bound scene's own track, C has another one, A has none ----

const first = function (x: string): number { return MAP.chapters.filter(function (c) { return c.chapter === x; })[0].fromBeat; };
function booth(): { r: Rig; plays: (n: number, title: string, beat?: number) => void; key: (name: string) => void; on: () => string } {
  let r: Rig;
  do {
    r = new Rig({ 'B|nobody|167': 'bound one', 'C|nobody|167': 'Nixie' }, ['Sign', 'Bound One', 'Nixie', 'Horizon', 'Lattice']);
    (r.director.scenes[1] as { bound?: boolean }).bound = true;
  } while (r.director.cur.scene.bound); // (this rig's director was made before the mark)
  return {
    r,
    /** The deck plays this track from there on, and no other does; until its scene is on the screen. */
    plays: function (n, title, beat = first('groove')) {
      for (const c of r.cdjs) c.playing = c.onAir = false;
      const c = new Cdj(n);
      r.cdjs = r.cdjs.filter(function (x) { return x.n !== n; }).concat(c);
      r.send({ t: 'track', deck: n, analysis: null, ref: title } as never);
      c.ref = c.statusRef = c.told = title;
      r.send({ t: 'track', deck: n, analysis: named(title), ref: title } as never);
      c.ms = ms(beat); c.playing = c.onAir = true;
      r.run(22);
    },
    key: function (name) { r.director.jump(r.director.scenes.filter(function (s) { return s.name === name; })[0], r.a); r.run(4); },
    on: function () { return r.director.cur.scene.name; },
  };
}

test('from the decks: its own track always gets the bound scene, and no other track gets it back', function () {
  const rows: [string, (b: ReturnType<typeof booth>) => void, RegExp][] = [
    ['its own track', function (b) { b.plays(1, 'B'); }, /^Bound One$/],
    ['its own track, after the scene was on the screen for another one, by a key', function (b) { b.plays(1, 'A'); b.key('Bound One'); b.plays(2, 'C'); b.plays(1, 'B'); }, /^Bound One$/],
    ['its own track again, after a key had taken the scene away from it', function (b) { b.plays(1, 'B'); b.key('Horizon'); b.plays(2, 'C'); b.plays(1, 'B'); }, /^Bound One$/],
    ['another track again, that had the scene by a key', function (b) { b.plays(1, 'A'); b.key('Bound One'); b.plays(2, 'C'); b.plays(1, 'A'); }, /^(Sign|Horizon|Lattice)$/],
    ['any other scene is remembered as before', function (b) { b.plays(1, 'C'); b.key('Horizon'); b.plays(2, 'B'); b.plays(1, 'C'); }, /^Horizon$/],
  ];
  for (const [what, run, want] of rows) for (let i = 0; i < 4; i++) { const b = booth(); run(b); assert.match(b.on(), want, what + ': ' + b.r.log.join(' / ')); }
});

test('from the decks: the page opens in the bound scene\'s track, and another one takes over before it is ready', function () {
  for (const loading of [14, 18, 30]) for (let i = 0; i < 4; i++) {
    const b = booth();
    b.r.director.open = false;
    b.plays(1, 'B');
    assert.equal(b.on(), 'Bound One');
    for (const c of b.r.cdjs) c.playing = c.onAir = false;
    b.plays(2, 'A');
    b.r.run(loading - 14);
    b.r.director.open = true;
    b.r.run(30);
    assert.match(b.on(), /^(Sign|Horizon|Lattice|Nixie)$/, loading + ' s');
  }
});

test('nameKey: a pairing may write a bound scene\'s name in any way', function () { for (const n of BOUND) assert.equal(nameKey(n), nameKey(n.toUpperCase().replace(/ /g, ''))); });
