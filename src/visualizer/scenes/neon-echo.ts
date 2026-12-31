// Neon Echo: one sign in the rain. The logo is a small neon sign in a big wet night, and it tells one story
// (Frame.story, story.ts); lookFor() below is the whole of it, one state per chapter, each of which can hold:
//
//   intro      a dark, wet night. One tube buzzes, flickers and catches, then the next one
//   groove     the sign glides down the road, glowing copies behind it; every kick runs down the trail. Now and then a bank
//              of fog comes over the road and swallows it: a glow in the mist, no letters, until the wind takes it on (fogFor)
//   breakdown  it rains. The sign floats over deep, still water and its old copies drift off like smoke. A long one goes
//              places (awayFor): high over the sign, where the street of the drop lies lit under the water. The sign sinks
//              down to it (sinkFor) and we go on alone, out to where the rain thins and a city stands along the far shore;
//              there it comes up out of the water, and home, where the storm finds it
//   build      a storm closes in: lightning far away, then nearer. The copies are pulled back and stack up
//   drop       lightning strikes the sign, and a street of giant neon signs lights at once, to the horizon
//   peak       we fly down that street; lightning jumps from sign to sign on the beat, the rain is neon. It can last
//              for minutes on a wall in a dark room: after the drop's hit nothing flashes the whole picture (Strike.wide,
//              Look.swing); the beat is on the sign, on the arc and on the sign it lands on. Once in four phrases the
//              sign's own tubes die, one after another, and the street has the night, until lightning strikes it (outFor)
//   outro      the rain stops, the signs go dark from the far end, one sign hums alone over still water
//
// Once there has been a drop the street stays in the picture: a second breakdown floats among its dark giants.
//
// How it is made:
// - The light is lines with shaders of their own. A neon tube is a capsule on the screen (the exact distance
//   to its segment in pixels: a white-hot core in a coloured halo). The sign's copies are laid in depth along its path,
//   each a pure function of the travel since (POSE). The street, the poles and the bollards stand on a belt that goes
//   round every LEN units (wrapZ), so they stream for ever.
// - What the light falls on is real (live/neon-echo/, its CREDITS.md): the far city is thirty photographed towers in a new
//   order (cityAt), behind the windows are photographed rooms with their depth (ROOM), along the kerbs stand high-poly
//   cars whose paint mirrors the street (CAR_FS), along the open road power poles, and the road is photographed tar with
//   an iron cover here and there. Of every picture only the light is kept: the colours are the palette's.
// - The wet ground is a true mirror: update() draws the world once more from under the ground, at half size, and the
//   ground reads it back, smeared by the asphalt, sharp in the puddles, broken by rain rings and waves.
// - The lightning is drawn anew each frame from its seed. It strikes on the music's beat and never faster (strikeFor).
// - Its own moves (Frame.exit, Frame.arrive): it comes in by STRIKING (out of the dark the sign's tubes light, then the
//   light spills out of it to the horizon) and leaves by GATHERING (the dark closes in while the light runs into the
//   sign). Both follow the change alone (move() below), laid over whatever chapter it is in.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { LETTERS, LETTER_CENTERS, letterGeometries, logoGeometry } from '../logo';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { Stock } from '../stock';
import { NeonEchoHint } from './neon-echo-hint';
import { Base, ease, journey, mod, pageRenderer, persp } from './kit';

const TAU = Math.PI * 2;
/** Copies behind the sign (the sign is copy 0). */
const NE = 13;
/** Travel (beats) between two copies, and world units per beat of travel. */
const GAP = 2.56;
const SPEED = 1.5;
const FLOOR_Y = -2.25;
/** z of the tubes on the logo's front face (the body is 0.36 deep). */
const FRONT = 0.19;
const BODY_DEPTH = 0.36;
const ENERGY_LEN = 256;
const ENERGY_HZ = 60;
/** Beat-energy samples the shaders read (newest first, one each 1/60 s). */
const NENERGY = 96;
/** How deep the sign sinks: all of it is under the water at half of that. */
const SUNK = 11;
/** The belt the street and the roadside stand on: it comes round every LEN units and ends NEAR in front of the sign. */
const LEN = 240, NEAR = 32;
/** Poles stand this far apart, bollards this far; both divide LEN. */
const POLE_GAP = 24, BOLLARD_GAP = 3;
const DUST_DEPTH = 48;
/** The box of rain round the camera: width, height, depth. */
const RAIN = [44, 24, 60];
/** The belts' scroll wraps at WORLD, how far the rain has fallen at FALL (each drop's speed is a whole number of tenths).
 *  Only what comes round with them may read them. The ground's own scroll and the rain's own time feed noise, which never
 *  comes round: they are never wrapped, run both ways through 0, and begin at 0 each time the show comes in. */
const WORLD = 960, FALL = 960;
/** The lights' clock wraps after this many beats. */
const CLOCK = 48;
/** What must come out even, or something jumps in one frame as a number wraps: [the wrap, what it is a multiple of]. */
export const WRAPS: Array<[string, number, number]> = [
  ['the street', WORLD, LEN], ['the four laps', WORLD, 4 * LEN], ['the dust', WORLD, DUST_DEPTH], ['the rain\'s depth', WORLD, RAIN[2]], ['the rain\'s fall', FALL, RAIN[1] * 10],
  ['the poles', LEN, POLE_GAP], ['the bollards', LEN, BOLLARD_GAP], ['the copies', 4096, GAP], ['the path', 4096, 64],
  ['the marquees\' chase of three', CLOCK * 2, 3],
];
/** Where on the palette the sign sits, per colour routing (A = 0, B = 1/3, C = 2/3). */
const HEAD_HUES = [0.30, 0.22, 0.40];
/** The sign's tubes: one closed loop per bar of the logo (LETTERS, flat), and the order in which they catch. */
const TUBES = 14;
export const TUBE_ORDER = [8, 12, 2, 0, 10, 5, 1, 13, 6, 9, 4, 3, 11, 7];
const RANK = TUBE_ORDER.reduce(function (r: number[], k, i) { r[k] = i; return r; }, []);

// The path the sign glides along, as a function of travel (beats). Every period divides 4096 (the director wraps
// travel there). The same maths runs on the GPU (roadX, POSE): change them together.
const PX1 = 3.4, PX2 = 0.4, PY = 0.35;
function pathX(s: number): number { return PX1 * Math.sin(TAU * s / 32) + PX2 * Math.sin(TAU * s / 16 + 1.3); }
function pathY(s: number): number { return PY * Math.sin(TAU * s / 64 + 0.7); }
/** Slow sway shared by the drift of the copies and the roll. */
function sway(s: number): number { return Math.sin(TAU * s / 64); }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

// ---------------------------------------------------------------------------
// The story

/** All that the chapters change, as numbers that glide from one to the next. */
export interface Look {
  /** How much rain, how fast it falls, how far the wind bends it. */
  rain: number; fall: number; wind: number;
  /** 0 a wet road, 1 deep water; how rough the water is; how much of the old signs on its bottom still glows. */
  water: number; chop: number; deep: number;
  /** 0 a clear night with stars, 1 low black clouds; mist near the ground. */
  storm: number; mist: number;
  /** The copies: how bright, how far from the sign they are still lit, how much of them is smoke, how far they are
   *  pulled back behind the sign. */
  trail: number; far: number; smoke: number; stack: number;
  /** The street: how far it stands out of the ground, how much of it is lit; how far the roadside (poles, bollards)
   *  stands out of the ground. */
  rise: number; lit: number; poles: number;
  /** The sign: how high over the road, how big; how wide its path winds. */
  lift: number; size: number; amp: number;
  /** The ground's speed under the sign: 1 away from us (it glides towards us), under 0 towards us (we fly). */
  flow: number;
  /** The colour in the rain; the light of everything but the lightning. */
  neon: number; power: number;
  /** How far the world's light swings with the beat: 1 all the way, less where the lit street is the whole picture. */
  swing: number;
  /** How many of the sign's tubes have caught (TUBES + 1: all, steady). */
  tubes: number;
  /** A long breakdown's other places, 1 when we are there: over the drowned street; before the far shore. */
  over: number; shore: number;
  /** How far the sign has sunk into the water: 0 in the air, 1 on the bottom. Where the bank of fog is on its way across. */
  sunk: number; fog: number;
}
const ALL_TUBES = TUBES + 1;
/** World units the farthest copy and the far end of the street are away: lit to there is lit to the end. */
const ALL_FAR = LEN + 20;

/** A long breakdown: it stays where it is for two phrases, and each way to another place takes two. */
const STAY = 32, WAY = 32;
/** A long breakdown's journey: which place its k-th stop is (0 home, 1 the street, 2 the shore), the beat on which it sets
 *  out for it, and which one it is at or on its way to (-1: still at home). */
function journeyOf(s: Readonly<Story>): { place: (k: number) => number; starts: (k: number) => number; k: number } {
  let stops = Infinity, span = 80;   // how many places, and how long each has with the way to it
  if (s.beatsLeft !== null) {
    const home = 16 * Math.floor((s.beatsIn + s.beatsLeft - WAY - 8 + 0.01) / 16), all = home - STAY;   // the way home begins
    stops = all < 48 ? 0 : all < 128 ? 1 : Math.max(2, Math.floor(all / 112));
    span = all / Math.max(1, stops);
  }
  const place = function (k: number): number { return k < 0 || k >= stops ? 0 : stops === Infinity ? (k + 1) % 3 : 1 + k % 2; };
  const starts = function (k: number): number { return STAY + 16 * Math.round(k * span / 16); };
  let k = -1;
  while (k < stops && s.beatsIn >= starts(k + 1)) k++;
  return { place, starts, k };
}
/**
 * Where a long breakdown has got to, by the music's own beats: [over the drowned street, before the far shore], 0 to 1.
 * It sets out on phrase lines only. Where its length is known it is home a phrase before the end (with room for one other
 * place from 120 beats on, for two from 200; one under 120 stays where it is); where nobody knows, it goes round.
 */
export function awayFor(s: Readonly<Story>): [number, number] {
  if (s.chapter !== 'breakdown') return [0, 0];
  const { place, starts, k } = journeyOf(s), from = place(k - 1), to = place(k), q = k < 0 ? 1 : ease((s.beatsIn - starts(k)) / WAY);
  return [(from === 1 ? 1 - q : 0) + (to === 1 ? q : 0), (from === 2 ? 1 - q : 0) + (to === 2 ? q : 0)];
}
/** How far the sign has sunk (Look.sunk): over the drowned street, seven bars before we leave it, it goes down to it, over
 *  three bars; when we are well on our way to the next place, it comes up again, over four. */
export function sinkFor(s: Readonly<Story>): number {
  if (s.chapter !== 'breakdown') return 0;
  const { place, starts, k } = journeyOf(s);
  let deep = 0;
  for (const n of [k - 1, k]) if (place(n) === 1) deep = Math.max(deep, ease((s.beatsIn - Math.max(starts(n) + WAY - 4, starts(n + 1) - 28)) / 12) * (1 - ease((s.beatsIn - starts(n + 1) - 10) / 16)));
  return deep;
}
/** The groove's fog (Look.fog): where the bank is on its way across, 0 none to 1 all over the road (its front has crossed, from
 *  the left), to 2 gone (its end has). It comes on beat 40 and on every 128th from there, crosses in 8 beats, stays for 8 and
 *  takes 6 to go; not where the groove is known to end before. */
export function fogFor(s: Readonly<Story>): number {
  const b = s.beatsIn - 40, x = mod(b, 128);
  if (s.chapter !== 'groove' || b <= 0 || x >= 22 || (s.beatsLeft !== null && s.beatsLeft < 22 - x + 2)) return 0;
  return c01(x / 8) + c01((x - 16) / 6);
}
/** How much of the picture at `x`, 0 its left edge to 1 its right, the bank hides (VEIL_FS: change both together). */
export function fogAt(fog: number, x: number): number {
  const front = ease((c01(fog) * 1.6 - x) / 0.6), end = ease((c01(fog - 1) * 1.6 - x) / 0.6);
  return front * (1 - end);
}
/** The peak, at `at`, the page's place in its bars and phrases (hushFor's): how many of the sign's tubes are on. In every
 *  third phrase of four they go out one after another over a bar, and the sign is dark for two, until the strike on the
 *  next phrase line. */
export function outFor(at: number): number {
  const x = mod(at, 64);
  return x < 36 || x >= 48 ? ALL_TUBES : ALL_TUBES - (ALL_TUBES + 1) * c01((x - 36) / 4);
}

/**
 * What the chapters are, as a pure function of the story: where each stands at p, to be held as long as the music does.
 * `turn` counts pairs of phrases: the groove's weather turns with it, so a long one has something new every 32 beats.
 */
export function lookFor(s: Readonly<Story>, o: Look, turn = 0): Look {
  const p = c01(s.p), again = s.drops > 0;
  // The groove: the state the others are told against
  o.rain = 0.1; o.fall = 1; o.wind = 0.06; o.water = 0; o.chop = 0.1; o.deep = 1; o.storm = 0.35; o.mist = 0.3;
  o.trail = 1; o.far = ALL_FAR; o.smoke = 0; o.stack = 0;
  o.rise = again ? 1 : 0; o.lit = again ? 0.35 : 0; o.poles = again ? 0 : 1;
  o.lift = again ? 0.6 : 0; o.size = 1; o.amp = again ? 0.45 : 1; o.flow = 1; o.neon = 0; o.power = 1; o.swing = 1; o.tubes = ALL_TUBES; o.over = o.shore = o.sunk = 0; o.fog = fogFor(s);
  const now = mod(turn, 4);
  if (s.chapter === 'groove') {
    if (now === 1) { o.rain = 0; o.storm = 0.06; o.mist = 0.15; }                                          // it clears: stars, an aurora
    else if (now === 2) { o.water = 0.9; o.chop = 0.03; o.rain = 0.06; o.mist = 0.5; o.poles = again ? 0 : 0.8; }   // the road runs under water
    else if (now === 3) { o.rain = 0.45; o.storm = 0.6; o.mist = 0.9; o.wind = 0.16; }                      // a shower
  } else if (s.chapter === 'intro') {
    o.rain = 0.16; o.storm = 0.5; o.mist = 0.6; o.trail = 0.7 * ease((p - 0.8) / 0.2);
    o.tubes = 0.35 + p * (TUBES + 0.4);   // the first buzzes from the start; the last has caught at p 0.95
    o.amp = 0.6;
  } else if (s.chapter === 'breakdown') {
    o.rain = 0.32 + 0.3 * p; o.fall = 0.5; o.wind = 0.04; o.water = 1; o.chop = 0.1; o.storm = 0.4 + 0.3 * p; o.mist = 0.8;
    o.smoke = 1; o.lit = again ? 0.14 : 0; o.lift = 0.45; o.amp = 0.5; o.flow = 0.7;
    o.poles = again ? 0 : 0.84 - 0.34 * p; o.trail = 1 - 0.45 * p;   // the water climbs the poles, the smoke thins
    const [over, shore] = awayFor(s);
    o.over = over; o.shore = shore; o.sunk = sinkFor(s);
    // out there the rain thins and the sky opens over still water, until the storm comes up: over the last five phrases, where the end is known
    const open = shore * (s.beatsLeft === null ? 1 : 1 - 0.9 * ease(1 - s.beatsLeft / 80));
    o.rain = lerp(o.rain, 0.08, open); o.storm = lerp(o.storm, 0.08, open); o.mist = lerp(o.mist, 0.3, shore); o.chop = lerp(o.chop, 0.03, Math.max(over, shore));
    o.trail *= 1 - over - 0.5 * shore; o.lift += 1.2 * over + (again ? 0.6 : 3.4) * shore; o.flow = lerp(0.7, 2.2, over);   // the street goes by under us
  } else if (s.chapter === 'build') {
    o.rain = 0.62 + 0.38 * p; o.fall = 0.8 + 0.9 * p; o.wind = 0.1 + 0.5 * p; o.water = 1; o.chop = 0.2 + 0.8 * p; o.poles = again ? 0 : 0.5;
    o.storm = 0.75 + 0.25 * p; o.mist = 0.6; o.smoke = c01(1 - 1.8 * p); o.stack = p; o.lit = again ? 0.14 + 0.3 * p : 0;
    o.lift = 0.45 + 0.5 * p; o.amp = 0.5 * (1 - p); o.flow = 0.7; o.power = 1 - 0.12 * p;
    // where the drop is known, the power fails on the beat before it
    if (s.toDrop !== null && s.toDrop < 1) o.power = 0.06;
  } else if (s.chapter === 'drop' || s.chapter === 'peak') {
    o.rain = 1; o.fall = 1.5; o.wind = 0.12; o.storm = 0.85; o.mist = 0.5; o.trail = 0; o.rise = 1; o.lit = 1; o.poles = 0;
    o.lift = 5; o.size = 2.1; o.amp = 0; o.neon = 1; o.swing = 0.3;
    o.flow = s.chapter === 'drop' ? -0.8 - 5.2 * ease((s.beatsIn - 3) / 11) : -6;
  } else if (s.chapter === 'outro') {
    o.rain = 0.6 * c01(1 - 5 * p); o.neon = again ? c01(1 - 4 * p) : 0; o.fall = 0.8; o.water = ease(p / 0.35); o.chop = 0.04;
    o.deep = 1 - ease((p - 0.35) / 0.3); o.storm = 0.35 * (1 - ease(p / 0.6)) + 0.05; o.mist = 0.55; o.poles = again ? 0 : 1 - ease((p - 0.6) / 0.25);
    const out = ease(p / 0.78), q = c01((p - 0.04) / 0.6);
    if (again) {
      // the street goes dark from its far end, and what is dark sinks
      o.trail = 0; o.far = 215 * Math.pow(1 - q, 2.2) - 50 * q; o.lit = 1; o.rise = 1 - ease((p - 0.5) / 0.22);
      const down = ease((p - 0.08) / 0.7);
      o.lift = lerp(5, 0.35, down); o.size = lerp(2.1, 1, down); o.amp = 0.25 * down; o.flow = lerp(-6, 0.12, ease(p / 0.3)); o.swing = lerp(0.3, 1, down);
    } else {
      o.far = 52 * (1 - out) - 6; o.amp = 1 - 0.7 * out; o.flow = lerp(1, 0.15, ease(p / 0.5)); o.lift = 0.35 * out;
    }
  }
  return o;
}

/** Seconds in which each number of the look goes most of its way to a new chapter's. */
const GLIDE: Look = {
  rain: 1.2, fall: 1.2, wind: 1.2, water: 1.6, chop: 1.2, deep: 1.2, storm: 1.6, mist: 1.6, trail: 1.0, far: 0.35, smoke: 1.4, stack: 0.3,
  rise: 0.7, lit: 0.6, poles: 0.9, lift: 1.0, size: 1.0, amp: 1.6, flow: 0.9, neon: 1.2, power: 0.09, swing: 0.4, tubes: 0, over: 2.4, shore: 2.4, sunk: 1.2, fog: 0,
};
const LOOKS = Object.keys(GLIDE) as Array<keyof Look>;
/** Tubes that catch (or go out) in a second when a chapter does not wait for them. */
const TUBE_RATE = 22;
/** The same in the peak, where the sign is large and bright: it comes back over three or four beats, no flash of its own. */
const PEAK_RATE = 11;

/**
 * The light of tube k (0..13) with `caught` tubes on (Look.tubes) at time t: 0 before its turn, then it buzzes (short
 * tries, more and more of them), and from one place later on it is steady. `kick` makes the next one in line try.
 */
export function tubeLight(k: number, caught: number, t: number, kick: number): number {
  const x = caught - RANK[k];
  if (x >= 1) return 1;
  if (x <= -1) return 0;
  if (x <= 0) return 0.22 * c01(kick) * (hash(k * 7 + Math.floor(t * 24)) > 0.5 ? 1 : 0);
  const on = hash(k * 13 + Math.floor(t * 17)) < 0.12 + 0.85 * x * x ? 1 : 0;
  return on * (0.35 + 0.65 * x) + (1 - on) * 0.06;
}

/**
 * Where a light at `x` on its round (0 to 1, `rate` rounds a beat) goes in a frame of `beats`: with the music's own place
 * `to`. Where that has jumped the light is back with it within a beat and a bit, faster or standing still: never
 * backwards, and never there in one frame.
 */
function follow(x: number, to: number, rate: number, beats: number): number {
  const on = x + rate * beats, off = mod(to - on + 0.3, 1) - 0.3;
  return mod(on + Math.max(-rate * beats, Math.min(0.7 * beats, off)), 1);
}

/** The peak's phrases of 16 beats: how much of the street is lit at `at`, the page's place in its bars and phrases
 *  (AudioFrame.beatIndex + beatPhase). Some of its signs go out one after another over the last two beats; from the
 *  strike on the next phrase line on (strikeFor) they catch again one after another, over RELIGHT beats. */
export function hushFor(at: number): number { return 1 - HUSH * ease((mod(at, 16) - 13.6) / 2.2); }
const HUSH = 0.45, RELIGHT = 1.5;

/** Lightning: how near (0 on the horizon, 1 at the sign), how bright, and where: inside the clouds, a bolt from the sky,
 *  one on the sign, an arc along the street. */
export interface Strike {
  near: number; gain: number; on: 'cloud' | 'sky' | 'sign' | 'street';
  /** How much of its light falls on the world: 1 lights the whole night, near 0 it stays with the bolt and what it is on. */
  wide: number;
  /** Seconds in which it comes up: 0 at once, as a storm's does and the drop's hit. */
  rise: number;
}
/**
 * What the lightning does as beat `beat` (AudioFrame.beatIndex, the music's own count) begins. Once a beat at the most,
 * so a flash is a single hit and never faster than the beat. It comes nearer and more often through the build. On the
 * street it is on every beat, for minutes: there it comes up softly and its light stays where it lands.
 */
export function strikeFor(s: Readonly<Story>, beat: number): Strike | null {
  const every = function (n: number): boolean { return mod(beat, n) === 0; };
  const p = c01(s.p);
  if (s.chapter === 'breakdown') return p > 0.55 && every(16) ? { near: 0, gain: 0.35, on: 'cloud', wide: 1, rise: 0 } : null;   // a glow inside the clouds, no bolt
  if (s.chapter === 'build') {
    const n = p < 0.3 ? 8 : p < 0.6 ? 4 : p < 0.85 ? 2 : 1;
    return every(n) ? { near: p * p, gain: 0.35 + 0.65 * p, on: 'sky', wide: 1, rise: 0 } : null;
  }
  if (s.chapter === 'peak' || (s.chapter === 'drop' && s.beatsIn >= 0.9)) {
    return every(s.chapter === 'peak' ? 16 : 4) ? { near: 1, gain: 1, on: 'sign', wide: 0.05, rise: 0.07 } : { near: 1, gain: 0.55, on: 'street', wide: 0.025, rise: 0.07 };
  }
  return null;
}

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
interface Seg { a: V2; b: V2; ua: number; ub: number; len: number; phase: number; li: number; tube: number }
interface Corner { p: V2; u: number; len: number; phase: number; li: number; tube: number }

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

/** The logo's bars as polygons in world units, in LETTERS' order: a tube runs round each. */
const BARS: V2[][] = LETTERS.reduce(function (all: V2[][], l) {
  return all.concat(l.map(function (poly) { return poly.map(function (q): V2 { return [(q[0] - 600) / 120, (150 - q[1]) / 120]; }); }));
}, []);
/** The bar whose outline this is: the one whose corners lie on it. */
function tubeOf(poly: V2[]): number {
  let best = 0, bd = Infinity;
  BARS.forEach(function (bar, i) {
    const d = bar.reduce(function (m, q) { return m + Math.min.apply(null, poly.map(function (v) { return Math.hypot(v[0] - q[0], v[1] - q[1]); })); }, 0) / bar.length;
    if (d < bd) { bd = d; best = i; }
  });
  return best;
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
      const tube = tubeOf(poly);
      const phase = ((li * 0.618 + pi * 0.37) % 1 + 1) % 1;
      for (let k = 0; k < n; k++) {
        const a = poly[k], b = poly[(k + 1) % n];
        const sl = cum[k + 1] - cum[k];
        let pieces: V2[] = [[0, 1]];
        loops.forEach(function (other, oi) { if (oi !== pi) pieces = outsideOf(pieces, a, b, other); });
        pieces.forEach(function (pc) {
          segs.push({ a: lerp2(a, b, pc[0]), b: lerp2(a, b, pc[1]), ua: (cum[k] + pc[0] * sl) / L, ub: (cum[k] + pc[1] * sl) / L, len: L, phase, li, tube });
        });
        const hidden = loops.some(function (other, oi) { return oi !== pi && inside(a, other); });
        if (!hidden) corners.push({ p: a, u: cum[k] / L, len: L, phase, li, tube });
      }
    });
  });
  return { segs, corners };
}

// ---------------------------------------------------------------------------
// Shaders

