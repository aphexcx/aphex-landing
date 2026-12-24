// The "VJ": decides which scene plays, when to switch, and the colors.
// Scenes come in two kinds. Peak scenes are the hype journeys that play
// while the kick is in; break scenes are restful ones for breakdowns.
// When a breakdown is detected the current scene melts into a break scene,
// and the drop cuts to a fresh peak scene. So a scene lasts from one drop
// to the next breakdown, and at least 16 bars: the detector's false alarms
// (a filter dip, a lone hit, a quiet bar) never make a parade of shows. A
// change the music takes back runs backwards, or goes back to the show it
// replaced. If nothing changes for a long time it moves on by itself.
//
// How each change looks is transitions.ts's (the moment, the shows' own moves, the shared set).

import * as THREE from 'three';
import { AudioFrame } from './audio';
import { AT_REST, Colors, Frame, Moment, PALETTES, Scene, updateShared } from './scene';
import { STORY_AT_REST } from './story';
import { at, At, Energy, HAND_OVERS, HandOver, MOMENTS, OWN_DROP_FLASH, Plan, plan, styleOf } from './transitions';

/** With no drop at all, move on after this long; a scene locked from the keys is let go after it too. */
export const MAX_SCENE_SEC = 200;
/** Once a show has fully come in, no change to a different show starts before this many beats (16 bars)... */
export const MIN_SHOW_BEATS = 64;
/** ...except a real drop at this many beats or more into it (4 bars), which cuts to a new peak show on its kick. */
export const DROP_CUT_BEATS = 16;
/** A rest show gives way once the kick has been back this long (2 bars), from the next bar line. */
export const KICK_BACK_BEATS = 8;
/** A show that left at most this many beats before the music changed its mind is gone back to (4 bars). */
export const BACK_BEATS = 16;
/** A change that runs backwards is undone within this many beats. */
export const UNDO_BEATS = 4;
/** A key or a lock during a MIX first takes that MIX to its nearer end within this many beats (no picture jumps). */
export const CLEAR_BEATS = 0.5;

/**
 * The journey distance never wraps. A scene sees it less the whole multiple of this that was behind it
 * as it entered: under 4096 as it enters (precise in the shaders' 32-bit floats) and then without a
 * step for as long as it plays, whatever the periods it moves in.
 */
const TRAVEL_BLOCK = 4096;

/** What a show was brought in for: the kick (peak) or a breakdown (break). */
type Role = 'peak' | 'break';

export interface Slot {
  scene: Scene;
  startTime: number;
  startBeat: number;
  /** The journey distance this scene's travel counts from. */
  travelBase: number;
  frame: Frame;
  role: Role;
  /** The beat it had fully come in (NaN while it comes in). */
  arrived: number;
  /** The beat the change that brought it in began (a show gone back to keeps its own): a real drop cuts a peak show only from DROP_CUT_BEATS on. */
  cameIn: number;
  /** When a key or a lock last took it over in a change under way: its longest time on screen counts from then. */
  keyedAt: number;
  /** Not seen yet (the leaving show's own exit plays first): its clocks start on the frame it is first seen. */
  unseen: boolean;
}

/** A change of show under way: prev (leaving) to cur (arriving). */
interface Change {
  plan: Plan;
  /** Beats into it, on the music's clock. */
  pos: number;
  dir: 1 | -1;
  speed: number;
  /** What the music must want for it to go on: when that is gone a break or a return runs backwards. */
  serves: Role | null;
  /**
   * The leaving show was in the middle of a move when this change began (a drop, a key): it runs that move out
   * from where it was over this change's MIX, keeping its own, moment and beats, so no field jumps on screen.
   */
  carry: { own: boolean; moment: Moment | null; moveBeats: number; exit: number; arrive: number; leaving: boolean } | null;
  /**
   * The beats of the carried move before this change's own parts: the change starts `base` beats in, where the
   * carried show stands. Run all the way back (to 0) it brings that show back to rest at the move's own pace: its
   * exit back to 0, or its entrance on to 1.
   */
  base: number;
  /** The music's beat at the change's pos 0 (its MIX begins at origin + base + plan.out). */
  origin: number;
  /** A key's or a lock's (it began it, or took it over): the music does not turn it, and a key counts on from its target. */
  manual: boolean;
}

