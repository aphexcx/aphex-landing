// How far Rain Window's story is, where a chapter alone does not say it: the reveal in the second round with its two moments,
// the clouds that gather for the third drop, the way down out of the storm in the intro and the way up into it at that drop.
// Pure functions of the story. What they make of the weather and the light is in rain-window.ts (lookFor), of the camera in camera.ts.

import { Story } from '../../story';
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
  if (s.drops !== FINALE - 1 || (s.source === 'decks' && s.toDrop === null)) return 0;
  const p = c01(s.p);
  return s.chapter === 'breakdown' ? 0.5 * ease(p) : s.chapter === 'build' ? 0.5 + 0.5 * ease(p / 0.7) : 0;
}

/** How much of a journey the first breakdown has time for: 0 a short one, 1 a long one. */
export function longOf(s: Readonly<Story>): number { return s.beatsLeft === null ? 1 : c01((s.beatsIn + s.beatsLeft - 24) / 40); }

/** The intro's way down out of the clouds, by its share: 1 in them, 0 on the ground. */
export function downAt(p: number): number { return 1 - ease((p - 0.12) / 0.42); }
/** The way up into them, `b` beats after the third drop: slow as it starts, faster and faster. */
export function climbAt(b: number): number { return Math.pow(c01((b - 2) / 11), 1.5); }
