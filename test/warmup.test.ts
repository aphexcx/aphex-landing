// Every scene is made ready before the picture is shown: the order of a round, a scene that fails while being
// made ready, a round that runs again (a restored context), the frame a scene is drawn with, and a click
// during the round.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { SCENES } from './scenes';
import { COMPILE_WAIT, drawWhole, graphsOf, pageElement, programRuns, readyText, showStarts, WARM_T, WarmGpu, Warmup, warmFrame } from '../src/visualizer/warmup';
import { Director } from '../src/visualizer/director';
import { AT_REST, Frame, Kind, Scene, updateShared } from '../src/visualizer/scene';
import { ShadertoyScene } from '../src/visualizer/scenes/shadertoy-kit';
import { liquidMetal } from '../src/visualizer/scenes/liquid-metal';
import { STORY_AT_REST } from '../src/visualizer/story';
import { blackHole } from '../src/visualizer/scenes/black-hole';
import { nixie } from '../src/visualizer/scenes/nixie';
import { chillwavePlanet } from '../src/visualizer/scenes/chillwave-planet';
import { AudioFrame } from '../src/visualizer/audio';

interface Spec {
  name: string;
  /** The frame (counted from the round's first) from which its programs say they are compiled; Infinity: never. */
  compiledAt?: number;
  compileThrows?: boolean;
  compiledThrows?: boolean;
  drawThrows?: boolean;
  /** A program of it would not run (drawn, but three's diagnostics say so). */
  badProgram?: boolean;
}

