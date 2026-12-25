// The sky and what stands against it: three photographed skies (a storm, clouds that break, a fair day) between which the
// weather goes, the sun, the lightning in the clouds, the word in them; the far shore; and, up in the storm, the towers of
// cloud we fly between and the word, which is one of them, marched through a tiling 3D noise.
//
// It draws three things: the backdrop of the picture outside; the MIRROR, the same backdrop on a sheet that does not turn
// with the camera (x -1.36..1.36, y -0.02..0.98 in the plane one unit ahead), with mipmaps: what the lake shows; and what
// closes over the land as we rise.

import * as THREE from 'three';
import { U } from '../../scene';
import { ease } from '../kit';
import { alone, c01, FULL_VS, full, hash, Kit, lerp, mat, Now, OVER, Part, PLAIN } from './contract';


// ---------------------------------------------------------------------------
// The clouds' noise: a small tiling block, once for the page

let puffs: THREE.Data3DTexture | null = null;
/**
 * 64^3, tiling. Red: billows, heaped domes with creases between them (the inside of round cells, three sizes); green: the same,
 * fine; blue: smooth noise, for what has no heads: how high the towers stand, and scud.
 */
function cloudNoise(): THREE.Data3DTexture {
  if (puffs) return puffs;
  const N = 64, data = new Uint8Array(N * N * N * 4);
  const cells = function (n: number, salt: number): (x: number, y: number, z: number) => number {
    const pt = new Float32Array(n * n * n * 3);
    for (let i = 0; i < pt.length; i++) pt[i] = hash(i * 0.731 + salt);
    return function (x, y, z) {
      const cx = Math.floor(x * n), cy = Math.floor(y * n), cz = Math.floor(z * n), fx = x * n, fy = y * n, fz = z * n;
      let best = 1;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const o = (((cz + k + n) % n) * n * n + ((cy + j + n) % n) * n + (cx + i + n) % n) * 3;
        const dx = cx + i + pt[o] - fx, dy = cy + j + pt[o + 1] - fy, dz = cz + k + pt[o + 2] - fz, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      return 1 - best;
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
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, w = (z + 0.5) / N;
    const fine = c2(u, v, w), finer = c3(u, v, w);
    data[o] = 255 * c01(0.62 * c1(u, v, w) + 0.26 * fine + 0.12 * finer);
    data[o + 1] = 255 * c01(0.62 * fine + 0.38 * finer);
    data[o + 2] = 255 * c01(0.55 * s1(u, v, w) + 0.3 * s2(u, v, w) + 0.15 * s3(u, v, w));
    data[o + 3] = 255;
  }
  puffs = new THREE.Data3DTexture(data, N, N, N);
  puffs.wrapS = puffs.wrapT = puffs.wrapR = THREE.RepeatWrapping;
  puffs.minFilter = THREE.LinearMipmapLinearFilter;
  puffs.magFilter = THREE.LinearFilter;
  puffs.generateMipmaps = true;
  puffs.needsUpdate = true;
  return puffs;
}
// Up in the storm. We are among its towers, in the ring of cloud round its eye: static heaps of cloud in a world that turns
// round the eye (STORM), which lies ahead of us, so that what is near passes from left to right and what is behind the eye the
// other way. They are marched on a picture of their own, as the camera sees it. One unit is some hundred metres.
const STORM = /* glsl */ `
uniform highp sampler3D uPuffs;
const vec3 EYE = vec3(2.2, 0.0, -6.5);                    // what it all turns round
#define WORD_FAR 6.5                                      // how far off the word stands, and how deep it is to either side (a share of half its width)
#define WORD_DEEP 0.075
/** How far the storm has turned: with the way flown, so with the beat. */
float turned() { return 1.70 * uAloft.y; }
vec3 storms(vec3 v) { float c = cos(turned()), s = sin(turned()); return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }
/** What is far off in there: the gray it all goes into, lighter above. */
vec3 murk(float up) { return mix(vec3(0.010, 0.013, 0.019), vec3(0.030, 0.036, 0.046) + uHaze * 0.12, smoothstep(-0.50, 0.40, up)); }
`;
const CLOUD_FS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSdf;
uniform vec4 uCloudWord;                                  // the word in the storm: where, how wide, its light
const vec3 KEY = vec3(-0.42, 0.74, -0.52);                // where the light comes from: high up on the left and behind them: it takes their edges
/** How high the cloud stands at x (in the storm), c: the same place from us. There is a lane before us, as far as the word and on. */
float topAt(vec2 x, vec2 c) {
  float a = textureLod(uPuffs, vec3(x * 0.055, 0.21), 0.0).b, b = textureLod(uPuffs, vec3(x * 0.16 + 0.4, 0.73), 0.0).b;
  float h = -2.6 + 6.4 * smoothstep(0.28, 0.78, 0.6 * a + 0.4 * b);
  vec2 o = vec2(c.x, max(c.y, 0.0) + min(c.y + 9.0, 0.0) * 0.7);
  return h - 4.2 * exp(-dot(o, o) * 0.28);
}
/** How deep in the cloud a place is (under 0: outside, about so far). fine: 0 its heaps only, 1 the heads on them, 2 all of it. */
float deepAt(vec3 w, vec2 c, float lod, int fine, out float crease) {
  crease = 0.5;
  vec2 lean = (textureLod(uPuffs, w * 0.10 + 0.7, 2.0).b - 0.5) * vec2(4.5, -4.5);   // (their sides are no walls: they lean out and in)
  float x = 0.50 * (topAt(w.xz + lean, c + lean) - w.y) + (textureLod(uPuffs, w * vec3(0.23, 0.20, 0.23), 0.0).r - 0.62) * 1.9;
  if (fine < 1 || x < -0.40) return x;
  float b = textureLod(uPuffs, w * 0.83 + 0.31, max(lod - 0.3, 0.0)).r;
  x += (b - 0.62) * 0.75; crease = b;
  if (fine < 2 || x < -0.12) return x;
  float d = textureLod(uPuffs, w * 2.7 + 0.17, lod + 1.4).g;
  crease = mix(b, d, 0.45);
  x += (d - 0.55) * 0.20;
  if (lod > 0.0 || x < -0.05) return x;
  d = textureLod(uPuffs, w * 7.1 + 0.6, 0.0).g;           // (near by they have heads on the heads)
  crease += (d - 0.55) * 0.35;
  return x + (d - 0.55) * 0.06;
}
/** How deep in a letter of the word a place is (o: from the word's middle, as shares of half its width): heaps of cloud like the others, but they stay where the word is, and glow. */
float wordAt(vec3 o, out float crease) {
  crease = 0.0;
  if (abs(o.x) > 1.06 || abs(o.y) > 0.31 || abs(o.z) > WORD_DEEP) return -1.0;
  vec3 at = o * vec3(2.0, 2.4, 2.0) + vec3(-0.35 * uAloft.y, 0.0, 0.5 * uAloft.y);
  vec4 n = textureLod(uPuffs, at, 0.0); float b = n.r, h = textureLod(uPuffs, at * 2.7 + 0.4, 0.0).r, rag = textureLod(uPuffs, at * 1.6 + 0.2, 0.0).b;
  float e = (textureLod(uSdf, clamp(vec2(o.x * 0.5 + 0.5, o.y * 2.0 + 0.5), 0.004, 0.996), 0.0).r - 0.5) * 0.25 + max(abs(o.x) - 1.0, 0.0) + max(abs(o.y) - 0.25, 0.0);
  crease = clamp(0.40 + 0.34 * h + 0.55 * (b - 0.5) + 0.75 * (h - textureLod(uPuffs, at * 2.7 + 0.4 + vec3(-0.06, 0.10, -0.03), 0.0).r), 0.0, 1.3);
  return (0.033 - length(vec2(max(e + 0.030, 0.0), o.z)) + (b - 0.62) * 0.040 + (h - 0.62) * 0.030 + (rag - 0.5) * 0.034) * 22.0;
}
void main() {
  vec3 d = unit(ray(vUv)), wd = storms(d), key = normalize(KEY), wk = storms(key), wo = storms(-EYE) + vec3(0.0, -2.4 * (1.0 - uAloft.x), 0.0);
  vec3 bolt = vec3(uBolt.x, 0.0, -1.0) * 4.6, sun = vec3(0.40, 0.43, 0.475) + uHaze * 0.8, sky = vec3(0.012, 0.017, 0.025) + uHaze * 0.09, glow = mix(uGlow, vec3(1.0), 0.25);
  float j = dither(gl_FragCoord.xy), t = 0.10 + 0.25 * j, T = 1.0, crease;
  // round the word the clouds stand back, those before it so that it is seen, those behind it in their own shade
  vec2 u = (d.xy / max(-d.z, 0.1) - uCloudWord.xy) / uCloudWord.z; float at = WORD_FAR / max(-d.z, 0.1), wide = uCloudWord.z * WORD_FAR, deep = WORD_DEEP * wide / max(-d.z, 0.1), clear = smoothstep(1.45, 0.95, abs(u.x)) * smoothstep(0.85, 0.25, abs(u.y));
  vec3 col = vec3(0.0);
  for (int i = 0; i < 110; i++) {
    if (t > 17.0 || T < 0.02) break;
    vec3 p = d * t, w = wo + wd * t;
    if (abs(t - at) < deep && uCloudWord.w > 0.002) {
      float x = wordAt((p + vec3(-uCloudWord.xy * WORD_FAR, WORD_FAR)) / wide, crease);
      if (x > 0.0) {
        float a = 1.0 - exp(-clamp(x * 1.7, 0.0, 1.0) * 0.7);
        col += T * a * mix(glow, vec3(1.0), 0.30) * uCloudWord.w * mix(1.75, 1.15, smoothstep(0.28, 0.50, uCloudWord.z)) * (0.42 + 1.40 * crease) * (0.75 + 0.35 * clamp(x, 0.0, 1.0)); T *= 1.0 - a;
        t += 0.012 * wide * (0.7 + 0.6 * j);
        continue;
      }
    }
    float lod = log2(max(t * 0.14, 1.0)), x = deepAt(w, p.xz, lod, 2, crease) - 1.6 * exp(-t * t * 1.6) * uAloft.x - 1.3 * clear * smoothstep(at + 1.2, at - 0.4, t);
    if (x <= 0.0) {
      float go = clamp(-x * 0.60, 0.025 + 0.007 * t, 1.2);
      if (clear > 0.0 && t < at + deep) go = min(go, max(at - 0.98 * deep - t, 0.015 * wide));   // (never past the word unseen)
      t += go;
      continue;
    }
    float ds = (0.016 + 0.012 * t) * (0.7 + 0.6 * j), a = 1.0 - exp(-clamp(x * 6.0, 0.0, 1.0) * ds * 17.0);
    // the light that gets here: through the heads right before it, and past the towers further off
    float od = 0.0, no, k = 0.09;
    for (int s = 0; s < 4; s++) { vec3 o = key * k; od += clamp(deepAt(w + wk * k, p.xz + o.xz, lod, s < 2 ? 1 : 0, no) * 4.0, 0.0, 1.0) * k; k *= 2.5; }
    float lit_ = 0.86 * exp(-od * 8.0) + 0.14 * exp(-od * 1.6), open_ = clamp(1.0 - 1.1 * deepAt(w + vec3(0.0, 0.45, 0.0), p.xz, lod, 0, no), 0.0, 1.0);
    float heads = (0.15 + 1.25 * crease * crease) * (1.0 - 0.45 * clear * step(at, t));
    lit_ *= 0.35 + 1.25 * smoothstep(0.36, 0.66, textureLod(uPuffs, vec3(w.xz * 0.075, 0.55), 0.0).b);   // (the deck over them lets it through in places)
    vec3 c = sun * lit_ * heads + sky * (0.25 + 0.95 * open_) * heads;
    // (the strike comes down among them: they are lit all along its line; and another one far off, that lights them from behind)
    if (uBolt.w > 0.002) { vec3 o = p - bolt; o.y = max(abs(p.y - uBolt.y * 3.4) - uBolt.y * 3.0, 0.0); float o2 = dot(o, o); c += boltC(0.45) * uBolt.w * (3.6 / (1.0 + 0.7 * o2) + 0.16 / (1.0 + 0.10 * o2)) * (0.3 + 1.0 * crease); }
    if (uFlick.z > 0.002) { vec3 o = p - vec3(uFlick.xy, -1.0) * 8.0; c += boltC(0.45) * uFlick.z * 1.6 / (1.0 + 0.45 * dot(o, o)) * (0.3 + crease); }
    c += glow * uCloudWord.w * 0.70 * clear * exp(-sq((t - at) * 0.9)) * crease;   // (the word shines on what is near it)
    c = mix(murk(d.y), c, exp(-max(t - 1.0, 0.0) * 0.085));
    col += T * a * c;
    T *= 1.0 - a;
    t += ds;
  }
  gl_FragColor = vec4(col, T);                            // (alpha: how much of what is behind them is seen)
}`;

/** skyAt(q), vista(q): what is seen in the direction q (the plane one unit ahead), without the land on our side. */
const SKY = /* glsl */ `
uniform sampler2D uSdf, uStorm, uBroken, uFair, uFar, uFarN;
uniform vec4 uCloudWord; // the word in the storm: where, how wide, its light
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
/** Where a direction is on a photographed sky: 140 degrees across, 40 up; it drifts, and its shapes work a little. */
vec2 onPhoto(vec2 q, float speed) {
  float az = atan(q.x), el = atan(q.y, sqrt(1.0 + q.x * q.x));
  vec2 t = vec2(az / 2.4435 + 0.5 - uAir.w * speed, 1.0 - el / 0.6981);
  return t + 0.0022 * (vec2(vnoise(t * vec2(34.0, 14.0) + uAir.z * 0.05), vnoise(t * vec2(34.0, 14.0) + 40.0 - uAir.z * 0.04)) - 0.5);
}
/** Where t (onPhoto) is on the fair sky's picture: moved along, so that the sun stands in a gap and not under a cloud. */
vec2 fairly(vec2 t) { return vec2(t.x - 0.10, 0.5 * clamp(t.y, 0.002, 0.998)); }
/** The fair sky at t: light and cloud. One small cloud is left out: right over a bigger one, the two were a mushroom. */
vec2 fairAt(vec2 t) {
  vec2 u = fairly(t), o = (vec2(1.0 - abs(mod(u.x, 2.0) - 1.0), t.y) - vec2(0.4405, 0.332)) / vec2(0.056, 0.082);
  return vec2(texture2D(uFair, u).r, texture2D(uFair, u + vec2(0.0, 0.5)).r * smoothstep(0.90, 1.06, length(o)));
}
/** How much of the sky is cloud here, 0..1 (for the rays that fan out from the sun). */
float coverAt(vec2 q) {
  float day = uSky.x, a = smoothstep(0.12, 0.42, day), b = smoothstep(0.55, 0.9, day);
  vec2 t = onPhoto(q, 0.30);
  return mix(mix(1.0, texture2D(uBroken, vec2(t.x, 0.5 + 0.5 * clamp(t.y, 0.002, 0.998))).r, a), fairAt(t).y, b);
}
/** How much of the sun itself gets past the clouds, 0..1: one number for the whole picture, so that no cloud's edge cuts a crescent out of it. */
float sunSeen() {
  vec2 t = onPhoto(uSunAt.xy, 0.30); float day = uSky.x;
  float hid = mix(textureLod(uBroken, vec2(t.x, 0.5 + 0.5 * clamp(t.y, 0.02, 0.98)), 5.0).r, textureLod(uFair, fairly(t) + vec2(0.0, 0.5), 5.0).r, smoothstep(0.55, 0.90, day));
  return smoothstep(0.80, 0.20, max(hid, 1.0 - smoothstep(0.40, 0.62, day)));
}
/** The sun, looked into: a point far too bright for any eye, and its light spread wide by the air and the lens. No disc: nobody sees its edge. */
float glareOf(float ds) { return 10.0 * pow(1.0 + sq(ds / 0.0080), -1.30) + 1.05 * exp(-ds * 26.0) + 0.12 * exp(-ds * 9.0); }
vec3 skyAt(vec2 q) {
  float day = uSky.x, h = clamp(q.y, 0.0, 1.0), ds = length(q - uSunAt.xy), sun = uSunAt.z;
  vec3 air = mix(uHaze, uZenith, pow(min(h * 1.6, 1.0), 0.55));
  air += uSunC * sun * (0.10 * exp(-ds * 4.0) + 0.35 * exp(-ds * 14.0));
  vec2 t = onPhoto(q, 0.30), u = vec2(t.x, 0.5 * clamp(t.y, 0.002, 0.998)), d = vec2(0.0, 0.5);
  // the storm: the photograph's own light and dark, deeper
  float s = pow(texture2D(uStorm, clamp(t, vec2(0.0, 0.002), vec2(1.0, 0.998))).r, 1.6);
  vec3 storm = mix(vec3(0.016, 0.020, 0.028), vec3(0.34, 0.385, 0.44), s * s * 1.1) * (1.0 - uSky.w) + uHaze * 0.16 * s;
  storm += mix(uGlow, vec3(1.0), 0.45) * (0.10 + 1.5 * s * s) * uStab.w * exp(-sq(length((q - vec2(uRollAt, 0.17)) * vec2(1.0, 1.5)) * 3.8));   // (uStab.w: the glow that travels with the synth)
  float back = exp(-ds * 2.6);                                      // clouds before the sun glow at their thin places
  vec2 b2 = vec2(pow(texture2D(uBroken, u).r, 1.6), texture2D(uBroken, u + d).r), f2 = fairAt(t); f2.x = pow(f2.x, 1.6);
  vec3 white = mix(uHaze, vec3(lum(uHaze)), 0.55), struck = vec3(0.0);
  if (uBolt.w + uFlick.z > 0.002) {
    // the lightning: it is among the clouds and lights them from inside. What by day is one gray deck has heaps then, light where
    // they are thin and dark where they are not; white beside its line, further off the palette's light
    float near = uBolt.w > 0.002 ? strikeAt(q) : 0.0, thin = (0.10 + 1.5 * s * s) * (0.35 + 2.0 * b2.x); near /= 1.0 + 0.45 * near;
    struck = mix(boltC(0.45), vec3(1.0), smoothstep(0.10, 0.9, near)) * uBolt.w * (near * (0.06 + 1.1 * thin) + 0.05 * thin);
    struck += boltC(0.45) * uFlick.z * (0.05 + 1.5 * thin) * exp(-dot((q - uFlick.xy) * vec2(1.0, 1.6), (q - uFlick.xy) * vec2(1.0, 1.6)) / (uFlick.w * uFlick.w));
    storm += struck;
  }
  // (while it breaks the clouds are still full of rain: their undersides dark, light only where the sun is behind them)
  float heavy = 1.0 - smoothstep(0.46, 0.66, day);
  vec3 broken = mix(air * mix(1.0, 0.72, heavy), white * mix(0.25 + 1.9 * b2.x, 0.10 + 1.55 * b2.x * b2.x, heavy) + uSunC * sun * b2.x * (0.18 * (1.0 - 0.6 * heavy) + 0.9 * back), max(b2.y, 0.55 * heavy * smoothstep(0.05, 0.5, abs(q.x - uSunAt.x))));
  vec3 fair = mix(air, white * (0.5 + 1.9 * f2.x) + uSunC * sun * f2.x * (0.25 + 0.7 * back), f2.y * 0.96);
  // one goes into the next where it is thin first
  float k1 = smoothstep(0.0, 1.0, clamp((day - 0.10) / 0.30 * 2.0 - 1.0 + b2.x * 1.0, 0.0, 1.0)), k2 = smoothstep(0.0, 1.0, clamp((day - 0.52) / 0.36 * 2.0 - f2.x, 0.0, 1.0));
  vec3 col = mix(mix(storm, broken, k1), fair, k2);
  if (sun > 0.0) {
    // where the clouds hide it they are lit through: a bright place in them, brightest where they are thin, and their rims shine
    float seen = sunSeen(), over = mix(b2.y, f2.y, k2), thin = mix(b2.x, f2.x, k2);
    col += uSunC * sun * k1 * (seen * glareOf(ds) + (1.0 - seen) * over * exp(-ds * 13.0) * (0.10 + 1.1 * thin * thin) + 1.3 * over * (1.0 - over) * exp(-ds * 7.5));
  }
  col += uHaze * 0.55 * (1.0 - day) * exp(-sq((q.y - 0.012) * 26.0));   // the slit of light under the storm
  float hang = fbm(vec2(q.x * 7.0 + q.y * 2.2 + uAir.w * 6.0, q.y * 0.8)) * smoothstep(0.32, 0.02, q.y);   // far rain hangs from the clouds
  col = mix(col, vec3(0.085, 0.10, 0.12) * (1.0 - uSky.w) + uBolt.z * 0.03 + struck * 0.55, clamp(hang * uAir.x * 1.6 - 0.45, 0.0, 0.7));
  return col + cloudWord(q) * WORD_BEHIND;
}
/** How much air of the kind that lies deep metres thick over the lake is on the way to a place far metres off and high metres up (as metres of it at its thickest). */
float airTo(float far, float high, float deep) { float x = max(high, 0.0) / deep; return x < 0.001 ? far : far * (1.0 - exp(-x)) / x; }
/**
 * Sky, and the far shore against it: real mountains round a real lake with a wood on them, tree by tree, drawn once into a
 * picture of what they are made of and how the light falls on them (far.webp, far-n.webp), and lit here by the hour. The sun
 * stands behind them: what models them is the light from the side of the sky, the haze between one ridge and the next, and
 * the mist that lies on the water after the rain. Both lie low: we look through more of them at the foot of a hill than at its top.
 */
vec3 vista(vec2 q) {
  vec3 col = q.y > -0.01 ? skyAt(q) : uHaze;
  // (both pictures are read before any pixel leaves: beside one that has left, a pixel cannot tell how small they are drawn here,
  // and takes them at their smallest, a gray line)
  vec2 t = vec2(q.x / 2.72 + 0.5, (0.196 - max(q.y, -0.0032)) / 0.2);
  vec4 c = texture2D(uFar, t); vec3 g = texture2D(uFarN, t).rgb, broad = texture2D(uFarN, t, 2.5).rgb, broadly = texture2D(uFar, t, 2.5).rgb;   // (g: how much of a sun from the right falls there, how much of the sky, how far it is)
  if (q.y > 0.195 || c.a < 0.004) return col;
  // (in gray light no eye tells one far tree from the next: there it is the wood that has a light and a dark, and no speckles)
  float blend = smoothstep(0.7, 2.6, 0.25 * pow(120.0, g.b)) * mix(0.75, 0.10, smoothstep(0.55, 0.90, uSky.x));
  g.xy = mix(g.xy, broad.xy, blend); c.rgb = mix(c.rgb, broadly, blend);
  g.xy *= g.xy * vec2(1.5, 1.2);
  float km = 0.25 * pow(120.0, g.b), day = uSky.x, sun = uSunAt.z, ds = length(q - uSunAt.xy), high = max(q.y, 0.0) * km * 1000.0;
  // where the clouds let the sun down on them: patches that travel; on the beautiful day nearly everywhere
  float open_ = mix(smoothstep(0.45, 0.70, vnoise(vec2(q.x * 6.0 - uAir.w * 9.0, km * 0.22))), 1.0, smoothstep(0.55, 0.95, day));
  vec3 base = mix(c.rgb, uLand * lum(c.rgb) * 5.0, 0.22);
  vec3 land = base * (mix(uHaze, uZenith * 2.4, 0.45) * 1.6 * g.y * mix(0.55, 1.25, day)
    + uSunC * sun * open_ * (2.3 * g.x + 0.40 * g.y)) + uBolt.z * base * 2.6 * g.y;
  float near = exp(-ds * 3.2);
  vec3 air = mix(mix(uHaze * 0.60, mix(uHaze, uZenith * 2.0, 0.42), day), uSunC * 0.75, 0.55 * near * min(sun, 1.0)) + uBolt.z * 0.05;
  if (uBolt.w > 0.002) air += boltC(0.6) * uBolt.w * 0.22 * strikeAt(q);   // (where it comes down the air before the hills stands lit)
  float far = km * 1000.0, haze = (far + 1.6 * airTo(far, high, 130.0)) * 0.0005 * (mix(0.115, 0.030, day) + 0.55 * uAir.x * uAir.x);
  float bank = 0.25 + 1.5 * vnoise(vec2(q.x * 7.0 + uAir.w * 5.0, 3.0)) * vnoise(vec2(q.x * 21.0 + uAir.w * 9.0, high * 0.012));
  float mist = 0.0012 * smoothstep(0.18, 0.40, day) * (1.0 - smoothstep(0.60, 0.95, day)) * bank * airTo(far, high, 34.0);
  return mix(col, mix(land, air, 1.0 - exp(-haze - mist)), c.a);
}
`;
/**
 * What stands before the land once the window is broken: the word (as wide as the screen at the hit: no tree may cover it),
 * and, as we rise, the storm that closes over everything. Its alpha leaves the lightning free.
 */
const AIR_FS = /* glsl */ `
uniform sampler2D uClouds;
varying vec2 vUv;
/** The march begins each pixel's steps a little further on than the next one's (dither): the mean of three by three has all of them, and no comb. */
vec4 cloudAt() {
  vec2 e = 1.0 / vec2(textureSize(uClouds, 0));
  vec4 c = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += textureLod(uClouds, vUv + e * vec2(x, y), 0.0);
  return c / 9.0;
}
/** Scud: rags of cloud close to us that the wind drives past, too near to be sharp. How thick, at three distances. */
vec3 scudAt(vec2 q) {
  vec3 a;
  for (int i = 0; i < 3; i++) {
    float k = float(i), d = 0.55 + 0.75 * k * k + 0.5 * k;
    vec2 p = q * d + vec2(-9.0 * uAloft.y, 0.35 * uAloft.y + 0.23 * k);
    vec3 at = vec3(p.x * 0.34, p.y * 0.80 - 0.10 * p.x, 0.37 * k + 0.05 * uAloft.y);
    float n = textureLod(uPuffs, at, 0.0).b, m = textureLod(uPuffs, at * vec3(2.1, 2.6, 1.0) + 0.4, 0.0).b, gap = textureLod(uPuffs, vec3(p.x * 0.09, 0.5, 0.21 * k), 0.0).b;
    a[i] = smoothstep(0.50, 0.85, n * 0.7 + m * 0.45) * smoothstep(0.42, 0.58, gap);
  }
  return a;
}
/** Rain that hangs from the clouds in curtains and leans with the wind, at three distances. */
float curtainAt(vec2 q) {
  float all_ = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = float(i), m = 9.0 * pow(3.2, k), s = (q.x + 0.58 * q.y) * m - uGust.x * (0.8 + 0.1 * k), h = q.y * m;
    float fold = vnoise(vec2(s * 0.22 / (1.0 + k) + 7.0 * k, h * 0.03)), thin = vnoise(vec2(s * 5.0 / (1.0 + 2.2 * k), h * 0.16 + uAir.z * 1.7)) * 0.6 + 0.4 * vnoise(vec2(s * 14.0 / (1.0 + 2.2 * k), h * 0.33 + uAir.z * 2.6 + 9.0));
    all_ += smoothstep(0.42, 0.95, fold) * (0.35 + 0.95 * thin) * (0.42 - 0.07 * k);
  }
  return all_;
}
/** How far we have come out of the cloud on our way up, n: here sooner, there later. */
float risen_(float n) { return smoothstep(0.42 + 0.30 * n, 0.62 + 0.38 * n, uAloft.x); }
/** Inside the storm: the far wall of it (a photograph), the towers between which we fly, the word, the scud and the rain. */
vec3 airAt(vec2 q) {
  vec4 c = cloudAt();
  vec3 far = murk(q.y / sqrt(1.0 + dot(q, q)));
  // (a deck of cloud over all of it, and the heads of the furthest towers under that; both turn with the storm)
  float az = (atan(q.x) - turned()) / 2.4435, el = atan(q.y, sqrt(1.0 + q.x * q.x)) / 0.6981;
  float deck = texture2D(uStorm, vec2(az * 0.8 + 0.3, clamp(0.90 - el, 0.002, 0.998))).r; vec2 h = vec2(az + 0.18, 0.5 * clamp(0.93 - el * 1.1, 0.002, 0.998));
  float heads = texture2D(uBroken, h).r, there = texture2D(uBroken, h + vec2(0.0, 0.5)).r * smoothstep(0.62, 0.20, el) * smoothstep(-0.25, 0.05, el);
  far = mix(far * (0.35 + 1.9 * deck * deck), far * 0.5 + (vec3(0.15, 0.165, 0.19) + uHaze * 0.2) * pow(heads, 2.2), there * 0.75);
  // (the lightning is in there: its glow, and the cloud it comes out of, lit through)
  vec2 off = (q - uFlick.xy) * vec2(1.0, 1.4) / (1.4 * uFlick.w); float near = uBolt.w > 0.002 ? strikeAt(q) : 0.0;
  far += boltC(0.45 + 0.45 * min(near, 1.0)) * (0.06 + 1.8 * deck * deck) * (0.10 + 2.2 * heads) * (uBolt.w * (0.70 * near + 0.05) + uFlick.z * 0.9 * exp(-dot(off, off)));
  vec3 col = c.rgb + far * c.a;
  col += uColB * (0.05 + 0.03 * uKick) * exp(-dot(q, q) * 5.0);
  vec3 gray = murk(q.y + 0.25) * 2.2 + uBolt.w * boltC(0.5) * (0.05 + 0.14 * near), a = scudAt(q);
  vec2 u = (q - uCloudWord.xy) / uCloudWord.z; a *= 1.0 - 0.45 * smoothstep(1.4, 0.8, abs(u.x)) * smoothstep(0.7, 0.2, abs(u.y));   // (never so thick that the word cannot be read)
  col = mix(col, gray * 0.95, 0.62 * a.z); col = mix(col, gray * 1.05, 0.56 * a.y); col = mix(col, gray * 1.15, 0.46 * a.x);
  col = mix(col, gray * 1.3, clamp(curtainAt(q) * uAir.x * 0.85, 0.0, 0.5));
  // (a storm at night's edge: what is dull in it goes under, what is lit stands out)
  col *= mix(0.36, 1.0, smoothstep(0.02, 0.30, lum(col) / (1.0 + 1.3 * uBolt.w)));   // (a strike lights it, it does not lift all of it out of the dark at once)
  // the word burns in there: its light hangs in the rain and the haze round it
  vec2 w = max(abs(u) - vec2(1.0, 0.25), 0.0); float e = (textureLod(uSdf, clamp(vec2(u.x * 0.5 + 0.5, u.y * 2.0 + 0.5), 0.004, 0.996), 0.0).r - 0.5) * 0.25 + length(w);
  col += uGlow * uCloudWord.w * (0.15 * exp(-max(e, 0.0) * 14.0) + 0.13 * exp(-max(e, 0.0) * 3.2));
  // on the way up we go through the cloud: it closes over the land, and opens
  float n = textureLod(uPuffs, vec3(q * vec2(0.35, 0.6) + vec2(0.0, 1.6 * uAloft.x), 0.3), 0.0).b, m = textureLod(uPuffs, vec3(q * vec2(0.9, 1.5) + vec2(0.0, 4.0 * uAloft.x), 0.6), 0.0).b;
  // (a strike in there has no line any more: it is a light in the fog, here)
  vec3 lit_ = boltC(0.5) * (uBolt.w * (0.03 + 0.42 * sqrt(near)) + 0.25 * uFlick.z * exp(-dot(off, off) * 0.5));
  return mix(col, (vec3(0.060, 0.069, 0.084) + uHaze * 0.12 + lit_) * (0.3 + 0.9 * n + 0.55 * m), 0.96 * (1.0 - risen_(n)));
}
void main() {
  float up = smoothstep(0.06, 0.42, uAloft.x);
  vec2 q = plane(ray(vUv));
  vec3 col = up > 0.0 ? airAt(q) * up : vec3(0.0);
  // (cued back to before the window broke, the word stands behind the land again: here only what of it the air still covers)
  gl_FragColor = vec4(min(col + cloudWord(q) * (1.0 - smoothstep(0.42, 0.90, uAloft.x)) * mix(1.0, up, uAloft.w), vec3(24.0)), up);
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
  private clouds = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
  private sheet = new THREE.WebGLRenderTarget(2048, 768, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  /** What the lake shows (see above); with mipmaps. */
  get mirror(): THREE.Texture { return this.sheet.texture; }
  /** The towers of the storm as the camera sees them; alpha: how much of what is behind them is seen. */
  get cloudsAt(): THREE.Texture { return this.clouds.texture; }
  private march: THREE.Scene;
  private air: THREE.Mesh;
  private mirrorPass: THREE.Scene;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  outside: THREE.Object3D[];
  passes: THREE.Object3D[];
  constructor(kit: Kit) {
    const photo = (file: string): { value: THREE.Texture } => { const t = kit.stock.picture(file); t.wrapS = THREE.MirroredRepeatWrapping; return { value: t }; };
    const own = { uSdf: U.uSdf, uCloudWord: this.uCloudWord, uStorm: photo('sky-storm.webp'), uBroken: photo('sky-broken.webp'), uFair: photo('sky-fair.webp'), uFar: { value: kit.stock.picture('far.webp', { colour: true }) }, uFarN: { value: kit.stock.picture('far-n.webp') } };
    const noise = { uPuffs: { value: cloudNoise() } };
    this.march = alone(full(mat(kit, FULL_VS, STORM + CLOUD_FS, Object.assign({ uSdf: U.uSdf, uCloudWord: this.uCloudWord }, noise), PLAIN)));
    this.mirrorPass = alone(full(mat(kit, FULL_VS, '#define WORD_BEHIND 1.0\n' + SKY + MIRROR_FS, own, PLAIN)));
    this.air = full(mat(kit, FULL_VS, BEHIND + SKY + STORM + AIR_FS, Object.assign({ uClouds: { value: this.clouds.texture } }, noise, own), Object.assign({}, OVER, PLAIN, { blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor })), 9);
    this.outside = [full(mat(kit, FULL_VS, BEHIND + SKY + BACK_FS, own, PLAIN), 0), this.air];
    this.passes = [this.march, this.mirrorPass];
  }
  resize(w: number, h: number): void { const k = Math.min(1, 1080 / h); this.clouds.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); }
  update(n: Now): void { this.air.visible = n.finale || n.look.aloft > 0.1; }
  draw(r: THREE.WebGLRenderer, n: Now): void {
    if (n.look.aloft > 0.002) { r.setRenderTarget(this.clouds); r.render(this.march, this.flat); }
    if (n.look.aloft < 0.7) { r.setRenderTarget(this.sheet); r.render(this.mirrorPass, this.flat); }
  }
}
