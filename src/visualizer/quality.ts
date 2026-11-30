// The adaptive render quality: it holds the highest quality step whose frames keep the screen's own rate
// (60 a second at most), and the lowest step when none does; it finds that step again after any change of
// scene or of screen, and stays there.
//
// The screen's rate is found, never assumed. Every frame comes on a refresh of the screen, so every interval
// between frames is a whole number of the screen's periods: the period is the slowest common refresh rate
// whose period divides every interval seen. One interval can deceive (33 ms is one refresh of a 30 Hz
// screen, or two of a 60 Hz one): whenever the screen looks slower than 60 Hz, the page measures every
// step once, from the lowest up (a sweep of three seconds), and reads both the period and the step from
// that table. It sweeps again when the frames stop fitting the period, when a new display comes, when the
// lowest step has lost the pacing for a while (a screen that slowed without telling), and every five
// minutes on a slow screen (one that got faster without telling).

/** The quality steps (a share of the render size, each way). */
export const STEPS = [1, 0.85, 0.72, 0.61, 0.52, 0.44];

const TARGET_MS = 1000 / 60;  // frames are never asked to come faster than 60 a second
/** Refresh rates a screen (or the browser's pace) can have, slowest first. */
const RATES = [24, 25, 30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 165, 240];
const FIT_MS = 1.2;     // an interval within this of a whole number of periods fits the period
const SLOW_MS = 18;     // a screen slower than about 55 Hz is measured before it is believed
const BAD = 1.2;        // a second whose frames came 1.2x the screen's interval or slower: the pacing is lost
const GOOD = 1.08;      // ... 1.08x or faster: the pacing holds
// The mean hides a steady share of late frames: on a paced screen a frame is on time (one period) or late (two),
// so a mean of 1.2 is one frame in five late, and a scene that drops one in ten sits between BAD and GOOD for
// ever. A second is therefore judged by its late frames as well: an audience sees 3 a second at 60 a second as
// stutter, a rare one (a scene's first frame) not.
const LATE_SHARE = 0.05; // a second with this share of late frames or more has lost the pacing, counted against
                         // a full second's frames at least: 3 of 60, 2 of 30; one alone never, beside a hitch too
const HITCH_MS = 250;   // one interval this long among others is a hitch (a shader compiling), not pacing
const MIN_FRAMES = 5;   // a second with fewer frames than this has lost the pacing, whatever they were
const DOWN_AFTER = 2;   // seconds of lost pacing in a row before a step down
const MIN_GAP = 3;      // seconds between steps down
const WAIT0 = 8;        // seconds of held pacing before a step up is tried ...
const WAIT_MAX = 128;   // ... doubling after each failed try, up to this (a new scene starts it small again)
const TRIAL = 4;        // a step up is taken back at once if the pacing is lost within this ...
const KEEP = 30;        // ... and counts as failed if a step down follows within this
const SWEEP_SEC = 0.5;  // how long each step is measured in a sweep
const STUCK0 = 60;      // seconds at the lowest step with the pacing lost before a sweep, doubling ...
const STUCK_MAX = 480;  // ... up to this
const RECHECK = 300;    // a slow screen is measured again this often

/** Whether an interval is a whole number (at least one) of the period. */
function fits(x: number, p: number): boolean {
  return x >= p * 0.95 && Math.abs(x - Math.round(x / p) * p) <= FIT_MS;
}

/**
 * The longest interval still on time on a screen of period p: as many whole periods as the target holds (one at
 * least), and half a period more, so a frame shown a refresh later is never taken for one on time, nor one on
 * time for late (half a period is 2 ms or more at every rate in RATES). A late frame at 60 Hz is 33 ms, at 120 Hz
 * 25 ms, at 75 Hz 26.7 ms: later than 60 a second allows on that screen.
 */
export function lateAfter(p: number): number {
  const target = Math.max(p, TARGET_MS);
  return (Math.max(1, Math.floor(target / p + 0.05)) + 0.5) * p;
}

