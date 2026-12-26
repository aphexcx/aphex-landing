// When the logo goes away in a scene for a while (Dancing Cubes, Sign, Logo Tunnel): a moment in a long chapter, which comes
// only where the chapter is long enough to have the logo back in time. How long that is may turn out otherwise while the
// chapter plays (the decks take over from the microphone, which does not know it at all; a cue goes back a little). So
// whether a moment comes is decided once, as its first beat passes, and kept: none begins late, none breaks off.

/** One such moment. `length`: how long the chapter was taken to be when it was decided: what hangs on that uses this one. */
export class Moment {
  comes = false;
  length = 0;
  private round = NaN;
  private past = false;     // its first beat has passed, and it is decided
  /**
   * One frame. `round`: which one of the chapter's it is. `here`: the beat of the chapter; `first`: the moment's first beat;
   * `length`: the chapter's, as far as it is known now; `fits`: it is long enough. `step`: the beats this frame brought.
   * `placed`: the story is in a new place (another chapter, a jump, a first frame): what belongs there is there, and the
   * scene comes to it at its own glide.
   */
  decide(round: number, here: number, first: number, length: number, fits: boolean, step: number, placed: boolean): void {
    if (placed || round !== this.round) { this.round = round; this.past = false; }
    if (this.past) return;
    this.length = length;
    this.past = here >= first;
    this.comes = this.past && fits && (placed || here - first <= step + 0.25);
  }
}
