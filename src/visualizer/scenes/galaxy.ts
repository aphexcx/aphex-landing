// Galaxy: a grand-design spiral galaxy with the Aphex logo blazing at its heart.
// A BREAK scene: what the room sees in a breakdown, so it is the rest. Slow,
// vast and deep: a volumetric disc (star light, dust lanes lit by the core,
// a nuclear star-forming ring that frames the logo), a hundred thousand stars
// with real colour, bright stars with diffraction spikes, nebulae, distant
// galaxies and dust drifting past the lens. The camera glides between
// vantage points (one per phrase) while the whole galaxy turns.
//
// Layers, back to front (one THREE.Scene, ordered by renderOrder):
//   sky quad (nebula)  ->  logo (opaque, depth)  ->  far stars, galaxies, disc
//   stars, knots (additive, depth-tested so the logo hides what is behind it)
//   ->  disc volume quad (emission + transmittance: dims what lies behind
//   its dust, stops at the logo)  ->  foreground dust.
//
// Music: the core breathes with the pads (mid band); kicks lift the arms and
// nudge the camera; a bright arc sweeps the logo every two bars; each phrase
// sends a density wave rippling out through the disc and moves the camera to
// a new vantage point; hats make the stars twinkle; the drop bursts the stars.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { LOGO_WIDTH, logoGeometry } from '../logo';

const TAU = Math.PI * 2;
/** Logo scale in the world (the logo is LOGO_WIDTH * this wide). */
const LOGO_SCALE = 2.0;
const LOGO_HW = LOGO_WIDTH * LOGO_SCALE / 2;
/** Spiral: two arms, tan(pitch) = 1 / B_PITCH. Shared by the stars and the volume. */
const N_ARM = 2;
const B_PITCH = 3.4;
const NOISE_N = 512;

