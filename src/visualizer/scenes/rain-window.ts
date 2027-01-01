// Rain Window: a storm, a word and a hand on a misted window, the day that comes, and the storm again. One window and one lake
// behind it (Frame.story, story.ts); lookFor() below is the whole story as numbers, camera.ts where we stand in it:
//
//   intro        in the storm's clouds; down out of them, backwards, until the lake lies under us (way.ts, wayIn)
//   groove       slowly back over the lake and the land, until, as the vocal tease begins, the wet glass is between us and them. The word is
//                still small, out in the clouds
//   breakdown 1  back until the whole window is seen, and to the glass: fog, wind and rain. A finger writes APHEX in the mist, a stroke
//                with each stab of the synth (penLeast, penMost); then, slowly, a hand is there under it (press)
//   drop 1       into the word, until it fills the picture: and lightning. The storm goes on through the peak; the mist takes the hand
//   breakdown 2  THE REVEAL (way.ts): it clears, and behind the hills THE SUN IS RISING (riseFor): the sky over them glows, more and more. We
//                draw back: the cups and the pot on the sill, at the picture's edge; then the photograph, and the first ray of sun finds it
//   drop 2       until then the sun has been on the brink. Now it is over the ridge, right into the lens. The peak is the beautiful day
//   drop 3       the clouds have gathered (gathering), the window has cracked, a step on every beat (crackFor): it breaks outwards in a
//                flash of lightning, and we go after it, up into the storm, faster and faster, and stay there to the end
//   outro        with fewer drops: the day stays fair, with the window open
//
// Until the first drop is long past nothing of what stands on the sill is in the picture. The weather is one number (dayFor): 0 the
// storm, 1 the beautiful day; it only gets better, until the THIRD drop is on its way (FINALE). A track with one drop has its reveal
// in that drop's peak; the microphone, which cannot know what comes, after 56 beats of it.
//
// THE ACCENT on the line, every 32 beats (accent.ts): the scene draws its own (answerFor). While the storm is with us, and up in it, a stroke of
// lightning in the clouds; once the sun is out, a flare of it in the lens; and before that, in the dawn, its light swells over the hills.
//
// What answers the music: in a breakdown and a build each stab of the synth (Stabs hears them one by one): lightning while
// they are slow, and always the lamps across the lake, a glow that travels in the clouds, and the FIRE. That one burns in the
// room, just off the picture (uFireAt, uFire; fireOn() is its light on anything); in a groove it flares with the kick.
//
// How it is made: this file has the story, the weather, the lightning, the music's answers and the light that all share (WORLD).
// What is seen is in parts, one file each in rain-window/, put together here (contract.ts says what a part is):
// - outside, in metres, with an eye and a sun of its own (the picture `view`): the sky and the far shore (sky.ts), the lake (lake.ts),
//   the ground, the grass and the pier (land.ts, grass.ts, pier.ts), the tree with its swing (tree.ts), leaves (leaves.ts), rain (rain.ts)
// - the glass over it (glass.ts, water.ts, writing.ts, hand.ts): drops that land, meet and run, each bends the view as a lens does; the
//   mist, where a drop, the finger and the hand have cleared it; the shafts of light that come through it; the cracks and the pieces (pieces.ts)
// - the room before it (room.ts, joinery.ts, curtains.ts, lit by indoors.ts) and the picture on the sill (photo.ts): a photograph of
//   the place outside, taken in the scene itself, once
// - what comes at us with the wind up in the storm (air.ts); and the lens we look through, which the sun shines into (lens.ts)
// The files they are made of are in live/rain-window/ and come through stock.ts; load() ends when every one is in.
import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { Chapter, CHAPTERS, falls, Story, STORY_AT_REST } from '../story';
import { Base, ease, mod, pageRenderer, persp } from './kit';
import { BEFORE_THE_GLASS, CameraWay, metresAt, poseFor } from './rain-window/camera';
import { ADD, BAR, BLOW, c01, groundSeen, hash, Kit, lerp, mat, mesh, Now, Part, POST, quads, SHEET, TAU, WIN, WORD_W, WORD_Y } from './rain-window/contract';
import { Air } from './rain-window/air';
import { Breeze } from './rain-window/breeze';
import { CELL_LIGHT, Cells } from './rain-window/cells';
import { Flashes } from './rain-window/flashes';
import type { Accent } from '../accent';
import { stageLights } from '../lights/accents';
import { Glass } from './rain-window/glass';
import { RainHint } from './rain-window/hint';
import { Lake } from './rain-window/lake';
import { Land } from './rain-window/land';
import { Leaves } from './rain-window/leaves';
import { Lens } from './rain-window/lens';
import { Photo, PICTURE } from './rain-window/photo';
import { Rain } from './rain-window/rain';
import { Room } from './rain-window/room';
import { Sky } from './rain-window/sky';
import { Stock } from './rain-window/stock';
import { bloomAt, brightAt, catches, degreesAt, DISC, discOut, eyesAt, freeAt, hourAt, meanAt, momentOf, NOTCH, RIDGE, riseFor, sinceBreach, sunHigh } from './rain-window/sunrise';
import { Tree } from './rain-window/tree';
import { bendAt, climbAt, cloudFor, Come, FASTEST, fewBeats, FINALE, fromTheLake, gathering, gathers, grooveOn, headingAt, heightAt, highAt, INTO, lastWay, lateFor, onceIn, PHOTO_AT, revealFor, riseAt, scudFor, sinkAt, speedFor, TEASE, UNIT, wayIn } from './rain-window/way';
import { STROKES } from './rain-window/writing';


// ---------------------------------------------------------------------------
// The story

/** All that the chapters change, as numbers that glide from one to the next. */
export interface Look {
  /** The weather, 0 the storm to 1 the beautiful day; how hard it rains; how hard it blows. */
  day: number; rain: number; wind: number;
  /** The sun: how strong it is where it gets through; how free it stands (under a half: behind the clouds, which let it down in patches). */
  sun: number; ray: number;
  /** The glass: how misted it is, how far the world behind it is out of focus, how big the drops get before they run. */
  mist: number; soft: number; heavy: number;
  /** The word on the glass: how much of it is written at least (RainWindow.pen has the finger), how clear it is, how much it
   *  blazes; in the storm's clouds: its glow. */
  write: number; ink: number; blaze: number; cloud: number;
  /** How much the word on the glass is a light of its own: in the storm after the first drop no sun lights it. And how much darker than its day the weather is: the storm round that word, a cloud before the sun. */
  burn: number; dark: number;
  /** The shafts of light in the room. */
  shaft: number;
  /** The casements: 0 shut, 1 wide open. The one ray that finds the picture on the sill. */
  open: number; find: number;
  /** How far the window has cracked; how high we are, 0 the ground to 1 inside the clouds; what whirls round us there. */
  crack: number; aloft: number; whirl: number;
  /** The sunrise: how high the sun is (riseFor: 1 on the brink, 2 as by day), and how much the sky over the hills glows with it. How far it has climbed on the beautiful day. */
  rise: number; dawn: number; climb: number;
  /** How much of the sky is the sunrise's own (sunrise.ts); how much of the sun shines into the lens, from its first rim on. */
  morn: number; glint: number;
  /** How far the lens has stopped down against the sun, over the last beats before it breaks free. */
  stop: number;
  /** In the first groove: how much there is of the low cloud that drifts over the word (scudFor). */
  scud: number;
  /** How wide the word in the clouds is (half of it, in the plane one unit ahead). */
  wide: number;
}

/** The weather after so many drops: where each round begins. The first drop is the storm's own; the second one is the sun's. */
const DAY = [0, 0.14, 0.93];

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

/** The weather, as a pure function of the story (`r`: how far the reveal is): 0 the storm, 1 the beautiful day. */
export function dayFor(s: Readonly<Story>, r = revealFor(s)): number {
  const p = c01(s.p), d = Math.min(FINALE - 1, Math.max(0, s.drops)), at = DAY[d];
  if (s.chapter === 'intro') return 0;
  if (s.drops >= FINALE) return 0.03;
  // it clears up to the moment the ray falls on the photograph, and that is the day the second drop comes into
  const clears = r < PHOTO_AT ? lerp(at, 0.83, 1 - Math.pow(1 - r / PHOTO_AT, 1.45)) : lerp(DAY[2], 0.83, Math.pow(1 - c01((r - PHOTO_AT) / (1.6 - PHOTO_AT)), 2));
  if (s.chapter === 'outro') return lerp(d ? Math.max(at, clears) : 0.3, 1, ease(p / 0.5));
  if (d === 1) return clears;
  switch (s.chapter) {
    case 'groove': return at + 0.03 * p;
    case 'breakdown': return lerp(at + 0.03 + 0.07 * p, 0.05, gathering(s));
    case 'build': return lerp(at + (d ? 0.07 : 0.10 + 0.04 * p), 0.05, gathering(s));
    case 'drop': return at;
    default: return lerp(at, 1, ease(lastWay(s)));
  }
}

