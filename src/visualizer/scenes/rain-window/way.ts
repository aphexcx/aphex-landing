// How far Rain Window's story is, where a chapter alone does not say it: the reveal in the second round with its two moments,
// the clouds that gather for the third drop, the way down out of the storm in the intro and the way up into it at that drop.
// Pure functions of the story. What they make of the weather and the light is in rain-window.ts (lookFor), of the camera in camera.ts.

import { falls, Story } from '../../story';
import { ease } from '../kit';
import { c01, lerp } from './contract';

/** The drop that breaks the window: from it on we are up in the storm. */
export const FINALE = 3;

/**
 * THE REVEAL, the second round: the weather clears, and one after the other what stands on the sill comes into the picture.
 * It has a way of its own (revealFor): 0 to 1 through the breakdown after the first drop, 1 to 2 through its build. On it are
 * two moments: the cups and the pot are in the picture; and the photograph is, and the ray of sun falls on it.
 */
export const TEA_AT = 0.19, PHOTO_AT = 0.744;

/**
 * Where on that way we are. Where no second drop is ahead (the decks know; by ear nobody does, and a long peak has to do) the
 * first peak goes most of it, so that nothing is left out. `from`: how far it was as this chapter began. A build after a short
 * breakdown by ear, or after none, and an outro straight after the drop go on from there, through both moments.
 */
export function revealFor(s: Readonly<Story>, from = s.chapter === 'outro' ? 1.4 : 1): number {
  if (s.chapter === 'intro' || s.drops < 1) return 0;
  if (s.drops > 1) return 2;
  switch (s.chapter) {
    case 'breakdown': return c01(s.p);
    case 'build': return lerp(from, 2, c01(s.p));
    case 'peak': return s.source === 'decks' ? (s.toDrop === null ? 1.4 * c01((s.p - 0.25) / 0.75) : 0) : 1.4 * c01((s.beatsIn - 56) / 72);
    case 'outro': return lerp(from, 1.4, c01(s.p / OUTRO_WAY));
    default: return 0;
  }
}
/** The share of an outro in which it goes what is left of that way. */
const OUTRO_WAY = 0.6;
/**
 * What takes a few beats on that way takes so much of it: four beats, by how fast this chapter goes along it, and in a short one
 * no more than a fifth. By ear nobody knows how long a breakdown is, but how fast it is told is known (StoryClock.reach). A build
 * and an outro that have the photograph still before them (`from`: revealFor) go faster.
 */
export function fewBeats(s: Readonly<Story>, from = 1): number {
  const len = s.beatsLeft === null ? 0 : s.beatsIn + s.beatsLeft, late = from < PHOTO_AT;
  const long = s.chapter === 'breakdown' ? len || 40 / (1 - PHOTO_AT) : s.chapter === 'peak' ? (len ? 0.75 * len : 72) / 1.4 : late && s.chapter === 'build' ? (len || 32) / (2 - from) : late && s.chapter === 'outro' ? (len || 32) * OUTRO_WAY / (1.4 - from) : 64;
  return Math.min(0.2, Math.max(0.02, 4 / Math.max(1, long)));
}

/**
 * The clouds gather again, 0 to 1, on the way to the third drop. The decks say whether one comes; by the microphone alone
 * nobody knows, and there the breakdown after the second drop is always the way to it.
 */
export function gathering(s: Readonly<Story>): number {
  if (!gathers(s)) return 0;
  const p = c01(s.p);
  return s.chapter === 'breakdown' ? 0.5 * ease(p) : 0.5 + 0.5 * ease(p / 0.7);
}
/** We are on that way, from the breakdown's first beat on. */
export function gathers(s: Readonly<Story>): boolean {
  return s.drops === FINALE - 1 && !(s.source === 'decks' && s.toDrop === null) && (s.chapter === 'breakdown' || s.chapter === 'build');
}

/** How much of a journey the first breakdown has time for: 0 a short one, 1 a long one. */
export function longOf(s: Readonly<Story>): number { return s.beatsLeft === null ? 1 : c01((s.beatsIn + s.beatsLeft - 24) / 40); }

/**
 * The build that falls into a breakdown belongs to the groove (or the peak) before it, of `long` beats: here a groove lasts until its
 * breakdown begins, and the way in, the word and the reveal wait for that. A build of its own would write the word before the finger comes.
 */