/** What the mixer draws this frame (main.ts). */
export interface MixView {
  /** The hand-over's index in transitions.ts's set, and its progress 0..1 (1: only the current show). */
  style: number;
  p: number;
  seed: number;
  /** The MIX's length in beats. */
  beats: number;
  /** Where in its beat the MIX began (0..1): a hand-over that steps on the beat steps on the music's. */
  phase: number;
}

/**
 * Where a change stands after `beats` of the music: it moves at its speed, but through each of its parts (the carried
 * move, OUT, MIX, IN) never faster than that part's own pace or one whole swing of it a beat (a change run back fast
 * would flick a picture over or snap a show's move).
 */
function travel(c: Change, beats: number): number {
  const pl = c.plan;
  const edges = [0, c.base, c.base + pl.out, c.base + pl.out + pl.mix, c.base + pl.out + pl.mix + pl.into];
  const swings = [c.carry ? c.carry.moveBeats : c.base, pl.out, pl.mix, pl.into];
  let pos = c.pos, t = beats;
  for (let i = 0; i < 8 && t > 0; i++) {
    let j = -1;
    for (let q = 0; q < 4 && j < 0; q++) if (c.dir > 0 ? pos >= edges[q] && pos < edges[q + 1] : pos > edges[q] && pos <= edges[q + 1]) j = q;
    const v = j < 0 ? c.speed : Math.min(c.speed, Math.max(1, swings[j]));
    const edge = j < 0 ? (c.dir > 0 ? Infinity : -Infinity) : c.dir > 0 ? edges[j + 1] : edges[j];
    const need = Math.abs(edge - pos) / v;
    if (need >= t) { pos += c.dir * v * t; break; }
    pos = edge;
    t -= need;
  }
  return pos;
}

function makeColors(): Colors {
  return { a: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color() };
}

/** A small seeded random source (mulberry32), so a test can reproduce the choice of hand-overs. */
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

export class Director {
  cur: Slot;
  prev: Slot | null = null;
  /** The change under way (prev to cur), if any. */
  change: Change | null = null;
  private want: Role = 'break';
  /** The beat the music last changed its mind (breakdown or kick). */
  private wantSince = 0;
  /** The show the last change replaced, kept to go back to, and the beat it left. */
  private left: { slot: Slot; at: number } | null = null;
  /** A key's or a lock's change waiting for the MIX under way to reach its nearer end (the change's pos `at`). */
  private next: { moment: Moment; scene: Scene; role: Role; at: number } | null = null;
  private lastBeat = NaN;
  private dBeat = 0;
  private travel = 0; // scene-independent journey distance, in beats (a double: exact for days)
  private now = 0;    // the time of the last update
  private recent: number[] = [];
  private broken = new Set<Scene>();
  private pal = 0;
  private colors = makeColors();
  private target = makeColors();
  private variant = 0;
  private rnd: () => number;
  private lastStyle: { [e in Energy]: HandOver | null } = { hard: null, slow: null, medium: null };
  private at: At = { exit: 0, arrive: 1, p: 1 };
  private mixView: MixView = { style: 0, p: 1, seed: 0, beats: 0, phase: 0 };
  /** How much of the page's drop flash the last drop keeps: its hand-over's share, or OWN_DROP_FLASH under an own entrance; 1 when it changed no show. */
  flash = 1;
  /** A rehearsal (?look=): one kind of change again and again between two shows, in place of the rules. */
  private look: { moment: Moment; force: HandOver | undefined; pair: Scene[]; calloff: boolean; ended: number } | null = null;
  locked: Scene | null = null;
  /** When a lock from the keys lets go (a lock from the URL never does). */
  private lockEnds = Infinity;
  auto = true;

  constructor(public scenes: Scene[], time: number, seed = Math.floor(Math.random() * 4294967296)) {
    this.now = time;
    this.rnd = seeded(seed);
    this.pal = Math.floor(Math.random() * PALETTES.length);
    this.setPalette(this.pal, true);
    // A calm scene first; one that fails to enter is passed over like anywhere else
    let first = this.pick('break');
    while (first && !this.enter(first)) first = this.pick('break');
    this.cur = this.slot(first || scenes[0], time, 0, 'break');
    this.cur.arrived = 0;
    this.recent.push(scenes.indexOf(this.cur.scene));
  }

  /** There is a scene to draw: false when every scene has failed (the page then shows its still logo). */
  get alive(): boolean { return !!this.cur.scene && !this.broken.has(this.cur.scene); }

  /** The current show's share of the picture: 1 when no change is under way, 0 while only the leaving one shows. */
  get mix(): number { return this.change ? this.at.p : 1; }