// ---------------------------------------------------------------------------
// One tileable noise texture, built once. R: low-frequency warp. G: ridged
// filaments (dust). B: clumps (star clouds). A: fine knots.
function makeNoise(): { tex: THREE.DataTexture; data: Uint8Array } {
  const N = NOISE_N;
  let seed = 90210;
  function rnd(): number { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function lattice(P: number): Float32Array { const a = new Float32Array(P * P); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; }
  function vnoise(l: Float32Array, P: number, x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P, x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
    const a = l[y0 * P + x0], b = l[y0 * P + x1], c = l[y1 * P + x0], d = l[y1 * P + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  const spec: Array<{ p: number[]; a: number[]; ridge: boolean }> = [
    { p: [4, 8, 16], a: [1, 0.5, 0.25], ridge: false },
    { p: [8, 16, 32, 64], a: [1, 0.6, 0.4, 0.25], ridge: true },
    { p: [8, 16, 32, 64], a: [1, 0.55, 0.3, 0.15], ridge: false },
    { p: [32, 64, 128], a: [1, 0.6, 0.35], ridge: false },
  ];
  const chans: Float32Array[] = [];
  spec.forEach(function (s) {
    const lats = s.p.map(lattice);
    const out = new Float32Array(N * N);
    let lo = Infinity, hi = -Infinity;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let v = 0;
        for (let o = 0; o < s.p.length; o++) {
          const P = s.p[o];
          let n = vnoise(lats[o], P, x * P / N, y * P / N);
          if (s.ridge) { n = 1 - Math.abs(n * 2 - 1); n *= n; }
          v += n * s.a[o];
        }
        out[y * N + x] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
    chans.push(out);
  });
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(chans[c][i] * 255);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return { tex, data };
}

/** Bilinear lookup of one channel of the noise data (uv in texture repeats). */
function noiseAt(data: Uint8Array, ch: number, u: number, v: number): number {
  const N = NOISE_N;
  const x = (u - Math.floor(u)) * N - 0.5, y = (v - Math.floor(v)) * N - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const x0 = ((xi % N) + N) % N, y0 = ((yi % N) + N) % N, x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
  const a = data[(y0 * N + x0) * 4 + ch], b = data[(y0 * N + x1) * 4 + ch];
  const c = data[(y1 * N + x0) * 4 + ch], d = data[(y1 * N + x1) * 4 + ch];
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) / 255;
}

/** Arm strength 0..1 at a disc point (pattern frame), the same formula as the volume shader. */
function armAt(data: Uint8Array, x: number, z: number): number {
  const r = Math.sqrt(x * x + z * z);
  const lr = Math.log(r + 0.5);
  const s = Math.atan2(z, x) + B_PITCH * lr;
  const warp = (noiseAt(data, 0, s / TAU * 2, lr * 0.9) - 0.5) * 2.2;
  return Math.pow(0.5 + 0.5 * Math.cos(N_ARM * s + warp), 3);
}

function gauss(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

// ---------------------------------------------------------------------------
const QUAD_RAY_VS = /* glsl */ `
uniform mat4 uCamWorld, uProjInv;
varying vec3 vRay;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 v = uProjInv * vec4(position.xy, 1.0, 1.0);
  vRay = mat3(uCamWorld) * (v.xyz / v.w);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Background: faint nebulae in the palette's deep colours. */
const SKY_FS = /* glsl */ `
uniform vec3 uNebA, uNebB;
uniform float uNebI;
varying vec3 vRay;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vRay);
  vec3 q = d * 2.2 + vec3(0.0, 0.0, uTime * 0.004);
  float w = fbm(q * 1.3);
  float n = fbm(q * 2.0 + w * 1.6);
  float lanes = fbm(q * 4.1 + 7.0);
  float cloud = smoothstep(0.42, 0.85, n);
  float dark = smoothstep(0.45, 0.7, lanes);
  // fine texture inside the clouds (wispy, never veins)
  float fine = n3(q * 7.0 + w * 1.5);
  vec3 col = mix(uNebA, uNebB, smoothstep(0.3, 0.8, w)) * cloud * cloud * (1.0 - 0.8 * dark) * (0.65 + 0.7 * fine);
  col += uNebB * pow(smoothstep(0.55, 0.95, n), 3.0) * 0.6;
  // a faint glow toward the galaxy's plane so the sky is never flat
  col += mix(uNebA, uNebB, 0.5) * 0.035 * exp(-d.y * d.y * 9.0);
  gl_FragColor = vec4(col * uNebI, 1.0);
}`;

/** The disc as a volume: star light, dust lanes (absorbing, lit near the core), the nuclear ring. */
const DISC_FS = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uCam, uLogoN, uLogoX, uLogoY;
uniform vec3 uArmCol, uCoreCol, uRingCol, uKnotCol, uDustCol, uBulgeCol;
uniform float uRotA, uFlow, uBreath, uArmLift, uWaveR, uWaveA, uLogoHW, uPixAng, uSteps, uDisc;
uniform float uFlood; // its own exit or entrance: the core's light over the frame (0 while it simply plays)
uniform vec3 uFloodCol;
varying vec3 vRay;
// 1 where the ray meets the logo's letters (in front of the camera)
float logoHit(vec3 ro, vec3 rd) {
  float dn = dot(rd, uLogoN);
  if (abs(dn) < 1e-4) return 0.0;
  float tl = -dot(ro, uLogoN) / dn;
  if (tl <= 0.0) return 0.0;
  vec3 q = ro + rd * tl;
  return step(0.5, logo(vec2(dot(q, uLogoX), dot(q, uLogoY)) / uLogoHW).x);
}
// The pass's output (emission, transmittance), with the core's light over everything behind it when the show
// plays its own move: the logo stays dark against the light, a silhouette that reads
#define OUT(c, tr) { vec4 o_ = vec4((c), (tr)); if (uFlood > 0.0) { float l_ = logoHit(uCam, normalize(vRay)); o_ = vec4(o_.rgb * (1.0 - uFlood) + uFloodCol * uFlood * (1.0 - 0.92 * l_), o_.a * (1.0 - uFlood)); } gl_FragColor = o_; }
const float HS = 3.4;
const float RG = 66.0;
const float BP = ${B_PITCH.toFixed(3)};
const float NA = ${N_ARM.toFixed(1)};
void main() {
  vec3 rd = normalize(vRay);
  vec3 ro = uCam;
  float t0 = 0.0, t1 = 1e4;
  if (abs(rd.y) > 1e-5) {
    float ta = (HS - ro.y) / rd.y, tb = (-HS - ro.y) / rd.y;
    t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb);
  } else if (abs(ro.y) > HS) { OUT(vec3(0.0), 1.0); return; }
  vec2 o = ro.xz, dd = rd.xz;
  float qa = dot(dd, dd), qb = dot(o, dd), qc = dot(o, o) - RG * RG;
  float disc = qb * qb - qa * qc;
  if (disc <= 0.0 || qa < 1e-8) { OUT(vec3(0.0), 1.0); return; }
  float sq = sqrt(disc);
  t0 = max(t0, (-qb - sq) / qa);
  t1 = min(t1, (-qb + sq) / qa);
  if (t1 <= t0) { OUT(vec3(0.0), 1.0); return; }
  // The logo is solid: nothing behind it is drawn over it
  float dn = dot(rd, uLogoN);
  if (abs(dn) > 1e-4) {
    float tl = -dot(ro, uLogoN) / dn;
    if (tl > t0 && tl < t1) {
      vec3 q = ro + rd * tl;
      if (logo(vec2(dot(q, uLogoX), dot(q, uLogoY)) / uLogoHW).x > 0.5) t1 = tl;
    }
  }
  float N = uSteps;
  float dt = (t1 - t0) / N;
  // interleaved gradient noise (Jimenez 2014): the step jitter dithers away banding
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = t0 + dt * jit;
  vec3 acc = vec3(0.0);
  float T = 1.0;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= N || T < 0.015) break;
    vec3 p = ro + rd * t;
    float r = length(p.xz);
    float lr = log(r + 0.5);
    float s = atan(p.z, p.x) - uRotA + BP * lr;
    vec2 uv = vec2(s / TAU * 2.0 + uFlow, lr * 0.9);
    vec2 uv2 = vec2(s / TAU * 6.0 + uFlow * 3.0, lr * 4.2) + vec2(0.37, 0.61) + p.y * vec2(0.45, 0.3);
    // texture level from the pixel footprint (no derivatives inside a march)
    float foot = max(t * uPixAng, dt * 0.35);
    float rr = max(r, 1.0);
    vec4 n1 = textureLod(uNoise, uv, log2(max(foot * 560.0 / rr, 1.0)));
    vec4 n2 = textureLod(uNoise, uv2, log2(max(foot * 2700.0 / rr, 1.0)));
    float ph = NA * s + (n1.r - 0.5) * 2.2;
    float cph = 0.5 + 0.5 * cos(ph);
    float arm = cph * cph * cph * cph * cph;
    float lane = pow(max(0.5 + 0.5 * cos(ph + 1.15), 0.0), 6.0);
    float env = smoothstep(11.0, 19.0, r) * exp(-r / 19.0) * smoothstep(RG, RG - 12.0, r);
    float h = 0.3 + r * 0.008;
    float y2 = p.y * p.y;
    float vz = exp(-y2 / (h * h));
    float vzd = exp(-y2 / (h * h * 0.35));
    float wr = (r - uWaveR) * 0.22;
    float wave = 1.0 + uWaveA * exp(-wr * wr);
    float clump = n2.b * n2.b;
    // dust: lanes along the arms' inner edge and wisps, lit by the core when near it
    float fil = n2.g;
    float dust = vzd * smoothstep(8.0, 13.0, r) * exp(-r / 30.0) * (lane * (1.4 + 4.5 * fil) + 0.9 * fil * fil * fil);
    float dr = (r - 11.8) / 1.3;
    dust += exp(-dr * dr) * vzd * (0.6 + 1.2 * fil);
    float shade = exp(-dust * 3.5);
    // star light: old disc between the arms, young clouds on them, pink knots
    vec3 armC = mix(uCoreCol, uArmCol, smoothstep(12.0, 34.0, r));
    vec3 j = armC * env * vz * (0.006 + 0.03 * cph * cph + arm * (0.06 + 2.2 * clump * n2.b * n2.a)) * uArmLift * wave * shade;
    j += uKnotCol * env * vz * arm * pow(n2.a, 6.0) * 3.0 * wave * shade;
    // the bulge (dim right behind the logo) and the nuclear ring that frames it
    float rb2 = r * r + y2 * 4.0;
    // the bulge glows behind the logo, not in front of it, so the letters stay crisp
    float behind = mix(1.0, 0.1, smoothstep(-0.5, 2.5, dot(p, uLogoN)));
    j += uBulgeCol * (exp(-rb2 / 30.0) * 0.026 * behind + exp(-rb2 / 160.0) * 0.005 * behind + exp(-rb2 / 700.0) * 0.0014) * uBreath * uBreath;
    float rg = (r - 14.5) / 1.5;
    float ring = exp(-rg * rg) * exp(-y2 / 0.4);
    j += uRingCol * ring * (0.08 + 1.4 * n2.a * n2.a * n2.b) * uBreath * uBreath * 0.5 * wave;
    j += uDustCol * dust * exp(-r / 14.0) * 0.18 * uBreath;
    float sig = dust * 1.35 * uDisc;
    float Ts = exp(-sig * dt);
    acc += T * j * dt * uDisc;
    T *= Ts;
    t += dt;
  }
  OUT(acc, T);
}`;

/** Stars as soft points; aRand: x colour, y twinkle phase, z magnitude, w population. */
const STAR_VS = /* glsl */ `
uniform float uRotA, uPx, uTw, uLift, uSpin;
uniform vec3 uStarA, uStarB, uStarC;
attribute vec4 aRand;
varying vec3 vCol;
void main() {
  vec3 p = position;
  float a = uRotA * uSpin;
  float c = cos(a), s = sin(a);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  p += normalize(p + 0.001) * uDrop * (0.6 + aRand.x * 3.0) * uSpin;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.5);
  float m = aRand.z;
  float raw = uPx * (0.3 + 2.6 * m * m * m) * 30.0 / dist;
  float sz = clamp(raw, 1.6 * uPx, 9.0 * uPx);
  gl_PointSize = sz;
  float e = min(raw / sz, 1.5);
  float tw = 1.0 + uTw * (0.6 * sin(uTime * (2.0 + aRand.y * 5.0) + aRand.y * 40.0));
  // colour temperature: hot blue-white, white, warm
  vec3 col = aRand.x < 0.33 ? mix(uStarB, vec3(1.0), aRand.x * 2.0) : aRand.x < 0.75 ? mix(vec3(1.0), uStarA, (aRand.x - 0.33) * 1.6) : mix(uStarA, uStarC, (aRand.x - 0.75) * 2.0);
  vCol = col * e * e * tw * (0.55 + 0.9 * m) * uLift;
}`;

const STAR_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float s = exp(-r2 * 5.0) + 0.6 * exp(-r2 * 26.0);
  gl_FragColor = vec4(vCol * s, 1.0);
}`;

/** Bright stars with diffraction spikes (screen-aligned, like a real lens). */
const SPIKE_VS = /* glsl */ `
uniform float uRotA, uPx, uTw, uSpin;
uniform vec3 uStarA, uStarB;
attribute vec4 aRand;
varying vec3 vCol;
varying float vRot;
void main() {
  vec3 p = position;
  float a = uRotA * uSpin * aRand.w; // the far ones (w = 0) stay put
  float c = cos(a), s = sin(a);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 1.0);
  float b = (0.5 + aRand.z) * clamp(60.0 / dist, 0.25, 1.6);
  gl_PointSize = uPx * (26.0 + 70.0 * aRand.z) * clamp(b, 0.4, 1.3);
  float tw = 1.0 + uTw * 0.8 * sin(uTime * (1.3 + aRand.y * 3.0) + aRand.y * 50.0);
  vCol = mix(mix(uStarB, vec3(1.0), 0.55), mix(uStarA, vec3(1.0), 0.4), aRand.x) * b * tw;
  vRot = 0.12;
}`;

const SPIKE_FS = /* glsl */ `
varying vec3 vCol;
varying float vRot;
void main() {
  vec2 d = (gl_PointCoord - 0.5) * 2.0;
  float c = cos(vRot), s = sin(vRot);
  d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 90.0) * 2.5 + exp(-r2 * 14.0) * 0.25;
  float sx = exp(-abs(d.y) * 160.0) * pow(max(0.0, 1.0 - abs(d.x)), 3.0);
  float sy = exp(-abs(d.x) * 160.0) * pow(max(0.0, 1.0 - abs(d.y)), 3.0);
  float fade = 1.0 - r2;
  gl_FragColor = vec4(vCol * (core + (sx + sy) * 0.9) * fade, 1.0);
}`;

/** World-sized soft sprites: star-forming knots, globular clusters, far galaxies, dust motes. */
const BLOB_VS = /* glsl */ `
uniform float uRotA, uProj, uSpin, uGain, uNearFade;
uniform vec3 uBlobA, uBlobB;
attribute vec4 aRand;   // x colour mix, y ellipticity/orientation, z size, w brightness
attribute float aKind;  // 0 soft blob, 1 galaxy smudge
varying vec3 vCol;
varying vec3 vShape;
void main() {
  vec3 p = position;
  float a = uRotA * uSpin;
  float c = cos(a), s = sin(a);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.2);
  float px = aRand.z * uProj / dist;
  gl_PointSize = clamp(px, 1.5, 160.0);
  float near = uNearFade > 0.0 ? smoothstep(0.5, uNearFade, dist) : 1.0;
  vCol = mix(uBlobA, uBlobB, aRand.x) * aRand.w * uGain * near * min(1.0, px / 1.5) * min(1.0, 40.0 / max(px, 1.0));
  vShape = vec3(aRand.y * 6.283, 0.25 + 0.75 * fract(aRand.y * 7.13), aKind);
}`;

const BLOB_FS = /* glsl */ `
varying vec3 vCol;
varying vec3 vShape;
void main() {
  vec2 d = (gl_PointCoord - 0.5) * 2.0;
  if (vShape.z > 0.5) {
    float c = cos(vShape.x), s = sin(vShape.x);
    d = vec2(c * d.x - s * d.y, (s * d.x + c * d.y) / vShape.y);
  }
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float v = exp(-r2 * 4.0) - 0.0183;
  if (vShape.z > 0.5) v += exp(-r2 * 60.0) * 1.5;
  gl_FragColor = vec4(vCol * v, 1.0);
}`;

/** The logo: a white-hot heart. Plasma face, bright rims, sides that mirror the disc. */
const LOGO_VS = /* glsl */ `
varying vec3 vN, vW, vL, vNL;
void main() {
  vL = position;
  vNL = normal;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const LOGO_FS = /* glsl */ `
uniform sampler2D uSdf, uNoise;
uniform vec3 uFaceCol, uRimCol, uSideCol, uSweepCol, uEnvBand, uInA, uInB, uCamObj;
uniform float uBreath, uSweep, uSweepA, uHW, uGlow, uRotA;
varying vec3 vN, vW, vL, vNL;
// What the logo's polished sides mirror: the galaxy's bright plane, its arms
// passing round, and stars.
vec3 env(vec3 R) {
  float az = atan(R.z, R.x);
  float band = exp(-R.y * R.y * 16.0) * (0.55 + 0.45 * sin(az * 2.0 - uRotA * 2.0));
  float halo = exp(-R.y * R.y * 2.5);
  vec2 c = floor(vec2(az * 40.0, R.y * 60.0));
  float h = hash21(c);
  vec2 f = fract(vec2(az * 40.0, R.y * 60.0)) - 0.5;
  float star = step(0.93, h) * exp(-dot(f, f) * 30.0);
  return uEnvBand * (band * 1.1 + halo * 0.12) + vec3(star) * 0.9;
}
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  vec2 lp = vL.xy / uHW;
  vec2 suv = vec2(lp.x * 0.5 + 0.5, lp.y * 2.0 + 0.5);
  // distance to the letter's edge, in logo units (SDF: 0.5 = edge, +-0.125 range)
  float edge = clamp((0.5 - texture2D(uSdf, suv).r) * 0.25, 0.0, 0.125);
  float face = smoothstep(0.55, 0.9, abs(vNL.z));
  vec3 R = reflect(-V, N);
  float fr = 0.05 + 0.95 * pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0);
  // FACES: each letter is a window into deep space. Three layers of nebula and
  // stars sit behind the glass and slide with parallax as the camera moves.
  vec3 Vo = normalize(uCamObj - vL);
  vec2 par = Vo.xy / max(abs(Vo.z), 0.2);
  vec3 inner = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 q = (vL.xy - par * (1.2 + fk * 2.6)) / uHW;
    vec4 nb = texture2D(uNoise, q * (0.55 + fk * 0.35) + vec2(fk * 0.31 + uTime * 0.002, fk * 0.17));
    inner += mix(uInA, uInB, nb.r) * nb.b * nb.b * nb.b * (0.16 / (1.0 + fk * 0.7));
    vec2 sq = q * (70.0 + fk * 45.0);
    vec2 c = floor(sq);
    float h = hash21(c + fk * 13.7);
    vec2 f = fract(sq) - 0.5 - (vec2(hash21(c + 5.1), hash21(c + 9.7)) - 0.5) * 0.5;
    float tw = max(0.0, 0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 40.0) * (0.4 + uHigh));
    inner += mix(uInB, vec3(1.0), 0.6) * step(0.93, h) * exp(-dot(f, f) * 45.0) * tw * (1.3 / (1.0 + fk));
  }
  // light welling up inside: churning, breathing with the pads, stronger toward the base
  vec4 n = texture2D(uNoise, lp * 1.7 + vec2(uTime * 0.006, -uTime * 0.004));
  float grad = smoothstep(0.3, -0.25, lp.y);
  // blazing edges: a hairline and a softer halo just inside it
  float rim = exp(-edge * 120.0) + 0.1 * exp(-edge * 30.0);
  // a bright bar of light slides across the letters every two bars
  float sx = (lp.x - uSweep) * 3.2 - lp.y * 2.0;
  float sweep = exp(-sx * sx) * uSweepA;
  float fill = uGlow * (0.75 + 0.5 * n.b) * (0.8 + 0.4 * grad);
  vec3 faceC = uFaceCol * fill + inner * 0.8 + env(R) * fr * 0.6 + uSweepCol * sweep * (0.35 + 0.65 * exp(-edge * 20.0))
    + uRimCol * rim * (1.0 + 0.35 * uBeat);
  // sides and bevels: polished, mirroring the disc, with a fresnel rim
  vec3 sideC = env(R) * (0.4 + fr) + mix(uRimCol, uSideCol * 2.0, 0.45) * fr * 0.8 + uSideCol * 0.1 + uFaceCol * uGlow * 0.25;
  gl_FragColor = vec4(mix(sideC, faceC, face), 1.0);
}`;

function lum(c: THREE.Color): number { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
/** Copy src scaled to a target luminance (dark palette colours still glow; near-black leans white). */
function atLum(out: THREE.Color, src: THREE.Color, target: number): THREE.Color {
  const l = lum(src);
  out.copy(src).multiplyScalar(target / Math.max(l, 0.03));
  if (l < 0.03) out.lerp(GREY.setScalar(target), 1 - l / 0.03);
  return out;
}
const WHITE = new THREE.Color(1, 1, 1);
const GREY = new THREE.Color();

interface View { d: number; e: number; fov: number; roll: number; az: number; ox: number }
/** One vantage point per phrase; the camera glides between them. */
const VIEWS: View[] = [
  { d: 34, e: 0.42, fov: 50, roll: 0.0, az: 0.0, ox: 0 },      // three-quarter: the classic
  { d: 25, e: 0.2, fov: 60, roll: 0.13, az: 1.4, ox: 0 },      // skimming low over the arms, banked
  { d: 41, e: 1.12, fov: 50, roll: -0.04, az: -1.0, ox: 0 },   // high above: the whole spiral, face on
  { d: 23, e: 0.34, fov: 54, roll: -0.07, az: 2.3, ox: 1.8 },  // close to the heart, the arms sweeping past
];

class Smooth {
  a = 0; b = 0;
  set(v: number): void { this.a = this.b = v; }
  step(target: number, k: number): number { this.a += (target - this.a) * k; this.b += (this.a - this.b) * k; return this.b; }
}

export class Galaxy implements Scene {
  name = 'Galaxy';
  kind: Kind = 'break';
  bloom = 0.6;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1200);
  /**
   * Its own exit and entrance (transitions-interface.md): at a breakdown it forms out of its core's light (the
   * camera draws back from the heart as the arms and stars come out); when the kick is back or the phrase moves
   * on it collapses into that light (it spins up and the camera dives in).
   */
  moves: Moves = {
    arrive: { break: { own: 12, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 4, under: 'fade' } },
  };

  private logo: THREE.Mesh;
  private noise: THREE.DataTexture;
  private tau = 0;          // own journey distance (travel, unwrapped)
  private lastTravel = NaN;
  private rotA = 0;
  private az0 = 0;
  private cD = new Smooth(); private cE = new Smooth(); private cF = new Smooth(); private cR = new Smooth(); private cA = new Smooth(); private cX = new Smooth();
  private breath = 1;
  private waveStart = -100;
  private lift = 1;
  private tmp = new THREE.Vector3();

  // uniforms owned by this scene (the shared ones come from U)
  private u = {
    uCamWorld: { value: this.camera.matrixWorld },
    uProjInv: { value: this.camera.projectionMatrixInverse },
    uNoise: { value: null as THREE.Texture | null },
    uSdf: U.uSdf,
    uCam: { value: new THREE.Vector3() },
    uLogoN: { value: new THREE.Vector3(0, 0, 1) },
    uLogoX: { value: new THREE.Vector3(1, 0, 0) },
    uLogoY: { value: new THREE.Vector3(0, 1, 0) },
    uLogoHW: { value: LOGO_HW },
    uHW: { value: LOGO_HW },
    uArmCol: { value: new THREE.Color() },
    uCoreCol: { value: new THREE.Color() },
    uBulgeCol: { value: new THREE.Color() },
    uRingCol: { value: new THREE.Color() },
    uKnotCol: { value: new THREE.Color() },
    uDustCol: { value: new THREE.Color() },
    uNebA: { value: new THREE.Color() },
    uNebB: { value: new THREE.Color() },
    uNebI: { value: 1 },
    uRotA: { value: 0 },
    uFlow: { value: 0 },
    uBreath: { value: 1 },
    uArmLift: { value: 1 },
    uWaveR: { value: -100 },
    uWaveA: { value: 0 },
    uPixAng: { value: 0.001 },
    uSteps: { value: 40 },
    uDisc: { value: 1 },
    uPx: { value: 1 },
    uProj: { value: 1000 },
    uTw: { value: 0 },
    uLift: { value: 1 },
    uStarA: { value: new THREE.Color() },
    uStarB: { value: new THREE.Color() },
    uStarC: { value: new THREE.Color() },
    uFaceCol: { value: new THREE.Color() },
    uRimCol: { value: new THREE.Color() },
    uSideCol: { value: new THREE.Color() },
    uSweepCol: { value: new THREE.Color() },
    uSweep: { value: 0 },
    uSweepA: { value: 0 },
    uGlow: { value: 0.2 },
    uInA: { value: new THREE.Color() },
    uInB: { value: new THREE.Color() },
    uCamObj: { value: new THREE.Vector3() },
    uEnvBand: { value: new THREE.Color() },
    uFlood: { value: 0 },
    uFloodCol: { value: new THREE.Color() },
  };
  private colArm = new THREE.Color(); private colKnot = new THREE.Color(); private colNeb = new THREE.Color();
  private tc = new THREE.Color(); private tc2 = new THREE.Color();

  constructor() {
    const nz = makeNoise();
    this.noise = nz.tex;
    this.u.uNoise.value = nz.tex;
    const shared = Object.assign({}, U, this.u);

    // ---- sky ----
    const quad = new THREE.PlaneGeometry(2, 2);
    const sky = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: shared, vertexShader: QUAD_RAY_VS, fragmentShader: GLSL_COMMON + SKY_FS,
      depthTest: false, depthWrite: false,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.scene.add(sky);

    // ---- logo ----
    const geo = logoGeometry({ depth: 0.9, bevel: 0.05, curveSegments: 1 });
    geo.scale(LOGO_SCALE, LOGO_SCALE, LOGO_SCALE);
    this.logo = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: shared, vertexShader: LOGO_VS, fragmentShader: GLSL_COMMON + LOGO_FS,
    }));
    this.logo.renderOrder = 0;
    this.scene.add(this.logo);

    // ---- stars: disc (on the arms), bulge, halo ----
    const data = nz.data;
    const nDisc = 70000, nBulge = 16000, nHalo = 6000, nFar = 9000;
    const total = nDisc + nBulge + nHalo;
    const pos = new Float32Array(total * 3);
    const rnd = new Float32Array(total * 4);
    let i = 0;
    while (i < nDisc) {
      const r = 8 + -Math.log(1 - Math.random() * 0.98) * 15;
      if (r > 64) continue;
      const th = Math.random() * TAU;
      const x = Math.cos(th) * r, z = Math.sin(th) * r;
      const arm = armAt(data, x, z);
      if (Math.random() > 0.12 + 0.88 * arm) continue;
      const h = (0.3 + r * 0.008) * 0.8;
      pos[i * 3] = x; pos[i * 3 + 1] = gauss() * h; pos[i * 3 + 2] = z;
      rnd[i * 4] = arm > 0.5 ? Math.random() * 0.55 : 0.2 + Math.random() * 0.8;
      rnd[i * 4 + 1] = Math.random();
      rnd[i * 4 + 2] = Math.pow(Math.random(), 2.2);
      rnd[i * 4 + 3] = 0;
      i++;
    }
    for (let k = 0; k < nBulge; k++, i++) {
      const rr = Math.abs(gauss()) * 6.5 + 1.5;
      const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = rr * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = rr * Math.cos(ph) * 0.55; pos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      rnd[i * 4] = 0.45 + Math.random() * 0.55; rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.pow(Math.random(), 2.6); rnd[i * 4 + 3] = 1;
    }
    for (let k = 0; k < nHalo; k++, i++) {
      const rr = 20 + Math.pow(Math.random(), 0.7) * 70;
      const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = rr * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = rr * Math.cos(ph) * 0.7; pos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      rnd[i * 4] = Math.random(); rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.pow(Math.random(), 3); rnd[i * 4 + 3] = 2;
    }
    this.addPoints(pos, rnd, STAR_VS, STAR_FS, shared, 1, 2);

    // far stars: a sphere that does not turn with the galaxy
    const fpos = new Float32Array(nFar * 3), frnd = new Float32Array(nFar * 4);
    for (let k = 0; k < nFar; k++) {
      const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1), rr = 420 + Math.random() * 300;
      fpos[k * 3] = rr * Math.sin(ph) * Math.cos(th); fpos[k * 3 + 1] = rr * Math.cos(ph); fpos[k * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      frnd[k * 4] = Math.random(); frnd[k * 4 + 1] = Math.random(); frnd[k * 4 + 2] = 0.55 + 0.45 * Math.pow(Math.random(), 4); frnd[k * 4 + 3] = 3;
    }
    this.addPoints(fpos, frnd, STAR_VS, STAR_FS, Object.assign({}, shared, { uSpin: { value: 0 }, uPx: this.u.uPx }), 0, 1);

    // bright stars with spikes: some in the disc, some far away
    const nSp = 140;
    const spos = new Float32Array(nSp * 3), srnd = new Float32Array(nSp * 4);
    for (let k = 0; k < nSp; k++) {
      let x = 0, y = 0, z = 0;
      if (k < 90) {
        for (;;) {
          const r = 10 + Math.random() * 50, th = Math.random() * TAU;
          x = Math.cos(th) * r; z = Math.sin(th) * r;
          if (Math.random() < armAt(data, x, z)) break;
        }
        y = gauss() * 0.6;
      } else {
        const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1), rr = 90 + Math.random() * 140;
        x = rr * Math.sin(ph) * Math.cos(th); y = rr * Math.cos(ph); z = rr * Math.sin(ph) * Math.sin(th);
      }
      spos[k * 3] = x; spos[k * 3 + 1] = y; spos[k * 3 + 2] = z;
      srnd[k * 4] = Math.random(); srnd[k * 4 + 1] = Math.random(); srnd[k * 4 + 2] = Math.pow(Math.random(), 2.5); srnd[k * 4 + 3] = k < 90 ? 1 : 0;
    }
    const spGeo = this.pointsGeo(spos, srnd);
    const spikes = new THREE.Points(spGeo, new THREE.ShaderMaterial({
      uniforms: Object.assign({}, shared, { uSpin: { value: 1 } }), vertexShader: GLSL_COMMON + SPIKE_VS, fragmentShader: SPIKE_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    spikes.frustumCulled = false;
    spikes.renderOrder = 3;
    this.scene.add(spikes);

    // ---- blobs: star-forming knots on the arms, globular clusters, far galaxies ----
    const nKnot = 900, nGlob = 26, nGal = 60;
    this.addBlobs(nKnot, function (k, p, r) {
      for (;;) {
        const rr = 10 + Math.random() * 46, th = Math.random() * TAU;
        const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
        const lr = Math.log(rr + 0.5);
        const s = th + B_PITCH * lr;
        const kn = noiseAt(data, 3, (s / TAU * 2) * 3 + 0.37, lr * 0.9 * 3 + 0.61);
        if (Math.random() < armAt(data, x, z) * Math.pow(kn, 3) * 2.5) {
          p[0] = x; p[1] = gauss() * 0.25; p[2] = z;
          r[0] = Math.random(); r[1] = Math.random(); r[2] = 0.15 + Math.random() * 0.35; r[3] = 0.5 + Math.random() * 0.8;
          return 0;
        }
      }
    }, shared, 'knots', 1, 0.0);
    this.addBlobs(nGlob, function (k, p, r) {
      const rr = 18 + Math.random() * 40, th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1);
      p[0] = rr * Math.sin(ph) * Math.cos(th); p[1] = rr * Math.cos(ph) * 0.8; p[2] = rr * Math.sin(ph) * Math.sin(th);
      r[0] = 0.8 + Math.random() * 0.2; r[1] = 0; r[2] = 0.9 + Math.random() * 0.6; r[3] = 0.5 + Math.random() * 0.4;
      return 0;
    }, shared, 'globs', 1, 0.0);
    this.addBlobs(nGal, function (k, p, r) {
      const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1), rr = 400;
      p[0] = rr * Math.sin(ph) * Math.cos(th); p[1] = rr * Math.cos(ph); p[2] = rr * Math.sin(ph) * Math.sin(th);
      r[0] = Math.random(); r[1] = Math.random(); r[2] = 4 + Math.random() * 7; r[3] = 0.25 + Math.random() * 0.35;
      return 1;
    }, Object.assign({}, shared, { uSpin: { value: 0 } }), 'galaxies', 0, 0.0);

    // ---- the disc volume ----
    const vol = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: shared, vertexShader: QUAD_RAY_VS, fragmentShader: GLSL_COMMON + DISC_FS,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    vol.frustumCulled = false;
    vol.renderOrder = 10;
    this.scene.add(vol);

    // ---- dust drifting past the lens ----
    this.addBlobs(500, function (k, p, r) {
      const rr = Math.sqrt(Math.random()) * 60, th = Math.random() * TAU;
      p[0] = Math.cos(th) * rr; p[1] = gauss() * 6; p[2] = Math.sin(th) * rr;
      r[0] = Math.random(); r[1] = Math.random(); r[2] = 0.05 + Math.random() * 0.12; r[3] = 0.25 + Math.random() * 0.5;
      return 0;
    }, shared, 'motes', 0.6, 6.0, 20);
  }

  private pointsGeo(pos: Float32Array, rnd: Float32Array): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    return g;
  }

  private addPoints(pos: Float32Array, rnd: Float32Array, vs: string, fs: string, uniforms: object, spin: number, order: number): void {
    const u = Object.assign({}, uniforms, { uSpin: { value: spin } });
    const pts = new THREE.Points(this.pointsGeo(pos, rnd), new THREE.ShaderMaterial({
      uniforms: u, vertexShader: GLSL_COMMON + vs, fragmentShader: fs,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    pts.frustumCulled = false;
    pts.renderOrder = order;
    this.scene.add(pts);
  }

  private blobGain: Record<string, { value: number }> = {};
  private blobCols: Record<string, { a: THREE.Color; b: THREE.Color }> = {};

  private addBlobs(n: number, place: (k: number, p: number[], r: number[]) => number, uniforms: object,
    key: string, spin: number, nearFade: number, order = 4): void {
    const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4), kind = new Float32Array(n);
    const p = [0, 0, 0], r = [0, 0, 0, 0];
    for (let k = 0; k < n; k++) {
      kind[k] = place(k, p, r);
      pos[k * 3] = p[0]; pos[k * 3 + 1] = p[1]; pos[k * 3 + 2] = p[2];
      rnd[k * 4] = r[0]; rnd[k * 4 + 1] = r[1]; rnd[k * 4 + 2] = r[2]; rnd[k * 4 + 3] = r[3];
    }
    const g = this.pointsGeo(pos, rnd);
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    const gain = { value: 1 };
    const cols = { a: new THREE.Color(), b: new THREE.Color() };
    this.blobGain[key] = gain;
    this.blobCols[key] = cols;
    const u = Object.assign({}, uniforms, {
      uSpin: { value: spin }, uGain: gain, uNearFade: { value: nearFade }, uBlobA: { value: cols.a }, uBlobB: { value: cols.b },
    });
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: u, vertexShader: GLSL_COMMON + BLOB_VS, fragmentShader: BLOB_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    pts.frustumCulled = false;
    pts.renderOrder = order;
    this.scene.add(pts);
  }

  enter(): void {
    this.az0 = Math.random() * TAU;
    this.lastTravel = NaN;
    this.waveStart = -100;
    this.breath = 1;
    this.lift = 1;
    const v = VIEWS[0];
    this.cD.set(v.d); this.cE.set(v.e); this.cF.set(v.fov); this.cR.set(v.roll); this.cA.set(v.az); this.cX.set(v.ox);
    this.snap = true;
  }

  private snap = true;

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.min(f.dt, 0.1);
    // Own journey clock: travel, unwrapped (the director wraps it at 4096)
    if (this.lastTravel !== this.lastTravel) this.lastTravel = f.travel;
    let dTr = f.travel - this.lastTravel;
    if (dTr < -1000) dTr += 4096;
    if (dTr < 0 || dTr > 50) dTr = 0;
    this.lastTravel = f.travel;
    this.tau += dTr;
    if (this.tau > 1e6) this.tau -= 1e6;
    const pulse = a.beat * a.intensity;
    const calm = 1 - Math.min(1, a.intensity);
    // Its own move: how far into the core's light (its exit, or its entrance played backwards). 0 while no own
    // move plays; a pure function of the value, and what moves with it moves by rates, so it runs back cleanly.
    const glow = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    const gk = glow * glow * (3 - 2 * glow);

    // The galaxy turns: the arm pattern rigidly (no winding up), dust flows along the arms
    // wraps at five turns: the motes turn at 0.6x, so that is three whole turns of theirs (no jump)
    this.rotA = (this.rotA + dTr * 0.0105 + dt * 0.5 * gk) % (5 * TAU);
    const u = this.u;
    u.uRotA.value = this.rotA;
    u.uFlow.value = (this.tau * 0.0016) % 1;

    // ---- camera: glide to this phrase's vantage point; the orbit and a slow dolly are the journey ----
    const view = VIEWS[((f.variant % VIEWS.length) + VIEWS.length) % VIEWS.length];
    const first = this.snap;
    const k = this.snap ? 1 : 1 - Math.exp(-dt * (0.35 + 0.25 * (1 - calm)));
    if (this.snap) { this.cD.set(view.d); this.cE.set(view.e); this.cF.set(view.fov); this.cR.set(view.roll); this.cA.set(view.az); this.cX.set(view.ox); this.snap = false; }
    const tr = this.tau;
    const D = this.cD.step(view.d, k) * (1 + 0.14 * Math.sin(tr * TAU / 96)) * (1 - 0.025 * a.kick * a.intensity) * (1 - 0.62 * gk);
    const E = this.cE.step(view.e, k) * (1 + 0.15 * Math.sin(tr * TAU / 150));
    const ox = this.cX.step(view.ox, k);
    const fov = this.cF.step(view.fov, k) - 1.5 * pulse + 12 * a.dropFlash;
    const roll = this.cR.step(view.roll, k) + 0.04 * Math.sin(f.t * 0.11);
    const az = this.az0 + this.cA.step(view.az, k) + tr * TAU / 260;
    const ce = Math.cos(E);
    this.camera.position.set(Math.sin(az) * ce * D, Math.sin(E) * D, Math.cos(az) * ce * D);
    this.camera.up.set(Math.sin(roll), Math.cos(roll), 0).applyAxisAngle(this.tmp.set(0, 1, 0), az).normalize();
    // look a little to one side in some views (camera-right is (cos az, 0, -sin az))
    this.camera.lookAt(Math.cos(az) * ox, -0.4, -Math.sin(az) * ox);
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld();
    u.uCam.value.copy(this.camera.position);

    // ---- the logo faces the traveller, swaying a little so its sides catch the light ----
    const cp = this.camera.position;
    const yaw = Math.atan2(cp.x, cp.z) + 0.16 * Math.sin(f.t * 0.23);
    const pitch = Math.atan2(cp.y, Math.sqrt(cp.x * cp.x + cp.z * cp.z)) * 0.62 + 0.05 * Math.sin(f.t * 0.17);
    this.logo.rotation.set(-pitch, yaw, 0.03 * Math.sin(f.t * 0.13), 'YXZ');
    const ls = 1 + 0.012 * (this.breath - 1) + 0.015 * pulse;
    this.logo.scale.setScalar(ls);
    this.logo.updateMatrixWorld();
    const m = this.logo.matrixWorld.elements;
    u.uLogoX.value.set(m[0], m[1], m[2]).normalize();
    u.uLogoY.value.set(m[4], m[5], m[6]).normalize();
    u.uLogoN.value.set(m[8], m[9], m[10]).normalize();
    u.uLogoHW.value = LOGO_HW * ls;
    this.logo.worldToLocal(u.uCamObj.value.copy(cp));

    // ---- music ----
    // the core breathes with the pads (mid band), and a little on its own
    const breathT = 0.8 + 0.45 * Math.min(1.4, a.mid) / 1.4 + 0.06 * Math.sin(f.t * 0.7);
    this.breath += (breathT - this.breath) * (1 - Math.exp(-dt / 0.45));
    u.uBreath.value = this.breath;
    // kicks lift the arms a touch (a lift, never a flash)
    this.lift += (0.85 + 0.2 * Math.min(1, a.intensity) + 0.28 * a.kick * a.intensity + 0.1 * pulse - this.lift) * (1 - Math.exp(-dt / 0.05));
    u.uArmLift.value = this.lift;
    u.uLift.value = 0.85 + 0.15 * Math.min(1, a.intensity) + 0.25 * pulse;
    u.uTw.value = Math.min(1, 0.15 + 0.9 * a.high);
    // each phrase sends a density wave out through the disc
    if (a.onPhrase) this.waveStart = f.beats;
    const wb = f.beats - this.waveStart;
    u.uWaveR.value = 6 + wb * 5.5;
    u.uWaveA.value = wb < 12 ? (0.45 + 0.8 * a.intensity) * Math.exp(-wb * 0.12) : 0;
    // a bright arc sweeps across the logo every two bars
    const sw = (((a.beatPos % 8) + 8) % 8) / 8;
    u.uSweep.value = -1.6 + sw * 3.2;
    u.uSweepA.value = 0.45 + 0.5 * a.intensity;

    // ---- colour routing: changes every four phrases ----
    const route = Math.floor(f.variant / 4) % 3;
    const C = f.colors;
    const kc = first ? 1 : 1 - Math.exp(-dt * 1.5);
    const armSrc = route === 1 ? C.c : C.b;
    const knotSrc = route === 1 ? C.b : route === 2 ? C.a : C.c;
    this.colArm.lerp(atLum(this.tc, armSrc, 0.55), kc);
    this.colKnot.lerp(atLum(this.tc, knotSrc, 0.5), kc);
    this.colNeb.lerp(atLum(this.tc, route === 2 ? C.b : C.c, 0.4), kc);
    u.uArmCol.value.copy(this.colArm);
    u.uKnotCol.value.copy(this.colKnot);
    atLum(u.uCoreCol.value, C.a, 0.7);
    atLum(this.tc2, C.b, 0.6);
    u.uRingCol.value.copy(u.uCoreCol.value).lerp(this.tc2, 0.6);
    u.uBulgeCol.value.copy(u.uCoreCol.value).lerp(this.colArm, 0.65);
    u.uDustCol.value.copy(u.uCoreCol.value).lerp(this.colKnot, 0.4).multiplyScalar(0.5);
    u.uNebA.value.copy(this.colNeb).multiplyScalar(0.22);
    u.uNebB.value.copy(this.colArm).lerp(this.colNeb, 0.5).multiplyScalar(0.3);
    u.uNebI.value = 0.75;
    atLum(u.uStarA.value, C.a, 0.9).lerp(WHITE, 0.35);
    atLum(u.uStarB.value, this.colArm, 0.9).lerp(WHITE, 0.3);
    atLum(u.uStarC.value, this.colKnot, 0.7);
    // the logo: white-hot, tinted by the palette's brightest colour
    atLum(this.tc, C.a, 1).lerp(WHITE, 0.3);
    u.uFaceCol.value.copy(this.tc);
    u.uGlow.value = 0.3 + 0.4 * Math.max(0, this.breath - 0.8) + 0.08 * pulse;
    u.uRimCol.value.copy(this.tc).lerp(WHITE, 0.4).multiplyScalar(2.2);
    u.uInA.value.copy(this.colNeb).multiplyScalar(0.9);
    u.uInB.value.copy(this.colArm).lerp(this.colKnot, 0.3);
    u.uEnvBand.value.copy(this.colArm).lerp(u.uCoreCol.value, 0.35).multiplyScalar(0.9);
    u.uFlood.value = gk * gk * gk;
    atLum(u.uFloodCol.value, C.a, 1).lerp(WHITE, 0.25).multiplyScalar(1.05);
    u.uSideCol.value.copy(this.colArm).multiplyScalar(0.8);
    atLum(u.uSweepCol.value, C.b, 1.2).lerp(WHITE, 0.3);
    this.blobCols.knots.a.copy(this.colKnot).multiplyScalar(1.6); this.blobCols.knots.b.copy(this.colKnot).lerp(WHITE, 0.4).multiplyScalar(1.6);
    this.blobGain.knots.value = (0.9 + 0.3 * pulse) * (1 + (u.uWaveA.value as number) * 0.5);
    this.blobCols.globs.a.copy(u.uStarA.value).multiplyScalar(0.8); this.blobCols.globs.b.copy(this.blobCols.globs.a);
    this.blobGain.globs.value = 1;
    this.blobCols.galaxies.a.copy(this.colNeb).lerp(WHITE, 0.5); this.blobCols.galaxies.b.copy(u.uStarA.value);
    this.blobGain.galaxies.value = 0.8;
    this.blobCols.motes.a.copy(this.colArm); this.blobCols.motes.b.copy(this.colNeb).lerp(WHITE, 0.3);
    this.blobGain.motes.value = 0.18 + 0.1 * a.high;

    // pixel scales for the point sprites and the volume's texture level
    const resY = U.uRes.value.y;
    u.uPx.value = resY / 1080;
    const tanH = Math.tan(this.camera.fov * Math.PI / 360);
    u.uProj.value = resY / (2 * tanH);
    u.uPixAng.value = 2 * tanH / resY;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }
}
