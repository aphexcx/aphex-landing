// The sky and what stands against it: three photographed skies (a storm, clouds that break, a fair day) between which the
// weather goes, the sun, the lightning in the clouds, the word in them; the far shore; and, up in the storm, the towers of
// cloud we fly between and the word, which is one of them, marched through a tiling 3D noise.
//
// It draws three things: the backdrop of the picture outside; the MIRROR, the same backdrop on a sheet that does not turn
// with the camera (x -1.36..1.36, y -0.02..0.98 in the plane one unit ahead), with mipmaps: what the lake shows; and what
// closes over the land as we rise.

import * as THREE from 'three';
import { U } from '../../scene';
import { ease, mod } from '../kit';
import { alone, c01, FULL_VS, full, groundSeen, hash, Kit, lerp, mat, Now, OVER, Part, PLAIN } from './contract';
import { DISC, fireOnClouds, MORNING, morningSky, RIDGE } from './sunrise';
import { DECK, riseAt } from './way';


// ---------------------------------------------------------------------------
// The clouds' noise: a small tiling block, once for the page

let puffs: THREE.Data3DTexture | null = null, towers: THREE.DataTexture | null = null;
/** How high the towers stand, as that map has it (0 to 1), and how fine it is. */
const MAP = 256, heights = new Float32Array(MAP * MAP);
/** The same as topAt() in the march, without the lane and without its lean: how high the cloud stands at x, z of the storm. */
export function towerAt(x: number, z: number): number { const at = function (v: number): number { return mod(Math.floor(v * 0.055 * MAP), MAP); }; return -2.6 + 6.4 * heights[at(z) * MAP + at(x)]; }
/**
 * 64^3, tiling. Red: billows, heaped domes with creases between them (the inside of round cells, three sizes); green: the same,
 * fine; blue: smooth noise, for what has no heads: rags of cloud. And with it a tiling map (one tile is 1 / 0.055 units wide)
 * that is asked at every step of the march: how high the towers stand (red, 0..1), how much light the deck over them lets through (green).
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
  const M = MAP, high = new Uint16Array(M * M * 4), blue = function (u: number, v: number, w: number): number { return 0.55 * s1(u, v, w) + 0.3 * s2(u, v, w) + 0.15 * s3(u, v, w); }, H = THREE.DataUtils.toHalfFloat;
  for (let y = 0, o = 0; y < M; y++) for (let x = 0; x < M; x++, o += 4) {
    const u = (x + 0.5) / M, v = (y + 0.5) / M;
    heights[y * M + x] = ease((0.6 * blue(u, v, 0.21) + 0.4 * blue(3 * u + 0.4, 3 * v + 0.4, 0.73) - 0.28) / 0.50);
    high[o] = H(heights[y * M + x]); high[o + 1] = H(0.35 + 1.25 * ease((blue(u, v, 0.55) - 0.36) / 0.30)); high[o + 3] = H(1);
  }
  towers = new THREE.DataTexture(high, M, M, THREE.RGBAFormat, THREE.HalfFloatType);
  towers.wrapS = towers.wrapT = THREE.RepeatWrapping; towers.minFilter = towers.magFilter = THREE.LinearFilter;
  towers.needsUpdate = true;
  return puffs;
}
// Up in the storm we fly, through a lane between towers of cloud: they stand still in a world of their own, we are at one place
// in it (uFly) and that moves on. They are marched on a picture of their own, as the camera sees it. One unit is a hundred metres.
const STORM = /* glsl */ `
uniform highp sampler3D uPuffs;
uniform float uDots;                                      // where the march's dots stand in this frame
#define INSIDE 1.50                                       // how much more light there is in the clouds we go through than on the towers: those are the night the lightning needs, but in here one has to see something go by
#define WORD_FAR 6.5                                      // how far off the word stands, and how deep it is to either side (a share of half its width)
#define WORD_DEEP 0.075
/** From the way the world lies to the way the storm does: we turn in it as we fly. */
vec3 storms(vec3 v) { float c = cos(uFly.w), s = sin(uFly.w); return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }
/** What is far off in there: the gray it all goes into, lighter above. */
vec3 murk(float up) { return mix(vec3(0.010, 0.013, 0.019), vec3(0.030, 0.036, 0.046) + uHaze * 0.12, smoothstep(-0.50, 0.40, up)); }
`;
const CLOUD_FS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSdf, uTowers;
uniform vec4 uCloudWord;                                  // the word in the storm: where, how wide, its light
uniform float uHeads;                                     // how far the towers' heads may stand before the word
uniform float uRush;                                      // how near we are to our top speed: light and dark that go by too fast are a strobe, so in a cloud its masses stand closer then
uniform vec4 uBody;                                       // THE CLOUD IN OUR WAY (Sky.meet): how far off its near side is and its far side, along our way (under 0: behind us); how much of a cloud it is, 0..1; half its width
uniform float uHollow;                                    // and while it is still far off the word stands clear in a hollow of it: how much
uniform vec4 uMoved;                                      // from the storm's world to that cloud's own (it may move a little); how high over us its top is
uniform vec4 uDeck;                                       // THE DECK between the land and the storm: how high over us its underside is, and its top; how much of it is seen, and whether it is there at all
layout(location = 1) out highp vec4 gFar;                 // how far off what is seen here is: how much of a blur our speed makes of it (AIR_FS); and how much of the word's own distance is seen here: so much of its glow too
const vec3 KEY = vec3(-0.42, 0.74, -0.52);                // where the light comes from: high up on the left and behind them: it takes their edges
/** How high the cloud stands at x (in the storm), c: the same place from us. There is a lane before us, the way we shall fly: it bends as we do and wanders a little. */
float topAt(vec2 x, vec2 c) {
  float h = -2.6 + 6.4 * textureLod(uTowers, x * 0.055, 0.0).r;
  float ahead = -c.y, on = uPace.x + ahead, o = c.x - 0.5 * uPace.w * ahead * ahead + 0.45 * sin(on * 0.31);
  return h - (4.3 + 0.8 * sin(on * 0.47 + 1.0)) * exp(-o * o * 0.42);
}
/** (Their sides are no walls: they lean out and in. So slowly that all that lies round a place leans as it does) */
vec2 leanAt(vec3 w) { return (textureLod(uPuffs, w * 0.10 + 0.7, 2.0).b - 0.5) * vec2(4.5, -4.5); }
/** How deep in the cloud a place is (under 0: outside, about so far). fine: 0 its heaps only, 1 the heads on them, 2 all of it. */
float roof, billow;
float deepAt(vec3 w, vec2 c, vec2 lean, float lod, int fine, out float crease) {
  crease = 0.5;
  float swell = (textureLod(uPuffs, w * vec3(0.23, 0.20, 0.23), 0.0).r - 0.62) * 1.9, x = 0.50 * (topAt(w.xz + lean, c + lean) - w.y) + swell;
  if (fine > 1) {                                         // over us hangs a deck, in places low: we go under it. (It gets no light but from the side: it is not asked for that)
    float y = 0.55 * (w.y - 6.6 + 5.0 * textureLod(uTowers, (w.xz - lean) * 0.055 + 0.37, 0.0).r - 1.5 * exp(-c.x * c.x * 0.4)) + swell;
    roof = smoothstep(-0.2, 0.2, y - x); x = max(x, y);
  }
  if (fine < 1 || x < -0.40) return x;
  float b = textureLod(uPuffs, w * 0.83 + 0.31, max(lod - 0.3, 0.0)).r;
  x += (b - 0.62) * 0.75; crease = billow = b;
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
  vec3 at = o * vec3(2.0, 2.4, 2.0) + vec3(-0.020 * uAir.z, 0.0, 0.030 * uAir.z);
  vec4 n = textureLod(uPuffs, at, 0.0); float b = n.r, h = textureLod(uPuffs, at * 2.7 + 0.4, 0.0).r, rag = textureLod(uPuffs, at * 1.6 + 0.2, 0.0).b;
  float e = (textureLod(uSdf, clamp(vec2(o.x * 0.5 + 0.5, o.y * 2.0 + 0.5), 0.004, 0.996), 0.0).r - 0.5) * 0.25 + max(abs(o.x) - 1.0, 0.0) + max(abs(o.y) - 0.25, 0.0);
  crease = clamp(0.40 + 0.34 * h + 0.55 * (b - 0.5) + 0.75 * (h - textureLod(uPuffs, at * 2.7 + 0.4 + vec3(-0.06, 0.10, -0.03), 0.0).r), 0.0, 1.3);
  return (0.033 - length(vec2(max(e + 0.030, 0.0), o.z)) + (b - 0.62) * 0.040 + (h - 0.62) * 0.030 + (rag - 0.5) * 0.034) * 22.0;
}
/**
 * THE CLOUDS WE FLY THROUGH: how deep inside one a place is by its outline alone (units; under 0: outside). The one in our way
 * closes round us from the sides and opens before us in the middle first; the deck lies flat over the land.
 */
