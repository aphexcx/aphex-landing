// Flythrough: the night race. One road through one city, and one story per track (Frame.story):
//
//   intro      the start line. One gate, the logo, burns far down a dark wet road; the lamps over the line come on one
//              by one and the road shakes on every kick
//   groove     go. A gate of light passes on every beat, light runs along the road, rivals weave ahead, towers flick by.
//              The tunnels bend: the logo at the road's end goes behind their wall and comes back where they open
//   breakdown  the road lifts and ends, and we sail off it: over soft clouds, the city glowing through them, the gates
//              floating beside us like lanterns. A long one sinks into the clouds for a phrase, and nothing is left of
//              the logo until we come up out of them (sunk())
//   build      we dive through the clouds, the road comes back up, and the gates come closer and closer together
//   drop       the gate we have chased all night stands over the road: the logo, as wide as the screen, lighting up
//              everything. On its last beats we go through it, under the H
//   peak       top speed. The road leaps from roof to roof through burning gates, high over the city; it lands on every
//              downbeat
//   outro      the city sinks away, the last gates pass, and the open road runs into a huge sunrise. A bank of cloud
//              drifts before the sun and the logo, and on
//
// Every chapter is a state it can hold: stateOf() says what it looks like, and the picture glides from whatever it was to
// that, so any chapter can follow any other. What passes or flashes on the beat follows the music's clock.
//
// Its own exit and entrance are the race's lights: they go out from under the camera to the far end while the light
// gathers behind the far logo (lights out); and they come on again stretch by stretch on the beat (ignition).
//
// The camera's z is always 0 and the road's middle under it is x 0: the world is drawn relative to it, so the numbers
// stay small however long the set runs. The ground is y 0; what stands on it is mirrored in it while the camera is low.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { Chapter, midway, Story, STORY_AT_REST } from '../story';
import { logoGeometry } from '../logo';
import { Base, persp } from './kit';
import { Stock } from '../stock';
import { FlythroughHint } from './flythrough-hint';

const GATE = 8;         // every 8th gate of light carries the logo: one every two bars
const LOGO_AT = 4;      // a neon logo stands beside the road on beat 4 of those 8
const NL = 2;           // such signs drawn ahead of the camera
const NG = 4;           // solid logos drawn (the one just passed, and three ahead)
const NP = 124;         // gates of light drawn at most (the build draws four a beat)
const NF = 44;          // of them, how many can burn or glow like a lantern at once
const P_FAR = 560;      // gates of light have faded out by this far ahead
// The rush under a logo: (1 + RUSH_A) times as fast there, easing in and out over RUSH_W beats each side. The travel (in
// beats) is unchanged, so every gate still passes on its beat.
const RUSH_A = 1.2;
const RUSH_W = 1.25;
const RUSH_T = RUSH_A * RUSH_W * 16 / 15; // extra beats of distance each logo adds
const GLIDE_MAX = 2.5;  // the fastest the travel rejoins the clock, in gates a beat (one a beat is normal)
const RW = 13;          // half the road's width
const PX = 24, PY = 17, PC = 6, PB = 3; // a gate of light: half its width, its height, its corner, its quads' margin
const FAR = 1000;       // where the lights of its own exit and entrance end
const CAM_FAR = 1700;   // the camera's far plane
const CORE_Z = 900;     // how far ahead the light at the end of the road is
const SPAN = 1088;      // the city repeats after this many world units: 17 rows of blocks
const BLOCK = 64;
export const RUN_WRAP = 4 * SPAN; // every stream's own span divides a quarter of this
const PATH_N = 256, PATH_Z0 = 40, PATH_DZ = 4; // the road's path ahead, as the shaders read it: one texel every 4 units
export const CLOUD_LO = 215, CLOUD_HI = 330; // the cloud deck
const SUNK_Y = 276;     // and where we are when we have sunk into it
const TITAN_D = 320;    // how far off the great gate stands
const ROOFS = 9;
const STREAKS = 340;
const DUST = 1300;
const SPARKS = 700;
const MOTES = 420;
const BURSTS = 6, BURST_N = 150;
const RIVALS = 5, RIV_N = 40;
const RIV_W = 4.4, RIV_H = 5.2;    // the glow behind a car: half its width, its height
const WHEEL_R = 0.845;            // a car's wheels
export const CAR_LANE = 8.6;      // a car keeps this near the road's middle: its flanks inside the lines
const RIV_COL = [1.0, 0.25, 1.5, 0.8, 1.9];   // the cars' colours (0..3 round the palette)
const BEAMS = 9;

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function mix(a: number, b: number, k: number): number { return a + (b - a) * k; }
function mod(a: number, n: number): number { return ((a % n) + n) % n; }
/** An angle, brought into -pi to pi. */
function wrapped(a: number): number { return a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); }
function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function num(x: unknown, or: number): number { return typeof x === 'number' && isFinite(x) ? x : or; }

/** The road's weave, sideways, in world units at travel d: long curves whose swing comes and goes. */
function pathX(d: number): number {
  const amp = 46 * (0.6 + 0.4 * Math.sin(d * 0.021 + 0.4));
  return amp * (0.65 * Math.sin(d * 0.13 + 0.7) + 0.35 * Math.sin(d * 0.061 + 2.1));
}

// The road's tunnels, on every 64 beats of a groove: one of two bars, a longer one of four; and how far each bends aside (in
// the middle of its way, world units): so far that its wall stands before the road's end while we are in it.
const TUNNELS: ReadonlyArray<readonly [number, number, number]> = [[14.35, 22.45, 72], [42.35, 58.45, -64]];
/** How far a tunnel takes the road out of its weave, d of travel after the groove's first beat. It leaves it two beats before the mouth and is back two after. */
function bendX(d: number): number {
  const x = mod(d, 64);
  for (const [a, b, wide] of TUNNELS) if (x > a - 2 && x < b + 2) { const q = Math.sin(Math.PI * (x - a + 2) / (b - a + 4)); return wide * q * q; }
  return 0;
}

function rushF(x: number): number { return x - 2 * x * x * x / 3 + x * x * x * x * x / 5; } // the integral of (1 - x^2)^2
/**
 * Distance down the road (in beats of normal speed) at travel d: one a beat, but (1 + RUSH_A) times as fast under each
 * logo. Continuous, increasing, and warp(d + GATE) = warp(d) + GATE + RUSH_T.
 */
export function warp(d: number): number {
  const n = Math.floor((d + GATE / 2) / GATE);
  const x = clamp((d - n * GATE) / RUSH_W, -1, 1);
  return d + n * RUSH_T + RUSH_A * RUSH_W * (rushF(x) + 8 / 15);
}
/** How fast warp() runs at d. */
function warpRate(d: number): number {
  const x = clamp((d - Math.floor((d + GATE / 2) / GATE) * GATE) / RUSH_W, -1, 1);
  const y = 1 - x * x;
  return 1 + RUSH_A * y * y;
}

// The roofs the road leaps between at the peak: one every bar, on its downbeat. LEAP_A: how far past the downbeat (in
// beats) the roof runs, LEAP_B: where the next one's begins.
const LEAP_A = 0.85, LEAP_B = 3.75;
/** How high roof n stands above or under the road's height. */
function roofY(n: number, wild: number): number { return (hash(n * 3.7 + 1.9) - 0.5) * mix(26, 46, wild); }
/** The leaping road's height at travel d: flat on a roof, an arc through the air to the next. */
export function leapY(d: number, wild: number): number {
  const n = Math.floor(d / 4), x = d - 4 * n;
  const a = roofY(n, wild), b = roofY(n + 1, wild);
  if (x <= LEAP_A) return a;
  if (x >= LEAP_B) return b;
  const u = (x - LEAP_A) / (LEAP_B - LEAP_A);
  return mix(a, b, u) + mix(19, 27, wild) * 4 * u * (1 - u);
}

// ---------------------------------------------------------------------------
// The story: what the picture is in each chapter.
interface Look {
  stride: number;  // world units between two gates
  camH: number;    // the camera's height above the road
  fly: number;     // 0 on the road, 1 floating at floatY
  floatY: number;
  sink: number;    // how far down into the clouds we are from there
  alt: number;     // the road's height above the ground
  leap: number;    // it leaps from roof to roof
  curve: number;   // it weaves
  fov: number;
  pitch: number;
  yaw: number;     // how far the camera looks round as it floats
  shots: number;   // how much of the phrase's own camera place it takes
  shake: number;   // the kick shakes the road
  city: number;    // the city's lights
  open: number;    // the city has sunk away beside the road
  gap: number;     // the avenue widens with distance (a slope), so the far logo stands free
  road: number;    // the road's lights
  gates: number;   // the gates of light
  sparse: number;  // only one gate a bar
  dense: number;   // 1: a gate on every half beat too, 2: on every quarter
  lift: number;    // the gates float like lanterns
  burn: number;    // the gates burn
  signs: number;   // the small solid logos
  tunnel: number;  // the road's tunnels stand
  dest: number;    // the far logo's half width, as a slope
  destOn: number;
  destFire: number;
  core: number;    // the light at the end of the road
  cloud: number;
  holes: number;   // how far the clouds have broken up
  bank: number;    // a bank of cloud on the horizon
  dawn: number;
  sunY: number;    // the sun's height, as a slope
  streak: number;  // lines of speed
  rivals: number;
  go: number;      // the rivals run (0: they stand on the grid)
  line: number;    // the start line and its lamps
  beams: number;   // searchlights
  works: number;   // fireworks
  motes: number;   // small lanterns
  aurora: number;
  blast: number;   // the great gate's light on everything
}
const LOOK: Look = {
  stride: 36, camH: 5.5, fly: 0, floatY: 400, sink: 0, alt: 0, leap: 0, curve: 1, fov: 76, pitch: 0, yaw: 0, shots: 0, shake: 0,
  city: 1, open: 0, gap: 0.13, road: 1, gates: 1, sparse: 0, dense: 0, lift: 0, burn: 0, signs: 0, tunnel: 0,
  dest: 0.15, destOn: 1, destFire: 0, core: 1, cloud: 0, holes: 0.33, bank: 0, dawn: 0, sunY: -0.5, streak: 1, rivals: 1, go: 1, line: 0,
  beams: 0.35, works: 0, motes: 0, aurora: 0, blast: 0,
};
const KEYS = Object.keys(LOOK) as Array<keyof Look>;
// How far through the build the dive is over and we are back on the road. (From the microphone nobody knows a build's end:
// its p stands at about two thirds when the drop comes, and by then the gates must already be closing in.)
const ROAD_AT = 0.5;

// A long breakdown sinks into the clouds: first on beat SINK_AT, then every SINK_EVERY beats. SINK_WAY down, SINK_IN there, and
// as long up again; not where the breakdown is known to end within a phrase of that (the build dives through them anyway).
const SINK_AT = 32, SINK_EVERY = 64, SINK_WAY = 8, SINK_IN = 4;
/** How far down in the clouds a breakdown is, 0 to 1, by its own beats. */
export function sunk(s: Readonly<Story>): number {
  const b = num(s.beatsIn, 0) - SINK_AT, n = Math.floor(b / SINK_EVERY), x = b - n * SINK_EVERY, all = 2 * SINK_WAY + SINK_IN;
  if (s.chapter !== 'breakdown' || b <= 0 || x - all > 0 || b - x + all + 16 > b + num(s.beatsLeft, Infinity)) return 0;
  return smooth(0, SINK_WAY, x) * (1 - smooth(all - SINK_WAY, all, x));
}
// The bank of cloud in the outro: it sets out on beat BANK_AT and takes BANK_WAY beats across the picture; again every
// BANK_EVERY beats, and not where the outro is known to end before it is by.
const BANK_AT = 12, BANK_WAY = 16, BANK_EVERY = 64;
/** Where the bank is on its way across: -1 it has not come, 1 it has gone. */
export function bankAt(s: Readonly<Story>): number {
  const b = num(s.beatsIn, 0) - BANK_AT, x = b - BANK_EVERY * Math.floor(b / BANK_EVERY);
  if (s.chapter !== 'outro' || b <= 0 || x > BANK_WAY || b - x + BANK_WAY + 4 > b + num(s.beatsLeft, Infinity)) return -1;
  return 2 * x / BANK_WAY - 1;
}

/** Is this beat of the chapter one on which a dive or a bank could be under way? */
function underWay(ch: Chapter, b: number): boolean {
  return ch === 'breakdown' ? b > SINK_AT && mod(b - SINK_AT, SINK_EVERY) <= 2 * SINK_WAY + SINK_IN : ch === 'outro' && b > BANK_AT && mod(b - BANK_AT, BANK_EVERY) <= BANK_WAY;
}

/**
 * What the picture is at this moment of the story. A pure function: nothing of what came before is in it. A chapter that can
 * last for minutes goes somewhere with p, so its end is a place its beginning was not: in the groove we gain on the far
 * gate; in the breakdown the clouds break up, the sky fills with lanterns and that gate comes back into sight; at the peak
 * the road climbs and the night begins to end.
 */
export function stateOf(s: Readonly<Story>): Look {
  const o = Object.assign({}, LOOK);
  s = midway(s, ROAD_AT);   // (a build out of a groove: we are on the road already, and stay on it)
  const p = clamp(num(s.p, 0), 0, 1), b = Math.max(0, num(s.beatsIn, 0));
  const again = s.drops >= (s.chapter === 'drop' || s.chapter === 'peak' ? 2 : 1); // the second time round, bigger
  const late = 1 - Math.exp(-b / 64);
  switch (s.chapter) {
    case 'intro':
      return Object.assign(o, { stride: 36, camH: 2.7, curve: 0, fov: 60, shake: 1, city: 0.3, road: 0.32, gates: 0, dest: 0.15,
        destFire: 1, core: 0.3, streak: 0, go: 0, line: 1, beams: 0 });
    case 'breakdown':
      return Object.assign(o, { stride: 30, fly: 1, gap: 0, floatY: (again ? 442 : 412) - 26 * p, sink: sunk(s), curve: 0.5, fov: mix(60, 72, sunk(s)), pitch: mix(mix(-0.23, -0.17, p), 0.02, sunk(s)), yaw: 1,
        city: mix(0.8, 1.25, p), road: 0, lift: 1, signs: 1, dense: 1, dest: mix(0.05, 0.17, p), destOn: smooth(0.2, 0.45, p), destFire: 1, core: 0.3, cloud: 1,
        holes: mix(0.27, 0.46, p), streak: 0, rivals: 0.7, beams: 0.2, motes: again ? mix(0.4, 1, p) : mix(0.08, 0.75, p),
        aurora: again ? mix(0.45, 1, p) : 0.25 * p });
    case 'build': {
      const fly = 1 - smooth(0, ROAD_AT, p);
      const near = smooth(ROAD_AT - 0.05, 1, p);
      const cut = s.toDrop !== null && isFinite(s.toDrop) ? smooth(1, 0.7, s.toDrop) : 0; // the last beat: the lights fail
      const on = 1 - 0.94 * cut;
      return Object.assign(o, { stride: mix(mix(30, 44, smooth(0.1, ROAD_AT, p)), 21, near), camH: mix(5.5, 3.4, near), fly,
        floatY: again ? 416 : 386, holes: 0.42, curve: mix(0.5, 0.35, p), fov: mix(mix(60, 76, smooth(0.05, 0.5, p)), 102, near * near),
        pitch: -0.2 * fly - 0.46 * smooth(0.04, 0.3, p) * smooth(ROAD_AT, 0.36, p), yaw: 1 - smooth(0, 0.25, p),
        shake: 0.55 * near, city: (0.9 + 0.2 * near) * on, road: smooth(0.12, 0.4, p) * on, gates: on, lift: 1 - smooth(0.06, 0.42, p),
        dense: Math.max(1 - smooth(0, 0.3, p), 2 * smooth(ROAD_AT - 0.06, 0.94, p)), burn: again ? smooth(0.5, 0.9, p) : 0,
        gap: 0.27 * smooth(ROAD_AT - 0.2, 1, p), dest: mix(mix(0.17, 0.12, smooth(0, 0.3, p)), 0.36, near * near), destOn: Math.max(1 - smooth(0, 0.14, p), smooth(0.3, 0.6, p)), destFire: Math.max(1 - smooth(0, 0.14, p), near), core: mix(0.3, 0.9, smooth(0.35, 1, p)) * mix(1, 0.3, cut),
        cloud: 1 - smooth(ROAD_AT - 0.06, ROAD_AT + 0.16, p), streak: mix(0.3, 1.7, p) * on, rivals: on, beams: 0.3 * on,
        signs: 1 - smooth(0.06, 0.4, p), motes: (again ? 1 : 0.75) * (1 - smooth(0, 0.35, p)), aurora: (again ? 0.9 : 0.2) * fly });
    }
    case 'drop': {
      const go = smooth(12.6, 16, b);
      return Object.assign(o, { stride: mix(40, 58, go), camH: 4.4, curve: 0.25, fov: mix(74, 88, go), pitch: mix(0.15, 0.03, go), city: 1.25, open: 1, gap: 0.5,
        road: 1.2, gates: 0, destOn: 0, core: 1.1, streak: mix(0.7, 1.6, go), beams: 1, works: again ? 1 : 0, shake: 0.3,
        blast: 0.6 + 1.1 * Math.exp(-b * 0.9) });
    }
    case 'peak':
      return Object.assign(o, { stride: 58, camH: 7, alt: again ? mix(170, 186, p) : mix(146, 172, p), gap: 0.05, leap: 1, curve: 0.8, fov: 86, shots: 1, shake: 0.35, city: 1.7,
        road: 1.25, burn: 1, signs: 1, dest: 0.12, core: 0.7, streak: 1.25, beams: 1, works: again ? 1 : mix(0.4, 0.8, p), aurora: again ? 0.8 : 0.3 * p,
        dawn: 0.32 * smooth(0.55, 1, p), blast: 0.1 });
    case 'outro':
      return Object.assign(o, { bank: 1 - Math.pow(bankAt(s), 6), stride: 36, camH: 4.6, curve: 0.3, fov: 64, pitch: 0.05, city: 0.4, open: 1, gap: 0.3, road: 0.55, gates: 0.75,
        sparse: 1, dest: 0.19, motes: 0.09, core: 0.5, dawn: 0.6 + 0.4 * late, sunY: mix(0.04, 0.24, late), streak: 0.12, rivals: 0.6, beams: 0 });
    default: // the groove; after a drop (a track can fall back into one) the race stays up on the roofs
      if (s.drops > 0) return Object.assign(stateOf(Object.assign({}, s, { chapter: 'peak' as Chapter })), { burn: 0.25, works: 0, streak: 1, dawn: 0 });
      return Object.assign(o, { shots: 1, tunnel: 1, signs: 1, dest: mix(0.13, 0.21, p), gap: mix(0.11, 0.18, p), destFire: mix(0.2, 0.7, p), core: 0.5, streak: mix(0.85, 1.2, p), fov: mix(74, 80, p) });
  }
}
/** How many beats the picture takes to become a chapter's. The drop is there at once. */
const INTO: Record<Chapter, number> = { intro: 5, groove: 4, breakdown: 14, build: 6, drop: 0, peak: 7, outro: 9 };   // (from the microphone an outro is 16 beats: the sun must be up by its middle)

// ---------------------------------------------------------------------------
// The race's lights, for its own exit and entrance (transitions-interface.md). Distance ahead is measured in the
// move's own terms, litAt(): 0 at the camera, 1 at FAR, running like the perspective (slow near, fast far).
// uLights: x = the front of the lights going out (out nearer than it), y = the front of the lights coming on (out
// beyond it), z = the flare where they come on, w = the light gathered into the core. uLitW: the fronts' soft edges,
// in the same measure: a share of the move, wider for a shorter move, so that no light comes on or goes out in one
// frame at any tempo. While the show simply plays: (-LIT_REST, LIT_REST, 0, 0), every light exactly 1.
export const LIT_REST = 10;
const LIT_K = 4.5;
const LIT_A = FAR / (Math.exp(LIT_K) - 1);
/** Where a thing `ahead` world units ahead of the camera lies in the move's measure (0 at the camera, 1 at FAR). */
export function litAt(ahead: number): number {
  return Math.log(1 + Math.max(ahead, 0) / LIT_A) / LIT_K;
}
/** A front's place when its move is at g (0..1), with soft edge w: from just short of the camera to just past FAR. */
function litFront(g: number, w: number): number {
  return -w + g * (1 + 2 * w);
}
/** The ignition's staircase on the music's beat x: a step on every whole beat, leaping on it and settling. */
function litStep(x: number): number {
  const n = Math.floor(x), f = x - n;
  return n + 1 - (1 - f) * (1 - f);
}
/** A soft edge for a move of `beats` beats: as wide a share of it as each light needs to take 3 frames at 174 BPM. */
function litEdge(beats: number, k: number): number {
  return clamp(k / Math.max(beats, 0.25), 0.04, 0.5);
}
/** How far on the lights `ahead` world units ahead of the camera are (0..1), without the flare. */
export function litBase(L: THREE.Vector4, W: THREE.Vector2, ahead: number): number {
  const q = litAt(ahead);
  return smooth(L.x - W.x, L.x + W.x, q) * (1 - smooth(L.y - W.y, L.y + W.y, q));
}
/** How lit a thing `ahead` world units ahead of the camera is: the CPU twin of lightsOn() in the shaders. */
export function lightsOn(L: THREE.Vector4, W: THREE.Vector2, ahead: number): number {
  const d = (litAt(ahead) - L.y) / (1.5 * W.y);
  return litBase(L, W, ahead) + L.z * Math.exp(-d * d);
}
const DEST_FULL = 0.39; // the far logo's half width (a slope) when all the light is gathered behind it
const LIGHTS = /* glsl */ `
uniform vec4 uLights;
uniform vec2 uLitW;
#define LIT_K ${LIT_K.toFixed(2)}
#define LIT_A ${LIT_A.toFixed(5)}
// 1 while the show simply plays; its own exit puts the lights out from the camera outward, its entrance brings them
// back on the same way (a flare where they catch). Behind the camera counts as at it.
float litAt(float ahead) { return log(1.0 + max(ahead, 0.0) / LIT_A) / LIT_K; }
float litBase(float ahead) {
  float q = litAt(ahead);
  return smoothstep(uLights.x - uLitW.x, uLights.x + uLitW.x, q) * (1.0 - smoothstep(uLights.y - uLitW.y, uLights.y + uLitW.y, q));
}
float lightsOn(float ahead) {
  float d = (litAt(ahead) - uLights.y) / (1.5 * uLitW.y);
  return litBase(ahead) + uLights.z * exp(-d * d);
}
`;

// ---------------------------------------------------------------------------
// One NaN or Inf pixel would spread through the bloom and black out the whole screen. Every
// operation GLSL leaves undefined (normalize of zero, a division by what can be zero, pow of
// what can dip under zero, atan(0, 0)) is guarded where it happens; this only keeps every
// output in a range the half-float target holds.
const SAFE = /* glsl */ `
vec3 safe(vec3 c) { return clamp(c, 0.0, 48.0); }
`;

// What every part of the world knows: the road's path, the core, the great gate, the clouds between a thing and the camera
const WORLD = GLSL_COMMON + LIGHTS + /* glsl */ `
uniform sampler2D uSdf, uPathT;
uniform sampler3D uN3;
uniform vec3 uLight;             // the light at the end of the road
uniform vec4 uTitan;             // the great gate: its foot's middle, and its light on everything
uniform vec4 uCloud;             // the cloud deck: its bottom, its top, how much of it there is, and its cover
uniform vec2 uGateL[7];          // the burning gates near us: where, and how much each burns
uniform vec2 uWave;              // the kick's wave of light down the road: how far ahead it is, how strong
uniform float uRun, uLow, uGlow, uCity, uCore, uDawn, uFog;
#define RW ${RW.toFixed(1)}

// normalize() that a zero vector cannot turn into a NaN
vec3 nrm(vec3 v) { return v / max(length(v), 1e-6); }
// The road's middle at z: x, y, how much of a tunnel stands there (below 0: how much the road is glass there), and how it banks
vec4 pathAt(float z) {
  float f = clamp((${PATH_Z0.toFixed(1)} - z) / ${PATH_DZ.toFixed(1)}, 0.0, ${(PATH_N - 1.01).toFixed(2)});
  int i = int(floor(f));
  return mix(texelFetch(uPathT, ivec2(i, 0), 0), texelFetch(uPathT, ivec2(i + 1, 0), 0), f - floor(f));
}
// How much of a thing at p gets through the cloud deck to the camera
float veil(vec3 p) {
  if (uCloud.z <= 0.0) return 1.0;
  float a = cameraPosition.y, b = p.y;
  float lo = min(a, b), hi = max(a, b);
  float len = length(p - cameraPosition) * max(min(hi, uCloud.y) - max(lo, uCloud.x), 0.0) / max(hi - lo, 1e-2);
  return exp(-len * 0.011 * uCloud.z);
}
// The far air along a direction: dark, the city's glow along the horizon, warming toward the core
vec3 haze(vec3 rd) {
  float c = max(dot(rd, nrm(uLight - cameraPosition)), 0.0);
  float h = abs(rd.y);
  vec3 col = uColC * 0.012 + mix(uColB, uColC, 0.55) * exp(-h * 9.0) * 0.055 * uCity;
  col += mix(uColB, uColA, 0.4) * (pow(c, 6.0) * 0.04 + pow(c, 40.0) * 0.14) * uCore;
  return col + (mix(uColB, uColA, 0.3) * exp(-h * 7.0) * 0.16 + uColC * 0.03) * uDawn * (0.35 + 0.65 * c * c);
}
vec3 palCol(float t) {
  t = mod(t, 3.0);
  return t < 1.0 ? mix(uColA, uColB, t) : t < 2.0 ? mix(uColB, uColC, t - 1.0) : mix(uColC, uColA, t - 2.0);
}
// The heat of a flame, 0..1, in the live palette: deep at its edge, white where it is hottest
vec3 fireBody() {
  float hi = max(uColA.r, max(uColA.g, uColA.b)), lo = min(uColA.r, min(uColA.g, uColA.b));
  return mix(uColB, uColA, smoothstep(0.6, 0.9, 1.0 - lo / max(hi, 1e-3)));
}
vec3 fireCol(float f) {
  vec3 body = fireBody();
  return mix(uColC, body, 0.45) * smoothstep(0.02, 0.3, f) * 0.4 + body * smoothstep(0.2, 0.7, f) * 0.72
    + mix(uColA, vec3(1.0), 0.3) * smoothstep(0.62, 1.05, f) * 0.9;
}
// The light the burning gates throw on what lies at z
vec3 gateLight(float z) {
  if (uGateL[0].y <= 0.0) return vec3(0.0);     // (they come nearest first: none burns)
  float l = 0.0;
  for (int i = 0; i < 7; i++) l += uGateL[i].y * exp(-abs(z - uGateL[i].x) * 0.05);
  return fireBody() * l;
}
`;

