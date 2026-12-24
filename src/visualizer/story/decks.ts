// The decks in the page: what the deck bridge says over its socket, turned into the one deck that leads (its track's
// map and the exact position), the moment the lead passes, and the music's clock read off the leading track's own
// beat grid.
//
// The page asks once a frame (Decks.step). While a deck leads, the frame's beat clock, its breakdown and its drops
// are the track's: exact, whatever the room sounds like. With no deck (none found, the cable pulled, a track with no
// beat grid) the frame stays as the microphone made it, and the page goes on by the microphone.
//
// Who leads: the track whose story is on the screen, and the lead passes when that story is told (passes()):
//   a mixer reports   to the deck that came on the air after it, at that track's next four-bar line, once the leading
//                     track is in its outro, or its deck is off the air or stopped. Sooner only on a drop: when the new
//                     track's drop begins with both on the air, the lead passes on its first beat, with a hard cut
//   no mixer          the same, but nobody knows what is heard: to a deck that plays when the leading one stops, or that
//                     has played 128 beats while the leading track is in its outro
// At most one hand-over per four bars, whatever the faders do. One called off inside its first four bars (the new track
// pulled out again) is taken back at once: the old scene turns round in its exit.
//
// What the decks say is not always so. A player tells its position 33 times a second and whether it plays 5 times, and
// the bridge runs it on in between: past the end of a loop, or on from the cue point of a deck that was just stopped.
// So the story follows a deck into another chapter only once it has played on from there (SURE_MS). And silence is
// never news: a network that drops out for a while changes no lead and no scene.

import { AudioFrame } from '../audio';
import { nameKey } from '../director';
import { Chapter, CHAPTERS, Story } from '../story';
import { buildMap, Correction, readAnalysis, sameTrack, storyAt, TrackAnalysis, TrackMap } from './map';

/** The track the story follows, and where in it the music is. */
export interface Lead {
  map: TrackMap;
  analysis: TrackAnalysis;
  positionMs: number;
}

/** What the decks need of the director. */
export interface Show {
  readonly cur: { scene: { name: string } };
  readonly scenes: readonly { name: string }[];
  /** The lead passed: on to the named scene, or with null to the one shown longest ago. `drop`: on the new track's drop, in one beat. */
  handOver(sceneName: string | null, a: AudioFrame, drop?: boolean): void;
}

/** What decides whether the lead passes to a deck that came on after the leading one. */
export interface Blend {
  /** A mixer says what is on the air. */
  mixer: boolean;
  /** Four bars have gone by since the last hand-over. */
  free: boolean;
  /** The leading track: its chapter (null: nobody knows it); `gone`: its deck is off the air or stopped. */
  out: { chapter: Chapter | null; gone: boolean };
  /** The new one: its chapter, the beats since that began, the beats it has played, and whether it stands at a four-bar line. */
  in: { chapter: Chapter | null; beatsIn: number; played: number; line: boolean };
}

/**
 * The rule of the hand-over between two decks: 'line' (on the new track's four-bar line), 'drop' (on its drop's first
 * beat, whatever chapter the leading track is in: he mixes on the drop), or null: the leading track keeps its story. So a
 * build or a drop of the leading track is never cut, but by another drop or by its own deck. Its table: test/story-lead.test.ts.
 */
export function passes(b: Blend): 'line' | 'drop' | null {
  if (!b.free) return null;
  if (b.in.chapter === 'drop' && b.in.beatsIn < 1 && (b.mixer || b.out.gone)) return 'drop';
  const told = b.out.chapter === null || b.out.chapter === 'outro';
  return b.in.line && (b.out.gone || (told && (b.mixer || b.in.played >= BLEND_BEATS))) ? 'line' : null;
}

/** One frame of the deck socket (the plan's interface C), its arrays decoded. */
export type DeckMessage =
  | { t: 'hello'; v: number; player: number }
  | { t: 'devices'; decks: { n: number; name: string }[]; mixer: boolean }
  | { t: 'track'; deck: number; analysis: TrackAnalysis | null }
  | { t: 'pos'; deck: number; ms: number; bpm: number; playing: boolean; onAir: boolean | null; master: boolean; at: number };

