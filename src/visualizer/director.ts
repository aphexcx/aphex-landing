// The "VJ": which show plays, when it hands over to the next one, and the colors.
//
// One show tells one track's story, in chapters that follow the music (story.ts): a breakdown and a drop change the
// chapter, never the show. A show hands over
//   - from the decks, when the lead passes to another track (handOver);
//   - from the microphone, when its story is told: 32 bars of the peak after a drop and the outro, or five minutes
//     with no breakdown (StoryClock.over);
//   - by a key or a lock, always and at once.
// A show that has no story of its own gets the page's plain one (plain.ts).
//
// How a change looks is transitions.ts's (the moment, the shows' own moves, the shared set).

import * as THREE from 'three';
import { AudioFrame } from './audio';
import { AS_IT_IS, blendLook, paceOf, PlainLook, PlainStory } from './plain';
import { AT_REST, Colors, Frame, Moment, PALETTES, Scene, updateShared } from './scene';
import { MAX_SCENE_SEC, StoryClock } from './story';
import { Lead } from './story/decks';
import { storyAt } from './story/map';
import { at, At, Energy, HAND_OVERS, HandOver, MOMENTS, OVER_DROP_FLASH, OWN_DROP_FLASH, pickHandOver, Plan, plan, styleOf } from './transitions';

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

export interface Slot {
  scene: Scene;
  startTime: number;
  startBeat: number;
  /** The journey distance this scene's travel counts from. */
  travelBase: number;
  frame: Frame;
  /** Its story, from the first frame it is seen. */
  clock: StoryClock;
  /** What the page makes of that story while the show has none of its own. */
  plain: PlainStory;
  /** Not seen yet (the leaving show's own exit plays first, or its share is still 0): its clocks start on the frame it is first seen. */
  unseen: boolean;
}

/** A change of show under way: prev (leaving) to cur (arriving). */
interface Change {
  plan: Plan;
  /** Beats into it, on the music's clock. */
  pos: number;
  dir: 1 | -1;
  speed: number;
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
  /** A key's or a lock's (it began it, or took it over): a key counts on from its target. */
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
  /** No show leaves: the hand-over plays over the show's own picture (a drop's effect). */
  over: boolean;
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

/** A show's name as the URL and the pairing of tracks write it: lower case, no spaces. */
export function nameKey(name: string): string { return name.toLowerCase().replace(/\s/g, ''); }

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
  /** A key's or a lock's change waiting for the MIX under way to reach its nearer end (the change's pos `at`). */
  private next: { moment: Moment; scene: Scene; at: number } | null = null;
  private lastBeat = NaN;
  private dBeat = 0;
  private travel = 0; // scene-independent journey distance, in beats (a double: exact for days)
  private now = 0;    // the time of the last update
  private frames = 0; // the updates so far: Frame.frame
  /** The shows that have had a turn, the one longest ago first. */
  private recent: Scene[] = [];
  /** The shared effect the last drop plays over the show, while it plays. */
  private bang: { style: number; seed: number; beats: number; p: number } | null = null;
  /** The scenes that will not play any more, each with why (as the opening page says it, warmup.ts). */
  readonly broken = new Map<Scene, string>();
  private pal = 0;
  private colors = makeColors();
  private target = makeColors();
  private variant = 0;
  private rnd: () => number;
  private lastStyle: { [e in Energy]: HandOver | null } = { hard: null, slow: null, medium: null };
  private at: At = { exit: 0, arrive: 1, p: 1 };
  private mixView: MixView = { style: 0, p: 1, seed: 0, beats: 0, phase: 0, over: false };
  /** What the page's own passes do over the picture this frame (plain.ts). */
  page: PlainLook = Object.assign({}, AS_IT_IS);
  /** What those passes hear: the levels as the shows on screen hear them, each by its share of the picture. */
  readonly heard = { beat: 0, intensity: 0 };
  /** How much of the page's drop flash the last drop keeps: its effect's share, or none when the show draws its own bang. */
  flash = 1;
  /** A rehearsal (?look=): one kind of change again and again between two shows, in place of the rules. */
  private look: { moment: Moment; force: HandOver | undefined; pair: Scene[]; calloff: boolean; ended: number } | null = null;
  locked: Scene | null = null;
  /** The show on screen was picked with a key, or a lock, since the last hand-over. */
  keyed = false;
  /** The show is on: false while the page makes its scenes ready for the first time (main.ts). The first story begins with it. */
  open = true;
  /** When a lock from the keys lets go (a lock from the URL never does). */
  private lockEnds = Infinity;

