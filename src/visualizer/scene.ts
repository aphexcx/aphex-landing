// Scene contract + shared uniforms/GLSL for the visualizer.

import * as THREE from 'three';
import { Accent } from './accent';
import { AudioFrame } from './audio';
import { CHAPTERS, Story, STORY_AT_REST } from './story';

export interface Palette {
  name: string;
  a: string; // primary (brightest)
  b: string; // secondary
  c: string; // accent / deep
}

export const PALETTES: Palette[] = [
  { name: 'mono',    a: '#ffffff', b: '#9fb4c8', c: '#3a4a5c' },
  { name: 'ice',     a: '#eaf7ff', b: '#3fb6ff', c: '#1b2dff' },
  { name: 'magenta', a: '#ff4fd8', b: '#29e6ff', c: '#6a00ff' },
  { name: 'inferno', a: '#fff1c1', b: '#ff6a00', c: '#ff0038' },
  { name: 'acid',    a: '#e4ff3a', b: '#00ffa0', c: '#007a5a' },
  { name: 'uv',      a: '#c9a8ff', b: '#6a1bff', c: '#ff2f9a' },
  { name: 'red',     a: '#ffffff', b: '#ff1a1a', c: '#5a0000' },
  { name: 'gold',    a: '#fff6dc', b: '#ffb52e', c: '#7a3a00' },
];

/** Live colors (linear), lerped by the director when the palette changes. */
export interface Colors {
  a: THREE.Color;
  b: THREE.Color;
  c: THREE.Color;
}

export interface Frame {
  audio: AudioFrame;
  t: number;      // seconds since this scene started (stays small)
  beats: number;  // beats since this scene started (continuous)
  travel: number; // like beats, but slows right down in breakdowns: use for motion
  dt: number;
  /**
   * The page's own count of its frames. A scene is updated only on frames it is seen on, so a step of more than 1
   * says that it was not seen on the frame before (t and dt do not: a page that stood still clamps dt, not t). Two
   * lines tell it: `const n = f.frame ?? this.lastFrame + 1, unseen = n - this.lastFrame > 1; this.lastFrame = n;`
   * with `lastFrame = -Infinity` in a new scene. Left out: the frame after the last (the warm-up, a test).
   */
  frame?: number;
  colors: Colors;
  variant: number; // bumps every phrase; scenes use it to change camera etc.
  /** The chapter of the track's story this scene is in, how far through it, and what comes next (story.ts). */
  story: Story;
  /** For a scene that draws the line's accent itself (OwnStory.accent): what the line the music has come over asks for (accent.ts); null between two of them, and for one that is another's to draw (a line that fell before this show had the larger share of the screen). */
  accent?: Accent | null;
  /** Beats since that line while its accent is in the air, whoever draws it (null: none is): so that a show can keep back what would look like a second one beside it. */
  line?: number | null;
  // ---- A change of show (the contract: artifacts/aphex-landing/briefs-20261128/transitions-interface.md) ----
  /** 0 while the show plays; 0 to 1 as it leaves. It can run back towards 0: a change that is called off. */
  exit: number;
  /** 1 while the show plays; 0 to 1 as it comes in. It can run back towards 0: a change that is called off. */
  arrive: number;
  /** The moment of the change this show is part of; null while it simply plays. */
  moment: Moment | null;
  /** True while the page plays this show's OWN exit or entrance (one it declared 'own' in `moves`): draw it. */
  own: boolean;
  /** How many beats this show's exit or entrance runs over (0 while it simply plays). */
  moveBeats: number;
}

/** The change fields of a show that simply plays: for a test's frame, `Object.assign({ ... }, AT_REST)`. */
export const AT_REST: Readonly<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>> = {
  exit: 0, arrive: 1, moment: null, own: false, moveBeats: 0,
};

/** The mood a scene was made for: peak = hype, break = restful. It picks no scene any more: every scene tells a whole track. */
export type Kind = 'peak' | 'break' | 'both';

