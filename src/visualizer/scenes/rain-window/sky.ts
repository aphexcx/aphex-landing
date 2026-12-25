// The sky and what stands against it: three photographed skies (a storm, clouds that break, a fair day) between which the
// weather goes, the sun, the lightning in the clouds, the word in them; the far shore; and, up in the storm, the clouds we
// fly between, marched through a tiling 3D noise.
//
// It draws two things: the backdrop of the picture outside, and the MIRROR, the same backdrop on a sheet that does not turn
// with the camera (x -1.36..1.36, y -0.02..0.98 in the plane one unit ahead), with mipmaps: what the lake shows.

import * as THREE from 'three';
import { U } from '../../scene';
import { ease } from '../kit';
import { alone, c01, FULL_VS, full, hash, Kit, lerp, mat, Now, OVER, Part, PLAIN, target } from './contract';

/** The sheet of sky the clouds are drawn on, in the plane one unit ahead: half its width, its lowest and highest. */
export const SKY_W = 1.3, SKY_LO = -0.02, SKY_HI = 0.98;
/** Up in the clouds the sheet hangs this much lower: there they are below us too. */
export const SINK = 0.48;
// ---------------------------------------------------------------------------
// The clouds' noise: a small tiling block, once for the page

let puffs: THREE.Data3DTexture | null = null;
/** 64^3, tiling. Red: billows (smooth noise swollen by round cells); green: fine round cells, to eat into the edges. */
function cloudNoise(): THREE.Data3DTexture {
  if (puffs) return puffs;
  const N = 64, data = new Uint8Array(N * N * N * 2);
  const cells = function (n: number, salt: number): (x: number, y: number, z: number) => number {
    const pt = new Float32Array(n * n * n * 3);
    for (let i = 0; i < pt.length; i++) pt[i] = hash(i * 0.731 + salt);
    return function (x, y, z) {
      const cx = Math.floor(x * n), cy = Math.floor(y * n), cz = Math.floor(z * n), fx = x * n, fy = y * n, fz = z * n;
      let best = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const o = (((cz + k + n) % n) * n * n + ((cy + j + n) % n) * n + (cx + i + n) % n) * 3;
        const dx = cx + i + pt[o] - fx, dy = cy + j + pt[o + 1] - fy, dz = cz + k + pt[o + 2] - fz, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      return 1 - Math.min(1, Math.sqrt(best));
    };
  };
  const smooth = function (n: number, salt: number): (x: number, y: number, z: number) => number {
    const v = new Float32Array(n * n * n);
    for (let i = 0; i < v.length; i++) v[i] = hash(i * 1.137 + salt);
    const at = function (x: number, y: number, z: number): number { return v[(z % n) * n * n + (y % n) * n + x % n]; };
    return function (x, y, z) {
      const X = Math.floor(x * n), Y = Math.floor(y * n), Z = Math.floor(z * n), a = ease(x * n - X), b = ease(y * n - Y), c = ease(z * n - Z);
      const row = function (j: number, k: number): number { return lerp(at(X, j, k), at(X + 1, j, k), a); };
      return lerp(lerp(row(Y, Z), row(Y + 1, Z), b), lerp(row(Y, Z + 1), row(Y + 1, Z + 1), b), c);
    };
  };
  const s1 = smooth(4, 1.3), s2 = smooth(8, 7.7), s3 = smooth(16, 3.9), c1 = cells(4, 2.1), c2 = cells(8, 5.3), c3 = cells(16, 9.1);
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 2) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, w = (z + 0.5) / N;
    const fine = c2(u, v, w), finer = c3(u, v, w);
    const soft = 0.55 * s1(u, v, w) + 0.3 * s2(u, v, w) + 0.15 * s3(u, v, w), round = 0.6 * c1(u, v, w) + 0.28 * fine + 0.12 * finer;
    data[o] = 255 * c01((0.5 * soft + 0.62 * round - 0.2) * 1.45);
    data[o + 1] = 255 * c01(0.6 * fine + 0.4 * finer);
  }
  puffs = new THREE.Data3DTexture(data, N, N, N);
  puffs.format = THREE.RGFormat;
  puffs.wrapS = puffs.wrapT = puffs.wrapR = THREE.RepeatWrapping;
  puffs.minFilter = THREE.LinearMipmapLinearFilter;
  puffs.magFilter = THREE.LinearFilter;
  puffs.generateMipmaps = true;
  puffs.unpackAlignment = 1;
  puffs.needsUpdate = true;
  return puffs;
}
// The clouds, on the sheet of sky: red the sun in them, green the sky's own light, blue how thin they are
// (the light that comes through all of them), alpha what is seen through them.
const CLOUD_FS = /* glsl */ `
uniform highp sampler3D uPuffs;
varying vec2 vUv;
#define H0 1.0
#define H1 2.3
#define EYE vec2(0.0, 1.62 * uAloft.x)
float dens(vec3 p, float lod) {
  float h = (p.y - H0) / (H1 - H0);
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = p * 0.20 + vec3(uAir.w, 0.0, uAir.w * 0.35 - uAloft.y);
  float big = textureLod(uPuffs, q * 0.31 + 0.37, lod).r;
  vec2 n = textureLod(uPuffs, q, lod).rg;
  float fine = textureLod(uPuffs, q * 3.1 + vec3(0.0, uAir.z * 0.004, 0.0), lod + 1.0 - uAloft.x).g;
  float cover = uSky.y + 0.55 * (big - 0.5);
  // up in them there is a way through, and it winds
  cover -= uAloft.x * 0.75 * exp(-dot(p.xy - EYE, p.xy - EYE) * 5.0) * (0.8 + 0.4 * sin(p.z * 1.7));
  // the break: the clouds stand back round the line to the sun
  vec3 hole = vec3(uSunAt.x, uSunAt.y, -1.0) * (p.y / max(uSunAt.y, 0.05));
  float away = length((p.xz - hole.xz) * vec2(1.0, 0.42));
  cover -= 1.3 * uSunAt.w * exp(-sq(away / (0.35 + 1.9 * uSunAt.w)));
  float d = n.r - (1.0 - cover);
  d *= smoothstep(0.0, 0.10, h) * smoothstep(1.0, mix(0.35, 0.8, uSky.w), h);
  d -= (1.0 - fine) * mix(mix(0.30, 0.16, uSky.w) * (0.35 + h), 0.42, uAloft.x);
  return clamp(d * mix(3.2, 5.5, uAloft.x), 0.0, 1.0);
}
void main() {
  float air = uAloft.x;
  vec2 q = vec2((vUv.x - 0.5) * 2.0 * SKY_W, mix(SKY_LO, SKY_HI, vUv.y) - SINK * air);
  vec3 d = normalize(vec3(q.x, air > 0.01 ? q.y : max(q.y, 0.014), -1.0)), s = normalize(vec3(uSunAt.x, max(uSunAt.y, 0.25), -1.0));
  if (abs(d.y) < 0.002) d.y = 0.002;
  float ta = (H0 - EYE.y) / d.y, tb = (H1 - EYE.y) / d.y, t0 = max(min(ta, tb), 0.0), t1 = min(max(ta, tb), t0 + mix(10.0, 7.5, air));
  if (t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 1.0, 1.0); return; }
  vec3 bolt = vec3(uBolt.x * 2.4, EYE.y + (uBolt.y - 0.2) * 2.4, -2.4);
  float flash = 0.0;
  const int N = 40;
  float ds = (t1 - t0) / float(N), t = t0 + ds * dither(gl_FragCoord.xy), T = 1.0, lod = log2(max(t0 * 0.09, 1.0));
  float along = max(dot(d, s), 0.0), ph = 0.55 + 1.9 * pow(along, 10.0) + 2.5 * pow(along, 90.0);
  vec3 o = vec3(0.0);
  float deep = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 p = d * t + vec3(EYE, 0.0);
    float de = dens(p, lod) * mix(1.0, smoothstep(0.15, 1.2, t), air);
    if (de > 0.004) {
      float h = (p.y - H0) / (H1 - H0);
      float od = 0.16 * dens(p + s * 0.16, lod) + 0.34 * dens(p + s * 0.45, lod) + 0.75 * dens(p + s * 1.0, lod + 1.0);
      float up = dens(p + vec3(0.0, 0.22, 0.0), lod + 1.0), under = dens(p - vec3(0.0, 0.16, 0.0), lod);
      float a = 1.0 - exp(-de * ds * 7.0);
      float sun = (0.75 * exp(-od * 5.0) + 0.25 * exp(-od * 1.4)) * ph;
      float amb = (0.25 + 0.75 * h) * (1.0 - 0.6 * up);
      deep += de * ds * abs(d.y) * (1.0 + 0.8 * under);
      o.rg += T * a * vec2(sun, amb);
      flash += T * a * (0.25 + 0.75 * exp(-under * 2.0)) / (1.0 + 2.2 * dot(p - bolt, p - bolt));
      T *= 1.0 - a;
      if (T < 0.02 && (uSky.w < 0.3 || air > 0.9)) break;            // (a storm's undersides are lit by what comes through all of it)
    }
    t += ds;
  }
  float far = exp(-max(t0 - 6.0, 0.0) * 0.035);   // towards the horizon they go into the haze
  gl_FragColor = vec4(mix(vec2(0.35, 0.5) * (1.0 - T), o.rg, far), mix(mix(0.45, exp(-deep * 2.3), 0.35 + 0.65 * far), flash, air), T);
}`;

