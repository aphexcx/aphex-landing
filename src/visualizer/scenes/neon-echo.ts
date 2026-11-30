// Neon Echo: the logo as a neon sign gliding over a wet black floor, laying a
// trail of echoes in depth behind it. A BREAK scene: slow, wide and calm.
//
// - The head is a glossy black extruded logo with neon tubes on its front
//   edges (a white-hot core in a coloured halo), frosted glass lit from the
//   tubes, and a glint that sweeps the glass on every bar.
// - Echoes are laid in world space along a curving path as the logo travels
//   (Frame.travel), so the trail is a real trail in depth; light rails join
//   them. Every pose is a pure function of the travel distance, computed on
//   the GPU (POSE): nothing is stored, nothing pops.
// - Colour travels along the wire (true arc length); a spark laps every
//   letter once a bar and spirals down the trail; each kick sends a pulse of
//   light down the echoes and the bollard rows, and a ripple across the floor.
// - The wet floor mirrors everything; bollards line the path; the sky glows
//   on the horizon behind the logo with slow shafts, clouds, an aurora and
//   stars; dust drifts, lit by the neon.
// - Its own moves (transitions-interface.md): it comes in by STRIKING (out of the dark night the sign's tubes
//   light one by one, the light running round each letter, then the light spills out of the sign down its trail of
//   echoes, along the bollards and across the wet floor, out to the horizon) and leaves by GATHERING (the dark
//   closes in from the horizon while the light runs up the trail into the sign, which holds it all, bright on
//   black). Both are pure functions of exit / arrive (move() below): at rest every value is its usual one.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { LETTER_CENTERS, letterGeometries, logoGeometry } from '../logo';
import { Base, ease, journey, mod, persp } from './kit';

const TAU = Math.PI * 2;
/** Echoes behind the head (the head is echo 0). */
const NE = 17;
/** Travel (beats) between two echoes, and world units per beat of travel. */
const GAP = 1.6;
const SPEED = 1.5;
const FLOOR_Y = -2.25;
/** z of the tubes on the logo's front face (the body is 0.36 deep). */
const FRONT = 0.19;
const BODY_DEPTH = 0.36;
/** Floor grid cell and dust box depth: both divide 4096 * SPEED, so the travel wrap is seamless. */
const GRID = 3;
const DUST_DEPTH = 48;
const ENERGY_LEN = 256;
const ENERGY_HZ = 60;
/** Beat-energy samples the shaders read (newest first): covers the trail's longest delay, 0.09 s per gap. */
const NENERGY = 96;
/** Bollards lining the path: travel (beats) between them (divides 4096), how many per side, how far out, how tall. */
const PILLAR_GAP = 2;
const PILLARS = 26;
const PILLAR_X = 7;
const PILLAR_H = 0.9;
/** Where on the palette the head sits, per colour routing (A = 0, B = 1/3, C = 2/3). */
const HEAD_HUES = [0.30, 0.22, 0.40];

// The path the logo glides along, as a function of travel (beats). Every
// period divides 4096 (the director wraps travel there).
// The same maths runs on the GPU (POSE): change both together.
const PX1 = 3.4, PX2 = 0.4, PY = 0.35;
function pathX(s: number): number { return PX1 * Math.sin(TAU * s / 32) + PX2 * Math.sin(TAU * s / 16 + 1.3); }
function pathY(s: number): number { return PY * Math.sin(TAU * s / 64 + 0.7); }
/** Slow sway shared by the drift of the echoes and the roll. */
function sway(s: number): number { return Math.sin(TAU * s / 64); }

// Its own moves light the world by distance from the sign, measured in REACH: a distance d is d / (d + REACH),
// 0 at the sign and towards 1 at the horizon, so a front that moves evenly in reach moves about evenly on screen.
const REACH = 12;
/** The spill (front in reach, its soft width, the crest's gain) and the sign's light (the tubes' fill, the white-hot
 *  point's gain, the glass and its pool, the sky) when no move of its own plays: all lit, no crest, all as usual. */
const SPILL_REST: [number, number, number] = [2, 1, 0];
/** Share of the strike in which the tubes fill (all full at 0.956 of it, see fillAt); the light spills out after it. */
const STRIKE_FILL = 0.28;
const LIGHT_REST: [number, number, number, number] = [1, 0, 1, 1];
function c01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
/**
 * The light its own move leaves at distance d from the sign: 1 as usual, 0 dark, more in the crest that runs with
 * the front (MOVE's spillAt() on the GPU: change both together). 1 exactly wherever the front has passed, for
 * any front at or past 1 + width / 2, which every move reaches before it ends.
 */
export function spillAt(sp: THREE.Vector3, d: number): number {
  const s = spill2(sp, d);
  return s[0] + s[1];
}
/** The light at distance d as (lit, crest): MOVE's spill2() on the GPU (the floor draws its crest as a band). */
export function spill2(sp: THREE.Vector3, d: number): [number, number] {
  const r = d / (d + REACH);
  const k = (sp.x - 0.5 * sp.y - r) / sp.y;
  const lit = c01((sp.x - r) / sp.y + 0.5);
  return [lit, lit * sp.z * Math.exp(-k * k)];
}
// The head's tubes in the strike (WIRE_FS: change both together). A loop of phase ph strikes when the fill x passes
// FILL_STAGGER * ph / FILL_SPAN, and its light runs round it (u 0 to 1) as x goes on. At x = 0 every tube is dark
// (the light starts behind the front, fr > 0); every loop is full by x = (1 + 1 / FILL_EDGE + FILL_STAGGER) /
// FILL_SPAN = 0.956 (fr >= 1 / FILL_EDGE at u = 1 for a phase under 1), and so exactly 1 at rest (x = 1).
const FILL_SPAN = 1.7, FILL_STAGGER = 0.6, FILL_EDGE = 40, STRIKE_W = 900;
/** How much of the head's tube at u (0..1 round a loop of phase ph) is lit at fill x (uLight.x): 1 at rest. */
export function fillAt(x: number, ph: number, u: number): number {
  return c01((x * FILL_SPAN - FILL_STAGGER * ph - u) * FILL_EDGE);
}
/** How the dust is lit (DUST_VS: change both together): its ambient share, which is the sky's light (uLight.w), and
 *  the sign's light near it (uLight.z; near: 0 far from the sign, 1 at it). */
const DUST_AMBIENT = 0.2, DUST_NEON = 2.2;
export function dustAt(light: THREE.Vector4, near: number): number {
  return DUST_AMBIENT * light.w + DUST_NEON * near * light.z;
}
/** The white-hot point where the light has got to, at its gain g (uLight.y): 0 at rest. */
export function strikeAt(x: number, g: number, ph: number, u: number): number {
  const fr = x * FILL_SPAN - FILL_STAGGER * ph - u;
  return Math.exp(-fr * fr * STRIKE_W) * g;
}

// ---------------------------------------------------------------------------
// The logo's outline as closed loops, from the extruded shapes in logo.ts.

type V2 = [number, number];
interface Seg { a: V2; b: V2; ua: number; ub: number; len: number; phase: number }
interface Corner { p: V2; u: number; len: number; phase: number; li: number }

