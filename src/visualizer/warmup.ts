// Every scene is made ready before it can be shown.
//
// A scene's first frame used to pay for all that three and the GPU make lazily: its programs compiled and
// linked, the pipelines the GPU builds at a program's first draw, its geometry and textures sent over, and
// whatever the scene does in its first update (the Shadertoy kit's passes and targets). That frame came at
// a breakdown or on a drop, and the picture stood still for up to seconds. Now the page pays it before the
// show: every scene's programs start compiling at once (side by side, where the browser can), then each
// scene is drawn once off screen as the show would draw it, as soon as its programs are done, and last the
// page's own passes. Meanwhile the page shows its still logo. A scene that cannot be made ready is dropped
// through the director, like one that fails in the show, and the others go on.
//
// A scene made of files (Scene.load) is fetched as the page opens and joins the round when every one of them is in; the
// round waits until its load() has ended, which it does within LOAD_WAIT. So no show starts with a scene that is not whole,
// and one whose files cannot be had goes the way of any other that cannot be made ready.
//
// The same round runs again whenever the GPU's state is new: after a restored context, and when the scene
// targets come back of another kind (other samples or format: other pipelines). What is out by then stays out, and stays
// said: the director's list of it is the one the opening page reads, whatever lost the scene, and in whichever round.
//
// Every scene: the round takes the director's own list, so a scene the show can play is one it makes ready,
// without a line of its own. Every part of a scene: the one draw shows what the scene's first frame hides (a
// mesh kept hidden until a burst, an empty draw range until a dive), since the GPU builds a program's
// pipeline at the program's first real draw, wherever in the set that comes.

import * as THREE from 'three';
import { AudioFrame } from './audio';
import { Mode } from './controls';
import { AT_REST, Frame, Scene } from './scene';
import { STORY_AT_REST } from './story';

/** What one round asks of the page (main.ts gives it three's renderer and the director). */
export interface WarmGpu {
  /** Starts every program of the scene compiling, as it will be drawn. */
  compile(s: Scene): void;
  /** The scene's programs are done compiling (true when the browser cannot tell: drawing it then waits for them). */
  compiled(s: Scene): boolean;
  /** Draws the scene once off screen as the show draws it; false when a program of it would not run. */
  draw(s: Scene): boolean;
  /** Draws the page's own passes once (the mix, the bloom, the final pass). */
  shared(): void;
  /** Drops a scene that cannot be made ready (the director marks it broken, with why). */
  drop(s: Scene, why: string): void;
}

/** How long a round waits for programs compiling side by side before it draws the rest anyway (seconds). */
export const COMPILE_WAIT = 10;
/** How long a scene's load() may take (seconds): it ends by itself by then, the round has no clock of its own for it. */
export const LOAD_WAIT = 60;

/** How far a round has come. */
export interface Readiness {
  /** Every scene is ready or dropped, and the page's own passes are drawn: the picture may be shown. */
  done: boolean;
  /** Scenes made ready in this round, and scenes left out, in whichever. */
  ready: number;
  dropped: number;
  total: number;
  /** The scenes whose files are still on their way; and the ones left out with why, those with one reason together (as the opening page says it). */
  fetching: string[];
  left: string[];
}

export class Warmup implements Readiness {
  private made = new Set<Scene>();                         // ready, in this round
  private cold: Array<{ s: Scene; since: number }> = [];   // compiling since
  private started = -1;   // when this round's compiles began; -1: not yet
  private waiting: Scene[] = [];                           // for their files
  private files = new Map<Scene, 'coming' | 'in' | 'lost'>();
  private passes = true;  // the page's own passes are still to be drawn

  /** `show` is the director: its list is the one this round makes ready (read at each round's start), but for what is broken. */
  constructor(private show: { scenes: Scene[]; broken: ReadonlyMap<Scene, string> }) {
    show.scenes.forEach((s) => {
      if (!s.load) return;
      this.files.set(s, 'coming');
      s.load().then(() => { this.files.set(s, 'in'); }, (e) => { this.files.set(s, 'lost'); console.error('the files of a scene could not be had', s.name, e); });
    });
    this.reset();
  }

  get ready(): number { return this.show.scenes.filter((s) => this.made.has(s) && !this.show.broken.has(s)).length; }
  get dropped(): number { return this.show.broken.size; }
  get left(): string[] {
    const by = new Map<string, string[]>();
    this.show.broken.forEach(function (why, s) { by.set(why, (by.get(why) || []).concat(s.name)); });
    return Array.from(by, function ([why, names]) { return names.join(', ') + ' (' + (names.length > 1 ? why.replace(/^its /, 'their ').replace(/^it /, 'they ') : why) + ')'; });
  }
  get total(): number { return this.show.scenes.length; }
  get done(): boolean { return this.started >= 0 && !this.cold.length && !this.waiting.length && !this.passes; }
  get fetching(): string[] { return this.waiting.filter((s) => this.files.get(s) === 'coming').map(function (s) { return s.name; }); }

