// Chrome: the laser hall. The Aphex logo as polished chrome over a mirror floor, telling one track's story:
//
//   intro      an empty black stage; one laser cuts through the haze and finds an edge of chrome in the dark
//   groove     the hall lights up: gates roll by, the lasers snap to the beat, the small logo hangs over the mirror
//   breakdown  the lasers go out and we sink through the floor, into the same hall upside down, slow and cool, with
//              beads of chrome floating up to the surface over us; we sink for as long as it lasts, down to its lamps
//   build      up again: still under the floor the lasers lock on to the logo one by one; it spins faster and splits them. When
//              the drop's beat is known, two beats before it all goes dark but the one laser of the intro
//   drop       that beam shatters: up through the floor with the logo, huge, and a hundred beams fire off it
//   peak       the logo is a giant mirror ball: its beams sweep the hall, sparks shower down, gates slam open on the bar.
//              After a second drop a ceiling of small balls comes down and the gates go by twice as fast
//   outro      the beams go slow; the logo rests half sunk in its own reflection and every kick sends out a ripple
//
// The logo is not held up in front of all this. For a phrase of the groove it goes down through the mirror and the lasers
// have the hall to themselves (Pose.dip); under the floor a great bead of chrome rises past it, and the small ones drift
// across it as they like; and in the peak the ball rolls forward and takes it in, and gives it back (Pose.inball).
//
// How it works. Every chapter is one row of numbers (poseFor): where the camera and the logo are, and how much there
// is of each thing. After a change what is shown goes from the picture there was to the new row over a few beats, always
// between the two, so any chapter can follow any other and a chapter can hold for as long as the music does.
//
// The floor is a true mirror: update() draws the hall once more from under it, at half size or less (twice that as we go through it), and the floor shows
// that picture through its ripples. Under the floor is the same hall, mirrored: the camera never goes below it, the
// picture is turned over instead (and the logo the other way round, so it stays upright). A camera right at the
// surface sees the two halves alike, so the crossing has no seam; a lip of liquid chrome runs over the lens there.
//
// The chrome reflects that world for real: its shader traces the reflected ray against the same floor, gates, ring,
// walls, lasers and studio lights that the rest of the scene draws.
//
// Its own exit and entrance go through the mirror in any chapter: the chrome sinks into the floor (or, from under it,
// up into it) with a hot seam where it cuts the surface and ripples running out, and comes in by rising out of it.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, OwnStory, U } from '../scene';
import { Chapter, midway, Story } from '../story';
import { logoGeometry } from '../logo';
import { ChromeHint } from './chrome-hint';
import { Base, ease, journey, pageRenderer, persp } from './kit';

export const NB = 24;     // laser beams
export const NG = 8;      // light gates in the hall (must divide 1024: see the hall in update())
const NS = 4;             // light shafts from above
const NR = 120;           // the beams the chrome throws back: 5 for each laser, a hundred and more off the logo and the mirror ball
const NW = 16;            // the first of those are the wheel: fat beams that turn round the ball together
const NM = NG * 2;        // the small balls under the ceiling, two for every gate
const NRIP = 8;           // ripples on the mirror at a time
const NF = 32;            // the fins along both walls
const FLOOR_Y = -2.0;
export const GATE_SP = 12.0; // distance between gates
const GATE_W = 9.5;       // gate half width
const GATE_H = 9.8;       // gate height above the floor
const GATE_NEAR = 22.0;   // gates wrap from here back to the far end
const GATE_FAR = GATE_NEAR - GATE_SP * NG;
const FIN_X = 12.4;       // the fins' inner edge, from the middle of the hall
const WALL_X = 15.6;      // the walls behind them
const HALL_H = 14.0;      // the trusses' height above the floor
const RING_Z = -46.0;     // the backdrop ring's plane
const RING_Y = 3.0;
const RING_R = 14.0;
const BEAM_LEN = 110.0;
// Patterns laid out by an angle repeat a whole number of times per turn, so the angle's cut never shows
// (test/chrome-wrap.test.ts checks each against the shader's own formula).
export const RING_DASHES = 48;
export const RING_TICKS = 96;
export const SHAFT_CELLS = 7;
export const BALL_CELLS = 150;  // the mirror tiles that run through the letters, in a turn of the ball
// The ring reads its spin through fract(x + spin) and fract(x - spin * 0.5): a wrap of 2 moves both by whole
// turns. The laser patterns and the mirror ball read theirs through cos and sin: a wrap of TAU.
export const SPIN_WRAPS = { ring: 2, laser: Math.PI * 2 };
const DEPTH = 0.9;        // extrusion of the logo
const HERO_RATE = 2.6;    // how often a giant bead comes round, times the beads' own float: every 16 beats there is one
/** The great bead of a breakdown: it sets out on this beat, and again every so many, and is so many on its way (it is before the logo in the last bars of a phrase, and past it on
 *  the line). It wants ROOM beats of the breakdown: in the build the word begins to spin, and it is not to come out from behind it edge on. */
export const GREAT = { FIRST: 8, EVERY: 64, BEATS: 32, ROOM: 23 };
/** The logo's reach above and below its centre (at scale 1: half a letter, its bevel, the sway and the tilt). */
const REACH = 1.3;
/** The mirror ball's radius, and how far behind the letters and over them its middle is, for a logo of scale 1. */
const BALL_R = 4.2;
const BALL_BACK = 5.1;
const BALL_UP = 1.25;
/** Its radius with the letters in it, for the same logo: a little more than half their width there. */
const BALL_IN = 3.6;
// Its own move, through the mirror (see update()): the logo goes down by its height over the floor and its reach.
export const SINK = {
  TURN: 0.32,             // the turn it makes as it goes (radians about the vertical)
  LOOK: 0.9,              // the camera looks down after it by this much at the end
  RING_R0: 1.5,           // the ripples' radius as the move starts (they come out from under the logo)
  RING_R1: 12.0,          // and how far they run out over the move
  BACK: 1.70158,          // the drop's overshoot (a back-out ease: 10% of the way above its place, then home)
};

function f(n: number): string { return n.toFixed(4); }

// ---------------------------------------------------------------------------
// The story: one row of numbers per chapter.

export interface Pose {
  /** 1 over the floor, -1 under it; in between the camera and the logo go through the surface together. */
  side: number;
  /** The camera: its angle round the logo, its height over the surface, its distance, the height it looks at, its roll. */
  yaw: number; camH: number; dist: number; look: number; roll: number;
  /** The logo: its size, and its middle's height over the surface (0: half sunk in its own reflection). */
  logoS: number; logoY: number;
  /** The light: gates, floor lines and fins; the ring; the studio lights in the chrome; the haze; how cool the colours are. */
  hall: number; ring: number; studio: number; haze: number; cool: number;
  /** How thick the air is, and how restless the mirror. */
  fog: number; chop: number;
  /** The lasers: the show's patterns; the one that hunts in the dark; how many are locked on the logo; how fast they move. */
  lasers: number; hunt: number; lock: number; slow: number;
  /** The beams the chrome throws back: how many each laser is split into; the mirror ball's own. */
  split: number; rays: number;
  shafts: number; beads: number; vortex: number; heat: number;
  /** The letters' mirror tiles, the ball behind them (0: its tiles are under the floor), the sparks from the trusses, the gates' shutters. */
  tile: number; ball: number; shower: number; doors: number;
  /** The least energy the scene shows, whatever the detector says; how hard a kick rings the mirror; the hall's own pace on top of the music's. */
  drive: number; ripple: number; pace: number;
  /** The ceiling of small mirror balls that comes down with the second drop. */
  moons: number;
  /** The logo gone from sight: how far it is down through the mirror; how far the mirror ball has rolled over it and taken it in. */
  dip: number; inball: number;
  /** How much of the light that sweeps the letters; how fast an own entrance brings the logo up (0: four beats, 1: one). */
  sweep: number; rush: number;
  /** How far up the walls their light has climbed; the ball's size (these and the depth under the floor go with the chapter's progress). */
  rise: number; ballS: number;
  bloom: number;
}

const BASE: Readonly<Pose> = {
  side: 1, yaw: 0, camH: 1.5, dist: 16, look: 1.7, roll: 0, logoS: 0.6, logoY: 1.9,
  hall: 1, ring: 1, studio: 1, haze: 1, cool: 0, fog: 0.017, chop: 0.03,
  lasers: 1, hunt: 0, lock: 0, slow: 0, split: 0, rays: 0, shafts: 0.5, beads: 0, vortex: 0, heat: 0,
  tile: 0, ball: 0, shower: 0, doors: 0, drive: 0, ripple: 0.5, pace: 0, moons: 0, dip: 0, inball: 0, sweep: 1, rush: 0, rise: 0.5, ballS: 1, bloom: 0.85,
};
const KEYS = Object.keys(BASE) as Array<keyof Pose>;

interface Shot { yaw: number; camH: number; dist: number; look: number; }
/** The groove's shots, one a phrase: the small logo in a big hall. */
const GROOVE: Shot[] = [
  { yaw: 0.0, camH: 1.1, dist: 16.5, look: 1.9 },    // low, down the middle
  { yaw: -0.46, camH: 2.9, dist: 16.0, look: 1.5 },  // from the left, the gates in a row
  { yaw: 0.1, camH: 7.4, dist: 16.5, look: 0.5 },    // from the trusses: the floor and its rings
  { yaw: 0.42, camH: 0.75, dist: 14.5, look: 2.1 },  // down at the mirror, from the right
];
/** The peak's: the mirror ball in the middle of everything. */
const PEAK: Shot[] = [
  { yaw: 0.0, camH: 2.4, dist: 17.5, look: 5.2 },
  { yaw: -0.3, camH: 1.0, dist: 17.0, look: 5.3 },
  { yaw: 0.0, camH: 6.6, dist: 18.5, look: 4.9 },
  { yaw: 0.3, camH: 3.4, dist: 16.8, look: 5.1 },
];
const at4 = function (v: number): number { return ((Math.floor(v) % 4) + 4) % 4; };
/** Comes and goes: from beat `a` to `b` of a chapter it comes, from `c` to `d` it goes, and so again every 64 beats. */
function spell(at: number, a: number, b: number, c: number, d: number): number { const t = ((at % 64) + 64) % 64; return ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c))); }

/** Where the story stands: the chapter's own picture, before any glide. `v` picks the phrase's shot. */
export function poseFor(s: Readonly<Story>, v: number, out: Pose): Pose {
  Object.assign(out, BASE);
  const b = s.beatsIn, p = s.p;
  const again = Math.min(2, Math.max(0, s.drops - (s.chapter === 'drop' || s.chapter === 'peak' ? 1 : 0))); // how many drops came before
  switch (s.chapter) {
    case 'intro': {
      // the hall only shows itself towards the end
      const dawn = ease((p - 0.55) / 0.45);
      out.yaw = -0.3 + 0.12 * Math.sin(b * Math.PI / 64); out.camH = 1.25; out.dist = 15; out.look = 1.75; out.logoS = 0.56; out.logoY = 1.8;
      out.hall = 0.22 * dawn; out.ring = 0.3 * dawn; out.studio = 0.008 + 0.05 * ease((b - 5) / 4) + 0.2 * dawn; out.haze = 0.22 + 0.3 * dawn;
      // (one alone for a while, also in a short intro)
      out.hunt = 1 + ease(Math.min((p - 0.4) / 0.1, (b - 9.5) / 2)) + ease(Math.min((p - 0.7) / 0.1, (b - 12.5) / 2));
      out.lasers = 0.25 * ease((p - 0.8) / 0.2); out.split = 1;
      out.shafts = 0.05 + 0.2 * dawn; out.chop = 0.02; out.drive = 0.35; out.ripple = 0.35; out.bloom = 0.95;
      break;
    }
    case 'groove': {
      const g = GROOVE[at4(v)];
      out.yaw = g.yaw; out.camH = g.camH; out.dist = g.dist; out.look = g.look; out.haze = 0.8;
      // it fills as it goes on: the light climbs the walls, more lasers come in, the logo comes nearer
      out.dist = g.dist * (1.12 - 0.22 * p); out.rise = p; out.hall = 0.72 + 0.4 * p; out.lasers = 0.6 + 0.5 * p; out.ring = 0.55 + 0.3 * p;
      // the last phrase of every four is the hall's own: the logo is under the mirror by the phrase line, and up again on the next
      out.dip = spell(b, 43, 48, 59, 64);
      break;
    }
    case 'breakdown': {
      // we sink for as long as it lasts: from close under the surface, on the left of the logo, down to the lamps of
      // the trusses, on its right; and slowly floating all the way
      out.side = -1; out.yaw = -0.5 + p + 0.07 * Math.sin(b * Math.PI / 56 + 0.4); out.camH = 2.4 + 5.2 * p + 0.45 * Math.sin(b * Math.PI / 40);
      out.dist = 16.4 - 3.2 * p + 0.5 * Math.cos(b * Math.PI / 72); out.look = 1.5 + 6.0 * p + 0.25 * Math.sin(b * Math.PI / 48);
      out.roll = 0.035 * Math.sin(b * Math.PI / 32); out.logoS = 0.62; out.logoY = 1.9 + 4.6 * p;
      out.hall = 0.3 + 0.3 * p; out.ring = 0.12 + 0.12 * p; out.studio = 0.95; out.haze = 0.95; out.cool = 1; out.rise = 0.5; out.fog = 0.026; out.chop = 0.55;
      out.lasers = 0; out.shafts = 1.7; out.beads = 0.35 + 0.65 * Math.min(1, p * 1.3); out.ball = again ? 0.40 + 0.12 * p : 0; out.drive = 0.1; out.ripple = 0.3; out.bloom = 1.0;
      break;
    }
    case 'build': {
      // and up again: at its end we are right under the surface
      const e = p * p, r = ease(p);
      out.side = -1; out.yaw = 0.3 * Math.sin(b * Math.PI / 32); out.camH = 7.4 - 5.0 * r; out.dist = 14.4 - 3.4 * e; out.look = 7.2 - 4.9 * r; out.roll = 0.03 * Math.sin(b * Math.PI / 8) * p;
      out.logoS = 0.62; out.logoY = 6.3 - 3.85 * r;
      out.hall = 0.32 + 0.43 * e; out.ring = 0.15 + 0.5 * e; out.studio = 0.95; out.haze = 0.95 - 0.15 * e; out.cool = 1 - 0.65 * e; out.fog = 0.024; out.chop = 0.5 + 0.9 * e;
      out.lasers = 0; out.lock = 1 + (NB - 1) * Math.min(1, p * 1.04); out.split = 1 + 4 * p; out.shafts = 0.7 - 0.5 * p; out.beads = 1; out.ball = again ? 0.5 + 0.5 * e : 0; out.vortex = p; out.heat = e;
      out.drive = 0.3 + 0.6 * p; out.ripple = 0.4 + 0.5 * p; out.pace = 0.2 + 1.4 * e; out.bloom = 0.95 - 0.2 * e;
      break;
    }
    case 'drop': {
      // the hit; then its picture unfolds: the letters turn to mirror tiles and the ball comes together behind them
      out.camH = 2.3; out.dist = 13.4 + 1.2 * ease(b / 16); out.look = 3.2; out.logoS = 1.4; out.logoY = 3.5;
      out.hall = 1.05; out.ring = 1.0; out.haze = 0.55; out.chop = 0.04 + 0.5 * Math.exp(-b / 3);
      out.rays = 1; out.rise = 1; out.ballS = 0.84; out.tile = ease((b - 5) / 5); out.ball = ease((b - 6) / 9); out.shower = ease((b - 1) / 2); out.shafts = 0.3; out.moons = again ? out.ball : 0; out.sweep = 0.4; out.rush = 1;
      out.drive = 1; out.ripple = 1; out.pace = 0.5 + 0.3 * again; out.bloom = 0.42 + 0.2 * ease(b / 7);
      break;
    }
    case 'peak': {
      const g = PEAK[at4(v)];
      out.yaw = g.yaw; out.camH = g.camH; out.dist = g.dist; out.look = g.look; out.logoS = 1.4; out.logoY = 4.6;
      out.hall = 1.05; out.ring = 0.9; out.haze = 0.5; out.rays = 1; out.tile = 1; out.ball = 1; out.shower = 1; out.doors = 1; out.shafts = 0.25; out.moons = again ? 1 : 0;
      out.lasers = 0.45; out.drive = 0.55; out.ripple = 0.8; out.bloom = 0.62;
      // the ball grows until it fills the hall, and the logo comes nearer with it
      out.rise = 1; out.ballS = 0.84 + 0.34 * p; out.dist = g.dist * (1.05 - 0.09 * p);
      out.pace = again ? 1 : 0;      // (one gate a bar; two of them from the second drop on)
      out.inball = spell(b, 24, 32, 40, 48);   // (two bars over, two bars in it, two bars back)
      break;
    }
    case 'outro': {
      const k = 1 - Math.exp(-b / 24);
      out.yaw = 0.24 * Math.sin(b * Math.PI / 96); out.camH = 2.1 - 0.5 * k; out.dist = 14.5; out.look = 0.6; out.logoS = 0.74; out.logoY = 0.34;
      out.hall = 0.5 - 0.28 * k; out.ring = 0.6 - 0.2 * k; out.studio = 0.8; out.haze = 0.8; out.cool = 0.35 * k; out.chop = 0.05;
      out.lasers = 0.6 - 0.2 * k; out.slow = 1; out.shafts = 0.5; out.drive = 0.4; out.ripple = 1.3; out.bloom = 0.95;
      break;
    }
  }
  return out;
}

/** How far the logo goes down in its own exit, from where the story has it: all of it goes under, the ball too. */
export function sinkDepth(p: Readonly<Pose>): number {
  return p.logoY * Math.min(1, Math.abs(p.side)) + Math.max(REACH, (BALL_R * p.ballS + BALL_UP) * Math.min(1, p.ball * 3)) * p.logoS + 0.3;
}

/** The beats a chapter takes to come in; the drop comes up through the floor inside its first beat. */
const GLIDE: { [c in Chapter]: number } = { intro: 4, groove: 5, breakdown: 8, build: 4, drop: 0.7, peak: 4, outro: 8 };
/** The beats from one shot to the next inside a chapter, and those a cue into the middle of one takes. */
const CUT_BEATS = 5, CUE_BEATS = 3;
/** How much of the picture before is left x of the way through a glide: quick off the mark on a drop, gentle elsewhere. */
export function left(x: number, drop: boolean): number { return x >= 1 ? 0 : drop ? Math.pow(1 - x, 3) : 1 - ease(x); }

