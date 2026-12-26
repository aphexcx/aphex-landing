// Solines: grown from 'Solines' by poljere (Pol Jeremias), shadertoy.com/view/MtBGRt
//
// The original is five glowing lines that wave with the sound (abs(1 / sin(y + wave))) and twenty bubbles that swell
// with it, before a warm sky. Here its lines are strands of light in a real space: bundles of five, one after another
// out to the horizon, on a sea with a sun behind it. The same strands tell the story (Frame.story), chapter by chapter:
//
//   intro      black water and one line of light, flat and still. It trembles on the kick, and more lines join it
//   groove     the sun stands on the horizon, a small glass logo before it; the lines roll in as waves, a crest a
//              bar, and we ride over them
//   breakdown  the sea goes flat; the lines lift off the water and hang above us as northern lights, mirrored below
//   build      they fall back as waves, each taller than the last, and one giant wave comes that we climb, the light
//              of the sun behind its crest
//   drop       over the top: the sea falls away below, and the sun ahead IS the logo, as wide as the sky
//   peak       the ride: dives and turns on ribbons of light over the sea, an arch of sun fire overhead every bar
//   outro      the ride coasts out: a great sun half in the water, slow waves rolling toward it, a ring of light
//              running out over the lines on every kick
//
// The word belongs to that world, and goes where things in it go: in a long groove one great wave takes it, and as we come
// over the top it is there again; in the breakdown it goes down with the sun, and rises out of the black water under the
// northern lights; the build's giant wave swallows it; and on the ride it sets, the lights have the sky for a while, and it rises.
//
// The sun is the real one: a time-lapse of eight hours from NASA's Solar Dynamics Observatory (live/solines/), a loop over 64
// beats. The water is a wind sea grown from a spectrum of waves (windSea): each wave that leans the right way mirrors the sun.
//
// Every chapter is a set of numbers (LOOK below: how tall the waves are, how far the lines have lifted, where the sun
// stands...), a function of how far through it the story is; a change of chapter eases from the numbers on screen to the
// new chapter's. So a chapter holds as long as the music holds it, and any chapter can follow any other. What moves on
// the beat runs on the music's own position (bars and phrases), never on a count of the scene's.
//
// Its own exit and entrance (moves, below; transitions-interface.md): a sunset and a sunrise, from any chapter.
// Leaving, the light goes out of the sea, line by line from under the camera out to the horizon, and then the sun
// sinks into the water: a calm dusk with one last line of light on the horizon. Coming in, the same backwards; on a
// drop it is all inside the beat.

import * as THREE from 'three';
import { Chapter, Story } from '../story';
import { Frame, GLSL_COMMON, Kind, Moves, OwnStory, Scene, U } from '../scene';
import { Stock } from '../stock';
import { SolinesHint } from './solines-hint';
import { Burning, FIRE_AT, WordFire } from './fire';
import { pageRenderer } from './kit';

const TAU = Math.PI * 2;
/** Distance between two bundles of lines (world units; the camera floats one to two above the water). */
const DZ = 3.2;
/** Bundles drawn, the lines in one, and the pieces a line is drawn in. */
const BUNDLES = 60;
const LINES = 5;
const PIECES = 144;
/** A bundle's draw repeats after this many (and so does everything fixed to the water: DZ * IDS is its lap). */
const IDS = 1000;
const LAP = DZ * IDS;
/** The swells' wave numbers: a crest a bar, a crest every two beats, a cross sea, long waves away to the sun. */
const KA = TAU / 26, KB = TAU / 11, KC = 0.17, KD = TAU / 25;
/** The ride: how far a beat of it goes, how high above the sea the drop's first hill stands. */
const RIDE = 9;
const HILL = 24;
/** Curtains of the northern lights, arches of sun fire, sleepers of the track, sparks, bubbles. */
const CURTAINS = 20;
const ARCHES = 4, ARCH_LINES = 34;
const RIBBONS = 3, RIBBON_LINES = 7, TIES = 48;
const SPARKS = 1500;
const BUBBLES = 12;
/** The Sun's time-lapse (live/solines/): its steps, ten minutes each, a loop that lasts 64 beats; and how much of the sky a picture holds, in the Sun's radii from its middle: to both sides, up, down. */
const SUN_STEPS = 48;
const SUN_SIDE = 1.3, SUN_TOP = 1.3, SUN_FOOT = 0.86;

const f1 = (x: number): string => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };

/** What every shader of the scene shares: its uniforms, the sea, the ride, the sun. */
const WORLD = /* glsl */ `
precision highp float;
uniform float uSeed;
uniform sampler2D uSdf;
uniform sampler2D uNoise;   // the original's iChannel0: 64x64 RGBA noise
uniform float uReact[49];   // the original's sound input: [0..4] its lines, [5..24] its bubbles, [25..48] the far ones
uniform vec4 uSwp;          // the four swells' phases (radians)
uniform vec4 uSwa;          // and their heights
uniform vec4 uGiant;        // the giant wave: its height, its crest's distance, its face's length, half its width
uniform vec4 uEye;          // the camera: x, y; the way into the bundle under it; that bundle's number
uniform vec4 uRide;         // the ride: where on it we are (beats, mod 64), beats since the drop, how much of it there is, the arches
uniform vec4 uAir;          // the lines in the air: lifted 0..1, the curtains' light, their height; how still the water is (it mirrors them)
uniform vec4 uLine;         // the lines: light, their own waves' height, how many are lit (the intro), the trembling
uniform vec4 uSweep;        // two rings of light over the sea: distance and strength, twice
uniform vec4 uSun;          // the sun: elevation (tangent), radius, 0 a ball .. 1 the logo, half the logo's width
uniform vec4 uSun2;         // its light, its corona, its rays, the dusk it lights
uniform vec4 uGlass;        // the glass logo: height over the horizon, half width, how much of it, dark 1 .. white-hot 0
uniform vec4 uAiry;         // stars, clouds, halo, haze
uniform float uCrest;       // 1: only the crests of the swells are lit
uniform vec4 uRail;         // the rails on the water: their light, how far they reach; how much the track is the ride's own (0..1); the light through the giant wave's crest
uniform float uReach;       // the lights stand from this far away on (they come over us through a breakdown)
uniform float uFirst;       // the intro's first line of light: how far ahead it lies, in bundles
uniform vec4 uView;         // tan of half the view's height, its aspect, half the width a line spans per unit of distance
uniform vec4 uMove;         // its own move: the light's front (0 the horizon, 1 the frame's edge), half its width, the crest's light, its fling
uniform vec4 uMove2;        // how far the sun has sunk, the sunset, the light gone from the sea, 1 while a move is drawn
uniform mat3 uCam;          // the camera's right, up and back
uniform vec3 uIn, uOut, uLn, uLn2, uHot, uMidC, uDeep;   // the original's colour roles, from the live palette

const float DZ = ${f1(DZ)};
const float RIDE = ${f1(RIDE)};

float sq(float x) { return x * x; }   // pow() is undefined for a negative base (NaN on Metal)
vec4 noiseAt(vec2 uv) { return textureLod(uNoise, uv, 0.0); }
float fbm(vec2 uv) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noiseAt(uv).y; uv = uv * 2.03 + vec2(0.13, 0.37); a *= 0.5; }
  return s / 0.9375;
}

// ---- the sea: p = (x, distance ahead); height above still water ----
float crest(float a) { float c = 0.5 + 0.5 * cos(a); return c * c * 1.3 + c * 0.7 - 1.0; }
float giantAt(vec2 p) {
  if (uGiant.x <= 0.001) return 0.0;
  float u = (p.y - uGiant.y) / uGiant.z + 1.0;
  float f = u <= 0.0 ? 0.0 : u < 1.0 ? u * u * (1.6 - 0.6 * u) : exp(-sq((u - 1.0) * 2.6));
  return uGiant.x * f * exp(-sq(p.x / uGiant.w));
}
float seaAt(vec2 p) {
  float far = exp(-p.y * p.y * 3.0e-5);
  float h = uSwa.x * crest(uSwp.x + p.y * ${f1(KA)} + 0.7 * sin(p.x * 0.045))
          + uSwa.y * crest(uSwp.y + p.y * ${f1(KB)} - p.x * 0.05)
          + uSwa.z * sin(uSwp.z + p.y * ${f1(KC)} + p.x * 0.21)
          + uSwa.w * crest(p.y * ${f1(KD)} - uSwp.w + 0.5 * sin(p.x * 0.04));
  return h * far + giantAt(p);
}

// ---- the ride: a track through the air; s in beats from the start of a phrase ----
float hillAt(float since) { return 1.0 - smoothstep(0.6, 8.6, since); }   // the drop's first hill
vec2 rideAt(float s, float since) {
  return vec2(8.0 * sin(s * TAU / 32.0) + 4.5 * sin(s * TAU / 16.0 + 1.3),
              11.0 + 6.0 * sin(s * TAU / 16.0 - 0.6) + 2.0 * sin(s * TAU / 8.0) + ${f1(HILL)} * hillAt(since));
}
float bankAt(float s) { return -clamp(0.55 * (-0.308 * sin(s * TAU / 32.0) - 0.694 * sin(s * TAU / 16.0 + 1.3)), -0.6, 0.6); }

// how much of a line's light is there while its own move plays: by where it lies (0 the horizon, 1 the frame's edge)
float moveLight(float d) {
  if (uMove2.w <= 0.0) return 1.0;
  float s = clamp(2.6 / max(d, 0.5), 0.0, 1.2);
  float lit = 1.0 - smoothstep(uMove.x - uMove.y, uMove.x + uMove.y, s);
  return lit * (1.0 + uMove.z * exp(-sq((s - uMove.x) / (2.0 * uMove.y))));
}
float sweepAt(float d) {
  float l = log(max(d, 0.3));
  return uSweep.y * exp(-sq((l - log(max(uSweep.x, 0.3))) * 3.2)) + uSweep.w * exp(-sq((l - log(max(uSweep.z, 0.3))) * 2.6));
}
`;

/** The sky, the sun and the glass: for the sky itself, and for the water that mirrors it. */
const SKY = /* glsl */ `
float sdLogo(vec2 lp) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(lp, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(lp - q);
}
float logoAt(vec2 lp, float lod) {
  vec2 uv = vec2(lp.x * 0.5 + 0.5, lp.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, lod).r;
}
// Where a direction points on the plane that faces us at height y over the horizon (tangents; its middle is 0, 0). Far off behind us.
vec2 facing(vec3 dir, float y) {
  vec3 f = normalize(vec3(0.0, y, -1.0));
  vec3 up = vec3(0.0, -f.z, f.y);
  float c = dot(dir, f);
  return c > 0.06 ? vec2(dir.x, dot(dir, up)) / c : vec2(12.0);
}
vec2 sunQ(vec3 dir) { return facing(dir, uSun.x); }
float gWord = 0.0;           // which sun is being drawn: 0 the ball, 1 the word (while one gives way to the other, both)
float sunDist(vec2 q) { return gWord > 0.5 ? sdLogo(q / uSun.w) * uSun.w : length(q) - uSun.y; }
// the logo's light as a soft shape: it fades out beyond the picture's own box
float logoGlow(vec2 lp, float lod) {
  vec2 b = vec2(0.985, 0.235), c = clamp(lp, -b, b);
  return logoAt(c, lod) * exp(-length(lp - c) * 9.0);
}
// the light of the sun as a soft shape (rays, the water): blur in tangents
float sunSoft(vec2 q, float blur) {
  float ball = 1.0 - smoothstep(-blur, blur, length(q) - uSun.y);
  if (uSun.z <= 0.0) return ball;
  float word = logoGlow(q / uSun.w, clamp(log2(max(blur / uSun.w * 1024.0, 1.0)), 0.0, 7.0));
  return mix(ball, word, uSun.z);
}
vec2 glassP(vec3 dir) { return facing(dir, uGlass.x) / max(uGlass.y, 1e-3); }   // the logo faces us wherever the sun is

// Is the sky seen there, or does the sea or the giant wave stand before it? t: sideways, e: upwards (tangents, level).
float skySeen(float t, float e) {
  float ground = 0.0;
  if (uGiant.x > 0.0) ground = max(0.0, (uGiant.x * exp(-sq((uEye.x + t * uGiant.y) / uGiant.w)) - uEye.y) / max(uGiant.y, 1.0));
  return smoothstep(ground - 0.015, ground + 0.03, e);
}
float skySeenAt(vec3 dir) { return dir.z < -0.05 ? skySeen(dir.x / -dir.z, dir.y / -dir.z) : 1.0; }

// What passes through the air before the logo dims a little: the ride, the arches and the curtains go over the letters, and they are read through them.
// air: how much of it is in the air (0: it lies on the water, which hides the logo itself).
float clearOf(vec2 frag, float air) {
  if (air <= 0.0) return 1.0;
  vec2 v = (frag / uRes * 2.0 - 1.0) * vec2(uView.x * uView.y, uView.x);
  vec3 dir = normalize(uCam * vec3(v, -1.0));
  vec2 q = sunQ(dir);
  q.y += uMove2.x;
  float dim = 0.0;
  if (uSun.z > 0.0) {
    vec2 a = abs(q / uSun.w), soft = vec2(0.30, 0.35) * (1.0 - uRide.z);       // (over the ride its edge is close; among the lights it is soft)
    dim += 0.52 * uSun.z * (1.0 - smoothstep(1.0, 1.08 + soft.x, a.x)) * (1.0 - smoothstep(0.20, 0.30 + soft.y, a.y));
  }
  if (uGlass.z > 0.0) {
    vec2 b = abs(glassP(dir));
    dim += 0.45 * uGlass.z * (1.0 - smoothstep(1.0, 1.25, b.x)) * (1.0 - smoothstep(0.20, 0.42, b.y));
  }
  return 1.0 - clamp(dim, 0.0, 1.0) * clamp(air, 0.0, 1.0) * skySeenAt(dir);
}

// The dusk: the original's gradient around the sun, a band of haze on the horizon, no detail (the water mirrors it)
vec3 duskAt(vec3 dir, vec2 q) {
  float r = length(q * vec2(0.75, 1.15));
  vec3 c = mix(uIn, uOut, clamp(r * 1.25, 0.0, 1.0)) * 0.26 / (1.0 + r * r * 8.0);
  float set = 1.0 - 0.75 * uMove2.y;
  c += mix(uMidC, uHot, 0.3) * exp(-r * 6.0) * 0.26 * uSun2.x * set;
  c *= uSun2.w;
  float e = abs(dir.y);
  c += mix(uIn, uHot, 0.25 * exp(-r * 2.0)) * exp(-e * 26.0) * uAiry.w * (0.35 + 0.65 * exp(-abs(q.x) * 1.5));
  return c;
}
`;