  /** Everything cold again: a new round. */
  reset(): void {
    this.cold = [];
    this.waiting = this.show.scenes.filter((s) => !this.show.broken.has(s));
    this.started = -1;
    this.passes = true;
    this.made.clear();
  }

  /**
   * One frame's work: in the first frame every scene's programs start compiling (a scene whose files are not in: in the
   * frame they are); from then on one scene is drawn a frame, the first in order whose programs are done (any of them
   * once COMPILE_WAIT has passed); last, the page's own passes.
   */
  step(now: number, gpu: WarmGpu): void {
    if (this.done) return;
    const first = this.started < 0;
    if (first) this.started = now;
    this.waiting = this.waiting.filter((s) => {
      const files = this.files.get(s);
      if (files === 'coming') return true;
      if (files === 'lost') this.out(s, gpu, 'its files could not be had');
      else if (this.attempt(s, gpu, function () { gpu.compile(s); return true; })) this.cold.push({ s, since: now });
      return false;
    });
    if (first) return;
    for (let i = 0; i < this.cold.length; i++) {
      const s = this.cold[i].s, late = now - this.cold[i].since >= COMPILE_WAIT;
      if (!late && !this.attempt(s, null, function () { return gpu.compiled(s); })) continue;
      this.cold.splice(i, 1);
      if (this.attempt(s, gpu, function () { return gpu.draw(s); })) this.made.add(s);
      return;
    }
    if (!this.cold.length && !this.waiting.length) {
      this.passes = false;
      try { gpu.shared(); } catch (e) { console.error('the page\'s own passes could not be drawn', e); } // the show's frames say so
    }
  }

  /** Runs one step for a scene; false when it fails, and with a gpu to drop it, the scene is dropped. */
  private attempt(s: Scene, gpu: WarmGpu | null, fn: () => boolean): boolean {
    let ok = false;
    try { ok = fn(); } catch (e) {
      if (!gpu) return true; // it cannot say whether it compiled: drawing it will tell
      console.error('scene could not be made ready', s.name, e);
    }
    if (!ok && gpu) this.out(s, gpu, 'it would not run');
    return ok;
  }

  private out(s: Scene, gpu: WarmGpu, why: string): void {
    console.error('scene dropped before it was shown', s.name, why);
    gpu.drop(s, why);
  }
}

/** What drawWhole changed on one part, to put it back. */
interface Changed {
  o: THREE.Object3D;
  culled: boolean;
  visible: boolean;
  range: number;     // the geometry's draw range count
  instances: number; // an instanced geometry's instance count
  count: number;     // an instanced mesh's count
}

/** Something in it is a light: shown, it would change every lit program of the scene (three compiles per light count). */
function holdsLight(o: THREE.Object3D): boolean {
  let lit = false;
  o.traverse(function (c) { if ((c as THREE.Light).isLight) lit = true; });
  return lit;
}

/**
 * Runs `draw` (the scene drawn once off screen) with every part of `root` in it: nothing culled by the camera,
 * nothing hidden, no empty draw range or instance count, no hidden material. Puts every part back as it was
 * after, also when `draw` throws. A hidden part that holds a light stays hidden (it is returned): showing it
 * would warm programs for another number of lights than the show draws.
 */
export function drawWhole(root: THREE.Object3D, draw: () => void): THREE.Object3D[] {
  const changed: Changed[] = [];
  const mats = new Map<THREE.Material, boolean>();
  const left: THREE.Object3D[] = [];
  root.traverse(function (o) {
    const g = (o as THREE.Mesh).geometry as (THREE.BufferGeometry & { instanceCount?: number }) | undefined;
    const im = o as THREE.InstancedMesh;
    const c: Changed = { o, culled: o.frustumCulled, visible: o.visible,
      range: g && g.drawRange ? g.drawRange.count : 0, instances: g && g.instanceCount !== undefined ? g.instanceCount : 0,
      count: im.isInstancedMesh ? im.count : 0 };
    o.frustumCulled = false;
    if (!o.visible) { if (holdsLight(o)) left.push(o); else o.visible = true; }
    if (g && g.drawRange && g.drawRange.count === 0) g.drawRange.count = Infinity;
    if (g && g.instanceCount === 0) g.instanceCount = Infinity;
    if (im.isInstancedMesh && im.count === 0) im.count = im.instanceMatrix.count;
    changed.push(c);
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(m) ? m : m ? [m] : []).forEach(function (x) {
      if (!mats.has(x)) { mats.set(x, x.visible); x.visible = true; }
    });
  });
  try {
    draw();
  } finally {
    for (let i = changed.length - 1; i >= 0; i--) {
      const c = changed[i], o = c.o;
      const g = (o as THREE.Mesh).geometry as (THREE.BufferGeometry & { instanceCount?: number }) | undefined;
      o.frustumCulled = c.culled;
      o.visible = c.visible;
      if (g && g.drawRange) g.drawRange.count = c.range;
      if (g && g.instanceCount !== undefined) g.instanceCount = c.instances;
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).count = c.count;
    }
    mats.forEach(function (v, x) { x.visible = v; });
  }
  return left;
}

