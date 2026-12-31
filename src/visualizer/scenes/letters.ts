// Letters: it gets up again. The logo as fourteen heavy chrome bars that lie on the floor, stand up, come apart, lock
// together and fly. It tells one story (Frame.story, story.ts), one state per chapter, each of which can hold:
//
//   intro      a dark hall with a wet floor, a giant A of light at its far end. Fourteen bars lie scattered; on the
//              beat one lifts, then another: they start to build the word
//   groove     the word stands, small in the hall. Every kick throws a letter up; it lands as the next one flies. Once in
//              eight phrases the camera goes past it and on down the hall, towards the A, and comes back to it
//   breakdown  the bars let go and hang like slow mirrors, some as big as buildings: each has moved along the line from
//              one point (EYE) and grown as much, so that from there, and only from there, they still are the word. The
//              camera floats round and between them and comes back to that point
//   build      they circle us, faster and faster; letter by letter the word locks together in sparks, A P H E
//   drop       the X lands: the word as wide as the screen, a shock wave heaves the floor's slabs; then the word
//              carries us down the hall and out through the A
//   peak       the open world: giant A gates fly over us on the bar, the bars swap, spin and stack on the beat. Before a
//              phrase the floor's slabs rise as a wall before the word, a meter of the music, and are gone on its first beat
//   outro      the word stays up, its edges cool like hot metal, every kick sends a shiver through the bars; once we look
//              away from it, to the A of light over the water
//
// Before the first drop the story is told in the hall, after it in the open: a second breakdown hangs in the sky.
// Where every bar is, how the stage is lit and where the camera stands are functions of the story and the music's clock
// (Bars, stageFor, shotFor). When the chapter changes, or the deck jumps, what is shown runs over into the new target
// in a few beats, so any chapter can follow any other. The show's own exit and entrance (OwnMove) lie on top.

import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { AudioFrame } from '../audio';
import { Frame, Kind, Moves, U } from '../scene';
import { Chapter, falls, Story, STORY_AT_REST } from '../story';
import { letterGeometries, LETTERS, LETTER_CENTERS, LOGO_WIDTH, logoPoints } from '../logo';
import { LettersHint } from './letters-hint';
import { Base, mod, persp } from './kit';

const DEPTH = 0.9;          // letter thickness (the letters are 2 units tall)
const BEVEL = 0.07;
export const FLOOR_Y = -1.75;
const PIECES = 14;
const X_LETTER = 4;

// The hall: two rows of pillars, frames across their tops, the A at its end
const HALL_X = 25;          // from the middle to a row
const HALL_H = 46;
const HALL_GAP = 16;        // from pillar to pillar
const HALL_ROWS = 9;
const DOOR_Z = -112;
const FAR_Z = -200;         // outside, the next A of light comes up here, on the horizon
const HALL_GONE = 160;      // travelled this far, all of the hall is behind the camera

// The open world
const GATE_N = 10;          // every second one flies only from the second drop on
const GATE_GAP = 16;        // world units between gates (as from row to row of the hall)
const GATE_LOOP = GATE_N * GATE_GAP;
const GATE_BEHIND = 30;     // that far behind the word a gate begins again far ahead
const GATE_PX = 0.186;      // world units per SVG pixel for the gates (the A's notch is then 18 units wide)
const PEAK_SPEED = 8;       // world units a beat: a gate (of the first five) goes through the word on every bar line
/** The distance travelled wraps here: a whole number of every pattern it moves (floor 64, trails 96, slabs 2). */
export const DIST_WRAP = 960;

