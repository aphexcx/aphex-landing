// Rain Window: a storm clears, and comes back. One window and one lake behind it (Frame.story, story.ts); lookFor() below is
// the whole story, one state per chapter, each of which can hold:
//
//   intro      we are out in the storm: low black clouds, rain on the lake, lightning inside the clouds
//   groove     we stand behind the window. Rain hits the glass and runs down it; the word is still small, out in the clouds
//   breakdown  right up to the glass, quiet: the water on it is the picture, the world behind it only a blur. In the first one
//              a finger writes APHEX in the mist, a stroke with each stab of the synth (penLeast, penMost)
//   build      it gets brighter: the rain thins, the mist lifts, the clouds tear
//   drop       the sun comes through the letters, as wide as the screen; the first time one ray finds the picture on the sill
//   peak       sunlight spills into the room and swells with the beat; after the second drop it is a beautiful day
//   outro      and it stays one, with the window open
//
// The weather is one number (dayFor): 0 the storm, 1 the beautiful day. It only gets better, until a THIRD drop is on its way
// (FINALE): then the clouds gather again (gathering), the window cracks, a step on every beat (crackFor), and the drop breaks
// it. We go out through the pieces and up into the storm, and stay there to the end. With fewer drops the day stays fair.
//
// What answers the music: in a breakdown and a build each stab of the synth (Stabs hears them one by one): lightning while
// they are slow, and always the lamps across the lake, a glow that travels in the clouds, and the FIRE. That one burns in the
// room, just off the picture (uFireAt, uFire; fireOn() is its light on anything); in a groove it flares with the kick.
//
// How it is made, back to front, in passes of its own (draw()):
// - the clouds: a layer of air marched through a tiling 3D noise, on a sheet of the sky that does not turn with the camera
// - the view: the clouds lit, the hills, the lake that mirrors them, the meadow, the tree, the lightning, the rain
// - the water: a few hundred drops that land, grow, meet and run (Water, on the CPU), drawn as a height; and the film,
//   a sheet that remembers where a drop has wiped the mist away until it has misted over again
// - the glass puts the two together: each drop bends the view as a lens does (upside down), the mist blurs it, and the
//   word is where a finger took the mist away
// - the light: what comes through the glass, smeared away from the sun, is the shafts in the room

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { LETTERS } from '../logo';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { Base, ease, mod, pageRenderer, persp } from './kit';

function c01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
const TAU = Math.PI * 2;
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

// ---------------------------------------------------------------------------
// The window. The glass is the plane z = 0, the room is z > 0, one unit is about a hand's width.

/** The opening in the wall: left, right, bottom, top. */
const WIN = [-8.6, 8.6, -4.2, 4.4];
/** The posts between the middle pane and the two casements, and the bar under the top lights. */
const POST = 4.55, BAR = 3.15;
/** The sheet the film remembers: half its width, half its height. */
const SHEET = [8.8, 4.4];
/** The word on the glass: its middle, and half its width. */
const WORD_Y = 0.5, WORD_W = 2.6;
/** Where the window is struck. */
const BLOW = [0.45, 0.30];
/** The sheet of sky the clouds are drawn on, in the plane one unit ahead: half its width, its lowest and highest. */
const SKY_W = 1.3, SKY_LO = -0.02, SKY_HI = 0.98;
/** Up in the clouds the sheet hangs this much lower: there they are below us too. */
const SINK = 0.48;
/** Our shore of the lake, in that plane: how low, and how it winds (shoreAt() on the GPU, and where grass can grow). */
const SHORE = [-0.118, 0.022, 2.4, 0.8];
function shoreAt(x: number): number { return SHORE[0] + SHORE[1] * Math.sin(x * SHORE[2] + SHORE[3]); }

// ---------------------------------------------------------------------------
// The story

/** All that the chapters change, as numbers that glide from one to the next. */
export interface Look {
  /** The weather, 0 the storm to 1 the beautiful day; how hard it rains; how hard it blows. */
  day: number; rain: number; wind: number;
  /** The sun: how much of it reaches us; how wide the one break in the clouds stands open. */
  sun: number; ray: number;
  /** The glass: how misted it is, how far the world behind it is out of focus, how big the drops get before they run. */
  mist: number; soft: number; heavy: number;
  /** The word on the glass: how much of it is written at least (RainWindow.pen has the finger), how clear it is, how much it
   *  blazes; in the storm's clouds: its glow. */
  write: number; ink: number; blaze: number; cloud: number;
  /** The shafts of light in the room. */
  shaft: number;
  /** The casements: 0 shut, 1 wide open. The one ray that finds the picture on the sill. */
  open: number; find: number;
  /** How far the window has cracked; how high we are, 0 the ground to 1 inside the clouds; what whirls round us there. */
  crack: number; aloft: number; whirl: number;
  /** How far the sun has climbed on the beautiful day. */
  climb: number;
  /** How wide the word in the clouds is (half of it, in the plane one unit ahead). */
  wide: number;
}

/** The weather after so many drops: where each round begins. After the second one it is the beautiful day. */
const DAY = [0, 0.45, 0.93];
/** The drop that breaks the window: from it on we are up in the storm. */
export const FINALE = 3;
/** How far through its way the last peak is (it ends in the beautiful day): by its map, or by its beats. */
function lastWay(s: Readonly<Story>): number { return s.source === 'decks' ? c01(s.p) : 0.7 * c01(s.beatsIn / 128); }

/**
 * The clouds gather again, 0 to 1, on the way to the third drop. The decks say whether one comes; by the microphone alone
 * nobody knows, and there the breakdown after the second drop is always the way to it.
 */
export function gathering(s: Readonly<Story>): number {
  if (s.drops !== FINALE - 1 || (s.source === 'decks' && s.toDrop === null)) return 0;
  const p = c01(s.p);
  return s.chapter === 'breakdown' ? 0.5 * ease(p) : s.chapter === 'build' ? 0.5 + 0.5 * ease(p / 0.7) : 0;
}
/** How much of a journey a breakdown has time for: 0 a short one, or the one in which the clouds gather, 1 a long one. */
function longOf(s: Readonly<Story>): number { return s.drops === FINALE - 1 ? 0 : s.beatsLeft === null ? 1 : c01((s.beatsIn + s.beatsLeft - 24) / 40); }
/**
 * How far the window is cracked once the beat that begins now has struck: the first crack in the breakdown, then further
 * with every beat of the build. When it cracks is the music's to say, not the chapter's count (RainWindow.cracking).
 */
export function crackFor(s: Readonly<Story>): number {
  if (!(gathering(s) > 0)) return 0;
  // the decks know how long the chapter is: its last beat brings the window to breaking point. By ear nobody knows
  const to = s.beatsLeft === null ? c01(s.p) : c01((s.beatsIn + 1) / Math.max(1, s.beatsIn + s.beatsLeft));
  return s.chapter === 'breakdown' ? 0.14 * ease((to - 0.35) / 0.12) : 0.14 + 0.86 * Math.pow(to, 1.25);
}

/** The weather, as a pure function of the story: 0 the storm, 1 the beautiful day. */
export function dayFor(s: Readonly<Story>): number {
  const p = c01(s.p), d = Math.min(FINALE - 1, Math.max(0, s.drops)), at = DAY[d];
  if (s.chapter === 'intro') return 0;
  if (s.drops >= FINALE) return 0.03;
  switch (s.chapter) {
    case 'groove': return at + 0.05 * p;
    case 'breakdown': return lerp(at + 0.05 + 0.02 * p, 0.05, gathering(s));
    case 'build': return lerp(at + 0.07 + [0.36, 0.32, 0][d] * p, 0.05, gathering(s));
    case 'drop': return at;
    case 'peak': return s.toDrop === null || d === FINALE - 1 ? lerp(at, 1, ease(lastWay(s))) : at + 0.05 * p;
    case 'outro': return lerp(Math.max(at, 0.3), 1, ease(p / 0.5));
  }
}

export function lookFor(s: Readonly<Story>, o: Look): Look {
  const p = c01(s.p), d = Math.max(0, s.drops), day = dayFor(s), later = c01(d / 2), g = gathering(s);
  o.find = o.crack = o.aloft = o.whirl = o.climb = 0; o.wide = s.chapter === 'intro' ? 0.24 : 0.18;
  // The groove: the state the others are told against
  o.day = day; o.rain = 0.8 * Math.pow(1 - c01(day / 0.8), 1.6); o.wind = lerp(0.6, 0.12, day); o.sun = 0.55 * c01((day - 0.3) / 0.6); o.ray = 0;
  o.mist = lerp(0.95, 0.3, day); o.soft = 0; o.heavy = 0.3; o.write = penLeast(s) / STROKES; o.ink = 1; o.blaze = 0.25 + 0.4 * day; o.cloud = d ? 0 : 1; o.shaft = 0.5 * o.sun; o.open = 0;
  if (s.chapter === 'intro') {
    o.rain = 1; o.wind = 1; o.blaze = 0.2; o.cloud = ease(p / 0.12);
  } else if (s.chapter === 'groove') {
    o.mist = d ? Math.min(o.mist, 0.66) : 0.34;   // (until it is written the word is out there: one can see out)
  } else if (s.chapter === 'breakdown') {
    o.rain = lerp(0.5, 0.04, later) * (1 - 0.3 * p); o.wind *= 0.5; o.soft = 1; o.heavy = 1;
    o.mist = lerp(1, 0.55, later); o.ink = 1 - 0.8 * (d ? 1 : 0) * longOf(s) * ease((p - 0.10) / 0.18) * (1 - ease((p - 0.74) / 0.18)); o.sun = 0.34 * Math.min(1, d); o.ray = 0.16 * Math.min(1, d); o.shaft = 0.12 * d; o.blaze = d ? 0.2 + 0.1 * d : 0.36;
  } else if (s.chapter === 'build') {
    o.rain = lerp(0.6, 0.04, later) * (1 - p); o.wind = lerp(0.3, 0.9, p) * (1 - 0.5 * later); o.soft = 1 - ease(p / 0.7); o.heavy = 1 - 0.6 * p;
    o.mist = lerp(1, 0.6, later) * (1 - 0.35 * p);  o.sun = 0.34 * Math.min(1, d) + 0.42 * p * p; o.ray = 0.16 * Math.min(1, d) + 0.34 * p * p; o.blaze = 0.25 + 0.55 * p; o.shaft = 0.1 + 0.25 * p;
  } else if (s.chapter === 'drop') {
    o.rain = 0; o.sun = 0.62 + 0.09 * d; o.ray = lerp(0.35, 0.9, later); o.mist = 0.5; o.blaze = 0.8; o.shaft = 1; o.wind = 0.3;
    o.find = d === 1 ? ease((s.beatsIn - 4.5) / 2.5) : 0;
  } else if (s.chapter === 'peak') {
    const last = s.toDrop === null || d === FINALE - 1;
    o.rain = 0; o.sun = 0.7 + 0.1 * d; o.ray = lerp(0.3, 0.9, later); o.mist = lerp(0.62, 0.16, day); o.blaze = 1; o.shaft = 0.85; o.open = last ? ease((lastWay(s) - 0.25) / 0.3) : 0;
    o.find = d === 1 ? lerp(1, 0.4, ease(p)) : 0; o.climb = last ? 0.7 * lastWay(s) : 0;
  } else if (s.chapter === 'outro') {
    o.rain = 0; o.sun = 0.85; o.ray = 0.8; o.mist = 0.3; o.blaze = 0.8; o.shaft = 0.6; o.open = Math.max(0.0001, ease((p - 0.1) / 0.35)); o.climb = 0.7 + 0.3 * p;
  }
  if (g > 0) {
    // the clouds gather again, and the window cracks
    o.rain = lerp(o.rain, 0.95, g * g); o.wind = lerp(o.wind, 1, g); o.sun *= 1 - g; o.ray *= 1 - g; o.shaft *= 1 - g; o.mist = lerp(o.mist, 0.75, g); o.soft *= 0.35; o.ink = 1; o.blaze = lerp(o.blaze, 0.9, g);
    o.crack = crackFor(s);
  }
  if (d >= FINALE && s.chapter !== 'intro') {
    // up in the storm. Its eye (a breakdown) is quiet, its last chapter thins out, and in all of them the word stands in the clouds
    const b = s.beatsIn, eye = s.chapter === 'breakdown' ? 1 : s.chapter === 'build' ? 1 - ease(p) : s.chapter === 'outro' ? 0.7 * ease(p) : 0;
    o.rain = lerp(1, 0.15, eye); o.wind = lerp(1, 0.25, eye); o.sun = o.ray = o.shaft = o.mist = o.soft = o.open = 0; o.crack = 1;
    o.aloft = s.chapter === 'drop' && d === FINALE ? ease((b - 3) / 4) : 1; o.cloud = 1;
    o.whirl = s.chapter === 'peak' ? lerp(0.45, 1, ease(p)) : s.chapter === 'outro' ? lerp(0.9, 0.08, ease(p)) : lerp(1, 0.2, eye);
    o.wide = s.chapter === 'peak' ? lerp(0.48, 0.28, ease(p)) : s.chapter === 'drop' ? lerp(lerp(0.55, 0.74, o.aloft), 0.50, ease((b - 9) / 7)) : s.chapter === 'outro' ? lerp(0.28, 0.44, ease(p)) : 0.34;
  }
  return o;
}

/** The strokes in the order a finger writes them (LETTERS' polygons, flat), each along its length. */
export const STROKES = 14;
/** The part of its turn a stroke takes: then the finger is up. */
const DOWN = 0.82;
/**
 * The finger writes the word in the FIRST BREAKDOWN: a stroke begins with each stab of the synth (RainWindow.write). So
 * that it is whole before the first drop on any track, with stabs or none, the story says how many strokes there are at
 * least by now, and so that it is not done at once, how many there may be. By ear nobody knows how long the breakdown is,
 * and it is noticed some ten beats late: there the word is whole after 18. From the first drop on it is whole.
 */
export function penLeast(s: Readonly<Story>): number {
  if (s.drops > 0 || s.chapter === 'drop' || s.chapter === 'peak' || s.chapter === 'outro') return STROKES;
  if (s.chapter === 'breakdown') return STROKES * (s.beatsLeft === null ? c01((s.beatsIn - 3) / 15) : c01((c01(s.p) - 0.2) / 0.55));
  if (s.chapter === 'build') return STROKES * (s.beatsLeft === null ? c01((s.beatsIn - 1) / 10) : c01((c01(s.p) - 0.2) / 0.5));
  // the drop comes straight out of an intro or a groove, and the decks know it: then its last beats have to do
  return s.toDrop !== null && s.beatsLeft !== null && s.toDrop - s.beatsLeft < 1 ? STROKES * c01((16 - s.toDrop) / 12) : 0;
}
/**
 * And at most: none in a long breakdown's first 16 beats, then over 24; in a short one's first tenth, then over half of it.
 * In a build with no breakdown before it none until the camera is in from the storm.
 */
export function penMost(s: Readonly<Story>): number {
  const least = penLeast(s), len = s.beatsLeft === null ? 0 : s.beatsIn + s.beatsLeft;
  if (s.drops > 0) return STROKES;
  if (s.chapter === 'build') return Math.max(least, STROKES * (len ? c01((c01(s.p) - 0.15) / 0.4) : c01(s.beatsIn / 8)));
  if (s.chapter !== 'breakdown') return least;
  return Math.max(least, STROKES * (len ? c01((s.beatsIn - Math.min(16, 0.1 * len)) / Math.min(24, 0.5 * len)) : c01((s.beatsIn - 1) / 12)));
}

/** Seconds in which each number of the look goes most of its way to a new chapter's (crack: only as it heals, with the sky). */
const GLIDE: Look = {
  day: 2.4, rain: 1.2, wind: 2, sun: 1.6, ray: 1.2, mist: 1.8, soft: 1.6, heavy: 2, write: 0.25, ink: 1.4, blaze: 1, cloud: 0.7, shaft: 1, open: 1, find: 0.8, crack: 2.4, aloft: 0.5, whirl: 1, wide: 0.8, climb: 3,
};
const LOOKS = Object.keys(GLIDE) as Array<keyof Look>;

/** Where the camera stands and what it looks at. z under 0: out in the storm. */
interface Rig { x: number; y: number; z: number; lx: number; ly: number; lz: number }
function rigFor(s: Readonly<Story>, variant: number, t: number, o: Rig): Rig {
  const p = c01(s.p), v = mod(variant, 4), d = s.drops;
  const set = function (x: number, y: number, z: number, lx: number, ly: number, lz = z < 0 ? z - 12 : 0): Rig { o.x = x; o.y = y; o.z = z; o.lx = lx; o.ly = ly; o.lz = lz; return o; };
  if (d >= FINALE && s.chapter !== 'intro') {
    // through the window, and then up there: slow turns, as on a ship
    const k = s.chapter === 'drop' && d === FINALE ? ease((s.beatsIn - 1.6) / 3.6) : 1, z = lerp(4.7, -4.6, k), sway = s.chapter === 'drop' ? ease((s.beatsIn - 8) / 8) : 1;
    return set(0, lerp(-0.5, 0, k), z, sway * 2.0 * Math.sin(t * 0.17), lerp(2.2, 0.5, k) + sway * 1.1 * Math.sin(t * 0.23 + 1), z - 12);
  }
  switch (s.chapter) {
    case 'intro': return set(0, 0, -4, lerp(-1.6, 0.6, p), lerp(2.6, 1.3, p));
    case 'groove': return set(lerp(-1.4, 1.2, p), -0.5, lerp(16.4, 13.6, p), 0, lerp(-0.45, -0.1, p));
    case 'breakdown': {
      // it begins with what stands on the sill (the picture, the second time the cups), goes right up to the glass and along
      // the word, and comes away again. A short one has no time for that: it stays before the word
      const long = longOf(s), way = d ? CLOSE_AGAIN : CLOSE, k = function (i: number): number { return lerp(NEAR_BY[i], along(way, i, p), long); };
      return set(k(0), k(1), k(2), k(3), k(4));
    }
    case 'build': return set(lerp(0.8, 0, p), lerp(0.2, -1.0, p), lerp(7.2, 9.6, ease(p)), 0, 0.5);
    // (the first drop steps back into the room in its second half: the ray finds the picture)
    case 'drop': {
      const k = d === 1 ? ease((s.beatsIn - 3.5) / 4.5) : 0;
      return set(-1.4 * k, lerp(-0.5, -0.9, k), lerp(lerp(4.7, 5.9, ease((s.beatsIn - 2) / 13)), 12.6, k), -0.9 * k, lerp(0.55, -0.9, k));
    }
    case 'peak': {
      const r = [[0, -1.1, 14.6, 0, -0.45], [-3.6, -0.6, 12.2, -0.6, 0.0], [3.2, 0.4, 13.8, 0.4, -0.85], [0, -1.4, 9.2, 0, 0.6]][v];
      return set(r[0], r[1], r[2], r[3], r[4]);
    }
    case 'outro': return set(lerp(-1.0, 0, p), 0.2, lerp(16.2, 13.0, ease(p)), 0, -0.45);
  }
}

/**
 * The long breakdown's way, at even steps of p: x, y, z, and where it looks (x, y); and where a short one stays. It goes with
 * the finger, and once the word is written all of it is in the picture, smaller than at the drop.
 */
const CLOSE = [[-2.7, -1.3, 8.2, -2.2, -1.35], [-1.6, 0.2, 4.9, -1.4, 0.42], [-0.1, 0.5, 5.5, 0.0, 0.55], [0.7, 0.7, 5.9, 0.35, 0.55], [0.3, -0.2, 7.6, 0.1, 0.4]];
/** The second time, from the cups up to the sky over the word, where the sun already stands behind the drops. */
const CLOSE_AGAIN = [[2.9, -1.7, 8.0, 2.5, -2.0], [2.2, -0.4, 5.4, 1.9, 0.2], [0.5, 1.5, 4.8, 0.4, 2.0], [-1.9, 1.0, 5.2, -1.6, 1.4], [0, -0.3, 7.8, 0, 0.4]];
const NEAR_BY = [0.2, -0.3, 7.4, 0.1, 0.35];
/** Column `i` of the way at p: a smooth line through its points. */
function along(way: number[][], i: number, p: number): number {
  const n = way.length - 1, x = c01(p) * n, k = Math.min(n - 1, Math.floor(x)), t = x - k;
  const q = function (j: number): number { return way[Math.max(0, Math.min(n, j))][i]; };
  const a = q(k - 1), b = q(k), c = q(k + 1), e = q(k + 2);
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - e + t * (3 * (b - c) + e - a)));
}

/** The light one beat of a peak gives: a swell that rises over a third of the beat and falls over the rest, mean 0.5. */
export function swellAt(phase: number): number {
  const x = mod(phase, 1);
  return x < 0.34 ? ease(x / 0.34) : 1 - ease((x - 0.34) / 0.66);
}

