// The accent on the line: every 32 beats the music changes, and the picture answers it, whichever show is on the screen. The page draws it
// over the finished picture of every scene, before the bloom; no scene has to know of it. (One that says it draws its own gets it to draw: Shares.) The room's lights strike with it (lights/language.ts).
//
//   crash  a groove, a peak, a track's outro, an intro that has its kick, and a line on a breakdown's first beat: light bursts out of the
//          middle over the picture, which it lights up, and dies away over four beats. Three figures in turn: a ring, shafts, two
//          curtains; each with a cymbal's dust of sparks behind it. The picture gives a jolt with it
//   soft   the other lines of a breakdown, and an intro without a kick: a slow wide wave of the picture's own light, eight beats long, no jolt
//   lift   a build: light rises through the picture from the floor to the top
//   none   a drop, which strikes by itself: the line is its first beat, and what was still in the air ends there. And a line on the first beat of
//          a breakdown that a build falls into: one waits for the drop, and that nothing hits is what happens
//
// It is one change of the light, up at once and down slowly, and never two within a bar whatever the deck does. Which beats the lines are:
// story/lines.ts, Decks.between.

import * as THREE from 'three';
import { Frame, Scene, U } from './scene';
import { Story } from './story';
import { Between, Stand } from './story/lines';

export type Kind = 'crash' | 'soft' | 'lift';
export interface Accent {
  kind: Kind;
  /** 0 to 1. */
  much: number;
  /** Which of a crash's figures: 0 the ring, 1 the shafts, 2 the curtains. */
  figure: number;
  /** Beats since its line. */
  since: number;
  /** Which strike it is: its own number, the same for as long as it is in the air. */
  n: number;
}

export const FIGURES = 3;
/** How long each is seen, in beats. */
export const LASTS: { [k in Kind]: number } = { crash: 6, soft: 10, lift: 7 };
/** A line is struck while it is this near (beats): a frame that comes late, or a cue that lands on it, is on it. */
const FRESH = 0.5;
/** After a strike the next one comes no sooner (beats): a loop over a line is a strike a bar at the most. */
const REST_BEATS = 3.8;

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function smooth(x: number): number { x = clamp01(x); return x * x * (3 - 2 * x); }

/** What a line is struck with; null: with nothing, its chapter strikes by itself. `energy`: how much the music is there, 0 to 1. */
export function strikeOf(at: Stand, s: Pick<Story, 'chapter' | 'p' | 'drops'>, energy: number): { kind: Kind; much: number } | null {
  const chapter = at.chapter || s.chapter, p = s.chapter === chapter ? s.p : 0;
  switch (chapter) {
    case 'intro': return energy > 0.5 ? { kind: 'crash', much: 0.4 + 0.25 * p } : { kind: 'soft', much: 0.8 };
    case 'groove': return { kind: 'crash', much: 0.75 + 0.1 * p };
    case 'breakdown': return at.built ? null : at.first ? { kind: 'crash', much: 0.8 } : { kind: 'soft', much: 1 };
    case 'build': return { kind: 'lift', much: 0.7 + 0.3 * p };
    case 'drop': return null;
    case 'peak': return { kind: 'crash', much: Math.min(1, 0.85 + 0.075 * s.drops) };
    case 'outro': return { kind: 'crash', much: 0.6 - 0.25 * p };
  }
}

/** Strikes on the lines: once each, on the page's own beats from there on. The picture has one, and the lamps, which are told `ahead`, another. */
export class Strikes {
  private at = -Infinity;
  private last = NaN;
  private n = 0;
  private what: Omit<Accent, 'since'> | null = null;

  /**
   * One frame at the page's beat `beat`; `ahead`: beats that what is said now will be seen later; `frame`: how many beats this frame lasts at the music's
   * tempo. A strike runs out at that pace when the beat stands still (the deck was stopped).
   */
  step(beat: number, m: Between | null, s: Pick<Story, 'chapter' | 'p' | 'drops' | 'beatsIn'>, energy: number, ahead = 0, frame = 0): Accent | null {
    const now = beat + ahead;
    if (now - this.last < 0.1 * frame) this.at -= frame;
    this.last = now;
    if (m) {
      const early = m.left <= ahead, since = early ? ahead - m.left : m.since + ahead, line = now - since;
      if (since < FRESH && line - this.at >= REST_BEATS) {
        const w = strikeOf(early ? m.next : m.on, s, energy);
        this.at = line;
        this.what = w && { n: ++this.n, kind: w.kind, much: w.much, figure: (((m.nth + (early ? 1 : 0)) % FIGURES) + FIGURES) % FIGURES };
      }
    }
    if (s.chapter === 'drop' && s.beatsIn < 1) this.what = null; // (one the ear hears, wherever in its count: that is the strike)
    const w = this.what, since = Math.max(0, now - this.at);
    if (!w || since >= LASTS[w.kind]) return this.what = null;
    return Object.assign({ since }, w);
  }
}