/**
 * What a change of show is, which decides how hard and how long:
 * phrase - from one track's show to the next one's: from a bar line, 8 to 32 beats, to a bar line. Each show plays its
 *          fullest own exit and entrance here: the one declared for `phrase`, or the one for `break` where that is longer;
 * manual - a key or a lock: 1 beat.
 * The page itself makes no other change. The three below are of the time when a breakdown and a drop changed the show;
 * ?look= still plays them, and a show's `break` moves serve as said above:
 * drop   - on the kick, done within one beat, hard;
 * break  - 8 to 32 beats, gradual;
 * return - 2 to 4 beats.
 */
export type Moment = 'drop' | 'break' | 'return' | 'phrase' | 'manual';

/** The shared hand-overs between two pictures (src/visualizer/transitions.ts), by the energy of their moment. */
export type HardHandOver = 'flash-cut' | 'white-out' | 'zoom-punch' | 'shockwave' | 'glitch-burst';
export type SlowHandOver = 'luma-melt' | 'defocus' | 'sink' | 'drift';
export type MediumHandOver = 'push' | 'logo-iris' | 'radial-wipe' | 'zoom-through' | 'glitch-slices' | 'rgb-split';
/** The plain hand-over that goes under an own exit or entrance. On a drop it is always a cut. */
export type Under = 'cut' | 'fade' | 'add';

/** The show animates this part of the change itself, over `own` beats (fitted inside the moment's length). */
export interface Own {
  own: number;
  under: Under;
}

/**
 * How a show leaves and how it comes in, per moment: a hand-over from the shared set that suits it, or
 * its own. A moment left out takes the page's pick. There is no exit on a drop: a drop gives no warning.
 * The manual moment takes no declaration (a key changes in one beat, with the set's pick).
 */
export interface Moves {
  exit?: { break?: SlowHandOver | Own; return?: MediumHandOver | Own; phrase?: MediumHandOver | Own };
  arrive?: { drop?: HardHandOver | Own; break?: SlowHandOver | Own; return?: MediumHandOver | Own; phrase?: MediumHandOver | Own };
}

/** A scene that tells its own story (Frame.story): the page leaves its sound, its pace and its picture alone. */
export interface OwnStory {
  /**
   * What the page plays over the scene as its drop begins (the scene may set it anew at any time: it is read on the
   * drop's frame): one of the shared drop effects by name, 'any' for the page's pick, or 'own' when the scene draws the
   * whole bang itself (the page then adds no flash; its bloom and colour split still swell with the drop).
   */
  drop: HardHandOver | 'any' | 'own';
  /**
   * For a scene that draws the accents on the lines itself, every 32 beats (accent.ts): the page then draws none of its own over it, and hands it the accent in Frame.accent. It is
   * asked on the line's frame, before update(), and says whether its picture can show one that begins now: false while its own exit has it in the dark, and that one the page draws.
   */
  accent?: (f: Pick<Frame, 'own' | 'exit' | 'arrive' | 'moveBeats'>) => boolean;
}

/** The track a hint belongs to, at this moment: what the hint moves to, whichever track leads. */
export interface OwnTrack {
  /** Its levels, 0 to about 1.3, also while its fader is still low (from its waveform). 0 when it is not heard, or has no waveform. */
  low: number;
  mid: number;
  high: number;
  bpm: number;
  /** The beat it is at, on its own grid: how far through that beat (0 to 1), which of its bar it is (0 to 3), and which bar. When its deck is gone the beat runs on from there. */
  beatPos: number;
  beatPhase: number;
  beatInBar: number;
  bar: number;
  /** In this frame: a beat of its own, a bar line, and a kick (a beat whose lows are loud; none in its breakdown, and none when it is not heard). */
  onBeat: boolean;
  onBar: boolean;
  onKick: boolean;
}

