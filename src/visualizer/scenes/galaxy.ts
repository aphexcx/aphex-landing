// Galaxy: two galaxies collide. One story across a track, in the chapters of story.ts:
//
//   intro      a cold dark cloud of dust; a star lights up inside it on a beat, then another, until the whole cloud glows
//   groove     the cloud has become a spiral; we glide over its arms and every kick sends a wave out from the middle
//   breakdown  down into the arms, to one quiet moon: we float over it under a sky thick with stars
//   build      a second galaxy rises over the moon, comes closer, and the two begin to pull each other apart
//   drop       they collide: stars fly out in every direction, the logo blazes from edge to edge
//   peak       one giant new galaxy: its long tails of stars whip round, new stars pop on the beat
//   outro      we pull away until it is one light among thousands; every kick still sends a wave out from it
//
// The collision is computed, not drawn: collide() flies tens of thousands of stars, and two sheets of dust, through the
// real pull of two passing hearts once, as the page opens, and keeps their paths in a texture. Where the encounter
// stands is then one number (`encA` for our stars, `encB` for the other galaxy's), so any chapter can follow any other:
// the numbers of the picture (Levels) glide to where the new chapter wants them. After a drop the galaxy stays changed:
// a second breakdown floats under the merged giant, over a moon the collision has cracked open, and a second build
// brings a new galaxy for it.
//
// Layers, back to front (one THREE.Scene, by renderOrder): sky, logo (depth), far stars and the deep field, stars,
// gas, the tails (the sheets), the disc, the second galaxy, the ring of the hit, the first cloud, the bright stars,
// meteors, the moon (writes depth), its rocks, Voyager, motes, the burst, the letters' rays, the core's light (its own exit).
//
// Music: the kick's waves, the ignitions, the pops and the burst run on the music's beat (what has a place in a bar goes
// by beatIndex, which a drop sets anew); the hearts breathe with the pads; hats twinkle; a voice lights the dust. How
// far a chapter is it counts itself from where the chapter began, so that a deck's loop never throws the picture back.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { Chapter } from '../story';
import { LOGO_WIDTH, logoGeometry } from '../logo';
import { pageRenderer } from './kit';
import { Stock } from '../stock';
import { GalaxyHint } from './galaxy-hint';

const TAU = Math.PI * 2;
/** Logo scale in the world at size 1 (the logo is then LOGO_WIDTH * this wide). */
const LOGO_SCALE = 2.0;
const LOGO_HW = LOGO_WIDTH * LOGO_SCALE / 2;
/** Spiral: two arms, tan(pitch) = 1 / B_PITCH. Shared by the stars and the volume. */
const N_ARM = 2;
const B_PITCH = 3.1;
const NOISE_N = 512;

