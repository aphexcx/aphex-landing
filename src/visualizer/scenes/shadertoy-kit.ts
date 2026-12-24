// The Shadertoy kit: runs a ported Shadertoy shader (Common, Buffers A-D, Cube A, Image) as a scene.
// A port describes its passes and channels; the kit makes the targets, runs the passes in
// Shadertoy's order with Shadertoy's uniforms, and shows the Image pass at the page's levels.
// The interface for ports: artifacts/aphex-landing/briefs-20261128/shadertoy-kit-interface.md

import * as THREE from 'three';
import { AudioFrame } from '../audio';
import { Frame, Kind, Scene, U } from '../scene';
import { pageRenderer } from './kit';

export type PassId = 'A' | 'B' | 'C' | 'D' | 'cube' | 'image';
export type Stock = 'sound' | 'keyboard' | 'logo' | 'logo-sdf'
  | 'grey-noise-small' | 'grey-noise-medium' | 'rgba-noise-small' | 'rgba-noise-medium';
export type Source = PassId | Stock;
export type Filter = 'nearest' | 'linear' | 'mipmap';
export type Wrap = 'clamp' | 'repeat';
export type TimeMode = 'seconds' | 'travel';

export interface ChannelDesc {
  source: Source;
  filter?: Filter; // default 'linear'
  wrap?: Wrap;     // default 'clamp'
  vflip?: boolean; // default true; only the noise textures use it
}

export interface PassDesc {
  id: PassId;
  glsl: string;
  channels?: { 0?: ChannelDesc; 1?: ChannelDesc; 2?: ChannelDesc; 3?: ChannelDesc };
  time?: TimeMode;
  float?: 'half' | 'full';
}

export interface ShadertoyDesc {
  name: string;
  kind: Kind;
  bloom: number;
  passes: PassDesc[];
  common?: string;
  time?: TimeMode;    // default 'seconds'
  scale?: number;     // inner resolution / the page's; default 1
  maxPixels?: number; // cap on inner width * height; default 1920 * 1080
  cubeSize?: number;  // default 1024
  uniforms?: { [name: string]: THREE.IUniform };
  onFrame?: (f: Frame, scene: ShadertoyScene) => void;
}

/** What the kit needs of the page's renderer (THREE.WebGLRenderer has all of it). */
export interface KitRenderer {
  autoClear: boolean;
  setRenderTarget(target: THREE.WebGLRenderTarget | null, activeCubeFace?: number): void;
  setClearColor(color: THREE.ColorRepresentation, alpha?: number): void;
  clear(color?: boolean, depth?: boolean, stencil?: boolean): void;
  render(scene: THREE.Object3D, camera: THREE.Camera): void;
  compile(scene: THREE.Object3D, camera: THREE.Camera): unknown;
  extensions: { has(name: string): boolean };
  properties: { get(object: object): unknown };
  domElement?: { addEventListener(type: string, listener: () => void): void }; // the canvas
}

const ORDER: PassId[] = ['A', 'B', 'C', 'D', 'cube', 'image'];
const STOCK: Stock[] = ['sound', 'keyboard', 'logo', 'logo-sdf', 'grey-noise-small', 'grey-noise-medium', 'rgba-noise-small', 'rgba-noise-medium'];
const FILTER_RANK: Filter[] = ['nearest', 'linear', 'mipmap'];

/** The inner (render) size: the page's size times scale, shrunk to fit maxPixels. */
export function innerSize(w: number, h: number, scale: number, maxPixels: number): [number, number] {
  let iw = Math.max(1, Math.round(w * scale));
  let ih = Math.max(1, Math.round(h * scale));
  if (iw * ih > maxPixels) {
    const k = Math.sqrt(maxPixels / (iw * ih));
    iw = Math.max(1, Math.floor(iw * k));
    ih = Math.max(1, Math.floor(ih * k));
  }
  return [iw, ih];
}

// ---- Levels ----
// main.ts's final pass shows a scene's value x as toSRGB(aces(x * exposure)), exposure = 0.75 + 0.2 * intensity.
// Shadertoy shows fragColor as the display value itself. The kit writes the x that comes out as that value.
const LEVELS_TOP = 0.98; // the brightest linear value aimed for: keeps white finite for the bloom