/** What a hint is told each frame (hints.ts says when there is one, and how strong). */
export interface HintFrame {
  /** How much of it there is, 0 to 1: a coming one's rises from 0, a leaving one's falls from 1. At 0 nothing of it may be seen. */
  level: number;
  /** Its scene is the next one, or the one that has just left. */
  side: 'coming' | 'leaving';
  /** Seconds since this hint began, and this frame's. No beat counts from there: those are `own`'s. */
  t: number;
  dt: number;
  /** The page's sound: that of the track that leads, which is another one. What moves to a beat moves to `own`'s. */
  audio: AudioFrame;
  /** The hint's own track. */
  own: OwnTrack;
  /** The colours of the show on the screen. */
  colors: Colors;
}

/**
 * A few things a scene is known by, drawn over ANOTHER scene: while its track is being mixed in, and as it is mixed out.
 * The page draws `scene` with `camera` over the finished picture, before the bloom, without clearing and without depth.
 * Its shaders begin with GLSL_HINT (hints.ts), which has that picture to bend or to light. It is a few small things, never
 * the logo, and no more than a millisecond.
 */
export interface Hint {
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** It begins: as if never shown before. */
  enter(): void;
  update(h: HintFrame): void;
}

export interface Scene {
  name: string;
  kind: Kind;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Bloom amount this scene looks best with (0..2). */
  bloom: number;
  /**
   * How much of the page's colour split it takes: 1 (left out) is all of it, 0 only the lens's own fringe, which is
   * always there. It is a factor on all that swells: the beat's, the drop's and the plain story's. For a scene of small
   * bright points on black, which the split tears into a red, a green and a blue one near the edges. Read after
   * update(), so the scene may set it every frame.
   */
  split?: number;
  /** How it leaves and comes in (optional: a show that declares nothing gets the shared set). */
  moves?: Moves;
  /** Its own story, once it has one. Left out: the page tells the plain story over it (plain.ts). */
  story?: OwnStory;
  /** What it teases itself with over the scene before it and the one after it. Left out: nothing. */
  hint?: Hint;
  /**
   * Made for one track: it comes with that track (the pairing says which one that is) and by the operator's hand, and is
   * never picked by chance. So without decks it does not come by itself. Left out: it plays for any track without a scene.
   */
  bound?: boolean;
  /**
   * Fetches the files the scene is made of (left out: it is made of none). The page calls it once, as soon as the scenes
   * are built, and draws no frame of the scene before it has ended; when it fails the scene is left out of the show, and
   * the opening page says so (warmup.ts). It ends by itself within LOAD_WAIT, whatever happens (the page waits for that),
   * and puts nothing into the scene afterwards.
   */
  load?(): Promise<void>;
  enter(): void;
  update(f: Frame): void;
  resize(w: number, h: number): void;
}

/** Uniforms shared by every shader material (same objects, updated once). */
export const U = {
  uTime: { value: 0 },
  uBeats: { value: 0 },
  uPhase: { value: 0 }, // 0..1 within the live beat (the music's, not the scene's)
  uTravel: { value: 0 },
  uBeat: { value: 0 },
  uKick: { value: 0 },
  uBar: { value: 0 },
  uBass: { value: 0 },
  uMid: { value: 0 },
  uHigh: { value: 0 },
  uInt: { value: 0.6 },
  uDrop: { value: 0 },
  uVar: { value: 0 },
  // Frame.exit and Frame.arrive of the show being drawn (names no show's own uniform uses: GLSL_COMMON declares them)
  uShowExit: { value: 0 },
  uShowArrive: { value: 1 },
  // Frame.story of the show being drawn (feedStory)
  uChapter: { value: 0 },
  uChapterP: { value: 0 },
  uBuild: { value: 0 },
  uToDrop: { value: -1 },
  uDrops: { value: 0 },
  uVocal: { value: 0 },
  uRes: { value: new THREE.Vector2(1920, 1080) },
  uColA: { value: new THREE.Color() },
  uColB: { value: new THREE.Color() },
  uColC: { value: new THREE.Color() },
  uLogo: { value: null as THREE.Texture | null },
  uSdf: { value: null as THREE.Texture | null },
};

