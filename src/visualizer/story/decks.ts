// The decks in the page: what the deck bridge says over its socket, turned into the one deck that leads (its track's
// map and the exact position), the moment the lead passes, and the music's clock read off the leading track's own
// beat grid.
//
// The page asks once a frame (Decks.step). While a deck leads, the frame's beat clock, its breakdown and its drops
// are the track's: exact, whatever the room sounds like. With no deck (none found, the cable pulled, a track with no
// beat grid) the frame stays as the microphone made it, and the page goes on by the microphone.
//
// Who leads: the track whose story is on the screen, and the lead passes when that story is told (passes()):
//   a mixer reports   to the deck that came on the air after it, once the leading one is off the air or stopped, at the new
//                     track's next four-bar line. While both are on the air he is mixing: the old scene stays, whatever chapter
//                     its track is in (and the new one teases itself, tease()). Sooner only on a drop: when the new track's drop
//                     begins with both on the air, the lead passes on its first beat, with a hard cut
//   its LOW knobs     when they are known (knobs.ts): the bass swap says which track is the first one now. The deck whose LOW is
//                     up takes the lead from one whose LOW was cut while it led, at its own next bar line, in any chapter and with
//                     both on the air; in the last four bars before its drop, on the drop. The old one's LOW up again within four
//                     bars: the lead goes back. All the rest is as above and below
//   no mixer          nobody knows what is heard: to a deck that plays when the leading one stops, or that has played 128 beats
//                     while the leading track is in its outro
//   nobody            the leading deck is off the air, stopped, or has loaded another track, and no other is on: the
//                     microphone. Nothing off the air drives the screen
// At most one hand-over per four bars, whatever the faders do. One called off inside its first four bars (the new track
// pulled out again) is taken back at once: the old scene turns round in its exit.
//
// What the decks say is not always so. A player tells its position 33 times a second and whether it plays 5 times, and
// the bridge runs it on in between: past the end of a loop, or on from the cue point of a deck that was just stopped.
// So the story follows a deck into another chapter only once it has played on from there (SURE_MS). And silence is
// never news: a network that drops out for a while changes no lead and no scene.
//
// But a drop strikes on its beat. What makes a deck's word doubtful is known before the beat: it has just jumped or been started, or it
// is in a loop that ends on this very line. A deck that has played steadily up to the drop (playsInto()) is in it with its first beat. (What
// nobody can know: that he stops the deck on that beat, or closes a loop on it by hand. Then the drop has struck, plays its first bar as
// below, and the story is with the deck again.)
//
// Two tracks that drop on one beat are one drop: that of the deck that takes the lead on it. The leading one's waits for it (outdone()).
//
// He rolls: a loop of a beat held over a drop, CUE tapped just before it, two cues in turn. The deck comes to the drop at every
// turn, and a flash at every turn is a strobe. So the leading deck's story does not go back out of a chapter's first bar
// (HOLD_BEATS): it plays on there, and then is with the deck again. And no drop strikes within REST_SEC of the last one, from
// wherever the deck comes; one that may strike does, also out of another chapter's first bar. A drop strikes as the deck comes
// to it or not at all: a flash that waited for its time would be off the beat.

import { Bridge, buildOf, Link, mayReach } from '../../bridge';
import { AudioFrame } from '../audio';
import { nameKey } from '../director';
import { OwnTrack } from '../scene';
import { Chapter, falls, Story } from '../story';
import { Between, between, LINE_BEATS, linesOf } from './lines';
import { buildMap, Correction, fallsAt, readAnalysis, readCorrection, sameTrack, storyAt, TrackAnalysis, TrackMap } from './map';

/** The track the story follows, and where in it the music is. */
export interface Lead {
  map: TrackMap;
  analysis: TrackAnalysis;
  positionMs: number;
}

/** A track that is heard and does not lead, or did a moment ago: its scene can tease itself over the one on the screen (hints.ts). */
export interface Tease {
  /** Another one for every time. */
  key: string;
  /** Its scene, by name. */
  scene: string;
  /** Its deck plays, and a mixer calls it on the air. */
  heard: boolean;
  /** The track itself: what its hint moves to. */
  own: OwnTrack;
}

/** A deck as its own player's display has it, for the stats overlay (deck-panel.ts). */
export interface DeckShown {
  n: number;
  /** It says something now; it holds a track (whose data may still be on its way); its track is the one the show follows. */
  heard: boolean;
  loaded: boolean;
  leads: boolean;
  playing: boolean;
  /** null: no mixer says. */
  onAir: boolean | null;
  master: boolean;
  synced: boolean;
  /** The loop it plays; and its cue point, once it has stood there (ms; NaN: it has not). */
  loop: Loop | null;
  cue: number;
  /** Its tempo now, the pitch in it; 0: not known. And the pitch, in percent; null: not told. */
  bpm: number;
  pitch: number | null;
  /** Where it is in its track. */
  ms: number;
  /** Its track's name, '' when that is not known; and what is wrong where there is nothing more of it ('' when there is). */
  title: string;
  artist: string;
  lack: string;
  /** The track and its map: only what the decks themselves could read and can follow, else null, both. */
  data: TrackAnalysis | null;
  map: TrackMap | null;
}

/** What the decks need of the director. */
export interface Show {
  readonly cur: { scene: { name: string } };
  readonly scenes: readonly { name: string; bound?: boolean }[];
  /** The scene on the screen was picked with a key since the last hand-over. */
  readonly keyed: boolean;
  /** The lead passed: on to the named scene, or with null to the one shown longest ago. `drop`: on the new track's drop, in one beat. */
  handOver(sceneName: string | null, a: AudioFrame, drop?: boolean): void;
}

/** What decides whether the lead passes to a deck that came on after the leading one. */
export interface Blend {
  /** A mixer says what is on the air. */
  mixer: boolean;
  /** Four bars have gone by since the last hand-over. */
  free: boolean;
  /** The bass swap is made: the new one's LOW is up, the leading one's cut. */
  swap: boolean;
  /** The leading track: its chapter (null: nobody knows it); `gone`: its deck is off the air or stopped. */
  out: { chapter: Chapter | null; gone: boolean };
  /** The new one: its chapter, the beats since that began and until its next drop (null: none), the beats it has played, and whether it stands at a four-bar line, and at a bar line. */
  in: { chapter: Chapter | null; beatsIn: number; toDrop: number | null; played: number; line: boolean; bar: boolean };
}

/**
 * The rule of the hand-over between two decks: 'line' (on the new track's four-bar line; after the bass swap on its next bar
 * line), 'drop' (on its drop's first beat, whatever chapter the leading track is in: he mixes on the drop), or null: the leading
 * track keeps its story. So a build or a drop of the leading track is never cut, but by another drop, by its own deck, or by the
 * bass swap. That one waits for a bar line and no longer (it counts for half a beat after it, as any line does): a change of
 * shows is whole bars long, and four bars would be late, for the swap itself is made on the line. But in the last four bars before
 * the new track's drop it waits for that: a change of shows is 8 to 32 beats long, and begun there it would leave the old show on
 * the screen in the drop. Its table: test/story-lead.test.ts.
 */
export function passes(b: Blend): 'line' | 'drop' | null {
  if (!b.free) return null;
  if (b.in.chapter === 'drop' && b.in.beatsIn < 1 && (b.mixer || b.out.gone || b.swap)) return 'drop';
  if (b.swap && b.in.bar && !(b.in.toDrop !== null && b.in.toDrop <= DROP_NEAR)) return 'line';
  const told = b.out.chapter === null || b.out.chapter === 'outro';
  return b.in.line && (b.out.gone || (told && !b.mixer && b.in.played >= BLEND_BEATS)) ? 'line' : null;
}

/**
 * One frame of the deck socket (the plan's interface C), its arrays decoded. `ref` names the track a deck holds (null:
 * none, or one without a name). It stays the same over a lost network and a restart of the bridge: another one is a load,
 * and nothing else is.
 */
