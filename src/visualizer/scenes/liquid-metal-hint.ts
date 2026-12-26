// Liquid Metal's hint over another scene (Scene.hint, hints.ts): its metal runs in along the foot of the picture, higher at
// the sides, and mirrors the show that stands behind it; every kick of its own track sends a ring over it and throws two
// beads. In turn, eight beats apart, a drop swells at the upper edge, falls, and strikes on a bar line with a crown and a
// column, and one of the scene's horses bursts out of the metal in the lower left corner, rears and goes under again. As the
// hint leaves the metal sinks out of the picture, and one last drop falls into it.
//
// The pool is a flat ground seen a little from above (GROUND). The horse and the crown are solid things in pictures of their
// own (Inset), and the pool mirrors those pictures too.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, Inset, numbers, PARTS, quads } from './hint-parts';
import { Herd, HORSE_MOVES, HORSE_SKIN, outOf, poseOf } from './liquid-metal-horses';

/** The eye looks from this far: there a unit is a height of the picture. How high on the screen the ground's zero lies, and how far it is tipped towards us (radians). */
const FAR = 5, FOOT = -0.435, TILT = 0.30, SIN = Math.sin(TILT), COS = Math.cos(TILT);
/** The horse: beats it is out for, its size, how far it leans on; its place from the left edge. The corner of the screen it is drawn in. */
const HORSE = { len: 7.8, under: 2.6, size: 0.33, lean: 0.10, x: 0.190, q: 0.03 }, STALL = { w: 0.44, h: 0.40 };
/** The drop: its size, beats it swells and falls for (a bar in all), and beats until the crown and the column it leaves are gone. */
const DROP = 0.0235, SWELL = 2.6, FALL = 4 - SWELL, GONE = 2.85, BASIN = { w: 0.32, h: 0.24 };
const POINTS = 17, RINGS = 8, BEADS = 6;
/** Beats from the drop to the horse, and to the next drop. */
const APART = 7.5;

const GROUND = PARTS + /* glsl */ `
const float FAR = ${FAR.toFixed(1)};
const vec3 UP = vec3(0.0, ${COS.toFixed(5)}, ${SIN.toFixed(5)}), IN = vec3(0.0, ${SIN.toFixed(5)}, ${(-COS).toFixed(5)}), ZERO = vec3(0.0, ${FOOT.toFixed(3)}, -FAR);
/** A place on the ground (to the right, into the picture) and over it. */
vec3 stand(vec3 q) { return ZERO + vec3(q.x, 0.0, 0.0) + IN * q.y + UP * q.z; }
vec3 way(vec3 n) { return vec3(n.x, 0.0, 0.0) + IN * n.y + UP * n.z; }
vec2 screenOf(vec3 w) { return w.xy / max(-w.z, 0.1) * FAR; }                 // in heights of the picture, from its middle
vec2 uvOf(vec2 s) { return s * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5; }
/** What liquid metal at w shows along r: the picture that stands upright behind the pool, and the hall's tall lights round us. soft: how rough it is, 0 to 1. */
vec3 metal(vec3 w, vec3 r, float lod, float soft) {
  float f = dot(r, IN), e = dot(r, UP);
  vec3 see = behind(uvOf(screenOf(w + r * (0.42 / max(f, 0.28)))), lod), room = min(behind(vec2(0.5), 7.0), 1.2);
  // (what looks our way mirrors the room before the picture: its light, far out of focus)
  see = mix(behind(uvOf(screenOf(w) * 0.55 + r.xy * vec2(0.60, 0.45)), lod + 1.5) * 0.85, see, smoothstep(-0.15, 0.40, f));
  see = see / (1.0 + 0.55 * lum(see));
  // (they stand in a row on a wall behind the pool, and in another one behind us)
  float k = (w.x + r.x / max(abs(f), 0.12) * 1.1) * 2.7 + (f < 0.0 ? 40.5 : 0.5), id = floor(k), x = abs(fract(k) - 0.5), h = hash11(id + 12.3), wide = 0.05 + 0.13 * h * h;
  float bar = sq(smoothstep(wide * (1.0 + 1.2 * soft) + 0.10 * soft, 0.0, x)) * mix(1.7, 0.8, soft) * step(0.30, h) * smoothstep(0.0, 0.10 + 0.2 * soft, e) * smoothstep(0.95, 0.15 + 0.3 * soft, e + 0.2 * h);
  vec3 tall = mix(hue(uHintB), hue(uHintA), step(0.6, h)), c = see * mix(0.55, 0.90, smoothstep(-0.30, 0.05, e));
  c += (tall * 1.6 + vec3(0.30)) * bar * (0.55 + 0.6 * lum(room));                                              // the lights
  c += (vec3(0.13, 0.14, 0.17) + room * 0.35) * smoothstep(0.55, 1.0, e) + hue(uHintC) * 0.10 * exp(-abs(e) * 6.0);  // a pale sky over us, the colour of the horizon
  return c + vec3(0.006, 0.007, 0.010);
}
`;

