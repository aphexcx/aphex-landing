// Interrupted changes (PR 54's gate, round 2, M1 and M2, on 8e7f27a): a field of the contract, and the mix, never jump
// while their show is on screen, whatever arrives and in whatever order. The gate's own rows, then one table: the state
// when the first event lands x a chain of one, two and three events (keys, locks, a drop, the music changing its mind,
// a lock let go) x the gap between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director, MIN_SHOW_BEATS, Slot } from '../src/visualizer/director';
import { Kind, Moves, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

interface Spy extends Scene { updates: number }
function show(name: string, kind: Kind, moves?: Moves): Spy {
  const s: Spy = {
    name, kind, moves, scene: null as never, camera: null as never, bloom: 1, updates: 0,
    enter: function () { /* */ }, update: function () { s.updates++; }, resize: function () { /* */ },
  };
  return s;
}
const own = function (n: number, under: 'cut' | 'fade' | 'add') { return { own: n, under }; };

/** The director's picks of shows and palettes use Math.random: seeded for a row, put back after it. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function withRandom<T>(seed: number, fn: () => T): T {
  const r = Math.random;
  Math.random = seeded(seed);
  try { return fn(); } finally { Math.random = r; }
}

function frame(time: number, bpm: number, bd: boolean, beatPos: number, dt: number, extra?: Partial<AudioFrame>): AudioFrame {
  const bi = Math.floor(beatPos);
  return Object.assign({
    time, dt, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: bd ? 0.18 : 1, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: bd, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, extra || {});
}

/** Coarse frames (half a second) for the long waits of a row's lead-in, where nothing is checked. */
const COARSE = 0.5;

/**
 * A copy of a director and its driver as they stand (so a table runs each lead-in once): everything is copied but
 * the shows themselves and functions; the copy gets its own seeded hand-over picks.
 */
function fork(s: Sim, seed: number): Sim {
  const keep = new Set<unknown>(s.d.scenes);
  const memo = new Map<unknown, unknown>();
  const c = function (x: unknown): unknown {
    if (x === null || typeof x !== 'object' || keep.has(x)) return x;
    if (memo.has(x)) return memo.get(x);
    if (x instanceof Map) { const m = new Map(); memo.set(x, m); x.forEach(function (v, k) { m.set(c(k), c(v)); }); return m; }
    if (x instanceof Set) { const t = new Set(); memo.set(x, t); x.forEach(function (v) { t.add(c(v)); }); return t; }
    if (Array.isArray(x)) { const a: unknown[] = []; memo.set(x, a); x.forEach(function (v, i) { a[i] = c(v); }); return a; }
    const o = Object.create(Object.getPrototypeOf(x)) as Record<string, unknown>;
    memo.set(x, o);
    for (const k of Object.keys(x as object)) o[k] = c((x as Record<string, unknown>)[k]);
    return o;
  };
  const f = c(s) as Sim;
  (f.d as unknown as { rnd: () => number }).rnd = seeded(seed);
  return f;
}

/** Drives a director frame by frame, 60 a second at 128 BPM; `bd` is the music's breakdown flag. */
class Sim {
  t = 0; b = 0; prevB = -1e-9; bd = false; bpm = 128;
  last: AudioFrame;
  /** The beat the last change that brought in a new show for the kick began (8e7f27a's drop clock: 0 before any). */
  peakAt = 0;
  /** The show that was on screen before the one on screen now. */
  gone: Scene | null = null;
  private known = new Set<Slot>();
  private change: unknown = null;
  private onScreen: Scene;
  constructor(public d: Director) {
    this.known.add(d.cur);
    this.onScreen = d.cur.scene;
    this.last = frame(0, this.bpm, false, 0, 1 / 60);
  }
  step(extra?: Partial<AudioFrame>, dt = 1 / 60): AudioFrame {
    this.t += dt; this.b += this.bpm / 60 * dt;
    const bi = Math.floor(this.b), onBeat = bi > Math.floor(this.prevB);
    this.prevB = this.b;
    const a = frame(this.t, this.bpm, this.bd, this.b, dt, Object.assign({ onBeat, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0 }, extra || {}));
    this.last = a;
    this.d.update(a);
    this.observe();
    return a;
  }
  /** After an update or a key: the drop clock 8e7f27a kept, and which show was on screen before. */
  observe(): void {
    const d = this.d, c = d.change;
    if (c && c !== this.change && !this.known.has(d.cur) && d.cur.role === 'peak') this.peakAt = this.last.beatPos;
    this.change = c;
    this.known.add(d.cur);
    if (d.prev) this.known.add(d.prev);
    const on = shown(d).scene;
    if (on !== this.onScreen) { this.gone = this.onScreen; this.onScreen = on; }
  }
  beats(n: number, dt?: number): void { const end = this.b + n; while (this.b < end - 1e-9) this.step(undefined, dt); }
  /** Runs until `pred` holds after a frame (true), or `max` beats have gone by (false). */
  until(pred: () => boolean, max: number, dt?: number): boolean {
    const end = this.b + max;
    while (this.b < end) { this.step(undefined, dt); if (pred()) return true; }
    return false;
  }
  /** A key as the page's keyboard does it: back to automatic, then a step (or a show, for a test). */
  key(to: number | Scene): void { this.d.lock(null, false); this.d.jump(to, this.last); this.observe(); }
}

/** The slot most on screen (the director's own rule, read from what it shows). */
function shown(d: Director): Slot { return d.prev && d.change && d.mix < 0.5 ? d.prev : d.cur; }
function seen(d: Director): { cur: boolean; prev: boolean } { return { cur: !d.prev || d.mix > 0, prev: !!d.prev && d.mix < 1 }; }

// ======================================================================================================================
// G7's family (M1, M2): nothing a show reads, and not its share of the picture, jumps while it is drawn.
// ======================================================================================================================

/** The largest step a show's exit, arrive or share of the picture may take in one frame (round 2's bound). */
const STEP = 0.08;

interface Drawn { exit: number; arrive: number; share: number; own: boolean; moment: string | null; moveBeats: number }
function drawnNow(d: Director): Map<Scene, Drawn> {
  const m = new Map<Scene, Drawn>();
  const sn = seen(d);
  const put = function (s: Slot, share: number): void {
    const f = s.frame;
    m.set(s.scene, { exit: f.exit, arrive: f.arrive, share, own: f.own, moment: f.moment, moveBeats: f.moveBeats });
  };
  if (sn.cur) put(d.cur, d.prev ? d.mix : 1);
  if (sn.prev && d.prev) put(d.prev, 1 - d.mix);
  return m;
}
const atRest = function (v: Drawn): boolean { return v.exit === 0 && v.arrive === 1; };

/** Checks every frame against the one before it; the first fault is kept. */
class Watch {
  last: Map<Scene, Drawn>;
  fault: string | null = null;
  constructor(public d: Director) { this.last = drawnNow(d); }
  frame(dropFrame: boolean, when: string): void {
    const now = drawnNow(this.d);
    const bad = (why: string): void => { if (!this.fault) this.fault = when + ': ' + why; };
    for (const [s, v] of now) {
      for (const k of ['exit', 'arrive', 'share'] as const) if (!(v[k] >= 0 && v[k] <= 1)) bad(s.name + ' ' + k + ' ' + v[k]);
      const p = this.last.get(s);
      if (p) {
        if (Math.abs(v.exit - p.exit) > STEP) bad(s.name + ' exit ' + p.exit.toFixed(3) + ' -> ' + v.exit.toFixed(3));
        if (Math.abs(v.arrive - p.arrive) > STEP) bad(s.name + ' arrive ' + p.arrive.toFixed(3) + ' -> ' + v.arrive.toFixed(3));
        // a drop cuts on its kick (the contract's rule 2): the picture may cut on the drop's own frame, nothing else
        if (!dropFrame && Math.abs(v.share - p.share) > STEP) bad(s.name + ' share ' + p.share.toFixed(3) + ' -> ' + v.share.toFixed(3));
        if (!atRest(p) && !atRest(v)) {
          if (v.own !== p.own) bad(s.name + ' own ' + p.own + ' -> ' + v.own + ' (not at rest)');
          if (v.moment !== p.moment) bad(s.name + ' moment ' + p.moment + ' -> ' + v.moment + ' (not at rest)');
          if (v.moveBeats !== p.moveBeats) bad(s.name + ' moveBeats ' + p.moveBeats + ' -> ' + v.moveBeats + ' (not at rest)');
        }
      } else if (!dropFrame && v.share > STEP) bad(s.name + ' appears at share ' + v.share.toFixed(3));
    }
    for (const [s, p] of this.last) if (!now.has(s) && !dropFrame && p.share > STEP) bad(s.name + ' vanishes from share ' + p.share.toFixed(3));
    this.last = now;
  }
}

type Ev = 'next' | 'prev' | 'lock-shown' | 'lock-other' | 'lock-third' | 'drop' | 'calloff' | 'release';
const EVENTS: Ev[] = ['next', 'prev', 'lock-shown', 'lock-other', 'lock-third', 'drop', 'calloff', 'release'];
const GAPS = [0, 0.25, 0.5, 2];

/** The casts: own moves (an own exit at a breakdown, an own entrance at one) and plain shows. */
function ownCast(): Spy[] {
  return [show('A', 'peak', { exit: { break: own(8, 'fade') } }), show('G', 'break', { arrive: { break: own(12, 'fade') } }), show('K', 'peak'), show('Q', 'peak')];
}
function plainCast(): Spy[] { return [show('P', 'peak'), show('R', 'break'), show('K', 'peak'), show('Q', 'peak')]; }

/** `first` comes in by a lock with the kick on (a peak show), plays its 16 bars, then the breakdown begins. */
function toBreakdown(s: Sim, first: Scene): void {
  s.bd = false;
  s.d.lock(first, false);
  s.until(function () { return s.d.cur.scene === first && !s.d.change; }, 8, COARSE);
  s.d.lock(null, false);
  s.beats(MIN_SHOW_BEATS + 2, COARSE);
  s.bd = true;
}
const byName = function (d: Director, n: string): Scene { return d.scenes.filter(function (x) { return x.name === n; })[0]; };
const exitOf = function (d: Director, n: string): number { return d.prev && d.prev.scene.name === n ? d.prev.frame.exit : d.cur.scene.name === n ? d.cur.frame.exit : -1; };
const arriveOf = function (d: Director, n: string): number { return d.cur.scene.name === n ? d.cur.frame.arrive : d.prev && d.prev.scene.name === n ? d.prev.frame.arrive : -1; };

/** The state when the first event lands, with the move in flight. `reach` drives a fresh director there. */
interface Setup { name: string; cast: () => Spy[]; reach: (s: Sim) => boolean }
const SETUPS: Setup[] = [
  { name: 'at rest', cast: ownCast, reach: function (s) {
    s.d.lock(byName(s.d, 'A'), false);
    const ok = s.until(function () { return !s.d.change; }, 8, COARSE);
    s.d.lock(null, false); s.beats(4, COARSE);
    return ok && !s.d.change;
  } },
  { name: 'OUT (an own exit at 0.5)', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    return s.until(function () { return !!s.d.change && s.d.mix === 0 && exitOf(s.d, 'A') >= 0.5; }, 24);
  } },
  { name: 'MIX at 0.3 (no own move)', cast: plainCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'P'));
    return s.until(function () { return !!s.d.change && s.d.mix >= 0.3; }, 32);
  } },
  { name: 'MIX at 0.7 (no own move)', cast: plainCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'P'));
    return s.until(function () { return !!s.d.change && s.d.mix >= 0.7; }, 32);
  } },
  { name: 'MIX at 0.3 (an own exit done, an own entrance to come)', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    return s.until(function () { return !!s.d.change && s.d.mix >= 0.3; }, 32);
  } },
  { name: 'MIX at 0.7 (an own exit done, an own entrance to come)', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    return s.until(function () { return !!s.d.change && s.d.mix >= 0.7; }, 32);
  } },
  { name: 'IN (an own entrance at 0.5)', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    return s.until(function () { return !!s.d.change && s.d.mix === 1 && arriveOf(s.d, 'G') >= 0.5; }, 32);
  } },
  { name: 'MIX at 0.3 of a key, an own exit carried out', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    if (!s.until(function () { return !!s.d.change && s.d.mix === 0 && exitOf(s.d, 'A') >= 0.5; }, 24)) return false;
    s.key(byName(s.d, 'K'));
    return s.until(function () { return !!s.d.change && s.d.cur.scene.name === 'K' && s.d.mix >= 0.3; }, 4);
  } },
  { name: 'MIX at 0.7 of a key, an own entrance carried back', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    if (!s.until(function () { return !!s.d.change && s.d.mix === 1 && arriveOf(s.d, 'G') >= 0.5; }, 32)) return false;
    s.key(byName(s.d, 'K'));
    return s.until(function () { return !!s.d.change && s.d.cur.scene.name === 'K' && s.d.mix >= 0.7; }, 4);
  } },
  { name: 'a carried exit running back (a key back to its show)', cast: ownCast, reach: function (s) {
    toBreakdown(s, byName(s.d, 'A'));
    if (!s.until(function () { return !!s.d.change && s.d.mix === 0 && exitOf(s.d, 'A') >= 0.5; }, 24)) return false;
    s.key(byName(s.d, 'K'));
    if (!s.until(function () { return !!s.d.change && s.d.cur.scene.name === 'K' && s.d.mix >= 0.3; }, 4)) return false;
    s.key(byName(s.d, 'A'));
    return s.until(function () { return !!s.d.change && s.d.change.dir < 0 && s.d.mix === 0 && exitOf(s.d, 'A') > 0; }, 4);
  } },
];

