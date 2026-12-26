// Particles: the Aphex logo as a living cloud of sparks, and its story: ashes to fire.
//
//   intro      drifting dust; a few sparks find each other, then more, until a faint logo gathers
//   groove     the logo is alive: small, made of sparks, hopping on every kick, a swarm circling it that fills up and takes a new
//              shape every phrase (a shoal, a planetary ring, a double helix, echoes of the logo, a vortex, a knotted
//              ribbon, crossing orbits); once the letters go into a small wheel of sparks themselves, and come back
//   breakdown  a slow wind takes it apart from one end, its letters burning away like paper; we float in the cloud of
//              ash among big soft lights, and rise out of it, until it is a sea below us
//   build      the ash turns: a slow whirl, then a storm, tighter and brighter, falling into one burning point
//   drop       the point bursts, and the logo stands there again, many times bigger, on fire
//   peak       a phoenix: two great wings of sparks open from the logo and beat once a bar; it grows, the fire rises,
//              a second pair of wings splits off the first and a flock of firebirds comes; now and then it closes its wings
//              before the word and throws them open again, or the word goes up into a wheel of fire and is wound out of it
//   outro      the wings fold and crumble into falling ash, the fire burns down to embers that still hold the shape of
//              the letters
//
// The same sparks play every part. Where each of them is is a pure function of a few numbers (the state, St below),
// each of which glides to what the chapter asks for: so any chapter can follow any other from wherever the sparks are,
// and any chapter can be held. Each spark is drawn as a short streak from where it was a moment ago to where it is
// now, so bursts, orbits and the journey leave trails; sparks far from the focal plane open into soft bokeh.
//
// Music: everything on the beat follows the music's clock (beatPhase, barPhase). A kick makes a fifth of the logo's
// sparks leap off its surface and spring back and sends a shock front out through the letters, the swarm and the
// floor; the bar's first kick throws a ring of sparks out; the wings' downstroke falls on the bar's first beat; the
// highs make sparks flare into four-point glints; the bass swells the floor; a voice, when one is known, brightens the
// soft lights of the breakdown.
//
// Its own exit and entrance (Frame.exit, Frame.arrive): from any chapter a slow wind takes every spark off, the far end
// of the logo first, each flaring as it lets go and going out as it drifts away, until only the floor, the dust and the
// sky are left; as it comes in, the same wind brings them back (but for the intro, whose story gathers them itself). On a
// drop everything bursts out of one point of light.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { LETTER_CENTERS, logoGeometry, logoSdfTexture } from '../logo';
import { Chapter, Story } from '../story';
import { Burning, FIRE_AT, WordFire } from './fire';
import { Base, persp } from './kit';
import { ParticlesHint } from './particles-hint';

const N_LOGO = 150000;
const N_MIRROR = 50000;     // the reflection draws this many of the logo's sparks
const N_SWARM = 130000;
const N_DUST = 7000;
const N_EMBER = 36000;
const N_BLAST = 6000;
const N_ORB = 110;          // the breakdown's big soft lights
const N_BIRD = 8400;        // the peak's flock: 28 birds of 300 sparks
const NEAR_Z = 30;          // where what streams towards the lens ends: behind the lens, wherever a chapter puts it
const FLOOR_NX = 150;
const FLOOR_NZ = 120;
const LOGO_DEPTH = 0.5;
const FLOOR_Y = -3.2;
const BIG = 2.4;            // how many times bigger the logo stands after the drop
const LAG = 0.05;           // seconds: a streak reaches back this far
const HIST = 24;            // snapshots kept for the streaks
const TRAVEL_WRAP = 1024;   // every travel-driven pattern repeats within this many beats
const SHAPES = 7;           // shoal, ring, helix, echo, vortex, knot, orbits
const NVEC = 10;            // the state the streaks are drawn from: St, ten vec4
const STATE = NVEC * 4;

