// The lake. It is made of waves, not of noise:
// - three tiles of water (47 m, 9.7 m and 1.9 m wide, turned against each other), each drawn new every frame as a sum of
//   sines that run as waves in deep water do (omega^2 = g k, and the skin's pull on the short ones). How high each wave is
//   comes from the wind (a spectrum after JONSWAP for the long ones, the saturation range for the short); its length and its
//   speed never change, so the weather can glide without a jump. The crests are drawn together to sharp edges (Tessendorf).
// - a tile keeps the mean square of its slopes beside the slopes: its mipmaps then know how rough the water is that a pixel
//   is too coarse to show (LEAN mapping). Far water gets rough by that, not noisy.
// - we look along the water, 3 to 7 degrees steep: a wave hides what is behind it. Near us each ray is marched to the wave
//   it meets; far off the slopes that still face us are weighed by how much of them is seen (Bruneton).
// - where the water is drawn together too much it breaks. The foam stays where it was made and dies away in a few seconds,
//   while the wave runs on.
// What it mirrors is the sheet the sky draws (sky.ts), and what stands in it (Lake.standing), drawn once more upside down.

import * as THREE from 'three';
import { alone, c01, FULL_VS, full, groundAt, groundSeen, hash, Kit, LAKE, lerp, mat, mesh, Now, OVER, Part, PLAIN, shoreAt, TAU } from './contract';

// ---------------------------------------------------------------------------
// The shore, for the land too

/**
 * Goes after LIT. swashAt(p): how high the water stands over the lake's level at the shore now (it runs up and back);
 * washedAt(p): how wet by it the ground is there, 0 to 1 (a dark band just above the water that never dries).
 */
export const SHORE = /* glsl */ `
float swashAt(vec2 p) {
  float a = uAir.z * 1.75 + p.x * 0.42 + 1.4 * sin(p.x * 0.19 + 1.0), b = uAir.z * 1.27 - p.x * 0.23 + 2.1 * sin(p.x * 0.31 + 4.0);
  a += 0.45 * cos(a); b += 0.45 * cos(b);                     // up fast, back slowly
  return mix(0.012, 0.055, uGust.y) * (0.75 * sin(a) + 0.55 * sin(b));
}
float washedAt(vec3 p) {
  float top = mix(0.022, 0.085, uGust.y) * (0.8 + 0.35 * sin(p.x * 1.7 + 0.6 * sin(p.x * 0.9)));
  return smoothstep(top + 0.035, top - 0.01, p.y - LAKE);
}
`;

// ---------------------------------------------------------------------------
// The tiles

/** A tile of water: its width in metres, its texels, how many waves, from which length to which, how far it is turned, how sharp its crests. */
const TILES = [
  { wide: 47, size: 384, waves: 56, long: 11.5, short: 1.9, turn: 0.41, chop: 0.95 },
  { wide: 9.7, size: 256, waves: 48, long: 1.9, short: 0.39, turn: -0.77, chop: 0.7 },
  { wide: 1.93, size: 256, waves: 40, long: 0.39, short: 0.078, turn: 1.13, chop: 0.0 },
];
/** Where the waves go: towards our shore, and to the right with the wind. */
const WAY = Math.atan2(0.80, 0.60);