// What every shader of the scene shares: the world's state, its belt, its haze.
const WORLD_GLSL = /* glsl */ `
#define FLOOR_Y ${FLOOR_Y.toFixed(2)}
#define SPEED ${SPEED.toFixed(2)}
#define LEN ${LEN.toFixed(1)}
#define NEAR ${NEAR.toFixed(1)}
#define NENERGY ${NENERGY}
#define POLE_GAP ${POLE_GAP.toFixed(1)}
uniform vec2 uPx;          // the size in pixels of the picture being drawn (the ground's mirror is drawn smaller)
uniform vec4 uSeen;        // the sign in the picture (x, y in heights from the middle), the horizon's height, the rain's slant
uniform vec3 uSeenBy;      // half the sign's width and height there, how much what stands behind it keeps of its light
uniform float uMirror;     // 1 while the ground's mirror is drawn
uniform vec3 uEye;         // where the camera is (cameraPosition is under the ground while the mirror is drawn)
uniform vec3 uVanish;
uniform vec2 uAway;        // a long breakdown's other places: over the drowned street, before the far shore
uniform vec3 uHead;        // where the sign is
uniform vec3 uPh;          // the path's phases at the sign: TAU * fract(s / 32, s / 16, s / 64)
uniform vec3 uPath;        // how wide the path winds (x), the belts' scroll in units (y), the ground's (z)
uniform vec4 uWeather;     // rain, storm, water, mist
uniform vec4 uStreet;      // the street: how far it stands, how much is lit, how far down the lights reach; w: the roadside
uniform vec4 uDrive;       // the car that drives: x, z, which way it goes along z (-1 or 1), how much of it is there
uniform vec4 uStrike;      // lightning: where its light is, how bright
uniform vec4 uHit;         // the signs the lightning is on: id and light, and the one before
uniform vec4 uPat;         // how the street's lights run: weights of all together, a wave, left and right, one half and then another
uniform vec4 uRun;         // where the lights have got to: the wave down the street, the right side's share, how far the half uHalf.y has
                           // taken over from uHalf.x, the light that climbs the houses
uniform vec2 uHalf;
uniform float uHue, uHeadScale, uSignLit, uNeon;   // the sign: its place on the palette, its size, how much of it is lit; the colour in the rain
uniform vec3 uClock;       // the beat's place in the page's bars and phrases (mod ${CLOCK}), its bar 0..1, the power of all lights
uniform vec3 uSpill;       // its own moves: the front of the light in reach (x), its soft width (y), the crest's gain (z); (2, 1, 0) at rest
// The sign's light in its own moves: x the tubes' fill, y the white-hot point, z the glass, its pool and what it lights,
// w the sky. (1, 0, 1, 1) while no move of its own plays.
uniform vec4 uLight;
uniform float uEnergy[NENERGY];   // the beat's energy, newest first, one sample per 1/60 s
// A square, never pow(x, 2.0): GLSL leaves pow() undefined for a negative base (NaN on some drivers, and bloom spreads a NaN).
float sq(float x) { return x * x; }
// atan(y, x) is undefined at (0, 0): the vanishing point and the zenith
float atan2s(float y, float x) { return abs(x) + abs(y) < 1e-6 ? 0.0 : atan(y, x); }
float energyAt(float i) {
  i = clamp(i, 0.0, float(NENERGY - 2));
  float f = floor(i);
  int k = int(f);
  return mix(uEnergy[k], uEnergy[k + 1], i - f);
}
// (lit, crest) at distance d from the sign: 1 and 0 wherever the front has passed when a move is over, and at rest
vec2 spill2(float d) {
  float r = d / (d + ${REACH.toFixed(1)});
  float k = (uSpill.x - 0.5 * uSpill.y - r) / uSpill.y;
  float lit = clamp((uSpill.x - r) / uSpill.y + 0.5, 0.0, 1.0);
  return vec2(lit, lit * uSpill.z * exp(-k * k));
}
float spillAt(float d) { vec2 s = spill2(d); return s.x + s.y; }
// Where the road's middle is at z, and where a thing of the belt stands now
float roadX(float z) {
  float sr = z / SPEED;
  return uPath.x * (${PX1.toFixed(2)} * sin(uPh.x + TAU * sr / 32.0) + ${PX2.toFixed(2)} * sin(uPh.y + TAU * sr / 16.0 + 1.3));
}
float wrapZ(float anchor) { return NEAR - mod(NEAR - (anchor - uPath.y), LEN); }
// which time round this is for it, 0 to 3: the street comes back with other colours, other dead signs, other windows
float lapOf(float anchor) { return mod(floor((NEAR - (anchor - uPath.y)) / LEN), 4.0); }
// The palette for glass and gas: a dark colour of it still glows
vec3 neon(float h) {
  vec3 c = pal(h);
  float m = max(max(c.r, c.g), max(c.b, 1e-3));
  return c * (max(m, 0.72) / m);
}
// The reddest colour the palette has: for tail lights
vec3 reddest() {
  vec3 r = vec3(dot(uColA, vec3(1.0, -0.5, -0.5)), dot(uColB, vec3(1.0, -0.5, -0.5)), dot(uColC, vec3(1.0, -0.5, -0.5)));
  vec3 c = r.x >= r.y && r.x >= r.z ? uColA : r.y >= r.z ? uColB : uColC;
  return c * (0.9 / max(max(c.r, max(c.g, c.b)), 0.05));
}
// How much of the lightning is on the sign \`id\`
float struck(float id) { return (abs(uHit.x - id) < 0.5 ? uHit.y : 0.0) + (abs(uHit.z - id) < 0.5 ? uHit.w : 0.0); }
// The light of the street's sign \`id\` (on side -1 or 1) at z: 0 dark, 1 on, more on the beat
float signOn(float id, float side, float z, float lap) {
  if (id > 999.5 && mod(lap, 2.0) > 0.5) return 0.0;                  // where the street has a crossroads this time
  float down = uHead.z - z, d = max(down, 0.0);
  float reach = (1.0 - smoothstep(uStreet.z - 9.0, uStreet.z + 9.0, down)) * smoothstep(0.5, 1.0, uStreet.x);
  float ends = (1.0 - smoothstep(LEN - NEAR - 34.0, LEN - NEAR - 4.0, -z));
  float seed = fract(id * 0.61803 + 0.21);
  float up = smoothstep(seed - 0.05, seed + 0.05, uStreet.y * 1.1);   // part of the street lit: some signs on, the rest dead
  float beat = energyAt(d * 0.42);                                    // the kick runs down the street
  float all = 0.6 + 0.9 * beat;
  // a wave down the street; its two sides in turn; one half of its signs and then another. As some come up the others go
  // down: the light walks about the street, and the whole of it stays about as bright
  float run = fract(uRun.x - d / 72.0);
  float wave = 0.44 + 0.8 * exp(-5.0 * run) * smoothstep(0.0, 0.06, run);
  float sides = 0.42 + 0.4 * (side > 0.0 ? uRun.y : 1.0 - uRun.y);
  float some = 0.42 + 0.4 * mix(step(0.5, fract(seed * 7.0 + uHalf.x * 0.381)), step(0.5, fract(seed * 7.0 + uHalf.y * 0.381)), uRun.z);
  float lit = dot(uPat, vec4(all, wave, sides, some));
  lit *= step(0.14, hash11(id * 0.37 + lap * 7.1));                   // some are dead this time
  // one in nine has a bad tube
  lit *= seed * 9.0 < 1.0 ? 0.55 + 0.45 * step(0.35, hash11(floor(uTime * 11.0) + id)) : 1.0;
  return (0.78 * lit * up * reach + 1.1 * struck(id)) * ends * spillAt(d) * uClock.z * smoothstep(1.5, 7.0, uEye.z - z);
}
// Horizon haze and the glow the road runs into, behind the sign
vec3 hazeCol(vec3 dir) {
  float h = dir.y, storm = uWeather.y;
  vec3 hz = mix(uColC, uColB, 0.45);
  vec3 c = uColC * 0.004 + hz * 0.022 * (1.0 + uWeather.w) * exp(-max(h, 0.0) * mix(6.0, 9.0, uWeather.w));
  c += mix(uColB, uColA, 0.25) * 0.05 * exp(-abs(h) * 45.0) * (1.0 - 0.6 * storm);
  float vd = max(1.0 - dot(dir, uVanish), 0.0);
  vec3 g = mix(uColB, uColA, 0.35);
  c += g * (0.10 * exp(-vd * 500.0) + 0.03 * exp(-vd * 30.0)) * (0.85 + 0.3 * uBass) * (1.0 - 0.7 * storm);
  // the lit street's own glow where it meets the sky
  c += mix(uColB, uColA, 0.2) * uStreet.x * uStreet.y * uClock.z * smoothstep(40.0, 200.0, uStreet.z) * (0.10 * exp(-vd * 420.0) + 0.035 * exp(-vd * 14.0));
  c *= uLight.w * mix(0.35, 1.0, uClock.z);
  vec3 L = uStrike.xyz - uEye;
  float la = max(1.0 - dot(dir, L / max(length(L), 1e-3)), 0.0);
  return c + mix(uColB, vec3(1.0), 0.45) * uStrike.w * (0.30 * exp(-la * 26.0) + 0.05 * exp(-la * 4.0)) * exp(-max(h, 0.0) * 1.5) * uLight.w;
}
`;

const NOISE = /* glsl */ `
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.62, 1.21, -1.21, 1.62) * p + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
`;

// A segment as a quad on the screen, wide enough for its halo: the fragment shader has the exact distance to it.
const CAPS_VS = /* glsl */ `
varying vec2 vA, vB;
varying float vHw;
// corner: x 0 at a and 1 at b, y -1 or 1. width in world units; thin: the share of a line too thin for a pixel. False when
// nothing of it can be seen (it is then drawn nowhere).
bool caps(vec2 corner, vec4 ca, vec4 cb, float width, float halo, out float thin) {
  const float N = 0.25;
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vA = vec2(0.0); vB = vec2(1.0); vHw = 1.0; thin = 0.0;
  if (ca.w < N && cb.w < N) return false;
  if (ca.w < N) ca = mix(ca, cb, (N - ca.w) / (cb.w - ca.w));
  else if (cb.w < N) cb = mix(cb, ca, (N - cb.w) / (ca.w - cb.w));
  vec2 sa = (ca.xy / ca.w * 0.5 + 0.5) * uPx, sb = (cb.xy / cb.w * 0.5 + 0.5) * uPx;
  float hw = 0.5 * width * projectionMatrix[1][1] * uPx.y * 0.5 / max(min(ca.w, cb.w), 2.2);   // one that passes the camera is no disc of light
  vHw = max(hw, 0.75 * max(uPx.y / 1080.0, 0.6));
  thin = hw / vHw;
  float R = vHw * halo + 1.5;
  vec2 d = sb - sa;
  float len = length(d);
  d = len > 1e-3 ? d / len : vec2(1.0, 0.0);
  bool atA = corner.x < 0.5;
  vec4 c = atA ? ca : cb;
  vec2 sp = (atA ? sa : sb) + vec2(-d.y, d.x) * corner.y * R + d * (corner.x * 2.0 - 1.0) * R;
  gl_Position = vec4((sp / uPx * 2.0 - 1.0) * c.w, c.z, c.w);
  vA = sa; vB = sb;
  return true;
}
`;
const CAPS_FS = /* glsl */ `
varying vec2 vA, vB;
varying float vHw;
// (how far along the segment, the distance to it in pixels)
vec2 capsAt() {
  vec2 p = gl_FragCoord.xy, ab = vB - vA;
  float t = clamp(dot(p - vA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  return vec2(t, length(p - (vA + ab * t)));
}
`;

