// What has lit the whole sky lately. Every flash of it asks here: the storm's own strikes, those of the first drop and the third, and
// the sun that shines into the lens at the second; and the accent on the line (rain-window.ts, answerFor). It counts in seconds and in beats HEARD: a hot cue sets the music's count back, not this one.

/** Two flashes are never nearer than this (s), and so many beats hold no more than two of them. */
const APART = 1.5, HOLD_TWO = 15.5;
/** How much is left of a drop's own flash that comes sooner than that after another: the bolt is as bright and the word burns, but the sky is not lit whole again. */
export const HELD = 0.27;

export class Flashes {
  private sec = [99, 99];                                  // since the last one, and since the one before it
  private beats = [99, 99];
  tick(dt: number, beats: number): void { for (let i = 0; i < 2; i++) { this.sec[i] = Math.min(99, this.sec[i] + dt); this.beats[i] = Math.min(99, this.beats[i] + beats); } }
  lit(): void { this.sec = [0, this.sec[0]]; this.beats = [0, this.beats[0]]; }
  /**
   * Is there room for one of the storm's own? `ahead`: so many beats on is a drop, as far as the decks know, `per` of them a second:
   * its own flash has the right of way, so what would come close before it stays away too.
   */
  room(ahead: number | null, per: number): boolean {
    return this.sec[0] >= APART && this.beats[1] >= HOLD_TWO && (ahead === null || (ahead >= APART * per && (ahead >= HOLD_TWO || this.beats[0] + ahead >= HOLD_TWO)));
  }
  /**
   * A drop's own flash, and the accent on the line: it always comes, and the storm waits after it. How much of it there is: all; but where the sky was lit a
   * moment ago, HELD (after a hot cue to it or to just before it, or by ear: nobody could know, and what has struck has struck).
   * That one is seen as well, so it counts like any other. It may be the third in sixteen beats: a drop played again is to strike.
   */
  drop(): number { const much = this.sec[0] < APART ? HELD : 1; this.lit(); return much; }
}