function scene(name: string, kind: Kind = 'both'): Scene {
  return { name, kind, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}

/** What a round reads of the director: its scenes, and the ones that are out, each with why (a round's drop puts them there). */
interface Show { scenes: Scene[]; broken: Map<Scene, string> }
function showOf(scenes: Scene[]): Show { return { scenes, broken: new Map<Scene, string>() }; }

interface Run { log: string[]; doneAt: number; ready: number; dropped: number; drops: string[] }

/** Runs a round frame by frame (one frame a `dt` seconds) until it is done, or `max` frames. */
function round(specs: Spec[], opts: { dt?: number; max?: number; sharedThrows?: boolean } = {}): Run & { w: Warmup; show: Show; byName: Map<Scene, Spec> } {
  const ss = specs.map(function (s) { return scene(s.name); });
  const byName = new Map<Scene, Spec>();
  ss.forEach(function (s, i) { byName.set(s, specs[i]); });
  const show = showOf(ss), w = new Warmup(show);
  const r = drive(w, byName, Object.assign({ show }, opts));
  return Object.assign(r, { w, show, byName });
}

function drive(w: Warmup, byName: Map<Scene, Spec>, opts: { dt?: number; max?: number; sharedThrows?: boolean; t0?: number; show?: Show } = {}): Run {
  const log: string[] = [];
  const drops: string[] = [];
  const dt = opts.dt || 1 / 60;
  let frame = 0;
  const gpu: WarmGpu = {
    compile: function (s) { log.push(frame + ' compile ' + s.name); if (byName.get(s)!.compileThrows) throw new Error('no'); },
    compiled: function (s) {
      const sp = byName.get(s)!;
      if (sp.compiledThrows) throw new Error('cannot tell');
      return frame >= (sp.compiledAt === undefined ? 0 : sp.compiledAt);
    },
    draw: function (s) { log.push(frame + ' draw ' + s.name); const sp = byName.get(s)!; if (sp.drawThrows) throw new Error('no'); return !sp.badProgram; },
    shared: function () { log.push(frame + ' shared'); if (opts.sharedThrows) throw new Error('no'); },
    drop: function (s, why) { drops.push(s.name); if (opts.show) opts.show.broken.set(s, why); },
  };
  let doneAt = -1;
  for (; frame < (opts.max || 2000); frame++) {
    assert.equal(w.done, false, 'no picture before the round is done (frame ' + frame + ')');
    w.step((opts.t0 || 0) + frame * dt, gpu);
    if (w.done) { doneAt = frame; break; }
  }
  return { log, doneAt, ready: w.ready, dropped: w.dropped, drops };
}

interface Row {
  name: string;
  specs: Spec[];
  dt?: number;
  sharedThrows?: boolean;
  log: string[];
  drops?: string[];
}

const ROWS: Row[] = [
  {
    name: 'every program starts compiling in the first frame; then one scene a frame, in order; the page\'s passes last',
    specs: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    log: ['0 compile a', '0 compile b', '0 compile c', '1 draw a', '2 draw b', '3 draw c', '4 shared'],
  },
  {
    name: 'a scene still compiling is passed over for the next one whose programs are done',
    specs: [{ name: 'a', compiledAt: 5 }, { name: 'b' }, { name: 'c', compiledAt: 3 }],
    log: ['0 compile a', '0 compile b', '0 compile c', '1 draw b', '3 draw c', '5 draw a', '6 shared'],
  },
  {
    name: 'programs that never say they are done are drawn anyway once COMPILE_WAIT has passed',
    specs: [{ name: 'a', compiledAt: Infinity }, { name: 'b', compiledAt: Infinity }],
    dt: 1,
    log: ['0 compile a', '0 compile b', COMPILE_WAIT + ' draw a', (COMPILE_WAIT + 1) + ' draw b', (COMPILE_WAIT + 2) + ' shared'],
  },
  {
    name: 'a scene that cannot say whether it compiled is drawn (the draw tells)',
    specs: [{ name: 'a', compiledThrows: true }],
    log: ['0 compile a', '1 draw a', '2 shared'],
  },
  {
    name: 'a scene whose compile throws is dropped at once; the others are made ready',
    specs: [{ name: 'a' }, { name: 'b', compileThrows: true }, { name: 'c' }],
    log: ['0 compile a', '0 compile b', '0 compile c', '1 draw a', '2 draw c', '3 shared'],
    drops: ['b'],
  },
  {
    name: 'a scene whose first draw throws (its update, its own passes) is dropped; the next frame goes on',
    specs: [{ name: 'a', drawThrows: true }, { name: 'b' }],
    log: ['0 compile a', '0 compile b', '1 draw a', '2 draw b', '3 shared'],
    drops: ['a'],
  },
  {
    name: 'a scene with a program that would not run is dropped',
    specs: [{ name: 'a' }, { name: 'b', badProgram: true }, { name: 'c' }],
    log: ['0 compile a', '0 compile b', '0 compile c', '1 draw a', '2 draw b', '3 draw c', '4 shared'],
    drops: ['b'],
  },
  {
    name: 'every scene fails: the round still ends (the director then has no scene, and the page its still logo)',
    specs: [{ name: 'a', compileThrows: true }, { name: 'b', drawThrows: true }, { name: 'c', badProgram: true }],
    log: ['0 compile a', '0 compile b', '0 compile c', '1 draw b', '2 draw c', '3 shared'],
    drops: ['a', 'b', 'c'],
  },
  {
    name: 'the page\'s own passes throw: the round still ends (the show\'s frames then say what is wrong)',
    specs: [{ name: 'a' }],
    sharedThrows: true,
    log: ['0 compile a', '1 draw a', '2 shared'],
  },
  {
    name: 'no scene at all: the page\'s passes, and done',
    specs: [],
    log: ['1 shared'],
  },
];

for (const row of ROWS) {
  test('warm-up: ' + row.name, function () {
    const r = round(row.specs, { dt: row.dt, sharedThrows: row.sharedThrows });
    assert.deepEqual(r.log, row.log);
    assert.ok(r.doneAt >= 0, 'the round ends');
    const drops = row.drops || [];
    assert.deepEqual(r.drops, drops, 'dropped through the director');
    assert.equal(r.dropped, drops.length);
    assert.equal(r.ready, row.specs.length - drops.length);
    assert.equal(r.w.total, row.specs.length);
  });
}

test('warm-up: a round that is done stays done and asks nothing more', function () {
  const r = round([{ name: 'a' }]);
  const before = r.log.length;
  let asked = 0;
  const gpu: WarmGpu = {
    compile: function () { asked++; }, compiled: function () { asked++; return true; }, draw: function () { asked++; return true; },
    shared: function () { asked++; }, drop: function () { asked++; },
  };
  for (let i = 0; i < 10; i++) r.w.step(100 + i, gpu);
  assert.equal(asked, 0);
  assert.equal(r.log.length, before);
  assert.equal(r.w.done, true);
});

test('warm-up: a reset (a restored context, targets of another kind) makes every scene the show can play again, in a new round; one that is out stays out, and is said', function () {
  const r = round([{ name: 'a' }, { name: 'b', badProgram: true }, { name: 'c' }]);
  assert.equal(r.w.done, true);
  r.w.reset();
  assert.equal(r.w.done, false, 'no picture until the new round is done');
  assert.equal(r.w.ready, 0);
  assert.deepEqual([r.w.dropped, r.w.left], [1, ['b (it would not run)']]);
  // The new round starts late in the show: its compile wait counts from its own first frame
  const again = drive(r.w, r.byName, { t0: 5000, show: r.show });
  assert.deepEqual(again.log, ['0 compile a', '0 compile c', '1 draw a', '2 draw c', '3 shared']);
  assert.deepEqual(again.drops, []);
  assert.deepEqual([r.w.ready, r.w.dropped, r.w.left], [2, 1, ['b (it would not run)']]);
});

test('warm-up: a reset in the middle of a round starts it over', function () {
  const ss = [scene('a'), scene('b'), scene('c')];
  const byName = new Map<Scene, Spec>(ss.map(function (s): [Scene, Spec] { return [s, { name: s.name }]; }));
  const w = new Warmup(showOf(ss));
  const first = drive(w, byName, { max: 2 }); // compile, and one draw
  assert.deepEqual(first.log, ['0 compile a', '0 compile b', '0 compile c', '1 draw a']);
  w.reset();
  const second = drive(w, byName);
  assert.deepEqual(second.log, ['0 compile a', '0 compile b', '0 compile c', '1 draw a', '2 draw b', '3 draw c', '4 shared']);
  assert.equal(w.ready, 3);
});

// ---- Every scene: the round makes ready the director's own list, so registering a scene is all it takes ----

test('warm-up: a scene registered with the director is made ready without a line of its own, and every scene the show can reach was drawn first', function () {
  const list = [scene('galaxy', 'peak'), scene('machine', 'break'), scene('a scene registered in this test', 'peak'), scene('chamber', 'break')];
  const director = new Director(list, 0); // as main.ts does with its builders' scenes
  const byName = new Map<Scene, Spec>(list.map(function (s): [Scene, Spec] { return [s, { name: s.name }]; }));
  const w = new Warmup(director);
  const r = drive(w, byName);
  assert.ok(r.doneAt >= 0);
  assert.ok(r.log.indexOf('3 draw a scene registered in this test') >= 0, r.log.join(', '));
  const drawnInRound = new Set(r.log.filter(function (l) { return / draw /.test(l); }).map(function (l) { return l.replace(/^\d+ draw /, ''); }));
  // The operator's 'next scene', twice round the list: every scene it shows was drawn in the round
  const seen = new Set<string>();
  for (let i = 0; i < list.length * 2; i++) {
    director.jump(1, audioFrame());
    // where the key goes: the arriving show, or the show on screen when the key turned the change back to it
    const c = director.change;
    const to = c && director.prev && c.dir < 0 ? director.prev : director.cur;
    seen.add(to.scene.name);
    assert.ok(drawnInRound.has(to.scene.name), to.scene.name + ' shown without being made ready');
  }
  assert.equal(seen.size, list.length);
  // The list is read at each round's start: a scene the director gets later is in the next round
  const later = scene('added later');
  director.scenes.push(later);
  byName.set(later, { name: 'added later' });
  w.reset();
  assert.equal(w.total, 5);
  const again = drive(w, byName);
  assert.ok(again.log.indexOf('5 draw added later') >= 0, again.log.join(', '));
});

// ---- Every part of a scene: what its first frame hides is drawn in the round too ----

/** What three would draw of `root` with a camera that sees none of it (the worst case for culling). */
function drawn(root: THREE.Object3D): string[] {
  const out: string[] = [];
  (function walk(o: THREE.Object3D): void {
    if (!o.visible) return;
    const m = o as THREE.Mesh & { isPoints?: boolean; count?: number; isInstancedMesh?: boolean };
    if ((m.isMesh || m.isPoints) && !o.frustumCulled) {
      const g = m.geometry as THREE.BufferGeometry & { instanceCount?: number };
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const empty = g.drawRange.count === 0 || g.instanceCount === 0 || (m.isInstancedMesh && m.count === 0);
      if (!empty && mats.some(function (x) { return x.visible; })) out.push(o.name);
    }
    o.children.forEach(walk);
  })(root);
  return out;
}

/** Every property drawWhole may touch, for every part: it must all come back as it was. */
function state(root: THREE.Object3D): unknown[] {
  const out: unknown[] = [];
  root.traverse(function (o) {
    const m = o as THREE.Mesh & { count?: number };
    const g = m.geometry as (THREE.BufferGeometry & { instanceCount?: number }) | undefined;
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    out.push([o.name, o.visible, o.frustumCulled, g ? g.drawRange.count : null, g ? g.instanceCount : null,
      m.count === undefined ? null : m.count, mats.map(function (x) { return x.visible; })]);
  });
  return out;
}

function mesh(name: string, parts: { geo?: THREE.BufferGeometry; mat?: THREE.Material } = {}): THREE.Mesh {
  const m = new THREE.Mesh(parts.geo || new THREE.PlaneGeometry(1, 1), parts.mat || new THREE.MeshBasicMaterial());
  m.name = name;
  return m;
}

interface PartRow {
  name: string;
  build(root: THREE.Scene): void;
  /** What the round's draw draws (the camera sees none of it). */
  inDraw: string[];
  /** Hidden parts left hidden. */
  left?: string[];
}
const PART_ROWS: PartRow[] = [
  { name: 'a part the camera does not see in this frame (culled)', build: function (r) { r.add(mesh('m')); }, inDraw: ['m'] },
  { name: 'a mesh hidden until a burst (Flythrough\'s sparks)', build: function (r) {
    const p = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.PointsMaterial());
    p.name = 'sparks'; p.visible = false; r.add(p); r.add(mesh('floor'));
  }, inDraw: ['sparks', 'floor'] },
  { name: 'a hidden group: what is in it', build: function (r) {
    const g = new THREE.Group(); g.name = 'world'; g.visible = false; g.add(mesh('a')); g.add(mesh('b')); r.add(g);
  }, inDraw: ['a', 'b'] },
  { name: 'an empty draw range until a dive (the Sign\'s tunnel)', build: function (r) {
    const m = mesh('tunnel'); m.geometry.setDrawRange(0, 0); r.add(m);
  }, inDraw: ['tunnel'] },
  { name: 'one geometry with an empty draw range in two parts: it comes back empty', build: function (r) {
    const geo = new THREE.PlaneGeometry(1, 1); geo.setDrawRange(0, 0); r.add(mesh('x', { geo })); r.add(mesh('y', { geo }));
  }, inDraw: ['x', 'y'] },
  { name: 'an instanced geometry with no instances yet', build: function (r) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    geo.instanceCount = 0;
    r.add(mesh('trails', { geo }));
  }, inDraw: ['trails'] },
  { name: 'an instanced mesh with a count of 0', build: function (r) {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(), 8); m.name = 'pillars'; m.count = 0; r.add(m);
  }, inDraw: ['pillars'] },
  { name: 'a hidden material, shared by two parts', build: function (r) {
    const mat = new THREE.MeshBasicMaterial(); mat.visible = false; r.add(mesh('p', { mat })); r.add(mesh('q', { mat }));
  }, inDraw: ['p', 'q'] },
  { name: 'a hidden light stays hidden (it would change every lit program)', build: function (r) {
    const l = new THREE.PointLight(); l.name = 'flash'; l.visible = false; r.add(l); r.add(mesh('lit', { mat: new THREE.MeshStandardMaterial() }));
  }, inDraw: ['lit'], left: ['flash'] },
  { name: 'a hidden group that holds a light stays hidden, and so does what is in it', build: function (r) {
    const g = new THREE.Group(); g.name = 'rig'; g.visible = false; g.add(new THREE.PointLight()); g.add(mesh('lamp')); r.add(g); r.add(mesh('room'));
  }, inDraw: ['room'], left: ['rig'] },
];

