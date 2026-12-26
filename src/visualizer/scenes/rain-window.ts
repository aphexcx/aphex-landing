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
// How it is made: this file has the story, the camera, the weather, the lightning, the music's answers and the light that all
// share (WORLD). What is seen is in parts, one file each in rain-window/, put together here (contract.ts says what a part is):
// - outside, in metres, with an eye and a sun of its own (the picture `view`): the sky and the far shore (sky.ts), the lake (lake.ts),
//   the ground, the grass and the pier (land.ts, grass.ts, pier.ts), the tree with its swing (tree.ts), leaves (leaves.ts), rain (rain.ts)
// - the glass over it (glass.ts, water.ts, writing.ts): drops that land, meet and run, each bends the view as a lens does; the mist,
//   where a drop and the finger have wiped it away; the shafts of light that come through it; the cracks and the pieces (pieces.ts)
// - the room before it (room.ts, joinery.ts, curtains.ts, lit by indoors.ts) and the picture on the sill (photo.ts): a photograph of
//   the place outside, taken in the scene itself, once
// - and what whirls round us up in the storm (air.ts)
// The files they are made of are in live/rain-window/ and come through stock.ts; load() ends when every one is in.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { Base, ease, mod, pageRenderer, persp } from './kit';
import { ADD, BAR, BLOW, c01, hash, Kit, lerp, mat, mesh, Now, Part, POST, quads, SHEET, TAU, WIN, WORD_W, WORD_Y } from './rain-window/contract';
import { Air } from './rain-window/air';
import { Glass } from './rain-window/glass';
import { RainHint } from './rain-window/hint';
import { Lake } from './rain-window/lake';
import { Land } from './rain-window/land';
import { Leaves } from './rain-window/leaves';
import { Photo, PICTURE } from './rain-window/photo';
import { Rain } from './rain-window/rain';
import { Room } from './rain-window/room';
import { Sky } from './rain-window/sky';
import { Stock } from './rain-window/stock';
import { Tree } from './rain-window/tree';
import { STROKES } from './rain-window/writing';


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
    // (the first drop steps back into the room in its second half and rises: the ray finds the picture that lies on the sill,
    // and from up there it can be seen, with the word still over it; then we go down to it)
    case 'drop': {
      const k = d === 1 ? ease((s.beatsIn - 3.5) / 4.5) : 0, to = d === 1 ? ease((s.beatsIn - 8.5) / 6) : 0;
      return set(-1.7 * k - 1.2 * to, lerp(-0.5, 2.3, k) - 0.9 * to, lerp(lerp(4.7, 5.9, ease((s.beatsIn - 2) / 13)), 11.0 - 3.0 * to, k), lerp(-1.7 * k, PICTURE[0], to), lerp(lerp(0.55, -2.95, k), PICTURE[1] + 0.3, to), PICTURE[2] * to);
    }
    case 'peak': {
      const r = [[-0.6, -1.1, 14.6, -0.1, -0.45], [-1.3, -0.6, 13.6, -0.4, 0.0], [3.2, 0.4, 13.8, 0.4, -0.85], [-0.2, -1.4, 10.5, 0, 0.5]][v];
      return set(r[0], r[1], r[2], r[3], r[4]);
    }
    case 'outro': return set(lerp(-1.0, 0, p), 0.2, lerp(16.2, 13.0, ease(p)), 0, -0.45);
  }
}

/**
 * The long breakdown's way, down at the picture on the sill first, at even steps of p: x, y, z, and where it looks (x, y); and where a short one stays. It goes with
 * the finger, and once the word is written all of it is in the picture, smaller than at the drop.
 */
