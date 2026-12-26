// Fractal Pyramid: the gift.
//
// The story (story.ts): one small dark pyramid turns over a black mirror, and seams of light open along its edges
// (intro); it unfolds, one crystal becomes two, then eight, then hundreds, and the pattern snaps into a new one on
// every beat (groove); the crystals open into a flower of glass and the camera drifts between its petals (breakdown);
// everything folds back in, smaller, brighter, faster, until one pyramid shakes with light (build); its four sides
// fall flat and the logo stands there, cut from diamond (drop); a palace of crystal stands round it, its patterns
// building and breaking on the beat, with beams split into their colours (peak); the palace folds up piece by piece
// until a few big crystals turn round the logo (outro).
//
// The logo lives in all this and is not held up in front of it: the black glass hides it until its light comes on
// (intro); the swarm closes over it for a phrase (groove); it glows in a shut bud of glass, bent and split by the petals,
// until they open (breakdown); the gift shuts on it, and nobody sees it until the drop (build); a rosette of long
// crystals blooms over it (peak); and the last great crystals drift across it (outro). lookOf() says when: Look.keep,
// Look.shut and Look.rose.
//
// It began as a port of 'fractal pyramid' by bradjamesgrant, shadertoy.com/view/tsXBzS: space turned and folded eight
// times round one octahedron. His fold is still the rule here, read the other way round: every fold that opens makes
// two crystals of one (fold() below), so the swarm can be counted out of a single crystal and back into it.
//
// How it is made: COUNT crystals, each a real octahedron. A small pass writes where each one stands, how it is turned
// and how big it is into three textures of one texel a crystal (PLACE_FS): a formation for every chapter, and the way
// from one to the next, crystal by crystal. It keeps no state on the GPU: any chapter can follow any other. The
// crystals' light is traced inside each of them (CRYSTAL_FS). A mirror pass draws the floor's reflection, and a small
// picture of what is behind the glass gives the petals and the diamond something to refract.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { logoGeometry } from '../logo';
import { Chapter, Story } from '../story';
import { FractalPyramidHint } from './fractal-pyramid-hint';
import { ease, mod, pageRenderer, persp } from './kit';

const PW = 128, PH = 64;
/** Crystals: thirteen folds of one (2^13). */
export const COUNT = PW * PH;
const FOLDS = 10;                 // the folds after the three that turn it round the middle
export const FULL = 10;           // folds open when the swarm is whole: a thousand crystals and their splinters
const FLOOR = -1.9;               // the mirror's height
const TAU = Math.PI * 2;

/** The crystals' formations (PLACE_FS has them by these numbers). */
export const FORM = { DUST: 0, FOLD: 1, FLOWER: 2, BURST: 3, PALACE: 4, FEW: 5 };

// ---------------------------------------------------------------------------------------------------------------
// GLSL that several of the shaders share
// ---------------------------------------------------------------------------------------------------------------
const QUAT = /* glsl */ `
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec4 qmul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
vec4 qinv(vec4 q) { return vec4(-q.xyz, q.w); }
`;

/** The light everything here lives in: soft boxes on the six sides of a room that turns, in the palette's colours. */
const LIGHT = /* glsl */ `
uniform mat3 uRoom;
uniform vec3 uKA, uKB, uKC;   // the palette's colours, evened out in brightness
uniform float uRoomLight;     // how bright the soft boxes are
uniform vec3 uHeartAt;        // the logo: the light at the heart
uniform float uHeart;
vec3 tintOf(float h) { return h < 0.5 ? mix(uKC, uKB, h * 2.0) : mix(uKB, uKA, h * 2.0 - 1.0); }
/** The palette spread out like a spectrum, 0..1. */
vec3 spectrum(float u) {
  vec3 b = max(1.0 - abs(vec3(u) - vec3(0.12, 0.5, 0.88)) * vec3(3.4, 2.9, 3.4), 0.0);
  b = b * b * (3.0 - 2.0 * b);
  vec3 real = max(1.0 - abs(vec3(u) - vec3(0.88, 0.5, 0.12)) * 2.6, 0.0);
  return uKC * b.x * 1.8 + uKB * b.y + uKA * b.z * 0.8 + real * 0.10;
}
vec3 room(vec3 d) {
  vec3 e = uRoom * d, a = abs(e);
  vec2 uv, size; vec3 tint;
  if (a.y >= a.x && a.y >= a.z) { uv = e.xz / max(a.y, 1e-4); size = vec2(0.62, 0.26); tint = uKA * (e.y > 0.0 ? 1.5 : 0.35); }
  else if (a.x >= a.z) { uv = e.zy / max(a.x, 1e-4); size = vec2(0.13, 0.75); tint = mix(uKB, uKA, 0.25) * 1.3; }
  else { uv = e.xy / max(a.z, 1e-4); size = vec2(0.24, 0.5); tint = mix(uKC, uKB, 0.35) * 1.5; }
  vec2 w = 1.0 - smoothstep(size, size + 0.07, abs(uv));
  float panes = 0.35 + 0.65 * smoothstep(0.02, 0.05, abs(fract(uv.y * 2.5) - 0.5));
  return (tint * w.x * w.y * panes * 3.2 + mix(uKC * 0.10, uKB * 0.05, 0.5 + 0.5 * d.y)) * uRoomLight;
}
`;

const HASH = /* glsl */ `
uint mixed(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float rnd(uint id, uint k) { return float(mixed(id * 16u + k + 1u) >> 8u) / 16777216.0; }
`;