/** The sun has not risen yet. */
const NOT_YET = { rise: 0, climb: 0 };
/** `sun`: how high it was a moment ago: once it is up it stays up (riseFor). */
export function lookFor(s: Readonly<Story>, o: Look, r = revealFor(s), few = fewBeats(s), inn = wayIn(s), sun: Readonly<Pick<Look, 'rise' | 'climb'>> = NOT_YET, from = 1): Look {
  const p = c01(s.p), d = Math.max(0, s.drops), day = dayFor(s, r), g = gathering(s), { rise: risen, climb: climbed } = sun;
  o.find = o.crack = o.aloft = o.whirl = o.climb = o.burn = o.dark = o.dawn = o.morn = o.glint = o.stop = 0; o.rise = riseFor(s, r, risen); o.scud = scudFor(s)[1]; o.wide = d ? 0.18 : lerp(0.24, 0.18, ease((inn - 0.45) / 0.5));
  // The groove: the state the others are told against
  o.day = day; o.rain = 0.8 * Math.pow(1 - c01(day / 0.8), 1.6); o.wind = lerp(0.6, 0.12, day); o.sun = 0.55 * c01((day - 0.3) / 0.6); o.ray = c01((day - 0.5) / 0.35);
  o.mist = lerp(0.95, 0.3, day); o.soft = 0; o.heavy = 0.3; o.write = penLeast(s) / STROKES; o.ink = 1; o.blaze = 0.25 + 0.4 * day; o.cloud = d ? 0 : 1; o.shaft = 0.5 * o.sun; o.open = 0;
  if (s.chapter === 'intro') {
    // down out of the storm's clouds; the word is seen once we are under them
    o.rain = 1; o.wind = 1; o.blaze = 0.2; o.mist = 0.34; o.aloft = sinkAt(inn); o.whirl = 0.55; o.cloud = ease((inn - 0.70) / 0.08); o.dark = 0.75 * ease((inn - 0.36) / 0.4);
  } else if (d === 1) {
    // the first drop is the storm's: it goes on until the reveal, and then the weather clears up. Behind the hills the sun is on its way
    // up: the sky over the ridge glows in bands, more and more, and nothing out there has any sun yet. Then its first rim breaks over the
    // notch: a moment before it the photograph begins to catch the light; and from it on, as slowly as the sun climbs, there is more and more of it, until the drop
    const u = c01(r / PHOTO_AT), since = sinceBreach(s, r, from), free = since > 0 ? freeAt(o.rise) : 0, on = ease(free / 0.3), out = since > 0 ? discOut(o.rise) : 0, up = c01(o.rise - 1);
    const calm = s.chapter === 'breakdown' || s.chapter === 'build', storm = s.chapter === 'drop' ? 1 : 0.85;
    o.rain = lerp(storm, 0, ease(u / 0.50)); o.wind = lerp(0.9, 0.2, u); o.heavy = calm ? lerp(1, 0.4, u) : 0.3;
    o.burn = 1 - ease(u / 0.42); o.dark = lerp(1 - 0.1 * ease(u / 0.6), 0.5, Math.max(on, ease(up / 0.5)));   // the drop's strike sets the word alight, and it burns until the weather clears
    o.mist = lerp(0.40, calm ? 0.95 : 0.52, Math.pow(1 - c01(1.45 * u), 1.7));
    // (the eye goes from the water on the glass to the land)
    o.soft = calm ? 1 - ease((u - 0.04) / 0.26) : 0;
    o.dawn = ease((r - 0.03) / 0.85) * (1 - 0.6 * up); o.morn = ease((r - 0.03) / 0.24);
    o.sun = 0.14 * on + 0.58 * out + 0.15 * ease((up - 0.2) / 0.3); o.ray = lerp(0.42 * u, 0.9, on); o.shaft = lerp(0.10 * u, 0.28 + 0.5 * out, on); o.blaze = lerp(s.chapter === 'drop' ? 1 : 0.8, 0.8, u) + 0.3 * on * (1 - out);
    o.glint = since > 0 ? ease(since / 1.5) * bloomAt(o.rise) : 0;
    o.find = (0.22 * ease(1 + since / catches(s, from)) + 0.58 * ease(free / 0.28)) * (1 - ease((r - 1.28) / 0.36));   // (it comes as slowly as the sun)
    if (s.chapter === 'build') o.stop = ease((r - 1.86) / 0.11);
    if (s.chapter === 'build') o.burn = Math.max(o.burn, 0.95 * ease((r - 1.45) / 0.45));   // (against so much light the word burns by itself: more and more, up to the drop)
    if (s.chapter === 'peak' || s.chapter === 'outro') o.burn = Math.max(o.burn, 0.75 * ease((r - 1.12) / 0.26));   // (no second drop: the wide view is the end, and the word is read in it)
    if (s.chapter === 'outro') { o.open = Math.max(0.0001, ease((p - 0.1) / 0.35)); o.climb = 0.7 * p; o.morn *= 1 - ease((p - 0.5) / 0.45); }
  } else if (s.chapter === 'groove') {
    o.mist = d ? Math.min(o.mist, 0.66) : 0.34;   // (until it is written the word is out there: one can see out)
    if (d === 0) { o.dark = 0.75 * ease((inn - 0.36) / 0.4); o.aloft = sinkAt(inn); o.cloud = ease((inn - 0.70) / 0.08); }   // (and it shines in there: the land under it is dark)
  } else if (s.chapter === 'breakdown') {
    // the first one is fog, wind and rain, a little less of them at its end
    o.rain = d ? 0.04 : lerp(0.68, 0.45, p); o.wind *= d ? 0.5 : lerp(0.9, 0.7, p); o.soft = 1; o.heavy = 1;
    o.mist = d ? 0.55 : 1; o.sun = d ? 0.34 : 0; o.ray = d ? 0.16 : 0; o.shaft = d ? 0.24 : 0; o.blaze = d ? 0.4 : 0.36;
  } else if (s.chapter === 'build') {
    // the first one: the storm draws breath and comes back
    o.rain = d ? 0.04 * (1 - p) : lerp(0.45, 1, p); o.wind = d ? lerp(0.15, 0.45, p) : lerp(0.4, 1, p); o.soft = 1 - ease(p / 0.7); o.heavy = 1 - 0.6 * p;
    o.mist = d ? 0.6 * (1 - 0.35 * p) : lerp(1, 0.75, p); o.sun = d ? 0.34 + 0.42 * p * p : 0; o.ray = d ? 0.16 + 0.34 * p * p : 0; o.blaze = 0.36 + 0.5 * p; o.shaft = d ? 0.1 + 0.25 * p : 0;
    if (!d) o.dark = 0.9 * ease((p - 0.88) / 0.08);        // (and in its last beats it goes dark)
  } else if (s.chapter === 'drop') {
    o.rain = 0; o.sun = 0.8; o.ray = 0.9; o.mist = 0.5; o.blaze = 0.8; o.shaft = 1; o.wind = 0.3; o.burn = 0.95; o.dark = 0.5; o.dawn = 0.3; o.morn = o.glint = 1;   // (the sun stands over the word, not behind it: it is a light of its own, before a deeper sky)
  } else if (s.chapter === 'peak') {
    o.morn = 1 - ease((lastWay(s) - 0.1) / 0.75); o.dawn = 0.3 * (1 - ease(lastWay(s) / 0.55)); o.burn = lerp(0.95, 0.75, ease(lastWay(s) / 0.7)); o.dark = 0.5 * (1 - ease(lastWay(s) / 0.7));
    o.rain = 0; o.sun = 0.9; o.ray = 0.9; o.mist = lerp(0.62, 0.16, day); o.blaze = 1; o.shaft = 0.85; o.open = ease((lastWay(s) - 0.25) / 0.3); o.climb = 0.7 * lastWay(s);
  } else if (s.chapter === 'outro') {
    o.rain = 0; o.sun = 0.85; o.ray = 0.8; o.mist = 0.3; o.blaze = 0.8; o.shaft = 0.6; o.burn = d ? 0.75 : 0; o.open = Math.max(0.0001, ease((p - 0.1) / 0.35)); o.climb = 0.7 + 0.3 * p;
  }
  if (o.rise > 0 && d < FINALE && !gathers(s)) o.climb = Math.max(o.climb, climbed);   // (behind the clouds that gather it may)
  if (g > 0) {
    // the clouds gather again, and the window cracks
    o.rain = lerp(o.rain, 0.95, g * g); o.wind = lerp(o.wind, 1, g); o.sun *= 1 - g; o.dawn *= 1 - g; o.morn *= 1 - g; o.ray *= 1 - g; o.shaft *= 1 - g; o.mist = lerp(o.mist, 0.75, g); o.soft *= 0.35; o.blaze = lerp(o.blaze, 0.9, g);
    o.crack = crackFor(s); o.burn = o.dark = g * g;        // (as the sun goes the word burns by itself again)
  }
  if (d >= FINALE && s.chapter !== 'intro') {
    // up in the storm. Its eye (a breakdown) is quiet, its last chapter thins out, and in all of them the word stands in the clouds
    const b = s.beatsIn, eye = s.chapter === 'breakdown' ? 1 : s.chapter === 'build' ? 1 - ease(p) : s.chapter === 'outro' ? 0.7 * ease(p) : 0;
    o.rain = lerp(1, 0.15, eye); o.wind = lerp(1, 0.25, eye); o.sun = o.ray = o.shaft = o.mist = o.soft = o.open = o.dawn = o.morn = o.glint = 0; o.crack = 1;
    o.aloft = s.chapter === 'drop' && d === FINALE ? climbAt(b) : 1; o.cloud = 1;
    o.whirl = s.chapter === 'peak' ? lerp(0.45, 1, ease(p)) : s.chapter === 'outro' ? lerp(0.9, 0.08, ease(p)) : lerp(1, 0.2, eye);
    o.burn = 0; o.dark = 1 - o.aloft;                        // (the glass is gone: out there the storm is at its darkest, and the word burns in it, RainWindow.update)
    o.wide = s.chapter === 'peak' ? lerp(0.48, 0.42, ease(p / 0.4)) + 0.26 * ease((p - 0.4) / 0.6) : s.chapter === 'drop' ? lerp(lerp(0.55, 0.74, o.aloft), 0.48, ease((b - 9) / 7)) : s.chapter === 'outro' ? lerp(0.68, 0.44, ease(p / 0.5)) : 0.38;   // (the faster we fly the nearer it comes)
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

/** The storm rises through a build that falls into a breakdown (grooveOn: all else in it is the groove's); in a day that has cleared up only the wind does. */
export function risen(o: Look, s: Readonly<Story>): Look {
  const k = falls(s) ? ease(c01(s.p)) : 0, storm = s.drops < FINALE - 1 ? k : 0;
  if (k > 0) { o.wind = lerp(o.wind, 1, k); o.rain = lerp(o.rain, 1, storm); o.heavy = lerp(o.heavy, 1, storm); }
  return o;
}

/** Seconds in which each number of the look goes most of its way to a new chapter's (crack: only as it heals, with the sky). */
const GLIDE: Look = {
  rise: 0, dawn: 1.2, morn: 0.8, stop: 0.12, glint: 0.05, day: 2.4, rain: 1.2, wind: 2, sun: 1.1, ray: 0.3, mist: 1.8, soft: 1.6, heavy: 2, write: 0.25, ink: 1.4, blaze: 1, burn: 0.8, dark: 0.8, cloud: 0.7, shaft: 1, open: 1, find: 0.3, crack: 2.4, aloft: 0.5, whirl: 1, wide: 0.8, climb: 3, scud: 0,   // (the last one: RainWindow.covering; rise: SUN_PACE)
};
const LOOKS = Object.keys(GLIDE) as Array<keyof Look>;

/** The light one beat of a peak gives: a swell that rises over a third of the beat and falls over the rest, mean 0.5. */
export function swellAt(phase: number): number {
  const x = mod(phase, 1);
  return x < 0.34 ? ease(x / 0.34) : 1 - ease((x - 0.34) / 0.66);
}

/** The lightning, the storm, the first warmth of the dawn and the sun itself, as lamps give them. */
const BOLT: [number, number, number] = [0.72, 0.86, 1], STORM: [number, number, number] = [0.16, 0.42, 1], AMBER: [number, number, number] = [1, 0.5, 0], SUNLIT: [number, number, number] = [1, 0.56, 0.12];

/** The light one beat gives to the word that burns in the storm: up within an eighth of the beat, and down over the rest. */
function strokeAt(phase: number): number { const x = mod(phase, 1); return ease(x / 0.12) * Math.exp(-3 * x) * (1 - ease((x - 0.8) / 0.2)); }

/**
 * A flash of lightning: how near (0 behind the hills, 1 over us), how bright, whether its bolt is seen (without one it is a light
 * in the clouds behind the hills), in how many seconds the sky is lit (left out: 0.07), and whether it is a drop's: that one tears
 * the whole sky open, with a second way down to the lake and an arm along the clouds. `sky`: how much of its light the sky takes (left out: all; Flashes).
 * `line`: it is the accent on the line: the room's lamps have their own there (lights/language.ts), and are not told of it.
 */
export interface Strike { near: number; gain: number; bolt: boolean; rise?: number; big?: boolean; sky?: number; line?: boolean }
/** The strike the first drop comes in, and the third one's, in which the window breaks: no mist and no glass keep that one from us, so it needs less. */
const FIRST_STRIKE: Strike = { near: 1, gain: 1.3, bolt: true, big: true }, THIRD_STRIKE: Strike = { near: 1, gain: 1.05, bolt: true, big: true };
/**
 * What the lightning does by itself as beat `beat` (AudioFrame.beatIndex) begins: here and there, on the first beat of a bar, never
 * the first bar of a phrase, at most twice in sixteen beats and only while the storm is with us. (The flash in which the
 * window breaks, on the third drop's first beat, is one of the two; so is the first drop's.)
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
  if (dayFor(s) > 0.34 || (s.drops !== 1 && (s.chapter === 'drop' || s.chapter === 'peak')) || s.chapter === 'outro') return null;
  // after the first drop the storm goes on: that drop's own flash is one of the two in its first sixteen beats
  if (s.chapter === 'drop') return bar === 2 ? { near: 0.55, gain: 0.8, bolt: true } : null;
  // and then it is a storm's, no beat's: in each phrase one comes near, with its bolt, now early, now late; the other time the clouds
  // light up behind the hills, or nothing comes
  if (s.chapter === 'peak') {
    const near = hash(phrase * 5.3 + 2) < 0.5 ? 1 : 3;
    if (bar === near) return { near: 0.55 + 0.45 * hash(beat * 0.7), gain: 0.78, bolt: true };
    return bar === 4 - near && hash(beat * 1.9) > 0.14 ? { near: 0.15 + 0.15 * h, gain: 0.8, bolt: false, rise: 0.16 } : null;
  }
  // the first drop's build: the storm comes back, each strike nearer than the one before, the last of them well before the drop's own
  if (s.chapter === 'build') return bar === 2 ? { near: lerp(0.12, 0.60, c01(s.p)), gain: lerp(0.36, 0.62, c01(s.p)), bolt: s.p > 0.4 } : null;
  if (s.chapter === 'intro') return bar === 1 || bar === 3 ? { near: 0.6 + 0.4 * hash(beat), gain: 0.74, bolt: true } : null;
  if (s.chapter === 'groove' && s.p > 0.5) return bar === 1 || bar === 3 ? { near: 0.3 + 0.5 * hash(beat * 0.7), gain: 0.42, bolt: hash(beat * 1.3) > 0.3 } : null;   // (its second half: more of them; none as strong as the drop's)
  if (bar !== first) return null;
  if (s.chapter === 'groove') return { near: 0.3 + 0.5 * h, gain: 0.42, bolt: h > 0.4 };
  return mod(phrase, 2) === 0 ? { near: 0.1 + 0.2 * h, gain: 0.4, bolt: false } : null;
}

/**
 * What the accent on the line is made of, by what stands in the sky: lightning while the storm is with us, and up in it; the sun, once a
 * rim of it is over the ridge and no cloud has taken it away again; and in between the dawn. Never nothing.
 */
export function answerFor(s: Readonly<Story>, l: Readonly<Pick<Look, 'day' | 'rise' | 'sun' | 'morn'>>): 'bolt' | 'sun' | 'dawn' {
  if (s.chapter === 'intro' || s.drops < 1 || s.drops >= FINALE || l.day <= 0.34) return 'bolt';
  return l.rise >= 1 && l.sun > 0.1 ? 'sun' : l.morn > 0.3 ? 'dawn' : 'bolt';
}
/** The stroke of lightning on the line: in the clouds, some way off; the harder the line is struck the nearer. A breakdown's is a light that swells in them, a bolt far off. `n`: a number of its own. */
export function strikeOnLine(s: Readonly<Story>, a: Readonly<Pick<Accent, 'kind' | 'much'>>, n: number): Strike {
  const h = hash(n * 2.7 + 0.4), high = s.drops >= FINALE && s.chapter !== 'intro';
  if (high) return { near: 0.55 + 0.3 * h, gain: 0.8 + 0.35 * a.much, bolt: true, line: true };
  if (a.kind === 'soft') return { near: 0.40 + 0.2 * h, gain: s.chapter === 'intro' ? 0.74 : 0.52, bolt: true, rise: 0.10, line: true };
  if (a.kind === 'lift') return { near: 0.40 + 0.2 * h, gain: 0.5, bolt: true, rise: 0.12, line: true };
  return { near: 0.74 + 0.18 * h, gain: 0.66 + 0.42 * a.much, bolt: true, line: true };
}
/** The sun's flare on the line, `b` beats after it, `per` of them a second: up in four frames, and down over a bar. And the dawn's: a swell over two beats that takes six to go. */
export function flareAt(b: number, per: number): number { return ease(b / per / 0.07) * Math.exp(-b / 1.7) * (1 - ease((b - 3.5) / 2)); }
export function swellsAt(b: number): number { return ease(b / 2) * (1 - ease((b - 2) / 6)); }

/** What is left of a strike's light after `t` seconds, 1 to 0, `k` times as fast as e. It goes in steps, as the sky's does, each of its own (`own`: 0 to 1): it holds, and falls, and holds. But it never comes up again: a strike is ONE flash. */
export function afterglow(t: number, k: number, own: number): number {
  const u = k * t, long = 0.8 + 0.5 * own;
  return Math.exp(-(u - 0.90 * long / TAU * Math.sin(TAU * u / long)));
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
uniform vec4 uSky;    // the day, how much of the sky the clouds cover, how much of all colour is gray, how much darker than its day the storm is
uniform float uDawn;  // how much the sky over the hills glows with the sun that is still behind them
uniform vec4 uMorn;   // THE SUNRISE (sunrise.ts): how much of the sky is its own, 0..1; its moment, on the table's side; how bright it is; how high the sun would stand for such a sky (degrees)
uniform vec4 uMorn2;  // over the sky's mean light at that moment: 1 of the sun's; how much the air glows round the place where it comes; how much the sun itself dazzles; how far its clouds have drifted
uniform float uEyes;  // before sunrise the eye is used to the dark: so much more it sees of the light on what stands before the sky (1: by day, and in the storm)
uniform vec4 uSunAt;  // where it stands (in the plane one unit ahead), how much of it reaches us, how wide the break is
uniform vec4 uAir;    // rain, wind, the weather's clock in seconds, how the clouds have drifted
uniform vec4 uBolt;   // a strike: where, how bright it lights everything, how bright the clouds round it
uniform vec4 uArc[6];  // its way down the sky, roughly, piece by piece (from, to): what lights the clouds
uniform float uArcLit[6]; // how bright each is
uniform vec2 uArcs;    // how deep in them it is, and what makes strikeAt() 1 right beside it
uniform vec3 uZenith, uHaze, uSunC, uLand, uGlow; // the hour's colours: high sky, horizon, sun, land, the word
uniform vec4 uAloft;  // how high we are (0 the ground, 1 in the clouds), the way flown there, how far the window has cracked, how whole it is
uniform vec4 uFly;    // THE FLIGHT through the storm (a unit is a hundred metres): where we are in it, and which way we head
uniform vec4 uPace;   // how far we have flown, how fast we fly (units a second), how steeply we climb (up for each unit ahead), how much we turn on each unit
uniform vec3 uGoes;   // how fast the camera goes in the room's own space (units a second)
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
/** The light of a strike: cold and white, and some of the palette's glow in it. */
vec3 boltC(float white) { return mix(uGlow, vec3(0.82, 0.93, 1.26), white); }
/** A strike's light on what stands at q (the plane one unit ahead) as far off as it is: about 1 beside its line, less and less further off. */
float strikeAt(vec2 q) {
  float s = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 u = uArc[i].zw - uArc[i].xy, p = q - uArc[i].xy; float l = dot(u, u);
    p -= u * clamp(dot(p, u) / max(l, 1e-8), 0.0, 1.0);
    s += uArcLit[i] * sqrt(l) / (dot(p, p) + uArcs.x);
  }
  return s * uArcs.y;
}
${CELL_LIGHT}float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;
// The bolt: capsules in the plane of the sky, behind the hills (they have written their alpha); up in the storm among its towers
const BOLT_VS = /* glsl */ `
attribute vec4 aSeg; // from, to
attribute vec2 aHow; // half width, light
varying vec2 vP; varying vec3 vL;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw, u = (b - a) / max(length(b - a), 1e-5), n = vec2(-u.y, u.x);
  float thin = max(aHow.x, 1.5 * uTan.y / uRes.y), w = thin * 6.5;   // (never thinner than a pixel and a half: it would come and go along its way)
  vec2 q = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec2(dot(q - a, u), dot(q - a, n));
  vL = vec3(length(b - a), thin, aHow.y * aHow.x / thin);
  vec3 d = vec3(q, -1.0);
  float f = dot(d, uCamF);
  gl_Position = vec4(dot(d, uCamR) / uTan.x, dot(d, uCamU) / uTan.y, 0.0, f);
}`;
const BOLT_FS = /* glsl */ `
uniform sampler2D uClouds; // up in the storm: how much of what is behind them they leave (alpha)
varying vec2 vP; varying vec3 vL;
void main() {
  // (where two pieces of the line meet each gives way to the other: added up, every joint was a bright dot)
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5), k = max(min(2.5 * vL.y, 0.5 * vL.x), 1e-6);
  float ends = smoothstep(-k, k, vP.x) * smoothstep(-k, k, vL.x - vP.x), past = 1.0;
  if (uAloft.x >= 0.46) {                                // (four of its dots: one alone is noise)
    vec2 at = gl_FragCoord.xy / uRes, e = 1.0 / vec2(textureSize(uClouds, 0));
    past = smoothstep(0.05, 0.75, 0.25 * (textureLod(uClouds, at + e, 0.0).a + textureLod(uClouds, at - e, 0.0).a + textureLod(uClouds, at + vec2(e.x, -e.y), 0.0).a + textureLod(uClouds, at + vec2(-e.x, e.y), 0.0).a));
  }
  // white in its middle, the palette's light round it
  vec3 c = vec3(1.0) * smoothstep(1.2, 0.4, d) * 10.0 + boltC(0.5) * exp(-d * 0.75) * smoothstep(6.5, 4.0, d);
  gl_FragColor = vec4(c * ends * past * vL.z, 0.0);
}`;
/** The pieces of its line from the cloud to the hills, and how many it has at most with all its arms. */
const BOLT_MAIN = 128, BOLT_SEGS = 720;

export { fracture, Water } from './rain-window/glass';
export { STROKES } from './rain-window/writing';
export { FINALE, gathering } from './rain-window/way';
/** Its own exit, `out` of it done: the mist closes, and then it is dark. */
function mistAt(out: number): number { return ease(out / 0.8); }
function darkAt(out: number): number { return ease((out - 0.6) / 0.4); }
/** Can its picture show an accent that begins now? Not where its own exit takes it away: a beat from now (a bolt has struck by then, the dawn's swell is half way up) less than a quarter of the light may have gone. */
export function showsAccent(f: Pick<Frame, 'own' | 'exit' | 'moveBeats'>): boolean { return !(f.own && f.exit > 0) || darkAt(f.exit + 1 / Math.max(1, f.moveBeats)) < 0.25; }
export class RainWindow extends Base {
  name = 'Rain Window';
  kind: Kind = 'both';
  bloom = 0.8;
  split = 0;                 // (a photograph has no colour split but the lens's own)
  camera = persp(40);
  bound = true;
  /** It tells its own story: its drops are its own bang, and the accents on the lines are its lightning and its sun (accent.ts). */
  story = { drop: 'own' as const, accent: showsAccent };
  /** It leaves behind mist that closes over the glass, and comes in as that mist lifts. */
  moves: Moves = {
    arrive: { break: { own: 6, under: 'fade' }, phrase: { own: 6, under: 'fade' }, return: { own: 3, under: 'fade' } },
    exit: { return: { own: 3, under: 'fade' }, phrase: { own: 8, under: 'fade' } },
  };

  private look: Look = lookFor(STORY_AT_REST, {} as Look);
  private want: Look = Object.assign({}, this.look);
  private eye = new CameraWay();
  private reveal = 0;        // how far the second round's reveal is (revealFor): it does not go back unless the decks do
  private inn = 0;           // how far on the way in from the clouds we are (wayIn), how fast that goes (a beat), where this chapter found it, and beats since we are here
  private innBy = 0;
  private come: Come = fromTheLake();
  private here = 0;
  private late = 0;          // the beat of the first breakdown on which we came in, where the tease is that late in it (0: it is not)
  private tease = TEASE;     // (a field, so that a test can say another one)
  private from: number | undefined;   // and how far it was as this chapter began (none: a cue brought us into the round)
  private penSeen = 0;       // how much is written, as the camera follows it
  private hand = 0;          // how much of the hand on the glass is there
  private whole = true;      // the window, on the frame before
  private broke = 99;        // seconds since the window broke
  private way = 0;           // how far we have flown through the clouds (units, sky.ts), how fast now (m/s), and where that has brought us
  private fast = 0;
  private place = new THREE.Vector3();
  private streams = 0;       // how far what flies there has come at us (m)
  private stood = new THREE.Vector3();   // where the camera stood on the frame before
  private at = new THREE.Vector3(0, 0, 12);
  private told: Story = Object.assign({}, STORY_AT_REST);
  private long = 64;                     // beats of the groove, or the peak, before a build that falls into a breakdown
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
  private flashes = new Flashes();
  private line: { since: number; how: 'bolt' | 'sun' | 'dawn'; much: number; sky: number } | null = null;   // the accent on the line, as it was on the frame before
  private boltSeed = 1;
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
  private cells = new Cells();
  private w = {
    uEye: { value: new THREE.Vector3() }, uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) }, uCamF: { value: new THREE.Vector3(0, 0, -1) },
    uStab: { value: new THREE.Vector4() }, uRollAt: { value: 0 }, uFireAt: { value: new THREE.Vector3() }, uFire: { value: new THREE.Vector3() }, uLamps: { value: 1 }, uVeil: { value: new THREE.Vector2() }, uTan: { value: new THREE.Vector2(0.65, 0.364) }, uSky: { value: new THREE.Vector4(0, 1, 1, 1) }, uSunAt: { value: new THREE.Vector4(0.05, 0.24, 0, 0) },
    uAir: { value: new THREE.Vector4() }, uBolt: { value: new THREE.Vector4() }, uArc: { value: [0, 1, 2, 3, 4, 5].map(function () { return new THREE.Vector4(); }) }, uArcLit: { value: [1, 1, 1, 1, 1, 1] }, uArcs: { value: new THREE.Vector2(0.002, 0) }, uAloft: { value: new THREE.Vector4(0, 0, 0, 1) }, uFly: { value: new THREE.Vector4() }, uPace: { value: new THREE.Vector4() }, uGoes: { value: new THREE.Vector3() },
    uDawn: { value: 0 }, uMorn: { value: new THREE.Vector4() }, uMorn2: { value: new THREE.Vector4() }, uEyes: { value: 1 }, uZenith: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Vector3() }, uLand: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
    ...this.cells.uniforms,
  };
  private uStand = { value: new THREE.Vector3(0, 1.75, 0) };
  private uGust = { value: new THREE.Vector4() };
  private breeze = new Breeze();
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
    shared: Object.assign({ uStand: this.uStand, uGust: this.uGust, uFronts: this.breeze.uFronts, uShade: this.uShade, uShadeM: this.uShadeM }, this.w),
  };
  private glass = new Glass(this.kit, this.view.texture, this.camera);
  private sky = new Sky(this.kit);
  private lake = new Lake(this.kit, this.sky.mirror);
  private land = new Land(this.kit);
  private tree = new Tree(this.kit);
  private air = new Air(this.kit);
  private inside = new Room(this.kit, this.glass.uniforms, this.view.texture, this.glass.uFind);
  private photo = new Photo(this.kit, this.glass.uniforms, this.view.texture, this.glass.uFind);
  private rain = new Rain(this.kit);
  private leaves = new Leaves(this.kit, this.glass.uniforms, this.view.texture);
  private lens = new Lens(this.kit, this.glass.uniforms, this.view.texture, this.glass.uCentre);
  private parts: Part[] = [this.sky, this.lake, this.land, this.tree, this.air, this.rain, this.leaves, this.glass, this.inside, this.photo, this.lens, this.cells.build(this.kit, this.sky.cloudsFar)];
  private room = new THREE.Group();   // all that stands on our side of the glass
  /** What it teases itself with over another scene. */
  hint = new RainHint(this.kit);

  private bolt: THREE.Mesh;

  constructor() {
    super();
    this.shade.depthTexture!.compareFunction = THREE.LessEqualCompare;
    this.shade.depthTexture!.minFilter = this.shade.depthTexture!.magFilter = THREE.LinearFilter;
    this.uShade.value = this.shade.depthTexture;
    this.viewPass.add(this.bolt = mesh(this.boltGeo, mat(this.kit, BOLT_VS, BOLT_FS, { uClouds: { value: this.sky.cloudsAt } }, Object.assign({}, ADD, { blendSrc: THREE.OneMinusDstAlphaFactor, side: THREE.DoubleSide })), 1));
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
    if (r) r.domElement.addEventListener('webglcontextrestored', () => { this.glass.again(); this.shaded = false; });
    return this.stock.load().then(() => { this.whole_ = true; });
  }
  private whole_ = false;    // every file is in
  private shaded = false;    // what the sun sees of the ground has been drawn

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
    this.hit = this.ring = this.broke = 99;
    this.clock = this.drift = this.way = this.fast = this.streams = this.toldDrops = 0;
    this.place.set(0, 0, 0);
    this.hitBy({ near: 0, gain: 0, bolt: false }, 1);
    this.struck = 99; this.flashes = new Flashes(); this.line = null; this.lined = 99;
    this.crackBeat = NaN;
    this.stabs = new Stabs();
    this.stab = 99; this.penInk = 1; this.byDecks = false;
    this.heard = this.without = this.pen = this.penTo = this.rollAt = this.heat = this.lit = this.reveal = this.penSeen = this.hand = this.into = this.inn = this.innBy = this.here = this.late = 0; this.come = fromTheLake(this.tease);
    this.eye = new CameraWay(); this.from = undefined;
    this.given.fill(0); this.half.fill(0); this.lights.fill(0);
    this.wet = 0; this.blown = 0; this.breeze.enter();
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
    // (cued into the middle of the third drop from a window that stands: no cut, we go through it and up after the others)
    const late = !first && this.whole && story.chapter === 'drop' && story.drops === FINALE && story.beatsIn > 1;
    const cut = first || again || (!late && story.chapter === 'drop' && (this.was !== 'drop' || story.drops !== this.toldDrops));

    // ---- The look of the chapter, gliding; until the clouds gather for the finale the weather never gets worse
    const jump = first || story.chapter !== this.was || story.drops !== this.toldDrops || Math.abs(story.beatsIn - this.into - beats) > 1, decks = story.source === 'decks';
    // ONE HOT CUE, and the story goes on somewhere else: there we stand where it is told from at once (what is a matter of light still glides)
    const by = this.jumped(story, beats), cued = !first && (by > 1.5 || by < -LOOP);
    this.cue = first ? 99 : cued ? 0 : Math.min(99, this.cue + dt);   // (the page tells of a cue onto a drop in two frames: the end of its build, and the drop)
    // (and a third of a beat late: what the drop does begins as we get there)
    this.hit = cut && story.chapter === 'drop' ? (this.cue < 0.3 && story.beatsIn < 0.6 ? 0 : story.beatsIn) : Math.min(99, this.hit + beats);
    // the decks jumped back to where less of the story is told (a loop is none, tell(); nor is the decks' taking over from the ear)
    const back = story.drops < this.toldDrops || (cued && by < 0) || (decks && this.byDecks && ((story.chapter === 'breakdown' && this.was === 'build') || (story.chapter === this.was && story.beatsIn < this.into - LOOP)));
    if (first || cued || story.drops !== this.toldDrops) this.from = undefined; else if (story.chapter !== this.was) this.from = this.reveal;
    const r = this.reveal = back || story.drops !== this.toldDrops ? revealFor(story, this.from) : Math.max(this.reveal, revealFor(story, this.from)), few = fewBeats(story, this.from), inn = this.wayThere(story, first || cued, back, beats);
    const L = this.look, rose = L.aloft, want = risen(lookFor(story, this.want, r, few, inn, first || (back && decks) ? NOT_YET : this.want, this.from), f.story), finale = story.drops >= FINALE && story.chapter !== 'intro';
    if (story.chapter === 'intro' || finale || want.crack > 0 || gathering(story) > 0 || back) this.best = 0;
    this.into = story.beatsIn; this.byDecks = decks; this.ahead = story.toDrop; this.left = story.beatsLeft;
    this.toldDrops = story.drops;
    this.best = want.day = Math.max(this.best, want.day);
    // it breaks at the third drop; and wherever a cue takes us from the room up into the storm, as we go
    const bang = cut && finale && story.chapter === 'drop' && story.drops === FINALE;
    if (bang || (finale && this.whole && !first)) {
      // (after a short build, by ear, and on a cue it is hardly cracked yet: then the cracks run through first)
      this.broke = (bang ? story.beatsIn * 60 / a.bpm : 0) - (first || !this.whole || L.crack > 0.97 ? 0 : CRACKS_THROUGH);
      this.crackFrom = L.crack;
    } else this.broke = finale ? Math.min(99, this.broke + dt) : 99;
    const stands = !finale || this.broke < 0, through_ = cued && finale && this.whole && !bang;   // (from the room up into the storm: we go there through the window, from before the glass)
    this.cracking(story, a, want.crack, cut || finale, dt);
    const storm = !this.whole;                          // (up in it on the frame before)
    this.whole = !finale;
    for (const k of LOOKS) if (k !== 'crack' && k !== 'scud' && k !== 'rise') L[k] = cut ? want[k] : L[k] + (want[k] - L[k]) * (1 - Math.exp(-dt / (k === 'glint' && this.cue < 2 ? GLIDE.find : GLIDE[k])));   // (after a hot cue the bloom goes there as slowly as the photograph's light)
    L.rise = cut ? want.rise : L.rise + Math.max(-SUN_PACE * dt, Math.min(SUN_PACE * dt, want.rise - L.rise));   // (exactly where the story has it; after a cue it goes there, it does not jump)
    const moved = cued && !(storm && finale);           // (from one part of the storm to another we fly on: the cloud we are in stays round us and we go on out of it, the word grows and our pace rises over a second)
    if (moved && !through_) { L.aloft = want.aloft; L.whirl = want.whirl; L.wide = want.wide; }   // (up there or down here is a place too)
    if (storm && finale && !cut) L.aloft = Math.max(rose - 0.25 * beats, Math.min(rose + 0.25 * beats, L.aloft));   // (a cue out of the climb: through its cloud in beats, too)
    const anew = first || ((cut || cued) && finale !== storm);
    this.covering(story, want, anew, beats);
    if (first) this.wet = c01(L.rain * 3);              // it has rained since long before we looked
    const stab = this.answer(story, a, dt, beats);
    L.write = this.write(story, a, stab, cut, back, dt);
    this.penSeen = cued ? this.penTo / STROKES : cut || L.write < this.penSeen ? L.write : this.penSeen + (L.write - this.penSeen) * (1 - Math.exp(-dt / 2));
    this.press(story, L.write, cut, dt, beats);
    const came = this.was;
    this.was = story.chapter;

    const swell = swellAt(a.beatPhase), int = c01(a.intensity), sunny = c01(L.sun / 0.5);
    const burst = story.chapter === 'drop' ? Math.exp(-Math.max(0, this.hit) * 0.55) : 0;
    // the second drop is the sun's own: it shines into the lens, and is that much brighter out there (the beat's swell waits until the eye has got over it: one flash)
    // (the limiter hears of it only where it is seen: whoever comes in later in that round, or late in that drop, finds the day and no flash; `hit` is 99 outside a drop)
    const sunDrop = story.drops === FINALE - 1, sunrise = cut && sunDrop; this.lens.shines(L, want, cut, this.cue < 3, dt);   // (by then the land has its light, too)
    const flash = this.lens.flash(sunDrop ? this.hit : 99, sunrise ? (this.hit < 4.4 ? this.flashes.drop() : 1) : 0, first || this.cue < 0.3 || came !== 'build', dt);

    // ---- The accent on the line: which it is is told as it begins, and stays so
    this.lined = Math.min(99, this.lined + beats);
    const said = f.accent || null, begins = said !== null && said.since < 1 && (!this.line || said.since < this.line.since);
    let sunny_ = 0, dawns = 0;
    if (!said) {
      this.line = null;
      if (f.line !== undefined && f.line !== null) this.lined = Math.min(this.lined, f.line);   // (in a hand-over the line before us is the page's: the storm keeps back round that one too)
    } else {
      if (begins) this.lined = 0;
      if (begins) this.line = { since: 0, how: answerFor(story, want), much: 0, sky: 1 };
      if (this.line) {
        this.line.since = said.since;
        // (a drop close behind it must not find the sky just lit, or it would be held back: there the line is struck softly, and the limiter is not told. By ear, in a build, one may always be close)
        if (begins) { const soon = story.chapter === 'build' && (story.toDrop === null || story.toDrop < 1.7 * a.bpm / 60); this.line.sky = this.line.how === 'dawn' ? 1 : soon ? 0.5 : this.flashes.drop(); this.line.much = said.much * (this.line.how === 'sun' ? this.line.sky : 1); }
        sunny_ = this.line.how === 'sun' ? this.line.much * flareAt(said.since, a.bpm / 60) : 0; dawns = this.line.how === 'dawn' ? this.line.much * swellsAt(said.since) : 0;
      }
    }
    this.lens.flare = sunny_;

    // ---- The camera
    // (a drop that comes out of its build finds the camera there already; out of anything else it is a cut, and so is a cue to anywhere)
    if (through_) this.eye.stand(BEFORE_THE_GLASS);
    // (a short reveal is told fast: what is left of the way there has to run out before the cups' moment)
    const t = this.clock, cam = this.camera, e = this.eye.go(poseFor(onceIn(story, this.late), t, { r, few, pen: this.penSeen, inn, here: this.here }), dt, {
      cut: first || (cued && !through_) || (cut && came !== 'build' && came !== 'breakdown'), jump: jump || (this.late > 0 && this.here > 0 && this.here <= beats),   // (we are in, late in a breakdown: its own way begins)
      quick: story.chapter === 'drop' ? 5 : story.chapter === 'outro' && story.drops > 1 ? 0.4 : 0.75 * (story.drops === 1 && r > 0 ? Math.max(1, 14 * few) : 1), free: finale || inn < 1,
    });
    this.at.set(e[0] + 0.25 * Math.sin(t * 0.13), e[1] + 0.12 * Math.sin(t * 0.17 + 1), e[2]);
    this.w.uGoes.value.copy(this.at).sub(this.stood).multiplyScalar(cut || cued || dt <= 0 ? 0 : 1 / dt);
    this.stood.copy(this.at);
    cam.position.copy(this.at);
    cam.fov = lerp(40, 52, L.aloft) + 7 * L.aloft * c01((this.fast - INTO) / (FASTEST - INTO));   // (the faster, the wider)
    cam.updateProjectionMatrix();
    cam.lookAt(TV.set(this.at.x + e[3], this.at.y + e[4], this.at.z - 1));
    cam.rotateZ(0.004 * Math.sin(t * 0.21) + L.aloft * (0.025 * Math.sin(t * 0.31) - 1.0 * bendAt(this.way) * this.fast / UNIT));   // (it leans into its bends)
    cam.updateMatrixWorld();

    // ---- The weather
    this.clock += dt;
    this.drift += dt * (0.004 + 0.02 * L.wind);
    if (cut && story.chapter === 'drop' && (story.drops === 1 || bang) && (this.struck > 0.9 || !this.strike.big) && story.beatsIn < 1) this.hitBy(Object.assign({}, bang ? THIRD_STRIKE : FIRST_STRIKE, { sky: this.flashes.drop() }), bang ? 11 : 7);   // the first drop and the third come in a flash of lightning (whatever struck just before does not stand in its way; but a DJ who cues back to it again and again gets no strobe)
    this.lightning(story, f.story, a, stab, dt, begins && this.line && this.line.how === 'bolt' ? said : null);
    const day = c01(L.day), W = this.w;
    W.uEye.value.copy(cam.position);
    W.uCamR.value.setFromMatrixColumn(cam.matrixWorld, 0);
    W.uCamU.value.setFromMatrixColumn(cam.matrixWorld, 1);
    W.uCamF.value.setFromMatrixColumn(cam.matrixWorld, 2).negate();
    const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    W.uTan.value.set(th * cam.aspect, th);
    this.fly(story, a, cut || moved, bang, anew, dt, beats);
    // (what the storm does between its strikes. None right after a hot cue: what burns there goes out, and nothing pops)
    this.cells.go({ story, audio: a, dt, aloft: L.aloft, place: this.place, head: W.uFly.value.w, bend: W.uPace.value.w, way: this.way, fast: W.uPace.value.y, top: Math.tan(Math.asin(Math.max(-1, Math.min(1, W.uCamF.value.y))) + Math.atan(th)), within: this.rain.within = this.sky.within, word: this.sky.uCloudWord.value, struck: this.struck, still: (this.cue < 0.3 && !first) || dayFor(story) > 0.34 });
    W.uAloft.value.set(L.aloft < 0.002 ? 0 : L.aloft, this.way, L.crack < 0.002 ? 0 : L.crack, stands ? 1 : 0);
    this.glass.uBroke.value = this.broke;
    this.glass.shards.visible = !stands && this.broke < 3.6;
    this.glass.cracks.visible = L.crack > 0.002 && stands;
    this.glass.uLens.value = ease((-0.3 - this.at.z) / 1.5) * c01(L.rain * 1.5);
    W.uSky.value.set(day, lerp(lerp(0.74, 0.40, ease(day)), 0.70, L.aloft), 1 - ease((day - 0.05) / 0.80), 0.45 * L.dark);   // (after the first drop it is at its darkest: its lightning lights it, and the word)
    W.uDawn.value = L.dawn < 0.002 ? 0 : L.dawn * (1 + 0.6 * dawns);
    W.uSunAt.value.set(NOTCH - 0.30 * L.climb, sunHigh(L.rise) + 0.05 * L.climb, L.sun * (1 + 0.12 * burst + 0.5 * flash + 0.35 * sunny_ + 0.22 * (1 - flash) * (swell - 0.5) * int * sunny + 0.20 * this.lit), c01(L.ray));
    const deg = degreesAt(L.rise);
    W.uMorn.value.set(L.morn < 0.002 ? 0 : L.morn > 0.998 ? 1 : L.morn, momentOf(deg), brightAt(L.rise) * (1 + 0.40 * dawns), deg);
    W.uMorn2.value.set(1 / meanAt(L.rise), ease((L.rise - 0.72) / 0.36) * (0.75 + 0.5 * flash + 0.25 * sunny_), Math.min(1, 0.55 * L.glint + 0.45 * discOut(L.rise)), 0.030 * (L.rise - 1));
    W.uEyes.value = lerp(1, eyesAt(L.rise), W.uMorn.value.x) * (1 - 0.62 * L.stop); W.uMorn.value.z *= 1 - 0.38 * L.stop; W.uSunAt.value.z *= 1 - 0.58 * L.stop;
    this.sunIn(story, L, flash);
    W.uAir.value.set(L.rain, L.wind, this.clock, this.drift);
    this.colours(f, W.uSky.value.z);
    if (a.onKick) this.ring = 0; else this.ring = Math.min(99, this.ring + beats);
    this.breeze.go(a, beats, L.wind);
    this.outsideEye(dt);

    // at the finale's hit it stands there as wide as the screen, and it burns as it did on the glass until the clouds take us in
    const lands = finale && story.chapter === 'drop' ? (0.70 + 0.50 * Math.exp(-Math.max(0, this.hit) * 0.5)) * (1 - ease((this.hit - 7) / 6)) * (1 + 0.16 * int * (strokeAt(a.beatPhase) - 0.2)) : 0;
    const inside = c01((this.at.z + 1) / 6);           // (seen from the room it stands clear of the window's wood)
    this.sky.uCloudWord.value.set(finale ? 0 : lerp(lerp(-0.10, -0.05, inside), 0, L.aloft), lerp(lerp(0.215, 0.165, inside), 0.045, L.aloft) + (finale ? 0.13 * Math.sin(Math.PI * L.aloft) : 0), L.wide,
      L.cloud * (lerp(0.12 + 0.20 * inside, 0.42, L.aloft) + lerp(finale ? 0.28 : 0.9, 0.22, L.aloft) * W.uBolt.value.w + 0.10 * (1 - L.aloft) * strokeAt(a.beatPhase) * int + 0.07 * L.aloft * swell * int + 0.5 * this.lights[ROLL] + lands) * (stands ? 1 - L.write * this.penInk : 1));   // (it goes from there to the glass)
    W.uLamps.value = c01(1 - day / 0.55) * (0.75 + 0.25 * L.soft);
    // its own exit: the mist closes, then it is dark; its entrance: the mist lifts (the page fades it in)
    const out = f.own && f.exit > 0 ? c01(f.exit) : 0, into = f.own && !(f.exit > 0) && story.chapter !== 'drop' ? c01(1 - f.arrive) : 0;
    W.uVeil.value.set(Math.max(mistAt(out), ease((into - 0.35) / 0.65)), darkAt(out));

    // ---- The glass
    if (a.onKick) this.glass.water.knock(0.10 * int);
    if (stab > 0) this.glass.water.knock(0.05 * stab);
    if (a.onBeat && mod(a.beatIndex, story.chapter === 'breakdown' ? 2 : 4) === 0) this.glass.water.drip(Math.floor(this.pen));
    this.glass.water.step(dt, Math.max(L.rain, 0.10) * lerp(1, 0.55, L.heavy), L.heavy, L.rain < 0.05 ? 0.6 : 0.4);   // some always land, on the best of days
    this.glass.uShake.value = Math.min(1, a.kick * int + 0.6 * this.lit);
    this.bloom = lerp(0.8, 0.55, day) * (1 - 0.6 * c01(a.dropFlash)) * (1 - Math.max(0.25 * sunny, 0.36 * L.aloft, 0.30 * L.burn) * a.beat * int);   // the page's own bloom pumps too: the sun is bright enough, and so is the word in the storm
    const through = this.glass.uThrough.value = ease((this.at.z - 0.3) / 2.2);
    this.room.visible = this.at.z > 0.9;
    this.glass.uniforms.uGlass.value.set(L.mist, L.soft < 0.03 ? 0 : L.soft, L.open, 0.35 * story.vocal * L.soft);
    this.glass.uniforms.uWord.value.set(L.write, L.ink * this.penInk, L.blaze * (1 + 0.5 * burst), 1 + (0.35 * (1 - flash) * sunny * (swell - 0.5) + L.burn * (0.11 * strokeAt(a.beatPhase) - 0.025)) * int);
    this.glass.uniforms.uBurn.value = (L.burn < 0.002 ? 0 : L.burn) * (1 + 0.15 * burst + 0.15 * W.uBolt.value.z);
    this.burn(day, through);
    this.inside.uCup.value.set(ease((day - 0.78) / 0.2), this.ring, 0.10 * int, this.clock);
    this.glass.uShaft.value = L.shaft * through * W.uSunAt.value.z * lerp(0.36, 0.20, day);
    const c = this.glass.uCentre.value, d = TV.set(W.uSunAt.value.x, limb(W.uSunAt.value.y), -1), depth = Math.max(0.05, d.dot(W.uCamF.value));
    c.set(d.dot(W.uCamR.value) / depth / W.uTan.value.x * 0.5 + 0.5, d.dot(W.uCamU.value) / depth / W.uTan.value.y * 0.5 + 0.5);
    this.glass.uFind.value = L.find < 0.002 ? 0 : L.find;
    this.glass.uBeam.value.set(PICTURE[0], PICTURE[1], PICTURE[2], 1.15);

    const now: Now = { f, story, look: L, dt, beats, clock: this.clock, day, swell, intensity: int, sunny, ring: this.ring, cut, finale, through, wind: this.blow, wet: this.wet };
    if (this.whole_ && !this.photo.taken && pageRenderer && cut) {   // once, as the page makes the scene ready
      this.photo.shoot(pageRenderer, this.viewPass, this.outside, { shades: this.shadePass, parts: [this.sky, this.lake, this.land, this.tree, this.rain, this.leaves], now });
    }
    for (const p of this.parts) if (p.update) p.update(now);
    this.draw(now);
  }
  /**
   * The low cloud of the groove goes and comes over beats, also where a hot cue takes it out of its moment or into one: called off, or
   * wanted elsewhere, it drifts on faster and thins, and the next one gathers once it has gone. `at`: the whole picture is cut: it is where it is wanted.
   */
  private covering(story: Readonly<Story>, want: Look, at: boolean, beats: number): void {
    const L = this.look, scud = this.sky.uScud.value, to = scudFor(story)[0], step = 0.3 * beats;
    const go = function (x: number, y: number, by: number): number { return x + Math.max(-by, Math.min(by, y - x)); };
    if (at) { L.scud = want.scud; scud.x = to; } else {
      const here = want.scud > 0 && (L.scud <= 0 || Math.abs(to - scud.x) < 0.2 + 2 * beats);
      if (here) { scud.x = L.scud <= 0 ? to : go(scud.x, to, step); L.scud = go(L.scud, 1, 0.5 * beats); } else { scud.x += 0.22 * beats; L.scud = go(L.scud, 0, 0.35 * beats); }
    }
    scud.z = ease(L.scud);
  }
  /**
   * How far on the way in from the clouds we are (wayIn). It never goes back but with the decks, and never faster than an eighth of it a
   * beat. `anew`: nothing before this frame counts: a cue into the groove finds us where the track itself would have.
   */
  private wayThere(s: Readonly<Story>, anew: boolean, back: boolean, beats: number): number {
    if (anew) this.come = s.chapter === 'groove' && s.source === 'decks' && !(this.was === 'groove' && this.inn >= 1 && s.beatsIn > this.into) ? fromTheLake(this.tease) : { at: 1, p: 0, by: 0 };   // (who is behind the window, and is cued on, stays there)
    // (on the frame the chapter begins in it goes on too, or it would stand still for one; a breakdown counts what it adds from its own first beat)
    else if (s.chapter !== this.was) this.come = { at: Math.min(1, this.inn + this.innBy * (s.chapter === 'groove' ? beats : Math.max(0, beats - s.beatsIn))), p: c01(s.p), by: this.innBy };
    const told = wayIn(s, this.tease, this.come), was = this.inn;
    this.inn = anew || back ? told : Math.min(Math.max(was, told), was + beats / 8);
    if (anew || back) this.innBy = 0; else if (beats > 0) this.innBy = (this.inn - was) / beats;
    this.here = this.inn < 1 ? 0 : anew ? s.beatsIn : this.here + beats;
    if (anew || !(lateFor(s, this.tease) > 0)) this.late = 0; else if (this.inn < 1) this.late = s.beatsIn;
    return this.inn;
  }
  private into = 0;          // the frame before: how far into its chapter it was, did the decks tell it
  private byDecks = false;
  private ahead: number | null = null;   // and the beats to the next drop, and to its chapter's end, where they are known
  private left: number | null = null;
  private cue = 99;          // seconds since the last hot cue
  /**
   * How far the decks have jumped with this frame, in beats of the track (0: the music simply went on; under 0: back). The next drop
   * tells it exactly where it is the same one as before; over a drop's line, and after the last of them, the chapters do.
   */
  private jumped(s: Readonly<Story>, beats: number): number {
    if (s.source !== 'decks' || !this.byDecks || this.was === null) return 0;
    const on = s.drops - this.toldDrops, went = s.beatsIn - this.into - beats;
    if (on === 0 && s.toDrop !== null && this.ahead !== null) return this.ahead - s.toDrop - beats;
    if (on === 1 && s.chapter === 'drop') return (this.ahead || 0) + s.beatsIn - beats;
    if (on === -1 && this.was === 'drop' && s.toDrop !== null) return -this.into - s.toDrop;
    if (on !== 0) return Infinity * on;
    if (s.chapter === this.was) return went;
    if (this.left === null || this.left < 1.5) return 0;   // (its chapter was over)
    const over = this.into + (s.beatsLeft === null ? 99 : s.beatsLeft);   // (a loop over a chapter's line)
    return over < LOOP ? -over : Infinity * Math.sign(CHAPTERS.indexOf(s.chapter) - CHAPTERS.indexOf(this.was) || 1);
  }

  /**
   * The hand on the glass: it comes slowly once the word is whole, faster only where the drop is near (by ear nobody knows: there
   * it always may be), and the mist takes it back after the first drop. Whoever cues straight onto that drop finds it there.
   */
  private press(s: Readonly<Story>, write: number, cut: boolean, dt: number, beats: number): void {
    const stays = (s.drops === 0 && write >= 1 && this.penTo === STROKES && (s.chapter === 'breakdown' || s.chapter === 'build')) || (s.drops === 1 && s.chapter === 'drop' && s.beatsIn < 6);
    if (cut) this.hand = s.drops === 1 && s.chapter === 'drop' ? 1 : 0;
    else if (stays) this.hand = Math.min(1, this.hand + beats / (s.source === 'microphone' ? 5.5 : s.toDrop === null || s.drops > 0 ? 20 : Math.max(4, Math.min(20, s.toDrop - 2))));
    else { this.hand *= Math.exp(-(s.drops === 1 ? beats / 3.6 : dt / 0.8)); if (this.hand < 0.01) this.hand = 0; }
    this.glass.uHand.value = this.hand;
  }
  /**
   * The flight through the storm (way.ts says how fast): with the music, a steady way and on each beat a shove. We are at one
   * place in it, and that moves on: the clouds, the rain and the leaves all pass us because of that. `bang`: the
   * window breaks: we are far below the clouds still, and the way through them begins anew, at a place chosen for what comes. `anew`: the picture is cut.
   */
  private fly(story: Readonly<Story>, a: Frame['audio'], cut: boolean, bang: boolean, anew: boolean, dt: number, beats: number): void {
    const W = this.w, high = this.look.aloft, per = a.bpm / 60, want = story.drops === 0 ? -OUT_OF_THEM * high : speedFor(story, per), down = story.drops === 0 && this.inn < 1, at = this.place, was = at.y;
    if (bang) { this.way = 0; at.set(61, 0, 23); }
    this.fast = cut || (story.chapter === 'drop' && story.drops === FINALE) ? want : this.fast + (want - this.fast) * (1 - Math.exp(-dt / 0.35));
    const hard = high * (down ? 0.25 : 0.85), shove = 1 + hard * (1.22 * Math.exp(-a.beatPhase * 4) - 0.30), go = shove * dt, head = headingAt(this.way), units = this.fast / UNIT;
    this.way += units * go;
    at.x = (at.x + Math.sin(head) * units * go) % AGAIN; at.z = (at.z - Math.cos(head) * units * go) % AGAIN;
    // it goes up and down a little; on the way in we go BACKWARDS and sink, from the first beat on: the towers go away from us, and up
    at.y = 0.28 * Math.sin(this.way * 0.21) + 0.14 * Math.sin(this.way * 0.53 + 2) + (down ? 0.9 - 2.0 * this.inn : 0) + riseAt(high);
    const half = 4 * high * (1 - high), steep = down ? 0.8 * high + 1.0 * half : 0.6 * half, on = units * go;   // (backwards and down is the way forwards and up, run back)
    const climbs = cut || bang || dt <= 0 || Math.abs(on) < 1e-4 ? steep : Math.max(-6, Math.min(6, (at.y - was) / on));
    W.uFly.value.set(at.x, at.y, at.z, head);
    W.uPace.value.set(this.way, units * shove, climbs, bendAt(this.way));
    // the clouds we fly through (way.ts): how far off they are by the beats that are left, with what the shove has given already. Where we fly slowly they come to us
    const c = high > 0.5 ? cloudFor(story) : null, pace = Math.max(0.9, units / per), ahead = function (x: number): number { const p = mod(x, 1); return hard * (0.305 * (1 - Math.exp(-4 * p)) - 0.30 * p); };
    const off = function (b: number): number { return pace * (b + ahead(a.beatPhase + b) - ahead(a.beatPhase)); };
    this.sky.meet(c && [off(c.in), off(c.out), c.bank], units * go, (pace * per - units) * go, pace, head, beats, at.y, anew);
    // (the faster we fly the more of the towers' heads go by before the word)
    const heads = this.sky.uHeads, many = ease((this.fast - 180) / 80) * c01(3 * high - 2) * (story.chapter === 'outro' ? 1 - c01(story.p * 5) : 1);
    this.sky.uRush.value = c01((this.fast - 380) / 160);
    heads.value = anew ? many : heads.value + Math.max(-0.3 * beats, Math.min(0.3 * beats, many - heads.value));
    // what the wind carries passes at a speed one can see, whatever ours is (m)
    const run = Math.abs(this.fast);
    this.streams += (down ? -0.35 : 1) * (6 + 30 * (1 - Math.exp(-run / 60)) + run / 80) * go;
    this.air.uWhirl.value.set(this.look.whirl * high, this.streams, steep);
  }
  private lined = 99;        // beats heard since the last accent on a line, its own or the page's
  private wet = 0;           // how wet everything out there is: at once in the rain, dry again a minute after it
  private blown = 0;         // how far the wind has blown (m), and how fast it blows now
  private blow = 0;
  /** The eye outside, the wind, the wet, and the sun's own look at the land. */
  private outsideEye(dt: number): void {
    const L = this.look, o = this.outside, cam = this.camera, e = this.at;
    this.blow = 0.6 + 9 * L.wind; this.blown += dt * this.blow;
    this.wet += (c01(L.rain * 3) - this.wet) * (1 - Math.exp(-dt / (L.rain * 3 > this.wet ? 3 : 25)));
    o.position.set(e.x * 0.1, 1.75 + e.y * 0.05 + (this.toldDrops === 0 ? heightAt(this.inn) : highAt(L.aloft)), metresAt(e.z));
    o.quaternion.copy(cam.quaternion);
    o.fov = cam.fov; o.aspect = cam.aspect;
    o.updateProjectionMatrix(); o.updateMatrixWorld();
    this.uStand.value.copy(o.position);
    this.uGust.value.set(this.blown, c01(L.wind), this.breeze.since, this.wet);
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

  /** The finger: how much of the word is written, 0 to 1. A stab begins a stroke, within what the story allows and asks for. */
  private write(story: Readonly<Story>, a: Frame['audio'], stab: number, cut: boolean, back: boolean, dt: number): number {
    const seen = onceIn(story, this.late), least = penLeast(seen), most = this.inn < 0.97 ? least : penMost(seen), decks = story.source === 'decks';
    if (cut) { this.pen = this.penTo = Math.floor(least); this.penInk = 1; }
    else if (story.drops > 0) this.penTo = STROKES;     // past the first drop without its bang: a cue, or a deck that takes over there
    else if (back && most < this.pen) this.penTo = Math.floor(least);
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
    const level = through * lerp(1, 0.22, ease(day / 0.9)) * (0.26 + 0.24 * lick + 1.75 * this.lights[FLARE] + 0.25 * this.heat);
    this.w.uFireAt.value.set(FIRE[0] + 0.7 * wave(t * 3.1, 20), FIRE[1] + 0.6 * wave(t * 4.3, 60) + 0.5 * this.lights[FLARE], FIRE[2]);
    this.w.uFire.value.set(FIRE_RED[0], FIRE_RED[1], FIRE_RED[2]).multiplyScalar(level);
  }

  /**
   * The window cracks on the music's beat, each time within the beat's first quarter, and holds until the next, wherever in
   * a beat the chapter began. Where no third drop comes it heals as slowly as the sky clears. `at`: it is there at once.
   */
  private cracking(story: Readonly<Story>, a: Frame['audio'], want: number, at: boolean, dt: number): void {
    const L = this.look, beat = Math.floor(a.beatPos);
    if (this.broke < 0) { L.crack = lerp(this.crackFrom, 1, ease(1 + this.broke / CRACKS_THROUGH)); return; }   // the drop is here, and the window hardly cracked: it cracks through
    if (at) L.crack = this.crackTo = want;
    else if (!this.whole) L.crack = this.crackTo = 0;   // back from the storm: the window we come back to is a new one
    else if (want < L.crack) {
      if (!(gathering(story) > 0)) L.crack += (want - L.crack) * (1 - Math.exp(-dt / GLIDE.crack));   // (never while the third drop is still ahead)
      this.crackTo = L.crack;
    } else if (a.beatPhase < 0.25 && (beat !== this.crackBeat || story.chapter !== this.crackIn)) {
      // (not on audio.onBeat alone: the decks may tell of the chapter a moment after its first beat)
      this.crackFrom = L.crack; this.crackTo = want; this.crackBeat = beat; this.crackIn = story.chapter; this.crackAt = a.beatPhase;
    }
    if (this.crackTo > L.crack) L.crack = Math.max(L.crack, beat === this.crackBeat ? lerp(this.crackFrom, this.crackTo, ease((a.beatPhase - this.crackAt) / (0.25 - this.crackAt))) : this.crackTo);
  }
  private crackFrom = 0;     // the step under way: from, to, in which beat and which chapter, and where in the beat it began
  private crackTo = 0;
  private crackBeat = NaN;
  private crackIn: Chapter | null = null;
  private crackAt = 0;

  /** Frame.story as it is told here: a DJ's loop of a few beats does not turn the picture back. */
  private tell(as: Readonly<Story>): Story {
    if ((as.chapter === 'groove' || as.chapter === 'peak') && as.beatsLeft !== null) this.long = as.beatsIn + as.beatsLeft;
    const s = grooveOn(as, this.long);
    const o = this.told, back = !this.snap && this.was === s.chapter && s.drops === o.drops && s.beatsIn < o.beatsIn && o.beatsIn - s.beatsIn < LOOP;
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
    const dark = 1 - W.uSky.value.w;
    W.uZenith.value.copy(uFairSky.value).multiplyScalar(dark * lerp(0.5, 0.92, day)); wash(W.uZenith.value, gray * 0.95);
    W.uHaze.value.copy(uFairHaze.value).multiplyScalar(dark * lerp(0.47, 0.95, day)); wash(W.uHaze.value, gray * 0.9);
    W.uLand.value.copy(uFairLand.value).multiplyScalar(dark * lerp(0.73, 1.1, day)); wash(W.uLand.value, gray * 0.92);
    mix3(W.uSunC.value, a, b, 0.12, 0.35, 1, 0); own(W.uSunC.value, SUN_GOLD, 0.62);
    mix3(W.uGlow.value, a, b, 0.25, 0.05, 0.9, 0);
    // (the sunrise has its own colours, whatever the palette: the air makes them, and all that stands under it has them from there)
    const M = W.uMorn.value.x;
    if (M > 0) {
      const h = hourAt(this.look.rise), to = function (o: THREE.Vector3, c: number[]): void { o.set(lerp(o.x, c[0], M), lerp(o.y, c[1], M), lerp(o.z, c[2], M)); };
      to(W.uZenith.value, h.zenith); to(W.uHaze.value, h.haze); to(W.uSunC.value, h.sun); to(W.uLand.value, h.land);
    }
  }

  /**
   * The weather in the room. In the storm the ceiling is as cold as the sky, and only the heads have the palette's colour, as the lamps across the lake do
   * (less so while the word burns in it). While the sky over the ridge begins to glow the big bar over the DJ warms, slowly, amber, and the ceiling after it; the drop on which the sun comes over
   * it is gold in every lamp (said before it, in the dark: the lamps are lit by then), and the bars keep its colour for as long as it shines.
   */
  private sunIn(story: Readonly<Story>, L: Readonly<Look>, flash: number): void {
    const up = ease((L.rise - 1) / 0.26) * c01(L.sun / 0.5), its = story.drops === FINALE - 1 && story.chapter === 'drop', near = story.drops === FINALE - 2 && story.chapter === 'build' && story.toDrop !== null && story.toDrop < 1.4;
    const storm = 0.75 * c01(1 - L.day / 0.6) * (1 - 0.6 * L.burn);
    stageLights.wash(storm, STORM, 'bars');
    stageLights.wash(storm, STORM, 'big');
    stageLights.wash(storm, STORM, 'ceiling');
    stageLights.wash(L.dawn * (1 - up), AMBER, 'big', lerp(0.20, 0.55, L.dawn));
    stageLights.wash(0.6 * L.dawn * (1 - up), SUNLIT, 'bars');
    stageLights.wash(0.6 * L.dawn * (1 - up), SUNLIT, 'ceiling');
    stageLights.wash(0.4 * L.dawn * (1 - up), SUNLIT, 'heads');
    stageLights.wash(up, AMBER, 'big');
    stageLights.wash(up * lerp(0.9, 0.55, L.climb), SUNLIT, 'bars');
    stageLights.wash(up * lerp(0.9, 0.4, L.climb), SUNLIT, 'ceiling');
    stageLights.wash(near ? 1 : its ? 1 - ease((story.beatsIn - 4) / 6) : 0, SUNLIT, 'all');
    stageLights.flash(1.2 * Math.sqrt(c01(flash)), SUNLIT);
  }
  /**
   * Strikes on the synth's stabs (strikeOn) and, where there are none, on the music's beat (strikeFor), those never within a
   * second and a half of the last; and what is left of it.
   */
  private lightning(story: Readonly<Story>, raw: Readonly<Story>, a: Frame['audio'], stab: number, dt: number, line: Readonly<Accent> | null): void {
    this.struck = Math.min(99, this.struck + dt); this.flashes.tick(dt, dt * a.bpm / 60);
    const on = stab > 0 && this.struck > 0.6 ? strikeOn(story, this.gap, this.heard) : null, near = this.lined < 8 || (this.lined > 24 && this.lined < 33);
    // (round a line the storm's own keep back, a stab's too: the clouds light up, no bolt comes down, so that the line's is the one)
    if (on && near) on.bolt = false;
    if (line) { const n = 2000 + mod(Math.round(a.beatPos), 997); this.hitBy(Object.assign(strikeOnLine(story, line, n), { sky: this.line!.sky }), n); }
    else if (on) this.hitBy(on, this.heard % 997 + 1000);
    else if (a.onBeat && this.struck > 1.5 && this.flashes.room(story.toDrop, a.bpm / 60) && (story.chapter !== 'breakdown' || story.drops >= FINALE || this.without > 32)) {
      const s = strikeFor(story, a.beatIndex), k = falls(raw) ? c01(raw.p) : 0;   // (in a build that falls each comes nearer)
      if (s && k > 0) { s.near = lerp(s.near, 0.85, k); s.gain = lerp(s.gain, 0.62, k); s.bolt = s.bolt || k > 0.4; }
      if (s && near) { s.bolt = false; s.gain *= 0.7; }
      if (s) { this.hitBy(s, mod(a.beatIndex, 997) + 1); this.flashes.lit(); }
    }
    const s = this.strike, r = this.boltSeed, high = this.look.aloft, soft = lerp(s.rise ?? 0.07, 0.20, high), T = this.struck, B = this.w.uBolt.value;
    const left = Math.max(0, ease(T / soft) * s.gain * (s.sky ?? 1) * afterglow(T, lerp(s.big ? 3.4 : 4.2, 3.2, high), hash(r * 4.7)) * lerp(1, 0.62, high) - 0.006);   // (its last hundredth no eye sees, and it costs as much as the first)
    B.set(this.boltX, lerp(0.10, 0.34, s.near), left * lerp(0.20, 0.76, s.near) * (s.line ? 0.55 : 1), left * (s.line ? 2.0 : 1.5));   // (the line's is in the clouds: they light up from inside, and the land and the tree stand dark before them)
    if (!s.line) stageLights.flash(1.25 * Math.sqrt(left * lerp(0.5, 1, s.near)), BOLT, s.big ? 'all' : 'bars', s.big ? null : this.boltX / 0.6);   // and a strike in the room, from the side it comes from,
    if (!s.big && !s.line) stageLights.flash(Math.sqrt(left * lerp(0.25, 0.8, s.near)), BOLT, 'ceiling', this.boltX / 0.6);                                         // and in the clouds over the crowd
    // the bolt itself: in two frames it is down, it goes sooner than its light in the clouds, and none hangs there as a gray wire
    const how = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute, hold = s.big ? 0.34 : s.line ? 0.32 : 0.24;
    const light = s.bolt ? ease(T / lerp(0.07, 0.20, high)) * Math.exp(-T * 7) * (1 - ease((T - hold) / 0.20)) * (s.rise === undefined ? s.gain : 0.6) * (s.line ? 1.25 : 1) : 0;
    for (let i = 0; i < this.boltCount; i++) how.setY(i, light * this.boltLit[i] * c01(1 + (T / 0.034 - this.boltWhen[i]) * 4));
    how.needsUpdate = true;
    this.boltGeo.instanceCount = light > 0.004 ? this.boltCount : 1;
  }
  private hitBy(s: Strike, seed: number): void { this.strike = s; this.struck = 0; this.boltSeed = seed; this.writeBolt(); }
  private boltX = 0;                                 // where it is, in the middle of its way
  private boltCount = 1;                             // how many pieces this one has; how bright each is beside the brightest, how far down its way
  private boltLit = new Float32Array(BOLT_SEGS);
  private boltWhen = new Float32Array(BOLT_SEGS);
  /** The way of the strike down the sky: a broken line from the clouds to the hills, what branches off it, and roughly the same for the light (uArc). */
  private writeBolt(): void {
    const s = this.strike, r = this.boltSeed, high = this.look.aloft, seg = this.boltGeo.getAttribute('aSeg') as THREE.InstancedBufferAttribute, how = this.boltGeo.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    const arcs = this.w.uArc.value, x0 = s.big ? -0.20 : s.rise === undefined ? s.line && high < 0.5 ? -0.35 + 0.22 * hash(r * 1.3) : (hash(r * 1.3) - 0.5) * 0.60 - 0.06 : (hash(r * 1.3) - 0.5) * 0.9,   // (a bolt not behind the tree)
      top = s.big ? 0.62 : lerp(0.24, 0.5, s.near), thick = s.big ? 0.0026 : lerp(0.0010, 0.0020, s.near) * (s.line ? 1.15 : 1);
    this.boltCount = 1; this.boltLit[0] = 0; this.boltX = x0;
    this.w.uArcLit.value.forEach(function (_, i, all) { all[i] = s.big && i > 2 ? [0.30, 0.55, 0.16][i - 3] : 1; });
    if (!s.bolt) {                                      // a light in the clouds behind the hills, as wide as they are
      arcs.forEach(function (q, i) { const x = x0 + (i - 3) * 0.09; q.set(x, 0.05 + 0.07 * hash(r + i), x + 0.09, 0.05 + 0.07 * hash(r + i + 1)); });
      this.w.uArcs.value.set(0.016, 0.060);
      return;
    }
    let n = 0;
    /** A broken line of `count` pieces (a power of 2), as broken in its small ones as in its large ones: its corners. */
    const line = function (a: number[], b: number[], count: number, rough: number, salt: number): number[][] {
      const p: number[][] = []; p[0] = a; p[count] = b;
      for (let h = count; h > 1; h /= 2) for (let i = 0; i < count; i += h) {
        const u = p[i], v = p[i + h], k = (hash(salt + (i + h / 2) * 3.31) - 0.5) * rough;
        p[i + h / 2] = [(u[0] + v[0]) / 2 - (v[1] - u[1]) * k, (u[1] + v[1]) / 2 + (v[0] - u[0]) * k];
      }
      return p;
    };
    /** Puts it in the sky: how wide it begins and how bright, how much of both is left at its end, how far down the way it begins and ends. */
    const put = (p: number[][], wide: number, lit: number, left: number, from: number, to: number, out = 0): void => {
      for (let i = 0; i + 1 < p.length && n < BOLT_SEGS; i++, n++) {
        const k = i / (p.length - 1);
        seg.setXYZW(n, p[i][0], Math.max(p[i][1], 0.003), p[i + 1][0], Math.max(p[i + 1][1], 0.003)); how.setX(n, wide * lerp(1, left, k));
        this.boltLit[n] = lit * (out > 0 ? ease(k / out) : lerp(1, left, k)); this.boltWhen[n] = lerp(from, to, k);
      }
    };
    /** What branches off p: each bends away from it, downwards, and ends in the air. */
    const arms = (p: number[][], many: number, long: number, wide: number, lit: number, salt: number, begins: number): number[][][] => {
      const all: number[][][] = [];
      for (let j = 0; j < many; j++) {
        const N = p.length - 1, i = Math.min(N - 1, Math.floor(N * (0.10 + 0.78 * (j + hash(salt + j * 5.7)) / many))), k = Math.min(N, i + (N >> 3) + 1);
        const turn = (0.45 + 0.65 * hash(salt + j * 2.3)) * (hash(salt + j * 8.9) < 0.5 ? -1 : 1), l = long * (0.35 + 0.95 * hash(salt + j * 9.1)) * (1 - 0.4 * i / N);
        const dx = p[k][0] - p[i][0], dy = p[k][1] - p[i][1], d = Math.max(Math.hypot(dx, dy), 1e-6), c = Math.cos(turn), z = Math.sin(turn);
        const q = line(p[i], [p[i][0] + (dx * c - dy * z) / d * l, p[i][1] + (dx * z + dy * c) / d * l - 0.12 * l], 16, 0.55, salt + j * 41);
        put(q, wide, lit, 0.15, begins + (1 - begins) * i / N, begins + (1 - begins) * i / N + 0.3); all.push(q);
      }
      return all;
    };
    // the line itself comes out of the cloud: its first stretch is hidden in it, more and more of it shows
    const main = line([x0, top], [x0 + (s.big ? 0.05 : (hash(r * 2.1) - 0.5) * 0.22), 0.004], BOLT_MAIN, 0.62, r), at = function (p: number[][], k: number): number[] { return p[Math.round(k * (p.length - 1))]; };
    put(main, thick, 1, 0.75, 0, 1, s.big ? 0.10 : 0.22);
    const lay = function (i: number, a: number[], b: number[]): void { arcs[i].set(a[0], a[1], b[0], b[1]); };
    if (s.big) {
      // the second way down goes off to the right, over the word, and comes down beside the tree; an arm runs along the clouds to the left
      const fork = at(main, 0.40), turn = [0.25, 0.27], over = line(fork, turn, 32, 0.5, r + 200), down = line(turn, [0.285, 0.004], 64, 0.55, r + 300), run = line(at(main, 0.34), [-0.66, 0.33], 32, 0.55, r + 400);
      put(over, thick * 0.72, 0.8, 0.85, 0.40, 0.7); put(down, thick * 0.66, 0.75, 0.7, 0.7, 1.1); put(run, thick * 0.5, 0.55, 0.3, 0.34, 0.8);
      arms(arms(main, 7, 0.24, thick * 0.42, 0.42, r + 500, 0)[2], 2, 0.10, thick * 0.3, 0.25, r + 600, 0.6);
      arms(over, 4, 0.16, thick * 0.38, 0.36, r + 700, 0.5); arms(down, 5, 0.15, thick * 0.36, 0.34, r + 800, 0.7); arms(run, 4, 0.13, thick * 0.32, 0.26, r + 900, 0.4);
      lay(0, at(main, 0), at(main, 0.4)); lay(1, at(main, 0.4), at(main, 0.7)); lay(2, at(main, 0.7), at(main, 1)); lay(3, fork, at(over, 1)); lay(4, at(down, 0), at(down, 1)); lay(5, at(run, 0), at(run, 1));
    } else {
      const off = arms(main, 6, 0.42 * top, thick * 0.45, 0.42, r + 500, 0);
      for (let j = 0; j < 6; j += 2) arms(off[j], 2, 0.16 * top, thick * 0.3, 0.22, r + 600 + j * 50, 0.5);
      for (let i = 0; i < 6; i++) lay(i, at(main, i / 6), at(main, (i + 1) / 6));
    }
    this.w.uArcs.value.set(0.0016, s.big ? 0.0070 : 0.015);
    this.boltCount = n; this.boltX = arcs[2].x;
    seg.needsUpdate = how.needsUpdate = true;
  }

  /** The passes, back to front. In no page (a test) there is no renderer, and no picture. */
  private draw(n: Now): void {
    const r = pageRenderer;
    if (!r) return;
    const back = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    this.bolt.renderOrder = n.look.aloft >= 0.46 ? 9.5 : 1;   // up there it is among the clouds (they hide it, BOLT_FS), not behind the land
    // (once at least, though the intro begins in the clouds: the leaves up there read it too, and what was never drawn is no shadow map)
    if (groundSeen(n.look.aloft) || !this.shaded) { this.shaded = true; r.setRenderTarget(this.shade); r.clear(); r.render(this.shadePass, this.sunEye); }
    for (const p of this.parts) if (p.draw && p !== this.glass) p.draw(r, n);
    r.setRenderTarget(this.view); r.clear(); r.render(this.viewPass, this.outside);
    this.glass.draw(r);
    r.autoClear = auto;
    r.setRenderTarget(back);
  }
}