/**
 * A flash of lightning: how near (0 behind the hills, 1 over us), how bright, whether its bolt is seen, and in how many
 * seconds the sky is lit (left out: 0.07).
 */
export interface Strike { near: number; gain: number; bolt: boolean; rise?: number }
/**
 * What the lightning does by itself as beat `beat` (AudioFrame.beatIndex) begins: here and there, on the first beat of a bar, never
 * the first bar of a phrase, at most twice in sixteen beats and only while the storm is with us. (The flash in which the
 * window breaks, on the third drop's first beat, is one of the two.)
 */
export function strikeFor(s: Readonly<Story>, beat: number): Strike | null {
  const phrase = Math.floor(beat / 16), bar = mod(beat, 16) / 4, h = hash(phrase * 3.1 + 5), first = 1 + Math.floor(h * 1.99);
  if (mod(beat, 4) !== 0) return null;
  if (s.drops >= FINALE && s.chapter !== 'intro') {
    // up in the clouds: every other bar while it whirls, now and then in its eye
    if (s.chapter === 'breakdown' || s.chapter === 'outro') return bar === first ? { near: 0.4 * h, gain: 0.6, bolt: s.chapter === 'outro' } : null;
    if (s.chapter === 'drop' && s.drops === FINALE && s.beatsIn < 8 && bar === 1) return null;
    return mod(bar, 2) === 1 && hash(beat * 0.37 + s.drops) > 0.28 ? { near: 0.4 + 0.6 * hash(beat), gain: 1, bolt: true } : null;
  }
  if (dayFor(s) > 0.34 || s.chapter === 'drop' || s.chapter === 'peak' || s.chapter === 'outro') return null;
  if (s.chapter === 'intro') return bar === 1 || bar === 3 ? { near: 0.5 + 0.5 * hash(beat), gain: 1, bolt: bar === 3 || h > 0.5 } : null;
  if (bar !== first) return null;
  if (s.chapter === 'groove') return { near: 0.3 + 0.5 * h, gain: 0.6, bolt: h > 0.4 };
  return mod(phrase, 2) === 0 ? { near: 0.1 + 0.2 * h, gain: 0.4, bolt: false } : null;
}
/**
 * The strike that answers a stab of the synth, `gap` seconds after the stab before it: the longer it was quiet the
 * stronger. Stabs that come faster than two a second are not the sky's any more: the fire, the lamps and the glow in the
 * clouds answer those. `n`: a number of its own.
 */
export function strikeOn(s: Readonly<Story>, gap: number, n: number): Strike | null {
  if (s.chapter !== 'breakdown' || dayFor(s) > 0.34 || gap < 0.5) return null;
  const quiet = c01((gap - 0.5) / 2.2);
  return { near: lerp(0.10, 0.30, quiet) + 0.15 * hash(n), gain: lerp(0.18, 0.32, quiet), bolt: quiet > 0.3, rise: 0.28 };   // (it swells in the clouds: a breakdown is no strobe)
}
function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

// ---------------------------------------------------------------------------
// The synth stabs

/** The frame's bands are eased over this long (audio.ts, midMid and highMid), and move this often (two hops). */
const EASED_MID = 0.3, EASED_HIGH = 0.2, HOPS = 0.0232;
/**
 * How far the middle and the high band jump together at a stab (dB; in a room, where each rings on into the next, the fast ones
 * jump by no more than this), and the shortest time between two (s).
 */
const STAB = 7, STAB_GAP = 0.1;
/** The share of itself a level moves between two hops, by the room's level alone; the share of it under which `fed` tells nothing. */
const BY_ROOM = 0.008, HIDDEN = 0.2;
/**
 * Hears the single stabs of a synth in the frame's mid and high levels. Those are eased, so that a stab is a hill in them
 * and fast stabs are hardly a ripple; the easing is known, so it can be undone: what came in is what the level would have
 * had to be fed to get from there to here. A stab is a jump of that, of both bands together, over the last tenth of a second.
 */
export class Stabs {
  private mid = 0; private high = 0;       // the levels as they last moved
  private past = new Float32Array(8);      // what came in at the last four moves of both (dB)
  private n = 0;
  private still = 0;                       // seconds since they moved, and since a stab
  private since = 99;
  private fresh = true;

  /** The next frame's levels: true on the frame a stab is heard. */
  hear(mid: number, high: number, dt: number): boolean {
    this.since = Math.min(99, this.since + dt);
    this.still += dt;
    const m = Math.pow(Math.max(0, mid), 1 / 0.6), h = Math.pow(Math.max(0, high), 1 / 0.6);
    if (this.fresh) { this.fresh = false; this.mid = m; this.high = h; this.past.fill(99); return false; }
    // (between two hops nothing moves but the room's own level they are measured by, a little)
    if (Math.abs(m - this.mid) <= BY_ROOM * this.mid && Math.abs(h - this.high) <= BY_ROOM * this.high) return false;
    const over = HOPS * Math.max(1, Math.round(this.still / HOPS)), inMid = fed(this.mid, m, over, EASED_MID), inHigh = fed(this.high, h, over, EASED_HIGH), up = m > this.mid && h > this.high;
    this.mid = m; this.high = h; this.still = 0;
    let lowMid = 99, lowHigh = 99;
    for (let i = 0; i < 4; i++) { lowMid = Math.min(lowMid, this.past[i]); lowHigh = Math.min(lowHigh, this.past[4 + i]); }
    this.past[this.n] = inMid; this.past[4 + this.n] = inHigh;
    this.n = (this.n + 1) % 4;
    if (!up || Math.max(0, inMid - lowMid) + Math.max(0, inHigh - lowHigh) < STAB || this.since < STAB_GAP) return false;
    this.since = 0;
    this.past.fill(99);                    // the same jump is not heard twice
    return true;
  }
}
/**
 * What came in (dB against the room's loud level) while a level eased over `tau` seconds went from `a` to `b` in `over`
 * seconds. A falling level hides how little came in, and hops come late: under a share of the level nothing is told apart.
 */
function fed(a: number, b: number, over: number, tau: number): number {
  const k = Math.exp(-over / tau);
  return 10 * Math.log10(Math.max(0.01, HIDDEN * b, (b - a * k) / (1 - k)));
}

// ---------------------------------------------------------------------------
// The word: when each place of it is written

let strokeTex: THREE.DataTexture | null = null;
/** 0..1 over the logo's box: when the finger comes past here (the nearest stroke's place in line, and how far along it). */
function strokeTexture(): THREE.DataTexture {
  if (strokeTex) return strokeTex;
  const W = 512, H = 128, data = new Uint8Array(W * H * 4);
  const bars = LETTERS.reduce(function (all: number[][][], l) { return all.concat(l); }, []);
  const boxes = bars.map(function (b) {
    const xs = b.map(function (q) { return q[0]; }), ys = b.map(function (q) { return q[1]; });
    return [Math.min.apply(null, xs), Math.max.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, ys)];
  });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = (x + 0.5) / W * 1200, py = 300 - (y + 0.5) / H * 300;
    let best = 0, bd = Infinity;
    bars.forEach(function (b, i) { const k = far(b, px, py); if (k < bd) { bd = k; best = i; } });
    const q = boxes[best], w = q[1] - q[0], h = q[3] - q[2];
    let u = w > h ? (px - q[0]) / w : (py - q[2]) / h;
    if (best === 0) u = px < 106 ? 0.5 * (270 - py) / 240 : 0.5 + 0.5 * (py - 30) / 240;   // the A: up one leg, down the other
    const o = (y * W + x) * 4;
    data[o] = Math.round(255 * (best + DOWN * c01(u)) / STROKES); data[o + 3] = 255;
  }
  strokeTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  strokeTex.minFilter = strokeTex.magFilter = THREE.LinearFilter;
  strokeTex.needsUpdate = true;
  return strokeTex;
}
/** How far (x, y) is outside a polygon; 0 inside. */
function far(b: number[][], x: number, y: number): number {
  let d = Infinity, inside = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
    const ax = b[j][0], ay = b[j][1], ex = b[i][0] - ax, ey = b[i][1] - ay, t = c01(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    d = Math.min(d, Math.hypot(ax + ex * t - x, ay + ey * t - y));
    if ((b[i][1] > y) !== (ay > y) && x < (ax - b[i][0]) * (y - b[i][1]) / (ay - b[i][1]) + b[i][0]) inside = !inside;
  }
  return inside ? 0 : d;
}
/** The word's lower edges on the glass, where its water gathers and drips: x from, x to, y, and the stroke it belongs to. */
const LEDGES: number[][] = LETTERS.reduce(function (all: number[][], l) {
  const before = LETTERS.slice(0, LETTERS.indexOf(l)).reduce(function (n, x) { return n + x.length; }, 0);
  l.forEach(function (b, stroke) {
    b.forEach(function (q, i) {
      const r = b[(i + 1) % b.length];
      if (q[1] === r[1] && q[1] === Math.max.apply(null, b.map(function (z) { return z[1]; }))) {
        const k = WORD_W / 600;
        all.push([(Math.min(q[0], r[0]) - 600) * k, (Math.max(q[0], r[0]) - 600) * k, WORD_Y + (150 - q[1]) * k, before + stroke]);
      }
    });
  });
  return all;
}, []);

// ---------------------------------------------------------------------------
// The water on the glass

const DROPS = 1500, WIPES = 4096;
/** A wipe this old has misted over again (seconds, the film's own time constant). */
const MIST_BACK = 7;

/** The drops: they land, swallow what they touch, and run when they are too heavy, leaving a trail of small ones. */
export class Water {
  n = 0;
  x = new Float32Array(DROPS); y = new Float32Array(DROPS); r = new Float32Array(DROPS);
  /** How fast it runs down; 0: it sits. The size at which it lets go. How far it has run since it left a bead. */
  v = new Float32Array(DROPS); crit = new Float32Array(DROPS); run = new Float32Array(DROPS); seed = new Float32Array(DROPS);
  /** What was wiped since the last flush: x0, y0, x1, y1, half width, age in seconds. */
  wipes = new Float32Array(WIPES * 6);
  wiped = 0;
  private head = new Int16Array(40 * 20);
  private next = new Int16Array(DROPS);
  private due = 0;
  private sd = 1;

  rnd(): number { this.sd = (this.sd * 16807) % 2147483647; return this.sd / 2147483647; }

  /** A glass it has rained on for a while already. */
  begin(seed: number): void {
    this.sd = 1 + Math.floor(seed) % 2147483646;
    this.n = 0; this.wiped = 0; this.due = 0;
    const T = 16, dt = 1 / 12;
    for (let t = 0; t < T; t += dt) {
      const from = this.wiped;
      this.step(dt, 0.9, 0.35, 0);
      for (let i = from; i < this.wiped; i++) this.wipes[i * 6 + 5] = T - t;
    }
  }

  private cell(x: number, y: number): number {
    const i = Math.max(0, Math.min(39, Math.floor((x + 9) / 0.45))), j = Math.max(0, Math.min(19, Math.floor((y + 4.5) / 0.45)));
    return j * 40 + i;
  }
  private index(): void {
    this.head.fill(-1);
    for (let i = 0; i < this.n; i++) { const c = this.cell(this.x[i], this.y[i]); this.next[i] = this.head[c]; this.head[c] = i; }
  }
  add(x: number, y: number, r: number, crit: number, v = 0): number {
    if (this.n >= DROPS) return -1;                      // (it dries faster than that: see step())
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.r[i] = r; this.v[i] = v; this.crit[i] = crit; this.run[i] = 0; this.seed[i] = this.rnd() * 100;
    return i;
  }
  private take(i: number): void {
    const j = --this.n;
    if (i !== j) for (const a of [this.x, this.y, this.r, this.v, this.crit, this.run, this.seed]) a[i] = a[j];
  }
  private wipe(x0: number, y0: number, x1: number, y1: number, w: number): void {
    if (this.wiped >= WIPES) return;
    this.wipes.set([x0, y0, x1, y1, w, 0], this.wiped++ * 6);
  }

  /** `rain` drops land, the ones that sit let go above their size (`heavy`: they get bigger first), `dry`: they shrink. */
  step(dt: number, rain: number, heavy: number, dry: number): void {
    const big = lerp(0.105, 0.17, heavy);
    this.index();
    this.due += dt * rain * 62;
    while (this.due >= 1) {
      this.due -= 1;
      const x = lerp(WIN[0], WIN[1], this.rnd()), y = lerp(WIN[2], WIN[3], this.rnd()), u = this.rnd(), r = (rain < 0.12 ? 0.05 : 0.026) + 0.075 * u * u * u;
      const hit = this.near(x, y, r * 0.6, -1);
      if (hit >= 0) this.r[hit] = Math.cbrt(this.r[hit] ** 3 + r ** 3);
      else this.add(x, y, r, big * lerp(0.75, 1.25, this.rnd()));
    }
    for (let i = this.n - 1; i >= 0; i--) {
      this.r[i] -= dt * dry * (0.006 + 0.010 * c01((this.n - 700) / 500));   // the fuller the glass, the faster
      if (this.r[i] < 0.012) { this.take(i); continue; }
      if (this.v[i] === 0) { if (this.r[i] > this.crit[i]) this.v[i] = 0.05; else continue; }
      this.roll(i, dt);
    }
  }

  /** The drop whose middle lies within its own radius (and `pad`) of here; -1: none. */
  private near(x: number, y: number, pad: number, not: number): number {
    const c = this.cell(x, y), ci = c % 40, cj = Math.floor(c / 40);
    for (let j = Math.max(0, cj - 1); j <= Math.min(19, cj + 1); j++) for (let i = Math.max(0, ci - 1); i <= Math.min(39, ci + 1); i++) {
      for (let k = this.head[j * 40 + i]; k >= 0; k = this.next[k]) {
        if (k === not || k >= this.n) continue;
        const d = this.r[k] * 0.8 + pad, dx = this.x[k] - x, dy = this.y[k] - y;
        if (dx * dx + dy * dy < d * d) return k;
      }
    }
    return -1;
  }

  private roll(i: number, dt: number): void {
    // it runs in fits: a stretch of the glass holds it, the next one lets it go
    const fit = hash(this.seed[i] + Math.floor(this.y[i] * 1.7)), want = (0.5 + 26 * Math.max(0, this.r[i] - 0.07)) * (fit < 0.22 ? 0.12 : 0.5 + 1.2 * fit);
    this.v[i] += (want - this.v[i]) * Math.min(1, dt * 5);
    const x0 = this.x[i], y0 = this.y[i], go = this.v[i] * dt;
    const x1 = x0 + go * 0.35 * (hash(this.seed[i] * 1.7 + Math.floor(y0 * 3.1)) - 0.5), y1 = y0 - go;
    this.x[i] = x1; this.y[i] = y1;
    this.wipe(x0, y0 + this.r[i] * 0.5, x1, y1, this.r[i] * 0.92);
    // what it touches it swallows
    for (let tries = 0; tries < 3; tries++) {
      const k = this.near(x1, y1, this.r[i] * 0.75, i);
      if (k < 0 || k >= this.n) break;
      this.r[i] = Math.min(0.24, Math.cbrt(this.r[i] ** 3 + this.r[k] ** 3));
      this.r[k] = 0;   // gone at the next step
      this.x[k] = 99;
    }
    this.run[i] += go;
    if (this.run[i] > this.r[i] * (1.6 + 2.4 * hash(this.seed[i] + this.run[i]))) {
      this.run[i] = 0;
      const b = this.r[i] * (0.16 + 0.26 * this.rnd());
      this.r[i] = Math.cbrt(Math.max(1e-6, this.r[i] ** 3 - 1.5 * b ** 3));
      if (b > 0.012) this.add(x1 + (this.rnd() - 0.5) * this.r[i] * 0.5, y1 + this.r[i] * 1.5, b, 0.13);
    }
    if (this.r[i] < 0.062) { this.v[i] = 0; this.crit[i] = 0.12; }
    if (this.y[i] < WIN[2] - 0.3) this.r[i] = 0;
  }

  /** A knock on the glass (the kick): some of the drops that nearly run let go. */
  knock(share: number): void {
    for (let i = 0; i < this.n; i++) if (this.v[i] === 0 && this.r[i] > this.crit[i] * 0.72 && this.rnd() < share) this.v[i] = 0.05;
  }
  /** The word drips: a drop hangs at a lower edge of one of its first `strokes` and runs. Before there is one it runs from anywhere. */
  drip(strokes: number): void {
    const from = LEDGES.filter(function (l) { return l[3] < strokes; }), e = from.length ? from[Math.floor(this.rnd() * from.length)] : [-POST, POST, lerp(1, BAR, this.rnd())];
    this.add(lerp(e[0], e[1], this.rnd()), e[2] - 0.02, 0.075 + 0.035 * this.rnd(), 0, 0.05);
  }
}

// ---------------------------------------------------------------------------
// The clouds' noise: a small tiling block, once for the page

let puffs: THREE.Data3DTexture | null = null;
/** 64^3, tiling. Red: billows (smooth noise swollen by round cells); green: fine round cells, to eat into the edges. */
function cloudNoise(): THREE.Data3DTexture {
  if (puffs) return puffs;
  const N = 64, data = new Uint8Array(N * N * N * 2);
  const cells = function (n: number, salt: number): (x: number, y: number, z: number) => number {
    const pt = new Float32Array(n * n * n * 3);
    for (let i = 0; i < pt.length; i++) pt[i] = hash(i * 0.731 + salt);
    return function (x, y, z) {
      const cx = Math.floor(x * n), cy = Math.floor(y * n), cz = Math.floor(z * n), fx = x * n, fy = y * n, fz = z * n;
      let best = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const o = (((cz + k + n) % n) * n * n + ((cy + j + n) % n) * n + (cx + i + n) % n) * 3;
        const dx = cx + i + pt[o] - fx, dy = cy + j + pt[o + 1] - fy, dz = cz + k + pt[o + 2] - fz, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      return 1 - Math.min(1, Math.sqrt(best));
    };
  };
  const smooth = function (n: number, salt: number): (x: number, y: number, z: number) => number {
    const v = new Float32Array(n * n * n);
    for (let i = 0; i < v.length; i++) v[i] = hash(i * 1.137 + salt);
    const at = function (x: number, y: number, z: number): number { return v[(z % n) * n * n + (y % n) * n + x % n]; };
    return function (x, y, z) {
      const X = Math.floor(x * n), Y = Math.floor(y * n), Z = Math.floor(z * n), a = ease(x * n - X), b = ease(y * n - Y), c = ease(z * n - Z);
      const row = function (j: number, k: number): number { return lerp(at(X, j, k), at(X + 1, j, k), a); };
      return lerp(lerp(row(Y, Z), row(Y + 1, Z), b), lerp(row(Y, Z + 1), row(Y + 1, Z + 1), b), c);
    };
  };
  const s1 = smooth(4, 1.3), s2 = smooth(8, 7.7), s3 = smooth(16, 3.9), c1 = cells(4, 2.1), c2 = cells(8, 5.3), c3 = cells(16, 9.1);
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 2) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, w = (z + 0.5) / N;
    const fine = c2(u, v, w), finer = c3(u, v, w);
    const soft = 0.55 * s1(u, v, w) + 0.3 * s2(u, v, w) + 0.15 * s3(u, v, w), round = 0.6 * c1(u, v, w) + 0.28 * fine + 0.12 * finer;
    data[o] = 255 * c01((0.5 * soft + 0.62 * round - 0.2) * 1.45);
    data[o + 1] = 255 * c01(0.6 * fine + 0.4 * finer);
  }
  puffs = new THREE.Data3DTexture(data, N, N, N);
  puffs.format = THREE.RGFormat;
  puffs.wrapS = puffs.wrapT = puffs.wrapR = THREE.RepeatWrapping;
  puffs.minFilter = THREE.LinearMipmapLinearFilter;
  puffs.magFilter = THREE.LinearFilter;
  puffs.generateMipmaps = true;
  puffs.unpackAlignment = 1;
  puffs.needsUpdate = true;
  return puffs;
}

// ---------------------------------------------------------------------------
// Shaders