// For fragment shaders only (fwidth)
const WORLD_FS = WORLD + SAFE + /* glsl */ `
// An antialiased line of half-width w (world units) at distance d; thin far lines dim rather than shimmer.
float line(float d, float w) {
  float fw = max(fwidth(d), 1e-4);
  float ww = max(w, fw);
  return (1.0 - smoothstep(ww - fw, ww + fw, abs(d))) * (w / ww);
}
// Signed distance to the logo's outline in logo units (x -5..5); < 0 inside the letters.
// The shared field (exact, from the letters' polygons) reaches 0.625 logo units; past the logo's box it grows
// with the distance to the box.
float logoSd(vec2 q) {
  vec2 uv = vec2(q.x * 0.1 + 0.5, q.y * 0.4 + 0.5);
  vec2 o = max(abs(uv - 0.5) - 0.5, 0.0) * vec2(10.0, 2.5);
  return (texture2D(uSdf, clamp(uv, 0.0, 1.0)).r - 0.5) * 1.25 + length(o);
}
// The great gate's light on a surface at p facing n
vec3 titanLight(vec3 p, vec3 n) {
  if (uTitan.w < 0.003) return vec3(0.0);
  vec3 l = uTitan.xyz + vec3(clamp(p.x - uTitan.x, -250.0, 250.0), 60.0, 0.0) - p;
  float d = length(l);
  return mix(uColA, uColB, 0.45) * uTitan.w * (0.25 + 0.75 * max(dot(n, l / max(d, 1e-3)), 0.0)) / (1.0 + d * d * 0.00005);
}
`;

// ---------------------------------------------------------------------------
// The far layer, one fullscreen pass: sky, stars, the sunrise, the core, the logo at the end of the road, and the
// beams from the core or from the great gate's letters.
const BG_VS = /* glsl */ `
uniform mat4 uCamWorld, uInvProj;
varying vec3 vDir;
void main() {
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  vDir = mat3(uCamWorld) * (v.xyz / (abs(v.w) < 1e-6 ? 1e-6 : v.w));
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BG_FS = WORLD_FS + /* glsl */ `
uniform vec3 uLightScr;   // xy = the core on screen (NDC), z = 1 when it is in front
uniform vec4 uDest;       // the far logo: its half width (a slope), how much it is there, how much it burns, its lift
uniform vec3 uSun;        // the sun's height (a slope), its radius, how much of it there is
uniform float uTitanS, uAurora, uDestLod;
uniform vec2 uBank;       // a bank of cloud before the far logo and the sun: where its middle is (a slope across), how much of it there is
uniform mat4 uCamWorld, uInvProj;
varying vec3 vDir;
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.07 + vec2(3.1, 1.7); a *= 0.5; }
  return s;
}
vec3 sky(vec3 rd) {
  float zz = abs(rd.x) + abs(rd.z) < 1e-6 ? 1e-6 : -rd.z;   // atan(0, 0) straight up or down
  vec2 sp = vec2(atan(rd.x, zz), asin(clamp(rd.y, -1.0, 1.0)));
  vec3 col = haze(rd);
  float up = smoothstep(-0.02, 0.3, sp.y);
  float night = 1.0 - smoothstep(0.0, 0.7, uDawn);
  float n = fbm(sp * 2.4 + vec2(uTime * 0.004, 0.0));
  float n2 = fbm(sp * 5.5 - vec2(0.0, uTime * 0.006) + n * 1.7);
  float neb = smoothstep(0.38, 0.95, n * 0.6 + n2 * 0.55);
  col += mix(uColC, uColB, n2) * neb * neb * 0.1 * up * night;
  // stars, in two sizes
  for (int i = 0; i < 2; i++) {
    vec2 sc = sp * (i == 0 ? 75.0 : 160.0);
    vec2 id = floor(sc);
    float h = hash21(id + float(i) * 31.0);
    vec2 jo = vec2(hash21(id + 7.1), hash21(id + 3.3)) - 0.5;
    float star = step(i == 0 ? 0.97 : 0.955, h) * (1.0 - smoothstep(0.0, i == 0 ? 0.14 : 0.24, length(fract(sc) - 0.5 - jo * 0.6)));
    col += mix(uColA, vec3(1.0), 0.6) * star * (i == 0 ? 0.9 : 0.3) * (0.55 + 0.45 * sin(uTime * (1.0 + h * 4.0) + h * 40.0)) * up * night;
  }
  // northern lights: curtains hung on a slow wave
  if (uAurora > 0.003) {
    float w = sp.x * 2.2 + 0.7 * sin(sp.x * 1.7 + uTime * 0.07) + uTime * 0.02;
    float foot = 0.2 + 0.09 * sin(w * 1.3) + 0.05 * sin(w * 3.1 + 1.0);
    float ray = 0.45 + 0.55 * vn(vec2(w * 13.0, uTime * 0.15));
    float a = smoothstep(foot - 0.03, foot + 0.03, sp.y) * exp(-max(sp.y - foot, 0.0) * 5.0) * ray * (0.35 + 0.65 * vn(vec2(w * 1.1, 3.0)));
    col += mix(uColB, uColC, clamp((sp.y - foot) * 3.0, 0.0, 1.0)) * a * uAurora * 0.34;
  }
  // the sunrise: its light along the horizon, long clouds lit from under, and the sun itself
  if (uDawn > 0.003) {
    vec3 toL = nrm(uLight - cameraPosition);
    float ax = rd.x * -toL.z + rd.z * toL.x;                // across from the road's end
    vec2 q = vec2(ax, rd.y - uSun.x);
    float r = length(q);
    float e = max(rd.y, 0.0);
    float dim = min(1.0, 0.16 / max(dot(uColB, vec3(0.3, 0.59, 0.11)), 1e-3));      // (a pale palette's sky is held down, so the sun stands out of it)
    col += dim * (mix(uColB, uColC, 0.35) * exp(-e * 4.5) * 0.24 + mix(uColA, uColB, 0.35) * exp(-e * 15.0) * 0.3 + uColC * exp(-e * 2.0) * 0.12) * uDawn * (0.3 + 0.7 * exp(-ax * ax * 1.6));
    float disc = (1.0 - smoothstep(uSun.y - 0.003, uSun.y + 0.003, r)) * step(0.0, -rd.z);
    float lim = sqrt(max(1.0 - r * r / (uSun.y * uSun.y), 0.0));
    float hy = clamp(q.y / uSun.y * 0.5 + 0.5, 0.0, 1.0);
    // (a pale palette's sun is capped: it is the end of the night, not its brightest hour)
    float hi = max(uColA.r, max(uColA.g, uColA.b)), sat = smoothstep(0.6, 0.9, 1.0 - min(uColA.r, min(uColA.g, uColA.b)) / max(hi, 1e-3));
    vec3 sun = mix(mix(uColA, vec3(1.0), 0.5) * 1.1, mix(mix(uColA, uColB, 0.35) * 0.95, uColA * 0.8, sat), smoothstep(0.12, 0.8, hy)) * (0.8 + 0.3 * lim);
    sun *= min(1.0, 0.72 / max(dot(uColA, vec3(0.3, 0.59, 0.11)), 1e-3));
    float band = fbm(vec2(ax * 3.0 + uTime * 0.006, rd.y * 34.0 + 5.0));
    float cl = smoothstep(0.5, 0.72, band) * smoothstep(0.0, 0.03, rd.y) * smoothstep(0.42, 0.12, rd.y);
    float cl2 = smoothstep(0.5, 0.72, fbm(vec2(ax * 3.0 + uTime * 0.006, (rd.y + 0.006) * 34.0 + 5.0)));
    col = mix(col, sun * (0.92 + 0.12 * uBeat), disc * uSun.z * smoothstep(-0.01, 0.11, rd.y + 0.02 * band));      // its foot dissolves in the light on the horizon
    float hz = exp(-e * 11.0) * exp(-ax * ax * 2.6);
    col += (mix(uColA, vec3(1.0), 0.2) * hz * 0.3 + mix(uColA, uColB, 0.5) * exp(-e * 4.0) * exp(-ax * ax * 0.9) * 0.13 * dim) * uDawn * min(1.0, 0.72 / max(dot(uColA, vec3(0.3, 0.59, 0.11)), 1e-3));
    col += mix(uColA, uColB, 0.5) * exp(-max(r - uSun.y, 0.0) * 6.5) * (1.0 - disc) * 0.34 * uSun.z * (1.0 + 0.5 * uBeat);
    col = mix(col, uColC * 0.05 + col * 0.22, cl * 0.85 * uDawn);
    col += mix(uColA, uColB, 0.4) * max(cl2 - cl, 0.0) * 0.55 * uDawn * exp(-r * 1.6);
  }
  return col;
}
// The gate at the end of the road: the logo, standing on the horizon over the road, the core shining under its H. Fixed in
// angle: it is far enough away never to get closer. Returns the logo lookup there (x crisp, y glow), or 0 away from it.
float destR() { return mix(uDest.x, ${DEST_FULL.toFixed(3)}, uLights.w) * (1.0 + 0.012 * uBeat); }
vec2 destP(vec3 rd, vec3 dirL, vec3 rt, vec3 up) {
  vec2 q = vec2(dot(rd, rt), dot(rd, up)) / max(dot(rd, dirL), 1e-3);
  float R = destR();
  return vec2(q.x, q.y - uDest.w - uLights.w * 0.05) / R - vec2(0.0, 0.215);   // it stands: its foot is on the horizon
}
// (looked up at the level that fits its size: at the edges of its box and inside a loop there are no derivatives to pick one)
vec2 logoAt(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
  return textureLod(uLogo, uv, uDestLod).rg;
}
vec3 dest(vec3 rd, vec3 dirL, vec3 rt, vec3 up, vec3 col, float k) {
  float on = mix(uDest.y, 1.0, uLights.w) * k;
  if (on < 0.004 || dot(rd, dirL) < 0.8) return col;
  vec2 p = destP(rd, dirL, rt, up);
  vec2 L = logoAt(p);
  vec2 e = 1.0 - abs(vec2(p.x, p.y * 4.0));
  L.y *= smoothstep(0.0, 0.3, min(e.x, e.y));    // its glow fades out before the edges of the logo's box
  float halo = L.y * (1.0 - L.x);
  vec3 dark = uColC * 0.02;
  vec3 lit = mix(uColA, vec3(1.0), 0.2) * (0.85 + 0.35 * uBeat);
  vec3 face = mix(lit, dark, max(smoothstep(0.0, 0.2, uDawn), uLights.w));   // neon at night; black against the sun, and in its own move's eclipse
  col = mix(col, face, L.x * on);
  col += mix(uColA, uColB, 0.35) * halo * (0.1 + 0.16 * uBeat + 0.7 * uLights.w) * on * (1.0 - 0.85 * uDawn);
  if (uDest.z > 0.004) {
    // it burns: the letters' light carried up, torn by noise
    float f = 0.0;
    float n1 = texture(uN3, vec3(p.x * 1.6, p.y * 1.6 - uTime * 0.55, uTime * 0.11)).r;
    float n2 = texture(uN3, vec3(p.x * 3.7 + 0.4, p.y * 3.1 - uTime * 1.05, uTime * 0.17)).r;
    for (int i = 0; i < 6; i++) {
      float h = (float(i) + 0.4) * 0.05 * (0.35 + 1.3 * n2);
      f += logoAt(p - vec2((n1 - 0.5) * (0.03 + h * 0.8), h)).x * (1.0 - float(i) * 0.15) * 0.4;
    }
    f = smoothstep(0.1, 1.1, f * (0.3 + 1.35 * n2)) * (1.0 - 0.9 * L.x) * mix(0.3, 1.0, smoothstep(-0.12, 0.2, p.y));
    col += fireCol(f * 0.95) * uDest.z * on * (0.75 + 0.6 * uBeat);
  }
  return col;
}
// The bank of cloud that drifts along the horizon at dawn, before the sun and the logo: how much of what is behind it it hides
float bankOf(vec3 rd, vec3 dirL, vec3 rt) {
  if (uBank.y < 0.004 || rd.y > 0.34) return 0.0;      // (it reaches no higher)
  vec2 q = vec2(dot(rd, rt) / max(dot(rd, dirL), 0.05) - uBank.x, rd.y);
  if (abs(q.x) > 1.1 || dot(rd, dirL) < 0.1) return 0.0;
  // crowns in three sizes over a long flat back; what is thrown up from them is torn off by the wind
  vec2 g = vec2(q.x * 0.9 + 0.31, q.y * 2.2);
  float puff = texture(uN3, vec3(g * 1.6, uTime * 0.004)).r, tuft = texture(uN3, vec3(g * 5.1 + 0.4, uTime * 0.007)).r;
  float high = (0.075 + 0.11 * vn(vec2(q.x * 4.3, 3.0)) + 0.05 * vn(vec2(q.x * 11.0, 8.0))) * smoothstep(1.02, 0.5, abs(q.x)) - 0.01;
  float over = q.y - high + 0.075 * (0.5 - puff) + 0.03 * (0.5 - tuft);
  return (1.0 - smoothstep(-0.030, 0.016, over)) * smoothstep(1.05, 0.8, abs(q.x)) * uBank.y;
}
// It is dark against the dawn, its upper edge burns where the sun is behind it
vec3 bank(vec3 rd, vec3 dirL, vec3 rt, vec3 up, vec3 col) {
  float a = bankOf(rd, dirL, rt);
  if (a < 0.002) return col;
  float over = bankOf(nrm(rd + up * 0.014), dirL, rt), deep = bankOf(nrm(rd + up * 0.05), dirL, rt);
  vec3 toL = nrm(uLight - cameraPosition);
  float ax = rd.x * -toL.z + rd.z * toL.x, sun = exp(-ax * ax * 5.0);
  float pale = min(1.0, 0.3 / max(dot(uColA, vec3(0.3, 0.59, 0.11)), 1e-3));
  float lump = texture(uN3, vec3((dot(rd, rt) - uBank.x) * 2.7, rd.y * 6.5, 0.4)).r;
  vec3 body = haze(vec3(rd.x, 0.0, rd.z)) * 0.6 + mix(uColC, uColB, 0.45) * (0.05 + 0.11 * lump + 0.12 * (1.0 - deep)) * (0.4 + 0.6 * sun);
  body += mix(uColA, uColB, 0.35) * max(a - over, 0.0) * (0.35 + 1.1 * sun) * pale * uDawn;
  return mix(col, body, a);
}
// The logo at a fixed mip level for the beams' march: a lookup inside a loop with a jitter per pixel has no
// usable derivatives, so the level is given (2: soft-edged shadows, and cheaper)
float logoLod(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, 2.0).r;
}
vec3 ndcRay(vec2 q) {
  vec4 v = uInvProj * vec4(q, 1.0, 1.0);
  return nrm(mat3(uCamWorld) * (v.xyz / (abs(v.w) < 1e-6 ? 1e-6 : v.w)));
}
void main() {
  vec3 rd = nrm(vDir);
  vec3 ro = cameraPosition;
  vec3 toL = nrm(uLight - ro);
  vec3 rt = nrm(cross(toL, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, toL);
  float c = max(dot(rd, toL), 0.0);
  vec3 col;
  if (rd.y < -1e-4) {
    // The ground is a dark mirror (it is drawn over this): the sky, the core and the far logo seen in it
    vec3 rr = vec3(rd.x, -rd.y, rd.z);
    // the wet ground draws every light out into a column: the reflection's height runs, more the nearer it is
    float rough = (vn(vec2(rd.x * 90.0, rd.y * 240.0 + uTime * 0.7)) - 0.5) * 0.05 * smoothstep(0.0, 0.2, -rd.y);
    rr = nrm(rr + vec3(rough * 0.7, rough, 0.0));
    rr.y = abs(rr.y);
    float cm = max(dot(rr, toL), 0.0);
    col = sky(rr) * mix(0.25, 0.75, uDawn) + uColA * (pow(cm, 1500.0) * 1.6 + pow(cm, 80.0) * 0.18) * uCore * 0.6;
    col = mix(haze(nrm(vec3(rd.x, 0.0, rd.z))) * 1.1, bank(rr, toL, rt, up, dest(rr, toL, rt, up, col, 0.85)), uLow);
  } else {
    col = sky(rd);
  }
  // The core: small and not too hot, as it shines under the middle letter
  col += (uColA * (pow(c, 9000.0) * 2.4 + pow(c, 700.0) * 0.4) + mix(uColA, uColB, 0.5) * pow(c, 90.0) * (0.09 + 0.15 * uLights.w)) * uCore * (1.0 - 0.8 * uDawn);
  if (rd.y >= -1e-4) col = bank(rd, toL, rt, up, dest(rd, toL, rt, up, col, 1.0));
  // An anamorphic streak through the core, flat on the screen
  vec2 sp = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 dl = (sp - uLightScr.xy) * asp;
  col += mix(uColB, uColA, 0.35) * exp(-abs(dl.y) * 120.0) * exp(-abs(dl.x) * 1.3) * uLightScr.z * (0.2 + 0.3 * uBeat) * uCore * (1.0 - uDawn);
  // Beams fanning out from the core, cut by the far logo; or out of the great gate's letters
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 60.0), 64.0), vec2(0.06711056, 0.00583715))));
  float r = length(dl);
  vec2 ang = dl / max(r, 1e-4);
  float b1 = vn(ang * 4.5 + vec2(uTime * 0.05, 0.0));
  float b2 = vn(ang * 11.0 - vec2(uTime * 0.08, 5.0));
  float beams = pow(b1, 4.0) * 1.3 + pow(b2, 6.0) * 0.9;
  if (uTitan.w > 0.003 && uTitan.z < -12.0) {
    float seen = 0.0, wsum = 0.0;
    vec2 to = uLightScr.xy;
    for (int i = 0; i < 16; i++) {
      float f = (float(i) + j) / 16.0;
      vec3 d = ndcRay(mix(sp, to, f * 0.55));
      float t = (uTitan.z - ro.z) / min(d.z, -1e-3);
      vec2 q = (ro.xy + d.xy * t - uTitan.xy) / uTitanS - vec2(0.0, 1.0);
      float w = 1.0 - f;
      seen += logoLod(q / 5.0) * w;
      wsum += w;
    }
    seen /= max(wsum, 1e-4);
    col += mix(uColA, uColB, 0.45) * seen * (0.35 + 1.6 * beams) * min(uTitan.w, 1.6) * 0.34 * exp(-r * 0.55) * smoothstep(12.0, 90.0, -uTitan.z);
  }
  float open = 1.0 - mix(0.6, 1.0, uDawn) * logoAt(destP(rd, toL, rt, up)).x * uDest.y;
  col += mix(uColB, uColA, 0.4) * beams * open * exp(-r * 1.7) * smoothstep(0.02, 0.14, r) * (0.2 + 0.26 * uBeat) * uGlow * uLightScr.z * min(uCore + uDawn * 0.7, 1.6) * step(-0.02, rd.y);
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The cloud deck: marched through a slab of tiling noise, lit from under by the city and from above by the night.
// Drawn over the city while the camera is above it or in it, and behind the towers while it is under it.
export const CLOUD_FS = WORLD_FS + /* glsl */ `
varying vec3 vDir;
uniform float uShred;    // how much the clouds tear past: while we go up or down through them
uniform vec2 uGoing;     // how steeply we climb or dive (a slope), and how fast we go (0..1)
uniform float uSink;     // how far we have sunk into them: there they close round us
// Shreds of cloud tearing past: noise drawn out along our way, on three tunnels one inside the other round it, only where
// the deck is. rgb is their light, a how much of what is behind them comes through.
vec4 shreds(vec3 rd, vec3 ro) {
  vec3 way = nrm(vec3(0.0, uGoing.x, -1.0));
  vec3 up = vec3(0.0, -way.z, way.y);
  float along = dot(rd, way);
  if (along < 0.06) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 q = vec2(rd.x, dot(rd, up)) / along;
  float r = max(length(q), 1e-3);
  q /= r;
  vec4 o = vec4(0.0, 0.0, 0.0, 1.0);
  for (int i = 0; i < 3; i++) {
    float R = i == 0 ? 30.0 : i == 1 ? 74.0 : 150.0;
    float d = R / r;                                            // how far along our way this ray meets the tunnel
    vec3 p = ro + way * d + vec3(q.x, 0.0, 0.0) * R + up * q.y * R;
    float h = (p.y - uCloud.x) / (uCloud.y - uCloud.x);
    float there = smoothstep(-0.08, 0.1, h) * (1.0 - smoothstep(0.8, 1.05, h)) * smoothstep(14.0, 70.0, d) * (1.0 - smoothstep(260.0, 620.0, d));
    if (there < 0.004) continue;
    vec3 c = vec3(q * R, 0.0);
    float z = way.z * d - uRun;                                 // (it scrolls with the road)
    float stretch = mix(0.5, 1.0, uGoing.y);
    float n = texture(uN3, vec3(c.xy / mix(95.0, 60.0, uGoing.y) + float(i) * 0.37, z / 272.0)).r;
    float m = texture(uN3, vec3(c.xy / 21.0 + float(i) * 0.61, z * (3.0 / 272.0))).r;
    float heap = smoothstep(0.30, 0.62, texture(uN3, vec3(c.xy / 260.0 + float(i) * 0.53, z / 544.0)).r);      // sunk in them, whole clouds come and go
    float a = smoothstep(0.42, 0.78, n * 0.9 + 0.5 * (m - 0.35)) * there * 0.72 * uShred * stretch * mix(1.0, 0.25 + 1.0 * heap, uSink);
    float lit = clamp(0.1 + 0.55 * h + 0.35 * q.y + 1.3 * (m - 0.42), 0.0, 1.3);
    vec3 col = mix(uColC, uColB, 0.35) * (0.008 + 0.26 * lit) + mix(uColB, uColA, 0.5) * lit * lit * 0.24 + mix(uColA, uColB, 0.35) * (1.0 - clamp(h, 0.0, 1.0)) * 0.16 * uCity;
    o.rgb += o.a * a * col;
    o.a *= 1.0 - a;
  }
  return o;
}
float dens(vec3 p, float fine) {
  float h = (p.y - uCloud.x) / (uCloud.y - uCloud.x);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 q = vec3(p.x, p.y, p.z - uRun);
  // where the heaps stand and how tall each is, then the heaps' own shape, then their frayed edges
  float a = texture(uN3, vec3(q.x / 544.0, 0.21 + uTime * 0.0012, q.z / 544.0)).r;
  float hill = smoothstep(uCloud.w, uCloud.w + 0.34, a);
  float hh = h / (0.3 + 0.7 * hill);
  if (hh >= 1.0 || hill <= 0.0) return 0.0;
  float b = texture(uN3, q / 136.0 + vec3(0.0, uTime * 0.003, 0.0)).r;
  float d = (0.25 + 0.75 * hill) * smoothstep(0.0, 0.1, hh) * (1.0 - smoothstep(0.45, 1.0, hh)) - (1.0 - b) * 0.72 + 0.12;
  if (fine > 0.01) d -= (0.6 - texture(uN3, q * (3.0 / 136.0)).r) * 0.42 * fine;
  return clamp(d * 2.6, 0.0, 1.0);
}
void main() {
  vec3 rd = nrm(vDir);
  vec3 ro = cameraPosition;
  float ry = abs(rd.y) < 1e-4 ? (rd.y < 0.0 ? -1e-4 : 1e-4) : rd.y;
  float ta = (uCloud.x - ro.y) / ry, tb = (uCloud.y - ro.y) / ry;
  float t0 = max(min(ta, tb), 0.0), t1 = max(ta, tb);
  bool deck = t1 > t0 && t0 < 7000.0;
  vec4 torn = uShred > 0.004 ? shreds(rd, ro) : vec4(0.0, 0.0, 0.0, 1.0);
  if (!deck && torn.a > 0.999) discard;
  t1 = min(t1, t0 + mix(340.0, 1100.0, smoothstep(300.0, 1800.0, t0)));
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 60.0), 64.0), vec2(0.06711056, 0.00583715))));
  float inside = 1.0 - smoothstep(0.0, 70.0, t0);
  float thin = mix(1.0, mix(0.15, 0.55, uSink), inside);
  float T = 1.0, last = t0;
  vec3 acc = vec3(0.0);
  vec3 toL = nrm(uLight - ro);
  float fwd = max(dot(rd, toL), 0.0);
  float steps = floor(mix(26.0, 11.0, inside) + 0.5);     // (inside, the air is thin and the shreds carry the picture)
  for (int i = 0; i < 26; i++) {
    if (!deck || float(i) >= steps) break;
    float f = (float(i) + j) / steps;
    float t = t0 + (t1 - t0) * mix(f, f * f, 0.55 + 0.45 * inside);
    float dt = max(t - last, 0.5);
    last = t;
    vec3 p = ro + rd * t;
    float fine = 1.0 - smoothstep(350.0, 1100.0, t);
    float d = dens(p, fine);
    if (d <= 0.001) continue;
    float h = clamp((p.y - uCloud.x) / (uCloud.y - uCloud.x), 0.0, 1.0);
    // the night's light comes over their shoulders from the road's end; the folds between them stay dark
    float up = 0.2 + 0.8 * d;      // (in the thin air inside, its own thickness will do)
    if (inside < 0.999) up = mix(dens(p + vec3(5.0, 13.0, -12.0), 0.0) + dens(p + vec3(12.0, 30.0, -30.0), 0.0) * 1.4, up, smoothstep(0.85, 0.999, inside));
    float lit = exp(-up * 2.1);
    // the city under it: districts brighter and darker, the avenue under the road brightest
    float dist = texture(uN3, vec3(p.x / 272.0, 0.37, (p.z - uRun) / 272.0)).r;
    float ave = exp(-abs(p.x - pathAt(p.z).x) * 0.02);
    vec3 glow = (mix(uColA, uColB, 0.35) * smoothstep(0.32, 0.7, dist) * 0.95 + mix(uColA, uColB, 0.2) * ave * 0.8) * exp(-h * 3.0) * (1.0 - 0.6 * d) * uCity;
    vec3 c = mix(uColC, uColB, 0.35) * (0.022 + 0.2 * lit * h) + mix(uColB, uColA, 0.45) * lit * lit * h * 0.17 + glow;
    c += mix(uColA, uColB, 0.5) * lit * pow(fwd, 6.0) * 0.16 * (0.4 + uCore);
    c = mix(c, haze(vec3(rd.x, 0.0, rd.z)) * 1.1, smoothstep(700.0, 5000.0, t));
    float a = 1.0 - exp(-d * dt * 0.06 * thin);
    acc += T * a * c;
    T *= 1.0 - a;
    if (T < 0.02) break;
  }
  // the shreds before the deck
  vec3 col = torn.rgb * (1.0 - 0.8 * uLights.w) + torn.a * acc * uCloud.z * (1.0 - 0.85 * uLights.w);
  float al = 1.0 - torn.a * (1.0 - (1.0 - T) * uCloud.z * (1.0 - uLights.w * 0.5));
  gl_FragColor = vec4(safe(col), al);
}`;

