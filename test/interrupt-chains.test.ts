// Interrupted changes (PR 54's gate, round 2, M1 and M2, on 8e7f27a): a field of the contract, and the mix, never jump
// while their show is on screen, whatever arrives and in whatever order. The gate's own rows, then one table: the state
// when the first event lands x a chain of one, two and three events (keys, locks, a drop, the music changing its mind,
// a lock let go) x the gap between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Director, MIN_SHOW_BEATS, Slot } from '../src/visualizer/director';
import { Kind, Moment, Moves, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { HAND_OVERS, HandOver, plan } from '../src/visualizer/transitions';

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

/**
 * The hand-overs whose picture cannot run back (PR 83's gate, round 2, major 1), read from the mixer's MIX_FS: a cut
 * (its picture is the leaving show, then the arriving one), and a drop's five bangs, which draw none of the leaving
 * show once p is over 0 (flash-cut, zoom-punch, shockwave, glitch-burst jump at p 0; white-out flashes again at 0.08).
 * The GPU run says the same of every style (m1lab/r3: the A end, a flash, the largest step as p falls).
 */
const ONE_WAY = new Set<string>(['cut', 'flash-cut', 'white-out', 'zoom-punch', 'shockwave', 'glitch-burst']);
const backOf = function (style: HandOver): boolean { return !ONE_WAY.has(style); };
/**
 * The arriving show's share of what the mixer DRAWS: p for a hand-over that can run back; a cut's is 0 or 1 (it cuts at
 * p 0.5); a drop's bang has none of the leaving show from the first p over 0.
 */
function pictureShare(d: Director): number {
  if (!d.prev || !d.change) return 1;
  const st = d.change.plan.style;
  return backOf(st) ? d.mix : st === 'cut' ? (d.mix >= 0.5 ? 1 : 0) : (d.mix > 0 ? 1 : 0);
}
/** The slot most on screen (the director's own rule, read from what the mixer draws). */
function shown(d: Director): Slot { return d.prev && d.change && pictureShare(d) < 0.5 ? d.prev : d.cur; }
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
  // the share of the picture the mixer draws (round 3: not p, which a drop's bang leaves behind on its first frame)
  if (sn.cur) put(d.cur, pictureShare(d));
  if (sn.prev && d.prev) put(d.prev, 1 - pictureShare(d));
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
    // a hand-over that cannot run back is never run back once its picture has left the leaving show
    const c = this.d.change;
    if (c && this.d.prev && !backOf(c.plan.style) && pictureShare(this.d) > 0 && c.dir < 0) bad(c.plan.style + ' runs back at p ' + this.d.mix.toFixed(3));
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

// ======================================================================================================================
// PR 83's gate, round 1: the real shows' plans, and who owns the change. The table above met only own moves under a
// fade; thirteen of the real shows come in on a drop by their own entrance under a CUT (mix 0), and a change the
// MUSIC began keeps the music's word unless a key takes it over.
// ======================================================================================================================

/** The real shows' moves, read from their source (each `moves: Moves = {...}` literal under src/visualizer/scenes). */
function realMoves(): Array<{ name: string; moves: Moves }> {
  const dir = path.join(__dirname, '..', '..', 'src', 'visualizer', 'scenes');
  const out: Array<{ name: string; moves: Moves }> = [];
  for (const f of fs.readdirSync(dir).filter(function (x) { return x.endsWith('.ts'); }).sort()) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const i = src.indexOf('moves: Moves = {');
    if (i < 0) continue;
    const j = src.indexOf('{', i);
    let k = j, depth = 0;
    for (; k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}' && --depth === 0) break; }
    const lit = src.slice(j, k + 1).replace(/\/\/[^\n]*/g, '');
    const json = lit.replace(/'/g, '"').replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":').replace(/,(\s*[}\]])/g, '$1');
    out.push({ name: f.replace(/\.ts$/, ''), moves: JSON.parse(json) as Moves });
  }
  return out;
}

/** Every distinct plan the real shows make for a moment the music begins: one leaving and one arriving show each. */
interface Shape { moment: Moment; key: string; leave: Moves | undefined; arrive: Moves | undefined }
function realShapes(): Shape[] {
  const real = realMoves();
  const sides: Array<Moves | undefined> = [undefined as Moves | undefined].concat(real.map(function (r) { return r.moves; }));
  const out: Shape[] = [];
  const keys = new Set<string>();
  for (const moment of ['drop', 'break', 'return', 'phrase'] as Moment[]) for (const L of sides) for (const A of sides) {
    const pl = plan(moment, show('L', 'peak', L), show('A', 'peak', A), function () { return 0.3; }, null);
    const kind = pl.style === 'cut' || pl.style === 'fade' || pl.style === 'add' ? pl.style : 'named';
    const key = moment + ' out ' + (pl.outOwn ? pl.out.toFixed(2) : '-') + ' mix ' + kind + ' ' + pl.mix.toFixed(2) + ' in ' + (pl.inOwn ? pl.into.toFixed(2) : '-');
    if (keys.has(key)) continue;
    keys.add(key);
    out.push({ moment, key, leave: L, arrive: A });
  }
  return out;
}

/** Steers the music's picks of the next show for a setup (re-installed on every fork: it holds the director). */
function steer(d: Director, want: { [k: string]: Scene | undefined }): void {
  const proto = Director.prototype as unknown as { pick: (k: string) => Scene };
  (d as unknown as { pick: (k: string) => Scene }).pick = function (k: string): Scene { return want[k] || proto.pick.call(d, k); };
}

type Owner = 'music' | 'key' | 'lock';
type Hit = 'key back' | 'key on' | 'two quick keys' | 'lock back' | 'lock on' | 'lock third' | 'drop'
  | 'lock on, the music turns, let go' | 'lock on, then Shift+Right' | 'lock on, let go, then a drop';
const HITS: Hit[] = ['key back', 'key on', 'two quick keys', 'lock back', 'lock on', 'lock third', 'drop'];
/** Round 3 (the gate's major 2): a lock on the arriving show takes the change over, whatever follows it. */
const LOCK_HITS: Hit[] = ['lock on, the music turns, let go', 'lock on, then Shift+Right', 'lock on, let go, then a drop'];
type When = 'OUT' | 'MIX' | 'after the cut' | 'IN';
interface OwnSetup {
  name: string; owner: Owner; when: When; base: boolean; cast: Spy[];
  build: (s: Sim, want: { [k: string]: Scene | undefined }) => boolean;
}
/** BACK_BEATS: a return brings in a new show only when the show that left is older than this. */
const BACK = 16;

/** The cast of a setup: X leaves, Y comes in, T1 and T2 are other shows (T2 comes in on its own drop entrance under a cut). */
function castOf(leave: Moves | undefined, arrive: Moves | undefined): Spy[] {
  return [show('X', 'both', leave), show('Y', 'both', arrive), show('T1', 'both'), show('T2', 'both', { arrive: { drop: own(1, 'cut') } })];
}
const sceneNamed = function (d: Director, n: string): Scene { return d.scenes.filter(function (x) { return x.name === n; })[0]; };
/** `n` takes the screen by a lock, the music as `bd` says (its role: what the music wants), and is let go at rest. */
function onScreen(s: Sim, n: string, bd: boolean): boolean {
  s.bd = bd;
  s.d.lock(sceneNamed(s.d, n), false);
  const ok = s.until(function () { return s.d.cur.scene.name === n && !s.d.change; }, 8, COARSE);
  s.d.lock(null, false);
  return ok;
}
/** Runs until the change under way is at `when` (its own exit, the first half of its MIX, its own entrance). */
function armAt(s: Sim, when: When): boolean {
  const d = s.d;
  return s.until(function () {
    if (!d.change || !d.prev) return false;
    if (when === 'OUT') return d.mix === 0 && d.prev.frame.exit >= 0.4 && d.prev.frame.exit < 0.9;
    if (when === 'MIX') return d.mix >= 0.3 && d.mix < 0.5;
    return d.mix === 1 && d.cur.frame.arrive >= 0.3 && d.cur.frame.arrive < 0.9;
  }, 40);
}
function whensOf(pl: { out: number; mix: number; into: number; outOwn: boolean; inOwn: boolean }): When[] {
  const w: When[] = [];
  if (pl.outOwn && pl.out > 0) w.push('OUT');
  if (pl.mix > 0) w.push('MIX');
  if (pl.inOwn && pl.into > 0) w.push(pl.mix > 0 ? 'IN' : 'after the cut');
  return w;
}

/**
 * The setups: every real shape the music begins, at each of its moments; a key's and a lock's change; and changes
 * begun in the middle of an own move (base over 0): a drop into a show with its own entrance under a cut, and a key.
 */
function ownSetups(): OwnSetup[] {
  const out: OwnSetup[] = [];
  for (const sh of realShapes()) {
    const pl = plan(sh.moment, show('L', 'peak', sh.leave), show('A', 'peak', sh.arrive), function () { return 0.3; }, null);
    for (const when of whensOf(pl)) {
      out.push({ name: 'the music: ' + sh.key + ', at ' + when, owner: 'music', when, base: false, cast: castOf(sh.leave, sh.arrive), build: function (s, want) {
        const d = s.d;
        if (sh.moment === 'drop') { if (!onScreen(s, 'X', true)) return false; want.peak = sceneNamed(d, 'Y'); s.bd = false; s.step({ onDrop: true }); }
        else if (sh.moment === 'break') { if (!onScreen(s, 'X', false)) return false; s.beats(MIN_SHOW_BEATS + 2, COARSE); want.break = sceneNamed(d, 'Y'); s.bd = true; }
        else if (sh.moment === 'return') { if (!onScreen(s, 'X', true)) return false; s.beats(BACK + 2, COARSE); want.peak = sceneNamed(d, 'Y'); s.bd = false; }
        else { if (!onScreen(s, 'X', false)) return false; const t0 = d.cur.startTime; while (s.t < t0 + 195) s.step(undefined, COARSE); want.peak = sceneNamed(d, 'Y'); }
        if (!s.until(function () { return !!d.change && d.cur.scene.name === 'Y'; }, 40)) return false;
        return d.change!.plan.moment === sh.moment && armAt(s, when);
      } });
    }
  }
  for (const owner of ['key', 'lock'] as Owner[]) {
    out.push({ name: 'a ' + owner + ': manual, at MIX', owner, when: 'MIX', base: false, cast: castOf(undefined, undefined), build: function (s) {
      if (!onScreen(s, 'X', false)) return false;
      if (owner === 'key') s.key(sceneNamed(s.d, 'Y')); else s.d.lock(sceneNamed(s.d, 'Y'), false);
      return armAt(s, 'MIX');
    } });
  }
  // base over 0: X comes in on its own 12-beat entrance at a breakdown; half way in, a drop cuts to Y (its own entrance
  // under a cut), or a key takes Y in: either carries X's entrance back
  for (const by of ['drop', 'key'] as const) {
    out.push({
      name: 'base over 0: a ' + by + ' half way into an own 12-beat entrance, then ' + (by === 'drop' ? 'after the cut' : 'at MIX'),
      owner: by === 'drop' ? 'music' : 'key', when: by === 'drop' ? 'after the cut' : 'MIX', base: true,
      cast: castOf({ arrive: { break: own(12, 'fade') } }, { arrive: { drop: own(1, 'cut') } }),
      build: function (s, want) {
        const d = s.d;
        if (!onScreen(s, 'T1', false)) return false;
        s.beats(MIN_SHOW_BEATS + 2, COARSE);
        want.break = sceneNamed(d, 'X');
        s.bd = true;
        if (!s.until(function () { return !!d.change && d.mix === 1 && d.cur.scene.name === 'X' && d.cur.frame.arrive >= 0.5; }, 40)) return false;
        want.peak = sceneNamed(d, 'Y');
        if (by === 'drop') { s.bd = false; s.step({ onDrop: true }); } else s.key(sceneNamed(d, 'Y'));
        if (!d.change || d.change.base <= 0 || d.cur.scene.name !== 'Y') return false;
        return by === 'drop' ? s.until(function () { return d.cur.frame.arrive >= 0.3; }, 2) : armAt(s, 'MIX');
      },
    });
  }
  // Round 3: a young peak show (X, in by a drop) and a breakdown at once: the music goes straight back to the rest show
  // (Y). A drop now does not cut (X is under DROP_CUT_BEATS old) and turns the music's change back: unless a lock took it
  out.push({ name: 'the music: a breakdown just after a drop, back to the rest show, at MIX', owner: 'music', when: 'MIX', base: false, cast: castOf(undefined, undefined), build: function (s, want) {
    const d = s.d;
    if (!onScreen(s, 'Y', true)) return false;
    want.peak = sceneNamed(d, 'X');
    s.bd = false; s.step({ onDrop: true });
    if (!s.until(function () { return !d.change && d.cur.scene.name === 'X'; }, 4)) return false;
    s.bd = true;
    if (!s.until(function () { return !!d.change && d.cur.scene.name === 'Y'; }, 4)) return false;
    return d.change!.plan.moment === 'return' && !!d.change!.serves && armAt(s, 'MIX');
  } });
  return out;
}

/** One row of the owners' table: null when every claim holds, else the first fault. */
function ownRow(start: Sim | null, setup: OwnSetup, hit: Hit, seed: number): string | null {
  if (!start) return 'the setup was not reached';
  return withRandom(seed, function () {
    const s = fork(start, seed);
    const d = s.d;
    const want: { [k: string]: Scene | undefined } = { peak: sceneNamed(d, 'T2') };
    steer(d, want);
    const w = new Watch(d);
    let n = 0;
    const tick = function (drop: boolean): void { s.step(drop ? { onDrop: true } : undefined); w.frame(drop, 'frame ' + (++n)); };
    const c = d.change!;
    const prevName = d.prev!.scene.name, curName = d.cur.scene.name;
    const list = d.scenes.map(function (x) { return x.name; });
    // where a key counts from: the show on screen, or a key's or a lock's own change's target
    const from = setup.owner !== 'music' ? (c.dir > 0 ? curName : prevName) : shown(d).scene.name;
    let expect: string | null = null; // the show a key went to: the screen settles on it and stays there
    let stays = true;                 // ...while the music does not change its mind
    let notBack = false;              // the music never takes the lock's change back to the leaving show
    const lockOn = function (): string | null {
      d.lock(sceneNamed(d, curName), false);
      tick(false);
      return w.fault;
    };
    if (hit === 'lock on, the music turns, let go') {
      if (lockOn()) return w.fault;
      s.bd = !s.bd;
      const end = s.b + 0.25;
      while (s.b < end - 1e-9) { tick(false); if (w.fault) return w.fault; }
      d.lock(null, false);
      expect = curName; stays = false;
    } else if (hit === 'lock on, then Shift+Right') {
      if (lockOn()) return w.fault;
      s.key(1);
      expect = list[(list.indexOf(curName) + 1) % list.length];
    } else if (hit === 'lock on, let go, then a drop') {
      if (lockOn()) return w.fault;
      d.lock(null, false);
      tick(false);
      if (w.fault) return w.fault;
      s.bd = false; tick(true);
      notBack = true;
    } else if (hit === 'key back') { s.key(sceneNamed(d, prevName)); expect = prevName; }
    else if (hit === 'key on') { s.key(1); expect = list[(list.indexOf(from) + 1) % list.length]; }
    else if (hit === 'two quick keys') {
      s.key(1);
      const end = s.b + 0.25;
      while (s.b < end - 1e-9) { tick(false); if (w.fault) return w.fault; }
      s.key(1);
      expect = list[(list.indexOf(from) + 2) % list.length];
    } else if (hit === 'lock back') d.lock(sceneNamed(d, prevName), false);
    else if (hit === 'lock on') d.lock(sceneNamed(d, curName), false);
    else if (hit === 'lock third') d.lock(sceneNamed(d, 'T1'), false);
    else { s.bd = false; tick(true); }
    if (w.fault) return w.fault;
    const end = s.b + 96;
    do { tick(false); if (w.fault) return w.fault; } while ((d.change || (d.locked && d.cur.scene !== d.locked)) && s.b < end);
    if (d.change) return 'hangs: a change still under way 96 beats after the event';
    if (d.locked && d.cur.scene !== d.locked) return 'settled on ' + d.cur.scene.name + ', the lock is on ' + d.locked.name;
    if (notBack && d.cur.scene.name === prevName) return 'the drop took the lock\'s change back to ' + prevName;
    if (expect !== null) {
      if (d.cur.scene.name !== expect) return 'the key went to ' + expect + ', the screen settled on ' + d.cur.scene.name;
      if (!stays) return null;
      // a key's change is never undone by the music: the show stays while the music does not change its mind
      const stay = s.b + 16;
      while (s.b < stay) {
        tick(false);
        if (w.fault) return w.fault;
        if (d.change || d.cur.scene.name !== expect) return 'the music took the key back: ' + (d.change ? 'a change to ' + d.cur.scene.name : d.cur.scene.name);
      }
    }
    return null;
  });
}

function ownStart(setup: OwnSetup): Sim | null {
  return withRandom(9, function () {
    const s = new Sim(new Director(setup.cast.map(function (x) { return show(x.name, x.kind, x.moves); }), 0, 9));
    const want: { [k: string]: Scene | undefined } = {};
    steer(s.d, want);
    return setup.build(s, want) ? s : null;
  });
}
const OWN_SETUPS = ownSetups();
const pickSetup = function (re: RegExp, when?: When): OwnSetup { return OWN_SETUPS.filter(function (x) { return re.test(x.name) && (!when || x.when === when); })[0]; };

// ---- The gate's rows (red on 575154c) ----
test('PR 83 gate 1: a drop cuts into an own entrance, carrying another (base over 0); a key back to the show it cut from: no freeze, no cut on a frame that is no drop', function () {
  const setup = pickSetup(/^base over 0: a drop/);
  assert.equal(ownRow(ownStart(setup), setup, 'key back', 21), null);
});
test('PR 83 gate 1: a drop cuts into an own entrance (base 0); a lock back to the show it cut from: no cut on a frame that is no drop', function () {
  const setup = pickSetup(/^the music: drop out - mix cut/);
  assert.equal(ownRow(ownStart(setup), setup, 'lock back', 24), null);
});
test('PR 83 gate 2: a key back during a breakdown\'s change is not taken back by the music a frame later', function () {
  const setup = pickSetup(/^the music: break/, 'MIX');
  assert.equal(ownRow(ownStart(setup), setup, 'key back', 22), null);
});
test('PR 83 gate 2: two quick keys during a breakdown\'s change step two', function () {
  const setup = pickSetup(/^the music: break/, 'MIX');
  assert.equal(ownRow(ownStart(setup), setup, 'two quick keys', 23), null);
});

// ---- The table: the real shapes x who began the change x who interrupts it x when ----
test('owners table: every plan shape the real shows make x who began the change x who interrupts it x when', function (t) {
  const real = realMoves();
  assert.ok(real.length >= 14, 'the real shows\' moves were read: ' + real.length);
  assert.ok(real.filter(function (r) { const a = r.moves.arrive && r.moves.arrive.drop; return !!a && typeof a === 'object' && a.under === 'cut'; }).length >= 12, 'own drop entrances under a cut');
  const faults: string[] = [];
  let rows = 0, setups = 0, lockRows = 0;
  for (const setup of OWN_SETUPS) {
    const start = ownStart(setup);
    if (!start) { faults.push(setup.name + ': the setup was not reached'); continue; }
    setups++;
    for (const hit of HITS) {
      rows++;
      const f = ownRow(start, setup, hit, 100 + rows);
      if (f) faults.push(setup.name + ' x ' + hit + ': ' + f);
    }
    // round 3's lock rows (their own seeds: round 2's rows keep theirs)
    for (const hit of LOCK_HITS) {
      lockRows++;
      const f = ownRow(start, setup, hit, 5000 + lockRows);
      if (f) faults.push(setup.name + ' x ' + hit + ': ' + f);
    }
  }
  rows += lockRows;
  t.diagnostic('real shows with moves ' + real.length + ', shapes ' + realShapes().length + ', setups ' + setups + ' of ' + OWN_SETUPS.length + ', rows ' + rows + ' (' + lockRows + ' of them round 3\'s lock rows)');
  assert.ok(setups >= 30, 'setups run: ' + setups);
  assert.deepEqual(faults.slice(0, 12), [], faults.length + ' of ' + rows + ' rows fail');
});

// ---- PR 83's gate, round 2, major 2 (red on d2dc469): a lock on the arriving show takes the music's change over ----
test('PR 83 gate r2 major 2: a lock on the show a breakdown brings in; the music turns and the lock is let go: the locked show stays', function () {
  const setup = pickSetup(/^the music: break/, 'MIX');
  assert.equal(ownRow(ownStart(setup), setup, 'lock on, the music turns, let go', 61), null);
});
test('PR 83 gate r2 major 2: a lock on the show a breakdown brings in (p under 0.5), then Shift+Right: a step from the locked show', function () {
  const setup = pickSetup(/^the music: break/, 'MIX');
  assert.equal(ownRow(ownStart(setup), setup, 'lock on, then Shift+Right', 62), null);
});
test('PR 83 gate r2 major 2: a lock on the rest show the music goes back to from a young peak show, let go, then a drop: the music does not take the lock\'s change back', function () {
  const setup = pickSetup(/^the music: a breakdown just after a drop/);
  assert.equal(ownRow(ownStart(setup), setup, 'lock on, let go, then a drop', 63), null);
});

// ---- PR 83's gate, round 3, minor 1: a key or a lock that takes over a return to the show that left makes its 16 bars new ----
test('PR 83 gate r3 minor 1: a key or a lock takes over the return to the peak show that left; then a breakdown: the show holds its 16 bars', function () {
  const faults: string[] = [];
  for (const by of ['key', 'lock'] as const) {
    const r = withRandom(35, function (): string | null {
      const s = new Sim(new Director(castOf(undefined, undefined), 0, 35));
      const want: { [k: string]: Scene | undefined } = {};
      steer(s.d, want);
      const d = s.d;
      if (!onScreen(s, 'X', false)) return 'not built';
      s.beats(MIN_SHOW_BEATS + 2, COARSE);
      want.break = sceneNamed(d, 'Y');
      s.bd = true;                                   // the breakdown takes X to the rest show Y
      if (!s.until(function () { return !!d.change && d.cur.scene.name === 'Y'; }, 8)) return 'not built';
      if (!s.until(function () { return !d.change; }, 40)) return 'not built';
      s.bd = false;                                  // the kick is back at once: the music goes back to X (the same slot)
      if (!s.until(function () { return !!d.change && d.cur.scene.name === 'X'; }, 16)) return 'not built';
      if (d.change!.plan.moment !== 'return') return 'not built: ' + d.change!.plan.moment;
      if (by === 'key') s.key(sceneNamed(d, 'X')); else d.lock(sceneNamed(d, 'X'), false);
      if (!s.until(function () { return !d.change; }, 16)) return 'the return did not end';
      d.lock(null, false);
      const came = s.b;
      // a breakdown later than BACK beats (sooner, the music goes straight back to the rest show, the rule for a drop
      // it takes back) and well inside the 16 bars
      s.beats(BACK + 4);
      if (d.change || d.cur.scene.name !== 'X') return 'X did not stay with the kick';
      s.bd = true;
      if (!s.until(function () { return !!d.change; }, MIN_SHOW_BEATS)) return 'no breakdown change';
      const held = s.b - came;
      return held >= MIN_SHOW_BEATS - 0.05 ? null : by + ': the breakdown took X ' + held.toFixed(2) + ' beats after the ' + by + '\'s return ended';
    });
    if (r) faults.push(r);
  }
  assert.deepEqual(faults, []);
});

// ======================================================================================================================
// PR 83's gate, round 2, major 1: a change is run back only when its PICTURE can run back. Every hand-over of the set x
// a key back, a key on, a lock back, a lock on a third show x p 0.1, 0.3, 0.5, 0.8: a one-way MIX is cleared FORWARD
// and a new change brings the show back; one that can run back is run back.
// ======================================================================================================================

type StyleHit = 'key back' | 'key on' | 'lock back' | 'lock third';
const STYLE_HITS: StyleHit[] = ['key back', 'key on', 'lock back', 'lock third'];
const STYLE_PS = [0.1, 0.3, 0.5, 0.8];

/**
 * X on screen, then a change to Y by `style` alone, at p (a rehearsal's change, ?look=<style>; the rehearsal is then let
 * go so that locks and the rules act). A cut has no p between 0 and 1 on the page (its MIX is 0 beats: a drop into an
 * own entrance under it): it is the drop into T2's own entrance, at that entrance's own p.
 */
function styleStart(style: HandOver, p: number): Sim | null {
  return withRandom(41, function () {
    const s = new Sim(new Director(castOf(undefined, undefined), 0, 41));
    const want: { [k: string]: Scene | undefined } = {};
    steer(s.d, want);
    const d = s.d;
    if (style === 'cut') {
      if (!onScreen(s, 'X', true)) return null;
      want.peak = sceneNamed(d, 'T2');
      s.bd = false; s.step({ onDrop: true });
      if (!d.change || d.change.plan.style !== 'cut') return null;
      return s.until(function () { return !!d.change && d.cur.frame.arrive >= p; }, 2) ? s : null;
    }
    d.rehearse(style, [sceneNamed(d, 'X'), sceneNamed(d, 'Y')]);
    if (!s.until(function () { return !!d.change && d.cur.scene.name === 'Y' && d.mix >= p; }, 48)) return null;
    (d as unknown as { look: unknown }).look = null;
    return d.change!.plan.style === style ? s : null;
  });
}
/** A drop into Y (no own entrance) that picks flash-cut, at p: the reviewer's frame. */
function flashCutStart(p: number): Sim | null {
  return withRandom(43, function () {
    const s = new Sim(new Director(castOf(undefined, undefined), 0, 43));
    const want: { [k: string]: Scene | undefined } = {};
    steer(s.d, want);
    const d = s.d;
    if (!onScreen(s, 'X', true)) return null;
    want.peak = sceneNamed(d, 'Y');
    (d as unknown as { rnd: () => number }).rnd = function () { return 0.1; }; // the set's pick for a drop: flash-cut
    s.bd = false; s.step({ onDrop: true });
    if (!d.change || d.change.plan.style !== 'flash-cut') return null;
    return s.until(function () { return d.mix >= p; }, 2) ? s : null;
  });
}
/** One row: null when every claim holds (the Watch's, a show that can run back is run back, the screen settles where the key or the lock went and stays). */
function styleRow(start: Sim | null, hit: StyleHit, seed: number): string | null {
  if (!start) return 'the setup was not reached';
  return withRandom(seed, function () {
    const s = fork(start, seed);
    const d = s.d;
    steer(d, {});
    const w = new Watch(d);
    let n = 0;
    const tick = function (): void { s.step(); w.frame(false, 'frame ' + (++n)); };
    const c0 = d.change!;
    const prevName = d.prev!.scene.name;
    const list = d.scenes.map(function (x) { return x.name; });
    let expect: string;
    if (hit === 'key back') { s.key(sceneNamed(d, prevName)); expect = prevName; }
    else if (hit === 'key on') { const from = shown(d).scene.name; s.key(1); expect = list[(list.indexOf(from) + 1) % list.length]; }
    else if (hit === 'lock back') { d.lock(sceneNamed(d, prevName), false); expect = prevName; }
    else { d.lock(sceneNamed(d, 'T1'), false); expect = 'T1'; }
    w.frame(false, 'the ' + hit);
    tick();
    if (w.fault) return w.fault;
    if ((hit === 'key back' || hit === 'lock back') && backOf(c0.plan.style) && !(d.change === c0 && c0.dir < 0)) return 'a ' + c0.plan.style + ' MIX, which can run back, was not run back';
    const end = s.b + 96;
    do { tick(); if (w.fault) return w.fault; } while ((d.change || (d.locked && d.cur.scene !== d.locked)) && s.b < end);
    if (d.change) return 'hangs: a change still under way 96 beats after the ' + hit;
    if (d.cur.scene.name !== expect) return 'the ' + hit + ' went to ' + expect + ', the screen settled on ' + d.cur.scene.name;
    const stay = s.b + 16;
    while (s.b < stay) {
      tick();
      if (w.fault) return w.fault;
      if (d.change || d.cur.scene.name !== expect) return 'the music took the ' + hit + ' back: ' + d.cur.scene.name;
    }
    return null;
  });
}

test('PR 83 gate r2 major 1: a drop into a show with no own entrance picks flash-cut; Shift+Right at p 0.3: no cut back to the show it left', function () {
  assert.equal(styleRow(flashCutStart(0.3), 'key on', 51), null);
});
test('PR 83 gate r2 major 1: a drop into a show with no own entrance picks flash-cut; a lock back at p 0.8: no cut back on a frame that is no drop', function () {
  assert.equal(styleRow(flashCutStart(0.8), 'lock back', 52), null);
});
test('the set says which hand-overs can run back (the director reads it): the cut and the drop\'s five bangs cannot', function () {
  for (const h of HAND_OVERS) assert.equal((h as { back?: boolean }).back, backOf(h.name), h.name);
});
test('one-way table: every hand-over of the set x a key back, a key on, a lock back, a lock on a third show x p 0.1/0.3/0.5/0.8', function (t) {
  const faults: string[] = [];
  let rows = 0;
  for (const h of HAND_OVERS) for (const p of STYLE_PS) {
    const start = styleStart(h.name, p);
    for (const hit of STYLE_HITS) {
      rows++;
      const f = styleRow(start, hit, 300 + rows);
      if (f) faults.push(h.name + ' at p ' + p + ' x ' + hit + ': ' + f);
    }
  }
  t.diagnostic('styles ' + HAND_OVERS.length + ', rows ' + rows + ', one-way ' + HAND_OVERS.filter(function (h) { return !backOf(h.name); }).length);
  assert.equal(rows, HAND_OVERS.length * STYLE_HITS.length * STYLE_PS.length);
  assert.deepEqual(faults.slice(0, 12), [], faults.length + ' of ' + rows + ' rows fail');
});

// ---- PR 83's gate, round 2, minors 1 and 2 ----
test('PR 83 gate r2 minor 1: a push carrying an own entrance, run back into it and turned on again: its MIX steps on the music\'s beats', function () {
  const r = withRandom(33, function (): string | null {
    const s = new Sim(new Director(castOf({ arrive: { break: own(12, 'fade') } }, undefined), 0, 33));
    const want: { [k: string]: Scene | undefined } = {};
    steer(s.d, want);
    const d = s.d;
    if (!onScreen(s, 'T1', false)) return 'not built';
    s.beats(MIN_SHOW_BEATS + 2, COARSE);
    want.break = sceneNamed(d, 'X');
    s.bd = true;
    if (!s.until(function () { return !!d.change && d.mix === 1 && d.cur.scene.name === 'X' && d.cur.frame.arrive >= 0.5; }, 40)) return 'not built';
    const dd = d as unknown as { rnd: () => number; lastStyle: { medium: unknown } };
    dd.rnd = function () { return 0; }; dd.lastStyle.medium = null; // the key's hand-over: push
    const to = d.scenes.filter(function (x) { return x !== d.cur.scene && x !== d.prev!.scene; })[0];
    s.key(to);
    const c = d.change;
    if (!c || c.plan.style !== 'push' || c.base <= 0) return 'not built: ' + (c ? c.plan.style + ' base ' + c.base : 'no change');
    s.beats(0.3);
    s.key(sceneNamed(d, 'X'));                     // back, into the carried entrance
    s.beats(0.5);
    if (d.change !== c || c.dir > 0 || c.pos >= c.base) return 'not run back into its carried part';
    s.key(to);                                     // and on again
    let began = -1, phase = -1;
    s.until(function () {
      if (d.change === c && d.mix > 0) { began = s.b - (c.pos - c.base - c.plan.out); phase = d.view.phase; }
      return began >= 0;
    }, 8);
    if (began < 0) return 'the MIX did not begin again';
    const fr = 128 / 60 / 60;
    const want0 = began - Math.floor(began), off = Math.abs(phase - want0), wrap = Math.min(off, 1 - off);
    return wrap <= fr + 1e-9 ? null : 'the MIX began ' + want0.toFixed(3) + ' into its beat; the mixer was told ' + phase.toFixed(3);
  });
  assert.equal(r, null);
});
test('PR 83 gate r2 minor 2: a key during a MIX to T1 (waiting for the MIX to clear), and T1 breaks: no other show comes in for it', function () {
  const r = withRandom(34, function (): string | null {
    const s = new Sim(new Director(castOf(undefined, undefined), 0, 34));
    steer(s.d, {});
    const d = s.d;
    if (!onScreen(s, 'X', false)) return 'not built';
    s.key(sceneNamed(d, 'Y'));
    if (!s.until(function () { return d.mix >= 0.6; }, 2)) return 'not built';
    s.key(sceneNamed(d, 'T1'));                    // waits for the MIX to reach its end
    s.step();
    d.markBroken(sceneNamed(d, 'T1'), s.last);     // the warm-up drops it (main.ts, the stage's drop)
    for (let i = 0; i < 240; i++) { s.step(); if (d.change && d.cur.scene.name !== 'Y') return 'a change to ' + d.cur.scene.name + ' began for the broken T1'; }
    return d.cur.scene.name === 'Y' && !d.change ? null : 'settled on ' + d.cur.scene.name;
  });
  assert.equal(r, null);
});

// ---- The gate's minors 3 and 4 ----
test('PR 83 gate minor 3: a lock on the arriving show while a key\'s change waits for the MIX to clear: the waiting change never begins', function () {
  const r = withRandom(31, function (): string | null {
    const s = new Sim(new Director(castOf(undefined, undefined), 0, 31));
    steer(s.d, {});
    const d = s.d;
    if (!onScreen(s, 'X', false)) return 'not built';
    s.key(sceneNamed(d, 'Y'));
    if (!s.until(function () { return d.mix >= 0.6; }, 2)) return 'not built';
    s.key(sceneNamed(d, 'T1'));                    // waits for the MIX to reach its end
    s.step();
    d.lock(sceneNamed(d, 'Y'), false);             // then a lock on the arriving show
    for (let i = 0; i < 120; i++) { s.step(); if (d.cur.scene.name === 'T1') return 'T1 began after the lock'; }
    return d.cur.scene.name === 'Y' && !d.change ? null : 'settled on ' + d.cur.scene.name;
  });
  assert.equal(r, null);
});
test('PR 83 gate minor 4: a lock back while a long MIX clears for a key: the own exit runs back at the undo pace, not the clearing one', function () {
  const r = withRandom(32, function (): string | null {
    const s = new Sim(new Director(castOf({ exit: { break: own(8, 'fade') } }, { arrive: { break: 'drift' } }), 0, 32));
    const want: { [k: string]: Scene | undefined } = {};
    steer(s.d, want);
    const d = s.d;
    if (!onScreen(s, 'X', false)) return 'not built';
    s.beats(MIN_SHOW_BEATS + 2, COARSE);
    want.break = sceneNamed(d, 'Y');
    s.bd = true;
    if (!s.until(function () { return !!d.change && d.mix >= 0.3; }, 40)) return 'not built';
    s.key(sceneNamed(d, 'T1'));                    // the 16-beat MIX clears back fast
    s.step();
    d.lock(sceneNamed(d, 'X'), false);             // then the lock back to the leaving show
    let outAt = -1;
    for (let i = 0; i < 60 * 30 && d.change; i++) {
      s.step();
      if (outAt < 0 && d.mix === 0) outAt = s.b; // back in its own exit
    }
    if (d.change || outAt < 0) return 'did not run back';
    const took = s.b - outAt;
    return took >= 1.5 ? null : 'the 8-beat exit ran back in ' + took.toFixed(2) + ' beats';
  });
  assert.equal(r, null);
});
