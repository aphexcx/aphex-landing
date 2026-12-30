// The flash limit. When more than a quarter of the rig's light changes sharply, that is a flash (or half of one), and there are at
// most three of those in any second, whatever the language, a scene, a person at the keys or a fault asks for. Nothing goes to the
// lamps but through here, and nothing switches it off.
//
// Jumps are for HITS: frames in which the lamps may do anything. There are at most three in any LONG (a second, and what a change can take to show). In
// every other frame the stage's light as a whole, and every single zone of an LED ceiling, stay within a quarter of all that they showed in the last tenth of a
// second, back to the last hit. A hit is spent where the look of the stage jumps; the ceiling goes along with it and has none of its own.
//
// So ANY set of the ceiling's zones, however it is cut, and the stage, and both together, have at most three sharp changes in any second. The light of a
// set is the mean of its zones'. Between two frames with no hit between them none of these is another one by more than a quarter: nor is the mean. So a sharp
// change has a hit in it, no two have the same one, and four of them in a second would need four hits.
//
// And that is so for what the bridge sends the lamps, not only for what the page works out. The bridge has a clock of its own and sends the newest frame it
// has: it may show one of these twice, or leave one out. A frame it shows at one moment has not been replaced yet by then: so whatever it sends within a tenth
// of a second after that comes here no later than a tenth after the frame was REPLACED (and WAY, for the time that messages take). As long as that each of
// them counts, whatever the bridge's pace and wherever its beats lie between ours. The one a page was at when it stood still counts for the same reason.

/** The share of the rig's light that may change within WINDOW without being called sharp. */
export const SHARP = 0.25;
/** As far as the lamps may go without a hit: a little less, for what the 256 steps of a channel add. */
const NEAR = SHARP - 0.01;
/** Seconds: a change that takes longer than this is no sharp one. */
export const WINDOW = 0.1;
/** So many sharp changes at the most in any SPAN of seconds. */
export const MOST = 3;
export const SPAN = 1;
/** Seconds: by how much one frame can take longer than another from here to the bridge. */
const WAY = 0.02;
/** No more hits than MOST in so many seconds. */
export const LONG = SPAN + WINDOW + WAY;
/** The change that counts as a sharp one: with a hair for the arithmetic. */
const COUNTS = SHARP + 1e-3;

/**
 * How much of the light is another one in `b` than in `a` (red, green, blue for each lamp): 1 is all of it, from nothing to full or from one colour to
 * another. `shares`: how much of an area's light each lamp has; of several areas the one of which most has changed counts.
 */
export function changed(a: ArrayLike<number>, b: ArrayLike<number>, shares: number[][]): number {
  let far = 0;
  for (const share of shares) {
    let sum = 0;
    for (let i = 0; i < share.length; i++) {
      if (!share[i]) continue;
      const most = Math.max(Math.abs(a[3 * i] - b[3 * i]), Math.abs(a[3 * i + 1] - b[3 * i + 1]), Math.abs(a[3 * i + 2] - b[3 * i + 2]));
      sum += share[i] * Math.min(1, most);
    }
    far = Math.max(far, sum);
  }
  return far;
}

/** The same change goes on: it stood `was` from where it began and stands `now`, and all of its last step (or nearly) led further away. */
function goesOn(was: number, now: number, step: number): boolean { return now > was + 1e-4 && now >= was + 0.8 * step; }

/** What the lamps may have shown: the stage's as `seen`, the ceiling's by channel; until when. */
interface Shown { until: number; light: Float32Array; line: Float32Array }

export class Guard {
  /** When the last hits were. */
  readonly hits: number[] = [];
  /** What may have been shown within the last tenth of a second, since the last hit; the newest one last. */
  private shown: Shown[] = [];
  /** What was let through last, and what was wanted then. */
  private last: Float32Array | null = null;
  private wanted: Float32Array | null = null;
  /** Channels (from 0) that were a zone's until the last ceiling file, and what is still on them. */
  leaving: Array<[number, number]> = [];
  /** The first lamp of the ceiling. */
  private readonly first: number;

  /**
   * `share`: how much of the stage's light each lamp has. `zones`: the first channel of each zone of the ceiling; they are the last lamps, and have none of
   * the stage's. `seen`: what lamps show that are sent this light, in the steps of their channels.
   */
  constructor(private share: number[], private zones: number[] = [], private seen: (light: Float32Array) => Float32Array = function (l) { return Float32Array.from(l); }) { this.first = share.length - zones.length; }

  /** Goes on from another rig's guard, or another ceiling's; `as`: what that rig showed, on this one's lamps. (The ceiling's channels are the same ones, whatever hangs on them.) */
  follow(was: Guard, as: (light: Float32Array) => Float32Array): void {
    this.hits.push(...was.hits);
    this.shown = was.shown.map(function (p) { return { until: p.until, light: as(p.light), line: p.line }; });
    this.last = was.last && as(was.last); this.wanted = was.wanted && as(was.wanted);
  }
  /** The lamps show `light` now, and nobody knows what they did just before: as many hits as may be are taken to have been, so that none comes for a second. */
  begin(t: number, light: Float32Array): void {
    this.hits.splice(0, this.hits.length, ...new Array(MOST).fill(t));
    this.shown = [{ until: Infinity, light, line: this.line(light) }];
    this.last = this.wanted = light;
  }