/**
 * The period a second's frames came on, from the proven one and shares of the second, never from one interval.
 * On a slow screen it is the proven period (a sweep measured it). On a fast screen it is the proven period while
 * its grid holds more than 1 - LATE_SHARE of the second's intervals; else the slowest whole fraction of it, in
 * RATES, whose grid holds that share AND puts at least LATE_SHARE of a full second's frames between the proven
 * grid's whole periods (enough to be a stutter): a 120 Hz screen whose frames take two refreshes is proven as
 * 60 Hz, and when a tenth of them come a refresh late (25 ms) the 120 Hz grid holds them all. Timing noise inside
 * FIT_MS fits every grid, and a frame or two off the grid never move the period (a finer grid needs a stutter's
 * worth of frames between the proven grid's periods); when no grid holds the second it is the proven period, never
 * a raw interval.
 */
export function secondPeriod(intervals: number[], proven: number): number {
  const n = intervals.length;
  if (!(proven <= SLOW_MS) || !n) return proven;
  // On a grid: within FIT_MS of a whole number of periods, either way (fits() also wants 0.95 of a period at least,
  // which would hand a short-jittered frame of the proven grid to every finer one)
  const near = function (x: number, p: number): boolean { return Math.abs(x - Math.max(1, Math.round(x / p)) * p) <= FIT_MS; };
  let held = 0;
  for (const x of intervals) if (near(x, proven)) held++;
  if (held > (1 - LATE_SHARE) * n) return proven;
  const need = LATE_SHARE * Math.max(n, Math.round(1000 / TARGET_MS));
  for (const r of RATES) {
    const p = 1000 / r;
    const k = Math.round(proven / p);
    if (k < 2 || Math.abs(proven - k * p) > 0.01) continue; // a whole fraction of the proven period, finer than it
    let on = 0, between = 0;
    for (const x of intervals) if (near(x, p)) { on++; if (!near(x, proven)) between++; }
    if (on > (1 - LATE_SHARE) * n && between >= need) return p;
  }
  return proven;
}

/** The screen's period: the slowest common rate whose period divides every interval (the fastest interval if none). */
export function screenPeriod(intervals: number[]): number {
  const lo = Math.min.apply(null, intervals);
  for (const r of RATES) {
    const p = 1000 / r;
    if (p <= lo * 1.03 && intervals.every(function (x) { return fits(x, p); })) return p;
  }
  return lo;
}

export class Quality {
  level = 0;
  /** The screen's period (ms); NaN until the first second is seen. */
  period = NaN;
  /** The period has been measured (a fast screen needs no sweep: it is judged against 60 a second). */
  private proven = false;
  /** The step being measured in a sweep (from the lowest up); -1: none. */
  private sweep = -1;
  private table: number[] = [];
  private nextCheck = Infinity;
  private stuckSince = -1;
  private stuckWait = STUCK0;
  private sec: number[] = [];
  private secStart = -1;
  private lastChange = -Infinity;
  private badRun = 0;
  private goodRun = 0;
  private wait = WAIT0;
  private trialEnds = -1;  // a step up on trial until then
  private upAt = -1;       // a step up on probation (for KEEP seconds) since then; -1: none

  get q(): number { return STEPS[this.level]; }
  get measuring(): boolean { return this.sweep >= 0; }

  /** The page moved to another display: its rate is found again, and step-up tries start small. */
  displayChanged(): void {
    this.period = NaN;
    this.proven = false;
    this.sweep = -1;
    this.sec = [];
    this.secStart = -1;
    this.badRun = this.goodRun = 0;
    this.stuckSince = -1;
    this.stuckWait = STUCK0;
    this.nextCheck = Infinity;
    this.wait = WAIT0;     // the last display's back-off says nothing about this one
    this.trialEnds = -1;
    this.upAt = -1;
  }

  /** A new scene: a new cost, so a step up may be tried again soon. */
  sceneChanged(): void {
    this.wait = WAIT0;
    this.stuckWait = STUCK0;
  }

