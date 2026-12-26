// Shaderlamp's hint over another scene (Scene.hint, hints.ts): the living body it plays in. Veins grow into the picture from
// its left and right edge and branch as they go; on every beat of its own track light runs down them, inwards, to where the
// lamp will be. Blood cells drift by, and the corners close a little, like skin. As it leaves the veins draw back again.
//
// The veins are grown once, from a fixed run of numbers, as short round pieces, each a small quad; the picture lights them.

import * as THREE from 'three';
import { hintMaterial, hintQuad } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, numbers, PARTS, quads } from './hint-parts';

/** Where a vein comes in: which side, how high (half the picture's height is 1), which way (radians, 0 is straight in), how thick, and how long. */
const ROOTS = [
  { side: -1, y: 0.88, to: -0.42, w: 0.0345, l: 0.80 }, { side: -1, y: -0.46, to: 0.10, w: 0.0248, l: 0.52 }, { side: -1, y: -1.02, to: 0.55, w: 0.0300, l: 0.74 },
  { side: 1, y: 1.02, to: -0.55, w: 0.0300, l: 0.70 }, { side: 1, y: 0.34, to: -0.12, w: 0.0240, l: 0.50 }, { side: 1, y: -0.84, to: 0.40, w: 0.0345, l: 0.84 },
];
const STEP = 0.022, CELLS = 9;

/** The veins, piece by piece: from (x, y) to (x, y), x inwards from the edge; the side; how thick at both ends; how far from the root. */
function grow(): { ends: Float32Array; how: Float32Array; far: Float32Array; count: number } {
  const rnd = numbers(20261), ends: number[] = [], how: number[] = [], far: number[] = [];
  const branch = function (side: number, x: number, y: number, to: number, w: number, l: number, from: number, deep: number): void {
    const n = Math.max(3, Math.round(l / STEP));
    let bend = 0, a = to, next = 3 + Math.floor(rnd() * 4), hand = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      bend = bend * 0.86 + (rnd() - 0.5) * 0.17;
      a += bend - (a - to) * 0.045;
      const w0 = w * Math.pow(1 - i / n, 0.8) + 0.0012, w1 = w * Math.pow(1 - (i + 1) / n, 0.8) + 0.0012, x1 = x + Math.cos(a) * STEP, y1 = y + Math.sin(a) * STEP;
      ends.push(x, y, x1, y1); how.push(side, w0, w1, rnd()); far.push(from + i * STEP, from + (i + 1) * STEP);
      x = x1; y = y1;
      if (deep < 2 && --next === 0) {
        branch(side, x, y, a + hand * (0.45 + 0.45 * rnd()), w1 * (0.52 + 0.20 * rnd()), l * (1 - i / n) * (0.42 + 0.30 * rnd()), from + (i + 1) * STEP, deep + 1);
        hand = -hand;
        next = 3 + Math.floor(rnd() * (3 + deep * 3));
      }
    }
  };
  for (const r of ROOTS) branch(r.side, -0.02, r.y, r.to, r.w, r.l, 0, 0);
  return { ends: Float32Array.from(ends), how: Float32Array.from(how), far: Float32Array.from(far), count: how.length / 4 };
}

/** The body's own colours: flesh that takes a little of the show's colour. */
const FLESH = PARTS + /* glsl */ `
vec3 flesh() { return mix(vec3(0.70, 0.030, 0.028), hue(uHintB), 0.05); }
vec3 glowing() { return mix(vec3(1.0, 0.105, 0.040), hue(uHintB), 0.07); }
`;

const SKIN_FS = FLESH + /* glsl */ `
void main() {
  // the corners: thin skin, folded, that lets the picture through
  float asp = uHintRes.x / uHintRes.y; vec2 p = (vUv * 2.0 - 1.0) * vec2(asp, 1.0), k = abs(vUv * 2.0 - 1.0);
  float breath = 0.03 * sin(uHintBeats * 0.7854), edge = pow(pow(k.x, 5.0) + pow(k.y, 5.0), 0.2);
  float n = vnoise(p * 2.6 + vec2(0.0, uHintT * 0.05)), m = vnoise(p * 7.0 + 3.0 * n), at = smoothstep(1.04, 1.17, edge + 0.10 * (n - 0.5) + breath) * uHint;
  if (at < 0.004) discard;
  float fold = smoothstep(0.10, 0.0, abs(m - 0.5)), a = at * 0.62;
  vec3 c = flesh() * (0.020 + 0.30 * lum(min(behind(vUv, 5.0), 1.5)) + 0.06 * uHintBeat) * (0.5 + 0.8 * n) + flesh() * 0.05 * fold;
  gl_FragColor = vec4(c * a, a);
}`;