const SPARKS = 1200;
const SLOTS = 6;            // spark bursts alive at once
const DUST = 1800;
const DUST_LEN = 64;
const DUST_H = 16;
const CHIPS = 420;
const RIPPLES = 8;
const WAVES = 4;
const SLAB = 2;             // the floor's slabs: their size
const WALL_N = 19;          // a wall of them before the word: so many side by side
const WALL_Z = 5;           // how far in front of the word a wall of them rises
const WALL_AT = 32, WALL_EVERY = 64; // the peak's beats it has sunk by, on a phrase line: at the first, and so many after it
const SLABS_X = 34;
const SLABS_Z = 34;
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
const FY = '(' + FLOOR_Y.toFixed(2) + ')'; // the floor's height, for the shaders
const TAU = Math.PI * 2;

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function smooth(e0: number, e1: number, x: number): number { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
function mix(a: number, b: number, x: number): number { return a + (b - a) * x; }
/** Slow away, soft in. */
function glideIn(x: number): number { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); }
/** From rest, faster and faster: it lands at full speed. */
function slam(x: number): number { return Math.pow(clamp01(x), 2.4); }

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
/** A fixed random number for a whole number (0..1). */
function hash(n: number): number { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

/** A silent audio frame, for an update() that arrives before any audio. */
const SILENT: AudioFrame = {
  time: 0, dt: 0, bpm: 0, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
  bass: 0, mid: 0, high: 0, level: 0, intensity: 0, dropFlash: 0, build: 0, micState: 'off', hasSignal: false,
  locked: false, confidence: 0, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false,
  onBreakdown: false, onBuild: false,
};

// ---------------------------------------------------------------------------------------------------------------------
// Shaders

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

/**
 * What a mirror sees from a point of the stage: the light wall behind the audience and the tubes overhead, the hall's
 * pillars and the A at its end, the open sky's horizon and halo. Boxed to the hall, so it slides over a bar as the bar
 * moves. r: the mirror's roughness (0 sharp).
 */
const LIGHT = /* glsl */ `
uniform vec3 uHorizon, uSun, uKeyCol, uStripCol, uDoorCol, uFogCol;
uniform float uOpen, uKey, uStrip, uDoor, uDoorZ, uHallD, uHallUp, uSlide, uSkyL, uFogDen;
vec3 lightFrom(vec3 ro, vec3 rd, float r) {
  vec3 c = uKeyCol * uKey * (0.012 + 0.03 * max(rd.y, 0.0));
  if (rd.z > 0.03) {
    float t = max((38.0 - ro.z) / rd.z, 0.0);
    vec2 q = ro.xy + rd.xy * t;
    float w = 0.8 + r * t * 0.4;
    float x = abs(mod(q.x + uSlide, 17.0) - 8.5);
    float tube = exp(-sq(x / w)) * min(1.0, 1.1 / w);
    float band = smoothstep(-8.0, 3.0, q.y) * (1.0 - smoothstep(15.0, 36.0, q.y));
    float soft = exp(-sq((q.y - 10.0) / 10.0)) * exp(-sq(q.x / 40.0));
    c += uKeyCol * uKey * (tube * band * 1.5 + soft * 0.42);
  }
  if (rd.y > 0.03) {
    float t = max((28.0 - ro.y) / rd.y, 0.0);
    vec2 q = ro.xz + rd.xz * t;
    float w = 0.9 + r * t * 0.4;
    float tube = exp(-sq((abs(q.x) - 7.0) / w));
    float rib = exp(-sq((abs(fract((q.y - uHallD) / 16.0) - 0.5) * 16.0 - 8.0) / w));
    c += uKeyCol * uKey * (tube * 1.7 + rib * 0.5) * min(1.0, 1.1 / w) * exp(-t * 0.014);
  }
  if (uHallUp > 0.01 && abs(rd.x) > 0.03) {
    float t = max(((rd.x > 0.0 ? ${(HALL_X - 2).toFixed(1)} : ${(2 - HALL_X).toFixed(1)}) - ro.x) / rd.x, 0.0);
    vec3 q = ro + rd * t;
    float z = q.z - uHallD;
    float w = 0.22 + r * t * 0.3;
    float cell = abs(fract((z - 8.0) / ${HALL_GAP.toFixed(1)}) - 0.5) * ${HALL_GAP.toFixed(1)};
    float in_ = step(${(DOOR_Z + 4).toFixed(1)}, z) * step(z, 30.0) * step(${FY}, q.y) * (1.0 - smoothstep(${(HALL_H * 0.5).toFixed(1)}, ${HALL_H.toFixed(1)}, q.y / max(uHallUp, 0.01)));
    c += uStripCol * uStrip * exp(-sq(cell / w)) * min(1.0, 0.3 / w) * 2.2 * in_ * exp(-t * 0.012);
  }
  if (uDoor > 0.001 && rd.z < -0.03) {
    float t = (uDoorZ - ro.z) / rd.z;
    if (t > 0.0) {
      vec2 q = vec2(abs(ro.x + rd.x * t), ro.y + rd.y * t - ${FY}) / ${(240 * GATE_PX).toFixed(2)};
      float w = 0.02 + r * 0.5;
      float a = (1.0 - smoothstep(-w, w, q.x - 0.4375 * (1.0 - q.y))) * smoothstep(-w, w, q.x - 0.201 * (1.0 - q.y / 0.6)) * smoothstep(-w, w, q.y);
      c += uDoorCol * uDoor * a * 0.9;
    }
  }
  float el = abs(rd.y);
  float ang = acos(clamp(dot(rd, vec3(0.0, 0.0499, -0.9988)), -1.0, 1.0));
  c += uOpen * uSkyL * (uHorizon * (exp(-el * (90.0 / (1.0 + 20.0 * r))) * 0.9 + exp(-el * 9.0) * 0.1) + uSun * (exp(-ang * 7.0) * 0.6 + exp(-ang * 2.2) * 0.05));
  return c;
}
vec3 fogged(vec3 c, float dist) { return mix(uFogCol, c, exp(-sq(uFogDen * dist))); }
`;

/** Lines of a grid of cells of a size, faded out where they would alias. */
const GRID = /* glsl */ `
float gridLine(vec2 p, float cell, float w) {
  vec2 g = abs(fract(p / cell - 0.5) - 0.5) * cell;
  vec2 fw = fwidth(p);
  vec2 l = 1.0 - smoothstep(vec2(w), vec2(w) + fw * 1.5 + 1e-5, g);
  l *= 1.0 - smoothstep(0.15 * cell, 0.5 * cell, fw);
  return max(l.x, l.y);
}
`;

// ---- The bars -------------------------------------------------------------------------------------------------------

const PIECE_VS = /* glsl */ `
varying vec3 vOP;
varying vec3 vON;
varying vec3 vWP;
varying vec3 vWN;
void main() {
  vOP = position; vON = normal;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vWN = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/** The bars as boxes, for what one bar sees of the others: the A is two, each stroke of the X one. */
const BOXES = PIECES + 1;

const PIECE_FS = /* glsl */ `
#define BOXES ${BOXES}
uniform vec4 uBP[BOXES];   // centre, scale
uniform vec4 uBQ[BOXES];   // the turn from the world to the box
uniform vec4 uBH[BOXES];   // half its size (unscaled), its edges' flash
uniform vec2 uPoly[6];     // the bar's outline about its centre
uniform vec2 uMate[6];     // the other stroke of the X, about this one's centre
uniform vec3 uBody, uEdge, uSweepCol, uWinCol, uGridCol;
uniform vec2 uHome, uSweep, uScan;
uniform float uSelf, uPair, uPulse, uGlow, uWin, uFilled, uHeat, uTime, uScroll, uGridL;
uniform vec2 uChill;
varying vec3 vOP;
varying vec3 vON;
varying vec3 vWP;
varying vec3 vWN;
${SQ}
${NOISE}
${LIGHT}
${GRID}
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float sdPoly(vec2 p, vec2 v[6]) {
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  for (int i = 0; i < 6; i++) {
    int j = i == 0 ? 5 : i - 1;
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-8), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
/** What the mirror shows: another bar with its glowing edges, the floor, or the stage's light. */
vec3 seen(vec3 ro, vec3 rd, float r) {
  float best = rd.y < -1e-3 ? max((${FY} - ro.y) / rd.y, 0.0) : 1e6;
  int id = -1;
  vec3 bn = vec3(0.0), bl = vec3(0.0);
  for (int i = 0; i < BOXES; i++) {
    float owner = i < 2 ? 0.0 : float(i - 1);
    if (abs(owner - uSelf) < 0.5) continue;
    vec3 rel = ro - uBP[i].xyz;
    float R = length(uBH[i].xyz) * uBP[i].w;
    float bb = dot(rel, rd);
    if (dot(rel, rel) - bb * bb > R * R) continue;      // the ray passes its ball by
    vec3 o = qrot(uBQ[i], rel) / uBP[i].w;
    vec3 d = qrot(uBQ[i], rd) / uBP[i].w;
    d = vec3(abs(d.x) < 1e-5 ? 1e-5 : d.x, abs(d.y) < 1e-5 ? 1e-5 : d.y, abs(d.z) < 1e-5 ? 1e-5 : d.z);
    vec3 m = 1.0 / d;
    vec3 n = m * o, k = abs(m) * uBH[i].xyz;
    vec3 t1 = -n - k, t2 = -n + k;
    float tN = max(max(t1.x, t1.y), t1.z), tF = min(min(t2.x, t2.y), t2.z);
    if (tN > tF || tN < 0.002 || tN > best) continue;
    best = tN; id = i;
    bn = -sign(d) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
    bl = o + d * tN;
  }
  vec3 p = ro + rd * best;
  if (id >= 0) {
    vec4 qi = vec4(-uBQ[id].xyz, uBQ[id].w);
    vec3 n = qrot(qi, bn);
    vec3 c = lightFrom(p, reflect(rd, n), r + 0.12) * uBody * 0.6;
    vec3 e = uBH[id].xyz - abs(bl);
    float ed = max(e.x + e.y + e.z - max(max(e.x, e.y), e.z) - min(min(e.x, e.y), e.z), 0.0);
    float w = 0.02 + r * best * 0.25 / uBP[id].w;
    float line = exp(-sq(ed / w)) * 0.9 + exp(-sq((ed - 0.11) / w)) * 0.7 * step(0.5, abs(bn.z));
    c += uEdge * uGlow * line * min(1.0, 0.035 / w) * (1.0 + 1.5 * uBH[id].w) * 1.4;
    return fogged(c, best);
  }
  // the floor below and the stage's light above run into each other about the horizon, or a flat face at the eye's height
  // would tear where its scratches tip the mirror over it
  float soft = 0.03 + 0.6 * r;
  float down = 1.0 - smoothstep(-soft, soft, rd.y);
  vec3 above = down < 1.0 ? lightFrom(ro, rd, r) : vec3(0.0);
  if (down <= 0.0) return above;
  float t = min(max((${FY} - ro.y) / min(rd.y, -0.004), 0.0), 500.0);
  p = ro + rd * t;
  vec3 c = lightFrom(p, vec3(rd.x, abs(rd.y), rd.z), r + 0.1) * 0.45;
  vec2 g = abs(fract(vec2(p.x, p.z - uScroll) / 4.0 - 0.5) - 0.5) * 4.0;
  float w = 0.05 + r * t * 0.3;
  c += uGridCol * uGridL * (exp(-sq(g.x / w)) + exp(-sq(g.y / w))) * min(1.0, 0.06 / w) * 0.5;
  return mix(above, fogged(c, t), down);
}
void main() {
  vec3 n = normalize(vON);
  vec3 N = normalize(vWN);
  vec3 toCam = cameraPosition - vWP;
  float dist = max(length(toCam), 1e-3);
  vec3 V = toCam / dist;
  float an = abs(n.z);
  float cap = step(0.985, an);
  float bev = (1.0 - cap) * step(0.1, an);
  float side = 1.0 - cap - bev;

  // The face: brushed along its length, a line of light let into it along its outline, a groove on both sides of it
  float d = sdPoly(vOP.xy, uPoly);
  float px = max(fwidth(vOP.x) + fwidth(vOP.y), 1e-5);      // a pixel, in the bar's own units
  float aa = max(fwidth(d), 1e-4);
  float mate = uPair > 0.0 ? smoothstep(-0.1 - aa, -0.1 + aa, sdPoly(vOP.xy, uMate)) : 1.0;
  float open_ = mix(1.0, mate, uPair);                      // where the strokes of a whole X cross, no line
  float in1 = abs(d + 0.085);
  float inlay = (1.0 - smoothstep(0.009, 0.009 + aa * 1.5, in1)) * open_ * cap;
  float halo = exp(-in1 * 26.0) * open_ * cap;
  float groove = (1.0 - smoothstep(0.022, 0.022 + aa * 1.5, in1)) * (1.0 - inlay) * open_ * cap;
  float inner = cap * (1.0 - smoothstep(-0.12 - aa * 2.0, -0.12, d));
  // brushed steel: fine scratches across the light, gone where they are finer than a pixel
  float fine = 1.0 - smoothstep(0.002, 0.012, px);
  float scratch = (vnoise(vec2(vOP.x * 3.0, vOP.y * 210.0)) - 0.5) * fine + (vnoise(vec2(vOP.x * 1.3 + 7.0, vOP.y * 46.0)) - 0.5) * (1.0 - smoothstep(0.01, 0.05, px));

  // The flanks: plates, seams and rows of tiny lit windows, so a bar as big as a building looks like one
  vec2 tang = abs(n.x) + abs(n.y) > 1e-4 ? normalize(vec2(-n.y, n.x)) : vec2(1.0, 0.0);
  vec2 sp = vec2(dot(vOP.xy, tang) + 3.0, vOP.z + 3.0);
  vec2 cell = vec2(0.29, 0.18);
  vec2 ci = floor(sp / cell), cf = fract(sp / cell);
  float plate = lh(ci + floor(uSelf) * 7.0 + 3.0);
  vec2 ce = min(cf, 1.0 - cf) * cell;
  float seam = (1.0 - smoothstep(0.003, 0.003 + px * 1.5, min(ce.x, ce.y))) * (1.0 - smoothstep(0.02, 0.08, px));
  vec2 wc = vec2(0.0207, 0.012);
  vec2 wi = floor(sp / wc), wf = fract(sp / wc);
  float wr = lh(wi + 11.0 + floor(uSelf) * 3.0);
  float pane = smoothstep(0.12, 0.2, wf.x) * smoothstep(0.12, 0.2, 1.0 - wf.x) * smoothstep(0.28, 0.4, wf.y) * smoothstep(0.28, 0.4, 1.0 - wf.y);
  float storey = 0.25 + 0.75 * lh(vec2(floor(wi.x / 5.0) + floor(uSelf) * 5.0, wi.y));          // whole runs of a floor are lit together
  float lit = step(1.0 - uFilled * (0.3 + 0.4 * step(0.6, storey)), wr) * (0.25 + 0.75 * lh(wi + 29.0)) * (0.85 + 0.15 * sin(uTime * (0.4 + wr) + wr * 50.0));
  float wfade = 1.0 - smoothstep(0.35, 1.1, px / wc.y);
  float upright = 1.0 - 0.9 * step(0.7, abs(n.y));                                              // roofs have few
  float win = mix(0.09 * uFilled, pane * lit, wfade) * step(0.38, plate) * side * upright * (1.0 - seam);
  float vent = step(plate, 0.2) * side * (1.0 - smoothstep(0.004, 0.012, px)) * smoothstep(0.3, 0.6, abs(fract(sp.y / 0.011) - 0.5) * 2.0);
  // the faces carry a few plates too, seen only from close by
  vec2 cc = vOP.xy + uHome + 9.0;
  vec2 ce2 = abs(fract(cc / vec2(0.41, 0.137)) - 0.5) * vec2(0.41, 0.137);
  float close = 1.0 - smoothstep(0.004, 0.012, px);
  float faceSeam = (1.0 - smoothstep(0.0015, 0.0015 + px, min(0.205 - ce2.x, 0.0685 - ce2.y))) * inner * close;
  float faceWin = pane * step(0.965, wr) * inner * close;

  vec3 bent = normalize(N + vec3(0.0, 1.0, 0.0) * scratch * 0.045 * cap + (lh(ci + 5.0) - 0.5) * 0.012 * side * V);
  vec3 R = reflect(-V, bent);
  float rough = cap * (0.05 + 0.05 * abs(scratch)) + side * (0.05 + 0.05 * plate) + bev * 0.02;
  vec3 refl = min(seen(vWP + N * 0.004, R, rough), vec3(5.0));
  float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  vec3 col = refl * mix(uBody, vec3(1.0), fr);
  col *= 1.0 - 0.75 * groove - 0.6 * seam * side - 0.5 * faceSeam;
  col *= (1.0 - 0.10 * side * plate) * (1.0 - 0.55 * vent);

  // Light of its own. Hot metal that cools (uHeat) glows in patches, and a shiver runs its light along the word (uChill)
  float patch_ = 1.0 - uHeat * (0.75 - 1.1 * vnoise((vOP.xy + uHome) * 2.6 + vec2(uTime * 0.13, -uTime * 0.09)));
  float pulse = 1.0 + 1.5 * uPulse;
  float along = vWP.x * 0.2;
  float chill = uChill.y * exp(-sq(along + 1.0 - uChill.x * 2.9) * 9.0);
  vec3 e = uEdge * uGlow * pulse * max(patch_, 0.08) * (1.0 + 3.0 * chill);
  col += e * (bev * 0.5 + inlay * 1.35 + halo * 0.07);
  float sz = vOP.z / ${DEPTH.toFixed(2)} + 0.5;
  col += e * side * exp(-sq((sz - uScan.x) * 6.0)) * uScan.y * 0.9;
  col += uWinCol * uWin * (win * 1.5 + faceWin * 1.2) * (1.0 + 1.2 * uPulse);
  // a glint that crosses the word on each bar
  float sw = exp(-sq((vWP.x + vWP.y * 0.45 - uSweep.x) * 2.0)) * uSweep.y;
  col += uSweepCol * sw * (cap * 0.2 + bev * 1.3 + side * 0.15);
  col = min(max(col, vec3(0.0)), vec3(24.0));               // (a NaN is lost here too: max(NaN, 0) is 0)
  gl_FragColor = vec4(fogged(col, dist), 1.0);
}`;

// ---- The floor ------------------------------------------------------------------------------------------------------

/** Wet black mirror floor: streaky reflection, puddles, a scrolling grid, rings of water, glow under the bars, the shock. */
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
uniform float uScroll, uInt, uTime, uCalm;
uniform vec3 uGrid, uGlowCol, uShockCol, uFogCol;
uniform vec4 uPieces[${PIECES}];
uniform vec4 uRip[${RIPPLES}];   // rings of water: where (x, z), how old (s), how strong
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
${GRID}
void main() {
  vec3 V = cameraPosition - vWP;
  float dist = max(length(V), 1e-4);
  V /= dist;
  vec2 fp = vWP.xz;
  vec2 sp = vec2(fp.x, fp.y - uScroll);          // floor coordinates that travel with the world
  // Puddles: some of the floor is a clean mirror, some is wet asphalt
  float pud = smoothstep(0.38, 0.62, fbmT(sp * ${FLOOR_NOISE[0].scale.toFixed(4)} + 3.7, ${cellsPerWrap(0)}));
  pud = mix(pud, 1.0, uCalm * 0.7);
  float grain = vnoiseT(sp * ${FLOOR_NOISE[1].scale.toFixed(4)}, ${cellsPerWrap(1)});
  // Ripples bend the reflection a little, and so does every ring that runs out from where a bar touched the water
  vec2 rip = vec2(vnoiseT(sp * ${FLOOR_NOISE[2].scale.toFixed(4)} + uTime * 0.15, ${cellsPerWrap(2)}),
                  vnoiseT(sp * ${FLOOR_NOISE[2].scale.toFixed(4)} + 7.1 - uTime * 0.12, ${cellsPerWrap(2)})) - 0.5;
  float ringL = 0.0;
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 rp = uRip[i];
    if (rp.w <= 0.0 || rp.z > 2.6) continue;
    vec2 q = fp - rp.xy;
    float r = max(length(q), 1e-3);
    float front = 0.25 + rp.z * 3.4;
    float w = exp(-sq((r - front) * 2.4)) * rp.w * exp(-rp.z * 1.5);
    float wave = sin((r - front) * 11.0);
    rip += q / r * wave * w * 2.6;
    ringL += w * max(wave, 0.0);
  }
  vec4 uv = vUv;
  uv.xy += rip * (0.012 - 0.008 * pud) * uv.w;
  // Streaky wet reflection: a vertical blur in screen space, wider on the asphalt than in the puddles
  float bl = mix(0.022, 0.005, pud) * uv.w;
  vec3 refl = texture2DProj(tDiffuse, uv).rgb * 0.24;
  refl += texture2DProj(tDiffuse, uv + vec4(0.0, bl * 0.35, 0.0, 0.0)).rgb * 0.19;
  refl += texture2DProj(tDiffuse, uv - vec4(0.0, bl * 0.35, 0.0, 0.0)).rgb * 0.19;
  refl += texture2DProj(tDiffuse, uv + vec4(bl * 0.06, bl, 0.0, 0.0)).rgb * 0.13;
  refl += texture2DProj(tDiffuse, uv - vec4(bl * 0.06, bl, 0.0, 0.0)).rgb * 0.13;
  refl += texture2DProj(tDiffuse, uv + vec4(0.0, bl * 1.8, 0.0, 0.0)).rgb * 0.06;
  refl += texture2DProj(tDiffuse, uv - vec4(0.0, bl * 1.8, 0.0, 0.0)).rgb * 0.06;
  float fres = 0.12 + 0.88 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
  vec3 col = refl * fres * mix(0.35, 0.9, pud);
  col += vec3(0.004 + grain * 0.006) * (1.0 - pud) * (1.0 - 0.6 * uCalm);
  // Grid, travelling with the world; a ring runs out from the word on every kick
  float rr = length(vec2(fp.x * 0.42, fp.y));
  float ring = exp(-sq((rr - uRing.x) * 1.6)) * uRing.y;
  float shockD = length(max(abs(fp) - vec2(5.2, 0.55), 0.0));
  float shock = exp(-sq((shockD - uShock.x) * 1.1)) * uShock.y;
  float lines = gridLine(sp, 1.0, 0.012) * 0.03 + gridLine(sp, 4.0, 0.025) * 0.14;
  col += uGrid * lines * (0.35 + 0.65 * uInt) * (1.0 + 5.0 * ring + 8.0 * shock) * (1.0 - 0.5 * pud);
  // Light pooled under the bars by their glowing edges
  float g = 0.0;
  for (int i = 0; i < ${PIECES}; i++) {
    vec4 pp = uPieces[i];
    vec2 q = fp - pp.xz;
    float h = max(pp.y - ${FY}, 0.2);
    g += exp(-dot(q, q) / ((0.35 + h * 0.9) * pp.w * pp.w)) / (1.0 + h * 1.2);
  }
  col += uGlowCol * (g * 0.12 + ringL * 0.35);
  col += uShockCol * shock * 0.55;
  // Haze toward the horizon
  float fog = 1.0 - exp(-sq(uFogDen * dist));
  col = mix(col, uFogCol, fog);
  gl_FragColor = vec4(col, 1.0);
}`;

/** The floor's slabs, seen where a shock wave heaves them out of it: a wave runs out from the word and they stand up in it. */
const SLAB_VS = /* glsl */ `
attribute vec3 aCell;             // where on the floor (x, z), and which row
uniform vec4 uWave[${WAVES}];     // how far out it is, how high, how wide, unused
uniform float uShiftZ, uRow, uNear;  // (uNear: how high they may stand in front of the word)
//      // how far the way has pushed the rows on, less than a slab, and by how many slabs
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying float vLift;
${SQ}
float own(vec2 id) { vec3 p3 = fract(vec3(id.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float lift(vec2 p, float rnd) {
  float d = length(max(abs(p) - vec2(4.2, 0.4), 0.0));
  float h = 0.0;
  for (int i = 0; i < ${WAVES}; i++) h += uWave[i].y * exp(-sq((d - uWave[i].x - rnd * 0.9) / uWave[i].z));
  // low between us and the word, so they never stand in front of it
  float front = smoothstep(-1.0, 1.0, p.y) * (1.0 - smoothstep(9.0, 22.0, abs(p.x)));
  return min(h * (0.55 + 0.9 * rnd), mix(9.0, uNear, front)) * smoothstep(0.3, 3.0, d);
}
void main() {
  vec2 c = vec2(aCell.x, aCell.y + uShiftZ);
  float rnd = own(vec2(aCell.x, mod(aCell.z - uRow, ${(DIST_WRAP / SLAB).toFixed(1)})));   // the slab's own, wherever the way has taken it
  float h = lift(c, rnd);
  vLift = h;
  if (h < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vWP = vec3(0.0); vN = vec3(0.0, 1.0, 0.0); vL = vec3(0.0); return; }
  // it tips with the slope of the wave
  vec2 sl = (vec2(lift(c + vec2(0.5, 0.0), rnd), lift(c + vec2(0.0, 0.5), rnd)) - h) * 1.1;
  sl = clamp(sl, -0.55, 0.55);
  vec3 up = normalize(vec3(-sl.x, 1.0, -sl.y));
  vec3 ax = normalize(vec3(1.0, sl.x, 0.0));
  vec3 az = cross(ax, up);
  vec3 q = position * vec3(${(SLAB * 0.97).toFixed(3)}, 0.7, ${(SLAB * 0.97).toFixed(3)}) - vec3(0.0, 0.35, 0.0);
  vec3 wp = vec3(c.x, ${FY} + h, c.y) + ax * q.x + up * q.y + az * q.z;
  vWP = wp; vL = position;
  vN = ax * normal.x + up * normal.y + az * normal.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

/** A wall of the floor's slabs: columns that stand up out of it between us and the word, and sink again. */
const WALL_VS = /* glsl */ `
attribute vec3 aCol;              // where (x), how late it rises, how high
uniform float uRise, uBeatK;      // how far the wall has risen; the kick, in its columns
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying float vLift;
void main() {
  float up = smoothstep(aCol.y * 0.55, aCol.y * 0.55 + 0.45, uRise), h = up * (aCol.z + 0.5 * uBeatK * fract(aCol.z * 7.3));
  vLift = h; vL = position; vN = normal;
  vWP = vec3(aCol.x + position.x * ${(SLAB * 0.97).toFixed(3)}, ${FY} - 0.02 + (position.y + 0.5) * h, ${WALL_Z.toFixed(1)} + position.z * ${(SLAB * 0.97).toFixed(3)});
  gl_Position = h < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWP, 1.0);
}`;

const SLAB_FS = /* glsl */ `
uniform vec3 uShockCol, uBody;
uniform vec4 uMeter;              // a wall's columns are a meter: how high the lows, the mids and the highs stand in it, and the beat (under 0: a slab, no meter)
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying float vLift;
${SQ}
${NOISE}
${LIGHT}
float own1(float x) { return fract(sin(x * 12.9898 + 4.1) * 43758.5453); }
void main() {
  vec3 N = normalize(vN);
  vec3 toCam = cameraPosition - vWP;
  float dist = max(length(toCam), 1e-3);
  vec3 V = toCam / dist;
  float top = step(0.499, vL.y);
  float fr = 0.12 + 0.88 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
  vec3 col = lightFrom(vWP, reflect(-V, N), 0.12) * fr * uBody * (0.7 + 0.5 * vnoise(vWP.xz * 3.0));
  float on = smoothstep(0.02, 0.5, vLift);
  // light from under the floor: a line along the top's rim, and it climbs the flanks
  vec2 e = 0.5 - abs(vL.xz);
  float px = fwidth(vL.x) + fwidth(vL.z) + 1e-4;
  float rim = 1.0 - smoothstep(0.012, 0.012 + px * 1.5, min(e.x, e.y));
  if (uMeter.w < 0.0) col += uShockCol * on * (top * rim * 0.8 + (1.0 - top) * (0.05 + 0.7 * sq(clamp(0.5 - vL.y, 0.0, 1.0))));
  else {
    // its edges are drawn in light, and rungs of it climb with the music
    float up = (vL.y + 0.5) * vLift, py = fwidth(up) + 1e-4, side = 0.5 - max(abs(vL.x) * abs(N.z), abs(vL.z) * abs(N.x)), ps = fwidth(side) + 1e-4;
    float edge = max(1.0 - smoothstep(0.012, 0.012 + 1.5 * ps, side), 1.0 - smoothstep(0.03, 0.03 + 1.5 * py, vLift - up)) * (1.0 - top);
    float rung = smoothstep(0.10 - py, 0.10 + py, abs(fract(up * 3.0) - 0.5)) * smoothstep(0.08, 0.08 + ps, side) * abs(N.z);
    float at = clamp(vWP.x / 14.0, -1.0, 1.0), own = own1(floor(vWP.x * 0.5 + 0.5));
    float band = at < 0.0 ? mix(uMeter.y, uMeter.x, -at) : mix(uMeter.y, uMeter.z, at);
    float level = vLift * clamp(0.16 + (0.28 + 0.44 * own) * band + 0.2 * uMeter.w * (0.4 + 0.6 * own), 0.0, 0.97);
    col += uShockCol * on * (max(edge, top * rim) * 0.8 + rung * (1.0 - smoothstep(level - 0.3, level + 0.3, up)) * mix(0.32, 0.18, up / vLift) + 0.04 * (1.0 - top));
  }
  gl_FragColor = vec4(fogged(col, dist), 1.0);
}`;

// ---- The hall -------------------------------------------------------------------------------------------------------

/** Pillars in two rows with a slit of light in each, and the frames across their tops. They stand up out of the floor. */
const HALL_VS = /* glsl */ `
attribute vec4 aPos;    // x, y of the foot, z, the row (0 nearest)
attribute vec3 aSize;
uniform float uHallD, uHallUp;
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying vec2 vRow;      // the row, 1 for a pillar and 0 for a frame
void main() {
  vec3 q = (position + vec3(0.0, 0.5, 0.0)) * aSize;
  float pillar = step(aPos.y, 0.0);
  vL = q; vN = normal; vRow = vec2(aPos.w, pillar);
  vec3 wp = vec3(aPos.x + q.x, ${FY} + (aPos.y + q.y - (1.0 - uHallUp) * ${(HALL_H + 3).toFixed(1)}), aPos.z + q.z + uHallD);
  vWP = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (uHallUp < 0.005) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const HALL_FS = /* glsl */ `
uniform vec3 uWordCol;
uniform float uWord, uDoorZ, uChaseAt, uChase, uStrip, uDoor, uFogDen, uLit;
uniform vec3 uStripCol, uDoorCol, uFogCol;
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying vec2 vRow;
${SQ}
${NOISE}
void main() {
  if (vWP.y < ${FY} - 0.02) discard;
  vec3 N = normalize(vN);
  vec3 toCam = cameraPosition - vWP;
  float dist = max(length(toCam), 1e-3);
  float px = max(fwidth(vWP.y) + fwidth(vL.z) + fwidth(vL.x), 1e-4);
  // dark cast concrete: broad stains, fine pores, the seams of its boards
  vec2 sp = abs(N.x) > 0.5 ? vL.zy : vL.xy;
  float stain = fbm(vec2(sp.x * 0.5 + vRow.x * 3.1, sp.y * 0.11));
  float pore = mix(0.5, vnoise(sp * 7.0), 1.0 - smoothstep(0.06, 0.25, px));
  float board = 1.0 - smoothstep(0.02, 0.02 + px, abs(fract(sp.y / 3.0) - 0.5) * 3.0);
  float alb = (0.45 + 0.6 * stain) * (0.8 + 0.4 * pore) * (1.0 - 0.6 * board);
  // lit by the A at the hall's end, by the word, by its own slit
  vec3 toDoor = vec3(0.0, 14.0, uDoorZ) - vWP;
  vec3 dd = toDoor / max(length(toDoor), 1e-3);
  float fall = 1.0 / (1.0 + dot(toDoor, toDoor) * 0.0006);
  vec3 col = uDoorCol * uDoor * max(dot(N, dd), 0.0) * fall * 0.5;
  vec3 toWord = vec3(0.0, 0.2, 0.6) - vWP;
  float wd = max(length(toWord), 1e-3);
  col += uWordCol * uWord * max(dot(N, toWord / wd), 0.0) * 14.0 / (60.0 + wd * wd);
  col *= alb;
  // the slit: on the face that looks into the hall, up the middle; a frame has it along its underside
  float inward = max(-sign(vWP.x) * N.x, 0.0) * vRow.y;
  float under = max(-N.y, 0.0) * (1.0 - vRow.y);
  float off = abs(vL.z);
  float level = uStrip * (0.25 + 1.6 * uChase * exp(-sq((vRow.x - uChaseAt) * 0.9))) * (1.0 - smoothstep(uLit, uLit + 1.0, vRow.x));
  float core = 1.0 - smoothstep(0.10, 0.10 + px, off);
  float hot = (1.0 - smoothstep(${(HALL_H * 0.45).toFixed(1)}, ${(HALL_H * 0.98).toFixed(1)}, vL.y)) * vRow.y + (1.0 - vRow.y) * 0.6;
  float dash = mix(0.75, step(0.06, fract(vL.y / 1.5)), 1.0 - smoothstep(0.1, 0.5, px));
  col += uStripCol * level * (inward + under) * (core * 2.4 * dash + exp(-off * 2.6) * 0.16) * hot;
  // light spilled on the returns of the pillar beside the slit
  col += uStripCol * level * (1.0 - inward) * vRow.y * exp(-(2.0 + sign(vWP.x) * vL.x) * 1.4) * 0.05 * hot;
  float mist = exp(-(vWP.y - ${FY}) * 0.35);
  col = mix(col, uFogCol * 2.0, mist * 0.35);
  gl_FragColor = vec4(mix(uFogCol, col, exp(-sq(uFogDen * 0.75 * dist))), 1.0);
}`;

// ---- The open world -------------------------------------------------------------------------------------------------

/** The sky: a dark gradient, a horizon that glows, a halo with light shafts behind the word, clouds, stars. */
const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FS = /* glsl */ `
uniform vec3 uHorizon, uSun, uZenith, uFogCol;
uniform float uTime, uKickL, uSkyL, uOpen, uStars;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float lvl = uOpen * uSkyL;
  vec3 col = uFogCol * (1.0 - smoothstep(0.0, 0.35, h)) * 0.8;
  col += lvl * mix(uHorizon * 0.012, uZenith * 0.003, smoothstep(0.0, 0.4, h));
  // the horizon: a thin hot line over a soft band
  col += lvl * uHorizon * (exp(-abs(h) * 140.0) * 0.55 + exp(-abs(h) * 22.0) * 0.06);
  // Clouds: thin dark layers, lit near the horizon and round the halo
  vec2 cp = d.xz / (abs(h) + 0.12);
  float cl = fbm(cp * 0.9 + vec2(uTime * 0.01, 0.0));
  float cl2 = fbm(cp * 2.3 + vec2(-uTime * 0.016, 3.0));
  vec3 sd = normalize(vec3(0.0, 0.05, -1.0));
  float c = clamp(dot(d, sd), -1.0, 1.0);
  float ang = acos(c);
  float body = smoothstep(0.42, 0.8, cl + 0.25 * cl2 - 0.1);
  col += lvl * (uHorizon * 0.035 * (1.0 - smoothstep(0.1, 0.45, h)) + uSun * 0.10 * exp(-ang * 2.6)) * body * smoothstep(0.0, 0.1, h);
  // Halo behind the word, with shafts of light turning slowly
  col += lvl * uSun * (exp(-ang * 16.0) * 0.32 + exp(-ang * 5.0) * 0.035);
  float ax = -d.z;
  ax = abs(ax) < 1e-5 ? 1e-5 : ax;                 // straight up or down: atan(0, 0) is undefined
  vec2 sp = vec2(atan(d.x, ax), h - 0.05);
  float bx = abs(sp.x) < 1e-5 ? 1e-5 : sp.x;
  float a = atan(sp.y, bx);
  float rays = vnoise(vec2(a * 7.0, uTime * 0.12)) * vnoise(vec2(a * 19.0 + 3.0, uTime * 0.2));
  col += lvl * uSun * smoothstep(0.25, 0.65, rays) * exp(-length(sp) * 3.0) * (0.07 + 0.06 * uKickL) * step(0.0, h + 0.01);
  // Stars, more of them in a breakdown
  vec2 st = d.xz / (max(h, 0.0) + 1.0) * 140.0;
  float id = lh(floor(st));
  float star = step(0.9985 - 0.006 * uStars, id) * smoothstep(0.03, 0.35, h) * (0.5 + 0.5 * sin(uTime * 2.0 + lh(floor(st) + 7.0) * 40.0));
  vec2 sf = fract(st) - 0.5;
  col += vec3(star) * uOpen * exp(-dot(sf, sf) * 14.0) * 0.8 * (1.0 - 0.7 * body);
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Giant A's: the logo's own A (its outline read from the letter geometry in logo.ts), drawn as a neon tube with an exact
 * polygon distance, so the edges stay straight at any size. The one at the hall's end is filled with light (uFill).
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
uniform vec3 uCol;
uniform float uAmt, uFlare, uTime, uFogDen, uFill;
uniform vec2 uFoot;              // up to this height, and how much, it is dark: what the word stands in front of
varying vec2 vLP;
varying vec3 vWP;
${SQ}
${NOISE}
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
  // an inner line, as on the letters' faces
  float line2 = exp(-sq((d + 2.0) / max(0.09, aa))) * 0.35;
  // faint glass inside, with fine panel lines that catch the light
  float panel = (1.0 - smoothstep(0.0, aa * 2.0 + 0.02, abs(fract(vLP.y / 3.0) - 0.5) * 3.0)) * inside * 0.05;
  // light running up the legs
  float run = 0.6 + 0.4 * sin(vLP.y * 0.35 - uTime * 5.0);
  float e = core * (1.6 + 2.0 * uFlare) + (tube * (0.35 + 0.6 * uFlare) + line2 * (1.0 + uFlare)) * run + glow + inside * 0.006 + panel;
  // filled with light: a bright fog, brighter at the foot, that spills out round the edges
  float smoke = 0.55 + 0.6 * fbm(vec2(vLP.x * 0.16, vLP.y * 0.09 - uTime * 0.12));
  e += uFill * (inside * smoke * (0.34 + 0.25 * exp(-(vLP.y + 22.0) * 0.06)) + exp(-max(d, 0.0) * 0.16) * 0.055 + exp(-max(d, 0.0) * 0.6) * 0.07);
  e *= 1.0 - uFoot.y * (1.0 - smoothstep(uFoot.x * 0.8, uFoot.x * 1.25 + 0.01, vWP.y - ${FY}));
  float dist = length(cameraPosition - vWP);
  // gone before it reaches the camera (its mirror image would blot the floor), and into the fog early, so the far
  // gates' lines do not pile up into a hot spot at the vanishing point
  float near = smoothstep(7.0, 18.0, dist);
  float fog = exp(-sq(uFogDen * mix(1.6, 0.45, min(uFill, 1.0)) * dist));
  // the sheet it is drawn on ends softly
  vec2 ed = vec2(${(125 * GATE_PX).toFixed(3)}, ${(145 * GATE_PX).toFixed(3)}) - abs(vLP);
  gl_FragColor = vec4(uCol * e * uAmt * near * fog * smoothstep(0.0, 1.5, min(ed.x, ed.y)), 1.0);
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
  float facing = clamp(abs(dot(normalize(vVN), normalize(vVP))), 0.0, 1.0);
  float soft = pow(facing, 2.2);
  float fall = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.7) * smoothstep(0.0, 0.02, vAlong);
  float haze = 0.6 + 0.6 * vnoise(vec2(vLP.x * 2.0, vLP.y * 0.25 + uTime * 0.6));
  float dist = length(vVP);
  float near = smoothstep(1.5, 6.0, dist);
  gl_FragColor = vec4(uCol * soft * fall * haze * uAmt * near, 1.0);
}`;

/** Mist: sheets of drifting fog that stand over the floor, thick at the foot. */
const MIST_VS = /* glsl */ `
varying vec3 vWP;
varying vec2 vUv;
void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;

const MIST_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uAmt, uTime, uSeed, uTop;
varying vec3 vWP;
varying vec2 vUv;
${NOISE}
void main() {
  float y = vWP.y - ${FY};
  vec2 q = vec2(vWP.x * 0.055 + uSeed * 17.0 + uTime * 0.012 * (1.0 + uSeed), y * 0.11 - uTime * 0.01);
  float n = fbm(q + 1.3 * fbm(q * 1.7 + uTime * 0.01));
  float f = smoothstep(0.32, 0.85, n) * exp(-max(y, 0.0) / uTop) * smoothstep(0.0, 0.8, y + 0.4);
  float ends = smoothstep(0.0, 0.12, vUv.x) * smoothstep(0.0, 0.12, 1.0 - vUv.x) * smoothstep(0.0, 0.25, 1.0 - vUv.y);
  float near = smoothstep(2.0, 11.0, length(cameraPosition - vWP));
  gl_FragColor = vec4(uCol * f * ends * near * uAmt, 1.0);
}`;

/** The hologram of the word behind the bars: outline, contour ripples and scan lines from the shared SDF. */
const GHOST_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const SDF_K = 2 * 32 * (10 / 512); // SDF texel value -> world units (logo 10 wide, 512 texels, +-32 px range)
const GHOST_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCol;
uniform float uAmt, uTime, uRipple;
uniform float uMissing[5];      // per letter: how much brighter its place shines (a letter still to come)
uniform float uCentre[5];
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
  float gap = 0.0;
  for (int i = 0; i < 5; i++) gap += uMissing[i] * (1.0 - smoothstep(1.0, 1.06, abs(w.x - uCentre[i])));
  float e = (outline * (1.0 + 1.6 * gap) + rings * (uRipple + gap) * 0.7 + fill * scan * (0.3 + 1.6 * gap)) * edge;
  gl_FragColor = vec4(uCol * e * uAmt * (1.0 + gap), 1.0);
}`;

/** Sparks: instanced streaks thrown off the word where bars land and lock, with gravity and a bounce on the floor. */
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
  if (t < th) return vec3(o.x + v.x * t, o.y + v.y * t - 0.5 * G * t * t, o.z + v.z * t);
  vec3 ph = vec3(o.x + v.x * th, ${FY}, o.z + v.z * th);
  float vy = -(v.y - G * th) * 0.32;
  float tt = t - th;
  return vec3(ph.x + v.x * 0.5 * tt, ph.y + max(vy * tt - 0.5 * G * tt * tt, 0.0), ph.z + v.z * 0.5 * tt);
}
void main() {
  int s = int(aOrg.w + 0.5);
  float bt = uBT[0]; vec4 bx = uBX[0];
  for (int i = 1; i < ${SLOTS}; i++) if (i == s) { bt = uBT[i]; bx = uBX[i]; }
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
  // never thinner than about a pixel, so a far word still throws sparks one can see
  float wide = max(uWidth, -a.z * 0.0011);
  vec3 side = (cl > 1e-6 ? cr / cl : vec3(1.0, 0.0, 0.0)) * wide * (1.0 - age / life * 0.6);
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
  float core = (1.0 - min(abs(vX), 1.0)) * vNear;
  vec3 c = mix(uCool, mix(uHot, vec3(1.0), 0.5), vHeat * vHeat);
  gl_FragColor = vec4(c * core * (0.6 + 4.0 * vHeat * vHeat) * uAmt, 1.0);
}`;

/** Dust in the air, streaming past with the journey; in a build it rises. The nearest motes are big soft bokeh. */
const DUST_VS = /* glsl */ `
attribute vec4 aD;
uniform float uScrollD, uTime, uSize, uLift;
uniform vec2 uRes;
varying float vA;
varying float vR;
void main() {
  float yr = mod(aD.y * ${DUST_H.toFixed(1)} + uLift * (1.0 + floor(aD.w * 2.0)), ${DUST_H.toFixed(1)});
  vec3 p = vec3((aD.x - 0.5) * 60.0, ${FY} + yr, 0.0);
  float zr = mod(aD.z * ${DUST_LEN.toFixed(1)} + uScrollD, ${DUST_LEN.toFixed(1)});
  p.z = 16.0 - ${DUST_LEN.toFixed(1)} + zr;
  p.x += sin(uTime * 0.31 + aD.w * 40.0) * 0.35;
  p.y += sin(uTime * 0.23 + aD.w * 17.0) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = -mv.z;
  gl_PointSize = clamp(uSize * (0.5 + aD.w) * uRes.y / max(dist, 0.1), 1.0, 70.0);
  vA = smoothstep(0.4, 2.5, dist) * (1.0 - smoothstep(35.0, 60.0, dist)) * smoothstep(0.0, 5.0, zr) * (1.0 - smoothstep(${(DUST_LEN - 5).toFixed(1)}, ${DUST_LEN.toFixed(1)}, zr));
  vA *= smoothstep(0.0, 0.7, yr) * (1.0 - smoothstep(${(DUST_H - 3).toFixed(1)}, ${DUST_H.toFixed(1)}, yr));
  vA /= 1.0 + max(gl_PointSize - 6.0, 0.0) * 0.12;
  vR = aD.w;
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FS = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uAmt, uHighL;
varying float vA;
varying float vR;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  float s = exp(-r * 16.0);
  vec3 c = mix(uColA, uColB, vR);
  gl_FragColor = vec4(c * s * vA * uAmt * (0.8 + 0.6 * uHighL * step(0.7, vR)), 1.0);
}`;

/** Chips of steel, small bars themselves: they hang about the big ones, circle with them in the build, fly at the drop. */
const CHIP_VS = /* glsl */ `
attribute vec4 aC;
attribute vec4 aE;
uniform float uTime, uSpin, uRingK, uScrollD, uBlast, uBlastK, uStretch, uSize, uAmt;
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying float vA;
mat3 turn(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s,
              a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s,
              a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
void main() {
  // hanging in a wide space that the journey runs through
  float zr = mod(aC.z * ${DUST_LEN.toFixed(1)} + uScrollD, ${DUST_LEN.toFixed(1)});
  vec3 hang = vec3((aC.x - 0.5) * 46.0, ${FY} + 0.5 + aC.y * aC.y * 15.0, 15.0 - ${DUST_LEN.toFixed(1)} + zr);
  hang += 0.4 * sin(uTime * vec3(0.21, 0.17, 0.13) + aC.xyz * 50.0);
  float ends = smoothstep(0.0, 6.0, zr) * (1.0 - smoothstep(${(DUST_LEN - 4).toFixed(1)}, ${DUST_LEN.toFixed(1)}, zr));
  // circling with the bars of the build
  float an = aC.x * 6.2832 + uSpin * (1.0 + floor(aC.z * 2.0));
  float rad = 9.0 + 4.0 * aC.y;
  vec3 ring = vec3(sin(an) * rad, 4.0 + 1.3 * cos(an) + (aC.w - 0.5) * 4.0, 4.0 - cos(an) * rad);
  vec3 p = mix(hang, ring, uRingK);
  // the drop bursts the ring: up and outwards, away from the word
  vec3 out_ = ring + normalize(vec3(sin(an), 0.55 + 0.6 * aE.y, -cos(an) - 0.35)) * uBlast * (12.0 + 30.0 * aE.w);
  p = mix(p, out_, uBlastK);
  vec3 ax = normalize(aE.xyz - 0.5 + vec3(1e-3, 2e-3, 0.0));
  mat3 T = turn(ax, uTime * (0.2 + aE.w * 0.5) + aE.w * 40.0 + uBlast * 3.0);
  // few and big on the ring, small bars like the others; the rest of them shrink away
  float s = uSize * (0.05 + 0.10 * aC.w * aC.w) * min(1.0, uAmt * 4.0) * (1.0 + uRingK * (step(aE.z, 0.3) * 2.3 - 1.0));
  vec3 q = position * s * vec3(4.2 * (1.0 + uStretch), 1.0, 1.0);
  // on the ring it lies along its way, so the faster it goes the more it is a streak
  vec3 w = normalize(vec3(cos(an), -0.4 * sin(an), sin(an)));
  vec3 b = normalize(cross(w, vec3(0.0, 1.0, 0.0)));
  mat3 F = mat3(w, cross(b, w), b);
  vec3 wp = p + mix(T * q, F * q, uRingK);
  vN = mix(T * normal, F * normal, uRingK);
  vWP = wp; vL = position;
  float camD = length(cameraPosition - p);
  vA = mix(ends, 1.0, uRingK) * smoothstep(1.2, 3.0, camD);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vA * uAmt < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const CHIP_FS = /* glsl */ `
uniform vec3 uBody, uEdge;
uniform float uGlowL, uAmt;
varying vec3 vWP;
varying vec3 vN;
varying vec3 vL;
varying float vA;
${SQ}
${LIGHT}
void main() {
  vec3 N = normalize(vN + vec3(0.0, 1e-4, 0.0));
  vec3 toCam = cameraPosition - vWP;
  float dist = max(length(toCam), 1e-3);
  vec3 col = min(lightFrom(vWP, reflect(-toCam / dist, N), 0.1), vec3(3.0)) * uBody;
  vec3 e = 0.5 - abs(vL);
  float px = fwidth(vL.x) + fwidth(vL.y) + fwidth(vL.z) + 1e-4;
  float ed = e.x + e.y + e.z - max(max(e.x, e.y), e.z) - min(min(e.x, e.y), e.z);
  col += uEdge * uGlowL * (1.0 - smoothstep(0.05, 0.05 + px, max(ed, 0.0)));
  gl_FragColor = vec4(fogged(col * vA * uAmt, dist), 1.0);
}`;

/** The bang behind the word: a long thin lens streak, and rays that fly out from it. Depth-tested: the letters cut it. */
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
  float ends = (1.0 - smoothstep(0.8, 1.0, q.x)) * (1.0 - smoothstep(0.7, 1.0, q.y));
  // no round core: it would shine through the gaps in the H; the streak itself hides behind the H's middle bar
  gl_FragColor = vec4(uCol * (streak + haze) * ends * uAmt, 1.0);
}`;

const BURST_FS = /* glsl */ `
uniform vec3 uCol, uCol2;
uniform float uAmt, uAge;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 q = vUv * vec2(1.0, 0.62);
  float r = max(length(q), 1e-3);
  float a = atan(q.y, abs(q.x) < 1e-5 ? 1e-5 : q.x);
  float rays = vnoise(vec2(a * 9.0, uAge * 1.3)) * 0.7 + vnoise(vec2(a * 31.0 + 5.0, uAge * 2.1)) * 0.6;
  rays = smoothstep(0.35, 1.0, rays);
  float wide = exp(-r * (2.6 - 1.2 * min(uAge, 1.0)));
  float e = wide * (0.16 + 1.1 * rays) * (1.0 - smoothstep(0.55, 1.0, max(abs(vUv.x), abs(vUv.y))));
  gl_FragColor = vec4(mix(uCol2, uCol, wide) * e * uAmt, 1.0);
}`;

/** Light trails racing along the floor on both sides, at the journey's speed. */
const TRAIL_VS = /* glsl */ `
attribute vec4 aT;   // x lane, z phase (0..1), length, speed
uniform float uScrollT;
varying float vK;
varying float vW;
void main() {
  float z = mod(aT.y * 96.0 + uScrollT * aT.w, 96.0) - 80.0;
  vec3 p = vec3(aT.x + position.x * 0.035, ${FY} + 0.03, z - position.y * aT.z);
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
  float head = clamp(1.0 - vK, 0.0, 1.0);
  gl_FragColor = vec4(uCol * head * head * (1.0 - min(abs(vW), 1.0)) * 1.6 * uAmt, 1.0);
}`;

// ---------------------------------------------------------------------------------------------------------------------
// The bars

/** Where a bar is, how it is turned, how big it is. */
export interface Pose { p: THREE.Vector3; q: THREE.Quaternion; s: number }
export function pose(): Pose { return { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 }; }
function copyPose(a: Pose, b: Pose): void { a.p.copy(b.p); a.q.copy(b.q); a.s = b.s; }
/** `out` = from a to b by e (sizes by their ratio). `out` may be a or b. */
function mixPose(out: Pose, a: Pose, b: Pose, e: number): void {
  const s = Math.exp(mix(Math.log(a.s), Math.log(b.s), e));
  out.p.lerpVectors(a.p, b.p, e);
  out.q.slerpQuaternions(a.q, b.q, e);
  out.s = s;
}

/** The four kinds of bars: what has the same shape can take the other's place and the word is still the word. */
export type Form = 'A' | 'long' | 'small' | 'stroke';

/** A bar of the word: its geometry and its part in each chapter (plain data, so the choreography can be tested). */
export interface PieceShape {
  geo: THREE.BufferGeometry;
  letter: number;
  home: THREE.Vector3;      // where it sits in the word (world)
  form: Form;
  nth: number;              // which one of its form it is
  poly: THREE.Vector2[];    // its outline about its centre (six points: a rectangle's last is repeated)
  box: THREE.Box3;          // its own box (about its centre)
  lie: Pose;                // the intro: where it lies on the floor
  order: number;            // the intro: when it gets up (0 first)
  far: number;              // the breakdown: how far out along its line from EYE it hangs, and so how big it is
  phase: number;
  // Its part in the show's own exit and entrance (OwnMove)
  group: number;            // landing group of its letter (A X first, then P E, the H last)
  drift: THREE.Vector3;     // the exit: where it has drifted to when the word has come undone
  fly: THREE.Vector3;       // the entrance: where it flies in from, round the camera
  axis: THREE.Vector3;      // the axis it turns about on either move (unit)
  tumble: number;           // how far it has turned when the word has come undone (radians)
  spin: number;             // how far it is turned where it flies in from (radians)
}

/** The landing group of each letter (A P H E X) in an own entrance: the outer letters first, the H last. */
const GROUP = [0, 1, 2, 1, 0];
/** Each bar's form, in the order of logo.ts: A; P top, middle, foot; H four feet and the bar; E three; X two. */
const FORMS: Form[] = ['A', 'long', 'long', 'small', 'small', 'small', 'small', 'small', 'long', 'long', 'long', 'long', 'stroke', 'stroke'];
/** The order they get up in: the bar of the H first, so that nobody reads the word before it is nearly there; the X last. */
const ORDER = [11, 1, 8, 3, 9, 4, 7, 10, 0, 5, 6, 2, 12, 13];
/**
 * How far out each hangs in the breakdown (1 its own place), and the float's way round them: how far to the side, how
 * deep, how high. Found together by a search: from a quarter of the way in, the nearest bar fills a fifth to two fifths
 * of the frame, and the camera never comes within 1.9 units of one.
 */
const FAR = [3.46, 5.21, 4.18, 5.41, 0.94, 5.4, 0.95, 5.21, 4.94, 4.79, 4.11, 1.93, 3.49, 0.96];
const FLOAT = { side: 10.3, deep: 60.7, high: 10.1 };
/** The one point from which the bars of the breakdown still are the word: low over the water, in front of it. */
export const EYE = new THREE.Vector3(0, -1.38, 13);

/** The height of the lowest corner of a box turned by q, from its centre (unscaled). */
export function lowest(b: THREE.Box3, q: THREE.Quaternion): number {
  const r0 = 2 * (q.x * q.y + q.w * q.z), r1 = 1 - 2 * (q.x * q.x + q.z * q.z), r2 = 2 * (q.y * q.z - q.w * q.x);
  return Math.min(r0 * b.min.x, r0 * b.max.x) + Math.min(r1 * b.min.y, r1 * b.max.y) + Math.min(r2 * b.min.z, r2 * b.max.z);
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

/** Split a letter's extrusion into its bars: three's ExtrudeGeometry writes a lid group and a side group per shape. */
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
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    out.push({ geo, center });
  }
  return out;
}