/** skyAt(q), vista(q): what is seen in the direction q (the plane one unit ahead), without the land on our side. */
const SKY = /* glsl */ `
uniform sampler2D uClouds, uSdf, uStorm, uBroken, uFair, uFar, uFarN;
uniform vec4 uCloudWord; // the word in the storm: where, how wide, its light
/** The march begins each pixel's steps a little further on than the next one's (dither): the mean of three by three has all of them, and no comb. */
vec4 cloudAt(vec2 q) {
  vec2 u = vec2(q.x / (2.0 * SKY_W) + 0.5, (q.y + SINK * uAloft.x - SKY_LO) / (SKY_HI - SKY_LO)), e = 1.0 / vec2(textureSize(uClouds, 0));
  vec4 c = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += textureLod(uClouds, u + e * vec2(x, y), 0.0);
  return c / 9.0;
}
/** The word where it stands in the clouds, its edges as torn as theirs. */
vec3 cloudWord(vec2 q) {
  if (uCloudWord.w < 0.002) return vec3(0.0);
  vec2 u = (q - uCloudWord.xy) / uCloudWord.z;
  u += 0.030 * (vec2(fbm(q * 13.0 + uAir.z * 0.10), fbm(q * 13.0 + 40.0 - uAir.z * 0.08)) - 0.47);
  if (abs(u.x) > 1.2 || abs(u.y) > 0.36) return vec3(0.0);
  vec2 at = clamp(vec2(u.x * 0.5 + 0.5, u.y * 2.0 + 0.5), 0.004, 0.996);
  float e = (texture2D(uSdf, at).r - 0.5) * 0.25 + max(abs(u.x) - 1.0, 0.0) + max(abs(u.y) - 0.25, 0.0);
  float in_ = smoothstep(0.014, -0.016, e), halo = exp(-max(e, 0.0) * 16.0) * smoothstep(1.2, 1.0, abs(u.x)) * smoothstep(0.36, 0.25, abs(u.y));
  return mix(uGlow, vec3(1.0), 0.35) * uCloudWord.w * (in_ * (0.62 + 0.75 * fbm(q * 26.0 + uAir.z * 0.2)) + 0.16 * halo);
}
/** Inside the storm: the clouds we fly between, the lightning in them, the rain that rushes at us. */
vec3 airAt(vec2 q) {
  vec4 c = cloudAt(q);
  vec3 col = mix(vec3(0.010, 0.013, 0.019), vec3(0.05, 0.06, 0.075) + uHaze * 0.10, smoothstep(-0.5, 0.6, q.y)) * c.a;
  col += (vec3(0.17, 0.20, 0.245) + uHaze * 0.25) * c.g * c.g * 1.9 * (0.75 + 0.45 * smoothstep(-0.4, 0.4, q.y));
  col += mix(uGlow, vec3(1.0), 0.25) * (c.b * uBolt.w * 2.6 + (1.0 - c.a) * uBolt.z * 0.07);
  // the heart of it glows, far ahead
  float heart = exp(-dot(q, q) * 5.0);
  col += uColB * (0.10 + 0.05 * uKick) * heart * (0.35 + 1.5 * c.g * c.g);
  col += cloudWord(q) * (0.55 + 0.45 * (1.0 - c.a));
  float r = max(length(q), 0.02), a = atan(q.y, q.x) / 6.2832, s = 0.0;
  for (int i = 0; i < 4; i++) {
    float k = float(i), n = 46.0 + 52.0 * k * (1.0 + 0.5 * k), id = floor(a * n), h = hash11(id + k * 57.0 + 3.0), h2 = hash11(id * 1.7 + k * 31.0);
    float u = log(r) * (1.6 + 0.5 * k) - uAir.z * (1.9 + 1.3 * h) + h * 31.0, turn = floor(u), f = fract(u), b = hash21(vec2(id + k * 13.0, turn));
    float long_ = 0.10 + 0.22 * b, off = (fract(a * n) - 0.2 - 0.6 * h2) * 6.2832 * r / n * 700.0, wide = 0.7 + (3.0 - 0.7 * k) * r;   // (its width on the screen grows as it comes)
    s += step(0.62 - 0.08 * k, b) * exp(-off * off / (wide * wide)) * smoothstep(0.0, long_, f) * smoothstep(2.2 * long_, long_, f) * smoothstep(0.06, 0.45, r) * (0.5 + 0.5 * h) / (1.0 + 0.5 * wide);
  }
  return col + (vec3(0.030, 0.036, 0.043) + uHaze * 0.06 + uBolt.z * 0.16) * s * uAir.x;
}

/** Where a direction is on a photographed sky: 140 degrees across, 40 up; it drifts, and its shapes work a little. */
vec2 onPhoto(vec2 q, float speed) {
  float az = atan(q.x), el = atan(q.y, sqrt(1.0 + q.x * q.x));
  vec2 t = vec2(az / 2.4435 + 0.5 - uAir.w * speed, 1.0 - el / 0.6981);
  return t + 0.0022 * (vec2(vnoise(t * vec2(34.0, 14.0) + uAir.z * 0.05), vnoise(t * vec2(34.0, 14.0) + 40.0 - uAir.z * 0.04)) - 0.5);
}
/** How much of the sky is cloud here, 0..1 (for the rays that fan out from the sun). */
float coverAt(vec2 q) {
  float day = uSky.x, a = smoothstep(0.12, 0.42, day), b = smoothstep(0.55, 0.9, day);
  vec2 t = onPhoto(q, 0.30);
  return mix(mix(1.0, texture2D(uBroken, vec2(t.x, 0.5 + 0.5 * clamp(t.y, 0.002, 0.998))).r, a), texture2D(uFair, vec2(t.x, 0.5 + 0.5 * clamp(t.y, 0.002, 0.998))).r, b);
}
vec3 skyAt(vec2 q) {
  float day = uSky.x, h = clamp(q.y, 0.0, 1.0), ds = length(q - uSunAt.xy), sun = uSunAt.z;
  vec3 air = mix(uHaze, uZenith, pow(min(h * 1.6, 1.0), 0.55));
  air += uSunC * sun * (0.10 * exp(-ds * 4.0) + 0.35 * exp(-ds * 14.0) + 10.0 * smoothstep(0.030, 0.024, ds));
  vec2 t = onPhoto(q, 0.30), u = vec2(t.x, 0.5 * clamp(t.y, 0.002, 0.998)), d = vec2(0.0, 0.5);
  // the storm: the photograph's own light and dark, deeper
  float s = pow(texture2D(uStorm, clamp(t, vec2(0.0, 0.002), vec2(1.0, 0.998))).r, 1.6), near = exp(-sq(length((q - uBolt.xy) * vec2(1.0, 1.5)) * 3.4));
  vec3 storm = mix(vec3(0.016, 0.020, 0.028), vec3(0.34, 0.385, 0.44), s * s * 1.1) + uHaze * 0.16 * s;
  storm += mix(uGlow, vec3(1.0), 0.45) * (0.10 + 1.5 * s * s) * (uBolt.w * near * 0.85 + uBolt.z * 0.10 + uStab.w * exp(-sq(length((q - vec2(uRollAt, 0.17)) * vec2(1.0, 1.5)) * 3.8)));   // (uStab.w: the glow that travels with the synth)
  float back = exp(-ds * 2.6);                                      // clouds before the sun glow at their thin places
  vec2 b2 = vec2(pow(texture2D(uBroken, u).r, 1.6), texture2D(uBroken, u + d).r), f2 = vec2(pow(texture2D(uFair, u).r, 1.6), texture2D(uFair, u + d).r);
  vec3 white = mix(uHaze, vec3(lum(uHaze)), 0.55);
  // (while it breaks the clouds are still full of rain: their undersides dark, light only where the sun is behind them)
  float heavy = 1.0 - smoothstep(0.46, 0.66, day);
  vec3 broken = mix(air * mix(1.0, 0.72, heavy), white * mix(0.25 + 1.9 * b2.x, 0.10 + 1.55 * b2.x * b2.x, heavy) + uSunC * sun * b2.x * (0.18 * (1.0 - 0.6 * heavy) + 0.9 * back), max(b2.y, 0.55 * heavy * smoothstep(0.05, 0.5, abs(q.x - uSunAt.x))));
  vec3 fair = mix(air, white * (0.5 + 1.9 * f2.x) + uSunC * sun * f2.x * (0.25 + 0.7 * back), f2.y * 0.96);
  // one goes into the next where it is thin first
  float k1 = smoothstep(0.0, 1.0, clamp((day - 0.10) / 0.30 * 2.0 - 1.0 + b2.x * 1.0, 0.0, 1.0)), k2 = smoothstep(0.0, 1.0, clamp((day - 0.52) / 0.36 * 2.0 - f2.x, 0.0, 1.0));
  vec3 col = mix(mix(storm, broken, k1), fair, k2);
  col += uHaze * 0.55 * (1.0 - day) * exp(-sq((q.y - 0.012) * 26.0));   // the slit of light under the storm
  float hang = fbm(vec2(q.x * 7.0 + q.y * 2.2 + uAir.w * 6.0, q.y * 0.8)) * smoothstep(0.32, 0.02, q.y);   // far rain hangs from the clouds
  col = mix(col, vec3(0.085, 0.10, 0.12) + uBolt.z * 0.12, clamp(hang * uAir.x * 1.6 - 0.45, 0.0, 0.7));
  return col + cloudWord(q) * WORD_BEHIND;
}
/**
 * Sky, and the far shore against it: real mountains round a real lake, drawn once into a picture of their colour, slope and
 * distance (far.webp, far-n.webp), and lit here by the hour. The sun stands behind them: what models them is the light
 * from the side of the sky, the haze between one ridge and the next, and the mist that lies on the water after the rain.
 */
vec3 vista(vec2 q) {
  vec3 col = q.y > -0.01 ? skyAt(q) : uHaze;
  // (both pictures are read before any pixel leaves: beside one that has left, a pixel cannot tell how small they are drawn here,
  // and takes them at their smallest, a gray line)
  vec2 t = vec2(q.x / 2.72 + 0.5, (0.196 - max(q.y, -0.0032)) / 0.2);
  vec4 c = texture2D(uFar, t); vec3 g = texture2D(uFarN, t).rgb, n = vec3(g.xy * 2.0 - 1.0, 0.0);
  if (q.y > 0.195 || c.a < 0.004) return col;
  n.z = sqrt(max(1.0 - dot(n.xy, n.xy), 0.0));
  float km = 0.25 * pow(120.0, g.b), day = uSky.x, sun = uSunAt.z, ds = length(q - uSunAt.xy), high = max(q.y, 0.0) * km * 1000.0;
  // where the clouds let the sun down on them: patches that travel; on the beautiful day nearly everywhere
  float open_ = mix(smoothstep(0.45, 0.70, vnoise(vec2(q.x * 6.0 - uAir.w * 9.0, km * 0.22))), 1.0, smoothstep(0.55, 0.95, day));
  vec3 base = mix(c.rgb, uLand * lum(c.rgb) * 5.0, 0.30);
  vec3 land = base * (mix(uHaze, uZenith * 2.4, 0.45) * (0.45 + 0.75 * max(n.y, 0.0)) * mix(0.55, 1.25, day)
    + uSunC * sun * open_ * (2.3 * max(dot(n, vec3(0.62, 0.72, 0.30)), 0.0) + 0.35)) + uBolt.z * base * 2.0;
  float near = exp(-ds * 3.2);
  vec3 air = mix(mix(uHaze * 0.60, mix(uHaze, uZenith * 2.0, 0.42), day), uSunC * 0.75, 0.55 * near * min(sun, 1.0)) + uBolt.z * 0.05;
  float thick = 1.0 - exp(-km * (mix(0.115, 0.030, day) + 0.55 * uAir.x * uAir.x));
  float mist = exp(-high / 45.0) * smoothstep(0.18, 0.40, day) * (1.0 - smoothstep(0.60, 0.95, day)) * (0.35 + 0.9 * vnoise(vec2(q.x * 9.0 + uAir.w * 5.0, high * 0.02)));
  return mix(col, mix(land, air, clamp(max(thick, 0.85 * mist), 0.0, 1.0)), c.a);
}
`;
/**
 * What stands before the land once the window is broken: the word (as wide as the screen at the hit: no tree may cover it),
 * and, as we rise, the cloud that closes over everything. Its alpha leaves the lightning free.
 */