  /** What the mixer draws this frame. */
  get view(): MixView {
    const v = this.mixView;
    const c = this.change;
    if (!c || !this.prev) { v.style = 0; v.p = 1; v.seed = 0; v.beats = 0; v.phase = 0; return v; }
    v.style = styleOf(c.plan.style);
    v.p = this.at.p;
    v.seed = c.plan.seed;
    v.beats = c.plan.mix;
    const m = c.origin + c.base + c.plan.out;
    v.phase = m - Math.floor(m);
    return v;
  }

  /**
   * Lock a scene (null: back to automatic). A lock from the keys lets go once the scene has played
   * MAX_SCENE_SEC from the lock, like any scene; one from the URL (?scene=, a preview) stays.
   */
  lock(scene: Scene | null, stays: boolean): void {
    this.locked = scene;
    this.lockEnds = scene && !stays ? this.now + MAX_SCENE_SEC : Infinity;
  }

  /** Enter a scene; one that throws is marked broken and never installed. */
  private enter(scene: Scene): boolean {
    if (this.broken.has(scene)) return false;
    try { scene.enter(); return true; } catch (e) {
      this.broken.add(scene);
      if (this.locked === scene) this.locked = null; // a key or ?scene= lock lets go at once
      console.error(e);
      return false;
    }
  }

  private slot(scene: Scene, time: number, beat: number, role: Role): Slot {
    return {
      scene, startTime: time, startBeat: beat, role, arrived: NaN, cameIn: beat, keyedAt: -Infinity, unseen: false,
      travelBase: Math.floor(this.travel / TRAVEL_BLOCK) * TRAVEL_BLOCK,
      frame: Object.assign({ audio: null as unknown as AudioFrame, t: 0, beats: 0, travel: 0, dt: 0, colors: this.colors, variant: this.variant, story: STORY_AT_REST }, AT_REST),
    };
  }

  private setPalette(i: number, instant: boolean): void {
    this.pal = ((i % PALETTES.length) + PALETTES.length) % PALETTES.length;
    const p = PALETTES[this.pal];
    this.target.a.set(p.a); this.target.b.set(p.b); this.target.c.set(p.c);
    if (instant) { this.colors.a.copy(this.target.a); this.colors.b.copy(this.target.b); this.colors.c.copy(this.target.c); }
  }

  nextPalette(): void {
    // Mono comes back often: it is the brand's own look
    if (this.pal !== 0 && Math.random() < 0.3) this.setPalette(0, false);
    else this.setPalette(this.pal + 1 + Math.floor(Math.random() * (PALETTES.length - 1)), false);
  }

  /** A healthy scene of the kind, else any healthy one; the current scene only when no other is healthy. */
  private pick(kind: Role): Scene {
    const cur = this.cur ? this.cur.scene : null; // none yet while constructing
    const prev = this.prev ? this.prev.scene : null;
    const healthy = this.scenes.filter((s) => !this.broken.has(s) && s !== cur && s !== prev);
    const ok = healthy.filter((s) => s.kind === kind || s.kind === 'both');
    // Don't repeat a scene until most of the others of its kind have had a turn
    const avoid = this.recent.slice(-Math.max(1, ok.length - 2));
    let pool = ok.filter((s) => avoid.indexOf(this.scenes.indexOf(s)) < 0);
    if (!pool.length) pool = ok.length ? ok : healthy;
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : cur as Scene;
  }

  /**
   * A rehearsal, for looking at one change on purpose (?look=): on every phrase line, 8 beats or more after the
   * last change ended, a change between the two shows of `pair` (any two when it names fewer). `what` is a
   * moment (the shows' own moves play), a hand-over of the set by name (it alone), or 'calloff' (a breakdown's
   * change called off at 60%). False when `what` is none of these.
   */
  rehearse(what: string, pair: Scene[]): boolean {
    const w = what.toLowerCase();
    const moments: Moment[] = ['drop', 'break', 'return', 'phrase', 'manual'];
    let moment: Moment | null = moments.indexOf(w as Moment) >= 0 ? w as Moment : null;
    let force: HandOver | undefined;
    const calloff = w === 'calloff';
    if (calloff) moment = 'break';
    const i = styleOf(w as HandOver);
    if (!moment && i >= 0) {
      force = w as HandOver;
      const e = HAND_OVERS[i].energy;
      moment = e === 'hard' ? 'drop' : e === 'slow' ? 'break' : e === 'medium' ? 'phrase' : 'return';
    }
    if (!moment) return false;
    this.look = { moment, force, pair: pair.filter((s) => s && this.scenes.indexOf(s) >= 0).slice(0, 2), calloff, ended: -Infinity };
    return true;
  }