for (const row of PART_ROWS) {
  test('warm-up draws every part: ' + row.name, function () {
    const root = new THREE.Scene();
    row.build(root);
    root.traverse(function (o) { o.frustumCulled = true; }); // the camera sees nothing: only what is never culled is drawn
    const before = state(root);
    let inDraw: string[] = [];
    const left = drawWhole(root, function () { inDraw = drawn(root); });
    assert.deepEqual(inDraw.slice().sort(), row.inDraw.slice().sort(), 'drawn in the round');
    assert.deepEqual(left.map(function (o) { return o.name; }), row.left || [], 'left hidden');
    assert.deepEqual(state(root), before, 'every part as it was after');
  });
}

test('warm-up draws every part: a draw that throws puts every part back too', function () {
  const root = new THREE.Scene();
  const hidden = mesh('hidden'); hidden.visible = false; hidden.geometry.setDrawRange(0, 0); root.add(hidden);
  const before = state(root);
  assert.throws(function () { drawWhole(root, function () { throw new Error('a program would not run'); }); });
  assert.deepEqual(state(root), before);
});

function audioFrame(): AudioFrame {
  return {
    time: 12, dt: 1 / 60, bpm: 124, beatPos: 20.5, beatPhase: 0.5, beatIndex: 20, beatInBar: 0, barPhase: 0.1,
    beat: 0.8, kick: 0.7, bass: 0.4, mid: 0.3, high: 0.2, level: 0.5, intensity: 0.9, dropFlash: 0.2, micState: 'live',
    hasSignal: true, locked: true, confidence: 0.9, breakdown: false, onBeat: true, onKick: true, onBar: true,
    onPhrase: true, onDrop: true, onBreakdown: true,
  };
}

test('warm-up: a scene the director is not drawing is drawn with the live sound but none of its one-frame events', function () {
  const colors = { a: {}, b: {}, c: {} } as Frame['colors'];
  const audio = Object.assign(audioFrame(), { onFalseReturn: true }); // an event added later is cleared too
  // the live frame is in the middle of a change of show (its own exit at a drop)
  const like: Frame = { audio, t: 31, beats: 62, travel: 700.25, dt: 1 / 60, colors, variant: 9, exit: 0.4, arrive: 1, moment: 'drop', own: true, moveBeats: 8 };
  const f = warmFrame(like);
  const ev = f.audio as AudioFrame & { onFalseReturn?: boolean };
  for (const k of ['onBeat', 'onKick', 'onBar', 'onPhrase', 'onDrop', 'onBreakdown', 'onFalseReturn'] as const) {
    assert.equal(ev[k], false, k + ' is cleared');
  }
  assert.equal(f.t, WARM_T, 'the scene\'s own clock far past any entry (its first real frame, at 0, is earlier)');
  assert.ok(WARM_T >= 600, 'past any time a show plays');
  assert.equal(f.beats, WARM_T * 124 / 60, 'its beats with it, at the live tempo');
  assert.equal(f.dt, 0, 'no time passes in it');
  assert.equal(f.travel, 700.25, 'the journey as it stands');
  assert.equal(f.colors, colors, 'the live colours (the same objects)');
  assert.equal(f.variant, 9);
  assert.deepEqual([f.exit, f.arrive, f.moment, f.own, f.moveBeats], [0, 1, null, false, 0], 'no change of show under way: it simply plays');
  assert.equal(f.audio.bpm, 124, 'the sound itself is the live one');
  assert.equal(f.audio.intensity, 0.9);
  assert.equal(f.audio.breakdown, false, 'a state, not an event: kept');
  assert.equal(audio.onBeat, true, 'the live frame is left as it was');
  assert.equal(like.t, 31);
});

