// The story every show tells across one track, in chapters that follow the music: what a show reads each frame as
// Frame.story, and nothing else decides a chapter.
//
//   intro      the scene comes in and its world begins
//   groove     the kick is in
//   breakdown  the kick and the bass are gone: gentle, floating
//   build      the way up to the drop; or, at the end of a groove, a way up that leads to none: the track falls into its
//              breakdown (falls(); only the decks know of it)
//   drop       the first 16 beats from the drop's first beat
//   peak       the groove after a drop: the show at its fullest
//   outro      the track winds down. It can be HELD for minutes: an ending state, never a black screen. Leaving is
//              another thing: the show's exit move (Frame.exit), which can come in any chapter
//
// A show must be able to enter any chapter from any other, at any moment: a deck can jump, a breakdown can come
// twice, a track can have none.

import { AudioFrame } from './audio';

export type Chapter = 'intro' | 'groove' | 'breakdown' | 'build' | 'drop' | 'peak' | 'outro';

/** The chapters in their order: a chapter's index here is what the uniform uChapter carries. */
export const CHAPTERS: readonly Chapter[] = ['intro', 'groove', 'breakdown', 'build', 'drop', 'peak', 'outro'];

export interface Story {
  chapter: Chapter;
  /** 0..1 through this chapter. From the microphone an estimate that never runs backwards. */
  p: number;
  /** Beats since this chapter began (continuous). */
  beatsIn: number;
  /** Beats until it ends; null: not known. */
  beatsLeft: number | null;
  /** Beats until the next drop's first beat; null: not known, or no drop ahead. */
  toDrop: number | null;
  /** Beats until the next breakdown's first beat; null: not known, or a drop comes first, or none is ahead. */
  toBreak: number | null;
  /** Drops this scene has had (0 before the first). */
  drops: number;
  /** How much a voice is sounding, 0..1; 0 when not known. */
  vocal: number;
  source: 'decks' | 'microphone';
  /** True for exactly one frame when the chapter changes, also after a jump. */
  entered: boolean;
  /** The chapter before this one; null on the scene's first frame. */
  from: Chapter | null;
}

/** The story of a show that simply grooves: for a test's frame, and for a frame drawn before the show. */
export const STORY_AT_REST: Readonly<Story> = Object.freeze({
  chapter: 'groove', p: 0, beatsIn: 0, beatsLeft: null, toDrop: null, toBreak: null, drops: 0, vocal: 0,
  source: 'microphone', entered: false, from: null,
} as Story);

/** This build leads to no drop: it is the end of a groove, whose kick goes on in it, and at its end the track falls into a breakdown. False when nobody knows. */
export function falls(s: Pick<Story, 'chapter' | 'toBreak'>): boolean { return s.chapter === 'build' && typeof s.toBreak === 'number'; }
/**
 * The story for a show whose build begins where a breakdown has left it: in the dark, or high over the clouds. A build that falls
 * comes out of a groove, so there it begins `from` of the way up. Every other moment of the story is as it is.
 */
export function midway(s: Readonly<Story>, from: number): Readonly<Story> { return falls(s) ? Object.assign({}, s, { p: from + (1 - from) * s.p }) : s; }

/** The story in a line, for the stats overlay. */
export function storyText(s: Readonly<Story>): string {
  return s.chapter.toUpperCase() + ' ' + Math.round(s.p * 100) + '% · beat ' + (Math.floor(s.beatsIn) + 1) +
    (s.beatsLeft === null ? '' : ' of ' + Math.round(s.beatsIn + s.beatsLeft)) +
    (falls(s) ? ' · breakdown in ' + Math.ceil(s.toBreak!) : s.toDrop === null ? '' : ' · drop in ' + Math.ceil(s.toDrop)) + ' · drops ' + s.drops +
    (s.vocal > 0 ? ' · vocal ' + s.vocal.toFixed(1) : '') + ' · ' + s.source;
}

// ---- The clock: which chapter a show is in, from what the microphone hears --------------------------------------

