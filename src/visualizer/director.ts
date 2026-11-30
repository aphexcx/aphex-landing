// The "VJ": decides which scene plays, when to switch, and the colors.
// Scenes come in two kinds. Peak scenes are the hype journeys that play
// while the kick is in; break scenes are restful ones for breakdowns.
// When a breakdown is detected the current scene melts into a break scene,
// and the drop hard-cuts to a fresh peak scene. So a scene lasts from one
// drop to the next breakdown. A lone hit that only looked like the kick
// coming back returns to the break scene it interrupted. If nothing changes
// for a long time it moves on by itself.

import * as THREE from 'three';
import { AudioFrame } from './audio';
import { Colors, Frame, PALETTES, Scene } from './scene';

/** With no drop at all, move on after this long; a scene locked from the keys is let go after it too. */
export const MAX_SCENE_SEC = 200;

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
}

function makeColors(): Colors {
  return { a: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color() };
}

export class Director {
  cur: Slot;
  prev: Slot | null = null;
  /** Transition progress 0..1 (1 = done) and style. */
  mix = 1;
  mixType = 0;
  private mixBeats = 2;
  private want: 'peak' | 'break' = 'break';
  private playing: 'peak' | 'break' = 'break';
  private travel = 0; // scene-independent journey distance, in beats (a double: exact for days)
  private now = 0;    // the time of the last update
  private recent: number[] = [];
  private rest: Scene | null = null; // the break scene the last return cut away from
  private broken = new Set<Scene>();
  private pal = 0;
  private colors = makeColors();
  private target = makeColors();
  private variant = 0;
  locked: Scene | null = null;
  /** When a lock from the keys lets go (a lock from the URL never does). */
  private lockEnds = Infinity;
  auto = true;

  constructor(public scenes: Scene[], time: number) {
    this.now = time;
    this.pal = Math.floor(Math.random() * PALETTES.length);
    this.setPalette(this.pal, true);
    // A calm scene first; one that fails to enter is passed over like anywhere else
    let first = this.pick('break');
    while (first && !this.enter(first)) first = this.pick('break');
    this.cur = this.slot(first || scenes[0], time, 0);
    this.recent.push(scenes.indexOf(this.cur.scene));
  }

  /** There is a scene to draw: false when every scene has failed (the page then shows its still logo). */
  get alive(): boolean { return !!this.cur.scene && !this.broken.has(this.cur.scene); }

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

  private slot(scene: Scene, time: number, beat: number): Slot {
    return {
      scene, startTime: time, startBeat: beat,
      travelBase: Math.floor(this.travel / TRAVEL_BLOCK) * TRAVEL_BLOCK,
      frame: { audio: null as unknown as AudioFrame, t: 0, beats: 0, travel: 0, dt: 0, colors: this.colors, variant: this.variant },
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
  private pick(kind: 'peak' | 'break'): Scene {
    const cur = this.cur ? this.cur.scene : null; // none yet while constructing
    const healthy = this.scenes.filter((s) => !this.broken.has(s) && s !== cur);
    const ok = healthy.filter((s) => s.kind === kind || s.kind === 'both');
    // Don't repeat a scene until most of the others of its kind have had a turn
    const avoid = this.recent.slice(-Math.max(1, ok.length - 2));
    let pool = ok.filter((s) => avoid.indexOf(this.scenes.indexOf(s)) < 0);
    if (!pool.length) pool = ok.length ? ok : healthy;
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : cur as Scene;
  }

  /** Manual control (keyboard). */
  jump(dir: number | Scene, a: AudioFrame): void {
    const s = typeof dir === 'number'
      ? this.scenes[(this.scenes.indexOf(this.cur.scene) + dir + this.scenes.length) % this.scenes.length]
      : dir;
    this.switchTo(s, a, 1, 0);
  }

  private switchTo(scene: Scene, a: AudioFrame, beats: number, type: number): void {
    // Never a broken scene, by any path: one that fails to enter gives way to a healthy pick
    while (scene !== this.cur.scene && !this.enter(scene)) scene = this.pick(this.want);
    if (scene === this.cur.scene) return;
    this.prev = this.cur;
    this.cur = this.slot(scene, a.time, a.beatPos);
    this.mix = beats <= 0 ? 1 : 0;
    this.mixBeats = Math.max(0.01, beats);
    this.mixType = type;
    if (beats <= 0) this.prev = null;
    this.recent.push(this.scenes.indexOf(scene));
    while (this.recent.length > this.scenes.length) this.recent.shift();
    this.playing = this.want;
    this.nextPalette();
  }

  markBroken(s: Scene, a: AudioFrame): void {
    this.broken.add(s);
    if (this.locked === s) this.locked = null;
    if (this.cur.scene === s) this.switchTo(this.pick(this.want), a, 0, 0);
    if (this.prev && this.prev.scene === s) { this.prev = null; this.mix = 1; }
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
    const dwellSec = a.time - this.cur.startTime;
    // Journey distance: full speed with the kick, a slow drift in breakdowns
    this.travel += a.dt * (a.bpm / 60) * Math.min(1, 0.12 + 0.9 * a.intensity);
    if (a.onPhrase) this.variant++;
    this.want = a.breakdown ? 'break' : 'peak';
    if (this.locked && this.broken.has(this.locked)) this.locked = null; // a key or ?scene= lock on a broken scene lets go
    if (this.locked && a.time >= this.lockEnds) this.lock(null, false); // a key lock has had its time
    if (this.locked) {
      if (this.cur.scene !== this.locked) this.switchTo(this.locked, a, 1, 0);
    } else if (this.auto) {
      if (this.want !== this.playing) {
        if (this.want === 'break') {
          if (a.onFalseReturn && this.rest && !this.broken.has(this.rest)) {
            // A lone hit, not the kick: back to the breakdown it interrupted (a key may have gone there already)
            if (this.cur.scene === this.rest) this.playing = 'break';
            else this.switchTo(this.rest, a, 2, 0);
          } else {
            // Breakdown: let the hype scene melt away over two bars
            this.switchTo(this.pick('break'), a, 8, 0);
          }
        } else {
          // The kick is back. A real drop gets a hard cut behind the flash;
          // a short pause just glides back over a beat.
          this.rest = this.cur.scene;
          this.switchTo(this.pick('peak'), a, a.onDrop ? 0 : 1, a.onDrop ? 0 : 2);
        }
      } else if (a.onDrop) {
        this.nextPalette();
      } else if (a.onPhrase && dwellSec > MAX_SCENE_SEC) {
        // Nothing has changed for a long time (long mix, ambient, no mic)
        this.switchTo(this.pick(this.want), a, 4, 1 + Math.floor(Math.random() * 3));
      }
    }

    if (this.mix < 1) {
      this.mix = Math.min(1, this.mix + a.dt * (a.bpm / 60) / this.mixBeats);
      if (this.mix >= 1) this.prev = null;
    }
    // Palette glide (~1 beat)
    const k = 1 - Math.exp(-a.dt * 3);
    this.colors.a.lerp(this.target.a, k);
    this.colors.b.lerp(this.target.b, k);
    this.colors.c.lerp(this.target.c, k);

    this.fill(this.cur, a);
    if (this.prev) this.fill(this.prev, a);
  }

  private fill(s: Slot, a: AudioFrame): void {
    const f = s.frame;
    f.audio = a;
    f.t = a.time - s.startTime;
    f.beats = a.beatPos - s.startBeat;
    f.travel = this.travel - s.travelBase;
    f.dt = a.dt;
    f.variant = this.variant;
  }

  paletteName(): string { return PALETTES[this.pal].name; }
}
