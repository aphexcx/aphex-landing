// What the lights' looks are made of (language.ts, ceiling.ts): the moment they are looks of, and a few curves.

import { Accent } from '../accent';
import { Chapter } from '../story';
import { Rgb } from './plot';

/** A moment of the show, as far on as the lights are told ahead (engine.ts). */
export interface Now {
  chapter: Chapter;
  p: number;
  beatsIn: number;
  /** The same on the music's own clock: beats since the bar line nearest to where the chapter began (by ear one can begin in the middle of a beat). What comes again and again goes by this. */
  count: number;
  /** Beats until the chapter ends, and until the drop; null: nobody knows. */
  ends: number | null;
  toDrop: number | null;
  /** A build that leads to no drop: it falls into a breakdown. */
  falls: boolean;
  drops: number;
  /** The line the music has come over (a line every 32 beats, on which it changes), while its strike lasts; and beats until the next one: null, nobody knows. */
  hit: Accent | null;
  toLine: number | null;
  /** The music's beats, whole on the beat; and how far into its bar it is, 0 to 4. */
  beat: number;
  bar: number;
  /** How much the music is there, 0 to 1. */
  energy: number;
  /** The scene's own colours, each as full as it goes: the brightest one, the one it is known by, the deep one. */
  a: Rgb; b: Rgb; c: Rgb;
}

/** What one cell does: a colour at a level (0 to 1, as the eye sees it; up to 1.4 with the white LEDs on top). */
export type Put = (i: number, colour: Rgb, level: number) => void;

export function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
export function smooth(x: number): number { x = clamp01(x); return x * x * (3 - 2 * x); }
export function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
export function mod(x: number, n: number): number { return ((x % n) + n) % n; }
/** A slow swell, 0 to 1 and back in one turn of x. */
export function wave(x: number): number { return 0.5 - 0.5 * Math.cos(2 * Math.PI * x); }
/** What is left of a hit, `x` beats after it. */
export function left(x: number, k: number): number { return x < 0 ? 0 : Math.exp(-k * x); }
export function blend(a: Rgb, b: Rgb, k: number): Rgb { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
/** A colour with most of its white taken out, and its hue kept: for the ceiling and the sticks, which have no white of their own and whose small bright dots look paler than a lit wall. */
export function deep(c: Rgb): Rgb { const w = 0.7 * Math.min(c[0], c[1], c[2]), top = Math.max(c[0], c[1], c[2]) - w; return top > 1e-3 ? [(c[0] - w) / top, (c[1] - w) / top, (c[2] - w) / top] : c; }
/** All of the hit for a third of a beat, then down over three. */
export function bang(b: number): number { return b < 0 ? 0 : 1 - smooth((b - 0.35) / 3.4); }
/** 1 on the top of a wave that is `d` away, 0 from `wide` on. */
export function crest(d: number, wide: number): number { return 1 - smooth(Math.abs(d) / wide); }

/** The last of the light goes over this stretch before a drop (beats), and stays away until it: the lamps are dark, the heads turn to where the drop has them. */
export const DARK_FROM = 2.25, DARK = 1.5;
/** A build that falls into a breakdown comes out of a groove, or of a peak: it begins so far up, where the lamps are about as bright as they were. */
const FROM_GROOVE = 0.6, FROM_PEAK = 0.75;
/**
 * How far up a build is, 0 to 1: by the beat of its top where that is known (the drop, or where it falls into a breakdown: the way is as long as the chapter),
 * else as far as the ear says; the beats to that top; how many steps it takes to a beat (they double on the bar lines before a known top, as a snare roll
 * does); and the one colour everything rises into.
 */
export function climb(n: Now): { q: number; top: number | null; rate: number; one: Rgb } {
  const top = n.falls ? n.ends : n.toDrop, way = clamp01(top === null ? n.p : n.beatsIn / Math.max(1, n.beatsIn + top - DARK)), q = n.falls ? lerp(n.drops > 0 ? FROM_PEAK : FROM_GROOVE, 1, way) : way;
  return { q, top, rate: top === null ? (q < 0.4 ? 1 : q < 0.72 ? 2 : 4) : top > 16 ? 1 : top > 8 ? 2 : 4, one: blend(n.b, n.a, smooth(1.2 * q - 0.2)) };
}
/**
 * Which stretch of `n` beats a count is in, and how far into it. By ear a chapter can begin up to two beats before the bar line its count goes from: that is
 * the first stretch, which has not begun (`into` is below 0 then), and never the end of one before it.
 */
export function stretch(count: number, n: number): { nth: number; into: number } { const nth = Math.max(0, Math.floor(count / n)); return { nth, into: count - n * nth }; }
/** Where a peak is: its phrase of four bars, and the beat for which it holds its breath before the hit on the next line. */
export function round(n: Now): { phrase: number; breathes: boolean } {
  return { phrase: stretch(n.count, 16).nth, breathes: n.toLine !== null && n.toLine <= 1 && (n.ends === null || n.ends > 1.5) };
}
