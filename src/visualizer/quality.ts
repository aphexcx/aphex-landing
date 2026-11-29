// The adaptive render quality. It steps down when the frames lose their pacing and back up when a step
// up keeps it, in both directions, and settles: a step up that fails doubles the wait before the next.
//
// The pacing is judged against 60 frames a second, or against the cadence the display (or the browser)
// holds the frames to when that is slower: a 30 Hz screen, a browser saving energy. That cadence is
// found, never assumed: when two steps down in a row do not make the frames come any faster, they are
// held to a cadence, not slowed by the work; the steps are given back and the cadence is learnt. It is
// let go as soon as the frames come clearly faster than it.

/** The quality steps (a share of the render size, each way). */
export const STEPS = [1, 0.85, 0.72, 0.61, 0.52, 0.44];

const TARGET_MS = 1000 / 60; // frames are never asked to come faster than 60 a second
const BAD = 1.2;       // a second whose frames came 1.2x the target or slower: the pacing is lost
const GOOD = 1.08;     // ... 1.08x or faster: the pacing holds
const HITCH_MS = 250;  // one interval this long among others is a hitch (a shader compiling), not pacing
const MIN_FRAMES = 5;  // a second with fewer frames than this has lost the pacing, whatever they were
const DOWN_AFTER = 2;  // seconds of lost pacing in a row before a step down
const MIN_GAP = 3;     // seconds between steps down
const WAIT0 = 8;       // seconds of held pacing before a step up is tried ...
const WAIT_MAX = 128;  // ... doubling after each failed try, up to this
const TRIAL = 4;       // a step up is taken back at once if the pacing is lost within this ...
const KEEP = 30;       // ... and counts as failed if a step down follows within this
const SAME = 0.9;      // frames after a step down that come no faster than this share of before: held, not slowed

export class Quality {
  level = 0;
  /** The fastest steady interval seen since the display last changed (ms): for the stats. */
  period = Infinity;
  /** The cadence the frames are held to (ms), when slower than the target; 0: none found. */
  cap = 0;
  private sec: number[] = [];
  private secStart = -1;
  private lastChange = -Infinity;
  private badRun = 0;
  private goodRun = 0;
  private wait = WAIT0;
  private trialEnds = -1;      // a step up on trial until then
  private upAt = -1;           // a step up on probation (for KEEP seconds) since then; -1: none
  private downRun = 0;         // steps down in a row whose frames came no faster
  private downFrom = 0;        // the level before them
  private before = 0;          // the frames' p10 before them
  private judgeDown = false;   // the next second tells whether the last step down made them faster

  get q(): number { return STEPS[this.level]; }

  /** The page moved to another display: what was learnt about the last one goes. */
  displayChanged(): void {
    this.period = Infinity;
    this.cap = 0;
    this.sec = [];
    this.secStart = -1;
    this.badRun = this.goodRun = 0;
    this.downRun = 0;
    this.judgeDown = false;
  }

  /** One drawn frame: t the time (s), ms the interval since the one before. True when the quality changed. */
  frame(t: number, ms: number): boolean {
    if (this.secStart < 0 || t - this.secStart > 2) { this.secStart = t; this.sec = []; return false; } // after a gap: start afresh
    if (ms > 0) this.sec.push(ms);
    if (t - this.secStart < 1) return false;
    const d = this.sec;
    this.sec = [];
    this.secStart = t;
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
    const steady = d.filter(function (x) { return x < HITCH_MS; });
    const use = steady.length ? steady : d;
    const sorted = use.slice().sort(function (a, b) { return a - b; });
    const p10 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.1)] : Infinity;
    this.period = Math.min(this.period, p10);
    if (this.cap && p10 < this.cap * 0.75) this.cap = 0; // the frames come faster again
    const mean = d.length >= MIN_FRAMES ? use.reduce(function (a, b) { return a + b; }, 0) / use.length : Infinity;
    const load = mean / Math.max(TARGET_MS, this.cap);
    this.badRun = load > BAD ? this.badRun + 1 : 0;
    this.goodRun = load <= GOOD ? this.goodRun + 1 : 0;
    if (this.goodRun > 0) this.downRun = 0; // the pacing holds: no run of steps down is under way
    const last = STEPS.length - 1;

    // Did the last step down make the frames come faster? Twice not: they are held to a cadence
    if (this.judgeDown) {
      this.judgeDown = false;
      if (p10 >= this.before * SAME) {
        if (this.downRun >= 2) {
          this.cap = p10;
          this.downRun = 0;
          this.trialEnds = -1;
          return this.set(this.downFrom, t);
        }
      } else this.downRun = 0;
    }
    // A step up on trial: taken back at its first lost second
    if (this.trialEnds >= 0) {
      if (this.badRun > 0) {
        this.trialEnds = -1;
        this.wait = Math.min(WAIT_MAX, this.wait * 2);
        this.upAt = -1;
        return this.set(this.level + 1, t);
      }
      if (t >= this.trialEnds) this.trialEnds = -1;
      return false;
    }
    // A step up that has held for KEEP seconds is kept for good: the wait starts small again
    if (this.upAt >= 0 && t - this.upAt >= KEEP) { this.upAt = -1; this.wait = WAIT0; }
    if (this.badRun >= DOWN_AFTER && this.level < last && t - this.lastChange >= MIN_GAP) {
      if (this.upAt >= 0) { this.wait = Math.min(WAIT_MAX, this.wait * 2); this.upAt = -1; } // the step up failed late
      if (this.downRun === 0) { this.downFrom = this.level; this.before = p10; }
      this.downRun++;
      this.judgeDown = true;
      return this.set(this.level + 1, t);
    }
    if (this.goodRun >= this.wait && this.level > 0) {
      this.trialEnds = t + TRIAL;
      this.upAt = t;
      this.downRun = 0;
      return this.set(this.level - 1, t);
    }
    return false;
  }
}
