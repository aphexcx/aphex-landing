// What several scenes' hints (hints.ts) are made of: quads drawn many times, and solid things that take their light from the
// picture behind them.

import * as THREE from 'three';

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