const TV = new THREE.Vector3();
/** Where the sun shines from into the lens: its middle, and while the ridge hides a part of it, the middle of what is out. The same as in lens.ts. */
function limb(y: number): number { return Math.max(y, 0.5 * (y + DISC + RIDGE)); }
/** So many beats back, or fewer, is a DJ's loop, not a cue. */
const LOOP = 8.5;
/** How fast the sun goes at the most (riseFor's measure, a second): as fast as the second drop lifts it. */
const SUN_PACE = 1.5;
/** How fast we go backwards out of the storm's clouds (m/s). */
const OUT_OF_THEM = 45;
/** So many units on, the storm's noise is what it was (sky.ts reads it at scales that all go into it): the place is counted within that. */
const AGAIN = 200;
/** What answers a hit, in RainWindow.lights: the seconds it takes to come up (twice over), and how fast it goes out again. */
const ANSWER = [[0.034, 9], [0.034, 9], [0.034, 9], [0.055, 4.5], [0.042, 9]], ROLL = 3, FLARE = 4;
/** Seconds in which a window that is hardly cracked cracks through at the third drop, before it breaks. */
const CRACKS_THROUGH = 0.07;
/** Where the fire burns: on our left in the room, outside the picture wherever we stand, but close up the glass mirrors it; and its colour. */
const FIRE = [-7.4, -2.2, 7.5], FIRE_RED = [1.0, 0.42, 0.12];
/** What a good day looks like before any palette: high sky, horizon, land, sun. */
const SKY_BLUE = [0.05, 0.20, 0.72], HAZE_BLUE = [0.36, 0.62, 0.95], HAZE_WARM = [0.95, 0.72, 0.52], LEAF_GREEN = [0.16, 0.38, 0.05], SUN_GOLD = [1.35, 0.95, 0.42];