export type DeckMessage =
  | { t: 'build'; build: string }
  | { t: 'unheard'; say: string | null }
  | { t: 'hello'; v: number; player: number }
  | { t: 'devices'; decks: { n: number; name: string }[]; mixer: boolean }
  | { t: 'track'; deck: number; ref: string | null; analysis: TrackAnalysis | null }
  | { t: 'pos'; deck: number; ref: string | null; ms: number; bpm: number; playing: boolean; onAir: boolean | null; master: boolean; at: number; synced?: boolean; cued?: boolean; loop?: Loop | null; pitch?: number | null };

/** Where the loop that a deck plays begins and ends in its track (ms). */
export interface Loop { from: number; to: number }

/**
 * A deck not heard from for this long is not there (seconds, of frames that ran: a page that stood still has the
 * messages waiting). The bridge itself runs a silent player on for one second: two together, from the cable to the ear.
 */
export const QUIET_SEC = 0.8;
/** Another chapter counts once the deck has played this far into it, or on from where it jumped to (ms). */
export const SURE_MS = 70;
/**
 * A deck that has played this long since it last jumped or was started is in a drop with its first beat, in beats: a bar and a bit. That is
 * longer than any word of a player is old (whether it plays: a fifth of a second), and than a loop of a bar he jumps into.
 */
export const STEADY_BEATS = 4.5;
/** And its own last word was no further from the drop than this (ms): it speaks every 25 ms as long as it plays, and one that was just stopped does not. */
const NEAR_MS = 40;
/** Two decks whose drops lie no further apart than this drop on one beat (ms): so far off is a mix that is still heard as one. */
const TOGETHER_MS = 40;
/** The first bar of a chapter, which is told to its end: a bar, less the time to be sure. */
export const HOLD_BEATS = 3.8;
/** The leading track's drop does not strike sooner than this after it last did (seconds). */
export const REST_SEC = 0.9;
/** The next kick comes once the last has fallen to this, a quarter of a second on: a roll of a kick, or its beat on both decks at a hand-over, is no flicker. */
const SPENT = 0.1;
/** A deck whose track nobody knows waits this long for its data before it is a new track without any (seconds). */
export const PATIENCE_SEC = 10;
/** A deck that goes quiet (off the air, or stopped) keeps its place this long: a cut on the fader is no change. */
export const RELEASE_SEC = 2;
/** At most one hand-over in this many beats (four bars, less the slack of a line read a frame late). */
export const HAND_OVER_BEATS = 15.5;
/** Without a mixer: a newer deck takes over once it has played this long while the leading track ends. */
export const BLEND_BEATS = 128;
/** A line counts for this long after it (beats): the flag that a deck is on air comes a little late. */
const AT_LINE = 0.5;
/** A position this far from where the deck was going is a jump (a cue, a loop), not jitter: milliseconds. */
const JUMP_MS = 60;
/** Decks heard within this long of the end of a silence were already playing: none of them is the newer (seconds). */
const FOUND_SEC = 1;
/** A deck is mixed in once it has been on the air this long: a flick of the fader is no mix (seconds). */
export const MIXED_SEC = 1;
/** A LOW knob (0 all the way down, 64 the middle: as recorded, 127) counts as up from about eleven o'clock on, and as cut below about half past nine. */
export const LOW_UP = 48;
export const LOW_CUT = 32;
/** The bass swap waits for a drop of the new track that is this near (beats). From farther off every show is there by its drop. */
export const DROP_NEAR = 16;
/** How soon a closed socket is tried again (seconds). */
const RETRY_SEC = 1;

/** A track that can be followed: its data with a beat grid, its map, and the lines its music changes on. */
interface Track { data: TrackAnalysis; map: TrackMap; lines: number[]; loud: Loud | null }

/** One load as its hint knows it: kept also when its deck holds another track by then. */
interface Voice {
  /** Since when a mixer calls it on the air (NaN: it does not; a cut on the fader of under RELEASE_SEC is none), when it last did, and whether it ever has. */
  air: number;
  airAt: number;
  aired: boolean;
  /** The track where its deck is, its levels aside; null: it has no beat grid. */
  own: OwnTrack | null;
}

interface Deck {
  n: number;
  /** The name of the track it holds, as the bridge says it; undefined: it has said nothing of this deck yet. */
  ref: string | null | undefined;
  /** Counts the tracks loaded: a load is one track on one deck, with its data or still without. */
  load: number;
  /** The track's id, once its data is here, and all of that data so far. */
  id: string | null;
  data: TrackAnalysis | null;
  /** What of it can be followed; null: nothing (no data, no beat grid), and the microphone tells this track's story. */
  track: Track | null;
  /** That it cannot be followed has been said, for this load; and a fault came of its data: none of it is used any more. */
  said: boolean;
  failed: boolean;
  /** The pairing has been asked for this load. */
  paired: boolean;
  // The last position heard, and when (on this page's clock)
  ms: number;
  bpm: number;
  playing: boolean;
  onAir: boolean | null;
  master: boolean;
  /** The loop it says it plays, a fifth of a second late at the most; null also from a player that does not tell (older than a CDJ-3000). */
  loop: Loop | null;
  /** For the stats alone (DeckShown). */
  synced: boolean;
  cue: number;
  pitch: number | null;
  got: number;
  /** How long nothing came from it (seconds of frames). */
  quiet: number;
  /** Where the track is now (ms), run on between messages and smoothed; NaN: never heard. */
  pos: number;
  /** Where its story is: `pos`, once that is sure (NaN: not yet anywhere); and from where on another chapter waits to be sure. */
  told: number;
  from: number;
  /** Its last jump: where it was, or was run on to, and where it landed. A deck that stands lands where it stands. */
  left: number;
  land: number;
  /** The story tells a chapter's first bar to its end: the deck itself has gone back. */
  held: boolean;
  /** It came to this drop too soon after the last one struck: this one does not, and the story waits until its first beat is over. */
  missed: boolean;
  /** When it came on (playing, and on air where a mixer says so); NaN: it is not on. */
  since: number;
  /** When it was last seen on; and since when it is on without a break, be it as short as a flick of the fader. */
  onAt: number;
  steady: number;
  voice: Voice;
}

/** All that is known of a deck when only its track's name is: at first, and again after every load. */
function unheard(): Omit<Deck, 'n' | 'ref' | 'load'> {
  return { id: null, data: null, track: null, said: false, failed: false, paired: false, ms: 0, bpm: 0, playing: false, onAir: null, master: false, synced: false, loop: null, cue: NaN, pitch: null,
    got: -Infinity, quiet: Infinity, pos: NaN, told: NaN, from: NaN, left: NaN, land: NaN, held: false, missed: false, since: NaN, onAt: -Infinity, steady: NaN,
    voice: { air: NaN, airAt: -Infinity, aired: false, own: null } };
}

// ---- The socket's frames ----

/** One text frame of the socket; null when it is none the page knows. */
export function decode(text: string): DeckMessage | null {
  let m: { t?: string; analysis?: unknown };
  try { m = JSON.parse(text); } catch (e) { return null; }
  if (!m || typeof m !== 'object') return null;
  if (m.t === 'track' && m.analysis) m.analysis = readAnalysis(m.analysis);
  return m.t === 'build' || m.t === 'unheard' || m.t === 'hello' || m.t === 'devices' || m.t === 'track' || m.t === 'pos' ? m as DeckMessage : null;
}

// ---- The beat grid ----

/** A grid that can be followed: two beats or more, each with its time. */
function isGrid(beats: unknown): boolean { return Array.isArray(beats) && beats.length > 1 && beats.every(function (b) { return !!b && Number.isFinite(b.ms); }); }

