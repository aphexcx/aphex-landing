// The drop rule (PR 54's gate, round 2, M3): a rest show on screen is always ended by a real drop, on the drop's
// frame, however it came to be there and whenever the last peak show came in; a peak show that came in under
// DROP_CUT_BEATS ago is not cut by a drop (the palette changes). The rule reads the show on screen, not a clock set
// by another show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BACK_BEATS, Director, DROP_CUT_BEATS, Slot } from '../src/visualizer/director';
import { Kind, Moves, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

function show(name: string, kind: Kind, moves?: Moves): Scene {
  return { name, kind, moves, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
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

/** Coarse frames (half a second) for the long waits of a row's lead-in. */
const COARSE = 0.5;
const FRAME = 1 / 60;

/** The slot most on screen (the director's own rule, read from what it shows). */
function shown(d: Director): Slot { return d.prev && d.change && d.mix < 0.5 ? d.prev : d.cur; }

/** Drives a director frame by frame at 128 BPM; `bd` is the music's breakdown flag. */
class Sim {
  t = 0; b = 0; prevB = -1e-9; bd = false; bpm = 128;
  last: AudioFrame;
  /** The beat the last change that brought in a new show for the kick began (0 before any): 8e7f27a's drop clock. */
  peakAt = 0;
  private known = new Set<Slot>();
  private change: unknown = null;
  constructor(public d: Director) { this.known.add(d.cur); this.last = frame(0, this.bpm, false, 0, FRAME); }
  step(extra?: Partial<AudioFrame>, dt = FRAME): AudioFrame {
    this.t += dt; this.b += this.bpm / 60 * dt;
    const bi = Math.floor(this.b), onBeat = bi > Math.floor(this.prevB);
    this.prevB = this.b;
    const a = frame(this.t, this.bpm, this.bd, this.b, dt, Object.assign({ onBeat, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0 }, extra || {}));
    this.last = a;
    this.d.update(a);
    this.observe();
    return a;
  }
  observe(): void {
    const d = this.d, c = d.change;
    if (c && c !== this.change && !this.known.has(d.cur) && d.cur.role === 'peak') this.peakAt = this.last.beatPos;
    this.change = c;
    this.known.add(d.cur);
    if (d.prev) this.known.add(d.prev);
  }
  beats(n: number, dt?: number): void { const end = this.b + n; while (this.b < end - 1e-9) this.step(undefined, dt); }
  /** Runs to beat `b` (coarse frames up to 12 beats before it, then frames of a 60th). */
  to(b: number): void { while (this.b < b - 12) this.step(undefined, COARSE); while (this.b + this.bpm / 60 * FRAME < b) this.step(); }
  /** Runs until `pred` holds after a frame (true), or `max` beats have gone by (false). */
  until(pred: () => boolean, max: number, dt?: number): boolean {
    const end = this.b + max;
    while (this.b < end) { this.step(undefined, dt); if (pred()) return true; }
    return false;
  }
  key(to: number | Scene): void { this.d.lock(null, false); this.d.jump(to, this.last); this.observe(); }
}

// ---- The table's dimensions ----
const AGES = [0, 4, 8, 15, 16, 64];
type InFlight = 'none' | 'OUT' | 'MIX' | 'IN';
const IN_FLIGHT: InFlight[] = ['none', 'OUT', 'MIX', 'IN'];
/** The beats from `age` the drop may land in and still be that age: under 16 stays under 16; 64 means 64 or more. */
function window(age: number): [number, number] { return age === 64 ? [64, Infinity] : age < 16 ? [age, Math.min(age + 1, 16)] : [16, 17]; }

/** Is the change in flight the one named, with a rest show on screen? */
function state(d: Director, x: InFlight): boolean {
  const c = d.change;
  if (shown(d).role !== 'break') return false;
  if (x === 'none') return !c;
  if (!c || !d.prev) return false;
  if (x === 'OUT') return d.mix === 0 && d.prev.frame.exit > 0;
  if (x === 'MIX') return d.mix > 0 && d.mix < 1;
  return d.mix === 1 && d.cur.frame.arrive < 1;
}

/** Runs until the drop's frame would be `age` beats after the last peak show came in, in state `x`; false if it never is. */
function waitDrop(s: Sim, age: number, x: InFlight): boolean {
  const [lo, hi] = window(age);
  const step = s.bpm / 60 * FRAME;
  s.to(s.peakAt + lo - step);
  for (;;) {
    const at = s.b + step - s.peakAt;
    if (at >= hi) return false;
    if (at >= lo && state(s.d, x)) return true;
    s.step();
  }
}

// The cast: rest shows with their own exits and entrances (so a phrase change and a return have an OUT and an IN),
// peak shows without.
const REST_MOVES: Moves = {
  exit: { return: own(3, 'fade'), phrase: own(4, 'fade') },
  arrive: { break: own(12, 'fade'), return: own(3, 'fade'), phrase: own(4, 'fade') },
};
function cast(): Scene[] { return [show('P1', 'peak'), show('G1', 'break', REST_MOVES), show('P2', 'peak'), show('G2', 'break', REST_MOVES), show('P3', 'peak')]; }
const restOther = function (d: Director): Scene { return d.scenes.filter(function (x) { return x.kind === 'break' && x !== d.cur.scene; })[0]; };

/**
 * The rest show on screen at rest leaves in its own exit, and the drop lands in it: at a return (the kick back two
 * bars, from a bar line: that return is a peak show coming in, age 0), or at the phrase change after the longest a
 * show plays (age 64 and more). Any other age cannot happen in OUT.
 */
function outOf(s: Sim, age: number): string | boolean {
  if (age === 0) {
    // (the show it replaced long gone: the return brings a new peak show, not that one back)
    s.beats(BACK_BEATS + 2, COARSE);
    s.bd = false;
    if (!s.until(function () { return !!s.d.change && s.d.cur.role === 'peak'; }, 20)) return false;
    return waitDrop(s, 0, 'OUT');
  }
  if (age === 64) {
    s.bd = true;
    const start = s.d.cur.startTime;
    while (s.t < start + 195) s.step(undefined, COARSE);
    if (!s.until(function () { return state(s.d, 'OUT'); }, 40)) return false;
    return waitDrop(s, 64, 'OUT');
  }
  return 'a rest show leaves in its own exit only at a return (a peak show coming in: age 0) or at a phrase change (64 and more)';
}

/**
 * `first` comes in by a lock with the kick on (the last peak show to come in), then the breakdown begins. It replaces
 * another peak show (a rest show it replaced would be gone back to at once: a breakdown right after it came in).
 */
function peakFirst(s: Sim, first: Scene): void {
  s.bd = false;
  const before = s.d.scenes[4];
  s.d.lock(before, false);
  s.until(function () { return s.d.cur.scene === before && !s.d.change; }, 4);
  s.beats(BACK_BEATS + 2, COARSE);
  s.d.lock(first, false);
  s.until(function () { return s.d.cur.scene === first && !s.d.change; }, 4);
  s.d.lock(null, false);
  s.bd = true;
  s.step(); // the director hears the breakdown
}

/** Every way a rest show comes to be on screen. Each drives a fresh director to the frame before the drop. */
const WAYS: Array<{ name: string; build: (s: Sim, age: number, x: InFlight) => string | boolean }> = [
  { name: 'the opening show', build: function (s, age, x) {
    s.bd = true;
    if (x === 'none') return waitDrop(s, age, 'none');
    if (x === 'MIX') {
      // the rest show leaving: a key to the other rest show just before the drop
      s.to(Math.max(0, age - 0.3));
      s.key(restOther(s.d));
      s.step();
      return waitDrop(s, age, 'MIX');
    }
    if (x === 'IN') return 'the opening show is on screen from the first frame: it has no entrance';
    return outOf(s, age);
  } },
  { name: 'the breakdown', build: function (s, age, x) {
    if (age < 64) return 'a rest show comes in at a breakdown only once the show before it has played 64 beats';
    peakFirst(s, s.d.scenes[0]);
    if (x === 'OUT') { if (!s.until(function () { return state(s.d, 'none'); }, 120, COARSE)) return false; return outOf(s, age); }
    return waitDrop(s, age, x);
  } },
  { name: 'a return to a rest show (the kick back, then the breakdown again at once)', build: function (s, age, x) {
    // the opening rest show; the kick back two bars: a return brings in a peak show (the last to come in)
    s.bd = false;
    if (!s.until(function () { return !!s.d.change && s.d.cur.role === 'peak'; }, 20)) return false;
    const t0 = s.peakAt;
    if (!s.until(function () { return !s.d.change; }, 8)) return false;
    if (x === 'OUT') {
      if (age !== 64) return 'a rest show leaves in its own exit at a return (here: back to the peak show, no new one) or a phrase change (64 and more)';
      s.bd = true; if (!s.until(function () { return state(s.d, 'none'); }, 12)) return false; return outOf(s, age);
    }
    if (x === 'none' && age < 8) return 'the rest show is back at rest 8 beats after the peak show came in (4 to come in, 4 to go back)';
    // the breakdown again: straight back to the rest show (a 4-beat return), timed to be in `x` at the drop
    const lead = x === 'none' ? 0 : x === 'MIX' ? 0.75 : 2.5;
    const tb = x === 'none' ? s.b : t0 + age - lead;
    if (tb < s.b) return 'the rest show is gone back to only once the peak show has come in (4 beats)';
    if (age === 64 && x !== 'none') return 'a show is gone back to only within BACK_BEATS of leaving';
    s.to(tb);
    s.bd = true;
    return waitDrop(s, age, x);
  } },
  { name: 'a key (in the breakdown)', build: function (s, age, x) {
    if (x === 'IN') return 'a key\'s change has no own entrance';
    peakFirst(s, s.d.scenes[0]);
    if (x === 'OUT') { s.key(1); if (!s.until(function () { return state(s.d, 'none'); }, 4)) return false; return outOf(s, age); }
    if (x === 'none' && age < 4) return 'a key\'s show is at rest a beat after it, after the peak show before it came in (a beat)';
    const tk = x === 'none' ? s.b : s.peakAt + age - 0.75;
    if (tk < s.b) return 'a key\'s show comes in after the peak show before it has (a beat)';
    s.to(tk);
    s.key(1); // P1 -> G1, a rest show (the breakdown: the key's show is a rest show)
    return waitDrop(s, age, x);
  } },
  { name: 'a lock released (in the breakdown)', build: function (s, age, x) {
    if (x === 'IN') return 'a lock\'s change has no own entrance';
    peakFirst(s, s.d.scenes[0]);
    const g = s.d.scenes[1];
    if (x === 'none' && age < 4) return 'a lock\'s show is at rest a beat after it, after the peak show before it came in (a beat)';
    const tl = x === 'none' || x === 'OUT' ? s.b : s.peakAt + age - 0.8;
    if (tl < s.b) return 'a lock\'s show comes in after the peak show before it has (a beat)';
    s.to(tl);
    s.d.lock(g, false);
    s.step();
    if (x === 'MIX') { s.d.lock(null, false); return waitDrop(s, age, x); }
    if (!s.until(function () { return state(s.d, 'none'); }, 4)) return false;
    s.d.lock(null, false);
    return x === 'OUT' ? outOf(s, age) : waitDrop(s, age, x);
  } },
  { name: 'a phrase change in a long breakdown', build: function (s, age, x) {
    // the opening rest show for 200 s, then a phrase change to the other: its exit, a fade, its entrance (8 beats,
    // from beat 432). The last peak show to come in: a return the music calls off at once, on a bar `tr`, whose
    // OUT, MIX or IN the drop's age reaches.
    s.bd = true;
    if (age === 64 && x !== 'MIX') return waitPhrase(s, x, 0, 64);
    let tr = -1;
    const span: Record<InFlight, [number, number]> = { none: [440, Infinity], OUT: [432.1, 435.4], MIX: [435.6, 436.4], IN: [436.5, 439.9] };
    const [lo, hi] = window(age);
    for (let b = 428; b >= 300; b -= 4) if (b + hi > span[x][0] && b + lo < span[x][1]) { tr = b; break; }
    if (tr < 0) return 'the phrase change takes 8 beats from its bar line, and a return must be over before it begins';
    return waitPhrase(s, x, tr, age);
  } },
  { name: 'a change called off that goes back to it', build: function (s, age, x) {
    // the opening rest show; the kick back two bars: a return from it (its own 3-beat exit, a 1-beat fade) begins
    // on a bar (the last peak show to come in); the breakdown again calls it off and it runs back
    if (x === 'IN') return 'the show gone back to is the leaving one: it plays no entrance';
    const off: Record<InFlight, number[]> = { none: [0.05, 0.3, 0.3, 0.3, 0.3, 0.3], OUT: [0.3, 2.3, -1, -1, -1, -1], MIX: [-1, 3.9, -1, -1, -1, -1], IN: [] };
    const k = off[x][AGES.indexOf(age)];
    if (!(k >= 0)) return 'a return is called off within its 4 beats, and runs back as fast: it is back by 8';
    s.bd = false;
    if (!s.until(function () { return !!s.d.change && s.d.cur.role === 'peak'; }, 20)) return false;
    s.to(s.peakAt + k);
    s.bd = true;
    return waitDrop(s, age, x);
  } },
];

/** The phrase way: the called-off return on bar `tr` (none when 0), then the drop `age` after it in `x`. */
function waitPhrase(s: Sim, x: InFlight, tr: number, age: number): string | boolean {
  if (tr > 0) {
    s.to(tr - 9);
    s.bd = false;
    if (!s.until(function () { return !!s.d.change && s.d.cur.role === 'peak'; }, 12)) return false;
    if (Math.abs(s.peakAt - tr) > 0.1) return false;
    s.step(); s.step();
    s.bd = true;
    if (!s.until(function () { return !s.d.change; }, 6)) return false;
  }
  return waitDrop(s, age, x);
}

/** One row: null when it holds, else what failed; a string starting 'cannot' when the row cannot happen. */
function m3Row(way: number, age: number, x: InFlight): string | null {
  return withRandom(100 + way * 31 + age, function () {
    const d = new Director(cast(), 0, 5 + way);
    const s = new Sim(d);
    const built = WAYS[way].build(s, age, x);
    if (typeof built === 'string') return 'cannot: ' + built;
    if (!built) return 'not built: the state was never reached';
    const on = shown(d);
    if (on.role !== 'break') return 'not built: the show on screen is a ' + on.role + ' show';
    const before = d.cur, t0 = s.peakAt;
    s.bd = false;
    const a = s.step({ onDrop: true });
    const ageAt = a.beatPos - t0;
    const [lo, hi] = window(age);
    if (ageAt < lo || ageAt >= hi) return 'not built: the drop landed ' + ageAt.toFixed(2) + ' beats after the last peak show came in';
    // The claim: on the drop's frame a peak show takes the screen (seen on that frame: G3)
    const seenCur = !d.prev || d.mix > 0;
    if (d.cur.role !== 'peak' || d.cur === before || !seenCur || (d.change && d.change.dir < 0)) {
      return 'the rest show ' + on.scene.name + ' outlives the drop ' + ageAt.toFixed(2) + ' beats after the last peak show came in (on screen: ' + shown(d).scene.name + ', ' + shown(d).role + ')';
    }
    return null;
  });
}

// ---- The gate's rows (red on 8e7f27a) ----
test('M3, the gate\'s path: a return brings a peak show, the breakdown again at once takes the screen back to the rest show, the real drop 13 beats after the peak show came in', function () {
  const r = withRandom(3, function () {
    const d = new Director(cast(), 0, 3);
    const s = new Sim(d);
    s.bd = false;
    s.until(function () { return !!d.change && d.cur.role === 'peak'; }, 20);
    const t0 = s.peakAt;
    s.until(function () { return !d.change; }, 8);
    s.bd = true;                                   // the kick stops again at once: back to the rest show
    s.until(function () { return !d.change && d.cur.role === 'break'; }, 8);
    s.to(t0 + 13.5);
    s.bd = false;
    s.step({ onDrop: true });                      // the real drop, 13.5 beats after the peak show came in
    return { role: d.cur.role, peak: d.change ? d.change.plan.moment : null };
  });
  assert.deepEqual(r, { role: 'peak', peak: 'drop' });
});
test('M3: a key to a rest show 8 beats before a drop: the drop ends it', function () {
  assert.equal(m3Row(3, 8, 'none'), null);
});
test('M3: a drop at beat 8 on the opening show (no peak show yet): the drop ends it', function () {
  assert.equal(m3Row(0, 8, 'none'), null);
});

// ---- The table: every way a rest show comes to be on screen x the last peak show's age x the change in flight ----
test('G6 family table: a rest show on screen is always ended by a real drop (ways x ages ' + AGES.join('/') + ' x in flight ' + IN_FLIGHT.join('/') + ')', function (t) {
  const faults: string[] = [], cannot: string[] = [];
  let ran = 0;
  for (let w = 0; w < WAYS.length; w++) for (const age of AGES) for (const x of IN_FLIGHT) {
    const r = m3Row(w, age, x);
    const name = WAYS[w].name + ', age ' + age + ', ' + x;
    if (r && r.indexOf('cannot: ') === 0) { cannot.push(name + ': ' + r.slice(8)); continue; }
    ran++;
    if (r) faults.push(name + ': ' + r);
  }
  assert.equal(ran + cannot.length, WAYS.length * AGES.length * IN_FLIGHT.length);
  t.diagnostic('rows run ' + ran + ', rows that cannot happen ' + cannot.length + ':');
  for (const c of cannot) t.diagnostic('  ' + c);
  assert.ok(ran >= 60, 'rows run: ' + ran + ' (cannot happen: ' + cannot.length + ')');
  assert.deepEqual(faults, [], faults.length + ' of ' + ran + ' rows fail');
});

// ---- The mirror: a peak show that came in under DROP_CUT_BEATS ago is not cut by a drop ----
// Its peak shows come in by their own drop entrance under a cut (on screen from the drop's frame), its rest shows plainly.
function mirrorCast(): Scene[] {
  const m: Moves = { arrive: { drop: own(1, 'cut') } };
  return [show('R1', 'break'), show('P1', 'peak', m), show('R2', 'break'), show('P2', 'peak', m), show('P3', 'peak', m)];
}
const MIRROR_WAYS: Array<{ name: string; bring: (s: Sim) => boolean }> = [
  { name: 'a drop', bring: function (s) { s.bd = true; s.to(20); s.bd = false; s.step({ onDrop: true }); return s.d.cur.role === 'peak'; } },
  { name: 'a return', bring: function (s) { s.bd = false; return s.until(function () { return !!s.d.change && s.d.cur.role === 'peak'; }, 20); } },
  { name: 'a key', bring: function (s) { s.bd = false; s.to(2); s.key(s.d.scenes.filter(function (x) { return x.kind === 'peak'; })[0]); return s.d.cur.role === 'peak'; } },
  { name: 'a lock released', bring: function (s) {
    s.bd = false; s.to(2);
    const p = s.d.scenes.filter(function (x) { return x.kind === 'peak'; })[0];
    s.d.lock(p, false); s.step();
    const ok = s.d.cur.scene === p;
    s.until(function () { return !s.d.change; }, 4);
    s.d.lock(null, false);
    return ok;
  } },
  { name: 'a phrase change (steady kick)', bring: function (s) {
    s.bd = false;
    if (!s.until(function () { return !s.d.change && s.d.cur.role === 'peak'; }, 24)) return false;
    const at = s.d.cur;
    const start = at.startTime;
    while (s.t < start + 195) s.step(undefined, COARSE);
    return s.until(function () { return !!s.d.change && s.d.cur !== at && s.d.cur.role === 'peak'; }, 40);
  } },
];
test('G6 family table, the mirror: a peak show on screen that came in under ' + DROP_CUT_BEATS + ' beats ago is not cut by a drop; at ' + DROP_CUT_BEATS + ' and more it is', function () {
  const faults: string[] = [];
  let ran = 0;
  for (let w = 0; w < MIRROR_WAYS.length; w++) for (const age of AGES) {
    const r = withRandom(200 + w * 7 + age, function (): string | null {
      const d = new Director(mirrorCast(), 0, 9 + w);
      const s = new Sim(d);
      if (!MIRROR_WAYS[w].bring(s)) return 'not built';
      const t0 = s.peakAt;
      const target = t0 + age;
      // on screen (its own entrance under a cut, or its hand-over past half) from where the age is reached
      while (s.b + s.bpm / 3600 < target || shown(d) !== d.cur || d.cur.role !== 'peak') {
        if (s.b + s.bpm / 3600 - t0 >= window(age)[1]) return 'cannot';
        s.step();
      }
      const on = shown(d), c = d.change, pal = d.paletteName();
      const a = s.step({ onDrop: true });
      const ageAt = a.beatPos - t0;
      if (ageAt >= window(age)[1]) return 'cannot'; // on screen only later than that (a lock's change: a beat)
      if (ageAt < window(age)[0]) return 'not built: age ' + ageAt.toFixed(2);
      const cut = !!d.change && d.change !== c && d.change.plan.moment === 'drop' && d.cur !== on;
      if (ageAt < DROP_CUT_BEATS) {
        if (cut) return 'cut ' + ageAt.toFixed(2) + ' beats after it came in';
        if (shown(d) !== on && d.cur !== on) return 'it left the screen';
        if (d.paletteName() === pal) return 'the palette did not change';
      } else if (!cut) return 'not cut ' + ageAt.toFixed(2) + ' beats after it came in';
      return null;
    });
    if (r === 'cannot') continue;
    ran++;
    if (r) faults.push(MIRROR_WAYS[w].name + ', age ' + age + ': ' + r);
  }
  assert.ok(ran >= 24, 'rows run: ' + ran);
  assert.deepEqual(faults, [], faults.length + ' of ' + ran + ' rows fail');
});

// ---- PR 68's gate, its three minors: the drop rule where a key or a change the music takes back is under way ----
/** After the drop's frame: a drop change to a new peak show, seen on that frame (not `notTo`). */
function cutTo(d: Director, notTo: Scene[]): boolean {
  return !!d.change && d.change.plan.moment === 'drop' && d.cur.role === 'peak' && notTo.indexOf(d.cur.scene) < 0 && (!d.prev || d.mix > 0);
}
test('M3 minor 1: a drop on the frame after a key: the rule reads the show on screen (the key\'s show is not seen yet)', function () {
  const r = withRandom(41, function () {
    const d = new Director(cast(), 0, 41);
    const s = new Sim(d);
    s.bd = false;
    s.to(2);                                       // the opening rest show, the kick on (a key's show is a peak show)
    const rest = d.cur.scene;
    const p = d.scenes.filter(function (x) { return x.kind === 'peak'; })[0];
    s.key(p);
    s.step({ onDrop: true });                      // the drop on the very next frame: the rest show is what is seen
    return cutTo(d, [rest, p]);
  });
  assert.equal(r, true);
});
test('M3 minor 2: a key from a young peak show to a rest show, a drop in its first half-beat: the drop cuts (the key cannot be taken back)', function () {
  const r = withRandom(42, function () {
    const d = new Director(cast(), 0, 42);
    const s = new Sim(d);
    peakFirst(s, d.scenes[0]);                     // P1 came in a beat ago; the breakdown
    const g = d.scenes[1];
    s.key(g);                                      // to a rest show
    s.step();
    s.bd = false;
    s.step({ onDrop: true });                      // P1 still most on screen, under 16 beats old
    return cutTo(d, [g, d.scenes[0]]);
  });
  assert.equal(r, true);
});
test('M3 minor 3: a drop that does not cut (a young peak show) turns a return the music has taken back on its own frame', function () {
  const r = withRandom(43, function () {
    const d = new Director(cast(), 0, 43);
    const s = new Sim(d);
    s.bd = false;
    s.until(function () { return !!d.change && d.cur.role === 'peak'; }, 20);
    s.until(function () { return !d.change; }, 8);
    s.bd = true;                                   // the breakdown at once: straight back to the rest show
    s.until(function () { return !!d.change && d.cur.role === 'break' && d.mix >= 0.2; }, 2); // a fifth into its MIX
    const c = d.change, peak = d.prev && d.prev.scene;
    s.bd = false;
    s.step({ onDrop: true });                      // the peak show still most on screen, a few beats old: no cut
    return { same: d.change === c, back: !!d.change && d.change.dir < 0, onScreen: shown(d).scene === peak };
  });
  assert.deepEqual(r, { same: true, back: true, onScreen: true });
});
