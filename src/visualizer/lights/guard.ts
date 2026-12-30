// The flash limit. When more than a quarter of the rig's light changes sharply, that is a flash (or half of one), and there are at
// most three of those in any second, whatever the language, a scene, a person at the keys or a fault asks for. Nothing goes to the
// lamps but through here, and nothing switches it off.
//
// The stage is counted as a whole, by the same count that the tests make after the fact, on the very bytes that are sent: a fourth one within a second is
// what does not happen. It is settled first, and plays the same with a ceiling and without one.
//
// The LED ceiling is over people: each of them sees another part of it. So for ANY set of its zones there are at most three in a second, however the set
// is cut, and that is so by how it is made:
//   - in any second (and a tenth) it has at most three hits: frames in which its zones may jump. They are for a change of the whole ceiling, and only in
//     a frame in which a sharp change of the stage begins
//   - in every other frame every single zone stays within a quarter of its light of all that it has shown in the last tenth of a second, back to the last hit
// The light of a set is the mean of its zones'. Between two frames with no hit between them none of these has changed by more than a quarter: nor has the
// mean. So a sharp change of any set has a hit in it, no two have the same one, and four of them in a second would need four hits.

/** The share of the rig's light that may change within WINDOW without being called sharp. */
export const SHARP = 0.25;
/** As far as what is held back may go: a little less, for what the 256 steps of a channel add. */
const NEAR = SHARP - 0.01;
/** Seconds: a change that takes longer than this is no sharp one. */
export const WINDOW = 0.1;
/** So many sharp changes at the most in any SPAN of seconds. */
export const MOST = 3;
export const SPAN = 1;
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

type Shown = { t: number; light: Float32Array };

/** Tells the sharp changes of the stage as they come: countSharp(), frame by frame. */
class Tally {
  /** When each of them within the last SPAN began. */
  readonly at: number[] = [];
  /** What was shown within the last WINDOW, since the end of the last one. */
  private since: Shown[] = [];
  /** The last frame belonged to one: from what it goes, and how far it has come. */
  private on: { from: Float32Array; far: number } | null = null;
  private t = 0;

  constructor(private share: number[]) {}

  /** A frame begins; `dark`: what was shown before the first one. */
  open(t: number, dark: Float32Array): void {
    this.t = t;
    if (!this.since.length) this.since.push({ t, light: dark });
    while (this.since.length > 1 && t - this.since[0].t > WINDOW + 1e-6) this.since.shift();
    while (this.at.length && t - this.at[0] >= SPAN - 1e-6) this.at.shift();
  }
  private apart(a: Float32Array, b: Float32Array): number { return changed(a, b, [this.share]); }
  /** The largest change to `light` from anything shown within WINDOW, and from what. */
  most(light: Float32Array): { far: number; from: Float32Array } {
    let far = 0, from = light;
    for (let i = this.since.length - 1; i >= 0; i--) { const p = this.since[i], d = this.t - p.t <= WINDOW + 1e-6 ? this.apart(p.light, light) : 0; if (d > far) { far = d; from = p.light; } }
    return { far, from };
  }
  /** What a frame that shows `light` would be: the last sharp change going on, the beginning of a new one, or neither. */
  judge(light: Float32Array): 'on' | 'begins' | 'calm' {
    if (this.on && goesOn(this.on.far, this.apart(this.on.from, light), this.apart(this.since[this.since.length - 1].light, light))) return 'on';
    return this.most(light).far > COUNTS ? 'begins' : 'calm';
  }
  /** It shows `light`. True when that is the beginning of a sharp change. */
  close(light: Float32Array): boolean {
    const what = this.judge(light);
    if (what === 'on') this.on!.far = this.apart(this.on!.from, light);
    else if (what === 'begins') { this.at.push(this.t); this.on = this.most(light); }
    else this.on = null;
    if (what !== 'calm') this.since = [];
    this.since.push({ t: this.t, light });
    return what === 'begins';
  }

  follow(was: Tally, as: (light: Float32Array) => Float32Array): void {
    this.at.push(...was.at);
    this.since = was.since.map(function (p) { return { t: p.t, light: as(p.light) }; });
    this.on = was.on && { from: as(was.on.from), far: was.on.far };
  }
  begin(t: number, light: Float32Array): void {
    this.at.splice(0, this.at.length, ...new Array(MOST).fill(t));
    this.since = [{ t, light }];
    this.on = null;
  }
}

export class Guard {
  private readonly stage: Tally;
  /** When the ceiling's last hits were; and what was on the line's channels within the last WINDOW, since the last of them. By channel: another map of the ceiling changes nothing in it. */
  private hits: number[] = [];
  private lines: Shown[] = [];
  /** Channels (from 0) that were a zone's until the last ceiling file, and what is still on them. */
  leaving: Array<[number, number]> = [];
  /** What was let through last. */
  private last: Float32Array | null = null;
  /** The first lamp of the ceiling. */
  private readonly first: number;

