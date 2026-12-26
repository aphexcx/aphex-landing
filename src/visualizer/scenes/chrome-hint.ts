// Chrome's hint over another scene (Scene.hint, hints.ts): its laser hall. From the four corners thin beams reach along the
// sides of the picture, one more on every few beats, and on every beat of its own track the fans snap to the next angle.
// Beads of chrome rise slowly past them, and mirror the picture and the beams. As it leaves the beams go out one by one and
// the beads rise out of the picture.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads } from './hint-parts';

/** The lamps: where (shares of half the picture; just outside it), the way each looks (degrees), and how it sweeps. */
const LAMPS = [
  { x: -1.03, y: -1.04, to: 74, swing: 11 }, { x: 1.03, y: 1.04, to: 252, swing: 12 },
  { x: 1.03, y: -1.04, to: 108, swing: 10 }, { x: -1.03, y: 1.04, to: 290, swing: 12 },
];
const FAN = 4, BEAMS = LAMPS.length * FAN, BEADS = 5;

const BEAM_VS = PARTS + /* glsl */ `
uniform vec4 uBeam[${BEAMS}];   // where it starts, its angle, how bright
varying vec2 vQ; varying vec3 vCol; varying float vPx;
void main() {
  vec4 b = uBeam[gl_InstanceID]; vec2 d = vec2(cos(b.z), sin(b.z));
  float px = 2.0 / uHintRes.y, half_ = 0.040, l = 1.85;
  vQ = vec2(position.x * 0.5 + 0.5, position.y * half_); vPx = px;
  vec2 g = b.xy + d * vQ.x * l + vec2(-d.y, d.x) * vQ.y;
  gl_Position = b.w > 0.002 ? vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  int fan = gl_InstanceID - (gl_InstanceID / ${FAN}) * ${FAN};
  vCol = hue(fan == 1 ? uHintA : uHintB) * b.w;
}`;
const BEAM_FS = PARTS + /* glsl */ `
varying vec2 vQ; varying vec3 vCol; varying float vPx;
void main() {
  // a hard line with a soft glow in the haze; it thins out on its way
  float y = abs(vQ.y), w = max(0.0019, 0.62 * vPx), line = smoothstep(w + 0.75 * vPx, w - 0.75 * vPx, y);
  float haze = 0.60 + 0.55 * vnoise(vec2(vQ.x * 9.0 - uHintT * 0.35, vQ.x * 3.0 + uHintT * 0.2)), go = (1.0 - smoothstep(0.25, 1.0, vQ.x)) * (0.45 + 0.55 * exp(-vQ.x * 3.0));
  vec3 c = vCol * (line * 2.5 + exp(-y / 0.0085) * 0.40 * haze * smoothstep(0.040, 0.016, y)) + vec3(0.8) * line * lum(vCol);
  c += vCol * exp(-vQ.x * 34.0) * exp(-y / 0.012) * smoothstep(0.040, 0.016, y) * 1.4;                    // the haze before the lamp
  c *= 1.0 + 1.3 * min(lum(behind(gl_FragCoord.xy / uHintRes, 5.0)), 1.0);                                      // (over a bright picture they burn brighter)
  gl_FragColor = vec4(c * go * (0.75 + 0.25 * haze), 0.0);
}`;

const BEAD_VS = /* glsl */ `
uniform vec4 uBead[${BEADS}];   // where, how large, how much of it there is
varying vec2 vP; flat varying int vI;
void main() {
  vI = gl_InstanceID; vec4 b = uBead[vI]; vP = position.xy * 1.25;
  gl_Position = b.z > 0.0 && b.w > 0.0 ? vec4((b.x + vP.x * b.z) * uHintRes.y / uHintRes.x, b.y + vP.y * b.z, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BEAD_FS = PARTS + /* glsl */ `