/** The sky: dusk, stars, clouds, the sun (a ball or the logo) and the glass logo before it. */
const SKY_FS = FIRE_AT + /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSunA, uSunB, uSunC;   // the steps of the Sun's time-lapse before, at and after this moment
uniform vec3 uSunW;                      // and the share of each
uniform float uBurn;                     // how much of the word's fire there is (0: the fire's picture is an old one, and not looked at)
// ---- the ball: the real Sun, from NASA's Solar Dynamics Observatory (live/solines/) ----
// Three steps of its time-lapse, each by its share, at p in radii from its middle. Inside the rim they hold the face, outside it
// the loops and plumes that stand on it; both as square roots.
float sunRead(vec2 p, float px) {
  vec2 uv = vec2((p.x + ${f1(SUN_SIDE)}) / ${f1(2 * SUN_SIDE)}, (${f1(SUN_TOP)} - p.y) / ${f1(SUN_TOP + SUN_FOOT)});
  float lod = max(log2(px / uSun.y * float(textureSize(uSunB, 0).y) / ${f1(SUN_TOP + SUN_FOOT)}) - 0.35, 0.0);
  vec3 v = vec3(textureLod(uSunA, uv, lod).r, textureLod(uSunB, uv, lod).r, textureLod(uSunC, uv, lod).r);
  return sq(dot(v, uSunW));
}
vec3 ballFace(vec2 q, float px) {
  vec2 p = q / uSun.y;
  float r = min(length(p), 0.996);
  p *= r / max(length(p), 1e-4);
  // it seethes between the steps of the time-lapse: a slow drag, none at the rim
  vec2 w = vec2(fbm(p * 0.055 + vec2(uTime * 0.010, 0.0)), fbm(p * 0.055 + vec2(0.37, 0.11 - uTime * 0.010))) - 0.5;
  float f = sunRead(p + w * 0.030 * (1.0 - r * r), px);
  vec3 c = mix(uDeep * 0.22, mix(uDeep, uMidC, 0.72) * 0.66, smoothstep(0.05, 0.27, f));
  c = mix(c, uMidC * 1.22, smoothstep(0.20, 0.44, f));
  c = mix(c, mix(uHot, vec3(max(uHot.r, max(uHot.g, uHot.b))), 0.45) * 1.25, smoothstep(0.32, 0.88, f));
  c += mix(uMidC, uHot, 0.35) * sq(sq(r * r)) * 0.14;                          // more of its air lies along our sight at the rim
  return c * uSun2.x * 1.12 * (1.0 + 0.07 * uBeat);
}
vec3 ballFire(vec2 q, float px) {
  vec2 p = q / uSun.y;
  float r = max(length(p), 1e-3), s = max(r - 1.0, 0.0);
  // the loops rise on every beat and sink back
  float r2 = max(1.0 + (r - 1.0) / (1.0 + 0.26 * uBeat), 1.004);
  float f = r2 < 1.29 ? sunRead(p * (r2 / r), px) : 0.0;
  vec3 c = mix(uMidC * 1.15, uHot, smoothstep(0.22, 0.80, f) * exp(-s * 5.0)) * (0.40 * f + 1.20 * f * f) * (1.0 - 0.45 * exp(-s * 45.0));
  float way = atan(p.x, p.y + 1e-5);                                           // (it wraps straight down, under the horizon)
  float streams = pow(clamp(fbm(vec2(way * 0.715, s * 0.06 - uTime * 0.012)) * 1.35, 0.0, 1.0), 3.0);
  streams *= 0.35 + 1.3 * smoothstep(0.3, 0.7, noiseAt(vec2(way * 0.035 + 0.2, uTime * 0.0006)).x);   // some of them stronger
  c += mix(uLn2, uHot, 0.25) * exp(-s * 2.6) * (0.10 + 0.9 * streams) * 0.34;      // beyond the picture its light goes on in beams
  c += mix(uMidC, uHot, 0.5) * exp(-s * 16.0) * 0.08;
  return c * uSun2.y * uSun2.x * (1.0 - 0.14 * uBeat);                        // (they grow and thin out: no flash)
}

// ---- the burning word ----
vec3 wordFace(vec2 q, float sd) {
  // plasma: noise folded into threads, dragged by slower noise
  vec2 uv = q / uSun.w * 7.0;
  float t = uTime * 0.012;
  vec2 w = vec2(fbm(uv * 0.030 + vec2(t, 0.0)), fbm(uv * 0.030 + vec2(0.37, 0.11 - t))) - 0.5;
  float n = fbm(uv * 0.055 + w * 0.16 + vec2(0.0, t * 0.6));
  float m = fbm(uv * 0.15 + w * 0.30 - vec2(t, 0.0));
  float thread = pow(max(1.0 - abs(2.0 * m - 1.0), 0.0), 9.0);
  float cell = smoothstep(0.30, 0.70, n);
  vec3 c = mix(mix(uDeep, uMidC, 0.45) * 0.75, uMidC * 0.95, cell);
  float big = fbm(uv * 0.016 + vec2(-t, t * 0.7));                       // slow, wide shoals of heat
  c *= 0.62 + 0.75 * smoothstep(0.3, 0.7, big);
  c += mix(uMidC, uHot, 0.6) * smoothstep(0.55, 0.85, n) * 0.18;
  c += uHot * thread * 0.34;
  c = mix(c, uDeep * 0.35, (1.0 - smoothstep(0.22, 0.33, n)) * 0.28);     // spots
  c = mix(c, uHot, 0.75 * smoothstep(1.25, 1.6, uSun2.x));                // white-hot at the height of a breakdown
  float edge = clamp(1.0 + sd / (uSun.w * 0.034), 0.0, 1.0);              // 1 at the edge, 0 deep inside
  c += mix(uMidC, uHot, 0.7) * pow(edge, 6.0) * 0.42;                     // its edge burns
  return c * uSun2.x * (1.0 + 0.18 * uBeat) * 1.12;
}
// How much a place lies between the letters of the burning word: x for the flames (they leave it by its top and its ends),
// y, with no edge anywhere, for the glow, which only swells outside
vec2 between(vec2 q) {
  vec2 p = q / uSun.w;
  float ends = 1.0 - smoothstep(0.96, 1.05, abs(p.x)), top = (1.0 - smoothstep(0.185, 0.235, p.y)) * (1.0 - smoothstep(0.20, 0.27, -p.y));
  vec2 e = vec2(p.x * 0.82, p.y * 2.3);
  return gWord * vec2(ends * top, exp(-dot(e * e, e * e) * 1.6));
}
vec3 wordFire(vec2 q, float sd, float px) {
  float s = max(sd, 0.0), size = uSun.w * 0.25;
  vec2 flow = q / uSun.w * vec2(1.1, 0.7);
  float t = uTime * 0.020;
  float streams = pow(clamp(fbm(vec2(flow.x * 1.3, s * 0.5 - t * 1.4)) * 1.35, 0.0, 1.0), 3.0);
  vec2 btw = between(q);
  // the flames that stand on its edges (fire.ts); a glow behind a thin one would show through it: it stands back
  float heat = fireAt(q / uSun.w, px / uSun.w) * uBurn * (1.0 - 0.62 * btw.x), hot = 1.0 - exp(-heat * 1.05), back = exp(-heat * 4.0);
  vec3 body = uMidC * uMidC / max(max(uMidC.r, max(uMidC.g, uMidC.b)), 1e-3);     // the palette's colour, deeper: thin fire is never pale
  vec3 c = mix(mix(body * 1.5, uMidC * 1.45, smoothstep(0.08, 0.40, hot)), uHot, smoothstep(0.46, 0.92, hot) * 0.85) * hot * (1.15 - 0.32 * uBeat);   // (the page's bloom lifts it on the beat: it gives that back)
  c += mix(uLn2, uHot, 0.25) * exp(-s / size * 3.4) * (0.06 + 0.9 * streams) * 0.34 * (1.0 - 0.72 * btw.y) * back;
  c += mix(uMidC, uHot, 0.5) * exp(-s / size * 16.0) * 0.34 * (1.0 - 0.45 * btw.x);
  return c * uSun2.y * uSun2.x;
}
vec3 skyAt(vec3 dir, vec2 q, float detail) {
  vec3 c = duskAt(dir, q);
  float up = max(dir.y, 0.0);
  if (detail > 0.5) {
    float r = length(q);
    // clouds: long streaks in perspective, silver near the sun
    float cz = 0.16 / (up + 0.05);
    vec2 cuv = vec2(dir.x * cz * 0.42, cz * 0.30 + uTime * 0.0012);
    float cl = smoothstep(0.47, 0.80, fbm(cuv)) * smoothstep(0.0, 0.07, up) * uAiry.y;
    vec3 lit = mix(uOut * 0.05, mix(uIn, uHot, 0.4) * 0.55, exp(-r * 2.6)) * uSun2.w;
    c = mix(c, lit, cl * 0.75);
    // stars, two sizes; they thin out in the light of the sun
    float night = uAiry.x * smoothstep(0.02, 0.25, up) * (1.0 - cl);
    if (night > 0.01) {
      vec3 sd3 = dir / max(max(abs(dir.x), abs(dir.y)), abs(dir.z));
      vec2 suv = (abs(dir.z) >= abs(dir.x) && abs(dir.z) >= abs(dir.y) ? sd3.xy : abs(dir.y) >= abs(dir.x) ? sd3.xz + 3.0 : sd3.yz + 7.0);
      for (int i = 0; i < 2; i++) {
        float k = i == 0 ? 46.0 : 110.0;
        vec2 id = floor(suv * k), f = fract(suv * k) - 0.5;
        float h = hash21(id + float(i) * 31.0);
        vec2 o = (vec2(hash21(id + 1.7), hash21(id + 9.2)) - 0.5) * 0.7;
        float tw = 0.65 + 0.35 * sin(uTime * (1.0 + 2.0 * h) + h * 50.0);
        float s = exp(-dot(f - o, f - o) * (i == 0 ? 420.0 : 190.0)) * step(i == 0 ? 0.86 : 0.68, h) * tw;
        c += mix(uHot, uLn2, fract(h * 7.0) * 0.6) * s * night * (i == 0 ? 1.1 : 0.30) / (1.0 + 6.0 * uSun2.w * exp(-r * 2.0));
      }
    }
    // the halo: ice in the air around the sun, with its two mock suns
    if (uAiry.z > 0.01) {
      float ha = exp(-sq((r - 0.46) * 34.0)) * 0.5 + exp(-sq((r - 0.46) * 9.0)) * 0.16 * step(0.46, r);
      float dogs = exp(-dot((abs(q.x) - 0.47) * 14.0, (abs(q.x) - 0.47) * 14.0) - sq(q.y * 22.0));
      c += (mix(uLn2, uHot, 0.4) * ha * 0.32 + uHot * dogs * 0.32) * uAiry.z * smoothstep(0.0, 0.05, up);
    }
  }
  return c;
}
/** One of the two suns over the sky behind it. */
vec3 sunOver(vec3 sky, vec2 q, float word, float px) {
  gWord = word;
  float sd = sunDist(q);
  if (sd > 1.5) return sky;
  vec3 c = sky * (1.0 - 0.50 * between(q).y) + (word > 0.5 ? wordFire(q, sd, px) : ballFire(q, px));
  float in01 = 1.0 - smoothstep(-px, px, sd);
  return in01 > 0.0 ? mix(c, word > 0.5 ? wordFace(q, sd) : ballFace(q, px), in01 * smoothstep(0.0, 0.08, uSun2.x)) : c;
}
/** One of the two suns as the glass bends it. */
vec3 sunBent(vec3 sky, vec2 q, float word, float px) {
  gWord = word;
  float sd = sunDist(q);
  return mix(sky + (word > 0.5 ? wordFire(q, sd, px) : ballFire(q, px)) * 0.6, word > 0.5 ? wordFace(q, sd) : ballFace(q, px), 1.0 - smoothstep(-px, px, sd));
}
void main() {
  vec2 v = (vUv * 2.0 - 1.0) * vec2(uView.x * uView.y, uView.x);
  vec3 dir = normalize(uCam * vec3(v, -1.0));
  if (dir.y < -0.22) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }       // the sea covers it
  vec2 q = sunQ(dir);
  float sink = uMove2.x;
  q.y += sink;                                                                 // its own move: the sun goes down
  float px = 2.0 * uView.x / uRes.y;
  vec3 col = skyAt(dir, q, 1.0);
  if (q.x < 11.0) {
    vec3 bare = col;
    if (uSun.z < 1.0) col = sunOver(bare, q, 0.0, px);
    if (uSun.z > 0.0) col = mix(col, sunOver(bare, q, 1.0, px), smoothstep(0.0, 1.0, uSun.z));
  }
  // the glass logo: a rounded bevel from the distance field, the sky and the sun bent in it
  vec2 lp = glassP(dir);
  float behindIt = uGlass.z * uGlass.w * (1.0 - smoothstep(0.95, 1.25, abs(lp.x))) * (1.0 - smoothstep(0.20, 0.42, abs(lp.y)));
  col *= 1.0 - 0.38 * behindIt * smoothstep(0.35, 1.1, max(col.r, max(col.g, col.b)));   // the sun's hottest places are calmer behind it
  if (uGlass.z > 0.003 && abs(lp.x) < 1.4) {
    float g = sdLogo(lp);
    float gp = px / uGlass.y;
    float a = uGlass.z;
    col += uHot * (exp(-max(g, 0.0) * 26.0) * (0.02 + 0.06 * uBeat) + exp(-max(g, 0.0) * 60.0) * 0.07) * a * smoothstep(0.02, 0.5, uSun2.w) * step(0.0, g);
    col *= 1.0 - 0.55 * a * uGlass.w * exp(-max(g, 0.0) * 15.0);                 // the sun is shaded close around dark glass
    float inside = 1.0 - smoothstep(-gp, gp, g);
    if (inside > 0.0) {
      float e = 0.004;
      vec2 gr = vec2(sdLogo(lp + vec2(e, 0.0)) - sdLogo(lp - vec2(e, 0.0)), sdLogo(lp + vec2(0.0, e)) - sdLogo(lp - vec2(0.0, e))) / (2.0 * e);
      float t = clamp(-g / 0.028, 0.0, 1.0);
      float slope = (1.0 - t) / sqrt(max(1.0 - (1.0 - t) * (1.0 - t), 0.02));
      vec3 n = normalize(vec3(gr * slope * 0.6, 1.0));
      vec2 bq = q - n.xy * 0.16 * uGlass.y;
      vec3 behind = skyAt(normalize(dir - uCam * vec3(n.xy * 0.10 * uGlass.y, 0.0)), bq, 0.0);
      if (uSun.z <= 0.0) behind = sunBent(behind, bq, 0.0, px);
      else if (uSun.z >= 1.0) behind = sunBent(behind, bq, 1.0, px);
      else behind = mix(sunBent(behind, bq, 0.0, px), sunBent(behind, bq, 1.0, px), smoothstep(0.0, 1.0, uSun.z));
      float ecl = uGlass.w;
      vec3 face = behind * mix(0.30, 0.035, ecl) + mix(uMidC, uHot, 0.35 + 0.35 * t) * sq(1.0 - ecl) * 0.95;
      vec3 L = normalize(vec3(-0.45, 0.75, 0.55));
      float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 60.0);
      float rim = pow(max(1.0 - n.z, 0.0), 1.1) * (0.30 + 0.70 * smoothstep(-0.2, 0.9, dot(n.xy, vec2(-0.45, 0.89)) / max(length(n.xy), 1e-3)));
      float dawn = 0.10 + 0.90 * smoothstep(0.0, 0.6, uSun2.w);
      face += uHot * (spec * 1.6 + rim * (1.25 + 0.9 * uBeat)) * dawn;
      float sw = mix(-2.2, 2.2, smoothstep(0.0, 0.4, uBar));                     // a glint on each bar: starts and ends off the logo
      face += uHot * exp(-sq((lp.x + lp.y * 1.6 - sw) * 5.0)) * (1.0 - smoothstep(0.35, 0.45, uBar)) * (0.3 + 1.6 * (1.0 - t)) * uInt * dawn;
      float ang = length(n.xy) > 1e-4 ? atan(n.y, n.x) : 0.0;                    // atan(0, 0) is undefined (the flat face)
      face += pal(ang / TAU + uTime * 0.04) * rim * (0.4 + 0.5 * uBeat) * dawn;   // the bevel splits the light into the palette
      float fl = abs(fract(lp.y * 13.0 + 0.3 * sin(lp.x * 5.0 + uTime * 0.75)) - 0.5);
      face += uLn2 * smoothstep(0.42, 0.5, fl) * t * (0.16 + 0.30 * uBeat) * ecl * dawn;   // solines inside the glass
      col = mix(col, face, inside * a);
    }
    col += uHot * exp(-abs(g) / gp * 0.7) * (0.20 + 0.28 * uBeat) * a * (0.10 + 0.90 * smoothstep(0.0, 0.6, uSun2.w));   // the edge itself
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