// ---------------------------------------------------------------------------------------------------------------
// Where every crystal stands
// ---------------------------------------------------------------------------------------------------------------
const PLACE_FS = /* glsl */ `
layout(location = 0) out vec4 oPos;   // its middle, and its own light
layout(location = 1) out vec4 oRot;
layout(location = 2) out vec4 oAxes;  // its half axes, and its place in the palette
uniform vec4 uForm;       // the formations it is on its way through, the oldest first
uniform vec3 uPass;       // how far from the first to the second, on to the third, and on to the fourth
uniform float uAway;      // its own exit: everything back into the gift
uniform vec4 uLev[${FOLDS}];  // each fold: its turn, how far it moves, and round which axis
uniform vec4 uPose;       // the swarm's own turn
uniform float uOpen, uRing, uSize, uSpin, uFlow, uBurst, uGrow, uBud, uScatter, uWaveAt, uWave;
uniform float uBlooms, uBays;  // the second breakdown and the second drop raise the stakes: another flower, a greater palace
uniform vec3 uTravelled;        // how far the breakdown, the groove and the peak have come (Look.wake, deep, unfold)
uniform vec4 uPat;         // the waves of the palace's walls
uniform vec4 uFig;         // which of its four figures is lit
uniform vec3 uEye, uRight, uUp, uFwd;
uniform vec4 uGate;       // the logo as the camera sees it: half width, half height, how far, and how dark the crystals behind it are held
uniform vec2 uGateAt;     // and where, from the middle of the view
uniform float uKeep;      // how far the crystals keep off the letters: 1 none stands before them, 0 they go where they like
uniform float uRose;      // the star of the palace closed over them: 0 open behind them, 1 a rosette before them
uniform vec3 uHeartAt;
uniform float uClock;     // the music's beats, from the phrase's own first
${QUAT}
${HASH}
// (its middle, turn, half axes, own light, place in the palette, how much light it takes, its turn when things happen one by one)
struct Place { vec3 p; vec4 q; vec3 a; float l; float h; float s; float late; };

vec4 qaxis(vec3 n, float a) { return vec4(n * sin(a * 0.5), cos(a * 0.5)); }
/** The turn that takes the axes x, y, z to the three directions given. */
vec4 qbasis(vec3 x, vec3 y, vec3 z) {
  float t = x.x + y.y + z.z;
  vec4 q;
  if (t > 0.0) { float s = sqrt(t + 1.0) * 2.0; q = vec4((y.z - z.y) / s, (z.x - x.z) / s, (x.y - y.x) / s, 0.25 * s); }
  else if (x.x > y.y && x.x > z.z) { float s = sqrt(max(1.0 + x.x - y.y - z.z, 1e-6)) * 2.0; q = vec4(0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s); }
  else if (y.y > z.z) { float s = sqrt(max(1.0 + y.y - x.x - z.z, 1e-6)) * 2.0; q = vec4((y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s, (z.x - x.z) / s); }
  else { float s = sqrt(max(1.0 + z.z - x.x - y.y, 1e-6)) * 2.0; q = vec4((z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s, (x.y - y.x) / s); }
  return q;
}
float opened(int k) { return smoothstep(0.12, 0.88, clamp(uOpen - float(k), 0.0, 1.0)); }

/** Dust: a few glints far out in the dark. The swarm itself is still in the gift. */
Place dust(uint id) {
  Place c;
  if (id < 1024u) { c.p = vec3(0.0, -1.1, 0.0); c.q = uPose; c.a = vec3(0.0); c.l = 0.0; c.h = 0.5; c.s = 1.0; c.late = 0.0; return c; }
  float r = 5.0 + 34.0 * sqrt(rnd(id, 0u)), a = rnd(id, 1u) * TAU + uFlow * 0.02;
  c.p = vec3(sin(a) * r, ${FLOOR.toFixed(2)} + 0.2 + 16.0 * rnd(id, 2u) * rnd(id, 3u), cos(a) * r);
  c.q = qaxis(normalize(vec3(rnd(id, 4u), rnd(id, 5u), rnd(id, 6u)) - 0.499), uFlow * (0.3 + rnd(id, 7u)) + float(id));
  c.a = vec3(0.022, 0.05, 0.022) * (0.5 + rnd(id, 8u)) * step(float(id), 1724.0);
  c.l = 0.25; c.h = rnd(id, 9u); c.s = 1.0; c.late = rnd(id, 10u);
  return c;
}

/** The fold: one crystal at the middle; every fold that opens makes two of each. The first thousand are the swarm,
 *  the next three its echoes, each larger and farther behind it and turning the other way: they join one by one. */
Place fold(uint all) {
  Place c;
  uint id = all & 1023u, copy = all >> 10u;
  vec3 p = vec3(0.0);
  vec4 q = vec4(0.0, 0.0, 0.0, 1.0);
  float show = 1.0, small = 1.0;
  for (int l = ${FOLDS - 1}; l >= 0; l--) {
    float w = opened(l + 3);
    bool b = ((id >> uint(l + 3)) & 1u) == 1u;
    p.x += uLev[l].y * w;
    if (b) {
      show *= step(0.002, w);
      p.x = -p.x; q.yz = -q.yz;
      if (l > 4) small *= 0.5;
    }
    float t = uLev[l].x * w, cs = cos(t), sn = sin(t);
    float ax = uLev[l].z;
    vec3 n = ax < 0.5 ? vec3(0.0, 0.0, 1.0) : ax < 1.5 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    p = p * cs + cross(n, p) * sn + n * dot(n, p) * (1.0 - cs);
    q = qmul(vec4(n * sin(t * 0.5), cos(t * 0.5)), q);
  }
  // the three that turn it round the middle: two, four, eight
  float w0 = opened(0), w1 = opened(1), w2 = opened(2);
  p.x += uRing * w0;
  float t = PI * 0.5;   // (the first two stand over and under the logo)
  if ((id & 1u) == 1u) { t += PI * w0; show *= step(0.002, w0); }
  if ((id & 2u) == 2u) { t += PI * 0.5 * w1; show *= step(0.002, w1); }
  if ((id & 4u) == 4u) { t += PI * 0.25 * w2; show *= step(0.002, w2); }
  float cs = cos(t), sn = sin(t);
  p.xy = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
  q = qmul(vec4(0.0, 0.0, sin(t * 0.5), cos(t * 0.5)), q);
  p *= vec3(0.80, 0.80, 0.42);
  // the middle stays free for the logo, until the swarm closes over it: what would stand in it is pushed out
  float r2 = dot(p, p);
  p *= sqrt((r2 + 3.2 * w1 * uKeep) / max(r2, 1e-4));
  p *= max(1.0 - 2.5 * (1.0 - uKeep) / max(length(p), 1e-3), 0.12);   // (its rings draw in till they are one ball of crystal)
  float s = uSize * exp2(-0.25 * min(uOpen, 11.0)) * small * show;
  float back = 0.0;
  c.s = 1.0;
  if (copy > 0u) {
    float n = float(copy), w = copy < 4u ? opened(5) * smoothstep(0.30 * n - 0.28, 0.30 * n - 0.06, uTravelled.y + 0.001) : 0.0;
    float t = (copy == 2u ? 2.0 : -2.0) * uSpin * n, cs = cos(t), sn = sin(t);
    p = vec3(cs * p.x - sn * p.y, sn * p.x + cs * p.y, p.z);
    q = qmul(vec4(0.0, 0.0, sin(t * 0.5), cos(t * 0.5)), q);
    p *= 1.0 + (0.4 + 1.6 * n) * w; back = 15.0 * n * w;
    s *= (0.6 + 1.6 * n) * w; c.s = 0.12 + 0.15 * n;
  }
  c.p = qrot(uPose, p) + uFwd * (back - 1.5 * (1.0 - uKeep));   // (closed, more of it stands on our side of the logo)
  c.q = qmul(uPose, q);
  c.a = vec3(1.0, 0.42, 0.42) * s;
  float r = sqrt(r2);
  float w = (r - uWaveAt * 11.0) / 1.3;
  c.l = 0.55 * uWave * exp(-w * w);
  c.h = fract(0.18 + r * 0.10 + 0.05 * float((id >> 5) & 3u));
  c.late = (clamp(r / 9.0, 0.0, 1.0) * 0.6 + 0.4 * rnd(id, 1u)) * opened(3);   // (the first few come at once)
  return c;
}

/** The flower: four rings of eight petals, each petal a curved mosaic of glass tiles. */
Place flower(uint id) {
  Place c;
  uint k = id & 7u, ring = (id >> 3u) & 3u, col = (id >> 5u) & 7u, row = (id >> 8u) & 31u;
  float fr = float(ring) / 3.0;
  float v = (float(row) + 0.5) / 32.0;
  float u = ((float(col) + 0.25 + 0.5 * float(row & 1u)) / 8.0) * 2.0 - 1.0;
  float th = (float(k) + 0.5 * float(ring & 1u)) / 8.0 * TAU + uSpin * (ring % 2u == 0u ? 1.0 : -0.6);
  float breath = sin(uFlow * 0.22 + fr * 2.6) * 0.07 + sin(uFlow * 0.31 + float(k) * 2.4 + fr * 5.0) * 0.035;
  float more = uBlooms, phi = mix(1.2, 0.02, fr) + breath - 0.10 * more + uBud * mix(0.12, 0.85, fr);
  float len = mix(3.6, 10.5, fr) * uGrow, r0 = 0.9 + 0.7 * fr, wide = mix(0.95, 2.35, fr) * uGrow;
  float kap = mix(0.35, 0.95, fr) + 0.15 * sin(uFlow * 0.17 + fr * 4.0);
  float ph = phi + kap * v;
  float r = r0 + len / kap * (sin(ph) - sin(phi)), y = len / kap * (cos(phi) - cos(ph));
  vec3 R = vec3(sin(th), 0.0, cos(th)), S = vec3(cos(th), 0.0, -sin(th)), Y = vec3(0.0, 1.0, 0.0);
  vec3 T = R * cos(ph) + Y * sin(ph), N = -R * sin(ph) + Y * cos(ph);
  float w = wide * 2.1 * pow(v, 0.55) * pow(1.0 - v, 0.62);
  float cup = 0.34, tilt = atan(2.0 * cup * u);
  c.p = R * r + Y * (y - 1.7) + S * u * w + N * cup * u * u * w;
  vec3 Sx = S * cos(tilt) + N * sin(tilt), Nx = -S * sin(tilt) + N * cos(tilt);
  c.q = qbasis(Sx, Nx, cross(Sx, Nx));
  c.a = vec3(max(w / 8.0, 0.012) * 0.97, 0.035, len / 32.0 * 0.97);
  // a slow light runs along the petals
  float run = fract(uFlow * 0.045 + fr * 0.37 + float(k) * 0.125);
  float g = (v - run * 1.4 + 0.2) / 0.12;
  float brim = max(smoothstep(0.80, 0.97, abs(u)), smoothstep(0.90, 0.99, v));
  // the petals wake one after another: a few are lit, the rest rest; more and more towards the end
  float wake = 0.5 + 0.5 * sin(uFlow * 0.15 + TAU * fract(float(k) * 0.375 + fr * 1.31));
  wake = mix(wake * wake * wake, 1.0, 0.55 * uTravelled.x);
  c.l = 0.5 * exp(-g * g) * (1.0 - v * 0.5) * wake + brim * (0.05 + 0.20 * wake);
  c.h = fract(0.10 + fr * 0.45 + v * 0.40 + 0.37 * more);
  c.s = (0.20 + 1.05 * wake) * mix(0.45, 1.0, smoothstep(0.0, 0.55, v)) * mix(0.75, 1.0, abs(u)) + brim * 0.25;
  c.late = v * 0.55 + fr * 0.2 + 0.25 * rnd(id, 1u);
  return c;
}

/** The burst: they fly out of the gift as it opens. */
Place burst(uint id) {
  Place c;
  float z = rnd(id, 0u) * 1.5 - 0.5, a = rnd(id, 1u) * TAU, s = sqrt(max(1.0 - z * z, 0.0));
  vec3 d = vec3(s * cos(a), z, s * sin(a));
  float far = mix(5.0, 24.0, pow(rnd(id, 2u), 1.6)) * (1.0 + 0.3 * step(10.0, uBays));
  float t = max(uBurst, 0.0);
  c.p = d * far * (1.0 - exp(-t * 0.95)) + vec3(0.0, -0.012 * t * t, 0.0);
  c.p.y = max(c.p.y, ${(FLOOR + 0.05).toFixed(2)} + 0.12 * rnd(id, 3u));
  c.q = qaxis(normalize(vec3(rnd(id, 4u), rnd(id, 5u), rnd(id, 6u)) - 0.499), t * (2.2 - 1.2 * exp(-t * 0.3)) * (rnd(id, 7u) - 0.5) * 3.0 + float(id));
  float sz = mix(0.05, 0.42, pow(rnd(id, 8u), 5.0));
  c.a = vec3(0.45, 1.0, 0.45) * sz * step(rnd(id, 9u), 0.55);
  c.l = 1.6 * exp(-t * 0.8);
  c.h = rnd(id, 10u); c.s = 0.75; c.late = rnd(id, 11u);
  return c;
}

/** The palace: a round hall of arches under a dome with an open eye, every stone a crystal, dark, with one great figure
 *  of light in it at a time; and behind the logo a star of long crystals that turns a step on every beat. */
Place palace(uint id) {
  Place c;
  float step1 = floor(uClock) + 1.0 - pow(max(1.0 - fract(uClock), 0.0), 4.0);
  if (id >= 7168u) {
    uint n = id - 7168u;
    // three rings of them: the star is the first; as the rosette closes all three draw in and come before the logo, each
    // ring a little behind the one inside it, and it turns on with the beat, every other ring the other way
    uint ring = n / 32u;
    float g = float(ring), a = (float(n) + 0.5 * step1 * (ring == 1u ? -1.0 : 1.0) + 0.5 * g) / 32.0 * TAU;
    float shut = clamp(uRose * 1.5 - 0.25 * g, 0.0, 1.0);
    shut *= shut * (3.0 - 2.0 * shut);
    float far = mix(n % 2u == 0u ? 3.9 : 3.5, 0.80 + 0.58 * g, shut);
    vec3 r = uRight * cos(a) + uUp * sin(a), t = uUp * cos(a) - uRight * sin(a);
    c.p = uHeartAt + r * far + uFwd * mix(1.4, -1.55 + 0.42 * g, shut);
    // (they lean back like the petals of a daisy: each takes the light of the room in its own way)
    r = r * cos(0.5 * shut) + uFwd * sin(0.5 * shut);
    c.q = qbasis(r, t, cross(r, t));
    vec3 open = ring == 0u ? vec3(n % 2u == 0u ? 0.95 : 0.50, 0.15, 0.15) : vec3(0.0);
    c.a = ring < 3u ? mix(open, vec3(0.85, 0.10 + 0.07 * g, 0.12), shut) : vec3(0.0);
    c.l = uWave * mix(0.25, 0.05, shut); c.h = 0.35 + 0.22 * g * shut; c.s = mix(0.9, (n % 2u == 0u ? 0.62 : 0.20) - 0.06 * g, shut); c.late = 0.9;   // (dark glass, lit at its edges: it covers a bright word and may not be brighter)
    return c;
  }
  uint col = id & 127u, tier = id >> 7u;
  float th = (float(col) + 0.5 * float(tier & 1u)) / 128.0 * TAU + uSpin * 0.0;
  float v = (float(tier) + 0.5) / 56.0, bays = uBays;
  const float RAD = 13.0, WALL = 7.0, RISE = 11.0;
  float s = v * (WALL + 16.0);
  float ax = abs(fract(th * bays / TAU + 0.5) - 0.5) * 2.0;   // 0 in the middle of an arch, 1 on a pillar
  float r, y; vec3 T2; float up;
  if (s < WALL) { r = RAD; y = s; up = 1.5708; }
  else { up = 1.5708 + (s - WALL) / 19.0 * 1.45; r = RAD * sin(up); y = WALL - RISE * cos(up); }
  vec3 R = vec3(sin(th), 0.0, cos(th)), S = vec3(cos(th), 0.0, -sin(th)), Y = vec3(0.0, 1.0, 0.0);
  vec3 N = s < WALL ? -R : normalize(-R * sin(up) + Y * cos(up));  // into the hall
  // the dome unfolds, till the palace stands open to the stars like a crown
  if (s > WALL && uTravelled.z > 0.0) {
    float t = (s - WALL) / 16.0, o = uTravelled.z;
    o = o * o * (3.0 - 2.0 * o);
    r = mix(r, RAD + 1.5 * t + 7.0 * t * t, o);
    y = mix(y, WALL + 9.5 * t - 2.0 * t * t, o);
    N = mix(N, -R * (0.85 - 0.45 * t) + Y * (0.35 + 0.55 * t), o);
    N /= max(length(N), 1e-3);
  }
  vec3 T = normalize(cross(S, N));
  float arch = WALL * 0.97 * sqrt(max(1.0 - pow(ax / 0.70, 2.4), 0.0));
  float inside = s < WALL ? smoothstep(-0.3, 0.3, arch - y) : 0.0;
  float rib = smoothstep(0.72, 0.98, ax);
  // the pattern: two waves that cross, on a wall folded eight ways; it is another one on every beat
  float a1 = sin(PI * (ax * uPat.x + v * uPat.y)), a2 = sin(PI * (ax * uPat.z - v * uPat.w));
  float k = smoothstep(-0.1, 0.9, a1 * a2);
  float dome = smoothstep(WALL - 1.0, WALL + 1.0, s);
  // the great figure of light: the arches, rings that climb a step a beat, the ribs' star, the crossing waves
  float hoop = s < WALL + 0.4 && ax < 0.74 ? exp(-abs(arch - y) * 2.6) : 0.0;
  float climb = fract(v * 2.5 - 0.25 * step1), ring = smoothstep(0.0, 0.05, climb) * (1.0 - smoothstep(0.20, 0.25, climb)) * (1.0 - inside);
  float spine = smoothstep(0.84, 0.94, ax) * smoothstep(0.5, 2.0, s);
  float figure = clamp(hoop * uFig.x + ring * uFig.y + spine * uFig.z + k * dome * uFig.w, 0.0, 1.0);
  float outby = 0.2 + rib * 1.5 + k * 1.0 * (0.4 + 0.6 * dome) + figure * 0.5 - inside * 2.6;
  c.p = R * r + Y * (y + ${FLOOR.toFixed(2)}) + N * outby;
  float round = max(r, 0.6) / RAD;
  float hx = RAD * TAU / 128.0 * 0.5 * round, hy = 23.0 / 56.0;
  c.q = qmul(qbasis(S, N, cross(S, N)), qaxis(vec3(0.0, 1.0, 0.0), k * PI * 0.5 * dome));
  c.a = vec3(hx * 0.98, mix(0.14, 0.62, k) + rib * 0.15, hy * 0.98);
  // on the beat the scattered stones fall back into place
  c.p += (vec3(rnd(id, 0u), rnd(id, 1u), rnd(id, 2u)) - 0.5) * uScatter * (0.4 + k) + N * uScatter * 0.7 * k;
  float g = (v - uWaveAt * 1.25) / 0.09;
  c.l = uWave * 0.35 * exp(-g * g) + figure * (0.45 + 0.35 * uWave);
  c.h = clamp(mix(0.10 + 0.12 * k + 0.10 * v, 0.55, figure), 0.0, 1.0);
  c.s = (0.20 + 0.14 * k + 0.12 * rib) * mix(1.0, 0.45, inside) + figure * 0.95;
  c.late = v * 0.72 + 0.28 * rnd(id, 3u);
  return c;
}

/** What is left: twelve great crystals, each with its splinters. */
Place few(uint id) {
  Place c;
  uint g = id % 12u, n = id / 12u;
  float fg = float(g);
  float a = fg / 12.0 * TAU + uFlow * 0.035 * (g % 2u == 0u ? 1.0 : 0.8), r = 5.4 + 2.6 * rnd(g, 1u) + (g % 2u == 0u ? 0.0 : 2.2);
  vec3 at = vec3(sin(a) * r, 0.35 + 1.5 * sin(fg * 2.4 + uFlow * 0.06) * (0.5 + 0.5 * rnd(g, 2u)), cos(a) * r);
  vec4 q = qmul(qaxis(vec3(0.0, 1.0, 0.0), uFlow * (0.10 + 0.08 * rnd(g, 3u)) + fg), qaxis(normalize(vec3(rnd(g, 4u) - 0.5, 0.0, rnd(g, 5u) - 0.501)), 0.45 * rnd(g, 6u)));
  float big = mix(0.72, 1.15, rnd(g, 7u));
  c.q = q;
  if (n == 0u) { c.p = at; c.a = vec3(0.50, 1.35, 0.50) * big; }
  else {
    float t = rnd(id, 1u) * TAU, h = rnd(id, 2u) * 2.0 - 1.0, d = 0.75 + 1.3 * pow(rnd(id, 3u), 2.0);
    c.p = at + qrot(q, vec3(cos(t + uFlow * 0.05) * d * big, h * 1.5 * big, sin(t + uFlow * 0.05) * d * big));
    c.q = qmul(q, qaxis(vec3(0.0, 0.0, 1.0), (rnd(id, 4u) - 0.5) * 1.6));
    c.a = vec3(0.4, 1.0, 0.4) * mix(0.03, 0.13, pow(rnd(id, 5u), 3.0)) * step(float(n), 34.0);
  }
  // each kick lights the next of them
  float turn = mod(fg * 5.0 - floor(uClock), 12.0);
  c.l = (turn < 0.5 ? 0.5 : 0.0) * uWave;
  c.h = fract(0.2 + 0.45 * rnd(g, 8u) + 0.2 * float(n == 0u)); c.s = 1.0;
  c.late = clamp(rnd(id, 6u) * 0.8 + 0.2 * rnd(g, 9u), 0.0, 1.0);
  return c;
}

Place stand(float form, uint id) {
  if (form < 0.5) return dust(id);
  if (form < 1.5) return fold(id);
  if (form < 2.5) return flower(id);
  if (form < 3.5) return burst(id);
  if (form < 4.5) return palace(id);
  return few(id);
}
/** On the way from one place to another, each crystal in its own time. */
Place pass(Place a, Place b, float s) {
  if (s <= 0.0) return a;
  if (s >= 1.0) return b;
  float m = clamp(s * 1.7 - 0.7 * b.late, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  Place c;
  c.p = mix(a.p, b.p, m);
  float turn = 1.1 * m * (1.0 - m) * 4.0 * (0.4 + 0.6 * b.late), cs = cos(turn), sn = sin(turn);
  c.p.xz = vec2(cs * c.p.x + sn * c.p.z, cs * c.p.z - sn * c.p.x);
  vec4 q = mix(a.q, dot(a.q, b.q) < 0.0 ? -b.q : b.q, m);
  c.q = q / max(length(q), 1e-4);
  c.a = mix(a.a, b.a, m);
  c.l = mix(a.l, b.l, m) + m * (1.0 - m) * 0.5;
  c.h = mix(a.h, b.h, m); c.s = mix(a.s, b.s, m);
  c.late = b.late;
  return c;
}

void main() {
  uint id = uint(gl_FragCoord.x) + uint(gl_FragCoord.y) * ${PW}u;
  Place c = stand(uForm.x, id);
  if (uPass.x > 0.0) c = pass(c, stand(uForm.y, id), uPass.x);
  if (uPass.y > 0.0) c = pass(c, stand(uForm.z, id), uPass.y);
  if (uPass.z > 0.0) c = pass(c, stand(uForm.w, id), uPass.z);
  if (uAway > 0.0) {
    float m = clamp(uAway * 1.6 - 0.6 * rnd(id, 12u), 0.0, 1.0);
    m = m * m * (3.0 - 2.0 * m);
    c.p = mix(c.p, vec3(0.0, -0.2, 0.0), m);
    // (round the line of sight: they draw in from all sides, and none sweeps past the lens)
    float turn = 1.8 * m, cs = cos(turn), sn = sin(turn);
    c.p = c.p * cs + cross(uFwd, c.p) * sn + uFwd * dot(uFwd, c.p) * (1.0 - cs);
    c.a *= 1.0 - smoothstep(0.55, 1.0, m);
    c.l += 0.8 * m * (1.0 - m);
  }
  // where the story keeps them clear, nothing stands between the room and the letters; and nothing sits on the lens
  vec3 d = c.p - uEye;
  float z = dot(d, uFwd), big = max(c.a.x, max(c.a.y, c.a.z));
  if (z > 0.05 && z < uGate.z + 0.6) {
    float k = uGate.z / z;
    vec2 h = vec2(dot(d, uRight), dot(d, uUp)) * k - uGateAt;
    float e = (length(h / max(uGate.xy * vec2(1.25, 1.9) * uKeep, vec2(1e-3))) - 1.0) * uGate.y * 1.9;   // (an oval round them: a square hole would show; it closes from its rim inwards)
    c.a *= smoothstep(big * k * 0.45, big * k * 0.8 + 0.25, e);
  }
  // behind them it is darker, so that they can be read on the busiest wall
  if (z > uGate.z - 0.6) {
    vec2 h = vec2(dot(d, uRight), dot(d, uUp)) * uGate.z / z - uGateAt;
    float dark = uGate.w * (1.0 - smoothstep(0.7, 1.9, length(h / (uGate.xy + 0.35 * uGate.x + 0.2))));
    c.s *= 1.0 - dark; c.l *= 1.0 - 0.8 * dark;
  }
  // and what is much nearer than they are is held back too: the letters are the brightest thing
  float near = mix(0.40, 1.0, smoothstep(0.30, 0.85, z / uGate.z));
  c.s *= near; c.l *= near;
  c.a *= smoothstep(0.5 + big, 1.6 + big * 2.0, z) + step(z, -big * 2.0);
  oPos = vec4(c.p, c.l);
  oRot = c.q;
  oAxes = vec4(c.a, clamp(c.h, 0.0, 1.0) + 2.0 * floor(clamp(c.s, 0.0, 2.0) * 32.0));   // two numbers in one
}`;

