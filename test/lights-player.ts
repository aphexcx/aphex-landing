// What the tests of the room's lights share: a made-up track, what the engine is told of it, and what its lamps then show, read back from the bytes by
// the rig room's own reader.
import * as THREE from 'three';
import { Zone } from '../src/rig/ceiling';
import { lightOf, lightsOf, Values } from '../src/rig/dmx';
import { Fixture } from '../src/rig/rig';
import { PALETTES } from '../src/visualizer/scene';
import { Chapter, falls, Story, STORY_AT_REST } from '../src/visualizer/story';
import { between, Between, LINE_BEATS, linesOf } from '../src/visualizer/story/lines';
import { TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { Accents } from '../src/visualizer/lights/accents';
import { Engine, Moment, RATE } from '../src/visualizer/lights/engine';
import { changed } from '../src/visualizer/lights/guard';

export type Any = { [key: string]: any };

/** A made-up LED ceiling that somebody has mapped: eight rows of eight zones over the round room, `TOP` metres up. */
export const TOP = 4;
export function mapped(): Zone[] {
  const out: Zone[] = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) out.push({ id: 'c' + (8 * i + j + 1), address: 317 + 3 * (8 * i + j), x: -4.2 + 1.2 * j, y: TOP, z: -4.2 + 1.2 * i });
  return out;
}

// ---- A track, and what the engine is told of it ----

export type Part = [Chapter, number];
export const TRACK: Part[] = [['intro', 16], ['groove', 36], ['breakdown', 32], ['build', 16], ['drop', 16], ['peak', 40], ['breakdown', 16], ['build', 8], ['drop', 16], ['peak', 32], ['outro', 24]];
export const BEATS = TRACK.reduce(function (n, p) { return n + p[1]; }, 0);
/** The story at beat `b`, as the decks tell it (or, with `ear`, as the microphone does: nobody knows what comes). */
export function told(track: Part[], b: number, ear = false): Story {
  let from = 0, i = 0, drops = 0;
  for (; i < track.length - 1 && b >= from + track[i][1]; i++) { if (track[i][0] === 'drop') drops++; from += track[i][1]; }
  if (track[i][0] === 'drop') drops++;
  let next: number | null = null, at = from + track[i][1];
  for (let j = i + 1; j < track.length && next === null; j++) { if (track[j][0] === 'drop') next = at - b; at += track[j][1]; }
  return Object.assign({}, STORY_AT_REST, { chapter: track[i][0], p: Math.min(1, (b - from) / track[i][1]), beatsIn: b - from, beatsLeft: ear ? null : from + track[i][1] - b, toDrop: ear ? null : next, toBreak: !ear && track[i][0] === 'build' && track[i + 1][0] === 'breakdown' ? from + track[i][1] - b : null, drops, source: ear ? 'microphone' : 'decks' });
}
export function colours(i: number): Moment['colors'] { const p = PALETTES[i % PALETTES.length]; return { a: new THREE.Color(p.a), b: new THREE.Color(p.b), c: new THREE.Color(p.c) }; }
const LAID = new Map<Part[], { lines: number[]; map: TrackMap }>();
/** Where beat `b` of such a track is between its lines, as the page works them out (story/lines.ts). */
function lined(track: Part[], b: number): Between | null {
  let at = 0, laid = LAID.get(track);
  if (!laid) {
    const chapters = track.map(function (p) { const fromBeat = at; at += p[1]; return { chapter: p[0], fromBeat, toBeat: at, confidence: 1 }; }), map: TrackMap = { id: 'x|y|1', source: 'computed', chapters };
    LAID.set(track, laid = { map, lines: linesOf({ beats: Array.from({ length: at }, function (_, i) { return { ms: 500 * i, bar: i % 4 + 1 }; }) } as TrackAnalysis, map) });
  }
  return between(laid.lines, laid.map, b);
}
/** And of a story that is no track's: by ear every 32 beats of the music's clock, else of the chapter itself (a peak's from its drop). */
function counted(s: Story, beat: number): Between {
  const ear = s.source === 'microphone', into = ear ? beat : s.beatsIn + (s.chapter === 'peak' ? 16 : 0), since = into % LINE_BEATS, on = { chapter: ear ? null : s.chapter, first: !ear && s.chapter !== 'peak' && into < LINE_BEATS };
  return { nth: Math.floor(into / LINE_BEATS), since, left: LINE_BEATS - since, on, next: { chapter: ear ? null : s.chapter === 'drop' ? 'peak' : s.chapter, first: false } };
}
/** `track`: the one it is a moment of. */
export function moment(story: Story, beat: number, bpm: number, palette = 2, track: Part[] | null = null): Moment {
  return { story, beatPos: beat, bar: beat % 4, bpm, energy: story.chapter === 'breakdown' || (story.chapter === 'build' && !falls(story)) ? 0.2 : 1, colors: colours(palette), between: track && story.source !== 'microphone' ? lined(track, beat) : counted(story, beat) };
}