  /**
   * `share`: how much of the stage's light each lamp has. `zones`: the first channel of each zone of the ceiling; they are the last lamps, and have none of
   * the stage's. `seen`: what lamps show that are sent this light, in the steps of their channels.
   */
  constructor(share: number[], private zones: number[] = [], private seen: (light: Float32Array) => Float32Array = function (l) { return Float32Array.from(l); }) {
    this.stage = new Tally(share);
    this.first = share.length - zones.length;
  }
  /** When each of the stage's last sharp changes began. */
  get sharp(): number[] { return this.stage.at; }

  /** Goes on from another rig's guard, or another ceiling's; `as`: what that rig showed, on this one's lamps. */
  follow(was: Guard, as: (light: Float32Array) => Float32Array): void {
    this.stage.follow(was.stage, as);
    this.hits = was.hits.slice(); this.lines = was.lines.slice();
    this.last = was.last && as(was.last);
  }
  /** The lamps show `light` now, and nobody knows what they did just before: as many sharp changes as may be are taken to have been, so that none comes for a second. */
  begin(t: number, light: Float32Array): void {
    this.stage.begin(t, light); this.last = light;
    this.hits = new Array(MOST).fill(t); this.lines = [{ t, light: this.line(light) }];
  }

  /** What the lamps may show at `t` (seconds) of what is wanted: all of it, or as much of the way there as is not sharp. */
  step(t: number, want: Float32Array): Float32Array {
    const stage = this.stage, seen = this.seen, first = this.first, last = this.last || new Float32Array(want.length);
    let out = Float32Array.from(want);
    stage.open(t, new Float32Array(want.length));
    if (stage.at.length >= MOST && stage.judge(seen(out)) === 'begins') {
      // As far of the way as is well under a sharp change; where there is no such way it stays where it is, and that is never the beginning of one
      let lo = 0, hi = 1, best = last;
      for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2, at = last.map(function (v, j) { return v + (want[j] - v) * k; }); if (stage.most(seen(at)).far <= NEAR) { lo = k; best = at; } else hi = k; }
      out = Float32Array.from(best);
      out.set(want.subarray(3 * first), 3 * first);
    }
    this.over(t, out, stage.close(seen(out)));
    return this.last = out;
  }

  /** What the zones have of `light`, on their channels. */
  private line(light: Float32Array): Float32Array {
    const l = new Float32Array(512);
    this.zones.forEach((address, k) => { for (let j = 0; j < 3; j++) l[address - 1 + j] = light[3 * (this.first + k) + j]; });
    return l;
  }
  /** The ceiling's part of a frame, in `out`. `begins`: a sharp change of the stage begins with it. */
  private over(t: number, out: Float32Array, begins: boolean): void {
    if (!this.lines.length) this.lines.push({ t, light: new Float32Array(512) });
    while (this.lines.length > 1 && t - this.lines[0].t > WINDOW + 1e-6) this.lines.shift();
    while (this.hits.length && t - this.hits[0] >= SPAN + WINDOW + 1e-3) this.hits.shift();
    const lines = this.lines, last = lines[lines.length - 1].light, want = this.line(out), n = this.zones.length;
    const whole = Math.max(...lines.map((p) => this.zones.reduce(function (s, a) { return s + Math.max(Math.abs(want[a - 1] - p.light[a - 1]), Math.abs(want[a] - p.light[a]), Math.abs(want[a + 1] - p.light[a + 1])) / n; }, 0)));
    if (whole > NEAR && begins && this.hits.length < MOST) { this.hits.push(t); this.lines = []; }
    else {
      /** How much of its way from the last frame a channel may go. */
      const room = function (c: number): number {
        const way = want[c] - last[c]; let k = 1;
        if (way) for (const p of lines) if (Math.abs(want[c] - p.light[c]) > NEAR) k = Math.min(k, Math.max(0, NEAR + (way > 0 ? p.light[c] - last[c] : last[c] - p.light[c])) / Math.abs(way));
        return k;
      };
      const had = new Set<number>();
      this.zones.forEach((a, z) => { // (all three colours of a zone as far as each other: it keeps its hue)
        const k = Math.min(room(a - 1), room(a), room(a + 1));
        for (let j = 0; j < 3; j++) { const c = a - 1 + j; had.add(c); want[c] = last[c] + (want[c] - last[c]) * k; out[3 * (this.first + z) + j] = want[c]; }
      });
      last.forEach(function (v, c) { if (v > 0 && !had.has(c)) want[c] = v * (1 - room(c)); }); // (no zone has it any more: it goes out)
    }
    this.lines.push({ t, light: want });
    this.leaving = []; const zones = this.zones;
    want.forEach((v, c) => { if (v > 0.002 && !zones.some(function (a) { return c >= a - 1 && c < a + 2; })) this.leaving.push([c, v]); });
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