const WAVES_FS = /* glsl */ `
#define WAVES 56
uniform vec4 uK[WAVES];   // how many of it lie across the tile (x, z), how high it is (m), where it is in its swing
uniform vec4 uTile;       // its width, how sharp the crests, how the tile is turned (cos, sin)
uniform int uCount;
in vec2 vUv;
layout(location = 0) out vec4 oWater;   // height, slope along x and z (the world's), the slopes' mean square
layout(location = 1) out vec4 oBreak;   // how much of its width the water has left: 1 flat, 0 folded
void main() {
  vec2 q = vUv, d;
  float k1 = TAU / uTile.x;
  if (uTile.y > 0.0) for (int j = 0; j < 2; j++) {        // the water that has come to lie here started from q
    d = vec2(0.0);
    for (int i = 0; i < uCount; i++) d += normalize(uK[i].xy) * uK[i].z * sin(TAU * dot(uK[i].xy, q) + uK[i].w);
    q = vUv + d * uTile.y / uTile.x;
  }
  float h = 0.0, xx = 0.0, zz = 0.0, xz = 0.0;
  vec2 g = vec2(0.0);
  for (int i = 0; i < uCount; i++) {
    float p = TAU * dot(uK[i].xy, q) + uK[i].w, c = cos(p) * uK[i].z;
    vec2 k = uK[i].xy * k1, u = normalize(k);
    h += c; g -= k * uK[i].z * sin(p);
    xx += k.x * u.x * c; zz += k.y * u.y * c; xz += k.x * u.y * c;
  }
  float a = 1.0 - uTile.y * xx, b = 1.0 - uTile.y * zz, o = -uTile.y * xz, det = a * b - o * o;
  vec2 s = vec2(b * g.x - o * g.y, a * g.y - o * g.x) / max(det, 0.22);
  s *= min(1.0, 0.85 / max(length(s), 1e-4));             // (no water stands steeper than it breaks)
  s = vec2(uTile.z * s.x + uTile.w * s.y, -uTile.w * s.x + uTile.z * s.y);
  oWater = vec4(h, s, 0.5 * dot(s, s));
  float x = 1.7;                                          // (foam comes a little before the fold)
  oBreak = vec4((1.0 - x * xx) * (1.0 - x * zz) - x * x * xz * xz, 0.0, 0.0, 1.0);
}`;
/** What broke, and what is left of the foam from before. */
const FOAM_FS = /* glsl */ `
uniform sampler2D uBreak, uFoam;
uniform float uAge;      // what is left of old foam after this frame
varying vec2 vUv;
void main() {
  float now = smoothstep(0.72, 0.56, texture2D(uBreak, vUv).r);
  gl_FragColor = vec4(max(now, texture2D(uFoam, vUv).r * uAge));
}`;
/** The rain's rings: a tile of 1.9 m; the rings of three layers of drops, each cell's in a new place every time. */
const RINGS_FS = /* glsl */ `
uniform vec2 uRain;      // the time, how hard
varying vec2 vUv;
#define RINGS 1.9
void main() {
  vec2 s = vec2(0.0);
  for (int l = 0; l < 3; l++) {
    float n = 5.0 + 2.0 * float(l), cell = RINGS / n, life = 0.62 + 0.10 * float(l);
    vec2 p = vUv * n, id = floor(p);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = mod(id + vec2(i, j), n);
      float r = hash21(c + float(l) * 17.0), t = uRain.x / life + r * 7.0, k = mod(floor(t), 251.0), age = fract(t) * life;
      vec2 at = id + vec2(i, j) + vec2(hash21(c * 1.7 + k), hash21(c * 2.3 + k + 40.0)), o = (p - at) * cell;
      float here = step(hash21(c + k * 3.1 + 9.0), uRain.y), d = length(o), R = 0.012 + 0.36 * age, w = 0.012 + 0.05 * age;
      float x = (d - R) / w;
      s += here * o / max(d, 1e-4) * cos(x * 2.6) * exp(-x * x) * 0.42 * sq(1.0 - age / life) * smoothstep(0.0, 0.03, age) * min(1.0, 0.05 / max(R, 0.01));
    }
  }
  gl_FragColor = vec4(0.0, s, 0.5 * dot(s, s));
}`;

// ---------------------------------------------------------------------------
// The lake as it is seen

const LAKE_VS = SHORE + /* glsl */ `
varying vec3 vP;
void main() {
  vP = position;
  vP.y += swashAt(vP.xz) * (1.0 - smoothstep(0.05, 0.6, LAKE - groundAt(vP.xz)));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const LAKE_FS = SHORE + /* glsl */ `
uniform sampler2D uMirror, uW0, uW1, uW2, uFoam, uRings, uPebbles;
uniform vec4 uWater;     // how high the long waves go (m), the ring a kick makes (its age in beats, its strength), how the sun glitters
uniform sampler2D uUnder;   // what stands in the water, upside down (and turned left to right)
uniform mat4 uUnderM;       // its camera
uniform float uStands;      // whether anything does
uniform vec4 uTurn0, uTurn1, uTurn2;   // each tile's turn (cos, sin) over its width, and its texels to the metre
varying vec3 vP;
float still;                // how much of a fair day it is here, 0 to 1: on one the water lies smooth, but for the breeze under the sun
vec2 on(vec2 p, vec4 t) { return vec2(t.x * p.x - t.y * p.y, t.y * p.x + t.x * p.y); }