  constructor(public scenes: Scene[], time: number, seed = Math.floor(Math.random() * 4294967296)) {
    this.now = time;
    this.rnd = seeded(seed);
    this.pal = Math.floor(Math.random() * PALETTES.length);
    this.setPalette(this.pal, true);
    // One that fails to enter is passed over like anywhere else
    let first = this.pick();
    while (first && !this.enter(first)) first = this.pick();
    this.cur = this.slot(first || scenes[0], time, 0);
    this.shownNow(this.cur.scene);
  }

  /** There is a scene to draw: false when every scene has failed (the page then shows its still logo). */
  get alive(): boolean { return !!this.cur.scene && !this.broken.has(this.cur.scene); }

  /** The current show's share of the picture: 1 when no change is under way, 0 while only the leaving one shows. */
  get mix(): number { return this.change ? this.at.p : 1; }

  /** How much of the page's colour split the shows on screen take, each by its share of the picture (Scene.split, as they last set it). */
  get split(): number {
    const of = function (s: Scene): number { return s.split === undefined ? 1 : s.split; };
    const to = of(this.cur.scene);
    return this.prev ? of(this.prev.scene) + (to - of(this.prev.scene)) * this.mix : to;
  }

  /** A hand-over of the decks brings its scene in: no lock and no rehearsal holds the screen. */
  get follows(): boolean { return this.open && !this.locked && !this.look; }

  /** The scene of this name (as the URL writes it, spaces and capitals do not matter), unless it is broken. */
  named(name: string): Scene | undefined { return this.scenes.filter((s) => nameKey(s.name) === nameKey(name) && !this.broken.has(s))[0]; }

