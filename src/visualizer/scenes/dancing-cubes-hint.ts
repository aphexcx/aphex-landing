// Dancing Cubes' hint over another scene (Scene.hint, hints.ts): a block of real ice drifts in at the right, the picture bent
// in it, and the mammoth frozen in its middle; when the scene has gone it is the Triceratops, which the crowd saw last. Small
// cubes come up at the corners one after another, each on a beat of its own track, and dance as the scene's do: a quarter
// turn on the beat, half of them on one beat and half on the next. Some are ice, some glossy, with frames that light up on
// the kick.
//
// The body is drawn from the eye into a picture of its own, and the ice bends that picture, as in the scene.

import * as THREE from 'three';
import { Hint, HintFrame } from '../scene';
import { clamp01, Inset, landing, PARTS, Steps, Travel } from './hint-parts';

type Uni = Record<string, THREE.IUniform>;
/** The eye looks from this far: there a unit is a height of the picture. */
const FAR = 5;
/** The block: half its size, its place from the lower right corner, and how much of it the body fills. */
const HALF = 0.150, BLOCK_X = -0.225, BLOCK_Y = 0.235, FILLS = 0.84;
/** The parts of the screen: the block's with the cubes beside it, and the upper left corner's. */
const RIGHT = { w: 0.50, h: 0.72 }, LEFT = { w: 0.40, h: 0.34 };
/** The small cubes: at the right (1) or in the upper left corner (-1), their place from that corner of the picture, half their size, ice or glossy, a number of their own. */
const SMALL: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [1, -0.075, 0.500, 0.034, 0, 0.13], [-1, 0.095, -0.090, 0.044, 0, 0.41], [-1, 0.215, -0.060, 0.022, 1, 0.77], [-1, 0.065, -0.215, 0.020, 0, 0.29],
];