const FULL_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// What every shader of the scene shares: the camera, the weather, the sun, the colours of the hour.
const WORLD = /* glsl */ `
uniform vec3 uEye, uCamR, uCamU, uCamF;
uniform vec2 uTan;
uniform vec4 uSky;    // the day, how much of the sky the clouds cover, how much of all colour is gray, the storm's dark
uniform vec4 uSunAt;  // where it stands (in the plane one unit ahead), how much of it reaches us, how wide the break is
uniform vec4 uAir;    // rain, wind, the weather's clock in seconds, how the clouds have drifted
uniform vec4 uBolt;   // a strike: where, how bright it lights everything, how bright the clouds round it
uniform vec3 uZenith, uHaze, uSunC, uLand, uGlow; // the hour's colours: high sky, horizon, sun, land, the word
uniform vec4 uAloft;  // how high we are (0 the ground, 1 in the clouds), the way flown there, how far the window has cracked, how whole it is
#define SKY_W ${SKY_W.toFixed(3)}
#define SKY_LO ${SKY_LO.toFixed(3)}
#define SKY_HI ${SKY_HI.toFixed(3)}
#define SINK ${SINK.toFixed(3)}
#define WORD vec3(0.0, ${WORD_Y.toFixed(3)}, ${WORD_W.toFixed(3)})
#define SHEET vec2(${SHEET[0].toFixed(3)}, ${SHEET[1].toFixed(3)})
#define WIN vec4(${WIN.map(function (x) { return x.toFixed(3); }).join(', ')})
#define BLOW vec2(${BLOW.map(function (x) { return x.toFixed(3); }).join(', ')})
#define POST ${POST.toFixed(3)}
#define BAR ${BAR.toFixed(3)}
#define FALL 1.1         // how far the ground sinks on the way up (in the plane one unit ahead)
float sq(float x) { return x * x; }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
vec3 ray(vec2 uv) { vec2 c = uv * 2.0 - 1.0; return uCamF + uCamR * c.x * uTan.x + uCamU * c.y * uTan.y; }
vec2 plane(vec3 d) { return d.xy / max(-d.z, 1e-3); }
vec2 toScreen(vec2 q) {   // the other way: where a direction of the outside is on the screen
  vec3 d = vec3(q, -1.0);
  float f = max(dot(d, uCamF), 1e-3);
  return vec2(dot(d, uCamR) / uTan.x, dot(d, uCamU) / uTan.y) / f * 0.5 + 0.5;
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
uniform vec4 uStab;      // what the stabs of the synth light: a third of the lamps each by turns, and a glow in the clouds
uniform float uRollAt;   // where that glow is
uniform vec3 uFireAt;    // THE FIRE in the room, just off the picture: where it burns
uniform vec3 uFire;      // and its light, colour times level
/** The fire's light on a thing in the room at p that faces n: multiply it by the thing's own colour. */
vec3 fireOn(vec3 p, vec3 n) { vec3 d = uFireAt - p; float l = length(d); return uFire * max(0.25 + 0.75 * dot(n, d / l), 0.0) * 90.0 / (30.0 + l * l); }
uniform float uLamps;    // the lamps on the far shore: how bright
uniform vec2 uVeil;      // its own exit and entrance: how far the mist has closed over everything, and the dark after it
#define LAMPS 14
/** Lamp i on the far shore: where, and how bright (they nod with the kick by turns). */
vec3 lampAt(int i) {
  float k = float(i), a = hash11(k * 3.7 + 1.0), b = hash11(k * 5.1 + 2.0);
  float nod = 1.0 + 0.9 * uKick * step(0.4, fract((k + floor(uBar * 4.0)) * 0.5)) + 3.2 * (mod(k, 3.0) < 0.5 ? uStab.x : mod(k, 3.0) < 1.5 ? uStab.y : uStab.z);
  return vec3((k + 0.2 + 0.6 * a) / float(LAMPS) * 1.7 - 0.85, 0.003 + 0.036 * b * b, (0.35 + 0.65 * b) * uLamps * nod);
}
/** And its colour: the palette's, the one thing out there that has any while it storms. */
vec3 lampCol(int i) { return mix(uColB * 1.5, uGlow, 0.15 + 0.7 * hash11(float(i) * 2.3)); }
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

// The clouds, on the sheet of sky: red the sun in them, green the sky's own light, blue how thin they are
// (the light that comes through all of them), alpha what is seen through them.
const CLOUD_FS = /* glsl */ `
uniform highp sampler3D uPuffs;
varying vec2 vUv;
#define H0 1.0
#define H1 2.3
#define EYE vec2(0.0, 1.62 * uAloft.x)
float dens(vec3 p, float lod) {
  float h = (p.y - H0) / (H1 - H0);
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = p * 0.20 + vec3(uAir.w, 0.0, uAir.w * 0.35 - uAloft.y);
  float big = textureLod(uPuffs, q * 0.31 + 0.37, lod).r;
  vec2 n = textureLod(uPuffs, q, lod).rg;
  float fine = textureLod(uPuffs, q * 3.1 + vec3(0.0, uAir.z * 0.004, 0.0), lod + 1.0 - uAloft.x).g;
  float cover = uSky.y + 0.55 * (big - 0.5);
  // up in them there is a way through, and it winds
  cover -= uAloft.x * 0.75 * exp(-dot(p.xy - EYE, p.xy - EYE) * 5.0) * (0.8 + 0.4 * sin(p.z * 1.7));
  // the break: the clouds stand back round the line to the sun
  vec3 hole = vec3(uSunAt.x, uSunAt.y, -1.0) * (p.y / max(uSunAt.y, 0.05));
  float away = length((p.xz - hole.xz) * vec2(1.0, 0.42));
  cover -= 1.3 * uSunAt.w * exp(-sq(away / (0.35 + 1.9 * uSunAt.w)));
  float d = n.r - (1.0 - cover);
  d *= smoothstep(0.0, 0.10, h) * smoothstep(1.0, mix(0.35, 0.8, uSky.w), h);
  d -= (1.0 - fine) * mix(mix(0.30, 0.16, uSky.w) * (0.35 + h), 0.42, uAloft.x);
  return clamp(d * mix(3.2, 5.5, uAloft.x), 0.0, 1.0);
}
void main() {
  float air = uAloft.x;
  vec2 q = vec2((vUv.x - 0.5) * 2.0 * SKY_W, mix(SKY_LO, SKY_HI, vUv.y) - SINK * air);
  vec3 d = normalize(vec3(q.x, air > 0.01 ? q.y : max(q.y, 0.014), -1.0)), s = normalize(vec3(uSunAt.x, max(uSunAt.y, 0.25), -1.0));
  if (abs(d.y) < 0.002) d.y = 0.002;
  float ta = (H0 - EYE.y) / d.y, tb = (H1 - EYE.y) / d.y, t0 = max(min(ta, tb), 0.0), t1 = min(max(ta, tb), t0 + mix(10.0, 7.5, air));
  if (t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 1.0, 1.0); return; }
  vec3 bolt = vec3(uBolt.x * 2.4, EYE.y + (uBolt.y - 0.2) * 2.4, -2.4);
  float flash = 0.0;
  const int N = 40;
  float ds = (t1 - t0) / float(N), t = t0 + ds * dither(gl_FragCoord.xy), T = 1.0, lod = log2(max(t0 * 0.09, 1.0));
  float along = max(dot(d, s), 0.0), ph = 0.55 + 1.9 * pow(along, 10.0) + 2.5 * pow(along, 90.0);
  vec3 o = vec3(0.0);
  float deep = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 p = d * t + vec3(EYE, 0.0);
    float de = dens(p, lod) * mix(1.0, smoothstep(0.15, 1.2, t), air);
    if (de > 0.004) {
      float h = (p.y - H0) / (H1 - H0);
      float od = 0.16 * dens(p + s * 0.16, lod) + 0.34 * dens(p + s * 0.45, lod) + 0.75 * dens(p + s * 1.0, lod + 1.0);
      float up = dens(p + vec3(0.0, 0.22, 0.0), lod + 1.0), under = dens(p - vec3(0.0, 0.16, 0.0), lod);
      float a = 1.0 - exp(-de * ds * 7.0);
      float sun = (0.75 * exp(-od * 5.0) + 0.25 * exp(-od * 1.4)) * ph;
      float amb = (0.25 + 0.75 * h) * (1.0 - 0.6 * up);
      deep += de * ds * abs(d.y) * (1.0 + 0.8 * under);
      o.rg += T * a * vec2(sun, amb);
      flash += T * a * (0.25 + 0.75 * exp(-under * 2.0)) / (1.0 + 2.2 * dot(p - bolt, p - bolt));
      T *= 1.0 - a;
      if (T < 0.02 && (uSky.w < 0.3 || air > 0.9)) break;            // (a storm's undersides are lit by what comes through all of it)
    }
    t += ds;
  }
  float far = exp(-max(t0 - 6.0, 0.0) * 0.035);   // towards the horizon they go into the haze
  gl_FragColor = vec4(mix(vec2(0.35, 0.5) * (1.0 - T), o.rg, far), mix(mix(0.45, exp(-deep * 2.3), 0.35 + 0.65 * far), flash, air), T);
}`;

// The view out of the window, by day and in the storm.
const VIEW_FS = /* glsl */ `
uniform sampler2D uClouds, uSdf;
uniform vec4 uCloudWord; // the word in the storm: where, how wide, its light
uniform vec4 uWater;   // the lake: how rough, the ring a kick makes (its age in beats, its strength), how the sun glitters
varying vec2 vUv;
vec4 cloudAt(vec2 q) { return texture2D(uClouds, vec2(q.x / (2.0 * SKY_W) + 0.5, (q.y + SINK * uAloft.x - SKY_LO) / (SKY_HI - SKY_LO))); }
/** The word where it stands in the clouds, its edges as torn as theirs. */
vec3 cloudWord(vec2 q) {
  if (uCloudWord.w < 0.002) return vec3(0.0);
  vec2 u = (q - uCloudWord.xy) / uCloudWord.z;
  u += 0.030 * (vec2(fbm(q * 13.0 + uAir.z * 0.10), fbm(q * 13.0 + 40.0 - uAir.z * 0.08)) - 0.47);
  if (abs(u.x) > 1.2 || abs(u.y) > 0.36) return vec3(0.0);
  vec2 at = clamp(vec2(u.x * 0.5 + 0.5, u.y * 2.0 + 0.5), 0.004, 0.996);
  float e = (texture2D(uSdf, at).r - 0.5) * 0.25 + max(abs(u.x) - 1.0, 0.0) + max(abs(u.y) - 0.25, 0.0);
  float in_ = smoothstep(0.014, -0.016, e), halo = exp(-max(e, 0.0) * 16.0) * smoothstep(1.2, 1.0, abs(u.x)) * smoothstep(0.36, 0.25, abs(u.y));
  return mix(uGlow, vec3(1.0), 0.35) * uCloudWord.w * (in_ * (0.62 + 0.75 * fbm(q * 26.0 + uAir.z * 0.2)) + 0.16 * halo);
}
/** Inside the storm: the clouds we fly between, the lightning in them, the rain that rushes at us. */
vec3 airAt(vec2 q) {
  vec4 c = cloudAt(q);
  vec3 col = mix(vec3(0.010, 0.013, 0.019), vec3(0.05, 0.06, 0.075) + uHaze * 0.10, smoothstep(-0.5, 0.6, q.y)) * c.a;
  col += (vec3(0.17, 0.20, 0.245) + uHaze * 0.25) * c.g * c.g * 1.9 * (0.75 + 0.45 * smoothstep(-0.4, 0.4, q.y));
  col += mix(uGlow, vec3(1.0), 0.25) * (c.b * uBolt.w * 2.6 + (1.0 - c.a) * uBolt.z * 0.07);
  // the heart of it glows, far ahead
  float heart = exp(-dot(q, q) * 5.0);
  col += uColB * (0.10 + 0.05 * uKick) * heart * (0.35 + 1.5 * c.g * c.g);
  col += cloudWord(q) * (0.55 + 0.45 * (1.0 - c.a));
  float r = max(length(q), 0.02), a = atan(q.y, q.x), s = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = float(i), n = 130.0 + 90.0 * k, id = floor(a / 6.2832 * n), h = hash11(id + k * 57.0);
    float u = log(r) * (1.1 + 0.4 * k) - uAir.z * (1.5 + 1.1 * h) + h * 31.0, f = fract(u);
    s += step(0.45, hash21(vec2(id, floor(u)))) * smoothstep(0.5, 0.0, abs(fract(a / 6.2832 * n) - 0.5) * (1.0 + 1.5 / (r * 6.0))) * smoothstep(0.0, 0.5, f) * smoothstep(1.0, 0.75, f) * smoothstep(0.08, 0.5, r);
  }
  return col + (vec3(0.016, 0.019, 0.023) + uHaze * 0.03 + uBolt.z * 0.12) * s * uAir.x;
}
vec3 skyAt(vec2 q) {
  float h = clamp(q.y, 0.0, 1.0), ds = length(q - uSunAt.xy);
  vec3 air = mix(uHaze, uZenith, pow(min(h * 1.5, 1.0), 0.62));
  air += uSunC * uSunAt.z * (0.10 * exp(-ds * 4.0) + 0.35 * exp(-ds * 14.0) + 10.0 * smoothstep(0.030, 0.024, ds));
  vec4 c = cloudAt(q);
  float day = uSky.x;
  vec3 fair = mix(uHaze, vec3(lum(uHaze)), 0.5) * 1.5 * c.g;
  float thin = c.b * c.b * (3.0 - 2.0 * c.b);
  vec3 storm = (mix(vec3(0.026, 0.032, 0.042), vec3(0.27, 0.315, 0.37), thin) + uHaze * 0.25 * thin) * (1.0 - c.a);
  vec3 col = mix(storm, fair, smoothstep(0.1, 0.75, day)) + uSunC * min(c.r, 1.6) * 0.36 * uSunAt.z * (0.35 + 0.65 * day);
  // lightning: from inside the clouds, brightest where it is, and there the word stands in them
  float near = exp(-sq(length((q - uBolt.xy) * vec2(1.0, 1.5)) * 3.4));
  float roll = exp(-sq(length((q - vec2(uRollAt, 0.17)) * vec2(1.0, 1.5)) * 3.8));
  col += mix(uGlow, vec3(1.0), 0.45) * (1.0 - c.a) * (0.12 + thin) * (uBolt.w * near * 0.85 + uBolt.z * 0.10 + uStab.w * roll);
  col = air * c.a + col + cloudWord(q - vec2(0.0, FALL * uAloft.x));   // (it stays where it is while the ground sinks)
  // the slit of light under the storm
  col += uHaze * 0.55 * (1.0 - day) * exp(-sq((q.y - 0.012) * 26.0));
  // far rain hangs from the clouds
  float hang = fbm(vec2(q.x * 7.0 + q.y * 2.2 + uAir.w * 6.0, q.y * 0.8)) * smoothstep(0.32, 0.02, q.y);
  col = mix(col, vec3(0.085, 0.10, 0.12) + uBolt.z * 0.12, clamp(hang * uAir.x * 1.6 - 0.45, 0.0, 0.7));
  return col;
}
float shoreAt(float x) { return ${SHORE[0].toFixed(4)} + ${SHORE[1].toFixed(4)} * sin(x * ${SHORE[2].toFixed(4)} + ${SHORE[3].toFixed(4)}); }
float ridge(float x, float seed) { return mix(1.0 - abs(2.0 * fbm(vec2(x + seed * 7.7, seed)) - 0.95) * 1.7, fbm(vec2(x * 1.3 + seed * 3.1, seed + 5.0)), 0.45); }
/** Sky, and the hills that stand against it. */
vec3 vista(vec2 q) {
  vec3 col = q.y > -0.01 ? skyAt(q) : uHaze;
  float day = uSky.x, sun = uSunAt.z, wet = uAir.x;
  for (int i = 0; i < 4; i++) {
    float k = float(i), near = k / 3.0;
    float top = mix(0.092, 0.020, near) * (0.2 + 1.1 * ridge(q.x * mix(3.4, 6.5, near), 1.0 + k)) - 0.008 * near;
    float e = top - q.y;
    float in_ = smoothstep(0.0, 0.0016 + 0.004 * wet, e);
    float tex = fbm(vec2(q.x * mix(40.0, 90.0, near), q.y * 160.0) + k * 9.0);
    vec3 land = uLand * (0.16 + 0.5 * tex) * mix(0.35, 1.0, day);
    land += uLand * uSunC * sun * (0.5 + tex) * 0.55 * exp(-abs(q.x - uSunAt.x) * 1.2);
    vec3 hazed = mix(land * mix(1.0, 0.45, near), mix(uHaze * 0.62, uHaze * 0.85, day), mix(0.80, 0.10, near) + 0.12 * wet);
    col = mix(col, hazed + uBolt.z * 0.05, in_);
  }
  return col;
}
/** Streaks of rain, a few sheets of them one behind the other. */
float streaks(vec2 q, float gain) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float k = float(i), z = 5.0 + 6.5 * k * (0.6 + 0.4 * k);
    vec2 u = q * z;
    u.x += u.y * (0.10 + 0.22 * uAir.y) + k * 3.7;
    u.x *= 13.0;
    float id = floor(u.x), r = hash11(id + k * 91.0);
    u.y = u.y * 0.42 + uAir.z * (2.3 + 0.6 * r) + r * 17.0;
    float c = hash21(vec2(id, floor(u.y) + k * 13.0)), f = fract(u.y);
    s += step(1.0 - 0.75 * gain, c) * smoothstep(0.30, 0.0, abs(fract(u.x) - 0.5)) * smoothstep(0.0, 0.25, f) * smoothstep(0.75, 0.35, f) * (0.5 + 0.5 * c) / (1.0 + 0.35 * k);
  }
  return s;
}
void main() {
  vec2 q = plane(ray(vUv)), sky = q;
  float up = smoothstep(0.10, 0.55, uAloft.x);         // as we rise the ground falls away under us, into the clouds
  if (up >= 1.0) { gl_FragColor = vec4(min(airAt(q), vec3(24.0)), 0.0); return; }
  q.y += FALL * uAloft.x;
  float day = uSky.x, sun = uSunAt.z;
  float shore = shoreAt(q.x);
  vec3 col;
  float land = 0.0;                                    // alpha: what stands before the lightning
  if (q.y > -0.012) {
    col = vista(q);
    land = smoothstep(0.02, 0.0, q.y - 0.03);
  } else {
    // the lake: the same sky and hills, turned over, broken by the wind
    float z = 1.0 / max(-q.y, 0.004);
    vec2 w = vec2(q.x * z, z);
    float t = uAir.z;
    float n1 = fbm(w * vec2(1.3, 0.55) + vec2(t * 0.25, t * 0.5)), n2 = vnoise(w * vec2(5.0, 1.9) + vec2(-t * 0.6, t * 1.1));
    float n3 = vnoise(w * vec2(17.0, 5.0) + vec2(t * 0.9, -t * 1.7));
    float wob = (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.45 + (n3 - 0.5) * 0.25 * uWater.x;
    // a kick sends a ring out from under the hills
    float ring = uWater.z * exp(-sq((length(w * vec2(0.8, 1.0) - vec2(uSunAt.x * 14.0, 16.0)) - uWater.y * 7.0) * 0.55));
    vec2 r = vec2(q.x + wob * 0.012 * uWater.x, -q.y * 0.9 + 0.006 + (wob * 0.055 + ring * 0.03) * (0.25 + uWater.x) * min(1.0, 14.0 / z));
    r.y = max(r.y, 0.0005);
    col = vista(r) * mix(0.62, 0.8, day);
    col += uZenith * 0.10 * (n1 - 0.3);
    // the sun's road on it
    float road = exp(-abs(q.x - uSunAt.x) * mix(9.0, 5.0, day)) * smoothstep(0.55, 0.95, n2 * 0.6 + n3 * 0.55);
    col += uSunC * sun * road * (0.7 + 1.2 * uWater.w) * smoothstep(0.0, 0.02, -q.y);
    // rain on it
    float pits = smoothstep(0.80, 1.0, hash21(floor(w * vec2(34.0, 13.0)) + floor(t * 9.0)));
    col += (0.06 + uBolt.z * 0.3) * pits * uAir.x * min(1.0, 9.0 / z);
    col += uBolt.z * vec3(0.05, 0.055, 0.065);
    land = 1.0;
  }
  if (q.y < shore + 0.03) {
    // the ground of the meadow (its grass and flowers stand on it, MEADOW_VS)
    float edge = shore + 0.010 * fbm(q * vec2(30.0, 60.0)), in_ = smoothstep(0.0, 0.004, edge - q.y);
    col = mix(col, uLand * mix(0.20, 0.22, day) * (0.6 + 0.8 * fbm(q * vec2(24.0, 70.0))), in_);
    land = max(land, in_);
  }
  if (uLamps > 0.01 && abs(q.y + 0.03) < 0.075) {      // the lamps, and their light in the lake
    for (int i = 0; i < LAMPS; i++) {
      vec3 l = lampAt(i);
      vec2 o = q - l.xy;
      col += lampCol(i) * l.z * (6.0 * exp(-dot(o, o) * 3.0e5) + 0.10 * exp(-dot(o, o) * 9000.0)) * step(-0.012, q.y);
      if (q.y < -0.012) col += lampCol(i) * l.z * 0.20 * exp(-abs(o.x) * 260.0) * exp((q.y + 0.012) * 26.0) * (0.4 + 0.9 * vnoise(vec2(q.x * 60.0, q.y * 420.0 + uAir.z * 3.0)));
    }
  }
  // rays fan out from the sun wherever the clouds let it through
  if (sun > 0.01) {
    vec2 to = uSunAt.xy - q;
    float j = dither(gl_FragCoord.xy), s = 0.0;
    for (int i = 0; i < 14; i++) {
      float f = (float(i) + j) / 14.0;
      vec2 x = q + to * f;
      s += (x.y > 0.0 ? cloudAt(x).a : 0.0) * (0.25 + f) * exp(-sq(length(uSunAt.xy - x) * 3.6));
    }
    float a = atan(to.x, to.y), rays = 0.35 + 1.3 * vnoise(vec2(a * 5.0, uAir.z * 0.05)) * (0.5 + vnoise(vec2(a * 13.0 + 4.0, uAir.z * 0.07)));
    col += uSunC * sun * s / 14.0 * rays * (1.0 - 0.75 * day) * exp(-length(to) * 1.2) * 0.75;
  }
  col += (vec3(0.045, 0.052, 0.062) + uHaze * 0.08 + uBolt.z * 0.35) * streaks(q, uAir.x) * uAir.x;
  if (up > 0.0) col = mix(col, airAt(sky), up);
  gl_FragColor = vec4(min(col, vec3(24.0)), clamp(land, 0.0, 1.0) * (1.0 - up));
}`;

// The bolt: capsules in the plane of the sky, behind the hills (they have written their alpha)
const BOLT_VS = /* glsl */ `
attribute vec4 aSeg; // from, to
attribute vec2 aHow; // half width, light
varying vec2 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = (b - a) / max(length(b - a), 1e-5), n = vec2(-u.y, u.x);
  float w = aHow.x * 9.0;
  vec2 q = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec2(dot(q - a, u), dot(q - a, n));
  vL = vec3(length(b - a), aHow);
  vec3 d = vec3(q, -1.0);
  float f = dot(d, uCamF);
  gl_Position = vec4(dot(d, uCamR) / uTan.x, dot(d, uCamU) / uTan.y, 0.0, f);
}`;
const BOLT_FS = /* glsl */ `
varying vec2 vP; varying vec3 vL;
void main() {
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5);
  float c = smoothstep(1.2, 0.4, d) * 9.0 + 0.7 * exp(-d * 0.75) * smoothstep(9.0, 6.0, d);
  gl_FragColor = vec4(mix(uGlow, vec3(1.0), 0.6) * c * vL.z, 0.0);
}`;

// What stands on our side of the lake, eye height 1 over the ground: every blade, flower, twig and leaf a card that faces
// us, drawn from the far ones to the near ones. aAt: its foot (x, height, distance) and what it is; aHow: length, width,
// lean, a number of its own.
const MEADOW_VS = /* glsl */ `
attribute vec4 aAt, aHow;
uniform vec4 uSway;   // the gust, the beat's nod, the swing's angle, how far the flowers are open
varying vec2 vP; varying vec4 vK; varying vec3 vF;
void main() {
  float kind = aAt.w, r = aHow.w;
  vec3 foot = aAt.xyz;
  float gust = uSway.x * (0.35 + 0.9 * vnoise(vec2(foot.x * 0.8 - uAir.z * 1.5, foot.z * 0.5)));
  vec2 p = position.xy, at;
  if (kind < 1.5) {                                    // 0 a blade, 1 a flower on its stalk
    float up = p.y * 0.5 + 0.5, bend = aHow.z + gust * 1.4 + uSway.y * 0.10 + 0.05 * sin(uAir.z * 2.0 + r * 40.0);
    at = foot.xy + vec2(bend * up * up * aHow.x * 0.8, up * aHow.x * (1.0 - 0.25 * bend * bend * up)) + vec2(p.x * aHow.y * (1.0 - 0.92 * up), 0.0);
    if (kind > 0.5) {
      vec2 top = foot.xy + vec2(bend * aHow.x * 0.8, aHow.x * (1.0 - 0.25 * bend * bend));
      at = top + p * aHow.y * vec2(1.0, 0.8) * mix(0.45, 1.0, uSway.w);
    }
  } else if (kind > 4.5) {                             // 5 a bird, over the lake on the good days: its wings go with the beat
    float s = aHow.x * smoothstep(0.72, 0.95, uSky.x), flap = sin(6.2832 * (uPhase + r * 3.0)) * step(0.35, fract(uAir.z * 0.07 + r * 5.0));
    at = vec2((fract(r * 3.7 + uAir.z * (0.012 + 0.010 * r)) * 2.8 - 1.4) * foot.z, foot.y + 0.25 * sin(uAir.z * 0.31 + r * 30.0)) + vec2(p.x * (1.0 - 0.18 * abs(flap)), p.y * 0.17 * (1.0 - 0.5 * abs(p.x)) + pow(abs(p.x), 0.7) * (0.34 + 0.42 * flap)) * s;
  } else {                                             // 2 wood, 3 a leaf, 4 the swing
    float high = max(foot.y, 0.0);
    vec2 push = vec2(gust * 0.10 * high * high, -0.02 * gust * high);
    if (kind < 2.5) {
      vec2 u = vec2(sin(aHow.z), cos(aHow.z)), n = vec2(u.y, -u.x);
      float up = p.y * 0.5 + 0.5, h1 = foot.y + aHow.x * u.y;
      vec2 push1 = vec2(gust * 0.10 * h1 * h1, -0.02 * gust * h1);
      at = foot.xy + u * aHow.x * up + n * p.x * aHow.y * (1.0 - 0.38 * up) + mix(push, push1, up);
    } else if (kind < 3.5) {
      float flap = aHow.z + (0.5 + 2.5 * uSway.x) * 0.35 * sin(uAir.z * (3.0 + 4.0 * r) + r * 60.0 + foot.x * 4.0);
      vec2 c = vec2(cos(flap), sin(flap));
      at = foot.xy + push * 1.25 + mat2(c.x, c.y, -c.y, c.x) * p * vec2(aHow.x, aHow.y);
    } else {
      float a = uSway.z, l = aHow.x;                   // a rope (aHow.y small) or the seat, hung from the branch
      vec2 dn = vec2(sin(a), -cos(a)), n = vec2(-dn.y, dn.x);
      at = r < 0.5 ? foot.xy + push + n * aHow.z + dn * l * (0.5 - 0.5 * p.y) + n * p.x * aHow.y : foot.xy + push + dn * l + n * p.x * aHow.z + dn * p.y * aHow.y;
    }
  }
  vP = p;
  vK = vec4(kind, r, foot.z, clamp(at.y, 0.0, 3.0));
  vec3 e = vec3(uEye.x * 0.05, 1.0 + uEye.y * 0.03, 0.0);
  vec3 d = vec3(at.x - e.x, at.y - e.y - FALL * uAloft.x * foot.z, -foot.z);
  vF = vec3(d.xy / foot.z, 0.0);
  gl_Position = vec4(dot(d, uCamR) / uTan.x, dot(d, uCamU) / uTan.y, 0.0, dot(d, uCamF));
}`;
const MEADOW_FS = /* glsl */ `
uniform vec4 uSway;
varying vec2 vP; varying vec4 vK; varying vec3 vF;
void main() {
  float kind = vK.x, r = vK.y, day = uSky.x, sun = uSunAt.z, a = 1.0;
  float to = exp(-length((vF.xy - uSunAt.xy) * vec2(1.0, 0.7)) * 2.2);   // against the light everything thin glows
  vec3 col, lit = uLand * mix(0.62, 1.0, day), through = mix(uLand * 5.0, uGlow, kind > 2.5 ? 0.75 * step(0.35, fract(r * 17.0)) : 0.12) * uSunC * sun * to;
  if (kind < 0.5) {
    float up = vP.y * 0.5 + 0.5;
    a = smoothstep(1.0, 0.6, abs(vP.x));
    col = lit * (0.08 + 0.75 * up * up) * (0.6 + 0.8 * r) + through * up * up * (0.25 + 0.55 * r);
  } else if (kind < 1.5) {
    float an = atan(vP.y, vP.x), l = length(vP), petals = 0.62 + 0.38 * cos(an * 5.0 + r * 30.0);
    float open = uSway.w, rim = mix(0.42, mix(0.55, 1.0, petals), open);
    a = smoothstep(rim, rim - 0.18, l);
    vec3 hue = r < 0.4 ? mix(uGlow, vec3(1.0), 0.5) : r < 0.75 ? uGlow : mix(uColB, uGlow, 0.3);
    hue = mix(vec3(lum(hue)) * vec3(0.86, 0.98, 1.16), hue, clamp(0.12 + 1.3 * day, 0.0, 1.0));
    col = hue * (mix(0.05, 0.30, day) + 0.55 * sun * (0.35 + to)) * (0.55 + 0.45 * l);
    col = mix(col, uSunC * mix(0.08, 0.5, day), smoothstep(0.26, 0.16, l) * open);
  } else if (kind < 2.5) {
    a = smoothstep(1.0, 0.75, abs(vP.x));
    col = uLand * mix(0.05, 0.16, day) * (1.0 + 0.8 * vP.x) + through * 0.03;
  } else if (kind < 3.5) {
    a = smoothstep(1.0, 0.8, length(vec2(vP.x, vP.y * (1.0 + 0.55 * vP.x))));
    col = lit * (0.10 + 0.55 * r * r) + through * (0.12 + 0.75 * r);
  } else if (kind < 4.5) {
    col = uLand * mix(0.07, 0.25, day) + through * 0.05;
  } else {
    a = smoothstep(1.0, 0.4, abs(vP.y) + 0.75 * abs(vP.x)) * smoothstep(1.0, 0.8, abs(vP.x));
    col = mix(uLand * 0.25, uHaze, 0.25);
  }
  float haze = clamp((vK.z - 2.0) * 0.02, 0.0, 0.2) + 0.10 * uAir.x;
  col = mix(col, uHaze * 0.5, haze) + uBolt.z * 0.02;
  gl_FragColor = vec4(col * a, a);
}`;

// The drops, as a height over the glass: red the height, green the height times the drop's size on the screen
const DROP_VS = /* glsl */ `
attribute vec4 aDrop; // x, y, size, how fast it runs
attribute float aSeed;
uniform float uShake, uLens;   // uLens: over 0 out in the rain, where the same water runs down the camera's own glass
varying vec2 vQ; varying vec3 vD;
void main() {
  float tail = clamp(aDrop.w * 0.35, 0.0, 1.0);
  vQ = position.xy * 1.25;
  if (uLens > 0.0) {
    float size = aDrop.z * 1.7 * step(fract(aSeed), 0.30), high = 3.9;
    vec2 g = aDrop.xy * vec2(1.0, 0.92) + vQ * size * vec2(1.0, 1.0 + (vQ.y > 0.0 ? 1.5 * tail : 0.1));
    gl_Position = vec4(g.x / (high * uRes.x / uRes.y), g.y / high, 0.0, 1.0);
    vD = vec3(aSeed, tail, size * 0.5 / high);
    return;
  }
  vec2 g = aDrop.xy + vQ * aDrop.z * vec2(1.0, 1.0 + (vQ.y > 0.0 ? 1.5 * tail : 0.1));
  g.y -= aDrop.z * 0.10 * uShake * (0.5 + 0.5 * sin(aSeed * 9.0));
  vec4 v = viewMatrix * vec4(g, 0.0, 1.0);
  gl_Position = projectionMatrix * v;
  vD = vec3(aSeed, tail, aDrop.z * projectionMatrix[1][1] * 0.5 / max(-v.z, 0.05));
}`;
const DROP_FS = /* glsl */ `
varying vec2 vQ; varying vec3 vD;
void main() {
  vec2 q = vQ;
  float a = atan(q.y, q.x);
  q *= 1.0 + 0.075 * sin(a * 2.0 + vD.x) + 0.035 * sin(a * 3.0 + vD.x * 2.7);
  q.x /= mix(1.0, 0.5, vD.y * smoothstep(0.0, 1.1, q.y));
  float h = max(1.0 - dot(q, q), 0.0);
  gl_FragColor = vec4(h, h * vD.z, 0.0, 1.0);
}`;
// The cracks, into the same picture: blue is how much of a crack is here. Each grows from the blow outwards as its turn comes.
const CRACK_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow;   // its turn (0 to 1), its half width
varying vec2 vK;
void main() {
  float grown = clamp((uAloft.z - aHow.x) / 0.035, 0.0, 1.0);
  vec2 a = aSeg.xy, b = mix(aSeg.xy, aSeg.zw, grown), u = normalize(aSeg.zw - aSeg.xy), n = vec2(-u.y, u.x);
  float per = projectionMatrix[1][1] * 0.5 * uRes.y / max(uEye.z, 0.3), w = max(aHow.y, 0.9 / per) * step(0.001, grown);   // never thinner than a pixel
  vec2 g = mix(a, b, position.x * 0.5 + 0.5) + n * position.y * w;
  vK = vec2(position.y, (position.x * 0.5 + 0.5) * grown * length(aSeg.zw - aSeg.xy) * 7.0 + aHow.x * 90.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(g, 0.0, 1.0);
}`;
const CRACK_FS = 'varying vec2 vK; void main() { float k = 0.25 + 1.1 * vnoise(vec2(vK.y, 3.0)); gl_FragColor = vec4(0.0, 0.0, k * smoothstep(k, 0.0, abs(vK.x)), 1.0); }';   // thick here, a hair there

