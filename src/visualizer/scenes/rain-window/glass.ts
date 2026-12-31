// The glass and all that is on it: the rain that lands and runs (Water, water.ts, on the CPU), the mist and what wipes it away
// (the film), the word a finger writes in it (writing.ts), the hand laid under it (hand.ts), the cracks, the pieces (pieces.ts); and the
// light that comes through it into the room.
//
// All water is one field: a height, and which way it falls off, added up over every drop, so that drops that touch run
// together as water does. The few hundred that live (Water) are drawn into it each frame; the thousands of fine ones come
// from a tile drawn once, where each has a number of its own that says when it is there. The mist's own beads are a second
// tile, much smaller. Where the field is high enough stands water, and there the world behind is bent as a drop bends it.
//
// Passes of its own: the two tiles (once), the film (a sheet that remembers where it was wiped until it has misted over
// again), the drops, the pieces of the cracked pane, the view out of focus and the view as the mist spreads it, the light behind each place of
// the glass and that light smeared away from the sun (the shafts).

import * as THREE from 'three';
import { ADD, alone, BAR, BEHIND_ALL, BLOW, c01, FAR_VS, FULL_VS, full, hash, Kit, lerp, mat, mesh, Now, OVER, Part, PLAIN, POST, quads, RAY, SHEET, target, TAU, WIN } from './contract';
import { HAND, HAND_LEDGES, handTexture } from './hand';
import { CRACK_FS, CRACK_VS, crackGeometry, fracture, pieceGeometry, PIECE_FS, PIECE_VS, SHARD_FS, SHARD_VS } from './pieces';
import { fineDrops, Water } from './water';
import { letterStep, MORE, strokeTexture } from './writing';

export { fracture } from './pieces';
export { Water } from './water';

/** A wipe this old has misted over again (seconds, the film's own time constant). */
const MIST_BACK = 9;
/** How wide the fine rain's tile is on the glass. */
const TILE = 4.4;

// ---------------------------------------------------------------------------
// The water's field. One drop is H = (1 - rho^2)^2 with its edge at rho = RIM, where H is EDGE; it goes on a little beyond, and
// where two such skirts meet they add up to a bridge. G is the way it falls off, so that G / (4 sqrt(H) RIM) is the place in
// a drop, 0 its middle, 1 its edge, for one alone and, smoothly, for many together.
const FIELD = /* glsl */ `
#define RIM 0.74
#define EDGE 0.2046
/** One drop's part: rho its place (skirt and all, to 1), own: what the last number carries, times the height. */
vec4 dropAt(vec2 rho, float own) { float s = max(1.0 - dot(rho, rho), 0.0); return vec4(s * s, 4.0 * rho * s, s * s * own); }
/** No drop on a window is round: its edge holds on to the glass here and there. */
vec2 crooked(vec2 p, float seed, float how) {
  float a = atan(p.y, p.x + 1e-5);
  return p * (1.0 + how * (0.105 * sin(a * 2.0 + seed) + 0.045 * sin(a * 3.0 + seed * 2.7) + 0.030 * sin(a * 5.0 + seed * 5.1)));
}
`;
const DROP_VS = /* glsl */ `
attribute vec4 aDrop; // x, y, size, how far it is drawn out
attribute vec4 aHow;  // its seed, how it leans, how it shakes, nothing
uniform float uShake, uLens;   // uLens: over 0 out in the rain, where the same water runs down the camera's own glass
varying vec2 vQ; varying vec4 vD;
void main() {
  float r = aDrop.z, tail = aDrop.w;
  vec2 p = position.xy * 1.75;                           // in its own size
  if (uLens > 0.0) tail *= 0.12;                         // (what lies on a lens lies flat: it draws no tail)
  if (p.y > 0.0) p.y *= 1.0 + 1.9 * tail;
  vQ = p; vD = vec4(aHow.x, tail, step(1e-4, uLens), r);
  float wob = 0.16 * aHow.z * sin(aHow.z * 30.0);
  p *= vec2(1.0 + wob, 1.0 - wob);
  p.x += aHow.y * p.y;                                   // it leans the way it came
  if (uLens > 0.0) {
    float high = 3.9;
    float u = fract(aHow.x);                             // here and there a big one, most of them small
    r *= u < 0.10 ? 2.3 : u < 0.55 ? 0.80 : 0.0;
    vD.w = r;
    vec2 g = aDrop.xy * vec2(1.0, 0.92) + p * r;
    gl_Position = vec4(g.x / (high * uRes.x / uRes.y), g.y / high, 0.0, 1.0);
    return;
  }
  vec2 g = aDrop.xy + p * r;
  g.y -= r * 0.12 * uShake * (0.5 + 0.5 * sin(aHow.x * 9.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 0.0, 1.0);
}`;
const DROP_FS = FIELD + /* glsl */ `
varying vec2 vQ; varying vec4 vD;
void main() {
  vec2 p = vQ;
  float big = smoothstep(0.02, 0.09, vD.w), tail = vD.y, seed = vD.x;
  p.x *= 1.0 + 0.16 * big * clamp(p.y, -1.0, 1.0) * (1.0 - tail);        // a heavy one hangs: wide below, narrow above
  // one that runs has a blunt, heavy head, fuller on one side, and a neck of water behind it that is never quite straight and
  // ends in its track, not in a point
  vec4 neck = vec4(0.0);
  if (tail > 0.01 && p.y > -0.4) {
    float t = p.y / (3.1 * tail + 0.7), way_ = 0.13 * (sin(p.y * 1.9 + seed * 3.0) + 0.6 * sin(p.y * 4.3 + seed * 7.0)) * smoothstep(0.1, 0.5, t);
    float wide = mix(0.80, 0.40, smoothstep(0.02, 0.36, t)) * (1.0 + 0.30 * sin(p.y * 3.1 + seed * 11.0) * smoothstep(0.15, 0.5, t));
    float x = (p.x - way_) / wide, s = max(1.0 - x * x * RIM * RIM, 0.0), z = clamp((t - 0.62) / 0.30, 0.0, 1.0), most = 0.66 * min(1.0, 1.6 * tail) * smoothstep(-0.4, 0.25, p.y), tall = most * (1.0 - z * z * (3.0 - 2.0 * z));
    neck = vec4(tall * s * s, 4.0 * RIM * x * s * tall, most * 20.0 * z * (1.0 - z) / ((3.1 * tail + 0.7) * RIM) * s * s, tall * s * s * vD.w);
  }
  p.x *= 1.0 + 0.26 * tail * sin(seed * 5.0) * p.x / (1.0 + abs(p.x));
  p.y *= p.y > 0.0 ? 1.0 / (1.0 + 0.30 * tail) : 1.0 + 0.10 * tail;
  if (vD.z > 0.5) {                                                     // on the camera's own glass: a flat patch, run together from two or three
    vec2 a = vec2(cos(seed * 9.0), 0.7 * sin(seed * 9.0)), b = vec2(-0.8 * a.y, a.x);
    neck = 0.75 * dropAt((p - 0.62 * a) * RIM * 1.45, vD.w) + 0.60 * dropAt((p - 0.80 * b) * RIM * 2.1, vD.w);
    p *= 1.12;
  }
  p = crooked(p, seed, mix(0.7, 1.25, big) * (1.0 - 0.45 * tail));
  gl_FragColor = dropAt(p * RIM, vD.w) + neck;
}`;
// The tiles: the same drops, standing still, laid out once; the last number is each one's own (0..1)
const TILE_VS = /* glsl */ `
attribute vec4 aDrop; // x, y, size, its number
varying vec2 vQ; varying vec4 vD;
void main() {
  vQ = position.xy * 1.6; vD = aDrop;
  gl_Position = vec4((aDrop.xy + vQ * aDrop.z) * 2.0 - 1.0, 0.0, 1.0);
}`;
const TILE_FS = FIELD + /* glsl */ `
varying vec2 vQ; varying vec4 vD;
uniform float uCrooked;
void main() {
  float s = vD.w * 91.0, c = cos(s), n = sin(s);
  vec2 p = vec2(c * vQ.x + n * vQ.y, c * vQ.y - n * vQ.x);
  p.x *= 1.0 + 0.32 * fract(s) * uCrooked; p = vec2(c * p.x - n * p.y, c * p.y + n * p.x);
  gl_FragColor = dropAt(crooked(p, vD.w * 57.0, uCrooked) * RIM, vD.w);
}`;
// And whose place it is: at each place of the tile the number of the drop that is highest there, not mixed with the next one's
const WHOSE_FS = /* glsl */ `
varying vec2 vQ; varying vec4 vD;
void main() { float d = length(vQ); if (d > 1.5) discard; gl_FragDepth = d / 1.6; gl_FragColor = vec4(vD.w); }`;