function seeded(seed: number): () => number {
  let s = seed;
  return function (): number { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

// ---------------------------------------------------------------------------
// One tileable noise texture, built once. R: low-frequency warp. G: ridged
// filaments (dust). B: clumps (star clouds). A: fine knots.
function makeNoise(): { tex: THREE.DataTexture; data: Uint8Array } {
  const N = NOISE_N;
  const rnd = seeded(90210);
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
    { p: [8, 16, 32, 64, 128], a: [1, 0.62, 0.42, 0.28, 0.18], ridge: true },
    { p: [8, 16, 32, 64, 128], a: [1, 0.58, 0.36, 0.22, 0.13], ridge: false },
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
  tex.anisotropy = 8; // the disc is seen at a flat angle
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

/** A tileable noise volume for the dust cloud. R: billows. G: finer billows. B: ridged filaments. A: finest grain. */
function makeVolume(): THREE.Data3DTexture {
  const N = 64;
  const rnd = seeded(4711);
  const spec: Array<{ p: number[]; ridge: boolean }> = [{ p: [4, 8, 16], ridge: false }, { p: [8, 16, 32], ridge: false }, { p: [6, 12, 24], ridge: true }, { p: [16, 32], ridge: false }];
  const data = new Uint8Array(N * N * N * 4);
  spec.forEach(function (s, ch) {
    const out = new Float32Array(N * N * N);
    s.p.forEach(function (P, o) {
      const l = new Float32Array(P * P * P);
      for (let i = 0; i < l.length; i++) l[i] = rnd();
      const amp = Math.pow(0.55, o);
      // the same cell and weight for every row: worked out once an axis
      const c0 = new Int32Array(N), c1 = new Int32Array(N), w = new Float32Array(N);
      for (let i = 0; i < N; i++) { const x = i * P / N; c0[i] = Math.floor(x); c1[i] = (c0[i] + 1) % P; const f = x - c0[i]; w[i] = f * f * (3 - 2 * f); }
      let q = 0;
      for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) {
        const a = (c0[z] * P + c0[y]) * P, b = (c0[z] * P + c1[y]) * P, c = (c1[z] * P + c0[y]) * P, d = (c1[z] * P + c1[y]) * P;
        for (let x = 0; x < N; x++) {
          const i = c0[x], j = c1[x], f = w[x];
          const e = l[a + i] + (l[a + j] - l[a + i]) * f, g = l[b + i] + (l[b + j] - l[b + i]) * f;
          const h = l[c + i] + (l[c + j] - l[c + i]) * f, k = l[d + i] + (l[d + j] - l[d + i]) * f;
          const m = e + (g - e) * w[y], n = h + (k - h) * w[y];
          let v = m + (n - m) * w[z];
          if (s.ridge) { v = 1 - Math.abs(v * 2 - 1); v *= v; }
          out[q++] += v * amp;
        }
      }
    });
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < out.length; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
    for (let i = 0; i < out.length; i++) data[i * 4 + ch] = Math.round((out[i] - lo) / (hi - lo) * 255);
  });
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
/**
 * The moon's ground is the real one: 1040 km of the Moon round Tycho, Maginus, Longomontanus and Clavius, as NASA has
 * measured it, 1.7 times as tall as it is. A tile of it, MOON_TILE units wide, x to the west and y to the south.
 */
const MOON_TILE = 18;
/** The moon's radius, and the most its ground stands above or below it. */
const MOON_R = 22;
const MOON_H = 0.42;
/** The place on the ground comes round after so many units: whole tiles, and whole turns of every pattern on it. */
const GROUND_WRAP = 72;
/** Where the flight over it begins: Tycho comes towards us; after a drop, Clavius. */
const GROUND_FROM = [new THREE.Vector2(9.35, 4.75), new THREE.Vector2(10.35, 11.3)];
/** The ground's heights as the shader marches them: empty until its file is in (each row: steps of a 4095th of its range). */
function groundHeights(stock: Stock): THREE.DataTexture {
  const N = 2048, tex = new THREE.DataTexture(null, N, N, THREE.RedFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  stock.model('ground.bin.gz', function (p) {
    const step = p.numbers('h'), h = new Uint16Array(N * N);
    for (let y = 0, i = 0; y < N; y++) for (let x = 0, v = 0; x < N; x++, i++) { v += step[i]; h[i] = THREE.DataUtils.toHalfFloat((v / 4095 * 2 - 1) * MOON_H); }
    tex.image = { data: h as unknown as Uint8Array<ArrayBuffer>, width: N, height: N };
    tex.needsUpdate = true;
  });
  return tex;
}

// ---------------------------------------------------------------------------
// The encounter. Test stars in the moving pull of two softened hearts (after Toomre and Toomre, 1972): the second
// galaxy comes in on a parabola with the first one's turn, passes close, is braked and falls in. The tails and
// shells are what gravity makes of that. Units: the first heart's GM is 1.

/** Stars flown: the first galaxy's, the second's. */
export const SIM_A = 24000, SIM_B = 14000;
/** And two sheets of dust, ring by ring (rings, points a ring): what the pull draws them out to is the glow of the tails. */
const VEIL = [{ rings: 24, round: 192, from: 16, to: 60, scale: 15 }, { rings: 16, round: 160, from: 7, to: 42, scale: 11 }];
/** In the texture: the first galaxy's stars, its sheet, then from HEAD_B on the second's stars and its sheet. */
export const HEAD_B = SIM_A + VEIL[0].rings * VEIL[0].round;
export const SIM_N = HEAD_B + SIM_B + VEIL[1].rings * VEIL[1].round;
/** The place in the texture of star i of both galaxies' SIM_A + SIM_B. */
function starId(i: number): number { return i < SIM_A ? i : i - SIM_A + HEAD_B; }
/** Keyframes: 0 the start, ENC_HIT the moment the hearts pass, ENC_END the tails at their longest. */
export const ENC_HIT = 12, ENC_END = 40;
const SIM_KEYS = ENC_END + 1, SIM_W = 2048;
/** Below 0 the second galaxy is on its way in from ENC_FAR, out of sight under the moon's horizon. */
export const ENC_FAR = -6;
/** Where the second galaxy comes from, off the start of its flight. */
const B_FROM = [6, -84, -46];
const MB = 0.8, EPS_A = 4, EPS_B = 3.5, PERI = 8.5, START = 62, POST = 330;

export interface Encounter { data: Float32Array; tex: THREE.DataTexture; path: Float32Array; normalB: THREE.Vector3; axisB: THREE.Vector3 }

/** The second galaxy's height above its plain orbit on the way in (s: 0 the start, 1 the hearts pass): it climbs over the first one's edge. */
function climb(s: number): number { const q = 1 - s; return q * q * (3 * 13 * s - 6 * q); }

export function collide(noise: Uint8Array): Encounter {
  const rnd = seeded(1234567);
  const x = new Float64Array(SIM_N * 3), v = new Float64Array(SIM_N * 3), heat = new Float32Array(SIM_N);
  const M = 1 + MB, eA2 = EPS_A * EPS_A, eB2 = EPS_B * EPS_B, dt = 1;
  // B's orbit, run back from where the hearts pass (at +z, moving with the disc's turn: atan2(z, x) grows)
  const inc = 0.22, ci = Math.cos(inc), si = Math.sin(inc);
  const bp = [0, PERI * si, PERI * ci];
  const v0 = Math.sqrt(2 * M / Math.sqrt(PERI * PERI + eA2));
  const bv = [v0, 0, 0]; // backwards
  let pre = 0;
  while (Math.sqrt(bp[0] * bp[0] + bp[1] * bp[1] + bp[2] * bp[2]) < START) {
    const k = -M / Math.pow(bp[0] * bp[0] + bp[1] * bp[1] + bp[2] * bp[2] + eA2, 1.5);
    for (let i = 0; i < 3; i++) { bv[i] += bp[i] * k * dt; bp[i] += bv[i] * dt; }
    pre += dt;
  }
  for (let i = 0; i < 3; i++) bv[i] = -bv[i];
  let up = climb(0);
  // B's disc, tilted against ours
  const ct = Math.cos(0.75), st = Math.sin(0.75), cn = Math.cos(0.9), sn = Math.sin(0.9);
  const ex = [cn, 0, sn], ey = [-sn * st, ct, cn * st], ez = [-sn * ct, -st, cn * ct];
  for (let i = 0; i < SIM_N; i++) {
    const b = i >= HEAD_B, V = VEIL[b ? 1 : 0], sheet = b ? i - HEAD_B - SIM_B : i - SIM_A, sc = b ? 11.5 : 14, rmin = b ? 1.2 : 6.5, rmax = b ? 44 : 62;
    let r = 0, th = 0;
    if (sheet >= 0) { r = V.from + (V.to - V.from) * Math.floor(sheet / V.round) / (V.rings - 1); th = (sheet % V.round) / V.round * TAU; }
    else for (;;) {
      r = rmin - Math.log(1 - rnd() * 0.985) * sc;
      if (r > rmax) continue;
      th = rnd() * TAU;
      if (rnd() < 0.1 + 0.9 * armAt(noise, Math.cos(th) * r, Math.sin(th) * r)) break;
    }
    const c = Math.cos(th), s = Math.sin(th), hy = sheet >= 0 ? 0 : (rnd() + rnd() + rnd() - 1.5) * (0.5 + r * 0.014);
    const w = r * Math.sqrt((b ? MB : 1) / Math.pow(r * r + (b ? eB2 : eA2), 1.5));
    for (let k = 0; k < 3; k++) {
      const X = b ? ex[k] : k === 0 ? 1 : 0, Y = b ? ey[k] : k === 1 ? 1 : 0, Z = b ? ez[k] : k === 2 ? 1 : 0;
      x[i * 3 + k] = X * c * r + Y * hy + Z * s * r + (b ? bp[k] + (k === 1 ? up : 0) : 0);
      v[i * 3 + k] = -X * s * w + Z * c * w + (b ? bv[k] : 0);
    }
  }
  const times: number[] = [];
  for (let k = 0; k < SIM_KEYS; k++) times.push(k <= ENC_HIT ? -pre * Math.pow(1 - k / ENC_HIT, 1.3) : POST * Math.pow((k - ENC_HIT) / (ENC_END - ENC_HIT), 1.25));
  const H = Math.ceil(SIM_N * SIM_KEYS / SIM_W);
  const data = new Float32Array(SIM_W * H * 4), path = new Float32Array(SIM_KEYS * 3);
  let t = -pre, key = 0;
  for (;;) {
    while (key < SIM_KEYS && times[key] <= t + dt * 0.5) {
      const o = key * SIM_N * 4;
      for (let i = 0; i < SIM_N; i++) {
        data[o + i * 4] = x[i * 3]; data[o + i * 4 + 1] = x[i * 3 + 1]; data[o + i * 4 + 2] = x[i * 3 + 2];
        data[o + i * 4 + 3] = Math.min(1, heat[i]);
      }
      path[key * 3] = bp[0]; path[key * 3 + 1] = bp[1] + up; path[key * 3 + 2] = bp[2];
      key++;
    }
    if (key >= SIM_KEYS) break;
    // one step of dt: B's lift first (its stars ride along), then everything's pull
    const lift = t < 0 ? climb(Math.min(1, 1 + (t + dt) / pre)) : 0, dy = lift - up;
    up = lift;
    const bx = bp[0], by = bp[1] + up, bz = bp[2], d2 = bx * bx + by * by + bz * bz;
    const kd = MB / Math.pow(d2 + eA2, 1.5), fx = bx * kd, fy = by * kd, fz = bz * kd; // our heart is held at the middle
    for (let i = 0, a = 0; i < SIM_N; i++, a += 3) {
      const X = x[a], Y = x[a + 1], Z = x[a + 2];
      const qa = 1 / (X * X + Y * Y + Z * Z + eA2), ka = qa * Math.sqrt(qa);
      const p = X - bx, q = Y - by, r = Z - bz;
      const qb = 1 / (p * p + q * q + r * r + eB2), kb = MB * qb * Math.sqrt(qb);
      v[a] += (-X * ka - p * kb - fx) * dt; v[a + 1] += (-Y * ka - q * kb - fy) * dt; v[a + 2] += (-Z * ka - r * kb - fz) * dt;
      x[a] = X + v[a] * dt; x[a + 1] = Y + v[a + 1] * dt + (i >= HEAD_B ? dy : 0); x[a + 2] = Z + v[a + 2] * dt;
      // how hard the other galaxy has shaken it: such stars burn young and blue
      heat[i] = heat[i] * 0.995 + (i < HEAD_B ? qb : qa) * 1.3;
    }
    const k = -M / Math.pow(bp[0] * bp[0] + bp[1] * bp[1] + bp[2] * bp[2] + eA2, 1.5);
    const brake = t > 0 ? 1 - 0.026 / (1 + d2 / 400) : 1;
    for (let i = 0; i < 3; i++) { bv[i] = (bv[i] + bp[i] * k * dt) * brake; bp[i] += bv[i] * dt; }
    t += dt;
  }
  const tex = new THREE.DataTexture(data, SIM_W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { data, tex, path, normalB: new THREE.Vector3(ey[0], ey[1], ey[2]), axisB: new THREE.Vector3(ex[0], ex[1], ex[2]) };
}

/** Where the second heart is at key `e` of the encounter (Catmull-Rom through its path, as the shaders do it for the stars). */
function heartAt(out: THREE.Vector3, path: Float32Array, e: number): THREE.Vector3 {
  const c = Math.max(0, Math.min(ENC_END, e)), k = Math.min(ENC_END - 1, Math.floor(c)), f = c - k;
  const k0 = Math.max(0, k - 1) * 3, k1 = k * 3, k2 = k1 + 3, k3 = Math.min(ENC_END, k + 2) * 3;
  for (let o = 0; o < 3; o++) {
    const a = path[k0 + o], b = path[k1 + o], g = path[k2 + o], d = path[k3 + o];
    out.setComponent(o, b + 0.5 * f * (g - a + f * (2 * a - 5 * b + 4 * g - d + f * (3 * (b - g) + d - a))));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shaders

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

/** The waves the kicks send out from the middle: wave n left the heart on beat n and runs uWaveL units a beat. */
const WAVES = /* glsl */ `
uniform float uPulse, uWaveL, uWaveI;
uniform float uWv[16];
float wave(float r) {
  float e = uPulse - r / uWaveL;
  float n = floor(e + 0.5);
  if (n > uPulse) return 0.0;
  float d = (e - n) * uWaveL / (0.8 + 0.016 * r);
  return uWaveI * uWv[int(mod(n, 16.0))] * exp(-d * d);
}`;

/** Everything near the logo's place on the screen steps back a little, so the letters read against any galaxy. */
const SHADE = /* glsl */ `
uniform vec3 uCam, uLogoN, uLogoX, uLogoY;
uniform float uLogoHW, uShade;
float shadeAt(vec3 ray, float k) {
  float dn = dot(ray, uLogoN);
  if (abs(dn) < 1e-4) return 1.0;
  float t = -dot(uCam, uLogoN) / dn;
  if (t <= 0.0) return 1.0;
  vec3 q = uCam + ray * t;
  vec2 l = abs(vec2(dot(q, uLogoX), dot(q, uLogoY)) / uLogoHW) / vec2(1.16, 0.44);
  l *= l;
  return 1.0 - k * uShade * exp(-l.x * l.x * l.x - l.y * l.y);
}`;

/** The other heart's pull on our stars (places before the turn): the near edge leans over to it, and a stream of them crosses. */
const PULL = /* glsl */ `
uniform vec4 uTide; // the other heart: x, z, how hard it pulls, y
uniform float uBridge;
vec3 pulled(vec3 p, vec4 rnd) {
  vec2 to = uTide.xy - p.xz;
  float k = uTide.z * smoothstep(12.0, 45.0, length(p.xz)) / (1.0 + dot(to, to) * 0.0016);
  p += vec3(to.x, uTide.w - p.y, to.y) * k;
  if (uBridge > 0.001 && rnd.w < 0.18) {
    float q = fract(rnd.w * 91.7 + rnd.x * 3.1 + uTime * 0.035), bow = sin(q * PI);
    vec3 b = vec3(uTide.x, uTide.w, uTide.y);
    vec3 at = b * q + vec3(-b.z, 0.0, b.x) * 0.26 * bow + (vec3(rnd.x, rnd.y, fract(rnd.w * 517.0)) - 0.5) * (1.6 + 5.0 * bow);
    p = mix(p, at, smoothstep(rnd.w * 5.0, rnd.w * 5.0 + 0.35, uBridge));
  }
  return p;
}`;

/** Background: faint nebulae in the palette's deep colours, and the river of far stars too fine to see one by one. */
const SKY_FS = /* glsl */ `
uniform vec3 uNebA, uNebB, uRiverCol;
uniform float uNebI, uRiver;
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
  // the river: a band across the sky, split by dust
  float band = dot(d, normalize(vec3(0.35, 0.8, 0.48))) - 0.12 + 0.16 * (w - 0.5);
  float river = exp(-band * band * 16.0) * (0.35 + 1.1 * fine * n) * (1.0 - 0.75 * dark * exp(-band * band * 60.0));
  col += uRiverCol * river * uRiver;
  gl_FragColor = vec4(col * uNebI, 1.0);
}`;

/**
 * The disc: a stack of thin sheets through its thickness, each as sharp as the screen can show (a march through so
 * thin a body smears it along the ray), front to back: star clouds and knots on two arms, dust that dims what lies
 * behind it, a ring round the heart. The bulge is a sum of soft balls, integrated along the ray in closed form.
 */
const DISC_FS = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uArmCol, uCoreCol, uRingCol, uKnotCol, uDustCol, uBulgeCol, uFarArm;
uniform float uRotA, uFlow, uBreath, uArmLift, uDisc, uThick, uMerge, uBurn, uDim, uGrow;
uniform vec4 uTide; // the other heart in our plane (x, z, before the turn), how hard it pulls
varying vec3 vRay;
${WAVES}
${SHADE}
const float RG = 66.0;
const float BP = ${B_PITCH.toFixed(3)};
const float NA = ${N_ARM.toFixed(1)};
const int SHEETS = 12;
// error function (Abramowitz and Stegun 7.1.27, the short one)
float erfa(float x) { float a = abs(x), q = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108))); q *= q; return sign(x) * (1.0 - 1.0 / (q * q)); }
// a flattened soft ball of light round the heart, along the ray up to tl; what of it lies before tf counts little
float ball(vec3 ro, vec3 rd, float s, float tf) {
  vec3 q = vec3(1.0, 1.7, 1.0);
  vec3 o = ro * q, d = rd * q;
  float A = dot(d, d), Bq = dot(o, d), C = dot(o, o), k = sqrt(A / s), m = Bq / A;
  float all = sqrt(PI / A * s) * exp(-(C - Bq * m) / s);
  return all * (tf > 1e4 ? 0.5 * (1.0 + erfa(m * k)) : 0.06 * (1.0 + erfa((tf + m) * k)));
}
// the height our plane stands at (warped once merged, lifted by the waves), at a point of the pattern's frame
float plane(vec2 g, float r) { return uMerge * r * 0.075 * sin(atan(g.y, g.x) * 2.0 + r * 0.06) + wave(r) * 0.55; }
void main() {
  vec3 rd = normalize(vRay), ro = uCam;
  vec3 dx = dFdx(rd), dy = dFdy(rd);
  float ca = cos(uRotA), sa = sin(uRotA);
  mat2 turn = mat2(ca, -sa, sa, ca); // the pattern's own frame: it turns as one piece
  // The logo is solid: nothing behind it is drawn over it
  float tl = 1e5, dn = dot(rd, uLogoN);
  if (abs(dn) > 1e-4) {
    float q = -dot(ro, uLogoN) / dn;
    if (q > 0.0) { vec3 v = ro + rd * q; if (logo(vec2(dot(v, uLogoX), dot(v, uLogoY)) / uLogoHW).x > 0.5) tl = q; }
  }
  float bb = uBreath * uBreath;
  vec3 bulge = uBulgeCol * (ball(ro, rd, 7.0, tl) * 0.050 + ball(ro, rd, 40.0, tl) * 0.0125 + ball(ro, rd, 260.0, tl) * 0.0019) * bb * (1.0 + 0.8 * uBurn) * (1.0 - 0.55 * uMerge);
  float tb = -dot(ro, rd); // the heart's nearest point on this ray: the bulge shines through the dust before it
  float sy = rd.y < 0.0 ? -1.0 : 1.0, ry = sy * max(abs(rd.y), 1e-4);
  // where the ray meets the plane, warped and lifted: twice is enough
  float off = 0.0, r0 = 0.0, tm = 0.0;
  vec2 gm = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    tm = max((off - ro.y) / ry, 0.0);
    gm = turn * (ro + rd * tm).xz;
    r0 = min(length(gm), 90.0);
    off = plane(gm, r0);
  }
  // fine detail stands on the middle plane: every sheet with a shifted copy of its own would echo at a flat angle
  float flat_ = tm > 0.0 ? 0.92 : 0.0;
  float h = (0.30 + r0 * 0.0085) * uThick;
  float dl = 0.32 * h / max(abs(rd.y), 0.075); // the way through one sheet; edge-on it does not pile up for ever
  vec3 acc = vec3(0.0);
  float T = 1.0;
  bool lit = false;
  for (int i = 0; i < SHEETS; i++) {
    float k = (float(i) - 5.5) * 0.32 * sy;       // the nearest sheet first
    float t = (off + k * h - ro.y) / ry;
    if (t <= 0.0) continue;
    if (!lit && t > tb) { acc += T * bulge; lit = true; }
    if (t > tl || T < 0.01) break;
    vec3 p = ro + rd * t;
    vec2 g = turn * p.xz;
    float r = length(g);
    if (r > RG) continue;
    // the other galaxy draws our edge out toward it
    vec2 to = uTide.xy - g, pull = to * uTide.z * smoothstep(12.0, 45.0, r) / (1.0 + dot(to, to) * 0.0016);
    vec2 d = mix(g, gm, flat_) - pull;
    g -= pull;
    r = length(g);
    float th = atan(g.y, g.x), lr = log(r + 0.5);
    float s = th + BP * lr * (1.0 - 0.16 * uMerge);
    // how far apart two pixels fall on this sheet
    vec2 gx = turn * (t * (dx - rd * dx.y / ry)).xz, gy = turn * (t * (dy - rd * dy.y / ry)).xz;
    vec4 n1 = textureLod(uNoise, vec2(s / TAU * 2.0 + uFlow, lr * 0.9), log2(max(length(gx) * 560.0 / max(r, 1.0), 1.0)));
    // clouds and dust lie in the plane as they do in photographs: not combed along the arms, a little sheared by them
    vec2 shear = vec2(cos(s), sin(s)) * 0.10 * smoothstep(9.0, 28.0, r);
    vec4 n2 = textureGrad(uNoise, d * 0.030 + shear + vec2(0.37, 0.61) + k * 0.012, gx * 0.030, gy * 0.030);
    vec4 n3 = textureGrad(uNoise, d.yx * 0.093 + shear * 0.6 + vec2(0.11, 0.83) - k * 0.017, gx.yx * 0.093, gy.yx * 0.093);
    vec4 n4 = textureGrad(uNoise, d * 0.31 + n3.rg * 0.06 + k * 0.03, gx * 0.31, gy * 0.31);
    float ph = NA * s + (n1.r - 0.5) * 2.2 + (n2.r - 0.5) * 1.7 * (1.0 + uMerge);
    float cph = 0.5 + 0.5 * cos(ph);
    float arm = cph * cph * cph;
    float lane = pow(max(0.5 + 0.5 * cos(ph + 1.0), 0.0), 6.0);
    float env = smoothstep(4.0, 11.0, r) * exp(-r / ((21.0 - 3.5 * uMerge) * uGrow)) * smoothstep(RG * uGrow, (RG - 16.0) * uGrow, r);
    // what lies right under us is stars, not fog
    env *= mix(0.22, 1.0, smoothstep(9.0, 34.0, t));
    float vz = exp(-k * k), vzd = exp(-k * k * 3.0);
    float wv = wave(r), lift = 1.0 + wv * 2.6;
    // dust: a broken lane down the arms' inner edge, feathers off it, a web between
    float web = n2.g * 0.45 + n3.g * 0.4 + n4.g * 0.28;
    float fil = smoothstep(0.32, 0.86, web);
    float dust = vzd * smoothstep(4.5, 9.0, r) * smoothstep(RG, 34.0, r) * (lane * (0.35 + 2.6 * fil) + 1.25 * fil * fil * (0.3 + 0.7 * arm));
    // star light: the old disc, young clouds on the arms, glowing knots, all of it grained
    float clump = smoothstep(0.30, 0.95, n2.b * 0.55 + n3.b * 0.42 + n4.b * 0.16);
    float grain = 0.55 + 0.9 * n4.a * n4.b;
    vec3 armC = mix(uCoreCol, mix(uArmCol, uFarArm, smoothstep(24.0, 50.0, r) * 0.55), smoothstep(6.0, 22.0, r));
    float body = 0.012 + 0.03 * cph + 0.05 * wv + arm * (0.045 + 0.62 * clump * clump);
    vec3 j = armC * env * body * grain * uArmLift * lift * (1.0 + 0.7 * uBurn);
    float kn = smoothstep(0.62, 0.95, n3.a * 0.6 + n4.a * 0.45) * n2.b;
    j += uKnotCol * env * (arm + 0.2 * uMerge) * kn * (0.75 + 1.1 * uBurn) * lift;
    float rg = (r - 8.6) / 1.1;
    j += uRingCol * exp(-rg * rg) * (0.02 + 0.32 * n3.a * n4.b) * bb * 0.5 * lift;
    // the kick's wave: a narrow crest of light that runs out over arms and gaps alike
    j += mix(uRingCol, uArmCol, smoothstep(8.0, 30.0, r)) * wv * exp(-r / 42.0) * smoothstep(RG, RG - 16.0, r) * (0.004 + 0.05 * clump * (0.3 + arm) + 0.014 * grain * n3.b);
    // the dust itself, lit from the middle
    j += uDustCol * dust * exp(-r / 16.0) * 0.10 * uBreath;
    acc += T * j * vz * dl * uDisc * uDim * 2.4;
    T *= exp(-dust * 0.85 * min(dl, 2.2) * uDisc);
  }
  if (!lit) acc += T * bulge;
  acc = mix(acc, acc * uDisc, step(uDisc, 0.999)) * shadeAt(rd, 0.72 + 0.12 * uMerge);
  gl_FragColor = vec4(acc, T);
}`;

/** The way a star of the disc stands in the first cloud: k 0 the cloud, 1 its place in the spiral. The same in cloudAt(). */
const FORM = /* glsl */ `
vec3 inCloud(vec3 p, vec4 q, float k) {
  if (k >= 1.0) return p;
  float u = 1.0 - k;
  float a = q.x * 6.2832 + q.w * 9.0, z = q.y * 2.0 - 1.0;
  float rr = 0.25 + 0.75 * sqrt(q.z), s = sqrt(max(1.0 - z * z, 0.0));
  vec3 c = vec3(cos(a) * s * 27.0, z * 12.0, sin(a) * s * 24.0) * rr;
  // it falls in as it spins up: height first, then the turn
  float turn = u * u * (1.2 + 26.0 / (6.0 + length(p.xz)));
  vec3 m = vec3(mix(p.xz, c.xz, u * u), mix(p.y, c.y, u)).xzy;
  float ct = cos(turn), st = sin(turn);
  return vec3(ct * m.x + st * m.z, m.y, -st * m.x + ct * m.z);
}`;

/** Where star `id` of the encounter is at key `e` (Catmull-Rom between the keys). */
const SIM = /* glsl */ `
uniform highp sampler2D uSim;
uniform float uEncA, uEncB, uBVis;
uniform vec3 uBFar;
const int NSIM = ${SIM_N}, NSA = ${HEAD_B}, KEYS = ${SIM_KEYS}, SIMW = ${SIM_W};
vec4 simKey(int id, int k) { int j = clamp(k, 0, KEYS - 1) * NSIM + id; return texelFetch(uSim, ivec2(j % SIMW, j / SIMW), 0); }
vec4 simAt(int id) {
  float e = clamp(id >= NSA ? uEncB : uEncA, 0.0, float(KEYS - 1));
  int k = min(int(e), KEYS - 2);
  float f = e - float(k);
  vec4 a = simKey(id, k - 1), b = simKey(id, k), c = simKey(id, k + 1), d = simKey(id, k + 2);
  vec4 r = b + 0.5 * f * (c - a + f * (2.0 * a - 5.0 * b + 4.0 * c - d + f * (3.0 * (b - c) + d - a)));
  if (id >= NSA) r.xyz += uBFar;
  return r;
}`;

/**
 * Stars as soft points. aRand: x colour, y twinkle phase and when it is born, z magnitude, w a spare throw.
 * FLOWN: `position` is a small offset from star aId of the encounter; else it is the star's own place.
 */
const STAR_VS = /* glsl */ `
uniform float uRotA, uPx, uTw, uLift, uForm, uBorn, uSpread, uBurn, uTails, uGrow;
uniform vec3 uStarA, uStarB, uStarC, uStarD;
attribute vec4 aRand;
varying vec3 vCol;
${WAVES}
${FORM}
${SHADE}
#ifdef FLOWN
attribute float aId;
${SIM}
${PULL}
#endif
void main() {
  vec3 p = position;
  float on = 1.0, young = 0.0, other = 0.0;
#ifdef FLOWN
  int id = int(aId + 0.5);
  vec4 s = simAt(id);
  p = s.xyz + position * uSpread;
  young = s.w * uBurn;
  if (id >= NSA) { on = uBVis; other = 1.0; } else { on = smoothstep(66.0 * uGrow, 50.0 * uGrow, length(p.xz) * (1.0 - uTails)); p = pulled(p, aRand); }
#endif
#ifdef FAR
  // the far sky goes with the traveller
  vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
#else
  if (other < 0.5) { p = inCloud(p, aRand, uForm); on *= smoothstep(aRand.y - 0.02, aRand.y + 0.02, uBorn); }
  float r = length(p.xz);
  float w = wave(r) * exp(-p.y * p.y * 0.02);
  p.y += w * 1.1;
  float c = cos(uRotA), n = sin(uRotA);
  p.xz = vec2(c * p.x - n * p.z, n * p.x + c * p.z);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  on *= 1.0 + 2.6 * w + uTails * smoothstep(34.0, 62.0, r) * 1.3; // the streams stand out against the dark
#endif
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.5);
  float m = aRand.z;
  float raw = uPx * (0.3 + 2.6 * m * m * m) * 30.0 / dist;
#ifdef FLOWN
  raw *= 1.0 + 1.9 * uTails; // the giant is seen from farther off
#endif
#ifdef FAR
  raw = uPx * (0.95 + 3.2 * m * m * m);
#endif
  float sz = clamp(raw, 1.6 * uPx, 9.0 * uPx);
  gl_PointSize = on > 0.001 ? sz : 0.0;
  if (on <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float e = min(raw / sz, 1.5);
  float tw = 1.0 + uTw * (0.6 * sin(uTime * (2.0 + aRand.y * 5.0) + aRand.y * 40.0));
  // colour temperature: hot blue-white, white, warm; the other galaxy's stars lean to its own colour
  vec3 col = aRand.x < 0.33 ? mix(uStarB, vec3(1.0), aRand.x * 2.0) : aRand.x < 0.75 ? mix(vec3(1.0), uStarA, (aRand.x - 0.33) * 1.6) : mix(uStarA, uStarC, (aRand.x - 0.75) * 2.0);
  col = mix(col, mix(uStarD, vec3(1.0), aRand.x * 0.45), other * 0.8);
  col = mix(col, mix(uStarB, vec3(1.0), 0.45) * 1.7, young * 0.7);
  // a star right at the lens fades: it would be a disc
  vCol = col * e * e * tw * (0.55 + 0.9 * m) * uLift * on * smoothstep(0.6, 3.0, dist);
#ifdef FAR
  vCol *= shadeAt(p, 0.8);
#else
  vCol *= shadeAt(p - cameraPosition, 0.85);
#endif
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

/**
 * Bright stars with diffraction spikes (screen-aligned, like a real lens). aOrd: which one of the first cloud's stars
 * it is (they light up in this order), or -1; aPop: the beat of eight on which it pops up after a drop, or -1.
 */
const SPIKE_VS = /* glsl */ `
uniform float uRotA, uPx, uTw, uForm, uLit, uLitFrom, uLitAge, uPops, uPopBeat, uSpikes, uKickNow, uCloud;
uniform vec3 uStarA, uStarB, uStarD;
attribute vec4 aRand;
attribute float aId, aOrd, aPop;
varying vec3 vCol;
varying float vRot, vSoft;
${WAVES}
${FORM}
${SIM}
${PULL}
${SHADE}
void main() {
  vec3 p = position;
  float on = uSpikes, big = 1.0;
  vSoft = 0.0;
  if (aId >= 0.0) {
    int id = int(aId + 0.5);
    p = simAt(id).xyz + position;
    if (id < NSA) p = inCloud(pulled(p, vec4(1.0)), aRand, uForm);
    float w = wave(length(p.xz));
    p.y += w * 0.9;
    on *= 1.0 + 1.2 * w;
    if (aOrd >= 0.0) {
      // lit in turn: the newest flare as they catch
      float lit = step(aOrd, uLitFrom - 0.5), fresh = step(aOrd, uLit - 0.5) - lit;
      float flare = exp(-uLitAge * 1.4);
      on *= lit + fresh * smoothstep(0.0, 0.12, uLitAge) * (1.0 + 3.0 * flare);
      big = mix(1.0, aOrd < 7.5 ? 0.62 + 0.14 * uKickNow + (aOrd < 0.5 ? 0.35 : 0.0) : 0.42, uCloud) + fresh * 1.1 * flare;
      vSoft = -0.55 * uCloud;
    }
    float c = cos(uRotA), n = sin(uRotA);
    p.xz = vec2(c * p.x - n * p.z, n * p.x + c * p.z);
  } else p += cameraPosition;
  if (aPop >= 0.0) {
    float age = mod(uPopBeat - aPop, 8.0);
    float e = exp(-age * 0.95) * smoothstep(0.0, 0.05, age) * smoothstep(7.9, 7.0, age);
    on = uPops * e * 1.5;
    big = 0.7 + 0.9 * exp(-age * 3.0);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = on > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  float dist = max(-mv.z, 1.0);
  float b = (0.5 + aRand.z) * clamp(60.0 / dist, 0.02, 1.6);
  gl_PointSize = min(uPx * (26.0 + 70.0 * aRand.z) * clamp(b, 0.06, 1.3) * big, 240.0);
  float tw = 1.0 + uTw * 0.8 * sin(uTime * (1.3 + aRand.y * 3.0) + aRand.y * 50.0);
  vec3 col = mix(mix(uStarB, vec3(1.0), 0.55), mix(uStarA, vec3(1.0), 0.4), aRand.x);
  if (aPop >= 0.0) col = mix(uStarD, vec3(1.0), 0.45 + 0.4 * aRand.x);
  // the first ones in the dust are hard white points
  if (aOrd >= 0.0) col = mix(col, vec3(1.25), uCloud * (aOrd < 0.5 ? 0.95 : 0.4)) * mix(1.0, aOrd < 7.5 ? 1.7 : 0.8, uCloud);
  vCol = col * b * tw * on * smoothstep(1.5, 6.0, dist) * shadeAt(p - cameraPosition, 0.9);
  vRot = 0.12;
}`;

const SPIKE_FS = /* glsl */ `
varying vec3 vCol;
varying float vRot, vSoft;
void main() {
  vec2 d = (gl_PointCoord - 0.5) * 2.0;
  float c = cos(vRot), s = sin(vRot);
  d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 90.0) * 2.5 + exp(-r2 * 14.0) * (0.25 + 0.3 * vSoft);
  float sx = exp(-abs(d.y) * 160.0) * pow(max(0.0, 1.0 - abs(d.x)), 3.0);
  float sy = exp(-abs(d.x) * 160.0) * pow(max(0.0, 1.0 - abs(d.y)), 3.0);
  float fade = 1.0 - r2;
  gl_FragColor = vec4(vCol * (core + (sx + sy) * 0.9) * fade, 1.0);
}`;

/** Our galaxy's heart seen from very far: the one light that never gets lost among the others, and beats. */
const BEACON_VS = /* glsl */ `
uniform float uBeacon, uPx, uKickNow;
uniform vec3 uCoreCol;
varying vec3 vCol;
varying float vRot, vSoft;
void main() {
  gl_Position = uBeacon > 0.002 ? projectionMatrix * viewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = uPx * (120.0 + 90.0 * uKickNow);
  vCol = uCoreCol * uBeacon * (0.75 + 1.0 * uKickNow);
  vRot = 0.12;
  vSoft = 0.3;
}`;

/** World-sized soft sprites: star-forming knots, gas, globular clusters, far galaxies, dust motes. */
const BLOB_VS = /* glsl */ `
uniform float uRotA, uProj, uSpin, uGain, uNearFade, uForm, uMaxPx;
uniform vec3 uBlobA, uBlobB, uBlobC;
attribute vec4 aRand;   // x colour mix, y ellipticity/orientation, z size, w brightness
attribute float aKind;  // 0 soft blob, 1 galaxy smudge
varying vec3 vCol;
varying vec3 vShape;
${WAVES}
${FORM}
${SHADE}
#ifdef FLOWN
attribute float aId;
${SIM}
${PULL}
#endif
void main() {
  vec3 p = position;
  float on = 1.0, w = 0.0;
  vec3 tint = mix(uBlobA, uBlobB, aRand.x);
#ifdef FLOWN
  int id = int(aId + 0.5);
  p = simAt(id).xyz + position;
  if (id >= NSA) { on = uBVis; tint = uBlobC; }
  else p = inCloud(pulled(p, vec4(aRand.xyz, fract(aRand.w * 7.31))), aRand, uForm);
  w = wave(length(p.xz));
  p.y += w * 0.9;
#endif
  float a = uRotA * uSpin;
  float c = cos(a), s = sin(a);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  if (uSpin == 0.0) p += cameraPosition; // the far sky goes with the traveller
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = on > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  float dist = max(-mv.z, 0.2);
  float px = aRand.z * uProj / dist;
  gl_PointSize = clamp(px, 1.5, uMaxPx);
  float near = uNearFade > 0.0 ? smoothstep(0.5, uNearFade, dist) : 1.0;
  vCol = tint * aRand.w * uGain * near * on * (1.0 + 1.8 * w) * min(1.0, px / 1.5) * min(1.0, px / 1.5) * min(1.0, 0.25 * uMaxPx / max(px, 1.0));
  if (uSpin > 0.0) vCol *= shadeAt(p - cameraPosition, 0.8);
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

/** The second galaxy's own disc: its arms, dust and heart on its plane (its stars are the encounter's). */
const OTHER_VS = /* glsl */ `
varying vec2 vP;
varying vec3 vAt;
void main() { vP = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const OTHER_FS = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uOthArm, uOthCore, uOthKnot;
uniform float uOthI, uOthTurn, uOthTear, uBreath;
varying vec2 vP;
varying vec3 vAt;
${SHADE}
void main() {
  float r = length(vP) * 40.0;
  if (r >= 40.0) discard;
  float c = cos(uOthTurn), n = sin(uOthTurn);
  vec2 g = vec2(c * vP.x + n * vP.y, -n * vP.x + c * vP.y) * 40.0;
  // torn: its far side drags behind
  g += vec2(n, c) * uOthTear * smoothstep(8.0, 40.0, r) * 9.0;
  r = length(g);
  float lr = log(r + 0.5), s = atan(g.y, g.x) + 2.7 * lr;
  vec4 n1 = texture2D(uNoise, g * 0.021 + vec2(0.2, 0.7));
  vec4 n2 = texture2D(uNoise, g.yx * 0.064 + vec2(0.6, 0.1)), n3 = texture2D(uNoise, g * 0.21 + n2.rg * 0.05);
  float ph = 2.0 * s + (n1.r - 0.5) * 3.4;
  float cp = 0.5 + 0.5 * cos(ph);
  float arm = cp * cp * cp;
  float lane = pow(max(0.5 + 0.5 * cos(ph + 1.05), 0.0), 5.0);
  float env = smoothstep(2.5, 8.0, r) * exp(-r / 14.0) * smoothstep(40.0, 26.0, r);
  float dust = exp(-(lane * (0.5 + 4.0 * n2.g * n1.g) + 1.6 * n1.g * n2.g * n2.g) * 1.7);
  float torn = mix(1.0, smoothstep(0.35, 0.7, n1.b + 0.35 * n2.b), clamp(uOthTear, 0.0, 1.0));
  vec3 col = mix(uOthCore, uOthArm, smoothstep(4.0, 15.0, r)) * env * (0.16 + 0.2 * cp + arm * (0.35 + 2.7 * smoothstep(0.25, 0.95, n1.b * 0.5 + n2.b * 0.4 + n3.b * 0.25))) * (0.7 + 0.6 * n3.a) * dust * torn;
  col += uOthKnot * env * arm * pow(n2.a, 4.0) * n1.b * 9.0 * torn;
  col += uOthCore * (exp(-r * r / 5.0) * 1.7 + exp(-r * r / 34.0) * 0.55 + exp(-r / 7.0) * 0.16) * uBreath * mix(0.7, 1.0, dust);
  gl_FragColor = vec4(col * uOthI * shadeAt(vAt - uCam, 0.85), 1.0);
}`;

/**
 * The tails: each galaxy's sheet of dust as the encounter has drawn it out. A sheet is as bright as it is dense, so where
 * the pull folds it over it shines and where it is stretched it thins; its threads are stretched with it.
 */
const VEIL_VS = /* glsl */ `
attribute vec4 aNear;  // the four neighbours in the sheet: round +, round -, out +, out -
attribute vec4 aSheet; // its light at rest, how far round (0..1), its distance out, 1 at the sheet's edges
attribute float aId;
uniform float uRotA;
uniform vec3 uArmCol, uFarArm, uStarD;
varying vec3 vCol, vAt;
varying vec2 vM;
${SIM}
${PULL}
${SHADE}
vec3 at(float id) { int i = int(id + 0.5); vec3 p = simAt(i).xyz; return i < NSA ? pulled(p, vec4(1.0)) : p; }
void main() {
  int id = int(aId + 0.5);
  vec3 p = at(aId);
  vec3 u = (at(aNear.x) - at(aNear.y)) * 0.5, v = (at(aNear.z) - at(aNear.w)) * 0.5;
  float dens = aSheet.x / max(length(cross(u, v)), 1e-3);
  float other = id >= NSA ? 1.0 : 0.0, e = mix(uEncA, uEncB, other);
  float on = smoothstep(${(ENC_HIT - 1).toFixed(1)}, ${(ENC_HIT + 3).toFixed(1)}, e) * mix(1.0, uBVis, other) * (1.0 - aSheet.w);
  // torn apart, not a sheet any more
  on *= smoothstep(0.004, 0.02, dens) * smoothstep(22.0, 8.0, max(length(u), length(v))) * smoothstep(16.0, 42.0, length(p));
  float c = cos(uRotA), n = sin(uRotA);
  p.xz = vec2(c * p.x - n * p.z, n * p.x + c * p.z);
  vAt = p;
  vM = vec2(aSheet.y, aSheet.z);
  vCol = mix(mix(uArmCol, uFarArm, 0.35), uStarD * 0.75, other) * min(dens, 1.6) * on * shadeAt(p - cameraPosition, 0.8);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const VEIL_FS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uVeil;
varying vec3 vCol, vAt;
varying vec2 vM;
void main() {
  vec3 N = cross(dFdx(vAt), dFdy(vAt)), V = cameraPosition - vAt;
  float l = length(N), far = length(V);
  float face = l > 1e-9 ? abs(dot(N / l, V / max(far, 1e-3))) : 1.0;
  float a = texture2D(uNoise, vec2(vM.x * 5.0, vM.y * 0.055)).g, b = texture2D(uNoise, vec2(vM.x * 11.0 + 0.3, vM.y * 0.16 + 0.6)).g;
  float thread = a * 0.6 + b * 0.55;
  thread = 0.16 + 1.9 * thread * thread * thread;
  // seen along the sheet there is more of it in the way
  gl_FragColor = vec4(vCol * thread * uVeil * min(1.0 / max(face, 0.42), 2.4) * smoothstep(2.0, 20.0, far), 1.0);
}`;

/** The first cloud: cold dust, dark until the stars inside it catch. Marched, lit by up to eight of them. */
const CLOUD_FS = /* glsl */ `
uniform highp sampler3D uVol;
uniform vec3 uCam, uCloudCold, uCloudWarm, uCloudEdge;
uniform float uCloud, uCloudGlow, uSwirl, uFlat, uRotA;
uniform vec4 uLamp[8]; // where a star stands, how bright it is
uniform vec3 uLampCol[8];
varying vec3 vRay;
const vec3 RAD = vec3(47.0, 27.0, 40.0);
float grainAt(vec3 p, out vec4 a) {
  // it turns as it flattens, the middle ahead of the rim
  float an = uSwirl * 9.0 / (4.0 + length(p.xz)) - uRotA;
  float c = cos(an), s = sin(an);
  vec3 q = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  vec3 e = q / RAD;
  float edge = 1.0 - dot(e, e);
  if (edge <= 0.0) { a = vec4(0.0); return 0.0; }
  vec3 u = q * 0.0165 + vec3(0.1, 0.4, uTime * 0.0012);
  a = textureLod(uVol, u, 0.0);
  vec4 b = textureLod(uVol, u * 2.7 + a.rgb * 0.22 + vec3(0.0, uTime * 0.002, 0.0), 0.0);
  float d = a.r * 0.62 + b.g * 0.3 + (b.b - 0.5) * 0.24;
  a.g = b.b; a.a = b.a;
  return smoothstep(0.51, 0.66, d + 0.13 * edge - 0.05) * smoothstep(0.0, 0.3, edge);
}
void main() {
  vec3 rd = normalize(vRay), ro = uCam;
  vec3 R = vec3(RAD.x, RAD.y * uFlat, RAD.z);
  vec3 o = ro / R, d = rd / R;
  float A = dot(d, d), B = dot(o, d), C = dot(o, o) - 1.0, D = B * B - A * C;
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (D <= 0.0) return;
  float sq = sqrt(D), t0 = max((-B - sq) / A, 0.0), t1 = (-B + sq) / A;
  if (t1 <= t0) return;
  t0 = max(t0, 3.0);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = t0 + 1.1 * jit, T = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 84; i++) {
    if (T < 0.02 || t > t1) break;
    vec3 p = ro + rd * t;
    p.y /= uFlat;
    vec4 a, z;
    float den = grainAt(p, a) * smoothstep(3.0, 20.0, t); // no wall of dust right before the eyes
    float dt = (den > 0.002 ? 0.85 + 0.012 * t : 1.9) * (1.9 - 0.9 * min(uCloud * 1.6, 1.0)); // short steps in the dust, long ones between
    if (den > 0.002) {
      // the lit side of a billow: thinner dust a little way up means light from outside reaches it
      float up = den > 0.05 ? grainAt(p + vec3(1.6, 2.6, 0.8), z) : 0.0;
      float face = clamp(den - up, 0.0, 1.0);
      vec3 L = uCloudCold * (0.16 + 2.4 * face) + uCloudEdge * pow(clamp(1.0 - den, 0.0, 1.0), 2.0) * 0.5;
      // all of it glows in the end, from whichever side it is seen: also where the dust is thin or turned away
      L += uCloudWarm * uCloudGlow * (0.85 + 1.2 * face + 0.8 * a.g * a.g) * exp(-dot(p, p) * 0.0004);
      float most = 0.0; int who = -1;
      vec3 lead = vec3(0.0);
      for (int k = 0; k < 8; k++) {
        float I = uLamp[k].w;
        if (I <= 0.0) continue;
        vec3 v = uLamp[k].xyz - p;
        float d2 = dot(v, v), q = I * exp(-sqrt(d2) * 0.055) / (1.0 + d2 * 0.42);
        if (q > most) { L += lead; most = q; who = k; lead = uLampCol[k] * q; } else L += uLampCol[k] * q;
      }
      // the star that lights this place most: the billows on the way to it throw their shadows here
      if (who >= 0 && most > 0.012) {
        vec3 v = uLamp[who].xyz - p;
        float l = max(length(v), 1e-3), st = min(l * 0.5, 2.6);
        float inWay = grainAt(p + v / l * st, z) + grainAt(p + v / l * min(l * 0.8, 6.0), z);
        L += lead * exp(-inWay * 1.35);
      } else L += lead;
      float dust = den * uCloud;
      // dark lanes: threads of thick dust that stand black against the light behind them
      float lane = smoothstep(0.42, 0.78, a.g) * smoothstep(0.30, 0.55, a.b + 0.25 * a.a);
      L *= 1.0 - 0.8 * lane;
      float sig = dust * (0.12 + 0.2 * a.g + 1.1 * lane);
      acc += T * L * dust * dt * (0.55 + 0.9 * a.g);
      T *= exp(-sig * dt);
    }
    t += dt;
  }
  gl_FragColor = vec4(acc, T);
}`;

/** The moon: a ball with real relief, marched. Two lights (our galaxy's heart, the one that rises), each with its shadows. */
const MOON_FS = /* glsl */ `
uniform sampler2D uMoonTex, uGround, uNoise; // its heights; its slopes (their root, of 1.2) and how light the ground is
uniform vec3 uCam, uMoonC, uMoonU, uMoonE, uMoonN, uSunA, uSunB, uSunACol, uSunBCol, uSkyCol, uCrackCol;
uniform float uPixAng, uCrack;
uniform vec2 uMoonAt;
uniform mat4 uViewProj;
varying vec3 vRay;
const float R = ${MOON_R.toFixed(1)}, HM = ${MOON_H.toFixed(2)}, TL = ${MOON_TILE.toFixed(1)};
vec2 ground(vec3 n) {
  float c = dot(n, uMoonU);
  vec2 g = vec2(dot(n, uMoonE), dot(n, uMoonN));
  float s = length(g);
  return g * (atan(s, c) / max(s, 1e-5)) * R + uMoonAt;
}
// how much of a light at slope tn along dir (in the ground's plane) gets past the ground in between
float shadow(vec2 at, float h0, vec2 dir, float tn, float lod) {
  float s = 0.02, lit = 1.0;
  for (int i = 0; i < 15; i++) {
    float h = textureLod(uMoonTex, (at + dir * s) / TL, lod).r;
    float line = h0 + 0.004 + s * tn + s * s * 0.5 / R;
    lit = min(lit, 0.5 + (line - h) / (0.012 + s * 0.05));
    if (lit <= 0.0 || line > HM) break;
    s *= 1.36;
  }
  return smoothstep(0.0, 1.0, lit);
}
vec3 land(vec2 at, float lod) {
  vec3 m = textureLod(uGround, at, lod).rgb;
  vec2 s = m.xy * 2.0 - 1.0;
  return vec3(s * abs(s) * 1.2, m.z);
}
void main() {
  vec3 rd = normalize(vRay), ro = uCam - uMoonC;
  float b = dot(ro, rd), cc = dot(ro, ro);
  float ro2 = R + HM, D = b * b - cc + ro2 * ro2;
  if (D <= 0.0 || (b > 0.0 && cc > ro2 * ro2)) discard;
  float sq = sqrt(D), t = max(-b - sq, 0.0), t1 = -b + sq;
  float Di = b * b - cc + (R - HM) * (R - HM);
  if (Di > 0.0) t1 = min(t1, -b - sqrt(Di));
  float texel = 2048.0 / TL, near = 1.0, tn = t;
  float h = 1.0;
  bool hit = false;
  vec3 p; vec2 at;
  for (int i = 0; i < 110; i++) {
    p = ro + rd * t;
    float l = length(p);
    at = ground(p / l);
    float lod = log2(max(t * uPixAng * texel, 1.0));
    h = l - R - textureLod(uMoonTex, at / TL, lod).r;
    float px = t * uPixAng;
    if (h < px * 0.35) { hit = true; break; }
    float n = h / px;
    if (n < near || i == 0) { near = n; tn = t; }
    t += clamp(h * 0.7, px * 0.6, 0.06 + 0.1 * t);
    if (t > t1) break;
  }
  float cover = 1.0;
  if (!hit) {
    if (near > 1.3) discard;
    cover = 1.0 - smoothstep(0.35, 1.3, near); // the horizon's edge, a pixel soft
    t = tn;
    p = ro + rd * t;
    at = ground(normalize(p));
  }
  vec3 n = normalize(p);
  float px = t * uPixAng, lod = log2(max(px * texel, 1.0));
  float h0 = textureLod(uMoonTex, at / TL, lod).r, fine = 2.0 * texel;
  vec3 g = land(at / TL, log2(max(px * fine * 0.7, 1.0)));
  // the same ground again, small: grit where the big tile has run out of detail
  vec3 f1 = land(at.yx * 6.625 / 9.0 + 0.31, log2(max(px * fine * 13.25, 1.0)));
  vec3 f2 = land(at * 31.0 / 9.0 + 0.77, log2(max(px * fine * 62.0, 1.0)));
  vec2 slope = g.xy + f1.yx * 0.46 + f2.xy * 0.26;
  vec3 Et = uMoonE - n * dot(uMoonE, n);
  Et /= max(length(Et), 1e-4);
  vec3 Nt = cross(Et, n);
  Nt *= sign(dot(Nt, uMoonN));
  vec3 N = normalize(n - Et * slope.x - Nt * slope.y);
  vec3 V = -rd;
  float mv = max(dot(N, V), 0.0);
  float alb = clamp(g.z * 1.15 - 0.12 + (f1.z - 0.5) * 0.4 + (f2.z - 0.5) * 0.2, 0.08, 1.2);
  vec3 col = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    vec3 L = k == 0 ? uSunA : uSunB, lc = k == 0 ? uSunACol : uSunBCol;
    if (lc.r + lc.g + lc.b < 0.002) continue;
    float up = dot(L, n);
    vec2 dir = vec2(dot(L, Et), dot(L, Nt));
    float dl = max(length(dir), 1e-4);
    float ml = max(dot(N, L), 0.0);
    if (ml <= 0.0 || up < -0.1) continue;
    // dust scatters back and forward: brighter against the light at a flat angle, as real regolith is not a painted ball
    float ls = ml / (ml + mv + 0.12);
    float fwd = pow(clamp(dot(rd, L), 0.0, 1.0), 6.0);
    col += lc * alb * (ls * 1.25 + ml * 0.25) * (1.0 + 1.6 * fwd) * shadow(at, h0, dir / dl, up / dl, lod);
  }
  // what the sky and the lit ground around throw into the shadows: enough to read the hollows by
  vec3 back = normalize(uMoonU * 0.8 - uSunA);
  col += uSkyCol * alb * (0.15 + 0.42 * max(dot(N, uMoonU), 0.0) + 0.75 * pow(max(dot(N, back), 0.0), 2.0)) * (0.45 + 0.55 * smoothstep(-0.12, 0.05, h0));
  // cracks the collision left: light from below, along the ridges of the noise
  if (uCrack > 0.001) {
    vec2 w = at * (4.0 / 72.0) + f1.xy * 0.0009;
    float a1 = abs(textureLod(uNoise, w, lod - 2.0).r - 0.52), a2 = abs(textureLod(uNoise, w.yx * 2.0 + 0.4, lod - 1.0).r - 0.5);
    float wide = textureLod(uNoise, at * (2.0 / 72.0) + 0.7, 3.0).b;
    float vein = max(smoothstep(0.0095, 0.0, a1), 0.75 * smoothstep(0.012, 0.0, a2) * smoothstep(0.35, 0.6, wide));
    float halo = max(smoothstep(0.06, 0.0, a1), 0.6 * smoothstep(0.055, 0.0, a2) * smoothstep(0.35, 0.6, wide));
    col *= 1.0 - 0.7 * vein * uCrack;
    col += uCrackCol * (vein * 1.5 + halo * halo * 0.22) * uCrack;
  }
  vec4 clip = uViewProj * vec4(uCam + rd * t, 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(col, cover);
}`;

/** A thing's own light and bumps: a normal that is never a division by nothing, and a bump map laid on without tangents. */
const SOLID = /* glsl */ `
vec3 unit(vec3 v) { return v / max(length(v), 1e-5); }
vec3 bumped(vec3 N, vec3 P, vec2 uv, vec2 b) {
  vec3 px = dFdx(P), py = dFdy(P);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(py, N), c = cross(N, px), T = a * ux.x + c * uy.x, B = a * ux.y + c * uy.y;
  float m = max(dot(T, T), dot(B, B));
  if (m < 1e-20) return N;
  return unit(N + (T * b.x + B * b.y) / sqrt(m));
}`;
/** Rocks the two galaxies' pull lifts off the moon in the build: scanned ones (live/galaxy/), no two turned and squeezed alike. */
const ROCK_VS = /* glsl */ `
attribute vec3 aFrom;  // on the ground round the traveller: along E, along N, when it lets go (0..1)
attribute vec4 aRock;  // size, spin, two throws
uniform vec3 uMoonC, uMoonU, uMoonE, uMoonN;
uniform float uRise, uRockT;
varying vec3 vN, vW;
varying vec2 vAt;
void main() {
  float up = max(uRise - aFrom.z, 0.0);
  float h = up * up * (14.0 + 22.0 * aRock.z) + up * 0.8;
  vec3 n = normalize(uMoonU + (uMoonE * aFrom.x + uMoonN * aFrom.y) / ${MOON_R.toFixed(1)});
  float a = uRockT * (0.25 + aRock.y) / (1.0 + 3.0 * aRock.x) + aRock.w * 6.283, b = uRockT * (0.18 + aRock.z * 0.6) / (1.0 + 3.0 * aRock.x) + aRock.y * 6.283;
  mat3 m = mat3(cos(a), sin(a), 0.0, -sin(a), cos(a), 0.0, 0.0, 0.0, 1.0) * mat3(cos(b), 0.0, -sin(b), 0.0, 1.0, 0.0, sin(b), 0.0, cos(b));
  vec3 sq = vec3(0.85 + 0.3 * aRock.y, 0.85 + 0.3 * aRock.z, 0.85 + 0.3 * aRock.w);
  vN = m * (normal / sq);
  vAt = uv;
  vec3 c = uMoonC + n * (${MOON_R.toFixed(1)} - 0.12 + h) + (uMoonE * (aRock.w - 0.5) + uMoonN * (aRock.y - 0.5)) * h * 0.5;
  // one that would fly into the lens is gone before it gets there
  vW = c + m * (position * sq * aRock.x) * smoothstep(0.0, 0.04, up) * smoothstep(1.3, 3.4, distance(c, cameraPosition));
  gl_Position = up > 0.0 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const ROCK_FS = /* glsl */ `
uniform sampler2D uRockTex; // its bumps, and in blue how light the stone is
uniform vec3 uSunA, uSunB, uSunACol, uSunBCol, uSkyCol, uMoonU;
varying vec3 vN, vW;
varying vec2 vAt;
${SOLID}
void main() {
  vec3 t = texture2D(uRockTex, vAt).rgb, V = unit(cameraPosition - vW);
  vec3 N = bumped(unit(vN), vW, vAt, vec2(t.x - 0.5, 0.5 - t.y) * 2.4);
  float rim = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.0), ground = max(-dot(N, uMoonU), 0.0);
  // the hearts' light, brought round a little so that each has one lit side and one dark; the lit ground's from below
  vec3 La = unit(uSunA + V * 0.6), Lb = unit(uSunB + V * 0.45);
  vec3 col = uSunACol * (max(dot(N, La), 0.0) * 1.9 + rim * 0.25 + ground * 0.16) + uSunBCol * (max(dot(N, Lb), 0.0) * 1.5 + rim * 0.25) + uSkyCol * 1.3;
  float stone = t.z * t.z;
  gl_FragColor = vec4(col * (0.10 + 1.35 * stone), 1.0);
}`;

/** Voyager, as NASA has built it for the screen, with the record of gold on its side. Its place and turn: its matrix (update). */
const PROBE_VS = /* glsl */ `
varying vec3 vN, vW, vO;
varying vec2 vAt;
void main() {
  vO = position; vAt = uv;
  vN = mat3(modelMatrix) * normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const PROBE_FS = /* glsl */ `
uniform sampler2D uProbeTex;
uniform vec3 uSunA, uSunB, uSunACol, uSunBCol, uSkyCol, uEnvBand, uMoonU;
uniform vec3 uProbeSun; // where our galaxy's heart stands from it, in its own frame
uniform vec2 uRecord;   // the record: how far it has turned, and the beat on it
varying vec3 vN, vW, vO;
varying vec2 vAt;
${SOLID}
void main() {
  vec3 V = unit(cameraPosition - vW), N = unit(vN);
  if (dot(N, V) < 0.0) N = -N;
  vec3 base = texture2D(uProbeTex, vAt).rgb;
  // what is yellow and not pale on it is metal: the foils, the brass, the record
  float metal = smoothstep(0.35, 0.7, 1.0 - base.b / max(base.r, 0.02)) * smoothstep(0.02, 0.12, base.r);
  vec3 La = unit(uSunA + V * 0.45 + uMoonU * 0.25), Lb = unit(uSunB + V * 0.35), R = reflect(-V, N);
  // the dish throws its shadow on what hangs behind it
  float t = (1.25 - vO.z) / max(uProbeSun.z, 1e-3);
  vec2 hit = vO.xy + uProbeSun.xy * t;
  float shade = uProbeSun.z > 0.02 && vO.z < 0.95 ? smoothstep(1.7, 2.0, length(hit)) : 1.0;
  float a = max(dot(N, La), 0.0) * mix(0.25, 1.0, shade), b = max(dot(N, Lb), 0.0);
  vec3 lit = uSunACol * (a * 2.1 + 0.42 * max(0.25 - 0.75 * dot(N, uMoonU), 0.0)) + uSunBCol * b * 1.3 + uSkyCol * 1.8;
  // what its skin mirrors: the heart's glare, the galaxy's bright plane, the lit ground under us
  float e = dot(R, uMoonU), glare = pow(max(dot(R, La), 0.0), mix(24.0, 60.0, metal));
  vec3 env = uSunACol * (glare * 2.6 * shade + 0.45 * smoothstep(0.05, -0.4, e)) + uSunBCol * pow(max(dot(R, Lb), 0.0), 30.0) * 1.8 + uEnvBand * exp(-e * e * 14.0) * 0.55;
  float fres = 0.04 + 0.5 * pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0);
  vec3 col = base * lit * (1.0 - 0.75 * metal) + env * mix(vec3(fres), base * 1.6, metal);
  col += uSunACol * pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.0) * 0.22; // the galaxy behind it draws its edges
  // the record of gold: its grooves catch the light in two fans that turn with the music, brighter on every beat
  vec2 g = (vAt - vec2(${(74 / 1280).toFixed(5)}, ${(177.5 / 1280).toFixed(5)})) * ${(1280 / 71).toFixed(3)};
  float r = length(g);
  if (r < 1.0 && base.r > 0.1) {
    float w = atan(g.y, g.x) - uRecord.x, fan = pow(abs(cos(w)), 26.0) + 0.6 * pow(abs(cos(w + 1.1)), 60.0);
    col += vec3(1.0, 0.72, 0.28) * (uSunACol + 0.15) * fan * smoothstep(0.08, 0.3, r) * (0.7 + 2.6 * uRecord.y) * (0.5 + 0.5 * base.r);
  }
  gl_FragColor = vec4(col, 1.0);
}`;
/** The spark the record throws at us while it faces us, on the beat. */
const SPARK_VS = /* glsl */ `
uniform vec3 uSparkAt;
uniform float uSparkR;
varying vec2 vQ;
void main() {
  vec4 c = projectionMatrix * viewMatrix * vec4(uSparkAt, 1.0);
  vQ = position.xy;
  gl_Position = c + vec4(position.xy * uSparkR * vec2(uRes.y / uRes.x, 1.0) * c.w, -0.0015 * c.w, 0.0);
}`;
const SPARK_FS = /* glsl */ `
uniform vec3 uSunACol;
uniform float uSpark;
varying vec2 vQ;
void main() {
  float r = length(vQ), e = smoothstep(1.0, 0.2, r);
  float star = exp(-abs(vQ.y) * 60.0) * exp(-abs(vQ.x) * 5.0) + 0.6 * exp(-abs(vQ.x) * 60.0) * exp(-abs(vQ.y) * 8.0) + 1.4 * exp(-r * 26.0) + 0.12 * exp(-r * 6.0);
  gl_FragColor = vec4(vec3(1.0, 0.78, 0.4) * (uSunACol + 0.25) * star * e * uSpark, 1.0);
}`;

/** The burst: stars thrown out from where the hearts meet, each a streak along its way. */
const BURST_VS = /* glsl */ `
attribute vec3 aDir;
attribute vec4 aRand;  // x speed, y the beat it leaves on (0: with the hit), z colour, w size
uniform float uSince, uBurst, uPx;
uniform vec3 uStarB, uStarD;
varying vec3 vCol;
varying vec2 vQ;
float way(float a) { return (1.0 + aRand.x * 1.6) * (30.0 * a / (1.0 + 0.16 * a) ); }
void main() {
  // the first wave leaves with the hit; the others one on every beat, every sixteen beats again
  float age = aRand.y < 0.5 ? uSince : mod(uSince - aRand.y, 16.0);
  float ok = aRand.y < 0.5 ? step(uSince, 15.0) : step(aRand.y, uSince);
  float life = smoothstep(0.0, 0.05, age) * smoothstep(9.0, 3.0, age) * ok * (aRand.y < 0.5 ? 1.0 : 0.65);
  vec3 a = aDir * (3.0 + way(age)), b = aDir * (3.0 + way(max(age - 0.16 - 0.1 * aRand.w, 0.0)));
  vec4 ca = projectionMatrix * viewMatrix * vec4(a, 1.0), cb = projectionMatrix * viewMatrix * vec4(b, 1.0);
  vCol = mix(mix(uStarB, vec3(1.0), 0.4), mix(uStarD, vec3(1.0), 0.3), step(0.55, aRand.z)) * uBurst * life * (0.35 + 1.5 * aRand.w * aRand.w);
  vQ = position.xy;
  if (life * uBurst < 0.003 || ca.w < 1.0 || cb.w < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 pa = ca.xy / ca.w * asp, pb = cb.xy / cb.w * asp;
  vCol *= mix(0.12, 1.0, smoothstep(0.26, 0.62, length(vec2(pa.x * 0.34, pa.y)))); // not over the letters
  vec2 dv = pa - pb;
  float len = length(dv);
  vec2 dir = len > 1e-5 ? dv / len : vec2(1.0, 0.0);
  float w = clamp((1.2 + 3.2 * aRand.w) * 40.0 / ca.w, 1.1, 5.0) * uPx / uRes.y * 2.0;
  vec2 at = mix(pb, pa, position.x) + vec2(-dir.y, dir.x) * position.y * w + dir * (position.x - 0.5) * w * 2.0;
  gl_Position = vec4(at / asp, 0.0, 1.0);
  gl_Position.z = mix(cb.z / cb.w, ca.z / ca.w, position.x);
}`;
const BURST_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vQ;
void main() {
  float e = exp(-vQ.y * vQ.y * 3.0) * smoothstep(1.0, 0.75, abs(vQ.y));
  gl_FragColor = vec4(vCol * e * vQ.x * vQ.x * smoothstep(1.0, 0.94, vQ.x), 1.0);
}`;

/** Over the moon: slow shooting stars, each on its own beat, and one comet that hangs there and crosses in minutes. */
const METEOR_VS = /* glsl */ `
attribute vec4 aWay;   // where it begins (along E, up), which way it goes
attribute vec4 aWhen;  // the beat it starts on, every how many beats, how long it lasts, how bright (below 0: the comet)
uniform vec3 uMoonE, uMoonN, uMoonU, uStarA, uStarB;
uniform float uMetBeat, uMeteors, uPx;
varying vec3 vCol;
varying vec2 vQ;
void main() {
  float comet = step(aWhen.w, 0.0);
  float s = mod(uMetBeat - aWhen.x, aWhen.y) / aWhen.z;
  float life = smoothstep(0.0, 0.12, s) * smoothstep(1.0, 0.65, s);
  float tail = mix(0.22 * min(s * 3.0, 1.0), 0.16, comet);
  float at = s, back = s - tail;
  vec3 a = normalize(uMoonN + uMoonE * (aWay.x + aWay.z * at) + uMoonU * (aWay.y + aWay.w * at));
  // the comet's tail points away from the galaxy's heart, not along its way
  vec3 b = normalize(uMoonN + uMoonE * (aWay.x + mix(aWay.z * back, aWay.z * at + 0.34, comet)) + uMoonU * (aWay.y + mix(aWay.w * back, aWay.w * at + 0.15, comet)));
  vec4 ca = projectionMatrix * vec4(mat3(viewMatrix) * a, 1.0), cb = projectionMatrix * vec4(mat3(viewMatrix) * b, 1.0);
  vCol = mix(mix(uStarA, vec3(1.0), 0.4), mix(uStarB, vec3(1.0), 0.2), comet) * abs(aWhen.w) * life * uMeteors;
  vQ = position.xy;
  if (life * uMeteors < 0.003 || ca.w < 0.05 || cb.w < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 pa = ca.xy / ca.w * asp, pb = cb.xy / cb.w * asp, dir = normalize(pa - pb + 1e-6);
  // the comet's tail opens, a shooting star's closes
  float w = mix(mix(0.4, 1.7, position.x), mix(26.0, 3.0, position.x), comet) * uPx / uRes.y * 2.0;
  gl_Position = vec4((mix(pb, pa, position.x) + vec2(-dir.y, dir.x) * position.y * w) / asp, 0.0, 1.0);
}`;
const METEOR_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vQ;
void main() {
  float e = exp(-vQ.y * vQ.y * 3.0) * smoothstep(1.0, 0.7, abs(vQ.y));
  float x = vQ.x;
  gl_FragColor = vec4(vCol * e * (x * x * 0.7 + 0.9 * smoothstep(0.93, 1.0, x)), 1.0);
}`;

/** The ring of light the collision drives through the disc's plane, and a fainter one on every bar after it. */
const SHOCK_FS = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uShockCol, uShockCol2;
uniform vec4 uShock; // the hit's ring: radius (of 1), strength; the bar's ring: radius, strength
varying vec2 vP;
float ringAt(float r, float R, float fil) {
  float d = (r - R + 0.01 * (fil - 0.5)) / (0.012 + 0.05 * R);
  float front = d > 0.0 ? exp(-d * d * 9.0) : exp(d * 1.1) * 0.55;
  return front * (0.35 + 1.5 * fil * fil);
}
void main() {
  float r = length(vP);
  if (r >= 1.0) discard;
  float a = atan(vP.y, vP.x);
  float n = texture2D(uNoise, vec2(a / TAU * 3.0, r * 1.7)).g * 0.6 + texture2D(uNoise, vP * 2.3).g * 0.5;
  vec3 col = uShockCol * ringAt(r, uShock.x, n) * uShock.y + uShockCol2 * ringAt(r, uShock.z, n) * uShock.w;
  gl_FragColor = vec4(col * smoothstep(1.0, 0.8, r), 1.0);
}`;

/** The outro's sky: thousands of galaxies in a box that wraps round the traveller, each a small one of its own kind. */
const DEEP_VS = /* glsl */ `
attribute vec4 aRand;   // colour, orientation, size, brightness
attribute float aKind;  // 0 a spiral, 1 an elliptical, 2 edge on, 3 a ragged one
uniform float uProj, uPx, uDeep, uPulse;
uniform float uDeepWv[16];
uniform vec3 uDeepA, uDeepB, uDeepC, uDeepAt;
varying vec3 vCol;
varying vec4 vShape;
varying vec2 vOwn;
const float BOX = 3600.0;
void main() {
  vec3 p = mod(position * BOX - uDeepAt, BOX) - 0.5 * BOX; // where it is from the traveller
  vec4 mv = viewMatrix * vec4(p, 0.0);
  float dist = length(p);
  gl_Position = projectionMatrix * vec4(mv.xyz, 1.0);
  // the kick's wave runs out from our galaxy through all of them
  float from = length(p + cameraPosition);
  float e = uPulse - from / 330.0, n = floor(e + 0.5), w = 0.0;
  if (n <= uPulse) { float d = (e - n) * 4.6; w = uDeepWv[int(mod(n, 16.0))] * exp(-d * d) * exp(-from / 2600.0); }
  float size = 3.2 + 9.0 * aRand.z * aRand.z + 46.0 * pow(aRand.z, 22.0);
  float px = size * uProj / max(dist, 1.0);
  gl_PointSize = clamp(px * (1.0 + 0.25 * w), 1.8 * uPx, 120.0 * uPx);
  float fade = smoothstep(0.5 * BOX, 0.32 * BOX, dist) * smoothstep(60.0, 300.0, dist);
  vec3 c = aRand.x < 0.45 ? mix(uDeepA, uDeepB, aRand.x / 0.45) : mix(uDeepB, uDeepC, (aRand.x - 0.45) / 0.55);
  vCol = c * (0.3 + 1.0 * aRand.w * aRand.w) * min(1.0, px * px / (3.2 * uPx * uPx)) * fade * uDeep * (1.0 + 3.0 * w);
  vShape = vec4(aRand.y * 6.283, 0.28 + 0.72 * fract(aRand.y * 7.13), aKind, px / uPx);
  vOwn = fract(aRand.yx * vec2(37.7, 53.3));
  if (fade * uDeep < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const DEEP_FS = /* glsl */ `
varying vec3 vCol;
varying vec4 vShape;
varying vec2 vOwn;
void main() {
  vec2 d = (gl_PointCoord - 0.5) * 2.0;
  float c = cos(vShape.x), s = sin(vShape.x), k = vShape.z;
  float thin = k > 1.5 && k < 2.5 ? 0.16 : vShape.y;
  d = vec2(c * d.x - s * d.y, (s * d.x + c * d.y) / thin);
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  float core = exp(-r2 * 70.0) * 1.8 + exp(-r * 9.0) * 0.8;
  float v = core;
  if (k < 0.5) {
    // two arms or three, open or wound tight, this way round or that, some with a bar
    float n = vOwn.x < 0.7 ? 2.0 : 3.0, wind = (1.3 + 2.6 * vOwn.y) * (fract(vOwn.x * 9.0) < 0.5 ? 1.0 : -1.0);
    float a = 0.5 + 0.5 * cos(n * (atan(d.y, d.x) + wind * log(max(r, 0.18 * step(0.6, vOwn.y)) + 0.06)));
    v += exp(-r * 3.4) * mix(0.35, a * a * 1.1, smoothstep(6.0, 16.0, vShape.w));
  } else if (k < 1.5) v += exp(-r * 5.0) * 0.9;
  else if (k < 2.5) v += exp(-r * 3.2) * 0.7;
  else v += exp(-r * 4.0) * (0.4 + 0.8 * fract(sin(dot(floor(d * 5.0), vec2(12.9, 78.2))) * 43758.5));
  gl_FragColor = vec4(vCol * v * (1.0 - r2), 1.0);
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
uniform float uSweep, uSweepA, uHW, uGlow, uRotA, uBlaze, uLogoOn;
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
  // the blaze: plasma licking through the letters, white where it is hottest
  if (uBlaze > 0.001) {
    vec4 f1 = texture2D(uNoise, lp * vec2(1.1, 1.5) + vec2(uTime * 0.05, -uTime * 0.09));
    vec4 f2 = texture2D(uNoise, lp * vec2(3.1, 3.7) + f1.rg * 0.35 + vec2(-uTime * 0.07, -uTime * 0.16));
    float fire = smoothstep(0.30, 0.92, f1.b * 0.7 + f2.g * 0.65);
    vec3 hot = uFaceCol * (0.52 + 0.45 * fire * fire) + uInB * 0.34 * (1.0 - fire) + uFaceCol * exp(-edge * 34.0) * 0.55 + uRimCol * exp(-edge * 150.0) * (0.55 + 0.25 * uBeat);
    faceC = mix(faceC, hot + uSweepCol * sweep * 0.25, uBlaze);
  }
  // sides and bevels: polished, mirroring the disc, with a fresnel rim
  vec3 sideC = (env(R) * (0.4 + fr) + mix(uRimCol, uSideCol * 2.0, 0.45) * fr * 0.8 + uSideCol * 0.1 + uFaceCol * uGlow * 0.25) * (1.0 - 0.6 * uBlaze);
  gl_FragColor = vec4(mix(sideC, faceC, face) * uLogoOn, 1.0);
}`;

/** At the drop the letters burn: their light streams outward from the heart in shafts. */
const RAYS_FS = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uCam, uLogoN, uLogoX, uLogoY, uFaceCol, uInB;
uniform float uLogoHW, uRays;
varying vec3 vRay;
void main() {
  vec3 rd = normalize(vRay);
  float dn = dot(rd, uLogoN);
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (dn > -1e-3) return;
  vec3 q = uCam - rd * (dot(uCam, uLogoN) / dn);
  vec2 p = vec2(dot(q, uLogoX), dot(q, uLogoY)) / uLogoHW;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float sum = 0.0, w = 1.0;
  for (int i = 0; i < 28; i++) {
    float f = (float(i) + jit) / 28.0;
    sum += logo(p * (1.0 - 0.62 * f)).x * w;
    w *= 0.925;
  }
  // broken up along the way round, so they flicker like light through smoke
  float a = atan(p.y * 2.0, p.x);
  float smoke = 0.45 + 1.1 * texture2D(uNoise, vec2(a * 0.31831 * 1.5, uTime * 0.035)).b * texture2D(uNoise, vec2(a * 0.31831 * 4.0, 0.3 - uTime * 0.05)).b * 2.0;
  float l = sum / 12.5;
  vec3 col = mix(uInB * 1.5, uFaceCol, clamp(l * 1.1, 0.0, 1.0)) * l * smoke * uRays;
  gl_FragColor = vec4(col, 1.0);
}`;

/** A soft layer drawn at half size (SOFT), laid over the picture at its place in the order. */
const LAY_FS = /* glsl */ `
uniform sampler2D tSoft;
varying vec3 vRay;
varying vec2 vUv;
#ifdef BEHIND
${SHADE}
#endif
void main() {
  vec4 c = texture2D(tSoft, vUv);
#ifdef BEHIND
  // light added up: in its layer the alpha has added up too, and says nothing
  c.a = 1.0;
  // the letters stay as sharp as the picture
  float dn = dot(vRay, uLogoN);
  if (abs(dn) > 1e-4) {
    float t = -dot(uCam, uLogoN) / dn;
    if (t > 0.0) { vec3 q = uCam + vRay * t; c.rgb *= 1.0 - BEHIND * logo(vec2(dot(q, uLogoX), dot(q, uLogoY)) / uLogoHW).x; }
  }
#endif
  gl_FragColor = c;
}`;

/** The core's light over everything, from where the heart stands: the show's own exit and entrance. The logo stays dark against it. */
const FLOOD_FS = /* glsl */ `
uniform vec3 uCam, uLogoN, uLogoX, uLogoY, uFloodCol;
uniform float uFlood, uLogoHW;
uniform vec2 uHeart; // the heart on the screen, in units of its height from the middle
varying vec3 vRay;
varying vec2 vUv;
void main() {
  vec3 rd = normalize(vRay);
  float l = 0.0, dn = dot(rd, uLogoN);
  if (abs(dn) > 1e-4) {
    float tl = -dot(uCam, uLogoN) / dn;
    if (tl > 0.0) { vec3 q = uCam + rd * tl; l = step(0.5, logo(vec2(dot(q, uLogoX), dot(q, uLogoY)) / uLogoHW).x); }
  }
  vec2 p = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0) - uHeart;
  // it opens from the heart and has the whole frame at the end
  float a = clamp(uFlood * uFlood * (1.0 + 2.2 * exp(-dot(p, p) * mix(9.0, 0.6, uFlood))), 0.0, 1.0);
  gl_FragColor = vec4(uFloodCol * (1.0 - 0.92 * l), a);
}`;

// ---------------------------------------------------------------------------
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
const UP = new THREE.Vector3(0, 1, 0);

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function smooth(a: number, b: number, x: number): number { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }
function num(x: number | null | undefined, or: number): number { return typeof x === 'number' && isFinite(x) ? x : or; }

/** Where the camera stands and looks: by distance (its log), way round and height from the heart, so that a blend of two never passes through it. */
class Pose {
  lr = 3.5; az = 0; el = 0.4; fov = 50;
  look = new THREE.Vector3(); up = new THREE.Vector3(0, 1, 0);
  at(v: THREE.Vector3): this {
    const r = Math.max(1e-3, v.length());
    this.lr = Math.log(r); this.el = Math.asin(Math.max(-1, Math.min(1, v.y / r))); this.az = Math.atan2(v.x, v.z);
    return this;
  }
  copy(p: Pose): this { this.lr = p.lr; this.az = p.az; this.el = p.el; this.fov = p.fov; this.look.copy(p.look); this.up.copy(p.up); return this; }
  /** This pose, `w` of the way to `p`, the short way round. */
  toward(p: Pose, w: number): this {
    let d = (p.az - this.az) % TAU;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    this.az += d * w;
    this.lr += (p.lr - this.lr) * w; this.el += (p.el - this.el) * w; this.fov += (p.fov - this.fov) * w;
    this.look.lerp(p.look, w);
    this.up.lerp(p.up, w);
    if (this.up.lengthSq() < 1e-6) this.up.copy(UP);
    this.up.normalize();
    return this;
  }
  pos(out: THREE.Vector3): THREE.Vector3 {
    const r = Math.exp(this.lr), c = Math.cos(this.el);
    return out.set(Math.sin(this.az) * c * r, Math.sin(this.el) * r, Math.cos(this.az) * c * r);
  }
}

interface View { d: number; e: number; fov: number; roll: number; az: number; ox: number }
/** The groove's vantage points, one a phrase; the camera glides between them. */
const VIEWS: View[] = [
  { d: 36, e: 0.4, fov: 50, roll: 0.0, az: 0.0, ox: 0 },       // three-quarter: the classic
  { d: 27, e: 0.05, fov: 60, roll: 0.15, az: 1.1, ox: 3 },     // down in the disc, banked: its dust goes by before the heart
  { d: 46, e: 1.08, fov: 50, roll: -0.05, az: -0.7, ox: 0 },   // high above: the whole spiral
  { d: 21, e: 0.3, fov: 56, roll: -0.08, az: 1.9, ox: 3.2 },   // close to the heart, the arms sweeping past
  { d: 52, e: 0.24, fov: 42, roll: -0.16, az: 0.6, ox: -5 },   // from the rim, a long lens across the arms
];
/** The merged giant's: farther out, for the tails. */
const GIANT: View[] = [
  { d: 98, e: 0.62, fov: 56, roll: 0.12, az: 0.0, ox: 0 },
  { d: 62, e: 0.22, fov: 64, roll: -0.18, az: 0.8, ox: 6 },
  { d: 112, e: 1.05, fov: 56, roll: 0.0, az: -0.5, ox: 0 },
  { d: 50, e: 0.4, fov: 64, roll: 0.14, az: 1.3, ox: -4 },
  { d: 88, e: 0.36, fov: 54, roll: -0.16, az: 0.5, ox: 9 },
];

class Smooth {
  a = 0; b = 0;
  set(v: number): void { this.a = this.b = v; }
  step(target: number, k: number): number { this.a += (target - this.a) * k; this.b += (this.a - this.b) * k; return this.b; }
}

/** The numbers the picture is made of. A chapter says where each should stand; they glide there, so any chapter can follow any other. */
interface Levels {
  form: number;   // 0 the dust cloud .. 1 the spiral
  born: number;   // how many of the small stars are lit
  cloud: number;  // the dust cloud
  glow: number;   // its own light, all the stars in it together
  disc: number;   // the spiral's body
  merge: number;  // 1: the merged giant
  burn: number;   // new stars everywhere (after a collision)
  gas: number;    // soft light along the streams and tails
  moon: number;   // the moon is there
  crack: number;  // the collision has cracked it
  rise: number;   // the climb off it, and the rocks it lets go
  deep: number;   // the sky of galaxies
  heart: number;  // the logo's size in the world
  blaze: number;  // 1: the logo from edge to edge
  pops: number;
  river: number;  // the band of far stars over the moon
  neb: number;
  spin: number;   // how fast the galaxy turns
  drift: number;  // how fast we go round it
  burst: number;  // stars flying out
  veil: number;   // the tails' glow
  waves: number;  // how much the kick's waves show
  grow: number;   // how far out the disc has grown
  fell: number;   // the giant's heart has fallen in on itself, and the logo with it
  set: number;    // over the moon: the heart, and the logo in it, has gone under the horizon
}
const LEVELS: Array<keyof Levels> = ['form', 'born', 'cloud', 'glow', 'disc', 'merge', 'burn', 'gas', 'moon', 'crack', 'rise', 'deep', 'heart', 'blaze', 'pops', 'river', 'neb', 'spin', 'drift', 'burst', 'veil', 'waves', 'grow', 'fell', 'set'];

/** The most lines the disc's and the sheets' own layers have. */
const FINE = 1152;

/** The stars of the first cloud that light one by one, and how many of them light the dust round them. */
const LAMPS = 90, LIT_DUST = 8;
/** Which way round (from the encounter's own frame) the moon stands: our heart ahead, the other galaxy to its right. */
const MOON_AZ = 0.2;
const MOON_D = 47, MOON_EL = 0.17, MOON_ALT = 0.95, MOON_LEAN = -0.1;
/** How far we bow to the moon while we float over it (radians). */
const MOON_BOW = 0.07;
/** The large rocks of the build: how far round from ahead, how far off, when each lets go, how large, and its throws. */
const BOULDERS = [[-0.36, 5.2, 0.16, 0.40, 0.3, 0.35, 0.7], [0.46, 4.6, 0.24, 0.46, 0.6, 0.10, 0.4], [0.86, 5.4, 0.34, 0.52, 0.2, 0.30, 0.6], [0.60, 6.6, 0.44, 0.62, 0.8, 0.45, 0.2], [-0.44, 6.0, 0.52, 0.44, 0.5, 0.20, 0.8], [0.74, 4.4, 0.62, 0.36, 0.4, 0.50, 0.5],
  [0.01, 4.4, 0.20, 0.60, 0.5, 0.20, 0.5]]; // (this one goes up right before the logo)
/** Voyager's way past us, in beats: how long it takes, how far into a breakdown it comes and how much of that must be left, and how often in a long one. */
const PASS = 76, PASS_AT = 10, PASS_LEFT = 44, PASS_EVERY = 128;
/** How far on its way the first of it comes into the picture, at the earliest. */
const PASS_SEEN = 3;
/** Its size, and where on it the record of gold is (and which way that looks). */
const PROBE = 0.21, RECORD_AT = [0.97, 0, 0], RECORD_N = [1, 0, 0];
/** Where in a long breakdown the heart goes under the moon's horizon (from, to), and where it rises again; how far it goes (radians). */
const SET = [0.50, 0.66, 0.74, 0.90], SET_BY = 0.37;
/** The peak's collapses: how far into it the first comes, how many beats one takes (it ends on a phrase line), how often. */
const FALL_AT = 64, FALL_LONG = 32, FALL_EVERY = 128;
/** How many beats the camera takes into each chapter. */
const GLIDE: { [c in Chapter]: number } = { intro: 8, groove: 12, breakdown: 12, build: 8, drop: 0.6, peak: 12, outro: 16 };

/** How many of the first cloud's stars are lit at `p` of the intro: one alone for a while, then more and more. */
export function litAt(p: number): number { return p <= 0 ? 0 : Math.min(LAMPS, 1 + Math.floor((LAMPS - 1) * Math.pow(clamp01(p / 0.92), 2.1))); }

/** Where the encounter stands at `p` of a build: the second galaxy climbs over the horizon, then the two fall together. */
export function encounterAt(p: number): number {
  const q = clamp01(p);
  return q < 0.4 ? ENC_FAR * Math.pow(1 - q / 0.4, 2.1) : 10.2 * Math.pow((q - 0.4) / 0.6, 0.92);
}

export class Galaxy implements Scene {
  name = 'Galaxy';
  kind: Kind = 'break';
  bloom = 0.6;
  split = 1;
  /** Its files (live/galaxy/). */
  private stock = new Stock('galaxy');
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 20000);
  /** It tells its own story, and draws the drop's bang itself. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance: it leaves by a fall into its core's light, from wherever the camera is (the
   * galaxy spins up as we dive). It comes in as its story begins, drifting through the dark into the cold cloud;
   * in the middle of a track, out of the core's light.
   */
  moves: Moves = {
    arrive: { break: { own: 12, under: 'fade' }, phrase: { own: 8, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 8, under: 'fade' } },
  };

  private logo: THREE.Mesh;
  private other: THREE.Mesh;
  private probe: THREE.Mesh;
  /** What of it is seen over the scene before it, and after it. */
  hint: GalaxyHint;
  /** How far Voyager is on its way past us, in beats; below 0: it is not there. */
  private passed = -1;
  /** How many beats it is behind the place the breakdown has it at: what a cue on has left out. */
  private late = 0;
  private parts: { [k: string]: THREE.Object3D } = {};
  /**
   * What is soft all over (the sky, the first cloud, the gas, the letters' rays) is drawn at half the picture's size
   * and laid over it: a quarter of the pixels of dear shaders, and nobody can see the difference. The disc and the
   * tails' sheets have fine detail: they are drawn at the picture's size up to FINE lines (the points over them are
   * always as sharp as the picture), and without its four samples a pixel.
   */
  private soft: { [k: string]: { scene: THREE.Scene; target: THREE.WebGLRenderTarget; fine: boolean } } = {};
  private gasProj = { value: 1000 };
  private enc: Encounter;
  private lampAt: Array<{ p: THREE.Vector3; r: number[] }> = [];
  // ---- what moves on ----
  private tau = 0;          // own journey distance (travel, unwrapped)
  private lastTravel = NaN;
  private lastBeats = NaN;
  private rotA = 0;
  private az = 0;
  private cD = new Smooth(); private cE = new Smooth(); private cF = new Smooth(); private cR = new Smooth(); private cA = new Smooth(); private cX = new Smooth();
  private lv = {} as Levels;
  private want = {} as Levels;
  private encA = ENC_FAR; private encB = ENC_FAR; private bVis = 0;
  private chapter: Chapter | null = null;
  private pose = new Pose(); private from = new Pose(); private goal = new Pose(); private dive = new Pose(); private moonPose = new Pose();
  private glideIn = 1; private glideLen = 1;
  private lit = 0; private litFrom = 0; private litBeat = -1e9;
  private wv = new Float32Array(16); private wvBeat = -1e9;
  private breath = 1;
  private lift = 1;
  private route = 0;
  private moonWas = 0;
  /** Where the ground would be had we come no way yet: set each time the moon comes into view. */
  private groundFrom = new THREE.Vector2();
  /**
   * How far into its chapter the picture is, in beats, and through it (0..1). A deck can loop inside a chapter (a DJ rolls
   * four beats of an outro, half a beat of a drop): the picture goes on through it and is never thrown back.
   */
  private inn = 0; private far = 0;
  /** Beats since the hearts last met. A roll on the drop is one hit, not one at every turn of it. */
  private hitAge = 1e4;
  private lampOn = new Float32Array(LIT_DUST);
  /** 0..1 through the descent of a breakdown: where over the galaxy the moon has carried us. A build finds it at 1. */
  private sink = 1;
  private lastT = NaN;
  private voice = 0;
  private wasComing = false; private begins = false;
  private snap = true;
  private tmp = new THREE.Vector3(); private tmp2 = new THREE.Vector3(); private tmp3 = new THREE.Vector3();
  private bAt = new THREE.Vector3(); private mat = new THREE.Matrix4(); private q0 = new THREE.Quaternion(); private q1 = new THREE.Quaternion();
  private anchor = new THREE.Vector3(); private ahead = new THREE.Vector3(); private side = new THREE.Vector3();

  // uniforms owned by this scene (the shared ones come from U)
  private u = {
    uCamWorld: { value: this.camera.matrixWorld },
    uProjInv: { value: this.camera.projectionMatrixInverse },
    uViewProj: { value: new THREE.Matrix4() },
    uNoise: { value: null as THREE.Texture | null },
    uVol: { value: null as THREE.Texture | null },
    uSim: { value: null as THREE.Texture | null },
    uMoonTex: { value: groundHeights(this.stock) }, uGround: { value: this.stock.picture('ground.webp', { repeat: true }) },
    uSdf: U.uSdf,
    uCam: { value: new THREE.Vector3() },
    uLogoN: { value: new THREE.Vector3(0, 0, 1) },
    uLogoX: { value: new THREE.Vector3(1, 0, 0) },
    uLogoY: { value: new THREE.Vector3(0, 1, 0) },
    uLogoHW: { value: LOGO_HW },
    uHW: { value: LOGO_HW },
    uArmCol: { value: new THREE.Color() }, uFarArm: { value: new THREE.Color() },
    uCoreCol: { value: new THREE.Color() },
    uBulgeCol: { value: new THREE.Color() },
    uRingCol: { value: new THREE.Color() },
    uKnotCol: { value: new THREE.Color() },
    uDustCol: { value: new THREE.Color() },
    uNebA: { value: new THREE.Color() }, uNebB: { value: new THREE.Color() }, uRiverCol: { value: new THREE.Color() },
    uNebI: { value: 1 }, uRiver: { value: 0 },
    uRotA: { value: 0 }, uFlow: { value: 0 },
    uBreath: { value: 1 }, uArmLift: { value: 1 },
    uPulse: { value: 64 }, uWaveL: { value: 6.5 }, uWv: { value: this.wv }, uDeepWv: { value: this.wv },
    uPixAng: { value: 0.001 }, uDim: { value: 1 },
    uDisc: { value: 1 }, uThick: { value: 1 }, uMerge: { value: 0 }, uBurn: { value: 0 }, uTide: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPx: { value: 1 }, uProj: { value: 1000 },
    uTw: { value: 0 }, uLift: { value: 1 },
    uForm: { value: 1 }, uBorn: { value: 1.1 }, uSpread: { value: 1 }, uTails: { value: 0 }, uGrow: { value: 1 },
    uVeil: { value: 0 }, uBridge: { value: 0 }, uShade: { value: 1 }, uWaveI: { value: 1 },
    uEncA: { value: 0 }, uEncB: { value: 0 }, uBVis: { value: 0 }, uBFar: { value: new THREE.Vector3() },
    uLit: { value: 1000 }, uLitFrom: { value: 1000 }, uLitAge: { value: 100 }, uKickNow: { value: 0 },
    uPops: { value: 0 }, uPopBeat: { value: 0 }, uSpikes: { value: 1 },
    uStarA: { value: new THREE.Color() }, uStarB: { value: new THREE.Color() }, uStarC: { value: new THREE.Color() }, uStarD: { value: new THREE.Color() },
    uOthArm: { value: new THREE.Color() }, uOthCore: { value: new THREE.Color() }, uOthKnot: { value: new THREE.Color() },
    uOthI: { value: 0 }, uOthTurn: { value: 0 }, uOthTear: { value: 0 },
    uCloud: { value: 0 }, uCloudGlow: { value: 0 }, uSwirl: { value: 0 }, uFlat: { value: 1 },
    uCloudCold: { value: new THREE.Color() }, uCloudWarm: { value: new THREE.Color() }, uCloudEdge: { value: new THREE.Color() },
    uLamp: { value: Array.from({ length: LIT_DUST }, function () { return new THREE.Vector4(); }) },
    uLampCol: { value: Array.from({ length: LIT_DUST }, function () { return new THREE.Color(); }) },
    uMoonC: { value: new THREE.Vector3(0, -1e4, 0) }, uMoonU: { value: new THREE.Vector3(0, 1, 0) }, uMoonE: { value: new THREE.Vector3(1, 0, 0) }, uMoonN: { value: new THREE.Vector3(0, 0, 1) },
    uMoonAt: { value: new THREE.Vector2() }, uCrack: { value: 0 }, uCrackCol: { value: new THREE.Color() },
    uSunA: { value: new THREE.Vector3(0, 1, 0) }, uSunB: { value: new THREE.Vector3(0, 1, 0) },
    uSunACol: { value: new THREE.Color() }, uSunBCol: { value: new THREE.Color() }, uSkyCol: { value: new THREE.Color() },
    uRise: { value: 0 }, uRockT: { value: 0 },
    uProbeSun: { value: new THREE.Vector3(0, 0, 1) }, uRecord: { value: new THREE.Vector2() }, uSparkAt: { value: new THREE.Vector3() }, uSparkR: { value: 0.05 }, uSpark: { value: 0 },
    uSince: { value: 100 }, uBurst: { value: 0 }, uRays: { value: 0 },
    uMetBeat: { value: 0 }, uMeteors: { value: 0 },
    uShock: { value: new THREE.Vector4(0, 0, 0, 0) }, uShockCol: { value: new THREE.Color() }, uShockCol2: { value: new THREE.Color() },
    uBeacon: { value: 0 }, uDeep: { value: 0 }, uDeepA: { value: new THREE.Color() }, uDeepB: { value: new THREE.Color() }, uDeepC: { value: new THREE.Color() }, uDeepAt: { value: new THREE.Vector3() },
    uFaceCol: { value: new THREE.Color() }, uRimCol: { value: new THREE.Color() }, uSideCol: { value: new THREE.Color() }, uSweepCol: { value: new THREE.Color() },
    uSweep: { value: 0 }, uSweepA: { value: 0 }, uGlow: { value: 0.2 }, uBlaze: { value: 0 }, uLogoOn: { value: 1 },
    uInA: { value: new THREE.Color() }, uInB: { value: new THREE.Color() },
    uCamObj: { value: new THREE.Vector3() }, uEnvBand: { value: new THREE.Color() },
    uFlood: { value: 0 }, uFloodCol: { value: new THREE.Color() }, uHeart: { value: new THREE.Vector2() },
  };
  private colArm = new THREE.Color(); private colKnot = new THREE.Color(); private colNeb = new THREE.Color(); private colOth = new THREE.Color();
  private tc = new THREE.Color(); private tc2 = new THREE.Color();

  constructor() {
    const nz = makeNoise();
    const data = nz.data;
    this.enc = collide(data);
    this.u.uNoise.value = nz.tex;
    this.u.uSim.value = this.enc.tex;
    this.u.uVol.value = makeVolume();
    const shared = Object.assign({}, U, this.u);
    const rnd = seeded(20260731);
    const gauss = function (): number { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd()); };
    const scene = this.scene, parts = this.parts;
    const screen = new THREE.PlaneGeometry(2, 2);

    /** One part of the picture: a mesh or points with a shader of its own. */
    function part(name: string, order: number, geo: THREE.BufferGeometry, vs: string, fs: string, o: THREE.ShaderMaterialParameters & { points?: boolean; own?: object }, into: THREE.Scene = scene): THREE.Object3D {
      const p = Object.assign({}, o); delete p.points; delete p.own;
      const m = new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, shared, o.own || {}), vertexShader: GLSL_COMMON + vs, fragmentShader: GLSL_COMMON + fs, transparent: true, depthWrite: false }, p));
      const obj: THREE.Object3D = o.points ? new THREE.Points(geo, m) : new THREE.Mesh(geo, m);
      obj.frustumCulled = false;
      obj.renderOrder = order;
      parts[name] = obj;
      into.add(obj);
      return obj;
    }
    /** A part drawn at half size, and the layer that brings it into the picture. */
    const soft = this.soft;
    function softPart(name: string, order: number, g: THREE.BufferGeometry, vs: string, fs: string, o: THREE.ShaderMaterialParameters & { points?: boolean; own?: object }, lay: THREE.ShaderMaterialParameters, fine = false): void {
      const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
      soft[name] = { scene: new THREE.Scene(), target, fine };
      part(name + ' soft', 0, g, vs, fs, Object.assign({ depthTest: false }, o), soft[name].scene);
      part(name, order, screen, QUAD_RAY_VS, LAY_FS, Object.assign({ own: { tSoft: { value: target.texture } } }, lay));
    }
    const ADD = { blending: THREE.AdditiveBlending };
    // colour + what is behind it * alpha: a volume that shines and dims
    const VOL = {
      depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    };
    function geo(attrs: { [k: string]: [Float32Array, number] }): THREE.BufferGeometry {
      const g = new THREE.BufferGeometry();
      for (const k in attrs) g.setAttribute(k, new THREE.BufferAttribute(attrs[k][0], attrs[k][1]));
      return g;
    }

    softPart('sky', -10, screen, QUAD_RAY_VS, SKY_FS, { transparent: false }, { transparent: false, depthTest: false });

    // ---- logo ----
    const lg = logoGeometry({ depth: 0.9, bevel: 0.05, curveSegments: 1 });
    lg.scale(LOGO_SCALE, LOGO_SCALE, LOGO_SCALE);
    this.logo = part('logo', 0, lg, LOGO_VS, LOGO_FS, { transparent: false, depthWrite: true }) as THREE.Mesh;

    // ---- the disc's stars: three to each star of the encounter, close together, so they stream as it does ----
    {
      const n = (SIM_A + SIM_B) * 3, pos = new Float32Array(n * 3), r = new Float32Array(n * 4), id = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const s = starId(Math.floor(i / 3)), k = i % 3, far = k === 0 ? 0 : 0.35 + 0.55 * rnd();
        const R = Math.hypot(this.enc.data[s * 4], this.enc.data[s * 4 + 2]), w = s >= HEAD_B ? far * 1.7 : far * Math.min(1.7, 0.5 + R * 0.03);
        pos[i * 3] = gauss() * w; pos[i * 3 + 1] = gauss() * w * 0.4; pos[i * 3 + 2] = gauss() * w;
        r[i * 4] = rnd(); r[i * 4 + 1] = rnd(); r[i * 4 + 2] = Math.pow(rnd(), 2.4); r[i * 4 + 3] = rnd();
        id[i] = s;
      }
      part('stars', 2, geo({ position: [pos, 3], aRand: [r, 4], aId: [id, 1] }), STAR_VS, STAR_FS, Object.assign({ points: true, defines: { FLOWN: '' } }, ADD));
    }
    // the bulge and the halo keep their places round the heart
    {
      const nB = 15000, nH = 6000, n = nB + nH, pos = new Float32Array(n * 3), r = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const halo = i >= nB, rr = halo ? 20 + Math.pow(rnd(), 0.7) * 70 : Math.abs(gauss()) * 4.6 + 0.9, th = rnd() * TAU, ph = Math.acos(2 * rnd() - 1);
        pos[i * 3] = rr * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = rr * Math.cos(ph) * (halo ? 0.7 : 0.55); pos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
        r[i * 4] = halo ? rnd() : 0.45 + rnd() * 0.55; r[i * 4 + 1] = rnd(); r[i * 4 + 2] = Math.pow(rnd(), halo ? 3 : 2.6); r[i * 4 + 3] = rnd();
      }
      part('bulge', 2, geo({ position: [pos, 3], aRand: [r, 4] }), STAR_VS, STAR_FS, Object.assign({ points: true }, ADD));
    }
    // far stars, on a sphere that goes with the traveller: thicker along the river
    {
      const n = 60000, pos = new Float32Array(n * 3), r = new Float32Array(n * 4), ax = new THREE.Vector3(0.35, 0.8, 0.48).normalize();
      for (let i = 0; i < n; i++) {
        let x = 0, y = 0, z = 0;
        for (;;) {
          const th = rnd() * TAU; y = 2 * rnd() - 1; const s = Math.sqrt(1 - y * y); x = s * Math.cos(th); z = s * Math.sin(th);
          const b = x * ax.x + y * ax.y + z * ax.z - 0.12;
          if (rnd() < 0.2 + 0.8 * Math.exp(-b * b * 16)) break;
        }
        pos[i * 3] = x * 900; pos[i * 3 + 1] = y * 900; pos[i * 3 + 2] = z * 900;
        r[i * 4] = rnd(); r[i * 4 + 1] = rnd(); r[i * 4 + 2] = 0.12 + 0.88 * Math.pow(rnd(), 5); r[i * 4 + 3] = rnd();
      }
      part('far', 1, geo({ position: [pos, 3], aRand: [r, 4] }), STAR_VS, STAR_FS, Object.assign({ points: true, defines: { FAR: '' }, own: { uLift: this.farLift } }, ADD));
    }

    // ---- bright stars with spikes: the first cloud's, some far away, and the ones that pop after a drop ----
    {
      const nFar = 50, nPop = 128, n = LAMPS + nFar + nPop;
      const pos = new Float32Array(n * 3), r = new Float32Array(n * 4), id = new Float32Array(n), ord = new Float32Array(n).fill(-1), pop = new Float32Array(n).fill(-1);
      for (let i = 0; i < n; i++) {
        r[i * 4] = rnd(); r[i * 4 + 1] = rnd(); r[i * 4 + 2] = Math.pow(rnd(), 3.4); r[i * 4 + 3] = rnd();
        if (i < LAMPS) {
          do id[i] = Math.floor(rnd() * SIM_A); while (Math.hypot(this.enc.data[id[i] * 4], this.enc.data[id[i] * 4 + 2]) < 13 + 26 * rnd()); ord[i] = i;
          // the first ones stand well apart inside the dust, the very first near its middle and toward us
          if (i < LIT_DUST) { r[i * 4 + 2] = 0.55 + 0.35 * rnd(); r[i * 4 + 1] = i === 0 ? 0.55 : 0.2 + 0.6 * rnd(); r[i * 4] = (i * 0.381966 + 0.1) % 1; r[i * 4 + 3] = 0; if (i === 0) r[i * 4 + 2] = 0.5; }
          const o = id[i] * 4;
          this.lampAt.push({ p: new THREE.Vector3(this.enc.data[o], this.enc.data[o + 1], this.enc.data[o + 2]), r: [r[i * 4], r[i * 4 + 1], r[i * 4 + 2], r[i * 4 + 3]] });
        } else if (i < LAMPS + nFar) {
          const th = rnd() * TAU, y = 2 * rnd() - 1, s = Math.sqrt(1 - y * y);
          id[i] = -1; pos[i * 3] = s * Math.cos(th) * 120; pos[i * 3 + 1] = y * 120; pos[i * 3 + 2] = s * Math.sin(th) * 120;
        } else { id[i] = starId(Math.floor(rnd() * (SIM_A + SIM_B))); pop[i] = (i - LAMPS - nFar) % 8; r[i * 4 + 2] = 0.3 + 0.7 * rnd(); }
      }
      part('spikes', 13.5, geo({ position: [pos, 3], aRand: [r, 4], aId: [id, 1], aOrd: [ord, 1], aPop: [pop, 1] }), SPIKE_VS, SPIKE_FS, Object.assign({ points: true }, ADD));
    }

    // ---- soft sprites ----
    const blobs = (name: string, order: number, n: number, spin: number, near: number, maxPx: number, flown: boolean, place: (k: number, p: number[], r: number[]) => number): void => {
      const pos = new Float32Array(n * 3), r = new Float32Array(n * 4), kind = new Float32Array(n), id = new Float32Array(n);
      const p = [0, 0, 0], q = [0, 0, 0, 0];
      for (let k = 0; k < n; k++) {
        p[0] = p[1] = p[2] = 0;
        const v = place(k, p, q);
        if (flown) id[k] = v; else kind[k] = v;
        pos.set(p, k * 3); r.set(q, k * 4);
      }
      const own = { uSpin: { value: spin }, uGain: { value: 1 }, uNearFade: { value: near }, uMaxPx: { value: maxPx }, uBlobA: { value: new THREE.Color() }, uBlobB: { value: new THREE.Color() }, uBlobC: { value: new THREE.Color() } };
      this.blob[name] = own;
      const g = geo({ position: [pos, 3], aRand: [r, 4], aKind: [kind, 1] });
      if (flown) g.setAttribute('aId', new THREE.BufferAttribute(id, 1));
      const how = Object.assign({ points: true, own, defines: flown ? { FLOWN: '' } : {} }, ADD);
      if (name === 'gas') softPart(name, order, g, BLOB_VS, BLOB_FS, Object.assign(how, { own: Object.assign(own, { uProj: this.gasProj, uMaxPx: { value: maxPx / 2 } }) }), Object.assign({ depthTest: false, defines: { BEHIND: '1.0' } }, ADD));
      else part(name, order, g, BLOB_VS, BLOB_FS, how);
    };
    const enc = this.enc.data;
    // star-forming knots sit where the arms are
    blobs('knots', 4, 1100, 1, 16, 44, true, function (k, p, q) {
      let id = 0;
      for (let tries = 0; tries < 400; tries++) {
        id = starId(Math.floor(rnd() * (SIM_A + SIM_B)));
        if (id >= HEAD_B) break;
        const x = enc[id * 4], z = enc[id * 4 + 2], kn = noiseAt(data, 3, z * 0.105 + 0.11, x * 0.105 + 0.83);
        if (rnd() < armAt(data, x, z) * Math.pow(kn, 3) * 2.5) break;
      }
      q[0] = rnd(); q[1] = rnd(); q[2] = 0.15 + rnd() * 0.35; q[3] = 0.5 + rnd() * 0.8;
      return id;
    });
    blobs('gas', 4, 4200, 1, 30, 260, true, function (k, p, q) {
      p[0] = gauss() * 1.6; p[1] = gauss() * 0.7; p[2] = gauss() * 1.6;
      q[0] = rnd(); q[1] = rnd(); q[2] = 8 + rnd() * 11; q[3] = 0.4 + rnd() * 0.8;
      return starId(Math.floor(rnd() * (SIM_A + SIM_B)));
    });
    blobs('globs', 4, 26, 1, 34, 26, false, function (k, p, q) {
      const rr = 18 + rnd() * 40, th = rnd() * TAU, ph = Math.acos(2 * rnd() - 1);
      p[0] = rr * Math.sin(ph) * Math.cos(th); p[1] = rr * Math.cos(ph) * 0.8; p[2] = rr * Math.sin(ph) * Math.sin(th);
      q[0] = 0.8 + rnd() * 0.2; q[1] = 0; q[2] = 0.9 + rnd() * 0.6; q[3] = 0.5 + rnd() * 0.4;
      return 0;
    });
    blobs('galaxies', 1, 70, 0, 0, 160, false, function (k, p, q) {
      const th = rnd() * TAU, ph = Math.acos(2 * rnd() - 1), rr = 400;
      p[0] = rr * Math.sin(ph) * Math.cos(th); p[1] = rr * Math.cos(ph); p[2] = rr * Math.sin(ph) * Math.sin(th);
      q[0] = rnd(); q[1] = rnd(); q[2] = 4 + rnd() * 7; q[3] = 0.25 + rnd() * 0.35;
      return 1;
    });
    blobs('motes', 24, 500, 0.6, 6, 160, false, function (k, p, q) {
      const rr = Math.sqrt(rnd()) * 60, th = rnd() * TAU;
      p[0] = Math.cos(th) * rr; p[1] = gauss() * 6; p[2] = Math.sin(th) * rr;
      q[0] = rnd(); q[1] = rnd(); q[2] = 0.03 + rnd() * 0.06; q[3] = 0.25 + rnd() * 0.5;
      return 0;
    });

    // ---- the volumes, the second galaxy, the moon ----
    softPart('disc', 10, screen, QUAD_RAY_VS, DISC_FS, { transparent: false }, VOL, true);
    this.other = part('other', 11, screen, OTHER_VS, OTHER_FS, Object.assign({ side: THREE.DoubleSide }, ADD)) as THREE.Mesh;
    this.other.matrixAutoUpdate = false;
    const shock = part('shock', 12, screen, OTHER_VS, SHOCK_FS, Object.assign({ side: THREE.DoubleSide }, ADD));
    shock.rotation.x = Math.PI / 2;
    shock.scale.setScalar(150);
    softPart('cloud', 13, screen, QUAD_RAY_VS, CLOUD_FS, { transparent: false }, VOL);
    part('moon', 20, screen, QUAD_RAY_VS, MOON_FS, { blending: THREE.NormalBlending, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    {
      const n = 170, at: number[][] = [], rk: number[][] = [];
      for (let i = 0; i < n; i++) {
        const d = 1.2 + 11 * Math.pow(rnd(), 1.3), a = (rnd() - 0.5) * 2.3; // ahead of the traveller, across what the camera sees
        at.push([Math.sin(a) * d, Math.cos(a) * d, Math.pow(rnd(), 0.75) * 0.95]);
        rk.push([0.03 + 0.34 * Math.pow(rnd(), 2.8) * Math.min(1, d / 5), rnd(), rnd(), rnd()]);
      }
      BOULDERS.forEach(function (b) { at.push([Math.sin(b[0]) * b[1], Math.cos(b[0]) * b[1], b[2]]); rk.push([b[3], b[4], b[5], b[6]]); });
      // four stones, each whole for the large rocks and simpler for the small ones
      const own = { uRockTex: { value: this.stock.picture('rocks.webp') } }, stock = this.stock;
      for (let k = 0; k < 8; k++) {
        const g = new THREE.InstancedBufferGeometry(), big = k < 4, mine = rk.map(function (_, i) { return i; }).filter(function (i) { return i % 4 === k % 4 && rk[i][0] > 0.11 === big; });
        stock.model('things.bin.gz', function (p) { p.into(g, (big ? 'rock' : 'small') + k % 4); });
        g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(new Float32Array(([] as number[]).concat(...mine.map(function (i) { return at[i]; }))), 3));
        g.setAttribute('aRock', new THREE.InstancedBufferAttribute(new Float32Array(([] as number[]).concat(...mine.map(function (i) { return rk[i]; }))), 4));
        g.instanceCount = mine.length;
        part('rocks ' + k, 21, g, ROCK_VS, ROCK_FS, { depthWrite: true, own });
      }
    }
    // ---- Voyager ----
    {
      const g = new THREE.BufferGeometry();
      this.stock.model('things.bin.gz', function (p) { p.into(g, 'voyager'); });
      const skin = this.stock.picture('voyager.webp', { colour: true });
      this.probe = part('probe', 22, g, PROBE_VS, PROBE_FS, { depthWrite: true, side: THREE.DoubleSide, own: { uProbeTex: { value: skin } } }) as THREE.Mesh;
      this.hint = new GalaxyHint(g, skin);
      this.probe.matrixAutoUpdate = false;
      part('spark', 23, screen, SPARK_VS, SPARK_FS, ADD);
    }
    // ---- the burst ----
    {
      const g = new THREE.InstancedBufferGeometry(), n = 3600;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const dir = new Float32Array(n * 3), r = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const th = rnd() * TAU, y = 2 * rnd() - 1, s = Math.sqrt(1 - y * y);
        dir[i * 3] = s * Math.cos(th); dir[i * 3 + 1] = y; dir[i * 3 + 2] = s * Math.sin(th);
        r[i * 4] = Math.pow(rnd(), 1.4); r[i * 4 + 1] = i < n * 0.55 ? 0 : 1 + Math.floor(rnd() * 15); r[i * 4 + 2] = rnd(); r[i * 4 + 3] = rnd();
      }
      g.setAttribute('aDir', new THREE.InstancedBufferAttribute(dir, 3)); g.setAttribute('aRand', new THREE.InstancedBufferAttribute(r, 4));
      g.instanceCount = n;
      part('burst', 26, g, BURST_VS, BURST_FS, Object.assign({ side: THREE.DoubleSide }, ADD));
    }
    // ---- over the moon: shooting stars and a comet ----
    {
      const g = new THREE.InstancedBufferGeometry(), n = 9, way = new Float32Array(n * 4), when = new Float32Array(n * 4);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      for (let i = 0; i < n; i++) {
        const right = i % 2 ? 1 : -1;
        way.set(i ? [right * (0.1 + 0.6 * rnd()), 0.2 + 0.16 * rnd(), -right * (0.3 + 0.45 * rnd()), -0.05 - 0.14 * rnd()] : [0.66, 0.2, -0.75, 0.05], i * 4);
        when.set(i ? [(i * 11) % 32, i % 3 ? 32 : 48, 2.6 + 1.6 * rnd(), 0.7 + 0.7 * rnd()] : [0, 192, 180, -0.42], i * 4);
      }
      g.setAttribute('aWay', new THREE.InstancedBufferAttribute(way, 4)); g.setAttribute('aWhen', new THREE.InstancedBufferAttribute(when, 4));
      g.instanceCount = n;
      part('meteors', 14, g, METEOR_VS, METEOR_FS, Object.assign({ side: THREE.DoubleSide, depthTest: false }, ADD));
    }
    // ---- the outro's sky ----
    {
      const n = 64000, pos = new Float32Array(n * 3), r = new Float32Array(n * 4), kind = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) pos[i * 3 + k] = rnd();
        r[i * 4] = rnd(); r[i * 4 + 1] = rnd(); r[i * 4 + 2] = rnd(); r[i * 4 + 3] = rnd();
        const t = rnd(); kind[i] = t < 0.5 ? 0 : t < 0.75 ? 1 : t < 0.9 ? 2 : 3;
      }
      part('deep', 1, geo({ position: [pos, 3], aRand: [r, 4], aKind: [kind, 1] }), DEEP_VS, DEEP_FS, Object.assign({ points: true }, ADD));
    }
    // ---- the tails: one mesh for the two sheets ----
    {
      const n = VEIL[0].rings * (VEIL[0].round + 1) + VEIL[1].rings * (VEIL[1].round + 1);
      const pos = new Float32Array(n * 3), id = new Float32Array(n), near = new Float32Array(n * 4), sheet = new Float32Array(n * 4), index: number[] = [];
      let q = 0;
      VEIL.forEach(function (V, g) {
        const base = g ? HEAD_B + SIM_B : SIM_A, first = q, step = (V.to - V.from) / (V.rings - 1);
        for (let r = 0; r < V.rings; r++) for (let k = 0; k <= V.round; k++, q++) { // the last column is the first again: the ring is closed
          const at = function (rr: number, kk: number): number { return base + Math.max(0, Math.min(V.rings - 1, rr)) * V.round + (kk + V.round) % V.round; };
          const R = V.from + step * r;
          id[q] = at(r, k); near.set([at(r, k + 1), at(r, k - 1), at(r + 1, k), at(r - 1, k)], q * 4);
          sheet.set([Math.exp(-(R - V.from) / V.scale) * step * R * TAU / V.round, k / V.round, R, r === 0 || r === V.rings - 1 ? 1 : 0], q * 4);
          if (r < V.rings - 1 && k < V.round) { const a = first + r * (V.round + 1) + k, b = a + V.round + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
        }
      });
      const g = geo({ position: [pos, 3], aId: [id, 1], aNear: [near, 4], aSheet: [sheet, 4] });
      g.setIndex(index);
      softPart('veils', 5, g, VEIL_VS, VEIL_FS, Object.assign({ side: THREE.DoubleSide }, ADD), Object.assign({ depthTest: false, defines: { BEHIND: '1.0' } }, ADD), true);
    }
    part('beacon', 5, geo({ position: [new Float32Array(3), 3] }), BEACON_VS, SPIKE_FS, Object.assign({ points: true }, ADD));
    softPart('rays', 27, screen, QUAD_RAY_VS, RAYS_FS, { transparent: false }, Object.assign({ depthTest: false, defines: { BEHIND: '0.85' } }, ADD));
    part('flood', 40, screen, QUAD_RAY_VS, FLOOD_FS, { depthTest: false, blending: THREE.NormalBlending });
    LEVELS.forEach((k) => { this.lv[k] = this.want[k] = 0; });
  }

  private farLift = { value: 1 };
  private blob: { [k: string]: { uGain: { value: number }; uBlobA: { value: THREE.Color }; uBlobB: { value: THREE.Color }; uBlobC: { value: THREE.Color } } } = {};

  load(): Promise<void> { return this.stock.load(); }

  enter(): void {
    this.az = Math.random() * TAU;
    this.rotA = Math.random() * TAU;
    this.lastTravel = NaN;
    this.lastBeats = NaN;
    this.lastT = NaN;
    this.wv.fill(0);
    this.wvBeat = -1e9;
    this.litBeat = -1e9;
    this.breath = 1;
    this.lift = 1;
    this.chapter = null;
    this.snap = true;
  }

  /** Where every number should stand in this chapter. */
  private chapterLevels(f: Frame, w: Levels): number {
    const s = f.story, c = s.chapter, p = this.far, inn = this.inn, after = num(s.drops, 0) > 0, more = Math.min(2, Math.max(0, num(s.drops, 0) - 1));
    w.form = 1; w.born = 1.1; w.cloud = 0; w.glow = 0; w.disc = 1; w.merge = 0; w.burn = 0; w.gas = 0.35; w.moon = 0; w.crack = after ? 1 : 0; w.rise = 0; w.deep = 0;
    w.heart = 0.58; w.blaze = 0; w.pops = 0; w.river = 0.25; w.neb = 0.75; w.spin = 1; w.drift = 1; w.burst = 0; w.veil = 0; w.waves = 1; w.grow = 1; w.fell = 0; w.set = 0;
    let enc = after ? ENC_END : ENC_FAR;
    if (after) { w.merge = 1; w.burn = 0.55; w.gas = 1; w.heart = 1.05; w.pops = 0.5; w.veil = 0.6; }
    if (c === 'intro') {
      w.form = 0.32 * smooth(0.72, 1, p); w.cloud = 1; w.glow = smooth(0.3, 1, p); w.born = 0.85 * smooth(0.35, 1, p); w.disc = 0; w.merge = 0; w.gas = 0; w.burn = 0;
      w.heart = 0; w.neb = 0.22; w.river = 0.12; w.spin = 0.5; w.drift = 0.7; w.pops = 0;
      enc = ENC_FAR;
    } else if (c === 'groove') {
      w.pops = after ? 0.7 : 0.12 + 0.4 * p; w.neb = 0.42; if (!after) { w.grow = 0.5 + 0.5 * p; w.heart = 0.5 + 0.14 * p; } // the young spiral grows out to its full size
    } else if (c === 'breakdown') {
      w.moon = 1; w.river = 1; w.neb = 0.5; w.spin = 0.8; w.waves = 0.5; w.heart = after ? 0.85 : 0.6; w.pops = 0;
      // in the second half of a long one the heart sets behind the moon, the logo with it, and rises again before the build
      // (by the track's own count, not by ours, which runs on through a cue back)
      const told = Math.max(0, num(s.beatsIn, 0)), q = clamp01(num(s.p, 0)), left = num(s.beatsLeft, NaN), len = left === left ? told + left : q > 0.02 ? told / q : 0;
      w.set = smooth(44, 72, len) * smooth(SET[0], SET[1], q) * (1 - smooth(SET[2], SET[3], q));
    } else if (c === 'build') {
      w.moon = 1; w.rise = p; w.river = 1 - 0.5 * p; w.neb = 0.55; w.spin = 0.8; w.heart = 0.6; w.gas = 0.5 + 0.7 * p; w.burn = Math.max(w.burn, 0.35 * p); w.pops = 0.4 * p;
      enc = encounterAt(p);
    } else if (c === 'drop') {
      w.merge = 1; w.burn = 1; w.gas = 1.3; w.blaze = 1; w.heart = 1.05; w.pops = 1; w.neb = 0.55; w.spin = 3.2; w.drift = 1.6; w.burst = 1.2; w.veil = 1;
      enc = ENC_HIT + (ENC_END * 0.74 - ENC_HIT) * (1 - Math.pow(1 - clamp01(inn / 16), 1.7));
    } else if (c === 'peak') {
      w.merge = 1; w.burn = 0.7; w.gas = 1.4; w.heart = 1.5; w.pops = 1; w.spin = 2.6 + 0.6 * more; w.drift = 1.3; w.burst = 0.22; w.veil = 1;
      w.fell = this.fallen(Math.max(0, num(s.beatsIn, 0)), s.beatsLeft); // (the track's own count: a cue back moves its phrases with it)
      w.pops = 0.6 + 0.6 * p; w.heart = (1.25 + 0.5 * p) * (1 - w.fell);
      enc = ENC_END * (0.74 + 0.1 * (1 - Math.exp(-inn / 40)) + 0.16 * p); // the tails draw out as long as it lasts
    } else {
      w.deep = 1; w.pops = 0; w.river = 0.12; w.neb = 0.4; w.waves = 0.3; w.drift = 0.15; w.spin = after ? 2 : 1;
    }
    return enc;
  }

  /** In a long peak the giant's heart falls in on itself, and the logo with it; what is left is light. On a phrase line it is there again. */
  private fallen(told: number, left: number | null | undefined): number {
    const b = told - Math.floor(told / FALL_EVERY) * FALL_EVERY - FALL_AT;
    if (b <= 0 || b >= FALL_LONG || (left !== null && left !== undefined && FALL_LONG - b > num(left, 0))) return 0;
    return smooth(0, 7, b) * (1 - smooth(FALL_LONG - 8, FALL_LONG - 3, b)); // (its size follows two beats behind)
  }

  /** The moon's place under the traveller, and the pose that floats over it. */
  private overMoon(f: Frame, g: Pose, lift: number, B: THREE.Vector3): Pose {
    const up0 = 1 - this.sink, az = MOON_AZ + 0.85 * up0 + 0.06 * Math.sin(this.tau * TAU / 150) - this.rotA, e0 = MOON_EL + 0.36 * up0 * up0;
    const ce = Math.cos(e0), t = f.t, u = this.u, far = MOON_D * (1 + 0.22 * up0);
    const a = this.anchor.set(Math.sin(az) * ce, Math.sin(e0), Math.cos(az) * ce).multiplyScalar(far);
    const F = this.ahead.copy(a).multiplyScalar(-1 / far);
    const side = this.side.crossVectors(F, UP).normalize();
    // the ground's own up leans against the galaxy's plane, so its disc crosses the sky aslant
    const up = u.uMoonU.value.crossVectors(side, F).multiplyScalar(Math.cos(MOON_LEAN)).addScaledVector(side, Math.sin(MOON_LEAN)).normalize();
    // the heart sets: the ground leans up before us, and we look on with it by the most of that
    const down = SET_BY * this.lv.set, on = 0.62 * down, dir = this.tmp3.copy(F).multiplyScalar(Math.cos(on)).addScaledVector(up, Math.sin(on));
    if (down > 0) up.multiplyScalar(Math.cos(down)).addScaledVector(F, -Math.sin(down)).normalize();
    u.uMoonE.value.crossVectors(F, up).normalize();
    u.uMoonN.value.crossVectors(up, u.uMoonE.value).normalize();
    const alt = MOON_ALT + 0.16 * Math.sin(t * 0.13);
    u.uMoonC.value.copy(a).addScaledVector(up, -(MOON_R + MOON_ALT));
    // we float: bowed to the moon, on a slow swell of our own, banking a little; it dies down towards the breakdown's end, so the build finds its own view
    const afloat = 1 - smooth(0.45, 0.85, this.sink);
    // look a little down and to the side, breathing
    const pitch = -0.13 - afloat * (MOON_BOW + 0.018 * Math.sin(t * 0.29 + 1)) + 0.022 * Math.sin(t * 0.17) + 0.05 * lift, yaw = 0.13 + 0.06 * Math.sin(t * 0.07) + 0.17 * smooth(0, 0.35, lift);
    const rise = alt - MOON_ALT + 4.2 * Math.pow(lift, 2.4);
    const p = this.tmp.copy(a).addScaledVector(up, rise).addScaledVector(F, 3.5 * lift * lift);
    g.at(p);
    const E = u.uMoonE.value;
    g.look.copy(dir).multiplyScalar(Math.cos(pitch) * Math.cos(yaw)).addScaledVector(E, Math.sin(yaw)).addScaledVector(up, Math.sin(pitch)).multiplyScalar(far).add(p);
    // as the other galaxy comes in the look goes to the space between the two hearts
    if (lift > 0) g.look.lerp(this.tmp2.copy(B).multiplyScalar(0.42), 0.3 * lift * lift * lift);
    g.up.copy(up).addScaledVector(E, afloat * 0.055 * Math.sin(t * 0.12)).normalize();
    g.fov = 52 + 9 * lift;
    return g;
  }

  /** On the way to the moon, and off it, it rides under our own view and comes up from below the frame: we sink down to it from anywhere, and never through it. */
  private carryMoon(pose: Pose, there: number): void {
    const u = this.u, at = this.moonPose.pos(this.tmp), now = pose.pos(this.tmp2), m = this.mat;
    this.q0.setFromRotationMatrix(m.lookAt(at, this.moonPose.look, this.moonPose.up));
    this.q1.setFromRotationMatrix(m.lookAt(now, pose.look, pose.up));
    const turn = this.q1.multiply(this.q0.invert());
    u.uMoonU.value.applyQuaternion(turn); u.uMoonE.value.applyQuaternion(turn); u.uMoonN.value.applyQuaternion(turn);
    u.uMoonC.value.sub(at).applyQuaternion(turn).add(now).addScaledVector(u.uMoonU.value, -13 * Math.pow(1 - there, 1.6));
  }

  update(f: Frame): void {
    const a = f.audio, s = f.story, lv = this.lv, u = this.u;
    const dt = Math.min(f.dt, 0.1);
    // Own journey clock: travel, unwrapped (the director wraps it at 4096)
    if (this.lastTravel !== this.lastTravel) this.lastTravel = f.travel;
    let dTr = f.travel - this.lastTravel;
    if (dTr < -1000) dTr += 4096;
    if (dTr < 0 || dTr > 50) dTr = 0;
    this.lastTravel = f.travel;
    this.tau += dTr;
    if (this.tau > 1e6) this.tau -= 1e6;
    if (this.lastBeats !== this.lastBeats) this.lastBeats = f.beats;
    const dB = Math.max(0, Math.min(4, num(f.beats - this.lastBeats, 0)));
    this.lastBeats = f.beats;
    const away = f.t - this.lastT;
    if (!(away >= 0 && away < 1.5)) { this.snap = true; this.wv.fill(0); this.hitAge = 1e4; }
    this.lastT = f.t;
    const first = this.snap;
    const intensity = Math.min(1.2, num(a.intensity, 0)), int1 = Math.min(1, intensity);
    const pulse = a.beat * intensity;
    // Its own move: how far into the core's light (its exit, or its entrance played backwards). 0 while no own
    // move plays; a pure function of the value, and what moves with it moves by rates, so it runs back cleanly.
    const coming = f.own && f.exit <= 0 ? 1 - f.arrive : 0;
    if (coming > 0 && (!this.wasComing || first)) this.begins = s.chapter === 'intro'; // through the dark, or out of the light: for the whole of it
    this.wasComing = coming > 0;
    const begins = this.begins, glow = !f.own ? 0 : f.exit > 0 ? f.exit : begins ? 0 : coming;
    const gk = glow * glow * (3 - 2 * glow);

    // ---- the chapter: where every number should stand, and the way there ----
    const c = s.chapter, hit = c === 'drop', changed = this.chapter !== c, told = Math.max(0, num(s.beatsIn, 0)), p = clamp01(num(s.p, 0));
    if (changed || first) { this.inn = told; this.far = p; }
    else {
      this.inn += dB;
      if (told > this.inn) this.inn += (told - this.inn) * (1 - Math.exp(-dB / 2)); // it was cued on: catch up
      this.far = p >= this.far ? p : mix(this.far, p, 1 - Math.exp(-dB / 24));
    }
    const beatsIn = this.inn, ph = clamp01(num(a.beatPhase, 0));
    // in the groove the kick is on every beat, but on many a track the ear misses it or hears it early: there it is the clock's
    const kick = c === 'groove' ? a.beat : a.kick;
    this.hitAge = Math.min(1e4, this.hitAge + dB);
    if (first) this.hitAge = hit ? told : c === 'peak' ? 16 + told : 1e4;
    else if (hit && changed && this.hitAge > 8) this.hitAge = told;
    else if (this.hitAge < 200) { // on the music's beat, also after a loop of an odd length
      let off = ph - (this.hitAge - Math.floor(this.hitAge));
      off -= Math.round(off);
      this.hitAge = Math.max(0, this.hitAge + off * (1 - Math.exp(-dB / 0.5)));
    }
    const encWant = this.chapterLevels(f, this.want), after = num(s.drops, 0) > 0;
    if (changed || first) {
      const moonNow = c === 'breakdown' || c === 'build', moonThen = this.chapter === 'breakdown' || this.chapter === 'build';
      // off the moon: we go on round the galaxy from where we are
      if (moonThen && !moonNow) { this.az = this.pose.az - this.cA.b; }
      this.from.copy(this.pose);
      const len = s.beatsLeft === null || s.beatsLeft === undefined ? Infinity : told + num(s.beatsLeft, 0);
      this.glideLen = Math.max(0.5, Math.min(GLIDE[c], 0.45 * len));
      this.glideIn = 0;
      this.chapter = c;
    }
    this.glideIn = Math.min(1, this.glideIn + dB / this.glideLen);
    if (first) this.glideIn = 1;
    const quick = hit ? 0.12 : 1.1; // beats: a drop changes everything at once
    // What follows the intro must not open in the dark: the spiral's light comes up in about a beat, while its stars still fall into
    // place, and what is left of the cloud keeps its glow (dark, its dust would only dim the spiral behind it)
    LEVELS.forEach((k) => {
      const slow = k === 'cloud' || k === 'form' || k === 'glow' ? (hit ? 0.2 : k === 'glow' && c !== 'intro' ? 12 : c === 'groove' ? (k === 'cloud' ? 1.9 : 2.8) : 1.6) : k === 'disc' && !hit ? 1 : k === 'moon' ? (hit ? 0.06 : 2.2) : k === 'deep' ? 6 : k === 'crack' ? 2 : k === 'veil' ? (hit ? 0.8 : 4) : k === 'burst' ? (hit ? 0.05 : 1.2) : k === 'blaze' ? (hit ? 0.12 : 1.6) : k === 'merge' || k === 'burn' ? (hit ? 0.3 : 5) : quick * (hit ? 1 : 1.8);
      lv[k] = first ? this.want[k] : mix(lv[k], this.want[k], 1 - Math.exp(-dB / slow));
    });
    if (this.want.moon > 0) lv.moon = first ? 1 : Math.max(this.moonWas, smooth(0, 0.8, this.glideIn)); // it is there before we are
    this.moonWas = lv.moon;
    const sunk = c === 'breakdown' ? this.far : 1;
    this.sink = first || (changed && lv.moon < 0.05) ? sunk : mix(this.sink, sunk, 1 - Math.exp(-dB / (c === 'breakdown' ? 5 : 4)));
    // The encounter: ours follows; the other galaxy never flies backwards in sight: it fades, and comes again from afar
    const kE = first ? 1 : 1 - Math.exp(-dB / (hit ? 0.35 : c === 'build' ? 0.8 : 5));
    const ours = after && c === 'build' ? ENC_END : Math.max(encWant, 0); // after a drop the giant stays whole: a new one comes for it
    this.encA = mix(this.encA, ours, first ? 1 : hit || ours >= this.encA ? kE : 1 - Math.exp(-dB / 3.5));
    const back = encWant < this.encB - 4 && encWant < ENC_HIT;
    const calm = after && c === 'breakdown'; // the other half of the tails sinks away before the next one rises
    const seen = encWant <= ENC_FAR + 0.01 || back || calm ? 0 : 1;
    this.bVis = first ? seen : mix(this.bVis, seen, 1 - Math.exp(-dB / (hit ? 0.15 : calm ? 9 : seen && c !== 'build' ? 4 : 0.9)));
    if (back) { if (this.bVis < 0.02 || first) { this.encB = encWant; this.bVis = 0; } }
    else this.encB = mix(this.encB, encWant, kE);

    // The galaxy turns as one piece (no winding up), dust flows along the arms; after a drop every kick shoves it on
    // wraps at five turns: the motes turn at 0.6x, so that is three whole turns of theirs (no jump)
    const shove = 1 + (lv.merge > 0.3 ? 2.2 * Math.pow(1 - ph, 3) * int1 - 0.55 * int1 : 0);
    this.rotA = (this.rotA + dTr * 0.0105 * lv.spin * shove + dt * 0.5 * gk) % (5 * TAU);
    u.uRotA.value = this.rotA;
    u.uFlow.value = (this.tau * 0.0016) % 1;

    // ---- the second galaxy ----
    const eB = this.encB, q = eB < 0 ? eB / ENC_FAR : 0;
    u.uBFar.value.set(B_FROM[0], B_FROM[1], B_FROM[2]).multiplyScalar(q * (0.45 + 0.55 * q));
    const B = heartAt(this.bAt, this.enc.path, eB).add(u.uBFar.value);
    const near = this.bVis * smooth(-1.5, 6, eB) * (1 - smooth(ENC_HIT, ENC_HIT + 1.5, eB));
    u.uTide.value.set(B.x, B.z, 0.5 * near, B.y);
    u.uBridge.value = smooth(0.1, 0.45, lv.rise) * this.bVis * smooth(0, 7.5, eB) * (1 - smooth(ENC_HIT - 0.5, ENC_HIT + 0.5, eB));
    const cr = Math.cos(this.rotA), sr = Math.sin(this.rotA);
    const turn = (v: THREE.Vector3): THREE.Vector3 => v.set(cr * v.x - sr * v.z, v.y, sr * v.x + cr * v.z);
    turn(B);
    const nB = turn(this.tmp.copy(this.enc.normalB)), xB = turn(this.tmp2.copy(this.enc.axisB)), yB = this.tmp3.crossVectors(xB, nB);
    this.mat.makeBasis(xB, yB, nB.multiplyScalar(-1)).scale(nB.setScalar(40)).setPosition(B);
    this.other.matrix.copy(this.mat);
    this.other.matrixWorldNeedsUpdate = true;
    const hurt = smooth(4, ENC_HIT + 3, eB);
    u.uOthI.value = this.bVis * (1 - smooth(ENC_HIT, ENC_HIT + 9, eB)) * 0.9;
    u.uOthTurn.value = 1.7 + eB * 0.11; u.uOthTear.value = hurt;
    u.uEncA.value = this.encA; u.uEncB.value = Math.max(0, eB); u.uBVis.value = this.bVis;
    u.uSpread.value = 1 + 0.055 * Math.max(0, this.encA - ENC_HIT);

    // ---- camera ----
    this.az += dTr * (TAU / 260) * lv.drift;
    const tr = this.tau, more = Math.min(2, Math.max(0, num(s.drops, 0) - 1));
    const views = lv.merge > 0.5 ? GIANT : VIEWS, vi = Math.floor(num(f.variant, 0));
    const view = views[((vi % views.length) + views.length) % views.length];
    if (first) { this.cD.set(view.d); this.cE.set(view.e); this.cF.set(view.fov); this.cR.set(view.roll); this.cA.set(view.az); this.cX.set(view.ox); this.snap = false; }
    const k = 1 - Math.exp(-dt * (0.35 + 0.25 * int1));
    const D = this.cD.step(view.d, k) * (1 + (c === 'peak' ? 0.3 * this.far : 0) * lv.merge) * (1 + 0.13 * Math.sin(tr * TAU / 96)), el = this.cE.step(view.e, k) * (1 + 0.15 * Math.sin(tr * TAU / 150));
    const ox = this.cX.step(view.ox, k), vf = this.cF.step(view.fov, k), roll = this.cR.step(view.roll, k) + 0.04 * Math.sin(f.t * 0.11), vaz = this.cA.step(view.az, k);
    const g = this.goal;
    if (c === 'breakdown' || c === 'build') this.moonPose.copy(this.overMoon(f, g, lv.rise, B));
    else {
      if (lv.moon > 0.003) this.overMoon(f, this.moonPose, lv.rise, B); // the moon we are leaving
      g.az = this.az + vaz; g.el = el; g.lr = Math.log(D); g.fov = vf;
      let rl = roll, off = ox;
      if (c === 'intro') {
        const p = this.far;
        g.lr = Math.log(mix(54, 40, smooth(0, 1, p))) + 0.05 * Math.sin(f.t * 0.09); g.el = 0.2 + 0.05 * Math.sin(f.t * 0.07); g.az = this.az; g.fov = 50; rl = 0.06 * Math.sin(f.t * 0.05); off = 0;
      } else if (hit) {
        const x = 1 - Math.pow(1 - clamp01(beatsIn / 16), 2.2);
        g.lr = Math.log(mix(40, 74, x)); g.el = mix(0.3, 0.8, x); g.az = this.az; g.fov = 58; rl = 0.12 * x; off = 0;
      } else if (c === 'outro') {
        const x = 1 - Math.exp(-beatsIn / 30);
        g.lr = mix(Math.log(80), Math.log(1500), x) + 0.05 * Math.sin(f.t * 0.05); g.el = mix(0.45, 0.62, x); g.az = this.az; g.fov = 50; rl = 0.1 * Math.sin(f.t * 0.04); off = 0;
      }
      g.look.set(Math.cos(g.az) * off, c === 'outro' || hit ? 0 : -0.4, -Math.sin(g.az) * off);
      g.up.set(Math.sin(rl), Math.cos(rl), 0).applyAxisAngle(UP, g.az).normalize();
    }
    const e = this.glideIn, w = hit ? 1 - Math.pow(1 - e, 3) : e * e * e * (e * (e * 6 - 15) + 10);
    const pose = this.pose.copy(first || w >= 1 ? g : this.from);
    if (w < 1 && !first) pose.toward(g, w);
    if (lv.moon > 0.003) this.carryMoon(pose, lv.moon);
    const show = this.dive.copy(pose);
    // its own exit: a fall into the heart, from wherever we are
    if (begins && coming > 0) show.lr += 0.5 * coming * coming;
    if (gk > 0) { show.lr = mix(pose.lr, Math.log(11.5 * Math.max(0.55, lv.heart)), gk); show.look.multiplyScalar(1 - gk); show.fov = mix(pose.fov, 74, gk * gk); }
    const cam = this.camera, cp = show.pos(cam.position);
    const D1 = cp.length();
    // the kick nudges us in; the build shakes; the hit kicks us back
    cp.multiplyScalar(1 - (0.02 + 0.01 * lv.merge) * kick * intensity * (1 - lv.moon));
    const shake = 0.05 * Math.pow(lv.rise, 3) + 1.5 * Math.exp(-this.hitAge * 0.9) * lv.blaze * (1 - Math.min(1, 4 * lv.moon)); // (never into the ground)
    if (shake > 1e-4) {
      const tt = f.t * 9;
      cp.x += shake * (Math.sin(tt * 1.3) + 0.6 * Math.sin(tt * 2.9 + 1)); cp.y += shake * (Math.sin(tt * 1.7 + 2) + 0.6 * Math.sin(tt * 3.1)); cp.z += shake * Math.sin(tt * 1.5 + 4);
    }
    cam.up.copy(show.up);
    cam.lookAt(show.look);
    const fov = Math.max(20, Math.min(100, show.fov - 1.5 * pulse * (1 - lv.moon) + 10 * num(a.dropFlash, 0)));
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    u.uCam.value.copy(cp);
    u.uDeepAt.value.copy(cp);
    u.uViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const tanH = Math.tan(cam.fov * Math.PI / 360);

    // ---- the logo faces the traveller, swaying a little so its sides catch the light ----
    const yaw = Math.atan2(cp.x, cp.z) + 0.16 * Math.sin(f.t * 0.23) * (1 - lv.blaze);
    const level = Math.atan2(cp.y, Math.sqrt(cp.x * cp.x + cp.z * cp.z));
    const pitch = level * mix(0.62, 1, lv.blaze) + 0.05 * Math.sin(f.t * 0.17) * (1 - 0.7 * lv.blaze);
    this.logo.rotation.set(-pitch, yaw, 0.03 * Math.sin(f.t * 0.13) * (1 - lv.blaze), 'YXZ');
    if (lv.moon > 0.01 || lv.blaze > 0.01) {
      // over the moon, and at the hit, it stands upright in the frame
      this.logo.quaternion.slerp(cam.quaternion, Math.max(0.75 * smooth(0, 1, lv.moon), lv.blaze));
    }
    // edge to edge: 0.94 of the frame, breathing out on the hit
    const size = Math.max(lv.heart, 0.58 * gk);
    const wide = 0.92 * 2 * D1 * tanH * cam.aspect / (2 * LOGO_HW) * (1 + 0.09 * Math.exp(-this.hitAge * 2.2) * smooth(0, 0.12, this.hitAge));
    const ls = Math.max(1e-3, Math.exp(mix(Math.log(Math.max(0.02, size)), Math.log(Math.max(0.02, wide)), lv.blaze))) * (1 + 0.012 * (this.breath - 1) + 0.02 * pulse);
    this.logo.scale.set(ls, ls, ls * mix(1, 0.3, lv.blaze)); // so large, its depth would push its ends off the screen
    if (lv.fell > 0) this.logo.rotateZ(2.4 * lv.fell * lv.fell); // it winds in
    this.logo.updateMatrixWorld();
    const m = this.logo.matrixWorld.elements;
    u.uLogoX.value.set(m[0], m[1], m[2]).normalize();
    u.uLogoY.value.set(m[4], m[5], m[6]).normalize();
    u.uLogoN.value.set(m[8], m[9], m[10]).normalize();
    u.uLogoHW.value = LOGO_HW * ls;
    u.uLogoOn.value = smooth(0.03, 0.4, size);
    this.logo.worldToLocal(u.uCamObj.value.copy(cp));

    // ---- music ----
    // a voice comes in steps from the decks: it swells and sinks here
    this.voice = first ? clamp01(num(s.vocal, 0)) : mix(this.voice, clamp01(num(s.vocal, 0)), 1 - Math.exp(-dt / 0.35));
    const voice = this.voice;
    // since the last hit, in beats (the drop is sixteen of them, then the peak goes on)
    const since = this.hitAge;
    const bang = Math.exp(-since * 0.55);
    // the hearts breathe with the pads (mid band), with a voice, and a little on their own
    const breathT = 0.8 + 0.45 * Math.min(1.4, a.mid) / 1.4 + 0.06 * Math.sin(f.t * 0.7) + 0.25 * voice;
    this.breath += (breathT - this.breath) * (1 - Math.exp(-dt / 0.45));
    u.uBreath.value = this.breath * (1 - 0.62 * lv.blaze * (1 - bang));
    // kicks lift the arms a touch (a lift, never a flash)
    this.lift += (0.85 + 0.2 * int1 + 0.28 * kick * intensity + 0.1 * pulse - this.lift) * (1 - Math.exp(-dt / 0.05));
    u.uArmLift.value = this.lift;
    u.uLift.value = 0.85 + 0.15 * int1 + 0.25 * pulse;
    u.uTw.value = Math.min(1, 0.15 + 0.9 * a.high);
    // every kick sends a wave out from the middle: beat n's stands in slot n mod 16, as strong as its kick was
    const pos = num(a.beatPos, 0), beat = Math.floor(pos), onBeat = beat !== this.wvBeat;
    if (beat !== this.wvBeat) {
      if (Math.abs(beat - this.wvBeat) > 16) this.wv.fill(0); // the music jumped: no waves of another place
      else for (let n = this.wvBeat + 1; n <= beat; n++) this.wv[((n % 16) + 16) % 16] = 0;
      if (beat < this.wvBeat) for (let n = beat; n <= this.wvBeat; n++) this.wv[((n % 16) + 16) % 16] = 0;
      this.wvBeat = beat;
    }
    const slot = ((beat % 16) + 16) % 16;
    if (ph < 0.6) this.wv[slot] = Math.max(this.wv[slot], Math.min(1, kick * intensity * (a.beatInBar === 0 ? 1.25 : 0.55)));
    u.uPulse.value = 64 + ((pos % 64) + 64) % 64;
    u.uWaveL.value = 6.5 + 2.5 * lv.merge;
    // a bright arc sweeps across the logo every two bars
    const count = num(a.beatIndex, 0) + ph;
    u.uSweep.value = -1.6 + (((count % 8) + 8) % 8) / 8 * 3.2;
    u.uSweepA.value = 0.45 + 0.5 * intensity;

    // ---- the first cloud: the next stars catch on a beat ----
    if (c === 'intro') {
      const n = litAt(this.far);
      if (changed || first) { this.lit = this.litFrom = told < 1 ? 0 : n; this.litBeat = pos; }
      else if (n > this.lit && onBeat) { this.litFrom = this.lit; this.lit = n; this.litBeat = beat; }
      u.uLit.value = this.lit; u.uLitFrom.value = this.litFrom; u.uLitAge.value = Math.max(0, pos - this.litBeat);
    } else {
      this.lit = first || hit ? LAMPS : Math.min(LAMPS, this.lit + dB * 22);
      u.uLit.value = u.uLitFrom.value = this.lit; u.uLitAge.value = 100;
    }
    u.uKickNow.value = kick * int1;
    u.uCloud.value = Math.max(0, (lv.cloud - 0.03) / 0.97); // the last wisps are not worth a march of their own
    u.uCloudGlow.value = lv.glow * (0.75 + (0.35 + 0.65 * lv.disc) * kick * int1 + 0.3 * voice); // the groove's first kicks light the dust that is left
    u.uForm.value = lv.form > 0.998 ? 1 : lv.form;
    u.uBorn.value = lv.born > 1.05 ? 1.1 : lv.born;
    u.uSwirl.value = lv.form * 2.6; u.uFlat.value = mix(1, 0.24, smooth(0, 1, lv.form));
    u.uThick.value = mix(4.5, 1, smooth(0.2, 1, lv.form));
    u.uDisc.value = lv.disc / Math.sqrt(u.uThick.value); // no brighter while it is still thick: its heart would outshine the logo
    for (let i = 0; i < LIT_DUST; i++) {
      const L = this.lampAt[i], v = this.cloudAt(this.tmp, L.p, L.r, u.uForm.value);
      turn(v);
      const age = u.uLitAge.value;
      const on = u.uCloud.value <= 0 ? 0 : i < u.uLitFrom.value ? 1 : i < u.uLit.value ? smooth(0, 0.12, age) * (1 + 2.6 * Math.exp(-age * 1.1)) : 0;
      // on a beat in the intro; when the cloud goes they come up softly
      this.lampOn[i] = first ? on : mix(this.lampOn[i], on, 1 - Math.exp(-dB / (c === 'intro' ? 0.03 : 2)));
      u.uLamp.value[i].set(v.x, v.y, v.z, this.lampOn[i] * mix(1.5, 1.2, lv.glow) * (1.15 + 0.9 * kick * int1) * (i ? 0.6 + 0.6 * L.r[2] : 1.5));
    }

    this.colours(f, first, dt, bang, voice);

    // ---- moon, rocks, burst, rings, the deep ----
    const heart = this.tmp.copy(u.uMoonC.value).addScaledVector(u.uMoonU.value, MOON_R); // where we stand on it
    u.uSunA.value.copy(heart).multiplyScalar(-1).normalize();
    // the ground's light comes in a little higher than the heart stands, or every hollow would be black; it swings slowly
    u.uSunA.value.addScaledVector(u.uMoonU.value, 0.03 + 0.15 * this.sink + 0.36 * lv.set + 0.02 * Math.sin(tr * TAU / 70)).normalize();
    const toB = this.tmp2.copy(B).sub(heart), dBm = toB.length();
    u.uSunB.value.copy(toB).multiplyScalar(1 / Math.max(1, dBm)).addScaledVector(u.uMoonU.value, 0.14).normalize();
    u.uSunBCol.value.multiplyScalar(this.bVis * Math.min(2.4, 2600 / (dBm * dBm)) * (1 - smooth(ENC_HIT, ENC_HIT + 6, eB)));
    const gx = tr * 0.021 + f.t * 0.006, gy = tr * 0.034 + f.t * 0.010, from = GROUND_FROM[num(f.story.drops, 0) % 2];
    if (first || lv.moon <= 0.003) this.groundFrom.set(from.x - gx, from.y - gy);
    u.uMoonAt.value.set((((this.groundFrom.x + gx) % GROUND_WRAP) + GROUND_WRAP) % GROUND_WRAP, (((this.groundFrom.y + gy) % GROUND_WRAP) + GROUND_WRAP) % GROUND_WRAP);
    u.uCrack.value = lv.crack * (0.75 + 0.35 * kick * int1 + 0.2 * Math.sin(f.t * 0.6));
    u.uRise.value = lv.rise * 1.02; u.uRockT.value = f.t;
    this.fly(f, dB, first, pos);
    u.uSince.value = since; u.uBurst.value = lv.burst;
    u.uMetBeat.value = ((pos % 192) + 192) % 192; u.uMeteors.value = lv.moon * lv.moon * (1 - 0.8 * lv.rise);
    u.uRays.value = lv.blaze * (0.42 + 0.35 * kick * int1 + 0.12 * bang);
    const bar = 4 * clamp01(num(a.barPhase, 0));
    u.uShock.value.set(0.02 + 0.98 * (1 - Math.exp(-since * 0.17)), 1.25 * Math.exp(-since * 0.3), 0.03 + bar * 0.19, 0.4 * lv.merge * int1 * Math.exp(-bar * 0.75) * smooth(0, 0.08, bar) * (1 - lv.deep));
    u.uPops.value = lv.pops * (0.4 + 0.6 * int1); u.uPopBeat.value = ((count % 8) + 8) % 8;
    u.uDeep.value = lv.deep; u.uBeacon.value = lv.deep * smooth(180, 900, D1);
    u.uTails.value = lv.merge; u.uGrow.value = lv.grow;
    u.uMerge.value = lv.merge; u.uBurn.value = lv.burn + 0.25 * bang;
    // the logo blazes against a darker galaxy, whose torn arms come up behind it as the drop goes on; over the moon it is quieter
    u.uDim.value = (1 - lv.blaze * (0.6 - 0.8 * smooth(0, 14, since))) * (1 - 0.36 * lv.moon * (1 - lv.rise)) * (1 - 0.5 * lv.fell); // (nothing stands before the bare heart, so it is less)
    // (from the moon one looks along the tails' sheets: large flat shards, where the stars alone tell it better)
    u.uVeil.value = 0.9 * lv.veil * (1 + 0.35 * kick * int1) * (1 - 0.9 * lv.moon) * (1 - 0.6 * lv.fell); u.uWaveI.value = lv.waves; u.uShade.value = u.uLogoOn.value;
    u.uCrackCol.value.copy(this.colOth).lerp(WHITE, 0.25).multiplyScalar(1.1);
    u.uNebI.value = lv.neb * (1 + 0.25 * voice + 0.15 * more); u.uRiver.value = lv.river * (1 + 0.5 * voice);
    this.farLift.value = 0.9 + 3.6 * lv.river * lv.moon + 0.5 * voice;

    // ---- the core's light ----
    u.uFlood.value = gk * gk;
    const hp = this.tmp3.set(0, 0, 0).applyMatrix4(u.uViewProj.value);
    u.uHeart.value.set(Math.max(-2, Math.min(2, num(hp.x, 0))) * 0.5 * cam.aspect, Math.max(-2, Math.min(2, num(hp.y, 0))) * 0.5);

    // pixel scales for the point sprites and the volume's texture level
    const resY = U.uRes.value.y;
    u.uPx.value = resY / 1080;
    u.uProj.value = resY / (2 * tanH);
    u.uPixAng.value = 2 * tanH / resY;
    // small stars on black would fall into red, green and blue at the edges on every kick; there are such stars in every chapter
    this.split = mix(0.35, 0.2, Math.max(lv.deep, lv.cloud, lv.moon));
    this.bloom = 0.6 + 0.12 * lv.cloud + 0.1 * lv.moon - 0.3 * lv.blaze * (1 - bang);

    // only what is in the picture is drawn
    const P = this.parts;
    P.cloud.visible = u.uCloud.value > 0;
    P.disc.visible = u.uDisc.value > 0.004;
    P.other.visible = u.uOthI.value > 0.003;
    P.moon.visible = lv.moon > 0.003;
    for (let k = 0; k < 8; k++) P['rocks ' + k].visible = lv.moon > 0.003 && lv.rise > 0.003;
    P.probe.visible = this.passed >= 0;
    P.spark.visible = P.probe.visible && u.uSpark.value > 0.003;
    P.meteors.visible = u.uMeteors.value > 0.003;
    P.veils.visible = u.uVeil.value > 0.003;
    P.rays.visible = u.uRays.value > 0.003;
    P.burst.visible = u.uBurst.value > 0.003;
    P.shock.visible = u.uShock.value.y > 0.003 || u.uShock.value.w > 0.003;
    P.deep.visible = lv.deep > 0.003;
    P.beacon.visible = u.uBeacon.value > 0.003;
    P.gas.visible = lv.gas > 0.01 && lv.form > 0.5;
    P.logo.visible = u.uLogoOn.value > 0.001;
    P.flood.visible = u.uFlood.value > 0;
    this.gasProj.value = u.uProj.value / 2;
    this.drawSoft(first);
  }

  /**
   * Voyager glides past us while we float over the moon: in from the right, near, then away into the galaxy, turning as it
   * goes. It rides on the moon's frame, so it comes and goes with it. It begins only where there is time for it.
   * On its first beat all of it, its long boom too, is still beyond the picture's right edge; on its last nothing is left of it.
   */
  private fly(f: Frame, dB: number, first: boolean, pos: number): void {
    const s = f.story, u = this.u, left = s.beatsLeft === null || s.beatsLeft === undefined ? Infinity : num(s.beatsLeft, 0);
    const due = Math.max(this.inn, num(s.beatsIn, 0)) % PASS_EVERY - PASS_AT, calm = s.chapter === 'breakdown', time = calm && due >= 0 && due < 40 && left > PASS_LEFT;
    // After a cue on it is behind. While nothing of it is in the picture yet it turns back when there is no time for it any more;
    // else it hurries, but only where it is far enough off: never faster across the picture than it comes in
    if (calm) this.late = Math.max(0, due - this.passed);
    if (first || this.lv.moon <= 0.003 || this.passed >= PASS || (this.passed < PASS_SEEN && calm && !time)) this.passed = -1;
    else if (this.passed >= 0) {
      const more = Math.min(this.late, 2.8 * dB * smooth(8, 26, this.passed));
      this.late -= more;
      this.passed = Math.min(PASS, this.passed + dB + more);
    }
    if (this.passed < 0 && this.lv.moon > 0.003 && time && this.glideIn > 0.8) this.passed = 0; // (not while we are still coming down to the moon)
    if (this.passed < 0) return;
    const q = this.passed / PASS, r = 1 - q, r4 = r * r * r * r, come = r4 * r4 * r * r;
    const ang = 0.40 + 0.72 * r4 + 0.3 * come - 0.64 * smooth(0.28, 0.62, q), far = 3.2 + 2 * q + 46 * Math.pow(q, 7) + 6 * come, el = -0.07 + 0.11 * q;
    const E = u.uMoonE.value, N = u.uMoonN.value, U1 = u.uMoonU.value, m = this.mat, at = this.tmp, size = PROBE * smooth(1, 0.94, q);
    at.copy(u.uMoonC.value).addScaledVector(U1, MOON_R + MOON_ALT + far * Math.sin(el)).addScaledVector(E, far * Math.cos(el) * Math.sin(ang)).addScaledVector(N, far * Math.cos(el) * Math.cos(ang));
    // its dish looks up and back over its shoulder; round that it turns
    const Z = this.tmp2.copy(U1).multiplyScalar(0.80).addScaledVector(N, -0.42).addScaledVector(E, -0.38).normalize(), X = this.tmp3.crossVectors(N, Z).normalize(), Y = this.side.crossVectors(Z, X);
    // it shows us the record first, near; then it goes by before the heart: for some beats the logo stands behind its dish
    const turn = 4.5 - this.passed * TAU / 110, c = Math.cos(turn), k = Math.sin(turn), px = X.x, py = X.y, pz = X.z;
    X.multiplyScalar(c).addScaledVector(Y, k); Y.multiplyScalar(c); Y.x -= k * px; Y.y -= k * py; Y.z -= k * pz;
    m.makeBasis(X, Y, Z);
    const sun = u.uSunA.value;
    u.uProbeSun.value.set(sun.dot(X), sun.dot(Y), sun.dot(Z));
    const rn = this.ahead.set(RECORD_N[0], RECORD_N[1], RECORD_N[2]).transformDirection(m), rec = u.uSparkAt.value.set(RECORD_AT[0], RECORD_AT[1], RECORD_AT[2]);
    m.scale(this.tmp2.setScalar(size)).setPosition(at);
    this.probe.matrix.copy(m);
    this.probe.matrixWorldNeedsUpdate = true;
    rec.applyMatrix4(m);
    const beat = num(f.audio && f.audio.beat, 0), sees = this.tmp2.copy(this.camera.position).sub(rec).normalize().dot(rn);
    u.uRecord.value.set((((pos % 8) + 8) % 8) * TAU / 8, beat);
    u.uSpark.value = smooth(0.25, 0.75, sees) * (0.12 + 0.88 * beat) * smooth(1, 0.9, q);
    u.uSparkR.value = 0.34 / Math.max(2, far);
  }

  /** The soft layers that are in the picture; all of them on a first frame, so that none is new to the GPU later in the show. */
  private drawSoft(all: boolean): void {
    const r = pageRenderer;
    if (!r) return; // a test: no page, no picture
    const back = r.getRenderTarget();
    r.setClearColor(0x000000, 1);
    for (const k in this.soft) {
      if (!all && !this.parts[k].visible) continue;
      r.setRenderTarget(this.soft[k].target);
      r.clear();
      r.render(this.soft[k].scene, this.camera);
    }
    r.setRenderTarget(back);
  }

  /** The graphs it draws by itself: the page makes them ready with the rest (warmup.ts). */
  passScenes(): THREE.Scene[] { return Object.keys(this.soft).map((k) => this.soft[k].scene); }

  /** The place of a star of the disc in the first cloud (inCloud() of the shaders). */
  private cloudAt(out: THREE.Vector3, p: THREE.Vector3, r: number[], k: number): THREE.Vector3 {
    if (k >= 1) return out.copy(p);
    const v = 1 - k, a = r[0] * 6.2832 + r[3] * 9, z = r[1] * 2 - 1, rr = 0.25 + 0.75 * Math.sqrt(r[2]), s = Math.sqrt(Math.max(1 - z * z, 0));
    const turn = v * v * (1.2 + 26 / (6 + Math.hypot(p.x, p.z)));
    const x = mix(p.x, Math.cos(a) * s * 27 * rr, v * v), y = mix(p.y, z * 12 * rr, v), zz = mix(p.z, Math.sin(a) * s * 24 * rr, v * v);
    const ct = Math.cos(turn), st = Math.sin(turn);
    return out.set(ct * x + st * zz, y, -st * x + ct * zz);
  }

  /** Which palette colour paints what: changes every four phrases, and after a drop the other galaxy's colour is in everything. */
  private colours(f: Frame, first: boolean, dt: number, bang: number, voice: number): void {
    const u = this.u, C = f.colors, a = f.audio, lv = this.lv, pulse = a.beat * Math.min(1.2, num(a.intensity, 0));
    this.route = ((Math.floor(num(f.variant, 0) / 4) % 3) + 3) % 3;
    const kc = first ? 1 : 1 - Math.exp(-dt * 1.5);
    const armSrc = this.route === 1 ? C.c : C.b, othSrc = this.route === 1 ? C.b : C.c, knotSrc = this.route === 1 ? C.b : this.route === 2 ? C.a : C.c;
    this.colArm.lerp(atLum(this.tc, armSrc, 0.5), kc);
    this.colKnot.lerp(atLum(this.tc, knotSrc, 0.5), kc);
    atLum(this.tc, othSrc, 0.5); atLum(this.tc2, armSrc, 0.5);
    const alike = 1 - smooth(0.16, 0.5, Math.abs(this.tc.r - this.tc2.r) + Math.abs(this.tc.g - this.tc2.g) + Math.abs(this.tc.b - this.tc2.b));
    this.colOth.lerp(this.tc.lerp(atLum(this.tc2, C.a, 0.72).lerp(WHITE, 0.25), 0.85 * alike), kc);
    this.colNeb.lerp(atLum(this.tc, this.route === 2 ? C.b : C.c, 0.4), kc);
    u.uArmCol.value.copy(this.colArm);
    u.uFarArm.value.copy(this.colArm).lerp(this.colOth, 0.25 + 0.6 * lv.merge);
    u.uKnotCol.value.copy(this.colKnot);
    atLum(u.uCoreCol.value, C.a, 0.7);
    atLum(this.tc2, C.b, 0.6);
    u.uRingCol.value.copy(u.uCoreCol.value).lerp(this.tc2, 0.6);
    u.uBulgeCol.value.copy(u.uCoreCol.value).lerp(this.colArm, 0.5);
    u.uDustCol.value.copy(u.uCoreCol.value).lerp(this.colKnot, 0.4).multiplyScalar(0.5);
    u.uNebA.value.copy(this.colNeb).multiplyScalar(0.22);
    u.uNebB.value.copy(this.colArm).lerp(this.colNeb, 0.5).multiplyScalar(0.3);
    u.uRiverCol.value.copy(u.uCoreCol.value).lerp(this.colArm, 0.55).multiplyScalar(0.27);
    atLum(u.uStarA.value, C.a, 0.9).lerp(WHITE, 0.35);
    atLum(u.uStarB.value, this.colArm, 0.9).lerp(WHITE, 0.3);
    atLum(u.uStarC.value, this.colKnot, 0.7);
    atLum(u.uStarD.value, this.colOth, 0.8).lerp(WHITE, 0.12);
    // the other galaxy
    u.uOthArm.value.copy(this.colOth).multiplyScalar(1.0);
    u.uOthCore.value.copy(u.uCoreCol.value).lerp(this.colOth, 0.45);
    u.uOthKnot.value.copy(this.colOth).lerp(WHITE, 0.5);
    // the cloud: cold until its stars warm it
    u.uCloudCold.value.copy(this.colNeb).lerp(this.colArm, 0.35).multiplyScalar(0.0055);
    u.uCloudEdge.value.copy(this.colArm).multiplyScalar(0.0026);
    u.uCloudWarm.value.copy(this.colOth).lerp(this.colArm, 0.4).multiplyScalar(0.05);
    for (let i = 0; i < LIT_DUST; i++) {
      const src = i % 3 === 0 ? u.uCoreCol.value : i % 3 === 1 ? this.colArm : this.colOth;
      u.uLampCol.value[i].copy(src).lerp(u.uCoreCol.value, 0.25);
    }
    // the moon: rock takes the hearts' light; a little of the sky's in its shadows
    u.uSunACol.value.copy(u.uCoreCol.value).lerp(this.colArm, 0.12).lerp(WHITE, 0.45).multiplyScalar(0.62 * (0.85 + 0.12 * this.breath));
    u.uSunBCol.value.copy(this.colOth).lerp(WHITE, 0.25);
    u.uSkyCol.value.copy(this.colArm).lerp(this.colNeb, 0.5).lerp(WHITE, 0.12).multiplyScalar(0.07 + 0.03 * voice);
    u.uShockCol.value.copy(u.uCoreCol.value).lerp(this.colOth, 0.35); u.uShockCol2.value.copy(this.colArm).lerp(this.colOth, 0.5);
    atLum(u.uDeepA.value, C.a, 0.75); atLum(u.uDeepB.value, C.b, 0.55).lerp(WHITE, 0.15); atLum(u.uDeepC.value, C.c, 0.5).lerp(WHITE, 0.1);
    // the logo: white-hot, tinted by the palette's brightest colour
    atLum(this.tc, C.a, 1).lerp(WHITE, 0.3);
    u.uFaceCol.value.copy(this.tc);
    u.uGlow.value = 0.46 + 0.4 * Math.max(0, this.breath - 0.8) + 0.08 * pulse;
    u.uRimCol.value.copy(this.tc).lerp(WHITE, 0.4).multiplyScalar(2.2);
    u.uBlaze.value = lv.blaze;
    u.uInA.value.copy(this.colNeb).multiplyScalar(0.9);
    u.uInB.value.copy(this.colArm).lerp(this.colOth, 0.3);
    u.uEnvBand.value.copy(this.colArm).lerp(u.uCoreCol.value, 0.35).multiplyScalar(0.9);
    atLum(u.uFloodCol.value, C.a, 1).lerp(WHITE, 0.2).multiplyScalar(0.72);
    u.uSideCol.value.copy(this.colArm).multiplyScalar(0.8);
    atLum(u.uSweepCol.value, C.b, 1.2).lerp(WHITE, 0.3);
    // the soft sprites
    const b = this.blob;
    b.knots.uBlobA.value.copy(this.colKnot).multiplyScalar(1.6); b.knots.uBlobB.value.copy(this.colKnot).lerp(WHITE, 0.4).multiplyScalar(1.6); b.knots.uBlobC.value.copy(this.colOth).lerp(WHITE, 0.3).multiplyScalar(1.6);
    b.knots.uGain.value = (0.9 + 0.3 * pulse) * smooth(0.5, 1, lv.form) * (1 + 0.8 * lv.burn);
    b.gas.uBlobA.value.copy(this.colArm); b.gas.uBlobB.value.copy(this.colArm).lerp(u.uCoreCol.value, 0.4); b.gas.uBlobC.value.copy(this.colOth);
    b.gas.uGain.value = lv.gas * 0.0062 * (1 + 0.25 * pulse + 1.2 * bang);
    b.globs.uBlobA.value.copy(u.uStarA.value).multiplyScalar(0.8); b.globs.uBlobB.value.copy(b.globs.uBlobA.value);
    b.globs.uGain.value = lv.disc;
    b.galaxies.uBlobA.value.copy(this.colNeb).lerp(WHITE, 0.5); b.galaxies.uBlobB.value.copy(u.uStarA.value);
    b.galaxies.uGain.value = 0.8 * (1 - lv.deep);
    b.motes.uBlobA.value.copy(this.colArm); b.motes.uBlobB.value.copy(this.colNeb).lerp(WHITE, 0.3);
    b.motes.uGain.value = 0.18 + 0.1 * a.high;
  }

  resize(w: number, h: number): void {
    for (const k in this.soft) {
      const q = this.soft[k].fine ? Math.min(1, FINE / Math.max(1, h)) : 0.5;
      this.soft[k].target.setSize(Math.max(1, Math.ceil(w * q)), Math.max(1, Math.ceil(h * q)));
    }
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }
}