// ---------------------------------------------------------------------------
// The world, as functions of a ray: sky, ring, studio lights, floor, gates, walls, lasers. Shared by the sky dome,
// the floor and the chrome's reflections. It is always the hall over the floor: under the floor the picture is the
// same one, turned over.
export const WORLD = /* glsl */ `
#define NB ${NB}
#define NG ${NG}
#define NS ${NS}
const float FLOOR_Y = ${f(FLOOR_Y)};
const float GATE_SP = ${f(GATE_SP)};
const float GATE_W = ${f(GATE_W)};
const float GATE_H = ${f(GATE_H)};
const float GATE_NEAR = ${f(GATE_NEAR)};
const float GATE_FAR = ${f(GATE_FAR)};
const float FIN_X = ${f(FIN_X)};
const float WALL_X = ${f(WALL_X)};
const float HALL_H = ${f(HALL_H)};
const float RING_Z = ${f(RING_Z)};
const float RING_Y = ${f(RING_Y)};
const float RING_R = ${f(RING_R)};
const float RING_DASHES = ${f(RING_DASHES)};
const float RING_TICKS = ${f(RING_TICKS)};
const float SHAFT_CELLS = ${f(SHAFT_CELLS)};
const float BALL_CELLS = ${f(BALL_CELLS)};
const float LOGO_HD = ${f(DEPTH / 2 + 0.07)};   // half the logo's depth, bevel included (logo space)
uniform vec2 uPx;                    // the size in pixels of the picture being drawn (the mirror's is smaller)
uniform float uFoot;                 // what is made as wide as a pixel is made this much of it: 1, but in the mirror's picture as the surface clears a pixel of the page
uniform vec3 uR0, uR1, uR2;          // routed palette: ring, lasers, gates/floor
uniform vec4 uLv;                    // how much light: hall (gates, floor lines, fins), ring, studio, haze
uniform vec3 uAir;                   // how thick the air is; the wave of light that runs down the hall on the beat; how far up the walls the light has climbed
uniform float uGateTravel, uGateShape, uRingShape, uRingShapeB, uRingMorph, uRingSpin, uRingPulse, uGateFlash;
uniform vec2 uSweep, uSweepAmt;      // light sweeps behind the camera: bar sweep, slow sweep
uniform vec4 uBeamA[NB];             // origin.xyz, brightness
uniform vec4 uBeamB[NB];             // direction.xyz, colour (0..1: lasers to ring colour)
uniform vec3 uBeamL[NB];             // the way to its end or to the point it strikes; how hard it strikes; how far it is drawn
uniform vec4 uSpotA[NS];             // apex.xyz, cos(half angle)
uniform vec4 uSpotB[NS];             // axis.xyz, brightness
uniform mat4 uLogoInv;               // world to logo space
uniform float uLogoS;                // the logo's scale
// its own exit and entrance, through the mirror: the seam where the chrome cuts the floor, the ripples' radius,
// their brightness. All 0 while it simply plays (and every use of it sits behind a test of its own amount).
uniform vec4 uSink;
uniform vec3 uLampP[3];              // the mirror ball's lamps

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

vec3 hazeCol() { return (uR2 * 0.55 + uR0 * 0.45) * 0.03 * uLv.w; }
float fogAmt(float dist) { return 1.0 - exp(-dist * uAir.x); }

// ---- What comes round on a clock that wraps: its size, its light and its place, as plain functions, so that a test can
// ---- ask them on both sides of the wrap (test/chrome-wrap.test.ts turns this text into its own functions).
// a floating bead, ph of its way up: its size (z: its own number) and its height over the surface (pull: into the build's orbit)
float beadSize(float ph, float z) { return mix(0.06, 0.62, pow(z, 3.5)) * smoothstep(0.0, 0.06, ph) * (1.0 - smoothstep(0.90, 1.0, ph)); }
float beadY(float ph, float from, float logo, float pull) { return mix(from * (1.0 - ph) + 0.05, logo + (from * (1.0 - ph) + 0.05 - from * 0.5) * 0.45, pull * 0.6); }
// the two giants: they melt all the way into the surface
float giantSize(float ph) { return 1.15 * smoothstep(0.0, 0.05, ph) * (1.0 - smoothstep(0.95, 1.0, ph)); }
float giantY(float ph, float from) { return (from + 2.6) * (1.0 - ph) - 1.6; }
// how tall the fins and the trusses stand at this z
float hallGrow(float z) { return smoothstep(GATE_FAR, GATE_FAR + 22.0, z); }
// dust near a side of its box (u: -0.5..0.5 across it)
float dustEdge(float u) { return 1.0 - smoothstep(0.42, 0.5, abs(u)); }
// a falling spark, t seconds into its life
float sparkFade(float t, float life) { return smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(1.5, life, t)); }
// the wave of light, at phase f of the beat
float waveLine(float z, float f) { return exp(-pow(abs(z - mix(-92.0, 40.0, f)) / 7.0, 2.0)); }
// a small ball under the ceiling
float moonSize(float z) { return 1.35 * smoothstep(GATE_FAR + 4.0, GATE_FAR + 30.0, z); }

float gateZ(float k) { return GATE_FAR + mod(k * GATE_SP + uGateTravel, GATE_SP * float(NG)); }
// Gates come out of the haze far away and are gone before they reach the camera
float gateFade(float z) { return smoothstep(GATE_FAR, GATE_FAR + 26.0, z) * (1.0 - smoothstep(GATE_NEAR - 8.0, GATE_NEAR - 1.0, z)); }
// Brightness of a gate: flares as it passes the logo, punches on the kick
float gateGlow(float z) { return (0.22 + 1.0 * exp(-z * z * 0.05) + uGateFlash) * uLv.x; }
// On every beat a wave of light runs down the hall from the ring to the camera (0..1 at this z)
float wave(float z) { return waveLine(z, uPhase) * uAir.y; }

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
  return mix(rect, arch, smoothstep(1.0, 2.0, uGateShape));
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
  // (a ring as white as the letters before it would eat them: a pale hue gives way to the gates')
  float pale = min(uR0.r, min(uR0.g, uR0.b));
  vec3 hue = mix(uR0, uR2, pale * 0.7) * (1.0 - 0.35 * pale);
  // main ring: hot core, wide glow
  float d0 = polyD(q, RING_R);
  float w0 = 0.16 + px;
  c += hue * (exp(-d0 * d0 / (w0 * w0)) * 2.4 * (0.16 / w0) + exp(-abs(d0) * 0.5) * 0.07) * pulse;
  // outer dashed ring, spinning
  float d1 = abs(polyD(q, RING_R + 2.0));
  float dash = smoothstep(0.35, 0.55, abs(fract(ang / TAU * RING_DASHES + uRingSpin) - 0.5) * 2.0);
  c += uR2 * exp(-d1 * d1 / ((0.09 + px) * (0.09 + px))) * dash * 1.6 * (0.6 + 0.6 * uRingPulse);
  // inner thin ring with ticks
  float d2 = abs(polyD(q, RING_R - 1.7));
  float ticks = smoothstep(0.82, 0.9, abs(fract(ang / TAU * RING_TICKS - uRingSpin * 0.5) - 0.5) * 2.0);
  c += uR1 * exp(-d2 * d2 / ((0.06 + px) * (0.06 + px))) * (0.3 + ticks * 1.2);
  // portal haze inside the ring
  c += mix(uR0, uR1, 0.5) * 0.02 * smoothstep(RING_R + 1.0, 0.0, r) * (0.6 + 0.4 * vnoise(q * 0.18 + uTime * 0.05));
  // the emitter at the centre, where the lasers come from
  c += uR1 * exp(-r * r * 0.5) * 0.8 + uR0 * exp(-r * 0.4) * 0.07;
  return c * uLv.y;
}

// Studio lights behind the camera: only ever seen in the chrome.
float gStudio = 1.0;                 // how much of them this shader's chrome shows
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
  return c * uLv.z * gStudio;
}

// withRing: the chrome's reflections add the backdrop here; on screen it is drawn on its own planes.
vec3 skyEnv(vec3 ro, vec3 rd, float rough, float withRing) {
  float h = rd.y;
  // the hall is open only at its far end: there the haze glows down to the horizon and a line of light lies on it;
  // to the sides the walls stand before it
  float end = exp(-sq(rd.x / max(-rd.z, 0.05)) * 26.0) * step(rd.z, 0.0);
  vec3 c = hazeCol() * (exp(-max(h, 0.0) * 7.0) * (0.15 + 0.85 * end) + 0.12);
  c += mix(uR2, uR0, 0.4) * 0.22 * exp(-abs(h) * (140.0 / (1.0 + rough * 12.0))) * uLv.x * (0.03 + 0.97 * end);
  // drifting clouds of haze, lit in the palette
  vec2 sp = vec2(atan2s(rd.x, -rd.z) * 1.6, h * 4.0);
  float n = fbm(sp * 1.4 + vec2(uTime * 0.012, 0.0));
  float n2 = fbm(sp * 3.1 - vec2(uTime * 0.02, 0.0) + n);
  // clouds and pinpoints are laid out by angle, whose cut runs straight behind the camera: they are
  // gone before it (rd.z over 0.35), so no pattern ever meets the cut
  float front = 1.0 - smoothstep(-0.1, 0.35, rd.z);
  c += mix(uR0, uR2, n2) * 0.07 * uLv.w * smoothstep(0.35, 0.85, n) * smoothstep(-0.02, 0.25, h) * exp(-max(h, 0.0) * 1.5) * front;
  if (withRing > 0.5) c += backdrop(ro, rd, rough);
  c += studio(rd, rough);
  return c;
}

// What the floor gives off at p (no reflection): grid, pools of light.
vec3 floorEmit(vec3 p, float px) {
  vec3 c = vec3(0.0);
  // the grid scrolls with the hall
  vec2 g = vec2(p.x * 0.5, (p.z - uGateTravel) * 0.5);
  vec2 l = abs(fract(g - 0.5) - 0.5) / max(vec2(px * 0.5), vec2(1e-4));
  float line = 1.0 - min(min(l.x, l.y), 1.0);
  float lineFade = 1.0 - smoothstep(0.15, 0.6, px);
  float runway = 0.35 + 0.65 * exp(-p.x * p.x * 0.004);
  float gridFade = exp(-length(p.xz) * 0.035);
  float wv = wave(p.z);
  c += uR2 * line * lineFade * (0.05 + 0.10 * wv) * runway * gridFade;
  // a brighter seam every 4 cells, with lights running along it
  vec2 g4 = g * 0.25;
  vec2 l4 = abs(fract(g4 - 0.5) - 0.5) / max(vec2(px * 0.125), vec2(1e-4));
  float run = pow(max(0.0, 0.5 + 0.5 * sin(g.y * PI * 0.5 + uTime * 3.0)), 6.0);
  c += uR1 * (1.0 - min(l4.x, 1.0)) * lineFade * (0.03 + 0.4 * run + 0.5 * wv) * runway * gridFade;
  // where the gates stand on the floor
  for (int k = 0; k < NG; k++) {
    float z = gateZ(float(k));
    vec2 dd = vec2(abs(p.x) - GATE_W, p.z - z);
    c += uR2 * exp(-dot(dd, dd) * 1.2) * gateFade(z) * (0.22 + 1.0 * exp(-z * z * 0.05) + uGateFlash) * 0.2;
  }
  c *= uLv.x;
  // its own move: three thin ripples run out across the mirror from where the chrome goes through it; each
  // comes out from under the logo (faded in from radius 0, never born at full size) and thins out as it goes
  if (uSink.z > 0.0) {
    float r = length(vec2(p.x * 0.55, p.z)), w = 0.1 + px;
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
  return c;
}

// The walls behind the fins, and the strips of light on the fins' edges, as a ray meets them (for reflections).
float finGlow(float z, float y) { return (0.10 + 1.5 * wave(z) + 0.6 * uGateFlash) * exp(-y * mix(0.75, 0.05, uAir.z)) * gateFade(z) * uLv.x; }
vec3 wallsAlong(vec3 p, vec3 rd, float tMax, float rough) {
  float ax = abs(rd.x);
  if (ax < 1e-3) return vec3(0.0);
  float t = (FIN_X - p.x * sign(rd.x)) / ax;
  if (t <= 0.0 || t > tMax) return vec3(0.0);
  vec3 h = p + rd * t;
  float y = h.y - FLOOR_Y;
  if (y > HALL_H || y < 0.0) return vec3(0.0);
  float d = abs(fract((h.z - uGateTravel) / 6.0) - 0.5) * 6.0, w = 0.07 + rough * t * 0.25 + t * 0.003;
  return mix(uR1, uR2, 0.4) * exp(-d * d / (w * w)) * (0.07 / w) * 2.2 * finGlow(h.z, y);
}

// What a small flat mirror of the ball throws at us besides the hall itself: the ball's lamps (a wide patch of lit
// tiles that the uneven tiles break up, and here and there one that flashes straight into the lens) and the room's
// many small lights. h: the tile's own number.
vec3 tileLight(vec3 p, vec3 rd, float h) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float d = max(dot(rd, normalize(uLampP[i] - p)), 0.0);
    float d2 = d * d, d8 = d2 * d2 * d2 * d2;
    c += mix(i == 2 ? uR1 : uR0, vec3(1.0), 0.35) * ((i == 2 ? 0.14 : 0.85) * d8 * d2 + pow(d, 260.0) * (i == 2 ? 0.5 : 2.4));
  }
  float up = rd.y * 0.5 + 0.5;
  c += mix(uR2, uR0, up) * (0.05 + 0.16 * up * up) * (0.4 + 0.6 * uBeat);
  vec2 g = vec2(atan2s(rd.x, rd.z) * 5.0, rd.y * 9.0), id = floor(g);
  float s = hash21(id + 40.0);
  vec2 q = fract(g) - 0.5;
  c += (s < 0.5 ? uR0 : uR1) * step(0.62, s) * exp(-dot(q, q) * 14.0) * 1.1;
  return c * (0.35 + 0.65 * h) * (0.25 + 0.75 * uLv.x);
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
    if (s <= 0.0 || s > tMax || u <= 0.0 || u > uBeamL[i].x) continue;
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
  c += wallsAlong(p, rd, tF, rough);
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
uniform float uInMirror, uThrough;   // 1 while the picture the floor mirrors is drawn; how far the surface has cleared (1 as the camera goes through it)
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
float auraOf(vec3 ro, vec3 rd) {
  vec3 o = (uLogoInv * vec4(ro, 1.0)).xyz;
  vec3 d = mat3(uLogoInv) * rd;
  if (abs(d.z) < 1e-4) return 0.0;
  float t = -o.z / d.z;
  if (t <= 0.0) return 0.0;
  // a soft halo in the letters' own shape, gone half a unit out
  return 1.0 - smoothstep(-0.05, 0.55, logoDist((o + d * t).xy));
}
float logoAura(vec3 ro, vec3 rd) {
  float a = auraOf(ro, rd);
  // (in the floor's mirror, as the surface clears: that of the half past it, which is there turned over)
  if (uInMirror * uThrough > 0.0) a = mix(a, auraOf(vec3(ro.x, 2.0 * FLOOR_Y - ro.y, ro.z), vec3(rd.x, -rd.y, rd.z)), uThrough);
  return a;
}
// The logo as other chrome sees it: its letters, lit, where the ray meets their plane.
vec3 logoSeen(vec3 ro, vec3 rd) {
  vec3 o = (uLogoInv * vec4(ro, 1.0)).xyz;
  vec3 d = mat3(uLogoInv) * rd;
  if (abs(d.z) < 1e-4) return vec3(0.0);
  float t = -o.z / d.z;
  if (t <= 0.0) return vec3(0.0);
  float s = logoDist((o + d * t).xy);
  return mix(uR0, vec3(1.0), 0.6) * (smoothstep(0.03, -0.03, s) * 0.35 + smoothstep(0.05, 0.0, abs(s + 0.05)) * 0.6) * (0.15 + 0.85 * uLv.z);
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
  // below the horizon there is only the floor: past its far edge, the colour of its own fog
  vec3 c = rd.y >= 0.0 ? skyEnv(cameraPosition, rd, 0.0, 0.0) * (1.0 - 0.7 * logoAura(cameraPosition, rd)) : hazeCol() * 1.12;
  gl_FragColor = vec4(c, 1.0);
}`;

// The backdrop ring on its own plane at z = RING_Z, so it stands ON the floor: cut where the floor is,
// not at the camera's eye line.
const RING_VS = /* glsl */ `
varying vec3 vW;
void main() {
  vec3 p = vec3(position.x * (RING_R + 9.0), RING_Y + position.y * (RING_R + 9.0), RING_Z);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const RING_FS = /* glsl */ `
