// The page teases a scene over the one on the screen: a few small things it is known by (Scene.hint, scene.ts).
//
//   coming    its track is on the air and does not lead yet: the hint grows over GROW beats and holds. As the scene itself
//             comes into the picture it goes out
//   leaving   the track that has just led: its scene is gone from the picture and lingers as its hint, less and less over
//             FADE beats (where its deck is still heard, after a mix on a drop, a REST of it stays until it is not)
//
// One hint at a time, the coming one first: another one waits until the one before it has gone out. Which tracks may have one
// is decks.ts's to say (Tease): only a mixer knows what is heard, so without one there is none, and none by the microphone.
// What moves in a hint to a beat moves to its own track's (HintFrame.own), not to that of the track that leads.
//
// How it is drawn: over the finished picture of the frame, before the bloom, by the hint's own graph. Its shaders have that
// picture to bend or to light (GLSL_HINT). While there is no hint nothing is drawn, and the picture is what it was to the bit.

import * as THREE from 'three';
import { AudioFrame } from './audio';
import { Colors, Hint, HintFrame, OwnTrack, Scene, U } from './scene';
import { runOn, Tease } from './story/decks';

/** A coming hint is whole after so many beats on the air: a phrase. */
export const GROW = 32;
/** A leaving one falls to nothing over so many beats from when its scene is gone; while its deck is still heard it stops at this share. */
export const FADE = 32;
export const REST = 0.35;
/** The share of a scene's own exit in which it leaves the picture for good. */
const LAST = 0.4;
/** One that begins when its scene is gone from the picture already comes up over so many beats. */
export const RISE = 2;
/** A coming one that is called off goes out over so many beats. */
export const OFF = 4;

/** What the hints need of the director. */
export interface Screen {
  readonly cur: { scene: Scene };
  readonly prev: { scene: Scene; frame: { exit: number } } | null;
  /** The current show's share of the picture. */
  readonly mix: number;
  /** A hand-over by the decks would bring the next track's scene in (no lock, no rehearsal). */
  readonly follows: boolean;
  /** The scene of this name, unless it is broken. */
  named(name: string): Scene | undefined;
}

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }

/** The hint of this frame, if there is one: what is drawn, what it is told, and how far the page has faded it in (0..1) while its scene goes or comes. */
export interface Shown { scene: Scene; hint: Hint; frame: HintFrame; seen: number }

/** The hint that is on: whose, which end of its scene it is, which load it belongs to (Tease.key), and its track as last told. */
interface On { scene: Scene; hint: Hint; side: 'coming' | 'leaving'; key: string; own: OwnTrack }

export class Hints {
  now: Shown | null = null;
  private on: On | null = null;
  private level = 0;       // before it is eased
  private rise = 1;        // how far a leaving one has come up
  private t = 0;
  private last = { key: '', level: 0 };   // the scene that has left, and what is left of its hint, also while another one has the turn
  private broken = new Set<Hint>();
  /** The scenes whose hint would not run (the opening page names them). */
  readonly silent: string[] = [];

