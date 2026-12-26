// Letters' hint over another scene (Scene.hint, hints.ts): some of its heavy chrome bars, a line of light let into every
// face. They come in from the sides one after another and hang there, and in turn each goes round by a quarter, a beat
// long, and locks; now and then in a shower of sparks. Under them the lit grid of its floor runs towards us, a line a beat.
// As it leaves they drift out again, the way they came.
//
// The bars are plain ones, none a letter: the word on the screen is the leading scene's.

import * as THREE from 'three';
import { hintMaterial, hintQuad } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads } from './hint-parts';

/** Each bar: where it hangs (shares of half the picture), half its size, and its place in the row in which they come. */
const BARS: Array<{ x: number; y: number; w: number; h: number; d: number; lean: number; yaw: number }> = [
  { x: -0.86, y: 0.42, w: 0.205, h: 0.058, d: 0.062, lean: 0.20, yaw: 0.62 },
  { x: 0.84, y: -0.30, w: 0.190, h: 0.058, d: 0.062, lean: -0.16, yaw: -0.70 },
  { x: 0.90, y: 0.46, w: 0.062, h: 0.058, d: 0.062, lean: 0.34, yaw: -0.52 },
  { x: -0.90, y: -0.30, w: 0.062, h: 0.058, d: 0.062, lean: -0.30, yaw: 0.80 },
  { x: 0.74, y: 0.80, w: 0.135, h: 0.050, d: 0.054, lean: -0.24, yaw: -0.92 },
  { x: -0.70, y: 0.84, w: 0.054, h: 0.050, d: 0.054, lean: 0.42, yaw: 0.50 },
];
const N = BARS.length;
/** A bar turns on every bar line, one after another; and the beats from one shower of sparks to the next, at least. */
const SPARKS = 40, REST = 15;

const GRID_FS = PARTS + /* glsl */ `
void main() {
  // the floor lies under us; it is seen as far as a third of the way up from the edge
  float asp = uHintRes.x / uHintRes.y, y = -(vUv.y * 2.0 - 1.0) - 0.52;
  if (y < 0.02) discard;
  float z = 0.62 / y, x = (vUv.x - 0.5) * 2.0 * asp * z, run = z + uHintBeats;       // a line a beat
  float fx = fwidth(x), fz = max(fwidth(z), 1e-4), gx = abs(fract(x * 0.75) - 0.5) / 0.75, gz = abs(fract(run) - 0.5);
  float line = max(smoothstep(0.012 + 1.3 * fx, 0.0, abs(gx - 0.6667)), smoothstep(0.012 + 1.3 * fz, 0.0, abs(gz - 0.5)));
  line = max(line, 0.16 * exp(-abs(gz - 0.5) * 9.0));
  float near = smoothstep(0.03, 0.42, y) * smoothstep(0.30, 0.95, abs(vUv.x - 0.5) * 2.0 + 0.55 * y), on = smoothstep(0.15, 0.7, uHint);
  gl_FragColor = vec4(hue(uHintB) * line * near * on * (0.78 + 0.24 * uHintBeat), 0.0);
}`;

const BAR_VS = /* glsl */ `
uniform vec4 uPlace[${N}], uTurn[${N}], uSize[${N}];   // where, how large, and how it has just locked; how it is turned; half its size, and its light
varying vec2 vP; flat varying int vI;
void main() {
  vI = gl_InstanceID;
  vec4 at = uPlace[vI]; float far = length(uSize[vI].xyz) * at.z + 0.012;
  vP = position.xy * far;
  gl_Position = at.z > 0.0 ? vec4((at.x + vP.x) * uHintRes.y / uHintRes.x, at.y + vP.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BAR_FS = PARTS + /* glsl */ `
