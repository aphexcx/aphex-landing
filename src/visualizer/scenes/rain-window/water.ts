// The water on the glass, on the CPU: drops that land, meet, grow heavy, let go and run (Water), and the thousands of fine ones
// that only stand there (fineDrops: laid out once, drawn once into a tile).

import { BAR, c01, hash, lerp, POST, WIN } from './contract';
import { HAND_WIDE } from './hand';
import { LEDGES } from './writing';

const DROPS = 1500, WIPES = 8192;
/** The wet places of the glass, coarse: columns and rows, and one's size. */
const WX = 180, WY = 45, WC = 0.1, WR = 0.2;
/** A drop this small stands still again; no drop gets bigger than the other. */
const STOPS = 0.044, MOST = 0.15;

/**
 * The drops: they land, swallow what they touch, and run when they are too heavy: in fits, swerving, along a way that is wet
 * already when there is one, and each leaves a trail of small ones.
 */
export class Water {
  n = 0;
  x = new Float32Array(DROPS); y = new Float32Array(DROPS); r = new Float32Array(DROPS);
  /** How fast it runs down; 0: it sits. The size at which it lets go. How far it has run since it left a bead. */
  v = new Float32Array(DROPS); crit = new Float32Array(DROPS); run = new Float32Array(DROPS); seed = new Float32Array(DROPS);
  /** How fast it goes sideways; how far it is drawn out (0 round to 1); how much it still shakes; how fast it is fed. */
  vx = new Float32Array(DROPS); long = new Float32Array(DROPS); shake = new Float32Array(DROPS); feed = new Float32Array(DROPS);
  /** The wind on it, 0 to 1: out in the storm a gust tears the drops off, down and aside, and the glass is clear for a while. */
  blow = 0;
  /** There is a hand on the glass under the word: none of the word's own drops runs over it, they would wash its fingers away. */
  hand = false;
  /** What was wiped since the last flush: x0, y0, x1, y1, half width, age in seconds. */
  wipes = new Float32Array(WIPES * 6);
  wiped = 0;
  private all = [this.x, this.y, this.r, this.v, this.crit, this.run, this.seed, this.vx, this.long, this.shake, this.feed];
  private head = new Int16Array(40 * 20);
  private next = new Int16Array(DROPS);
  private wet = new Float32Array(WX * WY).fill(-99);   // when each place was last run over
  private now = 0;
  private due = 0;
  private turn = 0;
  private sd = 1;

  rnd(): number { this.sd = (this.sd * 16807) % 2147483647; return this.sd / 2147483647; }

  /** A glass it has rained on for a while already. */
  begin(seed: number): void {
    this.sd = 1 + Math.floor(seed) % 2147483646;
    this.n = 0; this.wiped = 0; this.due = 0; this.now = 0; this.turn = 0; this.blow = 0;
    this.wet.fill(-99);
    const T = 24, dt = 1 / 12;
    for (let t = 0; t < T; t += dt) {
      const from = this.wiped;
      this.step(dt, 0.9, 0.35, 0.4);
      for (let i = from; i < this.wiped; i++) this.wipes[i * 6 + 5] = T - t;
    }
  }

  private cell(x: number, y: number): number {
    const i = Math.max(0, Math.min(39, Math.floor((x + 9) / 0.45))), j = Math.max(0, Math.min(19, Math.floor((y + 4.5) / 0.45)));
    return j * 40 + i;
  }
  private index(): void {
    this.head.fill(-1);
    for (let i = 0; i < this.n; i++) { const c = this.cell(this.x[i], this.y[i]); this.next[i] = this.head[c]; this.head[c] = i; }
  }
  add(x: number, y: number, r: number, crit: number, v = 0): number {
    if (this.n >= DROPS) return -1;                      // (it dries faster than that: see step())
    const i = this.n++;
    for (const a of this.all) a[i] = 0;
    this.x[i] = x; this.y[i] = y; this.r[i] = r; this.v[i] = v; this.crit[i] = crit; this.seed[i] = this.rnd() * 100;
    return i;
  }
  private take(i: number): void {
    const j = --this.n;
    if (i !== j) for (const a of this.all) a[i] = a[j];
  }
  private wipe(x0: number, y0: number, x1: number, y1: number, w: number): void {
    if (this.wiped >= WIPES) return;
    const o = this.wiped++ * 6, q = this.wipes;
    q[o] = x0; q[o + 1] = y0; q[o + 2] = x1; q[o + 3] = y1; q[o + 4] = w; q[o + 5] = 0;
  }
  /** Drop i takes drop k in: their water together, the middle between them; what is left of k goes at the next step. */
  private join(i: number, k: number): void {
    const a = this.r[i] ** 3, b = this.r[k] ** 3, s = b / Math.max(a + b, 1e-9);
    this.x[i] += (this.x[k] - this.x[i]) * s;
    if (this.v[i] === 0) this.y[i] += (this.y[k] - this.y[i]) * s;
    this.r[i] = Math.min(MOST, Math.cbrt(a + b));
    this.shake[i] = Math.min(1, this.shake[i] + 0.25 + 2 * s);
    this.r[k] = 0; this.x[k] = 99;
  }