/** Where in the grid a position lies, in beats (3.25: a quarter past beat 3); it runs on before the first and after the last. */
export function beatAt(beats: TrackAnalysis['beats'], ms: number): number {
  const n = beats.length;
  let lo = 0, hi = n - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (beats[m].ms <= ms) lo = m; else hi = m - 1; }
  return lo + (ms - beats[lo].ms) / Math.max(1, beats[lo + 1].ms - beats[lo].ms);
}

/** When beat k is (ms), also outside the grid. */
export function timeOf(beats: TrackAnalysis['beats'], k: number): number {
  const i = Math.max(0, Math.min(beats.length - 2, Math.floor(k)));
  return beats[i].ms + (k - i) * (beats[i + 1].ms - beats[i].ms);
}

function mod(x: number, n: number): number { return ((x % n) + n) % n; }

/** Which beat of its bar beat k is (0..3), also outside the grid. */
function inBar(beats: TrackAnalysis['beats'], k: number): number {
  const j = Math.max(0, Math.min(beats.length - 1, k));
  return mod(beats[j].bar - 1 + k - j, 4);
}

/**
 * The beat a track's phrases are counted from at `beat`: its chapter's first. The first chapter begins where the file does, often in the
 * middle of a bar: there, and before the grid, they are counted back from the first groove or drop, as the lines of 32 beats are (lines.ts).
 */
function phraseFrom(t: Track, beat: number): number {
  const c = t.map.chapters;
  for (let i = c.length - 1; i > 0; i--) if (beat >= c[i].fromBeat) return c[i].fromBeat;
  return -mod(-t.lines[0], LINE_BEATS);
}

/** Beats at `ms` since the track's last line of `every` beats (a bar, or four). */
function sinceLine(t: Track, ms: number, every: number): number {
  const beat = beatAt(t.data.beats, ms);
  return mod(beat - phraseFrom(t, beat), every);
}

/** The track's i-th chapter has no kick: a breakdown, and the build before a drop (one that falls into a breakdown is the end of a groove). */
function kickless(m: TrackMap, i: number): boolean { return m.chapters[i].chapter === 'breakdown' || (m.chapters[i].chapter === 'build' && !fallsAt(m, i)); }

/** The index of the chapter the track's map has at `ms`. */
function chapterAt(t: Track, ms: number): number {
  const beat = beatAt(t.data.beats, ms), c = t.map.chapters;
  let i = c.length - 1;
  while (i > 0 && c[i].fromBeat > beat) i--;
  return i;
}

// ---- A track as its hint is told it ----

/** The track on this grid at beat `at`, having come `step` beats on since `was`. Its levels are tease()'s to say. */
function ownAt(beats: TrackAnalysis['beats'], at: number, bpm: number, step: number, was: OwnTrack | null): OwnTrack {
  const k = Math.floor(at), bar = inBar(beats, k), onBeat = was && Math.abs(at - was.beatPos - step) < 0.15 ? k > Math.floor(was.beatPos) : at - k <= step; // (after a jump: if it landed on one)
  return { low: 0, mid: 0, high: 0, bpm, beatPos: at, beatPhase: at - k, beatInBar: bar, bar: Math.round((k - bar) / 4), onBeat, onBar: onBeat && bar === 0, onKick: false };
}

/** A track that nobody plays any more, a moment later: its beat runs on at its pace, and nothing of it is heard. */
export function runOn(o: OwnTrack, dt: number): OwnTrack {
  const at = o.beatPos + Math.max(0, dt) * o.bpm / 60, k = Math.floor(at), n = o.beatInBar + k - Math.floor(o.beatPos), onBeat = n > o.beatInBar;
  return { low: 0, mid: 0, high: 0, bpm: o.bpm, beatPos: at, beatPhase: at - k, beatInBar: n % 4, bar: o.bar + Math.floor(n / 4), onBeat, onBar: onBeat && n % 4 === 0, onKick: false };
}

// ---- What a track sounds like, from its waveform ----

/** The level each band of a track's waveform reaches when it is loud. */
interface Loud { low: number; mid: number; high: number }

function loudOf(a: TrackAnalysis): Loud | null {
  if (!a.wave || !a.wave.low.length) return null;
  const top = function (b: Uint8Array): number {
    const h = new Uint32Array(256);
    for (let i = 0; i < b.length; i++) h[b[i]]++;
    let left = b.length * 0.05, v = 255;
    while (v > 1 && (left -= h[v]) > 0) v--;
    return v;
  };
  return { low: top(a.wave.low), mid: top(a.wave.mid), high: top(a.wave.high) };
}

/** A band's highest value from `from` to `to` (ms), against its loud level. */
function level(b: Uint8Array, perSecond: number, loud: number, from: number, to: number): number {
  let v = 0;
  for (let i = Math.max(0, Math.floor(from * perSecond / 1000)); i <= to * perSecond / 1000 && i < b.length; i++) v = Math.max(v, b[i]);
  return Math.min(1.3, v / loud);
}

function ema(dt: number, tau: number): number { return 1 - Math.exp(-dt / tau); }

/** The deck that came on the air last, of several. */
function newest(x: Deck, y: Deck): number { return y.since - x.since || Number(y.master) - Number(x.master) || x.n - y.n; }

// ---- The decks ----

export class Decks {
  private decks: Deck[] = [];
  /** The decks that are on the network, by the bridge's word. */
  private linked: number[] = [];
  private pairing: { [id: string]: string } = {};
  private corrections: Correction[] = [];
  private wrong: string[] = [];
  private checked = false;
  private loads = 0;
  /** The page's clock less the helper's, at its smallest: the least time a message was on its way. */
  private offset = NaN;
  /** When the last frame was. */
  private frameAt = NaN;
  /** No deck is heard at all; and when one last was again. */
  private silent = true;
  private heardAt = -Infinity;

  /** The deck that leads (its track is the one it took the lead with), and since when it was on then: decks that came on after that may follow it. `bass`: its LOW was up while it led (a deck that
   *  takes the lead on its drop with its LOW still cut has not lost it by a swap). `from`: the deck that lost the lead to it by the bass swap. */
  private lead: { deck: Deck; since: number; bass: boolean; from: Deck | null } | null = null;
  /** Where the LOW knob of each mixer channel stands, of those that were turned: channel n is deck n's. */
  private lows: { [channel: number]: number } = {};
  /** The track that led last (nameOf), also while none does: one that comes back is known; and the one before the last hand-over. */
  private last: { deck: Deck; name: string; voice: Voice } | null = null;
  /** Where the music is between its lines of 32 beats, as of this frame; null: none plays. */
  between: Between | null = null;
  /** The next track, once it is mixed in and as long as it does not lead; and the one whose scene the last hand-over took off the screen. */
  coming: Tease | null = null;
  leaving: Tease | null = null;
  private left: { key: string; deck: Deck; voice: Voice; scene: string } | null = null;
  private hands = 0;
  /** A mixer says what is on the air (of a deck that plays). */
  private mixer = false;
  private prior: string | null = null;
  /** The scene a track had when the lead left it: where a hand-over called off goes back to. */
  private had: { [name: string]: string } = {};
  /** The scenes that are bound to their track (Scene.bound). */
  private bound: string[] = [];
  /** The beat of the last hand-over, on the page's own beat clock. */
  private handedAt = -Infinity;
  /** The load that waits only for its line, and since which beat: asked anew every frame. */
  private waits: { load: number; from: number } | null = null;

  // The page's beat clock while (and after) a deck leads: continuous, never backwards
  private beat = NaN;      // as last published
  private off = 0;         // what is added to the source's own beats
  private src = '';        // the source it was last read from ('' the microphone)
  private srcAt = NaN;     // and where that source stood
  private roll = 0;        // beats still to go in which a roll may come round again
  private phrasedAt = -Infinity; // where it told the last phrase line
  // The frame's state read off the map
  private chapter = '';
  private struckAt = -Infinity; // when the leading track's drop last struck (seconds)
  private broke = false;
  private drop = 0;
  private kick = 0;
  private intensity = NaN;