// The film: 1 where the mist has just been wiped away. A drop's way is a capsule; the whole sheet mists over again.
const WIPE_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow; // half width, how clear
varying vec4 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = length(b - a) > 1e-5 ? unit(b - a) : vec2(0.0, -1.0), n = vec2(-u.y, u.x);
  float w = aHow.x * 1.6;
  vec2 g = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec4(dot(g - a, u), dot(g - a, n), g);
  vL = vec3(length(b - a), aHow);
  gl_Position = vec4(g / SHEET, 0.0, 1.0);
}`;
const WIPE_FS = /* glsl */ `
varying vec4 vP; varying vec3 vL;
void main() {
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5);
  d *= 0.72 + 0.40 * vnoise(vP.zw * 11.0) + 0.22 * vnoise(vP.zw * 31.0);        // (the water does not wet the glass evenly)
  gl_FragColor = vec4((1.0 - pow(clamp(d, 0.0, 1.0), 1.3)) * vL.z);      // (highest in the middle: the older the track, the thinner, wipedAt())
}`;
const FADE_FS = 'uniform float uKeep; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uKeep); }';

// What the glass and the light through it share: where the word is, where the wood is, how misted the glass is
export const GLASS = /* glsl */ `
#define GLASS_TILE ${TILE.toFixed(3)}
uniform sampler2D uFilm, uStroke, uHandMap, uGlassDrops, uGlassWhose;   // (whose: the number of the drop at each place of the tile)
uniform vec4 uGlassWet;    // how many of the fine drops stand on the glass (0..1), the sheet of water that runs down in the hardest rain, how the fine ones come and go
uniform vec4 uGlass;  // mist, out of focus, casements open, a breath on it (a voice)
uniform vec4 uWord;   // how much is written, how clear, how much it blazes, its swell
uniform float uBurn;  // how much the word is a light of its own
uniform vec2 uSkin;        // the hand under the word: how far its warmth has come through the mist, how far the mist has closed over it again (0..1 both)
uniform vec4 uGlassWarm;   // how warm the sun has made the glass (0..1), where it shines on it first (x, y), how old the word is (0..1)
/** How much of it is written here, by when the finger comes past. */
float writtenAt(float when) { return smoothstep(0.0, 0.006, uWord.x - when); }
/**
 * What the finger did here (writing.ts): the distance to the edge of what it has written by now (glass units, under 0 in it), when it came by,
 * its lines (0..1; more: a seam); and the distance to the whole word's edge, written or not. Of two strokes that cross the later one lies on top: it
 * wipes over the other's lines, and along its edge it leaves a seam of what it has pushed aside.
 */
vec4 strokeAt(vec2 g) {
  vec2 p = (g - WORD.xy) / WORD.z;
  if (abs(p.x) > 1.06 || abs(p.y) > 0.266) return vec4(1.0, 1.0, 0.0, 1.0);
  p = vec2(p.x * ${(600 / (1200 + 2 * MORE[0])).toFixed(5)} + 0.5, p.y * ${(300 / (300 + 2 * MORE[1])).toFixed(5)} + 0.25);
  vec3 a = texture2D(uStroke, p).xyz * vec3(WORD.z / 600.0, 1.0, 1.0), b = texture2D(uStroke, p + vec2(0.0, 0.5)).xyz * vec3(WORD.z / 600.0, 1.0, 1.0);
  float all_ = min(a.x, b.x);
  if (a.y > b.y) { vec3 c = a; a = b; b = c; }                                         // (b: the later one)
  float wa = writtenAt(a.y), wb = writtenAt(b.y), in_ = smoothstep(0.005, -0.005, b.x) * wb;
  if (wa <= 0.0) a.x = 1.0;
  if (wb <= 0.0) b.x = 1.0;
  float seam = a.x < 0.0 && b.x < 0.03 ? exp(-sq((b.x - 0.003) / 0.008)) * wb * smoothstep(-0.004, -0.030, a.x) * smoothstep(0.0, 0.65, vnoise(g * 26.0)) : 0.0;
  return vec4(min(a.x, b.x), b.x < max(a.x, 0.0) ? b.y : a.y, max(mix(b.x < a.x ? b.z : a.z, b.z, in_), 1.7 * seam), all_);
}
/**
 * The hand (hand.ts): how far the edge of its skin is (glass units, under 0 in it), how clear it has made the glass here by now (0..1), across its
 * skin's lines (cm), how much of its water is there. Its warmth comes through at the fingertips and the heel first, each piece from its middle
 * outwards; the mist takes it back from its edges, in patches.
 */
vec4 handAt(vec2 g) {
  vec2 p = (g - vec2(${HAND[0].toFixed(3)}, ${HAND[1].toFixed(3)})) / vec2(${(2 * HAND[2]).toFixed(3)}, ${(2 * HAND[3]).toFixed(3)});
  if (uSkin.x <= 0.0 || max(abs(p.x), abs(p.y)) > 0.499) return vec4(1.0, 0.0, 0.0, 0.0);
  vec4 h = texture2D(uHandMap, p + 0.5);
  if (h.x > 0.08) return vec4(h.x, 0.0, 0.0, 0.0);                                      // (off the skin and its water: no more work)
  float bead = vnoise(g * 47.0 + 9.0), lump = vnoise(g * 8.0 + 60.0), d = h.x + 0.010 * (bead - 0.5) + 0.006 * (vnoise(g * 110.0) - 0.5);
  float come = smoothstep(0.0, 0.14, 1.32 * uSkin.x - h.y - 0.17 * bead);
  float back = smoothstep(0.0, 0.16, 1.60 * uSkin.y - 0.62 * smoothstep(0.0, -0.09, h.x) - 0.55 * lump - 0.22 * bead);
  return vec4(d, smoothstep(0.004, -0.006, d) * h.z * come * (1.0 - back), h.w, smoothstep(0.55, 1.0, uSkin.x) * (1.0 - 0.9 * back));
}
/** The letters by turns, with the lamps: which third of them this one is (0, 1, 2), and what the last stabs of the synth have lit of it. */
float turnOf(vec2 g) { float x = (g.x - WORD.x) / WORD.z; return mod(${letterStep()}, 3.0); }
float letterLit(vec2 g) {
  float k = turnOf(g);
  return k < 0.5 ? uStab.x : k < 1.5 ? uStab.y : uStab.z;
}
/** The word's edge: under 0 in it, and how much of it is written here (x: distance in glass units, y: 0..1). */
vec2 wordAt(vec2 g) { vec4 s = strokeAt(g); return vec2(s.x, writtenAt(s.y)); }
float wordMask(vec2 g) { vec2 w = wordAt(g); return smoothstep(0.012, -0.012, w.x) * w.y; }
/** 1 on the glass, 0 behind wood or wall. */
float paneAt(vec2 g) {
  vec2 a = smoothstep(vec2(0.0), vec2(0.03), min(g - WIN.xz, WIN.yw - g));
  return a.x * a.y * smoothstep(0.0, 0.03, abs(abs(g.x) - POST) - 0.2) * smoothstep(0.0, 0.03, abs(g.y - BAR) - 0.14);
}
float clearAt(vec2 g) { return texture2D(uFilm, g / SHEET * 0.5 + 0.5).r; }
/** How much of the mist the film has taken here: a track mists over from its edges, unevenly, until only beads of clear glass are left of it. */
float wipedAt(vec2 g) { float c = clearAt(g); return c < 0.1 ? 0.0 : smoothstep(0.17, 0.38, c - 0.16 * vnoise(g * 9.0) * (1.0 - c) - 0.06 * vnoise(g * 47.0) - 0.05) * smoothstep(0.05, 0.50, c); }
/** How misted it is here, 0 clear glass to 1 white: in patches, thicker low down, along the cold wood and most of all in its corners; wiped by the drops; burnt away by the sun. st, hand: strokeAt() and handAt() here. */
float mistAt(vec2 g, vec4 st, vec4 hand) {
  float c = wipedAt(g), side = step(POST, abs(g.x));
  vec2 wood = max(vec2(min(abs(abs(g.x) - POST), WIN.y - abs(g.x)), min(abs(g.y - BAR), g.y - WIN.z)), 0.0), by = exp(-wood * 1.25);
  float cold = by.x + by.y - 0.55 * by.x * by.y, low = smoothstep(2.8, -4.2, g.y);
  float lies = 0.50 * vnoise(g * 0.62 + 3.0) + 0.30 * vnoise(vec2(g.x * 1.9 + 0.6 * g.y, 1.5 * g.y - 0.5 * g.x) + 11.0) + 0.20 * vnoise(g * vec2(8.3, 1.1) + 29.0);   // (the last: where water ran long ago)
  float round_ = 0.13 * exp(-pow(length((g - WORD.xy) / vec2(3.7, 1.55)), 4.0)) + 0.34 * smoothstep(0.145, 0.0, st.w);   // a breath of it stays round the word, most of it close to the strokes
  if (hand.x < 0.30) round_ = max(round_, 1.05 * smoothstep(0.30, 0.0, hand.x + 0.16 * vnoise(g * 3.1 + 80.0)) * smoothstep(0.0, 0.5, uSkin.x) * (1.0 - 0.75 * uSkin.y));   // and a warm skin steams the cold glass round it, and in its hollow
  float m = uGlass.x * (0.22 + 0.86 * lies + 0.18 * low + 0.42 * cold) + uGlass.w * exp(-dot(g - WORD.xy, g - WORD.xy) * 0.08);
  // from where the sun shines through outwards, in patches, the edges last
  float gone = smoothstep(0.0, 0.40, uGlassWarm.x * 1.70 - 0.085 * length(g - uGlassWarm.yz) - 0.55 * lies - 0.35 * cold);
  m *= 1.0 - 0.96 * gone;
  m = max(m, round_ * (0.75 + 0.5 * lies) * smoothstep(0.0, 0.15, uGlass.x));
  return (1.0 - exp(-3.2 * pow(max(m, 0.0), 1.5))) * (1.0 - 0.88 * c) * (1.0 - side * uGlass.z) * (1.0 - 0.95 * hand.y);
}
float mistAt(vec2 g) { return mistAt(g, strokeAt(g), handAt(g)); }
/** How many of the fine drops stand here (0..1 of them): on clear glass as the rain has thrown them, in the mist in clusters, where it has grown together. */
float standAt(vec2 g) {
  float a = vnoise(g * 0.85 + 5.0), b = vnoise(vec2(g.x * 2.1 + g.y, 1.7 * g.y - 0.8 * g.x) + 31.0);
  return uGlassWet.x * mix(0.45 + 1.1 * a, 0.10 + 1.7 * smoothstep(0.52, 0.90, 0.6 * a + 0.4 * b), smoothstep(0.35, 0.75, uGlass.x));
}
/** What the drops do to the sunlight that falls through the glass here (times it: 1 none): a dark ring each, and a fleck of light in it, as soft as the sun's own width leaves them at a hand's distance. */
float flecksAt(vec2 g) {
  float h = textureLod(uGlassDrops, g / GLASS_TILE, 2.7).x;
  float on = smoothstep(0.0, 0.12, standAt(g) + 0.12 - fract(texture2D(uGlassWhose, g / GLASS_TILE).r + uGlassWet.z)) * (1.0 - wipedAt(g));
  return 1.0 + on * (1.35 * smoothstep(0.35, 0.8, h) - 0.42 * smoothstep(0.02, 0.24, h));
}
`;

// The light through the glass, small: the sun behind each place of it, for the shafts
const SOURCE_FS = /* glsl */ `
varying vec2 vUv;
void main() {
  vec3 d = ray(vUv);
  float t = -uEye.z / min(d.z, -1e-3);
  vec2 g = uEye.xy + d.xy * t, q = plane(d);
  float s = 0.0;
  if (uEye.z > 0.1) {
    float near = exp(-length((q - uSunAt.xy) * vec2(0.8, 1.0)) * 3.2), m = mistAt(g), w = wordMask(g);
    s = paneAt(g) * near * mix(mix(0.34, 0.10, m), 0.6 + 1.1 * uWord.z, w);
  }
  gl_FragColor = vec4(s, s, s, 1.0);
}`;
const SMEAR_FS = /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uCentre;
uniform float uLong;
varying vec2 vUv;
void main() {
  vec2 step_ = (uCentre - vUv) * uLong / 20.0;
  float j = dither(gl_FragCoord.xy), s = 0.0, a = 0.0;
  for (int i = 0; i < 20; i++) {
    float f = (float(i) + j) / 20.0, w = 1.0 - 0.75 * f;
    s += texture2D(uFrom, vUv + step_ * (float(i) + j)).r * w;
    a += w;
  }
  gl_FragColor = vec4(vec3(s / a), 1.0);
}`;