// ---- A warm draw leaves no show believing it has already been entered ----
// Shows that find their own entry by their clock running back (f.t < lastT: Liquid Metal, Black Hole, Nixie's
// driver) must take their entry look on their first real frame at t 0 after the
// round drew them: that frame must leave the show as a fresh show's first frame does.

type Kit = { uniforms: { [k: string]: { value: unknown } } };
/** One frame of the show's own state: a kit show's onFrame, another show's whole update. */
function kitStep(s: Scene & Kit): (f: Frame) => void {
  if (!(s instanceof ShadertoyScene)) return function (f: Frame) { s.update(f); };
  const on = (s as unknown as { desc: { onFrame?: (f: Frame, s: ShadertoyScene) => void } }).desc.onFrame;
  return function (f: Frame) { if (on) on(f, s); };
}
/** Every number the show hands its shaders (textures left out). */
function uniformsOf(s: Kit): unknown {
  const out: { [k: string]: unknown } = {};
  Object.keys(s.uniforms).sort().forEach(function (k) {
    const v = s.uniforms[k].value as unknown;
    if (typeof v === 'number') out[k] = v;
    else if (v && typeof (v as { toArray?: unknown }).toArray === 'function' && !(v as { isTexture?: boolean }).isTexture) out[k] = (v as { toArray(): number[] }).toArray();
  });
  return out;
}
function withRandom<T>(seed: number, fn: () => T): T {
  const was = Math.random;
  let x = seed >>> 0;
  Math.random = function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  try { return fn(); } finally { Math.random = was; }
}
const ENTRY_ROWS: Array<{ name: string; make: () => Scene & Kit }> = [
  { name: 'Liquid Metal (its camera and light take the entry look, not a glide from the warm-up\'s)', make: liquidMetal },
  { name: 'Black Hole (a fresh disk time at entry)', make: blackHole },
  { name: 'Nixie (its driver enters again when the clock runs back)', make: nixie },
  { name: 'Chillwave Planet (its ways and its story begin anew)', make: chillwavePlanet },
];
for (const row of ENTRY_ROWS) {
  test('warm-up leaves no show entered: ' + row.name, function () {
    const colors = { a: new THREE.Color(1, 0, 0), b: new THREE.Color(0, 1, 0), c: new THREE.Color(0, 0, 1) };
    // the live frame while the page warms up (variant 0, mid-groove), and the show's first real frame much later
    // (another phrase's look, the director's clock at 0)
    const live: Frame = Object.assign({ audio: audioFrame(), t: 4, beats: 8, travel: 40, dt: 1 / 60, colors, variant: 0, story: STORY_AT_REST }, AT_REST);
    const first: Frame = Object.assign({ audio: Object.assign(audioFrame(), { onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false }),
      t: 0, beats: 0, travel: 900, dt: 1 / 60, colors, variant: 3, story: STORY_AT_REST }, AT_REST);
    const fresh = row.make();
    withRandom(42, function () { kitStep(fresh)(first); });
    const warmed = row.make();
    withRandom(7, function () { kitStep(warmed)(warmFrame(live)); });
    warmed.enter(); // the director's switch
    withRandom(42, function () { kitStep(warmed)(first); });
    assert.deepEqual(uniformsOf(warmed), uniformsOf(fresh), 'its first real frame after the round is an entry, as on a fresh show');
  });
}

interface ShowRow { name: string; mode: 'setup' | 'show'; asked: boolean; ready: boolean; lost?: boolean; now?: boolean; starts: boolean }
const SHOW_ROWS: ShowRow[] = [
  { name: 'setup, nobody asked: it stays in setup', mode: 'setup', asked: false, ready: true, starts: false },
  { name: 'a click while the scenes are being made ready: not yet', mode: 'setup', asked: true, ready: false, starts: false },
  { name: 'that click, once they are ready: the show starts', mode: 'setup', asked: true, ready: true, starts: true },
  { name: 'a page already in the show (a recovery reload) stays in it', mode: 'show', asked: false, ready: false, starts: false },
  { name: 'the show never starts twice', mode: 'show', asked: true, ready: true, starts: false },
  { name: 'a scene was lost, and the click waited for the scenes: not by itself', mode: 'setup', asked: true, ready: true, lost: true, starts: false },
  { name: 'a scene was lost, and the click is made now', mode: 'setup', asked: true, ready: true, lost: true, now: true, starts: true },
  { name: 'a click made now, before the scenes are ready: not yet', mode: 'setup', asked: true, ready: false, lost: true, now: true, starts: false },
];
for (const row of SHOW_ROWS) {
  test('the show starts: ' + row.name, function () {
    assert.equal(showStarts(row.mode, row.asked, row.ready, row.lost, row.now), row.starts);
  });
}

interface TextRow { name: string; done: boolean; ready: number; dropped: number; total: number; fetching?: string[]; left?: string[]; asked: boolean; text: string }
const TEXT_ROWS: TextRow[] = [
  { name: 'while it works', done: false, ready: 7, dropped: 0, total: 22, asked: false, text: 'getting scenes ready: 7 of 22' },
  { name: 'a dropped scene counts as dealt with', done: false, ready: 6, dropped: 1, total: 22, asked: false, text: 'getting scenes ready: 7 of 22' },
  { name: 'after a click', done: false, ready: 3, dropped: 0, total: 12, asked: true, text: 'getting scenes ready: 3 of 12 · the show starts when they are' },
  { name: 'ready', done: true, ready: 12, dropped: 0, total: 12, asked: false, text: '12 scenes ready' },
  { name: 'ready, one left out', done: true, ready: 11, dropped: 1, total: 12, left: ['b (it would not run)'], asked: false, text: '11 scenes ready · WILL NOT PLAY: b (it would not run) · reload the page to try again' },
  { name: 'ready, two left out', done: true, ready: 10, dropped: 2, total: 12, left: ['b (it would not run)', 'c (its files could not be had)'], asked: false, text: '10 scenes ready · WILL NOT PLAY: b (it would not run), c (its files could not be had) · reload the page to try again' },
  { name: 'one still being fetched', done: false, ready: 11, dropped: 0, total: 12, fetching: ['c'], asked: true, text: 'getting scenes ready: 11 of 12 · fetching c · the show starts when they are' },
  { name: 'many still being fetched: how many, not all their names', done: false, ready: 6, dropped: 0, total: 24, fetching: ['a', 'b', 'c', 'd', 'e'], asked: false, text: 'getting scenes ready: 6 of 24 · fetching the files of 5 scenes' },
  { name: 'one is known to be out, nobody has clicked', done: false, ready: 6, dropped: 1, total: 22, left: ['b (it would not run)'], asked: false, text: 'getting scenes ready: 7 of 22 · WILL NOT PLAY: b (it would not run)' },
  { name: 'one is known to be out, after a click', done: false, ready: 6, dropped: 1, total: 22, left: ['b (it would not run)'], asked: true, text: 'getting scenes ready: 7 of 22 · WILL NOT PLAY: b (it would not run) · the show then waits for another click or key' },
  { name: 'one scene', done: true, ready: 1, dropped: 0, total: 1, asked: false, text: '1 scene ready' },
];
for (const row of TEXT_ROWS) {
  test('the setup says: ' + row.name, function () {
    assert.equal(readyText(Object.assign({ fetching: [], left: [] }, row), row.asked), row.text);
  });
}

