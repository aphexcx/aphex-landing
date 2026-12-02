// Particles: the Aphex logo as a living cloud of light.
//
// The logo is always there: about a hundred thousand sparks sampled on the surface of the extruded logo (its faces
// and, brightest, its walls, so the letters keep a crisp outline). Around it a swarm changes shape every phrase:
// a halo, a planetary ring, a double helix, echoes of the logo swelling out of it, a vortex streaming at the camera.
// Dust drifts past, a dotted floor scrolls underneath with the logo mirrored in it, and light shafts and a horizon
// glow sit behind. Every particle is drawn as a short streak from where it was a moment ago to where it is now, so
// bursts, orbits and the journey leave trails, and particles far from the focal plane open into soft bokeh.
//
// Music: a kick makes a fifth of the logo's sparks leap off its surface and spring back, sends a shock front out
// through the letters, the swarm and the floor, and lunges the camera; the bar's first kick also throws a ring of
// sparks out round the logo, and each bar sweeps a band of light across the letters; each phrase morphs the swarm
// into its next shape (the logo stays) and moves the camera to its next path; the highs make sparks flare into
// four-point glints; the bass swells the floor; breakdowns slow everything to a drift and dim the floor and the
// shafts; a drop blows the swarm and a quarter of the logo's sparks outward and pulls them back in.
//
// Its own exit and entrance (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): the logo comes
// apart into its sparks. As it leaves, a slow wind takes them off the letters, the far end of the logo first, each
// spark flaring as it lets go and going out as it drifts away towards the lens, the swarm and the embers with them,
// until only the floor, the dust and the sky are left; as it comes in, the same wind brings them back and they
// settle into the letters. On a drop everything bursts out of one point of light at the logo's heart, each spark at
// its own speed, overshooting its place and settling, and the floor and the dust come back behind a front of light.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { logoGeometry, logoSdfTexture } from '../logo';
import { Base, persp } from './kit';

const N_LOGO = 110000;
const N_MIRROR = 40000;     // the reflection draws this many of the logo's sparks
const N_SWARM = 80000;
const N_DUST = 6000;
const N_EMBER = 14000;
const N_BLAST = 6000;
const FLOOR_NX = 150;
const FLOOR_NZ = 120;
const LOGO_DEPTH = 0.5;
const FLOOR_Y = -3.2;
const LAG = 0.05;           // seconds: a streak reaches back this far
const HIST = 24;            // snapshots kept for the streaks
const TRAVEL_WRAP = 1024;   // every travel-driven pattern repeats within this many beats
const SHAPES = 5;           // halo, ring, helix, echo, vortex
const STATE = 20;           // the state the streaks are drawn from: uSa..uSe (see HEAD)

// ---------------------------------------------------------------------------
// GLSL shared by every particle layer: state uniforms, and emit(), which draws one particle as a screen-space
// capsule from its earlier position to its current one, sized by perspective and depth of field.
const HEAD = GLSL_COMMON + /* glsl */ `
#define FLOOR_Y ${FLOOR_Y.toFixed(2)}
// state now: (time, travel, burst, shock radius) (shock amp, morph, pulse, drop) (shape a, shape b, spin, -)
// (the kick before's shock radius and amp, the bar's blast radius and amp)
// (its own move: how far the logo has come apart on the wind, how far the drop's burst still is in its point, -, -)
uniform vec4 uSa, uSb, uSc, uSd, uSe;
uniform vec4 uPa, uPb, uPc, uPd, uPe;   // the same a moment ago
uniform mat4 uPrevVP;         // the camera a moment ago
uniform float uFocus, uAperture, uGlintP, uSweep, uSweepAmp, uMaxStreak;
uniform float uKickG;          // the kick, scaled to zero in a breakdown like the scene's other kick reactions
uniform vec3 uLogoA, uLogoB, uSwA, uSwB, uHot;
attribute vec4 aA, aB, aC;
varying vec3 vCol;
varying vec3 vQ;   // position in the capsule, in radii: x along the streak, y across, z = half the streak's length
varying vec3 vFx;  // glint, comet tail, bokeh

// NaN guards: a square, never pow() of what can be negative; a unit vector, never normalize() of what can be zero
float sq(float x) { return x * x; }
vec3 unit(vec3 v) { return v / max(length(v), 1e-4); }

// The shock fronts of the last two kicks at distance d (k: how sharp, v: how fast relative to the logo's)
float shock(float d, vec4 sa, vec4 sb, vec4 sd, float k, float v) {
  return sb.x * exp(-sq((d - sa.w * v) * k)) + sd.y * exp(-sq((d - sd.x * v) * k));
}

// A few sparks at a time flare into four-point stars; p is the share of sparks lit at once.
float glintOf(float seed, float t, float p) {
  float s = t * 2.2 + seed * 17.0;
  float on = step(1.0 - p, hash11(mod(floor(s), 4096.0) * 7.31 + seed * 413.7));   // mod: precise after hours
  return on * sin(fract(s) * PI);
}

// Its own exit and entrance. Each of these is exactly nothing (no offset, x1, 1) while the show simply plays
// (apart = 0, point = 0), so the picture is then exactly the usual one.
// How far along its way off on the wind a spark is (0 home, 1 gone): each lets go at its own moment, the logo's
// downwind end (x = 5) first; x is a fixed place of the spark's (in the logo), r a random of its own.
float awayOf(float apart, float x, float r) {
  float o = clamp(0.55 * r + 0.45 * (0.5 - x * 0.0833), 0.0, 1.0);
  return smoothstep(o * 0.6, o * 0.6 + 0.4, apart);
}
// Where the wind has carried it, g of its way: off to the right, up and towards the lens, each on its own line,
// swirling a little as it goes (t: the scene's clock, so a spark held part of the way off still drifts).
vec3 windOf(float g, vec3 q, float t) {
  vec3 w = vec3(1.0, 0.45, 0.4) + (q - 0.5) * vec3(0.8, 1.0, 1.4);
  return w * (g * g * 10.0) + vec3(sin(t * 0.9 + q.x * 40.0), sin(t * 0.7 + q.y * 40.0), cos(t * 0.8 + q.z * 40.0)) * g * 0.8;
}
// Its light on the way: it flares as it lets go and goes out as it drifts off.
float fadeOf(float g) { return (1.0 + 0.9 * sin(g * PI)) * (1.0 - smoothstep(0.3, 1.0, g)); }
// The drop's burst: how far out of the point a spark is (0 in the point, past 1 as it overshoots, 1 at home);
// each at its own speed (r), all of them home exactly when the burst is over.
float burstOf(float point, float r) {
  float a = clamp((1.0 - point) / (1.0 - 0.45 * r), 0.0, 1.0);
  float x = a - 1.0;
  return 1.0 + x * x * (2.70158 * x + 1.70158);
}
// And its front: how far from the logo's heart the world has come back (80 at rest: past all of it); 1 inside.
float revealOf(float d, float point) {
  float R = 80.0 * (1.0 - point * point * point);
  return 1.0 - smoothstep(R - 6.0, R, d);
}

// camBlur: how much of the camera's own motion the streak shows (the logo keeps its shape under camera moves)
void emit(vec3 p1, vec3 p0, float wsize, vec3 col, float glint, float tail, float maxStreak, float dof, float camBlur) {
  mat4 vp = projectionMatrix * viewMatrix;
  vec4 c1 = vp * vec4(p1, 1.0);
  vec4 c0 = mix(vp * vec4(p0, 1.0), uPrevVP * vec4(p0, 1.0), camBlur);
  if (c1.w < 0.2 || dot(col, col) < 1e-7) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vCol = vec3(0.0); vQ = vec3(0.0); vFx = vec3(0.0);
    return;
  }
  if (c0.w < 0.2) c0 = c1;
  vec2 hr = 0.5 * uRes;
  vec2 s1 = c1.xy / c1.w * hr;
  vec2 s0 = c0.xy / c0.w * hr;
  float rpx = min(wsize * projectionMatrix[1][1] * hr.y / c1.w, 0.02 * uRes.y);
  float coc = min(dof * uAperture * abs(c1.w - uFocus) / c1.w * hr.y, 0.045 * uRes.y);
  float r = max(sqrt(rpx * rpx + coc * coc), 0.7);
  float e = min(1.0, (rpx * rpx + 0.3) / (r * r));      // a blurred spark spreads its light over its disc
  e *= smoothstep(0.3, 2.5, c1.w);                       // and fades as it reaches the lens
  float bokeh = smoothstep(2.5, 9.0, coc);
  glint *= 1.0 - bokeh;
  vec2 d = s1 - s0;
  float L = length(d);
  float Lm = maxStreak * uRes.y / 1080.0;
  if (L > Lm) { d *= Lm / L; L = Lm; }
  vec2 u = L > 0.01 ? d / L : vec2(1.0, 0.0);
  vec2 v = vec2(-u.y, u.x);
  e *= r / (r + 0.6 * L);                                 // and a streak along its length
  float R = r * (1.3 + 6.0 * glint);
  float hu = 0.5 * L + R;
  vec2 sp = s1 - 0.5 * d + u * position.x * hu + v * position.y * R;
  gl_Position = vec4(sp / hr * c1.w, c1.z, c1.w);
  vQ = vec3(position.x * hu / r, position.y * R / r, 0.5 * L / r);
  vCol = col * e;
  vFx = vec3(glint, tail, bokeh);
}
`;

