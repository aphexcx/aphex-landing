// Logo Tunnel: the chase. An endless machined tunnel flown at speed after the Aphex logo, which hangs ahead of us
// in front of a light. It tells one story across a track, in the chapters of Frame.story:
//
//   intro      we stand still in a black tunnel. Far away the logo in front of a small light. On every beat a pulse
//              runs along the lamps toward us, and bank by bank they come on
//   groove     we move. A ring of light passes on every beat, the tunnel winds, the logo stays ahead, out of reach
//   breakdown  the plates turn to glass: deep sea outside. We coast. Light falls from far above, whales of light swim by
//   build      we speed up, the water turns to streaks, the logo comes nearer with every bar, the glass cracks
//   drop       the tunnel ends. The glass bursts, we shoot out into the light and catch the logo: giant, right ahead
//   peak       no walls now. The logo flies just ahead, rolling on the bar, the whales with it, rings race past
//   outro      we slow down together. The logo turns just ahead, one soft ring passes on every beat
//
// Every chapter is a state that holds as long as the music stays, and any chapter can follow any other: each is one
// record of numbers (lookOf), a pure function of the story and the music's clock, and a change glides from what is on
// screen. The walls are the one thing that travels: they end or begin ahead of us and the edge flies past (WALLS).
//
// Four layers in one scene: the world outside (a quad), the motes and streaks in it, the whales and the bursting glass
// (meshes), and in front the tunnel (a quad again: a polygon shaft that may bend, met analytically, with ribs, gates and
// panes; where it is glass, or gone, it lets the world behind through). Only the solid logo is raymarched, in its box.
//
// Its own exit and entrance (transitions-interface.md): the POWER. Leaving, from any chapter, the lights go out from
// the camera down to the far end, until the logo hangs alone in its light; coming in, they come back on from the far
// end toward the camera (on a drop in one beat, the camera hurled forward and the logo flying in out of its light).
// Original work (no Shadertoy source); look after the logo-in-the-middle tunnels of the
// visuals Scott Pagano made for Gareth Emery, which Afik named as the reference.