/** How rough the wind has made the water at p, 0 a smooth lane to 1.3 under a gust. fz: how much of it (m) a pixel sees at once. */
float ruffled(vec2 p, float fz) {
  vec2 q = (p - vec2(uGust.x, 0.55 * uGust.x) * 0.55) * vec2(1.0, 1.5);
  float s = 0.0, a = 0.44, f = 1.0 / 190.0;
  for (int i = 0; i < 5; i++) {
    s += a * mix(0.5, vnoise(q * f + float(i) * 13.7), smoothstep(1.3, 0.35, fz * f * 1.5));
    a *= 0.62; f *= 2.7; q += 0.31 * q.yx;
  }
  s /= 0.44 * (1.0 + 0.62 + 0.3844 + 0.2383 + 0.1478);
  float road = 0.13 * exp(-sq((p.x - uStand.x) / max(uStand.z - p.y, 1.0) - uSunAt.x) * 90.0);     // (there is a breath of wind under the sun)
  float old = mix(0.12 + 0.88 * smoothstep(0.38, 0.66, s + road), 0.62 + 1.15 * smoothstep(0.30, 0.75, s), smoothstep(0.10, 0.55, uGust.y));
  if (still <= 0.0) return old;
  // On a fair day the wind only touches the water here and there (cat's-paws), and between them it lies smooth. There are
  // such patches of every size: far off they are laid out by how many times further, or they would all be too thin to see
  vec2 o = p - uStand.xz; float len = max(length(o), 1.0), L = log(len);
  float a_ = o.x / max(-o.y, 1.0) + 0.0016 * uGust.x;
  float lane = 0.62 * vnoise(vec2(a_ * 3.6 + 7.0, L * 3.4)) + 0.38 * vnoise(vec2(a_ * 9.0 + 31.0, L * 8.5));
  s = mix(s, lane, smoothstep(70.0, 220.0, len));
  float paw = smoothstep(0.46, 0.58, s) * (1.0 - 0.9 * smoothstep(-0.25, 0.25, L - 5.5 - 1.6 * (vnoise(vec2(a_ * 2.3 + 60.0, 4.5)) - 0.5)));   // (and under the far shore it is sheltered)
  return mix(old, 0.05 + 0.85 * paw, still);
}
/** What stands beyond the water in the way r goes; lod: over how much of it is seen at once. */
vec3 mirrored(vec3 r, float lod) {
  float far = max(-r.z, 0.25), high = abs(r.y) / far;
  vec2 at = vec2(clamp(r.x / far / 2.72 + 0.5, 0.002, 0.998), clamp(high + 0.02, 0.022, 0.99));
  lod += 3.0 * smoothstep(0.25, 0.8, high);
  if (still <= 0.0) return textureLod(uMirror, at, lod).rgb;
  // seen along the water a wave throws the mirrored thing up and down, hardly aside: each point of it is drawn out to an upright line
  float tall = exp2(lod) / 768.0;
  vec3 c = textureGrad(uMirror, at, vec2(max(tall * mix(1.0, 0.09, still), 1.0 / 2048.0), 0.0), vec2(0.0, tall * mix(1.0, 2.3, still))).rgb;
  return c * mix(1.0, 0.66 + 0.34 * smoothstep(0.10, 0.75, lum(c)), still);     // (what is dark over the water is darker in it: it shows us the side that is turned down)
}
/** How far under the horizon the far shore's water begins (in the plane one unit ahead), on a fair day: bays and points, and the stones of the bank. */
float farShore(float x) {
  float bay = vnoise(vec2(x * 3.3 + 5.0, 1.5)), point = smoothstep(0.58, 0.86, vnoise(vec2(x * 7.0 + 2.0, 7.5)));
  return (0.0007 + 0.0022 * bay * bay + 0.0034 * point + 0.0007 * vnoise(vec2(x * 46.0, 3.5)) + 0.0005 * vnoise(vec2(x * 210.0, 9.5))) * (uStand.y - LAKE) / 2.9;
}
/** The same with what stands in the water, a few metres on from p in that way. */
vec3 mirroredAt(vec3 p, vec3 r, float lod, float wide) {
  if (uMorn.x > 0.0 && r.y > 0.0) r.y *= 1.0 + 1.5 * uMorn.x;   // (of a morning it has the sky's bands, not only the foot of the dark hills)
  vec3 c = mirrored(r, lod);
  if (uStands < 0.5) return c;
  vec4 q = uUnderM * vec4(p + r * 3.5, 1.0);
  vec4 o = textureLod(uUnder, q.xy / max(q.w, 0.05) * 0.5 + 0.5, log2(max(1.0, wide * 60.0)));
  return c * (1.0 - o.a) + o.rgb;
}
/** A light in the way l, mirrored by water whose slopes lie round m (to us, across) with the mean square v; e: how much of the water is seen. */
float glint(vec3 l, vec3 d, vec2 to, vec2 m, float v, float e) {
  vec3 h = unit(l - d);
  vec2 s = vec2(dot(h.xz, to), dot(h.xz, vec2(-to.y, to.x))) / max(h.y, 0.05) - m;
  float f = 0.02 + 0.98 * edgeOn(dot(h, l), 5.0);
  return f * exp(-0.5 * dot(s, s) / v) / (TAU * v) / (4.0 * sq(sq(max(h.y, 0.3))) * e);
}

/** The rain's splashes near us: each a thin spike of water that stands up and falls back. We look the way away goes, down as steep as tan_. */
float splashes(vec2 p, vec2 away, float tan_, float fx) {
  float s = 0.0;
  for (int l = 0; l < 3; l++) {
    vec2 cell = vec2(0.27, 0.50) * (1.0 + 0.4 * float(l)), g = p / cell + float(l) * vec2(0.37, 0.61), id = floor(g);
    float r = hash21(id + float(l) * 71.0), t = uAir.z * (1.9 + 0.5 * r) + r * 9.0, k = mod(floor(t), 251.0), a = fract(t) * 2.6;
    if (a > 1.0 || hash21(id + k * 1.7) > uAir.x) continue;
    vec2 o = (fract(g) - vec2(0.12 + 0.76 * hash21(id * 1.3 + k), 0.97)) * cell;
    o.x -= o.y * away.x / min(away.y, -0.3);
    float h = -o.y * tan_, top = min(0.018 + 0.05 * sq(hash21(id * 2.1 + k + 5.0)), 0.9 * cell.y * tan_) * 4.0 * a * (1.0 - a), w = 0.006, b = 0.6 * fx;
    s += (0.15 + 1.1 * sq(hash21(id * 1.9 + k + 11.0))) * exp(-sq(o.x) / (w * w + b * b)) * w / sqrt(w * w + b * b) * step(0.0, h) * smoothstep(top, top * 0.4, h);
  }
  return s;
}
/** Two numbers round 0 with the mean square 1, for the cell c: what the smallest waves do there, each at its own pace. */
vec2 shimmer(vec2 c) {
  float a = hash21(c), b = hash21(c + 37.0);
  float r = sqrt(-2.0 * log(0.02 + 0.98 * a)), w = TAU * b + uAir.z * (5.0 + 7.0 * fract(b * 7.0));
  return r * vec2(cos(w), sin(w * 0.83 + 1.0));
}