/**
 * A deck not heard from for this long is not there (seconds, of frames that ran: a page that stood still has the
 * messages waiting). The bridge itself runs a silent player on for one second: two together, from the cable to the ear.
 */
export const QUIET_SEC = 0.8;
/** Another chapter counts once the deck has played this far into it, or on from where it jumped to (ms). */
export const SURE_MS = 70;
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
/** How soon a closed socket is tried again (seconds). */
const RETRY_SEC = 1;

interface Deck {
  n: number;
  /** Counts the tracks loaded: a load is one track on one deck, with its data or still without. */
  load: number;
  analysis: TrackAnalysis | null;
  /** The last data there was, also of a track that is gone: the same track again fills in what is not here yet. */
  kept: TrackAnalysis | null;
  map: TrackMap | null;
  loud: Loud | null;
  /** The pairing has been asked for this load. */
  paired: boolean;
  // The last position heard, and when (on this page's clock)
  ms: number;
  bpm: number;
  playing: boolean;
  onAir: boolean | null;
  master: boolean;
  got: number;
  /** How long nothing came from it (seconds of frames). */
  quiet: number;
  /** Where the track is now (ms), run on between messages and smoothed; NaN: never heard. */
  pos: number;
  /** Where its story is: `pos`, once that is sure (NaN: not yet anywhere); and from where on another chapter waits to be sure. */
  told: number;
  from: number;
  /** When it came on (playing, and on air where a mixer says so); NaN: it is not on. */
  since: number;
  /** When it was last seen on. */
  onAt: number;
}

// ---- The socket's frames ----

/** One text frame of the socket; null when it is none the page knows. */
export function decode(text: string): DeckMessage | null {
  let m: { t?: string; analysis?: unknown };
  try { m = JSON.parse(text); } catch (e) { return null; }
  if (!m || typeof m !== 'object') return null;
  if (m.t === 'track' && m.analysis) m.analysis = readAnalysis(m.analysis);
  return m.t === 'hello' || m.t === 'devices' || m.t === 'track' || m.t === 'pos' ? m as DeckMessage : null;
}

// ---- The beat grid ----

/** Where in the grid a position lies, in beats (3.25: a quarter past beat 3); it runs on before the first and after the last. */
export function beatAt(beats: TrackAnalysis['beats'], ms: number): number {
  const n = beats.length;
  let lo = 0, hi = n - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (beats[m].ms <= ms) lo = m; else hi = m - 1; }
  return lo + (ms - beats[lo].ms) / Math.max(1, beats[lo + 1].ms - beats[lo].ms);
}

/** When beat k is (ms), also outside the grid. */
function timeOf(beats: TrackAnalysis['beats'], k: number): number {
  const i = Math.max(0, Math.min(beats.length - 2, Math.floor(k)));
  return beats[i].ms + (k - i) * (beats[i + 1].ms - beats[i].ms);
}

function mod(x: number, n: number): number { return ((x % n) + n) % n; }

/** Which beat of its bar beat k is (0..3), also outside the grid. */
function inBar(beats: TrackAnalysis['beats'], k: number): number {
  const j = Math.max(0, Math.min(beats.length - 1, k));
  return mod(beats[j].bar - 1 + k - j, 4);
}

/** The beat a deck's phrases are counted from at `beat`: its chapter's first (without a map, the first downbeat). */
function phraseFrom(d: Deck, beat: number): number {
  const c = d.map ? d.map.chapters : [];
  for (let i = c.length - 1; i >= 0; i--) if (beat >= c[i].fromBeat) return c[i].fromBeat;
  return d.analysis ? mod(-inBar(d.analysis.beats, 0), 4) : 0;
}