function acesInverse(y: number): number {
  const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y;
  return (-b + Math.sqrt(b * b + 0.56 * a * y)) / (2 * a);
}
/** What the kit writes for Shadertoy display value v (0..1) at the given intensity. The GLSL below is the same sum. */
export function displayToPage(v: number, intensity: number): number {
  const c = Math.min(1, Math.max(0, v));
  const lin = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return acesInverse(Math.min(lin, LEVELS_TOP)) / (0.75 + 0.2 * intensity);
}

const QUAD_VS = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SHOW_FS = /* glsl */ `
precision highp float;
uniform sampler2D aphexImage;
uniform float aphexInt;
in vec2 vUv;
out vec4 aphexFragColor;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 acesInverse(vec3 y) { vec3 a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y; return (-b + sqrt(b * b + 0.56 * a * y)) / (2.0 * a); }
void main() {
  vec3 c = texture(aphexImage, vUv).rgb; // display values 0..1: the image pass clamps
  // The NaN/Inf guard reads the stored picture, here. Compiled into a port's own program after its mainImage,
  // it fired on intermediate NaNs the port's own clamp hides, and blacked NIXIE's tubes (ANGLE Metal).
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  c = min(toLinear(clamp(c, 0.0, 1.0)), ${LEVELS_TOP.toFixed(2)});
  aphexFragColor = vec4(acesInverse(c) / (0.75 + 0.2 * aphexInt), 1.0);
}`;

// What every pass gets in front of the port's code: Shadertoy's header, then the page's values.
function header(cube: boolean[]): string {
  let ch = '';
  for (let i = 0; i < 4; i++) ch += 'uniform ' + (cube[i] ? 'samplerCube' : 'sampler2D') + ' iChannel' + i + ';\n';
  return /* glsl */ `precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
precision mediump sampler3D;
#define HW_PERFORMANCE 1
uniform vec3 iResolution;
uniform float iTime;
uniform float iTimeDelta;
uniform float iFrameRate;
uniform int iFrame;
uniform float iChannelTime[4];
uniform vec3 iChannelResolution[4];
uniform vec4 iMouse;
uniform vec4 iDate;
uniform float iSampleRate;
${ch}
uniform float aphexTime, aphexBeats, aphexTravel, aphexBeat, aphexKick, aphexBar, aphexBass, aphexMid, aphexHigh, aphexInt, aphexDrop, aphexVar;
uniform float aphexExit, aphexArrive; // Frame.exit and Frame.arrive (a change of show: transitions-interface.md)
uniform float aphexChapter, aphexChapterP, aphexBuild, aphexToDrop, aphexDrops, aphexVocal; // Frame.story, as GLSL_COMMON's uChapter...
uniform vec3 aphexColA, aphexColB, aphexColC;
uniform sampler2D aphexLogoTex, aphexSdfTex;
// p in logo space: x -1..1, y -0.25..0.25. Returns (crisp, glow), 0 outside the logo's box.
vec2 aphexLogo(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
  return texture(aphexLogoTex, uv).rg;
}
// Signed distance to the logo in logo units, negative inside; exact within 0.125 of the edge.
float aphexLogoDist(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  vec2 q = clamp(uv, 0.0, 1.0);
  return (texture(aphexSdfTex, q).r - 0.5) * 0.25 + length((uv - q) * vec2(2.0, 0.5));
}
float aphexJourney() {
  float fb = fract(aphexBeats);
  return aphexTravel + (1.0 - pow(1.0 - fb, 3.0) - fb) * clamp(aphexInt, 0.0, 1.0);
}
vec3 aphexPal(float t) {
  t = fract(t);
  return t < 0.333 ? mix(aphexColA, aphexColB, t * 3.0) : t < 0.666 ? mix(aphexColB, aphexColC, (t - 0.333) * 3.0) : mix(aphexColC, aphexColA, (t - 0.666) * 3.0);
}
`;
}

// The code after a port's uses aphex names only, so a port's macro (#define c ...) cannot rewrite it.
const BUFFER_MAIN = /* glsl */ `
out vec4 aphexFragColor;
void main() { vec4 aphexColor = vec4(0.0); mainImage(aphexColor, gl_FragCoord.xy); aphexFragColor = aphexColor; }`;

