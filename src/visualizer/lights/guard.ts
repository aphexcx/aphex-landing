// The flash limit. When more than a quarter of the rig's light changes sharply, that is a flash (or half of one), and there are at
// most three of those in any second, whatever the language, a scene, a person at the keys or a fault asks for. Nothing goes to the
// lamps but through here, and nothing switches it off.
//
// A quarter of what? Each of these areas has its own account:
//   the stage     by itself, as in a room without a ceiling: whatever hangs over the crowd, the stage's lamps do what they would do without it
//   the ceiling   all of it. It is never sharp by itself: it goes along with a sharp change of the stage, and no further than the stage goes. So the two
//                 together have no more sharp changes than the stage alone, and nobody has to know how bright the one is beside the other
//   the sticks    by the ceiling's rule: sharp only along with the stage, and no further than it goes. The stage plays the same whether they are there or not
//   the ceiling's parts   what one person has over them: the quarter of the ceiling around every zone. The looks light parts of it, a key or a scene comes on
//                 top, and in one part that can be one too many. Then this part alone comes to it slower, and the others go on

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
/** What a step of an area's light is: the last sharp change going on, no sharp one, a new one that may be, or one too many. */
type Step = 'on' | 'calm' | 'begins' | 'no';

/** An area that is held to the limit, and its account. */
class Area {
  /** When each of the last sharp changes began. */
  readonly sharp: number[] = [];
  /** What the lamps showed within the last WINDOW (since the end of the last sharp change). */
  past: Shown[] = [];
  /** The last sharp change, for WINDOW after its end: what it began from, how far it came and when; `on`: every step so far has led further. */
  under: { from: Float32Array; far: number; t: number; on: boolean } | null = null;
  readonly cells: number[];

  /** `share`: how much of the area's light each lamp has. */
  constructor(private share: number[]) { this.cells = share.map(function (_, i) { return i; }).filter(function (i) { return share[i] > 0; }); }

  /** How much of its light is another one in `b` than in `a` (changed(), for its own lamps). */
  apart(a: Float32Array, b: Float32Array): number {
    let sum = 0;
    for (const i of this.cells) sum += this.share[i] * Math.min(1, Math.max(Math.abs(a[3 * i] - b[3 * i]), Math.abs(a[3 * i + 1] - b[3 * i + 1]), Math.abs(a[3 * i + 2] - b[3 * i + 2])));
    return sum;
  }
  /** The largest change to `light` from anything they showed within WINDOW, and from what. */
  most(light: Float32Array): { far: number; from: Float32Array } {
    let far = -1, from = light;
    for (const p of this.past) { const d = this.apart(p.light, light); if (d > far) { far = d; from = p.light; } }
    return { far, from };
  }

  /** A frame begins: what is too long ago is forgotten. `dark`: what they showed before the first one. */
  open(t: number, dark: Float32Array): void {
    if (!this.past.length) this.past.push({ t, light: dark });
    while (this.past.length > 1 && t - this.past[0].t > WINDOW + 1e-6) this.past.shift();
    while (this.sharp.length && t - this.sharp[0] >= SPAN + WINDOW) this.sharp.shift();
    if (this.under && t - this.under.t >= WINDOW) this.under = null;
  }
  judge(light: Float32Array): Step {
    const u = this.under, last = this.past[this.past.length - 1].light;
    // A sharp change goes on only for as long as every frame takes it clearly further. One that stands still, or nearly (the 256 steps of a channel could make
    // that a step back), is over, and what comes after it is another one
    if (u && u.on) { const step = this.apart(last, light); if (step > 0.06 && this.apart(u.from, light) >= u.far + 0.95 * step) return 'on'; }
    if (this.most(light).far <= NEAR) return 'calm';
    return !u && this.sharp.length < MOST ? 'begins' : 'no';
  }
  /** They show `light` now; `step`: what that is ('no': more was wanted, and this is as much of it as is not sharp). */
  close(t: number, light: Float32Array, step: Step): void {
    const u = this.under;
    if (step === 'on') { u!.far = this.apart(u!.from, light); u!.t = t; this.past = []; }
    else if (step === 'begins') { const m = this.most(light); this.sharp.push(t); this.under = { from: m.from, far: m.far, t, on: true }; this.past = []; }
    else if (u) u.on = false;
    this.past.push({ t, light });
  }

  follow(was: Area, as: (light: Float32Array) => Float32Array): void {
    this.sharp.push(...was.sharp);
    this.past = was.past.map(function (p) { return { t: p.t, light: as(p.light) }; });
    if (was.under) this.under = Object.assign({}, was.under, { from: as(was.under.from) });
  }
  /** They show `light` now, and nobody knows what they did just before: as many sharp changes as may be are taken to have been, so that none comes for a second. */
  begin(t: number, light: Float32Array): void {
    this.sharp.splice(0, this.sharp.length, ...new Array(MOST).fill(t));
    this.past = [{ t, light }];
    this.under = null;
  }
}

