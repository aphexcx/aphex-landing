// Every scene is made ready before the picture is shown: the order of a round, a scene that fails while being
// made ready, a round that runs again (a restored context), the frame a scene is drawn with, and a click
// during the round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPILE_WAIT, readyText, showStarts, WarmGpu, Warmup, warmFrame } from '../src/visualizer/warmup';
import { Frame, Scene } from '../src/visualizer/scene';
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

function scene(name: string): Scene {
  return { name, kind: 'both', scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}

interface Run { log: string[]; doneAt: number; ready: number; dropped: number; drops: string[] }

/** Runs a round frame by frame (one frame a `dt` seconds) until it is done, or `max` frames. */
function round(specs: Spec[], opts: { dt?: number; max?: number; sharedThrows?: boolean } = {}): Run & { w: Warmup; byName: Map<Scene, Spec> } {
  const ss = specs.map(function (s) { return scene(s.name); });
  const byName = new Map<Scene, Spec>();
  ss.forEach(function (s, i) { byName.set(s, specs[i]); });
  const w = new Warmup(ss);
  const r = drive(w, byName, opts);
  return Object.assign(r, { w, byName });
}

function drive(w: Warmup, byName: Map<Scene, Spec>, opts: { dt?: number; max?: number; sharedThrows?: boolean; t0?: number } = {}): Run {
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
    drop: function (s) { drops.push(s.name); },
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

test('warm-up: a reset (a restored context, targets of another kind) makes every scene again, in a new round', function () {
  const r = round([{ name: 'a' }, { name: 'b', badProgram: true }, { name: 'c' }]);
  assert.equal(r.w.done, true);
  r.w.reset();
  assert.equal(r.w.done, false, 'no picture until the new round is done');
  assert.equal(r.w.ready, 0);
  assert.equal(r.w.dropped, 0);
  // The new round starts late in the show: its compile wait counts from its own first frame
  const again = drive(r.w, r.byName, { t0: 5000 });
  assert.deepEqual(again.log, ['0 compile a', '0 compile b', '0 compile c', '1 draw a', '2 draw b', '3 draw c', '4 shared']);
  assert.deepEqual(again.drops, ['b']);
  assert.equal(r.w.ready, 2);
});

test('warm-up: a reset in the middle of a round starts it over', function () {
  const ss = [scene('a'), scene('b'), scene('c')];
  const byName = new Map<Scene, Spec>(ss.map(function (s): [Scene, Spec] { return [s, { name: s.name }]; }));
  const w = new Warmup(ss);
  const first = drive(w, byName, { max: 2 }); // compile, and one draw
  assert.deepEqual(first.log, ['0 compile a', '0 compile b', '0 compile c', '1 draw a']);
  w.reset();
  const second = drive(w, byName);
  assert.deepEqual(second.log, ['0 compile a', '0 compile b', '0 compile c', '1 draw a', '2 draw b', '3 draw c', '4 shared']);
  assert.equal(w.ready, 3);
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
  const like: Frame = { audio, t: 31, beats: 62, travel: 700.25, dt: 1 / 60, colors, variant: 9 };
  const f = warmFrame(like);
  const ev = f.audio as AudioFrame & { onFalseReturn?: boolean };
  for (const k of ['onBeat', 'onKick', 'onBar', 'onPhrase', 'onDrop', 'onBreakdown', 'onFalseReturn'] as const) {
    assert.equal(ev[k], false, k + ' is cleared');
  }
  assert.equal(f.t, 0, 'the scene\'s own clock at its start');
  assert.equal(f.beats, 0);
  assert.equal(f.dt, 0, 'no time passes in it');
  assert.equal(f.travel, 700.25, 'the journey as it stands');
  assert.equal(f.colors, colors, 'the live colours (the same objects)');
  assert.equal(f.variant, 9);
  assert.equal(f.audio.bpm, 124, 'the sound itself is the live one');
  assert.equal(f.audio.intensity, 0.9);
  assert.equal(f.audio.breakdown, false, 'a state, not an event: kept');
  assert.equal(audio.onBeat, true, 'the live frame is left as it was');
  assert.equal(like.t, 31);
});

interface ShowRow { name: string; mode: 'setup' | 'show'; asked: boolean; ready: boolean; starts: boolean }
const SHOW_ROWS: ShowRow[] = [
  { name: 'setup, nobody asked: it stays in setup', mode: 'setup', asked: false, ready: true, starts: false },
  { name: 'a click while the scenes are being made ready: not yet', mode: 'setup', asked: true, ready: false, starts: false },
  { name: 'that click, once they are ready: the show starts', mode: 'setup', asked: true, ready: true, starts: true },
  { name: 'a page already in the show (a recovery reload) stays in it', mode: 'show', asked: false, ready: false, starts: false },
  { name: 'the show never starts twice', mode: 'show', asked: true, ready: true, starts: false },
];
for (const row of SHOW_ROWS) {
  test('the show starts: ' + row.name, function () {
    assert.equal(showStarts(row.mode, row.asked, row.ready), row.starts);
  });
}

interface TextRow { name: string; done: boolean; ready: number; dropped: number; total: number; asked: boolean; text: string }
const TEXT_ROWS: TextRow[] = [
  { name: 'while it works', done: false, ready: 7, dropped: 0, total: 22, asked: false, text: 'getting scenes ready: 7 of 22' },
  { name: 'a dropped scene counts as dealt with', done: false, ready: 6, dropped: 1, total: 22, asked: false, text: 'getting scenes ready: 7 of 22' },
  { name: 'after a click', done: false, ready: 3, dropped: 0, total: 12, asked: true, text: 'getting scenes ready: 3 of 12 · the show starts when they are' },
  { name: 'ready', done: true, ready: 12, dropped: 0, total: 12, asked: false, text: '12 scenes ready' },
  { name: 'ready, one left out', done: true, ready: 11, dropped: 1, total: 12, asked: false, text: '11 scenes ready · 1 left out: it would not run' },
  { name: 'ready, two left out', done: true, ready: 10, dropped: 2, total: 12, asked: false, text: '10 scenes ready · 2 left out: they would not run' },
  { name: 'one scene', done: true, ready: 1, dropped: 0, total: 1, asked: false, text: '1 scene ready' },
];
for (const row of TEXT_ROWS) {
  test('the setup says: ' + row.name, function () {
    assert.equal(readyText(row, row.asked), row.text);
  });
}