// The film: 1 where the mist has just been wiped away. A drop's way is a capsule; the whole sheet mists over again.
const WIPE_VS = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aHow; // half width, how clear
varying vec2 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = length(b - a) > 1e-5 ? normalize(b - a) : vec2(0.0, -1.0), n = vec2(-u.y, u.x);
  float w = aHow.x * 1.3;
  vec2 g = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec2(dot(g - a, u), dot(g - a, n));
  vL = vec3(length(b - a), aHow);
  gl_Position = vec4(g / SHEET, 0.0, 1.0);
}`;
const WIPE_FS = /* glsl */ `
varying vec2 vP; varying vec3 vL;
void main() {
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5);
  float c = smoothstep(1.2, 0.75, d) * vL.z;
  gl_FragColor = vec4(c, c, 0.0, 1.0);
}`;
const FADE_FS = 'uniform float uKeep; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uKeep); }';

/** Which letter of the word is at x (-1 to 1 over the word), as GLSL: a step in each gap between two. */
function letterStep(): string {
  const xs = LETTERS.map(function (l) { const x = l.reduce(function (a: number[], b) { return a.concat(b.map(function (q) { return q[0]; })); }, []); return [Math.min.apply(null, x), Math.max.apply(null, x)]; });
  return xs.slice(1).map(function (x, i) { return 'step(' + ((x[0] + xs[i][1]) / 1200 - 1).toFixed(4) + ', x)'; }).join(' + ');
}

// What the glass and the light through it share: where the word is, where the wood is, how misted the glass is
const GLASS = /* glsl */ `
uniform sampler2D uFilm, uStroke, uSdf;
uniform vec4 uGlass;  // mist, out of focus, casements open, a breath on it (a voice)
uniform vec4 uWord;   // how much is written, how clear, how much it blazes, its swell
/** The letters by turns, with the lamps: what the last stabs have lit of this one. */
float letterLit(vec2 g) {
  float x = (g.x - WORD.x) / WORD.z, k = ${letterStep()};
  k = mod(k, 3.0);
  return k < 0.5 ? uStab.x : k < 1.5 ? uStab.y : uStab.z;
}
/** The word's edge: under 0 in it, and how much of it is written here (x: distance in glass units, y: 0..1). */
vec2 wordAt(vec2 g) {
  vec2 p = (g - WORD.xy) / WORD.z;
  p += 0.0045 * (vec2(vnoise(g * 5.0), vnoise(g * 5.0 + 31.0)) - 0.5) + 0.002 * (vec2(vnoise(g * 21.0), vnoise(g * 21.0 + 7.0)) - 0.5);
  if (abs(p.x) > 1.0 || abs(p.y) > 0.25) return vec2(1.0, 0.0);
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  return vec2((texture2D(uSdf, uv).r - 0.5) * 0.25 * WORD.z, smoothstep(0.0, 0.012, uWord.x - texture2D(uStroke, uv).r));
}
float wordMask(vec2 g) { vec2 w = wordAt(g); return smoothstep(0.012, -0.012, w.x) * w.y; }
/** 1 on the glass, 0 behind wood or wall. */
float paneAt(vec2 g) {
  vec2 a = smoothstep(vec2(0.0), vec2(0.03), min(g - WIN.xz, WIN.yw - g));
  return a.x * a.y * smoothstep(0.0, 0.03, abs(abs(g.x) - POST) - 0.2) * smoothstep(0.0, 0.03, abs(g.y - BAR) - 0.14);
}
float clearAt(vec2 g) { return texture2D(uFilm, g / SHEET * 0.5 + 0.5).r; }
/** How misted it is here: wiped by the drops, thicker towards the wood, patchy. */
float mistAt(vec2 g) {
  float c = clearAt(g), side = step(POST, abs(g.x));
  float wood = min(min(abs(abs(g.x) - POST), WIN.y - abs(g.x)), min(abs(g.y - BAR), g.y - WIN.z));
  float m = uGlass.x + uGlass.w * exp(-dot(g - WORD.xy, g - WORD.xy) * 0.08);
  m *= 0.82 + 0.3 * vnoise(g * 0.7 + 3.0) + 0.35 * exp(-wood * 1.6);
  float round_ = exp(-pow(length((g - WORD.xy) / vec2(4.0, 1.9)), 4.0));   // a breath of it stays round the word
  m = max(m * mix(0.25, 1.0, smoothstep(0.2, 0.6, uGlass.x)), 0.62 * round_ * smoothstep(0.0, 0.3, uGlass.x));
  return clamp(m, 0.0, 1.0) * (1.0 - smoothstep(0.08, 0.6, c)) * (1.0 - side * uGlass.z);
}
`;

// The light through the glass, small: the sun behind each place of it, for the shafts
const SOURCE_FS = /* glsl */ `
varying vec2 vUv;
void main() {
  vec3 d = ray(vUv);
  float t = -uEye.z / min(d.z, -1e-3);
  vec2 g = uEye.xy + d.xy * t, q = plane(d);
  float s = 0.0;
  if (uEye.z > 0.1) {
    float near = exp(-length((q - uSunAt.xy) * vec2(0.8, 1.0)) * 3.2), m = mistAt(g), w = wordMask(g);
    s = paneAt(g) * near * mix(mix(0.55, 0.10, m), 0.6 + 1.1 * uWord.z, w);
  }
  gl_FragColor = vec4(s, s, s, 1.0);
}`;
const SMEAR_FS = /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uCentre;
uniform float uLong;
varying vec2 vUv;
void main() {
  vec2 step_ = (uCentre - vUv) * uLong / 20.0;
  float j = dither(gl_FragCoord.xy), s = 0.0, a = 0.0;
  for (int i = 0; i < 20; i++) {
    float f = (float(i) + j) / 20.0, w = 1.0 - 0.75 * f;
    s += texture2D(uFrom, vUv + step_ * (float(i) + j)).r * w;
    a += w;
  }
  gl_FragColor = vec4(vec3(s / a), 1.0);
}`;