  /** `clock` is the page's, in seconds. */
  constructor(private clock: () => number = function () { return performance.now() / 1000; }) {}

  /**
   * The two files that lie beside the helper, as read (undefined: that is no JSON): which scene a track wants, and the
   * chapters Afik corrected. He writes them by hand: what cannot be used is left out, and trouble() says so.
   */
  setLocal(pairing: unknown, corrections: unknown): void {
    this.wrong = [];
    this.pairing = {};
    this.checked = false;
    if (!pairing || typeof pairing !== 'object' || Array.isArray(pairing)) this.wrong.push('pairing.json cannot be read: no track has its scene');
    else for (const id of Object.keys(pairing)) this.pairing[id] = String((pairing as { [id: string]: unknown })[id]);
    if (!Array.isArray(corrections)) this.wrong.push('corrections.json cannot be read: no correction holds');
    this.corrections = Array.isArray(corrections) ? corrections : [];
    this.corrections.forEach((c, i) => { // buildMap leaves one with a slip out
      const slips = readCorrection(c).slips;
      if (slips.length) this.wrong.push('corrections.json: entry ' + (i + 1) + ' is left out (' + slips.join(', ') + ')');
    });
    this.decks.forEach((d) => { if (d.data && !d.failed) this.read(d, d.data); });
  }

  /** What is wrong with the two files, for the setup screen and the stats; empty when nothing is. */
  trouble(): string { return this.wrong.join(' · '); }

  receive(m: DeckMessage): void {
    const now = this.clock();
    // ('devices' is for the stats alone: a deck that left the network is not heard any more, and every pos says if a mixer reports)
    if (m.t === 'devices') this.linked = m.decks.map(function (d) { return d.n; });
    else if (m.t === 'track') {
      const d = this.deck(m.deck);
      if (m.ref !== d.ref) this.loaded(d, m.ref);
      if (m.analysis && !d.failed) this.read(d, m.analysis); // without data it says nothing: what is here stays
    } else if (m.t === 'pos' && isFinite(m.ms)) {
      const d = this.deck(m.deck);
      if (m.ref !== d.ref) return; // of another track than the deck is known to hold: that word is on its way, or was overtaken
      const diff = now - m.at;
      if (m.playing || this.offset !== this.offset) { // the last word of a deck that stands still may be minutes old
        if (diff - this.offset < 5) this.offset = Math.min(diff, this.offset + 0.0001); // the quickest message is the true one; clocks drift
        else this.offset = diff; // the first, or the helper's clock is another one
      }
      if (m.cued && m.ms === d.ms) d.cue = m.ms; // (said twice: in the first moment of its start a deck is still called cued, and moves)
      d.ms = m.ms; d.bpm = m.bpm; d.playing = m.playing; d.onAir = m.onAir; d.master = m.master; d.synced = !!m.synced; d.loop = m.loop || null; d.pitch = typeof m.pitch === 'number' ? m.pitch : null;
      d.got = m.at + this.offset;
      d.quiet = 0;
    }
  }

  /** The mixer says where a channel's LOW knob stands (0 to 127). It says so only when the knob is turned. */
  turned(channel: number, low: number): void {
    this.lows[channel] = low;
    if (this.lead && this.lead.deck.n === channel && low > LOW_CUT) this.lead.bass = true;
  }
  /** The mixer's knobs are not heard any more: what they said is nothing now. */
  unplugged(): void { this.lows = {}; }

  /** The bass went over from the leading deck to d. Of a knob nobody has heard of nothing is known: that is no swap. */
  private swapped(d: Deck): boolean {
    const l = this.lead;
    return l !== null && l.bass && this.lows[l.deck.n] <= LOW_CUT && this.lows[d.n] >= LOW_UP;
  }

  private deck(n: number): Deck {
    let d = this.decks.filter(function (x) { return x.n === n; })[0];
    if (!d) {
      d = Object.assign({ n, ref: undefined, load: ++this.loads }, unheard());
      this.decks.push(d);
      this.decks.sort(function (x, y) { return x.n - y.n; });
    }
    return d;
  }

  /**
   * Another track on the deck: nothing that was about the one before stays, and if that one led, nobody does. Whether the
   * new one plays, on the air or not, and where, its own first position says: that can be a fifth of a second away.
   */
  private loaded(d: Deck, ref: string | null): void {
    if (this.lead && this.lead.deck === d) this.lead = null;
    Object.assign(d, unheard(), { ref, load: ++this.loads });
  }

  /** Takes the deck's data, part by part, and works out what can be followed. What cannot be used is said once, and never thrown. */
  private read(d: Deck, a: TrackAnalysis): void {
    d.track = null;
    try {
      const k = d.data && d.data.id === a.id ? d.data : null; // it may begin again with the first part: what was here stays
      const all = d.data = k ? Object.assign({}, a, { wave: a.wave || k.wave, phrases: a.phrases || k.phrases, vocal: a.vocal || k.vocal }) : a;
      d.id = String(a.id);
      if (!isGrid(all.beats)) throw new Error('it has no beat grid');
      const map = buildMap(all, this.corrections);
      if (!map.chapters.length) throw new Error('it has no map');
      d.track = { data: all, map, lines: linesOf(all, map), loud: loudOf(all) };
    } catch (e) { this.cannot(d, e); }
  }

  /** The deck's track cannot be followed: the microphone tells its story. Said once for each load. */
  private cannot(d: Deck, why: unknown): void {
    d.track = null;
    if (!d.said) console.error('the track on deck ' + d.n + ' cannot be followed, the microphone tells its story: ' + String(why));
    d.said = true;
  }

  /** How fast the deck's track runs against its own tempo. */
  private rate(d: Deck): number {
    return d.track && d.track.data.bpm > 0 && d.bpm > 0 ? Math.max(0.25, Math.min(4, d.bpm / d.track.data.bpm)) : 1;
  }

  /** Runs a deck's position on to now: at its pace, pulled gently to what it says; a jump is taken at once. */
  private run(d: Deck, now: number, dt: number): void {
    const v = d.playing ? 1000 * this.rate(d) : 0;
    const said = d.ms + Math.max(0, now - d.got) * v;
    if (!v || !(Math.abs(said - d.pos) < JUMP_MS)) { d.left = d.pos; d.pos = d.land = said; }
    else {
      const next = d.pos + dt * v;
      d.pos = Math.max(d.pos, next + (said - next) * ema(dt, 0.15));
    }
  }

  /**
   * Moves the story of a playing deck to where the deck is. Into another chapter only once it is sure: the deck has
   * played on into it, by what it says itself (not by where this page has run it on to). A loop's end run past, or the
   * cue point of a deck that was stopped, never gets that far. (Only for a deck that is on: one that stands still, or is
   * searched through off the air, keeps its story where it was last heard.) The leading deck's goes back out of a chapter's
   * first bar only when that is told: until then it plays on by itself (`step` ms), and at the bar's end it waits for a deck
   * that is still in the chapter. Into a drop it goes from anywhere, but not too soon after the last one; and out of another
   * drop by way of the chapter before it: the page and many a show know a drop only by its coming after something else.
   * A drop that the deck has played steadily up to waits for nothing. `outdone`: another deck's drop is to strike in place of this one's.
   */
  private tell(d: Deck, step: number, outdone = false): void {
    const t = d.track, c = t ? chapterAt(t, d.pos) : 0;
    if (!t || d.told !== d.told) { d.told = d.pos; d.from = NaN; return; }
    const all = t.map.chapters, was = chapterAt(t, d.told), bar = timeOf(t.data.beats, all[was].fromBeat + HOLD_BEATS);
    const leads = this.leads(d), holds = d.held = leads && d.pos < d.told && d.told <= bar, next = Math.min(bar, d.told + step);
    if (c === was) { d.told = holds ? next : d.pos; d.from = NaN; return; }
    // Played into it: from the chapter's edge on. Jumped there: from where it landed
    // (while the story is held the deck may have played there from the chapter before: that is measured anew)
    const on = d.pos > d.told && d.pos - d.told < 2 * SURE_MS, edge = timeOf(t.data.beats, all[c].fromBeat);
    if (!(d.ms >= d.from) || d.from < edge) d.from = on ? edge : d.ms;
    const sure = d.ms - d.from >= SURE_MS || (all[c].chapter === 'drop' && this.playsInto(d, t, edge)), strikes = leads && all[c].chapter === 'drop' && beatAt(t.data.beats, d.pos) - all[c].fromBeat < 1;
    d.missed = strikes && sure && (d.missed || this.rests());
    if (strikes ? d.missed || outdone : holds && d.told < bar) { if (holds) d.told = next; }
    else if (sure && strikes && all[was].chapter === 'drop' && c - 1 !== was) d.told = edge - 1; // (for one frame: then it strikes)
    else if (sure) { d.told = d.pos; d.from = NaN; d.held = false; }
  }

