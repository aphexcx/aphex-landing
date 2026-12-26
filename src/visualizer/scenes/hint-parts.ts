// What several scenes' hints (hints.ts) are made of: quads drawn many times, and solid things that take their light from the
// picture behind them.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { pageRenderer } from './kit';

/** One quad from -1 to 1, drawn `count` times; `per`: numbers of each copy's own. */
export function quads(count: number, per: Record<string, [Float32Array, number]> = {}): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const k of Object.keys(per)) g.setAttribute(k, new THREE.InstancedBufferAttribute(per[k][0], per[k][1]));
  g.instanceCount = count;
  return g;
}

/** A run of numbers from 0 to 1 that is always the same one. */
export function numbers(seed: number): () => number {
  let s = seed;
  return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
/** 0 to 1, quick at first and soft at the end. */
export function landing(x: number): number { const y = 1 - clamp01(x); return 1 - y * y * y; }

/** The colours of the show on the screen for things that glow, and the picture as polished metal shows it. */
export const PARTS = /* glsl */ `
/** A colour at full strength, its light held back, so that every palette glows alike. */
vec3 hue(vec3 c) { vec3 n = c / max(max(c.r, max(c.g, c.b)), 0.02); return n * min(1.0, 0.36 / max(lum(n), 0.01)); }
float sq(float x) { return x * x; }
/** The alpha that leaves no more than most of the picture's light at uv: what glows there can be many times brighter than white. */
float hold(vec2 uv, float most) { return 1.0 - min(1.0, most / max(lum(behind(uv, 3.0)), 1e-3)); }
vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 back(vec4 q, vec3 v) { return turned(vec4(-q.xyz, q.w), v); }
/** What chrome with normal n shows at \`at\` (0..1 of the picture): the picture about it, drawn together as a bent mirror does, and a long lamp over it. */
vec3 chrome(vec2 at, vec3 n, float lod) {
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  vec3 see = behind(mix(at, vec2(0.5), 0.35) + r.xy * vec2(0.30, 0.42) * (1.0 - 0.35 * r.z), lod), room = behind(vec2(0.5), 7.0);
  see = see / (1.0 + 0.45 * see);
  float lamp = exp(-sq((r.y - 0.42) / 0.10)) + 0.5 * exp(-sq((r.y + 0.30) / 0.05)), dark = 0.45 + 0.55 * smoothstep(-0.55, 0.15, r.y);
  return see * dark * 0.85 + (min(room, 1.2) * 0.75 + 0.095) * lamp + 0.010;
}
`;

/** For the shaders of what stands in an Aside: its place on the screen (0..1), for the picture behind it. */
export const ASIDE = /* glsl */ `
uniform vec4 uAside;   // the aside's middle on the screen and half its size, in heights of the picture from the picture's middle
vec2 onScreen(vec3 w) { return (uAside.xy + w.xy) * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5; }
`;
const ASIDE_VS = ASIDE + /* glsl */ `
uniform float uOn;
varying vec2 vAt;
void main() {
  vAt = position.xy * 0.5 + 0.5;
  gl_Position = uOn > 0.0 ? vec4((onScreen(vec3(position.xy * uAside.zw, 0.0)) - 0.5) * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const ASIDE_FS = /* glsl */ `
uniform sampler2D uDrawn;
uniform float uOn;
varying vec2 vAt;
void main() { gl_FragColor = texture2D(uDrawn, vAt) * uOn; }`;

/**
 * Solid things. A hint has no depth, so they are drawn into a picture of their own first, with depth and smooth edges, and
 * that is laid on a part of the screen: `sheet` goes into the hint's scene. In `scene` a unit is a height of the picture,
 * from the aside's middle, x right, y up, z towards us.
 */
export class Aside {
  readonly scene = new THREE.Scene();
  readonly sheet: THREE.Mesh;
  /** Its middle on the screen and half its size (ASIDE). */
  readonly at: THREE.Vector4;
  /** How much of it there is, 0 to 1. */
  readonly on = { value: 0 };
  private uAside: THREE.IUniform;
  private eye: THREE.OrthographicCamera;
  private drawn: THREE.WebGLRenderTarget;
  private clear = new THREE.Color();

  /** Half its width and height, in heights of the picture, and how many pixels a height of the picture has in it. */
  constructor(wide: number, high: number, sharp: number) {
    this.at = new THREE.Vector4(0, 0, wide, high);
    this.uAside = { value: this.at };
    this.eye = new THREE.OrthographicCamera(-wide, wide, high, -high, 0.1, 20);
    this.eye.position.z = 10;
    this.drawn = new THREE.WebGLRenderTarget(Math.round(2 * wide * sharp), Math.round(2 * high * sharp), { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.sheet = new THREE.Mesh(quads(1), hintMaterial(ASIDE_VS, ASIDE_FS, { uAside: this.uAside, uOn: this.on, uDrawn: { value: this.drawn.texture } }));
    this.sheet.frustumCulled = false;
  }

  /** What was drawn last: light times how much it covers, and that. */
  get picture(): THREE.Texture { return this.drawn.texture; }

  /** One more thing in it. `light`: it only adds light, and hides nothing. */
  add(shape: THREE.BufferGeometry, vertex: string, fragment: string, own: { [name: string]: THREE.IUniform }, light = false): THREE.Mesh {
    const m = hintMaterial(ASIDE + vertex, ASIDE + fragment, Object.assign({ uAside: this.uAside }, own));
    m.depthTest = true;
    if (!light) { m.depthWrite = true; m.transparent = false; m.blending = THREE.NoBlending; }
    const mesh = new THREE.Mesh(shape, m);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** Draws it, as it is now (a hint's update() ends with this). */
  draw(): void {
    const r = pageRenderer;
    if (!r || this.on.value <= 0) return; // (a test has no page)
    const back = r.getRenderTarget(), alpha = r.getClearAlpha(), auto = r.autoClear;
    r.getClearColor(this.clear);
    r.setRenderTarget(this.drawn); r.setClearColor(0x000000, 0); r.autoClear = true;
    r.render(this.scene, this.eye);
    r.setRenderTarget(back); r.setClearColor(this.clear, alpha); r.autoClear = auto;
  }
}