const VEIN_VS = /* glsl */ `
attribute vec4 ends, how; attribute vec2 far;
uniform float uReach;
varying vec2 vP; flat varying vec2 vB; flat varying vec2 vW; flat varying vec2 vF; flat varying float vS;
void main() {
  float asp = uHintRes.x / uHintRes.y, px = 2.0 / uHintRes.y;
  vec2 a = vec2(how.x * (asp - ends.x), ends.y), b = vec2(how.x * (asp - ends.z), ends.w), d = unit(b - a), g;
  // it is as thick as it has had time to grow
  float g0 = clamp((uReach - far.x) * 5.0, 0.0, 1.0), g1 = clamp((uReach - far.y) * 5.0, 0.0, 1.0);
  vW = vec2(how.y * g0, how.z * g1); vF = far; vS = how.w;
  float w = max(vW.x, vW.y) + 0.010, l = length(b - a);
  g = mix(a - d * w, b + d * w, position.x * 0.5 + 0.5) + vec2(-d.y, d.x) * position.y * w;
  vP = vec2(dot(g - a, d), dot(g - a, vec2(-d.y, d.x))); vB = vec2(l, how.x);
  gl_Position = g0 > 0.0 ? vec4(g.x / asp, g.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const VEIN_FS = FLESH + /* glsl */ `
