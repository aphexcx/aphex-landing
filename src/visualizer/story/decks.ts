// The decks in the page: what the deck bridge says over its socket, turned into the one deck that leads (its track's
// map and the exact position), the moment the lead passes, and the music's clock read off the leading track's own
// beat grid.
//
// The page asks once a frame (Decks.step). While a deck leads, the frame's beat clock, its breakdown and its drops
// are the track's: exact, whatever the room sounds like. With no deck (none found, the cable pulled, a track with no
// beat grid) the frame stays as the microphone made it, and the page goes on by the microphone.
//
// Who leads:
//   a mixer reports   the deck that last came on air and plays. A deck that comes on air later takes the lead at its
//                     own next four-bar line; pulled out again, the lead goes back, and so does the scene
//   no mixer          the deck that plays. The lead passes when it stops, or when a newer deck has played 128 beats
//                     while the leading track is in its last chapter
// At most one hand-over per four bars, whatever the faders do. One called off inside its first four bars (the new track
// pulled out again) is taken back at once: the old scene turns round in its exit.

import { AudioFrame } from '../audio';
import { Story } from '../story';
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
  /** The lead passed: on to the named scene, or with null to the one shown longest ago. */
  handOver(sceneName: string | null, a: AudioFrame): void;
}

/** One frame of the deck socket (the plan's interface C), its arrays decoded. */
export type DeckMessage =
  | { t: 'hello'; v: number; player: number }
  | { t: 'devices'; decks: { n: number; name: string }[]; mixer: boolean }
  | { t: 'track'; deck: number; analysis: TrackAnalysis | null }
  | { t: 'pos'; deck: number; ms: number; bpm: number; playing: boolean; onAir: boolean | null; master: boolean; at: number };

/** A playing deck not heard from for this long is not there (the helper died, the cable is out): seconds. */
export const STALE_SEC = 1.5;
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
/** Decks first heard within this long of a new connection were already playing: none of them is the newer (seconds). */
const FOUND_SEC = 1;
/** How soon a closed socket is tried again (seconds). */
const RETRY_SEC = 1;

interface Deck {
  n: number;
  /** Counts the tracks loaded: a load is one track on one deck, with its data or still without. */
  load: number;
  analysis: TrackAnalysis | null;
  map: TrackMap | null;
  loud: Loud | null;
  /** The scene this load had when the lead left it: where a hand-over called off goes back to. */
  scene: string | null;
  /** The pairing has been asked for this load. */
  paired: boolean;
  // The last position heard, and when (on this page's clock)
  ms: number;
  bpm: number;
  playing: boolean;
  onAir: boolean | null;
  master: boolean;
  got: number;
  /** Where the track is now (ms), run on between messages and smoothed; NaN: never heard. */
  pos: number;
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
  private loads = 0;
  /** The page's clock less the helper's, at its smallest: the least time a message was on its way. */
  private offset = NaN;
  private openedAt = -Infinity;

  /** The deck that leads and its load; kept in `last` when nobody does, so that a track that comes back is known. */
  private lead: { deck: Deck; load: number } | null = null;
  private last: { deck: Deck; load: number; id: string | null } | null = null;
  /** The deck and load that led before the last hand-over. */
  private prior: { deck: Deck; load: number } | null = null;
  /** The beat of the last hand-over, on the page's own beat clock. */
  private handedAt = -Infinity;

  // The page's beat clock while (and after) a deck leads: continuous, never backwards
  private beat = NaN;      // as last published
  private off = 0;         // what is added to the source's own beats
  private src = '';        // the source it was last read from ('' the microphone)
  private srcAt = NaN;     // and where that source stood
  // The frame's state read off the map
  private chapter = '';
  private broke = false;
  private drop = 0;
  private kick = 0;
  private intensity = NaN;

  /** `clock` is the page's, in seconds. */
  constructor(private clock: () => number = function () { return performance.now() / 1000; }) {}

  /** The files that lie beside the helper: which scene a track wants, and the chapters Afik corrected. */
  setLocal(pairing: { [id: string]: string }, corrections: Correction[]): void {
    this.pairing = pairing;
    this.corrections = corrections;
    this.decks.forEach((d) => { this.read(d); });
  }