  /** One drawn frame: t the time (s), ms the interval since the one before. True when the quality changed. */
  frame(t: number, ms: number): boolean {
    if (this.secStart < 0 || t - this.secStart > 2) { this.secStart = t; this.sec = []; return false; } // after a gap: start afresh
    if (ms > 0) this.sec.push(ms);
    if (t - this.secStart < (this.sweep >= 0 ? SWEEP_SEC : 1)) return false;
    const d = this.sec;
    this.sec = [];
    this.secStart = t;
    return this.judge(t, d);
  }

  private set(level: number, t: number): boolean {
    const changed = level !== this.level;
    this.level = level;
    this.lastChange = t;
    this.badRun = this.goodRun = 0;
    this.sec = [];
    this.secStart = t;
    return changed;
  }

  private startSweep(t: number): boolean {
    this.sweep = STEPS.length - 1;
    this.table = [];
    this.trialEnds = -1;
    this.upAt = -1;
    return this.set(this.sweep, t);
  }

  private judge(t: number, d: number[]): boolean {
    if (!d.length) return false;
    const steady = d.filter(function (x) { return x < HITCH_MS; });
    const use = steady.length ? steady : d;
    const sorted = use.slice().sort(function (a, b) { return a - b; });
    const m = sorted[Math.floor(sorted.length / 2)];
    const last = STEPS.length - 1;

    // A sweep: measure this step, then the next one up; at the top, read the period and the step from the table
    if (this.sweep >= 0) {
      this.table[this.sweep] = m;
      if (this.sweep > 0) { this.sweep--; return this.set(this.sweep, t); }
      this.sweep = -1;
      const was = this.period;
      this.period = screenPeriod(this.table);
      this.proven = true;
      if (!(Math.abs(this.period - was) < 0.5)) this.wait = WAIT0; // another screen: step-up tries start small again
      this.nextCheck = this.period > SLOW_MS ? t + RECHECK : Infinity;
      const target = Math.max(this.period, TARGET_MS);
      let best = last;
      for (let L = 0; L <= last; L++) if (this.table[L] <= target * GOOD) { best = L; break; }
      return this.set(best, t);
    }

    // The screen: frames that do not fit its period mean another pace (a display, the browser saving energy)
    if (!isFinite(this.period) || !fits(m, this.period)) {
      this.period = screenPeriod([m]);
      this.proven = this.period <= SLOW_MS;
    }
    if (!this.proven || (this.period > SLOW_MS && t >= this.nextCheck)) return this.startSweep(t);

    const target = Math.max(this.period, TARGET_MS);
    const mean = d.length >= MIN_FRAMES ? use.reduce(function (a, b) { return a + b; }, 0) / use.length : Infinity;
    const load = mean / target;
    // Late frames by the period this second came on: the proven one, or on a fast screen a whole fraction of it
    // that holds the second (a 120 Hz screen whose frames take two refreshes is proven as 60 Hz)
    const after = lateAfter(secondPeriod(use, this.period));
    const late = use.filter(function (x) { return x > after; }).length / Math.max(use.length, Math.round(1000 / target));
    this.badRun = load > BAD || late >= LATE_SHARE ? this.badRun + 1 : 0;
    this.goodRun = load <= GOOD && late < LATE_SHARE ? this.goodRun + 1 : 0;

    // At the lowest step with the mean lost for a while: too heavy for any step, or a screen that slowed? (A
    // share of late frames alone is not asked: a screen that slowed makes every frame late, and a sweep reads
    // the median, which a share of late frames under half leaves on time.)
    if (this.level === last && load > BAD) {
      if (this.stuckSince < 0) this.stuckSince = t;
      else if (t - this.stuckSince >= this.stuckWait) {
        this.stuckWait = Math.min(STUCK_MAX, this.stuckWait * 2);
        this.stuckSince = -1;
        return this.startSweep(t);
      }
    } else this.stuckSince = -1;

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
      return this.set(this.level + 1, t);
    }
    if (this.goodRun >= this.wait && this.level > 0) {
      this.trialEnds = t + TRIAL;
      this.upAt = t;
      return this.set(this.level - 1, t);
    }
    return false;
  }
}
