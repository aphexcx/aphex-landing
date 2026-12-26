// The made-up track in other lengths, and a scene that plays it through the deck code (the bridge's messages, Decks, the
// Director), frame by frame: for what a scene does in a chapter longer than the made-up track has one. Made of its own parts
// (story/made-up.ts): the same phrases and the same wave, repeated.
import { AudioFrame } from '../src/visualizer/audio';
import { Director } from '../src/visualizer/director';
import { Frame, Scene } from '../src/visualizer/scene';
import { Decks } from '../src/visualizer/story/decks';
import { buildMap, TrackAnalysis } from '../src/visualizer/story/map';
import { heard, TRACK } from './booth';

/** The made-up track's parts, by what each becomes. */
const PART = { intro: 0, groove: 1, breakdown: 2, build: 3, drop: 4, outro: 8 };
export type Part = [keyof typeof PART, number];

/** A track of these parts, each of so many beats (a drop and the groove after it are one part). */
export function track(name: string, parts: Part[]): TrackAnalysis {
  const items = TRACK.phrases!.items, beat = 60 / TRACK.bpm, first = TRACK.beats[0].ms / 1000, w = TRACK.wave!;
  const all = parts.reduce(function (n, p) { return n + p[1]; }, 0), n = Math.ceil((first + all * beat + 0.5) * w.perSecond);
  const wave = { low: new Uint8Array(n), mid: new Uint8Array(n), high: new Uint8Array(n), perSecond: w.perSecond }, said: typeof items = [];
  let from = 0;
  for (const [what, long] of parts) {
    const k = PART[what], at = items[k].beat, has = (k + 1 < items.length ? items[k + 1].beat : TRACK.phrases!.endBeat) - at;
    said.push({ beat: from, kind: items[k].kind, fill: false });
    for (let i = Math.ceil((first + from * beat) * w.perSecond); i < (first + (from + long) * beat) * w.perSecond && i < n; i++) {
      const b = (i / w.perSecond - first) / beat - from, j = Math.round((first + (at + b % has) * beat) * w.perSecond);
      wave.low[i] = w.low[j]; wave.mid[i] = w.mid[j]; wave.high[i] = w.high[j];
    }
    from += long;
  }
  const beats = Array.from({ length: all }, function (_, i) { return { ms: Math.round((first + i * beat) * 1000), bar: (i % 4 + 1) as 1 | 2 | 3 | 4 }; });
  return Object.assign({}, TRACK, { id: name + '|nobody|' + all, title: name, durationSec: first + all * beat, beats, wave, phrases: { mood: TRACK.phrases!.mood, endBeat: all, items: said }, vocal: null });
}

/** Where its chapters are, in whole beats. */
export function chapters(a: TrackAnalysis): Array<{ ch: string; from: number; to: number }> {
  return buildMap(a).chapters.map(function (c) { return { ch: c.chapter, from: Math.round(c.fromBeat), to: Math.round(c.toBeat) }; });
}

export interface Played { story: Frame['story']; audio: AudioFrame; beat: number }
/**
 * Plays the scene on the track from beat `from` to `to`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`. `each`
 * sees every frame after the scene has drawn it. (It plays from two phrases earlier: the decks take a few seconds to lead.)
 */
export function play(s: Scene, key: string, a: TrackAnalysis, from: number, to: number, cue: [number, number] | null, each: (at: Played) => void): void {
  let t = 0, said = -1, cued = !cue, ms = a.beats[Math.max(0, from - 32)].ms;
  const decks = new Decks(function () { return t; }), last = a.beats.length - 1, dt = 1 / 60;
  decks.setLocal({ [a.id]: key }, []);
  const page = new Director([{ name: s.name, kind: 'both', scene: s.scene, camera: s.camera, bloom: 1, story: s.story, enter() { /* */ }, update() { /* */ }, resize() { /* */ } } as never], 0, 5);
  decks.receive({ t: 'track', deck: 1, ref: 'on deck 1', analysis: a } as never);
  s.enter();
  s.resize(1920, 1080);
  const beatAt = function (m: number): number { return Math.max(0, Math.min(last, (m - a.beats[0].ms) / (60000 / a.bpm))); };
  for (let k = 0; !cued || beatAt(ms) < to - 0.02; k++) {
    if (k > 60 * 400) throw new Error('it never got there');
    t += dt; ms += dt * 1000;
    if (!cued && beatAt(ms) >= cue![0]) { ms = a.beats[cue![1]].ms; cued = true; }
    if (t - said > 0.03) { said = t; decks.receive({ t: 'pos', deck: 1, ref: 'on deck 1', ms, bpm: a.bpm, playing: true, onAir: true, master: true, at: t + 4321 } as never); }
    const h = heard(t, dt, t * 2), lead = decks.step(h, page as never);
    page.update(h, lead);
    if (!lead || t < 0.4) continue;
    const f = page.cur.frame as Frame & { audio: AudioFrame };
    s.update(f);
    if (cue || beatAt(ms) >= from) each({ story: f.story, audio: f.audio, beat: beatAt(ms) });
  }
}