// ---------------------------------------------------------------------------------------------------------------
// The crystals
// ---------------------------------------------------------------------------------------------------------------
const CRYSTAL_VS = /* glsl */ `
uniform highp sampler2D tPos, tRot, tAxes;
uniform float uMirror;     // 1: drawn as the floor's mirror sees it
attribute vec3 aFace;      // which of its eight faces
attribute float aCorner;
attribute float aId;
varying vec3 vL, vW, vEyeL, vInv, vFace, vBary;
varying vec4 vQ, vI;
${QUAT}
void main() {
  int id = int(aId + 0.5);
  ivec2 at = ivec2(id % ${PW}, id / ${PW});
  vec4 P = texelFetch(tPos, at, 0), q = texelFetch(tRot, at, 0), A = texelFetch(tAxes, at, 0);
  vec3 ax = max(A.xyz, vec3(1e-4));
  vec3 l = position * ax;
  vec3 w = P.xyz + qrot(q, l);
  vec3 eye = cameraPosition;
  if (uMirror > 0.5) eye.y = ${(2 * FLOOR).toFixed(2)} - eye.y;
  vL = l; vW = w; vEyeL = qrot(qinv(q), eye - P.xyz); vInv = 1.0 / ax; vFace = aFace; vQ = q;
  vBary = vec3(aCorner < 0.5 ? 1.0 : 0.0, aCorner > 0.5 && aCorner < 1.5 ? 1.0 : 0.0, aCorner > 1.5 ? 1.0 : 0.0);
  float shade = floor(A.w * 0.5);
  vI = vec4(P.w, A.w - 2.0 * shade, shade / 32.0, max(ax.x, max(ax.y, ax.z)));
  vec3 g = w;
  if (uMirror > 0.5) g.y = ${(2 * FLOOR).toFixed(2)} - g.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 1.0);
  if (max(A.x, max(A.y, A.z)) < 0.002 || (uMirror > 0.5 && w.y < ${FLOOR.toFixed(2)})) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const CRYSTAL_FS = /* glsl */ `
varying vec3 vL, vW, vEyeL, vInv, vFace, vBary;
varying vec4 vQ, vI;
uniform sampler2D tBehind;
uniform float uGlass, uRainbow, uEdge, uGlow, uPulse, uFar, uVeil, uThru;
uniform vec2 uView;
${QUAT}
${LIGHT}
/** How far from inside an octahedron to its side, and which side. */
float leave(vec3 p, vec3 d, vec3 inv, out vec3 n) {
  float best = 1e6;
  n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < 4; i++) {
    vec3 s = vec3(1.0, (i & 1) == 0 ? 1.0 : -1.0, (i & 2) == 0 ? 1.0 : -1.0) * inv;
    float dn = dot(s, d);
    if (abs(dn) < 1e-5) continue;
    float g = dn > 0.0 ? 1.0 : -1.0;
    float t = max((g - dot(s, p)) / dn, 0.0);
    if (t < best) { best = t; n = s * g; }
  }
  n /= max(length(n), 1e-5);
  return best;
}
float schlick(float c, float f0) { float m = clamp(1.0 - c, 0.0, 1.0); float m2 = m * m; return f0 + (1.0 - f0) * m2 * m2 * m; }
vec3 lit(vec3 dl, vec3 at) {
  vec3 d = qrot(vQ, dl);
  vec3 h = uHeartAt - at;
  float b = max(dot(d, h) / max(length(h), 1e-3), 0.0);
  b *= b; b *= b; b *= b; b *= b;
  return room(d) + uKA * uHeart * b * 2.5;
}
void main() {
  vec4 Q = vQ / max(length(vQ), 1e-4);
  vec3 inv = vInv, N = vFace * inv;
  N /= max(length(N), 1e-5);
  vec3 V = vL - vEyeL;
  float far = max(length(V), 1e-3);
  V /= far;
  vec3 tint = tintOf(vI.y);
  vec3 pure = tint / max(max(tint.r, max(tint.g, tint.b)), 1e-3);
  float c = max(-dot(V, N), 0.0);
  vec3 col = vec3(0.0);
  // the edges, a line about a pixel and a half wide
  vec3 bw = max(fwidth(vBary), vec3(1e-5));
  vec3 bd = vBary / bw;
  float ed = min(bd.x, min(bd.y, bd.z));
  float line = (1.0 - smoothstep(0.4, 1.7, ed)) * (1.0 - smoothstep(0.05, 0.22, max(bw.x, max(bw.y, bw.z))));  // (a far one would be all line)
  float soft = 1.0 - smoothstep(0.0, 0.16, min(vBary.x, min(vBary.y, vBary.z)));
#ifdef PLAIN
  float F = schlick(c, 0.12);
  vec3 R = reflect(V, N);
  col = lit(R, vW) * (0.25 + 0.75 * F) + tint * (0.05 + 0.10 * c) + tint * soft * 0.12;
#else
  if (uGlass < 0.999) {
    float F = schlick(c, 0.13);
    col = lit(reflect(V, N), vW) * F;
    vec3 p = vL, t = refract(V, N, 1.0 / 1.75);
    float w = 1.0 - F, path = 0.0;
    for (int i = 0; i < 3; i++) {
      vec3 n;
      float L = leave(p, t, inv, n);
      p += t * L; path += L;
      float ci = max(dot(t, n), 0.0), k = 1.0 - 1.75 * 1.75 * (1.0 - ci * ci);
      vec3 body = exp(-(1.0 - pure) * path * 0.9 / max(vI.w, 0.05));
      if (k > 0.0) {
        float Fi = schlick(sqrt(k), 0.13);
        vec3 o = 1.75 * t - (1.75 * ci - sqrt(k)) * n;
        o /= max(length(o), 1e-4);
        // the light leaves split into its colours: three ways out, a little apart
        vec3 b = (o - t) * 0.22;
        vec3 o1 = o + b, o3 = o - b;
        float e1 = dot(lit(o1, vW), vec3(0.4)), e2 = dot(lit(o, vW), vec3(0.4)), e3 = dot(lit(o3, vW), vec3(0.4));
        col += (uKA * e1 + uKB * 1.3 * e2 + uKC * 1.8 * e3) * w * (1.0 - Fi) * body * mix(vec3(1.0), pure, 0.45);
        w *= Fi;
      }
      t = reflect(t, n);
    }
    col += lit(t, vW) * w * exp(-(1.0 - pure) * path * 0.9 / max(vI.w, 0.05)) * 0.6;
    col += tint * 0.03;
  }
  if (uGlass > 0.001) {
    // a pane: it shows what is behind it, bent and split, and a film of slow colours over it
    vec3 Nw = qrot(Q, N);
    vec2 bend = (viewMatrix * vec4(Nw, 0.0)).xy * mix(0.075, 0.032, uThru);   // (with a word behind it, it is bent no further than that it can be told)
    vec2 uv = gl_FragCoord.xy / uView;
    float b1 = dot(texture2D(tBehind, uv - bend * 0.8).rgb, vec3(0.45)), b3 = dot(texture2D(tBehind, uv - bend * 1.35).rgb, vec3(0.45));
    vec3 b2 = texture2D(tBehind, uv - bend).rgb;
    vec3 thru = b2 * 0.55 + (uKA * b1 + uKC * 1.6 * b3) * 0.45;
    float F = schlick(c, 0.07);
    float film = 1.6 * (1.0 - c) + vI.y * 1.7 + dot(vW, vec3(0.045, 0.07, 0.03)) + uTime * 0.035;
    // (the palette's own colours, and as on opal a little of every other)
    vec3 opal = 0.5 + 0.5 * cos(TAU * (vec3(0.0, 0.33, 0.67) + film * 1.3));
    vec3 rain = spectrum(abs(fract(film) * 2.0 - 1.0)) + opal * opal * 0.20;
    vec3 g = thru * mix(vec3(1.0), pure, 0.45) * 0.8 + lit(reflect(V, N), vW) * F * 1.2
           + rain * uRainbow * (0.06 + 0.75 * F + 0.10 * soft);
    col = mix(col, g, uGlass);
  }
#endif
  // the logo is a lamp: what is near it is lit by it, on the side that looks at it
  vec3 hd = uHeartAt - vW;
  float h2 = dot(hd, hd), face = max(dot(qrot(Q, N), hd) / sqrt(max(h2, 1e-3)), 0.0);
  col += (tint * 0.75 + uKA * 0.35) * uHeart * (0.2 + 0.8 * face) / (1.0 + 0.30 * h2);
  col *= vI.z;
  col += mix(tint, uKA, 0.5) * line * uEdge * (0.55 + 0.6 * uPulse) * min(vI.z, 1.0);
  col += (tint * 0.8 + uKA * 0.35) * vI.x * (0.5 + 1.2 * soft) * uGlow;
  col *= exp(-max(far - 9.0, 0.0) * uFar);
#ifdef BEHIND
  col *= uVeil;
#endif
  gl_FragColor = vec4(min(col, vec3(9.0)), 1.0);
}`;

// ---------------------------------------------------------------------------------------------------------------
// The dark round it: stars and a slow nebula (kept from the port)
// ---------------------------------------------------------------------------------------------------------------
const SKY_VS = /* glsl */ `
varying vec3 vD;
void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FS = /* glsl */ `
varying vec3 vD;
uniform float uStars, uNebula;
${LIGHT}
void main() {
  vec3 d = vD / max(length(vD), 1e-4);
  vec2 hz = dot(d.xz, d.xz) > 1e-12 ? d.xz : vec2(1.0, 0.0);
  float az = atan(hz.y, hz.x) / TAU + 0.5, el = asin(clamp(d.y, -1.0, 1.0));
  vec2 np = vec2(az * 16.0 + uTime * 0.006, el * 3.5);
  float per = 16.0, nb = 0.0, amp = 0.55;
  for (int o = 0; o < 4; o++) {
    vec2 i0 = floor(np), f0 = fract(np);
    f0 = f0 * f0 * (3.0 - 2.0 * f0);
    float xa = mod(i0.x, per), xb = mod(i0.x + 1.0, per);
    nb += amp * mix(mix(hash21(vec2(xa, i0.y)), hash21(vec2(xb, i0.y)), f0.x),
                    mix(hash21(vec2(xa, i0.y + 1.0)), hash21(vec2(xb, i0.y + 1.0)), f0.x), f0.y);
    np = np * 2.0 + vec2(0.0, 3.1); per *= 2.0; amp *= 0.5;
  }
  nb = smoothstep(0.42, 0.95, nb);
  vec3 col = mix(uKC, uKB, nb) * nb * nb * 0.16 * uNebula;
  vec2 sq = vec2(az * 420.0, el * 66.0), id = floor(sq), fs = fract(sq) - 0.5;
  id.x = mod(id.x, 420.0);
  float h = hash21(id);
  vec2 o = vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5;
  o.x *= 1.0; fs.x *= max(cos(el), 0.05);
  float star = (1.0 - smoothstep(0.0, 0.17, length(fs - o * vec2(0.6 * max(cos(el), 0.05), 0.6)))) * step(0.965, h);
  col += mix(uKA, vec3(1.0), 0.4) * star * uStars * (0.35 + 0.25 * sin(uTime * 1.7 + h * 500.0) + 0.5 * uHigh) * (h - 0.955) * 22.0;
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------------------------------------------------------
// The floor: a black mirror
// ---------------------------------------------------------------------------------------------------------------
const FLOOR_VS = /* glsl */ `
varying vec3 vW;
void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FLOOR_FS = /* glsl */ `
varying vec3 vW;
uniform sampler2D tMirror;
uniform vec2 uView;
uniform float uFloor, uPulse, uRipple, uImpact, uSeam, uBladeLight;
uniform vec4 uGift;
${LIGHT}
void main() {
  vec3 V = vW - cameraPosition;
  float far = max(length(V), 1e-3);
  V /= far;
  float r = length(vW.xz);
  // a ring runs out over it from under the middle on every kick
  float x = r - uPhase * 7.0, ring = exp(-x * x * 1.6) * uRipple * (1.0 - uPhase) * exp(-r * 0.12);
  vec2 uv = gl_FragCoord.xy / uView;
  float wob = ring * sin(x * 5.0) * 0.007 + 0.0012 * sin(vW.x * 3.1 + uTime * 0.7) * sin(vW.z * 2.7 - uTime * 0.6);
  uv.y += wob;
  float blur = 0.0016 + 0.004 * smoothstep(4.0, 30.0, far);
  vec3 m = texture2D(tMirror, uv).rgb * 0.4 + texture2D(tMirror, uv + vec2(0.0, blur)).rgb * 0.2 + texture2D(tMirror, uv - vec2(0.0, blur)).rgb * 0.2
         + texture2D(tMirror, uv + vec2(blur, 0.0) * 0.5).rgb * 0.1 + texture2D(tMirror, uv - vec2(blur, 0.0) * 0.5).rgb * 0.1;
  float g = clamp(1.0 + V.y, 0.0, 1.0);
  float F = 0.22 + 0.78 * g * g * g;
  vec3 col = m * F * 0.62 * exp(-max(far - 16.0, 0.0) * 0.03);
  col += (uKB * 0.5 + uKA * 0.2) * ring * 0.10;
  // the light from the gift's edges, lying on it: four rays that turn with it
  float a4 = atan(vW.x, vW.z) - uGift.w - 0.7853982, q4 = a4 / 1.5707963, side = mod(floor(q4 + 0.5), 4.0);
  float off4 = (fract(q4 + 0.5) - 0.5) * 1.5707963 * r, from = r - 1.41421 * uGift.x;
  col += mix(uKB, uKA, 0.5) * exp(-off4 * off4 * 14.0) * smoothstep(-0.2, 0.3, from) * exp(-max(from, 0.0) * 0.28) * smoothstep(side - 0.4, side + 0.6, uSeam) * uBladeLight * (0.25 + 0.35 * uPulse);
  // the four sides hit the floor: one ring runs out from them
  float y = r - 4.0 - uImpact * 6.5, hit = step(0.0, uImpact) * exp(-y * y * (y > 0.0 ? 9.0 : 0.7)) * exp(-uImpact * 0.75);
  col += mix(uKB, uKA, 0.6) * hit * 0.8;
  float a = uFloor * (1.0 - smoothstep(26.0, 44.0, r));
  gl_FragColor = vec4(col * a, a);
}`;