// ---- Follow-up of the gate's minors (r2): every graph a show draws, a lost context, a missing element ----

test('warm-up checks every graph a show draws: a kit show\'s passes with its own scene', function () {
  const kits: Array<[string, ShadertoyScene]> = [['Liquid Metal', liquidMetal()], ['Black Hole', blackHole()], ['Nixie', nixie()]];
  for (const [name, s] of kits) {
    const gs = graphsOf(s);
    assert.equal(gs[0], s.scene, name + ': its own scene first');
    const own = s.passes.map(function (p) { return p.scene; });
    assert.deepEqual(gs.slice(1, 1 + own.length), own, name + ': then every pass, in order');
    assert.equal(gs.length, 1 + own.length + (name === 'Black Hole' ? 0 : 1), name + ': and nothing more (Nixie: its fire; Liquid Metal: its horses)');
    const mats = new Set<THREE.Material>();
    gs.forEach(function (g) { g.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) mats.add(m); }); });
    s.passes.forEach(function (p) { assert.ok(mats.has(p.material), name + ': pass ' + p.id + '\'s program is compiled and checked'); });
  }
  const planet = chillwavePlanet(); // no kit show, with a pass of its own (its ground's baking)
  assert.deepEqual(graphsOf(planet), [planet.scene as THREE.Object3D].concat(planet.passScenes()), 'Chillwave Planet: its own scene, then its pass');
  assert.equal(graphsOf(planet).length, 2);
  const plain = scene('a plain show');
  (plain as { scene: THREE.Scene }).scene = new THREE.Scene();
  assert.deepEqual(graphsOf(plain), [plain.scene], 'a show without passes: its scene alone');
});

test('warm-up checks the fire\'s own pass in every show whose word burns: a flame shader that would not run is named as the page opens', function () {
  for (const name of ['Nixie', 'Particles', 'Solines']) {
    const s = SCENES.filter(function (x) { return x.name === name; })[0];
    assert.ok(s, name);
    let sheets = 0;
    graphsOf(s).forEach(function (g) { g.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.uniforms && m.uniforms.uSheet && m.uniforms.uGrid) sheets++; }); });
    assert.equal(sheets, 2, name + ': both sheets of flames');
  }
});

interface RunsRow { name: string; lost: boolean; program: { diagnostics?: { runnable: boolean } } | undefined; runs: boolean }
const RUNS_ROWS: RunsRow[] = [
  { name: 'no program yet (never drawn)', lost: false, program: undefined, runs: true },
  { name: 'linked, no diagnostics', lost: false, program: {}, runs: true },
  { name: 'runnable', lost: false, program: { diagnostics: { runnable: true } }, runs: true },
  { name: 'would not compile or link', lost: false, program: { diagnostics: { runnable: false } }, runs: false },
  { name: 'reads not runnable because the context was lost mid-draw: not a broken show (the restore warms it again)', lost: true, program: { diagnostics: { runnable: false } }, runs: true },
];
for (const row of RUNS_ROWS) {
  test('a program runs: ' + row.name, function () {
    const mat = new THREE.MeshBasicMaterial();
    const gl = { isContextLost: function () { return row.lost; } };
    const props = { get: function (m: unknown) { assert.equal(m, mat); return { currentProgram: row.program }; } };
    assert.equal(programRuns(gl, props, mat), row.runs);
  });
}

test('a page element the page file lacks is a stand-in: the frame loop reads and writes it without a throw', function () {
  const real = { id: 'ready', textContent: '' } as unknown as HTMLElement;
  const made: HTMLElement[] = [];
  const doc = {
    getElementById: function (id: string) { return id === 'ready' ? real : null; },
    createElement: function () { const e = { textContent: '', hidden: false, style: { display: '' }, classList: { add: function () { /* */ } } } as unknown as HTMLElement; made.push(e); return e; },
  };
  assert.equal(pageElement(doc, 'ready'), real, 'present: the element itself');
  for (const id of ['mic-note', 'hud', 'still', 'intro']) {
    const e = pageElement(doc, id);
    assert.ok(e && made.indexOf(e) >= 0, id + ': a stand-in, in no page');
    e.textContent = 'x'; e.hidden = !e.hidden; e.style.display = 'none'; e.classList.add('gone');
    assert.equal(e.textContent, 'x');
  }
});

// ---- A scene made of files (Scene.load)
interface Files { s: Scene; calls: number; come(): void; fail(): void }
function withFiles(name: string): Files {
  const o = { s: scene(name), calls: 0, come: function () { /* */ }, fail: function () { /* */ } };
  o.s.load = function () { o.calls++; return new Promise<void>(function (yes, no) { o.come = yes; o.fail = function () { no(new Error('404')); }; }); };
  return o;
}
/** A round played by hand: step(frames) steps on and lets what was promised come true. */
function byHand(ss: Scene[]): { w: Warmup; log: string[]; drops: string[]; step(n: number, dt?: number): Promise<void> } {
  const show = showOf(ss), w = new Warmup(show), log: string[] = [], drops: string[] = [];
  let t = 0;
  const gpu: WarmGpu = {
    compile: function (s) { log.push('compile ' + s.name); }, compiled: function () { return true; }, draw: function (s) { log.push('draw ' + s.name); return true; },
    shared: function () { log.push('shared'); }, drop: function (s, why) { drops.push(s.name); show.broken.set(s, why); },
  };
  return { w, log, drops, step: async function (n: number, dt = 1 / 60): Promise<void> { for (let i = 0; i < n; i++) { w.step(t, gpu); t += dt; await Promise.resolve(); await Promise.resolve(); } } };
}