// ---------------------------------------------------------------------------
// GLSL shared by every particle layer: the state, the places the sparks go to in the story, and emit(), which draws one
// particle as a screen-space capsule from its earlier position to its current one, sized by perspective and focus.
const HEAD = GLSL_COMMON + /* glsl */ `
#define FLOOR_Y ${FLOOR_Y.toFixed(2)}
#define NEAR_Z ${NEAR_Z.toFixed(1)}
struct St {
  vec4 a;  // time, travel, the kick's spring, the last kick's shock radius
  vec4 b;  // that shock's amp, the swarm's morph, the swarm's pulse, the logo's hop
  vec4 c;  // the swarm's shape, the one it morphs into, its spin, seconds since the drop
  vec4 d;  // the kick before's shock radius and amp, the bar's blast radius and amp
  vec4 e;  // its own move: gone on the wind; how far everything still is in one point; the logo's size; the fire
  vec4 f;  // gone to ash, in what order (0 the wind's, 1 one here, one there); in the storm; how tight it is
  vec4 g;  // the wings: how open, how folded, the wing beat (bars); debris of the drop still in the air
  vec4 h;  // how far the wind has blown the ash, the whirl's angle, how far it has fallen in, the embers' glow
  vec4 i;  // how much of the letters the ash remembers, how far we have risen out of it, the phoenix's growth, the outro's cooling
  vec4 j;  // the wings closed before the word; the word gone into the wheel of sparks; the light that gathers behind the closed wings
};
uniform vec4 uS[${NVEC}];
uniform vec4 uP[${NVEC}];        // the same a moment ago
St now() { return St(uS[0], uS[1], uS[2], uS[3], uS[4], uS[5], uS[6], uS[7], uS[8], uS[9]); }
St ago() { return St(uP[0], uP[1], uP[2], uP[3], uP[4], uP[5], uP[6], uP[7], uP[8], uP[9]); }
uniform mat4 uPrevVP;         // the camera a moment ago
uniform float uFocus, uAperture, uGlintP, uSweep, uSweepAmp, uMaxStreak;
uniform float uKickG;          // the kick, scaled to zero in a breakdown like the scene's other kick reactions
uniform float uStakes;         // how far a second pair of wings has split off the first: late in a long peak, at once after a second drop
uniform float uFill;           // how much of the swarm has come (the groove fills up)
uniform float uHush;           // the breath before a drop that is known to come: everything draws in
uniform vec3 uLogoA, uLogoB, uSwA, uSwB, uHot;
uniform vec3 uFireA, uFireB, uFireC;   // the fire: its hottest, its body, its dying edge
attribute vec4 aA, aB, aC;
varying vec3 vCol;
varying vec3 vQ;   // position in the capsule, in radii: x along the streak, y across, z = half the streak's length
varying vec3 vFx;  // glint, comet tail, bokeh

// NaN guards: a square, never pow() of what can be negative; a unit vector, never normalize() of what can be zero
float sq(float x) { return x * x; }
vec3 unit(vec3 v) { return v / max(length(v), 1e-4); }

// The shock fronts of the last two kicks at distance d (k: how sharp, v: how fast relative to the logo's)
float shock(float d, St s, float k, float v) {
  return s.b.x * exp(-sq((d - s.a.w * v) * k)) + s.d.y * exp(-sq((d - s.d.x * v) * k));
}

// A few sparks at a time flare into four-point stars; p is the share of sparks lit at once.
float glintOf(float seed, float t, float p) {
  float s = t * 2.2 + seed * 17.0;
  float on = step(1.0 - p, hash11(mod(floor(s), 4096.0) * 7.31 + seed * 413.7));   // mod: precise after hours
  return on * sin(fract(s) * PI);
}

// ---- Its own exit and entrance. Each is exactly nothing while the show simply plays (0 in the state). ----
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
// The burst out of one point: how far out a spark is (0 in the point, past 1 as it overshoots, 1 at home); each at its
// own speed (r), all of them home exactly when the burst is over.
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

// ---- The story's places ----
// Gone to ash: how far a spark is on its way, 0 home to 1 in the cloud. The wind takes the logo from its downwind end,
// a front that runs along the letters (the letters' body burns away on the same front: BODY_FS); in the intro they
// come together one here, one there instead (the order).
float ashOrder(float x, float r, float order) { return clamp(mix(0.3 * r + 0.7 * (0.5 - x * 0.1), r, order), 0.0, 1.0); }
float ashOf(St s, float x, float r) {
  float o = ashOrder(x, r, s.f.y) * 0.7;
  return smoothstep(o, o + 0.3, s.f.x);
}
// The cloud: ribbons of ash, and loose ash between them, in a wide box all round the lens that the wind carries
// through itself, folded over and over into curtains and threads. w: its light (0 at the box's ends, where a spark goes round).
vec4 cloudOf(vec4 q, St s) {
  float t = s.a.x;
  float k;
  vec3 p;
  float thick = 1.0;
  if (q.w < 0.66) {
    float id = floor(q.y * 72.0);
    vec3 h = vec3(hash11(id * 1.31 + 0.7), hash11(id * 2.93 + 3.1), hash11(id * 4.71 + 5.9));
    float al = q.x - 0.5;
    k = fract(h.x + s.h.x * (0.5 + 0.7 * h.z) / 56.0 + al * (0.22 + 0.2 * h.y));
    p = vec3(k * 56.0 - 28.0, (h.y - 0.42) * 18.0 + (q.z - 0.5) * (0.5 + 2.4 * h.x), h.z * 36.0 - 28.0 + (fract(q.w * 53.0) - 0.5) * 0.35);
    thick = 1.5 * (1.0 - 3.6 * al * al) * (0.5 + 0.9 * h.x);
  } else {
    k = fract(q.x + s.h.x * (0.6 + 0.8 * q.w) / 56.0);
    p = vec3(k * 56.0 - 28.0, (q.y - 0.42) * 21.0, q.z * 42.0 - 30.0);
  }
  p += 2.6 * sin(p.yzx * 0.21 + vec3(0.0, 1.7, 3.1) + t * vec3(0.10, 0.13, 0.08));
  p += 1.5 * sin(p.zxy * 0.47 + vec3(2.3, 0.4, 5.2) - t * vec3(0.15, 0.11, 0.17));
  p += 0.75 * sin(p.yzx * 1.03 + vec3(4.1, 2.2, 0.7) + t * vec3(0.21, 0.26, 0.19));
  p += 0.3 * sin(p.zxy * 2.3 + vec3(1.1, 5.2, 3.7) - t * vec3(0.33, 0.29, 0.37));
  // risen out of it, it is a sea of ash below, and a great swell rolls across it
  float swell = exp(-sq((p.x + 0.35 * p.z + 65.0 - mod(t * 2.6, 130.0)) * 0.17));
  p.y = mix(p.y, p.y * 0.30 - 2.9 + 3.4 * swell, s.i.y);
  // a kick, where there is one (the intro), runs out through it as a front of light
  float front = 1.0 + 3.0 * shock(length(p), s, 0.35, 1.5);
  // thick and thin places, so the cloud has banks and gaps
  float bank = 0.5 + 0.5 * sin(p.x * 0.33 + 1.3 * sin(p.y * 0.4 + t * 0.07)) * sin(p.y * 0.52 + p.z * 0.21 + t * 0.09);
  return vec4(p, smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.92, 1.0, k)) * (0.2 + 1.5 * bank * bank + 1.3 * swell * s.i.y) * thick * front);
}
// The word goes into a wheel of sparks that turns where it stood: small in the groove, a ring of fire round the phoenix's
// heart in the peak. The letters are unspooled from their downwind end, as the wind takes them, and wound up again the same way.
float wheelShare(St s, float x, float r) {
  float o = ashOrder(x, r, 0.0) * 0.7;
  return smoothstep(o, o + 0.3, s.j.y);
}
vec4 wheelOf(vec4 q, St s) {
  float t = s.a.x, k = (s.e.z - 1.0) / ${(BIG - 1).toFixed(2)}, R = mix(3.7, 7.6, k);
  float strand = floor(q.y * 3.0), a = q.x * TAU + s.c.z * 3.0 * (1.0 + 0.16 * (strand - 1.0)), tw = a * 3.0 + strand * 2.0944 + t * 0.9;
  // three strands wound loosely round each other, and flames that leave them outwards, swept back as it turns
  float flame = sq(sin(a * 2.5 + 1.7 * sin(a * 3.0 - t * 1.1) - t * 1.6)), lick = q.w * q.w * q.w * (0.12 + 0.88 * flame);
  float rad = R + (0.75 * cos(tw) * (0.4 + 0.6 * sin(a * 2.0 + t * 0.7)) + (q.z - 0.5) * 0.7 + 4.2 * lick) * mix(0.42, 1.0, k);
  a -= 0.42 * lick + 0.05 * sin(lick * 9.0 - t * 4.0 + strand);
  vec3 p = vec3(cos(a) * rad, sin(a) * rad, 0.7 * sin(tw) + 0.9 * (fract(q.z * 17.0) - 0.5));
  p.xz = rot(0.42 * sin(t * 0.31)) * p.xz;
  p.yz = rot(mix(0.95, 0.30, k) + 0.12 * sin(t * 0.23)) * p.yz;
  return vec4(p + vec3(0.0, 3.0 * k, -0.6), (0.55 + 1.1 * sq(sin(a * 0.5 - s.c.z * 5.0))) * (1.0 - 0.7 * sqrt(lick)));
}
// The wings closed before it: how much of what lies at height y is hidden behind them (they come down over it).
float hiddenAt(St s, float y) {
  float front = mix(6.5, -6.5, smoothstep(0.40, 1.0, s.j.x));
  return smoothstep(front - 1.4, front + 1.4, y);
}
// The way there: first off on the wind, then spread into the cloud.
vec3 toCloud(vec3 p, vec3 cloud, float g, vec3 q, float t) {
  float k = smoothstep(0.2, 1.0, g);
  return mix(p + windOf(g * 0.75, q, t), cloud, k * k);
}
// The storm: three thin whirls of ash inside each other, each leaning its own way, falling into one point as they
// turn, and streams of ash pulled in from all round; from wider than the picture down to one burning point as it
// tightens. w: its light.
vec4 stormOf(vec4 q, float r2, St s) {
  float T = s.f.w;
  float R = mix(15.0, 0.5, T * (2.0 - T));
  float k = fract(q.x + s.h.z * (0.7 + 0.6 * q.w));    // 0 at the rim, 1 in the middle
  float out1 = 1.0 - k;
  float rad = R * sqrt(out1) * (0.35 + 0.65 * out1) + 0.05;
  vec3 p;
  float heat;
  if (r2 < 0.66) {
    float i = floor(r2 * 4.5454);
    float arm = floor(q.y * 9.0) / 9.0;
    float a = (arm + (fract(q.y * 9.0) - 0.5) * (0.022 + 0.040 * out1)) * TAU - 3.1 * log(out1 + 0.06) + s.h.y + i * 0.10;
    float r3 = rad * (0.86 + 0.14 * i) * (1.0 + 0.06 * sin(a * 2.0 + s.a.x * 1.3));
    float wave = 0.20 * r3 * sin(a + i * 2.1 + s.a.x * 0.6);
    p = vec3(cos(a) * r3, wave + (q.z - 0.5) * (0.10 + 0.05 * R * out1), sin(a) * r3);
    float lean = (i - 1.0) * (0.20 - 0.10 * T);
    p.yz = rot(lean * cos(s.a.x * 0.17 + i)) * p.yz;
    p.xy = rot(lean * sin(s.a.x * 0.13 + i * 1.7) + (i - 1.0) * 0.07) * p.xy;
    heat = 1.0 + 1.3 * k * k;
  } else {
    float id = floor(q.y * 58.0);
    k = fract(q.x + s.h.z * (1.6 + 1.2 * q.w)); out1 = 1.0 - k;
    float z = 1.0 - 2.0 * hash11(id * 1.7 + 2.0), rr = sqrt(max(0.0, 1.0 - z * z));
    float a = hash11(id * 3.3 + 5.0) * TAU + s.h.y * (0.30 + 0.25 * hash11(id * 5.1)) + 2.8 * k * k;
    float far = mix(R * 2.3, 27.0, T) * out1 * (0.35 + 0.65 * out1) + 0.05;
    p = vec3(cos(a) * rr, z * 0.85, sin(a) * rr) * far + (vec3(q.z, q.w, fract(q.z * 31.0)) - 0.5) * (0.06 + 0.085 * far);
    heat = (0.9 + 2.0 * k * k) * (1.0 + 7.0 * sqrt(T) * smoothstep(0.02, 0.3, out1));   // (they keep their light as the heart takes all)
  }
  p.yz = rot(-0.62 - 0.10 * sin(s.a.x * 0.31) - 0.32 * T) * p.yz;
  p.xy = rot(0.16 * sin(s.a.x * 0.23)) * p.xy;
  // it beats with the music, harder as it tightens; and draws one last breath in before the drop
  p *= (1.0 + 0.16 * T * exp(-uPhase * 5.0)) * (1.0 - 0.75 * uHush);
  // what falls in glows; and the tighter it is the more light falls on the same place: each spark gives less of it
  heat *= smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.93, 1.0, k));
  return vec4(p, heat * mix(1.5, 0.08, sqrt(T)));
}
// Where everything crowds into one place (the tight storm, the burst's first moment) only some of the sparks are drawn,
// each the brighter for it: the same light for a third of the work. r: a random of the spark's own; r2: which part of
// the storm it flies in (the streams from outside are never crowded).
float crowdOf(St s, float r, float r2) {
  float c = max(0.72 * smoothstep(0.30, 0.85, s.f.z * s.f.w) * step(r2, 0.66), 0.68 * smoothstep(0.0, 0.25, s.e.y));
  return step(c, r) / (1.0 - c);
}
// How far into the storm a spark is: each is caught at its own moment.
float caughtOf(St s, float r) { return smoothstep(r * 0.5, r * 0.5 + 0.5, s.f.z); }

// camBlur: how much of the camera's own motion the streak shows (the logo keeps its shape under camera moves)
void emit(vec3 p1, vec3 p0, float wsize, vec3 col, float glint, float tail, float maxStreak, float dof, float camBlur) {
  mat4 vp = projectionMatrix * viewMatrix;
  vec4 c1 = vp * vec4(p1, 1.0);
  if (dot(p1 - p0, p1 - p0) > 36.0) p0 = p1;             // it went round to the other end of its path: no streak across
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
  float Lm = maxStreak * uRes.y / 1080.0 * (1.0 - 0.92 * bokeh);   // what is out of focus stays round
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
vec4 seat() { return vec4(fract(aB.x * 7.13 + aC.w), fract(aB.y * 5.71 + aB.x), aB.z, aB.w); }   // its place in the cloud and the storm
vec4 logoPos(St s) {                                          // w: its light there
  vec3 p = aA.xyz;
  vec3 n = aC.xyz;
  float t = s.a.x;
  float big = s.e.z;
  // alive: each spark wanders a hair, more with the highs
  p += vec3(sin(t * 1.7 + aB.y * 31.0), cos(t * 1.3 + aB.z * 29.0), sin(t * 1.1 + aB.w * 23.0))
       * (0.006 + 0.022 * uHigh * uInt);
  // the kick: a fifth of the sparks leap off the surface and spring back; the rest hold the letter
  vec3 dir = unit(n * 0.8 + vec3(p.x * 0.05, p.y * 0.25, 0.45) + (aB.xyz - 0.5) * 0.9);
  float leap = smoothstep(0.8, 1.0, aB.w);
  p += dir * s.a.z * (0.05 + 1.8 * leap);
  // the kick's shock front runs out from the middle through the letters (a ripple: it lights them more than it moves them)
  float dd = length(p.xy);
  float wave = shock(dd, s, 1.5, 1.0);
  p += vec3(p.xy / max(dd, 0.3) * 0.06, 0.18) * wave;
  p = p * vec3(big, big, 0.75 + 0.25 * big) + vec3(0.0, s.b.w, 0.0);
  float light = 1.0;
  if (s.j.y > 0.0) {                                          // gone into the wheel
    float g = wheelShare(s, aA.x, own()), k = g * g * (3.0 - 2.0 * g);
    vec4 q = wheelOf(seat(), s);
    p = mix(p, q.xyz, k) + vec3(0.0, 0.9, 1.6) * sin(k * PI) * (0.4 + 0.6 * aB.z);
    light = mix(1.0, q.w, k);
  }
  if (s.f.x > 0.0) {                                          // gone to ash
    float g = ashOf(s, aA.x, own());
    if (g > 0.0) {
      vec4 q = cloudOf(seat(), s);
      p = toCloud(p, q.xyz, g, aB.zwy, t);
      light = mix(1.0 + 1.6 * sin(min(1.0, g * 2.0) * PI), q.w * 0.55, smoothstep(0.1, 0.8, g));
      // a few of the walls' sparks find their way back to the letters for a moment, and lose it again
      float back = s.i.x * step(1.5, aA.w) * step(aB.z, 0.62);
      if (back > 0.0) {
        float m = smoothstep(aB.w * 0.6, aB.w * 0.6 + 0.4, back);
        vec3 seatAt = aA.xyz * 1.12 + vec3(0.0, 2.7 * s.i.y, 0.0) + 0.07 * vec3(sin(t * 0.9 + aB.y * 40.0), cos(t * 0.8 + aB.x * 40.0), sin(t * 0.7 + aB.w * 40.0));
        p = mix(p, seatAt, m) + vec3(0.0, sin(m * PI) * 0.8, 0.0);
        light = mix(light, 0.75, m);
      }
    }
  }
  if (s.f.z > 0.0) {                                          // caught by the storm
    float g = caughtOf(s, aB.z);
    vec4 q = stormOf(seat(), aB.x, s);
    p = mix(p, q.xyz, g);
    light = mix(light, q.w, g);
  }
  // its own move: the wind takes it off the letter, or the burst throws it out of the point
  p += windOf(awayOf(s.e.x, aA.x, own()), aB.zwy, t);
  return vec4(p * burstOf(s.e.y, own()), light);
}
void main() {
  St s = now();
  vec4 q1 = logoPos(s);
  vec3 p1 = q1.xyz, p0 = logoPos(ago()).xyz;
  float wall = step(1.5, aA.w);
  float shade = 1.0;
  float big = s.e.z;
  float wheel = wheelShare(s, aA.x, own());
  float home = 1.0 - max(max(ashOf(s, aA.x, own()), wheel), caughtOf(s, aB.z) * step(0.001, s.f.z));   // 1 on its letter
#ifdef MIRROR
  float above = p1.y - FLOOR_Y;
  p1.y = 2.0 * FLOOR_Y - p1.y;
  p0.y = 2.0 * FLOOR_Y - p0.y;
  float rip = sin(p1.x * 1.7 + s.a.x * 1.9) * 0.035 + sin(p1.x * 0.6 - s.a.x * 1.1) * 0.05;
  p1.z += rip; p0.z += rip;
  shade = above > 0.0 ? 0.24 * exp(-above * 0.42 / big) * home : 0.0;   // a spark under the floor has none
  float smear = aB.x * aB.x * above * 0.9;                              // the floor is rough: the light runs down it
  p1.y -= smear; p0.y -= smear;
#endif
  float size = mix(0.0135, 0.011, wall) * (0.7 + 0.6 * aB.y) * mix(1.0, 0.75 * big, home);
  // colour by depth: the face in the bright colour, the back in the second, the walls between and hotter
  float zc = clamp(aA.z / ${LOGO_DEPTH.toFixed(2)} + 0.5, 0.0, 1.0);
  vec3 c = mix(uLogoB, uLogoA, zc * zc);
  c = mix(c, uLogoA, wall * 0.35);
  // a wall seen edge on draws the letter's outline; one that faces the lens is a wide slab, and gives less light
  float facing = abs(dot(unit(cameraPosition - p1), aC.xyz)) * wall;
  float slab = mix(1.0, 1.0 / (1.0 + 7.0 * facing), home);
  // the bar's sweep: a band of light runs across the letters
  float band = exp(-sq((aA.x + 0.3 * aA.y - uSweep) * 1.5)) * uSweepAmp;
  float rim = wall * pow(max(0.0, dot(aC.xy, vec2(cos(s.c.z * 1.7), sin(s.c.z * 1.7)))), 3.0);
  float scan = 1.0 - (1.0 - wall) * 0.35 * smoothstep(0.3, 1.0, sin(aA.y * 34.0 - s.a.x * 1.5));
  float lift = (0.6 + 1.2 * wall + 1.6 * rim) * scan * (0.85 + 0.35 * uBeat + 0.2 * uKickG) + 1.6 * band;
  // sparks thrown off by the kick burn hotter
  lift += abs(s.a.z) * 3.0 * smoothstep(0.8, 1.0, aB.w);
  lift += 1.1 * shock(length(aA.xy), s, 1.5, 1.0);
  // on fire: the letters burn from their feet up, in tongues that run up the faces
  float fire = s.e.w, coal = s.h.w;
  if (fire + coal > 0.0) {
    float n1 = sin(aA.x * 3.1 + 1.7 * sin(aA.y * 2.3 - s.a.x * 5.0)) * sin(aA.y * 4.1 - s.a.x * 7.0 + aA.x * 1.3);
    float tongue = 0.55 + 0.45 * n1;
    vec3 cf = mix(uFireB, uFireA, clamp(0.35 + 0.65 * tongue - 0.25 * aA.y, 0.0, 1.0));
    c = mix(c, mix(mix(uFireC * 1.5, uFireB, tongue), cf, wall), fire);          // the faces red hot, the edges white
    lift *= mix(1.0, mix(0.12 + 0.30 * tongue, 0.25 + 0.55 * tongue, wall), fire);
    // burnt down: embers that hold the letters, each breathing at a pace of its own, all of them fanned by the kick
    float seed = fract(aB.y * 9.7 + aC.w * 4.3);
    float breath = 0.5 + 0.5 * sin(s.a.x * (0.6 + 0.7 * seed) + seed * 40.0 + aA.x * 0.8);
    float glow = (0.16 + 0.95 * breath * breath * step(0.35, seed)) * (0.7 + 0.9 * uKickG) + 0.5 * wall;
    glow *= 1.0 - 0.35 * s.i.w;
    c = mix(c, mix(uFireC, uFireB, clamp(glow * 0.8, 0.0, 1.0)), coal * 0.9);
    lift = mix(lift, glow * 0.85, coal);
  }
#ifdef MIRROR
  c = mix(c, uFireB, fire * 0.8);
#endif
  // away from its letter it is ash: dull, in the swarm's colours, some of it still glowing
  float hotAsh = step(0.93, aB.y);
  vec3 ca = mix(uSwB, uSwA, aB.x) * (0.65 + 1.2 * hotAsh);
  float T = s.f.z * s.f.w, stormy = s.f.z * (0.8 + 0.2 * s.f.w);
  ca = mix(ca, mix(uFireB, uFireA, T * T * (aB.x < 0.66 ? 1.0 : 0.25)), stormy);
  ca = mix(ca, mix(mix(uFireC * 1.4, uFireB, aB.x), uFireA, 0.55 * aB.y * aB.y), wheel * fire);   // (a wheel of fire, where the word was on fire)
  c = mix(ca, c, home);
  lift = mix(3.3 * (1.0 - 0.68 * s.f.y) * (1.0 - 0.30 * wheel), lift, home);          // (the intro's dust is dim: a few of it shine)
  // its own move: a spark flares and goes out on the wind; out of the drop's point its light grows with it
  float mv = fadeOf(awayOf(s.e.x, aA.x, own())) * min(1.0, burstOf(s.e.y, own()));
  // the intro's logo is faint: its light comes up with the sparks that have found it
  float faint = 1.0 - 0.45 * s.f.y * home;
  shade *= 1.0 - hiddenAt(s, aA.y * big) * home * smoothstep(0.0, 0.05, s.j.x) * (1.0 - 0.40 * s.j.z);   // (before they open the word glows through them)
  vec3 col = c * 0.115 * lift * slab * shade * mv * max(q1.w, 0.0) * faint * crowdOf(s, fract(aB.y * 13.7), aB.x) * mix(0.82, 1.0, clamp(big - 1.0, 0.0, 1.0));
  float g = glintOf(aB.x, s.a.x, uGlintP) * shade * min(1.0, mv) * step(1e-6, col.r + col.g + col.b);
  emit(p1, p0, size, col + uHot * g * 1.6, g, 0.0, uMaxStreak * mix(1.0, 0.45, home), 1.0, mix(1.0, 0.2, home));
}`;