export function grooveOn(s: Readonly<Story>, long: number): Readonly<Story> {
  const fell = falls(s), groove = (s.chapter === 'groove' || s.chapter === 'peak') && s.toBreak !== s.beatsLeft;   // (one with such a build at its end)
  if (s.toBreak === null || !(fell || groove)) return s;
  const b = fell ? long + s.beatsIn : s.beatsIn;
  return Object.assign({}, s, { chapter: fell ? (s.drops > 0 ? 'peak' : 'groove') : s.chapter, beatsIn: b, beatsLeft: s.toBreak, p: c01(b / Math.max(1, b + s.toBreak)) });
}

/**
 * THE WAY IN: we come down out of the storm's clouds, backwards, so that they go away from us and up; the lake and the land open
 * under us; and we draw back over them, slower and slower, until we are behind the window. It is one way, 0 to 1, and it ends
 * WHERE THE VOCAL TEASE BEGINS: so many beats after the first breakdown's first beat (under 0: before it). On playlist number 9
 * that breakdown begins on beat 96 of the track: for a tease on beat n of the track this is n - 96. It is that track's own: on any
 * other, and by ear, whatever it is, we are in before the build, and nobody runs.
 */
export const TEASE = 0;
/** How far on it a long intro takes us (over the lake, under the clouds): the groove goes on from that. */
const OVER_THE_LAKE = 0.5;
/** In the intro nobody tells how long the groove will be: it is taken to be so many beats (as on number 9). And so many the second half of the way takes at the least. */
const GROOVE_IS = 64, WALK = 32;
/** How much of that half is the groove's: all of it, but for a tease that comes so early that it would have to run. */
function restFor(tease: number): number { return c01((GROOVE_IS + tease) / WALK); }
/** How far on it we were as this chapter began, where in the chapter that was, and how fast we went (a beat). */
export interface Come { at: number; p: number; by: number }
/** So a groove finds us that nobody has seen us come to. */
export function fromTheLake(tease = TEASE): Come { const at = lerp(1, OVER_THE_LAKE, restFor(tease)); return { at, p: 0, by: at * 0.5 / WALK }; }
/** How many beats of the first breakdown we are still on our way in, because the tease comes so late in it (0: none). What the finger has to write there takes 32. */
export function lateFor(s: Readonly<Story>, tease = TEASE): number {
  return s.chapter !== 'breakdown' || s.drops > 0 || s.beatsLeft === null ? 0 : Math.max(0, Math.min(tease, Math.max(8, s.beatsIn + s.beatsLeft - 32)));
}
/** That breakdown as the finger and the camera in the room are told of it: it begins when we are there, `late` beats after its first. */
export function onceIn(s: Readonly<Story>, late: number): Readonly<Story> {
  if (!(late > 0) || s.beatsLeft === null) return s;
  const b = Math.max(0, s.beatsIn - late);
  return Object.assign({}, s, { beatsIn: b, p: c01(b / Math.max(1, b + s.beatsLeft)) });
}
/**
 * How far on the way in we are. An intro of 32 beats leaves the slow half of it to the groove. One of 16 (the scene comes in late in
 * its track, or by ear) goes all of it, and so does one in which the tease begins, by then; and so does the beginning of a breakdown
 * that no groove came before: never cut off out there.
 */
