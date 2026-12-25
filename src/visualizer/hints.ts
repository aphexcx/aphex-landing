// The page teases a scene over the one on the screen: a few small things it is known by (Scene.hint, scene.ts).
//
//   coming    its track is on the air and does not lead yet: the hint grows over GROW beats and holds. As the scene itself
//             comes into the picture it goes out
//   leaving   the track that has just led: its scene is gone from the picture and lingers as its hint, less and less over
//             FADE beats, a REST of it for as long as its deck is heard, and then it goes out
//
// One hint at a time, the coming one first: another one waits until the one before it has gone out. Which tracks are heard
// is decks.ts's to say (Tease). With the microphone alone nobody knows what comes, and there is no hint.
//
// How it is drawn: over the finished picture of the frame, before the bloom, by the hint's own graph. Its shaders have that
// picture to bend or to light (GLSL_HINT). While there is no hint nothing is drawn, and the picture is what it was to the bit.

import * as THREE from 'three';
import { AudioFrame } from './audio';
import { Colors, Hint, HintFrame, Scene, U } from './scene';
import { Tease } from './story/decks';

/** A coming hint is whole after so many beats on the air. */
export const GROW = 16;
/** A leaving one falls over so many beats, to this share of it, and holds that while its deck is heard. */
export const FADE = 32;
export const REST = 0.35;
/** The share of a scene's own exit in which it leaves the picture for good. */
const LAST = 0.4;
/** One that begins when its scene is gone from the picture already comes up over so many beats. */
export const RISE = 2;
/** A coming one that is called off goes out over so many beats; a leaving one whose deck is not heard any more over these. */
export const OFF = 4;
export const GONE = 8;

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

export class Hints {
  now: Shown | null = null;
  private on: { scene: Scene; hint: Hint; side: 'coming' | 'leaving'; key: string } | null = null;
  private level = 0;       // before it is eased
  private rise = 1;        // how far a leaving one has come up
  private t = 0;
  private beats = 0;
  private gone = 0;        // beats since the leaving scene went out of the picture
  private played = '';     // the last leaving one: it plays once
  private late = { key: '', beats: 0 };   // for how long the leaving scene has been gone while its hint had to wait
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
    const of = (t: Tease | null, side: 'coming' | 'leaving'): { scene: Scene; hint: Hint; side: 'coming' | 'leaving'; key: string } | null => {
      const s = t ? screen.named(t.scene) : undefined;
      return t && s && s.hint && !this.broken.has(s.hint) ? { scene: s, hint: s.hint, side, key: t.key } : null;
    };
    // Whether a leaving one may begin: not where the hand-over took no scene off the screen (a lock, the same scene, one that was
    // called back), and not long after its scene, when it had to wait for a coming one: nobody knows then what it means
    const left = leaving ? screen.named(leaving.scene) : undefined;
    if (leaving && leaving.key !== this.late.key) {
      this.late = { key: leaving.key, beats: 0 };
      if (!left || !screen.prev || screen.prev.scene !== left) this.played = leaving.key;
    } else if (leaving && left && share(left) <= 0 && (this.late.beats += beats) > GONE) this.played = leaving.key;

    let on = this.on;
    let want = screen.follows ? of(coming, 'coming') : null;
    if (want && share(want.scene) > 0) want = null;                                     // it is on the screen already
    // its track leads now, and the picture has not changed yet: it stays until the scene comes in
    if (!want && on && on.side === 'coming' && screen.prev && on.scene === screen.cur.scene && screen.mix < 0.5) want = on;
    if (!want) {
      const l = of(leaving, 'leaving');
      if (l && (l.key !== this.played || (on && on.key === l.key))) want = l;
    }
    if (on && (!want || want.scene !== on.scene || (want.key !== on.key && want.side === on.side))) {
      // called off, or another one's turn; at once when its scene has the picture, where it is not seen
      this.level -= share(on.scene) >= 0.5 ? 1 : beats / OFF;
      if (this.level <= 0) on = this.on = null;
    }
    if (want && (!on || on.scene === want.scene)) {
      if (!on) {
        this.t = this.beats = this.gone = 0;
        this.level = want.side === 'leaving' ? 1 : 0;
        // (as a rule it comes up as its scene goes; the scene may have gone out by its own exit, while the coming hint was still there)
        this.rise = want.side === 'leaving' && share(want.scene) < 0.5 ? 0 : 1;
        if (!this.run(want.hint, want.scene, function () { want!.hint.enter(); })) { this.on = null; this.now = null; return; }
      }
      if (want.side === 'leaving') this.played = want.key;
      if (on && on.side !== want.side) this.gone = 0;
      on = this.on = want;
      if (on.side === 'coming') this.level = Math.min(1, this.level + beats / GROW);
      else {
        if (share(on.scene) <= 0) { // it fades from when its scene is gone, however soon the deck was stopped; and it never comes up again
          this.gone += beats;
          this.level = Math.min(this.level, Math.max(leaving!.heard ? 1 - (1 - REST) * clamp01(this.gone / FADE) : 0, this.level - beats / GONE));
        }
        if (this.level <= 0) on = this.on = null;
      }
    }
    if (!on) { this.now = null; this.level = 0; return; }
    this.t += a.dt;
    this.beats += beats;
    this.rise = Math.min(1, this.rise + beats / RISE);
    // As its scene comes or goes the page fades the hint, whatever its level: the one is out before the other is half in
    const x = clamp01(this.level), level = x * x * (3 - 2 * x), seen = this.rise * clamp01(1 - 2 * share(on.scene));
    if (level <= 0 || seen <= 0) { this.now = null; return; }
    const tease = on.side === 'coming' ? coming : leaving, mine = tease && tease.key === on.key;
    const own = !mine ? { low: 0, mid: 0, high: 0 } : tease.own || { low: a.bass, mid: a.mid, high: a.high };
    const f: HintFrame = { level, side: on.side, t: this.t, beats: this.beats, dt: a.dt, audio: a, own, colors };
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
      const f: HintFrame = { level: 1, side: 'coming', t: 0, beats: 0, dt: 0, audio: a, own: { low: 0, mid: 0, high: 0 }, colors };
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
  H.uHintBeats.value = f.beats;
  H.uHintPhase.value = f.audio.beatPhase;
  H.uHintBeat.value = f.audio.beat * f.audio.intensity;
  H.uHintOwn.value.set(f.own.low, f.own.mid, f.own.high);
}

/** Goes before every shader of a hint (hintMaterial puts it there). There is no logo in it: the word on the screen is the leading scene's. */
export const GLSL_HINT = /* glsl */ `
uniform sampler2D uBehind;             // the picture behind the hint, linear light (over 1 where it glows), with its smaller sizes
uniform float uHint;                   // how much of the hint there is, 0..1
uniform float uHintT, uHintBeats;      // seconds and beats since it began
uniform float uHintPhase, uHintBeat;   // 0..1 within the music's beat, and the beat's pulse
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