// The glass itself, and the wall round it
const PANE_FS = /* glsl */ `
uniform sampler2D uView, uBeads;
uniform float uThrough, uLens;  // 0 out in the storm, 1 behind the glass; the rain on the camera's own glass out there
varying vec2 vUv;
vec3 soft(vec2 uv, float lod) {
  if (lod < 0.4) return textureLod(uView, uv, lod).rgb;
  float r = exp2(lod) * 1.1, a = dither(gl_FragCoord.xy) * 6.2832;
  vec3 s = textureLod(uView, uv, lod).rgb;
  for (int i = 0; i < 8; i++) {
    float k = (float(i) + 0.5) / 8.0;
    vec2 o = vec2(cos(a + float(i) * 2.399), sin(a + float(i) * 2.399)) * sqrt(k) * r;
    s += textureLod(uView, uv + o / uRes, max(lod - 0.6, 0.0)).rgb;
  }
  return s / 9.0;
}
/** Its own exit: the mist closes from the corners inwards, the word's place last, and then it is dark. */
vec3 veiled(vec3 col, vec2 scr) {
  if (uVeil.x > 0.0) {
    float r = length((scr - vec2(0.5, 0.52)) * vec2(1.25, 1.0)) + 0.10 * (fbm(scr * 5.0) - 0.5);
    float k = smoothstep(0.0, 0.42, r - 1.05 + 1.60 * uVeil.x);
    col = mix(col, soft(scr, 6.0) * 0.62 + uHaze * 0.05, k * 0.96);
  }
  return col * (1.0 - uVeil.y);
}
/** Small beads that sit in the mist, one to a cell: the way to its middle in its own size (xy) and whether it is here. */
vec3 beads(vec2 g, float s, float seed, float wet) {
  const mat2 turn = mat2(0.883, 0.469, -0.469, 0.883);   // the cells lie askew, and many are empty: no rows
  vec2 c = turn * g * s + seed, i = floor(c), f = fract(c) - 0.5;
  float a = hash21(i + seed), b = hash21(i + seed + 19.7), k = hash21(i + seed + 41.3), e = hash21(i + seed + 63.1);
  float grown = smoothstep(b * 0.8, b * 0.8 + 0.2, 1.0 - clearAt((i + 0.5 - seed) / s * turn));
  float r = mix(0.07, 0.27, k * k) * grown * wet * step(0.34, e);
  vec2 q = ((f - (vec2(a, b) - 0.5) * (0.94 - 2.0 * r)) / max(r, 1e-3)) * turn;
  float px = r / s * uRes.y * 0.5 / max(uTan.y * uEye.z, 0.1);   // its size on the screen
  return vec3(q, smoothstep(1.0, 0.75, length(q)) * smoothstep(0.7, 1.8, px));
}
/** What a drop shows at q (its middle 0, its rim 1): the whole view, small and upside down. */
vec3 lens(vec2 uv, vec2 q) {
  float r = min(length(q), 1.0);
  vec2 at = mix(uv, vec2(0.5, 0.42), 0.30) - q * (0.24 + 0.20 * r * r) * vec2(uRes.y / uRes.x * 1.5, 1.0);
  vec3 c = textureLod(uView, clamp(at, 0.01, 0.99), 2.0).rgb;
  c *= (1.05 + 0.55 * smoothstep(0.1, -0.7, q.y)) * (1.0 - 0.85 * smoothstep(0.66, 1.0, r));                          // it darkens at the rim
  float s = max(1.0 - length(q - vec2(-0.32, 0.42)) * 3.6, 0.0);
  float w = max(1.0 - length(q - vec2(-0.55, -0.30)) * 2.6, 0.0);
  return c + (uHaze * 0.35 + uBolt.z * 0.9 + uSunC * uSunAt.z * 0.9) * s * s + uFire * 0.55 * w * w;   // one window of light on its shoulder, and the fire
}
/** The big drops over what is behind them. */
vec3 wetted(vec3 col, vec2 scr, float much) {
  vec2 px = 1.0 / uRes, h = texture2D(uBeads, scr).rg;
  if (h.x < 0.02) return col;
  vec2 gr = vec2(texture2D(uBeads, scr + vec2(px.x, 0.0)).r - texture2D(uBeads, scr - vec2(px.x, 0.0)).r,
                 texture2D(uBeads, scr + vec2(0.0, px.y)).r - texture2D(uBeads, scr - vec2(0.0, px.y)).r) * 0.5 * uRes.y;
  vec2 q = -gr * (h.y / h.x) * 0.5;
  return mix(col, lens(scr, q / max(length(q), 1.0)), smoothstep(0.10, 0.26, h.x) * much);
}
void main() {
  vec2 scr = gl_FragCoord.xy / uRes;
  vec3 d = ray(scr), open = textureLod(uView, scr, 0.0).rgb;
  if (uLens > 0.0) open = wetted(open, scr, uLens);
  if (uThrough <= 0.0) { gl_FragColor = vec4(veiled(open, scr), 1.0); return; }
  float t = -uEye.z / min(d.z, -1e-3);
  vec2 g = uEye.xy + d.xy * t;
  vec2 in2 = min(g - WIN.xz, WIN.yw - g);
  vec3 col;
  if (min(in2.x, in2.y) < -0.02) {
    // the wall
    float e = max(-min(in2.x, in2.y), 0.0);
    col = (uHaze * 0.05 + vec3(0.004)) * (0.5 + 0.5 * vnoise(g * 3.0)) * exp(-e * 0.9) + fireOn(vec3(g, 0.0), vec3(0.0, 0.0, 1.0)) * 0.045 * (0.7 + 0.3 * vnoise(g * 3.0));
    col = mix(open, col, uThrough);
  } else {
    float m = mistAt(g);
    vec2 w = wordAt(g);
    float word = smoothstep(0.014, -0.014, w.x) * w.y * uWord.y;
    m *= 1.0 - word;
    // the mist: the view, spread; it holds a little light of its own
    vec3 clear_ = soft(scr, 4.3 * uGlass.y), fog = soft(scr, 5.6);
    if (uGlass.y > 0.02 && uLamps > 0.01) {            // out of focus each lamp is a disc
      float wide = 0.060 * uGlass.y, asp = uRes.x / uRes.y;
      for (int i = 0; i < LAMPS; i++) {
        vec3 l = lampAt(i);
        float own = 0.45 + 0.85 * hash11(float(i) * 9.3);
        vec2 o = (scr - toScreen(l.xy)) * vec2(asp, 1.0), m = (scr - toScreen(vec2(l.x, -0.030 - 1.3 * l.y))) * vec2(asp, 0.55);
        float r = length(o) / (wide * own), k = length(m) / (wide * own);
        float disc = smoothstep(1.0, 0.86, r) * (0.55 + 0.45 * r * r) + 0.30 * smoothstep(1.0, 0.55, k);   // (and in the lake)
        vec3 c = lampCol(i) * l.z * disc * 0.26 * min(1.0, uGlass.y * 1.5) / (0.6 + 0.6 * own);
        clear_ += c; fog += c * 0.75;
      }
    }
    fog /= 1.0 + 0.9 * lum(fog);                       // (it spreads the sun, it does not become one)
    fog = mix(fog, vec3(lum(fog)) * vec3(0.92, 1.0, 1.08), 0.25 * (1.0 - uSky.x)) * (mix(0.78, 0.52, uSky.x) + 0.12 * vnoise(g * 40.0)) + uHaze * mix(0.05, 0.015, uSky.x);
    // the fire lies on the mist, and the glass mirrors it: a flame where it is clear, a glow where it is misted
    fog += fireOn(vec3(g, 0.0), vec3(0.0, 0.0, 1.0)) * 0.045;
    vec3 back = normalize(vec3(uFireAt.xy, -uFireAt.z) - uEye);
    vec2 off = (normalize(d) - back).xy;
    off.x += 0.03 * (vnoise(vec2(off.y * 14.0 - uAir.z * 2.6, 5.0)) - 0.5);   // it licks upwards
    clear_ += uFire * 0.40 * exp(-sq(length(off * vec2(1.0, 0.6)) * 11.0));
    fog += uFire * 0.12 * exp(-sq(length(off * vec2(1.0, 0.75)) * 5.0));
    col = mix(clear_, fog, m);
    // the word: the light comes through it
    float blaze = uWord.z + 1.1 * letterLit(g);
    vec3 bright = clear_ * (1.0 + 0.8 * blaze) + uGlow * blaze * (0.12 + 0.80 * lum(clear_)) * uWord.w;
    col = mix(col, bright, word);
    // water pushed aside by the finger stands along its edge
    float lip = exp(-sq((w.x - 0.022) / 0.016)) * w.y * uWord.y * smoothstep(0.2, 0.7, uGlass.x + 0.3) * (0.4 + 0.9 * vnoise(g * 14.0));
    col = mix(col, soft(scr + vec2(0.0, 0.05), 2.5) * 0.7 + uGlow * (0.05 + 0.10 * uWord.z), lip * 0.7);
    // the beads in the mist
    float wet = smoothstep(0.05, 0.5, uGlass.x) * (1.0 - step(POST, abs(g.x)) * uGlass.z);
    vec3 b1 = beads(g, 5.5, 3.0, wet), b2 = beads(g + 0.37, 11.0, 57.0, wet);
    vec3 b3 = beads(g, 21.0, 11.0, wet);
    if (b3.z > 0.001) col = mix(col, lens(scr, b3.xy), b3.z * 0.6 * (1.0 - 0.6 * word));
    if (b2.z > 0.001) col = mix(col, lens(scr, b2.xy), b2.z * 0.75 * (1.0 - 0.6 * word));
    if (b1.z > 0.001) col = mix(col, lens(scr, b1.xy), b1.z * 0.9 * (1.0 - 0.6 * word));
    // the drops
    col = wetted(col, scr, 1.0 - step(POST, abs(g.x)) * uGlass.z);
    // the cracks: a bright broken edge, and beside it the view a little out of place
    if (uAloft.z > 0.0) {
      float k = min(texture2D(uBeads, scr).b, 1.0);
      if (k > 0.01) {
        float s = hash21(floor(g * 9.0)), side = texture2D(uBeads, scr + vec2(2.0, 1.0) / uRes).b - texture2D(uBeads, scr - vec2(2.0, 1.0) / uRes).b;
        vec3 broken = textureLod(uView, clamp(scr + vec2(0.05, 0.09) * (s - 0.5) + side * 0.06, 0.01, 0.99), 1.0).rgb;
        broken = broken * (0.7 + 1.1 * s) + (uHaze * 0.55 + uGlow * 0.10 + uBolt.z * 1.2 + uSunC * uSunAt.z * 0.8) * (0.35 + s * s);
        col = mix(col, broken, smoothstep(0.05, 0.6, k) * paneAt(g));
      }
    }
    col = mix(open, col, uThrough * mix(1.0 - paneAt(g), 1.0, uAloft.w));
  }
  gl_FragColor = vec4(veiled(col, scr), 1.0);
}`;

// The wood: the frame, the posts, the casements, the sill
const WOOD_VS = /* glsl */ `
attribute float aPart; // 0 fixed, -1 the left casement, 1 the right one
uniform float uOpen;
varying vec3 vP, vN, vO;
void main() {
  vec3 p = position, n = normal;
  if (abs(aPart) > 0.5) {
    float a = aPart * uOpen * 1.25, c = cos(a), s = sin(a), hx = aPart * WIN.y;
    p.x -= hx;
    p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    n = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
    p.x += hx;
  }
  vP = p; vN = n; vO = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const WOOD_FS = /* glsl */ `
varying vec3 vP, vN, vO;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float grain = 0.75 + 0.35 * vnoise(vec2(vO.x * 1.2 + vO.z * 2.0, vO.y * 1.2 + vO.z * 9.0) * vec2(3.0, 9.0));
  vec3 base = mix(mix(vec3(0.30), uHaze, 0.25), vec3(0.56, 0.38, 0.23), uSky.x) * grain;
  float day = uSky.x, front = max(n.z, 0.0), out_ = max(-n.z, 0.0), up = max(n.y, 0.0);
  // the sky's light comes in from outside: it lies on what faces the window and on the sill, less far into the room
  vec3 sky = mix(vec3(0.10, 0.12, 0.145), uHaze * 0.9, day);
  vec3 col = base * sky * (0.10 + 0.9 * out_ + up * 1.1 / (1.0 + 0.3 * max(vP.z, 0.0)) + 0.5 * abs(n.x));
  col += base * uBolt.z * (0.7 * up + 0.4 * abs(n.x));
  // the sun through the glass: the panes and the word lie on the sill
  if (uSunAt.z > 0.01 && up > 0.5) {
    vec2 g = vP.xy + vec2(uSunAt.x, 1.55) * max(vP.z, 0.0);
    float w = wordMask(g) * uWord.y, l = paneAt(g) * mix(mix(0.5, 0.16, mistAt(g)), 1.1 + 0.5 * uWord.z, w);
    col += base * uSunC * uSunAt.z * l * 1.5 * uWord.w;
    col += uSunC * uSunAt.z * l * 0.25 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
  }
  col += uSunC * uSunAt.z * front * base * 0.05 * uWord.w;
  vec3 h = normalize(normalize(uFireAt - vP) + v);
  col += fireOn(vP, n) * (base + 0.5 * pow(max(dot(n, h), 0.0), 40.0));
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;

// Two cups on the sill, warm again by the end: the clay (aPart 0), the tea (1) and the steam (2)
const CUP_VS = /* glsl */ `
attribute float aPart;
varying vec3 vP, vN, vO;
void main() {
  vP = position; vN = normal; vO = vec3(uv, aPart);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const CUP_FS = /* glsl */ `