export function wayIn(s: Readonly<Story>, tease = TEASE, from: Readonly<Come> = fromTheLake(tease)): number {
  if (s.drops > 0 || s.chapter === 'drop' || s.chapter === 'peak' || s.chapter === 'outro') return 1;
  const len = s.beatsLeft === null ? 0 : s.beatsIn + s.beatsLeft;
  if (s.chapter === 'intro') {
    const p = c01(len ? s.p * (len / Math.max(Math.min(16, len), len + Math.min(0, GROOVE_IS + tease))) : s.p);   // (a tease in the intro: we are there by then, but never in under 16 beats)
    // (all of it in one intro: slow in the clouds, slow again as we come to the glass; so too where the drop comes so soon after it that nothing slow can follow)
    const soon = s.toDrop === null || s.beatsLeft === null ? 1 : c01((s.toDrop - s.beatsLeft - 48) / 48), half = len ? c01((len - 16) / 16) * soon * restFor(tease) : 0;
    return lerp(1, OVER_THE_LAKE, half) * lerp(p - 0.55 * Math.sin(2 * Math.PI * p) / (2 * Math.PI), p * (1.5 - 0.5 * p), half);
  }
  if (from.at > 0.995) return 1;                           // (as good as there: the last hair of it is nobody's to wait for)
  const p = c01(s.p);
  let w = 0, beats = 64;                                   // how far through what is left of it, and how many beats that takes
  if (s.chapter === 'groove') {
    const end = len ? Math.max(from.p + 0.02, 1 + tease / len, Math.min(1, from.p + WALK * (1 - from.at) / (1 - OVER_THE_LAKE) / len)) : 1;
    w = c01((p - from.p) / (end - from.p)); if (len) beats = len * (end - from.p);
  } else { beats = Math.max(lateFor(s, tease), Math.min(24, Math.max(3, 0.2 * (len || 48))) * c01((1 - from.at) / (1 - OVER_THE_LAKE))); w = c01(s.beatsIn / Math.max(0.01, beats)); }
  // (it goes on as fast as it went. Where that is too fast for so long a groove it slows down soon, and then takes all of it: never long behind the window before the tease)
  const a = Math.min(4, from.by * beats / Math.max(1e-6, 1 - from.at));
  return from.at + (1 - from.at) * (a > 1 ? w + (a - 1) * w * Math.pow(1 - w, 3) : a * w + (1 - a) * w * w);
}
/** On that way: how far up in the clouds we are (1 in them, 0 out of them); how high over where we stand at the window (m); how far behind it (m; under 0: before it). */
export function sinkAt(u: number): number { return 1 - ease((u - 0.02) / 0.38); }
export function heightAt(u: number): number { return 90 * Math.pow(1 - c01(u), 2.9); }
const LAKE_M = -13, IN_M = 0.68, EASE_IN = 2.0;
export function behindAt(u: number): number {
  return u < OVER_THE_LAKE ? LAKE_M - EASE_IN * (IN_M - LAKE_M) / (1 - OVER_THE_LAKE) * (OVER_THE_LAKE - u) : IN_M - (IN_M - LAKE_M) * Math.pow(1 - c01((u - OVER_THE_LAKE) / (1 - OVER_THE_LAKE)), EASE_IN);
}

/**
 * THE SUNRISE. How high the sun is: 0 deep under the hills, 1 on the brink, right under the notch in their ridge, 2 where it stands by day.
 * It climbs through all of the breakdown after the first drop, and by its end it has almost breached the ridge. There it stays while
 * the build holds its breath; THE SECOND DROP lifts it over the hills, and it rises on through the peak. Where no second drop
 * comes it rises by itself, once the photograph has been found (`r`: revealFor).
 * ONCE IT HAS RISEN IT NEVER GOES DOWN AGAIN, whatever chapter comes next (`risen`: how high it was): only where the decks take the story back.
 */
export function riseFor(s: Readonly<Story>, r: number, risen = 0): number {
  if (s.chapter === 'intro' || s.drops < 1) return 0;
  if (s.drops > 2) return 2;
  if (s.drops === 1) return Math.max(risen, r < 1 ? r : s.chapter === 'peak' || s.chapter === 'outro' ? 1 + 0.8 * ease((r - 1) / 0.4) : 1);
  const up = 1 + 0.26 * (1 - Math.exp(-s.beatsIn / 0.55)) + 0.12 * c01(s.beatsIn / 16);
  return Math.max(risen, s.chapter === 'drop' ? up : s.chapter === 'peak' ? 1.38 + 0.62 * ease(lastWay(s) / 0.9) : 2);
}
/** How far through its way the last peak is (it ends in the beautiful day): by its map, or by its beats. */
export function lastWay(s: Readonly<Story>): number { return s.source === 'decks' ? c01(s.p) : 0.7 * c01(s.beatsIn / 128); }
/** The notch in the far ridge over which it comes (the plane one unit ahead), and how high the sun then is. */
export const NOTCH = 0.078;
export function sunHigh(rise: number): number { return rise < 1 ? lerp(-0.13, 0.027, c01(rise)) : lerp(0.027, 0.255, c01(rise - 1)); }
/** A cloud in our way: the beats until we are in it and until we are out of it again (under 0: since), and whether it is a bank or one heap. */
export interface Ahead { in: number; out: number; bank: boolean }
/**
 * THE CLOUDS WE FLY THROUGH, up there: in every 32 beats of the storm's peak one heap stands across our way, for a beat and a half,
 * and we burst out of it on the eighth; and in every 32 of the peak and of its eye a BANK, five beats deep. It takes the word first,
 * which is further on than we are, then us, and the word is out again on the next phrase's first beat. None begins that the chapter
 * would cut short (by ear nobody knows: there it goes as it came). This one is the next that is not behind us yet.
 */