test('warm-up: a scene made of files is not touched before they are all in, and the show does not open without it', async function () {
  const b = withFiles('b'), r = byHand([scene('a'), b.s, scene('c')]);
  await r.step(200);
  assert.deepEqual(r.log, ['compile a', 'compile c', 'draw a', 'draw c']);
  assert.equal(r.w.done, false);
  assert.deepEqual(r.w.fetching, ['b']);
  b.come();
  await r.step(6);
  assert.deepEqual(r.log.slice(4), ['compile b', 'draw b', 'shared']);
  assert.ok(r.w.done && r.w.ready === 3 && r.w.dropped === 0 && !r.w.fetching.length && !r.w.left.length);
  assert.equal(b.calls, 1, 'fetched once');
});

test('warm-up: a scene whose files cannot be had is left out, it alone, and is named', async function () {
  const b = withFiles('b'), r = byHand([scene('a'), b.s, scene('c')]);
  await r.step(3);
  b.fail();
  await r.step(6);
  assert.deepEqual(r.log, ['compile a', 'compile c', 'draw a', 'draw c', 'shared']);
  assert.deepEqual(r.drops, ['b']);
  assert.ok(r.w.done && r.w.ready === 2 && r.w.dropped === 1);
  assert.deepEqual(r.w.left, ['b (its files could not be had)']);
});

test('warm-up: several scenes lost for one reason are named together, all of them, and the reason is said once', async function () {
  const b = withFiles('b'), c = withFiles('c'), d = withFiles('d'), r = byHand([scene('a'), b.s, c.s, d.s, scene('e')]);
  await r.step(3);
  c.fail();
  await r.step(3);
  assert.deepEqual(r.w.left, ['c (its files could not be had)']);
  b.fail(); d.fail();
  await r.step(6);
  assert.ok(r.w.done);
  assert.equal(readyText(r.w, false), '2 scenes ready · WILL NOT PLAY: c, b, d (their files could not be had) · reload the page to try again');
  const show = showOf(['a', 'b', 'c', 'd'].map(function (n) { return scene(n); }));
  [['a', 'it would not run'], ['b', 'its files could not be had'], ['c', 'it would not run']].forEach(function ([n, why]) { show.broken.set(show.scenes.find(function (s) { return s.name === n; })!, why); });
  assert.deepEqual(new Warmup(show).left, ['a, c (they would not run)', 'b (its files could not be had)']);
});

test('warm-up: files that come late still leave the scene its time to compile', async function () {
  const b = withFiles('b'), w = new Warmup(showOf([b.s])), log: string[] = [];
  let compiledAt = Infinity;
  const gpu: WarmGpu = { compile: function () { log.push('compile'); }, compiled: function () { return compiledAt <= 0; }, draw: function () { log.push('draw'); return true; }, shared: function () { /* */ }, drop: function () { log.push('drop'); } };
  w.step(0, gpu);
  b.come();
  await Promise.resolve(); await Promise.resolve();
  w.step(COMPILE_WAIT + 5, gpu); w.step(COMPILE_WAIT + 6, gpu); w.step(COMPILE_WAIT + 7, gpu);
  assert.deepEqual(log, ['compile'], 'it is still compiling: not drawn, though the round is old');
  compiledAt = 0;
  w.step(COMPILE_WAIT + 8, gpu);
  assert.deepEqual(log, ['compile', 'draw']);
});

test('warm-up: a restored GPU context makes every scene ready again and fetches nothing twice; one that was lost stays out', async function () {
  const a = withFiles('a'), b = withFiles('b'), r = byHand([a.s, b.s]);
  await r.step(1);
  a.come(); b.fail();
  await r.step(6);
  assert.ok(r.w.done);
  r.log.length = r.drops.length = 0;
  r.w.reset();
  await r.step(6);
  assert.deepEqual(r.log, ['compile a', 'draw a', 'shared']);
  assert.deepEqual(r.w.left, ['b (its files could not be had)']);
  assert.ok(r.w.done && a.calls === 1 && b.calls === 1);
});

// ---- A scene that is dropped takes no other with it
// The director puts another show in the dropped one's place in the same step, and the round goes on and draws the next
// scene with what the director holds: that must be whole by then. Played with the real director, as main.ts plays it.
type On = 'locked by ?scene=' | 'on the screen' | 'not on the screen';
interface DropRow { fails: number[]; how: 'files' | 'compile'; on: On; apart: boolean }
const DROP_ROWS: DropRow[] = [];
for (const how of ['files', 'compile'] as const) for (const on of ['locked by ?scene=', 'on the screen', 'not on the screen'] as On[]) {
  for (const fails of [[0], [2], [4]]) DROP_ROWS.push({ fails, how, on, apart: false });
  for (const fails of [[0, 1], [0, 4], [3, 4]]) for (const apart of [false, true]) DROP_ROWS.push({ fails, how, on, apart });
}
for (const row of DROP_ROWS) {
  const what = 'scene ' + row.fails.map(function (i) { return i + 1; }).join(' and ') + ' of 5' + (row.fails.length > 1 ? (row.apart ? ', one after the other' : ', at once') : '');
  test('warm-up: a scene that is dropped (' + (row.how === 'files' ? 'its files' : 'its shaders') + '; ' + row.on + ') takes no other with it: ' + what, async function () {
    for (let seed = 1; seed <= 6; seed++) await withRandomAsync(seed, async function () {
      const drawn: string[] = [];
      const made = ['a', 'b', 'c', 'd', 'e'].map(function (n, i) {
        const f = row.fails.includes(i) ? withFiles(n) : { s: scene(n), come: function () { /* */ }, fail: function () { /* */ } };
        f.s.update = function (fr: Frame) {
          assert.ok(fr.audio && fr.audio.bpm === 124 && fr.colors && fr.story, n + ' is drawn with a whole frame');
          for (const k of ['t', 'beats', 'travel', 'dt', 'exit', 'arrive'] as const) assert.ok(Number.isFinite(fr[k]), n + ': ' + k);
          drawn.push(n);
        };
        return f;
      });
      const list = made.map(function (m) { return m.s; }), failing = row.fails.map(function (i) { return list[i].name; });
      const d = new Director(list, 0, seed);
      d.open = false;
      const w = new Warmup(d), a = Object.assign(audioFrame(), { onDrop: false }), drops: string[] = [];
      const on = row.on === 'not on the screen' ? list[row.fails[0] === 2 ? 1 : 2] : list[row.fails[0]];
      if (row.on === 'on the screen') d.handOver(on.name, a); else d.lock(on, true);
      const step = async function (t: number): Promise<void> {
        a.time = t; a.beatPos = 20.5 + t * 124 / 60;
        d.update(a);
        assert.equal(d.alive, true);
        w.step(t, {
          compile: function (s) { if (row.how === 'compile' && failing.includes(s.name)) throw new Error('no'); if (d.cur.scene !== s) s.enter(); },
          compiled: function () { return true; },
          draw: function (s) { // main.ts, the stage's draw
            const c = d.cur, p = d.prev, f = c.scene === s ? c.frame : p && p.scene === s ? p.frame : warmFrame(c.frame);
            updateShared(f); s.update(f); return true;
          },
          shared: function () { assert.ok(d.cur.frame.audio, 'the page\'s own passes too'); },
          drop: function (s, why) { drops.push(s.name); d.markBroken(s, a, why); },
        });
        await Promise.resolve(); await Promise.resolve();
      };
      await step(12);
      await step(12.02);
      const end = function (i: number): void { if (row.how === 'files') made[i].fail(); else made[i].come(); }; // (come: its shaders are tried only then)
      end(row.fails[0]);
      if (!row.apart) row.fails.slice(1).forEach(end);
      for (let i = 2; i < 12; i++) { await Promise.resolve(); await Promise.resolve(); await step(12 + i * 0.02); if (row.apart && i === 2) row.fails.slice(1).forEach(end); }
      assert.ok(w.done);
      assert.deepEqual(drops.slice().sort(), failing, 'they alone are dropped');
      assert.equal(w.ready, 5 - failing.length);
      assert.deepEqual(drawn.slice().sort(), list.map(function (s) { return s.name; }).filter(function (n) { return !failing.includes(n); }), 'each of the others drawn once');
      assert.ok(!failing.includes(d.cur.scene.name) && (d.locked === null || !failing.includes(d.locked.name)), 'and the show opens on one that plays');
    });
  });
}
async function withRandomAsync(seed: number, fn: () => Promise<void>): Promise<void> {
  const was = Math.random;
  let x = seed >>> 0;
  Math.random = function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  try { await fn(); } finally { Math.random = was; }
}