uniform vec4 uCup, uWord;  // the steam, the ring a kick makes in the tea (its age in beats, its strength), the clock
varying vec3 vP, vN, vO;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP), s = normalize(vec3(uSunAt.xy, -1.0));
  if (!gl_FrontFacing) n = -n;
  float sun = uSunAt.z, a = 1.0;
  vec3 sky = mix(vec3(0.07, 0.08, 0.10), uHaze, uSky.x), col;
  if (vO.z < 0.5) {
    float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.5);
    col = mix(vec3(0.8), uGlow, 0.35) * (sky * (0.10 + 0.8 * max(-n.z, 0.0) + 0.5 * max(n.y, 0.0) + 0.55 * rim) + uSunC * sun * (0.9 * max(dot(n, s), 0.0) + 0.9 * rim) * uWord.w * 0.6 + uBolt.z * 0.4 * rim);
    vec3 h = normalize(normalize(uFireAt - vP) + v);
    col += fireOn(vP, n) * (mix(vec3(0.8), uGlow, 0.2) * 0.8 + 2.0 * pow(max(dot(n, h), 0.0), 60.0));
  } else if (vO.z < 1.5) {
    float r = length(vO.xy - 0.5) * 2.0, w = uCup.z * sin(r * 9.0 - uCup.y * 7.0) * exp(-uCup.y * 1.6);
    col = mix(uGlow, uColB, 0.5) * 0.05 + sky * (0.25 + 0.9 * w) + uSunC * sun * smoothstep(0.75, 1.0, 0.72 + w + 0.25 * vO.y) * 0.9;
  } else {
    // steam: a thin veil that winds upwards
    float up = vO.y, t = uCup.w;
    float bend = (vnoise(vec2(up * 2.2 - t * 0.45, 3.0)) - 0.5) * 1.1 * up + (vnoise(vec2(up * 5.0 - t * 0.8, 9.0)) - 0.5) * 0.35 * up;
    float x = (vO.x - 0.5) * 2.0 - bend, wide = 0.10 + 0.34 * up;
    float veil = exp(-sq(x / wide)) * smoothstep(0.0, 0.10, up) * smoothstep(1.0, 0.35, up) * (0.35 + 0.9 * fbm(vec2(x * 4.0, up * 5.0 - t * 1.1)));
    col = (uHaze * 0.35 + uSunC * sun * 0.40 * uWord.w) * veil * uCup.x;
    a = 0.0;
  }
  gl_FragColor = vec4(col * (1.0 - uVeil.y), a);
}`;

// The curtains: thin cloth, lit by what is behind it
const CLOTH_VS = /* glsl */ `
uniform float uOpen;
varying vec2 vC; varying vec4 vS; varying float vFold; varying vec3 vP;
void main() {
  float side = sign(position.x), u = uv.x, v = uv.y, low = 1.0 - v;   // u: 0 at the wall, 1 at the hem beside the glass
  float puff = (0.10 + uOpen) * low * low * (0.55 + 0.45 * sin(uAir.z * 0.9 + side * 1.3 - low * 2.0));
  float ph = u * 34.0 + 1.2 * sin(v * 2.0 + side) + 0.8 * low * sin(uAir.z * 0.7 + u * 4.0);
  vec3 p = position;
  p.x -= side * puff * (0.4 + 1.1 * u);
  p.z += 0.20 * sin(ph) * (0.6 + 0.5 * low) + puff * 1.4;
  vFold = cos(ph) * 0.5 + 0.5;
  vP = p;
  vC = vec2(u, v);
  vS = projectionMatrix * viewMatrix * vec4(p, 1.0);
  gl_Position = vS;
}`;
const CLOTH_FS = /* glsl */ `
uniform sampler2D uView;
uniform vec4 uWord;
varying vec2 vC; varying vec4 vS; varying float vFold; varying vec3 vP;
void main() {
  vec2 scr = vS.xy / max(vS.w, 1e-3) * 0.5 + 0.5;
  vec3 behind = vec3(0.0);
  for (int i = 0; i < 6; i++) behind += textureLod(uView, clamp(vec2(mix(scr.x, 0.5, 0.35), scr.y + (float(i) - 2.5) * 0.05), 0.02, 0.98), 5.0).rgb / 6.0;
  vec3 col = behind * mix(0.22, 0.75, vFold) * mix(0.65, 1.0, uSky.x);
  col += uSunC * uSunAt.z * mix(0.10, 0.22, uSky.x) * vFold * uWord.w * smoothstep(1.2, 0.2, abs(scr.x - 0.5) * 2.0);
  col += vec3(0.42, 0.38, 0.34) * fireOn(vP, vec3(0.0, 0.0, 1.0)) * mix(0.25, 1.0, vFold);
  col *= 1.0 + 0.5 * smoothstep(0.985, 1.0, vC.x);
  float a = mix(0.96, 0.72, vFold);
  gl_FragColor = vec4(col * (1.0 - uVeil.y) * a, a);
}`;

// The picture on the sill: this same place on its best day, and two who stand there. It keeps its colours in the gray.
const PICTURE_VS = /* glsl */ `
attribute float aPart; // 0 its wood, 1 the picture
varying vec3 vP, vN, vO;
void main() {
  vP = position; vN = normal; vO = vec3(uv, aPart);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const PICTURE_FS = /* glsl */ `
uniform vec4 uWord;
uniform vec3 uFairSky, uFairHaze, uFairLand;   // the day's own colours, whatever the weather
uniform float uFind;
varying vec3 vP, vN, vO;
/** Someone standing at x, so tall, seen from behind and from far away: a head that leans, shoulders, a coat that widens so far. */
float who(vec2 p, float x, float tall, float lean, float wide) {
  p = (p - vec2(x, 0.20)) / tall;
  float y = clamp(p.y / 0.80, 0.0, 1.0), w = mix(wide, 0.055, smoothstep(0.0, 0.62, y)) + 0.075 * smoothstep(0.55, 0.86, y) * smoothstep(1.02, 0.90, y);
  float head = length((p - vec2(lean, 0.895)) * vec2(1.0, 0.85)) - 0.068;
  return min(head, max(abs(p.x) - w, max(-p.y, p.y - 0.84))) * tall;
}
void main() {
  vec3 n = normalize(vN), sky = mix(vec3(0.07, 0.08, 0.10), uHaze, uSky.x), col;
  float lit = 0.20 + 0.55 * uSky.x + 1.1 * uFind * uWord.w;
  if (vO.z < 0.5) {
    col = vec3(0.34) * (sky * (0.25 + 0.7 * max(n.y, 0.0) + 0.4 * abs(n.x)) + uSunC * uFind * (0.35 + 0.8 * max(n.y, 0.0)) * uWord.w) + uBolt.z * 0.05;
  } else {
    vec2 p = vec2(vO.x * 1.36, vO.y);
    vec3 c = mix(uFairHaze * 1.15, uFairSky * 1.4, smoothstep(0.35, 1.0, p.y));
    c += uSunC * (0.9 * smoothstep(0.075, 0.06, length(p - vec2(0.42, 0.72))) + 0.25 * exp(-length(p - vec2(0.42, 0.72)) * 6.0));
    float hill = 0.42 + 0.07 * sin(p.x * 4.0 + 0.6) + 0.03 * sin(p.x * 11.0);
    c = mix(c, mix(uFairLand, uFairHaze, 0.45), smoothstep(0.014, -0.014, p.y - hill));
    c = mix(c, uFairHaze * (0.9 + 0.3 * sin(p.y * 220.0)), smoothstep(0.014, -0.014, p.y - 0.36));
    float ground = 0.24 + 0.03 * sin(p.x * 3.0 + 2.0);
    c = mix(c, uFairLand * (1.1 + 1.2 * vnoise(p * vec2(70.0, 25.0))), smoothstep(0.014, -0.014, p.y - ground));
    float crown = length((p - vec2(1.02, 0.66)) * vec2(1.0, 1.25)) - 0.165 - 0.05 * fbm(p * 26.0);
    c = mix(c, mix(uFairLand * 1.7, uGlow * 0.8, 0.35 + 0.5 * vnoise(p * 34.0)) * (0.55 + 0.75 * smoothstep(0.50, 0.85, p.y)), smoothstep(0.006, -0.006, crown));
    c = mix(c, uFairLand * 0.18, smoothstep(0.004, -0.004, max(abs(p.x - 1.02) - 0.014, abs(p.y - 0.38) - 0.17)));
    float two = min(min(who(p, 0.700, 0.36, 0.030, 0.085), who(p, 0.785, 0.32, -0.045, 0.17)), max(abs(p.x - 0.742) - 0.03, abs(p.y - 0.355) - 0.006));   // hand in hand
    c = mix(c, vec3(0.012), smoothstep(0.005, -0.005, two));
    c *= 0.86 + 0.20 * vnoise(p * vec2(9.0, 30.0)) - 0.35 * dot(vO.xy - 0.5, vO.xy - 0.5);   // printed, a while ago
    float mat_ = min(min(vO.x, 1.0 - vO.x) * 1.36, min(vO.y, 1.0 - vO.y));
    c = mix(vec3(0.42) * mix(sky * 2.0, vec3(1.0), 0.25), c, smoothstep(0.055, 0.060, mat_));
    col = c * (lit + fireOn(vP, n)) + uSunC * uFind * 0.30 * smoothstep(0.35, 0.0, abs(vO.x + vO.y * 0.6 - 0.95)) * uWord.w + uBolt.z * 0.10;   // and the light slides over its glass
  }
  col += fireOn(vP, n) * (vO.z < 0.5 ? vec3(0.34) : vec3(0.05));
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;

// The window in pieces: each turns away from the blow, into the room and past us, with the bit of mist and word it had
const SHARD_VS = /* glsl */ `
attribute vec3 aMid;   // the piece's middle on the glass, and a number of its own
attribute vec3 aCorner;
uniform float uBroke;  // seconds since
varying vec2 vG; varying vec3 vC, vN; varying float vR;
void main() {
  float r = aMid.z, far = length(aMid.xy - BLOW), near = exp(-far * 0.30);
  vec2 away = (aMid.xy - BLOW) / max(far, 0.05);
  float s = 1.9 * (1.0 - exp(-uBroke * 0.9));          // it bursts, then hangs
  vec3 mid = vec3(aMid.xy, 0.0) + vec3(away * (0.6 + 2.6 * fract(r * 7.3)) * (0.35 + near), (0.5 + 3.0 * near) * (0.25 + fract(r * 3.1))) * s;
  mid.y -= 0.35 * uBroke * uBroke;
  vec3 axis = normalize(vec3(fract(r * 11.3) - 0.5, fract(r * 5.7) - 0.5, 0.6 * fract(r * 2.3) + 0.05));
  float a = (1.0 + 5.0 * fract(r * 13.7)) * s, c = cos(a), n = sin(a);
  vec3 v = vec3(position.xy - aMid.xy, 0.0), z = vec3(0.0, 0.0, 1.0);
  v = v * c + cross(axis, v) * n + axis * dot(axis, v) * (1.0 - c);
  vN = z * c + cross(axis, z) * n + axis * axis.z * (1.0 - c);
  vG = position.xy; vC = aCorner; vR = r;
  gl_Position = projectionMatrix * viewMatrix * vec4(mid + v, 1.0);
}`;
const SHARD_FS = /* glsl */ `
uniform sampler2D uView;
uniform float uBroke;
varying vec2 vG; varying vec3 vC, vN; varying float vR;
void main() {
  if (paneAt(vG) < 0.5) discard;
  vec2 scr = gl_FragCoord.xy / uRes;
  vec3 n = normalize(vN);
  float rim = smoothstep(0.07, 0.0, min(vC.x, min(vC.y, vC.z))), w = wordMask(vG);
  vec3 behind = textureLod(uView, clamp(scr + n.xy * 0.42, 0.01, 0.99), 1.5).rgb;
  float glint = pow(abs(n.x * 0.6 + n.y * 0.7 + n.z * 0.3), 18.0);
  vec3 col = behind * 0.75 + uHaze * 0.06 + (mix(uGlow, vec3(1.0), 0.5)) * (0.26 * rim + 1.1 * glint) * (0.45 + uBolt.z * 0.9) + uGlow * w * (0.45 + 0.5 * uBolt.z);
  float a = clamp(0.62 + 0.3 * rim + 0.5 * w + 0.5 * glint, 0.0, 1.0) * smoothstep(3.6, 2.2, uBroke);
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;

// What whirls round us up there: leaves off the tree, slivers of the window, rain. It comes from ahead and passes us.
const WHIRL_VS = /* glsl */ `
attribute vec4 aRnd;
uniform vec3 uWhirl;   // how much, the way flown, how far it has turned (both go with the beat)
varying vec2 vP; varying vec3 vK;
void main() {
  float f = fract(aRnd.x + uWhirl.y * (0.6 + 0.8 * aRnd.w)), deep = 34.0 * (1.0 - f) + 0.6;
  float arm = step(0.30, fract(aRnd.w * 7.0)), spread = (aRnd.z - 0.5) * mix(6.2832, 0.9, arm);   // most of it in three arms that wind towards us
  float r = mix(0.9 + 11.0 * pow(aRnd.y, 0.7), 2.2 + 2.4 * aRnd.y, arm), a = floor(fract(aRnd.w * 31.0) * 3.0) * 2.0944 + spread + deep * 0.17 + uWhirl.z * mix(0.6 + 5.0 / (1.0 + r), 1.5, arm);
  vec3 c = vec3(cos(a) * r, sin(a) * r * 0.8, -deep), along = normalize(vec3(-sin(a) * 1.3, cos(a), 1.1));
  float kind = step(0.35, aRnd.w) + step(0.55, aRnd.w);      // 0 a leaf, 1 a sliver, 2 rain
  float turn = uWhirl.z * (3.0 + 9.0 * aRnd.y) + aRnd.z * 40.0;
  vec3 v = kind < 1.5
    ? (vec3(cos(turn), sin(turn), 0.0) * position.x + vec3(-sin(turn), cos(turn), 0.0) * position.y * (0.2 + 0.5 * abs(sin(turn * 0.7)))) * (kind < 0.5 ? 0.085 : 0.05)
    : along * position.x * 0.55 + vec3(along.y, -along.x, 0.0) * position.y * 0.010;
  vP = position.xy;
  vK = vec3(kind, uWhirl.x * smoothstep(0.12, 0.45, f) * smoothstep(1.2, 4.5, deep) * step(aRnd.x * 0.98, uWhirl.x), abs(sin(turn * 1.3)));
  gl_Position = projectionMatrix * vec4(c + v, 1.0);
}`;
const WHIRL_FS = /* glsl */ `
varying vec2 vP; varying vec3 vK;
void main() {
  float a; vec3 col;
  if (vK.x < 0.5) { a = smoothstep(1.0, 0.8, length(vec2(vP.x, vP.y * (1.0 + 0.5 * vP.x)))); col = mix(uColB, uGlow, 0.35) * (0.02 + 0.10 * vK.z * vK.z + uBolt.z * 0.30); }
  else if (vK.x < 1.5) { a = smoothstep(1.0, 0.85, abs(vP.x) + abs(vP.y)) * (0.35 + 0.65 * vK.z); col = mix(uGlow, vec3(1.0), 0.5) * (0.12 + 0.9 * pow(vK.z, 6.0) + uBolt.z); }
  else { a = (1.0 - vP.y * vP.y) * (1.0 - vP.x * vP.x) * 0.55; col = vec3(0.16, 0.185, 0.22) + uHaze * 0.25 + uBolt.z * 0.6; }
  a *= vK.y;
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;

// The shafts, laid over the room
const SHAFT_FS = /* glsl */ `
uniform sampler2D uShafts;
uniform float uShaft, uFind;
uniform vec4 uBeam;    // the one ray: from (the sun), to (the picture), on the screen
varying vec2 vUv;
void main() {
  vec2 scr = gl_FragCoord.xy / uRes;
  vec2 e = 0.75 / vec2(textureSize(uShafts, 0));
  float s = 0.25 * (texture2D(uShafts, scr + e).r + texture2D(uShafts, scr - e).r + texture2D(uShafts, scr + vec2(e.x, -e.y)).r + texture2D(uShafts, scr + vec2(-e.x, e.y)).r);
  float dust = 0.7 + 0.6 * fbm(scr * vec2(5.0, 3.0) + vec2(uAir.z * 0.03, -uAir.z * 0.02));
  if (uFind > 0.0) {
    vec2 asp = vec2(uRes.x / uRes.y, 1.0), a = uBeam.xy * asp, u = uBeam.zw * asp - a, p = scr * asp - a;
    float l = max(length(u), 1e-3), x = dot(p, u) / (l * l), off = abs(p.x * u.y - p.y * u.x) / l, wide = mix(0.012, 0.085, clamp(x, 0.0, 1.2));
    s += uFind * 1.25 * smoothstep(1.0, 0.30, off / wide) * smoothstep(0.0, 0.06, x) * smoothstep(1.12, 0.95, x);
  }
  gl_FragColor = vec4(mix(uSunC, uGlow, 0.35) * s * uShaft * dust * (1.0 - uVeil.x) * (1.0 - uVeil.y), 1.0);
}`;

// ---------------------------------------------------------------------------
// Geometry

/** The window's wood as boxes: middle, size, part (WOOD_VS). */
function wood(): THREE.BufferGeometry {
  const list: number[][] = [], mid = (WIN[2] + WIN[3]) / 2, high = WIN[3] - WIN[2], wide = WIN[1] - WIN[0];
  const box = function (x: number, y: number, z: number, w: number, h: number, d: number, part = 0): void { list.push([x, y, z, w, h, d, part]); };
  // the reveal, the outer frame
  box(WIN[0] - 0.3, mid, 0.1, 0.6, high + 1.2, 1.4); box(WIN[1] + 0.3, mid, 0.1, 0.6, high + 1.2, 1.4);
  box(0, WIN[3] + 0.3, 0.1, wide + 1.2, 0.6, 1.4);
  // the posts and the bar
  for (const s of [-1, 1]) { box(s * POST, mid, 0, 0.34, high, 0.5); box(s * POST, mid, 0.27, 0.16, high, 0.1); }
  box(0, BAR, 0, wide, 0.24, 0.46); box(0, BAR, 0.25, wide, 0.1, 0.08);
  // the casements: a frame each, on its hinge at the outer side
  for (const s of [-1, 1]) {
    const x0 = POST + 0.17, x1 = WIN[1], xm = s * (x0 + x1) / 2, w = x1 - x0, ym = (WIN[2] + BAR - 0.12) / 2, h = BAR - 0.12 - WIN[2];
    box(s * (x0 + 0.11), ym, -0.05, 0.22, h, 0.22, s); box(s * (x1 - 0.11), ym, -0.05, 0.22, h, 0.22, s);
    box(xm, WIN[2] + 0.13, -0.05, w, 0.26, 0.22, s); box(xm, BAR - 0.23, -0.05, w, 0.22, 0.22, s);
  }
  // the sill: a deep board with a round nose
  box(0, WIN[2] - 0.2, 2.1, wide + 2.4, 0.4, 5.2); box(0, WIN[2] - 0.32, 4.75, wide + 2.4, 0.5, 0.2);
  const geos = list.map(function (b) {
    const g = new THREE.BoxGeometry(b[3], b[4], b[5]);
    g.translate(b[0], b[1], b[2]);
    return { g, part: b[6] };
  });
  return merge(geos);
}
function merge(all: Array<{ g: THREE.BufferGeometry; part: number }>): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], tex: number[] = [], part: number[] = [], idx: number[] = [];
  all.forEach(function (a) {
    const at = pos.length / 3, p = a.g.getAttribute('position'), n = a.g.getAttribute('normal'), t = a.g.getAttribute('uv'), ix = a.g.index!;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); tex.push(t.getX(i), t.getY(i)); part.push(a.part); }
    for (let i = 0; i < ix.count; i++) idx.push(at + ix.getX(i));
    a.g.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}
/** `count` quads from -1 to 1 with buffers of their own, written each frame. */
function quads(count: number, sizes: { [name: string]: number }): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  Object.keys(sizes).forEach(function (k) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * sizes[k]), sizes[k]);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, a);
  });
  g.instanceCount = 1;
  return g;
}

/** The cups, one a little behind the other: x, z, how far the handle is turned. */
const CUPS = [[2.55, 1.75, 0.6], [3.55, 1.35, 2.5]];
/** Their clay and tea, and apart from them the steam, which hides nothing. */
function cups(): { china: THREE.BufferGeometry; steam: THREE.BufferGeometry } {
  const steams: Array<{ g: THREE.BufferGeometry; part: number }> = [], all: Array<{ g: THREE.BufferGeometry; part: number }> = [], y = WIN[2];
  const turn = function (points: number[][]): THREE.LatheGeometry { return new THREE.LatheGeometry(points.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), 36); };
  CUPS.forEach(function (c) {
    const put = function (g: THREE.BufferGeometry, part: number): void { g.translate(c[0], y, c[1]); all.push({ g, part }); };
    put(turn([[0, 0.05], [0.24, 0.05], [0.30, 0.09], [0.62, 0.13], [0.64, 0.16], [0.30, 0.13], [0, 0.12]]), 0);   // the saucer, then the cup
    put(turn([[0, 0.14], [0.22, 0.14], [0.31, 0.24], [0.38, 0.48], [0.40, 0.76], [0.375, 0.76], [0.35, 0.5], [0.28, 0.26], [0, 0.2]]), 0);
    const h = new THREE.TorusGeometry(0.17, 0.035, 8, 20, Math.PI * 1.1);
    h.rotateZ(-Math.PI * 0.55); h.translate(0.40, 0.47, 0); h.rotateY(c[2]);
    put(h, 0);
    const tea = new THREE.CircleGeometry(0.36, 32);
    tea.rotateX(-Math.PI / 2); tea.translate(0, 0.66, 0);
    put(tea, 1);
    const steam = new THREE.PlaneGeometry(1.5, 3.0);
    steam.translate(c[0], y + 2.22, c[1]);
    steams.push({ g: steam, part: 2 });
  });
  return { china: merge(all), steam: merge(steams) };
}
/** The two curtains, a sheet of cloth each; uv.x runs from the wall to the hem beside the glass. */
function curtains(): THREE.BufferGeometry {
  return merge([-1, 1].map(function (s) {
    const g: THREE.BufferGeometry = new THREE.PlaneGeometry(1, 1, 90, 24), at = g.getAttribute('position');
    for (let i = 0; i < at.count; i++) { const u = at.getX(i) + 0.5, v = at.getY(i) + 0.5; at.setXYZ(i, s * lerp(11.6, 6.7, u), lerp(-4.15, 5.6, v), 1.3); }
    return { g, part: s };
  }));
}
/** The picture on the sill, leaning back a little: its middle, and half its size. */
const PICTURE = [-3.05, WIN[2] + 1.0, 1.5], PIC_W = 1.30, PIC_H = 0.96;
function picture(): THREE.BufferGeometry {
  const all: Array<{ g: THREE.BufferGeometry; part: number }> = [];
  const put = function (g: THREE.BufferGeometry, x: number, y: number, z: number, part: number): void { g.translate(x, y, z); g.rotateX(-0.10); g.translate(PICTURE[0], PICTURE[1], PICTURE[2]); all.push({ g, part }); };
  for (const s of [-1, 1]) { put(new THREE.BoxGeometry(0.13, 2 * PIC_H + 0.13, 0.14), s * PIC_W, 0, 0, 0); put(new THREE.BoxGeometry(2 * PIC_W, 0.13, 0.14), 0, s * PIC_H, 0, 0); }
  put(new THREE.PlaneGeometry(2 * PIC_W, 2 * PIC_H), 0, 0, 0.02, 1);
  return merge(all);
}
/**
 * How the window breaks: rings and spokes round the blow, crooked. `cracks`: x0, y0, x1, y1, its turn (0 to 1), its half
 * width; `shards`: three corners each. The shards' sides are the cracks.
 */
export function fracture(): { cracks: number[][]; shards: number[][][] } {
  let k = 77;
  const rnd = function (): number { k = (k * 16807) % 2147483647; return k / 2147483647; };
  const R = [0, 0.30, 0.72, 1.3, 2.1, 3.1, 4.5, 6.3, 9, 12.5], N = 19, at: number[][][] = [];
  const spoke = Array.from({ length: N }, function (_, j) { return (j + 0.7 * (rnd() - 0.5)) / N * TAU; });
  R.forEach(function (r, i) { at.push(spoke.map(function (a) { const t = a + 0.16 * (rnd() - 0.5), q = r * (1 + 0.30 * (rnd() - 0.5)); return i ? [BLOW[0] + Math.cos(t) * q, BLOW[1] + Math.sin(t) * q] : BLOW; })); });
  const cracks: number[][] = [], shards: number[][][] = [], last = R.length - 1;
  for (let i = 0; i < last; i++) for (let j = 0; j < N; j++) {
    const a = at[i][j], b = at[i + 1][j], c = at[i + 1][(j + 1) % N], d = at[i][(j + 1) % N], first = j === 3 || j === 11;
    cracks.push([a[0], a[1], b[0], b[1], first ? 0.012 * i : 0.14 + 0.52 * i / last + 0.26 * rnd(), first ? 0.016 : 0.010]);
    if (i > 0) cracks.push([a[0], a[1], d[0], d[1], 0.26 + 0.55 * i / last + 0.13 * rnd(), 0.009]);
    if (i === 0) shards.push([a, b, c]); else if (rnd() < 0.5) shards.push([a, b, c], [a, c, d]); else shards.push([a, b, d], [b, c, d]);
  }
  const inside = function (t: number[][]): boolean { return t.some(function (q) { return q[0] > WIN[0] && q[0] < WIN[1] && q[1] > WIN[2] && q[1] < WIN[3]; }); };
  return { cracks, shards: shards.filter(inside) };
}
const WHIRLS = 2600;
const BOLT_SEGS = 96;
/** Where the tree stands (x, distance), and the branch the swing hangs from (left of the trunk, how high, how long its ropes). */
const TREE = [2.0, 7.2], SWING = [-0.40, 0.80, 0.62];
/** The meadow: aAt and aHow of every card (MEADOW_VS), the far ones first. The same meadow every time. */
export function meadow(): number[][] {
  let k = 1;
  const rnd = function (): number { k = (k * 16807) % 2147483647; return k / 2147483647; };
  const all: number[][] = [];
  const reach = 0.95;
  for (let i = 0; i < 15000; i++) {
    const z = 1.9 * Math.pow(9.4 / 1.9, Math.pow(rnd(), 0.8)), x = (rnd() * 2 - 1) * reach * z;
    if (-1 / z > shoreAt(x / z) + 0.012) continue;   // that is the lake
    all.push([x, 0, z, 0, (0.10 + 0.16 * rnd()) * (0.6 + 0.4 * z / 5), 0.006 + 0.006 * rnd(), (rnd() - 0.5) * 0.9, rnd()]);
  }
  for (let i = 0; i < 900; i++) {
    const z = 2.0 * Math.pow(8.0 / 2.0, Math.pow(rnd(), 0.7)), x = (rnd() * 2 - 1) * reach * z;
    if (-1 / z > shoreAt(x / z) - 0.002) continue;
    const l = 0.17 + 0.16 * rnd(), lean = (rnd() - 0.5) * 0.5, q = rnd();
    all.push([x, 0, z, 0, l, 0.004, lean, q], [x, 0, z - 0.001, 1, l, 0.030 + 0.022 * rnd(), lean, q]);
  }
  // the tree
  const branch = function (x: number, y: number, a: number, l: number, w: number, deep: number): void {
    const x1 = x + Math.sin(a) * l, y1 = y + Math.cos(a) * l;
    all.push([x, y, TREE[1] + 0.001 * deep, 2, l * 1.04, w, a, rnd()]);
    if (deep >= 3) for (let i = 0; i < 16; i++) {
      const u = rnd(), t = rnd() * 6.283, d = 0.17 * Math.sqrt(rnd()), light = c01(0.35 + 0.45 * Math.sin(t) * d / 0.17 + 0.4 * (rnd() - 0.3));
      all.push([lerp(x, x1, u) + Math.cos(t) * d, lerp(y, y1, u) + Math.sin(t) * d * 0.8, TREE[1] - 0.05 - 0.04 * rnd(), 3, 0.026 + 0.016 * rnd(), 0.013 + 0.006 * rnd(), rnd() * 6.283, light]);
    }
    if (deep >= 6) return;
    const n = deep === 0 ? 3 : 2;
    for (let i = 0; i < n; i++) branch(x1, y1, a * 0.8 + ((i + 0.5) / n - 0.5) * (deep === 0 ? 1.9 : 1.25) + (rnd() - 0.5) * 0.35, l * (deep === 0 ? 0.62 : 0.76 + 0.1 * rnd()), w * 0.62, deep + 1);
  };
  branch(TREE[0], -0.02, 0.05, 0.52, 0.055, 0);
  const sx = TREE[0] + SWING[0], sz = TREE[1] - 0.02;
  all.push([TREE[0] - 0.02, SWING[1] - 0.10, TREE[1], 2, 0.62, 0.022, -1.36, 0.5]);
  all.push([sx, SWING[1], sz, 4, SWING[2], 0.0035, -0.075, 0.1], [sx, SWING[1], sz, 4, SWING[2], 0.0035, 0.075, 0.1], [sx, SWING[1], sz, 4, SWING[2], 0.010, 0.10, 0.9]);
  for (let i = 0; i < 9; i++) all.push([0, 2.4 + 1.5 * rnd(), 9.0 + rnd(), 5, 0.10 + 0.07 * rnd(), 0, 0, rnd()]);
  return all.sort(function (p, q) { return q[2] - p[2]; });
}

// ---------------------------------------------------------------------------

export class RainWindow extends Base {
  name = 'Rain Window';
  kind: Kind = 'both';
  bloom = 0.8;
  split = 0.15;
  camera = persp(40);
  /** It tells its own story; the sun through the letters is its own bang. */
  story = { drop: 'own' as const };
  /** It leaves behind mist that closes over the glass, and comes in as that mist lifts. */
  moves: Moves = {
    arrive: { break: { own: 6, under: 'fade' }, phrase: { own: 6, under: 'fade' }, return: { own: 3, under: 'fade' } },
    exit: { return: { own: 3, under: 'fade' }, phrase: { own: 8, under: 'fade' } },
  };

  private look: Look = lookFor(STORY_AT_REST, {} as Look);
  private want: Look = Object.assign({}, this.look);
  private rig: Rig = { x: 0, y: 0, z: 12, lx: 0, ly: 0, lz: 0 };
  private whole = true;      // the window, on the frame before
  private broke = 99;        // seconds since the window broke
  private way = 0;           // how far we have flown through the clouds, and what whirls there has turned
  private turned = 0;
  private at = new THREE.Vector3(0, 0, 12);
  private to = new THREE.Vector3();
  private told: Story = Object.assign({}, STORY_AT_REST);
  private was: Chapter | null = null;
  private snap = true;
  private lastFrame = -Infinity;
  private best = 0;          // the best weather so far: it does not get worse again
  private hit = 99;          // beats since the sun came through
  private clock = 0;         // the weather's own seconds
  private drift = 0;
  private ring = 99;         // beats since the lake was struck
  private struck = 99;       // seconds since the lightning, and what it was
  private strike: Strike = { near: 0, gain: 0, bolt: false };
  private boltSeed = 1;
  private dripDue = 0;
  private stabs = new Stabs();
  private stab = 99;         // seconds since a stab of the synth, how many there were, and beats without one in this breakdown
  private heard = 0;
  private without = 0;
  private pen = 0;           // the finger: how many strokes it has written, how many it is asked for, how clear they stand
  private penTo = 0;
  private penInk = 1;
  // What the hits have lit: three thirds of the lamps, the glow in the clouds, the fire's flare (ANSWER). `given` goes out as
  // soon as it is given; `lights` follows it through `half`, so that the first frame of a flash is never its largest step
  private given = new Float32Array(5); private half = new Float32Array(5); private lights = new Float32Array(5);
  private lit = 0;           // the brightest third of the lamps
  private rollAt = 0;        // where the glow in the clouds is
  private heat = 0;          // how hot fast hits have made the fire
  private water = new Water();
  private fresh = true;      // the film is still to be made from the water's past

  private w = {
    uEye: { value: new THREE.Vector3() }, uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) }, uCamF: { value: new THREE.Vector3(0, 0, -1) },
    uStab: { value: new THREE.Vector4() }, uRollAt: { value: 0 }, uFireAt: { value: new THREE.Vector3() }, uFire: { value: new THREE.Vector3() }, uLamps: { value: 1 }, uVeil: { value: new THREE.Vector2() }, uTan: { value: new THREE.Vector2(0.65, 0.364) }, uSky: { value: new THREE.Vector4(0, 1, 1, 1) }, uSunAt: { value: new THREE.Vector4(0.05, 0.24, 0, 0) },
    uAir: { value: new THREE.Vector4() }, uBolt: { value: new THREE.Vector4() }, uAloft: { value: new THREE.Vector4(0, 0, 0, 1) },
    uZenith: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Vector3() }, uLand: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
  };
  private glass = { uFilm: { value: null as THREE.Texture | null }, uStroke: { value: strokeTexture() as THREE.Texture }, uSdf: U.uSdf, uGlass: { value: new THREE.Vector4() }, uWord: { value: new THREE.Vector4() } };
  private uWater = { value: new THREE.Vector4() };
  private uSway = { value: new THREE.Vector4() };
  private uCup = { value: new THREE.Vector4() };
  private uCloudWord = { value: new THREE.Vector4(-0.10, 0.215, 0.24, 0) };
  private uFairSky = { value: new THREE.Vector3() };
  private uFairHaze = { value: new THREE.Vector3() };
  private uFairLand = { value: new THREE.Vector3() };
  private uFind = { value: 0 };
  private uBeam = { value: new THREE.Vector4() };
  private uBroke = { value: 99 };
  private uWhirl = { value: new THREE.Vector3() };
  private uLens = { value: 0 };
  private uShake = { value: 0 };
  private uThrough = { value: 1 };
  private uOpen = { value: 0 };
  private uShaft = { value: 0 };
  private uKeep = { value: 0 };

  private clouds = target(1280, 500);
  private view = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private drops = target(16, 16);
  private film = target(2048, 1024);
  private rays = [target(16, 16), target(16, 16), target(16, 16)];

  private cloudPass: THREE.Scene;
  private viewPass: THREE.Scene;
  private dropPass = new THREE.Scene();
  private filmPass = new THREE.Scene();
  private sourcePass: THREE.Scene;
  private smears: THREE.Scene[];
  private dropGeo = quads(DROPS, { aDrop: 4, aSeed: 1 });
  private wipeGeo = quads(WIPES, { aSeg: 4, aHow: 2 });
  private boltGeo = quads(BOLT_SEGS, { aSeg: 4, aHow: 2 });
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    super();
    this.glass.uFilm.value = this.film.texture;
    const common = GLSL_COMMON + WORLD;
    const mat = (vs: string, fs: string, own: { [name: string]: THREE.IUniform }, how: object): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, own, this.w, U), vertexShader: vs, fragmentShader: common + fs }, how));
    const plain = { depthTest: false, depthWrite: false };
    const full = function (m: THREE.ShaderMaterial, order = 0): THREE.Mesh { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; q.renderOrder = order; return q; };
    const alone = function (o: THREE.Object3D): THREE.Scene { const s = new THREE.Scene(); s.add(o); return s; };
    const add = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthTest: false, depthWrite: false };

    this.cloudPass = alone(full(mat(FULL_VS, CLOUD_FS, { uPuffs: { value: cloudNoise() } }, plain)));
    this.viewPass = alone(full(mat(FULL_VS, VIEW_FS, { uClouds: { value: this.clouds.texture }, uSdf: U.uSdf, uWater: this.uWater, uCloudWord: this.uCloudWord }, plain)));
    const bolt = new THREE.Mesh(this.boltGeo, mat(common + BOLT_VS, BOLT_FS, {}, Object.assign({}, add, { blendSrc: THREE.OneMinusDstAlphaFactor, side: THREE.DoubleSide })));
    bolt.frustumCulled = false; bolt.renderOrder = 1;
    this.viewPass.add(bolt);

    const cards = meadow(), green = quads(cards.length, { aAt: 4, aHow: 4 }), foot = green.getAttribute('aAt') as THREE.InstancedBufferAttribute, how = green.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    cards.forEach(function (c, i) { foot.setXYZW(i, c[0], c[1], c[2], c[3]); how.setXYZW(i, c[4], c[5], c[6], c[7]); });
    green.instanceCount = cards.length;
    const field = new THREE.Mesh(green, mat(common + MEADOW_VS, MEADOW_FS, { uSway: this.uSway }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    field.frustumCulled = false; field.renderOrder = 2;
    this.viewPass.add(field);

    this.field = field;

    const drops = new THREE.Mesh(this.dropGeo, mat(common + DROP_VS, DROP_FS, { uShake: this.uShake, uLens: this.uLens }, add));
    drops.frustumCulled = false;
    this.dropPass.add(drops);
    const broken = fracture(), lines = quads(broken.cracks.length, { aSeg: 4, aHow: 2 });
    broken.cracks.forEach(function (c, i) { (lines.getAttribute('aSeg') as THREE.InstancedBufferAttribute).setXYZW(i, c[0], c[1], c[2], c[3]); (lines.getAttribute('aHow') as THREE.InstancedBufferAttribute).setXY(i, c[4], c[5]); });
    lines.instanceCount = broken.cracks.length;
    this.cracks = new THREE.Mesh(lines, mat(common + CRACK_VS, CRACK_FS, {}, Object.assign({}, add, { side: THREE.DoubleSide })));
    this.cracks.frustumCulled = false;
    this.dropPass.add(this.cracks);

    this.filmPass.add(full(new THREE.ShaderMaterial({ uniforms: { uKeep: this.uKeep }, vertexShader: FULL_VS, fragmentShader: FADE_FS,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false }), 0));
    const wipes = new THREE.Mesh(this.wipeGeo, mat(common + WIPE_VS, WIPE_FS, {}, Object.assign({}, add, { blendEquation: THREE.MaxEquation, side: THREE.DoubleSide })));
    wipes.frustumCulled = false; wipes.renderOrder = 1;
    this.filmPass.add(wipes);

    this.sourcePass = alone(full(mat(FULL_VS, GLASS + SOURCE_FS, this.glass, plain)));
    const centre = { value: new THREE.Vector2(0.5, 0.6) };
    this.uCentre = centre;
    this.smears = [0.62, 0.62 / 20].map((long, i) => alone(full(mat(FULL_VS, SMEAR_FS, { uFrom: { value: this.rays[i].texture }, uCentre: centre, uLong: { value: long } }, plain))));

    // What the page draws: the glass, the wood, the shafts
    const own = Object.assign({ uView: { value: this.view.texture }, uBeads: { value: this.drops.texture }, uThrough: this.uThrough, uLens: this.uLens }, this.glass);
    this.scene.add(full(mat(FULL_VS, GLASS + PANE_FS, own, plain), -10));
    this.frame = new THREE.Mesh(wood(), mat(common + WOOD_VS, GLASS + WOOD_FS, Object.assign({ uOpen: this.uOpen }, this.glass), {}));
    this.frame.frustumCulled = false;
    const over = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide };
    const inRoom = { uWord: this.glass.uWord };
    const two = cups(), cupOf = Object.assign({ uCup: this.uCup }, inRoom);
    const china = new THREE.Mesh(two.china, mat(common + CUP_VS, CUP_FS, cupOf, over)), steam = new THREE.Mesh(two.steam, mat(common + CUP_VS, CUP_FS, cupOf, Object.assign({}, over, { depthWrite: false })));
    const cloth = new THREE.Mesh(curtains(), mat(common + CLOTH_VS, CLOTH_FS, Object.assign({ uView: { value: this.view.texture }, uOpen: this.uOpen }, inRoom), Object.assign({ depthWrite: false }, over)));
    const photo = new THREE.Mesh(picture(), mat(common + PICTURE_VS, PICTURE_FS, Object.assign({ uFairSky: this.uFairSky, uFairHaze: this.uFairHaze, uFairLand: this.uFairLand, uFind: this.uFind }, inRoom), {}));
    [this.frame, photo, cloth, china, steam].forEach((o, i) => { o.frustumCulled = false; o.renderOrder = i; this.room.add(o); });
    this.scene.add(this.room);

    // The window in pieces, and what whirls up there
    const pg = new THREE.BufferGeometry(), at: number[] = [], mid: number[] = [], corner: number[] = [];
    broken.shards.forEach(function (t, i) {
      const x = (t[0][0] + t[1][0] + t[2][0]) / 3, y = (t[0][1] + t[1][1] + t[2][1]) / 3;
      t.forEach(function (q, k) { at.push(q[0], q[1], 0); mid.push(x, y, 1 + hash(i * 1.7)); corner.push(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0); });
    });
    pg.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    pg.setAttribute('aMid', new THREE.Float32BufferAttribute(mid, 3));
    pg.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 3));
    this.shards = new THREE.Mesh(pg, mat(common + SHARD_VS, GLASS + SHARD_FS, Object.assign({ uView: { value: this.view.texture }, uBroke: this.uBroke }, this.glass), Object.assign({ depthWrite: false }, over)));
    const wg = quads(WHIRLS, { aRnd: 4 }), rnd = wg.getAttribute('aRnd') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < WHIRLS; i++) rnd.setXYZW(i, hash(i * 1.31), hash(i * 2.17 + 3), hash(i * 3.73 + 7), hash(i * 5.11 + 1));
    wg.instanceCount = WHIRLS;
    this.whirl = new THREE.Mesh(wg, mat(common + WHIRL_VS, WHIRL_FS, { uWhirl: this.uWhirl }, Object.assign({}, over, { depthTest: false, depthWrite: false })));
    [this.whirl, this.shards].forEach((o, i) => { o.frustumCulled = false; o.renderOrder = 8 + i; this.scene.add(o); });
    this.scene.add(full(mat(FULL_VS, SHAFT_FS, { uShafts: { value: this.rays[2].texture }, uShaft: this.uShaft, uFind: this.uFind, uBeam: this.uBeam }, add), 20));
    this.enter();
  }
  private uCentre: { value: THREE.Vector2 };
  private frame: THREE.Mesh;
  private field: THREE.Mesh;
  private cracks: THREE.Mesh;
  private shards: THREE.Mesh;
  private whirl: THREE.Mesh;
  private room = new THREE.Group();   // all that stands on our side of the glass

  /** The passes it draws by itself, for the page's warm-up. */
  passScenes(): THREE.Object3D[] { return [this.cloudPass, this.viewPass, this.dropPass, this.filmPass, this.sourcePass].concat(this.smears); }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.view.setSize(w, h);
    this.drops.setSize(w, h);
    for (const r of this.rays) r.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
  }

  enter(): void {
    this.snap = this.whole = true;
    this.was = null;
    this.best = 0;
    this.hit = this.ring = this.struck = this.broke = 99;
    this.clock = this.drift = this.dripDue = this.way = this.turned = this.toldDrops = 0;
    this.strike = { near: 0, gain: 0, bolt: false };
    this.boltSeed = 1;
    this.stabs = new Stabs();
    this.stab = 99; this.penInk = 1; this.penBy = false;
    this.heard = this.without = this.pen = this.penTo = this.rollAt = this.heat = this.lit = this.penAt = 0;
    this.given.fill(0); this.half.fill(0); this.lights.fill(0);
    this.water.begin(4711);
    this.fresh = true;
  }

  update(f: Frame): void {
    const a = f.audio, n = f.frame ?? this.lastFrame + 1;
    if (n - this.lastFrame > 1 && this.lastFrame !== -Infinity && !this.snap) this.enter();   // it comes back after a while unseen: as a fresh one
    this.lastFrame = n;
    const dt = Math.max(0, Math.min(f.dt, 0.1)), beats = dt * a.bpm / 60;
    const story = this.tell(f.story), first = this.snap;
    this.snap = false;
    const again = story.chapter === 'drop' && this.was === 'drop' && story.beatsIn < 1.5 && this.hit > 8;   // cued back to its beginning
    const cut = first || again || (story.chapter === 'drop' && (this.was !== 'drop' || story.drops !== this.toldDrops));
    this.hit = cut && story.chapter === 'drop' ? story.beatsIn : Math.min(99, this.hit + beats);

    // ---- The look of the chapter, gliding; until the clouds gather for the finale the weather never gets worse
    const L = this.look, want = lookFor(story, this.want), finale = story.drops >= FINALE && story.chapter !== 'intro';
    if (story.chapter === 'intro' || finale || want.crack > 0 || gathering(story) > 0 || story.drops < this.toldDrops) this.best = 0;
    const back = story.drops < this.toldDrops;
    this.toldDrops = story.drops;
    this.best = want.day = Math.max(this.best, want.day);
    // it breaks at the third drop; and wherever a cue takes us from the room up into the storm, as we go
    const bang = cut && finale && story.chapter === 'drop' && story.drops === FINALE;
    this.broke = bang ? story.beatsIn * 60 / a.bpm : finale && this.whole && !first ? 0 : finale ? Math.min(99, this.broke + dt) : 99;
    this.cracking(a, want.crack, cut || finale, dt);
    this.whole = !finale;
    for (const k of LOOKS) if (k !== 'crack') L[k] = cut ? want[k] : L[k] + (want[k] - L[k]) * (1 - Math.exp(-dt / GLIDE[k]));
    const stab = this.answer(story, a, dt, beats);
    L.write = this.write(story, a, stab, cut, back, dt);
    this.was = story.chapter;

    const swell = swellAt(a.beatPhase), int = c01(a.intensity), sunny = c01(L.sun / 0.5);
    const burst = story.chapter === 'drop' ? Math.exp(-Math.max(0, this.hit) * 0.55) : 0;

    // ---- The camera
    const t = this.clock, rig = rigFor(story, f.variant, t, this.rig), cam = this.camera;
    const kz = cut ? 1 : 1 - Math.exp(-dt / (story.chapter === 'drop' ? (finale ? 0.2 : 0.8) : 1.9));
    this.at.x += (rig.x + 0.25 * Math.sin(t * 0.13) - this.at.x) * kz;
    this.at.y += (rig.y + 0.12 * Math.sin(t * 0.17 + 1) - this.at.y) * kz;
    this.at.z += (rig.z - this.at.z) * kz;
    this.to.lerp(TV.set(rig.lx, rig.ly, rig.lz), kz);
    if (cut) { this.at.z = rig.z; this.to.copy(TV); }
    cam.position.copy(this.at);
    cam.fov = lerp(40, 52, L.aloft);
    cam.updateProjectionMatrix();
    cam.lookAt(this.to);
    cam.rotateZ(0.004 * Math.sin(t * 0.21) + 0.10 * L.aloft * L.whirl * Math.sin(t * 0.31));
    cam.updateMatrixWorld();

    // ---- The weather
    this.clock += dt;
    this.drift += dt * (0.004 + 0.02 * L.wind);
    if (bang && this.struck > 0.9 && story.beatsIn < 1) this.hitBy({ near: 0.75, gain: 0.55, bolt: true }, 7);   // it breaks in a flash
    this.lightning(story, a, stab, dt);
    const day = c01(L.day), W = this.w;
    W.uEye.value.copy(cam.position);
    W.uCamR.value.setFromMatrixColumn(cam.matrixWorld, 0);
    W.uCamU.value.setFromMatrixColumn(cam.matrixWorld, 1);
    W.uCamF.value.setFromMatrixColumn(cam.matrixWorld, 2).negate();
    const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    W.uTan.value.set(th * cam.aspect, th);
    // (it flies with the music: a steady way, and a shove on each beat)
    const shove = beats * (0.55 + 0.9 * Math.exp(-a.beatPhase * 4)) * (0.3 + 0.7 * L.whirl);
    this.way += shove * 0.030 * L.aloft;
    this.turned += shove * 0.16;
    W.uAloft.value.set(L.aloft < 0.002 ? 0 : L.aloft, this.way, L.crack < 0.002 ? 0 : L.crack, finale ? 0 : 1);
    this.uWhirl.value.set(L.whirl * L.aloft, this.way * 2.2, this.turned);
    this.whirl.visible = L.whirl * L.aloft > 0.01;
    this.uBroke.value = this.broke;
    this.shards.visible = this.broke < 3.6;
    this.field.visible = L.aloft < 0.7;
    this.cracks.visible = L.crack > 0.002 && !finale;
    this.uLens.value = ease((-0.3 - this.at.z) / 1.5) * c01(L.rain * 1.5);
    W.uSky.value.set(day, lerp(lerp(0.74, 0.40, ease(day)), 0.70, L.aloft), 1 - ease((day - 0.05) / 0.6), 1 - day);
    W.uSunAt.value.set(0.03 + 0.05 * day - 0.30 * L.climb, 0.19 + 0.07 * day + 0.05 * L.climb, L.sun * (1 + 0.12 * burst + 0.22 * (swell - 0.5) * int * sunny + 0.20 * this.lit), c01(L.ray));
    W.uAir.value.set(L.rain, L.wind, this.clock, this.drift);
    this.colours(f, W.uSky.value.z);
    if (a.onKick) this.ring = 0; else this.ring = Math.min(99, this.ring + beats);
    this.uWater.value.set(0.35 + 0.65 * L.wind, this.ring, 0.8 * int * Math.exp(-this.ring * 1.2), c01(a.high));

    this.uSway.value.set(0.12 + 0.75 * L.wind, a.kick * int, (0.16 + 0.34 * L.wind) * Math.sin(TAU * a.beatPos / 8), ease((day - 0.25) / 0.6));

    const lands = finale && story.chapter === 'drop' ? 0.55 * Math.exp(-Math.max(0, this.hit) * 0.18) : 0;   // at the finale's hit it stands there as wide as the screen
    const inside = c01((this.at.z + 1) / 6);           // (seen from the room it stands clear of the window's wood)
    this.uCloudWord.value.set(finale ? 0 : lerp(lerp(-0.10, 0.02, inside), 0, L.aloft), lerp(lerp(0.215, 0.165, inside), 0.045, L.aloft), L.wide,
      L.cloud * (lerp(0.10 + 0.07 * inside, 0.42, L.aloft) + 0.9 * W.uBolt.value.w + 0.12 * a.kick * int + 0.5 * this.lights[ROLL] + lands) * (finale ? 1 : 1 - L.write * this.penInk));   // (it goes from there to the glass)
    W.uLamps.value = c01(1 - day / 0.55) * (0.75 + 0.25 * L.soft);
    // its own exit: the mist closes, then it is dark; its entrance: the mist lifts (the page fades it in)
    const out = f.own && f.exit > 0 ? c01(f.exit) : 0, into = f.own && !(f.exit > 0) && story.chapter !== 'drop' ? c01(1 - f.arrive) : 0;
    W.uVeil.value.set(Math.max(ease(out / 0.8), ease((into - 0.35) / 0.65)), ease((out - 0.6) / 0.4));

    // ---- The glass
    if (a.onKick) this.water.knock(0.10 * int);
    if (stab > 0) this.water.knock(0.05 * stab);
    this.dripDue += beats * (story.chapter === 'breakdown' ? 0.5 : 0.25);
    if (this.dripDue >= 1) { this.dripDue -= 1; this.water.drip(Math.floor(this.pen)); }
    this.water.step(dt, Math.max(L.rain, 0.10) * lerp(1, 0.55, L.heavy), L.heavy, L.rain < 0.05 ? 0.6 : 0.4);   // some always land, on the best of days
    this.uShake.value = Math.min(1, a.kick * int + 0.6 * this.lit);
    this.bloom = lerp(0.8, 0.55, day) * (1 - 0.6 * c01(a.dropFlash)) * (1 - 0.25 * a.beat * int * sunny);   // the page's own bloom pumps too: the sun is bright enough
    const through = this.uThrough.value = ease((this.at.z - 0.3) / 2.2);
    this.room.visible = this.at.z > 0.9;
    this.glass.uGlass.value.set(L.mist, L.soft, L.open, 0.35 * story.vocal * L.soft);
    this.glass.uWord.value.set(L.write, L.ink * this.penInk, L.blaze * (1 + 0.5 * burst) , 1 + 0.35 * (swell - 0.5) * int * sunny);
    this.burn(day, through);
    this.uOpen.value = L.open;
    this.uCup.value.set(ease((day - 0.78) / 0.2), this.ring, 0.10 * int, this.clock);
    this.uShaft.value = L.shaft * through * W.uSunAt.value.z * lerp(0.36, 0.20, day);
    const c = this.uCentre.value, d = TV.set(W.uSunAt.value.x, W.uSunAt.value.y, -1), depth = Math.max(0.05, d.dot(W.uCamF.value));
    c.set(d.dot(W.uCamR.value) / depth / W.uTan.value.x * 0.5 + 0.5, d.dot(W.uCamU.value) / depth / W.uTan.value.y * 0.5 + 0.5);
    this.uFind.value = L.find < 0.002 ? 0 : L.find;
    TV.set(PICTURE[0], PICTURE[1], PICTURE[2]).project(cam);
    this.uBeam.value.set(c.x, c.y, TV.x * 0.5 + 0.5, TV.y * 0.5 + 0.5);

    this.draw(dt);
  }
  private toldDrops = 0;

  /**
   * What answers the music's hits: the lamps by turns, the word on the glass, the glow in the clouds, the fire's flare. In a
   * breakdown and a build the hits are the synth's stabs (not up in the storm, which has its own lightning), elsewhere the
   * kick's (they flare the fire only). Hits that come fast flare it less each and heat it more: a fire is no metronome, and
   * nothing may flicker hard at eight a second. Returns how much of a stab began with this frame, 0 to 1.
   */
  private answer(story: Readonly<Story>, a: Frame['audio'], dt: number, beats: number): number {
    const heard = this.stabs.hear(a.mid, a.high, dt), sung = story.drops < FINALE && (story.chapter === 'breakdown' || story.chapter === 'build'), b = this.look.day;
    let stab = 0;
    this.stab = Math.min(99, this.stab + dt);
    this.without = story.chapter === 'breakdown' ? Math.min(99, this.without + beats) : 0;
    this.gap = 0;
    const { given, half, lights } = this;
    ANSWER.forEach(function (w, i) { given[i] *= Math.exp(-dt * w[1]); });
    this.heat *= Math.exp(-dt * 0.45);
    // (by ear alone few of a track's kicks are heard, but its beat is: while it goes hard the fire takes that)
    const kicked = a.onKick || (story.source === 'microphone' && a.onBeat && a.intensity > 0.5);
    if (sung ? heard : kicked && story.chapter !== 'intro') {
      this.gap = this.stab; this.stab = 0; this.heard++;
      const rested = c01(0.4 + this.gap / 0.5), alike = 0.7 + 0.3 * hash(this.heard * 1.7), much = rested * alike;   // (no two flames are the same)
      given[FLARE] = Math.max(given[FLARE], alike * (sung ? Math.min(rested, 0.66) : 0.55 * rested * c01(a.intensity)));   // (a slow stab has the sky)
      this.heat = Math.min(1, this.heat + 0.05);
      if (sung) {
        stab = much; this.without = 0;
        given[this.heard % 3] = 1;
        given[ROLL] = Math.max(given[ROLL], 0.5 * much * (1 - c01(b / 0.5)));
      }
    }
    // each comes up in a few frames; the glow goes over the sky and back, faster while the stabs do
    ANSWER.forEach(function (w, i) { const k = 1 - Math.exp(-dt / w[0]); half[i] += (given[i] - half[i]) * k; lights[i] += (half[i] - lights[i]) * k; });
    this.lit = Math.max(lights[0], lights[1], lights[2]);
    this.rollAt += beats * (0.02 + 0.05 * this.heat);
    this.w.uStab.value.set(lights[0], lights[1], lights[2], lights[ROLL]);
    this.w.uRollAt.value = 0.42 * Math.sin(TAU * this.rollAt);
    return stab;
  }
  private gap = 0;           // seconds between the hit of this frame and the one before it (0: none in this frame)

  private penBy = false;     // the frame before: the decks told the story, and how far into the chapter it was
  private penAt = 0;

  /** The finger: how much of the word is written, 0 to 1. A stab begins a stroke, within what the story allows and asks for. */
  private write(story: Readonly<Story>, a: Frame['audio'], stab: number, cut: boolean, back: boolean, dt: number): number {
    const least = penLeast(story), most = penMost(story), decks = story.source === 'decks';
    // the decks jumped back to where less of it is written (a loop is none, tell(); nor is the decks' taking over from the ear)
    const again = back || (decks && this.penBy && story.chapter === 'breakdown' && (this.was === 'build' || (this.was === 'breakdown' && story.beatsIn < this.penAt - 8.5)));
    this.penBy = decks; this.penAt = story.beatsIn;
    if (cut) { this.pen = this.penTo = Math.floor(least); this.penInk = 1; }
    else if (story.drops > 0) this.penTo = STROKES;     // past the first drop without its bang: a cue, or a deck that takes over there
    else if (again && most < this.pen) this.penTo = Math.floor(least);
    // a cue back to before the breakdown, another track, or by ear a breakdown that was none (but then a whole word stays)
    else if (most === 0 && (story.chapter === 'intro' || (story.chapter === 'groove' && (this.pen < STROKES || decks)))) this.penTo = 0;
    else {
      if (stab > 0) this.penTo = Math.max(this.penTo, Math.min(Math.floor(most), Math.ceil(this.pen) + 1));
      if (a.onBeat) this.penTo = Math.max(this.penTo, Math.ceil(least));
    }
    if (this.penTo < this.pen) {                        // it mists over again, and is gone
      this.penInk *= Math.exp(-dt / 0.5);
      if (this.penInk < 0.02) this.pen = this.penTo;
    } else {
      this.penInk = this.pen > 0 ? 1 - (1 - this.penInk) * Math.exp(-dt / 0.5) : 1;
      this.pen = Math.min(this.penTo, this.pen + dt * 2.1 * (1 + Math.max(0, this.penTo - this.pen - 1)));   // half a second a stroke, faster when it is behind
    }
    const n = Math.min(STROKES - 1, Math.floor(this.pen));
    return (n + ease(this.pen - n)) / STROKES;
  }

  /** The fire: a living flame, higher with each hit; embers on the beautiful day, and none where there is no room. */
  private burn(day: number, through: number): void {
    const t = this.clock, wave = function (x: number, salt: number): number { const i = Math.floor(x); return lerp(hash(i + salt), hash(i + 1 + salt), ease(x - i)) - 0.5; };
    const lick = 0.5 * wave(t * 2.3, 1) + 0.35 * wave(t * 5.7, 40) + 0.22 * wave(t * 12.1, 80);
    const level = through * lerp(1, 0.22, ease(day / 0.9)) * (0.42 + 0.34 * lick + 1.75 * this.lights[FLARE] + 0.25 * this.heat);
    this.w.uFireAt.value.set(FIRE[0] + 0.7 * wave(t * 3.1, 20), FIRE[1] + 0.6 * wave(t * 4.3, 60) + 0.5 * this.lights[FLARE], FIRE[2]);
    this.w.uFire.value.set(FIRE_RED[0], FIRE_RED[1], FIRE_RED[2]).multiplyScalar(level);
  }

  /**
   * The window cracks on the music's beat, each time within the beat's first quarter, and holds until the next, wherever in
   * a beat the chapter began. Where no third drop comes it heals as slowly as the sky clears. `at`: it is there at once.
   */
  private cracking(a: Frame['audio'], want: number, at: boolean, dt: number): void {
    const L = this.look;
    if (at) L.crack = want;
    else if (!this.whole) L.crack = 0;                  // back from the storm: the window we come back to is a new one
    else if (want < L.crack) L.crack += (want - L.crack) * (1 - Math.exp(-dt / GLIDE.crack));
    else if (a.onBeat) { this.crackFrom = L.crack; this.crackTo = want; }
    if (at || !this.whole || want < L.crack) this.crackTo = L.crack;
    if (this.crackTo > L.crack) L.crack = Math.max(L.crack, lerp(this.crackFrom, this.crackTo, ease(a.beatPhase * 4)));
  }
  private crackFrom = 0;
  private crackTo = 0;

  /** Frame.story as it is told here: a DJ's loop of a few beats does not turn the picture back. */
  private tell(s: Readonly<Story>): Story {
    const o = this.told, back = !this.snap && this.was === s.chapter && s.drops === o.drops && s.beatsIn < o.beatsIn && o.beatsIn - s.beatsIn < 8.5;
    const p = back ? Math.max(o.p, s.p) : s.p, b = back ? o.beatsIn : s.beatsIn;
    Object.assign(o, s);
    o.p = p; o.beatsIn = b;
    if (s.beatsLeft !== null) o.beatsLeft = Math.max(0, s.beatsLeft + s.beatsIn - b);   // (the chapter stays as long as it is)
    return o;
  }

  /** The hour's colours: gray in the storm; in the sun the day's own and the palette's, each at the same brightness in all eight. */
  private colours(f: Frame, gray: number): void {
    const { a, b, c } = f.colors, W = this.w;
    const mix3 = function (o: THREE.Vector3, p: THREE.Color, q: THREE.Color, k: number, white: number, light: number, g: number): void {
      o.set(lerp(lerp(p.r, q.r, k), 1, white), lerp(lerp(p.g, q.g, k), 1, white), lerp(lerp(p.b, q.b, k), 1, white));
      const l = 0.3 * o.x + 0.55 * o.y + 0.15 * o.z, s = light / Math.max(0.04, l);
      o.multiplyScalar(s);
      o.set(lerp(o.x, light * 0.86, g), lerp(o.y, light * 0.99, g), lerp(o.z, light * 1.2, g));
    };
    // The day has colours of its own, green land, a warm sun, a blue sky, and the palette tints them: the sky the most, the
    // land the least. A palette with next to no colour in it (mono) leaves the sky its blue
    const top = Math.max(b.r, b.g, b.b, 1e-3), pale = 1 - ease(((top - Math.min(b.r, b.g, b.b)) / top - 0.4) / 0.5), day = W.uSky.value.x;
    const own = function (o: THREE.Vector3, n: number[], k: number): void { const l = 0.3 * o.x + 0.55 * o.y + 0.15 * o.z, m = l / (0.3 * n[0] + 0.55 * n[1] + 0.15 * n[2]); o.set(lerp(o.x, n[0] * m, k), lerp(o.y, n[1] * m, k), lerp(o.z, n[2] * m, k)); };
    const wash = function (o: THREE.Vector3, g: number): void { const l = 0.3 * o.x + 0.55 * o.y + 0.15 * o.z; o.set(lerp(o.x, l * 0.86, g), lerp(o.y, l * 0.99, g), lerp(o.z, l * 1.2, g)); };
    mix3(this.uFairSky.value, b, c, 0.45, 0, 0.10, 0); own(this.uFairSky.value, SKY_BLUE, lerp(lerp(0.12, 0.5, c01((b.g - b.r) / top)), 0.92, pale));   // (a green sky takes blue; in a gold or a red one it would only be gray)
    mix3(this.uFairHaze.value, a, b, 0.68, 0.06, 0.36, 0); own(this.uFairHaze.value, HAZE_BLUE, lerp(0.12, 0.85, pale));
    mix3(this.uFairLand.value, b, c, 0.3, 0, 0.15, 0); own(this.uFairLand.value, LEAF_GREEN, lerp(0.86, 0.95, pale));   // (half of each would be gray, where the palette is its opposite)
    W.uZenith.value.copy(this.uFairSky.value).multiplyScalar(lerp(0.5, 0.92, day)); wash(W.uZenith.value, gray * 0.95);
    W.uHaze.value.copy(this.uFairHaze.value).multiplyScalar(lerp(0.47, 0.95, day)); wash(W.uHaze.value, gray * 0.9);
    W.uLand.value.copy(this.uFairLand.value).multiplyScalar(lerp(0.73, 1.1, day)); wash(W.uLand.value, gray * 0.92);
    mix3(W.uSunC.value, a, b, 0.12, 0.35, 1, 0); own(W.uSunC.value, SUN_GOLD, 0.62);
    mix3(W.uGlow.value, a, b, 0.25, 0.05, 0.9, 0);
  }

  /**
   * Strikes on the synth's stabs (strikeOn) and, where there are none, on the music's beat (strikeFor), those never within a
   * second and a half of the last; and what is left of it.
   */
  private lightning(story: Readonly<Story>, a: Frame['audio'], stab: number, dt: number): void {
    this.struck = Math.min(99, this.struck + dt);
    const on = stab > 0 && this.struck > 0.6 ? strikeOn(story, this.gap, this.heard) : null;
    if (on) this.hitBy(on, this.heard % 997 + 1000);
    else if (a.onBeat && this.struck > 1.5 && (story.chapter !== 'breakdown' || story.drops >= FINALE || this.without > 32)) {
      const s = strikeFor(story, a.beatIndex);
      if (s) this.hitBy(s, mod(a.beatIndex, 997) + 1);
    }
    const s = this.strike, r = this.boltSeed, high = this.look.aloft, rise = s.rise ?? 0.07, up = ease(this.struck / lerp(rise, 0.20, high)), left = up * s.gain * Math.exp(-this.struck * lerp(4.2, 3.2, high)) * lerp(1, 0.62, high), B = this.w.uBolt.value;
    B.set((hash(r * 1.3) - 0.5) * 0.9, lerp(0.10, 0.34, s.near), left * lerp(0.25, 1, s.near), left * 1.5);
    const how = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute, light = s.bolt ? ease(this.struck / lerp(0.07, 0.20, high)) * Math.exp(-this.struck * 7) * (s.rise === undefined ? s.gain : 0.6) : 0;   // (a soft strike's bolt is seen too)
    for (let i = 0; i < BOLT_SEGS; i++) how.setY(i, light * (i < 48 ? 1 : 0.35));
    how.needsUpdate = true;
    this.boltGeo.instanceCount = light > 0.004 ? BOLT_SEGS : 1;
  }
  private hitBy(s: Strike, seed: number): void { this.strike = s; this.struck = 0; this.boltSeed = seed; this.writeBolt(); }
  /** One broken line from the clouds to the hills, and what branches off it. */
  private writeBolt(): void {
    const r = this.boltSeed, x0 = (hash(r * 1.3) - 0.5) * 0.9, top = lerp(0.24, 0.5, this.strike.near), seg = this.boltGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, how = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    const X: number[] = [], Y: number[] = [], N = 48;
    X[0] = x0; Y[0] = top; X[N] = x0 + (hash(r * 2.1) - 0.5) * 0.22; Y[N] = 0.005;
    for (let h = N; h > 1; h = Math.ceil(h / 2)) for (let i = 0; i + h <= N; i += h) {
      const m = i + (h >> 1);
      if (X[m] !== undefined) continue;
      X[m] = (X[i] + X[i + h]) / 2 + (hash(r + m * 3.3) - 0.5) * 0.30 * h / N * top * 2; Y[m] = (Y[i] + Y[i + h]) / 2 + (hash(r + m * 7.1) - 0.5) * 0.08 * h / N;
    }
    for (let i = 0; i <= N; i++) if (X[i] === undefined) { X[i] = (X[i - 1] + (X[i + 1] ?? X[N])) / 2; Y[i] = (Y[i - 1] + (Y[i + 1] ?? Y[N])) / 2; }
    const thick = lerp(0.0011, 0.0022, this.strike.near);
    for (let i = 0; i < N; i++) { seg.setXYZW(i, X[i], Y[i], X[i + 1], Y[i + 1]); how.setX(i, thick * (1 - 0.5 * i / N)); }
    for (let j = 0; j < 4; j++) {
      let i0 = 6 + Math.floor(hash(r + j * 5.7) * 30), x = X[i0], y = Y[i0];
      const side = hash(r + j * 2.3) < 0.5 ? -1 : 1;
      for (let i = 0; i < 12; i++) {
        const x1 = x + side * 0.011 * (0.3 + hash(r + j * 31 + i)) * 1.4, y1 = y - 0.012 * (hash(r + j * 17 + i * 1.7) - 0.15);
        seg.setXYZW(N + j * 12 + i, x, y, x1, y1); how.setX(N + j * 12 + i, thick * 0.5 * (1 - i / 13));
        x = x1; y = y1;
      }
    }
    seg.needsUpdate = how.needsUpdate = true;
  }

  /** The passes, back to front. In no page (a test) there is no renderer, and no picture. */
  private draw(dt: number): void {
    const w = this.water, D = this.dropGeo.getAttribute('aDrop') as THREE.InstancedBufferAttribute, S = this.dropGeo.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < w.n; i++) { D.setXYZW(i, w.x[i], w.y[i], w.r[i], w.v[i]); S.setX(i, w.seed[i]); }
    this.dropGeo.instanceCount = Math.max(1, w.n);
    D.needsUpdate = S.needsUpdate = true;
    const G = this.wipeGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, H = this.wipeGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < w.wiped; i++) { const o = i * 6, q = w.wipes; G.setXYZW(i, q[o], q[o + 1], q[o + 2], q[o + 3]); H.setXY(i, q[o + 4], Math.exp(-q[o + 5] / MIST_BACK)); }
    if (!w.wiped) { G.setXYZW(0, 99, 99, 99, 99); H.setXY(0, 0, 0); }
    this.wipeGeo.instanceCount = Math.max(1, w.wiped);
    G.needsUpdate = H.needsUpdate = true;
    w.wiped = 0;
    this.uKeep.value = this.fresh ? 0 : Math.exp(-dt / MIST_BACK);
    this.fresh = false;

    const r = pageRenderer;
    if (!r) return;
    const back = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    const pass = function (to: THREE.WebGLRenderTarget, s: THREE.Scene, cam: THREE.Camera, clear: boolean): void {
      r.setRenderTarget(to);
      if (clear) { r.setClearColor(0x000000, 0); r.clear(); }
      r.render(s, cam);
    };
    pass(this.clouds, this.cloudPass, this.flat, false);
    pass(this.view, this.viewPass, this.flat, false);
    pass(this.film, this.filmPass, this.flat, false);
    pass(this.drops, this.dropPass, this.camera, true);
    pass(this.rays[0], this.sourcePass, this.flat, false);
    pass(this.rays[1], this.smears[0], this.flat, false);
    pass(this.rays[2], this.smears[1], this.flat, false);
    r.autoClear = auto;
    r.setRenderTarget(back);
  }
}

const TV = new THREE.Vector3();
/** What answers a hit, in RainWindow.lights: the seconds it takes to come up (twice over), and how fast it goes out again. */
const ANSWER = [[0.034, 9], [0.034, 9], [0.034, 9], [0.055, 4.5], [0.042, 9]], ROLL = 3, FLARE = 4;
/** Where the fire burns: on our left in the room, outside the picture wherever we stand, but close up the glass mirrors it; and its colour. */
const FIRE = [-7.4, -2.2, 7.5], FIRE_RED = [1.0, 0.42, 0.12];
/** What a good day looks like before any palette: high sky, horizon, land, sun. */
const SKY_BLUE = [0.05, 0.20, 0.72], HAZE_BLUE = [0.36, 0.62, 0.95], LEAF_GREEN = [0.16, 0.38, 0.05], SUN_GOLD = [1.35, 0.95, 0.42];
function target(w: number, h: number): THREE.WebGLRenderTarget { return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); }
