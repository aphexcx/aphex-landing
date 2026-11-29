// The adaptive render quality. It steps down when frames miss the display's cadence and back up when a
// step up keeps it, in both directions, and settles: a step up that fails doubles the wait before the next.

/** The quality steps (a share of the render size, each way). */
export const STEPS = [1, 0.85, 0.72, 0.61, 0.52, 0.44];

/** Frames are judged against the display's cadence, but never asked to come faster than 60 a second. */
const FLOOR_MS = 1000 / 60;
/** A cadence slower than this (about 55 Hz) may be the display's or a machine that never kept up: it is probed. */
const SLOW_MS = 18;
const BAD = 1.2;       // a second whose frames came 1.2x the cadence or slower: the pacing is lost
const GOOD = 1.08;     // ... 1.08x or faster: the pacing holds
const HITCH_MS = 250;  // one interval this long is a hitch (a shader compiling, the tab coming back), not pacing
const DOWN_AFTER = 2;  // seconds of lost pacing in a row before a step down
const MIN_GAP = 3;     // seconds between steps down
const WAIT0 = 8;       // seconds of held pacing before a step up is tried ...
const WAIT_MAX = 128;  // ... doubling after each failed try, up to this
const TRIAL = 4;       // seconds a step up (or a probe) lasts before it is judged

export class Quality {
  level = 0;
  /** The display's cadence in ms: the fastest steady interval seen since the display last changed. */
  period = Infinity;
  private sec: number[] = [];
  private secStart = -1;
  private lastChange = -Infinity;
  private badRun = 0;
  private goodRun = 0;
  private wait = WAIT0;
  private trialEnds = -1;  // a step up on trial until then
  private probeEnds = -1;  // a probe of a slow cadence (the lowest step for a moment) until then
  private probeFrom = 0;
  private probed = false;

  get q(): number { return STEPS[this.level]; }

  /** The window moved, changed size or ratio, or went in or out of fullscreen: learn the cadence again. */
  displayChanged(): void {
    this.period = Infinity;
    this.sec = [];
    this.secStart = -1;
    this.badRun = this.goodRun = 0;
    this.probed = false;
    this.trialEnds = -1;
    if (this.probeEnds >= 0) { this.level = this.probeFrom; this.probeEnds = -1; }
  }

  /** One drawn frame: t the time (s), ms the interval since the one before. True when the quality changed. */
  frame(t: number, ms: number): boolean {
    if (this.secStart < 0) this.secStart = t;
    if (ms > 0 && ms < HITCH_MS) this.sec.push(ms);
    if (t - this.secStart < 1) return false;
    const d = this.sec;
    this.sec = [];
    this.secStart = t;
    if (d.length < 5) return false;
    return this.judge(t, d);
  }

  private set(level: number, t: number): true {
    this.level = level;
    this.lastChange = t;
    this.badRun = this.goodRun = 0;
    this.sec = [];
    this.secStart = t;
    return true;
  }

  private judge(t: number, d: number[]): boolean {
    const sorted = d.slice().sort(function (a, b) { return a - b; });
    this.period = Math.min(this.period, sorted[Math.floor((sorted.length - 1) * 0.1)]);
    const mean = d.reduce(function (a, b) { return a + b; }, 0) / d.length;
    const load = mean / Math.max(this.period, FLOOR_MS);
    this.badRun = load > BAD ? this.badRun + 1 : 0;
    this.goodRun = load <= GOOD ? this.goodRun + 1 : 0;
    const last = STEPS.length - 1;

    // A probe only measures: it learns whether the frames can come faster, then gives the quality back
    if (this.probeEnds >= 0) {
      if (t < this.probeEnds) return false;
      this.probeEnds = -1;
      return this.set(this.probeFrom, t);
    }
    // A step up on trial: taken back at its first lost second, kept once it has held
    if (this.trialEnds >= 0) {
      if (this.badRun > 0) {
        this.trialEnds = -1;
        this.wait = Math.min(WAIT_MAX, this.wait * 2);
        return this.set(this.level + 1, t);
      }
      if (t >= this.trialEnds) { this.trialEnds = -1; this.wait = WAIT0; }
      return false;
    }
    // Every frame on a slow cadence since the display changed: the display's, or a machine that never kept up?
    if (!this.probed && this.period >= SLOW_MS && this.level < last) {
      this.probed = true;
      this.probeFrom = this.level;
      this.probeEnds = t + TRIAL;
      return this.set(last, t);
    }
    if (this.badRun >= DOWN_AFTER && this.level < last && t - this.lastChange >= MIN_GAP) return this.set(this.level + 1, t);
    if (this.goodRun >= this.wait && this.level > 0) {
      this.trialEnds = t + TRIAL;
      return this.set(this.level - 1, t);
    }
    return false;
  }
}