// The Image pass stores what Shadertoy would show (display values, clamped) before the kit filters it up.
// No NaN guard here: see SHOW_FS.
const IMAGE_MAIN = /* glsl */ `
out vec4 aphexFragColor;
void main() {
  vec4 aphexColor = vec4(0.0);
  mainImage(aphexColor, gl_FragCoord.xy);
  aphexFragColor = vec4(clamp(aphexColor, 0.0, 1.0).rgb, 1.0);
}`;

// Face directions as the GL cube map defines them (the same as Shadertoy's Cube A corners).
const CUBE_MAIN = /* glsl */ `
uniform int aphexCubeFace;
out vec4 aphexFragColor;
void main() {
  vec2 aphexSt = gl_FragCoord.xy / iResolution.xy * 2.0 - 1.0;
  vec3 aphexDir = aphexCubeFace == 0 ? vec3(1.0, -aphexSt.y, -aphexSt.x)
         : aphexCubeFace == 1 ? vec3(-1.0, -aphexSt.y, aphexSt.x)
         : aphexCubeFace == 2 ? vec3(aphexSt.x, 1.0, aphexSt.y)
         : aphexCubeFace == 3 ? vec3(aphexSt.x, -1.0, -aphexSt.y)
         : aphexCubeFace == 4 ? vec3(aphexSt.x, -aphexSt.y, 1.0)
         : vec3(-aphexSt.x, -aphexSt.y, -1.0);
  vec4 aphexColor = vec4(0.0);
  mainCubemap(aphexColor, gl_FragCoord.xy, vec3(0.0), normalize(aphexDir));
  aphexFragColor = aphexColor;
}`;

// ---- Stock textures, made in code (shared by every kit scene) ----

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shadertoy's noise textures. RGBA: G at (x, y) = R at (x-37, y-17), A likewise from B, in image rows (iq's layout). */
export function noiseData(size: number, rgba: boolean, vflip: boolean): Uint8Array {
  const r = rng(rgba ? 0x1f123bb5 + size : 0x5a17c0de + size);
  const img = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(r() * 256);
    img[i * 4] = v;
    img[i * 4 + 2] = rgba ? Math.floor(r() * 256) : v;
    img[i * 4 + 1] = v;
    img[i * 4 + 3] = 255;
  }
  if (rgba) {
    const m = size - 1;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const s = (((y - 17) & m) * size + ((x - 37) & m)) * 4;
        img[(y * size + x) * 4 + 1] = img[s];
        img[(y * size + x) * 4 + 3] = img[s + 2];
      }
    }
  }
  if (!vflip) return img;
  const out = new Uint8Array(img.length);
  const row = size * 4;
  for (let y = 0; y < size; y++) out.set(img.subarray((size - 1 - y) * row, (size - y) * row), y * row);
  return out;
}

function applySampler(t: THREE.Texture, filter: Filter, wrap: Wrap): void {
  t.minFilter = filter === 'nearest' ? THREE.NearestFilter : filter === 'linear' ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.magFilter = filter === 'nearest' ? THREE.NearestFilter : THREE.LinearFilter;
  t.generateMipmaps = filter === 'mipmap';
  t.wrapS = t.wrapT = wrap === 'repeat' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
}

const stockCache: { [key: string]: THREE.DataTexture } = {};
function stockTexture(s: Stock, filter: Filter, wrap: Wrap, vflip: boolean): THREE.DataTexture {
  if (s === 'sound') return sound.tex;
  const key = s + '|' + filter + '|' + wrap + '|' + vflip;
  if (stockCache[key]) return stockCache[key];
  let tex: THREE.DataTexture;
  if (s === 'keyboard') {
    tex = new THREE.DataTexture(new Uint8Array(256 * 3), 256, 3, THREE.RedFormat, THREE.UnsignedByteType);
    filter = 'nearest';
  } else {
    const size = s === 'grey-noise-small' || s === 'rgba-noise-small' ? 64 : 256;
    tex = new THREE.DataTexture(noiseData(size, s === 'rgba-noise-small' || s === 'rgba-noise-medium', vflip), size, size);
  }
  applySampler(tex, filter, wrap);
  tex.needsUpdate = true;
  stockCache[key] = tex;
  return tex;
}