const CUBE_VS = PARTS + /* glsl */ `
uniform vec4 uAt, uTurn;   // its middle and half its size; how it is turned
varying vec3 vW, vN, vL;
void main() { vL = position; vN = turned(uTurn, normal); vW = uAt.xyz + turned(uTurn, position * uAt.w); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const CUBE_FS = PARTS + /* glsl */ `
uniform sampler2D uIce, uIceN, uCracks;   // the scene's ice: its grains and their clouds, how its skin stands, the cracks of a frozen lake
uniform sampler2D uBody;                  // what is frozen in the block, drawn from the eye
uniform vec4 uAt, uTurn, uOwn;            // ice (1) or glossy (0); a number of its own; how brightly its frames burn; whether something is in it
uniform vec4 uPart;                       // the part of the screen the body's picture shows
varying vec3 vW, vN, vL;
const float FAR = ${FAR.toFixed(1)};
vec2 screenOf(vec3 w) { return w.xy / max(-w.z, 0.1) * FAR; }                                     // in heights of the picture, from its middle
vec2 along(vec3 q, vec3 f) { return f.x > 0.5 ? q.yz : (f.y > 0.5 ? q.zx : q.xy); }
vec3 lifted(vec2 b, vec3 f) { return f.x > 0.5 ? vec3(0.0, b) : (f.y > 0.5 ? vec3(b.y, 0.0, b.x) : vec3(b, 0.0)); }
vec3 tintOf(float h) { return h < 0.4 ? hue(uHintB) : h < 0.7 ? mix(hue(uHintB), hue(uHintC), 0.6) : mix(hue(uHintB), hue(uHintA), 0.45); }
/** The picture as seen past the point w of a thing, along r, out of focus. */
vec3 past(vec3 w, vec3 r, float far, float lod) {
  vec2 at = screenOf(w) + r.xy / max(abs(r.z), 0.35) * far; vec3 c = behind(at * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5, lod); return c / (1.0 + 0.25 * lum(c));
}
/** What the ray meets of the body: it stands flat to the eye in the middle of the block. The ray bends less than the light does, else one sees two heads. */
vec4 frozen(vec3 p, vec3 r, vec3 d) {
  vec3 b = mix(d, r, 0.30), q = p - b * dot(p, d) / max(dot(b, d), 0.25);
  vec2 uv = (screenOf(uAt.xyz + turned(uTurn, q * uAt.w)) - uPart.xy) / uPart.zw, in_ = step(vec2(0.004), uv) * step(uv, vec2(0.996));
  return texture2D(uBody, clamp(uv, 0.004, 0.996), 0.3) * in_.x * in_.y;                             // (a little out of focus: there is ice before it)
}
vec3 ice(vec3 V, vec3 N, vec3 p, vec3 a, float m1, float edge, vec3 L, vec3 lamp) {
  vec3 d = back(uTurn, V), f = a.x >= m1 ? vec3(1.0, 0.0, 0.0) : (a.y >= m1 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0)), nl = back(uTurn, N), tint = tintOf(uOwn.y);
  float r1 = fract(uOwn.y * 91.7), r2 = fract(uOwn.y * 53.3), r3 = fract(uOwn.y * 17.9), big = uOwn.w, scale = 0.16 + 0.10 * big;
  vec2 own = vec2(r1, r2) * 7.0 + f.yz * 0.37, bump = texture2D(uIceN, along(p, f) * scale + own).xy * 2.0 - 1.0;
  vec3 wob = 0.05 * sin(p.yzx * vec3(5.0, 7.0, 6.0) + r1 * 40.0) + 0.02 * sin(p.zxy * 17.0 + r2 * 90.0);
  vec3 r = refract(d, unit(nl + wob * 0.9 + lifted(bump, f) * 0.18), 0.765); r += vec3(1e-4) * (1.0 - step(1e-4, abs(r)));
  // where the ray leaves; near an edge the two faces run into each other
  vec3 tt = (sign(r) - p) / r; float t = max(min(tt.x, min(tt.y, tt.z)), 0.0); vec3 share = exp(-(tt - vec3(t)) * 9.0), ne = unit(-sign(r) * share + wob * 0.6 + vec3(1e-4));
  float ci = -dot(ne, r), out2 = 1.0 - 1.708 * (1.0 - ci * ci);
  vec3 wo = unit(turned(uTurn, mix(reflect(r, ne), 1.307 * r + (1.307 * ci - sqrt(max(out2, 0.0))) * ne, smoothstep(0.0, 0.25, out2))));
  // the grains and the cracks that hang in it at their own depths
  float slant = max(abs(dot(r, f)), 0.2); vec3 q1 = p + r * (0.10 / slant), q2 = p + r * min(0.55 / slant, t), q3 = p + r * min(1.25 / slant, t);
  float g1 = texture2D(uIce, along(q1, f) * scale + own).r, g2 = texture2D(uIce, along(q2, f) * scale * 0.8 + own + 0.43).r, grain = g1 * 0.62 + g2 * 0.38;
  vec2 win = vec2(0.155, 0.23) * (0.9 + 0.5 * big), c1 = win + (1.0 - 2.0 * win) * vec2(r2, r3), c2 = win + (1.0 - 2.0 * win) * vec2(r3, r1);
  float crack = texture2D(uCracks, c1 + clamp(along(q1 + r * 0.12, f), -1.0, 1.0) * win).r + 0.8 * texture2D(uCracks, c2 + clamp(along(q3, f), -1.0, 1.0) * win).r;
  // the white heart of ice that froze from the outside in
  float heart = 1.0 - smoothstep(0.15, 0.85 + 0.25 * r3, length(p - r * dot(p, r)) + 0.35 * (0.5 - g2)), seam = smoothstep(0.15, 0.9, share.x + share.y + share.z - 1.0);
  float into = 0.35 + 0.65 * (0.5 + 0.5 * N.y), l2 = sq(max(dot(wo, L), 0.0)), milk = heart * (0.30 + 0.45 * r2) * (1.0 - 0.75 * big);
  float cloud = clamp((0.10 + 0.95 * grain * grain) * (0.55 + 0.5 * r1) * (1.0 - 0.45 * big) + 0.55 * milk, 0.0, 0.85);
  vec3 white = mix(tint * 2.2, vec3(1.0), 0.5) * lamp, deep = exp(-t * (0.35 + 0.5 * big) * (1.25 - tint / max(max(tint.r, max(tint.g, tint.b)), 0.05)));
  vec3 col = past(vW, wo, 0.16 + 0.10 * big, 1.5 + 1.5 * grain + 2.5 * seam) * deep * (1.0 - 0.7 * cloud) * 0.92;
  col += (tint * (0.10 + 0.55 * grain * into) + tint * 0.9 * l2 * (0.35 + 1.05 * grain)) * lamp * 0.55 + white * milk * 0.14 * into;
  col *= 0.66 + 0.75 * grain;
  col += white * (0.24 * crack * (0.35 + 0.65 * into + l2) + 0.12 * seam * (0.4 + l2));
  if (big > 0.5) { vec4 th = frozen(p, r, d); col = mix(col, col * (1.0 - th.a) + th.rgb * mix(vec3(1.0), deep, 0.45) * 0.88, 1.0 - 0.45 * cloud - 0.30 * min(crack, 1.0)); }
  // its skin
  vec3 Ns = unit(N + turned(uTurn, lifted(bump, f) * 0.30 + wob * 0.4)); float fr = 0.04 + 0.5 * pow(clamp(1.0 + dot(V, Ns), 0.0, 1.0), 5.0);
  col = mix(col, past(vW, reflect(V, Ns), 0.3, 4.0) + lamp * 0.05, fr);
  col += white * edge * (0.14 + 0.35 * max(dot(N, L), 0.0)) * (0.5 + 0.5 * g1);
  col += white * pow(max(dot(Ns, unit(L - V)), 0.0), 60.0) * 0.7;
  return col;
}
/** What stands on a glossy cube's face: a frame, a grid of nine, rings; a groove, and a plate a little apart. */
vec2 pattern(vec2 q, float r, float px) {
  float w = 0.026 + px, m = max(abs(q.x), abs(q.y)), d, plate;
  if (r < 0.35) { d = abs(m - 0.7); plate = step(m, 0.7); }
  else if (r < 0.60) { d = min(abs(abs(q.x) - 0.333), abs(abs(q.y) - 0.333)); plate = step(m, 0.333); }
  else { float l = length(q); d = min(abs(l - 0.62), abs(l - 0.3)); plate = step(l, 0.62); }
  return vec2(1.0 - smoothstep(w * 0.4, w * 1.4, d), plate) * min(1.0, 0.05 / w);
}
void main() {
  vec3 V = unit(vW), N = unit(vN), p = clamp(vL, -1.0, 1.0), a = abs(p); if (dot(N, V) > -0.02) N = unit(N - V * (dot(N, V) + 0.02));
  float m1 = max(a.x, max(a.y, a.z)), m2 = a.x + a.y + a.z - m1 - min(a.x, min(a.y, a.z)), px = 1.2 / (uHintRes.y * uAt.w), edge = smoothstep(0.88 - px, 0.97, m2) / (1.0 + px * 5.0);
  // the light on it is the picture's, from the middle, with a little of its own for a dark one
  vec3 room = min(behind(vec2(0.5), 7.0), 2.5), show = min(behind(vec2(0.5), 5.0), 3.5), lamp = room * 0.55 + show * 0.35 + 0.42 * mix(vec3(1.0), hue(uHintA) * 2.2, 0.3), L = unit(vec3(-uAt.x * 0.9, 0.55, 0.60));
  vec3 col;
  if (uOwn.x > 0.5) col = ice(V, N, p, a, m1, edge, L, lamp);
  else {
    vec3 tint = tintOf(uOwn.y); vec2 q = a.x >= m1 ? p.yz : (a.y >= m1 ? p.zx : p.xy), pt = pattern(q, uOwn.y, px); float fr = 0.07 + 0.93 * pow(clamp(1.0 + dot(V, N), 0.0, 1.0), 5.0), s = max(dot(N, L), 0.0);
    vec3 R = reflect(V, N), body = (tint * 0.55 + 0.02) * (1.0 - 0.6 * pt.x) * mix(1.0, 0.75, pt.y);
    col = body * lamp * (0.16 + 1.25 * s) + (past(vW, R, 0.35, 3.0) + lamp * 1.1 * exp(-sq((R.y - 0.45) / 0.12))) * mix(fr, 1.0, 0.13) * (1.0 - 0.6 * pt.x);
    col += lamp * pow(max(dot(N, unit(L - V)), 0.0), 40.0) * 0.6;
    col += tint * (edge * (0.25 + 1.3 * uOwn.z) + pt.x * (0.10 + 3.4 * uOwn.z));
  }
  gl_FragColor = vec4(min(col, 8.0), 1.0);
}`;
const BODY_VS = PARTS + /* glsl */ `
uniform vec4 uAt, uTurn;
varying vec3 vW, vN; varying vec2 vT;
void main() { vT = uv; vN = turned(uTurn, normal); vW = uAt.xyz + turned(uTurn, position * ${FILLS.toFixed(2)} * uAt.w); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const BODY_FS = PARTS + /* glsl */ `
uniform sampler2D uSkin;
varying vec3 vW, vN; varying vec2 vT;
void main() {
  vec3 V = unit(vW), N = unit(vN), skin = texture2D(uSkin, vT).rgb, room = min(behind(vec2(0.5), 7.0), 2.5), show = min(behind(vec2(0.5), 5.0), 3.5);
  vec3 lamp = room * 0.55 + show * 0.35 + 0.50 * mix(vec3(1.0), hue(uHintA) * 2.2, 0.15); float sun = max(dot(N, unit(vec3(-0.35, 0.75, 0.55))) * 0.6 + 0.4, 0.0), near = max(-dot(N, V), 0.0);
  gl_FragColor = vec4(skin * lamp * (0.06 + 0.20 * (0.5 + 0.5 * N.y) + 1.6 * sun * sun + 0.45 * near * near), 1.0);
}`;

/** One cube: its place, its turn, what it is. */
interface Cube { uAt: { value: THREE.Vector4 }; uTurn: { value: THREE.Vector4 }; uOwn: { value: THREE.Vector4 }; mesh: THREE.Mesh }

export class DancingCubesHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private right = new Inset(720, 1040);
  private left = new Inset(580, 490);
  private core = new Inset(560, 560);        // the body, for the ice to bend
  private uPart = { value: new THREE.Vector4() };
  private bodies: THREE.Mesh[];
  private block: Cube;
  private small: Cube[];
  private there = new Array<number>(SMALL.length).fill(0);   // how much of each small cube there is
  private count = 0;                          // how many of them there are: it changes on a beat
  private keeps = 0;                          // which body is in the block
  private glow = 0;
  private fresh = true;
  private travel = new Travel();
  private steps = SMALL.map(function () { return new Steps(); });   // the quarter turns of each small cube
  private size: THREE.Vector2;
  private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private e = new THREE.Euler(); private axis = new THREE.Vector3();

  /** The scene's own: a cube with soft edges, its ice, and the two bodies with their skins. */
  constructor(cube: THREE.BufferGeometry, ice: Uni, bodies: { shape: THREE.BufferGeometry; skin: THREE.IUniform }[]) {
    const make = (into: Inset, kind: number, own: number): Cube => {
      const u = { uAt: { value: new THREE.Vector4(0, 0, -FAR, 1) }, uTurn: { value: new THREE.Vector4(0, 0, 0, 1) }, uOwn: { value: new THREE.Vector4(kind > 0 ? 1 : 0, own, 0, kind > 1 ? 1 : 0) } };
      return Object.assign({ mesh: into.add(cube, CUBE_VS, CUBE_FS, Object.assign({ uBody: { value: this.core.picture.texture }, uPart: this.uPart, uIce: ice.uIce, uIceN: ice.uIceN, uCracks: ice.uCracks }, u)) }, u);
    };
    this.block = make(this.right, 2, 0.21);
    this.small = SMALL.map((s) => make(s[0] > 0 ? this.right : this.left, s[4] ? 0 : 1, s[5]));
    this.bodies = bodies.map((b) => {
      const m = this.core.add(b.shape, BODY_VS, BODY_FS, { uAt: this.block.uAt, uTurn: this.block.uTurn, uSkin: b.skin });
      (m.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
      return m;
    });
    this.scene.add(this.right.lay, this.left.lay);
    this.size = (this.right.lay.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.enter();
  }

  enter(): void { this.there.fill(0); this.count = this.glow = 0; this.fresh = true; this.travel.enter(); for (const s of this.steps) s.enter(); }

  update(h: HintFrame): void {
    this.travel.go(h);
    const o = h.own, t = h.t, wide = 0.5 * this.size.x / Math.max(1, this.size.y), beat = this.travel.beat, left = clamp01(h.level * 8);
    // the small cubes: one more, or one less, on a beat; those that are still there go with the hint, however fast it goes
    const want = h.level <= 0.05 ? 0 : Math.min(SMALL.length, Math.ceil((h.level - 0.05) * 1.2 * SMALL.length));
    if (this.fresh) { this.keeps = h.side === 'leaving' ? 1 : 0; this.count = want; for (let i = 0; i < SMALL.length; i++) this.there[i] = i < want ? 1 : 0; }
    else if (o.onBeat && want !== this.count) this.count += Math.sign(want - this.count);
    this.fresh = false;
    this.glow = o.onKick ? 1 : h.dt > 0 ? this.glow * Math.exp(-h.dt * 5) : 0;
    for (let i = 0; i < SMALL.length; i++) {
      const [side, x, y, half, , own] = SMALL[i], c = this.small[i];
      this.there[i] += ((i < this.count ? 1 : 0) - this.there[i]) * (1 - Math.exp(-h.dt * 5));
      const big = this.there[i] * left;
      c.mesh.visible = big > 0.01;
      // a quarter turn on the beat: this half of them on the even ones, that half on the odd ones, each always round its own axis
      const mine = (beat + i) % 2 === 0, come = this.steps[i].go(Math.floor((beat + i) / 2) + (mine ? clamp01(o.beatPhase * 1.5) : 1), 1.8 * h.dt * o.bpm / 60);
      const x1 = come % 1, up = 4 * x1 * (1 - x1) * 0.010, turns = Math.floor(come) % 4 + x1 * x1 * (3 - 2 * x1);
      this.axis.set(i % 3 === 0 ? 1 : 0, i % 3 === 1 ? 1 : 0, i % 3 === 2 ? 1 : 0);
      this.q.setFromEuler(this.e.set(0.55 + own * 0.5 + 0.10 * Math.sin(t * 0.31 + own * 20), 0.6 + own * 0.9 + 0.12 * Math.sin(t * 0.23 + own * 9), 0.3 * own)).multiply(this.q2.setFromAxisAngle(this.axis, turns * Math.PI / 2));
      c.uTurn.value.set(this.q.x, this.q.y, this.q.z, this.q.w);
      c.uAt.value.set((side > 0 ? wide : -wide) + x + 0.006 * Math.sin(t * 0.4 + own * 30), (side > 0 ? -0.5 : 0.5) + y + up + 0.006 * Math.sin(t * 0.33 + own * 50), -FAR, half * Math.max(big, 0.001));
      c.uOwn.value.z = this.glow;
    }
    // the great block: in from beyond the right edge, one side turned to us; its beast looks to the middle
    const come = landing((h.level - 0.03) / 0.48), off = 1 - come, bx = wide + BLOCK_X + 0.46 * off, by = -0.5 + BLOCK_Y + 0.008 * Math.sin(t * 0.37);
    this.q.setFromEuler(this.e.set(0.17 + 0.04 * Math.sin(t * 0.19), Math.PI - 0.27 + 0.10 * Math.sin(t * 0.15) + 0.9 * off, 0.09 * Math.sin(t * 0.21 + 2) - 0.05, 'YXZ'));
    this.e.order = 'XYZ';
    this.block.uAt.value.set(bx, by, -FAR, HALF); this.block.uTurn.value.set(this.q.x, this.q.y, this.q.z, this.q.w);
    this.block.mesh.visible = come > 0;
    const r = HALF * 1.32;
    this.uPart.value.set(bx - r, by - r, 2 * r, 2 * r);
    for (let i = 0; i < this.bodies.length; i++) this.bodies[i].visible = i === this.keeps;
    this.core.draw(bx - r, by - r, 2 * r, 2 * r, 1 / FAR, come > 0 ? 1 : 0);
    this.right.draw(wide - RIGHT.w, -0.5, RIGHT.w, RIGHT.h, 1 / FAR, clamp01(h.level * 20));
    this.left.draw(-wide, 0.5 - LEFT.h, LEFT.w, LEFT.h, 1 / FAR, clamp01(h.level * 20));
  }
}