/** The scene's first beats are its intro (4 bars); from the decks too, when it comes in late in its track's intro or in its groove. */
export const INTRO_BEATS = 16;
/** The drop chapter, from the drop's first beat (4 bars). */
export const DROP_BEATS = 16;
/** From the microphone: the groove after a drop plays this long (32 bars), then the outro. */
export const PEAK_BEATS = 128;
/** From the microphone: the outro before the scene hands over (4 bars). */
export const OUTRO_BEATS = 16;
/** With no breakdown, a scene winds down after this long; so does one breakdown that never ends. */
export const MAX_SCENE_SEC = 300;
/** The kick back in a dip: the groove goes on once it has been back this long (2 bars), on a bar line. */
export const KICK_BACK_BEATS = 8;
/** A breakdown shorter than this (8 bars) was a dip. When the kick comes back after a longer one, or after a build, that is the drop. */
export const DIP_BEATS = 32;
/** The detector's word is a beat or two off at either end of a breakdown. */
const DIP_SLACK = 2;
/**
 * How long after the music's breakdown began the detector says so, in beats (audio.ts: no kick for 1.6 s or 3.5 beats,
 * the first of them the beat after the last kick, then 3 s more). A breakdown's length counts from where it began.
 */
export function noticedLate(bpm: number): number { return Math.max(3.5, 1.6 * bpm / 60) - 1 + 3 * bpm / 60; }
/** From the microphone nobody knows how long a groove or a breakdown lasts: p comes this far (63%) after so many beats. */
const GROOVE_TYPICAL = 64;
const BREAK_TYPICAL = 40;
/** Phrase lines come every 16 beats; one this little early still ends a chapter of whole phrases (a frame's worth, and the clock's own corrections). */
const PHRASE_SLACK = 1;

/** What the clock reads of the sound. `build` is 0 outside a build and rises towards 1 through one. */
type Heard = Pick<AudioFrame, 'time' | 'bpm' | 'beatPos' | 'hasSignal' | 'breakdown' | 'onBar' | 'onPhrase' | 'onDrop' | 'onFalseReturn'> & { build?: number };

/** What a deck's map says of this moment (story/map.ts, storyAt). */
export type Told = Pick<Story, 'chapter' | 'p' | 'beatsIn' | 'beatsLeft' | 'toDrop' | 'toBreak' | 'drops' | 'vocal'>;

/** A chapter under way: the beat it began, and how far it says it is. */
interface Mark { chapter: Chapter; at: number; p: number }

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }

/** One scene's story, from the first frame it is seen. The director keeps one for each show and feeds it every frame. */
export class StoryClock {
  /** The story now: a new object every frame, so a scene may keep the last one. */
  story: Story = Object.assign({}, STORY_AT_REST, { chapter: 'intro' as Chapter });
  /** The scene's story is told (its outro has played to a phrase line): time for the next scene. */
  over = false;
  private m: Mark = { chapter: 'intro', at: 0, p: 0 };
  /** The groove or the peak a breakdown came out of, and the breakdown a build came out of: to go on with. */
  private before: Mark | null = null;
  private calm: Mark | null = null;
  private drops = 0;
  /** The chapter the last drop came into, whichever it was: to go back to when its kick was a lone hit. */
  private undo: Mark | null = null;
  /** The beat the music's breakdown began, whatever chapter the story was in when the detector noticed it (listen). */
  private calmFrom = 0;
  /** A breakdown was heard on the last frame. */
  private wasCalm = false;
  /** It has been seen: the first update() begins the story. */
  begun = false;
  /** The time the scene's five minutes, and those of a breakdown, count from. */
  private since = 0;
  private calmSince = 0;
  /** The beat the kick came back in a breakdown (NaN: it has not). */
  private kickAt = NaN;
  /** From this beat on the microphone tells the story: its own rules count from here when the decks fell silent. */
  private alone = -Infinity;
  /** The decks took over in the middle of a chapter: from the p shown then to 1, as the map goes from its p to 1; and the beats the story was ahead. */
  private join: { p: number; mapP: number; ahead: number; told: Told } | null = null;
  /**
   * How the scene's intro and its track's are apart; null: they are not, and the map speaks.
   *   own    the decks brought it in when its track's intro had begun, or was over: it has one of its own all the same, from the beat `at`
   *   past   the microphone led it out of its intro, and the track is still in its own: it grooves on
   * `told`: how far into its intro the track was a frame ago.
   */
  private apart: { how: 'own'; at: number; told: number } | { how: 'past'; told: number } | null = null;
  /** The last beat heard: the story's beats never run backwards when the beat clock is corrected. */
  private beat = 0;