  private rehearsal(a: AudioFrame): void {
    const L = this.look!;
    const c = this.change;
    if (c) {
      // a breakdown's change called off at 60%: it runs back as a called-off breakdown does
      if (L.calloff && !this.next && !c.manual && c.dir > 0 && !this.cutOver() && c.pos - c.base >= 0.6 * c.plan.beats) { c.dir = -1; c.speed = Math.max(1, c.pos / UNDO_BEATS); }
      return;
    }
    if (L.ended === -Infinity) {
      // The first show of the pair takes the screen at once: a called-off rehearsal plays its exit every time
      L.ended = a.beatPos;
      const first = L.pair[0];
      if (first && first !== this.cur.scene && this.enter(first)) this.settle(this.slot(first, a.time, a.beatPos, first.kind === 'break' ? 'break' : 'peak'), a);
    }
    if (!a.onPhrase || a.beatPos - L.ended < 8) return;
    const cur = this.cur.scene;
    let to = L.pair.filter((s) => s !== cur && !this.broken.has(s))[0];
    if (!to) to = this.pick(cur.kind === 'break' ? 'peak' : 'break');
    const role: Role = to.kind === 'break' ? 'break' : 'peak';
    this.begin(L.moment, to, role, a, false, L.force);
  }

  /**
   * Manual control (keyboard): never held back by the minimum. A step counts from the show on screen; while a key's
   * or a lock's own change is under way, from the show it goes to (two quick keys step two).
   */
  jump(dir: number | Scene, a: AudioFrame): void {
    const c = this.change;
    const from = this.next ? this.next.scene
      : c && this.prev && c.manual ? (c.dir > 0 ? this.cur : this.prev).scene
      : this.shown().scene;
    const s = typeof dir === 'number'
      ? this.scenes[(this.scenes.indexOf(from) + dir + this.scenes.length) % this.scenes.length]
      : dir;
    this.begin('manual', s, this.want, a);
  }

  /** The slot most on screen now: where a new change starts from. */
  private shown(): Slot {
    return this.prev && this.change && this.at.p < 0.5 && !this.cutOver() ? this.prev : this.cur;
  }

  /**
   * The leaving show is gone from the picture for good: a hand-over that cannot run back (HAND_OVERS' `back`: a cut,
   * a drop's bang) has begun. Such a change is never run back: a key or a lock clears it forward, the music lets it
   * play out, and the show on screen is the arriving one.
   */
  private cutOver(): boolean {
    const c = this.change;
    return !!c && !!this.prev && this.at.p > 0 && !HAND_OVERS[styleOf(c.plan.style)].back;
  }

  /** A change turned on again goes at the music's pace; turned before its MIX, its MIX still begins on the music's beat clock. */
  private forward(c: Change, a: AudioFrame): void {
    c.dir = 1; c.speed = 1;
    if (this.at.p <= 0) c.origin = a.beatPos - c.pos;
  }