  /** What the mixer draws this frame. */
  get view(): MixView {
    const v = this.mixView;
    const c = this.change;
    v.over = false;
    if (!c || !this.prev) {
      const b = this.bang;
      v.style = b ? b.style : 0; v.p = b ? b.p : 1; v.seed = b ? b.seed : 0; v.beats = b ? b.beats : 0; v.phase = 0; v.over = !!b;
      return v;
    }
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
      this.broken.set(scene, 'it would not run');
      if (this.locked === scene) this.locked = null; // a key or ?scene= lock lets go at once
      console.error(e);
      return false;
    }
  }

  private slot(scene: Scene, time: number, beat: number): Slot {
    const clock = new StoryClock();
    return {
      scene, startTime: time, startBeat: beat, unseen: true, clock, plain: new PlainStory(),
      travelBase: Math.floor(this.travel / TRAVEL_BLOCK) * TRAVEL_BLOCK,
      frame: Object.assign({ audio: null as unknown as AudioFrame, t: 0, beats: 0, travel: 0, dt: 0, colors: this.colors, variant: this.variant, story: clock.story }, AT_REST),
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

  private shownNow(s: Scene): void { this.recent = this.recent.filter(function (x) { return x !== s; }); this.recent.push(s); }

  /**
   * The healthy scene shown longest ago (any of those not shown yet, first); the current one only when no other is healthy.
   * Never one that is bound to its track (Scene.bound), but where there would be no picture without it.
   */
  private pick(): Scene {
    const cur = this.cur ? this.cur.scene : null; // none yet while constructing
    const prev = this.prev ? this.prev.scene : null;
    const others = this.scenes.filter((s) => !this.broken.has(s) && s !== cur && s !== prev), healthy = others.filter(function (s) { return !s.bound; });
    if (!healthy.length) return cur && !this.broken.has(cur) ? cur : others[0] || cur as Scene;
    const fresh = healthy.filter((s) => this.recent.indexOf(s) < 0);
    if (fresh.length) return fresh[Math.floor(Math.random() * fresh.length)];
    return this.recent.filter(function (s) { return healthy.indexOf(s) >= 0; })[0];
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
      if (first && first !== this.cur.scene && this.enter(first)) { this.settle(this.slot(first, a.time, a.beatPos)); this.shownNow(first); }
    }
    if (!a.onPhrase || a.beatPos - L.ended < 8) return;
    const cur = this.cur.scene;
    let to = L.pair.filter((s) => s !== cur && !this.broken.has(s))[0];
    if (!to) to = this.pick();
    this.begin(L.moment, to, a, L.force);
  }

  /**
   * The lead has passed to another track (the decks): its show comes in, the old one plays its exit. The show is the
   * one named (as the URL writes it, spaces and capitals do not matter), or with null, or a name no healthy show has,
   * the one shown longest ago (pick). `drop`: it comes in on its own track's drop, within one beat.
   * The name of the show that is leaving calls the change off: it runs back. A lock from the keys and a rehearsal win
   * over the decks. False when no other show could come in.
   */
  handOver(sceneName: string | null, a: AudioFrame, drop = false): boolean {
    if (this.locked || this.look) return false;
    const named = sceneName === null ? undefined : this.named(sceneName);
    if (!this.open) { // nobody has seen a show yet (the decks are found while the scenes are made ready): it opens with the track's
      // A track without one keeps the one that is there, unless that is bound to the track before
      const any = (): Scene => this.cur.scene.bound ? this.pick() : this.cur.scene;
      let to = named || any();
      while (to !== this.cur.scene && !this.enter(to)) to = any();
      if (to !== this.cur.scene) { this.settle(this.slot(to, a.time, a.beatPos)); this.shownNow(to); }
      return true;
    }
    this.keyed = false;
    return this.begin(drop ? 'drop' : 'phrase', named || this.pick(), a);
  }

  /**
   * Manual control (keyboard): always wins. A step counts from the show on screen; while a key's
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
    this.begin('manual', s, a);
  }

  /** The slot most on screen now: where a new change starts from, and whose the line's accent is (accent.ts, Shares). */
  shown(): Slot {
    return this.prev && this.change && this.at.p < 0.5 && !this.cutOver() ? this.prev : this.cur;
  }

  /**
   * The leaving show is gone from the picture for good: a hand-over that cannot run back (HAND_OVERS' `back`: a cut,
   * a drop's bang) has begun. Such a change is never run back: a key or a lock clears it forward, and the show on
   * screen is the arriving one.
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
   * Begin a change to `scene` (a new instance of its slot). A scene that fails to enter gives way to a healthy pick;
   * nothing happens when that comes to the show on screen. True when a show is on its way.
   */
  private begin(moment: Moment, scene: Scene, a: AudioFrame, force?: HandOver): boolean {
    if (moment === 'manual') this.keyed = true;
    const c = this.change;
    if (c && this.prev) {
      // A change to a show of the change under way turns it, never snaps it: on to the arriving show, or back to
      // the leaving one (within UNDO_BEATS). A hand-over that cannot run back is
      // not, once begun (cutOver: a cut, a drop's bang): the leaving show is gone from the picture (it would come back
      // in one frame), so a new change brings it. A key's or a lock's turn takes the change over: its show is the
      // key's, with its time anew.
      const turn = scene === this.cur.scene ? 1 : scene === this.prev.scene && !this.cutOver() ? -1 : 0;
      if (turn) {
        const waited = !!this.next;
        this.next = null;
        if (turn > 0) this.forward(c, a);
        else { c.speed = Math.max(c.dir < 0 && !waited ? c.speed : 1, c.pos / UNDO_BEATS); c.dir = -1; }
        if (moment === 'manual') {
          c.manual = true;
          (turn > 0 ? this.cur : this.prev).clock.stay(a);
        }
        return true;
      }
      if (this.next && this.next.scene === scene) return true; // already on its way there
      // A change during a MIX: the MIX first reaches its nearer end, so no picture jumps (one that cannot run back,
      // its end), then it begins
      if (this.at.p > 0 && this.at.p < 1) {
        const lo = c.base + c.plan.out, hi = lo + c.plan.mix, on = this.at.p >= 0.5 || this.cutOver();
        c.dir = on ? 1 : -1;
        c.speed = Math.max(1, (on ? hi - c.pos : c.pos - lo) / CLEAR_BEATS);
        this.next = { moment, scene, at: on ? hi : lo };
        return true;
      }
    } else if (!c && scene === this.cur.scene) return false; // on screen already
    this.next = null;
    const from = this.shown();
    // A show in the middle of a move (its frame not at rest) runs it out in the new change: no new exit for it. The
    // move's direction is its own: an entrance under way (arrive under 1) runs back to 0, an exit on to 1
    const f0 = from.frame;
    const mid = !!c && (f0.own || f0.exit > 0 || f0.arrive < 1);
    const leaving = !(f0.arrive < 1);
    const carry = mid ? { own: f0.own, moment: f0.moment, moveBeats: f0.moveBeats, exit: f0.exit, arrive: f0.arrive, leaving } : null;
    const base = carry ? (leaving ? f0.exit : 1 - f0.arrive) * f0.moveBeats : 0;
    // Never a broken scene, by any path: one that fails to enter gives way to a healthy pick (at most once
    // per scene: with none left the show on screen simply stays)
    let ok = false;
    for (let i = 0; i <= this.scenes.length && scene && scene !== from.scene; i++) {
      if (this.enter(scene)) { ok = true; break; }
      scene = this.pick();
    }
    if (!ok) return false; // nothing can come in: the show on screen stays (a change under way goes on)
    const to = this.slot(scene, a.time, a.beatPos);
    this.shownNow(scene);
    this.nextPalette();
    const energy = MOMENTS[moment].energy;
    const pl = plan(moment, from.scene, to.scene, this.rnd, this.lastStyle[energy], force, mid);
    if (pl.style !== 'cut' && pl.style !== 'fade' && pl.style !== 'add') this.lastStyle[energy] = pl.style;
    this.prev = from;
    this.cur = to;
    this.bang = null;
    // A phrase change that begins on a bar line runs from that line (this frame's advance brings it to the beat clock)
    const late = a.beatPos - Math.floor(a.beatPos);
    const pos = (MOMENTS[moment].bars && late <= 2 * this.dBeat ? late - this.dBeat : 0) + base;
    this.change = { plan: pl, pos, dir: 1, speed: 1, carry, base, origin: a.beatPos - pos, manual: moment === 'manual' };
    // Where it stands from now on: a second change in this same frame starts from the show this one shows
    at(pl, pos - base, this.at);
    // A rehearsed drop's hand-over or own entrance brings its own bang (and must be seen): the page's flash keeps its share
    if (moment === 'drop') this.flash = pl.inOwn ? OWN_DROP_FLASH : HAND_OVERS[styleOf(pl.style)].flash;
    return true;
  }

  /** `s` takes the whole screen at once, with no change. */
  private settle(s: Slot): void {
    this.cur = s;
    this.prev = null;
    this.change = null;
    Object.assign(s.frame, AT_REST);
  }

  /** A healthy show takes the screen at once (the one on it broke). */
  private replace(a: AudioFrame): void {
    let s = this.pick();
    let ok = false;
    for (let i = 0; i <= this.scenes.length && s && s !== this.cur.scene; i++) {
      if (this.enter(s)) { ok = true; break; }
      s = this.pick();
    }
    if (!ok) { this.prev = null; this.change = null; return; }
    const slot = this.slot(s, a.time, a.beatPos);
    this.shownNow(s);
    this.nextPalette();
    this.settle(slot);
    this.fill(slot, a, 'in'); // whole at once: this frame may still draw with it (the warm-up's round goes on)
  }

  markBroken(s: Scene, a: AudioFrame, why = 'it would not run'): void {
    if (!this.broken.has(s)) this.broken.set(s, why);
    if (this.locked === s) this.locked = null;
    if (this.next && this.next.scene === s && this.next.moment === 'manual') this.next = null; // a key's or a lock's change waiting to bring it in (the decks' goes on: begin() finds another)
    if (this.prev && this.prev.scene === s) this.settle(this.cur);
    if (this.cur.scene === s) {
      // The show that was leaving takes the screen back at once; with none, a healthy pick does (and when it was bound to its
      // track, and that is over: a key has not taken it away from it)
      if (this.prev && !this.broken.has(this.prev.scene) && (this.keyed || !this.prev.scene.bound)) this.settle(this.prev);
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

  /** One frame of the show. `lead` is the deck that leads: its track tells the story; null: the microphone does. */
  update(a: AudioFrame, lead: Lead | null = null): void {
    this.now = a.time;
    this.frames++;
    if (!this.cur.scene) return; // no scene could be built at all: the page shows its still logo
    if (!this.open) { // nobody sees a show yet: a scene locked from the URL is there from the start, and no story begins
      const s = this.locked;
      if (s && s !== this.cur.scene && this.enter(s)) { this.settle(this.slot(s, a.time, a.beatPos)); this.shownNow(s); }
      this.fill(this.cur, a, 'in');
      return;
    }
    // The music's clock, as it moved this frame. A jump of it (a drop's snap to its downbeat) moves no change
    // further than twice the frame's own beats.
    const db = a.beatPos - this.lastBeat;
    const nominal = Math.max(0, a.dt) * Math.max(0, a.bpm) / 60;
    this.dBeat = db === db && db > 0 ? Math.min(db, 2 * nominal) : 0;
    // A drop is the change that must be on its own frame: when its snap to the downbeat took the clock back, the
    // frame's own beats move it
    if (a.onDrop && this.dBeat === 0) this.dBeat = nominal;
    this.lastBeat = a.beatPos;
    // A drop flashes in full unless its effect, or the show, brings its own bang; one that brings the show in (handOver,
    // just before this) has its share already
    if (a.onDrop && !(this.change && this.change.plan.moment === 'drop')) this.flash = 1;
    const travelled = nominal * paceOf(a.intensity); // the journey
    this.travel += travelled;
    if (a.onPhrase) this.variant++;
    // The show on screen hears its story go on; one that is leaving runs its last chapter out
    const told = this.cur;
    const says = lead ? storyAt(lead.map, lead.analysis, lead.positionMs) : null;
    if (!told.unseen) told.clock.update(a, says);
    if (this.prev) this.prev.clock.coast(this.dBeat);
    if (this.locked && this.broken.has(this.locked)) this.locked = null; // a key or ?scene= lock on a broken scene lets go
    if (this.locked && a.time >= this.lockEnds) this.lock(null, false); // a key lock has had its time
    if (this.look) {
      this.rehearsal(a);
    } else if (this.locked) {
      // a lock on the arriving show of a change it does not own yet takes it over (begin() turns it on, as a key's)
      if (this.cur.scene !== this.locked || (this.change && (this.change.dir < 0 || !this.change.manual)) || this.next) this.begin('manual', this.locked, a);
    }
    // The story is told (from the microphone: nothing else says when the track ends): the next show, or, for a show
    // that stays (locked, rehearsed, the only one), its story again from the start
    if (told.clock.over && told === this.cur && !this.change && !this.handOver(null, a)) told.clock.again(a);
    this.advance(a);
    // A show seen for the first time (the leaving one's own exit is over) starts its clocks on this frame
    if (this.cur.unseen && (!this.prev || this.mix > 0)) {
      this.cur.unseen = false;
      this.cur.startTime = a.time;
      this.cur.startBeat = a.beatPos;
    }
    if (!this.cur.unseen && !this.cur.clock.begun) this.cur.clock.update(a, says); // its first frame
    this.drop(nominal);
    // Palette glide (~1 beat)
    const k = 1 - Math.exp(-a.dt * 3);
    this.colors.a.lerp(this.target.a, k);
    this.colors.b.lerp(this.target.b, k);
    this.colors.c.lerp(this.target.c, k);

    this.fill(this.cur, a, 'in');
    if (this.prev) this.fill(this.prev, a, 'out');
    for (const s of [this.cur, this.prev]) if (s) s.plain.update(s.clock.story, a, nominal, travelled);
    for (const s of [this.cur, this.prev]) if (s && !s.scene.story) { s.frame.audio = s.plain.heard; s.frame.travel += s.plain.travel; }
    this.page = this.prev ? blendLook(this.lookOf(this.prev), this.lookOf(this.cur), this.mix) : this.lookOf(this.cur);
    const to = this.cur.frame.audio, from = this.prev ? this.prev.frame.audio : to;
    for (const k of ['beat', 'intensity'] as const) this.heard[k] = from[k] + (to[k] - from[k]) * this.mix;
  }

  private lookOf(s: Slot): Readonly<PlainLook> { return s.scene.story ? AS_IT_IS : s.plain.look; }

  /** The drop: the show stays, and bursts. A change of show under way has the mixer: then the flash is the bang. */
  private drop(beats: number): void {
    const s = this.cur.clock.story;
    if (s.entered && s.chapter === 'drop' && s.beatsIn < 1) { // (a deck can be cued into the middle of one)
      const own = this.cur.scene.story;
      const word = own ? own.drop : 'any';
      this.bang = null;
      if (word === 'own') this.flash = 0; // the whole bang is the show's: a veil over it would only grey its blacks
      else if (!this.change) {
        const name = word === 'any' ? pickHandOver('hard', this.rnd, this.lastStyle.hard) : word;
        const style = styleOf(name);
        this.lastStyle.hard = name;
        this.flash = HAND_OVERS[style].flash * OVER_DROP_FLASH;
        this.bang = { style, seed: this.rnd(), beats: HAND_OVERS[style].beats, p: 0 };
      }
      if (!this.change) this.nextPalette(); // the same show in new colours
    }
    // It is seen on the drop's own frame
    if (this.bang) { this.bang.p = (s.beatsIn + beats) / this.bang.beats; if (this.bang.p >= 1 || s.chapter !== 'drop') this.bang = null; }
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
        this.prev = null;
        this.change = null;
      } else if (c.dir < 0 && c.pos <= 0) {
        this.cur = this.prev; // run all the way back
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
      this.begin(n.moment, n.scene, a);
    } else if (!this.change && this.look && c) this.look.ended = this.lastBeat;
  }

  private fill(s: Slot, a: AudioFrame, side: 'in' | 'out'): void {
    const f = s.frame;
    f.audio = a;
    f.t = a.time - s.startTime;
    f.beats = a.beatPos - s.startBeat;
    f.travel = this.travel - s.travelBase;
    f.dt = a.dt;
    f.frame = this.frames;
    f.variant = this.variant;
    f.story = s.clock.story;
    const c = this.change;
    if (!c) { Object.assign(f, AT_REST); return; }
    const pl = c.plan;
    f.moment = side === 'in' ? pl.inMoment : pl.outMoment;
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