function chain(raw: [V2, V2][]): V2[][] {
  const key = function (p: V2): string { return Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000); };
  const adj = new Map<string, number[]>();
  raw.forEach(function (s, i) {
    for (let e = 0; e < 2; e++) {
      const k = key(s[e]);
      const l = adj.get(k);
      if (l) l.push(i); else adj.set(k, [i]);
    }
  });
  const used: boolean[] = raw.map(function () { return false; });
  const loops: V2[][] = [];
  for (let i = 0; i < raw.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const start = key(raw[i][0]);
    const poly: V2[] = [raw[i][0]];
    let next = raw[i][1];
    while (key(next) !== start) {
      poly.push(next);
      const nk = key(next);
      const cand = (adj.get(nk) || []).filter(function (j) { return !used[j]; })[0];
      if (cand === undefined) break;
      used[cand] = true;
      next = key(raw[cand][0]) === nk ? raw[cand][1] : raw[cand][0];
    }
    // Counter-clockwise, so colour flows the same way round every letter
    let area = 0;
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length];
      area += p[0] * q[1] - q[0] * p[1];
    }
    if (area < 0) poly.reverse();
    loops.push(poly);
  }
  return loops;
}

function inside(p: V2, poly: V2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

function lerp2(a: V2, b: V2, t: number): V2 { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }

/** Parts of a->b (as [t0, t1] pieces) that lie outside poly. The X's two strokes overlap. */
function outsideOf(pieces: V2[], a: V2, b: V2, poly: V2[]): V2[] {
  const ts: number[] = [];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den;
    const u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den;
    if (t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1) ts.push(t);
  }
  const out: V2[] = [];
  pieces.forEach(function (pc) {
    const cuts = [pc[0]].concat(ts.filter(function (t) { return t > pc[0] && t < pc[1]; }).sort(function (x, y) { return x - y; }), [pc[1]]);
    for (let k = 0; k + 1 < cuts.length; k++) {
      if (!inside(lerp2(a, b, (cuts[k] + cuts[k + 1]) / 2), poly)) out.push([cuts[k], cuts[k + 1]]);
    }
  });
  return out;
}

function outline(): { segs: Seg[]; corners: Corner[] } {
  const segs: Seg[] = [];
  const corners: Corner[] = [];
  const geos = letterGeometries({ depth: 0.2, bevel: 0 });
  geos.forEach(function (geo, li) {
    const edges = new THREE.EdgesGeometry(geo, 20);
    const pos = edges.getAttribute('position');
    const raw: [V2, V2][] = [];
    for (let i = 0; i + 1 < pos.count; i += 2) {
      if (pos.getZ(i) > 0.05 && pos.getZ(i + 1) > 0.05) {
        raw.push([[pos.getX(i) + LETTER_CENTERS[li], pos.getY(i)], [pos.getX(i + 1) + LETTER_CENTERS[li], pos.getY(i + 1)]]);
      }
    }
    edges.dispose();
    geo.dispose();
    const loops = chain(raw);
    loops.forEach(function (poly, pi) {
      const n = poly.length;
      const cum = [0];
      for (let k = 0; k < n; k++) {
        const a = poly[k], b = poly[(k + 1) % n];
        cum.push(cum[k] + Math.hypot(b[0] - a[0], b[1] - a[1]));
      }
      const L = cum[n];
      const phase = ((li * 0.618 + pi * 0.37) % 1 + 1) % 1;
      for (let k = 0; k < n; k++) {
        const a = poly[k], b = poly[(k + 1) % n];
        const sl = cum[k + 1] - cum[k];
        let pieces: V2[] = [[0, 1]];
        loops.forEach(function (other, oi) { if (oi !== pi) pieces = outsideOf(pieces, a, b, other); });
        pieces.forEach(function (pc) {
          segs.push({ a: lerp2(a, b, pc[0]), b: lerp2(a, b, pc[1]), ua: (cum[k] + pc[0] * sl) / L, ub: (cum[k] + pc[1] * sl) / L, len: L, phase });
        });
        const hidden = loops.some(function (other, oi) { return oi !== pi && inside(a, other); });
        if (!hidden) corners.push({ p: a, u: cum[k] / L, len: L, phase, li });
      }
    });
  });
  return { segs, corners };
}

// ---------------------------------------------------------------------------
// Shaders

const SKY = /* glsl */ `
uniform vec3 uVanish;
// The sign's light in its own moves (update()): x the head's tubes' fill, y its white-hot point, z the glass, its
// pool and the dust it lights, w the sky. (1, 0, 1, 1) while no move of its own plays.
uniform vec4 uLight;
// A square, never pow(x, 2.0): GLSL leaves pow() undefined for a negative base (NaN on some drivers, and bloom spreads a NaN).
float sq(float x) { return x * x; }
// atan(y, x) is undefined at (0, 0): the vanishing point and the zenith
float atan2s(float y, float x) { return abs(x) + abs(y) < 1e-6 ? 0.0 : atan(y, x); }
// Horizon haze and the glow the trail vanishes into, behind the logo.
vec3 skyCol(vec3 dir) {
  float h = dir.y;
  vec3 hz = mix(uColC, uColB, 0.45);
  vec3 c = uColC * 0.004 + hz * 0.022 * exp(-max(h, 0.0) * 6.0);
  c += mix(uColB, uColA, 0.25) * 0.06 * exp(-abs(h) * 45.0);
  float vd = max(1.0 - dot(dir, uVanish), 0.0);
  c += mix(uColB, uColA, 0.35) * (0.12 * exp(-vd * 500.0) + 0.035 * exp(-vd * 30.0)) * (0.85 + 0.3 * uBass);
  return c * uLight.w;
}
`;

// Its own moves: the light at a distance from the sign (spillAt() in the scene's code: change both together).
const MOVE = /* glsl */ `
uniform vec3 uSpill;   // the front of the light in reach (x), its soft width (y), the crest's gain (z); (2, 1, 0) at rest
// (lit, crest): 1 and 0 wherever the front has passed when the move is over, and always at rest
vec2 spill2(float d) {
  float r = d / (d + ${REACH.toFixed(1)});
  float k = (uSpill.x - 0.5 * uSpill.y - r) / uSpill.y;
  float lit = clamp((uSpill.x - r) / uSpill.y + 0.5, 0.0, 1.0);
  return vec2(lit, lit * uSpill.z * exp(-k * k));
}
float spillAt(float d) { vec2 s = spill2(d); return s.x + s.y; }
`;

const NOISE = /* glsl */ `
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
`;

const BG_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }
`;

const BG_FS = /* glsl */ `
uniform vec3 uCamR, uCamU, uCamF;
uniform vec2 uTan;

varying vec2 vUv;
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 dir = normalize(uCamF + ndc.x * uTan.x * uCamR + ndc.y * uTan.y * uCamU);
  vec3 col = skyCol(dir);   // what it adds to the haze and glow is dimmed with them in its own moves (uLight.w)
  float h = dir.y;
  // Shafts fanning out of the glow on the horizon
  vec3 ax = normalize(cross(uVanish, vec3(0.0, 1.0, 0.0)));
  vec3 ay = cross(ax, uVanish);
  float ang = atan2s(dot(dir, ay), dot(dir, ax));
  float vd = max(1.0 - dot(dir, uVanish), 0.0);
  float rays = fbm(vec2(ang * 4.0, uTime * 0.04));
  rays = smoothstep(0.4, 0.9, rays) * exp(-vd * 3.0) * smoothstep(-0.02, 0.08, h);
  col += mix(uColB, uColA, 0.3) * rays * 0.014 * (0.8 + 0.4 * uBass) * uLight.w;
  // A high cloud deck drifting over, lit from the horizon
  if (h > 0.0) {
    vec2 cp = dir.xz / (h + 0.04) * 6.0 + vec2(uTime * 0.05, -uTime * 0.4);
    float c = fbm(cp * 0.11);
    float edge = exp(-h * 5.0);
    col += mix(uColC, uColB, smoothstep(0.4, 0.8, c)) * smoothstep(0.42, 0.85, c) * 0.035 * edge * uLight.w;
    // An aurora curtain hanging high over the horizon, folding slowly
    float ax2 = atan2s(dir.x, -dir.z);
    float fold = fbm(vec2(ax2 * 3.0 + uTime * 0.015, uTime * 0.03));
    float curtain = exp(-sq((h - 0.3 - 0.12 * fold) * 6.0)) * smoothstep(0.3, 0.8, fbm(vec2(ax2 * 5.0 + fold * 2.0, uTime * 0.04)));
    col += mix(uColC, uColB, fold) * curtain * 0.03 * (0.85 + 0.3 * uMid) * uLight.w;
    // stars, faint, twinkling with the highs
    vec2 sg = dir.xz / (h + 0.3) * 160.0;
    vec2 si = floor(sg);
    float st = hash21(si);
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + st * 3.0) + st * 40.0) + uHigh * 0.6;
    float sd = length(fract(sg) - 0.5);
    col += uColA * step(0.985, st) * (1.0 - smoothstep(0.0, 0.12, sd)) * tw * 0.35 * smoothstep(0.04, 0.3, h) * uLight.w;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// Where the logo is along its journey, and how its trail looks, on the GPU. x is the echo index