/** One row: a setup, a chain of events and the gap between them. Null when it holds, else the first fault. */
function reached(setup: Setup): Sim | null {
  return withRandom(7, function () {
    const s = new Sim(new Director(setup.cast(), 0, 7));
    return setup.reach(s) ? s : null;
  });
}
function g7Row(start: Sim | null, chain: Ev[], gap: number, seed: number): string | null {
  if (!start) return 'the setup was not reached';
  return withRandom(seed, function () {
    const s = fork(start, seed);
    const d = s.d;
    const w = new Watch(d);
    let n = 0;
    const tick = function (drop: boolean): void { s.step(drop ? { onDrop: true } : undefined); w.frame(drop, 'frame ' + (++n)); };
    for (let i = 0; i < chain.length; i++) {
      if (i > 0 && gap > 0) { const end = s.b + gap; while (s.b < end - 1e-9) tick(false); }
      const e = chain[i];
      const c = d.change;
      const on = shown(d).scene;
      const other = c && d.prev ? (on === d.prev.scene ? d.cur.scene : d.prev.scene) : s.gone;
      const third = d.scenes.filter(function (x) { return x !== d.cur.scene && (!d.prev || x !== d.prev.scene); })[0];
      if (e === 'next') s.key(1);
      else if (e === 'prev') s.key(-1);
      else if (e === 'lock-shown') d.lock(on, false);
      else if (e === 'lock-other') d.lock(other || third, false);
      else if (e === 'lock-third') d.lock(third, false);
      else if (e === 'release') d.lock(null, false);
      else if (e === 'calloff') s.bd = !s.bd;
      else if (e === 'drop') { s.bd = false; tick(true); }
      // a key acts at once; check its frame's fields too (what the page would draw next comes from them)
      if (w.fault) return w.fault;
    }
    // Settles: no change under way within 96 beats, the locked show (if any) on screen
    const end = s.b + 96;
    do { tick(false); if (w.fault) return w.fault; } while ((d.change || (d.locked && d.cur.scene !== d.locked)) && s.b < end);
    if (w.fault) return w.fault;
    if (d.change) return 'hangs: a change still under way 96 beats after the last event';
    if (d.locked && d.cur.scene !== d.locked) return 'settled on ' + d.cur.scene.name + ', the lock is on ' + d.locked.name;
    if (!d.alive) return 'nothing to draw';
    return null;
  });
}