  /**
   * What the lamps may show at `t` (seconds) of what is wanted: all of it, or as much of the way there as is not sharp. `due`: seconds until the next hit that
   * the look has for itself (null: none is known). That one comes first: a beat or a key before it that would leave none for it comes without a jump.
   */
  step(t: number, want: Float32Array, due: number | null = null): Float32Array {
    const dark = new Float32Array(want.length), last = this.last || dark, wanted = this.wanted || dark, hits = this.hits, seen = this.seen;
    if (!this.shown.length) this.shown.push({ until: t, light: dark, line: new Float32Array(512) }); // (at first they are dark)
    this.shown[this.shown.length - 1].until = t;
    this.shown = this.shown.filter(function (p) { return t - p.until <= WINDOW + WAY; });
    while (hits.length && t - hits[0] >= LONG) hits.shift();
    const out = Float32Array.from(want), room = hits.length < MOST && (due === null || due >= LONG || hits.filter(function (h) { return t + due - h < LONG; }).length + 1 < MOST);
    this.wanted = want;
    // (By the stage's look alone, also where its lamps are there already, from a flash just before: whatever hangs over the crowd, the stage has the same hits)
    if (room && this.apart(wanted, want) > NEAR) { hits.push(t); this.shown = []; }
    else {
      if (this.far(seen(want)) > NEAR) {
        // As far of the way as is no sharp change. (To stay where it is never is one)
        let lo = 0, hi = 1, best = last;
        for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2, at = last.map(function (v, j) { return v + (want[j] - v) * k; }); if (this.far(seen(at)) <= NEAR) { lo = k; best = at; } else hi = k; }
        out.set(best.subarray(0, 3 * this.first));
      }
      this.over(out);
    }
    const line = this.line(out), newest = this.shown[this.shown.length - 1];
    this.leaving = [];
    if (newest) this.leave(line, newest.line);
    this.shown.push({ until: Infinity, light: seen(out), line });
    return this.last = out;
  }

  private apart(a: Float32Array, b: Float32Array): number { return changed(a, b, [this.share]); }
  /** The largest change of the stage from anything it may have shown. */
  private far(light: Float32Array): number { return Math.max(0, ...this.shown.map((p) => this.apart(p.light, light))); }

  /** What the zones have of `light`, on their channels. */
  private line(light: Float32Array): Float32Array {
    const l = new Float32Array(512);
    this.zones.forEach((address, k) => { for (let j = 0; j < 3; j++) l[address - 1 + j] = light[3 * (this.first + k) + j]; });
    return l;
  }
  /** How much of its way from the last frame to `to` a channel may go. */
  private way(c: number, to: number): number {
    const now = this.shown[this.shown.length - 1].line[c], way = to - now;
    let k = 1;
    if (way) for (const p of this.shown) if (Math.abs(to - p.line[c]) > NEAR) k = Math.min(k, Math.max(0, NEAR + (way > 0 ? p.line[c] - now : now - p.line[c])) / Math.abs(way));
    return k;
  }
  /** The zones' part of a frame with no hit, in `out`: all three colours of a zone go as far as each other, so it keeps its hue. */
  private over(out: Float32Array): void {
    const now = this.shown[this.shown.length - 1].line;
    this.zones.forEach((a, z) => {
      const i = 3 * (this.first + z), k = Math.min(this.way(a - 1, out[i]), this.way(a, out[i + 1]), this.way(a + 1, out[i + 2]));
      for (let j = 0; j < 3; j++) out[i + j] = now[a - 1 + j] + (out[i + j] - now[a - 1 + j]) * k;
    });
  }
  /** Channels that no zone has any more go out by the same rule. */
  private leave(line: Float32Array, now: Float32Array): void {
    const zones = this.zones;
    now.forEach((v, c) => {
      if (v <= 0.002 || zones.some(function (a) { return c >= a - 1 && c < a + 2; })) return;
      line[c] = v * (1 - this.way(c, 0));
      if (line[c] > 0.002) this.leaving.push([c, line[c]]);
    });
  }
}

/** Counts the sharp changes in what was sent, after the fact and by itself: all of them, and the most in any second (for the tests, and for the numbers of a whole track). */
export function countSharp(frames: Array<{ t: number; light: ArrayLike<number> }>, shares: number[][]): { all: number; most: number } {
  const at: number[] = [];
  let from = 0; // where the last one ended: nothing before that belongs to the next
  for (let n = 1; n < frames.length; n++) {
    let k = n, far = 0;
    for (let m = n - 1; m >= from && frames[n].t - frames[m].t <= WINDOW + 1e-6; m--) { const d = changed(frames[m].light, frames[n].light, shares); if (d > far) { far = d; k = m; } }
    if (far <= COUNTS) continue;
    at.push(frames[n].t);
    while (n + 1 < frames.length) {
      const d = changed(frames[k].light, frames[n + 1].light, shares);
      if (!goesOn(far, d, changed(frames[n].light, frames[n + 1].light, shares))) break;
      far = d; n++;
    }
    from = n;
  }
  let most = 0;
  at.forEach(function (t, i) { let n = 1; while (i + n < at.length && at[i + n] - t < SPAN - 1e-6) n++; most = Math.max(most, n); });
  return { all: at.length, most };
}