  /** One frame, after the director's update. */
  update(a: AudioFrame, coming: Tease | null, leaving: Tease | null, screen: Screen, colors: Colors): void {
    const beats = Math.max(0, a.dt) * Math.max(0, a.bpm) / 60;
    // How much of the picture a scene is. A leaving one goes with the last of its own exit (LAST), which can end in the dark before the next one comes
    const share = function (s: Scene): number {
      return screen.prev && s === screen.prev.scene ? 1 - Math.max(screen.mix, clamp01((screen.prev.frame.exit - 1 + LAST) / LAST)) : s === screen.cur.scene ? screen.mix : 0;
    };
    const of = (t: Tease | null, side: 'coming' | 'leaving'): On | null => {
      const s = t ? screen.named(t.scene) : undefined;
      return t && s && s.hint && !this.broken.has(s.hint) ? { scene: s, hint: s.hint, side, key: t.key, own: t.own } : null;
    };
    // What is left of a leaving one: it falls from when its scene is gone, and never comes up again. There is none where the
    // hand-over took no scene off the screen (a lock, the same scene, one that was called back)
    const left = leaving ? screen.named(leaving.scene) : undefined, last = this.last;
    if (leaving && leaving.key !== last.key) this.last = { key: leaving.key, level: left && screen.prev && screen.prev.scene === left ? 1 : 0 };
    else if (leaving && left && share(left) <= 0) last.level = Math.min(last.level, Math.max(leaving.heard ? REST : 0, last.level - beats / FADE));

    let on = this.on;
    if (on && !screen.named(on.scene.name)) { on = this.on = null; this.level = 0; }   // its scene broke: nothing of it is drawn any more
    let want = screen.follows ? of(coming, 'coming') : null;
    if (want && share(want.scene) > 0) want = null;                                     // it is on the screen already
    // its track leads now, and the picture has not changed yet: it stays until the scene comes in
    if (!want && on && on.side === 'coming' && screen.prev && on.scene === screen.cur.scene && screen.mix < 0.5) want = on;
    if (!want && this.last.level > 0) want = of(leaving, 'leaving');
    // the same one goes on; also as its track passes from one end to the other. Another load is another track, if its scene is the same
    const same = !!on && !!want && want.scene === on.scene && (want.key === on.key || want.side !== on.side);
    if (on && !same) {
      // called off, or another one's turn; at once when its scene has the picture, where it is not seen
      this.level -= share(on.scene) >= 0.5 ? 1 : beats / OFF;
      if (this.level <= 0) on = this.on = null;
    }
    if (want && (!on || same)) {
      if (!on) {
        this.t = this.level = 0;
        // (as a rule it comes up as its scene goes; the scene may have gone out by its own exit, while the coming hint was still there)
        this.rise = want.side === 'leaving' && share(want.scene) < 0.5 ? 0 : 1;
        if (!this.run(want.hint, want.scene, function () { want!.hint.enter(); })) { this.on = null; this.now = null; return; }
      }
      this.level = want.side === 'coming' ? Math.min(1, this.level + beats / GROW) : on ? Math.max(this.last.level, this.level - beats / OFF) : this.last.level;
      on = this.on = want;
    }
    if (!on) { this.now = null; this.level = 0; return; }
    const tease = on.side === 'coming' ? coming : leaving;
    on.own = tease && tease.key === on.key ? tease.own : runOn(on.own, a.dt); // (called off, or its track leads now: the beat runs on)
    this.t += a.dt;
    this.rise = Math.min(1, this.rise + beats / RISE);
    // As its scene comes or goes the page fades the hint, whatever its level: the one is out before the other is half in
    const x = clamp01(this.level), level = x * x * (3 - 2 * x), seen = this.rise * clamp01(1 - 2 * share(on.scene));
    if (level <= 0 || seen <= 0) { this.now = null; return; }
    const f: HintFrame = { level, side: on.side, t: this.t, dt: a.dt, audio: a, own: on.own, colors };
    const { scene, hint } = on;
    this.now = this.run(hint, scene, function () { feed(f); hint.update(f); }) ? { scene, hint, frame: f, seen } : null;
  }

  /** Does something with a hint; one that throws is not shown again. Its scene plays all the same. */
  run(hint: Hint, scene: Scene, what: () => boolean | void): boolean {
    let ok = false;
    try { ok = what() !== false; } catch (e) { console.error(e); }
    if (!ok) {
      console.error('the hint of a scene would not run', scene.name);
      this.broken.add(hint);
      this.silent.push(scene.name);
      if (this.on && this.on.hint === hint) this.on = this.now = null;
    }
    return ok;
  }

  /** Before the show: the hint of a scene whole, once, with `draw` (false: a program of it would not run). */
  warm(scene: Scene, a: AudioFrame, colors: Colors, draw: () => boolean): void {
    const hint = scene.hint;
    if (!hint || this.broken.has(hint)) return;
    this.run(hint, scene, function () {
      const own: OwnTrack = { low: 0, mid: 0, high: 0, bpm: 120, beatPos: 0, beatPhase: 0, beatInBar: 0, bar: 0, onBeat: false, onBar: false, onKick: false };
      const f: HintFrame = { level: 1, side: 'coming', t: 0, dt: 0, audio: a, own, colors };
      hint.enter(); feed(f); hint.update(f);
      return draw();
    });
  }

  /** For the stats. */
  line(): string { const n = this.now; return n ? 'hint of ' + n.scene.name + ' (' + n.frame.side + ') ' + Math.round(n.frame.level * n.seen * 100) + '%' : ''; }
}

// ---- What a hint is drawn with ----