/** Beats since the deck's last line of `every` beats (a bar, or four). */
function sinceLine(d: Deck, every: number): number {
  const beat = beatAt(d.analysis!.beats, d.pos);
  return mod(beat - phraseFrom(d, beat), every);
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

// ---- The decks ----

export class Decks {
  private decks: Deck[] = [];
  private pairing: { [id: string]: string } = {};
  private corrections: Correction[] = [];
  private wrong: string[] = [];
  private checked = false;
  private loads = 0;
  /** The page's clock less the helper's, at its smallest: the least time a message was on its way. */
  private offset = NaN;
  /** No deck is heard at all; and when one last was again. */
  private silent = true;
  private heardAt = -Infinity;

  /** The deck that leads and its load. */
  private lead: { deck: Deck; load: number } | null = null;
  /** The track that led last (nameOf), also while none does: one that comes back is known; and the one before the last hand-over. */
  private last: { deck: Deck; name: string } | null = null;
  private prior: string | null = null;
  /** The scene a track had when the lead left it: where a hand-over called off goes back to. */
  private had: { [name: string]: string } = {};
  /** The beat of the last hand-over, on the page's own beat clock; and since when one waits only for its line (NaN: none does). */
  private handedAt = -Infinity;
  private waits = NaN;

  // The page's beat clock while (and after) a deck leads: continuous, never backwards
  private beat = NaN;      // as last published
  private off = 0;         // what is added to the source's own beats
  private src = '';        // the source it was last read from ('' the microphone)
  private srcAt = NaN;     // and where that source stood
  private roll = 0;        // beats still to go in which a roll may come round again
  // The frame's state read off the map
  private chapter = '';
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
    this.corrections = (Array.isArray(corrections) ? corrections : []).filter((c: Correction | null, i: number) => {
      const ok = !!c && typeof c.id === 'string' && Array.isArray(c.starts) && c.starts.length > 0 &&
        c.starts.every(function (x) { return !!x && CHAPTERS.indexOf(x.chapter) >= 0 && x.bar >= 1; });
      if (!ok) this.wrong.push('corrections.json: entry ' + (i + 1) + ' is left out (it needs an id, and starts of { chapter, bar })');
      return ok;
    });
    this.decks.forEach((d) => { this.read(d); });
  }

  /** What is wrong with the two files, for the setup screen and the stats; empty when nothing is. */
  trouble(): string { return this.wrong.join(' · '); }

  receive(m: DeckMessage): void {
    const now = this.clock();
    // ('devices' needs no rule: a deck that left the network is not heard any more, and every pos says if a mixer reports)
    if (m.t === 'track') {
      const d = this.deck(m.deck);
      let a = m.analysis;
      // The same track again is more of its data; the first data after a load is that load's
      if (d.analysis && (!a || a.id !== d.analysis.id)) this.loaded(d);
      if (a) {
        // It comes part by part, also for a track that played before the bridge started again: what was here stays
        const k = d.kept && d.kept.id === a.id ? d.kept : null;
        if (k) a = Object.assign({}, a, { wave: a.wave || k.wave, phrases: a.phrases || k.phrases, vocal: a.vocal || k.vocal });
        d.kept = a;
      }
      d.analysis = a;
      this.read(d);
    } else if (m.t === 'pos' && isFinite(m.ms)) {
      const d = this.deck(m.deck);
      const diff = now - m.at;
      if (m.playing || this.offset !== this.offset) { // the last word of a deck that stands still may be minutes old
        if (diff - this.offset < 5) this.offset = Math.min(diff, this.offset + 0.0001); // the quickest message is the true one; clocks drift
        else this.offset = diff; // the first, or the helper's clock is another one
      }
      d.ms = m.ms; d.bpm = m.bpm; d.playing = m.playing; d.onAir = m.onAir; d.master = m.master;
      d.got = m.at + this.offset;
      d.quiet = 0;
    }
  }

  private deck(n: number): Deck {
    let d = this.decks.filter(function (x) { return x.n === n; })[0];
    if (!d) {
      d = { n, load: 0, analysis: null, kept: null, map: null, loud: null, paired: false, ms: 0, bpm: 0, playing: false,
        onAir: null, master: false, got: -Infinity, quiet: Infinity, pos: NaN, told: NaN, from: NaN, since: NaN, onAt: -Infinity };
      this.loaded(d);
      this.decks.push(d);
      this.decks.sort(function (x, y) { return x.n - y.n; });
    }
    return d;
  }

  private loaded(d: Deck): void {
    d.load = ++this.loads;
    d.paired = false;
    d.pos = d.told = d.from = NaN;
    d.since = NaN;
    d.onAt = -Infinity;
  }

  private read(d: Deck): void {
    d.map = null;
    d.loud = null;
    const a = d.analysis;
    if (!a || !a.beats || a.beats.length < 2) return; // no beat grid: nothing to follow
    try {
      const map = buildMap(a, this.corrections);
      if (map.chapters.length) d.map = map;
      d.loud = loudOf(a);
    } catch (e) { console.error('no map for the track on deck ' + d.n, e); }
  }

  /** How fast the deck's track runs against its own tempo. */
  private rate(d: Deck): number {
    return d.analysis && d.analysis.bpm > 0 && d.bpm > 0 ? Math.max(0.25, Math.min(4, d.bpm / d.analysis.bpm)) : 1;
  }

  /** Runs a deck's position on to now: at its pace, pulled gently to what it says; a jump is taken at once. */
  private run(d: Deck, now: number, dt: number): void {
    const v = d.playing ? 1000 * this.rate(d) : 0;
    const said = d.ms + Math.max(0, now - d.got) * v;
    if (!v || !(Math.abs(said - d.pos) < JUMP_MS)) d.pos = said;
    else {
      const next = d.pos + dt * v;
      d.pos = Math.max(d.pos, next + (said - next) * ema(dt, 0.15));
    }
    if (d.playing) this.tell(d);
  }

  /**
   * Moves the story of a playing deck to where the deck is. Into another chapter only once it is sure: the deck has
   * played on into it, by what it says itself (not by where this page has run it on to). A loop's end run past, or the
   * cue point of a deck that was stopped, never gets that far. (A deck that stands still keeps its story where it last
   * played.)
   */
  private tell(d: Deck): void {
    const c = d.map ? this.chapterAt(d, d.pos) : 0;
    if (d.told !== d.told || !d.map || c === this.chapterAt(d, d.told)) { d.told = d.pos; d.from = NaN; return; }
    // Played into it: from the chapter's edge on. Jumped there: from where it landed
    const on = d.pos > d.told && d.pos - d.told < 2 * SURE_MS;
    if (!(d.ms >= d.from)) d.from = on ? timeOf(d.analysis!.beats, d.map.chapters[c].fromBeat) : d.ms;
    if (d.ms - d.from >= SURE_MS) { d.told = d.pos; d.from = NaN; }
  }

  /** The index of the chapter the deck's map has at `ms`. */
  private chapterAt(d: Deck, ms: number): number {
    const beat = beatAt(d.analysis!.beats, ms), c = d.map!.chapters;
    let i = c.length - 1;
    while (i > 0 && c[i].fromBeat > beat) i--;
    return i;
  }

  /** The pairing's scene for the deck's track, null for none (and until its data is here). */
  private wants(d: Deck): string | null {
    if (!d.analysis) return null;
    d.paired = true;
    const id = d.analysis.id, key = Object.keys(this.pairing).filter(function (k) { return sameTrack(k, id); });
    return key.length ? this.pairing[key.indexOf(id) >= 0 ? id : key[0]] : null;
  }

  /** What a deck's track is known by: its id, or the load while nobody knows it. */
  private nameOf(d: Deck): string { return d.analysis ? d.analysis.id : 'load ' + d.load; }

  /** The page's beat, as the last frame had it. */
  private now(a: AudioFrame): number { return this.beat === this.beat ? this.beat : a.beatPos; }

  /** The lead passes to d. With another track the scene does too: the scene to hand over to (null: any), undefined for none. */
  private take(d: Deck, a: AudioFrame, show: Show): string | null | undefined {
    const l = this.last, name = this.nameOf(d);
    this.lead = { deck: d, load: d.load };
    this.last = { deck: d, name };
    this.waits = NaN;
    if (l && l.name === name) { d.paired = true; return undefined; } // it came back, or it is on two decks
    if (l && show.cur.scene) this.had[l.name] = show.cur.scene.name;
    this.prior = l ? l.name : null;
    return this.hand(a, this.had[name] || this.wants(d));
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
    const mixer = plays.some(function (d) { return d.onAir !== null; });
    for (const d of this.decks) {
      this.run(d, now, a.dt);
      if (plays.indexOf(d) >= 0 && (!mixer || d.onAir === true)) {
        if (d.since !== d.since) d.since = now - this.heardAt < FOUND_SEC ? this.heardAt : now;
        d.onAt = now;
      } else if (now - d.onAt > RELEASE_SEC || d.quiet >= QUIET_SEC) d.since = NaN; // off, or not there any more
    }
    const l = this.last;
    const on = this.decks.filter(function (d) { return d.onAt === now && (d.analysis !== null || now - d.since > PATIENCE_SEC || (l !== null && l.name === 'load ' + d.load)); });
    const free = this.now(a) - this.handedAt >= HAND_OVER_BEATS;
    const led = this.lead && this.lead.deck.load === this.lead.load ? this.lead.deck : null; // its track is still loaded
    if (led) l!.name = this.nameOf(led);
    const gone = !!led && led.since !== led.since;
    const newest = function (x: Deck, y: Deck): number { return y.since - x.since || Number(y.master) - Number(x.master) || x.n - y.n; };
    if (led) {
      const next = on.filter(function (d) { return d !== led && (gone || d.since >= led.since); }).sort(newest)[0];
      if (!next) {
        if (gone && on.indexOf(led) < 0 && plays.indexOf(led) < 0) this.lead = null; // off the air with nobody else on it, a track that plays keeps the lead
      } else if (gone && !free && this.prior === this.nameOf(next)) {
        // A hand-over called off in its first four bars is taken back at once (and once: then the four bars count again)
        const scene = this.take(next, a, show);
        this.prior = null;
        return to(scene);
      } else {
        const s = next.map ? storyAt(next.map, next.analysis!, next.told) : null, l0 = led.map ? storyAt(led.map, led.analysis!, led.told).chapter : null;
        const played = (now - next.since) * next.bpm / 60;
        const ask = (line: boolean): 'line' | 'drop' | null => passes({ mixer, free, out: { chapter: this.ends(led) ? 'outro' : l0, gone },
          in: { chapter: s && s.chapter, beatsIn: s ? s.beatsIn : 0, played, line } });
        const how = ask(this.lined(next, gone ? now - led.onAt : 0));
        if (how) return to(this.take(next, a, show), how === 'drop');
        // A track held in a loop may never come to its line: then after as long as one is away
        if (ask(true)) { if (this.waits !== this.waits) this.waits = this.now(a); else if (this.now(a) - this.waits >= 17) return to(this.take(next, a, show)); } else this.waits = NaN;
      }
      if (!led.paired && led.analysis && free && !gone && this.lined(led, 0) && !/build|drop/.test(storyAt(led.map!, led.analysis, led.told).chapter)) {
        // Its data came late, and the track may have a scene of its own
        const wanted = this.wants(led);
        if (wanted) return to(this.hand(a, wanted));
      }
      return null;
    }
    // Nobody leads: the track that led last, else the newest deck, else the tempo master
    const was = (d: Deck): number => l && l.name === this.nameOf(d) ? 1 : 0;
    const first = on.slice().sort(function (x, y) { return was(y) - was(x) || newest(x, y); })[0];
    if (!first) return null;
    if (was(first)) return to(this.take(first, a, show));
    // After a silence the deck that led is waited for: until it is heard, and until its track is known
    const d = l && l.deck;
    if (d && now - this.heardAt < PATIENCE_SEC && (heard.indexOf(d) < 0 ? now - this.heardAt < FOUND_SEC : !d.analysis && d.onAt === now)) return null;
    return free ? to(this.take(first, a, show)) : null; // nothing on the screen to leave: at once
  }

  /**
   * The deck stands at its four-bar line; or, when the leading one went off `ago` seconds ago (that is only sure after a
   * while: it might have been a cut on the fader), at the first bar line after a four-bar line went by meanwhile.
   */
  private lined(d: Deck, ago: number): boolean {
    if (!d.analysis || !d.analysis.beats || d.analysis.beats.length < 2) return true; // no beat grid: no line to wait for
    const since = sinceLine(d, 16);
    return since < AT_LINE || (since < ago * d.bpm / 60 + AT_LINE && sinceLine(d, 4) < AT_LINE);
  }

  /** The deck's track is in its last chapter, and that is not a drop it is in (a map corrected by hand may have no outro). */
  private ends(d: Deck): boolean {
    if (!d.map) return true;
    const c = d.map.chapters, i = this.chapterAt(d, d.told);
    return i === c.length - 1 && c[i].chapter !== 'build' && c[i].chapter !== 'drop';
  }

  /**
   * Once a frame, after the microphone's update and before the director's: who leads, the hand-over when the lead
   * passes, and the track's own clock written into the frame. Null: nobody does, the microphone tells the story.
   */
  step(a: AudioFrame, show: Show): Lead | null {
    if (!this.checked) this.check(show);
    const now = this.clock(), next = this.choose(now, a, show);
    const d = this.lead ? this.lead.deck : null;
    let lead: Lead | null = null;
    if (d && d.map && d.analysis) {
      // A leading deck that stands still, its story not yet handed over: the beat is the one that is heard
      const heard = d.playing ? d : this.decks.filter(function (x) { return x.onAt === now && x.map !== null; })[0] || d;
      this.byTrack(a, heard, heard.analysis!, storyAt(d.map, d.analysis, d.told));
      lead = { map: d.map, analysis: d.analysis, positionMs: d.told };
    } else this.byEar(a);
    if (next) show.handOver(next.scene, a, next.drop); // on the frame's own beat: only now does it have one
    return lead;
  }

  /** The pairing's scenes, once against those the page has. */
  private check(show: Show): void {
    this.checked = true;
    const known = show.scenes.map(function (x) { return nameKey(x.name); });
    const none = Object.keys(this.pairing).map((id) => this.pairing[id]).filter(function (x) { return known.indexOf(nameKey(x)) < 0; });
    if (none.length) this.wrong.push('pairing.json names no scene of the show: ' + none.join(', '));
  }

  /** The chapters of the track on deck n (none without a map). */
  chapters(n: number): TrackMap['chapters'] {
    const d = this.decks.filter(function (x) { return x.n === n; })[0];
    return d && d.map ? d.map.chapters : [];
  }

  /** For the stats: which deck leads and at what tempo; empty when none does. */
  line(): string {
    const d = this.lead ? this.lead.deck : null;
    return d ? 'deck ' + d.n + (d.map ? '' : ' (no map yet)') + (d.bpm > 0 ? ' at ' + d.bpm.toFixed(2) : '') : '';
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

  /** No deck leads: the frame is the microphone's. After a deck has led only its beats are counted on from there. */
  private byEar(a: AudioFrame): void {
    this.chapter = '';
    this.broke = a.breakdown;
    this.drop = a.dropFlash;
    this.kick = a.kick;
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

  /** A deck leads: the breakdown and the drops are its story's (s); the beat clock, and the levels where no microphone hears, those of the deck that is heard. */
  private byTrack(a: AudioFrame, d: Deck, an: TrackAnalysis, s: Pick<Story, 'chapter' | 'p' | 'beatsIn'>): void {
    const bpm = d.bpm > 0 ? d.bpm : an.bpm;
    const was = this.beat === this.beat ? this.beat : a.beatPos;
    const at = beatAt(an.beats, d.pos);
    const beat = this.follow(d.n + '/' + d.load, at, Math.max(0, a.dt) * bpm / 60, was);
    const k = Math.floor(beat) - Math.round(this.off);
    a.bpm = bpm;
    a.locked = true;
    a.confidence = 1;
    this.stamp(a, beat, was, k - Math.round(phraseFrom(d, at)), inBar(an.beats, k));

    // The chapters decide: a breakdown is one until its drop, and the drop is on its first beat
    const low = s.chapter === 'breakdown' || s.chapter === 'build';
    a.breakdown = low;
    a.onBreakdown = low && !this.broke;
    a.onFalseReturn = false;
    a.onDrop = s.chapter === 'drop' && this.chapter !== 'drop' && s.beatsIn < 1;
    this.broke = low;
    this.chapter = s.chapter;
    this.drop = a.onDrop ? 1 : this.drop * Math.exp(-a.dt / 0.7);
    a.dropFlash = this.drop;

    const w = an.wave, L = d.loud;
    const bass = w && L ? level(w.low, w.perSecond, L.low, d.pos - 1000, d.pos) : 1; // the last second's: a kick's gap is no quiet
    const target = low ? 0.18 : 0.25 + 0.85 * Math.min(1, bass);
    if (this.intensity !== this.intensity) this.intensity = a.intensity;
    this.intensity += ema(a.dt, target > this.intensity ? 0.3 : 1.5) * (target - this.intensity);
    a.intensity = this.intensity;

    if (w && L && !(a.micState === 'live' && a.hasSignal)) this.hear(a, d, w, L);
  }

  /** No microphone hears the room: the levels and the kicks are the waveform's. */
  private hear(a: AudioFrame, d: Deck, w: NonNullable<TrackAnalysis['wave']>, L: Loud): void {
    const from = d.pos - 50;
    a.bass = level(w.low, w.perSecond, L.low, from, d.pos);
    a.mid = level(w.mid, w.perSecond, L.mid, from, d.pos);
    a.high = level(w.high, w.perSecond, L.high, from, d.pos);
    a.level = Math.max(a.bass, a.mid, a.high);
    a.onKick = a.onBeat && !a.breakdown && level(w.low, w.perSecond, L.low, d.pos, d.pos + 80) > 0.55;
    this.kick = a.onKick ? 1 : this.kick * Math.exp(-a.dt * 9);
    a.kick = this.kick;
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

/** One of the helper's own files: what is in it, `none` when it is not there, undefined when it is no JSON. */
function local(url: string, none: unknown): Promise<unknown> {
  return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : null; }).catch(function () { return null; })
    .then(function (text) { try { return text === null ? none : JSON.parse(text); } catch (e) { return undefined; } });
}

/** The pairing and the corrections, as they lie beside the helper now. */
export function readLocal(decks: Decks): Promise<void> {
  return Promise.all([local('/local/pairing.json', {}), local('/local/corrections.json', [])])
    .then(function (r) { decks.setLocal(r[0], r[1]); });
}

/**
 * The deck bridge at `url`, for as long as the page is open: a socket that closes is opened again, and the files
 * beside the helper are read again with it. Until it answers, and whenever it does not, no deck leads.
 */
export function connectDecks(url: string): Decks {
  const decks = new Decks();
  (function open(): void {
    const ws = new WebSocket(url);
    let ready: Promise<void> = Promise.resolve();
    ws.onopen = function () { ready = readLocal(decks); };
    // Nothing is taken in before the two files are: the first track's scene is in one of them
    ws.onmessage = function (e) {
      ready.then(function () { const m = decode(String(e.data)); if (m) decks.receive(m); }).catch(function (x) { console.error(x); });
    };
    ws.onclose = function () { setTimeout(open, RETRY_SEC * 1000); };
  })();
  return decks;
}

/** The page is the deck bridge's own (it serves the built site on this Mac): its decks. Anywhere else there are none. */
export function bridgeUrl(at: { protocol: string; hostname: string; host: string }): string | null {
  return at.protocol === 'http:' && (at.hostname === '127.0.0.1' || at.hostname === 'localhost') ? 'ws://' + at.host + '/deck' : null;
}