  /**
   * The deck, which has just come to the line at `edge` (ms), has played up to it for more than a bar, and does not turn here: it says of no
   * loop that ends on this line, and its last jump was not away from it (a loop that no player tells of; and one he has just let go).
   */
  private playsInto(d: Deck, t: Track, edge: number): boolean {
    const beats = t.data.beats, here = function (ms: number): boolean { return Math.abs(ms - edge) < 2 * SURE_MS; }; // (a loop's end is told to 33 ms, and run past by up to 80)
    return beatAt(beats, d.pos) - beatAt(beats, d.land) >= STEADY_BEATS && d.ms > edge - NEAR_MS && !here(d.left) && !(d.loop && here(d.loop.to));
  }

  /**
   * The deck is at the first beat of a drop, and its story is not there yet: it comes to it within TOGETHER_MS, or is there and not sure. (Once
   * it has played on for twice the time to be sure it is told, or it was none.) One in a loop that ends on that beat does not come.
   */
  private comes(d: Deck): boolean {
    if (!d.track) return false;
    const beats = d.track.data.beats, all = d.track.map.chapters, i = chapterAt(d.track, d.pos + TOGETHER_MS), edge = timeOf(beats, all[i].fromBeat);
    return all[i].chapter === 'drop' && d.playing && d.pos < edge + 2 * SURE_MS && chapterAt(d.track, d.told) !== i && !(d.loop && Math.abs(d.loop.to - edge) < 2 * SURE_MS);
  }

  private leads(d: Deck): boolean { return this.lead !== null && this.lead.deck === d; }

  /** The leading track's drop has just struck. */
  private rests(): boolean { return this.frameAt - this.struckAt < REST_SEC; }

  /** The pairing's scene for the deck's track, null for none (and until its data is here). */
  private wants(d: Deck): string | null {
    if (d.id !== null) d.paired = true;
    return this.pairs(d);
  }

  private pairs(d: Deck): string | null {
    const id = d.id;
    if (id === null) return null;
    const key = Object.keys(this.pairing).filter(function (k) { return sameTrack(k, id); });
    return key.length ? this.pairing[key.indexOf(id) >= 0 ? id : key[0]] : null;
  }

  /** The scene a deck's track comes with: the one it had before, else its own; null: any. A bound one is its own track's, always, and no other track gets it back. */
  private sceneOf(d: Deck): string | null {
    const had = this.had[this.nameOf(d)], own = this.pairs(d), bound = (s: string | null): boolean => s !== null && this.bound.indexOf(nameKey(s)) >= 0;
    return had && !bound(had) && !bound(own) ? had : own;
  }

  /** What a deck's track is known by: its id, or the load while nobody knows it. */
  private nameOf(d: Deck): string { return d.id !== null ? d.id : 'load ' + d.load; }

  /** The page's beat, as the last frame had it. */
  private now(a: AudioFrame): number { return this.beat === this.beat ? this.beat : a.beatPos; }

  /** The lead passes to d. With another track the scene does too: the scene to hand over to (null: any), undefined for none. */
  private take(d: Deck, a: AudioFrame, show: Show, from: Deck | null = null): string | null | undefined {
    const l = this.last, name = this.nameOf(d);
    this.wants(d); // asked now, and not again for this load
    this.lead = { deck: d, since: d.since, bass: this.lows[d.n] > LOW_CUT, from };
    this.last = { deck: d, name, voice: d.voice };
    if (l && l.name === name) return undefined; // it came back, or it is on two decks
    this.left = l && show.cur.scene ? { key: 'left ' + ++this.hands, deck: l.deck, voice: l.voice, scene: show.cur.scene.name } : null;
    this.chapter = ''; // the drop and the breakdown it is in, if any, are its own: they begin with it; and so are its phrase lines
    this.phrasedAt = -Infinity;
    this.broke = false;
    if (l && show.cur.scene) this.had[l.name] = show.cur.scene.name;
    this.prior = l ? l.name : null;
    return this.hand(a, this.sceneOf(d));
  }

  private hand(a: AudioFrame, scene: string | null): string | null { this.handedAt = this.now(a); return scene; }