const BG_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }
`;

/** The light of the far city's windows. */
const CITY = 0.38;
const BG_FS = /* glsl */ `
uniform vec3 uCamR, uCamU, uCamF;
uniform vec2 uTan;
varying vec2 vUv;
uniform sampler2D uCity;
#define CITY ${CITY.toFixed(2)}
const vec2 TOPS[7] = vec2[7](vec2(-0.2038, 0.0698), vec2(-0.3871, 0.0587), vec2(0.2371, 0.0568), vec2(0.1685, 0.0514), vec2(0.2989, 0.0474), vec2(0.1293, 0.0449), vec2(-0.2812, 0.0353));   // its highest roofs
// The far city, a photographed one (live/neon-echo/city.webp): (its warm lights, its cool ones, 1 where a tower stands before
// the sky). Three belts of it: the one before us, seen at its full size from the far shore, and one on either side of that.
vec3 cityAt(float az, float h, float zoom) {
  const float FULL = 8360.0;                                          // the first belt's points to a radian
  float x = az * FULL / 8192.0 + 0.5, side = floor(x);
  float lod = log2(max(2.0 * uTan.y / uPx.y / zoom * FULL, 1.0));
  vec2 at = vec2(x * 8192.0, 640.0 - h * FULL);
  if (side != 0.0) { at = vec2((mod(side, 2.0) + fract(x)) * 4096.0, 992.0 - h * FULL * 0.5); lod = max(lod - 1.0, 0.0); }
  if (at.y < (side != 0.0 ? 676.0 : 2.0)) return vec3(0.0);
  vec3 c = textureLod(uCity, at / vec2(8192.0, 992.0), lod).rgb;
  return vec3(c.rg * c.rg, c.b);
}
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 dir = normalize(uCamF + ndc.x * uTan.x * uCamR + ndc.y * uTan.y * uCamU);
  if (uMirror > 0.5) dir.y = -dir.y;
  float h = dir.y, storm = uWeather.y;
  vec3 col = hazeCol(dir);
  float sky = uLight.w * mix(0.35, 1.0, uClock.z);
  // Shafts fanning out of the glow on the horizon
  vec3 ax = normalize(cross(uVanish, vec3(0.0, 1.0, 0.0)));
  vec3 ay = cross(ax, uVanish);
  float vd = max(1.0 - dot(dir, uVanish), 0.0);
  float ang = atan2s(dot(dir, ay), dot(dir, ax));
  float rays = 0.65 * vnoise(vec2(ang * 3.0 + 20.0, uTime * 0.05)) + 0.35 * vnoise(vec2(ang * 6.0 + 50.0, uTime * 0.07));
  rays = smoothstep(0.25, 1.0, rays) * exp(-vd * 3.0) * smoothstep(-0.02, 0.08, h) * (1.0 - storm);
  col += mix(uColB, uColA, 0.3) * rays * 0.014 * (0.8 + 0.4 * uBass) * sky;
  if (h > 0.0) {
    // The clouds: a high thin deck on a clear night, a low heavy one in a storm, lit from the horizon, from the street
    // under them and from inside by the lightning
    vec2 cp = dir.xz / (h + mix(0.05, 0.16, storm));
    vec2 drift = vec2(uTime * 0.012, -uTime * mix(0.03, 0.10, storm));
    float c1 = fbm(cp * 0.62 + drift);
    float c2 = fbm(cp * 1.7 + drift * 1.8 + c1 * 1.3);
    float body = smoothstep(mix(0.42, 0.22, storm), mix(0.85, 0.75, storm), c1 * 0.72 + c2 * 0.36);
    float rim = smoothstep(0.35, 0.75, c2) * body;
    col += mix(uColC, uColB, rim) * body * 0.035 * exp(-h * mix(5.0, 2.2, storm)) * sky;
    vec3 glow = mix(uColB, uColC, 0.5 + 0.5 * sin(cp.x * 0.7 + 1.0));
    col += glow * uStreet.x * uStreet.y * uClock.z * (0.02 + 0.09 * rim) * exp(-abs(cp.x) * 0.10) * exp(-h * 1.6) * uLight.w * (0.8 + 0.4 * energyAt(8.0));
    vec3 L = uStrike.xyz - uEye;
    float la = max(1.0 - dot(dir, L / max(length(L), 1e-3)), 0.0);
    col += mix(uColB, vec3(1.0), 0.55) * uStrike.w * (0.10 + 0.9 * rim) * (0.55 * exp(-la * 7.0) + 0.10 * exp(-la * 1.6)) * uLight.w;
    // An aurora curtain high over the horizon on a clear night, folding slowly
    float az = atan2s(dir.x, -dir.z);
    float clear = (1.0 - smoothstep(0.1, 0.6, storm)) * sky;
    if (clear > 0.0) {
      float fold = vnoise(vec2(az * 2.2 + uTime * 0.015 + 30.0, uTime * 0.03));
      float curtain = exp(-sq((h - 0.3 - 0.12 * fold) * 6.0)) * smoothstep(0.2, 0.95, 0.7 * vnoise(vec2(az * 4.0 + fold * 1.5 + 20.0, uTime * 0.05)) + 0.3 * vnoise(vec2(az * 11.0 + 50.0, uTime * 0.08)));
      col += mix(uColC, uColB, fold) * curtain * 0.05 * (0.85 + 0.3 * uMid) * clear;
    }
    // Stars, twinkling with the highs, behind the clouds
    vec2 sg = dir.xz / (h + 0.3) * 130.0;
    float st = hash21(floor(sg));
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + st * 3.0) + st * 40.0) + uHigh * 0.5;
    float mag = smoothstep(0.978, 1.0, st);
    col += mix(uColA, vec3(1.0), 0.4) * step(0.978, st) * (1.0 - smoothstep(0.0, 0.10 + 0.13 * mag, length(fract(sg) - 0.5))) * tw * (0.25 + 1.1 * mag * mag)
      * smoothstep(0.03, 0.25, h) * (1.0 - body) * (1.0 - smoothstep(0.15, 0.7, storm)) * sky;
    // the storm on its way: its light comes up behind the city on the far shore
    col += mix(uColB, uColA, 0.35) * uAway.y * storm * (0.35 + 1.3 * rim) * exp(-h * 4.0) * 0.55 * sky;
    // The far city, gone behind the street once that stands
    float town = 1.0 - uStreet.x, zoom = 1.0 + 2.6 * uAway.y;
    az /= zoom; h /= zoom;   // it comes near: all of it grows out of the middle of the horizon
    vec2 aside = abs((gl_FragCoord.xy - 0.5 * uPx) / uPx.y - uSeen.xy) - uSeenBy.xy;
    float keep = uMirror > 0.5 ? 1.0 : mix(1.0, mix(0.15, 1.0, smoothstep(0.0, 0.08, length(max(aside, 0.0)))), uAway.y);   // the sign stands before it
    keep *= mix(1.0, spill2(300.0).x, uAway.y);   // in the scene's own moves it lights last and goes dark first
    if (h < 0.11 && town > 0.0) {
      vec3 city = cityAt(az, h, zoom);
      vec3 dark = hazeCol(vec3(dir.x, 0.02, dir.z)) * 0.45;
      col = mix(col, dark * 0.6, city.b * 0.8 * town);
      // now and then a night train crosses in front of it, all its windows lit
      float run = fract(uTime / 47.0), way = step(0.5, fract(floor(uTime / 47.0) * 0.5)) * 2.0 - 1.0;
      float back = mix(-1.5, 2.1, run) - way * az;   // how far this place is behind its head
      float train = step(0.0, back) * step(back, 0.46) * step(0.0050, h) * step(h, 0.0125 - 0.0030 * uAway.y);
      float car = fract(back / 0.0575);
      float panes = step(0.06, car) * step(car, 0.94) * step(0.28, fract(back * mix(210.0, 420.0, step(0.02, uAway.y)))) * step(0.0070, h) * step(h, 0.0108 - 0.0022 * uAway.y);
      col = mix(col, dark * 0.4, train * town);
      col += mix(neon(0.08), vec3(1.0, 0.85, 0.6), 0.35) * train * panes * mix(0.75, 0.16, uAway.y) * town * sky * uSignLit * keep;
      float beacon = 0.0;                                             // on the highest roofs, once a bar
      for (int i = 0; i < 7; i++) { vec2 e = (vec2(az, h) - TOPS[i]) * mix(700.0, 2300.0, uAway.y); beacon += exp(-dot(e, e)); }
      col += (mix(neon(0.10), vec3(1.0), 0.25) * city.r + mix(neon(0.36), vec3(1.0), 0.15) * city.g) * CITY * mix(0.6, 1.0, uAway.y) * town * sky * keep;
      col += neon(0.02) * beacon * exp(-3.0 * uClock.y) * town * sky * keep;
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// Where the sign is along its journey, and how its trail looks, on the GPU. x is the copy's index
// (0 = the sign; fractions lie between copies, for the rails), mapped to age: the travel since that
// point was laid. Every value is a pure function of age, so nothing jumps when a new copy is laid,
// and the pose is the same maths as pathX/pathY and the body in update().
const POSE = /* glsl */ `
#define NE ${NE}
#define GAP ${GAP.toFixed(2)}
uniform float uAge1;       // travel since the newest copy was laid
uniform float uYawX, uPitchX, uFront;
uniform float uTau, uHue0, uHueDir, uHeadGain;
uniform vec3 uHeadOff;     // where the sign stands off its path
uniform vec4 uTrail;       // the copies: how bright, how far they are lit, how much is smoke, how far they are pulled back
uniform float uLean;       // to which side the trail leans, -1 to 1
uniform float uBurst;      // the drop: the stack flies out to the horizon, 0 to 1
float ageOf(float x) { return x < 1.0 ? uAge1 * x : uAge1 + (x - 1.0) * GAP; }
// how far copy x is pulled back behind the sign: the nearest first
float stackOf(float x) { return smoothstep(0.0, 1.0, uTrail.w * 1.7 - 0.7 * x / float(NE)); }
// brightness, hue, width, pulse of the trail at a given age (the sign is x = 0)
vec4 fxAt(float x) {
  if (x < 0.001) return vec4(uHeadGain, uHue0, 1.0, 0.0);
  float age = ageOf(x), ks = stackOf(x);
  float r = clamp((age - 1.6) / 4.4, 0.0, 1.0);
  float rise = r * r * (3.0 - 2.0 * r);   // dark right behind the sign, brightest a few copies back
  float fadeOut = clamp((float(NE - 1) * GAP - age) / (GAP * 4.0), 0.0, 1.0);
  // each kick runs back down the trail: a copy shows the beat of 0.13 s per gap ago; in its own moves the light
  // spills down the trail or runs back up it (spillAt: 1 at rest)
  float reach = 1.0 - smoothstep(uTrail.y - 3.0, uTrail.y + 3.0, age * SPEED);
  float trail = exp(-age / uTau) * rise * fadeOut * 0.85 * reach;
  float stack = 0.75 * exp(-x * 0.10);
  float g = mix(trail, stack, ks) * spillAt(age * SPEED * (1.0 - ks)) * uTrail.x * uClock.z;
  g = mix(g, 1.1 * (1.0 - uBurst) * step(0.001, uBurst) * exp(-x * 0.05), step(0.001, uBurst));
  return vec4(g, uHue0 + uHueDir * (mix(age, x * 1.6, ks)) * 0.016, 1.0 + age * 0.05,
              2.4 * energyAt(mix(age / GAP * 7.6, x * 1.5, ks)));
}
vec3 place(vec2 lp, float x) {
  float ks = x < 0.001 ? 0.0 : max(stackOf(x), step(0.001, uBurst));
  float full = ageOf(x), age = mix(full, 0.16 * x, ks);
  float sr = -age;
  float a = uPh.x + TAU * sr / 32.0, b = uPh.y + TAU * sr / 16.0 + 1.3, c = uPh.z + TAU * sr / 64.0;
  vec2 xy = vec2(${PX1.toFixed(2)} * sin(a) + ${PX2.toFixed(2)} * sin(b), ${PY.toFixed(2)} * sin(c + 0.7)) * uPath.x;
  vec2 dv = vec2(${PX1.toFixed(2)} * TAU / 32.0 * cos(a) + ${PX2.toFixed(2)} * TAU / 16.0 * cos(b), ${PY.toFixed(2)} * TAU / 64.0 * cos(c + 0.7)) * uPath.x;
  float sw = sin(c);
  xy += vec2(age * (0.05 * sw + 0.36 * uLean), age * 0.045);
  float yaw = atan(dv.x, SPEED) * 0.6 + uYawX;
  float pitch = -atan(dv.y, SPEED) * 0.8 + uPitchX;
  float roll = -atan(dv.x, SPEED) * 0.35 + 0.06 * sw;
  float sc = mix(uHeadScale, mix(1.0, uHeadScale, ks), clamp(full / GAP, 0.0, 1.0)) + age * 0.01 + 0.055 * x * ks;
  sc *= 1.0 + 1.6 * uBurst * step(0.5, x);
  float k = uTrail.z * (1.0 - ks) * smoothstep(0.6, 9.0, full);   // how much of it is smoke
  sc *= 1.0 + 0.085 * k * full;
  vec3 v = vec3(lp, uFront) * sc;
  float cs = cos(roll), sn = sin(roll);
  v.xy = vec2(cs * v.x - sn * v.y, sn * v.x + cs * v.y);
  cs = cos(pitch); sn = sin(pitch);
  v.yz = vec2(cs * v.y - sn * v.z, sn * v.y + cs * v.z);
  cs = cos(yaw); sn = sin(yaw);
  v.xz = vec2(cs * v.x + sn * v.z, -sn * v.x + cs * v.z);
  vec3 w = vec3(xy, sr * SPEED - uBurst * x * 11.0) + uHeadOff + v;
  // Smoke: the older a copy, the more the air takes it. It rises, leans over and curls
  if (k > 0.0) {
    vec3 q = w * 0.30 + vec3(0.07 * uTime, -0.16 * uTime, x * 1.7);
    vec3 curl = vec3(sin(q.y * 1.7 + q.z) + 0.35 * sin(q.y * 3.1 - 1.3 * q.x + 2.0), 0.6 * sin(q.x * 1.9 - 0.7 * q.z) + 0.25 * sin(q.x * 3.2 + q.y * 2.0),
                     sin(q.x * 1.3 + q.y));
    w += k * (0.30 + 0.085 * full) * curl;
    w += k * full * vec3(0.26 * sin(uTime * 0.05 + 0.4) + 0.05 * sin(x), 0.24, 0.0);
  }
  return w;
}
`;

// The sign's tubes and those of its copies. The copies soften with age, like light dispersing.
const WIRE_VS = /* glsl */ `
uniform float uWidth, uHalo, uSpark, uRail;
uniform float uTubeOn[${TUBES}];
attribute vec2 corner;
attribute vec4 aSeg;     // a.xy, b.xy (logo plane)
attribute vec4 aU;       // u at a, u at b (0..1 round the loop), loop length, phase
attribute vec3 aX;       // copy index at a and at b, the tube (its place in LETTERS)
varying vec2 vU, vGain, vPulse, vWh, vHue, vSpark;
varying float vLen, vPhase, vSoft, vHead;
varying vec2 vOver;      // how high over the ground
void main() {
  vec3 wa = place(aSeg.xy, aX.x), wb = place(aSeg.zw, aX.y);
  vOver = vec2(wa.y, wb.y) - FLOOR_Y;
  vec4 fa = fxAt(aX.x), fb = fxAt(aX.y);
  float on = uTubeOn[int(aX.z)], thin;
  float ageA = ageOf(aX.x), ageB = ageOf(aX.y);
  float soft = clamp(0.5 * (ageA + ageB) / (float(NE - 1) * GAP), 0.0, 1.0) * (1.0 - uRail) * (1.0 - stackOf(max(aX.x, 0.001)));
  float smoke = uTrail.z * step(0.5, aX.y) * (1.0 - uRail);
  soft = clamp(soft + smoke * (0.35 + soft), 0.0, 1.0);
  vec4 ca = projectionMatrix * viewMatrix * vec4(wa, 1.0), cb = projectionMatrix * viewMatrix * vec4(wb, 1.0);
  float size = mix(1.0, uHeadScale * (0.7 + 0.3 * uHeadScale), step(aX.y, 0.5));
  bool seen = caps(corner, ca, cb, uWidth * 0.5 * (fa.z + fb.z) * (1.0 + 1.5 * smoke) * size, uHalo * (1.0 + 2.0 * soft), thin);
  vSoft = soft;
  // Depth haze: the far copies sink into the dark
  float fogA = exp(-max(-wa.z - 4.0, 0.0) * 0.022), fogB = exp(-max(-wb.z - 4.0, 0.0) * 0.022);
  // Rails grow out of the logo rather than start at it; smoke has none, nor has a stack
  float railA = mix(1.0, smoothstep(0.0, 2.4, ageA) * (1.0 - stackOf(aX.x)), uRail), railB = mix(1.0, smoothstep(0.0, 2.4, ageB) * (1.0 - stackOf(aX.y)), uRail);
  // A rail seen end-on (looking down the trail) has all its segments on the same pixels: each one
  // gives light in proportion to its length on screen, so the pile-up is one point, not a blob.
  float len = length(vB - vA);
  float endOn = mix(1.0, clamp(len / (vHw * uHalo), 0.0, 1.0) * (1.0 - uTrail.z) * step(uBurst, 0.0), uRail);   // nor has the burst of a drop
  float gone = 1.0 - smoke * (0.45 + 0.55 * smoothstep(1.5, 6.5, ageB));   // a line that has turned to smoke is no line any more
  vGain = vec2(fa.x * fogA * railA, fb.x * fogB * railB) * thin * endOn * on * gone;
  if (!seen || vGain.x + vGain.y < 0.002) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  vHue = vec2(fa.y, fb.y);
  vPulse = vec2(fa.w, fb.w);
  // white-hot cores: the sign's most of all when it leads its street (it is then the one white thing there), its copies' too
  float wh = 1.0 + 1.5 * clamp((uHeadScale - 1.0) / 1.1, 0.0, 1.0) + 1.1 * max(uAway.x, uAway.y);   // and where it is far off
  vWh = vec2(aX.x < 0.5 ? wh : 0.8, aX.y < 0.5 ? wh : 0.8);
  vU = aU.xy; vLen = aU.z; vPhase = aU.w;
  vHead = aX.x < 0.001 && aX.y < 0.001 && uRail < 0.5 ? 1.0 : 0.0;   // the sign's own tubes (they strike)
  // the spark spirals back down the trail by age; no fract() here (the fragment shader takes it after mixing)
  vSpark = vec2(uSpark - ageA * (0.07 / GAP) + aU.w, uSpark - ageB * (0.07 / GAP) + aU.w);
}
`;

const WIRE_FS = /* glsl */ `
uniform float uHalo, uCore, uHaloGain, uWhite, uSparkGain;
varying vec2 vU, vGain, vPulse, vWh, vHue, vSpark;
varying float vLen, vPhase, vSoft, vHead;
varying vec2 vOver;
void main() {
  vec2 at = capsAt();
  float t = at.x, d = at.y;
  if (mix(vOver.x, vOver.y, t) < 0.0) discard;   // what has sunk is seen through the water (FLOOR_FS), and is not in the ground's mirror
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
  vec3 hot = pal(mix(vHue.x, vHue.y, t) + 0.2 * w);
  // A spark laps the loop once a bar, with a comet tail
  float sp = mix(vSpark.x, vSpark.y, t);
  float dd = fract(sp - u);
  float spark = (0.5 * exp(-dd * vLen * 2.5) + exp(-max(1.0 - dd, 0.0) * vLen * 30.0)) * uSparkGain * sharp;
  float k = g * (1.0 + mix(vPulse.x, vPulse.y, t));
  vec3 c = (mix(hot, vec3(1.0), uWhite * mix(vWh.x, vWh.y, t)) * core * uCore + hot * h * uHaloGain) * k;
  c += mix(uColA, vec3(1.0), 0.5) * spark * (core * 0.9 + h * 0.12) * g;
  if (vHead > 0.5) {
    // Its own entrance: the sign's tubes strike one after another (by the loop's phase), the light running round
    // each from its start with a white-hot point where it has got to. Dark everywhere at uLight.x 0; at rest fr is
    // at least 0.107 (fill exactly 1) and the point's gain is 0.
    float fr = uLight.x * ${FILL_SPAN.toFixed(2)} - ${FILL_STAGGER.toFixed(2)} * vPhase - u;   // fillAt() and strikeAt()
    c = c * clamp(fr * ${FILL_EDGE.toFixed(1)}, 0.0, 1.0) + mix(hot, vec3(1.0), 0.7) * exp(-fr * fr * ${STRIKE_W.toFixed(1)}) * uLight.y * (core * 2.2 + h * 0.5) * g;
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

// Smoke: the light of an old copy, taken by the air. A sheet per copy, its logo blown out of shape.
const SMOKE_VS = /* glsl */ `
attribute vec2 corner;
attribute float aCopy;
varying vec2 vP;
varying vec3 vCol;
varying float vAge, vOver;
void main() {
  vP = corner * vec2(1.45, 0.85);
  float age = ageOf(aCopy);
  vec4 fx = fxAt(aCopy);
  vec3 w = place(vP * 5.0, aCopy);
  vAge = age; vOver = w.y - FLOOR_Y;
  float fog = exp(-max(-w.z - 6.0, 0.0) * 0.018);
  vec3 gas = neon(fx.y + 0.05 + age * 0.006);
  vCol = gas * (0.50 / max(dot(gas, vec3(0.3, 0.55, 0.15)), 0.42)) * uTrail.x * uTrail.z * (1.0 - stackOf(aCopy)) * fog * smoothstep(1.0, 6.0, age) * exp(-age / 17.0) * clamp((float(NE - 1) * GAP - age) / 6.0, 0.0, 1.0)
    * spillAt(age * SPEED) * uClock.z * (0.8 + fx.w);
  gl_Position = dot(vCol, vec3(1.0)) < 1e-3 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const SMOKE_FS = /* glsl */ `
varying vec2 vP;
varying vec3 vCol;
varying float vAge, vOver;
void main() {
  if (vOver < 0.0) discard;
  float a = clamp(vAge * 0.045, 0.0, 1.0);
  vec2 q = vP * 2.3 + vec2(vAge * 0.7, -uTime * 0.10);
  vec2 warp = vec2(fbm(q), fbm(q + 7.3)) - 0.47;
  vec2 p = vP + warp * (0.10 + 0.55 * a) + vec2(0.0, -0.10 * a);
  vec2 l = logo(p);
  float wisps = 0.12 + 1.35 * smoothstep(0.32, 0.78, fbm(q * 2.1 + warp * 3.0));
  // the sign stands before it: there the smoke is thin
  vec2 s = abs((gl_FragCoord.xy - 0.5 * uPx) / uPx.y - uSeen.xy) - uSeenBy.xy;
  float back = uMirror > 0.5 ? 0.7 : mix(0.16, 1.0, smoothstep(0.0, 0.16, length(max(s, 0.0))));
  float edge = (1.0 - smoothstep(0.75, 1.0, abs(vP.x) / 1.45)) * (1.0 - smoothstep(0.5, 1.0, abs(vP.y) / 0.85));
  gl_FragColor = vec4(vCol * (0.12 * l.x * (1.0 - a) + 0.20 * l.y) * wisps * edge * back, 1.0);
}
`;

// The sign's body: black polished glass. Its front is frosted and lit from the tubes along its edges (the logo's own
// distance field), a glint sweeps across it on the bar, its sides catch the neon and the horizon, and rain beads on it.
const BODY_VS = /* glsl */ `
uniform float uTubeOn[${TUBES}];
attribute float aTube;
varying vec3 vL, vNl, vW, vN;
varying float vOn;
void main() {
  vL = position; vNl = normal; vOn = uTubeOn[int(aTube)];
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vec3 n = mat3(modelMatrix) * normal;
  vN = n / max(length(n), 1e-6);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const BODY_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform float uGlint, uFront, uPulse;
varying vec3 vL, vNl, vW, vN;
varying float vOn;
float sdf(vec2 p) { return (texture2D(uSdf, vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5)).r - 0.5) * 0.25; }
void main() {
  if (vW.y < FLOOR_Y) discard;
  vec3 N = vN / max(length(vN), 1e-6);
  vec3 V = (cameraPosition - vW) / max(length(cameraPosition - vW), 1e-6);
  float fres = pow(max(1.0 - abs(dot(N, V)), 0.0), 4.0);   // |dot| can round past 1
  vec2 p = vL.xy / 5.0;
  vec3 cw = pal(uHue + 0.06 * sin(p.x * 4.0 - uTime * 0.3));
  float lit = uLight.z * vOn * uPulse;
  vec3 flash = mix(uColB, vec3(1.0), 0.6) * uStrike.w;
  vec3 col;
  if (vNl.z > 0.5) {
    float d = sdf(p);
    float inner = exp(min(d, 0.0) * 75.0);
    // Frosted glass: lit from the tubes at its edges, a little light caught in its depth
    float deep = exp(min(d, 0.0) * 22.0);
    col = cw * (inner * 0.6 + deep * 0.08 + 0.035 + 0.04 * uBeat);
    // Glint: a bright band sweeping the glass
    float gx = p.x + p.y * 1.6;
    float band = exp(-sq((gx - uGlint) * 7.0)) + 0.35 * exp(-sq((gx - uGlint + 0.12) * 18.0));
    col += mix(uColA, vec3(1.0), 0.6) * band * 0.55;
    // Fine horizontal lines in the glass, for the viewer up close; all of it the tubes' light
    col *= (0.88 + 0.12 * sin(vL.y * 160.0)) * lit;
    // Rain on the glass: beads that catch the tubes, some of them running
    vec2 bc = vL.xy * vec2(17.0, 13.0) + 0.6 * sin(vL.yx * 5.0);
    float run = hash11(floor(bc.x) + 3.0);
    bc.y += step(0.75, run) * uTime * (0.6 + run);
    float bh = hash21(floor(bc));
    vec2 bf = fract(bc) - 0.5 - 0.25 * (vec2(bh, fract(bh * 17.0)) - 0.5);
    float bead = step(1.0 - 0.30 * uWeather.x, bh) * (1.0 - smoothstep(0.08 + 0.12 * run, 0.14 + 0.14 * run, length(bf)));
    col += (cw * 0.35 * lit + flash * 0.5) * bead * smoothstep(-0.05, 0.2, bf.x + bf.y + 0.12);
    col += flash * 0.05;
  } else if (vNl.z < -0.5) {
    col = cw * 0.01 * lit;
  } else {
    // max(): with MSAA a varying is extrapolated past its triangle at silhouette edges, so vL.z can pass uFront
    float edge = exp(-max(uFront - vL.z, 0.0) * 10.0);
    vec3 R = reflect(-V, N);
    vec3 env = hazeCol(R) * 2.0;
    col = cw * edge * 0.55 * lit + env * (0.35 + fres) + cw * fres * 0.2 * lit + flash * 0.12 * max(N.y, 0.0);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// The ground: wet asphalt with a lane, puddles and cat's eyes, or deep still water. What it mirrors is in uRefl, the
// world drawn from under the ground (update()): a pixel of the ground finds its reflection at its own place there.
const FLOOR_VS = /* glsl */ `
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`;

const FLOOR_FS = /* glsl */ `
uniform sampler2D uRefl, uTar, uIron;
uniform float uChop, uDeep, uRainT;
uniform mat4 uSunkM;     // from the world into the sign's own measure
uniform float uSunk;     // how far it has sunk
uniform vec4 uRip[4];    // x, z, age, strength
varying vec3 vW;
// Rain rings: (the slope they give the water, their light)
vec3 rings(vec2 p, float t) {
  vec3 n = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec2 q = p * (0.85 + 0.75 * fk) + fk * 3.7;
    vec2 c = floor(q);
    float h = hash21(c + 17.0 * fk), clock = t * (0.7 + 0.5 * h) + h * 11.0, age = fract(clock);
    float h2 = hash21(c + floor(clock) * 1.31 + 5.0);
    vec2 d = fract(q) - 0.5 - 0.3 * (vec2(h2, fract(h2 * 31.0)) - 0.5);
    float r = length(d), x = (r - age * 0.36) * 26.0;
    float ring = exp(-x * x * 0.35) * (1.0 - age) * step(h2, 0.25 + 0.75 * uWeather.x);
    n.xy += d / max(r, 1e-3) * ring * sin(clamp(x, -3.0, 3.0) * 1.6);
    n.z += ring * exp(-age * 2.0);
  }
  return n;
}
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
// The street of the drop, deep under the water, seen from above: the light on its pavements, its blades and arches, its
// roofs. All of it steady: only the water moves over it
vec3 drowned(vec2 p, float dist) {
  float wt = uTime * 0.6;
  p += vec2(sin(p.y * 0.42 + wt) + 0.6 * sin(p.y * 0.93 - wt * 1.3 + p.x * 0.3), sin(p.x * 0.47 - wt * 0.9) + 0.6 * sin(p.x * 1.05 + wt * 1.2 + p.y * 0.2)) * 0.22;
  float far = 1.0 / (1.0 + 0.02 * dist), east = step(0.0, p.x), x = abs(p.x), kerb = x - 9.0;
  vec3 c = uColC * 0.02;
  float z = p.y / 11.0 + 0.5 * east, i = floor(z), along = (fract(z) - 0.5) * 11.0, h = hash11(i + 40.0 * east), h2 = fract(h * 57.0), h3 = fract(h * 311.0);
  vec3 shop = neon(h * 0.75);
  float bay = 1.0 - smoothstep(2.5, 5.5, abs(along));                            // dark where one house meets the next
  c += shop * (exp(-kerb * kerb * 0.55) * 0.40 + exp(-abs(kerb) * 0.30) * 0.14) * bay * step(0.12, h2);
  c += uColB * 0.035 * exp(-sq(p.x * 0.16));                                     // the wet road
  vec2 lamp = vec2(kerb + 1.4, (fract(p.y / 5.5) - 0.5) * 5.5);                   // its lamps
  c += mix(uColA, vec3(1.0), 0.4) * (exp(-dot(lamp, lamp) * 14.0) * 0.8 + exp(-dot(lamp, lamp) * 1.1) * 0.08);
  float dash = exp(-sq(p.x * 3.0)) * smoothstep(0.35, 0.5, abs(fract(p.y / 6.0) - 0.5) + 0.12);
  c += uColB * dash * 0.10;
  // a sign that stands out over the pavement, end-on from here; an arch right across the road
  vec2 b = vec2(max(abs(x - 10.0) - 1.7, 0.0), along - 4.0 * (h3 - 0.5));
  c += mix(neon(h2 * 0.7), vec3(1.0), 0.25) * (exp(-dot(b, b) * 9.0) * 1.3 + exp(-dot(b, b) * 0.9) * 0.22) * step(0.35, h3);
  float n = floor(p.y / 40.0), over = (fract(p.y / 40.0) - 0.5) * 40.0;
  vec2 a = vec2(max(x - 9.5, 0.0), over);
  c += neon(0.1 + 0.6 * hash11(n + 5.0)) * (exp(-dot(a, a) * 7.0) * 0.9 + exp(-dot(a, a) * 0.5) * 0.16);
  // the roofs behind, neon round the edge of most
  vec2 q = vec2(x - 13.0, along), cell = vec2(15.0, 11.0), f = vec2(fract(q.x / cell.x) * cell.x, along + 5.5);
  if (q.x > 0.0) {
    float r = hash21(vec2(floor(q.x / cell.x), i + 40.0 * east)), r2 = fract(r * 91.0);
    vec2 e = min(f, cell - f);
    float edge = min(e.x, e.y) - 1.1, fade = exp(-0.035 * q.x);
    float word = step(0.42, r2);                                                 // the sign's giant copy lies on this one
    c += neon(r * 0.7 + 0.3) * (exp(-edge * edge * 26.0) * 0.26 + exp(-abs(edge) * 1.4) * 0.05) * step(0.2, r2) * fade;
    vec2 l = (f - 0.5 * cell) / 6.0;
    l.x *= east * 2.0 - 1.0;                                                     // x counts from the road on both sides
    vec3 tx = textureLod(uLogo, clamp(vec2(l.x * 0.5 + 0.5, 0.5 - l.y * 2.0), 0.0, 1.0), clamp(log2(max(dist * 0.12, 1.0)), 1.0, 5.0)).rgb;
    c += neon(r * 0.7) * word * step(abs(l.x), 0.98) * step(abs(l.y), 0.245) * (0.24 * tx.g + 0.16 * tx.r) * fade;
  }
  return c * far;
}
void main() {
  vec3 V = vW - cameraPosition;
  float dist = length(V);
  vec3 dir = V / max(dist, 1e-4);
  vec2 g = vec2(vW.x, vW.z + uPath.z), gf = vec2(g.x, mod(g.y, 240.0));   // gf: for what is too fine for a float far out (its seam lies in the ground and goes with it)
  float water = uWeather.z, street = uStreet.x;
  float lane = vW.x - roadX(vW.z);
  float close = exp(-dist * 0.045);
  vec2 hp = vW.xz - uHead.xz;
  vec3 cw = pal(uHue);
  // ---- its shape: photographed tar (live/neon-echo/tar.webp), 4 units of it again and again; where that would show, the same
  // from another place takes over
  vec2 gx = dFdx(g) * 0.25, gy = dFdy(g) * 0.25;
  vec3 tar = mix(textureGrad(uTar, gf * 0.25, gx, gy).rgb, textureGrad(uTar, vec2(0.37 - gf.x * 0.25, gf.y * 0.25 + 0.61), vec2(-gx.x, gx.y), vec2(-gy.x, gy.y)).rgb * vec3(1.0, -1.0, 1.0) + vec3(0.0, 1.0, 0.0),
                 smoothstep(0.42, 0.58, vnoise(g * vec2(0.31, 0.17) + 50.0)));
  float grit = tar.r, broad = fbm(g * vec2(0.21, 0.13));
  float worn = vnoise(g * vec2(2.7, 1.1) + 4.0) + 0.5 * (grit - 0.5);
  // an iron cover in the road, every 40 units, now on one side of the middle, now on the other
  float plot = floor(gf.y / 40.0);
  vec2 md = vec2(lane - (mod(plot, 2.0) * 2.0 - 1.0) * 3.4, (fract(gf.y / 40.0) - 0.45) * 40.0) / 0.95;
  float iron = 1.0 - smoothstep(0.98, 1.0, length(md));
  vec3 cover = textureGrad(uIron, md * 0.5 + 0.5, gx * 2.1, gy * 2.1).rgb;
  tar = mix(tar, cover, iron);
  float puddle = smoothstep(0.47, 0.60, broad + 0.16 * (0.5 - grit) - 0.03 * street) * (1.0 - 0.8 * iron);
  float smooth_ = max(puddle, water);
  vec2 n = (tar.gb * 2.0 - 1.0) * vec2(0.55, -0.55) * (1.0 - smooth_) * close;
  n += (vec2(vnoise(g * 1.3 + uTime * 0.05), vnoise(g * 1.3 + 9.0 - uTime * 0.04)) - 0.5) * 0.05 * (1.0 - water);
  // waves: long and slow when it is still, steep in the storm
  float wt = uTime * (0.7 + 0.9 * uChop);
  vec2 wn = vec2(cos(g.x * 0.55 + g.y * 0.21 + wt), cos(g.y * 0.72 - g.x * 0.18 + wt * 1.13)) * 0.5
          + vec2(cos(g.x * 1.7 - g.y * 0.9 - wt * 1.7), cos(g.y * 2.1 + g.x * 1.1 + wt * 1.9)) * 0.45
          + (vec2(vnoise(g * 2.3 + wt), vnoise(g * 2.3 + 13.0 - wt)) - 0.5) * 1.6;
  n += wn * water * (0.012 + 0.16 * uChop);
  vec3 rg = rings(g * 1.5, uRainT) * uWeather.x * exp(-max(dist - 6.0, 0.0) * (0.07 - 0.045 * uAway.x)) * (0.25 + 0.75 * smooth_);
  n += rg.xy * 0.30;
  // the rings each kick sends out from under the sign
  float rip = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 r = uRip[i];
    vec2 e = vW.xz - r.xy;
    float rr = length(e), x = (rr - r.z * 7.0) / (0.5 + r.z * 0.8);
    float w = r.w * exp(-x * x) * exp(-r.z * 1.1);
    rip += w;
    n += e / max(rr, 1e-3) * w * sin(clamp(x, -3.0, 3.0) * 2.2) * 0.35 * smooth_;
  }
  // ---- what it mirrors
  float grazing = 1.0 - abs(dir.y);
  float fres = mix(mix(0.36, 0.24, water), 1.0, pow(max(grazing, 0.0), 4.0));
  float rough = mix(mix(mix(0.80, 0.10, puddle), 0.42, iron), 0.05 + 0.25 * uChop, water);
  rough = mix(rough, 0.7, uAway.x);   // from above the sign's mirror image is a smear of light, not a word lying on its side
  vec2 uv = gl_FragCoord.xy / uPx + n * vec2(0.05, 0.13) * (0.35 + 0.65 * close);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 refl = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 7; i++) {
    float o = (float(i) + jit) / 7.0 - 0.42, w = 1.0 - 1.1 * abs(o);
    vec2 at = uv + vec2((jit - 0.5) * 0.006 * rough, o * 0.24 * rough);
    refl += textureLod(uRefl, clamp(at, 0.002, 0.998), rough * 4.0).rgb * w;
    wsum += w;
  }
  refl *= fres * mix(mix(1.05, 1.45, puddle), 1.1, water) / wsum;
  // ---- what lights it
  float pool = exp(-dot(hp, hp * vec2(0.035, 0.09)) / max(uHeadScale * uHeadScale, 0.2)) / (1.0 + 0.10 * max(uHead.y, 0.0));
  vec2 sl = spill2(length(hp));
  float lit = sl.x + sl.y;
  vec3 light = cw * pool * 0.55 * (0.7 + 0.5 * uBass + 0.3 * uBeat) * uLight.z * uClock.z * uSignLit;
  // the bollards' pools, the street's signs over the pavements
  float bz = fract(g.y / ${BOLLARD_GAP.toFixed(1)} + 0.5) - 0.5, bx = abs(lane) - 7.0;
  light += pal(uHue + 0.3) * exp(-bx * bx * 1.5 - bz * bz * 14.0) * 0.16 * lit * smoothstep(0.9, 1.0, uStreet.w) * uClock.z;
  float d = max(uHead.z - vW.z, 0.0), sd = sign(vW.x);
  float blk = floor(g.y / 11.0 + 0.5 * step(0.0, vW.x)), bf = fract(g.y / 11.0 + 0.5 * step(0.0, vW.x)) - 0.5;
  float kerb = exp(-max(11.5 - abs(vW.x), 0.0) * 0.26);
  light += neon(hash11(blk + 40.0 * step(0.0, vW.x)) * 0.75) * kerb * (0.4 + 0.6 * exp(-bf * bf * 9.0)) * 0.22 * street * uStreet.y * lit
    * (1.0 - smoothstep(uStreet.z - 9.0, uStreet.z + 9.0, uHead.z - vW.z)) * (0.6 + 0.8 * energyAt(d * 0.42)) * uClock.z;
  // the lamps of the car that drives: a cone on the wet road before it, a little of its tail lights behind
  vec3 beam = vec3(0.0);
  if (uDrive.w > 0.001) {
    float along = (vW.z - uDrive.y) * uDrive.z, ahead = max(along - 3.4, 0.0), side = vW.x - uDrive.x, on = uDrive.w * lit * uClock.z;
    beam = mix(neon(0.15), vec3(1.0), 0.5) * smoothstep(0.0, 4.0, ahead) * exp(-0.10 * ahead - sq(side / (1.2 + 0.16 * ahead))) * 0.35 * on;
    light += reddest() * exp(-0.45 * max(-along - 3.4, 0.0) - sq(side * 0.6)) * step(along, -3.0) * 0.35 * on;
  }
  vec3 toS = uStrike.xyz - vW;
  light += mix(uColB, vec3(1.0), 0.6) * uStrike.w * (0.05 + 3.2 / (1.0 + 0.012 * dot(toS, toS))) * uLight.w;
  // ---- the asphalt, its paint, its cat's eyes
  float road = mix(mix(0.03 + 0.26 * grit * grit, 0.05 + 0.25 * cover.r, iron), 0.03, puddle);
  float fine = 1.0 - smoothstep(20.0, 70.0, dist);
  float al = abs(lane), px = fwidth(lane) + 0.01;
  float dash = band(al, 1.93, 2.07, px) * step(fract(g.y / 6.0), 0.5);
  float line = max(band(al, 5.85, 6.02, px), dash) * smoothstep(0.25, 0.55, worn + 0.25) * fine * (1.0 - iron);
  float walk = street * band(fract(g.y / 120.0) * 120.0, 3.0, 7.0, 0.05) * step(al, 9.0) * step(0.5, fract(vW.x / 1.5)) * smoothstep(0.2, 0.5, worn + 0.2) * fine;
  road += 0.75 * max(line, walk) * (1.0 - 0.5 * puddle);
  vec3 col = uColC * 0.006 + (light * road + beam * min(road, 0.2)) * (1.0 - water);   // (its lamps do not make the paint blaze)
  // wet grains and the iron's edges catch the sign and the street
  col += light * smoothstep(0.62, 0.95, grit) * close * 0.8 * (1.0 - smooth_);
  col += light * iron * close * smoothstep(0.1, 0.6, length(tar.gb * 2.0 - 1.0)) * 0.5 * (1.0 - water);
  vec2 ez = vec2(al - 2.0, (fract(g.y / 6.0) - 0.75) * 6.0);
  float eye = exp(-dot(ez, ez) * 60.0) * fine;
  col += neon(uHue + 0.12) * eye * (0.10 + 2.2 * energyAt(length(hp) * 0.85)) * lit * (1.0 - water) * uClock.z;
  col += cw * rip * 0.05 * lit * (1.0 - 0.5 * water);
  col += cw * sl.y * 0.08;
  // ---- the deep: old copies lie on the bottom, still faintly lit
  if (water > 0.01) {
    vec2 q = g + dir.xz / max(-dir.y, 0.16) * 1.9 + wn * 0.12;
    vec2 c = floor(q / vec2(15.0, 10.0));
    float h = hash21(c + 3.0);
    vec2 l = (q - (c + 0.5) * vec2(15.0, 10.0) - (vec2(h, fract(h * 13.0)) - 0.5) * vec2(5.0, 4.0)) * rot((h - 0.5) * 1.4) / 5.6;
    vec2 uvl = vec2(l.x * 0.5 + 0.5, 0.5 - l.y * 2.0);
    float in_ = step(abs(l.x), 0.98) * step(abs(l.y), 0.245);
    vec3 tx = textureLod(uLogo, clamp(uvl, 0.0, 1.0), clamp(log2(max(dist * 0.35, 1.0)), 1.5, 6.0)).rgb;
    float breath = 0.5 + 0.5 * sin(uTime * 0.35 + h * 30.0);
    col += water * (1.0 - fres) * exp(-dist * 0.03) * (uColC * 0.02 + neon(0.2 + 0.5 * h) * in_ * step(0.35, h) * (0.30 * tx.g + 0.20 * tx.r) * breath * uDeep * (1.0 - uAway.x)) * lit * uClock.z;
    col += cw * water * pool * 0.10 * (1.0 - fres) * uLight.z * uClock.z * uSignLit;
    if (uAway.x > 0.001) {
      vec2 aside = abs((gl_FragCoord.xy - 0.5 * uPx) / uPx.y - uSeen.xy) - uSeenBy.xy;                   // no light of it runs into the sign
      col += water * (1.0 - fres) * uAway.x * drowned(g + dir.xz / max(-dir.y, 0.16) * 7.0, dist) * mix(0.06, 1.0, smoothstep(0.01, 0.20, length(max(aside, 0.0)))) * lit * uClock.z;
    }
  }
  // the sign itself on its way down to them, seen through the water: sharp just under it, then a blur, then a glow
  if (uSunk > 0.001) {
    vec3 down = vec3(dir.x * 0.75, -sqrt(max(1.0 - 0.5625 * (1.0 - dir.y * dir.y), 0.0)), dir.z * 0.75);
    vec3 o = (uSunkM * vec4(vW.x, FLOOR_Y, vW.z, 1.0)).xyz, q = mat3(uSunkM) * down;
    float t = -o.z / (abs(q.z) < 1e-3 ? 1e-3 : q.z);
    if (t > 0.0) {
      vec2 l = (o.xy + q.xy * t) / 5.0 + wn * 0.012 * min(t, 4.0);
      vec2 at = vec2(l.x * 0.5 + 0.5, l.y * 2.0 + 0.5), rim = 0.5 - abs(at - 0.5);
      vec3 tx = textureLod(uLogo, clamp(at, 0.0, 1.0), clamp(1.0 + 0.8 * t, 1.0, 7.0)).rgb * smoothstep(0.0, 0.08, min(rim.x, rim.y));
      float wide = exp(-dot(l * vec2(1.6, 2.6), l * vec2(1.6, 2.6)));
      col += water * (1.0 - fres) * (mix(cw, vec3(1.0), 0.35 * exp(-t)) * (1.1 * tx.r + 0.6 * tx.g) * exp(-0.12 * t * t) + cw * wide * 0.20 * exp(-0.18 * t)) * smoothstep(0.0, 0.25, t) * uLight.z * uSignLit * uClock.z;
    }
  }
  // rain where it hits
  col += (light * 0.5 + refl * 0.5 + mix(uColB, uColA, 0.3) * 0.045 * uLight.w * mix(0.3, 1.0, uClock.z)) * rg.z * (0.5 + 0.5 * smooth_);
  col += mix(uColB, uColA, 0.4) * rg.z * 0.30 * uAway.x * uLight.w * uClock.z;   // from above the rain is rings on the water
  col += refl;
  float fog = exp(-max(dist - 8.0, 0.0) * mix(0.020, 0.012, street));
  col = mix(hazeCol(dir), col, fog);
  gl_FragColor = vec4(col, 1.0);
}
`;

// The boxes that stand on the belt: the street's houses, the poles and their arms, the bollards.
const BOX_VS = /* glsl */ `
attribute vec4 aAt;      // x, the anchor on the belt, y of the foot, which kind (0 house, 2 bollard, 3 the street's steel)
attribute vec4 aSize;    // w, h, d, a seed
varying vec3 vP, vN, vW;
varying vec4 vS;         // the size, the seed
varying float vKind, vZ, vPx;
void main() {
  vPx = 2.0 / (projectionMatrix[1][1] * uPx.y);
  float z0 = wrapZ(aAt.y), kind = aAt.w;
  float lap = lapOf(aAt.y);
  float up = kind < 0.5 || kind > 2.5 ? uStreet.x : uStreet.w;
  if (kind < 0.5 && aSize.w > 1.5 && mod(lap, 2.0) > 0.5) up = 0.0;
  float drown = kind > 0.5 && kind < 2.5 ? 8.2 * (1.0 - uStreet.w) : 0.0;   // the roadside sinks in the water
  vec3 size = aSize.xyz;
  if (kind < 0.5 && size.x > 15.0) size.y *= 0.7 + 0.6 * hash11(aSize.w * 31.0 + lap * 5.3);   // the towers behind: another skyline each time
  vP = position * size;
  vN = normal; vS = vec4(size, fract(aSize.w) * 0.999 + 0.0005);
  if (kind < 0.5) vS.w = fract(vS.w + 0.271 * lap); vKind = kind; vZ = z0;
  vec3 w = vec3(aAt.x + position.x * size.x + (kind < 0.5 || kind > 2.5 ? 0.0 : roadX(z0)), FLOOR_Y + aAt.z + position.y * size.y - drown, z0 + position.z * size.z);
  vW = w;
  gl_Position = up < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
// The rooms behind the windows, photographed ones (live/neon-echo/rooms.webp): eight of them, each 200 by 100 degrees round
// a place just inside its window. A room is a box behind the glass; where the look meets its far side, the picture has
// the direction of that place. So the near things in it pass the far ones as we go by.
const ROOM = /* glsl */ `
uniform sampler2D uRooms;
// The light of room \`which\` of this size, seen from \`o\` in its window (x along it, y up, z into the house) along d; px: a
// pixel's width at a distance of 1. (White things, blue and green ones, red and yellow ones)
vec3 roomAt(vec3 o, vec3 d, vec3 size, float which, float dist, float px) {
  d.z = max(d.z, 0.02);
  vec3 t = (mix(vec3(0.0), size, step(0.0, d)) - o) / (abs(d) + 1e-4) * sign(d + 1e-6);
  float far = max(min(min(t.x, t.y), t.z), 0.0);
  vec3 r = (o + d * far) / size - vec3(0.5, 0.46, 0.12);
  r *= vec3(1.0, 0.62, 1.0);
  float az = atan2s(r.x, r.z), el = atan(r.y, max(length(r.xz), 1e-4));
  vec2 at = vec2(clamp(az / 3.4907 + 0.5, 0.01, 0.99), clamp(0.5 - el / 1.7453, 0.01, 0.99));
  float lod = clamp(log2(586.7 * (dist + far) * px / max(length(r * size), 0.3)) + 0.35, 0.0, 6.0);
  vec3 c = textureLod(uRooms, (vec2(mod(which, 2.0), floor(which * 0.5)) + at) * vec2(0.5, 0.25), lod).rgb;
  return c * c;
}
`;
const BOX_FS = /* glsl */ `
varying vec3 vP, vN, vW;
varying vec4 vS;
varying float vKind, vZ, vPx;
void main() {
  vec3 dir = vW - uEye;
  float dist = length(dir);
  dir /= max(dist, 1e-4);
  float d = max(uHead.z - vW.z, 0.0);
  if (vW.y < FLOOR_Y || ((vKind < 0.5 || vKind > 2.5) && uStreet.x < mistAt())) discard;   // what has sunk is not in the ground's mirror
  float reach = (1.0 - smoothstep(uStreet.z - 9.0, uStreet.z + 9.0, uHead.z - vW.z)) * spillAt(d) * uClock.z;
  vec3 L = uStrike.xyz - vW;
  float ll = length(L);
  vec3 flash = mix(uColB, vec3(1.0), 0.6) * uStrike.w * (0.25 + 0.75 * max(dot(vN, L / max(ll, 1e-3)), 0.0)) * (0.04 + 0.5 / (1.0 + 0.0006 * ll * ll)) * uLight.w;
  vec3 col;
  if (vKind > 1.5 && vKind < 2.5) {
    // a bollard: dim at its foot, bright at its top, the beat runs down the row
    float k = clamp(vP.y / vS.y, 0.0, 1.0);
    col = neon(uHue + 0.3 + 0.08 * step(0.5, vS.w)) * (0.08 + 0.92 * k * k * k) * (0.4 + 2.2 * energyAt(d * 2.1)) * exp(-max(d - 6.0, 0.0) * 0.03) * reach * (0.15 + 0.85 * uSignLit);
  } else {
    // a house: wet concrete, windows, a shop front at its foot, a line of neon up its corner
    bool side = abs(vN.x) > 0.5;
    vec2 q = side ? vec2(vP.z, vP.y) : vec2(vP.x, vP.y);
    float seed = vS.w, wide = side ? vS.z : vS.x;
    vec3 tint = neon(fract(seed * 5.3) * 0.72);
    col = uColC * 0.004 + flash * 0.30;
    // the street's light on it, stronger near the ground
    col += tint * (0.030 * exp(-vP.y * 0.10) + 0.012) * (side ? 1.0 : 0.6) * uStreet.y * reach * (0.7 + 0.7 * energyAt(d * 0.42));
    col += pal(uHue) * 0.022 * uSignLit * uLight.z * uClock.z * spillAt(d) * exp(-sq((vW.y - uHead.y) * 0.10) - sq((vW.z - uHead.z) * 0.05)) * (side ? 1.0 : 0.3);
    if (abs(vN.y) < 0.5) {
      vec2 cell = vec2(1.7 + 0.7 * fract(seed * 3.7), 2.3), c = (q + vec2(wide * 0.5, 0.0)) / cell;
      vec2 id = floor(c), f = fract(c), fw = fwidth(c) + 1e-4;
      float detail = 1.0 - smoothstep(0.25, 0.8, max(fw.x, fw.y));
      vec2 lo = smoothstep(vec2(0.20, 0.26) - fw, vec2(0.20, 0.26) + fw, f), hi = 1.0 - smoothstep(vec2(0.80, 0.80) - fw, vec2(0.80, 0.80) + fw, f);
      float pane = lo.x * hi.x * lo.y * hi.y;
      pane *= 1.0 - 0.85 * (1.0 - smoothstep(0.012, 0.012 + fw.x, abs(f.x - 0.5)));                   // the bar down its middle
      float ra = hash21(id + seed * 91.0), who = fract(ra * 57.0), how = fract(ra * 313.0);
      float on = step(1.0 - 0.22 * uStreet.y - 0.03, ra);
      vec3 wc = mix(mix(vec3(1.0, 0.82, 0.58), uColA, 0.45), uColB, step(0.72, who)) * (0.05 + 0.22 * who * who);
      // the look into the house: along its front, up, and in
      vec3 look = vW - cameraPosition;
      look /= max(length(look), 1e-4);
      look = side ? vec3(look.z, look.y, -vN.x * look.x) : vec3(look.x, look.y, -vN.z * look.z);
      vec3 in_ = roomAt(vec3(f * cell, 0.0), look, vec3(cell, 3.0), floor(who * 7.999), dist, vPx);
      wc *= 2.6 * (in_.r + in_.g + in_.b);
      wc *= mix(1.0, 0.30, step(0.45, how) * step(f.y, 0.80) * step(0.80 - 0.45 * fract(how * 9.0), f.y));   // a blind, part of the way down
      float above = step(4.8, vP.y) * step(vP.y, vS.y - 1.0);
      float late = step(0.955, ra);                                                                  // someone is still up
      col += wc * mix(0.045 * reach, on * pane * max(reach, late * 0.45 * spillAt(d)), detail) * above;
      col += (tint * 0.012 * reach + flash * 0.25) * pane * (1.0 - on) * above * detail;   // dark glass
      // ledges between the floors, pipes and streaks of wet down the wall: they catch what light there is
      float ledge = 1.0 - smoothstep(0.02, 0.05 + fw.y, abs(f.y - 0.10));
      float wet = vnoise(vec2(q.x * 3.1 + seed * 50.0, q.y * 0.22)) * 0.7 + 0.3 * vnoise(q * vec2(9.0, 2.0));
      col *= 1.0 + detail * (0.9 * ledge * above + 0.7 * (wet - 0.5));
      // the shop front
      float yw = fwidth(vP.y) + 1e-4, shop = 1.0 - smoothstep(3.5 - yw, 3.5 + yw, vP.y);
      float shops = max(1.0, floor(wide / 6.0 + 0.5)), sw = wide / shops, si = min(floor((q.x + wide * 0.5) / sw), shops - 1.0), sx = q.x + wide * 0.5 - si * sw;
      float bf = fract(sx / sw * 2.0);
      float bw = fwidth(bf) + 1e-4, glass = smoothstep(0.03, 0.03 + bw, bf) * (1.0 - smoothstep(0.97 - bw, 0.97, bf)) * smoothstep(0.6 - yw, 0.6 + yw, vP.y) * (1.0 - smoothstep(3.22 - yw, 3.22 + yw, vP.y));
      glass *= 1.0 - 0.8 * (1.0 - smoothstep(0.012, 0.012 + bw, abs(bf - 0.5))) * step(vP.y, 2.75);   // its frame
      glass *= 1.0 - 0.8 * (1.0 - smoothstep(0.035, 0.036 + fwidth(vP.y), abs(vP.y - 2.75)));
      glass *= step(0.16, sx) * step(sx, sw - 0.16);
      // one or two shops to a house, each a room of its own; every fourth is closed, a lamp left on at the back
      float br = hash11(seed * 37.0 + 3.0 + si * 5.0), hue = fract(br * 3.7) * 0.7;
      vec3 rm = roomAt(vec3(sx, vP.y, 0.0), look, vec3(sw, 3.9, 5.0), floor(fract(br * 23.0) * 7.999), dist, vPx);
      vec3 goods = mix(neon(hue), vec3(1.0), 0.12) * rm.r + neon(hue + 0.30) * rm.g + neon(hue + 0.62) * rm.b;
      col += goods * shop * glass * mix(0.10, 1.0, step(0.25, br)) * SHOP * uStreet.y * reach * (0.75 + 0.5 * energyAt(d * 0.42));
      col += tint * exp(-sq((vP.y - 3.95) * 9.0)) * 0.9 * uStreet.y * reach * step(0.3, fract(seed * 9.1));
      // neon up its corners, a chase of light climbing it on the beat
      float edge = min(q.x + wide * 0.5, wide * 0.5 - q.x);
      float climb = 0.35 + 1.3 * exp(-4.0 * fract(uRun.w - vP.y / 26.0 + seed));
      col += tint * exp(-sq((edge - 0.18) * 11.0)) * climb * 0.8 * step(0.55, fract(seed * 3.3)) * step(4.2, vP.y) * uStreet.y * reach;
    } else col += flash * 0.5;
  }
  float fog = exp(-max(dist - 14.0, 0.0) * (vKind < 0.5 || vKind > 2.5 ? 0.0075 : 0.022)) * (1.0 - smoothstep(LEN - NEAR - 45.0, LEN - NEAR - 8.0, -vZ));   // the belt's far end is all haze: nothing is seen to come
  gl_FragColor = vec4(mix(hazeCol(vec3(dir.x, max(dir.y, 0.0), dir.z)), col, fog), 1.0);
}
`;
const BAND = /* glsl */ `#define SHOP 0.36
float band(float x, float a, float b) { return step(a, x) * step(x, b); }
`;
// The street and the roadside come and go in the mist, a pixel at a time: 0..1, a number of the pixel's own
const MIST = /* glsl */ `
float mistAt() { return 0.004 + 0.992 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
// What is behind the sign keeps back where the sign stands before it in the picture: it must always read
float keepBack(float z) {
  if (uMirror > 0.5) return 1.0;
  vec2 p = abs((gl_FragCoord.xy - 0.5 * uPx) / uPx.y - uSeen.xy) - uSeenBy.xy;
  return mix(z > uHead.z - 1.0 ? 0.0 : uSeenBy.z, 1.0, smoothstep(0.01, 0.10, length(max(p, 0.0))));
}
`;

// What is parked along the kerbs: a chromed cruiser with fins, and here and there a car under a wet cover (live/neon-echo/
// cars.bin.gz). Its paint mirrors the street it stands in: the rows of shops, the boards over them, the arches, and the sign.
const CAR_VS = /* glsl */ `
attribute vec4 aCar;     // x, z, how it is turned, how much of it is there
attribute float aLook;   // a number of its own, 0 to 1; 10 more for the one that drives
attribute vec4 aPart;    // what it is made of there (32 times 0 paint, 1 chrome, 2 rubber, 3 headlight, 4 tail light, 5 seats, 6 glass), how open to the light, white
centroid varying vec3 vP, vN, vW, vPart;   // centroid: at an edge a value is not guessed beyond the polygon, where one small and end-on goes wild
varying vec2 vCar;
#ifdef COVER
attribute vec4 aAlong;
centroid varying vec4 vAlong;
varying vec2 vUv;
#endif
void main() {
  float c = cos(aCar.z), s = sin(aCar.z);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vP = position; vN = turn * normal; vCar = vec2(aLook, aCar.w);
  vPart = vec3(aPart.x / 32.0, aPart.y / 255.0, aPart.z / 255.0);
#ifdef COVER
  vPart = vec3(0.0, 1.0, 0.0); vAlong = vec4(turn * aAlong.xyz, sign(aAlong.w)); vUv = uv;
#endif
  vW = turn * position + vec3(aCar.x, FLOOR_Y - 2.4 * uWeather.z, aCar.y);   // it goes under as the water comes up
  gl_Position = min(uStreet.x, aCar.w) < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;
const CAR_FS = /* glsl */ `
uniform sampler2D uSdf;
centroid varying vec3 vP, vN, vW, vPart;
varying vec2 vCar;
#ifdef COVER
uniform sampler2D uCover;
centroid varying vec4 vAlong;
varying vec2 vUv;
#endif
// How much light the street gives at z, and what colour the house there has (on side -1 or 1)
float litAt(float z) {
  float d = max(uHead.z - z, 0.0);
  return uStreet.x * uStreet.y * (1.0 - smoothstep(uStreet.z - 9.0, uStreet.z + 9.0, uHead.z - z)) * (0.7 + 0.5 * energyAt(d * 0.42)) * uClock.z * spillAt(d);
}
vec3 houseAt(float z, float side) { float e = step(0.0, side); return neon(hash11(floor((z + uPath.z) / 11.0 + 0.5 * e) + 40.0 * e) * 0.75); }
float letters(vec2 p, float soft) {
  float d = (textureLod(uSdf, clamp(vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5), 0.001, 0.999), 0.0).r - 0.5) * 0.25 + max(max(abs(p.x) - 1.0, abs(p.y) - 0.25), 0.0);
  return (1.0 - smoothstep(-0.008 - soft, 0.008 + soft, d)) / (1.0 + 9.0 * soft) + 0.22 * exp(-max(d, 0.0) * 14.0);
}
// What is seen from p along R: the street's lights, spread by \`soft\` (a share of the way there)
vec3 streetSeen(vec3 p, vec3 R, float soft) {
  vec3 c = hazeCol(vec3(R.x, max(R.y, 0.0), R.z));
  float side = R.x < 0.0 ? -1.0 : 1.0, t = (13.4 * side - p.x) / (side * max(abs(R.x), 0.02));
  vec3 q = p + R * t;
  float h = q.y - FLOOR_Y, s = soft * t, on = litAt(q.z) * exp(-0.010 * t);
  if (h > -s) {
    vec3 tint = houseAt(q.z, side);
    float along = (fract((q.z + uPath.z) / 11.0 + 0.5 * step(0.0, side)) - 0.5) * 11.0;
    c += tint * on * (smoothstep(0.3 - s, 0.8 + s, h) * (1.0 - smoothstep(3.0 - s, 3.5 + s, h)) * 0.30 * (1.0 - smoothstep(4.6, 5.4, abs(along)))
                      + 1.2 * exp(-sq((h - 3.95) / (0.10 + s))) * 0.10 / (0.10 + 0.6 * s) + 0.03 * exp(-0.12 * max(h, 0.0)));
    c += neon(hash11(floor(q.z * 0.02) + 7.0) * 0.5) * on * 0.8 * letters(vec2(along * side / 4.8, (h - 8.8) / 4.8), 0.01 + s * 0.2);
  }
  if (R.y > 0.02) {                                                    // the arches over the road
    t = (FLOOR_Y + 16.4 - p.y) / R.y; q = p + R * t; s = soft * t;
    float over = (fract((q.z + uPath.z + 14.0) / 40.0) - 0.5) * 40.0;
    c += neon(0.3) * litAt(q.z) * 0.8 * exp(-sq(over / (0.5 + s))) * 0.5 / (0.5 + s) * (1.0 - smoothstep(6.0, 9.0, abs(q.x))) * exp(-0.012 * t);
  }
  t = (uHead.z - p.z) / (R.z < 0.0 ? min(R.z, -0.02) : max(R.z, 0.02));   // the sign itself
  if (t > 0.0) {
    q = (p + R * t - uHead) / (5.0 * max(uHeadScale, 0.2));
    c += mix(pal(uHue), vec3(1.0), 0.45) * letters(q.xy, 0.01 + soft * t * 0.12) * 0.9 * uSignLit * uLight.z * uClock.z;
  }
  return c;
}
void main() {
  if (vW.y < FLOOR_Y || min(uStreet.x, vCar.y) < mistAt()) discard;
  vec3 V = vW - cameraPosition;
  float dist = length(V), look = fract(vCar.x), drives = step(5.0, vCar.x);
  V /= max(dist, 1e-4);
  vec3 N = vN / max(length(vN), 1e-5);
  float kind = floor(vPart.x + 0.5), ao = clamp(vPart.y, 0.0, 1.0), near = 1.0 - smoothstep(8.0, 20.0, dist);
#ifdef COVER
  vec3 tx = texture2D(uCover, vUv).rgb;
  vec2 b = (tx.gb * 2.0 - 1.0) * 1.7;
  vec3 T = vAlong.xyz - N * dot(vAlong.xyz, N);
  T /= max(length(T), 1e-4);
  N = T * b.x + cross(N, T) * vAlong.w * b.y + N * sqrt(max(1.0 - dot(b, b), 0.04));
  N /= max(length(N), 1e-4);
#endif
  if (dot(N, V) > 0.0) N -= V * dot(N, V) * 1.02;
  // drops lie on what looks up, and run down what does not
  float flat_ = step(0.5, abs(N.y)), row = hash11(floor((vP.z + vP.x) * 19.0));
  vec2 cell = mix(vec2(vP.z + vP.x, vP.y + (0.05 + 0.10 * row) * uTime * step(0.7, row)), vP.xz, flat_) * 19.0;
  float h = hash21(floor(cell) + look * 31.0);
  vec2 at = fract(cell) - 0.5 - 0.4 * (vec2(fract(h * 17.0), fract(h * 53.0)) - 0.5);
  float drop = step(0.45, h) * (1.0 - smoothstep(0.09, 0.11 + 0.22 * fract(h * 7.0), length(at))) * near * uWeather.x * (kind < 0.5 || kind > 5.5 ? 1.0 : 0.0);
#ifdef COVER
  drop = 0.0;   // cloth drinks them
#endif
  N += mix(vec3(at.x, at.y, at.x), vec3(at.x, 0.0, at.y), flat_) * drop * 1.3;
  N /= max(length(N), 1e-4);
  float face = clamp(-dot(N, V), 0.0, 1.0), rim = pow(1.0 - face, 5.0);
  vec3 R = reflect(V, N);
  // the light that falls on it: from the houses on both sides, from the sign, from the lightning
  float on = litAt(vW.z);
  vec3 L = uHead - vW;
  float ll = length(L);
  vec2 open = clamp(vec2(N.x, -N.x) * 0.62 + 0.38, 0.0, 1.0);
  vec3 fall = (houseAt(vW.z, 1.0) * open.x * open.x + houseAt(vW.z, -1.0) * open.y * open.y) * on * 0.16 * (0.6 + 0.4 * N.y);
  fall += pal(uHue) * uSignLit * uLight.z * uClock.z * max(dot(N, L / max(ll, 1e-3)) * 0.8 + 0.2, 0.0) * 1.2 / (1.0 + 0.03 * ll * ll) + mix(uColC, uColB, 0.5) * 0.010 * uLight.w;
  vec3 S = uStrike.xyz - vW;
  float sl = length(S);
  vec3 flash = mix(uColB, vec3(1.0), 0.6) * uStrike.w * (0.04 + 0.5 / (1.0 + 0.0006 * sl * sl)) * uLight.w;
  fall += flash * (0.3 + 0.7 * max(dot(N, S / max(sl, 1e-3)), 0.0));
  vec3 col;
#ifdef COVER
  // wet cloth: dark, a dull shine on its folds
  col = (fall * tx.r + streetSeen(vW, R, 0.10) * (0.05 + 0.45 * rim) * (0.3 + 0.7 * tx.r)) * mix(0.35, 1.0, smoothstep(3.0, 14.0, dist));   // no pale lump beside us
#else
  vec3 seen = streetSeen(vW, R, kind < 0.5 || kind > 5.5 ? 0.012 : kind < 1.5 ? 0.02 : 0.2) * (0.25 + 0.75 * ao);
  if (kind < 0.5) {
    // black, a dark colour of the palette's, or pearl; the roof of some in another
    float pick = fract(look * 7.13), two = step(0.6, fract(look * 3.7)) * step(1.22, vP.y);
    vec3 paint = mix(pick < 0.4 ? vec3(0.015) : pick < 0.75 ? neon(fract(look * 5.1)) * 0.18 : vec3(0.20), vec3(0.30), two);
    col = fall * paint * ao * ao + seen * mix(0.27, 1.0, rim) * mix(vec3(1.0), paint * 2.2 + 0.3, 0.35);
  } else if (kind < 1.5) col = seen * 0.95 + fall * 0.22;                  // chrome
  else if (kind < 2.5) col = fall * mix(0.05, 0.75, vPart.z) * (0.3 + 0.7 * ao) + seen * 0.03;
  else if (kind < 3.5) col = seen * 0.6 + fall * 0.7 + mix(neon(0.15), vec3(1.0), 0.7) * drives * (0.25 + 0.9 * face * face) * uClock.z * spillAt(max(uHead.z - vW.z, 0.0));   // its lamps, dark in all but one
  else if (kind < 4.5) col = seen * 0.12 + reddest() * (0.05 * on + (0.35 + 0.35 * face) * max(drives, step(0.72, fract(look * 11.3))) * uStreet.x * uClock.z * spillAt(max(uHead.z - vW.z, 0.0)));   // some have their tail lights on
  else if (kind < 5.5) col = fall * 0.10 * ao;
  else col = seen * mix(0.06, 0.45, rim);                                   // its panes: only what they mirror
#endif
  float fog = exp(-max(dist - 14.0, 0.0) * 0.0075) * (1.0 - smoothstep(LEN - NEAR - 45.0, LEN - NEAR - 8.0, -vW.z));
#ifdef PANES
  gl_FragColor = vec4(col * fog * (1.0 - smoothstep(28.0, 39.0, dist)), 1.0);   // the far cars have none
#else
  gl_FragColor = vec4(mix(hazeCol(vec3(V.x, max(V.y, 0.0), V.z)), col, fog), 1.0);
#endif
}
`;

// The dark under a car: it takes light from the wet road
const SHADE_VS = /* glsl */ `
attribute vec2 corner;
attribute vec4 aCar;
varying vec2 vP;
varying float vThere;
void main() {
  vP = corner * vec2(2.3, 4.7);
  vThere = aCar.w * uStreet.x;
  float c = cos(aCar.z), s = sin(aCar.z);
  gl_Position = vThere < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(aCar.x + c * vP.x + s * vP.y, FLOOR_Y + 0.012, aCar.y - s * vP.x + c * vP.y, 1.0);
}
`;
const SHADE_FS = /* glsl */ `
varying vec2 vP;
varying float vThere;
void main() {
  vec2 out_ = max(abs(vP) - vec2(1.15, 3.3), 0.0);
  gl_FragColor = vec4(vec3(1.0 - 0.80 * vThere * exp(-2.6 * dot(out_, out_)) * (1.0 - smoothstep(0.8, 1.0, max(abs(vP.x) / 2.3, abs(vP.y) / 4.7)))), 1.0);
}
`;

// The roadside's power poles (live/neon-echo/poles.bin.gz), wet wood and steel: shapes against the haze, their edges caught by the
// sign and the lightning
const POLE_VS = /* glsl */ `
attribute vec4 aCar;     // x from the road's middle, z, how it is turned
attribute vec4 aPart;    // 32: wood
centroid varying vec3 vN, vW;
centroid varying float vWood;
void main() {
  float c = cos(aCar.z), s = sin(aCar.z);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vN = turn * normal; vWood = aPart.x / 32.0;
  vW = turn * position + vec3(aCar.x + roadX(aCar.y), FLOOR_Y - 8.2 * (1.0 - uStreet.w), aCar.y);
  gl_Position = min(uStreet.w, aCar.w) < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;
const POLE_FS = /* glsl */ `
centroid varying vec3 vN, vW;
centroid varying float vWood;
void main() {
  if (vW.y < FLOOR_Y) discard;
  float wood = clamp(vWood, 0.0, 1.0);
  vec3 V = vW - cameraPosition, L = uHead - vW, S = uStrike.xyz - vW;
  float dist = length(V), ll = length(L), sl = length(S);
  V /= max(dist, 1e-4);
  vec3 N = vN / max(length(vN), 1e-5);
  float rim = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 2.0), lit = max(dot(N, L / max(ll, 1e-3)), 0.0);
  float shine = pow(max(dot(reflect(V, N), L / max(ll, 1e-3)), 0.0), mix(24.0, 9.0, wood));
  vec3 col = pal(uHue) * (0.02 + 0.30 * rim + 0.75 * lit * mix(1.0, 0.45, wood) + 2.0 * shine) * uSignLit * uLight.z * uClock.z / (1.0 + 0.02 * ll * ll);
  // the light that runs along the cables on a kick (LINE_FS) falls on the arms and the insulators
  float pulse = energyAt(clamp((vW.z + 95.0) * 0.85, 0.0, 94.0)) * smoothstep(-60.0, -18.0, vW.z);
  col += neon(0.2) * (0.02 + 0.26 * pulse) * smoothstep(3.6, 6.6, vW.y - FLOOR_Y) * (0.25 + 0.75 * rim + 0.5 * max(N.y, 0.0)) * mix(1.0, 0.5, wood) * spillAt(max(-vW.z, 0.0)) * uClock.z;
  vec3 flash = mix(uColB, vec3(1.0), 0.6) * uStrike.w * (0.25 + 0.75 * max(dot(N, S / max(sl, 1e-3)), 0.0)) * (0.04 + 0.5 / (1.0 + 0.0006 * sl * sl)) * uLight.w;
  col += flash * 0.35 + uColC * 0.003 * uLight.w;
  gl_FragColor = vec4(mix(hazeCol(vec3(V.x, max(V.y, 0.0), V.z)), col, exp(-max(dist - 14.0, 0.0) * 0.022) * (1.0 - smoothstep(LEN - NEAR - 45.0, LEN - NEAR - 8.0, -vW.z))), 1.0);
}
`;

// The street's signs. Their faces: dark panels with the letters' glass lit from inside, out of the logo's distance field.
const FACE_VS = /* glsl */ `
attribute vec2 corner;
attribute vec4 aAt;      // x, y over the ground, z from the anchor, how far it is turned to the road
attribute vec4 aFace;    // half width, half height, and what of the logo it shows: its middle (logo space x), units per logo unit (0: a bare board)
attribute vec4 aSign;    // the anchor, the sign's id, its side, its hue
varying vec2 vP, vHalf;
varying vec3 vCol;
varying vec2 vLogo;
varying float vFog, vCross;
varying vec3 vDir;
void main() {
  float z0 = wrapZ(aSign.x);
  vP = corner * aFace.xy; vHalf = aFace.xy;
  vLogo = aFace.zw;
  vec3 w = vec3(aAt.x + cos(aAt.w) * vP.x, FLOOR_Y + aAt.y + vP.y, z0 + aAt.z - sin(aAt.w) * vP.x);
  float lap = lapOf(aSign.x), hit = struck(aSign.y);
  vCol = mix(neon(aSign.w + 0.21 * lap), vec3(1.0), 0.8 * hit) * signOn(aSign.y, aSign.z, z0, lap);
  vCross = aSign.y > 999.5 && mod(lap, 2.0) > 0.5 ? 1.0 : 0.0;
  vDir = w - uEye;
  float dist = length(vDir);
  vFog = exp(-max(dist - 14.0, 0.0) * 0.0050);
  gl_Position = uStreet.x < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const FACE_FS = /* glsl */ `
uniform sampler2D uSdf;
varying vec2 vP, vHalf;
varying vec3 vCol;
varying vec2 vLogo;
varying float vFog, vCross;
varying vec3 vDir;
void main() {
  if (vCross > 0.5) discard;
  float z = vDir.z + uEye.z;
  if (min(uStreet.x, smoothstep(2.0, 8.0, -vDir.z)) * (z > uHead.z - 1.0 ? keepBack(z) : 1.0) < mistAt()) discard;
  vec3 flash = mix(uColB, vec3(1.0), 0.6) * uStrike.w * 0.05 * uLight.w;
  vec3 lit = vCol * keepBack(z);
  vec3 col = uColC * 0.003 + lit * 0.012 + flash;
  vec3 at = vDir + uEye;
  col += pal(uHue) * 0.022 * uSignLit * uLight.z * uClock.z * spillAt(abs(uHead.z - at.z)) * exp(-sq((at.y - uHead.y) * 0.10) - sq((at.z - uHead.z) * 0.05));
  vec2 e = vHalf - abs(vP);
  col += lit * 0.05 * exp(-max(min(e.x, e.y), 0.0) * 3.0);
  if (vLogo.y > 0.0) {
    vec2 p = vP / vLogo.y + vec2(vLogo.x, 0.0);
    vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
    float in_ = step(0.0, uv.y) * step(uv.y, 1.0) * (vHalf.x < 0.5 * vLogo.y ? step(abs(p.x - vLogo.x), 0.215) : 1.0);   // a narrow board has one letter: not its neighbours
    float d = (texture2D(uSdf, clamp(uv, 0.001, 0.999)).r - 0.5) * 0.25;
    float px = fwidth(p.x) + 1e-4;
    float glass = 1.0 - smoothstep(-px, px, d);
    col += uColB * 0.018 * glass * in_ * uLight.w * mix(0.3, 1.0, uClock.z);   // glass with no light in it
    col += lit * in_ * (glass * (0.22 + 0.5 * exp(min(d, 0.0) * 55.0)) + 0.16 * exp(-max(d, 0.0) * 32.0));
  }
  vec3 dir = vDir / max(length(vDir), 1e-4);
  gl_FragColor = vec4(mix(hazeCol(vec3(dir.x, max(dir.y, 0.0), dir.z)), col, vFog), 1.0);
}
`;

// The street's tubes, its marquee bulbs, and the cables between the poles.
const LINE_VS = /* glsl */ `
attribute vec2 corner;
attribute vec3 aA, aB;   // x, y over the ground, z from the anchor
attribute vec4 aU;       // units along it at a and at b, its hue, which kind (0 tube, 1 bulbs, 2 cable)
attribute vec3 aSign;    // the anchor, the sign's id, its side
varying vec3 vCol;
varying vec2 vU;
varying float vKind, vZa, vZb;
void main() {
  float z0 = wrapZ(aSign.x), kind = aU.w, thin;
  float up = kind < 1.5 ? uStreet.x : uStreet.w;
  vec3 a = vec3(aA.x, FLOOR_Y + aA.y, z0 + aA.z), b = vec3(aB.x, FLOOR_Y + aB.y, z0 + aB.z);
  if (kind > 1.5) {
    a.y -= 8.2 * (1.0 - up); b.y -= 8.2 * (1.0 - up);
    float xa = roadX(z0), xb = roadX(z0 - POLE_GAP);
    a.x += mix(xa, xb, -aA.z / POLE_GAP); b.x += mix(xa, xb, -aB.z / POLE_GAP);
  }
  float dist = length(0.5 * (a + b) - uEye);
  bool seen = caps(corner, projectionMatrix * viewMatrix * vec4(a, 1.0), projectionMatrix * viewMatrix * vec4(b, 1.0), kind > 1.5 ? 0.035 : kind > 0.5 ? 0.17 : 0.075, kind > 1.5 ? 4.0 : 5.0, thin);
  float lap = lapOf(aSign.x), hit = kind < 1.5 ? struck(aSign.y) : 0.0;
  // glass with nothing in it still shows, a little
  float light = kind < 1.5 ? signOn(aSign.y, aSign.z, z0, lap) + (aSign.y > 999.5 && mod(lap, 2.0) > 0.5 ? 0.0 : 0.035 * uStreet.x * uStreet.x * uLight.w * spillAt(max(uHead.z - z0, 0.0))) : 1.0;
  vCol = mix(neon(aU.z + (kind < 1.5 ? 0.21 * lap : 0.0)), vec3(1.0), 0.8 * hit) * light * thin * exp(-max(dist - 14.0, 0.0) * 0.0050) * smoothstep(1.0, 5.0, dist);
  vU = aU.xy; vKind = kind; vZa = a.z; vZb = b.z;
  if (!seen || up < 0.002 || light < 0.002 || min(a.y, b.y) < FLOOR_Y) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}
`;
const LINE_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vU;
varying float vKind, vZa, vZb;
void main() {
  vec2 at = capsAt();
  float back = keepBack(min(vZa, vZb));
  float u = mix(vU.x, vU.y, at.x);
  float core = clamp(vHw + 0.5 - at.y, 0.0, 1.0);
  float h = max(1.0 - at.y / (vHw * (vKind > 1.5 ? 4.0 : 5.0)), 0.0);
  h = h * h * h;
  vec3 c;
  if (vKind > 1.5) {
    // a cable: next to nothing, until a kick's light runs along it towards the sign from far down the road
    float z = mix(vZa, vZb, at.x);
    float pulse = energyAt(clamp((z + 95.0) * 0.85, 0.0, 94.0)) * smoothstep(-60.0, -18.0, z);
    vec3 toS = mix(uColB, vec3(1.0), 0.6) * uStrike.w * 0.12;
    c = (vCol * 0.06 + toS) * core + (mix(vCol, vec3(1.0), 0.35) * core * 1.5 + vCol * h * 0.5) * pulse * spillAt(max(-z, 0.0)) * uClock.z;
    c *= 1.0 - 0.9 * uAway.x;   // from above they would lie across the picture
  } else {
    // a marquee's bulbs run round it on the beat
    float on = 1.0;
    if (vKind > 0.5) {
      float b = u / 0.62;
      float r = length(vec2((fract(b) - 0.5) * 0.62, at.y / vHw * 0.085));
      float run = 0.30 + 1.3 * step(mod(floor(b) - floor(uClock.x * 2.0), 3.0), 0.5);
      core = (1.0 - smoothstep(0.060, 0.085, r)) * min(1.0, vHw * 0.7) + 0.25 * (1.0 - min(1.0, vHw * 0.7)) * core;
      h = exp(-r * r * 40.0) * 0.8;
      on = run;
    }
    c = (mix(vCol, vec3(max(vCol.r, max(vCol.g, vCol.b))), 0.35) * core * 1.25 + vCol * h * 0.42) * on * back;
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

// Lightning, as capsules rebuilt each frame on the CPU
const BOLT_VS = /* glsl */ `
attribute vec2 corner;
attribute vec4 aA, aB;   // the ends in the world; w: how wide, how bright
varying float vGain;
void main() {
  float thin;
  bool seen = caps(corner, projectionMatrix * viewMatrix * vec4(aA.xyz, 1.0), projectionMatrix * viewMatrix * vec4(aB.xyz, 1.0), aA.w, 9.0, thin);
  vGain = aB.w * uLight.w;
  if (!seen || vGain < 0.002) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}
`;
const BOLT_FS = /* glsl */ `
varying float vGain;
void main() {
  float d = capsAt().y;
  float core = clamp(vHw + 0.5 - d, 0.0, 1.0), h = max(1.0 - d / (vHw * 9.0), 0.0);
  float live = min(vGain, 1.0);
  gl_FragColor = vec4((mix(uColB, vec3(1.0), live) * core * 3.0 * live + mix(uColB, vec3(1.0), 0.35) * h * h * h * 0.9) * vGain, 1.0);
}
`;

// What lights a drop of rain, a splash, a grain of dust at w
const AIR = /* glsl */ `
vec3 airLight(vec3 w, float r) {
  vec3 dh = (w - uHead) / max(uHeadScale, 0.3);
  vec3 c = pal(uHue + 0.1 * r) * exp(-dot(dh * vec3(0.7, 1.0, 1.0), dh * vec3(0.7, 1.0, 1.0)) * 0.03) * 1.6 * uLight.z * uSignLit * uClock.z;
  c += mix(uColB, uColA, r) * 0.10 * uLight.w * mix(0.3, 1.0, uClock.z);
  float d = max(uHead.z - w.z, 0.0);
  vec3 n = neon(0.06 + 0.62 * fract(r * 7.0));
  n = mix(vec3(dot(n, vec3(0.3, 0.5, 0.2))), n, 1.7);
  c = mix(c, max(n, 0.0) * (0.45 + 0.75 * exp(-max(11.0 - abs(w.x), 0.0) * 0.18)) * (0.7 + 0.9 * energyAt(d * 0.42)) * uClock.z * spillAt(d), 0.85 * uNeon);
  c += mix(uColB, vec3(1.0), 0.6) * uStrike.w * 0.55 * uLight.w;
  return c;
}
`;

const RAIN_VS = /* glsl */ `
uniform vec4 uFall;      // how far the rain has fallen, its velocity (x, y, z) in units a second
uniform float uShutter;
attribute vec2 corner;
attribute vec4 aRand;
varying vec3 vCol;
varying float vT;
void main() {
  const vec3 BOX = vec3(${RAIN.map(function (x) { return x.toFixed(1); }).join(', ')});
  float speed = 0.8 + 0.1 * floor(4.999 * aRand.w);
  float y = mod(aRand.y * BOX.y - uFall.x * speed, BOX.y);
  vec3 w = vec3(aRand.x * BOX.x + uFall.y / min(uFall.z, -1.0) * (y - 8.0), FLOOR_Y + y, 0.0);
  w.x = uEye.x + mod(w.x - uEye.x + 0.5 * BOX.x, BOX.x) - 0.5 * BOX.x;
  float ahead = uEye.z + 1.0;
  w.z = ahead - mod(ahead - (aRand.z * BOX.z * 4.0 - uPath.y), BOX.z);
  vec3 v = vec3(uFall.y, uFall.z * speed, uFall.w) * uShutter * (0.7 + 0.6 * aRand.w);
  float thin, dist = length(w - uEye);
  bool on = aRand.w * 0.999 < uWeather.x;
  bool seen = caps(corner, projectionMatrix * viewMatrix * vec4(w, 1.0), projectionMatrix * viewMatrix * vec4(w - v, 1.0), 0.016 + 0.012 * aRand.w, 1.6, thin);
  float fade = smoothstep(0.8, 4.0, dist) * (1.0 - smoothstep(BOX.z - 20.0, BOX.z - 4.0, ahead - w.z)) * smoothstep(0.0, 1.0, BOX.y - y);
  vCol = airLight(w, fract(aRand.w * 37.0)) * thin * fade * 0.42;
  vT = corner.x;
  if (!seen || !on || fade <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}
`;
const RAIN_FS = /* glsl */ `
varying vec3 vCol;
varying float vT;
void main() {
  vec2 at = capsAt();
  float a = clamp(vHw * 1.2 + 0.5 - at.y, 0.0, 1.0);
  gl_FragColor = vec4(vCol * a * (1.0 - 0.8 * at.x), 1.0);   // brightest where the drop is now
}
`;

// Points: dust in dry air, splashes on the ground, drips off the sign, sparks where a tube catches or lightning lands
const POINT_VS = /* glsl */ `
uniform float uSize, uRainT;
uniform mat4 uSignM;
uniform vec4 uSparkAt[4];  // where, how long ago (seconds)
uniform vec4 uSparkHow[4]; // how hard, its hue, how many, how wide
attribute vec4 aRand;
attribute vec3 aKind;    // 0 dust, 1 splash, 2 drip, 3 spark; for a drip the place on the sign, for a spark its burst
varying vec3 vCol;
varying float vSoft, vShape;
void main() {
  vec3 p = position;
  float size = 1.0, kind = aKind.x;
  vec3 col = vec3(0.0);
  vShape = 0.0;
  if (kind < 0.5) {
    p.z = mod(p.z - uPath.y, ${DUST_DEPTH.toFixed(1)}) - ${(DUST_DEPTH - 14).toFixed(1)};
    p.x += uHead.x + sin(uTime * 0.13 + aRand.x * 6.28) * 0.5;
    p.y += sin(uTime * 0.11 + aRand.y * 6.28) * 0.3;
    vec3 dh = p - uHead;
    float lit = ${DUST_AMBIENT.toFixed(1)} * uLight.w + ${DUST_NEON.toFixed(1)} * exp(-dot(dh, dh) * 0.03) * uLight.z * uSignLit;   // dustAt()
    float tw = 0.75 + 0.25 * sin(uTime * (0.7 + aRand.z * 2.0) + aRand.w * 30.0) + 0.5 * uHigh * aRand.z;
    float fade = (1.0 - smoothstep(${(DUST_DEPTH - 24).toFixed(1)}, ${(DUST_DEPTH - 14).toFixed(1)}, -p.z)) * (1.0 - smoothstep(9.0, 13.5, p.z)) * smoothstep(0.0, 0.6, p.y - FLOOR_Y);
    size = 0.35 + aRand.w;
    col = mix(uColB, uColA, aRand.z) * lit * tw * fade * 0.9 * (1.0 - 0.85 * uWeather.x) * uClock.z;
  } else if (kind < 1.5) {
    // a drop hits: a small crown, gone in a moment, then another somewhere else
    float clock = uRainT * (0.9 + 0.6 * aRand.w) + aRand.z * 13.0, age = fract(clock) * 3.2, n = floor(clock);
    vec2 r = vec2(hash11(n + aRand.x * 311.0), hash11(n + aRand.y * 173.0));
    p = vec3(uEye.x + (r.x - 0.5) * 30.0, FLOOR_Y + 0.05 + 0.12 * age, uEye.z - 2.0 - 26.0 * r.y);
    size = 0.7 + 1.1 * age;
    vShape = 1.0;
    col = airLight(p, aRand.w) * step(age, 1.0) * (1.0 - age) * step(aRand.w, uWeather.x) * 0.9;
  } else if (kind < 2.5) {
    // water runs off the sign's lower edges, bright with its light
    float clock = uTime * (0.5 + 0.5 * aRand.w) + aRand.z * 7.0, t = fract(clock) / (0.5 + 0.5 * aRand.w);
    vec3 from = (uSignM * vec4(position, 1.0)).xyz;
    p = from - vec3(0.0, 4.9 * t * t, 0.0);
    size = 0.8 * uHeadScale;
    col = mix(pal(uHue), vec3(1.0), 0.25) * step(FLOOR_Y, p.y) * step(hash11(floor(clock) + aRand.x * 57.0), 0.12 + 0.8 * uWeather.x) * uLight.z * uSignLit * uClock.z * 0.7;
  } else {
    int k = int(aKind.y);
    vec4 at = uSparkAt[k], how = uSparkHow[k];
    float age = at.w * (0.7 + 0.6 * aRand.w), a = aRand.x * TAU, z = aRand.y * 1.7 - 0.7;
    vec3 v = vec3(cos(a) * sqrt(max(1.0 - z * z, 0.0)), z, sin(a) * sqrt(max(1.0 - z * z, 0.0))) * how.x * (0.25 + 0.75 * aRand.z);
    float drag = (1.0 - exp(-1.6 * age)) / 1.6;
    p = at.xyz + vec3((aRand.x - 0.5) * how.w, 0.0, 0.0) + v * drag - vec3(0.0, 4.2 * age * age, 0.0);
    if (p.y < FLOOR_Y) p.y = FLOOR_Y + 0.35 * abs(fract((FLOOR_Y - p.y) * 0.35) - 0.5) * exp(-age);
    size = 0.8 + 0.5 * aRand.w;
    col = mix(neon(how.y), vec3(1.0), 0.6 * exp(-2.0 * age)) * exp(-2.6 * age) * step(aRand.w, how.z) * 2.2 * uLight.w;
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float z = max(-mv.z, 0.1);
  float px = uSize * size / z;
  float sz = clamp(px, 1.5, 70.0);
  gl_PointSize = sz;
  vSoft = kind < 0.5 ? smoothstep(6.0, 24.0, sz) : 0.0;
  float energy = min(1.0, (px * px) / (sz * sz) + 0.02);
  vCol = col * mix(1.0, 0.12, vSoft) * energy * smoothstep(0.6, 2.5, z);
  if (dot(vCol, vec3(1.0)) < 1e-3) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}
`;
const POINT_FS = /* glsl */ `
varying vec3 vCol;
varying float vSoft, vShape;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float dot_ = exp(-r * r * 5.0);
  float disc = (1.0 - smoothstep(0.8, 1.0, r)) * (0.7 + 0.3 * smoothstep(0.5, 0.95, r));
  // a crown: the upper half of a flat ring
  float crown = exp(-sq((length(d * vec2(1.0, 1.7)) - 0.30) * 11.0)) * step(d.y, 0.05);
  gl_FragColor = vec4(vCol * mix(mix(dot_, disc, vSoft), crown, vShape), 1.0);
}
`;

// Over the picture: the far rain as falling sheets, lit where the sign, the horizon and the lightning are; the white of the
// strike that lands on the sign; and before them the bank of fog that swallows it (alpha: how much of the picture it hides).
const VEIL_FS = /* glsl */ `
uniform float uRainT, uBang;
uniform vec2 uFog;       // where the bank is on its way across (Look.fog), how far the wind has taken what is in it
varying vec2 vUv;
float sheet(vec2 p, float cols, float t) {
  p.x += p.y * uSeen.w;
  float c = floor(p.x * cols), h = hash11(c + cols);
  float y = p.y * (1.6 + h) + t * (1.4 + 0.9 * h) + h * 37.0;
  float r = hash21(vec2(c, floor(y))), f = fract(y);
  float x = abs(fract(p.x * cols) - 0.5);
  return step(1.0 - 0.45 * uWeather.x, r) * smoothstep(0.0, 0.5, f) * (1.0 - smoothstep(0.5, 0.62, f)) * (1.0 - smoothstep(0.08, 0.30, x)) * (0.4 + 0.6 * h);
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uPx) / uPx.y;
  vec3 col = vec3(0.0);
  if (uWeather.x > 0.01) {
    float s = sheet(p, 70.0, uRainT * 1.0) * 0.8 + sheet(p + 3.1, 120.0, uRainT * 0.75) * 0.6;
    vec2 e = p - uSeen.xy;
    vec3 light = pal(uHue) * 0.10 * exp(-dot(e, e) * 5.0) * uLight.z * uSignLit * uClock.z;
    light += mix(uColB, uColA, 0.3) * 0.022 * exp(-sq((p.y - uSeen.z) * 3.0)) * uLight.w * mix(0.3, 1.0, uClock.z);
    light += neon(0.35 + 0.35 * sin(p.x * 3.0)) * 0.05 * uNeon * uClock.z * exp(-sq((p.y - uSeen.z) * 2.2)) * spillAt(20.0);
    light += mix(uColB, vec3(1.0), 0.6) * uStrike.w * 0.09 * uLight.w;
    col += light * s * (1.0 - smoothstep(0.7, 1.3, uSeen.z));   // sheets are for a level look, not for one down at the water
  }
  vec2 b = p - uSeen.xy;
  col += mix(uColA, vec3(1.0), 0.6) * uBang * (0.55 + 1.6 * exp(-dot(b, b) * 2.5)) * uLight.w;
  float hide = 0.0;
  if (uFog.x > 0.001) {
    // three sheets of it one behind the other, the near ones larger and faster; low over the ground, torn at the top and at
    // its front, which comes from the left
    float w = uFog.y, body = 0.0, rag = 0.0;
    for (int i = 0; i < 3; i++) {
      float k = float(i), sc = 2.4 - 0.6 * k;
      vec2 q = vec2(p.x * sc - w * (0.55 + 0.35 * k) + 7.0 * k, (p.y - uSeen.z) * sc * 1.7 - 0.06 * w + 3.0 * k);
      float n = fbm(q + 0.35 * vnoise(q * 1.3 + 5.0));
      body += n * (0.5 - 0.13 * k); rag += (n - 0.47) * (0.5 - 0.13 * k);
    }
    float x = p.x * uPx.y / uPx.x + 0.5 + 0.45 * rag;                                        // fogAt()
    float front = smoothstep(0.0, 1.0, (min(uFog.x, 1.0) * 1.6 - x) / 0.6), end = smoothstep(0.0, 1.0, (max(uFog.x - 1.0, 0.0) * 1.6 - x) / 0.6);
    float high = (1.0 - smoothstep(0.16, 0.50, p.y - uSeen.z - 0.9 * rag)) * smoothstep(-0.60, -0.12, p.y - uSeen.z + 0.3 * rag);
    hide = front * (1.0 - end) * high;
    // the sign is somewhere in it: its light, and no letters
    vec2 e = b / max(uSeenBy.xy * vec2(0.95, 2.2), 0.02);
    float ee = dot(e, e), in_ = 1.0 / (1.0 + ee * ee * 0.8), about = exp(-dot(b, b) * 5.0);
    vec3 fog = (neon(uHue) * (0.20 * in_ + 0.09 * about) * (0.8 + 0.5 * energyAt(0.0)) * uLight.z * uSignLit
      + mix(uColC, uColB, 0.5) * 0.05 * uLight.w) * (0.25 + 1.6 * body) * mix(0.3, 1.0, uClock.z);
    col = col * (1.0 - hide) + fog * hide;
  }
  gl_FragColor = vec4(col, hide);
}
`;

// ---------------------------------------------------------------------------
// Geometry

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

/** The outline cut into pieces no longer than `max`: smoke bends them. */
function pieces(segs: Seg[], max: number): Seg[] {
  const out: Seg[] = [];
  segs.forEach(function (s) {
    const n = Math.max(1, Math.ceil(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / max));
    for (let i = 0; i < n; i++) {
      out.push(Object.assign({}, s, { a: lerp2(s.a, s.b, i / n), b: lerp2(s.a, s.b, (i + 1) / n), ua: lerp(s.ua, s.ub, i / n), ub: lerp(s.ua, s.ub, (i + 1) / n) }));
    }
  });
  return out;
}

const QUAD = new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), SHEET = new Float32Array([-1, -1, -1, 1, 1, -1, 1, 1]);
/** `count` copies of a quad, each with its own values of the attributes named (their arrays are filled by `fill`). */
function instanced(corner: Float32Array, sizes: { [name: string]: number }, count: number, fill: (i: number, put: { [name: string]: number[] }) => void): THREE.InstancedBufferGeometry {
  const put: { [name: string]: number[] } = {};
  Object.keys(sizes).forEach(function (k) { put[k] = []; });
  for (let i = 0; i < count; i++) fill(i, put);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  Object.keys(sizes).forEach(function (k) { g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(put[k]), sizes[k])); });
  g.instanceCount = count;
  return g;
}

interface Box { at: [number, number, number, number]; size: [number, number, number, number] }
interface Line { a: [number, number, number]; b: [number, number, number]; u: [number, number, number, number]; sign: [number, number, number] }
interface Face { at: [number, number, number, number]; face: [number, number, number, number]; sign: [number, number, number, number] }
/** A sign of the street the lightning can jump to. */
export interface Mark { id: number; side: number; anchor: number; x: number; y: number }

/**
 * The street, LEN units of it, the same every time: houses shoulder to shoulder on both sides, and on them the sign's
 * giant copies. Boards that stand out from the walls, turned to the road; blades with the letters one over the other;
 * small signs at the shop fronts; and the biggest ones, on steel right across the road, over our heads. And the
 * roadside of the open road: poles with their cables, and bollards.
 */
function street(segs: Seg[]): { boxes: Box[]; lines: Line[]; faces: Face[]; marks: Mark[] } {
  const boxes: Box[] = [], lines: Line[] = [], faces: Face[] = [], all: Mark[] = [];
  let seed = 20261;
  const r = function (): number { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let count = 0, id = 0, cross = 0;   // cross: 1 for what makes way for a crossroads every second time round (1000 on its number)
  const next = function (): number { id = ++count + 1000 * cross; return id; };
  // the four places of the palette a sign can have: never two neighbours the same
  const HUES = [0.02, 0.33, 0.18, 0.60, 0.33, 0.08, 0.50];
  const hueOf = function (n: number): number { return HUES[((n % HUES.length) + HUES.length) % HUES.length]; };
  /** The outline of the logo (or of one letter of it, about its middle) at (x, y), scaled k, turned by yaw to the road. */
  const tubes = function (letter: number, x: number, y: number, z: number, k: number, yaw: number, hue: number, sign: [number, number, number]): void {
    const cx = letter < 0 ? 0 : LETTER_CENTERS[letter], cs = Math.cos(yaw), sn = Math.sin(yaw), out = 0.08;
    segs.forEach(function (s) {
      if (letter >= 0 && s.li !== letter) return;
      const p = function (v: V2): [number, number, number] { const l = (v[0] - cx) * k; return [x + cs * l + sn * out, y + v[1] * k, z - sn * l + cs * out]; };
      lines.push({ a: p(s.a), b: p(s.b), u: [s.ua * s.len * k, s.ub * s.len * k, hue, 0], sign });
    });
  };
  /** A closed line through points of a board's plane, as a tube (kind 0) or as marquee bulbs (1). */
  const shape = function (pts: V2[], closed: boolean, x: number, y: number, z: number, yaw: number, hue: number, kind: number, sign: [number, number, number]): void {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), out = 0.08;
    let u = 0;
    for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const p = function (v: V2): [number, number, number] { return [x + cs * v[0] + sn * out, y + v[1], z - sn * v[0] + cs * out]; };
      lines.push({ a: p(a), b: p(b), u: [u, u + l, hue, kind], sign });
      u += l;
    }
  };
  const rect = function (w: number, h: number): V2[] { return [[-w, -h], [w, -h], [w, h], [-w, h]]; };
  for (let sd = 0; sd < 2; sd++) {
    const side = sd ? 1 : -1;
    let z = 0, n = 0;
    while (z < LEN - 0.5) {
      cross = z > 108 && z < 126 ? 1 : 0;
      const w = z > LEN - 16 ? LEN - z : 7.5 + 6 * r(), front = 13 + 1.2 * r(), h = 12 + 26 * r() * r(), anchor = z + w / 2;
      boxes.push({ at: [side * (front + 7), anchor, 0, 0], size: [14, h, w - 0.25, r() + 2 * cross] });
      if (n % 2 === 0) boxes.push({ at: [side * (front + 25), anchor, 0, 0], size: [16, h + 14 + 26 * r(), w + 5, r() + 2 * cross] });   // a taller one behind
      const hue = hueOf(n + sd * 3), what = (n + sd) % 3;
      if (what === 0) {
        // a blade: the five letters one over the other, a marquee round them
        const k = 0.82 + 0.35 * r(), pitch = 2.45 * k, x = side * (front - 1.35 * k), y0 = 4.9 + 2 * r(), sign: [number, number, number] = [anchor - w * 0.32, next(), side];
        for (let l = 0; l < 5; l++) {
          const y = y0 + pitch * (4 - l + 0.5);
          faces.push({ at: [x, y, 0, 0], face: [1.12 * k, pitch / 2, LETTER_CENTERS[l] / 5, 5 * k], sign: [sign[0], id, side, hue] });
          tubes(l, x, y, 0, k, 0, hue, sign);
        }
        shape(rect(1.32 * k, pitch * 2.5 + 0.22 * k), true, x, y0 + pitch * 2.5, 0, 0, hueOf(n + 4), 1, sign);
        all.push({ id, side, anchor: sign[0], x, y: y0 + pitch * 2.5 });
      } else if (what === 1) {
        // a board that stands out from the wall, turned to the road
        const k = 0.92 + 0.3 * r(), yaw = -side * (1.06 + 0.14 * r()), x = side * (front - 5.4 * k * Math.cos(yaw)), y = 7.5 + 5 * r(), sign: [number, number, number] = [anchor, next(), side];
        faces.push({ at: [x, y, 0, yaw], face: [5.5 * k, 1.5 * k, 0, 5 * k], sign: [anchor, id, side, hue] });
        tubes(-1, x, y, 0, k, yaw, hue, sign);
        shape(rect(5.5 * k, 1.5 * k), true, x, y, 0, yaw, hueOf(n + 2), n % 2, sign);
        all.push({ id, side, anchor, x, y });
      } else {
        // a big one on the roof, facing us
        const k = 1.5 + 0.7 * r(), x = side * (front + 4.6 * k), y = h + 1.9 * k, sign: [number, number, number] = [anchor + w * 0.3, next(), side];
        tubes(-1, x, y, 0, k, 0, hue, sign);
        faces.push({ at: [x, y, 0, 0], face: [5.3 * k, 1.3 * k, 0, 5 * k], sign: [sign[0], id, side, hue] });
        all.push({ id, side, anchor: sign[0], x, y });
      }
      // low, over the pavement: a small sign with a mark of its own
      const sx = side * (front - 1.25), sy = 3.9 + 0.8 * r(), sh = hueOf(n * 3 + 1 + sd), sign: [number, number, number] = [anchor + w * 0.22, next(), side];
      faces.push({ at: [sx, sy, 0, 0], face: [1.05, 0.72, 0, 0], sign: [sign[0], id, side, sh] });
      shape(rect(1.02, 0.69), true, sx, sy, 0, 0, sh, 0, sign);
      const m = Math.floor(r() * 5);
      if (m === 0) for (let c = 0; c < 3; c++) shape([[side * (0.1 - 0.4 * c + 0.3), 0.35], [side * (0.4 - 0.4 * c + 0.3), 0], [side * (0.1 - 0.4 * c + 0.3), -0.35]], false, sx, sy, 0, 0, sh + 0.2, 0, sign);
      else if (m === 1) shape(Array.from({ length: 14 }, function (_, i): V2 { return [0.42 * Math.cos(i / 14 * TAU), 0.42 * Math.sin(i / 14 * TAU)]; }), true, sx, sy, 0, 0, sh + 0.2, 0, sign);
      else if (m === 2) shape([[-0.75, -0.2], [-0.45, 0.25], [-0.15, -0.2], [0.15, 0.25], [0.45, -0.2], [0.75, 0.25]], false, sx, sy, 0, 0, sh + 0.2, 0, sign);
      else if (m === 3) for (let c = 0; c < 4; c++) shape([[-0.6 + 0.4 * c, -0.4], [-0.6 + 0.4 * c, -0.4 + 0.2 + 0.18 * ((c * 7) % 4)]], false, sx, sy, 0, 0, sh + 0.2, 0, sign);
      else shape([[-0.45, -0.38], [0.45, -0.38], [0, 0.42]], true, sx, sy, 0, 0, sh + 0.2, 0, sign);
      z += w;
      n++;
    }
  }
  cross = 0;
  // right across the road, over our heads: arches with a letter each, that spell the name as we fly under them, then the
  // whole of it
  for (let g = 0; g < 6; g++) {
    const letter = g < 5 ? g : -1, k = letter < 0 ? 2.1 : 2.7, y = letter < 0 ? 16.2 : 16.6, anchor = 226 - g * 40, hue = hueOf(g * 2 + 1), sign: [number, number, number] = [anchor, next(), g % 2 ? 1 : -1];
    const w = letter < 0 ? 5.35 * k : 1.35 * k, h = 1.3 * k;
    tubes(letter, 0, y, 0, k, 0, hue, sign);
    faces.push({ at: [0, y, -0.1, 0], face: [w, h, letter < 0 ? 0 : LETTER_CENTERS[letter] / 5, 5 * k], sign: [anchor, id, sign[2], hue] });
    shape(rect(w, h), true, 0, y, 0, 0, hueOf(g * 2 + 3), 1, sign);
    [-1, 1].forEach(function (s) { boxes.push({ at: [s * 11.9, anchor, 0, 3], size: [0.45, y + h + 0.3, 0.45, 0.5] }); });
    [-1, 1].forEach(function (s) { boxes.push({ at: [0, anchor - 0.5, y + s * (h + 0.15), 3], size: [23.8, 0.24, 0.24, 0.5] }); });
  }
  // the roadside of the open road
  for (let i = 0; i < LEN / POLE_GAP; i++) for (let sd = 0; sd < 2; sd++) {
    const side = sd ? 1 : -1, x = side * 19, anchor = i * POLE_GAP + sd * POLE_GAP / 2;
    for (let c = 0; c < 4; c++) {   // its cables, from insulator to insulator (the poles: POLES)
      const cx = x + [-0.60, 0.60, -0.31, 0.31][c], cy = [7.60, 7.60, 6.16, 6.16][c], N = 8;
      const at = function (t: number): [number, number, number] { return [cx, cy - (1.0 + 0.25 * c) * 4 * t * (1 - t), -t * POLE_GAP]; };
      for (let j = 0; j < N; j++) lines.push({ a: at(j / N), b: at((j + 1) / N), u: [0, 0, 0.12 + 0.11 * c, 2], sign: [anchor, 0, side] });
    }
  }
  for (let i = 0; i < LEN / BOLLARD_GAP; i++) [-7, 7].forEach(function (x) {
    boxes.push({ at: [x, i * BOLLARD_GAP, 0, 2], size: [0.07, 0.8, 0.07, i % 2] });
  });
  return { boxes, lines, faces, marks: all.filter(function (m) { return m.id < 1000; }) };   // the lightning keeps to those that are always there
}

/** A car at the kerb: its middle, its place on the belt, how it is turned, whether it is covered, a number of its own. */
interface Parked { x: number; anchor: number; turn: number; cover: boolean; look: number }
/** Half a car: its width, its length, its height. */
const CAR = [1.45, 3.7, 2.0];
/** The cars, on both sides of the street: none on the crossing (every 120 units) nor where the crossroads come. Those on
 *  the right look down the street as we do, those on the left at us. */
export function parked(): Parked[] {
  const out: Parked[] = [];
  let seed = 4021;
  const r = function (): number { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const side of [-1, 1]) for (const [from, to] of [[11.5, 104], [131, 236]]) {
    for (let z = from + 4 * r(); z < to; z += 8.4 + 1.6 * r() + (r() < 0.22 ? 6 : 0)) {
      out.push({ x: side * (9.75 + 0.2 * r()), anchor: z, turn: (side > 0 ? 0 : Math.PI) + 0.05 * (r() - 0.5), cover: out.length % 4 === 2, look: r() });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------

/** Where the camera stands (from the sign's place on the road), what it looks at, how wide it sees. */
interface Rig { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number }
const RIGS: { [name: string]: Rig[] } = {
  // The trail leans to the side the camera stands on (update()), so it sweeps away beside the sign, not behind it
  groove: [
    { x: 9.4, y: 2.6, z: 24.5, lx: 1.6, ly: 1.5, lz: -6.0, fov: 43 },    // from the right
    { x: -9.6, y: 1.0, z: 23.5, lx: -2.0, ly: 1.7, lz: -6.0, fov: 43 },  // from the left, lower
    { x: 8.0, y: -1.3, z: 23.0, lx: 2.6, ly: 1.9, lz: -6.0, fov: 44 },    // down by the wet road
    { x: -7.0, y: 8.6, z: 25.0, lx: -1.6, ly: -0.2, lz: -8.0, fov: 43 },  // high, over the river of copies
  ],
  peak: [
    { x: 0.0, y: 0.6, z: 18.6, lx: 0.0, ly: 3.5, lz: -6.0, fov: 60 },    // down the middle
    { x: -5.0, y: -0.9, z: 17.4, lx: 2.0, ly: 4.0, lz: -8.0, fov: 62 },  // low along the left pavement
    { x: 1.6, y: 7.4, z: 19.4, lx: -0.5, ly: 3.0, lz: -10.0, fov: 60 },  // high between the signs
    { x: 5.4, y: -1.5, z: 16.4, lx: -2.0, ly: 4.6, lz: -7.0, fov: 64 },  // nearly on the ground, from the right
  ],
};
function mixRig(a: Rig, b: Rig, t: number, o: Rig): Rig {
  o.x = lerp(a.x, b.x, t); o.y = lerp(a.y, b.y, t); o.z = lerp(a.z, b.z, t);
  o.lx = lerp(a.lx, b.lx, t); o.ly = lerp(a.ly, b.ly, t); o.lz = lerp(a.lz, b.lz, t); o.fov = lerp(a.fov, b.fov, t);
  return o;
}
const STILL: Rig = { x: 1.6, y: -1.2, z: 31, lx: 0.2, ly: 0.7, lz: -2, fov: 38 };      // the intro begins here, and the outro ends
const CLOSER: Rig = { x: 3.0, y: -0.6, z: 26, lx: 0.4, ly: 1.2, lz: -3, fov: 39 };
const UNDER: Rig = { x: 0, y: -1.75, z: 11.2, lx: 0, ly: 2.9, lz: -2, fov: 50 };        // the build ends here, looking up at the storm
const HIT: Rig = { x: 0, y: -0.9, z: 12.8, lx: 0, ly: 3.9, lz: -6, fov: 58 };           // the drop: the sign as wide as the screen
/** The camera a chapter asks for, as a pure function of the story, the phrase and the music's beats, and of how far a long
 *  breakdown is over the drowned street and before the far shore. */
function rigFor(s: Readonly<Story>, variant: number, beats: number, over: number, shore: number, o: Rig): Rig {
  const p = c01(s.p), v = mod(variant, 4);
  if (s.chapter === 'intro') return mixRig(STILL, CLOSER, ease(p), o);
  if (s.chapter === 'breakdown' || s.chapter === 'build') {
    // a slow journey round the sign that takes minutes to come back: down by the water, where it and its mirror image fill
    // the middle of the picture, then high over it, where the old signs on the bottom show; out into the night, then close
    const a = (s.drops > 0 ? 0.30 : 0.46) * Math.sin(TAU * beats / 96), up = 0.5 + 0.5 * Math.sin(TAU * beats / 152 + 0.6), high = up * up * (3 - 2 * up), far = 23.5 - 4.0 * Math.sin(TAU * beats / 208 + 0.4);
    o.x = far * Math.sin(a); o.z = far * Math.cos(a); o.y = -1.3 + 8.6 * high; o.lx = 3.4 * Math.sin(TAU * beats / 128 + 2.2); o.ly = -0.6 - 1.2 * high; o.lz = -2; o.fov = 42;
    const again = s.drops > 0, t = TAU * s.beatsIn;
    // a long breakdown's other places. Over the drowned street: from high above, or once the street stands from just under its
    // arches. Before the far shore: far out and low; where the street hides that, from the foot of its houses up at the sky
    if (over > 0) mixRig(o, again ? { x: 3 * Math.sin(t / 160 + 0.4), y: 9.4, z: 11, lx: 0, ly: -2.6, lz: -2, fov: 52 } : { x: 5 * Math.sin(t / 160 + 0.4), y: 24, z: 13, lx: 1.5 * Math.sin(t / 128), ly: -1, lz: -3, fov: 46 }, over, o);
    if (shore > 0) mixRig(o, again ? { x: 4 * Math.sin(t / 128), y: -1.6, z: 13, lx: 0, ly: 4.2, lz: -4, fov: 56 } : { x: 11 * Math.sin(t / 160 - 0.31), y: -1.0, z: 31, lx: 0, ly: 1.9, lz: -2, fov: 44 }, shore, o);
    return s.chapter === 'build' ? mixRig(o, UNDER, ease(p), o) : o;
  }
  if (s.chapter === 'drop') return mixRig(HIT, RIGS.peak[0], ease((s.beatsIn - 1.5) / 13), o);
  if (s.chapter === 'peak') return Object.assign(o, RIGS.peak[v]);
  if (s.chapter === 'outro') return mixRig(s.drops > 0 ? RIGS.peak[0] : RIGS.groove[0], STILL, ease(p / 0.85), o);
  Object.assign(o, RIGS.groove[v]);
  if (s.drops > 0) o.x *= 0.7;   // between the houses
  return o;
}

/** A bolt under way. from / to: in the world; mark: the sign it lands on. */
interface Bolt { age: number; seed: number; gain: number; wide: number; rise: number; width: number; on: Strike['on']; from: THREE.Vector3; to: THREE.Vector3; mark: Mark | null; fromMark: Mark | null }
const BOLTS = 4, BOLT_SEGS = 32, BRANCHES = 5, BRANCH_SEGS = 9;
const MAX_SEGS = BOLTS * (BOLT_SEGS + BRANCHES * BRANCH_SEGS);

/** The poles of the open road, on both its sides: [x from its middle, the place on the belt, whether it has the transformer]. */
const POLES = Array.from({ length: 2 * LEN / POLE_GAP }, function (_, i): [number, number, boolean] {
  const sd = i % 2;
  return [sd ? 19 : -19, (i - sd) / 2 * POLE_GAP + sd * POLE_GAP / 2, i % 5 === 1];
});
/** The things that are drawn alike: where they are now, and the geometries that draw them. */
interface Fleet { at: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute; drawn: THREE.InstancedBufferGeometry[] }
function fleet(most: number): Fleet {
  const at = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4), look = new THREE.InstancedBufferAttribute(new Float32Array(most), 1);
  at.setUsage(THREE.DynamicDrawUsage); look.setUsage(THREE.DynamicDrawUsage);
  return { at, look, drawn: [] };
}

/** One neon sign in the rain, and the street it becomes. */
export class WireEcho extends Base {
  name = 'Neon Echo';
  kind: Kind = 'break';
  bloom = 0.95;
  split = 1;
  camera = persp(40);
  /** It tells its own story; the strike on the drop is its own bang. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance (Frame.exit, Frame.arrive), from and into any chapter. It comes in by STRIKING: out of
   * the dark night its tubes light one by one (in an intro they catch by themselves, and are seen to from the first),
   * then the light spills down its copies, the roadside or the street and the ground to the horizon; on a drop the
   * lightning does it all at once. It leaves by GATHERING: the dark closes in from the horizon and the light runs into
   * the sign, bright on black (light on black: an 'add' hands it over well).
   */
  moves: Moves = {
    arrive: { break: { own: 12, under: 'fade' }, phrase: { own: 6, under: 'fade' }, return: { own: 3, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 6, under: 'fade' } },
  };

  /** The files it is made of, in live/neon-echo/: they are in before its first frame. */
  private stock = new Stock('neon-echo');
  load(): Promise<void> { return this.stock.load(); }
  /** Its hint over another scene (hints.ts). */
  hint!: NeonEchoHint;

  private look: Look = lookFor({ chapter: 'groove', p: 0, beatsIn: 0, beatsLeft: null, toDrop: null, toBreak: null, drops: 0, vocal: 0, source: 'microphone', entered: false, from: null }, {} as Look);
  private want: Look = Object.assign({}, this.look);
  private rig: Rig = Object.assign({}, STILL);
  private was: Chapter | null = null;
  private told: Story = Object.assign({}, STORY_AT_REST);   // Frame.story as it is told here: it does not run back in a loop
  private lastT = 0;
  private hit = 99;                    // beats since the lightning struck the sign on the drop
  private dark = 0;                    // beats the power has been out before a drop

  private uSpill = { value: new THREE.Vector3(SPILL_REST[0], SPILL_REST[1], SPILL_REST[2]) };
  private uLight = { value: new THREE.Vector4(LIGHT_REST[0], LIGHT_REST[1], LIGHT_REST[2], LIGHT_REST[3]) };
  private uHeadGain = { value: 1 };
  private uSunkM = { value: new THREE.Matrix4() };
  private uSunk = { value: 0 };
  private uFog = { value: new THREE.Vector2() };
  private uSeen = { value: new THREE.Vector4() };
  private uSeenBy = { value: new THREE.Vector3(0.1, 0.1, 1) };
  private uMirror = { value: 0 };
  /** What every shader of the scene reads (WORLD_GLSL). */
  private w = {
    uPx: { value: new THREE.Vector2(1920, 1080) }, uSeen: this.uSeen, uSeenBy: this.uSeenBy, uMirror: this.uMirror, uEye: { value: new THREE.Vector3() }, uVanish: { value: new THREE.Vector3(0, 0, -1) }, uAway: { value: new THREE.Vector2() },
    uHead: { value: new THREE.Vector3() }, uPh: { value: new THREE.Vector3() }, uPath: { value: new THREE.Vector3(1, 0, 0) },
    uWeather: { value: new THREE.Vector4() }, uStreet: { value: new THREE.Vector4() }, uStrike: { value: new THREE.Vector4(0, 40, -100, 0) },
    uDrive: { value: new THREE.Vector4(0, 0, -1, 0) }, uHit: { value: new THREE.Vector4(-1, 0, -1, 0) }, uPat: { value: new THREE.Vector4(1, 0, 0, 0) }, uRun: { value: new THREE.Vector4() }, uHalf: { value: new THREE.Vector2() }, uClock: { value: new THREE.Vector3(0, 0, 1) },
    uHue: { value: 0.3 }, uHeadScale: { value: 1 }, uSignLit: { value: 1 }, uNeon: { value: 0 },
    uSpill: this.uSpill, uLight: this.uLight, uEnergy: { value: new Float32Array(NENERGY) },
  };
  /** Where the copies are and how they look (POSE). */
  private pose = {
    uAge1: { value: 0 }, uYawX: { value: 0 }, uPitchX: { value: 0 }, uFront: { value: FRONT }, uTau: { value: 10 }, uHue0: this.w.uHue, uHueDir: { value: 1 },
    uHeadGain: this.uHeadGain, uHeadOff: { value: new THREE.Vector3() }, uTrail: { value: new THREE.Vector4(1, ALL_FAR, 0, 0) }, uBurst: { value: 0 }, uLean: { value: 1 },
  };
  private uTubeOn = { value: new Float32Array(TUBES).fill(1) };
  private uSpark = { value: 0 };
  private uGlint = { value: -9 };
  private uPulse = { value: 1 };
  private uRip = { value: new Float32Array(16) };
  private uChop = { value: 0 };
  private uDeep = { value: 1 };
  private uRainT = { value: 0 };
  private uFall = { value: new THREE.Vector4(0, 0, -12, 0) };
  private uSize = { value: 60 };
  private uSparkAt = { value: [0, 1, 2, 3].map(function () { return new THREE.Vector4(0, 0, 0, 99); }) };
  private uSparkHow = { value: [0, 1, 2, 3].map(function () { return new THREE.Vector4(1, 0, 0, 0); }) };
  private uBang = { value: 0 };
  private bg = {
    uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) },
    uCamF: { value: new THREE.Vector3(0, 0, -1) }, uTan: { value: new THREE.Vector2(1, 1) },
  };

  private cars = parked();
  private drive = { at: 0, way: -1, on: 0, out: false };   // the one that drives: how far it is on its way of 16 beats, which way it goes, how much of it is there, whether it goes with the music
  private fleets = { near: fleet(this.cars.length + 1), far: fleet(this.cars.length + 1), cover: fleet(this.cars.length) };
  private shades = fleet(this.cars.length + 1);
  private posts = { post: fleet(POLES.length), 'post-far': fleet(POLES.length), trafo: fleet(POLES.length), 'trafo-far': fleet(POLES.length) };

  private body: THREE.Mesh;
  private marks: Mark[];
  private middle: V2[] = BARS.map(function (b) { return [b.reduce(function (m, q) { return m + q[0]; }, 0) / b.length, b.reduce(function (m, q) { return m + q[1]; }, 0) / b.length]; });
  private boltA: THREE.InstancedBufferAttribute;
  private boltB: THREE.InstancedBufferAttribute;
  private boltGeo: THREE.InstancedBufferGeometry;
  private bolts: Bolt[] = [];
  private boltX = new Float32Array((BOLT_SEGS + 1) * 3);

  // The world as the wet ground sees it: drawn from under it, at half size
  private under = new THREE.PerspectiveCamera();
  private flip = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * FLOOR_Y, 0, 0, 1, 0, 0, 0, 0, 1);
  private refl = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });

  private energy = new Float32Array(ENERGY_LEN);
  private eHead = 0;
  private eAcc = 0;
  private barEnv = 0;
  private hueDir = 1;
  private spark = 0;
  private road = 0;
  private ripNext = 0;
  private sparkNext = 0;
  private lastS = 0;
  private lastBeat = 0;
  private lastCaught = ALL_TUBES;
  private way: 'catch' | 'strike' | 'lit' | null = null;   // how the entrance under way brings the sign in (move())
  private right = 0;                   // the lights of the street take turns: the right side's share
  private over = 1;                    // and how far one half of the signs has taken over from the one before
  private hush = 1;                    // how much of the street a phrase's end leaves lit
  private chain: Mark | null = null;   // where the lightning is on the street
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private snap = true;
  private eul = new THREE.Euler(0, 0, 0, 'YXZ');
  private tv = new THREE.Vector3();
  private tv2 = new THREE.Vector3();

  constructor() {
    super();
    this.camera.layers.enable(1);   // layer 1: what the wet ground does not mirror (itself, the rain and what flies in the air)
    this.under.matrixAutoUpdate = false;
    this.under.matrixWorldAutoUpdate = false;
    this.under.layers.enable(2);    // layer 2: what only the wet ground's mirror has: the near cars, of fewer polygons
    const common = GLSL_COMMON + WORLD_GLSL;
    const uniforms = (own: { [name: string]: THREE.IUniform }): { [name: string]: THREE.IUniform } => Object.assign(own, this.w, U);
    const add = (o: THREE.Object3D, order: number, layer: number): void => {
      o.frustumCulled = false;
      o.renderOrder = order;
      o.layers.set(layer);
      this.scene.add(o);
    };
    const solid = { transparent: true, blending: THREE.NoBlending, side: THREE.DoubleSide };   // 'transparent': drawn in the order given here
    const max = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthWrite: false, side: THREE.DoubleSide };
    const light = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide };
    const mat = function (vs: string, fs: string, own: { [name: string]: THREE.IUniform }, how: object): THREE.ShaderMaterial {
      return new THREE.ShaderMaterial(Object.assign({ uniforms: uniforms(own), vertexShader: vs, fragmentShader: fs }, how));
    };

    // Sky
    add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat(BG_VS, common + NOISE + BG_FS, Object.assign({ uCity: { value: this.stock.picture('city.webp') } }, this.bg), Object.assign({ depthTest: false, depthWrite: false }, solid))), -100, 0);

    // The ground
    const floorGeo = new THREE.PlaneGeometry(420, 300);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(0, FLOOR_Y, -110);
    add(new THREE.Mesh(floorGeo, mat(FLOOR_VS, common + NOISE + FLOOR_FS, { uRefl: { value: this.refl.texture }, uTar: { value: this.stock.picture('tar.webp', { repeat: true }) }, uIron: { value: this.stock.picture('iron.webp') }, uSunkM: this.uSunkM, uSunk: this.uSunk, uChop: this.uChop, uDeep: this.uDeep, uRainT: this.uRainT, uRip: this.uRip }, solid)), -30, 1);

    // The street and the roadside
    const ol = outline(), town = street(ol.segs);
    this.marks = town.marks;
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const bg = new THREE.InstancedBufferGeometry();
    bg.index = box.index;
    bg.setAttribute('position', box.getAttribute('position'));
    bg.setAttribute('normal', box.getAttribute('normal'));
    const flat = function (rows: number[][]): Float32Array { return new Float32Array(rows.reduce(function (all: number[], x) { return all.concat(x); }, [])); };
    bg.setAttribute('aAt', new THREE.InstancedBufferAttribute(flat(town.boxes.map(function (b) { return b.at; })), 4));
    bg.setAttribute('aSize', new THREE.InstancedBufferAttribute(flat(town.boxes.map(function (b) { return b.size; })), 4));
    bg.instanceCount = town.boxes.length;
    add(new THREE.Mesh(bg, mat(common + BOX_VS, common + NOISE + BAND + MIST + ROOM + BOX_FS, { uRooms: { value: this.stock.picture('rooms.webp') } }, solid)), -60, 0);
    // The cars at the kerbs: a cruiser near us has all its polygons, one far off and one in the wet ground's mirror fewer
    const lot = { uSdf: U.uSdf, uCover: { value: this.stock.picture('cover.webp') } }, defs: Array<[Fleet, string, string, number, object, object]> = [
      [this.fleets.near, 'cruiser', '', 1, solid, {}], [this.fleets.near, 'panes', 'PANES', 1, light, {}], [this.fleets.near, 'faraway', '', 2, solid, {}],
      [this.fleets.far, 'faraway', '', 0, solid, {}], [this.fleets.cover, 'cover', 'COVER', 0, solid, {}],
    ];
    const shapes = defs.map(function (d) {
      const g = new THREE.InstancedBufferGeometry(), own: { [name: string]: string } = {};
      g.setAttribute('aCar', d[0].at); g.setAttribute('aLook', d[0].look);
      g.instanceCount = 1;
      if (d[2]) own[d[2]] = '';
      d[0].drawn.push(g);
      add(new THREE.Mesh(g, mat(common + CAR_VS, common + MIST + CAR_FS, lot, Object.assign({ defines: own }, d[4]))), d[2] === 'PANES' ? -57 : -58, d[3]);
      return g;
    });
    const car = new THREE.BufferGeometry(), panes = new THREE.BufferGeometry();
    this.hint = new NeonEchoHint(car, panes);
    this.stock.model('cars.bin.gz', function (p) {
      defs.forEach(function (d, i) {
        p.into(shapes[i], d[1]);
        if (d[2] === 'COVER') shapes[i].setAttribute('aAlong', new THREE.BufferAttribute(p.numbers('cover.g'), 4, true));
        else shapes[i].setAttribute('aPart', new THREE.BufferAttribute(p.numbers(d[1] + '.x'), 4));
      });
      // (the hint draws one of them, from the same buffers)
      [car, panes].forEach(function (g, i) { g.setIndex(shapes[i].getIndex()); for (const k of ['position', 'normal', 'aPart']) g.setAttribute(k, shapes[i].getAttribute(k)); });
    });
    const shade = instanced(SHEET, {}, 1, function () { /* the cars' places are written each frame */ });
    shade.setAttribute('aCar', this.shades.at);
    this.shades.drawn.push(shade);
    add(new THREE.Mesh(shade, mat(common + SHADE_VS, common + SHADE_FS, {}, { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, transparent: true, depthWrite: false, side: THREE.DoubleSide })), -29, 1);
    // The poles of the open road: a near one has all its polygons
    const posts = (Object.keys(this.posts) as Array<keyof typeof this.posts>).map((name): [string, THREE.InstancedBufferGeometry] => {
      const g = new THREE.InstancedBufferGeometry(), f = this.posts[name];
      g.setAttribute('aCar', f.at);
      g.instanceCount = 1;
      f.drawn.push(g);
      add(new THREE.Mesh(g, mat(common + POLE_VS, common + POLE_FS, {}, solid)), -59, 0);
      return [name, g];
    });
    this.stock.model('poles.bin.gz', function (p) {
      for (const [name, g] of posts) p.into(g, name).setAttribute('aPart', new THREE.BufferAttribute(p.numbers(name + '.x'), 4));
    });
    const fg = instanced(SHEET, { aAt: 4, aFace: 4, aSign: 4 }, town.faces.length, function (i, put) {
      const f = town.faces[i];
      put.aAt.push.apply(put.aAt, f.at); put.aFace.push.apply(put.aFace, f.face); put.aSign.push.apply(put.aSign, f.sign);
    });
    add(new THREE.Mesh(fg, mat(common + FACE_VS, common + MIST + FACE_FS, { uSdf: U.uSdf }, solid)), -55, 0);
    const lg = instanced(QUAD, { aA: 3, aB: 3, aU: 4, aSign: 3 }, town.lines.length, function (i, put) {
      const l = town.lines[i];
      put.aA.push.apply(put.aA, l.a); put.aB.push.apply(put.aB, l.b); put.aU.push.apply(put.aU, l.u); put.aSign.push.apply(put.aSign, l.sign);
    });
    add(new THREE.Mesh(lg, mat(common + CAPS_VS + LINE_VS, common + CAPS_FS + MIST + LINE_FS, {}, max)), -20, 0);

    // The sign's tubes and its copies', the light rails through time, the smoke
    const fine = pieces(ol.segs, 0.24), rc = railCorners(ol.corners), SUB = 4;
    const wireSizes = { aSeg: 4, aU: 4, aX: 3 };
    const wires = instanced(QUAD, wireSizes, ol.segs.length + fine.length * (NE - 1), function (i, put) {
      const s = i < ol.segs.length ? ol.segs[i] : fine[(i - ol.segs.length) % fine.length];
      const e = i < ol.segs.length ? 0 : 1 + Math.floor((i - ol.segs.length) / fine.length);
      put.aSeg.push(s.a[0], s.a[1], s.b[0], s.b[1]); put.aU.push(s.ua, s.ub, s.len, s.phase); put.aX.push(e, e, s.tube);
    });
    const rails = instanced(QUAD, wireSizes, rc.length * (NE - 1) * SUB, function (i, put) {
      const c = rc[i % rc.length], j = Math.floor(i / rc.length);
      put.aSeg.push(c.p[0], c.p[1], c.p[0], c.p[1]); put.aU.push(c.u, c.u, c.len, c.phase); put.aX.push(j / SUB, (j + 1) / SUB, c.tube);
    });
    const wire = (rail: number, width: number, gain: number, white: number, blend: object): THREE.ShaderMaterial =>
      mat(common + CAPS_VS + POSE + WIRE_VS, common + CAPS_FS + WIRE_FS, Object.assign({
        uWidth: { value: width }, uHalo: { value: 5.0 }, uRail: { value: rail }, uCore: { value: 1.8 * gain }, uHaloGain: { value: 0.5 * gain },
        uWhite: { value: white }, uSparkGain: { value: 1 }, uSpark: this.uSpark, uTubeOn: this.uTubeOn,
      }, this.pose), blend);
    add(new THREE.Mesh(rails, wire(1, 0.011, 0.2, 0.1, light)), 10, 0);
    add(new THREE.Mesh(wires, wire(0, 0.034, 1.0, 0.25, max)), 20, 0);
    const smoke = instanced(SHEET, { aCopy: 1 }, NE - 2, function (i, put) { put.aCopy.push(i + 1); });
    add(new THREE.Mesh(smoke, mat(common + POSE + SMOKE_VS, common + NOISE + SMOKE_FS, Object.assign({}, this.pose), light)), 8, 0);

    // The sign's body
    const bodyGeo = logoGeometry({ depth: BODY_DEPTH, bevel: 0 });
    const bp = bodyGeo.getAttribute('position'), tube = new Float32Array(bp.count);
    for (let i = 0; i < bp.count; i++) {
      let best = 0, bd = Infinity;
      BARS.forEach(function (bar, k) { bar.forEach(function (q) { const d = Math.hypot(q[0] - bp.getX(i), q[1] - bp.getY(i)); if (d < bd) { bd = d; best = k; } }); });
      tube[i] = best;
    }
    bodyGeo.setAttribute('aTube', new THREE.BufferAttribute(tube, 1));
    this.body = new THREE.Mesh(bodyGeo, mat(common + BODY_VS, common + BODY_FS, { uSdf: U.uSdf, uGlint: this.uGlint, uFront: { value: BODY_DEPTH / 2 }, uPulse: this.uPulse, uTubeOn: this.uTubeOn }, solid));
    add(this.body, 0, 0);

    // Lightning
    this.boltA = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGS * 4), 4);
    this.boltB = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGS * 4), 4);
    this.boltA.setUsage(THREE.DynamicDrawUsage);
    this.boltB.setUsage(THREE.DynamicDrawUsage);
    this.boltGeo = instanced(QUAD, {}, 1, function () { /* the bolts are written each frame */ });
    this.boltGeo.setAttribute('aA', this.boltA);
    this.boltGeo.setAttribute('aB', this.boltB);
    add(new THREE.Mesh(this.boltGeo, mat(common + CAPS_VS + BOLT_VS, common + CAPS_FS + BOLT_FS, {}, max)), 25, 0);

    // Rain
    const rain = instanced(QUAD, { aRand: 4 }, 5200, function (_i, put) { put.aRand.push(Math.random(), Math.random(), Math.random(), Math.random()); });
    add(new THREE.Mesh(rain, mat(common + CAPS_VS + AIR + RAIN_VS, common + CAPS_FS + RAIN_FS, { uFall: this.uFall, uShutter: { value: 1 / 34 } }, light)), 30, 1);

    // Dust, splashes, drips and sparks
    const DUST = 2400, SPLASH = 900, DRIP = 220, SPARK = 110;
    const n = DUST + SPLASH + DRIP + 4 * SPARK;
    const pp = new Float32Array(n * 3), pr = new Float32Array(n * 4), pk = new Float32Array(n * 3);
    const lower: Array<[V2, V2]> = [];
    BARS.forEach(function (bar) {
      const y = Math.min.apply(null, bar.map(function (q) { return q[1]; }));
      bar.forEach(function (q, i) { const o = bar[(i + 1) % bar.length]; if (Math.abs(q[1] - y) < 1e-3 && Math.abs(o[1] - y) < 1e-3) lower.push([q, o]); });
    });
    for (let i = 0; i < n; i++) {
      const kind = i < DUST ? 0 : i < DUST + SPLASH ? 1 : i < DUST + SPLASH + DRIP ? 2 : 3;
      pk[i * 3] = kind;
      for (let k = 0; k < 4; k++) pr[i * 4 + k] = Math.random();
      if (kind === 0) {
        pp[i * 3] = (Math.random() - 0.5) * 40; pp[i * 3 + 1] = FLOOR_Y + Math.random() * 12; pp[i * 3 + 2] = Math.random() * DUST_DEPTH;
      } else if (kind === 2) {
        const e = lower[i % lower.length], q = lerp2(e[0], e[1], Math.random());
        pp[i * 3] = q[0]; pp[i * 3 + 1] = q[1]; pp[i * 3 + 2] = (Math.random() - 0.5) * BODY_DEPTH;
      } else if (kind === 3) pk[i * 3 + 1] = Math.floor((i - DUST - SPLASH - DRIP) / SPARK);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    pg.setAttribute('aRand', new THREE.BufferAttribute(pr, 4));
    pg.setAttribute('aKind', new THREE.BufferAttribute(pk, 3));
    add(new THREE.Points(pg, mat(common + AIR + POINT_VS, common + POINT_FS, { uSize: this.uSize, uRainT: this.uRainT, uSignM: { value: this.body.matrix }, uSparkAt: this.uSparkAt, uSparkHow: this.uSparkHow }, light)), 31, 1);

    // The far rain and the strike's white
    add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat(BG_VS, common + NOISE + VEIL_FS, { uRainT: this.uRainT, uBang: this.uBang, uFog: this.uFog }, { blending: THREE.NormalBlending, premultipliedAlpha: true, transparent: true, depthWrite: false, depthTest: false })), 40, 1);
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.refl.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
  }

  /**
   * Its own move this frame, as a pure function of the frame's change fields and of the way it came in (nothing else is
   * kept, so a change that runs back undoes it frame for frame): sets uSpill and uLight and returns what the sign's tubes
   * are multiplied by.
   * Outside its own moves (and at exit 0 and arrive 1) every value is its rest value. The soft width of the light's
   * front is a share of the move, wider for a shorter one, so nothing comes on in one frame even at 174 BPM.
   */
  private move(f: Frame): number {
    const sp = this.uSpill.value, li = this.uLight.value;
    const out = f.own === true && f.exit > 0 ? c01(f.exit) : 0;
    const into = f.own === true && !(f.exit > 0) && f.arrive < 1 ? c01(1 - f.arrive) : 0;
    // How it comes in is settled as the entrance begins and holds to its end, whatever the chapters do meanwhile: in an
    // intro the tubes catch by themselves (the entrance brings in the world round them and hides none of them), else it
    // strikes them. A drop lights everything at once, whenever it comes
    if (!(into > 0)) this.way = null;
    else if (f.story.chapter === 'drop') this.way = 'lit';
    else if (!this.way) this.way = f.story.chapter === 'intro' ? 'catch' : 'strike';
    const w = Math.min(0.45, Math.max(0.12, 0.9 / Math.max(1, f.moveBeats || 0)));
    if (out > 0) {
      // Gather: the dark closes in from the horizon (the far lights, copies and ground first) with a crest of light
      // running up the trail, the sky dims, and the sign takes the light: its tubes and glass at their brightest
      sp.set(1 + w / 2 - (1.001 + w) * c01(out / 0.85), w, 0.8 * c01(out / 0.2) * c01((0.85 - out) / 0.15));
      const h = ease((out - 0.15) / 0.75);
      li.set(1, 0, 1 + 0.8 * h, 1 - 0.7 * ease(out / 0.6));
      return 1 + 0.7 * h;
    }
    if (into > 0 && this.way !== 'lit') {
      // Strike, as the move goes on (p 0 to 1): out of the dark night the tubes fill (every one full by p 0.27), the
      // glass lights behind them once every letter has a lit stroke (the X's first, the last, at p 0.047); only then
      // the light spills out of the sign (p 0.28 to 0.95) with a crest running with it; the sky comes up as it
      // reaches the horizon, swelling a little as it gets there (p 0.7 to 1)
      const p = 1 - into, strikes = this.way === 'strike';
      const fill = strikes ? c01(p / STRIKE_FILL) : 1;
      const x = c01((p - 0.7) / 0.3);
      sp.set(-w / 2 + (1 + w) * c01((p - STRIKE_FILL) / (0.95 - STRIKE_FILL)), w, 0.8 * c01((0.95 - p) / 0.15));
      li.set(fill, c01(fill * 8) * c01((1 - fill) * 8), strikes ? ease((p - 0.05) / 0.31) : 1, 1 - 0.45 * (1 - ease((p - 0.55) / 0.4)) + 1.2 * x * (1 - x));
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
    this.road = this.uRainT.value = this.uFall.value.x = 0;
    this.uSparkAt.value.forEach(function (v) { v.set(0, 0, 0, 99); });
    this.uSparkHow.value.forEach(function (v) { v.set(1, 0, 0, 0); });
    this.eHead = this.ripNext = this.sparkNext = this.spark = this.dark = 0;
    this.hit = 99;
    this.bolts.length = 0;
    this.boltA.setXYZW(0, 0, 0, 0, 0);
    this.chain = null;
    this.w.uHit.value.set(-1, 0, -1, 0);
    this.w.uStrike.value.set(0, 40, -100, 0);
    this.w.uPat.value.set(1, 0, 0, 0);
    this.w.uHue.value = HEAD_HUES[0];
    this.hueDir = this.pose.uLean.value = 1;
    this.camera.fov = 40;
    this.camPos.set(0, 0, 0);
    this.camLook.set(0, 0, 0);
    this.was = this.way = null;
    this.snap = true;
  }

  /** A burst of sparks at (x, y, z). */
  private sparks(x: number, y: number, z: number, power: number, hue: number, many: number, wide: number): void {
    const k = this.sparkNext;
    this.sparkNext = (k + 1) % 4;
    this.uSparkAt.value[k].set(x, y, z, 0);
    this.uSparkHow.value[k].set(power, hue, many, wide);
  }

  update(f: Frame): void {
    const a = f.audio, story = this.told;
    const dt = Math.max(0, Math.min(f.dt, 0.1)), beats = dt * a.bpm / 60;
    const t = f.t;
    // A change of show that is called off comes back to this one without entering it, after a while in which nobody drew
    // it: it shows what a fresh one would
    // (a page that stood still is no return: it clamps the dt of that one frame to half a second)
    if (t < this.lastT || (t - this.lastT > 1 && f.dt < 0.45)) this.enter();
    this.lastT = t;
    // A DJ loops: a few beats of a chapter come again and again. The story stands where it had got to until the music is
    // past it; only a longer way back is one (a cue)
    const back = !this.snap && this.was === f.story.chapter && f.story.beatsIn < story.beatsIn && story.beatsIn - f.story.beatsIn < 8.5;
    const p = back ? Math.max(story.p, f.story.p) : f.story.p, beatsIn = back ? story.beatsIn : f.story.beatsIn;
    Object.assign(story, f.story);
    if (story.beatsLeft !== null) story.beatsLeft = Math.max(0, story.beatsLeft - (beatsIn - story.beatsIn));   // (the chapter is as long as it is, wherever in it the story stands)
    story.p = p; story.beatsIn = beatsIn;
    // the music's own measure takes beats to rise after a drop: the street is awake from the first one
    const int = Math.max(story.chapter === 'drop' ? 0.9 : story.chapter === 'peak' ? 0.7 : 0, Math.min(1, a.intensity));
    const s = journey(f);
    const first = this.snap;
    this.snap = false;
    // The drop is a cut: the strike's white covers it. Everything else glides from chapter to chapter
    const cut = first || (story.chapter === 'drop' && this.was !== 'drop');
    this.was = story.chapter;
    this.hit = cut && story.chapter === 'drop' ? story.beatsIn : Math.min(99, this.hit + beats);
    const headK = this.move(f);

    // ---- The look of the chapter, gliding
    const L = this.look, want = lookFor(story, this.want, Math.floor(f.variant / 2));
    if (story.chapter === 'peak') want.tubes = outFor(a.beatIndex + a.beatPhase);
    // the power fails for a beat, not for as long as a DJ loops that beat
    this.dark = want.power < 0.1 ? Math.min(2.5, this.dark + beats) : Math.max(0, this.dark - beats / 4);
    if (want.power < 0.1 && this.dark > 1.5) want.power = 0.7;
    for (const k of LOOKS) if (k !== 'tubes' && k !== 'fog') L[k] = cut ? want[k] : L[k] + (want[k] - L[k]) * (1 - Math.exp(-dt / GLIDE[k]));
    const step = (story.chapter === 'peak' ? PEAK_RATE : TUBE_RATE) * dt;
    L.tubes = cut ? want.tubes : L.tubes + Math.max(-step, Math.min(step, want.tubes - L.tubes));
    // the bank of fog goes across and out on the other side, whatever the music does meanwhile: with its beats, or ahead of them
    // (it begins at the edge or not at all: where the music lands in the middle of one, or the groove turns out long enough for it too late, it waits for the next)
    const goal = want.fog > 0 && want.fog > L.fog - 0.3 && (L.fog > 0 || want.fog < 0.2) ? want.fog : L.fog > 0 ? 2 : 0, drift = beats * (goal === 2 && want.fog < 1 ? 0.5 : 0.25);
    L.fog = cut ? want.fog : Math.max(L.fog, Math.min(goal, L.fog + drift));
    if (L.fog >= 2) L.fog = 0;
    // A beat begins as beatPos passes a whole one. Where that beat stands in its bar and its phrase is beatIndex, which
    // the page sets anew on a drop (beatPos never starts again)
    const bi = Math.floor(a.beatPos), newBeat = !first && bi !== this.lastBeat, place = a.beatIndex + a.beatPhase;
    this.lastBeat = bi;

    // ---- Beat energy: sampled at a fixed rate; the shaders read it back with a delay by distance
    if (a.onBar) this.barEnv = 1;
    this.barEnv *= Math.exp(-dt * 3.0);
    const kick = a.kick * int * (story.chapter === 'outro' ? 0.45 : 1);   // an ending only nods
    // (where it swings less it swings about its own middle: the street stays as bright; the drop's flash is always whole)
    const e = Math.max(lerp(0.2, Math.max(kick, this.barEnv * 0.45 * (1 - int * 0.6)), L.swing), a.dropFlash * 1.3);
    this.eAcc += dt * ENERGY_HZ;
    while (this.eAcc >= 1) {
      this.eAcc -= 1;
      this.eHead = (this.eHead + 1) % ENERGY_LEN;
      this.energy[this.eHead] = e;
    }
    this.energy[this.eHead] = Math.max(this.energy[this.eHead], e);
    const ue = this.w.uEnergy.value;
    for (let i = 0; i < NENERGY; i++) ue[i] = this.energy[(this.eHead - i + ENERGY_LEN) % ENERGY_LEN];

    // ---- The phrase: colour routing, how the street's lights run (both glide over about a second)
    const glide = first ? 1 : 1 - Math.exp(-dt / 1.5);
    const route = mod(Math.floor(f.variant / 2), 3);
    this.w.uHue.value += (HEAD_HUES[route] - this.w.uHue.value) * glide;
    this.hueDir += ((mod(f.variant, 2) === 0 ? 1 : -0.6) - this.hueDir) * glide;
    this.pose.uHueDir.value = this.hueDir;
    const run = story.chapter === 'peak' ? mod(f.variant + Math.floor(f.variant / 4), 4) : 0, pat = this.w.uPat.value;
    pat.set(lerp(pat.x, run === 0 ? 1 : 0, glide), lerp(pat.y, run === 1 ? 1 : 0, glide), lerp(pat.z, run === 2 ? 1 : 0, glide), lerp(pat.w, run === 3 ? 1 : 0, glide));

    // ---- Where the sign is: on its path, or over the street, swaying
    const big = c01((L.size - 1) / 1.1), afloat = L.water * (1 - big);
    const off = this.pose.uHeadOff.value;
    off.set(big * (1.5 * Math.sin(TAU * s / 32) + 0.5 * Math.sin(TAU * s / 16 + 1)), L.lift - SUNK * L.sunk + 0.16 * afloat * Math.sin(t * 0.9) + big * 0.35 * Math.sin(TAU * s / 16), 0);
    const hx = pathX(s) * L.amp + off.x, hy = pathY(s) * L.amp + off.y;
    this.w.uHead.value.set(hx, hy, 0);
    this.w.uPath.value.x = L.amp;

    // ---- The camera (the sign turns a little toward it): glides to the chapter's framing, follows the sign loosely, breathes
    const rig = rigFor(story, f.variant, f.beats, L.over, L.shore, this.rig);
    const near = story.chapter === 'build' ? ease(c01(story.p)) : 0;
    this.tv.set(hx * 0.7 + rig.x + Math.sin(t * 0.11) * 0.9 * (1 - near), Math.max(FLOOR_Y + 0.35, rig.y + Math.sin(t * 0.083) * 0.3 * (1 - near)), rig.z + Math.sin(t * 0.07) * 0.8 * (1 - near));
    this.tv2.set(hx * 0.85 + rig.lx, rig.ly, rig.lz);
    const k = cut ? 1 : 1 - Math.exp(-dt / (story.chapter === 'drop' ? 0.5 : story.chapter === 'build' ? 1.2 : 2.2));
    this.camPos.lerp(this.tv, k);
    this.camLook.lerp(this.tv2, k);
    const cam = this.camera;
    cam.fov += (rig.fov - cam.fov) * k;
    cam.updateProjectionMatrix();
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    cam.rotateZ(Math.sin(t * 0.05) * 0.03 + big * 0.02 * Math.sin(TAU * s / 32 + 0.8));
    // the hit shakes it, for a beat
    if (story.chapter === 'drop') {
      const sh = 0.02 * Math.exp(-this.hit * 1.6);
      cam.rotateX(sh * Math.sin(this.hit * 31));
      cam.rotateY(sh * Math.sin(this.hit * 23 + 1));
    }
    cam.updateMatrixWorld();
    this.w.uEye.value.copy(cam.position);

    // ---- The sign and its copies: the shaders place and light them by age (POSE)
    this.pose.uAge1.value = s - Math.floor(s / GAP) * GAP;
    this.w.uPh.value.set(TAU * mod(s / 32, 1), TAU * mod(s / 16, 1), TAU * mod(s / 64, 1));
    this.pose.uYawX.value = Math.atan2(this.camPos.x - hx, Math.max(6, this.camPos.z)) * lerp(0.5, 0.25, big);
    this.pose.uPitchX.value = -0.85 * L.over * Math.atan2(Math.max(0, this.camPos.y - hy), Math.max(6, this.camPos.z));   // seen from high above it lies back on the air
    const calm = (1 - L.swing) * (1 - c01(a.dropFlash));       // over the lit street, but never of the drop's own flash
    const pulse = 0.35 * kick * (1 - 0.55 * calm) + 0.25 * a.dropFlash;   // there the sign is twice as big: it swells less
    const scale = L.size * (1 + 0.025 * pulse);
    this.w.uHeadScale.value = scale;
    this.pose.uTau.value = 15 + 5 * (1 - int);   // a longer, calmer trail in a breakdown
    const lean = story.chapter === 'groove' || story.chapter === 'intro' || story.chapter === 'outro' ? Math.sign(rig.x) : 0;
    this.pose.uLean.value += (lean - this.pose.uLean.value) * (first ? 1 : 1 - Math.exp(-dt / 2.2));
    this.pose.uTrail.value.set(L.trail, L.far, L.smoke, L.stack);
    this.pose.uBurst.value = story.chapter === 'drop' ? c01(this.hit / 2.2) : 0;

    // ---- Its tubes: which have caught, and the light they give
    const on = this.uTubeOn.value;
    let lit = 0;
    for (let i = 0; i < TUBES; i++) { on[i] = tubeLight(i, L.tubes, t, kick); lit += on[i]; }
    lit /= TUBES;
    this.w.uSignLit.value = lit;
    this.uHeadGain.value = (1 + pulse + 0.05 * a.mid * Math.sin(t * 37.0)) * headK * L.power * (1 + 0.5 * Math.max(L.over, L.shore));   // a neon tube hums with the mids
    this.uPulse.value = L.power * (1 + 0.5 * big);

    // ---- The sign's body: the same pose as copy 0 on the GPU
    const dx = (pathX(s + 0.05) - pathX(s - 0.05)) * 10 * L.amp;
    const dy = (pathY(s + 0.05) - pathY(s - 0.05)) * 10 * L.amp;
    this.eul.set(-Math.atan2(dy, SPEED) * 0.8 + this.pose.uPitchX.value, Math.atan2(dx, SPEED) * 0.6 + this.pose.uYawX.value, -Math.atan2(dx, SPEED) * 0.35 + 0.06 * sway(s));
    this.body.position.set(hx, hy, 0);
    this.body.rotation.copy(this.eul);
    this.body.scale.setScalar(scale);
    this.body.updateMatrix();
    this.uSunk.value = L.sunk;
    this.uSunkM.value.copy(this.body.matrix).invert();

    // Spark: laps each letter once a bar (once every two in a breakdown), locked to the bar by a glide, so
    // it never jumps when a breakdown starts or ends
    const bars = a.breakdown ? 0.5 : 1;
    const target = a.breakdown ? (mod(Math.floor(a.beatIndex / 4), 2) + a.barPhase) * 0.5 : a.barPhase;
    this.spark += dt * (a.bpm / 240) * bars;
    const err = mod(target - this.spark + 0.5, 1) - 0.5;
    this.spark = mod(this.spark + err * (first ? 1 : 1 - Math.exp(-dt / 0.4)), 1);
    this.uSpark.value = this.spark;
    // How the street's lights take turns: the wave goes round once a bar, the light up the houses every two beats, the
    // sides change every beat, the halves every two. The music's place jumps in a DJ's loop, on a drop and after a frame
    // that took long: the first two come after it (follow()), the others from where they were, over 0.3 of a beat
    const turn = beats / 0.3, odd = mod(Math.floor(place), 2), half = mod(Math.floor(place / 2), CLOCK / 2), halves = this.w.uHalf.value;
    if (first) { this.right = odd; halves.set(half, half); this.over = 1; }
    this.right += Math.max(-turn, Math.min(turn, odd - this.right));
    if (this.over >= 1 && half !== halves.y) { halves.set(halves.y, half); this.over = 0; }
    this.over = Math.min(1, this.over + turn);
    const at = this.w.uRun.value, two = mod(place / 2, 1);
    at.set(first ? a.barPhase : follow(at.x, a.barPhase, 0.25, beats), ease(this.right), ease(this.over), first ? two : follow(at.w, two, 0.5, beats));
    // Glint sweeps the glass on the first beat of the bar, entering and leaving off the glass
    const gb = a.barPhase * 4;
    this.uGlint.value = gb < 1.6 ? -1.9 + (gb / 1.6) * 3.8 : -9;

    // ---- The ground under it: it streams away as the sign glides, towards us as we fly down the street
    const ds = first || Math.abs(s - this.lastS) > 4 ? 0 : s - this.lastS;
    this.lastS = s;
    const roll = ds * SPEED * L.flow;
    this.road += roll;
    this.w.uPath.value.y = mod(this.road, WORLD);
    this.w.uPath.value.z = this.road;
    const rip = this.uRip.value;
    for (let i = 0; i < 4; i++) { rip[i * 4 + 1] -= roll; rip[i * 4 + 2] += dt; }
    let ring = 0;
    if (a.onKick && int > 0.3) ring = 0.35 * a.kick * int;
    if (a.onBar && int <= 0.3) ring = 0.4;
    if (cut && story.chapter === 'drop') ring = 1.4;
    if (ring > 0) {
      const o = this.ripNext * 4;
      rip[o] = hx; rip[o + 1] = 0; rip[o + 2] = 0; rip[o + 3] = ring;
      this.ripNext = (this.ripNext + 1) % 4;
    }

    // ---- The weather
    this.w.uWeather.value.set(L.rain, L.storm, L.water, L.mist);
    // (where a peak begins in a phrase's end it dims within a fifth of a second, and it always comes back over RELIGHT beats)
    // (while the sign is dark the street has the night: it does not dim before the strike that brings the sign back)
    const hush = story.chapter === 'peak' && outFor(place) >= ALL_TUBES ? hushFor(place) : 1;
    this.hush = cut ? hush : this.hush + Math.max(-3 * dt, Math.min(beats * HUSH / RELIGHT, hush - this.hush));
    this.w.uStreet.value.set(L.rise, L.lit * this.hush, L.far, L.poles);
    this.w.uNeon.value = L.neon;
    this.w.uAway.value.set(L.over, L.shore);
    this.w.uClock.value.set(mod(place, CLOCK), a.barPhase, L.power);
    this.uChop.value = L.chop;
    this.uDeep.value = L.deep;
    this.uRainT.value += dt * L.fall;
    const vy = -13 * L.fall;
    this.uFall.value.set(mod(this.uFall.value.x - vy * dt, FALL), -vy * L.wind, vy, -L.flow * SPEED * (a.bpm / 60) * Math.min(1, 0.12 + 0.9 * int));
    this.uSize.value = 90 * (U.uRes.value.y / 1080);

    // One car a phrase drives down the street as we fly along it, by the music's own place in the phrase: with us, and we
    // overtake it, or towards us, always on the side of the road where the camera is not. That place starts again at a
    // chapter line and at a cue, wherever the phrase was: the car that is out drives on from where it is and is gone a beat
    // later, and the next comes from its end of the road, never in the middle of a phrase
    const D = this.drive, q = mod(place, 16);
    if (first) { D.out = false; D.on = 0; D.way = -1; }
    D.at = D.out || D.on > 0 ? D.at + beats : 0;
    const astray = mod(q - D.at + 8, 16) - 8;   // how far the music's place is from its own
    if (story.chapter !== 'peak' || Math.abs(astray) > 0.5) D.out = false;
    if (D.out) D.at += Math.max(-beats / 2, Math.min(beats / 2, astray));
    D.on = Math.max(0, Math.min(1, D.on + (D.out ? beats : -beats)));
    if (D.at >= 16) { D.out = false; D.on = 0; }   // the end of its road: nobody sees it any more
    if (!D.out && D.on === 0 && story.chapter === 'peak' && q < 2) { D.out = true; D.at = q; D.way = mod(f.variant, 4) < 2 ? -1 : 1; }
    this.w.uDrive.value.set(-3.9 * D.way, D.way < 0 ? -64 + 5.5 * D.at : -172 + 13.2 * D.at, D.way, D.on * L.rise * ease(D.at) * ease(16 - D.at));
    this.park(cam.position);

    // ---- Lightning, on the music's beat
    this.lightning(story, a, dt, a.beatIndex, newBeat, cut, hx, hy, scale, roll);

    // ---- Sparks: where a tube catches
    for (const v of this.uSparkAt.value) { v.w = Math.min(99, v.w + dt); v.z += -roll * (v.w < 90 ? 1 : 0); }
    const caught = Math.max(0, Math.floor(L.tubes));   // (none of them, where a peak ends with its sign dark)
    if (!first && story.chapter === 'intro' && caught > this.lastCaught && caught <= TUBES) {
      const m = this.middle[TUBE_ORDER[caught - 1]];
      this.tv.set(m[0], m[1], FRONT).applyMatrix4(this.body.matrix);
      this.sparks(this.tv.x, this.tv.y, this.tv.z, 3.2, this.w.uHue.value, 0.5, 0.8);
    }
    this.lastCaught = caught;

    // ---- What the sky and the rain need of the camera
    this.bg.uCamR.value.setFromMatrixColumn(cam.matrixWorld, 0);
    this.bg.uCamU.value.setFromMatrixColumn(cam.matrixWorld, 1);
    this.bg.uCamF.value.setFromMatrixColumn(cam.matrixWorld, 2).negate();
    const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    this.bg.uTan.value.set(th * cam.aspect, th);
    this.tv.copy(this.w.uHead.value).project(cam);
    const F = this.bg.uCamF.value;
    this.uSeen.value.set(this.tv.x * 0.5 * cam.aspect, this.tv.y * 0.5, -F.y / Math.max(Math.hypot(F.x, F.z), 0.2) / (2 * th), L.wind);
    const per = 0.5 / (th * Math.max(3, cam.position.distanceTo(this.w.uHead.value)));
    const under = ease((L.sunk - 0.2) / 0.3);   // once it is under the water nothing gives way to it
    this.uSeenBy.value.set(lerp(5.1 * scale * per, -1, under), lerp(1.15 * scale * per, -1, under), lerp(1, 0.22, Math.max(big, L.over, L.shore)));
    this.uFog.value.set(L.fog, first ? 0 : this.uFog.value.y + dt * 0.55);
    this.uBang.value = story.chapter === 'drop' ? 1.5 * Math.exp(-Math.max(0, this.hit) * 7) : 0;
    // The page blooms harder on a drop (the strike is bright enough) and on every beat, and on every beat it pulls the
    // colours apart: both over the whole picture, so the lit street takes less of them
    this.bloom = (0.95 - 0.2 * big) * (1 - 0.45 * a.dropFlash) * (1 - 0.45 * calm * a.beat * a.intensity);
    this.split = 1 - calm;

    this.mirror();
  }

  /** Strikes on the beat (strikeFor), and what is left of the ones before: the bolts, their light, the signs they are on. */
  private lightning(story: Readonly<Story>, a: Frame['audio'], dt: number, beat: number, newBeat: boolean, cut: boolean, hx: number, hy: number, scale: number, roll: number): void {
    const hit = this.w.uHit.value, B = this.bolts;
    B.forEach(function (b) { b.age += dt; if (b.on === 'sky' || b.on === 'cloud') { b.from.z -= roll; b.to.z -= roll; } });
    while (B.length && (B[0].age > 0.9 || B.length > BOLTS)) B.shift();
    const r = function (k: number): number { return hash(beat * 3.7 + k * 17.3); };
    const spawn = (st: Strike): void => {
      const b: Bolt = { age: 0, seed: mod(beat, 512) + 1, gain: st.gain, wide: st.wide, rise: st.rise, width: 0.10, on: st.on, from: new THREE.Vector3(), to: new THREE.Vector3(), mark: null, fromMark: null };
      if (st.on === 'sky' || st.on === 'cloud') {
        const z = lerp(-150, -12, st.near), wide = lerp(70, 13, st.near), x = (r(1) < 0.5 ? -1 : 1) * wide * (0.35 + 0.65 * r(2));
        b.to.set(x, FLOOR_Y, z); b.from.set(x + (r(3) - 0.5) * 30, lerp(62, 44, st.near), z - 6); b.width = lerp(0.34, 0.14, st.near);
      } else if (st.on === 'sign') {
        b.from.set(hx + (r(1) - 0.5) * 16, hy + 46, -16); b.to.set(hx + (r(2) - 0.5) * 7 * scale, hy + scale, 0); b.width = 0.15 + 0.1 * st.gain;
        this.sparks(b.to.x, b.to.y, 0.4, 7, this.w.uHue.value, 1, 1.5);
      } else {
        // from the sign to the street, and on down it, side to side, a beat at a time
        const n = mod(beat, 4), deep = [9, 21, 36, 56][n], side = mod(beat, 2) ? 1 : -1;
        let best: Mark | null = null, bd = Infinity;
        for (const m of this.marks) { if (m.side !== side || m.y > 16) continue; const d = Math.abs(-this.beltZ(m.anchor) - deep); if (d < bd) { bd = d; best = m; } }
        b.mark = best; b.fromMark = n === 0 ? null : this.chain; b.width = 0.12;
        this.chain = best;
        if (best) {
          hit.z = hit.x; hit.x = best.id;
          this.sparks(best.x, FLOOR_Y + best.y, this.beltZ(best.anchor) + 0.5, 5, 0.1, 0.6, 2);
        }
      }
      B.push(b);
    };
    if (cut && story.chapter === 'drop' && story.beatsIn < 1) spawn({ near: 1, gain: 1.7, on: 'sign', wide: 1, rise: 0 });
    else if (newBeat) {
      const st = strikeFor(story, beat);
      if (st && !(st.on === 'cloud' && this.look.over + this.look.shore > 0.02)) spawn(st);   // a long breakdown's other places are quiet
    }

    // the light they give, from the newest
    const L = this.w.uStrike.value;
    L.w = hit.y = hit.w = 0;
    let n = 0;
    for (const b of B) {
      const up = b.rise > 0 ? ease(b.age / b.rise) : 1, env = up * Math.exp(-b.age * (b.gain > 1 ? 10 : 6.5)) * b.gain, l = env * b.wide;
      if (b.on === 'street' && b.mark) {
        const on = up * Math.exp(-b.age * 3.2) * (1 - ease((b.age - 0.5) / 0.35));   // out before its bolt is let go
        if (b.mark.id === hit.x) hit.y = Math.max(hit.y, on); else if (b.mark.id === hit.z) hit.w = Math.max(hit.w, on);
      }
      if (b.on === 'sign') b.to.y = hy + scale;
      if (b.on === 'street' && b.mark) {
        b.to.set(b.mark.x, FLOOR_Y + b.mark.y, this.beltZ(b.mark.anchor) + 0.3);
        if (b.fromMark) b.from.set(b.fromMark.x, FLOOR_Y + b.fromMark.y, this.beltZ(b.fromMark.anchor) + 0.3); else b.from.set(b.mark.side < 0 ? LETTER_CENTERS[0] : 4.8, 1, FRONT).applyMatrix4(this.body.matrix);   // the A's tip, or the X's
      }
      if (l > L.w) L.set(b.to.x, b.on === 'sky' || b.on === 'cloud' ? 22 : b.to.y + 3, b.to.z + 2, l);
      if (env > 0.004 && b.on !== 'cloud') n = this.drawBolt(b, env, n);
    }
    // never an empty draw: its program and pipeline are ready from the first frame on
    if (n === 0) { this.boltB.setXYZW(0, 0, 0, 0, 0); n = 1; }
    this.boltGeo.instanceCount = n;
    this.boltA.needsUpdate = this.boltB.needsUpdate = true;
  }

  /** Puts the cars and the poles where the belt has them now. A car that the camera would touch is not there. */
  private park(eye: THREE.Vector3): void {
    const F = this.fleets, P = this.posts, S = this.shades, n = new Map<Fleet, number>([F.near, F.far, F.cover, S, P.post, P['post-far'], P.trafo, P['trafo-far']].map(function (f) { return [f, 0]; }));
    const put = function (f: Fleet, x: number, z: number, turn: number, there: number, look: number): void {
      const i = n.get(f)!;
      f.at.setXYZW(i, x, z, turn, there); f.look.setX(i, look);
      n.set(f, i + 1);
    };
    const dry = 1 - ease(this.look.water / 0.7);   // a shadow is gone before its car is under
    if (this.look.rise > 0.002 && this.look.water < 0.95) for (const c of this.cars) {
      const z = this.beltZ(c.anchor);
      if (z > eye.z + 6 || z < NEAR + 10 - LEN) continue;
      const off = Math.hypot(Math.max(Math.abs(eye.x - c.x) - CAR[0], 0), Math.max(Math.abs(eye.z - z) - CAR[1], 0), Math.max(eye.y - FLOOR_Y - CAR[2], 0));
      const there = ease((off - 0.3) / 1.2);
      put(c.cover ? F.cover : z > eye.z - 44 ? F.near : F.far, c.x, z, c.turn, there, c.look);
      put(S, c.x, z, c.turn, there * dry, 0);
    }
    const d = this.w.uDrive.value;
    if (d.w > 0.002) { put(d.y > eye.z - 44 ? F.near : F.far, d.x, d.y, d.z < 0 ? 0 : Math.PI, d.w, 10.3); put(S, d.x, d.y, 0, d.w * dry, 0); }
    if (this.look.poles > 0.002) for (const [x, anchor, trafo] of POLES) {
      const z = this.beltZ(anchor), near = z > eye.z - 60;
      if (z < eye.z + 4) put(trafo ? near ? P.trafo : P['trafo-far'] : near ? P.post : P['post-far'], x, z, x > 0 ? 0 : Math.PI, 1, 0);
    }
    n.forEach(function (k, f) {
      if (k === 0) { f.at.setXYZW(0, 0, 0, 0, 0); k = 1; }   // never an empty draw (see the bolts)
      f.at.needsUpdate = f.look.needsUpdate = true;
      f.drawn.forEach(function (g) { g.instanceCount = k; });
    });
  }

  /** Where a place of the belt stands now (wrapZ() on the GPU). */
  private beltZ(anchor: number): number { return NEAR - mod(NEAR - (anchor - this.road), LEN); }

  /** Writes a bolt as segments from the n-th on: a broken line from end to end (each half's middle knocked off it), and
   *  branches that leave it. The same seed is the same bolt; it trembles a little as it dies. Returns the next free one. */
  private drawBolt(b: Bolt, env: number, n: number): number {
    const X = this.boltX, N = BOLT_SEGS, A = this.boltA, BB = this.boltB;
    const len = b.from.distanceTo(b.to), rough = b.on === 'street' ? 0.26 : 0.13, sd = b.seed * 91.7;
    const off = function (i: number, k: number): number { return hash(sd + i * 3.1 + k * 0.77) - 0.5 + 0.10 * Math.sin(b.age * 40 + i * 2 + k); };
    X[0] = b.from.x; X[1] = b.from.y; X[2] = b.from.z; X[N * 3] = b.to.x; X[N * 3 + 1] = b.to.y; X[N * 3 + 2] = b.to.z;
    for (let half = N / 2; half >= 1; half /= 2) for (let i = half; i < N; i += half * 2) for (let k = 0; k < 3; k++) {
      X[i * 3 + k] = 0.5 * (X[(i - half) * 3 + k] + X[(i + half) * 3 + k]) + off(i, k) * len * rough * (half * 2 / N) * (k === 1 ? 0.5 : 1.15) + (k === 1 && b.on === 'street' && half === N / 2 ? 0.16 * len : 0);   // an arc bows up
    }
    const seg = function (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number, g: number): void {
      if (n >= MAX_SEGS) return;
      A.setXYZW(n, x0, y0, z0, w); BB.setXYZW(n, x1, y1, z1, g); n++;
    };
    for (let i = 0; i < N; i++) seg(X[i * 3], X[i * 3 + 1], X[i * 3 + 2], X[i * 3 + 3], X[i * 3 + 4], X[i * 3 + 5], b.width * (0.35 + 0.65 * Math.min(1, env)), Math.min(1.6, env * 1.8));
    const many = b.on === 'street' ? 2 : BRANCHES;
    for (let j = 0; j < many; j++) {
      const i0 = 3 + Math.floor(hash(sd + j * 5.3) * (N - 10));
      let x = X[i0 * 3], y = X[i0 * 3 + 1], z = X[i0 * 3 + 2];
      const l = len * (0.018 + 0.022 * hash(sd + j)), ax = (hash(sd + j * 2.9) - 0.5) * 2.4;
      for (let i = 0; i < BRANCH_SEGS; i++) {
        const x1 = x + l * (ax + 1.5 * off(i + 40 * j + 100, 0)), y1 = y + l * (b.on === 'street' ? 1.2 * off(i + 40 * j, 4) : -0.9 + 0.8 * off(i + 40 * j, 4)), z1 = z + l * off(i + 40 * j, 5);
        seg(x, y, z, x1, y1, z1, b.width * 0.5, Math.min(0.9, env * 0.8) * (1 - i / BRANCH_SEGS));
        x = x1; y = y1; z = z1;
      }
    }
    return n;
  }

  /** Draws the world as the wet ground sees it, into uRefl. In no page (a test) there is no renderer, and no picture. */
  private mirror(): void {
    const px = this.w.uPx.value, r = pageRenderer;
    if (r) {
      const m = this.under, cam = this.camera, back = r.getRenderTarget();
      m.projectionMatrix.copy(cam.projectionMatrix);
      m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
      m.matrixWorld.multiplyMatrices(this.flip, cam.matrixWorld);
      m.matrixWorldInverse.copy(m.matrixWorld).invert();
      px.set(this.refl.width, this.refl.height);
      this.uMirror.value = 1;
      r.setRenderTarget(this.refl);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(this.scene, m);
      r.setRenderTarget(back);
      this.uMirror.value = 0;
    }
    px.copy(U.uRes.value);
  }
}