  /**
   * Begin a change to `scene` (a new instance of its slot), or back to the show that left (`back`). A scene
   * that fails to enter gives way to a healthy pick; nothing happens when that comes to the show on screen.
   */
  private begin(moment: Moment, scene: Scene, role: Role, a: AudioFrame, back = false, force?: HandOver): void {
    const c = this.change;
    if (c && this.prev && !back) {
      // A change to a show of the change under way turns it, never snaps it: on to the arriving show, or back to
      // the leaving one (as a change the music takes back, within UNDO_BEATS). A hand-over that cannot run back is
      // not, once begun (cutOver: a cut, a drop's bang): the leaving show is gone from the picture (it would come back
      // in one frame), so a new change brings it. A key's or a lock's turn takes the change over: the music no longer
      // turns it, and its show is the key's.
      const turn = scene === this.cur.scene ? 1 : scene === this.prev.scene && !this.cutOver() ? -1 : 0;
      if (turn) {
        const waited = !!this.next;
        this.next = null;
        if (turn > 0) this.forward(c, a);
        else { c.speed = Math.max(c.dir < 0 && !waited ? c.speed : 1, c.pos / UNDO_BEATS); c.dir = -1; }
        if (moment === 'manual') {
          // the show is the key's, as a key's own change makes it: its role, its coming in, its 16 bars and its time
          const t = turn > 0 ? this.cur : this.prev;
          c.serves = null; c.manual = true;
          t.role = role; t.cameIn = a.beatPos; t.keyedAt = a.time;
          t.arrived = NaN; // it comes in anew when the change ends (also a show gone back to: its 16 bars are the key's)
        }
        return;
      }
      if (moment !== 'drop') {
        if (this.next && this.next.scene === scene) return; // already on its way there
        // A key or a lock during a MIX: the MIX first reaches its nearer end, so no picture jumps (one that cannot
        // run back, its end), then it begins
        if (this.at.p > 0 && this.at.p < 1) {
          const lo = c.base + c.plan.out, hi = lo + c.plan.mix, on = this.at.p >= 0.5 || this.cutOver();
          c.dir = on ? 1 : -1;
          c.speed = Math.max(1, (on ? hi - c.pos : c.pos - lo) / CLEAR_BEATS);
          this.next = { moment, scene, role, at: on ? hi : lo };
          return;
        }
      }
    } else if (!c && scene === this.cur.scene) return; // on screen already
    this.next = null;
    const from = this.shown();
    // A show in the middle of a move (its frame not at rest) runs it out in the new change: no new exit for it. The
    // move's direction is its own: an entrance under way (arrive under 1) runs back to 0, an exit on to 1
    const f0 = from.frame;
    const mid = !!c && (f0.own || f0.exit > 0 || f0.arrive < 1);
    const leaving = !(f0.arrive < 1);
    const carry = mid ? { own: f0.own, moment: f0.moment, moveBeats: f0.moveBeats, exit: f0.exit, arrive: f0.arrive, leaving } : null;
    const base = carry ? (leaving ? f0.exit : 1 - f0.arrive) * f0.moveBeats : 0;
    let to: Slot;
    if (back && this.left) {
      to = this.left.slot;
      this.left = null;
    } else {
      // Never a broken scene, by any path: one that fails to enter gives way to a healthy pick (at most once
      // per scene: with none left the show on screen simply stays)
      let ok = false;
      for (let i = 0; i <= this.scenes.length && scene && scene !== from.scene; i++) {
        if (this.enter(scene)) { ok = true; break; }
        scene = this.pick(role);
      }
      if (!ok) return; // nothing can come in: the show on screen stays (a change under way goes on)
      to = this.slot(scene, a.time, a.beatPos, role);
      this.recent.push(this.scenes.indexOf(scene));
      while (this.recent.length > this.scenes.length) this.recent.shift();
      this.nextPalette();
    }
    const energy = MOMENTS[moment].energy;
    const pl = plan(moment, from.scene, to.scene, this.rnd, this.lastStyle[energy], force, mid);
    if (pl.style !== 'cut' && pl.style !== 'fade' && pl.style !== 'add') this.lastStyle[energy] = pl.style;
    this.prev = from;
    this.cur = to;
    if (!back) to.arrived = NaN; // a show gone back to keeps its 16 bars from when it first came in
    to.role = role;
    // A phrase change runs from the bar line it starts on (this frame's advance brings it to the beat clock)
    const pos = (MOMENTS[moment].bars ? a.beatPos - Math.floor(a.beatPos) - this.dBeat : 0) + base;
    this.change = { plan: pl, pos, dir: 1, speed: 1, serves: moment === 'break' || moment === 'return' ? role : null, carry, base, origin: a.beatPos - pos, manual: moment === 'manual' };
    // Where it stands from now on: a second change in this same frame starts from the show this one shows
    at(pl, pos - base, this.at);
    // A drop's hand-over or an own entrance brings its own bang (and must be seen): the page's flash keeps its share
    if (moment === 'drop') this.flash = pl.inOwn ? OWN_DROP_FLASH : HAND_OVERS[styleOf(pl.style)].flash;
    // A new show that will not be seen until the leaving one's own exit is over starts its clocks then
    if (!back) to.unseen = pl.out > 0;
  }

  /** `s` takes the whole screen at once, with no change. */
  private settle(s: Slot, a: AudioFrame): void {
    this.cur = s;
    this.prev = null;
    this.change = null;
    Object.assign(s.frame, AT_REST);
    if (!(s.arrived === s.arrived)) s.arrived = a.beatPos;
  }

