// What the lights' looks are made of (language.ts, ceiling.ts): the moment they are looks of, and a few curves.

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
  drops: number;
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
/** All of the hit for a third of a beat, then down over three. */
export function bang(b: number): number { return b < 0 ? 0 : 1 - smooth((b - 0.35) / 3.4); }
/** 1 on the top of a wave that is `d` away, 0 from `wide` on. */
export function crest(d: number, wide: number): number { return 1 - smooth(Math.abs(d) / wide); }

/** The last of the light goes over this stretch before a drop (beats), and stays away until it: the lamps are dark, the heads turn to where the drop has them. */
export const DARK_FROM = 2.25, DARK = 1.5;
/**
 * How far up a build is, 0 to 1: by the drop's own beat where it is known (the way is as long as the chapter), else as far as the ear says; how many steps
 * it takes to a beat (they double on the bar lines before a known drop, as a snare roll does); and the one colour everything rises into.
 */
export function climb(n: Now): { q: number; rate: number; one: Rgb } {
  const q = clamp01(n.toDrop === null ? n.p : n.beatsIn / Math.max(1, n.beatsIn + n.toDrop - DARK));
  return { q, rate: n.toDrop === null ? (q < 0.4 ? 1 : q < 0.72 ? 2 : 4) : n.toDrop > 16 ? 1 : n.toDrop > 8 ? 2 : 4, one: blend(n.b, n.a, smooth(1.2 * q - 0.2)) };
}
/**
 * Which stretch of `n` beats a count is in, and how far into it. By ear a chapter can begin up to two beats before the bar line its count goes from: that is
 * the first stretch, which has not begun (`into` is below 0 then), and never the end of one before it.
 */
export function stretch(count: number, n: number): { nth: number; into: number } { const nth = Math.max(0, Math.floor(count / n)); return { nth, into: count - n * nth }; }
/** Where a peak is: its phrase of four bars, the beats into its eight bars, the hit those begin with, and the beat for which it holds its breath before the next. */
export function round(n: Now): { phrase: number; lift: number; breathes: boolean } {
  const { nth, into } = stretch(n.count, 32);
  return { phrase: stretch(n.count, 16).nth, lift: nth > 0 ? 0.85 * bang(into) : 0, breathes: into >= 31 && (n.ends === null || n.ends > 1.5) };
}
/** Beats until the next hit that the looks have for themselves: a drop's first where it is announced, its second one, and the one that every eight bars of a peak begin with. null: none is known. */
export function nextHit(n: Now): number | null { return n.chapter === 'drop' && n.count < 8 ? 8 - n.count : n.chapter === 'peak' ? 32 - stretch(n.count, 32).into : n.toDrop; }