float outline(vec3 p) {
  float deck = min(p.y - uDeck.x, uDeck.y - p.y);
  if (uBody.z < 0.002) return deck;
  float ahead = -p.z, o = p.x - 0.5 * uPace.w * ahead * ahead, wrap = 0.12 * min(o * o, 9.0);
  return max(deck, min(min(ahead - uBody.x + wrap, uBody.y + wrap - ahead), min(uBody.w - abs(o), uMoved.w - p.y)));
}
/**
 * And with all that is in it. It is no fog: masses of cloud, small ones on big ones, with air between them that is only a little
 * gray; seen from outside they stand together as one heap. m: the place in its own world, out_: its outline there, t: how far off.
 */
float gap;                                                // (how much of a hollow is here, for the word)
float apart;                                              // (how far we are in it ourselves: there its masses stand apart)
float skin, swell, full, lets;                            // (the same outline, uneven: under 0 we are outside; by how much; how close its masses stand together; how much light the clouds over it let through)
float massAt(vec3 m, float out_, float t, float lod, out float crease) {
  // (deep inside nobody sees how uneven it is)
  swell = out_ < 1.2 ? (textureLod(uPuffs, m * vec3(0.23, 0.20, 0.23), 0.0).r - 0.62) * 2.6 * smoothstep(1.2, 0.8, out_) : 0.0; skin = 0.7 * out_ + swell;
  vec2 wide = textureLod(uTowers, m.xz * 0.055 + 0.3, 0.0).rg;
  full = 0.06 - mix(mix(0.24, 0.02, uRush), 0.30, uDeck.w) * apart + mix(1.10 * smoothstep(1.5, 5.0, t), 0.40 * smoothstep(4.0, 9.0, t), apart) + (wide.r - 0.45) * 0.55 - 2.2 * (1.0 - max(uBody.z, uDeck.w)); lets = mix(1.0, wide.g, 0.45);
  float n = textureLod(uPuffs, m * 0.40 + 0.13, 0.0).r - 0.62, x = min(skin, n * 2.4 + full);
  if (gap > 0.0) x = min(x, 1.1 + 6.0 * n - 3.8 * gap);
  crease = 0.5;
  if (x < -0.40) return x;
  float b = textureLod(uPuffs, m * 0.83 + 0.31, max(lod - 0.3, 0.0)).r;
  x += (b - 0.62) * 0.75; crease = b;
  if (x < -0.12) return x;
  vec4 fine = textureLod(uPuffs, m * 2.7 + 0.17, lod + 1.0); float e = mix(fine.g, fine.b + 0.05, 0.75 * uDeck.w);   // (the deck has no heads: it is torn)
  crease = mix(b, e, 0.45);
  return x + (e - 0.55) * 0.20;
}
/** How much of it is in the light's way at a place near by, 0..1: its masses and its outline, no more. */
float shadeOf(vec3 m, vec3 p) { return clamp(3.0 * min(0.7 * outline(p) + swell, (textureLod(uPuffs, m * 0.40 + 0.13, 0.0).r - 0.62) * 2.4 + full), 0.0, 1.0); }
/** What shines at p, and from which way: a strike, all along its line, and the cells of light among the towers (cells.ts). within: how far we are in the cloud with it: there it strikes near us, and what stands between takes most of its light. Under 0: so little no eye sees, and it costs as much as the rest. */
float shineAt(vec3 p, float within, out vec3 to) {
  float s = 0.0; to = vec3(0.0);
  if (uBolt.w > 0.002) { vec3 o = vec3(uBolt.x, 0.0, -1.0) * mix(4.6, 2.2, within) - p; o.y = sign(o.y) * max(abs(uBolt.y * 3.4 - p.y) - uBolt.y * 3.0, 0.0); float o2 = dot(o, o); s = uBolt.w * mix(1.0, 0.55, within) * (0.80 / (1.0 + 0.6 * o2) + 0.04 / (1.0 + 0.08 * o2)) * exp(-1.2 * within * sqrt(o2)); to = o * s; }
  for (int i = 0; i < uLit; i++) { vec3 o = uCell[i].xyz - p; float l = uCell[i].w / sq(1.0 + dot(o, o) / uCellOf[i].x); s += l; to += o * l; }
  to = unit(to) * 0.26;
  return s - 0.03;
}
/** A cloud in so much of that light, past: how much of it gets here through what is in its way. The cloud's thin places glow, its heads stand dark before it. */
vec3 glowsIn(float s, float past, float crease) { return cellC(s) * s * 5.4 / (1.0 + 0.8 * s) * (0.03 + past) * (0.12 + 1.5 * crease * crease); }
/** How much of it gets past the towers: how much of them is there a little further on towards the light? Where nothing is, the cloud's face is lit, each head on the side that looks there. */
float pastThem(vec3 w, vec2 c, vec2 lean, float lod) { float no; return 1.0 / (1.0 + exp(9.0 * (deepAt(w, c, lean, lod, 1, no) - 0.06)));
}
void main() {
  vec3 d = unit(ray(vUv)), wd = storms(d), key = normalize(KEY), wk = storms(key), wo = uFly.xyz;
  vec3 sun = vec3(0.21, 0.225, 0.25) + uHaze * 0.42, sky = vec3(0.012, 0.017, 0.025) + uHaze * 0.09, glow = mix(uGlow, vec3(1.0), 0.25);
  float j = fract(dither(gl_FragCoord.xy) + uDots), t = 0.06 + 0.16 * j, T = 1.0, crease;
  // round the word the clouds stand back, those before it so that it is seen, those behind it in their own shade
  vec2 u = (d.xy / max(-d.z, 0.1) - uCloudWord.xy) / uCloudWord.z; float at = WORD_FAR / max(-d.z, 0.1), wide = uCloudWord.z * WORD_FAR, deep = WORD_DEEP * wide / max(-d.z, 0.1), clear = smoothstep(1.0, 0.0, length(max(abs(u) - vec2(0.80, 0.12), 0.0) / vec2(0.75, 0.80))) * smoothstep(0.0, 0.12, uCloudWord.w);
  float halo = exp(-2.2 * length(max(abs(u) - vec2(0.85, 0.15), 0.0)));
  vec3 col = vec3(0.0); float far = 0.0, there = -1.0, word = uCloudWord.w * smoothstep(0.42, 0.50, uAloft.x);
  // under the deck there is nothing but it: from where its heaps hang
  float under = uDeck.x - 1.3;
  if (under > 0.0) t = max(t, under / max(d.y, 1e-3));
  apart = smoothstep(-0.4, 1.0, outline(vec3(0.0)));
  vec3 shone = vec3(0.0); bool known = false;
  // (the air in there is lighter where the light comes from, and lighter and lighter before we are out; what stands in full light at its far side is the darker for it: together that is no flash)
  float leaves = smoothstep(4.0, 0.3, uBody.y) * step(0.002, uBody.z);
  float side = (0.05 + 0.23 * smoothstep(-0.75, 0.55, dot(d, normalize(vec3(-0.55, 0.80, -0.10))))) * (1.0 + 0.8 * leaves);
  for (int i = 0; i < 120; i++) {
    if (t > (under > 0.0 ? 15.0 : mix(17.0, 13.0, uDeck.w)) || T < mix(0.02, 0.05, uDeck.w)) break;   // (while the deck is there two kinds of cloud are asked at every step: less of each)
    if (there < 0.0 && t > at - deep) there = T;
    vec3 p = d * t, w = wo + wd * t;
    if ((w.y > 7.2 && wd.y > 0.0) || (p.y < under && wd.y <= 0.0)) break;   // (over all of them; out of the deck, and down to the land)
    if (abs(t - at) < deep && word > 0.002) {
      float x = wordAt((p + vec3(-uCloudWord.xy * WORD_FAR, WORD_FAR)) / wide, crease);
      if (x > 0.0) {
        float a = 1.0 - exp(-clamp(x * 1.7, 0.0, 1.0) * 0.7);
        col += T * a * mix(glow, vec3(1.0), 0.30) * word * mix(1.75, 1.15, smoothstep(0.28, 0.50, uCloudWord.z)) * (0.42 + 1.40 * crease) * (0.75 + 0.35 * clamp(x, 0.0, 1.0)); far += T * a * t; T *= 1.0 - a;
        t += 0.012 * wide * (0.7 + 0.6 * j);
        continue;
      }
    }
    // (the less of the ray is left, the longer its strides)
    float lod = log2(max(t * 0.14, 1.0)), out_ = outline(p), x = -9.0, thick = 0.0; bool mass = false;
    bool decks = uDeck.w > 0.0 && p.y < uDeck.y + 1.0;     // (in the deck, not in the cloud in our way)
    vec3 m = decks ? w : w + uMoved.xyz;
    if (out_ > -1.3) { gap = uHollow * (1.0 - uDeck.w) * clear * smoothstep(at + 3.0, at + 1.0, t); x = massAt(m, out_, t, lod, crease); mass = true; thick = smoothstep(-0.05, 0.40 + 0.18 * abs(uPace.y), skin) * max(uBody.z, uDeck.w); }   // (the faster we go the deeper is its edge: we are never out of its haze in one frame)
    vec2 lean = vec2(0.0);
    if (out_ < 0.5 && p.y > uDeck.y - 0.6) {               // (the towers stand on the deck; and none stands in the cloud we go through)
      float c2; lean = leanAt(w); billow = 0.6;
      float y = deepAt(w, p.xz, lean, lod, 2, c2);
      y -= 1.6 * exp(-t * t * 1.6) * uAloft.x + mix(3.0, 0.75, uHeads) * clear * (2.0 - 1.7 * billow) * smoothstep(at + 1.2, at - 0.4, t);   // (what is right before us opens, and round the word they are bitten back, not cut. Where we go slowly nothing hangs before the word; where we fly their heads go by before it)
      if (y > x) { x = y; crease = c2; mass = false; }
    }
    float seen = decks ? uDeck.z * smoothstep(15.0, 8.0, t) : 1.0;   // (far off the deck goes into the light over the horizon)
    float well = 1.0 - 0.35 * uDeck.w * (1.0 - exp(-0.8 * max(uDeck.y - p.y, 0.0)));   // (deep in the deck it is dark, and lighter and lighter towards its top)
    vec3 air = vec3(0.0);
    float go, a = 0.0, top = max((decks ? uDeck.y : uMoved.w) - p.y, 0.0); vec3 c = vec3(0.0);   // (top: how deep under its top)
    if (thick > 0.0 || mass) air = sun * INSIDE * side * lets * well * mix(0.7, 1.0, exp(-0.45 * top)) + sky * 0.8;
    if (x <= 0.0) {
      known = false;
      go = mass ? clamp(-x * 0.75, (0.06 + 0.012 * t) * (1.0 + 0.6 * uDeck.w), thick > 0.0 ? 0.40 : 1.2) : clamp(-x * 0.60, 0.025 + 0.007 * t, 1.2);
      if (clear > 0.0 && t < at + deep) go = min(go, max(at - 0.98 * deep - t, 0.015 * wide));   // (never past the word unseen)
    } else if (mass) {
      // near by it is thin: one sees into it, and how it goes past; from afar it is as dense as they all are
      go = (0.095 + 0.019 * t) * (1.0 + 0.3 * uDeck.w) * (0.7 + 0.6 * j) * (2.2 - 1.2 * T); a = 1.0 - exp(-clamp(x * 5.0, 0.0, 1.0) * (0.10 + 2.2 * crease * crease) * go * seen * mix(0.5, 17.0, smoothstep(0.4, 4.5, t)));
      c = air;
      if (T * a > 0.008 && t > 0.2) {
        if (known) known = false; else {                   // (the light that one step finds does for the next one too)
          float s1 = shadeOf(m + wk * 0.11, p + key * 0.11), s2 = shadeOf(m + wk * 0.32, p + key * 0.32), od = 0.11 * s1 + 0.28 * s2 + 0.55 * shadeOf(m + wk * 0.85, p + key * 0.85);
          shone = sun * INSIDE * mix(0.66, 0.90, apart) * (1.0 - 0.45 * leaves) * (0.85 * exp(-od * mix(5.0, 3.0, apart)) + 0.15 * exp(-od * 0.8)) * lets * well + sky * (1.2 - 0.9 * s2);
          float low = uDeck.w * exp(-1.1 * max(p.y - uDeck.x, 0.0)); const vec3 DOWN = vec3(0.0, -0.24, -0.06);
          if (low > 0.01) shone += uHaze * low * (0.85 - 0.75 * shadeOf(m + DOWN, p + DOWN));   // (what lights the deck's underside comes from the open horizon)
          shone += glow * uCloudWord.w * 0.30 * halo * exp(-sq((t - at) * 0.33)) * crease;      // (and round its hollow the cloud before it catches the word's light, and so does the last of it that we fly out of)
          known = true;
        }
        c = mix(air, shone * (0.10 + 1.55 * crease * crease), 0.25 + 0.75 * smoothstep(0.10, 1.3, t));   // (what is right before us is all round us: as light as the air in there is. It goes past in a few frames, and light and dark in turn would be a strobe)
      }
    } else {
      go = (0.016 + 0.012 * t) * (1.0 + 0.5 * uDeck.w) * (0.7 + 0.6 * j) * (2.2 - 1.2 * T); a = 1.0 - exp(-clamp(x * 6.0, 0.0, 1.0) * go * 17.0);
      // the light that gets here: through the heads right before it, and past the towers further off (not where the deck hides most of them)
      float dim = roof, od = 0.0, no, k = 0.09;
      for (int s = 0; s < (T > 0.3 && uDeck.w < 0.02 ? 4 : 2); s++) { vec3 o = key * k; od += clamp(deepAt(w + wk * k, p.xz + o.xz, lean, lod, s < 2 ? 1 : 0, no) * 4.0, 0.0, 1.0) * k; k *= 2.5; }
      float lit_ = 0.86 * exp(-od * 8.0) + 0.14 * exp(-od * 1.6), open_ = clamp(1.0 - 1.1 * deepAt(w + vec3(0.0, 0.45, 0.0), p.xz, lean, lod, 0, no), 0.0, 1.0);
      float heads = (0.15 + 1.25 * crease * crease) * (1.0 - 0.45 * clear * step(at, t));
      lit_ *= textureLod(uTowers, w.xz * 0.055 + 0.3, 0.0).g * (1.0 - 0.80 * dim); open_ *= 1.0 - 0.75 * dim;   // (the deck over them lets it through in places)
      c = sun * lit_ * heads + sky * (0.25 + 0.95 * open_) * heads;
    }
    if (a > 0.0) {
      vec3 to; float s = T * a > 0.004 ? shineAt(p, mass ? apart : 0.0, to) : 0.0;
      if (s > 0.0) c += glowsIn(s, mass ? 1.0 - shadeOf(m + storms(to), p + to) : pastThem(w + storms(to), p.xz + to.xz, lean, lod), crease);
      c += glow * uCloudWord.w * 0.70 * clear * exp(-sq((t - at) * 0.9)) * crease;   // (the word shines on what is near it)
      c = mix(murk(d.y), c * mix(mass ? 0.70 : 0.50, 1.0, smoothstep(0.3, 3.6, t)), exp(-max(t - 1.0, 0.0) * 0.085));   // (what is close by lies in our own shade: the word is the light in here)
      col += T * a * c; far += T * a * t; T *= 1.0 - a;
    }
    if (thick > 0.0) {                                     // the air in there is gray
      vec3 to; float shine = shineAt(p, apart, to), h = 1.0 - exp(-(0.05 + 0.07 * max(uDeck.w, uRush)) * thick * seen * go);
      col += T * h * (air + (shine > 0.0 ? glowsIn(shine, 0.6, 0.5) * 0.25 : vec3(0.0))); far += T * h * t; T *= 1.0 - h;
    }
    if (mass && T < 0.08) { col += T * (x > 0.0 ? c : air); far += T * t; T = 0.0; }   // (deep in it: the rest is as this is)
    t += go;
  }
  gFar = vec4(far + T * 17.0); gFar.g = there < 0.0 ? T : there;
  if (uLit > 0) col += cellC(0.2) * 0.014 * cellsIn(d, gFar.r);   // (and the wet air between glows round them)
  gl_FragColor = vec4(col, T);                            // (alpha: how much of what is behind them is seen)
}`;

/** skyAt(q), vista(q): what is seen in the direction q (the plane one unit ahead), without the land on our side. */
const SKY = MORNING + /* glsl */ `
uniform sampler2D uSdf, uStorm, uBroken, uFair, uFar, uFarN;
uniform vec4 uCloudWord; // the word in the storm: where, how wide, its light
uniform vec4 uScud;      // a low cloud that drifts over the word (scudFor): its middle, half its width, how much of it there is
/** How much of that cloud is here. Torn at its edges, it hangs down to the hills. body: its light and dark. */
float scudAt(vec2 q, out float body) {
  body = 0.5;
  if (uScud.z < 0.002) return 0.0;
  vec2 p = vec2(q.x - uScud.x, q.y);
  float n = fbm(p * vec2(4.2, 8.0) + vec2(3.0, 0.05 * uAir.z)), m = fbm(p * vec2(13.0, 21.0) + vec2(-0.09 * uAir.z, 7.0));
  body = 0.6 * n + 0.4 * m;
  return uScud.z * smoothstep(1.05, 0.70, abs(p.x) / uScud.y + (0.5 - n) * 1.1 + (0.5 - m) * 0.30) * smoothstep(0.37, 0.27, q.y + (0.5 - n) * 0.22 + (0.5 - m) * 0.06) * smoothstep(0.015, 0.075, q.y + (m - 0.5) * 0.05);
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
/** The colour the sun has through all that air: gold beside it, and the further from it the more of it is ember and rose. */
vec3 dawnC(float far) { float l = lum(uSunC); return mix(mix(vec3(1.38, 0.86, 0.36), uSunC / max(l, 0.05), 0.15), mix(vec3(1.75, 0.62, 0.36), uGlow, 0.18), clamp(far, 0.0, 1.0)) * l; }
/**
 * THE MORNING (sunrise.ts): the clear sky as the air makes it, in bands that change as the sun comes nearer. The clouds before it are the last
 * of the night until the sun, still under the hills for us, finds them: those low over the hills first, crimson, then further and
 * further up the sky, and each of them from ember to gold. cover: how much cloud there is.
 */
uniform sampler2D uBanks;   // a real one's clouds, taken apart, one over the other: how much of the low sun each bit of them shows; how light it is in the sky's plain light; how much cloud there is
vec3 morningAt(vec2 q) {
  float el = max(atan(q.y, sqrt(1.0 + q.x * q.x)), 0.0), az = atan(q.x) - atan(uSunAt.x);
  // (the air's colours lie low, and our horizon is made of mountains: they are drawn up over them. And so much of the clouds stands higher than the window shows: they are drawn down)
  vec3 sky = clearSky(abs(az), 0.006 + 0.78 * max(el - 0.030, 0.0) + 0.12 * el);
  vec2 t = vec2(0.532 + az * 0.53 + uMorn2.w, 1.0 - el * 2.05), to = q - uSunAt.xy; float ds = length(to);
  t += 0.0016 * (vec2(vnoise(t * vec2(34.0, 14.0) + uAir.z * 0.05), vnoise(t * vec2(34.0, 14.0) + 40.0 - uAir.z * 0.04)) - 0.5); t.y = clamp(t.y, 0.005, 0.995);
  float lit_ = texture2D(uBanks, vec2(t.x, t.y / 3.0)).r, body = texture2D(uBanks, vec2(t.x, (1.0 + t.y) / 3.0)).r, cover = texture2D(uBanks, vec2(t.x, (2.0 + t.y) / 3.0)).r;
  cover *= smoothstep(0.0, 0.12, cover) * smoothstep(0.915, 0.835, t.y) * mix(0.45, 0.94, smoothstep(0.02, 0.15, ds));
  // (and low over the hills thin strata, long and flat, one behind the other)
  float strata = smoothstep(0.50, 0.78, 0.62 * vnoise(vec2(az * 4.3 + 7.0 + 9.0 * uMorn2.w, el * 74.0)) + 0.38 * vnoise(vec2(az * 13.0 + 3.0, el * 190.0))) * smoothstep(0.030, 0.065, el) * smoothstep(0.21, 0.09, el) * smoothstep(0.015, 0.09, ds);
  lit_ = mix(lit_, 0.42, strata * (1.0 - cover)); body = mix(body, 0.22, strata * (1.0 - cover)); cover = max(cover, 0.62 * strata);
  // (what of them shows least of the sun is the reddest; and no cloud is more than so many times as bright as the sky)
  vec3 fire = fireAt(uMorn.w + 2.6 * exp(-7.0 * el) * cos(az)); fire *= pow(fire / max(max(fire.r, max(fire.g, fire.b)), 1e-5), vec3(0.9 * (1.0 - lit_)));
  fire *= pow(lit_, 1.45) * (0.5 + 0.5 * exp(-1.43 * ds) + 0.55 * exp(-5.2 * ds)) * 0.16; fire /= 1.0 + lum(fire) / 5.0;
  vec3 cloud = clearSky(1.9, 0.55) * (0.22 + 0.80 * body) + 0.30 * sky + fire;
  vec3 col = eyed(mix(sky, cloud, cover));
  // the sun: before it is there the air over the notch glows; then a rim of it, and more and more, its lower edge redder than its upper; the air right over the hills is never still
  to.y *= 1.05; to.x += 0.0007 * sin(q.y * 620.0 + uAir.z * 2.3) * smoothstep(0.075, 0.03, q.y);
  float r = length(to) / ${DISC.toFixed(4)}, disc = smoothstep(1.05, 0.93, r);
  vec3 face = uSunC * mix(vec3(1.10, 0.72, 0.42), vec3(1.0, 1.02, 1.05), smoothstep(-1.0, 1.0, to.y / ${DISC.toFixed(4)}));
  float near = length(q - vec2(uSunAt.x, max(uSunAt.y, ${(RIDGE - 0.004).toFixed(4)})));
  col += face * disc * mix(4.0, 11.0, uMorn2.z) + uSunC * uMorn2.y * (1.1 * exp(-near * 30.0) + 0.24 * exp(-near * 9.0) + 2.6 * uMorn2.z * pow(1.0 + sq(near / 0.011), -1.4));
  return col;
}
vec3 skyAt(vec2 q) {
  vec3 morn = vec3(0.0);
  if (uMorn.x > 0.0) { morn = morningAt(q); if (uMorn.x >= 1.0) return morn; }
  float day = uSky.x, h = clamp(q.y, 0.0, 1.0), ds = length(q - uSunAt.xy), sun = uSunAt.z + 0.12 * uDawn;   // (the sky has the sun long before the land has)
  vec3 air = mix(uHaze, uZenith, pow(min(h * 1.6, 1.0), 0.55));
  air += uSunC * sun * (0.10 * exp(-ds * 4.0) + 0.35 * exp(-ds * 14.0));
  vec2 t = onPhoto(q, 0.30), u = vec2(t.x, 0.5 * clamp(t.y, 0.002, 0.998)), d = vec2(0.0, 0.5);
  // the storm: the photograph's own light and dark, deeper
  float s = pow(texture2D(uStorm, clamp(t, vec2(0.0, 0.002), vec2(1.0, 0.998))).r, 1.6);
  s = min(s, mix(0.55, 1.0, smoothstep(0.06, 0.16, q.y + 0.5 * uAloft.x)));   // (no bright gap low over the hills: under the word it hung there like a scrap of paper)
  vec3 storm = mix(vec3(0.016, 0.020, 0.028), vec3(0.34, 0.385, 0.44), s * s * 1.1) * (1.0 - uSky.w) + uHaze * 0.16 * s;
  storm += mix(uGlow, vec3(1.0), 0.45) * (0.10 + 1.5 * s * s) * uStab.w * exp(-sq(length((q - vec2(uRollAt, 0.17)) * vec2(1.0, 1.5)) * 3.8));   // (uStab.w: the glow that travels with the synth)
  float back = exp(-ds * 2.6);                                      // clouds before the sun glow at their thin places
  vec2 b2 = vec2(pow(texture2D(uBroken, u).r, 1.6), texture2D(uBroken, u + d).r), f2 = fairAt(t); f2.x = pow(f2.x, 1.6);
  vec3 white = mix(uHaze, vec3(lum(uHaze)), 0.55), struck = vec3(0.0);
  if (uBolt.w > 0.002 || uLit > 0) {
    // the lightning: it is among the clouds and lights them from inside. What by day is one gray deck has heaps then, light where
    // they are thin and dark where they are not; white beside its line, further off the palette's light
    float near = uBolt.w > 0.002 ? strikeAt(q) : 0.0, thin = (0.10 + 1.5 * s * s) * (0.35 + 2.0 * b2.x); near /= 1.0 + 0.45 * near;
    struck = mix(boltC(0.45), vec3(1.0), smoothstep(0.10, 0.9, near)) * uBolt.w * (near * (0.06 + 1.1 * thin) + 0.05 * thin);
    float cell = uLit > 0 ? cellsTo(unit(vec3(q, -1.0))) : 0.0; struck += cellC(0.7 * cell) * cell * (0.10 + 2.6 * thin);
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
    float seen = mix(sunSeen() * sunFree(), 1.0, smoothstep(0.45, 0.95, uDawn)), over = mix(b2.y, f2.y, k2), thin = mix(b2.x, f2.x, k2);
    col += mix(uSunC, dawnC(ds * 5.0), min(uDawn, 1.0)) * sun * k1 * (seen * glareOf(ds) + (1.0 - seen) * over * exp(-ds * 13.0) * (0.10 + 1.1 * thin * thin) + 1.3 * over * (1.0 - over) * exp(-ds * 7.5));
  }
  if (false) {
    // before the sun is there: a band of light along the hills, widest over the notch where it will come; and what cloud there is catches fire from below
    float low = exp(-h * 9.0), wide = exp(-sq((q.x - uSunAt.x) * 1.25)), cover = mix(b2.y, f2.y, k2), heads = mix(b2.x, f2.x, k2), way = length((q - uSunAt.xy) * vec2(0.8, 1.6));
    col += uDawn * (dawnC(0.35 + 1.6 * way) * low * (0.14 + 0.52 * wide) + dawnC(0.2 + 2.0 * way) * 0.34 * exp(-ds * 8.0));
    col += uDawn * dawnC(0.6 + way) * cover * heads * heads * (0.45 + 2.3 * exp(-way * 2.2)) * smoothstep(0.75, 0.10, h);
  }
  float lifts = smoothstep(0.20, 0.42, day) * (1.0 - smoothstep(0.50, 0.72, day)) * smoothstep(0.02, 0.25, sun);
  col += uHaze * mix(0.55, 1.9, lifts) * (1.0 - day) * exp(-sq((q.y - 0.012) * mix(26.0, 13.0, lifts)));   // the slit of light under the storm; as it leaves, there first it gets bright
  float hang = fbm(vec2(q.x * 7.0 + q.y * 2.2 + uAir.w * 6.0, q.y * 0.8)) * smoothstep(0.32, 0.02, q.y);   // far rain hangs from the clouds
  col = mix(col, vec3(0.085, 0.10, 0.12) * (1.0 - uSky.w) + uBolt.z * 0.03 + struck * 0.55, clamp(hang * uAir.x * 1.6 - 0.45, 0.0, 0.7));
  float body, low = scudAt(q, body);
  if (low > 0.0) {                                       // (torn and lit at its edges, where it is thin, and heavy in its middle)
    float rim = low * (1.0 - low) * 4.0;
    col = mix(col, (mix(vec3(0.022, 0.027, 0.035), vec3(0.24, 0.27, 0.31), smoothstep(0.32, 0.70, body)) + vec3(0.15, 0.17, 0.20) * rim * smoothstep(0.35, 0.65, body) + uHaze * 0.06) * (1.0 - uSky.w) + struck * (0.25 + 0.9 * body), 0.96 * low);
  }
  col += cloudWord(q) * WORD_BEHIND * (1.0 - low);
  return uMorn.x > 0.0 ? mix(col, morn, smoothstep(0.0, 1.0, clamp(uMorn.x * 2.0 - 1.0 + mix(b2.x, f2.x, k2), 0.0, 1.0) * smoothstep(0.0, 0.1, uMorn.x))) : col;   // (one goes into the other where it is thin first)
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
  float open_ = mix(smoothstep(0.45, 0.70, vnoise(vec2(q.x * 6.0 - uAir.w * 9.0, km * 0.22))), 1.0, min(smoothstep(0.55, 0.95, day), sunFree()));
  vec3 base = mix(c.rgb, uLand * lum(c.rgb) * 5.0, 0.22);
  vec3 land = base * (mix(uHaze, uZenith * 2.4, 0.45) * 1.6 * g.y * mix(0.55, 1.25, day)
    + uSunC * sun * open_ * (2.3 * g.x + 0.40 * g.y)) + uBolt.z * base * 2.6 * g.y;
  float near = exp(-ds * 3.2);
  vec3 air = mix(mix(uHaze * 0.60, mix(uHaze, uZenith * 2.0, 0.42), day), uSunC * 0.75, 0.55 * near * min(sun, 1.0)) + uBolt.z * 0.05 + dawnC(ds * 2.0) * uDawn * 0.30 * exp(-ds * 4.0);
  if (uBolt.w > 0.002) air += boltC(0.6) * uBolt.w * 0.22 * strikeAt(q);   // (where it comes down the air before the hills stands lit)
  if (uLit > 0) air += cellC(0.2) * 0.17 * cellsTo(unit(vec3(q, -1.0)));
  float far = km * 1000.0, haze = (far + 1.6 * airTo(far, high, 130.0)) * 0.0005 * (mix(0.115, 0.030, day) + 0.55 * uAir.x * uAir.x);
  float bank = 0.25 + 1.5 * vnoise(vec2(q.x * 7.0 + uAir.w * 5.0, 3.0)) * vnoise(vec2(q.x * 21.0 + uAir.w * 9.0, high * 0.012));
  float mist = 0.0012 * smoothstep(0.18, 0.40, day) * (1.0 - smoothstep(0.60, 0.95, day)) * bank * airTo(far, high, 34.0);
  return mix(col, mix(land, air, 1.0 - exp(-haze - mist)), c.a);
}
`;
/**
 * What stands before the land once the window is broken: the word (as wide as the screen at the hit: no tree may cover it),
 * and, as we rise, the storm that closes over everything, the word too. Its alpha leaves the lightning free.
 */
const AIR_FS = /* glsl */ `
uniform sampler2D uClouds, uCloudsFar;
varying vec2 vUv;
/**
 * The march begins each pixel's steps a little further on than the next one's (dither): the mean of three by three has all of
 * them, and no comb. The same nine are drawn out along the way things go past us, as far as they go while a picture is taken.
 */
vec4 cloudAt(vec2 q) {
  vec2 e = 1.0 / vec2(textureSize(uClouds, 0)), from = q - vec2(0.0, uPace.z), by = toScreen(q + from * 0.02) - vUv;   // (by: where this place is when we are a fiftieth nearer)
  float far = min(textureLod(uCloudsFar, vUv, 0.0).r, min(textureLod(uCloudsFar, vUv - by, 0.0).r, textureLod(uCloudsFar, vUv + by, 0.0).r) + 0.3);
  by *= 50.0 * clamp(uPace.y / 120.0 / max(far, 0.25), -0.10, 0.10);   // (under 0: we fly backwards)
  float half_ = 0.5 * min(length(by / e) * 0.25, 1.0);     // (drawn out, nine single dots make a pattern: there each is the mean of four)
  vec4 c = vec4(0.0);
  for (int i = 0; i < 9; i++) { vec2 o = vec2(i % 3, i / 3) - 1.0; c += textureLod(uClouds, vUv + e * (o + half_) + by * (float((i * 4) % 9) - 4.0) / 9.0, 0.0); }
  return c / 9.0;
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
/** Inside the storm: the far wall of it (a photograph), the towers between which we fly, the word and the rain. */
vec3 airAt(vec2 q, vec4 c) {
  vec3 far = murk(q.y / sqrt(1.0 + dot(q, q)));
  // (a deck of cloud over all of it, and the heads of the furthest towers under that; both turn as we do)
  float az = (atan(q.x) + uFly.w) / 2.4435, el = atan(q.y, sqrt(1.0 + q.x * q.x)) / 0.6981;
  float deck = texture2D(uStorm, vec2(az * 0.8 + 0.3, clamp(0.90 - el, 0.002, 0.998))).r; vec2 h = vec2(az + 0.18, 0.5 * clamp(0.93 - el * 1.1, 0.002, 0.998));
  float heads = texture2D(uBroken, h).r, there = texture2D(uBroken, h + vec2(0.0, 0.5)).r * smoothstep(0.62, 0.20, el) * smoothstep(-0.25, 0.05, el);
  far = mix(far * (0.35 + 1.9 * deck * deck), far * 0.5 + (vec3(0.15, 0.165, 0.19) + uHaze * 0.2) * pow(heads, 2.2), there * 0.75);
  // (the lightning is in there: its glow, and the cloud it comes out of, lit through)
  float near = uBolt.w > 0.002 ? strikeAt(q) : 0.0;
  far += boltC(0.45 + 0.45 * min(near, 1.0)) * (0.06 + 1.8 * deck * deck) * (0.10 + 2.2 * heads) * uBolt.w * (0.70 * near + 0.05);
  if (uLit > 0) {
    // (a cell far off is inside a cloud too: heaps of it stand before its light, and between them it comes through)
    float cell = cellsTo(unit(vec3(q, -1.0))); cell *= cell / (0.35 + cell); vec3 at = vec3(az * 5.0, el * 2.1, 0.37);
    float heaps = 0.62 * textureLod(uPuffs, at, 0.0).r + 0.26 * textureLod(uPuffs, at * 2.7 + 0.2, 0.0).r + 0.12 * textureLod(uPuffs, at * 6.1 + 0.6, 0.0).g;
    far += cellC(cell) * cell * (0.03 + 2.2 * smoothstep(0.48, 0.76, heaps) * (0.35 + 1.6 * heads + 0.6 * deck));
  }
  float near_ = smoothstep(9.0, 1.0, textureLod(uCloudsFar, vUv, 0.0).r);   // (how much of what is seen here is close by)
  vec3 col = c.rgb + far * c.a, gray = murk(q.y + 0.25) * 2.2 + uBolt.w * boltC(0.5) * (0.05 + 0.14 * near); float out_ = smoothstep(0.50, 0.90, uAloft.x);
  col += uColB * (0.05 + 0.03 * uKick) * exp(-dot(q, q) * 5.0) * (1.0 - near_);   // (far off, where we fly to)
  vec2 u = (q - uCloudWord.xy) / uCloudWord.z;
  col = mix(col, gray * 1.3, clamp(curtainAt(q) * uAir.x * 0.85, 0.0, 0.5) * out_ * (1.0 - near_));   // (between us and what is near there is no room for them)
  // (a storm at night's edge: what is dull in it goes under, what is lit stands out)
  col *= mix(1.0, mix(0.36, 1.0, smoothstep(0.02, 0.30, lum(col) / (1.0 + 1.3 * uBolt.w))), out_ * (1.0 - 0.4 * near_));   // (a strike lights it, it does not lift all of it out of the dark at once)
  // the word burns in there: its light hangs in the rain and the haze round it
  vec2 w = max(abs(u) - vec2(1.0, 0.25), 0.0); float e = (textureLod(uSdf, clamp(vec2(u.x * 0.5 + 0.5, u.y * 2.0 + 0.5), 0.004, 0.996), 0.0).r - 0.5) * 0.25 + length(w);
  // (what stands before the word stands before its glow: a little of it comes round the edges)
  vec2 e1 = 7.0 / vec2(textureSize(uCloudsFar, 0));
  out_ *= mix(0.10, 1.0, 0.2 * (textureLod(uCloudsFar, vUv, 0.0).g + textureLod(uCloudsFar, vUv + e1, 0.0).g + textureLod(uCloudsFar, vUv - e1, 0.0).g + textureLod(uCloudsFar, vUv + vec2(e1.x, -e1.y), 0.0).g + textureLod(uCloudsFar, vUv + vec2(-e1.x, e1.y), 0.0).g));
  return col + uGlow * uCloudWord.w * out_ * (0.15 * exp(-max(e, 0.0) * 14.0) + 0.13 * exp(-max(e, 0.0) * 3.2));
}
void main() {
  vec2 q = plane(ray(vUv));
  vec4 c = uAloft.x > 0.0 ? cloudAt(q) : vec4(0.0, 0.0, 0.0, 1.0);   // (on the ground nobody has drawn them)
  // what is behind them: the land, until the deck has closed under us, and then the storm
  float out_ = smoothstep(0.26, 0.33, uAloft.x), up = mix(1.0 - c.a, 1.0, out_);
  vec3 col = out_ > 0.0 ? mix(c.rgb, airAt(q, c), out_) : c.rgb;
  // (once the window has broken no tree may cover the word: it stands before the land, and only the deck hides it, until it is one of the towers' own. While the window is whole it hangs in the sky behind both)
  if (out_ < 1.0) col += cloudWord(q) * max(1.06 * c.a - 0.06, 0.0) * (1.0 - out_) * (1.0 - uAloft.w);
  gl_FragColor = vec4(min(col, vec3(24.0)), up);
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
  float sun = uSunAt.z + 0.55 * uDawn;
  if (sun > 0.01 && q.y > -0.02) {                       // rays fan out from the sun wherever the clouds let it through (the lake and the land lie before what is below)
    vec2 to = uSunAt.xy - q;
    float j = dither(gl_FragCoord.xy), s = 0.0;
    for (int i = 0; i < 14; i++) {
      float f = (float(i) + j) / 14.0;
      vec2 x = q + to * f;
      float hill = uDawn > 0.0 && x.y < 0.195 ? 1.0 - 0.9 * uDawn * textureLod(uFar, vec2(x.x / 2.72 + 0.5, (0.196 - max(x.y, -0.0032)) / 0.2), 2.0).a : 1.0;   // (it is behind the hills yet: what of it comes over them comes through the notch)
      s += (x.y > 0.0 ? 1.0 - 0.9 * coverAt(x) : 0.0) * hill * (0.25 + f) * exp(-sq(length(uSunAt.xy - x) * 3.6));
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
  uHeads = { value: 0 };
  uRush = { value: 0 };
  uBody = { value: new THREE.Vector4(0, 0, 0, 1) };
  uHollow = { value: 0 };
  uMoved = { value: new THREE.Vector4() };
  uDeck = { value: new THREE.Vector4() };
  uScud = { value: new THREE.Vector4(0, 0.52, 0, 0) };
  uDots = { value: 0 };
  private clouds = new THREE.WebGLRenderTarget(16, 16, { count: 2, type: THREE.HalfFloatType, depthBuffer: false });
  private sheet = new THREE.WebGLRenderTarget(2048, 768, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  /** What the lake shows (see above); with mipmaps. */
  get mirror(): THREE.Texture { return this.sheet.texture; }
  /** The towers of the storm as the camera sees them; alpha: how much of what is behind them is seen. */
  get cloudsAt(): THREE.Texture { return this.clouds.textures[0]; }
  /** We are inside a cloud: the one in our way, or the deck between land and storm. */
  get within(): boolean { const b = this.uBody.value, d = this.uDeck.value; return (b.z > 0.5 && b.x < 0 && b.y > 0) || (d.w > 0.5 && d.x < 0 && d.y > 0); }
  /** And how far off what is seen of them is. */
  get cloudsFar(): THREE.Texture { return this.clouds.textures[1]; }
  private march: THREE.Scene;
  private air: THREE.Mesh;
  private back: THREE.Mesh;
  private mirrorPass: THREE.Scene;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  outside: THREE.Object3D[];
  passes: THREE.Object3D[];
  constructor(kit: Kit) {
    const photo = (file: string): { value: THREE.Texture } => { const t = kit.stock.picture(file); t.wrapS = THREE.MirroredRepeatWrapping; return { value: t }; };
    const own = { uScud: this.uScud, uAirAt: { value: morningSky() }, uEmbers: { value: fireOnClouds() }, uBanks: photo('sky-dawn.webp'), uSdf: U.uSdf, uCloudWord: this.uCloudWord, uStorm: photo('sky-storm.webp'), uBroken: photo('sky-broken.webp'), uFair: photo('sky-fair.webp'), uFar: { value: kit.stock.picture('far.webp', { colour: true }) }, uFarN: { value: kit.stock.picture('far-n.webp') } };
    const noise = { uPuffs: { value: cloudNoise() } };
    this.march = alone(full(mat(kit, FULL_VS, STORM + CLOUD_FS, Object.assign({ uSdf: U.uSdf, uCloudWord: this.uCloudWord, uHeads: this.uHeads, uRush: this.uRush, uBody: this.uBody, uHollow: this.uHollow, uMoved: this.uMoved, uDeck: this.uDeck, uDots: this.uDots, uTowers: { value: towers } }, noise), PLAIN)));
    this.mirrorPass = alone(full(mat(kit, FULL_VS, '#define WORD_BEHIND 1.0\n' + SKY + MIRROR_FS, own, PLAIN)));
    this.air = full(mat(kit, FULL_VS, BEHIND + SKY + STORM + AIR_FS, Object.assign({ uClouds: { value: this.clouds.textures[0] }, uCloudsFar: { value: this.clouds.textures[1] } }, noise, own), Object.assign({}, OVER, PLAIN, { blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor })), 9);
    this.back = full(mat(kit, FULL_VS, BEHIND + SKY + BACK_FS, own, PLAIN), 0);
    this.outside = [this.back, this.air];
    this.passes = [this.march, this.mirrorPass];
  }
  resize(w: number, h: number): void { const k = Math.min(1, 1080 / h); this.clouds.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); }
  /**
   * THE CLOUD IN OUR WAY. It stands in the storm's world and we fly to it, into it and out of it again: `go` units with this frame, on
   * the way that heads for `head`, and where we fly slowly it comes to us as well, by `comes`; `pace`: both together, a beat. `want`: how
   * far off its near side and its far side have to be, so that we are in it when the music wants it, and whether it is a bank; what is
   * left of that it moves, a little at a time. One that nobody wants any more dissolves over `beats`, and so one gathers that a hot
   * cue wants round us. `at`: the picture is cut.
   */
  meet(want: [number, number, boolean] | null, go: number, comes: number, pace: number, head: number, beats: number, high: number, at: boolean): void {
    const B = this.uBody.value, M = this.uMoved.value, moves = function (by: number): void { B.x += by; B.y += by; M.x -= by * Math.sin(head); M.z += by * Math.cos(head); };
    B.x -= go; B.y -= go; if (B.z > 0) moves(-comes);
    const gone = B.z <= 0 || B.y < -1.5, same = want !== null && !gone && (B.x > 1 ? Math.abs(want[0] - B.x) < 3 + 0.3 * B.x : want[0] < 1.5);
    if (want && (at || gone)) { B.set(want[0], want[1], at || want[0] > 17 ? 1 : 0.003, want[2] ? 4.5 : 2.6); M.set(0, 0, 0, 0); this.top = want[2] ? 3.2 : 2.2; }
    else if (want && same) {
      // (it comes a third faster at the most; in a DJ's loop, which holds the story, it stands off and waits. Once we are in it only its far side does: what is in it goes past us as ever)
      const far = B.x <= 0, left = far ? want[1] - B.y : want[0] - B.x, by = Math.max(-0.35 * (go + comes), Math.min(go + comes, left * (1 - Math.exp(-beats))));
      if (far && by > 0) B.y += by; else moves(by);
      if (!far) B.y += (want[1] - want[0] - (B.y - B.x)) * (1 - Math.exp(-beats / 2));
      B.z = Math.min(1, B.z + 0.3 * beats);
    } else B.z = at ? 0 : Math.max(0, B.z - 0.3 * beats);
    M.w = this.top - high;
    const H = this.uHollow, open = ease((B.x / pace - 0.8) / 2.8);   // (it closes over the word in the last beats before we are in it)
    H.value = at || B.z < 0.01 ? open : H.value + Math.max(-0.6 * beats, Math.min(0.6 * beats, open - H.value));
    this.uDots.value = (this.uDots.value + 0.618034) % 1;
  }
  private top = 0;           // how high the top of that cloud is in the storm's world
  enter(): void { this.uHeads.value = 0; this.uBody.value.set(0, 0, 0, 1); this.uMoved.value.set(0, 0, 0, 0); this.uHollow.value = this.uDots.value = this.top = 0; }
  update(n: Now): void {
    const up = n.look.aloft, high = riseAt(up);
    this.air.visible = n.finale || up > 0.002; this.back.visible = groundSeen(up);   // (once the deck has closed under us nothing is seen of the land)
    // (it is as far over us as we have still to rise; once we fly up there it is sunk among the towers' feet)
    this.uDeck.value.set(DECK[0] - high, DECK[1] - high - 5 * ease((up - 0.8) / 0.2), ease(up / 0.06), 1 - ease((up - 0.90) / 0.08));
  }
  draw(r: THREE.WebGLRenderer, n: Now): void {
    if (n.look.aloft > 0.002) { r.setRenderTarget(this.clouds); r.render(this.march, this.flat); }
    if (groundSeen(n.look.aloft)) { r.setRenderTarget(this.sheet); r.render(this.mirrorPass, this.flat); }
  }
}