varying vec3 vW;
void main() {
  if (vW.y < FLOOR_Y) discard;
  vec3 rd = normalize(vW - cameraPosition);
  gl_FragColor = vec4(backdrop(cameraPosition, rd, 0.0) * (1.0 - 0.7 * logoAura(cameraPosition, rd)), 1.0);
}`;

// The floor: a black mirror that can ripple. What it mirrors is in uRefl, the hall drawn from under it (update()):
// a pixel of the floor finds its reflection at its own place there, moved by the slope of the ripples.
const FLOOR_FS = /* glsl */ `
uniform float uDrowned;              // the word is under the mirror, by the story: how far its light comes up
#define NRIP ${NRIP}
uniform sampler2D uRefl;
uniform float uReflLod;              // the level of it that is as sharp as at half size (see mirror())
uniform vec4 uRip[NRIP];             // x, z, age in seconds, strength
uniform float uChop, uSide;          // how restless the surface is; 1, or -1 under the floor
// (as the camera goes through it, uThrough 1, it is a perfect mirror, so the two halves of the picture are alike and can change places)
varying vec3 vW;
void main() {
  vec3 p = vW;
  vec3 v = cameraPosition - p;
  float dist = max(length(v), 1e-4);
  v /= dist;
  // tiles: some polished, some a little duller, seams between them (gone where the surface moves like a liquid)
  float liquid = smoothstep(0.1, 0.4, uChop);
  vec2 tile = mod(floor(p.xz / 4.0 + vec2(0.0, -uGateTravel / 4.0)), 64.0);
  float th = hash21(tile);
  vec2 tf = abs(fract(vec2(p.x, p.z - uGateTravel) / 4.0) - 0.5);
  float seam = smoothstep(0.497, 0.4995, max(tf.x, tf.y)) * (1.0 - liquid);
  float gloss = mix(0.8 + 0.2 * th, 1.0, liquid);
  vec2 fw = fwidth(p.xz);
  float px = max(fw.x, fw.y);
  // the slope of the surface: a slow swell, and the rings of the kicks and of what falls in
  vec2 n = vec2(0.0);
  float far = exp(-dist * 0.035), t = uTime;
  n += vec2(0.8, 0.6) * cos(dot(p.xz, vec2(0.8, 0.6)) * 0.9 + t * 0.9);
  n += vec2(-0.6, 0.8) * cos(dot(p.xz, vec2(-0.6, 0.8)) * 1.4 - t * 1.1) * 0.8;
  n += vec2(0.28, -0.96) * cos(dot(p.xz, vec2(0.28, -0.96)) * 2.3 + t * 1.6 + n.x) * 0.6;
  n += vec2(-0.96, -0.28) * cos(dot(p.xz, vec2(-0.96, -0.28)) * 3.7 - t * 2.1 + n.y) * 0.45;
  n *= uChop * 0.16 * far * (1.0 - uThrough);
  float crest = 0.0;
  for (int i = 0; i < NRIP; i++) {
    vec4 r = uRip[i];
    if (r.w < 0.002) continue;
    vec2 e = (p.xz - r.xy) * vec2(0.72, 1.0);
    float rr = length(e), w = 0.45 + r.z * 0.5 + px, x = (rr - 0.6 - r.z * 8.5) / w;
    float env = r.w * exp(-x * x) * exp(-r.z * 0.9) * exp(-dist * 0.03);
    n += e / max(rr, 1e-3) * env * sin(clamp(x, -3.0, 3.0) * 4.0) * 0.30 * (1.0 - uThrough);
    crest += env * (0.5 + 0.5 * cos(clamp(x, -3.0, 3.0) * 4.0));
  }
  // ---- what it mirrors
  float fres = pow(1.0 - clamp(v.y, 0.0, 1.0), 4.0);
  float refl = mix(mix(0.42, 1.0, fres) * gloss * (1.0 - seam * 0.7), 1.0, uThrough);
  vec3 nv = mat3(viewMatrix) * vec3(n.x, 0.0, n.y);
  vec2 uv = gl_FragCoord.xy / uPx + nv.xy * vec2(0.22, 0.30 * uSide) * (1.0 - 0.6 * fres);
  float rough = ((1.0 - gloss) * 3.0 + clamp(length(n) * 2.0, 0.0, 1.6)) * (1.0 - uThrough);
  vec3 m = vec3(0.0);
  for (int i = 0; i < 3; i++) m += textureLod(uRefl, clamp(uv + vec2(0.0, (float(i) - 1.0) * 0.0016 * (1.0 + rough) * (1.0 - uThrough)), 0.001, 0.999), rough + uReflLod).rgb;
  m = min(m / 3.0, vec3(12.0));
  vec3 em = floorEmit(p, px) * (1.0 - liquid * 0.45);
  if (uSink.x > 0.0) {
    // its own move: where the chrome goes through the mirror, a hot seam round its cut and a glow on the floor
    // (the floor's point in the logo's own space, against the letters' outline and their depth)
    vec3 o = (uLogoInv * vec4(p, 1.0)).xyz;
    float d = max(max(logoDist(o.xy), abs(o.z) - LOGO_HD), 0.0) * uLogoS;
    em += mix(uR0, vec3(1.0), 0.5) * (exp(-d * d / 0.0025) * 1.3 + exp(-d * 2.8) * 0.3) * uSink.x;
  }
  // light caught on the slopes: the crests of the rings, and under the floor the net of light the swell throws
  em += mix(uR0, uR1, 0.35) * crest * 0.34 * (0.3 + 0.7 * uLv.z);
  if (liquid > 0.0) {
    float net = pow(max(0.0, 1.0 - abs(vnoise(p.xz * 0.55 + n * 5.0 + t * 0.13) - vnoise(p.xz * 0.55 + 31.7 - n * 5.0 - t * 0.11)) * 5.0), 6.0);
    em += mix(uR0, uR2, 0.4) * net * 0.10 * liquid * exp(-dist * 0.05) * uLv.w;
  }
  // drowned, the word still burns: its light comes up through the water where it went down
  if (uDrowned > 0.0) {
    float deep = auraOf(cameraPosition, normalize(vec3(n.x, 0.0, n.y) * 0.25 - v));
    em += mix(uR0, vec3(1.0), 0.35) * deep * deep * uDrowned * (0.17 + 0.09 * uBeat);
  }
  vec3 c = m * refl + (vec3(0.004) + uR2 * 0.002 + em) * (1.0 - uThrough);
  // (as a perfect mirror it has no haze of its own: what it shows has its haze already)
  gl_FragColor = vec4(mix(c, hazeCol() * 1.12, fogAmt(dist) * (1.0 - uThrough)), 1.0);
}`;

// The chrome itself.
const LOGO_VS = /* glsl */ `
uniform float uPast, uThrough;       // (see LOGO_FS)
varying vec3 vW, vN, vO, vON, vTx, vTy;
void main() {
  vO = position;
  vON = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  mat3 m = mat3(modelMatrix);
  vN = m * normal;
  vTx = m * vec3(1.0, 0.0, 0.0);
  vTy = m * vec3(0.0, 1.0, 0.0);
  if (uPast > 0.5) {
    // the half past the surface, turned over at it, as all of the hall is in the floor's mirror: there it stands among
    // the lasers and the beads at its true depth, and the mirror shows it where it is
    w.y = 2.0 * FLOOR_Y - w.y;
    vN.y = -vN.y; vTx.y = -vTx.y; vTy.y = -vTy.y;
  }
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  if (uPast > 0.5 && uThrough <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const LOGO_FS = /* glsl */ `
uniform float uRim, uTile, uHeat, uInBall;   // (uInBall: coming out of the ball the letters are dark, and brighten as they stand before it)
uniform float uMirror;               // in the picture the floor mirrors: how much darker the logo is there
uniform float uPast;                 // 1: this is the half past the surface, drawn in that picture only
uniform float uLogoH;
uniform vec2 uBall;                  // the mirror ball's turn; how much of it is there
uniform vec3 uLightP[3];
uniform vec3 uLightC[3];
varying vec3 vW, vN, vO, vON, vTx, vTy;

void main() {
  // only what is over the floor. In the floor's mirror the surface clears from the waterline on, and as far as it has
  // cleared the half past it is there in place of the mirror image. Every point is one or the other, whole: nothing is
  // half clear, so both keep their true depth
  bool past = uPast > 0.5;
  float up = vW.y - FLOOR_Y;
  if (up < 0.0) discard;
  if (uInMirror > 0.5 && past != (up < uThrough * (1.4 * uLogoS + abs(uLogoH)))) discard;
  vec3 P = vW;
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float capness = smoothstep(0.6, 0.95, abs(vON.z));
  vec3 emit = vec3(0.0);
  float rough = 0.02;
  vec3 tint = vec3(1.0);
  float mirrors = 0.0, tileH = 0.0;    // how much of this point is the ball's tiles; the tile's own number

  if (capness > 0.0) {
    float d = logoDist(vO.xy);
    float e = 0.012;
    vec2 g = vec2(logoDist(vO.xy + vec2(e, 0.0)) - logoDist(vO.xy - vec2(e, 0.0)),
                  logoDist(vO.xy + vec2(0.0, e)) - logoDist(vO.xy - vec2(0.0, e))) / (2.0 * e);
    vec3 tx = normalize(vTx), ty = normalize(vTy);
    if (uTile > 0.0 && vON.z > 0.0) {
      // the letters as windows on a turning mirror ball: its tiles run through them, each a small flat mirror
      vec2 ang = vec2(vO.x / 5.4 + uBall.x, vO.y / 5.4) * (BALL_CELLS / TAU);
      vec2 id = floor(ang), fr = abs(fract(ang) - 0.5);
      vec2 c = (id + 0.5) * (TAU / BALL_CELLS) - vec2(uBall.x, 0.0);
      vec2 cell = vec2(mod(id.x, BALL_CELLS), id.y + 32.0);
      float h1 = hash21(cell), h2 = hash21(cell + 17.3);
      vec2 tn = sin(c) * vec2(0.62, 1.0) + (vec2(h1, h2) - 0.5) * 0.30;
      vec3 nt = normalize(N + tx * tn.x + ty * tn.y);
      vec2 aa = fwidth(ang) * uFoot;
      float grout = smoothstep(0.44, 0.44 + max(aa.x, aa.y) + 0.03, max(fr.x, fr.y));
      N = normalize(mix(N, nt, uTile * capness));
      tint *= 1.0 - 0.8 * grout * uTile;
      mirrors = uTile * capness * (1.0 - 0.85 * grout) * smoothstep(-0.02, -0.07, d);
      tileH = hash21(cell + 5.1);
    }
    // a rounded, pillowed face: the normal leans outwards near the edges
    float lean = smoothstep(mix(-0.2, -0.07, uTile), 0.0, d) * 0.9;
    // fine brushing across the face
    float brush = (vnoise(vec2(vO.x * 2.0, vO.y * 160.0)) - 0.5) * (1.0 - uTile);
    vec3 nn = N + (tx * g.x + ty * g.y) * lean * capness + ty * brush * 0.035 * capness;
    N = normalize(nn);
    // an engraved line inset from the outline, with light in it
    float inset = d + 0.085;
    float groove = exp(-inset * inset / 0.00006);
    tint *= 1.0 - groove * 0.45 * capness;
    float inlay = exp(-inset * inset / 0.000012) * capness;
    float chase = 0.55 + 0.45 * sin(vO.x * 1.4 - uTime * 2.4);
    emit += mix(uR1, uR0, 0.35) * inlay * (0.22 + 0.45 * uBeat + 0.4 * uDrop + 1.6 * uHeat) * chase * uLv.z;
    // the outline itself, lit through the tiles so that the letters read on the ball
    emit += mix(uR0, vec3(1.0), 0.4) * smoothstep(0.065, 0.04, -d) * capness * uTile * (0.55 + 0.5 * uBeat);
    rough = mix(0.02, 0.06, groove);
  }
  float side = 1.0 - capness;
  if (side > 0.0) {
    // the side walls: darker, rougher metal with a lit strip running round the middle
    float z = vO.z;
    float strip = exp(-z * z / 0.0009);
    float halo = exp(-abs(z) * 9.0) * 0.25;
    float run = 0.6 + 0.4 * sin((vO.x + vO.y) * 0.9 - uTime * 3.0);
    emit += mix(uR1, uR2, 0.4) * (strip * (1.1 + 1.3 * uBeat + 1.2 * uDrop + 2.5 * uHeat) * run + halo * (0.3 + 0.5 * uBeat + 1.5 * uHeat)) * side * uLv.z;
    tint *= mix(1.0, 0.55, side);
    rough = mix(rough, 0.12, side);
    // faint machined lines along the depth
    tint *= 1.0 - 0.25 * side * smoothstep(0.7, 1.0, sin(z * 90.0));
  }

  vec3 R = reflect(-V, N);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  vec3 F0 = mix(vec3(0.92), vec3(0.92) * mix(vec3(1.0), uR0, 0.18), 0.6);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  // widen the reflection by its footprint on screen, so thin lights do not sparkle
  vec3 tw = traceWorld(P, R, rough + min(length(fwidth(R)) * uFoot, 0.5) * 0.6 * (1.0 - 0.8 * uTile));
  vec3 col = tw * F * tint;
  if (mirrors > 0.0) col = mix(col, col * 0.55 + tileLight(P, R, tileH) * 0.75, mirrors);

  // coloured lights moving round the logo
  for (int i = 0; i < 3; i++) {
    vec3 L = uLightP[i] - P;
    float dl = length(L);
    L /= max(dl, 1e-4);
    vec3 H = L + V;
    H /= max(length(H), 1e-5);
    float nh = max(dot(N, H), 0.0);
    float att = 30.0 / (1.0 + dl * dl);
    col += uLightC[i] * (pow(nh, 400.0) * 6.0 + pow(nh, 40.0) * 0.4) * att * tint * uLv.z;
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
  // where a laser strikes the chrome: a white-hot point, its light on the metal round it, the edges near it lit
  for (int i = 0; i < NB; i++) {
    float hit = uBeamL[i].y * uBeamA[i].w;
    if (hit < 0.01) continue;
    vec3 e = P - (uBeamA[i].xyz + uBeamB[i].xyz * uBeamL[i].x);
    float d2 = dot(e, e) / max(uLogoS * uLogoS, 1e-3);
    vec3 bc = mix(uR1, uR0, uBeamB[i].w);
    float lit = 0.35 + 0.65 * max(dot(N, -uBeamB[i].xyz), 0.0) + 1.2 * pow(1.0 - ndv, 2.0);
    col += (mix(bc, vec3(1.0), 0.7) * exp(-d2 * 90.0) * 2.6 + bc * (exp(-d2 * 9.0) * 0.55 + 0.10 / (1.0 + d2 * 5.0)) * lit) * hit;
  }
  // rim light on the beat
  float rim = pow(1.0 - ndv, 3.0);
  col += mix(uR0, uR1, 0.5) * rim * (0.1 + uRim) * 0.6 * uLv.z;
  // the build heats it from within
  col += mix(uR1, uR0, 0.6) * uHeat * (0.10 + 0.9 * rim);
  // its own move: the metal is hot where it cuts the mirror (its reflection meets it there at a seam of light)
  if (uSink.x > 0.0) emit += mix(uR0, vec3(1.0), 0.5) * exp(-sq((vW.y - FLOOR_Y) / 0.07)) * 1.4 * uSink.x;
  col += emit;
  gl_FragColor = vec4(min(col, vec3(24.0)) * (past ? 1.0 : 1.0 - uMirror) * (1.0 - 0.72 * uInBall), 1.0);
}`;

// Gates: one quad per gate, drawn as glowing outlines with lamps, and shutters of light that slam open on the bar.
const GATE_VS = /* glsl */ `
attribute float aGate;
varying vec2 vQ;
varying float vZ, vK;
varying vec3 vW;
void main() {
  float z = gateZ(aGate);
  vec3 p = vec3(position.x * (GATE_W + 3.0), FLOOR_Y + (position.y * 0.5 + 0.5) * (GATE_H + 3.0), z);
  vQ = vec2(p.x, p.y - FLOOR_Y);
  vZ = z;
  vK = aGate;
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const GATE_FS = /* glsl */ `
uniform float uBeatIdx, uDoors;
uniform float uDoor[NG];             // how far each gate's shutters stand open: 0 shut, 1 open
varying vec2 vQ;
varying float vZ, vK;
varying vec3 vW;
void main() {
  float fade = gateFade(vZ);
  // no huge glowing slab in front of the lens: its bloom would lie over the whole picture like fog
  fade *= 0.12 + 0.88 * smoothstep(12.0, 30.0, length(cameraPosition - vW));
  fade *= smoothstep(5.0, 11.0, length(cameraPosition - vW));
  // behind the logo, the gates step back
  if (vZ < -1.0) fade *= 1.0 - 0.8 * logoAura(cameraPosition, normalize(vW - cameraPosition));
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
  c += mix(uR0, uR2, 0.3) * lamp * lampOn * (0.5 + 1.6 * uBeat) * (0.6 * uLv.x + 0.4 * gateGlow(vZ));
  // a second, thinner frame just inside
  float d2 = abs(d - 0.9);
  c += uR1 * exp(-d2 * d2 / 0.0025) * 0.4 * gateGlow(vZ) * inside * m;
  // the shutters: slats of light that fill the gate, and slam apart into its posts
  if (uDoors > 0.003) {
    float open = uDoor[int(clamp(vK + 0.5, 0.0, float(NG) - 0.5))];
    float gap = open * GATE_W, ax = abs(vQ.x), pw = fwidth(vQ.y);
    float leaf = smoothstep(gap - 0.02, gap + 0.06, ax) * inside;
    float sy = abs(fract(vQ.y / 0.7) - 0.5) * 0.7, sw = 0.035 + pw;
    float slat = exp(-sy * sy / (sw * sw)) * 0.035 / sw * (0.6 + 0.4 * hash21(vec2(floor(vQ.y / 0.7), vK)));
    float edge = exp(-sq((ax - gap - 0.05) / (0.05 + pw))) * (1.0 - smoothstep(0.9, 1.0, open)) * smoothstep(0.0, 0.08, open);
    float bang = open * (1.0 - open) * 4.0;
    c += (uR2 * slat * (0.5 + 1.6 * bang) + mix(uR0, vec3(1.0), 0.4) * edge * (0.8 + 2.4 * bang)) * leaf * uDoors * uLv.x * (0.4 + 0.6 * smoothstep(-70.0, -20.0, vZ));
  }
  gl_FragColor = vec4(c * fade, 1.0);
}`;

// The fins: tall blades of dark metal along both walls, a strip of light down each one's edge.
const FIN_VS = /* glsl */ `
attribute float aFin;
varying vec3 vW, vN;
varying vec2 vF;                     // from the inner edge outwards; the fin's own number
void main() {
  float side = mod(aFin, 2.0) < 0.5 ? -1.0 : 1.0, k = floor(aFin * 0.5);
  float z = GATE_FAR + mod(k * 6.0 + uGateTravel, GATE_SP * float(NG));
  vec3 p = vec3(side * (FIN_X + (position.x + 0.5) * 2.6), FLOOR_Y + (position.y + 0.5) * (HALL_H + 2.0) * hallGrow(z), z + position.z * 0.5);   // (it grows out of the haze)
  vF = vec2(position.x + 0.5, aFin);
  vN = vec3(normal.x * side, normal.y, normal.z);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FIN_FS = /* glsl */ `
varying vec3 vW, vN;
varying vec2 vF;
void main() {
  float y = vW.y - FLOOR_Y;
  if (y < 0.0) discard;
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  float dist = length(cameraPosition - vW);
  // light from the gates' posts on this side, before and behind it
  float lit = 0.0;
  for (int k = 0; k < NG; k++) {
    float z = gateZ(float(k));
    vec2 L = vec2(sign(vW.x) * GATE_W - vW.x, z - vW.z);
    float d2 = dot(L, L);
    lit += max(dot(N.xz, L), 0.0) / sqrt(max(d2, 1e-4)) / (1.0 + d2 * 0.10) * gateGlow(z) * gateFade(z);
  }
  lit *= 1.0 - smoothstep(GATE_H * 0.5, GATE_H * 1.25, y) * 0.8;
  // plates with seams, bolts, brushed metal
  float px = dist * 0.0012;
  float row = y / 1.75, fy = abs(fract(row) - 0.5) * 1.75;
  float seam = smoothstep(0.03 + px, 0.0, 0.875 - fy) * (1.0 - smoothstep(0.02, 0.1, px));
  float plate = 0.6 + 0.4 * hash21(vec2(floor(row), vF.y));
  float brush = 0.85 + 0.3 * vnoise(vec2(y * 0.7, vF.x * 40.0 + vF.y * 7.0)) * (1.0 - smoothstep(0.02, 0.12, px));
  vec3 c = vec3(0.0035) + uR2 * lit * 0.11 * plate * brush * (1.0 - 0.75 * seam);
  // a sheen on the polished edge that looks at us
  vec3 R = reflect(-V, N);
  c += mix(uR0, uR2, 0.5) * pow(clamp(1.0 - abs(R.y) * 1.6, 0.0, 1.0), 8.0) * 0.02 * uLv.x;
  // the strip of light down its inner edge, in lamps, lit by the wave that runs down the hall on every beat
  float seg = smoothstep(0.42, 0.36, abs(fract(y / 0.42) - 0.5));
  float s = exp(-sq((vF.x - 0.05) / (0.028 + px * 0.5)));
  float front = step(0.5, abs(N.z)) + step(0.5, -N.x * sign(vW.x));
  c += mix(uR1, uR2, 0.4) * s * mix(0.6, seg, 1.0 - smoothstep(0.03, 0.12, px)) * finGlow(vW.z, y) * 1.9 * min(front, 1.0);
  // small steady lights on some plates
  vec2 q = vec2((vF.x - 0.82) * 2.6, (fract(row) - 0.8) * 1.75);
  c += mix(uR0, uR1, hash21(vec2(vF.y, floor(row)))) * exp(-dot(q, q) / 0.0022) * step(0.62, hash21(vec2(floor(row) + 9.0, vF.y))) * 0.8 * uLv.x * step(0.5, N.z);
  gl_FragColor = vec4(mix(hazeCol() * 1.12, c, exp(-dist * uAir.x) * smoothstep(GATE_FAR, GATE_FAR + 26.0, vW.z)), 1.0);
}`;

// The walls behind the fins and the trusses overhead: only what light shows of them.
const WALL_VS = /* glsl */ `
varying vec3 vW;
void main() {
  // one plane in two halves: position.x < 0 is the left wall
  float side = position.z > 0.0 ? 1.0 : -1.0;
  vec3 p = vec3(side * WALL_X, FLOOR_Y + (position.y + 0.5) * (HALL_H + 2.0), mix(GATE_FAR, GATE_NEAR + 2.0, position.x + 0.5));
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const WALL_FS = /* glsl */ `
varying vec3 vW;
void main() {
  float y = vW.y - FLOOR_Y;
  if (y < 0.0) discard;
  float dist = length(cameraPosition - vW), px = dist * 0.0014;
  float lit = 0.0;
  for (int k = 0; k < NG; k++) {
    float z = gateZ(float(k)), dz = z - vW.z;
    lit += gateGlow(z) * gateFade(z) / (1.0 + dz * dz * 0.16);
  }
  // panels between the fins, a grille of slots in the middle of each
  float u = (vW.z - uGateTravel) / 6.0, v = y / 3.5;
  vec2 q = abs(vec2(fract(u) - 0.5, fract(v) - 0.5));
  float panel = smoothstep(0.47, 0.45, max(q.x, q.y));
  float slots = mix(1.0, smoothstep(0.25, 0.32, abs(fract(y / 0.35) - 0.5)), step(q.x, 0.30) * step(q.y, 0.36) * (1.0 - smoothstep(0.05, 0.2, px)));
  float h = hash21(vec2(mod(floor(u), 16.0), floor(v) + sign(vW.x) * 7.0));
  vec3 c = uR2 * lit * 0.035 * panel * slots * (0.55 + 0.45 * h) * (1.0 - smoothstep(6.0, 15.5, y));
  // behind the grille a lamp warms up with the wave
  c += mix(uR1, uR2, 0.5) * wave(vW.z) * exp(-dot(q, q) * 14.0) * slots * panel * 0.10 * uLv.x * step(0.45, h);
  gl_FragColor = vec4(c * exp(-dist * uAir.x) * smoothstep(GATE_FAR, GATE_FAR + 26.0, vW.z), 1.0);
}`;

// Trusses across the hall over every gate: two chords, a lattice between them, lamps hanging under it.
const TRUSS_VS = /* glsl */ `
attribute float aGate;
varying vec3 vW;
varying vec2 vT;
void main() {
  float z = GATE_FAR + mod(aGate * GATE_SP + 6.0 + uGateTravel, GATE_SP * float(NG));
  vec3 p = vec3(position.x * WALL_X * 2.0, FLOOR_Y + HALL_H - 1.0 + position.y * 2.2 * hallGrow(z), z);
  vT = vec2(p.x, position.y * 2.2);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const TRUSS_FS = /* glsl */ `
uniform float uBeatIdx;
varying vec3 vW;
varying vec2 vT;
void main() {
  if (vW.y < FLOOR_Y) discard;
  float dist = length(cameraPosition - vW), px = dist * 0.0012;
  float u = vT.x / 1.3, y = vT.y - 0.35;                     // the lattice is 1.3 high, its lamps hang below
  float fu = abs(fract(u) - 0.5) * 2.0;                       // a zigzag of diagonals
  float dg = abs(y / 0.6 - (fu * 2.0 - 1.0)) * 0.42;
  float chord = min(abs(y - 0.62), abs(y + 0.62));
  float w = 0.05;
  float bar = min(chord - 0.02, abs(y) < 0.62 ? dg : 1e3);
  float in_ = smoothstep(w + px, w - px, bar);
  // moving heads under every third node
  vec2 q = vec2((fract(vT.x / 3.9) - 0.5) * 3.9, vT.y + 0.62);
  float head = max(abs(q.x) - 0.20, abs(q.y) - 0.22);
  float lens = length(q - vec2(0.0, -0.10));
  in_ = max(in_, smoothstep(px, -px, head));
  if (in_ < 0.5) discard;
  float n = floor(vT.x / 3.9);
  float on = mod(n + uBeatIdx, 3.0) < 0.5 ? 1.0 : 0.25;
  float fade = exp(-dist * uAir.x) * smoothstep(GATE_FAR, GATE_FAR + 26.0, vW.z);
  vec3 c = vec3(0.004) + uR2 * (0.03 + 0.12 * exp(-sq((abs(vT.x) - GATE_W) / 4.0))) * (0.35 + uGateFlash + 2.0 * wave(vW.z)) * uLv.x * (0.6 + 0.4 * step(head, 0.0));
  c += mix(uR0, vec3(1.0), 0.3) * smoothstep(0.12, 0.05, lens) * (0.35 + 2.6 * on * uBeat + /* the lamps we sink to in a breakdown */ 6.0 * smoothstep(3.0, 8.0, cameraPosition.y - FLOOR_Y) * (1.0 - uAir.y)) * uLv.x;
  gl_FragColor = vec4(mix(hazeCol() * 1.12, c, fade), 1.0);
}`;

// A beam of light as a thin ribbon that faces the camera, never thinner than about 1.5 pixels: thin beams fade
// instead of flickering. Sets gl_Position and what BEAM_FS reads.
const RIBBON = /* glsl */ `
varying vec2 vUvB;                   // across (in half widths), along (units)
varying vec4 vHue;                   // colour, how much of the core is left
varying vec3 vEnd;                   // fades: at the start, at the end (units; 0: none), seed
varying vec3 vW;
varying float vLen;
varying vec2 vStop;                  // the point it strikes (units along), and how much of it stops there
void ribbon(vec3 o, vec3 d, float len, float hw, vec3 col, float fadeIn, float fadeOut, float seed) {
  vec3 p = o + d * (position.y * 0.5 + 0.5) * len;
  vec3 cr = cross(d, p - cameraPosition);
  vec3 side = cr / max(length(cr), 1e-5);   // a beam aimed straight at the lens has no side
  float distC = length(p - cameraPosition);
  float pxw = distC * 2.0 / (uPx.y * abs(projectionMatrix[1][1])) * uFoot;
  float w = max(hw, pxw * 1.5);
  vHue = vec4(col, hw / w);
  p += side * position.x * w * 4.5;
  vUvB = vec2(position.x * 4.5, (position.y * 0.5 + 0.5) * len);
  vEnd = vec3(fadeIn, fadeOut, seed);
  vLen = len;
  vStop = vec2(1e6, 0.0);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

// Lasers: a hot core and a halo in the haze.
const BEAM_VS = RIBBON + /* glsl */ `
attribute float aBeam;
void main() {
  int i = int(aBeam + 0.5);
  float hit = uBeamL[i].y;
  // a beam fades in off its emitter, so two dozen cores never pile up into one blinding point, and fades out with
  // the distance unless it ends on the chrome
  ribbon(uBeamA[i].xyz, uBeamB[i].xyz, uBeamL[i].z, 0.06, mix(uR1, uR0, uBeamB[i].w) * uBeamA[i].w, mix(3.8, 0.6, hit), 82.0 * (1.0 - hit), uBeamB[i].w * 13.0);
  vStop = vec2(uBeamL[i].x, hit);
}`;

const BEAM_FS = /* glsl */ `
uniform float uGain;
varying vec2 vUvB;
varying vec4 vHue;
varying vec3 vEnd;
varying vec3 vW;
varying float vLen;
varying vec2 vStop;
void main() {
  if (vW.y < FLOOR_Y || vHue.r + vHue.g + vHue.b < 0.002) discard;
  float x = vUvB.x, along = max(vUvB.y, 0.0);
  float core = exp(-x * x * 3.0);
  float halo = exp(-abs(x) * 0.9) * 0.18;
  // haze: the beam is brighter where it passes through denser air
  float haze = 0.55 + 0.45 * vnoise(vec2(along * 0.35 - uTime * 1.5, vEnd.z));
  haze *= 0.72 + 0.56 * vnoise(vec2(along * 1.7 - uTime * 0.7, vEnd.z + 5.0));
  float fade = smoothstep(0.0, vEnd.x, along) * (vEnd.y > 0.0 ? smoothstep(vLen, vLen - vEnd.y, along) : 1.0);
  fade *= smoothstep(1.5, 7.0, length(vW - cameraPosition)) * (along > vStop.x ? 1.0 - vStop.y : 1.0);
  vec3 c = vHue.rgb * (core * 2.5 * vHue.a + halo * haze * 0.35) * fade * haze * uGain;
  // where a beam crosses the letters (behind them or in front) it steps back; one that strikes them does not
  c *= 1.0 - (vEnd.y > 0.0 ? 0.75 : 0.25) * logoAura(cameraPosition, normalize(vW - cameraPosition));
  gl_FragColor = vec4(c, 1.0);
}`;

// The beams the chrome throws back. Ray j comes off laser j % NB where that strikes the logo, mirrored in a facet that
// turns with it, or off tile j of the mirror ball, mirroring one of its lamps (on the drop: straight out of the
// letters). It ends on the hall's floor, walls or trusses, where a spot of light runs over them.
const RAYS = /* glsl */ `
attribute float aRay;
attribute vec3 aDir;                 // a direction all round (the tile's place on the ball)
attribute vec3 aAt;                  // a point on the logo's front (logo space)
#define NW ${NW}.0
attribute vec3 aSeed;
uniform vec4 uRay;                   // how many each laser is split into; the ball's (or the burst's) beams; how far they have fired; burst
uniform float uRayBall;              // 1: they come off the ball or the burst, 0: off the lasers that strike the logo
uniform vec2 uWheel;                 // the wheel's turn, and how far it leans to the audience
uniform mat4 uLogoM;
uniform float uSide;                 // 1, or -1 under the floor
uniform vec4 uBallC;                 // the ball's middle and radius
uniform vec2 uBall;
vec2 turn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x + s * v.y, c * v.y - s * v.x); }
float hallHit(vec3 o, vec3 d, out float face) {
  float ty = d.y < 0.0 ? (FLOOR_Y - o.y) / min(d.y, -1e-4) : (FLOOR_Y + HALL_H - 1.6 - o.y) / max(d.y, 1e-4);
  float tx = (d.x < 0.0 ? -WALL_X - o.x : WALL_X - o.x) / (d.x < 0.0 ? min(d.x, -1e-4) : max(d.x, 1e-4));
  float tz = (d.z < 0.0 ? -70.0 - o.z : 32.0 - o.z) / (d.z < 0.0 ? min(d.z, -1e-4) : max(d.z, 1e-4));
  float t = max(min(ty, min(tx, tz)), 0.0);
  face = t == ty ? 0.0 : t == tx ? 1.0 : 2.0;
  return t;
}
void rayOf(out vec3 o, out vec3 d, out vec3 col, out float wide) {
  wide = 0.0;
  o = vec3(0.0, FLOOR_Y - 5.0, 0.0); d = vec3(0.0, 1.0, 0.0); col = vec3(0.0);
  if (uRayBall > 0.5) {
    // (under the floor the letters are turned over, but a beam keeps its place in the hall as we go through the surface)
    vec3 at_ = (uLogoM * vec4(aAt, 1.0)).xyz;
    at_.y = uLogoM[3].y + (at_.y - uLogoM[3].y) * uSide;
    if (aRay < NW - 0.5) {
      // the wheel: fat beams all round the ball, turning and leaning together
      float an = (aRay + 0.5) / NW * TAU + uWheel.x;
      d = normalize(vec3(cos(an) * 1.25, sin(an), uWheel.y));
      o = mix(uBallC.xyz + d * uBallC.w * 0.97, at_, uRay.w);
      col = (mod(aRay, 2.0) < 0.5 ? uR0 : uR1) * uRay.y * 0.62;
      wide = 1.0;
      return;
    }
    vec3 n = aDir; n.xz = turn(n.xz, uBall.x);
    vec3 o1 = uBallC.xyz + n * uBallC.w;
    int l = int(mod(aRay, 3.0));
    vec3 lamp = l == 0 ? uLampP[0] : l == 1 ? uLampP[1] : uLampP[2];
    vec3 in_ = normalize(o1 - lamp);
    float face = -dot(in_, n);
    vec3 d1 = reflect(in_, n);
    vec3 out_ = normalize(mat3(uLogoM) * vec3(aAt.x * 0.16 + aDir.x * 0.75, aAt.y * 0.5 + aDir.y, aDir.z * 0.55 - 0.45));
    out_.y *= uSide;
    out_.xz = turn(out_.xz, 0.35 * sin(uBall.x * 3.0 + aSeed.x * TAU));
    o = mix(o1, at_, uRay.w);
    d = normalize(mix(d1, out_, uRay.w) + vec3(0.0, 1e-4, 0.0));
    float on = mix(smoothstep(0.02, 0.30, face), 1.0, uRay.w);
    col = (aSeed.y < 0.22 ? mix(uR0, vec3(1.0), 0.35) : aSeed.y < 0.62 ? uR0 : uR1) * on * uRay.y * (0.25 + 0.55 * aSeed.z);
  } else {
    int j = int(mod(aRay, float(NB)));
    float k = floor(aRay / float(NB)), hit = uBeamL[j].y * uBeamA[j].w;
    if (hit > 0.004) {
      o = uBeamA[j].xyz + uBeamB[j].xyz * uBeamL[j].x;
      vec3 n = normalize(mat3(uLogoM) * vec3((aSeed.xy - 0.5) * vec2(1.3, 1.1), 0.75));
      if (dot(n, uBeamB[j].xyz) > 0.0) n = -n;
      d = reflect(uBeamB[j].xyz, n);
      col = mix(mix(uR1, uR0, uBeamB[j].w), vec3(1.0), 0.15) * hit * smoothstep(k - 0.05, k + 0.75, uRay.x) * (k < 0.5 ? 0.85 : 0.5);
    }
  }
}
`;

const RAY_VS = RIBBON + RAYS + /* glsl */ `
void main() {
  vec3 o, d, col; float face, wide;
  rayOf(o, d, col, wide);
  float t = hallHit(o, d, face) * uRay.z;
  ribbon(o, d, t, mix(0.035, 0.17, wide), col, 0.4, t * mix(0.85, 0.45, wide), aSeed.x * 40.0);
}`;

// The spots those beams make where they land: round on the floor and the trusses, on the walls as they pass the fins.
const SPOT_VS = RAYS + /* glsl */ `
varying vec2 vQ;
varying vec3 vC, vW;
void main() {
  vec3 o, d, col; float face, wide;
  rayOf(o, d, col, wide);
  float t = hallHit(o, d, face);
  vec3 p = o + d * t;
  float s = (0.16 + t * 0.022) * (1.0 + 2.4 * wide) * smoothstep(0.9, 1.0, uRay.z) * step(face, 1.5);
  vec2 q = position.xy;
  // stretched by the angle it lands at
  float slant = 1.0 / max(face < 0.5 ? abs(d.y) : abs(d.x), 0.28);
  vec2 dirP = face < 0.5 ? d.xz : d.zy;
  dirP /= max(length(dirP), 1e-4);
  vec2 off = (dirP * q.x * slant + vec2(-dirP.y, dirP.x) * q.y) * s;
  p += face < 0.5 ? vec3(off.x, d.y < 0.0 ? 0.015 : -0.015, off.y) : vec3(-0.02 * sign(d.x), off.y, off.x);
  vQ = q; vW = p;
  vC = col * (face < 0.5 ? 1.0 : 0.7);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const SPOT_FS = /* glsl */ `
varying vec2 vQ;
varying vec3 vC, vW;
void main() {
  if (vW.y < FLOOR_Y || vC.r + vC.g + vC.b < 0.002) discard;
  float r = dot(vQ, vQ);
  float a = smoothstep(1.0, 0.55, r) * 0.55 + exp(-r * 5.0) * 0.6;
  gl_FragColor = vec4(vC * a * 0.55 * exp(-length(vW - cameraPosition) * uAir.x) * (1.0 - 0.7 * logoAura(cameraPosition, normalize(vW - cameraPosition))), 1.0);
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
  float facing = min(abs(dot(normalize(vN), v)), 1.0);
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
  float keep = 1.0 - 0.5 * logoAura(cameraPosition, -v);
  gl_FragColor = vec4(uCol * (body * rays * haze * along + lamp * body) * uBright * keep, 1.0);
}`;

// Dust drifting through the air, lit where it crosses a shaft or a laser.
const DUST_VS = /* glsl */ `
attribute vec4 aRand;
varying vec3 vC;
void main() {
  vec3 box = vec3(30.0, 13.0, 34.0);
  vec3 drift = vec3(sin(aRand.w * 6.28) * 0.25, 0.12 + aRand.w * 0.1, cos(aRand.w * 9.0) * 0.2) * uTime;
  vec3 p = mod(position + drift + box * 0.5, box) - box * 0.5;
  float edge = dustEdge(p.x / box.x) * dustEdge(p.y / box.y) * dustEdge(p.z / box.z);
  p.y += FLOOR_Y + box.y * 0.5;
  p.z -= 2.0;
  float lit = 0.06 * uLv.w;
  vec3 lc = uR0;
  for (int i = 0; i < NS; i++) {
    vec3 v = p - uSpotA[i].xyz;
    float cs = dot(normalize(v), uSpotB[i].xyz);
    float inside = smoothstep(uSpotA[i].w - 0.01, uSpotA[i].w + 0.02, cs) * uSpotB[i].w;
    lit += inside * 1.6;
    lc = mix(lc, i == 0 ? uR0 : i == 1 ? uR2 : i == 2 ? uR1 : mix(uR0, uR2, 0.5), clamp(inside, 0.0, 1.0));
  }
  float beam = 0.0;
  for (int i = 0; i < NB; i++) {
    if (uBeamA[i].w < 0.02) continue;
    vec3 v = p - uBeamA[i].xyz;
    float u = clamp(dot(v, uBeamB[i].xyz), 0.0, uBeamL[i].x);
    vec3 e = v - uBeamB[i].xyz * u;
    beam += exp(-dot(e, e) * 26.0) * uBeamA[i].w;
  }
  lit += beam * 2.2;
  lc = mix(lc, uR1, clamp(beam, 0.0, 1.0));
  float tw = 0.55 + 0.45 * sin(uTime * (2.0 + aRand.x * 4.0) + aRand.y * 30.0);
  vC = lc * lit * tw * (0.6 + 1.4 * uHigh * aRand.z) * edge;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp((1.0 + aRand.z * 2.2) * uPx.y / 1080.0 * 18.0 / max(-mv.z, 0.1), 1.0, 8.0);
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
uniform float uBeatIdx, uThrough, uInBall;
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
  g += uDrop * step(0.6, aSeed) * 0.5;
  // a corner that looks away has none, and one going under the mirror goes out as it reaches the floor
  g *= smoothstep(0.0, 0.3, dot(n, V)) * smoothstep(FLOOR_Y, FLOOR_Y + 0.25, w.y) * uLv.z * (1.0 - uThrough) * (1.0 - uInBall);   // (nor one that is in the ball)
  vB = g;
  vC = mix(vec3(1.0), uR0, 0.3);
  vec4 mv = viewMatrix * w;
  gl_PointSize = clamp(g, 0.0, 1.2) * uPx.y / 1080.0 * 800.0 * clamp(uLogoS, 0.5, 1.2) / max(-mv.z, 1.0);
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

// Sparks, drawn as short streaks along their flight. Two kinds: thrown off the logo on the drop, and falling from the
// trusses beside it for as long as the peak lasts. Both fall, bounce once on the floor and die.
const SPARK_VS = /* glsl */ `
attribute vec4 aRand;
attribute float aKind;               // 0 off the logo, 1 from the trusses
uniform float uSparkAge, uShower;
uniform vec4 uSparkAt;               // the logo's middle (its height at the least the surface's) and scale
varying vec3 vC;
varying vec2 vQ;
const float G = 9.8;
vec3 fly(vec3 p0, vec3 v, float tt) {
  vec3 p = p0 + v * tt;
  p.y = p0.y + v.y * tt - 0.5 * G * tt * tt;
  float t1 = (v.y + sqrt(max(v.y * v.y + 2.0 * G * (p0.y - FLOOR_Y), 0.0))) / G;
  if (tt > t1) {
    float vy1 = -0.3 * (v.y - G * t1), db = tt - t1;
    p.y = max(FLOOR_Y + 0.02, FLOOR_Y + vy1 * db - 0.5 * G * db * db);
    p.xz = p0.xz + v.xz * t1 + v.xz * 0.45 * db;
  }
  return p;
}
void main() {
  vec3 p0, v; float tt, amount;
  if (aKind < 0.5) {
    float age = uSparkAge - aRand.w * 0.12;
    // thrown off the logo where it is: while it is still coming up out of the mirror they burst from the surface
    // (never from under the floor: the bounce needs a start above it)
    p0 = vec3((aRand.x - 0.5) * 9.6 * uSparkAt.w, uSparkAt.y, (aRand.y - 0.5) * 0.9 + uSparkAt.z);
    v = vec3((aRand.x - 0.5) * 11.0 + (aRand.z - 0.5) * 4.0, 2.0 + aRand.y * 9.0, (aRand.z - 0.5) * 8.0 + 1.8);
    tt = max(age, 0.0);
    amount = smoothstep(0.02, 0.22, age) * (1.0 - smoothstep(0.5, 2.0 + aRand.z, tt)) * 0.8;
  } else {
    float life = 1.9 + aRand.w * 0.7, u = uTime / life + aRand.x * 7.0, n = floor(u);
    float h = hash21(vec2(aRand.y * 91.0, mod(n, 61.0)));
    float side = aRand.z < 0.5 ? -1.0 : 1.0;
    // four fountains a side, one after the other down the hall
    float col = floor(fract(aRand.z * 2.0) * 4.0);
    p0 = vec3(side * (9.0 + col * 0.4), FLOOR_Y + HALL_H - 1.9, -3.0 - col * 9.0);
    v = vec3((h - 0.5) * 2.4 - side * 0.5, -0.6 - 2.2 * aRand.w, (fract(h * 57.0) - 0.5) * 2.4);
    tt = fract(u) * life;
    // each fountain gushes on its own beat of the bar and thins out until the next
    float gush = fract(uBar - col * 0.25);
    amount = uShower * sparkFade(tt, life) * (0.35 + 0.65 * exp(-gush * 2.5)) * step(aRand.y, 0.35 + 0.65 * uShower);
  }
  vec3 p = fly(p0, v, tt), q = fly(p0, v, max(tt - 0.045, 0.0));
  vec3 e = p - q; float el = length(e);
  vec3 dir = el > 1e-4 ? e / el : vec3(0.0, -1.0, 0.0);
  vec3 cr = cross(dir, p - cameraPosition);
  vec3 sd = cr / max(length(cr), 1e-5);
  float pxw = length(p - cameraPosition) * 2.0 / (uPx.y * abs(projectionMatrix[1][1])) * uFoot;
  float w = max(0.018, pxw * 0.9);
  vec3 at = mix(q - dir * w, p + dir * w, position.y * 0.5 + 0.5) + sd * position.x * w * 2.0;
  vQ = position.xy;
  float cool = smoothstep(0.0, 1.3, tt);
  vC = mix(vec3(1.0, 0.94, 0.84), uR0, cool) * (1.2 + 3.2 * aRand.w) * amount * (0.018 / w) * (0.55 + 0.45 * sin(tt * 60.0 + aRand.x * 40.0) * cool + 0.45 * (1.0 - cool));
  if (at.y < FLOOR_Y) at.y = FLOOR_Y + 0.004;
  gl_Position = amount > 0.002 ? projectionMatrix * viewMatrix * vec4(at, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const SPARK_FS = /* glsl */ `
varying vec3 vC;
varying vec2 vQ;
void main() {
  gl_FragColor = vec4(vC * exp(-vQ.x * vQ.x * 3.5) * (0.25 + 0.75 * smoothstep(-1.0, 0.8, vQ.y)), 1.0);
}`;

// Beads of chrome: they float to the surface while we are under it (it is over us: here, below them), melt into it,
// and in the build are drawn into an orbit round the logo. On the drop a crown of drops is thrown up with it.
const BEAD_VS = /* glsl */ `
attribute vec4 aRand;
attribute float aKind;               // 0 a floating bead, 1 a drop of the crown
uniform vec4 uBeads;                 // how many; how far they have floated; how far round they have gone; how close they are drawn in
uniform vec2 uCrown;                 // the drop: seconds since it hit; the logo's scale
varying float vClear;                // 1: the great one, in which the word behind it is seen
uniform float uGreatS;               // and how much of its size it has
uniform float uGreat;                // how far the great bead is on its way up (1 and more: there is none)
uniform float uLogoH;                // the logo's height over the surface
varying vec3 vW, vN;
varying vec2 vTurn;                  // each bead turns what it mirrors a little its own way
void main() {
  vec3 c, s = vec3(1.0);
  float r;
  if (aKind < 0.5) {
    float ph = fract(aRand.w + uBeads.y * (0.55 + 0.9 * aRand.z));
    float from = max(8.5, uLogoH + 6.0);                    // (they come from the depth under the logo, however deep it is)
    float R = 2.2 + 9.0 * sqrt(aRand.x), y = beadY(ph, from, uLogoH, uBeads.w);
    R = mix(R, 1.7 + 3.4 * aRand.x, uBeads.w * 0.85);
    float an = aRand.y * TAU + uBeads.z * (0.4 + 3.2 / (2.2 + 9.0 * sqrt(aRand.x)));   // (its pace is its own: it does not change with R)
    c = vec3(cos(an) * R * 1.25, FLOOR_Y + y, sin(an) * R * 0.95);
    r = beadSize(ph, aRand.z) * smoothstep(aRand.w, aRand.w + 0.15, uBeads.x);
    if (gl_InstanceID < 2) {
      // two giants, one on each side of the logo in turn: the whole hall is in them
      ph = fract(uBeads.y * ${f(HERO_RATE)} + float(gl_InstanceID) * 0.5);
      y = giantY(ph, from);
      c = vec3((float(gl_InstanceID) - 0.5) * 10.4 + 0.4 * sin(uTime * 0.31), FLOOR_Y + y, 4.2);
      r = giantSize(ph) * smoothstep(0.4, 1.0, uBeads.x) * (1.0 - smoothstep(0.05, 0.4, uBeads.w));
    } else if (gl_InstanceID == 2) {
      // the great one, as wide as the word: it comes up between us and the logo, and the word goes behind it
      y = giantY(uGreat, from);
      c = vec3(cameraPosition.x, 0.0, cameraPosition.z) * (4.6 / max(length(cameraPosition.xz), 1.0)) + vec3(0.35 * sin(uTime * 0.31), FLOOR_Y + y, 0.0);
      r = 1.8 * uGreatS * giantSize(uGreat) * smoothstep(0.0, 0.3, uBeads.x) * (1.0 - smoothstep(0.05, 0.6, uBeads.w));
    }
    // a wobble as it rises, flatter as it meets the surface
    float wob = 0.13 * sin(uTime * (3.0 + aRand.x * 3.0) + aRand.y * 40.0);
    float near = 1.0 - smoothstep(0.0, 1.2, y / max(r * (gl_InstanceID == 2 ? 1.5 : 3.0), 0.05));   // (the great one keeps its shape until it is nearly there)
    s = vec3(1.0 + wob * 0.5 + near * 0.5, 1.0 - wob - near * 0.45, 1.0 + wob * 0.5 + near * 0.5);
    // none against the lens
    r *= smoothstep(1.2, 4.0, (projectionMatrix * viewMatrix * vec4(c, 1.0)).w);
  } else {
    float t = max(uCrown.x - aRand.w * 0.06, 0.0), an = aRand.y * TAU;
    vec3 v = vec3(cos(an) * (1.5 + 3.5 * aRand.x), 5.0 + 9.0 * aRand.z, sin(an) * (1.5 + 3.5 * aRand.x) + 1.0);
    c = vec3(cos(an) * 4.6 * uCrown.y, FLOOR_Y, sin(an) * 1.1) + v * t;
    c.y -= 5.5 * t * t;
    r = mix(0.05, 0.20, aRand.x * aRand.x) * smoothstep(0.0, 0.08, uCrown.x) * (1.0 - smoothstep(4.0, 6.0, uCrown.x)) * smoothstep(1.5, 3.5, length(c - cameraPosition));
    s = vec3(1.0, 1.0 + 0.5 * exp(-t * 3.0), 1.0);
  }
  vec3 w = c + position * s * r;
  vN = normalize(position / s);
  vW = w;
  vClear = aKind < 0.5 && gl_InstanceID == 2 ? 1.0 : 0.0;
  vTurn = (aRand.yx - 0.5) * vec2(2.2, 0.7) + vec2(0.35 * sin(uTime * 0.5 + aRand.w * 9.0), 0.0);
  gl_Position = r > 0.0005 ? projectionMatrix * viewMatrix * vec4(w, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const BEAD_FS = /* glsl */ `
varying float vClear;
varying vec3 vW, vN;
varying vec2 vTurn;
void main() {
  if (vW.y < FLOOR_Y) discard;
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  vec3 R = reflect(-V, N);
  float ct = cos(vTurn.x), st = sin(vTurn.x);
  vec3 Q = normalize(vec3(R.x * ct + R.z * st, R.y + vTurn.y * (1.0 - abs(R.y)), R.z * ct - R.x * st));
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  // (the studio's rack of tubes would print the same grid on every one of them: they have a soft light each)
  gStudio = 0.12;
  vec3 c = traceWorld(vW, Q, 0.03 + min(length(fwidth(R)), 0.5) * 0.5) * 1.5 + logoSeen(vW, R) * 1.6;
  float key = dot(Q, normalize(vec3(-0.35, 0.62, 0.70))), fill = dot(Q, normalize(vec3(0.55, -0.45, 0.70)));
  c += (mix(uR0, vec3(1.0), 0.6) * (smoothstep(0.955, 0.985, key) * 2.2 + 0.25 * smoothstep(0.6, 1.0, key)) + uR1 * 0.5 * smoothstep(0.93, 0.98, fill)) * uLv.z;
  // a drop is a lens: the word behind it stands in it, small, bent and upside down
  if (vClear > 0.5) c += logoSeen(vW - N * 1.5, normalize(mix(-V, -N, 0.62))) * 2.6 * smoothstep(0.15, 0.6, ndv);
  float rim = pow(1.0 - ndv, 2.5);
  c += mix(uR0, uR1, 0.4) * rim * (0.35 + 0.25 * N.y) * uLv.w;
  gl_FragColor = vec4(mix(hazeCol() * 1.12, min(c, vec3(16.0)), exp(-length(cameraPosition - vW) * uAir.x)), 1.0);
}`;

// The mirror ball behind the letters: rows of small flat mirrors. It comes together out of the floor on the drop.
const TILE_VS = /* glsl */ `
attribute vec3 aDir;
attribute vec4 aRand;
attribute float aBall;               // 0 the big one, 1 and up the small ones under the ceiling
uniform vec4 uBallC;
uniform vec2 uBall;
uniform float uMoons;
varying vec3 vW, vN;
varying vec2 vQ;
varying float vH;
vec2 turn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x + s * v.y, c * v.y - s * v.x); }
void main() {
  float moon = step(0.5, aBall), i = aBall - 1.0;
  // the small ones hang in two rows, a pair to every gate, and roll by with the hall; they come down out of the trusses
  float side = mod(i, 2.0) < 0.5 ? -1.0 : 1.0, z = GATE_FAR + mod(floor(i * 0.5) * GATE_SP + 6.0 + uGateTravel, GATE_SP * float(NG));
  vec4 ball = moon < 0.5 ? uBallC : vec4(side * (mod(i, 4.0) < 1.5 ? 9.4 : 5.9), FLOOR_Y + mix(HALL_H + 2.5, mod(i, 4.0) < 1.5 ? 8.9 : 11.0, uMoons), z, moonSize(z) * smoothstep(0.0, 0.3, uMoons));
  float m = moon < 0.5 ? clamp(uBall.y * 1.8 - aRand.x * 0.8, 0.0, 1.0) : step(0.002, uMoons);
  float k = m * m * (3.0 - 2.0 * m), off = 1.0 - k;
  vec3 n = aDir;
  n.xz = turn(n.xz, uBall.x * (1.0 - 3.0 * moon) + moon * i);
  // a tile's way home: up out of the floor all round, a spiral, tumbling
  vec3 o = n * ball.w;
  o.xz = turn(o.xz * (1.0 + off * 1.4), off * 3.5);
  float y = mix(FLOOR_Y - 0.6, ball.y + o.y, 1.0 - off * off);
  vec3 c = vec3(ball.x + o.x, y, ball.z + o.z);
  vec3 jit = (aRand.yzw - 0.5) * 0.16;
  n = normalize(n + jit + (aRand.yzw - 0.5) * off * 5.0 * vec3(sin(uTime * 3.0 + aRand.y * 9.0), cos(uTime * 2.3 + aRand.z * 9.0), 1.0));
  vec3 tx = normalize(cross(vec3(0.0, 1.0, 0.001), n)), ty = cross(n, tx);
  float s = ball.w * mix(${f(Math.PI / 40 * 0.465)}, ${f(Math.PI / 14 * 0.5)}, moon) * smoothstep(0.0, 0.1, m);
  vec3 p = c + (tx * position.x + ty * position.y) * s;
  vW = p; vN = n; vQ = position.xy; vH = aRand.w;
  gl_Position = m > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const TILE_FS = /* glsl */ `
varying vec3 vW, vN;
varying vec2 vQ;
varying float vH;
uniform float uInBall;               // the letters are in it: 0 before it, 1 inside
void main() {
  if (vW.y < FLOOR_Y) discard;
  vec3 V = normalize(cameraPosition - vW), N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  vec3 R = reflect(-V, N);
  vec3 c = traceWorld(vW, R, 0.05) * mix(vec3(0.9), uR0, 0.12) * (0.55 + 0.45 * vH) + tileLight(vW, R, vH);
  c *= 1.0 - 0.55 * smoothstep(0.80, 0.98, max(abs(vQ.x), abs(vQ.y)));
  // the letters in front of it stay the brighter ones (taken in, they are not before it any more)
  c *= (1.0 - 0.85 * logoAura(cameraPosition, -V) * (1.0 - uInBall)) * (1.0 - 0.5 * uInBall);   // (so near to us it glitters less)
  gl_FragColor = vec4(min(c, vec3(12.0)), 1.0);
}`;

// The ball's dark body between the tiles.
const CORE_FS = /* glsl */ `
varying vec3 vW;
void main() {
  if (vW.y < FLOOR_Y) discard;
  gl_FragColor = vec4(vec3(0.003) + uR2 * 0.003 * uLv.x, 1.0);
}`;

// Over the lens: the lip of liquid chrome as the camera goes through the surface, and the drop's one flash.
const LENS_VS = /* glsl */ `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const LENS_FS = /* glsl */ `
uniform vec3 uLens;                  // the surface's height on the lens (-1.6 below it, 1.6 above it), how wild it is, the flash
uniform sampler2D uRefl;
uniform float uReflLod;
varying vec2 vP;
void main() {
  vec3 c = vec3(0.0);
  float a = 0.0;
  if (abs(uLens.x) < 1.55) {
    float x = vP.x, t = uTime;
    float w = 0.10 * sin(x * 2.3 + t * 3.1) + 0.05 * sin(x * 5.9 - t * 4.7) + 0.025 * sin(x * 13.0 + t * 7.9);
    float y = vP.y - uLens.x - w * uLens.y;
    float th = 0.13 + 0.06 * sin(x * 3.7 - t * 2.2) + 0.035 * sin(x * 9.1 + t * 5.0);
    float u = y / th;                                   // -1..1 across the lip
    if (abs(u) < 1.0) {
      // its section is round, like a lens: the hall stands in it bent and upside down, with thin lines of light that
      // swell and die along it
      float n = u + 0.45 * (vnoise(vec2(x * 3.0 + t, u * 1.5)) - 0.5), rnd = sqrt(max(1.0 - u * u, 0.0));
      vec2 at_ = vec2(0.5 + 0.5 * x + 0.05 * sin(x * 7.0 + u * 2.0 + t * 2.0), 0.5 - 0.42 * u * (1.4 - 0.6 * rnd));
      c = min(textureLod(uRefl, clamp(at_, 0.01, 0.99), 1.5 + uReflLod).rgb, vec3(4.0)) * (0.7 + 0.5 * rnd) + hazeCol() * 2.0;
      float glow = vnoise(vec2(x * 2.2 - t * 1.3, 3.0)), glow2 = vnoise(vec2(x * 2.9 + t * 1.7, 11.0));
      c += mix(uR0, vec3(1.0), 0.45) * (exp(-sq((n - 0.52) / 0.10)) * 2.6 * glow * glow + exp(-sq((n + 0.55) / 0.06)) * 1.5 * glow2 * glow2) * (0.45 + 0.55 * uLv.z);
      a = smoothstep(1.0, 0.86, abs(u));
      c *= a;
    }
  }
  // the flash comes off the logo and falls away to the edges, so the picture round it stays dark
  c += mix(uR0, vec3(1.0), 0.35) * uLens.z * (exp(-dot(vP * vec2(0.8, 2.4), vP * vec2(0.8, 2.4)) * 2.6) + 0.35 * exp(-abs(vP.y) * 14.0) * exp(-vP.x * vP.x));
  if (a + uLens.z < 0.002) discard;
  gl_FragColor = vec4(c, a);
}`;

// ---------------------------------------------------------------------------
const TAU = Math.PI * 2;

/** What a picture the floor mirrors is drawn into. */
function reflTarget(): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
}

/** Brightest channel to 1: the palette's hue at full strength. */
function norm(c: THREE.Color, out: THREE.Color): THREE.Color {
  const m = Math.max(c.r, c.g, c.b, 1e-3);
  return out.setRGB(c.r / m, c.g / m, c.b / m);
}
/** How cool a hue is: under the floor the picture takes the cooler of the palette's two deep colours. */
function coolness(c: THREE.Color): number { return c.b - 0.6 * c.r; }

// Per phrase: the backdrop's shape (0 ring, 1 triangle like the A, 2 hexagon, 3 octagon) and the gates' shape.
const RING_SHAPES = [0, 2, 0, 3, 1, 0];
const GATE_SHAPES = [0, 0, 1, 2];
// Where the light shafts hang (x, z)
const SPOT_X = [-11, -4, 4, 11];
const SPOT_Z = [-4, 1.5, 1.5, -4];
/** The mirror ball's lamps: two at the sides over the camera, one at the front of the stage. */
const LAMPS: Array<[number, number, number]> = [[-9.5, FLOOR_Y + 11, 9], [9.5, FLOOR_Y + 10, 7], [0, FLOOR_Y + 1.2, 15]];
/** Where the lasers that hunt in the dark hang. */
const HUNTERS: Array<[number, number, number]> = [[-10.5, FLOOR_Y + 9.6, -7], [10.8, FLOOR_Y + 10.4, -4], [-11.0, FLOOR_Y + 2.2, 4.5]];
/** What a laser does: one of the four patterns out of the ring, or strike the logo from the walls, or hunt for it. */
const LOCKED = 4, HUNTING = 5;
/** How far open the patterns stand from one beat to the next: they snap from pose to pose. */
const POSES = [0.0, 1.0, 0.35, 0.8, 0.15, 0.6, 1.0, 0.45];
/** Seconds after which a ripple is gone. */
const RIPPLE_LIFE = 6;

/** Chrome logo above a mirror stage, and under it: one track's story in the laser hall. */
export class Hero extends Base {
  name = 'Chrome';
  kind: Kind = 'both';
  bloom = 0.85;
  /** Thin beams and sparks: the page's colour split would tear them into three near the edges (it is part of the drop's hit). */
  split = 0.15;
  camera = persp(38);
  /** It tells its own story, and draws the drop's bang itself. */
  story: OwnStory = { drop: 'own' };
  /** What it teases itself with over another scene. */
  hint = new ChromeHint();
  /**
   * Its own exit and entrance (transitions-interface.md): it leaves through the mirror (the chrome sinks into the
   * black floor to meet its reflection, a seam of light where it cuts the surface, ripples running out) at a
   * breakdown and at a phrase, ending on the bare stage for the fade; it comes in by rising out of the mirror,
   * slowly at a breakdown, in a few beats at a return or a phrase, and on a drop it bursts up through the surface
   * inside the beat.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  };

  private logoRig = new THREE.Group();
  private logo: THREE.Mesh;
  private sky: THREE.Mesh;
  private floor: THREE.Mesh;
  private core: THREE.Mesh;
  private shafts: THREE.Mesh[] = [];
  private shaftU: Array<{ uCol: { value: THREE.Color }; uBright: { value: number } }> = [];

  private S = {
    uPx: { value: new THREE.Vector2(1920, 1080) },
    uFoot: { value: 1 },
    uR0: { value: new THREE.Color(1, 1, 1) },
    uR1: { value: new THREE.Color(1, 1, 1) },
    uR2: { value: new THREE.Color(1, 1, 1) },
    uLv: { value: new THREE.Vector4(1, 1, 1, 1) },
    uAir: { value: new THREE.Vector3(0.017, 0, 0.5) },
    uGateTravel: { value: 0 },
    uGateShape: { value: 0 },
    uRingShape: { value: 0 },
    uRingShapeB: { value: 0 },
    uRingMorph: { value: 1 },
    uRingSpin: { value: 0 },
    uRingPulse: { value: 0 },
    uGateFlash: { value: 0 },
    uSweep: { value: new THREE.Vector2() },
    uSweepAmt: { value: new THREE.Vector2() },
    uBeamA: { value: [] as THREE.Vector4[] },
    uBeamB: { value: [] as THREE.Vector4[] },
    uBeamL: { value: [] as THREE.Vector3[] },
    uSpotA: { value: [] as THREE.Vector4[] },
    uSpotB: { value: [] as THREE.Vector4[] },
    uLogoInv: { value: new THREE.Matrix4() },
    uLogoM: { value: new THREE.Matrix4() },
    uLogoS: { value: 0.6 },
    uSink: { value: new THREE.Vector4() },
    uBeatIdx: { value: 0 },
    uRim: { value: 0 },
    uTile: { value: 0 },
    uHeat: { value: 0 },
    uBall: { value: new THREE.Vector2() },
    uBallC: { value: new THREE.Vector4(0, 0, 0, 1) },
    uMoons: { value: 0 },
    uInBall: { value: 0 },
    uGreat: { value: 2 },
    uGreatS: { value: 1 },
    uDrowned: { value: 0 },
    uLampP: { value: LAMPS.map(function (l) { return new THREE.Vector3(l[0], l[1], l[2]); }) },
    uLightP: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
    uLightC: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
    uDoors: { value: 0 },
    uDoor: { value: new Float32Array(NG) },
    uRay: { value: new THREE.Vector4() },
    uRayBall: { value: 0 },
    uWheel: { value: new THREE.Vector2() },
    uMirror: { value: 0 },
    uInMirror: { value: 0 },
    uThrough: { value: 0 },
    uRip: { value: [] as THREE.Vector4[] },
    uChop: { value: 0 },
    uSide: { value: 1 },
    uSparkAge: { value: 10 },
    uSparkAt: { value: new THREE.Vector4() },
    uShower: { value: 0 },
    uBeads: { value: new THREE.Vector4() },
    uCrown: { value: new THREE.Vector2(10, 1) },
    uLogoH: { value: 2 },
    uLens: { value: new THREE.Vector3(-1.6, 0, 0) },
    uRefl: { value: null as THREE.Texture | null },
    uReflLod: { value: 0 },
  };

  // The story: the chapter's row, the picture there was when it came, and what is shown (always between the two)
  private want: Pose = Object.assign({}, BASE);
  private shown: Pose = Object.assign({}, BASE);
  private held: Pose = Object.assign({}, BASE);
  private was = '';
  private chapter: Chapter | null = null;
  private dropAge = 99;     // beats since the last drop hit
  private glideAt = 0; private glideLen = 1; private glideHard = false;
  private lastIn = 0;

  // motion state (all small numbers, all made once)
  private seed = 0;
  private drift = 0;
  private extra = 0;        // how far the hall has run beyond the music's own pace, in beats
  // spins, each wrapped at a period its readers repeat over (see SPIN_WRAPS): the ring in dash units,
  // the burst and tunnel laser patterns and the mirror ball in radians
  private ringSpin = 0; private spinA = 0; private spinB = 0; private ballSpin = 0;
  private turnAt = 0; private turnLen = 0;   // the logo's turn under way in the build: beats into it, its length (0: it faces us)
  private breath = 0; private breathFor = 0; private breathOut = 0;   // how far the light is held back before a drop; for how many beats it has been; the beats since the music was last there
  private nearest = 99; private breathAt = 2; private toward = 0;     // the nearest the music has come to the drop ahead; how near it has to come for the breath; which drop that is
  private ringAge = 99;     // seconds since the last kick's ring
  private sunk = 0;         // how far the logo was under the mirror a frame ago
  private great = 2; private greatS = 1;   // the great bead's way (1 and more: none), and how much of its size it has
  private sweepSlow = 0;
  private seek = 0; private lost = 1; private found = 0;   // the hunting laser: its clock, how far off it is, how much it has found
  private splits = 1; private balls = 0;     // how much is there of the lasers' split beams, and of the ball's in their place
  private onBall = false;   // which of the two it is
  private lastVariant = -1;
  private prog = new Int8Array(NB);
  private amt = new Float32Array(NB);
  private lockOf: number[] = [];         // the corner of the letters each laser strikes
  private huntOf: number[] = [];         // the corners the hunting laser goes along, left to right
  private corners: number[] = [];
  private opening = new Uint8Array(NG);
  private drip = 0;
  private dice = 1;
  private beamO = new THREE.Vector3(); private beamD = new THREE.Vector3();
  private tmpV = new THREE.Vector3(); private tmpW = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private eul = new THREE.Euler();
  private one = new THREE.Vector3();
  private nil = new THREE.Vector3();
  private down = new THREE.Vector3(0, -1, 0);
  private white = new THREE.Color(1, 1, 1);
  private steel = new THREE.Color(0.14, 0.40, 1.0);
  private target = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  private hue = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  private deep = [new THREE.Color(), new THREE.Color()];
  private low = [new THREE.Color(), new THREE.Color()];
  private tmpC = new THREE.Color();
  private routed = false;
  private cols: THREE.Color[] = [new THREE.Color(), new THREE.Color(), new THREE.Color()];

  // The hall as the floor sees it: drawn from under it, at half size
  private under = new THREE.PerspectiveCamera();
  private flip = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * FLOOR_Y, 0, 0, 1, 0, 0, 0, 0, 1);
  private refl = reflTarget();
  // The same at twice the size, for the two beats or so in which we go through the floor: half of the logo is seen only
  // in it then, and at the surface the two halves of the picture change places
  private sharp = reflTarget();
  private sharpMade = false;

  constructor() {
    super();
    const S = this.S;
    for (let i = 0; i < NB; i++) {
      S.uBeamA.value.push(new THREE.Vector4()); S.uBeamB.value.push(new THREE.Vector4(0, 0, 1, 0)); S.uBeamL.value.push(new THREE.Vector3(BEAM_LEN, 0, BEAM_LEN));
    }
    for (let i = 0; i < NS; i++) { S.uSpotA.value.push(new THREE.Vector4(0, 12, 0, 0.99)); S.uSpotB.value.push(new THREE.Vector4(0, -1, 0, 0)); }
    for (let i = 0; i < NRIP; i++) S.uRip.value.push(new THREE.Vector4(0, 0, 0, 0));
    S.uRefl.value = this.refl.texture;
    this.camera.layers.enable(1);   // layer 1: what the floor does not mirror (itself, the glints, what is on the lens)
    this.under.layers.enable(2);    // layer 2: what is in the floor's mirror only (the logo's half past the surface)
    this.under.matrixAutoUpdate = false;
    this.under.matrixWorldAutoUpdate = false;
    const uni = (extra?: object) => Object.assign({}, U, S, extra);
    const pre = GLSL_COMMON + WORLD + AURA;
    const put = (o: THREE.Object3D, order: number, layer = 0, to: THREE.Object3D = this.scene): void => {
      o.frustumCulled = false; o.renderOrder = order; o.layers.set(layer); to.add(o);
    };
    // Every material draws both faces: under the floor, and in the floor's mirror, the picture is turned over
    const solid = (vs: string, fs: string, extra?: object) => new THREE.ShaderMaterial({
      uniforms: uni(extra), vertexShader: GLSL_COMMON + WORLD + vs, fragmentShader: pre + fs, side: THREE.DoubleSide,
    });
    const additive = (vs: string, fs: string, extra?: object) => new THREE.ShaderMaterial({
      uniforms: uni(extra), vertexShader: GLSL_COMMON + WORLD + vs, fragmentShader: pre + fs,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const rnd = function (n: number): Float32Array { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.random(); return a; };
    const instanced = function (g: THREE.BufferGeometry, n: number, attrs: { [name: string]: [Float32Array, number] }): THREE.InstancedBufferGeometry {
      const ig = new THREE.InstancedBufferGeometry();
      ig.copy(g as unknown as THREE.InstancedBufferGeometry);
      Object.keys(attrs).forEach(function (k) { ig.setAttribute(k, new THREE.InstancedBufferAttribute(attrs[k][0], attrs[k][1])); });
      ig.instanceCount = n;
      return ig;
    };
    const index = function (n: number): Float32Array { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; };
    const quad = new THREE.PlaneGeometry(2, 2);

    // Sky dome (follows the camera)
    const skyMat = solid(SKY_VS, SKY_FS);
    skyMat.depthWrite = false;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMat);
    put(this.sky, 7);   // (after all that is solid: it is drawn only where nothing stands before it)

    // The logo
    const geo = logoGeometry({ depth: DEPTH, bevel: 0.07 });
    this.logo = new THREE.Mesh(geo, solid(LOGO_VS, LOGO_FS, { uPast: { value: 0 } }));
    const farHalf = solid(LOGO_VS, LOGO_FS, { uPast: { value: 1 } });
    this.logoRig.matrixAutoUpdate = false;
    this.scene.add(this.logoRig);
    put(this.logo, 0, 0, this.logoRig);
    put(new THREE.Mesh(geo, farHalf), 0, 2, this.logoRig);

    // The floor: a mirror
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2).translate(0, FLOOR_Y, 0), solid(SKY_VS, FLOOR_FS));
    put(this.floor, 6, 1);

    // The hall: fins, walls, trusses
    put(new THREE.Mesh(instanced(new THREE.BoxGeometry(1, 1, 1), NF, { aFin: [index(NF), 1] }), solid(FIN_VS, FIN_FS)), 4);
    put(new THREE.Mesh(instanced(new THREE.PlaneGeometry(1, 1), NG, { aGate: [index(NG), 1] }), solid(TRUSS_VS, TRUSS_FS)), 5);
    [-0.5, 0.5].forEach(function (z) { put(new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0, z), additive(WALL_VS, WALL_FS)), 12); });

    // The ring, the gates, the lasers
    put(new THREE.Mesh(quad, additive(RING_VS, RING_FS)), 15);
    put(new THREE.Mesh(instanced(quad, NG, { aGate: [index(NG), 1] }), additive(GATE_VS, GATE_FS)), 20);
    const ribbon = new THREE.PlaneGeometry(2, 2, 1, 24);
    put(new THREE.Mesh(instanced(ribbon, NB, { aBeam: [index(NB), 1] }), additive(BEAM_VS, BEAM_FS, { uGain: { value: 1 } })), 22);

    // The corners of the letters' front: glints sit on them, lasers strike them, beams leave them
    const lp = geo.getAttribute('position') as THREE.BufferAttribute;
    let zMax = -Infinity;
    for (let i = 0; i < lp.count; i++) zMax = Math.max(zMax, lp.getZ(i));
    const seen: { [k: string]: boolean } = {};
    const corners = this.corners;
    for (let i = 0; i < lp.count; i++) {
      if (lp.getZ(i) < zMax - 1e-3) continue;
      const key = Math.round(lp.getX(i) * 200) + ',' + Math.round(lp.getY(i) * 200);
      if (seen[key]) continue;
      seen[key] = true;
      corners.push(lp.getX(i), lp.getY(i), zMax + 0.01);
    }
    const nc = corners.length / 3;
    const byX: number[] = [];
    for (let i = 0; i < nc; i++) byX.push(i);
    byX.sort(function (p, q) { return corners[p * 3] - corners[q * 3] || corners[p * 3 + 1] - corners[q * 3 + 1]; });
    for (let i = 0; i < NB; i++) this.lockOf.push(byX[Math.floor(((i * 7) % NB + 0.5) / NB * nc)]);
    const tops = byX.filter(function (i) { return corners[i * 3 + 1] > 0.15; });
    for (let i = 0; i < 8; i++) this.huntOf.push(tops[Math.floor((i + 0.5) / 8 * tops.length)]);

    // The beams the chrome throws back, and their spots
    const dir = new Float32Array(NR * 3), at = new Float32Array(NR * 3);
    for (let i = 0; i < NR; i++) {
      // evenly round a sphere (the golden angle), kept off its poles
      const y = (1 - (i + 0.5) / NR * 2) * 0.93, r = Math.sqrt(1 - y * y), an = i * 2.399963;
      dir[i * 3] = Math.cos(an) * r; dir[i * 3 + 1] = y; dir[i * 3 + 2] = Math.sin(an) * r;
      const c = byX[Math.floor(((i * 47) % NR + 0.5) / NR * nc)];
      at[i * 3] = corners[c * 3]; at[i * 3 + 1] = corners[c * 3 + 1]; at[i * 3 + 2] = corners[c * 3 + 2];
    }
    const rays: { [name: string]: [Float32Array, number] } = { aRay: [index(NR), 1], aDir: [dir, 3], aAt: [at, 3], aSeed: [rnd(NR * 3), 3] };
    put(new THREE.Mesh(instanced(new THREE.PlaneGeometry(2, 2, 1, 16), NR, rays), additive(RAY_VS, BEAM_FS, { uGain: { value: 0.55 } })), 23);
    put(new THREE.Mesh(instanced(quad, NR, rays), additive(SPOT_VS, SPOT_FS)), 21);

    // Light shafts from the rig above
    const coneGeo = new THREE.CylinderGeometry(0.06, 1, 1, 32, 1, true).translate(0, -0.5, 0);
    for (let i = 0; i < NS; i++) {
      const su = { uCol: { value: new THREE.Color() }, uBright: { value: 0 } };
      const m = new THREE.Mesh(coneGeo, additive(SHAFT_VS, SHAFT_FS, su));
      this.shafts.push(m);
      this.shaftU.push(su);
      put(m, 24);
    }

    // Glints on the front corners of the letters (they ride on the logo)
    const cSeed = new Float32Array(nc);
    for (let i = 0; i < nc; i++) cSeed[i] = (i * 0.6180339) % 1;
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3));
    gg.setAttribute('aSeed', new THREE.BufferAttribute(cSeed, 1));
    const glintMat = additive(GLINT_VS, GLINT_FS);
    glintMat.depthTest = false;
    put(new THREE.Points(gg, glintMat), 40, 1, this.logoRig);

    // Sparks: off the logo on the drop, and from the trusses through the peak
    const SPARKS = 700, FALLING = 1100, ns = SPARKS + FALLING;
    const kind = new Float32Array(ns);
    for (let i = SPARKS; i < ns; i++) kind[i] = 1;
    put(new THREE.Mesh(instanced(quad, ns, { aRand: [rnd(ns * 4), 4], aKind: [kind, 1] }), additive(SPARK_VS, SPARK_FS)), 30);

    // Beads of chrome, and the crown of drops
    const BEADS = 160, CROWN = 90, nb = BEADS + CROWN;
    const bk = new Float32Array(nb);
    for (let i = BEADS; i < nb; i++) bk[i] = 1;
    put(new THREE.Mesh(instanced(new THREE.SphereGeometry(1, 40, 28), nb, { aRand: [rnd(nb * 4), 4], aKind: [bk, 1] }), solid(BEAD_VS, BEAD_FS)), 3);

    // The mirror ball: rows of tiles from pole to pole, and its dark body
    const td: number[] = [], which: number[] = [];
    const tiles = function (rows: number, ball: number): void {
      for (let r = 0; r < rows; r++) {
        const la = ((r + 0.5) / rows - 0.5) * Math.PI, n = Math.max(3, Math.round(Math.cos(la) * rows * 2));
        for (let i = 0; i < n; i++) { const lo = (i + 0.5) / n * TAU; td.push(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)); which.push(ball); }
      }
    };
    tiles(40, 0);
    for (let i = 1; i <= NM; i++) tiles(14, i);
    const nt = which.length;
    put(new THREE.Mesh(instanced(quad, nt, { aDir: [new Float32Array(td), 3], aRand: [rnd(nt * 4), 4], aBall: [new Float32Array(which), 1] }), solid(TILE_VS, TILE_FS)), 2);
    this.core = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), solid(SKY_VS, CORE_FS));
    put(this.core, 1);   // (before the tiles: it hides those on the far side)

    // Dust
    const DUST = 3200;
    const pos = rnd(DUST * 3);
    for (let i = 0; i < DUST; i++) { pos[i * 3] = (pos[i * 3] - 0.5) * 30; pos[i * 3 + 1] = (pos[i * 3 + 1] - 0.5) * 13; pos[i * 3 + 2] = (pos[i * 3 + 2] - 0.5) * 34; }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dg.setAttribute('aRand', new THREE.BufferAttribute(rnd(DUST * 4), 4));
    put(new THREE.Points(dg, additive(DUST_VS, DUST_FS)), 26);

    // Over the lens
    const lens = additive(LENS_VS, LENS_FS);
    lens.depthTest = false;
    lens.blending = THREE.CustomBlending; lens.blendSrc = THREE.OneFactor; lens.blendDst = THREE.OneMinusSrcAlphaFactor;
    put(new THREE.Mesh(quad, lens), 100, 1);
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    // (half the picture's size, and no more than 1280 wide: its ripples hide the rest, and at 4K it would cost a picture of its own)
    const k = Math.min(0.5, 1280 / Math.max(1, w));
    const rw = Math.max(1, Math.round(w * k)), rh = Math.max(1, Math.round(h * k));
    this.refl.setSize(rw, rh);
    this.sharp.setSize(rw * 2, rh * 2);
    this.sharpMade = false;
  }

  enter(): void {
    this.seed = Math.floor(Math.random() * 4);
    this.anew();
  }

  /** A story begins: nothing is left of the one before it, whether the page entered the scene again or not. */
  private anew(): void {
    this.lastVariant = -1;
    this.dropAge = 99; this.splits = 1; this.balls = 0; this.onBall = false; this.breath = this.breathFor = this.breathOut = 0; this.nearest = 99; this.breathAt = 2; this.ringAge = 99; this.sunk = 0; this.great = 2; this.greatS = 1;
    this.seek = 0; this.lost = 1; this.found = 0;
    this.routed = false;
    this.was = ''; this.chapter = null;
    this.drift = 0; this.extra = 0;
    this.ringSpin = 0; this.spinA = 0; this.spinB = 0; this.ballSpin = 0;
    this.turnAt = this.turnLen = 0;
    this.sweepSlow = 0;
    this.amt.fill(0);
    this.opening.fill(0);
    this.S.uDoor.value.fill(0);
    this.S.uRip.value.forEach(function (q) { q.set(0, 0, RIPPLE_LIFE, 0); });
    this.S.uBeads.value.set(0, 0, 0, 0);
    this.drip = 0; this.dice = 1;
    this.prog.fill(0);
  }

  /** The next of a fixed run of numbers in 0..1 (where the drops fall). */
  private roll(): number { this.dice = (this.dice * 16807) % 2147483647; return this.dice / 2147483647; }

  /** A ring on the mirror at (x, z). */
  private ring(x: number, z: number, amp: number): void {
    // (in the place of the faintest)
    let at = this.S.uRip.value[0];
    for (const q of this.S.uRip.value) if (q.w * Math.exp(-q.z * 0.9) < at.w * Math.exp(-at.z * 0.9)) at = q;
    at.set(x, z, 0, amp);
  }

  /**
   * Where laser i starts and points (into beamO / beamD) in pattern p, how far open the pattern stands (0..1), and
   * how far its spokes have stepped round (in spokes).
   */
  private beam(p: number, i: number, open: number, step: number): void {
    const o = this.beamO, d = this.beamD, k = i / NB;
    if (p === 0) {        // burst: spokes out of the ring's centre, leaning towards the room
      const th = k * TAU + this.spinA + step * TAU / NB / 2;
      o.set(0, RING_Y, RING_Z + 0.5);
      d.set(Math.cos(th), Math.sin(th), 0.42 + 0.25 * open);
    } else if (p === 1) { // tunnel: a cone of beams flying past the camera, opening and closing
      const th = k * TAU - this.spinB;
      const s = 0.13 + 0.12 * open;
      o.set(0, RING_Y, RING_Z + 0.5);
      d.set(Math.cos(th) * s, Math.sin(th) * s + 0.035, 1);
    } else if (p === 2) { // fan: a sheet of beams low over the floor, rising and falling
      const th = (i / (NB - 1) - 0.5) * (1.1 + 0.7 * open) + 0.22 * Math.sin(this.drift * 0.45);
      const el = 0.03 + 0.10 * open + 0.03 * Math.sin(k * 9.0 + this.drift);
      o.set(0, FLOOR_Y + 0.8, RING_Z + 6);
      d.set(Math.sin(th), el, Math.cos(th));
    } else {              // scissor: two fans from the sides, crossing in front of the logo
      const west = i < NB / 2, j = west ? i : i - NB / 2;
      const kk = j / (NB / 2 - 1) - 0.5, sx = west ? -1 : 1;
      o.set(sx * 11.8, FLOOR_Y + 0.5, -26);
      d.set(-sx * (0.45 + kk * 0.9 + (open - 0.5) * 0.7), 0.1 + 0.18 * (kk + 0.5), 1);
    }
    d.normalize();
  }

  /** A corner of the letters in the hall, into `out`. */
  private corner(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.corners[i * 3], this.corners[i * 3 + 1], this.corners[i * 3 + 2]).applyMatrix4(this.logoRig.matrix);
  }

  update(fr: Frame): void {
    const a = fr.audio, s = midway(fr.story, 0.45), S = this.S;   // (out of a groove: under the floor its lasers are on already)
    const dt = Math.min(Math.max(fr.dt, 0), 0.1);
    const bps = Math.max(a.bpm, 60) / 60;
    const db = dt * bps;                                       // beats since the last frame
    const v = fr.variant + this.seed;

    if (s.entered && s.from === null) this.anew();

    // ---- the story: the chapter's picture, and what is left of the one before it ----
    const P = this.shown, W = poseFor(s, v, this.want);
    const key = s.chapter + (s.chapter === 'groove' || s.chapter === 'peak' ? at4(v) : '');
    const jumped = Math.abs(s.beatsIn - this.lastIn - db) > 0.3; // a loop or a cue inside the chapter
    this.lastIn = s.beatsIn;
    const dropped = s.chapter === 'drop' && this.chapter !== 'drop';
    if (!this.was) { this.glideAt = 1; this.glideLen = 1; }
    else if (key !== this.was || jumped) {
      Object.assign(this.held, P);
      this.glideAt = 0;
      this.glideHard = dropped;
      // (a cue into the middle of a chapter lands sooner than the music walking into its beginning)
      this.glideLen = s.chapter !== this.chapter || jumped ? Math.min(GLIDE[s.chapter], s.beatsIn > 1.5 ? CUE_BEATS : 99) : CUT_BEATS;
    }
    const first = !this.was;
    this.was = key; this.chapter = s.chapter;
    const rest = first ? 0 : left(this.glideAt / this.glideLen, this.glideHard);
    this.glideAt += db;
    for (const k of KEYS) P[k] = rest > 0 ? W[k] + (this.held[k] - W[k]) * rest : W[k];
    // over the floor or under it, and how far from its surface (0: right in it)
    const up = P.side >= 0, away = Math.min(1, Math.abs(P.side)), pitch = ease(away);
    // The frame that turns the picture over shows the logo where the one before had it, and that holds only for a logo right
    // in the surface. So what takes it from its place, down through the mirror or up into the ball, belongs to the hall over
    // the floor: it is let go on the way down to the surface and comes on the way up from it, whenever the chapter is left.
    const over = ease(P.side), dip = P.dip * over, inball = P.inball * over;

    const inten = Math.min(1, Math.max(0, a.intensity, P.drive));
    const calm = 1 - Math.min(1, Math.max(0, (inten - 0.2) / 0.6)); // 1 in a breakdown, 0 at full tilt
    const pulse = a.beat * inten;
    const kick = a.kick * inten;
    // the drop, in beats since it hit: what it threw into the air lives on when a cue leaves the chapter early, and a
    // loop round the drop does not set it off again and again (one hit in four beats at the most)
    const inDrop = s.chapter === 'drop';
    this.dropAge = dropped && (first || this.dropAge > 4) ? s.beatsIn : Math.min(99, this.dropAge + db);
    const since = this.dropAge;
    // the breath: when the drop's beat is known, the light is held back for the two beats before it. All that is left is
    // the one laser of the intro, on the logo; it is this beam that shatters on the hit.
    // A DJ may loop these beats, or roll across the mark. So once the music has gone back, the breath comes again only
    // where it gets nearer to the drop than it ever was: never inside the loop, and at once when the loop is let go. (Nearer
    // by a fifth of a beat: the page runs past a loop's end by up to a sixth, now more, now less.) It is held for two beats
    // and no longer, also when the music stands still there. A loop that ends within 0.7 of a beat of the drop leaves no
    // room for another: after that one, a beat and a half elsewhere is a new way to the drop, and a loop of its last four
    // beats has its breath on every pass.
    const ahead = s.chapter === 'build' && s.toDrop !== null, toGo = ahead ? s.toDrop! : 99;
    this.breathOut = toGo < 2 ? 0 : Math.min(99, this.breathOut + db);
    if ((ahead && s.drops !== this.toward) || (this.nearest < 0.7 && this.breathOut > 1.5)) { this.nearest = 99; this.breathAt = 2; }
    if (ahead) this.toward = s.drops;
    if ((ahead && toGo > this.nearest + 0.05) || this.breathFor > 2.4) this.breathAt = Math.min(2, this.nearest - 0.2);
    this.nearest = Math.min(this.nearest, toGo);
    const hold = toGo < this.breathAt ? 1 : 0;
    this.breathFor = hold ? this.breathFor + db : 0;
    this.breath = first ? hold : this.breath + (hold - this.breath) * (1 - Math.exp(-db * (inDrop ? 20 : 6)));
    const breath = this.breath, lit = 1 - 0.95 * breath;
    const bang = a.dropFlash * 0.35;                           // (the page's bloom swells with the drop as well)
    // inside the beat: how far the snap from one pose to the next has come (all of it well before the next beat)
    const snap = 1 - Math.pow(1 - Math.min(1, a.beatPhase * 1.6), 4);

    // ---- colours: the palette's three hues, routed differently each phrase; cool under the floor ----
    const cols = this.cols;
    cols[0] = fr.colors.a; cols[1] = fr.colors.b; cols[2] = fr.colors.c;
    const r = (((v + s.drops) % 3) + 3) % 3;
    for (let i = 0; i < 3; i++) norm(cols[(r + i) % 3], this.target[i]);
    const kc = this.routed ? 1 - Math.exp(-dt * 1.5) : 1;
    this.routed = true;
    // (the cooler of the two leads; while the palette changes the lead goes over from one to the other)
    norm(cols[1], this.deep[0]); norm(cols[2], this.deep[1]);
    const lead = ease(0.5 + 2 * (coolness(this.deep[1]) - coolness(this.deep[0])));
    this.tmpC.copy(this.deep[0]).lerp(this.deep[1], lead); this.deep[1].lerp(this.deep[0], lead); this.deep[0].copy(this.tmpC);
    const warm = ease((-0.05 - coolness(this.deep[0])) / 0.45) * 0.86; // (red, gold and inferno have nothing cool: down there they are steel)
    this.deep[0].lerp(this.steel, warm); this.deep[1].lerp(this.steel, warm * 0.8);
    for (let i = 0; i < 2; i++) this.low[i].lerp(this.deep[i], kc);
    for (let i = 0; i < 3; i++) this.hue[i].lerp(this.target[i], kc);
    S.uR0.value.copy(this.low[0]).lerp(this.white, 0.22);
    S.uR1.value.copy(this.low[1]).lerp(this.low[0], 0.5);
    S.uR2.value.copy(this.low[0]).multiplyScalar(0.85);
    S.uR0.value.lerp(this.hue[0], 1 - P.cool); S.uR1.value.lerp(this.hue[1], 1 - P.cool); S.uR2.value.lerp(this.hue[2], 1 - P.cool);

    // ---- phrase changes: the stage's shapes ----
    const gateShapeT = GATE_SHAPES[at4(v)], ringShapeT = RING_SHAPES[((v % 6) + 6) % 6];
    if (fr.variant !== this.lastVariant) {
      const fresh = this.lastVariant < 0;
      this.lastVariant = fr.variant;
      if (fresh) { S.uGateShape.value = gateShapeT; S.uRingShape.value = S.uRingShapeB.value = ringShapeT; S.uRingMorph.value = 1; }
    }
    // (one change of the ring's shape at a time: the next waits until the last is done)
    if (S.uRingMorph.value >= 1 && S.uRingShape.value !== ringShapeT) { S.uRingShapeB.value = S.uRingShape.value; S.uRingShape.value = ringShapeT; S.uRingMorph.value = 0; }
    S.uRingMorph.value = Math.min(1, S.uRingMorph.value + db * 0.25);
    S.uGateShape.value += (gateShapeT - S.uGateShape.value) * (1 - Math.exp(-dt * 1.2));

    // ---- its own exit and entrance: through the mirror ----
    // How far under: its exit, or its entrance played backwards. 0 while no own move plays, so every term of the
    // move below adds exactly 0 at exit 0 and at arrive 1. Everything is a pure function of this value (and of
    // the moment, which changes only at rest): a change that runs back undoes it, and no state is kept.
    // (It is up within four beats however long the entrance is, so that a short intro still has its laser; brought in on
    // a track's drop, within the first beat.)
    const came = fr.own ? Math.min(1, fr.arrive * Math.max(1, fr.moveBeats / (4 - 3 * P.rush))) : fr.arrive;
    const moved = !fr.own ? 0 : fr.exit > 0 ? fr.exit : 1 - came;
    // (and the story's own dip through it, in the groove: the same way down and up, with a splash as it goes through)
    const gone = dip > 0 ? 1 - (1 - moved) * (1 - dip) : moved;
    const dEase = gone * gone * (3 - 2 * gone);            // slow out of its place, slow into the floor
    // on a drop it bursts up through the surface: fast out of the floor, a tenth of the way over its place, then
    // home (a back-out ease of arrive, written in `gone` so that it is exactly 0 at arrive 1)
    const burst = fr.exit > 0 ? 0 : fr.moment === 'drop' ? 1 : P.rush;
    const sk = dEase + (gone * gone * ((SINK.BACK + 1) * gone - SINK.BACK) - dEase) * burst;
    // the seam where it cuts the mirror: lit from its approach until the last of it is under
    const seam = ease(gone / 0.3) * (1 - ease((gone - 0.8) / 0.2));
    // the ripples run out over the move, going in as coming out (their radius by the move's own clock, 1 at
    // rest either way), seen from the first touch to the end
    const run = !fr.own ? 1 : fr.exit > 0 ? fr.exit : fr.arrive;
    const rip = ease((moved - 0.2) / 0.2) * (1 - ease((moved - 0.75) / 0.25));
    S.uSink.value.set(seam, SINK.RING_R0 + SINK.RING_R1 * run, rip, 0);
    const depth = sinkDepth(P);

    // ---- the camera ----
    this.drift = (this.drift + dt * (0.25 + 0.75 * inten));
    const yaw = P.yaw + Math.sin(this.drift * 0.21) * 0.05;
    // (its true height over the surface, below 0 under it. It goes right through: a lens that kept off the surface would
    // come out as far on its other side, and the whole hall would jump by that. It is the floor's own sheet that keeps off
    // the lens, or the lens would cut it open: that close it is a perfect mirror, which looks the same wherever it lies)
    const trueH = (P.camH + Math.sin(this.drift * 0.17 + 1.0) * 0.12) * Math.max(-1, Math.min(1, P.side));
    const camH = Math.abs(trueH);
    this.floor.position.y = Math.min(0, camH - 0.05);
    const dist = P.dist - kick * 0.3;
    this.camera.position.set(Math.sin(yaw) * dist, FLOOR_Y + camH, Math.cos(yaw) * dist);
    // right at the surface it looks level, so the hall and its mirror image change places unseen
    // (in its own move it looks down after the logo)
    this.camera.lookAt(0, FLOOR_Y + camH + (P.look - P.camH - SINK.LOOK * dEase) * pitch, 0);
    this.camera.rotateZ(P.roll * pitch);
    this.camera.updateProjectionMatrix();
    if (!up) {
      // under the floor: the same hall, turned over
      const e = this.camera.projectionMatrix.elements;
      e[1] = -e[1]; e[5] = -e[5]; e[9] = -e[9]; e[13] = -e[13];
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    }
    S.uSide.value = up ? 1 : -1;
    // close to the surface it is no mirror to the logo: its half beyond it is seen through it (turned over, in the picture
    // the floor mirrors), so the frame that turns the picture over shows the same whole logo as the one before
    const through = 1 - ease(away / 0.35);
    S.uThrough.value = through;
    const aim = ease(away / 0.8);                              // (what is aimed at the logo turns over with it: it is dark at the surface)
    S.uLens.value.set(away >= 1 ? -1.6 * S.uSide.value : Math.max(-1.6, Math.min(1.6, -trueH * 3.2)), 1, 2.4 * Math.exp(-since * 7));

    // ---- the logo: hovers, sways, faces the camera; a shove on the kick; it spins in the build ----
    // (whole turns, faster and faster, each one from a beat to a beat with a look at us before it: it faces the front on
    // every bar line and through the breath)
    if (this.turnLen > 0) {
      this.turnAt += db * (inDrop ? 14 : 1);
      if (this.turnAt >= this.turnLen) this.turnAt = this.turnLen = 0;
    }
    if (s.chapter === 'build' && this.turnLen === 0 && a.beatPhase < 0.2) {
      const len = s.p < 0.25 ? 8 : s.p < 0.5 ? 4 : s.p < 0.78 ? 2 : 1;
      if (((a.beatIndex % len) + len) % len === 0 && (s.toDrop === null || s.toDrop - len > 1.5)) { this.turnLen = len; this.turnAt = a.beatPhase; }
    }
    const spin = this.turnLen > 0 ? TAU * ease((this.turnAt / this.turnLen - 0.2) / 0.8) : 0;
    const L = this.logoRig, size = P.logoS * (1 + kick * 0.012) * (1 - 0.38 * inball);   // (small enough for the ball it goes into)
    const swing = 1 - 0.6 * P.ball;
    // (the nod on the kick slides every reflection down the letters and back)
    this.eul.set(Math.sin(this.drift * 0.31) * 0.05 * swing - kick * 0.035, yaw * 0.5 + Math.sin(this.drift * 0.23) * 0.10 * swing + spin + SINK.TURN * dEase, Math.sin(this.drift * 0.19) * 0.02);
    const h = P.logoY * away + Math.sin(this.drift * 0.5) * 0.10 * Math.min(1, P.logoY) * away - depth * sk, lift = BALL_UP * P.logoS * inball;
    L.matrix.compose(this.nil, this.tmpQ.setFromEuler(this.eul), this.one.set(size, size, size));
    // (under the floor the picture is turned over, so the logo is too: it stays upright)
    if (!up) { const e = L.matrix.elements; e[1] = -e[1]; e[5] = -e[5]; e[9] = -e[9]; }
    L.matrix.setPosition(0, FLOOR_Y + h + lift, kick * 0.25 * P.logoS);
    L.matrixWorldNeedsUpdate = true;
    L.updateMatrixWorld();
    S.uLogoM.value.copy(L.matrix);
    S.uLogoInv.value.copy(L.matrix).invert();
    S.uLogoS.value = size;
    S.uLogoH.value = h + lift;

    // ---- the mirror ball behind it ----
    // (it rolls forward over the letters until they are in the middle of it, just as large as that takes, and back again)
    const face = yaw * 0.5, bz = BALL_BACK * P.logoS * (1 - inball), whole = BALL_R * P.ballS * P.logoS, br = whole + (Math.min(whole, BALL_IN * P.logoS) - whole) * inball;
    S.uInBall.value = ease(P.inball * 2.2);   // (its shade, as all the light, takes the whole glide: let go with the place it would come back in a flash)
    S.uBallC.value.set(-Math.sin(face) * bz, FLOOR_Y + h + BALL_UP * P.logoS, -Math.cos(face) * bz, br);
    this.ballSpin = (this.ballSpin + db * TAU / 48 * (1 + 0.35 * Math.min(2, Math.max(0, s.drops - 1))) * (1 - 0.6 * P.inball)) % SPIN_WRAPS.laser;
    S.uBall.value.set(this.ballSpin, P.ball);
    S.uMoons.value = P.moons;
    const body = br * 0.985 * ease((P.ball - 0.8) / 0.2) + 1e-4;
    this.core.position.set(S.uBallC.value.x, S.uBallC.value.y, S.uBallC.value.z);
    this.core.scale.setScalar(body);
    S.uTile.value = P.tile;
    S.uHeat.value = P.heat * (1 - breath);

    // ---- sky dome follows the camera ----
    this.sky.position.copy(this.camera.position);

    // ---- the light, the air ----
    S.uLv.value.set(P.hall * lit, P.ring * lit, P.studio * (1 - 0.9 * breath), P.haze * (1 - 0.7 * breath));
    S.uAir.value.set(P.fog, 0.15 + 0.85 * inten * (1 - calm * 0.5), P.rise);
    S.uChop.value = P.chop;
    this.bloom = P.bloom;
    this.split = 0.15 + 0.35 * Math.exp(-since);

    // ---- the hall moves with the journey ----
    // A gate passes the logo every bar at full speed. The director wraps its travel every
    // 4096 beats; that is a jump of 1024 * GATE_SP here, a whole number of hall lengths
    // (NG divides 1024) and of floor tiles, so the wrap is invisible.
    this.extra += db * P.pace;
    S.uGateTravel.value = ((journey(fr) + this.extra) * GATE_SP * 0.25) % (GATE_SP * NG * 8);
    const held = 1 - 0.75 * Math.min(1, P.inball * 4);
    S.uGateFlash.value = kick * 0.35 * held + bang * 0.3;
    S.uRingPulse.value = pulse * 0.6 * held + bang * 0.4;
    const ds = dt * (0.04 + 0.22 * inten);
    this.ringSpin = (this.ringSpin + ds * 0.6) % SPIN_WRAPS.ring;
    this.spinA = (this.spinA + ds * 0.5) % SPIN_WRAPS.laser;
    this.spinB = (this.spinB + ds * 1.3) % SPIN_WRAPS.laser;
    S.uRingSpin.value = this.ringSpin;
    S.uBeatIdx.value = ((a.beatIndex % 192) + 192) % 192;
    S.uRim.value = kick * 0.6 + bang * 0.6;

    // ---- the gates' shutters: on every bar line the next one ahead slams open ----
    S.uDoors.value = P.doors;
    const door = S.uDoor.value;
    let next = -1, nz = -1e9;
    for (let k = 0; k < NG; k++) {
      const z = GATE_FAR + (((k * GATE_SP + S.uGateTravel.value) % (GATE_SP * NG)) + GATE_SP * NG) % (GATE_SP * NG);
      if (z < GATE_FAR + 12) { this.opening[k] = 0; door[k] = 0; }
      else if (z > -7) this.opening[k] = 1;              // none comes near with its shutters down
      else if (!this.opening[k] && z > nz) { nz = z; next = k; }
      if (this.opening[k]) door[k] = Math.min(1, door[k] + db * 3.2);
    }
    if (next >= 0 && a.onBeat && (a.beatInBar === 0 || (a.beatInBar === 2 && P.pace > 0.5))) this.opening[next] = 1;

    // ---- rings on the mirror: every kick, the drops that fall in, the drop ----
    for (const q of S.uRip.value) { q.z = Math.min(RIPPLE_LIFE, q.z + dt); if (q.z >= RIPPLE_LIFE) q.w = 0; }
    this.ringAge += dt;
    if ((this.sunk < 0.5) !== (gone < 0.5) && dip > 0) this.ring(0, 0, 2.2);   // (the splash)
    this.sunk = gone;
    S.uDrowned.value = dip > 0 ? ease((gone - 0.55) / 0.4) * (1 - moved) : 0;
    if (dropped) this.ring(0, 0, 3.0);
    // (a kick can be heard a little before its beat: one ring for the two)
    else if ((a.onKick || (a.onBeat && a.kick > 0.6)) && this.ringAge > 0.2) { this.ringAge = 0; this.ring(0, S.uBallC.value.z * P.ball, P.ripple * (0.5 + 0.5 * inten)); }
    this.drip += db * Math.min(1, P.beads);
    if (this.drip > 1.5) { this.drip -= 1.5; const an = this.roll() * TAU, q = 2.5 + 8 * this.roll(); this.ring(Math.cos(an) * q * 1.2, Math.sin(an) * q, 0.35 + 0.4 * this.roll()); }

    // ---- light sweeps across the letters: one per bar with the kick, a slow one in a breakdown ----
    const bp = a.barPhase;
    S.uSweep.value.x = Math.min(1, bp * 1.7);
    S.uSweepAmt.value.x = (bp < 0.6 ? Math.sin(Math.min(1, bp / 0.6) * Math.PI) : 0) * inten * (1 - calm * 0.8) * P.sweep;
    this.sweepSlow += dt * 0.07;
    if (this.sweepSlow > 1) this.sweepSlow -= 1;
    const ss = this.sweepSlow;
    S.uSweep.value.y = ss;
    S.uSweepAmt.value.y = Math.sin(ss * Math.PI) * (0.35 + 0.65 * calm);

    // ---- lasers ----
    const bi = a.beatIndex, m8 = function (n: number): number { return ((n % 8) + 8) % 8; };
    const snapped = POSES[m8(bi - 1)] + (POSES[m8(bi)] - POSES[m8(bi - 1)]) * snap;
    const open = snapped + (0.5 + 0.5 * Math.sin(this.drift * 0.35) - snapped) * P.slow;
    const step = ((((bi - 1) % (NB * 2)) + NB * 2) % (NB * 2) + snap);
    const pattern = P.slow > 0.5 ? 2 : at4(v + (s.chapter === 'peak' || inDrop ? Math.floor(a.beatIndex / 8) + 1 : 0));
    const barAt = Math.floor(bi / 4), barIn = ease((bi + a.beatPhase - barAt * 4) / 0.45);
    // the one that hunts: it finds the logo on the intro's sixth beat, and once it has it, it has it
    this.seek += db;
    if (s.chapter === 'intro') {
      const k = first ? 1 : 1 - Math.exp(-db * 8);
      this.lost += (1 - ease((s.beatsIn - 1) / 5) - this.lost) * k;
      this.found += (ease((s.beatsIn - 5.2) / 0.6) - this.found) * k;
    }
    // while the ball rolls over the word and back the hall holds its breath: beams, lasers and gates burn steadily, or word,
    // ball and beams together would flash the wall
    const steady = 1 - Math.min(1, P.inball * 4);
    const now = inDrop ? W : P;                               // (on the drop they all let go at once)
    for (let i = 0; i < NB; i++) {
      // what this laser is to do, and how much of it
      const hunt = Math.min(1, Math.max(0, now.hunt - i)), lock = Math.min(1, Math.max(0, now.lock - i) * 2);
      const job = hunt > 0 ? HUNTING : lock > 0 ? LOCKED : pattern;
      const full = hunt > 0 ? hunt : 1;
      let was = this.prog[i];
      if (was !== job && (dropped || first || this.amt[i] < 0.03)) {
        // (a laser finds the logo on a beat)
        if (job !== LOCKED || a.onBeat || first) { this.prog[i] = was = job; this.amt[i] = dropped || first ? full : 0; }
      }
      const go = was === job ? full : 0;
      this.amt[i] += (go - this.amt[i]) * (1 - Math.exp(-db * (was === LOCKED && go ? 14 : 6)));
      const o = this.beamO, d = this.beamD;
      let bright: number, len = BEAM_LEN, hit = 0, reach = BEAM_LEN;
      if (was === LOCKED) {
        // from the fins on both sides, from far down the hall to beside us
        const row = (i >> 1) % 12, sx = i & 1 ? 1 : -1;
        o.set(sx * 12.2, FLOOR_Y + 0.9 + ((row * 5) % 12) * 0.92, i ? -25 + ((row * 7) % 12) * 2.7 : -5);
        this.corner(this.lockOf[i], this.tmpV);
        d.copy(this.tmpV).sub(o); len = Math.max(d.length(), 0.01); d.divideScalar(len);
        hit = 1 - dEase; reach = len;
        bright = 0.30 + 0.35 * a.beat + 0.35 * P.heat + 1.1 * Math.exp(-Math.max(0, now.lock - i) * 1.3);
        // in the breath one is left
        bright = i ? bright * (1 - 0.98 * breath) : bright + (1.1 - bright) * breath;
      } else if (was === HUNTING) {
        const src = HUNTERS[Math.min(i, 2)];
        o.set(src[0], src[1], src[2]);
        // it searches the dark, finds an edge, and goes on to the next one with every bar
        const n = barAt + i * 3;
        this.corner(this.huntOf[m8(n - 1)], this.tmpW);
        this.corner(this.huntOf[m8(n)], this.tmpV);
        this.tmpV.lerp(this.tmpW, 1 - barIn);
        const lost = i ? 0 : this.lost, at = this.seek;
        this.tmpV.x += lost * 9 * Math.cos(at * 0.55); this.tmpV.y += lost * (0.9 + 1.9 * Math.sin(at * 0.8 + 0.4)); this.tmpV.z += lost * 2;
        d.copy(this.tmpV).sub(o); len = Math.max(d.length(), 0.01); d.divideScalar(len);
        hit = (i ? 1 : this.found) * (1 - dEase);
        reach = hit < 1 ? Math.max(len, 60) : len;             // it passes the logo by until it has found it
        bright = 0.42 + 0.75 * a.kick;
      } else {
        this.beam(was, i, open, step);
        // a chase that steps round on every beat; in a breakdown only every third beam stays
        const on = (((i + bi) % 3) + 3) % 3 === 0 ? 1 : 0.28;
        const keep = i % 3 === 0 ? 1 : Math.min(1, Math.max(0, (inten - 0.3) / 0.35)) * (1 - P.slow);
        bright = P.lasers * (keep * (0.12 + 0.5 * inten * (0.35 + 0.65 * (on + (0.52 - on) * (1 - steady)) * (0.4 + 0.6 * a.beat * steady))) + bang * 0.2 * keep);
      }
      S.uBeamA.value[i].set(o.x, o.y, o.z, bright * this.amt[i] * (was === LOCKED || was === HUNTING ? aim : 1));
      S.uBeamB.value[i].set(d.x, d.y, d.z, i % 4 === 0 ? 0.85 : 0);
      S.uBeamL.value[i].set(len, hit, reach);
    }
    // the beams the chrome throws back
    // (either the lasers' own, split on the logo, or the ball's: one kind goes out before the other comes, but on the drop)
    const ballT = inDrop || P.rays > 0.002;
    if (dropped) { this.onBall = true; this.balls = 1; this.splits = 0; }
    this.balls += ((this.onBall && ballT ? 1 : 0) - this.balls) * (1 - Math.exp(-db * 7));
    this.splits += ((!this.onBall && !ballT ? 1 : 0) - this.splits) * (1 - Math.exp(-db * 7));
    if (this.onBall !== ballT && (this.onBall ? this.balls : this.splits) < 0.03) this.onBall = ballT;
    S.uRayBall.value = this.onBall ? 1 : 0;
    S.uRay.value.set((P.split + (1 - P.split) * breath) * this.splits, P.rays * this.balls * (0.45 + 0.55 * a.beat * inten * steady) * (1 - 0.4 * P.inball) * (1 - dEase), 1 - Math.pow(1 - Math.min(1, since / 0.7), 3), 1 - ease(P.ball / 0.9));
    // the wheel steps round on every beat and leans in or out on every bar line, all of it together
    const inBar = ease((a.beatInBar + a.beatPhase) / 0.7), lean = POSES[m8(barAt - 1)] + (POSES[m8(barAt)] - POSES[m8(barAt - 1)]) * inBar;
    S.uWheel.value.set(((((bi - 1) % 32) + 32) % 32 + snap) * TAU / 32, -0.2 + 0.95 * lean);

    // ---- light shafts from above ----
    for (let i = 0; i < NS; i++) {
      const ph = this.drift * (0.18 + i * 0.05) + i * 1.7;
      const ax = SPOT_X[i];
      const az = SPOT_Z[i];
      // (under the floor the surface is over us: there they fall in through it, one of them much stronger than the rest)
      const apex = this.tmpV.set(ax * 0.9, up ? 11.4 : FLOOR_Y - 0.6, az - 3);
      const tx = ax * 0.35 + Math.sin(ph) * 3.0;
      const tz = az * 0.5 + Math.cos(ph * 1.3) * 2.5;
      const dir = this.beamD.set(tx - apex.x, up ? FLOOR_Y - apex.y : 13.4, tz - apex.z);
      const len = dir.length();
      dir.divideScalar(len);
      const half = 0.13 + 0.03 * Math.sin(ph * 0.7);
      const m = this.shafts[i];
      m.position.copy(apex);
      this.tmpQ.setFromUnitVectors(this.down, dir);
      m.quaternion.copy(this.tmpQ);
      const rb = Math.tan(half) * len * 1.15;
      m.scale.set(rb, len * 1.15, rb);
      const bright = P.shafts * ease(away * 1.6) * (1 - breath) * (1 + ((i === 1 ? 1.5 : 0.35) - 1) * P.cool) * (0.3 + 0.2 * calm + 0.35 * pulse * (i % 2 === (bi & 1) ? 1 : 0.3)) * (1 + bang);
      S.uSpotA.value[i].set(apex.x, apex.y, apex.z, Math.cos(half));
      S.uSpotB.value[i].set(dir.x, dir.y, dir.z, bright);
      const su = this.shaftU[i];
      // each shaft has one colour, the same in its cone, its dust, its pool and its highlight
      if (i === 3) su.uCol.value.copy(S.uR0.value).lerp(S.uR2.value, 0.5);
      else su.uCol.value.copy(i === 0 ? S.uR0.value : i === 1 ? S.uR2.value : S.uR1.value);
      su.uBright.value = bright * 0.3;
    }

    // ---- sparks and drops ----
    S.uSparkAge.value = Math.min(10, since / bps);
    S.uSparkAt.value.set(0, Math.max(FLOOR_Y + h, FLOOR_Y + 0.05), 0, size);
    S.uShower.value = P.shower * (1 - dEase);
    S.uCrown.value.set(Math.min(10, since / bps), P.logoS);
    const bd = S.uBeads.value;
    const floated = bd.y + db * (0.012 + 0.03 * P.vortex);
    if (P.beads > 0.9 && P.vortex < 0.05) for (let i = 0; i < 2; i++) { // a giant melts into the surface
      const melt = 1.6 / (Math.max(8.5, S.uLogoH.value + 6) + 2.6);   // (giantY: this much of its way is left when its middle is in the surface)
      const was = bd.y * HERO_RATE + i * 0.5 + melt, then = floated * HERO_RATE + i * 0.5 + melt;
      if (Math.floor(then) > Math.floor(was)) this.ring((i - 0.5) * 10.4, 4.2, 1.6);
    }
    // the great one sets out on its beat of the track's own count, or not at all: that is settled there, by the room there is,
    // and no length that is told late, lost or passed changes it. Under way it only rises, through a DJ's loop as well; after
    // a cue that leaves it out of its round it dwindles where it is, and the next one sets out on its beat
    const calmly = s.chapter === 'breakdown', b0 = s.beatsIn - GREAT.FIRST, into = b0 - Math.floor(b0 / GREAT.EVERY) * GREAT.EVERY;
    const setOut = b0 - this.great * GREAT.BEATS, astray = calmly && this.great < 1 && Math.abs(setOut - Math.max(0, Math.round(setOut / GREAT.EVERY)) * GREAT.EVERY) > 8.25;
    if (this.great < 1 && this.greatS < 0.03) this.great = 2;
    if (this.great >= 1) {
      if (calmly && b0 >= 0 && into < 1 && (s.beatsLeft === null || s.beatsLeft > GREAT.ROOM)) { this.great = into / GREAT.BEATS; this.greatS = 1; }
    } else {
      const wasAt = this.great, melt = 1 - 1.6 / (Math.max(8.5, S.uLogoH.value + 6) + 2.6);
      this.great += db / GREAT.BEATS * (1 + 2 * P.vortex);
      if (wasAt < melt && this.great >= melt && P.beads * this.greatS > 0.3) this.ring(this.camera.position.x * 4.6 / P.dist, this.camera.position.z * 4.6 / P.dist, 2.2);
    }
    this.greatS += ((astray ? 0 : 1) - this.greatS) * (1 - Math.exp(-db * 2.2));
    S.uGreatS.value = this.greatS;
    S.uGreat.value = this.great;
    bd.set(P.beads * (1 - 0.85 * breath), floated, bd.z + db * (0.05 + 0.55 * P.vortex * P.vortex), P.vortex);

    // ---- coloured lights round the logo ----
    for (let i = 0; i < 3; i++) {
      const ph = this.drift * (0.5 + i * 0.17) + i * 2.1;
      S.uLightP.value[i].set(Math.sin(ph) * 7, FLOOR_Y + P.logoY + 1.6 + Math.cos(ph * 1.3) * 3, 3 + Math.cos(ph) * 2.5);
      S.uLightC.value[i].copy(i === 0 ? S.uR0.value : i === 1 ? S.uR1.value : S.uR2.value).multiplyScalar(0.5 + 0.8 * pulse + 0.5 * bang);
    }
    this.mirror();
  }

  /** Draws the hall as the floor sees it, into uRefl. In no page (a test) there is no renderer, and no picture. */
  private mirror(): void {
    const px = this.S.uPx.value, r = pageRenderer;
    if (r) {
      const m = this.under, cam = this.camera, back = r.getRenderTarget();
      cam.updateMatrixWorld();
      m.projectionMatrix.copy(cam.projectionMatrix);
      m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
      m.matrixWorld.multiplyMatrices(this.flip, cam.matrixWorld);
      m.matrixWorldInverse.copy(m.matrixWorld).invert();
      // (the larger one is made with the scene's first picture, not on the frame that first needs it. It comes in as soft as
      // the other: read a level up, with every width that of the other's pixel. As the surface clears it goes over to its
      // own sharpness and to the page's pixel)
      if (!this.sharpMade) { r.initRenderTarget(this.sharp); this.sharpMade = true; }
      const through = this.S.uThrough.value, to = through > 0 ? this.sharp : this.refl, soft = to.height / this.refl.height;
      this.S.uRefl.value = to.texture;
      this.S.uReflLod.value = Math.log2(soft) * (1 - through);
      px.set(to.width, to.height);
      this.S.uFoot.value = soft + (to.height / Math.max(1, U.uRes.value.y) - soft) * through;
      this.S.uInMirror.value = 1;
      this.S.uMirror.value = 0.65 * this.shown.cool;   // (under the floor the logo's other self stays in the background)
      r.setRenderTarget(to);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(this.scene, m);
      r.setRenderTarget(back);
      this.S.uMirror.value = this.S.uInMirror.value = 0;
      this.S.uFoot.value = 1;
    }
    px.copy(U.uRes.value);
  }
}