// (0 = the head; fractions lie between echoes, for the rails), mapped to age: the travel since that
// point was laid. Every value is a pure function of age, so nothing jumps when a new echo is laid,
// and the pose is the same maths as pathX/pathY and the body in update().
const POSE = /* glsl */ `
#define NE ${NE}
#define GAP ${GAP.toFixed(2)}
#define SPEED ${SPEED.toFixed(2)}
#define NENERGY ${NENERGY}
uniform vec3 uPh;          // path phases at the head: TAU * fract(s / 32, s / 16, s / 64)
uniform float uAge1;       // travel since the newest echo was laid
uniform float uYawX, uHeadScale, uFront;
uniform float uTau, uHue0, uHueDir, uHeadGain;
uniform float uEnergy[NENERGY];   // the beat energy, newest first, one sample per 1/60 s
float ageOf(float x) { return x < 1.0 ? uAge1 * x : uAge1 + (x - 1.0) * GAP; }
float energyAt(float i) {
  i = clamp(i, 0.0, float(NENERGY - 2));
  float f = floor(i);
  int k = int(f);
  return mix(uEnergy[k], uEnergy[k + 1], i - f);
}
// brightness, hue, width, pulse of the trail at a given age (the head is x = 0)
vec4 fxAt(float x) {
  if (x < 0.001) return vec4(uHeadGain, uHue0, 1.0, 0.0);
  float age = ageOf(x);
  float r = clamp((age - 0.8) / 4.0, 0.0, 1.0);
  float rise = r * r * (3.0 - 2.0 * r);   // dark right behind the head, brightest a few echoes back
  float fadeOut = clamp((float(NE - 1) * GAP - age) / (GAP * 4.0), 0.0, 1.0);
  // each kick runs back down the trail: an echo shows the beat of 0.09 s per gap ago; in its own moves the light
  // spills down the trail or runs back up it (spillAt: 1 at rest)
  return vec4(exp(-age / uTau) * rise * fadeOut * 0.33 * spillAt(age * SPEED), uHue0 + uHueDir * age * 0.016, 1.0 + age * 0.035,
              1.6 * energyAt(age / GAP * 0.09 * 60.0));
}
vec3 place(vec2 lp, float x) {
  float age = ageOf(x);
  float sr = -age;
  float a = uPh.x + TAU * sr / 32.0, b = uPh.y + TAU * sr / 16.0 + 1.3, c = uPh.z + TAU * sr / 64.0;
  vec2 xy = vec2(${PX1.toFixed(2)} * sin(a) + ${PX2.toFixed(2)} * sin(b), ${PY.toFixed(2)} * sin(c + 0.7));
  vec2 dv = vec2(${PX1.toFixed(2)} * TAU / 32.0 * cos(a) + ${PX2.toFixed(2)} * TAU / 16.0 * cos(b), ${PY.toFixed(2)} * TAU / 64.0 * cos(c + 0.7));
  float sw = sin(c);
  xy += vec2(age * 0.05 * sw, age * 0.035);
  float yaw = atan(dv.x, SPEED) * 0.6 + uYawX;
  float pitch = -atan(dv.y, SPEED) * 0.8;
  float roll = -atan(dv.x, SPEED) * 0.35 + 0.06 * sw;
  float sc = mix(uHeadScale, 1.0, clamp(age / GAP, 0.0, 1.0)) + age * 0.01;
  vec3 v = vec3(lp, uFront) * sc;
  float cs = cos(roll), sn = sin(roll);
  v.xy = vec2(cs * v.x - sn * v.y, sn * v.x + cs * v.y);
  cs = cos(pitch); sn = sin(pitch);
  v.yz = vec2(cs * v.y - sn * v.z, sn * v.y + cs * v.z);
  cs = cos(yaw); sn = sin(yaw);
  v.xz = vec2(cs * v.x + sn * v.z, -sn * v.x + cs * v.z);
  return vec3(xy, sr * SPEED) + v;
}
`;

// Neon tubes as screen-space capsules: the exact distance to the segment in
// pixels gives a white-hot core with an anti-aliased edge and a soft halo.
// The echoes soften with age, like light dispersing.
const WIRE_VS = /* glsl */ `
uniform float uWidth, uHalo, uMirror, uFloorY, uSpark, uRail;
attribute vec2 corner;
attribute vec4 aSeg;     // a.xy, b.xy (logo plane)
attribute vec4 aU;       // u at a, u at b (0..1 round the loop), loop length, phase
attribute vec2 aX;       // echo index at a and at b
varying vec2 vA, vB, vU, vGain, vPulse, vWh, vHue, vSpark;
varying float vHw, vLen, vPhase, vSoft, vHead;

vec3 world(vec2 lp, float x) {
  vec3 w = place(lp, x);
  if (uMirror > 0.5) {
    float hgt = w.y - uFloorY;
    w.y = uFloorY - hgt;
    // a wet floor is never a perfect mirror (the head's own reflection stays on its mirrored body)
    w.x += sin(w.z * 1.7 + uTime * 0.9) * 0.05 * hgt * smoothstep(0.5, 1.5, x);
  }
  return w;
}
void main() {
  vec3 wa = world(aSeg.xy, aX.x), wb = world(aSeg.zw, aX.y);
  vec4 ca = projectionMatrix * viewMatrix * vec4(wa, 1.0);
  vec4 cb = projectionMatrix * viewMatrix * vec4(wb, 1.0);
  vec4 fa = fxAt(aX.x), fb = fxAt(aX.y);
  if (ca.w < 0.2 || cb.w < 0.2 || fa.x + fb.x < 0.002) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float ageA = ageOf(aX.x), ageB = ageOf(aX.y);
  vec2 sa = (ca.xy / ca.w * 0.5 + 0.5) * uRes;
  vec2 sb = (cb.xy / cb.w * 0.5 + 0.5) * uRes;
  float soft = clamp(0.5 * (ageA + ageB) / (float(NE - 1) * GAP), 0.0, 1.0) * (1.0 - uRail);
  float pxu = projectionMatrix[1][1] * uRes.y * 0.5;
  float hw = uWidth * 0.5 * (fa.z + fb.z) * pxu / min(ca.w, cb.w);
  float hwc = max(hw, 0.75 * uRes.y / 1080.0);
  float R = hwc * uHalo * (1.0 + 2.0 * soft) + 1.5;
  vec2 d = sb - sa;
  float len = length(d);
  d = len > 1e-3 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  bool atA = corner.x < 0.5;
  vec4 c = atA ? ca : cb;
  vec2 sp = (atA ? sa : sb) + n * corner.y * R + d * (corner.x * 2.0 - 1.0) * R;
  gl_Position = vec4((sp / uRes * 2.0 - 1.0) * c.w, c.z, c.w);
  vA = sa; vB = sb; vHw = hwc; vSoft = soft;
  // Depth haze: the far echoes sink into the dark
  float fogA = exp(-max(-wa.z - 4.0, 0.0) * 0.04), fogB = exp(-max(-wb.z - 4.0, 0.0) * 0.04);
  // Rails grow out of the logo rather than start at it
  float railA = mix(1.0, smoothstep(0.0, 2.4, ageA), uRail), railB = mix(1.0, smoothstep(0.0, 2.4, ageB), uRail);
  // A rail seen end-on (looking down the trail) has all its segments on the same pixels: each one
  // gives light in proportion to its length on screen, so the pile-up is one point, not a blob.
  float endOn = mix(1.0, clamp(len / (hwc * uHalo), 0.0, 1.0), uRail);
  vGain = vec2(fa.x * fogA * railA, fb.x * fogB * railB) * (hw / hwc) * endOn;
  vHue = vec2(fa.y, fb.y);
  vPulse = vec2(fa.w, fb.w);
  vWh = vec2(aX.x < 0.5 ? 1.0 : 0.12, aX.y < 0.5 ? 1.0 : 0.12);
  vU = aU.xy; vLen = aU.z; vPhase = aU.w;
  vHead = aX.x < 0.001 && aX.y < 0.001 && uRail < 0.5 ? 1.0 : 0.0;   // the head's own tubes (they strike)
  // the spark spirals back down the trail by age; no fract() here (the fragment shader takes it after mixing)
  vSpark = vec2(uSpark - ageA * (0.07 / GAP) + aU.w, uSpark - ageB * (0.07 / GAP) + aU.w);
}
`;