/** How much of the way from `last` to `to` these lamps can go, 0 to 1, for `ok` to hold. (It holds at 0.) */
function way(cells: number[], last: Float32Array, to: Float32Array, ok: (light: Float32Array) => boolean): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2, at = Float32Array.from(to); go(cells, last, at, k); if (ok(at)) lo = k; else hi = k; }
  return lo;
}
function go(cells: number[], last: Float32Array, light: Float32Array, k: number): void { for (const i of cells) for (let j = 3 * i; j < 3 * i + 3; j++) light[j] = last[j] + (light[j] - last[j]) * k; }

export class Guard {
  private readonly stage: Area;
  /** What goes along with it: the ceiling and the sticks, each of them whole (`wholes` of them), and then the ceiling's parts. */
  private readonly over: Area[];
  private readonly wholes: number;

  /** `shares`: how much of the stage's light each lamp has, and then how much of the light of each area that goes along with it; `parts`: how much of each of the ceiling's parts'. */
  constructor(shares: number[][], parts: number[][] = []) {
    this.stage = new Area(shares[0]);
    this.wholes = shares.length - 1;
    this.over = [...shares.slice(1), ...parts].map(function (s) { return new Area(s); });
  }
  /** When each of the stage's last sharp changes began. */
  get sharp(): number[] { return this.stage.sharp; }

  /**
   * Goes on from another rig's guard; `as`: what that rig showed, on this one's lamps. `from`: for each area that goes along with the stage, which one of that rig's it
   * is, -1 for none of them. Of a new one nobody knows what its lights did just before: for a second they only come to their look.
   */
  follow(was: Guard, as: (light: Float32Array) => Float32Array, from: number[]): void {
    this.stage.follow(was.stage, as);
    const last = was.stage.past[was.stage.past.length - 1];
    this.over.forEach(function (a, i) { if (from[i] >= 0) a.follow(was.over[from[i]], as); else if (last) a.begin(last.t, as(last.light)); });
  }
  /** The lamps show `light` now, and nobody knows what they did just before. */
  begin(t: number, light: Float32Array): void { [this.stage, ...this.over].forEach(function (a) { a.begin(t, light); }); }

  /** What the lamps may show at `t` (seconds) of what is wanted: all of it, or as much of the way there as is not sharp. */
  step(t: number, want: Float32Array): Float32Array {
    const stage = this.stage, out = Float32Array.from(want), dark = new Float32Array(want.length);
    stage.open(t, dark);
    const before = stage.past.slice(), last = before[before.length - 1].light, step = stage.judge(out);
    if (step === 'no') go(stage.cells, last, out, way(stage.cells, last, out, function (l) { return stage.most(l).far <= NEAR; }));
    stage.close(t, out, step);
    if (this.over.length) this.along(t, dark, before, last, out, step === 'on' || step === 'begins');
    return out;
  }

  /** The ceiling's lights and the sticks' of this frame, in `out`: softened as far as they must be. The stage's are settled; `sharp`: they change sharply. */
  private along(t: number, dark: Float32Array, before: Shown[], last: Float32Array, out: Float32Array, sharp: boolean): void {
    const over = this.over, wholes = over.slice(0, this.wholes), stage = this.stage, far = (sharp ? stage.under!.far : NEAR) + 1e-6, pace = sharp ? stage.apart(last, out) + 1e-6 : Infinity;
    const since = before.map(function (p) { return p.light; });
    if (sharp) since.push(stage.under!.from);
    over.forEach(function (a) { a.open(t, dark); });
    const rules = over.map(function (a) { return { cells: a.cells, ok: function (l: Float32Array): boolean { return a.judge(l) !== 'no'; } }; });
    for (const whole of wholes) rules.push({ cells: whole.cells, ok: function (l) { return whole.apart(last, l) <= pace && since.every(function (p) { return whole.apart(p, l) <= far; }); } });
    // Where one of them is broken its own zones go only part of the way, and so do the parts they belong to as well: until all hold. (They do where nothing moves.)
    for (let round = 0; round < rules.length + 4; round++) {
      const broken = rules.filter(function (r) { return !r.ok(out); });
      if (!broken.length) break;
      const k = new Float32Array(out.length / 3).fill(1);
      for (const r of broken) { const w = round < 4 ? way(r.cells, last, out, r.ok) : 0; for (const i of r.cells) k[i] = Math.min(k[i], w); }
      for (const whole of wholes) whole.cells.forEach(function (i) { if (k[i] < 1) go([i], last, out, k[i]); });
    }
    over.forEach(function (a) { a.close(t, out, a.judge(out)); });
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