/** The water: a dark mirror of the sky with the sun broken up on it, light through the tall waves, pools under the lines. */
const SEA_VS = /* glsl */ `
attribute vec2 aGrid;   // x -1..1, y the row's distance ahead
centroid varying vec3 vW;   // x, height, distance
void main() {
  float d = aGrid.y;
  float x = uEye.x + aGrid.x * (9.0 + max(d, 0.0) * uView.z);
  float h = seaAt(vec2(x, d));
  vW = vec3(x, h, d);
  gl_Position = projectionMatrix * viewMatrix * vec4(x, h, -d, 1.0);
}`;
const SEA_FS = /* glsl */ `
centroid varying vec3 vW;
uniform float uWay;     // how far the camera has come over the water (mod the lap)
uniform sampler2D uWind;   // a tile of a wind sea (windSea): its slopes to the side and ahead, and their squares
// One size of the wind's waves: the slope there, and what of it is too fine to be seen (x, y; z: how steep that is, squared).
// By whole turns of the tile over the water's lap, each size turned its own way.
vec3 waves(vec2 w, vec2 turn, vec2 run, float steep) {
  vec2 uv = vec2(w.x * turn.x + w.y * turn.y, w.y * turn.x - w.x * turn.y) + run * uTime;
  vec4 a = textureGrad(uWind, uv, dFdx(uv) * 1.5, dFdy(uv) * 1.5);
  vec2 g = vec2(a.x * turn.x - a.y * turn.y, a.x * turn.y + a.y * turn.x) / length(turn);
  return vec3(g * steep, max(a.z + a.w - dot(a.xy, a.xy), 0.0) * steep * steep);
}
vec4 soft(vec2 uv) {
  vec2 p = uv * 64.0 + 0.5, i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return textureGrad(uNoise, (i + f - 0.5) / 64.0, dFdx(uv), dFdy(uv));
}
void main() {
  vec2 p = vec2(vW.x, vW.z);
  vec3 toEye = vec3(uEye.x - vW.x, uEye.y - vW.y, vW.z);
  float dist = length(toEye);
  vec3 V = toEye / max(dist, 1e-3);
  float e = 0.12 + 0.012 * dist;
  float h0 = seaAt(p);
  vec2 g = vec2(seaAt(p + vec2(e, 0.0)) - h0, seaAt(p + vec2(0.0, e)) - h0) / e;
  // the wind's own waves on the swells, three sizes of them running over each other
  vec2 w = vec2(p.x, p.y + uWay);
  float t = uTime;
  float calm = 0.30 + 0.70 * clamp(uSwa.x + uSwa.y + uSwa.w + uGiant.x * 0.1, 0.0, 1.0);
  vec3 wind = waves(w, vec2(0.0375, 0.0125), vec2(0.004, 0.021), 0.070) + waves(w, vec2(0.1375, -0.0375), vec2(-0.012, 0.045), 0.105) + waves(w, vec2(0.45, 0.1375), vec2(0.03, 0.085), 0.085);
  float melt = 1.0 - 0.68 * uRide.z;                                            // from the ride, high above and fast, they melt together
  vec2 rip = wind.xy * calm * melt;
  float fine = sqrt(wind.z) * calm + 0.05 * uRide.z;                            // what is too fine to be seen makes the mirror dull
  vec3 N = normalize(vec3(-g.x - rip.x, 1.0, g.y + rip.y));
  vec3 R = reflect(-V, N);
  R.y = sqrt(R.y * R.y + 0.004 / (1.0 + dist * 0.05));                          // (a wave that leans away mirrors the horizon's haze: no hard fold)
  R = normalize(R);
  float F = 0.03 + 0.80 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
  vec2 q = sunQ(R);
  q.y += uMove2.x;
  // the sun on the water: every wave that leans the right way mirrors a piece of it; far off they melt into one road of light
  float size = mix(uSun.y, uSun.w * 0.25, uSun.z);
  float blur = 0.55 * size + 1.8 * fine;
  vec2 tall = vec2(1.0, mix(0.62, 0.30, uSun.z));
  float shape = sunSoft(q * tall, blur) * (1.0 + 1.3 * uSun.z), core = sunSoft(q * tall * 2.3, 0.6 * size + 1.8 * fine);
  // the road they lie on: the sun in the swells alone, drawn out toward us
  vec3 R0 = reflect(-V, normalize(vec3(-g.x * 0.6, 1.0, g.y * 0.6)));
  vec2 q0 = sunQ(normalize(vec3(R0.x, abs(R0.y) + 0.002, R0.z)));
  q0.y += uMove2.x;
  float road = sunSoft(q0 * vec2(1.15, 0.42), 1.1 * size) * (1.0 - uSun.z) * (0.45 + 1.1 * clamp(0.5 + 5.0 * rip.y, 0.0, 1.0));
  if (uGlass.z > 0.003) {
    vec2 b = abs(glassP(R));                                                      // (the word is one soft shade on the far water: near us each wave would show a scrap of it)
    float lg = 0.5 * uGlass.z * smoothstep(8.0, 60.0, dist) * (1.0 - smoothstep(0.75, 1.25, b.x)) * (1.0 - smoothstep(0.05, 0.45, b.y));
    shape = mix(shape, (1.0 - uGlass.w) * 0.9, lg);
    core *= 1.0 - lg * uGlass.w;
  }
  float lamp = 0.0;                                                             // the glass that shines by itself, in still water: drawn out toward us, broken by the ripples
  if (uGlass.z * (1.0 - uGlass.w) * uAir.w > 0.01) {
    vec2 m = glassP(normalize(vec3(R0.x + rip.x * 0.25, abs(R0.y) + 0.002 + rip.y * 0.10, R0.z)));
    lamp = logoGlow(m * vec2(1.0, 0.80), clamp(3.0 + 14.0 * fine, 3.0, 6.0)) * uGlass.z * (1.0 - uGlass.w) * uAir.w;
  }
  float above = 1.0 - uMove2.y;
  float near = 1.0 / (1.0 + 60.0 * fine * fine);                                // a wave seen whole is brighter than the road they make far off
  float up = uSun2.x * above * smoothstep(-0.02, 0.10, uSun.x + size);
  vec3 sunny = mix(uMidC * 1.2, uHot, 0.30);
  vec3 col = uDeep * 0.012 + duskAt(R, q) * F * 0.9 * (1.0 - 0.85 * min(road * up, 1.0));       // (where the sun stands the haze behind it is not seen)
  col += (sunny * (shape * shape * 0.45 + road * road * mix(0.60, 0.22, near)) + mix(uMidC, uHot, 0.72) * core * core * near * 0.95 * (1.0 - 0.75 * uSun.z)) * (0.16 + 0.42 * F) * up;
  col += mix(uOut, uMidC, 0.35) * 0.030 * clamp(0.4 + 6.0 * rip.y, 0.0, 1.6) * uSun2.w * above * (1.0 + uRide.z);   // and the open sky on their faces
  col += mix(uMidC, uHot, 0.6) * lamp * 0.36 * above;
  // light through the tall waves: thin water near a crest, seen against the sun
  float gi = giantAt(p);
  float back = max(dot(-V, normalize(vec3(0.0, uSun.x, -1.0))), 0.0);
  float thin = gi / max(uGiant.x, 1e-3);
  float lace = 0.55 + 0.9 * texture2D(uNoise, w * vec2(0.05, 0.0125) + vec2(0.0, t * 0.01)).x;
  col += mix(uMidC, uHot, thin * thin * 0.6) * pow(thin, 5.0) * back * back * lace * smoothstep(0.5, 6.0, uGiant.x) * uRail.w * uSun2.x * (1.0 - uMove2.y);
  float streak = texture2D(uNoise, w * vec2(0.22, 0.0125)).y * 0.6 + texture2D(uNoise, w * vec2(0.61, 0.025) + 0.3).z * 0.4;
  col += mix(uLn2, uHot, 0.3) * smoothstep(0.56, 0.86, streak) * smoothstep(0.04, 0.5, thin) * 0.16 * smoothstep(0.5, 6.0, uGiant.x) * min(1.6 * uRail.w, 1.0) * (0.5 + 0.8 * uKick * uInt) * (1.0 - uMove2.z);   // (they go with the light in the crest: under us they would beat over half the picture)
  float sw = smoothstep(0.3, 1.2, h0 - gi) * back;
  col += uMidC * sw * sw * 0.10 * uSun2.w * lace * (1.0 - uMove2.y);
  // pools of light under the nearest lines
  float qz = fract((p.y + uEye.z) / DZ + 0.5) - 0.5;
  float lit = smoothstep(120.0, 500.0, uLine.z);
  float pool = exp(-sq(qz * DZ / 0.8)) * exp(-p.y * 0.045) * smoothstep(0.5, 3.0, p.y) * (1.0 - uAir.x) * uLine.x * lit * moveLight(p.y);
  col += mix(uLn, uLn2, 0.5 + 0.5 * sin(p.x * 0.14 - uTime * 0.45)) * pool * (0.05 + 0.10 * sweepAt(p.y));
  // hairlines between the bundles: the water's own fine lines, bent by the ripples, in drifting patches
  float hq = (p.y + uEye.z) / DZ * 6.0 + 2.2 * (soft(w * vec2(0.00625, 0.00375) + vec2(t * 0.0008, 0.0)).x - 0.5) + sin(p.x * 0.31 + uTime * 0.2) * 0.5;
  float hw = fwidth(hq);
  float hair = (1.0 - smoothstep(0.0, 1.4 * hw + 0.02, abs(fract(hq) - 0.5))) * (1.0 - smoothstep(0.25, 0.7, hw));
  float some = smoothstep(0.42, 0.72, texture2D(uNoise, w * vec2(0.0125, 0.0125) + vec2(t * 0.002, 0.0)).z);
  col += mix(uLn, uLn2, 0.4) * hair * (0.02 + 0.12 * some + 0.06 * shape) * lit * uLine.x * moveLight(p.y) * (1.0 + sweepAt(p.y)) * (0.7 + 0.5 * uKick * uInt);
  // far water goes into the haze
  float fog = 1.0 - exp(-dist * 0.0035);
  vec3 hz = duskAt(vec3(-V.x, 0.012, -V.z), sunQ(normalize(vec3(-V.x, 0.012, -V.z))) + vec2(0.0, uMove2.x));
  col = mix(col, hz * mix(0.72, 0.40, road * up) + sunny * road * road * 0.62 * up, fog * fog * 0.9);   // (the road shines through it, up to the sun's foot)
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

/**
 * Lines of light: a ribbon that always faces us, some pixels wide, with a crisp core and a soft glow. Each user gives
 * `vec3 at(float u)`: the point at u (-1..1) along the line of this instance, and sets vCol and gWide (the core's half
 * width in pixels at 1080 lines) in `void look(float u, vec3 p)`.
 */
function lineVS(body: string): string {
  return /* glsl */ `
