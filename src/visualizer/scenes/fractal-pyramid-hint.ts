// Fractal Pyramid's hint over another scene (Scene.hint, hints.ts): its crystals. A large one hangs at each side of the
// picture; as the hint grows a second one parts from each, on a beat, and every beat of its own track clicks them round by a
// step. They are glass: the picture is seen through them, bent, and split into its colours, and on every face lines of light
// draw the scene's triangles within triangles. Now and then a star of light on one of their points. As it leaves they fold
// back into one another, and the last two go out.
//
// A crystal is a double pyramid, worked out for every pixel of its small quad: where the ray goes in, how it is bent, and
// where it comes out again.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads, Steps, Travel } from './hint-parts';

/** The two that are there first (shares of half the picture), how far apart a pair stands, and from which level on. */
const FIRST = [{ x: -0.80, y: 0.24 }, { x: 0.81, y: -0.04 }];
const APART = { x: 0.13, y: 0.72 }, PARTS_AT = 0.34;
const N = 4;

const VS = /* glsl */ `
uniform vec4 uAt[${N}], uHow[${N}];   // where (x, y), how large, how far it is turned; how it leans, how much there is of it, a star on its point, its number
varying vec2 vP; flat varying int vI;
void main() {
  vI = gl_InstanceID;
  vec4 at = uAt[vI]; vP = position.xy * at.z * vec2(1.25, 2.25);
  gl_Position = at.z > 0.0 ? vec4((at.x + vP.x) * uHintRes.y / uHintRes.x, at.y + vP.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FS = PARTS + /* glsl */ `