const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);

/** The fourteen bars, cut from the letters of logo.ts, with their parts in the story (seeded, so stable). */
export function pieceShapes(): PieceShape[] {
  const M = rng(0x5EA7), F = rng(0xF100);
  const S = LOGO_WIDTH / 1200;
  const out: PieceShape[] = [];
  const counts: Record<Form, number> = { A: 0, long: 0, small: 0, stroke: 0 };
  const spots: Array<{ x: number; z: number; r: number }> = [];
  letterGeometries({ depth: DEPTH, bevel: BEVEL }).forEach(function (lg, li) {
    splitLetter(lg).forEach(function (pc, k) {
      const i = out.length, form = FORMS[i];
      const home = new THREE.Vector3(pc.center.x + LETTER_CENTERS[li], pc.center.y, 0);
      const poly = LETTERS[li][k].map(function (pt) { return new THREE.Vector2((pt[0] - 600) * S - home.x, -(pt[1] - 150) * S - home.y); });
      while (poly.length < 6) poly.push(poly[poly.length - 1].clone());
      const box = pc.geo.boundingBox!.clone();
      // Lying on the floor: the A and the strokes on their backs, the others on their backs or on their long sides,
      // turned any way, none on another
      const lie = pose();
      const back = form === 'A' || form === 'stroke' || F() < 0.45;
      if (back) lie.q.setFromAxisAngle(X_AXIS, -Math.PI / 2);
      lie.q.premultiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, (F() - 0.5) * 2.6));
      const r = form === 'A' ? 1.35 : form === 'stroke' ? 1.4 : form === 'long' ? 1.12 : 0.66;
      for (let tries = 0; tries < 4000; tries++) {
        const an = F() * TAU, rad = Math.sqrt(F());
        const x = Math.cos(an) * rad * 9.4, z = -1.2 + Math.sin(an) * rad * 6.6;
        if (tries < 3999 && ((z > 0.4 && Math.abs(x + 0.35 * z) < 2.2 + r) || spots.some(function (o) { return Math.hypot(o.x - x, o.z - z) < o.r + r + 0.12; }))) continue;
        lie.p.set(x, 0, z);
        break;
      }
      spots.push({ x: lie.p.x, z: lie.p.z, r });
      lie.p.y = FLOOR_Y - lowest(box, lie.q) + 0.01;
      // The own moves. Undone: up and far back into the dark, spread a little wider than the word. Flying in: from
      // round the camera, out past the frame's sides and above it (the nearest a few units from the lens).
      const sgn = i % 2 === 0 ? 1 : -1;
      const side = home.x < -0.05 ? -1 : home.x > 0.05 ? 1 : sgn;
      const drift = new THREE.Vector3(home.x * 0.6 + (M() - 0.5) * 4, 2.5 + M() * 5 + home.y * 0.6, -(10 + M() * 22));
      const fly = new THREE.Vector3(home.x * 0.7 + side * (2.5 + M() * 4.5), home.y * 1.5 + (M() - 0.3) * 5.5, 3.5 + M() * 4);
      const axis = new THREE.Vector3(M() - 0.5, M() - 0.5, M() - 0.5);
      if (axis.lengthSq() < 1e-4) axis.set(0, 1, 0);
      axis.normalize();
      out.push({
        geo: pc.geo, letter: li, home, form, nth: counts[form]++, poly, box, lie, order: ORDER[i], far: FAR[i],
        phase: M() * TAU, group: GROUP[li], drift, fly, axis,
        tumble: (0.5 + M() * 1.1) * (M() < 0.5 ? -1 : 1), spin: (1.6 + M() * 2.2) * (M() < 0.5 ? -1 : 1),
      });
    });
    lg.dispose();
  });
  return out;
}

/** A box that stands for a bar, or for one leg of the A, in what the other bars mirror. */
interface Stand { of: number; c: THREE.Vector3; q: THREE.Quaternion; h: THREE.Vector3 }
function standsOf(shapes: PieceShape[]): Stand[] {
  const out: Stand[] = [];
  const D = DEPTH / 2 + BEVEL, B = BEVEL * 0.6;
  const beam = function (of: number, ax: number, ay: number, bx: number, by: number, half: number): void {
    const len = Math.hypot(bx - ax, by - ay);
    out.push({ of, c: new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, 0), h: new THREE.Vector3(len / 2, half + B, D),
      q: new THREE.Quaternion().setFromAxisAngle(Z_AXIS, Math.atan2(by - ay, bx - ax)) });
  };
  shapes.forEach(function (p, i) {
    const v = p.poly;
    if (p.form === 'A') {
      // its outline runs foot, top, foot, inner foot, notch, inner foot: a leg is from between its feet to under the top
      const w = 0.217;
      beam(i, (v[0].x + v[5].x) / 2, v[0].y, v[1].x - 0.02, v[1].y - 0.5, w);
      beam(i, (v[2].x + v[3].x) / 2, v[2].y, v[1].x + 0.02, v[1].y - 0.5, w);
    } else if (p.form === 'stroke') {
      beam(i, (v[0].x + v[1].x) / 2, v[0].y, (v[2].x + v[3].x) / 2, v[2].y, 0.159);
    } else {
      out.push({ of: i, c: new THREE.Vector3(), q: new THREE.Quaternion(), h: new THREE.Vector3(p.box.max.x, p.box.max.y, D) });
    }
  });
  return out;
}

// ---- The show's own exit and entrance -------------------------------------------------------------------------------

/**
 * The show's own exit and entrance (transitions-interface.md), read from the frame each frame: a pure function
 * of exit or arrive (and of the moment and moveBeats, fixed for a change), so a change that runs backwards
 * undoes it exactly, and with no own move, or at exit 0 or arrive 1, every level is its usual one.
 * - The exit, from any chapter: the word comes undone. Its bars drift up and away into the dark, turning slowly;
 *   the stage goes out part by part over the move (the beams, then the hall and the gates, the floor, the sky, last the
 *   chrome's own light) and the word's hologram, left behind, glows on: the logo in the dark.
 * - The entrance: the page fades the stage in, lit and empty, and then the bars fly in from round the camera, faster and
 *   faster, the outer letters landing first and the H last when the move has beats for it. Into the intro they fall out
 *   of the dark on to the floor instead, and lie there. On a drop the camera's lens is wide, closing as they land.
 */
export class OwnMove {
  drift = 0;            // the exit: how far the word has come undone (eased), 0..1
  fly = [0, 0, 0];      // the entrance: how far each landing group still has to fly (1 out, 0 home)
  land = [1, 1, 1];     // the entrance: each landing group's flight, 0..1 (1 landed)
  lit = [0, 0, 0];      // the entrance: each landing group's edges lighting as it lands, then fading (0..0.8)
  entering = false;     // an own entrance is under way (not yet home)
  punch = 0;            // a drop's entrance: the wide lens, 0..1
  // the stage's light, 1 as usual: beams, the hall and the gates, the floor's grid and trails, the sky, the light the
  // chrome mirrors and its own; and the hologram's added light
  beams = 1;
  gates = 1;
  floor = 1;
  sky = 1;
  chrome = 1;
  ghost = 0;
  /**
   * How much of the word is home (1 as usual): what the story does to the word while it is out (a landing's sparks,
   * shock wave, streak and shake) is seen only as much, so a move hides it, and runs back to it, without changing
   * what the story does.
   */
  home = 1;

  read(f: Frame): void {
    this.drift = 0; this.entering = false; this.punch = 0; this.home = 1;
    this.beams = this.gates = this.floor = this.sky = this.chrome = 1;
    this.ghost = 0;
    for (let g = 0; g < 3; g++) { this.fly[g] = 0; this.land[g] = 1; this.lit[g] = 0; }
    if (!f.own) return;
    if (f.exit > 0) {
      const x = clamp01(f.exit);
      this.drift = smooth(0, 1, x);
      this.beams = 1 - smooth(0, 0.35, x);
      this.gates = 1 - smooth(0.15, 0.6, x);
      this.floor = 1 - smooth(0.3, 0.75, x);
      this.sky = 1 - smooth(0.4, 1, x);
      this.chrome = 1 - smooth(0.5, 1, x);
      this.ghost = 0.45 * smooth(0.1, 0.8, x);
      this.home = 1 - this.drift;
      return;
    }
    const ar = clamp01(f.arrive);
    if (ar >= 1) return;
    this.entering = true;
    // one landing a beat when the move has three beats or more; all three at its end in a single beat
    const st = clamp01((f.moveBeats - 1) / 2);
    let out = 0;
    for (let g = 0; g < 3; g++) {
      const L = 1 - st * (2 - g) / 3;     // where in the move this group lands
      const u = clamp01(ar / L);
      this.land[g] = u;
      this.fly[g] = 1 - u * u;            // faster and faster: it lands at full speed
      out += this.fly[g] / 3;
      // its edges light as it comes in to land and fade over the beat after
      this.lit[g] = 0.8 * (u < 1 ? smooth(0.8, 1, u) : Math.exp(-(ar - L) * Math.max(f.moveBeats, 1) * 3));
    }
    this.home = 1 - out;
    this.ghost = f.story.chapter === 'intro' ? 0 : 0.45 * out;
    if (f.moment === 'drop') this.punch = out * out;
  }
}