// ---------------------------------------------------------------------------
// The ground: wet and dark, see-through at grazing angles so the mirrored world drawn under it shows. From high up it
// is the city's street plan: avenues and cross streets, lamps, and traffic.
const GROUND_VS = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const FLOOR_FS = WORLD_FS + /* glsl */ `
uniform vec4 uRing;   // the shock ring: xy = its centre (x, z), z = its radius, w = its strength
uniform float uRoadLow, uOpen;
varying vec3 vW;
void main() {
  vec3 p = vW;
  vec3 v = p - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  float xr = p.x - pathAt(p.z).x;
  float under = uRoadLow * (1.0 - step(RW, abs(xr)));    // the road lies here
  if (under > 0.999) discard;
  float zw = p.z - uRun;   // the streets come toward the camera with the gates
  float on = lightsOn(-p.z);
  float high = 1.0 - uLow;
  vec2 dl = uLight.xz - p.xz;
  float pool = 90000.0 / (dot(dl, dl) + 90000.0);
  vec3 col = mix(uColB, uColA, 0.5) * pool * 0.14 * uCore + uColC * 0.006;
  // The street plan: avenues beside every column of blocks, a cross street between two rows
  float ax = abs(fract((abs(xr) - 26.0) / 64.0 + 0.5) - 0.5) * 64.0;
  float az = abs(fract(zw / 64.0 + 0.5) - 0.5) * 64.0;
  float fz = fwidth(zw), fx = fwidth(xr);
  float lit = uCity * on * (1.0 - uOpen * smoothstep(420.0, 120.0, abs(xr)));
  float g = exp(-ax * 0.33) + exp(-az * 0.33) * (1.0 - smoothstep(20.0, 60.0, fz));
  float wide = exp(-ax * 0.07) + exp(-az * 0.07) * (1.0 - smoothstep(20.0, 60.0, fz));
  col += (mix(uColB, uColC, 0.45) * g * (0.05 + 0.3 * high) + mix(uColC, uColA, 0.35) * wide * 0.12 * high) * lit;
  col += mix(uColB, uColC, 0.5) * (line(ax - 3.6, 0.05) + line(az - 3.6, 0.05)) * (0.1 + 0.25 * high) * lit;
  // lamps every 16 units, and traffic: points of light, heads one way, tails the other
  float la = abs(fract(zw / 16.0) - 0.5) * 16.0;
  vec2 lp = vec2(ax - 3.6, la);
  col += mix(uColA, uColB, 0.45) * exp(-dot(lp, lp) * 0.9) * (0.35 + 0.8 * high) * lit * (1.0 - smoothstep(3.0, 9.0, fz));
  float lane = sign(fract((abs(xr) - 26.0) / 64.0 + 0.5) - 0.5);
  float ave = floor((abs(xr) - 26.0) / 64.0 + 0.5) + step(0.0, xr) * 17.0;
  float cz = zw / 34.0 + lane * uTime * (0.35 + 0.25 * hash11(ave * 3.1 + lane));
  float car = step(0.45, hash21(vec2(mod(floor(cz), 32.0), ave * 2.0 + lane)));
  vec2 cp = vec2(ax - 1.5, (fract(cz) - 0.5) * 34.0);
  col += (lane > 0.0 ? mix(uColA, vec3(1.0), 0.3) : mix(uColB, uColC, 0.5) * 1.6) * car * exp(-cp.x * cp.x * 1.2 - cp.y * cp.y * 0.12) * (0.5 + 1.3 * high) * lit * (1.0 - smoothstep(6.0, 18.0, fz));
  // The kick's wave, and the shock ring from a landing or a logo passed
  float w = exp(-abs(-p.z - uWave.x) * 0.045) * uWave.y;
  col += mix(uColB, uColC, 0.4) * w * 0.09 * exp(-abs(xr) * 0.02) * uLow;
  if (uRing.w > 0.003) {
    float rr = length(p.xz - uRing.xy) - uRing.z;
    col += mix(uColA, uColB, 0.35) * (line(rr, 0.2 + uRing.z * 0.005) * 0.9 + exp(-abs(rr) * 0.28) * 0.1) * uRing.w * on;
  }
  col += titanLight(p, vec3(0.0, 1.0, 0.0)) * 0.1;
  // A mirror at grazing angles, dark underfoot; gone into the haze far away
  float fres = 0.05 + 0.95 * pow(max(1.0 - abs(V.y), 0.0), 5.0);
  float puddle = texture(uN3, vec3(p.x / 68.0, 0.61, zw / 68.0)).r;
  float alpha = mix(0.92, 0.2 + 0.28 * smoothstep(0.35, 0.65, puddle), fres);
  alpha = mix(1.0, alpha, uLow);
  float fog = 1.0 - exp(-dist * uFog);
  col = mix(col, haze(V), fog);
  alpha *= mix(exp(-dist * 0.0032), 1.0 - smoothstep(1100.0, 1500.0, dist), high);
  gl_FragColor = vec4(safe(col), clamp(alpha * (1.0 - under), 0.0, 1.0));
}`;