  /** A healthy show of the role takes the screen at once (the one on it broke). */
  private replace(a: AudioFrame): void {
    let s = this.pick(this.cur.role);
    let ok = false;
    for (let i = 0; i <= this.scenes.length && s && s !== this.cur.scene; i++) {
      if (this.enter(s)) { ok = true; break; }
      s = this.pick(this.cur.role);
    }
    if (!ok) { this.prev = null; this.change = null; return; }
    const slot = this.slot(s, a.time, a.beatPos, this.cur.role);
    this.recent.push(this.scenes.indexOf(s));
    while (this.recent.length > this.scenes.length) this.recent.shift();
    this.nextPalette();
    this.settle(slot, a);
  }

  markBroken(s: Scene, a: AudioFrame): void {
    this.broken.add(s);
    if (this.locked === s) this.locked = null;
    if (this.left && this.left.slot.scene === s) this.left = null;
    if (this.next && this.next.scene === s) this.next = null; // a key's or a lock's change waiting to bring it in
    if (this.prev && this.prev.scene === s) this.settle(this.cur, a);
    if (this.cur.scene === s) {
      // The show that was leaving takes the screen back at once; with none, a healthy pick does
      if (this.prev && !this.broken.has(this.prev.scene)) this.settle(this.prev, a);
      else this.replace(a);
    }
  }

