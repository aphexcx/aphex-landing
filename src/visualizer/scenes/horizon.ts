// Horizon: the APHEX monument stands on the horizon line of an endless valley, far off, at the end of a mirror
// road, and over it the sun and the moon meet. One full-screen shader, all analytic.
//
// Its story (Frame.story), one state for each chapter; every state can hold for as long as the music stays in it:
//   intro      night: an empty road under the stars, the monument a black shape against a glow that grows
//   groove     the sun comes up behind it; every kick sends a ring of light out over the hills
//   breakdown  the sun hangs low in a violet sky; we lift off the road and drift over a valley full of mist while a
//              huge pale moon rises. In the middle of a long one the mist wells up over the monument, and lets it go again
//   build      the moon slides over the sun, a little on every beat; its shadow races down the valley towards us,
//              the stars and the valley's lamps come out, and we dive back to the road. The shadow takes the monument
//              on its way: it sinks into the ground, and the valley is empty until the drop
//   drop       total eclipse: the monument bursts out of the ground as wide as the valley and burns, white light
//              streams out around the moon
//   peak       the eclipse stays: long rays sweep the sky, the road is a river of light, meteors come down on the beat
//   outro      sun and moon move apart, the sun goes under, and the valley lies in quiet moonlight
// A second breakdown and a second drop are the same, bigger: a larger moon, curtains of aurora, the planets in a line.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { Stock } from '../stock';
import { Chapter, falls, midway, Story } from '../story';
import { HorizonHint } from './horizon-hint';

/** World units travelled per beat. */
const SPEED = 4;
/** Where the sun and the moon have gone at the end of its sunset: under the horizon, whatever their size. */
const SET_EL = -0.5;
/** How deep the monument stands in the ground when it erupts (its top is 20 over its centre, which is 16 up). */
const SUNK = -40;
/** The eruption's overshoot (a back-out ease): the monument rises 2.1 past its place and settles into it. */
const BACK = 1.2;
/** The page's bloom on this scene, but for the eclipse. */
const BLOOM = 0.8;
/** The least radius (radians) and size the shader is ever given: it divides by them. */
const LEAST = 0.02;
/** The shadow's front this far down the valley: none of it is seen. */
const NO_SHADOW = 300;

/**
 * Everything the picture is made of at one moment. A chapter says where each of these should be (aim), as a function
 * of the story alone; what is shown is on its way there from the picture before the chapter began, always between the two.
 */
interface Pose {
  // the camera: its height and side offset, its bank, how far over the horizon and how far to the side it looks, its lens
  h: number; x: number; roll: number; pitch: number; yaw: number; foc: number;
  // the monument: its size (1: as wide as the valley), lit from within, burning, moonlit
  size: number; lit: number; burn: number; silver: number;
  // the sun: azimuth, elevation, radius (radians), its slats
  sunAz: number; sunEl: number; sunR: number; slats: number;
  // the moon: the same, and how full it is (-1 new, 1 full)
  moonAz: number; moonEl: number; moonR: number; full: number;
  // the sky: night, the violet dusk, the glow before a dawn
  night: number; violet: number; glow: number;
  // the land: how wide the valley is, its mountains, the wire grid, mist, the river of light, the still lake, small lamps
  valley: number; relief: number; wire: number; mist: number; river: number; lake: number; town: number;
  // the bank of cloud that comes up out of the mist before the monument (0: none, 1: it stands over the letters)
  bank: number;
  // what plays in it: the kick's rings, searchlights, long rays, meteors, aurora, planets, embers, more speed (beats a beat)
  rings: number; beams: number; rays: number; meteors: number; aurora: number; planets: number; embers: number; rush: number;
  // the eclipse: how far the corona reaches, where the shadow's front is and how dark it is behind it; the second time
  reach: number; front: number; shadow: number; stake: number;
  // the light: all of it (down to a fifth in the breath before a drop), the corona's share, the drop's burst, a bead of
  // the sun on a phrase line; how high the monument stands over its place (< 0: still in the ground); the camera's shake
  light: number; crown: number; burst: number; glint: number; lift: number; shake: number;
}
const KEYS: Array<keyof Pose> = ['h', 'x', 'roll', 'pitch', 'yaw', 'foc', 'size', 'lit', 'burn', 'silver', 'sunAz', 'sunEl', 'sunR', 'slats',
  'moonAz', 'moonEl', 'moonR', 'full', 'night', 'violet', 'glow', 'valley', 'relief', 'wire', 'mist', 'bank', 'river', 'lake', 'town', 'rings', 'beams',
  'rays', 'meteors', 'aurora', 'planets', 'embers', 'rush', 'reach', 'front', 'shadow', 'stake',
  'light', 'crown', 'burst', 'glint', 'lift', 'shake'];

/** The road by night: what the show is before anything has happened. The chapters are written as changes to it. */
const NIGHT_ROAD: Pose = {
  h: 1.6, x: 0, roll: 0, pitch: 0.125, yaw: 0, foc: 1.25, size: 0.34, lit: 0, burn: 0, silver: 0,
  sunAz: 0, sunEl: -0.3, sunR: 0.2, slats: 1, moonAz: 0.5, moonEl: -0.45, moonR: 0.3, full: 0.6,
  night: 1, violet: 0, glow: 0.35, valley: 0.2, relief: 1.1, wire: 0.4, mist: 0, bank: 0, river: 0, lake: 0, town: 1,
  rings: 0.35, beams: 0, rays: 0, meteors: 0.07, aurora: 0, planets: 0, embers: 0, rush: 0,
  reach: 0.7, front: NO_SHADOW, shadow: 0, stake: 0, light: 1, crown: 1, burst: 0, glint: 0, lift: 0, shake: 0,
};

/** A place to look from. A shot lasts two phrases (Frame.variant); the camera crosses the road between the two. */
type Shot = Partial<Pose>;
const GROOVE: Shot[] = [
  // low over the mirror road, the banded sun behind the letters
  { h: 1.7, x: 0, pitch: 0.125, beams: 1 },
  // a ringed planet in the sky, the camera off to one side
  { h: 3.2, x: 3.5, roll: -0.05, pitch: 0.15, planets: 1, beams: 0.9 },
  // high over the valley
  { h: 14, x: 0, pitch: 0.055, relief: 1.35, beams: 0.8 },
  // a long lens: the sun fills the end of the road
  { h: 2.6, x: -2, roll: 0.02, pitch: 0.15, foc: 1.65, beams: 0.5 },
  // banking over the hills' feet
  { h: 7, x: -9, roll: 0.075, pitch: 0.09, relief: 1.25, planets: 1, beams: 1 },
];
const PEAK: Shot[] = [
  // low on the river, the eclipse high over the letters
  { h: 1.9, x: 0, pitch: 0.24 },
  // from high up, a wide lens: the river winds away under us to the letters
  { h: 34, x: 4, roll: -0.03, pitch: 0.055, foc: 0.86 },
  // the eclipse and the letters off to one side, the rays across the rest of the sky
  { h: 5, x: -5, roll: 0.05, pitch: 0.235, yaw: 0.27 },
  // a long lens on the corona: the eclipse has the picture to itself, the letters stand under its lower edge
  { h: 2.4, x: 1.5, pitch: 0.50, foc: 1.6 },
  // the other side, banked, the ringed planet up
  { h: 9, x: 7, roll: -0.09, pitch: 0.20, yaw: -0.24, planets: 1, foc: 1.1 },
  // wide and low: the whole sky of rays
  { h: 1.2, x: 4, roll: -0.03, pitch: 0.29, foc: 0.98 },
];

/** Where a breakdown has come to at its end, and a build begins: the sun half under, the moon high beside it. */
const DUSK = { sunEl: 0.005, moonAz: 0.4, moonEl: 0.33, moonR: 0.32, full: 0.8, h: 33, pitch: 0.165, yaw: 0.21, night: 0.55 };
const ECLIPSE_EL = 0.42;

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
/** Smoothstep of x over 0..1 (exactly 0 at and under 0). */
function ease(x: number): number { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); }
function mix(a: number, b: number, k: number): number { return a + (b - a) * k; }

/**
 * Where everything should be at this moment of the story: a pure function of it. `v` picks the shot (Frame.variant
 * and the visit's seed), `t` drifts what floats, `shove` (0 on a beat and before the next) is the step of this beat,
 * `phrase` the beats since the music's last phrase line.
 */
