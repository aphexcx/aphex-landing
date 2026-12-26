// Solines' hint over another scene (Scene.hint, hints.ts): the real Sun comes up in the lower right corner, its loops of fire
// leap on every beat of its own track; a bundle of glowing lines waves along the foot of the picture, one more of them on a
// beat, and on every kick a light runs along them to the Sun, where it arrives on the next beat; soap bubbles rise at the
// sides. As it leaves, the lines go out one by one and the Sun sets.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, PARTS, quads, Travel } from './hint-parts';

/** The Sun: its radius, and its middle from the lower right corner, in heights of the picture. */
const R = 0.29, SUN_X = -0.075, SUN_Y = -0.030;
/** Its time-lapse goes round once in so many beats, as in the scene. */
const ROUND = 64;
const LINES = 7, BUBBLES = 12;

/** The scene's picture of the Sun: how far it reaches from the middle, in radii (to the sides, up, down). */
export interface Reach { side: number; top: number; foot: number }

const SUN_VS = /* glsl */ `
varying vec2 vP;
uniform vec4 uSun;   // its middle in heights of the picture, its radius
void main() {
  vP = position.xy * 2.3;
  vec2 at = uSun.xy + vP * uSun.z;
  gl_Position = uHint > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const sunFS = (reach: Reach): string => PARTS + /* glsl */ `