  /** Who leads now, by the rules at the top of this file. The hand-over this frame, if any: its scene (null: any), and if it is on a drop. */
  private choose(now: number, a: AudioFrame, show: Show): { scene: string | null; drop: boolean } | null {
    const to = (scene: string | null | undefined, drop = false): { scene: string | null; drop: boolean } | null => scene === undefined ? null : { scene, drop };
    for (const d of this.decks) d.quiet += Math.min(a.dt, 0.05);
    const heard = this.decks.filter(function (d) { return d.quiet < QUIET_SEC; });
    if (!heard.length) { this.silent = true; this.offset = NaN; }
    else if (this.silent) { this.silent = false; this.heardAt = now; }
    const plays = heard.filter(function (d) { return d.playing; });
    const mixer = this.mixer = plays.some(function (d) { return d.onAir !== null; });
    const before = this.frameAt;
    this.frameAt = now;
    for (const d of this.decks) {
      this.run(d, now, a.dt);
      if (plays.indexOf(d) >= 0 && (!mixer || d.onAir === true)) {
        if (d.since !== d.since) d.since = now - this.heardAt < FOUND_SEC ? this.heardAt : now;
        if (d.onAt !== before) d.steady = now;
        // It comes on, however short it was off: where it was when it was last on is nothing to it, unless it goes on there
        // (his hand on the fader or on CUE while the leading deck is at a drop: not a drop at every touch)
        if (d.onAt !== before && !(this.leads(d) && this.rests()) && !(Math.abs(d.pos - d.told) < JUMP_MS)) d.told = d.from = NaN;
        d.onAt = now;
      } else if (now - d.onAt > RELEASE_SEC || d.quiet >= QUIET_SEC) d.since = NaN; // off, or not there any more
      if (!(d.playing && d.since === d.since)) d.held = false; // nothing is told of it now
      else if (!this.leads(d)) this.tell(d, a.dt * 1000 * this.rate(d)); // (the leading one's below: it goes by where the others are)
      this.voice(d, plays.indexOf(d) >= 0, now, a.dt);
    }
    // A track that led and is on no deck any more: its beat runs on for its hint
    const voices = [this.last, this.left].map(function (x) { return x && x.voice; });
    voices.forEach((v, i) => { if (v && v.own && voices.indexOf(v) === i && !this.decks.some(function (d) { return d.voice === v; })) v.own = runOn(v.own, a.dt); });
    const waited = this.waits;
    this.waits = null;
    const l = this.last;
    const on = this.decks.filter(function (d) { return d.onAt === now && (d.id !== null || now - d.since > PATIENCE_SEC || (l !== null && l.name === 'load ' + d.load)); });
    const free = this.now(a) - this.handedAt >= HAND_OVER_BEATS;
    if (this.lead) {
      const led = this.lead.deck, since = this.lead.since, gone = led.since !== led.since;
      if (l) l.name = this.nameOf(led); // its data may have come
      const others = on.filter(function (d) { return d !== led; }), mixed = others.filter(function (d) { return now - d.steady >= MIXED_SEC; });
      const bass = mixed.filter((d) => this.swapped(d)).sort(newest)[0], back = this.lead.from;
      // The swap is taken back: the old deck has its bass again
      const undone = !free && back !== null && this.lows[back.n] >= LOW_UP ? mixed.filter(function (d) { return d === back; })[0] : undefined;
      const last = others.filter(function (d) { return gone || d.since >= since; }).sort(newest)[0], told = last && this.storyOf(last);
      const outdone = [last, bass].some((d) => d && this.comes(d) && passes({ mixer, free, swap: d === bass, out: { chapter: null, gone },
        in: { chapter: 'drop', beatsIn: 0, toDrop: null, played: 0, line: false, bar: false } }) === 'drop');
      if (led.playing && !gone) this.tell(led, a.dt * 1000 * this.rate(led), outdone);
      const drops = !!told && told.chapter === 'drop' && told.beatsIn < 1; // it comes first, also while a swap to another deck waits for its line
      const next = undone || (drops ? last : bass || last), swap = next === bass;
      if (!next) {
        if (gone) this.lead = null; // nothing off the air drives the screen
      } else if ((gone || next === undone) && !free && this.prior === this.nameOf(next)) {
        // A hand-over called off in its first four bars is taken back at once (and once: then the four bars count again)
        const scene = this.take(next, a, show);
        this.prior = null;
        return to(scene);
      } else {
        const s = this.storyOf(next), l0 = this.storyOf(led, led.held ? led.pos : led.told); // where the decks are
        const played = (now - next.since) * next.bpm / 60;
        const ask = (line: boolean, bar: boolean): 'line' | 'drop' | null => passes({ mixer, free, swap, out: { chapter: this.ends(led) ? 'outro' : l0 && l0.chapter, gone },
          in: { chapter: s && s.chapter, beatsIn: s ? s.beatsIn : 0, toDrop: s && s.toDrop, played, line, bar } });
        const how = ask(this.lined(next, gone ? now - led.onAt : 0), this.barred(next));
        if (how) return to(this.take(next, a, show, swap && how === 'line' ? led : null), how === 'drop');
        // A track held in a loop may never come to its line: then after as long as one is away
        if (ask(true, true)) {
          this.waits = waited && waited.load === next.load ? waited : { load: next.load, from: this.now(a) };
          if (this.now(a) - this.waits.from >= 17) return to(this.take(next, a, show, swap ? led : null));
        }
      }
      if (!led.paired && led.id !== null && free && !gone && this.lined(led, 0)) {
        // Its data came late, and the track may have a scene of its own: not in the middle of a build or a drop, and not
        // over a scene he picked with a key meanwhile
        const s = this.storyOf(led);
        if (!s || (s.chapter !== 'build' && s.chapter !== 'drop')) {
          const wanted = this.wants(led);
          if (wanted && !show.keyed) return to(this.hand(a, wanted));
        }
      }
      return null;
    }
    // Nobody leads: the track that led last, else the newest deck, else the tempo master
    const was = (d: Deck): number => l && l.name === this.nameOf(d) ? 1 : 0;
    const first = on.slice().sort(function (x, y) { return was(y) - was(x) || newest(x, y); })[0];
    if (!first) return null;
    if (was(first)) return to(this.take(first, a, show));
    // After a silence the deck that led is waited for, for a moment
    const d = l && l.deck;
    if (d && heard.indexOf(d) < 0 && now - this.heardAt < FOUND_SEC) return null;
    return free ? to(this.take(first, a, show)) : null; // nothing on the screen to leave: at once
  }

  /**
   * The deck stands at its four-bar line; or, when the leading one went off `ago` seconds ago (that is only sure after a
   * while: it might have been a cut on the fader), at the first bar line after a four-bar line went by meanwhile.
   */
  private lined(d: Deck, ago: number): boolean {
    if (!d.track) return true; // no beat grid: no line to wait for
    const since = sinceLine(d.track, d.pos, 16);
    return since < AT_LINE || (since < ago * d.bpm / 60 + AT_LINE && sinceLine(d.track, d.pos, 4) < AT_LINE);
  }

  /** The deck stands at a bar line of its track, by its grid: many a track begins in the middle of a bar. */
  private barred(d: Deck): boolean {
    if (!d.track) return true;
    const beats = d.track.data.beats, at = beatAt(beats, d.pos), k = Math.floor(at);
    return inBar(beats, k) === 0 && at - k < AT_LINE;
  }

  /** Where the deck's track is in its story; null: nobody knows. */
  private storyOf(d: Deck, ms = d.told): ReturnType<typeof storyAt> | null { return d.track ? storyAt(d.track.map, d.track.data, ms) : null; }

  /** The deck's track is in its last chapter, and that is not a drop it is in (a map corrected by hand may have no outro). */
  private ends(d: Deck): boolean {
    if (!d.track) return true;
    const c = d.track.map.chapters, i = chapterAt(d.track, d.held ? d.pos : d.told);
    return i === c.length - 1 && c[i].chapter !== 'build' && c[i].chapter !== 'drop';
  }

  /**
   * Once a frame, after the microphone's update and before the director's: who leads, the hand-over when the lead
   * passes, and the track's own clock written into the frame. Null: nobody does, the microphone tells the story.
   */
  step(a: AudioFrame, show: Show): Lead | null {
    const ear = Object.assign({}, a), { beat, off, src, srcAt, roll, intensity } = this;
    try { return this.frame(a, show); } catch (e) {
      // Nothing of the decks may stop the picture. The deck whose data threw is given up until it loads again (all of them,
      // when none can be found), and the microphone has this very frame, from where the last one left the clock
      const bad = this.decks.filter((d) => !this.sound(d));
      (bad.length ? bad : this.decks).forEach((d) => { this.cannot(d, e); d.failed = true; });
      if (this.lead && this.lead.deck.failed) this.lead = null;
      this.coming = this.leaving = null;
      Object.assign(this, { beat, off, src, srcAt, roll, intensity });
      this.byEar(Object.assign(a, ear));
      return null;
    }
  }

  /** What a frame reads of the deck's track can be read. */
  private sound(d: Deck): boolean {
    const t = d.track;
    try {
      if (!t) return true;
      this.storyOf(d); this.lined(d, 1); this.ends(d); this.rate(d);
      ownAt(t.data.beats, beatAt(t.data.beats, d.pos), 1, 0, null);
      storyAt(t.map, t.data, d.pos);
      const w = t.data.wave;
      if (w && t.loud) for (const b of [w.low, w.mid, w.high]) level(b, w.perSecond, 1, d.pos - 1000, d.pos + 80);
      return true;
    } catch (e) { return false; }
  }

  private frame(a: AudioFrame, show: Show): Lead | null {
    if (!this.checked) this.check(show);
    const now = this.clock(), next = this.choose(now, a, show);
    const d = this.lead ? this.lead.deck : null, s = d && this.storyOf(d);
    // The beat is the leading deck's; when it stands still or is off the air, its story not yet handed over, that of the
    // deck that is heard. With none to be heard the microphone has it (a stop of a second is none yet)
    const there = !!d && d.since === d.since;
    const b = d && there && d.playing ? d : this.decks.filter(function (x) { return x.onAt === now && x.track !== null; })[0] || (there ? d : null);
    let lead: Lead | null = null;
    if (d && d.track && s && b && b.track) {
      this.byTrack(a, b, b.track, s);
      lead = { map: d.track.map, analysis: d.track.data, positionMs: d.told };
      this.between = b.playing ? between(b.track.lines, b.track.map, beatAt(b.track.data.beats, b.pos)) : null;
    } else this.byEar(a);
    if (next) show.handOver(next.scene, a, next.drop); // on the frame's own beat: only now does it have one
    this.tease(now);
    return lead;
  }