// The view out of focus: every point of it a disc, and the lamps on the far shore the brightest ones
const CALMED = /* glsl */ `
/** About how bright the lake is at most where nothing glitters. */
float lakeLight() { return lum(uHaze) * mix(0.40, 0.88, uSky.x); }
/** The sun's road is a crowd of bright points, and their mean a white field with straight sides. So the lake is taken without them here, in its own light: the points are drawn one by one. */
vec3 calmed(vec3 c, float most) {
  float l = lum(c), k = l > most ? (most + 0.08 * (l - most)) / l : 1.0;
  return mix(c * k, uHaze * (most / max(lum(uHaze), 1e-4)), 0.9 * (1.0 - k));
}
`;
const SOFT_FS = CALMED + /* glsl */ `
uniform sampler2D uView;
uniform vec4 uGlass;
varying vec2 vUv;
void main() {
  float r = 0.030 * uGlass.y, asp = uRes.x / uRes.y, lod = log2(max(r * uRes.y * 0.30, 1.0));
  float most = lakeLight();
  vec3 s = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    float k = float(i) + 0.5, a = k * 2.39996;
    vec2 at = vUv + vec2(cos(a) / asp, sin(a)) * sqrt(k / 32.0) * r;
    vec2 q = plane(ray(at));
    vec3 c = min(textureLod(uView, at, lod).rgb, 6.0);
    s += q.y < 0.0 && q.y > -0.115 && abs(q.x - uSunAt.x) < 0.30 ? calmed(c, most) : c;     // (what glitters on the lake is drawn by GLINT_FS)
  }
  gl_FragColor = vec4(s / 32.0, 1.0);
}`;
// What glitters on the lake, out of focus: every wave that throws the sun at us is a soft round disc, as large as all that is far
// off, each as bright as it happens to be: most are faint, a few strong. How many there are is the picture's to say: they
// stand dense where it glitters most and thin out to the sides. Each comes and goes in a second or two
const GLINTS = 340;
const GLINT_VS = CALMED + /* glsl */ `
uniform sampler2D uView;
uniform vec4 uGlass;
varying vec2 vO; varying vec3 vL;
void main() {
  float i = float(gl_InstanceID), life = 1.1 + 1.7 * hash11(i * 1.31 + 2.0), t = uAir.z / life + 9.0 * hash11(i * 2.17 + 5.0), k = mod(floor(t), 251.0), age = fract(t);
  float a = hash21(vec2(i, k)), b = hash21(vec2(i + 411.0, k * 1.7)), c = hash21(vec2(i * 1.9 + 77.0, k + 13.0)), e = hash21(vec2(i * 0.7 + 190.0, k * 2.3)), h = hash21(vec2(i * 1.3 + 33.0, k * 0.9 + 60.0));
  vec2 q = vec2(uSunAt.x + 0.19 * (a + b + c - 1.5), -0.003 - 0.112 * e), at = toScreen(q);
  vec3 l = textureLod(uView, clamp(at, 0.0, 1.0), max(log2(uRes.y / 1080.0) + 4.0, 0.0)).rgb;
  // (sunlit flowers before the water are no glitter: it takes more light than theirs)
  float share = 0.85 - 0.85 * exp(-5.5 * max(lum(l) - mix(1.95, 1.0, uSky.x) * lakeLight(), 0.0)) + 0.07 * step(-0.065, q.y) * min(uSunAt.z * 3.0, 1.0), first = 0.03 + 0.80 * fract(a * 57.0 + c * 13.0);
  vL = mix(l / max(lum(l), 1e-3), vec3(1.0), 0.35) * (0.05 + 0.42 * h * h * h * h) * sq(sin(3.14159 * age)) * smoothstep(first, first + 0.12, share);
  vO = position.xy;
  float r = 0.030 * uGlass.y * (0.94 + 0.12 * b);
  gl_Position = lum(vL) > 0.002 ? vec4(at * 2.0 - 1.0 + 2.0 * position.xy * r * vec2(uRes.y / uRes.x, 1.0), 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const GLINT_FS = /* glsl */ `