  /** A new connection: the helper's clock may be another one, and every deck it now names was there before. */
  opened(): void {
    this.offset = NaN;
    this.openedAt = this.clock();
  }

  receive(m: DeckMessage): void {
    const now = this.clock();
    if (m.t === 'devices') {
      // A deck that left the network says nothing more: it stopped
      this.decks.forEach(function (d) { if (!m.decks.some(function (x) { return x.n === d.n; })) d.playing = false; });
      if (!m.mixer) this.decks.forEach(function (d) { d.onAir = null; });
    } else if (m.t === 'track') {
      const d = this.deck(m.deck);
      if (!m.analysis && d.playing) return; // no deck unloads what it plays: a helper that started again and has no data yet
      // The same track again is more of its data; the first data after a load is that load's
      if (d.analysis && (!m.analysis || m.analysis.id !== d.analysis.id)) this.loaded(d);
      d.analysis = m.analysis;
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
    }
  }

  private deck(n: number): Deck {
    let d = this.decks.filter(function (x) { return x.n === n; })[0];
    if (!d) {
      d = { n, load: 0, analysis: null, map: null, loud: null, scene: null, paired: false, ms: 0, bpm: 0, playing: false,
        onAir: null, master: false, got: -Infinity, pos: NaN, since: NaN, onAt: -Infinity };
      this.loaded(d);
      this.decks.push(d);
      this.decks.sort(function (x, y) { return x.n - y.n; });
    }
    return d;
  }

  private loaded(d: Deck): void {
    d.load = ++this.loads;
    d.scene = null;
    d.paired = false;
    d.pos = NaN;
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
    const said = d.ms + Math.min(Math.max(0, now - d.got), STALE_SEC) * v;
    if (!v || !(Math.abs(said - d.pos) < JUMP_MS)) { d.pos = said; return; }
    const next = d.pos + dt * v;
    d.pos = Math.max(d.pos, next + (said - next) * ema(dt, 0.15));
  }

  /** The pairing's scene for the deck's track, null for none (and until its data is here). */
  private wants(d: Deck): string | null {
    if (!d.analysis) return null;
    d.paired = true;
    const id = d.analysis.id, key = Object.keys(this.pairing).filter(function (k) { return sameTrack(k, id); });
    return key.length ? this.pairing[key.indexOf(id) >= 0 ? id : key[0]] : null;
  }

  private onScreen(show: Show): string { return show.cur.scene ? show.cur.scene.name : ''; }

  /** The page's beat, as the last frame had it. */
  private now(a: AudioFrame): number { return this.beat === this.beat ? this.beat : a.beatPos; }

  /** The lead passes to d. With another track the scene does too: the scene to hand over to (null: any), undefined for none. */
  private take(d: Deck, a: AudioFrame, show: Show): string | null | undefined {
    const l = this.last;
    const id = d.analysis ? d.analysis.id : null;
    if (l && l.deck !== d && l.deck.load === l.load) l.deck.scene = this.onScreen(show);
    const same = !!l && ((l.deck === d && l.load === d.load) || (id !== null && l.id !== null && sameTrack(l.id, id))); // it came back, or it is on two decks
    this.prior = this.lead;
    this.lead = { deck: d, load: d.load };
    this.last = { deck: d, load: d.load, id };
    this.handedAt = this.now(a);
    if (same) { d.paired = true; return undefined; }
    const wanted = this.wants(d);
    return d.scene || wanted;
  }

  /** The deck plays, and it is still heard. */
  private plays(d: Deck, now: number): boolean { return d.playing && now - d.got < STALE_SEC; }

