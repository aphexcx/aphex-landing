// Letters: the Aphex logo as fourteen heavy chrome pieces (every bar of every
// letter is a piece of its own), flying with the camera through a hall of giant
// A-gates over a wet black mirror floor, under stage beams.
//
// The choreography runs on the 16-beat phrase: two bars locked into the word
// with a chase on the kick, the break apart on bar 3, a flourish on bar 4, and
// the slam back together that lands on the one (sparks, a shockwave on the
// floor, every edge flaring). A hologram of the word stays lit behind the
// pieces while they fly, so the logo reads at every moment. Frame.variant
// (every phrase) changes the camera, the break pattern and the colour routing.

import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { AudioFrame } from '../audio';
import { Frame, Kind, Moves, U } from '../scene';
import { letterGeometries, LETTER_CENTERS, logoPoints } from '../logo';
import { Base, mod, persp } from './kit';

const DEPTH = 0.9;          // letter thickness (the letters are 2 units tall)
const BEVEL = 0.07;
const FLOOR_Y = -1.75;
const GATE_N = 5;
const GATE_GAP = 32;        // world units between gates
const SPEED = 2;            // world units per beat of travel: 4096 * 2 is a multiple of 32, 64 and 4, so the wrap is seamless
const GATE_PX = 0.186;      // world units per SVG pixel for the gates (the A's notch is then 18 units wide)
const SPARKS = 1200;
const SLOTS = 4;            // spark bursts alive at once
const DUST = 1800;
const DUST_LEN = 64;
/**
 * The floor's travelling coordinate wraps at FLOOR_WRAP world units. Everything it feeds must repeat with a period
 * that divides the wrap, or the floor jumps at the wrap: the grid lines (cells of 1 and 4 units) and the noise
 * layers below (scale = noise cells per world unit; each octave doubles it).
 */