// ---- A start asked for while the scenes are made ready, and a scene is lost: the opening page says so first
// The page's own lines (main.ts): what a click does, what a frame does after its draw, what the page says, and its fade.
const MAIN = readFileSync('src/visualizer/main.ts', 'utf8');
function ofMain(re: RegExp, what: string): string {
  const m = re.exec(MAIN);
  assert.ok(m, what + ': not in main.ts as this test knows it; update this test with it');
  return m![1];
}
interface Opening { /** A click: the first of its place (1), or the second of a double click (2); a key is 0. */ click(detail?: number): void; frame(): void; /** What it says, or 'THE SHOW'. */ shows(): string; /** It has faded. */ gone(): boolean }
function opening(w: Warmup): Opening {
  const page = stripTypeScriptTypes('function page(showStarts, readyText, stage, intro, window) {\nlet mode = "setup";\nfunction enterShow() { mode = "show"; intro.classList.add("gone"); }\n' +
    ofMain(/\n(  let asked = false;[\s\S]*?\n  function startShow\([\s\S]*?\n  \}\n)/, 'the start') +
    ofMain(/\n(  let fading = [\s\S]*?\n  function introFades\([\s\S]*?\n  \}\n)/, 'the fade') +
    'return { click(detail = 1) { const ev = { detail }; if (mode === "setup") { ' + ofMain(/\n    if \(e\.mode === 'show' && mode === 'setup'\) \{ (.*) \}\n/, 'a click in setup') + ' } },' +
    'frame() { ' + ofMain(/\n    try \{ (startShow\([^)]*\); introFades\(\);) \} catch/, 'the start in the frame loop') + ' },' +
    'shows() { return mode === "show" ? "THE SHOW" : ' + ofMain(/\n    const readyNote = (.*);\n/, 'what it says') + '; } };\n}');
  const has = new Set<string>();
  const intro = { classList: { add: function (c: string) { has.add(c); }, remove: function (c: string) { has.delete(c); } } };
  const o = (new Function(page + '\nreturn page;')() as (...a: unknown[]) => Opening)(showStarts, readyText, { readiness: function () { return w; }, hints: { silent: [] } }, intro, globalThis);
  return Object.assign(o, { gone: function () { return has.has('gone'); } });
}
interface OpenRow { name: string; click: 'while loading' | 'when ready' | 'both'; lost: 'files' | 'shader' | null; /** What the page says or shows once the round is done, and after one more click. */ then: string; after: string }
const SAYS = { files: '2 scenes ready · WILL NOT PLAY: b (its files could not be had) · reload the page to try again', shader: '2 scenes ready · WILL NOT PLAY: b (it would not run) · reload the page to try again' };
const OPEN_ROWS: OpenRow[] = [
  { name: 'nothing lost, a click while loading: the show starts by itself', click: 'while loading', lost: null, then: 'THE SHOW', after: 'THE SHOW' },
  { name: 'nothing lost, no click yet: the page waits for one', click: 'when ready', lost: null, then: '3 scenes ready', after: 'THE SHOW' },
  { name: 'files lost, a click while loading: it is said, and the next click starts the show', click: 'while loading', lost: 'files', then: SAYS.files, after: 'THE SHOW' },
  { name: 'files lost, many clicks while loading: the same', click: 'both', lost: 'files', then: SAYS.files, after: 'THE SHOW' },
  { name: 'files lost, no click yet: it is said, and the first click starts the show', click: 'when ready', lost: 'files', then: SAYS.files, after: 'THE SHOW' },
  { name: 'a shader that would not run, a click while loading: it is said, and the next click starts the show', click: 'while loading', lost: 'shader', then: SAYS.shader, after: 'THE SHOW' },
];
for (const row of OPEN_ROWS) {
  test('the opening page: ' + row.name, async function () {
    const b = withFiles('b'), show = showOf([scene('a'), b.s, scene('c')]), w = new Warmup(show), page = opening(w), seen: string[] = [];
    const gpu: WarmGpu = { compile: function () { /* */ }, compiled: function () { return true; }, draw: function (s) { return !(row.lost === 'shader' && s === b.s); }, shared: function () { /* */ }, drop: function (s, why) { show.broken.set(s, why); } };
    let t = 0;
    const frames = async function (n: number): Promise<void> { for (let i = 0; i < n; i++) { w.step(t += 1 / 60, gpu); page.frame(); seen.push(page.shows()); await Promise.resolve(); await Promise.resolve(); } };
    await frames(3);
    if (row.click !== 'when ready') page.click();
    if (row.click === 'both') { await frames(1); page.click(); }
    assert.ok(page.shows().startsWith('getting scenes ready'), 'no show before the scenes are ready');
    if (row.lost === 'files') b.fail(); else b.come();
    await frames(400);
    assert.ok(w.done);
    assert.equal(page.shows(), row.then);
    if (row.lost) assert.ok(!seen.includes('THE SHOW'), 'it waits for the next click');
    page.click();
    assert.equal(page.shows(), row.after);
  });
}

