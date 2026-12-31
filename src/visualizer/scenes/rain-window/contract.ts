// What the parts of Rain Window share (rain-window.ts puts them together): the measures of the window and of the place
// outside, the light, the wind, and what a part is.
//
// Two spaces. THE ROOM: the glass is the plane z = 0, the room is z > 0, one unit is a hand's width (10 cm). OUTSIDE:
// metres, the window at the origin, x to the right, y up from the ground under the window, the lake at z < 0. The outside
// has a camera of its own (Kit.outside) that turns with the room's and stands where uStand says.

import * as THREE from 'three';
import { Frame, U } from '../../scene';
import { Story } from '../../story';
import type { Look } from '../rain-window';
import { Stock } from './stock';

export function c01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
export function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
export const TAU = Math.PI * 2;

// ---- The window (room units)
/** The opening in the wall: left, right, bottom, top. */
export const WIN = [-8.6, 8.6, -4.2, 4.4];
/** The posts between the middle pane and the two casements, and the bar under the top lights. */
export const POST = 4.55, BAR = 3.15;
/** The sheet the film remembers: half its width, half its height. */
export const SHEET = [8.8, 4.4];
/** The word on the glass: its middle, and half its width. */
export const WORD_Y = 0.5, WORD_W = 2.6;
/** Where the window is struck. */
export const BLOW = [0.45, 0.30];
/** The one ray of sun that finds the photograph: which way it comes from (past the post, through the middle pane; from where the camera then stands it points at the notch the sun comes over). */
export const RAY = [1.0, 0.95, -1.0];

// ---- The place outside (metres)
/** The lake's level. */
export const LAKE = -1.15;
/** How far off our shore is, straight ahead of x. */
export function shoreAt(x: number): number { return 24.6 + 2.4 * Math.sin(x * 0.10 + 0.8) + 0.9 * Math.sin(x * 0.27 + 2.0); }
/** How high the ground is: a meadow that falls to the shore, and on under the water. The same as groundAt() on the GPU. */
export function groundAt(x: number, z: number): number {
  const s = shoreAt(x), t = Math.max(-z, 0) / s, k = c01((1.15 - t) / 0.5);
  return (t < 1 ? LAKE * Math.pow(t, 1.6) : LAKE - (t - 1) * s * 0.13) + k * (0.06 * Math.sin(x * 0.60 + z * 0.35) + 0.04 * Math.sin(x * 1.10 - z * 0.80 + 2.0));
}
/** Is anything on the ground seen from so high up? From 0.33 on the deck of cloud has closed under us (sky.ts, AIR_FS). */
export function groundSeen(aloft: number): boolean { return aloft < 0.34; }
/** Where the tree stands. */
export const TREE = [7.0, -16.0];