function aim(s: Readonly<Story>, v: number, t: number, shove: number, phrase: number): Pose {
  const p = clamp(s.p, 0, 1), beats = Math.max(0, s.beatsIn);
  const o: Pose = Object.assign({}, NIGHT_ROAD);
  const side = (v & 1) ? -1 : 1;
  const shot = function (list: Shot[]): void {
    const n = Math.floor(v / 2);
    Object.assign(o, list[((n % list.length) + list.length) % list.length]);
    o.x *= side; o.roll *= side; o.yaw *= side;
  };
  // how far through something that takes `len` beats, or the chapter where that is shorter
  const by = function (len: number): number { return Math.max(beats / len, p); };

  if (s.chapter === 'intro') {
    o.glow = 0.35 + 0.65 * ease(p);
    o.night = 1 - 0.25 * ease(p * 1.2 - 0.2);
    o.h = 1.6 + 1.2 * ease(p);
    o.pitch = mix(0.52, 0.125, ease(by(28)));                            // it opens on the stars alone, and comes down to the road
  } else if (s.chapter === 'groove') {
    shot(GROOVE);
    // the sun comes up over the first six bars, then climbs a little for as long as this lasts. Only after the
    // night of the intro does it begin under the horizon
    const start = s.from === 'intro' ? -0.22 : 0.04;
    const up = ease(beats / 24);
    o.sunEl = mix(start, 0.1, up) + 0.15 * p;
    o.night = s.from === 'intro' ? 0.75 * (1 - ease(beats / 20)) : 0;
    o.glow = s.from === 'intro' ? 1 - up : 0;
    o.wire = 1; o.rings = 1; o.town = 0.6; o.meteors = 0.05; o.violet = 0.32 * up;
  } else if (s.chapter === 'breakdown') {
    const again = Math.min(s.drops, 1);
    // the moon was already up when this follows the eclipse
    const risen = s.from === 'peak' || s.from === 'drop' || s.from === 'outro' ? 0.55 : 0;
    // we lift off and the moon comes over the hills in the first ten bars; then everything goes on with the chapter: the
    // moon climbs, fills and nears, the sun sinks, the night comes, and we rise
    const rise = Math.max(risen, 0.62 * ease(by(40) * 1.1) + 0.38 * p);
    o.h = mix(21, DUSK.h, p) - 8 * (1 - ease(beats / 40)) + 3.5 * Math.sin(t * 0.17);
    o.x = 9 * Math.sin(t * 0.083);
    o.roll = 0.035 * Math.sin(t * 0.11);
    o.pitch = mix(0.085, DUSK.pitch, p) + 0.012 * Math.sin(t * 0.13);
    o.yaw = mix(0.13, DUSK.yaw, p) + 0.05 * Math.sin(t * 0.09);
    o.sunEl = mix(0.055, DUSK.sunEl, p); o.sunR = 0.17; o.slats = 0.6;
    o.moonAz = mix(0.47, DUSK.moonAz, p); o.moonR = mix(0.27, DUSK.moonR, p) + 0.055 * again; o.full = mix(0.2, DUSK.full, p);
    o.moonEl = mix(-0.34, DUSK.moonEl, rise);
    o.night = mix(0.15, DUSK.night, p); o.violet = 1; o.glow = 0;
    o.lit = 0.55; o.silver = 0.8;
    o.wire = 0.3; o.mist = 1; o.town = 0.8; o.rings = 0.5; o.meteors = 0.12 + 0.2 * again + 0.12 * p;
    o.aurora = Math.max(0.75 * again, 0.5 * ease((p - 0.45) / 0.5)); o.valley = 0.2; o.relief = 1.35;
    // in the middle of a long one the mist rises over the monument: it goes under, and comes out again before the end
    const len = s.beatsLeft !== null ? beats + s.beatsLeft : p > 0.02 ? beats / p : 0;
    const off = Math.min(0.66, 0.48 + 32 / Math.max(1, len));             // it stands over the letters for eight bars at most
    o.bank = ease((len - 40) / 24) * ease((p - 0.28) / 0.20) * (1 - ease((p - off) / 0.20));
  } else if (s.chapter === 'build') {
    const again = Math.min(s.drops, 1);
    // how far: the moon moves on every beat (this beat's step is what one beat is of the way), and stops at the last
    // sliver of the sun: the rest is the drop's
    // What one beat is of the way: known from the decks; else no more than the build's own pace now, which slows down
    // and the microphone hears no end coming: the drop may fall at two thirds of what it says, so the moon hurries ahead
    const known = s.beatsLeft !== null, q = known ? p : 1 - (1 - p) * (1 - p);
    const beat = known ? 1 / Math.max(1, beats + s.beatsLeft!) : 2 * (1 - p) * (1 - p) * p / Math.max(1, beats);
    const u = Math.min(0.975, clamp(q + Math.min(0.03, shove * beat * Math.min(1, beats)), 0, 1));
    // after a night (a track that builds right out of its intro) the sun comes up first
    const night = s.from === 'intro';
    const up = night ? ease(u / 0.3) : 1, m = night ? clamp((u - 0.25) / 0.75, 0, 1) : u;
    // first the shadow runs down the valley, seen from high up; then we dive to the road and look up at the two
    const climb = ease((u - 0.3) / 0.6), dive = ease((u - 0.6) / 0.36);
    const el = mix(DUSK.sunEl, ECLIPSE_EL, climb), dusk = night ? 0.25 : DUSK.night;
    o.sunEl = mix(-0.24, el, up); o.sunR = mix(0.17, 0.158, u); o.slats = 0.6 * (1 - u);
    o.moonAz = DUSK.moonAz * (1 - m); o.moonEl = el + (DUSK.moonEl - DUSK.sunEl) * (1 - m);
    o.moonR = mix(DUSK.moonR + 0.055 * again, 0.163, Math.pow(m, 0.7)); o.full = mix(DUSK.full, -1, Math.pow(m, 0.8));
    o.h = mix(night ? 19 : DUSK.h, 1.7, dive); o.pitch = mix(DUSK.pitch, 0.29, ease((u - 0.42) / 0.5)); o.yaw = DUSK.yaw * (1 - ease(m * 1.3));
    o.roll = 0.05 * Math.sin(u * 9) * (1 - u);
    o.foc = 1.25 + 0.18 * dive;
    o.night = night ? mix(0.8, dusk * (1 - u), up) : dusk * (1 - u); o.violet = (1 - 0.6 * u) * (night ? 0.3 + 0.7 * up : 1); o.glow = night ? 1 - up : 0;
    o.lit = 0.55 * (1 - u); o.silver = 0.8 * (1 - u); o.mist = 1 - ease((u - 0.5) / 0.3); o.wire = mix(0.3, 1, dive);
    o.front = mix(FAR, 0, ease((u - 0.33) / 0.62)); o.shadow = 1; o.town = 1;
    o.rings = 0.7 + 0.4 * u; o.rush = 0.6 * u + 2.2 * u * u * u; o.meteors = 0.1; o.aurora = Math.max(0.75 * again, night ? 0 : 0.5) * (1 - u);
    o.valley = 0.2; o.relief = 1.3; o.reach = 0.10; o.crown = 0.2;
    // the shadow takes the monument: it sinks into the ground as the dark comes over it, and the drop bursts it out again
    // in a cloud of its own dust
    o.lift = SUNK * ease((u - 0.40) / 0.26);
    o.bank = 0.46 * ease((u - 0.34) / 0.12) * (1 - ease((u - 0.60) / 0.18));
    o.shake = Math.max(0, p - 0.6) * 0.012;                              // its last bars shake
    // it holds its breath: in the last beat before a drop that is known only the last bead of the sun is left
    const near = falls(s) ? null : s.toDrop !== null ? s.toDrop : s.beatsLeft;
    o.light = near !== null ? 1 - 0.8 * (1 - ease((near - 0.15) / 1.35)) : 1;
  } else if (s.chapter === 'outro') {
    // sun and moon part over the first bars; then the moon hangs, and drifts for as long as this is held
    const w = ease(by(20) * 1.1), late = 1 - Math.exp(-Math.max(0, beats - 16) / 110);   // and it crosses the sky
    o.sunAz = -0.16 * w; o.sunEl = mix(ECLIPSE_EL, -0.3, w); o.sunR = 0.16; o.slats = 0;
    o.moonAz = mix(0, 0.34, w) - 0.16 * late; o.moonEl = mix(ECLIPSE_EL, 0.235, w) + 0.055 * late; o.moonR = mix(0.163, 0.125, w); o.full = mix(-1, 0.75, w);
    o.h = 2.4 + 2.2 * w + 0.7 * Math.sin(t * 0.09); o.x = 3 * Math.sin(t * 0.05); o.pitch = mix(0.17, 0.095, w); o.yaw = 0.11 * w; o.lake = w;
    o.night = mix(0.3, 1, w); o.violet = 0.12 * (1 - w); o.glow = 0.12;
    o.silver = 1; o.lit = 0.3; o.mist = 0.45 * w; o.wire = 0.3; o.rings = 0.35; o.meteors = 0.16; o.relief = 1.25;
    o.aurora = 0.35 * clamp(s.drops - 1, 0, 1); o.valley = 0.24;
  } else {
    // the drop and the peak: the eclipse stands
    const again = clamp(s.drops - 1, 0, 1);
    const drop = s.chapter === 'drop';
    if (!drop) shot(PEAK);
    o.sunEl = ECLIPSE_EL + (drop ? 0.045 : 0); o.sunR = (drop ? 0.162 : 0.15 + 0.036 * p) + 0.02 * again; o.slats = 0;
    o.moonAz = 0; o.moonEl = o.sunEl; o.moonR = o.sunR * 1.03; o.full = -1;
    o.night = 0.3; o.glow = 0; o.wire = drop ? 1 : 0.8; o.town = 1; o.front = 0; o.shadow = 1;
    o.stake = again; o.planets = Math.max(o.planets, again * (drop ? ease((beats - 2) / 6) : 1));
    if (drop) {
      o.h = 1.9; o.pitch = 0.285; o.size = 1.16; o.burn = 1; o.valley = 0.68; o.embers = 1;
      o.foc = 1.25 - 0.10 * Math.exp(-beats * 1.1);                      // the hit throws us back
      o.burst = Math.exp(-beats * 1.5); o.shake = 0.02 * o.burst;        // one white breath out of the ring
      // the eruption: under the ground at the hit, in its place a beat and a half later
      o.lift = s.from !== null ? eruption(clamp(1 - beats / 1.5, 0, 1)) : 0;
      o.aurora = 0.35 * again * ease((beats - 6) / 10);
      o.reach = 0.35 + 1.05 * ease(beats / 8) + 0.5 * again + 0.8 * Math.exp(-beats * 1.6); // then it unfolds
      o.rays = (0.75 + 0.35 * again) * ease((beats - 3) / 10); o.river = 0.8 * ease((beats - 2) / 10); o.meteors = (0.7 + 0.3 * again) * ease((beats - 6) / 6);
      o.rings = 1.5; o.rush = 0.9 * Math.exp(-beats * 0.35);             // nor does the journey
    } else {
      o.size = 0.62; o.burn = 0.85; o.valley = 0.33; o.embers = 0.5; o.reach = 1.1 + 0.35 * again + 0.55 * p;
      // it grows for as long as it lasts: the eclipse comes nearer, more rays, more meteors, and the aurora comes
      o.rays = (0.75 + 0.35 * again + 0.4 * p) * ease(beats / 8); o.river = ease(beats / 16);
      o.meteors = Math.min(1, 0.6 + 0.4 * again + 0.4 * p); o.rings = 1.1; o.rush = 0.15;
      o.aurora = Math.max(0.55 * again, 0.5 * ease((p - 0.35) / 0.4));
      // on every phrase line a bead of the sun breaks out somewhere on the moon's edge: one hit, gone in three beats
      o.glint = 0.7 * Math.exp(-phrase * 1.1);
    }
  }
  return o;
}
/** The monument's height over its place with `sunk` (1 to 0) of its eruption to go: back-out eased (+ 0: never -0). */
function eruption(sunk: number): number { return SUNK * sunk * sunk * (1 + (1 + BACK) * (sunk - 1)) + 0; }
/** How many beats the picture takes from wherever it was into a chapter. The drop is there on its first beat. */
const WAY: Record<Chapter, number> = { intro: 12, groove: 16, breakdown: 24, build: 6, drop: 0, peak: 14, outro: 16 };
/** The ground's reach (FAR in the shader). */
const FAR = 240;

/** How much of the sun a moon covers: the share of the disc of radius a under a disc of radius b, d apart. */
function covered(a: number, b: number, d: number): number {
  if (d >= a + b) return 0;
  if (d <= Math.abs(b - a)) return b >= a ? 1 : (b * b) / (a * a);
  const x = (d * d + a * a - b * b) / (2 * d);
  const y = Math.sqrt(Math.max(0, a * a - x * x));
  const A = a * a * Math.acos(clamp(x / a, -1, 1)) + b * b * Math.acos(clamp((d - x) / b, -1, 1)) - d * y;
  return clamp(A / (Math.PI * a * a), 0, 1);
}