export const FLOOR_WRAP = 64;
export const FLOOR_GRID = [1, 4];
export const FLOOR_NOISE = [
  { name: 'puddles', scale: 0.125, octaves: 4, tiled: true },
  { name: 'asphalt grain', scale: 14, octaves: 1, tiled: true },
  { name: 'ripples', scale: 1.25, octaves: 1, tiled: true },
];
/** Noise cells per wrap for a floor noise layer (a whole number: the layer repeats across the wrap). */
function cellsPerWrap(i: number): string { return (FLOOR_WRAP * FLOOR_NOISE[i].scale).toFixed(1); }
const LOCKED = 0.15;       // under this the pieces count as home
const SDF_K = 2 * 32 * (10 / 512); // SDF texel value -> world units (logo 10 wide, 512 texels, +-32 px range)
const FY = '(' + FLOOR_Y.toFixed(2) + ')'; // the floor's height, for the shaders

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function smooth(e0: number, e1: number, x: number): number { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
function outBack(x: number): number { const c = 1.9; const t = x - 1; return 1 + (c + 1) * t * t * t + c * t * t; }
function inCubic(x: number): number { return x * x * x; }
function inOut(x: number): number { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }

/** Small deterministic PRNG so the scene never touches Math.random per frame. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A silent audio frame, for an update() that arrives before any audio. */
const SILENT: AudioFrame = {
  time: 0, dt: 0, bpm: 0, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
  bass: 0, mid: 0, high: 0, level: 0, intensity: 0, dropFlash: 0, micState: 'off', hasSignal: false, locked: false,
  confidence: 0, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false,
  onBreakdown: false,
};

const SQ = 'float sq(float x) { return x * x; }\n';

const NOISE = /* glsl */ `
float lh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(lh(i), lh(i + vec2(1.0, 0.0)), u.x), mix(lh(i + vec2(0.0, 1.0)), lh(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// ---------------------------------------------------------------------------
// Shaders

/** Wet black mirror floor: streaky reflection, puddles, a scrolling grid, glow under the pieces, the shockwave. */
const FLOOR_VS = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vUv;
varying vec3 vWP;
void main() {
  vUv = textureMatrix * vec4(position, 1.0);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FLOOR_FS = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform float uScroll, uInt, uTime;
uniform vec3 uGrid, uGlow, uShockCol, uFogCol;
uniform vec3 uPieces[14];
uniform vec2 uShock, uRing;
uniform float uFogDen;
varying vec4 vUv;
varying vec3 vWP;
${SQ}
${NOISE}
// Value noise whose lattice repeats every per cells along y: the floor's scroll wraps at FLOOR_WRAP world units,
// so every layer it feeds is given a whole number of cells per wrap (FLOOR_NOISE) and never jumps at the wrap.
float vnoiseT(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float y0 = mod(i.y, per), y1 = mod(i.y + 1.0, per);
  return mix(mix(lh(vec2(i.x, y0)), lh(vec2(i.x + 1.0, y0)), u.x), mix(lh(vec2(i.x, y1)), lh(vec2(i.x + 1.0, y1)), u.x), u.y);
}
float fbmT(vec2 p, float per) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoiseT(p, per); p = p * 2.0 + vec2(17.1, 0.0); per *= 2.0; a *= 0.5; }
  return s;
}
float gridLine(vec2 p, float cell, float w) {
  vec2 g = abs(fract(p / cell - 0.5) - 0.5) * cell;
  vec2 fw = fwidth(p);
  vec2 l = 1.0 - smoothstep(vec2(w), vec2(w) + fw * 1.5 + 1e-5, g);
  // fade lines out where they would alias into moire
  l *= 1.0 - smoothstep(0.15 * cell, 0.5 * cell, fw);
  return max(l.x, l.y);
}
void main() {
  vec3 V = cameraPosition - vWP;
  float dist = max(length(V), 1e-4);
  V /= dist;
  vec2 fp = vWP.xz;
  vec2 sp = vec2(fp.x, fp.y - uScroll);          // floor coordinates that travel with the world
  // Puddles: some of the floor is a clean mirror, some is wet asphalt
  float pud = smoothstep(0.38, 0.62, fbmT(sp * ${FLOOR_NOISE[0].scale.toFixed(4)} + 3.7, ${cellsPerWrap(0)}));
  float grain = vnoiseT(sp * ${FLOOR_NOISE[1].scale.toFixed(4)}, ${cellsPerWrap(1)});
  // Ripples bend the reflection a little
  vec2 rip = vec2(vnoiseT(sp * ${FLOOR_NOISE[2].scale.toFixed(4)} + uTime * 0.15, ${cellsPerWrap(2)}),
                  vnoiseT(sp * ${FLOOR_NOISE[2].scale.toFixed(4)} + 7.1 - uTime * 0.12, ${cellsPerWrap(2)})) - 0.5;
  vec4 uv = vUv;
  uv.xy += rip * (0.012 - 0.008 * pud) * uv.w;
  // Streaky wet reflection: a vertical blur in screen space, wider on the asphalt than in the puddles
  float bl = mix(0.022, 0.006, pud) * uv.w;
  vec3 refl = texture2DProj(tDiffuse, uv).rgb * 0.24;
  refl += texture2DProj(tDiffuse, uv + vec4(0.0, bl * 0.35, 0.0, 0.0)).rgb * 0.19;
  refl += texture2DProj(tDiffuse, uv - vec4(0.0, bl * 0.35, 0.0, 0.0)).rgb * 0.19;
  refl += texture2DProj(tDiffuse, uv + vec4(bl * 0.06, bl, 0.0, 0.0)).rgb * 0.13;
  refl += texture2DProj(tDiffuse, uv - vec4(bl * 0.06, bl, 0.0, 0.0)).rgb * 0.13;
  refl += texture2DProj(tDiffuse, uv + vec4(0.0, bl * 1.8, 0.0, 0.0)).rgb * 0.06;
  refl += texture2DProj(tDiffuse, uv - vec4(0.0, bl * 1.8, 0.0, 0.0)).rgb * 0.06;
  float fres = 0.12 + 0.88 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
  vec3 col = refl * fres * mix(0.35, 0.85, pud);
  col += vec3(0.004 + grain * 0.006) * (1.0 - pud);
  // Grid, travelling with the world; a ring runs out from the word on every kick
  float rr = length(vec2(fp.x * 0.42, fp.y));
  float ring = exp(-sq((rr - uRing.x) * 1.6)) * uRing.y;
  float shockD = length(max(abs(fp) - vec2(5.2, 0.55), 0.0));
  float shock = exp(-sq((shockD - uShock.x) * 3.0)) * uShock.y;
  float lines = gridLine(sp, 1.0, 0.012) * 0.03 + gridLine(sp, 4.0, 0.025) * 0.14;
  col += uGrid * lines * (0.35 + 0.65 * uInt) * (1.0 + 5.0 * ring + 8.0 * shock) * (1.0 - 0.5 * pud);
  // Light pooled under the pieces by their glowing edges
  float g = 0.0;
  for (int i = 0; i < 14; i++) {
    vec3 pp = uPieces[i];
    vec2 q = fp - pp.xz;
    float h = max(pp.y - ${FY}, 0.2);
    g += exp(-dot(q, q) / (0.35 + h * 0.9)) / (1.0 + h * 1.2);
  }
  col += uGlow * g * 0.12;
  col += uShockCol * shock * 1.6;
  // Haze toward the horizon
  float fog = 1.0 - exp(-sq(uFogDen * dist));
  col = mix(col, uFogCol, fog);
  gl_FragColor = vec4(col, 1.0);
}`;

/** The sky: a dark gradient, a horizon that glows, a halo with light shafts behind the word, slow clouds. */
const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FS = /* glsl */ `
uniform vec3 uHorizon, uSun, uZenith;
uniform float uTime, uKick, uInt;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon * 0.012, uZenith * 0.003, smoothstep(0.0, 0.4, h));
  // the horizon: a thin hot line over a soft band
  col += uHorizon * (exp(-abs(h) * 140.0) * 0.55 + exp(-abs(h) * 22.0) * 0.06);
  // Clouds: thin dark layers, lit only near the horizon
  vec2 cp = d.xz / (abs(h) + 0.12);
  float cl = fbm(cp * 0.9 + vec2(uTime * 0.01, 0.0));
  col += uHorizon * smoothstep(0.5, 0.85, cl) * 0.02 * smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.12, 0.4, h));
  // Halo behind the word, with shafts of light turning slowly
  vec3 sd = normalize(vec3(0.0, 0.05, -1.0));
  float c = clamp(dot(d, sd), -1.0, 1.0);
  float ang = acos(c);
  col += uSun * (exp(-ang * 16.0) * 0.32 + exp(-ang * 5.0) * 0.035);
  float ax = -d.z;
  ax = abs(ax) < 1e-5 ? 1e-5 : ax;                 // straight up or down: atan(0, 0) is undefined
  vec2 sp = vec2(atan(d.x, ax), h - 0.05);
  float bx = abs(sp.x) < 1e-5 ? 1e-5 : sp.x;
  float a = atan(sp.y, bx);
  float rays = vnoise(vec2(a * 7.0, uTime * 0.12)) * vnoise(vec2(a * 19.0 + 3.0, uTime * 0.2));
  col += uSun * smoothstep(0.25, 0.65, rays) * exp(-length(sp) * 3.0) * (0.07 + 0.06 * uKick * uInt) * step(0.0, h + 0.01);
  // A few far stars high up
  vec2 st = d.xz / (max(h, 0.0) + 1.0) * 140.0;
  float star = step(0.9975, lh(floor(st))) * smoothstep(0.15, 0.5, h) * (0.5 + 0.5 * sin(uTime * 2.0 + lh(floor(st) + 7.0) * 40.0));
  col += vec3(star) * 0.45;
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Giant A-gates: the logo's own A (its outline read from the letter geometry in logo.ts), drawn as a neon
 * tube with an exact polygon distance, so the edges stay straight at any size. GATE_N_PTS is set at build.
 */
const GATE_VS = /* glsl */ `
varying vec2 vLP;
varying vec3 vWP;
void main() {
  vLP = position.xy;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

function gateFS(n: number): string {
  return /* glsl */ `
#define NP ${n}
uniform vec2 uPoly[NP];
uniform vec3 uCol, uFogCol;
uniform float uAmt, uFlare, uTime, uFogDen;
varying vec2 vLP;
varying vec3 vWP;
${SQ}
float sdPoly(vec2 p) {
  float d = dot(p - uPoly[0], p - uPoly[0]);
  float s = 1.0;
  for (int i = 0; i < NP; i++) {
    int j = i == 0 ? NP - 1 : i - 1;
    vec2 e = uPoly[j] - uPoly[i];
    vec2 w = p - uPoly[i];
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-8), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= uPoly[i].y, p.y < uPoly[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
void main() {
  float d = sdPoly(vLP);                       // world units, + outside
  float aa = max(fwidth(d) * 1.2, 1e-4);
  float core = 1.0 - smoothstep(0.035, 0.035 + aa, abs(d));
  float tube = exp(-sq(d / 0.22));
  float glow = exp(-abs(d) * 0.9) * 0.08;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  // faint glass inside, with fine panel lines that catch the light
  float panel = (1.0 - smoothstep(0.0, aa * 2.0 + 0.02, abs(fract(vLP.y / 3.0) - 0.5) * 3.0)) * inside * 0.05;
  // light running up the legs
  float run = 0.6 + 0.4 * sin(vLP.y * 0.35 - uTime * 5.0);
  float e = core * (1.6 + 2.0 * uFlare) + tube * (0.35 + 0.6 * uFlare) * run + glow + inside * 0.006 + panel;
  float dist = length(cameraPosition - vWP);
  // gone before it reaches the camera (its mirror image would blot the floor), and into the fog early, so the far
  // gates' lines do not pile up into a hot spot at the vanishing point
  float near = smoothstep(7.0, 18.0, dist);
  float fog = exp(-sq(uFogDen * 1.6 * dist));
  gl_FragColor = vec4(uCol * e * uAmt * near * fog, 1.0);
}`;
}

/** Stage beams: soft additive cones with drifting haze in them. */
const BEAM_VS = /* glsl */ `
uniform float uLen;
varying vec3 vVN;
varying vec3 vVP;
varying float vAlong;
varying vec2 vLP;
void main() {
  vAlong = -position.y / uLen;
  vLP = vec2(uv.x * 6.2832, position.y);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vVP = mv.xyz;
  vVN = normalMatrix * normal;
  gl_Position = projectionMatrix * mv;
}`;

const BEAM_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uAmt, uTime;
varying vec3 vVN;
varying vec3 vVP;
varying float vAlong;
varying vec2 vLP;
${NOISE}
void main() {
  float facing = abs(dot(normalize(vVN), normalize(vVP)));
  float soft = pow(facing, 2.2);
  float fall = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.7) * smoothstep(0.0, 0.02, vAlong);
  float haze = 0.6 + 0.6 * vnoise(vec2(vLP.x * 2.0, vLP.y * 0.25 + uTime * 0.6));
  float dist = length(vVP);
  float near = smoothstep(1.5, 6.0, dist);
  gl_FragColor = vec4(uCol * soft * fall * haze * uAmt * near, 1.0);
}`;

/** The hologram of the word behind the pieces: outline, contour ripples and scan lines from the shared SDF. */
const GHOST_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const GHOST_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCol;
uniform float uAmt, uTime, uRipple;
varying vec2 vUv;
void main() {
  // the plane is 12 x 4 world units; the logo box is 10 x 2.5 of it
  vec2 w = (vUv - 0.5) * vec2(12.0, 4.0);
  vec2 tuv = vec2(w.x / 10.0 + 0.5, w.y / 2.5 + 0.5);
  float inBox = step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
  float d = (texture2D(uSdf, clamp(tuv, 0.0, 1.0)).r - 0.5) * ${SDF_K.toFixed(5)};
  d = mix(0.62, d, inBox);
  float aa = max(fwidth(d), 0.002);
  float outline = 1.0 - smoothstep(0.0, aa * 1.5 + 0.012, abs(d));
  float rings = 0.0;
  if (d > 0.0) {
    float r = fract((d - uTime * 0.35) / 0.12);
    rings = (1.0 - smoothstep(0.0, 0.18, abs(r - 0.5) * 2.0 - 0.8)) * exp(-d * 6.0) * (1.0 - smoothstep(0.45, 0.6, d));
  }
  float fill = (1.0 - smoothstep(-aa, aa, d)) * 0.16;
  float scan = 0.7 + 0.3 * sin(w.y * 140.0 + uTime * 8.0);
  float edge = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x)) * smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.8, 1.0, vUv.y));
  float e = (outline * 1.0 + rings * uRipple * 0.7 + fill * scan * 0.3) * edge;
  gl_FragColor = vec4(uCol * e * uAmt, 1.0);
}`;

/** Sparks: instanced streaks thrown off the word on the lock-in and on kicks, with gravity and a bounce on the floor. */
const SPARK_VS = /* glsl */ `
attribute vec4 aSeed;
attribute vec4 aOrg;
uniform float uT;
uniform float uBT[${SLOTS}];
uniform vec4 uBX[${SLOTS}];
uniform float uWidth;
varying float vHeat;
varying float vX;
varying float vNear;
vec3 sparkAt(float t, vec3 o, vec3 v) {
  const float G = 9.0;
  float y0 = o.y - ${FY};
  float th = (v.y + sqrt(v.y * v.y + 2.0 * G * max(y0, 0.0))) / G;
  if (t < th) return vec3(o.xz + v.xz * t, o.y + v.y * t - 0.5 * G * t * t).xzy;
  vec3 ph = vec3(o.x + v.x * th, ${FY}, o.z + v.z * th);
  float vy = -(v.y - G * th) * 0.32;
  float tt = t - th;
  return vec3(ph.x + v.x * 0.5 * tt, ph.y + max(vy * tt - 0.5 * G * tt * tt, 0.0), ph.z + v.z * 0.5 * tt);
}
void main() {
  int s = int(aOrg.w + 0.5);
  float bt = uBT[0]; vec4 bx = uBX[0];
  if (s == 1) { bt = uBT[1]; bx = uBX[1]; }
  else if (s == 2) { bt = uBT[2]; bx = uBX[2]; }
  else if (s == 3) { bt = uBT[3]; bx = uBX[3]; }
  float age = uT - bt;
  float life = 0.5 + aSeed.w * 1.0;
  float pick = fract(aSeed.w * 7.13 + aSeed.x * 3.1);
  if (age <= 0.0 || age >= life || abs(aOrg.x - bx.x) > bx.y || pick > bx.z) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vHeat = 0.0; vX = 0.0; vNear = 0.0;
    return;
  }
  vec3 o = vec3(aOrg.xy, ${(DEPTH / 2).toFixed(2)} + (aSeed.z - 0.5) * 0.2);
  vec3 v0 = aSeed.xyz * 2.0 - 1.0 + vec3(0.0, 0.85, 0.5);
  vec3 v = v0 / max(length(v0), 1e-3) * (2.0 + aSeed.w * 5.5) * bx.w;
  vec3 p0 = sparkAt(age, o, v);
  vec3 p1 = sparkAt(max(age - 0.035, 0.0), o, v);
  vec4 a = viewMatrix * vec4(p0, 1.0);
  vec4 b = viewMatrix * vec4(p1, 1.0);
  vec3 cr = cross(a.xyz - b.xyz, vec3(0.0, 0.0, 1.0));
  float cl = length(cr);
  vec3 side = (cl > 1e-6 ? cr / cl : vec3(1.0, 0.0, 0.0)) * uWidth * (1.0 - age / life * 0.6);
  vec3 q = mix(b.xyz, a.xyz, position.y) + side * position.x;
  gl_Position = projectionMatrix * vec4(q, 1.0);
  vHeat = 1.0 - age / life;
  vX = position.x;
  vNear = smoothstep(2.5, 6.0, -a.z);
}`;

const SPARK_FS = /* glsl */ `
uniform vec3 uHot, uCool;
uniform float uAmt;
varying float vHeat;
varying float vX;
varying float vNear;
void main() {
  float core = (1.0 - abs(vX)) * vNear;
  vec3 c = mix(uCool, mix(uHot, vec3(1.0), 0.5), vHeat * vHeat);
  gl_FragColor = vec4(c * core * (0.6 + 4.0 * vHeat * vHeat) * uAmt, 1.0);
}`;

/** Dust in the air, streaming past with the journey; the nearest motes are big soft bokeh. */
const DUST_VS = /* glsl */ `
attribute vec4 aD;
uniform float uScrollD, uTime, uSize;
uniform vec2 uRes;
varying float vA;
varying float vR;
void main() {
  vec3 p = vec3((aD.x - 0.5) * 60.0, ${FY} + aD.y * 16.0, 0.0);
  float zr = mod(aD.z * ${DUST_LEN.toFixed(1)} + uScrollD, ${DUST_LEN.toFixed(1)});
  p.z = 16.0 - ${DUST_LEN.toFixed(1)} + zr;
  p.x += sin(uTime * 0.31 + aD.w * 40.0) * 0.35;
  p.y += sin(uTime * 0.23 + aD.w * 17.0) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = -mv.z;
  gl_PointSize = clamp(uSize * (0.5 + aD.w) * uRes.y / max(dist, 0.1), 1.0, 70.0);
  vA = smoothstep(0.4, 2.5, dist) * (1.0 - smoothstep(35.0, 60.0, dist)) * smoothstep(0.0, 5.0, zr) * (1.0 - smoothstep(${(DUST_LEN - 5).toFixed(1)}, ${DUST_LEN.toFixed(1)}, zr));
  vA /= 1.0 + max(gl_PointSize - 6.0, 0.0) * 0.12;
  vR = aD.w;
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FS = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uAmt, uHigh;
varying float vA;
varying float vR;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  float s = exp(-r * 16.0);
  vec3 c = mix(uColA, uColB, vR);
  gl_FragColor = vec4(c * s * vA * uAmt * (0.8 + 0.6 * uHigh * step(0.7, vR)), 1.0);
}`;

/** Anamorphic lens streak: a long thin flare behind the word, fired by the lock-in. */
const FLARE_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FLARE_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uAmt;
varying vec2 vUv;
void main() {
  vec2 q = abs(vUv);
  float streak = exp(-q.y * 70.0) * exp(-q.x * 2.2);
  float haze = exp(-q.y * 9.0) * exp(-q.x * 4.0) * 0.18;
  // no round core: it would shine through the gaps in the H; the streak itself hides behind the H's middle bar
  gl_FragColor = vec4(uCol * (streak + haze) * uAmt, 1.0);
}`;

/** Light trails racing along the floor on both sides, at the journey's speed. */
const TRAIL_VS = /* glsl */ `
attribute vec4 aT;   // x lane, z phase (0..1), length, speed
uniform float uScrollT;
varying float vK;
varying float vW;
void main() {
  float L = 96.0;
  float z = mod(aT.y * L + uScrollT * aT.w, L) + 16.0 - L;
  vec3 p = vec3(aT.x + position.x * 0.07, ${FY} + 0.015, z - position.y * aT.z);
  vK = position.y;
  vW = position.x;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const TRAIL_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uAmt;
varying float vK;
varying float vW;
void main() {
  float head = pow(clamp(1.0 - vK, 0.0, 1.0), 3.0);
  float across = 1.0 - abs(vW);
  gl_FragColor = vec4(uCol * head * across * uAmt, 1.0);
}`;

// ---------------------------------------------------------------------------

/** The stage the chrome reflects: dim sky, black floor, long strip lights and soft boxes (HDR, built once). */
function stageEnvironment(): THREE.DataTexture {
  const W = 512, H = 256;
  const data = new Uint16Array(W * H * 4);
  const f16 = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < H; y++) {
    const el = ((y + 0.5) / H - 0.5) * Math.PI;
    for (let x = 0; x < W; x++) {
      const az = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      let L = el > 0 ? 0.035 + 0.03 * Math.sin(el) : 0.006 + 0.09 * Math.exp(el * 5);
      // a broad soft box behind the camera's usual place, so the faces of the letters catch light
      const behind = Math.cos(az - Math.PI / 2);
      L += Math.max(0, behind - 0.55) * 1.4 * Math.exp(-Math.pow((el - 0.12) / 0.22, 2));
      // two long strip lights high up, all the way round
      L += 3.2 * Math.exp(-Math.pow((el - 0.62) / 0.03, 2)) * (0.6 + 0.4 * Math.cos(az * 3));
      L += 2.0 * Math.exp(-Math.pow((el - 0.95) / 0.05, 2));
      // vertical light bars
      for (let k = 0; k < 6; k++) {
        const a0 = -Math.PI + (k + 0.5) * (Math.PI / 3);
        const dd = Math.atan2(Math.sin(az - a0), Math.cos(az - a0));
        if (el > -0.05 && el < 0.75) L += 2.6 * Math.exp(-Math.pow(dd / 0.035, 2));
      }
      // the horizon
      L += 1.6 * Math.exp(-Math.abs(el) * 50);
      const o = (y * W + x) * 4;
      const v = f16(Math.min(L, 60));
      data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = f16(1);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A piece of the word: its geometry and how it moves (plain data, so the choreography can be tested). */
export interface PieceShape {
  geo: THREE.BufferGeometry;
  letter: number;
  home: THREE.Vector3;      // where it sits in the word (world)
  dirs: THREE.Vector3[];    // break-apart offset for each pattern
  phase: number;
  clear: number;            // height its centre keeps above the floor, whatever it turns (its half-diagonal across y and z)
  // Its part in the show's own exit and entrance (OwnMove)
  group: number;            // landing group of its letter (A X first, then P E, the H last)
  drift: THREE.Vector3;     // the exit: where it has drifted to when the word has come undone (from home)
  fly: THREE.Vector3;       // the entrance: where it flies in from, round the camera (from home)
  axis: THREE.Vector3;      // the axis it turns about on either move (unit)
  tumble: number;           // how far it has turned when the word has come undone (radians)
  spin: number;             // how far it is turned where it flies in from (radians)
  box: THREE.Box3;          // its own box (about its centre): an own move's free turn keeps its lowest corner off the floor
}

interface Piece extends PieceShape {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  pulse: { value: number };
  glow: number;             // its edges' flash (a kick pop, a lock-in), decaying; the uniform adds a landing's light
}

/** The landing group of each letter (A P H E X) in an own entrance: the outer letters first, the H last. */
const GROUP = [0, 1, 2, 1, 0];

/**
 * The show's own exit and entrance (transitions-interface.md), read from the frame each frame: a pure function
 * of exit or arrive (and of the moment and moveBeats, fixed for a change), so a change that runs backwards
 * undoes it exactly, and with no own move, or at exit 0 or arrive 1, every level is its usual one.
 * - The exit at a breakdown: the word comes undone. Its pieces drift up and away into the dark, turning slowly;
 *   the stage goes out part by part over the move (the beams, then the gates, the floor's grid and trails, the
 *   sky, last the chrome's own light) and the word's hologram, left behind, glows on: the logo in the dark.
 * - The entrance (a drop, a phrase, a return): the word slams itself together. Its pieces fly in from round the
 *   camera, faster and faster, the outer letters landing first and the H last when the move has beats for it
 *   (all at once in a drop's one beat), and when the last piece is home the lock-in fires (Choreo.step). At a
 *   phrase or a return each landing turns its part of the stage on, out of the dark; on a drop the whole stage is
 *   on from the kick, the pieces come in glowing, and the camera's lens is wide at the kick, closing as they land.
 */
export class OwnMove {
  drift = 0;            // the exit: how far the word has come undone (eased), 0..1
  fly = [0, 0, 0];      // the entrance: how far each landing group still has to fly (1 out, 0 home)
  land = [1, 1, 1];     // the entrance: each landing group's flight, 0..1 (1 landed)
  lit = [0, 0, 0];      // the entrance: each landing group's edges lighting as it lands, then fading (0..0.8)
  entering = false;     // an own entrance is under way (not yet home)
  start = false;        // an own entrance held at its start (arrive 0: through the hand-over before it)
  punch = 0;            // a drop's entrance: the wide lens, 0..1
  // the stage's light, 1 as usual: beams, gates, the floor's grid and trails, the sky's horizon and halo, the
  // chrome's own light (inlays, bevels, the lights on it); and the hologram's added light
  beams = 1;
  gates = 1;
  floor = 1;
  sky = 1;
  chrome = 1;
  // the lamps on the word (the three over it, the rim light behind it): out before the pieces turn and rise (a
  // turning face of polished metal mirrors the rim light into the lens, and a lamp close by blooms, into a blot),
  // on again once every piece is home
  lamps = 1;
  ghost = 0;
  /**
   * How much of the word is home (1 as usual): what the phrase does to the word while it is out (a lock-in's
   * sparks, shockwave, streak and shake; a kick's sparks and ring) is seen only as much, so a move hides it, and
   * runs back to it, without changing what the phrase does.
   */
  home = 1;

  read(f: Frame): void {
    this.drift = 0; this.entering = false; this.start = false; this.punch = 0; this.home = 1;
    this.beams = this.gates = this.floor = this.sky = this.chrome = this.lamps = 1;
    this.ghost = 0;
    for (let g = 0; g < 3; g++) { this.fly[g] = 0; this.land[g] = 1; this.lit[g] = 0; }
    if (!f.own) return;
    if (f.exit > 0) {
      const x = clamp01(f.exit);
      this.drift = smooth(0, 1, x);
      this.beams = 1 - smooth(0, 0.35, x);
      this.gates = 1 - smooth(0.15, 0.55, x);
      this.floor = 1 - smooth(0.3, 0.75, x);
      this.sky = 1 - smooth(0.4, 1, x);
      this.chrome = 1 - smooth(0.5, 1, x);
      this.lamps = 1 - smooth(0, 0.25, x);
      this.ghost = 0.45 * smooth(0.1, 0.8, x);
      this.home = 1 - this.drift;
      return;
    }
    const ar = clamp01(f.arrive);
    if (ar >= 1) return;
    this.entering = true;
    this.start = ar <= 0;
    // one landing a beat when the move has three beats or more; all three at its end in a single beat
    const st = clamp01((f.moveBeats - 1) / 2);
    let out = 0;
    for (let g = 0; g < 3; g++) {
      const L = 1 - st * (2 - g) / 3;     // where in the move this group lands
      const u = clamp01(ar / L);
      this.land[g] = u;
      this.fly[g] = 1 - u * u;            // faster and faster: it lands at full speed
      out += this.fly[g] / 3;
      // its edges light as it comes in to land and fade over the beat after (the last group's lock-in takes over)
      this.lit[g] = 0.8 * (u < 1 ? smooth(0.8, 1, u) : Math.exp(-(ar - L) * Math.max(f.moveBeats, 1) * 3));
    }
    this.ghost = 0.45 * out;
    this.home = 1 - out;
    this.lamps = this.home * this.home * this.home * this.home;
    if (f.moment === 'drop') {
      // On a drop the whole stage is on from the kick and the pieces come in glowing, the lens wide; the bang is
      // their landing on the next beat (the page's own flash is on top: none of the show's own)
      this.punch = out * out;
      return;
    }
    // At a phrase or a return the stage comes on with the landings, from the dark the hand-over left
    this.beams = 0.08 + 0.92 * smooth(0.6, 1, this.land[0]);
    this.gates = 0.08 + 0.92 * smooth(0.6, 1, this.land[1]);
    this.floor = this.gates;
    this.sky = 0.4 + 0.6 * smooth(0.6, 1, this.land[2]);
    this.chrome = 0.25 + 0.75 * smooth(0.6, 1, this.land[2]);
  }
}

/**
 * A letter's outline, in order, from an extrusion made without a bevel: each side-wall triangle joins two
 * neighbouring outline points, so the walls give the edges and walking them gives the polygon.
 */
function outlineOf(g: THREE.BufferGeometry): THREE.Vector2[] {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const side = g.groups[1];
  const pts = new Map<string, THREE.Vector2>();
  const adj = new Map<string, string[]>();
  const key = function (i: number): string { return pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4); };
  for (let t = side.start; t + 2 < side.start + side.count; t += 3) {
    const ks: string[] = [];
    for (let v = 0; v < 3; v++) {
      const k = key(t + v);
      if (!pts.has(k)) pts.set(k, new THREE.Vector2(pos.getX(t + v), pos.getY(t + v)));
      if (ks.indexOf(k) < 0) ks.push(k);
    }
    if (ks.length !== 2) continue;
    const a = adj.get(ks[0]) || [], b = adj.get(ks[1]) || [];
    if (a.indexOf(ks[1]) < 0) a.push(ks[1]);
    if (b.indexOf(ks[0]) < 0) b.push(ks[0]);
    adj.set(ks[0], a); adj.set(ks[1], b);
  }
  const out: THREE.Vector2[] = [];
  const start = adj.keys().next().value as string;
  let prev = '', cur = start;
  for (let n = 0; n < adj.size; n++) {
    out.push(pts.get(cur)!.clone());
    const next = (adj.get(cur) || []).filter(function (k) { return k !== prev; })[0];
    if (!next || next === start) break;
    prev = cur; cur = next;
  }
  return out;
}

/** Split a letter's extrusion into its pieces: three's ExtrudeGeometry writes a lid group and a side group per shape. */
function splitLetter(g: THREE.BufferGeometry): Array<{ geo: THREE.BufferGeometry; center: THREE.Vector3 }> {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const out: Array<{ geo: THREE.BufferGeometry; center: THREE.Vector3 }> = [];
  for (let k = 0; k + 1 < g.groups.length; k += 2) {
    const lid = g.groups[k], side = g.groups[k + 1];
    const start = lid.start, n = side.start + side.count - lid.start;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      P[i * 3] = pos.getX(start + i); P[i * 3 + 1] = pos.getY(start + i); P[i * 3 + 2] = pos.getZ(start + i);
      N[i * 3] = nor.getX(start + i); N[i * 3 + 1] = nor.getY(start + i); N[i * 3 + 2] = nor.getZ(start + i);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.computeBoundingBox();
    const center = new THREE.Vector3();
    geo.boundingBox!.getCenter(center);
    center.z = 0;
    geo.translate(-center.x, -center.y, 0);
    geo.computeBoundingSphere();
    out.push({ geo, center });
  }
  return out;
}

/** The fourteen pieces, cut from the letters of logo.ts, with their break-apart directions (seeded, so stable). */
export function pieceShapes(): PieceShape[] {
  const R = rng(0xA9E7);
  const M = rng(0x5EA7);   // the own moves' own seed, so the phrase's pieces keep theirs
  const out: PieceShape[] = [];
  letterGeometries({ depth: DEPTH, bevel: BEVEL }).forEach(function (lg, li) {
    splitLetter(lg).forEach(function (pc) {
      const home = new THREE.Vector3(pc.center.x + LETTER_CENTERS[li], pc.center.y, 0);
      const rel = home.x - LETTER_CENTERS[li];
      const sgn = (out.length % 2 === 0 ? 1 : -1);
      const dirs = [
        // 0: exploded view, mostly in depth: from the front the word still reads
        new THREE.Vector3(rel * 0.18, (R() - 0.5) * 0.22, sgn * (0.55 + R() * 0.95)),
        // 1: split-flap: the bars of each letter spread up and down a little
        new THREE.Vector3(rel * 0.25 + home.x * 0.04, home.y * 0.55 + (R() - 0.5) * 0.15, (R() - 0.5) * 0.8),
        // 2: wave: the letters ride up on a curve (the pieces of a letter stay together)
        new THREE.Vector3(rel * 0.12, 0.5 * Math.sin(li * 1.3 + 0.6) + 0.3, 0.45),
        // 3: lift: the whole word rises, its bars a little apart
        new THREE.Vector3(rel * 0.12, 0.45 + 0.15 * Math.sin(li * 1.7) + home.y * 0.2, 0.35),
      ];
      R(); R(); R();   // (once a tumble axis: still drawn, so the seeded phases below stay as they were)
      pc.geo.computeBoundingBox();
      const bb = pc.geo.boundingBox!;
      const hy = Math.max(-bb.min.y, bb.max.y), hz = Math.max(-bb.min.z, bb.max.z);
      // The own moves. Undone: up and far back into the dark, spread a little wider than the word. Flying in: from
      // round the camera, out past the frame's sides and above it (the nearest a few units from the lens).
      const side = home.x < -0.05 ? -1 : home.x > 0.05 ? 1 : sgn;
      const drift = new THREE.Vector3(home.x * 0.6 + (M() - 0.5) * 4, 2.5 + M() * 5 + home.y * 0.6, -(10 + M() * 22));
      const fly = new THREE.Vector3(home.x * 0.7 + side * (2.5 + M() * 4.5), home.y * 1.5 + (M() - 0.3) * 5.5, 3.5 + M() * 4);
      const axis = new THREE.Vector3(M() - 0.5, M() - 0.5, M() - 0.5);
      if (axis.lengthSq() < 1e-4) axis.set(0, 1, 0);
      axis.normalize();
      out.push({
        geo: pc.geo, letter: li, home, dirs, phase: R() * Math.PI * 2, clear: Math.sqrt(hy * hy + hz * hz) + 0.02,
        group: GROUP[li], drift, fly, axis, tumble: (0.5 + M() * 1.1) * (M() < 0.5 ? -1 : 1), spin: (1.6 + M() * 2.2) * (M() < 0.5 ? -1 : 1),
        box: bb.clone(),
      });
    });
    lg.dispose();
  });
  return out;
}

/**
 * The choreography on the music's clock: the break over the 16-beat phrase, the bang on a drop or an entrance,
 * the lock-in impacts, and where each piece is. No three.js scene objects, so it is tested on its own.
 */
export class Choreo {
  pattern = 0;
  amp = 0;
  E = 0;              // the phrase's break envelope
  B = 0;              // the bang (drop / entrance)
  apart = 0;
  calm = 0;
  flo = 0;            // the bar-4 flourish, 0..1
  turn = 0;           // 1: this phrase's bar-4 full turn runs; 0: it does not (latched at the start of bar 4)
  sitOut = false;     // this phrase's break is sat out: the show's own entrance comes in or lands in it (latched)
  impact = false;     // a lock-in landed this frame
  impactAt = -99;     // scene time of the last lock-in
  /** The show's own exit or entrance as this frame has it (read from the frame before step()). */
  mv = new OwnMove();
  private wasEntering = false;
  private landedAt = -99;     // in beats: when the show's own entrance last landed
  private prevP16 = 0;
  private wasApart = 0;
  private bangStart = -99;
  private bangT = -99;
  private bangLen = 2;
  private bangPeak = 0;
  private bangPending = false;
  private entering = true;
  private lastImpact = -99;   // in beats
  private fresh = true;       // the first step after enter() takes the level as it is
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q2 = new THREE.Quaternion();
  private q3 = new THREE.Quaternion();
  private e1 = new THREE.Euler();
  private yAxis = new THREE.Vector3(0, 1, 0);
  private xAxis = new THREE.Vector3(1, 0, 0);

  enter(): void {
    this.entering = true;
    this.bangPending = false;
    this.impactAt = -99;
    this.bangStart = this.bangT = this.lastImpact = -99;
    this.bangLen = 2;
    this.bangPeak = 0;
    this.wasApart = 0;
    this.wasEntering = false;
    this.landedAt = -99;
    this.sitOut = false;
    this.fresh = true;
    this.turn = 0;
  }

  /** A fresh visit that is no plain entrance: everything enter() clears, and no entering burst armed. */
  resume(): void {
    this.enter();
    this.entering = false;
  }

  /** Its own entrance was under way at its last frame. */
  get inEntrance(): boolean { return this.wasEntering; }

  step(a: AudioFrame, beats: number, t: number, dt: number, travel: number): void {
    // How hard the choreography goes. Smoothed (a quarter second), so no level can move a piece in one frame;
    // every move it scales goes out and comes back by itself (the break, the lean, the hop, the drift).
    const target = smooth(0.3, 0.75, a.intensity);
    if (this.fresh || !(this.amp >= 0)) this.amp = target;
    else this.amp += (target - this.amp) * (1 - Math.exp(-dt / 0.25));
    const amp = this.amp;
    const p16 = mod(a.beatIndex, 16) + clamp01(a.beatPhase);
    const wrapped = p16 < this.prevP16 - 8;               // the phrase turned over: the one
    // The show's own entrance is the phrase's landing: the phrase's break that it comes in or lands in is sat out,
    // whole or none (latched where bar 3 begins, or as the show comes on inside it), and the word stays home to
    // the phrase's end; the next phrase plays as ever.
    const ownIn = this.mv.entering || this.wasEntering || beats - this.landedAt < 2;
    if (this.fresh) this.sitOut = ownIn && p16 >= 8;
    else if (wrapped) this.sitOut = false;
    else if (p16 >= 8 && this.prevP16 < 8) this.sitOut = ownIn;
    // The bar-4 full turn is never scaled by a level (a part turn would leave the letters crooked and snap them
    // home on the one): it is latched where bar 4 begins, whole or none. An entry inside bar 4 sits it out.
    if (!this.fresh && p16 >= 12 && this.prevP16 < 12) this.turn = amp >= 0.5 && !this.sitOut ? 1 : 0;
    if (this.fresh && p16 >= 12) this.turn = 0;
    this.prevP16 = p16;
    this.fresh = false;
    // Drop or a fresh entrance: blow the word apart and land it on a beat. A plain entrance bursts only when it
    // can land before the phrase's break (bar 3); later in the phrase the word comes on as the phrase has it,
    // and its own lock-in on the one is the landing. The show's own entrance is its own landing: no burst.
    if (this.entering) {
      this.entering = false;
      const len = (1 - clamp01(a.beatPhase)) + 1;
      if (!this.mv.entering && (a.onDrop || p16 + len <= 7.75)) {
        this.bangStart = beats;
        this.bangT = t;
        this.bangPeak = a.onDrop ? 1.7 : 1.2;
        this.bangLen = a.onDrop ? 2 : len;
        this.bangPending = true;
      }
    } else if (a.onDrop && !this.mv.entering) {
      this.bangStart = beats;
      this.bangT = t;
      this.bangPeak = 1.7;
      this.bangLen = 2;
      this.bangPending = true;
    }
    // ---- Break envelope over the phrase ----
    let E = 0;
    if (p16 >= 8 && p16 < 9) E = outBack(p16 - 8);
    else if (p16 >= 9 && p16 < 15) E = 1 + 0.035 * (p16 - 9) + 0.12 * a.kick;
    else if (p16 >= 15) E = (1.21 + 0.12 * a.kick) * (1 - inCubic(p16 - 15));
    E *= amp;
    if (this.sitOut) E = 0;
    this.E = E;
    // calm drift apart in a breakdown, slow as breathing
    this.calm = (1 - amp) * 0.22 * (0.5 - 0.5 * Math.cos(travel * Math.PI / 8));   // 16 beats a breath
    let B = 0;
    // in beats; with no tempo at all the bang still lands, at two beats a second
    const bb = a.bpm > 0 ? beats - this.bangStart : (t - this.bangT) * 2;
    if (bb >= 0 && bb < this.bangLen) {
      const rise = Math.min(0.12, this.bangLen * 0.2);
      B = bb < rise && this.bangPeak > 1.5 ? this.bangPeak * (bb / rise) : this.bangPeak * (1 - inCubic((bb - rise) / (this.bangLen - rise)));
    }
    this.B = B;
    const apart = this.apart = Math.max(E, B);
    // ---- Impacts: the one, and the bang landing; only when the pieces are home, once per lock-in ----
    let impact = false;
    if (this.bangPending && bb >= this.bangLen) { this.bangPending = false; impact = E < LOCKED; }
    if (wrapped && this.wasApart > 0.25 && !this.bangPending && apart < LOCKED) impact = true;
    // the show's own entrance lands: its last piece is home (an entrance that runs back out never lands)
    if (this.wasEntering && !this.mv.entering) { this.landedAt = beats; if (apart < LOCKED) impact = true; }
    this.wasEntering = this.mv.entering;
    this.wasApart = Math.max(E, this.wasApart * Math.exp(-dt * 0.5));   // the phrase's break alone
    if (wrapped) this.wasApart = E;
    if (impact && beats - this.lastImpact < 1.5) impact = false;
    this.impact = impact;
    if (impact) { this.impactAt = t; this.lastImpact = beats; }
    this.flo = p16 >= 12 && p16 < 15 ? (p16 - 12) / 3 : p16 >= 15 ? 1 : 0;
  }

  /** Where a piece is now (pop: its letter's kick pop, 0..1). */
  place(p: PieceShape, t: number, pop: number, kick: number, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const pat = this.pattern, amp = this.amp, E = this.E, B = this.B, apart = this.apart, flo = this.flo;
    const li = p.letter;
    const lc = LETTER_CENTERS[li];
    // offset from home: the phrase's break and the bang add (both are continuous, so their sum is)
    const v1 = this.v1;
    v1.copy(p.dirs[pat]).multiplyScalar(E).addScaledVector(p.dirs[0], B * 0.8).addScaledVector(p.dirs[1], B * 0.6);
    v1.z += this.calm * p.dirs[0].z;
    // the flourish on bar 4 runs across the word as a wave, so most of the word faces front at any time.
    // The full turns (patterns 0 to 2) run whole or not at all (this.turn, latched); the hop of pattern 3 goes
    // out and comes back, so it may follow the level (and fades under a bang in flight).
    const fl = amp * clamp01(1 - B * 2.5);
    const thL = inOut((flo * 3 - li * 0.5) / 0.95) * this.turn;                 // per letter: 0.95 beat each, half a beat apart
    const thP = inOut((flo * 3 - (p.home.x + 5) * 0.22) / 0.75) * this.turn;    // per piece, left to right
    quat.identity();
    const v2 = this.v2.set(p.home.x + v1.x - lc, p.home.y + v1.y, v1.z);    // relative to the letter's pivot
    if (pat === 0) {
      // exploded view: each letter turns once around its upright
      this.q2.setFromAxisAngle(this.yAxis, thL * Math.PI * 2);
      v2.applyQuaternion(this.q2);
      quat.copy(this.q2);
    } else if (pat === 1) {
      // split-flap: every piece flips over once, in a wave from A to X
      quat.setFromAxisAngle(this.xAxis, thP * Math.PI * 2 - apart * 0.22);
    } else if (pat === 2) {
      // wave: the letters ride up and each tumbles forward once
      this.q2.setFromAxisAngle(this.xAxis, -thL * Math.PI * 2);
      v2.applyQuaternion(this.q2);
      quat.copy(this.q2);
    } else {
      // lift: the word levitates and the letters hop in turn, then it slams down on the one
      v2.y += Math.sin(Math.PI * clamp01((flo * 3 - li * 0.38) / 0.75)) * 0.45 * fl;
      quat.setFromAxisAngle(this.xAxis, Math.sin(Math.PI * clamp01((flo * 3 - li * 0.38) / 0.75)) * 0.25 * fl);
    }
    if (apart > 0 && pat !== 1) {
      // a slight lean while apart
      this.e1.set(Math.sin(p.phase) * 0.12 * apart, Math.cos(p.phase) * 0.16 * apart, 0);
      this.q2.setFromEuler(this.e1);
      quat.multiply(this.q2);
    }
    pos.set(lc + v2.x, v2.y, v2.z);
    pos.y += Math.sin(t * 1.3 + li * 0.9) * 0.05 * (0.4 + 0.6 * amp);
    // The show's own exit or entrance, on top of the phrase's choreography: a pure function of how far the move
    // is (and of time, for a slow float that keeps a held piece alive), so it is gone at rest and runs backwards
    const mv = this.mv;
    if (mv.drift > 0) {
      const k = mv.drift;
      pos.addScaledVector(p.drift, k);
      pos.y += Math.sin(t * 0.5 + p.phase) * 0.3 * k;
      this.q3.setFromAxisAngle(p.axis, k * (p.tumble + 0.15 * Math.sin(t * 0.4 + p.phase)));
      quat.premultiply(this.q3);
    } else if (mv.entering) {
      const r = mv.fly[p.group];
      pos.addScaledVector(p.fly, r);
      pos.y += Math.sin(t * 0.9 + p.phase) * 0.2 * r;
      this.q3.setFromAxisAngle(p.axis, r * p.spin);
      quat.premultiply(this.q3);
    }
    // never into the floor, whatever the turn (each piece keeps its own half-diagonal clear of it); in an own move,
    // whose turn is about any axis, by its turned box's lowest corner too (at rest the clearance is as ever)
    pos.y = Math.max(pos.y, FLOOR_Y + p.clear);
    if (mv.drift > 0 || mv.entering) {
      // the lowest corner of the box turned by quat: the y row of its rotation against the box's extent on each axis
      const qx = quat.x, qy = quat.y, qz = quat.z, qw = quat.w, b = p.box;
      const r0 = 2 * (qx * qy + qw * qz), r1 = 1 - 2 * (qx * qx + qz * qz), r2 = 2 * (qy * qz - qw * qx);
      const low = Math.min(r0 * b.min.x, r0 * b.max.x) + Math.min(r1 * b.min.y, r1 * b.max.y) + Math.min(r2 * b.min.z, r2 * b.max.z);
      pos.y = Math.max(pos.y, FLOOR_Y - low + 0.02);
    }
    pos.z += pop * 0.55 * amp + kick * 0.06 * amp;
    // the landing: a short recoil after the impact
    const si = t - this.impactAt;
    if (si >= 0 && si < 0.4) pos.z -= Math.sin(si / 0.4 * Math.PI) * 0.12 * Math.exp(-si * 6);
  }
}

// Colour routing: for each role, a weight over the palette's (a, b, c), one set per routing.
// Roles: body, edge, beamA, beamB, gate, grid, horizon, halo
const ROUTES: number[][][] = [
  [[1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]],
  [[0.5, 0.5, 0], [0, 0, 1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1]],
];
const ROLES = 8;

export class Letters extends Base {
  name = 'Letters';
  kind: Kind = 'peak';
  bloom = 0.75;
  camera = persp(38);
  /**
   * Its own exit and entrance (transitions-interface.md; OwnMove): at a breakdown the word comes undone (its
   * pieces drift up and away, the stage goes out part by part, its hologram glows on in the dark); it comes in by
   * slamming itself together, on a drop in the beat after the kick, at a phrase or a return over three beats with
   * a landing on each (the outer letters first, the H last), each landing turning its part of the stage on.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, phrase: { own: 3, under: 'fade' }, return: { own: 3, under: 'fade' } },
  };

  private pieces: Piece[] = [];
  private env: THREE.DataTexture;
  private floor: Reflector;
  private floorU: Record<string, THREE.IUniform>;
  private sky: THREE.Mesh;
  private skyU: Record<string, THREE.IUniform>;
  private gates: THREE.Mesh[] = [];
  private gateU: Array<Record<string, THREE.IUniform>> = [];
  private beams: THREE.Mesh[] = [];
  private beamU: Array<Record<string, THREE.IUniform>> = [];
  private beamAng = [0, 0, 0, 0, 0, 0];   // each beam's angle, eased toward its pattern's (a new pattern never snaps)
  private beamSnap = true;
  private ghost: THREE.Mesh;
  private ghostU: Record<string, THREE.IUniform>;
  private sparkU: Record<string, THREE.IUniform>;
  private dustU: Record<string, THREE.IUniform>;
  private flare: THREE.Mesh;
  private flareU: Record<string, THREE.IUniform>;
  private trailU: Record<string, THREE.IUniform>;
  private lights: THREE.PointLight[] = [];
  private rim: THREE.DirectionalLight;

  // shared piece-shader uniforms
  private uEdge = { value: new THREE.Color() };
  private uGlow = { value: 1 };
  private uSweep = { value: new THREE.Vector2(-20, 0) };
  private uSweepCol = { value: new THREE.Color() };
  private uScan = { value: new THREE.Vector2(0, 0) };

  // colour routing
  private route = 0;
  private w: number[][] = [];
  private roleCol: THREE.Color[] = [];

  // choreography state
  private ch = new Choreo();
  private lastVariant = -1;
  private sweepAt = -99;
  private kickAt = -99;
  private kickRing = 0;
  private slot = 0;
  private pops = [0, 0, 0, 0, 0];
  private chase = 0;
  private lastBeats = NaN;   // its beats at its last frame (its slot's own clock: carried on purpose)

  // camera state (smoothed)
  private camClock = 0;
  private cam = { yaw: 0, h: 0.4, dist: 12.5, roll: 0, fov: 38 };
  private camT = { yaw: 0, h: 0.4, dist: 12.5, roll: 0, fov: 38 };
  private shake = 0;
  private fogCol = new THREE.Color();
  private tmpC = new THREE.Color();
  private look = new THREE.Vector3(0, 0.1, 0);

  constructor() {
    super();
    const R = rng(0xA9E7);
    this.env = stageEnvironment();
    this.camera.layers.enable(1);

    for (let r = 0; r < ROLES; r++) { this.w.push([1, 0, 0]); this.roleCol.push(new THREE.Color()); }
    this.applyRoute(0, true);

    // ---- The pieces ----
    const shared = {
      uEdge: this.uEdge, uGlow: this.uGlow, uSweep: this.uSweep, uSweepCol: this.uSweepCol, uScan: this.uScan,
      uSdf: U.uSdf,
    };
    pieceShapes().forEach((ps) => {
      const pulse = { value: 0 };
      const uHome = { value: new THREE.Vector2(ps.home.x, ps.home.y) };
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.16, envMap: this.env, envMapIntensity: 0.85 });
      mat.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, shared, { uPulse: pulse, uHome: uHome });
        sh.vertexShader = 'varying vec3 vOP;\nvarying vec3 vON;\nvarying vec3 vWP;\n' + sh.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n  vOP = position; vON = normal; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = PIECE_FS_HEAD + sh.fragmentShader
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + PIECE_ROUGH)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + PIECE_EMISSIVE);
      };
      const mesh = new THREE.Mesh(ps.geo, mat);
      mesh.position.copy(ps.home);
      this.pieces.push(Object.assign({ mesh, mat, pulse, glow: 0 }, ps));
      this.scene.add(mesh);
    });

    // ---- The floor: a mirror (renders the scene once more, at half size) ----
    this.floor = new Reflector(new THREE.PlaneGeometry(260, 260), {
      textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 4,
      shader: { name: 'LettersFloor', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } }, vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS },
    });
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = FLOOR_Y;
    const fm = this.floor.material as THREE.ShaderMaterial;
    const pieceSpots: THREE.Vector3[] = [];
    for (let i = 0; i < 14; i++) pieceSpots.push(new THREE.Vector3(0, 0, 0));
    this.floorU = fm.uniforms;
    Object.assign(this.floorU, {
      uScroll: { value: 0 }, uInt: U.uInt, uTime: U.uTime,
      uGrid: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uShockCol: { value: new THREE.Color() },
      uFogCol: { value: this.fogCol }, uFogDen: { value: 0.013 }, uPieces: { value: pieceSpots },
      uShock: { value: new THREE.Vector2(0, 0) }, uRing: { value: new THREE.Vector2(0, 0) },
    });
    this.scene.add(this.floor);

    // ---- Sky ----
    this.skyU = {
      uHorizon: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
      uTime: U.uTime, uKick: U.uKick, uInt: U.uInt,
    };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 24), new THREE.ShaderMaterial({
      uniforms: this.skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: false,
    }));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // ---- Gates: giant A's, the outline read from the A of logo.ts ----
    const aGeo = letterGeometries({ depth: 1, bevel: 0 })[0];
    const aPoly = outlineOf(aGeo).map(function (q) { return q.multiplyScalar(GATE_PX * 120); });
    aGeo.dispose();
    const gateGeo = new THREE.PlaneGeometry(250 * GATE_PX, 290 * GATE_PX);
    const gateFrag = gateFS(aPoly.length);
    for (let i = 0; i < GATE_N; i++) {
      const u = {
        uPoly: { value: aPoly }, uCol: { value: new THREE.Color() }, uFogCol: { value: this.fogCol }, uAmt: { value: 1 },
        uFlare: { value: 0 }, uTime: U.uTime, uFogDen: { value: 0.013 },
      };
      const m = new THREE.Mesh(gateGeo, new THREE.ShaderMaterial({
        uniforms: u, vertexShader: GATE_VS, fragmentShader: gateFrag, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      // the plane's centre is the logo's middle line; the A's baseline stands on the floor
      m.position.set(0, FLOOR_Y + 120 * GATE_PX, -GATE_GAP * i);
      m.frustumCulled = false;
      this.gates.push(m);
      this.gateU.push(u);
      this.scene.add(m);
    }

    // ---- Beams ----
    const BEAM_LEN = 70;
    const beamGeo = new THREE.ConeGeometry(2.6, BEAM_LEN, 32, 1, true);
    beamGeo.translate(0, -BEAM_LEN / 2, 0);   // apex at the origin, the cone opens along -y
    const beamX = [-16, -10, -4.5, 4.5, 10, 16];
    for (let i = 0; i < beamX.length; i++) {
      const u = { uCol: { value: new THREE.Color() }, uAmt: { value: 0 }, uTime: U.uTime, uLen: { value: BEAM_LEN } };
      const m = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
        uniforms: u, vertexShader: BEAM_VS, fragmentShader: BEAM_FS, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      m.position.set(beamX[i], FLOOR_Y, -20 - Math.abs(beamX[i]) * 0.3);
      m.frustumCulled = false;
      this.beams.push(m);
      this.beamU.push(u);
      this.scene.add(m);
    }

    // ---- Hologram of the word, just behind the pieces ----
    this.ghostU = { uSdf: U.uSdf, uCol: { value: new THREE.Color() }, uAmt: { value: 0.3 }, uTime: U.uTime, uRipple: { value: 0 } };
    this.ghost = new THREE.Mesh(new THREE.PlaneGeometry(12, 4), new THREE.ShaderMaterial({
      uniforms: this.ghostU, vertexShader: GHOST_VS, fragmentShader: GHOST_FS, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.ghost.position.set(0, 0, -DEPTH / 2 - 0.12);
    this.scene.add(this.ghost);

    // ---- Sparks ----
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    const seeds = new Float32Array(SPARKS * 4), orgs = new Float32Array(SPARKS * 4);
    const pts = logoPoints(SPARKS);
    for (let i = 0; i < SPARKS; i++) {
      seeds[i * 4] = R(); seeds[i * 4 + 1] = R(); seeds[i * 4 + 2] = R(); seeds[i * 4 + 3] = R();
      orgs[i * 4] = pts[i * 3]; orgs[i * 4 + 1] = pts[i * 3 + 1]; orgs[i * 4 + 2] = 0; orgs[i * 4 + 3] = i % SLOTS;
    }
    sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    sg.setAttribute('aOrg', new THREE.InstancedBufferAttribute(orgs, 4));
    sg.instanceCount = SPARKS;
    const bx: THREE.Vector4[] = [];
    for (let i = 0; i < SLOTS; i++) bx.push(new THREE.Vector4(0, 0, 0, 1));
    this.sparkU = {
      uT: { value: 0 }, uBT: { value: [-99, -99, -99, -99] }, uBX: { value: bx }, uWidth: { value: 0.022 },
      uHot: { value: new THREE.Color() }, uCool: { value: new THREE.Color() }, uAmt: { value: 1 },
    };
    const sparks = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      uniforms: this.sparkU, vertexShader: SPARK_VS, fragmentShader: SPARK_FS, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    sparks.frustumCulled = false;
    this.scene.add(sparks);

    // ---- Dust ----
    const dg = new THREE.BufferGeometry();
    const dd = new Float32Array(DUST * 4);
    for (let i = 0; i < DUST * 4; i++) dd[i] = R();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    dg.setAttribute('aD', new THREE.BufferAttribute(dd, 4));
    this.dustU = {
      uScrollD: { value: 0 }, uTime: U.uTime, uSize: { value: 0.045 }, uRes: U.uRes,
      uColA: { value: new THREE.Color() }, uColB: { value: new THREE.Color() }, uAmt: { value: 1 }, uHigh: U.uHigh,
    };
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      uniforms: this.dustU, vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    dust.frustumCulled = false;
    dust.layers.set(1); // not in the floor's reflection
    this.scene.add(dust);

    // ---- Lens streak for the lock-in, behind the word and depth-tested: the letters cut it and stand in
    // silhouette against it, so it never sits on a letter ----
    this.flareU = { uCol: { value: new THREE.Color() }, uAmt: { value: 0 } };
    this.flare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.flareU, vertexShader: FLARE_VS, fragmentShader: FLARE_FS, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.flare.frustumCulled = false;
    this.flare.renderOrder = 10;
    this.flare.layers.set(1);
    this.flare.scale.set(30, 2.4, 1);
    this.scene.add(this.flare);

    // ---- Light trails on the floor ----
    const TRAILS = 44;
    const tg = new THREE.InstancedBufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    const ta = new Float32Array(TRAILS * 4);
    for (let i = 0; i < TRAILS; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      ta[i * 4] = side * (7.5 + R() * 16);
      ta[i * 4 + 1] = R();
      ta[i * 4 + 2] = 2 + R() * 7;
      ta[i * 4 + 3] = 1 + Math.floor(R() * 3);   // a whole number, so the wrap of the journey stays seamless
    }
    tg.setAttribute('aT', new THREE.InstancedBufferAttribute(ta, 4));
    tg.instanceCount = TRAILS;
    this.trailU = { uScrollT: { value: 0 }, uCol: { value: new THREE.Color() }, uAmt: { value: 1 } };
    const trails = new THREE.Mesh(tg, new THREE.ShaderMaterial({
      uniforms: this.trailU, vertexShader: TRAIL_VS, fragmentShader: TRAIL_FS, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    trails.frustumCulled = false;
    trails.layers.set(1);
    this.scene.add(trails);

    // ---- Lights ----
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 20, 26, 1.6);
      this.lights.push(l);
      this.scene.add(l);
    }
    this.rim = new THREE.DirectionalLight(0xffffff, 2.5);
    this.rim.position.set(0, 6, -10);
    this.scene.add(this.rim);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.05));
    this.scene.fog = new THREE.FogExp2(0x000000, 0.013);
  }

  enter(): void {
    this.clearVisit();
    this.ch.enter();
  }

  /** What a visit leaves behind, cleared: the edges' flashes, the pops, the shake, the sparks, the camera's pose. */
  private clearVisit(): void {
    for (let i = 0; i < this.pieces.length; i++) { this.pieces[i].pulse.value = 0; this.pieces[i].glow = 0; }
    this.lastVariant = -1;   // a fresh entrance cuts straight to its camera and colours
    this.beamSnap = true;
    this.sweepAt = this.kickAt = -99;
    this.kickRing = 0;
    this.shake = 0;
    for (let i = 0; i < SLOTS; i++) (this.sparkU.uBT.value as number[])[i] = -99;
    for (let i = 0; i < 5; i++) this.pops[i] = 0;
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.floor.getRenderTarget().setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
  }

  private applyRoute(r: number, instant: boolean): void {
    this.route = r;
    if (instant) for (let k = 0; k < ROLES; k++) this.w[k] = ROUTES[r][k].slice();
  }

  private burst(t: number, x: number, halfW: number, amount: number, speed: number): void {
    const bt = this.sparkU.uBT.value as number[];
    const bx = this.sparkU.uBX.value as THREE.Vector4[];
    bt[this.slot] = t;
    bx[this.slot].set(x, halfW, amount, speed);
    this.slot = (this.slot + 1) % SLOTS;
  }

  update(f: Frame): void {
    const a = f.audio || SILENT;
    const dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const t = f.t;
    const beats = f.beats;
    const amp = smooth(0.3, 0.75, a.intensity);      // how hard the choreography goes: ~0 in breakdowns

    // ---- A visit begins ----
    // Whether this is an entrance is the frame's word alone: its own entrance held at its start (own, exit 0,
    // arrive 0, through the hand-over before it) or just begun. Shown again after the page did not show it (its
    // slot's clock ran on), the show only clears what its last visit left (a phrase it is no longer in, a latched
    // turn, a flash, a pop, the shake, the camera's pose): that arms no burst and fires no lock-in.
    const ch = this.ch;
    const mv = ch.mv;
    mv.read(f);
    const away = f.beats - this.lastBeats > 1 + 2 * Math.max(a.dt || 0, 0) * Math.max(a.bpm || 0, 0) / 60;
    this.lastBeats = f.beats;
    if (mv.start || (mv.entering && !ch.inEntrance) || away) { this.clearVisit(); ch.resume(); }

    // ---- Variant: camera, break pattern and colour routing ----
    if (f.variant !== this.lastVariant) {
      const first = this.lastVariant < 0;
      this.lastVariant = f.variant;
      const v = f.variant;
      this.ch.pattern = mod(v, 4);
      this.applyRoute(mod(v, 3), first);
      const cm = mod(v + 1, 4);
      const ct = this.camT;
      if (cm === 0) { ct.yaw = 0; ct.h = 0.35; ct.dist = 12.6; ct.roll = 0; ct.fov = 38; }
      else if (cm === 1) { ct.yaw = 0.36; ct.h = -0.85; ct.dist = 11.8; ct.roll = 0; ct.fov = 40; }
      else if (cm === 2) { ct.yaw = -0.28; ct.h = 4.6; ct.dist = 13.8; ct.roll = 0; ct.fov = 36; }
      else { ct.yaw = -0.4; ct.h = 1.1; ct.dist = 10.8; ct.roll = 0.035; ct.fov = 42; }
      if (first) Object.assign(this.cam, ct);
    }
    // glide the colour routing (~2 beats)
    const kr = 1 - Math.exp(-dt * 1.5);
    for (let k = 0; k < ROLES; k++) {
      const tw = ROUTES[this.route][k], cw = this.w[k];
      cw[0] += (tw[0] - cw[0]) * kr; cw[1] += (tw[1] - cw[1]) * kr; cw[2] += (tw[2] - cw[2]) * kr;
      const A = f.colors.a, Bc = f.colors.b, C = f.colors.c;
      this.roleCol[k].setRGB(A.r * cw[0] + Bc.r * cw[1] + C.r * cw[2], A.g * cw[0] + Bc.g * cw[1] + C.g * cw[2], A.b * cw[0] + Bc.b * cw[1] + C.b * cw[2]);
    }
    const body = this.roleCol[0], edge = this.roleCol[1];

    // ---- The choreography (break, bang, impacts) on the music's clock, and the show's own exit or entrance ----
    ch.step(a, beats, t, dt, f.travel);
    const apart = ch.apart;
    if (ch.impact) {
      this.shake = 1;
      this.burst(t, 0, 99, 0.95, 1.0);
      for (let i = 0; i < this.pieces.length; i++) this.pieces[i].glow = 1;
    }

    // ---- Kicks: the chase, small bursts, rings on the floor ----
    if (a.onKick || (a.onBeat && !a.hasSignal && a.intensity > 0.3)) {
      this.kickAt = t;
      if (apart < 0.15) {
        const li = this.chase;
        this.chase = (this.chase + 1) % 5;
        this.pops[li] = 1;
        this.burst(t, LETTER_CENTERS[li], 0.95, 0.3 * amp, 0.7);
      }
    }
    if (a.onBar) this.sweepAt = beats;
    for (let i = 0; i < 5; i++) this.pops[i] *= Math.exp(-dt * 6);

    // ---- The pieces ----
    const sinceImpact = t - ch.impactAt;
    const spots = this.floorU.uPieces.value as THREE.Vector3[];
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i];
      const m = p.mesh;
      ch.place(p, t, this.pops[p.letter], a.kick, m.position, m.quaternion);
      if (i < spots.length) spots[i].copy(m.position);
      // material: the edges' flash (a kick pop, a lock-in: seen as much as the word is home) and, in an own
      // entrance, its letter's landing
      p.glow = Math.max(p.glow * Math.exp(-dt * 4), this.pops[p.letter] * 0.45 * amp);
      p.pulse.value = Math.max(p.glow * mv.home, mv.lit[p.group]);
      p.mat.color.copy(body).lerp(this.tmpC.setRGB(1, 1, 1), 0.4).multiplyScalar(0.5);
      p.mat.envMapIntensity = 0.85 * (0.15 + 0.85 * mv.chrome);
    }

    // ---- Shared piece-shader values ----
    this.uEdge.value.copy(edge);
    glowNorm(this.uEdge.value, 0.4);
    this.uGlow.value = (0.9 + 0.8 * a.beat * a.intensity + 1.5 * a.dropFlash) * (0.12 + 0.88 * mv.chrome);
    const sw = beats - this.sweepAt;
    this.uSweep.value.set(-9 + sw * 20, sw >= 0 && sw < 1.1 ? (0.55 + 0.45 * amp) * Math.sin(Math.PI * clamp01(sw / 1.1)) * mv.chrome : 0);
    this.uSweepCol.value.copy(f.colors.a).lerp(this.tmpC.setRGB(1, 1, 1), 0.5).multiplyScalar(2.2);
    this.uScan.value.set(1 - clamp01(a.beatPhase), (0.25 + 0.75 * amp) * a.beat * mv.chrome);

    // ---- Hologram ----
    const gu = this.ghostU;
    (gu.uCol.value as THREE.Color).copy(edge);
    glowNorm(gu.uCol.value as THREE.Color, 0.3);
    gu.uAmt.value = 0.1 + 0.32 * clamp01(apart) + 0.35 * Math.exp(-Math.max(0, sinceImpact) * 3) * (sinceImpact >= 0 ? 1 : 0) * mv.home + mv.ghost;
    gu.uRipple.value = 0.4 * a.kick * a.intensity + (sinceImpact >= 0 && sinceImpact < 1 ? 1 - sinceImpact : 0) * mv.home + 0.6 * mv.ghost;

    // ---- Journey: the world streams toward the camera ----
    const fb = clamp01(a.beatPhase);
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * Math.min(1, a.intensity);
    const dist = (mod(f.travel, 4096) + shove) * SPEED;    // world units travelled
    this.floorU.uScroll.value = mod(dist, FLOOR_WRAP);
    this.dustU.uScrollD.value = mod(dist, DUST_LEN);
    this.camClock += dt * (0.3 + 0.7 * clamp01(a.intensity));

    // fog and the sky
    this.fogCol.copy(this.roleCol[6]).multiplyScalar(0.018);
    (this.scene.fog as THREE.FogExp2).color.copy(this.fogCol);
    const su = this.skyU;
    (su.uHorizon.value as THREE.Color).copy(this.roleCol[6]);
    glowNorm(su.uHorizon.value as THREE.Color, 0.25);
    (su.uHorizon.value as THREE.Color).multiplyScalar(0.15 + 0.85 * mv.sky);
    (su.uSun.value as THREE.Color).copy(this.roleCol[7]);
    glowNorm(su.uSun.value as THREE.Color, 0.25);
    (su.uSun.value as THREE.Color).multiplyScalar((0.9 + 0.3 * a.beat * a.intensity) * (0.45 + 0.55 * mv.sky));
    (su.uZenith.value as THREE.Color).copy(f.colors.c);

    // floor
    const fu = this.floorU;
    (fu.uGrid.value as THREE.Color).copy(this.roleCol[5]);
    glowNorm(fu.uGrid.value as THREE.Color, 0.25);
    (fu.uGrid.value as THREE.Color).multiplyScalar(mv.floor);
    (fu.uGlow.value as THREE.Color).copy(this.uEdge.value).multiplyScalar(0.2 + 0.8 * mv.chrome);
    (fu.uShockCol.value as THREE.Color).copy(f.colors.a);
    const sk = t - this.kickAt;
    this.kickRing = sk >= 0 && sk < 1.2 ? 1 : 0;
    (fu.uRing.value as THREE.Vector2).set(1.2 + sk * 14, this.kickRing * Math.exp(-sk * 2.5) * a.intensity * mv.floor * mv.home);
    (fu.uShock.value as THREE.Vector2).set(sinceImpact * 11, sinceImpact >= 0 && sinceImpact < 1.6 ? Math.exp(-sinceImpact * 2.2) * mv.home : 0);

    // gates
    for (let i = 0; i < GATE_N; i++) {
      const g = this.gates[i];
      const z = mod(dist + i * GATE_GAP, GATE_N * GATE_GAP) - (GATE_N - 1) * GATE_GAP + 14;
      g.position.z = z;
      const u = this.gateU[i];
      (u.uCol.value as THREE.Color).copy(this.roleCol[4]);
      glowNorm(u.uCol.value as THREE.Color, 0.28);
      const far = smooth(14 - (GATE_N - 1) * GATE_GAP, 44 - (GATE_N - 1) * GATE_GAP, z);
      u.uAmt.value = far * (0.55 + 0.45 * amp) * mv.gates;
      // a gate flares as it passes the word, and on each kick
      u.uFlare.value = (Math.exp(-Math.abs(z) * 0.4) * 1.3 + a.kick * a.intensity * 0.5) * mv.gates;
    }

    // beams
    const nb = this.beams.length;
    const bp = mod(f.variant, 3);
    for (let i = 0; i < nb; i++) {
      const b = this.beams[i];
      const k = i / (nb - 1) - 0.5;           // -0.5..0.5 across the stage
      const side = k < 0 ? -1 : 1;
      const tc = this.camClock;
      let ang: number;
      if (bp === 0) ang = k * 1.1 + Math.sin(tc * 0.7) * 0.35;                       // a fan that breathes
      else if (bp === 1) ang = side * (0.25 + 0.35 * Math.sin(tc * 1.1 + i * 0.9));  // crossing pairs
      else ang = Math.sin(tc * 0.5 + i * 0.25) * 0.6;                                 // a sweep, all together
      // eased (about a third of a second): the pattern changes on a phrase, and at low intensity no lock-in hides it
      this.beamAng[i] = this.beamSnap ? ang : this.beamAng[i] + (ang - this.beamAng[i]) * (1 - Math.exp(-dt * 3));
      b.rotation.set(0.14 + 0.08 * Math.sin(tc * 0.4 + i), 0, Math.PI + this.beamAng[i]);
      const u = this.beamU[i];
      (u.uCol.value as THREE.Color).copy(i % 2 === 0 ? this.roleCol[2] : this.roleCol[3]);
      glowNorm(u.uCol.value as THREE.Color, 0.3);
      const on = (i + Math.floor(a.beatIndex)) % 3 === 0 ? 1 : 0.45;
      u.uAmt.value = (0.04 + 0.13 * amp * on * (0.5 + 0.5 * a.beat) + 0.15 * a.dropFlash) * mv.beams;
    }
    this.beamSnap = false;

    // sparks and dust
    this.sparkU.uT.value = t;
    (this.sparkU.uHot.value as THREE.Color).copy(f.colors.a);
    (this.sparkU.uCool.value as THREE.Color).copy(edge);
    glowNorm(this.sparkU.uCool.value as THREE.Color, 0.35);
    this.sparkU.uAmt.value = mv.home;   // all of a spark's light, its white too: seen as much as the word is home
    (this.dustU.uColA.value as THREE.Color).copy(f.colors.a).multiplyScalar(0.5);
    (this.dustU.uColB.value as THREE.Color).copy(edge).multiplyScalar(0.5);
    this.dustU.uAmt.value = (0.6 + 0.4 * a.intensity) * (0.35 + 0.65 * mv.floor);

    // the lens streak behind the word, fired by the lock-in
    const fi = sinceImpact >= 0 ? Math.exp(-sinceImpact * 3.5) : 0;
    // parallel to the word (not turned to the camera): behind every letter at any yaw
    this.flare.position.set(0, 0.1, -1.7);
    (this.flareU.uCol.value as THREE.Color).copy(f.colors.a).lerp(this.tmpC.setRGB(1, 1, 1), 0.3);
    this.flareU.uAmt.value = fi * 0.9 * mv.home;
    // trails
    this.trailU.uScrollT.value = mod(dist * 3, 96);
    (this.trailU.uCol.value as THREE.Color).copy(this.roleCol[5]);
    glowNorm(this.trailU.uCol.value as THREE.Color, 0.3);
    this.trailU.uAmt.value = (0.25 + 0.75 * amp) * mv.floor;

    // lights: three faint coloured lights orbit above, a rim light from the halo behind
    for (let i = 0; i < 3; i++) {
      const l = this.lights[i];
      const ph = this.camClock * (0.45 + i * 0.13) + i * 2.1;
      // above the word, so their highlights run along the tops and bevels and never sit on a face as a blob
      l.position.set(Math.sin(ph) * 7, 3.6 + Math.cos(ph * 1.3) * 1.0, 1.5 + Math.cos(ph) * 2.5);
      l.color.copy(i === 0 ? f.colors.a : i === 1 ? f.colors.b : f.colors.c);
      // faint: on metal a point light is only a specular spot, and a strong one blooms into a blob on a letter
      l.intensity = (1.2 + 2 * a.beat * a.intensity + 1.5 * a.dropFlash) * mv.lamps;
    }
    this.rim.color.copy(this.roleCol[7]);
    this.rim.intensity = (2 + 2 * a.beat * a.intensity) * mv.lamps;

    // ---- Camera ----
    const kc = 1 - Math.exp(-dt * 0.9);
    const c = this.cam, ct = this.camT;
    c.yaw += (ct.yaw - c.yaw) * kc; c.h += (ct.h - c.h) * kc; c.dist += (ct.dist - c.dist) * kc;
    c.roll += (ct.roll - c.roll) * kc; c.fov += (ct.fov - c.fov) * kc;
    const tc = this.camClock;
    const yaw = c.yaw + Math.sin(tc * 0.21) * 0.16;
    const h = c.h + Math.sin(tc * 0.17) * 0.35 + 1.0 * mv.drift;
    // the own exit draws back and up from the word coming undone
    let dd = c.dist + Math.sin(tc * 0.13) * 0.8 - a.kick * a.intensity * 0.22 + 3.2 * mv.drift;
    this.shake *= Math.exp(-dt * 7);
    const shake = this.shake * mv.home;
    dd -= shake * 0.35;
    const cam = this.camera;
    cam.position.set(Math.sin(yaw) * dd, h, Math.cos(yaw) * dd);
    cam.position.x += Math.sin(t * 47) * shake * 0.05;
    cam.position.y += Math.cos(t * 39) * shake * 0.05;
    this.look.set(0, 0.1 + (h - 0.4) * 0.05, 0);
    cam.up.set(Math.sin(c.roll * Math.sin(tc * 0.3)), 1, 0).normalize();
    cam.lookAt(this.look);
    const fov = c.fov + 12 * mv.punch;   // a drop's own entrance: wide at the kick, closing as the pieces land
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.sky.position.copy(cam.position);
  }
}

/**
 * Set a glow colour to one brightness, keeping its hue: the white of mono does not flood the frame and the dark
 * accents of red or gold still glow, so all eight palettes balance the same way.
 */
function glowNorm(c: THREE.Color, lum: number): void {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (l < 1e-4) c.setRGB(lum, lum, lum);
  else c.multiplyScalar(lum / l);
}

// Piece shader additions (MeshStandardMaterial + onBeforeCompile)
const PIECE_FS_HEAD = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uEdge, uSweepCol;
uniform vec2 uHome, uSweep, uScan;
uniform float uGlow, uPulse;
varying vec3 vOP;
varying vec3 vON;
varying vec3 vWP;
float pieceHash(float n) { return fract(sin(n) * 43758.5453); }
${SQ}
`;

const PIECE_ROUGH = /* glsl */ `
{
  vec3 pn = normalize(vON);
  float pcap = step(0.985, abs(pn.z));
  float brush = pieceHash(floor(vOP.y * 260.0) + floor(vOP.x * 2.0) * 17.0);
  roughnessFactor = clamp(roughnessFactor + (brush - 0.5) * 0.14 * pcap, 0.05, 1.0);
}`;

const PIECE_EMISSIVE = /* glsl */ `
{
  vec3 n = normalize(vON);
  float an = abs(n.z);
  float cap = step(0.985, an);
  float bev = (1.0 - cap) * step(0.1, an);
  float side = 1.0 - cap - bev;
  // inlay: a line of light inside the face, following the letter's outline (the shared SDF)
  vec2 lp = (vOP.xy + uHome) / 5.0;
  vec2 suv = vec2(lp.x * 0.5 + 0.5, lp.y * 2.0 + 0.5);
  float d = (texture2D(uSdf, suv).r - 0.5) * ${SDF_K.toFixed(5)};
  float aa = max(fwidth(d), 0.002);
  float inlay = 1.0 - smoothstep(0.0, aa * 1.5 + 0.008, abs(d + 0.085));
  float pulse = 1.0 + 2.5 * uPulse;
  totalEmissiveRadiance += uEdge * (bev * 0.45 + cap * inlay * 1.0) * uGlow * pulse;
  // the sides: grooves, and a band of light running front to back on every beat
  float sz = vOP.z / ${DEPTH.toFixed(2)} + 0.5;
  float band = exp(-sq((sz - uScan.x) * 6.0)) * uScan.y;
  float groove = smoothstep(0.8, 1.0, abs(fract(vOP.z * 9.0) - 0.5) * 2.0);
  totalEmissiveRadiance += uEdge * side * (band * 1.2 + groove * 0.05) * pulse;
  // the sweep: a glint that crosses the word on each bar
  float sw = exp(-sq((vWP.x + vWP.y * 0.45 - uSweep.x) * 2.0)) * uSweep.y;
  totalEmissiveRadiance += uSweepCol * sw * (cap * 0.22 + bev * 1.3 + side * 0.15);
}`;