export interface Sent { t: number; beat: number; story: Story; bytes: Uint8Array; light: Float32Array }
/** What the lamps show of a frame, by the rig room's reader. */
export function shows(e: Engine, bytes: Uint8Array): Float32Array {
  const rig = e.plot.rig, v: Values = {}, out = new Float32Array(3 * e.plot.cells.length);
  bytes.forEach(function (b, i) { if (b) v[i + 1] = b; });
  const lights = lightsOf(rig, v);
  e.plot.cells.forEach(function (c, i) {
    const s = c.kind === 'zone' ? lightOf({ address: e.plot.zones[i - e.plot.stage] } as Fixture, { channels: ['red', 'green', 'blue'] }, v).sections[0] : lights.get(rig.fixtures[c.fixture].id)!.sections[c.section];
    out.set([s.r, s.g, s.b], 3 * i);
  });
  return out;
}
/** The track through the engine at RATE; `each`: before every frame. */
export function play(e: Engine, o: { bpm?: number; ear?: boolean; palette?: number; track?: Part[]; from?: number; to?: number; each?: (beat: number, said: Accents) => void } = {}): Sent[] {
  const bpm = o.bpm || 140, track = o.track || TRACK, out: Sent[] = [], said = new Accents();
  for (let i = 0; ; i++) {
    const t = i / RATE, beat = (o.from || 0) + t * bpm / 60;
    if (beat >= (o.to || BEATS)) return out;
    const story = told(track, beat, o.ear);
    said.begin();
    if (o.each) { o.each(beat, said); said.take(1); }
    const bytes = Uint8Array.from(e.step(t, i ? 1 / RATE : 0, moment(story, beat, bpm, (o.palette || 0) + story.drops, track), said.heard));
    out.push({ t, beat, story, bytes, light: shows(e, bytes) });
  }
}
/** How much of all their light the stage's lamps give; with `ceiling` the zones over the crowd. */
export function given(e: Engine, light: ArrayLike<number>, ceiling = false): number { return changed(new Float32Array(light.length), light, [e.plot.shares[ceiling ? 1 : 0]]); }
/** What a person has over them: for every zone the quarter of the ceiling around it, as a share of its light. */
export function partsOf(e: Engine): number[][] {
  const p = e.plot, at = p.cells.slice(p.stage).map(function (c) { return c.at; });
  return at.map(function (a) {
    const near = at.map(function (b, k) { return { k, d: Math.hypot(a[0] - b[0], a[2] - b[2]) }; }).sort(function (x, y) { return x.d - y.d; }).slice(0, Math.ceil(at.length / 4)).map(function (x) { return p.stage + x.k; });
    return p.cells.map(function (_, i) { return near.indexOf(i) < 0 ? 0 : 1 / near.length; });
  });
}
/** What the flash limit goes by. */
export function shareOf(e: Engine): number[][] { return e.plot.shares; }

/** The bridge as the page knows it: it sends the lamps the newest frame, and two seconds after the last one fades over two seconds to the rest look. It outlives the page. */
export class Bridge {
  frame = new Uint8Array(512); rest = new Uint8Array(512); at = -Infinity; base = 0;
  heard(m: unknown, t: number): void { if (typeof m === 'string') this.rest = Uint8Array.from(atob(JSON.parse(m).dmx), function (c) { return c.charCodeAt(0); }); else { this.frame = m as Uint8Array; this.at = this.base + t; } }
  now(t: number): Uint8Array { const k = Math.min(1, Math.max(0, (this.base + t - this.at - 2) / 2)); return Uint8Array.from(this.frame, (v, i) => Math.round(v + (this.rest[i] - v) * k)); }
}
