// Chrome: the Aphex logo as a polished chrome object on a mirror stage.
//
// A hero shot you could touch. The extruded logo hovers above a black mirror
// floor and glides down an endless hall of light gates towards a giant ring
// that sits half sunk in the horizon. Laser fans fire out of the ring through
// haze, light shafts fall from above through drifting dust, and every kick
// sends a ring of light across the floor.
//
// The chrome reflects that world for real: its shader traces the reflected
// ray against the same floor, gates, ring, lasers and studio lights that the
// rest of the scene draws, so what you see in the letters is what is there.
// The floor shows a mirrored copy of the logo, gates and lasers.
//
// Kind 'both': with the kick in, the lasers chase on the beat, the gates and
// floor rings punch, a light sweeps across the letters every bar. In a
// breakdown it slows to a crawl: wide camera, a few slow beams, the shafts
// and the dust take over.
//
// Its own exit and entrance go through the mirror: the chrome sinks into the
// black floor, meeting its own reflection at the waterline, with a hot seam
// where it cuts the mirror and ripples running out across the floor, until
// only the stage is left; it comes in by rising out of it (on a drop, it
// bursts up through the surface inside the beat).

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { logoGeometry } from '../logo';
import { Base, ease, journey, persp } from './kit';

const NB = 24;            // laser beams
export const NG = 8;      // light gates in the hall (must divide 1024: see the hall in update())
const NS = 4;             // light shafts from above
const FLOOR_Y = -2.0;
export const GATE_SP = 12.0; // distance between gates
const GATE_W = 9.5;       // gate half width
const GATE_H = 9.8;       // gate height above the floor
const GATE_NEAR = 22.0;   // gates wrap from here back to the far end
const GATE_FAR = GATE_NEAR - GATE_SP * NG;
const RING_Z = -46.0;     // the backdrop ring's plane
const RING_Y = 1.6;
const RING_R = 15.0;
const BEAM_LEN = 110.0;
// Patterns laid out by an angle repeat a whole number of times per turn, so the angle's cut never shows
// (test/chrome-wrap.test.ts checks each against the shader's own formula).
export const RING_DASHES = 48;
export const RING_TICKS = 96;
export const SHAFT_CELLS = 7;
// The ring reads its spin through fract(x + spin) and fract(x - spin * 0.5): a wrap of 2 moves both by whole
// turns. The laser patterns read theirs through cos and sin: a wrap of TAU.
export const SPIN_WRAPS = { ring: 2, laser: Math.PI * 2 };
const DEPTH = 0.9;        // extrusion of the logo
// Its own move, through the mirror (see update()). The logo reaches 1.06 above its centre and sways by at most
// about 0.3, and the floor is 2 below: sunk by DEPTH its top is under the floor with room to spare.
export const SINK = {
  DEPTH: 3.7,             // how far the logo goes down, fully sunk
  TURN: 0.32,             // the turn it makes as it goes (radians about the vertical)
  LOOK: 0.9,              // the camera looks down after it by this much at the end
  CAM: 0.35,              // and comes down by this much
  RING_R0: 1.5,           // the ripples' radius as the move starts (they come out from under the logo)
  RING_R1: 12.0,          // and how far they run out over the move
  BACK: 1.70158,          // the drop's overshoot (a back-out ease: 10% of DEPTH above its place, then home)
};

function f(n: number): string { return n.toFixed(4); }