varying vec2 vO; varying vec3 vL;
void main() {
  float q = length(vO);
  gl_FragColor = vec4(vL * smoothstep(1.0, 0.82, q) * (0.82 + 0.12 * q * q + 0.16 * smoothstep(0.70, 0.88, q)), 0.0);
}`;
// The lamps on the far shore out of focus: each a whole round disc of its colour with a brighter rim, and a streak of it in
// the lake. A picture of its own, for they shine through the mist as well. A hit that lights one (lampAt) opens it a little too
const LAMPS_FS = /* glsl */ `
uniform vec4 uGlass;
varying vec2 vUv;
void main() {
  float asp = uRes.x / uRes.y;
  vec3 s = vec3(0.0);
  for (int i = 0; i < LAMPS; i++) {
    vec3 l = lampAt(i);
    float k = float(i), own = 0.50 + 0.62 * hash11(k * 9.3), light = l.z / (1.0 + 0.28 * l.z), r = 0.060 * uGlass.y * own * (0.97 + 0.09 * light);
    vec2 o = (vUv - toScreen(l.xy)) * vec2(asp, 1.0), m = (vUv - toScreen(vec2(l.x, -0.075))) * vec2(asp, 1.0) / r;
    float q = length(o) / r;
    float disc = smoothstep(1.0, 0.91, q) * (0.72 + 0.16 * q * q + 0.24 * smoothstep(0.78, 0.92, q)) + 0.06 * exp(-q * 0.9);
    disc += 0.20 * exp(-m.x * m.x * 1.7 - m.y * m.y * 0.16) * smoothstep(-0.8, 1.2, -o.y / r);
    s += lampCol(i) * light * disc * 0.60 * min(1.0, uGlass.y * 1.5) / (0.55 + 0.6 * own);
  }
  gl_FragColor = vec4(s, 1.0);
}`;
// The view as the mist hands it on: each bead throws what is behind it wide, most of it near, some of it far. A lamp behind it
// is no disc any more but a glow without an edge, and a longer one below it, where the lake has it
const HAZY_FS = /* glsl */ `
uniform sampler2D uView;
uniform vec4 uGlass;
varying vec2 vUv;
void main() {
  vec3 s = vec3(0.0); float a = 0.0, asp = uRes.x / uRes.y;
  for (int i = 0; i < 24; i++) {
    float k = (float(i) + 0.5) / 24.0, t = float(i) * 2.39996, r = 0.012 + 0.20 * k * k, w = 1.0 / (1.0 + 5.0 * k);
    s += min(textureLod(uView, clamp(vUv + vec2(cos(t) / asp, sin(t)) * r, 0.01, 0.99), 4.5 + 2.2 * k).rgb, 8.0) * w; a += w;
  }
  vec3 all_ = textureLod(uView, vec2(0.5, 0.55), 9.0).rgb;            // and a little from everywhere: that is what makes mist white
  s = mix(s / a, min(all_, 2.0), 0.26);
  s = mix(s, vec3(lum(s)) * vec3(0.94, 1.0, 1.06), 0.35 * (1.0 - uSky.x));
  if (uLamps > 0.01 && uGlass.y > 0.01) for (int i = 0; i < LAMPS; i++) {
    vec3 l = lampAt(i);
    float own = 0.50 + 0.62 * hash11(float(i) * 9.3), light = 1.25 * l.z / (1.0 + 0.55 * l.z), r = 0.060 * uGlass.y * own;
    vec2 o = (vUv - toScreen(l.xy)) * vec2(asp, 1.0) / r, m = (vUv - toScreen(vec2(l.x, -0.075))) * vec2(asp, 1.0) / r;
    float q = dot(o, o), glow = 0.46 * exp(-q * 0.75) + 0.16 * exp(-sqrt(q + 0.05) * 0.62) + 0.13 * exp(-m.x * m.x * 0.55 - m.y * m.y * 0.10);
    s += lampCol(i) * light * glow * min(1.0, uGlass.y * 1.5) / (0.55 + 0.6 * own);
  }
  gl_FragColor = vec4(s, 1.0);
}`;

// The glass itself, and the wall round it
const PANE_FS = FIELD + /* glsl */ `
uniform sampler2D uView, uBeads, uMisty, uSoft, uLampsSoft, uHazy, uBroken_;
uniform float uThrough, uLens;  // 0 out in the storm, 1 behind the glass; the rain on the camera's own glass out there
varying vec2 vUv;
/** Off the picture it goes on as if a mirror stood at its edge: a drop sees further than the picture does. */
vec2 fold(vec2 p) { return clamp(1.0 - abs(1.0 - mod(p, 2.0)), 0.002, 0.998); }
/** Its own exit: the mist closes from the corners inwards, the word's place last, and then it is dark. */
vec3 veiled(vec3 col, vec2 scr) {
  if (uVeil.x > 0.0) {
    float r = length((scr - vec2(0.5, 0.52)) * vec2(1.25, 1.0)) + 0.10 * (fbm(scr * 5.0) - 0.5);
    float k = smoothstep(0.0, 0.42, r - 1.05 + 1.60 * uVeil.x);
    col = mix(col, texture2D(uHazy, scr).rgb * 0.62 + uHaze * 0.05, k * 0.96);
  }
  return col * (1.0 - uVeil.y);
}
/** A drop of the field, only this share (0..1) as wide as it is laid out. */
vec3 grown(vec4 f, float size) {
  float h = sqrt(max(f.x, 1e-6)), q = (1.0 - h) / max(size * size, 1e-4), s = max(1.0 - q, 0.0);
  return vec3(s * s, f.yz * s / (h * max(size, 0.01))) * step(0.01, size);
}
/** Where in a drop this place of the field is: 0 its middle, 1 its edge. */
vec2 placeIn(vec3 f) { return f.yz / (4.0 * RIM * sqrt(max(f.x, 1e-4))); }
/**
 * How a drop bends the way we look (on the screen), at place q in it: water behind flat glass, a cap that meets the glass
 * steeply. z: how much light comes this way; towards the edge less and less, and at the edge none: there it mirrors the room.
 */
