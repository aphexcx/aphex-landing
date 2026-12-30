// The flash limit. When more than a quarter of the rig's light changes sharply, that is a flash (or half of one), and there are at
// most three of those in any second, whatever the language, a scene, a person at the keys or a fault asks for. Nothing goes to the
// lamps but through here, and nothing switches it off.
//
// A quarter of what? With an LED ceiling: of the stage's light OR of the ceiling's, whichever changes more. No weighing of the one against the other is
// as strict as that (a mean of two shares is never over the larger one), so nobody has to know how bright the ceiling is beside the stage; and a stage
// that flashes alone is held to the same limit as in a room without a ceiling. (What one person has over them is a part of the ceiling. Only the
// ceiling's own looks light parts of it, and they keep to the same three for any quarter of it by how they are made: ceiling.ts, and its test.)

/** The share of the rig's light that may change within WINDOW without being called sharp. */
export const SHARP = 0.25;
/** What the guard itself takes for sharp: a little less, for what the 256 steps of a channel add. */
const NEAR = SHARP - 0.01;
/** Seconds: a change that takes longer than this is no sharp one. */
export const WINDOW = 0.1;
/** So many sharp changes at the most in any SPAN of seconds. */
export const MOST = 3;
export const SPAN = 1;

/**
 * How much of the light is another one in `b` than in `a` (red, green, blue for each lamp): 1 is all of it, from nothing to full or from one colour to
 * another. `shares`: how much of the stage's light each lamp has, and of the ceiling's; the one of which more has changed counts.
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

export class Guard {
  /** When each of the last sharp changes began. */
  readonly sharp: number[] = [];
  /** What the lamps showed within the last WINDOW (since the end of the last sharp change). */
  private past: Array<{ t: number; light: Float32Array }> = [];
  /** The last sharp change, for WINDOW after its end: what it began from, how far it came and when; `on`: every step so far has led further. */
  private under: { from: Float32Array; far: number; t: number; on: boolean } | null = null;

  constructor(private shares: number[][]) {}

  /** Goes on from another rig's guard; `as`: what that rig showed, on this one's lamps. */
  follow(was: Guard, as: (light: Float32Array) => Float32Array): void {
    this.sharp.push(...was.sharp);
    this.past = was.past.map(function (p) { return { t: p.t, light: as(p.light) }; });
  }

  /** The lamps show `light` now, and nobody knows what they did just before: as many sharp changes as may be are taken to have been, so that none comes for a second. */
  begin(t: number, light: Float32Array): void {
    this.sharp.splice(0, this.sharp.length, ...new Array(MOST).fill(t));
    this.past = [{ t, light }];
    this.under = null;
  }

  /** What the lamps may show at `t` (seconds) of what is wanted: all of it, or as much of the way there as is not sharp. */
  step(t: number, want: Float32Array): Float32Array {
    const shares = this.shares;
    if (!this.past.length) this.past.push({ t, light: new Float32Array(want.length) }); // (at first they are dark)
    const last = this.past[this.past.length - 1].light;
    while (this.past.length > 1 && t - this.past[0].t > WINDOW + 1e-6) this.past.shift();
    if (this.under && t - this.under.t >= WINDOW) this.under = null;
    const under = this.under, far = under ? changed(under.from, want, shares) : 0, most = this.most(want);
    let out = Float32Array.from(want);
    if (under && under.on && goesOn(under.far, far, changed(last, want, shares))) {
      under.far = far; under.t = t;
      this.past = [];
    } else if (most.far <= NEAR) {
      if (under && changed(last, want, shares) > 1e-4) under.on = false;
    } else {
      if (under) under.on = false;
      while (this.sharp.length && t - this.sharp[0] >= SPAN + WINDOW) this.sharp.shift();
      if (!under && this.sharp.length < MOST) {
        this.sharp.push(t);
        this.under = { from: most.from, far: most.far, t, on: true };
        this.past = [];
      } else out = this.part(last, want);
    }
    this.past.push({ t, light: out });
    return out;
  }

  /** The largest change to `light` from anything they showed within WINDOW, and from what. */
  private most(light: Float32Array): { far: number; from: Float32Array } {
    let far = -1, from = light;
    for (const p of this.past) { const d = changed(p.light, light, this.shares); if (d > far) { far = d; from = p.light; } }
    return { far, from };
  }

  /** As far from `last` to `want` as stays under SHARP. */
  private part(last: Float32Array, want: Float32Array): Float32Array {
    let lo = 0, hi = 1, out = last;
    for (let i = 0; i < 9; i++) {
      const k = (lo + hi) / 2, at = last.map(function (v, j) { return v + (want[j] - v) * k; });
      if (this.most(at).far <= NEAR) { lo = k; out = at; } else hi = k;
    }
    return Float32Array.from(out);
  }
}

/** Counts the sharp changes in what was sent, after the fact and by itself: all of them, and the most in any second (for the tests, and for the numbers of a whole track). */
export function countSharp(frames: Array<{ t: number; light: ArrayLike<number> }>, shares: number[][]): { all: number; most: number } {
  const at: number[] = [];
  let from = 0; // where the last one ended: nothing before that belongs to the next
  for (let n = 1; n < frames.length; n++) {
    let k = n, far = 0;
    for (let m = n - 1; m >= from && frames[n].t - frames[m].t <= WINDOW + 1e-6; m--) { const d = changed(frames[m].light, frames[n].light, shares); if (d > far) { far = d; k = m; } }
    if (far <= SHARP + 1e-3) continue;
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