// ---------------------------------------------------------------------------
// The world, as functions of a ray: sky, ring, studio lights, floor, gates,
// lasers. Shared by the sky dome, the floor and the chrome's reflections.
const WORLD = /* glsl */ `
#define NB ${NB}
#define NG ${NG}
#define NS ${NS}
const float FLOOR_Y = ${f(FLOOR_Y)};
const float GATE_SP = ${f(GATE_SP)};
const float GATE_W = ${f(GATE_W)};
const float GATE_H = ${f(GATE_H)};
const float GATE_NEAR = ${f(GATE_NEAR)};
const float GATE_FAR = ${f(GATE_FAR)};
const float RING_Z = ${f(RING_Z)};
const float RING_Y = ${f(RING_Y)};
const float RING_R = ${f(RING_R)};
const float BEAM_LEN = ${f(BEAM_LEN)};
const float RING_DASHES = ${f(RING_DASHES)};
const float RING_TICKS = ${f(RING_TICKS)};
const float SHAFT_CELLS = ${f(SHAFT_CELLS)};
const float LOGO_HD = ${f(DEPTH / 2 + 0.07)};   // half the logo's depth, bevel included (logo space)
uniform vec3 uR0, uR1, uR2;          // routed palette: ring, lasers, gates/floor
uniform float uGateTravel, uGateShape, uRingShape, uRingShapeB, uRingMorph, uRingSpin, uCalm, uRingPulse, uGateFlash;
uniform vec2 uSweep, uSweepAmt;      // light sweeps behind the camera: bar sweep, slow sweep
uniform vec4 uBeamA[NB];             // origin.xyz, brightness
uniform vec4 uBeamB[NB];             // direction.xyz, colour (0..1: lasers to ring colour)
uniform vec4 uSpotA[NS];             // apex.xyz, cos(half angle)
uniform vec4 uSpotB[NS];             // axis.xyz, brightness
uniform vec4 uKickRing;              // ring radius / brightness for the last two kicks
uniform mat4 uLogoInv;               // world to logo space
// its own exit and entrance, through the mirror: the seam where the chrome cuts the floor, the ripples' radius,
// their brightness. All 0 while it simply plays (and every use of it sits behind a test of its own amount).
uniform vec4 uSink;

float sq(float x) { return x * x; }
// atan(y, x) that is defined at the origin
float atan2s(float y, float x) { return atan(y, abs(x) + abs(y) < 1e-7 ? 1.0 : x); }
// Value noise that repeats exactly every 'period' cells in x (for patterns round a cylinder).
float vnoiseP(vec2 p, float period) {
  vec2 i = floor(p), u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  float x0 = mod(i.x, period), x1 = mod(i.x + 1.0, period);
  float a = hash21(vec2(x0, i.y)), b = hash21(vec2(x1, i.y)), c = hash21(vec2(x0, i.y + 1.0)), d = hash21(vec2(x1, i.y + 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}

vec3 hazeCol() { return (uR2 * 0.55 + uR0 * 0.45) * 0.03; }

float gateZ(float k) { return GATE_FAR + mod(k * GATE_SP + uGateTravel, GATE_SP * float(NG)); }
// Gates come out of the haze far away and are gone before they reach the camera
float gateFade(float z) { return smoothstep(GATE_FAR, GATE_FAR + 26.0, z) * (1.0 - smoothstep(GATE_NEAR - 8.0, GATE_NEAR - 1.0, z)); }
// Brightness of a gate: flares as it passes the logo, punches on the kick
float gateGlow(float z) { return 0.22 + 1.0 * exp(-z * z * 0.05) + uGateFlash; }

// Distance to the gate's outline, in its own plane (q.y = height above the floor).
float gateDist(vec2 q) {
  vec2 p = vec2(abs(q.x), q.y);
  // rectangle with chamfered top corners; shape 1 = tall arch
  float c = mix(2.6, 0.0, clamp(uGateShape, 0.0, 1.0));
  float dSide = abs(p.x - GATE_W) + max(0.0, p.y - (GATE_H - c)) * 9.0;
  float dTop = abs(p.y - GATE_H) + max(0.0, p.x - (GATE_W - c)) * 9.0;
  vec2 cc = p - vec2(GATE_W - c, GATE_H - c);
  float dCh = abs(dot(cc, vec2(0.7071)) - c * 0.7071) + max(0.0, abs(cc.x - cc.y) - c) * 9.0;
  float rect = min(min(dSide, dTop), c > 0.01 ? dCh : 1e3);
  // arch: a half circle on two posts
  float r = GATE_W;
  vec2 ac = p - vec2(0.0, GATE_H - r);
  float arch = ac.y > 0.0 ? abs(length(ac) - r) : abs(p.x - GATE_W);
  return mix(rect, arch, smoothstep(1.0, 2.0, uGateShape));
}
// Out in the hall a gate is just its two posts; the frame closes over the top
// while the logo passes through it.
float gateMask(vec2 q, float z) {
  float closed = clamp(exp(-z * z * 0.03) + uGateFlash * 0.25, 0.0, 1.0);
  float top = mix(0.5, 1.1, closed) * GATE_H;
  return 1.0 - smoothstep(top - 0.6, top + 0.6, q.y);
}
// 1 inside the gate's own outline (chamfered rectangle or arch, as gateDist draws it), 0 outside.
float gateInside(vec2 q) {
  vec2 p = vec2(abs(q.x), q.y);
  float c = mix(2.6, 0.0, clamp(uGateShape, 0.0, 1.0));
  float rect = step(p.x, GATE_W) * step(p.y, GATE_H) * step(p.x + p.y, GATE_W + GATE_H - c);
  float cy = GATE_H - GATE_W;
  float arch = step(p.x, GATE_W) * (p.y < cy ? 1.0 : step(length(p - vec2(0.0, cy)), GATE_W));
  return mix(rect, arch, step(1.5, uGateShape));
}
vec3 gateEmit(vec2 q, float z, float w) {
  float d = gateDist(q);
  return uR2 * (exp(-d * d / (w * w)) * 2.0 + exp(-d * d / 0.06) * 0.1) * gateMask(q, z) * gateGlow(z);
}

// The backdrop: concentric rings (or polygons) in the plane z = RING_Z.
float shapeD(vec2 q, float r, float shape) {
  float n = shape < 0.5 ? 0.0 : shape < 1.5 ? 3.0 : shape < 2.5 ? 6.0 : 8.0;
  float d = length(q) - r;
  if (n > 0.5) {
    float an = PI / n;
    float a = atan2s(q.x, q.y);
    float bn = mod(a, 2.0 * an) - an;
    d = length(q) * cos(bn) - r * cos(an);
  }
  return d;
}
// the ring morphs from one shape to the next at a phrase change
float polyD(vec2 q, float r) {
  float d = shapeD(q, r, uRingShape);
  return uRingMorph < 0.999 ? mix(shapeD(q, r, uRingShapeB), d, uRingMorph) : d;
}
vec3 backdrop(vec3 ro, vec3 rd, float rough) {
  if (rd.z > -0.02) return vec3(0.0);
  float t = (RING_Z - ro.z) / rd.z;
  if (t <= 0.0) return vec3(0.0);
  vec2 q = (ro + rd * t).xy - vec2(0.0, RING_Y);
  float px = t * 0.0016 + rough * 0.8;   // footprint of a pixel, widened for rough reflections
  float r = length(q);
  float ang = atan2s(q.y, q.x);
  float pulse = 1.0 + uRingPulse;
  vec3 c = vec3(0.0);
  // main ring: hot core, wide glow
  float d0 = polyD(q, RING_R);
  float w0 = 0.16 + px;
  c += uR0 * (exp(-d0 * d0 / (w0 * w0)) * 2.4 * (0.16 / w0) + exp(-abs(d0) * 0.5) * 0.07) * pulse;
  // outer dashed ring, spinning
  float d1 = abs(polyD(q, RING_R + 2.4));
  float dash = smoothstep(0.35, 0.55, abs(fract(ang / TAU * RING_DASHES + uRingSpin) - 0.5) * 2.0);
  c += uR2 * exp(-d1 * d1 / ((0.09 + px) * (0.09 + px))) * dash * 1.6 * (0.6 + 0.6 * uRingPulse);
  // inner thin ring with ticks
  float d2 = abs(polyD(q, RING_R - 2.0));
  float ticks = smoothstep(0.82, 0.9, abs(fract(ang / TAU * RING_TICKS - uRingSpin * 0.5) - 0.5) * 2.0);
  c += uR1 * exp(-d2 * d2 / ((0.06 + px) * (0.06 + px))) * (0.3 + ticks * 1.2);
  // portal haze inside the ring
  c += mix(uR0, uR1, 0.5) * 0.02 * smoothstep(RING_R + 1.0, 0.0, r) * (0.6 + 0.4 * vnoise(q * 0.18 + uTime * 0.05));
  // the emitter at the centre, where the lasers come from
  c += uR1 * exp(-r * r * 0.5) * 1.2 + uR0 * exp(-r * 0.4) * 0.07;
  return c;
}

// Studio lights behind the camera: only ever seen in the chrome.
vec3 studio(vec3 d, float rough) {
  if (d.z < 0.0) return vec3(0.0);
  float az = atan2s(d.x, d.z);
  float el = d.y;
  float soft = 0.006 + rough * 0.35;
  vec3 white = mix(vec3(1.0), uR0, 0.25);
  vec3 c = vec3(0.0);
  float wide = smoothstep(1.3, 0.9, abs(az));
  // a rack of tube lights above the horizon: crisp lines that slide over the chrome as it sways
  for (int i = 0; i < 4; i++) {
    float e = 0.075 + float(i) * 0.06;
    c += white * (1.5 - float(i) * 0.25) * smoothstep(soft + 0.004, 0.0, abs(el - e) - 0.007) * wide;
  }
  // a dim soft box behind the tubes, and coloured strips below the horizon
  c += white * 0.18 * smoothstep(0.06, 0.0, abs(el - 0.17) - 0.12) * wide;
  c += uR2 * 1.0 * smoothstep(soft, 0.0, abs(el + 0.2) - 0.012) * smoothstep(1.2, 0.8, abs(az));
  c += uR1 * 0.6 * smoothstep(soft, 0.0, abs(el + 0.31) - 0.008) * smoothstep(1.2, 0.8, abs(az));
  // two tall strips at the sides
  c += mix(white, uR1, 0.5) * 0.9 * smoothstep(soft, 0.0, abs(abs(az) - 0.75) - 0.03) * smoothstep(0.7, 0.4, abs(el));
  // the sweeps: vertical bars of light that cross the letters
  float s1 = mix(-0.95, 0.95, uSweep.x);
  float s2 = mix(-0.95, 0.95, uSweep.y);
  c += vec3(1.0) * 6.0 * uSweepAmt.x * smoothstep(soft + 0.01, 0.0, abs(az - s1) - 0.035) * smoothstep(0.9, 0.5, abs(el));
  c += white * 1.5 * uSweepAmt.y * smoothstep(soft + 0.05, 0.0, abs(az - s2) - 0.08) * smoothstep(0.9, 0.5, abs(el));
  return c;
}

// withRing: the chrome's reflections add the backdrop here; on screen it is drawn on its own planes.
vec3 skyEnv(vec3 ro, vec3 rd, float rough, float withRing) {
  float h = rd.y;
  vec3 c = hazeCol() * (exp(-max(h, 0.0) * 7.0) * 1.0 + 0.12);
  // the horizon line
  c += mix(uR2, uR0, 0.4) * 0.22 * exp(-abs(h) * (140.0 / (1.0 + rough * 12.0)));
  // drifting clouds of haze, lit in the palette
  vec2 sp = vec2(atan2s(rd.x, -rd.z) * 1.6, h * 4.0);
  float n = fbm(sp * 1.4 + vec2(uTime * 0.012, 0.0));
  float n2 = fbm(sp * 3.1 - vec2(uTime * 0.02, 0.0) + n);
  // clouds and pinpoints are laid out by angle, whose cut runs straight behind the camera: they are
  // gone before it (rd.z over 0.35), so no pattern ever meets the cut
  float front = 1.0 - smoothstep(-0.1, 0.35, rd.z);
  c += mix(uR0, uR2, n2) * 0.07 * smoothstep(0.35, 0.85, n) * smoothstep(-0.02, 0.25, h) * exp(-max(h, 0.0) * 1.5) * front;
  // pinpoint lights far above
  vec2 sg = vec2(atan2s(rd.x, -rd.z), h) * 90.0;
  float st = hash21(floor(sg));
  float tw = 0.6 + 0.4 * sin(uTime * (1.0 + st * 3.0) + st * 40.0);
  c += vec3(0.8, 0.9, 1.0) * step(0.985, st) * smoothstep(0.28, 0.0, length(fract(sg) - 0.5)) * tw * smoothstep(0.08, 0.3, h) * 0.6 * front;
  if (withRing > 0.5) c += backdrop(ro, rd, rough);
  c += studio(rd, rough);
  return c;
}

float fogAmt(float dist) { return 1.0 - exp(-dist * 0.017); }

// What the floor gives off at p (no reflection): grid, kick rings, pools of light.
vec3 floorEmit(vec3 p, float px) {
  vec3 c = vec3(0.0);
  // the grid scrolls with the hall
  vec2 g = vec2(p.x * 0.5, (p.z - uGateTravel) * 0.5);
  vec2 l = abs(fract(g - 0.5) - 0.5) / max(vec2(px * 0.5), vec2(1e-4));
  float line = 1.0 - min(min(l.x, l.y), 1.0);
  float lineFade = 1.0 - smoothstep(0.15, 0.6, px);
  float runway = 0.35 + 0.65 * exp(-p.x * p.x * 0.004);
  float gridFade = exp(-length(p.xz) * 0.035);
  c += uR2 * line * lineFade * 0.05 * runway * gridFade;
  // a brighter seam every 4 cells, with lights running along it
  vec2 g4 = g * 0.25;
  vec2 l4 = abs(fract(g4 - 0.5) - 0.5) / max(vec2(px * 0.125), vec2(1e-4));
  float run = pow(max(0.0, 0.5 + 0.5 * sin(g.y * PI * 0.5 + uTime * 3.0)), 6.0);
  c += uR1 * (1.0 - min(l4.x, 1.0)) * lineFade * (0.03 + 0.4 * run) * runway * gridFade;
  // kick rings: the last two kicks spread out from under the logo
  float r = length(vec2(p.x * 0.55, p.z));
  float w = 0.1 + px;
  c += mix(uR0, uR1, 0.3) * exp(-sq((r - uKickRing.x) / w)) * uKickRing.y * 0.5;
  c += uR1 * exp(-sq((r - uKickRing.z) / (w * 1.6))) * uKickRing.w * 0.35;
  // its own move: three thin ripples run out across the mirror from where the chrome goes through it; each
  // comes out from under the logo (faded in from radius 0, never born at full size) and thins out as it goes
  if (uSink.z > 0.0) {
    for (int i = 0; i < 3; i++) {
      float rr = uSink.y - float(i) * 1.8;
      c += mix(uR0, uR1, 0.5) * exp(-sq((r - rr) / w)) * smoothstep(0.0, 2.0, rr) * exp(-rr * 0.06) * (0.5 - float(i) * 0.14) * uSink.z;
    }
  }
  // pools of light under the shafts
  for (int i = 0; i < NS; i++) {
    vec3 v = p - uSpotA[i].xyz;
    float cs = dot(normalize(v), uSpotB[i].xyz);
    float pool = smoothstep(uSpotA[i].w - 0.002, uSpotA[i].w + 0.008, cs) * (0.75 + 0.25 * smoothstep(uSpotA[i].w + 0.02, uSpotA[i].w + 0.004, cs));
    vec3 col = i == 0 ? uR0 : i == 1 ? uR2 : i == 2 ? uR1 : mix(uR0, uR2, 0.5);
    c += col * pool * uSpotB[i].w * 0.35;
  }
  // light spilled from the logo onto the floor beneath it
  c += mix(uR1, uR0, 0.5) * exp(-sq(sq(p.x / 5.6)) * sq(p.x / 5.6)) * exp(-p.z * p.z * 0.35) * (0.05 + 0.12 * uBeat + 0.12 * uCalm);
  // where the gates stand on the floor
  for (int k = 0; k < NG; k++) {
    float z = gateZ(float(k));
    vec2 dd = vec2(abs(p.x) - GATE_W, p.z - z);
    c += uR2 * exp(-dot(dd, dd) * 1.2) * gateFade(z) * gateGlow(z) * 0.2;
  }
  return c;
}

// The lasers as seen along a ray (for reflections).
vec3 beamsAlong(vec3 ro, vec3 rd, float tMax) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < NB; i++) {
    float br = uBeamA[i].w;
    if (br < 0.01) continue;
    vec3 o = uBeamA[i].xyz;
    vec3 d = uBeamB[i].xyz;
    vec3 w0 = ro - o;
    float b = dot(rd, d);
    float den = max(1.0 - b * b, 1e-4);
    float dd = dot(rd, w0), e = dot(d, w0);
    float s = (b * e - dd) / den;
    float u = (e - b * dd) / den;
    if (s <= 0.0 || s > tMax || u <= 0.0 || u > BEAM_LEN) continue;
    float dist = length(w0 + rd * s - d * u);
    float a = dist / max(s, 0.5);
    vec3 col = mix(uR1, uR0, uBeamB[i].w);
    c += col * br * (exp(-a * a / 0.000016) * 2.5 + exp(-a / 0.012) * 0.25);
  }
  return c;
}

// Everything a reflected ray from p sees.
vec3 traceWorld(vec3 p, vec3 rd, float rough) {
  float tF = rd.y < -1e-4 ? (FLOOR_Y - p.y) / rd.y : 1e6;
  vec3 c;
  if (tF < 1e5) {
    vec3 h = p + rd * tF;
    float px = tF * 0.004 + rough * 0.5;
    vec3 md = vec3(rd.x, -rd.y, rd.z);
    c = floorEmit(h, px) + skyEnv(h, md, 0.5 + rough, 1.0) * 0.3;
    c = mix(c, hazeCol(), fogAmt(tF));
  } else {
    c = skyEnv(p, rd, rough, 1.0);
  }
  // the gates (a ray parallel to their planes never meets one: no 0 / 0)
  float rz = abs(rd.z) < 1e-6 ? 1e-6 : rd.z;
  for (int k = 0; k < NG; k++) {
    float z = gateZ(float(k));
    float t = (z - p.z) / rz;
    if (t <= 0.0 || t > tF) continue;
    vec3 h = p + rd * t;
    c += gateEmit(vec2(h.x, h.y - FLOOR_Y), z, 0.08 + t * 0.002 + rough * 0.3) * gateFade(z);
  }
  c += beamsAlong(p, rd, tF);
  return c;
}
`;