  /** `rain` drops land, the ones that sit let go above their size (`heavy`: they get bigger first), `dry`: they shrink. */
  step(dt: number, rain: number, heavy: number, dry: number): void {
    const big = lerp(0.086, 0.116, heavy), full = c01((this.n - 900) / 450);
    this.now += dt;
    this.index();
    this.due += dt * rain * 62;
    while (this.due >= 1) {
      this.due -= 1;
      const x = lerp(WIN[0], WIN[1], this.rnd()), y = lerp(WIN[2], WIN[3], this.rnd()), u = this.rnd(), r = (rain < 0.12 ? 0.030 : 0.018) + 0.052 * u * u * u;
      const hit = this.near(x, y, r * 0.35, -1, 0.62);     // (one that lands on another's rim stands beside it: no drop on a window is round)
      if (hit >= 0) { this.r[hit] = Math.min(MOST, Math.cbrt(this.r[hit] ** 3 + r ** 3)); this.shake[hit] = Math.min(1, this.shake[hit] + 0.5); }
      else { const i = this.add(x, y, r, big * lerp(0.75, 1.3, this.rnd())); if (i >= 0) this.shake[i] = 1; }
    }
    // the frame's own water gathers along its upper edge and comes down in long runs
    if (this.rnd() < dt * (0.05 + 0.75 * rain)) {
      const x = lerp(WIN[0], WIN[1], this.rnd()), i = this.add(x, (this.rnd() < 0.3 ? WIN[3] : BAR - 0.15) - 0.05 * this.rnd(), 0.030, lerp(0.074, 0.098, this.rnd()));
      if (i >= 0) this.feed[i] = 0.018;
    }
    for (let i = this.n - 1; i >= 0; i--) {
      let r = this.r[i];
      // the rain that falls on a big one feeds it; the small ones dry, the fuller the glass, the faster
      if (r > 0) r += dt * (this.feed[i] + (r > 0.03 ? 0.0015 * rain : 0) - 0.0026 * dry - (r < 0.05 ? 0.014 * full : 0));
      if (r < 0.011) { this.take(i); continue; }
      this.r[i] = r;
      this.shake[i] *= Math.exp(-dt * 5);
      if (this.v[i] === 0) { this.long[i] *= Math.exp(-dt * 3); if (r > this.crit[i] || (this.blow > 0 && this.rnd() < this.blow * dt * 2.6)) { this.v[i] = 0.05; this.feed[i] = 0; } else continue; }
      this.roll(i, dt);
    }
    // two that have grown into each other are one: a few are looked at in every step
    for (let k = Math.min(this.n, 1 + Math.floor(dt * 1500)); k > 0; k--) {
      const i = this.turn = (this.turn + 1) % Math.max(1, this.n), o = this.r[i] > 0 && this.v[i] === 0 ? this.near(this.x[i], this.y[i], this.r[i] * 0.25, i, 0.4) : -1;
      if (o >= 0 && o < this.n && this.v[o] === 0 && this.r[o] > 0) this.join(this.r[i] > this.r[o] ? i : o, this.r[i] > this.r[o] ? o : i);
    }
  }