uniform vec4 uAt[${N}], uHow[${N}];
varying vec2 vP; flat varying int vI;
const vec3 SHAPE = vec3(0.60, 1.42, 0.60);     // half as wide as it is high
float sa, ca, sl, cl;
vec3 into(vec3 v) { v.xy = vec2(cl * v.x + sl * v.y, cl * v.y - sl * v.x); return vec3(ca * v.x - sa * v.z, v.y, ca * v.z + sa * v.x); }
vec3 outOf(vec3 v) { v = vec3(ca * v.x + sa * v.z, v.y, ca * v.z - sa * v.x); v.xy = vec2(cl * v.x - sl * v.y, cl * v.y + sl * v.x); return v; }
/** Through the eight faces: in and out (x, y), how much later the ray meets the next face than the one it goes in by (z), and that face. */
vec3 through(vec3 o, vec3 d, out vec3 nin, out vec3 nout) {
  float a = -1e3, b = 1e3, next = -1e3; nin = nout = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < 8; i++) {
    vec3 n = vec3((i & 1) == 0 ? 1.0 : -1.0, (i & 2) == 0 ? 1.0 : -1.0, (i & 4) == 0 ? 1.0 : -1.0) / SHAPE;
    float k = dot(n, d), t = (1.0 - dot(n, o)) / (abs(k) < 1e-4 ? 1e-4 : k);
    if (k < 0.0) { if (t > a) { next = a; a = t; nin = n; } else next = max(next, t); } else if (t < b) { b = t; nout = n; }
  }
  return vec3(a, b, a - next);
}
void main() {
  vec4 at = uAt[vI], how = uHow[vI]; float px = 2.0 / uHintRes.y / at.z;            // in units of the crystal
  vec2 p = vP / at.z;
  sa = sin(at.w); ca = cos(at.w); sl = sin(how.x); cl = cos(how.x);
  vec3 col = vec3(0.0); float cover = 0.0;
  vec3 pc = hue(uHintB), warm = mix(pc, vec3(0.42, 0.40, 0.36), 0.5);
  // the glow about it, gone at the rim of its quad
  float far = length(p * vec2(1.35, 0.72)), glow = exp(-far * 2.6) * 0.055 * smoothstep(1.6, 0.7, far);
  // (seen a little from above, as its scene has it)
  vec3 eye = unit(vec3(0.0, -0.20, -1.0)), o = into(vec3(p, 4.0) - vec3(0.0, eye.y * 4.0, 0.0)), d = into(eye), nin, nout;
  vec3 t = through(o, d, nin, nout);
  float thick = t.y - t.x, thin = clamp(fwidth(thick), 1e-4, 1.0);
  vec3 share = abs(o + d * t.x) / SHAPE, fine = clamp(fwidth(share), 0.011, 0.12);     // (the lines are never finer than can be seen from far away)
  if (thick > 0.0) {
    cover = clamp(thick / (1.5 * thin), 0.0, 1.0);
    vec3 q = o + d * t.x, n = unit(nin), r = refract(d, n, 0.68), a2, b2, m;
    vec3 t2 = through(q - r * 4.0, r, a2, b2);
    m = unit(b2);
    // what is behind it: bent by both faces, red the least and blue the most
    vec2 bend = outOf(r - d).xy * 0.42 - outOf(m).xy * 0.20, uv = gl_FragCoord.xy / uHintRes, k = at.z * 1.9 * vec2(uHintRes.y / uHintRes.x, 1.0);
    vec3 see = vec3(behind(uv + bend * k * 0.80, 1.5).r, behind(uv + bend * k, 1.5).g, behind(uv + bend * k * 1.24, 1.5).b);
    // each face has a tone of its own, and the far faces show through
    vec3 nw = outOf(n), mw = outOf(m);
    float tone = 0.30 + 0.70 * pow(clamp(dot(nw, unit(vec3(-0.45, 0.65, 0.6))), 0.0, 1.0), 1.5), under = 0.5 + 0.5 * dot(mw, unit(vec3(0.7, -0.3, -0.6)));
    vec3 rain = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + 1.3 * under + 0.35 * q.y + 0.2 * tone));
    float rim = pow(max(1.0 - abs(dot(nw, eye)), 0.0), 3.0);
    // a face is a triangle: its corners' shares; the middle of it, and of each part again, is cut out by lines of light
    vec3 bc = share; float net = 0.0, hole = 0.0, w = 1.0;
    for (int k = 0; k < 3; k++) {
      vec3 c = abs(bc - 0.5) / (fine * w); float mid = step(max(bc.x, max(bc.y, bc.z)), 0.5), l = min(c.x, min(c.y, c.z));
      net = max(net, mid * smoothstep(1.7, 0.5, l) * (1.0 - 0.28 * float(k))); hole = max(hole, mid * (1.0 - 0.3 * float(k)));
      if (mid > 0.5) break;
      bc = bc * 2.0 - step(0.5, bc); w *= 2.0;
    }
    col = see * mix(0.80, 0.52, tone) * (0.75 + 0.25 * hole) + chrome(uv, nw, 4.0) * (0.12 + 0.60 * rim) * (1.0 - 0.6 * hole);
    col += (warm * 0.34 * tone * tone * (1.0 - 0.75 * hole) + rain * (0.05 + 0.20 * under * under) * (0.35 + 0.65 * hole)) * (0.80 + 0.20 * uHintBeat);
    col += (warm + 0.06) * net * (0.95 + 0.30 * uHintBeat);
    // its edges, near and far: lines of light
    float near = smoothstep(3.6 * px, 0.4 * px, t.z * 0.9), seam = smoothstep(0.028 + px, 0.0, abs(q.y));
    vec3 e2 = abs(o + d * t.y) / SHAPE; float back_ = smoothstep(0.030 + px, 0.0, min(e2.x, min(e2.y, e2.z)));
    col += (warm * 1.5 + 0.18) * (near * 0.75 + 0.55 * seam + back_ * 0.30) + warm * smoothstep(5.0, 1.0, thick / thin) * 0.55;
  }
  // a star of light on its upper point
  vec2 s = p - (vec2(-sl, cl) * SHAPE.y * 0.98); float l = length(s);
  float star = how.z * (0.012 / (0.012 + l * l * 6.0) * 0.6 + exp(-abs(s.x) * 60.0 - abs(s.y) * 4.5) + exp(-abs(s.y) * 60.0 - abs(s.x) * 4.5)) * smoothstep(0.85, 0.2, l);
  float a = cover * how.y;
  gl_FragColor = vec4(col * a + (warm * glow * (0.9 + 0.3 * uHintBeat) * (1.0 - cover) + (warm + 0.35) * star) * how.y, a);
}`;

export class FractalPyramidHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uAt = { value: Array.from({ length: N }, function () { return new THREE.Vector4(); }) };
  private uHow = { value: Array.from({ length: N }, function (_, i) { return new THREE.Vector4(0, 0, 0, i); }) };
  private size: THREE.Vector2;
  private want = 0;            // whether they have parted: decided on a beat
  private apart = 0;           // and how far
  private star = { who: 0, age: 99 };
  private calm = 0;            // beats until the next star
  private rnd = numbers(811);
  private fresh = true;
  private travel = new Travel();
  private steps = new Steps();

  constructor() {
    const m = new THREE.Mesh(quads(N), hintMaterial(VS, FS, { uAt: this.uAt, uHow: this.uHow }));
    this.size = (m.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    m.frustumCulled = false;
    this.scene.add(m);
    this.enter();
  }

  enter(): void {
    this.travel.enter(); this.steps.enter();
    this.want = this.apart = 0;
    this.star = { who: 0, age: 99 };
    this.calm = 9;
    this.rnd = numbers(811);
    this.fresh = true;
    for (const a of this.uAt.value) a.set(0, 0, 0, 0);
    for (const w of this.uHow.value) { w.x = w.y = w.z = 0; }
  }

  update(h: HintFrame): void {
    const o = h.own, wide = this.size.x / Math.max(1, this.size.y), beats = h.dt * o.bpm / 60;
    this.travel.go(h);
    // one becomes two on a beat, as the hint has grown; and they fold together again as it goes
    if (this.fresh || o.onBeat) this.want = h.level >= PARTS_AT ? 1 : 0;
    this.apart = this.fresh ? this.want : this.apart + Math.max(-beats / 4, Math.min(beats / 4, this.want - this.apart));
    this.fresh = false;
    // a star now and then, on a bar line
    this.calm -= beats;
    this.star.age += h.dt;
    if (o.onBar && this.calm <= 0 && h.level > 0.4) { this.star = { who: Math.floor(this.rnd() * N), age: 0 }; this.calm = 11; }
    // every beat a step round, quick, and at rest again before the next
    const come = this.steps.go(this.travel.beat + clamp01(o.beatPhase * 2.2), 2.6 * beats), step = (Math.floor(come) + landing(come % 1)) * Math.PI / 10;
    const x = this.apart * this.apart * (3 - 2 * this.apart);
    for (let i = 0; i < N; i++) {
      const f = FIRST[i >> 1], out = Math.sign(f.x), twin = i & 1, way = twin ? -1 : 1;
      // (a twin that has not parted yet is not drawn: it stands in the other one)
      this.uAt.value[i].set(f.x * wide + out * x * (twin ? -0.35 : 1) * APART.x, f.y + x * way * APART.y / 2 + 0.022 * Math.sin(h.t * 0.6 + i * 2.4), twin && x <= 0 ? 0 : 0.265 * (1 - (twin ? 0.24 : 0.08) * x),
        way * step + i * 0.9 + 0.06 * Math.sin(h.t * 0.7 + i));
      this.uHow.value[i].set(0.09 * Math.sin(h.t * 0.33 + i * 1.9) + (twin ? 0.10 : -0.04) * x * out, clamp01(h.level * 4) * (twin ? clamp01(x * 6) : 1),
        i === this.star.who ? Math.sin(Math.PI * clamp01(this.star.age / 0.9)) * h.level : 0, i);
    }
  }
}
