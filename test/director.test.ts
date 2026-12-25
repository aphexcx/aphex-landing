// The director never brings back a scene that threw.
import test from 'node:test';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { Director } from '../src/visualizer/director';
import { MAX_SCENE_SEC } from '../src/visualizer/story';
import { Kind, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

interface Spec { name: string; kind: Kind; throws?: boolean }

function scenes(specs: Spec[]): Scene[] {
  return specs.map(function (s): Scene {
    return {
      name: s.name, kind: s.kind, scene: null as never, camera: null as never, bloom: 1,
      enter: function () { if (s.throws) throw new Error(s.name + ' failed to enter'); },
      update: function () { /* */ }, resize: function () { /* */ },
    };
  });
}

function frame(time: number, breakdown: boolean): AudioFrame {
  return {
    time, dt: 1 / 60, bpm: 120, beatPos: time * 2, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: false, confidence: 0, breakdown, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false, onFalseReturn: false,
  };
}

interface Row {
  name: string;
  specs: Spec[];
  /** Drive the director; return nothing. Every frame's current scene is checked. */
  act: (d: Director, s: Scene[], tick: (bd: boolean) => void) => void;
  /** The scenes allowed to be current at the end (by name); none = any healthy one. */
  end?: string[];
}

const ROWS: Row[] = [
  {
    name: 'the scene the page opens with throws on enter',
    specs: [{ name: 'calm', kind: 'break', throws: true }, { name: 'peak', kind: 'peak' }],
    act: function () { /* constructor only */ },
    end: ['peak'],
  },
  {
    name: 'a scene that throws on enter is passed over, breakdowns or not',
    specs: [{ name: 'p1', kind: 'peak' }, { name: 'p2', kind: 'peak' }, { name: 'brk', kind: 'break', throws: true }],
    act: function (d, s, tick) { for (let i = 0; i < 200; i++) tick(i % 40 < 20); },
  },
  {
    name: 'half of the scenes throw on enter: any healthy scene, never a broken one',
    specs: [{ name: 'p1', kind: 'peak' }, { name: 'b1', kind: 'break', throws: true }, { name: 'b2', kind: 'break', throws: true }, { name: 'both', kind: 'both' }],
    act: function (d, s, tick) { for (let i = 0; i < 400; i++) tick(i % 30 < 15); },
  },
  {
    name: 'the keys step onto a broken scene',
    specs: [{ name: 'a', kind: 'peak' }, { name: 'bad', kind: 'peak', throws: true }, { name: 'c', kind: 'both' }],
    act: function (d, s, tick) {
      for (let i = 0; i < 12; i++) { d.jump(1, frame(1 + i, false)); tick(false); d.jump(-1, frame(1 + i, false)); tick(false); }
      d.jump(s[1], frame(30, false)); tick(false);
    },
  },
  {
    name: 'a scene locked by key or ?scene= is broken',
    specs: [{ name: 'a', kind: 'peak' }, { name: 'bad', kind: 'peak', throws: true }, { name: 'c', kind: 'break' }],
    act: function (d, s, tick) {
      d.locked = s[1];
      tick(false);
      assert.equal(d.locked, null, 'the lock lets go in the frame the scene fails');
      for (let i = 0; i < 60; i++) tick(false);
    },
  },
  {
    name: 'a scene that throws while rendering is never picked again',
    specs: [{ name: 'a', kind: 'peak' }, { name: 'b', kind: 'peak' }, { name: 'c', kind: 'break' }],
    act: function (d, s, tick) {
      tick(false);
      d.markBroken(s[0], frame(2, false)); d.markBroken(s[1], frame(2, false));
      for (let i = 0; i < 200; i++) tick(i % 20 < 10);
    },
    end: ['c'],
  },
  {
    name: 'nothing healthy is left but the current scene: it stays',
    specs: [{ name: 'only', kind: 'peak' }, { name: 'bad1', kind: 'break', throws: true }, { name: 'bad2', kind: 'peak', throws: true }],
    act: function (d, s, tick) { for (let i = 0; i < 100; i++) tick(i % 20 < 10); d.jump(1, frame(9, false)); tick(false); },
    end: ['only'],
  },
];

for (const row of ROWS) {
  test('broken scenes: ' + row.name, function () {
    const s = scenes(row.specs);
    const bad = new Set(row.specs.filter(function (x) { return x.throws; }).map(function (x) { return x.name; }));
    for (let trial = 0; trial < 20; trial++) {
      const broken = new Set<string>();
      const d = new Director(s, 0);
      const mark = d.markBroken.bind(d);
      d.markBroken = function (sc: Scene, a: AudioFrame) { broken.add(sc.name); mark(sc, a); };
      let t = 0.5;
      const check = function (): void {
        const n = d.cur.scene.name;
        assert.ok(!bad.has(n) && !broken.has(n), 'current scene ' + n + ' is broken');
      };
      check();
      const tick = function (bd: boolean): void { t += 0.5; d.update(frame(t, bd)); check(); };
      row.act(d, s, tick);
      if (row.end) assert.ok(row.end.indexOf(d.cur.scene.name) >= 0, 'ends on ' + d.cur.scene.name);
      assert.equal(d.locked === null || !bad.has(d.locked.name), true, 'no lock on a broken scene');
    }
  });
}

// ---- Nothing left to draw (every scene failed): the director says so, and installs no failed scene as alive ----
const EXHAUSTED: Array<{ name: string; specs: Spec[]; act: (d: Director, s: Scene[]) => void }> = [
  { name: 'every scene throws on enter', specs: [{ name: 'a', kind: 'break', throws: true }, { name: 'b', kind: 'peak', throws: true }], act: function () { /* */ } },
  { name: 'no scene was built at all', specs: [], act: function () { /* */ } },
  {
    name: 'the only scene throws while rendering', specs: [{ name: 'only', kind: 'peak' }],
    act: function (d, s) { d.markBroken(s[0], frame(1, false)); },
  },
  {
    name: 'the last healthy scene throws while rendering', specs: [{ name: 'a', kind: 'peak' }, { name: 'bad', kind: 'break', throws: true }],
    act: function (d, s) { d.update(frame(1, true)); d.markBroken(d.cur.scene, frame(1, true)); },
  },
];
for (const row of EXHAUSTED) {
  test('nothing left to draw: ' + row.name, function () {
    const s = scenes(row.specs);
    const d = new Director(s, 0);
    row.act(d, s);
    assert.equal(d.alive, false);
    for (let i = 0; i < 50; i++) { d.update(frame(2 + i * 0.5, i % 10 < 5)); d.jump(1, frame(2 + i * 0.5, false)); }
    assert.equal(d.alive, false, 'and stays so: the page shows its still logo');
  });
}
test('nothing left to draw: a healthy director is alive', function () {
  const d = new Director(scenes([{ name: 'a', kind: 'peak' }, { name: 'b', kind: 'break' }]), 0);
  assert.equal(d.alive, true);
});

// ---- A lock from the keys lets go when the scene's longest time is up; one from the URL stays ----
test('lock: a key lock lets go after MAX_SCENE_SEC, a URL lock never does', function () {
  for (const stays of [false, true]) {
    const s = scenes([{ name: 'a', kind: 'peak' }, { name: 'b', kind: 'peak' }, { name: 'c', kind: 'break' }]);
    const d = new Director(s, 0);
    let t = 10;
    d.update(frame(t, false));
    d.lock(s[2], stays);
    let letGo = -1;
    for (; t < 10 + 3 * MAX_SCENE_SEC; t += 0.5) {
      d.update(frame(t, false));
      if (d.locked === null && letGo < 0) letGo = t;
      if (letGo < 0) assert.equal(d.cur.scene, s[2], 'the locked scene plays');
    }
    if (stays) assert.equal(letGo, -1, 'a URL lock stays');
    else assert.ok(letGo >= 10 + MAX_SCENE_SEC && letGo <= 10 + MAX_SCENE_SEC + 0.5, 'let go at ' + letGo);
  }
});
test('lock: back to automatic from the keys clears a key lock and a URL lock alike', function () {
  const s = scenes([{ name: 'a', kind: 'peak' }, { name: 'b', kind: 'break' }]);
  const d = new Director(s, 0);
  d.lock(s[0], true);
  d.lock(null, false);
  d.update(frame(1, false));
  assert.equal(d.locked, null);
});

// ---- A scene whose shader would not compile or link: treated as a scene that throws ----
interface GlScene extends Scene { mats: THREE.Material[] }
function glScenes(specs: Array<{ name: string; kind: Kind; mats?: number }>): GlScene[] {
  return specs.map(function (s): GlScene {
    const sc = new THREE.Scene();
    const mats: THREE.Material[] = [];
    for (let i = 0; i < (s.mats || 1); i++) {
      const m = new THREE.MeshBasicMaterial();
      mats.push(m);
      const g = new THREE.Group(); // nested, as the scenes build them
      g.add(new THREE.Mesh(new THREE.BufferGeometry(), i === 2 ? [new THREE.MeshBasicMaterial(), m] : m));
      sc.add(g);
    }
    return {
      name: s.name, kind: s.kind, scene: sc, camera: null as never, bloom: 1, mats,
      enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ },
    };
  });
}
interface ProgRow {
  name: string;
  specs: Array<{ name: string; kind: Kind; mats?: number }>;
  /** The materials whose programs fail, as scene name: material index. */
  bad: (s: GlScene[]) => THREE.Material[];
  setup?: (d: Director, s: GlScene[]) => void;
  marked: number;
  /** The scenes that end broken (never current again); a healthy one plays unless all are. */
  broken: string[];
  lock?: 'gone' | 'kept';
}
const PROGS: ProgRow[] = [
  { name: 'every program runs: nothing happens', specs: [{ name: 'a', kind: 'break' }, { name: 'b', kind: 'peak' }], bad: function () { return []; }, marked: 0, broken: [] },
  {
    name: 'the current scene\'s only program fails, and so does the next one picked: a healthy one within two frames', specs: [{ name: 'a', kind: 'break' }, { name: 'b', kind: 'break' }, { name: 'c', kind: 'peak' }],
    bad: function (s) { return s[0].mats.concat(s[1].mats); }, marked: 2, broken: ['a', 'b'],
  },
  {
    name: 'one of five programs fails (inside a material array)', specs: [{ name: 'a', kind: 'break', mats: 5 }, { name: 'b', kind: 'break', mats: 5 }, { name: 'c', kind: 'peak' }],
    bad: function (s) { return [s[0].mats[2], s[1].mats[2]]; }, marked: 2, broken: ['a', 'b'],
  },
  {
    name: 'in a crossfade the scene going out fails: the blame is its, the one coming in plays on', specs: [{ name: 'out', kind: 'peak' }, { name: 'in', kind: 'peak' }, { name: 'brk', kind: 'break' }],
    // 'out' has fully come in (a change starts from the picture most on screen) when the lock moves to 'in'
    setup: function (d, s) { d.lock(s[0], true); for (let i = 0; i <= 60; i++) d.update(frame(1 + i / 60, false)); d.lock(s[1], true); d.update(frame(3, false)); },
    bad: function (s) { return s[0].mats; }, marked: 1, broken: ['out'],
  },
  {
    name: 'in a crossfade the scene coming in fails: the blame is its', specs: [{ name: 'out', kind: 'peak' }, { name: 'in', kind: 'peak' }, { name: 'brk', kind: 'break' }],
    setup: function (d, s) { d.lock(s[0], true); d.update(frame(1, false)); d.update(frame(2, false)); d.lock(s[1], false); d.update(frame(3, false)); },
    bad: function (s) { return s[1].mats; }, marked: 1, broken: ['in'], lock: 'gone',
  },
  {
    name: 'a scene locked by ?scene= fails: the lock lets go', specs: [{ name: 'a', kind: 'peak' }, { name: 'b', kind: 'peak' }],
    setup: function (d, s) { d.lock(s[1], true); d.update(frame(1, false)); d.update(frame(9, false)); },
    bad: function (s) { return s[1].mats; }, marked: 1, broken: ['b'], lock: 'gone',
  },
  {
    name: 'every scene fails: none is left (the still logo)', specs: [{ name: 'a', kind: 'break' }, { name: 'b', kind: 'peak' }],
    bad: function (s) { return s[0].mats.concat(s[1].mats); }, marked: 2, broken: ['a', 'b'],
  },
];
for (const row of PROGS) {
  test('shaders that do not compile: ' + row.name, function () {
    const random = Math.random;
    Math.random = function () { return 0; }; // the shows come in the order of the row
    try { programs(row); } finally { Math.random = random; }
  });
}
function programs(row: ProgRow): void {
    const s = glScenes(row.specs);
    const d = new Director(s, 0);
    if (row.setup) row.setup(d, s);
    const bad = new Set(row.bad(s));
    const runs = function (m: THREE.Material): boolean { return !bad.has(m); };
    // the frame that draws them, then the frames after it: every one checked, as the page does
    let marked = 0;
    for (let i = 0; i < 2; i++) marked += d.checkPrograms(frame(9, false), runs);
    if (row.broken.length < s.length) {
      const curMats = (d.cur.scene as GlScene).mats;
      assert.ok(d.alive && curMats.every(function (m) { return !bad.has(m); }), 'a healthy scene within two frames');
    }
    for (let i = 0; i < 200; i++) { marked += d.checkPrograms(frame(10 + i * 0.5, i % 40 > 30), runs); d.update(frame(10 + i * 0.5, i % 40 > 30)); }
    assert.equal(marked, row.marked, 'scenes marked');
    const want = row.broken;
    for (const n of want) {
      for (let i = 0; i < 100; i++) {
        d.update(frame(200 + i, i % 20 > 10));
        assert.ok(!d.alive || d.cur.scene.name !== n, n + ' came back');
      }
    }
    if (want.length === s.length) assert.equal(d.alive, false);
    else assert.equal(d.alive, true);
    if (row.lock === 'gone') assert.equal(d.locked, null);
}

