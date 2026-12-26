// The Black Hole's hint over another scene (Scene.hint, hints.ts): a small black hole opens in an upper corner. It bends the
// picture round itself, its disc of fire turns at its own track's tempo, brighter where it comes towards us, and grains of
// light from all about are drawn in, round and round and over the edge. As it leaves it closes, and the picture is straight again.
//
// The light's way round the hole is worked out as the scene does it: a ray for every pixel, step by step, in units of the
// hole's own radius. Only the small square round it is drawn, and at its rim nothing is bent any more.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { quads } from './hint-parts';

/** Where it opens (shares of half the picture's width and height), and its radius when whole: half the picture's height is 1. */
const AT = [0.68, 0.50], RADIUS = 0.047;
/** How far out the picture is bent, and the grains come from, in radii of the hole. */
const REACH = 13, FAR = 25;
const GRAINS = 130;

/** What the disc and the grains have in common: how it lies, how fast it turns (the angle a beat), and its colours. */
const DISC = /* glsl */ `
uniform vec4 uHole;        // where (x, y: half the height is 1), its radius, how hot
const float TILT = 0.17, ROLL = 0.36;
/** From the sky's plane to the disc's: x along the disc, y up from it, z towards us. */
vec3 toDisc(vec3 v) {
  float c = cos(ROLL), s = sin(ROLL); v.xy = vec2(c * v.x + s * v.y, c * v.y - s * v.x);
  c = cos(TILT); s = sin(TILT); return vec3(v.x, c * v.y + s * v.z, c * v.z - s * v.y);
}
vec3 fromDisc(vec3 v) {
  float c = cos(TILT), s = sin(TILT); v = vec3(v.x, c * v.y - s * v.z, c * v.z + s * v.y);
  c = cos(ROLL); s = sin(ROLL); v.xy = vec2(c * v.x - s * v.y, c * v.y + s * v.x); return v;
}
float omega(float r) { return 3.6 * pow(max(r, 1.0), -1.5) + 0.03; }
vec3 hue(vec3 c) { vec3 n = c / max(max(c.r, max(c.g, c.b)), 0.02); return n * min(1.0, 0.40 / max(lum(n), 0.01)); }
/** Fire with some of the show's colour in it: 0 its dark red end, 1 the hottest. */
vec3 fire(float x) { vec3 deep = mix(hue(uHintB), vec3(1.0, 0.27, 0.035), 0.72); return mix(mix(deep * deep * 0.8, deep, smoothstep(0.0, 0.5, x)), vec3(1.0, 0.74, 0.42), smoothstep(0.55, 1.15, x)); }
`;

const HOLE_VS = DISC + /* glsl */ `
varying vec2 vP;
void main() { vP = position.xy * ${REACH.toFixed(1)}; vec2 g = uHole.xy + vP * uHole.z; gl_Position = uHole.z > 1e-5 ? vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`;

const HOLE_FS = DISC + /* glsl */ `
varying vec2 vP;           // in radii of the hole
const float IN = 2.4, OUT = 7.4;
/** The disc's gas at r and a, wound up by its own turning: two of it, each fresh again after eight beats, by turns. */
float gas(float r, float a) {
  float sum = 0.0;
  for (int i = 0; i < 2; i++) {
    float t = uHintBeats / 8.0 + 0.5 * float(i), k = floor(t), f = t - k, b = a - omega(r) * (f - 0.5) * 8.0;
    vec2 q = vec2(cos(b), sin(b));                                       // (round the circle without a seam)
    float n = 0.62 * vnoise(q * 2.3 + vec2(r * 2.6, k * 7.0)) + 0.38 * vnoise(q * 6.0 + vec2(k * 3.0 - r * 5.5, r * 3.0));
    sum += n * (1.0 - abs(2.0 * f - 1.0));
  }
  return sum;
}
vec4 disc(vec3 at, vec3 way) {
  float r = length(at.xz);
  if (r < IN || r > OUT) return vec4(0.0);
  float n = gas(r, atan(at.z, at.x)), x = (r - IN) / (OUT - IN);
  float body = smoothstep(0.0, 0.06, x) * pow(max(1.0 - x, 0.0), 1.5), rings = 0.72 + 0.28 * sin(r * 9.0 + 3.0 * n);
  // brighter where the gas comes towards us
  float side = 1.0 + 0.62 * dot(vec3(-at.z, 0.0, at.x) / r, -way) * pow(max(r, 1.0), -0.35);
  float e = body * (0.22 + 1.6 * n * n) * rings * side * side * side;
  return vec4(fire(clamp(e * 0.62 + 0.08, 0.0, 1.15)) * e * 1.9 * uHole.w, clamp(body * (0.65 + 1.1 * n), 0.0, 0.95));
}
void main() {
  float far = length(vP); vec2 here = gl_FragCoord.xy / uHintRes;
  if (far > ${REACH.toFixed(1)} - 0.05) discard;
  vec3 p = toDisc(vec3(vP, 14.0)), v = toDisc(vec3(0.0, 0.0, -1.0)), c = cross(p, v), light = vec3(0.0);
  float h2 = dot(c, c), clear_ = 1.0;
  bool in_ = false;
  for (int i = 0; i < 56; i++) {
    float r = length(p);
    if (r < 1.3) { in_ = true; break; }                                    // (nearer than 1.5 nothing turns back)
    if (r > 14.5 && dot(p, v) > 0.0) break;
    float s = clamp((r - 0.6) * 0.24, 0.06, 1.6);
    vec3 a = -1.5 * h2 * p / (r * r * r * r * r), q = p + v * s + 0.5 * a * s * s, w = v + a * s;
    if (p.y * q.y < 0.0) { vec4 d = disc(mix(p, q, p.y / (p.y - q.y)), unit(w)); light += clear_ * d.rgb; clear_ *= 1.0 - d.a; }
    p = q; v = w;
  }
  // where this ray meets the picture, some way behind the hole; at the rim it goes straight on
  vec3 s = fromDisc(p), d = unit(fromDisc(v));
  vec2 to = s.xy + d.xy * (s.z + 9.0) / max(-d.z, 0.25), bend = (to - vP) * smoothstep(${REACH.toFixed(1)}, ${(REACH * 0.45).toFixed(1)}, far);
  bend *= min(1.0, 16.0 / max(length(bend), 1e-3));
  vec3 sky = in_ ? vec3(0.0) : behind(here + bend * uHole.z * 0.5 * vec2(uHintRes.y / uHintRes.x, 1.0), 0.0);
  // the last light that gets away: a thin ring round the dark
  float px = 2.0 / uHintRes.y / uHole.z, dark = smoothstep(2.62 - 1.5 * px, 2.62 + 2.0 * px, far), ring = dark * exp(-max(far - 2.62, 0.0) / 0.20);
  light += clear_ * fire(1.0) * ring * 0.60 * uHole.w;
  light *= 1.0 + 1.1 * min(lum(behind(here, 6.0)), 1.4);                 // (over a bright picture it burns brighter)
  gl_FragColor = vec4(sky * dark * clear_ + light, 1.0);
}`;

