// Particles' hint over another scene (Scene.hint, hints.ts): its phoenix, small, at the upper right: two wings of sparks
// that open as the hint grows and beat once a bar, down on the bar line of its own track, with a tail of embers; and at the
// foot, by the edges, sparks and ash on a slow wind. As it leaves the wings come apart into sparks that drift away.
//
// Every spark is a short streak from where it was a moment ago to where it is, as in the scene. Its place is worked out from
// a few numbers, so that nothing has to be remembered.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads } from './hint-parts';

const WINGS = 5200, ASH = 130;

const VS = PARTS + /* glsl */ `
attribute vec4 aA, aB;     // which wing or none (0, 1, 2), along the arm, along the feather, across it; and four numbers of its own
uniform vec4 uBird;        // where it hovers (x, y), how large, how far its wings are open
uniform vec4 uBeats;       // the wings' beat in bars; how far they have come apart; the kick; sparks at the foot
varying vec2 vQ; varying vec3 vCol; varying float vLong;
const float TAU = 6.2831853;
float beatOf(float x) { return cos(TAU * x + 0.75 * sin(TAU * x)); }   // 1 at the top, on the bar line, down fast, up slowly
vec2 along(float a) { return vec2(cos(a), sin(a)); }
/** A spark of a wing, ago seconds ago: its place about the bird's breast, and how hot it is. */
vec3 wing(float ago) {
  float side = aA.x < 0.5 ? -1.0 : 1.0, open = uBird.w, u = aA.y, t = uHintT - ago, bar = uBeats.x - ago * 0.55, row = step(0.62, aB.x), id = floor(u * 17.0);
  u = (id + 0.5) / 17.0;
  float seed = hash11(id * 3.7 + row * 17.0), b1 = beatOf(bar - 0.02), b2 = beatOf(bar - 0.08), b3 = beatOf(bar - 0.15);
  float a1 = mix(1.25, 0.86 + 0.24 * b1, open), a2 = mix(0.2, 0.50 + 0.26 * b2, open), a3 = mix(-0.8, 0.30 + 0.36 * b3, open), iu = 1.0 - u;
  vec2 j0 = vec2(0.055, 0.05), j1 = j0 + along(a1) * 0.36, j2 = j1 + along(a2) * 0.36, j3 = j2 + along(a3) * 0.36;
  vec2 arm = j0 * (iu * iu * iu) + j1 * (3.0 * iu * iu * u) + j2 * (3.0 * iu * u * u) + j3 * (u * u * u);
  float flow = fract(aA.z + t * (0.16 + 0.06 * seed)), len = (row > 0.5 ? 0.30 : mix(0.50, 0.66, u)) * (0.9 + 0.2 * seed) * mix(0.6, 1.0, open);
  float dir = (u < 0.5 ? mix(a1, a2, u * 2.0) : mix(a2, a3, u * 2.0 - 1.0)) - mix(1.75, 0.15, smoothstep(0.30, 1.0, u));
  float w = aB.y < 0.2 ? 0.0 : aA.w * 2.0 - 1.0, wide = 0.040 * sqrt(max(sin(3.14159 * min(1.0, 0.06 + 0.94 * sqrt(flow))), 0.0));
  vec2 d = along(dir + ((b3 - b1) * 0.22 - 0.10) * flow * flow), p = arm + d * (flow + abs(w) * 0.05) * len + vec2(-d.y, d.x) * w * wide;
  float tip = flow * flow;
  p += vec2(sin(p.y * 14.0 - t * 4.0 + seed * 9.0), 0.5 + 0.6 * sin(p.x * 11.0 + t * 3.3 + seed * 5.0)) * tip * 0.045;
  // near the end of the hint the wind takes them, the tips first
  float gone = smoothstep(aB.z * 0.7, aB.z * 0.7 + 0.3, uBeats.y);
  p += gone * gone * vec2(0.5 + 0.5 * aB.w, 0.10 + 0.5 * sin(aB.w * 40.0 + t * 0.7)) * vec2(side * 0.9, 1.0);
  float heat = (row > 0.5 ? mix(1.1, 0.6, flow) : mix(0.9, 0.42, flow)) * (w == 0.0 ? 1.7 : 1.0) * smoothstep(0.0, 0.05, flow) * (1.0 - smoothstep(0.80, 1.0, flow));
  heat *= mix(0.45, 1.0, smoothstep(0.0, 0.3, u)) * smoothstep(u * 0.45, u * 0.45 + 0.5, open) * (1.0 - gone);
  return vec3(p.x * side, p.y, heat);
}
/** The breast, the crown and the tail, that streams down and sways. */
vec3 body(float ago) {
  float t = uHintT - ago, flow = fract(aA.z + t * (0.18 + 0.05 * aB.z)), k = aB.x, bar = uBeats.x - ago * 0.55; vec2 p; float heat;
  if (k < 0.32) { float a = aA.y * TAU, r = sqrt(aB.y) ; p = vec2(cos(a) * 0.105 * r, 0.02 + sin(a) * 0.15 * r); heat = 1.2 - 0.6 * r; }
  else if (k < 0.42) { float f = floor(aA.y * 5.0) - 2.0; p = vec2(0.0, 0.19) + along(1.5708 - f * 0.30) * flow * 0.16; heat = 1.0 - flow; }
  else { float f = floor(aA.y * 7.0) - 3.0, l = flow * (0.80 - 0.05 * abs(f)); p = vec2(f * 0.012 + f * 0.085 * l + 0.05 * sin(l * 6.0 - t * 1.8 + f) * l, -0.10 - l); p += (vec2(aA.w, aB.w) - 0.5) * 0.030 * (0.3 + l); heat = mix(0.95, 0.25, flow) * smoothstep(0.0, 0.05, flow); }
  p.y += 0.035 * beatOf(bar + 0.45);
  float gone = smoothstep(aB.z * 0.7, aB.z * 0.7 + 0.3, uBeats.y);
  p += gone * gone * vec2(aB.w - 0.5, -0.4 * aA.w);
  return vec3(p, heat * (1.0 - gone) * smoothstep(0.0, 0.35, uBird.w));
}
void main() {
  float wide = 0.5 * uHintRes.x / uHintRes.y, big = pow(aB.w, 5.0); vec2 at, was; float heat, size;
  if (aA.x < 1.5) {
    vec3 a = wing(0.0), b = wing(0.055);
    at = uBird.xy + a.xy * uBird.z; was = uBird.xy + b.xy * uBird.z; heat = a.z; size = mix(0.0011, 0.0027, big);
    if (length(a.xy - b.xy) > 0.2) was = at;             // it has just begun anew at its root
  } else if (aA.x < 2.5) {
    vec3 a = body(0.0), b = body(0.055);
    at = uBird.xy + a.xy * uBird.z; was = uBird.xy + b.xy * uBird.z; heat = a.z; size = mix(0.0011, 0.0027, big);
    if (length(a.xy - b.xy) > 0.2) was = at;
  } else {
    // sparks and ash at the foot, by the edges, on a slow wind
    float side = aA.y < 0.5 ? -1.0 : 1.0, life = fract(aA.z + uHintT * (0.05 + 0.05 * aB.x)), y = -0.53 + 0.62 * life * (0.5 + 0.5 * aB.y);
    at = vec2(side * (wide + 0.02 - 0.36 * aA.w * aA.w) + 0.05 * sin(uHintT * 0.6 + aB.z * 30.0 + life * 5.0) - side * 0.05 * life, y);
    was = at - vec2(0.05 * 0.6 * cos(uHintT * 0.6 + aB.z * 30.0 + life * 5.0) - side * 0.004, 0.62 * (0.05 + 0.05 * aB.x)) * 0.20;
    heat = smoothstep(0.0, 0.1, life) * pow(max(1.0 - life, 0.0), 1.3) * smoothstep(aB.w, aB.w + 0.15, uBeats.w * 1.15) * (0.75 + 0.25 * sin(uHintT * (5.0 + 6.0 * aB.x) + aB.y * 60.0)); size = mix(0.0010, 0.0028, aB.w * aB.w * aB.w);
  }
  size = max(size, 0.75 / uHintRes.y);
  vec2 way = at - was; float l = length(way); vec2 dir = l > 1e-6 ? way / l : vec2(1.0, 0.0), n = vec2(-dir.y, dir.x);
  vQ = position.xy; vLong = l / size;
  vec2 p = mix(was, at, position.x * 0.5 + 0.5) + dir * position.x * size * 2.0 + n * position.y * size * 2.0;
  // white at the quill, then the first colour, then the second at the cool tips; a coal's red under all of it
  vec3 A = mix(hue(uHintA), vec3(0.66, 0.24, 0.03), 0.70), B = mix(hue(uHintB), vec3(0.56, 0.085, 0.010), 0.60);
  vCol = (heat > 0.9 ? mix(A, vec3(0.62, 0.40, 0.16), clamp((heat - 0.9) * 1.2, 0.0, 0.8)) : mix(B, A, clamp(heat * 1.2, 0.0, 1.0))) * heat * heat * (1.0 + 0.5 * uBeats.z) * (0.30 + 2.6 * big) * (aA.x > 2.5 ? 1.6 : 0.24);
  gl_Position = heat > 0.004 ? vec4(p.x * 2.0 * uHintRes.y / uHintRes.x, p.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FS = /* glsl */ `