import * as THREE from 'three';
import { Colors, Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { Chapter, Story, STORY_AT_REST } from '../story';

const SEG = 2.0;      // tunnel segment length (world units)
const GATE = 4;       // a logo gate every GATE segments
const BLOCK = 64;     // segments per z block (keeps shader z small and precise)
const WRAP = 4096;    // segment hash period (z is continuous for a whole visit, so any period is seamless)
const DIST_WRAP = 4096; // the world outside repeats after this many units (its patterns' scales are n / 256)
const LOGO_W = 2.05;  // logo half-width (world) while it is ahead: fits inside every gate of every shaft
const SIDES = [8, 8, 6, 10]; // the shaft's cross-section, picked on each visit
const HOOP = 10;      // the rings of light close in this many units a beat
const HOOP_AT = 2.2;  // and pass (leave the frame's corners) this far ahead of the camera, on the beat
// Its own move: the front of the dark runs out from FRONT_NEAR (the screen's corners) to FRONT_FAR ahead of the
// camera (the haze), the logo comes in from FLY further on, a drop hurls the camera LUNGE.
const EDGE = 4.4;          // the depth at which the shaft's walls meet the top and bottom of the frame
const FRONT_NEAR = EDGE / 1.6;
const FRONT_FAR = EDGE / 0.07;
const FLY = 3.5;
const LUNGE = 6;
// The walls' edge: seen from WALL_FAR ahead until it leaves the frame at WALL_NEAR, at an even pace on screen.
const WALL_FAR = 90;
const WALL_NEAR = 1.4;
const NOWHERE = 1e5;

/** What every layer of the scene shares: the camera, the colours, the power, the noise. */
const WORLD = /* glsl */ `
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf, uDist;
uniform vec3 uCRib, uCLine, uCLogo, uCSun, uCHaze, uCSea, uCRay;
uniform sampler2D uNoise;   // r and g: two fields of soft noise; it repeats
// Its own exit and entrance. uPow: how dark (x), the flare where the lights come on (y), how far the light behind
// the logo opens (z), the power left beyond the front (w); (0, 0, 0, 1) while it simply plays. uPowFront: the depth
// ahead of the camera where the dark ends, and how soft its edge is. uPowSun: the light's size (1 while it plays).
uniform vec4 uPow;
uniform vec2 uPowFront;
uniform float uPowSun;

// Smoothstep written out: falling ramps (edges reversed) are undefined for the built-in on some GPUs.
// Every call site has a non-zero edge span.
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// atan(y, x) is undefined at the origin (an exact centre pixel, a ray down the axis): never ask it there.
float atan2s(float y, float x) { return atan(y, abs(x) + abs(y) < 1e-7 ? 1e-7 : x); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// Its own exit and entrance: how much of its power anything at depth z has (the dark runs from the
// camera to uPowFront.x; the lights flare where they come on). Exactly 1 while the show simply plays.
float powerAt(float z) {
  float x = (z - uPowFront.x) / uPowFront.y;
  float y = x - 0.6;
  return 1.0 - uPow.x + uPow.x * ss(0.0, 1.0, x) * uPow.w + uPow.y * exp(-y * y * 4.0);
}

// The light the surface lets down: a web of bright lines that never stands still (q: level, world units).
float web(vec2 q, float lod) {
  float a = textureLod(uNoise, q * (9.0 / 256.0) + vec2(uTime * 0.011, 0.0), lod).r;
  float b = textureLod(uNoise, q * (9.0 / 256.0) + vec2(0.31, uTime * 0.013), lod).g;
  float w = 1.0 - min(abs(a - b) * 4.0, 1.0);
  return w * w;
}
`;

/** Tunnel space (x right, y up, z ahead of the camera) to clip space, as the full-screen layers see it. */
const TO_CLIP = /* glsl */ `
vec4 toClip(vec3 w) {
  vec3 v = (w - uCamPos) * uCamRot;
  return vec4(v.x * uRes.y / (uTanHalf * uRes.x), v.y / uTanHalf, v.z * 1.001 - 0.1, v.z);
}
`;

const QUAD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// ---- The world outside: the deep sea, and after the drop the open light -------------------------------------------
const OUTSIDE_FRAG = /* glsl */ `
uniform float uSea, uAir, uRush, uDusk, uDepth;
uniform sampler2D uHills;   // the seabed's height, 0..1, round and smooth; it repeats
varying vec2 vUv;

const vec3 SUNWARD = vec3(0.281, 0.899, 0.337);   // where the light falls from

// The seabed, once we have sunk to it: hills under us, their height drawn in lines of light, and small lights on them.
vec3 seabed(vec3 rd) {
  float H = mix(60.0, 9.5, uDepth);
  float k = H / max(-rd.y, 1e-3), h = 0.0;
  vec2 q = vec2(0.0);
  for (int i = 0; i < 3; i++) {                       // (a few steps toward where the ray meets the hills)
    q = uCamPos.xz + rd.xz * k + vec2(0.0, uDist);
    h = textureLod(uHills, q * (2.0 / 256.0), 0.0).r * 11.6;
    k = mix(k, max(H + 3.5 - h, 1.0) / max(-rd.y, 1e-3), 0.8);
  }
  // its lines of height, as on a chart: thin ones, and every fourth a strong one
  float c = h * 2.6, f = max(fwidth(c), 1e-4);
  float strong = step(mod(floor(c), 4.0), 0.5);
  float line = ss(0.05 + f, 0.0, abs(fract(c) - 0.5)) * 0.05 / (0.05 + f) * (0.45 + 0.9 * strong);
  vec2 g = q * 0.5, cell = mod(floor(g), 2048.0);
  float n = hash12(cell);
  float lamp = step(0.86, n) * exp(-dot(fract(g) - 0.5, fract(g) - 0.5) * 60.0) * (0.55 + 0.45 * sin(uTime * 0.8 + n * 90.0));
  float haze = exp(-k * 0.024);
  return (uCRay * (line * 0.9 + 0.035 * h / 9.0) + uCLogo * lamp * 1.6 * ss(70.0, 20.0, k)) * haze;
}

vec3 sea(vec3 rd, float jit) {
  // From just under the surface (uDepth 0) to the bottom (1): the light above draws away and narrows
  float d0 = uDepth;
  vec3 col = uCSea * (0.10 + (1.5 - 1.15 * d0) * pow(clamp(rd.y * 0.5 + 0.55, 0.0, 1.0), 3.0));
  float calm = 1.0 - 0.75 * uRush;
  if (rd.y > 0.2) {                                   // the surface, overhead and nowhere else
    float k = (30.0 + 80.0 * d0) / rd.y;
    vec2 q = rd.xz * k + vec2(0.0, uDist);
    col += uCRay * (web(q, min(1.5 + k * 0.03, 5.0)) * 0.40 + 0.06) * exp(-k * 0.02) * ss(0.2, 0.75, rd.y) * calm * (1.0 - 0.6 * d0);
  }
  float s = max(dot(rd, SUNWARD), 0.0);
  float s4 = s * s * s * s;
  col += uCRay * (s4 * s4 * 0.22 * (1.0 - 0.7 * d0) + s4 * s4 * s4 * s4 * s4 * s4 * 0.5);
  // shafts of light standing in the water
  float acc = 0.0;
  for (int i = 0; i < 9; i++) {
    float t = 4.0 + (float(i) + jit) * 5.6;
    vec3 p = uCamPos + rd * t;
    vec2 q = p.xz - SUNWARD.xz / SUNWARD.y * p.y + vec2(0.0, uDist);
    float d = textureLod(uNoise, q * (5.0 / 256.0) + vec2(uTime * 0.004, 0.0), 0.0).r;
    acc += ss(0.52, 0.80, d) * exp(-t * 0.026) * clamp(0.5 + p.y * 0.035, 0.04, 1.3);
  }
  col += uCRay * acc * 0.24 * calm * (1.0 - 0.6 * d0) * (1.0 + 0.8 * uVocal);     // (a voice opens the light)
  if (d0 > 0.04 && rd.y < -0.03) col += seabed(rd) * ss(0.04, 0.6, d0) * ss(0.03, 0.16, -rd.y) * calm;
  return col;
}

// Veils of light we race through: three wide sleeves of cloud round our way, lit from ahead.
vec3 air(vec3 rd) {
  float r = max(length(rd.xy), 1e-3);
  float a = atan2s(rd.y, rd.x) / TAU;
  float fwd = max(rd.z, 0.0);
  vec3 col = vec3(0.0);
  for (int j = 0; j < 3; j++) {
    float fj = float(j);
    float z = (9.0 + 12.0 * fj) * fwd / r;
    vec2 q = vec2(a * (2.0 + fj) + 0.37 * fj, (z + uDist) * (2.0 / 256.0));
    vec2 n = textureLod(uNoise, q, 0.0).rg;
    float m = textureLod(uNoise, q * vec2(3.0, 4.0) + 0.3, 0.0).g;
    float f = textureLod(uNoise, q * vec2(9.0, 10.0) + 0.7, 0.0).r;
    float d = n.r * 0.56 + m * 0.30 + f * 0.14;
    float ahead = textureLod(uNoise, q + vec2(0.0, 0.03), 0.0).r;
    float body = ss(0.44, 0.76, d);
    float lit = clamp(0.35 + (n.r - ahead) * 3.5, 0.0, 1.0);      // the side that faces the light
    vec3 c = fj < 0.5 ? uCLine : fj < 1.5 ? uCRib : uCRay;
    col += c * body * (0.12 + 0.75 * lit) * exp(-z * 0.016) * ss(0.0, 7.0, z);
  }
  return col * 0.55;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(uCamRot * vec3(p * 2.0 * uTanHalf, 1.0));
  float jit = hash12(gl_FragCoord.xy + fract(uTime) * 17.0);
  vec3 col = vec3(0.0);
  if (uSea > 0.002) col += sea(rd, jit) * uSea;
  float r = max(length(rd.xy), 1e-3);
  if (uRush > 0.002) {                                // the water tears into streaks along our way
    float a = atan2s(rd.y, rd.x) / TAU;
    float z = 7.0 * max(rd.z, 0.0) / r;
    float n = textureLod(uNoise, vec2(a * 7.0, (z + uDist) * (1.0 / 256.0)), 0.0).g;
    float m = textureLod(uNoise, vec2(a * 23.0, (z + uDist) * (2.0 / 256.0)), 0.0).r;
    col += (uCRay * ss(0.55, 0.85, n) + uCLine * ss(0.6, 0.85, m) * 0.6) * exp(-z * 0.03) * ss(0.0, 4.0, z) * uRush * 0.4;
  }
  if (uAir > 0.002) col += air(rd) * uAir;
  // the last light, low: the outro's sky
  col += uCSea * uDusk * (0.6 + 1.4 * exp(-r * 2.2));
  col *= powerAt(3.0 * max(rd.z, 0.0) / r);
  gl_FragColor = vec4(clamp(col, 0.0, 16.0), 1.0);
}
`;

// ---- Motes: what hangs in the water, and in the build and the open light the streaks it becomes ---------------------
const MOTES = 1500;
const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uMotes, uStreak, uMoteIn;
uniform vec2 uBend;
varying vec2 vQ;
varying vec3 vC;
${TO_CLIP}
void main() {
  float a = aSeed.x * TAU;
  float R = uMoteIn + aSeed.y * aSeed.y * 26.0;
  float z = fract(aSeed.z - uDist / 128.0) * 128.0 - 8.0;
  vec3 w = vec3(cos(a) * R, sin(a) * R, z);
  w.xy += vec2(sin(uTime * 0.31 + aSeed.w * 40.0), cos(uTime * 0.23 + aSeed.w * 70.0)) * 0.35 * (1.0 - min(uStreak, 1.0));
  float len = uStreak * (2.0 + 9.0 * aSeed.w);
  vec3 e = w + vec3(0.0, 0.0, len);
  w.xy += uBend * w.z * w.z; e.xy += uBend * e.z * e.z;
  vec4 c0 = toClip(w), c1 = toClip(e);
  c0.w = max(c0.w, 0.3); c1.w = max(c1.w, 0.3);
  vec2 s0 = c0.xy / c0.w * uRes, s1 = c1.xy / c1.w * uRes;   // half pixels
  vec2 d = s1 - s0;
  float l = length(d);
  vec2 t = l > 1e-3 ? d / l : vec2(1.0, 0.0);
  float end = position.x * 0.5 + 0.5;                         // 0 the near end, 1 the far end
  float depth = mix(c0.w, c1.w, end);
  float size = (0.012 + 0.03 * aSeed.w * aSeed.w) * uRes.y / (uTanHalf * depth);
  float px = max(size, 1.6);
  vec2 s = mix(s0, s1, end) + (t * position.x + vec2(-t.y, t.x) * position.y) * px;
  gl_Position = vec4(s / uRes, 0.0, 1.0);
  float fade = exp(-z * 0.028) * ss(118.0, 90.0, z) * ss(-7.0, 1.0, z);
  float tw = 0.6 + 0.4 * sin(uTime * (0.7 + aSeed.w) + aSeed.x * 90.0);
  vC = mix(uCRay, aSeed.w > 0.6 ? uCLogo : uCLine, 0.5) * fade * min(size / px, 1.0) * mix(tw, 1.0, min(uStreak, 1.0))
     * (1.0 + 1.5 * uStreak) * uMotes * powerAt(max(z, 0.0));
  vQ = position.xy;
  if (uMotes < 0.002 || c0.w <= 0.3) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const MOTE_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vC;
void main() {
  float d = clamp(1.0 - dot(vQ, vQ) * 0.98, 0.0, 1.0);
  gl_FragColor = vec4(vC * d * d, 1.0);
}
`;

// ---- The whales of light -------------------------------------------------------------------------------------------
const WHALE_VERT = /* glsl */ `
attribute vec4 aPart;   // along the body (0 nose, 1 tail), round it (0 the back, 0.5 the belly), out along a fin, what it is
uniform mat4 uPose;
uniform float uSwim, uTurn;
varying vec3 vN, vW;
varying vec4 vPart;
${TO_CLIP}
void main() {
  vec3 q = position, n = normal;
  float s = aPart.x;
  if (aPart.w > 0.5 && aPart.w < 1.5) {               // the long fins row slowly
    float side = sign(position.x);
    float an = side * (0.16 + 0.34 * sin(uSwim * 0.5 - aPart.z * 0.9)) * (0.4 + 0.6 * aPart.z);
    vec2 root = vec2(side * 0.075, -0.04);
    float ca = cos(an), sa = sin(an);
    vec2 d = q.xy - root;
    q.xy = root + vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y);
    n.xy = vec2(ca * n.x - sa * n.y, sa * n.x + ca * n.y);
  }
  float amp = 0.008 + 0.075 * s * s;                  // and the tail beats up and down
  float ph = uSwim - s * 3.0;
  q.y += amp * sin(ph) - 0.012 * sin(uSwim);
  float slope = -(0.15 * s * sin(ph) - 3.0 * amp * cos(ph));
  n.z -= slope * n.y;
  q.x += uTurn * (s - 0.35) * (s - 0.35);
  vec4 w = uPose * vec4(q, 1.0);
  vW = w.xyz;
  vN = mat3(uPose) * n;
  vPart = aPart;
  gl_Position = toClip(vW);
}
`;
const WHALE_FRAG = /* glsl */ `
uniform vec4 uLife;     // how much it is there, its song (0..1), its own number, how bright its light is
varying vec3 vN, vW;
varying vec4 vPart;
void main() {
  if (uLife.x < 0.003) discard;
  vec3 n = vN / max(length(vN), 1e-6);
  vec3 v = uCamPos - vW;
  float far = max(length(v), 1e-3);
  v /= far;
  if (dot(n, v) < 0.0) n = -n;
  float s = vPart.x, a = vPart.y, fin = clamp(vPart.z, 0.0, 1.0), what = vPart.w;
  float rim = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  rim = rim * rim * rim;
  float top = clamp(n.y * 0.6 + 0.4, 0.0, 1.0);
  float side = a < 0.5 ? a : 1.0 - a;                 // 0 the back, 0.5 the belly
  float near = ss(3.0, 11.0, far);                    // (right beside us it must not burn)
  float small = ss(0.04, 0.4, fwidth(s) * 12.0);      // far away the drawing gives way to the shape
  vec3 ink = mix(uCRay, uCLine, 0.35 + 0.35 * sin(uLife.z * 2.3));
  vec3 pale = mix(ink, uCLogo, 0.35);
  // the light it carries runs from its head to its tail, and once a bar with its song
  float run = fract(s * 0.8 - uTime * 0.16 - uLife.z * 0.37);
  float pulse = exp(-run * 5.0) + 0.6 * uLife.y * exp(-abs(fract(s - uBar) - 0.5) * 9.0);
  float skin = textureLod(uNoise, vec2(s * 1.7 + uLife.z * 0.3, side * 2.4), 0.0).r;
  vec3 back = uCSea * 0.5 + uCRay * top * (0.05 + 0.30 * web(vW.xz + vec2(0.0, uDist), 0.0));
  vec3 col;
  if (what < 0.5) {
    // dark above, pale below, and the pale throat is grooved from the chin to the middle
    float edge = 0.27 + 0.05 * sin(s * 11.0 + 0.6) + 0.10 * (skin - 0.5);
    float under = ss(edge, edge + 0.07, side) * ss(1.0, 0.72, s);
    float throat = ss(0.60, 0.50, s) * ss(0.0, 0.03, s);
    float gx = side * 46.0;
    float groove = ss(0.18, 0.36, abs(fract(gx) - 0.5)) * ss(1.0, 0.35, fwidth(gx)) * throat;
    vec3 belly = pale * (0.20 + 0.10 * skin) * (1.0 - 0.72 * groove);
    col = mix(back, belly, under * (1.0 - 0.45 * small));
    // the jaw, long and bowed, and the eye behind its corner
    float jaw = side - (0.30 - 0.10 * ss(0.02, 0.2, s) + 0.10 * ss(0.17, 0.235, s));
    float mouth = ss(0.013, 0.004, abs(jaw)) * ss(0.24, 0.225, s) * ss(0.005, 0.02, s);
    vec2 e = vec2((s - 0.232) * 11.0, (side - 0.262) * 6.0);
    float eye = ss(0.16, 0.09, length(e)), ring = ss(0.05, 0.0, abs(length(e) - 0.24));
    col = mix(col, vec3(0.0), max(mouth, eye) * 0.9 * (1.0 - small));
    col += pale * ring * 0.2 * (1.0 - small);
    // lights on its back, like stars, and one line of them down its side
    vec2 g = vec2(s * 30.0, side * 26.0), cell = floor(g), c = fract(g) - 0.5;
    float h = hash12(cell + uLife.z * 7.0);
    float star = step(0.74, h) * ss(0.30, 0.05, length(c - (vec2(fract(h * 17.0), fract(h * 31.0)) - 0.5) * 0.4)) * (1.0 - under);
    float row = ss(0.012, 0.003, abs(side - edge + 0.035)) * ss(0.42, 0.18, abs(fract(s * 34.0) - 0.5)) * ss(0.2, 0.28, s) * ss(0.98, 0.9, s);
    col += (ink * star * (0.35 + 1.5 * pulse) + pale * row * (0.5 + 2.2 * pulse)) * uLife.w * (1.0 - 0.75 * small);
  } else {
    // the fins: pale, thin, lit along their edges
    float lip = ss(0.10, 0.02, min(a, 1.0 - a)) + ss(0.06, 0.0, 1.0 - fin) * 0.6;
    float bones = ss(0.10, 0.02, abs(fract(a * 5.0) - 0.5)) * 0.25 * (1.0 - small);
    col = mix(back, pale * (0.17 + 0.12 * skin), what < 2.5 ? 0.85 : 0.2) + ink * (lip * 0.35 + bones * 0.3) * uLife.w;
  }
  // its edge against the water, brighter where the light runs
  col += mix(ink, uCSun, 0.3) * rim * (0.55 + 1.1 * pulse) * uLife.w * (1.0 - 0.4 * small);
  col *= 0.35 + 0.65 * near;
  float seen = exp(-far * 0.013) * uLife.x;
  gl_FragColor = vec4(clamp(col, 0.0, 8.0) * powerAt(max(vW.z, 0.0)), clamp(seen, 0.0, 1.0));
}
`;

// ---- Schools of small fish, each a dart of light -----------------------------------------------------------------------
const FISH = 520;
const FISH_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec4 uSchoolA, uSchoolB;   // where a school is, and how much of it shows
varying vec2 vQ;
varying vec3 vC;
${TO_CLIP}
vec3 place(vec4 c, float a, float drift) {
  float lay = aSeed.y * 2.0 - 1.0;
  float R = (1.0 + 2.6 * sqrt(aSeed.w)) * (1.0 + 0.35 * sin(a * 2.0 + drift)) * (1.0 - 0.35 * lay * lay);
  return c.xyz + vec3(cos(a) * R * 0.75, lay * 1.5 + 0.7 * sin(a + drift * 0.7), sin(a) * R * 1.9);
}
void main() {
  vec4 c = aSeed.z < 0.6 ? uSchoolA : uSchoolB;
  float drift = uTime * 0.23 + (aSeed.z < 0.6 ? 0.0 : 2.0);
  float a = aSeed.x * TAU + uTime * (0.34 + 0.12 * aSeed.w);
  vec3 w0 = place(c, a, drift), w1 = place(c, a + 0.09, drift);
  vec4 c0 = toClip(w0), c1 = toClip(w1);
  float near = min(c0.w, c1.w);
  c0.w = max(c0.w, 0.3); c1.w = max(c1.w, 0.3);
  vec2 s0 = c0.xy / c0.w * uRes, s1 = c1.xy / c1.w * uRes;
  vec2 d = s1 - s0;
  float l = length(d);
  vec2 t = l > 1e-3 ? d / l : vec2(1.0, 0.0);
  float end = position.x * 0.5 + 0.5;
  float size = 0.05 * uRes.y / (uTanHalf * mix(c0.w, c1.w, end)) * (1.0 - 0.6 * end * end);
  float px = max(size, 1.3);
  gl_Position = vec4((mix(s0, s1, end) + (t * position.x * 0.5 + vec2(-t.y, t.x) * position.y) * px) / uRes, 0.0, 1.0);
  // a wave of light runs through the school as it turns to the light
  float turn = pow(0.5 + 0.5 * sin(a * 1.0 - uTime * 0.9), 6.0);
  vC = mix(uCRay, uCLogo, turn) * (0.25 + 1.3 * turn) * min(size / px, 1.0) * exp(-c0.w * 0.03) * c.w * powerAt(max(w0.z, 0.0));
  vQ = position.xy;
  if (c.w < 0.003 || near < 0.6) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

// ---- The wake the logo leaves on the way: two sheets of light from its ends, past us -------------------------------------
const WAKE = 72;          // steps of it
const WAKE_VERT = /* glsl */ `
attribute vec3 aWake;     // across the sheet (-1..1), how old (0..1), which end of the logo
uniform float uWake;
varying vec3 vWake;
varying float vNear;
${TO_CLIP}
void main() {
  gl_Position = toClip(position);
  vNear = position.z;
  vWake = aWake;
}
`;
const WAKE_FRAG = /* glsl */ `
uniform float uWake;
varying vec3 vWake;
varying float vNear;
void main() {
  float v = vWake.x, age = clamp(vWake.y, 0.0, 1.0);
  // threads of vapour, drawn out along the way, thinner toward the sheet's edges
  float n = textureLod(uNoise, vec2(v * 0.11 + vWake.z * 0.3, (vNear + uDist) * (3.0 / 256.0)), 0.0).r;
  float m = textureLod(uNoise, vec2(v * 0.37 + vWake.z * 0.7, (vNear + uDist) * (4.0 / 256.0)), 0.0).g;
  float body = ss(0.42, 0.72, n * 0.6 + m * 0.4) * (1.0 - v * v) * (1.0 - v * v);
  float fade = (1.0 - age) * ss(0.25, 2.2, vNear) * powerAt(max(vNear, 0.0)) * ss(0.0, 0.2, age);
  vec3 c = mix(uCLogo, vWake.z > 0.0 ? uCRib : uCLine, 0.25 + 0.75 * age);
  gl_FragColor = vec4(c * body * 0.55 * fade * uWake, 1.0);
}
`;

// ---- The glass, bursting at the drop ---------------------------------------------------------------------------------
const SHARDS = 420;
const SHARD_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec2 uBurst;    // seconds since the glass burst, how much of it is there
varying vec3 vC;
varying vec2 vQ;
${TO_CLIP}
void main() {
  float t = uBurst.x;
  float a = aSeed.x * TAU;
  float R = 2.9 + t * (1.0 + 7.0 * aSeed.w);
  float z = 1.0 + aSeed.y * 46.0 - t * (10.0 + 16.0 * aSeed.z);
  vec3 c = vec3(cos(a) * R, sin(a) * R, z);
  float sp = (aSeed.w - 0.5) * 9.0 * t + aSeed.z * 6.0, sq = (aSeed.y * 7.0 - 3.5) * t + aSeed.x * 40.0;
  vec3 x = vec3(cos(sp), sin(sp) * cos(sq), sin(sp) * sin(sq));
  vec3 y = vec3(-sin(sp), cos(sp) * cos(sq), cos(sp) * sin(sq));
  vec3 nn = cross(x, y);
  float size = 0.12 + 0.5 * aSeed.z * aSeed.z;
  vec2 q = position.xy * vec2(1.0 + aSeed.w, 1.0);
  vec3 w = c + (x * q.x + y * q.y) * size;
  gl_Position = toClip(w);
  vec3 v = normalize(uCamPos - c);
  float glint = abs(dot(nn, normalize(v + vec3(0.0, 0.2, 1.0))));
  glint = glint * glint; glint = glint * glint; glint = glint * glint;
  vC = mix(uCRay, uCSun, aSeed.w) * (0.10 + 1.7 * glint) * uBurst.y * exp(-max(z, 0.0) * 0.03) * ss(0.4, 2.0, z) * powerAt(max(z, 0.0));
  vQ = position.xy;
  if (uBurst.y < 0.003 || z < 0.4) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const SHARD_FRAG = /* glsl */ `
varying vec3 vC;
varying vec2 vQ;
void main() {
  // bright along its broken edges
  float e = min(min(vQ.y + 0.5, 0.9 - vQ.y - 1.732 * abs(vQ.x) * 0.9), 0.4);
  gl_FragColor = vec4(vC * (0.35 + 1.6 * ss(0.12, 0.0, max(e, 0.0))), 1.0);
}
`;
// ---- The tunnel, the logo and its light ---------------------------------------------------------------------------
const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform float uZOff, uSegBase, uN, uRot0;
uniform vec3 uLogoPos;
uniform mat3 uLogoRot;
uniform float uLogoSize;
uniform vec2 uLogoScr, uSunScr;
uniform vec4 uLogoInv;
uniform float uWave, uKickL, uSweep, uGlow, uRingRot, uTrail, uBeatPos;
// The story. uBend: the way ahead curves by this much times depth squared. uWalls: the walls stand from x to y ahead
// of the camera. uGlass: x the plates turned to glass, y the cracks in it, z how much sea light falls in, w windows in
// the steel. uLamps: x the lamps' level, y the depth from which they are on, z how soft that edge is, w 1 once all are on.
uniform vec2 uBend, uWalls;
uniform vec4 uGlass;
uniform vec4 uLamps;
uniform vec4 uHoop;     // the rings of light: units a beat, radius, how bright, how soft
uniform vec4 uLight;    // the light behind the logo: its size, its strength, the mouth ahead of us, the portal's ring
uniform vec2 uShock;      // the ring thrown out from the logo: how wide, how bright
uniform float uWindows;  // how far the windows have taken over (0..1)
uniform float uGround;  // how quiet it is behind the letters
uniform vec3 uFlash;    // the drop's one flash (x), how solid the logo's face is lit (y), the dust (z)
varying vec2 vUv;

#define R 3.0
#define SEGL ${SEG.toFixed(1)}
#define GATEN ${GATE.toFixed(1)}
#define WRAPN ${WRAP.toFixed(1)}
#define HT 0.14
#define WT 0.12
#define HG 0.7
#define WG 0.5
#define LTH 0.07
#define LBEV 0.018

float gPx; // world size of one pixel at the point being shaded (antialiasing)

// A line of half-width w at distance d, antialiased for the pixel size: it keeps its energy
// when it gets thinner than a pixel instead of shimmering.
float aline(float d, float w) {
  float f = w + gPx;
  return ss(f, 0.0, d) * (w / f);
}

float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  return d + length(p - q);
}

float segHash(float s, float salt) { return hash12(vec2(mod(s, WRAPN), salt)); }

// ---- tunnel ---------------------------------------------------------------
// Where the axis runs at depth z: the tunnel is a straight shaft in the coordinates xy - axisAt(z), so a straight ray
// is a parabola in there and every face is met by a quadratic.
vec2 axisAt(float z) { return uBend * z * z; }
// One pass over the polygon's faces gives the exit from the shaft (apothem R) and, for
// each rib family, the interval the ray spends inside the free core (apothem R - H):
// the ribs live in the shell between the core and the wall. Rays may start anywhere
// inside the shaft (the camera, or a point on a wall for a reflection).
void core(float c, float d, float q, inout vec2 span) {
  // c: how far inside this face the ray starts; it is inside while q t^2 + d t < c
  float disc = d * d + 4.0 * q * c;
  if (c >= 0.0) {
    if (disc <= 0.0) return;
    float den = d + sqrt(disc);
    if (den > 1e-5) span.y = min(span.y, 2.0 * c / den);
    return;
  }
  if (disc <= 0.0) { span = vec2(1e6, -1e6); return; }
  float s = sqrt(disc), den = d - s;
  if (den > -1e-5) { span = vec2(1e6, -1e6); return; }
  span.x = max(span.x, 2.0 * c / den);
  if (d + s < -1e-5) span.y = min(span.y, 2.0 * c / (d + s));
}
void shaft(vec3 ro, vec3 rd, out float tw, out vec2 nW, out vec2 cT, out vec2 cG) {
  tw = 1e6; nW = vec2(0.0, -1.0);
  cT = vec2(-1e6, 1e6); cG = vec2(-1e6, 1e6);
  vec2 o2 = ro.xy - axisAt(ro.z);
  vec2 d2 = rd.xy - 2.0 * uBend * ro.z * rd.z;
  vec2 q2 = -uBend * rd.z * rd.z;
  float da = TAU / uN;
  vec2 n = vec2(cos(uRot0), sin(uRot0));
  mat2 st = mat2(cos(da), sin(da), -sin(da), cos(da));
  for (int i = 0; i < 12; i++) {
    if (float(i) >= uN) break;
    float d = dot(d2, n), o = dot(o2, n), q = dot(q2, n);
    float c = max(R - o, 0.0);
    float disc = d * d + 4.0 * q * c;
    if (disc > 0.0) {
      float den = d + sqrt(disc);
      if (den > 1e-5) {
        float t = 2.0 * c / den;
        if (t < tw) { tw = t; nW = n; }
      }
    }
    core(R - HT - o, d, q, cT);
    core(R - HG - o, d, q, cG);
    n = st * n;
  }
  tw = max(tw, 0.0);
}

// First rib of a family (period P, width W) met while the ray is in the shell during
// [ta, tb], either way along z. Returns t and sets m: 1 = inner face, 2 = end face.
float ribSpan(vec3 ro, vec3 rd, float ta, float tb, float P, float W, out float m) {
  m = 0.0;
  if (tb <= ta) return 1e6;
  float zs = uZOff + ro.z + rd.z * ta;
  float k = floor(zs / P);
  float l = zs - k * P;
  if (l < W) { m = 1.0; return ta; }
  float zf = rd.z > 0.0 ? (k + 1.0) * P : k * P + W;
  float tf = (zf - uZOff - ro.z) / (abs(rd.z) < 1e-5 ? 1e-5 : rd.z);
  if (tf > ta && tf < tb) { m = 2.0; return tf; }
  return 1e6;
}

// The shell is everything outside the core interval c, up to the wall at tw.
float ribs(vec3 ro, vec3 rd, vec2 c, float tw, float P, float W, out float m) {
  float m1;
  bool hitsCore = c.x < c.y && c.y > 0.0;
  if (!hitsCore) return ribSpan(ro, rd, 0.0, tw, P, W, m);
  float t = ribSpan(ro, rd, 0.0, min(c.x, tw), P, W, m);   // before entering the core (if outside it)
  if (t < 1e5) return t;
  t = ribSpan(ro, rd, max(c.y, 0.0), tw, P, W, m1);
  m = m1;
  return t;
}

// q: the point in the shaft's own coordinates (its axis at 0, 0)
struct Hit { float t; float m; vec3 p; vec3 n; vec2 q; };
// m: 0 wall, 1 rib inner, 2 rib end, 3 gate inner, 4 gate end
Hit tunnel(vec3 ro, vec3 rd) {
  if (uWalls.x > 9e4) {                                 // no walls anywhere (after the drop): nothing to trace
    Hit none; none.t = 1e6; none.m = 0.0; none.p = ro + rd * 1e6; none.n = vec3(0.0, 0.0, -1.0); none.q = none.p.xy;
    return none;
  }
  float tw; vec2 nw, cT, cG;
  shaft(ro, rd, tw, nw, cT, cG);
  Hit h; h.t = tw; h.m = 0.0;
  float m;
  float t1 = ribs(ro, rd, cT, tw, SEGL, WT, m);
  if (t1 < h.t) { h.t = t1; h.m = m; }
  float t2 = ribs(ro, rd, cG, tw, SEGL * GATEN, WG, m);
  if (t2 < h.t) { h.t = t2; h.m = m + 2.0; }
  h.p = ro + rd * h.t;
  h.q = h.p.xy - axisAt(h.p.z);
  h.n = (h.m == 2.0 || h.m == 4.0) ? vec3(0.0, 0.0, -sign(rd.z)) : vec3(-nw, 0.0);
  return h;
}

// Polygon face frame at a point: face normal (outward), tangent, u along the face.
void faceAt(vec2 xy, out vec2 n, out vec2 tg, out float u) {
  float da = TAU / uN;
  float a = atan2s(xy.y, xy.x) - uRot0;
  float an = uRot0 + floor(a / da + 0.5) * da;
  n = vec2(cos(an), sin(an));
  tg = vec2(-n.y, n.x);
  u = dot(xy, tg);
}

// How much of their light the tunnel's lamps have at depth z: its own exit and entrance, and the story (in the intro
// they come on bank by bank toward us, each with a flare).
float lampsAt(float z) {
  float x = (z - uLamps.y) / uLamps.z;
  float y = x - 0.7;
  return powerAt(z) * (uLamps.x * mix(ss(0.0, 1.0, x), 1.0, uLamps.w) + exp(-y * y * 5.0) * 0.9 * (1.0 - uLamps.w));
}
// Is there a wall at depth z?
float wallAt(float z) { return step(uWalls.x, z) * step(z, uWalls.y); }

// The rings of light close in on every beat; the light they throw on the walls at depth z.
float waveAt(float z) {
  float x = (z - ${HOOP_AT.toFixed(1)}) / uHoop.x + uWave;
  float d = abs(x - floor(x + 0.5)) * uHoop.x;
  return exp(-d * 0.9) * exp(-max(z, 0.0) * 0.022) * step(-0.5, x) * uHoop.z * (0.35 + 0.65 * uInt);
}

// How much of a wall plate is glass (0 steel, 1 glass): the plates turn one by one.
float glassAt(float seg, vec2 fn, float iu) {
  float h = segHash(seg * 5.0 + iu, floor(fn.x * 5.0 + fn.y * 11.0) + 31.0);
  float g = ss(h * 0.7, h * 0.7 + 0.3, uGlass.x);
  float win = uGlass.w * step(mod(seg, 64.0), 9.5 + 40.0 * uWindows) * step(h, 0.35 + 0.45 * uWindows) * step(-0.3, fn.y);
  return max(g, win);
}

// The glass gives way: from a point on a pane, cracks run out and rings join them (q: the place on the pane).
float cracks(vec2 q, vec2 id) {
  float h = hash12(id);
  float grow = uGlass.y * 1.2 - h * 1.4;
  if (grow <= 0.0) return 0.0;
  if (h > 0.42) return 0.0;                              // not every pane
  vec2 at = vec2(hash12(id + 3.1), hash12(id + 7.7)) - 0.5;
  vec2 d = q - (h < 0.21 ? vec2(sign(at.x) * 1.2, at.y * 1.6) : vec2(at.x * 1.8, sign(at.y) * 0.95));   // it gives where the frame holds it
  float r = length(d);
  float a = atan2s(d.y, d.x) / TAU * 7.0;
  float i = floor(a), f = fract(a);
  float k = hash12(vec2(i, h * 91.0));
  float reach = grow * 4.5 * (0.35 + 0.65 * k);
  float l = aline(abs(f - 0.2 - 0.6 * k + 0.16 * (abs(fract(r * 1.7 + k * 9.0) - 0.5) - 0.25) / max(r, 0.3)) * TAU / 7.0 * r, 0.006) * step(r, reach);
  float rr = r * (1.0 - 0.35 * abs(f - 0.5) + 0.25 * k) * 2.1;
  l += aline(abs(fract(rr) - 0.5) / 2.1, 0.0025) * step(hash12(vec2(i, floor(rr) + h * 37.0)), 0.34) * step(r, reach * 0.8);
  return l;
}

// What glows by itself at a tunnel hit (used directly and in reflections).
vec3 emissive(Hit h, float zRel) {
  if (h.t > 1e5 || wallAt(zRel) < 0.5) return vec3(0.0);   // no surface: nothing glows
  float zA = uZOff + h.p.z;
  float segF = floor(zA / SEGL);
  float seg = segF + uSegBase;
  float zz = zA - segF * SEGL;
  float wv = waveAt(zRel);
  float kk = uKickL * exp(-abs(zRel) * 0.25) * 0.55;   // the kick lifts the nearest rings
  float tn = tan(PI / uN);
  vec2 fn, tg; float u;
  faceAt(h.q, fn, tg, u);
  float ap = dot(h.q, fn);                              // distance of the point from the axis, per face
  float hw = ap * tn;                                   // half-width of the face there
  vec3 e = vec3(0.0);
  if (h.m == 1.0) {
    // rib inner face: a strip light, broken at the polygon corners
    float strip = aline(abs(zz - WT * 0.5), 0.018);
    float gap = ss(0.02, 0.1, hw - abs(u));
    float on = 0.55 + 0.45 * sin(seg * TAU * 1109.0 / 4096.0 + uTime * 0.8);
    e += uCRib * strip * gap * (0.9 * on + wv * 2.4 + kk * 2.2);
  } else if (h.m == 2.0) {
    // rib end: a lit lip on its inner edge
    e += uCRib * aline(abs(ap - (R - HT)), 0.006) * (0.5 + wv * 1.5 + kk);
  } else if (h.m == 3.0) {
    // gate inner face: two strip lights and a dashed band between them
    float zg = zA - floor(zA / (SEGL * GATEN)) * SEGL * GATEN;
    float s2 = aline(abs(zg - 0.08), 0.014) + aline(abs(zg - (WG - 0.08)), 0.014);
    float dash = step(0.45, fract(u * 1.6 + seg * 0.37)) * aline(abs(zg - WG * 0.5), 0.05);
    float gap = ss(0.02, 0.1, hw - abs(u));
    e += (uCRib * s2 * (1.1 + wv * 2.4 + kk * 2.0) + uCLine * dash * (0.25 + wv * 1.4)) * gap;
  } else if (h.m == 4.0) {
    // gate front: lit inner and outer lips, and the logo emblem on its top beam
    float lips = aline(abs(ap - (R - HG)), 0.009) * (1.0 + wv * 2.0 + kk) + aline(abs(ap - (R - 0.05)), 0.005) * 0.4;
    e += uCLine * lips;
    // a collar on the beam: its marks click round on the beat
    float ca = atan2s(h.q.y, h.q.x) / TAU + 0.5;
    float mark = step(0.5, fract(ca * 40.0 + uRingRot * 0.5)) * aline(abs(ap - (R - HG + 0.1)), 0.02);
    float tick = step(0.82, fract(ca * 120.0 - uRingRot)) * aline(abs(ap - (R - HG + 0.17)), 0.018);
    e += (uCRib * mark * 0.7 + uCLogo * tick * 0.5) * (0.35 + wv * 1.8 + kk);
    float da = TAU / uN;
    float upper = ss(cos(da * 0.5), cos(da * 0.28), dot(fn, normalize(uCamRot[1].xy + vec2(0.0, 1e-5))));
    if (upper > 0.0 && h.n.z < 0.0) {
      // on the beam that is up for us, centred: it reads whatever way the camera is rolled
      float sc = R * tn * 0.78;
      vec2 lp = vec2(-u, ap - (R - HG * 0.5)) / sc;
      float d = sdLogo(lp);
      float pxl = max(gPx / sc, 1e-5);
      float fill = ss(pxl, -pxl, d);
      float gl = exp(-max(d, 0.0) * 40.0) * 0.18;
      float bar = exp(-uBar * 9.0) * uInt;               // flares on the downbeat of every bar
      e += uCLogo * (fill + gl) * (0.13 + 0.42 * wv + 0.22 * bar + 0.08 * uMid) * (1.0 - 0.5 * uGlass.x) * upper;     // (a third of the logo we are after)
    }
  } else {
    // wall: corner light lines, glowing seams, status lights and the odd engraved logo plate
    float pz = (zz - WT) / (SEGL - WT);
    float corner = aline(hw - abs(u), 0.026);
    e += uCLine * corner * (0.5 + wv * 1.6 + kk * 0.5);
    float iu = clamp(floor((u + hw * 1.5) / hw), 0.0, 2.0);   // 3 panels across the face
    float steel = 1.0 - glassAt(seg, fn, iu);
    if (steel > 0.004) {
    vec3 e0 = e;
    float seamU = aline(abs(abs(u) - hw * 0.5), 0.005);
    float seamZ = aline(abs(pz - 0.5) * (SEGL - WT), 0.005);
    e += uCRib * (seamU + seamZ) * (0.05 + 0.3 * uHigh + 0.8 * wv);
    // a few panels per segment are level meters (3 panels across the face, 2 along the segment)
    float iz = step(0.5, pz);                                 // 2 along the segment
    float ph = segHash(seg * 7.0 + iu * 2.0 + iz, floor(fn.x * 5.0 + fn.y * 11.0) + 3.0);
    float kind = segHash(floor(seg / 32.0), 5.0);
    if (ph > (kind < 0.28 ? 0.6 : 0.88)) {
      // a level meter behind smoked glass: bars that dance with the bass, mids and highs
      float pwid = iu == 1.0 ? hw : hw * 0.5;
      vec2 pc = vec2((u - (iu - 1.0) * hw * 0.75) / pwid, fract(pz * 2.0) - 0.5);
      float inside = step(max(abs(pc.x), abs(pc.y)), 0.42);
      float nb = iu == 1.0 ? 12.0 : 6.0;
      float bi = floor((pc.x + 0.42) / 0.84 * nb);
      float band = bi < nb * 0.34 ? uBass : bi < nb * 0.67 ? uMid : uHigh;
      float lvl = clamp(band * (0.45 + 0.55 * hash12(vec2(bi + ph * 50.0, floor(uBeatPos * 2.0)))) * (0.5 + 0.6 * uInt), 0.0, 1.0);
      float yy = (pc.y + 0.42) / 0.84;                        // 0 at the panel's near end
      float cell = fract(yy * 10.0), colm = fract((pc.x + 0.42) / 0.84 * nb);
      float cellPx = (0.84 * (SEGL - WT) * 0.5 / 10.0) / max(gPx, 1e-4);
      float led = mix(0.45, ss(0.1, 0.3, cell) * ss(0.08, 0.25, colm) * ss(0.92, 0.75, colm), ss(2.0, 5.0, cellPx));
      float on = step(yy, lvl) * led;
      vec3 lc = mix(uCRib, uCLogo, yy);
      e += inside * (lc * on * 0.45 + uCHaze * 0.01) * (1.0 + wv);
    }
    // light trails racing past along the walls
    float tu = hw * (segHash(floor(fn.x * 5.0 + fn.y * 11.0), 77.0) - 0.5) * 1.5;
    float run = fract((zA + uTrail) / 32.0) * 32.0;
    float trail = ss(0.0, 0.15, run) * (exp(-run * 1.2) * 2.0 + ss(8.0, 0.5, run) * 0.4);
    e += mix(uCLine, uCLogo, 0.5) * aline(abs(u - tu), 0.012) * trail * (0.15 + 1.4 * uInt * uInt) * (kind > 0.7 ? 1.6 : 1.0);
    if (kind > 0.7) {
      // a gallery: tubes of light down the middle of the faces, dash by dash, each lighting up as a ring passes
      float tube = aline(abs(abs(u) - hw * 0.25), 0.016) * ss(0.06, 0.12, pz) * ss(0.94, 0.88, pz);
      e += mix(uCRib, uCLogo, 0.35) * tube * (0.35 + wv * 2.2 + kk);
    }
    // status lights: a pair of tiny LEDs at the foot of each panel, blinking on the beat
    vec2 led = vec2(abs(u) - hw * 0.82, zz - (SEGL - 0.12));
    float ledOn = step(0.5, segHash(seg + floor(uBeatPos), floor(fn.x * 7.0 + fn.y * 3.0) + 9.0));
    e += uCLine * aline(length(led), 0.012) * (0.25 + 1.8 * ledOn * uInt);
    float hsh = segHash(seg, floor(fn.x * 5.0 + fn.y * 11.0) + 21.0);
    if (hsh > 0.93) {
      float zc = WT + (SEGL - WT) * 0.5;
      float sc;
      vec2 lp;
      if (abs(fn.x) > 0.6) {
        // side walls: the name runs along the tunnel, upright
        sc = (SEGL - WT) * 0.42;
        float sg = sign(fn.x);
        lp = vec2(-sg * (zz - zc), sg * u) / sc;
      } else {
        // floor and ceiling: across the tunnel, top towards the far end (floor) or the camera (ceiling)
        sc = hw * 0.8;
        float sg = sign(fn.y);
        lp = vec2(-sg * u, -sg * (zz - zc)) / sc;
      }
      float d = sdLogo(lp);
      float pxl = max(gPx / sc, 1e-5);
      float fill = ss(pxl, -pxl, d);
      float rim = ss(pxl + 0.006, 0.0, abs(d - 0.012));
      e += uCLogo * (fill * (0.02 + wv * 0.5 + kk * 0.2) + rim * (0.05 + wv * 0.4)) * ss(0.1, 0.6, uCamRot[1].y);
    }
    e = mix(e0, e, steel);
    }
  }
  // where the walls end or begin their edge is alight
  vec2 rim = abs(uWalls - zRel);
  e += uCSun * exp(-min(rim.x, rim.y) * 1.6) * 1.2;
  return e * lampsAt(zRel);
}

// ---- logo -----------------------------------------------------------------
float mapLogo(vec3 q) {
  float d2 = sdLogo(q.xy);
  vec2 w = vec2(d2 + LBEV, abs(q.z) - LTH + LBEV);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - LBEV;
}

vec3 logoNormal(vec3 q) {
  vec2 e = vec2(0.0025, -0.0025);
  vec3 g = e.xyy * mapLogo(q + e.xyy) + e.yyx * mapLogo(q + e.yyx) + e.yxy * mapLogo(q + e.yxy) + e.xxx * mapLogo(q + e.xxx);
  float l = length(g);
  return l > 1e-7 ? g / l : vec3(0.0, 0.0, -1.0);
}

// Ray against the logo's box, then sphere tracing inside it. Returns world t (or 1e6)
// and the closest miss (logo units) for edge antialiasing.
float traceLogo(vec3 ro, vec3 rd, out vec3 qh, out float dmin) {
  dmin = 1e6;
  qh = vec3(0.0);
  mat3 iR = transpose(uLogoRot);
  vec3 qo = iR * (ro - uLogoPos) / uLogoSize;
  vec3 qd = iR * rd;
  qd = mix(qd, vec3(1e-5), vec3(lessThan(abs(qd), vec3(1e-5))));   // no zero divisors in the slab test
  vec3 bmax = vec3(1.02, 0.27, LTH + 0.01);
  vec3 inv = 1.0 / qd;
  vec3 t0 = (-bmax - qo) * inv, t1 = (bmax - qo) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  float ta = max(max(tn.x, tn.y), max(tn.z, 0.0));
  float tb = min(min(tf.x, tf.y), tf.z);
  if (ta > tb) return 1e6;
  float t = ta;
  for (int i = 0; i < 48; i++) {
    vec3 q = qo + qd * t;
    float d = mapLogo(q);
    dmin = min(dmin, d);
    if (d < 0.0005) { qh = q; return t * uLogoSize; }
    t += d * 0.9;
    if (t > tb) break;
  }
  return 1e6;
}

// ---- light shafts through the logo ---------------------------------------------
float logoMaskScr(vec2 s) {
  vec2 d = s - uLogoScr;
  vec2 lq = vec2(dot(uLogoInv.xy, d), dot(uLogoInv.zw, d));
  vec2 uv = vec2(lq.x * 0.5 + 0.5, lq.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  // An explicit mip level: inside the jittered shaft loop the implicit derivatives jump from one
  // 2x2 pixel quad to the next, and a biased lookup would pick its mip per quad (a flicker).
  return textureLod(uLogo, uv, 2.0).r;
}

// What one ray sees of the tunnel, the haze in it and the light at its end: its colour, and how much it hides.
vec4 walls(vec3 ro, vec3 rd, float pxAng, out float hitT) {
  Hit h = tunnel(ro, rd);
  float zRel = h.p.z;
  float there = h.t < 1e5 ? wallAt(zRel) : 0.0;
  vec3 col = vec3(0.0);
  float alpha = 0.0;                           // how much of the world outside this layer hides

  // --- the tunnel's surface: dark brushed metal, lit by its own lights, or glass ---
  if (there > 0.5) {
    gPx = h.t * pxAng;
    alpha = 1.0;
    vec2 fn, tg; float u;
    faceAt(h.q, fn, tg, u);
    float hw = dot(h.q, fn) * tan(PI / uN);
    float zA = uZOff + h.p.z;
    float zz = zA - floor(zA / SEGL) * SEGL;
    float seg = floor(zA / SEGL) + uSegBase;
    float iu = clamp(floor((u + hw * 1.5) / hw), 0.0, 2.0);
    vec3 n = (h.m == 2.0 || h.m == 4.0) ? h.n : vec3(-fn, 0.0);
    float gls = 0.0;                           // glass here
    if (h.m == 0.0) {
      float pz = (zz - WT) / (SEGL - WT);
      gls = glassAt(seg, fn, iu);
      // the panes sit in frames: the beams at the corners and the ribs; as the last plates go, the bars between go too
      float bar = min(abs(abs(u) - hw * 0.5) - 0.012, abs(pz - 0.5) * (SEGL - WT) - 0.012);
      bar = max(bar, (uGlass.x - 0.7) * 0.2);
      gls *= ss(0.0, max(gPx, 0.012), min(hw - abs(u) - 0.06, bar));
      // panel bevels: tilt the normal near the panel borders so they catch the light
      float bz = ss(0.05, 0.0, pz) - ss(0.95, 1.0, pz) + 0.6 * (ss(0.47, 0.5, pz) - ss(0.5, 0.53, pz));
      float bu = (ss(hw * 0.95, hw, abs(u)) - 0.6 * ss(0.03, 0.0, abs(abs(u) - hw * 0.5))) * sign(u);
      // some panels are vents: slats that throw the reflections into stripes
      float iz = step(0.5, pz);
      float vh = segHash(seg * 7.0 + iu * 2.0 + iz, floor(fn.x * 5.0 + fn.y * 11.0) + 3.0);
      if (vh < 0.3 && fn.y > -0.9) {
        float sl = sin(zz * 70.0);
        bz += 0.5 * sl * (1.0 - ss(0.008, 0.025, gPx)) * (1.0 - gls);   // fade before the slats alias
      }
      n = normalize(n + vec3(tg * bu * 0.7, -bz * 0.7));
    }
    vec3 e = emissive(h, zRel);
    float wv = waveAt(zRel);
    float kk = uKickL * exp(-abs(zRel) * 0.25) * 0.55;
    float lit = lampsAt(zRel);
    float pool = exp(-zz * 2.2) + exp(-(SEGL - zz) * 3.0);
    float ndl = 0.3 + 0.7 * clamp(dot(n, -rd), 0.0, 1.0);
    float grain = 0.75 + 0.25 * hash12(vec2(floor(u * 40.0), floor(zz * 6.0) + mod(seg, 512.0) * 12.0));  // brushed plates
    vec3 base = (vec3(0.006, 0.0065, 0.008) * grain + uCRib * pool * 0.022 * (1.0 + wv * 1.5 + kk) * lit) * ndl;
    // the light from above that comes in through the glass moves over the frames
    float day = uGlass.z * powerAt(zRel);
    if (day > 0.003) base += uCRay * (0.02 + 0.16 * web(vec2(h.p.x, uDist + h.p.z) * 1.5, 0.0)) * day * (0.35 + 0.65 * clamp(n.y, 0.0, 1.0)) * grain;
    col = base + e;
    // glossy reflection of the tunnel's lights
    vec3 rr = reflect(rd, n);
    Hit h2 = tunnel(h.p + n * 0.01, rr);
    gPx = (h.t + h2.t) * pxAng * 1.5;
    vec3 re = emissive(h2, h2.p.z) * exp(-h2.t * 0.05);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0);
    // the floor is wet and mirror-like; the other plates are satin
    float gloss = h.m == 0.0 ? (fn.y < -0.9 ? 0.55 : 0.3) : 0.18;
    col += re * gloss * (0.2 + 0.8 * fres);
    // glints from the light at the end of the tunnel on edges that face it
    float sp = pow(max(rr.z, 0.0), 90.0);
    col += uCSun * sp * 0.35 * (0.6 + 0.4 * uBass) * uLight.y * mix(0.3 + 0.7 * ss(uLamps.y * 0.8, uLamps.y * 1.3, zRel), 1.0, uLamps.w);
    if (gls > 0.0) {
      vec3 g = e * 0.6 + re * (0.10 + 0.8 * fres) + uCSun * sp * 0.2 * uLight.y;   // the beams' light in the pane, and what it mirrors
      g += uCRay * day * 0.12 * fres;
      float al = 0.07 + 0.55 * fres;
      if (uGlass.y > 0.002) {
        gPx = h.t * pxAng;
        float cr = cracks(vec2(u, zz - WT - (SEGL - WT) * 0.5), vec2(mod(seg, 1024.0), floor(fn.x * 5.0 + fn.y * 11.0)));
        g += (uCSun * 0.9 + uCRay * 0.6) * cr * (0.9 + 1.2 * wv + 0.8 * uKickL);
        al = min(1.0, al + cr * 0.5);
      }
      col = mix(col, g, gls);
      alpha = mix(1.0, al, gls);
    }
  } else h.t = 1e6;

  // --- haze, and the light at the end of the tunnel ---
  vec3 sunDir = normalize(vec3(axisAt(24.0), 24.0) - ro);
  float toward = clamp(dot(rd, sunDir), 0.0, 1.0);
  float calm = 1.0 - clamp(uInt, 0.0, 1.0);
  vec3 far = uCSun * (pow(toward, 200.0) * 0.5 + pow(toward, 30.0) * 0.06) * (0.85 + 0.3 * uBass + 0.3 * calm) * uLight.y;
  if (there > 0.5) {
    float fog = 1.0 - exp(-h.t * 0.03);
    float clear = uGlass.x;                    // glass: the frames far away melt into the sea
    col = mix(col, uCHaze * 0.012 * (1.0 - clear) + far, fog);
    alpha = mix(alpha, 1.0 - clear, fog);
  } else {
    // out of the mouth: the open light ahead
    col += far + (uCSun * (0.10 + 0.55 * pow(toward, 6.0)) + uCRay * 0.05) * uLight.z;
  }
  hitT = h.t;
  return vec4(col, alpha);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float pxAng = 2.0 * uTanHalf / uRes.y;       // one pixel, as a slope
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamRot * vec3(p * 2.0 * uTanHalf, 1.0));

  float hitT;
  vec4 wall = walls(ro, rd, pxAng, hitT);
  // Where the depth breaks and it shows (a rib before the water, not dark steel before dark steel, nor what is far off in
  // the haze) the pixel is taken again at three more points: smooth edges
  float ht = min(hitT, 300.0), lt = log2(max(ht, 0.5));
  float shows = fwidth(wall.a) + fwidth(dot(wall.rgb, vec3(0.4)));
  if (fwidth(lt) > 0.07 && shows > 0.03 && ht - fwidth(ht) < 40.0) {
    float t1;
    for (int i = 0; i < 3; i++) {
      vec2 o = i == 0 ? vec2(0.375, -0.125) : i == 1 ? vec2(-0.375, 0.25) : vec2(0.125, 0.4);
      wall += walls(ro, normalize(uCamRot * vec3((p + o / uRes.y) * 2.0 * uTanHalf, 1.0)), pxAng, t1);
    }
    wall *= 0.25;
  }
  vec3 col = wall.rgb;
  float alpha = wall.a;
  float calm = 1.0 - clamp(uInt, 0.0, 1.0);

  // --- the portal behind the logo: the destination, a ring of light that never comes closer ---
  {
    float zp = uLogoPos.z + 2.2;
    float tp = (zp - ro.z) / max(rd.z, 1e-4);
    if (tp > 0.0 && tp < hitT) {
      gPx = tp * pxAng;
      vec2 q = ro.xy + rd.xy * tp - axisAt(zp);
      float rr = length(q);
      float a = atan2s(q.y, q.x) / TAU + 0.5;
      float dash = step(0.42, fract(a * 36.0 + uRingRot));
      float tick = step(0.8, fract(a * 72.0 - uRingRot * 0.5));
      float ring = aline(abs(rr - 2.05), 0.012) * (1.0 + 2.0 * uGlow)
                 + aline(abs(rr - 1.86), 0.03) * dash * (0.55 + 1.2 * uGlow)
                 + aline(abs(rr - 2.2), 0.004) * 0.8
                 + aline(abs(rr - 1.74), 0.006) * tick * 0.7;
      col += mix(uCLine, uCSun, 0.4) * ring * uLight.w;
    }
  }

  // --- the rings of light that pass on every beat: a strong one on the bar's first ---
  if (uHoop.z > 0.003) {
    for (int i = 0; i < 8; i++) {
      float k = float(i) - uWave;
      float zp = ${HOOP_AT.toFixed(1)} + uHoop.x * k;
      if (zp < 0.35) continue;
      float tp = (zp - ro.z) / max(rd.z, 1e-4);
      if (tp <= 0.0 || tp > hitT) continue;
      gPx = tp * pxAng;
      vec2 q = ro.xy + rd.xy * tp - axisAt(zp);
      vec2 fn, tg; float u;
      faceAt(q, fn, tg, u);
      float open = 1.0 - wallAt(zp);
      float rr = mix(dot(q, fn), length(q), open);
      float d = abs(rr - uHoop.y);
      float first = step(mod(floor(uBar * 4.0 - uWave + 0.5) + float(i), 4.0), 0.5);
      float fade = exp(-zp * 0.02) * ss(8.0, 6.0, k + 1.0) * ss(0.35, 2.0, zp) * powerAt(zp)
                 * mix(ss(uLamps.y * 0.8, uLamps.y * 1.3, zp), 1.0, uLamps.w);   // in the intro as far as the lamps are on
      float w = (0.02 + 0.02 * first) * (1.0 + (0.6 + 2.2 * first) * open * (1.0 - uHoop.w)) + 0.05 * uHoop.w;
      float line = aline(d, w) * (1.0 - 0.55 * uHoop.w);
      float halo = exp(-d * (9.0 - 5.0 * uHoop.w)) * 0.12 + exp(-d * 2.2) * 0.02;
      // in the open the rings are works of their own: a second thin one, dashes, ticks
      float an = atan2s(q.y, q.x) / TAU + 0.5;
      float more = open * (1.0 - uHoop.w) * (aline(abs(rr - uHoop.y - 0.28), 0.008) * 0.7
                 + aline(abs(rr - uHoop.y + 0.2), 0.03) * step(0.4, fract(an * 48.0 + uRingRot * 0.5)) * (0.25 + 0.5 * first)
                 + aline(abs(rr - uHoop.y - 0.5), 0.05) * step(0.86, fract(an * 96.0)) * 0.5);
      col += mix(mix(uCLine, uCRib, mod(float(i) + floor(uBeatPos - uWave + 0.5), 2.0)), uCSun, 0.25 + 0.6 * first) * (line * 1.5 + halo + more) * (0.75 + 0.7 * first) * fade * uHoop.z;
    }
  }

  // --- a ring thrown out from the logo at the drop, and at every phrase after it ---
  if (uShock.y > 0.003) {
    float tp = (uLogoPos.z + 0.4 - ro.z) / max(rd.z, 1e-4);
    if (tp > 0.0 && tp < hitT) {
      gPx = tp * pxAng;
      float d = length(ro.xy + rd.xy * tp - uLogoPos.xy) - uShock.x;
      col += mix(uCSun, uCLogo, 0.4) * (aline(abs(d), 0.05) * 1.4 + exp(-abs(d) * 3.0) * 0.16 + (d < 0.0 ? exp(d * 0.9) * 0.10 : 0.0)) * uShock.y;
    }
  }

  // --- the light the logo hangs in front of (drawn before the logo, so the letters cut it) ---
  float rs = length(p - uSunScr) / (uPowSun * uLight.x);
  float pump = 1.0 + 0.2 * uBass + 0.3 * uGlow;
  col += uCSun * (exp(-rs * 45.0) * 2.0 + exp(-rs * 11.0) * 0.16 + exp(-rs * 3.0) * 0.025) * pump * uPowSun * uLight.y;
  // the drop: one flash, and the logo stands dark before it
  col += (uCSun * 0.6 + 0.4) * uFlash.x * (0.9 + 1.2 * exp(-length(p - uSunScr) * 2.0));
  alpha = max(alpha, min(1.0, uFlash.x));

  // the letters keep a quiet ground behind them: in their box, and softly round it, all that shines is held back
  vec2 lb = p - uLogoScr;
  lb = vec2(dot(uLogoInv.xy, lb), dot(uLogoInv.zw, lb));
  float ground = ss(0.42, 0.0, length(max(abs(lb) - vec2(0.98, 0.2), 0.0))) * uGround * (1.0 - min(1.0, uFlash.x * 1.5));
  col *= 1.0 - ground;
  alpha = max(alpha, ground * 0.8);

  // --- dust drifting in the light ---
  if (uFlash.z > 0.003) {
    float DZ = 1.6;                       // divides the 128-unit block: no jump at block changes
    float z0 = floor(uZOff / DZ) * DZ;
    for (int j = 1; j < 10; j++) {
      float zp = z0 + float(j) * DZ;
      float tl = (zp - uZOff - ro.z) / max(rd.z, 1e-4);
      if (tl > hitT || tl <= 0.0) continue;
      vec2 xy = ro.xy + rd.xy * tl - axisAt(tl * rd.z);
      float cs = 0.55;
      vec2 cell = floor(xy / cs);
      float layer = mod(floor(zp / DZ + 0.5) + uSegBase * SEGL / DZ, 5120.0);
      float hh = hash12(cell + layer * 17.13);
      if (hh < 0.72) continue;
      vec2 c = (cell + 0.2 + 0.6 * vec2(hash12(cell + layer + 3.1), hash12(cell + layer + 7.7))) * cs;
      float rr = length(xy - c);
      float sz = 0.004 + 0.008 * fract(hh * 13.7);
      float pxl = tl * pxAng;
      float g = ss(sz + pxl, 0.0, rr) * (sz / (sz + pxl));
      float tw = 0.5 + 0.5 * sin(hh * 60.0 + uTime * 4.0);
      col += mix(uCSun, uCRib, fract(hh * 7.3)) * g * (0.35 + 1.2 * uHigh * tw) * exp(-tl * 0.06) * uFlash.z * powerAt(tl);
    }
  }

  // --- the logo ---
  vec3 qh; float dmin;
  float tl = traceLogo(ro, rd, qh, dmin);
  if (tl < hitT) {
    vec3 nl = logoNormal(qh);
    vec3 nw = uLogoRot * nl;
    vec3 pw = ro + rd * tl;
    float face = abs(nl.z);
    float fres = pow(1.0 - clamp(dot(nw, -rd), 0.0, 1.0), 4.0);
    vec3 rr = reflect(rd, nw);
    Hit h2 = tunnel(pw, rr);
    gPx = (tl + h2.t) * pxAng;
    vec3 re = emissive(h2, h2.p.z) * exp(-h2.t * 0.04);
    // black chrome face: the tunnel's lights slide across it, with a soft vertical sheen
    float sheen = 0.5 + 0.5 * qh.y * 4.0;
    vec3 lc = vec3(0.004) + uCSun * 0.02 * sheen + re * (0.45 + 0.55 * fres);
    // a dim solid fill, so the letters read as shapes from the back of the room, not as outlines
    lc += uCLogo * face * (0.1 + 0.05 * uMid + uFlash.y * (0.8 + 0.2 * sheen));
    // the light from above, through the water
    lc += uCRay * uGlass.z * web(vec2(pw.x, pw.z + uDist) + nw.xy * 0.4, 0.0) * (0.1 + 0.25 * clamp(nw.y + 0.3 * face, 0.0, 1.0));
    // close by there is more to see: a contour inside every stroke, its spine with a pulse that runs along the word
    // on every beat, fine plating; far away they are finer than a pixel and fade
    gPx = tl * pxAng / uLogoSize;
    float inner = sdLogo(qh.xy);                          // 0 at the edge, -0.04 in the middle of a stroke
    float closeBy = ss(0.0045, 0.0015, gPx) * face;
    float cell = hash12(floor(vec2(qh.x * 26.0 + floor(qh.y * 25.0) * 0.5, qh.y * 25.0)));
    float beatRun = exp(-abs(fract(qh.x * 0.5 + 0.5 - uWave * 1.2 + 0.1) - 0.1) * 14.0) * (0.3 + 0.7 * uInt);
    lc *= 1.0 - closeBy * (0.10 + 0.16 * cell);
    lc += uCLogo * closeBy * (aline(abs(inner + 0.012), 0.0014) * 0.5 + aline(abs(inner + 0.034), 0.0022) * (0.15 + 1.2 * beatRun));
    // a light that sweeps across the face on every bar, and a lift on every beat
    float sw = (qh.x - uSweep) * 2.5;
    lc += uCLogo * face * (exp(-sw * sw) * (0.5 + 0.9 * uInt) + uGlow * 0.12);
    // the rounded bevel is a neon lip; the extruded sides are tinted metal (so a turning logo stays a solid, not a slab of light)
    float lip = ss(0.12, 0.35, face) * (1.0 - ss(0.88, 0.98, face));
    float side = 1.0 - ss(0.08, 0.2, face);
    lc += uCLogo * (lip * (1.1 + 1.4 * uGlow) + side * (0.08 + 0.12 * uGlow));
    // backlight wraps around the rim
    lc += uCSun * fres * 0.6;
    // an iridescent sheen that travels across the face
    float ir = qh.x * 1.7 + fres * 5.0 + uTime * 0.35;
    lc += mix(mix(uColA, uColB, 0.5 + 0.5 * sin(ir)), uColC, 0.5 + 0.5 * sin(ir * 0.7 + 2.0)) * face * 0.045;
    col = lc * (1.0 - 0.97 * min(1.0, uFlash.x * 4.0));
    alpha = 1.0;
  } else if (dmin < 0.03) {
    // just missed: soft neon spill and an antialiased edge
    float pxl = length(uLogoPos - ro) * pxAng / uLogoSize;
    col += uCLogo * (ss(pxl, 0.0, dmin) * 0.5 + ss(0.03, 0.0, dmin) * 0.12) * (1.0 + uGlow) * (1.0 - min(1.0, uFlash.x * 1.3));
  }

  // --- light shafts streaming from behind the logo ---
  {
    vec2 dir = uSunScr - p;
    float jit = hash12(gl_FragCoord.xy + fract(uTime) * 17.0);
    float acc = 0.0, acc0 = 0.0;
    for (int i = 0; i < 24; i++) {
      vec2 s = p + dir * ((float(i) + jit) / 24.0);
      float w = exp(-length(s - uSunScr) * 16.0);
      acc += w * (1.0 - logoMaskScr(s));
      acc0 += w;
    }
    float front = tl < hitT ? 0.2 : 1.0 - 0.8 * ground;   // the logo is nearer than the haze: little light in front of it
    col += uCSun * (acc / 24.0) * (0.22 + 0.12 * uBass + 0.1 * calm ) * front * uLight.y;
    // volumetric beams fanning out from the light through the haze, cut by the letters
    float vis = acc / max(acc0, 1e-4);
    vec2 db = p - uSunScr;
    float ab = atan2s(db.y, db.x) / TAU * 28.0;
    float i0 = floor(ab), fa = fract(ab);
    float n0 = hash12(vec2(mod(i0, 28.0), 3.0)), n1 = hash12(vec2(mod(i0 + 1.0, 28.0), 3.0));
    float beam = mix(n0, n1, fa * fa * (3.0 - 2.0 * fa));
    beam = beam * beam * beam * (0.6 + 0.4 * sin(uTime * 0.7 + i0));
    float rb = length(db);
    col += uCSun * beam * vis * vis * exp(-rb * 2.6) * ss(0.02, 0.12, rb) * (0.1 + 0.16 * uKickL + 0.06 * calm + 0.4 * uPow.z) * front * uLight.y;
    // an anamorphic streak through the light, leaking between the letters
    vec2 d = p - uSunScr;
    float streak = exp(-abs(d.y) * 140.0) * exp(-abs(d.x) * 1.8) * (1.0 - logoMaskScr(p));
    col += mix(uCSun, uCLogo, 0.5) * streak * (0.3 + 0.4 * uGlow) * uLight.y * (1.0 - 0.7 * ground);
  }

  // The bloom smears any single wild pixel over the whole frame: every NaN source above is guarded
  // where it arises, and this ceiling keeps one hot pixel from becoming a blot.
  gl_FragColor = vec4(clamp(col, 0.0, 16.0), clamp(alpha, 0.0, 1.0));
}
`;


/** Stand-in colours for a frame that comes without any (never from the director). */
const NO_COLORS: Colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.6, 0.7), c: new THREE.Color(0.1, 0.12, 0.15) };