// ---- What is out stays said, whatever round comes after: until a click or a key made after the page has said it
/** The page as it runs: the real director and round, three scenes, `b` made of files. `runs` says whether b's shader does. */
function pagePlay(): { d: Director; w: Warmup; page: Opening; b: Files; shader: { runs: boolean }; seen: string[]; a: AudioFrame; frames(n: number): Promise<void> } {
  const b = withFiles('b'), list = [scene('a'), b.s, scene('c')], d = new Director(list, 0, 1);
  d.open = false;
  const w = new Warmup(d), page = opening(w), shader = { runs: true }, seen: string[] = [], a = Object.assign(audioFrame(), { onDrop: false });
  let t = 12;
  const gpu: WarmGpu = { compile: function () { /* */ }, compiled: function () { return true; }, draw: function (s) { return s !== b.s || shader.runs; }, shared: function () { /* */ }, drop: function (s, why) { d.markBroken(s, a, why); } };
  return { d, w, page, b, shader, seen, a, frames: async function (n) {
    for (let i = 0; i < n; i++) {
      a.time = t += 1 / 60; a.beatPos = 20.5 + t * 124 / 60;
      d.update(a); w.step(t, gpu); if (w.done) d.open = true;
      page.frame(); seen.push(page.shows());
      await Promise.resolve(); await Promise.resolve();
    }
  } };
}
for (const lost of ['files', 'shader'] as const) for (const reset of ['before', 'after'] as const) for (const click of [true, false]) {
  test('the opening page: a scene lost (' + lost + '), a new round begun ' + reset + ' the page could say so at the end of the first, ' + (click ? 'a click that waited' : 'no click yet') + ': it is said, and the show waits for the next click', async function () {
    const p = pagePlay();
    await p.frames(1);
    if (click) p.page.click();
    p.shader.runs = lost !== 'shader';
    if (lost === 'files') p.b.fail(); else p.b.come();
    for (let i = 0; i < 20 && !p.w.left.length; i++) await p.frames(1);
    assert.equal(p.w.left.length, 1);
    assert.equal(p.w.done, false, 'the first round is still under way');
    if (reset === 'after') { await p.frames(20); assert.equal(p.page.shows(), SAYS[lost]); }
    p.shader.runs = true; // the second round would find nothing wrong
    p.w.reset();
    const from = p.seen.length;
    await p.frames(20);
    assert.ok(p.w.done);
    assert.equal(p.page.shows(), SAYS[lost]);
    assert.equal(p.w.ready, 2, 'the director plays two');
    p.seen.slice(from).forEach(function (x) { assert.ok(x.includes('WILL NOT PLAY: b') && !x.includes('starts when they are'), x); });
    assert.ok(!p.seen.includes('THE SHOW'));
    p.page.click();
    assert.equal(p.page.shows(), 'THE SHOW');
  });
}
test('the opening page: a scene that breaks while the page stands open, its scenes ready, is said too', async function () {
  const p = pagePlay();
  await p.frames(1);
  p.b.come();
  await p.frames(20);
  assert.equal(p.page.shows(), '3 scenes ready');
  p.d.markBroken(p.b.s, p.a); // as drawSeen and checkPrograms do
  await p.frames(2);
  assert.equal(p.page.shows(), SAYS.shader);
  p.w.reset();
  await p.frames(20);
  assert.equal(p.page.shows(), SAYS.shader);
});

interface FadeRow { name: string; play(p: ReturnType<typeof pagePlay>, sec: (n: number) => Promise<void>): Promise<void>; gone: boolean }
const FADE_ROWS: FadeRow[] = [
  { name: 'every scene ready: it fades after 12 seconds', play: async function (_, sec) { await sec(13); }, gone: true },
  { name: 'not sooner', play: async function (_, sec) { await sec(10); }, gone: false },
  { name: 'a new round takes a fade back: the 12 seconds count from its end', play: async function (p, sec) { await sec(8); p.w.reset(); await sec(8); }, gone: false },
  { name: 'and then it fades', play: async function (p, sec) { await sec(8); p.w.reset(); await sec(14); }, gone: true },
  { name: 'a scene lost in the new round: it stands', play: async function (p, sec) { await sec(8); p.shader.runs = false; p.w.reset(); await sec(40); }, gone: false },
  { name: 'it had faded, and a scene is lost: it comes back and stands', play: async function (p, sec) { await sec(20); p.d.markBroken(p.b.s, p.a); await sec(40); }, gone: false },
  { name: 'a scene lost in the show does not bring it back', play: async function (p, sec) { await sec(3); p.page.click(); await sec(3); p.d.markBroken(p.b.s, p.a); await sec(3); }, gone: true },
];
for (const row of FADE_ROWS) {
  test('the opening page\'s fade: ' + row.name, async function () {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const p = pagePlay();
      await p.frames(1);
      p.b.come();
      await p.frames(20);
      await row.play(p, async function (n) { for (let i = 0; i < n; i++) { await p.frames(10); mock.timers.tick(1000); } });
      assert.equal(p.page.gone(), row.gone);
    } finally { mock.timers.reset(); }
  });
}

for (const [name, inputs, after] of [
  ['the second click of a double click does not take the warning away', [2], SAYS.files], ['nor a third', [2, 3], SAYS.files],
  ['a click after it does', [2, 1], 'THE SHOW'], ['any key does', [0], 'THE SHOW'],
] as Array<[string, number[], string]>) {
  test('the opening page: ' + name, async function () {
    const p = pagePlay();
    await p.frames(1);
    p.page.click(1); // the first of the two waited for the scenes
    p.b.fail();
    await p.frames(20);
    assert.equal(p.page.shows(), SAYS.files);
    inputs.forEach(function (detail) { p.page.click(detail); });
    await p.frames(2);
    assert.equal(p.page.shows(), after);
  });
}
test('the opening page: with every scene ready a double click starts the show as any click does', async function () {
  const p = pagePlay();
  await p.frames(1);
  p.b.come();
  await p.frames(20);
  p.page.click(2);
  assert.equal(p.page.shows(), 'THE SHOW');
});
