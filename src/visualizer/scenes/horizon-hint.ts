// Horizon's hint over another scene (Scene.hint, hints.ts): its eclipse, small, high at the left. The banded sun comes up
// there, and the real Moon slides over it, a little on every beat of its own track, until only the corona stands round a
// black disc; then, now and then on a bar line, a last bead of the sun breaks out at the Moon's edge. As it leaves the Moon
// slides off again and the sun goes out.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads, Travel } from './hint-parts';

/** The sun's size and the Moon's, and how far off the Moon begins, in heights of the picture. */
const SUN = 0.082, MOON = 0.0865, WAY = [0.185, -0.085];
/** Beats of rest between two beads, and how long one shines. */
const REST = 14, SHINE = 3.5;

const VS = /* glsl */ `
varying vec2 vP;
uniform vec4 uEclipse;
void main() {
  vP = position.xy * 0.35;
  vec2 at = vec2(-0.5 * uHintRes.x / uHintRes.y + 0.205, 0.315 - 0.05 * uEclipse.w) + vP;
  gl_Position = uHint > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FS = PARTS + /* glsl */ `
uniform sampler2D uMoonMap, uMoonN;   // the real Moon's near side: its ground's light; its slopes
uniform vec4 uEclipse;                // the Moon's middle from the sun's; how much of the sun it covers; how far the sun still has to rise
uniform vec3 uBead;                   // where on the edge the last bead stands (an angle), how bright it is; the corona's breath
varying vec2 vP;
const float S = ${SUN.toFixed(3)}, M = ${MOON.toFixed(4)};
void main() {
  float px = 1.5 / uHintRes.y, r = length(vP), q = r / S, up = smoothstep(0.0, 0.14, uHint), total = uEclipse.z;
  float window = smoothstep(0.35, 0.21, r);
  if (window <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 A = mix(hue(uHintA), vec3(0.36, 0.34, 0.31), 0.35), B = hue(uHintB), C = hue(uHintC), W = vec3(0.36, 0.35, 0.33);
  // the sun: warm above, the second colour below, cut by the dark bands that widen towards its foot
  float y = vP.y / S, disk = smoothstep(S + px, S - px, r), band = fract((0.30 - y) * 4.6), wide = clamp((0.30 - y) * 0.42, 0.0, 0.62), aa = 4.6 * px / S;
  float slat = 1.0 - smoothstep(0.0, 2.0 * aa, wide) * smoothstep(-aa, aa, band) * (1.0 - smoothstep(wide - aa, wide + aa, band));
  vec3 sun = mix(B, A, smoothstep(-0.7, 0.75, y)) * (2.5 + 0.5 * uHintBeat) * (0.85 + 0.15 * sqrt(max(1.0 - q * q, 0.0)));
  float left = 1.0 - total;
  vec3 light = sun * disk * slat + mix(B, A, 0.4) * exp(-max(q - 1.0, 0.0) * 3.2) * (0.26 * left + 0.04);
  float solid = disk * slat;
  // the corona: streamers that are long at the sides, breathing with its own track's bass
  float a = atan(vP.y, vP.x + (vP.x == 0.0 ? 1e-6 : 0.0)), out_ = max(q - 1.0, 0.0);
  vec2 dir = vP / max(r, 1e-4);
  float streak = vnoise(dir * 5.0 + 11.0) * 0.55 + vnoise(dir * 13.0 + vec2(uHintT * 0.05, 3.0)) * 0.45, reach = 0.55 + 0.75 * sq(cos(a + 0.35)) + 0.9 * streak * streak;
  float cor = exp(-out_ * 9.0) * 1.7 + exp(-out_ * 2.6 / reach) * (0.25 + 0.95 * streak) * 0.75;
  light += mix(mix(B, W, 0.55), A, 0.35) * cor * total * (1.45 + 0.4 * uBead.z);
  // it holds back what is behind it: in totality the sky about it goes dark
  float dark = (0.30 + 0.42 * total) * smoothstep(3.6, 1.0, q);
  dark = max(dark, hold(gl_FragCoord.xy / uHintRes, 0.45) * smoothstep(3.0, 1.2, q));
  // the Moon, lit from where the sun stands: a pale crescent far from it, black before it
  vec2 mv = vP - uEclipse.xy, uv = mv / M; float mr = length(uv), body = smoothstep(1.0 + px / M, 1.0 - px / M, mr), away = length(uEclipse.xy);
  if (body > 0.0) {
    float lod = max(log2(1024.0 * px / M) - 0.4, 0.0), z = sqrt(max(1.0 - min(mr * mr, 1.0), 0.0)); vec2 at = uv * 0.5 + 0.5;
    vec2 g = textureLod(uMoonN, at, lod).xy * 2.0 - 1.0; g = g * abs(g) * 2.2 * smoothstep(0.02, 0.4, z);
    vec3 ball = vec3(uv, z), n = unit(ball - vec3(g, -dot(g, uv) / max(z, 0.25)));
    float ph = mix(-1.45, 0.62, smoothstep(0.02, 0.20, away));
    vec3 l = vec3(unit(-uEclipse.xy) * cos(ph), sin(ph));
    float lam = max(dot(n, l), 0.0), lit = lam / (lam + max(n.z, 0.0) * 0.8 + 0.06) * 1.7 * smoothstep(-0.05, 0.22, dot(ball, l));
    float ground = max(1.62 * textureLod(uMoonMap, at, lod).r - 0.04, 0.0);
    vec3 room = min(behind(vec2(0.5), 7.0), 1.0);
    vec3 face = ground * (mix(W, A, 0.25) * 2.3 * lit + (0.05 * mix(B, W, 0.5) + room * 0.05) * (1.0 - 0.95 * total));
    light = mix(light, face, body); solid = mix(solid, 1.0, body); dark = mix(dark, 1.0, body);
  }
  // the last bead of the sun, on the Moon's edge
  vec2 b = vP - uEclipse.xy - vec2(cos(uBead.x), sin(uBead.x)) * M * 0.985; float bd = length(b);
  float star = exp(-abs(b.y) * 420.0) * exp(-abs(b.x) * 13.0) + 0.5 * exp(-abs(b.x) * 420.0) * exp(-abs(b.y) * 20.0);
  light += (W + 0.5 * A) * uBead.y * (5.0 * exp(-bd * 120.0) + 0.7 * exp(-bd * 28.0) + 1.5 * star);
  window = mix(window, 1.0, body);   // (the Moon is whole wherever it stands)
  gl_FragColor = vec4(light * window, max(solid, dark) * window) * up;
}`;

export class HorizonHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uEclipse = { value: new THREE.Vector4() };
  private uBead = { value: new THREE.Vector3() };
  private from = 0; private to = 0;   // how far over the sun the Moon has come (0..1): at this beat, and at the next
  private calm = 0;                   // beats until the next bead
  private bead = NaN;                 // the beat of the travel the last one broke out on
  private travel = new Travel();
  private rnd = numbers(419);
  private dark = 0;                   // how much of the corona there is
  private fresh = true;

  /** `moon`: the scene's own uMoonMap and uMoonN. */
  constructor(moon: Record<string, THREE.IUniform>) {
    const m = new THREE.Mesh(quads(1), hintMaterial(VS, FS, { uMoonMap: moon.uMoonMap, uMoonN: moon.uMoonN, uEclipse: this.uEclipse, uBead: this.uBead }));
    m.frustumCulled = false;
    this.scene.add(m);
    this.enter();
  }

  enter(): void {
    this.from = this.to = this.dark = 0; this.calm = 0; this.bead = NaN; this.fresh = true; this.travel.enter();
    this.rnd = numbers(419);
    this.uEclipse.value.set(WAY[0], WAY[1], 0, 1); this.uBead.value.set(0, 0, 0);
  }

  update(h: HintFrame): void {
    const o = h.own;
    this.travel.go(h);
    // on every beat a step on over the sun, as far as the hint has grown: quick, and at rest again before the next
    const want = clamp01((h.level - 0.16) / 0.70);
    if (this.fresh) this.from = this.to = want;
    else if (o.onBeat) { this.from = this.to; this.to = want; }
    const x = this.from + (this.to - this.from) * landing(o.beatPhase * 1.6), off = 1 - x, total = clamp01((x - 0.93) / 0.069);
    // (the corona goes within a third of a beat, not in a frame, however fast the Moon leaves)
    const beats = h.dt * o.bpm / 60, corona = total * total * (3 - 2 * total);
    this.dark = this.fresh ? corona : this.dark + Math.max(-3 * beats, Math.min(3 * beats, corona - this.dark));
    this.fresh = false;
    this.uEclipse.value.set(WAY[0] * off, WAY[1] * off, this.dark, 1 - clamp01(h.level * 3));
    // a bead breaks out on a bar line of its own track, once it is dark
    this.calm -= beats;
    if (o.onBar && this.calm <= 0 && total >= 1) { this.bead = this.travel.at; this.calm = REST; this.uBead.value.x = 0.5 + 2.2 * this.rnd(); }
    const age = this.travel.at - this.bead, on = age >= 0 && age < SHINE ? landing(age * 2.5) * (1 - clamp01((age - 0.6) / (SHINE - 0.6))) : 0;
    this.uBead.value.y = on * on * this.dark;
    this.uBead.value.z += (Math.min(1, o.low) - this.uBead.value.z) * (1 - Math.exp(-h.dt * 5));
  }
}