const POOL_VS = /* glsl */ `
varying vec2 vS;
void main() {
  vS = vec2(position.x * 0.5 * uHintRes.x / uHintRes.y, -0.5 + 0.085 * (position.y + 1.0));
  gl_Position = uHint > 0.0 ? vec4(position.x, vS.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const POOL_FS = GROUND + /* glsl */ `
uniform float uRise;                      // how far the metal has come in
uniform vec4 uRing[${RINGS}];             // where on the ground, its age in beats, how strong
uniform vec4 uHump;                       // where the horse stands, how high the metal is drawn up round it, how wide
uniform sampler2D uStallPicture, uBasinPicture;
uniform vec4 uStall, uBasin;              // the parts of the screen those show
uniform vec4 uStands;                     // how far in the horse and the crown stand, and whether they are there
varying vec2 vS;
/** How far in the metal reaches: lobes that creep, and more of it at the sides. */
float shore(float x) {
  float side = smoothstep(0.30, 1.0, abs(x) / (0.5 * uHintRes.x / uHintRes.y));
  return mix(-0.34, -0.035 + 0.135 * side, uRise) + 0.060 * (vnoise(vec2(x * 2.3 + 7.0, uHintT * 0.07)) - 0.5) + 0.034 * (vnoise(vec2(x * 6.1, uHintT * 0.11 + 9.0)) - 0.5);
}
/** What stands on the ground at the depth q, as the metal at w shows it along r. */
vec4 standing(sampler2D picture, vec4 part, float q, float at, vec3 w, vec3 r) {
  if (q <= at) return vec4(0.0);
  vec2 uv = (screenOf(w + r * ((q - at) / max(dot(r, IN), 0.2))) - part.xy) / part.zw, in_ = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(1.0), vec2(0.97), uv);
  return textureLod(picture, clamp(uv, 0.0, 1.0), 1.5) * in_.x * in_.y;
}
void main() {
  vec3 ray = vec3(vS, -FAR), w = ray * (dot(ZERO, UP) / dot(ray, UP)); vec2 p = vec2(w.x, dot(w - ZERO, IN));
  float e0 = shore(p.x), slant = (shore(p.x + 0.01) - e0) / 0.01, s = (e0 - p.y) / sqrt(1.0 + slant * slant), cover = smoothstep(-0.6, 0.6, s / max(fwidth(s), 1e-5));
  if (cover <= 0.0) { gl_FragColor = vec4(0.0); return; }
  // its slopes: the round lip it stands with at its shore, a slow swell, the rings
  float t = clamp(s / 0.034, 0.0, 1.0); vec2 g = -unit(vec2(-slant, 1.0)) * 0.42 * (1.0 - t) / sqrt(max(t * (2.0 - t), 0.05));
  float calm = uHintT * 0.9;
  vec2 b0 = p + 0.05 * vec2(sin(p.y * 21.0 + calm * 0.7), sin(p.x * 9.0 - calm * 0.5));
  g += 0.085 * vec2(1.0, 0.4) * cos(dot(b0, vec2(7.0, 3.0)) + calm) + 0.070 * vec2(-0.5, 1.0) * cos(dot(b0, vec2(-6.0, 17.0)) + calm * 1.3) + 0.055 * vec2(0.8, 0.7) * cos(dot(b0, vec2(19.0, 23.0)) - calm * 1.7);
  for (int i = 0; i < ${RINGS}; i++) {
    vec4 k = uRing[i]; if (k.w <= 0.0) continue;
    vec2 d = p - k.xy; float r = length(d), front = r - 0.03 - 0.26 * k.z;
    g += unit(d) * cos(front * 105.0) * exp(-sq((front + 0.035) / 0.055)) * exp(-0.55 * k.z) * smoothstep(0.0, 0.3, k.z) * smoothstep(5.5, 2.5, k.z) * k.w * 0.42 / (1.0 + 3.0 * r);
  }
  vec2 d = p - uHump.xy; float hump = exp(-dot(d, d) / sq(uHump.w)); g -= d * (2.0 * uHump.z / sq(uHump.w)) * hump;
  vec3 n = unit(way(vec3(-g, 1.0))), r = reflect(unit(w), n);
  vec3 c = metal(w, r, 1.2 + 1.5 * (1.0 - t), 0.0);
  vec4 a = standing(uStallPicture, uStall, uStands.x, p.y, w, r) * uStands.z, b = standing(uBasinPicture, uBasin, uStands.y, p.y, w, r) * uStands.w;
  c = c * (1.0 - a.a) + a.rgb; c = c * (1.0 - b.a) + b.rgb;
  c *= 1.0 - 0.45 * hump * step(0.001, uHump.z);
  gl_FragColor = vec4(c, 1.0) * cover * smoothstep(0.0, 0.06, uHint);
}`;

// The drop at the upper edge, the one that falls, and the kick's beads: round things that need no picture of their own
const DROP_VS = /* glsl */ `
uniform vec4 uDrop[${BEADS + 1}], uHang;   // its middle, its size, how much taller it is than wide; the one that hangs: its middle, its size, how much of it
varying vec2 vS; flat varying int vI;
void main() {
  vI = gl_InstanceID; vec4 d = vI > 0 ? uDrop[vI - 1] : vec4(uHang.xyz, 1.0);
  vS = vI > 0 ? d.xy + position.xy * d.z * 1.15 * vec2(1.0, d.w) : vec2(uHang.x + position.x * 0.13, 0.45 + position.y * 0.05);
  gl_Position = (vI > 0 ? d.z : uHang.w) > 0.0 ? vec4(vS.x * 2.0 * uHintRes.y / uHintRes.x, vS.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const DROP_FS = GROUND + /* glsl */ `
uniform vec4 uDrop[${BEADS + 1}], uHang;
varying vec2 vS; flat varying int vI;
const float SURFACE = ${FOOT.toFixed(3)};
/** The metal at the upper edge: a flat lens of it, drawn out into the drop. */
float hanging(vec2 s) {
  float lens = 0.5 - s.y - 0.013 * uHang.w + sq(s.x - uHang.x) * 2.2, ball = length(s - uHang.xy) - uHang.z, k = 0.020, h = clamp(0.5 + 0.5 * (ball - lens) / k, 0.0, 1.0);
  return mix(ball, lens, h) - k * h * (1.0 - h);
}
void main() {
  float px = 1.0 / uHintRes.y, cover; vec3 n;
  if (vI > 0) {
    vec4 d = uDrop[vI - 1]; vec2 p = (vS - d.xy) / d.z / vec2(1.0, d.w); float r = length(p);
    cover = smoothstep(1.0 + 0.8 * px / d.z, 1.0 - 0.8 * px / d.z, r); if (vI == 1) cover *= smoothstep(-px, px, vS.y - SURFACE);   // (the great one goes under)
    n = unit(vec3(p.x, p.y / d.w, sqrt(max(1.0 - r * r, 0.0))));
  } else {
    float d = hanging(vS); cover = smoothstep(0.8 * px, -0.8 * px, d);
    vec2 g = vec2(hanging(vS + vec2(0.0015, 0.0)), hanging(vS + vec2(0.0, 0.0015))) - d;
    float in_ = clamp(-d / 0.017, 0.0, 1.0); n = unit(vec3(unit(g) * (1.0 - in_), sqrt(max(1.0 - sq(1.0 - in_), 0.0)) + 0.02));
  }
  if (cover <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 w = vec3(vS, -FAR), c = metal(w, reflect(vec3(0.0, 0.0, -1.0), n), 3.2, 0.15) + behind(uvOf(vS + n.xy * 0.10), 4.0) * 0.15 * n.z;
  gl_FragColor = vec4(c, 1.0) * cover * smoothstep(0.0, 0.06, uHint);
}`;

const HORSE_VS = GROUND + HORSE_MOVES + /* glsl */ `
attribute vec4 aMoves;
uniform vec4 uAt, uHow;   // its place and which way it looks; its size, its nose, its stroke, its mane
varying vec3 vW, vN; varying vec2 vT;
void main() {
  vec3 p = position, n = normal; moved(p, n, aMoves, uHow.z, uHow.w, uHow.y); p *= uHow.x;
  float s = sin(uAt.w), k = cos(uAt.w); p.xy = vec2(p.x * k - p.y * s, p.x * s + p.y * k); n.xy = vec2(n.x * k - n.y * s, n.x * s + n.y * k);
  vW = stand(uAt.xyz + p); vN = way(n); vT = uv; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const HORSE_FS = GROUND + HORSE_SKIN + /* glsl */ `
uniform sampler2D uShape;
varying vec3 vW, vN; varying vec2 vT;
void main() {
  // (cast smooth: at this size its finest folds would only glitter)
  vec4 k = horseSkin(uShape, vW, vN, vT); vec3 v = unit(vW), n = unit(mix(unit(vN), k.xyz, 0.45)), r = reflect(v, n); float lit = 0.18 + 0.82 * k.w * k.w, edge = pow(clamp(1.0 + dot(v, n), 0.0, 1.0), 3.0);
  // (silver, as in the scene: it also takes a little plain light from above)
  vec3 pale = (vec3(0.066, 0.068, 0.076) + min(behind(vec2(0.5), 7.0), 1.2) * 0.22) * sq(0.5 + 0.5 * dot(n, unit(UP + vec3(0.5, 0.0, 0.4))));
  gl_FragColor = vec4((metal(vW, r, 4.6, 1.0) * 2.0 + pale) * lit + hue(uHintB) * 0.22 * edge * lit, 1.0);
}`;
/** The metal's face where the horse stands in it: it hides what is under it, and is not drawn itself. */
const FACE_VS = GROUND + 'void main() { gl_Position = projectionMatrix * viewMatrix * vec4(stand(vec3(position.xy * 3.0, 0.0)), 1.0); }';
const FACE_FS = 'void main() { gl_FragColor = vec4(0.0); }';

const SPLASH = GROUND + /* glsl */ `
uniform vec4 uSplash;   // where the drop struck, its age in beats, its size
varying vec3 vW, vN;
const float TAU = 6.2831853, N = ${POINTS.toFixed(1)};
// The scene's own crown and column (splash() and jet() in liquid-metal.ts), as surfaces: by the drop's age, in its size
float wallHigh(float a) { return 2.3 * pow(max(sin(3.1416 * clamp(a / 1.6, 0.0, 1.0)), 0.0), 0.8); }
vec3 wall(float u, float v) {
  float a = uSplash.z, S = uSplash.w, H = S * wallHigh(a), th = u * TAU, c = u * N, id = mod(floor(c), N), point = pow(clamp(1.0 - 2.0 * abs(fract(c) - 0.5), 0.0, 1.0), 2.5);
  float top = H * (0.62 + 0.12 * sin(th * 3.0 + uSplash.x * 20.0) + 0.06 * sin(th * 7.0 + 2.0)), tip = top * (1.18 + 0.62 * hash11(id + 3.1 + uSplash.x * 9.0));
  float z = mix(top, tip, point) * v, k = z / max(H, 0.2 * S), r = S * (0.75 + 1.9 * sqrt(max(a, 0.0)) + 0.55 * k * k + 0.5 * sq(sq(1.0 - v)) * min(H / S, 1.0) + 0.035 * sin(th * 34.0 + k * 2.0) * k);
  return vec3(cos(th) * r, sin(th) * r, z);
}
float columnHigh(float a) { return 4.6 * sin(3.1416 * clamp((a - 0.35) / 2.5, 0.0, 1.0)); }
float columnWide(float a) { return smoothstep(0.35, 0.7, a) * (1.0 - smoothstep(2.4, 2.75, a)); }
vec3 column(float u, float v) {
  float a = uSplash.z, S = uSplash.w, z = v * S * columnHigh(a), r = S * (0.20 + 0.75 * exp(-z / (S * 0.55))) * columnWide(a) * sqrt(max(1.0 - sq(sq(v * v)), 0.0));
  return vec3(cos(u * TAU) * r, sin(u * TAU) * r, z);
}
void put(vec3 q, vec3 n) { vW = stand(q + vec3(uSplash.xy, 0.0)); vN = way(n); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }
`;
const WALL_VS = SPLASH + 'void main() { vec3 q = wall(uv.x, uv.y); put(q, cross(wall(uv.x + 0.002, uv.y) - q, wall(uv.x, uv.y + 0.02) - q)); }';
const COLUMN_VS = SPLASH + 'void main() { vec3 q = column(uv.x, uv.y); put(q, cross(column(uv.x + 0.01, uv.y) - q, column(uv.x, uv.y + 0.02) - q)); }';
// a bead on each point of the crown, that flies on when the wall sinks; the last one is the column's
const BEAD_VS = SPLASH + /* glsl */ `
void main() {
  int i = gl_InstanceID; float a = uSplash.z, S = uSplash.w, h = hash11(float(i) + 7.7), r; vec3 q;
  if (i < ${POINTS}) {
    q = wall((float(i) + 0.5) / N, 1.0); r = S * (0.10 + 0.08 * h) * smoothstep(0.05, 0.3, a);
    float b = max(a - 0.8, 0.0); q.xy *= 1.0 + 0.25 * b; q.z += S * b * (2.6 + 2.0 * h - 2.6 * b); r *= smoothstep(0.0, 0.5, q.z / S + 0.3) * (1.0 - smoothstep(1.7, 2.1, a));
  } else {
    float up = max(a - 1.6, 0.0); r = S * 0.42 * smoothstep(0.35, 0.9, a) * (1.0 - smoothstep(2.5, 2.75, a));
    q = vec3(0.0, 0.0, S * (4.6 * sin(3.1416 * clamp((a - 0.35) / 2.5, 0.0, 0.5)) + 0.9 * up - 4.6 * up * up));
  }
  put(q + position * r, position);
}`;
const SPLASH_FS = GROUND + /* glsl */ `
varying vec3 vW, vN;
void main() {
  vec3 v = unit(vW), n = unit(vN); if (dot(n, v) > 0.0) n = -n;
  vec3 c = metal(vW, reflect(v, n), 2.5, 0.12); float edge = pow(clamp(1.0 + dot(v, n), 0.0, 1.0), 2.0), up = 0.5 + 0.5 * dot(n, unit(UP + vec3(0.7, 0.0, 0.5)));
  // (its folds are deep and dark, their backs silver)
  c = mix(c, vec3(lum(c)), 0.45) * (0.25 + 1.5 * up * up) + (vec3(0.085, 0.088, 0.098) + min(behind(vec2(0.5), 7.0), 1.2) * 0.25) * sq(sq(up)) + hue(uHintB) * 0.10 * edge;
  gl_FragColor = vec4(c, 1.0);
}`;

/** Where a place on the ground, and over it, stands on the screen (GROUND's stand and screenOf). */
function height(q: number, up: number): number { return (FOOT + SIN * q + COS * up) / (FAR + COS * q - SIN * up) * FAR; }
function soft(x: number): number { const k = clamp01(x); return k * k * (3 - 2 * k); }
interface Bead { x: number; q: number; vx: number; peak: number; long: number; r: number; age: number }

export class LiquidMetalHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private stall = new Inset(740, 672);
  private basin = new Inset(560, 420);
  private uRise = { value: 0 };
  private uRing = { value: Array.from({ length: RINGS }, function () { return new THREE.Vector4(); }) };
  private uHump = { value: new THREE.Vector4(0, 0, 0, 0.1) };
  private uStands = { value: new THREE.Vector4(HORSE.q, 0, 0, 0) };
  private uStall = { value: new THREE.Vector4() };
  private uBasin = { value: new THREE.Vector4() };
  private uDrop = { value: Array.from({ length: BEADS + 1 }, function () { return new THREE.Vector4(); }) };
  private uHang = { value: new THREE.Vector4() };
  private uAt = { value: new THREE.Vector4() };
  private uHow = { value: new THREE.Vector4() };
  private uSplash = { value: new THREE.Vector4() };
  private size: THREE.Vector2;
  private rnd = numbers(2207);
  // Ages are beats of its own track, counted on from a bar line or a kick: what is on its way goes on through a hot cue
  private was = 0;                    // the level a frame ago
  private calm = 0;                   // beats until the next one's turn
  private drops = true;               // whose turn it is: the drop's or the horse's
  private pos = 0;                    // where its track was a frame ago
  private lands = 0;                  // the bar line it strikes on; how far it still had to go when that was settled, and in how many beats
  private left = 4; private over = 4;
  private falls = NaN;                // the drop's age: it swells, falls, and strikes at 4, on the bar line
  private struck = NaN;               // beats since it struck
  private crowned = true;             // whether it throws up a crown: no more when the hint is all but gone
  private at = 0;                     // where: from the right edge
  private horse = { age: 0, len: 0, lean: HORSE.lean };
  private turn = 0;                   // which way it looks
  private rings = 0; private side = 1;
  private beads: Bead[] = Array.from({ length: BEADS }, function () { return { x: 0, q: 0, vx: 0, peak: 0, long: 1, r: 0, age: 1 }; });

  /** `herd`: the scene's own horses. */
  constructor(herd: Herd) {
    const u = { uSplash: this.uSplash };
    const pool = new THREE.Mesh(quads(1), hintMaterial(POOL_VS, POOL_FS, {
      uRise: this.uRise, uRing: this.uRing, uHump: this.uHump, uStands: this.uStands, uStall: this.uStall, uBasin: this.uBasin,
      uStallPicture: { value: this.stall.picture.texture }, uBasinPicture: { value: this.basin.picture.texture },
    }));
    const drops = new THREE.Mesh(quads(BEADS + 2), hintMaterial(DROP_VS, DROP_FS, { uDrop: this.uDrop, uHang: this.uHang }));
    this.size = (pool.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    const face = this.stall.add(new THREE.PlaneGeometry(2, 2), FACE_VS, FACE_FS);
    (face.material as THREE.ShaderMaterial).colorWrite = false; (face.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    face.renderOrder = -1;
    this.stall.add(herd.shape, HORSE_VS, HORSE_FS, { uShape: { value: herd.skin }, uAt: this.uAt, uHow: this.uHow });
    const balls = new THREE.InstancedBufferGeometry(), ball = new THREE.SphereGeometry(1, 20, 14);
    balls.setAttribute('position', ball.getAttribute('position')); balls.setIndex(ball.index); balls.instanceCount = POINTS + 1;
    for (const m of [this.basin.add(new THREE.PlaneGeometry(1, 1, POINTS * 10, 12), WALL_VS, SPLASH_FS, u), this.basin.add(new THREE.PlaneGeometry(1, 1, 28, 18), COLUMN_VS, SPLASH_FS, u), this.basin.add(balls, BEAD_VS, SPLASH_FS, u)]) {
      (m.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    }
    [pool, this.stall.lay, this.basin.lay, drops].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  enter(): void {
    this.rnd = numbers(2207);
    this.was = this.calm = 0; this.drops = true; this.falls = this.struck = NaN; this.at = 0.17; this.turn = 0; this.rings = 0; this.side = 1;
    this.horse.age = this.horse.len = 0;
    for (const r of this.uRing.value) r.set(0, 0, 0, 0);
    for (const b of this.beads) { b.x = b.q = b.r = 0; b.age = b.long = 1; }
  }

  private ring(x: number, q: number, strong: number): void { this.uRing.value[this.rings++ % RINGS].set(x, q, 0, strong); }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), beats = h.dt * o.bpm / 60, warm = h.dt <= 0;
    const rise = this.uRise.value = soft(h.level / 0.16), at = o.beatInBar + o.beatPhase;
    const off = this.was - h.level > 0.1 * beats, size = DROP * soft(h.level / 0.24);   // is it called off (it goes far faster than it lingers); a drop draws back into the edge with the hint
    this.calm -= beats;
    for (const r of this.uRing.value) if (r.w > 0) { r.z += beats; if (r.z > 5.5) r.w = 0; }

    // The drop: a bar long, so that it strikes on the next bar line, whatever the frames do. Only a hot cue moves that line: then it falls a little faster, or slower to the one after
    if (Math.abs(o.beatPos - this.pos - beats) > 0.15) { this.left = 4 - this.falls; this.over = this.left > 1.2 * (4 - at) ? 8 - at : 4 - at; this.lands = o.beatPos + this.over; }
    this.pos = o.beatPos;
    if (this.falls >= 0) this.falls = 4 - this.left * (this.lands - this.pos) / this.over;
    this.struck += beats;
    if (!(this.struck < GONE)) this.struck = NaN;
    if (this.horse.age < this.horse.len) this.horse.age += beats;
    if (o.onBar) {
      if (this.falls > 4 - 1e-6) { this.falls = NaN; this.struck = 0; this.crowned = h.level > (off ? 0.6 : 0.1); if (this.crowned) this.ring(wide - this.at, 0, 1.7); }
      // (while the hint lingers, faint, over the next scene only a drop falls now and then;
      // and nothing begins while the hint is called off)
      const faint = h.side === 'leaving' && h.level <= 0.5;
      if (this.calm <= 0 && (this.drops || faint) && h.level > (h.side === 'leaving' ? 0.2 : 0.08) && !off) { this.falls = at; this.left = this.over = 4 - at; this.lands = this.pos + this.over; this.at = 0.15 + 0.09 * this.rnd(); this.drops = false; this.calm = faint ? 2 * APART : APART; }
      else if (this.calm <= 0 && !this.drops && h.level > 0.5) {
        this.horse.age = 0; this.horse.len = HORSE.len; this.turn = 2.62 + 0.24 * (this.rnd() - 0.5); this.ring(HORSE.x - wide, HORSE.q, 1.9); this.drops = true; this.calm = APART;
      }
    }

    this.was = h.level;

    // A kick: a ring, now at this side, now at that, and two beads thrown out of it
    if (o.onKick && rise > 0.6) {
      this.side = -this.side;
      const x = this.side * (wide - 0.10 - 0.42 * this.rnd()), q = -0.10 + 0.06 * this.rnd();
      this.ring(x, q, 0.75);
      for (let i = 0; i < 2; i++) {
        const b = this.beads.reduce(function (p, c) { return c.age / c.long > p.age / p.long ? c : p; });
        b.x = x; b.q = q; b.vx = (i ? 1 : -1) * (0.015 + 0.035 * this.rnd()); b.peak = 0.035 + 0.055 * this.rnd(); b.long = 0.75 + 0.5 * this.rnd(); b.r = 0.0045 + 0.005 * this.rnd(); b.age = 0;
      }
    }
    this.beads.forEach((b, i) => {
      b.age = Math.min(b.long, b.age + beats);
      const k = warm ? 0.5 : b.age / b.long, up = 4 * b.peak * k * (1 - k), r = b.r * soft(k * 4) * soft((1 - k) * 4);
      this.uDrop.value[i + 1].set(b.x + b.vx * b.age, height(b.q, up), warm ? 0.006 : r, 1 + 0.35 * Math.abs(1 - 2 * k));
    });

    const x = wide - this.at, s = warm ? 3 : this.falls, foot = height(0, 0), f = clamp01((s - SWELL) / FALL), full = soft(s / SWELL);
    const out = 0.5 + 0.8 * size - 2.2 * size * full;                                                         // where the one that hangs has got to
    if (s >= 0) {
      this.uDrop.value[0].set(x, out + (foot - out) * f * f, f > 0 ? size : 0, 1 + 0.55 * f);
      this.uHang.value.set(x, f > 0 ? out + 2.2 * size * soft(f * 3) : out, size * (0.75 + 0.25 * full) * (f > 0 ? 1 - 0.35 * soft(f * 3) : 1), soft(s * 1.5) * (1 - soft((f - 0.3) * 2)));
    } else {
      const under = foot - 2 * (0.5 - 1.4 * DROP - foot) / FALL * this.struck;                             // (it goes under as fast as it came)
      if (this.struck < 0.1) this.uDrop.value[0].set(x, under, size, 1.55); else this.uDrop.value[0].set(0, 0, 0, 1);
      this.uHang.value.set(0, 0, 0, 0);
    }

    // The crown and the column where it struck
    const a = warm ? 0.6 : this.struck, there = a > 0 && a < GONE && (warm || this.crowned);
    this.uSplash.value.set(x, 0, there ? a : 0, DROP);
    this.uBasin.value.set(x - BASIN.w / 2, -0.5, BASIN.w, BASIN.h);
    this.basin.draw(x - BASIN.w / 2, -0.5, BASIN.w, BASIN.h, 1 / FAR, there ? soft((h.level - 0.02) / 0.22) : 0);

    // The horse. When the hint is called off it goes under before the metal is gone
    const horse = warm ? { age: 2, len: HORSE.len, lean: HORSE.lean } : this.horse, stands = outOf(horse, HORSE.under) * soft((h.level - 0.12) / 0.16), stroke = Math.PI * horse.age, pose = poseOf(horse, stands, stroke, HORSE.under);
    const hx = HORSE.x - wide + 0.006 * horse.age, breaks = Math.exp(-Math.pow((horse.age - 0.35) / 0.5, 2)) + 0.7 * Math.exp(-Math.pow((horse.age - horse.len + 1.2) / 0.8, 2));
    this.uAt.value.set(hx, HORSE.q, HORSE.size * pose.high, this.turn); this.uHow.value.set(HORSE.size, pose.nose, stroke, pose.wild);
    this.uHump.value.set(hx, HORSE.q, stands > 0 ? HORSE.size * (0.06 + 0.10 * breaks) * soft(stands / 0.3) : 0, 0.10);
    this.uStall.value.set(-wide, -0.5, STALL.w, STALL.h);
    this.uStands.value.set(HORSE.q, 0, stands > 0 ? 1 : 0, there ? 1 : 0);
    this.stall.draw(-wide, -0.5, STALL.w, STALL.h, 1 / FAR, stands > 0 ? 1 : 0);
  }
}