// The swarm. aA: random (where in a shape); aB: random (look, timing); aC.xy: a point on the logo's outline.
const SWARM_VS = HEAD + /* glsl */ `
vec4 shape(float s, St st) {
  float t = st.a.x, tr = st.a.y, spin = st.c.z;
  vec4 r = aA;
  if (s < 0.5) {
    // shoal: a flock of sparks that hunts round the logo as one, folding over itself as it turns
    float a = r.x * 5.2 - spin * 2.2, body = 0.25 + 0.75 * sin(PI * r.x);
    vec3 c = vec3(cos(a) * 9.2, 2.6 * sin(a * 2.0 + 0.7) + 0.8 * sin(a * 3.0 + t * 0.3), sin(a) * 7.0);
    float th = r.y * TAU + r.x * 9.0 + t * 0.7, k = 0.25 + 0.95 * r.z;
    vec3 q = vec3(cos(th) * 0.6, sin(th), cos(th + 0.8)) * k * body * (1.5 + 0.6 * sin(r.x * 11.0 - t * 1.1));
    q += 0.7 * body * sin(q.yzx * 2.1 + vec3(0.0, 2.0, 4.0) + t * 0.9 + r.x * 14.0);
    float gaps = 0.5 + 0.5 * sin(r.x * 23.0 + q.y * 1.6 + t * 0.8);
    return vec4(c + q, 0.35 + 1.5 * gaps * gaps);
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
    return vec4(q, sin(k * PI) * 2.2);
  }
  if (s > 4.5 && s < 5.5) {
    // knot: one ribbon tied round the logo, sliding along itself
    float a = r.x * TAU, b = a * 3.0 + spin * 1.2;
    float R = 7.6 + 2.1 * cos(b);
    float edge = r.y * 2.0 - 1.0;
    vec3 q = vec3(cos(a * 2.0 + spin * 0.5) * R * 1.15, sin(b) * 3.0 + edge * 0.55 * cos(a + spin), sin(a * 2.0 + spin * 0.5) * (R + edge * 0.7));
    return vec4(q + (aB.xyz - 0.5) * 0.09, 0.55 + 0.9 * edge * edge * edge * edge);
  }
  if (s > 5.5) {
    // orbits: rings at angles of their own, on each of them two comets chasing each other
    float i = floor(r.x * 7.0), tail = r.y;
    float th = floor(r.z * 2.0) * PI + (mod(i, 2.0) < 0.5 ? 1.0 : -1.0) * (spin * (1.5 + 0.17 * i) - tail * 2.7) + i * 0.9;
    float rad = 6.4 + 0.62 * i + (r.w - 0.5) * 0.34 * (0.25 + tail);
    vec3 q = vec3(cos(th) * rad, (aB.y - 0.5) * 0.30 * (0.25 + tail), sin(th) * rad);
    q.yz = rot(0.5 + i * 0.449) * q.yz;
    q.xz = rot(i * 0.7) * q.xz;
    return vec4(q, 0.25 + 1.9 * (1.0 - tail) * (1.0 - tail));
  }
  // vortex: a spiral tunnel pouring out from behind the logo and past the camera
  float zz = NEAR_Z - mod(r.x * 80.0 - tr * 2.5, 80.0);
  float rad = 6.2 + 1.1 * sin(zz * 0.13 + t * 0.4) + (r.z - 0.5) * 1.4;
  float th = r.y * TAU + zz * 0.11 + spin * 0.6;
  return vec4(cos(th) * rad, sin(th) * rad * 0.8, zz, 1.4 * smoothstep(-50.0, -34.0, zz));
}

// ---- The phoenix's wings ----
// The wing beat at x bars: 1 at the top, on the bar line, down fast, up slowly; smooth all the way round.
float beatOf(float x) { return cos(TAU * x + 0.75 * sin(TAU * x)); }
vec2 along(float a) { return vec2(cos(a), sin(a)); }
// One spark of a wing. Each wing is an arm of three bones with feathers on it: the long flight feathers, from the
// ones that hang down by the body to the ones that fan out from the hand, and two shorter rows that cover their
// roots. A feather is a quill with barbs, and the sparks stream along it, out of the logo, off the tip.
// Returns the place and how far along its feather it is; row, u and heat go out for the colour.
vec4 wingOf(St s, out float u, out float row, out float heat) {
  float side = aA.x < 0.5 ? -1.0 : 1.0;
  float open = s.g.x, fold = s.g.y, bar = s.g.z, t = s.a.x;
  row = aB.x < 0.66 ? 0.0 : aB.x < 0.86 ? 1.0 : aB.x < 0.98 ? 2.0 : 3.0;
  float pair = step(aB.z, 0.36) * uStakes;                    // this spark's is the second pair: higher, behind the first
  float n = row < 0.5 ? 24.0 : row < 1.5 ? 28.0 : 34.0;
  float id = floor(aA.y * n);
  u = row > 2.5 ? aA.y : (id + 0.5) / n;
  float seed = hash11(id * 3.7 + row * 17.0);
  // the arm: shoulder, elbow, hand; the beat runs out along it, each joint a little later than the one before
  float air = 1.0 - fold;
  float b1 = beatOf(bar - 0.02), b2 = beatOf(bar - 0.08), b3 = beatOf(bar - 0.15);
  float a1 = mix(0.86 + 0.18 * b1, 1.12 + 0.02 * b1, fold);
  float a2 = mix(0.56 + 0.19 * b2, 0.02 + 0.03 * b2, fold);
  float a3 = mix(0.46 + 0.27 * b3, -0.92 + 0.04 * b3, fold);
  a1 += pair * air * 0.30; a2 += pair * air * (0.52 - 0.10 * b2); a3 += pair * air * (0.62 - 0.16 * b3);
  float l1 = mix(3.6, 4.6, fold), l2 = mix(4.2, 7.2, fold), l3 = mix(3.6, 4.8, fold);
  // closing before the word: first up and forward over it, then down before it like a cloak, the shoulders together
  float lifts = smoothstep(0.0, 0.5, s.j.x), closes = smoothstep(0.35, 1.0, s.j.x);
  a1 = mix(mix(a1, 1.20 + 0.04 * b1, lifts), 0.40 + 0.03 * b1, closes);
  a2 = mix(mix(a2, 0.80 + 0.05 * b2, lifts), -0.08 + 0.03 * b2, closes);
  a3 = mix(mix(a3, 0.55 + 0.06 * b3, lifts), -0.62 + 0.05 * b3, closes);
  float ring = smoothstep(0.2, 1.0, s.j.y);                  // with the word gone into the wheel the two wings meet in its heart
  vec2 j0 = mix(mix(vec2(1.5, 0.6), vec2(0.25, 1.9), ring), vec2(0.1, 3.4), closes), j1 = j0 + along(a1) * l1 * 1.25, j2 = j1 + along(a2) * l2, j3 = j2 + along(a3) * l3 * 1.15;
  float iu = 1.0 - u;                                        // one curve from the shoulder to the hand
  vec2 arm = j0 * (iu * iu * iu) + j1 * (3.0 * iu * iu * u) + j2 * (3.0 * iu * u * u) + j3 * (u * u * u);
  float z = -1.4 - 1.2 * u - 1.6 * pair;
  vec2 p;
  float v;
  if (row > 2.5) {
    // the arm itself: a rope of fire along the leading edge
    v = 0.0;
    float a = aB.y * TAU + u * 30.0 - t * 3.0;
    p = arm + vec2(cos(a), sin(a)) * 0.16 * (0.4 + aA.z);
    z += sin(a) * 0.2;
    heat = 1.25;
  } else {
    float len = row < 0.5 ? mix(6.0, 7.4, u) : row < 1.5 ? mix(3.4, 4.0, u) : mix(1.5, 1.9, u);
    len = mix(len, row < 0.5 ? 6.4 - 2.2 * u : len, fold) * (0.9 + 0.2 * seed);
    // where it points: across the arm by the body, more and more along it, the last of them fanned out from the hand
    float lie = u < 0.5 ? mix(a1, a2, u * 2.0) : mix(a2, a3, u * 2.0 - 1.0);
    float dirA = lie - mix(1.72, 0.10, smoothstep(0.30, 1.0, u));
    dirA = mix(mix(dirA, mix(-1.72, -1.50, u), fold), mix(-1.48, -1.95, u), closes);
    // sparks stream along it (each barb a line of them), quicker on the downstroke's gust
    float flow = fract(aA.z + t * (0.10 + 0.05 * seed));
    v = flow;
    float w = aA.w * 2.0 - 1.0;
    w = aB.y < 0.12 ? 0.0 : w;                             // the quill
    float lane = fract(flow * 24.0);                       // barbs: lines with a dark gap between them
    float vb = (floor(flow * 24.0) + 0.5 + (lane - 0.5) * 0.35) / 24.0;
    vb = mix(flow, vb, step(0.01, abs(w)));
    float wide = (row < 0.5 ? 0.46 : 0.40) * sqrt(max(0.0, sin(PI * min(1.0, 0.06 + 0.94 * sqrt(vb))))) * mix(1.0, 0.7, fold);
    float s1 = (vb + abs(w) * 0.05) * len;
    float flex = (b3 - b1) * 0.22 * air - 0.10;            // the tips trail behind the beat
    vec2 d = along(dirA + flex * vb * vb * (0.6 + u));
    vec2 nrm = vec2(-d.y, d.x);
    p = arm + d * s1 + nrm * w * wide - nrm * 0.35 * vb * vb;
    z += (row < 0.5 ? 0.0 : row < 1.5 ? 0.35 : 0.6) + 0.12 * mod(id, 2.0) + 0.25 * w * w;
    // towards the tip the feather is flame: it wavers, rises and breaks up
    float tip = vb * vb * (0.35 + 0.65 * vb);
    p += vec2(sin(p.y * 1.7 - t * 4.0 + seed * 9.0), 0.5 + 0.6 * sin(p.x * 1.3 + t * 3.3 + seed * 5.0)) * tip * 0.42 * (0.35 + 0.65 * air);
    z += sin(t * 2.6 + seed * 20.0) * tip * 0.5;
    heat = (row < 0.5 ? mix(0.72, 0.50, vb) : row < 1.5 ? mix(0.95, 0.60, vb) : 1.25) * (w == 0.0 ? 1.7 : 1.0) * (0.75 + 0.5 * seed);
    heat *= smoothstep(0.0, 0.04, flow) * (1.0 - smoothstep(0.86, 1.0, flow));
  }
  heat *= mix(mix(0.22, 1.0, smoothstep(0.02, 0.40, u)), 0.45 + 0.25 * s.j.z * (1.0 - 0.75 * u), closes);        // at the shoulder all the feathers' roots meet: each gives less
  // the whole wing swings to the front as it comes down
  z += 5.6 * lifts;                                          // (closed, they hang before the letters)
  float reach = (p.x - 2.2) * 0.075;
  z += reach * reach * mix(3.0 - 4.5 * b2, 3.0, max(fold, closes));
  // opening: the wing grows out of the logo, the feathers by the body first
  float grown = smoothstep(u * 0.45, u * 0.45 + 0.55, open);
  p = mix(vec2(1.6, 0.0), p, grown);
  heat *= grown;
  p = vec2(1.6, 0.0) + (p - vec2(1.6, 0.0)) * (0.98 + 0.13 * s.i.z);
  return vec4(p.x * side, p.y, z, v);
}

// The rest of the bird, for the logo itself is its body: a breast of streaming fire that joins the wings behind the
// letters, a crown of plumes over it, and a tail, a great fan of feathers laid out over the floor under the letters.
vec4 birdOf(St s, out float u, out float row, out float heat) {
  float open = s.g.x, fold = s.g.y, bar = s.g.z, t = s.a.x;
  float part = (aB.w - 0.82) / 0.18;
  float nod = beatOf(bar - 0.06), up = smoothstep(0.2, 0.95, open) * (1.0 - 0.6 * fold);
  float w = aA.w * 2.0 - 1.0;
  w = aB.y < 0.14 ? 0.0 : w;
  vec3 p;
  row = 0.0; u = 0.5;
  if (part < 0.34) {
    // the breast: a flame between the shoulders, wide at the letters, drawn up to a point; the sparks stream up it
    float h = fract(aA.z + t * (0.16 + 0.16 * aB.x)), across = (aA.y * 2.0 - 1.0) * (0.35 + 0.65 * abs(aA.y * 2.0 - 1.0));
    float wide = 3.0 * (1.0 - h) * sqrt(1.0 - h) * (1.0 + 0.55 * h);
    wide = mix(wide, 2.3 * sqrt(h) * (1.0 - h) * (1.3 - 0.5 * h), smoothstep(0.2, 0.9, s.j.y));   // (with the word gone into the wheel it is a flame, closed at its foot, where the wings meet)
    p = vec3(across * wide + 0.35 * h * sin(h * 7.0 - t * 2.6 + across), -1.0 + h * (6.6 + 0.5 * nod) * up, -2.0 + (1.0 - across * across) * wide * 0.4);
    heat = (0.35 + 0.75 * (1.0 - h)) * smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.75, 1.0, h));
  } else if (part < 0.52) {
    // the crown: nine plumes, fanned out from the top of the breast, that sway with the wings
    float j = floor(aB.x * 9.0) - 4.0, v = fract(aA.z + t * 0.11);
    float a = 0.5 * PI - j * (0.21 + 0.03 * nod) + 0.06 * sin(t * 1.3 + j);
    vec2 d = along(a - j * 0.07 * v * v);
    float len = 5.6 - 0.42 * abs(j);
    p = vec3(vec2(0.0, 1.6) + (d * v * len + vec2(-d.y, d.x) * w * 0.34 * sqrt(max(0.0, sin(PI * min(1.0, 0.05 + 0.95 * v * v))))) * vec2(1.0, up), -2.3 - 0.1 * abs(j));
    heat = (0.95 - 0.35 * v + (w == 0.0 ? 0.6 : 0.0)) * smoothstep(0.25, 0.5, v) * (1.0 - smoothstep(0.9, 1.0, v));
  } else {
    // the tail: thirteen feathers side by side, a bright eye near the end of each
    float j = floor(aB.x * 13.0) - 6.0, v = fract(aA.z + t * 0.06);
    float eye = smoothstep(0.76, 0.86, v) * (1.0 - smoothstep(0.90, 0.99, v));
    float a = (j + w * (0.30 + 0.16 * eye)) * 0.215 * (1.0 - 0.35 * fold);
    float R = (0.6 + 13.5 * v + 0.5 * cos(w * 1.5)) * smoothstep(0.3, 1.0, open);
    p = vec3(sin(a) * R * 1.12, mix(-0.4, FLOOR_Y + 0.10, smoothstep(0.0, 0.26, v)) + 0.10 * sin(v * 11.0 - t * 1.9 + j * 1.7), -2.6 + cos(a) * R * 0.85);
    heat = (0.42 + 1.25 * eye * (1.0 - 0.7 * abs(w)) + (w == 0.0 ? 0.55 : 0.0)) * smoothstep(0.10, 0.35, v) * (1.0 - smoothstep(0.96, 1.0, v));
  }
  p.xy *= vec2(0.95 + 0.12 * s.i.z, part < 0.52 ? 0.95 + 0.12 * s.i.z : 1.0);
  heat *= smoothstep(0.15, 0.75, open);
  if (part < 0.52) heat *= (1.0 - smoothstep(0.1, 0.7, s.j.x)) * (part < 0.34 ? 1.0 : 1.0 - smoothstep(0.2, 0.8, s.j.y));   // the crown stands behind the letters, not alone
  return vec4(p, 0.5);
}

// The drop's debris: thrown out of the point at speeds of their own, slowed by the air, hanging, then raining down.
vec4 debrisOf(St s) {
  float t = s.c.w;
  float z = 1.0 - 2.0 * aA.x, rr = sqrt(max(0.0, 1.0 - z * z)), a = aA.y * TAU;
  vec3 d = vec3(cos(a) * rr * 1.25, sin(a) * rr * 0.9 + 0.18, z);
  float v0 = 6.0 + 46.0 * aB.z * aB.z;
  vec3 p = d * (0.3 + v0 / 2.1 * (1.0 - exp(-2.1 * t)));
  p += 0.7 * sin(p.yzx * 0.6 + vec3(0.0, 2.0, 4.0) + s.a.x * 0.8) * min(1.0, t * 0.7);
  float fall = min(t, 12.0);
  p.y -= 0.16 * fall * fall * (0.4 + aB.w);
  p.y = max(p.y, FLOOR_Y + 0.02 + 0.3 * aA.w * aA.w);
  return vec4(p, (0.35 + 2.4 * exp(-t * 1.1)) * (0.7 + 0.3 * sin(s.a.x * (3.0 + 5.0 * aB.x) + aB.y * 40.0)));
}

// The outro's loose ash, coming down like snow, swaying, some of it still aglow.
vec4 snowOf(St s) {
  float k = fract(aA.y - s.a.x * (0.028 + 0.030 * aB.x));
  vec3 p = vec3((aA.x - 0.5) * 52.0, FLOOR_Y + k * 17.0, 13.0 - aA.z * 36.0);
  p.xz += vec2(sin(s.a.x * 0.5 + aB.y * 40.0 + k * 9.0), cos(s.a.x * 0.42 + aB.x * 40.0 + k * 7.0)) * (0.4 + 0.5 * aB.z);
  float glow = step(0.86, aB.y);
  return vec4(p, smoothstep(0.0, 0.04, k) * (1.0 - smoothstep(0.85, 1.0, k)) * (1.5 + 2.4 * glow * (0.5 + 0.5 * sin(s.a.x * 1.7 + aA.x * 90.0))));
}

float own() { return fract(aB.w * 5.37 + aA.w * 3.11); }   // the spark's random for its own move
// How much of it is the phoenix's: the feathers by the body gather first
float wingShare(St s, float r, float r2) { return smoothstep(r * 0.4, r * 0.4 + 0.6, min(1.0, s.g.x * 1.6))
                                        * (1.0 - smoothstep(0.08 + r2 * 1.05, 0.38 + r2 * 1.05, s.i.w)); }
vec4 swarmPos(St s, out vec4 look) {                          // look: wing share, along the arm, row, heat
  look = vec4(0.0);
  s.f.x = min(1.0, s.f.x * (2.0 + 0.9 * s.f.y));             // the swarm goes on the wind before the letters do; in the intro it comes after them
  float size = mix(1.0, 1.75, clamp((s.e.z - 1.0) / ${(BIG - 1).toFixed(2)}, 0.0, 1.0));   // round the big logo its shapes are bigger
  float wing = s.g.x > 0.0 ? wingShare(s, fract(aB.z * 3.3), fract(aB.z * 7.1)) : 0.0;
  vec4 P = vec4(0.0);
  if (wing < 1.0) {
    P = shape(s.c.x, s);
    if (s.b.y > 0.0) {
      // morphing: each spark leaves at its own moment and arcs out on its way to the next shape
      float m = smoothstep(aB.w * 0.5, aB.w * 0.5 + 0.5, s.b.y);
      vec4 Q = shape(s.c.y, s);
      P = mix(P, Q, m);
      P.xyz += unit(aB.xyz - 0.5 + vec3(0.0, 0.0, 0.01)) * sin(m * PI) * 2.4;
    }
    vec3 p = P.xyz * (1.0 + s.b.z * 0.07) * size;
    float d = length(p);
    vec3 o = p / max(d, 0.5);
    p += o * shock(d, s, 0.7, 1.0) * 0.7;
    p += vec3(sin(s.a.x * 0.9 + aB.x * 40.0), cos(s.a.x * 0.7 + aB.y * 40.0), 0.0) * 0.04;
    P.xyz = p;
    if (s.f.x > 0.0) {
      float g = ashOf(s, aC.x, own());
      vec4 q = cloudOf(aA.yzwx, s);
      P = vec4(toCloud(p, q.xyz, g, aB.yzx, s.a.x), mix(P.w, q.w, g));
    }
    if (s.f.z > 0.0) P = mix(P, stormOf(vec4(aA.xyz, aB.y), aB.x, s), caughtOf(s, aB.z));
    if (s.h.w > 0.0) P = mix(P, snowOf(s), smoothstep(aB.z * 0.6, aB.z * 0.6 + 0.4, s.h.w));
    if (s.g.w > 0.0) P = mix(P, debrisOf(s), smoothstep(aB.w * 0.6, aB.w * 0.6 + 0.4, s.g.w));
  }
  if (wing > 0.0) {
    float u, row, heat;
    vec4 q;
    if (aB.w < 0.82) q = wingOf(s, u, row, heat); else q = birdOf(s, u, row, heat);
    float beat = 0.8 + 0.35 * uBeat + 1.3 * exp(-sq((u * 0.7 + q.w * 0.5 - fract(s.g.z) * 2.2) * 3.2)) * (1.0 - s.g.y);   // each downstroke sends light out along the feathers
    P = mix(P, vec4(q.xyz, heat * beat), wing * wing * (3.0 - 2.0 * wing));
    look = vec4(wing, u, row, q.w);
  }
  // its own move: the wind takes it off with the logo (in the order of the logo's outline point it carries), or
  // the burst throws it out of the point
  P.xyz += windOf(awayOf(s.e.x, aC.x, own()), aB.yzx, s.a.x);
  P.xyz *= burstOf(s.e.y, own());
  return P;
}
void main() {
  St s = now(), s0 = ago();
  vec4 look, look0;
  vec4 q1 = swarmPos(s, look);
  float free = 1.0 - max(max(max(s.f.x, s.g.w), look.x), s.h.w);   // simply circling the logo
  vec4 q0 = swarmPos(s0, look0);
  float comet = step(0.986, aB.w) * smoothstep(0.55, 1.0, free);   // its tail draws in as it leaves the swarm
  if (comet > 0.0) {
    s0 = s; s0.a.y -= 0.5; s0.c.z -= 0.3;
    vec4 far = swarmPos(s0, look0);
    q0.xyz = mix(q0.xyz, dot(far.xyz - q1.xyz, far.xyz - q1.xyz) < 36.0 ? far.xyz : q1.xyz, comet);
  }
  float big = step(0.97, aB.z);
  float size = (0.011 + 0.014 * aB.y) * (1.0 + 2.0 * big + 0.8 * comet) * mix(1.0, 1.4, look.x);
  // colour by depth: sparks in front of the logo run hot, those behind it cool
  float dz = clamp(q1.z / 9.0 + 0.5, 0.0, 1.0);
  vec3 c = mix(uSwB, uSwA, dz * 0.7 + aB.x * 0.3);
  c = mix(c, uHot, step(0.93, aB.x) * 0.85 * (1.0 - s.h.w));
  c = mix(c, mix(uFireC, uFireB, smoothstep(0.7, 2.0, q1.w)), s.h.w);
  // the storm heats up as it tightens; the drop's debris is hot and cools; the wings burn from white at the quill
  // to the deep colour at the tips
  float T = s.f.z * s.f.w;
  c = mix(c, mix(uFireB, uFireA, T * T * (aB.x < 0.66 ? 1.0 : 0.25)), s.f.z * (0.8 + 0.2 * s.f.w));
  c = mix(c, mix(uFireB, uFireA, exp(-s.c.w * 0.8)), s.g.w * 0.9);
  float hot = clamp(q1.w, 0.0, 1.0);
  vec3 cw = mix(mix(uFireC, uFireB, smoothstep(0.05, 0.45, hot)), uFireA, smoothstep(0.75, 1.7, q1.w) * 0.75);
  c = mix(c, cw, look.x);
  float mv = fadeOf(awayOf(s.e.x, aC.x, own())) * min(1.0, burstOf(s.e.y, own()));   // its own move's light
  mv *= mix(1.0, smoothstep(-0.10, 0.0, uFill * 1.1 - 0.1 - fract(aB.x * 29.3)), free);   // the groove's swarm fills up
  float b = 0.085 * (1.0 + 2.0 * s.f.x * (1.0 - look.x)) * (1.0 - 0.72 * s.f.x * s.f.y) * clamp(q1.w, 0.0, 3.0) * (0.6 + 0.45 * uBeat * uInt + 0.25 * uKickG) * (1.0 + 2.2 * comet + 0.6 * big) * mv;
  b *= crowdOf(s, fract(aB.x * 13.7), aB.x);
  b *= mix(1.0, 2.7, look.x) * mix(1.0, 0.7 - 0.25 * s.i.w, s.g.y * look.x);   // folded, the wings are embers too
  float g = glintOf(aB.y, s.a.x, uGlintP * 2.0) * step(0.2, q1.w) * min(1.0, mv) * step(1e-6, b);
  emit(q1.xyz, q0.xyz, size, c * b + uHot * g * 1.4, g, comet, uMaxStreak * (1.0 + 4.0 * comet) * (1.0 - 0.65 * look.x), 0.5, 1.0);
}`;