  /**
   * After the scenes of a frame are drawn: a scene with a shader program that would not compile or link
   * draws black without throwing, so it is marked broken like one that threw (the one at fault, in a
   * crossfade). `runs` says whether a material's program runs. The number of scenes marked.
   */
  checkPrograms(a: AudioFrame, runs: (m: THREE.Material) => boolean): number {
    let n = 0;
    const slots = [this.cur, this.prev];
    for (const slot of slots) {
      if (!slot || !slot.scene || this.broken.has(slot.scene) || !slot.scene.scene) continue;
      let ok = true;
      slot.scene.scene.traverse(function (o) {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(m) ? m : m ? [m] : []).forEach(function (mat) { if (!runs(mat)) ok = false; });
      });
      if (!ok) { console.error('scene shader did not compile', slot.scene.name); this.markBroken(slot.scene, a); n++; }
    }
    return n;
  }

  update(a: AudioFrame): void {
    this.now = a.time;
    // The music's clock, as it moved this frame. A jump of it (a drop's snap to its downbeat) moves no change
    // further than twice the frame's own beats.
    const db = a.beatPos - this.lastBeat;
    const nominal = Math.max(0, a.dt) * Math.max(0, a.bpm) / 60;
    this.dBeat = db === db && db > 0 ? Math.min(db, 2 * nominal) : 0;
    // A drop is the change that must be on its own frame: when its snap to the downbeat took the clock back, the
    // frame's own beats move it
    if (a.onDrop && this.dBeat === 0) this.dBeat = nominal;
    this.lastBeat = a.beatPos;
    if (a.onDrop) this.flash = 1; // a drop flashes in full unless its hand-over brings its own (also when locked)
    // Journey distance: full speed with the kick, a slow drift in breakdowns
    this.travel += a.dt * (a.bpm / 60) * Math.min(1, 0.12 + 0.9 * a.intensity);
    if (a.onPhrase) this.variant++;
    const want: Role = a.breakdown ? 'break' : 'peak';
    if (want !== this.want) { this.want = want; this.wantSince = a.beatPos; }
    if (this.locked && this.broken.has(this.locked)) this.locked = null; // a key or ?scene= lock on a broken scene lets go
    if (this.locked && a.time >= this.lockEnds) this.lock(null, false); // a key lock has had its time
    if (this.look) {
      this.rehearsal(a);
    } else if (this.locked) {
      // a lock on the arriving show of a change it does not own yet takes it over (begin() turns it on, as a key's)
      if (this.cur.scene !== this.locked || (this.change && (this.change.dir < 0 || !this.change.manual)) || this.next) this.begin('manual', this.locked, this.want, a);
    } else if (this.auto) {
      this.direct(a);
    }
    this.advance(a);
    // A show seen for the first time (the leaving one's own exit is over) starts its clocks on this frame
    if (this.cur.unseen && (!this.prev || this.mix > 0)) {
      this.cur.unseen = false;
      this.cur.startTime = a.time;
      this.cur.startBeat = a.beatPos;
    }
    // Palette glide (~1 beat)
    const k = 1 - Math.exp(-a.dt * 3);
    this.colors.a.lerp(this.target.a, k);
    this.colors.b.lerp(this.target.b, k);
    this.colors.c.lerp(this.target.c, k);

    this.fill(this.cur, a, 'in');
    if (this.prev) this.fill(this.prev, a, 'out');
  }

  /** The rules of when the show changes (bead al-toh's I1 to I6), one frame's worth. */
  private direct(a: AudioFrame): void {
    const c = this.change;
    const beat = a.beatPos;
    // A real drop: a new peak show on its kick. The show on screen decides: a rest show (however it came in) is
    // always ended by it, and so is one that a change the music cannot take back (a key's, a lock's) is bringing
    // in; a peak show only from DROP_CUT_BEATS after its own coming in
    if (a.onDrop) {
      const on = this.shown();
      const to = this.next ? this.next.role : c && this.prev && !c.serves ? (c.dir > 0 ? this.cur : this.prev).role : on.role;
      if (on.role === 'break' || to === 'break' || beat - on.cameIn >= DROP_CUT_BEATS) {
        this.begin('drop', this.pick('peak'), 'peak', a);
        return;
      }
      this.nextPalette(); // the show stays, the palette changes; a change the music has taken back turns on this frame
    }
    if (this.next) return; // a key's or a lock's change is waiting for the MIX under way to clear
    // A breakdown's change or a return the music has taken back runs backwards (one that cannot run back plays out),
    // and on again if it comes back
    if (c && c.serves) {
      if (this.want !== c.serves && c.dir > 0 && !this.cutOver()) { c.dir = -1; c.speed = Math.max(1, c.pos / UNDO_BEATS); }
      else if (this.want === c.serves && c.dir < 0) this.forward(c, a);
      return;
    }
    if (c) return; // a drop's, a phrase's or a key's change plays out
    const cur = this.cur;
    if (this.want === cur.role) {
      // Nothing has changed for a long time (long mix, ambient, no mic)
      if (a.onPhrase && a.time - Math.max(cur.startTime, cur.keyedAt) > MAX_SCENE_SEC) this.begin('phrase', this.pick(cur.role), cur.role, a);
      return;
    }
    // The music wants the other kind of show. Going back is to the show that left just before the music
    // changed its mind: the same instance, carrying on where it would have been.
    const l = this.left;
    const back = !!l && l.slot.role === this.want && this.wantSince - l.at <= BACK_BEATS && !this.broken.has(l.slot.scene);
    if (this.want === 'peak') {
      // The kick back on a rest show: once it has been steady two bars, from a bar line
      if (beat - this.wantSince >= KICK_BACK_BEATS && a.onBar) this.begin('return', back ? l!.slot.scene : this.pick('peak'), 'peak', a, back);
      return;
    }
    // A breakdown right after the show on screen came in (a drop it takes back): straight back to the rest show
    if (back && cur.arrived >= l!.at) { this.begin('return', l!.slot.scene, 'break', a, true); return; }
    // Otherwise the show stays its 16 bars (its own breakdown look), then the slow change
    if (beat - cur.arrived >= MIN_SHOW_BEATS) this.begin('break', back ? l!.slot.scene : this.pick('break'), 'break', a, back);
  }

  /**
   * Moves the change on by this frame's beats; it ends when done, or when it has run all the way back. A key's or a
   * lock's change waiting for the MIX begins on the frame the MIX reaches its end, from the show then on screen.
   */
  private advance(a: AudioFrame): void {
    const c = this.change;
    const n = this.next;
    let cleared = !c || !this.prev;
    if (!c || !this.prev) { this.change = null; this.prev = null; }
    else {
      c.pos = travel(c, this.dBeat);
      if (n && (c.dir > 0 ? c.pos >= n.at : c.pos <= n.at)) { c.pos = n.at; cleared = true; }
      if (c.dir > 0 && c.pos >= c.base + c.plan.beats) {
        // Done: the leaving show is kept, to go back to
        this.left = { slot: this.prev, at: this.lastBeat };
        if (!(this.cur.arrived === this.cur.arrived)) this.cur.arrived = this.lastBeat;
        this.prev = null;
        this.change = null;
      } else if (c.dir < 0 && c.pos <= 0) {
        // Run all the way back: the show that was coming in is the one kept
        this.left = { slot: this.cur, at: this.lastBeat };
        this.cur = this.prev;
        if (!(this.cur.arrived === this.cur.arrived)) this.cur.arrived = this.lastBeat;
        this.prev = null;
        this.change = null;
      }
    }
    if (this.change) at(this.change.plan, this.change.pos - this.change.base, this.at);
    if (n && cleared) {
      this.next = null;
      if (this.change) {
        // at the MIX's end the picture is exactly the one show (the parts' lengths are not exact in floats)
        const e = this.change.dir > 0 ? 1 : 0, pl = this.change.plan;
        this.at.p = e;
        if (!pl.outOwn) this.at.exit = e;
        if (!pl.inOwn) this.at.arrive = e;
        this.fill(this.cur, a, 'in');
        if (this.prev) this.fill(this.prev, a, 'out');
      }
      this.begin(n.moment, n.scene, n.role, a);
    } else if (!this.change && this.look && c) this.look.ended = this.lastBeat;
  }

  private fill(s: Slot, a: AudioFrame, side: 'in' | 'out'): void {
    const f = s.frame;
    f.audio = a;
    f.t = a.time - s.startTime;
    f.beats = a.beatPos - s.startBeat;
    f.travel = this.travel - s.travelBase;
    f.dt = a.dt;
    f.variant = this.variant;
    const c = this.change;
    if (!c) { Object.assign(f, AT_REST); return; }
    const pl = c.plan;
    f.moment = pl.moment;
    if (side === 'in') {
      f.exit = 0; f.arrive = this.at.arrive; f.own = pl.inOwn; f.moveBeats = pl.inOwn ? pl.into : pl.mix;
    } else if (c.carry) {
      // An interrupted move runs out from where it was, at this change's pace (its MIX), keeping its fields; the
      // change run back before where it was, the move goes back to rest at its own pace
      const k = c.carry, q = this.at.exit, u = c.base > 0 ? Math.min(1, Math.max(0, c.pos / c.base)) : 1;
      f.moment = k.moment; f.own = k.own; f.moveBeats = k.moveBeats;
      if (k.leaving) { f.exit = c.pos < c.base ? k.exit * u : k.exit + (1 - k.exit) * q; f.arrive = 1; }
      else { f.exit = 0; f.arrive = c.pos < c.base ? 1 - (1 - k.arrive) * u : k.arrive * (1 - q); }
    } else {
      f.exit = this.at.exit; f.arrive = 1; f.own = pl.outOwn; f.moveBeats = pl.outOwn ? pl.out : pl.mix;
    }
  }

  /** Which shows are seen this frame: the arriving one once its MIX begins, the leaving one until it ends. */
  seen(): { cur: boolean; prev: boolean } {
    return { cur: !this.prev || this.mix > 0, prev: !!this.prev && this.mix < 1 };
  }

  /**
   * Updates and draws the shows seen this frame, and only those (a show nobody sees is not worked out: a kit
   * scene runs its passes in update()). `render` draws a slot into its target. A show that throws is marked
   * broken. Returns the slots drawn: pass it to complete() once the frame's checks are done.
   */
  drawSeen(a: AudioFrame, render: (s: Slot, which: 'cur' | 'prev') => void): { cur: Slot | null; prev: Slot | null; faults: number } {
    const sn = this.seen();
    const cur = this.cur, prev = this.prev;
    const drew: { cur: Slot | null; prev: Slot | null; faults: number } = { cur: null, prev: null, faults: 0 };
    if (sn.cur) {
      try { updateShared(cur.frame); cur.scene.update(cur.frame); render(cur, 'cur'); drew.cur = cur; } catch (e) {
        console.error('scene error', cur.scene.name, e);
        drew.faults++;
        this.markBroken(cur.scene, a);
        return drew;
      }
    }
    if (sn.prev && prev) {
      try { updateShared(prev.frame); prev.scene.update(prev.frame); render(prev, 'prev'); drew.prev = prev; } catch (e) {
        console.error('scene error', prev.scene.name, e);
        drew.faults++;
        this.markBroken(prev.scene, a);
      }
      if (drew.cur) updateShared(cur.frame); // the shared uniforms are the current show's again
    }
    return drew;
  }

  /** Every show seen now (after any that broke this frame) was drawn this frame: the picture can be shown. */
  complete(drew: { cur: Slot | null; prev: Slot | null }): boolean {
    const sn = this.seen();
    return (!sn.cur || drew.cur === this.cur) && (!sn.prev || (!!this.prev && drew.prev === this.prev));
  }

  paletteName(): string { return PALETTES[this.pal].name; }
}