uniform sampler2D uSunA, uSunB, uSunC;   // the steps of the time-lapse before, at and after this moment
uniform vec3 uSunW;                      // and the share of each
uniform vec4 uSun;
varying vec2 vP;
/** Three steps of the real Sun, each by its share, at p in radii from its middle: inside the rim its face, outside it the loops that stand on it. */
float sunRead(vec2 p) {
  vec2 uv = vec2((p.x + ${reach.side.toFixed(2)}) / ${(2 * reach.side).toFixed(2)}, (${reach.top.toFixed(2)} - p.y) / ${(reach.top + reach.foot).toFixed(2)});
  float lod = max(log2(float(textureSize(uSunB, 0).y) / (${(reach.top + reach.foot).toFixed(2)} * uSun.z * uHintRes.y)) - 0.35, 0.0);
  return sq(dot(vec3(textureLod(uSunA, uv, lod).r, textureLod(uSunB, uv, lod).r, textureLod(uSunC, uv, lod).r), uSunW));
}
void main() {
  float r = length(vP), px = 1.5 / (uHintRes.y * uSun.z), s = max(r - 1.0, 0.0), window = smoothstep(2.25, 1.35, r);
  if (window <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 A = hue(uHintA), B = hue(uHintB), mid = mix(B, A, 0.45), deep = mix(hue(uHintC), B, 0.6) * 0.30, hot = mix(A, vec3(0.36), 0.55);
  // the face, as the scene colours it: dark channels, bright threads
  float f = sunRead(vP * min(1.0, 0.996 / max(r, 1e-4)));
  vec3 face = mix(deep * 0.20, mix(deep, mid, 0.60) * 0.62, smoothstep(0.05, 0.27, f));
  face = mix(face, mid * 1.15, smoothstep(0.20, 0.46, f));
  face = mix(face, hot * 2.3, smoothstep(0.36, 0.92, f));
  face += mix(mid, hot, 0.35) * sq(sq(r * r)) * 0.30;                                  // more of its air lies along our sight at the rim
  // the loops on its rim rise on the beat and sink back
  float r2 = max(1.0 + (r - 1.0) / (1.0 + 0.30 * uHintBeat), 1.004), g = r2 < 1.29 ? sunRead(vP * (r2 / max(r, 1e-3))) * smoothstep(1.29, 1.20, r2) : 0.0;
  vec3 fire = mix(mid * 1.15, hot, smoothstep(0.22, 0.80, g) * exp(-s * 5.0)) * (0.50 * g + 1.5 * g * g) * 1.9;
  float a = atan(vP.x, vP.y + (vP.y == 0.0 ? 1e-6 : 0.0)), beams = 0.35 + 1.1 * vnoise(vec2(a * 9.0, uHintT * 0.10 + s * 0.6)) * vnoise(vec2(a * 23.0 + 5.0, 3.0));
  fire += mix(B, hot, 0.30) * (exp(-s * 3.8) * 0.09 * beams + exp(-s * 15.0) * 0.16);
  float glare = 0.50 + 1.1 * min(lum(behind(vec2(0.5), 7.0)), 1.6);                   // over a dark picture it glows, over a bright one it burns
  face *= glare; fire *= glare;
  float disc = smoothstep(1.0 + px, 1.0 - px, r), up = smoothstep(0.0, 0.10, uHint);
  vec3 col = mix(fire * window, face * (1.0 + 0.06 * uHintBeat), disc);
  float dark = max(0.45 * exp(-s * 5.0), hold(gl_FragCoord.xy / uHintRes, 0.55) * smoothstep(0.75, 0.05, s)) * window;
  gl_FragColor = vec4(col, mix(dark, 1.0, disc)) * up;
}`;

const LINES_VS = /* glsl */ `
varying vec2 vP;
void main() {
  float wide = 0.5 * uHintRes.x / uHintRes.y;
  vP = vec2(position.x * wide, -0.5 + 0.23 * (position.y * 0.5 + 0.5));
  gl_Position = uHint > 0.0 ? vec4(position.x, vP.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LINES_FS = PARTS + /* glsl */ `
uniform vec4 uLine[${LINES}];   // each line: how much of it is there, how far it swings
uniform vec2 uRun;              // the light that runs along them: how far across (0 the left edge, 1 the Sun), how bright
varying vec2 vP;
/** Where line k runs at x, and how steep it is there. */
vec2 wave(float k, float x, float swing) {
  float a = hash11(k + 1.3), b = hash11(k + 7.9), t = uHintT;
  float f1 = 2.3 + 2.4 * a, f2 = 1.4 + 1.9 * b, p1 = x * f1 + a * 7.0 + t * (0.45 + 0.25 * b), p2 = x * f2 + b * 9.0 - t * 0.32, m = 0.010 + 0.040 * swing;
  return vec2(-0.445 + 0.0145 * k + m * sin(p1) + 0.013 * sin(p2), m * f1 * cos(p1) + 0.013 * f2 * cos(p2));
}
void main() {
  float wide = 0.5 * uHintRes.x / uHintRes.y, px = 1.0 / uHintRes.y, along = (vP.x + wide) / (2.0 * wide - 0.32);
  vec3 col = vec3(0.0); float al = 0.0;
  float ends = 0.25 + 0.75 * smoothstep(0.15, 0.95, abs(vP.x) / wide), pulse = uRun.y * exp(-sq((along - uRun.x) / 0.055));
  for (int i = 0; i < ${LINES}; i++) {
    vec4 l = uLine[i]; if (l.x <= 0.0) continue;
    float k = float(i), h = hash11(k * 3.31 + 2.0); vec2 w = wave(k, vP.x, l.y);
    float d = abs(vP.y - w.x) / sqrt(1.0 + w.y * w.y), core = (i < 5 ? 0.00125 : 0.0008) + 0.0008 * h, c = smoothstep(core + px, core - 0.5 * px, d);
    vec3 tint = mix(mix(hue(uHintB), hue(uHintA), 0.25 + 0.5 * h), vec3(0.36), 0.30), white = mix(tint, vec3(0.36), 0.55);
    float on = l.x * (i < 5 ? 1.0 : 0.55) * ends;
    col += (white * c * (0.95 + 3.0 * pulse) + tint * (exp(-d * 260.0) * 0.22 + exp(-d * 80.0) * 0.020) * (1.0 + 3.0 * pulse)) * on;
    al = max(al, (0.65 * c + 0.35 * exp(-d * 200.0)) * on);
  }
  float window = smoothstep(-0.27, -0.31, vP.y);
  gl_FragColor = vec4(col * window, clamp(al, 0.0, 0.9) * window);
}`;

/** Soap bubbles: they rise at the sides and swell with the sound. */
const BUBBLE_VS = /* glsl */ `
varying vec2 vQ; varying vec4 vB;   // on it, -1..1; its light, its radius in pixels, a number of its own
uniform float uSwell, uLap;   // how loud its track is; the beats they have risen for
void main() {
  float i = float(gl_InstanceID), wide = 0.5 * uHintRes.x / uHintRes.y;
  vec4 h = vec4(hash11(i * 1.13 + 2.0), hash11(i * 2.71 + 7.0), hash11(i * 0.77 + 13.0), hash11(i * 3.19 + 21.0));
  float lap = fract(uLap / (26.0 + 14.0 * h.x) + h.w), side = mod(i, 3.0) < 1.0 ? 1.0 : -1.0;
  float r = (0.013 + 0.030 * h.z * h.z) * (0.85 + 0.35 * uSwell * h.y);
  vec2 at = vec2(side * (wide - 0.04 - 0.27 * h.y) + 0.018 * sin(uHintT * 0.5 + h.w * 20.0), -0.47 + lap * 0.80 + 0.006 * sin(uHintT * 0.9 + h.x * 30.0));
  float on = smoothstep(h.x * 0.6, h.x * 0.6 + 0.25, uHint) * smoothstep(0.0, 0.10, lap) * (1.0 - smoothstep(0.55, 0.95, lap));
  vQ = position.xy * 1.15; vB = vec4(on, r * uHintRes.y, h.w, 0.0);
  at += vQ * r;
  gl_Position = on > 0.0 ? vec4(at.x / wide, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BUBBLE_FS = PARTS + /* glsl */ `
varying vec2 vQ; varying vec4 vB;
void main() {
  float r = length(vQ), aa = 1.2 / max(vB.y, 1.0), disc = smoothstep(1.0 + aa, 1.0 - aa, r), z = sqrt(max(1.0 - r * r, 0.0)); vec2 uv = gl_FragCoord.xy / uHintRes;
  float rim = pow(clamp(1.0 - z, 0.0, 1.0), 2.0), film = 0.5 + 0.5 * sin(r * 9.0 + vQ.y * 5.0 + vB.z * 30.0 + uHintT * 0.6);
  // its skin mirrors the room, in the colours of a thin film; through it one sees the picture as it is
  vec3 room = min(behind(vec2(0.5) + vQ * vec2(-0.30, 0.38), 5.0), 2.0), c = mix(hue(uHintB), hue(uHintA), film);
  vec3 col = (c * 1.1 + 0.10 + room * 0.45) * rim + vec3(0.36) * rim * rim * 0.7;
  col += (vec3(0.7) + room * 0.5) * exp(-dot(vQ - vec2(-0.38, 0.42), vQ - vec2(-0.38, 0.42)) * 38.0) + (c * 0.8 + room * 0.3) * exp(-dot(vQ - vec2(0.30, -0.52), vQ - vec2(0.30, -0.52)) * 22.0) * z;
  col += c * 0.05;
  gl_FragColor = vec4(col * disc, (0.10 + 0.55 * rim) * disc) * vB.x;
}`;

export class SolinesHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uSun = { value: new THREE.Vector4(0, 0, R, 0) };
  private uSunA: THREE.IUniform; private uSunB: THREE.IUniform; private uSunC: THREE.IUniform;
  private uSunW = { value: new THREE.Vector3(0, 1, 0) };
  private uLine = { value: Array.from({ length: LINES }, function () { return new THREE.Vector4(); }) };
  private uRun = { value: new THREE.Vector2() };
  private uSwell = { value: 0 };
  private uLap = { value: 0 };
  private travel = new Travel();
  private there = new Array<number>(LINES).fill(0);   // how far each line has come on
  private lit = 0;                // how many lines are there: it changes on a beat
  private kick = 0;               // the light of the last kick
  private fresh = true;
  private size: THREE.Vector2;

  /** `sun`: the steps of the scene's own time-lapse. */
  constructor(private sun: THREE.Texture[], reach: Reach) {
    this.uSunA = { value: sun[0] }; this.uSunB = { value: sun[0] }; this.uSunC = { value: sun[0] };
    const add = (n: number, vs: string, fs: string, own: Record<string, THREE.IUniform>): THREE.Mesh => {
      const m = new THREE.Mesh(quads(n), hintMaterial(vs, fs, own));
      m.frustumCulled = false; m.renderOrder = this.scene.children.length;
      this.scene.add(m);
      return m;
    };
    const ball = add(1, SUN_VS, sunFS(reach), { uSun: this.uSun, uSunA: this.uSunA, uSunB: this.uSunB, uSunC: this.uSunC, uSunW: this.uSunW });
    add(1, LINES_VS, LINES_FS, { uLine: this.uLine, uRun: this.uRun });
    add(BUBBLES, BUBBLE_VS, BUBBLE_FS, { uSwell: this.uSwell, uLap: this.uLap });
    this.size = (ball.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.enter();
  }

  enter(): void {
    this.lit = this.kick = 0; this.fresh = true; this.uSwell.value = 0; this.travel.enter(); this.there.fill(0);
    this.uLine.value.forEach(function (l) { l.set(0, 0, 0, 0); });
  }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), ease = 1 - Math.exp(-h.dt * 6);
    // the Sun comes up with the hint; its film runs, and the bubbles rise, at its own track's tempo
    this.travel.go(h); this.uLap.value = this.travel.at;
    const up = landing(h.level * 1.25), n = this.sun.length, at = this.travel.at * n / ROUND, near = Math.round(at), d = at - near, step = (i: number): THREE.Texture => this.sun[((near + i) % n + n) % n];
    this.uSun.value.set(wide + SUN_X, -0.5 + SUN_Y - 1.45 * R * (1 - up), R, 0);
    this.uSunA.value = step(-1); this.uSunB.value = step(0); this.uSunC.value = step(1);
    this.uSunW.value.set(0.5 * (0.5 - d) * (0.5 - d), 0.75 - d * d, 0.5 * (0.5 + d) * (0.5 + d));
    // the lines: one more, or one less, on a beat; those that are still there go with the hint, however fast it goes
    const want = h.level <= 0.03 ? 0 : Math.min(LINES, Math.ceil(h.level * 1.15 * LINES));
    if (this.fresh) this.lit = want; else if (o.onBeat && want !== this.lit) this.lit += Math.sign(want - this.lit);
    const heard = [o.low, 0.6 * o.low + 0.4 * o.mid, o.mid, 0.5 * o.mid + 0.5 * o.high, o.high, o.mid, o.low];
    for (let i = 0; i < LINES; i++) {
      const l = this.uLine.value[i], on = i < this.lit ? 1 : 0;
      this.there[i] = this.fresh ? on : this.there[i] + (on - this.there[i]) * (1 - Math.exp(-h.dt * (on ? 9 : 3)));
      l.x = this.there[i] * clamp01(h.level * 8);
      l.y += (Math.min(1, heard[i]) - l.y) * ease;
    }
    this.fresh = false;
    // a kick's light sets out from the left edge and goes into the Sun on the next beat
    if (o.onKick) this.kick = 1; else if (o.onBeat) this.kick = 0;
    this.uRun.value.set(o.beatPhase * 1.02, this.kick * clamp01(o.beatPhase * 5) * clamp01((1 - o.beatPhase) * 5) * clamp01(h.level * 2));
    this.uSwell.value += (Math.min(1, 0.5 * o.low + 0.5 * o.mid) - this.uSwell.value) * ease;
  }
}