const WIRE_FS = /* glsl */ `
uniform float uHalo, uCore, uHaloGain, uWhite, uHueAmp, uSparkGain;
uniform vec4 uLight;   // x: the head's tubes' fill (1 = full), y: the white-hot point where the light has got to
varying vec2 vA, vB, vU, vGain, vPulse, vWh, vHue, vSpark;
varying float vHw, vLen, vPhase, vSoft, vHead;
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 ab = vB - vA;
  float t = clamp(dot(p - vA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  float d = length(p - (vA + ab * t));
  float g = mix(vGain.x, vGain.y, t);
  float sharp = (1.0 - vSoft) * (1.0 - vSoft);
  float core = clamp(vHw + 0.5 - d, 0.0, 1.0) * sharp;
  float h = max(1.0 - d / (vHw * uHalo * (1.0 + 2.0 * vSoft)), 0.0);
  h = h * h * h * (1.0 + vSoft);
  if (g * (core + h) < 0.002) discard;
  // Colour travels along the wire: waves round every loop, a whole number of them
  float u = mix(vU.x, vU.y, t);
  float waves = max(1.0, floor(vLen / 1.7 + 0.5));
  float w = sin(TAU * (u * waves - uTime * 0.44 / waves - vPhase));
  vec3 hot = pal(mix(vHue.x, vHue.y, t) + 0.2 * uHueAmp * w);
  // A spark laps the loop once a bar, with a comet tail
  float sp = mix(vSpark.x, vSpark.y, t);
  float dd = fract(sp - u);
  float spark = (0.5 * exp(-dd * vLen * 2.5) + exp(-max(1.0 - dd, 0.0) * vLen * 30.0)) * uSparkGain * sharp;
  float k = g * (1.0 + mix(vPulse.x, vPulse.y, t));
  vec3 c = (mix(hot, vec3(1.0), uWhite * mix(vWh.x, vWh.y, t)) * core * uCore + hot * h * uHaloGain) * k;
  c += mix(uColA, vec3(1.0), 0.5) * spark * (core * 0.9 + h * 0.12) * g;
  if (vHead > 0.5) {
    // Its own entrance: the head's tubes strike one after another (by the loop's phase), the light running round
    // each from its start with a white-hot point where it has got to. Dark everywhere at uLight.x 0; at rest fr is
    // at least 0.107 (fill exactly 1) and the point's gain is 0. The point is this material's tube light, so it takes
    // the material's gain (uHaloGain / 0.5: 1 on the head, 0.32 in its reflection).
    float fr = uLight.x * ${FILL_SPAN.toFixed(2)} - ${FILL_STAGGER.toFixed(2)} * vPhase - u;   // fillAt() and strikeAt()
    c = c * clamp(fr * ${FILL_EDGE.toFixed(1)}, 0.0, 1.0) + mix(hot, vec3(1.0), 0.7) * exp(-fr * fr * ${STRIKE_W.toFixed(1)}) * uLight.y * (core * 2.2 + h * 0.5) * (uHaloGain / 0.5) * g;
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

// The head's body: black polished glass. Its front is frosted and lit from
// the tubes along its edges (the logo's own distance field), a glint sweeps
// across it on the bar, and its sides catch the neon and the horizon.
const BODY_VS = /* glsl */ `
varying vec3 vL, vNl, vW, vN;
void main() {
  vL = position; vNl = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vec3 n = mat3(modelMatrix) * normal;
  vN = n / max(length(n), 1e-6);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const BODY_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform float uHue, uGlint, uGlow, uRefl, uFloorY, uFront;
varying vec3 vL, vNl, vW, vN;
float sdf(vec2 p) { return (texture2D(uSdf, vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5)).r - 0.5) * 0.25; }
void main() {
  vec3 N = vN / max(length(vN), 1e-6);
  vec3 V = (cameraPosition - vW) / max(length(cameraPosition - vW), 1e-6);
  float fres = pow(max(1.0 - abs(dot(N, V)), 0.0), 4.0);   // |dot| can round past 1
  vec2 p = vL.xy / 5.0;
  vec3 cw = pal(uHue + 0.06 * sin(p.x * 4.0 - uTime * 0.3));
  vec3 col;
  if (vNl.z > 0.5) {
    float d = sdf(p);
    float inner = exp(min(d, 0.0) * 75.0);
    // Frosted glass: lit from the tubes at its edges, a little light caught in its depth
    float deep = exp(min(d, 0.0) * 22.0);
    col = cw * (inner * 0.6 * uGlow + deep * 0.08 + 0.035 + 0.04 * uBeat);
    // Glint: a bright band sweeping the glass
    float gx = p.x + p.y * 1.6;
    float band = exp(-sq((gx - uGlint) * 7.0)) + 0.35 * exp(-sq((gx - uGlint + 0.12) * 18.0));
    col += mix(uColA, vec3(1.0), 0.6) * band * 0.55;
    // Fine horizontal lines in the glass, for the viewer up close; all of it the tubes' light (uLight.z)
    col *= (0.88 + 0.12 * sin(vL.y * 160.0)) * uLight.z;
  } else if (vNl.z < -0.5) {
    col = cw * 0.01 * uLight.z;
  } else {
    // max(): with MSAA a varying is extrapolated past its triangle at silhouette edges, so vL.z can pass uFront
    float edge = exp(-max(uFront - vL.z, 0.0) * 10.0);
    vec3 R = reflect(-V, N);
    vec3 env = skyCol(R) * 2.0;
    col = cw * edge * 0.55 * uLight.z + env * (0.35 + fres) + cw * fres * 0.2 * uLight.z;
  }
  if (uRefl > 0.5) col *= 0.3 * exp(-max(uFloorY - vW.y, 0.0) * 0.6);
  gl_FragColor = vec4(col, 1.0);
}
`;

// Wet black floor: faint grid, a pool of light under the logo, ripples on the
// beat, the sky's reflection, and haze into the horizon.
const FLOOR_VS = /* glsl */ `
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`;

const FLOOR_FS = /* glsl */ `
uniform float uZoff, uHue;
uniform vec3 uPh;
uniform vec4 uRip[4];    // x, z, age, strength
uniform vec3 uHead;
varying vec3 vW;
float gridLine(vec2 g, float w) {
  vec2 fw = fwidth(g);
  vec2 a = abs(fract(g - 0.5) - 0.5) / max(fw, 1e-4);
  float l = 1.0 - min(min(a.x, a.y) / w, 1.0);
  return l * (1.0 - smoothstep(0.15, 0.6, max(fw.x, fw.y)));
}
void main() {
  vec3 V = vW - cameraPosition;
  float dist = length(V);
  vec3 dir = V / max(dist, 1e-4);
  vec2 g = vec2(vW.x, vW.z + uZoff);
  float major = gridLine(g / ${GRID.toFixed(1)}, 1.0);
  float minor = gridLine(g / ${(GRID / 4).toFixed(3)}, 0.8) * 0.35;
  // ripples
  float rip = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 r = uRip[i];
    float rr = length(vW.xz - r.xy);
    float rad = r.z * 7.0;
    rip += r.w * exp(-sq((rr - rad) / (0.5 + r.z * 0.8))) * exp(-r.z * 1.1);
  }
  vec2 hp = vW.xz - uHead.xz;
  float pool = exp(-dot(hp, hp * vec2(0.035, 0.09)));
  vec3 cw = pal(uHue);
  // Pools of light under the bollards that line the path
  float sr = vW.z / ${SPEED.toFixed(2)};
  float px = ${PX1.toFixed(2)} * sin(uPh.x + TAU * sr / 32.0) + ${PX2.toFixed(2)} * sin(uPh.y + TAU * sr / 16.0 + 1.3);
  float bx = abs(vW.x - px) - ${PILLAR_X.toFixed(1)};
  float bz = fract(g.y / ${(PILLAR_GAP * SPEED).toFixed(1)} + 0.5) - 0.5;
  float lamps = exp(-bx * bx * 1.5 - bz * bz * 14.0);
  float fog = exp(-max(dist - 6.0, 0.0) * 0.022);
  // its own moves: the floor's lights come on (or go out) with the light spreading from the sign, and its crest is a
  // band of light on the wet floor (a ring opening out from the sign, or closing in on it); the pool under the sign
  // is the sign's own light
  vec2 sl = spill2(length(hp));
  float lit = sl.x + sl.y;
  vec3 col = uColC * 0.012;
  col += pal(uHue + 0.3) * lamps * 0.09 * lit;
  col += cw * (major * 0.16 + minor * 0.06) * (1.0 + rip * 3.0) * lit;
  col += cw * rip * 0.05 * lit;
  col += cw * pool * 0.18 * (0.7 + 0.5 * uBass + 0.3 * uBeat) * uLight.z;
  col += cw * sl.y * 0.08;
  // sky reflected in the wet surface, stronger at grazing angles
  vec3 R = reflect(dir, vec3(0.0, 1.0, 0.0));
  float fres = 0.04 + 0.96 * pow(max(1.0 - abs(dir.y), 0.0), 5.0);
  col += skyCol(R) * fres * 0.6;
  col = mix(skyCol(dir) * 1.1, col, fog);
  float alpha = mix(0.98, mix(0.42, 0.75, 1.0 - fres), fog);
  gl_FragColor = vec4(col, alpha);
}
`;

const DUST_VS = /* glsl */ `
uniform float uDustZ, uSize;
uniform vec3 uHead;
uniform vec4 uLight;   // z: the sign's light, which lights the dust near it; w: the sky's, which lights the rest
attribute vec4 aRand;
varying vec3 vCol;
varying float vSoft;
void main() {
  vec3 p = position;
  p.z = mod(p.z - uDustZ, ${DUST_DEPTH.toFixed(1)}) - ${(DUST_DEPTH - 10).toFixed(1)};
  p.x += sin(uTime * 0.13 + aRand.x * 6.28) * 0.5;
  p.y += sin(uTime * 0.11 + aRand.y * 6.28) * 0.3;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float z = max(-mv.z, 0.1);
  float px = uSize * (0.35 + aRand.w) / z;
  float sz = clamp(px, 1.5, 70.0);
  gl_PointSize = sz;
  vSoft = smoothstep(6.0, 24.0, sz);
  vec3 dh = p - uHead;
  float lit = ${DUST_AMBIENT.toFixed(1)} * uLight.w + ${DUST_NEON.toFixed(1)} * exp(-dot(dh, dh) * 0.03) * uLight.z;   // dustAt()
  float tw = 0.75 + 0.25 * sin(uTime * (0.7 + aRand.z * 2.0) + aRand.w * 30.0) + 0.5 * uHigh * aRand.z;
  float fade = (1.0 - smoothstep(${(DUST_DEPTH - 18).toFixed(1)}, ${(DUST_DEPTH - 10).toFixed(1)}, -p.z)) * (1.0 - smoothstep(6.0, 9.5, p.z)) * smoothstep(0.0, 0.6, p.y - uFloorY);
  float energy = min(1.0, (px * px) / (sz * sz) + 0.02);
  vCol = mix(uColB, uColA, aRand.z) * lit * tw * fade * mix(1.0, 0.12, vSoft) * max(energy, 0.02) * 0.9;
}
`;

const DUST_FS = /* glsl */ `
varying vec3 vCol;
varying float vSoft;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float dot_ = exp(-r * r * 5.0);
  float disc = (1.0 - smoothstep(0.8, 1.0, r)) * (0.7 + 0.3 * smoothstep(0.5, 0.95, r));
  gl_FragColor = vec4(vCol * mix(dot_, disc, vSoft), 1.0);
}
`;

// ---------------------------------------------------------------------------

interface Variant { pos: THREE.Vector3; look: THREE.Vector3 }

/** Rails are drawn from each letter's outermost corners only. */
function railCorners(corners: Corner[]): Corner[] {
  const out: Corner[] = [];
  for (let li = 0; li < 5; li++) {
    const cs = corners.filter(function (c) { return c.li === li; });
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (dir) {
      let best: Corner | null = null, bv = -Infinity;
      cs.forEach(function (c) { const v = c.p[0] * dir[0] + c.p[1] * dir[1]; if (v > bv) { bv = v; best = c; } });
      if (best && out.indexOf(best) < 0) out.push(best);
    });
  }
  return out;
}

/** Neon logo over a wet floor, laying echoes in depth as it travels. */
export class WireEcho extends Base {
  name = 'Neon Echo';
  kind: Kind = 'break';
  bloom = 0.95;
  camera = persp(38);
  /**
   * Its own exit and entrance (transitions-interface.md). It comes in by STRIKING, slowly at a breakdown (a break
   * show arrives there), quicker when a long ambient stretch moves on or it is gone back to: out of the dark night
   * its tubes light one by one, then the light spills down its echoes, the bollards and the floor to the horizon.
   * It leaves by GATHERING when the kick is back or the phrase moves on: the dark closes in from the horizon and
   * the light runs up the trail into the sign, bright on black (light on black: an 'add' hands it over well).
   * No drop entrance: a break show is never brought in on a drop (the director picks a peak show there).
   */
  moves: Moves = {
    arrive: { break: { own: 12, under: 'fade' }, phrase: { own: 6, under: 'fade' }, return: { own: 3, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 3, under: 'fade' } },
  };

  private uSpill = { value: new THREE.Vector3(SPILL_REST[0], SPILL_REST[1], SPILL_REST[2]) };
  private uLight = { value: new THREE.Vector4(LIGHT_REST[0], LIGHT_REST[1], LIGHT_REST[2], LIGHT_REST[3]) };
  private uEnergy = { value: new Float32Array(NENERGY) };
  private uTau = { value: 10 };
  private uHue0 = { value: 0.3 };
  private uHueDir = { value: 1 };
  private uHeadGain = { value: 1 };
  private hue0 = 0.3;
  private hueDir = 1;
  private spark = 0;
  private uPh = { value: new THREE.Vector3() };
  private uAge1 = { value: 0 };
  private uYawX = { value: 0 };
  private uHeadScale = { value: 1 };
  private uSpark = { value: 0 };
  private uFloorZ = { value: 0 };
  private uGlint = { value: -9 };
  private uHue = { value: 0.3 };
  private uHead = { value: new THREE.Vector3() };
  private uVanish = { value: new THREE.Vector3(0, 0, -1) };
  private uDustZ = { value: 0 };
  private uDustSize = { value: 60 };
  private uRip = { value: new Float32Array(16) };
  private pillars: THREE.InstancedMesh;
  private pillarsMirror: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();
  private pcol = new THREE.Color();
  private bg = {
    uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) },
    uCamF: { value: new THREE.Vector3(0, 0, -1) }, uTan: { value: new THREE.Vector2(1, 1) },
  };
  private body: THREE.Mesh;
  private mirrorBody: THREE.Mesh;
  private mirror = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * FLOOR_Y, 0, 0, 1, 0, 0, 0, 0, 1);
  private energy = new Float32Array(ENERGY_LEN);
  private eHead = 0;
  private eAcc = 0;
  private barEnv = 0;
  private ripNext = 0;
  private lastS = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private snap = true;
  private eul = new THREE.Euler(0, 0, 0, 'YXZ');
  private tv = new THREE.Vector3();
  private tv2 = new THREE.Vector3();
  private variants: Variant[] = [
    // Every framing looks down a little, so the trail rises from behind the logo to the horizon
    { pos: new THREE.Vector3(0.0, 3.1, 12.5), look: new THREE.Vector3(0.0, 0.9, -4.0) },    // straight on
    { pos: new THREE.Vector3(5.2, 2.5, 11.0), look: new THREE.Vector3(-0.6, 0.8, -4.0) },   // from the right
    { pos: new THREE.Vector3(-6.2, 0.1, 10.0), look: new THREE.Vector3(1.0, 0.6, -4.0) },   // low, by the water
    { pos: new THREE.Vector3(-2.2, 5.6, 11.5), look: new THREE.Vector3(0.4, 0.0, -6.0) },   // high, over the river of echoes
  ];

  constructor() {
    super();
    const pose = {
      uPh: this.uPh, uAge1: this.uAge1, uYawX: this.uYawX, uHeadScale: this.uHeadScale, uFront: { value: FRONT },
      uTau: this.uTau, uHue0: this.uHue0, uHueDir: this.uHueDir, uHeadGain: this.uHeadGain, uEnergy: this.uEnergy,
      uSpill: this.uSpill, uLight: this.uLight,
    };
    const common = GLSL_COMMON + SKY;

    // Sky
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: Object.assign({ uVanish: this.uVanish, uLight: this.uLight }, this.bg, U),
      vertexShader: BG_VS, fragmentShader: common + NOISE + BG_FS, depthTest: false, depthWrite: false, transparent: true, blending: THREE.NoBlending,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -100;
    this.scene.add(sky);

    // Outline -> instanced capsules: the tubes of every echo, and light rails through time
    const ol = outline();
    const rc = railCorners(ol.corners);
    const SUB = 4;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), 2));
    quad.setIndex([0, 1, 2, 2, 1, 3]);
    const wires = this.capsules(quad, ol.segs.length * NE, function (i, seg, u, x) {
      const s = ol.segs[i % ol.segs.length];
      const e = Math.floor(i / ol.segs.length);
      seg.push(s.a[0], s.a[1], s.b[0], s.b[1]); u.push(s.ua, s.ub, s.len, s.phase); x.push(e, e);
    });
    const rails = this.capsules(quad, rc.length * (NE - 1) * SUB, function (i, seg, u, x) {
      const c = rc[i % rc.length];
      const j = Math.floor(i / rc.length);
      seg.push(c.p[0], c.p[1], c.p[0], c.p[1]); u.push(c.u, c.u, c.len, c.phase); x.push(j / SUB, (j + 1) / SUB);
    });
    const max = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
    const add = { blending: THREE.AdditiveBlending };
    const wireMat = (mirror: number, rail: number, width: number, gain: number, white: number, blend: object): THREE.ShaderMaterial => new THREE.ShaderMaterial(Object.assign({
      uniforms: Object.assign({
        uWidth: { value: width }, uHalo: { value: 5.0 }, uMirror: { value: mirror }, uRail: { value: rail },
        uCore: { value: 1.8 * gain }, uHaloGain: { value: 0.5 * gain }, uWhite: { value: white }, uHueAmp: { value: 1.0 },
        uSparkGain: { value: mirror ? 0.4 : 1.0 }, uSpark: this.uSpark, uFloorY: { value: FLOOR_Y },
      }, pose, U),
      vertexShader: GLSL_COMMON + MOVE + POSE + WIRE_VS, fragmentShader: GLSL_COMMON + WIRE_FS,
      depthWrite: false, depthTest: true, transparent: true, side: THREE.DoubleSide,
    }, blend));
    const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number): void => {
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.renderOrder = order;
      this.scene.add(m);
    };
    addMesh(wires, wireMat(1, 0, 0.045, 0.32, 0.2, max), -40);
    addMesh(rails, wireMat(1, 1, 0.02, 0.25, 0.0, add), -41);
    addMesh(rails, wireMat(0, 1, 0.011, 0.5, 0.1, add), 10);
    addMesh(wires, wireMat(0, 0, 0.022, 1.0, 0.25, max), 20);

    // The head's body and its reflection
    const bodyGeo = logoGeometry({ depth: BODY_DEPTH, bevel: 0 });
    const bodyMat = (refl: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      uniforms: Object.assign({ uHue: this.uHue, uGlint: this.uGlint, uGlow: { value: 1 }, uRefl: { value: refl }, uVanish: this.uVanish, uSdf: U.uSdf, uFloorY: { value: FLOOR_Y }, uFront: { value: BODY_DEPTH / 2 }, uLight: this.uLight }, U),
      vertexShader: BODY_VS, fragmentShader: common + BODY_FS, transparent: true, blending: THREE.NoBlending,
    });
    this.body = new THREE.Mesh(bodyGeo, bodyMat(0));
    this.body.renderOrder = 0;
    this.scene.add(this.body);
    this.mirrorBody = new THREE.Mesh(bodyGeo, bodyMat(1));
    this.mirrorBody.matrixAutoUpdate = false;
    this.mirrorBody.renderOrder = -50;
    this.scene.add(this.mirrorBody);

    // Floor
    const floorGeo = new THREE.PlaneGeometry(320, 260);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(0, FLOOR_Y, -100);
    const floor = new THREE.Mesh(floorGeo, new THREE.ShaderMaterial({
      uniforms: Object.assign({ uZoff: this.uFloorZ, uHue: this.uHue, uRip: this.uRip, uHead: this.uHead, uVanish: this.uVanish, uPh: this.uPh, uSpill: this.uSpill, uLight: this.uLight }, U),
      vertexShader: FLOOR_VS, fragmentShader: common + MOVE + FLOOR_FS, transparent: true, depthWrite: true,
    }));
    floor.frustumCulled = false;
    floor.renderOrder = -30;
    this.scene.add(floor);

    // Glowing bollards lining the path, and their reflections
    const pg = new THREE.BoxGeometry(0.1, PILLAR_H, 0.1, 1, 4, 1);
    pg.translate(0, PILLAR_H / 2, 0);
    const pp = pg.getAttribute('position');
    const pc = new Float32Array(pp.count * 3);
    for (let i = 0; i < pp.count; i++) {
      const k = pp.getY(i) / PILLAR_H;               // dim at the foot, bright at the top
      const v = 0.08 + 0.92 * k * k * k;
      pc[i * 3] = pc[i * 3 + 1] = pc[i * 3 + 2] = v;
    }
    pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    const pillarMesh = (order: number): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), PILLARS * 2);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < PILLARS * 2; i++) m.setColorAt(i, this.col.setRGB(0, 0, 0));
      m.frustumCulled = false;
      m.renderOrder = order;
      this.scene.add(m);
      return m;
    };
    this.pillarsMirror = pillarMesh(-45);
    this.pillars = pillarMesh(5);

    // Dust
    const n = 4000;
    const dp = new Float32Array(n * 3), dr = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      dp[i * 3] = (Math.random() - 0.5) * 36;
      dp[i * 3 + 1] = FLOOR_Y + Math.random() * 11;
      dp[i * 3 + 2] = Math.random() * DUST_DEPTH;
      for (let k = 0; k < 4; k++) dr[i * 4 + k] = Math.random();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('aRand', new THREE.BufferAttribute(dr, 4));
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      uniforms: Object.assign({ uDustZ: this.uDustZ, uSize: this.uDustSize, uHead: this.uHead, uFloorY: { value: FLOOR_Y }, uLight: this.uLight }, U),
      vertexShader: GLSL_COMMON + 'uniform float uFloorY;\n' + DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 30;
    this.scene.add(dust);
  }

  private capsules(quad: THREE.InstancedBufferGeometry, count: number,
    fill: (i: number, seg: number[], u: number[], x: number[]) => void): THREE.InstancedBufferGeometry {
    const seg: number[] = [], u: number[] = [], x: number[] = [];
    for (let i = 0; i < count; i++) fill(i, seg, u, x);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('corner', quad.getAttribute('corner'));
    g.setAttribute('aSeg', new THREE.InstancedBufferAttribute(new Float32Array(seg), 4));
    g.setAttribute('aU', new THREE.InstancedBufferAttribute(new Float32Array(u), 4));
    g.setAttribute('aX', new THREE.InstancedBufferAttribute(new Float32Array(x), 2));
    g.instanceCount = count;
    return g;
  }

  /**
   * Its own move this frame, as a pure function of the frame's change fields (nothing is kept, so a change that runs
   * back undoes it frame for frame): sets uSpill and uLight and returns what the head's tubes are multiplied by.
   * Outside its own moves (and at exit 0 and arrive 1) every value is its rest value. The soft width of the light's
   * front is a share of the move, wider for a shorter one, so nothing comes on in one frame even at 174 BPM.
   */
  private move(f: Frame): number {
    const sp = this.uSpill.value, li = this.uLight.value;
    const out = f.own === true && f.exit > 0 ? c01(f.exit) : 0;
    const into = f.own === true && !(f.exit > 0) && f.arrive < 1 ? c01(1 - f.arrive) : 0;
    const w = Math.min(0.45, Math.max(0.12, 0.9 / Math.max(1, f.moveBeats || 0)));
    if (out > 0) {
      // Gather: the dark closes in from the horizon (the far bollards, echoes and floor first) with a crest of light
      // running up the trail, the sky dims, and the sign takes the light: its tubes and glass at their brightest
      sp.set(1 + w / 2 - (1 + w) * c01(out / 0.85), w, 0.8 * c01(out / 0.2) * c01((0.85 - out) / 0.15));
      const h = ease((out - 0.15) / 0.75);
      li.set(1, 0, 1 + 0.8 * h, 1 - 0.7 * ease(out / 0.6));
      return 1 + 0.7 * h;
    }
    if (into > 0) {
      // Strike, as the move goes on (p 0 to 1): out of the dark night the tubes fill (every one full by p 0.27), the
      // glass lights behind them once every letter has a lit stroke (the X's first, the last, at p 0.047); only then
      // the light spills out of the sign (p 0.28 to 0.95) with a crest running with it; the sky comes up as it
      // reaches the horizon, swelling a little as it gets there (p 0.7 to 1)
      const p = 1 - into;
      const fill = c01(p / STRIKE_FILL);
      const x = c01((p - 0.7) / 0.3);
      sp.set(-w / 2 + (1 + w) * c01((p - STRIKE_FILL) / (0.95 - STRIKE_FILL)), w, 0.8 * c01((0.95 - p) / 0.15));
      li.set(fill, c01(fill * 8) * c01((1 - fill) * 8), ease((p - 0.05) / 0.31), 1 - 0.45 * (1 - ease((p - 0.55) / 0.4)) + 1.2 * x * (1 - x));
      return 1;
    }
    sp.set(SPILL_REST[0], SPILL_REST[1], SPILL_REST[2]);
    li.set(LIGHT_REST[0], LIGHT_REST[1], LIGHT_REST[2], LIGHT_REST[3]);
    return 1;
  }

  enter(): void {
    this.energy.fill(0);
    this.eAcc = 0;
    this.barEnv = 0;
    this.uRip.value.fill(0);
    this.snap = true;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, Math.min(f.dt, 0.1));
    const t = f.t;
    const int = Math.max(0, Math.min(1, a.intensity));
    const s = journey(f);
    const snap = this.snap;
    this.snap = false;
    // Everything that follows a discrete event (a phrase, a breakdown) glides to it over about a second
    const glide = snap ? 1 : 1 - Math.exp(-dt / 1.5);
    const headK = this.move(f);

    // ---- Beat energy: sampled at a fixed rate; the shaders read it back with a delay by age
    if (a.onBar) this.barEnv = 1;
    this.barEnv *= Math.exp(-dt * 3.0);
    const e = Math.max(a.kick * int, this.barEnv * 0.45 * (1 - int * 0.6), a.dropFlash * 1.3);
    this.eAcc += dt * ENERGY_HZ;
    while (this.eAcc >= 1) {
      this.eAcc -= 1;
      this.eHead = (this.eHead + 1) % ENERGY_LEN;
      this.energy[this.eHead] = e;
    }
    this.energy[this.eHead] = Math.max(this.energy[this.eHead], e);
    const ue = this.uEnergy.value;
    for (let i = 0; i < NENERGY; i++) ue[i] = this.energy[(this.eHead - i + ENERGY_LEN) % ENERGY_LEN];

    // ---- Variant: camera framing and colour routing (both glide, never cut)
    const v = ((f.variant % 4) + 4) % 4;
    const route = ((Math.floor(f.variant / 2) % 3) + 3) % 3;
    this.hue0 += (HEAD_HUES[route] - this.hue0) * glide;
    this.hueDir += (((f.variant % 2) === 0 ? 1 : -0.6) - this.hueDir) * glide;
    const headHue = this.hue0;
    this.uHue.value = this.uHue0.value = headHue;
    this.uHueDir.value = this.hueDir;
    const V = this.variants[v];
    const hx = pathX(s), hy = pathY(s);

    // ---- Camera first (the head turns a little toward it): glides to the variant's framing, follows the logo loosely, breathes
    this.tv.set(hx * 0.7 + V.pos.x + Math.sin(t * 0.11) * 0.9, hy * 0.5 + V.pos.y + Math.sin(t * 0.083) * 0.35, V.pos.z + Math.sin(t * 0.07) * 0.8);
    this.tv2.set(hx * 0.85 + V.look.x, hy * 0.6 + V.look.y, V.look.z);
    const k = snap ? 1 : 1 - Math.exp(-dt / 2.2);
    this.camPos.lerp(this.tv, k);
    this.camLook.lerp(this.tv2, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.rotateZ(Math.sin(t * 0.05) * 0.03);
    this.camera.updateMatrixWorld();

    // ---- The head and its echoes: the shaders place and light them by age (POSE)
    this.uAge1.value = s - Math.floor(s / GAP) * GAP;
    this.uPh.value.set(TAU * mod(s / 32, 1), TAU * mod(s / 16, 1), TAU * mod(s / 64, 1));
    this.uYawX.value = Math.atan2(this.camPos.x - hx, 12) * 0.35;
    const pulseHead = 0.35 * a.kick * int + 0.25 * a.dropFlash;
    this.uHeadScale.value = 1 + 0.025 * pulseHead;
    this.uHeadGain.value = (1 + pulseHead + 0.05 * a.mid * Math.sin(t * 37.0)) * headK;   // a neon tube hums with the mids
    this.uTau.value = 6 + 6 * (1 - int);   // a longer, calmer trail in a breakdown

    // ---- Head body: the same pose as echo 0 on the GPU; its reflection is the mirror image
    const dx = (pathX(s + 0.05) - pathX(s - 0.05)) * 10;
    const dy = (pathY(s + 0.05) - pathY(s - 0.05)) * 10;
    this.eul.set(-Math.atan2(dy, SPEED) * 0.8, Math.atan2(dx, SPEED) * 0.6 + this.uYawX.value, -Math.atan2(dx, SPEED) * 0.35 + 0.06 * sway(s));
    this.body.position.set(hx, hy, 0);
    this.body.rotation.copy(this.eul);
    this.body.scale.setScalar(this.uHeadScale.value);
    this.body.updateMatrix();
    this.mirrorBody.matrix.multiplyMatrices(this.mirror, this.body.matrix);
    this.mirrorBody.matrixWorldNeedsUpdate = true;
    this.uHead.value.set(hx, hy, 0);

    // Spark: laps each letter once a bar (once every two in a breakdown), locked to the bar by a glide, so
    // it never jumps when a breakdown starts or ends
    const bars = a.breakdown ? 0.5 : 1;
    const target = a.breakdown ? ((Math.floor(a.beatIndex / 4) % 2 + 2) % 2 + a.barPhase) * 0.5 : a.barPhase;
    this.spark += dt * (a.bpm / 240) * bars;
    const err = mod(target - this.spark + 0.5, 1) - 0.5;
    this.spark = mod(this.spark + err * (snap ? 1 : 1 - Math.exp(-dt / 0.4)), 1);
    this.uSpark.value = this.spark;
    // Glint sweeps the glass on the first beat of the bar, entering and leaving off the glass
    const gb = a.barPhase * 4;
    this.uGlint.value = gb < 1.6 ? -1.9 + (gb / 1.6) * 3.8 : -9;

    // ---- Floor scroll, ripples, dust (all world-fixed: they stream away as the logo travels)
    const ds = s - this.lastS;
    this.lastS = s;
    const travelZ = s * SPEED;
    this.uFloorZ.value = mod(travelZ, GRID * 64);
    this.uDustZ.value = mod(travelZ, DUST_DEPTH);
    const rip = this.uRip.value;
    for (let i = 0; i < 4; i++) {
      rip[i * 4 + 1] -= (Math.abs(ds) < 4 ? ds : 0) * SPEED;
      rip[i * 4 + 2] += dt;
    }
    let ripStrength = 0;
    if (a.onKick && int > 0.3) ripStrength = 0.35 * a.kick * int;
    if (a.onBar && int <= 0.3) ripStrength = 0.4;
    if (a.onDrop) ripStrength = 1.2;
    if (ripStrength > 0) {
      const o = this.ripNext * 4;
      rip[o] = hx; rip[o + 1] = 0; rip[o + 2] = 0; rip[o + 3] = ripStrength;
      this.ripNext = (this.ripNext + 1) % 4;
    }
    this.uDustSize.value = 90 * (U.uRes.value.y / 1080);

    // ---- Bollards: world-fixed, streaming away; the beat runs down the rows to the horizon
    const pbase = Math.floor(s / PILLAR_GAP);
    const pHue = headHue + 0.3;
    for (let j = 0; j < PILLARS; j++) {
      const n = pbase + 6 - j;                 // the bollard's own index in the world: its colour stays with it
      const sj = n * PILLAR_GAP;
      const z = (sj - s) * SPEED;
      const lag = Math.round(Math.max(0, -z) / 28 * ENERGY_HZ);
      const pulse = lag < ENERGY_LEN ? this.energy[(this.eHead - lag + ENERGY_LEN * 4) % ENERGY_LEN] : 0;
      // fade in past the camera's near edge, out into the haze, and to nothing before the last one is dropped
      const fade = Math.exp(-Math.max(0, -z - 6) * 0.03) * Math.min(1, Math.max(0, (z + 57) / 10)) * ease((4 - z) / 8);
      const b = fade * (0.6 + 2.6 * pulse);
      // pal() in JS: the hue between the palette's three colours
      const h = mod(pHue + mod(n, 2) * 0.08, 1) * 3;
      const ca = h < 1 ? f.colors.a : h < 2 ? f.colors.b : f.colors.c;
      const cb = h < 1 ? f.colors.b : h < 2 ? f.colors.c : f.colors.a;
      this.pcol.copy(ca).lerp(cb, h - Math.floor(h)).multiplyScalar(b);
      for (let side = 0; side < 2; side++) {
        const i = j * 2 + side;
        const bx = pathX(sj) + (side ? PILLAR_X : -PILLAR_X);
        this.dummy.position.set(bx, FLOOR_Y, z);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.pillars.setMatrixAt(i, this.dummy.matrix);
        // its own moves: the bollards come on (or go out) row by row with the light spreading from the sign
        this.col.copy(this.pcol).multiplyScalar(spillAt(this.uSpill.value, Math.hypot(bx - hx, z)));
        this.pillars.setColorAt(i, this.col);
        this.dummy.scale.set(1, -1, 1);
        this.dummy.updateMatrix();
        this.pillarsMirror.setMatrixAt(i, this.dummy.matrix);
        this.pillarsMirror.setColorAt(i, this.col.multiplyScalar(0.3));
      }
    }
    this.pillars.instanceMatrix.needsUpdate = this.pillarsMirror.instanceMatrix.needsUpdate = true;
    if (this.pillars.instanceColor) this.pillars.instanceColor.needsUpdate = true;
    if (this.pillarsMirror.instanceColor) this.pillarsMirror.instanceColor.needsUpdate = true;

    // ---- Sky basis
    const cam = this.camera;
    this.bg.uCamR.value.setFromMatrixColumn(cam.matrixWorld, 0);
    this.bg.uCamU.value.setFromMatrixColumn(cam.matrixWorld, 1);
    this.bg.uCamF.value.setFromMatrixColumn(cam.matrixWorld, 2).negate();
    const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    this.bg.uTan.value.set(th * cam.aspect, th);
  }
}