// ---------------------------------------------------------------------------------------------------------------
// The gift: a pyramid of black glass, its four sides hinged at the floor
// ---------------------------------------------------------------------------------------------------------------
const TALL = 1.30;                                   // its height, for a half side of 1
const GIFT_VS = /* glsl */ `
uniform vec4 uGift;       // scale, height of its floor, how far it is open, its turn
uniform float uMirror;
varying vec3 vW, vN; varying vec2 vS; varying float vSide;
void main() {
  // position: along the edge -1..1, up the side 0..1, which side
  float f = position.z * 1.5707963 + uGift.w;
  vec3 D = vec3(sin(f), 0.0, cos(f)), E = vec3(cos(f), 0.0, -sin(f)), Y = vec3(0.0, 1.0, 0.0);
  float L = ${Math.hypot(1, TALL).toFixed(5)}, shut = ${Math.atan2(TALL, -1).toFixed(5)};
  float a = shut * (1.0 - uGift.z);
  vec3 up = D * cos(a) + Y * sin(a);
  vec3 p = D + E * position.x * (1.0 - position.y) + up * L * position.y;
  vN = cross(E, up);
  if (position.z > 3.5) { float t = uGift.w, cs = cos(t), sn = sin(t); p = vec3(cs * position.x + sn * position.y, 0.0, cs * position.y - sn * position.x); vN = Y; }   // its floor
  vS = position.xy; vSide = position.z;
  vW = p * uGift.x + vec3(0.0, uGift.y, 0.0);
  vec3 g = vW;
  if (uMirror > 0.5) g.y = ${(2 * FLOOR).toFixed(2)} - g.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 1.0);
}`;
const GIFT_FS = /* glsl */ `
varying vec3 vW, vN; varying vec2 vS; varying float vSide;
uniform vec4 uGift, uGate;
uniform vec2 uGateAt;
uniform vec3 uRight, uUp, uFwd;
uniform float uEtch, uSeam, uGiftDark, uPulse, uMirror, uGiftShow, uClock, uCharge, uShut;   // uCharge: how full of light it is; uShut: how far its glass hides what is in it
${LIGHT}
// (open, it lies on the mirror: its floor is clear then and its sides are thin)
void main() {
  vec3 eye = cameraPosition;
  if (uMirror > 0.5) eye.y = ${(2 * FLOOR).toFixed(2)} - eye.y;
  vec3 V = vW - eye;
  V /= max(length(V), 1e-3);
  vec3 N = vN / max(length(vN), 1e-4);
  bool away = dot(N, V) > 0.0;   // (a side that looks from us: we see it from within)
  if (away) N = -N;
  float c = max(-dot(N, V), 0.0), m = 1.0 - c, F = 0.06 + 0.94 * m * m * m * m * m;
  vec3 glass = room(reflect(V, N)) * (F + 0.05) + uKC * 0.012;
  float a = mix(0.62, 0.97, uGiftDark);
  vec3 glow = vec3(0.0);
  if (vSide < 3.5) {
    // the side, cut into triangles, and those into triangles: the lines of light in it
    vec3 b = vec3(0.5 * (1.0 - vS.y - vS.x), 0.5 * (1.0 - vS.y + vS.x), vS.y);   // (vS.x runs to 0 at the top)
    vec3 w = max(fwidth(b), vec3(1e-5));
    float edge = min(b.x / w.x, min(b.y / w.y, b.z / w.z));
    float rim = 1.0 - smoothstep(0.8, 2.4, edge);
    // the edges open one after another
    float side = b.x < b.y ? vSide : vSide + 1.0;        // which of the four slanting edges is the nearer
    float slant = min(b.x, b.y) < b.z ? smoothstep(side - 0.4, side + 0.6, uSeam) : smoothstep(3.6, 4.6, uSeam);
    float near = min(b.x, min(b.y, b.z));
    glow += mix(uKA, vec3(1.0), 0.35) * (rim * 2.4 + 0.30 * exp(-near * 46.0)) * slant * (1.0 - 0.6 * uGift.z);
    float path = vSide * 7.0 + 1.0, scale = 1.0;   // which of the triangles this is
    vec3 t = b;
    for (int i = 0; i < 6; i++) {
      float on = smoothstep(float(i), float(i) + 1.0, uEtch);
      t *= 2.0; scale *= 2.0;
      vec3 e;
      bool hole = false;
      if (t.x > 1.0) { t.x -= 1.0; path = path * 3.0 + 1.0; } else if (t.y > 1.0) { t.y -= 1.0; path = path * 3.0 + 2.0; } else if (t.z > 1.0) { t.z -= 1.0; path = path * 3.0; } else { hole = true; t = 1.0 - t; }
      e = t / (w * scale);
      on *= 1.0 - smoothstep(0.10, 0.28, max(w.x, max(w.y, w.z)) * scale);   // (of a few pixels only it would be noise)
      float ln = 1.0 - smoothstep(0.5, 1.8, min(e.x, min(e.y, e.z)));
      float thin = 1.0 / (1.0 + 0.55 * float(i));
      glow += mix(uKB, uKA, thin * 0.6) * ln * on * thin * 0.95 * (1.0 - 0.5 * uGift.z);
      if (hole) {
        // the middle ones are panes: a faint light in them, another one on every beat
        float who = hash11(path + 0.37 * float(i));
        float up = step(0.62, fract(who + floor(uClock) * 0.381));
        glow += tintOf(fract(0.3 + 0.17 * float(i) + who * 0.3)) * on * (0.05 + 0.30 * uGift.z * up + 0.35 * up * (1.0 - uPhase) * uPulse + uCharge * (0.10 + 0.75 * up)) * (1.0 - smoothstep(0.0, 0.45, min(t.x, min(t.y, t.z))) * 0.6);
        break;
      }
    }
  } else {
    vec2 e = (1.0 - abs(vS)) / max(fwidth(vS), vec2(1e-5));
    glow += uKA * (1.0 - smoothstep(0.8, 2.4, min(e.x, e.y))) * smoothstep(3.6, 4.6, uSeam) * 1.6;
    a *= 0.5 - 0.44 * uGift.z;
    glass *= 0.06;
  }
  // black glass: nobody sees into it, nor through it to its far sides
  if (vSide < 3.5) { if (away) { a *= 1.0 - uShut; glass *= 1.0 - uShut; glow *= 1.0 - 0.85 * uShut; } else a = mix(a, 1.0, uShut); }
  glass *= 1.0 - 0.82 * uGift.z;
  float low = 1.0 - clamp(length(vW - vec3(0.0, uGift.y + 0.45 * uGift.x, 0.0)) / max(uGift.x * 1.5, 1e-3), 0.0, 1.0);
  glow += mix(uKA, vec3(1.0), 0.3) * uCharge * low * low * 0.6;
  // where it is not shut the glass is clear before the letters: the small light inside it is to be read
  if (uMirror < 0.5) {
    vec3 d = vW - cameraPosition;
    float z = dot(d, uFwd);
    vec2 h = vec2(dot(d, uRight), dot(d, uUp)) * uGate.z / max(z, 0.1) - uGateAt;
    // (a soft oval, wider than they are: its rim is not to be seen)
    float clear = (1.0 - smoothstep(0.55, 2.1, length(h / max(uGate.xy * vec2(1.0, 2.4), vec2(1e-3))))) * (1.0 - clamp(uGift.z, 0.0, 1.0)) * (1.0 - uShut);
    glow *= 1.0 - 0.90 * clear; glass *= 1.0 - 0.80 * clear; a *= 1.0 - 0.90 * clear;
  }
  vec3 col = glass + glow * (0.75 + 0.55 * uPulse);
  gl_FragColor = vec4(min(col, vec3(9.0)) * uGiftShow, a * uGiftShow);
}`;
// the light that falls out of its edges, as thin sheets that turn with it
const BLADE_VS = /* glsl */ `
uniform vec4 uGift; uniform float uBlade, uMirror;
varying vec3 vT;
void main() {
  float f = position.z * 1.5707963 + uGift.w + 0.7853982;
  vec3 C = vec3(sin(f), 0.0, cos(f)) * 1.41421356, A = vec3(0.0, ${TALL.toFixed(2)}, 0.0);
  vec3 e = mix(C, A, position.x);
  vec3 o = vec3(C.x * mix(0.55, 0.22, position.x), position.x * 0.80 + 0.02, C.z * mix(0.55, 0.22, position.x));   // out from its edge, and over the tip apart from the others
  o /= max(length(o), 1e-3);
  vec3 p = e + o * position.y * uBlade;
  vT = position;
  vec3 g = p * uGift.x + vec3(0.0, uGift.y, 0.0);
  if (uMirror > 0.5) g.y = ${(2 * FLOOR).toFixed(2)} - g.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 1.0);
}`;
const BLADE_FS = /* glsl */ `
varying vec3 vT;
uniform float uSeam, uPulse, uBladeLight;
${LIGHT}
void main() {
  float on = smoothstep(vT.z - 0.4, vT.z + 0.6, uSeam);
  float s = vT.x * 23.0 + vT.z * 7.0;
  float streak = mix(hash11(floor(s) + vT.z * 17.0), hash11(floor(s) + 1.0 + vT.z * 17.0), smoothstep(0.0, 1.0, fract(s)));
  float s2 = s * 3.7 + uTime * 0.2, fine = mix(hash11(floor(s2)), hash11(floor(s2) + 1.0), smoothstep(0.0, 1.0, fract(s2)));
  streak = mix(0.12 + 1.1 * streak * streak * (0.4 + 0.6 * fine), 0.45, smoothstep(0.72, 1.0, vT.x));   // (over the tip the four sheets meet as one)
  float f = 1.0 - clamp(vT.y, 0.0, 1.0);
  float ends = smoothstep(0.0, 0.15, vT.x) * (1.0 - smoothstep(0.40, 1.0, vT.x));   // (it thins out to nothing towards the tip)
  vec3 col = mix(uKB, uKA, f * f) * (0.35 * f * f + 0.65 * exp(-vT.y * 6.0)) * f * streak * ends * on * uBladeLight * (0.5 + 0.8 * uPulse);
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------------------------------------------------------
// The logo: a small light, and at the drop a diamond
// ---------------------------------------------------------------------------------------------------------------
const LOGO_VS = /* glsl */ `
varying vec3 vO, vNo, vW, vEyeO;
void main() {
  vO = position; vNo = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vEyeO = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const LOGO_FS = /* glsl */ `
varying vec3 vO, vNo, vW, vEyeO;
uniform sampler2D uSdf, tBehind;
uniform float uCut, uHot, uPulse, uSweep;   // how much of it is diamond, how hot it glows by itself
uniform vec2 uView;
uniform mat3 uLogoRot;
${LIGHT}
/** How far from the letters' outline (inside: below nought), in the logo's own width. */
float sdf(vec2 q) {
  vec2 b = vec2(1.0, 0.25), c = clamp(q, -b, b);
  return (texture2D(uSdf, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(q - c);
}
vec2 slope(vec2 q) {
  vec2 e = vec2(0.010, 0.0);   // (wide enough that the map's 256 steps do not show on the slanting strokes)
  vec2 g = vec2(sdf(q + e.xy) - sdf(q - e.xy), sdf(q + e.yx) - sdf(q - e.yx));
  return g / max(length(g), 1e-4);
}
/** The cut of its front: steep at the rim, a step, a flat table. */
vec3 crown(vec2 q, out float ridge) {
  float d = -sdf(q), w = max(fwidth(d), 1e-5);
  float s1 = 1.0 - smoothstep(0.0115 - w, 0.0115 + w, d), s2 = 1.0 - smoothstep(0.025 - w, 0.025 + w, d);
  ridge = max(1.0 - smoothstep(w * 0.5, w * 2.0, abs(d - 0.0115)), 1.0 - smoothstep(w * 0.5, w * 2.0, abs(d - 0.025)));
  vec2 g = slope(q);
  return normalize(vec3(g * (s1 * 0.75 + s2 * 0.42), 1.0));
}
/** The cut of its back: a row of brilliants along every stroke (a stroke is 0.08 wide), eight facets and a star each. */
vec3 pavilion(vec2 q) {
  vec2 c = q / 0.08 + 0.5, f = fract(c) - 0.5, k = floor(c);
  if (dot(f, f) < 1e-8) f = vec2(1e-4, 0.0);
  float r = length(f), inner = step(r, 0.24);
  float a = atan(f.y, f.x) + inner * PI / 8.0;
  a = (floor(a / (PI / 4.0)) + 0.5) * PI / 4.0 - inner * PI / 8.0;
  float j = hash21(k + 31.0) - 0.5;
  return normalize(vec3(vec2(cos(a), sin(a)) * mix(0.62, 0.34, inner) + vec2(j, -j) * 0.16, 1.0));
}
void main() {
  vec3 V = vO - vEyeO;
  V /= max(length(V), 1e-3);
  vec3 No = vNo / max(length(vNo), 1e-4);
  vec2 q = vO.xy / 5.0;
  bool cap = abs(No.z) > 0.9;
  // the stone's own frame on this side of it: along, across, out
  vec3 X = cap ? vec3(1.0, 0.0, 0.0) : vec3(-No.y, No.x, 0.0) / max(length(No.xy), 1e-3), Y = cap ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec3 Z = cap ? vec3(0.0, 0.0, sign(No.z)) : vec3(No.xy, 0.0) / max(length(No.xy), 1e-3);
  mat3 frame = mat3(X, Y, Z);
  float ridge = 0.0;
  vec3 N = No;
  if (cap) { N = crown(q, ridge); if (No.z < 0.0) N.z = -N.z; }
  if (dot(N, V) > -0.02) N = normalize(N - V * (dot(N, V) + 0.02));
  float c = max(-dot(N, V), 0.0), m = 1.0 - c, F = 0.17 + 0.83 * m * m * m * m * m;
  float d = -sdf(q), px = max(fwidth(d), 1e-5);
  float rim = cap ? 1.0 - smoothstep(px * 0.6, px * 2.2 + 0.0012, d) : 0.0;
  vec3 stone = vec3(0.0);
  if (uCut > 0.001) {
    stone = room(uLogoRot * reflect(V, N)) * F * 0.9;
    vec2 bend = (viewMatrix * vec4(uLogoRot * N, 0.0)).xy;
    vec2 uv = gl_FragCoord.xy / uView;
    vec3 at = vO / 5.0;
    vec2 q1 = cap ? q : vec2(dot(at, X), at.z * 0.7);
    for (int i = 0; i < 3; i++) {
      float ior = 2.18 + 0.22 * float(i);
      vec3 t = refract(V, N, 1.0 / ior) * frame;
      float down = cap ? 1.15 : 0.8;
      vec2 q2 = q1 + t.xy / max(abs(t.z), 0.25) * down / 5.0;
      vec3 nb = pavilion(q2);
      vec3 r = reflect(t, nb);
      vec2 q3 = q2 + r.xy / max(abs(r.z), 0.25) * down / 5.0;
      vec3 nb2 = pavilion(q3 * 1.0 + 0.31);
      vec3 o = r + vec3(nb2.xy * 0.55, 0.0);
      o /= max(length(o), 1e-3);
      float e = dot(room(uLogoRot * (frame * o)), vec3(0.42)) + 0.35 * dot(texture2D(tBehind, uv - bend * (0.05 + 0.02 * float(i)) + nb.xy * 0.03).rgb, vec3(0.4));
      vec3 k = i == 0 ? mix(uKA, vec3(0.8), 0.35) : i == 1 ? uKB * 1.25 : uKC * 1.9;
      e = min(e, 1.5);
      stone += k * e * sqrt(e) * (1.0 - F) * 0.85;
    }
    stone += mix(uKA, vec3(0.8), 0.4) * (cap ? 0.10 : 0.02);
    if (!cap) stone *= 0.55;
    stone += mix(uKA, vec3(1.0), 0.5) * (rim * 1.05 + ridge * 0.16);
    float band = (q.x * 0.6 + q.y * 1.1 - uSweep) / 0.05;
    stone += mix(uKA, vec3(1.0), 0.5) * exp(-band * band) * 0.9 * (cap ? 1.0 : 0.3);
  }
  vec3 hot = mix(uKA, vec3(1.0), 0.35) * (cap ? 1.0 : 0.30) * uHot * (0.85 + 0.4 * uPulse) + uKA * rim * uHot * 0.6;
  gl_FragColor = vec4(min(mix(hot, stone * 0.8 + hot * 0.14, uCut), vec3(9.0)), 1.0);
}`;

/** The logo in the picture that the glass bends: its light alone, as much of it as there is glass to see it through. */
const LOGO_THRU_FS = /* glsl */ `
varying vec3 vO, vNo, vW, vEyeO;
uniform float uHot, uPulse, uThru;
${LIGHT}
void main() { gl_FragColor = vec4(mix(uKA, vec3(1.0), 0.35) * (abs(vNo.z) > 0.9 ? 1.0 : 0.3) * uHot * (0.85 + 0.4 * uPulse) * uThru * 1.8, 1.0); }`;

// ---------------------------------------------------------------------------------------------------------------
// Light in the air: the beams and their colours, glints, motes, shafts, the flash
// ---------------------------------------------------------------------------------------------------------------
const BEAMS = 12;
const BEAM_VS = /* glsl */ `
uniform vec3 uRight, uUp, uFwd, uHeartAt;
uniform vec4 uBeams;      // light, turn, how wide they fan out, how many
varying vec3 vB;
void main() {
  // position: across -1..1, along 0..1, which beam
  // the first is the one white beam that falls in from above; the others are what the logo makes of it
  bool in0 = position.z < 0.5;
  float a = in0 ? PI * 0.5 : position.z / ${BEAMS}.0 * TAU + uBeams.y * (mod(position.z, 2.0) < 0.5 ? 1.0 : -0.62) + 0.13;
  float r = 0.4 + 30.0 * position.y, w = in0 ? 0.045 * position.x : (0.022 + uBeams.z * position.y * position.y) * position.x;
  float b = a + w * (0.4 + 0.6 * position.y);
  vec3 p = uHeartAt + (uRight * cos(b) + uUp * sin(b)) * r + uFwd * (1.5 + 0.25 * r);
  vB = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const BEAM_FS = /* glsl */ `
varying vec3 vB;
uniform vec4 uBeams;
uniform float uPulse, uFloor;
${LIGHT}
void main() {
  float u = vB.x * 0.5 + 0.5, r = vB.y;
  float on = smoothstep(vB.z, vB.z + 1.0, uBeams.w);
  float edge = max(1.0 - vB.x * vB.x, 0.0);   // soft to both sides
  edge *= edge;
  float s = u * 19.0 + vB.z * 5.0, sl = uTime * 0.25;
  float streak = 0.5 + 0.5 * mix(hash11(floor(s + sl) + vB.z), hash11(floor(s + sl) + 1.0 + vB.z), smoothstep(0.0, 1.0, fract(s + sl)));
  bool in0 = vB.z < 0.5;
  vec3 split = mix(mix(uKA, vec3(1.0), 0.3) * 0.7, spectrum(u) * 1.6, in0 ? 0.0 : smoothstep(0.07, 0.24, r));
  float fall = smoothstep(0.02, 0.16, r) * (in0 ? 0.9 * exp(-r * 1.2) : exp(-r * 2.4));
  if (in0) on = uFloor;   // (it falls into the hall, not into the open flower)
  gl_FragColor = vec4(split * edge * streak * fall * on * uBeams.x * (0.7 + 0.5 * uPulse), 1.0);
}`;

const GLINTS = 160;
const GLINT_VS = /* glsl */ `
uniform highp sampler2D tPos, tAxes;
uniform float uGlints, uPulse, uAspect, uClock;
attribute float aId;
varying vec2 vQ2; varying float vA; varying float vH;
void main() {
  int id = int(aId) * 51 % ${COUNT};
  ivec2 at = ivec2(id % ${PW}, id / ${PW});
  vec4 P = texelFetch(tPos, at, 0), A = texelFetch(tAxes, at, 0);
  float big = max(A.x, max(A.y, A.z));
  // each lights up in its own quarter of a beat, and another set of them on the next
  float k = floor(uClock * 2.0 + aId * 0.37), h = hash11(aId * 1.7 + k * 0.31);
  float t = fract(uClock * 2.0 + aId * 0.37);
  float on = step(0.80, h) * sin(PI * t) * sin(PI * t);
  vA = on * uGlints * (0.5 + uHigh) * step(0.02, big);
  vH = 0.5;
  vec4 c = projectionMatrix * viewMatrix * vec4(P.xyz, 1.0);
  float s = 0.055 * (0.5 + h) * (0.6 + 0.8 * uPulse);
  vQ2 = position.xy;
  gl_Position = vA > 0.001 ? c + vec4(position.x * s, position.y * s * uAspect, -0.0005, 0.0) * c.w : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const GLINT_FS = /* glsl */ `
varying vec2 vQ2; varying float vA; varying float vH;
${LIGHT}
void main() {
  vec2 a = abs(vQ2);
  float s = exp(-a.x * 28.0) * exp(-a.y * 3.2) + exp(-a.y * 28.0) * exp(-a.x * 3.2) + 0.8 * exp(-dot(a, a) * 60.0);
  s *= (1.0 - smoothstep(0.7, 1.0, max(a.x, a.y)));
  gl_FragColor = vec4(mix(uKA, vec3(1.0), 0.5) * s * vA * 2.0, 1.0);
}`;

const MOTES = 900;
const MOTE_VS = /* glsl */ `
uniform float uFlow, uPull, uMoteLight, uPx;
attribute vec4 aSeed;
varying float vA; varying float vH;
void main() {
  // a box of dust that goes with the camera, wrapped
  vec3 box = vec3(24.0, 14.0, 24.0);
  vec3 p = aSeed.xyz * box + vec3(0.10, 0.06, 0.07) * uFlow * (0.4 + aSeed.w);
  vec3 o = cameraPosition;
  p = mod(p - o + box * 0.5, box) - box * 0.5 + o;
  p *= 1.0 - uPull * (0.35 + 0.6 * aSeed.w);
  vec4 v = viewMatrix * vec4(p, 1.0);
  float z = max(-v.z, 0.1);
  vA = uMoteLight * smoothstep(0.6, 2.5, z) * (1.0 - smoothstep(9.0, 13.0, z)) * (0.4 + 0.6 * sin(uTime * (0.4 + aSeed.w) + aSeed.x * 40.0));
  vH = aSeed.y;
  gl_Position = projectionMatrix * v;
  gl_PointSize = clamp(uPx * (0.010 + 0.022 * aSeed.w * aSeed.w) / z, 1.0, 26.0);
}`;
const MOTE_FS = /* glsl */ `
varying float vA; varying float vH;
${LIGHT}
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  gl_FragColor = vec4(tintOf(vH) * max(vA, 0.0) * (1.0 - smoothstep(0.1, 1.0, r)) * 0.6, 1.0);
}`;

const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Last, over everything: the shafts of light that stream out past the crystals, and the drop's one flash. */
const AIR_FS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tBehind;
uniform vec2 uSun;
uniform float uShafts, uFlash, uDim;
${LIGHT}
void main() {
  vec3 col = vec3(0.0);
  if (uShafts > 0.001) {
    vec2 d = (uSun - vUv) / 20.0 * 0.85;
    vec2 p = vUv + d * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float w = 1.0;
    for (int i = 0; i < 20; i++) {
      vec3 s = texture2D(tBehind, p).rgb;
      col += max(min(s, vec3(1.6)) - 0.22, 0.0) * w; w *= 0.93; p += d;
    }
    col *= uShafts / 20.0;
  }
  col += mix(uKA, vec3(1.0), 0.45) * uFlash;
  gl_FragColor = vec4(col, uDim);
}`;

// ---------------------------------------------------------------------------------------------------------------
// The story: where everything stands, chapter by chapter
// ---------------------------------------------------------------------------------------------------------------
/** Everything a chapter decides, as numbers. The picture glides from one to the next; none of it is a switch. */
export interface Look {
  az: number; el: number; dist: number; aimY: number; roll: number; leanX: number; leanY: number;
  logo: number; logoY: number; cut: number; hot: number; swing: number;
  gift: number; giftY: number; open: number; etch: number; seam: number; blade: number; sheets: number; dark: number; charge: number;
  folds: number; ring: number; size: number; grow: number; bud: number; scatter: number;
  wake: number; deep: number; unfold: number; // how far the breakdown, the groove and the peak have come: the end of a long chapter is a place its beginning was not
  glass: number; rainbow: number; edge: number; glow: number; far: number; veil: number;
  room: number; heart: number; floor: number; stars: number; nebula: number;
  beams: number; fan: number; rays: number; shafts: number; glints: number; motes: number; pull: number;
  shake: number; bob: number; wave: number;
  bloom: number; split: number; hold: number; dim: number;
  keep: number; shut: number; rose: number;   // the logo: how far the crystals keep off it; how far the gift's glass hides it; how far the palace's star has closed over it
}
const REST: Look = {
  az: 0, el: 0.12, dist: 16, aimY: 0, roll: 0, leanX: 0, leanY: 0,
  logo: 0.36, logoY: 0, cut: 0, hot: 1.2, swing: 1,
  gift: 0, giftY: -0.9, open: 0, etch: 0, seam: 0, blade: 2, sheets: 0.5, dark: 1, charge: 0,
  folds: FULL, ring: 2.5, size: 2.0, grow: 1, bud: 0, scatter: 0, wake: 0, deep: 0, unfold: 0,
  glass: 0, rainbow: 0, edge: 0.35, glow: 1, far: 0.035, veil: 0.4,
  room: 0.8, heart: 0.8, floor: 0, stars: 1, nebula: 1,
  beams: 0, fan: 0.35, rays: 8, shafts: 0.3, glints: 0.6, motes: 0.5, pull: 0,
  shake: 0, bob: 0, wave: 1,
  bloom: 0.7, split: 0.3, hold: 0.6, dim: 0, keep: 1, shut: 0, rose: 0,
};

/** How long the picture takes from one chapter's look to the next one's, in beats. */
const GLIDE: Record<Chapter, number> = { intro: 6, groove: 5, breakdown: 14, build: 6, drop: 0.4, peak: 6, outro: 12 };
/** Each phrase has another shot in these chapters, reached in so many beats (0: one shot). */
const SHOTS: Record<Chapter, number> = { intro: 0, groove: 6, breakdown: 14, build: 0, drop: 0, peak: 3, outro: 14 };
/** The camera's slow way round, in radians a beat. */
const ORBIT: Record<Chapter, number> = { intro: 0, groove: 0.006, breakdown: 0.012, build: 0.006, drop: 0.004, peak: 0.008, outro: 0.010 };
/** The formation of a chapter, and how many beats the crystals take to it. */
const TAKES: Record<Chapter, [number, number]> = {
  intro: [FORM.DUST, 5], groove: [FORM.FOLD, 2.5], breakdown: [FORM.FLOWER, 14], build: [FORM.FOLD, 6], drop: [FORM.BURST, 0], peak: [FORM.PALACE, 8], outro: [FORM.FEW, 14],
};
/** So many beats after it began nothing is left of a flash, a ring or a burst. */
const GONE_BY = 99;
/** The gift's sides hit the floor this many beats into the drop. */
const FALL = 1.0;
/** The palace begins to stand up this many beats into the drop, and takes this many. */
const RAISE = 5, RAISE_TAKES = 10.5;
/** After a jump into the middle of a chapter the picture is there within so many beats. */
const CUED = 2;
/** A drop first seen within so many beats of its start strikes, as the page has it (a deck tells of it a moment late); later, it is one cued into. */
const STRUCK = 1;
/** A way ahead of up to this many beats the picture makes good at twice the music's pace; a longer one is a jump, and it glides there. */
const SKIP = 1;
/** The count goes by the music's beat nearest to the story's own, and changes to the next only this far past half way: the clocks tremble. */
const HALF = 0.56;
/** A way back of up to this many beats inside one chapter is a loop. */
const LOOP = 17;
/** The folds' turns (degrees) and how far each moves: four families of patterns, one a phrase. */
const BASE = [[30, 30, 60, 45, 30, 30, 45, 30, 45, 60], [60, 45, 30, 30, 45, 15, 60, 45, 30, 45], [60, 30, 45, 60, 30, 15, 45, 30, 45, 60], [90, 30, 45, 60, 15, 30, 30, 45, 60, 30]];
const MOVE = [[1.1, 1.35, 0.75, 0.85, 0.42, 0.48, 0.30, 0.26, 0.16, 0.12], [1.3, 1.25, 0.85, 0.62, 0.50, 0.36, 0.30, 0.24, 0.16, 0.12],
  [1.2, 1.5, 0.7, 0.95, 0.45, 0.5, 0.3, 0.28, 0.16, 0.13], [0.9, 1.6, 0.6, 1.0, 0.40, 0.5, 0.28, 0.26, 0.16, 0.12]];

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function lerp(a: number, b: number, t: number): number { return t >= 1 ? b : a + (b - a) * t; }
/** Quick, then still: a thing that snaps into place within a beat. */
function snap(x: number): number { const c = clamp01(x); return 1 - Math.pow(1 - c, 4); }
function luma(c: THREE.Color): number { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
/** Comes and goes: from beat `a` to `b` it comes, from `c` to `d` it goes, and so again every 64 beats. */
function spell(at: number, a: number, b: number, c: number, d: number): number { const t = mod(at, 64); return ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c))); }
function hash(n: number): number { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
/** A palette's colour brought near a wanted brightness, so that a pale palette and a deep one light the scene alike. */
function even(out: THREE.Color, c: THREE.Color, want: number, most: number): void {
  out.copy(c).multiplyScalar(Math.min(2.4, Math.max(0.35, want / Math.max(luma(c), 0.02))));
  const m = Math.max(out.r, out.g, out.b);
  if (m > most) out.multiplyScalar(most / m);
}

/** What a look is worked out from, beside the story: the beats since the chapter began, on the music's own beats, and the phrase. */
interface Now { at: number; variant: number }
type Told = Pick<Story, 'chapter' | 'p' | 'beatsIn' | 'toDrop' | 'drops'>;

/** The look of this moment of the story: a pure function, so any chapter can be entered anywhere. */
export function lookOf(s: Told, n: Now): Look {
  const L = Object.assign({}, REST), p = clamp01(s.p), b = Math.max(0, s.beatsIn), v = mod(n.variant, 4);
  const more = Math.min(2, Math.max(0, s.drops - (s.chapter === 'breakdown' || s.chapter === 'build' ? 0 : 1)));
  if (s.chapter === 'intro') {
    const g = ease(p);
    L.el = 0.15 - 0.06 * g; L.dist = 16 - 5.2 * g; L.aimY = -0.95;
    L.logo = 0.13; L.logoY = -1.14; L.hot = 0.5 + 1.0 * g; L.swing = 0; L.folds = 0;
    L.gift = 1.15; L.giftY = -1.66; L.seam = Math.max(clamp01(b / 8), 4.8 * clamp01(p * 1.5)); L.etch = 6 * ease((p - 0.2) / 0.75); L.blade = 3.2; L.sheets = 0.42; L.dark = 1 - 0.4 * p;
    L.shut = 1 - ease((p - 0.12) / 0.33);   // a dark pyramid; then its light comes on, and there is a word in it
    L.bob = 0.05; L.split = 0; L.room = lerp(0.26, 0.7, g); L.heart = 0.4; L.floor = 1; L.stars = 0.8; L.nebula = 0.45; L.shafts = 0.10; L.motes = 0.5; L.far = 0.01; L.bloom = 0.65 - 0.2 * ease(L.etch / 6);
  } else if (s.chapter === 'groove') {
    // another fold every second beat, until the swarm is whole
    const step = n.at / 2, k = Math.floor(step);
    L.folds = Math.min(FULL, k + snap((step - k) * 2.2));
    L.el = [0.08, 0.20, -0.12, 0.30][v]; L.dist = lerp(9.5, [16, 14.5, 13, 17][v], ease(b / (2 * FULL))) * lerp(1.05, 0.90, p); L.deep = p; L.roll = [0, 0.10, -0.08, 0][v];
    L.leanX = [0, 0.12, -0.12, 0.20][v]; L.leanY = [0, -0.12, 0.16, 0.05][v];
    L.open = 1; L.logo = 0.36; L.size = 2.3; L.ring = lerp(3.5, [3.0, 3.2, 3.1, 3.3][v], ease(L.folds / 6));
    // for the last phrase of every four the swarm closes over the logo: shut on the phrase line, open again on the next
    L.keep = 1 - spell(n.at, 43, 48, 59, 64); L.hold = 0.6 * L.keep;
    // (lit softly: on the beat, in a pale palette, it must stay under the drop and the palace)
    L.edge = 0.34; L.glow = 0.38; L.room = 0.55; L.heart = 0.5; L.bloom = 0.42; L.shafts = 0.16; L.glints = 0.8;
  } else if (s.chapter === 'breakdown') {
    L.wave = 0; L.open = 1; L.glass = 1; L.rainbow = 1.1 + 0.4 * more; L.grow = 1 + 0.12 * more;
    // the bud is shut over the logo: its light comes through the petals, bent, until they have opened that far
    L.keep = 0;
    // it opens, more and more of its petals wake, and the camera comes nearer, all the way through
    L.bud = 1 - ease(p * 1.2); L.wake = p;
    L.az = [0, 0.8, 1.6, 2.5][v]; L.el = [0.70, 0.50, 0.98, 0.58][v]; L.dist = [18.5, 16, 19.5, 14.5][v] * lerp(1.12, 0.84, p); L.aimY = [0.4, 1.0, 0.0, 0.9][v]; L.roll = [0, 0.08, -0.06, 0.05][v];
    L.logo = 0.36; L.logoY = 0.65 + 0.95 * ease((p - 0.24) / 0.20); L.edge = 0.10;   // (and out of the open flower it rises)
    L.glow = 0.55; L.far = 0.045; L.room = 0.75; L.shafts = 0.24; L.veil = 0.22; L.glints = 0.35; L.motes = 1; L.beams = 0.22; L.fan = 0.6; L.rays = 7; L.hold = 0.4;
  } else if (s.chapter === 'build') {
    // the folds close one after another; from p 0.64 on it is one pyramid, shaking (from the microphone a build is over
    // at about two thirds: nobody can hear how long it will be)
    const one = ease((p - 0.47) / 0.17), near = ease(p);
    L.shake = 0.035 * p * p;
    L.folds = FULL * (1 - clamp01((Math.pow(p, 0.9) - 0.06) / 0.61));
    L.el = 0.12 - 0.05 * p; L.dist = lerp(16, 8.8, near); L.aimY = lerp(0, -0.35, one); L.ring = lerp(2.8, 2.4, p); L.size = lerp(2.4, 2.0, p) * (1 - one);
    L.logo = lerp(0.34, 0.20, ease(p * 1.4)); L.logoY = lerp(0, -0.72, one); L.hot = 1.2 + 1.2 * p; L.swing = 1 - p;
    L.gift = 2.0 * one; L.giftY = -1.45; L.seam = 5 * one; L.etch = 6 * one; L.blade = 2.5 + 3.5 * p; L.sheets = 0.35 + 0.30 * p; L.dark = 0.45;
    L.edge = 0.34 + 0.6 * p; L.glow = 0.38 + 1.2 * p; L.room = 0.55 + 0.75 * p; L.heart = 0.5 + 1.9 * p; L.shafts = 0.16 + 0.20 * p; L.pull = 0.75 * p; L.motes = 0.7 + 0.8 * p; L.floor = one; L.bloom = 0.45; L.charge = one * clamp01((p - 0.5) / 0.5);
    L.shut = ease((p - 0.50) / 0.14);   // it shuts on the logo: what is in it, the drop will show
    // the last beat before a drop that is known: it holds its breath
    if (s.toDrop !== null && s.toDrop < 1) L.dim = 0.85 * ease((1 - s.toDrop) * 3);
  } else if (s.chapter === 'drop') {
    // on the music's own beats: the event can come part way into one, the sides still land on the next kick
    const t = Math.max(0, n.at);
    const fall = clamp01(t / FALL), bounce = t > FALL ? Math.exp(-(t - FALL) * 2.2) * Math.abs(Math.sin((t - FALL) * 3.6)) * 0.07 : 0, up = snap(t / 1.4);
    L.open = fall * fall * (1.2 - 0.2 * fall) - bounce;
    L.logo = 1.12 * up * (1 + 0.10 * Math.exp(-t * 1.5) * Math.sin(t * 5)); L.logoY = lerp(-1.4, 0.05, up); L.cut = 1; L.hot = 0.35 + 2.5 * Math.exp(-t * 2.2); L.swing = 0.55;
    L.gift = lerp(2.0, 3.3, snap(t / 1.6)); L.giftY = FLOOR + 0.03; L.seam = 5; L.etch = 6; L.blade = 0; L.dark = 0.75;
    L.el = 0.13; L.dist = 12.6 - 0.5 * ease(t / 16); L.aimY = 0.25;
    L.edge = 0.3; L.glow = 0.7; L.floor = 1; L.stars = 0.5; L.nebula = 0.5; L.beams = 1.5 * ease((t - 0.2) / 2); L.fan = 0.15 + 0.35 * ease(t / 8); L.rays = 8 + 4 * more;
    L.shafts = 0.10; L.glints = 1.2; L.motes = 0.8; L.room = 0.85; L.far = 0.045; L.bloom = 0.5; L.veil = 0.15; L.split = 0.6; L.hold = 0.5;
  } else if (s.chapter === 'peak') {
    L.az = [0, 0.3927, -0.3927, 0][v]; L.el = [0.02, -0.12, 0.66, -0.36][v]; L.dist = [10.6, 9.4, 12.0, 8][v]; L.aimY = [1.5, 2.3, 0.2, 3.0][v];
    L.logo = [0.46, 0.42, 0.52, 0.37][v]; L.logoY = [1.5, 2.2, -0.3, 2.8][v]; L.cut = 0.85;   // (from above it stands in the dark middle of the star, clear of its edges)
    L.hot = 0.9; L.hold = 0.85; L.split = 0.4;
    L.gift = 4.4; L.giftY = FLOOR + 0.03; L.open = 1; L.seam = 5; L.etch = 6; L.dark = 0.8;
    L.edge = 0.16; L.glow = 0.9; L.far = 0.05; L.floor = 1; L.stars = 0.6; L.nebula = 0.8; L.beams = 1.1; L.fan = 0.5; L.rays = 8 + 4 * more;
    L.shafts = 0.12; L.glints = 1.3; L.motes = 0.7; L.room = 0.7; L.scatter = 1; L.rose = spell(n.at, 27, 32, 43, 48); L.keep = 1 - ease(L.rose * 2); L.unfold = ease((p - 0.15) / 0.8); L.veil = 0.12; L.bloom = 0.5;
  } else {
    const g = ease(b / 64);
    L.az = [0, 0.5, -0.4, 0.9][v]; L.el = [0.08, 0.16, 0.05, 0.12][v]; L.dist = [15, 13.5, 14.5, 13][v];
    L.logo = 0.40; L.logoY = 0.1; L.cut = 0.7; L.hot = 0.6;
    L.gift = 2.4 * (1 - 0.5 * g); L.giftY = FLOOR + 0.03; L.open = 1; L.etch = 6 - 3 * g; L.seam = 3.4 * (1 - g); L.dark = 1;
    L.split = 0; L.edge = 0.3; L.floor = 1; L.nebula = 0.8; L.shafts = 0.26; L.glints = 0.4; L.motes = 0.4; L.far = 0.02;
    L.keep = 0;   // (the last great crystals drift across the logo as they turn)
  }
  return L;
}

/** Between the look that was shown and the one it goes to: every value stays between its two ends. */
export function between(was: Look, to: Look, m: number): Look {
  const o = Object.assign({}, to);
  (Object.keys(to) as Array<keyof Look>).forEach(function (k) { o[k] = lerp(was[k], to[k], m); });
  // nobody sees an unseen gift open or shut
  if (was.gift < 0.02) o.open = to.open;
  // the gift falls open and is gone while the first crystals leave it
  if (to.gift === 0) { o.gift = lerp(was.gift, 0, Math.min(1, m * 2.2)); o.open = lerp(was.open, to.open, Math.min(1, m * 4)); }
  if (to.floor === 0) o.floor = lerp(was.floor, 0, Math.min(1, m * 2));
  // round by the shorter way
  o.az = to.az + Math.atan2(Math.sin(was.az - to.az), Math.cos(was.az - to.az)) * (1 - m);
  return o;
}

/** Where its exit goes: everything is back in the gift. */
const GONE: Partial<Look> = {
  shake: 0, bob: 0, dist: 11, el: 0.10, aimY: -0.95, roll: 0, leanX: 0, leanY: 0, logo: 0.13, logoY: -1.14, hot: 1.6, cut: 0, gift: 1.25, giftY: -1.66, open: 0, etch: 6, seam: 5, blade: 2.8, sheets: 0.5, dark: 0.7,
  glass: 0, rainbow: 0, beams: 0, floor: 1, stars: 0.6, nebula: 0.3, room: 0.7, heart: 0.6, shafts: 0.3, glints: 0.2, motes: 0.3, pull: 0.5, scatter: 0, dim: 0, bloom: 0.5,
};
/** What lights the gift as it takes everything back; coming in, it is as dark as the story has it. */
const LIT: Array<keyof Look> = ['seam', 'etch', 'hot', 'blade', 'sheets', 'dark', 'shafts', 'bloom', 'room'];
/**
 * The scene's exit at `x` (0..1): everything goes back into the gift, and the gift into the dark. `coming`: its entrance,
 * the same way back, but it begins with the gift standing there unlit under the stars: the page fades it in, and
 * nobody waits in the dark for its story. A pure function of x.
 */
export function leaving(L: Look, x: number, coming = false): Look {
  if (!(x > 0)) return L;
  const o = Object.assign({}, L), m = ease(x / 0.72), out = 1 - ease((x - 0.72) / 0.28);
  (Object.keys(GONE) as Array<keyof Look>).forEach(function (k) { if (!coming || LIT.indexOf(k) < 0) o[k] = lerp(L[k], GONE[k]!, m); });
  if (coming) return o;
  // at the end its own light goes out
  o.seam *= out; o.etch *= out; o.hot *= out; o.room *= out; o.stars *= out; o.nebula *= out; o.shafts *= out;
  o.dim = Math.max(o.dim, 1 - out);
  return o;
}

// ---------------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------------
type Uniforms = Record<string, { value: any }>;
const ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthWrite: false };
const OVER = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, depthWrite: false };

export class FractalPyramid implements Scene {
  name = 'Fractal Pyramid';
  kind: Kind = 'both';
  bloom = 0.8;
  /** How much of the page's colour split it takes: little where small lights stand on black. */
  split = 0.5;
  scene = new THREE.Scene();
  camera = persp(36);
  /** It tells its own story, and its drop is its own bang. */
  story = { drop: 'own' as const };
  /** What it teases itself with over another scene. */
  hint = new FractalPyramidHint();
  // Its own exit and entrance: back into the gift, and out of it (the page plays the longer of phrase and break
  // between two tracks). At a phrase it names the set's rgb-split: a crystal splits the light into its colours.
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' },
  };

  /** Every uniform of its own, by name; every material reads these. */
  readonly u: Uniforms;
  look: Look = Object.assign({}, REST);
  /** The formations the crystals are on their way through, the oldest first. */
  chain: Array<{ form: number; gone: number; beats: number }> = [];

  private placeRt: THREE.WebGLRenderTarget;
  private behindRt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
  private mirrorRt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true, samples: 4 });
  private placeScene = new THREE.Scene();
  private placeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private behindScene = new THREE.Scene();
  private mirrorScene = new THREE.Scene();
  private logoMesh: THREE.Mesh;
  private logoTwin: THREE.Mesh;
  private logoThru: THREE.Mesh;
  private levNow = new Float64Array(FOLDS * 2);
  private patNow = [2, 3, 1, 4];
  private figNow = [1, 0, 0, 0];

  // ---- what it keeps from frame to frame ----
  private shown: Look | null = null;  // the look last drawn
  private was: Look | null = null;    // the look it comes from, and how far it has gone from it
  private gone = 1;
  private goes = 1;
  /** told(): what is shown of the story, and what its count goes by. */
  private held: {
    chapter: Chapter; beatsIn: number; p: number; at: number; looping: boolean;
    part: number;     // the count less the story's beats: how far into a beat the chapter began, and what a roll puts on it
    run: number;      // beats that have really gone by since the chapter began, looped or not
    astray: boolean;  // the count waits for the music, or makes up for it
  } | null = null;
  private variant: number | null = null;
  private settled = false; // the patterns stand where the beat has them
  private start = 40;
  private turn = 0;      // the gift's turn
  private orbit = 0;     // the camera's slow way round
  private flow = 0;      // slow time for drifting things, in beats
  private spin = 0;
  private poseTurn = 0;  // the swarm's turn
  private pulse = 0;
  private hush = 0;
  private voice = 0;
  private burst = GONE_BY; // beats since the gift last opened, on the beat clock while the drop lasts: the crystals' flight, the ring
  private ahead = 0;     // how far they flew on while the drop's count waited
  private ring = GONE_BY;  // beats since the sides landed; below nought: they are falling
  private flash = GONE_BY; // beats since the last flash
  private q1 = new THREE.Quaternion();
  private e1 = new THREE.Euler();
  private v1 = new THREE.Vector3();
  private m4 = new THREE.Matrix4();

  constructor() {
    this.placeRt = new THREE.WebGLRenderTarget(PW, PH, { count: 3, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    const num = function (v: number) { return { value: v }; }, vec = function (n: number) { return { value: n === 2 ? new THREE.Vector2() : n === 3 ? new THREE.Vector3() : new THREE.Vector4() }; };
    this.u = {
      tPos: { value: this.placeRt.textures[0] }, tRot: { value: this.placeRt.textures[1] }, tAxes: { value: this.placeRt.textures[2] },
      tBehind: { value: this.behindRt.texture }, tMirror: { value: this.mirrorRt.texture }, uSdf: U.uSdf,
      uForm: vec(4), uPass: vec(3), uAway: num(0), uLev: { value: Array.from({ length: FOLDS }, function () { return new THREE.Vector4(); }) }, uPose: { value: new THREE.Quaternion() },
      uOpen: num(FULL), uRing: num(2.5), uSize: num(2), uSpin: num(0), uFlow: num(0), uBurst: num(0), uBlooms: num(0), uBays: num(8), uGrow: num(1), uBud: num(0), uTravelled: vec(3), uScatter: num(0), uWaveAt: num(0), uWave: num(0), uPat: vec(4), uFig: vec(4),
      uEye: vec(3), uRight: vec(3), uUp: vec(3), uFwd: vec(3), uGate: vec(4), uGateAt: vec(2), uClock: num(0),
      uRoom: { value: new THREE.Matrix3() }, uKA: { value: new THREE.Color() }, uKB: { value: new THREE.Color() }, uKC: { value: new THREE.Color() }, uRoomLight: num(1), uHeartAt: vec(3), uHeart: num(1),
      uGlass: num(0), uRainbow: num(0), uEdge: num(0), uGlow: num(1), uPulse: num(0), uFar: num(0.03), uVeil: num(0.5), uView: vec(2), uAspect: num(16 / 9), uPx: num(1080),
      uStars: num(1), uNebula: num(1), uFloor: num(0), uRipple: num(0), uImpact: num(-1),
      uGift: vec(4), uEtch: num(0), uSeam: num(0), uGiftDark: num(1), uGiftShow: num(1), uCharge: num(0), uBlade: num(2), uBladeLight: num(1),
      uCut: num(0), uHot: num(1), uSweep: num(-9), uKeep: num(1), uShut: num(0), uRose: num(0), uThru: num(0), uLogoRot: { value: new THREE.Matrix3() },
      uBeams: vec(4), uGlints: num(0), uPull: num(0), uMoteLight: num(0), uSun: vec(2), uShafts: num(0), uFlash: num(0), uDim: num(0),
    };
    this.build();
    const g = logoGeometry({ depth: 1.1, bevel: 0.05 });
    this.logoMesh = new THREE.Mesh(g, this.mat(LOGO_VS, LOGO_FS));
    this.logoTwin = new THREE.Mesh(g, this.mat(LOGO_VS, LOGO_FS));
    this.logoTwin.matrixAutoUpdate = false;
    this.scene.add(this.logoMesh);
    this.mirrorScene.add(this.logoTwin);
    this.logoThru = new THREE.Mesh(g, this.mat(LOGO_VS, LOGO_THRU_FS, Object.assign({ depthTest: false }, ADD)));
    this.logoThru.matrixAutoUpdate = false;
    this.logoThru.renderOrder = 4;
    this.behindScene.add(this.logoThru);
    [this.scene, this.behindScene, this.mirrorScene, this.placeScene].forEach(function (s) { s.traverse(function (o) { o.frustumCulled = false; }); });
  }

  /** A material that reads the page's uniforms and the scene's own. */
  private mat(vs: string, fs: string, o: THREE.ShaderMaterialParameters = {}, own: Uniforms = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, U, this.u, { uMirror: { value: 0 } }, own), vertexShader: GLSL_COMMON + vs, fragmentShader: GLSL_COMMON + fs }, o));
  }

  private build(): void {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.placeScene.add(new THREE.Mesh(quad, this.mat(QUAD_VS, PLACE_FS, { glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false })));

    // ---- the sky ----
    const sky = new THREE.BoxGeometry(2, 2, 2);
    const add = function (to: THREE.Scene, g: THREE.BufferGeometry, m: THREE.Material, order: number): THREE.Mesh { const x = new THREE.Mesh(g, m); x.renderOrder = order; to.add(x); return x; };
    const skyMat = this.mat(SKY_VS, SKY_FS, { side: THREE.BackSide, depthWrite: false, depthTest: false });
    [this.scene, this.behindScene, this.mirrorScene].forEach(function (s) { add(s, sky, skyMat, -10); });

    // ---- the crystals ----
    const cg = crystalGeometry();
    add(this.scene, cg, this.mat(CRYSTAL_VS, CRYSTAL_FS), 0);
    add(this.behindScene, cg, this.mat(CRYSTAL_VS, CRYSTAL_FS, Object.assign({ defines: { PLAIN: 1, BEHIND: 1 }, depthTest: false }, ADD)), 1);
    add(this.mirrorScene, cg, this.mat(CRYSTAL_VS, CRYSTAL_FS, { defines: { PLAIN: 1 }, side: THREE.DoubleSide }, { uMirror: { value: 1 } }), 0);

    // ---- the gift: its sides, its floor, the light from its edges ----
    const gg = giftGeometry(), bg = bladeGeometry(), m = { uMirror: { value: 1 } };
    add(this.scene, gg, this.mat(GIFT_VS, GIFT_FS, Object.assign({ side: THREE.BackSide }, OVER)), 3);
    add(this.scene, gg, this.mat(GIFT_VS, GIFT_FS, Object.assign({ side: THREE.FrontSide }, OVER)), 5);
    add(this.scene, bg, this.mat(BLADE_VS, BLADE_FS, Object.assign({ side: THREE.DoubleSide }, ADD)), 6);
    add(this.behindScene, gg, this.mat(GIFT_VS, GIFT_FS, Object.assign({ side: THREE.DoubleSide, depthTest: false }, OVER)), 3);
    add(this.mirrorScene, gg, this.mat(GIFT_VS, GIFT_FS, Object.assign({ side: THREE.DoubleSide }, OVER), m), 3);
    add(this.mirrorScene, bg, this.mat(BLADE_VS, BLADE_FS, Object.assign({ side: THREE.DoubleSide }, ADD), m), 6);

    // ---- the floor ----
    const fg = new THREE.PlaneGeometry(120, 120);
    fg.rotateX(-Math.PI / 2);
    fg.translate(0, FLOOR, 0);
    add(this.scene, fg, this.mat(FLOOR_VS, FLOOR_FS, OVER), 2);

    // ---- light in the air ----
    const beam = beamGeometry(), beamMat = this.mat(BEAM_VS, BEAM_FS, Object.assign({ side: THREE.DoubleSide }, ADD));
    add(this.scene, beam, beamMat, 1);
    add(this.behindScene, beam, beamMat, 2);
    add(this.mirrorScene, beam, beamMat, 1);
    add(this.scene, glintGeometry(), this.mat(GLINT_VS, GLINT_FS, ADD), 8);
    const motes = new THREE.Points(moteGeometry(), this.mat(MOTE_VS, MOTE_FS, ADD));
    motes.renderOrder = 7;
    this.scene.add(motes);
    // the picture times 1 - uDim, plus the light in the air
    add(this.scene, quad, this.mat(QUAD_VS, AIR_FS, Object.assign({}, OVER, { depthTest: false })), 20);
  }

  /** The graphs it draws by itself (the warm-up compiles them with the rest). */
  passScenes(): THREE.Object3D[] { return [this.placeScene, this.behindScene, this.mirrorScene]; }

  enter(): void {
    this.start = 40 + Math.floor(Math.random() * 8) * 11;
    this.reset();
  }

  /** As if it had never been shown: at its entry, and when its story begins anew without one. */
  private reset(): void {
    this.shown = this.was = this.held = null;
    this.chain = [];
    this.variant = null;
    this.gone = 1;
    this.turn = 0.35; this.orbit = 0; this.spin = 0; this.pulse = 0; this.poseTurn = 0; this.hush = 0; this.voice = 0; this.burst = this.ring = this.flash = GONE_BY; this.ahead = 0;
    this.flow = this.start;
    this.settled = false;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const hw = Math.max(2, Math.round(w / 2)), hh = Math.max(2, Math.round(h / 2));
    this.behindRt.setSize(hw, hh);
    this.mirrorRt.setSize(hw, hh);
    this.u.uAspect.value = w / h;
    this.u.uPx.value = h;
  }

  /**
   * The story as this scene tells it. A DJ loops: while a chapter goes on, the picture does not run back with the music, it
   * waits where it was until the loop is let go. A little way ahead (a roll let go in slip mode) it makes up for, and never
   * leaps; a longer way back or ahead is a jump. `passed`: the beats since the last frame. `astray`: the count did not simply go
   * along with the clock. `missed`: the jump was over music that has not been played (not the way back out of a roll).
   */
  private told(s: Story, beat: number, passed: number): { chapter: Chapter; beatsIn: number; p: number; at: number; toDrop: number | null; drops: number; isNew: boolean; jumped: boolean; missed: boolean; astray: boolean } {
    const p = clamp01(s.p), b = Math.max(0, s.beatsIn || 0), apart = beat - b, reach = 2 * passed; // (a deck's clock slides back onto its beats at up to 1.8 of their pace)
    let h = this.held;
    const isNew = !h || s.entered || h.chapter !== s.chapter;
    // `at`: beats since the music's beat this chapter began nearest to, on the clock's own beats. In a roll of part of a
    // beat the clock runs on and the story does not: which beat is the nearest is asked anew every frame
    if (isNew || !h) {
      const part = apart - Math.round(apart), at = Math.max(0, b + part);
      h = this.held = { chapter: s.chapter, beatsIn: b, p, at, looping: false, part, run: at, astray: false };
      return { chapter: s.chapter, beatsIn: b, p, at, toDrop: s.toDrop, drops: s.drops, isNew, jumped: false, missed: false, astray: false };
    }
    h.part = apart - Math.round(apart - h.part);
    if (Math.abs(h.part) > HALF) h.part -= Math.sign(h.part);
    h.run += passed;
    const to = Math.max(0, b + h.part), jumped = b < h.beatsIn - LOOP || to > h.at + reach + SKIP, missed = jumped && Math.abs(to - h.run) > SKIP;
    const strays = h.astray;
    if (jumped) { h.beatsIn = b; h.p = p; h.at = to; h.looping = h.astray = false; if (missed) h.run = to; }
    else {
      h.looping = b < h.beatsIn - 0.1 || (h.looping && b <= h.beatsIn);
      h.p += Math.max(0, p - h.p) * (b - h.beatsIn > reach ? reach / (b - h.beatsIn) : 1);
      h.beatsIn = Math.min(Math.max(h.beatsIn, b), h.beatsIn + reach);
      h.at = Math.min(Math.max(h.at, to), h.at + reach);
      h.astray = h.at !== to;
    }
    return { chapter: s.chapter, beatsIn: h.beatsIn, p: h.p, at: h.at, toDrop: h.looping ? null : s.toDrop, drops: s.drops, isNew, jumped, missed, astray: jumped || strays || h.astray };
  }

  update(f: Frame): void {
    if (f.story.entered && f.story.from === null) this.reset();
    const a = f.audio, dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const inten = clamp01(a.intensity || 0), bps = a.bpm > 0 ? a.bpm / 60 : 2, db = dt * bps;
    // the music's clock, counted from the phrase (a drop sets it on its own downbeat)
    const phase = clamp01(a.beatPhase || 0), beat = (a.beatIndex | 0) + phase;
    const s = this.told(f.story, beat, Math.max(0, f.dt || 0) * bps), now: Now = { at: s.at, variant: f.variant | 0 };

    // ---- the look: the story's, reached from the one that was shown ----
    const target = lookOf(s, now), first = this.shown === null;
    const phrase = !s.isNew && this.variant !== now.variant && SHOTS[s.chapter] > 0;
    // a drop strikes: the picture is cut to it, under its flash. Into the middle of a chapter, or into a drop that is under
    // way, the DJ has jumped: no flash, nothing is cut, and the picture lands with the music
    const drop = s.chapter === 'drop', struck = s.isNew && drop && s.beatsIn < STRUCK, cued = s.isNew && !struck && (drop || s.beatsIn > 2);
    if (!first && (s.isNew || s.jumped || phrase)) {
      this.was = Object.assign({}, this.shown!);
      this.gone = 0;
      this.goes = cued || s.jumped ? CUED : struck ? Math.min(GLIDE.drop, Math.max(0.02, FALL - s.at)) : s.isNew ? GLIDE[s.chapter] : SHOTS[s.chapter]; // (a drop is cut to before its sides land)
    }
    this.gone = Math.min(1, this.gone + db / this.goes);
    const L = this.was && this.gone < 1 ? between(this.was, target, ease(this.gone)) : target;
    this.shown = Object.assign({}, L);
    this.variant = now.variant;

    // ---- the crystals' way through the formations ----
    if (first || s.isNew) {
      const t = TAKES[s.chapter];
      this.to(drop && s.at >= RAISE ? FORM.PALACE : t[0], first || struck ? 0 : cued ? CUED : t[1], s.drops);
      if (struck || (first && drop)) { this.turn = 0; this.orbit = 0; }
    }
    if (drop && s.at >= RAISE) this.to(FORM.PALACE, RAISE_TAKES, s.drops);
    if (s.missed) for (const c of this.chain) c.beats = Math.min(c.beats, CUED); // a jump inside the chapter lands as soon as one into it
    const chain = this.chain;
    for (let i = 1; i < chain.length; i++) chain[i].gone = Math.min(1, chain[i].gone + db / chain[i].beats);
    while (chain.length > 1 && chain[1].gone >= 1) chain.shift();
    // the crystals' flight counts on the music's beats; while the count is astray (a loop, a jump) and when the drop is over, they simply fly on
    const was = this.burst;
    if (drop) {
      if (s.isNew) this.ahead = 0; else if (s.astray) this.ahead = was + db - s.at;
      this.burst = s.at + this.ahead;
    } else this.burst += db;
    // the ring runs out from the sides as they land, and only then: not where the drop was cued into, or left or jumped on in before
    if (struck || (this.ring < 0 && drop && !s.isNew && !s.jumped)) this.ring = s.at - FALL;
    else if (cued || this.ring < 0) this.ring = GONE_BY;
    else this.ring += this.burst - was;
    // one flash as the drop strikes, full whenever in its first beat it is told of; a loop over the line does not make it flicker
    this.flash = struck && this.flash >= 1 ? 0 : this.flash + db;

    // ---- slow motion: everything that turns by itself ----
    const quiet = s.chapter === 'breakdown', after = s.chapter === 'drop' || s.chapter === 'peak' || s.chapter === 'outro';
    const rush = s.chapter === 'build' ? 1 + 9 * s.p * s.p : 1;
    this.flow += db * (quiet ? 0.8 : 1);
    this.spin += db * (quiet ? 0.010 : 0.02);
    this.orbit += db * ORBIT[s.chapter];
    if (after) this.turn += (Math.round(this.turn / (Math.PI / 2)) * Math.PI / 2 - this.turn) * (1 - Math.exp(-db * 0.8));
    else this.turn += db * (s.chapter === 'build' ? 0.06 + 0.9 * s.p * s.p : 0.045);
    this.poseTurn += db * 0.05 * rush;
    this.pulse = Math.max(this.pulse * Math.exp(-dt * 7), clamp01(a.kick || 0) * inten);
    this.voice += (clamp01(f.story.vocal) - this.voice) * (1 - Math.exp(-dt * 6));   // a voice lights the heart
    // (no breath is held within three beats of the last drop's opening: a loop over its line would flicker between dark and light)
    this.hush = struck ? 0 : this.hush + ((this.burst < 3 ? 0 : L.dim) - this.hush) * (1 - Math.exp(-dt * 16));

    // ---- the change of show ----
    // (coming in on a drop needs no entrance beside the story's own: the gift opens, and that is the bang)
    const coming = !(f.exit > 0), x = !f.own || (coming && f.moment === 'drop') ? 0 : clamp01(coming ? 1 - f.arrive : f.exit);
    L.dim = this.hush;
    this.look = leaving(L, x, coming);
    this.draw(f, this.look, beat, phase, x, inten);
    this.patterns(beat, now.variant, inten, 1 - Math.exp(-db * 7.5));
    this.passes(first);
  }

  /** The crystals go to another formation, in so many beats (0: they are there). */
  private to(form: number, beats: number, drops: number): void {
    let c = this.chain;
    const last = c[c.length - 1];
    if (beats > 0 && last && last.form === form) { last.beats = Math.min(last.beats, beats); return; } // on their way there already
    if (!(beats > 0)) c = this.chain = [];
    // which flower and which palace it is, is settled while none of it is to be seen
    if (!c.some(function (x) { return x.form === form; })) {
      if (form === FORM.FLOWER) this.u.uBlooms.value = Math.min(2, drops);
      if (form === FORM.PALACE || form === FORM.BURST) this.u.uBays.value = drops > 1 ? 12 : 8;
    }
    // what is still on its way hurries to its end, so that four are always enough, whatever a DJ loops
    for (let i = 1; i < c.length; i++) c[i].beats = Math.min(c[i].beats, 0.5);
    c.push({ form, gone: c.length ? 0 : 1, beats: Math.max(beats, 0.01) });
    if (c.length > 4) c.shift();
  }

  /** From the look to every uniform. */
  private draw(f: Frame, L: Look, beat: number, phase: number, x: number, inten: number): void {
    const u = this.u, cam = this.camera, flow = this.flow;
    // ---- the light, in the palette's colours evened out ----
    even(u.uKA.value, f.colors.a, 0.72, 1.15); even(u.uKB.value, f.colors.b, 0.36, 1.15); even(u.uKC.value, f.colors.c, 0.17, 1.0);
    this.e1.set(0.35 + 0.2 * Math.sin(flow * 0.021), flow * 0.016 + 0.5 * Math.sin(flow * 0.013), 0.2 * Math.sin(flow * 0.017));
    u.uRoom.value.setFromMatrix4(this.m4.makeRotationFromEuler(this.e1));
    u.uRoomLight.value = L.room; u.uHeart.value = L.heart * (0.8 + 0.5 * this.pulse) * (1 + 0.7 * this.voice);

    // ---- the camera ----
    const shake = L.shake, t = f.t;
    const az = L.az + this.orbit + 0.05 * Math.sin(flow * 0.05), el = L.el + 0.02 * Math.sin(flow * 0.037);
    cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(L.dist);
    cam.position.y += L.aimY;
    cam.position.y = lerp(cam.position.y, Math.max(cam.position.y, FLOOR + 0.35), clamp01(L.floor * 1.5));   // over the mirror, as far as there is one
    this.v1.set(0, L.aimY, 0);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.v1);
    cam.rotateZ(L.roll + shake * 0.4 * Math.sin(t * 71));
    cam.position.x += shake * Math.sin(t * 83); cam.position.y += shake * Math.sin(t * 97 + 1);
    cam.updateMatrixWorld(true);
    const R = u.uRight.value, Up = u.uUp.value, F = u.uFwd.value;
    R.setFromMatrixColumn(cam.matrixWorld, 0); Up.setFromMatrixColumn(cam.matrixWorld, 1); F.setFromMatrixColumn(cam.matrixWorld, 2).negate();
    u.uEye.value.copy(cam.position);

    // ---- the logo faces the room, turned a little so that its depth shows ----
    const logo = this.logoMesh;
    this.e1.set(0.10 * L.swing * Math.sin(flow * 0.071 + 1), 0.24 * L.swing * Math.sin(flow * 0.049), 0);
    logo.quaternion.copy(cam.quaternion).multiply(this.q1.setFromEuler(this.e1));
    logo.position.set(0, L.logoY, 0);
    // (behind the gift's shut glass there is none of it, and in the ball of crystals it is as small as the ball)
    const word = L.logo * (1 - ease(clamp01(L.shut) * 2.5 - 1.5)) * (1 - 0.3 * (1 - clamp01(L.keep)) * (1 - clamp01(L.glass)) * clamp01(L.folds / FULL) * (L.gift > 0.02 ? 0 : 1));
    logo.scale.setScalar(Math.max(word, 1e-4));
    logo.visible = word > 0.002;
    logo.updateMatrixWorld(true);
    // in the mirror it is as large as it is free of the gift: in there it would only be a broken word upside down
    const free = clamp01((L.logo - 0.22) / 0.12);
    logo.scale.multiplyScalar(Math.max(free, 1e-4));
    logo.updateMatrixWorld(true);
    this.logoTwin.matrix.makeScale(1, -1, 1).setPosition(0, 2 * FLOOR, 0).multiply(logo.matrixWorld);
    this.logoTwin.matrixWorldNeedsUpdate = true;
    this.logoTwin.visible = free > 0.002;
    logo.scale.setScalar(Math.max(L.logo, 1e-4));
    logo.updateMatrixWorld(true);
    this.logoThru.matrix.copy(logo.matrixWorld);
    this.logoThru.matrixWorldNeedsUpdate = true;
    u.uKeep.value = clamp01(L.keep); u.uShut.value = clamp01(L.shut); u.uRose.value = clamp01(L.rose);
    u.uThru.value = clamp01(L.glass) * (1 - u.uKeep.value);   // (it is always drawn, mostly with no light: hidden, it would be made ready only as the first breakdown begins)
    u.uLogoRot.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(logo.quaternion));
    u.uCut.value = clamp01(L.cut); u.uHot.value = Math.max(0, L.hot);
    u.uSweep.value = -1.0 + 2.6 * clamp01(f.audio.barPhase || 0);
    u.uHeartAt.value.copy(logo.position);
    const d = this.v1.copy(logo.position).sub(cam.position);
    u.uGate.value.set(5 * L.logo * 1.03, 1.05 * L.logo * 1.1, Math.max(d.dot(F), 0.1), clamp01(L.hold));
    u.uGateAt.value.set(d.dot(R), d.dot(Up));
    this.v1.copy(logo.position).project(cam);
    u.uSun.value.set(this.v1.x * 0.5 + 0.5, this.v1.y * 0.5 + 0.5);

    // ---- the gift ----
    u.uGift.value.set(Math.max(L.gift, 0), L.giftY + L.bob * Math.sin(flow * 0.2), L.open, this.turn + shake * 1.2 * Math.sin(t * 61));
    u.uEtch.value = L.etch; u.uSeam.value = L.seam; u.uGiftDark.value = clamp01(L.dark); u.uCharge.value = L.charge; u.uGiftShow.value = clamp01(L.gift * 1.2); u.uBlade.value = L.blade;
    u.uBladeLight.value = clamp01(L.gift * 1.2) * (1 - clamp01(L.open * 6)) * clamp01(L.blade) * L.sheets;

    // ---- the crystals ----
    const c = this.chain, form = function (k: number): number { return c[Math.min(k, c.length - 1)].form; }, gone = function (k: number): number { return k < c.length ? c[k].gone : 0; };
    u.uForm.value.set(form(0), form(1), form(2), form(3));
    u.uPass.value.set(gone(1), gone(2), gone(3));
    u.uAway.value = ease(x / 0.72);
    u.uOpen.value = Math.max(0, L.folds); u.uRing.value = L.ring; u.uSize.value = Math.max(0, L.size); u.uSpin.value = this.spin; u.uFlow.value = flow;
    u.uBurst.value = this.burst; u.uGrow.value = L.grow; u.uBud.value = clamp01(L.bud); u.uTravelled.value.set(clamp01(L.wake), clamp01(L.deep), clamp01(L.unfold));
    // the swarm faces the camera, leaning a little, and turns: faster and faster in a build
    this.e1.set(L.leanX + 0.13 * Math.sin(flow * 0.043), L.leanY + 0.16 * Math.sin(flow * 0.029), this.poseTurn);
    u.uPose.value.copy(cam.quaternion).multiply(this.q1.setFromEuler(this.e1));
    // light runs out through them on every kick
    u.uWave.value = inten * L.wave * (1 - phase);
    u.uWaveAt.value = phase;
    u.uClock.value = mod(beat, 960);
    u.uScatter.value = L.scatter * inten * Math.pow(1 - phase, 5) * 0.55;

    // ---- how they shine, and the rest of the air ----
    u.uGlass.value = clamp01(L.glass); u.uRainbow.value = L.rainbow; u.uEdge.value = L.edge; u.uGlow.value = L.glow; u.uFar.value = L.far; u.uVeil.value = L.veil; u.uPulse.value = this.pulse;
    u.uStars.value = L.stars; u.uNebula.value = L.nebula; u.uFloor.value = clamp01(L.floor); u.uRipple.value = inten * clamp01(L.floor); u.uImpact.value = this.ring;
    u.uBeams.value.set(L.beams, flow * 0.018, L.fan, L.rays);
    u.uGlints.value = L.glints; u.uPull.value = clamp01(L.pull); u.uMoteLight.value = L.motes; u.uShafts.value = L.shafts * (0.8 + 0.4 * this.pulse);
    u.uFlash.value = 2.4 * Math.exp(-this.flash * 4.2) * (1 - x);
    u.uDim.value = clamp01(L.dim);
    this.bloom = L.bloom;
    this.split = L.split;
  }

  /** The folds' turns and the palace's pattern: another one on every beat, there at once and then almost still. */
  private patterns(beat: number, variant: number, inten: number, k: number): void {
    const u = this.u, b = Math.floor(beat), v = mod(variant, 4), calm = inten < 0.3 ? 0 : 1, P = this.patNow;
    if (!this.settled) { k = 1; this.settled = true; }
    for (let l = 0; l < FOLDS; l++) {
      // the first two take turns, one on each beat; the deeper ones move every fourth and eighth
      const every = l < 2 ? 2 : l < 5 ? 4 : 8, step = Math.floor((b + (l < 2 ? l : l * 3)) / every), i = l * 2;
      // (freely round the line of sight, with care in depth: a figure stays a figure)
      const lot = hash(step * 7.31 + l * 3.7), turn = (BASE[v][l] + 30 * (l % 3 ? Math.floor(lot * 3) - 1 : Math.floor(lot * 5) - 2) * calm) * Math.PI / 180;
      const reach = MOVE[v][l] * (0.8 + 0.4 * hash(step * 3.17 + l * 9.1));
      this.levNow[i] = lerp(this.levNow[i], turn, k);
      this.levNow[i + 1] = lerp(this.levNow[i + 1], reach, k);
      u.uLev.value[l].set(this.levNow[i], this.levNow[i + 1], l % 3, 0);
    }
    for (let i = 0; i < 4; i++) P[i] = lerp(P[i], [1, 3, 2, 5][i] + Math.floor(hash(Math.floor(b / 2) * 1.93 + i * 5.7 + v) * [3, 7, 4, 8][i]), k);
    u.uPat.value.set(P[0], P[1], P[2], P[3]);
    // the palace lights one great figure a bar
    const lit = mod(Math.floor(b / 4), 4), F = this.figNow;
    for (let i = 0; i < 4; i++) F[i] = lerp(F[i], i === lit ? 1 : 0, k);
    u.uFig.value.set(F[0], F[1], F[2], F[3]);
  }

  /**
   * The passes of its own: where the crystals stand, what is behind the glass, what the floor sees (only while there is
   * a floor, and once as it enters: the page's warm-up draws that frame, so the GPU has every pipeline before the show).
   */
  passes(all: boolean): void {
    const r = pageRenderer;
    if (!r) return;
    const was = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = true;
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(this.placeRt);
    r.render(this.placeScene, this.placeCam);
    this.u.uView.value.set(this.behindRt.width, this.behindRt.height);
    r.setRenderTarget(this.behindRt);
    r.render(this.behindScene, this.camera);
    if (all || this.u.uFloor.value > 0.004) { r.setRenderTarget(this.mirrorRt); r.render(this.mirrorScene, this.camera); }
    this.u.uView.value.copy(U.uRes.value);
    r.autoClear = auto;
    r.setRenderTarget(was);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------------------------
/** An octahedron of eight flat faces, COUNT times. */
function crystalGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [], face: number[] = [], corner: number[] = [];
  for (let i = 0; i < 8; i++) {
    const s = [i & 1 ? -1 : 1, i & 2 ? -1 : 1, i & 4 ? -1 : 1];
    const c = [[s[0], 0, 0], [0, s[1], 0], [0, 0, s[2]]];
    if (s[0] * s[1] * s[2] < 0) c.reverse(); // every face outward
    c.forEach(function (x, k) { pos.push(x[0], x[1], x[2]); face.push(s[0], s[1], s[2]); corner.push(k); });
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 1));
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT }, function (_, i) { return i; }), 1));
  g.instanceCount = COUNT;
  return g;
}
/** Four sides (0..3) and the floor (4): position holds along, up, which. */
function giftGeometry(): THREE.BufferGeometry {
  const p: number[] = [];
  for (let f = 0; f < 4; f++) p.push(-1, 0, f, 1, 0, f, 0, 1, f);
  p.push(-1, -1, 4, -1, 1, 4, 1, 1, 4, -1, -1, 4, 1, 1, 4, 1, -1, 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}
/** A strip of `n` by `m` cells over -1..1 or 0..1, for each of `many`. */
function strips(many: number, n: number, m: number, x0: number): THREE.BufferGeometry {
  const p: number[] = [], ix: number[] = [];
  for (let k = 0; k < many; k++) {
    const at = p.length / 3;
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) p.push(x0 + (1 - x0) * i / n, j / m, k);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = at + j * (n + 1) + i; ix.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  return g;
}
function bladeGeometry(): THREE.BufferGeometry { return strips(4, 1, 1, 0); }
function beamGeometry(): THREE.BufferGeometry { return strips(BEAMS, 12, 16, -1); }
function glintGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(Float32Array.from({ length: GLINTS }, function (_, i) { return i; }), 1));
  g.instanceCount = GLINTS;
  return g;
}
function moteGeometry(): THREE.BufferGeometry {
  const seed = new Float32Array(MOTES * 4), pos = new Float32Array(MOTES * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = hash(i * 1.37 + 5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  return g;
}

export function fractalPyramid(): FractalPyramid { return new FractalPyramid(); }