const CLOSE = [[-2.9, 0.4, 6.6, -3.05, -6.4], [-1.9, 0.1, 5.4, -1.7, 0.75], [-1.6, 0.2, 4.9, -1.4, 0.42], [-0.8, 0.4, 5.1, -0.65, 0.50], [-0.1, 0.5, 5.5, 0.0, 0.55],
  [0.4, 0.6, 5.7, 0.2, 0.56], [0.7, 0.7, 5.9, 0.35, 0.55], [0.55, 0.3, 6.7, 0.25, 0.48], [0.3, -0.2, 7.6, 0.1, 0.4]];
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
// Shaders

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
#define WORD vec3(0.0, ${WORD_Y.toFixed(3)}, ${WORD_W.toFixed(3)})
#define SHEET vec2(${SHEET[0].toFixed(3)}, ${SHEET[1].toFixed(3)})
#define WIN vec4(${WIN.map(function (x) { return x.toFixed(3); }).join(', ')})
#define BLOW vec2(${BLOW.map(function (x) { return x.toFixed(3); }).join(', ')})
#define POST ${POST.toFixed(3)}
#define BAR ${BAR.toFixed(3)}
float sq(float x) { return x * x; }
/** (1 - c)^k, c a cosine: 0 seen head on, 1 along the surface. Rounding makes some a hair more than 1, and a power of less than 0 is
 *  no number: ONE such pixel, through the mipmaps and the bloom, is a black picture. */