const FRAG = /* glsl */ `
uniform sampler2D uSdf, uNoise;
uniform sampler2D uMoonMap, uMoonN;       // the real Moon's near side: its ground's light; its slopes and heights
uniform sampler2D uNight, uNightStars;    // the real Milky Way: its soft light and how warm that is; its stars
uniform float uSeed, uZ, uPhr, uTurnSky;
uniform float uBP;      // the music's running beat position (audio.beatPos), wrapped at 4096
uniform vec4 uCam;      // x height, y side, z roll, w pitch (how far over the horizon it looks, radians)
uniform vec4 uCam2;     // x yaw, y focal length, z a voice 0..1, w the breath before the drop (1: none)
uniform vec4 uMon;      // the monument: x its size (1: as wide as the valley), y lit from within, z burning, w moonlit
uniform vec4 uSun;      // x azimuth, y elevation, z radius, w its slats
uniform vec4 uMoon;     // x azimuth, y elevation, z radius, w how full (-1 new, 1 full)
uniform vec4 uSky;      // x night, y the violet dusk, z the glow of a dawn to come, w the dark of the eclipse
uniform vec4 uEcl;      // x the corona's light, y its reach, z the last bead of the sun, w the drop's burst
uniform vec4 uLand;     // x how wide the valley is, y terrain, z the wire grid, w mist
uniform vec4 uLife;     // x the river of light, y the valley's small lamps, z the shadow's front, w the shadow
uniform vec4 uShow;     // x long rays, y meteors, z aurora, w the planets
uniform vec4 uShow2;    // x searchlights, y the stake (0 first time, 1 the second), z embers, w the road as a still lake
uniform vec4 uRingAge;  // beats since each of the last four kicks
uniform vec4 uRingAmp;
uniform float uTurn;    // where on the moon's edge this phrase's bead breaks out (an angle)
uniform float uLift;    // its eruption on a drop: the monument's height over its place (< 0 still in the ground)
uniform float uBank;    // the bank of cloud before it: how high it stands (0: none, 1: over the letters)

#define MW 80.0          // half width of the monument (logo x -1..1)
#define MY 16.0          // height of its centre: the letters stand on the ground
#define D (150.0 / uMon.x) // how far off it stands: a small monument is a far one
#define RD 150.0         // how far off the kick's rings begin
#define ROAD 6.5         // half width of the mirror road
#define SUN_EL uSun.y    // the sun's height above the horizon (radians)
#define SUN_R uSun.z
#define NIGHT uSky.x
#define DARK uSky.w
// How much of the sun is over the horizon (0: it has set, and every light of it is gone)
#define SUN_UP smoothstep(-SUN_R, 0.0, SUN_EL)
#define MOON_UP smoothstep(-uMoon.z, uMoon.z * 0.6, uMoon.y)
#define FAR 240.0
// One turn over 16384 units. Every pattern along z has a period that divides that (grid 4, lamps 8, chase 128, the
// noise's 256 cells), so the land repeats without a seam however far a visit goes.
#define WZ 0.000383495197

// The palette at one brightness, so that every palette, from white mono to
// deep red, is exposed the same way. Brightness here is the mean of luminance
// and the strongest channel (luminance alone would push a pure red to 3x).
// Set at the top of main(). nW: the palette's own white (the moon, the corona, the burning letters).
vec3 nA, nB, nC, nW;
vec3 atLum(vec3 c) {
  float b = 0.5 * (dot(c, vec3(0.2126, 0.7152, 0.0722)) + max(c.r, max(c.g, c.b)));
  return c * (0.6 / max(b, 0.02));
}

// x * x: pow(x, 2.0) is undefined for x < 0 in GLSL ES
float sq(float x) { return x * x; }

float ign(vec2 f) { return fract(52.9829189 * fract(dot(f, vec2(0.06711056, 0.00583715)))); }

// Smooth value noise, one texture read
float vnoise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) / 256.0, 0.0).r;
}

float logoCov(vec2 p, float lod) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, lod).r;
}
// Logo-space signed distance, < 0 inside (shared SDF texture)
float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(p - q);
}

// Grid lines of a world width (1/N of a cell), box-filtered over the pixel's
// footprint w: crisp up close, fading to their true average far away.
float gridLines(vec2 p, vec2 w) {
  const float N = 48.0;
  w += 1e-3;
  vec2 a = p + 0.5 * w, b = p - 0.5 * w;
  vec2 i = (floor(a) + min(fract(a) * N, 1.0) - floor(b) - min(fract(b) * N, 1.0)) / (N * w);
  return 1.0 - (1.0 - i.x) * (1.0 - i.y);
}

// ---------------------------------------------------------------- kick rings
// Each kick sends a ring out from the end of the valley, below the monument; it
// reaches the camera two beats later, on a beat.
float ringLift(float dm) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float r = uRingAge[i] * RD * 0.5;
    float x = (dm - r) / 9.0;
    s += uRingAmp[i] * exp(-x * x) * (1.0 - smoothstep(RD - 10.0, RD + 40.0, r));
  }
  return s;
}
float ringLight(float dm, float fw) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float r = uRingAge[i] * RD * 0.5;
    float w = 0.5 + fw * 1.2 + r * 0.004;
    float x = (dm - r) / w;
    float x2 = (dm - r) / (w * 6.0);
    s += uRingAmp[i] * (exp(-x * x) * 0.62 + exp(-x2 * x2) * 0.20) / (1.0 + fw * 0.4) * (1.0 - smoothstep(RD - 40.0, RD + 10.0, r));
  }
  return s;
}

// ---------------------------------------------------------------- terrain
// Mountains on both sides of the valley. They stand only outside the
// monument's outline as the camera sees it (and off the road), so they frame
// it and never cover it; they grow with distance into ranges on the horizon.
float shore(vec2 xz) {   // how much wider than the road the still lake lies here; xz.x from the middle of the water
  if (uShow2.w < 0.01) return 0.0;
  float side = sign(xz.x) * 3.0;
  return uShow2.w * (14.0 + 44.0 * vnoise(vec2(xz.y * 0.03125, side + 9.0)) + 7.0 * vnoise(vec2(xz.y * 0.15625, side + 20.0)));
}
// Where the water lies at xz, dz off the camera: x from its middle (the road, or the river with its bends), y its half
// width here (the river swells, the lake has a shore), z how much of that is the lake's. Whatever stands on the land or
// lies on the water asks this one place.
vec3 water(vec2 xz, float dz) {
  float mid = 0.0, w = ROAD;
  if (uLife.x > 0.0) {
    mid = uLife.x * (9.0 * sin(xz.y * (87.0 * WZ)) + 4.0 * sin(xz.y * (211.0 * WZ) + 1.0)) * smoothstep(8.0, 110.0, dz);
    w = ROAD * (1.0 + uLife.x * 0.35 * (vnoise(vec2(xz.y * 0.0625, 5.0)) - 0.3));
  }
  float sh = shore(vec2(xz.x - mid, xz.y));
  return vec3(xz.x - mid, w + sh, sh);
}
float valley(vec2 xz, float dz) {
  float xr = abs(xz.x - uCam.y * (1.0 - dz / D)) / max(dz, 1.0);
  float v = smoothstep(uLand.x, uLand.x + 0.34, xr);
  if (v <= 0.0) return 0.0;
  vec3 w = water(xz, dz);
  // off the straight road (the march begins at its edge) and off the river's bends
  return v * smoothstep(ROAD + 1.0, ROAD + 5.0 + 14.0 * uShow2.w, min(abs(xz.x) - w.z, abs(w.x) - (w.y - ROAD)));
}
float terrain(vec2 xz, float dz) {
  float v = valley(xz, dz);
  if (v <= 0.0) return 0.0;
  vec2 q = xz * 0.03125;
  float crest = 1.0 - abs(2.0 * vnoise(q * 2.5 + 13.1) - 1.0);
  float n = vnoise(q) * 0.58 + crest * 0.24 + vnoise(q * 5.5 + 7.7) * 0.18;
  float h = v * n * n * 42.0 * smoothstep(0.0, 140.0, dz) * uLand.y;
  float dm = length(vec2(xz.x, xz.y - (uZ - RD)));
  return h + v * ringLift(dm) * (0.4 + 2.0 * smoothstep(10.0, 90.0, dz));
}
// The folds and gullies the march does not need to see (for the light on a slope only)
float folds(vec2 xz) {
  vec2 q = xz * 0.03125;
  float a = 1.0 - abs(2.0 * vnoise(q * 12.0 + 3.0) - 1.0), b = 1.0 - abs(2.0 * vnoise(q * 27.0 + 50.0) - 1.0);
  return a * 1.5 + b * 0.55;
}

// ---------------------------------------------------------------- sky
// Where a direction passes a body of the sky (x azimuth, y elevation), in radians from its centre, x to the
// right and y up: a disc stays round wherever it hangs. Behind the viewer: far off.
vec2 from(vec3 rd, vec2 b) {
  float ca = cos(b.x), sa = sin(b.x), ce = cos(b.y), se = sin(b.y);
  float k = dot(rd, vec3(sa * ce, se, -ca * ce));
  vec2 q = vec2(dot(rd, vec3(ca, 0.0, sa)), dot(rd, vec3(-sa * se, ce, ca * se)));
  return q / max(k, 0.03);
}

// The sun's colour, hot on top, deeper toward its foot (yy -1..1)
vec3 sunCol(float yy) { return mix(mix(nB, nC, 0.3), mix(nA, nB, 0.12), smoothstep(-0.9, 0.7, yy)); }

// The corona: what streams out around the covered sun. sv: from its centre; q: in its radii. Petals of different
// length, combed into fine threads that bend as they go; a few low flames on the edge. No closed ring.
vec3 corona(vec2 sv, float q) {
  vec2 dir = sv / max(length(sv), 1e-4);          // noise over the circle itself: no angle, so no branch cut
  float t = uTime * 0.03;
  float petal = vnoise(dir * 1.9 + vec2(3.0, 9.0 + t)) * 0.65 + vnoise(dir * 4.3 + vec2(21.0 - t, 5.0)) * 0.35;
  float out1 = max(q - 1.0, 0.0);
  float bend = (vnoise(dir * 3.1 + 40.0) - 0.5) * 0.5 * log(1.0 + out1);
  vec2 d2 = mat2(cos(bend), -sin(bend), sin(bend), cos(bend)) * dir;
  float th = vnoise(d2 * 11.0 + vec2(7.0, 60.0 - t * 2.0)) * 0.5 + vnoise(d2 * 29.0 + vec2(90.0 + t * 3.0, 30.0)) * 0.3 + vnoise(d2 * 67.0 + 120.0) * 0.2;
  float thread = 0.25 + 1.5 * th * th;
  float len = uEcl.y * (0.22 + 2.3 * petal * petal * petal);
  float far = exp(-out1 / max(len, 0.02)) * thread * (0.35 + 1.1 * petal);
  float near = exp(-out1 * 5.5) * (0.7 + 0.6 * th);
  float veil = 0.065 * exp(-out1 * 0.9 / max(uEcl.y, 0.05));
  // flames on the edge, low and few
  float fl = vnoise(dir * 8.0 + vec2(uTime * 0.05, 33.0));
  float flame = smoothstep(0.66, 0.86, fl) * exp(-out1 * 22.0 / (0.4 + fl));
  float edge = smoothstep(0.985, 1.005, q) * (1.0 - 0.5 * smoothstep(0.1, -0.9, dir.y) * smoothstep(1.2, 2.6, q));   // the monument stands below
  vec3 c = mix(nB, nW, 0.75 * exp(-out1 * 0.8) + 0.2) * far * 0.95 + nW * near * 0.75 + mix(nB, nA, 0.5) * veil;
  c += mix(nB, nA, 0.25) * flame * 0.9;
  return c * edge / (1.0 + 0.45 * max(c.r, max(c.g, c.b)));   // it never burns out into one white ring
}

// Long rays that sweep the sky from behind the moon, on the music's clock
float rays(vec2 sv, float q) {
  float s = 0.0;
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float a = fi * TAU / 9.0 + uBP * TAU / 256.0 + 0.3 * sin(uBP * TAU / 32.0 + fi * 2.4);
    vec2 d = vec2(sin(a), cos(a));
    float al = dot(sv, d);
    float w = 0.05 + 0.055 * hash11(fi + 3.0);
    float x = (sv.x * d.y - sv.y * d.x) / max(al, 1e-3) / w;
    s += step(0.0, al) * exp(-x * x) * (0.5 + 0.5 * hash11(fi * 3.7 + 1.0));
  }
  return s * exp(-max(q - 1.0, 0.0) * 0.2) * smoothstep(0.9, 1.4, q);
}

// Curtains of light in the high air. Three of them, each with its own fold and its own fine rays
vec3 aurora(float az, float el) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float x = az * (1.5 + 0.4 * fi) + fi * 3.7 + 20.0;
    float w = vnoise(vec2(x * 1.3 + uTime * 0.035, fi * 9.0 + uTime * 0.02));
    float foot = 0.17 + 0.09 * fi + 0.2 * (w - 0.5);
    float d = el - foot;
    float r = vnoise(vec2(x * 21.0 + w * 14.0, uTime * 0.22 + fi * 5.0));
    r = 0.25 + 1.5 * r * r;
    float up = exp(-max(d, 0.0) * (8.0 - 1.5 * fi)) * smoothstep(-0.010, 0.008, d);
    float along = smoothstep(0.25, 0.7, vnoise(vec2(x * 0.9 - uTime * 0.05, fi * 3.0 + 50.0)));
    c += mix(mix(nB, nA, 0.25), nC, smoothstep(0.0, 0.26, d)) * up * r * along * (0.42 - 0.07 * fi);
  }
  return c;
}

// The Moon's face at uv (-1..1 across it), as NASA has measured it: how light its ground is, how it slopes, how high it
// stands. px: a pixel, in its radii. Its mountains stand taller than they do (TALL), so that the low sun shows them.
#define TALL 3.4
#define MOON_HIGH (0.0042 * TALL)        // what a whole step of the height picture is worth, in radii
vec3 moonFace(vec2 uv, vec2 toSun, float px) {
  float r2 = min(dot(uv, uv), 1.0);
  float z = sqrt(1.0 - r2);
  float lod = max(log2(1024.0 * px) - 0.35, 0.0);  // (known from its size: the read stands inside a branch)
  vec2 at = uv * 0.5 + 0.5;
  float ground = textureLod(uMoonMap, at, lod).r;
  vec3 m = textureLod(uMoonN, at, lod).rgb * 2.0 - 1.0;
  float open = smoothstep(0.02, 0.42, z);          // at its edge a pixel holds many mountains: they and their shadows ease off
  vec2 g = m.xy * abs(m.xy) * 0.6 * TALL * open;
  vec3 ball = vec3(uv, z);
  vec3 n = normalize(ball - vec3(g, -dot(g, uv) / max(z, 0.25)));
  float ph = uMoon.w * 1.5707963;                  // new: the sun is behind it; full: behind us
  vec3 l = vec3(toSun * cos(ph), sin(ph));
  float up = dot(ball, l);                         // how high the sun stands there
  float lam = max(dot(n, l), 0.0);
  // dust lights up flat, not round: a full moon is as bright at its edge as in its middle
  float dusty = lam / (lam + max(n.z, 0.0) * 0.8 + 0.05) * 1.9;
  // (the day ends softer where it ends near the edge; the last thread of it is gone before the sun is covered)
  float light = mix(lam * 1.25, dusty, 0.7) * smoothstep(-0.10, mix(0.34, 0.02, smoothstep(0.15, 0.6, z)), up) * smoothstep(-0.97, -0.70, uMoon.w);
  if (light > 0.0 && up < 0.5) {
    // the mountains' shadows, long where the sun is low
    float lit = 1.0, s = 0.005, h0 = m.z * MOON_HIGH + 0.0005;
    for (int i = 0; i < 11; i++) {
      vec3 q = ball * (1.0 + h0) + l * s;
      float far = length(q);
      float over = far - 1.0 - (textureLod(uMoonN, q.xy / far * 0.5 + 0.5, lod + 0.8).b * 2.0 - 1.0) * MOON_HIGH;
      lit = min(lit, 0.6 + over / (0.0012 + s * 0.022));
      if (lit <= 0.0 || far > 1.0 + MOON_HIGH) break;
      s *= 1.36;
    }
    light *= mix(1.0, smoothstep(0.0, 1.0, lit), open);
  }
  float alb = 1.62 * ground - 0.04;
  vec3 tint = mix(nW, mix(nA, nB, 0.35), 0.35);
  return tint * (light * alb * 0.82 + 0.010 * alb * (1.0 - uEcl.x));
}

// The Milky Way, photographed: 200 degrees of sky across, the band rising to the right over the letters. x its soft
// light, y how warm it is, z its stars
vec3 milky(float az, float y) {
  vec2 q = vec2(az / 3.4906585 + 0.5, (0.80 - y) / 0.82);
  float fine = log2(1760.0 / (uRes.y * uCam2.y));  // the stars' picture has so many points to a radian
  vec2 soft = textureLod(uNight, q, max(fine - 1.0, 0.0)).rg;
  float st = textureLod(uNightStars, q, max(fine, 0.0)).r;
  return vec3(soft.x * soft.x * 1.1, soft.y, st * st * 4.0);
}

// Clouds: long thin bands
float clouds(float az, float el) {
  vec2 cq = vec2(az * 3.0 + uTime * 0.006, el * 30.0);
  return vnoise(cq * vec2(1.0, 0.55) + vec2(11.0, 3.0)) * 0.6 + vnoise(cq * vec2(2.7, 1.3) + 5.0) * 0.28 + vnoise(cq * vec2(7.0, 3.1)) * 0.12;
}

// A small disc planet on the line through the eclipse
vec3 pearl(vec2 q, float r, vec3 c) {
  float d = length(q);
  return c * ((1.0 - smoothstep(r * 0.8, r, d)) + 0.25 * exp(-max(d - r, 0.0) * 1.1 / r) + 0.05 * exp(-d * 30.0));
}

// The sky's own light at a height h over the horizon: a deep zenith, a coloured middle, a hot band on the horizon
vec3 air(float h, float az) {
  float lightOn = 1.0 - 0.97 * DARK;               // what the moon leaves of the daylight
  float azs = az - uSun.x;
  vec3 col = mix(nC * 0.008, nC * 0.0008, smoothstep(0.03, 0.4, h));
  // at night a thin cold line is left of it
  col += mix(nB, nC, 0.6) * 0.03 * exp(-h * 7.0) * (1.0 - 0.6 * NIGHT) * (1.0 - 0.7 * DARK);
  col += mix(nB, nA, 0.3) * 0.19 * exp(-h * 45.0) * (1.0 - 0.88 * NIGHT) * lightOn;
  // the violet dusk: the whole sky holds light, warmest round where the sun hangs
  col += uSky.y * (1.0 - 0.95 * DARK) * (mix(nC, nB, 0.25) * 0.15 * exp(-h * 2.4) + mix(nB, nA, 0.25) * 0.13 * exp(-h * 15.0) * exp(-azs * azs * 1.4));
  // a dawn to come: a glow on the horizon behind the monument
  col += mix(nB, nA, 0.35) * uSky.z * (0.52 * exp(-h * 24.0) * exp(-az * az * 7.0) + 0.17 * exp(-length(vec2(az * 0.55, h)) * 6.5)) * (1.0 + 0.6 * uKick * uInt);
  // moonlight in the air
  col += mix(nB, nC, 0.3) * MOON_UP * clamp(uMoon.w, 0.0, 1.0) * NIGHT * (0.075 * exp(-h * 8.0) + 0.018);
  // in the shadow of the moon the day is left all round the horizon
  col += mix(nB, nA, 0.3) * DARK * SUN_UP * 0.085 * exp(-h * 26.0);
  return col;
}

// detail: 2 the sky itself, 1 its reflection (no stars or clouds), 0 the haze (no sun)
vec3 sky(vec3 rd, float detail) {
  float el = rd.y;
  float az = atan(rd.x, -rd.z);
  float h = max(el, 0.0);
  float R = SUN_R;
  vec2 sv = from(rd, uSun.xy);
  float sr = length(sv);
  float q = sr / R;
  float lightOn = 1.0 - 0.97 * DARK;               // what the moon leaves of the daylight
  float azs = az - uSun.x;

  vec3 col = air(h, az);

  // Stars (as the light goes: at night, and in the middle of the day under the moon), one by one
  float starry = max(NIGHT, DARK);
  if (detail > 1.5) {
    float turn = uTurnSky;                         // the sky turns, very slowly
    vec2 sg = vec2(az + turn, el) * 85.0;
    vec2 ci = floor(sg);
    vec2 cf = fract(sg) - 0.5;
    float hs = hash21(ci + uSeed);
    vec2 off = vec2(hash21(ci + 7.13), hash21(ci + 3.71)) - 0.5;
    float dd = length(cf - off * 0.7);
    float tw = 0.55 + 0.45 * sin(uTime * (1.5 + hs * 4.0) + hs * 40.0);
    float ssz = max(0.06, 85.0 / (uRes.y * uCam2.y));   // never smaller than a pixel (no shimmer at low quality)
    // a star of the night (hash 0.8 to 0.95) fades in as the night passes its own time (exactly 0 by day)
    float born = (0.95 - hs) / 0.15;
    float shown = step(0.95, hs) + step(0.8, hs) * (1.0 - step(0.95, hs)) * smoothstep(born * 0.8, born * 0.8 + 0.2, starry);
    float mag = 0.22 + 2.6 * sq(sq(hash21(ci + 1.9)));
    float star = shown * mag * exp(-dd * dd / (2.0 * ssz * ssz)) * (0.0036 / (ssz * ssz)) * tw * (0.6 + uHigh * 0.7);
    vec3 dust = vec3(0.0);
    if (starry > 0.01) {
      vec3 mw = milky(az + turn, el) * vec3(1.0 - 0.55 * MOON_UP * clamp(uMoon.w, 0.0, 1.0), 1.0, 1.0 - 0.6 * max(DARK, MOON_UP * clamp(uMoon.w, 0.0, 1.0)));
      dust = mix(mix(nC, nB, 0.35), mix(nB, nA, 0.55), clamp(mw.y * 1.3 + mw.x * 0.5, 0.0, 1.0)) * mw.x * 0.27;
      star += mw.z * (0.5 + uHigh * 0.35) * starry;
      vec2 fg = vec2(az + turn, el) * 210.0;
      vec2 fi = floor(fg);
      float fh = hash21(fi + uSeed + 5.0);
      float fsz = max(0.09, 210.0 / (uRes.y * uCam2.y));
      float fd = length(fract(fg) - 0.5 - (vec2(hash21(fi + 2.2), hash21(fi + 8.8)) - 0.5) * 0.6);
      star += step(0.972 - 0.30 * min(mw.x, 0.6), fh) * exp(-fd * fd / (2.0 * fsz * fsz)) * (0.0081 / (fsz * fsz)) * 0.3 * starry;
    }
    col += (mix(nA, vec3(0.6), 0.6) * star + dust * starry) * smoothstep(0.02, 0.2, el) * (0.35 + 0.75 * starry) * (1.0 - 0.5 * uSky.y * (1.0 - DARK));
  }
  vec3 bead = vec3(0.0);                           // the last light of the sun: the breath before the drop leaves it
  vec3 curtain = uShow.z > 0.01 && detail > 0.5 && el > 0.03 ? aurora(az, el) * uShow.z : vec3(0.0);
  col += curtain;

  // Glow around the sun: swells on the kick, the bass, the first beats of a phrase and the drop; it is the
  // afterglow over the horizon while the sun sets, and goes with its last light (every light of the sun: SUN_UP)
  float flare = exp(-uPhr * 16.0 * 0.9) * uInt + uDrop;
  float glow = (0.34 * exp(-sr * 12.0) + 0.05 * exp(-sr * 3.5)) * (1.0 + 0.35 * uBass + 0.3 * uKick * uInt + 0.7 * flare);
  col += mix(nB, nA, 0.35) * glow * lightOn * SUN_UP;

  // Meteors, one on a beat: each is in the sky for two beats and is down behind the hills on a beat, with a flash
  if (detail > 1.5 && uShow.y > 0.01) {
    float b0 = floor(uBP);
    for (int i = 0; i < 6; i++) {
      float ago = floor(float(i) * 0.5);
      float id = mod(b0 - ago, 4096.0) + mod(float(i), 2.0) * 0.5;   // two streams; the same number over the wrap of uBP
      // how many there are is a level: as it moves, one on its way fades in or out, it does not switch
      float rate = uShow.y * (mod(float(i), 2.0) < 0.5 ? 1.0 : 0.35 + 0.4 * uShow2.y) * 1.12;
      float on = smoothstep(0.0, 0.12, rate - hash11(id * 3.1 + uSeed + 0.7));
      if (on <= 0.0) continue;
      float age = uBP - b0 + ago;                  // 0..3 beats
      float side = hash11(id * 1.3) > 0.5 ? 1.0 : -1.0;
      vec2 a0 = vec2(side * (0.05 + 0.5 * hash11(id * 5.1)), 0.58 + 0.12 * hash11(id * 7.7));
      vec2 a1 = vec2(a0.x + side * (0.12 + 0.35 * hash11(id * 2.9)), 0.03);
      vec2 dv = a1 - a0;
      float L = length(dv);
      vec2 md = dv / L;
      float k = age * 0.5;
      vec2 mq = vec2(az, el) - (a0 + dv * min(k, 1.0));
      float al = dot(mq, -md);
      float dd = abs(mq.x * md.y - mq.y * md.x);
      float tail = exp(-max(al, 0.0) * 13.0) * smoothstep(-0.0035, 0.0, al) * smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.96, 1.0, k));
      float thin = 1.0 + max(al, 0.0) * 22.0;                      // and narrower as it goes
      col += (mix(nA, nW, 0.6) * exp(-dd * dd * 5e5 * thin) * 2.2 + mix(nB, nA, 0.5) * exp(-dd * dd * 4e4 * thin) * 0.35) * tail * on;
      col += on * nW * exp(-dot(mq, mq) * 1.2e5) * 2.0 * smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.96, 1.0, k));
      float land = on * step(2.0, age) * exp(-(age - 2.0) * 4.0);
      col += mix(nB, nA, 0.5) * land * exp(-sq((az - a1.x) / 0.09)) * exp(-h * 16.0) * 0.8;
    }
  }

  // A ringed planet hangs in the upper sky, lit from the sun's side; with the stake up, more stand in one line
  if (uShow.w > 0.01 && detail > 0.5) {
    vec2 pq = vec2(az, el) - vec2(-0.55, 0.36);
    float pr = 0.1;
    float d = length(pq) / pr;
    if (d < 2.6) {
      float px = 1.0 / (uRes.y * uCam2.y * pr);                // one pixel, in planet radii
      vec2 rq = mat2(0.94, -0.34, 0.34, 0.94) * pq;            // the ring's tilt
      float er = length(vec2(rq.x, rq.y / 0.22)) / pr;         // radius on the ring's plane
      float ring = smoothstep(1.35, 1.42, er) * (1.0 - smoothstep(2.25, 2.35, er));
      ring *= 0.6 + 0.4 * sin(er * 41.0) * sin(er * 13.0 + 1.0);
      ring *= 1.0 - 0.8 * smoothstep(1.86, 1.9, er) * (1.0 - smoothstep(1.95, 1.99, er));
      float front = step(rq.y, 0.0);                           // the near half crosses in front
      float body = (1.0 - smoothstep(1.0 - 2.0 * px, 1.0, d));
      vec3 n3 = vec3(pq / pr, sqrt(max(1.0 - d * d, 0.0)));
      vec3 ld = normalize(vec3(0.55 / 0.6, (SUN_EL - 0.33) / 0.6, 0.45));
      float lam = clamp(dot(n3, ld), 0.0, 1.0);
      float bands = 0.7 + 0.3 * vnoise(vec2(rq.y / pr * 7.0, rq.x / pr * 0.8 + uTime * 0.02));
      vec3 pc = mix(nC * 0.004, mix(nB, nA, 0.35) * 0.45 * bands, lam);
      pc += mix(nB, nA, 0.5) * pow(clamp(1.0 - n3.z, 0.0, 1.0), 4.0) * (0.15 + 0.5 * lam);   // its atmosphere
      vec3 rc = mix(nB, nA, 0.55) * 0.32 * ring * (0.35 + 0.65 * smoothstep(-0.6, 0.6, dot(rq, vec2(0.86, -0.5)) / pr));
      vec3 c = col + rc * (1.0 - front) * (1.0 - body);
      c = mix(c, pc, body);
      c += rc * front;
      col = mix(col, c, min(uShow.w, 1.0));
    }
    if (uShow2.y > 0.01 && detail > 1.5) {
      vec2 ln = vec2(0.955, -0.075);                           // on from the ringed one, through the eclipse, and down
      vec2 o = vec2(-0.55, 0.36);
      col += (pearl(vec2(az, el) - o - ln * 0.30, 0.0095, mix(nB, nA, 0.7)) + pearl(vec2(az, el) - o - ln * 0.86, 0.013, mix(nA, nW, 0.5))
        + pearl(vec2(az, el) - o - ln * 1.02, 0.007, mix(nB, nC, 0.3) * 1.3) + pearl(vec2(az, el) - o - ln * 1.13, 0.010, mix(nB, nA, 0.3))) * uShow2.y * uShow.w * 1.3;
    }
  }

  // Thin clouds, lit from behind near the sun
  float cl = 0.0;
  if (detail > 1.5 && el > -0.02 && el < 0.42) {
    cl = smoothstep(0.44, 0.78, clouds(az, el)) * (1.0 - smoothstep(0.1, 0.42, el)) * smoothstep(-0.01, 0.04, el);
    vec3 lit = mix(nC * 0.008 + mix(nC, nB, 0.4) * 0.06 * uSky.y, mix(nA, nB, 0.5) * 0.7, exp(-sr * 4.0) * lightOn * SUN_UP) * (0.8 + 0.4 * uMid) * (1.0 - 0.8 * DARK);
    col = mix(col, lit, cl * 0.75 * (1.0 - 0.6 * starry));
  }

  if (detail > 0.5) {
    // The sun: banded, rising, setting
    float yy = sv.y / R;
    float disk = (1.0 - smoothstep(R - 0.002, R, sr));
    float s = yy * 7.0 + uBP * 0.25;
    float gw = clamp((0.25 - yy) * 0.42, 0.0, 0.55) * uSun.w;
    float aa = 7.0 / R / (uRes.y * uCam2.y) * 1.5;   // one pixel of the band pattern
    float fs = fract(s);
    float gap = smoothstep(-aa, aa, fs) * (1.0 - smoothstep(gw - aa, gw + aa, fs)) + smoothstep(1.0 - aa, 1.0 + aa, fs);
    float slat = 1.0 - clamp(gap * smoothstep(0.0, 2.0 * aa, gw), 0.0, 1.0);   // no gap, no seam
    vec3 sc = sunCol(yy) * (0.88 + 0.20 * uKick * uInt) * (1.0 + 0.32 * smoothstep(-0.5, 0.8, yy));   // the letters stand before its darker foot
    sc += mix(nA, nW, 0.5) * exp(-(sv.x * sv.x + sq(sv.y - R * 0.35)) / (R * R * 0.16)) * 0.16;
    float gran = vnoise(sv * 70.0 + vec2(uTime * 0.3, 0.0)) * 0.6 + vnoise(sv * 170.0 - vec2(0.0, uTime * 0.5)) * 0.4;
    sc *= (0.95 + 0.10 * gran) * (0.80 + 0.20 * sqrt(max(1.0 - q * q, 0.0)));   // its grain, and darker at the limb
    col = mix(col, sc, disk * slat * SUN_UP);

    // The covered sun: its corona, and the long rays (they go down with it)
    float cor = uEcl.x * SUN_UP;
    if (cor > 0.003) {
      col += corona(sv, q) * cor * (1.0 + 0.35 * uKick * uInt + 0.5 * flare);
      if (uShow.x > 0.01) col += mix(nB, nA, 0.45) * rays(sv, q) * uShow.x * cor * (0.10 + 0.08 * uBeat);
    }
    // the drop's burst: one white breath out of the ring
    col += nW * uEcl.w * SUN_UP * (0.9 * exp(-max(q - 1.0, 0.0) * 1.1) + 0.12 * exp(-max(q - 1.0, 0.0) * 0.18));

    // The moon: pale over the dusk, thinner as it nears the sun, black in front of it
    vec2 mv = from(rd, uMoon.xy);
    float mr = length(mv) / uMoon.z;
    if (mr < 6.0) {
      vec2 toSun = from(vec3(sin(uSun.x) * cos(SUN_EL), sin(SUN_EL), -cos(uSun.x) * cos(SUN_EL)), uMoon.xy);
      toSun = length(toSun) > 1e-3 ? normalize(toSun) : vec2(-1.0, 0.0);
      float full = clamp(0.5 + 0.5 * uMoon.w, 0.0, 1.0);
      float mpx = 1.5 / (uRes.y * uCam2.y * uMoon.z);
      float body = 1.0 - smoothstep(1.0 - mpx, 1.0, mr);
      float hz = smoothstep(-0.01, 0.16, el);                  // low in the air it is dimmer and warmer
      col += mix(nB, nW, 0.5) * full * full * (0.085 * exp(-max(mr - 1.0, 0.0) * 5.0) + 0.05 * exp(-max(mr - 1.0, 0.0) * 1.3)) * (1.0 - body) * (0.4 + 0.6 * hz) * (1.0 + 0.8 * uCam2.z);
      if (body > 0.0) {
        vec3 dusk = max(uSky.y * mix(nC, nB, 0.25) * 0.11 * exp(-h * 2.4), air(h, az) * 0.9 + curtain * 0.8 * smoothstep(0.6, 1.0, NIGHT)) * (1.0 - DARK);   // the air in front of its dark side, and in the deep night what glows in that air
        vec3 mc = moonFace(mv / uMoon.z, toSun, mpx * (detail > 1.5 ? 0.667 : 2.0)) * mix(mix(nB, nA, 0.4) / 0.6, vec3(1.0), hz) * (0.55 + 0.45 * hz);
        col = mix(col, dusk * (1.0 - min(max(mc.r, max(mc.g, mc.b)) * 1.5, 0.7)) + mc * (1.0 - 0.9 * uEcl.x), body);
      }
    }
    // the last bead of the sun on the moon's edge
    if (uEcl.z > 0.001) {
      vec2 away = from(vec3(sin(uMoon.x) * cos(uMoon.y), sin(uMoon.y), -cos(uMoon.x) * cos(uMoon.y)), uSun.xy);
      float turn = uTurn;                            // in totality: anywhere on the edge, a new place each phrase
      float rim = length(away) > 1e-4 ? R : uMoon.z;     // on the edge one sees: in totality the moon's
      vec2 bp = sv + (length(away) > 1e-4 ? normalize(away) : vec2(cos(turn), sin(turn))) * rim;
      float bd = length(bp);
      float star = exp(-abs(bp.x) * 260.0) * exp(-abs(bp.y) * 9.0) + exp(-abs(bp.y) * 260.0) * exp(-abs(bp.x) * 6.0);
      bead = nW * uEcl.z * SUN_UP * (2.6 * exp(-bd * 95.0) + 0.35 * exp(-bd * 14.0) + 0.6 * star);
      bead *= 1.0 - 0.94 * smoothstep(0.5, 1.0, uEcl.x) * (1.0 - smoothstep(0.97, 1.0, mr));   // in totality none of it lies on the black moon
    }
    // clouds of the dusk drift in front of both
    if (cl > 0.0 && uSky.y > 0.01) col = mix(col, mix(nC, nB, 0.45) * 0.10 + mix(nB, nA, 0.5) * 0.12 * exp(-sr * 3.0) * lightOn, cl * 0.55 * uSky.y * (1.0 - DARK));
  }

  // A flock crosses the sun, once every 32 bars; a wing beats once in two beats
  float bird = (1.0 - NIGHT) * lightOn * SUN_UP;
  if (detail > 1.5 && bird > 0.05) {
    vec2 bq = vec2(az, el) - vec2(uSun.x + mix(-0.9, 0.9, fract(uBP / 128.0 + 0.2)), SUN_EL + 0.07 + 0.015 * sin(uTime * 0.3));
    if (abs(bq.x) < 0.16 && abs(bq.y) < 0.09) {
      float c = 0.0;
      for (int i = 0; i < 9; i++) {
        float k = float(i) - 4.0;
        vec2 b = bq - vec2(-abs(k) * 0.024 + 0.05, k * 0.010 - 0.004 * abs(k)) - 0.004 * vec2(sin(uTime * 0.7 + k * 2.0), cos(uTime * 0.9 + k * 3.1));
        float size = 0.0115 - 0.0006 * abs(k);
        float x = abs(b.x) / size;
        float flap = sin(uBP * TAU / 2.0 + k * 0.7);
        float wing = b.y / size - x * (0.25 + 0.55 * flap) + 0.45 * x * x * (0.6 + 0.4 * flap);
        float th = 0.13 * (1.0 - x) + 0.10 * exp(-x * x * 40.0);
        float px1 = 1.0 / (uRes.y * uCam2.y * size);
        c = max(c, (1.0 - smoothstep(th, th + 1.5 * px1, abs(wing))) * step(x, 1.0));
      }
      col = mix(col, nC * 0.004, c * min(bird * 1.5, 1.0) * 0.92);
    }
  }

  // Far mountains, low on the horizon, clear of the monument: a pale range and a dark one before it
  if (detail > 0.5 && el < 0.09) {
    float clear = 0.533 * uMon.x;
    float lowAz = abs(az - (-uCam.y / D));
    vec3 haze = air(0.0, az) * (1.0 - 0.6 * uLife.w * (1.0 - smoothstep(FAR * 0.88, FAR, uLife.z)) * (1.0 - DARK));   // they are in the moon's shadow first
    float r1 = (0.012 + 0.07 * (vnoise(vec2(az * 6.0 + 90.0, 13.0)) * 0.6 + vnoise(vec2(az * 17.0, 21.0)) * 0.28 + vnoise(vec2(az * 55.0, 2.0)) * 0.12)) * smoothstep(clear * 0.6, clear + 0.45, lowAz);
    float r2 = (0.004 + 0.05 * (vnoise(vec2(az * 9.0 + 40.0, 3.0)) * 0.6 + vnoise(vec2(az * 26.0, 7.0)) * 0.3 + vnoise(vec2(az * 80.0, 9.0)) * 0.1)) * smoothstep(clear * 0.8, clear + 0.36, lowAz);
    vec3 rimC = mix(nB, nA, 0.4) * 0.5 * exp(-abs(azs) * 1.6) * SUN_UP * lightOn + nW * 0.10 * MOON_UP * clamp(uMoon.w, 0.0, 1.0);
    if (el < r1) col = haze * mix(0.62, 0.42, clamp(el / 0.05, 0.0, 1.0)) + rimC * exp(-(r1 - el) * 330.0) * 0.5;
    if (el < r2) col = haze * mix(0.55, 0.22, clamp(el / 0.03, 0.0, 1.0)) + rimC * exp(-(r2 - el) * 260.0);
  }
  return col * uCam2.w + bead;
}

// ---------------------------------------------------------------- monument
// Searchlights sweep the sky from behind the monument (drawn on its plane)
vec3 beams(vec2 lp) {
  float amt = uShow2.x * smoothstep(0.3, 0.8, uInt);
  if (amt < 0.01) return vec3(0.0);
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float side = fi < 2.0 ? -1.0 : 1.0;
    float k = mod(fi, 2.0);
    vec2 o = vec2(side * (0.3 + 0.48 * k), -0.19);
    float a = side * (0.12 + 0.3 * k + 0.32 * sin(uBP * TAU / 16.0 + k * 1.7));
    vec2 dir = vec2(sin(a), cos(a));
    vec2 q = lp - o;
    float along = dot(q, dir);
    float dist = abs(q.x * dir.y - q.y * dir.x);
    float on = smoothstep(0.0, 0.05, along);
    float al = max(along, 0.0) * uMon.x;   // behind the origin nothing shows; never a division by zero
    float wide = exp(-sq(dist / (0.01 + al * 0.09))) / (1.0 + al * 1.2);
    float core = exp(-sq(dist / (0.004 + al * 0.016))) / (1.0 + al * 2.5);
    float dust = 0.6 + 0.4 * vnoise(vec2(al * 9.0 - uTime * 0.6, dist * 30.0 + fi * 7.0));
    c += mix(nB, nA, 0.35 + 0.4 * k) * (wide * 0.2 * dust + core * 0.4) * on;
  }
  return c * amt * (0.65 + 0.7 * uKick);
}

// The face of the monument: dark polished stone, lit from within, moonlit, or burning
vec3 face(vec2 lp, float sd) {
  float lit = uMon.y, burn = uMon.z;
  float gy = clamp((lp.y + 0.2) / 0.4, 0.0, 1.0);
  vec3 dark = nC * 0.002 + mix(nB, nA, 0.4) * 0.026 * (1.0 - gy) * (1.0 - gy) * (1.0 - 0.7 * NIGHT);   // the glowing ground lights its foot
  vec3 glow = mix(nC, nB, gy) * 0.85;
  vec3 c = mix(dark, glow, lit);
  // fine horizontal lines, like a screen (as fine as the pixels allow)
  float lines = 70.0 * lp.y;
  float scan = smoothstep(0.38, 0.5, abs(fract(lines) - 0.5)) * (1.0 - smoothstep(0.25, 0.6, 70.0 * D / (MW * uRes.y * uCam2.y)));
  c *= 1.0 - 0.22 * scan;
  // the moon on its stone: the edges that face the moon catch it
  if (uMon.w > 0.01) {
    vec2 l = normalize(vec2(uMoon.x, max(uMoon.y, 0.1)));
    float bev = clamp((sdLogo(lp + l * 0.006) - sd) / 0.006, 0.0, 1.0) * smoothstep(-0.016, -0.002, sd);
    c += nW * uMon.w * (0.045 + 0.07 * gy + 0.7 * bev);
  }
  // burning: white hot at the heart, veined, the live colour glowing at its edges
  if (burn > 0.01) {
    float w = vnoise(vec2(lp.x * 11.0, lp.y * 11.0 - uTime * 0.7));
    float a = 1.0 - abs(2.0 * vnoise(vec2(lp.x * 38.0 + w * 3.0, lp.y * 34.0 - uTime * 1.5)) - 1.0);
    float b = 1.0 - abs(2.0 * vnoise(vec2(lp.x * 85.0 - w * 4.0 + 9.0, lp.y * 78.0 - uTime * 2.4)) - 1.0);
    float vein = a * a * a * 0.65 + b * b * b * 0.35;
    float deep = smoothstep(0.0, -0.020, sd + 0.006 * (w - 0.5));
    vec3 fire = mix(mix(nB, nA, 0.45) * 1.05, mix(nA, vec3(0.6), 0.75) * (0.92 + 0.5 * vein), deep);
    c = mix(c, fire * (1.0 + 0.25 * uKick * uInt), burn);
  }
  // a glint sweeps across the letters every two bars
  float sw = fract(uBP / 8.0) * 3.4 - 1.7;
  float g = exp(-sq((lp.x + lp.y * 1.4 - sw) * 9.0));
  c += mix(nA, vec3(0.6), 0.4) * g * (0.22 + 0.45 * uInt) * (1.0 - 0.5 * lit) * (1.0 - 0.8 * NIGHT) * (1.0 - burn);
  // the kick lights the lines
  c += nA * (1.0 - scan) * uKick * uInt * 0.08;
  return c;
}

// The monument over what is behind it: its face, the burning rim where the
// sun is behind it, and a halo
vec3 monument(vec3 bg, vec2 lp, vec2 lpS, float sunRl, float cov) {
  float sdist = sdLogo(lp);
  float back = exp(-max(length(lp - lpS) - sunRl * 0.6, 0.0) * 2.2) * (1.0 - 0.5 * DARK) * SUN_UP;
  float edgeW = 0.0055 / max(uMon.x, 0.3);           // far off the rim keeps its width on the screen
  float rimIn = smoothstep(-edgeW, 0.0, sdist) * cov;
  float halo = exp(-max(sdist, 0.0) * 60.0 * uMon.x) * (1.0 - cov);
  vec3 rimC = mix(nA, sunCol(0.3), 0.4);
  float flare = exp(-uPhr * 16.0 * 0.9) * uInt + uDrop;
  float lit = uMon.y, burn = uMon.z;
  float day = max(1.0 - NIGHT, 0.16 + 0.3 * uSky.z);    // by night only a thread of the glow behind it is left on its edge
  vec3 col = mix(bg, face(lp, sdist), cov);
  float outline = max(lit, burn);
  col *= 1.0 - mix(0.8, 0.55, burn) * outline * exp(-max(sdist, 0.0) * mix(80.0, 20.0, burn)) * (1.0 - cov);   // lit letters: a dark outline
  col += rimC * rimIn * (0.6 + 0.5 * back) * (1.0 + 1.2 * uKick * uInt + 1.5 * flare) * (1.0 - 0.6 * lit) * day * (1.0 - 0.6 * burn);
  col += rimC * halo * (0.12 + 0.3 * back) * (1.0 + uKick * uInt) * (1.0 - 0.85 * lit) * day;
  if (burn > 0.01 && cov < 1.0 && sdist < 0.3) {
    // flames lick up from the letters, and their light lies on the air around
    if (sdist < 0.17) {
      float wob = vnoise(vec2(lp.x * 13.0, lp.y * 11.0 - uTime * 1.3)) + 0.5 * vnoise(vec2(lp.x * 31.0, lp.y * 22.0 - uTime * 2.6)) - 0.75;
      float hi = vnoise(vec2(lp.x * 24.0 + wob * 1.6, lp.y * 5.0 - uTime * 1.9)) * 0.62 + vnoise(vec2(lp.x * 57.0 + wob * 2.6, lp.y * 13.0 - uTime * 3.7)) * 0.38;
      float high = 0.030 + 0.19 * hi * hi;                                    // how high it burns here
      float over = smoothstep(0.040, -0.016, sdLogo(lp - vec2(wob * 0.03, max(sdist, 0.0) + 0.022)));   // a letter right below
      float f = over * clamp(1.0 - max(sdist, 0.0) / high, 0.0, 1.0);
      float glowf = f * f, lick = 0.75 + 0.5 * hi;                            // it thins out upward and has no edge
      col += (mix(nB, nC, 0.3) * 0.75 * glowf + mix(nB, nA, 0.6) * 0.65 * glowf * glowf * f) * lick * (1.0 - cov) * burn;
    }
    col += mix(nB, nA, 0.35) * exp(-max(sdist, 0.0) * 14.0) * (1.0 - cov) * burn * (0.16 + 0.12 * uKick * uInt);
  }
  return col;
}

// ---------------------------------------------------------------- shafts
// Light from the sun streams through the slits of the letters. Accumulated in
// the monument's plane, from the pixel toward the sun.
float sunSource(vec2 q, vec2 lpS, float R, float lpH, vec3 lpM) {
  float d = length(q - lpS);
  float disk = (1.0 - smoothstep(R * 0.55, R * 0.97, d)) * smoothstep(lpM.z * 0.96, lpM.z, length(q - lpM.xy));
  float ring = (exp(-abs(d - R * 1.02) * 30.0 / R) * 1.4 + exp(-max(d - R, 0.0) * 6.0 / R) * 0.5) * smoothstep(R * 0.96, R * 1.02, d);
  float s = mix(disk, ring, uEcl.x);
  return s * step(lpH, q.y) * SUN_UP;   // the corona is wider than the set sun is deep
}
float shafts(vec2 lp0, vec2 lpS, float R, float lpH, vec3 lpM) {
  vec2 dv = lpS - lp0;
  float j = ign(gl_FragCoord.xy + fract(uTime * 7.0) * 17.0);
  float acc = 0.0, w = 1.0, tot = 0.0;
  for (int i = 0; i < 28; i++) {
    float k = (float(i) + j) / 28.0;
    vec2 q = lp0 + dv * k;
    float occ = logoCov(q, 1.5);
    acc += sunSource(q, lpS, R, lpH, lpM) * (1.0 - occ) * w;
    tot += w;
    w *= 0.955;
  }
  return acc / tot;
}

// ---------------------------------------------------------------- the river of light
// What the road becomes: light that runs towards us. x: from its middle, z: along the valley
vec3 riverLight(vec2 xz, float fwz) {
  float zc = xz.y * 0.0625 - uBP * 1.0;              // both wrap on whole turns of the noise
  float warp = vnoise(vec2(xz.x * 0.30, zc * 0.5)) - 0.5;
  float n1 = vnoise(vec2(xz.x * 0.95 + warp * 3.5, zc * 0.5 + 7.0));
  float n2 = vnoise(vec2(xz.x * 2.6 - warp * 6.0 + 30.0, zc * 1.25));
  float fine = 1.0 - smoothstep(0.8, 5.0, fwz);      // threads finer than a pixel become their mean
  float thr = mix(0.28, pow(1.0 - abs(2.0 * n1 - 1.0), 5.0), fine) + 0.7 * mix(0.2, pow(1.0 - abs(2.0 * n2 - 1.0), 7.0), fine);
  float swell = 0.72 + 0.28 * sin(TAU * (xz.y * 0.015625 - uBP * 0.5));   // a wave of light comes down it every two beats
  return mix(nC, nB, 0.75) * 0.2 * swell + mix(nB, nA, 0.5) * thr * 0.55 * swell + nW * thr * thr * 0.35;
}

// ---------------------------------------------------------------- mist
// A sea of mist lies in the valley: seven thin layers of one billowing body, from the nearest on, out to the
// horizon. rgb: its light, a: how much shows through
vec4 mist(vec3 ro, vec3 rd, float tmax, float onStone) {
  const float H = 11.0, N = 7.0;
  float tr = 1.0; vec3 acc = vec3(0.0);
  float lamp = MOON_UP * clamp(0.3 + 0.7 * uMoon.w, 0.0, 1.0);
  float az = atan(rd.x, -rd.z), azs = az - uSun.x, azm = az - uMoon.x;
  float dusk = uSky.y * (1.0 - DARK);
  vec3 low = mix(nC, nB, 0.2) * (0.010 + 0.07 * dusk);
  vec3 top = mix(nB, nW, 0.5) * (0.012 + 0.10 * lamp * (0.5 + 0.5 * exp(-azm * azm * 3.0)) + 0.09 * dusk) + mix(nB, nA, 0.45) * 0.30 * exp(-azs * azs * 7.0) * SUN_UP * (1.0 - DARK);
  vec3 hor = air(0.0, az) * 0.8;
  float slope = 1.0 / max(abs(rd.y), 1e-4);
  vec2 toLight = normalize(vec2(mix(uMoon.x, uSun.x, 0.35), -0.8));
  for (int i = 0; i < 7; i++) {
    float fi = rd.y < 0.0 ? N - 1.0 - float(i) : float(i);
    float y = H * (fi + 0.5) / N;
    float t = (y - ro.y) / (rd.y < 0.0 ? -1.0 : 1.0) * slope;
    if (t <= 0.0 || t > tmax || tr < 0.02) continue;
    vec2 q = (ro.xz + rd.xz * t) * 0.03125;
    y += (vnoise(q * 1.0 + 7.0 * fi) - 0.5) * 4.0 * (1.0 - smoothstep(60.0, 260.0, t));
    t = clamp((y - ro.y) / (rd.y < 0.0 ? -1.0 : 1.0) * slope, 0.0, tmax);
    q = (ro.xz + rd.xz * t) * 0.03125;
    float px = t * slope / (uRes.y * uCam2.y) * 0.03125;   // a pixel, in cells
    float a = vnoise(q + vec2(uTime * 0.05, 0.0)), b = vnoise(q * 3.0 + vec2(-uTime * 0.09, 40.0)), c = vnoise(q * 8.0 + vec2(uTime * 0.16, 90.0));
    float n = mix(0.5, a, 1.0 - smoothstep(0.06, 0.4, px)) * 0.64 + mix(0.5, b, 1.0 - smoothstep(0.02, 0.13, px)) * 0.26 + mix(0.5, c, 1.0 - smoothstep(0.008, 0.05, px)) * 0.10;
    // the side of a billow that faces the light
    float side = (a - vnoise(q + vec2(uTime * 0.05, 0.0) + toLight * 0.35)) * 2.4 * (1.0 - smoothstep(0.06, 0.4, px))
      + (b - vnoise(q * 3.0 + vec2(-uTime * 0.09, 40.0) + toLight * 0.35)) * 0.8 * (1.0 - smoothstep(0.02, 0.13, px));
    float crown = smoothstep(0.14, 0.74, n);                                 // how high the body stands here (0..1 of H)
    float dens = smoothstep(0.0, 0.35, crown - (fi + 0.5) / N * 0.85);
    float al = 1.0 - exp(-dens * min(H / N * slope, 40.0) * 0.16 * uLand.w * (1.0 - 0.75 * onStone * smoothstep(150.0, 350.0, t)));
    float lit = clamp(0.25 + 0.9 * ((fi + 0.5) / N) / max(crown, 0.2) * (0.4 + 0.6 * crown) + side, 0.0, 1.0);
    vec3 c3 = mix(mix(low, top, lit * lit), hor, 1.0 - exp(-t * 0.0016));
    float dzm = t * -rd.z;
    c3 *= 1.0 - 0.80 * uLife.w * smoothstep(-6.0, 6.0 + 0.05 * dzm, dzm - uLife.z + (a - 0.5) * 22.0) * (1.0 - DARK);   // the moon's shadow runs over it
    acc += tr * al * c3;
    tr *= 1.0 - al;
  }
  return vec4(acc, tr);
}

// The bank: the mist wells up at the valley's end, between us and the monument, until the letters stand in it. Four
// curtains of it one behind the other, each with its own crown. The same light as the sea's, so it grows out of it.
vec4 bank(vec3 ro, vec3 rd) {
  float fwd = max(-rd.z, 1e-3), tr = 1.0;
  vec3 acc = vec3(0.0);
  float lamp = MOON_UP * clamp(0.3 + 0.7 * uMoon.w, 0.0, 1.0), dusk = uSky.y * (1.0 - DARK);
  float az = atan(rd.x, -rd.z), azs = az - uSun.x, azm = az - uMoon.x;
  vec3 low = mix(nC, nB, 0.3) * (0.012 + 0.10 * dusk);
  vec3 top = mix(nB, nW, 0.5) * (0.014 + 0.12 * lamp * (0.5 + 0.5 * exp(-azm * azm * 3.0)) + 0.10 * dusk) + mix(nB, nA, 0.45) * 0.34 * exp(-azs * azs * 9.0) * SUN_UP * (1.0 - DARK);
  vec3 hor = air(0.0, az) * 0.8;
  float up = uBank * (1.4 - 0.4 * uBank);
  for (int i = 0; i < 4; i++) {
    float fi = float(i), T = D * (0.60 + 0.10 * fi);
    vec2 w = vec2(ro.x + rd.x / fwd * T, ro.y + rd.y / fwd * T) * 0.03125;
    if (w.y > 2.8) continue;
    vec2 q = vec2(w.x + fi * 11.0 + uTime * (0.020 + 0.012 * fi), fi * 7.0);
    float big = vnoise(vec2(q.x * 0.55, q.y + uTime * 0.02)), mid = vnoise(vec2(q.x * 1.7, q.y + 3.0 - uTime * 0.03));
    float crown = mix(-1.9, 1.42, up) + 0.85 * big + 0.28 * mid;               // its height here, in cells of 32: as ragged when it is low
    vec2 c = vec2(q.x, w.y - 0.7 * crown + fi * 5.0);
    float a = vnoise(c * 2.1), b = vnoise(c * 5.3 + vec2(uTime * 0.03, 40.0)), e = vnoise(c * 13.0 + vec2(-uTime * 0.05, 90.0));
    float n = a * 0.55 + b * 0.30 + e * 0.15;
    float in1 = crown - w.y + (n - 0.5) * 0.85;                                  // how deep in it this is; its edge is made of billows
    float al = smoothstep(0.0, 0.20, in1) * (0.66 + 0.33 * smoothstep(0.15, 0.7, in1)) * smoothstep(0.0, 0.62, up);   // (it goes thin all over as it sinks)
    // the side of a billow that faces the light, above and toward the sun and the moon
    vec2 l = normalize(vec2(mix(uMoon.x, uSun.x, 0.35) - az, 0.55));
    float side = (a - vnoise(c * 2.1 + l * 0.42)) * 0.9 + (b - vnoise(c * 5.3 + vec2(uTime * 0.03, 40.0) + l * 0.42)) * 0.6;
    float lit = clamp(0.95 * exp(-max(in1, 0.0) * 1.1) + 0.18 + side, 0.0, 1.0);
    // toward its foot it is the haze over the sea, and has no edge there
    vec3 c3 = mix(mix(low, top, lit), hor, max(0.10 + 0.08 * fi, 0.9 * smoothstep(0.75, 0.0, w.y)));
    c3 *= 1.0 - 0.72 * uLife.w * smoothstep(-6.0, 6.0 + 0.05 * T, T - uLife.z) * (1.0 - DARK);   // the moon's shadow lies on it
    acc += tr * al * c3;
    tr *= 1.0 - al;
  }
  return vec4(acc, tr);
}

void main() {
  nA = atLum(uColA); nB = atLum(uColB); nC = atLum(uColC);
  nW = mix(nA, vec3(0.6), 0.6);
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float FOCAL = uCam2.y;

  // Camera: travels down the valley, facing the monument (a yaw off it)
  vec3 ro = vec3(uCam.y, uCam.x, uZ);
  float yaw = uCam2.x - uCam.y * 0.6 / D;
  float cp = cos(uCam.w), spi = sin(uCam.w);
  vec3 fw = vec3(sin(yaw) * cp, spi, -cos(yaw) * cp);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  float cr = cos(uCam.z), sn = sin(uCam.z);
  vec3 rt2 = rt * cr + up * sn;
  vec3 up2 = up * cr - rt * sn;
  vec3 rd = normalize(p.x * rt2 + p.y * up2 + FOCAL * fw);

  // The monument's plane, the sun and the horizon in that plane
  float tm = D / max(-rd.z, 1e-3);
  vec3 pm = ro + rd * tm;
  vec2 lp = vec2(pm.x / MW, (pm.y - MY) / MW);
  vec2 lpS = vec2((ro.x + D * tan(uSun.x)) / MW, (ro.y + D * tan(SUN_EL) / cos(uSun.x) - MY) / MW);
  float sunRl = D * tan(SUN_R) / MW;
  float lpH = (ro.y - MY) / MW;
  // Its eruption on a drop: the monument rises out of the ground. Everything in its plane is measured from the
  // letters, so the letters move and the sun and the horizon stay (the lift is exactly 0 while it simply plays).
  float lift = uLift / MW;
  lp.y -= lift; lpS.y -= lift; lpH -= lift;

  vec3 col;

  // ---- ground: the valley's mountains, marched; the road between them is flat
  float tFloor = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tEnd = min(tFloor, FAR);
  float tg = 1e5;
  float hitT = 0.0;
  // seen from the camera a ray keeps its place across the valley all the way out: how far up its side it runs
  float up1 = smoothstep(uLand.x, uLand.x + 0.34, abs(rd.x / max(-rd.z, 1e-3) + uCam.y / D));
  if (rd.y > 0.0) tEnd = min(tEnd, (up1 * (44.0 * uLand.y + 6.0) - ro.y) / rd.y);
  if (tEnd > 0.0 && up1 > 0.0) {
    // nothing stands on the road: begin where the ray leaves it
    float t = max(0.5, (ROAD + 1.0 - sign(rd.x) * ro.x) / max(abs(rd.x), 1e-3)), t0 = t;
    float dy0 = 1e5, t1 = t;                         // the height over the ground one step back, and the place two back
    for (int i = 0; i < 96; i++) {
      if (t > tEnd) break;
      vec3 P = ro + rd * t;
      float dy = P.y - terrain(P.xz, t * -rd.z);
      if (dy < 0.002 * t) { hitT = 1.0; break; }
      if (dy > dy0 && dy0 < (t - t0) * 1.2) {
        // it came close and goes away again: a crest thinner than a step may stand between
        for (int k = 1; k < 7; k++) {
          float m = mix(t1, t, float(k) / 7.0);
          vec3 Q = ro + rd * m;
          if (Q.y - terrain(Q.xz, m * -rd.z) < 0.002 * m) { hitT = 1.0; t0 = mix(t1, t, float(k - 1) / 7.0); t = m; break; }
        }
        if (hitT > 0.5) break;
      }
      t1 = t0; t0 = t; dy0 = dy;
      t += max(dy * 0.5, 0.05 + t * 0.013);          // a ray that grazes the ground still gets to its end
    }
    if (hitT > 0.5) {
      for (int i = 0; i < 5; i++) {
        float m = 0.5 * (t0 + t);
        vec3 P = ro + rd * m;
        if (P.y - terrain(P.xz, m * -rd.z) < 0.002 * m) t = m; else t0 = m;
      }
      tg = t;
      if (tFloor < FAR && terrain(ro.xz + rd.xz * t, t * -rd.z) < 0.02) hitT = 0.0;   // that is the flat floor
    }
  }
  if (hitT < 0.5 && tFloor < FAR) tg = tFloor;

  vec3 P = ro + rd * min(tg, FAR);
  float dz = min(tg, FAR) * -rd.z;
  vec2 g = P.xz / 4.0;
  vec2 gfw = fwidth(g);
  float fwz = fwidth(P.z);
  float fwx = fwidth(P.x);

  // the haze the valley fades into, and what shows below the horizon past the ground's reach
  vec3 fogC = sky(normalize(vec3(rd.x, max(rd.y, 0.0) * 0.3, rd.z)), 0.0) * 0.55;
  // the shadow of the moon: it races down the valley towards us; behind its front the day is out
  float wob = (vnoise(P.xz * 0.0625 + 3.0) - 0.5) * 14.0;
  float shade = uLife.w * smoothstep(-3.0, 5.0 + 0.05 * dz, dz - uLife.z + wob);
  fogC *= 1.0 - 0.75 * shade * (1.0 - DARK);      // the air over the shaded land is dark too
  float daylight = SUN_UP * (1.0 - shade) * (1.0 - 0.9 * DARK);
  float moonlight = MOON_UP * clamp(0.25 + 0.75 * uMoon.w, 0.0, 1.0);
  if (tg < FAR) {
    vec3 gc;
    float dm = length(vec2(P.x, P.z - (uZ - RD)));
    float rl = ringLight(dm, fwz);
    float line = gridLines(g + 0.5 / 48.0, gfw);
    float wire = uLand.z * (1.0 - 0.55 * shade);
    float pulse = 0.45 + 0.55 * uBeat + 2.5 * rl;
    vec3 lineC = mix(nB, nC, 0.3);
    float lake = uShow2.w;
    vec3 wat = water(P.xz, dz);
    float rx0 = wat.x, wide = wat.y;                  // from the middle of the road or the river, and its half width here
    vec3 sd = normalize(vec3(sin(uSun.x), max(SUN_EL, 0.02), -cos(uSun.x)));
    vec3 md = normalize(vec3(sin(uMoon.x) * 0.8, 0.55, -0.35));   // the moon's light, from high enough to show the slopes
    float offBank = max(abs(rx0) - wide, 0.0);   // the river lights its banks
    vec3 bank = mix(nB, nA, 0.3) * uLife.x * (0.16 * exp(-offBank * 0.28) + 0.07 * exp(-offBank * 0.035)) * (0.7 + 0.5 * uBeat);
    if (P.y > 0.02) {
      // mountains: dark glossy stone, a wire grid, the sun glinting off the slopes, frost on the heights
      float e = 0.06 + tg * 0.002;
      float h0 = terrain(P.xz, dz);
      vec3 n = normalize(vec3(h0 - terrain(P.xz + vec2(e, 0.0), dz), e, h0 - terrain(P.xz + vec2(0.0, e), dz)));
      float fine = 1.0 - smoothstep(0.10, 0.9, max(fwx, fwz * 0.4));   // folds finer than a pixel would only sparkle
      float f0 = folds(P.xz);
      n = normalize(n + vec3(f0 - folds(P.xz + vec2(0.3, 0.0)), 0.0, f0 - folds(P.xz + vec2(0.0, 0.3))) * 1.6 * fine * smoothstep(0.5, 5.0, P.y));
      float spec = pow(max(dot(reflect(rd, n), sd), 0.0), 14.0) * daylight * 0.8;
      float rim = pow(clamp(1.0 - dot(n, -rd), 0.0, 1.0), 4.0);
      float hb = smoothstep(0.05, 1.5, P.y);   // 0 on the valley floor, 1 on a slope
      float frost = smoothstep(7.0, 15.0, P.y + 9.0 * (vnoise(P.xz * 0.1875) - 0.5)) * smoothstep(0.35, 0.8, n.y);
      float alb = mix(0.35, 1.0, frost);
      gc = nC * mix(0.002, 0.003 * (0.4 + 0.6 * n.y), hb);
      gc += mix(nC, nB, 0.35) * (0.02 + 0.10 * uSky.y * (1.0 - DARK)) * (0.35 + 0.65 * n.y) * alb * (1.0 - 0.6 * NIGHT) * (1.0 - 0.7 * shade);   // the sky's own light
      gc += mix(nB, nA, 0.35) * 0.10 * max(dot(n, normalize(vec3(sd.x, 0.45, -0.6))), 0.0) * alb * hb * daylight;
      gc += mix(nB, nW, 0.7) * mix(0.16, 0.36, NIGHT) * pow(max(dot(n, md), 0.0), 1.5) * alb * hb * moonlight;
      gc += mix(nB, nW, 0.5) * 0.05 * max(n.y, 0.0) * alb * hb * uEcl.x * SUN_UP;             // the corona's light
      gc += mix(nB, nA, 0.4) * (spec * 0.7 + rim * 0.05 * (1.0 - 0.5 * NIGHT)) * (1.0 - 0.6 * DARK) * hb;
      gc += lineC * line * pulse * mix(0.45, 0.3, hb) * wire;
      gc += nA * rl * 0.35;
      gc += bank * (0.5 + 0.5 * n.y);
    } else {
      // valley floor and the mirror road
      float road = 1.0 - smoothstep(wide - 0.15, wide + 0.15, abs(rx0));
      vec2 rq = P.xz;
      float rf = 1.0 - smoothstep(0.4, 2.0, fwz);   // ripples finer than a pixel would only speckle
      float rx = rf * (0.005 * sin(rq.y * (4433.0 * WZ) + uTime * 1.9) + 0.003 * sin(rq.y * (8084.0 * WZ) - rq.x * 0.8 + uTime * 1.3));
      float rz = rf * (0.008 * sin(rq.y * (2347.0 * WZ) - uTime * 1.1) + 0.005 * sin(rq.y * (5997.0 * WZ) + rq.x * 1.1 + uTime * 2.1));
      if (lake > 0.01) {
        vec2 w1 = rq * vec2(0.25, 0.625) + vec2(uTime * 0.10, uTime * 0.34), w2 = rq * vec2(0.8125, 1.75) + vec2(-uTime * 0.22, uTime * 0.6);
        float f1 = 1.0 - smoothstep(0.6, 3.0, fwz), f2 = 1.0 - smoothstep(0.2, 1.2, fwz);
        rx = mix(rx, (vnoise(w1) - 0.5) * 0.016 * f1 + (vnoise(w2) - 0.5) * 0.010 * f2, lake);
        rz = mix(rz, (vnoise(w1 + 31.0) - 0.5) * 0.060 * f1 + (vnoise(w2 + 57.0) - 0.5) * 0.045 * f2, lake);
      }
      rz += rl * 0.10 * lake;
      vec3 mirror = vec3(0.0);
      if (road > 0.0) {
        vec3 nrm = normalize(vec3(rx, 1.0, rz * (1.0 + uBass * (1.0 - lake))));
        vec3 rr = reflect(rd, nrm);
        rr = normalize(vec3(rr.x, max(rr.y, 0.002), rr.z));   // a ripple never tips it under the horizon
        vec3 refl = sky(rr, 1.0);
        float tmr = (P.z - (uZ - D)) / max(-rr.z, 1e-3);   // < 0: this bit of road lies past the monument
        if (tmr > 0.0) {
          vec3 pr = P + rr * tmr;
          vec2 lpr = vec2(pr.x / MW, (pr.y - MY - uLift) / MW);
          refl = monument(refl + beams(lpr), lpr, lpS, sunRl, logoCov(lpr, 1.0));
        }
        float fres = 0.05 + 0.95 * pow(clamp(1.0 - dot(nrm, -rd), 0.0, 1.0), 5.0);
        mirror = refl * mix(mix(0.25, 0.55, lake), mix(0.75, 0.9, lake), fres);
        // glitter where the road holds the sun: tiny glints that twinkle with the hats
        vec2 gq = P.xz * vec2(2.2, 0.9);
        float gh = hash21(floor(gq) + floor(uTime * 9.0) * 13.0);
        float gdd = length(fract(gq) - 0.5);
        float glit = step(0.93, gh) * (1.0 - smoothstep(0.0, 0.35, gdd)) * (1.0 - smoothstep(0.1, 0.6, fwz));
        mirror += mix(nA, vec3(0.6), 0.5) * glit * smoothstep(0.2, 0.9, dot(refl, vec3(0.33))) * (0.8 + 1.5 * uHigh);
        if (uLife.x > 0.01) mirror = mirror * (1.0 - 0.5 * uLife.x) + riverLight(vec2(rx0, P.z), fwz) * uLife.x * (0.8 + 0.35 * uBeat + 1.5 * rl);
      }
      gc = mix(nC * 0.002, mirror, road);
      gc += mix(nC, nB, 0.35) * (0.02 + 0.10 * uSky.y * (1.0 - DARK)) * 0.35 * (1.0 - 0.6 * NIGHT) * (1.0 - 0.7 * shade) * (1.0 - road);
      gc += mix(nB, nW, 0.6) * 0.014 * moonlight * (1.0 - road);
      gc += lineC * line * pulse * mix(0.45, 0.13 * (1.0 - uLife.x) * (1.0 - lake), road) * wire;
      gc += bank * (1.0 - road);
      // road edges and the chase lights beside them
      float ex = abs(abs(rx0) - wide) / max(fwx, 1e-4);
      gc += nA * (1.0 - min(ex / 1.5, 1.0)) * (0.32 + 0.32 * uBeat + 0.8 * rl) * (0.35 + 0.65 * uLand.z) * (1.0 - 0.7 * lake);
      float lz = (fract(P.z / 8.0) - 0.5) * 8.0;
      float lx = abs(rx0) - (wide + 1.2);
      float lr = 0.20 + 0.07 * NIGHT + fwz * 1.2;
      float lamp = exp(-(lx * lx + lz * lz) / (lr * lr)) * (0.18 * 0.18) / (lr * lr);
      float chase = exp(-fract(floor(P.z / 8.0) / 16.0 + uBP * 0.5) * 6.0);
      gc += mix(nB, nA, chase) * lamp * (0.6 + 2.2 * chase * uInt) * (1.0 + 1.6 * NIGHT);
      gc += mix(nB, nA, 0.4) * NIGHT * chase * uInt * 0.16 * exp(-(lx * lx + lz * lz) * 0.35) * (1.0 - lake);   // and light the ground around them
      gc += nA * rl * mix(0.5, 0.28, road);
      if (lake > 0.01) gc += mix(nB, nW, 0.7) * moonlight * lake * road * exp(-sq((atan(rd.x, -rd.z) - uMoon.x) / 0.10)) * (0.05 + 0.5 * pow(vnoise(vec2(P.x * 1.2, P.z * 0.75 + uTime * 0.8)), 4.0) * rf + 0.06 * (1.0 - rf));
    }
    // small lamps of the valley: they come on where the night (or the shadow) lies
    float town = uLife.y * max(NIGHT, max(shade, DARK)) * smoothstep(14.0, 45.0, tg);
    if (town > 0.01 && abs(rx0) > wide + 3.0) {
      vec2 tq = P.xz * 0.5;
      vec2 ti = floor(tq);
      float th = hash21(mod(ti, 8192.0) + 17.0);
      float where = smoothstep(0.52, 0.7, vnoise(P.xz * 0.03125 + 77.0));   // in hamlets
      vec2 td = (fract(tq) - 0.5 - (vec2(hash21(ti + 3.3), hash21(ti + 6.1)) - 0.5) * 0.7) * 2.0;
      float tr = 0.10 + fwz * 0.8, trx = 0.10 + fwx * 0.8;
      float tl = exp(-sq(td.x / trx) - sq(td.y / tr)) * (0.10 / tr) * (0.10 / trx) * 6.0;
      gc += mix(nA, nW, 0.4) * step(0.86, th) * where * min(tl, 1.6) * town * (0.75 + 0.5 * uHigh * hash21(ti + 9.0));
    }
    // the edge of the shadow: a line of last light that runs with it
    gc += mix(nB, nA, 0.6) * uLife.w * (1.0 - DARK) * SUN_UP * (0.55 * exp(-sq((dz - uLife.z + wob) / (0.8 + 0.012 * dz))) + 0.14 * exp(-max(uLife.z - dz - wob, 0.0) * 0.06) * step(dz + wob, uLife.z)) * smoothstep(FAR, FAR * 0.8, uLife.z);
    gc *= 1.0 - 0.72 * shade * (1.0 - uLife.x) * (1.0 - DARK * 0.4);
    // haze: the valley dissolves into the horizon's glow, all the way at the ground's reach
    float fog = max(1.0 - exp(-tg * 0.0055), smoothstep(FAR * 0.55, FAR, tg));
    col = mix(gc * uCam2.w, fogC, fog);
  } else if (rd.y < 0.0) {
    col = fogC;
  } else {
    col = sky(rd, 2.0);
  }

  // ---- the monument, the searchlights behind it, with everything nearer than its plane in front
  float lc = (tm < min(tg, tFloor)) ? 1.0 : 0.0;   // the ground goes on past its last drawn stone
  float covHere = logoCov(lp, 0.0) * lc;
  if (lc > 0.5) col = monument(col + beams(lp) * (1.0 - 0.6 * SUN_UP * (1.0 - smoothstep(sunRl * 0.9, sunRl * 1.05, length(lp - lpS)))), lp, lpS, sunRl, covHere);

  float onMoon = 1.0 - smoothstep(uMoon.z * 0.97, uMoon.z, length(from(rd, uMoon.xy)));

  // ---- light shafts through the letters, in the air above the ground
  float shD = length(lp - lpS);
  float shF = exp(-max(shD - sunRl * 0.5, 0.0) * 1.2) * (1.0 - 0.5 * DARK);
  if (covHere < 1.0 && lp.y > lpH - 0.12 && shF > 0.01 && SUN_UP > 0.0) {
    // the moon in the monument's plane (z: its radius there)
    vec3 lpM = vec3((ro.x + D * tan(uMoon.x)) / MW, (ro.y + D * tan(uMoon.y) / cos(uMoon.x) - MY) / MW - lift, D * tan(uMoon.z) / MW);
    float onSun = 1.0 - smoothstep(sunRl * 0.85, sunRl * 1.05, shD);
    float sh = shafts(lp, lpS, sunRl, lpH, lpM) * (1.0 - covHere) * shF * (1.0 - 0.9 * onMoon) * (1.0 - 0.8 * onSun);
    sh *= smoothstep(lpH - 0.12, lpH + 0.04, lp.y);
    vec3 shC = mix(sunCol(0.2), nA, 0.3);
    col += shC * sh * (0.26 + 0.13 * uBass + 0.13 * uKick * uInt) * uCam2.w;
  }

  // ---- the bank of cloud: over the letters, the light through them and the sky behind; behind the land that is near
  float past = smoothstep(FAR * 0.5, FAR, tg) * (1.0 - hitT);   // (it lies on the far end of the sea, not on a hill)
  if (tg >= FAR) past = 1.0;
  if (uBank > 0.002 && past > 0.0) {
    vec4 bk = mix(vec4(0.0, 0.0, 0.0, 1.0), bank(ro, rd), past);
    col = col * bk.a + bk.rgb * uCam2.w;
    covHere *= bk.a;                                // what comes after knows nothing of a letter that stands in it
  }

  if (uLand.w > 0.01) {
    vec4 ms = mist(ro, rd, covHere > 0.5 ? tm : tg < FAR ? tg : 6000.0, covHere);
    col = mix(col, col * ms.a + ms.rgb, min(uLand.w, 1.0));
  }

  // nothing of the near air floats in front of the black moon
  float clearOf = 1.0 - uEcl.x * onMoon;

  // ---- embers rise from the burning letters
  if (uShow2.z > 0.01) {
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      vec2 eq = lp * (15.0 + 11.0 * fi) - vec2(0.0, uTime * (2.2 + fi));
      vec2 ei = floor(eq);
      vec2 ef = fract(eq) - 0.5;
      float eh = hash21(ei + fi * 31.0);
      ef.x -= 0.3 * sin(uTime * 2.0 + eh * 40.0);
      vec2 eo = ef - (vec2(hash21(ei + 4.4), hash21(ei + 2.8)) - 0.5) * 0.5;
      float ed = eo.x * eo.x * 420.0 + eo.y * eo.y * 90.0;   // drawn out along their way
      float life = exp(-max(lp.y + 0.1, 0.0) * 2.6) * smoothstep(-0.25, -0.1, lp.y) * (1.0 - smoothstep(0.8, 1.15, abs(lp.x)));
      col += mix(nB, nA, 0.3 + 0.4 * hash21(ei + 7.0)) * step(0.8, eh) * exp(-ed) * life * uShow2.z * 1.9 * clearOf;
    }
  }

  // ---- dust motes drifting toward the camera, lit by the sun
  // the sun on screen, never under the horizon: while it sets, its streak stays on the horizon and goes with it
  float sEl = max(SUN_EL, 0.0);
  vec3 sun = vec3(sin(uSun.x) * cos(sEl), sin(sEl), -cos(uSun.x) * cos(sEl));
  vec3 sl = vec3(dot(sun, rt2), dot(sun, up2), dot(sun, fw));
  vec2 sp = sl.xy / max(sl.z, 1e-3) * FOCAL;
  float motes = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float z = fract(fi / 5.0 - uZ / 256.0 + uSeed * 0.1);
    float depth = mix(9.0, 0.6, z);
    vec2 q = (p - vec2(0.0, -0.05)) * depth + vec2(fi * 7.3, fi * 3.1);
    vec2 ci = floor(q * 3.0);
    vec2 cf = fract(q * 3.0) - 0.5;
    float hs = hash21(ci + fi * 17.0);
    vec2 o = vec2(hash21(ci + 1.3), hash21(ci + 9.1)) - 0.5;
    float d = length(cf - o * 0.6);
    float r = 0.05 + 0.04 * (1.0 - z);
    motes += step(0.85, hs) * (1.0 - smoothstep(r * 0.2, r, d)) * smoothstep(0.0, 0.25, z) * (1.0 - smoothstep(0.75, 1.0, z)) * (0.4 + 0.6 * z);
  }
  float fwd = exp(-length(p - sp) * 2.0) * SUN_UP;
  motes *= 1.0 - 0.9 * onMoon;
  col += mix(nB, nA, 0.5) * motes * (0.04 + 0.4 * fwd) * (1.0 - 0.7 * DARK) * (0.7 + 1.0 * uKick * uInt) * uCam2.w;

  // ---- anamorphic streak through the sun (not across the letters; it sets with the sun)
  float sv = (1.0 - DARK) * SUN_UP;
  col += mix(nB, nA, 0.5) * exp(-abs(p.y - sp.y) * 110.0) * exp(-abs(p.x - sp.x) * 1.4) * 0.24 * sv * (1.0 + uKick * uInt * 0.6) * (1.0 - covHere) * uCam2.w;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/** Value noise source: 256x256 random bytes, the same on every load. */
function noiseTexture(): THREE.DataTexture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  let s = 1234567;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    data[i] = (s >> 16) & 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

class Horizon implements Scene {
  name = 'Horizon';
  kind: Kind = 'peak';
  bloom = BLOOM;
  /** Its share of the page's colour split (update). */
  split = 1;
  /** Its files (live/horizon/): the Moon as NASA has measured it, a photographed Milky Way. */
  private stock = new Stock('horizon');
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** It tells its own story, and draws its own bang on the drop: the light that bursts out around the moon. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance. Leaving, from any chapter, its SUNSET: the sun and the moon go down behind the
   * monument (their last light through the letters), night falls over the valley, the stars come out one by one and
   * the letters light up from within; the fade hands that calm night over. Coming in, the same backwards, but dark:
   * out of a black night the stars, the road and the chapter's own light come up. On a drop, its ERUPTION: cut on
   * the kick, the monument bursts up out of the ground and settles in its place within the beat.
   */
  moves: Moves = {
    exit: { break: { own: 12, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  private u = {
    // the page's uInt and uBeat, with the drop's own loudness in them (update): these two win over the shared ones
    uInt: { value: 0.6 },
    uBeat: { value: 0 },
    uSeed: { value: 0 },
    uZ: { value: 0 },
    uPhr: { value: 0 },
    uBP: { value: 0 },
    uCam: { value: new THREE.Vector4() },
    uCam2: { value: new THREE.Vector4() },
    uMon: { value: new THREE.Vector4() },
    uSun: { value: new THREE.Vector4() },
    uMoon: { value: new THREE.Vector4() },
    uSky: { value: new THREE.Vector4() },
    uEcl: { value: new THREE.Vector4() },
    uLand: { value: new THREE.Vector4() },
    uLife: { value: new THREE.Vector4() },
    uShow: { value: new THREE.Vector4() },
    uShow2: { value: new THREE.Vector4() },
    uRingAge: { value: new THREE.Vector4(99, 99, 99, 99) },
    uRingAmp: { value: new THREE.Vector4() },
    uTurn: { value: 0 },
    uLift: { value: 0 },
    uBank: { value: 0 },
    uNoise: { value: noiseTexture() },
    uMoonMap: { value: this.stock.picture('moon.webp', { colour: true }) },
    uMoonN: { value: this.stock.picture('moon-n.webp') },
    uNight: { value: this.stock.picture('night.webp') },
    uNightStars: { value: this.stock.picture('night-stars.webp') },
    uTurnSky: { value: 0 },
  };
  /** What is shown, and the picture the way to it began from. */
  private pose: Pose = Object.assign({}, NIGHT_ROAD);
  private start: Pose = Object.assign({}, NIGHT_ROAD);
  /** Beats since that way began, and its length. */
  private wayAt = 0;
  private wayLen = 0;
  private last: { chapter: Chapter; beatsIn: number; shot: number } | null = null;
  /** Its own rush through the build, on top of the page's travel (world units; a build is worth a few hundred). */
  private rushed = 0;
  private seed = 0;
  /** What of it is seen over the scene before it, and after it. */
  hint = new HorizonHint(this.u);
  private ringAge = [99, 99, 99, 99];
  private ringAmp = [0, 0, 0, 0];
  private ringNext = 0;
  private lastKick = -1;

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u),
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: GLSL_COMMON + FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  load(): Promise<void> { return this.stock.load(); }

  enter(): void {
    this.seed = Math.floor(Math.random() * 1000);
    this.u.uSeed.value = this.seed;
    this.last = null;
    this.rushed = 0;
    for (let i = 0; i < 4; i++) { this.ringAge[i] = 99; this.ringAmp[i] = 0; }
    this.lastKick = -1;
  }

  update(f: Frame): void {
    const a = f.audio, s = midway(f.story, 0.35), t = f.t;   // (out of a groove: the moon is on its way over the sun already)
    const dt = Math.max(0, f.dt || 0);
    const bpm = a && a.bpm > 0 ? a.bpm : 120;
    // the loudness the page reads takes some beats to rise after a breakdown: the drop does not wait for it
    const intensity = Math.max(a ? clamp(a.intensity, 0, 1) : 0.6, s.chapter === 'drop' ? 1 : 0);
    const db = dt * bpm / 60;
    this.u.uInt.value = intensity;
    this.u.uBeat.value = a ? a.beat * intensity : 0;
    // the step of a beat: the same shove as journey() in the shaders, on the LIVE beat (the music's phase), wherever
    // between two beats this scene began
    const fb = a ? clamp(a.beatPhase, 0, 1) : 0;
    const shove = 1 - Math.pow(1 - fb, 3) - fb;

    // ---- the story: where everything should be, and the way there from where it was as this chapter (or this shot,
    // or this place in the track, when the deck jumps) began
    const v = f.variant + this.seed;
    const phrase = a ? (((a.beatIndex % 16) + 16) % 16) + fb : 16;
    const L = this.pose, to = aim(s, v, t, shove, phrase);
    const l = this.last, shot = s.chapter === 'groove' || s.chapter === 'peak' ? Math.floor(v) : 0; // the chapters with shots
    const jumped = !!l && l.chapter === s.chapter && Math.abs(s.beatsIn - l.beatsIn - db) > 0.5; // a deck's loop may be one beat long
    if (!l) this.wayLen = 0;
    else if (l.chapter !== s.chapter || jumped || l.shot !== shot) {
      Object.assign(this.start, L);
      this.wayAt = 0;
      // ... but no longer than what is left of the chapter, where that is known: cued in late, it still arrives. A step
      // back in the same chapter (a loop) keeps its length, so that the picture does not swing with it
      const rest = s.beatsLeft !== null && !(jumped && s.beatsIn < l.beatsIn) ? Math.max(1, s.beatsLeft) : Infinity;
      this.wayLen = Math.min(rest, l.chapter !== s.chapter ? WAY[s.chapter] : jumped ? 6 : 8);
    }
    this.last = { chapter: s.chapter, beatsIn: s.beatsIn, shot };
    this.wayAt += db;
    // Every value lies between its two ends, however the end moves meanwhile and however often the way begins anew (a
    // loop): nothing piles up. The bead on a phrase line is a hit: it comes at once, also when the shot changes there.
    const way = this.wayLen > 0 ? ease(this.wayAt / this.wayLen) : 1;
    for (const k of KEYS) L[k] = way < 1 ? mix(this.start[k], to[k], way) : to[k];
    L.glint = Math.max(L.glint, to.glint);

    // ---- its own exit and entrance: a pure function of how far it is gone, over the picture as it is
    const mv = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    const leaving = f.exit > 0;
    const dusk = f.moment === 'drop' ? 0 : mv;
    const sunK = ease(dusk / 0.75), nightK = ease((dusk - 0.15) / 0.85), litK = leaving ? ease((dusk - 0.3) / 0.5) : 0;
    const sunEl = mix(L.sunEl, Math.min(L.sunEl, SET_EL), sunK), moonEl = mix(L.moonEl, Math.min(L.moonEl, SET_EL), sunK);
    const dim = 1 - nightK;

    // ---- the sun and the moon: how much of it is covered decides the light
    const cs = Math.cos(sunEl) * Math.cos(moonEl) * Math.cos(L.sunAz - L.moonAz) + Math.sin(sunEl) * Math.sin(moonEl);
    const cov = covered(L.sunR, L.moonR, Math.tan(Math.acos(clamp(cs, -1, 1)) * 0.999));
    const dark = ease((cov - 0.45) / 0.55);
    const total = ease((cov - 0.90) / 0.10);
    const bead = cov > 0.9 && cov < 1 ? ease((cov - 0.9) / 0.07) * (1 - ease((cov - 0.996) / 0.004)) : 0;
    // the page's bloom is light spilled over everything near: under the eclipse it would fill the black of the moon
    this.bloom = mix(BLOOM, 0.42, total * dim);

    // the kick's colour split tears small stars on black into red, green and blue: under the night sky, less of it
    this.split = mix(1, 0.3, ease((Math.max(L.night, nightK) - 0.4) / 0.5));

    // ---- travel
    const j = f.travel + shove * intensity;
    this.rushed += db * L.rush * SPEED;
    this.u.uZ.value = -(j * SPEED + this.rushed);

    const u = this.u;
    // the night sky turns, and back again before the Milky Way has left the frame
    u.uTurnSky.value = 0.16 * Math.sin(t * 0.0075);
    // a small dip on every kick, as if the ground took the hit
    const kick = a ? a.kick * intensity : 0;
    u.uCam.value.set(
      Math.max(0.6, L.h + Math.sin(t * 0.21) * 0.25 * (0.5 + L.h * 0.05) - kick * (0.1 + L.h * 0.012)),
      L.x + Math.sin(t * 0.093) * 1.2,
      L.roll + Math.sin(t * 0.071) * 0.02 + L.shake * Math.sin(t * 41),
      L.pitch + Math.sin(t * 0.13) * 0.006 + L.shake * Math.sin(t * 53 + 1),
    );
    u.uCam2.value.set(L.yaw, L.foc, clamp(s.vocal, 0, 1), L.light);
    u.uMon.value.set(Math.max(LEAST, L.size), mix(L.lit, 1, litK) * (leaving ? 1 : dim), L.burn * dim, L.silver * dim);
    u.uSun.value.set(L.sunAz, sunEl, Math.max(LEAST, L.sunR), L.slats);
    u.uMoon.value.set(L.moonAz, moonEl, Math.max(LEAST, L.moonR), L.full);
    u.uSky.value.set(Math.max(L.night, nightK), L.violet * dim, L.glow * dim, dark);
    u.uEcl.value.set(total * L.crown, L.reach, Math.max(bead, total * L.glint), L.burst * dim);
    u.uLand.value.set(L.valley, L.relief, L.wire * (1 - 0.6 * nightK), L.mist * dim);
    u.uBank.value = clamp(L.bank, 0, 1) * dim;
    u.uLife.value.set(L.river * dim, L.town * (leaving ? 1 : dim), L.front, L.shadow * dim);
    u.uShow.value.set(L.rays, L.meteors * dim, L.aurora * dim, L.planets * dim);
    u.uShow2.value.set(L.beams * dim, L.stake, L.embers * dim, L.lake);

    // its own way in on a drop is the same eruption, over that entrance
    u.uLift.value = f.moment === 'drop' && mv > 0 ? eruption(mv) : L.lift;

    // Kick rings: ages in beats, so one reaches the camera on a later beat
    for (let i = 0; i < 4; i++) this.ringAge[i] = Math.min(99, this.ringAge[i] + db);
    if (a && a.onKick && (this.lastKick < 0 || t - this.lastKick > 0.2)) {
      this.lastKick = t;
      this.ringAge[this.ringNext] = 0;
      this.ringAmp[this.ringNext] = clamp(intensity * 1.1, 0, 1.2) * (1 + a.dropFlash) * L.rings;
      this.ringNext = (this.ringNext + 1) % 4;
    }
    u.uRingAge.value.set(this.ringAge[0], this.ringAge[1], this.ringAge[2], this.ringAge[3]);
    u.uRingAmp.value.set(this.ringAmp[0], this.ringAmp[1], this.ringAmp[2], this.ringAmp[3]);
    u.uPhr.value = a ? ((((a.beatIndex % 16) + 16) % 16) + a.beatPhase) / 16 : 0;
    // on the engine's own phrases, as the bead: they count from the last drop's downbeat
    const nth = a && Number.isFinite(a.beatIndex) ? Math.floor(a.beatIndex / 16) : 0;
    u.uTurn.value = 2 * Math.PI * (nth * 0.618034 - Math.floor(nth * 0.618034));
    // The music's running beat for the patterns over beats (every period divides 4096, so the wrap is unseen)
    u.uBP.value = a && Number.isFinite(a.beatPos) ? ((a.beatPos % 4096) + 4096) % 4096 : 0;
  }

  resize(_w: number, _h: number): void { /* uRes is shared */ }
}

/** The sun and the moon meet over a monument at the end of an endless valley. */
export function horizon(): Scene {
  return new Horizon();
}