const ZERO_AUDIO = {
  beatPos: 0, beatPhase: 0, barPhase: 0, beat: 0, kick: 0, bass: 0, mid: 0, high: 0, intensity: 0.5, dropFlash: 0,
};

/** Colour routes, one per look: weights of the palette's a, b, c for ribs, corner lines, logo, sun. */
const ROUTES: number[][] = [
  [0, 1, 0, /**/ 0, 0, 1, /**/ 0.8, 0.2, 0, /**/ 0.65, 0.35, 0],
  [0, 0, 1, /**/ 0, 1, 0, /**/ 0.8, 0, 0.2, /**/ 0.65, 0, 0.35],
  [1, 0, 0, /**/ 0, 1, 0, /**/ 0.6, 0.4, 0, /**/ 0.55, 0, 0.45],
];

function capLuma(c: THREE.Color, max: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return l > max ? c.multiplyScalar(max / l) : c;
}

function mixColor(out: THREE.Color, c: Colors, w: THREE.Vector3, maxLuma: number): void {
  out.setRGB(
    c.a.r * w.x + c.b.r * w.y + c.c.r * w.z,
    c.a.g * w.x + c.b.g * w.y + c.c.g * w.z,
    c.a.b * w.x + c.b.b * w.y + c.c.b * w.z,
  );
  capLuma(out, maxLuma);
}