vec3 bend(vec2 q, float steep, float most) {
  float l = length(q), s = min(l, most) * steep, c = sqrt(1.0 - s * s), so = 1.333 * s, co = sqrt(max(1.0 - so * so, 0.0));
  float rs = (1.333 * c - co) / (1.333 * c + co), rp = (1.333 * co - c) / (1.333 * co + c);
  float turn = (so * c - co * s) / max(co * c + so * s, 0.25);
  return vec3(-q / max(l, 1e-4) * turn * 0.5 / uTan, so < 1.0 ? 1.0 - 0.5 * (rs * rs + rp * rp) : 0.0);
}
/** The light in a drop at place q: the world upside down, the fire of the room on its near side, the sun as a spark. at: where on the screen it looks, lod: how small that makes it. */
vec3 inDrop(vec2 q, vec3 at, float lod, vec2 g, vec2 sun, float shines) {
  vec3 c = textureLod(uView, fold(at.xy), clamp(lod, 0.0, 7.0)).rgb * at.z * (1.0 + 0.9 * smoothstep(0.7, 1.7, at.y));   // (the sky is brighter overhead)
  float asp = uRes.x / uRes.y, wide = 0.014, foot = exp2(lod) * 0.5 / uRes.y, off = length((at.xy - sun) * vec2(asp, 1.0));
  float w2 = wide * wide + foot * foot;
  c += uSunC * uSunAt.z * shines * at.z * 22.0 * min(1.0, 0.0010 / w2) * exp(-off * off / w2 * 0.8);
  // (a strike is a spark in every one of them, drawn out along its line)
  if (uBolt.w > 0.01) { vec2 o = (at.xy - toScreen(uBolt.xy)) * vec2(asp, 0.45); c += boltC(0.7) * uBolt.w * at.z * 7.0 * min(1.0, 0.0010 / w2) * exp(-dot(o, o) / w2 * 0.8); }
  // the room behind us: dark, but for the fire
  vec3 n = vec3(q * 0.78, 0.0), L = unit(uFireAt - vec3(g, 0.0)), h = unit(L + unit(uEye - vec3(g, 0.0)));
  float f = smoothstep(0.17, 0.04, length(n.xy - h.xy)), b = smoothstep(0.30, 0.0, length(q + h.xy * 1.75)), small = smoothstep(5.2, 3.2, lod);   // (in the smallest ones too fine to see)
  return c + uFire * uThrough * ((1.5 * f * f + 0.10 * b) * mix(0.25, 1.0, small) + 0.05 * (1.0 - at.z)) + uHaze * 0.012 * (1.0 - at.z);
}
/** The sheet of water that runs down the glass in the hardest rain: how it bends the view. */
vec2 sheetAt(vec2 g, float much) {
  vec2 e = vec2(0.012, 0.0), p = g + vec2(0.10 * sin(g.y * 1.7 + 0.4 * uAir.z), 0.0);
  #define RUNS(q) (vnoise(vec2((q).x * 2.6, (q).y * 0.42 + uAir.z * 1.7)) + 0.42 * vnoise(vec2((q).x * 5.7 + 3.0, (q).y * 0.8 + uAir.z * 2.9)) + 0.06 * vnoise(vec2((q).x * 13.0, (q).y * 1.5 + uAir.z * 4.6)))
  float h = RUNS(p);
  return vec2(0.45 * (h - RUNS(p + e.xy)), h - RUNS(p + e.yx)) / e.x * 0.0038 * much;       // (more to the side, and it draws what is behind it out into level lines)
}
void main() {
  vec2 scr = gl_FragCoord.xy / uRes, px = 1.0 / uRes;
  float asp = uRes.x / uRes.y;
  vec3 d = ray(scr), open = textureLod(uView, scr, 0.0).rgb;
  if (uThrough <= 0.0 && uLens <= 0.0) { gl_FragColor = vec4(veiled(open, scr), 1.0); return; }
  vec2 g = uLens > 0.0 ? (scr * 2.0 - 1.0) * vec2(asp, 1.0) * 1.9 : uEye.xy + d.xy * min(-uEye.z / min(d.z, -1e-3), 60.0);
  vec2 in2 = min(g - WIN.xz, WIN.yw - g), gx = dFdx(g), gy = dFdy(g);
  float glass = uLens > 0.0 ? uLens : 1.0 - step(POST, abs(g.x)) * uGlass.z;       // (an open casement has turned away, water and all)

  // ---- What the finger, the drops and the sun have left of the mist
  vec4 st = strokeAt(g), hd = uLens > 0.0 ? vec4(1.0, 0.0, 0.0, 0.0) : handAt(g);
  st.x += 0.007 * (vnoise(g * 55.0) - 0.5);                                              // (its edge is made of beads)
  float c = wipedAt(uLens > 0.0 ? (scr * 2.0 - 1.0) * vec2(asp, 1.0) * 3.9 / vec2(1.0, 0.92) : g), written = writtenAt(st.y) * step(uLens, 0.0), m = uLens > 0.0 ? 0.0 : mistAt(g, st, hd);
  float crept = uGlassWarm.w * 0.020 * vnoise(g * 9.0) * (1.0 - 0.6 * uGlassWarm.x);           // the older the word, the further the mist has crept in
  float stroke = smoothstep(0.007, -0.007, st.x + crept) * written, word = stroke * uWord.y;

  // ---- The water: the living drops, the fine ones, and what the finger has pushed aside
  vec4 live = texture2D(uBeads, scr), fine = texture2D(uGlassDrops, g / GLASS_TILE);
  float own = texture2D(uGlassWhose, g / GLASS_TILE).r, age = fract(own + uGlassWet.z);
  float misty = smoothstep(0.02, 0.35, uGlass.x) * written * uWord.y * (1.0 - 0.75 * uGlassWarm.x);
  // the finger pushes the water aside: it stands along the stroke in a bank of drops, the most of it below, the wettest where it has just been
  // (the hand's skin has pushed less of it, and what there is has sunk to the lower edge of every piece)
  bool byHand = hd.x < st.x;
  float edge = byHand ? hd.x : st.x;
  vec2 lie = vec2(dFdx(edge), dFdy(edge));
  float below = max(-lie.y / max(length(lie), 1e-6), 0.0), just = byHand ? 0.0 : exp(-max(uWord.x - st.y, 0.0) * 22.0);
  if (byHand) misty = smoothstep(0.02, 0.35, uGlass.x) * hd.w * (0.45 + 0.55 * below);
  float ridge = smoothstep(-0.006, 0.008, edge) * (byHand ? smoothstep(0.050, 0.014, edge) : smoothstep(0.062, 0.030, edge)) * misty;
  float pooled = byHand ? smoothstep(-0.10, -0.01, edge) * smoothstep(0.004, -0.004, edge) * below * hd.w : 0.0;      // inside it too, above that edge
  float many = standAt(g) * (1.0 - 0.9 * c) * (1.0 - 0.65 * word) * (1.0 - 0.75 * hd.y) * (1.0 - 0.6 * uGlassWet.y) + 0.45 * ridge + 0.35 * just * stroke + 0.22 * pooled;
  float here = smoothstep(0.0, 0.006, age) * sqrt(smoothstep(0.0, 0.22, many - age));
  here = max(here, (0.35 + 0.5 * fract(own * 3.1)) * step(fract(own * 7.13), 0.42) * c);       // what a running drop left standing in its way
  float free = 1.0 - smoothstep(0.4 * EDGE, 1.1 * EDGE, live.x);                                 // (under a living drop there are none: it has taken them in)
  vec3 f = live.xyz + grown(fine, here * free);
  if (c > 0.02) {                                                                                 // and longer ones, where its water has drawn itself together again
    vec2 k = vec2(1.0, 0.55) / (GLASS_TILE * 0.8), at = g * k + vec2(0.13, 0.41);
    float whose = textureLod(uGlassWhose, at, 0.0).r;
    f += grown(textureGrad(uGlassDrops, at, gx * k, gy * k), (0.5 + 0.7 * fract(whose * 5.3)) * step(fract(whose * 11.7), 0.30) * c * free);
  }
  if (ridge > 0.02) {                                                                             // the finger's bank: beads twice as large
    float k = 1.0 / (GLASS_TILE * 1.9);
    vec2 at = g * k + vec2(0.31, 0.77);
    float bank = ridge * (0.22 + 0.85 * vnoise(g * 5.0 + 40.0) + 0.55 * below + 0.8 * just) - textureLod(uGlassWhose, at, 0.0).r;
    f += grown(textureGrad(uGlassDrops, at, gx * k, gy * k), sqrt(smoothstep(0.0, 0.35, bank)) * free);
  }
  float size = live.w / max(live.x, 1e-3);
  vec2 q = placeIn(f);
  float ql = min(length(q), 1.0);
  q *= mix(1.0, pow(ql + 1e-3, 0.55), smoothstep(0.03, 0.12, size) * step(0.01, live.x));   // a big one is flat in the middle
  float close = step(1e-4, uLens);                       // (the camera's own glass is too near to be sharp, and its drops lie flat)
  vec3 way = bend(q, mix(0.79, 0.60, close), mix(1.0, 0.91, smoothstep(1.3, 2.2, f.x / EDGE)));   // (only its edge mirrors, not the seam where two have met)
  way.xy += scr;
  float lod = log2(max(max(length(dFdx(way.xy) * uRes), length(dFdy(way.xy) * uRes)), 1.0)) + 1.5 * close;
  float wide = 1080.0 * px.y / max(length(fwidth(q)), 1e-3);                                      // (its radius, in pixels of a picture 1080 high)
  float water = smoothstep(-0.55 - 1.6 * close, 0.55 + 1.6 * close, (f.x - EDGE) / max(fwidth(f.x), 1e-4)) * glass;

  if (uLens > 0.0) {                                     // (out there the only glass is the camera's own: its drops are flat, soft patches in which the view swims)
    float patch_ = smoothstep(0.30 * EDGE, 2.6 * EDGE, f.x) * glass;
    if (patch_ > 0.0) open = mix(open, textureLod(uView, fold(mix(scr, way.xy, 0.45)), 4.0).rgb * (1.10 - 0.25 * q.y), 0.85 * patch_);
    gl_FragColor = vec4(veiled(open, scr), 1.0);
    return;
  }
  vec3 col;
  if (min(in2.x, in2.y) < -0.02) {
    // the wall
    float e = max(-min(in2.x, in2.y), 0.0);
    col = (uHaze * 0.05 + vec3(0.004)) * (0.5 + 0.5 * vnoise(g * 3.0)) * exp(-e * 0.9);
    col = mix(open, col, uThrough);
  } else {
    vec2 at = scr;
    if (uGlassWet.y > 0.0) at += sheetAt(g, uGlassWet.y);
    if (uAloft.z > 0.0) at += texture2D(uBroken_, scr).xy;   // each piece sits a little askew
    vec2 slope = vec2(0.0);                              // (how the water in a track falls off, towards its edges)
    if (c > 0.01) { slope = vec2(clearAt(g - vec2(0.012, 0.0)) - clearAt(g + vec2(0.012, 0.0)), clearAt(g - vec2(0.0, 0.012)) - clearAt(g + vec2(0.0, 0.012))); at += slope * c * 0.030 / uEye.z; }
    vec3 clear_ = textureLod(uView, at, 0.0).rgb;
    if (uGlass.y > 0.01) clear_ = mix(clear_, texture2D(uSoft, at).rgb, smoothstep(0.01, 0.16, uGlass.y));

    // ---- The mist: the view, thrown wide by beads too small to see; it holds a little light of its own, and the fire's
    vec3 far = texture2D(uHazy, at).rgb;
    far /= 1.0 + 0.9 * lum(far);                         // (it spreads the sun, it does not become one)
    vec3 fog = mix(far, clear_ / (1.0 + 0.9 * lum(clear_)), 0.08);
    fog = fog * mix(1.10, 0.70, uSky.x) + uHaze * mix(0.08, 0.02, uSky.x) + fireOn(vec3(g, 0.0), vec3(0.0, 0.0, 1.0)) * 0.05;
    float per = 540.0 / (uTan.y * max(uEye.z, 0.5)), near = smoothstep(90.0, 330.0, per);
    clear_ = mix(clear_, fog, mix(0.48, 0.28, near) * c * (1.0 - uSky.x));  // a wet track is no hole: the skin of water in it holds some of the sky's light
    float m0 = m;
    // near a drop there is less of it: the drop has drunk it up. Where the finger went only its lines are left
    m *= 1.0 - 0.80 * smoothstep(0.01, EDGE, f.x);
    float left_ = 0.04 + 0.50 * sq(min(st.z, 1.0)) * (0.25 + 0.75 * smoothstep(-0.09, 0.0, st.x)) + 0.65 * max(st.z - 1.0, 0.0);
    m *= mix(1.0, left_, word);
    // the skin leaves a film, in the fine lines of the hand, where they are wide enough to be seen
    if (hd.y > 0.0) m = max(m, hd.y * (0.075 + 0.055 * sin(hd.z * 44.0 + 2.0 * vnoise(g * 30.0)) * smoothstep(140.0, 300.0, per) + 0.09 * vnoise(g * 13.0 + 3.0)));
    // a track is wet along its edges: there the water stands up, bright on the side the light comes from, dark on the other
    float raw = c > 0.01 ? clearAt(g) : 0.0, brim = c * smoothstep(0.80, 0.36, raw), lean = dot(slope, vec2(0.75, -0.66)) / max(length(slope), 0.05);
    // its beads are too small to be seen one by one: what is seen is a grain like satin's, as fine as the picture can show it
    // from here, a little coarser where the mist is old; brighter below, as every drop is, and never the same light twice
    float k = log2(max(125.0 / per, 0.24)) + 0.8 * smoothstep(0.40, 0.90, vnoise(g * 1.1 + 70.0)), o = floor(k), grain = 0.0;
    float mean = textureLod(uMisty, vec2(0.5), 12.0).x;
    if (m > 0.02) for (int i = 0; i < 2; i++) {
      float part_ = i == 0 ? 1.0 - (k - o) : k - o, s = exp2(o + float(i));
      vec4 b = textureGrad(uMisty, g / s + 0.37 * (o + float(i)), gx / s, gy / s);
      grain += part_ * (1.25 * (b.x - mean) - 0.14 * b.z);
    }
    grain = clamp(grain, -0.8, 1.2) * mix(0.35, 0.55, near) * (0.55 + 0.9 * vnoise(g * 1.7 + 50.0));
    fog *= (1.0 + grain) * mix(0.84, 1.17, smoothstep(0.8, 4.4, -log(1.005 - m0)));                      // (the thicker the whiter: along the wood, and in patches)
    m = clamp(m * (1.0 + 0.35 * grain * (1.0 - m)), 0.0, 1.0);
    // the lamps: whole discs where the glass is clear, and a glow where it is not
    // (most of all where a finger or a drop has cleared it: so the word stands before them)
    vec3 lamps = uGlass.y > 0.01 && uLamps > 0.01 ? texture2D(uLampsSoft, at).rgb : vec3(0.0);
    col = mix(clear_, fog, m) + lamps * 0.95 * sq(sq(1.0 - m));
    clear_ += lamps * 0.95;
    col += col * brim * (0.45 * lean + 0.05) * mix(0.35, 1.0, smoothstep(0.3, 0.8, uGlass.x)) * smoothstep(0.15, 0.75, 0.6 * vnoise(g * 23.0) + 0.6 * vnoise(g * vec2(7.0, 3.1) + 13.0));   // (here and there, not all along)

    // ---- The word: the light comes through it
    float rubbed = 0.80 + 0.42 * min(st.z, 1.0);                   // thinner and thicker in lines, as a fingertip leaves it
    float blaze = uWord.z + 1.1 * letterLit(g);
    vec3 bright = (clear_ * (mix(1.25, 1.08, uSky.x) + 0.8 * blaze) + uGlow * blaze * (0.12 + 0.80 * lum(clear_)) * uWord.w) * rubbed;
    // THE STORM'S WORD: no sun stands behind it there. The first drop's strike has set it alight, and it burns in the palette's light:
    // light that is led in the skin of water as in a sheet of glass and comes out where that ends, along the letters' edges and the
    // finger's lines. Between them we look through it, the clearest glass there is, at the storm and at the bolt. It swells with the
    // beat, a third of the letters by turns takes the kick, as the lamps over there do, the fire flares in their edges, and a strike
    // makes it blaze (RainWindow: uBurn)
    if (uBurn > 0.0 && word > 0.0) {
      float in_ = clamp(-(st.x + crept) / 0.105, 0.0, 1.0), own = uBurn * uWord.w * (1.0 + 0.12 * uKick * uInt * step(0.4, fract((turnOf(g) + floor(uBar * 4.0)) * 0.5)));
      float skin = (0.17 + 0.88 * exp(-in_ * 4.0) + 0.22 * sq(st.z)) * rubbed;
      vec3 lit_ = clear_ * 1.20 + mix(uGlow, vec3(1.0), 0.45 * exp(-in_ * 7.0)) * own * skin + fireOn(vec3(g, 0.0), vec3(-0.5, -0.2, 0.84)) * 0.45 * exp(-in_ * 5.0);
      bright = mix(bright, lit_, min(uBurn, 1.0));
    }
    // (by day the eye that looks at it sees the rest darker, most of all close to it: so it stands clear of the sun's road on the lake)
    if (uBurn > 0.0) col *= 1.0 - 0.50 * min(uBurn, 1.0) * uSky.x * uWord.y * exp(-max(st.x, 0.0) * 6.0);
    col = mix(col, mix(bright, fog, 0.8 * left_ * (1.0 - 0.7 * min(uBurn, 1.0))), word);

    // and round it the water stands up in a low wall: bright on its under side, dark on the upper one, as a drop is
    float s_ = clamp((edge - 0.010) / 0.010, -3.0, 3.0), wall = exp(-s_ * s_) * misty * (0.35 + 0.9 * vnoise(g * 7.0 + 20.0));
    col *= 1.0 - wall * (0.16 + 0.75 * s_ * lie.y / max(length(lie), 1e-6));

    // ---- The water over all of it
    if (water > 0.0) {
      vec2 sun = toScreen(uSunAt.xy);
      float shines = uSunAt.z > 0.01 ? 0.3 + 0.7 * smoothstep(0.25, 1.0, lum(textureLod(uView, clamp(sun, 0.01, 0.99), 3.0).rgb)) : 0.0;
      vec3 drop_ = inDrop(q, way, lod, g, sun, shines);
      drop_ += fog * (1.0 - way.z) * (0.10 + 0.75 * smoothstep(0.35, -0.75, q.y));                       // its lower rim holds the sky's light, only the upper one is dark
      drop_ = mix(drop_, max(drop_, 0.85 * fog), 0.75 * smoothstep(5.0, 1.5, wide) * m0);                  // (the smallest are part of the mist)
      col = mix(col, drop_ + uGlow * word * uWord.z * 0.10 * way.z, water);
    }

    // ---- Where it was struck the glass is powder
    float hurt = length(g - BLOW), crushed = uAloft.z > 0.0 ? smoothstep(0.26, 0.04, hurt + 0.20 * vnoise(vec2(atan(g.y - BLOW.y, g.x - BLOW.x + 1e-5) * 5.0, 2.0))) * smoothstep(0.0, 0.05, uAloft.z) : 0.0;
    if (crushed > 0.01) {
      float bit = hash21(floor(g * 95.0 + 2.5 * vnoise(g * 60.0)));
      col = mix(col, textureLod(uView, fold(scr + vec2(bit - 0.5, fract(bit * 7.0) - 0.5) * 0.4), 2.0).rgb * 0.8 + (uHaze * 0.9 + uBolt.z * 0.7) * bit * bit, crushed * (0.35 + 0.65 * step(0.3, bit)));
    }
    col = mix(open, col, uThrough * mix(1.0 - paneAt(g), 1.0, uAloft.w));
  }
  gl_FragColor = vec4(veiled(col, scr), 1.0);
}`;
// The shafts, laid over the room
const SHAFT_FS = /* glsl */ `
#define RAY vec3(${RAY.map(function (x) { return x.toFixed(3); }).join(', ')})
uniform sampler2D uShafts;
uniform float uShaft, uFind;
uniform vec4 uBeam;    // the one ray: where in the room it falls (the picture), and how wide it is
varying vec2 vUv;
/** Specks of dust that hang in the air so far before us: each turns and shines in its own time. */
float motes(vec3 d, float far, float seed) {
  vec3 p = uEye + d * far;
  vec2 q = vec2(p.x, 0.8 * p.y - 0.6 * p.z) * 5.5 + vec2(0.16 * uAir.z + 0.5 * sin(uAir.z * 0.21 + seed), 0.11 * sin(uAir.z * 0.33) - 0.05 * uAir.z) + seed;
  vec2 i = floor(q), f = fract(q) - 0.5;
  float a = hash21(i), b = hash21(i + 7.3), c = hash21(i + 31.9);
  float px = far * uTan.y * 2.0 / uRes.y * 5.5, r = max(mix(0.012, 0.034, c * c * c), 0.9 * px);      // (never smaller than a pixel)
  f -= 0.7 * (vec2(a, b) - 0.5) + 0.08 * sin(uAir.z * vec2(0.7, 0.5) + a * 40.0);
  return step(0.45, c) * smoothstep(r, 0.2 * r, length(f)) * (0.35 + 0.65 * sq(0.5 + 0.5 * sin(uAir.z * (0.5 + 1.3 * b) + a * 60.0)));
}
void main() {
  vec2 scr = gl_FragCoord.xy / uRes;
  vec2 e = 0.75 / vec2(textureSize(uShafts, 0));
  float s = 0.25 * (texture2D(uShafts, scr + e).r + texture2D(uShafts, scr - e).r + texture2D(uShafts, scr + vec2(e.x, -e.y)).r + texture2D(uShafts, scr + vec2(-e.x, e.y)).r);
  float dust = 0.7 + 0.6 * fbm(scr * vec2(5.0, 3.0) + vec2(uAir.z * 0.03, -uAir.z * 0.02));
  vec3 d = ray(scr); float beam = 0.0;
  if (uFind > 0.0) {
    // it stands in the room, from the glass down to the picture: how far off its middle we look past it, and how far up it (0 the picture, 1 the glass)
    vec3 v = unit(d), b = unit(RAY), o = uEye - uBeam.xyz, n = cross(v, b);
    float sn = max(length(n), 0.05), side = dot(o, n) / (sn * uBeam.w), x = (dot(b, o) - dot(v, b) * dot(v, o)) / (sn * sn) * -b.z / uBeam.z;
    if (abs(side) < 1.7 && x > 0.0 && x < 3.6) {
      // no hard edge anywhere, strands in it where a leaf or a drop stands before the sun, and thicker and thinner air
      float wide_ = vnoise(vec2(side * 2.1 + 5.0, uAir.z * 0.07)), fine = vnoise(vec2(side * 6.3, 3.0 + uAir.z * 0.11)), thread = vnoise(vec2(side * 17.0, 9.0 + uAir.z * 0.15));
      float strands = 0.40 + 1.2 * smoothstep(0.18, 0.80, wide_) * (0.35 + 0.65 * smoothstep(0.20, 0.72, fine)) * (0.7 + 0.6 * thread);
      float air = 0.55 + 0.9 * fbm(vec2(side * 0.8 + uAir.z * 0.05, x * 3.1 - uAir.z * 0.035)), up = min((3.6 - x) / 2.4, 1.0);
      // it lets go only where it lies on the picture (the print stays clear), and is lost in the light it comes from
      beam = uFind * exp(-1.3 * pow(abs(side), 3.0)) * strands * air * smoothstep(0.0, 0.24, x) * up;
    }
  }
  // and the dust itself: specks that drift through the light, seen only in it
  s *= dust;
  if (s * uShaft > 0.004) s += min(s, 0.8) * (8.0 * motes(d, 3.2, 5.0) + 5.5 * motes(d, 5.5, 23.0));
  if (beam > 0.02) beam += min(beam, 0.8) * 6.0 * (motes(d, 7.4, 61.0) + motes(d, 6.1, 17.0));
  gl_FragColor = vec4((mix(uSunC, uGlow, 0.35) * s * uShaft + uSunC * vec3(1.10, 0.90, 0.62) * beam * 0.24) * (1.0 - uVeil.x) * (1.0 - uVeil.y), 1.0);
}`;
/** Uniforms the glass shares with what stands in the room (the sun through it lies on the sill): goes with the GLASS shader text. */
export interface GlassUniforms { [name: string]: THREE.IUniform; uGlass: { value: THREE.Vector4 }; uWord: { value: THREE.Vector4 }; uGlassWarm: { value: THREE.Vector4 }; uGlassWet: { value: THREE.Vector4 } }

/** `list` (x, y, size, number; the tile's side is 1) as quads; one that crosses the tile's edge is there again on the other side. */
function laid(list: number[][]): THREE.InstancedBufferGeometry {
  const all: number[][] = [];
  for (const d of list) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
    const x = d[0] + i, y = d[1] + j, w = d[2] * 1.6;
    if (x > -w && x < 1 + w && y > -w && y < 1 + w) all.push([x, y, d[2], d[3]]);
  }
  const g = quads(all.length, { aDrop: 4 }), a = g.getAttribute('aDrop') as THREE.InstancedBufferAttribute;
  all.forEach(function (d, i) { a.setXYZW(i, d[0], d[1], d[2], d[3]); });
  g.instanceCount = all.length;
  return g;
}
function tile(size: number): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  t.texture.anisotropy = 4;
  return t;
}

export class Glass implements Part {
  water = new Water();
  /** For the room's shaders. */
  uniforms: GlassUniforms = { uFilm: { value: null as THREE.Texture | null }, uStroke: { value: strokeTexture() as THREE.Texture }, uHandMap: { value: handTexture() as THREE.Texture }, uSkin: { value: new THREE.Vector2() }, uGlass: { value: new THREE.Vector4() }, uWord: { value: new THREE.Vector4() }, uGlassWarm: { value: new THREE.Vector4(0, 0.4, 1.7, 0) }, uBurn: { value: 0 },
    uGlassDrops: { value: null as THREE.Texture | null }, uGlassWhose: { value: null as THREE.Texture | null }, uGlassWet: { value: new THREE.Vector4() } };
  /** Where the sun is on the screen; the one ray (where in the room it falls, how wide it is) and how much of it is there. */
  uCentre = { value: new THREE.Vector2(0.5, 0.6) };
  uBeam = { value: new THREE.Vector4() };
  uFind = { value: 0 };
  /** The hand on the glass under the word: how much of it is there (0..1; the scene says so). */
  uHand = { value: 0 };
  private pressed = 0;        // the most of it there has been, and how many beats until its water lets go again
  private weep = 0; private wept = 0;
  uShaft = { value: 0 };
  uBroke = { value: 99 };     // seconds since the window broke
  uLens = { value: 0 };
  uShake = { value: 0 };
  uThrough = { value: 1 };
  private uKeep = { value: 0 };
  private fresh = true;       // the film is still to be made from the water's past
  private laidOut = false;    // the tiles are drawn
  private warm = 0;           // what the sun has done to the glass
  private old = 0;            // how old the word is
  private gust = 0;           // the wind's last blow at the camera's own glass, dying down
  private drops = target(16, 16);
  private film = new THREE.WebGLRenderTarget(4096, 2048, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false });
  private rays = [target(16, 16), target(16, 16), target(16, 16)];
  private soft = target(16, 16);
  private lamps = target(16, 16);
  private hazy = target(16, 16);
  private broken = target(16, 16);
  private fine = tile(2048);
  private misty = tile(1024);
  private whose = new THREE.WebGLRenderTarget(2048, 2048, { format: THREE.RedFormat, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  private dropPass: THREE.Scene;
  private brokenPass: THREE.Scene;
  private filmPass = new THREE.Scene();
  private finePass: THREE.Scene;
  private whosePass: THREE.Scene;
  private mistyPass: THREE.Scene;
  private softPass: THREE.Scene;
  private lampsPass: THREE.Scene;
  private hazyPass: THREE.Scene;
  private sourcePass: THREE.Scene;
  private smears: THREE.Scene[];
  private dropGeo = quads(1500, { aDrop: 4, aHow: 4 });
  private wipeGeo = quads(8192, { aSeg: 4, aHow: 2 });
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uLamps: THREE.IUniform;
  cracks: THREE.Mesh;
  shards: THREE.Mesh;
  private shafts: THREE.Mesh;
  room: THREE.Object3D[];
  passes: THREE.Object3D[];

  /** `view`: the picture outside; `camera`: the room's. */
  constructor(kit: Kit, view: THREE.Texture, private camera: THREE.Camera) {
    const g = this.uniforms, uView = { value: view };
    this.uLamps = kit.shared.uLamps;
    g.uFilm.value = this.film.texture; g.uGlassDrops.value = this.fine.texture; g.uGlassWhose.value = this.whose.texture;
    this.dropPass = alone(mesh(this.dropGeo, mat(kit, DROP_VS, DROP_FS, { uShake: this.uShake, uLens: this.uLens }, ADD)));
    // the fine rain, and the mist's own beads
    const fine = laid(fineDrops(12000, 0.0050 / TILE, 0.046 / TILE, 2.4, 1.05, 7));
    this.whosePass = alone(mesh(fine, mat(kit, TILE_VS, WHOSE_FS)));
    this.finePass = alone(mesh(fine, mat(kit, TILE_VS, TILE_FS, { uCrooked: { value: 1 } }, ADD)));
    this.mistyPass = alone(mesh(laid(fineDrops(9000, 0.0030, 0.011, 2.2, 1.05, 11)), mat(kit, TILE_VS, TILE_FS, { uCrooked: { value: 0.8 } }, ADD)));

    const broken = fracture(), pieces = pieceGeometry(broken);
    const most = Object.assign({}, ADD, { blendEquation: THREE.MaxEquation, side: THREE.DoubleSide });
    this.cracks = mesh(crackGeometry(broken.cracks), mat(kit, CRACK_VS, CRACK_FS, { uView, uThrough: this.uThrough }, Object.assign({ depthWrite: false }, OVER)), 0);
    this.brokenPass = alone(mesh(pieces.standing, mat(kit, PIECE_VS, PIECE_FS, {}, Object.assign({ side: THREE.DoubleSide }, PLAIN))));

    this.filmPass.add(full(new THREE.ShaderMaterial({ uniforms: { uKeep: this.uKeep }, vertexShader: FULL_VS, fragmentShader: FADE_FS,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false }), 0));
    this.filmPass.add(mesh(this.wipeGeo, mat(kit, WIPE_VS, WIPE_FS, {}, most), 1));

    const glints = quads(GLINTS, {});
    glints.instanceCount = GLINTS;
    this.softPass = alone(full(mat(kit, FULL_VS, SOFT_FS, { uView, uGlass: g.uGlass }, PLAIN)), mesh(glints, mat(kit, GLINT_VS, GLINT_FS, { uView, uGlass: g.uGlass }, ADD), 1));
    this.lampsPass = alone(full(mat(kit, FULL_VS, LAMPS_FS, { uGlass: g.uGlass }, PLAIN)));
    this.hazyPass = alone(full(mat(kit, FULL_VS, HAZY_FS, { uView, uGlass: g.uGlass }, PLAIN)));
    this.sourcePass = alone(full(mat(kit, FULL_VS, GLASS + SOURCE_FS, g, PLAIN)));
    this.smears = [0.62, 0.62 / 20].map((long, i) => alone(full(mat(kit, FULL_VS, SMEAR_FS, { uFrom: { value: this.rays[i].texture }, uCentre: this.uCentre, uLong: { value: long } }, PLAIN))));

    const pane = full(mat(kit, FAR_VS, GLASS + PANE_FS, Object.assign({ uView, uBeads: { value: this.drops.texture }, uMisty: { value: this.misty.texture }, uSoft: { value: this.soft.texture }, uLampsSoft: { value: this.lamps.texture },
      uHazy: { value: this.hazy.texture }, uBroken_: { value: this.broken.texture }, uThrough: this.uThrough, uLens: this.uLens }, g), BEHIND_ALL), 3);   // (the costliest thing on the picture: after the wood, the sill and the photograph, so not where they stand; before all that is laid over it)
    this.shards = mesh(pieces.flying, mat(kit, SHARD_VS, GLASS + FIELD + SHARD_FS, Object.assign({ uView, uBroke: this.uBroke }, g), Object.assign({ depthWrite: false }, OVER)), 9);
    const shafts = this.shafts = full(mat(kit, FULL_VS, SHAFT_FS, { uShafts: { value: this.rays[2].texture }, uShaft: this.uShaft, uFind: this.uFind, uBeam: this.uBeam }, ADD), 20);
    this.room = [pane, this.cracks, this.shards, shafts];
    this.passes = [this.dropPass, this.finePass, this.whosePass, this.mistyPass, this.brokenPass, this.filmPass, this.softPass, this.lampsPass, this.hazyPass, this.sourcePass as THREE.Object3D].concat(this.smears);
  }

  resize(w: number, h: number): void {
    this.drops.setSize(w, h);
    this.broken.setSize(w, h);
    this.soft.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); this.lamps.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.hazy.setSize(Math.ceil(w / 8), Math.ceil(h / 8));
    for (const r of this.rays) r.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
  }
  /** The renderer has lost what was drawn: the tiles are laid out again. */
  again(): void { this.laidOut = false; this.fresh = true; }
  enter(): void { this.water.begin(4711); this.fresh = true; this.warm = this.old = this.gust = this.uHand.value = this.pressed = 0; this.uniforms.uGlassWet.value.set(-1, 0, 0, 0); }

  /** What the water did in this frame goes into the buffers; and what sun, rain and time do to the glass. */
  update(n: Now): void {
    const w = this.water, D = this.dropGeo.getAttribute('aDrop') as THREE.InstancedBufferAttribute, S = this.dropGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute, d = D.array as Float32Array, s = S.array as Float32Array;
    for (let i = 0; i < w.n; i++) {
      const o = i * 4;
      d[o] = w.x[i]; d[o + 1] = w.y[i]; d[o + 2] = w.r[i]; d[o + 3] = w.long[i];
      s[o] = w.seed[i]; s[o + 1] = w.v[i] > 0 ? -w.vx[i] / Math.max(w.v[i], 0.05) * w.long[i] : 0; s[o + 2] = w.shake[i];
    }
    this.dropGeo.instanceCount = Math.max(1, w.n);
    D.needsUpdate = S.needsUpdate = true;
    const G = this.wipeGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, H = this.wipeGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < w.wiped; i++) { const o = i * 6, q = w.wipes; G.setXYZW(i, q[o], q[o + 1], q[o + 2], q[o + 3]); H.setXY(i, q[o + 4], Math.exp(-q[o + 5] / MIST_BACK)); }
    if (!w.wiped) { G.setXYZW(0, 99, 99, 99, 99); H.setXY(0, 0, 0); }
    this.wipeGeo.instanceCount = Math.max(1, w.wiped);
    G.needsUpdate = H.needsUpdate = true;
    w.wiped = 0;
    this.uKeep.value = this.fresh ? 0 : Math.exp(-n.dt / MIST_BACK);
    this.fresh = false;

    // the hand comes with its warmth, and goes as the mist closes over it: from its edges, not back the way it came
    const hand = this.uHand.value;
    this.pressed = hand > 0 ? Math.max(this.pressed, hand) : 0;
    this.uniforms.uSkin.value.set(this.pressed, this.pressed > 0 ? c01(-0.42 * Math.log(hand / this.pressed)) : 0);
    // once it is there its water gathers, and now and then a drop of it runs, the first ones from the heel
    w.hand = hand > 0;
    if (hand < 0.75) this.weep = this.wept = 0;
    else if (n.f.audio.onBeat && --this.weep <= 0) { this.weep = this.wept < 1 ? 2 : 7; w.gather(HAND_LEDGES[this.wept++ % HAND_LEDGES.length]); }

    // the sun warms the glass within a dozen beats of its first ray and burns the mist away; in the storm it cools again, slowly
    const L = n.look, sun = n.story.drops > 0 && !n.finale ? c01((L.sun - 0.36) / 0.25) * c01((L.ray - 0.5) / 0.35) : 0;
    if (n.cut && sun > 0 && n.story.chapter === 'drop') { this.warm = Math.max(this.warm, 0.42); this.uniforms.uGlassWet.value.x *= 0.55; }   // the first ray strikes: at once there is a place to look through, and it grows
    this.warm = c01(this.warm + n.beats * (sun / 12 - (1 - sun) / 26 * (1 - 0.75 * n.day)));
    this.old = L.write < 0.995 ? 0 : Math.min(1, this.old + n.dt / 60);
    // (the glass the sun stands behind, seen from the middle of the room)
    this.uniforms.uGlassWarm.value.set(this.warm, 0.4, 1.7, this.old);
    // out in the storm, twice in sixteen beats, a gust sweeps the camera's own glass
    const out = this.uLens.value > 0, a = n.f.audio;
    if (out && a.onBeat && a.beatIndex % 8 === 6) this.gust = 0.35 + 0.65 * c01(L.wind);
    this.gust *= Math.exp(-n.dt / 0.9);
    w.blow = out && this.gust > 0.03 ? this.gust : 0;
    const wet = this.uniforms.uGlassWet.value, want = out ? 0.42 * c01(L.rain) * (1 - c01(1.6 * this.gust)) : L.rain > 0.02 ? 0.22 + 0.55 * c01(L.rain) : 0.05;
    wet.x = wet.x < 0 ? want : wet.x + (want - wet.x) * (1 - Math.exp(-n.dt / (want > wet.x ? (out ? 4 : 10) : out ? 0.35 : 24 - 17 * Math.max(this.warm, 0.9 * n.day))));   // (they dry off the sooner the finer the day)
    wet.y = c01((L.rain - 0.78) / 0.2);
    wet.z = (wet.z + n.dt * (0.002 + 0.022 * L.rain)) % 1;
  }
  draw(r: THREE.WebGLRenderer): void {
    this.shafts.visible = this.uShaft.value > 0.002 || this.uFind.value > 0;   // (in the storm there are none)
    const pass = function (to: THREE.WebGLRenderTarget, s: THREE.Scene, cam: THREE.Camera, clear: boolean): void {
      r.setRenderTarget(to);
      if (clear) { r.setClearColor(0x000000, 0); r.clear(); }
      r.render(s, cam);
    };
    if (!this.laidOut) { this.laidOut = true; pass(this.fine, this.finePass, this.flat, true); pass(this.whose, this.whosePass, this.flat, true); pass(this.misty, this.mistyPass, this.flat, true); }
    pass(this.film, this.filmPass, this.flat, false);
    pass(this.drops, this.dropPass, this.camera, true);
    if (this.cracks.visible) pass(this.broken, this.brokenPass, this.camera, true);
    if (this.uniforms.uGlass.value.y > 0.01) { pass(this.soft, this.softPass, this.flat, false); if (this.uLamps.value > 0.01) pass(this.lamps, this.lampsPass, this.flat, false); }
    pass(this.hazy, this.hazyPass, this.flat, false);
    if (!this.shafts.visible) return;
    pass(this.rays[0], this.sourcePass, this.flat, false);
    pass(this.rays[1], this.smears[0], this.flat, false);
    pass(this.rays[2], this.smears[1], this.flat, false);
  }
}