  /** The drop whose middle lies within its own radius (times `share`, and `pad`) of here; -1: none. */
  private near(x: number, y: number, pad: number, not: number, share = 0.8): number {
    const c = this.cell(x, y), ci = c % 40, cj = Math.floor(c / 40);
    for (let j = Math.max(0, cj - 1); j <= Math.min(19, cj + 1); j++) for (let i = Math.max(0, ci - 1); i <= Math.min(39, ci + 1); i++) {
      for (let k = this.head[j * 40 + i]; k >= 0; k = this.next[k]) {
        if (k === not || k >= this.n) continue;
        const d = this.r[k] * share + pad, dx = this.x[k] - x, dy = this.y[k] - y;
        if (dx * dx + dy * dy < d * d) return k;
      }
    }
    return -1;
  }
  /** How freshly run over the glass is at column i, row j: 0 to 1. */
  private track(i: number, j: number): number { return i < 0 || j < 0 || i >= WX || j >= WY ? 0 : Math.exp((this.wet[j * WX + i] - this.now) / 9); }

  private roll(i: number, dt: number): void {
    const s = this.seed[i];
    // the glass is not the same everywhere: here it holds a drop, there it lets it go
    const site = hash(Math.floor(this.x[i] * 4) * 3.7 + Math.floor(this.y[i] * 4.5) * 17.3), hold = site < 0.26 ? 0.10 : 0.35 + 1.25 * site;
    const wx = Math.floor((this.x[i] + 9) / WC), wy = Math.floor((this.y[i] + 4.5) / WR) - 1, here = this.track(wx, wy);
    const gust = this.blow * (0.35 + 0.65 * hash(s * 3.1)), want = (0.22 + 34 * Math.max(0, this.r[i] - 0.040)) * Math.min(1.5, hold + 0.7 * here) + 5 * gust;
    this.v[i] += (want - this.v[i]) * Math.min(1, dt * (want > this.v[i] ? 3 : 10));   // it gets going slowly, and stops short
    this.long[i] += (c01(this.v[i] * 0.75 + 0.12) - this.long[i]) * Math.min(1, dt * 5);
    // it swerves, and falls in with a way that is wet already
    const lean = 0.35 * wander(this.y[i] * 1.3 + s * 7) + 1.1 * wander(this.y[i] * 5.5 + s * 31) + 0.35 * (this.track(wx + 1, wy) + 0.5 * this.track(wx + 2, wy) - this.track(wx - 1, wy) - 0.5 * this.track(wx - 2, wy)) * (1 - here);
    this.vx[i] += (this.v[i] * Math.max(-0.7, Math.min(0.7, lean + 1.2 * gust)) - this.vx[i]) * Math.min(1, dt * 7);
    const steps = Math.max(1, Math.min(8, Math.ceil(this.v[i] * dt / (this.r[i] * 0.6)))), h = dt / steps;
    for (let a = 0; a < steps; a++) {
      const x0 = this.x[i], y0 = this.y[i], go = this.v[i] * h, x1 = Math.max(-9, Math.min(9, x0 + this.vx[i] * h)), y1 = y0 - go;
      this.x[i] = x1; this.y[i] = y1;
      // its track is narrower than its head, the narrower the faster it goes, and nowhere as wide as a hand's width further on
      this.wipe(x0, y0 + this.r[i] * 0.4, x1, y1, this.r[i] * (0.60 + 0.55 * wander(y1 * 9 + s * 13) + 0.20 * Math.exp(-3 * this.v[i])));
      const cx = Math.floor((x1 + 9) / WC), cy = Math.floor((y1 + 4.5) / WR);
      if (cx >= 0 && cx < WX && cy >= 0 && cy < WY) this.wet[cy * WX + cx] = this.now;
      // what it touches it swallows: it is drawn over to it, and the heavier, the faster
      for (let tries = 0; tries < 3; tries++) {
        const o = this.near(x1, y1, this.r[i] * 0.8, i);
        if (o < 0 || o >= this.n) break;
        this.join(i, o);
        this.v[i] += 0.12;
      }
      this.run[i] += go;
      const gap = this.r[i] * (0.5 + 4.2 * hash(s + Math.floor(this.y[i] * 5.0)) ** 2);
      if (this.run[i] > gap && gust < 0.1) {
        this.run[i] = 0;
        const u = this.rnd(), b = this.r[i] * (0.13 + 0.42 * u * u * u);
        this.r[i] = Math.cbrt(Math.max(1e-6, this.r[i] ** 3 - 1.3 * b ** 3));
        if (b > 0.011) { const o = this.add(this.x[i] + (this.rnd() - 0.5) * this.r[i] * 0.4, y1 + this.r[i] * (2.0 + 0.8 * this.rnd()), b, 0.13); if (o >= 0) this.shake[o] = 0.6; }
      }
      this.r[i] -= go * 0.0022;                          // and it leaves a wet skin behind
    }
    if (this.x[i] > 8.7 && gust > 0) this.r[i] = 0;
    if (this.r[i] < STOPS && gust < 0.1) { this.v[i] = this.vx[i] = 0; this.crit[i] = STOPS * lerp(1.5, 2.2, this.rnd()); }
    if (this.y[i] < WIN[2] - 0.3) this.r[i] = 0;
  }