const AIR_FS = /* glsl */ `
varying vec2 vUv;
void main() {
  float up = smoothstep(0.10, 0.55, uAloft.x);
  vec2 q = plane(ray(vUv));
  vec3 col = up > 0.0 ? airAt(q) * up : vec3(0.0);
  gl_FragColor = vec4(min(col + cloudWord(q) * (1.0 - up), vec3(24.0)), up);
}`;
/** In the picture itself the word is behind the land only while the window is whole; in the lake it is always there. */
const BEHIND = '#define WORD_BEHIND uAloft.w\n';
const BACK_FS = /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 q = plane(ray(vUv));
  vec3 col = vista(q);
  if (uLamps > 0.01 && abs(q.y - 0.03) < 0.05) for (int i = 0; i < LAMPS; i++) {
    vec3 l = lampAt(i); vec2 o = q - l.xy;
    col += lampCol(i) * l.z * (6.0 * exp(-dot(o, o) * 3.0e5) + 0.10 * exp(-dot(o, o) * 9000.0));
  }
  float sun = uSunAt.z;
  if (sun > 0.01) {                                      // rays fan out from the sun wherever the clouds let it through
    vec2 to = uSunAt.xy - q;
    float j = dither(gl_FragCoord.xy), s = 0.0;
    for (int i = 0; i < 14; i++) {
      float f = (float(i) + j) / 14.0;
      vec2 x = q + to * f;
      s += (x.y > 0.0 ? 1.0 - 0.9 * coverAt(x) : 0.0) * (0.25 + f) * exp(-sq(length(uSunAt.xy - x) * 3.6));
    }
    float a = atan(to.x, to.y), rays = 0.35 + 1.3 * vnoise(vec2(a * 5.0, uAir.z * 0.05)) * (0.5 + vnoise(vec2(a * 13.0 + 4.0, uAir.z * 0.07)));
    col += uSunC * sun * s / 14.0 * rays * (1.0 - 0.75 * uSky.x) * exp(-length(to) * 1.2) * 0.75;
  }
  float land = texture2D(uFar, vec2(q.x / 2.72 + 0.5, (0.196 - max(q.y, -0.0032)) / 0.2)).a;
  gl_FragColor = vec4(min(col, vec3(24.0)), q.y < 0.195 ? land : 0.0);   // alpha: what stands before the lightning
}`;
const MIRROR_FS = /* glsl */ `
varying vec2 vUv;
void main() { gl_FragColor = vec4(min(vista(vec2((vUv.x - 0.5) * 2.72, vUv.y - 0.02)), vec3(24.0)), 1.0); }`;

export class Sky implements Part {
  uCloudWord = { value: new THREE.Vector4(-0.10, 0.215, 0.24, 0) };
  private clouds = target(1920, 750);
  private sheet = new THREE.WebGLRenderTarget(2048, 768, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  /** What the lake shows (see above); with mipmaps. */
  get mirror(): THREE.Texture { return this.sheet.texture; }
  private march: THREE.Scene;
  private air: THREE.Mesh;
  private mirrorPass: THREE.Scene;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  outside: THREE.Object3D[];
  passes: THREE.Object3D[];
  constructor(kit: Kit) {
    const photo = (file: string): { value: THREE.Texture } => { const t = kit.stock.picture(file); t.wrapS = THREE.MirroredRepeatWrapping; return { value: t }; };
    const own = { uClouds: { value: this.clouds.texture }, uSdf: U.uSdf, uCloudWord: this.uCloudWord, uStorm: photo('sky-storm.webp'), uBroken: photo('sky-broken.webp'), uFair: photo('sky-fair.webp'), uFar: { value: kit.stock.picture('far.webp', { colour: true }) }, uFarN: { value: kit.stock.picture('far-n.webp') } };
    this.march = alone(full(mat(kit, FULL_VS, CLOUD_FS, { uPuffs: { value: cloudNoise() } }, PLAIN)));
    this.mirrorPass = alone(full(mat(kit, FULL_VS, '#define WORD_BEHIND 1.0\n' + SKY + MIRROR_FS, own, PLAIN)));
    this.air = full(mat(kit, FULL_VS, BEHIND + SKY + AIR_FS, own, Object.assign({}, OVER, PLAIN, { blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor })), 9);
    this.outside = [full(mat(kit, FULL_VS, BEHIND + SKY + BACK_FS, own, PLAIN), 0), this.air];
    this.passes = [this.march, this.mirrorPass];
  }
  update(n: Now): void { this.air.visible = n.finale || n.look.aloft > 0.1; }
  draw(r: THREE.WebGLRenderer, n: Now): void {
    if (n.look.aloft > 0.002) { r.setRenderTarget(this.clouds); r.render(this.march, this.flat); }
    if (n.look.aloft < 0.7) { r.setRenderTarget(this.sheet); r.render(this.mirrorPass, this.flat); }
  }
}