// Embers: sparks that peel off the letters' edges, rise and swirl away, cooling as they go; when the logo is on fire
// they are its flames' sparks, quicker and higher. Same attributes as the logo's sparks (a wall point, random, normal).
const EMBER_VS = HEAD + /* glsl */ `
float own() { return fract(aB.y * 5.37 + aC.w * 3.11); }   // the ember's random for its own move
vec3 emberPos(St s, out float age) {
  float life = 2.4 + 2.2 * aB.x;
  age = fract(s.a.x / life + aB.y);
  float t = age * life;
  float fire = s.e.w, big = s.e.z;
  vec3 p = (aA.xyz + aC.xyz * 0.03) * vec3(big, big, 0.75 + 0.25 * big) + vec3(0.0, s.b.w, 0.0);
  vec3 v = aC.xyz * 0.3 + vec3(0.0, 0.5, -0.3) * (0.5 + 0.9 * aB.z);
  v += vec3(0.0, 1.0 + 2.6 * aB.z * aB.z, 0.5 * (aB.w - 0.4)) * fire;
  p += v * t;
  float curl = age * age * 1.1 + fire * age * 0.9;
  p += vec3(sin(t * 1.3 + aB.w * 30.0 + p.y * 0.5 * fire), sin(t * 1.1 + aB.z * 25.0), cos(t * 0.9 + aB.x * 20.0 + p.y * 0.4 * fire)) * curl;
  vec3 o = unit(p - vec3(0.0, 0.0, -1.0));
  p += o * s.a.z * 1.4 * (0.3 + age);
  // its own move: it goes with the wall it rose from (on the wind, or out of the drop's point)
  p += windOf(awayOf(s.e.x, aA.x, own()), aB.wxz, s.a.x);
  return p * burstOf(s.e.y, own());
}
void main() {
  St s = now();
  float age, age0;
  vec3 p1 = emberPos(s, age);
  vec3 p0 = emberPos(ago(), age0);
  if (age0 > age) p0 = p1;                      // reborn: no streak back from where it died
  float fire = s.e.w, coal = s.h.w;
  float share = mix(0.4, 0.55 + 0.45 * s.i.z, fire) * (1.0 - 0.65 * coal);    // how many of them there are
  float fade = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.45, 1.0, age)) * step(aC.w, share)
             * fadeOf(awayOf(s.e.x, aA.x, own())) * min(1.0, burstOf(s.e.y, own()))
             * (1.0 - smoothstep(0.0, 0.3, max(ashOf(s, aA.x, own()), wheelShare(s, aA.x, own()))))
             * (1.0 - hiddenAt(s, aA.y * s.e.z) * smoothstep(0.0, 0.05, s.j.x));
  vec3 c = mix(uHot, mix(uLogoB, uSwB, 0.5), smoothstep(0.0, 0.5, age));
  c = mix(c, mix(mix(uFireA, uFireB, smoothstep(0.0, 0.25, age)), uFireC, smoothstep(0.35, 0.9, age)), max(fire, coal));
  float plume = 0.5 + 0.5 * sin(p1.x * 0.9 + 1.4 * sin(p1.y * 0.55 - s.a.x * 1.7) + s.a.x * 0.3) * sin(p1.y * 0.7 - s.a.x * 2.3 + p1.x * 0.31);
  fade *= mix(1.0, 0.12 + 1.5 * plume * plume, fire * smoothstep(0.05, 0.25, age));
  float b = 0.28 * fade * (0.7 + 0.5 * uBeat * uInt + 0.4 * uHigh) * (1.0 + 0.5 * fire);
  emit(p1, p0, 0.016 * (1.0 - 0.6 * age) * (0.6 + 0.8 * aB.w) * (1.0 + 0.9 * fire), c * b, 0.0, 0.0, uMaxStreak, 1.0, 1.0);
}`;

// The blast: on the bar's first kick, a ring of sparks thrown out round the logo. aA, aB: random.
const BLAST_VS = HEAD + /* glsl */ `
// an ellipse just outside the logo's outline, growing from there
vec3 blastPos(float R, St s) {
  float a = aA.x * TAU;
  float k = R * (0.25 + 1.5 * aB.x * aB.x + 0.35 * sin(a * 3.0 + s.c.z * 9.0) * aB.y);
  return vec3(cos(a) * (5.9 * s.e.z + k), sin(a) * (1.75 * s.e.z + k * 0.7), (aB.y - 0.5) * 0.3 * (1.0 + R * 0.1) - 0.3)
         * burstOf(s.e.y, aB.z);                 // its own move: out of the drop's point with the rest
}
void main() {
  St s = now(), s0 = ago();
  float R1 = s.d.z * 0.85, R0 = s0.d.z * 0.85;
  float A = s.d.w;
  vec3 p1 = blastPos(R1, s);
  vec3 p0 = blastPos(R0, s0);
  if (R0 > R1) p0 = p1;                         // a new kick restarts the ring: no streak back across the screen
  // (as the logo comes apart its ring goes out with it)
  float b = A * A * exp(-R1 * 0.26) * smoothstep(0.0, 0.6, R1) * 0.55 * step(aB.w, 0.55) * (1.0 - s.e.x) * sq(max(0.0, 1.0 - 1.6 * s.f.x)) * min(1.0, burstOf(s.e.y, aB.z));
  vec3 c = mix(mix(uHot, uLogoB, aB.z * 0.7), uFireB, s.e.w * 0.7);
  emit(p1, p0, 0.016 + 0.01 * aB.w, c * b, 0.0, 0.0, uMaxStreak * 1.4, 0.6, 1.0);
}`;