attribute vec2 aRib;     // x -1..1 along the line, y -1 or 1: its two sides
attribute float aIdx;    // which line
centroid varying vec3 vCol;
centroid varying float vSide;
centroid varying float vWide;   // half the ribbon over half the core
centroid varying float vAir;    // how much it is in the air (0: on the water)
float gWide = 1.0, gAir = 0.0;
${body}
void main() {
  float u = aRib.x;
  vec3 p = at(u);
  vec3 p2 = at(u + ${f1(2 / PIECES)});
  vCol = vec3(0.0);
  look(u, p);
  mat4 vp = projectionMatrix * viewMatrix;
  vec4 a = vp * vec4(p.x, p.y, -p.z, 1.0), b = vp * vec4(p2.x, p2.y, -p2.z, 1.0);
  vSide = aRib.y; vWide = 7.0; vAir = gAir;
  if (a.w < 0.15 || b.w < 0.15 || dot(vCol, vec3(1.0)) < 1e-4) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec2 dir = (b.xy / b.w - a.xy / a.w) * uRes;
  dir = dir / max(length(dir), 1e-4);
  float px = max(gWide, 0.35) * uRes.y / 1080.0;
  a.xy += vec2(-dir.y, dir.x) * aRib.y * px * vWide * 2.0 / uRes * a.w;
  gl_Position = a;
}`;
}
const LINE_FS = SKY + /* glsl */ `
centroid varying vec3 vCol;
centroid varying float vSide;
centroid varying float vWide;
centroid varying float vAir;
void main() {
  // (seen end on, a ribbon is thinner than a pixel, and MSAA would read its varyings far outside it: hence centroid, and the clamps)
  float side = min(abs(vSide), 1.0);
  float r = side * vWide;
  float edge = 1.0 - side;
  float a = exp(-r * r * 0.9) + 0.16 * edge * edge / (1.0 + r * 0.6);
  gl_FragColor = vec4(clamp(vCol, 0.0, 12.0) * a * clearOf(gl_FragCoord.xy, vAir), 1.0);
}`;

/** One of the sea's lines: the original's wave, riding the swells; in a breakdown it lifts off and hangs in the sky. */
const STRAND = /* glsl */ `
vec2 gRnd;               // the line's own two draws
float gUp;               // how far it has lifted
vec3 strand(float n, float k, float u) {
  float id = mod(uEye.w + n + 4.0 * ${f1(IDS)}, ${f1(IDS)});
  gRnd = vec2(hash21(vec2(id * 0.37 + 3.1, k * 7.3 + 1.0)), hash21(vec2(id * 0.61 + 9.7, k * 3.1 + 5.0)));
  float d = n * DZ - uEye.z;
  float x = uEye.x + u * (7.0 + max(d, 0.0) * uView.z) * (1.0 + 1.1 * uAir.x / (1.0 + max(d, 0.0) * 0.03));
  float react = uReact[int(k + 0.5)];
  // the original: sin(x * 4 * rnd + rnd * 7 + t * 0.75) * (0.01 + 0.15 * react)
  float s = sin(x * 0.95 * gRnd.x + gRnd.x * 7.0 + uTime * 0.75);
  float s2 = sin(x * 0.61 * gRnd.y + gRnd.y * 9.0 - uTime * 0.5);
  float amp = (0.05 + 0.70 * react) * uLine.y;
  if (uMove2.w > 0.0) amp *= 1.0 + uMove.w * exp(-sq((clamp(2.6 / max(d, 0.5), 0.0, 1.2) - uMove.x) / (2.0 * uMove.y)));
  float zz = d + s2 * 0.7 * min(uLine.y * 1.5, 1.0) + (k - 2.0) * 0.12;
  float y = seaAt(vec2(x, zz)) + 0.03 + 0.0035 * max(d, 0.0) + amp * (0.5 + 0.5 * s);
  y += uLine.w * (1.0 + cos(x * 1.9) * 0.6 + cos(x * 3.1 + gRnd.x * 6.0) * 0.4) * 0.5 * exp(-x * x * 0.010) * (0.6 + 0.4 * gRnd.y);   // it trembles
  vec3 p = vec3(x, y, zz);
  // in the air
  float late = hash21(vec2(id, 4.4)) * 0.45;
  gUp = smoothstep(late, late + 0.55, uAir.x);
  if (gUp > 0.0) {
    float t = uTime * 0.09;
    float fold = 5.5 * sin(x * 0.055 + gRnd.x * 6.0 + t) + 2.6 * sin(x * 0.16 - t * 1.7 + gRnd.y * 6.0) + 1.0 * sin(x * 0.37 + t * 2.3);
    vec3 q = vec3(x, 6.5 + 7.0 * hash21(vec2(id, 8.8)) + 0.165 * d + 0.9 * sin(x * 0.09 + t * 1.3 + gRnd.x * 5.0) + (k - 2.0) * 0.35, d + 6.0 + fold);
    p = mix(p, q, gUp * gUp * (3.0 - 2.0 * gUp));
    p.y += 2.0 * sin(gUp * PI) * gRnd.y;
  }
  return p;
}
`;
const seaLines = (mirror: boolean): string => STRAND + /* glsl */ `
// when a line comes on in the intro: the first one, those beside it, then all (each keeps its turn as we travel past it)
float orderOf(float n, float k, float rnd) {
  float away = abs(n - uEye.z / DZ - uFirst);
  return min(away * 6.0 + k * 1.2 + rnd * 3.0 * smoothstep(0.1, 0.9, away + k), 340.0) - 1.0;   // (the first is wholly on from the first frame)
}
// how far on it is when so many are (the later its turn, the more come on at once: the longer it takes)
float litAt(float order, float count) { return smoothstep(order, order * 1.4 + 1.5, count); }
vec3 at(float u) {
  vec3 p = strand(floor(aIdx / ${f1(LINES)}), mod(aIdx, ${f1(LINES)}), u);
  ${mirror ? 'p.y = -p.y;' : ''}
  return p;
}
void look(float u, vec3 p) {
  float n = floor(aIdx / ${f1(LINES)}), k = mod(aIdx, ${f1(LINES)});
  float d = n * DZ - uEye.z;
  float id = mod(uEye.w + n + 4.0 * ${f1(IDS)}, ${f1(IDS)});
  gAir = gUp;
  float here = mix(1.0, 0.22 + 0.78 * smoothstep(uReach - 14.0, uReach + 8.0, d + 0.01), gUp);
  float fog = exp(-d * mix(0.021, 0.019, gUp));
  float near = smoothstep(0.8, 3.4, d);
  float far = 1.0 - smoothstep(${f1((BUNDLES - 8) * DZ)}, ${f1((BUNDLES - 1) * DZ)}, d);
  // the intro: one line, then the ones beside it, then all of them
  float order = orderOf(n, k, gRnd.x);
  float lit = litAt(order, uLine.z);
  float cr = clamp((p.y - 0.5) * 0.5, 0.0, 1.0);
  float L = fog * near * far * lit * here * moveLight(d) * (1.0 + sweepAt(d) + 0.35 * cr) * (0.80 + 0.55 * uKick * uInt);
  float rise = 0.5 + 0.5 * seaAt(vec2(p.x, d)) / max(uSwa.x + uSwa.y + uSwa.z + uSwa.w, 0.05);
  L *= mix(1.0, 0.05 + 2.4 * smoothstep(0.35, 0.90, rise) * (1.0 + 0.008 * d), uCrest);
  float gather = clamp(uEye.y * DZ / max(d * d, 1.0) * 700.0 / 5.0, 0.18, 1.0);   // far lines fall together: share the light
  L *= mix(gather, k < 0.5 || abs(k - 2.0) < 0.5 ? 0.42 : 0.07, gUp);
  vec3 c = mix(uLn, uLn2, 0.5 + 0.5 * sin(p.x * 0.14 - uTime * 0.45 + id * 1.7));      // colour travels along the wave
  c = mix(uOut * 0.6, c, fog);
  c = mix(c, uHot, 0.25 * step(k, 0.5));
  vCol = c * L * uLine.x * (k < 0.5 ? 1.25 : 0.8);
  float blur = 1.0 + 9.0 * exp(-d * 0.30) * (1.0 - gUp);                    // out of focus right before the lens
  vCol *= 1.0 / (1.0 + 0.55 * (blur - 1.0));
  gWide = (k < 0.5 ? 1.25 : 0.85) * (1.0 + 1.2 / max(d, 1.0)) * blur;
  ${mirror ? 'vCol *= uAir.w * mix(0.16, 0.34, gUp) * step(p.y, 0.0); gWide *= mix(4.0, 1.6, gUp);' : ''}
}`;

/** The curtains that hang from the lifted lines: northern lights, and their mirror in the still water. */
const CURTAIN_VS = STRAND + /* glsl */ `
attribute vec2 aRib;     // x -1..1 along, y 0 the hem .. 1 the top
attribute float aIdx;
centroid varying vec4 vC;   // x along the line, y up the curtain, z light, w its own number
centroid varying vec3 vP;
void main() {
  float mir = step(${f1(CURTAINS)}, aIdx);
  float j = aIdx - mir * ${f1(CURTAINS)};
  float n = j * 2.0 + 1.0 + mod(uEye.w + 1.0, 2.0);                        // the same bundles as we travel
  vec3 p = strand(n, 2.0, aRib.x * 1.15);
  float d = n * DZ - uEye.z;
  float id = mod(uEye.w + n + 4.0 * ${f1(IDS)}, ${f1(IDS)});
  vec3 p2 = strand(n, 2.0, aRib.x * 1.15 + 0.01);
  vec2 along = p2.xz - p.xz, sight = p.xz - vec2(uEye.x, 0.0);
  float flat1 = abs(along.x * sight.y - along.y * sight.x) / max(length(along) * length(sight), 1e-3);   // 0 where a fold is seen edge on
  float tall = (6.0 + 10.0 * hash21(vec2(id, 2.2))) * uAir.z * gUp;
  p.y += aRib.y * tall;
  p.z += aRib.y * tall * 0.16;
  vC = vec4(p.x, aRib.y, gUp * smoothstep(0.5, 9.0, d) * exp(-d * 0.012) * (1.0 - smoothstep(${f1((CURTAINS * 2 - 6) * DZ)}, ${f1((CURTAINS * 2 - 1) * DZ)}, d)) * smoothstep(uReach - 14.0, uReach + 8.0, d + 0.01) * mix(1.0, 0.16 * smoothstep(0.05, 0.45, flat1), mir) * min(moveLight(d), 1.6) * (1.0 - uMove2.z), id);
  if (mir > 0.5) p.y = -p.y;
  vP = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, p.y, -p.z, 1.0);
}`;
const CURTAIN_FS = SKY + /* glsl */ `
centroid varying vec4 vC;
centroid varying vec3 vP;
void main() {
  float x = vC.x, v = clamp(vC.y, 0.0, 1.0);
  float t = uTime;
  float dim = uAir.y, sharp = 1.0;
  if (vP.y < 0.0) {                                                         // on the water: bent by the ripples where we see it
    float k = uEye.y / max(uEye.y - vP.y, 1e-3);
    vec2 w = vec2(mix(uEye.x, vP.x, k), vP.z * k);
    float r = sin(w.y * 2.3 + sin(w.x * 0.45 + t * 0.3) * 1.2 - t * 0.8) + 0.5 * sin(w.y * 4.7 - w.x * 0.6 + t * 1.1);
    sharp = 0.25;
    x += r * (0.16 + 0.010 * vP.z);
    v = clamp(v + r * 0.015, 0.0, 1.0);
    dim *= (0.85 + 0.16 * r) * uAir.w * smoothstep(-0.2, 0.5, 1.0 - k * 1.6 + 0.6);
  }
  float slow = texture2D(uNoise, vec2(x * 0.0021 + vC.w * 0.173, t * 0.0011 + vC.w * 0.37)).x;
  float mid = texture2D(uNoise, vec2(x * 0.0075 - t * 0.0016, vC.w * 0.29 + t * 0.0013)).y;
  float fine = texture2D(uNoise, vec2(x * 0.034 + t * 0.0021, vC.w * 0.53)).z;
  float ray = smoothstep(0.28, 0.78, slow) * (0.35 + 1.1 * smoothstep(0.35, 0.8, mid)) * mix(1.0, 0.55 + 0.75 * smoothstep(0.3, 0.8, fine), sharp);
  float reach = 1.4 + 2.6 * (1.0 - mid);                                    // some rays stand taller
  float fall = smoothstep(0.0, 0.035, v) * exp(-v * reach) * (1.0 - smoothstep(0.7, 1.0, v)) + 0.5 * exp(-sq(v * 22.0));
  vec3 c = mix(uLn2 * 1.1, uLn, smoothstep(0.03, 0.4, v));
  c = mix(c, uOut * 0.9, smoothstep(0.35, 0.95, v));
  float L = ray * fall * clamp(vC.z, 0.0, 1.0) * dim;
  gl_FragColor = vec4(c * L * clearOf(gl_FragCoord.xy, 1.0), 1.0);
}`;

/**
 * The ride: three ribbons of seven lines each (the track under us, two that wind about it) and the track's sleepers. In the
 * build the track alone is there, lying on the water: it draws itself up the face of the giant wave, over the crest.
 */
const TRACK = /* glsl */ `
vec3 laid(vec3 p, float l) {
  float x = l * (1.0 + 0.012 * p.z);
  vec3 w = vec3(x, seaAt(vec2(x, p.z)) + 0.20 + 0.004 * p.z, p.z);
  return mix(w, p, uRail.z);
}
vec3 at(float u) {
  float s0 = uRide.x, since = uRide.y;
  if (aIdx >= ${f1(RIBBONS * RIBBON_LINES)}) {                              // a sleeper: every half beat, across the track
    float j = aIdx - ${f1(RIBBONS * RIBBON_LINES)};
    float s = ceil(s0 * 2.0) * 0.5 + j * 0.5;
    float b = bankAt(s);
    vec2 r = rideAt(s, since + s - s0);
    float l = u * 1.25;
    return laid(vec3(r.x + l * cos(b), r.y - 1.0 + l * sin(b) - 0.10 * (1.0 - u * u), (s - s0) * RIDE), l);
  }
  float rib = floor(aIdx / ${f1(RIBBON_LINES)}), k = mod(aIdx, ${f1(RIBBON_LINES)});
  float a = u * 0.5 + 0.5;
  float s = s0 - 0.9 + 25.0 * a * a * 0.72 + 25.0 * a * 0.28;                // closer pieces near us
  vec2 r = rideAt(s, since + s - s0);
  float b = bankAt(s);
  float l = (k - 3.0) / 3.0;                                                 // the two rails, five solines weaving between them
  if (abs(l) < 0.99) l = l * 0.85 + 0.32 * sin(s * TAU / 64.0 * (16.0 - 2.0 * k) + k * 2.1 + uTime * 0.5);
  float wide = 1.25, up = -1.0;
  if (rib > 0.5) {
    float side = rib < 1.5 ? -1.0 : 1.0;
    float w = s * TAU / 16.0 + side * 1.1;
    r += vec2(side * (10.0 + 4.0 * sin(w)) + 3.0 * cos(w * 2.0), 4.0 * cos(w) + 2.0 * sin(w * 2.0 + side) + 2.0);
    b = 1.2 * sin(w + side) + s * TAU / 32.0 * side;
    wide = 2.1; up = 0.0;
  }
  return laid(vec3(r.x + l * wide * cos(b), r.y + up + l * wide * sin(b), (s - s0) * RIDE), l * wide);
}
void look(float u, vec3 p) {
  float ds = p.z / RIDE, since = uRide.y;
  gAir = uRail.z;                                                             // laid on the wave, or the ride's own
  float light = max(uRide.z, uRail.x * (1.0 - smoothstep(uRail.y * 0.8, uRail.y + 0.5, p.z))) * exp(-max(ds, 0.0) * 0.085) * smoothstep(-0.6, 0.6, ds) * (1.0 - uMove2.z);
  light *= 1.0 + 3.0 * (1.0 - uRail.z) * exp(-sq((p.z - uRail.y) * 0.4));                       // the end that is being laid burns
  float run = exp(-sq((ds - uPhase * 11.0) * 0.55)) * (1.0 - uPhase) * uInt;                   // a pulse of light runs ahead on every kick
  if (aIdx >= ${f1(RIBBONS * RIBBON_LINES)}) {
    float s = ceil(uRide.x * 2.0) * 0.5 + (aIdx - ${f1(RIBBONS * RIBBON_LINES)}) * 0.5;
    float onBeat = step(fract(s + 0.01), 0.1);
    vCol = mix(uLn2, uHot, onBeat * 0.7) * light * (0.22 + 0.55 * onBeat + 2.2 * run) * smoothstep(0.05, 0.6, ds);
    gWide = 1.1 + 2.0 / max(p.z, 1.0);
    return;
  }
  float rib = floor(aIdx / ${f1(RIBBON_LINES)}), k = mod(aIdx, ${f1(RIBBON_LINES)});
  float rail = step(0.99, abs(k - 3.0) / 3.0);
  vec3 c = mix(uLn, uLn2, 0.5 + 0.5 * sin((ds + uRide.x) * TAU / 64.0 * 9.0 + k * 0.8 + rib * 2.0));
  c = mix(c, uHot, rail * 0.55);
  light *= rib > 0.5 ? 0.55 * smoothstep(0.0, 2.0, ds) * uRail.z * smoothstep(5.0, 10.0, since) : 1.0;
  vCol = c * light * (0.55 + 0.75 * rail + 1.8 * run);
  gWide = (0.9 + 0.7 * rail) * (1.0 + 2.6 / max(p.z, 1.5));
}`;

/** Arches of sun fire over the ride, one a bar: loops of plasma like the sun's own. */
const ARCH = /* glsl */ `
float gT, gK, gSlot;
vec3 at(float u) {
  float a = clamp(u * 0.5 + 0.5, 0.0, 1.0);
  gT = a;
  float j = floor(aIdx / ${f1(ARCH_LINES)});
  gK = mod(aIdx, ${f1(ARCH_LINES)});
  float bar = ceil(uRide.x / 4.0 - 0.12) + j;
  gSlot = mod(bar, 16.0);
  float s = bar * 4.0;
  vec2 c = rideAt(s, uRide.y + s - uRide.x);
  vec3 h = vec3(hash21(vec2(gK, gSlot + 1.3)), hash21(vec2(gK * 1.7, gSlot + 6.1)), hash21(vec2(gK * 2.3, gSlot + 3.9)));
  float th = PI * a;
  float body = 0.35 + 0.65 * sin(th);                                        // tight at its feet, loose at its top
  float rx = 15.0 + 4.0 * hash11(gSlot + 0.5) + (h.x - 0.5) * 4.4 * body;
  float top = c.y + 9.0 + 3.0 * hash11(gSlot + 7.7) + (h.y - 0.5) * 4.6 * body;
  float lean = (hash11(gSlot + 4.2) - 0.5) * 9.0;
  float wob = 0.35 * sin(th * 5.0 + h.z * 20.0 + uTime * 0.9) * body;
  return vec3(c.x + cos(th) * rx + lean * sin(th) * 0.5 + wob, -0.6 + pow(max(sin(th), 0.0) + 1e-4, 0.72) * (top + 0.6) + wob * 0.6,
              (s - uRide.x) * RIDE + (h.z - 0.5) * 5.0 * body + lean * cos(th) * 0.4);
}
void look(float u, vec3 p) {
  float t = uTime;
  gAir = 1.0;
  float ds = p.z / RIDE;
  float far = exp(-max(ds, 0.0) * 0.04) * (1.0 - smoothstep(8.5, 10.5, ds));
  float grow = 1.0 - smoothstep(4.5, 9.5, ds);                               // the second one ahead still climbs out of the sea
  float climb = 1.0 - smoothstep(grow * 0.62 - 0.1, grow * 0.62, 0.5 - abs(gT - 0.5));
  float h = hash21(vec2(gK, gSlot + 1.3));
  float flow = texture2D(uNoise, vec2(gT * 0.35 - t * 0.035 * (h > 0.5 ? 1.0 : -1.0), gK * 0.137 + gSlot * 0.31)).x;
  float flick = 0.30 + 1.25 * smoothstep(0.35, 0.75, flow);
  float feet = 1.0 + 1.4 * exp(-min(gT, 1.0 - gT) * 14.0);
  float over = exp(-sq((ds - 0.4) * 0.55)) * exp(-uPhase * 3.0) * 1.0;       // the one we pass under flares on the bar
  float L = uRide.z * uRide.w * far * climb * flick * feet * (0.42 + 0.35 * uKick * uInt + over) * smoothstep(0.05, 0.5, ds) * (1.0 - uMove2.z);
  vCol = mix(mix(uMidC, uLn2, h), uHot, smoothstep(0.55, 1.0, flow) * 0.6 + 0.3 * step(h, 0.2)) * L * 0.62;
  gWide = (0.8 + 1.1 * step(h, 0.25)) * (1.0 + 7.0 / max(p.z, 3.0));
}`;

/** Sparks: light in the air we fly through (drawn long when we are fast), spray off the giant wave, and the burst of the drop. */
const SPARK = /* glsl */ `
uniform vec4 uSpark;     // the air's: light, how fast it passes; the spray's; the burst's
uniform float uWay;
float gL, gW;
vec3 at(float u) {
  float a = u * 0.5 + 0.5;
  float i = aIdx;
  vec3 h = vec3(hash11(i * 0.713 + 1.0), hash11(i * 1.371 + 5.0), hash11(i * 2.117 + 9.0));
  float t = uTime;
  gL = 0.0; gW = 0.8 + 0.8 * h.x;
  if (i < 620.0) {                                                           // the air: a box of it, fixed to the water
    float d = mod(h.z * 100.0 - uWay, 100.0);
    float x = uEye.x + (h.x - 0.5) * 70.0 + sin(t * 0.3 + h.y * 30.0) * 0.8;
    float up = fract(h.y + t * (0.12 + 0.3 * h.x) / 34.0);
    float y = up * 34.0 + max(uEye.y - 14.0, 0.0);
    float tw = 0.45 + 0.55 * sin(t * (0.8 + 2.0 * h.y) + h.x * 40.0);
    gL = uSpark.x * tw * smoothstep(0.5, 6.0, d) * (1.0 - smoothstep(60.0, 94.0, d)) * smoothstep(0.0, 0.05, up) * (1.0 - smoothstep(0.9, 1.0, up)) * (0.4 + 1.2 * h.x * h.x);
    return vec3(x, y, d + (0.05 + uSpark.y) * (a - 0.5));
  }
  if (i < 1120.0) {                                                          // spray: torn off the crest, blown back over us
    float life = fract(t * (0.35 + 0.25 * h.y) + h.z * 7.0);
    float l2 = life + a * 0.035;
    float x = (h.x - 0.5) * 2.4 * uGiant.w;
    float d = uGiant.y - l2 * (5.0 + 9.0 * h.y);
    float y = giantAt(vec2(x, uGiant.y)) + l2 * (5.5 + 5.0 * h.x) - l2 * l2 * 7.0;
    gL = uSpark.z * (1.0 - life) * smoothstep(0.0, 0.06, life) * (0.5 + h.z) * smoothstep(1.0, 3.0, d);
    return vec3(x, y, d);
  }
  float b = max(uRide.y, 0.0);                                               // the burst: what the crest was, thrown past us
  float z = h.z * 2.0 - 1.0, ph = h.x * TAU;
  vec3 dir = vec3(sqrt(max(1.0 - z * z, 0.0)) * cos(ph), sqrt(max(1.0 - z * z, 0.0)) * sin(ph) * 0.8 + 0.25, z * 0.5 + 0.75);
  float r = (6.0 + 46.0 * h.y) * (1.0 - exp(-(b + a * 0.22) * 0.55));
  gL = uSpark.w * exp(-b * 0.34) * (0.4 + 1.6 * h.y * h.y);
  gW *= 1.5;
  return vec3(uEye.x + dir.x * r, uEye.y + dir.y * r - 0.12 * b * b, 3.0 + dir.z * r);
}
void look(float u, vec3 p) {
  gAir = 1.0;
  float h = hash11(aIdx * 3.31 + 2.0);
  vCol = mix(uLn2, uHot, 0.35 + 0.65 * h) * gL * (0.55 + 0.45 * u) * (1.0 - uMove2.z);
  gWide = gW * (1.0 + 3.0 / max(p.z, 2.0));
}`;

/** The original's bubbles: they bob on the waves and swell with the sound; in a breakdown they rise like lanterns. */
const BUBBLE_VS = /* glsl */ `
attribute vec2 aRib;
attribute float aIdx;
uniform float uWay;
uniform vec4 uBub;       // their light, how far they have risen (0..1), the rising's own clock
centroid varying vec2 vQ;
centroid varying vec4 vB;   // light, px size, own number, how near the sun's side
void main() {
  float i = aIdx;
  vec4 h = vec4(hash11(i * 1.13 + 2.0), hash11(i * 2.71 + 7.0), hash11(i * 0.77 + 13.0), hash11(i * 3.19 + 21.0));
  float d = 3.0 + mod(h.x * 64.0 - uWay, 64.0);
  float side = h.y < 0.5 ? -1.0 : 1.0;
  float x = uEye.x + side * (1.6 + 17.0 * h.z * (0.35 + d * 0.022)) + 0.5 * sin(uTime * 0.21 + h.w * 20.0);
  float react = uReact[5 + int(mod(i, 20.0))];
  float r = 0.17 + 0.26 * h.w * h.w + 0.18 * react * h.z * uLine.y;
  float lap = fract(uBub.z * (0.7 + 0.1 * floor(h.z * 6.99)) + h.w);
  float y = seaAt(vec2(x, d)) + r * 1.9 + 0.10 * sin(uTime * 0.9 + h.x * 30.0);
  y = mix(y, 0.4 + lap * 15.0, uBub.y);
  float L = uBub.x * smoothstep(3.0, 6.0, d) * (1.0 - smoothstep(48.0, 66.0, d)) * mix(1.0, smoothstep(0.0, 0.08, lap) * (1.0 - smoothstep(0.7, 1.0, lap)), uBub.y);
  vec4 c = viewMatrix * vec4(x, y, -d, 1.0);
  float R = r * 1.25;
  vB = vec4(L * (1.0 - uMove2.z) * moveLight(d), r / max(-c.z, 0.1) / uView.x * uRes.y * 0.5, h.w, 0.0);
  vQ = aRib * 1.25;
  c.xy += aRib * R;
  gl_Position = L < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * c;
}`;
const BUBBLE_FS = /* glsl */ `
centroid varying vec2 vQ;
centroid varying vec4 vB;
void main() {
  float r = length(vQ);
  float aa = 1.2 / max(vB.y, 1.0);
  float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  float z = sqrt(max(1.0 - r * r, 0.0));
  float rim = pow(max(1.0 - z, 0.0), 2.2) * disc;
  float film = 0.5 + 0.5 * sin(r * 9.0 + vQ.y * 5.0 + vB.z * 30.0 + uTime * 0.6);
  vec3 c = mix(uLn, uLn2, film) * rim * 0.95 + uHot * rim * rim * 0.8;
  float hl = exp(-dot(vQ - vec2(-0.38, 0.42), vQ - vec2(-0.38, 0.42)) * 38.0);
  float sun = exp(-dot(vQ - vec2(0.0, -0.50), vQ - vec2(0.0, -0.50)) * vec2(14.0, 60.0).x) * z;    // the sun, upside down in it
  c += uHot * (hl * 1.1 + sun * 0.30 * uSun2.x) * disc;
  c += mix(uIn, uLn, 0.5) * 0.05 * disc + uHot * exp(-r * r * 3.0) * 0.03;
  gl_FragColor = vec4(c * vB.x * (0.8 + 0.4 * uBeat), 1.0);
}`;

/** In front of it all: the sun's rays streaming past the letters and over the crest, dust in their light, the drop's ring. */
const AIR_FS = /* glsl */ `
varying vec2 vUv;
uniform vec3 uLens;      // the drop's bang: how far its ring has run, how bright it is, the burst of the word itself
float sunLight(vec2 v) {
  vec3 dir = uCam * vec3(v, -1.0);
  vec3 dn = normalize(dir);
  vec2 q = sunQ(dn);
  q.y += uMove2.x;
  float L = sunSoft(q, 0.05 + 0.02 * uSun.w * uSun.z);
  L *= skySeenAt(dn);                                                          // the sea hides it, and the crest of a giant wave
  if (uGlass.z > 0.003) L *= 1.0 - logoAt(glassP(dn), 3.0) * uGlass.z * uGlass.w;
  return L;
}
void main() {
  vec2 v = (vUv * 2.0 - 1.0) * vec2(uView.x * uView.y, uView.x);
  vec3 col = vec3(0.0);
  // where the sun is on the screen
  vec3 sd = normalize(vec3(0.0, uSun.x - uMove2.x, -1.0));
  vec3 sv = transpose(uCam) * sd;
  if (uSun2.z > 0.003 && sv.z < -0.15) {
    vec2 c = sv.xy / -sv.z;
    vec2 st = (c - v) * (0.88 / 22.0);
    vec2 q = v + st * hash21(gl_FragCoord.xy * 0.731 + fract(uTime * 7.0) * 61.0);
    float sum = 0.0, w = 1.0;
    for (int i = 0; i < 22; i++) { sum += sunLight(q) * w; w *= 0.945; q += st; }
    float ry = sum / 22.0;
    float lump = 0.6 + 0.8 * fbm(vec2(atan(v.y - c.y, v.x - c.x + 1e-5) * 0.55, uTime * 0.006));   // some beams are stronger
    float over = (1.0 - 0.9 * sunLight(v)) * (1.0 - 0.75 * uSun.z * skySeenAt(uCam * vec3(v, -1.0)) * exp(-dot(sunQ(uCam * vec3(v, -1.0)) / uSun.w * vec2(0.8, 2.0), sunQ(uCam * vec3(v, -1.0)) / uSun.w * vec2(0.8, 2.0)) * 1.2));                                    // they stream from it, not over it
    col += mix(uLn2, uHot, 0.30) * ry * ry * lump * over * uSun2.z * 0.62 * (1.0 + 0.4 * uBeat);
    vec2 dg = v * 62.0 + vec2(uTime * 0.6, uTime * 0.35);
    vec2 did = floor(dg);
    float dh = hash21(did);
    float dust = (1.0 - smoothstep(0.0, 0.09, length(fract(dg) - 0.5 - (vec2(hash21(did + 1.3), hash21(did + 9.1)) - 0.5) * 0.7))) * step(0.84, dh);
    col += uHot * dust * ry * 2.4 * uSun2.z;
  }
  // the drop: the word bursts, once, and a ring of light opens from it (the corners stay dark)
  if (uLens.y > 0.003) {
    vec2 c = sv.z < -0.15 ? sv.xy / -sv.z : vec2(0.0);
    float r = length((v - c) * vec2(0.8, 1.0));
    float ring = exp(-sq((r - uLens.x) * 7.0)) + 0.35 * exp(-sq((r - uLens.x * 0.72) * 12.0));
    col += mix(uMidC, uLn2, 0.4) * ring * uLens.y;
    vec2 far = (v - c) * vec2(0.62, 1.25);
    col += (uHot * exp(-dot(far, far) * 7.0) + uMidC * exp(-dot(far, far) * 1.9) * 0.55) * uLens.z;
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

// ---- The story as numbers ----

/** Everything that differs from chapter to chapter. A change of chapter eases every one of them. */
interface Look {
  /** Bundles of lines that pass under us in a beat. */
  speed: number;
  /** Heights of the swells: a crest a bar, a crest every two beats, a cross sea, long waves away to the sun. */
  a: number; b: number; c: number; d: number;
  /** The camera: height over the water, pitch, roll, yaw (radians), the view's height (degrees). */
  eye: number; pitch: number; roll: number; yaw: number; fov: number;
  /** The sun: how high its middle stands (tangent), its radius, 1 when it is the logo, half the logo's width; its light, corona, rays. */
  sunY: number; sunR: number; word: number; wordW: number; hot: number; corona: number; rays: number;
  /** The glass logo: height, half width, how much of it, dark (1) or white-hot (0). */
  glassY: number; glassW: number; glass: number; dark: number;
  /** The sky: the dusk's light, stars, clouds, the halo, the haze on the horizon. */
  dusk: number; stars: number; clouds: number; halo: number; haze: number;
  /** The lines: light, their own waves, how many are lit (a power of 2), the other colour roles, only the swells' crests lit. */
  line: number; wave: number; count: number; route: number; crests: number;
  /** The lines in the air: lifted, the curtains' light and height, how far away the nearest stands. */
  lift: number; veil: number; tall: number; reach: number;
  /** The giant wave: height, its crest's distance; the spray off it; the camera tipping over at its top. */
  giant: number; crest: number; spray: number; tip: number;
  /** The rails up the giant wave: their light, how much of the way to its crest they are laid. */
  rail: number; laid: number;
  /** How much of the page's colour split on the kick; the light through the giant wave's crest; the kick's jolt of the camera, the intro's trembling line, the outro's rings. */
  split: number; lip: number; jolt: number; tremble: number; rings: number;
  /** The ride, its arches, sparks in the air, bubbles and how far they have risen. */
  ride: number; arch: number; spark: number; bubble: number; rise: number;
}

const clamp01 = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);
const smooth = (x: number): number => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const finite = (x: number, fallback: number): number => (typeof x === 'number' && isFinite(x) ? x : fallback);
const mod = (x: number, n: number): number => ((x % n) + n) % n;

/** The groove, as it is after its sunrise; the other chapters say what differs. */
const GROOVE: Look = {
  speed: 1, a: 0.62, b: 0.12, c: 0.16, d: 0,
  eye: 1.5, pitch: 0.02, roll: 0, yaw: 0, fov: 56,
  sunY: 0.17, sunR: 0.255, word: 0, wordW: 0.62, hot: 0.88, corona: 0.8, rays: 0.7,
  glassY: 0.20, glassW: 0.28, glass: 1, dark: 1,
  dusk: 1, stars: 0.15, clouds: 0.9, halo: 0, haze: 0.5,
  line: 1, wave: 1, count: 10, route: 0, crests: 0,
  lift: 0, veil: 0, tall: 1, reach: 0,
  giant: 0, crest: 90, spray: 0, tip: 0, rail: 0, laid: 0, split: 0.4, lip: 0.7, jolt: 0.004, tremble: 0, rings: 0,
  ride: 0, arch: 0, spark: 0.25, bubble: 1, rise: 0,
};

/** The groove's four views, one a phrase (Frame.variant): low into the sun, a high glide, a turn to the side with a halo, low and wide. */
const VIEWS: Partial<Look>[] = [
  { eye: 1.5, roll: 0, yaw: 0, route: 0, halo: 0, fov: 56 },
  { eye: 3.6, roll: 0.05, yaw: -0.10, route: 1, halo: 0, fov: 60, pitch: -0.05 },
  { eye: 1.9, roll: -0.05, yaw: 0.13, route: 0, halo: 1, fov: 64, pitch: 0.05 },
  { eye: 1.4, roll: 0.02, yaw: 0.04, route: 1, halo: 0.4, fov: 50, pitch: 0.03 },
];

/** The peak's flights, one a phrase: the open sky; through curtains of light; low over a high sea; the curtains again, wider. */
const FLIGHTS: Partial<Look>[] = [
  { },
  { lift: 0.55, veil: 0.75, tall: 1.2, stars: 0.9, dusk: 0.42 },
  { a: 1.5, b: 0.35, clouds: 0.9, dusk: 0.70, line: 1.15 },
  { lift: 0.75, veil: 0.65, tall: 1.6, stars: 0.9, dusk: 0.38, fov: 70 },
];

/** What a chapter's numbers are made from. */
interface At {
  /** How far through the chapter, beats since the last drop, the music's position, drops so far, the phrase's view. */
  p: number; since: number; pos: number; drops: number; view: number;
  /** Beats since the chapter began, and how many it has in all (null: nobody knows). */
  beats: number; len: number | null;
}

/** Is there room for `n` beats more from the beginning of the 64 that are running? By ear nobody knows: then there is. */
const room = (at: At, n: number): boolean => at.len === null || at.len - 64 * Math.floor(at.beats / 64) >= n;
/**
 * One great wave in a groove, in the first half of every 64 beats after the first: it comes from the horizon, the sun and the word
 * go down behind it, it lifts us, and on the phrase's first beat we are on its top and both are there again. Its height, and how far off its crest is (under 0: behind us).
 */
export function swellOf(at: At): [number, number] {
  const b = at.beats - 64 * Math.floor(at.beats / 64);
  if (at.beats < 64 || !room(at, 48)) return [0, 90];
  const far = b < 24 ? lerp(120, 17, Math.pow(b / 24, 0.85)) : Math.max(17 - 2.15 * (b - 24), -40);
  return [9 * smooth(b / 12) * (1 - smooth((b - 40) / 6)), lerp(far, 120, smooth((b - 47) / 15))];   // (it has gone by the time its crest is put back)
}
/** On the ride the word sets once in 64 beats, and is up again on the first beat of a phrase. How far down it is. */
export function setOf(at: At): number {
  const b = at.beats - 64 * Math.floor(at.beats / 64);
  return room(at, 56) ? smooth((b - 24) / 9) * (1 - smooth((b - 34.5) / 10)) : 0;   // (the picture follows some two beats late)
}

/**
 * The numbers of a chapter at a moment of it. Pure, and right for a chapter of any length: what must arrive (the crest,
 * the sun's rise) hangs on p, what must go on for as long as the music does hangs on the music's position.
 */
export function chapterLook(chapter: Chapter, at: At): Look {
  const p = clamp01(at.p), pos = at.pos;
  const again = Math.min(2, Math.max(0, at.drops - (chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0))); // a second time: bigger
  const v = VIEWS[mod(Math.round(at.view), VIEWS.length)];
  const L = Object.assign({}, GROOVE);
  if (chapter === 'intro') {
    const more = smooth((p - 0.12) / 0.88);
    return Object.assign(L, {
      speed: 0.45 * more * more, a: 0.26 * more * more, b: 0, c: 0.05 * more,
      eye: 1.25, pitch: 0.055, fov: lerp(46, 54, more),
      sunY: lerp(-0.52, -0.31, p), hot: 0.8, corona: 0.5, rays: 0.5 * more, glass: smooth((p - 0.3) / 0.6), glassY: 0.17,
      dusk: lerp(0.10, 0.62, more), stars: lerp(1, 0.6, p), clouds: 0.5 * more, haze: lerp(0.10, 0.5, more),
      split: 0.25, tremble: 0.34, line: lerp(2.3, 1.05, more), wave: 0.05 + 0.75 * more * more, count: 10 * Math.pow(more, 0.9),
      arch: 0, spark: 0.12 + 0.15 * more, bubble: 0.8 * smooth((p - 0.5) / 0.5),
    } as Partial<Look>);
  }
  if (chapter === 'groove') {
    // (from its top we see all of the sea's lines at once: they are dimmer then, or every kick would light half the picture)
    const [giant, crest] = swellOf(at), low = clamp01(giant / 5), high = low * smooth((14 - crest) / 12) * (1 - smooth((-crest - 14) / 22));
    return Object.assign(L, v, { sunY: lerp(0.09, 0.20, p), sunR: lerp(0.235, 0.28, p), glassY: lerp(0.12, 0.21, p), a: lerp(0.46, 0.84, p), dusk: lerp(0.85, 1.1, p), clouds: lerp(1, 0.6, p),
      giant, crest, line: 1 - 0.55 * high, eye: lerp(v.eye as number, 1.6, low), lip: lerp(0.7, 0.04 + 1.1 * smooth((crest - 7) / 9), low) });   // (the sun shines through it until we are on its top)
  }
  if (chapter === 'breakdown') {
    // its way hangs on p, so a long one arrives somewhere: low before one far curtain; the lights come over us; and at the
    // end we have tipped up into their crown, and the logo has risen into the middle of it
    const drift = Math.sin(pos * TAU / 64), after = at.drops > 0, way = smooth(p), up = smooth((p - 0.18) / 0.74);
    const far = 1 - smooth(p / 0.5), high = lerp(0.115, 0.60, smooth((p - 0.40) / 0.50));
    const rises = smooth(Math.max((p - 0.05) / 0.21, ((at.beats || 0) - 8) / 34));   // (the glass goes under with the sun, and comes up alone: after 42 beats at the latest, however long this is)
    return Object.assign(L, {
      speed: 0.22, a: 0, b: 0, c: 0.02, eye: 1.5 + 1.6 * up + 0.3 * Math.sin(pos * TAU / 32),
      pitch: lerp(0.035, 0.23, way) + 0.27 * up + 0.03 * Math.sin(pos * TAU / 64 + 1.1), yaw: 0.10 * drift, roll: 0.035 * Math.sin(pos * TAU / 32 + 0.6), fov: lerp(52, 68, way) + 8 * up,
      // the first time the sun has gone under; after a drop the logo that was the sun glows on the horizon like an ember
      sunY: after ? high : lerp(-0.25, -0.34, p), word: after ? 1 : 0, wordW: lerp(0.42, 0.70, up), hot: after ? lerp(0.55, 1.6, up) : 0.55, corona: after ? lerp(0.35, 0.6, up) : 0.4, rays: after ? lerp(0.25, 0.5, up) : 0.15,
      glass: after ? 0 : 1, glassY: lerp(-0.26, high, rises), glassW: lerp(0.34, 0.58, up), dark: lerp(0.33, 0.02, up),
      dusk: lerp(0.42, after ? 0.18 : 0.26, p), stars: 0.9, clouds: 0.12, haze: 0.42, line: 0.95, wave: 0.55, route: again % 2 ? 1 - 0.6 * way : 0.6 * way,
      lift: 1, veil: 0.50 + 0.38 * way + 0.45 * far + 0.08 * again, tall: 1.1 + 0.7 * far + 1.35 * up + 0.35 * again, reach: lerp(96, -8, clamp01(p / 0.58)),
      arch: 0, spark: 0.30, bubble: 0.75, rise: 1,
    } as Partial<Look>);
  }
  if (chapter === 'build') {
    const swell = smooth(p / 0.5) * (1 - 0.75 * smooth((p - 0.5) / 0.35)), climb = smooth((p - 0.28) / 0.72);
    const big = 1 + 0.25 * again;
    return Object.assign(L, {
      speed: 0.8 + 2.4 * p * p, a: (0.35 + 1.75 * swell) * big, b: 0.10 + 0.40 * swell, c: 0.15, eye: 1.6,
      pitch: 0.02 + 0.03 * climb, roll: 0.03 * Math.sin(pos * TAU / 16) * p, fov: lerp(60, 66, climb),
      sunY: lerp(0.02, 0.20, smooth(p * 1.4)), sunR: 0.27, word: at.drops > 0 ? 1 : 0, wordW: 0.42, hot: 0.95 + 0.5 * climb, corona: 0.8 + 0.8 * climb, rays: 0.7 + 1.5 * climb,
      glass: at.drops > 0 ? 0 : 1 - smooth((p - 0.42) / 0.26), glassY: 0.21, glassW: 0.28,   // (gone once the wave stands before it: its ends would peep out)
      dusk: 0.75 + 0.45 * climb, stars: 0.5 * (1 - climb), clouds: 0.5 + 0.4 * climb, haze: 0.5, wave: 1 + 0.15 * swell - 0.45 * climb, line: 1 + 0.15 * climb, route: again % 2 ? 1 : 0,
      giant: 23 * big * smooth((p - 0.22) / 0.70), crest: lerp(90, 13, Math.pow(clamp01((p - 0.22) / 0.78), 0.62)), spray: smooth((p - 0.45) / 0.45), tip: smooth((p - 0.965) / 0.035),
      jolt: 0.004 + 0.006 * p * p, lip: 0.7 + 0.7 * p, rail: smooth((p - 0.34) / 0.16), laid: clamp01((p - 0.34) / 0.5),
      arch: 0, spark: 0.3 + 0.6 * p, bubble: 1 - climb,
    } as Partial<Look>);
  }
  if (chapter === 'drop' || chapter === 'peak') {
    const fall = chapter === 'drop' ? Math.exp(-at.since * 0.28) : 0;
    const breath = Math.sin(pos * TAU / 32), set = chapter === 'peak' ? setOf(at) : 0;
    const ride = Object.assign(L, {
      speed: RIDE / DZ, a: 0.75, b: 0.2, c: 0.3, eye: 1.6, pitch: 0, roll: 0, yaw: 0, fov: 66 + 14 * fall + 1.5 * breath,
      sunY: 0.27, word: 1, wordW: lerp(0.95, 1.16, fall) + 0.02 * breath * (1 - fall) + 0.03 * again, hot: 1.0 + 0.2 * fall, corona: 0.9 + 0.5 * fall + 0.15 * again, rays: 0.55 + 0.6 * fall,
      glass: 0, dusk: chapter === 'peak' ? lerp(0.60, 0.42, p) : 0.60, stars: 0.6, clouds: 0.5, haze: 0.40, wave: 1, line: 0.62, route: mod(Math.round(at.view) + again, 2),
      split: lerp(0.5, 1, fall), ride: 1, arch: chapter === 'drop' ? smooth((at.since - 2) / 4) : 1, spark: chapter === 'peak' ? 0.8 + 0.7 * p : 0.8, bubble: 0,
    } as Partial<Look>, chapter === 'peak' ? FLIGHTS[mod(Math.round(at.view), FLIGHTS.length)] : {});
    // the word sets into the sea, and the northern lights take the sky until it rises again
    if (set > 0) {
      ride.sunY = lerp(ride.sunY, -0.75, set); ride.rays *= 1 - set; ride.corona *= 1 - 0.5 * set; ride.dusk *= 1 - 0.45 * set; ride.stars = lerp(ride.stars, 1, set);
      ride.lift = lerp(ride.lift, 0.8, set); ride.veil = lerp(ride.veil, 0.6, set); ride.tall = lerp(ride.tall, 1.6, set); ride.reach = 44 * set;   // (they stand off: none sweeps over us with nothing before it)
    }
    return ride;
  }
  // the outro: held for as long as the track winds down
  return Object.assign(L, {
    speed: 0.4, a: 0, b: 0, c: 0.05, d: 0.95, eye: 4.8 + 0.4 * Math.sin(pos * TAU / 32), pitch: 0.03, roll: 0.02 * Math.sin(pos * TAU / 32), yaw: 0.05 * Math.sin(pos * TAU / 64), fov: 58,
    sunY: lerp(-0.08, -0.17, p) + 0.012 * Math.sin(pos * TAU / 32), sunR: 0.60, hot: 0.85 - 0.12 * p, corona: 0.75, rays: 0.8,
    glassY: 0.19, glassW: 0.44, glass: 1, dark: 1,
    dusk: lerp(0.80, 0.55, p), stars: lerp(0.45, 0.9, p), clouds: 0.9, halo: 0, haze: 0.65, wave: 0.22, crests: 1, line: 1.1, split: 0.25, rings: 1, route: at.drops > 0 ? 1 : 0,
    arch: 0, spark: 0.3, bubble: 0.7,
  } as Partial<Look>);
}

/** What falls with the drop's hit (a function of the beats since): it follows at once. */
const FALLS: Array<keyof Look> = ['fov', 'wordW', 'hot', 'corona', 'rays', 'arch', 'split'];
/** Beats a chapter takes to arrive from another one: a breakdown slowly; the drop is there at once. */
const ARRIVE: Record<Exclude<Chapter, 'drop'>, number> = { intro: 4, groove: 6, breakdown: 10, build: 6, peak: 3, outro: 10 };

/** Height of a wave's crest (the shader's own, for the camera that rides it). */
function crestOf(a: number): number { const c = 0.5 + 0.5 * Math.cos(a); return c * c * 1.3 + c * 0.7 - 1; }
/** The sea's height over still water at x and a distance ahead (the shader's seaAt), from the uniforms uSwp, uSwa and uGiant. */
export function seaHeight(x: number, d: number, phase: THREE.Vector4, tall: THREE.Vector4, giant: THREE.Vector4): number {
  const h = tall.x * crestOf(phase.x + d * KA + 0.7 * Math.sin(x * 0.045)) + tall.y * crestOf(phase.y + d * KB - x * 0.05)
    + tall.z * Math.sin(phase.z + d * KC + x * 0.21) + tall.w * crestOf(d * KD - phase.w + 0.5 * Math.sin(x * 0.04));
  const g = (d - giant.y) / giant.z + 1, over = (g - 1) * 2.6, wide = x / giant.w;
  const wall = giant.x <= 0.001 || g <= 0 ? 0 : g < 1 ? g * g * (1.6 - 0.6 * g) : Math.exp(-over * over);
  return h * Math.exp(-d * d * 3e-5) + giant.x * wall * Math.exp(-wide * wide);
}
/** Height and way of the ride (the shader's rideAt and bankAt). */
export function rideAt(s: number, since: number): { x: number; y: number; bank: number } {
  const w = TAU / 32, u = clamp01((since - 0.6) / 8);
  const x = 8 * Math.sin(s * w) + 4.5 * Math.sin(2 * s * w + 1.3);
  const y = 11 + 6 * Math.sin(2 * s * w - 0.6) + 2 * Math.sin(4 * s * w) + HILL * (1 - u * u * (3 - 2 * u));
  const turn = 0.55 * (-0.308 * Math.sin(s * w) - 0.694 * Math.sin(2 * s * w + 1.3));
  return { x, y, bank: -Math.max(-0.6, Math.min(0.6, turn)) };
}

/**
 * The original's spectrum row (Shadertoy's microphone texture, iChannel1 row 0), made from the page's beat:
 * a body falling from the bass to the highs, each band on its own part of it, the kick pumping the low end,
 * all scaled by the intensity. f is the position along the row (0 = bass).
 */
function spectrum(f: number, bass: number, mid: number, high: number, kick: number, intensity: number): number {
  const g = Math.min(1, Math.max(0, intensity));
  let s = 0.30 + 0.30 * Math.pow(1 - f, 1.5) * (0.5 + 0.5 * g);
  s += Math.min(bass, 1.2) * 0.22 * (1 - f) * (1 - f);
  s += Math.min(mid, 1.2) * 0.16 * Math.exp(-((f - 0.4) * 3.5) * ((f - 0.4) * 3.5));
  s += Math.min(high, 1.2) * 0.20 * f * f;
  s += kick * g * 0.42 * Math.pow(1 - f, 2.5);
  return s > 1 ? 1 : s > 0 ? s : 0; // NaN (no audio yet) reads as 0
}

/** Where the shader samples the spectrum: its lines, its bubbles, the far bubbles (see uReact). */
const REACT_AT: number[] = [];
for (let i = 0; i < 5; i++) REACT_AT.push(i / 5);
for (let i = 0; i < 20; i++) REACT_AT.push(i / 20);
for (let i = 0; i < 24; i++) REACT_AT.push(i / 24);

/** 64x64 RGBA noise: the original's stock 'RGBA Noise Small' (iChannel0), made here. */
function noiseTexture(): THREE.DataTexture {
  const n = 64 * 64 * 4;
  const data = new Uint8Array(n);
  let s = 0x2f6b1d3;
  for (let i = 0; i < n; i++) {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    data[i] = ((t ^ (t >>> 14)) >>> 0) & 255;
  }
  const tex = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Turns numbers of a wave spectrum (re, im, by whole waves a tile) into the waves themselves, in place: n a power of 2, `step` from one number to the next. */
function unmix(re: Float32Array, im: Float32Array, from: number, step: number, n: number): void {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = from + i * step, b = from + j * step, x = re[a], y = im[a]; re[a] = re[b]; im[a] = im[b]; re[b] = x; im[b] = y; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    for (let k = 0; k < len >> 1; k++) {
      const c = Math.cos(TAU * k / len), s = Math.sin(TAU * k / len);
      for (let i = k; i < n; i += len) {
        const a = from + i * step, b = a + (len >> 1) * step, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}
let wind: THREE.DataTexture | null = null;
/**
 * A tile of a wind sea, 512 x 512, the same on every run: thousands of waves, each size with its share, most of them running
 * the wind's way (toward us). It holds their slopes to the side and ahead (one on average) and the squares of both, so that a coarser level of
 * it still knows how steep the waves are that it no longer shows.
 */
function windSea(): THREE.DataTexture {
  if (wind) return wind;
  const n = 512, re = new Float32Array(n * n), im = new Float32Array(n * n);
  let s = 0x51ed27;
  const draw = function (): number { s = Math.imul(s ^ (s >>> 15), 0x85ebca6b) + 0x6d2b79f5 | 0; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; };
  for (let ky = -90; ky <= 90; ky++) for (let kx = -90; kx <= 90; kx++) {
    const k = Math.hypot(kx, ky);
    if (k < 2.5 || k > 90) continue;
    // a wave (kx, ky) with its own phase; as slopes: to the side in the real part, ahead in the imaginary one
    const way = ky / k, size = Math.pow(k, -2.15) * Math.exp(-k * k / 2200) * (0.12 + 0.88 * way * way) * Math.sqrt(-2 * Math.log(1 - 0.999 * draw())), turn = TAU * draw();
    const a = size * Math.cos(turn), b = size * Math.sin(turn), at = ((ky + n) % n) * n + (kx + n) % n, back = ((n - ky) % n) * n + (n - kx) % n;
    re[at] += -b * kx - a * ky; im[at] += a * kx - b * ky;               // i k h, with h = a + ib
    re[back] += -b * kx + a * ky; im[back] += -a * kx - b * ky;          // and its other half, that makes the height a real number
  }
  for (let i = 0; i < n; i++) unmix(re, im, i * n, 1, n);
  for (let i = 0; i < n; i++) unmix(re, im, i, n, n);
  let sum = 0;
  for (let i = 0; i < n * n; i++) sum += re[i] * re[i] + im[i] * im[i];
  const one = 1 / Math.sqrt(sum / (n * n)), data = new Uint16Array(n * n * 4), half = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n * n; i++) { const x = re[i] * one, y = im[i] * one; data[i * 4] = half(x); data[i * 4 + 1] = half(y); data[i * 4 + 2] = half(x * x); data[i * 4 + 3] = half(y * y); }
  wind = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  wind.wrapS = wind.wrapT = THREE.RepeatWrapping;
  wind.minFilter = THREE.LinearMipmapLinearFilter; wind.magFilter = THREE.LinearFilter; wind.generateMipmaps = true; wind.anisotropy = 16;
  wind.needsUpdate = true;
  return wind;
}

/** How far under the horizon the sun sinks at the end of its sunset (tangents below the horizon, from its top). */
export const SUN_UNDER = 0.16;
/** Where the light's front starts and ends a move, less its half width (1 = the frame's lower edge). */
export const FRONT_HOME = 1.25;

/**
 * Its own move as the shader's two uniforms, a pure function of the frame's change fields (and of how high the sun
 * stands, `lift`, which the move does not touch): so a change that runs back undoes itself, and while no own move
 * plays every value is exactly 0 (the usual picture).
 * `m`: how far the sun has gone down: its own exit, or its own entrance played backwards.
 */
export function moveUniforms(f: Frame, lift: number, move: THREE.Vector4, move2: THREE.Vector4): void {
  const m = !f.own ? 0 : clamp01(f.exit > 0 ? finite(f.exit, 0) : 1 - finite(f.arrive, 1));
  if (!(m > 0)) {
    move.set(0, 0, 0, 0);
    move2.set(0, 0, 0, 0);
    return;
  }
  const drop = f.moment === 'drop' && !(f.exit > 0);
  const entrance = !(f.exit > 0);
  // The light leaves the sea first and then the sun sets (and, backwards, the sun rises and then the light rolls
  // in). On a drop it is all in the beat: the sun is up in its first half and the crest crosses the sea after it.
  const eL = drop ? clamp01(m / 0.9) : smooth(clamp01(m / 0.8));
  const eS = drop ? smooth(clamp01((m - 0.55) / 0.45)) : smooth(clamp01((m - 0.3) / 0.7));
  // The front's half width is a share of the move, so a short one (a drop at 174 BPM: 20 frames) lights each line
  // over several frames, not one.
  const beats = Math.max(1, finite(f.moveBeats, 1));
  const w = Math.min(0.55, Math.max(0.2, 1.4 / beats));
  // Where the front is: well past the frame's edge at home (every line lit, in the corners of a rolled camera too:
  // a line there lies at up to 1.1), past the horizon when the light is gone. Its height on the screen closes on the
  // horizon a little faster at first, as a sea in perspective asks.
  const front = (FRONT_HOME + 2 * w) * Math.pow(1 - eL, 1.6) - w;
  // the crest: none at home (it has faded before the front leaves the frame's edge), none once the sea is dark
  const sb = Math.sin(Math.PI * eL);
  const bell = sb * sb;
  const crest = (drop ? 2.0 : entrance ? 1.4 : 0.8) * bell;
  const fling = (drop ? 2.5 : 0.6) * bell;
  const sink = eS * (Math.max(0, finite(lift, 0)) + SUN_UNDER);
  move.set(front, w, crest, fling);
  move2.set(sink, eS, eL, 1);
}

const STILL = new THREE.Vector4();
const WHITE = new THREE.Color(1, 1, 1);
/** The same hue at no more than luminance m: bright palettes (cyan, acid, white) would flood the bloom otherwise. */
function cap(c: THREE.Color, m: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return l > m ? c.multiplyScalar(m / l) : c;
}

/** Ribbons for `count` lines, `pieces` long. */
function ribbons(count: number, pieces: number, lowSide: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const rib = new Float32Array((pieces + 1) * 4), idx = new Uint16Array(pieces * 6);
  for (let i = 0; i <= pieces; i++) {
    const x = -1 + 2 * i / pieces;
    rib.set([x, lowSide, x, 1], i * 4);
    if (i < pieces) idx.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
  }
  const which = new Float32Array(count);
  for (let i = 0; i < count; i++) which[i] = i;
  g.setAttribute('aRib', new THREE.BufferAttribute(rib, 2));
  g.setAttribute('aIdx', new THREE.InstancedBufferAttribute(which, 1));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((pieces + 1) * 6), 3)); // three asks for one; the shaders make their own
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.instanceCount = count;
  return g;
}

/** The water: rows closer together near us, out to the horizon. */
function seaGeometry(): THREE.BufferGeometry {
  const cols = 150, rows = 250;
  const g = new THREE.BufferGeometry();
  const grid = new Float32Array((cols + 1) * (rows + 1) * 2), idx: number[] = [];
  let o = 0;
  for (let j = 0; j <= rows; j++) {
    const d = -9 + Math.pow(3000, j / rows) - 1;
    for (let i = 0; i <= cols; i++) { grid[o++] = -1 + 2 * i / cols; grid[o++] = d; }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = j * (cols + 1) + i;
    idx.push(q, q + 1, q + cols + 1, q + cols + 1, q + 1, q + cols + 2);
  }
  g.setAttribute('aGrid', new THREE.BufferAttribute(grid, 2));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((cols + 1) * (rows + 1) * 3), 3));
  g.setIndex(idx);
  return g;
}

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Solines implements Scene {
  name = 'Solines';
  /** How much of the page's colour split it takes, by chapter (update). */
  split = 0.4;
  kind: Kind = 'both';
  bloom = 0.45;
  /** It tells its own story, and draws the drop's whole bang itself (the page adds no flash). */
  story: OwnStory = { drop: 'own' };
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 4000);
  /**
   * Its own exit and entrance (transitions-interface.md): the sunset and the sunrise over its sea. It leaves at a
   * breakdown slowly (the light goes out of the sea, then the sun sets: a calm dusk for the fade) and at a phrase
   * in three beats; it comes in at a breakdown slowly, at a return or a phrase in three beats, and on a drop
   * inside the beat. A return away from it takes the page's pick.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: {
      drop: { own: 1, under: 'cut' },
      break: { own: 8, under: 'fade' },
      return: { own: 3, under: 'fade' },
      phrase: { own: 3, under: 'fade' },
    },
  };
  /** The scene's own uniforms, one set for all its materials. */
  readonly u = {
    uSeed: { value: 0 },
    uNoise: { value: noiseTexture() },
    uReact: { value: new Float32Array(REACT_AT.length) },
    uSwp: { value: new THREE.Vector4() }, uSwa: { value: new THREE.Vector4() },
    uGiant: { value: new THREE.Vector4(0, 90, 34, 30) }, uEye: { value: new THREE.Vector4() },
    uRide: { value: new THREE.Vector4() }, uAir: { value: new THREE.Vector4() },
    uLine: { value: new THREE.Vector4() }, uSweep: { value: new THREE.Vector4(1, 0, 1, 0) },
    uSun: { value: new THREE.Vector4() }, uSun2: { value: new THREE.Vector4() }, uGlass: { value: new THREE.Vector4() },
    uAiry: { value: new THREE.Vector4() }, uView: { value: new THREE.Vector4(0.5, 16 / 9, 1.2, 0) },
    uMove: { value: new THREE.Vector4() }, uMove2: { value: new THREE.Vector4() },
    uCam: { value: new THREE.Matrix3() },
    uIn: { value: new THREE.Color() }, uOut: { value: new THREE.Color() }, uLn: { value: new THREE.Color() }, uLn2: { value: new THREE.Color() },
    uHot: { value: new THREE.Color() }, uMidC: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() },
    uSunA: { value: null as THREE.Texture | null }, uSunB: { value: null as THREE.Texture | null }, uSunC: { value: null as THREE.Texture | null }, uSunW: { value: new THREE.Vector3(0, 1, 0) },
    uWind: { value: windSea() }, uBurn: { value: 0 },
    uCrest: { value: 0 }, uFirst: { value: 3 }, uReach: { value: 0 }, uRail: { value: new THREE.Vector4() }, uWay: { value: 0 }, uSpark: { value: new THREE.Vector4() }, uBub: { value: new THREE.Vector4() }, uLens: { value: new THREE.Vector3() },
  };
  private stock = new Stock('solines');
  /** Its hint over another scene (hints.ts). */
  hint: SolinesHint;
  /** The flames on the word, and how they burn. */
  private fire = new WordFire();
  private burning: Burning = { t: 0, tall: 0.3, power: [1, 1, 1, 1, 1], low: 0.1 };
  /** The Sun's time-lapse, and whether the graphics card has all of it: a step sent over when it is first seen would hold that frame up. */
  private sun: THREE.Texture[] = [];
  private sent = false;
  private mirror: THREE.Mesh;
  private veils: THREE.Mesh;
  private track: THREE.Mesh;
  private arches: THREE.Mesh;
  private bubbles: THREE.Mesh;
  // the numbers on screen, those a change of chapter began from, those it goes to, and how far that change is
  private cur: Look = Object.assign({}, GROOVE);
  private aim: Look = Object.assign({}, GROOVE);
  private from: Look = Object.assign({}, GROOVE);
  private shift = 1;
  private shiftBeats = 1;
  private chapter: Chapter | null = null;
  /** The chapter before this one was an entrance of its own (the intro, the drop); this one is the first since the scene came in. */
  private opened = false;
  private began = true;
  /** How far through it the picture is, and the furthest the music has been in it: p, and beats. */
  private p = 0;
  private high = 0;
  private deep = 0;
  /** The beats of it that the picture has told: they run with the music, and go softly where that jumps. */
  private inn = 0;
  /** The great wave on the sea is the groove's own. */
  private swell = false;
  private sought = false;  // a hot cue has taken us on inside this chapter
  private snap = true;
  /** How far we have come over the water, in bundles of lines; and the one with the intro's first line. */
  private way = 0;
  private line = 3;
  /** The last beat position seen, when, and the music's position in its bars (0..64). */
  private beat = NaN;
  private seenAt = NaN;
  private pos = 0;
  /** The music's position the last drop came at. */
  private dropAt = -Infinity;
  private rise = 0;
  private voice = 0;
  private hush = 1;

  constructor() {
    const u = Object.assign({}, U, this.u, this.fire.uniforms);
    const add = (geo: THREE.BufferGeometry, vs: string, fs: string, order: number, o: THREE.ShaderMaterialParameters = {}): THREE.Mesh => {
      const m = new THREE.ShaderMaterial(Object.assign({
        uniforms: u, vertexShader: GLSL_COMMON + WORLD + vs, fragmentShader: GLSL_COMMON + WORLD + fs,
        transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
      }, o));
      const mesh = new THREE.Mesh(geo, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.scene.add(mesh);
      return mesh;
    };
    const quad = new THREE.PlaneGeometry(2, 2);
    const solid = { transparent: false, blending: THREE.NoBlending };
    for (let i = 0; i < SUN_STEPS; i++) {
      const t = this.stock.picture('sun-' + (i < 10 ? '0' : '') + i + '.webp');
      t.format = THREE.RedFormat;                                            // grey: a quarter of the memory
      this.sun.push(t);
    }
    this.lapse(0);
    this.hint = new SolinesHint(this.sun, { side: SUN_SIDE, top: SUN_TOP, foot: SUN_FOOT });
    add(quad, QUAD_VS, SKY + SKY_FS, 0, Object.assign({ depthTest: false }, solid)).onBeforeRender = (r) => {
      if (this.sent) return;
      this.sent = true;
      this.sun.forEach(function (t) { r.initTexture(t); });
    };
    add(seaGeometry(), SEA_VS, SKY + SEA_FS, 1, Object.assign({ depthWrite: true }, solid));
    // the mirrored lines and curtains lie under the water: drawn over it without its depth, only where it is still
    this.mirror = add(ribbons(BUNDLES * LINES, PIECES, -1), lineVS(seaLines(true)), LINE_FS, 2, { depthTest: false });
    this.veils = add(ribbons(CURTAINS * 2, PIECES, 0), CURTAIN_VS, CURTAIN_FS, 2, { depthTest: false });
    add(ribbons(BUNDLES * LINES, PIECES, -1), lineVS(seaLines(false)), LINE_FS, 3);
    this.track = add(ribbons(RIBBONS * RIBBON_LINES + TIES, PIECES, -1), lineVS(TRACK), LINE_FS, 4);
    this.arches = add(ribbons(ARCHES * ARCH_LINES, 64, -1), lineVS(ARCH), LINE_FS, 5);
    this.bubbles = add(ribbons(BUBBLES, 1, -1), BUBBLE_VS, BUBBLE_FS, 6);
    add(ribbons(SPARKS, 1, -1), lineVS(SPARK), LINE_FS, 7);
    add(quad, QUAD_VS, SKY + AIR_FS, 8, { depthTest: false });
  }

  /** Its materials (the tests read them). */
  materials(): THREE.ShaderMaterial[] { return this.scene.children.map((o) => (o as THREE.Mesh).material as THREE.ShaderMaterial); }

  /** Every file the scene is made of (Scene.load). */
  load(): Promise<void> {
    if (pageRenderer) pageRenderer.domElement.addEventListener('webglcontextrestored', () => { this.sent = false; });
    return Promise.all([this.stock.load(), this.fire.load()]).then(function () { /* both are in */ });
  }
  /** The passes it draws by itself, for the page's warm-up. */
  passScenes(): THREE.Object3D[] { return this.fire.passes(); }

  /** The Sun at a moment of its time-lapse (steps, in a loop): three of them, so that it is as sharp between two as on one. */
  private lapse(at: number): void {
    const n = SUN_STEPS, near = Math.round(at), d = at - near, u = this.u;
    u.uSunA.value = this.sun[mod(near - 1, n)]; u.uSunB.value = this.sun[mod(near, n)]; u.uSunC.value = this.sun[mod(near + 1, n)];
    u.uSunW.value.set(0.5 * (0.5 - d) * (0.5 - d), 0.75 - d * d, 0.5 * (0.5 + d) * (0.5 + d));
  }

  enter(): void {
    this.u.uSeed.value = Math.floor(Math.random() * 1000);
    this.snap = true;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
  }

  update(f: Frame): void {
    const a = f.audio, s = f.story, u = this.u;
    const int = clamp01(finite(a.intensity, 0.6)), kick = clamp01(finite(a.kick, 0)), phase = clamp01(finite(a.beatPhase, 0));
    // entered, or come back to after an absence: nothing is left of what was on screen then
    const now = finite(a.time, 0);
    const first = this.snap || !(Math.abs(now - this.seenAt) < 1), begins = first || s.chapter !== this.chapter;
    this.seenAt = now;
    // ---- the music's position: its beats, counted from its bars ----
    const beat = finite(a.beatPos, finite(this.beat, 0));
    const step = first || !isFinite(this.beat) ? 0 : beat - this.beat;
    const beats = step > 0 ? Math.min(step, 2) : 0;                       // a jump of the clock is not travel
    this.beat = beat;
    const count = finite(a.beatIndex, 0) + phase;                         // the engine's: from the phrase, set anew on a drop
    if (first || s.chapter === 'drop' && (begins || a.onDrop)) this.pos = mod(count, 64);
    else {
      // it runs with the beat; a new count of the bar (a loop, a correction) is met by going a little faster or slower,
      // so nothing on screen ever stops or runs back
      const off = mod(count - this.pos - beats + 2, 4) - 2;
      this.pos = mod(this.pos + beats + Math.max(-0.5 * beats, Math.min(0.5 * beats, off * (1 - Math.exp(-beats * 0.8)))), 64);
    }
    const pos = this.pos;

    // ---- the chapter's numbers ----
    if (begins) {
      this.opened = !first && (this.chapter === 'intro' || this.chapter === 'drop');
      this.began = first;
      if (first) { this.voice = clamp01(finite(s.vocal, 0)); this.way = this.rise = 0; this.hush = 1; this.line = 3; }
      this.high = this.deep = 0;
      this.from = Object.assign({}, this.cur);
      this.shift = first || s.chapter === 'drop' ? 1 : 0;                  // the drop is there on its first frame, whole
      if (s.chapter !== 'drop') this.shiftBeats = ARRIVE[s.chapter];
      this.p = clamp01(finite(s.p, 0));
      this.chapter = s.chapter;
    }
    // how far through it: a loop of a few beats does not take the picture back, a jump far back does
    const inn = Math.max(0, finite(s.beatsIn, 0)), p = clamp01(finite(s.p, 0));
    if (begins) this.sought = false; else if (inn > this.deep + beats + 2) this.sought = true;
    if (inn < this.deep - 8.5) { this.high = p; this.deep = inn; }
    this.high = Math.max(this.high, p); this.deep = Math.max(this.deep, inn);
    this.p += (this.high - this.p) * (1 - Math.exp(-beats * 1.5));        // an estimate may step: the picture does not
    this.inn = begins ? this.deep : this.inn + beats + (this.deep - this.inn - beats) * (1 - Math.exp(-beats * 1.5));
    this.shift = Math.min(1, this.shift + beats / this.shiftBeats);
    if (s.chapter === 'drop' && (begins || a.onDrop)) this.dropAt = beat - (a.onDrop ? 0 : inn);   // (a loop inside the drop rides on)
    else if (first || beat < this.dropAt) this.dropAt = -Infinity;        // the clock was set back: that drop is no longer behind us
    const fell = isFinite(this.dropAt) ? Math.min(999, beat - this.dropAt) : 999;
    const to = chapterLook(s.chapter, { p: this.p, since: fell, pos, drops: Math.max(0, finite(s.drops, 0)), view: finite(f.variant, 0) + u.uSeed.value,
      beats: Math.max(0, this.inn), len: s.beatsLeft === null || s.beatsLeft === undefined ? null : inn + Math.max(0, finite(s.beatsLeft, 0)) });
    // the groove's great wave comes and goes with the beats. Where the decks jump, or the groove ends under it, it sinks where it is; only then may its crest be anywhere else
    const had = this.cur, was = this.aim;
    if (first || s.chapter === 'drop') this.swell = false;
    else if (s.chapter === 'groove' && !begins) {
      this.swell = true;
      if (was.giant > 0.01 && (Math.abs(to.crest - was.crest) > 0.1 + 8 * beats || was.giant - to.giant > 0.05 + 2.5 * beats)) { to.giant = Math.max(0, was.giant - 2.5 * beats); to.crest = was.crest; }
      else to.giant = Math.min(to.giant, was.giant + 2.5 * beats);
    } else if (this.swell) {
      const way = to.crest - had.crest;
      if (had.giant > 0.01 && to.giant < 0.01) to.crest = had.crest;
      else if (Math.abs(way) > 0.5) to.crest = had.crest + Math.max(-25 * beats, Math.min(25 * beats, way));
      else this.swell = false;
    }
    // The build's wave after a cue on into it: it comes over some beats, until it is where the build has it
    else if (this.sought && s.chapter === 'build') {
      const high = was.giant + Math.max(-4 * beats, Math.min(4 * beats, to.giant - was.giant)), far = was.crest + Math.max(-12 * beats, Math.min(12 * beats, to.crest - was.crest));
      this.sought = high !== to.giant || far !== to.crest || this.high - this.p > 0.005;   // (its progress is still on its way there, too)
      to.giant = high; to.crest = far;
    }
    // (a new view of the same chapter eases by itself: the numbers aimed at follow the chapter's softly)
    const c = this.cur, aim = this.aim, e = smooth(this.shift);
    const soft = 1 - Math.exp(-Math.max(0, finite(f.dt, 0)) * 1.1);
    for (const k of Object.keys(to) as (keyof Look)[]) {
      const at = begins || k === 'crest' || k === 'giant' || s.chapter === 'drop' && FALLS.indexOf(k) >= 0;
      aim[k] = at ? to[k] : aim[k] + (to[k] - aim[k]) * soft;
      c[k] = e < 1 ? lerp(this.from[k], aim[k], e) : aim[k];
    }
    this.snap = false;

    // ---- how far we come: in time with the beat ----
    const shove = (1 - Math.pow(1 - phase, 3) - phase) * int;            // a push on every kick, over by the next
    this.way += beats * c.speed;
    if (s.chapter === 'groove' && this.shift >= 1) {                       // a bundle of lines passes under us on every beat
      const miss = mod(this.way - beat + 0.5, 1) - 0.5;
      this.way -= miss * (1 - Math.exp(-beats * 0.4));
    }
    this.way = mod(this.way, IDS);
    const way = mod(this.way + shove * c.speed * 0.55, IDS);
    const n0 = Math.floor(way), z0 = (way - n0) * DZ;
    if (begins && s.chapter === 'intro') {
      // its first line: the third bundle ahead of where we come to rest (coming in fast, the sea brakes as the chapter arrives)
      this.line = Math.round(way + 3 + (first ? 0 : 0.5 * ARRIVE.intro * this.from.speed));
    }
    u.uFirst.value = mod(this.line - way + IDS / 2, IDS) - IDS / 2;
    const ride = mod(pos + shove * 0.45, 64);
    this.lapse(ride / 64 * SUN_STEPS);
    const since = Math.min(999, fell + shove * 0.45);

    // ---- the sea ----
    const live = 0.55 + 0.45 * int;
    u.uSwp.value.set(mod(pos, 4) / 4 * TAU, mod(pos, 2) / 2 * TAU, mod(pos, 8) / 8 * TAU, mod(pos, 8) / 8 * TAU);
    u.uSwa.value.set(c.a * live, c.b * live, c.c, c.d);
    // coming in at the story's beginning, or on a drop, it needs no sunrise: the intro is the entrance, its line lit from
    // the first frame; and the drop is, its word there on the hit
    const itself = s.chapter === 'intro' || s.chapter === 'drop';
    const opening = itself ? (this.began || this.opened ? 1 : smooth(this.shift)) : this.opened ? 1 - smooth(this.shift) : 0;
    const change = f.exit > 0 || opening <= 0 ? f : Object.assign({}, f, { arrive: 1 - (1 - finite(f.arrive, 1)) * (1 - opening) });
    moveUniforms(change, 0, u.uMove.value, u.uMove2.value);
    const set = u.uMove2.value.y, giant = c.giant * (1 - set);             // its own move: a giant wave lies down as the sun sets
    u.uGiant.value.set(giant, c.crest, 34, 30);
    const seaAt = (x: number, d: number): number => seaHeight(x, d, u.uSwp.value, u.uSwa.value, u.uGiant.value);

    // ---- the camera: on the water, or on the ride ----
    const cam = this.camera;
    const h0 = seaAt(0, 0), h1 = seaAt(0, 3.5);
    const slope = Math.atan((h1 - h0) / 3.5);
    // over the water under us and just ahead, whichever is higher (one passes into the other without a kink)
    const ahead = seaAt(0, 1.2) - 0.4;
    let x = 0, y = 0.46 * (h0 + ahead + Math.sqrt((h0 - ahead) * (h0 - ahead) + 0.08)) + c.eye;
    let pitch = c.pitch + slope * lerp(0.35, 0.62, clamp01(giant / 10)) * lerp(0.25, 1, smooth((c.crest + 6) / 19)), yaw = c.yaw, roll = c.roll;
    // as the giant wave rises the camera keeps its crest near the top of the frame; at the very end it tips over
    const lip = giant > 0.5 && c.crest > 0 ? (giant - seaHeight(0, 0, STILL, STILL, u.uGiant.value) - c.eye) / Math.max(1, c.crest) : 0;
    const under = smooth((lip - 0.05) / 0.13);
    const up = Math.atan(lip) - lerp(0.30, 0.74, smooth((lip - 0.1) / 0.4)) * c.fov * Math.PI / 360;
    pitch = lerp(pitch, up + slope * 0.08 + c.tip * 0.30, under);
    if (c.ride > 0) {
      const r = rideAt(ride, since), r2 = rideAt(ride + 0.7, since + 0.7);
      const go = 0.7 * RIDE, k = smooth(c.ride);
      x = lerp(x, r.x, k);
      y = lerp(y, r.y + 0.35, k);
      pitch = lerp(pitch, 0.115 + 0.28 * Math.atan((r2.y - r.y) / go), k);
      yaw = lerp(yaw, -0.24 * Math.atan((r2.x - r.x) / go) * smooth(since / 4), k);
      roll = lerp(roll, -0.28 * r.bank * smooth(since / 6), k);              // level as we go over the top
    }
    pitch += c.jolt * kick * int;
    roll += 0.010 * Math.sin(finite(f.t, 0) * 0.23);
    cam.fov = c.fov - 1.6 * kick * int * (1 - clamp01(c.lift));
    cam.position.set(x, y, 0);
    cam.rotation.set(pitch, yaw, roll, 'YXZ');
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    u.uCam.value.setFromMatrix4(cam.matrixWorld);
    u.uEye.value.set(x, y, z0, n0);
    u.uWay.value = mod(way * DZ, LAP);
    const th = Math.tan(cam.fov * Math.PI / 360);
    u.uView.value.set(th, cam.aspect, th * cam.aspect * (1.18 + Math.abs(roll) * 0.5) + Math.abs(yaw) * 1.3, 0);

    // ---- light: the lines, the rings that run over them, the sun ----
    // the last beat before a drop the decks know of: the light draws in, all but the sun's behind the crest
    const near = s.chapter === 'build' && s.toDrop !== null ? finite(s.toDrop, 9) : 9;
    const quiet = near < 1 ? 1 - 0.7 * smooth(1 - near) : 1;
    this.hush = s.chapter === 'drop' ? 1 : Math.min(quiet, this.hush + beats * 0.8);   // (a looped last beat does not flicker)
    const hush = this.hush;
    this.voice += (clamp01(finite(s.vocal, 0)) - this.voice) * (1 - Math.exp(-beats * 0.9));   // a voice: the northern lights swell with it
    u.uLine.value.set(c.line * lerp(0.8, 1, int) * hush, c.wave, Math.pow(2, c.count) - 0.5, c.tremble * kick * int * Math.exp(-phase * 2));
    // rings of light over the sea: in on a phrase from the horizon; out to the sun on every kick of the outro; out under us at the drop
    const ph = mod(count, 16) / 16;
    const front = lerp(130, 1.2, Math.pow(clamp01(ph / 0.16), 0.5)), frontL = 1.4 * smooth(ph / 0.03) * (1 - smooth((ph - 0.11) / 0.07));
    const hitRing = 3 * Math.exp(-since * 0.5) * (1 - smooth((since - 6) / 4)), kickRing = 2.2 * Math.pow(1 - phase, 0.8) * int * smooth(phase * 12) * c.rings * smooth((since - 10) / 4);
    const wave = frontL * lerp(1, 0.3, c.rings) * (1 - clamp01(c.lift));
    if (since < 10) u.uSweep.value.set(2 + 30 * since, hitRing, front, wave);
    else u.uSweep.value.set(1.6 * Math.exp(4.3 * phase), kickRing, front, wave);
    const still = clamp01(1 - 5 * (c.a + c.b + c.d + c.giant));         // only still water mirrors the lines
    u.uAir.value.set(c.lift, c.veil * (1 + 0.45 * this.voice), c.tall * (1 + 0.25 * this.voice), still);
    u.uRide.value.set(ride, since, c.ride, c.arch);
    u.uRail.value.set(c.rail * hush, c.laid * (c.crest + 3), smooth(c.ride), c.lip);
    // the giant wave swallows the sun: as it rises, sun and glass keep close behind its crest, where nobody sees them, and
    // the light crowds over the lip (the crest over still water: they do not bob with the swell)
    const top = lerp(c.sunR, c.wordW * 0.26, clamp01(c.word));
    const sunY = lerp(c.sunY, lip - top * 1.15 - 0.03 - 0.10 * clamp01(c.word), under);
    u.uSun.value.set(sunY, c.sunR, clamp01(c.word), c.wordW * (1 + 0.012 * kick * int));
    u.uSun2.value.set(c.hot, c.corona, c.rays * (1 + 0.8 * clamp01(finite(a.dropFlash, 0))), c.dusk * lerp(1, hush, 0.8));
    u.uGlass.value.set(lerp(c.glassY, lip - 0.14, under) + 0.004 * this.voice, c.glassW * (1 + 0.02 * kick * int), clamp01(Math.max(c.glass, set * smooth(c.giant / 4))), c.dark);
    u.uCrest.value = c.crests;
    u.uReach.value = c.reach;
    u.uAiry.value.set(c.stars, c.clouds, c.halo, c.haze);
    u.uSpark.value.set(c.spark, clamp01((c.speed - 1) / 2) * 1.5, c.spray, since < 14 ? 1.5 : 0);
    this.rise = mod(this.rise + beats / 40, 1000);
    u.uBub.value.set(c.bubble, smooth(c.rise), this.rise, 0);
    const hit = Math.min(3, fell);
    u.uLens.value.set(0.15 + 1.5 * hit, 1.3 * Math.exp(-hit * 1.7) * (1 - hit / 3), 2.6 * Math.exp(-hit * 5.5));

    moveUniforms(change, Math.max(0, sunY + top), u.uMove.value, u.uMove2.value);
    // the word burns: higher in the fall and with every kick, down to nothing as it sets. The giant wave puts it out as it
    // rises before it (a flame over the crest would give the hidden word away), and the drop lights it again
    const b = this.burning;
    b.t = Math.max(0, finite(f.t, 0));
    b.tall = Math.min(0.40, (0.15 + 0.11 * c.corona + 0.03 * kick * int) * (1 - 0.6 * u.uMove2.value.y));
    u.uBurn.value = u.uSun.value.z > 0 ? (1 - smooth(giant / 5)) * (1 - u.uMove2.value.y) : 0;
    this.fire.draw(b, u.uBurn.value > 0);
    this.paint(f, c.route);
    this.split = clamp01(c.split);
    this.bloom = 0.45 - 0.20 * clamp01(finite(a.dropFlash, 0));             // the bang must not flood the letters
    const r = u.uReact.value;
    for (let i = 0; i < REACT_AT.length; i++) r[i] = spectrum(REACT_AT[i], a.bass, a.mid, a.high, a.kick, a.intensity);

    // what is not in the picture is not drawn
    this.mirror.visible = still > 0.004;
    this.veils.visible = c.lift > 0.004 && c.veil > 0.004;
    this.track.visible = c.ride > 0.004 || c.rail > 0.004;
    this.arches.visible = c.arch > 0.004;
    this.bubbles.visible = c.bubble > 0.004;
  }

  /** The original's colour roles (warm centre, deeper edge, light lines, near-white bubbles) from the live palette; `route`: the other way round. */
  private paint(f: Frame, route: number): void {
    const { a: A, b: B, c: C } = f.colors, u = this.u, rt = clamp01(route);
    const t = new THREE.Color();
    const two = (o: THREE.Color, x: THREE.Color, y: THREE.Color, k: number, x2: THREE.Color, y2: THREE.Color, k2: number): THREE.Color =>
      o.copy(x).lerp(y, k).lerp(t.copy(x2).lerp(y2, k2), rt);
    two(u.uIn.value, A, B, 0.55, A, C, 0.5);
    two(u.uOut.value, B, C, 0.7, C, B, 0.4);
    cap(two(u.uLn.value, A, B, 0.6, A, C, 0.55), 0.5);
    cap(two(u.uLn2.value, B, B, 0, B, C, 0.5).multiplyScalar(1.2), 0.55);
    u.uHot.value.copy(A).lerp(WHITE, 0.25);
    cap(two(u.uMidC.value, A, B, 0.85, B, A, 0.15), 0.6);
    two(u.uDeep.value, C, B, 0.15, C, B, 0.35);
  }
}