// ---------------------------------------------------------------------------
// The road: a slab that follows its path, with lines of light along it.
const ROAD_VS = WORLD + /* glsl */ `
varying vec3 vW;
varying float vU, vS, vD, vAir;
void main() {
  float z = position.z;
  vec4 pa = pathAt(z);
  vU = position.x * RW;
  vD = position.y;
  vAir = max(-pa.z, 0.0);
  vec3 w = vec3(pa.x + vU, pa.y + 0.05 + position.y * 1.3 + position.x * pa.w * RW, z);
  vW = w;
  vS = z - uRun;   // the road comes toward the camera with the gates
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const ROAD_FS = WORLD_FS + /* glsl */ `
uniform float uRoad, uRoadEnd, uLineZ, uLine, uStreakR, uRamp;
uniform vec4 uCars[${RIVALS}];    // the cars on it: how far from its middle, where, how much of one, its colour
varying vec3 vW;
varying float vU, vS, vD, vAir;
void main() {
  float ahead = -vW.z;
  float slab = floor(vU / 4.34 + 0.5);
  float past = uRoadEnd + hash11(slab * 3.7 + 9.0) * 15.0 - vW.z;     // > 0: beyond the road's broken end
  if (past > 0.0 || vW.y < 0.0) discard;
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  float on = lightsOn(ahead) * uRoad;
  float edge = RW - abs(vU);
  float fs = fwidth(vS);
  float near = 1.0 - smoothstep(0.08, 0.5, fs);
  float wave = exp(-abs(ahead - uWave.x) * 0.035) * uWave.y;
  vec3 col;
  float a;
  if (vD < -0.02) {
    // the slab's side: a bar of light
    col = mix(uColB, uColA, 0.3) * (0.25 + 0.9 * exp(-abs(vD + 0.5) * 9.0)) * (0.7 + 0.5 * uBeat) * on;
    a = 1.0;
  } else {
    // wet asphalt: grain near by, puddles, tar seams
    float grain = hash21(floor(vec2(vU * 15.0, mod(vS, 272.0) * 8.0)));
    float puddle = texture(uN3, vec3(vU / 34.0, 0.2, vS / 68.0)).r;
    col = (uColC * 0.016 + uColB * 0.008) * (0.7 + 0.7 * grain * near);
    vec2 gc = vec2(vU * 15.0, mod(vS, 272.0) * 8.0), gp = fract(gc) - 0.5;
    col += mix(uColA, uColB, 0.6) * step(0.988, grain) * exp(-dot(gp, gp) * 22.0) * near * 0.16 * (0.4 + uBeat);
    // the lines: two along each edge, dashes between the lanes, a stud of light at every 8.5 units
    float ed = line(edge - 0.6, 0.17) + line(edge - 1.25, 0.05) * 0.5;
    float dsh = smoothstep(0.42, 0.46, fract(vS / 17.0)) * (1.0 - smoothstep(0.96, 1.0, fract(vS / 17.0)));
    float lanes = line(abs(vU) - RW / 3.0, 0.11) * mix(dsh, 0.55, smoothstep(6.0, 12.0, fs));
    vec3 ec = mix(uColB, uColA, 0.25);
    col += ec * ed * (0.6 + 0.35 * uBeat + 2.4 * wave) * on;
    col += ec * exp(-max(edge - 0.6, 0.0) * 0.9) * (0.05 + 0.28 * wave) * on;
    col += mix(uColA, vec3(1.0), 0.2) * lanes * (0.3 + 1.3 * wave) * on;
    vec2 st = vec2(edge - 0.95, (fract(vS / 8.5) - 0.5) * 8.5);
    col += uColA * exp(-dot(st, st) * 6.0) * (0.5 + 3.0 * wave) * on * (1.0 - smoothstep(2.0, 6.0, fs));
    // light running ahead along the lanes, faster than we are
    if (uStreakR > 0.003) for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float lx = (fi - 2.5) * 3.9 + sin(fi * 7.3) * 0.8;
      float q = fract((vS + uTime * (120.0 + 50.0 * fract(fi * 0.37 + 0.1))) / 272.0 + fract(fi * 0.618));
      col += (i == 1 || i == 4 ? uColA : mod(fi, 2.0) < 0.5 ? uColB : mix(uColC, uColB, 0.35))
        * (line(vU - lx, 0.1) + exp(-abs(vU - lx) * 2.2) * 0.12) * exp(-q * 9.0) * smoothstep(0.0, 0.004, q) * 1.7 * uStreakR * on;
    }
    // the start line and its grid
    if (uLine > 0.003) {
      float dz = vW.z - uLineZ;
      vec2 ck = vec2(floor(vU / 1.3), floor(dz / 1.3));
      float ch = step(0.5, fract((ck.x + ck.y) * 0.5)) * step(abs(dz - 1.3), 1.3);
      float box = 0.0;
      float row = floor((dz - 8.0) / 15.0), rz = dz - 8.0 - row * 15.0;
      float sx = mod(row, 2.0) < 0.5 ? 6.2 : -6.2;
      if (row >= 0.0 && row < 6.0) box = (line(rz - 1.0, 0.2) * step(abs(vU - sx), 3.4) + line(abs(vU - sx) - 3.4, 0.14) * step(1.0, rz) * step(rz, 5.5));
      col += mix(uColA, vec3(1.0), 0.4) * (ch * 0.5 + box * 0.42) * uLine * (0.6 + 0.7 * uBeat);
    }
    // the broken end glows
    col += mix(uColA, uColB, 0.3) * exp(past * 0.5) * uRamp * 1.1;
    vec3 rl = uLight - vW;
    col += mix(uColB, uColA, 0.5) * 60000.0 / (dot(rl, rl) + 90000.0) * 0.05 * uCore * uLow;
    col += titanLight(vW, vec3(0.0, 1.0, 0.0)) * 0.13;
    float fres = 0.05 + 0.95 * pow(max(1.0 - abs(V.y), 0.0), 5.0);
    a = mix(0.94, 0.16 + 0.3 * smoothstep(0.38, 0.66, puddle), fres);
    col += gateLight(vW.z) * (0.03 + 0.5 * ed + 0.25 * exp(-max(edge, 0.0) * 0.25)) * on * (0.8 + 0.4 * uBeat);
    a = mix(1.0, a, uLow);
    // in the air it is glass: only its lines and the ribs under it, over the city
    col += ec * line(fract(vS / 17.0) * 17.0 - 8.5, 0.16) * vAir * 0.35 * on;
    a = mix(a, clamp(0.16 + 1.5 * max(col.r, max(col.g, col.b)), 0.0, 1.0), vAir);
    // the cars stand on it: dark under each, its light round it
    for (int i = 0; i < ${RIVALS}; i++) {
      vec4 k = uCars[i];
      if (k.z < 0.004) continue;
      vec2 d = vec2(max(abs(vU - k.x) - 1.7, 0.0), max(abs(vW.z - k.y) - 3.7, 0.0));
      float q = dot(d, d), under = exp(-q * 1.3) * k.z;
      col = col * (1.0 - 0.85 * under) + palCol(k.w) * exp(-q * 0.3) * (1.0 - 0.7 * under) * k.z * (0.16 + 0.1 * uBeat) * on;
      a = mix(a, 1.0, 0.8 * under);
    }
  }
  col = mix(col, haze(V), 1.0 - exp(-dist * uFog)) * veil(vW);
  a *= (1.0 - smoothstep(700.0, 920.0, dist)) * mix(litBase(ahead), 1.0, uLow);   // (a raised road goes out with its lights: nothing dark is left before the far logo)
  gl_FragColor = vec4(safe(col), clamp(a, 0.0, 1.0));
}`;

// ---------------------------------------------------------------------------
// A tunnel over a stretch of the road: panels, tubes of light along the corners, and light running through it.
const SHELL_VS = WORLD + /* glsl */ `
uniform float uMirror, uTunnel;
varying vec3 vW, vP;
varying float vT;
void main() {
  float z = position.z;
  vec4 pa = pathAt(z);
  vP = vec3(position.xy, z - uRun);
  vT = pa.z;
  vec3 w = vec3(pa.x + position.x, pa.y + position.y - (1.0 - uTunnel) * 24.0, z);
  if (uMirror > 0.5) w.y = -w.y;
  vW = w;
  gl_Position = pa.z < 0.001 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
export const SHELL_FS = WORLD_FS + /* glsl */ `
uniform float uMirror, uShell;      // uShell: how much of it is there to be seen
varying vec3 vW, vP;
varying float vT;
void main() {
  if (vT < 0.5) discard;
  // (it dissolves, other pixels every frame: what stands behind it and what flies within it keep their places in the picture)
  if (uShell < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 60.0), 64.0), vec2(0.06711056, 0.00583715)))) >= uShell) discard;
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  float ahead = -vW.z;
  float on = lightsOn(ahead);
  // along the wall from the foot, and down the tunnel
  float wall = step(${(PX - 0.3).toFixed(1)}, abs(vP.x));
  float roof = step(${(PY - 0.3).toFixed(1)}, vP.y);
  float u = wall > 0.5 ? vP.y : roof > 0.5 ? vP.x : (vP.y - ${(PY - PC).toFixed(1)}) * 1.414;
  float cell = floor(vP.z / 8.5);
  float fz = abs(fract(vP.z / 8.5) - 0.5) * 8.5;
  vec3 col = uColC * 0.012 + uColB * 0.004;
  float seam = line(4.25 - fz, 0.05) + line(fract(u / 3.7 + 0.5) * 3.7 - 1.85, 0.04) * 0.6;
  col += mix(uColB, uColC, 0.6) * seam * 0.1 * on;
  float wave = exp(-abs(ahead - uWave.x) * 0.03) * uWave.y;
  // tubes low and high on the walls, and a row of panels in the roof that light one after another on the kick
  float tube = line(vP.y - 3.2, 0.16) * wall + line(vP.y - 9.4, 0.08) * wall;
  col += mix(uColA, uColB, 0.45) * tube * (0.7 + 2.6 * wave + 0.3 * uBeat) * on;
  col += mix(uColB, uColC, 0.3) * exp(-abs(vP.y - 3.2) * 0.8) * wall * (0.05 + 0.3 * wave) * on;
  float pan = roof * (1.0 - smoothstep(4.2, 4.5, abs(vP.x))) * (1.0 - smoothstep(2.6, 2.9, fz));
  col += mix(uColA, uColB, 0.3) * pan * (0.12 + 1.5 * wave) * on;
  float arrow = abs(vP.y - 6.3) * 1.6 + vP.z;   // chevrons on the walls point the way
  col += mix(uColC, uColB, 0.6) * wall * step(abs(vP.y - 6.3), 2.0) * step(0.62, fract(arrow / 8.5)) * (0.12 + 0.9 * wave) * on;
  float mouth = 1.0 - smoothstep(0.5, 0.56, vT);
  col += mix(uColA, vec3(1.0), 0.2) * mouth * 1.4 * on;
  col = mix(col, haze(v / max(dist, 1e-4)), 1.0 - exp(-dist * uFog));
  if (uMirror > 0.5) col *= 0.55;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// Logos drawn as neon outlines from the distance field: the signs beside the road, and the light behind each solid
// logo. One instanced draw; the mirror copy is the same with uMirror.
const TURN = /* glsl */ `
// a thing's own turn: yaw, pitch, roll
vec3 turn(vec3 p, vec3 a) {
  float c = cos(a.z), s = sin(a.z); p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  c = cos(a.y); s = sin(a.y); p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z);
  c = cos(a.x); s = sin(a.x); p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z);
  return p;
}
`;
const FRAME_VS = WORLD + TURN + /* glsl */ `
uniform float uMirror;
attribute vec3 aOff;
attribute vec4 aInfo;   // x brightness, y colour (0..3 round the palette), z style, w seed
attribute vec4 aRot;    // its turn, and its size (world units a logo unit)
varying vec2 vQ;
varying vec4 vInfo;
varying vec3 vW;
varying float vV;
void main() {
  if (aInfo.x < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }   // not drawn: outside the clip volume
  vQ = position.xy;
  vec3 w = turn(vec3(position.xy * aRot.w, 0.0), aRot.xyz) + aOff;
  vV = veil(w);
  if (uMirror > 0.5) w.y = -w.y;
  vW = w;
  vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const FRAME_FS = WORLD_FS + /* glsl */ `
uniform float uMirror;
varying vec2 vQ;
varying vec4 vInfo;
varying vec3 vW;
varying float vV;
void main() {
  float b = vInfo.x;
  if (b < 0.002) discard;
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;   // each pass stays on its own side of the ground
  float d = logoSd(vQ) * 8.0;        // 80 across
  float style = vInfo.z;
  vec3 c = palCol(vInfo.y);
  vec3 col;
  if (style > 2.5) {
    // The light behind a solid logo, spilling round its edges
    col = c * (exp(-max(d, 0.0) * 0.5) * 0.14 + exp(-max(d, 0.0) * 2.0) * 0.28) * (1.0 - smoothstep(2.4, 3.6, d));
  } else {
    float core = line(d, 0.2);
    float e = exp(-abs(d) * 1.6) * 0.16 + exp(-abs(d) * 0.5) * 0.02 + line(d - 1.0, 0.07) * 0.7;
    float inside = 1.0 - smoothstep(-0.2, 0.05, d);
    e += inside * (smoothstep(0.5, 1.0, sin(vQ.y * 60.0 - uTime * 3.0 + vInfo.w * 6.0)) * 0.14 + 0.03);
    col = c * e + mix(c, vec3(1.0), 0.4) * core * 1.5;
  }
  float dist = length(vW - cameraPosition);
  col *= b * exp(-dist * 0.0022) * (1.0 - smoothstep(420.0, 600.0, dist)) * (1.0 - uMirror * 0.45) * vV;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The gates of light: a neon portal over the road (two pillars, chamfered corners, a beam overhead), and loose in the air
// a lantern (closed at its foot). Each is six quads, one per straight piece; a quad draws only the pixels its own piece is
// the nearest to, so the joints are not lit twice.
const RIB = /* glsl */ `
#define PX ${PX.toFixed(1)}
#define PY ${PY.toFixed(1)}
#define PC ${PC.toFixed(1)}
#define PB ${PB.toFixed(1)}
// Its corner i, in the shape k: 0 chamfered, 1 flared like a hull, 2 a square frame (and anything between)
vec2 ribPt(float i, float k) {
  float side = i < 2.5 || i > 5.5 ? -1.0 : 1.0;
  float n = i > 5.5 ? 0.0 : i < 2.5 ? i : 5.0 - i;     // 0 a foot, 1 a shoulder, 2 a top corner
  vec2 a = n < 0.5 ? vec2(PX, 0.0) : n < 1.5 ? vec2(PX, PY - PC) : vec2(PX - PC, PY);
  vec2 b = n < 0.5 ? vec2(PX - 4.0, 0.0) : n < 1.5 ? vec2(PX + 4.0, 9.0) : vec2(PX - 9.0, PY + 1.5);
  vec2 c = n < 0.5 ? vec2(PX, 0.0) : n < 1.5 ? vec2(PX, PY - 1.6) : vec2(PX - 1.6, PY);
  vec2 q = k < 1.0 ? mix(a, b, k) : mix(b, c, k - 1.0);
  return vec2(q.x * side, q.y);
}
`;
const RIB_VS = WORLD + TURN + RIB + /* glsl */ `
uniform float uMirror;
attribute vec3 aOff;    // its foot's middle
attribute vec4 aInfo;   // x brightness, y colour (0..3 round the palette), z its shape + a seed, w how much of a lantern it is
attribute vec4 aRot;    // its turn, and its size
varying vec2 vP;
varying float vSeg, vV;
varying vec4 vInfo;
varying vec3 vW;
void main() {
  float i = position.z;
  if (aInfo.x < 0.002 || (i > 4.5 && aInfo.w < 0.02)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float shape = floor(aInfo.z) * (1.0 - clamp(aInfo.w, 0.0, 1.0));
  vec2 a = ribPt(i, shape), b = ribPt(i + 1.0, shape);
  vec2 t = (b - a) / length(b - a), n = vec2(-t.y, t.x);
  vec2 q = mix(a, b, position.x) + t * (position.x * 2.0 - 1.0) * PB + n * position.y * PB;
  vP = q;
  vSeg = i;
  vInfo = aInfo;
  vec3 w = turn(vec3(q, 0.0) * aRot.w, aRot.xyz) + aOff;
  vV = veil(w);
  if (uMirror > 0.5) w.y = -w.y;
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const RIB_FS = WORLD_FS + RIB + /* glsl */ `
uniform float uMirror;
varying vec2 vP;
varying float vSeg, vV;
varying vec4 vInfo;
varying vec3 vW;
void main() {
  // The nearest piece, and the distance along the gate from its left foot
  float best = 1e9, seg = 0.0, s = 0.0, acc = 0.0;
  int n = vInfo.w < 0.02 ? 5 : 6;
  float shape = floor(vInfo.z + 1e-3) * (1.0 - clamp(vInfo.w, 0.0, 1.0));
  for (int i = 0; i < n; i++) {
    vec2 a = ribPt(float(i), shape), ba = ribPt(float(i) + 1.0, shape) - a, pa = vP - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    float d = length(pa - ba * h);
    float len = length(ba);
    if (d < best) { best = d; seg = float(i); s = acc + h * len; }
    acc += len;
  }
  if (abs(seg - vSeg) > 0.5) discard;
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  float d = best;
  // A light climbs both pillars from the feet through the beat and meets at the top on the next beat
  float m = 1.0 - abs(s / acc - 0.5) * 2.0;      // 0 at the feet, 1 at the middle of the beam
  float comet = exp(-abs(m - uPhase) * acc * 0.1) * uInt * (1.0 - vInfo.w);
  float e = line(d, 0.13) * (1.5 + 3.0 * comet) + (exp(-d * 1.6) * (0.17 + 0.5 * comet) + exp(-d * 0.6) * 0.03) * (1.0 - smoothstep(PB * 0.6, PB, d));
  // Fine detail: dashed rails either side of the tube, and a node of light at every corner
  e += line(d - 0.62, 0.05) * step(0.5, fract(s * 0.35 - uTime * 0.7 + fract(vInfo.z) * 7.0)) * 0.5;
  vec3 col = mix(palCol(vInfo.y), vec3(1.0), 0.25) * e * vInfo.x;
  float dist = length(vW - cameraPosition);
  col *= exp(-dist * 0.0026) * (1.0 - smoothstep(${(P_FAR * 0.55).toFixed(1)}, ${P_FAR.toFixed(1)}, dist)) * (1.0 - uMirror * 0.45) * vV;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// One quad per gate that burns (flames off its beam and pillars) or glows like a lantern (light in its paper)
const FLAME_VS = WORLD + TURN + RIB + /* glsl */ `
uniform float uMirror;
attribute vec3 aOff;
attribute vec4 aInfo;   // x how much it burns, y how much it glows, z its shape + a seed, w colour
attribute vec4 aRot;
varying vec2 vP;
varying vec4 vInfo;
varying vec3 vW;
varying float vV;
void main() {
  if (aInfo.x + aInfo.y < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vP = vec2(position.x * (PX + 5.0) * 2.0, (position.y + 0.5) * (PY + 25.0) - 1.0);
  vInfo = aInfo;
  vec3 w = turn(vec3(vP, 0.0) * aRot.w, aRot.xyz) + aOff;
  vV = veil(w);
  if (uMirror > 0.5) w.y = -w.y;
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FLAME_FS = WORLD_FS + RIB + /* glsl */ `
uniform float uMirror;
varying vec2 vP;
varying vec4 vInfo;
varying vec3 vW;
varying float vV;
float ribD(vec2 p) {
  float best = 1e9, shape = floor(vInfo.z + 1e-3);
  for (int i = 0; i < 5; i++) {
    vec2 a = ribPt(float(i), shape), ba = ribPt(float(i) + 1.0, shape) - a, pa = p - a;
    vec2 q = pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    best = min(best, dot(q, q));
  }
  return sqrt(best);
}
void main() {
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  vec3 col = vec3(0.0);
  float dist = length(vW - cameraPosition);
  if (vInfo.x > 0.004) {
    float sd = fract(vInfo.z) * 9.0;
    float n1 = texture(uN3, vec3(vP.x * 0.021, vP.y * 0.021 - uTime * 0.62, sd)).r;
    float n2 = texture(uN3, vec3(vP.x * 0.055, vP.y * 0.04 - uTime * 1.25, sd + 0.3)).r;
    float f = 0.0;
    for (int i = 0; i < 6; i++) {
      float h = (float(i) + 0.3) * 2.7 * (0.35 + 1.3 * n2);
      float d = ribD(vP - vec2((n1 - 0.5) * (0.6 + h * 0.8), h));
      f += exp(-d * d * (0.6 - 0.07 * float(i))) * (1.0 - float(i) * 0.15) * 0.42;
    }
    f = smoothstep(0.12, 1.15, f * (0.3 + 1.35 * n2));
    f *= mix(0.62, 1.0, smoothstep(PY - 9.0, PY - 2.0, vP.y));
    col += fireCol(f) * vInfo.x * 1.35 * (1.0 - smoothstep(PY + 14.0, PY + 23.0, vP.y)) * (1.0 - smoothstep(PX + 2.5, PX + 5.0, abs(vP.x)));
  }
  if (vInfo.y > 0.004) {
    // the paper: brighter toward the flame at its foot, ribbed across
    vec2 q = abs(vec2(vP.x, vP.y - PY * 0.5)) - vec2(PX, PY * 0.5);
    float cut = (abs(vP.x) - PX + max(vP.y - PY + PC, 0.0));
    float in1 = (1.0 - smoothstep(-0.7, 0.0, max(max(q.x, q.y), cut)));
    vec2 fl = (vP - vec2(0.0, 5.0)) / vec2(6.5, 5.0);
    float lampl = exp(-dot(fl, fl)) * (0.85 + 0.15 * sin(uTime * 2.3 + fract(vInfo.z) * 40.0));
    float rib = 0.86 + 0.14 * smoothstep(0.05, 0.2, abs(fract((vP.x + 0.012 * vP.x * (vP.y - PY * 0.5)) / 8.0) - 0.5));
    col += (mix(uColA, vec3(1.0), 0.1) * lampl * lampl * 1.5 + mix(uColA, uColB, 0.4) * lampl * 0.4 + mix(uColA, uColB, 0.5) * exp(-dot(fl, fl) * 0.12) * 0.09) * in1 * rib * vInfo.y * (1.0 + 0.7 * uVocal);   // (a voice lights them up)
  }
  col *= exp(-dist * 0.0022) * (1.0 - smoothstep(${(P_FAR * 0.6).toFixed(1)}, ${P_FAR.toFixed(1)}, dist)) * (1.0 - uMirror * 0.45) * vV;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The city: real facades (live/flythrough/, two pictures each), neon on some of their edges, screens and bright crowns on
// others; they rise out of the haze far ahead and pass at the camera's speed. The roofs the road lands on are of the same kind.
/**
 * The facades: the file's name; how many floors and bays its picture holds; how high a floor is (world units); how deep the
 * rooms lie behind the glass; the share of their light that comes past the frames (what a far one is worth); how light its
 * plain wall is.
 */
export const FACADES: ReadonlyArray<readonly [string, number, number, number, number, number, number]> = [
  ['007', 24, 48, 3.3, 0.7, 0.98, 0.03],     // glass from floor to ceiling, offices
  ['009', 16, 32, 3.6, 0.9, 0.98, 0.03],     // the same, larger: people at the windows
  ['012', 32, 32, 3.0, 0.8, 0.74, 0.30],     // pale piers, brick between the floors
  ['016', 32, 32, 3.0, 0.8, 0.73, 0.10],     // dark brick, whole floors lit
  ['017', 12, 12, 3.6, 0.9, 0.71, 0.30],     // concrete piers, wide windows
];
/** A column of that table as numbers of the shader. */
function facadeCol(from: number): string {
  const n = FACADES.length;
  return 'vec3[' + n + '](' + FACADES.map(function (f) {
    return 'vec3(' + f.slice(from, from + 3).map(function (x) { return Number(x).toFixed(2); }).join(', ') + ')';
  }).join(', ') + ')';
}
export const TOWER_VS = WORLD + /* glsl */ `
uniform float uMirror, uOpen, uGap;
attribute vec4 aT;    // x from the road's middle, z phase (0..1), width, depth
attribute vec4 aU;    // height, seed, kind, the height it starts at
varying vec3 vL;      // world units from the slab's base centre
varying vec3 vSize;
varying vec3 vN;
varying vec3 vW;
varying float vSeed;
varying float vKind;
flat varying float vOn;   // its lights, one per slab
flat varying float vFac;  // which facade it has
void main() {
  // glass and people beside the road, framed towers behind them
  float pick = fract(aU.y * 41.37 + aU.w * 0.013);
  vFac = aU.z > 4.5 ? (pick < 0.5 ? 4.0 : 3.0)
    : abs(aT.x) < 95.0 ? (pick < 0.4 ? 1.0 : pick < 0.68 ? 0.0 : 4.0)
    : (pick < 0.25 ? 2.0 : pick < 0.45 ? 3.0 : pick < 0.78 ? 0.0 : 4.0);
  float span = ${SPAN.toFixed(1)};
  float z = 64.0 - mod(aT.y * span - uRun, span);   // toward the camera, as the gates
  float up = smoothstep(-1010.0, -800.0, z);        // they rise out of the haze far ahead
  up *= mix(1.0, 0.42 * smoothstep(230.0, 520.0, abs(aT.x)), uOpen);   // and sink away beside the open road
  float base = aU.w * up;
  vSize = vec3(aT.z, aU.x * up, aT.w);
  vL = position * vSize;
  // and sink into the ground as their lights go out (the show's own exit and entrance): clipped at it, whole
  float held = litBase(-z);
  float sunk = (1.0 - (aU.z > 4.5 ? smoothstep(0.55, 1.0, held) : held)) * (vSize.y + base + 1.0);
  vN = normal;
  vSeed = aU.y;
  vKind = aU.z;
  vOn = lightsOn(-z);
  float aside = sign(aT.x) * max(-z - 60.0, 0.0) * uGap * (aU.z > 3.5 && aU.z < 4.5 ? 1.7 : 1.0) * smoothstep(20.0, 50.0, abs(aT.x));   // (a bridge's halves close over us)
  vec3 w = vec3(aT.x + aside + pathAt(z).x, base - sunk, z) + vL;
  if (uMirror > 0.5) { w.y = -w.y; vN.y = -vN.y; }
  vW = w;
  gl_Position = up < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const TOWER_FS = WORLD_FS + /* glsl */ `
uniform float uMirror;
uniform sampler2D ${FACADES.map(function (_, i) { return 'uRooms' + i + ', uWall' + i; }).join(', ')};
const vec3 FAC[${FACADES.length}] = ${facadeCol(1)};   // floors, bays, a floor's height
const vec3 FAD[${FACADES.length}] = ${facadeCol(4)};   // the rooms' depth, what comes past the frames, the plain wall
flat varying float vFac;
// The rooms' light at r (three groups of rooms) and the wall at p, of facade k. (The steps are the caller's: which picture is
// read differs from tower to tower.)
void facade(int k, vec2 r, vec2 p, vec2 dx, vec2 dy, out vec3 rooms, out vec3 wall) {
  ${FACADES.map(function (_, i) {
    return (i ? 'else ' : '') + (i < FACADES.length - 1 ? 'if (k == ' + i + ') ' : '')
      + '{ rooms = textureGrad(uRooms' + i + ', r, dx, dy).rgb; wall = textureGrad(uWall' + i + ', p, dx, dy).rgb; }';
  }).join('\n  ')}
}
varying vec3 vL;
varying vec3 vSize;
varying vec3 vN;
varying vec3 vW;
varying float vSeed;
varying float vKind;
flat varying float vOn;
void main() {
  // each pass stays on its own side of the ground: only a slab sinking into it (the show's own move) crosses it
  if (uMirror > 0.5 ? vW.y > 0.05 : vW.y < -0.05) discard;
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  // The face's own 2D coordinates: across it (from its middle) and up
  float side = step(0.5, abs(vN.x));
  float top = step(0.5, abs(vN.y));
  float u = mix(vL.x, vL.z, side);
  float hw = mix(vSize.x, vSize.z, side) * 0.5;
  float y = vL.y;
  float inner = side * step(0.0, -vN.x * sign(vW.x));   // the face toward the road
  float L = uCity * vOn;
  vec3 trim = mix(palCol(1.0 + vSeed * 1.2), vec3(1.0), 0.15);
  // Its facade. The bays stand whole on the wall, a plain pier at each corner and a parapet on top; each tower has the picture
  // shifted by whole floors and bays, and again at every repeat of it, so that the same people do not stand twice
  int fac = int(vFac + 0.5);
  vec3 F = FAC[fac], D = FAD[fac];
  float tile = F.x * F.z, bay = tile / F.y;
  float wide = max(floor((2.0 * hw - 1.4) / bay), 1.0) * bay * 0.5;
  float up = y / F.z + floor(hash21(vec2(vSeed * 91.0, 3.0 + side * 17.0)) * F.x);
  float across = (u + wide) / bay + floor(hash21(vec2(vSeed * 37.0 + side * 5.0, floor(up / F.x))) * F.y);
  vec2 at = vec2(across / F.y, -up / F.x);                 // (the pictures run down)
  vec2 face = vec2(u, -y) / tile, dx = dFdx(face), dy = dFdy(face);
  float ndv = clamp(-dot(V, vN), 0.0, 1.0);
  // the rooms lie behind the glass: we see further into them along the way we look
  vec2 into = vec2(mix(V.x, V.z, side), -V.y) / max(ndv, 0.12) * D.x;
  into = clamp(into, vec2(-2.4, -0.7), vec2(2.4, 0.7)) / tile;
  vec3 rooms, wall;
  float thin = 1.0 + 1.6 * smoothstep(0.1, 0.3, max(abs(dx.y), abs(dy.y)) * F.x);      // (floors a few pixels high would shimmer: they run together)
  facade(fac, at + into, at, dx * thin, dy * thin, rooms, wall);
  float solid = 1.0 - (1.0 - top) * step(abs(u), wide) * step(y, vSize.y - 1.6);
  float fine = 1.0 - smoothstep(0.35, 1.2, max(length(dx), length(dy)) * F.y);   // far off its bays run together
  float glass = mix(wall.g, 1.0, fac < 2 ? 0.35 : 0.0) * (1.0 - solid);      // (thin frames of a wall of glass: not black bars)
  float alb = mix(wall.r * wall.r, D.z, solid);
  // Each group of rooms has a colour of the palette, each tower more of one than of another; one group trembles with the highs
  vec3 lean = 0.55 + 0.9 * fract(vSeed * vec3(17.3, 29.7, 53.1));
  vec3 lit = mix(uColB, uColA, 0.85) * rooms.r * lean.x + mix(uColB, uColA, 0.4) * rooms.g * lean.y
    + (uColC * 1.5 + uColB * 0.2) * rooms.b * lean.z * (0.8 + 0.6 * uHigh);
  lit *= mix(D.y * (1.0 - solid), glass, fine);
  // Dark walls, and glass that mirrors the glow of the sky and the road's end, every pane a little otherwise
  vec3 col = uColC * 0.008 + mix(uColB, uColC, 0.5) * pow(1.0 - ndv, 3.0) * 0.03 * (0.3 + 0.7 * uCity);
  float tilt = (hash21(floor(vec2(across * 2.0, up)) + vSeed * 13.0) - 0.5) * 0.09 * fine;
  vec3 mir = reflect(V, nrm(vN + vec3((1.0 - side) * tilt, tilt * 0.6, side * tilt)));
  col += haze(mir) * (0.06 + 0.94 * pow(1.0 - ndv, 5.0)) * glass * 0.7;
  // The street lights its walls from below; the light at the road's end, and the kick's wave as it runs by, catch the piers' sides
  float relief = (wall.b * 2.0 - 1.0) * fine * (1.0 - solid) * vN.x * side;
  float wave = exp(-abs(-vW.z - uWave.x) * 0.03) * uWave.y;
  vec3 street = mix(uColB, uColA, 0.3) * exp(-max(vW.y, 0.0) * 0.04) * (0.1 + 0.05 * wave);
  street += mix(uColB, uColA, 0.5) * max(relief, 0.0) * (0.12 * uCore + 0.08 * wave);
  col += alb * (street + (uColC * 0.6 + uColB * 0.4) * 0.07) * L;
  col += lit * L * mix(0.5, 1.0, smoothstep(70.0, 260.0, dist));
  // Neon up the edges of some, and round their tops
  float neon = step(0.55, fract(vSeed * 13.7));
  float edges = line(hw - abs(u), 0.1) * neon + line(vSize.y - y, 0.13) * (1.0 - top);
  col += trim * edges * (0.5 + 0.5 * uBeat) * L;
  if (vKind > 0.5 && vKind < 1.5) {
    // A screen: bars of the music, in lamps
    float y0 = vSize.y * 0.42, y1 = vSize.y * 0.86;
    vec2 g = vec2((u + hw) / 1.7, (y - y0) / 1.7);
    vec2 gi = floor(g), gf = abs(fract(g) - 0.5);
    float cols = max(floor(2.0 * hw / 1.7), 1.0);
    float x = (gi.x + 0.5) / cols;
    float band = mix(uBass, x < 0.5 ? uMid : uHigh, smoothstep(0.15, 0.85, x));
    float lv = clamp((0.2 + 0.9 * band) * (0.55 + 0.45 * sin(gi.x * 1.9 + uTime * 1.7 + vSeed * 30.0)) + 0.25 * uBeat, 0.06, 1.0);
    float h = (gi.y + 0.5) * 1.7 / max(y1 - y0, 1.0);
    float in1 = step(y0, y) * step(y, y1) * step(abs(u), hw - 1.2) * (1.0 - top);
    float gw = max(fwidth(g.x), fwidth(g.y));
    float lamp = mix((1.0 - smoothstep(0.3, 0.4 + gw, max(gf.x, gf.y))), 0.45, smoothstep(0.4, 1.1, gw));
    col = mix(col, uColC * 0.01 + mix(uColB, uColA, h) * lamp * step(h, lv) * 0.85 * L + uColC * lamp * 0.03 * L, in1);
  } else if (vKind > 1.5 && vKind < 2.5) {
    // A lit crown, breathing on the bar
    float cr = smoothstep(vSize.y - 9.0, vSize.y - 1.0, y) * (1.0 - top);
    float slat = 0.35 + 0.65 * smoothstep(0.15, 0.3, abs(fract(u / 1.6) - 0.5));
    col += trim * cr * slat * (0.3 + 0.5 * exp(-uBar * 4.0) * uInt) * L;
  } else if (vKind > 3.5) {
    // A bridge across: a rail of light, and traffic both ways
    col = uColC * 0.02 + trim * (line(y - 0.7, 0.12) + line(y - 3.9, 0.07) * 0.6) * (0.45 + 0.35 * uBeat) * (1.0 - side) * L;
    for (int i = 0; i < 2; i++) {
      float dirn = i == 0 ? 1.0 : -1.0;
      float q = u / 23.0 + dirn * uTime * (0.9 + 0.3 * float(i)) + vSeed * 9.0;
      float there = step(0.4, hash11(floor(q) + float(i) * 57.0));
      vec2 cp = vec2((fract(q) - 0.5) * 23.0, y - (i == 0 ? 2.0 : 2.9));
      col += (i == 0 ? mix(uColA, vec3(1.0), 0.3) : mix(uColC, uColB, 0.4) * 1.5) * there * exp(-cp.x * cp.x * 0.3 - cp.y * cp.y * 5.0) * 1.2 * (1.0 - top) * (1.0 - side) * L;
    }
  } else if (vKind > 2.5) {
    // A strip of light up the face toward the road; a pulse climbs it once a bar
    float climb = exp(-abs(y / max(vSize.y, 1.0) - uBar) * 9.0);
    col += trim * line(u, 0.2) * inner * (0.3 + 2.4 * climb * uInt) * L;
  }
  if (vKind > 4.5) {
    // A roof the road lands on: a bright crown, lines of light down its corners, a floodlit deck with a row of lamps
    float cr = smoothstep(vSize.y - 7.0, vSize.y - 0.5, y) * (1.0 - top);
    col += trim * cr * (0.35 + 0.65 * smoothstep(0.15, 0.3, abs(fract(u / 2.4) - 0.5))) * (0.6 + 0.7 * uBeat) * L;
    col += trim * line(hw - abs(u) - 1.0, 0.25) * (1.0 - top) * 0.9 * L;
    vec2 e = vSize.xz * 0.5 - abs(vL.xz);
    vec2 g = vec2(e.x - 2.2, (fract(vL.z / 6.0) - 0.5) * 6.0);
    col += top * L * (mix(uColB, uColC, 0.6) * (0.012 + 0.03 * line(abs(fract(vL.x / 6.5) - 0.5) * 6.5, 0.05) + 0.03 * line(abs(fract(vL.z / 6.0) - 0.5) * 6.0, 0.05)) + trim * line(min(e.x, e.y) - 1.0, 0.3) * (0.8 + 0.6 * uBeat)
      + mix(uColA, vec3(1.0), 0.3) * exp(-dot(g, g) * 1.6) * (0.9 + 0.9 * uBeat)
      + mix(uColB, uColC, 0.3) * step(0.5, fract((vL.x + abs(vL.z)) / 9.0)) * step(e.x, 9.0) * step(4.0, e.x) * 0.11 + gateLight(vW.z) * 0.032);
  } else if (top > 0.5) {
    // Roofs from above: machinery, a rim of light
    vec2 q = vec2(vL.x, vL.z);
    vec2 e = vSize.xz * 0.5 - abs(q);
    float unit = step(0.72, hash21(floor(q / 5.0) + vSeed * 7.0));
    col += uColC * 0.02 * unit + trim * line(min(e.x, e.y) - 0.5, 0.14) * 0.55 * L;
  }
  col += titanLight(vW, vN) * (0.05 + 0.3 * alb);
  col = mix(col, haze(V), 1.0 - exp(-dist * uFog * 1.1));
  if (uMirror > 0.5) col *= 0.5;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The solid logos: extruded, dark chrome with a neon inlay, LED cells and a seam of light through the slab. Small ones beside
// every 8th gate; one of them, at the drop, as wide as the screen.
const GATE_VS = WORLD + TURN + /* glsl */ `
uniform vec3 uOff, uRotG;
uniform vec2 uSizeG;                  // world units a logo unit, across and in depth
uniform float uMirror, uSink;         // uSink: how far it has sunk into the ground (its own exit and entrance)
varying vec3 vL;
varying vec3 vN;
varying vec3 vW;
varying float vV;
void main() {
  vL = position;
  vN = turn(normal, uRotG);
  vec3 w = turn(position * uSizeG.xxy, uRotG) + uOff - vec3(0.0, uSink, 0.0);
  vV = veil(w);
  if (uMirror > 0.5) { w.y = -w.y; vN.y = -vN.y; }
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const GATE_FS = WORLD_FS + /* glsl */ `
uniform vec2 uSizeG;
uniform float uMirror, uCharge, uFlashG, uSeedG, uFace;   // uFace: how much its faces glow
uniform float uOn;   // its lights (all but the chrome's reflections), for the show's own exit and entrance
varying vec3 vL;
varying vec3 vN;
varying vec3 vW;
varying float vV;
vec3 env(vec3 r, float cap) {
  vec3 c = uColC * 0.02 + uColB * 0.04 * smoothstep(-0.4, 0.6, r.y);
  float fwd = max(-r.z, 0.0);
  c += uColA * (cap * (pow(fwd, 400.0) * 2.0 + pow(fwd, 40.0) * 0.1) + (1.0 - cap) * pow(fwd, 3000.0) * 1.6);
  c += mix(uColB, uColA, 0.3) * pow(max(r.z, 0.0), 2.0) * 0.03;
  return c;
}
void main() {
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  float nl = length(vN);
  vec3 N = nl > 1e-5 ? vN / nl : vec3(0.0, 0.0, 1.0);
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  float sd = logoSd(vL.xy) * 8.0;      // as if it were 80 across; < 0 inside
  float cap = smoothstep(0.6, 0.9, abs(N.z));
  float side = 1.0 - cap;
  float ndv = clamp(-dot(V, N), 0.0, 1.0);
  vec3 col = env(reflect(V, N), cap) * (0.35 + 0.65 * pow(1.0 - ndv, 4.0)) * (0.3 + 0.7 * cap);
  // A specular sweep crosses the faces once a bar
  float sweep = exp(-abs(fract(vL.x * 0.08 + vL.y * 0.15 - uBar + 0.5) - 0.5) * 40.0);
  col += mix(uColB, uColA, 0.5) * sweep * cap * (0.2 + 0.7 * uBeat) * uOn;
  // The faces glow in the palette so it reads as a solid logo from afar
  col += mix(mix(uColC, uColB, 0.45 + 0.4 * clamp(vL.y + 0.5, 0.0, 1.0)), uColA, uFace * 0.32) * cap * uFace * (0.62 + 0.3 * uBeat) * (0.75 + 0.5 * smoothstep(-1.0, 1.0, vL.y)) * uOn;
  // Machined grooves along the bars
  col *= mix(1.0, 0.5, cap * smoothstep(0.36, 0.5, abs(fract(vL.y * 55.0) - 0.5)) * (1.0 - smoothstep(0.3, 0.9, fwidth(vL.y * 55.0))));
  // A neon inlay just inside each letter's edge
  float inl = line(sd + 0.45, 0.09);
  col += mix(uColA, vec3(1.0), 0.35) * inl * cap * (0.9 + 0.6 * uCharge + 1.2 * uFlashG) * uOn;
  // (min: at an edge-on sliver the interpolated position lands far outside the logo and exp() would overflow)
  col += uColA * exp(min(sd, 0.0) * 2.2) * cap * 0.1 * (0.5 + uCharge) * uOn;
  // LED cells; a sweep runs across the logo every bar
  vec2 cg = vL.xy * 30.0;
  float h = hash21(floor(cg) + uSeedG * 13.0);
  float sq = 1.0 - smoothstep(0.24, 0.34, max(abs(fract(cg.x) - 0.5), abs(fract(cg.y) - 0.5)));
  float led = step(0.9, h) * step(sd, -0.9) * sq * cap;
  float run = exp(-abs(fract(vL.x * 0.1 + 0.5 - uBar) - 0.5) * 10.0);
  col += mix(uColA, uColB, step(0.95, h)) * led * (0.15 + 1.2 * run * (0.3 + uBeat) + uFlashG) * uOn;
  // The slab's sides: a seam of light half way through, and bands across the depth
  col += uColB * exp(-abs(vL.z) * 14.0) * side * (0.4 + 0.8 * uCharge + 1.6 * uFlashG) * uOn;
  col += mix(uColB, uColC, 0.4) * side * uFace * 0.12 * uOn;
  col = mix(col, haze(V), 1.0 - exp(-dist * uFog * 0.7));
  if (uMirror > 0.5) col *= 0.55;
  gl_FragColor = vec4(safe(col * vV), 1.0);
}`;

// The great gate's light and flames, on a sheet just behind its letters
const TFIRE_FS = WORLD_FS + /* glsl */ `
uniform float uMirror, uOn, uBurnT;
varying vec3 vL;
varying vec3 vW;
void main() {
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  vec2 q = vL.xy;
  float d = max(logoSd(q), 0.0);
  vec2 bx = max(abs(q) - vec2(5.0, 1.0), 0.0);
  float edge = 1.0 - smoothstep(0.55, 1.25, length(bx * vec2(1.0, 0.8)));
  vec3 col = mix(uColA, uColB, 0.45) * (exp(-d * 9.0) * 0.42 + exp(-d * 2.6) * 0.11) * edge * (0.7 + 0.6 * uBeat);
  if (uBurnT > 0.004) {
    float n1 = texture(uN3, vec3(q.x * 0.34, q.y * 0.34 - uTime * 0.42, uTime * 0.05)).r;
    float n2 = texture(uN3, vec3(q.x * 0.8 + 0.3, q.y * 0.62 - uTime * 0.8, 0.4)).r;
    float f = 0.0;
    for (int i = 0; i < 6; i++) {
      float h = (float(i) + 0.4) * 0.19 * (0.35 + 1.3 * n2);
      float dd = max(logoSd(q - vec2((n1 - 0.5) * (0.06 + h * 0.8), h)), 0.0);
      f += exp(-dd * dd * 160.0) * (1.0 - float(i) * 0.15) * 0.42;
    }
    f = smoothstep(0.12, 1.15, f * (0.3 + 1.35 * n2));
    col += fireCol(f) * uBurnT * 0.62;
  }
  gl_FragColor = vec4(safe(col * uOn * (1.0 - 0.45 * uMirror)), 1.0);
}`;

// ---------------------------------------------------------------------------
// The start line's gantry: a truss over the road with five pairs of lamps. One quad, drawn flat.
const LINE_FS = WORLD_FS + /* glsl */ `
uniform float uMirror, uOn, uLamps;
varying vec3 vL;
varying vec3 vW;
float bar(vec2 p, vec2 a, vec2 b, float w) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - w;
}
void main() {
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  vec2 p = vec2(abs(vL.x), vL.y);
  // two legs of lattice, two chords across, zigzag between them
  float d = min(bar(p, vec2(16.2, 0.0), vec2(16.2, 13.4), 0.2), bar(p, vec2(18.0, 0.0), vec2(18.0, 13.4), 0.2));
  d = min(d, min(bar(p, vec2(0.0, 11.4), vec2(18.0, 11.4), 0.2), bar(p, vec2(0.0, 13.4), vec2(18.0, 13.4), 0.2)));
  float k = mod(p.x, 2.0), e = abs(k - 1.0);
  if (p.x < 16.2) d = min(d, abs((p.y - 11.4) - e * 2.0) * 0.7 - 0.11);
  float ky = abs(mod(p.y, 1.8) - 0.9) * 2.0;
  if (p.x > 16.2 && p.x < 18.0 && p.y < 11.4) d = min(d, abs((p.x - 16.2) - ky) * 0.7 - 0.1);
  float aa = max(fwidth(vL.y), 0.02);
  float solid = 1.0 - smoothstep(-aa, aa, d);
  // the lamps' housings hang under it
  float lx = vL.x / 3.6 + 2.5;
  float li = clamp(floor(lx), 0.0, 4.0);
  vec2 lp = vec2((lx - li - 0.5) * 3.6, vL.y - 9.2);
  float house = max(abs(lp.x) - 1.35, abs(lp.y) - 2.0);
  solid = max(solid, 1.0 - smoothstep(-aa, aa, house));
  vec3 col = uColC * 0.02 + uColB * 0.012 * smoothstep(9.0, 14.0, vL.y);
  col += mix(uColB, uColA, 0.4) * line(d + 0.1, 0.05) * 0.16 * (0.4 + uBeat);
  float glow = 0.0;
  vec2 q = vec2(lp.x, abs(lp.y) - 0.95);
  float ld = length(q);
  float lit = clamp(uLamps - li, 0.0, 1.0);
  float disc = 1.0 - smoothstep(0.72 - aa, 0.72 + aa, ld);
  col = mix(col, uColB * 0.03 + mix(uColB, uColA, 0.45) * lit * (0.75 + 0.6 * uBeat), disc);
  for (int i = 0; i < 5; i++) {
    vec2 g = vec2(vL.x - (float(i) - 2.0) * 3.6, vL.y - 9.2);
    glow += clamp(uLamps - float(i), 0.0, 1.0) * (exp(-dot(g, g) * 0.12) * 0.13 + exp(-dot(g, g) * 0.02) * 0.022);
  }
  glow *= smoothstep(0.0, 5.0, 20.0 - abs(vL.x)) * smoothstep(0.0, 2.4, 16.0 - vL.y) * smoothstep(0.0, 4.0, vL.y);
  float a = solid * uOn;
  vec3 out1 = (col * solid + uColB * glow * (0.6 + 0.7 * uBeat)) * uOn * (1.0 - 0.45 * uMirror);
  gl_FragColor = vec4(safe(out1), a);
}`;
const FLAT_VS = WORLD + /* glsl */ `
uniform vec3 uOff;
uniform vec2 uSizeG;
uniform float uMirror, uSink;
varying vec3 vL;
varying vec3 vW;
void main() {
  vL = position;
  vec3 w = position * uSizeG.xxy + uOff - vec3(0.0, uSink, 0.0);
  if (uMirror > 0.5) w.y = -w.y;
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

// ---------------------------------------------------------------------------
// The rivals: a dark tail with two bars of light, and a ribbon of light standing in the air behind each.
const RIVAL_VS = WORLD + /* glsl */ `
uniform float uMirror;
attribute vec4 aR;    // along the ribbon (0 at the craft, 1 at its end; -1: the craft itself), across, colour, seed
varying vec4 vR;
varying vec3 vW;
varying float vV;
void main() {
  vR = aR;
  vec3 w = position;
  vV = veil(w);
  if (uMirror > 0.5) w.y = -w.y;
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const RIVAL_FS = WORLD_FS + /* glsl */ `
#define RIV_W ${RIV_W.toFixed(1)}
#define RIV_H ${RIV_H.toFixed(1)}
uniform float uMirror, uRiv, uIdle, uAloft;
varying vec4 vR;
varying vec3 vW;
varying float vV;
void main() {
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < 0.0) discard;
  float dist = length(vW - cameraPosition);
  vec3 c = palCol(vR.z);
  vec3 col;
  if (vR.x < -0.5) {
    // the glow behind a car: round its bar of light, and low between its wheels, where its engine beats
    vec2 p = vec2((fract(vR.w) * 4.0 - 2.0) * RIV_W, (vR.y * 0.5 + 0.5) * RIV_H);
    // (the lamps lie a little further off than this quad: their glow is moved along our line of sight onto them)
    vec3 see = vW - cameraPosition;
    vec2 l = p + see.xy * vec2(1.0, 1.0 - 2.0 * uMirror) * (1.04 / max(-see.z, 4.0)) * (1.0 - uAloft);
    vec2 t = vec2(max(abs(l.x) - 1.5, 0.0), (l.y - 2.1) * 1.6), e = vec2(p.x * 0.62, (p.y - 0.25) * 2.4);
    col = mix(c, vec3(1.0), 0.1) * (exp(-dot(t, t) * 14.0) * 0.4 + exp(-length(t) * 3.4) * 0.14) * (1.0 + uAloft)
      + c * exp(-dot(e, e)) * (0.14 + (0.2 + 0.4 * uIdle) * uBeat);
    vec2 q = abs(vec2(fract(vR.w) * 4.0 - 2.0, vR.y));
    col *= 1.0 - smoothstep(0.6, 1.0, max(q.x, q.y));
  } else {
    float along = 1.0 - vR.x;
    float e = exp(-abs(vR.y - 0.08) * 16.0) + 0.16 * (1.0 - vR.y) + 0.35 * exp(-abs(vR.y - 0.96) * 30.0);
    float pulse = exp(-abs(vR.x - uPhase) * 9.0) * uInt;
    col = mix(c, vec3(1.0), 0.2 * along) * e * along * along * (0.8 + 1.2 * pulse) * (1.0 - uIdle) * smoothstep(0.03, 0.17, vR.x);   // (it begins behind the car)
  }
  col *= uRiv * lightsOn(-vW.z) * exp(-dist * 0.0028) * (1.0 - 0.45 * uMirror) * vV;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// The rivals' cars (live/flythrough/car.bin.gz): their paint shows what stands round them, the gates as they pass over, the
// road's edges along their flanks, the lamps over the start line. Aloft their wheels lie flat.
export const HUBS: ReadonlyArray<readonly [number, number, number]> = [[0, 0, 0], [-2.147, WHEEL_R, -7.535], [2.147, WHEEL_R, -7.535], [-2.166, WHEEL_R, -1.378], [2.166, WHEEL_R, -1.378]];
export const CAR_VS = WORLD + TURN + /* glsl */ `
uniform float uMirror, uRoll, uAloft;
attribute vec4 aKind;   // what it is made of, and which wheel it belongs to (0: none)
attribute vec4 aAt;     // a car: the middle of its rear end on the road, and its colour (0..3 round the palette)
attribute vec4 aTurn;   // its heading (yaw, pitch, roll), and how much of it stands (its own exit and entrance: it sinks as the towers do)
varying vec3 vP;
varying vec3 vN;
varying vec3 vW;
varying float vX;       // how far it is from the road's middle
varying float vV;
flat varying float vKind;
flat varying float vCol;
const vec3 HUB[5] = vec3[5](${HUBS.map(function (h) { return 'vec3(' + h.map(function (x) { return x.toFixed(3); }).join(', ') + ')'; }).join(', ')});
void main() {
  vec3 p = position, n = normal;
  int wheel = int(aKind.y + 0.5);
  if (wheel > 0) {
    vec3 h = HUB[wheel];
    float c = cos(uRoll), s = sin(uRoll);
    p -= h;
    p.yz = vec2(c * p.y + s * p.z, c * p.z - s * p.y); n.yz = vec2(c * n.y + s * n.z, c * n.z - s * n.y);
    float f = uAloft * 1.5 * sign(h.x), cf = cos(f), sf = sin(f);
    p.xy = vec2(cf * p.x - sf * p.y, sf * p.x + cf * p.y); n.xy = vec2(cf * n.x - sf * n.y, sf * n.x + cf * n.y);
    p += h - vec3(0.0, 0.45 * uAloft, 0.0);
  }
  p.y -= (1.0 - aTurn.w) * 2.7;
  vP = p;
  vec3 w = turn(p, aTurn.xyz) + aAt.xyz;
  vN = turn(n, aTurn.xyz);
  vX = w.x - pathAt(w.z).x;
  vV = veil(w);
  vKind = aKind.x;
  vCol = aAt.w;
  if (uMirror > 0.5) { w.y = -w.y; vN.y = -vN.y; }
  vW = w;
  gl_Position = aTurn.w < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
export const CAR_FS = WORLD_FS + /* glsl */ `
uniform float uMirror, uRiv, uAloft;
uniform vec4 uOver;     // the gates over us: where the next one stands, how far apart they are, how bright; the start line's lamps
uniform float uGantry;  // where the start line stands
varying vec3 vP;
varying vec3 vN;
varying vec3 vW;
varying float vX;
varying float vV;
flat varying float vKind;
flat varying float vCol;
// What a car sees along r, blurred by b: the sky's glow, the road's edges, the frames of light over the road, lit windows
vec3 sees(vec3 r, float b) {
  float h = max(vP.y, 0.05);
  vec3 o = haze(r);
  vec3 ec = mix(uColB, uColA, 0.35);
  if (r.y < -0.01) {
    float x = abs(vX + r.x * h / -r.y) - (RW - 0.8);
    o = o * 0.25 + ec * exp(-x * x / (0.12 + 3.0 * b)) * (0.5 + 0.4 * uBeat) * (0.4 + 0.6 * uLow);
  } else {
    // where it meets the frames' own walls and roof
    float t = min((${PX.toFixed(1)} - sign(r.x) * vX) / max(abs(r.x), 1e-3), (${PY.toFixed(1)} - h) / max(r.y, 1e-3));
    float z = vW.z + r.z * t, w = 0.35 + 5.0 * b;
    float g = (fract((z - uOver.x) / uOver.y + 0.5) - 0.5) * uOver.y, l = z - uGantry;
    o += (ec * exp(-g * g / (w * w)) * uOver.z * 1.3 + mix(uColA, vec3(1.0), 0.3) * exp(-l * l / (w * w * 9.0)) * uOver.w * 1.6) * exp(-t * 0.006);
    // the city's rooms beside the road
    float tc = (46.0 - sign(r.x) * vX) / max(abs(r.x), 1e-3);
    vec2 cell = vec2((vW.z + r.z * tc - uRun) / 8.0, (h + r.y * tc) / 3.4);
    float on = step(0.72, hash21(mod(floor(cell), 272.0))) * (1.0 - smoothstep(9.0, 15.0, cell.y));
    vec2 e = abs(fract(cell) - 0.5);
    o += mix(uColB, uColA, 0.5) * mix(on * (1.0 - smoothstep(0.3, 0.45, max(e.x, e.y))), 0.12, clamp(b * 4.0, 0.0, 1.0)) * 0.16 * uCity * exp(-tc * 0.01) * (1.0 - uAloft);
  }
  // the light at the road's end
  float c = max(dot(r, nrm(uLight - cameraPosition)), 0.0);
  return o + mix(uColA, vec3(1.0), 0.3) * (pow(c, mix(90.0, 14.0, clamp(b * 3.0, 0.0, 1.0))) * (0.5 + 0.7 * uCore)) * mix(1.0, 0.4, clamp(b * 3.0, 0.0, 1.0));
}
void main() {
  if (vP.y < 0.0) discard;       // what has sunk into the road
  if (uMirror > 0.5 ? vW.y > 0.0 : vW.y < -0.05) discard;
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4), N = nrm(vN);
  float ndv = clamp(-dot(V, N), 0.0, 1.0), fr = pow(1.0 - ndv, 5.0);
  vec3 R = reflect(V, N);
  if (uMirror > 0.5) R.y = -R.y;                     // (the image shows what the car itself mirrors)
  vec3 c = palCol(vCol), col;
  float clear = 1.0 - smoothstep(0.15, 0.7, length(fwidth(N)));   // (a crease finer than a pixel mirrors nothing sharp: it would sparkle)
  float up = N.y * (uMirror > 0.5 ? -1.0 : 1.0);
  float shade = mix(1.0, smoothstep(-0.1, 1.3, vP.y), 0.75 * smoothstep(0.3, -0.5, up));   // dark underneath
  float on = uRiv * lightsOn(-vW.z);
  if (vKind < 0.5) col = sees(R, 0.0) * (0.05 + 0.95 * fr) * clear + sees(R, 0.09) * c * (0.45 + 0.45 * c) + c * (0.03 + 0.02 * up + 0.22 * pow(1.0 - ndv, 3.0) * clear) * on;
  else if (vKind < 1.5) col = sees(R, 0.02) * (0.05 + 0.95 * fr) * clear + uColC * 0.004;
  else if (vKind < 2.5) col = sees(R, 0.2) * (0.02 + 0.3 * fr);
  else if (vKind < 3.5) col = sees(R, 0.0) * (0.09 + 0.91 * fr) * clear;
  else if (vKind < 4.5) col = mix(c, vec3(1.0), 0.18) * (2.4 + 2.0 * uAloft) * on;
  else if (vKind < 5.5) col = c * (0.9 + 1.6 * uAloft) * on;
  else if (vKind < 6.5) col = sees(R, 0.3) * (0.03 + 0.12 * fr);
  else if (vKind < 7.5) {
    float face = smoothstep(0.35, 0.95, abs(N.x) + uAloft);
    col = sees(R, 0.04) * 0.7 * clear + c * on * (0.012 + face * (0.02 + 0.06 * uBeat) + 1.4 * uAloft);
  }
  else if (vKind < 8.5) col = mix(uColA, vec3(1.0), 0.5) * 2.0 * on;
  else col = c * (0.75 + 1.2 * uAloft) * on;
  bool lamp = vKind > 7.5 || (vKind > 3.5 && vKind < 5.5);
  if (!lamp) col *= shade * (0.35 + 0.65 * uRiv);
  col += gateLight(vW.z) * max(up, 0.0) * c * 0.05;
  col += titanLight(vW, N) * (0.03 + 0.1 * c);
  col = mix(haze(V), col, exp(-dist * 0.0022) * vV);
  float a = 1.0;
  if (uMirror > 0.5) a *= 0.6 * exp(-max(vP.y, 0.0) * (lamp ? 0.3 : 0.9));      // (its image in the wet road breaks up, as the logo's does)
  gl_FragColor = vec4(safe(col), clamp(a, 0.0, 1.0));
}`;

// ---------------------------------------------------------------------------
// Speed lines streaming past, and dust glinting in the light of the core.
export const STREAK_VS = LIGHTS + /* glsl */ `
uniform float uRun, uLen, uLow;
uniform vec2 uCamXY;
uniform vec3 uColA, uColB, uColC;
attribute vec4 aS;   // angle, radius, phase, random
varying vec3 vC;
void main() {
  float span = 272.0;
  float speed = (4.0 + floor(aS.w * 4.0)) * 0.25;
  float z = 12.0 - mod(aS.z * span - uRun * speed, span);   // toward the camera, as the gates
  float len = 0.5 + uLen * (0.6 + aS.w * 1.6);
  vec2 dir = vec2(cos(aS.x), sin(aS.x));
  vec2 side = vec2(-dir.y, dir.x);
  float w = 0.03 + 0.045 * aS.w;
  vec3 p = vec3(uCamXY + dir * aS.y + side * position.x * w, z + position.y * len);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  float fade = smoothstep(-262.0, -170.0, z) * (1.0 - smoothstep(4.0, 12.0, z)) * mix(1.0, smoothstep(0.2, 1.5, p.y), uLow);
  vec3 c = aS.w < 0.33 ? uColA : aS.w < 0.75 ? uColB : uColC;
  vC = mix(c, vec3(1.0), 0.3) * fade * lightsOn(-z) * (0.15 + position.y * 0.85);   // bright at the head, the end nearest the camera
}`;

const STREAK_FS = SAFE + /* glsl */ `
uniform float uStreakGain;
varying vec3 vC;
void main() { gl_FragColor = vec4(safe(vC * uStreakGain), 1.0); }`;

export const DUST_VS = WORLD + /* glsl */ `
uniform float uSize, uDustGain;
uniform vec3 uDustAt;
attribute vec4 aS;
varying vec3 vCol;
void main() {
  float span = 136.0;
  vec3 p = vec3((aS.x - 0.5) * 90.0 + uDustAt.x, uDustAt.y + (aS.y - uDustAt.z) * 44.0, 6.0 - mod(aS.z * span - uRun, span));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.35 + aS.w) / max(1.0, -mv.z);
  float tw = 0.6 + 0.4 * sin(uTime * (1.5 + aS.w * 4.0) + aS.w * 50.0);
  float fade = smoothstep(-132.0, -90.0, p.z) * (1.0 - smoothstep(1.0, 6.0, p.z));
  vCol = mix(uColB, uColA, aS.w) * tw * fade * (0.3 + 0.5 * uHigh + 0.4 * uTitan.w) * uDustGain * lightsOn(-p.z);
}`;

// Sparks where the road is struck: at the drop, and at every landing on a roof. They shoot ahead faster than we go, slow,
// fall toward the road, and we fly through them over the next beats.
export const SPARK_VS = /* glsl */ `
uniform float uBurstT, uSize, uSparkY, uBurstGain, uSparkV;
uniform vec3 uBurstPos;
uniform vec3 uColA, uColB;
attribute vec4 aS;
varying vec3 vCol;
void main() {
  float t = uBurstT;
  float ang = aS.x * 6.2831853;
  vec2 dir = vec2(cos(ang) * 1.8, abs(sin(ang)));
  float k = 1.6 + aS.w * 1.4;
  float e = (1.0 - exp(-k * t)) / k;
  float ahead = uSparkV * (0.8 + aS.z * 0.9) * (1.0 - exp(-(3.0 + aS.w * 1.6) * t));
  vec3 p = uBurstPos + vec3(dir * (0.8 + aS.y * 2.5 + (8.0 + aS.y * 26.0) * e), -ahead);
  p.y -= 14.0 * t * t;
  p.y = max(p.y, uSparkY + 0.15);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float life = (1.0 - smoothstep(0.3, 1.7, t)) * step(0.0, t);
  gl_PointSize = min(uSize * (0.6 + aS.w) * (0.6 + life) / max(0.5, -mv.z), uSize * 0.4);   // no blot as the camera passes one
  vCol = mix(mix(uColA, vec3(1.0), 0.6), uColB, smoothstep(0.0, 1.2, t + aS.w * 0.5)) * life * (1.2 + aS.z) * uBurstGain;
}`;

// Small lanterns, hundreds of them, rising out of the clouds
const MOTE_VS = WORLD + /* glsl */ `
uniform float uSize, uMotes, uMoteY;
attribute vec4 aS;
varying vec3 vCol;
void main() {
  float span = 544.0;
  float z = 8.0 - mod(aS.z * span - uRun * 0.75, span);
  float y = uMoteY - 74.0 + fract(aS.y + uTime * (0.006 + 0.008 * aS.w)) * 210.0;
  float x = (aS.x - 0.5) * 620.0 + 7.0 * sin(uTime * 0.2 + aS.w * 40.0);
  vec4 mv = viewMatrix * vec4(x, y, z, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * (60.0 + 60.0 * fract(aS.w * 13.0)) / max(1.0, -mv.z), 2.0, uSize * 1.3);
  float there = clamp((uMotes - aS.w) * 16.0, 0.0, 1.0);
  float yy = (y - uMoteY + 74.0) / 210.0;
  float fade = smoothstep(-536.0, -380.0, z) * (1.0 - smoothstep(-18.0, 4.0, z)) * smoothstep(0.0, 0.12, yy) * (1.0 - smoothstep(0.8, 1.0, yy));
  vCol = mix(mix(uColA, uColB, 0.45), uColB, fract(aS.w * 7.0)) * there * fade * (0.8 + 0.2 * sin(uTime * 3.0 + aS.w * 90.0)) * lightsOn(-z) * veil(vec3(x, y, z));
}`;
const MOTE_FS = SAFE + /* glsl */ `
varying vec3 vCol;
void main() {
  // a paper lantern: taller than wide, brighter at its foot
  vec2 d = gl_PointCoord - 0.5;
  float body = (1.0 - smoothstep(0.15, 0.21, abs(d.x) + 0.12 * max(-d.y, 0.0))) * (1.0 - smoothstep(0.24, 0.3, abs(d.y)));
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(safe(vCol * (body * (0.55 + 1.0 * smoothstep(-0.25, 0.28, d.y)) + exp(-r * 20.0) * 0.22)), 1.0);
}`;

// Fireworks over the city: each shell a sphere of sparks that slows, falls and goes out, every spark a streak from where
// it was a moment ago to where it is
const WORKS_VS = WORLD + /* glsl */ `
uniform vec4 uShell[${BURSTS}];    // its place, and its age in seconds (< 0: not there)
uniform float uWorks;
attribute vec4 aS;    // a direction, and its shell
varying vec3 vCol;
varying float vX;
vec3 spark(vec4 sh, vec3 dir, float reach, float t) {
  return sh.xyz + dir * reach * (1.0 - exp(-2.3 * t)) - vec3(0.0, 9.0 * t * t, 0.0);
}
void main() {
  int i = int(aS.w + 0.5);
  vec4 sh = uShell[i];
  float t = sh.w;
  if (t < 0.0 || t > 2.8) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vX = 0.0; return; }
  float rnd = fract(aS.x * 43.7 + aS.y * 17.3 + aS.z * 91.1);
  float reach = (170.0 + 75.0 * fract(aS.w * 0.618)) * (fract(aS.w * 0.37) < 0.4 ? 0.94 + 0.06 * rnd : 0.5 + 0.5 * rnd);
  vec4 a = viewMatrix * vec4(spark(sh, aS.xyz, reach, max(t - 0.1 - 0.12 * t, 0.0)), 1.0);
  vec4 b = viewMatrix * vec4(spark(sh, aS.xyz, reach, t), 1.0);
  vec2 d = b.xy / max(-b.z, 1.0) - a.xy / max(-a.z, 1.0);
  d /= max(length(d), 1e-6);
  vec4 q = mix(a, b, position.y);
  q.xy += vec2(-d.y, d.x) * position.x * max(0.8, -q.z * 0.0029);
  gl_Position = projectionMatrix * q;
  vX = position.x;
  float life = exp(-t * 0.75) * (1.0 - smoothstep(1.9, 2.8, t)) * pow(min(reach * (1.0 - exp(-2.3 * t)) / 85.0, 1.0), 2.0);   // (all in one place at first: their light grows as they part)
  float tw = mix(1.0, step(0.4, fract(rnd * 7.0 + uTime * 6.0)), smoothstep(1.0, 1.7, t) * 0.8);
  vec3 c = palCol(fract(aS.w * 0.41 + 0.1) * 3.0);
  vCol = mix(mix(c, vec3(1.0), 0.3), mix(c, uColA, 0.2), smoothstep(0.0, 0.5, t)) * life * tw * (0.14 + 0.86 * position.y * position.y) * 3.4 * uWorks * lightsOn(-sh.z);
}`;
const WORKS_FS = SAFE + /* glsl */ `
varying vec3 vCol;
varying float vX;
void main() { gl_FragColor = vec4(safe(vCol * (1.0 - vX * vX)), 1.0); }`;

// Searchlights: long cones of light sweeping from the roofs with the bars
const BEAM_VS = WORLD + /* glsl */ `
uniform float uBeams;
attribute vec4 aS;   // x from the road's middle, z phase, seed, unused
varying vec2 vB;
varying vec3 vCol;
void main() {
  float span = ${SPAN.toFixed(1)};
  float z = 64.0 - mod(aS.y * span - uRun, span);
  float a = sin(uTime * 0.4 + aS.z * 30.0) * 0.55, b = cos(uTime * 0.31 + aS.z * 17.0) * 0.4;
  vec3 dir = nrm(vec3(a - sign(aS.x) * 0.15, 1.0, b));
  vec3 foot = vec3(aS.x + pathAt(z).x, 30.0 + 60.0 * fract(aS.z * 7.0), z);
  vec3 p = foot + dir * position.y * 430.0;
  vec3 s = nrm(cross(dir, p - cameraPosition));
  p += s * position.x * (1.0 + position.y * 26.0);
  vB = position.xy;
  float d = length(foot - cameraPosition);
  vCol = mix(uColB, uColA, 0.35) * uBeams * 0.085 * smoothstep(-1010.0, -700.0, z) * (1.0 - smoothstep(-60.0, 10.0, z)) * lightsOn(-z) * veil(p) * (0.6 + 0.4 * uBeat);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const BEAM_FS = SAFE + /* glsl */ `
varying vec2 vB;
varying vec3 vCol;
void main() {
  float x = clamp(1.0 - abs(vB.x), 0.0, 1.0);
  gl_FragColor = vec4(safe(vCol * x * x * (1.0 - vB.y) * (1.0 - vB.y)), 1.0);
}`;

const DOT_FS = SAFE + /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(safe(vCol * exp(-r * 16.0)), 1.0);
}`;

const FLASH_FS = /* glsl */ `
uniform vec3 uColA;
uniform float uFlashK;
uniform vec2 uRes, uFlashAt;   // where on the screen it bursts from
void main() {
  vec2 d = (gl_FragCoord.xy / uRes * 2.0 - 1.0 - uFlashAt) * vec2(uRes.x / uRes.y * 0.62, 1.0);
  gl_FragColor = vec4(clamp(mix(uColA, vec3(1.0), 0.45) * uFlashK * (0.1 + 0.9 * exp(-dot(d, d) * 1.5)), 0.0, 8.0), 1.0);
}`;

// ---------------------------------------------------------------------------
let noise: THREE.Data3DTexture | null = null;
/** Tiling 3D noise, heaped like clouds: cells (Worley) in two sizes under smooth noise. Made once, at startup. */
function cloudNoise(n: number): THREE.Data3DTexture {
  if (noise) return noise;
  const data = new Uint8Array(n * n * n);
  const cells = function (c: number, seed: number): Float32Array {
    const r = new Float32Array(c * c * c * 3);
    for (let i = 0; i < r.length; i++) r[i] = hash(i * 1.17 + seed);
    return r;
  };
  const worley = function (pts: Float32Array, c: number, x: number, y: number, z: number): number {
    const px = x * c, py = y * c, pz = z * c;
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    let best = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const q = (((iz + k + c) % c) * c * c + ((iy + j + c) % c) * c + ((ix + i + c) % c)) * 3;
      const dx = ix + i + pts[q] - px, dy = iy + j + pts[q + 1] - py, dz = iz + k + pts[q + 2] - pz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return Math.max(0, 1 - Math.sqrt(best));
  };
  const A = cells(4, 3.1), B = cells(9, 77.7);
  const wave = function (x: number, y: number, z: number): number {
    const t = Math.PI * 2;
    return 0.5 + 0.17 * Math.sin(t * (x + 2 * y) + 1.1) + 0.17 * Math.sin(t * (2 * z - y) + 4.2) + 0.16 * Math.sin(t * (z + 2 * x + y) + 2.7);
  };
  let o = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, w = z / n;
    const s = 0.5 * worley(A, 4, u, v, w) + 0.28 * worley(B, 9, u, v, w) + 0.3 * wave(u, v, w);
    data[o++] = Math.max(0, Math.min(255, Math.round((s * 1.35 - 0.12) * 255)));
  }
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return noise = t;
}

type Uni = { [k: string]: THREE.IUniform };

/** The night race: one story per track, down one road. */
export class Flythrough extends Base {
  name = 'Flythrough';
  kind: Kind = 'peak';
  bloom = 0.85;
  /** A city of small lit windows: the page's colour split would tear each into three. */
  split = 0.15;
  camera = persp(74);
  /** It tells its own story, and draws its drop's whole bang itself. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance (transitions-interface.md) are the race's lights. LIGHTS OUT, leaving: they go out from
   * under the camera to the far end, gate by gate, the road's lines and the towers' windows with them; each logo and each
   * tower sinks into its reflection as its lights die, and the light gathers behind the far logo, until only that is left
   * over the open mirror, grown, in eclipse: a calm picture for the fade. IGNITION, coming in: from that picture they come
   * on again from under the camera to the far end, a stretch on each beat of the move (on a drop all within its beat, from
   * the kick).
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };

  // Uniforms every material here shares (plus the page's U)
  private u = {
    uPathT: { value: null as unknown as THREE.DataTexture },
    uN3: { value: null as unknown as THREE.Data3DTexture },
    uLight: { value: new THREE.Vector3(0, 5, -CORE_Z) },
    uTitan: { value: new THREE.Vector4(0, 0, -TITAN_D, 0) },
    uCloud: { value: new THREE.Vector4(CLOUD_LO, CLOUD_HI, 0, 0.3) },
    uWave: { value: new THREE.Vector2(0, 0) },
    uGateL: { value: [0, 1, 2, 3, 4, 5, 6].map(function () { return new THREE.Vector2(0, 0); }) },
    uRun: { value: 0 },
    uLow: { value: 1 },
    uGlow: { value: 1 },
    uCity: { value: 1 },
    uCore: { value: 1 },
    uDawn: { value: 0 },
    uFog: { value: 0.0022 },
    uOpen: { value: 0 },
    uGap: { value: 0 },
    uLights: { value: new THREE.Vector4(-LIT_REST, LIT_REST, 0, 0) },
    uLitW: { value: new THREE.Vector2(0.04, 0.04) },
  };
  private bgU = {
    uCamWorld: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uLightScr: { value: new THREE.Vector3() },
    uDest: { value: new THREE.Vector4(0.15, 1, 0, 0) },
    uSun: { value: new THREE.Vector3(-0.3, 0.3, 0) },
    uTitanS: { value: 1 },
    uAurora: { value: 0 },
    uDestLod: { value: 2 },
    uBank: { value: new THREE.Vector2() },
  };
  private roadU = { uCars: { value: RIV_COL.map(function (c) { return new THREE.Vector4(0, 0, 0, c); }) }, uRoad: { value: 1 }, uRoadEnd: { value: -1e5 }, uRamp: { value: 0 }, uLineZ: { value: -40 }, uLine: { value: 0 }, uStreakR: { value: 1 } };
  private floorU = { uRing: { value: new THREE.Vector4() }, uRoadLow: { value: 1 } };
  private shellU = { uTunnel: { value: 0 }, uShell: { value: 1 } };
  private streakU = { uLen: { value: 1 }, uCamXY: { value: new THREE.Vector2() }, uStreakGain: { value: 1 } };
  private dotU = { uSize: { value: 40 } };
  private dustU = { uDustAt: { value: new THREE.Vector3() }, uDustGain: { value: 1 } };
  private sparkU = { uBurstT: { value: 99 }, uBurstPos: { value: new THREE.Vector3() }, uBurstGain: { value: 1 }, uSparkY: { value: 0 }, uSparkV: { value: 100 } };
  private moteU = { uMotes: { value: 0 }, uMoteY: { value: 400 } };
  private worksU = { uShell: { value: [] as THREE.Vector4[] }, uWorks: { value: 0 } };
  private beamU = { uBeams: { value: 0 } };
  private shredU = { uSink: { value: 0 }, uShred: { value: 0 }, uGoing: { value: new THREE.Vector2(0, 0) } };
  private lastY = 0;         // the camera's height last frame, for the slope it climbs or dives at
  private rivU = { uRiv: { value: 0 }, uIdle: { value: 0 }, uAloft: { value: 0 } };
  private carU = { uRoll: { value: 0 }, uOver: { value: new THREE.Vector4(0, 36, 0, 0) }, uGantry: { value: -40 } };
  private titanU: Uni;
  private fireU: Uni;
  private lineU: Uni;
  private flashU = { uFlashK: { value: 0 }, uFlashAt: { value: new THREE.Vector2() } };

  private stock = new Stock('flythrough');
  /** The pictures of the facades (live/flythrough/). */
  load(): Promise<void> { return this.stock.load(); }
  /** Its hint over another scene (hints.ts). */
  hint = new FlythroughHint();

  private path = new Float32Array(PATH_N * 4);
  private fOff: THREE.InstancedBufferAttribute;
  private fInfo: THREE.InstancedBufferAttribute;
  private fRot: THREE.InstancedBufferAttribute;
  private rOff: THREE.InstancedBufferAttribute;
  private rInfo: THREE.InstancedBufferAttribute;
  private rRot: THREE.InstancedBufferAttribute;
  private flOff: THREE.InstancedBufferAttribute;
  private flInfo: THREE.InstancedBufferAttribute;
  private flRot: THREE.InstancedBufferAttribute;
  private roofT: THREE.InstancedBufferAttribute;
  private roofU: THREE.InstancedBufferAttribute;
  private rivPos: THREE.BufferAttribute;
  private carAt: THREE.InstancedBufferAttribute;
  private carTurn: THREE.InstancedBufferAttribute;
  private aloftYaw = new Float64Array(RIVALS).fill(NaN);   // how far round from the road's way each car would fly
  private gates: THREE.Mesh[] = [];
  private gateU: Uni[] = [];
  private floor: THREE.Mesh;
  private sparks: THREE.Points;
  private clouds: THREE.Mesh;
  private mirrors: THREE.Mesh[] = [];   // what is drawn again under the ground, while the camera is low
  private shells: THREE.Mesh[] = [];
  private titan: THREE.Mesh[] = [];
  private lineM: THREE.Mesh[] = [];
  private roofs: THREE.Mesh;
  private motes: THREE.Points;
  private works: THREE.Mesh;
  private beams: THREE.Mesh;
  private flash: THREE.Mesh;

  // ---- The travel, in gates: on the road the music's clock (base + rate * the phrase's beat) ----
  private dist = 0;
  private mode: 'locked' | 'free' | 'glide' = 'locked';
  private rate = 1;          // locked: gates a beat, 1 or a half
  private base = 0;
  private free = 0;          // free: gates a beat now
  private prevLive = 0;      // the phrase's beat last frame (to see the clock step)
  // A glide segment: dist = d0 + v * (live - l0) until live reaches the beat L, where dist is the logo's gate G
  private seg = { d0: 0, l0: 0, v: 1, L: 0, G: 0 };
  private started = false;
  private lastGate = 0;
  private lastLand = 0;
  private bankX = -1.45;     // where the bank of cloud on the horizon is
  private bankK = 1;         // how much of it is there
  private long = Infinity;   // how long the chapter is, as what comes in it takes it
  private tunnels0 = 0;      // the travel the tunnels are counted from
  private dug = 1;           // how much of them is there, in their places
  private shell = 1;         // and how much of that is to be seen
  private passBeats = 99;    // beats since the camera last went under a logo
  private landBeats = 99;    // beats since the last landing on a roof
  private lastVis = 0;
  private shoveA = 0;        // the depth of the kick's shove (gates), at most the travel's rate
  private prevDist = 0;      // the travel last frame
  private shoveBeat = NaN;   // the beat it was last set on
  private speed = 0;         // world units per second, smoothed
  private run = 0;           // world units travelled
  private lastW = 0;
  private burst = { run: 0, x: 0, y: 0, z: 0, t: 99, gain: 1 };

  // ---- The story: the picture shown is on its way from the one it had (`was`) to the chapter's own ----
  look: Look = Object.assign({}, LOOK);
  private was: Look = Object.assign({}, LOOK);
  private gone = 99;         // beats since the last change
  private over = 1;          // beats the change takes
  private chapter: Chapter | null = null;
  private lastIn = 0;
  private lastP = 0;
  private lastT = 0;         // the scene's and the page's clock last frame: a visit that did not begin with enter()
  private lastAt = 0;
  private shots = 0;         // fireworks sent up so far
  private swing = 0;         // the music's beat in its phrase of 16, for the camera's roll: a loop or a step of the clock is made up over some beats
  private flow = 0;          // beats played, for motion that runs free: it never goes back when the music does
  private wild = 0;          // the second time round (eased)
  private ramp = { k: 0, up: false, age: 0, d: 0, end: 0, top: 0 };   // the road's lifted end: how far up, rising, since when, from where, to where, and the height it aims for
  private titanAt = { z: 0, w: 0, k: 0, cut: false, gone: false };   // the great gate: how far off, its width, how much of it stands; the drop was cut short; we are through
  private barrel = 0;        // how far round the camera is in a roll (0..1)
  private lineAt = 0;        // where the start line is, on the run
  private lineK = 1;         // how much of it is there: it fades in when it is set down anew
  private lamps = 0;         // how many of its lamps are lit, and how many are to be
  private lampsTo = 0;
  private through = 99;      // beats since we went through the great gate
  private hit = 99;          // beats since the drop
  // The ignition's direction: shaped on the music's beats while arrive advances; once it falls (a called-off or
  // interrupted entrance) a plain function of arrive through where it turned (a1, p1), its flare dying away. Kept only
  // inside an own entrance, and reset whenever arrive is 0 or 1 or no entrance plays (never touched at rest).
  private ign = { prev: 0, plain: false, a1: 0, p1: 0, z1: 0, amin: 1, lastP: 0, lastZ: 0 };

  private slotK = new Float64Array(64);
  private slotCol = new Float32Array(64);
  // The camera's place for a phrase, eased toward its target
  private cam = { x: 0, h: 0, fov: 0, pitch: 0, sway: 0 };
  private tmp = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor() {
    super();
    this.camera.far = CAM_FAR;
    this.camera.near = 0.2;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();
    const tex = new THREE.DataTexture(this.path, PATH_N, 1, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.u.uPathT.value = tex;
    this.u.uN3.value = cloudNoise(48);
    for (let i = 0; i < BURSTS; i++) this.worksU.uShell.value.push(new THREE.Vector4(0, 0, 0, -1));
    const shared = (...extra: Uni[]): Uni => Object.assign({}, U, this.u, ...extra);
    const add = <T extends THREE.Object3D>(m: T, order: number): T => {
      m.frustumCulled = false;
      m.renderOrder = order;
      this.scene.add(m);
      return m;
    };
    /** A thing and its image under the ground (mirrored in the shader, so the image's faces turn inside out). */
    const twice = (g: THREE.BufferGeometry, vs: string, fs: string, uni: Uni, order: number, under: number, how: THREE.ShaderMaterialParameters): THREE.Mesh[] => {
      return [0, 1].map((mirror) => {
        const both = how.side === THREE.DoubleSide;
        const m = add(new THREE.Mesh(g, new THREE.ShaderMaterial(Object.assign({}, how, {
          uniforms: shared(uni, { uMirror: { value: mirror } }), vertexShader: vs, fragmentShader: fs,
          side: both ? THREE.DoubleSide : mirror ? THREE.BackSide : THREE.FrontSide,
        }))), mirror ? under : order);
        if (mirror) this.mirrors.push(m);
        return m;
      });
    };
    const glow: THREE.ShaderMaterialParameters = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const inst = (n: number, size: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };

    // Far layer, and the clouds
    const full = new THREE.PlaneGeometry(2, 2);
    add(new THREE.Mesh(full, new THREE.ShaderMaterial({
      uniforms: shared(this.bgU), vertexShader: BG_VS, fragmentShader: BG_FS, depthTest: false, depthWrite: false,
    })), -100);
    this.clouds = add(new THREE.Mesh(full, new THREE.ShaderMaterial({
      uniforms: shared(this.bgU, this.shredU), vertexShader: BG_VS, fragmentShader: CLOUD_FS, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    })), 1);

    // Neon logos (and the light behind the solid ones)
    const plane = new THREE.PlaneGeometry(11.0, 3.0);
    const fg = new THREE.InstancedBufferGeometry();
    fg.index = plane.index;
    fg.setAttribute('position', plane.getAttribute('position'));
    fg.setAttribute('aOff', this.fOff = inst(NL + NG, 3));
    fg.setAttribute('aInfo', this.fInfo = inst(NL + NG, 4));
    fg.setAttribute('aRot', this.fRot = inst(NL + NG, 4));
    fg.instanceCount = NL + NG;
    twice(fg, FRAME_VS, FRAME_FS, {}, 5, -4, Object.assign({ side: THREE.DoubleSide }, glow));

    // Gates of light: six quads each, one per straight piece (x along it, y across, z its index)
    const rpos: number[] = [];
    const ridx: number[] = [];
    for (let i = 0; i < 6; i++) {
      rpos.push(0, -1, i, 1, -1, i, 1, 1, i, 0, 1, i);
      ridx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const rg = new THREE.InstancedBufferGeometry();
    rg.setIndex(ridx);
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rpos, 3));
    rg.setAttribute('aOff', this.rOff = inst(NP, 3));
    rg.setAttribute('aInfo', this.rInfo = inst(NP, 4));
    rg.setAttribute('aRot', this.rRot = inst(NP, 4));
    rg.instanceCount = NP;
    twice(rg, RIB_VS, RIB_FS, {}, 4, -4, Object.assign({ side: THREE.DoubleSide }, glow));
    const flq = new THREE.PlaneGeometry(1, 1);
    const flg = new THREE.InstancedBufferGeometry();
    flg.index = flq.index;
    flg.setAttribute('position', flq.getAttribute('position'));
    flg.setAttribute('aOff', this.flOff = inst(NF, 3));
    flg.setAttribute('aInfo', this.flInfo = inst(NF, 4));
    flg.setAttribute('aRot', this.flRot = inst(NF, 4));
    flg.instanceCount = NF;
    twice(flg, FLAME_VS, FLAME_FS, {}, 3, -4, Object.assign({ side: THREE.DoubleSide }, glow));

    // Solid logos: the small ones, and the great gate
    const gg = logoGeometry({ depth: 1.0, bevel: 0.025 });
    // Zero-area triangles leave zero normals, and normalize(0) is NaN on the GPU: give them a real one
    const nrm = gg.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < nrm.count; i++) {
      if (Math.abs(nrm.getX(i)) + Math.abs(nrm.getY(i)) + Math.abs(nrm.getZ(i)) < 1e-4) nrm.setXYZ(i, 0, 0, 1);
    }
    const solid = function (): Uni {
      return { uOff: { value: new THREE.Vector3() }, uRotG: { value: new THREE.Vector3() }, uSizeG: { value: new THREE.Vector2(3, 3) },
        uCharge: { value: 0 }, uFlashG: { value: 0 }, uSeedG: { value: 0 }, uOn: { value: 1 }, uSink: { value: 0 }, uFace: { value: 1 } };
    };
    for (let i = 0; i < NG; i++) {
      const gu = solid();
      this.gateU.push(gu);
      twice(gg, GATE_VS, GATE_FS, gu, 2, -5, {}).forEach((m) => this.gates.push(m));
    }
    this.titanU = solid();
    this.titan = twice(gg, GATE_VS, GATE_FS, this.titanU, 2, -5, {});
    const tq = new THREE.PlaneGeometry(12.5, 5.6);
    tq.translate(0, 1.4, 0);
    this.fireU = { uOff: { value: new THREE.Vector3() }, uSizeG: this.titanU.uSizeG, uOn: this.titanU.uOn, uSink: this.titanU.uSink, uBurnT: { value: 0 } };
    this.titan = this.titan.concat(twice(tq, FLAT_VS, TFIRE_FS, this.fireU, 3, -4, Object.assign({ side: THREE.DoubleSide }, glow)));

    // The start line's gantry
    const lq = new THREE.PlaneGeometry(40, 16);
    lq.translate(0, 8, 0);
    this.lineU = { uOff: { value: new THREE.Vector3() }, uSizeG: { value: new THREE.Vector2(1, 1) }, uSink: { value: 0 }, uOn: { value: 0 }, uLamps: { value: 0 } };
    this.lineM = twice(lq, FLAT_VS, LINE_FS, this.lineU, 3, -4, {
      side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });

    // The city: 17 rows of blocks, 9 columns each side, some blocks with a second, slimmer tower on top. None
    // reaches the clouds: they are drawn over the city or behind it, whole, as the camera passes their underside
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const boxes = function (a: THREE.InstancedBufferAttribute, b: THREE.InstancedBufferAttribute, n: number): THREE.InstancedBufferGeometry {
      const g = new THREE.InstancedBufferGeometry();
      g.index = box.index;
      g.setAttribute('position', box.getAttribute('position'));
      g.setAttribute('normal', box.getAttribute('normal'));
      g.setAttribute('aT', a);
      g.setAttribute('aU', b);
      g.instanceCount = n;
      return g;
    };
    const facades: Uni = {};
    FACADES.forEach((f, i) => {
      facades['uRooms' + i] = { value: this.stock.picture(f[0] + '-light.webp', { repeat: true, colour: true }) };
      facades['uWall' + i] = { value: this.stock.picture(f[0] + '-wall.webp', { repeat: true }) };
    });
    const ta: number[] = [], tb: number[] = [];
    const rows = SPAN / BLOCK;
    for (let r = 0; r < rows; r++) for (let c = 0; c < 18; c++) {
      const h = function (k: number): number { return hash(r * 13.7 + c * 5.31 + k * 1.71); };
      const col = c >> 1, side = c % 2 ? 1 : -1;
      const x = side * (58 + BLOCK * col + (h(1) - 0.5) * 8 + (col === 0 ? 4 : 0));
      const wd = 24 + h(2) * 20, dp = 24 + h(3) * 22;
      const near = col === 0 ? 0.62 : 1;      // lower beside the road, so the sky stays open over it
      const ht = (26 + Math.pow(h(4), 2.2) * 160) * near;
      const z = (r + 0.5 + (h(5) - 0.5) * 0.12) / rows;
      const kind = h(6) < 0.13 ? 1 : h(6) < 0.3 ? 2 : h(6) < 0.45 ? 3 : 0;
      const seed = h(7);
      ta.push(x, z, wd, dp); tb.push(ht, seed, kind, 0);
      if (h(8) < 0.42) { ta.push(x, z, wd * 0.6, dp * 0.6); tb.push(Math.min(ht * (0.25 + 0.35 * h(9)), CLOUD_LO - 9 - ht), seed * 0.7 + 0.1, h(9) < 0.6 ? 2 : 0, ht); }
    }
    for (let i = 0; i < 3; i++) { for (const x of [-190, 190]) { ta.push(x, [3, 8, 14][i] / rows, 380, 13); tb.push(4.5, 0.2 + 0.3 * i, 4, 31 + 6 * i); } }   // bridges across, over the gates, in two halves
    twice(boxes(new THREE.InstancedBufferAttribute(new Float32Array(ta), 4), new THREE.InstancedBufferAttribute(new Float32Array(tb), 4), ta.length / 4),
      TOWER_VS, TOWER_FS, facades, 0, -5, {});
    this.roofT = inst(ROOFS, 4);
    this.roofU = inst(ROOFS, 4);
    this.roofs = add(new THREE.Mesh(boxes(this.roofT, this.roofU, ROOFS), new THREE.ShaderMaterial({
      uniforms: shared(facades, { uMirror: { value: 0 }, uOpen: { value: 0 } }), vertexShader: TOWER_VS, fragmentShader: TOWER_FS,
    })), 0);

    // The road: a slab of 242 rows (its left side, its top, its right side), and the tunnels over it
    const rows2 = 242;
    const strip = function (cols: number[][], pairs: number[][]): THREE.BufferGeometry {
      const pos: number[] = [], idx: number[] = [];
      for (let r = 0; r < rows2; r++) for (const c of cols) pos.push(c[0], c[1], 36 - r * PATH_DZ);
      for (let r = 0; r + 1 < rows2; r++) for (const p of pairs) {
        const a = r * cols.length + p[0], b = r * cols.length + p[1], c = a + cols.length, d = b + cols.length;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      return g;
    };
    add(new THREE.Mesh(strip([[-1, -1], [-1, 0], [-1, 0], [1, 0], [1, 0], [1, -1]], [[0, 1], [2, 3], [4, 5]]), new THREE.ShaderMaterial({
      uniforms: shared(this.roadU), vertexShader: ROAD_VS, fragmentShader: ROAD_FS, transparent: true, side: THREE.DoubleSide,
    })), -2);
    const X = PX + 1.2, Y = PY + 1.2;
    this.shells = twice(strip([[-X, 0], [-X, Y - PC], [-X + PC, Y], [X - PC, Y], [X, Y - PC], [X, 0]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]),
      SHELL_VS, SHELL_FS, this.shellU, 0, -5, { side: THREE.DoubleSide });

    // The ground
    const gr = new THREE.PlaneGeometry(2800, 1600);
    gr.rotateX(-Math.PI / 2);
    this.floor = add(new THREE.Mesh(gr, new THREE.ShaderMaterial({
      uniforms: shared(this.floorU), vertexShader: GROUND_VS, fragmentShader: FLOOR_FS, transparent: true, depthWrite: false,
    })), -3);

    // The rivals: a ribbon of RIV_N rows each, then a quad for the craft
    const vn = RIVALS * (RIV_N * 2 + 4);
    const rr: number[] = [], ri: number[] = [];
    for (let i = 0; i < RIVALS; i++) {
      const at = i * (RIV_N * 2 + 4), colr = RIV_COL[i], sd = i + 0.5;
      for (let k = 0; k < RIV_N; k++) {
        rr.push(k / (RIV_N - 1), 0, colr, sd, k / (RIV_N - 1), 1, colr, sd);
        if (k + 1 < RIV_N) ri.push(at + k * 2, at + k * 2 + 1, at + k * 2 + 2, at + k * 2 + 1, at + k * 2 + 3, at + k * 2 + 2);
      }
      const q = at + RIV_N * 2;
      rr.push(-1, -1, colr, 0.25, -1, -1, colr, 0.75, -1, 1, colr, 0.75, -1, 1, colr, 0.25);
      ri.push(q, q + 1, q + 2, q, q + 2, q + 3);
    }
    const vg = new THREE.BufferGeometry();
    this.rivPos = new THREE.BufferAttribute(new Float32Array(vn * 3), 3);
    this.rivPos.setUsage(THREE.DynamicDrawUsage);
    vg.setAttribute('position', this.rivPos);
    vg.setAttribute('aR', new THREE.Float32BufferAttribute(rr, 4));
    vg.setIndex(ri);
    twice(vg, RIVAL_VS, RIVAL_FS, this.rivU, 6, -4, Object.assign({ side: THREE.DoubleSide }, glow));
    const cg = new THREE.InstancedBufferGeometry(), hint = this.hint;
    this.stock.model('car.bin.gz', function (p) {
      p.into(cg, 'car');
      cg.setAttribute('aKind', new THREE.BufferAttribute(p.numbers('car.m') as Uint8Array, 4));
      hint.drives(cg);
    });
    cg.setAttribute('aAt', this.carAt = inst(RIVALS, 4));
    cg.setAttribute('aTurn', this.carTurn = inst(RIVALS, 4));
    for (let i = 0; i < RIVALS; i++) this.carAt.setW(i, RIV_COL[i]);
    cg.instanceCount = RIVALS;
    twice(cg, CAR_VS, CAR_FS, Object.assign({}, this.rivU, this.carU), 0, -5, { transparent: true });

    // Speed lines
    const sg = new THREE.InstancedBufferGeometry();
    sg.setIndex([0, 1, 2, 0, 2, 3]);
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    const sa = new Float32Array(STREAKS * 4);
    for (let i = 0; i < STREAKS; i++) {
      sa[i * 4] = Math.random() * Math.PI * 2;
      sa[i * 4 + 1] = 3 + Math.pow(Math.random(), 0.7) * 38;
      sa[i * 4 + 2] = Math.random();
      sa[i * 4 + 3] = Math.random();
    }
    sg.setAttribute('aS', new THREE.InstancedBufferAttribute(sa, 4));
    sg.instanceCount = STREAKS;
    add(new THREE.Mesh(sg, new THREE.ShaderMaterial(Object.assign({
      uniforms: shared(this.streakU), vertexShader: STREAK_VS, fragmentShader: STREAK_FS, side: THREE.DoubleSide,
    }, glow))), 7);

    // Dust, sparks, small lanterns, fireworks
    const cloud = (n: number, vs: string, fs: string, uni: Uni, order: number, fill?: (a: Float32Array, i: number) => void): THREE.Points => {
      const g = new THREE.BufferGeometry();
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        if (fill) fill(a, i); else for (let k = 0; k < 4; k++) a[i * 4 + k] = Math.random();
      }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('aS', new THREE.BufferAttribute(a, 4));
      return add(new THREE.Points(g, new THREE.ShaderMaterial(Object.assign({ uniforms: shared(this.dotU, uni), vertexShader: vs, fragmentShader: fs }, glow))), order);
    };
    cloud(DUST, DUST_VS, DOT_FS, this.dustU, 8);
    this.sparks = cloud(SPARKS, SPARK_VS, DOT_FS, this.sparkU, 9);
    this.motes = cloud(MOTES, MOTE_VS, MOTE_FS, this.moteU, 2);
    const quad = function (at: number[], fill: (a: Float32Array, i: number) => void, n: number): THREE.InstancedBufferGeometry {
      const g = new THREE.InstancedBufferGeometry();
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) fill(a, i);
      g.setAttribute('aS', new THREE.InstancedBufferAttribute(a, 4));
      g.instanceCount = n;
      return g;
    };
    this.works = add(new THREE.Mesh(quad([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], function (a, i) {
      const z = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      a[i * 4] = r * Math.cos(t); a[i * 4 + 1] = z; a[i * 4 + 2] = r * Math.sin(t); a[i * 4 + 3] = Math.floor(i / BURST_N);
    }, BURSTS * BURST_N), new THREE.ShaderMaterial(Object.assign({
      uniforms: shared(this.worksU), vertexShader: WORKS_VS, fragmentShader: WORKS_FS, side: THREE.DoubleSide,
    }, glow))), -90);
    // Searchlights
    const bg = new THREE.InstancedBufferGeometry();
    bg.setIndex([0, 1, 2, 0, 2, 3]);
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    const ba = new Float32Array(BEAMS * 4);
    for (let i = 0; i < BEAMS; i++) {
      ba[i * 4] = (i % 2 ? 1 : -1) * (150 + 260 * hash(i * 2.9 + 0.4));
      ba[i * 4 + 1] = (i + 0.5 * hash(i * 1.3)) / BEAMS;
      ba[i * 4 + 2] = hash(i * 7.7 + 3.0);
    }
    bg.setAttribute('aS', new THREE.InstancedBufferAttribute(ba, 4));
    bg.instanceCount = BEAMS;
    this.beams = add(new THREE.Mesh(bg, new THREE.ShaderMaterial(Object.assign({
      uniforms: shared(this.beamU), vertexShader: BEAM_VS, fragmentShader: BEAM_FS, side: THREE.DoubleSide,
    }, glow))), 1);

    // The drop's flash
    this.flash = add(new THREE.Mesh(full, new THREE.ShaderMaterial(Object.assign({
      uniforms: Object.assign({}, U, this.flashU), vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FLASH_FS,
      depthTest: false,
    }, glow))), 60);
  }

  enter(): void {
    this.started = false;
    this.chapter = null;
    this.shoveBeat = NaN;
    Object.assign(this.burst, { run: 0, x: 0, y: 0, z: 0, t: 99, gain: 1 });
    this.passBeats = this.landBeats = this.through = this.hit = 99;
    this.speed = 0;
    this.run = 0;
    this.flow = 0;
    this.shots = 0;
    this.worksU.uShell.value.forEach(function (x) { x.set(0, 0, 0, -1); });
    this.gone = 99;
    this.ramp.k = 0;
    this.ramp.up = false;
    this.lineK = 1;
    this.barrel = 0;
    Object.assign(this.titanAt, { z: 1e4, w: 0, k: 0, cut: false, gone: false });
    this.slotK.fill(-1e9);
    this.aloftYaw.fill(NaN);
    this.resetIgn();   // nothing an earlier entrance left (one cut short as the show left the screen) reaches this one
  }

  /** The ignition's direction state, as at rest. */
  private resetIgn(): void {
    const ig = this.ign;
    ig.prev = 0; ig.plain = false; ig.amin = 1; ig.lastP = 0; ig.lastZ = 0;
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.dotU.uSize.value = 46 * Math.max(1, h) / 1080;
  }

  /**
   * Rejoin the clock from travel d at the phrase's beat l: on the clock already, lock; else glide to the next
   * logo's gate and land it exactly on a beat, at a speed (gates a beat) of at most GLIDE_MAX, as near `rate` as the
   * beats allow, a downbeat of the phrase preferred (it hands over to the lock).
   */
  private plan(d: number, l: number): void {
    const off = mod(this.rate * l - d, GATE);
    if (off < 1e-6 || off > GATE - 1e-6) { this.mode = 'locked'; this.base = d - this.rate * l; return; }
    this.mode = 'glide';
    this.segment(d, l, this.rate, this.rate === 1);
  }

  /**
   * The next segment from travel d at the phrase's beat l: reach the next logo's gate exactly on a beat, at a speed
   * (gates a beat) of at most GLIDE_MAX and as near `speed` as the beats allow; `downbeat` prefers landing on
   * a downbeat of the phrase.
   */
  private segment(d: number, l: number, speed: number, downbeat: boolean): void {
    const G = GATE * Math.floor(d / GATE + 1e-9) + GATE;
    const D = G - d;
    let bestL = Math.floor(l) + 1, best = Infinity;
    for (let L = Math.floor(l) + 1; L <= Math.floor(l) + 6 * GATE; L++) {
      const v = D / (L - l);
      if (v > GLIDE_MAX) continue;
      // a downbeat is preferred only at a sensible speed (else a gate just ahead would wait two beats for one)
      const score = Math.abs(Math.log(v / speed)) - (downbeat && mod(L, GATE) === 0 && v >= 0.4 ? 0.9 : 0);
      if (score < best) { best = score; bestL = L; }
    }
    this.seg.d0 = d; this.seg.l0 = l; this.seg.L = bestL; this.seg.G = G;
    this.seg.v = D / (bestL - l);
  }

  /** The camera's place for a phrase (across the road, up, field of view, pitch, sway), eased by k (1 = at once). */
  private camLook(vt: number, k: number): void {
    const c = this.cam;
    c.x += ((vt === 1 ? -6.5 : vt === 3 ? 7.5 : 0) - c.x) * k;
    c.h += ((vt === 1 ? -2.4 : vt === 2 ? 4.5 : vt === 3 ? -1.2 : 0.4) - c.h) * k;
    c.fov += ((vt === 1 ? 6 : vt === 3 ? -5 : 0) - c.fov) * k;
    c.pitch += ((vt === 2 ? -0.07 : 0.015) - c.pitch) * k;
    c.sway += ((vt === 1 ? 0.07 : vt === 2 ? 0.05 : 0.025) - c.sway) * k;
  }

  /** The road's height at travel d: the ground, or from roof to roof. */
  private roofed(d: number): number {
    const L = this.look;
    return L.alt + (L.leap > 0.001 ? L.leap * leapY(d, this.wild) : 0);
  }
  /** The same, and at a breakdown its end lifted like a ramp. */
  private roadY(d: number): number {
    const r = this.ramp;
    let y = this.roofed(d);
    if (r.k > 0.001 && d > r.d) y += r.k * (r.top - y) * smooth(0, INTO.breakdown, d - r.d);
    return Math.max(y, 0);
  }

  /** How much of a tunnel stands d of travel after the groove's first beat: one of two bars in every 8, a longer one in every 16. */
  private tunnelAt(d: number): number {
    const x = mod(d, 64);
    const a = smooth(14.35, 14.5, x) * (1 - smooth(22.3, 22.45, x));
    return Math.max(a, smooth(42.35, 42.5, x) * (1 - smooth(58.3, 58.45, x)));
  }

  update(f: Frame): void {
    const a = f.audio;
    if (!a) return; // no audio frame yet: keep the last picture rather than throw
    const st: Readonly<Story> = f.story || STORY_AT_REST;
    const dt = clamp(f.dt || 0, 0, 0.25);
    const bpm = isFinite(a.bpm) && a.bpm > 0 ? a.bpm : 0;
    const inten = clamp(isFinite(a.intensity) ? a.intensity : 0.5, 0, 1.2);
    const kin = Math.min(1, inten);
    const fb = clamp(a.beatPhase || 0, 0, 1);
    const pulse = (a.beat || 0) * kin;
    const kick = (a.kick || 0) * kin;
    const v = f.variant || 0;
    const live = (isFinite(a.beatIndex) ? a.beatIndex : 0) + fb;   // the music's running beat
    const at = isFinite(a.time) ? a.time : 0; // the page's clock: the slow sway is the same whenever the visit began
    // The clock's step this frame: the page passes a long frame on whole (up to 0.5 s), so a stall is not a clock step
    const step = clamp(f.dt || 0, 0, 0.5) * bpm / 60;

    // ---- Its own exit and entrance: the race's lights ----
    // Pure functions of exit and arrive (a change that runs backwards undoes them; nothing here is stepped or
    // kept), exactly the usual picture at exit 0 and arrive 1, and nothing at all while no own move plays.
    const Lt = this.u.uLights.value, Lw = this.u.uLitW.value;
    Lt.set(-LIT_REST, LIT_REST, 0, 0);
    Lw.set(0.04, 0.04);
    let gather = 0;   // the race's light gathered behind the far logo (0 while it simply plays)
    if (f.own) {
      const ex = clamp(isFinite(f.exit) ? f.exit : 0, 0, 1);
      const ar = clamp(isFinite(f.arrive) ? f.arrive : 1, 0, 1);
      const B = isFinite(f.moveBeats) && f.moveBeats > 0 ? f.moveBeats : 1;
      if (ex > 0) {
        // Lights out: the front runs from under the camera out past everything (slowly at first), the light
        // gathering behind the far logo
        Lw.x = litEdge(B, 0.14);
        Lt.x = litFront(Math.pow(ex, 1.3), Lw.x);
        gather = ex * ex * (3 - 2 * ex);
      }
      if (ar < 1) {
        // Ignition: a stretch on each beat of the MUSIC (the front leaps on the beat and settles), wherever the move
        // began (after a leaving show's own exit it begins off the beat): the steps are the live beat's, normalised
        // over the move from where arrive began (s0) to where it ends (s1). A pure function of arrive, moveBeats and the
        // live beat: arrive 0 is none of it, arrive 1 all, and a called-off entrance runs back exactly.
        const ig = this.ign;
        if (ar <= 0) ig.plain = false;
        else if (!ig.plain && ar < ig.prev) { ig.plain = true; ig.a1 = ig.prev; ig.p1 = ig.lastP; ig.z1 = ig.lastZ; ig.amin = ig.prev; }
        let P: number;
        if (!ig.plain) {
          const s0 = live - ar * B, den = Math.max(litStep(s0 + B) - litStep(s0), 1e-6);
          P = clamp((litStep(live) - litStep(s0)) / den, 0, 1);
          // each stretch flares as it catches, on the beat: a bump round each whole beat of the music, as strong as the
          // move stands at that beat (none at its start or its end, either side); the strength changes only at
          // half-beats, where the bump is nothing
          const k = Math.round(live), d = live - k;
          const Pk = clamp((litStep(k) - litStep(s0)) / den, 0, 1);
          Lt.z = 0.8 * Math.exp(-(d * d) / 0.0225) * Math.min(1, 8 * Math.min(P, Pk)) * Math.min(1, 8 * Math.min(1 - P, 1 - Pk));
        } else {
          // the retreat (and a resumed advance after it): plain, monotonic in arrive, through where it turned; the flare
          // it had then only dies away
          P = ar <= ig.a1 ? ig.p1 * ar / ig.a1 : ig.p1 + (1 - ig.p1) * (ar - ig.a1) / Math.max(1 - ig.a1, 1e-6);
          ig.amin = Math.min(ig.amin, ar);
          // (never rising again: not on a second reversal either)
          Lt.z = Math.min(ig.lastZ, ig.z1 * (ig.amin / Math.max(ig.a1, 1e-6)) * Math.min(1, (1 - ar) / Math.max(1 - ig.a1, 1e-6)));
        }
        ig.prev = ar; ig.lastP = P; ig.lastZ = Lt.z;
        Lw.y = litEdge(B, 0.6);
        Lt.y = litFront(P + 0.6 * P * (1 - P), Lw.y);   // (a little faster near: a stretch you see on the first beat)
        gather = Math.max(gather, (1 - P) * (1 - P));
      }
      Lt.w = gather;
    }
    if (!f.own || !(f.arrive < 1)) this.resetIgn();

    // ---- The story: the chapter's picture, and what is left of the way there from the last one ----
    // (the show was off the screen, or its clock begins anew: whatever an earlier visit left, it starts like a fresh one)
    if (this.started && (num(f.t, 0) < this.lastT - 0.5 || Math.abs(at - this.lastAt) > (f.dt || 0) + 1)) this.enter();
    this.lastT = num(f.t, 0);
    this.lastAt = at;
    this.flow += step;
    const first = !this.started;
    if (first) this.swing = live;
    else this.swing += step + (mod(live - this.swing - step + 8, 16) - 8) * (1 - Math.exp(-step / 1.5));
    const ch = st.chapter;
    const inside = Math.max(0, num(st.beatsIn, 0));
    const S = this.look;
    const lineTo = 22 + 30 * (1 - smooth(0, 1, num(st.p, 0)));    // we roll up to it all through the intro
    // a jump inside the chapter (a loop, a cue) is a change too
    const cued = Math.abs(inside - this.lastIn - step) > 0.2, leapt = cued || Math.abs(num(st.p, 0) - this.lastP) > 0.08 + step * 0.6;
    const changed = ch !== this.chapter;
    // Whether a dive or a bank comes hangs on how long the chapter is, as far as anybody knows. That is settled as it begins:
    // a length found or lost in the middle of one (the decks come on, or fall silent) waits until it is over
    if (first || changed || cued || !underWay(ch, inside)) this.long = inside + num(st.beatsLeft, Infinity);
    const told: Readonly<Story> = Object.assign({}, st, { beatsLeft: this.long - inside }), T = stateOf(told);
    if (first) {
      Object.assign(S, T);
      this.gone = 99; this.over = 1;
      this.wild = st.drops >= 2 || (st.drops >= 1 && (ch === 'breakdown' || ch === 'build')) ? 1 : 0;
      this.lineAt = lineTo;
    } else if (changed || leapt) {
      Object.assign(this.was, S);
      this.gone = 0;
      this.over = changed ? INTO[ch] : 4;
      // (a short breakdown: up over the clouds by its middle)
      if (changed && ch === 'breakdown') this.over = clamp(0.5 * (inside + num(st.beatsLeft, Infinity)), 4, this.over);
      if (changed && this.chapter === 'intro') this.lineAt += this.run;   // the line stays where it is on the road
    } else {
      this.gone += step;
    }
    if (!first) {
      const way = this.over > 0 ? smooth(0, this.over, this.gone) : 1;
      for (const k of KEYS) S[k] = way < 1 ? mix(this.was[k], T[k], way) : T[k];   // always between the two, whatever T does meanwhile
    }
    const wildTo = st.drops >= 2 || (st.drops >= 1 && (ch === 'breakdown' || ch === 'build')) ? 1 : 0;
    if (S.leap < 0.01) this.wild = wildTo;           // (the roofs keep their places while we ride them)
    const from = this.chapter;
    this.chapter = ch;
    this.lastIn = inside;
    this.lastP = num(st.p, 0);

    // ---- Travel: gate k passes on beat k of the phrase, the logos on its beats 0 and 8 ----
    // LOCKED (on the road): the travel IS the music's clock, the phrase's running beat (or half of it, in the outro) plus a
    // constant, so a gate passes on every kick at any intensity (the intensity only sets the depth of the shove after it).
    // FREE (the start line, a breakdown): no gate to pass; it coasts to the chapter's own slow speed.
    // GLIDE (leaving that, or the clock stepped: a hidden page, a re-lock): it rejoins the clock in segments, each landing
    // the next logo exactly on a beat at between 0.4 and 2.5 times the normal speed (slower only right before one); a
    // segment that lands on a downbeat of the phrase hands over to the lock. So no logo is passed off the beat and nothing
    // warps. The DROP snaps forward (under one logo's distance) under its flash.
    if (first) {
      this.started = true;
      this.rate = ch === 'outro' ? 0.5 : 1;
      this.mode = ch === 'intro' || ch === 'breakdown' ? 'free' : 'locked';
      this.free = ch === 'breakdown' ? 0.22 : 0;
      this.dist = ch === 'intro' ? 0 : live * this.rate;
      this.base = 0;
      this.prevLive = live;
      this.lastGate = Math.floor(this.dist / GATE);
      this.lastLand = Math.floor(this.dist / 4);
      this.lastVis = this.dist;
      this.prevDist = this.dist;
      this.lastW = warp(this.dist);
      this.camLook(mod(v, 4), 1); // the variant's look at once: a visit is the same whenever it began
    }
    // the clock stepped (its own phase correction moves it by at most about 0.01 beat a frame)
    const jumped = Math.abs(live - this.prevLive - step) > 0.05;
    const beatOver = Math.floor(live) !== Math.floor(this.prevLive);
    this.prevLive = live;
    const coast = ch === 'intro' ? 0 : ch === 'breakdown' ? 0.22 + 1.1 * S.sink : -1;   // free at this many gates a beat (faster through the clouds); -1: on the clock
    const rateTo = ch === 'outro' ? 0.5 : 1;
    if (coast >= 0) {
      if (this.mode !== 'free') this.free = this.mode === 'glide' ? Math.min(this.seg.v, 1.2) : this.rate;
      this.mode = 'free';
      this.free += (coast - this.free) * (1 - Math.exp(-step / (ch === 'breakdown' ? 4.5 : 1.5)));
      this.dist += this.free * step;
    } else if (ch === 'drop' && changed) {
      this.rate = 1;
      this.base = GATE * Math.ceil((this.dist - live) / GATE - 1e-9);
      this.dist = this.base + live;
      this.mode = 'locked';
    } else if (this.mode === 'locked' && !jumped) {
      if (this.rate !== rateTo && beatOver) {
        // another pace from a beat on: the same place on that beat
        const b = Math.floor(live);
        const here = this.base + this.rate * b;
        this.rate = rateTo;
        this.dist = here + this.rate * (live - b);
        this.plan(here, b);
      }
      if (this.mode === 'locked') this.dist = this.base + this.rate * live;
    } else {
      if (this.mode !== 'glide' || jumped) { this.rate = rateTo; this.plan(this.dist, live); }
      const sg = this.seg;
      for (let guard = 0; guard < 4 && this.mode === 'glide' && live >= sg.L; guard++) {
        this.dist = sg.G; // the logo, on the beat
        this.rate = rateTo;
        if (this.rate !== 1 || mod(sg.L, GATE) === 0) { this.mode = 'locked'; this.base = sg.G - this.rate * sg.L; } else this.plan(sg.G, sg.L);
      }
      this.dist = this.mode === 'locked' ? this.base + this.rate * live : Math.max(this.dist, sg.d0 + sg.v * (live - sg.l0));
    }
    // The kick's shove (a surge after each kick that settles by the next) rides on the travel. Its depth is at most the
    // travel's own rate (gates a beat), so what is drawn never runs backwards and reaches a gate no sooner than the
    // travel does (the shove is 0 on every beat, where a rate changes); the clamps hold that through a change of mode
    // inside a beat (a breakdown's onset, a clock step).
    // The depth may fall at once but rises only on a beat (where the shove is 0), so a change of mode inside a beat
    // (the kick back after a breakdown) never pops the picture forward.
    const pace = this.mode === 'locked' ? this.rate : this.mode === 'free' ? this.free : clamp(this.seg.v, 0, 1);
    const shoveTo = this.mode === 'free' ? 0 : kin * Math.min(1, pace);   // (nothing to shove it on while it coasts)
    const beatNow = Math.floor(live);
    this.shoveA = beatNow !== this.shoveBeat ? shoveTo : Math.min(this.shoveA, shoveTo);
    this.shoveBeat = beatNow;
    const gNext = this.mode === 'free' ? 1e12 : GATE * Math.floor(this.dist / GATE + 1e-9) + GATE;
    const natural = Math.min(this.dist + (1 - Math.pow(1 - fb, 3) - fb) * this.shoveA, gNext);
    let vis = natural;
    if (this.lastVis > natural) {
      // Ahead of its natural place (the shove's depth fell inside a beat): never back and never still while the travel
      // moves: on at half the travel's speed, and closing on the next gate only as fast as the travel does, so the lead
      // is gone when the gate is reached on its beat
      const dd = Math.max(0, this.dist - this.prevDist);
      const room = gNext - this.prevDist;
      vis = Math.max(natural, this.lastVis + Math.min(0.5 * dd, room > 1e-9 ? (gNext - this.lastVis) * dd / room : 0));
    }
    this.prevDist = this.dist;
    const w0 = warp(vis);   // the camera's distance down the road, in strides; everything is drawn relative to it
    const SP = S.stride;
    const moved = Math.max(0, w0 - this.lastW) * SP;
    this.lastW = w0;
    this.run += moved;
    if (dt > 0) this.speed += (clamp(moved / dt, 0, 420) - this.speed) * (1 - Math.exp(-dt * 10));
    this.lastVis = vis;
    this.passBeats = Math.min(99, this.passBeats + step);
    this.landBeats = Math.min(99, this.landBeats + step);
    this.through = Math.min(99, this.through + step);
    this.hit = ch === 'drop' && (changed || first) ? inside : Math.min(99, this.hit + step);
    this.burst.t = Math.min(99, this.burst.t + dt);

    // ---- The road's lifted end: at a breakdown it rises ahead of us like a ramp and stops ----
    const ramp = this.ramp;
    if (ch === 'breakdown') {
      if (changed) {
        ramp.up = from !== null && from !== 'intro' && S.fly < 0.35 && this.free > 0.4 && ramp.k < 0.01;   // (one still coming down comes down first)
        if (ramp.up) { ramp.d = vis; ramp.top = T.floatY - S.camH; ramp.k = 1e-3; ramp.age = 0; }
      }
    } else ramp.up = false;
    ramp.age += step;
    if (ramp.up) {
      ramp.k = Math.min(1, ramp.k + step / 0.7);
      ramp.end = ramp.d + 2.3 + 26 * (1 - smooth(0, 1.3, ramp.age));   // it breaks away from its far end toward us
    }
    else if (ramp.k > 0) {
      // called back: it comes down again, and the road runs on
      ramp.k = Math.max(0, ramp.k - step / 2);
      ramp.end += step * 30;
    }

    // ---- The great gate: it stands from the drop's first beat, and on the chapter's last beats we go through it ----
    const titan = this.titanAt;
    const TF = Math.tan(37 * Math.PI / 180), asp = this.camera.aspect;
    if (ch === 'drop') {
      if (changed || first) { titan.k = 1; titan.z = Infinity; titan.cut = titan.gone = false; }
      const x = clamp((inside - 12.8) / 3.2, 0, 1);
      // (a DJ may loop these beats: it never backs away from us)
      titan.z = Math.min(titan.z, TITAN_D * (1.05 - 0.05 * smooth(0, 12.8, inside)) * (1 - Math.pow(x, 2.1)) + 4 * x);
      // as wide as the screen, unless the screen is so wide that it would stand taller than the picture
      titan.w = Math.min(2 * TITAN_D * TF * asp, 3.6 * TITAN_D * TF) * (1 + 0.07 * this.wild + 0.12 * Math.exp(-this.hit * 7));
    } else if (titan.k > 0) {
      if (from === 'drop') titan.cut = titan.z > 60;
      titan.z -= moved + 40 * step;
      if (titan.cut) titan.k = Math.max(0, titan.k - step / 1.5);
      else if (titan.z < 4 && !titan.gone) { titan.gone = true; this.through = 0; }
      if (titan.z < -40) titan.k = 0;
    }

    // ---- The tunnels stand by the track's own count of the groove ----
    // (where the road and that count have parted, at a cue or a loop, they dissolve, and gather again in their new places)
    if (ch === 'groove') {
      const zero = Math.round((this.mode === 'glide' ? this.seg.G - this.seg.L + live : this.dist) - inside);   // the travel at its first beat
      if (first || S.tunnel < 0.01 || this.dug <= 0) this.tunnels0 = zero;
      this.dug = first ? 1 : clamp(this.dug + (zero === this.tunnels0 ? step : -step) / 3, 0, 1);
    }
    const dug = smooth(0, 1, this.dug), T0 = this.tunnels0;

    // ---- Camera ----
    this.camLook(mod(v, 4), 1 - Math.exp(-dt * 0.8));
    const c = this.cam, cam = this.camera;
    const wayX = function (d: number): number { return S.curve * pathX(d) + S.tunnel * dug * bendX(d - T0); };   // the road's middle, sideways
    const X0 = wayX(vis);
    // over the road, on springs: its height averaged round us, and a dip at every landing
    let ry = 0;
    for (let i = -2; i <= 2; i++) ry += this.roadY(vis + i * 0.09) / 5;
    const landK = S.leap * Math.exp(-this.landBeats * 3.2) * Math.sin(Math.min(this.landBeats * 5, Math.PI * 3));
    const drift = Math.sin(at * 0.21), drift2 = Math.sin(at * 0.133 + 1.7);
    const shook = S.shake * kin * Math.exp(-fb * 7);
    const onRoad = ry + S.camH + S.shots * c.h - 2.2 * landK + shook * 0.34 * Math.sin(fb * 46);
    const aloft = mix(S.floatY + 7 * drift, SUNK_Y, S.sink);
    cam.position.set(S.shots * c.x * (1 - S.fly) + shook * 0.16 * Math.sin(fb * 61 + 1), Math.max(mix(onRoad, aloft, S.fly), 0.7), 0);
    const aheadD = 1.15;
    const aheadZ = Math.max((warp(vis + aheadD) - w0) * SP, 8);
    const turnX = wayX(vis + aheadD) - X0;
    let slope = 0;
    for (let i = -2; i <= 2; i++) slope += this.roadY(vis + aheadD + i * 0.13) / 5;
    const onP = Math.atan((slope - ry) / aheadZ) * 0.72, onY = -Math.atan(turnX / aheadZ) * 0.85;
    const accel = wayX(vis + 1) - 2 * X0 + wayX(vis - 1);
    // one roll all the way round in every 32 gates of the second ride, in the middle of a leap
    const leapN = mod(vis, 32) - 24.9;
    if (ch === 'peak' && this.wild > 0.5 && S.leap > 0.97 && leapN > 0 && leapN < 3.2) this.barrel = Math.max(this.barrel, smooth(0, 2.8, leapN));
    else if (this.barrel > 0) { this.barrel += step / 1.5; if (this.barrel >= 1 || this.barrel < 0.02) this.barrel = 0; }
    const barrel = this.barrel;
    const roll = -0.16 * Math.tanh(accel * 0.05 / 0.16) * (1 - S.fly) + c.sway * S.shots * Math.sin(at * 0.37 + 1.0) + S.fly * 0.035 * drift2
      + (S.dense > 0.01 ? 0.05 * clamp(S.dense, 0, 1) * (1 - S.fly) * Math.sin(this.swing * Math.PI / 8) : 0) - barrel * Math.PI * 2;
    cam.rotation.set(
      mix(onP, 0.03 * drift2, S.fly) + S.pitch * (1 - 0.75 * gather * S.fly) + S.shots * c.pitch * (1 - S.fly) + 0.01 * landK + shook * 0.006 * Math.sin(fb * 53),
      mix(onY + S.shots * c.x * 0.006, 0.34 * S.yaw * Math.sin(at * 0.05), S.fly), roll);
    const pass = Math.exp(-this.passBeats * 2.2) * (1 - S.fly);
    const burstThrough = Math.exp(-this.through * 0.9) * smooth(0, 0.4, this.through);
    cam.fov = clamp(S.fov + S.shots * c.fov + 4 * kick * (1 - S.fly) + 5 * pass * kin + 14 * burstThrough + 5 * Math.exp(-this.hit * 2.6) - 12 * gather, 30, 112);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.bgU.uCamWorld.value.copy(cam.matrixWorld);
    this.bgU.uInvProj.value.copy(cam.projectionMatrixInverse);
    const cy = cam.position.y;
    const low = 1 - smooth(16, 46, cy);      // near the ground: what stands on it is mirrored in it
    if (first) { this.lastY = cy; this.shredU.uGoing.value.set(0, 0); }
    if (dt > 0) {
      const g = this.shredU.uGoing.value, k = 1 - Math.exp(-dt * 6);
      const up = (cy - this.lastY) / dt, on = Math.max(moved / dt, 8);
      g.x += (clamp(up / on, -1.4, 1.4) - g.x) * k;
      g.y += (smooth(20, 120, Math.hypot(up, on)) - g.y) * k;
    }
    this.lastY = cy;
    const run = this.u.uRun.value = mod(this.run, RUN_WRAP);

    // ---- The road's path ahead, for every shader: solved for the travel at each texel's distance ----
    const pt = this.path;
    let d = vis - PATH_Z0 / SP;
    for (let i = 0; i < PATH_N; i++) {
      const want = w0 + (i * PATH_DZ - PATH_Z0) / SP;
      for (let n = 0; n < 3; n++) d += (want - warp(d)) / warpRate(d);
      pt[i * 4] = wayX(d) - X0;
      pt[i * 4 + 1] = this.roadY(d);
      const air = mod(d, 4);      // between two roofs the road is glass: we see the city under it
      pt[i * 4 + 2] = S.tunnel > 0.001 ? this.tunnelAt(d - T0) : -S.leap * smooth(LEAP_A, LEAP_A + 0.25, air) * (1 - smooth(LEAP_B - 0.25, LEAP_B, air));
      pt[i * 4 + 3] = clamp((wayX(d + 1) - 2 * wayX(d) + wayX(d - 1)) * 0.02, -0.12, 0.12) * clamp(S.alt / 60, 0, 1);
    }
    this.u.uPathT.value.needsUpdate = true;
    const zOf = function (k: number): number { return -(warp(k) - w0) * SP; };
    const xOf = function (k: number): number { return wayX(k) - X0; };

    // ---- Everything's light ----
    const u = this.u;
    u.uLight.value.set(pt[(PATH_N - 20) * 4] * 0.6, cy, -CORE_Z);
    cam.getWorldDirection(this.dir);
    const L = u.uLight.value;
    const front = this.dir.dot(this.tmp.set(L.x - cam.position.x, L.y - cy, L.z)) > 0 ? 1 : 0;
    this.tmp.copy(L).project(cam);
    this.bgU.uLightScr.value.set(this.tmp.x, this.tmp.y, front);
    u.uGlow.value = (0.75 + 0.35 * kin + 0.25 * pulse + 0.4 * pass * kin) * (1 + 0.5 * gather);
    u.uLow.value = low;
    u.uCity.value = S.city * (1 - 0.9 * gather);
    u.uCore.value = S.core * (1 + 0.4 * gather);
    u.uDawn.value = S.dawn;
    u.uOpen.value = S.open;
    u.uGap.value = S.gap;
    u.uFog.value = mix(0.0024, 0.0011, S.fly);
    u.uCloud.value.set(CLOUD_LO, CLOUD_HI, clamp(S.cloud * smooth(60, 170, cy), 0, 1), S.holes + 0.02 * drift2);
    u.uWave.value.set(20 + fb * fb * 60 + fb * 420, Math.pow(1 - fb, 1.6) * kin * (1 - S.fly));
    const destS = this.bgU.uDest.value;
    // (in the clouds nothing comes through to us from the horizon)
    const within = u.uCloud.value.z * smooth(0, 26, Math.min(cy - CLOUD_LO, CLOUD_HI - cy));
    destS.set(S.dest, S.destOn * (1 - within), S.destFire, 0);
    // the bank of cloud keeps to the chapter's beats; where the music has gone elsewhere it drifts on, never back, and is gone
    // in two beats: then it comes again where the music is
    const to = bankAt(told) * 1.45, wind = 2.9 / BANK_WAY * step, astray = Math.abs(to - this.bankX) > 0.2;
    if (S.bank * this.bankK < 0.004) { this.bankX = to; this.bankK = first ? 1 : Math.min(1, this.bankK + step / 2); }
    else { this.bankX += astray ? wind : clamp(to - this.bankX, 0, 2 * wind); this.bankK = clamp(this.bankK + (astray ? -step : step) / 2, 0, 1); }
    this.bgU.uBank.value.set(this.bankX, S.bank * smooth(0, 1, this.bankK));
    // (how many of the logo texture's 2048 texels fall on one pixel of it)
    const across = mix(S.dest, DEST_FULL, gather) / (Math.tan(cam.fov * Math.PI / 360) * cam.aspect) * U.uRes.value.x;
    this.bgU.uDestLod.value = clamp(Math.log2(2048 / Math.max(across, 1)), 0, 6);
    this.bgU.uSun.value.set(S.sunY, 0.44, S.dawn);
    this.bgU.uAurora.value = S.aurora * (1 - gather);
    const outside = Math.max(CLOUD_LO - cy, cy - CLOUD_HI, 0);      // how far the camera is from the deck, up or down
    this.shredU.uSink.value = S.sink;
    this.shredU.uShred.value = u.uCloud.value.z * (1 - smooth(0, 47, outside));   // (none while we float over it)
    this.clouds.visible = u.uCloud.value.z > 0.004;
    this.clouds.renderOrder = cy < CLOUD_LO ? -80 : 1;   // under it, the towers stand before it
    const mirrored = low > 0.002;
    for (const m of this.mirrors) m.visible = mirrored;

    // ---- Logos beside the road and gates of light ----
    const off = this.fOff.array as Float32Array, info = this.fInfo.array as Float32Array, rot = this.fRot.array as Float32Array;
    const k0 = Math.floor(vis) + 1;
    const gateWave = this.passBeats < 3 ? Math.exp(-this.passBeats * 1.4) : 0;
    const chaseAt = function (r: number): number { return Math.exp(-(r - fb * 9) * (r - fb * 9) * 0.35) * Math.pow(1 - fb, 1.5) * kin; };
    let k = k0;
    for (let i = 0; i < NL; i++, k++) {
      while (mod(k, GATE) !== LOGO_AT) k++;
      const r = k - vis;
      const slot = mod(k, 64);
      if (this.slotK[slot] !== k) { this.slotK[slot] = k; this.slotCol[slot] = [1.0, 0.45, 1.5][Math.floor(hash(k * 0.37) * 3) % 3]; }
      const sd = mod(Math.floor(k / GATE), 2) ? 1 : -1;
      off[i * 3] = xOf(k) + sd * (PX + 17);
      off[i * 3 + 1] = this.roadY(k) + 10 + (1 - S.signs) * -30;
      off[i * 3 + 2] = zOf(k);
      rot[i * 4] = -sd * 0.55; rot[i * 4 + 1] = 0; rot[i * 4 + 2] = 0; rot[i * 4 + 3] = 2.3;
      info[i * 4] = S.signs * (1 - S.lift) * (1 - S.leap) * (0.15 + 0.85 * smooth(0.5, 2, r)) * (0.7 + 0.2 * kin + 1.0 * chaseAt(r)) * lightsOn(Lt, Lw, -off[i * 3 + 2]);
      info[i * 4 + 1] = this.slotCol[slot];
      info[i * 4 + 2] = 0;
      info[i * 4 + 3] = hash(k);
    }
    const ro = this.rOff.array as Float32Array, ri = this.rInfo.array as Float32Array, rr = this.rRot.array as Float32Array;
    const fo = this.flOff.array as Float32Array, fi = this.flInfo.array as Float32Array, fr = this.flRot.array as Float32Array;
    let n = 0, nf = 0, nl = 0;
    const gl = this.u.uGateL.value;
    const sub = S.dense > 1.001 ? 4 : S.dense > 0.001 ? 2 : 1;   // gates on every quarter, every half, every beat
    for (let m = Math.floor(vis * sub) + 1; n < NP; m++) {
      const kr = m / sub;
      const z = zOf(kr);
      if (z < -P_FAR) break;
      const whole = m % sub === 0, half = !whole && sub === 4 && m % 2 === 0 || (!whole && sub === 2);
      const r = kr - vis;
      let w = whole ? (mod(kr, 4) === 0 ? 1 : 1 - S.sparse) : half ? clamp(S.dense, 0, 1) * 0.62 : clamp(S.dense - 1, 0, 1) * 0.4;
      w *= S.gates;
      if (S.dawn > 0) w *= 1 - smooth(0.32, 0.7, S.dawn) * smooth(170, 330, -z);      // (at dawn the far ones do not stand round the logo)
      if (w < 0.004) continue;
      const h1 = hash(kr * 0.71 + 3.0), h2 = hash(kr * 1.93 + 0.7), h3 = hash(kr * 3.17 + 5.1);
      const lift = smooth(0, 1, clamp(S.lift * 1.5 - h1 * 0.5, 0, 1));   // one after another they let go of the road
      const ryk = this.roadY(kr);
      const wave = gateWave * Math.exp(-(r - this.passBeats * 11) * (r - this.passBeats * 11) * 0.25);
      const down = whole && mod(kr, 4) === 0;
      const near = mix(0.5 + 0.5 * smooth(0.1, 1.2, r), smooth(30, 78, -z), lift);   // (a lantern goes out before it hangs in our face)
      const lit = lightsOn(Lt, Lw, -z);
      const burnK = S.burn * (!whole ? 0 : mod(kr, 2) === 0 ? 1 : 1 - 0.4 * smooth(0.1, 0.9, S.leap)) * (1 - lift);
      // floating: scattered above the clouds, each at its own slant, turning slowly
      const sdx = mod(m, 2) ? 1 : -1;
      const fx = sdx * (26 + 150 * h2 * h2 + 14 * Math.sin(at * 0.11 + h1 * 20));
      const fy = S.floatY + (h3 - 0.52) * 105 + 5 * Math.sin(at * 0.5 + h2 * 30);
      const size = mix(1, 0.34 + 0.5 * h3 * h3, lift);
      const tilt = -Math.atan((this.roadY(kr + 0.12) - this.roadY(kr - 0.12)) / (0.24 * SP));
      ro[n * 3] = mix(xOf(kr), fx, lift);
      ro[n * 3 + 1] = mix(ryk, fy, lift);
      ro[n * 3 + 2] = z;
      rr[n * 4] = lift * (0.7 * Math.sin(at * 0.13 + h2 * 40));
      rr[n * 4 + 1] = tilt * (1 - lift) + lift * 0.12 * Math.sin(at * 0.31 + h1 * 9);
      rr[n * 4 + 2] = lift * 0.16 * Math.sin(at * 0.23 + h3 * 30);
      rr[n * 4 + 3] = size;
      ri[n * 4] = w * near * ((down ? 0.62 : 0.4) + 0.12 * kin + 1.1 * chaseAt(r) + 1.4 * wave) * lit * (1 - 0.55 * burnK) * (1 + 0.9 * lift);
      // Palette positions: 0 = A (often near white: the downbeats), 1 = B, 2 = C. A set of its own on every 32 beats of road
      const cv = mod(Math.floor(kr / 32), 4);
      ri[n * 4 + 1] = down ? (cv === 2 ? 1.0 : 0.4) : cv === 0 ? 1.0 : cv === 1 ? (mod(Math.floor(kr), 2) ? 1.0 : 1.6) : cv === 2 ? 1.25 + 0.35 * Math.sin(kr * 0.7) : 1.45;
      const shape = mod(Math.floor(kr / 16), 3);          // another kind of gate on every 16 beats of road
      ri[n * 4 + 2] = shape + 0.98 * h1;
      ri[n * 4 + 3] = lift;
      const fireK = burnK * w * lit * (0.35 + 0.65 * smooth(0.05, 0.8, r)), glowK = lift * w * lit * smooth(30, 78, -z);
      if (nl < gl.length && fireK > 0.004) gl[nl++].set(z, fireK);
      if (nf < NF && fireK + glowK > 0.004) {
        for (let q = 0; q < 3; q++) fo[nf * 3 + q] = ro[n * 3 + q];
        for (let q = 0; q < 4; q++) fr[nf * 4 + q] = rr[n * 4 + q];
        fo[nf * 3 + 2] -= 0.4;
        fi[nf * 4] = fireK; fi[nf * 4 + 1] = glowK; fi[nf * 4 + 2] = shape + 0.98 * h1; fi[nf * 4 + 3] = 0.6 + h2;
        nf++;
      }
      n++;
    }
    for (; nl < gl.length; nl++) gl[nl].set(0, 0);
    ro.fill(0, n * 3); ri.fill(0, n * 4); rr.fill(0, n * 4);   // the rest are not drawn
    fo.fill(0, nf * 3); fi.fill(0, nf * 4); fr.fill(0, nf * 4);
    for (const b of [this.rOff, this.rInfo, this.rRot, this.flOff, this.flInfo, this.flRot]) b.needsUpdate = true;

    // ---- The small solid logos: beside every 8th gate, and loose among the lanterns ----
    const gBase = Math.floor(vis / GATE);
    for (let j = 0; j < NG; j++) {
      const kg = (gBase + j) * GATE;
      const r = kg - vis, z = zOf(kg);
      const h1 = hash(kg * 0.33 + 1.2), h2 = hash(kg * 0.77 + 4.4);
      const lift = smooth(0, 1, S.lift);
      const show = S.signs;
      const visible = show > 0.004 && r > -0.6 && z > -759 && r < 30.9;
      const on = lightsOn(Lt, Lw, -z), lit = litBase(Lt, Lw, -z);
      const size = mix(mix(2.7, 2.1, S.leap), 3.9, lift) * mix(0.6, 1, show) * smooth(760, 600, -z) * smooth(31, 27, r)
        * mix(1, smooth(18, 80, -z), clamp(2 * lift, 0, 1));      // (one in the air shrinks away before it is in our face)
      const sd = mod(kg / GATE, 2) ? 1 : -1;
      const x = mix(xOf(kg) - sd * (PX + 19), sd * (30 + 60 * h1), lift);      // beside the road, across from the neon ones
      const y = mix(this.roadY(kg) + 6.5, S.floatY + (h2 - 0.4) * 46 + 3 * Math.sin(at * 0.43 + h1 * 9), lift);
      const charge = smooth(4, 0.3, r) * (0.4 + 0.6 * kin);
      const sink = (y + 8) * (1 - lit) + (1 - show) * 46 * (1 - lift);
      const gu = this.gateU[j];
      this.gates[j * 2].visible = visible;
      this.gates[j * 2 + 1].visible = visible && mirrored;
      (gu.uOff.value as THREE.Vector3).set(x, y, z);
      (gu.uRotG.value as THREE.Vector3).set(mix(sd * 0.5, 0.5 * Math.sin(at * 0.17 + h1 * 12) - sd * 0.25, lift), 0, lift * 0.08 * Math.sin(at * 0.3 + h2 * 7));
      (gu.uSizeG.value as THREE.Vector2).set(size, size * 1.2);
      gu.uCharge.value = charge + 0.5 * pulse;
      gu.uFlashG.value = smooth(0.8, 0, Math.abs(r)) * kin;
      gu.uSeedG.value = mod(kg / GATE, 97);
      gu.uFace.value = 0.9;
      gu.uOn.value = on * show;
      gu.uSink.value = sink;
      const ai = NL + j;
      off[ai * 3] = x; off[ai * 3 + 1] = y - sink; off[ai * 3 + 2] = z - size * 0.75;
      rot[ai * 4] = (gu.uRotG.value as THREE.Vector3).x; rot[ai * 4 + 1] = 0; rot[ai * 4 + 2] = (gu.uRotG.value as THREE.Vector3).z; rot[ai * 4 + 3] = size;
      info[ai * 4] = visible && r > 0.1 ? show * (0.7 + 0.5 * charge + 0.4 * pulse) * lit : 0;
      info[ai * 4 + 1] = 0.6; info[ai * 4 + 2] = 3; info[ai * 4 + 3] = 0;
    }
    for (const b of [this.fOff, this.fInfo, this.fRot]) b.needsUpdate = true;

    // ---- The great gate ----
    const size = Math.max(titan.w, 1) / 10;
    const stands = titan.k > 0.002;
    const tOn = stands ? lightsOn(Lt, Lw, titan.z) : 0, tLit = stands ? litBase(Lt, Lw, titan.z) : 0;
    const tx = xOf(vis + titan.z / SP) * (titan.z > 0 ? 1 : 0);
    const tu = this.titanU;
    (tu.uOff.value as THREE.Vector3).set(tx, size * 1.0, -titan.z);      // it stands on the road: the letters reach 1 logo unit under their middle
    (tu.uSizeG.value as THREE.Vector2).set(size, size * 0.34);
    tu.uSink.value = size * 2.2 * (1 - tLit) + (1 - titan.k) * size * 2.2;
    tu.uOn.value = tOn * titan.k;
    tu.uFace.value = 1.25 + 0.25 * this.wild + 1.5 * Math.exp(-this.hit * 1.5);
    tu.uCharge.value = 0.6 + 0.7 * pulse;
    tu.uFlashG.value = 0.9 * Math.exp(-this.hit * 0.8) + 0.25 * pulse;
    (this.fireU.uOff.value as THREE.Vector3).set(tx, size * 1.0, -titan.z - size * 0.25);
    this.fireU.uBurnT.value = this.wild;
    this.titan.forEach(function (m, i) { m.visible = stands && titan.z > -30 && (i % 2 === 0 || mirrored); });
    this.bgU.uTitanS.value = size;
    u.uTitan.value.set(tx, 0, -titan.z, stands ? S.blast * tOn * titan.k * (1 + 0.35 * pulse) * smooth(-40, 40, titan.z) : 0);

    // ---- The start line ----
    if (ch === 'intro' && !first) {
      if (changed) {
        // back at the start: the line still ahead of us, or a new one that comes up out of the dark
        this.lineAt -= this.run;
        if (this.lineAt < 1 || S.line < 0.01) { this.lineAt = lineTo + 170; this.lineK = 0; }
      }
      this.lineAt += (lineTo - this.lineAt) * (1 - Math.exp(-step / 1.2));
    }
    const lineZ = -(ch === 'intro' ? this.lineAt : this.lineAt - this.run);
    const lineOn = S.line > 0.004 && lineZ < 12 && lineZ > -500;
    this.lineK = Math.min(1, this.lineK + step / 3);
    const lOn = lightsOn(Lt, Lw, -lineZ) * (first ? 1 : this.lineK);
    this.lineM.forEach(function (m, i) { m.visible = lineOn && (i === 0 || mirrored); });
    (this.lineU.uOff.value as THREE.Vector3).set(0, 0, lineZ);
    this.lineU.uOn.value = clamp(S.line * 1.5, 0, 1) * clamp(lOn, 0, 1);
    // one after another through the intro, each on a beat of the music, and out as we go
    if (ch !== 'intro') this.lampsTo = 0;
    else if (first || beatOver) this.lampsTo = Math.floor(clamp(num(st.p, 0), 0, 0.999) * 6);
    this.lamps = first ? this.lampsTo : this.lamps + clamp(this.lampsTo - this.lamps, -step * 14, step * 7);
    this.lineU.uLamps.value = this.lamps;
    const ru = this.roadU;
    ru.uLineZ.value = lineZ; ru.uLine.value = lineOn ? S.line * lOn : 0;
    ru.uRoad.value = Math.max(S.road, ramp.k * (1 - smooth(3, 9, ramp.age)));
    ru.uRoadEnd.value = ramp.k > 0 ? Math.max(zOf(ramp.end), -9e4) : -1e5;
    ru.uRamp.value = ramp.k;
    ru.uStreakR.value = clamp(S.streak, 0, 1.5) * (0.4 + 0.6 * kin) * (1 - S.fly);
    this.floorU.uRoadLow.value = (1 - smooth(0.2, 14, S.alt)) * (1 - ramp.k);

    // ---- Tunnels ----
    // they rise out of the ground with a groove and sink into it as it ends; no roof is seen that comes near the camera on its way
    const risen = this.shellU.uTunnel.value = smooth(0, 1, S.tunnel) * (1 - smooth(0, 0.14, S.fly)), roof = this.pathAt(0, 1) + PY + 1.2 - 24 * (1 - risen) - cy;
    const seen = dug * smooth(1, 7.4, roof), shell = this.shellU.uShell.value = this.shell = first ? seen : Math.max(0, Math.min(seen, this.shell + (T.fly > 0.5 ? -step / 0.5 : step / 1.5)));   // (it gathers over a beat and a half at least; and from the beat on which we leave the road it goes in half a beat, before its roof comes near)
    this.shells.forEach((m, i) => { m.visible = risen > 0.01 && shell > 0.004 && (i === 0 || mirrored); });

    // ---- The roofs under the leaping road ----
    const grown = smooth(0, 0.6, S.leap);      // they rise to meet the road, and sink from under it
    this.roofs.visible = grown > 0.001;
    if (this.roofs.visible) {
      const ta = this.roofT.array as Float32Array, tb = this.roofU.array as Float32Array;
      const nb = Math.floor(vis / 4) - 1;
      for (let i = 0; i < ROOFS; i++) {
        const kr = (nb + i) * 4;
        const z0 = zOf(kr - 0.28), z1 = zOf(kr + LEAP_A);
        const dp = z0 - z1;
        ta[i * 4] = xOf(kr + 0.3) - this.pathAt((z0 + z1) / 2, 0);
        ta[i * 4 + 1] = mod(64 - (z0 + z1) / 2 + run, SPAN) / SPAN;
        ta[i * 4 + 2] = 70 + 34 * hash(kr * 0.9 + 2); ta[i * 4 + 3] = dp;
        // (it stands under the road: what the shader takes off its height far ahead does not matter there)
        tb[i * 4] = Math.max(this.roofed(kr + 0.3) - 0.9, 0.5) * grown;
        tb[i * 4 + 1] = hash(kr * 0.53 + 0.31); tb[i * 4 + 2] = 5; tb[i * 4 + 3] = 0;
        if ((z0 + z1) / 2 < -1000 || (z0 + z1) / 2 > 60) tb[i * 4] = 0.01;
      }
      this.roofT.needsUpdate = this.roofU.needsUpdate = true;
    }

    // ---- What happens as we pass a logo, and as we land ----
    const gi = Math.floor(this.dist / GATE);
    if (gi > this.lastGate) {
      this.lastGate = gi;
      if (this.mode !== 'free') this.passBeats = 0;
    }
    const li = Math.floor(this.dist / 4);
    if (li > this.lastLand) {
      this.lastLand = li;
      if (S.leap > 0.5 && this.mode !== 'free') { this.landBeats = 0; this.strike(xOf(li * 4), this.roadY(li * 4) + 0.6, zOf(li * 4), 1); }
    }
    if (ch === 'drop' && changed) this.strike(0, 1, -90, 1);
    const B = this.burst;
    const bz = B.z + (this.run - B.run);
    this.sparks.visible = B.t < 1.7;   // drawn only while a burst lives
    this.sparkU.uBurstT.value = B.t;
    this.sparkU.uBurstPos.value.set(B.x, B.y, bz);
    this.sparkU.uBurstGain.value = B.gain * lightsOn(Lt, Lw, -bz);
    this.sparkU.uSparkY.value = B.y - 1;
    this.sparkU.uSparkV.value = 60 + this.speed * 0.75;
    // The shock ring runs out over the ground from the drop, for a few beats
    const ring = titan.k * Math.exp(-this.hit * 0.6) * smooth(5, 3.6, this.hit);
    this.floorU.uRing.value.set(tx, -Math.min(titan.z, 1e4), 6 + 150 * Math.min(this.hit, 9), ring * 1.4);

    // ---- The rivals ----
    this.rivU.uRiv.value = S.rivals * (1 - 0.8 * gather);
    this.rivU.uIdle.value = 1 - S.go;
    const cu = this.carU;
    cu.uRoll.value = mod(this.run / WHEEL_R, Math.PI * 2);
    this.rivU.uAloft.value = smooth(0.3, 0.9, S.fly);
    cu.uOver.value.set(zOf(k0), SP, S.gates * (1 - S.lift) * (0.45 + 0.2 * kin), lineOn ? S.line * lOn * this.lamps / 5 : 0);
    cu.uGantry.value = lineZ;
    this.placeRivals(this.flow, SP, at, S, Lt, Lw);

    // ---- Lines of speed, dust, lanterns, fireworks, searchlights ----
    this.streakU.uCamXY.value.set(cam.position.x, cy);
    this.streakU.uLen.value = 1.5 + Math.min(this.speed, 330) * 0.075 + 5 * pass * kin;
    this.streakU.uStreakGain.value = S.streak * (0.22 + 0.4 * kin + 0.5 * kick + 0.4 * pass * kin) * (1 + 1.5 * burstThrough);
    this.dustU.uDustAt.value.set(0, mix(ry, S.floatY, S.fly), 0.5 * S.fly);
    this.dustU.uDustGain.value = mix(1, 0.5, S.fly);
    this.motes.visible = S.motes > 0.01;
    this.moteU.uMotes.value = S.motes * (1 - 0.5 * gather);
    this.moteU.uMoteY.value = mix(92, S.floatY, S.fly);
    this.beams.visible = S.beams > 0.01;
    this.beamU.uBeams.value = S.beams * (0.5 + 0.5 * kin);
    this.works.visible = S.works > 0.01;
    this.worksU.uWorks.value = clamp(S.works * 1.6, 0, 1);
    const b8 = [0, 3, 5, 1, 6, 4].indexOf(mod(beatNow, 8));        // each shell has a beat of its own in every 8
    for (let i = 0; i < BURSTS; i++) {
      const sh = this.worksU.uShell.value[i];
      if (sh.w >= 0) { sh.w += dt; sh.z += moved * 0.25; if (sh.w > 2.8) sh.w = -1; }
      if (i !== b8 || !beatOver || first || sh.w >= 0 || S.works < (i < 3 ? 0.05 : 0.7)) continue;
      const nth = ++this.shots, sd = nth % 2 ? 1 : -1;
      sh.set(sd * (50 + 230 * hash(nth * 3.3 + 17.1)), cy + 80 + 110 * hash(nth * 5.9 + 7.7), -350 - 190 * hash(nth * 1.7 + 3.9), 0);
    }

    // ---- The flash: a single hit on the drop, a smaller one as we go through the gate ----
    const fl = 2.2 * Math.exp(-this.hit * 13) + 0.6 * Math.exp(-this.through * 7);
    this.flash.visible = fl > 0.004;
    this.flashU.uFlashK.value = fl;
    this.flashU.uFlashAt.value.set(this.tmp.x, this.tmp.y + (this.hit < 4 ? 0.2 : 0));   // behind the letters, or at the road's end
    this.bloom = 0.85 * (1 - 0.5 * Math.exp(-this.hit * 0.9));   // (the page's own bloom swells with the drop: here it would drown the letters)

    // ---- The ground ----
    this.floor.position.set(0, 0, -740);
  }

  /** The road at z, as the shaders read it: its middle (0: x, 1: y), and how it banks (3). */
  private pathAt(z: number, what: 0 | 1 | 3): number {
    const f = clamp((PATH_Z0 - z) / PATH_DZ, 0, PATH_N - 1.01), i = Math.floor(f);
    return mix(this.path[i * 4 + what], this.path[i * 4 + 4 + what], f - i);
  }

  /** Sparks from a point of the world. */
  private strike(x: number, y: number, z: number, gain: number): void {
    const B = this.burst;
    B.run = this.run; B.x = x; B.y = y; B.z = z; B.t = 0; B.gain = gain;
  }

  /** The rivals' places and their ribbons, on the beats played (`flow`): a loop does not throw them back. */
  private placeRivals(flow: number, SP: number, at: number, S: Look, Lt: THREE.Vector4, Lw: THREE.Vector2): void {
    const pos = this.rivPos.array as Float32Array;
    const reach = mix(6, 110, S.go);
    for (let i = 0; i < RIVALS; i++) {
      const at0 = i * (RIV_N * 2 + 4) * 3;
      const lane = [-6.4, 6, -2, 7.2, -7.4][i];
      const grid = [-6.2, 6.2, -6.2, 6.2, -6.2][i], gridZ = [14, 29, 44, 59, 74][i];
      const latAt = (b: number): number => clamp(lane + 4.4 * Math.sin(b * 0.23 + i * 2.1) + 1.6 * Math.sin(b * 0.61 + i), -CAR_LANE, CAR_LANE);
      const ahead = mix(gridZ, 62 + 36 * i + 34 * Math.sin(flow * 0.09 + i * 1.7), S.go);
      // on the road, `back` behind its place: where it was when it passed there
      const roadX = (back: number): number => this.pathAt(back - ahead, 0) + mix(grid, latAt(flow - back / Math.max(SP, 10)), S.go);
      const roadY = (back: number): number => this.pathAt(back - ahead, 1) + mix(grid, latAt(flow - back / Math.max(SP, 10)), S.go) * this.pathAt(back - ahead, 3);
      // aloft: wide slow circles among the lanterns
      const R = 60 + 26 * i, turn = at * 0.16 + i * 1.26;
      for (let k = 0; k < RIV_N; k++) {
        const s = k / (RIV_N - 1);
        const back = s * reach, t = turn - s * 0.55;
        this.rivRow(pos, at0, k, mix(roadX(back), R * Math.sin(t) * 1.4, S.fly),
          mix(roadY(back) + 0.25, S.floatY - 24 + 9 * i + 14 * Math.sin(t * 1.7 + i), S.fly),
          mix(back - ahead, -190 - R * 0.9 * Math.cos(t), S.fly), mix(1.5, 0.9, S.fly));
      }
      // The car: its rear where the ribbon begins, its nose the way the road goes (or along its circle). On springs: a leap's
      // edge does not kick it round in a frame, and it is lifted so that its nose stays over the road
      const yaw = Math.atan2(roadX(2) - roadX(-12), 14), slope = (roadY(-23) - roadY(11)) / 34, pitch = Math.atan(slope);
      const lift = Math.max(0, roadY(-9) - roadY(0) - 9 * slope) * (1 - S.fly);
      const vx = 1.4 * R * Math.cos(turn), vy = 23.8 * Math.cos(turn * 1.7 + i), vz = 0.9 * R * Math.sin(turn);
      // (how far round from the road's way: followed without a jump, so that it turns back the way it came)
      const off = Math.atan2(-vx, -vz) - yaw, was = S.fly > 0 && isFinite(this.aloftYaw[i]) ? this.aloftYaw[i] : 0;
      const round = this.aloftYaw[i] = was + wrapped(off - was);
      const cx = pos[at0], cy = pos[at0 + 1] - 0.2 + lift, cz = pos[at0 + 2], way = wrapped(yaw + S.fly * round), c = Math.cos(way), n = Math.sin(way);
      // the glow behind it, a quad that turns with it
      for (let q = 0; q < 4; q++) {
        const o = at0 + RIV_N * 6 + q * 3, side = q === 1 || q === 2 ? RIV_W : -RIV_W;
        pos[o] = cx + c * side + n * 0.25; pos[o + 1] = cy + (q > 1 ? RIV_H : 0); pos[o + 2] = cz - n * side + c * 0.25;
      }
      this.carAt.setXYZ(i, cx, cy, cz);
      this.carTurn.setXYZW(i, way, mix(pitch, Math.atan2(vy, Math.hypot(vx, vz)), S.fly), Math.atan(this.pathAt(-ahead, 3)) * (1 - S.fly),
        litBase(Lt, Lw, -cz) * smooth(0.01, 0.05, S.rivals));
      this.roadU.uCars.value[i].set(cx - this.pathAt(cz, 0), cz - 4.8 * Math.cos(way), (1 - S.fly) * this.carTurn.getW(i), RIV_COL[i]);
    }
    this.rivPos.needsUpdate = this.carAt.needsUpdate = this.carTurn.needsUpdate = true;
  }
  private rivRow(pos: Float32Array, at: number, k: number, x: number, y: number, z: number, h: number): void {
    const o = at + k * 6;
    pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    pos[o + 3] = x; pos[o + 4] = y + h; pos[o + 5] = z;
  }
}