  /** Who leads now, by the rules at the top of this file. A hand-over's scene (null: any), undefined for none. */
  private choose(now: number, a: AudioFrame, show: Show): string | null | undefined {
    const mixer = this.decks.some((d) => this.plays(d, now) && d.onAir !== null);
    for (const d of this.decks) {
      this.run(d, now, a.dt);
      if (this.plays(d, now) && (!mixer || d.onAir === true)) {
        if (d.since !== d.since) d.since = now - this.openedAt < FOUND_SEC ? this.openedAt : now;
        d.onAt = now;
      } else if (now - d.onAt > RELEASE_SEC || (d.playing && !this.plays(d, now))) d.since = NaN; // off, or not heard any more
    }
    const on = this.decks.filter(function (d) { return d.onAt === now; });
    const free = this.now(a) - this.handedAt >= HAND_OVER_BEATS;
    const led = this.lead && this.lead.deck.load === this.lead.load ? this.lead.deck : null; // its track is still loaded
    if (led) this.last!.id = led.analysis ? led.analysis.id : null;
    if (led && led.since === led.since) {
      const next = on.filter(function (d) { return d !== led && d.since > led.since; })
        .sort(function (x, y) { return y.since - x.since; })[0];
      const passes = next && (mixer || (this.ending(led) && (now - next.since) * next.bpm / 60 >= BLEND_BEATS));
      if (passes && free && this.atLine(next, 16)) return this.take(next, a, show);
      if (!led.paired && led.analysis && free && this.atLine(led, 16)) {
        // Its data came late, and the track may have a scene of its own
        const wanted = this.wants(led);
        if (wanted) { this.handedAt = this.now(a); return wanted; }
      }
      return undefined;
    }
    // Nobody leads, or the one that did went off: the track that led last, else the newest, else the tempo master
    const l = this.last;
    const to = on.slice().sort(function (x, y) {
      const was = function (d: Deck): number { return l && l.deck === d && l.load === d.load ? 1 : 0; };
      return was(y) - was(x) || y.since - x.since || Number(y.master) - Number(x.master) || x.n - y.n;
    })[0];
    if (!to) {
      if (!led || !this.plays(led, now)) this.lead = null; // off the air with nobody else on it, a track that plays keeps the lead
      return undefined;
    }
    // At once with nothing on the screen to leave, or to take a hand-over back; else on a bar line of the new track
    const back = !free && this.prior !== null && this.prior.deck === to && this.prior.load === to.load;
    if (led && !back && !(free && this.atLine(to, 4))) return undefined;
    const scene = this.take(to, a, show);
    if (back) this.prior = null; // once: from here the four bars count again
    return scene;
  }

  /** The deck stands at a line of `every` beats (a track without a beat grid has none to wait for). */
  private atLine(d: Deck, every: number): boolean {
    return !d.analysis || !d.analysis.beats || d.analysis.beats.length < 2 || sinceLine(d, every) < AT_LINE;
  }

  /** The leading track is in its last chapter (one without a map: nobody knows, so a newer deck need not wait). */
  private ending(d: Deck): boolean {
    if (!d.map) return true;
    const c = d.map.chapters;
    return beatAt(d.analysis!.beats, d.pos) >= c[c.length - 1].fromBeat;
  }

  /**
   * Once a frame, after the microphone's update and before the director's: who leads, the hand-over when the lead
   * passes, and the track's own clock written into the frame. Null: nobody does, the microphone tells the story.
   */
  step(a: AudioFrame, show: Show): Lead | null {
    const scene = this.choose(this.clock(), a, show);
    const d = this.lead ? this.lead.deck : null;
    let lead: Lead | null = null;
    if (d && d.map && d.analysis) {
      this.byTrack(a, d, d.analysis, storyAt(d.map, d.analysis, d.pos));
      lead = { map: d.map, analysis: d.analysis, positionMs: d.pos };
    } else this.byEar(a);
    if (scene !== undefined) show.handOver(scene, a); // on the frame's own beat: only now does it have one
    return lead;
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
    if (src !== this.src || !(Math.abs(at - this.srcAt - step) < 0.1)) this.off = this.beat + step - at;
    this.src = src;
    this.srcAt = at;
    const whole = Math.round(this.off), slide = 0.8 * step;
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

  /** A deck leads: the beat clock, the breakdown, the drops (and the levels, where no microphone hears) are its track's. */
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

/** One of the helper's own files, or `none` when it cannot be read. */
function local<T>(url: string, none: T): Promise<T> {
  return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() as Promise<T> : none; })
    .catch(function () { return none; });
}

/** The pairing and the corrections, as they lie beside the helper now. */
export function readLocal(decks: Decks): Promise<void> {
  return Promise.all([local('/local/pairing.json', {}), local<Correction[]>('/local/corrections.json', [])])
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
    ws.onopen = function () { ready = readLocal(decks).then(function () { decks.opened(); }); };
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