/** The story's uniforms. uBuild is p while the chapter is the build, else 0; uToDrop is -1 when no drop is known ahead. */
function feedStory(s: Readonly<Story>): void {
  U.uChapter.value = CHAPTERS.indexOf(s.chapter);
  U.uChapterP.value = s.p;
  U.uBuild.value = s.chapter === 'build' ? s.p : 0;
  U.uToDrop.value = s.toDrop === null ? -1 : s.toDrop;
  U.uDrops.value = s.drops;
  U.uVocal.value = s.vocal;
}
feedStory(STORY_AT_REST);

export function updateShared(f: Frame): void {
  const a = f.audio;
  U.uTime.value = f.t;
  U.uBeats.value = f.beats;
  U.uPhase.value = a.beatPhase;
  U.uTravel.value = f.travel;
  U.uBeat.value = a.beat * a.intensity;
  U.uKick.value = a.kick;
  U.uBar.value = a.barPhase;
  U.uBass.value = a.bass;
  U.uMid.value = a.mid;
  U.uHigh.value = a.high;
  U.uInt.value = a.intensity;
  U.uDrop.value = a.dropFlash;
  U.uVar.value = f.variant;
  U.uShowExit.value = f.exit;
  U.uShowArrive.value = f.arrive;
  feedStory(f.story);
  U.uColA.value.copy(f.colors.a);
  U.uColB.value.copy(f.colors.b);
  U.uColC.value.copy(f.colors.c);
}

export const GLSL_COMMON = /* glsl */ `
uniform float uTime, uBeats, uPhase, uTravel, uBeat, uKick, uBar, uBass, uMid, uHigh, uInt, uDrop, uVar;
uniform float uShowExit, uShowArrive; // Frame.exit and Frame.arrive of the show being drawn
// Frame.story: the chapter (0 intro, 1 groove, 2 breakdown, 3 build, 4 drop, 5 peak, 6 outro), 0..1 through it, 0..1
// through a build (0 outside one), beats to the next drop (-1: not known), drops so far, a voice 0..1
uniform float uChapter, uChapterP, uBuild, uToDrop, uDrops, uVocal;
uniform vec2 uRes;
uniform vec3 uColA, uColB, uColC;
uniform sampler2D uLogo;
#define PI 3.14159265
#define TAU 6.28318531

// Logo lookup. p in "logo space": the logo spans x -1..1, y -0.25..0.25.
// .x = crisp coverage, .y = soft glow. Zero outside the logo's box.
vec2 logo(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
  return texture2D(uLogo, uv).rg;
}
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// Forward motion: steady travel plus a shove on every beat when the kick is in (on the live beat,
// wherever between two beats the scene began)
float journey() {
  float fb = uPhase;
  return uTravel + (1.0 - pow(1.0 - fb, 3.0) - fb) * clamp(uInt, 0.0, 1.0);
}
vec3 pal(float t) {
  t = fract(t);
  return t < 0.333 ? mix(uColA, uColB, t * 3.0) : t < 0.666 ? mix(uColB, uColC, (t - 0.333) * 3.0) : mix(uColC, uColA, (t - 0.666) * 3.0);
}
`;

/** A fullscreen fragment-shader scene. */
export class ShaderScene implements Scene {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  material: THREE.ShaderMaterial;
  uSeed = { value: 0 };
  split?: number;
  moves?: Moves;
  story?: OwnStory;

  constructor(
    public name: string,
    public kind: Kind,
    public bloom: number,
    frag: string,
  ) {
    this.material = new THREE.ShaderMaterial({
      uniforms: Object.assign({ uSeed: this.uSeed }, U),
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: GLSL_COMMON + 'uniform float uSeed; varying vec2 vUv;\n' + frag,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  enter(): void { this.uSeed.value = Math.floor(Math.random() * 1000); }
  update(_f: Frame): void { /* everything happens in the shader */ }
  resize(_w: number, _h: number): void { /* uRes is shared */ }
}