/** 0..1, and 0 for NaN. */
function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
/** Smoothstep of x over 0..1 (clamped). */
function smooth01(x: number): number { const c = clamp01(x); return c * c * (3 - 2 * c); }
function mix(a: number, b: number, x: number): number { return a + (b - a) * x; }
/** x, or `or` where x is no number. */
function num(x: number | null | undefined, or: number): number { return typeof x === 'number' && isFinite(x) ? x : or; }

/** How far ahead of a steady pace the shove of a beat has us, `fb` through the beat. */
function shoveAt(fb: number): number { return 1 - Math.pow(1 - fb, 3) - fb; }
/**
 * How far a count of the scene's own is from its place in the music: `due`, and that comes again every `period`.
 * What must land on a beat or a bar is held to it: at once where nothing of it was on screen, else within the change.
 */
function astray(at: number, due: number, period: number): number { return at - due - period * Math.round((at - due) / period); }
/** Of a glide `x` of the way through (smooth01), how much of what it began with is still to come, as a share of its length. */
function restOf(x: number): number { return 0.5 - x + x * x * x - x * x * x * x / 2; }

/** A step from cur to target; at once at an endless rate. */
function toward(cur: number, target: number, rate: number, dt: number): number {
  return rate === Infinity ? target : cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

// ---- The story, chapter by chapter ----------------------------------------------------------------------------------

/** Everything a chapter sets. Each is a plain number, so a change of chapter is one glide of all of them. */
export interface Look {
  /** Segments of the way flown on a beat, and how much of it comes as a shove from the beat (0..1). */
  pace: number; shove: number;
  /** The logo: how far ahead, its half-width, how solid its face is lit. */
  dist: number; size: number; face: number;
  /** The walls: 0 they stand, 1 there are none. In between their end is in sight. */
  open: number;
  glass: number; crack: number; windows: number;
  /** The tunnel's lamps: their level, and how many banks are on (0 none, 1 all of them, from the far end to us). */
  lamps: number; banks: number;
  /** The world outside: the sea's light, the open light, the water torn into streaks, the last low light. */
  sea: number; air: number; rush: number; dusk: number;
  /** How deep we are in it: 0 just under the surface, 1 over the seabed. */
  depth: number;
  /** Motes, how long the streaks are they become, and how far from our way they begin. */
  motes: number; streak: number; moteIn: number;
  /** The wake the logo leaves, and the schools of fish. */
  wake: number; fish: number;
  /** The rings of light that pass on the beat: brightness, softness, radius. */
  ring: number; soft: number; ringR: number;
  /** The light behind the logo: size and strength; the mouth of the tunnel ahead; the portal's ring; the dust. */
  sunSize: number; sun: number; mouth: number; portal: number; dust: number;
  /** The camera: field of view, how the way bends, sway, shake; how far to the right and up it looks past the logo. */
  fov: number; bend: number; sway: number; shake: number; lookX: number; lookY: number;
  /** The whales: the pod that overtakes us in the sea, the ones that fly with us, how far those have left us behind, and
   *  the great shapes that cross far ahead, seen from the side. */
  pod: number; escort: number; ahead: number; cross: number;
  /** How bright the living things are against the water (1 as they are), and how many more of them have come. */
  alive: number; more: number;
  /** The logo rolls on the bar (1), turns slowly on the clock (1). */
  roll: number; turn: number;
  /** How quiet it is behind the letters. */
  ground: number;
  bloom: number; split: number;
}

const GROOVE: Look = {
  pace: 2, shove: 0.75, dist: 7.6, size: LOGO_W, face: 0.45, open: 0, glass: 0, crack: 0, windows: 1, lamps: 1, banks: 1,
  sea: 0.7, air: 0, rush: 0, dusk: 0, depth: 0, motes: 0.6, streak: 0.02, moteIn: 3.4, wake: 0.55, fish: 0.6, ring: 1, soft: 0, ringR: 2.62,
  sunSize: 1, sun: 1, mouth: 0, portal: 1, dust: 1, fov: 0.72, bend: 1, sway: 1, shake: 0, lookX: 0, lookY: 0,
  pod: 0, escort: 0, ahead: 0, cross: 1, alive: 1, more: 0, roll: 0, turn: 0, ground: 0.6, bloom: 0.85, split: 0.7,
};
/** The groove at its end: the steel has given way to windows, and we are a little nearer. */
const GROOVE_END = 1.3;
function look(over: Partial<Look>, base: Look = GROOVE): Look { return Object.assign({}, base, over); }

const INTRO = look({ pace: 0, shove: 0, dist: 15, face: 0.15, windows: 0, banks: 0, sea: 0, motes: 0, wake: 0, fish: 0, ring: 0.75, sunSize: 0.45, sun: 0.55,
  portal: 0.5, dust: 0.6, fov: 0.66, bend: 0, sway: 0.35, cross: 0, split: 0.3 });
const BREAKDOWN = look({ pace: 0.45, shove: 0.1, dist: 8.2, face: 0.3, glass: 1, windows: 0, lamps: 0.3, sea: 1, motes: 1, wake: 0.3, fish: 1, ring: 0.12, soft: 1,
  sunSize: 0.8, sun: 0.45, portal: 0.12, dust: 0.5, fov: 0.78, bend: 0.8, sway: 0.7, turn: 0.5, pod: 1, bloom: 0.8, split: 0.25 });
const BUILD = look({ pace: 1, shove: 0.5, dist: 8.4, face: 0.35, ground: 0.75, glass: 1, windows: 0, lamps: 0.6, sea: 1, motes: 1, streak: 0.05, wake: 0.6, ring: 0.7, soft: 0.2,
  sunSize: 0.9, sun: 0.6, portal: 0.3, fov: 0.76, bend: 0.6, pod: 0.8 });
const BUILD_END = look({ pace: 8, shove: 0.35, dist: 2.95, size: 2.2, face: 0.7, ground: 0.85, open: 0.13, glass: 1, crack: 1, windows: 0, lamps: 1.25, sea: 0.7, rush: 1, motes: 1,
  streak: 1, wake: 1, fish: 0, ring: 1.25, sunSize: 1.6, sun: 1.25, mouth: 0.8, portal: 0.7, fov: 1.0, bend: 0, sway: 0.3, shake: 1, pod: 0, cross: 0 });
const PEAK = look({ pace: 3, shove: 0.7, dist: 3.5, size: 3.2, face: 0.62, open: 1, glass: 1, windows: 0, sea: 0, air: 1, motes: 1, streak: 0.6, moteIn: 4.6, wake: 1, fish: 0,
  ring: 1.15, ringR: 5.2, sunSize: 1.5, sun: 1.05, portal: 0, dust: 0, fov: 0.8, bend: 0.5, sway: 1, escort: 1, cross: 0, alive: 1.9, roll: 1, ground: 0.45, bloom: 0.66, split: 0.6 });
const DROP = look({ pace: 6, dist: 3.1, streak: 1, bend: 0, sway: 0.3, roll: 0, sun: 1.3, ring: 1.3, escort: 0, split: 0.3 }, PEAK);
const OUTRO = look({ pace: 0.6, shove: 0.2, dist: 5.6, size: 2.3, face: 0.5, sea: 0.3, air: 0.08, dusk: 0.08, motes: 1, streak: 0.04, wake: 0, ring: 0.7, soft: 1, ringR: 4.2,
  sunSize: 1.1, sun: 0.7, fov: 0.72, bend: 0.3, sway: 0.5, escort: 1, ahead: 1, cross: 1, alive: 0.8, roll: 0, turn: 1, bloom: 0.75, split: 0.2 }, PEAK);

/** Where the eye goes in the breakdown, phrase after phrase: right and up, in radians past the logo. */
const VIEWS = [[0.08, 0.06], [-0.2, -0.02], [0.16, 0.05], [0.2, -0.05], [-0.12, 0.06], [-0.18, -0.03]];

const KEYS = Object.keys(GROOVE) as Array<keyof Look>;

/** Between two looks, all of it. */
function blend(a: Look, b: Look, x: number): Look {
  const out = {} as Look;
  for (const k of KEYS) out[k] = mix(a[k], b[k], x);
  return out;
}

/** The look of this moment of the story. `inBar`: beats since the bar's first (the music's clock). A pure function. */
export function lookOf(s: Readonly<Story>, inBar: number): Look {
  const p = clamp01(s.p), inn = Math.max(0, num(s.beatsIn, 0));
  switch (s.chapter) {
    case 'intro': {
      // One bank of lamps a beat, or as many as fit: every step comes on the beat, the last at nine tenths of the way
      const fb = inBar - Math.floor(inBar);
      const at = function (beats: number): number { return clamp01((inn > 0 ? p * Math.max(0, beats) / inn : p) / 0.9); };
      const on = mix(at(inn - fb - 1), at(inn - fb), smooth01(fb * 3));
      return look({ banks: on, dist: 15 - 2 * p, sun: 0.55 + 0.35 * p }, INTRO);
    }
    case 'breakdown': {
      // A way down and up again: from just under the surface we sink until the seabed rises under us, dark, where all
      // that lives glows; and near the end a light opens ahead. The eye wanders, a phrase to a place.
      const l = look({}, BREAKDOWN);
      const down = smooth01((p - 0.1) / 0.42), light = smooth01((p - 0.76) / 0.24), deep = down * (1 - 0.55 * light);
      const at = inn / 32, i = Math.floor(at), go = smooth01((at - i) * 4);
      const a = VIEWS[(i + VIEWS.length - 1) % VIEWS.length], b = VIEWS[i % VIEWS.length];
      l.lookX = mix(i ? a[0] : 0, b[0], go) * (1 - 0.7 * light);
      l.lookY = mix(i ? a[1] : 0, b[1], go) + mix(mix(0.13, -0.17, down), 0.05, light);
      l.depth = deep;
      l.sea = mix(1, 0.8, deep); l.alive = mix(0.9, 1.7, deep); l.lamps = mix(0.32, 0.12, deep);
      l.sun = mix(mix(0.45, 0.33, down), 0.95, light); l.sunSize = mix(0.8, 1.35, light);
      return l;
    }
    case 'build': {
      // The rise follows its progress, the logo comes nearer with every bar (on the bar's first beat)
      const bar = function (beats: number): number { return clamp01(inn > 0 ? p * Math.max(0, beats) / inn : p); };
      const near = mix(bar(inn - inBar - 4), bar(inn - inBar), smooth01(inBar / 1.5));
      const l = blend(BUILD, BUILD_END, p * p * (1.6 - 0.6 * p));
      l.dist = mix(BUILD.dist, BUILD_END.dist, near);
      l.crack = clamp01((p - 0.45) / 0.55);
      l.open = BUILD_END.open * smooth01((p - 0.4) / 0.6);
      l.shake = p * p * p;
      // With the drop's beat known: the last beat before it holds its breath
      const left = s.toDrop;
      if (left !== null && left !== undefined && left < 1.25) {
        const hush = smooth01((1.25 - left) / 0.5);
        l.lamps *= 1 - 0.8 * hush; l.ring *= 1 - 0.9 * hush; l.sea *= 1 - 0.7 * hush; l.rush *= 1 - 0.5 * hush;
      }
      return l;
    }
    case 'drop': {
      const l = blend(DROP, PEAK, smooth01((inn - 3) / 12));
      // the logo slams in, overshoots and holds
      l.dist -= 0.2 * Math.exp(-inn * 1.6) * Math.cos(inn * 2.4);
      l.escort = smooth01((inn - 12) / 4);           // (its four bars are the logo's and the light's alone)
      l.air = 0.12 + 0.88 * smooth01((inn - 0.5) / 7);
      return l;
    }
    case 'peak': {
      // It grows: every 64 beats another step, up to the third
      const l = look({}, PEAK), g = smooth01((inn - 60) / 8) + smooth01((inn - 124) / 8);
      l.more = g; l.streak += 0.15 * g; l.air += 0.12 * g; l.ringR += 0.25 * g; l.ring += 0.1 * g;
      return l;
    }
    case 'outro': {
      // As long as it is held it winds down: the logo draws off a little, the light goes lower
      const l = look({}, OUTRO), low = smooth01(p);
      l.dist += 1.5 * low; l.sea *= 1 - 0.35 * low; l.air *= 1 - 0.6 * low;
      return l;
    }
    default: {
      // Long as it may be, it goes somewhere: pane by pane the steel opens to the deep, and we come a little nearer
      const l = look({}, GROOVE);
      l.dist -= GROOVE_END * smooth01(p); l.windows = 0.25 + 0.75 * smooth01(p);
      return l;
    }
  }
}

/** How many beats a chapter takes to come over what was on screen. */
const GLIDE: { [k in Chapter]: number } = { intro: 6, groove: 6, breakdown: 10, build: 4, drop: 0.25, peak: 4, outro: 12 };

/**
 * One whale's way in the sea: it crosses our way through (x, y, z), heading `head` degrees off straight ahead (seen from
 * the side or three quarters, never end-on: endOn), once in every ROUND beats from beat `start`, `take` beats long.
 */
interface Lane { x: number; y: number; z: number; head: number; size: number; start: number; from: number }
const ROUND = 112, TAKE = 48, REACH = 74;   // beats, beats, units
/** The pod of the deep. `from`: the drop count from which it swims with them. */
const POD: Lane[] = [
  { x: 1, y: 8.6, z: 13, head: 74, size: 17, start: -14, from: 0 },      // the great one, right over the glass
  { x: -5, y: 6.4, z: 11.5, head: 74, size: 5.6, start: -12, from: 0 },  // her calf below her
  { x: 0, y: -7.4, z: 17, head: -80, size: 14, start: 10, from: 0 },
  { x: 3, y: 3.6, z: 23, head: 112, size: 16, start: 34, from: 0 },    // comes toward us, and behind the logo
  { x: -2, y: 8.8, z: 14, head: -104, size: 17, start: 60, from: 0 },
  { x: 2, y: -8.4, z: 15, head: 100, size: 13, start: 6, from: 1 },
  { x: -3, y: 8, z: 21, head: -72, size: 15, start: 46, from: 1 },
];
/**
 * After the drop they leap: over the logo (height above 0) or under it, from side to side (dir), far enough behind it
 * to stay out of its letters. A leap takes 16 beats, its top on a bar line; every one comes again after 48.
 */
interface Leap { dir: number; z: number; height: number; size: number; start: number; from: number }
const LEAP = 16, LEAPS = 48;
const ESCORT: Leap[] = [
  { dir: 1, z: 17, height: 9.6, size: 15, start: 0, from: 0 },
  { dir: -1, z: 21, height: -11.5, size: 17, start: 16, from: 0 },
  { dir: -1, z: 24, height: 13.5, size: 19, start: 32, from: 0 },
  { dir: 1, z: 15, height: 8.2, size: 6, start: 4, from: 0 },
  { dir: 1, z: 19, height: -10.5, size: 14, start: 8, from: 2 },
  { dir: -1, z: 18, height: 10.2, size: 15, start: 24, from: 0 },
  { dir: 1, z: 27, height: 15, size: 20, start: 40, from: 2 },
];
/** The ones that cross far ahead, side-on: which way, height, how far off, how big, what share of a crossing they start with. */
const CROSS = [
  { dir: 1, y: 8.4, z: 31, size: 19, at: 0.3 },
  { dir: -1, y: -8, z: 25, size: 13, at: 0.72 },
  { dir: 1, y: -14, z: 46, size: 22, at: 0.05 },
];
const CROSS_HALF = 46;    // half the width of their way

/**
 * How much of a whale may be seen, by how its body lies to our view (c: the cosine between the two): end-on it is a round
 * thing with a tail and no whale, so it is gone before that.
 */
export function endOn(c: number): number { return 1 - smooth01((Math.abs(c) - 0.7) / 0.13); }

/** A sum of octaves of smooth noise on an N x N square that repeats, about -1..1; `from` cells a side at first, `to` at last. */
function octaves(N: number, from: number, to: number, rnd: () => number): Float32Array {
  const f = new Float32Array(N * N);
  for (let P = from, amp = 0.5; P <= to; P *= 2, amp *= 0.5) {
    const g = new Float32Array(P * P);
    for (let i = 0; i < g.length; i++) g[i] = rnd() - 0.5;
    const k = P / N;
    for (let y = 0; y < N; y++) {
      const gy = y * k, y0 = Math.floor(gy), v = smooth01(gy - y0), r0 = (y0 % P) * P, r1 = ((y0 + 1) % P) * P;
      for (let x = 0; x < N; x++) {
        const gx = x * k, x0 = Math.floor(gx), u = smooth01(gx - x0), c0 = x0 % P, c1 = (x0 + 1) % P;
        f[y * N + x] += amp * mix(mix(g[r0 + c0], g[r0 + c1], u), mix(g[r1 + c0], g[r1 + c1], u), v);
      }
    }
  }
  return f;
}
function repeating(tex: THREE.DataTexture): THREE.DataTexture {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
/** The scene's two textures, made once, by arithmetic only: soft noise (r and g, two fields), and the seabed's hills. */
let made: { noise: THREE.DataTexture; hills: THREE.DataTexture } | null = null;
function textures(): { noise: THREE.DataTexture; hills: THREE.DataTexture } {
  if (made) return made;
  let seed = 20261;
  const rnd = function (): number { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const N = 256, a = octaves(N, 8, 128, rnd), b = octaves(N, 8, 128, rnd), data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = Math.round(255 * clamp01(0.5 + a[i] * 1.25));
    data[i * 4 + 1] = Math.round(255 * clamp01(0.5 + b[i] * 1.25));
    data[i * 4 + 3] = 255;
  }
  const noise = repeating(new THREE.DataTexture(data, N, N, THREE.RGBAFormat));
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  // (half floats: in steps of 1/255 the lines of height would run in stairs)
  const M = 128, h = octaves(M, 8, 16, rnd), half = new Uint16Array(M * M);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(clamp01(0.5 + h[i] * 1.2));
  const hills = repeating(new THREE.DataTexture(half, M, M, THREE.RedFormat, THREE.HalfFloatType));
  hills.minFilter = THREE.LinearFilter;
  made = { noise, hills };
  return made;
}

/** A whale, one unit long: nose at z 0.5, tail at -0.5, back up. aPart: see WHALE_VERT. */
export function whaleGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], part: number[] = [], idx: number[] = [];
  // the body: along it, half its width, how far its back and its belly stand from the middle line
  const S = [0, 0.02, 0.06, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.97, 1.0];
  const W = [0.010, 0.036, 0.056, 0.072, 0.086, 0.096, 0.097, 0.088, 0.071, 0.051, 0.032, 0.017, 0.012, 0.004];
  const T = [0.004, 0.013, 0.020, 0.030, 0.046, 0.068, 0.076, 0.074, 0.065, 0.05, 0.036, 0.025, 0.017, 0.003];
  const B = [0.007, 0.036, 0.066, 0.094, 0.112, 0.117, 0.104, 0.086, 0.064, 0.045, 0.032, 0.024, 0.017, 0.003];
  const at = function (c: number[], s: number): number {
    let i = 0;
    while (i < S.length - 2 && s > S[i + 1]) i++;
    const x = clamp01((s - S[i]) / (S[i + 1] - S[i]));
    // a smooth curve through the stations
    const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(c.length - 1, i + 2)];
    const h0 = S[Math.max(0, i - 1)], h1 = S[i], h2 = S[i + 1], h3 = S[Math.min(S.length - 1, i + 2)];
    const m1 = (p2 - p0) / (h2 - h0) * (h2 - h1), m2 = (p3 - p1) / (h3 - h1) * (h2 - h1);
    const x2 = x * x, x3 = x2 * x;
    return (2 * x3 - 3 * x2 + 1) * p1 + (x3 - 2 * x2 + x) * m1 + (3 * x2 - 2 * x3) * p2 + (x3 - x2) * m2;
  };
  const M = 72, N = 36;
  for (let i = 0; i <= M; i++) {
    const s = Math.pow(i / M, 1.15);
    for (let j = 0; j <= N; j++) {
      const v = j / N, a = v * Math.PI * 2;               // 0 the back, a quarter the right side, a half the belly
      const c = Math.cos(a), sn = Math.sin(a);
      pos.push(sn * at(W, s), c > 0 ? c * at(T, s) : c * at(B, s), 0.5 - s);
      part.push(s, v, 0, 0);
      if (i < M && j < N) { const q = i * (N + 1) + j; idx.push(q, q + N + 1, q + 1, q + 1, q + N + 1, q + N + 2); }
    }
  }
  /** A fin: `U` steps out along it, `V` across; `f` gives the point, its place along the body, and its thickness at (u, v). */
  const fin = function (what: number, U: number, V: number, f: (u: number, v: number) => number[]): void {
    for (const side of [1, -1]) { // its two faces, a hair apart
      const base = pos.length / 3;
      for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
        const u = i / U, v = j / V, p = f(u, v);
        const th = p[4] * Math.sin(Math.PI * v) * (1 - u) * side;
        pos.push(p[0] + (what === 3 ? th : 0), p[1] + (what === 3 ? 0 : th), p[2]);
        part.push(p[3], v, u, what);
        if (i < U && j < V) { const q = base + i * (V + 1) + j; idx.push(q, q + V + 1, q + 1, q + 1, q + V + 1, q + V + 2); }
      }
    }
  };
  for (const side of [1, -1]) {
    fin(1, 18, 8, function (u, v) {                           // the long fins, knobbed along their front edge
      const len = 0.31, chord = 0.082 * (1 - 0.5 * u) * Math.sqrt(Math.max(0, 1 - Math.pow(u, 6))) + 0.002;
      const knob = 0.006 * Math.sin(u * 34) * (1 - v) * (u > 0.1 ? 1 : 0);
      return [side * (0.075 + u * len * 0.82), -0.045 - u * len * 0.24 - 0.03 * u * u, 0.24 - u * len * 0.52 - 0.09 * u * u + (0.5 - v) * chord + knob, 0.27, 0.011];
    });
    fin(2, 14, 8, function (u, v) {                           // the flukes
      const chord = 0.095 * Math.pow(1 - u, 0.75) + 0.004;
      const lead = -0.455 - 0.085 * u - 0.05 * u * u;           // swept back
      const z = lead - v * chord - 0.012 * Math.sin(Math.PI * Math.min(1, u * 2.2)) * v;
      return [side * u * 0.185, 0.012 * u * u, z, 0.5 - z, 0.007];
    });
  }
  fin(3, 6, 6, function (u, v) {                               // the small one on the back
    const s = 0.655 + 0.05 * u + v * 0.07 * (1 - u);
    return [0, 0.052 + 0.028 * u, 0.5 - s, s, 0.004];
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** `count` copies of a small shape, each with four numbers of its own. */
function swarm(shape: number[], index: number[], count: number, seed: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(shape, 3));
  g.setIndex(index);
  const s = new Float32Array(count * 4);
  let r = seed;
  for (let i = 0; i < s.length; i++) { r = (r * 16807) % 2147483647; s[i] = r / 2147483647; }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = count;
  return g;
}

/** The wake: where the logo's two ends have been, told to a strip of triangles for each. */
class Wake {
  readonly geometry = new THREE.BufferGeometry();
  private pos: THREE.BufferAttribute;
  private age: THREE.BufferAttribute;
  // each step: the sheet's two edges at both ends (12 numbers, off the way's axis), and how long ago in units flown
  private past: Array<{ p: number[]; back: number }> = [];
  private since = 0;
  private v = new THREE.Vector3();

  constructor() {
    const n = 2 * WAKE * 2;
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.age = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const idx: number[] = [];
    for (let e = 0; e < 2; e++) for (let i = 0; i < WAKE - 1; i++) {
      const a = (e * WAKE + i) * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('aWake', this.age);
    this.geometry.setIndex(idx);
  }

  clear(): void { this.past.length = 0; this.since = 0; }

  /** `flown`: how far we came in this frame. */
  update(turn: THREE.Matrix4, at: THREE.Vector3, size: number, bend: THREE.Vector2, flown: number): void {
    const now: number[] = [];
    for (const end of [-1, 1]) for (const edge of [-0.2, 0.2]) {
      const v = this.v.set(end * 1.01, edge, 0).applyMatrix4(turn).multiplyScalar(size);
      now.push(at.x + v.x - bend.x * at.z * at.z, at.y + v.y - bend.y * at.z * at.z, at.z + v.z);
    }
    for (const q of this.past) q.back += flown;
    this.since += flown;
    // a step for every bit of the way from the logo to us: the oldest is behind us
    if (!this.past.length || this.since > at.z / (WAKE - 4)) { this.past.unshift({ p: now, back: 0 }); this.since = 0; if (this.past.length > WAKE - 1) this.past.length = WAKE - 1; }
    const n = this.past.length;
    for (let e = 0; e < 2; e++) for (let i = 0; i < WAKE; i++) {
      const q = i === 0 ? null : this.past[Math.min(i, n) - 1];
      const p = q ? q.p : now, back = q ? q.back : 0;
      for (let k = 0; k < 2; k++) {
        const o = (e * 2 + k) * 3, j = (e * WAKE + i) * 2 + k, z = p[o + 2] - back;
        this.pos.setXYZ(j, p[o] + bend.x * z * z, p[o + 1] + bend.y * z * z, z);
        this.age.setXYZ(j, k * 2 - 1, clamp01(back / Math.max(1, at.z)), e * 2 - 1);
      }
    }
    this.pos.needsUpdate = this.age.needsUpdate = true;
  }
}

interface Whale { mesh: THREE.Mesh; pose: THREE.Matrix4; glow: THREE.Vector4; swim: { value: number }; turn: { value: number } }

export class LogoTunnel implements Scene {
  name = 'Logo Tunnel';
  kind: Kind = 'peak';
  bloom = 0.85;
  split = 0.7;
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** It tells its own story, and draws the drop's whole bang itself. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance (transitions-interface.md), the power: leaving, the lights go out from the camera down
   * to the far end, the logo left hanging in its light; coming in, the logo flies in out of its light and what lamps
   * its chapter has come on from the far end toward the camera (on a drop in one beat, the camera hurled forward).
   * Between two tracks the page plays the long ones, declared for `break`.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
  };
  private mat: THREE.ShaderMaterial;
  private u = {
    uCamPos: { value: new THREE.Vector3() },
    uCamRot: { value: new THREE.Matrix3() },
    uTanHalf: { value: 0.68 },
    uDist: { value: 0 },
    uNoise: { value: textures().noise as THREE.Texture },
    uHills: { value: textures().hills as THREE.Texture },
    uZOff: { value: 0 },
    uSegBase: { value: 0 },
    uN: { value: 8 },
    uRot0: { value: -Math.PI / 2 },
    uLogoPos: { value: new THREE.Vector3(0, 0, GROOVE.dist) },
    uLogoRot: { value: new THREE.Matrix3() },
    uLogoSize: { value: LOGO_W },
    uLogoScr: { value: new THREE.Vector2() },
    uLogoInv: { value: new THREE.Vector4(1, 0, 0, 1) },
    uSunScr: { value: new THREE.Vector2() },
    uCRib: { value: new THREE.Color() },
    uCLine: { value: new THREE.Color() },
    uCLogo: { value: new THREE.Color() },
    uCSun: { value: new THREE.Color() },
    uCHaze: { value: new THREE.Color() },
    uCSea: { value: new THREE.Color() },
    uCRay: { value: new THREE.Color() },
    uWave: { value: 0 },
    uKickL: { value: 0 },
    uSweep: { value: -3 },
    uGlow: { value: 0 },
    uRingRot: { value: 0 },
    uBeatPos: { value: 0 },
    uTrail: { value: 0 },
    uPow: { value: new THREE.Vector4(0, 0, 0, 1) },
    uPowFront: { value: new THREE.Vector2(FRONT_NEAR, 0.5 + 0.25 * FRONT_NEAR) },
    uPowSun: { value: 1 },
    uBend: { value: new THREE.Vector2() },
    uWalls: { value: new THREE.Vector2(-NOWHERE, NOWHERE) },
    uGlass: { value: new THREE.Vector4() },
    uLamps: { value: new THREE.Vector4(1, 2.4, 0.7, 1) },
    uHoop: { value: new THREE.Vector4(HOOP, 2.6, 1, 0) },
    uLight: { value: new THREE.Vector4(1, 1, 0, 1) },
    uFlash: { value: new THREE.Vector3() },
    uGround: { value: 0 },
    uSea: { value: 0 },
    uAir: { value: 0 },
    uRush: { value: 0 },
    uDusk: { value: 0 },
    uDepth: { value: 0 },
    uShock: { value: new THREE.Vector2() },
    uWindows: { value: 0 },
    uMotes: { value: 0 },
    uStreak: { value: 0 },
    uMoteIn: { value: 3.4 },
    uBurst: { value: new THREE.Vector2() },
    uWake: { value: 0 },
    uSchoolA: { value: new THREE.Vector4(9, 3, 30, 0) },
    uSchoolB: { value: new THREE.Vector4(-9, -3, 30, 0) },
  };
  private whales: Whale[] = [];
  private wake: Wake;
  // the look on screen: on its way from the one that was there when the chapter changed to the story's own
  private look: Look = Object.assign({}, GROOVE);
  private before: Look = Object.assign({}, GROOVE);
  private age = 1;          // 0..1 of that way
  private beats = 1;        // and how many beats it takes
  private settle = 0;       // beats left until what the scene counts itself must stand in its place in the music again
  private chapter: Chapter | null = null;
  private heard = 0;        // the story's beatsIn on the last frame
  private inn = 0;          // how far into the chapter the show is, and its p: a loop of the DJ's does not take them back
  private p = 0;
  private loops = false;    // he has looped in this chapter
  private held = false;     // and plays that loop now
  private sinceDrop = 1e3;  // beats since the last drop came: its bang plays once, and to its end whatever comes next
  private fresh = true;     // the next frame is the first of a visit
  private lastT = 0;
  private lastBar = 0;
  private figure = 0;       // what the logo does: 0 nothing, 1 a roll over, 2 a bank, 3 a turn about
  private figureAt = 0;     // and the beats since it began that
  private side = 1;
  // the walls: which end of them is in sight while they are neither all there nor all gone
  private ending = true;
  // the way
  private dist = 0;         // segments flown (a double), and where this visit began
  private start = 0;
  private lastBeat = NaN;
  private lastPush = 0;
  private swimBy = 0;       // beats since the pod came
  private stroke = 0;       // the whales' tail beats
  private fishBy = 0;       // how far we have drifted past the schools
  private crossed = 0;      // crossings made by the ones far ahead
  private company = 0;      // the drops so far, as the whales count them: gliding
  private leaping = 0;      // beats since the leaping began
  private behind = 0;       // how far the pod has fallen behind us
  // smoothed state
  private roll = 0;
  private rollDir = 1;
  private low = 0;
  private spin = 0;
  private orbit = 0;
  private route = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.8, 0.2, 0), new THREE.Vector3(0.65, 0.35, 0)];
  private routeT = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private m4 = new THREE.Matrix4();
  private m4b = new THREE.Matrix4();
  private m4c = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private sx = new THREE.Vector2();
  private sy = new THREE.Vector2();
  private lastVariant = -1;
  private spin360 = 1; // 0..1 progress of the logo's turn at a phrase change (1 = at rest)

  constructor() {
    const uniforms = Object.assign({}, this.u, U);
    const quad = new THREE.PlaneGeometry(2, 2);
    const add = (geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, order: number): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.renderOrder = order;
      this.scene.add(m);
      return m;
    };
    const HEAD = GLSL_COMMON + WORLD;
    // The world outside
    add(quad, new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERT, fragmentShader: HEAD + OUTSIDE_FRAG, depthTest: false, depthWrite: false }), 0);
    // The whales: solid, so near ones hide far ones; each has a pose and a glow of its own
    const body = whaleGeometry();
    for (let i = 0; i < POD.length + ESCORT.length + CROSS.length; i++) {
      const pose = new THREE.Matrix4(), glow = new THREE.Vector4(0, 0, i, 0), swim = { value: 0 }, turn = { value: 0 };
      const mesh = add(body, new THREE.ShaderMaterial({
        uniforms: Object.assign({ uPose: { value: pose }, uLife: { value: glow }, uSwim: swim, uTurn: turn }, uniforms),
        vertexShader: HEAD + WHALE_VERT, fragmentShader: HEAD + WHALE_FRAG, side: THREE.DoubleSide, transparent: true,
      }), 1);
      this.whales.push({ mesh, pose, glow, swim, turn });
    }
    const additive = { transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false };
    add(swarm([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 1, 2, 0, 2, 3], MOTES, 777),
      new THREE.ShaderMaterial(Object.assign({ uniforms, vertexShader: HEAD + MOTE_VERT, fragmentShader: MOTE_FRAG }, additive)), 2);
    add(swarm([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 1, 2, 0, 2, 3], FISH, 9091),
      new THREE.ShaderMaterial(Object.assign({ uniforms, vertexShader: HEAD + FISH_VERT, fragmentShader: MOTE_FRAG }, additive)), 2);
    // The tunnel, the logo and its light, over all of it: where it is glass, or gone, the world outside shows through
    this.mat = new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERT, fragmentShader: HEAD + FRAG, depthTest: false, depthWrite: false,
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    add(quad, this.mat, 3);
    // The wake comes from the logo toward us, inside the tunnel
    this.wake = new Wake();
    add(this.wake.geometry, new THREE.ShaderMaterial(Object.assign({ uniforms, vertexShader: HEAD + WAKE_VERT, fragmentShader: HEAD + WAKE_FRAG, side: THREE.DoubleSide }, additive)), 4);
    // The glass that bursts at the drop flies in front of everything
    add(swarm([-0.6, -0.5, 0, 0.6, -0.5, 0, 0, 0.9, 0], [0, 1, 2], SHARDS, 4711),
      new THREE.ShaderMaterial(Object.assign({ uniforms, vertexShader: HEAD + SHARD_VERT, fragmentShader: HEAD + SHARD_FRAG, side: THREE.DoubleSide }, additive)), 5);
  }

  enter(): void {
    this.rollDir = Math.random() < 0.5 ? -1 : 1;
    this.roll = 0;
    this.lastVariant = -1;
    this.spin360 = 1;
    this.fresh = true;
    this.start = Math.floor(Math.random() * 40) * GATE;
    // each visit picks its shaft: mostly the octagon, sometimes a hexagon or a decagon (floor face flat in all)
    this.u.uN.value = SIDES[Math.floor(Math.random() * SIDES.length)];
  }

  resize(_w: number, _h: number): void { /* uRes is shared */ }

  /** The look of this frame: the story's, or on its way there from what was on screen when the chapter changed. */
  private tell(s: Readonly<Story>, inBar: number, dBeat: number, count: number): Look {
    const now = this.look, inn = Math.max(0, num(s.beatsIn, 0)), p = clamp01(s.p);
    const other = s.chapter !== this.chapter;
    const gap = inn - this.heard - dBeat;
    this.heard = inn;
    // A loop (the last beats again and again) holds the show where it is: nothing runs back because the music did.
    // Another chapter, or a jump of more than four bars, is a new place in the story.
    const looped = !other && !this.fresh && inn < this.inn && this.inn - inn <= 16;
    if (other || this.fresh || gap < -16 || gap > 0.75) this.loops = false;
    if (looped) this.loops = true;
    else { this.inn = inn; this.p = p; }
    if (this.held && !looped) this.settle = Math.max(this.settle, 6);   // let go: the gates come back to the bar as gently as in a change
    this.held = looped;
    if (this.fresh) this.age = 1;
    else if (other || Math.abs(gap) > 0.75 && !looped) {
      Object.assign(this.before, now);
      this.age = 0;
      // walked into at its start it comes over in its own time; cued into the middle of it, it is there in two beats
      const cued = inn > 1.5;
      this.beats = Math.min(GLIDE[s.chapter] || 4, cued ? 2 : 99);
      this.settle = Math.max(this.beats, 2);
    }
    // The whales are where this beat of the story has them, however we came to it (unless they are on screen already): the
    // pod counts from the breakdown's first beat, the leaps from the drop's, on its bar lines
    if (this.fresh || other || this.age === 0) {
      if (this.fresh || now.pod <= 0.01) this.swimBy = (s.chapter === 'breakdown' ? inn : 0) - dBeat;
      if (this.fresh || now.escort <= 0.01) {
        const since = s.chapter === 'drop' ? inn : s.chapter === 'peak' ? inn + 16 : 0;
        this.leaping = since - astray(since, count, 4) - dBeat;
      }
    }
    if (this.fresh) this.sinceDrop = 1e3;
    this.sinceDrop = s.chapter === 'drop' && (other || this.fresh) ? inn : Math.min(1e3, this.sinceDrop + dBeat);
    this.chapter = s.chapter;
    this.age = Math.min(1, this.age + dBeat / this.beats);
    // (while he loops nobody knows when the drop comes: no held breath before it, or the lights would blink with the loop)
    const target = lookOf(this.loops ? Object.assign({}, s, { beatsIn: this.inn, p: this.p, toDrop: null }) : s, inBar);
    const x = smooth01(this.age), near = now.dist;
    for (const k of KEYS) now[k] = x < 1 ? mix(this.before[k], target[k], x) : target[k];
    if (s.chapter === 'build' && !this.fresh && (looped || x === 1)) now.dist = Math.min(now.dist, near); // in a loop his bars go on: the logo does not fall back
    return now;
  }

  update(f: Frame): void {
    const a = f.audio || ZERO_AUDIO;
    const s = f.story || STORY_AT_REST;
    const dt = Math.min(Math.max(f.dt || 0, 0), 0.1);
    const t = f.t || 0;
    const int = Math.min(Math.max(a.intensity || 0, 0), 1.2);
    const u = this.u;

    // --- the music's clock ---
    // Everything that keeps time with the beat reads the MUSIC's beat clock (the audio's beatPos and beatPhase), never
    // the scene's own count (f.beats starts wherever the scene came on, mid-beat).
    // What has a place in a bar or a phrase counts on beatIndex, which a drop sets to its downbeat; beatPos runs on.
    const fb = a.beatPhase || 0;
    const bp = clamp01(a.barPhase || 0);
    const inBar = bp * 4;
    const bpm = Math.max(60, Math.min(200, (a as { bpm?: number }).bpm || 120));
    const clock = num((a as { beatPos?: number }).beatPos, 0);
    const count = num((a as { beatIndex?: number }).beatIndex, Math.floor(clock)) + fb;
    // Another visit (its clock ran back: it counts from 0 on each): as if it had never been shown
    if (t < this.lastT - 1e-3) this.fresh = true;
    this.lastT = t;
    if (this.fresh) { this.lastBeat = NaN; this.roll = 0; this.lastVariant = -1; this.spin360 = 1; this.figure = 0; this.behind = this.settle = this.fishBy = this.stroke = this.crossed = 0; this.dist = this.start; this.wake.clear(); }
    const fresh = this.fresh;
    // beats gone by since the last frame; where the clock itself jumped (a cue, a correction) what the tempo says
    let dBeat = clock - this.lastBeat;
    const runs = dBeat >= 0 && dBeat < 1;
    if (!runs) dBeat = dt * bpm / 60;
    // of the beat's shove (fast from the beat, then easing off; it is 0 on every beat) what this frame brings
    const push = shoveAt(fb), dPush = runs ? push - this.lastPush : 0;
    this.lastBeat = clock;
    this.lastPush = push;

    // --- the story ---
    const L = this.tell(s, inBar, dBeat, count);
    this.fresh = false;
    // the share of what is astray that is made up in this frame: all of it by the end of a change, or of two beats after
    // the clock itself jumped; else soon, for the clock's own small corrections
    if (!runs && !fresh) this.settle = Math.max(this.settle, 2);
    const mend = Math.min(1, this.settle > 0 ? dBeat / this.settle : dBeat * 2);
    this.settle = Math.max(0, this.settle - dBeat);
    const since = this.sinceDrop * 60 / bpm;
    const bang = since < 1.5 ? Math.exp(-since * since / 0.0125) : 0;   // full for a few frames, then gone
    this.bloom = L.bloom * (1 - 0.7 * bang);
    this.split = L.split;

    // --- its own exit and entrance: the power ---
    // `down`: how far its power is gone (its exit, or its entrance played backwards). 0 while no own move plays,
    // so every value below is its usual one at exit 0 and arrive 1; all are pure functions of it, so a change that
    // runs back undoes them frame for frame. Eased gracefully; on a drop linear in its one beat (the front's
    // rush and the lunge carry their own curves).
    const coming = !(f.exit > 0);
    const down = f.own ? clamp01(coming ? 1 - f.arrive : f.exit) : 0;
    const drop = f.moment === 'drop';
    const e = drop ? down : smooth01(down);
    // the front: leaving (and coming back in at a return), its size on screen closes at an even pace toward the
    // logo; on a drop it rushes down the tunnel at the camera (on screen faster and faster), landing at the end
    const front = drop ? FRONT_NEAR + (FRONT_FAR - FRONT_NEAR) * e * e : EDGE / (1.6 + (0.07 - 1.6) * e);
    u.uPowFront.value.set(front, 0.5 + 0.25 * front);
    u.uPow.value.set(
      Math.min(1, e * 12),                                  // the dark comes in from the camera's own depth
      (coming ? 1.2 : 1.0) * 4 * e * (1 - e),              // the lights flare at the front (no flash: on a drop
                                                            // the story's own is the bang)
      coming ? 0 : e,                                       // leaving, the light's beams fan out through the haze
      1 - smooth01((e - 0.8) / 0.2));                       // and at the end the far tunnel goes dark too
    const fly = coming ? FLY * e : 0;               // coming in, the logo flies in out of its light
    u.uPowSun.value = (L.dist + 2.5) / (L.dist + 2.5 + fly);  // and its light is as far
    const lunge = drop ? LUNGE * e * e : 0;         // on a drop the camera is hurled forward (fast from the kick)

    // --- the way: so many segments a beat, with a shove from each beat ---
    // In the groove the ribs pass on the beat and the gates on the bar's: what the way will be off by when the change is
    // over is made up on the way there, and nobody sees it. In a DJ's loop the bar jumps back and the beat does not: while
    // he plays it only the ribs are held. No other chapter is held to anything: its pace changes, or there are no walls to see.
    const kickIn = clamp01(L.shove * Math.min(1, int * 1.2));
    let step = Math.max(0, L.pace) * Math.max(0, dBeat + kickIn * dPush);
    if (s.chapter === 'groove') {
      const P = GROOVE.pace, ahead = (this.before.pace - P) * this.beats * restOf(this.age);
      const off = astray(this.dist + step - L.pace * kickIn * push + ahead, P * count, this.held ? 1 : GATE);
      if (fresh) this.dist -= off;
      else step -= Math.max(-0.6 * step, Math.min(0.6 * step, off * mend));
    }
    this.dist += step;
    const camZ = this.dist * SEG - lunge;
    const block = SEG * BLOCK;
    const bi = Math.floor(camZ / block);
    u.uZOff.value = camZ - bi * block;
    u.uSegBase.value = ((bi * BLOCK) % WRAP + WRAP) % WRAP;
    u.uDist.value = ((camZ % DIST_WRAP) + DIST_WRAP) % DIST_WRAP;
    // the way winds
    const wind = 0.0042 * L.bend;
    const d = this.dist;
    u.uBend.value.set((Math.sin(d * 0.047) + 0.6 * Math.sin(d * 0.021 + 1.3)) * wind, (Math.sin(d * 0.034 + 2.1) * 0.7 + 0.3 * Math.sin(d * 0.061)) * wind);
    const bend = u.uBend.value;

    // --- the walls: they end or begin ahead of us, and the edge flies past ---
    const open = clamp01(L.open);
    if (open <= 0.0005) this.ending = true;
    else if (open >= 0.9995) this.ending = false;
    const edge = 1 / mix(1 / WALL_FAR, 1 / WALL_NEAR, this.ending ? open : 1 - open);
    if (open <= 0.0005) u.uWalls.value.set(-NOWHERE, NOWHERE);
    else if (open >= 0.9995) u.uWalls.value.set(NOWHERE, NOWHERE);
    else if (this.ending) u.uWalls.value.set(-NOWHERE, edge);
    else u.uWalls.value.set(edge, NOWHERE);

    // --- variant: camera mode and colour routing ---
    const v = f.variant || 0;
    const mode = ((v % 4) + 4) % 4;
    const route = ((Math.floor(v / 2) % 3) + 3) % 3;
    const rate = fresh ? Infinity : 0.8;
    this.low = toward(this.low, mode === 1 ? 1 : 0, rate, dt);
    this.spin = toward(this.spin, mode === 2 ? 1 : 0, rate, dt);
    this.orbit = toward(this.orbit, mode === 3 ? 1 : 0, rate, dt);
    // colour routing: which palette colour lights the ribs, the corner lines, the logo and the sun
    const R = ROUTES[route];
    for (let i = 0; i < 4; i++) this.routeT[i].set(R[i * 3], R[i * 3 + 1], R[i * 3 + 2]);
    const k = fresh ? 1 : 1 - Math.exp(-dt * 1.2);
    for (let i = 0; i < 4; i++) this.route[i].lerp(this.routeT[i], k);
    const C = f.colors || NO_COLORS;
    // each role's brightness is capped, so a white palette lights the tunnel no harder than a coloured one
    mixColor(u.uCRib.value, C, this.route[0], 0.32);
    mixColor(u.uCLine.value, C, this.route[1], 0.38);
    mixColor(u.uCLogo.value, C, this.route[2], 0.6);
    mixColor(u.uCSun.value, C, this.route[3], 0.55);
    capLuma(u.uCHaze.value.copy(C.c), 0.12);
    // the sea: the deep colour of the palette, its light the middle one
    capLuma(u.uCSea.value.copy(C.c).lerp(C.b, 0.35), 0.05);
    capLuma(u.uCRay.value.copy(C.b).lerp(C.a, 0.22), 0.3);

    // --- camera ---
    const calm = 0.35 + 0.65 * Math.min(1, int);
    const inside = 1 - open;
    const D = Math.max(1, L.dist);
    // the camera rolls slowly between walls of steel; where we see out it comes upright by the short way, gently (at
    // the drop at once): the light falls from above and the seabed is below
    const out = Math.max(open, clamp01(L.glass));
    this.roll += dt * (0.05 + this.spin * 0.45 * calm) * this.rollDir * Math.min(1, L.pace) * (1 - out);
    this.roll -= Math.PI * 2 * Math.round(this.roll / (Math.PI * 2));
    const fast = mix(0.55, 9, clamp01(open * 2 - 1)) * dt;
    this.roll -= Math.max(-fast, Math.min(fast, this.roll * (1 - Math.exp(-dt * 1.4 * out))));
    const orbA = t * 0.35 * this.rollDir;
    const sway = L.sway, wide = mix(1, 0.8, open);
    const sh = 0.05 * L.shake;
    const cx = (Math.sin(t * 0.31) * 0.42 * (1 - this.orbit) + Math.cos(orbA) * 1.1 * wide * this.orbit) * sway + Math.sin(t * 31.7) * sh + Math.sin(t * 19.3) * sh * 0.7;
    const cy = (Math.sin(t * 0.23) * 0.25 * (1 - this.orbit) + Math.sin(orbA) * 0.9 * wide * this.orbit - this.low * 1.35) * sway + Math.cos(t * 27.1) * sh;
    u.uCamPos.value.set(cx, cy, 0);

    // --- the logo: on the way ahead, upright on screen, nudged toward us on the beat ---
    // and at every phrase change it turns once about its upright axis (over a beat and a half)
    // (not in the breakdown, where it sways, nor right before us at the end of a build, nor from the drop on, where it has
    // figures of its own)
    if (this.lastVariant >= 0 && v !== this.lastVariant && open < 0.5 && D > 4.5 && s.chapter !== 'breakdown') this.spin360 = 0;
    this.lastVariant = v;
    this.spin360 = s.chapter === 'drop' ? 1 : Math.min(1, this.spin360 + dBeat / 1.5);
    const sp = this.spin360;
    const turn = sp * sp * (3 - 2 * sp) * Math.PI * 2 * this.rollDir;
    const beat = (a.beat || 0) * int;
    const lz = D - 0.08 * D * beat * Math.min(1, L.ring) + fly;
    const lx = bend.x * lz * lz, ly = bend.y * lz * lz + Math.sin(t * 0.5) * 0.08;
    u.uLogoPos.value.set(lx, ly, lz);

    // look toward the logo, with a slow drift; in the breakdown past it, at what swims by
    const yaw = Math.atan2(lx - cx, D) * mix(0.75, 0.95, open) + Math.sin(t * 0.17) * 0.04 + L.lookX;
    const pitch = Math.atan2(cy - ly, D) * mix(0.75, 0.95, open) + Math.sin(t * 0.13) * 0.03 - L.lookY;
    const bank = -bend.x * 42;
    const roll = this.roll + Math.sin(t * 0.21) * 0.18 * (1 - this.spin) * mix(1, 0.5, open) + bank;
    this.euler.set(pitch, yaw, roll);
    this.m4.makeRotationFromEuler(this.euler);
    u.uCamRot.value.setFromMatrix4(this.m4);
    u.uTanHalf.value = L.fov * (1 + 0.03 * (a.kick || 0) * int);

    // After the drop it rolls with the music: over on its long axis on one bar, a bank to the side on the next. In the
    // outro it swings slowly, and turns once about in every eighth bar. What it has begun on a bar line it brings to its
    // end, on beats of its own: in a DJ's loop the bar jumps back, and the logo must not.
    this.figureAt += dBeat;
    if (fresh) this.figure = 0;
    else if (inBar < this.lastBar && inBar < 0.5 && (!this.figure || this.figureAt > 3.9)) {
      const bar = Math.round((count - inBar) / 4), four = ((bar % 4) + 4) % 4;
      this.figure = L.roll > 0.5 ? (four % 2 ? 2 : 1) : L.turn > 0.5 && ((bar % 8) + 8) % 8 === 7 ? 3 : 0;
      this.figureAt = inBar;
      this.side = four === 1 ? 1 : -1;
    }
    this.lastBar = inBar;
    const way = Math.min(4, this.figureAt);
    const over = this.figure === 1 ? smooth01(way / 1.6) * Math.PI * 2 : 0;
    const tilt = this.figure === 2 ? Math.sin(way / 4 * Math.PI) * 0.3 * this.side : 0;
    const about = (this.figure === 3 ? smooth01(way / 4) * Math.PI * 2 : 0) + L.turn * 0.55 * Math.sin(clock / 32 * Math.PI * 2);
    const square = 1 - 0.85 * Math.exp(-this.sinceDrop * 0.4);   // (at the drop it stands square to us)
    this.euler.set(Math.sin(t * 0.37) * 0.1 * square, Math.sin(t * 0.29) * 0.2 * square, roll + Math.sin(t * 0.25) * 0.04 + tilt);
    this.m4b.makeRotationFromEuler(this.euler);
    // the turns are about the logo's own axes (after its roll), so it spins upright on screen whatever the camera's roll
    this.m4b.multiply(this.m4c.makeRotationY(turn + about));
    if (over) this.m4b.multiply(this.m4c.makeRotationX(over));
    u.uLogoRot.value.setFromMatrix4(this.m4b);
    // As it swings or rolls its near end grows toward the edge of the frame: from there on it gives way, just enough
    let reach = 0;
    for (let i = 0; i < 4; i++) {
      this.w.set(i & 1 ? 1 : -1, i & 2 ? 0.2 : -0.2, 0).applyMatrix4(this.m4b).multiplyScalar(L.size).add(u.uLogoPos.value);
      this.project(this.w, this.sx);
      reach = Math.max(reach, Math.abs(this.sx.x) * 2 * U.uRes.value.y / Math.max(1, U.uRes.value.x), Math.abs(this.sx.y) * 2);
    }
    const size = u.uLogoSize.value = L.size * (reach > 0.87 ? (0.96 - 0.09 * Math.exp((0.87 - reach) / 0.09)) / reach : 1);
    u.uGlow.value = beat;
    // a light sweeps across the logo's face on the first beat of each bar
    u.uSweep.value = bp < 0.25 ? -1.5 + (bp / 0.25) * 3.0 : -4;

    // --- screen positions for the light shafts: the logo (an affine map) and the light ---
    this.project(u.uLogoPos.value, u.uLogoScr.value);
    this.w.set(1, 0, 0).applyMatrix4(this.m4b).multiplyScalar(size).add(u.uLogoPos.value);
    this.project(this.w, this.sx);
    this.w.set(0, 1, 0).applyMatrix4(this.m4b).multiplyScalar(size).add(u.uLogoPos.value);
    this.project(this.w, this.sy);
    const ls = u.uLogoScr.value;
    const ax = this.sx.x - ls.x, ay = this.sx.y - ls.y;
    const bx = this.sy.x - ls.x, by = this.sy.y - ls.y;
    const det = ax * by - bx * ay;
    // edge-on (mid-turn) the logo casts no shafts: map everything outside its texture
    if (Math.abs(det) > 2e-3) u.uLogoInv.value.set(by / det, -bx / det, -ay / det, ax / det);
    else u.uLogoInv.value.set(1e4, 0, 0, 1e4);
    // the light hangs just behind the logo
    const sz = D + 2.5 + fly;
    this.w.set(bend.x * sz * sz, bend.y * sz * sz, sz);
    this.project(this.w, u.uSunScr.value);

    // --- beat lights ---
    // beatPos is wrapped to 4096 beats: every pattern below repeats over a period that divides it.
    const bpos = clock % 4096;
    u.uBeatPos.value = bpos;
    // the portal's dashes click round one dash on every beat (in its first quarter)
    const bi0 = Math.floor(bpos);
    u.uRingRot.value = (bi0 + Math.min(1, (bpos - bi0) * 4)) * this.rollDir;
    // the wall trails' phase, kept small (it would lose precision if the scene stayed locked for hours)
    u.uTrail.value = (t * 26) % 32;
    u.uWave.value = fb;
    u.uKickL.value = (a.kick || 0) * int;

    // --- the look's plain numbers ---
    u.uGlass.value.set(clamp01(L.glass), clamp01(L.crack) * inside, L.sea * clamp01(L.glass) * inside, L.windows > 0.001 ? clamp01(L.windows * 6) * inside : 0);
    // the lamps' front: its size on screen grows by even steps, to the frame's corners; over the last of them the nearest
    // lamps come on too and its flare dies away, so nothing is switched when they are all on
    const on = clamp01(L.banks), lit = 1 / mix(1 / 46, 1 / 2.4, on);
    u.uLamps.value.set(L.lamps, lit, 0.4 + lit * 0.12, smooth01((on - 0.88) / 0.12));
    u.uHoop.value.set(HOOP, L.ringR, L.ring, clamp01(L.soft));
    u.uLight.value.set(L.sunSize, L.sun, L.mouth * inside, L.portal);
    u.uFlash.value.set(bang * 1.6, L.face, L.dust);
    u.uGround.value = L.ground;
    u.uSea.value = L.sea;
    u.uAir.value = L.air;
    u.uRush.value = L.rush * inside;
    u.uDusk.value = L.dusk * open;
    u.uDepth.value = clamp01(L.depth);
    // a ring thrown out from the logo at the drop, and while it flies free on every phrase's first beat
    const phrase = L.roll > 0.5 && this.sinceDrop > 8 ? ((count % 16) + 16) % 16 : this.sinceDrop;
    u.uShock.value.set(1.5 + 9 * (1 - Math.exp(-phrase * 0.55)), open * Math.exp(-phrase * 0.75) * (this.sinceDrop > 8 ? 0.7 * L.roll : 1.2));
    u.uWindows.value = clamp01(L.windows);
    u.uMotes.value = L.motes;
    u.uStreak.value = L.streak;
    u.uMoteIn.value = L.moteIn;
    u.uBurst.value.set(Math.min(since, 5), Math.exp(-since * 0.7) * clamp01((4 - since) / 1.5));

    this.swim(s, L, dBeat, bpm, t, bend, count, fresh);
    u.uWake.value = L.wake * (1 - 0.5 * down);
    this.wake.update(this.m4b, u.uLogoPos.value, size, bend, step * SEG);
  }

  /** The whales: where each is, how it beats its tail, how much of it is there. */
  private swim(s: Readonly<Story>, L: Look, dBeat: number, bpm: number, t: number, bend: THREE.Vector2, count: number, fresh: boolean): void {
    // (the ones a drop brings come over three beats: a deck may jump past a drop)
    const had = num(s.drops, 0);
    this.company = fresh ? had : this.company + Math.max(-dBeat / 3, Math.min(dBeat / 3, had - this.company));
    const drops = this.company + L.more, song = clamp01(num(s.vocal, 0));
    // (a new breakdown called the pod anew, and a new drop the leapers: tell); in the build the pod falls behind us
    if (L.pod <= 0.01) this.behind = 0;
    this.swimBy = (this.swimBy + dBeat) % (ROUND * 64);
    this.behind += dBeat * 7 * L.rush;
    // (a DJ's loop moves the bars: they come back to them by and by, and nobody sees it)
    const late = astray(this.leaping + dBeat, count, 4);
    this.leaping = (this.leaping + dBeat * (1 - Math.max(-0.25, Math.min(0.25, late)))) % (LEAPS * 64);
    this.crossed = (this.crossed + dBeat / 110) % 1;
    this.fishBy = (this.fishBy + dBeat * 2 * Math.max(0.35, L.pace)) % 74;
    this.stroke = (this.stroke + dBeat * 60 / bpm * mix(1.5, 3.4, clamp01(L.escort - L.ahead + L.rush))) % (Math.PI * 4);
    const cam = this.u.uCamPos.value;
    for (let i = 0; i < this.whales.length; i++) {
      const w = this.whales[i];
      let x: number, y: number, z: number, size: number, there: number, yaw: number, pitch: number;
      let bow = 0;        // how hard it turns: its body bows and leans into the turn
      if (i < POD.length) {
        const l = POD[i], on = this.swimBy - l.start, q = on < 0 ? -1 : (on % ROUND) / TAKE;   // (a start before 0: on its way as the breakdown begins)
        const h = l.head * Math.PI / 180, go = (q - 0.5) * REACH;
        x = l.x + Math.sin(h) * go; z = l.z + Math.cos(h) * go - this.behind; y = l.y + Math.sin(q * 6 + i) * 1.1;
        yaw = h + 0.16 * Math.sin(q * 5 + i); pitch = -Math.cos(q * 6 + i) * 0.09; bow = 0.12 * Math.cos(q * 5 + i);
        size = l.size;
        there = q < 0 || q > 1 ? 0 : L.pod * clamp01(drops - l.from + 1) * clamp01(q * 7) * clamp01((1 - q) * 7);
      } else if (i < POD.length + ESCORT.length) {
        const l = ESCORT[i - POD.length], on = this.leaping - l.start, q = on < 0 ? -1 : (on % LEAPS) / LEAP;
        const wide = l.z * 1.75, a = clamp01(q) * Math.PI, low = -Math.sign(l.height) * 1.05 * l.z;
        x = l.dir * wide * (2 * q - 1); y = low + (l.height - low) * Math.sin(a); z = l.z;
        yaw = l.dir * Math.PI / 2; pitch = -Math.atan2((l.height - low) * Math.cos(a) * Math.PI, 2 * wide);
        bow = l.dir * 0.05; size = l.size;
        there = q < 0 || q > 1 ? 0 : Math.min(1, L.escort * 3) * clamp01(drops - l.from + 1) * (1 - smooth01(L.ahead * 2)) * clamp01(q * 10) * clamp01((1 - q) * 10);
      } else {
        const l = CROSS[i - POD.length - ESCORT.length], q = (l.at + this.crossed) % 1;
        x = l.dir * CROSS_HALF * (2 * q - 1); y = l.y + Math.sin(q * 9 + i) * 1.6; z = l.z;
        yaw = l.dir * (1.42 + 0.12 * Math.sin(q * 7 + i)); pitch = -Math.cos(q * 9 + i) * 0.1; bow = l.dir * 0.12 * Math.cos(q * 7 + i);
        size = l.size;
        there = L.cross * clamp01(q * 9) * clamp01((1 - q) * 9);
      }
      const far = Math.max(0, z);
      x += bend.x * far * far; y += bend.y * far * far;
      this.euler.set(pitch, yaw, -bow * 1.6 + Math.sin(t * 0.17 + i) * 0.12);
      w.pose.makeRotationFromEuler(this.euler);
      const m = w.pose.elements, dx = x - cam.x, dy = y - cam.y, d = Math.max(0.1, Math.sqrt(dx * dx + dy * dy + z * z));
      there *= endOn((m[8] * dx + m[9] * dy + m[10] * z) / d);
      w.pose.scale(this.v.setScalar(size));
      w.pose.setPosition(x, y, z);
      w.glow.set(there, song, i, L.alive);
      w.swim.value = this.stroke * (size < 8 ? 2 : 1) + i * 1.9;
      w.turn.value = -bow;
      w.mesh.visible = there > 0.003;
    }
    // the schools: we drift past them, one and then the other
    const u = this.u;
    [u.uSchoolA.value, u.uSchoolB.value].forEach((c, i) => {
      const z = 62 - ((this.fishBy + i * 37) % 74);
      const x = (i ? -8.6 : 8.2) + Math.sin(t * 0.13 + i * 2) * 1.6;
      c.set(x + bend.x * z * z, (i ? -2.4 : 2.8) + Math.sin(t * 0.17 + i) * 1.2 + bend.y * z * z, z, L.fish * L.alive * clamp01((62 - z) / 14) * clamp01((z + 11) / 3));
    });
  }

  /** Tunnel-space point (relative to the camera's z) to screen p units. */
  private project(pt: THREE.Vector3, out: THREE.Vector2): void {
    const v = this.v.copy(pt).sub(this.u.uCamPos.value);
    // the camera basis is orthonormal: its inverse is its transpose
    const e = this.m4.elements;
    const x = v.x * e[0] + v.y * e[1] + v.z * e[2];
    const y = v.x * e[4] + v.y * e[5] + v.z * e[6];
    const z = Math.max(1e-3, v.x * e[8] + v.y * e[9] + v.z * e[10]);
    const s = 1 / (2 * this.u.uTanHalf.value);
    out.set((x / z) * s, (y / z) * s);
  }
}

/** The chase: flying after the logo, down a tunnel, through the deep, out into the light. */
export function tunnel(): Scene {
  return new LogoTunnel();
}