void main() {
  float day = uSky.x, high = uStand.y - LAKE, storm = uGust.y, rain = uAir.x;
  vec3 dir = vP - uStand;
  float pix = 2.0 * uTan.y / uRes.y, Z = max(-dir.z, 1.0), len = max(length(dir.xz), 1.0);
  float fx = Z * pix, fz = len * Z * pix / high;           // what a pixel covers, across and along
  vec2 q0 = dir.xy / Z, away = dir.xz / len, to = -away, P = vP.xz;
  float deep = LAKE - groundAt(P);                         // (how deep the water is)
  float fair = smoothstep(0.20, 0.80, day) * (1.0 - smoothstep(0.45, 0.80, storm));
  still = fair * (1.0 - exp(-sq(q0.x - uSunAt.x) * 85.0));
  float up = fair > 0.0 ? q0.y + farShore(q0.x) * fair : -1.0;     // how far over the far shore's line this is
  float rough = ruffled(P, fz);
  rough = mix(rough, 0.75, still * smoothstep(0.0011, 0.0003, abs(up + 0.0026)) * smoothstep(0.50, 0.66, vnoise(vec2(q0.x * 6.0 + 90.0, 2.5))));   // (before it, here and there, a thin lane of wind: a bright line)
  float a0 = mix(0.80 + 0.35 * rough, 0.42 + 0.60 * rough, still) * smoothstep(-0.05, 0.10 + 5.0 * uWater.x, deep), a1 = rough * smoothstep(-0.08, 0.25, deep) * 0.9 + mix(0.1, 0.05, still), a2 = rough;
  float near = 1.0 - smoothstep(70.0, 190.0, len);
  // the ground's light, for the foam and what floats
  vec3 sky = (uZenith * 1.4 + uHaze) * mix(0.72, 1.0, day), sunE = uSunC * uSunAt.z * mix(0.35, 1.0, sunFree()) * (0.75 + 0.5 * uWater.w);
  vec3 white = mix(1.25, 0.8, day) * sky + 0.5 * sunE + uBolt.z * vec3(0.45, 0.5, 0.6);
  vec3 body = mix(vec3(0.012, 0.030, 0.030), vec3(0.010, 0.042, 0.048), day) * (lum(sky) * 1.7) + sky * 0.012 + sunE * vec3(0.004, 0.016, 0.014);
  // the kick's ring: a soft swell that opens under the sun
  vec2 rc = P - vec2(uSunAt.x * 40.0, -46.0); float rr = length(rc), rx = (rr - uWater.y * 19.0) / 3.2;
  vec2 ring = uWater.z * 0.055 * rc / max(rr, 0.5) * cos(rx * 2.2) * exp(-rx * rx) * smoothstep(0.0, 4.0, rr);

  vec3 sum = vec3(0.0);
  float jit = hash21(gl_FragCoord.xy) - 0.5;
  // (four rays to a pixel where it covers much of the water; seen from above, or near by, two do, and one where it is a hand's width: there nothing in it is finer than the pixel)
  int rays = fz < 0.04 ? 1 : fz < mix(0.50, 0.16, fair) ? 2 : 4; float RAYS = float(rays);
  for (int k = 0; k < rays; k++) {
    // ---- where this ray meets the water
    vec2 o = vec2(rays == 1 ? 0.0 : k == 0 ? -0.375 : k == 1 ? 0.125 : k == 2 ? 0.375 : -0.125, (float(k) + 0.5 + 0.8 * jit) / RAYS - 0.5);
    vec2 q = q0 + o * pix;
    q.y = min(q.y, -0.00025);
    float z = (uStand.y - vP.y) / -q.y;
    vec2 p = uStand.xz + vec2(q.x, -1.0) * z;
    float D = max(z * length(vec2(q.x, 1.0)), 1.0), tan_ = high / D;
    if (near > 0.0) {
      float H = uWater.x * a0 * 2.6, y0 = H, e0 = 0.0, y = H;
      for (int i = 0; i <= 11; i++) {
        y = H * (1.0 - 2.0 * float(i) / 11.0);
        vec2 x = p + to * y / tan_;
        float e = textureLod(uW0, on(x, uTurn0), 0.0).r * a0 * near - y;
        if (e >= 0.0) { float t = i == 0 ? 0.0 : clamp(e0 / min(e0 - e, -1e-5), 0.0, 1.0); y = mix(y0, y, t); break; }
        y0 = y; e0 = e;
      }
      p += to * y / tan_;
    }
    // ---- its slopes there, and how rough it is below what we can see
    float f = max(sqrt(fx * fz / RAYS), fx) * 0.8;
    vec4 w0 = textureLod(uW0, on(p, uTurn0), log2(max(f * uTurn0.z, 1.0))), w1 = textureLod(uW1, on(p, uTurn1), log2(max(f * uTurn1.z, 1.0))), w2 = textureLod(uW2, on(p, uTurn2), log2(max(f * uTurn2.z, 1.0)));
    vec2 m = w0.yz * a0 + w1.yz * a1 + w2.yz * a2 + ring;
    float v = max(w0.w - 0.5 * dot(w0.yz, w0.yz), 0.0) * a0 * a0 + max(w1.w - 0.5 * dot(w1.yz, w1.yz), 0.0) * a1 * a1 + max(w2.w - 0.5 * dot(w2.yz, w2.yz), 0.0) * a2 * a2 + 0.00012 + mix(0.0016, 0.007, storm) * a2 * a2;
    if (rain > 0.01) {
      vec4 r = textureLod(uRings, p / 1.9, log2(max(f * 256.0 / 1.9, 1.0)));
      m += r.yz * 1.7; v += 2.9 * max(r.w - 0.5 * dot(r.yz, r.yz), 0.0) + 0.004 * rain;
    }
    float s = sqrt(v);
    vec2 t = -vec2(dot(m, to), dot(m, vec2(-to.y, to.x)));   // how far it leans to us, and across
    // ---- the slopes that are seen: those that face us, the more the steeper
    float x = (tan_ + t.x) / s, u = 0.5 * (x + sqrt(x * x + 6.2832)), lean = s * u - tan_, wide = s * min(1.0, 0.52 * u);
    float seen = max(s * 0.5 * (x + sqrt(x * x + 0.6366)), 0.004);
    vec3 d = normalize(vec3(q, -1.0)), across = vec3(-to.y, 0.0, to.x), us = vec3(to.x, 0.0, to.y);
    vec3 col = vec3(0.0); float F = 0.0;
    float lod = log2(max(1.0, wide * 900.0)) - 0.5;
    float two = max(smoothstep(0.55, 0.92, still), 1.0 - smoothstep(0.0, 0.15, fair));   // (three looks, spread as the slopes are; on smooth water each is drawn out so far that two do, and in the storm there is nothing but gray to be seen in it: the middle one fades)
    for (int i = 0; i < 3; i++) {
      if (i == 1 && two >= 1.0) continue;
      float side = 0.1667 + 0.3333 * two, g = float(i - 1) * inversesqrt(6.0 * side), wt = i == 1 ? 1.0 - 2.0 * side : side;
      vec3 n = unit(vec3(0.0, 1.0, 0.0) + us * (lean + g * 1.732 * wide) + across * t.y), r = reflect(d, n);
      float fr = 0.02 + 0.98 * edgeOn(-dot(d, n), 5.0);
      fr *= mix(1.0, sqrt(fr), still);                    // (on a fair day the lake's own dark shows sooner towards us)
      col += wt * fr * mirroredAt(vec3(p.x, LAKE, p.y), r, lod, wide); F += wt * fr;
    }
    // ---- under it: the lake's own colour, and near the shore its stones
    vec3 in_ = body * (1.0 + 1.5 * clamp(w0.x * a0 / max(uWater.x, 0.02), 0.0, 2.0) * storm);
    float dp = deep > 4.0 ? deep : LAKE - groundAt(p);
    if (dp < 2.2) {
      vec2 pb = p + away * max(dp, 0.0) * 1.1 - m * 0.4 * max(dp, 0.0);
      vec3 stone = textureLod(uPebbles, pb * 0.55, log2(max(f * 1024.0 * 0.55, 1.0))).rgb;
      vec3 through = exp(-max(dp, 0.0) * mix(vec3(3.4, 2.3, 2.6), vec3(1.5, 0.75, 0.95), day) * 1.5);
      in_ = mix(in_, stone * (sky * 0.9 + sunE * 0.7), through);
    }
    col += (1.0 - F) * in_;
    // ---- the lights in it
    // most of what a pixel is too coarse to show is still a handful of facets, not a cloud of them: they sparkle one by one
    vec2 grain = exp2(ceil(log2(max(vec2(fx, fz / RAYS) * 0.9, vec2(0.03, 0.05)))));
    float few = 0.86 / (1.0 + 0.05 * grain.x * grain.y), vg = v * (1.0 - few) + 0.00025;
    t += sqrt(v * few) * shimmer(floor(p / grain));
    if (uSunAt.z > 0.004) col += uSunC * uSunAt.z * patchAt(p * 0.25) * (min(0.11 * (0.6 + 0.9 * uWater.w) * glint(sunWay(), d, to, t, vg, seen), mix(13.0, 5.0, uMorn.x)) + (uMorn.x > 0.0 ? uMorn.x * min(0.10 * glint(sunWay(), d, to, t, vg * 7.0 + 0.004, seen), 1.6) : 0.0));   // (a low sun lays a wide road on it, broken by the waves)
    if (uLamps > 0.01) {
      int c = int(floor((q.x + 0.85) / 1.7 * float(LAMPS)));
      for (int i = max(c - 1, 0); i <= min(c + 1, LAMPS - 1); i++) { vec3 l = lampAt(i); col += lampCol(i) * l.z * mix(1.0, 0.1, min(day * 2.0, 1.0)) * min(0.0026 * glint(normalize(vec3(l.xy, -1.0)), d, to, t, vg, seen), 3.0); }
    }
    if (uBolt.w > 0.01) for (int i = 0; i < 3; i++) col += uBolt.z * vec3(0.8, 0.88, 1.0) * min(0.012 * glint(normalize(vec3(uBolt.x, uBolt.y * (0.25 + 0.4 * float(i)), -1.0)), d, to, t, vg, seen), 2.0);
    for (int i = 0; i < uLit; i++) col += cellC(0.3) * uCell[i].w * min(0.016 * glint(unit(uCell[i].xyz), d, to, t, vg, seen), 1.6);   // (under each cell of light in the clouds a way of light lies on the water)
    // ---- the foam: where waves broke, and where they come to the shore
    float fo = textureLod(uFoam, on(p, uTurn0), log2(max(f * uTurn0.z, 1.0))).r * smoothstep(0.55, 1.15, rough) * smoothstep(0.0, 0.5, dp);
    if (fo > 0.002 || dp < 0.7) {
      float lace = 0.5 * vnoise(p * vec2(4.0, 5.0)) + 0.3 * vnoise(p * vec2(11.0, 13.0)) + 0.2 * vnoise(p * 29.0);
      fo *= 0.35 + 0.65 * smoothstep(0.25, 0.60, vnoise(p * vec2(0.50, 0.42) + 3.0));    // (a crest breaks here and there, not all along)
      fo = smoothstep(0.84 - 0.80 * fo, 1.14 - 0.50 * fo, lace + 0.15);
      if (dp < 0.7) {
        // in a wind the waves trip over the ground a few steps out, and roll in white
        float surf = smoothstep(0.05, 0.12, dp) * smoothstep(0.62, 0.22, dp) * storm * smoothstep(0.35, 1.5, w0.x * a0 / max(uWater.x * clamp(dp * 3.0, 0.2, 1.0), 0.01) + 0.5 * lace);
        fo = max(fo, surf * smoothstep(0.30, 0.60, lace));
        // and where the last of the water runs out there is a line of bubbles, and scraps of the one before it
        float d2 = dp + swashAt(p), line = smoothstep(0.035, 0.004, d2) + 0.55 * smoothstep(0.10, 0.05, d2) * smoothstep(0.45, 0.6, vnoise(p * vec2(0.8, 2.2) + vec2(uAir.z * 0.15, 0.0)));
        float here = vnoise(vec2(p.x * 1.3 + uAir.z * 0.11, uAir.z * 0.23)) * 0.7 + vnoise(vec2(p.x * 5.0, uAir.z * 0.4)) * 0.3;
        fo = max(fo, line * smoothstep(0.30, 0.66, lace + 0.08 * storm) * smoothstep(0.22, 0.72, here + 0.12 * storm) * 0.95);
      }
      col = mix(col, white, 0.88 * clamp(fo, 0.0, 1.0));
    }
    if (rain > 0.01) {
      col = mix(col, white * 0.55, 0.14 * rain);
      if (len < 90.0) col += white * 1.5 * min(splashes(p, away, tan_, fx), 1.0) * rain * smoothstep(90.0, 50.0, len);
    }
    sum += col / RAYS;
  }
  vec3 mist = (vec3(0.05, 0.058, 0.068) + uHaze * 0.32) + uBolt.z * 0.10;
  sum = mix(sum, mist, rain * storm * smoothstep(30.0, 260.0, len) * 0.45);
  sum = mix(sum, uHaze * mix(0.62, 0.9, day), 1.0 - exp(-len * mix(0.00010, 0.0006, rain)));
  float a = 1.0;
  if (uAloft.x > 0.0) {                                   // as we rise the cloud closes over it, in wisps
    float k = clamp((uAloft.x - 0.10) / 0.45, 0.0, 1.0), wisp = fbm(q0 * vec2(2.6, 5.0) + vec2(uAir.w * 9.0, uAloft.y * 6.0));
    a = 1.0 - smoothstep(0.0, 1.0, k * 1.7 - 0.7 * clamp(wisp, 0.0, 1.0));
  }
  sum = clamp(sum, 0.0, 24.0) * a;
  if (fair > 0.0 && uAloft.x <= 0.0) {
    // the far shore: over its line there is land, as in the sky's picture. The bank's foot is dark, and so is its mirror
    float dry = clamp(0.5 + up / pix, 0.0, 1.0);
    vec3 bank = textureLod(uMirror, vec2(clamp(q0.x / 2.72 + 0.5, 0.002, 0.998), 0.0235 + max(up, 0.0)), 0.0).rgb;
    float dark = fair * mix(0.62, 0.10, smoothstep(0.08, 0.45, lum(bank))) * (0.35 + 0.65 * smoothstep(0.25, 0.65, vnoise(vec2(q0.x * 24.0, 5.5))));   // (less where the haze lies before it)
    float mist = smoothstep(0.18, 0.40, day) * (1.0 - smoothstep(0.60, 0.95, day));      // (it lies on the water after the rain: the shore's line is lost in it)
    dark *= 1.0 - 0.8 * mist;
    sum *= 1.0 - dark * exp(min(up, 0.0) / 0.0011);
    sum = mix(sum, bank, 0.62 * mist * exp(min(up, 0.0) / 0.0042) * (0.45 + 0.55 * vnoise(vec2(q0.x * 7.0 + uAir.w * 5.0, 8.5))));
    sum = mix(sum, bank * (1.0 - dark * smoothstep(0.0018, 0.0, up)), dry);
  }
  gl_FragColor = vec4(sum, a);
}`;

/** The lake as a mesh: fine rows and columns where it meets our shore, a few wide ones to the horizon. */
function sheet(): THREE.BufferGeometry {
  const xs: number[] = [-6000, -900, -200, -90], zs: number[] = [];
  for (let x = -60; x <= 60; x += 0.5) xs.push(x);
  xs.push(90, 200, 900, 6000);
  for (let z = -19.5; z > -34; z -= 0.25) zs.push(z);
  zs.push(-36, -40, -60, -120, -400, -1500, -7980);
  const pos = new Float32Array(xs.length * zs.length * 3), idx: number[] = [], w = xs.length;
  zs.forEach(function (z, j) { xs.forEach(function (x, i) { pos.set([x, LAKE, z], (j * w + i) * 3); }); });
  for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < w; i++) {
    if (Math.abs(xs[i]) <= 60 && groundAt(xs[i], zs[j + 1]) > LAKE + 0.25 && -zs[j + 1] < shoreAt(xs[i]) - 1) continue;   // under the meadow there is none
    const a = j * w + i; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** One tile and its waves. */
class Tile {
  readonly target: THREE.WebGLRenderTarget;
  readonly pass: THREE.Scene;
  readonly turn: THREE.Vector4;
  private k: THREE.Vector4[] = [];
  private spin: number[] = [];     // how fast each wave swings (1/s), its wave number (1/m), its share of the lengths
  private wave: number[] = [];
  private share: number;
  constructor(private how: typeof TILES[number], salt: number) {
    const taken: { [key: string]: boolean } = {}, n0 = how.wide / how.long, n1 = how.wide / how.short;
    this.share = Math.log(n1 / n0) / how.waves;
    for (let i = 0; i < 56; i++) {
      if (i >= how.waves) { this.k.push(new THREE.Vector4(1, 0, 0, 0)); continue; }
      const n = n0 * Math.pow(n1 / n0, (i + 0.5) / how.waves);
      let x = 0, z = 0;
      for (let t = 0; t < 40; t++) {
        // each wave its own way, most of them near the wind's; the shorter the further from it
        const u = hash(i * 3.7 + salt + t * 11.3) + hash(i * 5.3 + salt * 2 + t * 7.9) - 1, a = WAY + u * lerp(1.0, 2.2, salt / 2) + how.turn;
        x = Math.round(n * Math.cos(a)); z = Math.round(n * Math.sin(a));
        if ((x || z) && !taken[x + ' ' + z]) break;
      }
      taken[x + ' ' + z] = true;
      const k = TAU * Math.hypot(x, z) / how.wide;
      this.k.push(new THREE.Vector4(x, z, 0, hash(i * 9.1 + salt * 31) * TAU));
      this.wave.push(k); this.spin.push(Math.sqrt(9.81 * k * (1 + (k / 370) * (k / 370))));
    }
    this.target = new THREE.WebGLRenderTarget(how.size, how.size, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    this.target.textures[1].generateMipmaps = false; this.target.textures[1].minFilter = THREE.LinearFilter;
    const c = Math.cos(how.turn), s = Math.sin(how.turn);
    this.turn = new THREE.Vector4(c / how.wide, s / how.wide, how.size / how.wide, 0);
    this.pass = alone(full(new THREE.ShaderMaterial(Object.assign({
      uniforms: { uK: { value: this.k }, uTile: { value: new THREE.Vector4(how.wide, how.chop, c, s) }, uCount: { value: how.waves } },
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: '#define TAU 6.28318531\n' + WAVES_FS, glslVersion: THREE.GLSL3,
    }, PLAIN))));
  }
  /** The waves run on for dt seconds under this wind (0..1); returns how high they go (the root of their mean square, m). */
  run(dt: number, wind: number): number {
    const peak = TAU / lerp(4.2, 8.0, wind), long = Math.pow(wind, 1.25);
    let sum = 0;
    for (let i = 0; i < this.wave.length; i++) {
      const k = this.wave[i], w = this.k[i], r = k / peak;
      // the slopes' mean square that belongs to this length: the wind's sea from its longest wave on, and the old swell
      const sea = this.how.long > 5 ? lerp(0.0002, 0.0140, long) * Math.exp(-1.25 / (r * r)) * (1 + 1.6 * Math.exp(-(r - 1) * (r - 1) / 0.08)) : lerp(0.0046, 0.0100, long);
      const l = TAU / k, swell = 0.0004 * (1 + 1.4 * (1 - wind)) * Math.exp(-(l - 6.5) * (l - 6.5) / 5);
      w.z = Math.sqrt(2 * (sea + swell) * this.share) / k;
      w.w = (w.w - this.spin[i] * dt) % TAU;
      sum += w.z * w.z / 2;
    }
    return Math.sqrt(sum);
  }
}

export class Lake implements Part {
  uWater = { value: new THREE.Vector4() };
  outside: THREE.Object3D[];
  passes: THREE.Object3D[];
  private tiles = TILES.map(function (t, i) { return new Tile(t, i); });
  private foam = [0, 1].map(function () { return new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); });
  private rings = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  private uFoam = { value: null as THREE.Texture | null };      // the foam as it was, for its own pass; and as it is
  private uFoamNow = { value: null as THREE.Texture | null };
  private uAge = { value: 1 };
  private uRain = { value: new THREE.Vector2() };
  private foamPass: THREE.Scene;
  private ringPass: THREE.Scene;
  private surface: THREE.Mesh;
  /** What stands in the water (the pier, the stones): the scene names it here, and the water shows it. */
  standing: THREE.Object3D[] = [];
  private under = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private underPass = new THREE.Scene();
  private underEye = new THREE.PerspectiveCamera();
  private uUnderM = { value: new THREE.Matrix4() };
  private uStands = { value: 0 };
  private fresh = true;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private kit: Kit, mirror: THREE.Texture) {
    const T = this.tiles;
    mirror.anisotropy = 6;                               // (it is read in upright lines)
    this.uFoam.value = this.foam[0].texture; this.uFoamNow.value = this.foam[1].texture;
    this.foamPass = alone(full(mat(kit, FULL_VS, FOAM_FS, { uBreak: { value: T[0].target.textures[1] }, uFoam: this.uFoam, uAge: this.uAge }, PLAIN)));
    this.ringPass = alone(full(mat(kit, FULL_VS, RINGS_FS, { uRain: this.uRain }, PLAIN)));
    this.surface = mesh(sheet(), mat(kit, LAKE_VS, LAKE_FS, {
      uMirror: { value: mirror }, uWater: this.uWater, uW0: { value: T[0].target.textures[0] }, uW1: { value: T[1].target.textures[0] }, uW2: { value: T[2].target.textures[0] },
      uTurn0: { value: T[0].turn }, uTurn1: { value: T[1].turn }, uTurn2: { value: T[2].turn }, uFoam: this.uFoamNow, uRings: { value: this.rings.texture }, uPebbles: { value: kit.stock.picture('pebbles.webp', { repeat: true, colour: true }) },
      uUnder: { value: this.under.texture }, uUnderM: this.uUnderM, uStands: this.uStands,
    }, OVER), 2);                                         // (OVER: drawn after all that hides it)
    this.underEye.matrixAutoUpdate = false;
    this.outside = [this.surface];
    this.passes = T.map(function (t) { return t.pass as THREE.Object3D; }).concat([this.foamPass, this.ringPass]);
  }
  enter(): void { this.fresh = true; }
  resize(w: number, h: number): void { this.under.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1)); }
  update(n: Now): void {
    const wind = c01(n.look.wind), T = this.tiles, high = T[0].run(n.dt, wind);
    T[1].run(n.dt, wind); T[2].run(n.dt, wind);
    // the ring opens, and is gone before the next kick can open another
    const a = n.ring, ring = 0.8 * n.intensity * c01(a / 0.12) * c01(1.25 - a * 1.25);
    this.uWater.value.set(high, Math.min(a, 2), ring * ring * (3 - 2 * ring), Math.min(1, n.f.audio.high));
    this.uAge.value = Math.exp(-n.dt / 2.2);
    this.uRain.value.set(n.clock % 3600, c01(n.look.rain));
    this.surface.visible = groundSeen(n.look.aloft);
  }
  draw(r: THREE.WebGLRenderer): void {
    if (!this.surface.visible) return;
    if (this.fresh) { this.fresh = false; for (const f of this.foam) { r.setRenderTarget(f); r.clear(); } }
    for (const t of this.tiles) { r.setRenderTarget(t.target); r.render(t.pass, this.flat); }
    if (this.uRain.value.y > 0.01) { r.setRenderTarget(this.rings); r.render(this.ringPass, this.flat); }
    this.uStands.value = this.standing.length ? 1 : 0;
    if (this.standing.length) this.drawUnder(r);
    this.foam.reverse();
    this.uFoam.value = this.foam[0].texture; this.uFoamNow.value = this.foam[1].texture;
    r.setRenderTarget(this.foam[1]); r.render(this.foamPass, this.flat);
  }
  /** What stands in the water as the water sees it: from an eye as far under the lake as ours is over it, and nothing below the level. */
  private drawUnder(r: THREE.WebGLRenderer): void {
    const e = this.underEye, o = this.kit.outside, P = e.projectionMatrix;
    // the eye turned over at the level; its picture is turned left to right too, or every face would be seen from its back
    e.matrixWorld.copy(OVERTURN).multiply(o.matrixWorld).multiply(LEFT_RIGHT); e.matrixWorldInverse.copy(e.matrixWorld).invert();
    P.copy(o.projectionMatrix);
    this.uUnderM.value.multiplyMatrices(P, e.matrixWorldInverse);
    // the near plane laid on the lake (Lengyel): what lies under water is cut off
    const c = PL.set(0, 1, 0, -LAKE).applyMatrix4(M4.copy(e.matrixWorld).transpose()), p = P.elements;
    const k = 2 / ((Math.sign(c.x) + p[8]) / p[0] * c.x + (Math.sign(c.y) + p[9]) / p[5] * c.y - c.z + (1 + p[10]) / p[14] * c.w);
    p[2] = c.x * k; p[6] = c.y * k; p[10] = c.z * k + 1; p[14] = c.w * k;
    e.projectionMatrixInverse.copy(P).invert();
    this.underPass.children = this.standing;              // (they stay children of the picture outside)
    this.underPass.matrixWorldAutoUpdate = false; e.matrixWorldAutoUpdate = false;
    r.setRenderTarget(this.under); r.clear(); r.render(this.underPass, e);
  }
}
const PL = new THREE.Vector4(), M4 = new THREE.Matrix4();
/** The world turned over at the lake's level, and an eye's left made its right. */
const OVERTURN = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * LAKE, 0, 0, 1, 0, 0, 0, 0, 1), LEFT_RIGHT = new THREE.Matrix4().makeScale(-1, 1, 1);
