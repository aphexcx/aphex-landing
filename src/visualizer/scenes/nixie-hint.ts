// Nixie's hint over another scene (Scene.hint, hints.ts): its tubes. Two stand at each end of the foot of the picture, glass
// domes with a numeral of glowing wire behind a honeycomb mesh; they light up one after another, each on a beat of its own
// track, and on every beat one of them rolls on to its next numeral. Their glass mirrors the picture behind them, and their
// glow falls on the floor. As it leaves they go out one after another in the same way.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads } from './hint-parts';

const N = 4;
/** Each tube: which side, how far in from the edge and how high it stands (heights of the picture), how large. */
const AT = [[-1, 0.13, -0.5, 1], [1, 0.13, -0.5, 1], [-1, 0.315, -0.5, 0.72], [1, 0.315, -0.5, 0.72]];

const VS = /* glsl */ `
uniform vec4 uTube[${N}];   // where its foot stands (x, y), its radius, whether it is there
varying vec2 vP; flat varying int vI;
void main() {
  vI = gl_InstanceID; vec4 t = uTube[vI]; vP = vec2(position.x * 2.6, 2.1 + position.y * 2.75);
  gl_Position = t.w > 0.0 ? vec4((t.x + vP.x * t.z) * 2.0 * uHintRes.y / uHintRes.x, (t.y + vP.y * t.z) * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FS = PARTS + /* glsl */ `