  /** What its hint will want to know of a deck's track: since when a mixer calls it on the air, and its beat, which runs on when nobody plays it. */
  private voice(d: Deck, plays: boolean, now: number, dt: number): void {
    const v = d.voice, beats = d.track && d.track.data.beats;
    if (plays && d.onAir === true) { if (v.air !== v.air) v.air = now; v.airAt = now; v.aired = true; }
    else if (d.onAir === null || now - v.airAt > RELEASE_SEC || d.quiet >= QUIET_SEC) v.air = NaN;
    if (beats && plays) { const bpm = d.bpm > 0 ? d.bpm : d.track!.data.bpm; v.own = ownAt(beats, beatAt(beats, d.pos), bpm, Math.max(0, dt) * bpm / 60, v.own); }
    else if (v.own) v.own = runOn(v.own, dt);
  }

  /**
   * May a track's hint show? Only a mixer knows what is heard: without one nobody can tell a track he mixes in from one he listens to in
   * his headphones. The next track is one that the mixer calls on the air now, the one before is one that it did call so. (And a hint moves
   * to its track's beat: one without a grid has none.)
   */
  private hints(v: Voice, side: 'coming' | 'leaving', now: number): boolean {
    return this.mixer && v.own !== null && (side === 'leaving' ? v.aired : now - v.air >= MIXED_SEC);
  }

  /** Which tracks may tease their scenes beside the leading one: the next, and the one before. */
  private tease(now: number): void {
    const l = this.lead;
    const own = function (d: Deck, v: Voice): OwnTrack {
      const o = v.own!, t = d.track, w = t && t.data.wave, L = t && t.loud;
      if (v.airAt !== now || !t || !w || !L) return o; // nothing of it is heard at this moment
      const of = function (b: Uint8Array, loud: number, from: number, to: number): number { return level(b, w.perSecond, loud, d.pos + from, d.pos + to); };
      const quiet = kickless(t.map, chapterAt(t, d.pos));
      return Object.assign({}, o, { low: of(w.low, L.low, -50, 0), mid: of(w.mid, L.mid, -50, 0), high: of(w.high, L.high, -50, 0), onKick: o.onBeat && !quiet && of(w.low, L.low, 0, 80) > 0.55 });
    };
    const d = !l ? undefined : this.decks.filter((y) => y !== l.deck && this.hints(y.voice, 'coming', now) && y.since >= (l.deck.since === l.deck.since ? l.since : -Infinity) &&
      this.nameOf(y) !== this.nameOf(l.deck)).sort(newest)[0];
    const scene = d ? this.sceneOf(d) : null;
    this.coming = d && scene ? { key: 'load ' + d.load, scene, heard: true, own: own(d, d.voice) } : null;
    if (this.left && !this.hints(this.left.voice, 'leaving', now)) this.left = null; // for good: it does not come up again when the mixer is back
    const x = this.left;
    this.leaving = x ? { key: x.key, scene: x.scene, heard: x.deck.voice === x.voice && x.voice.air === x.voice.air, own: own(x.deck, x.voice) } : null;
  }

  /** The pairing's scenes, once against those the page has. */
  private check(show: Show): void {
    this.checked = true;
    const known = show.scenes.map(function (x) { return nameKey(x.name); });
    this.bound = show.scenes.filter(function (x) { return x.bound; }).map(function (x) { return nameKey(x.name); });
    const none = Object.keys(this.pairing).map((id) => this.pairing[id]).filter(function (x) { return known.indexOf(nameKey(x)) < 0; });
    if (none.length) this.wrong.push('pairing.json names no scene of the show: ' + none.join(', '));
  }

  /** The chapters of the track on deck n (none without a map). */
  chapters(n: number): TrackMap['chapters'] {
    const d = this.decks.filter(function (x) { return x.n === n; })[0];
    return d && d.track ? d.track.map.chapters : [];
  }

  /** For the stats: every deck that is on the network or heard, in their order. */
  shown(): DeckShown[] {
    return this.linked.filter((n) => !this.decks.some(function (d) { return d.n === n; })).map(function (n): Deck { return Object.assign({ n, ref: null, load: 0 }, unheard()); })
      .concat(this.decks.filter((d) => d.quiet < QUIET_SEC || this.linked.indexOf(d.n) >= 0)).sort(function (x, y) { return x.n - y.n; })
      .map((d) => {
        const loaded = typeof d.ref === 'string', text = function (x: unknown): string { return typeof x === 'string' ? x : ''; };
        return { n: d.n, heard: d.quiet < QUIET_SEC, loaded, leads: this.leads(d), playing: d.playing, onAir: d.onAir, master: d.master, synced: d.synced, loop: d.loop, cue: d.cue, bpm: d.bpm, pitch: d.pitch, ms: d.pos === d.pos ? d.pos : 0,
          title: text(d.data && d.data.title), artist: text(d.data && d.data.artist),
          lack: d.track ? '' : !loaded ? 'no track' : !d.data ? 'no data yet' : isGrid(d.data.beats) ? 'cannot be read' : 'no beat grid',
          data: d.track && d.track.data, map: d.track && d.track.map };
      });
  }

  /** For the stats, in a word: what a hand-over goes by. The bass, once the LOW knobs of two channels are known; else the faders. */
  rule(): 'bass' | 'faders' { return Object.keys(this.lows).length > 1 ? 'bass' : 'faders'; }

  /** For the stats: which deck leads, at what tempo, and what the lead goes by; empty when none does. */
  line(): string {
    const d = this.lead ? this.lead.deck : null;
    return d ? 'deck ' + d.n + (d.track ? '' : ' (no map)') + (d.bpm > 0 ? ' at ' + d.bpm.toFixed(2) : '') + ' · lead: ' + this.rule() : '';
  }

  /**
   * The page's beat clock on a source that stands at `at` beats: it goes on from where it was, whatever the source
   * does (another source, a jump), and slides onto the source's beats at under one beat a beat, so it never runs back.
   */
  private follow(src: string, at: number, step: number, was: number): number {
    if (this.beat !== this.beat) this.beat = was;
    const jump = src === this.src ? at - this.srcAt - step : NaN;
    if (!(Math.abs(jump) < 0.1)) {
      this.off = this.beat + step - at;
      // A roll (a loop that is no whole beat long): the beat goes on as it was, and is not pulled about at every turn
      this.roll = Math.abs(jump) < 2 && Math.abs(jump - Math.round(jump)) > 0.1 ? 0.25 + Math.abs(jump) : 0;
    } else this.roll -= step;
    this.src = src;
    this.srcAt = at;
    const whole = Math.round(this.off), slide = this.roll > 0 ? 0 : 0.8 * step;
    this.off = Math.abs(whole - this.off) <= slide ? whole : this.off + (whole > this.off ? slide : -slide);
    this.beat = Math.max(this.beat, at + this.off);
    return this.beat;
  }

  /**
   * A source that stands at `at` beats has played over one of them in this frame. After a jump only what it has played since
   * counts: one that lands on a beat is that beat, one that lands past it is none.
   */
  private over(src: string, at: number, step: number): boolean {
    const went = src === this.src ? at - this.srcAt : step;
    return at - Math.floor(at) < (went < 0 || went > step + 0.1 ? step : went);
  }