/**
 * Every graph a show draws: its own scene, then whatever it renders by itself (a Shadertoy kit show's passes,
 * through its passScenes()). The round compiles and checks them all, so a pass starts compiling with the rest
 * (also after a restored context) and a pass that would not run drops its show before it is shown.
 */
export function graphsOf(s: Scene): THREE.Object3D[] {
  const own = (s as Scene & { passScenes?: () => THREE.Object3D[] }).passScenes;
  return [s.scene as THREE.Object3D].concat(own ? own.call(s) : []);
}

/**
 * The program of a material runs: three has not found it broken. A program read while the context is lost says
 * 'not runnable' with nothing wrong in it, so then it runs (the restore makes every scene ready again).
 */
export function programRuns(gl: { isContextLost(): boolean }, props: { get(m: THREE.Material): unknown }, mat: THREE.Material): boolean {
  if (gl.isContextLost()) return true;
  const p = (props.get(mat) as { currentProgram?: { diagnostics?: { runnable: boolean } } }).currentProgram;
  return !(p && p.diagnostics && p.diagnostics.runnable === false);
}

/**
 * An element of live/index.html, or a stand-in in no page when the page file lacks it (a stale cached page with
 * a fresh script): the frame loop reads and writes it and nothing throws.
 */
export function pageElement(doc: { getElementById(id: string): HTMLElement | null; createElement(tag: string): HTMLElement }, id: string): HTMLElement {
  return doc.getElementById(id) || doc.createElement('div');
}

/** The scene's own clock in the warm frame (seconds): far past any entry, see warmFrame. */
export const WARM_T = 3600;

/**
 * The frame a scene that the director is not drawing is drawn with: the live sound without any of its
 * one-frame events (no beat, bar or phrase starts in it), no time passing in it, and no change of show under
 * way (it simply plays: AT_REST). Its clock stands an hour into the scene: a show that finds its own entry by its
 * clock running back (f.t < lastT) then takes its first real frame, at t 0, as an entry, as if never drawn.
 */
export function warmFrame(like: Frame): Frame {
  const audio = Object.assign({}, like.audio) as AudioFrame & { [k: string]: unknown };
  Object.keys(audio).forEach(function (k) { if (/^on[A-Z]/.test(k) && typeof audio[k] === 'boolean') audio[k] = false; });
  const beats = WARM_T * Math.max(0, like.audio.bpm || 0) / 60;
  return Object.assign({ audio, t: WARM_T, beats, travel: like.travel, dt: 0, colors: like.colors, variant: like.variant, story: STORY_AT_REST }, AT_REST); // it simply plays
}

/**
 * A click or key asked for the show: it starts once the scenes are ready (a page in the show stays). When one of them
 * was `lost`, only a click made `now` starts it: one that waited for the scenes has not seen which one will not play.
 */
export function showStarts(mode: Mode, asked: boolean, ready: boolean, lost = false, now = false): boolean {
  return mode === 'setup' && asked && ready && (now || !lost);
}

/** What the intro says while the page sets up. `silent`: the scenes that play, but whose hint (Scene.hint) would not run. */
export function readyText(r: Readiness, asked: boolean, silent: string[] = []): string {
  if (!r.done) {
    return 'getting scenes ready: ' + (r.ready + r.dropped) + ' of ' + r.total + (r.fetching.length ? ' · fetching ' + (r.fetching.length > 3 ? 'the files of ' + r.fetching.length + ' scenes' : r.fetching.join(', ')) : '') +
      (r.left.length ? ' · WILL NOT PLAY: ' + r.left.join(', ') + (asked ? ' · the show then waits for another click or key' : '') : asked ? ' · the show starts when they are' : '');
  }
  return r.ready + (r.ready === 1 ? ' scene' : ' scenes') + ' ready' +
    (r.left.length ? ' · WILL NOT PLAY: ' + r.left.join(', ') + ' · reload the page to try again' : '') +
    (silent.length ? ' · WITHOUT THEIR HINTS: ' + silent.join(', ') : '');
}