/** Grains of light on their way in: each on its own ring of the disc's plane, nearer and faster, a streak along its way. */
const GRAIN_VS = DISC + /* glsl */ `
varying vec2 vQ; varying vec3 vCol;
vec3 where(float t, float a0, float lift) {   // t: 0 far out, 1 at the disc's edge
  float r = mix(${FAR.toFixed(1)}, 3.2, t * (0.45 + 0.55 * t)), a = a0 + 5.6 * (pow(max(r, 1.0), -0.75) * 3.0);
  return vec3(cos(a) * r, lift * (r - 3.0) * 0.10, sin(a) * r);
}
void main() {
  float i = float(gl_InstanceID), h1 = hash11(i + 0.5), h2 = hash11(i * 1.7 + 9.3), t = uHintBeats / (12.0 + 8.0 * h2) + h1 * 31.0, k = floor(t), f = t - k;
  float h3 = hash21(vec2(i, k)), h4 = hash21(vec2(k * 1.3, i + 41.0));
  vec3 a = fromDisc(where(f, h3 * 6.2832, h4 * 2.0 - 1.0)), b = fromDisc(where(max(f - 0.013, 0.0), h3 * 6.2832, h4 * 2.0 - 1.0));
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vQ = position.xy;
  float on = smoothstep(h1, h1 + 0.2, uHint * 1.2);
  if (uHole.z < 1e-5 || on <= 0.0 || (a.z < 0.0 && length(a.xy) < 2.8)) return;                          // behind the dark
  vec2 p0 = uHole.xy + a.xy * uHole.z, p1 = uHole.xy + b.xy * uHole.z, u = unit(p0 - p1 + vec2(1e-5, 0.0));
  float px = 2.0 / uHintRes.y, wide = max(1.1 * px, 0.0009 + 0.0022 * h4 * h4);
  vec2 g = mix(p1, p0, position.x * 0.5 + 0.5) + u * position.x * wide + vec2(-u.y, u.x) * position.y * wide;
  gl_Position = vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0);
  vCol = fire(0.25 + 0.75 * f * h4 + 0.3 * h2) * (0.25 + 1.5 * f * f) * smoothstep(0.0, 0.18, f) * smoothstep(1.0, 0.94, f) * smoothstep(2.9, 4.6, length(a.xy)) * on * uHole.w;
}`;
const GRAIN_FS = /* glsl */ `
varying vec2 vQ; varying vec3 vCol;
void main() { gl_FragColor = vec4(vCol * (1.0 - vQ.y * vQ.y) * (1.0 - vQ.x * vQ.x * vQ.x * vQ.x) * smoothstep(-1.2, 0.8, vQ.x), 0.0); }`;

export class BlackHoleHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uHole = { value: new THREE.Vector4() };
  private size: THREE.Vector2;
  private swell = 0;

  constructor() {
    const hole = new THREE.Mesh(quads(1), hintMaterial(HOLE_VS, HOLE_FS, { uHole: this.uHole })), grains = new THREE.Mesh(quads(GRAINS), hintMaterial(GRAIN_VS, GRAIN_FS, { uHole: this.uHole }));
    this.size = (hole.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    [hole, grains].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  enter(): void { this.swell = 0; this.uHole.value.set(0, 0, 0, 0); }

  update(h: HintFrame): void {
    // it opens as the hint grows; the kick of its own track swells the fire, softly
    this.swell += (Math.min(1, h.own.low) - this.swell) * (1 - Math.exp(-h.dt / 0.09));
    const wide = this.size.x / Math.max(1, this.size.y);
    this.uHole.value.set(AT[0] * wide, AT[1], RADIUS * Math.pow(h.level, 0.7), (0.80 + 0.35 * this.swell) * Math.min(1, h.level * 3));
  }
}