const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLACK.needsUpdate = true;

// ---- The sound texture: Shadertoy's 512x2 microphone texture, made from what the page already measures ----

function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function bump(x: number, c: number, w: number): number { const d = (x - c) / w; return Math.exp(-d * d); }

/**
 * Fills a 512x2 R8 image: row 0 a plausible spectrum (bins linear in frequency up to 22 kHz, as
 * Shadertoy's 512-bin FFT), row 1 a waveform (128 = silence). `level` (0..1) fades it all out without signal.
 */
export function fillSound(out: Uint8Array, a: AudioFrame, level: number): void {
  const t = a.time;
  const k = Math.floor(t * 12), kf = t * 12 - k;
  const bass = Math.max(0, a.bass), mid = Math.max(0, a.mid), high = Math.max(0, a.high);
  const kick = Math.max(0, a.kick) * (0.4 + 0.6 * Math.min(1, a.intensity));
  const loud = level * (0.6 + 0.4 * Math.min(1, a.intensity));
  const present = Math.min(1, (bass + mid + high) / 1.5); // how much music there is: 0 in a silent room
  const floor = 0.12 * present;
  for (let i = 0; i < 512; i++) {
    const hz = (i + 0.5) * 22050 / 512;
    const o = Math.max(0, Math.log(hz / 40) / Math.LN2 / 9); // 0 at 40 Hz, 1 at 20 kHz
    const lows = bump(o, 0, 0.17) * (0.2 * present + 0.55 * bass + 0.45 * kick);
    const mids = bump(o, 0.5, 0.2) * (0.15 * present + 0.6 * mid + 0.1 * kick);
    const highs = bump(o, 0.82, 0.14) * (0.1 * present + 0.65 * high);
    const tilt = (1 - 0.45 * o) * (1 - smooth(0.88, 0.97, o));
    const shimmer = 0.85 + 0.3 * (hash(i + k * 512) * (1 - kf) + hash(i + (k + 1) * 512) * kf);
    const v = (lows + mids + highs + floor) * tilt * shimmer * loud;
    out[i] = Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  const ab = (0.35 * bass + 0.55 * kick) * loud, am = 0.25 * mid * loud, ah = 0.12 * high * loud;
  for (let i = 0; i < 512; i++) {
    const x = i / 512;
    const w = ab * Math.sin(6.2831853 * (0.7 * x + t * 0.9)) + am * Math.sin(6.2831853 * (11 * x + t * 3.1)) +
      ah * (hash(i * 7.3 + k) * 2 - 1);
    out[512 + i] = Math.max(0, Math.min(255, Math.round(128 + 127 * Math.max(-1, Math.min(1, w)))));
  }
}
function smooth(e0: number, e1: number, x: number): number { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

class SoundTexture {
  data = new Uint8Array(1024);
  tex = new THREE.DataTexture(this.data, 512, 2, THREE.RedFormat, THREE.UnsignedByteType);
  private last = -1;
  private level = 0;
  constructor() {
    applySampler(this.tex, 'linear', 'clamp');
    fillSound(this.data, { time: 0, bass: 0, mid: 0, high: 0, kick: 0, intensity: 0 } as AudioFrame, 0);
    this.tex.needsUpdate = true;
  }
  update(a: AudioFrame): void {
    if (a.time === this.last) return; // two kit scenes in one crossfade: once a frame
    this.last = a.time;
    this.level += ((a.hasSignal ? 1 : 0) - this.level) * Math.min(1, a.dt * 3);
    fillSound(this.data, a, this.level);
    this.tex.needsUpdate = true;
  }
}
const sound = new SoundTexture();

// ---- Passes ----

type Target = THREE.WebGLRenderTarget | THREE.WebGLCubeRenderTarget;

interface Channel {
  pass: PassRun | null;  // a pass of this scene
  stock: Stock | null;   // or a stock input
  tex: THREE.Texture | null; // the stock texture, when it is fixed
}

export class PassRun {
  targets: Target[] = [];
  latest = 0; // the target holding this pass's newest picture
  channels: Channel[] = [];
  filter: Filter = 'linear';
  wrap: Wrap = 'clamp';
  checked = false;
  scene = new THREE.Scene();
  material: THREE.RawShaderMaterial;
  u: {
    iResolution: { value: THREE.Vector3 };
    iTime: { value: number };
    iTimeDelta: { value: number };
    iChannelTime: { value: number[] };
    iChannelResolution: { value: THREE.Vector3[] };
    ch: Array<{ value: THREE.Texture | null }>;
    face: { value: number };
  };
  constructor(public id: PassId, public order: number, public feedback: boolean, public time: TimeMode,
    public full: boolean, glsl: string, cube: boolean[], shared: { [name: string]: THREE.IUniform }) {
    this.u = {
      iResolution: { value: new THREE.Vector3(1, 1, 1) },
      iTime: { value: 0 },
      iTimeDelta: { value: 0 },
      iChannelTime: { value: [0, 0, 0, 0] },
      iChannelResolution: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
      ch: [{ value: null }, { value: null }, { value: null }, { value: null }],
      face: { value: 0 },
    };
    const uniforms: { [name: string]: THREE.IUniform } = Object.assign({}, shared, {
      iResolution: this.u.iResolution, iTime: this.u.iTime, iTimeDelta: this.u.iTimeDelta,
      iChannelTime: this.u.iChannelTime, iChannelResolution: this.u.iChannelResolution,
      iChannel0: this.u.ch[0], iChannel1: this.u.ch[1], iChannel2: this.u.ch[2], iChannel3: this.u.ch[3],
      aphexCubeFace: this.u.face,
    });
    this.material = new THREE.RawShaderMaterial({
      name: 'shadertoy ' + id,
      glslVersion: THREE.GLSL3,
      uniforms,
      vertexShader: QUAD_VS,
      fragmentShader: header(cube) + glsl + (id === 'cube' ? CUBE_MAIN : id === 'image' ? IMAGE_MAIN : BUFFER_MAIN),
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const quad = new THREE.Mesh(QUAD, this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }
}

const QUAD = new THREE.PlaneGeometry(2, 2);
const EMPTY = new THREE.Scene(); // rendering it draws nothing; three then rebuilds a mipmapped target's mips

function fail(name: string, msg: string): Error { return new Error('shadertoy kit: ' + name + ': ' + msg); }

/** A Shadertoy shader as a page scene. See the interface for ports (top of this file). */
export class ShadertoyScene implements Scene {
  name: string;
  kind: Kind;
  bloom: number;
  split?: number;
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** iMouse as fractions of the inner size (z, w keep Shadertoy's sign meaning). Default 0: never clicked. */
  mouse = new THREE.Vector4(0, 0, 0, 0);
  uniforms: { [name: string]: THREE.IUniform };
  /** In Shadertoy's order: A, B, C, D, cube, image. */
  passes: PassRun[] = [];
  w = 0;
  h = 0;
  private image: PassRun;
  private show: THREE.RawShaderMaterial;
  private cubeSize: number;
  private scale: number;
  private maxPixels: number;
  private built = false;
  private compiled = false;
  private needsClear = true;
  private frame = 0;
  private travelSec = 0;
  private travelStep = 0;
  private lastTravel = -1;
  private fps = 60;
  private date = new Date();
  private usesSound = false;
  private failed = '';
  private s: {
    iFrame: { value: number }; iMouse: { value: THREE.Vector4 }; iDate: { value: THREE.Vector4 };
    iFrameRate: { value: number }; iSampleRate: { value: number };
  };

  constructor(private desc: ShadertoyDesc, private getRenderer: () => KitRenderer | null = function () { return pageRenderer; }) {
    this.name = desc.name;
    this.kind = desc.kind;
    this.bloom = desc.bloom;
    this.cubeSize = desc.cubeSize || 1024;
    this.scale = desc.scale || 1;
    this.maxPixels = desc.maxPixels || 1920 * 1080;
    this.uniforms = desc.uniforms || {};
    this.s = {
      iFrame: { value: 0 }, iMouse: { value: new THREE.Vector4() }, iDate: { value: new THREE.Vector4() },
      iFrameRate: { value: 60 }, iSampleRate: { value: 44100 },
    };
    const shared: { [name: string]: THREE.IUniform } = Object.assign({}, this.uniforms, this.s, {
      aphexTime: U.uTime, aphexBeats: U.uBeats, aphexTravel: U.uTravel, aphexBeat: U.uBeat, aphexKick: U.uKick,
      aphexBar: U.uBar, aphexBass: U.uBass, aphexMid: U.uMid, aphexHigh: U.uHigh, aphexInt: U.uInt,
      aphexDrop: U.uDrop, aphexVar: U.uVar, aphexExit: U.uShowExit, aphexArrive: U.uShowArrive,
      aphexChapter: U.uChapter, aphexChapterP: U.uChapterP, aphexBuild: U.uBuild, aphexToDrop: U.uToDrop, aphexDrops: U.uDrops, aphexVocal: U.uVocal,
      aphexColA: U.uColA, aphexColB: U.uColB, aphexColC: U.uColC,
      aphexLogoTex: U.uLogo, aphexSdfTex: U.uSdf,
    });

    // Check the description, then build the passes in Shadertoy's order
    const byId: { [id: string]: PassDesc } = {};
    desc.passes.forEach(function (p) {
      if (ORDER.indexOf(p.id) < 0) throw fail(desc.name, 'unknown pass ' + p.id);
      if (byId[p.id]) throw fail(desc.name, 'two passes named ' + p.id);
      byId[p.id] = p;
    });
    if (!byId.image) throw fail(desc.name, 'no image pass');
    desc.passes.forEach(function (p) {
      const ch = (p.channels || {}) as { [n: string]: ChannelDesc | undefined };
      Object.keys(ch).forEach(function (n) {
        const c = ch[n];
        if (!/^[0-3]$/.test(n)) throw fail(desc.name, 'pass ' + p.id + ' has channel ' + n + ' (0 to 3 only)');
        if (!c) return;
        if (c.source === 'image') throw fail(desc.name, 'pass ' + p.id + ' reads image (Shadertoy has no such input)');
        if (STOCK.indexOf(c.source as Stock) < 0 && !byId[c.source]) {
          throw fail(desc.name, 'pass ' + p.id + ' reads ' + c.source + ', which is not described');
        }
      });
    });
    const chOf = function (p: PassDesc, i: number): ChannelDesc | undefined {
      return (p.channels as { [n: number]: ChannelDesc | undefined } | undefined || {})[i];
    };
    const runs: { [id: string]: PassRun } = {};
    ORDER.forEach((id, order) => {
      const p = byId[id];
      if (!p) return;
      const cube: boolean[] = [];
      let feedback = false;
      for (let i = 0; i < 4; i++) {
        const c = chOf(p, i);
        cube.push(!!c && c.source === 'cube');
        if (c && c.source === id) feedback = true;
      }
      const run = new PassRun(id, order, feedback, p.time || desc.time || 'seconds', p.float === 'full',
        (desc.common ? desc.common + '\n' : '') + p.glsl, cube, shared);
      runs[id] = run;
      this.passes.push(run);
    });
    this.image = runs.image;

    // Wire the channels; one target has one sampler, so its readers settle on the most forgiving one
    const asked: { [id: string]: Array<{ filter: Filter; wrap: Wrap }> } = {};
    this.passes.forEach((run) => {
      const p = byId[run.id];
      for (let i = 0; i < 4; i++) {
        const c = chOf(p, i);
        const filter = (c && c.filter) || 'linear', wrap = (c && c.wrap) || 'clamp';
        if (!c) { run.channels.push({ pass: null, stock: null, tex: BLACK }); continue; }
        if (runs[c.source]) {
          run.channels.push({ pass: runs[c.source], stock: null, tex: null });
          (asked[c.source] = asked[c.source] || []).push({ filter, wrap });
          continue;
        }
        const stock = c.source as Stock;
        if (stock === 'sound') this.usesSound = true;
        const fixed = stock === 'logo' || stock === 'logo-sdf' ? null : stockTexture(stock, filter, wrap, c.vflip !== false);
        run.channels.push({ pass: null, stock, tex: fixed });
      }
    });
    Object.keys(asked).forEach((id) => {
      const list = asked[id], run = runs[id];
      let f = 0;
      list.forEach(function (a) { f = Math.max(f, FILTER_RANK.indexOf(a.filter)); });
      run.filter = FILTER_RANK[f];
      run.wrap = list.some(function (a) { return a.wrap === 'repeat'; }) ? 'repeat' : 'clamp';
      const differ = list.some(function (a) { return a.filter !== list[0].filter || a.wrap !== list[0].wrap; });
      if (differ) console.warn('shadertoy kit: ' + desc.name + ': readers of ' + id + ' ask for different samplers; using ' + run.filter + ', ' + run.wrap);
    });

    this.show = new THREE.RawShaderMaterial({
      name: 'shadertoy show',
      glslVersion: THREE.GLSL3,
      uniforms: { aphexImage: { value: null }, aphexInt: U.uInt },
      vertexShader: QUAD_VS,
      fragmentShader: SHOW_FS,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const quad = new THREE.Mesh(QUAD, this.show);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** The graphs this show renders by itself, one a pass: the page's warm-up compiles and checks them too. */
  passScenes(): THREE.Scene[] { return this.passes.map(function (p) { return p.scene; }); }

  enter(): void {
    this.needsClear = true;
    this.travelSec = 0;
    this.lastTravel = -1;
  }

  resize(w: number, h: number): void {
    const size = innerSize(w, h, this.scale, this.maxPixels);
    if (this.built && size[0] === this.w && size[1] === this.h) return;
    this.w = size[0];
    this.h = size[1];
    const r = this.getRenderer();
    if (!this.built) this.build(r);
    for (let i = 0; i < this.passes.length; i++) {
      const p = this.passes[i];
      if (p.id === 'cube') continue;
      for (let j = 0; j < p.targets.length; j++) p.targets[j].setSize(this.w, this.h);
      p.u.iResolution.value.set(this.w, this.h, 1);
    }
    this.needsClear = true;
    if (r && !this.compiled) {
      // Start every program compiling now (behind the intro), not on the scene's first frame in the set.
      // main.ts calls resize() outside its scene-error handler, so a throw here is kept for update(), which the page handles.
      this.compiled = true;
      for (let i = 0; i < this.passes.length; i++) {
        try {
          r.compile(this.passes[i].scene, this.camera);
        } catch (e) {
          this.failed = 'shadertoy kit: ' + this.name + ' pass ' + this.passes[i].id + ' failed to compile: ' + (e as Error).message;
          console.error(this.failed);
          return;
        }
      }
      r.compile(this.scene, this.camera);
    }
  }

  private build(r: KitRenderer | null): void {
    this.built = true;
    // A restored WebGL context comes back with every stored picture empty: start over as on enter,
    // so a port that seeds its state at iFrame == 0 seeds again
    if (r && r.domElement) r.domElement.addEventListener('webglcontextrestored', () => { this.needsClear = true; });
    const renderFloat = !!r && r.extensions.has('EXT_color_buffer_float');
    const filterFloat = !!r && r.extensions.has('OES_texture_float_linear');
    for (let i = 0; i < this.passes.length; i++) {
      const p = this.passes[i];
      const full = p.full && renderFloat && (p.filter === 'nearest' || filterFloat); // nearest readers need no float filtering
      const opts = { type: full ? THREE.FloatType : THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, samples: 0 };
      const n = p.feedback ? 2 : 1;
      for (let j = 0; j < n; j++) {
        const t: Target = p.id === 'cube'
          ? new THREE.WebGLCubeRenderTarget(this.cubeSize, opts)
          : new THREE.WebGLRenderTarget(this.w, this.h, opts);
        applySampler(t.texture, p.filter, p.id === 'cube' ? 'clamp' : p.wrap);
        p.targets.push(t);
      }
      if (p.id === 'cube') p.u.iResolution.value.set(this.cubeSize, this.cubeSize, 1);
    }
  }

  private setDate(): void {
    const d = this.date;
    d.setTime(Date.now());
    this.s.iDate.value.set(d.getFullYear(), d.getMonth(), d.getDate(),
      d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000);
  }

  update(f: Frame): void {
    if (this.failed) throw new Error(this.failed);
    const r = this.getRenderer();
    if (!r) throw fail(this.name, 'no renderer (scenes/kit.ts initEnv was not called)');
    if (!this.built) this.resize(U.uRes.value.x, U.uRes.value.y);
    if (this.desc.onFrame) this.desc.onFrame(f, this);

    // Time: seconds since entry, and the director's travel turned into seconds (it never runs backwards)
    const a = f.audio;
    this.travelStep = 0;
    if (this.lastTravel >= 0 && f.travel > this.lastTravel) this.travelStep = (f.travel - this.lastTravel) * 60 / a.bpm;
    this.lastTravel = f.travel;
    this.travelSec += this.travelStep;
    if (f.dt > 0) this.fps += (1 / f.dt - this.fps) * 0.05;
    this.s.iFrameRate.value = this.fps;
    this.setDate();
    this.s.iMouse.value.set(this.mouse.x * this.w, this.mouse.y * this.h, this.mouse.z * this.w, this.mouse.w * this.h);
    if (this.usesSound) sound.update(a);

    const autoClear = r.autoClear;
    r.autoClear = false;
    try {
      if (this.needsClear) this.clear(r);
      this.s.iFrame.value = this.frame;
      for (let i = 0; i < this.passes.length; i++) this.run(r, this.passes[i], f);
    } finally {
      r.autoClear = autoClear;
    }
    this.show.uniforms.aphexImage.value = this.image.targets[this.image.latest].texture;
    this.frame++;
  }

  private clear(r: KitRenderer): void {
    this.needsClear = false;
    this.frame = 0;
    r.setClearColor(0x000000, 0);
    for (let i = 0; i < this.passes.length; i++) {
      const p = this.passes[i];
      for (let j = 0; j < p.targets.length; j++) {
        const faces = p.id === 'cube' ? 6 : 1;
        for (let face = 0; face < faces; face++) {
          r.setRenderTarget(p.targets[j] as THREE.WebGLRenderTarget, face);
          r.clear(true, false, false);
          // three rebuilds a mipmapped target's mips after a render: the stale levels of the last visit go too
          if (face === faces - 1 && p.targets[j].texture.generateMipmaps) r.render(EMPTY, this.camera);
        }
      }
    }
  }

  private run(r: KitRenderer, p: PassRun, f: Frame): void {
    const time = p.time === 'travel' ? this.travelSec : f.t;
    p.u.iTime.value = time;
    p.u.iTimeDelta.value = p.time === 'travel' ? this.travelStep : f.dt;
    for (let i = 0; i < 4; i++) {
      const c = p.channels[i];
      let tex: THREE.Texture | null = c.tex;
      let w = 0, h = 0; // an empty channel reports 0, as on Shadertoy
      if (c.pass) {
        tex = c.pass.targets[c.pass.latest].texture;
        w = c.pass.id === 'cube' ? this.cubeSize : this.w;
        h = c.pass.id === 'cube' ? this.cubeSize : this.h;
      } else if (c.stock) {
        if (c.stock === 'logo') tex = U.uLogo.value || BLACK;
        else if (c.stock === 'logo-sdf') tex = U.uSdf.value || BLACK;
        const img = tex && (tex.image as { width?: number; height?: number } | null);
        w = img && img.width || 0;
        h = img && img.height || 0;
      }
      p.u.ch[i].value = tex;
      p.u.iChannelResolution.value[i].set(w, h, w > 0 ? 1 : 0);
      p.u.iChannelTime.value[i] = c.stock === 'sound' ? time : 0; // only a playing input has a playback time
    }
    const write = p.feedback ? 1 - p.latest : p.latest;
    const target = p.targets[write];
    if (p.id === 'cube') {
      for (let face = 0; face < 6; face++) {
        p.u.face.value = face; // uploaded on each render(): three resets its current material after every render
        r.setRenderTarget(target as THREE.WebGLRenderTarget, face);
        r.render(p.scene, this.camera);
      }
    } else {
      r.setRenderTarget(target as THREE.WebGLRenderTarget);
      r.render(p.scene, this.camera);
    }
    p.latest = write;
    if (!p.checked) {
      p.checked = true;
      const prop = r.properties.get(p.material) as { currentProgram?: { diagnostics?: { runnable: boolean } } } | undefined;
      const diag = prop && prop.currentProgram && prop.currentProgram.diagnostics;
      if (diag && !diag.runnable) {
        this.failed = 'shadertoy kit: ' + this.name + ' pass ' + p.id + ' failed to compile (the GL error is logged above)';
        console.error(this.failed);
        throw new Error(this.failed);
      }
    }
  }
}
