// The glass and all that is on it: the rain that lands and runs (Water, water.ts, on the CPU), the mist and what wipes it away
// (the film), the word a finger writes in it (writing.ts), the cracks, the pieces; and the light that comes through it into
// the room.
//
// All water is one field: a height, and which way it falls off, added up over every drop, so that drops that touch run
// together as water does. The few hundred that live (Water) are drawn into it each frame; the thousands of fine ones come
// from a tile drawn once, where each has a number of its own that says when it is there. The mist's own beads are a second
// tile, much smaller. Where the field is high enough stands water, and there the world behind is bent as a drop bends it.
//
// Passes of its own: the two tiles (once), the film (a sheet that remembers where it was wiped until it has misted over
// again), the drops, the cracks, the view out of focus and the view as the mist spreads it, the light behind each place of
// the glass and that light smeared away from the sun (the shafts).

import * as THREE from 'three';
import { ADD, alone, BAR, BLOW, c01, FULL_VS, full, hash, Kit, lerp, mat, mesh, Now, OVER, Part, PLAIN, POST, quads, SHEET, target, TAU, WIN } from './contract';
import { fineDrops, Water } from './water';
import { letterStep, MORE, strokeTexture } from './writing';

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
// The cracks: red is how much of a crack is here, green how bright its broken edge is there, alpha the broken face itself, seen
// slantwise through the glass beside it; blue is which piece of glass this will be. Each grows from the blow outwards as its
// turn comes.
const CRACK_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow;   // its turn (0 to 1), its half width
varying vec3 vK;
void main() {
  float grown = clamp((uAloft.z - aHow.x) / 0.035, 0.0, 1.0);
  vec2 a = aSeg.xy, b = mix(aSeg.xy, aSeg.zw, grown), u = normalize(aSeg.zw - aSeg.xy), n = vec2(-u.y, u.x);
  float per = projectionMatrix[1][1] * 0.5 * uRes.y / max(uEye.z, 0.3), w = max(aHow.y, 0.9 / per) * step(0.001, grown);   // never thinner than a pixel
  float side = step(0.5, fract(aHow.x * 57.0)) * 2.0 - 1.0, y = position.y > 0.0 ? 5.0 : -1.0;
  vec2 g = mix(a, b, position.x * 0.5 + 0.5) + n * side * y * w;
  vK = vec3(y, (position.x * 0.5 + 0.5) * grown * length(aSeg.zw - aSeg.xy) * 7.0 + aHow.x * 90.0, u.x * 0.5 + 0.5);
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 0.0, 1.0);
}`;
const CRACK_FS = /* glsl */ `
varying vec3 vK;
void main() {
  float k = 0.25 + 1.1 * vnoise(vec2(vK.y, 3.0)), here = k * smoothstep(k, 0.0, abs(vK.x));   // thick here, a hair there
  float wide = 1.2 + 3.6 * vnoise(vec2(vK.y * 0.8, 7.0)), face = smoothstep(wide, 0.0, vK.x) * step(0.0, vK.x) * (0.25 + 0.75 * vnoise(vec2(vK.y * 5.0 + vK.x * 1.4, 11.0)));
  gl_FragColor = vec4(here, here * (0.25 + 0.75 * vnoise(vec2(vK.y * 0.6, vK.z * 9.0))), 0.0, face);
}`;
const PIECE_VS = /* glsl */ `
attribute vec3 aMid;
varying float vR;
void main() { vR = aMid.z - 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const PIECE_FS = 'varying float vR; void main() { gl_FragColor = vec4(0.0, 0.0, 0.1 + 0.9 * vR, 0.0); }';

// The film: 1 where the mist has just been wiped away. A drop's way is a capsule; the whole sheet mists over again.
const WIPE_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow; // half width, how clear
varying vec4 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = length(b - a) > 1e-5 ? normalize(b - a) : vec2(0.0, -1.0), n = vec2(-u.y, u.x);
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
uniform sampler2D uFilm, uStroke, uGlassDrops, uGlassWhose;   // (whose: the number of the drop at each place of the tile)
uniform vec4 uGlassWet;    // how many of the fine drops stand on the glass (0..1), the sheet of water that runs down in the hardest rain, how the fine ones come and go
uniform vec4 uGlass;  // mist, out of focus, casements open, a breath on it (a voice)
uniform vec4 uWord;   // how much is written, how clear, how much it blazes, its swell
uniform vec4 uGlassWarm;   // how warm the sun has made the glass (0..1), where it shines on it first (x, y), how old the word is (0..1)
/** What the finger did here (writing.ts): the distance to its strokes' edge (glass units), when it came by, its lines, how far across. */
vec4 strokeAt(vec2 g) {
  vec2 p = (g - WORD.xy) / WORD.z;
  if (abs(p.x) > 1.06 || abs(p.y) > 0.266) return vec4(1.0, 1.0, 0.0, 1.0);
  return texture2D(uStroke, vec2(p.x * ${(600 / (1200 + 2 * MORE[0])).toFixed(5)} + 0.5, p.y * ${(600 / (300 + 2 * MORE[1])).toFixed(5)} + 0.5)) * vec4(WORD.z / 600.0, 1.0, 1.0, 1.0);
}
/** How much of it is written here, by when the finger comes past. */
float writtenAt(float when) { return smoothstep(0.0, 0.006, uWord.x - when); }
/** The letters by turns, with the lamps: what the last stabs of the synth have lit of this one. */
float letterLit(vec2 g) {
  float x = (g.x - WORD.x) / WORD.z, k = ${letterStep()};
  k = mod(k, 3.0);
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
/** How misted it is here, 0 clear glass to 1 white: in patches, thicker low down, along the cold wood and most of all in its corners; wiped by the drops; burnt away by the sun. */
float mistAt(vec2 g) {
  float c = wipedAt(g), side = step(POST, abs(g.x));
  vec2 wood = max(vec2(min(abs(abs(g.x) - POST), WIN.y - abs(g.x)), min(abs(g.y - BAR), g.y - WIN.z)), 0.0), by = exp(-wood * 1.25);
  float cold = by.x + by.y - 0.55 * by.x * by.y, low = smoothstep(2.8, -4.2, g.y);
  float lies = 0.50 * vnoise(g * 0.62 + 3.0) + 0.30 * vnoise(vec2(g.x * 1.9 + 0.6 * g.y, 1.5 * g.y - 0.5 * g.x) + 11.0) + 0.20 * vnoise(g * vec2(8.3, 1.1) + 29.0);   // (the last: where water ran long ago)
  float round_ = 0.13 * exp(-pow(length((g - WORD.xy) / vec2(3.7, 1.55)), 4.0)) + 0.34 * smoothstep(0.145, 0.0, strokeAt(g).x);   // a breath of it stays round the word, most of it close to the strokes
  float m = uGlass.x * (0.22 + 0.86 * lies + 0.18 * low + 0.42 * cold) + uGlass.w * exp(-dot(g - WORD.xy, g - WORD.xy) * 0.08);
  // from where the sun shines through outwards, in patches, the edges last
  float gone = smoothstep(0.0, 0.40, uGlassWarm.x * 1.70 - 0.085 * length(g - uGlassWarm.yz) - 0.55 * lies - 0.35 * cold);
  m *= 1.0 - 0.96 * gone;
  m = max(m, round_ * (0.75 + 0.5 * lies) * smoothstep(0.0, 0.15, uGlass.x));
  return (1.0 - exp(-3.2 * pow(max(m, 0.0), 1.5))) * (1.0 - 0.88 * c) * (1.0 - side * uGlass.z);
}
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
const SOFT_FS = /* glsl */ `
uniform sampler2D uView;
uniform vec4 uGlass;
varying vec2 vUv;
void main() {
  float r = 0.030 * uGlass.y, asp = uRes.x / uRes.y, lod = log2(max(r * uRes.y * 0.30, 1.0));
  vec3 s = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    float k = float(i) + 0.5, a = k * 2.39996;
    s += min(textureLod(uView, vUv + vec2(cos(a) / asp, sin(a)) * sqrt(k / 32.0) * r, lod).rgb, 6.0);
  }
  gl_FragColor = vec4(s / 32.0, 1.0);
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
  return vec2(h - RUNS(p + e.xy), h - RUNS(p + e.yx)) / e.x * 0.0038 * much;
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
  vec4 st = strokeAt(g);
  st.x += 0.007 * (vnoise(g * 55.0) - 0.5);                                              // (its edge is made of beads)
  float c = wipedAt(uLens > 0.0 ? (scr * 2.0 - 1.0) * vec2(asp, 1.0) * 3.9 / vec2(1.0, 0.92) : g), written = writtenAt(st.y) * step(uLens, 0.0), m = uLens > 0.0 ? 0.0 : mistAt(g);
  float crept = uGlassWarm.w * 0.020 * vnoise(g * 9.0) * (1.0 - 0.6 * uGlassWarm.x);           // the older the word, the further the mist has crept in
  float stroke = smoothstep(0.007, -0.007, st.x + crept) * written, word = stroke * uWord.y;

  // ---- The water: the living drops, the fine ones, and what the finger has pushed aside
  vec4 live = texture2D(uBeads, scr), fine = texture2D(uGlassDrops, g / GLASS_TILE);
  float own = texture2D(uGlassWhose, g / GLASS_TILE).r, age = fract(own + uGlassWet.z);
  float misty = smoothstep(0.02, 0.35, uGlass.x) * written * uWord.y * (1.0 - 0.75 * uGlassWarm.x);
  // the finger pushes the water aside: it stands along the stroke in a bank of drops, the most of it below, the wettest where it has just been
  vec2 lie = vec2(dFdx(st.x), dFdy(st.x));
  float below = max(-lie.y / max(length(lie), 1e-6), 0.0), just = exp(-max(uWord.x - st.y, 0.0) * 22.0);
  float ridge = smoothstep(-0.006, 0.008, st.x) * smoothstep(0.062, 0.030, st.x) * misty;
  float many = standAt(g) * (1.0 - 0.9 * c) * (1.0 - 0.65 * word) * (1.0 - 0.6 * uGlassWet.y) + 0.45 * ridge + 0.35 * just * stroke;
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
    vec4 broken = uAloft.z > 0.0 ? texture2D(uBroken_, scr) : vec4(0.0);
    vec2 at = scr;
    if (uGlassWet.y > 0.0) at += sheetAt(g, uGlassWet.y);
    if (broken.b > 0.05) at += (vec2(fract(broken.b * 17.0), fract(broken.b * 41.0)) - 0.5) * 0.026 * smoothstep(0.0, 0.25, uAloft.z * 1.15 - 0.075 * length(g - BLOW));   // each piece sits a little askew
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
    float left_ = 0.04 + 0.50 * sq(st.z) * (0.25 + 0.75 * smoothstep(-0.09, 0.0, st.x));
    m *= mix(1.0, left_, word);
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
    float rubbed = 0.80 + 0.42 * st.z;                   // thinner and thicker in lines, as a fingertip leaves it
    float blaze = uWord.z + 1.1 * letterLit(g);
    vec3 bright = (clear_ * (mix(1.25, 1.08, uSky.x) + 0.8 * blaze) + uGlow * blaze * (0.12 + 0.80 * lum(clear_)) * uWord.w) * rubbed;
    col = mix(col, mix(bright, fog, 0.8 * left_), word);

    // and round it the water stands up in a low wall: bright on its under side, dark on the upper one, as a drop is
    float s_ = clamp((st.x - 0.010) / 0.010, -3.0, 3.0), wall = exp(-s_ * s_) * misty * (0.35 + 0.9 * vnoise(g * 7.0 + 20.0));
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

    // ---- The cracks: a bright broken edge, and beside it the view a little out of place
    float hurt = length(g - BLOW), crushed = uAloft.z > 0.0 ? smoothstep(0.26, 0.04, hurt + 0.20 * vnoise(vec2(atan(g.y - BLOW.y, g.x - BLOW.x + 1e-5) * 5.0, 2.0))) * smoothstep(0.0, 0.05, uAloft.z) : 0.0;
    if (broken.a > 0.01) {
      vec3 face = textureLod(uView, fold(at + vec2(0.11, -0.07) * (fract(broken.b * 29.0) - 0.5)), 2.5).rgb;
      col = mix(col, face * (0.55 + 1.3 * fract(broken.b * 13.0)) + uHaze * 0.10 + uBolt.z * 0.25, broken.a * 0.60 * paneAt(g));
    }
    if (crushed > 0.01) {                                // where it was struck the glass is powder
      float bit = hash21(floor(g * 95.0 + 2.5 * vnoise(g * 60.0)));
      col = mix(col, textureLod(uView, fold(scr + vec2(bit - 0.5, fract(bit * 7.0) - 0.5) * 0.4), 2.0).rgb * 0.8 + (uHaze * 0.9 + uBolt.z * 0.7) * bit * bit, crushed * (0.35 + 0.65 * step(0.3, bit)));
    }
    if (broken.r > 0.01) {
      float side = texture2D(uBroken_, scr + vec2(2.0, 1.0) * px).r - texture2D(uBroken_, scr - vec2(2.0, 1.0) * px).r, s = broken.g / broken.r;
      vec3 bits = textureLod(uView, clamp(scr + vec2(0.05, 0.09) * (s - 0.5) + side * 0.06, 0.01, 0.99), 1.0).rgb;
      bits = bits * (0.7 + 1.1 * s) + (uHaze * 0.60 + uGlow * 0.10 + uBolt.z * 1.2 + uSunC * uSunAt.z * 0.8) * (0.12 + 1.5 * s * s) * (0.75 + 0.5 * side);
      col = mix(col, bits, smoothstep(0.05, 0.6, broken.r) * paneAt(g));
    }
    col = mix(open, col, uThrough * mix(1.0 - paneAt(g), 1.0, uAloft.w));
  }
  gl_FragColor = vec4(veiled(col, scr), 1.0);
}`;
// The window in pieces: each turns away from the blow, into the room and past us, with the bit of mist and word it had
const SHARD_VS = /* glsl */ `
attribute vec3 aMid;   // the piece's middle on the glass, and a number of its own
attribute vec3 aCorner; // how far from each of its sides
uniform float uBroke;  // seconds since
varying vec2 vG; varying vec3 vC, vN, vEye; varying float vR;
void main() {
  float r = aMid.z, far = length(aMid.xy - BLOW), near = exp(-far * 0.30);
  vec2 away = (aMid.xy - BLOW) / max(far, 0.05);
  float s = 1.9 * (1.0 - exp(-uBroke * 0.9));          // it bursts, then hangs
  vec3 mid = vec3(aMid.xy, 0.0) + vec3(away * (0.6 + 2.6 * fract(r * 7.3)) * (0.35 + near), (0.5 + 3.0 * near) * (0.25 + fract(r * 3.1))) * s;
  mid.y -= 0.35 * uBroke * uBroke;
  vec3 axis = normalize(vec3(fract(r * 11.3) - 0.5, fract(r * 5.7) - 0.5, 0.6 * fract(r * 2.3) + 0.05));
  float a = (1.0 + 5.0 * fract(r * 13.7)) * s, c = cos(a), n = sin(a);
  vec3 v = vec3(position.xy - aMid.xy, 0.0), z = vec3(0.0, 0.0, 1.0);
  v = v * c + cross(axis, v) * n + axis * dot(axis, v) * (1.0 - c);
  vN = z * c + cross(axis, z) * n + axis * axis.z * (1.0 - c);
  vG = position.xy; vC = aCorner; vR = r;
  vEye = uEye - (mid + v);
  gl_Position = projectionMatrix * viewMatrix * vec4(mid + v, 1.0);
}`;
const SHARD_FS = FIELD + /* glsl */ `
uniform sampler2D uView;
uniform float uBroke;
varying vec2 vG; varying vec3 vC, vN, vEye; varying float vR;
vec2 fold(vec2 p) { return clamp(1.0 - abs(1.0 - mod(p, 2.0)), 0.002, 0.998); }
void main() {
  if (paneAt(vG) < 0.5) discard;
  vec2 scr = gl_FragCoord.xy / uRes;
  vec3 n = unit(vN), v = normalize(vEye);
  if (dot(n, v) < 0.0) n = -n;
  // the water it carries, and glass that is never quite flat
  vec4 f = texture2D(uGlassDrops, vG / GLASS_TILE);
  float has = step(fract(texture2D(uGlassWhose, vG / GLASS_TILE).r * 3.7), 0.45), drop_ = smoothstep(EDGE * 0.7, EDGE * 1.3, f.x) * has;
  vec2 q = f.yz / (4.0 * RIM * sqrt(max(f.x, 1e-4)));
  vec3 m = unit(n + vec3(vnoise(vG * 2.3) - 0.5, vnoise(vG * 2.3 + 9.0) - 0.5, 0.0) * 0.16 + vec3(q, 0.0) * drop_ * 0.8);
  // its broken edge is thick: a band as wide as we see it slantwise, white and green
  float in_ = min(vC.x, min(vC.y, vC.z)), slant = 0.012 + 0.05 * (1.0 - abs(dot(n, v))), band = smoothstep(slant * 1.15, slant * 0.85, in_), line = smoothstep(0.010, 0.0, abs(in_ - slant));
  float w = wordMask(vG), nv = min(abs(dot(m, v)), 1.0), mirror = 0.05 + 0.95 * sq(sq(1.0 - nv));
  vec2 off = (m.xy - v.xy * nv) * 0.34;
  vec3 behind = textureLod(uView, fold(scr - off), 1.0 + 1.5 * drop_).rgb, up = reflect(-v, m);
  vec3 seen = textureLod(uView, fold(vec2(0.5) + up.xy * 0.45), 3.0).rgb;                       // the sky it mirrors
  float glint = pow(max(dot(up, unit(vec3(0.25, 0.75, 0.6))), 0.0), 60.0);
  vec3 light = mix(uGlow, vec3(1.0), 0.5) * (0.45 + uBolt.z * 0.9);
  vec3 col = mix(behind * vec3(0.86, 0.94, 0.91), seen * 1.3 + uHaze * 0.1, mirror) + light * (0.9 * glint + 0.35 * line) + uGlow * w * (0.30 + 0.5 * uBolt.z);
  col = mix(col, (behind.brg * 0.4 + seen * 0.7 + uHaze * 0.35) * vec3(0.72, 1.0, 0.90) * (0.45 + 1.1 * vnoise(vec2(dot(vG, vec2(9.0, 7.0)), vR * 50.0))), band * 0.9);
  float a = smoothstep(3.6, 2.2, uBroke) * mix(0.93, 1.0, max(band, w));
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
// The shafts, laid over the room
const SHAFT_FS = /* glsl */ `
uniform sampler2D uShafts;
uniform float uShaft, uFind;
uniform vec4 uBeam;    // the one ray: from (the sun), to (the picture), on the screen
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
  vec3 d = ray(scr);
  if (uFind > 0.0) {
    vec2 asp = vec2(uRes.x / uRes.y, 1.0), a = uBeam.xy * asp, u = uBeam.zw * asp - a, p = scr * asp - a;
    float l = max(length(u), 1e-3), x = dot(p, u) / (l * l), off = (p.x * u.y - p.y * u.x) / l, wide = mix(0.014, 0.115, clamp(x, 0.0, 1.2)), side = off / wide;
    // no hard edge anywhere, strands in it where a leaf or a drop stands before the sun, and thicker and thinner air
    float strands = 0.55 + 0.9 * vnoise(vec2(side * 2.1 + 5.0, uAir.z * 0.11)) * (0.6 + 0.8 * vnoise(vec2(side * 5.3, 3.0 + uAir.z * 0.17)));
    float air = 0.45 + 1.1 * fbm(vec2(side * 0.8 + uAir.z * 0.05, x * l * 5.0 - uAir.z * 0.035));
    // it comes into the room, over the sill and down to the picture, and lets go only where it lies on it: the print stays clear
    s += uFind * 1.45 * exp(-side * side * 1.7) * strands * air * smoothstep(0.0, 0.10, x) * smoothstep(1.03, 0.74, x);
  }
  // and the dust itself: specks that drift through the light, seen only in it
  s *= dust;
  if (s * uShaft > 0.004) s += min(s, 0.8) * (8.0 * motes(d, 3.2, 5.0) + 5.5 * motes(d, 5.5, 23.0));
  gl_FragColor = vec4(mix(uSunC, uGlow, 0.35) * s * uShaft * (1.0 - uVeil.x) * (1.0 - uVeil.y), 1.0);
}`;
/**
 * How the window breaks: rings and spokes round the blow, crooked. `cracks`: x0, y0, x1, y1, its turn (0 to 1), its half
 * width; `shards`: three corners each. The shards' sides are the cracks.
 */
export function fracture(): { cracks: number[][]; shards: number[][][] } {
  let k = 77;
  const rnd = function (): number { k = (k * 16807) % 2147483647; return k / 2147483647; };
  const R = [0, 0.30, 0.72, 1.3, 2.1, 3.1, 4.5, 6.3, 9, 12.5], N = 19, at: number[][][] = [];
  const spoke = Array.from({ length: N }, function (_, j) { return (j + 0.7 * (rnd() - 0.5)) / N * TAU; });
  R.forEach(function (r, i) { at.push(spoke.map(function (a) { const t = a + 0.16 * (rnd() - 0.5), q = r * (1 + 0.30 * (rnd() - 0.5)); return i ? [BLOW[0] + Math.cos(t) * q, BLOW[1] + Math.sin(t) * q] : BLOW; })); });
  const cracks: number[][] = [], shards: number[][][] = [], last = R.length - 1;
  for (let i = 0; i < last; i++) for (let j = 0; j < N; j++) {
    const a = at[i][j], b = at[i + 1][j], c = at[i + 1][(j + 1) % N], d = at[i][(j + 1) % N], first = j === 3 || j === 11;
    cracks.push([a[0], a[1], b[0], b[1], first ? 0.012 * i : 0.14 + 0.52 * i / last + 0.26 * rnd(), first ? 0.016 : 0.010]);
    if (i > 0) cracks.push([a[0], a[1], d[0], d[1], 0.26 + 0.55 * i / last + 0.13 * rnd(), 0.009]);
    if (i === 0) shards.push([a, b, c]); else if (rnd() < 0.5) shards.push([a, b, c], [a, c, d]); else shards.push([a, b, d], [b, c, d]);
  }
  const inside = function (t: number[][]): boolean { return t.some(function (q) { return q[0] > WIN[0] && q[0] < WIN[1] && q[1] > WIN[2] && q[1] < WIN[3]; }); };
  return { cracks, shards: shards.filter(inside) };
}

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
  uniforms: GlassUniforms = { uFilm: { value: null as THREE.Texture | null }, uStroke: { value: strokeTexture() as THREE.Texture }, uGlass: { value: new THREE.Vector4() }, uWord: { value: new THREE.Vector4() }, uGlassWarm: { value: new THREE.Vector4(0, 0.4, 1.7, 0) },
    uGlassDrops: { value: null as THREE.Texture | null }, uGlassWhose: { value: null as THREE.Texture | null }, uGlassWet: { value: new THREE.Vector4() } };
  /** Where the sun is on the screen; the one ray (from the sun to the picture on the sill, on the screen) and how much of it is there. */
  uCentre = { value: new THREE.Vector2(0.5, 0.6) };
  uBeam = { value: new THREE.Vector4() };
  uFind = { value: 0 };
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
  private broken = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: false });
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
  cracks: THREE.Mesh;
  shards: THREE.Mesh;
  room: THREE.Object3D[];
  passes: THREE.Object3D[];

  /** `view`: the picture outside; `camera`: the room's. */
  constructor(kit: Kit, view: THREE.Texture, private camera: THREE.Camera) {
    const g = this.uniforms, uView = { value: view };
    g.uFilm.value = this.film.texture; g.uGlassDrops.value = this.fine.texture; g.uGlassWhose.value = this.whose.texture;
    this.dropPass = alone(mesh(this.dropGeo, mat(kit, DROP_VS, DROP_FS, { uShake: this.uShake, uLens: this.uLens }, ADD)));
    // the fine rain, and the mist's own beads
    const fine = laid(fineDrops(12000, 0.0050 / TILE, 0.046 / TILE, 2.4, 1.05, 7));
    this.whosePass = alone(mesh(fine, mat(kit, TILE_VS, WHOSE_FS)));
    this.finePass = alone(mesh(fine, mat(kit, TILE_VS, TILE_FS, { uCrooked: { value: 1 } }, ADD)));
    this.mistyPass = alone(mesh(laid(fineDrops(9000, 0.0030, 0.011, 2.2, 1.05, 11)), mat(kit, TILE_VS, TILE_FS, { uCrooked: { value: 0.8 } }, ADD)));

    const parts = fracture(), lines = quads(parts.cracks.length, { aSeg: 4, aHow: 2 });
    parts.cracks.forEach(function (c, i) { (lines.getAttribute('aSeg') as THREE.InstancedBufferAttribute).setXYZW(i, c[0], c[1], c[2], c[3]); (lines.getAttribute('aHow') as THREE.InstancedBufferAttribute).setXY(i, c[4], c[5]); });
    lines.instanceCount = parts.cracks.length;
    const pg = new THREE.BufferGeometry(), at: number[] = [], mid: number[] = [], corner: number[] = [];
    parts.shards.forEach(function (t, i) {
      const x = (t[0][0] + t[1][0] + t[2][0]) / 3, y = (t[0][1] + t[1][1] + t[2][1]) / 3;
      t.forEach(function (q, k) { at.push(q[0], q[1], 0); mid.push(x, y, 1 + hash(i * 1.7)); const a = t[(k + 1) % 3], b = t[(k + 2) % 3], tall = Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]); corner.push(k === 0 ? tall : 0, k === 1 ? tall : 0, k === 2 ? tall : 0); });
    });
    pg.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    pg.setAttribute('aMid', new THREE.Float32BufferAttribute(mid, 3));
    pg.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 3));
    const most = Object.assign({}, ADD, { blendEquation: THREE.MaxEquation, side: THREE.DoubleSide });
    this.cracks = mesh(lines, mat(kit, CRACK_VS, CRACK_FS, {}, most), 1);
    this.brokenPass = alone(mesh(pg, mat(kit, PIECE_VS, PIECE_FS, {}, most), 0), this.cracks);

    this.filmPass.add(full(new THREE.ShaderMaterial({ uniforms: { uKeep: this.uKeep }, vertexShader: FULL_VS, fragmentShader: FADE_FS,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false }), 0));
    this.filmPass.add(mesh(this.wipeGeo, mat(kit, WIPE_VS, WIPE_FS, {}, most), 1));

    this.softPass = alone(full(mat(kit, FULL_VS, SOFT_FS, { uView, uGlass: g.uGlass }, PLAIN)));
    this.lampsPass = alone(full(mat(kit, FULL_VS, LAMPS_FS, { uGlass: g.uGlass }, PLAIN)));
    this.hazyPass = alone(full(mat(kit, FULL_VS, HAZY_FS, { uView, uGlass: g.uGlass }, PLAIN)));
    this.sourcePass = alone(full(mat(kit, FULL_VS, GLASS + SOURCE_FS, g, PLAIN)));
    this.smears = [0.62, 0.62 / 20].map((long, i) => alone(full(mat(kit, FULL_VS, SMEAR_FS, { uFrom: { value: this.rays[i].texture }, uCentre: this.uCentre, uLong: { value: long } }, PLAIN))));

    const pane = full(mat(kit, FULL_VS, GLASS + PANE_FS, Object.assign({ uView, uBeads: { value: this.drops.texture }, uMisty: { value: this.misty.texture }, uSoft: { value: this.soft.texture }, uLampsSoft: { value: this.lamps.texture },
      uHazy: { value: this.hazy.texture }, uBroken_: { value: this.broken.texture }, uThrough: this.uThrough, uLens: this.uLens }, g), PLAIN), -10);
    this.shards = mesh(pg, mat(kit, SHARD_VS, GLASS + SHARD_FS, Object.assign({ uView, uBroke: this.uBroke }, g), Object.assign({ depthWrite: false }, OVER)), 9);
    const shafts = full(mat(kit, FULL_VS, SHAFT_FS, { uShafts: { value: this.rays[2].texture }, uShaft: this.uShaft, uFind: this.uFind, uBeam: this.uBeam }, ADD), 20);
    this.room = [pane, this.shards, shafts];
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
  enter(): void { this.water.begin(4711); this.fresh = true; this.warm = this.old = this.gust = 0; this.uniforms.uGlassWet.value.set(-1, 0, 0, 0); }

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

    // the sun warms the glass within half a dozen beats of its first ray and burns the mist away; in the storm it cools again, slowly
    const L = n.look, sun = n.story.drops > 0 && !n.finale ? c01((L.sun - 0.36) / 0.25) : 0;
    if (n.cut && sun > 0 && n.story.chapter === 'drop') { this.warm = Math.max(this.warm, 0.42); this.uniforms.uGlassWet.value.x *= 0.55; }   // the first ray strikes: at once there is a place to look through, and it grows
    this.warm = c01(this.warm + n.beats * (sun / 6 - (1 - sun) / 26 * (1 - 0.75 * n.day)));
    this.old = L.write < 0.995 ? 0 : Math.min(1, this.old + n.dt / 60);
    // (the glass the sun stands behind, seen from the middle of the room)
    this.uniforms.uGlassWarm.value.set(this.warm, 0.4, 1.7, this.old);
    // out in the storm, twice in sixteen beats, a gust sweeps the camera's own glass
    const out = this.uLens.value > 0, a = n.f.audio;
    if (out && a.onBeat && a.beatIndex % 8 === 6) this.gust = 0.35 + 0.65 * c01(L.wind);
    this.gust *= Math.exp(-n.dt / 0.9);
    w.blow = out && this.gust > 0.03 ? this.gust : 0;
    const wet = this.uniforms.uGlassWet.value, want = out ? 0.42 * c01(L.rain) * (1 - c01(1.6 * this.gust)) : L.rain > 0.02 ? 0.22 + 0.55 * c01(L.rain) : 0.05;
    wet.x = wet.x < 0 ? want : wet.x + (want - wet.x) * (1 - Math.exp(-n.dt / (want > wet.x ? (out ? 4 : 10) : out ? 0.35 : 24 - 17 * this.warm)));
    wet.y = c01((L.rain - 0.78) / 0.2);
    wet.z = (wet.z + n.dt * (0.002 + 0.022 * L.rain)) % 1;
  }
  draw(r: THREE.WebGLRenderer): void {
    const pass = function (to: THREE.WebGLRenderTarget, s: THREE.Scene, cam: THREE.Camera, clear: boolean): void {
      r.setRenderTarget(to);
      if (clear) { r.setClearColor(0x000000, 0); r.clear(); }
      r.render(s, cam);
    };
    if (!this.laidOut) { this.laidOut = true; pass(this.fine, this.finePass, this.flat, true); pass(this.whose, this.whosePass, this.flat, true); pass(this.misty, this.mistyPass, this.flat, true); }
    pass(this.film, this.filmPass, this.flat, false);
    pass(this.drops, this.dropPass, this.camera, true);
    if (this.cracks.visible) pass(this.broken, this.brokenPass, this.camera, true);
    if (this.uniforms.uGlass.value.y > 0.01) { pass(this.soft, this.softPass, this.flat, false); pass(this.lamps, this.lampsPass, this.flat, false); }
    pass(this.hazy, this.hazyPass, this.flat, false);
    pass(this.rays[0], this.sourcePass, this.flat, false);
    pass(this.rays[1], this.smears[0], this.flat, false);
    pass(this.rays[2], this.smears[1], this.flat, false);
  }
}