varying vec2 vQ; varying vec3 vCol; varying float vLong;
void main() {
  float head = clamp(vQ.x * 0.5 + 0.5, 0.0, 1.0), x = max(abs(vQ.x) * (vLong + 4.0) * 0.5 - vLong * 0.5, 0.0) * 0.5, y = vQ.y / mix(0.35, 1.0, head), d = x * x + y * y;   // (thin at its tail)
  float a = exp(-d * 4.0) * smoothstep(1.0, 0.7, d);
  gl_FragColor = vec4(vCol * a * mix(1.0, 3.8, head * head), 0.0) * smoothstep(0.0, 0.10, uHint);
}`;
/** The dusk the bird hangs in, so that it can be seen over a bright picture too, and the glow of its fire. */
const DUSK_VS = /* glsl */ `
uniform vec4 uBird;
varying vec2 vP;
void main() { vP = position.xy * 1.75; gl_Position = uBird.w > 0.0 ? vec4((uBird.x + vP.x * uBird.z) * 2.0 * uHintRes.y / uHintRes.x, (uBird.y + vP.y * uBird.z) * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`;
const DUSK_FS = PARTS + /* glsl */ `
uniform vec4 uBird, uBeats;
varying vec2 vP;
void main() {
  vec2 q = (vP - vec2(0.0, 0.12)) * vec2(0.72, 1.0); float r = length(q), on = uBird.w * (1.0 - uBeats.y) * smoothstep(0.0, 0.1, uHint);
  vec3 fire = mix(hue(uHintB), vec3(0.40, 0.13, 0.03), 0.5) * (exp(-r * 3.2) * 0.10 + exp(-dot(vP, vP) * 26.0) * 0.30) * (1.0 + 0.5 * uBeats.z) * smoothstep(1.5, 0.9, r);
  gl_FragColor = vec4(fire, max(0.80, hold(gl_FragCoord.xy / uHintRes, 0.30)) * exp(-r * r * r * 0.9) * smoothstep(1.45, 0.8, r)) * on;
}`;

export class ParticlesHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uBird = { value: new THREE.Vector4() };
  private uBeats = { value: new THREE.Vector4() };
  private size: THREE.Vector2;

  constructor() {
    const rnd = numbers(2027), n = WINGS + ASH, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const wing = i < WINGS * 0.8 ? i % 2 : i < WINGS ? 2 : 3;
      a.set([wing, rnd(), rnd(), rnd()], i * 4); b.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    }
    const own = { uBird: this.uBird, uBeats: this.uBeats };
    const dusk = new THREE.Mesh(quads(1), hintMaterial(DUSK_VS, DUSK_FS, own)), sparks = new THREE.Mesh(quads(n, { aA: [a, 4], aB: [b, 4] }), hintMaterial(VS, FS, own));
    dusk.frustumCulled = sparks.frustumCulled = false; sparks.renderOrder = 1;
    this.size = (sparks.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.scene.add(dusk, sparks);
    this.enter();
  }

  enter(): void { this.uBird.value.set(0, 0, 0, 0); this.uBeats.value.set(0, 0, 0, 0); }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), leaving = h.side === 'leaving';
    // (coming the wings open out of a small fire; leaving they come apart in the wind)
    const open = landing(clamp01((h.level - 0.10) / (leaving ? 0.25 : 0.75))), apart = leaving ? 1 - clamp01((h.level - 0.08) / 0.8) : 0;
    this.uBird.value.set(wide - 0.323 + 0.012 * Math.sin(h.t * 0.37), 0.225 + 0.012 * Math.sin(h.t * 0.53), 0.195, open);
    const bar = ((o.bar % 64) + 64) % 64 + (o.beatInBar + o.beatPhase) / 4;
    this.uBeats.value.set(bar, apart, Math.exp(-5 * o.beatPhase) * Math.min(1, o.low), clamp01(h.level * 1.1));
  }
}