const FS = /* glsl */ `
varying vec3 vCol;
varying vec3 vQ;
varying vec3 vFx;
void main() {
  float x = max(abs(vQ.x) - vQ.z, 0.0);
  float d2 = x * x + vQ.y * vQ.y;
  float a = exp(-3.0 * d2);
  // out of focus: a soft disc with a faint rim, like a lens's bokeh (same light as the spark it replaces)
  float d = sqrt(d2);
  float disc = (1.0 - smoothstep(0.82, 1.0, d)) * (0.75 + 0.5 * smoothstep(0.55, 0.92, d)) * 0.36;
  a = mix(a, disc, vFx.z);
  // comets: a bright head and a fading tail
  a *= mix(1.0, 0.08 + 0.92 * smoothstep(-vQ.z - 1.0, vQ.z + 0.5, vQ.x), vFx.y);
  if (vFx.x > 0.0) {
    float ax = abs(vQ.x), ay = abs(vQ.y);
    a += vFx.x * 0.55 * (exp(-ay * 7.0 - ax * 0.42) + exp(-ax * 7.0 - ay * 0.42));
  }
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

// The logo's sparks. aA.xyz: a point on the surface of the extruded logo, aA.w: 0 front face, 1 back face, 2 wall;
// aB: random; aC.xyz: the surface's outward normal, aC.w: random.
const LOGO_VS = HEAD + /* glsl */ `
float own() { return fract(aB.x * 5.37 + aC.w * 3.11); }   // the spark's random for its own move
vec3 logoPos(vec4 sa, vec4 sb, vec4 sd, vec4 se) {
  vec3 p = aA.xyz;
  vec3 n = aC.xyz;
  float t = sa.x;
  // alive: each spark wanders a hair, more with the highs
  p += vec3(sin(t * 1.7 + aB.y * 31.0), cos(t * 1.3 + aB.z * 29.0), sin(t * 1.1 + aB.w * 23.0))
       * (0.006 + 0.022 * uHigh * uInt);
  // the kick: a fifth of the sparks leap off the surface and spring back; the rest hold the letter
  vec3 dir = unit(n * 0.8 + vec3(p.x * 0.05, p.y * 0.25, 0.45) + (aB.xyz - 0.5) * 0.9);
  float leap = smoothstep(0.8, 1.0, aB.w);
  p += dir * sa.z * (0.05 + 1.8 * leap);
  // the kick's shock front runs out from the middle through the letters (a ripple: it lights them more than it moves them)
  float dd = length(p.xy);
  float wave = shock(dd, sa, sb, sd, 1.5, 1.0);
  p += vec3(p.xy / max(dd, 0.3) * 0.06, 0.18) * wave;
  // a drop blows a loose quarter away; it falls back in as the flash fades
  p += dir * sb.w * step(0.75, aC.w) * (1.0 + 4.0 * aB.y);
  // its own move: the wind takes it off the letter, or the drop's burst throws it out of the point
  p += windOf(awayOf(se.x, aA.x, own()), aB.zwy, t);
  return p * burstOf(se.y, own());
}
void main() {
  vec3 p1 = logoPos(uSa, uSb, uSd, uSe);
  vec3 p0 = logoPos(uPa, uPb, uPd, uPe);
  float wall = step(1.5, aA.w);
  float shade = 1.0;
#ifdef MIRROR
  float above = p1.y - FLOOR_Y;
  p1.y = 2.0 * FLOOR_Y - p1.y;
  p0.y = 2.0 * FLOOR_Y - p0.y;
  float rip = sin(p1.x * 1.7 + uSa.x * 1.9) * 0.035 + sin(p1.x * 0.6 - uSa.x * 1.1) * 0.05;
  p1.z += rip; p0.z += rip;
  shade = above > 0.0 ? 0.2 * exp(-max(above - 2.2, 0.0) * 0.55) : 0.0;   // a spark under the floor has none
#endif
  float size = mix(0.0135, 0.011, wall) * (0.7 + 0.6 * aB.y);
  // colour by depth: the face in the bright colour, the back in the second, the walls between and hotter
  float zc = clamp(aA.z / ${LOGO_DEPTH.toFixed(2)} + 0.5, 0.0, 1.0);
  vec3 c = mix(uLogoB, uLogoA, zc * zc);
  c = mix(c, uLogoA, wall * 0.35);
  // the bar's sweep: a band of light runs across the letters
  float band = exp(-sq((aA.x + 0.3 * aA.y - uSweep) * 1.5)) * uSweepAmp;
  float rim = wall * pow(max(0.0, dot(aC.xy, vec2(cos(uSc.z * 1.7), sin(uSc.z * 1.7)))), 3.0);
  float scan = 1.0 - (1.0 - wall) * 0.35 * smoothstep(0.3, 1.0, sin(aA.y * 34.0 - uSa.x * 1.5));
  float lift = (0.6 + 1.2 * wall + 1.6 * rim) * scan * (0.85 + 0.35 * uBeat + 0.2 * uKickG) + 1.6 * band;
  // sparks thrown off by the kick or the drop burn hotter
  lift += abs(uSa.z) * 3.0 * smoothstep(0.8, 1.0, aB.w) + uSb.w * 1.5 * step(0.75, aC.w);
  lift += 1.1 * shock(length(aA.xy), uSa, uSb, uSd, 1.5, 1.0);
  // its own move: a spark flares and goes out on the wind; out of the drop's point its light grows with it
  float mv = fadeOf(awayOf(uSe.x, aA.x, own())) * min(1.0, burstOf(uSe.y, own()));
  vec3 col = c * 0.115 * lift * shade * mv;
  float g = glintOf(aB.x, uSa.x, uGlintP) * shade * min(1.0, mv);
  emit(p1, p0, size, col + uHot * g * 1.6, g, 0.0, uMaxStreak * 0.45, 1.0, 0.2);
}`;

// The swarm. aA: random (where in a shape); aB: random (look, timing); aC.xy: a point on the logo's outline.
const SWARM_VS = HEAD + /* glsl */ `
vec4 shape(float s, vec4 sa, vec4 sc) {
  float t = sa.x, tr = sa.y, spin = sc.z;
  vec4 r = aA;
  if (s < 0.5) {
    // halo: a shell round the logo whose latitudes turn at their own rates and ripple
    float z = 1.0 - 2.0 * r.x;
    float rr = sqrt(max(0.0, 1.0 - z * z));
    float th = r.y * TAU + spin * (0.55 + 0.45 * z);
    float R = 7.2 * (1.0 + 0.045 * sin(z * 17.0 - t * 2.6));
    return vec4(vec3(cos(th) * rr * 1.2, z * 0.78, sin(th) * rr) * R, 1.0);
  }
  if (s < 1.5) {
    // ring: a planetary ring with gaps, tilted so it passes in front of the logo and behind it
    float band = floor(r.x * 5.0);
    float rad = 6.6 + band * 0.95 + fract(r.x * 5.0) * 0.6;
    float th = r.y * TAU + spin * pow(7.0 / rad, 1.5) * 1.3;
    vec3 q = vec3(cos(th) * rad, (r.z - 0.5) * 0.12, sin(th) * rad);
    q.yz = rot(1.22) * q.yz;
    q.xy = rot(0.2) * q.xy;
    return vec4(q, 1.0);
  }
  if (s < 2.5) {
    // helix: two strands and their rungs wound round the logo's length
    float x = (r.x * 2.0 - 1.0) * 10.0;
    float rung = step(0.78, r.z);
    float xr = rung > 0.5 ? (floor(x * 1.3) + 0.5) / 1.3 : x;
    float a0 = xr * 0.62 + spin * 1.6;
    vec3 A = vec3(xr, cos(a0) * 2.5, sin(a0) * 2.5);
    vec3 B = vec3(xr, -cos(a0) * 2.5, -sin(a0) * 2.5);
    vec3 q = rung > 0.5 ? mix(A, B, r.w) : (r.y < 0.5 ? A : B);
    q += (aB.zxy - 0.5) * 0.24;
    return vec4(q, 1.0 - smoothstep(7.5, 10.0, abs(x)));
  }
  if (s < 3.5) {
    // echo: outlines of the logo swell out of it and sink back into the dark, a tunnel of logos
    float k = fract(r.x + tr * 0.0625);
    float sc2 = 1.08 + 3.6 * k;
    vec3 q = vec3(aC.xy * sc2, -0.5 - k * 9.0) + (aB.xyz - 0.5) * 0.04 * sc2;
    return vec4(q, sin(k * PI) * 1.2);
  }
  // vortex: a spiral tunnel pouring out from behind the logo and past the camera
  float zz = 14.0 - mod(r.x * 80.0 - tr * 2.5, 80.0);
  float rad = 6.2 + 1.1 * sin(zz * 0.13 + t * 0.4) + (r.z - 0.5) * 1.4;
  float th = r.y * TAU + zz * 0.11 + spin * 0.6;
  return vec4(cos(th) * rad, sin(th) * rad * 0.8, zz, smoothstep(-66.0, -50.0, zz));
}
float own() { return fract(aB.w * 5.37 + aA.w * 3.11); }   // the spark's random for its own move
vec4 swarmPos(vec4 sa, vec4 sb, vec4 sc, vec4 sd, vec4 se) {
  vec4 P = shape(sc.x, sa, sc);
  if (sb.y > 0.0) {
    // morphing: each spark leaves at its own moment and arcs out on its way to the next shape
    float m = smoothstep(aB.w * 0.5, aB.w * 0.5 + 0.5, sb.y);
    vec4 Q = shape(sc.y, sa, sc);
    P = mix(P, Q, m);
    P.xyz += unit(aB.xyz - 0.5 + vec3(0.0, 0.0, 0.01)) * sin(m * PI) * 2.4;
  }
  vec3 p = P.xyz * (1.0 + sb.z * 0.07);
  float d = length(p);
  vec3 o = p / max(d, 0.5);
  p += o * shock(d, sa, sb, sd, 0.7, 1.0) * 0.7;
  p += o * sb.w * (3.0 + 10.0 * aB.z);
  p += vec3(sin(sa.x * 0.9 + aB.x * 40.0), cos(sa.x * 0.7 + aB.y * 40.0), 0.0) * 0.04;
  // its own move: the wind takes it off with the logo (in the order of the logo's outline point it carries), or
  // the drop's burst throws it out of the point
  p += windOf(awayOf(se.x, aC.x, own()), aB.yzx, sa.x);
  return vec4(p * burstOf(se.y, own()), P.w);
}
void main() {
  vec4 q1 = swarmPos(uSa, uSb, uSc, uSd, uSe);
  float comet = step(0.986, aB.w);
  vec4 q0 = comet > 0.5
    ? swarmPos(vec4(uSa.x, uSa.y - 0.5, uSa.zw), uSb, vec4(uSc.xy, uSc.z - 0.3, uSc.w), uSd, uSe)
    : swarmPos(uPa, uPb, uPc, uPd, uPe);
  float big = step(0.97, aB.z);
  float size = (0.011 + 0.014 * aB.y) * (1.0 + 2.0 * big + 0.8 * comet);
  // colour by depth: sparks in front of the logo run hot, those behind it cool
  float dz = clamp(q1.z / 9.0 + 0.5, 0.0, 1.0);
  vec3 c = mix(uSwB, uSwA, dz * 0.7 + aB.x * 0.3);
  c = mix(c, uHot, step(0.93, aB.x) * 0.85);
  float mv = fadeOf(awayOf(uSe.x, aC.x, own())) * min(1.0, burstOf(uSe.y, own()));   // its own move's light
  float b = 0.085 * clamp(q1.w, 0.0, 1.5) * (0.6 + 0.45 * uBeat * uInt + 0.25 * uKickG) * (1.0 + 2.2 * comet + 0.6 * big) * mv;
  float g = glintOf(aB.y, uSa.x, uGlintP * 2.0) * step(0.2, q1.w) * min(1.0, mv);
  emit(q1.xyz, q0.xyz, size, c * b + uHot * g * 1.4, g, comet, uMaxStreak * (1.0 + 4.0 * comet), 0.5, 1.0);
}`;

// Embers: sparks that peel off the letters' edges, rise and swirl away, cooling as they go. Same attributes as
// the logo's sparks (a wall point, random, normal).
const EMBER_VS = HEAD + /* glsl */ `
float own() { return fract(aB.y * 5.37 + aC.w * 3.11); }   // the ember's random for its own move
vec3 emberPos(vec4 sa, vec4 sb, vec4 se, out float age) {
  float life = 2.4 + 2.2 * aB.x;
  age = fract(sa.x / life + aB.y);
  float t = age * life;
  vec3 p = aA.xyz + aC.xyz * 0.03;
  vec3 v = aC.xyz * 0.3 + vec3(0.0, 0.5, -0.3) * (0.5 + 0.9 * aB.z);
  p += v * t + vec3(sin(t * 1.3 + aB.w * 30.0), sin(t * 1.1 + aB.z * 25.0), cos(t * 0.9 + aB.x * 20.0)) * age * age * 1.1;
  vec3 o = unit(p - vec3(0.0, 0.0, -1.0));
  p += o * (sa.z * 1.4 * (0.3 + age) + sb.w * (2.0 + 6.0 * aB.z));
  // its own move: it goes with the wall it rose from (on the wind, or out of the drop's point)
  p += windOf(awayOf(se.x, aA.x, own()), aB.wxz, sa.x);
  return p * burstOf(se.y, own());
}
void main() {
  float age, age0;
  vec3 p1 = emberPos(uSa, uSb, uSe, age);
  vec3 p0 = emberPos(uPa, uPb, uPe, age0);
  if (age0 > age) p0 = p1;                      // reborn: no streak back from where it died
  float fade = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.45, 1.0, age))
             * fadeOf(awayOf(uSe.x, aA.x, own())) * min(1.0, burstOf(uSe.y, own()));
  vec3 c = mix(uHot, mix(uLogoB, uSwB, 0.5), smoothstep(0.0, 0.5, age));
  float b = 0.28 * fade * (0.7 + 0.5 * uBeat * uInt + 0.4 * uHigh);
  emit(p1, p0, 0.016 * (1.0 - 0.6 * age) * (0.6 + 0.8 * aB.w), c * b, 0.0, 0.0, uMaxStreak, 1.0, 1.0);
}`;

// The blast: on the bar's first kick, a ring of sparks thrown out round the logo. aA, aB: random.
const BLAST_VS = HEAD + /* glsl */ `
// an ellipse just outside the logo's outline, growing from there
vec3 blastPos(float R, float t, vec4 se) {
  float a = aA.x * TAU;
  float k = R * (0.92 + 0.16 * aB.x);
  return vec3(cos(a) * (5.9 + k), sin(a) * (1.75 + k * 0.7), (aB.y - 0.5) * 0.3 * (1.0 + R * 0.1) - 0.3)
         * burstOf(se.y, aB.z);                 // its own move: out of the drop's point with the rest
}
void main() {
  float R1 = uSd.z * 0.85, R0 = uPd.z * 0.85;
  float A = uSd.w;
  vec3 p1 = blastPos(R1, uSa.x, uSe);
  vec3 p0 = blastPos(R0, uPa.x, uPe);
  if (R0 > R1) p0 = p1;                         // a new kick restarts the ring: no streak back across the screen
  // (as the logo comes apart on the wind its ring goes out with it)
  float b = A * A * exp(-R1 * 0.22) * smoothstep(0.0, 0.4, R1) * 0.8 * (1.0 - uSe.x) * min(1.0, burstOf(uSe.y, aB.z));
  vec3 c = mix(uHot, uLogoB, aB.z * 0.7);
  emit(p1, p0, 0.016 + 0.01 * aB.w, c * b, 0.0, 0.0, uMaxStreak * 1.4, 0.6, 1.0);
}`;

// Dust and motes in a box round the camera's path, streaming past with the journey. aA: where; aB: random.
const DUST_VS = HEAD + /* glsl */ `
vec3 dustPos(vec4 sa) {
  float z = 20.0 - mod(aA.z * 64.0 - sa.y * 2.0, 64.0);
  return vec3((aA.x - 0.5) * 64.0 + sin(sa.x * 0.3 + aB.x * 20.0) * 0.5,
              -6.0 + aA.y * 22.0 + cos(sa.x * 0.25 + aB.y * 20.0) * 0.4, z);
}
void main() {
  vec3 p1 = dustPos(uSa);
  vec3 p0 = dustPos(uPa);
  float mote = step(0.955, aB.z);
  float size = (0.012 + 0.016 * aB.y) * (1.0 + 4.0 * mote);
  // (on a drop it comes back behind the burst's front)
  float fade = smoothstep(-44.0, -30.0, p1.z) * revealOf(length(p1), uSe.y);
  vec3 c = mix(uSwB, uSwA, aB.x) * (0.07 + 0.22 * mote) * fade * (0.8 + 0.3 * uBeat * uInt);
  float g = glintOf(aB.w, uSa.x, uGlintP * 3.0) * fade;
  emit(p1, p0, size, c + uHot * g * 0.3, g, 0.0, uMaxStreak * 1.5, 1.5, 1.0);
}`;

// The floor: a jittered grid of dots that scrolls with the journey, swells with the bass and carries a ring out
// from under the logo on every kick. aA.xy: grid place (0..1).
const FLOOR_VS = HEAD + /* glsl */ `
vec3 floorPos(vec4 sa, vec4 sb, vec4 sd, out float ring) {
  float z = 16.0 - mod(aA.y * 64.0 - sa.y * 2.0, 64.0);
  vec3 p = vec3((aA.x - 0.5) * 96.0, FLOOR_Y, z);
  float r = length(p.xz);
  p.y += 0.2 * (0.35 + uBass) * sin(r * 0.7 - sa.x * 2.4) * exp(-r * 0.035);
  ring = shock(r, sa, sb, sd, 0.45, 1.3);
  p.y += ring * 0.5;
  return p;
}
void main() {
  float ring, ring0;
  vec3 p1 = floorPos(uSa, uSb, uSd, ring);
  vec3 p0 = floorPos(uPa, uPb, uPd, ring0);
  float dist = length(p1 - cameraPosition);
  float fog = exp(-dist * 0.035) * smoothstep(-48.0, -36.0, p1.z);
  vec3 c = mix(uSwB, uLogoA, min(1.0, ring)) * (0.12 + 2.2 * ring) * fog * (0.85 + 0.3 * uBeat * uInt)
          * (0.3 + 0.7 * clamp(uInt, 0.0, 1.0));
  // its own move: on a drop the floor comes back behind the burst's front, a ring of light running out on it
  float r = length(p1.xz), pt = uSe.y;
  c = c * revealOf(r, pt) + uLogoA * fog * pt * 0.9 * exp(-sq((r - 80.0 * (1.0 - pt * pt * pt)) * 0.3));
  emit(p1, p0, 0.02 + 0.01 * aB.x, c, 0.0, 0.0, uMaxStreak * 0.2, 0.6, 0.5);
}`;

// Behind everything: a dark sky with a nebula, a glow along the horizon and light shafts from behind the logo.
const SKY_VS = 'varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.999, 1.0); }';
const SKY_FS = GLSL_COMMON + /* glsl */ `
uniform mat4 uInvProj, uCamWorld;
uniform vec2 uLogoScr;
uniform vec3 uSkyA, uSkyB;
uniform float uShaft, uClock;
varying vec2 vNdc;
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(i, vec3(1.0, 57.0, 113.0));
  return mix(mix(mix(hash11(n), hash11(n + 1.0), f.x), mix(hash11(n + 57.0), hash11(n + 58.0), f.x), f.y),
             mix(mix(hash11(n + 113.0), hash11(n + 114.0), f.x), mix(hash11(n + 170.0), hash11(n + 171.0), f.x), f.y), f.z);
}
void main() {
  vec4 v = uInvProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize((uCamWorld * vec4(v.xyz / v.w, 0.0)).xyz);
  float h = dir.y;
  vec3 col = uSkyB * 0.005;
  // the horizon: a thin bright line in a wide haze
  col += uSkyB * (exp(-abs(h) * 40.0) * 0.06 + exp(-abs(h) * 7.0) * 0.018) * (1.0 + 0.35 * uBeat * uInt);
  // a nebula above it
  vec3 np = dir * 2.2 + vec3(0.0, 0.0, uClock * 0.012);
  float n = vn(np) * 0.55 + vn(np * 2.1 + 3.0) * 0.3 + vn(np * 4.3 + 7.0) * 0.15;
  col += mix(uSkyB, uSkyA, n) * pow(n, 3.5) * 0.11 * smoothstep(-0.02, 0.3, h);
  // light shafts from behind the logo, turning slowly
  vec2 q = (vNdc - uLogoScr) * vec2(uRes.x / uRes.y, 1.0);
  float l = length(q);
  vec2 dq = rot(uClock * 0.03) * (q / max(l, 1e-4));
  float s1 = vn(vec3(dq * 3.0, uClock * 0.05));
  float s2 = vn(vec3(dq * 8.0 + 5.0, -uClock * 0.07));
  float rays = pow(s1, 3.0) * 0.8 + pow(s2, 5.0) * 0.9;
  col += uSkyA * rays * uShaft * exp(-l * 1.25) * smoothstep(0.02, 0.3, l) * 0.35;
  col += uSkyA * exp(-l * l * 5.0) * 0.03 * uShaft;
  gl_FragColor = vec4(col, 1.0);
}`;

// A soft copy of the logo glowing behind the sparks (the shared logo texture, blurred by its mipmaps).
const CARD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const CARD_FS = /* glsl */ `
uniform sampler2D uLogo;
uniform vec3 uGlowCol;
uniform float uGlow;
varying vec2 vUv;
// one blurred tap of the logo's glow, fading out just past the texture's edges (the A and the X touch them, and the
// clamped edge column would otherwise smear sideways to the card's ends; a hard cut would leave a straight edge)
float tap(vec2 uv, float bias) {
  vec2 inb = smoothstep(vec2(-0.08), vec2(0.0), uv) * (1.0 - smoothstep(vec2(1.0), vec2(1.08), uv));
  return texture2D(uLogo, uv, bias).g * inb.x * inb.y;
}
void main() {
  vec2 uv = (vUv - 0.5) * vec2(1.6, 2.0) + 0.5;      // the plane is 1.6x the logo's box wide, 2x tall
  vec2 e = smoothstep(vec2(0.0), vec2(0.25), vUv) * (1.0 - smoothstep(vec2(0.75), vec2(1.0), vUv));
  float g = tap(uv, 2.0) * 0.5;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    vec2 o = vec2(cos(a) * 0.035, sin(a) * 0.13);
    g += (tap(uv + o, 3.0) + tap(uv + o * 2.2, 4.0)) * 0.11;
  }
  gl_FragColor = vec4(uGlowCol * g * uGlow * e.x * e.y, 1.0);
}`;

// ---------------------------------------------------------------------------
// Points on the extruded logo's surface. The walls are what draw a letter's outline when seen from the front;
// the X's two strokes overlap, so wall points that fall inside the other stroke are left out (the logo's own
// distance field says where the inside is), and the field's gradient gives each wall point its outward normal.

interface Surface { pos: Float32Array; nrm: Float32Array; kind: Float32Array; }

/** Builds the logo's distance field and extruded triangles once; the returned sampler draws points from them. */
function logoSurfaceSampler(): (n: number, wallShare: number, frontShare: number) => Surface {
  const sdfTex = logoSdfTexture() as THREE.DataTexture;
  const sd = sdfTex.image.data as Uint8Array;
  sdfTex.dispose();
  const SW = 512, SH = 128;
  function sdf(x: number, y: number): number {
    const px = Math.max(0, Math.min(SW - 1, Math.round((x * 120 + 600) * SW / 1200)));
    const py = Math.max(0, Math.min(SH - 1, Math.round((150 - y * 120) * SW / 1200)));
    return sd[((SH - 1 - py) * SW + px) * 4] / 255 - 0.5;
  }

  const raw = logoGeometry({ depth: LOGO_DEPTH, bevel: 0 });
  const g = raw.index ? raw.toNonIndexed() : raw;
  const P = (g.getAttribute('position') as THREE.BufferAttribute).array as ArrayLike<number>;
  g.dispose();                                         // never drawn: only its triangles are read, below
  if (g !== raw) raw.dispose();
  const tris = Math.floor(P.length / 9);
  const capCum: number[] = [], capIdx: number[] = [];
  const wallCum: number[] = [], wallIdx: number[] = [];
  let capA = 0, wallA = 0;
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2];
    const vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const len = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (len < 1e-9) continue;
    const area = len / 2;
    if (Math.abs(cz) / len > 0.9) { capA += area; capCum.push(capA); capIdx.push(t); }
    else { wallA += area; wallCum.push(wallA); wallIdx.push(t); }
  }
  function pick(cum: number[], idx: number[], total: number): number {
    const x = Math.random() * total;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; }
    return idx[lo];
  }
  return function (n: number, wallShare: number, frontShare: number): Surface {
    const out: Surface = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), kind: new Float32Array(n) };
    const nWall = Math.round(n * wallShare);
    const nFront = Math.round(n * frontShare);
    let i = 0, guard = 0;
    while (i < n && guard < n * 20) {
      guard++;
      const wall = i < nWall;
      const t = wall ? pick(wallCum, wallIdx, wallA) : pick(capCum, capIdx, capA);
      let a = Math.random(), b = Math.random();
      if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const o = t * 9;
      const x = P[o] + (P[o + 3] - P[o]) * a + (P[o + 6] - P[o]) * b;
      const y = P[o + 1] + (P[o + 4] - P[o + 1]) * a + (P[o + 7] - P[o + 1]) * b;
      let z = P[o + 2] + (P[o + 5] - P[o + 2]) * a + (P[o + 8] - P[o + 2]) * b;
      let nx = 0, ny = 0, nz = 0, kind = 0;
      if (wall) {
        if (sdf(x, y) < -0.07) continue;               // an inner wall of the X: inside the logo
        const e = 0.03;
        nx = sdf(x + e, y) - sdf(x - e, y);
        ny = sdf(x, y + e) - sdf(x, y - e);
        const l = Math.sqrt(nx * nx + ny * ny) || 1;
        nx /= l; ny /= l;
        kind = 2;
      } else {
        // caps: the first share become the front face, the rest the back
        const front = i - nWall < nFront;
        z = (front ? 0.5 : -0.5) * LOGO_DEPTH;
        nz = front ? 1 : -1;
        kind = front ? 0 : 1;
      }
      out.pos[i * 3] = x; out.pos[i * 3 + 1] = y; out.pos[i * 3 + 2] = z;
      out.nrm[i * 3] = nx; out.nrm[i * 3 + 1] = ny; out.nrm[i * 3 + 2] = nz;
      out.kind[i] = kind;
      i++;
    }
    return out;
  };
}

/** Shuffle n records of `size` floats in place, so any prefix is an even sample of the whole. */
function shuffle(arrs: Float32Array[], sizes: number[], n: number): void {
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    for (let k = 0; k < arrs.length; k++) {
      const a = arrs[k], s = sizes[k];
      for (let c = 0; c < s; c++) { const tmp = a[i * s + c]; a[i * s + c] = a[j * s + c]; a[j * s + c] = tmp; }
    }
  }
}

function randoms(n: number): Float32Array {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.random();
  return a;
}

function quadGeometry(count: number, aA: THREE.InstancedBufferAttribute, aB: THREE.InstancedBufferAttribute,
  aC: THREE.InstancedBufferAttribute): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aA', aA);
  g.setAttribute('aB', aB);
  g.setAttribute('aC', aC);
  g.instanceCount = count;
  return g;
}

function lumTo(out: THREE.Color, c: THREE.Color, L: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return out.copy(c).multiplyScalar(L / Math.max(l, 0.02));
}

interface Snap { t: number; s: Float32Array; vp: THREE.Matrix4; }

// Camera parameters: distance, yaw, height, sideways, look height, field of view, roll.
const NCAM = 7;

/** The logo as a cloud of sparks with a morphing swarm round it, on a journey that keeps time with the music. */
export class Particles extends Base {
  name = 'Particles';
  kind: Kind = 'both';
  bloom = 0.7;
  camera = persp(50);
  /**
   * Its own exit and entrance (transitions-interface.md): the logo comes apart into its sparks on a slow wind as it
   * leaves at a breakdown or moves on at a phrase, and the wind brings them back into the letters as it comes in at a
   * breakdown or a return; on a drop it bursts out of one point of light, inside the beat, after the cut.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' } },
  };

  private u = {
    uSa: { value: new THREE.Vector4() }, uSb: { value: new THREE.Vector4() }, uSc: { value: new THREE.Vector4() },
    uSd: { value: new THREE.Vector4() }, uSe: { value: new THREE.Vector4() },
    uPa: { value: new THREE.Vector4() }, uPb: { value: new THREE.Vector4() }, uPc: { value: new THREE.Vector4() },
    uPd: { value: new THREE.Vector4() }, uPe: { value: new THREE.Vector4() },
    uPrevVP: { value: new THREE.Matrix4() },
    uFocus: { value: 12 }, uAperture: { value: 0.02 }, uGlintP: { value: 0.002 },
    uSweep: { value: -99 }, uSweepAmp: { value: 0 }, uMaxStreak: { value: 70 }, uKickG: { value: 0 },
    uLogoA: { value: new THREE.Color(1, 1, 1) }, uLogoB: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uSwA: { value: new THREE.Color(0.5, 0.5, 0.5) }, uSwB: { value: new THREE.Color(0.2, 0.2, 0.2) },
    uHot: { value: new THREE.Color(1, 1, 1) },
  };
  private sky = {
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uLogoScr: { value: new THREE.Vector2() }, uSkyA: { value: new THREE.Color() }, uSkyB: { value: new THREE.Color() },
    uShaft: { value: 0.3 }, uClock: { value: 0 },
  };
  private card = { uGlowCol: { value: new THREE.Color() }, uGlow: { value: 0.3 } };

  // state
  private clock = 0;
  private trav = 0;
  private lastTravel = NaN;
  private burst = 0; private burstV = 0;
  private pulse = 0; private pulseV = 0;
  private shockR = 200; private shockA = 0; private shock2R = 200; private shock2A = 0;
  private blastR = 200; private blastA = 0; private blastAt = -99;
  private dropT = 99;
  private shapeA = 0; private shapeB = 0; private morph = 0; private morphStart = -1; private morphBeats = 4;
  private order: number[] = [];
  private spin = 0;
  private sweepT = 99;
  private camT = 0;
  private cam = new Float32Array(NCAM);
  private camV = new Float32Array(NCAM);
  private camTgt = new Float32Array(NCAM);
  private snapCam = true;
  private hist: Snap[] = [];
  private head = 0;
  private filled = 0;
  private state = new Float32Array(STATE);
  private vp = new THREE.Matrix4();
  private v3 = new THREE.Vector3();
  private tgt = { la: new THREE.Color(), lb: new THREE.Color(), sa: new THREE.Color(), sb: new THREE.Color(), hot: new THREE.Color(), ka: new THREE.Color(), kb: new THREE.Color() };
  private colInit = false;

  constructor() {
    super();
    for (let i = 0; i < HIST; i++) this.hist.push({ t: -1e9, s: new Float32Array(STATE), vp: new THREE.Matrix4() });
    const uni = Object.assign({}, U, this.u);
    const mat = (vs: string, defines?: Record<string, string>): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      uniforms: uni, vertexShader: vs, fragmentShader: FS, defines: defines || {},
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number): void => {
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.scene.add(mesh);
    };

    // Sky (drawn first, opaque)
    const skyMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u, this.sky), vertexShader: SKY_VS, fragmentShader: SKY_FS,
      depthTest: false, depthWrite: false,
    });
    add(new THREE.PlaneGeometry(2, 2), skyMat, -10);

    // The glow behind the logo (the shared logo texture spans the SVG's 1200x300 box: 10 x 2.5 world units)
    const cardMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.card), vertexShader: CARD_VS, fragmentShader: CARD_FS,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const cardGeo = new THREE.PlaneGeometry(16, 5);
    cardGeo.translate(0, 0, -0.6);
    add(cardGeo, cardMat, 1);

    // The logo's sparks (and their reflection: the first N_MIRROR of the same shuffled sparks)
    const sampleLogoSurface = logoSurfaceSampler();
    const s = sampleLogoSurface(N_LOGO, 0.48, 0.32);
    const la = new Float32Array(N_LOGO * 4), lc = new Float32Array(N_LOGO * 4);
    for (let i = 0; i < N_LOGO; i++) {
      la[i * 4] = s.pos[i * 3]; la[i * 4 + 1] = s.pos[i * 3 + 1]; la[i * 4 + 2] = s.pos[i * 3 + 2]; la[i * 4 + 3] = s.kind[i];
      lc[i * 4] = s.nrm[i * 3]; lc[i * 4 + 1] = s.nrm[i * 3 + 1]; lc[i * 4 + 2] = s.nrm[i * 3 + 2]; lc[i * 4 + 3] = Math.random();
    }
    shuffle([la, lc], [4, 4], N_LOGO);
    const lA = new THREE.InstancedBufferAttribute(la, 4);
    const lB = new THREE.InstancedBufferAttribute(randoms(N_LOGO * 4), 4);
    const lC = new THREE.InstancedBufferAttribute(lc, 4);
    add(quadGeometry(N_MIRROR, lA, lB, lC), mat(LOGO_VS, { MIRROR: '1' }), 3);
    add(quadGeometry(N_LOGO, lA, lB, lC), mat(LOGO_VS), 8);

    // Embers, born on the logo's walls
    const ne = N_EMBER;
    const ea = new Float32Array(ne * 4), ec = new Float32Array(ne * 4);
    const w = sampleLogoSurface(ne, 1, 0);
    for (let i = 0; i < ne; i++) {
      ea[i * 4] = w.pos[i * 3]; ea[i * 4 + 1] = w.pos[i * 3 + 1]; ea[i * 4 + 2] = w.pos[i * 3 + 2]; ea[i * 4 + 3] = 2;
      ec[i * 4] = w.nrm[i * 3]; ec[i * 4 + 1] = w.nrm[i * 3 + 1]; ec[i * 4 + 2] = w.nrm[i * 3 + 2]; ec[i * 4 + 3] = Math.random();
    }
    add(quadGeometry(ne, new THREE.InstancedBufferAttribute(ea, 4), new THREE.InstancedBufferAttribute(randoms(ne * 4), 4),
      new THREE.InstancedBufferAttribute(ec, 4)), mat(EMBER_VS), 7);

    // The floor
    const nf = FLOOR_NX * FLOOR_NZ;
    const fa = new Float32Array(nf * 4);
    for (let x = 0; x < FLOOR_NX; x++) {
      for (let z = 0; z < FLOOR_NZ; z++) {
        const i = (x * FLOOR_NZ + z) * 4;
        fa[i] = (x + 0.5 + (Math.random() - 0.5) * 0.7) / FLOOR_NX;
        fa[i + 1] = (z + 0.5 + (Math.random() - 0.5) * 0.7) / FLOOR_NZ;
      }
    }
    const fB = new THREE.InstancedBufferAttribute(randoms(nf * 4), 4);
    add(quadGeometry(nf, new THREE.InstancedBufferAttribute(fa, 4), fB, fB), mat(FLOOR_VS), 2);

    // The kick's blast ring
    const bA = new THREE.InstancedBufferAttribute(randoms(N_BLAST * 4), 4);
    const bB = new THREE.InstancedBufferAttribute(randoms(N_BLAST * 4), 4);
    add(quadGeometry(N_BLAST, bA, bB, bB), mat(BLAST_VS), 5);

    // Dust
    const dB = new THREE.InstancedBufferAttribute(randoms(N_DUST * 4), 4);
    add(quadGeometry(N_DUST, new THREE.InstancedBufferAttribute(randoms(N_DUST * 4), 4), dB, dB), mat(DUST_VS), 4);

    // The swarm; its echo shape needs points on the logo's outline
    const o = sampleLogoSurface(N_SWARM, 1, 0);
    const sc = new Float32Array(N_SWARM * 4);
    for (let i = 0; i < N_SWARM; i++) { sc[i * 4] = o.pos[i * 3]; sc[i * 4 + 1] = o.pos[i * 3 + 1]; }
    add(quadGeometry(N_SWARM, new THREE.InstancedBufferAttribute(randoms(N_SWARM * 4), 4),
      new THREE.InstancedBufferAttribute(randoms(N_SWARM * 4), 4), new THREE.InstancedBufferAttribute(sc, 4)), mat(SWARM_VS), 6);
  }

  enter(): void {
    this.clock = 0;
    this.lastTravel = NaN;
    this.burst = this.burstV = this.pulse = this.pulseV = 0;
    this.shockR = this.shock2R = this.blastR = 200; this.shockA = this.shock2A = this.blastA = 0; this.blastAt = -99;
    this.dropT = 99;
    this.order = [];
    this.shapeA = this.shapeB = this.nextShape();
    this.morph = 0; this.morphStart = -1;
    this.spin = Math.random() * Math.PI * 2;
    this.sweepT = 99;
    this.camT = Math.random() * 100;
    this.snapCam = true;
    this.filled = 0;
    this.colInit = false;
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.filled = 0; // a new aspect: the old camera must not leave streaks
  }

  private nextShape(): number {
    if (!this.order.length) {
      for (let i = 0; i < SHAPES; i++) this.order.push(i);
      for (let i = SHAPES - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = this.order[i]; this.order[i] = this.order[j]; this.order[j] = t; }
      if (this.order[SHAPES - 1] === this.shapeB) this.order.unshift(this.order.pop()!); // no repeat across a reshuffle
    }
    return this.order.pop()!;
  }

  private camTarget(v: number, T: number, out: Float32Array): void {
    // [distance, yaw, height, sideways, look height, fov, roll]
    if (v === 0) {        // in front, drifting
      out[0] = 12; out[1] = 0.3 * Math.sin(T * 0.13); out[2] = 0.7 + 0.9 * Math.sin(T * 0.09);
      out[3] = 0; out[4] = 0; out[5] = 50; out[6] = 0.04 * Math.sin(T * 0.11);
    } else if (v === 1) { // low over the floor, looking up at the logo and its reflection
      out[0] = 11; out[1] = 0.36 * Math.sin(T * 0.1 + 1); out[2] = -2.1 + 0.3 * Math.sin(T * 0.2);
      out[3] = 0; out[4] = 0.6; out[5] = 54; out[6] = 0.03 * Math.sin(T * 0.13);
    } else if (v === 2) { // close, gliding sideways past the letters
      out[0] = 9.3; out[1] = 0.12 * Math.sin(T * 0.12); out[2] = 0.3 + 0.5 * Math.sin(T * 0.15);
      out[3] = 3.4 * Math.sin(T * 0.16); out[4] = 0; out[5] = 56; out[6] = -0.06 * Math.sin(T * 0.16);
    } else {              // high, looking down over the floor
      out[0] = 13; out[1] = 0.42 * Math.sin(T * 0.08 + 2); out[2] = 5 + 0.8 * Math.sin(T * 0.11);
      out[3] = 0; out[4] = -0.7; out[5] = 48; out[6] = 0;
    }
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const inten = Math.max(0, Math.min(1.2, a.intensity || 0));
    const i1 = Math.min(1, inten);
    const bps = (a.bpm > 0 ? a.bpm : 124) / 60;
    this.clock += dt;

    // Travel: follow the director's (it wraps at 4096); ours wraps at TRAVEL_WRAP, where every pattern repeats
    if (isFinite(this.lastTravel)) {
      let d = f.travel - this.lastTravel;
      if (d < -2048) d += 4096;
      if (d > 0 && d < 64) this.trav += d;
    }
    this.lastTravel = f.travel;
    if (this.trav >= TRAVEL_WRAP) {
      this.trav -= TRAVEL_WRAP;
      for (let i = 0; i < HIST; i++) this.hist[i].s[1] -= TRAVEL_WRAP;
    }
    const fb = a.beatPhase || 0;
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * i1;

    // Kick: the logo's sparks leap and spring back, a shock front runs out, the swarm breathes. Scaled by how hard
    // the room is going, so a stray onset in a breakdown (a pad, a riser) leaves the rest calm.
    const hit = i1 < 0.25 ? 0 : i1 > 0.7 ? 1 : ((i1 - 0.25) / 0.45) * ((i1 - 0.25) / 0.45) * (3 - 2 * (i1 - 0.25) / 0.45);
    if (a.onKick && hit > 0) {
      this.burstV += 3.6 * hit;
      this.pulseV += 2.5 * hit;
      this.shock2R = this.shockR; this.shock2A = this.shockA;
      this.shockR = 0;
      this.shockA = hit;
      // the bar's first kick also throws the blast ring
      const bp = a.barPhase || 0;
      if ((bp < 0.15 || bp > 0.9) && f.beats - this.blastAt > 2) { this.blastR = 0; this.blastA = hit; this.blastAt = f.beats; }
    }
    const steps = Math.min(8, Math.ceil(dt * 240));
    const h = steps > 0 ? dt / steps : 0;
    for (let i = 0; i < steps; i++) {
      this.burstV += (-180 * this.burst - 9 * this.burstV) * h; this.burst += this.burstV * h;
      this.pulseV += (-60 * this.pulse - 6 * this.pulseV) * h; this.pulse += this.pulseV * h;
    }
    this.shockR = Math.min(200, this.shockR + dt * 15);
    this.shockA *= Math.exp(-dt * 1.8);
    this.shock2R = Math.min(200, this.shock2R + dt * 15);
    this.shock2A *= Math.exp(-dt * 1.8);
    this.blastR = Math.min(200, this.blastR + dt * 15);
    this.blastA *= Math.exp(-dt * 1.2);
    if (a.onDrop) this.dropT = 0;
    this.dropT = Math.min(99, this.dropT + dt);
    const drop = (1 - Math.exp(-this.dropT * 22)) * Math.pow(a.dropFlash || 0, 2);

    // Phrase: the swarm morphs into its next shape (the logo stays); slower in a breakdown
    if (a.onPhrase && f.beats > 2 && this.morphStart < 0) {
      this.shapeB = this.nextShape();
      this.morphStart = f.beats;
      this.morphBeats = inten > 0.45 ? 4 : 8;
    }
    if (this.morphStart >= 0) {
      // (a drop rounds the beat clock, which can step back a little: the morph then holds, it does not snap)
      const k = (f.beats - this.morphStart) / this.morphBeats;
      this.morph = Math.max(this.morph, 0.0001, Math.min(1, k));
      if (k >= 1) { this.shapeA = this.shapeB; this.morph = 0; this.morphStart = -1; }
    }
    // never wrapped: each spark turns at its own multiple of it, so no period is seamless (8 hours is ~13k rad)
    this.spin += dt * bps * (0.05 + 0.16 * i1);

    // Bar: a band of light sweeps across the letters (one beat from left to right)
    if (a.onBar) this.sweepT = 0;
    this.sweepT = Math.min(99, this.sweepT + dt);
    this.u.uSweep.value = -8 + this.sweepT * bps * 16;
    this.u.uSweepAmp.value = 0.35 + 0.65 * i1;

    // Its own exit and entrance (transitions-interface.md): how far the logo has come apart on the wind (`apart`),
    // or, on a drop, how far its burst still is in the point (`point`). Pure functions of exit / arrive, 0 while no
    // own move plays, so the picture is then exactly the usual one and a change called off runs back cleanly; the
    // streaks follow the move both ways, as it is in the state they are drawn from.
    const down = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    const point = f.moment === 'drop' ? down : 0;
    const apart = f.moment === 'drop' ? 0 : down;
    const ae = apart * apart * (3 - 2 * apart);

    // State now
    const s = this.state;
    s[0] = this.clock; s[1] = this.trav + shove; s[2] = this.burst; s[3] = this.shockR;
    s[4] = this.shockA; s[5] = this.morph; s[6] = this.pulse; s[7] = drop;
    s[8] = this.shapeA; s[9] = this.shapeB; s[10] = this.spin; s[11] = 0;
    s[12] = this.shock2R; s[13] = this.shock2A; s[14] = this.blastR; s[15] = this.blastA;
    s[16] = apart; s[17] = point; s[18] = 0; s[19] = 0;

    // Camera: each phrase picks the next path; the move to it glides over a few seconds
    this.camT += dt * (0.3 + 0.7 * i1);
    const cv = ((f.variant % 4) + 4) % 4;
    this.camTarget(cv, this.camT, this.camTgt);
    if (this.snapCam) { this.cam.set(this.camTgt); this.camV.fill(0); this.snapCam = false; }
    const w = 1.3;
    for (let i = 0; i < NCAM; i++) {
      this.camV[i] += (w * w * (this.camTgt[i] - this.cam[i]) - 2 * w * this.camV[i]) * dt;
      this.cam[i] += this.camV[i] * dt;
    }
    const c = this.cam;
    // a breakdown drifts the camera back for a wider, calmer picture (and so does the logo coming apart)
    const dist = c[0] + 2.2 * (1 - i1) - 0.5 * shove - 0.25 * this.burst + 2.6 * ae;
    const cx = c[3] + Math.sin(c[1]) * dist;
    this.camera.position.set(cx, c[2], Math.cos(c[1]) * dist);
    this.camera.up.set(Math.sin(c[6]), Math.cos(c[6]), 0);
    this.camera.lookAt(c[3] * 0.55, c[4], 0);
    this.camera.fov = c[5] + 0.6 * (a.kick || 0) * hit + 8 * drop;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.vp.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    // History for the streaks
    this.head = (this.head + 1) % HIST;
    const snap = this.hist[this.head];
    snap.t = this.clock; snap.s.set(s); snap.vp.copy(this.vp);
    if (this.filled === 0) {
      for (let i = 0; i < HIST; i++) { this.hist[i].t = this.clock; this.hist[i].s.set(s); this.hist[i].vp.copy(this.vp); }
    }
    this.filled = Math.min(HIST, this.filled + 1);
    let prev = snap;
    for (let k = 1; k < this.filled; k++) {
      const e = this.hist[(this.head - k + HIST) % HIST];
      prev = e;
      if (e.t <= this.clock - LAG) break;
    }
    const u = this.u, ps = prev.s;
    u.uSa.value.set(s[0], s[1], s[2], s[3]); u.uSb.value.set(s[4], s[5], s[6], s[7]); u.uSc.value.set(s[8], s[9], s[10], s[11]);
    u.uSd.value.set(s[12], s[13], s[14], s[15]);
    u.uPa.value.set(ps[0], ps[1], ps[2], ps[3]); u.uPb.value.set(ps[4], ps[5], ps[6], ps[7]); u.uPc.value.set(ps[8], ps[9], ps[10], ps[11]);
    u.uPd.value.set(ps[12], ps[13], ps[14], ps[15]); u.uSe.value.set(s[16], s[17], s[18], s[19]);
    u.uPe.value.set(ps[16], ps[17], ps[18], ps[19]);
    u.uPrevVP.value.copy(prev.vp);

    // Focus on the logo; a breakdown (and the logo coming apart) opens the lens for a dreamier picture; the drop's
    // burst draws long streaks out of its point
    this.u.uFocus.value = this.v3.set(0, 0, 0).applyMatrix4(this.camera.matrixWorldInverse).z * -1;
    this.u.uAperture.value = 0.012 + 0.01 * (1 - i1) + 0.012 * ae;
    this.u.uGlintP.value = 0.0003 + 0.0016 * Math.min(1.5, a.high || 0) * (0.3 + 0.7 * i1);
    this.u.uMaxStreak.value = 30 + 25 * i1 + 70 * point;
    this.u.uKickG.value = (a.kick || 0) * hit;

    // Colours: the logo's face is always the palette's brightest; each phrase routes the rest anew
    const ca = f.colors.a, cb = f.colors.b, cc = f.colors.c;
    const route = ((f.variant % 3) + 3) % 3;
    const T = this.tgt;
    lumTo(T.la, ca, 1.0);
    lumTo(T.lb, route === 1 ? cc : cb, 0.7);
    lumTo(T.sa, route === 2 ? ca : cb, 0.65);
    lumTo(T.sb, route === 1 ? cb : cc, 0.42);
    lumTo(T.hot, ca, 1.3);
    lumTo(T.ka, route === 1 ? cc : cb, 0.5);
    lumTo(T.kb, cc, 0.3);
    const ck = this.colInit ? 1 - Math.exp(-dt * 2) : 1;
    this.colInit = true;
    u.uLogoA.value.lerp(T.la, ck); u.uLogoB.value.lerp(T.lb, ck);
    u.uSwA.value.lerp(T.sa, ck); u.uSwB.value.lerp(T.sb, ck); u.uHot.value.lerp(T.hot, ck);
    this.sky.uSkyA.value.lerp(T.ka, ck); this.sky.uSkyB.value.lerp(T.kb, ck);
    this.card.uGlowCol.value.copy(u.uLogoB.value);
    // (the logo's glow goes with the logo in its own move: gone by the time most of its sparks are, so no blurred
    // ghost of the letters hangs where they were; and it comes back as they settle)
    const lg = (1 - ae) * (1 - point);
    this.card.uGlow.value = (0.16 + 0.2 * (a.beat || 0) * i1 + 0.12 * (a.bass || 0) * i1) * lg * lg * lg;

    // Sky
    this.sky.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    this.sky.uCamWorld.value.copy(this.camera.matrixWorld);
    this.v3.set(0, 0, 0).project(this.camera);
    this.sky.uLogoScr.value.set(this.v3.x, this.v3.y);
    // (the shafts shine from behind the logo: they go out as it comes apart)
    this.sky.uShaft.value = ((0.2 + 0.15 * i1) + 0.3 * (a.beat || 0) * i1 + 0.6 * drop) * (1 - ae);
    this.sky.uClock.value = this.clock;
  }
}
