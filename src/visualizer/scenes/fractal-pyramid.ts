// Fractal Pyramid: ported from 'fractal pyramid' by bradjamesgrant,
// shadertoy.com/view/tsXBzS ("Creating multiple shapes with one SDF
// evaluation by repeatedly rotating and folding space").
//
// The port keeps the original's map (eight turns and folds of space, one
// octahedron), its glow-accumulating raymarch and its orbiting camera. What
// is added: the page's beat drives the folding (a turn on every beat, a new
// symmetry every phrase, a burst on the drop), the camera orbit follows the
// journey, the glow takes the live palette, and the Aphex logo hangs solid at
// the centre of the fold, always facing the room, lit by the swarm.

import * as THREE from 'three';
import { Frame, ShaderScene } from '../scene';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec4 uRot;      // cos, sin of the two turns of every fold (the original's t and t*1.89)
uniform vec4 uSym;      // x fold offset (0.5), y glow gain, z crystal size, w logo halo
uniform vec4 uCam;      // x orbit angle, y distance, z height, w roll
uniform float uPulse;   // eased kick

const float LW = 3.1;   // logo half width, world units
const float LT = 0.06;  // logo half thickness, logo units

// ---- ported: the original's palette, in the live colours ----
vec3 palette(float d) {
  return mix(uColB, mix(uColC, uColA, 0.25), clamp(d, 0.0, 1.0));
}

// ---- ported: rotate and fold space eight times, one octahedron ----
float mapF(vec3 p) {
  mat2 uR1 = mat2(uRot.x, -uRot.y, uRot.y, uRot.x); // = the original's p * mat2(c, s, -s, c)
  mat2 uR2 = mat2(uRot.z, -uRot.w, uRot.w, uRot.z);
  for (int i = 0; i < 8; ++i) {
    p.xz = uR1 * p.xz;
    p.xy = uR2 * p.xy;
    p.xz = abs(p.xz);
    p.xz -= uSym.x;
  }
  return dot(sign(p), p) / 5.0;
}