uniform vec4 uPlace[${N}], uTurn[${N}], uSize[${N}];
varying vec2 vP; flat varying int vI;
void main() {
  vec4 q = uTurn[vI]; vec3 h = uSize[vI].xyz * uPlace[vI].z; float px = 2.0 / uHintRes.y, lit = uSize[vI].w, lock = uPlace[vI].w;
  // its outline on the screen: the shadow of a box, bounded by its three kinds of edges
  vec2 e0 = turned(q, vec3(h.x, 0.0, 0.0)).xy, e1 = turned(q, vec3(0.0, h.y, 0.0)).xy, e2 = turned(q, vec3(0.0, 0.0, h.z)).xy;
  vec2 n0 = unit(vec2(-e0.y, e0.x)), n1 = unit(vec2(-e1.y, e1.x)), n2 = unit(vec2(-e2.y, e2.x));
  vec3 off = vec3(abs(dot(vP, n0)) - abs(dot(e1, n0)) - abs(dot(e2, n0)), abs(dot(vP, n1)) - abs(dot(e0, n1)) - abs(dot(e2, n1)), abs(dot(vP, n2)) - abs(dot(e0, n2)) - abs(dot(e1, n2)));
  float out_ = max(off.x, max(off.y, off.z));
  float cover = smoothstep(0.7 * px, -0.7 * px, out_);
  vec3 neon = hue(uHintB) * lit;
  float halo = exp(-max(out_, 0.0) / 0.0035) * 0.10 * (1.0 + 2.0 * lock);
  if (cover <= 0.0) { gl_FragColor = vec4(neon * halo * smoothstep(0.012, 0.004, out_), 0.0); return; }
  // where the ray goes in, and through which face (a pixel on the rim takes the colour just inside it)
  vec2 rim = out_ == off.x ? n0 : out_ == off.y ? n1 : n2, in2 = vP - rim * sign(dot(vP, rim)) * max(out_ + 1.2 * px, 0.0);
  vec3 o = back(q, vec3(in2, 1.0)), d = back(q, vec3(0.0, 0.0, -1.0)); d += (1.0 - step(1e-4, abs(d))) * 1e-4;
  vec3 t = (-sign(d) * h - o) / d; float tin = max(t.x, max(t.y, t.z));
  vec3 p = clamp(o + d * tin, -h, h), face = step(vec3(tin - 1e-6), t); face = face.x > 0.5 ? vec3(1.0, 0.0, 0.0) : face.y > 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec3 left = h - abs(p) + face; float edge = min(left.x, min(left.y, left.z));
  vec3 to = left.x < left.y && left.x < left.z ? vec3(sign(p.x), 0.0, 0.0) : left.y < left.z ? vec3(0.0, sign(p.y), 0.0) : vec3(0.0, 0.0, sign(p.z));
  float bevel = smoothstep(0.0095, 0.0070, edge), rub = vnoise(p.xy * 90.0 + p.z * 70.0) - 0.5;
  vec3 flat_ = -sign(d) * face + face.zxy * rub * 0.03 + 0.17 * p / h * (1.0 - face);          // (a little domed: the light sweeps over it as it turns)
  vec2 at = gl_FragCoord.xy / uHintRes;
  vec3 col = mix(chrome(at, turned(q, unit(flat_)), 3.0), chrome(at, turned(q, unit(-sign(d) * face + to)), 2.0), bevel) * (0.75 + 0.25 * vnoise(p.xy * vec2(24.0, 170.0) + p.zz * vec2(0.0, 130.0)));
  // the line of light let into the face, and within it plates of brushed steel; along the top and the bottom small lit windows
  float in_ = edge - 0.0165, line = smoothstep(0.0016 + px, 0.0016 - 0.4 * px, abs(in_)), panel = smoothstep(0.0, px * 2.0, in_);
  vec2 c = (face.x > 0.5 ? p.zy : face.y > 0.5 ? p.xz : p.xy) * vec2(58.0, 74.0), g = abs(fract(c) - 0.5);
  float soft = 74.0 * px, small = panel * face.y * smoothstep(0.34 + soft, 0.34 - soft, g.x) * smoothstep(0.26 + soft, 0.26 - soft, g.y), who = hash21(floor(c) + float(vI) * 7.0);
  float seam = panel * (1.0 - face.y) * smoothstep(0.0011 + px, 0.0, abs(abs(p.x) - h.x * 0.42));
  col = mix(col, col * mix(0.62, 0.16, face.y), panel) * (1.0 - 0.7 * seam);
  col += neon * small * step(0.42, who) * (0.35 + 0.9 * who * who);
  col += neon * (line * (2.3 + 3.5 * lock) + exp(-abs(in_) / 0.0045) * 0.32 * (1.0 + 2.0 * lock));
  gl_FragColor = vec4(col * cover + neon * halo * (1.0 - cover), cover);
}`;

const SPARK_VS = PARTS + /* glsl */ `
uniform vec4 uBurst;       // where (x, y), seconds since, its number
varying vec2 vQ; varying vec3 vCol;
void main() {
  float i = float(gl_InstanceID), h1 = hash21(vec2(i, uBurst.w)), h2 = hash21(vec2(i + 31.0, uBurst.w * 1.7)), h3 = hash21(vec2(i * 1.9, uBurst.w + 57.0));
  float life = 0.35 + 0.75 * h2 * h2, t = uBurst.z, k = 1.0 - t / life, a = h3 * 6.2832;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vQ = position.xy;
  if (t <= 0.0 || k <= 0.0) return;
  vec2 v = vec2(cos(a), sin(a) * 0.8 + 0.25) * (0.25 + 1.0 * h1 * h1), b = uBurst.xy + vec2(cos(a), sin(a)) * (0.045 + 0.02 * h2);
  float s0 = (1.0 - exp(-t * 2.2)) / 2.2, tt = max(t - 0.030, 0.0), s1 = (1.0 - exp(-tt * 2.2)) / 2.2;
  vec2 p0 = b + v * s0 + vec2(0.0, -0.8) * t * t, p1 = b + v * s1 + vec2(0.0, -0.8) * tt * tt, u = unit(p0 - p1 + vec2(1e-5, 0.0));
  float wide = max(2.0 / uHintRes.y, 0.0012 + 0.0012 * h2);
  vec2 g = mix(p1, p0, position.x * 0.5 + 0.5) + u * position.x * wide + vec2(-u.y, u.x) * position.y * wide;
  gl_Position = vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0);
  vCol = mix(hue(uHintB), vec3(1.0, 0.92, 0.80), smoothstep(0.2, 0.8, k)) * (0.25 + 1.05 * k * k) * min(1.0, uHint * 2.0);
}`;
const SPARK_FS = /* glsl */ `
varying vec2 vQ; varying vec3 vCol;
void main() { gl_FragColor = vec4(vCol * (1.0 - vQ.y * vQ.y) * smoothstep(-1.0, 0.4, vQ.x), 0.0); }`;

export class LettersHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uPlace = { value: BARS.map(function () { return new THREE.Vector4(); }) };
  private uTurn = { value: BARS.map(function () { return new THREE.Vector4(0, 0, 0, 1); }) };
  private uSize = { value: BARS.map(function (b) { return new THREE.Vector4(b.w, b.h, b.d, 0); }) };
  private uBurst = { value: new THREE.Vector4(0, 0, 99, 1) };
  private sparks: THREE.Mesh;
  private size: THREE.Vector2;
  private rnd = numbers(3307);
  private calm = 0;            // beats until sparks may fly again
  private q = new THREE.Quaternion();
  private r = new THREE.Quaternion();
  private e = new THREE.Euler();

  constructor() {
    const grid = hintQuad(GRID_FS), bars = new THREE.Mesh(quads(N), hintMaterial(BAR_VS, BAR_FS, { uPlace: this.uPlace, uTurn: this.uTurn, uSize: this.uSize }));
    this.sparks = new THREE.Mesh(quads(SPARKS), hintMaterial(SPARK_VS, SPARK_FS, { uBurst: this.uBurst }));
    this.size = (grid.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    [grid, bars, this.sparks].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  enter(): void {
    this.rnd = numbers(3307);
    this.calm = 3;
    this.uBurst.value.set(0, 0, 99, 1);
    for (const p of this.uPlace.value) p.set(0, 0, 0, 0);
    for (const s of this.uSize.value) s.w = 0;
    this.sparks.visible = false;
  }

  update(h: HintFrame): void {
    const o = h.own, wide = this.size.x / Math.max(1, this.size.y), P = this.uPlace.value;
    const beat = o.beatInBar + o.beatPhase;
    for (let i = 0; i < N; i++) {
      const b = BARS[i], home = clamp01(h.level * 1.9 - 0.9 * i / N), far = 1 - landing(home), side = Math.sign(b.x);
      // whose turn it is: one of them a bar. It goes round in the bar's first beat, and stands there until it is its turn again
      const turns = Math.floor((o.bar - i) / N), mine = o.bar - i - turns * N === 0, x = mine ? clamp01(beat) : 1;
      const go = x * x * (3 - 2 * x), lock = mine && beat >= 1 ? Math.exp(-(beat - 1) * 2.2) : 0;
      this.e.set(0.16 * Math.sin(h.t * 0.31 + i * 1.7) + 0.38, b.yaw + 0.14 * Math.sin(h.t * 0.23 + i * 2.6), b.lean + side * far * 1.5);
      this.q.setFromEuler(this.e).multiply(this.r.setFromAxisAngle(X, Math.PI / 2 * (turns % 4 + go)));
      P[i].set(b.x * wide + side * far * 0.75, b.y + 0.018 * Math.sin(h.t * 0.5 + i * 2.1), home > 0 ? 1 : 0, lock);
      this.uTurn.value[i].set(this.q.x, this.q.y, this.q.z, this.q.w);
      this.uSize.value[i].w = clamp01(home * 1.6 - 0.4) * (0.8 + 0.35 * Math.exp(-4 * o.beatPhase) * Math.min(1, o.low));
    }
    // sparks: on the beat a bar locks, now and then
    this.calm -= h.dt * o.bpm / 60;
    const who = ((o.bar % N) + N) % N;
    if (o.onBeat && o.beatInBar === 1 && this.calm <= 0 && h.level > 0.5) {
      this.uBurst.value.set(P[who].x, P[who].y, 0, 1 + Math.floor(this.rnd() * 400));
      this.calm = REST;
    }
    this.uBurst.value.z = Math.min(99, this.uBurst.value.z + h.dt);
    this.sparks.visible = this.uBurst.value.z > 0 && this.uBurst.value.z < 1.2;
  }
}
const X = new THREE.Vector3(1, 0, 0);
