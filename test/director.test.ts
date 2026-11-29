// The director never brings back a scene that threw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director, MAX_SCENE_SEC } from '../src/visualizer/director';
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
    onPhrase: false, onDrop: false, onBreakdown: false,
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
    name: 'the opening calm scene throws on enter',
    specs: [{ name: 'calm', kind: 'break', throws: true }, { name: 'peak', kind: 'peak' }],
    act: function () { /* constructor only */ },
    end: ['peak'],
  },
  {
    name: 'the only break scene throws on enter: a breakdown falls to any healthy scene',
    specs: [{ name: 'p1', kind: 'peak' }, { name: 'p2', kind: 'peak' }, { name: 'brk', kind: 'break', throws: true }],
    act: function (d, s, tick) { for (let i = 0; i < 200; i++) tick(i % 40 < 20); },
  },
  {
    name: 'no healthy scene of the wanted kind is left: any healthy scene, never a broken one',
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