/** The uniforms of GLSL_HINT: the page feeds them, every hint's material holds these same objects. */
const H = {
  uBehind: { value: null as THREE.Texture | null },
  uHint: { value: 0 },
  uHintT: { value: 0 },
  uHintBeats: { value: 0 },
  uHintPhase: { value: 0 },
  uHintBeat: { value: 0 },
  uHintOwn: { value: new THREE.Vector3() },
  uHintRes: U.uRes,
  uHintA: U.uColA, uHintB: U.uColB, uHintC: U.uColC,
};

/** Hands a hint's frame to its shaders. */
export function feed(f: HintFrame): void {
  H.uHint.value = f.level;
  H.uHintT.value = f.t;
  H.uHintBeats.value = f.own.beatPos;
  H.uHintPhase.value = f.own.beatPhase;
  H.uHintBeat.value = Math.exp(-5 * f.own.beatPhase) * Math.min(1, f.own.low);
  H.uHintOwn.value.set(f.own.low, f.own.mid, f.own.high);
}

/** Goes before every shader of a hint (hintMaterial puts it there). There is no logo in it: the word on the screen is the leading scene's. */
export const GLSL_HINT = /* glsl */ `
uniform sampler2D uBehind;             // the picture behind the hint, linear light (over 1 where it glows), with its smaller sizes
uniform float uHint;                   // how much of the hint there is, 0..1
uniform float uHintT;                  // seconds since it began
uniform float uHintBeats;              // the beat its own track is at: what moves to the beat moves to this one
uniform float uHintPhase, uHintBeat;   // 0..1 within that beat, and the pulse of its kick (0 when it is not heard)
uniform vec3 uHintOwn;                 // the hint's own track: low, mid, high, 0 to about 1.3
uniform vec2 uHintRes;                 // the picture's size in pixels
uniform vec3 uHintA, uHintB, uHintC;   // the colours of the show on the screen
/** The picture behind at uv (0..1), out of focus by lod (0 sharp, each step twice as wide). */
vec3 behind(vec2 uv, float lod) { return clamp(textureLod(uBehind, clamp(uv, 0.002, 0.998), lod).rgb, 0.0, 40.0); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** normalize() that has an answer for no length too: one pixel that is no number blackens the whole picture. */
vec2 unit(vec2 v) { return v / max(length(v), 1e-6); }
vec3 unit(vec3 v) { return v / max(length(v), 1e-6); }
`;

/** Over what is there, its colour already times its alpha: light has an alpha of 0, and what hides has 1. */
const OVER = {
  transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};

/** A material of a hint. Its fragments are colour times alpha, and alpha. */
export function hintMaterial(vertex: string, fragment: string, own: { [name: string]: THREE.IUniform } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, own, H), vertexShader: GLSL_HINT + vertex, fragmentShader: GLSL_HINT + fragment }, OVER));
}

const FULL_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** A quad over the whole picture. `fragment` has `vec2 vUv` and writes gl_FragColor. */
export function hintQuad(fragment: string, own: { [name: string]: THREE.IUniform } = {}): THREE.Mesh {
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hintMaterial(FULL_VS, 'varying vec2 vUv;\n' + fragment, own));
  q.frustumCulled = false;
  return q;
}

/** Draws a hint over a picture. */
export class HintLayer {
  /** The picture as it was before the hint, with its smaller sizes: what the hint bends. */
  readonly behind = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private copy = new THREE.Scene();
  private back = new THREE.Scene();
  private uBack = { value: 0 };
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(picture: THREE.Texture) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tIn: { value: picture } }, vertexShader: FULL_VS, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D tIn; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tIn, vUv).rgb, 1.0); }',
    }));
    q.frustumCulled = false;
    this.copy.add(q);
    this.back.add(hintQuad('uniform float uBack; void main() { gl_FragColor = vec4(texture2D(uBehind, vUv).rgb * uBack, uBack); }', { uBack: this.uBack }));
    H.uBehind.value = this.behind.texture;
  }

  /** `seen`: how much of it, 0 to 1; the rest is the picture as it was. */
  draw(r: THREE.WebGLRenderer, picture: THREE.WebGLRenderTarget, hint: Hint, seen = 1): void {
    r.setRenderTarget(this.behind);
    r.render(this.copy, this.flat);
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(picture);
    try {
      r.render(hint.scene, hint.camera);
      if (seen < 1) { this.uBack.value = 1 - seen; r.render(this.back, this.flat); }
    } finally { r.autoClear = auto; }
  }
}