uniform vec4 uBead[${BEADS}], uBeam[${BEAMS}];
varying vec2 vP; flat varying int vI;
void main() {
  vec4 b = uBead[vI]; float r2 = dot(vP, vP), r = sqrt(r2), px = 2.0 / uHintRes.y / b.z, cover = smoothstep(1.0 + 0.7 * px, 1.0 - 0.7 * px, r);
  if (cover <= 0.0) discard;
  vec3 n = vec3(vP / max(1.0, r), sqrt(max(1.0 - r2, 0.0))), s = reflect(vec3(0.0, 0.0, -1.0), n);
  // the whole picture in a ball: the middle shows what stands before it, the rim all that is behind
  vec2 at = vec2(b.x * uHintRes.y / uHintRes.x, b.y) * 0.5 + 0.5, see = mix(vec2(0.5), at, 0.45) + s.xy * vec2(0.40, 0.52) * (1.15 - 0.35 * s.z);
  vec3 c = behind(see, 3.6 + 1.6 * smoothstep(0.75, 1.0, r)), room = min(behind(vec2(0.5), 7.0), 1.2);
  // (out of focus and darker than the picture, or a ball would hide in a busy one; its rim is the brightest of it)
  c = c / (1.0 + 0.9 * c) * (0.28 + 0.62 * smoothstep(-0.5, 0.6, s.y)) * (1.0 - 0.60 * smoothstep(0.62, 0.86, r) * smoothstep(1.0, 0.90, r));
  // a black floor low in it, the hall's long lamp over it, the edge that catches all the light there is
  c *= 1.0 - 0.72 * smoothstep(-0.22, -0.30, s.y) * smoothstep(-0.95, -0.30, s.y);
  c += (room * 0.8 + 0.12) * (exp(-sq((s.y - 0.55) / 0.07)) * smoothstep(0.85, 0.3, abs(s.x)) + 0.9 * exp(-dot(n.xy - vec2(-0.36, 0.46), n.xy - vec2(-0.36, 0.46)) * 90.0) * 2.5) + (room * 1.3 + 0.10) * pow(r2, 7.0);
  // the beams run over it as bent lines
  vec3 lit = vec3(0.0);
  for (int i = 1; i < ${2 * FAN}; i += ${FAN}) {
    vec4 m = uBeam[i]; if (m.w < 0.01) continue;
    vec2 d = vec2(cos(m.z), sin(m.z)); float k = dot(s.xy * 0.9 - d.yx * vec2(1.0, -1.0) * (0.75 - 0.10 * float(i)), vec2(-d.y, d.x));
    lit += hue(uHintB) * m.w * (exp(-abs(k) / 0.010) * 0.55 + exp(-abs(k) / 0.08) * 0.07);
  }
  c += lit * (1.0 - smoothstep(0.92, 1.0, r));
  float a = cover * b.w;
  gl_FragColor = vec4(c * a, a);
}`;

/** On every beat another one of a fan is the brightest. */
function first(k: number): number { return ((k % FAN) + FAN) % FAN === 0 ? 1.25 : 0.88; }

export class ChromeHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uBeam = { value: Array.from({ length: BEAMS }, function () { return new THREE.Vector4(); }) };
  private uBead = { value: Array.from({ length: BEADS }, function () { return new THREE.Vector4(); }) };
  private bead = Array.from({ length: BEADS }, function () { return { x: 0, y: 0, r: 0, up: 0, on: 0 }; });
  private size: THREE.Vector2;
  private rnd = numbers(5113);
  private fresh = true;

  constructor() {
    const beams = new THREE.Mesh(quads(BEAMS), hintMaterial(BEAM_VS, BEAM_FS, { uBeam: this.uBeam })), beads = new THREE.Mesh(quads(BEADS), hintMaterial(BEAD_VS, BEAD_FS, { uBead: this.uBead, uBeam: this.uBeam }));
    this.size = (beams.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    [beams, beads].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  enter(): void {
    this.rnd = numbers(5113);
    this.fresh = true;
    for (const b of this.uBeam.value) b.set(0, 0, 0, 0);
    for (const b of this.uBead.value) b.set(0, 0, 0, 0);
  }

  /** A bead sets out: at one side, never in the middle. `y`: where it is now. */
  private set(i: number, y: number): void {
    const b = this.bead[i], side = i % 2 ? 1 : -1, big = i < 2 ? 1 : this.rnd() * this.rnd();
    b.r = 0.054 + 0.070 * big; b.x = side * (0.96 - 0.30 * this.rnd() * (1 - 0.5 * big)); b.y = y; b.up = 0.055 + 0.05 * this.rnd() - 0.02 * big; b.on = 0;
  }

  update(h: HintFrame): void {
    const o = h.own, wide = this.size.x / Math.max(1, this.size.y), beats = h.dt * o.bpm / 60;
    // The fans: on every beat to the next of eight angles, quick, and they stand there; one more beam as the hint grows
    const k = Math.floor(o.beatPos), go = landing(o.beatPhase * 2.6), kick = Math.exp(-4 * o.beatPhase) * Math.min(1, o.low);
    for (let i = 0; i < BEAMS; i++) {
      const l = LAMPS[Math.floor(i / FAN)], n = i % FAN, lamp = Math.floor(i / FAN);
      const pose = function (b: number): number { const s = ((b + lamp * 3) % 8 + 8) % 8; return Math.sin(s * Math.PI / 4) * l.swing + (n - 1.5) * (5.5 + 3.5 * Math.cos(s * Math.PI / 2)); };
      const order = (n * LAMPS.length + lamp) / BEAMS, lit = clamp01((h.level - 0.08 - 0.72 * order) * 6);
      this.uBeam.value[i].set(l.x * wide, l.y, (l.to + pose(k - 1) + (pose(k) - pose(k - 1)) * go) * Math.PI / 180, lit * (0.68 + 0.16 * kick) * (first(k - 1 + n) + (first(k + n) - first(k - 1 + n)) * go));
    }
    // The beads: slowly up, each its own way; one that is out at the top begins again below
    for (let i = 0; i < BEADS; i++) {
      const b = this.bead[i];
      if (this.fresh) this.set(i, -0.85 + 1.6 * ((i * 0.618) % 1));
      b.y += b.up * h.dt * (h.side === 'leaving' ? 2 : 1);
      if (b.y > 1 + b.r * 1.3) this.set(i, -1 - 0.12 * this.rnd() - 0.09);
      const want = clamp01((h.level - 0.10 - 0.55 * i / BEADS) * 5);
      b.on = this.fresh ? want : b.on + Math.max(-beats / 2, Math.min(beats / 2, want - b.on));
      this.uBead.value[i].set(b.x * wide + 0.02 * Math.sin(h.t * 0.7 + i * 2.2), b.y, b.r * (0.35 + 0.65 * b.on), Math.min(1, b.on * 2));
    }
    this.fresh = false;
  }
}