function chains(len: number): Ev[][] {
  if (len === 0) return [[]];
  const out: Ev[][] = [];
  for (const c of chains(len - 1)) for (const e of EVENTS) out.push(c.concat([e]));
  return out;
}

// ---- The gate's rows (red on 8e7f27a) ----
const GATE_ROWS: Array<{ name: string; setup: string; chain: Ev[]; gap: number }> = [
  { name: 'M1: two keys during an own entrance (the second within half a beat)', setup: 'IN (an own entrance at 0.5)', chain: ['next', 'next'], gap: 0.25 },
  { name: 'M1: a key during an own entrance, then a drop', setup: 'IN (an own entrance at 0.5)', chain: ['next', 'drop'], gap: 0.25 },
  { name: 'M2: a lock on the show on screen during its own exit', setup: 'OUT (an own exit at 0.5)', chain: ['lock-shown'], gap: 0 },
  { name: 'M2: a lock on the show on screen early in a slow MIX', setup: 'MIX at 0.3 (no own move)', chain: ['lock-shown'], gap: 0 },
  { name: 'M2: Shift+left during a change to the next scene', setup: 'MIX at 0.3 (an own exit done, an own entrance to come)', chain: ['prev'], gap: 0 },
];
for (const r of GATE_ROWS) {
  test(r.name, function () {
    const setup = SETUPS.filter(function (x) { return x.name === r.setup; })[0];
    assert.equal(g7Row(reached(setup), r.chain, r.gap, 11), null);
  });
}

// ---- The table: every setup x every chain of one, two and three events x every gap ----
for (const setup of SETUPS) {
  test('G7 family table: ' + setup.name + ' x chains of 1 to 3 events x gaps ' + GAPS.join('/') + ' beats', function () {
    const faults: string[] = [];
    let rows = 0;
    const start = reached(setup);
    for (let len = 1; len <= 3; len++) for (const chain of chains(len)) for (const gap of (len === 1 ? [0] : GAPS)) {
      rows++;
      const f = g7Row(start, chain, gap, 11 + rows);
      if (f) faults.push('[' + chain.join(', ') + '] gap ' + gap + ': ' + f);
    }
    assert.ok(rows === 8 + 64 * 4 + 512 * 4, 'rows ' + rows);
    assert.deepEqual(faults.slice(0, 12), [], faults.length + ' of ' + rows + ' rows fail');
  });
}