/** What every shader outside knows: the ground, the wind, the light. Goes after GLSL_COMMON and WORLD. */
export const LIT = /* glsl */ `
uniform vec3 uStand;     // where the eye is, outside
uniform vec4 uGust;      // how far the wind has blown (m), how strong it is 0..1, how long ago the breeze's last front set out (beats: BREEZE), how wet everything is
uniform highp sampler2DShadow uShade;  // what the sun does not reach (its own view of the meadow and the tree)
uniform mat4 uShadeM;
#define LAKE ${LAKE.toFixed(3)}
float shoreAt(float x) { return 24.6 + 2.4 * sin(x * 0.10 + 0.8) + 0.9 * sin(x * 0.27 + 2.0); }
float groundAt(vec2 p) {
  float s = shoreAt(p.x), t = max(-p.y, 0.0) / s, k = clamp((1.15 - t) / 0.5, 0.0, 1.0);
  return (t < 1.0 ? LAKE * pow(t, 1.6) : LAKE - (t - 1.0) * s * 0.13) + k * (0.06 * sin(p.x * 0.60 + p.y * 0.35) + 0.04 * sin(p.x * 1.10 - p.y * 0.80 + 2.0));
}
/** The gusts that run over the land and the lake, from the left and from the water: 0 a lull to 1. */
float gustAt(vec2 p) {
  vec2 q = p * 0.16 - vec2(uGust.x, 0.45 * uGust.x) * 0.16;
  return uGust.y * smoothstep(0.25, 0.85, 0.65 * vnoise(q) + 0.35 * vnoise(q * 2.7 + 9.0));
}
/** normalize() that has an answer for a way of no length too: one pixel that is no number blackens the whole picture. */
vec3 unit(vec3 v) { return v / max(length(v), 1e-6); }
vec2 unit(vec2 v) { return v / max(length(v), 1e-6); }
vec3 sunWay() { return normalize(vec3(uSunAt.xy, -1.0)); }   // towards the sun: it stands over the lake, before us
/** How free the sun stands: 0 behind the clouds, 1 nothing before it. */
float sunFree() { return smoothstep(0.50, 0.85, uSunAt.w); }
/** While they break the clouds let it down in patches only, which travel over the land with the wind, more and wider ones the better the day; and the clouds themselves grow thin. */
float patchAt(vec2 p) {
  float free = sunFree();
  if (free >= 1.0) return 1.0;
  vec2 q = (p - vec2(1.3, 0.35) * uGust.x) * vec2(0.075, 0.105);
  float n = 0.68 * vnoise(q) + 0.32 * vnoise(q * 2.7 + 11.0), good = smoothstep(0.30, 0.90, uSky.x), at = mix(0.62, 0.16, good);
  return mix(mix(mix(0.08, 0.64, good), 1.0, smoothstep(at, at + 0.16, n)), 1.0, free);
}
/** 1 where the sun reaches p, 0 in the shade. */
float shadeAt(vec3 p) {
  vec4 q = uShadeM * vec4(p, 1.0);
  vec3 c = q.xyz / q.w * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return patchAt(p.xz);
  vec2 e = 1.2 / vec2(textureSize(uShade, 0));
  c.z -= 0.0012;
  return patchAt(p.xz) * 0.2 * (texture(uShade, c) + texture(uShade, c + vec3(e.x, 0.4 * e.y, 0.0)) + texture(uShade, c + vec3(-0.4 * e.x, e.y, 0.0)) + texture(uShade, c + vec3(-e.x, -0.4 * e.y, 0.0)) + texture(uShade, c + vec3(0.4 * e.x, -e.y, 0.0)));
}
/** The sky's own light on a surface that faces n: from above, from the bright band over the lake, back up from the ground. */
vec3 skyLight(vec3 n) {
  float up = n.y * 0.5 + 0.5, out_ = max(-n.z, 0.0);
  vec3 top = mix(uZenith * 2.2, uHaze, 0.45) * mix(0.72, 1.0, uSky.x);
  return (mix(uLand * 0.35, top, up) + uHaze * 0.28 * out_) * uEyes + uBolt.z * vec3(0.55, 0.62, 0.75) * (0.4 + 0.6 * up);
}
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
/**
 * A surface in this light. v: from it to the eye; ao: how open it lies; thin: how much light comes through it (a leaf, a
 * blade), in its own colour; shade: shadeAt() there. Wet (uGust.w), it is darker and it shines.
 */
vec3 lit(vec3 base, vec3 n, vec3 v, float rough, float ao, float thin, float shade) {
  float wet = uGust.w;
  base *= mix(1.0, 0.62, wet); rough = mix(rough, 0.28, 0.75 * wet);
  vec3 s = sunWay(), sun = uSunC * uSunAt.z * 2.6 * shade;
  float ns = dot(n, s), nv = max(dot(n, v), 0.02);
  vec3 col = base * (skyLight(n) * ao + sun * max(ns, 0.0));
  if (thin > 0.0) {                                      // the sun behind it, and the sky
    float to = max(dot(-v, s), 0.0);
    col += thin * base * vec3(1.25, 1.15, 0.45) * (sun * (max(-ns, 0.0) * 0.9 + 0.35 * pow(to, 6.0)) + skyLight(-n) * 0.35 * ao);
  }
  vec3 h = unit(s + v);
  float f = 0.04 + 0.96 * edgeOn(dot(h, v), 5.0), a = max(rough * rough, 0.02);
  col += sun * max(ns, 0.0) * min(ggx(max(dot(n, h), 0.0), a), 40.0) * f * 0.25 / max(mix(nv, 1.0, a) * mix(max(ns, 0.05), 1.0, a), 0.05);
  float edge = 0.04 + (1.0 - rough) * 0.6 * edgeOn(nv, 5.0);
  return col + skyLight(reflect(-v, n)) * edge * ao;
}
/** The air between: what is far off goes into the haze, sooner in the rain. */
vec3 hazed(vec3 col, vec3 p) {
  float d = distance(p, uStand);
  return mix(col, uHaze * mix(0.62, 0.9, uSky.x) + uBolt.z * 0.06, 1.0 - exp(-d * mix(0.0016, 0.0075, uAir.x)));
}
`;
/** What only a fragment can know. Goes after LIT. */
export const BUMP = /* glsl */ `
/** A normal map's bump in the frame the surface gives at p with the picture's place t (Mikkelsen's way: no tangents). */
vec3 bumped(vec3 n, vec3 p, vec2 t, vec2 b) {
  vec3 px = dFdx(p), py = dFdy(p); vec2 tx = dFdx(t), ty = dFdy(t);
  vec3 a = cross(py, n), c = cross(n, px), u = a * tx.x + c * ty.x, w = a * tx.y + c * ty.y;
  float k = inversesqrt(max(max(dot(u, u), dot(w, w)), 1e-20));
  return unit(n + (u * b.x + w * b.y) * k);
}
`;