  /** One frame of the show on screen: from the decks what their map says (`told`), else from the microphone. */
  update(a: Heard, told: Told | null = null): Story {
    if (told) return this.follow(a, told);
    if (this.begun && this.story.source === 'decks') this.goOn(a);
    const last = this.story;
    const first = !this.begun;
    if (first) {
      this.begun = true;
      this.beat = a.beatPos;
      this.since = a.time;
      this.m = { chapter: 'intro', at: a.beatPos, p: 0 };
    }
    this.beat = a.onDrop ? a.beatPos : Math.max(this.beat, a.beatPos); // a drop puts the beat clock on its downbeat
    this.listen(a);
    this.wasCalm = a.breakdown;
    const m = this.m;
    const inside = Math.max(0, this.beat - m.at);
    m.p = Math.max(m.p, this.reach(m.chapter, inside, a.build || 0));
    const len = m.chapter === 'intro' ? INTRO_BEATS : m.chapter === 'drop' ? DROP_BEATS : m.chapter === 'outro' ? OUTRO_BEATS : 0;
    const entered = first || m.chapter !== last.chapter;
    this.story = {
      chapter: m.chapter, p: m.p, beatsIn: inside, beatsLeft: len ? Math.max(0, len - inside) : null, toDrop: null, toBreak: null,
      drops: this.drops, vocal: 0, source: 'microphone', entered, from: first ? null : entered ? last.chapter : last.from,
    };
    return this.story;
  }

  /** The decks tell the story: where the map says, but a scene that was under way is not thrown back as they take over. */
  private follow(a: Heard, told: Told): Story {
    const last = this.story;
    const first = !this.begun;
    this.beat = a.beatPos;
    if (first) {
      this.begun = true;
      if (told.chapter === 'groove' || (told.chapter === 'intro' && told.beatsIn >= 1)) this.apart = { how: 'own', at: this.beat, told: told.beatsIn };
    } else if (last.source === 'microphone') { // it has told the story meanwhile, and may have led the scene out of its intro
      if (last.chapter !== 'intro') this.apart = told.chapter === 'intro' ? { how: 'past', told: told.beatsIn } : null;
      this.join = told.chapter === last.chapter ? { p: last.p, mapP: told.p, ahead: Math.max(0, last.beatsIn - told.beatsIn), told } : null;
    }
    this.over = false;
    let s: Told = told;
    const o = this.apart, till = o && o.how === 'own' ? this.opening(o, told) : null;
    if (o && o.how === 'own' && till !== null) {
      const inside = this.beat - o.at;
      s = Object.assign({}, told, { chapter: 'intro', p: Math.max(first ? 0 : last.p, clamp01(inside / Math.max(0.01, till - o.at))), beatsIn: inside, beatsLeft: Math.max(0, till - this.beat) });
      this.join = null;
    } else if (o && o.how === 'past' && told.chapter === 'intro') {
      const inside = last.chapter === 'groove' ? last.beatsIn + Math.max(0, told.beatsIn - o.told) : 0;
      o.told = told.beatsIn;
      s = Object.assign({}, told, { chapter: 'groove', beatsLeft: null, beatsIn: inside, p: Math.max(last.chapter === 'groove' ? last.p : 0, this.reach('groove', inside, 0)) });
    } else {
      this.apart = null;
      if (o && o.how === 'past') { // the map's own groove: the one shown goes on into it
        this.join = told.chapter === last.chapter ? { p: last.p, mapP: told.p, ahead: Math.max(0, last.beatsIn - told.beatsIn), told } : null;
      }
      const j = this.join;
      // it holds while the deck simply plays on; another chapter, or a jump back, and the map alone speaks
      if (j && (told.chapter !== j.told.chapter || told.p < j.told.p || told.beatsIn < j.told.beatsIn)) this.join = null;
      else if (j) {
        j.told = told;
        s = Object.assign({}, told, { p: clamp01(j.p + (1 - j.p) * (j.mapP < 1 ? (told.p - j.mapP) / (1 - j.mapP) : 1)), beatsIn: told.beatsIn + j.ahead });
      }
    }
    const entered = first || s.chapter !== last.chapter;
    this.story = Object.assign({ source: 'decks' as const, entered, from: first ? null : entered ? last.chapter : last.from }, s);
    return this.story;
  }