uniform float uLive;       // how loud its own track's bass is, eased
varying vec2 vP; flat varying vec2 vB; flat varying vec2 vW; flat varying vec2 vF; flat varying float vS;
void main() {
  float s = clamp(vP.x / vB.x, 0.0, 1.0), w = mix(vW.x, vW.y, s), px = 2.0 / uHintRes.y, d = length(vP - vec2(s * vB.x, 0.0)), dist = mix(vF.x, vF.y, s);
  // a thin one is never thinner than a pixel, only fainter
  float wide = max(w, 0.7 * px), cover = smoothstep(wide + 0.7 * px, wide - 0.7 * px, d) * min(1.0, w / (0.7 * px));
  // light on its way in: it sets out from the edge on the beat
  float run = fract(uHintBeats - mix(vF.x, vF.y, vP.x / vB.x) * 1.15), pulse = exp(-run * 3.6) * smoothstep(0.0, 0.16, run) * 1.35 * (0.35 + 0.65 * uLive) * (1.0 - 0.45 * smoothstep(0.2, 0.9, dist));
  float across = clamp(vP.y / wide, -1.0, 1.0), up = sqrt(1.0 - across * across);
  vec2 uv = gl_FragCoord.xy / uHintRes;
  vec3 by = min(behind(uv, 4.5), 1.4), c = flesh() * (0.055 + 0.75 * lum(by)) * (0.30 + 0.70 * up) + by * 0.03 * up;
  c += (by * 0.5 + 0.05) * exp(-sq((across + 0.38) / 0.16)) * 0.55;                                  // wet
  c += (glowing() * (0.25 + 0.75 * up * up) + vec3(0.30, 0.16, 0.06) * pulse * up * up * up) * pulse;
  float halo = exp(-max(d - wide, 0.0) / 0.0032) * smoothstep(wide + 0.010, wide + 0.003, d) * pulse * 0.20 * min(1.0, w / 0.004);
  if (cover + halo < 0.004) discard;
  gl_FragColor = vec4(c * cover + glowing() * halo * (1.0 - cover), cover * 0.94);
}`;

const CELL_VS = /* glsl */ `
uniform vec4 uCell[${CELLS}], uSpin[${CELLS}];   // where, how large, how much of it; how it lies (an angle), how far it is tipped, how much out of focus
varying vec2 vP; flat varying int vI;
void main() {
  vI = gl_InstanceID; vec4 c = uCell[vI]; vP = position.xy * 1.5;
  gl_Position = c.w > 0.003 ? vec4((c.x + vP.x * c.z) * uHintRes.y / uHintRes.x, c.y + vP.y * c.z, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const CELL_FS = FLESH + /* glsl */ `
uniform vec4 uCell[${CELLS}], uSpin[${CELLS}];
varying vec2 vP; flat varying int vI;
void main() {
  vec4 at = uCell[vI], s = uSpin[vI]; float ca = cos(s.x), sa = sin(s.x), tip = cos(s.y), thin = sqrt(tip * tip + 0.14 * (1.0 - tip * tip));
  vec2 p = vec2(ca * vP.x + sa * vP.y, ca * vP.y - sa * vP.x), q = vec2(p.x, p.y / thin);
  // a disc with a hollow on both sides, seen askew
  float r = length(q), soft = (0.7 * 2.0 / uHintRes.y / at.z + s.z) / thin, cover = smoothstep(1.0 + soft, 1.0 - soft, r);
  if (cover < 0.004) discard;
  vec2 dish = vec2(p.x, (p.y - 0.16 * sin(s.y)) / thin); float h = length(dish), hollow = smoothstep(0.78, 0.15, h) * abs(tip);
  vec2 n = unit(q) * smoothstep(0.35, 1.0, r) - unit(dish) * smoothstep(0.75, 0.35, h) * smoothstep(0.0, 0.3, h) * 0.8 * abs(tip);
  vec3 by = min(behind(gl_FragCoord.xy / uHintRes, 4.0), 1.4);
  float light = clamp(0.5 + 0.5 * dot(n, vec2(-0.45, 0.80)), 0.0, 1.0), rim = sq(smoothstep(0.55, 1.0, r));
  vec3 c = flesh() * (0.11 + 0.75 * lum(by)) * (0.35 + 0.95 * light) * (1.0 - 0.45 * hollow) + (by * 0.35 + 0.03) * pow(light, 6.0) * 0.8;
  c += glowing() * (0.05 + 0.22 * uHintBeat) * rim;
  float a = cover * at.w * 0.92;
  gl_FragColor = vec4(c * a, a);
}`;

export class ShaderlampHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uReach = { value: 0 };
  private uLive = { value: 0 };
  private uCell = { value: Array.from({ length: CELLS }, function () { return new THREE.Vector4(); }) };
  private uSpin = { value: Array.from({ length: CELLS }, function () { return new THREE.Vector4(); }) };
  private cell = Array.from({ length: CELLS }, function () { return { side: 1, y: 0, r: 0, at: 0, fast: 0, lie: 0, tip: 0 }; });
  private size: THREE.Vector2;
  private rnd = numbers(947);
  private fresh = true;

  constructor() {
    const v = grow(), skin = hintQuad(SKIN_FS);
    const veins = new THREE.Mesh(quads(v.count, { ends: [v.ends, 4], how: [v.how, 4], far: [v.far, 2] }), hintMaterial(VEIN_VS, VEIN_FS, { uReach: this.uReach, uLive: this.uLive }));
    const cells = new THREE.Mesh(quads(CELLS), hintMaterial(CELL_VS, CELL_FS, { uCell: this.uCell, uSpin: this.uSpin }));
    this.size = (skin.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    [skin, veins, cells].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  enter(): void {
    this.rnd = numbers(947);
    this.fresh = true;
    this.uReach.value = this.uLive.value = 0;
    for (const c of this.uCell.value) c.set(0, 0, 0, 0);
    for (const c of this.uSpin.value) c.set(0, 0, 0, 0);
  }

  /** A cell sets out from one edge; `at`: how far along its way it is, 0 to 1. */
  private set(i: number, at: number): void {
    const c = this.cell[i], near = this.rnd();
    c.side = i % 2 ? 1 : -1; c.y = (this.rnd() * 2 - 1) * 0.85; c.r = 0.026 + 0.036 * near * near; c.at = at;
    c.fast = 0.055 + 0.045 * this.rnd(); c.lie = this.rnd() * 6.28; c.tip = this.rnd() * 6.28;
  }

  update(h: HintFrame): void {
    const o = h.own, wide = this.size.x / Math.max(1, this.size.y);
    this.uReach.value = h.level * 1.12;
    this.uLive.value += (Math.min(1, o.low) - this.uLive.value) * (1 - Math.exp(-h.dt / 0.25));
    // the cells: carried along, a little push on every beat, out again before the middle
    const push = 0.55 + 1.5 * Math.exp(-4 * o.beatPhase) * Math.min(1, 0.3 + o.low);
    for (let i = 0; i < CELLS; i++) {
      const c = this.cell[i];
      if (this.fresh) this.set(i, (i * 0.618) % 1);
      c.at += c.fast * h.dt * push;
      if (c.at >= 1) this.set(i, 0);
      const on = clamp01((h.level - 0.12 - 0.5 * i / CELLS) * 5) * clamp01(c.at * 8) * clamp01((1 - c.at) * 4), x = wide + 0.06 - c.at * 0.78;
      this.uCell.value[i].set(c.side * x, c.y + 0.05 * Math.sin(c.at * 7 + i), c.r, on);
      this.uSpin.value[i].set(c.lie + 0.25 * h.t * (i % 3 ? 1 : -1) * 0.6, c.tip + 0.45 * h.t * (0.5 + 0.1 * i), c.r > 0.054 ? 0.10 : 0, 0);
    }
    this.fresh = false;
  }
}