/** What is so in this frame, for every part. */
export interface Now {
  f: Frame; story: Readonly<Story>; look: Readonly<Look>;
  /** Seconds and beats since the last frame; the weather's own seconds. */
  dt: number; beats: number; clock: number;
  /** The weather 0..1; the beat's swell 0..1; how much the music is there; how much sun there is, 0..1. */
  day: number; swell: number; intensity: number; sunny: number;
  /** Beats since the last kick struck the lake. */
  ring: number;
  /** A cut (a drop, the first frame): what glides stands at once where it belongs. Up in the storm after the third drop. */
  cut: boolean; finale: boolean;
  /** 0 out in the storm, 1 behind the glass; how fast the wind blows (m/s); how wet everything out there is 0..1. */
  through: number; wind: number; wet: number;
}

/** What the scene gives each part to build with. */
export interface Kit {
  /** GLSL_COMMON and the scene's WORLD: goes before every shader. */
  common: string;
  /** The uniforms of WORLD and LIT, and the page's (U): every material has them. */
  shared: { [name: string]: THREE.IUniform };
  /** The files (textures, models): asked for here, there once Scene.load() has ended. */
  stock: Stock;
  /** The outside's camera. */
  outside: THREE.PerspectiveCamera;
}

/** One part of the scene. What it puts where; every member may be left out. */
export interface Part {
  /** Drawn outside, in the picture seen through the glass, with Kit.outside: with depth, 4 samples. By renderOrder: 0 the sky, 1 the bolt, 2 the lake, 3 to 9 what stands on the land, 10 on the air before it. */
  outside?: THREE.Object3D[];
  /** What throws shade outside: the same geometry again with a material that needs only write depth. */
  shades?: THREE.Object3D[];
  /** Drawn in the room, over the glass, with the scene's camera. */
  room?: THREE.Object3D[];
  /** Every frame, before anything is drawn. */
  update?(n: Now): void;
  /** Passes of its own, drawn before the picture outside (`renderer` is the page's). Leave the renderer's target as it was. */
  draw?(renderer: THREE.WebGLRenderer, n: Now): void;
  /** What those passes draw: for the page's warm-up. */
  passes?: THREE.Object3D[];
  resize?(w: number, h: number): void;
  /** As if never shown before. */
  enter?(): void;
}

// ---- Small helpers for the parts
export const FULL_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** The same, as far off as anything can be: with BEHIND_ALL only what nothing stands before is worked out at all. */
export const FAR_VS = FULL_VS.replace('0.0, 1.0', '1.0, 1.0');
export function mat(kit: Kit, vs: string, fs: string, own: { [name: string]: THREE.IUniform } = {}, how: object = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, own, kit.shared, U), vertexShader: inside(vs === FULL_VS || vs === FAR_VS ? vs : kit.common + LIT + vs), fragmentShader: inside(kit.common + LIT + BUMP + fs) }, how));
}
/**
 * What the corners of a triangle hand to a pixel is taken inside the triangle. With four samples to a pixel the pixel's own
 * middle can lie outside it, and where a trunk turns away from us, seen nearly along its face, the normal there came out
 * thousands long: no number, and then a black picture.
 */
function inside(glsl: string): string { return glsl.replace(/\bvarying\b/g, 'centroid varying'); }
export function mesh(g: THREE.BufferGeometry, m: THREE.Material, order = 0): THREE.Mesh { const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = order; return q; }
export function full(m: THREE.Material, order = 0): THREE.Mesh { return mesh(new THREE.PlaneGeometry(2, 2), m, order); }
export function alone(...o: THREE.Object3D[]): THREE.Scene { const s = new THREE.Scene(); s.add(...o); return s; }
/** No depth asked and none written. */
export const PLAIN = { depthTest: false, depthWrite: false };
/** Behind everything that has been drawn: goes with FAR_VS, after what hides it. */
export const BEHIND_ALL = { depthTest: true, depthWrite: false };
/** Light on top of what is there. */
export const ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthTest: false, depthWrite: false };
/** Over what is there, its colour already times its alpha. */
export const OVER = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide };
export function target(w: number, h: number): THREE.WebGLRenderTarget { return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); }

export function merge(all: Array<{ g: THREE.BufferGeometry; part: number }>): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], tex: number[] = [], part: number[] = [], idx: number[] = [];
  all.forEach(function (a) {
    const at = pos.length / 3, p = a.g.getAttribute('position'), n = a.g.getAttribute('normal'), t = a.g.getAttribute('uv'), ix = a.g.index!;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); tex.push(t.getX(i), t.getY(i)); part.push(a.part); }
    for (let i = 0; i < ix.count; i++) idx.push(at + ix.getX(i));
    a.g.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}
/** `count` quads from -1 to 1 with buffers of their own, written each frame. */
export function quads(count: number, sizes: { [name: string]: number }): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  Object.keys(sizes).forEach(function (k) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * sizes[k]), sizes[k]);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, a);
  });
  g.instanceCount = 1;
  return g;
}