  /**
   * The beat the scene's own intro ends on; null: it is over. That lasts as long as its track's, and 16 beats at the least, also over the
   * groove's line; but no other line waits for it: where the groove has not even a bar more than that, it is what is left to the groove's
   * end. Both from where the deck is now: a cue forward brings the line nearer.
   * Once it is over, or the deck goes back or elsewhere, it does not come again.
   */
  private opening(o: { at: number; told: number }, told: Told): number | null {
    const line = told.beatsLeft === null ? Infinity : this.beat + told.beatsLeft, least = o.at + INTRO_BEATS;
    if (told.chapter === 'intro' && told.beatsIn >= o.told - 0.5) { o.told = told.beatsIn; return Math.max(least, line); }
    if (told.chapter !== 'groove') return null;
    o.told = -1;
    const till = line < least + 4 ? line : least;
    return this.beat < till ? till : null;
  }

  /** The decks fell silent: the microphone goes on in the chapter they were in (a build that falls is a groove to the ear: its kick is no drop). */
  private goOn(a: Heard): void {
    const s = this.story;
    this.beat = this.alone = a.beatPos;
    this.m = falls(s) ? { chapter: s.drops > 0 ? 'peak' : 'groove', at: a.beatPos, p: 0 } : { chapter: s.chapter, at: a.beatPos - s.beatsIn, p: s.p };
    this.before = this.calm = this.undo = this.join = null;
    this.wasCalm = false;
    if (this.apart && this.apart.how === 'past') this.apart = null;
    this.kickAt = NaN;
    this.drops = s.drops;
    this.since = this.calmSince = a.time;
    this.calmFrom = this.m.at; // the map knows where it began
  }

  /** One frame of a show that is leaving: its last chapter runs on, whatever the music does now (`beats` of it). */
  coast(beats: number): Story {
    const s = this.story;
    this.story = Object.assign({}, s, {
      entered: false,
      beatsIn: s.beatsIn + beats,
      p: s.beatsLeft ? clamp01(s.p + (1 - s.p) * Math.min(1, beats / s.beatsLeft)) : s.p,
      beatsLeft: s.beatsLeft === null ? null : Math.max(0, s.beatsLeft - beats),
    });
    return this.story;
  }

  /** The story from its beginning, for a scene that stays although its story is told (it is locked, or the only one). */
  again(a: Heard): void {
    this.over = false;
    this.drops = 0;
    this.before = this.calm = this.undo = this.apart = null;
    this.kickAt = NaN;
    this.since = a.time;
    this.begin('intro', a.beatPos);
  }

  /** A key brought the scene back while it was leaving: it gets its time anew, and an outro is taken back. */
  stay(a: Heard): void {
    this.over = false;
    this.since = a.time;
    if (this.m.chapter === 'outro') this.begin(this.drops > 0 ? 'peak' : 'groove', a.beatPos);
  }

  private begin(chapter: Chapter, at: number): void {
    this.m = { chapter, at, p: 0 };
  }

  /** How far through a chapter `inside` beats are: exact where the clock decides the length, else an estimate. */
  private reach(c: Chapter, inside: number, build: number): number {
    if (c === 'intro') return clamp01(inside / INTRO_BEATS);
    if (c === 'drop') return clamp01(inside / DROP_BEATS);
    if (c === 'peak') return clamp01(inside / PEAK_BEATS);
    if (c === 'outro') return clamp01(inside / OUTRO_BEATS);
    if (c === 'build') return clamp01(build);
    return 1 - Math.exp(-inside / (c === 'breakdown' ? BREAK_TYPICAL : GROOVE_TYPICAL));
  }