export function cloudFor(s: Readonly<Story>): Ahead | null {
  const eye = s.chapter === 'breakdown', drop = s.chapter === 'drop' && s.drops === FINALE;
  if (s.drops < FINALE || !(eye || drop || s.chapter === 'peak')) return null;
  // (the drop is 16 beats long, and the peak's first heap is seen from there)
  const now = drop ? Math.min(0, s.beatsIn - 16) : s.beatsIn, left = drop || s.beatsLeft === null ? Infinity : s.beatsLeft;
  for (let from = Math.floor(now / 32) * 32; from < now + 64; from += 32) for (const c of eye ? [BANK] : [HEAP, BANK]) {
    const at = from - now;
    if (from >= 0 && at + c.out > -0.5 && at + c.clear <= left + 0.5) return { in: at + c.in, out: at + c.out, bank: c === BANK };
  }
  return null;
}
const HEAP = { in: 6.4, out: 7.9, clear: 8 }, BANK = { in: 23.4, out: 28.6, clear: 32 };
/** In the first groove the word stands far out over the hills, and once in 64 beats a low cloud drifts over it: where its middle is (the plane one unit ahead), and whether it is there. */
export function scudFor(s: Readonly<Story>): [number, number] {
  const b = s.beatsIn % 64, u = (b - 14) / 38;
  return [lerp(-1.25, 1.25, c01(u)), s.chapter === 'groove' && s.drops < 1 && u > 0 && u < 1 && (s.beatsLeft === null || s.beatsLeft + b > 52) ? 1 : 0];
}
/** The way up into them, `b` beats after the third drop: slow as it starts, faster and faster. */
export function climbAt(b: number): number { return Math.pow(c01((b - 3) / 8.8), 1.5); }

/**
 * THE FLIGHT. All of it goes by these few: the camera, the clouds, the rain, the leaves, and how much of it is a blur.
 * How high we are (m over where we stand at the window), by how far we are up in the clouds: the way up and the way down.
 */
export function highAt(aloft: number): number { return 90 * Math.pow(c01(aloft), 1.6); }
/** How far we have come `b` beats after the third drop (m): one way, from where we stand before the glass, through it after some four beats, over the shore, and on. */
export function flownAt(b: number): number { const x = Math.max(0, b); return 0.012 * x * x + 0.00030 * Math.pow(x, 5.4); }
/** How fast that is (m a beat): its slope. */
export function goesAt(b: number): number { const x = Math.max(0, b); return 0.024 * x + 0.00162 * Math.pow(x, 4.4); }
/** How high we are in the storm's own world (units, 0 where we fly in the end), by how far we are up in the clouds. */
export function riseAt(aloft: number): number { const a = c01(aloft); return -9 * (1 - a) - 3 * Math.exp(-8 * a) * (1 - a); }
/** THE DECK, the cloud between the land and the storm: how high its underside hangs in that world, and its top. */
export const DECK = [-7.3, -3.7];
/** How fast we fly in the storm (m/s): as we come out of the cloud into it, at the end of its last peak, and in its quiet eye. */
export const INTO = 280, FASTEST = 720, QUIET = 90;
/** How fast we fly now (m/s), `per` beats to the second. In the third drop it is the flight's own speed, which comes up to the storm's; then faster and faster to the end of the peak; the outro slows down. */
export function speedFor(s: Readonly<Story>, per: number): number {
  const p = c01(s.p);
  if (s.drops < FINALE) return 0;
  switch (s.chapter) {
    case 'drop': return s.drops > FINALE ? INTO : INTO * (1 - Math.exp(-1.13 * goesAt(s.beatsIn) * per / INTO));   // (1.13: we climb as well)
    case 'peak': return INTO * Math.pow(FASTEST / INTO, p);
    case 'breakdown': return QUIET;
    case 'build': return QUIET * Math.pow(INTO / QUIET, p);
    case 'outro': return FASTEST * Math.pow(0.07, ease(p));
    default: return INTO;
  }
}
/** Up there one unit is a hundred metres. Which way we fly after so many of them (radians, over 0 to the right), and how much we turn on each: long bends, now this way and now that. */
export const UNIT = 100;
export function headingAt(way: number): number { return 0.50 * Math.sin(way * 0.045) + 0.10 * Math.sin(way * 0.13 + 0.6); }
export function bendAt(way: number): number { return 0.0225 * Math.cos(way * 0.045) + 0.013 * Math.cos(way * 0.13 + 0.6); }