// ---- The story: where every bar is ----------------------------------------------------------------------------------

/** The music's clock, and how loud it is: what the choreography dances to. */
export interface Music {
  pos: number;      // beats: the music's count, not the scene's (it starts anew at a drop and as a deck takes over)
  index: number;    // the beat it is in
  phase: number;    // 0..1 through it
  amp: number;      // how hard the choreography goes, 0..1
  bass: number; mid: number; high: number;
  t: number;        // seconds, for what only drifts
}

/** Something that happened to the word on this frame, for the sparks, the water and the camera. */
export interface Hit {
  what: 'lift' | 'home' | 'land' | 'lock' | 'drop' | 'beat' | 'drip';
  x: number; z: number;   // where
  half: number;           // half its width
  hard: number;           // how hard, 0..1
  letter: number;         // -1: the whole word
}

/** The letters each kick throws, over a phrase (a bit each: A 1, P 2, H 4, E 8, X 16), one row a phrase in turn. */
export const THROWS: number[][] = [
  [1, 2, 4, 8, 16, 8, 4, 2, 1, 2, 4, 8, 16, 8, 4, 2],
  [4, 17, 4, 10, 4, 17, 4, 10, 4, 17, 4, 10, 1, 2, 4, 24],
  [1, 16, 2, 8, 4, 8, 2, 16, 1, 16, 2, 8, 4, 10, 17, 4],
  [16, 8, 4, 2, 1, 4, 16, 4, 1, 8, 2, 8, 2, 4, 17, 14],
];

/** Which row of a table of four a phrase takes when another of its tables goes round by fours: so the pairs come again only after sixteen. */
export function rowOf(variant: number): number { return mod(variant + Math.floor(variant / 4), 4); }

/** When the intro's bars get up: the first one's beat, the beats between one and the next, how long each is on its way. */
export function introPlan(beats: number): { first: number; gap: number; fly: number } {
  // (after another show the scene's first beats are its fade in and its bars falling on to the floor)
  const fly = beats < 24 ? 2 : 3, first = Math.max(0, Math.min(beats < 24 ? 7 : 8, Math.floor(beats - fly - 6.5)));
  const gap = Math.max(0.5, Math.floor(2 * (beats - fly - first - 0.5) / (PIECES - 1)) / 2);
  return { first, gap: gap >= 3 ? Math.min(8, Math.floor(gap)) : gap, fly };
}

/** The beats of a build of this length on which A, P, H and E lock: on bar lines when it is long, with room left for the X. */
export function lockBeats(beats: number): number[] {
  const q = beats >= 32 ? 4 : beats >= 16 ? 2 : 1;
  return LOCK_AT.map(function (f, k) { return Math.max(0, Math.min(Math.round(beats * f / q) * q, beats - q * (4 - k))); });
}
const LOCK_AT = [0.2, 0.42, 0.62, 0.82];
/** The same when nobody knows how long it is (the microphone): by how far it has risen to the ear, which the drop often finds at two thirds. */
export const HEARD_AT = [0.1, 0.25, 0.4, 0.55];
/** When the drop is known to come, the X's strokes are on their way to it for this long, and land with it. */
const X_BEATS = 1.5;
/** The beats until the X has to be home: on the drop, or, where the build falls into a breakdown, a beat before it does: the word is whole once, and comes apart. Null: nobody knows. */
function toWhole(s: Readonly<Story>): number | null { return falls(s) ? Math.max(0, s.toBreak! - 1) : s.toDrop; }