// ---- What the page's own passes do with it (main.ts) ------------------------------------------------------------

interface Shown { scene: Pick<Scene, 'story'>; frame: Pick<Frame, 'accent' | 'line' | 'own' | 'exit' | 'arrive' | 'moveBeats'> }
/**
 * Who draws the accent: the page, over the finished picture, or a show that says it draws its own (OwnStory.accent): that one has it in its Frame. One of them, never both
 * and never nobody: it is the show's that is on the screen as the line falls. Where two are mixed that is the one with the larger share of the picture (Director.shown; at
 * the half the one that comes): the lead passes beats before the picture does, so whose track it is says nothing of what is seen; and what a show draws itself is seen no
 * brighter than its share, so the one with the larger share shows it best. But a show may have closed its own picture by then (its exit ends in the dark, beats before the next
 * one comes up): it says so, and the page draws that one, over whatever there is. Whoever begins it ends it, whatever hand-over goes on meanwhile: none is cut off, and none is
 * struck again by the other. One that a show draws itself goes with that show's picture.
 */
export class Shares {
  private n = 0;                    // the accent in the air, and the show that draws it (null: the page)
  private by: Shown | null = null;
  /** One frame: the page's share of the accent, all of it or none. `on`: the show that is most on the screen; `cur` and `prev`: those that may be seen. */
  take(a: Accent | null, on: Shown, cur: Shown, prev: Shown | null): Accent | null {
    if (a && a.n !== this.n) { const own = on.scene.story && on.scene.story.accent; this.n = a.n; this.by = own && own(on.frame) ? on : null; }
    for (const s of [cur, prev]) if (s) { s.frame.accent = s === this.by ? a : null; s.frame.line = a ? a.since : null; }
    return this.by ? null : a;
  }
}

export interface PageAccent {
  /** On the bloom's strength, and on the picture's size (1: nothing). */
  glow: number;
  zoom: number;
  /** Added to how far red and blue come apart. */
  split: number;
  /** The crash's front bends the picture: how far out it is (in frame heights), and by how much. */
  front: number;
  bend: number;
}
const NOTHING: Readonly<PageAccent> = Object.freeze({ glow: 1, zoom: 1, split: 0, front: 0, bend: 0 });

/** How far the front of a crash has come, 0 to 1 (past the corners); the shader's `out01`. */
function gone(since: number): number { return 1 - Math.exp(-1.5 * since); }

export function pageAccent(a: Accent | null): Readonly<PageAccent> {
  if (!a) return NOTHING;
  const s = a.since, m = a.much, end = 1 - smooth((s - LASTS[a.kind] + 2) / 2); // (nothing is left of it when it is over)
  if (a.kind === 'crash') return { glow: 1 + 0.35 * m * Math.exp(-1.4 * s) * end, zoom: 1 + 0.05 * m * Math.exp(-2.6 * s) * end, split: 0.016 * m * Math.exp(-2.6 * s) * end, front: gone(s), bend: 0.02 * m * Math.exp(-1.3 * s) * end };
  if (a.kind === 'lift') return { glow: 1 + 0.4 * m * Math.exp(-0.7 * s) * end, zoom: 1 + 0.02 * m * smooth(s) * end, split: 0, front: 0, bend: 0 };
  return { glow: 1 + 0.45 * m * smooth(s / 2) * (1 - smooth((s - 2) / 8)), zoom: 1, split: 0, front: 0, bend: 0 };
}