// Dust and motes in a box round the camera's path, streaming past with the journey. aA: where; aB: random.
const DUST_VS = HEAD + /* glsl */ `
vec3 dustPos(St s) {
  float z = NEAR_Z - mod(aA.z * 64.0 - s.a.y * 2.0, 64.0);
  return vec3((aA.x - 0.5) * 64.0 + sin(s.a.x * 0.3 + aB.x * 20.0) * 0.5,
              -6.0 + aA.y * 22.0 + cos(s.a.x * 0.25 + aB.y * 20.0) * 0.4, z);
}
void main() {
  St s = now();
  vec3 p1 = dustPos(s);
  vec3 p0 = dustPos(ago());
  float mote = step(0.955, aB.z);
  float size = (0.012 + 0.016 * aB.y) * (1.0 + 4.0 * mote);
  // (out of the burst it comes back behind the front)
  float fade = smoothstep(-34.0, -22.0, p1.z) * revealOf(length(p1), s.e.y);
  vec3 c = mix(uSwB, uSwA, aB.x) * (0.07 + 0.22 * mote) * fade * (0.8 + 0.3 * uBeat * uInt);
  float g = glintOf(aB.w, s.a.x, uGlintP * 3.0) * fade;
  emit(p1, p0, size, c + uHot * g * 0.3, g, 0.0, uMaxStreak * 1.5, 1.5, 1.0);
}`;

// The floor: a jittered grid of dots that scrolls with the journey, swells with the bass and carries a ring out
// from under the logo on every kick. aA.xy: grid place (0..1).
const FLOOR_VS = HEAD + /* glsl */ `
vec3 floorPos(St s, out float ring) {
  float z = NEAR_Z - mod(aA.y * 64.0 - s.a.y * 2.0, 64.0);
  vec3 p = vec3((aA.x - 0.5) * 96.0, FLOOR_Y, z);
  float r = length(p.xz);
  p.y += 0.2 * (0.35 + uBass) * sin(r * 0.7 - s.a.x * 2.4) * exp(-r * 0.035);
  ring = shock(r, s, 0.45, 1.3);
  p.y += ring * 0.5;
  return p;
}
void main() {
  St s = now();
  float ring, ring0;
  vec3 p1 = floorPos(s, ring);
  vec3 p0 = floorPos(ago(), ring0);
  float dist = length(p1 - cameraPosition);
  float fog = exp(-dist * 0.035) * smoothstep(-34.0, -22.0, p1.z);
  vec3 c = mix(uSwB, uLogoA, min(1.0, ring)) * (0.12 + 2.2 * ring) * fog * (0.85 + 0.3 * uBeat * uInt)
          * (0.3 + 0.7 * clamp(uInt, 0.0, 1.0));
  // the storm's pull bends it in towards the middle; the fire lights it from under the logo; in the cloud it is gone
  float r = length(p1.xz);
  float lit = exp(-sq(p1.x * 0.085) - sq(p1.z * 0.14));
  c += mix(uFireC, uFireB, lit) * lit * fog * (s.e.w * (0.9 + 0.7 * uKickG) + s.h.w * (0.35 + 0.6 * uKickG));
  c += mix(uFireB, uFireA, lit) * exp(-r * 0.22) * fog * s.f.z * s.f.w * 1.2;
  c *= 1.0 - s.f.x * (1.0 - 0.6 * s.f.z * s.f.w);
  // its own move: out of the burst it comes back behind the front, a ring of light running out on it
  float pt = s.e.y;
  c = c * revealOf(r, pt) + uLogoA * fog * pt * 0.9 * exp(-sq((r - 80.0 * (1.0 - pt * pt * pt)) * 0.3));
  emit(p1, p0, 0.02 + 0.01 * aB.x, c, 0.0, 0.0, uMaxStreak * 0.2, 0.6, 0.5);
}`;

// Firebirds: once the peak has gone on for a while, small birds of sparks come flying round the phoenix in wedges of
// seven, beating their wings twice a bar. aA: which bird, where in it; aB: random.
const BIRD_VS = HEAD + /* glsl */ `
uniform float uFlock;          // how much of the flock has come
vec3 pathOf(vec4 h, float a) {
  float R = 15.0 + 8.0 * h.x;
  return vec3(cos(a) * R * 1.3, 10.0 + 6.0 * h.y + 1.7 * sin(a * 2.0 + h.z * 20.0), sin(a) * R * 0.4 - 24.0);
}
vec4 birdPos(St s) {
  float id = floor(aA.x * 28.0), wedge = floor(id / 7.0), j = id - wedge * 7.0;
  vec4 h = vec4(hash11(wedge * 3.1 + 1.0), hash11(wedge * 5.7 + 2.0), hash11(wedge * 9.3 + 3.0), hash11(id * 1.7 + 4.0));
  float way = h.z < 0.35 ? -1.0 : 1.0;
  float rank = floor((j + 1.0) * 0.5), flank = mod(j, 2.0) < 0.5 ? 1.0 : -1.0;
  float a = way * (s.a.x * (0.30 + 0.12 * h.x) - rank * 0.17 - 0.03 * h.w) + (wedge + 0.4 * h.y) * 1.571;
  vec3 c = pathOf(h, a);
  vec3 fwd = unit(pathOf(h, a + 0.03 * way) - c);
  vec3 right = unit(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  vec3 place = right * flank * rank * 1.5 + vec3(0.0, (h.w - 0.5) * 1.7 - rank * 0.25, 0.0);
  c += place;
  vec3 p;
  float light;
  if (aA.y > 0.66) {                                  // the fire it trails
    float k = aA.z;
    p = pathOf(h, a - way * (0.03 + k * 0.42)) + place;
    p += vec3(sin(s.a.x * 1.3 + k * 3.0 + h.w * 30.0), cos(s.a.x * 1.1 + k * 3.5), 0.0) * k * 0.2 + (aB.xyz - 0.5) * (0.10 + k * 1.1);
    light = 0.36 * (1.0 - k) * (1.0 - k);
  } else {
    float w = aA.y / 0.33 - 1.0, aw = abs(w), chord = aA.z;
    float flap = sin(TAU * (s.g.z * 2.0 - rank * 0.07 + h.w * 0.2));
    p = c + right * w * (1.15 - 0.12 * flap * flap) + fwd * (0.42 * (1.0 - aw) - 0.55 * aw * aw - chord * 0.5 * (1.0 - 0.75 * aw))
          + up * (flap * (0.75 * aw * aw + 0.12 * aw) + 0.22 * sin(aw * 3.0) - 0.05);
    light = 1.0 - 0.55 * chord + 0.6 * exp(-aw * 9.0);
  }
  float come = smoothstep(wedge * 0.2, wedge * 0.2 + 0.4, uFlock);
  p += windOf(awayOf(s.e.x, 10.0 * (h.w - 0.5), aB.w), aB.yzx, s.a.x);
  return vec4(p * burstOf(s.e.y, aB.w), light * come * fadeOf(awayOf(s.e.x, 10.0 * (h.w - 0.5), aB.w)));
}
void main() {
  vec4 q1 = birdPos(now());
  vec3 p0 = birdPos(ago()).xyz;
  vec3 c = mix(uFireC * 1.6, uFireB, clamp(q1.w, 0.0, 1.0));
  emit(q1.xyz, p0, 0.026 * (0.7 + 0.6 * aB.y), c * 0.40 * q1.w, 0.0, 0.0, uMaxStreak * 0.25, 0.0, 1.0);
}`;