// ---------------------------------------------------------------------------
// A soft dark aura in the logo's own shape: what lies behind the letters dims
// so that the chrome always reads, whatever the stage is doing. (Fragment
// shaders only: it samples a blurred mip level.)
const AURA = /* glsl */ `
uniform sampler2D uSdf;
// Distance to the logo's outline in object units (negative inside), right
// everywhere in the plane: the field is read only inside its texture (the A
// and the X touch its edges, so a lookup past them would smear the edge's
// value outwards), and the distance from there to the point is added back.
float logoDist(vec2 o) {
  vec2 p = o / 5.0;                                   // logo units: x -1..1, y -0.25..0.25
  vec2 pc = clamp(p, vec2(-1.0, -0.25), vec2(1.0, 0.25));
  vec2 uv = vec2(pc.x * 0.5 + 0.5, pc.y * 2.0 + 0.5);
  float d = (texture2D(uSdf, uv).r - 0.5) * 0.25;     // +-0.125 logo units
  return (d + length(p - pc)) * 5.0;
}
float logoAura(vec3 ro, vec3 rd) {
  vec3 o = (uLogoInv * vec4(ro, 1.0)).xyz;
  vec3 d = mat3(uLogoInv) * rd;
  if (abs(d.z) < 1e-4) return 0.0;
  float t = -o.z / d.z;
  if (t <= 0.0) return 0.0;
  // a soft halo in the letters' own shape, gone half a unit out
  return 1.0 - smoothstep(-0.05, 0.55, logoDist((o + d * t).xy));
}
`;