  /** The rules: from the chapter under way and what is heard now to the chapter of this frame. */
  private listen(a: Heard): void {
    const beat = this.beat;
    if (a.onDrop) { this.drop(); return; } // always, from any chapter
    if (a.onFalseReturn && this.m.chapter === 'drop' && this.undo) { // a lone hit was taken for it: it never was one,
      this.drops--;                                                  // and the breakdown never ended
      this.m = this.undo;
      this.undo = null;
      this.wasCalm = true;
    }
    // A breakdown is noticed: its length counts from here, in any chapter. One that is under way keeps its beginning
    if (a.breakdown && !this.wasCalm && this.m.chapter !== 'breakdown' && this.m.chapter !== 'build') this.calmFrom = beat - noticedLate(a.bpm);
    // The chapters with a length of their own end on their own beat, not on the frame that finds it out
    // (unless the decks were in a chapter longer than the microphone gives it: then now)
    const end = this.m.at + (this.m.chapter === 'intro' ? INTRO_BEATS : this.m.chapter === 'drop' ? DROP_BEATS : Infinity);
    if (beat >= end) this.begin(this.m.chapter === 'intro' ? 'groove' : 'peak', Math.max(end, this.alone));

    const m = this.m;
    const building = a.breakdown && (a.build || 0) > 0;
    if (m.chapter === 'intro') {
      if (building) this.rise(a); // a breakdown waits for the intro to end; a build does not wait: a drop is near
    } else if (m.chapter === 'groove' || m.chapter === 'peak' || m.chapter === 'drop') {
      if (a.breakdown) {
        this.before = m.chapter === 'drop' ? null : m;
        this.kickAt = NaN;
        this.calmDown(a);
        if (building) this.rise(a);
      } else if (a.onPhrase && (m.chapter === 'peak' ? beat - Math.max(m.at, this.alone) >= PEAK_BEATS - PHRASE_SLACK : m.chapter === 'groove' && a.time - this.since >= MAX_SCENE_SEC)) {
        this.begin('outro', beat);
      }
    } else if (m.chapter === 'breakdown' || m.chapter === 'build') {
      this.float(a, building);
    } else if (a.breakdown && !this.wasCalm) { // the track was not over: its next breakdown, and the story goes on
      this.over = false;
      this.calmDown(a);
    } else if (a.onPhrase && beat - Math.max(m.at, this.alone) >= OUTRO_BEATS - PHRASE_SLACK) {
      this.over = true;
    }
  }

  /** In a breakdown or a build, with no drop on this frame. */
  private float(a: Heard, building: boolean): void {
    const beat = this.beat;
    if (building) { this.kickAt = NaN; if (this.m.chapter === 'breakdown') this.rise(a); return; }
    if (a.breakdown || !a.hasSignal) { // (nothing heard at all: it floats on)
      this.kickAt = NaN;
      // the build was none: the breakdown goes on where it was
      if (this.m.chapter === 'build') { if (this.calm) this.m = this.calm; else this.begin('breakdown', beat); this.calm = null; }
      if (a.onPhrase && a.time - this.calmSince >= MAX_SCENE_SEC) this.begin('outro', beat);
      return;
    }
    // The kick is back. The detector leaves many a real drop without its event (a kick whose bass comes late it only
    // counts): after a build, or a breakdown of 8 bars, that is the drop. After a dip, the groove goes on once the kick
    // has stayed two bars
    if (!(this.kickAt <= beat)) this.kickAt = beat;
    if (this.m.chapter === 'build' || this.kickAt - this.calmFrom >= DIP_BEATS - DIP_SLACK) { this.drop(); return; }
    if (beat - this.kickAt < KICK_BACK_BEATS || !a.onBar) return;
    if (this.before) this.m = this.before;
    else this.begin(this.drops > 0 ? 'peak' : 'groove', beat);
    this.before = this.calm = null;
    this.kickAt = NaN;
  }

  private drop(): void {
    this.undo = this.m.chapter === 'build' && this.calm ? this.calm : this.m;
    this.drops++;
    this.over = false;
    this.before = this.calm = null;
    this.kickAt = NaN;
    this.begin('drop', this.beat);
  }

  private calmDown(a: Heard): void {
    this.calmSince = a.time;
    this.begin('breakdown', this.beat);
  }

  private rise(a: Heard): void {
    if (this.m.chapter === 'breakdown') this.calm = this.m;
    else this.calmSince = a.time;
    this.begin('build', this.beat);
  }
}