uniform sampler2D uDigits;  // the ten numerals as distances
uniform vec4 uTube[${N}], uFace[${N}];   // the numeral, the one before it, how far from that to this, how brightly it burns
varying vec2 vP; flat varying int vI;
const float YB = 0.46, YT = 3.0, DH = 0.80, MID = 1.80;
const vec3 GAS = vec3(0.56, 0.150, 0.020), HOT = vec3(0.56, 0.37, 0.19);   // neon burns orange, whatever the show's colours are
float numeral(vec2 q, float n) { vec2 c = clamp(q, vec2(-0.78, -1.28), vec2(0.78, 1.28)); return textureLod(uDigits, vec2((n + c.x / 1.6 + 0.5) * 0.1, c.y / 2.6 + 0.5), 0.0).r + length(q - c); }
vec3 wire(float d, float px) { return GAS * (exp(-d * 2.6) * 0.30 + exp(-d * 8.0) * 0.95 + smoothstep(0.17, 0.06, d) * 1.9) + HOT * smoothstep(0.075 + px, 0.03, d) * 2.1 * min(1.0, 0.07 / px); }
float comb(vec2 p, float w) {
  vec2 r = vec2(1.0, 1.7320508), h = r * 0.5, a = mod(p, r) - h, b = mod(p - h, r) - h, g = abs(dot(a, a) < dot(b, b) ? a : b);
  return mix(1.0 - smoothstep(0.055 - 0.5 * w, 0.07 + 0.5 * w, 0.5 - max(dot(g, vec2(0.5, 0.8660254)), g.x)), 0.24, smoothstep(0.3, 0.9, w));
}
void main() {
  vec4 tube = uTube[vI], face = uFace[vI]; float px = 1.5 / (uHintRes.y * tube.z), L = face.w;
  vec2 p = vP, uv = gl_FragCoord.xy / uHintRes; float x = p.x, y = p.y;
  vec3 room = min(behind(vec2(0.5), 7.0), 1.2), col = vec3(0.0); float al = 0.0;
  // the glow about it, and on the floor before it
  float far = length(vec2(x, (y - MID) * 0.75));
  vec3 light = GAS * L * (0.16 * exp(-far * 1.7) + 0.20 * exp(-sq(x * 0.75)) * exp(-abs(y) * 3.5)) * smoothstep(2.6, 1.5, max(abs(x), abs(y - 2.1) * 0.95));
  // the glass: a cylinder with a dome on it
  float dome = y > YT ? length(vec2(x, (y - YT) / DH)) : abs(x), in_ = smoothstep(1.0 + px, 1.0 - px, dome) * step(YB, y);
  if (in_ > 0.0) {
    float nz = sqrt(max(1.0 - dome * dome, 0.0)), nx = x, ny = y > YT ? (y - YT) / DH : 0.0;
    vec3 n = unit(vec3(nx, ny * 1.1, nz + 0.02));
    // through it: the picture, a little bent and dimmed; more so at the rim, where the glass is thick
    vec3 see = behind(uv + n.xy * vec2(uHintRes.y / uHintRes.x, 1.0) * tube.z * -0.35 * (1.0 - nz), 2.0);
    see /= 1.0 + 1.3 * lum(see);
    col = see * mix(0.16, 0.52, nz * nz) + GAS * L * 0.025;
    // the numerals, one behind another: unlit wire, and the one that burns; it rolls from the last one to this one
    vec2 q = (p - vec2(0.0, MID)) / vec2(0.92, 0.92); float r = face.z, qx = px / 0.92;
    float rest = 1e3; for (int k = 0; k < 3; k++) { float m = mod(face.x + 3.0 + float(k) * 2.0, 10.0); rest = min(rest, numeral(q - vec2(0.03 * float(k) - 0.03, 0.03 * float(k) - 0.02), m)); }
    col = mix(col, room * 0.10 + 0.010 + GAS * L * 0.10, 0.65 * smoothstep(0.03 + qx, 0.012, rest));
    vec3 now = wire(numeral(q, face.x), qx) * smoothstep(0.35, 1.0, r) + wire(numeral(q, face.y), qx) * (1.0 - smoothstep(0.0, 0.55, r));
    col += now * L;
    // the honeycomb of the anode before them, lit from behind; its two rims
    float ax = asin(clamp(x / 0.82, -1.0, 1.0)), mesh = step(abs(x), 0.82) * smoothstep(0.62, 0.66, y) * smoothstep(3.02, 2.98, y), cell = 0.105;
    float w = px / cell / max(cos(ax), 0.15);
    col = mix(col, room * 0.16 + 0.012 + GAS * L * 0.26 * exp(-abs(y - MID) * 0.6), mesh * 0.62 * comb(vec2(ax * 0.82, y) / cell, w));
    float hoop = step(abs(x), 0.84) * (smoothstep(0.045 + px, 0.03, abs(y - 0.64)) + smoothstep(0.045 + px, 0.03, abs(y - 3.0)));
    col = mix(col, chrome(uv, unit(vec3(x, 0.4, 0.8)), 4.0) * 0.8 + GAS * L * 0.30, clamp(hoop, 0.0, 1.0) * 0.85);
    // the getter's mirror in the dome
    float silver = smoothstep(YT + 0.22, YT + 0.46, y + 0.04 * sin(x * 9.0)); col = mix(col, chrome(uv, n, 4.5) * 0.55 + GAS * L * 0.10, silver * 0.7);
    // what the glass mirrors: a tall window at its left with its bars, a strip at its right, the picture at its rim
    float a = asin(clamp(x, -1.0, 1.0)) , pane = smoothstep(-1.02, -0.97, a) * smoothstep(-0.56, -0.61, a) * smoothstep(0.95, 1.05, y) * smoothstep(2.95, 2.8, y);
    pane *= (1.0 - 0.8 * smoothstep(0.03, 0.015, abs(a + 0.79))) * (1.0 - 0.8 * smoothstep(0.05, 0.03, abs(y - 2.05)));
    float strip = smoothstep(0.82, 0.86, a) * smoothstep(0.98, 0.94, a) * smoothstep(0.7, 1.1, y) * smoothstep(3.1, 2.7, y), rim = pow(clamp(1.0 - nz, 0.0, 1.0), 3.0);
    vec3 glass = mix(room, vec3(0.30), 0.35);
    col += glass * (0.34 * pane + 0.24 * strip) + (behind(vec2(1.0 - uv.x, uv.y), 5.0) * 0.45 + glass * 0.30 + 0.02) * rim;
    al = in_; col *= in_;
  }
  // the base: a disc of bakelite with a bright rim
  float base = smoothstep(1.06 + px, 1.06 - px, abs(x)) * smoothstep(YB + 0.01 + px, YB, y);
  if (base > 0.0) {
    float bx = clamp(x / 1.06, -1.0, 1.0), nz = sqrt(1.0 - bx * bx), an = asin(bx), rim = smoothstep(YB - 0.115 - px, YB - 0.10, y);
    vec3 b = (room * 0.13 + 0.010) * (0.35 + 0.65 * nz) * (0.65 + 0.35 * smoothstep(-0.3, 0.3, sin(an * 40.0))) + GAS * L * 0.10 * exp(-(YB - y) * 4.0);
    b = mix(b, chrome(uv, unit(vec3(bx, 0.35, nz)), 4.0) * 0.75 + GAS * L * 0.30, rim);
    col = mix(col, b, base); al = max(al, base);
  }
  gl_FragColor = vec4(col + light * (1.0 - al), al) * smoothstep(0.0, 0.1, uHint);
}`;

export class NixieHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uTube = { value: Array.from({ length: N }, function () { return new THREE.Vector4(); }) };
  private uFace = { value: Array.from({ length: N }, function () { return new THREE.Vector4(); }) };
  private burns = new Array<number>(N).fill(0);   // how brightly each burns
  private lit = 0;                                // how many are lit: it changes on a beat
  private rolls = new Array<number>(N).fill(NaN); // the beat of its own track each began to roll on
  private turn = 0;
  private rnd = numbers(733);
  private fresh = true;
  private size: THREE.Vector2;

  /** `digits`: the scene's own numerals (digitTexture). */
  constructor(digits: THREE.Texture) {
    const m = new THREE.Mesh(quads(N), hintMaterial(VS, FS, { uDigits: { value: digits }, uTube: this.uTube, uFace: this.uFace }));
    m.frustumCulled = false;
    this.size = (m.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.scene.add(m);
    this.enter();
  }

  enter(): void {
    this.burns.fill(0); this.lit = this.turn = 0; this.rolls.fill(NaN); this.fresh = true; this.rnd = numbers(733);
    this.uFace.value.forEach((f) => { f.set(Math.floor(this.rnd() * 10) % 10, 0, 1, 0); });
  }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y);
    const want = h.level <= 0.12 ? 0 : Math.min(N, Math.ceil((h.level - 0.12) / 0.2));
    if (this.fresh) { this.lit = want; for (let i = 0; i < N; i++) this.burns[i] = i < want ? 1 : 0; }
    else if (o.onBeat && want !== this.lit) this.lit += Math.sign(want - this.lit);
    this.fresh = false;
    // on every beat one of them rolls on to another numeral; on a bar line all of them do
    if (o.onBeat) {
      for (let i = 0; i < N; i++) if (o.onBar || i === this.turn % N) {
        const f = this.uFace.value[i];
        f.y = f.x; f.x = (f.x + 1 + Math.floor(this.rnd() * 8.99)) % 10; this.rolls[i] = o.beatPos;
      }
      this.turn++;
    }
    for (let i = 0; i < N; i++) {
      const [side, x, y, size] = AT[i], f = this.uFace.value[i], since = o.beatPos - this.rolls[i];
      // they strike like neon: up in a beat's third, out slower
      this.burns[i] += ((i < this.lit ? 1 : 0) - this.burns[i]) * (1 - Math.exp(-h.dt * (i < this.lit ? 9 : 3)));
      f.z = since >= 0 && since < 1 ? landing(since * 2.5) : 1;
      f.w = this.burns[i] * (0.82 + 0.18 * Math.exp(-4 * o.beatPhase) * Math.min(1, o.low));
      // they come up out of the foot of the picture
      const up = landing(clamp01((h.level - 0.02 - 0.10 * (i >> 1)) / 0.45));
      this.uTube.value[i].set(side * (wide - x), y + 0.012 - 0.36 * size * (1 - up), 0.064 * size, up > 0 ? 1 : 0);
    }
  }
}