export const ACCENT_FS = /* glsl */ `
uniform vec4 uHit; // beats since the line, how much, the kind (0 crash, 1 soft, 2 lift), the crash's figure
uniform float uAspect;
uniform vec3 uColA, uColB;
varying vec2 vUv;
float h1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float bell(float x) { return exp(-x * x); }
float noise(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
// k shafts round the circle, without a seam (turn: 0 to 1 once round)
float shafts(float turn, float k, float seed) {
  float x = fract(turn) * k, i = floor(x), f = fract(x);
  return mix(h1(i + seed), h1(mod(i + 1.0, k) + seed), f * f * (3.0 - 2.0 * f));
}
// What comes on top of the picture (rgb), and what the picture's own light is multiplied by (a)
void main() {
  float s = uHit.x, m = uHit.y, far = length(vec2(uAspect * 0.5, 0.5)) + 0.3;
  vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0);
  float d = length(c), turn = atan(c.y, c.x + 1e-5) / 6.2831853 + 0.5;
  vec3 light = vec3(0.0);
  float gain = 0.0;
  if (uHit.z < 0.5) {
    float out01 = 1.0 - exp(-1.5 * s), end = 1.0 - ease((s - 4.0) / 2.0), w = 0.022 + 0.05 * s, seed = floor(uHit.w + 0.5) * 7.0;
    float fine = shafts(turn + 0.004 * s, 97.0, 3.0 + seed), wide = shafts(turn - 0.01 * s, 19.0, 11.0 + seed);
    float x, body;
    if (uHit.w < 0.5) {                                                     // a ring out of the middle
      x = d - far * out01;
      body = 0.3 + 1.5 * fine * wide;
    } else if (uHit.w < 1.5) {                                              // shafts
      x = d - far * out01;
      body = 2.4 * fine * fine * wide * wide + 0.9 * wide * wide * wide;
      w *= 3.0;
    } else {                                                                // two curtains, leaning, from the middle to the sides
      x = abs(c.x + 0.22 * c.y) - (uAspect * 0.5 + 0.45) * out01;
      body = 0.4 + 0.8 * noise(c.y * 34.0 + 5.0 * s) * noise(c.y * 7.0 - 2.0 * s);
    }
    float front = bell(x / w), halo = bell(x / (3.5 * w)), behind = x < 0.0 ? exp(x * 3.2) : 0.0;
    light = (mix(uColA, uColB, 0.2) * front * 1.3 + uColB * halo * 0.55 + mix(uColB, uColA, 0.1) * behind * (uHit.w > 0.5 && uHit.w < 1.5 ? 0.55 : 0.20)) * body * exp(-0.95 * s);
    // a cymbal's dust: needles of light that fly outwards behind the front, each at its own pace, twinkle and go out
    for (int k = 0; k < 2; k++) {
      float n = k == 0 ? 61.0 : 103.0, a = turn * n, lane = mod(floor(a), n) + 131.0 * float(k) + seed;
      vec2 r = vec2(h1(lane), h1(lane + 0.37));
      float to = far * (0.12 + 0.95 * r.x) * (1.0 - exp(-(0.7 + 0.9 * r.y) * s)) + 0.05, len = 0.035 * exp(-0.7 * s) + 0.006, across = (fract(a) - 0.5) * 6.2831853 * d / n;
      light += mix(vec3(1.0), uColA, 0.6) * bell((d - to) / len) * bell(across / 0.0022) * (0.4 + 0.6 * h1(floor(s * 8.0 + 9.0 * r.x) + lane)) * 2.2 * exp(-(0.5 + 0.7 * r.y) * s);
    }
    light *= end;
    gain = (0.8 * halo * exp(-0.7 * s) + 0.35 * exp(-2.2 * s)) * end;
  } else if (uHit.z < 1.5) {                                                 // a slow wide wave
    float e = ease(s / 2.5) * (1.0 - ease((s - 3.0) / 7.0)), front = bell((d - 0.16 * s + 0.05) / 0.38);
    float veil = 0.55 + 0.45 * shafts(turn + 0.006 * s, 9.0, 5.0) * (0.6 + 0.4 * shafts(turn - 0.004 * s, 31.0, 9.0));
    light = mix(uColB, uColA, 0.35 * front) * front * veil * 0.065 * e;
    gain = (0.18 + 0.45 * front) * e;
  } else {                                                                  // light rises from the floor
    float top = -0.15 + 1.5 * (1.0 - exp(-0.62 * s)), end = 1.0 - ease((s - 4.0) / 3.0), y = vUv.y - top;
    float x = c.x * 46.0, col = noise(x) * noise(x * 0.23 + 40.0), front = bell(y / 0.09), below = y < 0.0 ? exp(y * 3.2) : 0.0;
    light = (uColA * front * 0.7 + uColB * below * 0.42) * (0.18 + 1.5 * col) * exp(-0.4 * s) * end;
    gain = (0.7 * front + 0.4 * below) * exp(-0.35 * s) * end;
  }
  gl_FragColor = vec4(light * m, 1.0 + gain * m);
}`;

/** The pass that draws it into the finished picture, on the frames it is seen. */
export class AccentLayer {
  readonly material = new THREE.ShaderMaterial({
    uniforms: { uHit: { value: new THREE.Vector4() }, uAspect: { value: 16 / 9 }, uColA: U.uColA, uColB: U.uColB },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: ACCENT_FS, depthTest: false, depthWrite: false,
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // light + picture * a
  });
  private scene = new THREE.Scene();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** `a` null: over (it is drawn all the same, to have its program made: nothing is seen of it). */
  draw(r: THREE.WebGLRenderer, picture: THREE.WebGLRenderTarget, a: Accent | null): void {
    this.material.uniforms.uHit.value.set(a ? a.since : 0, a ? a.much : 0, a ? (a.kind === 'crash' ? 0 : a.kind === 'soft' ? 1 : 2) : 0, a ? a.figure : 0);
    this.material.uniforms.uAspect.value = picture.width / Math.max(1, picture.height);
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(picture);
    try { r.render(this.scene, this.flat); } finally { r.autoClear = auto; }
  }
}