// ---- The frame's number: a scene's one way to know that it was not drawn on the frame before (bead al-cai) ----
test('frame numbers: the next one on every frame a show is seen, also after a stall; a gap when it was not', function () {
  const s = scenes([{ name: 'a', kind: 'peak' }, { name: 'b', kind: 'peak' }]);
  const d = new Director(s, 0);
  const last = new Map<Scene, number>();
  let t = 0.5, gaps = 0, both = 0;
  // as main.ts: only a show that is seen is updated
  const tick = function (dt: number): void {
    t += dt;
    d.update(Object.assign(frame(t, false), { dt: Math.min(dt, 0.5) }));
    const v = d.seen();
    if (v.cur && v.prev && d.prev) { both++; assert.equal(d.cur.frame.frame, d.prev.frame.frame, 'one number for both shows of a frame'); }
    for (const x of [v.cur ? d.cur : null, v.prev ? d.prev : null]) if (x) {
      const n = x.frame.frame!, was = last.get(x.scene);
      if (was !== undefined && n !== was + 1) gaps++;
      last.set(x.scene, n);
    }
  };
  for (let i = 0; i < 20; i++) tick(1 / 60);
  tick(3); tick(60); tick(1 / 60);
  assert.equal(gaps, 0, 'a page that stood still is no gap');
  const first = d.cur.scene;
  d.jump(1, frame(t, false));
  for (let i = 0; i < 200 && d.cur.scene === first || d.prev; i++) tick(1 / 60);
  assert.notEqual(d.cur.scene, first);
  assert.ok(both > 0, 'both were seen at once on the way');
  assert.equal(gaps, 0);
  for (let i = 0; i < 5; i++) tick(1 / 60);
  d.jump(-1, frame(t, false));
  for (let i = 0; i < 5; i++) tick(1 / 60);
  assert.equal(gaps, 1, 'the first show comes back after frames without it');
});