const SKY_VS = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SKY_FS = /* glsl */ `
varying vec3 vW;
void main() {
  vec3 rd = normalize(vW - cameraPosition);
  vec3 c;
  if (rd.y >= 0.0) c = skyEnv(cameraPosition, rd, 0.0, 0.0) * (1.0 - 0.7 * logoAura(cameraPosition, rd));
  else {
    // Below the horizon: the floor's mirror image of the sky, under the floor's own fog by the distance
    // to the floor along this ray. Where the floor's plane ends (or the far plane cuts it) the ray meets
    // what the floor would have shown there: its far fog colour, with no edge.
    vec3 ro = vec3(cameraPosition.x, 2.0 * FLOOR_Y - cameraPosition.y, cameraPosition.z);
    float tF = (cameraPosition.y - FLOOR_Y) / max(-rd.y, 1e-5);
    c = mix(skyEnv(ro, vec3(rd.x, -rd.y, rd.z), 0.25, 0.0), hazeCol() * 1.12, fogAmt(tF));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// The backdrop ring on its own plane at z = RING_Z, so it stands ON the floor: cut where the floor is,
// not at the camera's eye line. Drawn again mirrored under the floor for the floor's reflection.
const RING_VS = /* glsl */ `
uniform float uMirror;
varying vec3 vW;
void main() {
  vec3 p = vec3(position.x * (RING_R + 9.0), RING_Y + position.y * (RING_R + 9.0), RING_Z);
  if (uMirror > 0.5) p.y = 2.0 * FLOOR_Y - p.y;
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const RING_FS = /* glsl */ `
uniform float uMirror;
varying vec3 vW;
void main() {
  if (uMirror > 0.5 ? vW.y > FLOOR_Y : vW.y < FLOOR_Y) discard;
  vec3 ro = cameraPosition;
  vec3 pr = vW;
  if (uMirror > 0.5) { ro.y = 2.0 * FLOOR_Y - ro.y; pr.y = 2.0 * FLOOR_Y - pr.y; }
  vec3 rd = normalize(pr - ro);
  vec3 c = backdrop(ro, rd, uMirror > 0.5 ? 0.25 : 0.0);
  if (uMirror < 0.5) c *= 1.0 - 0.7 * logoAura(cameraPosition, normalize(vW - cameraPosition));
  gl_FragColor = vec4(c, 1.0);
}`;

const FLOOR_FS = /* glsl */ `
varying vec3 vW;
void main() {
  vec3 p = vW;
  vec3 v = cameraPosition - p;
  float dist = length(v);
  v /= dist;
  // tiles: some polished, some a little duller, seams between them
  vec2 tile = mod(floor(p.xz / 4.0 + vec2(0.0, -uGateTravel / 4.0)), 64.0);
  float th = hash21(tile);
  vec2 tf = abs(fract(vec2(p.x, p.z - uGateTravel) / 4.0) - 0.5);
  float seam = smoothstep(0.497, 0.4995, max(tf.x, tf.y));
  float gloss = 0.8 + 0.2 * th;
  float fres = pow(1.0 - clamp(v.y, 0.0, 1.0), 4.0);
  float refl = mix(0.32, 0.9, fres) * gloss * (1.0 - seam * 0.7);
  vec3 base = vec3(0.004) + uR2 * 0.002;
  vec2 fw = fwidth(p.xz);
  float px = max(fw.x, fw.y);
  vec3 em = floorEmit(p, px);
  if (uSink.x > 0.0) {
    // its own move: where the chrome goes through the mirror, a hot seam round its cut and a glow on the floor
    // (the floor's point in the logo's own space, against the letters' outline and their depth)
    vec3 o = (uLogoInv * vec4(p, 1.0)).xyz;
    float d = max(max(logoDist(o.xy), abs(o.z) - LOGO_HD), 0.0);
    em += mix(uR0, vec3(1.0), 0.5) * (exp(-d * d / 0.0025) * 1.3 + exp(-d * 2.8) * 0.3) * uSink.x;
  }
  float a = 1.0 - refl;
  vec3 src = base * a + em;
  float fg = fogAmt(dist);
  src = mix(src, hazeCol() * 1.12, fg);
  a = mix(a, 1.0, fg);
  gl_FragColor = vec4(src, a);
}`;

// The chrome itself.
const LOGO_VS = /* glsl */ `
varying vec3 vW, vN, vO, vON, vTx, vTy;
void main() {
  vO = position;
  vON = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  mat3 m = mat3(modelMatrix);
  vN = m * normal;
  vTx = m * vec3(1.0, 0.0, 0.0);
  vTy = m * vec3(0.0, 1.0, 0.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const LOGO_FS = /* glsl */ `
uniform float uMirror, uRim;
uniform vec3 uLightP[3];
uniform vec3 uLightC[3];
varying vec3 vW, vN, vO, vON, vTx, vTy;

// Signed distance to the logo's outline in object units (negative inside).
float sdfObj(vec2 o) { return logoDist(o); }

void main() {
  // each copy only on its own side of the mirror (the real logo goes under it only in its own move)
  if (uMirror > 0.5 ? vW.y > FLOOR_Y : vW.y < FLOOR_Y) discard;
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float capness = smoothstep(0.6, 0.95, abs(vON.z));
  vec3 emit = vec3(0.0);
  float rough = 0.02;
  vec3 tint = vec3(1.0);

  if (capness > 0.0) {
    float d = sdfObj(vO.xy);
    float e = 0.012;
    vec2 g = vec2(sdfObj(vO.xy + vec2(e, 0.0)) - sdfObj(vO.xy - vec2(e, 0.0)),
                  sdfObj(vO.xy + vec2(0.0, e)) - sdfObj(vO.xy - vec2(0.0, e))) / (2.0 * e);
    // a rounded, pillowed face: the normal leans outwards near the edges
    float lean = smoothstep(-0.2, 0.0, d) * 0.9;
    // fine brushing across the face
    float brush = vnoise(vec2(vO.x * 2.0, vO.y * 160.0)) - 0.5;
    vec3 tx = normalize(vTx), ty = normalize(vTy);
    vec3 nn = N + (tx * g.x + ty * g.y) * lean * capness + ty * brush * 0.035 * capness;
    N = normalize(nn);
    // an engraved line inset from the outline, with light in it
    float inset = d + 0.085;
    float groove = exp(-inset * inset / 0.00006);
    tint *= 1.0 - groove * 0.45 * capness;
    float inlay = exp(-inset * inset / 0.000012) * capness;
    float chase = 0.55 + 0.45 * sin(vO.x * 1.4 - uTime * 2.4);
    emit += mix(uR1, uR0, 0.35) * inlay * (0.22 + 0.45 * uBeat + 0.4 * uDrop) * chase;
    rough = mix(0.02, 0.06, groove);
  }
  float side = 1.0 - capness;
  if (side > 0.0) {
    // the side walls: darker, rougher metal with a lit strip running round the middle
    float z = vO.z;
    float strip = exp(-z * z / 0.0009);
    float halo = exp(-abs(z) * 9.0) * 0.25;
    float run = 0.6 + 0.4 * sin((vO.x + vO.y) * 0.9 - uTime * 3.0);
    emit += mix(uR1, uR2, 0.4) * (strip * (1.1 + 1.3 * uBeat + 1.2 * uDrop) * run + halo * (0.3 + 0.5 * uBeat)) * side;
    tint *= mix(1.0, 0.55, side);
    rough = mix(rough, 0.12, side);
    // faint machined lines along the depth
    tint *= 1.0 - 0.25 * side * smoothstep(0.7, 1.0, sin(z * 90.0));
  }

  // the mirror image is shaded as the real logo seen by the mirrored camera
  vec3 P = vW;
  if (uMirror > 0.5) { P.y = 2.0 * FLOOR_Y - P.y; N.y = -N.y; V.y = -V.y; }
  vec3 R = reflect(-V, N);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  vec3 F0 = mix(vec3(0.92), vec3(0.92) * mix(vec3(1.0), uR0, 0.18), 0.6);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  // widen the reflection by its footprint on screen, so thin lights do not sparkle
  vec3 tw = traceWorld(P, R, rough + length(fwidth(R)) * 0.6);
  vec3 col = tw * F * tint;

  // coloured lights moving round the logo
  for (int i = 0; i < 3; i++) {
    vec3 L = uLightP[i] - P;
    float dl = length(L);
    L /= max(dl, 1e-4);
    vec3 H = L + V;
    H /= max(length(H), 1e-5);
    float nh = max(dot(N, H), 0.0);
    float att = 30.0 / (1.0 + dl * dl);
    col += uLightC[i] * (pow(nh, 400.0) * 6.0 + pow(nh, 40.0) * 0.4) * att * tint;
  }
  // light shafts falling on the top faces
  for (int i = 0; i < NS; i++) {
    vec3 L = uSpotA[i].xyz - P;
    float dl = length(L);
    L /= max(dl, 1e-4);
    float cs = dot(-L, uSpotB[i].xyz);
    float inCone = smoothstep(uSpotA[i].w - 0.01, uSpotA[i].w + 0.03, cs);
    vec3 H = L + V;
    H /= max(length(H), 1e-5);
    float nh = max(dot(N, H), 0.0);
    vec3 sc = i == 0 ? uR0 : i == 1 ? uR2 : i == 2 ? uR1 : mix(uR0, uR2, 0.5);
    col += sc * inCone * uSpotB[i].w * (pow(nh, 120.0) * 3.0 + max(dot(N, L), 0.0) * 0.05) * tint;
  }
  // rim light on the beat
  float rim = pow(1.0 - ndv, 3.0);
  col += mix(uR0, uR1, 0.5) * rim * (0.1 + uRim) * 0.6;
  // its own move: the metal is hot where it cuts the mirror (on both copies, so they meet at a seam of light)
  if (uSink.x > 0.0) emit += mix(uR0, vec3(1.0), 0.5) * exp(-sq((vW.y - FLOOR_Y) / 0.07)) * 1.4 * uSink.x;
  col += emit;
  if (uMirror > 0.5) {
    // the floor is not a perfect mirror: the image fades with depth
    col *= exp(-(FLOOR_Y - vW.y) * 0.6) * 0.45;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

// Gates: one quad per gate, drawn as glowing outlines with lamps.
const GATE_VS = /* glsl */ `
attribute float aGate;
uniform float uMirror;
varying vec2 vQ;
varying float vZ, vK;
varying vec3 vW;
void main() {
  float z = gateZ(aGate);
  vec3 p = vec3(position.x * (GATE_W + 3.0), FLOOR_Y + (position.y * 0.5 + 0.5) * (GATE_H + 3.0), z);
  vQ = vec2(p.x, p.y - FLOOR_Y);
  vZ = z;
  vK = aGate;
  if (uMirror > 0.5) p.y = 2.0 * FLOOR_Y - p.y;
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const GATE_FS = /* glsl */ `
uniform float uMirror, uBeatIdx;
varying vec2 vQ;
varying float vZ, vK;
varying vec3 vW;
void main() {
  float fade = gateFade(vZ);
  // no huge glowing slab right in front of the lens
  fade *= smoothstep(6.0, 18.0, length(cameraPosition - vW));
  // behind the logo, the gates step back
  if (uMirror < 0.5 && vZ < -1.0) fade *= 1.0 - 0.8 * logoAura(cameraPosition, normalize(vW - cameraPosition));
  if (fade < 0.002) discard;
  vec3 c = gateEmit(vQ, vZ, 0.065);
  float d = gateDist(vQ);
  float m = gateMask(vQ, vZ);
  // lamps up the inner side of the posts, chasing upwards on the beat
  float li = floor(vQ.y / 0.9);
  vec2 dl = vec2(abs(vQ.x) - (GATE_W - 0.42), (fract(vQ.y / 0.9) - 0.5) * 0.9);
  float lampOn = mod(li - uBeatIdx * 2.0 + vK * 3.0, 8.0) < 1.5 ? 1.0 : 0.2;
  // a lamp shows only where it sits just inside the gate's own outline (not beside an arch, not above a top)
  float inside = gateInside(vQ);
  float lamp = exp(-dot(dl, dl) / 0.006) * m * step(0.3, vQ.y) * inside * exp(-sq((d - 0.42) / 0.12));
  c += mix(uR0, uR2, 0.3) * lamp * lampOn * (0.5 + 1.6 * uBeat) * (0.6 + 0.4 * gateGlow(vZ));
  // a second, thinner frame just inside
  float d2 = abs(d - 0.9);
  c += uR1 * exp(-d2 * d2 / 0.0025) * 0.4 * gateGlow(vZ) * inside * m;
  if (uMirror > 0.5) c *= 0.25;
  gl_FragColor = vec4(c * fade, 1.0);
}`;

// Lasers: thin camera-facing ribbons with a hot core and a haze halo.
const BEAM_VS = /* glsl */ `
attribute float aBeam;
uniform float uMirror;
varying vec2 vUvB;
varying float vBr, vCol, vScale;
varying vec3 vW;
void main() {
  int i = int(aBeam + 0.5);
  vec3 o = uBeamA[i].xyz;
  vec3 d = uBeamB[i].xyz;
  vBr = uBeamA[i].w;
  vCol = uBeamB[i].w;
  float u = position.y * 0.5 + 0.5;
  vec3 p = o + d * u * BEAM_LEN;
  vec3 cam = cameraPosition;
  if (uMirror > 0.5) cam.y = 2.0 * FLOOR_Y - cam.y;  // build the ribbon as the mirrored camera sees it
  vec3 cr = cross(d, p - cam);
  vec3 side = cr / max(length(cr), 1e-5);   // a beam aimed straight at the lens has no side
  float distC = length(p - cam);
  // never thinner than about 1.5 pixels: thin beams fade instead of flickering
  float pxw = distC * 2.0 / (uRes.y * projectionMatrix[1][1]);
  float hw = 0.04;
  float w = max(hw, pxw * 1.5);
  vScale = hw / w;
  p += side * position.x * w * 6.0;
  vUvB = vec2(position.x * 6.0, u);
  if (uMirror > 0.5) p.y = 2.0 * FLOOR_Y - p.y;
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const BEAM_FS = /* glsl */ `
uniform float uMirror;
varying vec2 vUvB;
varying float vBr, vCol, vScale;
varying vec3 vW;
void main() {
  if (uMirror > 0.5 ? vW.y > FLOOR_Y : vW.y < FLOOR_Y) discard;
  float x = vUvB.x;
  float core = exp(-x * x * 3.0);
  float halo = exp(-abs(x) * 0.9) * 0.18;
  // haze: the beam is brighter where it passes through denser air
  float along = vUvB.y * ${f(BEAM_LEN)};
  float haze = 0.55 + 0.45 * vnoise(vec2(along * 0.35 - uTime * 1.5, vCol * 13.0));
  // the beams fade in off the emitter, so two dozen cores never pile up into one blinding point
  float fade = smoothstep(1.0, 0.25, vUvB.y) * smoothstep(0.0, 0.035, vUvB.y);
  vec3 col = mix(uR1, uR0, vCol);
  vec3 c = col * (core * 2.5 * vScale + halo * haze * 0.35) * vBr * fade * haze;
  // where a beam crosses the letters (behind them or in front) it steps back
  if (uMirror < 0.5) c *= 1.0 - (vW.z < -1.0 ? 0.8 : 0.6) * logoAura(cameraPosition, normalize(vW - cameraPosition));
  if (uMirror > 0.5) c *= 0.4;
  gl_FragColor = vec4(c, 1.0);
}`;

// Light shafts: cones from the rig above, brightest where you look through most of them.
const SHAFT_VS = /* glsl */ `
varying vec3 vW, vN;
varying float vAlong, vU;
varying vec3 vAxis;
void main() {
  vAlong = -position.y;
  // round the shaft by the cylinder's own u: its seam vertices are split, so nothing is interpolated across the cut
  vU = uv.x;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  // the cone is scaled the same across, so its radial direction survives the model matrix
  vN = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z));
  vAxis = normalize(mat3(modelMatrix) * vec3(0.0, -1.0, 0.0));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SHAFT_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uBright;
varying vec3 vW, vN;
varying float vAlong, vU;
varying vec3 vAxis;
void main() {
  if (vW.y < FLOOR_Y) discard;
  vec3 v = normalize(cameraPosition - vW);
  float facing = abs(dot(normalize(vN), v));
  // seen end-on, a cone would read as a blob of fog: it fades instead
  float body = facing * facing * facing * smoothstep(0.15, 0.55, 1.0 - abs(dot(v, normalize(vAxis))));
  // how far down the beam, on the cone itself: MSAA shades a silhouette sample at the pixel centre with the
  // varyings extrapolated past the cone's long triangles, and an unclamped vAlong below 0 made exp(-vAlong * 40)
  // overflow the half-float target (a NaN the bloom spread over the whole frame)
  float al = clamp(vAlong, 0.0, 1.0);
  // rays inside the beam, and slow rolling haze
  float rays = vnoiseP(vec2(vU * SHAFT_CELLS, al * 1.2 - uTime * 0.06), SHAFT_CELLS);
  rays = rays * rays * 1.6 + 0.25;
  float haze = 0.45 + 0.55 * vnoise(vec2(vW.x * 0.5 + vW.z * 0.3 + uTime * 0.1, vW.y * 0.7 - uTime * 0.2));
  float along = smoothstep(0.0, 0.06, al) * (0.12 + 0.88 * (1.0 - al) * (1.0 - al));
  // a hot lens where the beam leaves the lamp
  float lamp = exp(-al * 40.0) * 3.0;
  gl_FragColor = vec4(uCol * (body * rays * haze * along + lamp * body) * uBright, 1.0);
}`;

// Dust drifting through the air, lit where it crosses a shaft.
const DUST_VS = /* glsl */ `
attribute vec4 aRand;
varying vec3 vC;
void main() {
  vec3 box = vec3(30.0, 13.0, 34.0);
  vec3 drift = vec3(sin(aRand.w * 6.28) * 0.25, 0.12 + aRand.w * 0.1, cos(aRand.w * 9.0) * 0.2) * uTime;
  vec3 p = mod(position + drift + box * 0.5, box) - box * 0.5;
  p.y += FLOOR_Y + box.y * 0.5;
  p.z -= 2.0;
  float lit = 0.06;
  vec3 lc = uR0;
  for (int i = 0; i < NS; i++) {
    vec3 v = p - uSpotA[i].xyz;
    float cs = dot(normalize(v), uSpotB[i].xyz);
    float inside = smoothstep(uSpotA[i].w - 0.01, uSpotA[i].w + 0.02, cs) * uSpotB[i].w;
    lit += inside * 1.6;
    lc = mix(lc, i == 0 ? uR0 : i == 1 ? uR2 : i == 2 ? uR1 : mix(uR0, uR2, 0.5), inside);
  }
  float tw = 0.55 + 0.45 * sin(uTime * (2.0 + aRand.x * 4.0) + aRand.y * 30.0);
  vC = lc * lit * tw * (0.6 + 1.4 * uHigh * aRand.z);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp((1.0 + aRand.z * 2.2) * uRes.y / 1080.0 * 18.0 / max(-mv.z, 0.1), 1.0, 8.0);
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FS = /* glsl */ `
varying vec3 vC;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vC * exp(-r * 16.0), 1.0);
}`;

// Star glints on the letters' corners: they fire when a sweep's reflection crosses them.
const GLINT_VS = /* glsl */ `
attribute float aSeed;
uniform float uBeatIdx;
varying float vB;
varying vec3 vC;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  vec3 V = normalize(cameraPosition - w.xyz);
  vec3 R = reflect(-V, n);
  float az = atan2s(R.x, R.z);
  float g = exp(-sq((az - mix(-0.95, 0.95, uSweep.x)) / 0.05)) * uSweepAmt.x
          + exp(-sq((az - mix(-0.95, 0.95, uSweep.y)) / 0.08)) * uSweepAmt.y * 0.3;
  // a few corners catch the light on the kick, all of them on the drop
  // which corners: by the music's beat count, so the set changes on the kick, never beside it
  g += step(0.84, fract(aSeed * 7.13 + uBeatIdx * 0.618)) * uKick * uInt * 0.8;
  g += uDrop * (0.4 + 0.6 * aSeed);
  // a corner going under the mirror in its own move goes out as it reaches the floor (glints draw over
  // everything); at rest every corner is far above the floor, where this is exactly 1
  g *= smoothstep(FLOOR_Y, FLOOR_Y + 0.25, w.y);
  vB = g;
  vC = mix(vec3(1.0), uR0, 0.3);
  vec4 mv = viewMatrix * w;
  gl_PointSize = clamp(g, 0.0, 1.2) * uRes.y / 1080.0 * 1100.0 / max(-mv.z, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const GLINT_FS = /* glsl */ `
varying float vB;
varying vec3 vC;
void main() {
  vec2 d = (gl_PointCoord - 0.5) * 2.0;
  float ax = abs(d.x), ay = abs(d.y);
  float star = exp(-ay * 70.0) * max(0.0, 1.0 - ax) + exp(-ax * 70.0) * max(0.0, 1.0 - ay) * 0.6;
  float diag = exp(-abs(ax - ay) * 40.0) * max(0.0, 1.0 - (ax + ay) * 1.4) * 0.3;
  float core = exp(-dot(d, d) * 60.0);
  gl_FragColor = vec4(vC * ((star + diag) * 1.4 + core * 3.0) * min(vB, 1.5), 1.0);
}`;

// Sparks thrown off the logo on the drop: they fall, bounce once on the floor and die.
const SPARK_VS = /* glsl */ `
attribute vec4 aRand;
uniform float uSparkAge;
uniform float uSparkLift;   // its own move: how far the logo is from its place (0 while it simply plays)
varying vec3 vC;
varying float vA;
void main() {
  float age = uSparkAge - aRand.w * 0.12;
  // thrown off the logo where it is: in its own drop entrance the logo is still coming up out of the mirror, so
  // they burst from the surface while it is under and follow it up (never from under the floor: the bounce below
  // needs a start above it); at rest the lift is 0 and this is the logo's own place
  vec3 p0 = vec3((aRand.x - 0.5) * 9.6, max(0.9 + uSparkLift, FLOOR_Y + 0.05), (aRand.y - 0.5) * 0.9);
  vec3 v = vec3((aRand.x - 0.5) * 6.0 + (aRand.z - 0.5) * 3.0, 1.5 + aRand.y * 5.0, (aRand.z - 0.5) * 5.0 + 1.8);
  float g = -9.8;
  float tt = max(age, 0.0);
  vec3 p = p0 + v * tt;
  p.y = p0.y + v.y * tt + 0.5 * g * tt * tt;
  float qa = 0.5 * g, qc = p0.y - FLOOR_Y;
  float t1 = (v.y + sqrt(v.y * v.y - 4.0 * qa * qc)) / (-2.0 * qa);
  if (tt > t1) {
    float vy1 = -0.3 * (v.y + g * t1);
    float db = tt - t1;
    p.y = max(FLOOR_Y + 0.02, FLOOR_Y + vy1 * db + 0.5 * g * db * db);
    p.xz = p0.xz + v.xz * t1 + v.xz * 0.45 * db;
  }
  float life = 1.0 - smoothstep(0.5, 2.0 + aRand.z, tt);
  vA = age < 0.0 ? 0.0 : life;
  vC = mix(vec3(1.0, 0.92, 0.8), uR0, smoothstep(0.0, 1.0, tt)) * (2.5 + 3.0 * aRand.w);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_PointSize = vA > 0.001 ? clamp(uRes.y / 1080.0 * 70.0 / max(-mv.z, 1.0) * (0.6 + aRand.w), 1.5, 10.0) : 0.0;
  gl_Position = projectionMatrix * mv;
}`;

const SPARK_FS = /* glsl */ `
varying vec3 vC;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25 || vA <= 0.001) discard;
  gl_FragColor = vec4(vC * vA * exp(-r * 14.0), 1.0);
}`;

// ---------------------------------------------------------------------------
const TAU = Math.PI * 2;

function smooth(cur: number, target: number, k: number): number { return cur + (target - cur) * k; }

/** Brightest channel to 1: the palette's hue at full strength. */
function norm(c: THREE.Color, out: THREE.Color): THREE.Color {
  const m = Math.max(c.r, c.g, c.b, 1e-3);
  return out.setRGB(c.r / m, c.g / m, c.b / m);
}

// Per phrase: the backdrop's shape (0 ring, 1 triangle like the A, 2 hexagon, 3 octagon) and the gates' shape.
const RING_SHAPES = [0, 2, 0, 3, 1, 0];
const GATE_SHAPES = [0, 0, 1, 2];
// Where the light shafts hang (x, z)
const SPOT_X = [-11, -4, 4, 11];
const SPOT_Z = [-4, 1.5, 1.5, -4];

interface Shot { yaw: number; height: number; dist: number; look: number; }
const SHOTS: Shot[] = [
  { yaw: 0.0, height: -0.6, dist: 13.0, look: -1.3 },   // hero, low: the logo over its reflection
  { yaw: -0.36, height: 1.4, dist: 13.8, look: -0.5 },  // three quarters from the left
  { yaw: 0.08, height: 5.6, dist: 13.2, look: -0.6 },   // crane: the floor, its rings and the reflection
  { yaw: 0.32, height: 0.2, dist: 12.5, look: -0.9 },   // three quarters from the right, closer
];

/** Chrome logo above a mirror stage: gates, a ring on the horizon, lasers, shafts and dust. */
export class Hero extends Base {
  name = 'Chrome';
  kind: Kind = 'both';
  bloom = 0.85;
  camera = persp(38);
  /**
   * Its own exit and entrance (transitions-interface.md): it leaves through the mirror (the chrome sinks into the
   * black floor to meet its reflection, a seam of light where it cuts the surface, ripples running out) at a
   * breakdown and at a phrase, ending on the bare stage for the fade; it comes in by rising out of the mirror,
   * slowly at a breakdown, in a few beats at a return or a phrase, and on a drop it bursts up through the surface
   * inside the beat (the page's flash is the light then: it draws none of its own).
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  };

  private logoRig = new THREE.Group();
  private logo: THREE.Mesh;
  private mirrorLogo: THREE.Mesh;
  private sky: THREE.Mesh;
  private shafts: THREE.Mesh[] = [];
  private shaftU: Array<{ uCol: { value: THREE.Color }; uBright: { value: number } }> = [];

  private S = {
    uR0: { value: new THREE.Color(1, 1, 1) },
    uR1: { value: new THREE.Color(1, 1, 1) },
    uR2: { value: new THREE.Color(1, 1, 1) },
    uGateTravel: { value: 0 },
    uGateShape: { value: 0 },
    uRingShape: { value: 0 },
    uRingShapeB: { value: 0 },
    uRingMorph: { value: 1 },
    uRingSpin: { value: 0 },
    uRingPulse: { value: 0 },
    uGateFlash: { value: 0 },
    uCalm: { value: 0 },
    uSweep: { value: new THREE.Vector2() },
    uSweepAmt: { value: new THREE.Vector2() },
    uBeamA: { value: [] as THREE.Vector4[] },
    uBeamB: { value: [] as THREE.Vector4[] },
    uSpotA: { value: [] as THREE.Vector4[] },
    uSpotB: { value: [] as THREE.Vector4[] },
    uKickRing: { value: new THREE.Vector4() },
    uLogoInv: { value: new THREE.Matrix4() },
    uSink: { value: new THREE.Vector4() },
    uSparkLift: { value: 0 },
    uBeatIdx: { value: 0 },
    uRim: { value: 0 },
    uLightP: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
    uLightC: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
  };

  // motion state (all small numbers, all made once)
  private seed = 0;
  private camYaw = 0; private camH = 0; private camDist = 13; private camLook = 0;
  private drift = 0;
  private gateTravel = 0;
  // spins, each wrapped at a period its readers repeat over (see SPIN_WRAPS): the ring in dash units,
  // the burst and tunnel laser patterns in radians
  private ringSpin = 0; private spinA = 0; private spinB = 0;
  private sweepSlow = 0;
  private pattern = 0; private patternPrev = 0; private patternMix = 1;
  private lastVariant = -1;
  private kickAge = [9, 9];
  private kickAmp = [0, 0];
  private beamO = new THREE.Vector3(); private beamD = new THREE.Vector3();
  private beamO2 = new THREE.Vector3(); private beamD2 = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private down = new THREE.Vector3(0, -1, 0);
  private target = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  private hue = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  private routed = false;
  private sparkAge = { value: 10 };
  private cols: THREE.Color[] = [new THREE.Color(), new THREE.Color(), new THREE.Color()];

  constructor() {
    super();
    const S = this.S;
    for (let i = 0; i < NB; i++) { S.uBeamA.value.push(new THREE.Vector4()); S.uBeamB.value.push(new THREE.Vector4(0, 0, 1, 0)); }
    for (let i = 0; i < NS; i++) { S.uSpotA.value.push(new THREE.Vector4(0, 12, 0, 0.99)); S.uSpotB.value.push(new THREE.Vector4(0, -1, 0, 0)); }
    const uni = (extra: object) => Object.assign({}, U, S, extra);
    const pre = GLSL_COMMON + WORLD + AURA;

    // Sky dome (follows the camera)
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: uni({}), vertexShader: SKY_VS, fragmentShader: pre + SKY_FS,
        side: THREE.BackSide, depthWrite: false,
      }),
    );
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // The logo and its mirror image under the floor
    const geo = logoGeometry({ depth: DEPTH, bevel: 0.07 });
    const logoMat = (mirror: number) => new THREE.ShaderMaterial({
      uniforms: uni({ uMirror: { value: mirror } }), vertexShader: LOGO_VS, fragmentShader: pre + LOGO_FS,
    });
    this.logo = new THREE.Mesh(geo, logoMat(0));
    this.logoRig.add(this.logo);
    this.scene.add(this.logoRig);
    const mirrorRig = new THREE.Group();
    mirrorRig.matrixAutoUpdate = false;
    mirrorRig.matrix.makeScale(1, -1, 1).setPosition(0, 2 * FLOOR_Y, 0);
    mirrorRig.matrixWorldNeedsUpdate = true;
    this.mirrorLogo = new THREE.Mesh(geo, logoMat(1));
    mirrorRig.add(this.mirrorLogo);
    this.scene.add(mirrorRig);

    // The floor: a mirror, drawn over the mirrored world
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2).translate(0, FLOOR_Y, 0),
      new THREE.ShaderMaterial({
        uniforms: uni({}), vertexShader: SKY_VS, fragmentShader: pre + FLOOR_FS,
        transparent: true, depthWrite: true,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    floor.renderOrder = 10;
    floor.frustumCulled = false;
    this.scene.add(floor);

    // Gates and lasers, each also drawn mirrored before the floor
    const gateGeo = new THREE.InstancedBufferGeometry();
    gateGeo.copy(new THREE.PlaneGeometry(2, 2) as unknown as THREE.InstancedBufferGeometry);
    const gIdx = new Float32Array(NG);
    for (let i = 0; i < NG; i++) gIdx[i] = i;
    gateGeo.setAttribute('aGate', new THREE.InstancedBufferAttribute(gIdx, 1));
    gateGeo.instanceCount = NG;
    const beamGeo = new THREE.InstancedBufferGeometry();
    beamGeo.copy(new THREE.PlaneGeometry(2, 2, 1, 24) as unknown as THREE.InstancedBufferGeometry);
    const bIdx = new Float32Array(NB);
    for (let i = 0; i < NB; i++) bIdx[i] = i;
    beamGeo.setAttribute('aBeam', new THREE.InstancedBufferAttribute(bIdx, 1));
    beamGeo.instanceCount = NB;
    const additive = (vs: string, fs: string, mirror: number) => new THREE.ShaderMaterial({
      uniforms: uni({ uMirror: { value: mirror } }), vertexShader: GLSL_COMMON + WORLD + vs, fragmentShader: pre + fs,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const ringGeo = new THREE.PlaneGeometry(2, 2);
    [1, 0].forEach((mirror) => {
      const ring = new THREE.Mesh(ringGeo, additive(RING_VS, RING_FS, mirror));
      ring.frustumCulled = false;
      ring.renderOrder = mirror ? 4 : 15;
      this.scene.add(ring);
      const g = new THREE.Mesh(gateGeo, additive(GATE_VS, GATE_FS, mirror));
      g.frustumCulled = false;
      g.renderOrder = mirror ? 5 : 20;
      this.scene.add(g);
      const b = new THREE.Mesh(beamGeo, additive(BEAM_VS, BEAM_FS, mirror));
      b.frustumCulled = false;
      b.renderOrder = mirror ? 6 : 22;
      this.scene.add(b);
    });

    // Light shafts from the rig above
    const coneGeo = new THREE.CylinderGeometry(0.06, 1, 1, 32, 1, true).translate(0, -0.5, 0);
    for (let i = 0; i < NS; i++) {
      const su = { uCol: { value: new THREE.Color() }, uBright: { value: 0 } };
      const m = new THREE.Mesh(coneGeo, new THREE.ShaderMaterial({
        uniforms: Object.assign({}, U, S, su), vertexShader: SHAFT_VS, fragmentShader: pre + SHAFT_FS,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      m.frustumCulled = false;
      m.renderOrder = 24;
      this.shafts.push(m);
      this.shaftU.push(su);
      this.scene.add(m);
    }

    // Glints on the front corners of the letters (they ride on the logo)
    const lp = geo.getAttribute('position') as THREE.BufferAttribute;
    let zMax = -Infinity;
    for (let i = 0; i < lp.count; i++) zMax = Math.max(zMax, lp.getZ(i));
    const seen: { [k: string]: boolean } = {};
    const corners: number[] = [];
    for (let i = 0; i < lp.count; i++) {
      if (lp.getZ(i) < zMax - 1e-3) continue;
      const key = Math.round(lp.getX(i) * 200) + ',' + Math.round(lp.getY(i) * 200);
      if (seen[key]) continue;
      seen[key] = true;
      corners.push(lp.getX(i), lp.getY(i), zMax + 0.01);
    }
    const nc = corners.length / 3;
    const cSeed = new Float32Array(nc);
    for (let i = 0; i < nc; i++) cSeed[i] = (i * 0.6180339) % 1;
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3));
    gg.setAttribute('aSeed', new THREE.BufferAttribute(cSeed, 1));
    const glints = new THREE.Points(gg, new THREE.ShaderMaterial({
      uniforms: uni({}), vertexShader: GLSL_COMMON + WORLD + GLINT_VS, fragmentShader: GLINT_FS,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glints.frustumCulled = false;
    glints.renderOrder = 40;
    this.logo.add(glints);

    // Sparks for the drop
    const SPARKS = 700;
    const sr = new Float32Array(SPARKS * 4);
    for (let i = 0; i < SPARKS * 4; i++) sr[i] = Math.random();
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    sg.setAttribute('aRand', new THREE.BufferAttribute(sr, 4));
    const sparks = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: uni({ uSparkAge: this.sparkAge }), vertexShader: GLSL_COMMON + WORLD + SPARK_VS, fragmentShader: SPARK_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sparks.frustumCulled = false;
    sparks.renderOrder = 30;
    this.scene.add(sparks);

    // Dust
    const DUST = 3200;
    const pos = new Float32Array(DUST * 3);
    const rnd = new Float32Array(DUST * 4);
    for (let i = 0; i < DUST; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 30;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 13;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 34;
      for (let k = 0; k < 4; k++) rnd[i * 4 + k] = Math.random();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dg.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      uniforms: uni({}), vertexShader: GLSL_COMMON + WORLD + DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 26;
    this.scene.add(dust);
  }

  enter(): void {
    this.seed = Math.floor(Math.random() * 4);
    this.lastVariant = -1;
    this.routed = false;
    this.patternMix = 1;
    this.kickAge[0] = this.kickAge[1] = 9;
    this.kickAmp[0] = this.kickAmp[1] = 0;
    this.sparkAge.value = 10;
    this.drift = 0;
    this.ringSpin = 0; this.spinA = 0; this.spinB = 0;
    this.sweepSlow = 0;
  }

  /** Where beam i of pattern p starts and points (into this.beamO / this.beamD). */
  private beam(p: number, i: number, t: number, o: THREE.Vector3, d: THREE.Vector3): void {
    const k = i / NB;
    if (p === 0) {        // burst: spokes out of the ring's centre, leaning towards the room
      const th = k * TAU + this.spinA;
      o.set(0, RING_Y, RING_Z + 0.5);
      d.set(Math.cos(th), Math.sin(th), 0.42);
    } else if (p === 1) { // tunnel: a cone of beams flying past the camera
      const th = k * TAU - this.spinB;
      const s = 0.2 + 0.05 * Math.sin(t * 0.7);
      o.set(0, RING_Y, RING_Z + 0.5);
      d.set(Math.cos(th) * s, Math.sin(th) * s + 0.035, 1);
    } else if (p === 2) { // fan: a sheet of beams low over the floor, rising and falling
      const th = (i / (NB - 1) - 0.5) * 1.5 + 0.22 * Math.sin(t * 0.45);
      const el = 0.045 + 0.05 * Math.sin(t * 0.9 + k * 2.0);
      o.set(0, FLOOR_Y + 0.8, RING_Z + 6);
      d.set(Math.sin(th), el, Math.cos(th));
    } else {              // scissor: two fans from the sides, crossing in front of the logo
      const left = i < NB / 2;
      const j = left ? i : i - NB / 2;
      const kk = j / (NB / 2 - 1) - 0.5;
      const sx = left ? -1 : 1;
      o.set(sx * 14, FLOOR_Y + 0.5, -26);
      const sweep = Math.sin(t * 0.6 + (left ? 0 : Math.PI)) * 0.35;
      d.set(-sx * (0.5 + kk * 0.9 + sweep), 0.1 + 0.18 * (kk + 0.5), 1);
    }
    d.normalize();
  }

  update(fr: Frame): void {
    const a = fr.audio;
    const t = fr.t;
    const dt = Math.min(Math.max(fr.dt, 0), 0.1);
    const S = this.S;
    const inten = Math.min(1, Math.max(0, a.intensity));
    const calm = 1 - Math.min(1, Math.max(0, (inten - 0.2) / 0.6)); // 1 in a breakdown, 0 at full tilt
    const pulse = a.beat * inten;
    const kick = a.kick * inten;
    const v = fr.variant + this.seed;

    // ---- colours: the palette's three hues, routed differently each phrase ----
    const cols = this.cols;
    cols[0] = fr.colors.a; cols[1] = fr.colors.b; cols[2] = fr.colors.c;
    const r = ((v % 3) + 3) % 3;
    for (let i = 0; i < 3; i++) norm(cols[(r + i) % 3], this.target[i]);
    const kc = this.routed ? 1 - Math.exp(-dt * 1.5) : 1;
    this.routed = true;
    this.hue[0].lerp(this.target[0], kc);
    this.hue[1].lerp(this.target[1], kc);
    this.hue[2].lerp(this.target[2], kc);
    S.uR0.value.copy(this.hue[0]);
    S.uR1.value.copy(this.hue[1]);
    S.uR2.value.copy(this.hue[2]);

    // ---- phrase changes: a new shot, laser pattern and stage shape ----
    if (fr.variant !== this.lastVariant) {
      const first = this.lastVariant < 0;
      this.lastVariant = fr.variant;
      this.patternPrev = first ? (v % 4) : this.pattern;
      this.pattern = ((v % 4) + 4) % 4;
      this.patternMix = first ? 1 : 0;
      S.uRingShapeB.value = S.uRingShape.value;
      S.uRingShape.value = RING_SHAPES[((v % 6) + 6) % 6];
      S.uRingMorph.value = first ? 1 : 0;
      if (first) {
        const sh = SHOTS[((v % 4) + 4) % 4];
        this.camYaw = sh.yaw; this.camH = sh.height; this.camDist = sh.dist; this.camLook = sh.look;
        S.uGateShape.value = GATE_SHAPES[((v % 4) + 4) % 4];
      }
    }
    const bps = Math.max(a.bpm, 60) / 60;
    this.patternMix = Math.min(1, this.patternMix + dt * bps * 0.5);
    S.uRingMorph.value = Math.min(1, S.uRingMorph.value + dt * bps * 0.25);
    const gateShapeT = GATE_SHAPES[((v % 4) + 4) % 4];
    S.uGateShape.value = smooth(S.uGateShape.value, gateShapeT, 1 - Math.exp(-dt * 1.2));

    // ---- its own exit and entrance: through the mirror ----
    // How far under: its exit, or its entrance played backwards. 0 while no own move plays, so every term of the
    // move below adds exactly 0 at exit 0 and at arrive 1. Everything is a pure function of this value (and of
    // the moment, which changes only at rest): a change that runs back undoes it, and no state is kept.
    const under = !fr.own ? 0 : fr.exit > 0 ? fr.exit : 1 - fr.arrive;
    const dEase = under * under * (3 - 2 * under);            // slow out of its place, slow into the floor
    // on a drop it bursts up through the surface: fast out of the floor, a tenth of the way over its place, then
    // home (a back-out ease of arrive, written in `under` so that it is exactly 0 at arrive 1)
    const sk = fr.moment === 'drop' ? under * under * ((SINK.BACK + 1) * under - SINK.BACK) : dEase;
    // the seam where it cuts the mirror: lit from its approach until the last of it is under
    const seam = ease(under / 0.3) * (1 - ease((under - 0.8) / 0.2));
    // the ripples run out over the move, going in as coming out (their radius by the move's own clock, 1 at
    // rest either way), seen from the first touch to the end
    const run = !fr.own ? 1 : fr.exit > 0 ? fr.exit : fr.arrive;
    const rip = ease((under - 0.2) / 0.2) * (1 - ease((under - 0.75) / 0.25));
    S.uSink.value.set(seam, SINK.RING_R0 + SINK.RING_R1 * run, rip, 0);
    // the drop's sparks are thrown from where the logo is (exactly 0 at rest: written 0 - x, one zero whatever sign
    // of zero the moment's ease gives)
    S.uSparkLift.value = 0 - SINK.DEPTH * sk;

    // ---- camera: glides to the phrase's shot, drifts, opens up in a breakdown ----
    const sh = SHOTS[((v % 4) + 4) % 4];
    const kcam = 1 - Math.exp(-dt * 0.9);
    this.camYaw = smooth(this.camYaw, sh.yaw, kcam);
    this.camH = smooth(this.camH, sh.height, kcam);
    this.camDist = smooth(this.camDist, sh.dist + calm * 3.2, kcam);
    this.camLook = smooth(this.camLook, sh.look, kcam);
    this.drift += dt * (0.25 + 0.75 * inten);
    const yaw = this.camYaw + Math.sin(this.drift * 0.21) * 0.09;
    // (in its own move the camera comes down a little and looks down after the logo)
    const h = this.camH + Math.sin(this.drift * 0.17 + 1.0) * 0.35 - SINK.CAM * dEase;
    const dist = this.camDist - kick * 0.35;
    this.camera.position.set(Math.sin(yaw) * dist, h, Math.cos(yaw) * dist);
    this.camera.lookAt(0, this.camLook - SINK.LOOK * dEase, 0);

    // ---- the logo: hovers, sways, faces the camera; a shove on the kick ----
    // (in its own move it goes down through the mirror, turning a little as it goes)
    const L = this.logoRig;
    L.position.set(0, Math.sin(this.drift * 0.5) * 0.12 - SINK.DEPTH * sk, kick * 0.28);
    // (the nod on the kick slides every reflection down the letters and back)
    L.rotation.set(Math.sin(this.drift * 0.31) * 0.05 - kick * 0.035, yaw * 0.45 + Math.sin(this.drift * 0.23) * 0.12 + SINK.TURN * dEase, Math.sin(this.drift * 0.19) * 0.02);
    L.scale.setScalar(1 + kick * 0.012);
    L.updateMatrixWorld();
    this.mirrorLogo.position.copy(L.position);
    this.mirrorLogo.rotation.copy(L.rotation);
    this.mirrorLogo.scale.copy(L.scale);

    S.uLogoInv.value.copy(L.matrixWorld).invert();

    // ---- sky dome follows the camera ----
    this.sky.position.copy(this.camera.position);

    // ---- the hall moves with the journey ----
    // A gate passes the logo every bar at full speed. The director wraps its travel every
    // 4096 beats; that is a jump of 1024 * GATE_SP here, a whole number of hall lengths
    // (NG divides 1024) and of floor tiles, so the wrap is invisible.
    this.gateTravel = journey(fr) * GATE_SP * 0.25;
    S.uGateTravel.value = this.gateTravel % (GATE_SP * NG * 8);
    S.uGateFlash.value = kick * 0.35 + a.dropFlash * 0.3;
    S.uRingPulse.value = pulse * 0.6 + a.dropFlash * 0.4;
    const ds = dt * (0.04 + 0.22 * inten);
    this.ringSpin = (this.ringSpin + ds * 0.6) % SPIN_WRAPS.ring;
    this.spinA = (this.spinA + ds) % SPIN_WRAPS.laser;
    this.spinB = (this.spinB + ds * 1.3) % SPIN_WRAPS.laser;
    S.uRingSpin.value = this.ringSpin;
    S.uCalm.value = calm;
    S.uBeatIdx.value = a.beatIndex % 64;
    S.uRim.value = kick * 1.0 + a.dropFlash * 0.6;

    // ---- kick rings across the floor ----
    if (a.onKick || (a.onBeat && a.kick > 0.6)) {
      if (this.kickAge[0] > 0.15) {
        this.kickAge[1] = this.kickAge[0]; this.kickAmp[1] = this.kickAmp[0];
        this.kickAge[0] = 0; this.kickAmp[0] = inten;
      }
    }
    this.kickAge[0] += dt; this.kickAge[1] += dt;
    const k0 = this.kickAge[0], k1 = this.kickAge[1];
    S.uKickRing.value.set(2 + k0 * 26, this.kickAmp[0] * Math.exp(-k0 * 2.2), 2 + k1 * 26, this.kickAmp[1] * Math.exp(-k1 * 2.2) * 0.7);

    // ---- light sweeps across the letters: one per bar with the kick, a slow one in a breakdown ----
    const bp = a.barPhase;
    S.uSweep.value.x = Math.min(1, bp * 1.7);
    S.uSweepAmt.value.x = (bp < 0.6 ? Math.sin(Math.min(1, bp / 0.6) * Math.PI) : 0) * inten * (1 - calm * 0.8);
    this.sweepSlow += dt * 0.07;
    if (this.sweepSlow > 1) this.sweepSlow -= 1;
    const ss = this.sweepSlow;
    S.uSweep.value.y = ss;
    S.uSweepAmt.value.y = Math.sin(ss * Math.PI) * (0.35 + 0.65 * calm);

    // ---- lasers ----
    const beatIdx = a.beatIndex;
    const pm = this.patternMix * this.patternMix * (3 - 2 * this.patternMix);
    for (let i = 0; i < NB; i++) {
      this.beam(this.pattern, i, t, this.beamO, this.beamD);
      if (pm < 1) {
        this.beam(this.patternPrev, i, t, this.beamO2, this.beamD2);
        this.beamO.lerp(this.beamO2, 1 - pm);
        this.beamD.lerp(this.beamD2, 1 - pm).normalize();
      }
      // a chase that steps round on every beat; in a breakdown only every third beam stays
      const on = (((i + beatIdx) % 3) + 3) % 3 === 0 ? 1 : 0.28;
      const keep = i % 3 === 0 ? 1 : Math.min(1, Math.max(0, (inten - 0.3) / 0.35));
      const br = keep * (0.12 + 0.5 * inten * (0.35 + 0.65 * on * (0.4 + 0.6 * a.beat))) + a.dropFlash * 0.2 * keep;
      S.uBeamA.value[i].set(this.beamO.x, this.beamO.y, this.beamO.z, br);
      S.uBeamB.value[i].set(this.beamD.x, this.beamD.y, this.beamD.z, i % 4 === 0 ? 0.85 : 0);
    }

    // ---- light shafts from above ----
    for (let i = 0; i < NS; i++) {
      const ph = this.drift * (0.18 + i * 0.05) + i * 1.7;
      const ax = SPOT_X[i];
      const az = SPOT_Z[i];
      const apex = this.tmpV.set(ax * 0.9, 13.5, az - 3);
      const tx = ax * 0.35 + Math.sin(ph) * 3.0;
      const tz = az * 0.5 + Math.cos(ph * 1.3) * 2.5;
      const dir = this.beamD.set(tx - apex.x, FLOOR_Y - apex.y, tz - apex.z);
      const len = dir.length();
      dir.divideScalar(len);
      const half = 0.13 + 0.03 * Math.sin(ph * 0.7);
      const m = this.shafts[i];
      m.position.copy(apex);
      this.tmpQ.setFromUnitVectors(this.down, dir);
      m.quaternion.copy(this.tmpQ);
      const rb = Math.tan(half) * len * 1.15;
      m.scale.set(rb, len * 1.15, rb);
      const bright = (0.16 + 0.34 * calm + 0.25 * pulse * (i % 2 === (beatIdx & 1) ? 1 : 0.3)) * (1 + a.dropFlash);
      S.uSpotA.value[i].set(apex.x, apex.y, apex.z, Math.cos(half));
      S.uSpotB.value[i].set(dir.x, dir.y, dir.z, bright);
      const su = this.shaftU[i];
      // each shaft has one colour, the same in its cone, its dust, its pool and its highlight
      if (i === 3) su.uCol.value.copy(this.hue[0]).lerp(this.hue[2], 0.5);
      else su.uCol.value.copy(i === 0 ? this.hue[0] : i === 1 ? this.hue[2] : this.hue[1]);
      su.uBright.value = bright * 0.3;
    }

    // ---- sparks: a shower on the drop ----
    if (a.onDrop) this.sparkAge.value = 0;
    else this.sparkAge.value = Math.min(10, this.sparkAge.value + dt);

    // ---- coloured lights round the logo ----
    for (let i = 0; i < 3; i++) {
      const ph = this.drift * (0.5 + i * 0.17) + i * 2.1;
      S.uLightP.value[i].set(Math.sin(ph) * 7, 1.5 + Math.cos(ph * 1.3) * 3, 3 + Math.cos(ph) * 2.5);
      S.uLightC.value[i].copy(this.hue[i]).multiplyScalar(0.5 + 0.8 * pulse + 0.5 * a.dropFlash);
    }
  }
}