/** The figures the bars make in the middle of a peak's phrase, one a phrase in turn. */
export const FIGURES = ['tower', 'sun', 'levels', 'gate'] as const;
type Figure = typeof FIGURES[number];
/** How far the bars of one form have moved on round their places on beats 0 to 7 of the phrase. */
const SWAPS: number[][] = [
  [0, 1, 2, 3, 3, 4, 5, 0],
  [0, 1, 1, 2, 2, 3, 4, 0],
  [0, 2, 4, 4, 0, 3, 3, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
];

/** How many beats the bars take to run over into a chapter. The drop's are three frames: the X slams in. */
const RUN: Record<Chapter, number> = { intro: 4, groove: 2, breakdown: 3, build: 3, drop: 0.12, peak: 1.5, outro: 3 };

/**
 * The bars on the story and the music's clock. No three.js scene objects, so it is tested on its own: step() each
 * frame, then `shown` is where every bar is and `hits` what happened to them on this frame.
 */
export class Bars {
  shown: Pose[] = [];
  hits: Hit[] = [];
  /** How far round the bars of the build have circled (radians), and how fast they go (radians a beat). */
  spin = 0;
  whirl = 0;
  /** How far round the breakdown's float the camera is (radians; 0 is EYE, where the bars are the word). */
  orbit = 0;
  /** Which way round this breakdown's float goes: the other way after a drop (1 or -1, for the whole of it). */
  side = 1;
  private way = 0;            // the same, before it is made quicker here and slower there
  /** In a breakdown, how nearly the bars line up into the word as the camera sees them, 0..1; elsewhere 0. */
  aligned = 0;
  /** In a build, how much of each letter is in its place; elsewhere 1 (0 while the bars are apart). */
  placed = [1, 1, 1, 1, 1];
  private aim: Pose[] = [];
  private off: Pose[] = [];   // the run-over: where each bar was when the chapter changed (its turn and size: how far off)
  private left: boolean[] = []; // (to be taken on this frame)
  private run: number[] = []; // beats into the run-over, and its length
  private runLen: number[] = [];
  private fresh = true;
  private chapter: Chapter = 'groove';
  private lastPos = 0;
  /**
   * The beat of the music's count that the chapter began on, a whole one, fixed as it begins and after a jump. What is
   * planned in beats counts from it (m.pos - start): a scene may be first seen anywhere between two beats, and the
   * story's own count (beatsIn) is then that much off the kick, all through the chapter.
   */
  start = 0;
  /** How many of the music's beats it has from there, fixed with it (32 when nobody knows): whole ones, all inside the chapter. */
  private span = 32;
  private lastIn = 0;
  private lastLen = 0;        // the intro's length as it was known (0: not known, or no intro)
  private lastIndex = NaN;
  private up = 0;             // the letters this beat has thrown (THROWS)
  private wholeTurn = false;  // this beat's throw turns its letter once round (whole or not at all)
  private locks = [NaN, NaN, NaN, NaN];   // the story beat each letter's bars left the ring on
  private held = [NaN, NaN, NaN, NaN, NaN];   // how far the ring had turned when a letter's bars left it (NaN: they have not)
  private rose: boolean[] = [];     // the intro: which have left the floor, and which are home
  private home: boolean[] = [];
  private rises: number[] = [];     // and the beat of the music's count each leaves it on, and is home on
  private lands: number[] = [];
  private a = pose();
  private b = pose();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  constructor(private shapes: PieceShape[]) {
    for (let i = 0; i < shapes.length; i++) {
      this.shown.push(pose()); this.aim.push(pose()); this.off.push(pose()); this.rose.push(false); this.home.push(false); this.rises.push(0); this.lands.push(0);
      this.left.push(false); this.run.push(0); this.runLen.push(0);
      copyPose(this.shown[i], { p: shapes[i].home, q: new THREE.Quaternion(), s: 1 });
    }
  }

  /** A new visit: the next step() takes the story as it is, with nothing to run over from. */
  enter(): void {
    this.fresh = true;
    this.spin = this.whirl = this.orbit = this.way = 0;
    this.run.fill(0); this.runLen.fill(0);
    this.rises.fill(0); this.lands.fill(0);
    this.lastIndex = NaN;
    this.wholeTurn = false;
    this.hits.length = 0;
  }

  step(s: Readonly<Story>, m: Music, db: number, variant: number): void {
    this.hits.length = 0;
    const fresh = this.fresh;
    const turned = fresh || s.chapter !== this.chapter;
    // the deck jumped inside the chapter: what is shown runs over to where the story is now. So it does when the intro is
    // to end earlier than its plan allows for (the decks take over, and their beats are not where the ear had them)
    const len = s.chapter === 'intro' && s.beatsLeft !== null ? s.beatsIn + s.beatsLeft : 0;
    const jumped = !turned && (Math.abs(m.pos - this.lastPos - db) > 0.4 || Math.abs(s.beatsIn - this.lastIn - db) > 0.6 || s.beatsIn < this.lastIn - 0.1 || Math.abs(len - this.lastLen) > 0.5
      || (len > 0 && m.pos + s.beatsLeft! < this.start + this.span - 0.4));
    this.lastLen = len;
    this.left.fill(!fresh && (turned || jumped));
    const newBeat = !fresh && !jumped && m.index !== this.lastIndex;   // (a jump lands anywhere in a beat: it is none)
    // (seen late in a beat, it counts from the next one: the last bar of a short intro still has time to land)
    if (turned || jumped) {
      this.start = Math.floor(m.pos - s.beatsIn + 0.35);
      this.span = s.beatsLeft === null ? 32 : Math.floor(m.pos + s.beatsLeft + 0.35) - this.start;
    }
    if (turned) this.begin(s, m, db, fresh);
    else if (jumped) this.settle(s, m, m.pos - this.lastPos - db, db);
    this.fresh = false;
    this.chapter = s.chapter;
    this.lastPos = m.pos;
    this.lastIn = s.beatsIn;
    this.lastIndex = m.index;
    if (fresh || jumped || newBeat) this.wholeTurn = m.amp >= 0.5;

    this.move(s, m, db, newBeat);
    if (s.chapter === 'intro') this.getUp(s, m);
    if ((turned || jumped) && s.chapter === 'drop' && s.beatsIn < 1) this.hit('drop', -1, 1);
    else if (newBeat) this.onBeat(s, m);
    // the letters in the air on this beat: they land on the next
    if (fresh || jumped || turned || newBeat) this.up = s.chapter === 'groove' ? THROWS[rowOf(variant)][mod(m.index, 16)] : 0;

    // where the story wants every bar, and what is left of the run-over
    for (let i = 0; i < this.shapes.length; i++) {
      if (this.left[i]) { this.run[i] = 0; this.runLen[i] = turned ? RUN[s.chapter] : 2; } else this.run[i] += db;
      const p = this.shapes[i], out = this.aim[i];
      if (s.chapter === 'intro') this.intro(i, p, s, m, out);
      else if (s.chapter === 'groove') this.groove(p, s, m, variant, out);
      else if (s.chapter === 'breakdown') this.hang(p, s, m, out);
      else if (s.chapter === 'build') this.circle(i, p, s, out);
      else if (s.chapter === 'drop') this.stand(p, m, out);
      else if (s.chapter === 'peak') this.dance(i, p, m, variant, out);
      else this.shiver(p, m, out);
      const sh = this.shown[i], o = this.off[i];
      if (this.left[i]) { // where it was, and how far it was turned from the turn it should have: that runs out, however the place moves
        o.p.copy(sh.p);
        o.q.copy(sh.q).multiply(this.q.copy(out.q).conjugate());
        o.s = Math.log(sh.s);
      }
      copyPose(sh, out);
      if (this.run[i] < this.runLen[i]) {
        const lag = s.chapter === 'drop' ? 0 : 0.3 * (p.order / PIECES);
        const x = clamp01((this.run[i] / this.runLen[i] - lag) / (1 - lag));
        const rest = 1 - (s.chapter === 'drop' ? x : glideIn(x));
        sh.p.lerp(o.p, rest);
        sh.q.premultiply(this.q.identity().slerp(o.q, rest));
        sh.s = Math.exp(mix(Math.log(out.s), o.s, rest));
      }
    }
    this.aligned = s.chapter === 'breakdown' ? this.straight() * smooth(4, 12, s.beatsIn) : 0;
    for (let l = 0; l < 5; l++) {
      this.placed[l] = s.chapter !== 'build' ? (s.chapter === 'intro' || s.chapter === 'breakdown' ? 0 : 1)
        : l === X_LETTER ? (falls(s) && toWhole(s) === 0 ? 1 : 0) : slam(s.beatsIn - this.locks[l] || 0);
    }
  }

  private hit(what: Hit['what'], letter: number, hard: number, x?: number, z?: number): void {
    this.hits.push({ what, letter, hard, x: x !== undefined ? x : letter < 0 ? 0 : LETTER_CENTERS[letter], z: z || 0, half: letter < 0 ? 99 : 0.95 });
  }

  /** A chapter begins (also in its middle, after a jump). */
  private begin(s: Readonly<Story>, m: Music, db: number, fresh: boolean): void {
    if (s.chapter === 'breakdown') { this.orbit = this.way = 0; this.side = s.drops % 2 ? -1 : 1; }
    if (s.chapter === 'build' && fresh) this.spin = 0;
    this.rose.fill(false); this.home.fill(false);
    this.settle(s, m, 0, db);
  }

  /** What has already happened at this point of the chapter has happened: nothing is played again. `jump`: the beats the music's count jumped. */
  private settle(s: Readonly<Story>, m: Music, jump: number, db: number): void {
    if (s.chapter === 'build') {
      const due = s.beatsLeft === null ? null : lockBeats(s.beatsIn + s.beatsLeft);
      for (let k = 0; k < 4; k++) this.locks[k] = (due ? s.beatsIn >= due[k] && s.beatsIn > 0.5 : s.p >= HEARD_AT[k]) ? -99 : NaN;
      for (let l = 0; l < 5; l++) this.held[l] = l < 4 && this.locks[l] === this.locks[l] ? this.spin : NaN;
    }
    if (s.chapter === 'intro') {
      // A bar that has got up stays up, and flies on as it was (a track's map can come late, its intro longer than the
      // ear's), unless the new plan has it home sooner. Those that still lie take the new plan. (The count starts anew
      // when a deck takes over, by whole beats, and slides on to the deck's; after any other jump what flies runs over too)
      const plan = introPlan(this.span), slip = Math.round(jump), whole = Math.abs(jump - slip) < db + 0.01;
      for (let i = 0; i < this.shapes.length; i++) {
        const at = this.start + plan.first + this.shapes[i].order * plan.gap;
        if (this.rose[i] && this.lands[i] + slip <= at + plan.fly) {
          this.rises[i] += slip; this.lands[i] += slip;
          if (whole) this.left[i] = false;
        } else {
          this.rises[i] = at; this.lands[i] = at + plan.fly;
        }
        this.rose[i] = this.rose[i] || m.pos > this.rises[i] + 0.05;
        this.home[i] = this.home[i] || m.pos > this.lands[i] + 0.05;
      }
    }
  }

  /** What runs on by itself: the circling of the build, the float of the breakdown. */
  private move(s: Readonly<Story>, m: Music, db: number, newBeat: boolean): void {
    if (s.chapter === 'build') {
      const rise = clamp01(s.p);
      this.whirl = TAU * (0.045 + 0.27 * rise * rise);     // (no faster: a bar must not come as far as the next one's place in a frame)
      // a push on every beat, more of it as the build goes on
      this.spin += db * this.whirl * (1 + (0.3 + 0.25 * rise) * (4 * Math.exp(-4 * m.phase) - 1));
      const due = s.beatsLeft === null ? null : lockBeats(s.beatsIn + s.beatsLeft);
      if (newBeat) {
        for (let k = 0; k < 4; k++) {
          // each leaves the ring on a beat and is home on the next one; never two at once
          if (this.locks[k] === this.locks[k] || (k > 0 && !(s.beatsIn - this.locks[k - 1] >= 0.9))) continue;
          if (due ? s.beatsIn + 1.05 >= due[k] : s.p >= HEARD_AT[k]) { this.locks[k] = s.beatsIn - m.phase; this.held[k] = this.spin; }
        }
      }
      const whole = toWhole(s);
      if (whole !== null && whole < X_BEATS && this.held[X_LETTER] !== this.held[X_LETTER]) this.held[X_LETTER] = this.spin;
    } else this.whirl = 0;
    if (s.chapter === 'breakdown') {
      // once round in about 96 beats; when its length is known, in whole rounds, so that it ends where the bars are the
      // word. Quicker near that point, where the bars are small, slower among the giants
      let pace = TAU / 96;
      if (s.beatsLeft !== null && s.beatsIn + s.beatsLeft >= 72 && s.beatsLeft > 0.5) {
        const rounds = Math.max(1, Math.round((this.way + pace * s.beatsLeft) / TAU));
        pace = Math.max(pace * 0.4, Math.min(pace * 1.8, (rounds * TAU - this.way) / s.beatsLeft));
      }
      this.way += db * pace * smooth(2, 7, s.beatsIn);
      this.orbit = this.way + 0.55 * Math.sin(this.way);
    }
  }

  /** The intro: the bars whose turn it is leave the floor, others come home (some of them between two beats). */
  private getUp(s: Readonly<Story>, m: Music): void {
    for (let i = 0; i < this.shapes.length; i++) {
      const p = this.shapes[i];
      if (!this.rose[i] && m.pos >= this.rises[i]) { this.rose[i] = true; this.hit('lift', p.letter, 0.7, p.lie.p.x, p.lie.p.z); }
      if (!this.home[i] && m.pos >= this.lands[i]) { this.home[i] = true; this.hits.push({ what: 'home', letter: p.letter, hard: 0.5, x: p.home.x, z: 0, half: 0.5 }); }
    }
  }

  /** A new beat: what lands on it. */
  private onBeat(s: Readonly<Story>, m: Music): void {
    if (s.chapter === 'intro') this.hit('beat', -1, 0.4 * m.amp);
    else if (s.chapter === 'groove') {
      for (let l = 0; l < 5; l++) if (this.up & (1 << l)) this.hit('land', l, 0.7 * m.amp);
    } else if (s.chapter === 'build') {
      for (let k = 0; k < 4; k++) if (Math.abs(s.beatsIn - this.locks[k] - 1) < 0.3) this.hit('lock', k, 1);
      this.hit('beat', -1, 0.3 + 0.5 * s.p);
    } else if (s.chapter === 'drop') {
      this.hit('beat', -1, 1);
    } else if (s.chapter === 'peak') {
      const n = mod(m.index, 16);
      if (n === 0) this.hit('drop', -1, 0.6);
      else if (n >= 12) this.hit('lock', n - 12, 0.8);
      else this.hit('beat', -1, 0.8);
    } else if (s.chapter === 'outro') this.hit('beat', -1, 0.6 * m.amp);
    else if (mod(m.index, 2) === 0) this.hit('drip', -1, 0.7);      // a breakdown: a drop falls into the water
  }

  // ---- One chapter each: where the bar p is --------------------------------------------------------------------------

  private atHome(p: PieceShape, m: Music, out: Pose): void {
    out.p.copy(p.home);
    out.p.y += Math.sin(m.t * 1.1 + p.letter * 0.9) * 0.025;
    out.q.identity();
    out.s = 1;
  }

  /** It lies on the floor and jumps on the kick; its turn come, it rises, turns upright and goes home. */
  private intro(i: number, p: PieceShape, s: Readonly<Story>, m: Music, out: Pose): void {
    const u = clamp01((m.pos - this.rises[i]) / (this.lands[i] - this.rises[i]));
    const hop = Math.sin(Math.PI * clamp01(m.phase / 0.3)) * m.amp * (0.4 + 0.6 * hash(i + 3.1));
    if (u >= 1) { this.atHome(p, m, out); return; }
    // heavy: slow off the floor, a long way up, then faster and faster into its place
    const e = u * u * (0.55 + 0.45 * u * u);
    const f = 1 - e;
    const L = p.lie.p, H = p.home;
    const y1 = L.y + 3.4, y2 = H.y + 2.0;
    out.p.set(
      f * f * f * L.x + 3 * f * f * e * L.x + 3 * f * e * e * mix(L.x, H.x, 0.85) + e * e * e * H.x,
      f * f * f * L.y + 3 * f * f * e * y1 + 3 * f * e * e * y2 + e * e * e * H.y,
      f * f * f * L.z + 3 * f * f * e * L.z + 3 * f * e * e * (H.z + 1.6) + e * e * e * H.z);
    this.q.identity();
    out.q.slerpQuaternions(p.lie.q, this.q, smooth(0.12, 0.95, e));
    out.s = 1;
    const down = 1 - smooth(0, 0.05, u);
    out.p.y += 0.075 * hop * down;
    this.q.setFromAxisAngle(p.axis, 0.035 * hop * down * (i % 2 ? 1 : -1));
    out.q.premultiply(this.q);
  }

  /** It stands in the word; the kick throws its letter up, the bars of it a little apart, and it lands on the next. */
  private groove(p: PieceShape, s: Readonly<Story>, m: Music, variant: number, out: Pose): void {
    this.atHome(p, m, out);
    const n = mod(m.index, 16);
    if (!(THROWS[rowOf(variant)][n] & (1 << p.letter))) return;
    const x = m.phase, h = 4 * x * (1 - x) * m.amp;
    const big = (n % 4 === 3 ? 1.45 : 1) * (0.85 + 0.45 * clamp01(s.p));   // higher as the groove goes on
    const up = p.home.y / 0.8;                       // the top bar of the letter flies highest
    out.p.y += h * big * (1.55 + 0.5 * up);
    out.p.z += h * 0.25;
    if (this.wholeTurn && (n % 4 === 3 || rowOf(variant) === 3)) {
      // once round its upright, all its bars together
      const lc = LETTER_CENTERS[p.letter];
      this.q.setFromAxisAngle(Y_AXIS, TAU * smooth(0.02, 0.96, x));
      this.v.set(p.home.x - lc, 0, 0).applyQuaternion(this.q);
      out.p.x = lc + this.v.x; out.p.z += this.v.z;
      out.q.copy(this.q);
    }
  }

  /** It hangs on its line from EYE, as much bigger as it is farther out, and turns slowly; at EYE itself it is straight. */
  private hang(p: PieceShape, s: Readonly<Story>, m: Music, out: Pose): void {
    const len = s.beatsLeft === null ? 48 : s.beatsIn + s.beatsLeft;
    const open = smooth(0, Math.max(4, Math.min(12, len * 0.35)), s.beatsIn);
    const k = Math.exp(Math.log(p.far) * open);
    out.p.copy(p.home).sub(EYE).multiplyScalar(k).add(EYE);
    out.s = k;
    const w = open * (1 - this.straight()) * Math.min(1, 0.2 + 1.6 / k);   // the giants turn less
    this.e.set(0.2 * w * Math.sin(m.t * 0.17 + p.phase), 0.62 * w * Math.sin(m.t * 0.13 + p.phase * 1.7), 0.1 * w * Math.sin(m.t * 0.11 + p.phase * 2.3));
    out.q.setFromEuler(this.e);
    out.p.y += w * 0.16 * k * Math.sin(m.t * 0.4 + p.phase);
  }

  private straight(): number { return Math.pow(0.5 + 0.5 * Math.cos(this.orbit), 10); }

  /** Where a bar of the ring is, `i` of 14 round it: high overhead, and higher in front of us than behind. */
  private ring(i: number, turned: number, big: number, out: Pose): void {
    const at = TAU * (i * 5 % PIECES) / PIECES, an = at + this.spin, then = at + turned;
    const r = 10.4 + 1.2 * Math.sin(i * 2.4);
    out.p.set(Math.sin(an) * r, 4.1 + 1.0 * Math.cos(an) + 0.6 * Math.sin(i * 1.7), 4 - Math.cos(an) * r);
    // lying along its way, and rolling about its length
    out.q.setFromAxisAngle(Y_AXIS, -then);
    out.q.multiply(this.q.setFromAxisAngle(Z_AXIS, -0.14 * Math.sin(then)));
    out.q.multiply(this.q.setFromAxisAngle(X_AXIS, turned * 1.5 + i));
    out.s = big;
  }

  /**
   * It circles us; its letter's turn come it leaves the ring on a beat, turning no further with it, and slams home on
   * the next. The X waits for the drop.
   */
  private circle(i: number, p: PieceShape, s: Readonly<Story>, out: Pose): void {
    const held = this.held[p.letter];
    this.ring(i, held === held ? held : this.spin, 1.25 + 0.75 * clamp01(s.p), out);   // (the fewer they are, the bigger)
    let u = 0;
    if (p.letter !== X_LETTER) u = clamp01(s.beatsIn - this.locks[p.letter] || 0);
    else if (toWhole(s) !== null) u = (falls(s) ? 1 : 0.97) * clamp01(1 - toWhole(s)! / X_BEATS); // (the last of the way to a drop is the drop's own)
    if (u <= 0) return;
    this.b.p.copy(p.home); this.b.q.identity(); this.b.s = 1;
    const e = slam(u);
    mixPose(out, out, this.b, e);
    // over the top and in from the front
    out.p.z += Math.sin(Math.PI * e) * 2.2;
  }

  /** The drop: it stands, and every kick knocks the word at us. */
  private stand(p: PieceShape, m: Music, out: Pose): void {
    this.atHome(p, m, out);
    const k = smooth(0, 0.07, m.phase) * Math.exp(-m.phase * 6) * (0.4 + 0.6 * m.amp);
    out.p.z += 0.3 * k;
    out.p.x *= 1 + 0.012 * k;
  }

  /** The outro: a shiver runs through the word from the A to the X on every kick. */
  private shiver(p: PieceShape, m: Music, out: Pose): void {
    this.atHome(p, m, out);
    const x = m.phase - (p.home.x + 5) * 0.035;
    if (x <= 0) return;
    const a = m.amp * Math.exp(-x * 6.5) * (1 - smooth(0.6, 0.65, m.phase));
    const w = Math.sin(x * TAU * 7);
    out.p.z += 0.10 * a * w;
    out.p.y += 0.035 * a * Math.sin(x * TAU * 9 + p.phase);
    out.q.setFromAxisAngle(Z_AXIS, 0.03 * a * Math.sin(x * TAU * 8) * (p.home.y >= 0 ? 1 : -1));
  }

  // ---- The peak: a dance of sixteen beats. On every beat the bars land; the word is whole on most of them -------------

  /** The place in the word of the bar that has moved on `k` places among those of its form. */
  private swapped(p: PieceShape, k: number, out: Pose): void {
    const group = this.shapes.filter(function (o) { return o.form === p.form; });
    const to = p.form === 'A' ? p : group[mod(p.nth + k, group.length)];
    out.p.copy(to.home);
    out.s = 1;
    // a stroke in the other's place is that stroke turned half round
    if (p.form === 'stroke' && to !== p) out.q.setFromAxisAngle(Y_AXIS, Math.PI); else out.q.identity();
  }

  /** The bars' places in a figure, on its step j. */
  private figure(what: Figure, j: number, p: PieceShape, m: Music, out: Pose): void {
    const n = p.nth;
    out.q.identity(); out.s = 1;
    if (what === 'tower') {
      // a stack that turns: the long bars crosswise, the A on top, the feet a stair round it, the strokes its wings
      if (p.form === 'long') { out.p.set(0, -1.25 + 0.5 * n, 0); out.q.setFromAxisAngle(Y_AXIS, (n % 2) * Math.PI / 2 + j * Math.PI / 4); }
      else if (p.form === 'A') { out.p.set(0, 2.82, 0); out.q.setFromAxisAngle(Y_AXIS, j * Math.PI / 2); }
      else if (p.form === 'small') { const a = n * TAU / 5 + j * TAU / 10; out.p.set(Math.sin(a) * 2.2, -0.9 + 0.62 * n, Math.cos(a) * 2.2); out.q.setFromAxisAngle(Y_AXIS, a); }
      else { const sd = n ? 1 : -1; out.p.set(sd * 3.7, 0.4 + 0.5 * (j % 2 ? sd : -sd), 0); out.q.setFromAxisAngle(Y_AXIS, (j % 2) * Math.PI + (n ? Math.PI : 0)); }
    } else if (what === 'sun') {
      // rays round the A that step round
      const cy = 1.75;
      if (p.form === 'A') out.p.set(0, cy, 0.2);
      else if (p.form === 'long') { const a = n * TAU / 6 + j * TAU / 24 + TAU / 12; out.p.set(Math.cos(a) * 2.35, cy + Math.sin(a) * 2.35, 0); out.q.setFromAxisAngle(Z_AXIS, a); }
      else if (p.form === 'small') { const a = (n + 0.5) * Math.PI / 5 + (j % 2 ? 0.12 : -0.12); out.p.set(Math.cos(a) * 4.0, cy + Math.sin(a) * 3.0, 0); out.q.setFromAxisAngle(Z_AXIS, a + j * Math.PI / 2); }
      else { const sd = n ? 1 : -1; out.p.set(sd * 4.6, 0.1, 0); out.q.setFromAxisAngle(Y_AXIS, j * Math.PI + (n ? Math.PI : 0)); }
    } else if (what === 'levels') {
      // the long bars on end, as high as the bass, the middle and the highs are loud; a small one rides on each
      const at = p.form === 'long' ? n : p.form === 'small' ? n : 0;
      const band = at < 2 ? m.bass : at < 4 ? m.mid : m.high;
      const beat = hash(at * 7 + m.index * 3), last = hash(at * 7 + (m.index - 1) * 3);
      const x = m.phase, fall = p.form === 'small' ? 1.3 : 2.6;
      const lv = mix(last * Math.exp(-fall), beat * Math.exp(-fall * x), smooth(0, 0.12, x)) * (0.45 + 0.55 * clamp01(band * 1.4));
      if (p.form === 'long') { out.p.set((n - 2.5) * 1.2, -0.75 + 2.3 * lv, 0); out.q.setFromAxisAngle(Z_AXIS, Math.PI / 2); }
      else if (p.form === 'small') out.p.set((n - 2.5) * 1.2, 0.48 + 2.3 * lv, 0);
      else if (p.form === 'A') out.p.set(-4.75, 0, 0);
      else { this.swapped(p, j, out); out.p.x += 0.6; }
    } else {
      // a gate of bars, an A like the great ones: three to a leg, the A in its notch
      const leg = Math.atan2(5.4, 2.9);
      if (p.form === 'long') { const sd = n < 3 ? -1 : 1, t = [0.1, 0.45, 0.8][n % 3]; out.p.set(sd * mix(3.7, 0.55, t), mix(-1.1, 4.4, t), 0); out.q.setFromAxisAngle(Z_AXIS, sd < 0 ? leg : -leg); out.q.multiply(this.q.setFromAxisAngle(X_AXIS, j * Math.PI / 2)); }
      else if (p.form === 'small') { const a = n * TAU / 5 + j * TAU / 10; out.p.set(Math.sin(a) * 1.75, 0.35 + 0.25 * Math.cos(a), Math.cos(a) * 1.3); out.q.setFromAxisAngle(Y_AXIS, a); }
      else if (p.form === 'A') { out.p.set(0, 0.1, 0); out.q.setFromAxisAngle(Y_AXIS, j * Math.PI / 2); }
      else { const sd = n ? 1 : -1; out.p.set(sd * 5.3, 0.2, 0); out.q.setFromAxisAngle(Y_AXIS, j * Math.PI + (n ? Math.PI : 0)); }
    }
  }

  /** Where the bar is on beat n (0..16) of the phrase. */
  private onStep(n: number, p: PieceShape, m: Music, variant: number, out: Pose): void {
    if (n >= 16 || n < 8) { this.swapped(p, n >= 16 ? 0 : SWAPS[rowOf(variant)][n], out); return; }
    if (n >= 12 && p.letter <= n - 12) { this.swapped(p, 0, out); return; }   // letter by letter it comes back
    this.figure(FIGURES[mod(variant, 4)], n < 10 ? 0 : 1, p, m, out);   // two beats each: long enough to be seen
  }

  private dance(i: number, p: PieceShape, m: Music, variant: number, out: Pose): void {
    const n = mod(m.index, 16), x = m.phase;
    this.onStep(n, p, m, variant, this.a);
    this.onStep(n + 1, p, m, variant, this.b);
    // it waits, then goes, and is there on the beat
    const e = slam((x - 0.25) / 0.75);
    const way = this.v2.subVectors(this.b.p, this.a.p).length();
    mixPose(out, this.a, this.b, e);
    if (e > 0 && way > 0.05) {
      const arc = Math.sin(Math.PI * e) * Math.min(1.5, 0.3 * way);
      const sd = i % 2 ? 1 : -1;
      out.p.z += arc * sd * 1.2;
      out.p.y += arc * 0.45 * (i % 3 === 0 ? 1 : -0.4);
    }
    // on the beats where the word stays as it is, its bars flip over in a wave from the A to the X
    const row = SWAPS[rowOf(variant)];
    if (n < 7 && row[n] === row[n + 1]) {
      const t = smooth(0, 1, clamp01((x - 0.12 - (p.home.x + 5) * 0.035) / 0.5));
      this.q.setFromAxisAngle(p.form === 'A' || p.form === 'stroke' ? Y_AXIS : X_AXIS, TAU * t);
      out.q.multiply(this.q);
    } else if (n < 8 && p.form === 'A') {
      out.q.multiply(this.q.setFromAxisAngle(Y_AXIS, TAU * smooth(0.25, 1, x)));   // the A has nobody to change with: it turns
    }
    // the landing: a short knock towards us
    out.p.z += 0.16 * Math.sin(Math.min(x, 0.25) / 0.25 * Math.PI) * Math.exp(-x * 5);
  }
}

// ---- The story: the light of the stage ------------------------------------------------------------------------------

/** Every light of the stage, as a level about 0..1. */
export interface Stage {
  edge: number;     // the bars' glowing edges
  heat: number;     // hot metal that cools: patches, a deeper colour
  win: number;      // the tiny windows in the bars' flanks, and how many of them are lit
  filled: number;
  key: number;      // the light the chrome mirrors
  door: number;     // the A of light, at the hall's end or on the horizon outside
  foot: number;     // how dark it is where the word stands in front of it
  hot: number;      // how far it and the pillars' slits have gone from their colour to the word's
  strip: number;    // the slits in the pillars
  chase: number;    // how much a light runs down them on the beat
  lit: number;      // how many rows of pillars are on
  word: number;     // what the word throws on the hall
  beams: number;
  grid: number;
  gates: number;
  sky: number;
  stars: number;
  mist: number;
  haze: number;     // how bright the air is that the far things fade into
  dust: number;
  trail: number;
  ghost: number;    // the hologram of the word
  chips: number;
  calm: number;     // the floor is still water
  top: number;      // how high the mist stands
  ring: number;     // the ring of light that runs over the floor on every kick
}
const STAGES: Record<Chapter, Stage> = {
  intro:     { edge: 0.4,  heat: 0,   win: 0.2,  filled: 0.1,  key: 0.45, door: 0.35, foot: 0.6, hot: 0,   strip: 0.0,  chase: 0.3, lit: -1, word: 0.3, beams: 0.25, grid: 0,    gates: 0.1,  sky: 0.35, stars: 0.6, mist: 0.9,  haze: 1.3, top: 1,   dust: 0.6, trail: 0, ghost: 0,    chips: 0, calm: 0.9, ring: 0.5 },
  groove:    { edge: 0.8,  heat: 0,   win: 0.35, filled: 0.15, key: 0.55, door: 0.6,  foot: 0,   hot: 0,   strip: 0.4,  chase: 0.7, lit: 9,  word: 0.7, beams: 0.35, grid: 0.1,  gates: 0.35, sky: 0.5,  stars: 0.4, mist: 0.5,  haze: 0.9, top: 1,   dust: 0.7, trail: 0, ghost: 0.05, chips: 0, calm: 0.6, ring: 1 },
  breakdown: { edge: 0.42, heat: 0,   win: 0.7,  filled: 0.06, key: 0.8,  door: 0.55, foot: 0,   hot: 0,   strip: 0.3,  chase: 0,   lit: 9,  word: 0.2, beams: 0.25, grid: 0.03, gates: 0.3,  sky: 0.6,  stars: 1,   mist: 0.6,  haze: 1.9, top: 1,   dust: 0.8, trail: 0, ghost: 0,    chips: 1, calm: 1,   ring: 0 },
  build:     { edge: 0.6,  heat: 0,   win: 0.6,  filled: 0.6,  key: 0.5,  door: 0.6,  foot: 1,   hot: 0,   strip: 0.3,  chase: 1,   lit: 9,  word: 0.4, beams: 0.3,  grid: 0.1,  gates: 0.25, sky: 0.45, stars: 0.6, mist: 0.6,  haze: 1.2, top: 1.2, dust: 1,   trail: 0, ghost: 0.5,  chips: 1, calm: 0.4, ring: 1 },
  drop:      { edge: 0.75, heat: 0,   win: 0.45, filled: 0.7,  key: 0.9,  door: 0.75, foot: 1,   hot: 0.2, strip: 1.0,  chase: 0.6, lit: 9,  word: 1.4, beams: 0.6,  grid: 0.8,  gates: 1,    sky: 1,    stars: 0.2, mist: 0.12, haze: 1,   top: 1,   dust: 1,   trail: 0, ghost: 0.3,  chips: 1, calm: 0,   ring: 1 },
  peak:      { edge: 0.75, heat: 0,   win: 0.45, filled: 0.7,  key: 0.85, door: 0.45, foot: 0.7, hot: 0,   strip: 1,    chase: 0.6, lit: 9,  word: 1,   beams: 0.45, grid: 0.85, gates: 0.85, sky: 0.8,  stars: 0.4, mist: 0.12, haze: 1,   top: 1,   dust: 1,   trail: 1, ghost: 0.35, chips: 0, calm: 0,   ring: 1 },
  outro:     { edge: 0.85, heat: 0.3, win: 0.35, filled: 0.6,  key: 0.6,  door: 0.5,  foot: 0,   hot: 0,   strip: 0.3,  chase: 0.5, lit: 9,  word: 0.6, beams: 0.12, grid: 0.08, gates: 0.12, sky: 0.36, stars: 0.6, mist: 0.3,  haze: 1,   top: 1,   dust: 0.5, trail: 0, ghost: 0.02, chips: 0, calm: 1,   ring: 0.6 },
};
/** What a long chapter comes to at its end (p 1): each has somewhere to go, so that its end is a place its beginning was not. */
const GROWS: Partial<Record<Chapter, Partial<Stage>>> = {
  // the hall wakes: more light comes with every phrase
  groove: { edge: 0.95, key: 0.7, door: 1.0, strip: 0.85, chase: 1.1, word: 1.1, beams: 0.6, grid: 0.22, sky: 0.75, stars: 0.2, mist: 0.4 },
  // window by window the giants light up, the A grows bright, the mist rises over the water
  breakdown: { edge: 0.5, win: 1, filled: 1, key: 1.25, door: 1.25, strip: 0.5, sky: 1.1, stars: 0.5, mist: 1.15, haze: 3.4, top: 2.6, dust: 1.1 },
  peak: { edge: 0.85, key: 0.95, door: 0.85, beams: 0.8, grid: 1.05, gates: 1.1, sky: 1.15, stars: 0.2 },
};
const LIGHTS = Object.keys(STAGES.groove) as Array<keyof Stage>;

/** How far the outro's metal has cooled, 0 to 1. */
function cooled(s: Readonly<Story>): number { return 1 - Math.exp(-s.beatsIn / (s.beatsLeft === null ? 24 : Math.max(8, 0.4 * (s.beatsIn + s.beatsLeft)))); }

/** How far an outro looks away from the word, to the A of light over the water: once, where it is long enough to come back. */
function looksAway(s: Readonly<Story>): number {
  const long = s.beatsLeft === null ? 1 : smooth(52, 60, s.beatsIn + s.beatsLeft);
  return s.chapter === 'outro' ? long * smooth(28, 36, s.beatsIn) * (1 - smooth(43, 52, s.beatsIn)) : 0;
}

/** The stage's light at this point of the story: each chapter's own, and what grows through it. */
export function stageFor(s: Readonly<Story>, out: Stage): Stage {
  Object.assign(out, STAGES[s.chapter]);
  const p = clamp01(s.p), end = GROWS[s.chapter];
  if (end) for (const k of Object.keys(end) as Array<keyof Stage>) out[k] = mix(out[k], end[k]!, p);
  if (s.chapter === 'intro') {
    out.edge += 0.3 * p; out.key += 0.15 * p; out.door += 0.25 * p; out.strip = 0.4 * p; out.lit = -1 + 9 * p; out.word += 0.4 * p;
  } else if (s.chapter === 'build') {
    const h = p * p;
    out.edge += 0.45 * p; out.key += 0.35 * p; out.door += 0.6 * h; out.strip += 0.9 * h; out.word += 0.6 * p; out.beams += 0.5 * h; out.hot = 0.85 * h;
    out.grid += 0.4 * h; out.gates += 0.35 * h; out.sky += 0.4 * h; out.mist -= 0.45 * p; out.dust += 0.8 * p; out.calm -= 0.4 * p;
    out.ghost = (out.ghost + 0.3 * p) * smooth(2, 5, s.beatsIn);   // (the camera is back in front of the word by then)
    // the last beats, when they are known: the lights go down, and only the word and its gap are left
    if (s.toDrop !== null) {
      const hush = 1 - 0.82 * smooth(2, 0.6, s.toDrop);
      out.key *= hush; out.door *= hush; out.strip *= hush; out.beams *= hush; out.gates *= hush; out.sky *= hush; out.grid *= hush; out.edge *= 0.5 + 0.5 * hush;
    }
  } else if (s.chapter === 'drop') out.trail = smooth(5, 10, s.beatsIn);
  else if (s.chapter === 'outro') {
    const c = cooled(s);
    out.edge -= 0.5 * c; out.heat += 0.7 * c; out.key -= 0.26 * c; out.door -= 0.24 * c; out.strip -= 0.18 * c; out.word -= 0.3 * c; out.sky -= 0.18 * c;
    out.stars += 0.4 * c; out.mist += 0.35 * c; out.top += 0.8 * c; out.filled -= 0.45 * c; out.gates -= 0.07 * c; out.beams -= 0.08 * c;
    out.door += 0.75 * looksAway(s);
  }
  return out;
}

/**
 * How near the A of light is: the show goes towards it. In the hall, how many units of the way to it are behind us (the
 * groove and the build go nearer); outside, where it stands: the peak goes to it, the outro leaves it behind.
 */
export function nearing(s: Readonly<Story>): { hall: number; outside: number } {
  const p = clamp01(s.p);
  const hall = s.chapter === 'intro' ? 0 : s.chapter === 'groove' ? 24 * p : s.chapter === 'build' ? 24 + 10 * p : 24;
  const outside = s.chapter === 'peak' ? mix(-200, -112, p) : s.chapter === 'breakdown' ? mix(-112, -100, p) : s.chapter === 'build' ? mix(-100, -95, p)
    : s.chapter === 'outro' ? mix(-150, -270, cooled(s)) : -175;
  return { hall, outside };
}

/** The way through a drop: at [beat, units behind us, units a beat]. After it the peak's even speed. */
const DROP_WAY = [[3, 0, 0], [8, 16, 5], [10, 32, 8], [12, 48, 11], [13, 64, 16], [14, 80, 16], [15, 96, 16], [16, 112, PEAK_SPEED]];
/**
 * How far the drop has taken us, `n` beats of the music after its downbeat: slowly, then faster and faster down the hall
 * and out. Everything that goes through the word stands 16 units from the next (the hall's rows, the gates with those
 * between them), and the A of light in line with them. The way is a whole number of those 16 on the beats above, so all
 * of them go through the word on a beat.
 */
function dropWay(n: number): number {
  const W = DROP_WAY, last = W[W.length - 1];
  if (n <= W[0][0]) return 0;
  if (n >= last[0]) return last[1] + (n - last[0]) * last[2];
  let i = 0;
  while (n >= W[i + 1][0]) i++;
  const [a, from, va] = W[i], [b, to, vb] = W[i + 1], len = b - a, u = (n - a) / len, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * from + (u3 - 2 * u2 + u) * len * va + (3 * u2 - 2 * u3) * to + (u3 - u2) * len * vb;
}
/**
 * What stands at z after a step of `go` units has to move on top of it, to be a whole number of `gap` from `way`:
 * slower or faster than the world, until it is, and never backwards.
 */
function toLine(z: number, way: number, gap: number, go: number): number {
  return Math.max(-0.35 * go, Math.min(0.5 * go, way + gap * Math.round((z - way) / gap) - z));
}

/**
 * How far the wall of slabs stands before the word, at beat `n` of the music in the chapter: in a peak it rises over four
 * beats, from the sides to the middle, hides the word for three, and is gone again on the phrase's first beat.
 */
export function wallFor(s: Readonly<Story>, n: number): number {
  const x = s.chapter === 'peak' && n >= WALL_AT - 8 ? mod(n - WALL_AT + 8, WALL_EVERY) : 0;
  return smooth(0, 4, x) * (1 - smooth(6.6, 8, x));
}
/**
 * Whether the camera has left the word behind and gone on down the hall: in the groove's sixth phrase, and every eighth after
 * it, where there is time to come back. (By the groove's own beats: the page's count of phrases starts nowhere in particular.)
 */
export function passing(s: Readonly<Story>): boolean {
  const n = Math.floor(s.beatsIn / 16);
  return s.chapter === 'groove' && n % 8 === 5 && (s.beatsLeft === null || s.beatsIn + s.beatsLeft >= 16 * n + 24);
}
/** How many beats the camera takes past the word, and back; and the number that stands for that shot among the phrases'. */
const RUN_PASS = 7.5, PASS = 8;
/** On its way past the word the camera keeps this far to the side of it. */
const ROUND = 10;

/** How fast the world runs past outside the drop, in units a beat. The hall stands still. */
function paceFor(s: Readonly<Story>, open: number): number {
  if (s.chapter === 'peak') return PEAK_SPEED;
  if (s.chapter === 'groove') return 0.6 * open;
  if (s.chapter === 'build') return (0.3 + 2 * s.p * s.p) * open;
  return 0.3 * open;
}

// ---- The story: the camera ------------------------------------------------------------------------------------------

export interface Shot { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number; roll: number }
export function shot(): Shot { return { x: 0, y: 0, z: 14, lx: 0, ly: 0, lz: 0, fov: 38, roll: 0 }; }
const SHOT_KEYS = Object.keys(shot()) as Array<keyof Shot>;
function setShot(o: Shot, x: number, y: number, z: number, lx: number, ly: number, lz: number, fov: number, roll: number): Shot {
  o.x = x; o.y = y; o.z = z; o.lx = lx; o.ly = ly; o.lz = lz; o.fov = fov; o.roll = roll;
  return o;
}
/** How far off the word is as wide as `share` of the frame. */
function wordAt(share: number, fov: number, aspect: number): number {
  return DEPTH / 2 + LOGO_WIDTH * 0.5 / share / (Math.tan(fov * Math.PI / 360) * aspect);
}

/** Where the camera stands and looks: a function of the story, the phrase, the time (it always drifts) and the float. */
export function shotFor(s: Readonly<Story>, variant: number, t: number, orbit: number, aspect: number, out: Shot): Shot {
  // (the shots go round by another count than the throws and the figures, and every second four are seen from the other side)
  const v = rowOf(variant), sg = Math.floor(variant / 4) % 2 ? -1 : 1;
  const d1 = Math.sin(t * 0.13), d2 = Math.sin(t * 0.09 + 1.3);
  // a frame narrower than 16:9 stands further back, so the word is never cut
  const wide = Math.max(1, (16 / 9) / Math.max(aspect, 0.3));
  if (s.chapter === 'intro') {
    // low among the bars, then back and up as they become a word
    const e = smooth(0.05, 1, s.p);
    setShot(out, mix(-4.6, -1.0, e) + 0.6 * d1, mix(-0.75, 0.0, e) + 0.12 * d2, mix(8.6, 17, e), mix(0.4, 0, e), mix(-1.1, 0.9, e), mix(-3, 0, e), mix(44, 40, e), 0);
  } else if (s.chapter === 'groove') {
    // past the word and on, towards the A: it is behind us until the next phrase
    const on = mod(s.beatsIn, 16) / 16;
    if (passing(s)) setShot(out, 13 - 5 * on + 1.5 * d1, -0.4 + 0.3 * d2, -13 - 13 * on, 2.5, 9 + 3 * on, -60 - 20 * on, 46, 0.03 * d2);
    else if (v === 0) setShot(out, 1.2 * d1, mix(3.9, 2.9, s.p) + 0.4 * d2, mix(27, 22, s.p), 0, 3.4, -20, 38, 0);
    else if (v === 1) setShot(out, sg * (-12 + 1.5 * d1), -1.05, 18 + d2, sg * 1.2, 2.6, -4, 40, 0);
    else if (v === 2) setShot(out, sg * (7 + 2 * d1), 7.5 + 0.8 * d2, 22, 0, 0.6, -5, 38, 0);
    else setShot(out, sg * (11.5 + d1), 0.4 + 0.4 * d2, 15, sg * 0.4, 1.7, -3, 42, 0);
  } else if (s.chapter === 'breakdown') {
    // into the field of bars, between them, and back to the one point where they are the word; it always looks towards
    // the light at the far end, so what it passes comes into the frame from beside it
    const c = 0.5 - 0.5 * Math.cos(orbit), sn = Math.sin(orbit);
    const far = Math.min(1, c * 2), z = EYE.z - FLOAT.deep * c;
    setShot(out, FLOAT.side * sn, EYE.y + FLOAT.high * c + 0.9 * sn * sn, z, FLOAT.side * 0.35 * sn, 0.1 + 3.4 * far, z - 13 - 20 * far, 46 + 8 * Math.min(1, c * 3), -0.05 * sn);
  } else if (s.chapter === 'build') {
    const e = s.p * s.p;
    // lower and nearer as it rises, and swaying round the word
    const a = 0.42 * Math.sin(s.beatsIn * 0.1) * (1 - 0.8 * e), d = mix(17.5, 13, e);
    setShot(out, Math.sin(a) * d, mix(0.5, -0.9, e) + 0.2 * d2, Math.cos(a) * d, 0, mix(1.9, 0.9, e), 0, mix(46, 54, e), 0.03 * Math.sin(t * 0.7) * s.p);
  } else if (s.chapter === 'drop') {
    // the word as wide as the screen, and it stays that wide while the lens opens and the hall runs past
    // (on a screen wider than 16:9 the lens is as wide across as there, not wider: the camera stays as far off)
    const lens = 38 + 20 * smooth(3, 13, s.beatsIn);
    const fov = Math.atan(Math.tan(lens * Math.PI / 360) * Math.min(1, (16 / 9) / aspect)) * 360 / Math.PI;
    setShot(out, 0.12 * d1, 0.05, wordAt(0.87, fov, aspect), 0, 0.05, 0, fov, 0);
    return out;
  } else if (s.chapter === 'peak') {
    if (v === 0) setShot(out, 2 * d1, -0.5 + 0.2 * d2, 14.2, 0, 1.25, 0, 44, 0.02 * d1);
    else if (v === 1) setShot(out, sg * (-6 + d1), -1.0, 12, sg * 0.6, 1.15, 0, 46, sg * -0.03);
    else if (v === 2) setShot(out, sg * (5.5 + 1.5 * d1), 4.6 + 0.5 * d2, 13.2, 0, 0.7, -1, 44, sg * 0.02);
    else setShot(out, sg * (4.4 + d1), -1.1, 11.4, sg * -0.4, 1.5, 0, 50, sg * 0.05);
  } else {
    // slowly away from it, from its side, so that the A of light stands beside the word and not behind a letter of it
    const e = 1 - Math.exp(-s.beatsIn / 150), z = mix(12, 23, e);
    // (and once away from the word, to the A alone: the lens grows long, and it stands large over the water)
    const off = looksAway(s);
    setShot(out, 0.54 * z + 0.8 * d1, -0.7 + 0.2 * d2, z, mix(0.7, 0.54 * z + 1.6, off), mix(mix(0.6, 1.6, e), 1.1, off), mix(0, z - 25, off), 42 - 24 * off, 0.02 * off);
  }
  if (wide > 1) { out.x *= wide; out.z = out.lz + (out.z - out.lz) * wide; }
  return out;
}
/** How many beats the camera takes to run over into a chapter's shot, and into a new phrase's. */
const RUN_SHOT: Record<Chapter, number> = { intro: 6, groove: 6, breakdown: 6, build: 5, drop: 0.12, peak: 3, outro: 8 };
const RUN_PHRASE: Partial<Record<Chapter, number>> = { groove: 4, peak: 2 };

// ---------------------------------------------------------------------------------------------------------------------
// The scene

// Colour routing: for each role, a weight over the palette's (a, b, c), one set per routing.
// Roles: body, edge, beamA, beamB, gate, grid, horizon, halo
const ROUTES: number[][][] = [
  [[1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 1, 0]],
  [[0.5, 0.5, 0], [0, 0, 1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1]],
];
const ROLES = 8;
const WHITE = new THREE.Color(1, 1, 1);

type Uni = Record<string, THREE.IUniform>;

export class Letters extends Base {
  name = 'Letters';
  kind: Kind = 'peak';
  bloom = 0.75;
  split = 0.35;          // the bars' thin bright edges fall apart into three colours at the frame's sides with all of it
  camera = persp(38);
  /** It tells its own story, and the X that lands is its own bang. */
  story = { drop: 'own' as const };
  /** What it teases itself with over another scene. */
  hint = new LettersHint();
  /** Its own exit and entrance (transitions-interface.md; OwnMove). */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, phrase: { own: 3, under: 'fade' }, return: { own: 3, under: 'fade' } },
  };

  private shapes = pieceShapes();
  private stands = standsOf(this.shapes);
  private bars = new Bars(this.shapes);
  private mv = new OwnMove();
  private meshes: THREE.Mesh[] = [];
  private pieceU: Uni[] = [];
  private glow: number[] = [];       // each bar's edges' flash (a landing), decaying
  private floor: Reflector;
  private floorU: Uni;
  private skyMesh: THREE.Mesh;
  private skyU: Uni;
  private gates: THREE.Mesh[] = [];
  private gateU: Uni[] = [];
  private door: THREE.Mesh;
  private doorU: Uni;
  private beams: THREE.Mesh[] = [];
  private beamU: Uni[] = [];
  private passSide = 1;       // the side the camera goes past the word on
  private round = 0;          // how far it is held to that side near the word: 1 from the flight's beginning until it is back in front
  private mirrored = false;   // its shot is seen from the other side
  private straight = 0;       // where it would be, were it not held aside
  private backTo: number | null = null;   // on its way back: the phrase whose shot it goes to
  private wallMesh: THREE.Mesh;
  private heard = new THREE.Vector4();
  private wall = 0;           // how far the wall of slabs has risen
  private meter = { value: new THREE.Vector4() }; // how high the music stands in it: its lows, mids and highs, and the beat
  private mists: THREE.Mesh[] = [];
  private mistU: Uni[] = [];
  private ghostU: Uni;
  private sparkU: Uni;
  private dustU: Uni;
  private chipU: Uni;
  private hallU: Uni;
  private slabU: Uni;
  private flareU: Uni;
  private burstU: Uni;
  private trailU: Uni;

  /** The stage's light as the chrome and the walls see it: the same uniforms in every material (LIGHT). */
  private lightU = {
    uHorizon: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uKeyCol: { value: new THREE.Color() },
    uStripCol: { value: new THREE.Color() }, uDoorCol: { value: new THREE.Color() }, uFogCol: { value: new THREE.Color() },
    uOpen: { value: 0 }, uKey: { value: 0 }, uStrip: { value: 0 }, uDoor: { value: 0 }, uDoorZ: { value: DOOR_Z }, uHallD: { value: 0 }, uHallUp: { value: 1 },
    uSlide: { value: 0 }, uSkyL: { value: 0 }, uFogDen: { value: 0.0075 },
  };
  private barU = {
    uBP: { value: [] as THREE.Vector4[] }, uBQ: { value: [] as THREE.Vector4[] }, uBH: { value: [] as THREE.Vector4[] },
    uBody: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() }, uSweepCol: { value: new THREE.Color() },
    uWinCol: { value: new THREE.Color() }, uGridCol: { value: new THREE.Color() },
    uSweep: { value: new THREE.Vector2(-20, 0) }, uScan: { value: new THREE.Vector2(0, 0) },
    uGlow: { value: 1 }, uWin: { value: 0 }, uFilled: { value: 0 }, uHeat: { value: 0 }, uChill: { value: new THREE.Vector2(0, 0) }, uPair: { value: 1 },
    uScroll: { value: 0 }, uGridL: { value: 0 },
  };

  // colour routing
  private route = 0;
  private w: number[][] = [];
  private roleCol: THREE.Color[] = [];

  // what runs on between frames
  private fresh = true;
  private lastBeats = NaN;
  private wasEntering = false;
  private falling = false;           // the own entrance is into the intro: the bars fall on to the floor
  private thud = [false, false, false];
  private amp = 0;
  private voice = 0;                 // a voice that sounds, softened: the windows and the A at the end answer it
  private twin = 0;                  // from the second drop on there are gates between the gates
  private whirl = 0;                 // how fast the build's ring goes, softened as it ends
  private blast = 0;                 // how much of the chips' place is the drop's
  private near = 0;                  // how nearly the breakdown's bars are the word again, softened
  private stage: Stage = Object.assign({}, STAGES.groove);
  private want: Stage = Object.assign({}, STAGES.groove);
  private dist = 0;                  // the world's way, wrapped at DIST_WRAP
  private pace = 0;
  private gateD = 0;                 // the gates' own way: the world's, held to the music's bars in the drop and the peak
  private gateLit = 0;               // how brightly they stood there on the last frame
  private lastPos = 0;               // where the music's count was on it
  private hallD = 0;                 // how far the hall has run past
  private up = 1;                    // how far it stands
  private farA = 0;                  // how far the A outside is lit, and where it stands
  private farZ = FAR_Z;
  private stride = 0;                // how much nearer to the A in the hall the story has come before the drop
  private lift = 0;                  // how far the dust has risen
  private shake = 0;
  private knock = 0;                 // the last big hit, decaying: the lens streak, the hologram, the shock on the floor
  private knockAt = -99;             // in beats of the scene
  private dropAt = -99;
  private sweepAt = -99;
  private beamAng = [0, 0, 0, 0, 0, 0];
  private slot = 0;
  private rips: Array<{ x: number; z: number; at: number; amt: number }> = [];
  private rip = 0;
  private waves: Array<{ at: number; h: number; speed: number; w: number }> = [];
  private wave = 0;
  // the camera: its shot, and the one it was in when that changed
  private aimShot = shot();
  private off: Shot = shot();
  private shown = shot();
  private runShot = 99;
  private runShotLen = 1;
  private lastChapter: Chapter | null = null;
  private lastShotKey = -1;
  private lastIn = 0;
  private tmpC = new THREE.Color();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private look = new THREE.Vector3();
  private at: Pose[] = this.shapes.map(pose);   // the bars as drawn: the story's, with the own move on top

  constructor() {
    super();
    const R = rng(0xA9E7);
    this.camera.layers.enable(1);
    for (let r = 0; r < ROLES; r++) { this.w.push(ROUTES[0][r].slice()); this.roleCol.push(new THREE.Color()); }
    for (let i = 0; i < RIPPLES; i++) this.rips.push({ x: 0, z: 0, at: -99, amt: 0 });
    for (let i = 0; i < WAVES; i++) this.waves.push({ at: -99, h: 0, speed: 1, w: 1 });

    // ---- The bars ----
    this.stands.forEach((st) => {
      this.barU.uBP.value.push(new THREE.Vector4(0, 0, 0, 1));
      this.barU.uBQ.value.push(new THREE.Vector4(0, 0, 0, 1));
      this.barU.uBH.value.push(new THREE.Vector4(st.h.x, st.h.y, st.h.z, 0));
    });
    this.shapes.forEach((p, i) => {
      const mate = p.form === 'stroke' ? this.shapes[i === 12 ? 13 : 12] : null;
      const u: Uni = Object.assign({
        uPoly: { value: p.poly }, uMate: { value: mate ? mate.poly.map(function (q) { return q.clone().add(new THREE.Vector2(mate.home.x - p.home.x, mate.home.y - p.home.y)); }) : p.poly },
        uHome: { value: new THREE.Vector2(p.home.x, p.home.y) }, uSelf: { value: i }, uPulse: { value: 0 }, uTime: U.uTime,
      }, this.barU, this.lightU);
      if (!mate) u.uPair = { value: 0 };
      const mesh = new THREE.Mesh(p.geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: PIECE_VS, fragmentShader: PIECE_FS }));
      mesh.position.copy(p.home);
      mesh.frustumCulled = false;
      this.meshes.push(mesh); this.pieceU.push(u); this.glow.push(0);
      this.scene.add(mesh);
    });

    // ---- The floor: a mirror (renders the scene once more, at half size) ----
    this.floor = new Reflector(new THREE.PlaneGeometry(400, 400), {
      textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 4,
      shader: { name: 'LettersFloor', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } }, vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS },
    });
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = FLOOR_Y;
    this.floorU = (this.floor.material as THREE.ShaderMaterial).uniforms;
    const spots: THREE.Vector4[] = [], rips: THREE.Vector4[] = [];
    for (let i = 0; i < PIECES; i++) spots.push(new THREE.Vector4(0, 0, 0, 1));
    for (let i = 0; i < RIPPLES; i++) rips.push(new THREE.Vector4(0, 0, 9, 0));
    Object.assign(this.floorU, {
      uScroll: { value: 0 }, uInt: { value: 0 }, uTime: U.uTime, uCalm: { value: 0 },
      uGrid: { value: new THREE.Color() }, uGlowCol: { value: new THREE.Color() }, uShockCol: { value: new THREE.Color() },
      uFogCol: this.lightU.uFogCol, uFogDen: { value: 0.011 }, uPieces: { value: spots }, uRip: { value: rips },
      uShock: { value: new THREE.Vector2(0, 0) }, uRing: { value: new THREE.Vector2(0, 0) },
    });
    this.scene.add(this.floor);

    // ---- The slabs ----
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cells = new Float32Array(SLABS_X * SLABS_Z * 3);
    for (let i = 0; i < SLABS_X * SLABS_Z; i++) {
      cells[i * 3] = ((i % SLABS_X) - (SLABS_X - 1) / 2) * SLAB;
      cells[i * 3 + 1] = (Math.floor(i / SLABS_X) - SLABS_Z + 9.5) * SLAB;
      cells[i * 3 + 2] = Math.floor(i / SLABS_X);
    }
    const slabGeo = instanced(box, { aCell: [cells, 3] });
    const wv: THREE.Vector4[] = [];
    for (let i = 0; i < WAVES; i++) wv.push(new THREE.Vector4(0, 0, 1, 0));
    this.slabU = Object.assign({ uWave: { value: wv }, uShiftZ: { value: 0 }, uRow: { value: 0 }, uNear: { value: 0.22 }, uRise: { value: 0 }, uBeatK: { value: 0 }, uMeter: { value: new THREE.Vector4(0, 0, 0, -1) }, uShockCol: { value: new THREE.Color() }, uBody: this.barU.uBody }, this.lightU);
    const cols = new Float32Array(WALL_N * 3);
    for (let i = 0; i < WALL_N; i++) { const k = i - (WALL_N - 1) / 2, d = Math.abs(k) / ((WALL_N - 1) / 2); cols.set([k * SLAB, 1 - d, 3.9 + 1.1 * hash(i + 0.5) - 0.8 * d], i * 3); }
    this.wallMesh = this.add(instanced(box, { aCol: [cols, 3] }), { uniforms: Object.assign({}, this.slabU, { uMeter: this.meter }), vertexShader: WALL_VS, fragmentShader: SLAB_FS }, 0);
    this.add(slabGeo, { uniforms: this.slabU, vertexShader: SLAB_VS, fragmentShader: SLAB_FS }, 0);

    // ---- The hall: pillars, and a frame across each pair of them, in line with the A at its end (as LIGHT mirrors them) ----
    const hp = new Float32Array(HALL_ROWS * 3 * 4), hs = new Float32Array(HALL_ROWS * 3 * 3);
    for (let i = 0; i < HALL_ROWS * 3; i++) {
      const row = Math.floor(i / 3), k = i % 3;
      hp.set([k === 0 ? -HALL_X : k === 1 ? HALL_X : 0, k === 2 ? HALL_H - 5 : 0, 16 - HALL_GAP * row, row], i * 4);
      hs.set(k === 2 ? [HALL_X * 2 - 4, 3, 2.4] : [4, HALL_H, 4], i * 3);
    }
    this.hallU = Object.assign({
      uWordCol: this.barU.uEdge, uWord: { value: 0 }, uChaseAt: { value: 0 }, uChase: { value: 0 }, uLit: { value: 9 },
    }, this.lightU);
    this.add(instanced(box, { aPos: [hp, 4], aSize: [hs, 3] }), { uniforms: this.hallU, vertexShader: HALL_VS, fragmentShader: HALL_FS }, 0);

    // ---- Sky ----
    this.skyU = Object.assign({ uZenith: { value: new THREE.Color() }, uTime: U.uTime, uKickL: { value: 0 }, uStars: { value: 0 } }, this.lightU);
    this.skyMesh = this.add(new THREE.SphereGeometry(180, 48, 24), { uniforms: this.skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: false }, 0);
    this.skyMesh.renderOrder = -10;

    // ---- Gates: giant A's, the outline read from the A of logo.ts; and the one at the hall's end ----
    const aGeo = letterGeometries({ depth: 1, bevel: 0 })[0];
    const aPoly = outlineOf(aGeo).map(function (q) { return q.multiplyScalar(GATE_PX * 120); });
    aGeo.dispose();
    const gateGeo = new THREE.PlaneGeometry(250 * GATE_PX, 290 * GATE_PX);
    const gateFrag = gateFS(aPoly.length);
    const gate = (col: THREE.IUniform | null, fill: number): { m: THREE.Mesh; u: Uni } => {
      const u: Uni = { uPoly: { value: aPoly }, uCol: col || { value: new THREE.Color() }, uAmt: { value: 0 }, uFlare: { value: 0 }, uTime: U.uTime, uFogDen: { value: 0.012 }, uFill: { value: fill }, uFoot: { value: new THREE.Vector2(0, 0) } };
      const m = this.add(gateGeo, Object.assign({ uniforms: u, vertexShader: GATE_VS, fragmentShader: gateFrag, side: THREE.DoubleSide }, GLOWS), 0);
      // the plane's centre is the logo's middle line; the A's baseline stands on the floor
      m.position.set(0, FLOOR_Y + 120 * GATE_PX, 0);
      return { m, u };
    };
    for (let i = 0; i < GATE_N; i++) { const g = gate(null, 0); this.gates.push(g.m); this.gateU.push(g.u); }
    const dr = gate(this.lightU.uDoorCol, 1);
    this.door = dr.m; this.doorU = dr.u;

    // ---- Beams ----
    const BEAM_LEN = 70;
    const beamGeo = new THREE.ConeGeometry(2.6, BEAM_LEN, 32, 1, true);
    beamGeo.translate(0, -BEAM_LEN / 2, 0);   // apex at the origin, the cone opens along -y
    for (let i = 0; i < 6; i++) {
      const u: Uni = { uCol: { value: new THREE.Color() }, uAmt: { value: 0 }, uTime: U.uTime, uLen: { value: BEAM_LEN } };
      this.beams.push(this.add(beamGeo, Object.assign({ uniforms: u, vertexShader: BEAM_VS, fragmentShader: BEAM_FS, side: THREE.DoubleSide }, GLOWS), 0));
      this.beamU.push(u);
    }

    // ---- Mist: sheets of it at several depths ----
    const mistZ = [7, -5, -17, -33, -52, -76];
    const mistCol = { value: new THREE.Color() };
    mistZ.forEach((z, i) => {
      const u: Uni = { uCol: mistCol, uAmt: { value: 0 }, uTime: U.uTime, uSeed: { value: hash(i + 0.5) }, uTop: { value: 1 } };
      const m = this.add(new THREE.PlaneGeometry(130, 16), Object.assign({ uniforms: u, vertexShader: MIST_VS, fragmentShader: MIST_FS }, GLOWS), 1);
      m.position.set(0, FLOOR_Y + 8, z);
      m.renderOrder = 5;
      this.mists.push(m); this.mistU.push(u);
    });

    // ---- Hologram of the word, just behind the bars ----
    this.ghostU = { uSdf: U.uSdf, uCol: { value: new THREE.Color() }, uAmt: { value: 0.3 }, uTime: U.uTime, uRipple: { value: 0 }, uMissing: { value: [0, 0, 0, 0, 0] }, uCentre: { value: LETTER_CENTERS } };
    this.add(new THREE.PlaneGeometry(12, 4), Object.assign({ uniforms: this.ghostU, vertexShader: GHOST_VS, fragmentShader: GHOST_FS }, GLOWS), 0).position.set(0, 0, -DEPTH / 2 - 0.12);

    // ---- Sparks ----
    const strip = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0];
    const seeds = new Float32Array(SPARKS * 4), orgs = new Float32Array(SPARKS * 4);
    const pts = logoPoints(SPARKS);
    for (let i = 0; i < SPARKS; i++) {
      seeds.set([R(), R(), R(), R()], i * 4);
      orgs.set([pts[i * 3], pts[i * 3 + 1], 0, i % SLOTS], i * 4);
    }
    const bx: THREE.Vector4[] = [], bt: number[] = [];
    for (let i = 0; i < SLOTS; i++) { bx.push(new THREE.Vector4(0, 0, 0, 1)); bt.push(-99); }
    this.sparkU = {
      uT: { value: 0 }, uBT: { value: bt }, uBX: { value: bx }, uWidth: { value: 0.022 },
      uHot: { value: new THREE.Color() }, uCool: { value: new THREE.Color() }, uAmt: { value: 1 },
    };
    this.add(instanced(strip, { aSeed: [seeds, 4], aOrg: [orgs, 4] }), Object.assign({ uniforms: this.sparkU, vertexShader: SPARK_VS, fragmentShader: SPARK_FS, side: THREE.DoubleSide }, GLOWS), 0);

    // ---- Dust ----
    const dg = new THREE.BufferGeometry();
    const dd = new Float32Array(DUST * 4);
    for (let i = 0; i < DUST * 4; i++) dd[i] = R();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    dg.setAttribute('aD', new THREE.BufferAttribute(dd, 4));
    this.dustU = {
      uScrollD: { value: 0 }, uTime: U.uTime, uSize: { value: 0.045 }, uRes: U.uRes, uLift: { value: 0 },
      uColA: { value: new THREE.Color() }, uColB: { value: new THREE.Color() }, uAmt: { value: 1 }, uHighL: U.uHigh,
    };
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial(Object.assign({ uniforms: this.dustU, vertexShader: DUST_VS, fragmentShader: DUST_FS }, GLOWS)));
    dust.frustumCulled = false;
    dust.layers.set(1); // not in the floor's reflection
    this.scene.add(dust);

    // ---- Chips ----
    const ca = new Float32Array(CHIPS * 4), ce = new Float32Array(CHIPS * 4);
    for (let i = 0; i < CHIPS * 4; i++) { ca[i] = R(); ce[i] = R(); }
    this.chipU = Object.assign({
      uTime: U.uTime, uSpin: { value: 0 }, uRingK: { value: 0 }, uScrollD: this.dustU.uScrollD, uBlast: { value: 0 }, uBlastK: { value: 0 },
      uStretch: { value: 0 }, uSize: { value: 1 }, uBody: this.barU.uBody, uEdge: this.barU.uEdge, uGlowL: { value: 0.4 }, uAmt: { value: 0 },
    }, this.lightU);
    this.add(instanced(box, { aC: [ca, 4], aE: [ce, 4] }), { uniforms: this.chipU, vertexShader: CHIP_VS, fragmentShader: CHIP_FS }, 0);

    // ---- The bang behind the word: a lens streak, and rays. Depth-tested: the letters stand in silhouette against it ----
    this.flareU = { uCol: { value: new THREE.Color() }, uAmt: { value: 0 } };
    const flare = this.add(new THREE.PlaneGeometry(30, 2.4), Object.assign({ uniforms: this.flareU, vertexShader: FLARE_VS, fragmentShader: FLARE_FS }, GLOWS), 1);
    flare.position.set(0, 0.1, -1.7);
    flare.renderOrder = 10;
    this.burstU = { uCol: { value: new THREE.Color() }, uCol2: { value: new THREE.Color() }, uAmt: { value: 0 }, uAge: { value: 0 } };
    const burst = this.add(new THREE.PlaneGeometry(64, 40), Object.assign({ uniforms: this.burstU, vertexShader: FLARE_VS, fragmentShader: BURST_FS }, GLOWS), 1);
    burst.position.set(0, 0, -6);
    burst.renderOrder = 9;

    // ---- Light trails on the floor ----
    const TRAILS = 60;
    const ta = new Float32Array(TRAILS * 4);
    for (let i = 0; i < TRAILS; i++) ta.set([(i % 2 === 0 ? -1 : 1) * (7.5 + R() * 15), R(), 2 + R() * 7, 1 + Math.floor(R() * 3)], i * 4); // whole speeds: the journey's wrap stays seamless
    this.trailU = { uScrollT: { value: 0 }, uCol: { value: new THREE.Color() }, uAmt: { value: 1 } };
    this.add(instanced(strip, { aT: [ta, 4] }), Object.assign({ uniforms: this.trailU, vertexShader: TRAIL_VS, fragmentShader: TRAIL_FS, side: THREE.DoubleSide }, GLOWS), 1);
  }

  private add(g: THREE.BufferGeometry, m: THREE.ShaderMaterialParameters, layer: number): THREE.Mesh {
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial(m));
    mesh.frustumCulled = false;
    mesh.layers.set(layer);          // layer 1 is not in the floor's reflection
    this.scene.add(mesh);
    return mesh;
  }

  enter(): void { this.clearVisit(); }

  /** Nothing of the last visit is left: the next frame takes the story, the stage and the camera as they are. */
  private clearVisit(): void {
    this.fresh = true;
    this.bars.enter();
    for (let i = 0; i < PIECES; i++) this.glow[i] = 0;
    for (let i = 0; i < SLOTS; i++) (this.sparkU.uBT.value as number[])[i] = -99;
    this.rips.forEach(function (r) { r.amt = 0; r.at = -99; });
    this.waves.forEach(function (w) { w.h = 0; w.at = -99; });
    (this.ghostU.uMissing.value as number[]).fill(0);
    this.blast = this.whirl = this.wall = 0;
    this.meter.value.set(0, 0, 0, 0);
    this.shake = this.knock = this.lift = this.pace = this.dist = this.gateD = this.gateLit = this.hallD = this.stride = 0;
    this.knockAt = this.dropAt = this.sweepAt = -99;
    this.slot = this.rip = this.wave = 0;
    this.wasEntering = this.falling = false;
    this.thud[0] = this.thud[1] = this.thud[2] = false;
    this.lastChapter = null;
    this.lastShotKey = -1;
    this.lastIn = this.lastPos = 0;
    this.runShot = 99;
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.floor.getRenderTarget().setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
  }

  private sparks(t: number, x: number, halfW: number, amount: number, speed: number): void {
    (this.sparkU.uBT.value as number[])[this.slot] = t;
    (this.sparkU.uBX.value as THREE.Vector4[])[this.slot].set(x, halfW, amount, speed);
    this.slot = (this.slot + 1) % SLOTS;
  }
  private ripple(t: number, x: number, z: number, amt: number): void {
    const r = this.rips[this.rip];
    r.x = x; r.z = z; r.at = t; r.amt = amt;
    this.rip = (this.rip + 1) % RIPPLES;
  }
  private heave(beats: number, h: number, speed: number, w: number): void {
    const v = this.waves[this.wave];
    v.at = beats; v.h = h; v.speed = speed; v.w = w;
    this.wave = (this.wave + 1) % WAVES;
  }

  update(f: Frame): void {
    const a = f.audio || SILENT;
    const s = f.story || STORY_AT_REST;
    const dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const t = f.t;
    const beats = f.beats;

    // ---- A visit begins: its own entrance begun, or shown again after the page did not show it ----
    const mv = this.mv;
    mv.read(f);
    const away = f.beats - this.lastBeats > 1 + 2 * Math.max(a.dt || 0, 0) * Math.max(a.bpm || 0, 0) / 60;
    if ((mv.entering && !this.wasEntering) || away) this.clearVisit();
    const fresh = this.fresh;
    const db = fresh || !(beats > this.lastBeats) ? 0 : beats - this.lastBeats;
    this.lastBeats = beats;
    this.fresh = false;
    const turned = s.chapter !== this.lastChapter;

    // ---- The music. From the decks the story knows there is a groove, however soft the room's microphone hears it ----
    const loud = Math.max(smooth(0.3, 0.75, a.intensity), s.chapter === 'drop' || s.chapter === 'peak' ? 0.75 : s.source === 'decks' && s.chapter !== 'breakdown' ? 0.6 : 0);
    if (fresh || !(this.amp >= 0)) this.amp = loud;
    else this.amp += (loud - this.amp) * (1 - Math.exp(-dt / 0.25));
    const amp = this.amp;
    const fb = clamp01(a.beatPhase);
    const m: Music = { pos: a.beatIndex + fb, index: a.beatIndex, phase: fb, amp, bass: a.bass, mid: a.mid, high: a.high, t };
    const kick = a.kick * amp;
    const beat = a.beat * amp;

    // ---- The bars, and the way: how fast the world runs, whether the hall still stands ----
    const bars = this.bars;
    bars.step(s, m, db, f.variant);
    this.travel(s, m, db, fresh, turned);
    const open = clamp01(Math.max(1 - this.up, smooth(70, 122, this.hallD > 0 ? this.hallD + this.stride : 0)));

    // ---- The stage's light ----
    stageFor(s, this.want);
    const quick = fresh || (turned && s.chapter === 'drop');
    const kl = quick ? 1 : 1 - Math.exp(-db * (s.chapter === 'drop' ? 3 : s.chapter === 'build' ? 1.5 : 0.7));
    const st = this.stage;
    for (let i = 0; i < LIGHTS.length; i++) st[LIGHTS[i]] += (this.want[LIGHTS[i]] - st[LIGHTS[i]]) * kl;

    // ---- What happened to the word ----
    this.happen(s, t, beats, m.index, mv);
    this.placeBars(m, t, mv);
    this.voice += (clamp01(s.vocal) - this.voice) * (fresh ? 1 : 1 - Math.exp(-dt * 4));
    this.near += (bars.aligned - this.near) * (fresh ? 1 : 1 - Math.exp(-dt * 2));

    // ---- Colours ----
    this.colours(f, s, fresh, dt);

    this.lights(f, s, m, st, open, beats, kick, beat, mv, dt, db);

    // ---- The camera ----
    this.film(s, f.variant, t, db, m, kick, mv, turned);

    this.lastChapter = s.chapter;
    this.lastIn = s.beatsIn;
    this.lastPos = m.pos;
    this.wasEntering = mv.entering;
  }

  /** The world's way, and the hall: it stands before the first drop, the drop runs down it, after that it is gone. */
  private travel(s: Readonly<Story>, m: Music, db: number, fresh: boolean, turned: boolean): void {
    const inside = s.drops === 0 && s.chapter !== 'drop' && s.chapter !== 'peak';
    if (fresh) { this.up = inside || (s.chapter === 'drop' && s.drops <= 1) ? 1 : 0; this.hallD = 0; }
    const open = 1 - this.up;
    // In the drop and the peak the way is the music's: how far past a bar line of the peak it is, now (else NaN)
    const n = m.pos - this.bars.start;
    const way = s.chapter === 'drop' ? dropWay(n) - dropWay(16) : s.chapter === 'peak' ? PEAK_SPEED * mod(m.pos, 4) : NaN;
    let go: number;
    if (s.chapter === 'drop') {
      go = dropWay(n) - dropWay(n - db);
      if (db > 0) this.pace = go / db;
    } else {
      const want = paceFor(s, this.hallD > 0 ? 1 : open);
      if (fresh) this.pace = want;
      else this.pace += (want - this.pace) * (1 - Math.exp(-db * 0.5));
      go = this.pace * db;
    }
    this.dist = mod(this.dist + go, DIST_WRAP);
    // (the world takes a few beats to come up to speed where the music has jumped into a peak: the gates have it at once)
    const step = s.chapter === 'peak' ? PEAK_SPEED * db : go;
    this.gateD += step;
    if (way === way) {
      // every second gate on the bar line: put there with the hit, where the music itself has jumped into the peak, and
      // while nobody sees them; else (a drop that was cut short) they slide there
      const jumped = this.lastChapter !== 'drop' || Math.abs(m.pos - this.lastPos - db) > 0.4;
      const put = fresh || this.gateLit < 0.01 || (turned && (s.chapter === 'drop' || jumped));
      this.gateD += toLine(this.gateD, way, 2 * GATE_GAP, put ? Infinity : step);
    }
    this.gateD = mod(this.gateD, GATE_LOOP);
    if (inside) {
      if (this.hallD > 0) { this.up -= db / 2; if (this.up <= 0 || this.hallD > HALL_GONE) { this.up = 0; this.hallD = 0; } }
      else if (this.up <= 0 && this.farA > 0) this.farA = Math.max(0, this.farA - db / 2);   // the A outside goes out first
      else this.up = Math.min(1, this.up + db / 5);
    } else if (this.up > 0) {
      if (way === way) this.hallD += go + toLine(this.hallD + this.stride + go, way, HALL_GAP, go);
      if (this.hallD > HALL_GONE) { this.up = 0; this.hallD = 0; }
      else if (s.chapter !== 'drop' && this.hallD < 60) this.up = Math.max(0, this.up - db / 3);   // it was not run down: it sinks
      else if (s.chapter !== 'drop' && s.chapter !== 'peak') this.up = Math.max(0, this.up - db / 3);
    }
    if (this.up <= 0) this.hallD = 0;
    // The A: in the hall we come nearer to it; outside the next one does, a drop flies through that one too, and then
    // there is another on the horizon
    const near = nearing(s);
    if (fresh || this.up <= 0) this.stride = near.hall;
    else if (s.chapter !== 'drop') this.stride += Math.max(-3 * db, Math.min(1.5 * db, (near.hall - this.stride) * (1 - Math.exp(-db * 0.5))));
    if (fresh) { this.farA = this.up <= 0 ? 1 : 0; this.farZ = near.outside; }
    else if (this.up > 0) { this.farA = 0; this.farZ = FAR_Z; }
    else if (!inside) {
      // (one that a drop has left near in front of the peak does not draw back: we fly on through it)
      if (this.farZ > FAR_Z && (s.chapter === 'drop' || (s.chapter === 'peak' && this.farZ > near.outside + 12))) this.farZ += go + toLine(this.farZ + go, way, HALL_GAP, go);
      else this.farZ += Math.max(-3 * db, Math.min(3 * db, (near.outside - this.farZ) * (1 - Math.exp(-db * 0.5))));
      if (this.farZ > 25) { this.farA = 0; this.farZ = FAR_Z; }                       // through: it is behind the camera
      this.farA = Math.min(1, this.farA + db / 8);
    }
  }

  /** What happened to the word on this frame: sparks, rings on the water, the heaving floor, the edges' flash. */
  private happen(s: Readonly<Story>, t: number, beats: number, index: number, mv: OwnMove): void {
    const sh = this.shapes;
    const hits = this.bars.hits;
    for (let k = 0; k < hits.length; k++) {
      const h = hits[k];
      if (h.what === 'drop') {
        this.shake = Math.max(this.shake, h.hard); this.knock = h.hard; this.knockAt = beats;
        if (s.chapter === 'drop') this.dropAt = beats;
        this.sparks(t, 0, 99, 0.95, 1 + 0.5 * h.hard); this.sparks(t, 0, 99, 0.95, 0.8);
        this.heave(beats, s.chapter === 'drop' ? 2.6 : 0.9, s.chapter === 'drop' ? 5.5 : 9, s.chapter === 'drop' ? 3.4 : 2.2);
        for (let i = 0; i < PIECES; i++) this.glow[i] = Math.max(this.glow[i], 0.55 * h.hard);
      } else if (h.what === 'lock') {
        this.shake = Math.max(this.shake, 0.45 * h.hard);
        this.sparks(t, h.x, h.half, 0.9 * h.hard, 1.05);
        this.ripple(t, h.x, 0.4, h.hard);
        this.heave(beats, 0.5 * h.hard, 8, 1.8);
        for (let i = 0; i < PIECES; i++) if (sh[i].letter === h.letter) this.glow[i] = 1;
      } else if (h.what === 'land') {
        this.sparks(t, h.x, h.half, 0.5 * h.hard, 0.7);
        this.ripple(t, h.x, 0.3, 0.8 * h.hard);
        for (let i = 0; i < PIECES; i++) if (sh[i].letter === h.letter) this.glow[i] = Math.max(this.glow[i], 0.6 * h.hard);
      } else if (h.what === 'lift') {
        this.ripple(t, h.x, h.z, 1);
      } else if (h.what === 'drip') { // somewhere in front of us
        const n = index, c = this.shown;
        this.ripple(t, c.x + (c.lx - c.x) * 0.4 + (hash(n) - 0.5) * 12, c.z + (c.lz - c.z) * 0.4 + (hash(n + 0.5) - 0.5) * 10, h.hard);
      } else if (h.what === 'home') {
        this.sparks(t, h.x, h.half, 0.45, 0.6);
        for (let i = 0; i < PIECES; i++) if (Math.abs(sh[i].home.x - h.x) < 0.01 && sh[i].letter === h.letter) this.glow[i] = 0.8;
      } else if (s.chapter === 'intro') {
        // a kick: the water shivers under two of the bars
        for (let j = 0; j < 2; j++) { const i = Math.floor(hash(index * 2 + j) * PIECES), p = this.bars.shown[i].p; if (p.y < -0.6) this.ripple(t, p.x, p.z, 0.55 * h.hard + 0.15); }
      } else if (s.chapter === 'outro') {
        const i = Math.floor(hash(index) * 5);
        this.ripple(t, LETTER_CENTERS[i], 0.5, 0.5 * h.hard);
      } else if (s.chapter === 'drop') {
        this.shake = Math.max(this.shake, 0.3); this.heave(beats, 0.7, 9, 2.2);
        for (let i = 0; i < PIECES; i++) this.glow[i] = Math.max(this.glow[i], 0.28);
      } else if (s.chapter === 'peak') {
        this.shake = Math.max(this.shake, 0.16); this.heave(beats, 0.34, 10, 1.7);
        this.sparks(t, 0, 99, 0.16, 0.8);
        for (let i = 0; i < PIECES; i++) this.glow[i] = Math.max(this.glow[i], 0.3);
      } else if (s.chapter === 'build') {
        this.heave(beats, 0.22 * h.hard, 9, 1.6);
      }
    }
    // Its own entrance lands: into the intro with a thud a beat, else with one lock-in when the last bar is home
    if (mv.entering) {
      if (!this.wasEntering) this.falling = s.chapter === 'intro';
      for (let g = 0; g < 3; g++) if (this.falling && mv.land[g] >= 1 && !this.thud[g]) { this.thud[g] = true; this.thump(t, g); }
    } else if (this.wasEntering) {
      if (this.falling) { for (let g = 0; g < 3; g++) if (!this.thud[g]) { this.thud[g] = true; this.thump(t, g); } }
      else { this.shake = 1; this.knock = 0.7; this.knockAt = beats; this.sparks(t, 0, 99, 0.95, 1); for (let i = 0; i < PIECES; i++) this.glow[i] = 1; }
    }
  }
  /** A group of bars falls on to the floor. */
  private thump(t: number, g: number): void {
    this.shake = Math.max(this.shake, 0.5);
    let n = 0;
    for (let i = 0; i < PIECES; i++) if (this.shapes[i].group === g && n++ < 3) this.ripple(t, this.shapes[i].lie.p.x, this.shapes[i].lie.p.z, 1);
  }

  /** Every bar where the story has it, with the own move on top; and the boxes the others mirror. */
  private placeBars(m: Music, t: number, mv: OwnMove): void {
    for (let i = 0; i < PIECES; i++) {
      const p = this.shapes[i], sh = this.bars.shown[i], o = this.at[i];
      copyPose(o, sh);
      // The show's own exit or entrance: a pure function of how far the move is (and of time, for a slow float that
      // keeps a held bar alive), so it is gone at rest and runs backwards
      if (mv.drift > 0) {
        const k = mv.drift;
        o.p.addScaledVector(p.drift, k);
        o.p.y += Math.sin(t * 0.5 + p.phase) * 0.3 * k;
        o.q.premultiply(this.tmpQ.setFromAxisAngle(p.axis, k * (p.tumble + 0.15 * Math.sin(t * 0.4 + p.phase))));
      } else if (mv.entering) {
        const r = mv.fly[p.group];
        if (this.falling) o.p.y += r * (15 + 5 * hash(i)); else o.p.addScaledVector(p.fly, r);
        o.p.y += Math.sin(t * 0.9 + p.phase) * 0.2 * r;
        o.q.premultiply(this.tmpQ.setFromAxisAngle(p.axis, r * p.spin));
      }
      // never into the floor, whatever the turn: by its turned box's lowest corner
      o.p.y = Math.max(o.p.y, FLOOR_Y - lowest(p.box, o.q) * o.s + 0.01);
      const mesh = this.meshes[i];
      mesh.position.copy(o.p); mesh.quaternion.copy(o.q); mesh.scale.setScalar(o.s);
      (this.floorU.uPieces.value as THREE.Vector4[])[i].set(o.p.x, o.p.y, o.p.z, o.s);
    }
    for (let k = 0; k < this.stands.length; k++) {
      const st = this.stands[k], o = this.at[st.of];
      this.tmpV.copy(st.c).multiplyScalar(o.s).applyQuaternion(o.q).add(o.p);
      this.barU.uBP.value[k].set(this.tmpV.x, this.tmpV.y, this.tmpV.z, o.s);
      this.tmpQ.copy(o.q).multiply(st.q).conjugate();
      this.barU.uBQ.value[k].set(this.tmpQ.x, this.tmpQ.y, this.tmpQ.z, this.tmpQ.w);
    }
    // the strokes of the X are one letter while they are at home together
    const a = this.at[12], b = this.at[13], ha = this.shapes[12].home, hb = this.shapes[13].home;
    this.tmpV.copy(ha).sub(hb).multiplyScalar(a.s).applyQuaternion(b.q).add(b.p);
    this.barU.uPair.value = 1 - smooth(0.02, 0.3, this.tmpV.distanceTo(a.p) / a.s + a.q.angleTo(b.q));
  }

  private colours(f: Frame, s: Readonly<Story>, fresh: boolean, dt: number): void {
    // The hall has one set of colours; after a drop there is a new one, and in the peak one a phrase
    this.route = s.chapter === 'peak' ? mod(f.variant, 3) : mod(s.drops, 3);
    const kr = fresh ? 1 : 1 - Math.exp(-dt * 1.5);
    for (let k = 0; k < ROLES; k++) {
      const tw = ROUTES[this.route][k], cw = this.w[k];
      cw[0] += (tw[0] - cw[0]) * kr; cw[1] += (tw[1] - cw[1]) * kr; cw[2] += (tw[2] - cw[2]) * kr;
      const A = f.colors.a, B = f.colors.b, C = f.colors.c;
      this.roleCol[k].setRGB(A.r * cw[0] + B.r * cw[1] + C.r * cw[2], A.g * cw[0] + B.g * cw[1] + C.g * cw[2], A.b * cw[0] + B.b * cw[1] + C.b * cw[2]);
    }
  }

  private lights(f: Frame, s: Readonly<Story>, m: Music, st: Stage, open: number, beats: number, kick: number, beat: number, mv: OwnMove, dt: number, db: number): void {
    const a = f.audio || SILENT, t = f.t, C = this.roleCol, amp = this.amp;
    const L = this.lightU, B = this.barU;
    const since = beats - this.knockAt;
    const boom = since >= 0 ? this.knock * mv.home : 0;
    const sinceDrop = beats - this.dropAt;
    const bang = sinceDrop >= 0 ? mv.home : 0;
    const white = this.tmpC;

    // ---- What the chrome and the walls mirror ----
    glowNorm(L.uHorizon.value.copy(C[6]), 0.25);
    glowNorm(L.uSun.value.copy(C[7]), 0.25);
    glowNorm(L.uKeyCol.value.copy(f.colors.a).lerp(WHITE, 0.84), 0.8);
    glowNorm(L.uStripCol.value.copy(C[2]).lerp(f.colors.a, 0.7 * st.hot), 0.3);
    glowNorm(L.uDoorCol.value.copy(C[7]).lerp(f.colors.a, Math.max(0.25, st.hot)), 0.32);
    L.uFogCol.value.copy(C[6]).multiplyScalar((0.012 + 0.006 * open) * (1 + (st.haze - 1) * (1 - 0.6 * open)) * (0.3 + 0.7 * mv.sky));
    L.uOpen.value = open;
    L.uKey.value = st.key * (1 + 0.25 * beat + 0.2 * bang * Math.exp(-sinceDrop * 2)) * (0.12 + 0.88 * mv.chrome);
    L.uStrip.value = st.strip * mv.gates;
    const outside = this.up <= 0;
    const run = this.hallD + this.stride;
    L.uDoorZ.value = outside ? this.farZ : DOOR_Z + run;
    L.uDoor.value = (outside ? this.farA : this.up) * st.door * (1 + 0.45 * this.voice + 0.18 * kick + 0.35 * bang * Math.exp(-sinceDrop * 1.2)) * mv.gates;
    L.uHallD.value = run;
    L.uHallUp.value = this.up;
    L.uSlide.value = mod(beats * 0.35, 17);
    L.uSkyL.value = st.sky * mv.sky;
    L.uFogDen.value = 0.0075;

    // ---- The bars' own light ----
    white.copy(C[0]).lerp(WHITE, 0.9);
    glowNorm(B.uBody.value.copy(white), 0.72);
    const edge = B.uEdge.value.copy(C[1]);
    if (st.heat > 0) edge.lerp(white.copy(C[1]).multiply(C[1]), 0.55 * st.heat);   // cooling: its colour deepens
    glowNorm(edge, 0.4);
    glowNorm(B.uWinCol.value.copy(f.colors.a).lerp(C[1], 0.45), 0.55);
    glowNorm(B.uGridCol.value.copy(C[5]), 0.25);
    B.uGridL.value = st.grid * mv.floor;
    B.uGlow.value = st.edge * (1 + 0.7 * beat + 1.1 * this.near) * (0.12 + 0.88 * mv.chrome);
    B.uWin.value = st.win * (1 + 0.8 * this.voice) * (0.2 + 0.8 * mv.chrome);
    B.uFilled.value = clamp01(st.filled);
    B.uHeat.value = st.heat;
    B.uChill.value.set(m.phase, st.heat * amp);   // (it has run off the X before the next kick)
    if (a.onBar) this.sweepAt = beats;
    const sw = beats - this.sweepAt;
    B.uSweep.value.set(-9 + sw * 20, sw >= 0 && sw < 1.1 ? (0.25 + 0.75 * amp) * Math.min(1, st.edge) * Math.sin(Math.PI * clamp01(sw / 1.1)) * mv.chrome * mv.home : 0);
    B.uSweepCol.value.copy(f.colors.a).lerp(WHITE, 0.5).multiplyScalar(2);
    B.uScan.value.set(1 - m.phase, (0.25 + 0.75 * amp) * a.beat * (1 - st.heat) * mv.chrome);
    for (let i = 0; i < PIECES; i++) {
      const p = this.shapes[i];
      this.glow[i] *= Math.exp(-dt * 4);
      const v = Math.max(this.glow[i] * mv.home, this.falling ? 0 : mv.lit[p.group]);
      this.pieceU[i].uPulse.value = v;
    }
    for (let k = 0; k < this.stands.length; k++) B.uBH.value[k].w = this.pieceU[this.stands[k].of].uPulse.value;

    // ---- Hologram ----
    const gu = this.ghostU, missing = gu.uMissing.value as number[];
    glowNorm((gu.uCol.value as THREE.Color).copy(edge), 0.3);
    const n16 = mod(m.pos, 16);                                              // (in the peak it goes out while the bars are a figure)
    const veil = 1 - st.trail * smooth(7, 8, n16) * (1 - smooth(15.2, 16, n16));
    gu.uAmt.value = st.ghost * veil * (0.8 + 0.4 * beat) + 0.35 * boom * Math.exp(-Math.max(0, since) * 1.4) + mv.ghost;
    gu.uRipple.value = 0.4 * kick + boom * Math.exp(-Math.max(0, since) * 0.7) + 0.6 * mv.ghost;
    for (let l = 0; l < 5; l++) {
      // in a build the places still empty shine; the last one, the X's, blinks on the beat
      const empty = s.chapter === 'build' ? 1 - this.bars.placed[l] : 0;
      const alone = l === X_LETTER && s.chapter === 'build' ? this.bars.placed[3] : 0;
      missing[l] += (empty * (0.12 + 0.88 * alone * Math.exp(-3 * m.phase)) - missing[l]) * (1 - Math.exp(-dt * 14));
    }

    // ---- The way ----
    const shove = (1 - Math.pow(1 - m.phase, 3) - m.phase) * amp * this.pace * 0.45;   // a push on every beat
    const dist = mod(this.dist + shove, DIST_WRAP);
    B.uScroll.value = mod(dist, FLOOR_WRAP);
    this.dustU.uScrollD.value = mod(dist, DUST_LEN);
    this.lift += db * (s.chapter === 'build' ? 0.4 + 3.2 * s.p * s.p : s.chapter === 'breakdown' ? 0.12 : 0.02);
    this.lift = mod(this.lift, DUST_H);
    this.dustU.uLift.value = this.lift;

    // ---- Floor ----
    const fu = this.floorU;
    fu.uScroll.value = B.uScroll.value;
    fu.uInt.value = amp;
    fu.uCalm.value = st.calm;
    glowNorm((fu.uGrid.value as THREE.Color).copy(C[5]), 0.25).multiplyScalar(st.grid * mv.floor);
    (fu.uGlowCol.value as THREE.Color).copy(edge).multiplyScalar(Math.min(1.2, st.edge) * (0.2 + 0.8 * mv.chrome));
    (fu.uShockCol.value as THREE.Color).copy(f.colors.a);
    (fu.uRing.value as THREE.Vector2).set(1.2 + m.phase * 8, Math.exp(-m.phase * 2.2) * amp * st.ring * mv.floor * mv.home * (1 - smooth(0.85, 1, m.phase)));
    (fu.uShock.value as THREE.Vector2).set(since * 5.5, since >= 0 && since < 5 ? Math.exp(-since * 0.9) * boom : 0);
    const ru = fu.uRip.value as THREE.Vector4[];
    for (let i = 0; i < RIPPLES; i++) { const r = this.rips[i]; ru[i].set(r.x, r.z, Math.max(0, t - r.at), r.amt * mv.home); }

    // ---- Slabs ----
    const wu = this.slabU.uWave.value as THREE.Vector4[];
    for (let i = 0; i < WAVES; i++) {
      const w = this.waves[i], age = beats - w.at;
      wu[i].set(0.5 + age * w.speed, w.h > 0 && age >= 0 && age < 9 ? w.h * Math.min(1, age / 0.12) * Math.exp(-age * 0.42) * mv.home : 0, w.w, 0);
    }
    this.slabU.uNear.value = 0.22 * smooth(0.45, 0.75, st.grid);
    this.slabU.uShiftZ.value = mod(dist, SLAB);
    // (what it wants may jump with the music: then it goes there in a few beats)
    const rise = wallFor(s, m.pos - this.bars.start), pace = Math.max(0, db) * 0.9;
    this.wall += Math.max(-pace, Math.min(pace, rise - this.wall));
    this.slabU.uRise.value = this.wall * mv.home;
    // (the meter climbs over a few frames: the wall is across the whole picture, and must not light up at once)
    this.meter.value.lerp(this.heard.set(clamp01(m.bass), clamp01(m.mid), clamp01(m.high), beat), 1 - Math.exp(-dt * 11));
    this.slabU.uBeatK.value = this.meter.value.w;
    this.wallMesh.visible = this.slabU.uRise.value > 0.002;
    this.slabU.uRow.value = Math.floor(dist / SLAB);
    glowNorm((this.slabU.uShockCol.value as THREE.Color).copy(edge), 0.4);

    // ---- Hall ----
    const hu = this.hallU;
    hu.uWord.value = st.word * (0.35 + 0.9 * beat + 1.6 * boom * Math.exp(-Math.max(0, since) * 1.2)) * mv.gates * mv.home;
    // the light runs down the pillars from us to the A, once a bar; in the drop it rips away from the word
    hu.uChaseAt.value = sinceDrop >= 0 && sinceDrop < 4 ? sinceDrop * 2.4 : mod(m.pos, 4) * 2.6 - 0.6;
    hu.uChase.value = st.chase;
    hu.uLit.value = st.lit;

    // ---- Sky ----
    (this.skyU.uZenith.value as THREE.Color).copy(f.colors.c);
    this.skyU.uKickL.value = kick;
    this.skyU.uStars.value = st.stars;

    // ---- Gates, and the A at the hall's end ----
    const twin = this.twin += ((s.drops >= 2 ? 1 : 0) - this.twin) * (this.lastChapter === null ? 1 : 1 - Math.exp(-db * 1.5));
    this.gateLit = st.gates * open * mv.gates;
    for (let i = 0; i < GATE_N; i++) {
      const z = mod(this.gateD + shove + i * GATE_GAP - GATE_BEHIND, GATE_LOOP) - GATE_LOOP + GATE_BEHIND;
      this.gates[i].position.z = z;
      const u = this.gateU[i];
      glowNorm((u.uCol.value as THREE.Color).copy(C[i % 2 ? 1 : 4]), 0.28);
      const far = smooth(GATE_BEHIND - GATE_LOOP, GATE_BEHIND + 30 - GATE_LOOP, z);
      u.uAmt.value = far * st.gates * open * mv.gates * (i % 2 ? twin * 0.8 : 1);
      // a gate flares as it passes the word, and on each kick
      u.uFlare.value = (Math.exp(-Math.abs(z) * 0.4) * 0.8 + kick * 0.3) * mv.gates * Math.min(1, st.gates * 1.5);
    }
    this.door.position.z = L.uDoorZ.value;
    this.doorU.uAmt.value = L.uDoor.value;
    this.doorU.uFill.value = 1 - 0.6 * smooth(-75, -5, L.uDoorZ.value);   // (near, it would fill the frame with light)
    this.doorU.uFlare.value = 0.4 * kick;

    // ---- Beams: in the hall they fall from between the pillars, outside they stand up from the floor ----
    const out = open >= 0.5;
    const tc = beats * 0.2;
    for (let i = 0; i < 6; i++) {
      const b = this.beams[i], k = i / 5 - 0.5, side = k < 0 ? -1 : 1;
      let ang: number;
      if (out) {
        const bp = mod(f.variant, 3);
        ang = bp === 0 ? k * 1.1 + Math.sin(tc * 0.7) * 0.35                        // a fan that breathes
          : bp === 1 ? side * (0.25 + 0.35 * Math.sin(tc * 1.1 + i * 0.9))          // crossing pairs
            : Math.sin(tc * 0.5 + i * 0.25) * 0.6;                                  // a sweep, all together
        b.position.set([-16, -10, -4.5, 4.5, 10, 16][i], FLOOR_Y, -20 - Math.abs([-16, -10, -4.5, 4.5, 10, 16][i]) * 0.3);
      } else {
        ang = side * (0.62 + 0.05 * Math.sin(tc * 0.6 + i));
        b.position.set(side * 23, 40, [-2, -34, -66, -66, -34, -2][i] + run);
      }
      this.beamAng[i] = dt <= 0 || db <= 0 ? ang : this.beamAng[i] + (ang - this.beamAng[i]) * (1 - Math.exp(-dt * 3));
      b.rotation.set(out ? 0.14 + 0.08 * Math.sin(tc * 0.4 + i) : 0, 0, (out ? Math.PI : 0) - (out ? -1 : 1) * this.beamAng[i]);
      const u = this.beamU[i];
      glowNorm((u.uCol.value as THREE.Color).copy(i % 2 === 0 ? C[2] : C[3]), 0.3);
      const on = (i + Math.floor(m.index)) % 3 === 0 ? 1 : 0.45;
      const cross = smooth(0.06, 0.4, Math.abs(open - 0.5) * 1.0);               // out while they change places
      u.uAmt.value = st.beams * cross * (0.05 + 0.13 * amp * on * (0.5 + 0.5 * a.beat) + 0.2 * bang * Math.exp(-sinceDrop * 1.5)) * mv.beams;
    }

    // ---- Mist, sparks, dust, chips ----
    glowNorm((this.mistU[0].uCol.value as THREE.Color).copy(C[7]).lerp(C[6], 0.5), 0.12);
    for (let i = 0; i < this.mistU.length; i++) { this.mistU[i].uAmt.value = st.mist * (0.55 + 0.12 * i) * (0.3 + 0.7 * mv.sky); this.mistU[i].uTop.value = (1.6 + i * 0.7) * st.top; }
    this.sparkU.uT.value = t;
    (this.sparkU.uHot.value as THREE.Color).copy(f.colors.a);
    glowNorm((this.sparkU.uCool.value as THREE.Color).copy(edge), 0.35);
    this.sparkU.uAmt.value = mv.home;   // all of a spark's light, its white too: seen as much as the word is home
    (this.dustU.uColA.value as THREE.Color).copy(f.colors.a).multiplyScalar(0.5);
    (this.dustU.uColB.value as THREE.Color).copy(edge).multiplyScalar(0.5);
    this.dustU.uAmt.value = st.dust * (0.7 + 0.3 * amp) * (0.35 + 0.65 * mv.floor);
    const cu = this.chipU;
    cu.uSpin.value = this.bars.spin;
    const ring = s.chapter === 'build' ? 1 : 0;
    cu.uRingK.value += (ring - cu.uRingK.value) * (1 - Math.exp(-db * 0.9));
    if (db <= 0 && this.lastChapter === null) cu.uRingK.value = ring;
    cu.uBlast.value = sinceDrop >= 0 && sinceDrop < 12 ? 1 - Math.exp(-sinceDrop * 0.9) : 1;
    const thrown = s.chapter === 'drop' && sinceDrop >= 0 ? 1 - smooth(8, 14, sinceDrop) : 0;
    this.blast += (thrown - this.blast) * (1 - Math.exp(-db * (thrown > this.blast ? 25 : 1.5)));
    cu.uBlastK.value = this.blast;
    this.whirl += (this.bars.whirl - this.whirl) * (1 - Math.exp(-db * 1.8));
    cu.uStretch.value = Math.min(5, this.whirl * 1.6);
    cu.uSize.value = 1;
    cu.uAmt.value = Math.max(st.chips, this.blast * Math.exp(-Math.max(0, sinceDrop) * 0.35)) * (0.2 + 0.8 * mv.chrome);
    cu.uGlowL.value = st.edge * 0.6;

    // ---- The bang: the lens streak and the rays behind the word ----
    (this.flareU.uCol.value as THREE.Color).copy(f.colors.a).lerp(WHITE, 0.3);
    this.flareU.uAmt.value = boom * Math.exp(-Math.max(0, since) * 1.6) * 0.95;
    (this.burstU.uCol.value as THREE.Color).copy(f.colors.a).lerp(WHITE, 0.4);
    glowNorm((this.burstU.uCol2.value as THREE.Color).copy(C[7]), 0.4);
    this.burstU.uAge.value = sinceDrop;
    this.burstU.uAmt.value = bang * (sinceDrop < 6 ? 1.15 * Math.exp(-sinceDrop * 1.9) : 0);

    // ---- Trails ----
    this.trailU.uScrollT.value = mod(dist, 96);
    glowNorm((this.trailU.uCol.value as THREE.Color).copy(C[5]), 0.3);
    this.trailU.uAmt.value = st.trail * open * mv.floor;

    this.bloom = 0.75 - 0.1 * st.calm;
  }

  /** The camera: the story's shot, what is left of the last one running out, the kick's push and the shake. */
  private film(s: Readonly<Story>, variant: number, t: number, db: number, m: Music, kick: number, mv: OwnMove, turned: boolean): void {
    const cam = this.camera, o = this.shown, w = this.aimShot;
    const first = this.lastShotKey < 0;
    // (back from the flight past the word it goes to the shot it set out for, also where a phrase begins on the way)
    if (this.lastShotKey === PASS && !turned && !passing(s)) this.backTo = variant;
    else if (first || turned || passing(s) || this.runShot >= RUN_PASS) this.backTo = null;
    const row = this.backTo === null ? variant : this.backTo;
    shotFor(s, row, t, this.bars.orbit * this.bars.side, cam.aspect, w);
    const key = passing(s) ? PASS : s.chapter === 'groove' || s.chapter === 'peak' ? mod(row, 8) : 0;
    // (past the word on the side it is on)
    if (key === PASS && this.lastShotKey !== PASS) this.passSide = !first && o.x < 0 ? -1 : 1;
    // (and back on the same, round the word until it stands in front of it, whatever phrase or chapter begins meanwhile)
    if (key === PASS) this.round = 1;
    else if (first) this.round = 0;
    else if (o.z > 8) this.round = s.chapter === 'drop' ? 0 : Math.max(0, this.round - db / 2);
    const jumped = !turned && Math.abs(s.beatsIn - this.lastIn - db) > 0.6, begins = turned || jumped || key !== this.lastShotKey;
    if (first || begins) this.mirrored = key === PASS ? this.passSide < 0 : s.chapter === 'groove' && this.round > 0 && w.x * this.passSide < 0;
    if (this.mirrored) { w.x = -w.x; w.lx = -w.lx; }
    if (!first && begins) {
      for (let i = 0; i < SHOT_KEYS.length; i++) this.off[SHOT_KEYS[i]] = o[SHOT_KEYS[i]];
      this.off.x = this.straight;
      this.runShot = 0;
      // (a build's bars fly out to where the camera comes back: from beside the word it is there before them)
      this.runShotLen = turned && s.chapter === 'build' && this.round === 1 && o.z > 0 ? 3 : turned || jumped ? RUN_SHOT[s.chapter] : key === PASS || this.round === 1 ? RUN_PASS : RUN_PHRASE[s.chapter] || 4;
    } else this.runShot += db;
    this.lastShotKey = key;
    const left = first ? 0 : 1 - glideIn(this.runShot / this.runShotLen);
    for (let i = 0; i < SHOT_KEYS.length; i++) o[SHOT_KEYS[i]] = mix(w[SHOT_KEYS[i]], this.off[SHOT_KEYS[i]], left);
    this.straight = o.x;
    if (this.round > 0) o.x = mix(o.x, this.passSide * Math.max(this.passSide * o.x, ROUND), this.round * (1 - smooth(3, 14, Math.abs(o.z))));   // (round it, while it is near)

    this.shake *= Math.exp(-db * 3);
    const shake = this.shake * mv.home;
    this.look.set(o.lx, o.ly, o.lz);
    const dir = this.tmpV.set(o.x, o.y, o.z).sub(this.look);
    const far = Math.max(dir.length(), 1e-3);
    // the kick's push, a hit's push, and the own exit draws back from the word coming undone
    const push = 0.2 * kick * this.stage.ring + 0.4 * shake;
    dir.multiplyScalar(1 + (3.2 * mv.drift - push) / far);
    cam.position.copy(this.look).add(dir);
    cam.position.y += 1.0 * mv.drift;
    cam.position.x += Math.sin(t * 47) * shake * 0.07;
    cam.position.y = Math.max(FLOOR_Y + 0.2, cam.position.y + Math.cos(t * 39) * shake * 0.06);
    cam.up.set(Math.sin(o.roll), Math.cos(o.roll), 0);
    cam.lookAt(this.look);
    const fov = o.fov + 12 * mv.punch;   // a drop's own entrance: wide at the kick, closing as the bars land
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.skyMesh.position.copy(cam.position);
    // the A of light is dark as high as the word's top is seen against it, or its legs would stand in the gaps of the H
    const c = cam.position, away = Math.max(c.z - this.door.position.z, 1);
    (this.doorU.uFoot.value as THREE.Vector2).set(Math.max(0, c.y - FLOOR_Y + (1.15 - c.y) / Math.max(c.z, 3) * away), 0.9 * this.stage.foot);
  }
}

const GLOWS: THREE.ShaderMaterialParameters = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

/** One small mesh drawn many times: its own points, and an attribute per copy. */
function instanced(base: THREE.BufferGeometry | number[], per: Record<string, [Float32Array, number]>): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  if (Array.isArray(base)) g.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
  else {
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('normal', base.getAttribute('normal'));
    g.setIndex(base.getIndex());
  }
  let n = 0;
  Object.keys(per).forEach(function (k) {
    g.setAttribute(k, new THREE.InstancedBufferAttribute(per[k][0], per[k][1]));
    n = per[k][0].length / per[k][1];
  });
  g.instanceCount = n;
  return g;
}

/**
 * Set a glow colour to one brightness, keeping its hue: the white of mono does not flood the frame and the dark
 * accents of red or gold still glow, so all eight palettes balance the same way.
 */
function glowNorm(c: THREE.Color, lum: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return l < 1e-4 ? c.setRGB(lum, lum, lum) : c.multiplyScalar(lum / l);
}