  /** No deck leads: the frame is the microphone's. After a deck has led only its beats are counted on from there. */
  private byEar(a: AudioFrame): void {
    this.chapter = '';
    this.broke = a.breakdown;
    this.drop = a.dropFlash;
    this.kick = a.kick;
    // Its own count: from the last drop, where there was one
    const since = mod(a.beatIndex + a.beatPhase, LINE_BEATS), on = { chapter: null, first: false };
    this.between = a.hasSignal ? { nth: Math.floor(a.beatIndex / LINE_BEATS), since, left: LINE_BEATS - since, on, next: on } : null;
    if (this.beat !== this.beat) return; // no deck has ever led: untouched
    const own = a.beatPos;
    if (this.src === '' && this.off === Math.round(this.off)) this.beat = a.beatPos = own + this.off; // on its beats: all its own again
    else {
      const before = this.beat;
      const beat = this.follow('', own, Math.max(0, a.dt) * a.bpm / 60, own);
      const index = a.beatIndex + Math.floor(beat) - Math.round(this.off) - Math.floor(own);
      this.stamp(a, beat, before, index, mod(index, 4));
    }
    this.ease(a);
  }

  /** A deck leads: the breakdown and the drops are its story's (s); the beat clock, the kick, and the levels where no microphone hears, those of the deck that is heard. */
  private byTrack(a: AudioFrame, d: Deck, t: Track, s: Pick<Story, 'chapter' | 'p' | 'beatsIn' | 'toBreak'>): void {
    const an = t.data;
    const bpm = d.bpm > 0 ? d.bpm : an.bpm;
    const was = this.beat === this.beat ? this.beat : a.beatPos;
    const at = beatAt(an.beats, d.pos);
    const src = d.n + '/' + d.load, step = Math.max(0, a.dt) * bpm / 60, played = d.playing && this.over(src, at, step);
    const beat = this.follow(src, at, step, was);
    const k = Math.floor(beat) - Math.round(this.off);
    a.bpm = bpm;
    a.locked = true;
    a.confidence = 1;
    this.stamp(a, beat, was, k - Math.round(phraseFrom(t, at)), inBar(an.beats, k));
    if (beat - this.phrasedAt < HOLD_BEATS) a.onPhrase = false; // a roll on a phrase line
    if (a.onPhrase) this.phrasedAt = beat;

    // The chapters decide: a breakdown is one until its drop, and the drop is on its first beat. A build that falls into a
    // breakdown is still the groove, with its kick and its level: both go on the breakdown's first beat
    const low = s.chapter === 'breakdown' || (s.chapter === 'build' && !falls(s));
    a.breakdown = low;
    a.onBreakdown = low && !this.broke;
    a.onFalseReturn = false;
    a.onDrop = s.chapter === 'drop' && this.chapter !== 'drop' && s.beatsIn < 1;
    this.broke = low;
    this.chapter = s.chapter;
    if (a.onDrop) this.struckAt = this.frameAt;
    this.drop = a.onDrop ? 1 : this.drop * Math.exp(-a.dt / 0.7);
    a.dropFlash = this.drop;

    const w = an.wave, L = t.loud;
    const bass = w && L ? level(w.low, w.perSecond, L.low, d.pos - 1000, d.pos) : 1; // the last second's: a kick's gap is no quiet
    const target = low ? 0.18 : 0.25 + 0.85 * Math.min(1, bass);
    if (this.intensity !== this.intensity) this.intensity = a.intensity;
    this.intensity += ema(a.dt, target > this.intensity ? 0.3 : 1.5) * (target - this.intensity);
    a.intensity = this.intensity;

    if (!w || !L) { this.kick = a.kick; return; } // the microphone's until the waveform is here
    // The kick is the track's own: of a loud master's kicks the microphone hears one in ten. It comes as the deck that is heard
    // plays over a beat of its grid, and that beat's chapter decides, on that deck's map: the story above is the leading deck's,
    // and it turns only once it is sure
    const on = timeOf(an.beats, Math.floor(at)), quiet = kickless(t.map, chapterAt(t, on));
    const left = this.kick * Math.exp(-a.dt * 9);
    a.onKick = played && !quiet && left < SPENT && level(w.low, w.perSecond, L.low, on, on + 80) > 0.55;
    a.kick = this.kick = a.onKick ? 1 : left;
    if (!(a.micState === 'live' && a.hasSignal)) this.hear(a, d, w, L);
  }

  /** No microphone hears the room: the levels are the waveform's. */
  private hear(a: AudioFrame, d: Deck, w: NonNullable<TrackAnalysis['wave']>, L: Loud): void {
    const from = d.pos - 50;
    a.bass = level(w.low, w.perSecond, L.low, from, d.pos);
    a.mid = level(w.mid, w.perSecond, L.mid, from, d.pos);
    a.high = level(w.high, w.perSecond, L.high, from, d.pos);
    a.level = Math.max(a.bass, a.mid, a.high);
  }

  /** Writes the beat clock into the frame, every field of it from the one position. */
  private stamp(a: AudioFrame, beat: number, before: number, index: number, bar: number): void {
    const k = Math.floor(beat);
    a.beatPos = beat;
    a.beatPhase = beat - k;
    a.beatIndex = index;
    a.beatInBar = bar;
    a.barPhase = (bar + a.beatPhase) / 4;
    a.beat = Math.exp(-a.beatPhase * 5);
    a.onBeat = k > Math.floor(before);
    a.onBar = a.onBeat && bar === 0;
    a.onPhrase = a.onBeat && mod(index, 16) === 0;
  }

  /** Back to the microphone: its intensity from where the deck's stood, not in one step. */
  private ease(a: AudioFrame): void {
    if (this.intensity !== this.intensity) return;
    this.intensity += ema(a.dt, 0.5) * (a.intensity - this.intensity);
    if (Math.abs(a.intensity - this.intensity) < 0.01) this.intensity = NaN;
    else a.intensity = this.intensity;
  }
}

// ---- The connection ----

/** One of the bridge's own files: what is in it, `none` when it is not there, undefined when it is no JSON. */
function local(url: string, none: unknown): Promise<unknown> {
  return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : null; }).catch(function () { return null; })
    .then(function (text) { try { return text === null ? none : JSON.parse(text); } catch (e) { return undefined; } });
}

/** The pairing and the corrections, as they lie beside the bridge now. */
export function readLocal(decks: Decks, bridge: Bridge): Promise<void> {
  return Promise.all([local(bridge.http + '/local/pairing.json', {}), local(bridge.http + '/local/corrections.json', [])])
    .then(function (r) { decks.setLocal(r[0], r[1]); });
}

/**
 * The decks of the bridge, for as long as the page is open: a socket that closes is opened again, and the files beside the
 * bridge are read again with it. Until it answers, and whenever it does not, no deck leads. Where Chrome has not been asked
 * yet if the page may reach it, there is no socket before the stats are opened (Link.ask): that one raises the question.
 */
export function connectDecks(bridge: Bridge): { decks: Decks; link: Link } {
  const decks = new Decks();
  let ws: WebSocket | null = null, wanted = false;
  const link: Link = { may: 'unknown', open: false, build: null, unheard: '', ask: function () { wanted = true; if (link.may === 'prompt') open(); } };
  const open = function (): void {
    if (ws) return;
    ws = new WebSocket(bridge.ws + '/deck');
    let ready: Promise<void> = Promise.resolve();
    ws.onopen = function () { link.open = true; ready = readLocal(decks, bridge); };
    // Nothing is taken in before the two files are: the first track's scene is in one of them
    ws.onmessage = function (e) {
      ready.then(function () {
        const m = decode(String(e.data));
        if (m && m.t === 'build') link.build = buildOf(m.build); else if (m && m.t === 'unheard') link.unheard = m.say || ''; else if (m) decks.receive(m);
      }).catch(function (x) { console.error(x); });
    };
    ws.onclose = function () {
      ws = null; link.open = false; link.build = null; link.unheard = '';
      if (link.may === 'granted') setTimeout(open, RETRY_SEC * 1000);
    };
  };
  mayReach(bridge, function (may) {
    link.may = may;
    if (may === 'granted' || (may === 'prompt' && wanted)) open();
  });
  return { decks, link };
}
