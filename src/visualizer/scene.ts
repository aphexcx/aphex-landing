// Scene contract + shared uniforms/GLSL for the visualizer.

import * as THREE from 'three';
import { AudioFrame } from './audio';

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
  colors: Colors;
  variant: number; // bumps every phrase; scenes use it to change camera etc.
}

/** peak = hype scenes for when the kick is in; break = restful scenes for breakdowns. */
export type Kind = 'peak' | 'break' | 'both';

export interface Scene {
  name: string;
  kind: Kind;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Bloom amount this scene looks best with (0..2). */
  bloom: number;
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
  uRes: { value: new THREE.Vector2(1920, 1080) },
  uColA: { value: new THREE.Color() },
  uColB: { value: new THREE.Color() },
  uColC: { value: new THREE.Color() },
  uLogo: { value: null as THREE.Texture | null },
  uSdf: { value: null as THREE.Texture | null },
};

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
  U.uColA.value.copy(f.colors.a);
  U.uColB.value.copy(f.colors.b);
  U.uColC.value.copy(f.colors.c);
}

export const GLSL_COMMON = /* glsl */ `
uniform float uTime, uBeats, uPhase, uTravel, uBeat, uKick, uBar, uBass, uMid, uHigh, uInt, uDrop, uVar;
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
