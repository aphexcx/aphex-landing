// The lines of a track: the beats, one every 32, on which its music changes (a crash, a new part, an instrument more or less).
// What the page does on them is accent.ts's.
//
// They are counted as a DJ counts them: from the moment the last drop hits, or from where a groove begins, and from there on exactly
// every 32 beats. A peak, a breakdown, a build and an outro begin no count of their own. So a breakdown with eight beats more than one
// thinks leaves nothing wrong behind: the next drop begins the count anew. That, and a groove's beginning, are the only places where two
// lines are not 32 beats apart. What comes before the first groove or drop is counted back from it.

import { Chapter } from '../story';
import { TrackAnalysis, TrackMap } from './map';

/** Beats from one line to the next. */
export const LINE_BEATS = 32;

/** A line: the chapter it stands in (null: nobody knows, that is the story's to say), whether that begins on it, and whether it comes out of a build. */
export interface Stand { chapter: Chapter | null; first: boolean; built?: boolean }
/** Where the music is between two of its lines: beats since the last one and until the next, and which it was (they count up). */
export interface Between { nth: number; since: number; left: number; on: Stand; next: Stand }

/** The track's lines, as beats of its grid, in their order. */
export function linesOf(a: TrackAnalysis, map: TrackMap): number[] {
  const bar = Math.max(0, a.beats.findIndex(function (b) { return b.bar === 1; })), lines: number[] = []; // (the map's first chapter begins with the pickup)
  const starts = map.chapters.filter(function (c) { return c.chapter === 'drop' || c.chapter === 'groove'; }).map(function (c) { return Math.max(bar, c.fromBeat); });
  if (!starts.length) starts.push(bar);
  for (let b = starts[0] % LINE_BEATS; b < starts[0]; b += LINE_BEATS) lines.push(b);
  starts.forEach(function (from, i) { for (let b = from, to = i + 1 < starts.length ? starts[i + 1] : a.beats.length; b < to; b += LINE_BEATS) lines.push(b); });
  return lines;
}

/** Where beat `at` is between the track's lines. Before the first one, and after the last, they go on every 32 beats. */
export function between(lines: number[], map: TrackMap, at: number): Between | null {
  if (!lines.length) return null;
  const n = lines.length;
  let i = -1;
  while (i + 1 < n && lines[i + 1] <= at) i++;
  if (i < 0) i = Math.floor((at - lines[0]) / LINE_BEATS); else if (i === n - 1) i += Math.floor((at - lines[i]) / LINE_BEATS);
  const beat = function (k: number): number { return k < 0 ? lines[0] + k * LINE_BEATS : k < n ? lines[k] : lines[n - 1] + (k - n + 1) * LINE_BEATS; };
  // (the map's edge and the line on it are the same bar line, but for a pickup before the track's first one)
  const stand = function (k: number): Stand {
    const b = beat(k), c = map.chapters, i = Math.max(0, c.filter(function (x) { return x.fromBeat <= b; }).length - 1), first = b - c[i].fromBeat < 4;
    return first && i > 0 && c[i - 1].chapter === 'build' ? { chapter: c[i].chapter, first, built: true } : { chapter: c[i].chapter, first };
  };
  return { nth: i, since: at - beat(i), left: beat(i + 1) - at, on: stand(i), next: stand(i + 1) };
}