  /** A knock on the glass (the kick): some of the drops that nearly run let go. */
  knock(share: number): void {
    for (let i = 0; i < this.n; i++) if (this.v[i] === 0 && this.r[i] > this.crit[i] * 0.72 && this.rnd() < share) this.v[i] = 0.05;
  }
  /** The word drips: a drop hangs at a lower edge of one of its first `strokes` and runs. Before there is one it runs from anywhere. */
  drip(strokes: number): void {
    const from = LEDGES.filter(function (l) { return l[3] < strokes; }), e = from.length ? from[Math.floor(this.rnd() * from.length)] : [-POST, POST, lerp(1, BAR, this.rnd())], x = lerp(e[0], e[1], this.rnd()), y = e[2] - 0.012;
    if (!this.hand || x < HAND_WIDE[0] || x > HAND_WIDE[1]) this.gather([x, y]);
  }
  /** Water runs together at a place of the glass until a drop of it lets go. */
  gather(at: number[]): void {
    const o = this.near(at[0], at[1], 0.03, -1), i = o >= 0 && this.v[o] === 0 ? o : this.add(at[0], at[1], 0.016, 0.060 + 0.030 * this.rnd());
    if (i >= 0) this.feed[i] = 0.022;
  }
}
/** A smooth way to and fro, -0.5 to 0.5. */
function wander(x: number): number { const k = Math.floor(x), f = x - k; return lerp(hash(k), hash(k + 1), f * f * (3 - 2 * f)) - 0.5; }

/**
 * Drops that stand close together on a tile of side 1 (it repeats): x, y, radius, and a number of its own each, big ones first,
 * each where there is room. Radii from `lo` to `hi`, the small ones many more (their number falls with the radius to `steep`).
 */
export function fineDrops(count: number, lo: number, hi: number, steep: number, gap: number, seed: number): number[][] {
  let s = seed;
  const rnd = function (): number { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const N = Math.max(3, Math.floor(1 / (2.2 * hi))), cells: number[][][] = Array.from({ length: N * N }, function () { return []; }), out: number[][] = [];
  const a = Math.pow(hi, -steep), b = Math.pow(lo, -steep);
  for (let i = 0; i < count; i++) {
    const r = Math.pow(a + (i + 0.5) / count * (b - a), -1 / steep);
    for (let tries = 0; tries < 8; tries++) {
      const x = rnd(), y = rnd(), cx = Math.floor(x * N), cy = Math.floor(y * N), near = rnd() < 0.12 ? 0.72 : gap;   // (some have run into each other: those have one number)
      let free = true, own = -1;
      for (let j = -1; j <= 1 && free; j++) for (let k = -1; k <= 1 && free; k++) for (const d of cells[((cy + j + N) % N) * N + (cx + k + N) % N]) {
        let dx = Math.abs(d[0] - x), dy = Math.abs(d[1] - y);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const e = dx * dx + dy * dy, t = (d[2] + r) * (d[2] + r);
        if (e < t * near * near || (own >= 0 && own !== d[3] && e < t * gap * gap)) { free = false; break; }
        if (e < t * gap * gap) own = d[3];
      }
      if (!free) continue;
      const d = [x, y, r, own >= 0 ? own : rnd()];
      cells[cy * N + cx].push(d); out.push(d);
      break;
    }
  }
  return out;
}