// The breakdown's big soft lights, floating among the ash. aA: where; aB: random.
const ORB_VS = GLSL_COMMON + /* glsl */ `
uniform vec4 uOrb;        // how much of them there is, the wind, the clock, the voice
uniform vec3 uFireA, uFireB, uFireC, uSwA;
uniform float uRise;
attribute vec4 aA, aB, aC;
varying vec3 vCol;
varying vec2 vP;
varying float vSoft;
void main() {
  float t = uOrb.z;
  float k = fract(aA.x + uOrb.y * (0.25 + 0.3 * aB.x) / 52.0);
  vec3 p = vec3(k * 52.0 - 26.0, (aA.y - 0.45) * 18.0 + 0.9 * sin(t * (0.21 + 0.2 * aB.y) + aB.z * 30.0), aA.z * 34.0 - 28.0);
  p.y += uRise * (2.0 + 4.0 * aB.y);                             // they rise with us, over the sea of ash
  p.x += 0.8 * sin(t * 0.17 + aB.y * 20.0);
  vec4 c = projectionMatrix * viewMatrix * vec4(p, 1.0);
  float big = aB.x * aB.x;
  float giant = step(aB.w, 0.055);                               // a few are truly big, and all glow
  float r = 0.28 + 1.5 * big * big + 0.25 * aB.y + 3.2 * giant;
  float px = min(r * projectionMatrix[1][1] / max(c.w, 0.5), 0.34 + 0.6 * giant);   // in half frame heights
  float near = smoothstep(1.2, 6.0, c.w);
  float breath = 0.55 + 0.45 * sin(t * (0.35 + 0.5 * aB.w) + aB.z * 50.0);
  float b = uOrb.x * near * breath * smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.88, 1.0, k)) * (0.9 + 1.1 * uOrb.w * step(0.5, aB.w));
  b *= 0.16 * mix(1.0, 0.35, smoothstep(0.05, 0.34, px)) * (1.0 + 0.9 * giant) * (1.0 - smoothstep(20.0, 40.0, c.w) * 0.7);
  if (c.w < 0.6 || b < 1e-5) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vCol = vec3(0.0); vP = vec2(0.0); vSoft = 0.0; return; }
  gl_Position = vec4(c.xy + position.xy * px * c.w * vec2(uRes.y / uRes.x, 1.0), c.zw);
  vP = position.xy;
  vSoft = aB.w >= 0.8 || giant > 0.5 ? 1.0 : aB.z;                            // the brightest are glows, not discs
  vec3 col = aB.w < 0.45 ? uFireB : aB.w < 0.8 ? uSwA : mix(uFireA, uFireB, 0.6);
  vCol = mix(col, uFireC, 0.25 * aB.y) * b;
}`;
const ORB_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vP;
varying float vSoft;
void main() {
  float d = length(vP);
  // some are lens discs with a faint rim, some only a glow
  float disc = (1.0 - smoothstep(0.62, 0.95, d)) * (0.45 + 0.35 * smoothstep(0.35, 0.82, d) + 0.25 * exp(-d * d * 9.0));
  float glow = exp(-d * d * 4.5) * (1.0 - smoothstep(0.8, 1.0, d)) * 1.1;
  gl_FragColor = vec4(vCol * mix(disc, glow, smoothstep(0.45, 0.6, vSoft)), 1.0);
}`;

// Noise for the pictures behind the sparks (sky, fire, coal): value noise, 2D and 3D.
const NOISE = /* glsl */ `
float vn2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(i, vec3(1.0, 57.0, 113.0));
  return mix(mix(mix(hash11(n), hash11(n + 1.0), f.x), mix(hash11(n + 57.0), hash11(n + 58.0), f.x), f.y),
             mix(mix(hash11(n + 113.0), hash11(n + 114.0), f.x), mix(hash11(n + 170.0), hash11(n + 171.0), f.x), f.y), f.z);
}
`;

// Behind everything: a dark sky with a nebula, a glow along the horizon and light shafts from behind the logo; mist in
// the cloud of ash, smoke lit by the fire, the storm's burning heart and the light of the drop's burst.
const SKY_VS = 'varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.999, 1.0); }';
const SKY_FS = GLSL_COMMON + NOISE + /* glsl */ `
uniform mat4 uInvProj, uCamWorld;
uniform vec2 uLogoScr;
uniform vec3 uSkyA, uSkyB, uFireA, uFireB, uFireC;
uniform float uShaft, uClock;
uniform vec4 uAir;       // mist of the breakdown, smoke of the fire, the storm's heart, the burst
uniform float uHush, uRise, uRage, uDawn;
varying vec2 vNdc;
float sq1(float x) { return x * x; }
float sq2(vec3 v) { return dot(v, v); }
void main() {
  vec4 v = uInvProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize((uCamWorld * vec4(v.xyz / v.w, 0.0)).xyz);
  float h = dir.y;
  float floating = 1.0 - max(uAir.x, min(1.0, uAir.z * 6.0));      // no horizon in the cloud or in the storm
  vec3 col = uSkyB * 0.005;
  // the horizon: a thin bright line in a wide haze
  col += uSkyB * (exp(-abs(h) * 40.0) * 0.022 + exp(-abs(h) * 7.0) * 0.018) * floating * (1.0 + 0.35 * uBeat * uInt);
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
  // mist: banks of it all round, a soft light somewhere above
  if (uAir.x > 0.0) {
    vec3 mp = dir * 1.7 + vec3(uClock * 0.035, -uClock * 0.012, 0.0);
    float m = vn(mp + 1.4 * vn(mp * 1.3 + 4.0)) * 0.6 + vn(mp * 2.7 + 9.0) * 0.4;
    float up = exp(-sq2(dir - normalize(vec3(-0.35, 0.55, -0.75))) * 1.6);
    col += (mix(uFireC, uFireB, m) * m * m * 0.045 + uFireB * up * 0.022 * m * m + uFireA * up * up * up * 0.006) * uAir.x;
    // risen out of it: a great soft light over the far edge of the sea
    float far = sq2(dir - normalize(vec3(0.0, 0.02 + 0.10 * uDawn, -1.0)));
    col += (uFireB * (0.050 * exp(-far * 5.0) + 0.09 * exp(-far * 32.0)) + uFireA * 0.10 * exp(-far * 160.0)) * uRise * uAir.x * (0.75 + 0.5 * m) * (0.35 + 1.0 * uDawn);
  }
  // smoke over the fire, lit from below
  if (uAir.y > 0.0) {
    vec2 sp = vec2(q.x * 1.6, q.y * 1.1 - uClock * 0.16);
    float w = vn2(sp * 1.3 + 3.0);
    float sm = vn2(sp * 1.9 + vec2(w * 1.6, -uClock * 0.1)) * 0.6 + vn2(sp * 4.3 + vec2(-w * 2.0, -uClock * 0.21)) * 0.4;
    float light = exp(-sq1(q.x * mix(0.85, 0.5, uRage)) - sq1((q.y - 0.12) * mix(1.4, 0.7, uRage)));   // it climbs as the phoenix grows
    col += mix(uFireC, uFireB, sm * light) * sm * sm * light * uAir.y * (0.11 + 0.07 * uBeat + 0.10 * uRage);
  }
  // the storm's heart: a point of light with rays, beating
  if (uAir.z > 0.0) {
    float T = uAir.z, there = smoothstep(0.0, 0.18, T);
    float pulse = 0.75 + 0.5 * exp(-uPhase * 4.0);
    float core = exp(-l * l * mix(18.0, 260.0, T)) * (0.25 * there + 3.2 * T * T) + exp(-l * mix(5.0, 7.5, T)) * 0.42 * T;
    float spike = exp(-abs(q.y) * 90.0) * exp(-abs(q.x) * mix(6.0, 3.0, T)) * T * T * 0.4;
    float fan = pow(vn(vec3(dq * 5.0, uClock * 0.5)), 4.0) * exp(-l * 2.4) * T * 1.1;
    col *= 1.0 - 0.7 * uHush;
    core *= 1.0 - 0.8 * uHush * smoothstep(0.0, 0.10, l);
    col += (mix(uFireB, uFireA, min(1.0, core * 1.3)) * core + uFireA * spike * (1.0 - 0.6 * uHush) + uFireB * fan * (1.0 - uHush)) * mix(pulse, 1.0, uHush);
  }
  // the burst: one great light, white in the middle, burning out through the fire's colours
  if (uAir.w > 0.0) {
    float fan = pow(vn(vec3(q / max(l, 1e-4) * 6.0, 3.0)), 2.0);
    float g = uAir.w * (3.4 * exp(-l * 3.2) + 2.2 * fan * exp(-l * 1.35));
    col += mix(mix(uFireC * 1.8, uFireB, smoothstep(0.06, 0.55, g)), uFireA, smoothstep(0.7, 1.8, g)) * g;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

// A soft copy of the logo glowing behind the sparks (the shared logo texture, blurred by its mipmaps), and its flames.
// vP: the place in the logo's own units (the letters reach from -5 to 5 across and from -1 to 1 up).
const CARD_VS = 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const CARD_FS = GLSL_COMMON + FIRE_AT + /* glsl */ `
uniform vec3 uGlowCol, uFireA, uFireB, uFireC;
uniform float uGlow;
uniform float uFlame;     // how much fire
uniform vec2 uHidden;     // the wings closed before the word: the height from which on it is hidden (the letters' own units), and whether at all
varying vec2 vP;
// one blurred tap of the logo's glow (or, sharp, of the logo itself), fading out just past the texture's edges (the A
// and the X touch them, and the clamped edge column would otherwise smear sideways to the card's ends)
float tap(vec2 p, float bias) {
  vec2 uv = vec2(p.x * 0.1 + 0.5, p.y * 0.4 + 0.5);
  vec2 inb = smoothstep(vec2(-0.08), vec2(0.0), uv) * (1.0 - smoothstep(vec2(1.0), vec2(1.08), uv));
  return texture2D(uLogo, uv, bias).g * inb.x * inb.y;
}
void main() {
  vec2 p = vP;
  vec3 col = vec3(0.0);
  vec2 e = 1.0 - smoothstep(vec2(6.0, 1.6), vec2(8.0, 2.5), abs(p));
  if (uGlow > 0.0 && e.x * e.y > 0.0) {
    float g = tap(p, 2.0) * 0.5;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec2 o = vec2(cos(a), sin(a)) * 0.34;
      g += (tap(p + o, 3.0) + tap(p + o * 2.2, 4.0)) * 0.11;
    }
    col += uGlowCol * g * uGlow * e.x * e.y;
  }
  if (uFlame > 0.0) {
    // the flames that stand on the letters (fire.ts), in the fire's own colours; where flames lie over each other it is white
    float h = fireAt(p * 0.2, max(fwidth(vP.x), fwidth(vP.y)) * 0.2) * uFlame;
    float hot = 1.0 - exp(-h * 1.15);
    vec3 fc = mix(mix(uFireC * 1.4, uFireB, smoothstep(0.02, 0.36, hot)), uFireA, smoothstep(0.48, 0.95, hot) * 0.85);
    col += fc * hot * (1.22 - 0.34 * uBeat * uInt);         // (on the beat the page's bloom lifts it: it gives that back, or it would flash)
  }
  gl_FragColor = vec4(col * (1.0 - smoothstep(uHidden.x - 0.6, uHidden.x + 0.6, p.y) * uHidden.y), 1.0);
}`;

// The letters' body: a dark, solid face just behind the front sparks, so that nothing behind the logo shines through
// it (it writes depth). It burns away along the wind's front as the logo turns to ash, with a glowing edge, like
// paper; on fire and burnt down it is coal, with light in its cracks.
const BODY_FS = GLSL_COMMON + NOISE + /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uFireA, uFireB, uFireC;
uniform float uClock, uCoal;
uniform vec2 uHidden;     // (as in the flames)
uniform vec4 uBody;       // burnt away (the ash's share), in what order, the coal's glow, the fire
varying vec2 vP;
// blocks of about one unit: how far this place is from the split between its own block and the next
float splitAt(vec2 p) {
  vec2 n = floor(p), f = p - n, to = vec2(0.0);
  float near = 9.0, d = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), r = g + 0.15 + 0.7 * vec2(hash21(n + g), hash21(n + g + 31.7)) - f;
    if (dot(r, r) < near) { near = dot(r, r); to = r; }
  }
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), r = g + 0.15 + 0.7 * vec2(hash21(n + g), hash21(n + g + 31.7)) - f, across = r - to;
    if (dot(across, across) > 1e-5) d = min(d, dot(0.5 * (to + r), across) / length(across));
  }
  return max(d, 0.0);
}
void main() {
  vec2 uv = vec2(vP.x * 0.1 + 0.5, vP.y * 0.4 + 0.5);
  float d = (texture2D(uSdf, uv).r - 0.5) * 2.5;          // logo units from the outline, negative inside
  if (d > 0.0) discard;
  float grain = vn2(vP * 3.1) * 0.5 + vn2(vP * 8.3 + 4.0) * 0.32 + vn2(vP * 21.0 + 9.0) * 0.18;
  float o = clamp(mix(0.3 * grain + 0.7 * (0.5 - vP.x * 0.1), grain, uBody.y), 0.0, 1.0) * 0.7;
  float left = o + 0.08 - uBody.x * 1.12;                 // how long this place still has
  if (left < 0.0) discard;
  float hidden = smoothstep(uHidden.x - 0.6, uHidden.x + 0.6, vP.y) * uHidden.y;
  if (hidden > 0.35 + 0.6 * grain) discard;               // (nor does its black shape stand behind the closed wings)
  float edge = exp(-left * 42.0) * smoothstep(0.0, 0.08, uBody.x);
  // cracks: wood that chars splits into blocks, and those into smaller ones; the light in a split comes and goes along it
  vec2 bent = vP + 0.10 * (vec2(vn2(vP * 4.0), vn2(vP * 4.0 + 7.0)) - 0.5) + 0.03 * (vec2(vn2(vP * 15.0), vn2(vP * 15.0 + 7.0)) - 0.5);
  float c1 = splitAt(bent * vec2(2.6, 3.4)), c2 = splitAt(bent * vec2(6.8, 8.2) + 5.0);
  float crack = exp(-c1 * (16.0 + 26.0 * grain)) * (0.45 + 1.1 * vn2(vP * 2.3 + 11.0)) + 0.45 * exp(-c2 * 20.0) * smoothstep(0.35, 0.65, vn2(vP * 1.9 + 3.0));
  float heat = vn2(vP * vec2(0.55, 1.1) + vec2(uClock * 0.10, -uClock * 0.16));
  float glow = (crack * (0.25 + 1.5 * heat * heat) + 0.10 * heat) * uBody.z;
  // on fire it is hot from its edges inwards; burnt down whole patches of it glow, go to ash and light up again
  float rim = exp(d * 7.0), patchy = vn2(vP * vec2(0.8, 1.3) + vec2(-uClock * 0.11, uClock * 0.07)) * 0.65 + grain * 0.35;
  glow += uBody.w * rim * (0.35 + 0.35 * heat);
  glow += uCoal * (0.15 + 0.85 * smoothstep(0.38, 0.72, patchy)) * (0.45 + 0.75 * grain) * mix(0.42, 1.35, min(crack, 1.0)); // the blocks are ash, their splits burn
  vec3 col = uFireC * 0.012;
  col += mix(uFireC, uFireB, clamp(glow * 1.3, 0.0, 1.0)) * glow * 0.62;
  col += mix(uFireB, uFireA, edge) * edge * 0.9;
  col *= 1.0 - hidden;
  gl_FragColor = vec4(col, 1.0);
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

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function ease(x: number): number { x = clamp01(x); return x * x * (3 - 2 * x); }

/** What a chapter asks of the sparks. Everything glides there from wherever it is, so any chapter can follow any other. */
interface Want {
  ash: number;     // gone to ash (0: on the letters)
  storm: number;   // caught by the storm
  tight: number;   // how tight the storm is
  big: number;     // the logo's size
  fire: number;    // on fire
  coal: number;    // burnt down to embers
  wings: number;   // the wings open
  fold: number;    // and folded
  // The way through a chapter that can last for minutes, so that its end is a place its beginning was not
  fill: number;    // how much of the swarm has come (the groove)
  rise: number;    // how far through it (the breakdown): up out of the ash, and the light grows
  rage: number;    // how far the phoenix has grown (the peak)
  cool: number;    // how far it has cooled and crumbled (the outro)
  // The word goes away for a while, and comes back
  cloak: number;   // the wings closed before it
  wheel: number;   // gone into the wheel of sparks
}
const WANTS = ['ash', 'storm', 'tight', 'big', 'fire', 'coal', 'wings', 'fold', 'fill', 'rise', 'rage', 'cool', 'cloak', 'wheel'] as const;
const AT_HOME: Readonly<Want> = { ash: 0, storm: 0, tight: 0, big: 1, fire: 0, coal: 0, wings: 0, fold: 0, fill: 1, rise: 0, rage: 0, cool: 0, cloak: 0, wheel: 0 };
/** How many beats each takes for its whole way (a change of 1), going up and going down. */
const PACE: Readonly<Record<keyof Want, readonly [number, number]>> = {
  ash: [14, 5], storm: [10, 4], tight: [5, 5], big: [5, 7], fire: [3, 14], coal: [14, 4], wings: [9, 9], fold: [12, 5],
  fill: [8, 8], rise: [18, 10], rage: [16, 14], cool: [20, 6], cloak: [6, 3], wheel: [8, 5],
};
/**
 * When the word is away, in the beats of its chapter: [from, back on, as often as the chapter goes on (beats)]. It comes back on a
 * phrase line: the wings are thrown open, the wheel is wound up into the letters again. One begins only where the chapter goes on
 * long enough for it to be back.
 */
const CLOAK = [52, 64, 128], WHEEL = [96, 112, 128], GROOVE_WHEEL = [34, 48, 64];
function awayNow(st: Readonly<Story>, [from, to, every]: number[]): number {
  const b = st.beatsIn, m = b % every;
  return m >= from && m < to && (st.beatsLeft === null || b + st.beatsLeft >= b - m + to + 8) ? 1 : 0;
}
/** A deck that jumps back this many beats or less plays a loop: the story holds where it is, it does not run backwards. */
const LOOP_BEATS = 16.5;
/** The drop's burst out of its point, in beats. */
const BURST_BEATS = 1.25;
/** How much of the page's colour split it takes: small bright sparks would fall into red, green and blue on every kick. */
const SPLIT = 0.35;

/** `x` on its way to `to`, at most `up` further or `down` back. */
function glide(x: number, to: number, up: number, down: number): number { return x + Math.max(-down, Math.min(up, to - x)); }

/** The logo as a cloud of sparks, burnt to ash and born again as a phoenix, in time with the music. */
export class Particles extends Base {
  name = 'Particles';
  kind: Kind = 'both';
  bloom = 0.7;
  camera = persp(50);
  /** It tells its own story (Frame.story), and draws its drop's bang itself. */
  story = { drop: 'own' as const };
  split = SPLIT;
  /**
   * Its own exit and entrance (transitions-interface.md): everything comes apart into its sparks on a slow wind as it
   * leaves, and the wind brings them back as it comes in; on a drop it bursts out of one point of light, inside the
   * beat, after the cut.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' } },
  };

  private u = {
    uS: { value: Array.from({ length: NVEC }, () => new THREE.Vector4()) },
    uP: { value: Array.from({ length: NVEC }, () => new THREE.Vector4()) },
    uPrevVP: { value: new THREE.Matrix4() },
    uFocus: { value: 12 }, uAperture: { value: 0.02 }, uGlintP: { value: 0.002 },
    uSweep: { value: -99 }, uSweepAmp: { value: 0 }, uMaxStreak: { value: 70 }, uKickG: { value: 0 }, uStakes: { value: 0 }, uHush: { value: 0 }, uFill: { value: 1 }, uRise: { value: 0 }, uRage: { value: 0 }, uDawn: { value: 0 }, uCoal: { value: 0 },
    uLogoA: { value: new THREE.Color(1, 1, 1) }, uLogoB: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uSwA: { value: new THREE.Color(0.5, 0.5, 0.5) }, uSwB: { value: new THREE.Color(0.2, 0.2, 0.2) },
    uHot: { value: new THREE.Color(1, 1, 1) },
    uFireA: { value: new THREE.Color(1, 1, 1) }, uFireB: { value: new THREE.Color(0.5, 0.5, 0.5) }, uFireC: { value: new THREE.Color(0.2, 0.2, 0.2) },
  };
  private sky = {
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uLogoScr: { value: new THREE.Vector2() }, uSkyA: { value: new THREE.Color() }, uSkyB: { value: new THREE.Color() },
    uShaft: { value: 0.3 }, uClock: { value: 0 }, uAir: { value: new THREE.Vector4() },
  };
    private hidden = { value: new THREE.Vector2(9, 0) };
  private card = { uGlowCol: { value: new THREE.Color() }, uGlow: { value: 0.3 }, uFlame: { value: 0 }, uHidden: this.hidden };
  private bodyU = { uBody: { value: new THREE.Vector4() }, uHidden: this.hidden };
  private orbU = { uOrb: { value: new THREE.Vector4() } };
  private fire = new WordFire();
  private burning: Burning = { t: 0, tall: 0, power: [1, 1, 1, 1, 1], low: 0.7 };
  private cardMesh: THREE.Mesh;
  private bodyMesh: THREE.Mesh;
  private orbMesh: THREE.Mesh;
  private birdMesh: THREE.Mesh;
  private birdU = { uFlock: { value: 0 } };

  // state
  private clock = 0;
  private trav = 0;
  private lastTravel = NaN;
  private lastBeat = NaN;
  private burst = 0; private burstV = 0;
  private pulse = 0; private pulseV = 0;
  private hop = 0; private hopV = 0;
  private shockR = 200; private shockA = 0; private shock2R = 200; private shock2A = 0;
  private blastR = 200; private blastA = 0; private blastAt = -99;
  private shapeA = 0; private shapeB = 0; private morph = 0; private morphStart = -1; private morphBeats = 4;
  private order: number[] = [];
  private spin = 0;
  private sweepT = 99;
  /** Where the story's sparks are now, and where they are going. */
  private is: Want = Object.assign({}, AT_HOME);
  private gather = 0;                       // 1: the letters come together one spark here, one there (the intro's way)
  private debris = 0;
  private flock = 0;
  private glow = 0;                         // the light that gathers behind the closed wings before they open
  private memory = 0;
  private sinceDrop = 99;                   // seconds since the drop's burst,
  private outOf = 99;                       // and beats
  private blown = 0; private whirl = 0; private fallen = 0;
  /** What of it is seen over the scene before it, and after it. */
  hint = new ParticlesHint();
  private flap = 0;                         // the wing beat, in bars
  private way = 0;                          // how far through its chapter the story has come (a loop does not take it back)
  private lastIn = 0;
  private fresh = true;                     // the first frame it is seen: nothing glides, it is simply there
  private lastFrame = -Infinity;
  private coming = false;                   // its own entrance is under way,
  private bySelf = 0;                       // and this much of it is the intro's own gathering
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
  private tgt = { la: new THREE.Color(), lb: new THREE.Color(), sa: new THREE.Color(), sb: new THREE.Color(), hot: new THREE.Color(), ka: new THREE.Color(), kb: new THREE.Color(),
    fa: new THREE.Color(), fb: new THREE.Color(), fc: new THREE.Color() };
  private colInit = false;

  constructor() {
    super();
    for (let i = 0; i < HIST; i++) this.hist.push({ t: -1e9, s: new Float32Array(STATE), vp: new THREE.Matrix4() });
    const uni = Object.assign({}, U, this.u);
    // the letters' body writes depth, first; what it hides is tested against it
    const mat = (vs: string, defines?: Record<string, string>): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      uniforms: uni, vertexShader: vs, fragmentShader: FS, defines: defines || {},
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.scene.add(mesh);
      return mesh;
    };

    // Sky (drawn first)
    const skyMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u, this.sky), vertexShader: SKY_VS, fragmentShader: SKY_FS,
      transparent: true, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
    });
    add(new THREE.PlaneGeometry(2, 2), skyMat, -10);

    // The letters' body, in the logo's own units (the shared distance field spans the SVG's 1200x300 box: 10 x 2.5)
    const bodyMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u, this.bodyU, { uClock: this.sky.uClock }), vertexShader: CARD_VS, fragmentShader: BODY_FS,
      transparent: true, blending: THREE.NoBlending, depthTest: true, depthWrite: true,
    });
    this.bodyMesh = add(new THREE.PlaneGeometry(10, 2.5), bodyMat, -5);

    // The glow behind the logo and its flames
    const cardMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u, this.card, this.fire.uniforms), vertexShader: CARD_VS, fragmentShader: CARD_FS,
      transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const cardGeo = new THREE.PlaneGeometry(17, 7);
    cardGeo.translate(0, 1.0, 0);
    this.cardMesh = add(cardGeo, cardMat, 1);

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

    // The peak's flock
    const birdMat = mat(BIRD_VS);
    birdMat.uniforms = Object.assign({}, uni, this.birdU);
    const rB = new THREE.InstancedBufferAttribute(randoms(N_BIRD * 4), 4);
    this.birdMesh = add(quadGeometry(N_BIRD, new THREE.InstancedBufferAttribute(randoms(N_BIRD * 4), 4), rB, rB), birdMat, 6);

    // The breakdown's soft lights
    const oB = new THREE.InstancedBufferAttribute(randoms(N_ORB * 4), 4);
    const orbMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u, this.orbU), vertexShader: ORB_VS, fragmentShader: ORB_FS,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    });
    this.orbMesh = add(quadGeometry(N_ORB, new THREE.InstancedBufferAttribute(randoms(N_ORB * 4), 4), oB, oB), orbMat, 9);
  }

  load(): Promise<void> { return this.fire.load(); }
  /** The passes it draws by itself, for the page's warm-up. */
  passScenes(): THREE.Object3D[] { return this.fire.passes(); }

  enter(): void {
    this.clock = 0;
    this.lastTravel = this.lastBeat = NaN;
    this.burst = this.burstV = this.pulse = this.pulseV = this.hop = this.hopV = 0;
    this.shockR = this.shock2R = this.blastR = 200; this.shockA = this.shock2A = this.blastA = 0; this.blastAt = -99;
    this.order = [];
    this.shapeB = -1;
    this.shapeA = this.shapeB = this.nextShape();
    this.morph = 0; this.morphStart = -1;
    this.spin = Math.random() * Math.PI * 2;
    this.sweepT = 99;
    this.is = Object.assign({}, AT_HOME);
    this.gather = this.debris = this.flock = this.memory = 0;
    this.sinceDrop = this.outOf = 99;
    this.blown = Math.random() * 50; this.whirl = 0; this.fallen = 0;
    this.flap = this.way = this.lastIn = 0;
    this.fresh = true;
    this.coming = false; this.bySelf = 0;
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

  /** What a chapter asks for, p through it (the drop: `beats` since its burst). */
  private want(st: Readonly<Story>, p: number, beats: number): Want {
    const w: Want = Object.assign({}, AT_HOME), ch = st.chapter;
    switch (ch) {
      case 'intro':                                   // a few sparks have found each other at once; a few never do
        w.ash = 0.96 - 0.72 * ease(p * 1.05); w.fill = 0.4;
        break;
      case 'groove':                                  // towards its end the first few sparks slip off on the wind
        w.ash = 0.07 * ease((p - 0.7) / 0.3); w.fill = 0.4 + 0.6 * p; w.wheel = awayNow(st, GROOVE_WHEEL);
        break;
      case 'breakdown':
        w.ash = 1; w.rise = p;
        break;
      case 'build':
        w.ash = 1; w.storm = 1; w.tight = p * p * (1.6 - 0.6 * p); w.rise = 1;
        break;
      case 'drop':                                    // its last half: the wings begin to open
        w.big = BIG; w.fire = 1; w.wings = 0.42 * ease((beats - 7) / 8);
        break;
      case 'peak':
        w.big = BIG; w.fire = 1; w.wings = 1; w.rage = p; w.cloak = awayNow(st, CLOAK); w.wheel = awayNow(st, WHEEL);
        break;
      case 'outro':
        w.big = BIG; w.coal = 1; w.wings = 1; w.fold = 1; w.fire = 0.07; w.cool = 0.92 * p;
        break;
    }
    return w;
  }

  /** The chapter's camera: [distance, yaw, height, sideways, look height, field of view, roll]. */
  private camTarget(ch: Chapter, v: number, T: number, tight: number, beats: number, out: Float32Array): void {
    const is = this.is;
    const set = function (d: number, yaw: number, h: number, x: number, look: number, fov: number, roll: number): void {
      out[0] = d; out[1] = yaw; out[2] = h; out[3] = x; out[4] = look; out[5] = fov; out[6] = roll;
    };
    if (ch === 'intro') {
      set(20.5 + 1.2 * Math.sin(T * 0.07), 0.35 * Math.sin(T * 0.09), 0.4 + 0.7 * Math.sin(T * 0.11), 0, 0, 48, 0.03 * Math.sin(T * 0.1));
    } else if (ch === 'breakdown') {      // afloat deep in the cloud; then up, slowly, out of it, over the sea of ash
      const up = ease(is.rise / 0.65);
      set(10.5 + 3 * up + 1.8 * Math.sin(T * 0.13), 0.5 * Math.sin(T * 0.075) * (1 - 0.5 * up), -0.8 + 6.0 * up + 1.3 * Math.sin(T * 0.1), 2.2 * Math.sin(T * 0.06) * (1 - 0.6 * up),
        0.1 + 2.0 * up + 0.7 * Math.sin(T * 0.083), 56 + 3 * up, 0.08 * Math.sin(T * 0.09));
    } else if (ch === 'build') {          // from above and far off, down and in as the storm tightens
      set(23 - 10.5 * tight, 0.25 * Math.sin(T * 0.12), 7.5 * (1 - tight), 0, 0, 52 - 7 * tight, 0.12 * Math.sin(T * 0.17) * (1 - 0.6 * tight));
    } else if (ch === 'drop') {           // at its feet: as wide as the picture; then slowly back to make room for the wings
      const k = ease((beats - 6) / 10);
      set(15.6 + 6.5 * k, 0.05 * Math.sin(T * 0.2), -1.5 + 0.8 * k, 0, 0.45 + 1.9 * k, 50, 0);
    } else if (ch === 'peak') {           // the whole bird; and close, the letters as wide as the picture
      const off = 1.6 * is.rage;
      if (v === 0) set(21.2 + off, 0.16 * Math.sin(T * 0.12), 0.9 + 0.8 * Math.sin(T * 0.1), 0, 3.2, 52, 0.02 * Math.sin(T * 0.11));
      else if (v === 1) set(18.4 + off, 0.22 * Math.sin(T * 0.1 + 1), -2.2 + 0.25 * Math.sin(T * 0.2), 0, 3.7, 60, 0.02 * Math.sin(T * 0.13));
      else if (v === 2) set(20.5 + off, 0.48 + 0.1 * Math.sin(T * 0.12), 2.4 + 0.7 * Math.sin(T * 0.14), 0, 2.7, 52, -0.05);
      else set(15.6 + off, -0.1 + 0.16 * Math.sin(T * 0.11), 0.2, 2.2 * Math.sin(T * 0.13), 1.3, 54, 0.03 * Math.sin(T * 0.13));
    } else if (ch === 'outro') {          // still, and slowly away
      set(18.5 + 5.5 * is.cool + 1.2 * Math.sin(T * 0.06), 0.2 * Math.sin(T * 0.07), 0.3 + 1.6 * is.cool + 0.7 * Math.sin(T * 0.08), 0, 1.4 - 0.9 * is.cool, 48, 0.02 * Math.sin(T * 0.07));
    } else if (v === 0) {                 // the groove, small in its swarm, nearer as that fills up: in front, drifting
      set(25 - 3.5 * is.fill, 0.3 * Math.sin(T * 0.13), 0.9 + 1.1 * Math.sin(T * 0.09), 0, 0, 50, 0.04 * Math.sin(T * 0.11));
    } else if (v === 1) {                 // low over the floor, looking up at the logo and its reflection
      set(23 - 3.5 * is.fill, 0.36 * Math.sin(T * 0.1 + 1), -2.2 + 0.3 * Math.sin(T * 0.2), 0, 0.9, 54, 0.03 * Math.sin(T * 0.13));
    } else if (v === 2) {                 // closer, gliding sideways past the letters
      set(19 - 3 * is.fill, 0.14 * Math.sin(T * 0.12), 0.3 + 0.6 * Math.sin(T * 0.15), 4.2 * Math.sin(T * 0.16), 0, 56, -0.06 * Math.sin(T * 0.16));
    } else {                              // high, looking down over the floor
      set(25 - 3.5 * is.fill, 0.42 * Math.sin(T * 0.08 + 2), 7 + 1.0 * Math.sin(T * 0.11), 0, -0.9, 48, 0);
    }
  }

  update(f: Frame): void {
    const a = f.audio;
    const st = f.story;
    const ch = st.chapter;
    const dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const inten = Math.max(0, Math.min(1.2, a.intensity || 0));
    const i1 = Math.min(1, inten);
    const bps = (a.bpm > 0 ? a.bpm : 124) / 60;
    this.clock += dt;
    // Beats since the last frame, on the music's clock; where that jumps or runs back (a cue, a drop), the frame's own time
    const nominal = Math.max(0, Math.min(f.dt || 0, 0.5)) * bps;
    let db = isFinite(this.lastBeat) ? a.beatPos - this.lastBeat : 0;
    if (!(db >= 0 && db <= 2 * nominal)) db = nominal;
    this.lastBeat = a.beatPos;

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

    // ---- The story ----
    // Seen for the first time, or again after a while unseen (a change of show that was called off): it is simply there.
    // The page's count of its frames tells it, not the time: a page that stood still goes on where it was
    const n = f.frame ?? this.lastFrame + 1;
    if (n - this.lastFrame > 1) this.fresh = true;
    this.lastFrame = n;
    const first = this.fresh;
    this.fresh = false;
    // How far through the chapter: a loop does not take it back, a longer jump does
    const p = clamp01(st.p), back = this.lastIn - st.beatsIn;
    this.lastIn = st.beatsIn;
    this.way = first || st.entered || back > LOOP_BEATS ? p : Math.max(this.way, p);
    // The drop's own first beat, however the show got there: everything bursts out of one point, and what the burst
    // brings is there at once. A jump into the middle of a drop (a cue) only glides quickly.
    const hitDrop = ch === 'drop' && (st.entered || first) && st.beatsIn < 2;
    this.sinceDrop = hitDrop ? st.beatsIn / bps : first ? 99 : Math.min(99, this.sinceDrop + dt);
    // (brought in later in a drop, or by a cue, it is as far out of the burst as the drop is: the pullback and the wings still come)
    this.outOf = ch === 'drop' && (st.entered || first) ? st.beatsIn : first ? 99 : Math.min(99, this.outOf + db);
    const w = this.want(st, this.way, this.outOf);
    const s8 = this.is;
    // The breath before a drop that is known to come; a loop of the last beats lets it out again
    const hush = ch === 'build' && st.toDrop !== null && st.toDrop < 2 ? ease(1 - st.toDrop / 2) : 0;
    this.u.uHush.value = hitDrop ? 0 : first ? hush : glide(this.u.uHush.value, hush, db / 1.2, db / 0.8);
    const bar = a.barPhase || 0;
    if (first || hitDrop) {
      Object.assign(s8, w);
      this.gather = ch === 'intro' ? 1 : 0;
      this.glow = 0;
      this.debris = hitDrop ? 1 : 0;
      this.memory = 0;
      this.flap = bar;
      this.snapCam = true;
      this.filled = 0;
      if (first) this.colInit = false;
      if (hitDrop) { this.shockR = 0; this.shockA = 1; this.blastR = 0; this.blastA = 1; this.blastAt = f.beats; }
    } else {
      // After a second breakdown began, the letters stay big until the wind has taken them: only then they are small again
      if (w.big < s8.big && ch !== 'groove' && ch !== 'intro' && s8.ash < 0.97) w.big = s8.big;
      for (const k of WANTS) {
        const way = k === 'big' ? BIG - 1 : 1;
        s8[k] = glide(s8[k], w[k], db / PACE[k][0] * way, db / PACE[k][1] * way);
      }
      this.gather = glide(this.gather, ch === 'intro' ? 1 : 0, db / 3, db / 3);
      this.glow = glide(this.glow, w.cloak > 0 && st.beatsIn % CLOAK[2] > CLOAK[1] - 5 ? 1 : 0, db / 5, db / 2);
      // the debris hangs in the air through the drop; then the wings and the swarm take it up
      this.debris = ch === 'drop' ? this.debris : glide(this.debris, 0, 0, db / 8);
      // In a long breakdown the ash remembers the letters: in every third phrase of the music, once the wind has them all
      const third = Math.floor(a.beatIndex / 16) % 3 === 0;
      this.memory = glide(this.memory, ch === 'breakdown' && st.beatsIn > 24 && third ? 1 : 0, db / 7, db / 7);
      // The wings beat on the bar. When the bar jumps (a loop, a cue) they catch up with it within three beats, never backwards
      const off = bar - this.flap - db / 4;
      this.flap += db / 4 + Math.max(-0.17 * db, Math.min(0.17 * db, off - Math.round(off)));
      this.flap -= Math.floor(this.flap);
    }
    // the way up out of the ash takes two thirds of a breakdown; the light over it goes on growing to the end
    this.u.uFill.value = s8.fill; this.u.uRise.value = ease(s8.rise / 0.65); this.u.uDawn.value = s8.rise; this.u.uRage.value = s8.rage;
    this.u.uCoal.value = s8.coal * (1 - 0.45 * s8.cool);
    const tight = s8.tight, storm = ease(s8.storm), T = storm * tight;
    // How hard everything goes: the music's own level, and at least what the chapter means (a build is quiet at first)
    const drive = Math.max(i1, 0.75 * T);

    // Kick: the logo's sparks leap and spring back, the small logo hops, a shock front runs out, the swarm breathes.
    // Scaled by how hard the room is going, so a stray onset in a breakdown (a pad, a riser) leaves the rest calm.
    const hit = (i1 < 0.25 ? 0 : i1 > 0.7 ? 1 : ((i1 - 0.25) / 0.45) * ((i1 - 0.25) / 0.45) * (3 - 2 * (i1 - 0.25) / 0.45))
      * (1 - s8.ash * (1 - this.gather) * (1 - s8.storm));
    if (a.onKick && hit > 0) {
      const small = s8.big < 1.5 ? 1 : 0.35;
      this.burstV += 3.6 * hit * (1 - 0.6 * s8.coal);
      this.pulseV += 2.5 * hit;
      this.hopV += 5.2 * hit * small * (1 - s8.coal);
      this.shock2R = this.shockR; this.shock2A = this.shockA;
      this.shockR = 0;
      this.shockA = hit * (1 - 0.55 * s8.coal);
      // the bar's first kick also throws the blast ring
      const bp = a.barPhase || 0;
      if ((bp < 0.15 || bp > 0.9) && f.beats - this.blastAt > 2) { this.blastR = 0; this.blastA = hit * (1 - 0.8 * s8.coal); this.blastAt = f.beats; }
    }
    const steps = Math.min(8, Math.ceil(dt * 240));
    const h = steps > 0 ? dt / steps : 0;
    for (let i = 0; i < steps; i++) {
      this.burstV += (-180 * this.burst - 9 * this.burstV) * h; this.burst += this.burstV * h;
      this.pulseV += (-60 * this.pulse - 6 * this.pulseV) * h; this.pulse += this.pulseV * h;
      this.hopV += (-150 * this.hop - 13 * this.hopV) * h; this.hop += this.hopV * h;
    }
    this.shockR = Math.min(200, this.shockR + dt * 15);
    this.shockA *= Math.exp(-dt * 1.8);
    this.shock2R = Math.min(200, this.shock2R + dt * 15);
    this.shock2A *= Math.exp(-dt * 1.8);
    this.blastR = Math.min(200, this.blastR + dt * 15);
    this.blastA *= Math.exp(-dt * 1.2);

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
    // The wind through the cloud; the whirl, slow at first, and how fast the ash falls into it
    this.blown += dt * (0.9 + 2.2 * s8.ash * storm);
    this.whirl += db * (0.10 + 0.34 * storm + 1.05 * T * T);
    this.fallen += db * storm * (0.02 + 0.085 * tight);

    // Bar: a band of light sweeps across the letters (one beat from left to right)
    if (a.onBar) this.sweepT = 0;
    this.sweepT = Math.min(99, this.sweepT + dt);
    this.u.uSweep.value = -8 + this.sweepT * bps * 16;
    this.u.uSweepAmp.value = (0.35 + 0.65 * i1) * (1 - 0.7 * s8.coal);

    // Its own exit and entrance (transitions-interface.md): how far everything has come apart on the wind (`apart`),
    // or, on a drop, how far its burst still is in the point (`point`). Pure functions of exit / arrive, 0 while no
    // own move plays, so the picture is then exactly the usual one and a change called off runs back cleanly; the
    // streaks follow the move both ways, as it is in the state they are drawn from.
    // Coming in on its intro it needs no wind: the story gathers the logo itself, and the page fades it in.
    const comes = f.own && !(f.exit > 0) && f.arrive < 1;
    if (comes && !this.coming) this.bySelf = f.moment === 'drop' ? 0 : this.gather;
    this.coming = comes;
    const down = !f.own ? 0 : f.exit > 0 ? f.exit : (1 - f.arrive) * (comes ? 1 - this.bySelf : 1);
    const point = f.moment === 'drop' ? down : 0;
    const apart = f.moment === 'drop' ? 0 : down;
    const ae = apart * apart * (3 - 2 * apart);
    // The story's own burst, over the drop's first beat and a quarter
    const pt = Math.max(point, 1 - Math.min(1, this.outOf / BURST_BEATS));

    // State now
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * drive;
    const s = this.state;
    s[0] = this.clock; s[1] = this.trav + shove; s[2] = this.burst; s[3] = this.shockR;
    s[4] = this.shockA; s[5] = this.morph; s[6] = this.pulse; s[7] = this.hop;
    s[8] = this.shapeA; s[9] = this.shapeB; s[10] = this.spin; s[11] = this.sinceDrop;
    s[12] = this.shock2R; s[13] = this.shock2A; s[14] = this.blastR; s[15] = this.blastA;
    s[16] = apart; s[17] = pt; s[18] = s8.big; s[19] = s8.fire;
    s[20] = s8.ash; s[21] = this.gather; s[22] = s8.storm; s[23] = tight;
    s[24] = s8.wings; s[25] = ease(s8.fold); s[26] = this.flap; s[27] = this.debris;
    s[28] = this.blown; s[29] = this.whirl; s[30] = this.fallen; s[31] = s8.coal;
    s[32] = this.memory; s[33] = this.u.uRise.value; s[34] = s8.rage; s[35] = s8.cool;
    s[36] = s8.cloak; s[37] = s8.wheel; s[38] = this.glow;

    // Camera: the chapter's path, in the groove and the peak a new one each phrase; it glides there over a few seconds
    this.camT += dt * (0.3 + 0.7 * drive);
    const cv = ((f.variant % 4) + 4) % 4;
    this.camTarget(ch, cv, this.camT, ease(tight), this.outOf, this.camTgt);
    if (this.snapCam) { this.cam.set(this.camTgt); this.camV.fill(0); this.snapCam = false; }
    const wc = 1.3;
    for (let i = 0; i < NCAM; i++) {
      this.camV[i] += (wc * wc * (this.camTgt[i] - this.cam[i]) - 2 * wc * this.camV[i]) * dt;
      this.cam[i] += this.camV[i] * dt;
    }
    const c = this.cam;
    // the camera lunges with the beat; the storm shakes it as it closes; it drifts back as the logo comes apart
    const shake = 0.10 * T * T * Math.exp(-fb * 4);
    const dist = c[0] - 0.5 * shove - 0.25 * this.burst + 2.6 * ae - 1.1 * T * Math.exp(-fb * 5);
    const cx = c[3] + Math.sin(c[1]) * dist + shake * Math.sin(this.clock * 61);
    this.camera.position.set(cx, c[2] + shake * Math.sin(this.clock * 47 + 1), Math.cos(c[1]) * dist);
    this.camera.up.set(Math.sin(c[6]), Math.cos(c[6]), 0);
    this.camera.lookAt(c[3] * 0.55, c[4], 0);
    const kickOut = Math.exp(-this.sinceDrop * 2.2);          // the drop throws the lens wide open for a moment
    this.camera.fov = c[5] + 0.6 * (a.kick || 0) * hit + 13 * kickOut;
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
    for (let i = 0; i < NVEC; i++) {
      u.uS.value[i].set(s[i * 4], s[i * 4 + 1], s[i * 4 + 2], s[i * 4 + 3]);
      u.uP.value[i].set(ps[i * 4], ps[i * 4 + 1], ps[i * 4 + 2], ps[i * 4 + 3]);
    }
    // the wing beat goes round at the bar line: its place a moment ago stays behind it
    if (u.uP.value[6].z > s[26]) u.uP.value[6].z -= 1;
    u.uPrevVP.value.copy(prev.vp);

    // Focus on the logo; in the cloud nearer, with the lens open for a dreamier picture (as when the logo comes apart);
    // a burst draws long streaks out of its point
    const inCloud = s8.ash * (1 - storm);
    this.u.uFocus.value = this.v3.set(0, 0, 0).applyMatrix4(this.camera.matrixWorldInverse).z * -1;
    this.u.uAperture.value = 0.012 + 0.008 * (1 - drive) + 0.012 * ae + 0.004 * inCloud;
    this.u.uGlintP.value = 0.0003 + 0.0016 * Math.min(1.5, a.high || 0) * (0.3 + 0.7 * drive);
    this.u.uMaxStreak.value = 30 + 25 * drive + 70 * Math.max(pt, 0.6 * T);
    this.u.uKickG.value = (a.kick || 0) * hit;
    const four = st.drops > 1 ? 1 : ease((s8.rage - 0.3) / 0.45);
    this.u.uStakes.value = first || hitDrop ? four : glide(this.u.uStakes.value, four, db / 12, db / 12);

    // Colours: the logo's face is always the palette's brightest; each phrase routes the rest anew. The fire's are the
    // palette's own, from its brightest to its deepest
    const ca = f.colors.a, cb = f.colors.b, cc = f.colors.c;
    const route = ((f.variant % 3) + 3) % 3;
    const G = this.tgt;
    lumTo(G.la, ca, 1.0);
    lumTo(G.lb, route === 1 ? cc : cb, 0.7);
    lumTo(G.sa, route === 2 ? ca : cb, 0.65);
    lumTo(G.sb, route === 1 ? cb : cc, 0.42);
    lumTo(G.hot, ca, 1.3);
    lumTo(G.ka, route === 1 ? cc : cb, 0.5);
    lumTo(G.kb, cc, 0.3);
    lumTo(G.fa, ca, 1.25);
    lumTo(G.fb, cb, 0.62);
    lumTo(G.fc, cc, 0.24);
    const ck = this.colInit ? 1 - Math.exp(-dt * 2) : 1;
    this.colInit = true;
    u.uLogoA.value.lerp(G.la, ck); u.uLogoB.value.lerp(G.lb, ck);
    u.uSwA.value.lerp(G.sa, ck); u.uSwB.value.lerp(G.sb, ck); u.uHot.value.lerp(G.hot, ck);
    u.uFireA.value.lerp(G.fa, ck); u.uFireB.value.lerp(G.fb, ck); u.uFireC.value.lerp(G.fc, ck);
    this.sky.uSkyA.value.lerp(G.ka, ck); this.sky.uSkyB.value.lerp(G.kb, ck);
    this.card.uGlowCol.value.copy(u.uLogoB.value).lerp(u.uFireB.value, Math.max(s8.fire, s8.coal));

    // The logo's glow, flames and body go with the logo: gone by the time most of its sparks are (in its own move, or
    // to ash), so no blurred ghost of the letters hangs where they were; and they come back as the sparks settle
    const lg = (1 - ae) * (1 - pt) * clamp01(1 - 1.25 * s8.ash) * (1 - 0.8 * s8.wheel);
    const gust = (a.kick || 0) * hit;
    this.card.uGlow.value = (0.16 + 0.2 * (a.beat || 0) * i1 + 0.12 * (a.bass || 0) * i1) * lg * lg * lg * (1 - 0.6 * s8.fire) * (1 - 0.88 * s8.coal);
    // (by three quarters of the way into the wheel no letter burns any more: the fire's picture is not drawn then, nor shown)
    this.card.uFlame.value = s8.wheel < 0.75 ? s8.fire * Math.pow((1 - ae) * (1 - pt) * clamp01(1 - 1.25 * s8.ash), 3) : 0;
    // into the wheel the letters go one after another, each with its flames (the last of the word first, as the wind takes it)
    for (let i = 0; i < 5; i++) (this.burning.power as number[])[i] = 1 - ease((s8.wheel - 0.7 * (0.15 + 0.7 * (0.5 - LETTER_CENTERS[i] * 0.1))) / 0.16);
    this.hidden.value.set((13 * (1 - ease((s8.cloak - 0.4) / 0.6)) - 6.5) / s8.big, clamp01(s8.cloak / 0.05));
    this.burning.t = this.clock; this.burning.tall = 0.285 + 0.10 * s8.rage + 0.03 * gust;
    this.fire.draw(this.burning, this.card.uFlame.value > 0);
    this.cardMesh.scale.setScalar(s8.big);
    this.cardMesh.position.set(0, this.hop, 0.19 * (0.75 + 0.25 * s8.big));   // just behind the body
    this.cardMesh.visible = lg > 0;
    this.bodyMesh.scale.setScalar(s8.big);
    this.bodyMesh.position.set(0, this.hop, 0.21 * (0.75 + 0.25 * s8.big));
    // (it burns away with whatever takes the logo: the ash, its own move, or the burst it has not come out of yet)
    const gone = Math.max(s8.ash, s8.wheel, Math.min(1, ae * 1.6), pt > 0.25 ? 1 : pt * 4);
    this.bodyU.uBody.value.set(gone, this.gather, Math.max(0.8 * s8.fire, s8.coal * (1 - 0.4 * s8.cool)) * (0.75 + 0.7 * gust), s8.fire);
    this.bodyMesh.visible = gone < 1;

    // The soft lights of the breakdown
    const orbs = ease((s8.ash - 0.25) / 0.6) * (1 - storm) * (1 - this.gather * 0.75) * (1 - ae);
    this.orbU.uOrb.value.set(orbs, this.blown, this.clock, clamp01(st.vocal));
    this.orbMesh.visible = orbs > 0;

    // The flock comes as the phoenix grows, sooner after a second drop
    const birds = ch === 'peak' ? clamp01((s8.rage - (st.drops > 1 ? 0 : 0.12)) / (st.drops > 1 ? 0.35 : 0.6)) : 0;
    this.flock = first ? birds : glide(this.flock, birds, db / 6, db / 10);
    this.birdU.uFlock.value = this.flock;
    this.birdMesh.visible = this.flock > 0;

    // Sky
    this.sky.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    this.sky.uCamWorld.value.copy(this.camera.matrixWorld);
    this.v3.set(0, 0, 0).project(this.camera);
    this.sky.uLogoScr.value.set(this.v3.x, this.v3.y);
    // (the shafts shine from behind the logo: they go out as it comes apart)
    this.sky.uShaft.value = ((0.2 + 0.15 * i1) + 0.3 * (a.beat || 0) * i1 + 0.6 * kickOut) * (1 - ae) * (1 - 0.85 * s8.ash) * (1 - 0.7 * s8.coal);
    this.sky.uClock.value = this.clock;
    this.sky.uAir.value.set(inCloud * (1 - 0.6 * this.gather) * (1 - ae), (s8.fire + 0.12 * s8.coal) * (1 - ae) * (1 - pt), T * (1 - ae),
      this.sinceDrop < 3 ? Math.exp(-this.sinceDrop * 7.5) : 0);
  }
}