// ---- the logo: solid, extruded from the shared SDF ----
float logo2(vec2 q) {
  vec2 b = vec2(1.0, 0.25);
  vec2 c = clamp(q, -b, b);
  return (texture2D(uSdf, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(q - c);
}
// q: logo space (x right, y up, z away from the camera), in logo units
float logoSolid(float d2, float z) {
  vec2 w = vec2(d2 + 0.005, abs(z) - LT);
  return ((min(max(w.x, w.y), 0.0) + length(max(w, 0.0))) - 0.005) * LW;
}
float logoDE(vec3 q) { return logoSolid(logo2(q.xy), q.z); }

void main() {
  // ported camera: uv by width, a lens 3 units ahead, orbiting the origin
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.x;
  vec3 ro = vec3(0.0, uCam.z, -uCam.y);
  float co = cos(uCam.x), so = sin(uCam.x);
  ro.xz = mat2(co, so, -so, co) * ro.xz;
  vec3 cf = normalize(-ro);
  vec3 up0 = vec3(sin(uCam.w), cos(uCam.w), 0.0);
  vec3 cs = normalize(cross(up0, cf));   // screen right
  vec3 cu = cross(cf, cs);               // screen up
  vec3 rd = normalize(cf * 3.0 + uv.x * cs + uv.y * cu);

  float t = 0.0;
  vec3 col = vec3(0.0);
  vec3 lcol = vec3(0.0);
  float d = 1.0, dF = 1.0, dL = 1.0;
  float hit = 0.0;
  float thr = 0.02 * uSym.z;
  for (int i = 0; i < 72; i++) {
    vec3 p = ro + rd * t;
    // logo space: the logo faces the camera at the centre of the fold
    vec3 q = vec3(dot(p, cs), dot(p, cu), dot(p, cf)) / LW;
    float d2 = logo2(q.xy);
    dL = logoSolid(d2, q.z) * 0.5;
    // the fold never crosses the logo or the window in front of it
    float win = max(d2 - 0.06, q.z) * LW;
    float mF = mapF(p) * 0.5;
    dF = max(mF, -win * 0.5);
    d = min(dF, dL);
    if (dL < 0.002) { hit = 2.0; break; }
    if (dF < thr) { hit = 1.0; break; }
    if (d > 100.0) break;
    // ported glow: the swarm's light, weighted to the original's step
    float wgt = d / max(mF, 1e-4);
    float inWin = 0.3 + 0.7 * smoothstep(-0.1, 0.4, win);
    col += palette(length(p) * 0.1) / (400.0 * max(mF, 0.004)) * wgt * inWin;
    lcol += uColA * exp(-dL * 14.0) * min(d, 0.25) * 0.5;
    t += d;
  }
  // the original wrote its glow straight to the screen: bring it to linear light
  col = min(col * uSym.y, vec3(2.5));
  col = col * col * 0.7;
  col += lcol * uSym.w;

  if (hit > 1.5) {
    // ---- the logo: dark polished face, neon inlay, rim light from the swarm ----
    vec3 p = ro + rd * t;
    vec3 q = vec3(dot(p, cs), dot(p, cu), dot(p, cf)) / LW;
    vec2 e = vec2(0.0015, 0.0);
    vec3 nq = normalize(vec3(
      logoDE(q + e.xyy) - logoDE(q - e.xyy),
      logoDE(q + e.yxy) - logoDE(q - e.yxy),
      logoDE(q + e.yyx) - logoDE(q - e.yyx)));
    float d2 = logo2(q.xy);
    float face = smoothstep(-0.6, -0.9, nq.z);
    vec3 n = normalize(nq.x * cs + nq.y * cu + nq.z * cf);
    float fres = pow(1.0 - max(dot(-rd, n), 0.0), 4.0);
    // polished face: it mirrors the swarm's light, brighter toward the top
    vec3 lc = vec3(0.008) + palette(0.15 + 0.6 * (0.5 - q.y)) * (0.05 + 0.12 * smoothstep(-0.25, 0.25, q.y)) * face;
    lc += palette(0.2 + 0.5 * (1.0 - face)) * (1.0 - face) * 1.6 * (0.7 + 0.5 * uBeat);
    float inl = smoothstep(0.011, 0.0, abs(d2 + 0.014)) * face;
    lc += uColA * inl * (1.1 + 1.6 * uPulse + 0.6 * uBass);
    float sweep = fract(uBar) * 3.2 - 1.1;
    float band = smoothstep(0.12, 0.0, abs(q.x * 0.5 + q.y * 0.9 - sweep)) * face;
    lc += mix(uColA, vec3(1.0), 0.4) * band * (0.35 + 0.6 * uInt);
    lc += uColB * (0.5 + 0.5 * sin(q.y * 420.0)) * 0.025 * face;
    lc += palette(0.3) * fres * 0.5;
    col = col * 0.2 + lc;
  } else if (hit > 0.5) {
    // ---- a crystal: facets lit from the heart of the fold, a glint on the beat ----
    vec3 p = ro + rd * t;
    vec2 e = vec2(0.003, 0.0);
    vec3 n = normalize(vec3(
      mapF(p + e.xyy) - mapF(p - e.xyy),
      mapF(p + e.yxy) - mapF(p - e.yxy),
      mapF(p + e.yyx) - mapF(p - e.yyx)));
    vec3 toC = normalize(-p);
    float lit = max(dot(n, toC), 0.0);
    float gl = pow(max(dot(reflect(rd, n), toC), 0.0), 16.0);
    vec3 cc = palette(length(p) * 0.1);
    col = col * 0.75 + cc * lit * 0.35 + mix(uColA, vec3(1.0), 0.3) * gl * (0.5 + 1.5 * uBeat);
  }

  // ---- what lies behind: stars, and the heart's light breaking round the letters ----
  if (hit < 0.5) {
    vec2 sp = vec2(atan(rd.z, rd.x), asin(clamp(rd.y, -1.0, 1.0))) * 260.0;
    vec2 id = floor(sp);
    vec2 fs = fract(sp) - 0.5;
    float h = hash21(id);
    vec2 o = vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5;
    float star = smoothstep(0.16, 0.0, length(fs - o * 0.6)) * step(0.93, h);
    col += mix(uColA, uColB, hash21(id + 1.3)) * star * (0.25 + 0.35 * sin(uTime * 2.0 + h * 50.0) + 0.6 * uHigh);
  }
  {
    // shafts: march across the screen toward the centre, looking for the letters
    float dist = length(ro);
    float occ = 0.0;
    float jit = hash21(gl_FragCoord.xy + fract(uTime) * 7.0);
    for (int k = 0; k < 12; k++) {
      float fk = (float(k) + jit) / 12.0;
      vec2 sq = uv * (1.0 - fk * 0.9) * (dist / 3.0) / LW;
      occ += logo(sq).x;
    }
    float open = 1.0 - occ / 12.0;
    float r = length(uv);
    float ang = atan(uv.y, uv.x);
    float streak = 0.55 + 0.45 * sin(ang * 31.0 + sin(ang * 5.0 + uTime * 0.4) * 3.0);
    float fall = 0.012 / (0.012 + r * r * 6.0);
    float behind = hit > 1.5 ? 0.15 : 1.0;
    col += mix(uColA, palette(0.15), 0.4) * open * streak * fall * behind * (0.35 + 0.35 * uBeat + 0.3 * uInt);
  }
  // ---- foreground: soft out-of-focus crystals drifting past the lens ----
  {
    vec2 bp = uv * 3.2 + vec2(uCam.x * 4.0, 0.0);
    vec2 bid = floor(bp);
    vec2 bf = fract(bp) - 0.5;
    float bh = hash21(bid + 11.0);
    vec2 bo = (vec2(hash21(bid + 2.0), hash21(bid + 5.0)) - 0.5) * 0.4;
    float br = 0.18 + 0.12 * hash21(bid + 9.0);
    float bd = length(bf - bo);
    float disc = smoothstep(br, br - 0.03, bd) * (0.5 + 0.5 * smoothstep(br - 0.08, br, bd));
    col += palette(bh) * disc * step(0.82, bh) * 0.05 * (0.6 + 0.4 * uMid) * smoothstep(0.1, 0.45, length(uv));
  }
  col *= 1.0 + 0.7 * uDrop;
  gl_FragColor = vec4(col, 1.0);
}`;

interface Symmetry { ratio: number; offset: number; }

// One fold symmetry per phrase, in turn. The first is the original's.
const SYMMETRIES: Symmetry[] = [
  { ratio: 1.89, offset: 0.5 },
  { ratio: 1.0, offset: 0.55 },
  { ratio: 2.62, offset: 0.46 },
  { ratio: 1.41, offset: 0.6 },
];

function smooth(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
function ease3(x: number): number { return 1 - Math.pow(1 - x, 3); }
const TAU = Math.PI * 2;

class FractalPyramid extends ShaderScene {
  private uRot = { value: new THREE.Vector4(1, 0, 1, 0) };
  private uSym = { value: new THREE.Vector4(0.5, 1, 1, 1) };
  private uCam = { value: new THREE.Vector4(0, 50, 0, 0) };
  private uPulse = { value: 0 };
  private fold = 0;     // the fold angle (the original's iTime * 0.2)
  private lastStep = NaN;
  private symFrom = 0;
  private symTo = 0;
  private symMix = 1;
  private variant = NaN;
  private pulse = 0;
  private ratioPhase = 0;

  constructor() {
    super('Fractal Pyramid', 'both', 0.8, FRAG);
    Object.assign(this.material.uniforms, {
      uRot: this.uRot, uSym: this.uSym, uCam: this.uCam, uPulse: this.uPulse,
    });
  }

  enter(): void {
    super.enter();
    this.fold = 1.0 + (this.uSeed.value % 13) * 0.37;
    this.lastStep = NaN;
    this.variant = NaN;
    this.symMix = 1;
    this.pulse = 0;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const inten = a ? Math.max(0, Math.min(1, a.intensity)) : 0.5;
    const bps = a && a.bpm > 0 ? a.bpm / 60 : 2;

    // Phrase: a new fold symmetry, eased in over two beats
    if (f.variant !== this.variant) {
      const n = SYMMETRIES.length;
      const next = (((f.variant | 0) % n) + n) % n;
      if (isNaN(this.variant)) { this.symFrom = next; this.symTo = next; this.symMix = 1; }
      else { this.symFrom = this.symTo; this.symTo = next; this.symMix = 0; }
      this.variant = f.variant;
    }
    this.symMix = Math.min(1, this.symMix + dt * bps / 2);
    const m = smooth(this.symMix);
    const A = SYMMETRIES[this.symFrom], B = SYMMETRIES[this.symTo];
    const ratio = A.ratio + (B.ratio - A.ratio) * m;
    const offset = A.offset + (B.offset - A.offset) * m;

    // Beat: the fold turns a step on every beat (eased), a slow drift between
    const beats = f.beats || 0;
    const stepNow = Math.floor(beats) + ease3(beats - Math.floor(beats));
    if (isNaN(this.lastStep)) this.lastStep = stepNow;
    let dStep = stepNow - this.lastStep;
    if (dStep < 0 || dStep > 2) dStep = 0;
    this.lastStep = stepNow;
    const dFold = dStep * 0.07 * inten + dt * 0.03;
    this.fold += dFold;
    // keep both turn angles small and exact over hours
    this.ratioPhase = (this.ratioPhase + dFold * ratio) % TAU;
    if (this.fold > TAU) this.fold -= TAU;
    this.uRot.value.set(Math.cos(this.fold), Math.sin(this.fold), Math.cos(this.ratioPhase), Math.sin(this.ratioPhase));

    this.pulse = Math.max(this.pulse * Math.exp(-dt * 6), a ? a.kick * inten : 0);
    this.uPulse.value = this.pulse;

    const drop = a ? a.dropFlash : 0;
    this.uSym.value.set(offset * (1 + 0.25 * drop), 0.9 + 0.5 * this.pulse, 1 + 0.6 * this.pulse, 0.5 + 0.5 * this.pulse);

    // Camera: the original's orbit, carried by the journey (a shove on each beat)
    const fb = a ? a.beatPhase : 0;
    const jr = (f.travel || 0) + (1 - Math.pow(1 - fb, 3) - fb) * inten;
    const orbit = (jr / 64) * TAU;
    this.uCam.value.set(orbit % TAU, 50, Math.sin(jr * 0.05) * 6, Math.sin(jr * 0.03) * 0.05);
  }
}

export function fractalPyramid(): ShaderScene { return new FractalPyramid(); }
