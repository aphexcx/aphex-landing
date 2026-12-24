// The story every show tells across one track, in chapters that follow the music: what a show reads each frame as
// Frame.story, and nothing else decides a chapter.
//
//   intro      the scene comes in and its world begins
//   groove     the kick is in
//   breakdown  the kick and the bass are gone: gentle, floating
//   build      the way up to the drop
//   drop       the first 16 beats from the drop's first beat
//   peak       the groove after a drop: the show at its fullest
//   outro      the track winds down. It can be HELD for minutes: an ending state, never a black screen. Leaving is
//              another thing: the show's exit move (Frame.exit), which can come in any chapter
//
// A show must be able to enter any chapter from any other, at any moment: a deck can jump, a breakdown can come
// twice, a track can have none.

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
  chapter: 'groove', p: 0, beatsIn: 0, beatsLeft: null, toDrop: null, drops: 0, vocal: 0,
  source: 'microphone', entered: false, from: null,
} as Story);