float edgeOn(float c, float k) { return pow(clamp(1.0 - c, 0.0, 1.0), k); }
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
uniform float uLamps;    // the lamps on the far shore: how bright
uniform vec2 uVeil;      // its own exit and entrance: how far the mist has closed over everything, and the dark after it
uniform vec3 uFireAt;    // THE FIRE in the room, just off the picture: where it burns
uniform vec3 uFire;      // and its light, colour times level
/** The firelight on what lies at p (room units) and faces n. */
vec3 fireOn(vec3 p, vec3 n) { vec3 d = uFireAt - p; float l = length(d); return uFire * max(0.25 + 0.75 * dot(n, d / max(l, 1e-6)), 0.0) * 90.0 / (30.0 + l * l); }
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
  // (where two pieces of the line meet each gives way to the other: added up, every joint was a bright dot)
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5), k = max(min(2.5 * vL.y, 0.5 * vL.x), 1e-6);
  float c = (smoothstep(1.2, 0.4, d) * 9.0 + 0.7 * exp(-d * 0.75) * smoothstep(9.0, 6.0, d)) * smoothstep(-k, k, vP.x) * smoothstep(-k, k, vL.x - vP.x);
  gl_FragColor = vec4(mix(uGlow, vec3(1.0), 0.6) * c * vL.z, 0.0);
}`;
/** The line from the cloud to the hills, its arms, the pieces of each. */
const BOLT_MAIN = 96, BOLT_ARMS = 10, BOLT_ARM = 16, BOLT_SEGS = BOLT_MAIN + BOLT_ARMS * BOLT_ARM;

export { fracture, Water } from './rain-window/glass';
export { STROKES } from './rain-window/writing';
export class RainWindow extends Base {
  name = 'Rain Window';
  kind: Kind = 'both';
  bloom = 0.8;
  split = 0;                 // (a photograph has no colour split but the lens's own)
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
  private w = {
    uEye: { value: new THREE.Vector3() }, uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) }, uCamF: { value: new THREE.Vector3(0, 0, -1) },
    uStab: { value: new THREE.Vector4() }, uRollAt: { value: 0 }, uFireAt: { value: new THREE.Vector3() }, uFire: { value: new THREE.Vector3() }, uLamps: { value: 1 }, uVeil: { value: new THREE.Vector2() }, uTan: { value: new THREE.Vector2(0.65, 0.364) }, uSky: { value: new THREE.Vector4(0, 1, 1, 1) }, uSunAt: { value: new THREE.Vector4(0.05, 0.24, 0, 0) },
    uAir: { value: new THREE.Vector4() }, uBolt: { value: new THREE.Vector4() }, uAloft: { value: new THREE.Vector4(0, 0, 0, 1) },
    uZenith: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Vector3() }, uLand: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
  };
  private uStand = { value: new THREE.Vector3(0, 1.75, 0) };
  private uGust = { value: new THREE.Vector4() };
  private uShade = { value: null as THREE.Texture | null };
  private uShadeM = { value: new THREE.Matrix4() };

  /** The outside's own eye: it turns as the room's does, in metres (contract.ts). */
  private outside = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 9000);
  private view = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private viewPass = new THREE.Scene();
  /** What the sun sees of the meadow and the tree. */
  private shade = new THREE.WebGLRenderTarget(2048, 1024, { depthTexture: new THREE.DepthTexture(2048, 1024, THREE.UnsignedIntType) });
  private shadePass = new THREE.Scene();
  private sunEye = new THREE.OrthographicCamera(-15, 15, 8, -8, 1, 80);
  private boltGeo = quads(BOLT_SEGS, { aSeg: 4, aHow: 2 });

  private stock = new Stock();
  private kit: Kit = {
    common: GLSL_COMMON + WORLD, stock: this.stock, outside: this.outside,
    shared: Object.assign({ uStand: this.uStand, uGust: this.uGust, uShade: this.uShade, uShadeM: this.uShadeM }, this.w),
  };
  private glass = new Glass(this.kit, this.view.texture, this.camera);
  private sky = new Sky(this.kit);
  private lake = new Lake(this.kit, this.sky.mirror);
  private land = new Land(this.kit);
  private tree = new Tree(this.kit);
  private air = new Air(this.kit);
  private inside = new Room(this.kit, this.glass.uniforms, this.view.texture);
  private photo = new Photo(this.kit, this.glass.uniforms);
  private rain = new Rain(this.kit);
  private leaves = new Leaves(this.kit, this.glass.uniforms, this.view.texture);
  private parts: Part[] = [this.sky, this.lake, this.land, this.tree, this.air, this.rain, this.leaves, this.glass, this.inside, this.photo];
  private room = new THREE.Group();   // all that stands on our side of the glass
  /** What it teases itself with over another scene. */
  hint = new RainHint(this.kit);

  private bolt: THREE.Mesh;

  constructor() {
    super();
    this.shade.depthTexture!.compareFunction = THREE.LessEqualCompare;
    this.shade.depthTexture!.minFilter = this.shade.depthTexture!.magFilter = THREE.LinearFilter;
    this.uShade.value = this.shade.depthTexture;
    this.viewPass.add(this.bolt = mesh(this.boltGeo, mat(this.kit, BOLT_VS, BOLT_FS, {}, Object.assign({}, ADD, { blendSrc: THREE.OneMinusDstAlphaFactor, side: THREE.DoubleSide })), 1));
    for (const p of this.parts) {
      (p.outside || []).forEach((o) => { this.viewPass.add(o); });
      (p.shades || []).forEach((o) => { this.shadePass.add(o); });
      (p.room || []).forEach((o) => { (p === this.inside || p === this.photo ? this.room : this.scene).add(o); });
    }
    this.scene.add(this.room);
    this.lake.standing = this.land.standing;
    this.photo.uMirror.value = this.sky.mirror;
    this.enter();
  }

  /** Every file the scene is made of (Scene.load). */
  load(): Promise<void> {
    const r = pageRenderer;
    // (the tiles of fine drops are drawn once: lost with the GPU's context, they are drawn again. The photograph sees to itself)
    if (r) r.domElement.addEventListener('webglcontextrestored', () => { this.glass.again(); });
    return this.stock.load().then(() => { this.whole_ = true; });
  }
  private whole_ = false;    // every file is in

  /** The passes it draws by itself, for the page's warm-up. */
  passScenes(): THREE.Object3D[] { return this.parts.reduce(function (all: THREE.Object3D[], p) { return all.concat(p.passes || []); }, [this.shadePass, this.viewPass]); }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.view.setSize(w, h);
    for (const p of this.parts) if (p.resize) p.resize(w, h);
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
    this.wet = 0; this.blown = 0;
    for (const p of this.parts) if (p.enter) p.enter();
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
    if (first) this.wet = c01(L.rain * 3);              // it has rained since long before we looked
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
    this.air.uWhirl.value.set(L.whirl * L.aloft, this.way * 2.2, this.turned);
    this.glass.uBroke.value = this.broke;
    this.glass.shards.visible = this.broke < 3.6;
    this.glass.cracks.visible = L.crack > 0.002 && !finale;
    this.glass.uLens.value = ease((-0.3 - this.at.z) / 1.5) * c01(L.rain * 1.5);
    W.uSky.value.set(day, lerp(lerp(0.74, 0.40, ease(day)), 0.70, L.aloft), 1 - ease((day - 0.05) / 0.80), 1 - day);
    W.uSunAt.value.set(0.03 + 0.05 * day - 0.30 * L.climb, 0.19 + 0.07 * day + 0.05 * L.climb, L.sun * (1 + 0.12 * burst + 0.22 * (swell - 0.5) * int * sunny + 0.20 * this.lit), c01(L.ray));
    W.uAir.value.set(L.rain, L.wind, this.clock, this.drift);
    this.colours(f, W.uSky.value.z);
    if (a.onKick) this.ring = 0; else this.ring = Math.min(99, this.ring + beats);
    this.outsideEye(dt, a.kick * int);

    const lands = finale && story.chapter === 'drop' ? 0.55 * Math.exp(-Math.max(0, this.hit) * 0.18) : 0;   // at the finale's hit it stands there as wide as the screen
    const inside = c01((this.at.z + 1) / 6);           // (seen from the room it stands clear of the window's wood)
    this.sky.uCloudWord.value.set(finale ? 0 : lerp(lerp(-0.10, 0.02, inside), 0, L.aloft), lerp(lerp(0.215, 0.165, inside), 0.045, L.aloft), L.wide,
      L.cloud * (lerp(0.10 + 0.07 * inside, 0.42, L.aloft) + lerp(0.9, 0.22, L.aloft) * W.uBolt.value.w + 0.12 * (1 - L.aloft) * a.kick * int + 0.07 * L.aloft * swell * int + 0.5 * this.lights[ROLL] + lands) * (finale ? 1 : 1 - L.write * this.penInk));   // (it goes from there to the glass)
    W.uLamps.value = c01(1 - day / 0.55) * (0.75 + 0.25 * L.soft);
    // its own exit: the mist closes, then it is dark; its entrance: the mist lifts (the page fades it in)
    const out = f.own && f.exit > 0 ? c01(f.exit) : 0, into = f.own && !(f.exit > 0) && story.chapter !== 'drop' ? c01(1 - f.arrive) : 0;
    W.uVeil.value.set(Math.max(ease(out / 0.8), ease((into - 0.35) / 0.65)), ease((out - 0.6) / 0.4));

    // ---- The glass
    if (a.onKick) this.glass.water.knock(0.10 * int);
    if (stab > 0) this.glass.water.knock(0.05 * stab);
    this.dripDue += beats * (story.chapter === 'breakdown' ? 0.5 : 0.25);
    if (this.dripDue >= 1) { this.dripDue -= 1; this.glass.water.drip(Math.floor(this.pen)); }
    this.glass.water.step(dt, Math.max(L.rain, 0.10) * lerp(1, 0.55, L.heavy), L.heavy, L.rain < 0.05 ? 0.6 : 0.4);   // some always land, on the best of days
    this.glass.uShake.value = Math.min(1, a.kick * int + 0.6 * this.lit);
    this.bloom = lerp(0.8, 0.55, day) * (1 - 0.6 * c01(a.dropFlash)) * (1 - Math.max(0.25 * sunny, 0.36 * L.aloft) * a.beat * int);   // the page's own bloom pumps too: the sun is bright enough, and so is the word in the storm
    const through = this.glass.uThrough.value = ease((this.at.z - 0.3) / 2.2);
    this.room.visible = this.at.z > 0.9;
    this.glass.uniforms.uGlass.value.set(L.mist, L.soft, L.open, 0.35 * story.vocal * L.soft);
    this.glass.uniforms.uWord.value.set(L.write, L.ink * this.penInk, L.blaze * (1 + 0.5 * burst), 1 + 0.35 * (swell - 0.5) * int * sunny);
    this.burn(day, through);
    this.inside.uCup.value.set(ease((day - 0.78) / 0.2), this.ring, 0.10 * int, this.clock);
    this.glass.uShaft.value = L.shaft * through * W.uSunAt.value.z * lerp(0.36, 0.20, day);
    const c = this.glass.uCentre.value, d = TV.set(W.uSunAt.value.x, W.uSunAt.value.y, -1), depth = Math.max(0.05, d.dot(W.uCamF.value));
    c.set(d.dot(W.uCamR.value) / depth / W.uTan.value.x * 0.5 + 0.5, d.dot(W.uCamU.value) / depth / W.uTan.value.y * 0.5 + 0.5);
    this.photo.uFind.value = this.glass.uFind.value = L.find < 0.002 ? 0 : L.find;
    TV.set(PICTURE[0], PICTURE[1], PICTURE[2]).project(cam);
    this.glass.uBeam.value.set(c.x, c.y, TV.x * 0.5 + 0.5, TV.y * 0.5 + 0.5);

    const now: Now = { f, story, look: L, dt, beats, clock: this.clock, day, swell, intensity: int, sunny, ring: this.ring, cut, finale, through, wind: this.blow, wet: this.wet };
    if (this.whole_ && !this.photo.taken && pageRenderer && cut) {   // once, as the page makes the scene ready
      this.photo.shoot(pageRenderer, this.viewPass, this.outside, { shades: this.shadePass, parts: [this.sky, this.lake, this.land, this.tree, this.rain, this.leaves], now });
    }
    for (const p of this.parts) if (p.update) p.update(now);
    this.draw(now);
  }
  private wet = 0;           // how wet everything out there is: at once in the rain, dry again a minute after it
  private blown = 0;         // how far the wind has blown (m), and how fast it blows now
  private blow = 0;
  /** The eye outside, the wind, the wet, and the sun's own look at the land. */
  private outsideEye(dt: number, nod: number): void {
    const L = this.look, o = this.outside, cam = this.camera, e = this.at;
    this.blow = 0.6 + 9 * L.wind; this.blown += dt * this.blow;
    this.wet += (c01(L.rain * 3) - this.wet) * (1 - Math.exp(-dt / (L.rain * 3 > this.wet ? 3 : 25)));
    o.position.set(e.x * 0.1, 1.75 + e.y * 0.05 + 40 * L.aloft * L.aloft, e.z > 0 ? e.z * 0.1 : e.z * 1.2);
    o.quaternion.copy(cam.quaternion);
    o.fov = cam.fov; o.aspect = cam.aspect;
    o.updateProjectionMatrix(); o.updateMatrixWorld();
    this.uStand.value.copy(o.position);
    this.uGust.value.set(this.blown, c01(L.wind), nod, this.wet);
    const S = this.w.uSunAt.value, s = this.sunEye, d = TV.set(S.x, Math.max(S.y, 0.1), -1).normalize();
    s.position.set(0, 0.5, -13).addScaledVector(d, 40);
    s.lookAt(0, 0.5, -13);
    s.updateMatrixWorld();
    this.uShadeM.value.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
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
    // The day has colours of its own, green land, a warm sun, a blue sky, and the palette tints them as an evening does: the
    // haze over the lake the most, the sky overhead and the land the least. (In a warm palette the haze goes from peach, not
    // from blue: half orange and half blue is gray)
    const top = Math.max(b.r, b.g, b.b, 1e-3), pale = 1 - ease(((top - Math.min(b.r, b.g, b.b)) / top - 0.4) / 0.5), day = W.uSky.value.x, warm = c01(0.5 + 1.2 * (b.r - b.b) / top);
    const own = function (o: THREE.Vector3, n: number[], k: number): void { const l = 0.3 * o.x + 0.55 * o.y + 0.15 * o.z, m = l / (0.3 * n[0] + 0.55 * n[1] + 0.15 * n[2]); o.set(lerp(o.x, n[0] * m, k), lerp(o.y, n[1] * m, k), lerp(o.z, n[2] * m, k)); };
    const wash = function (o: THREE.Vector3, g: number): void { const l = 0.3 * o.x + 0.55 * o.y + 0.15 * o.z; o.set(lerp(o.x, l * 0.86, g), lerp(o.y, l * 0.99, g), lerp(o.z, l * 1.2, g)); };
    const { uFairSky, uFairHaze, uFairLand } = this.photo;
    mix3(uFairSky.value, b, c, 0.45, 0, 0.10, 0); own(uFairSky.value, SKY_BLUE, lerp(0.74, 0.92, pale));
    mix3(uFairHaze.value, a, b, 0.68, 0.06, 0.36, 0); own(uFairHaze.value, HAZE_BLUE.map(function (x, i) { return lerp(x, HAZE_WARM[i], warm); }), lerp(0.55, 0.85, pale));
    mix3(uFairLand.value, b, c, 0.3, 0, 0.15, 0); own(uFairLand.value, LEAF_GREEN, lerp(0.92, 0.96, pale));   // (half of each would be gray, where the palette is its opposite)
    W.uZenith.value.copy(uFairSky.value).multiplyScalar(lerp(0.5, 0.92, day)); wash(W.uZenith.value, gray * 0.95);
    W.uHaze.value.copy(uFairHaze.value).multiplyScalar(lerp(0.47, 0.95, day)); wash(W.uHaze.value, gray * 0.9);
    W.uLand.value.copy(uFairLand.value).multiplyScalar(lerp(0.73, 1.1, day)); wash(W.uLand.value, gray * 0.92);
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
    const how = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute, light = s.bolt ? ease(this.struck / lerp(0.07, 0.20, high)) * Math.exp(-this.struck * 7) * (1 - ease((this.struck - 0.24) / 0.20)) * (s.rise === undefined ? s.gain : 0.6) : 0;   // (a soft strike's bolt is seen too; and none hangs there as a gray wire)
    for (let i = 0; i < BOLT_SEGS; i++) how.setY(i, light * this.boltLit[i]);
    how.needsUpdate = true;
    this.boltGeo.instanceCount = light > 0.004 ? BOLT_SEGS : 1;
  }
  private hitBy(s: Strike, seed: number): void { this.strike = s; this.struck = 0; this.boltSeed = seed; this.writeBolt(); }
  private boltLit = new Float32Array(BOLT_SEGS);   // how bright each piece of it is beside the brightest
  /** One broken line from the clouds to the hills, and what branches off it. */
  private writeBolt(): void {
    const r = this.boltSeed, x0 = (hash(r * 1.3) - 0.5) * 0.9, top = lerp(0.24, 0.5, this.strike.near), seg = this.boltGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, how = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    const X: number[] = [], Y: number[] = [], N = BOLT_MAIN, thick = lerp(0.0010, 0.0020, this.strike.near), lit = this.boltLit;
    X[0] = x0; Y[0] = top; X[N] = x0 + (hash(r * 2.1) - 0.5) * 0.22; Y[N] = 0.005;
    for (let h = N; h > 1; h = Math.ceil(h / 2)) for (let i = 0; i + h <= N; i += h) {
      const m = i + (h >> 1), rough = Math.pow(h / N, 0.88);        // (as broken in its small pieces as in its large ones, and a little more)
      if (X[m] !== undefined) continue;
      X[m] = (X[i] + X[i + h]) / 2 + (hash(r + m * 3.3) - 0.5) * 0.30 * rough * top * 2; Y[m] = (Y[i] + Y[i + h]) / 2 + (hash(r + m * 7.1) - 0.5) * 0.08 * h / N;
    }
    for (let i = 0; i <= N; i++) if (X[i] === undefined) { X[i] = (X[i - 1] + (X[i + 1] ?? X[N])) / 2; Y[i] = (Y[i - 1] + (Y[i + 1] ?? Y[N])) / 2; }
    // it comes out of the cloud: its first stretch is hidden in it, more and more of it shows
    for (let i = 0; i < N; i++) { seg.setXYZW(i, X[i], Y[i], X[i + 1], Y[i + 1]); how.setX(i, thick * (1 - 0.45 * i / N)); lit[i] = ease((i - 1) / (0.22 * N)); }
    // the arms: six off the line, four off those, each thinner and dimmer to its end
    const AX: number[][] = [], AY: number[][] = [];
    for (let j = 0; j < BOLT_ARMS; j++) {
      const off = j < 6 ? -1 : j - 6, i0 = off < 0 ? Math.floor(N * (0.14 + 0.66 * (j + hash(r + j * 5.7)) / 6)) : 3 + Math.floor(hash(r + j * 5.7) * 7);
      const side = off < 0 ? (hash(r + j * 2.3) < 0.5 ? -1 : 1) : (hash(r + off * 2.3) < 0.5 ? 1 : -1), long = (off < 0 ? 0.55 + 0.75 * hash(r + j * 9.1) : 0.45) * top * 2, wide = off < 0 ? 0.55 - 0.03 * j : 0.3;
      let x = off < 0 ? X[i0] : AX[off][i0], y = off < 0 ? Y[i0] : AY[off][i0];
      const ax = AX[j] = [x], ay = AY[j] = [y];
      for (let i = 0; i < BOLT_ARM; i++) {
        const n = BOLT_MAIN + j * BOLT_ARM + i, x1 = x + side * 0.0105 * long * (1.9 * hash(r + j * 31 + i) - 0.15), y1 = Math.max(0.004, y - 0.0115 * long * (1.8 * hash(r + j * 17 + i * 1.7) - 0.25));
        seg.setXYZW(n, x, y, x1, y1); how.setX(n, thick * wide * (1 - 0.75 * i / BOLT_ARM)); lit[n] = (off < 0 ? 0.42 : 0.22) * (1 - i / BOLT_ARM) * (off < 0 ? lit[i0] : 1);
        x = x1; y = y1; ax.push(x); ay.push(y);
      }
    }
    seg.needsUpdate = how.needsUpdate = true;
  }

  /** The passes, back to front. In no page (a test) there is no renderer, and no picture. */
  private draw(n: Now): void {
    const r = pageRenderer;
    if (!r) return;
    const back = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    this.bolt.renderOrder = n.look.aloft > 0.3 ? 9.5 : 1;   // up there it is before the cloud, not behind the land
    r.setRenderTarget(this.shade); r.clear(); r.render(this.shadePass, this.sunEye);
    for (const p of this.parts) if (p.draw && p !== this.glass) p.draw(r, n);
    r.setRenderTarget(this.view); r.clear(); r.render(this.viewPass, this.outside);
    this.glass.draw(r);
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
const SKY_BLUE = [0.05, 0.20, 0.72], HAZE_BLUE = [0.36, 0.62, 0.95], HAZE_WARM = [0.95, 0.72, 0.52], LEAF_GREEN = [0.16, 0.38, 0.05], SUN_GOLD = [1.35, 0.95, 0.42];
