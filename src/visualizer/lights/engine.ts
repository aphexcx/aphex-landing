// The light engine: forty times a second, from the story, the beat and the scene's colours to the 512 values of the DMX line.
//
//   the language's look of the moment (language.ts), told ahead by the time light takes to the lamps
//   > the scene's own words (accents.ts) > a person's hand (hold, flash, master, blackout) > the flash limit (guard.ts) > bytes (plot.ts)
//
// A chapter's look comes in over the beats of COME; a drop's at once. The heads are slow: they are only ever sent where they can get
// to (PACE), and one that has far to go is dimmed on its way.

import { Zone } from '../../rig/ceiling';
import { Rig } from '../../rig/rig';
import { Strikes } from '../accent';
import { Colors } from '../scene';
import { Chapter, falls, Story } from '../story';
import { Between, LINE_BEATS } from '../story/lines';
import { Accents, full, Where } from './accents';
import { Guard } from './guard';
import { Look, lookOf, noLook, restLook, struck } from './language';
import { add, aim, Cell, Plot, plotOf, Rgb, shown, standing, Turn, Vec, write } from './plot';
import { Now } from './shapes';

/** Frames a second. */
export const RATE = 40;
/** The fastest a head is sent, degrees a second in pan and in tilt. (Nobody has measured these: small, geared for looks.) */
export const PACE = 90;
/** Beats over which a chapter's look takes over from the one before (0: with its first beat, which is the one that counts). */
const COME: { [c in Chapter]: number } = { intro: 8, groove: 0, breakdown: 6, build: 4, drop: 0, peak: 0, outro: 8 };
/** And that of the breakdown a build has fallen into. */
const FALL = 2;
/** Seconds the lamps take from where the bridge has them to the look, whenever the sending begins (begin()). */
export const GLIDE = 1;
/** The master level goes in steps of this. */
export const STEP = 0.1;

/** What the page tells it of the moment; `between`: where the music is between its lines; `old`: seconds since the page's frame that said it (its beat has gone on since). */
export interface Moment { story: Readonly<Story>; beatPos: number; bar: number; bpm: number; energy: number; colors: Colors; between: Between | null; old?: number }

/** The keys at the Mac. */
export type Key = 'blackout' | 'hold' | 'up' | 'down' | 'flash' | 'flash-end';

/**
 * The moment `beats` on: what is sent now is seen then. A drop that the decks have announced comes that much sooner. (`called`: it was announced and
 * then did not come, a loop held before it: from then on the story's own word is waited for.)
 */
export function ahead(m: Moment, beats: number, called = false, hit: Now['hit'] = null): Now {
  const s = m.story, w = m.between, drops = s.toDrop !== null && s.toDrop <= beats && !called;
  const on = s.beatsLeft === null ? beats : Math.min(beats, Math.max(0, s.beatsLeft - 0.01)); // (no other chapter is told ahead: this one does not begin its next figure)
  // The chapter's count goes from a bar line of the music's clock: it says which bar this is, and never where in the beat
  const began = drops ? m.beatPos + s.toDrop! : m.beatPos - s.beatsIn, line = m.beatPos - m.bar, first = line + 4 * Math.round((began - line) / 4);
  return {
    chapter: drops ? 'drop' : s.chapter, p: drops ? 0 : s.p, beatsIn: drops ? beats - s.toDrop! : s.beatsIn + on, count: m.beatPos + (drops ? beats : on) - first,
    ends: s.beatsLeft === null || drops ? null : Math.max(0, s.beatsLeft - beats), toDrop: s.toDrop === null || drops ? null : Math.max(0, s.toDrop - beats), falls: falls(s), drops: s.drops + (drops ? 1 : 0), hit: drops ? null : hit, toLine: w && (w.left > beats ? w.left - beats : LINE_BEATS),
    beat: m.beatPos + beats, bar: (m.bar + beats) % 4, energy: Math.min(1, Math.max(0, m.energy)), a: full(m.colors.a), b: tint(m.colors.b), c: tint(m.colors.c),
  };
}

/** One of the scene's two colours for the lamps: most of the white in it is taken out. On a screen a grey blue is a colour; from white LEDs it is office light, and white is what the hits are made of. */
function tint(c: { r: number; g: number; b: number }): Rgb {
  const [r, g, b] = full(c), w = 0.7 * Math.min(r, g, b);
  return w < 0.69 ? full([r - w, g - w, b - w]) : [r, g, b];
}

const WHERE: { [kind in Cell['kind']]: Where } = { bar: 'bars', head: 'heads', big: 'big', zone: 'ceiling' };
function is(c: Cell, where: Where): boolean { return where === 'all' || where === WHERE[c.kind]; }
function smooth(x: number): number { x = x > 0 ? (x < 1 ? x : 1) : 0; return x * x * (3 - 2 * x); }

export class Engine {
  readonly plot: Plot;
  /** What is sent. */
  readonly frame = new Uint8Array(512);
  blackout = false;
  hold = false;
  master = 1;
  private flashing = false;
  readonly guard: Guard;
  /** For the numbers: the moments a lit head was more than 20 degrees from where the look had it, and all moments. */
  readonly seen = { ticks: 0, late: 0 };

  private look: Look;
  private from: Float32Array;      // the light the last chapter ended in
  private shown: Float32Array;     // the language's light as last worked out, the fade between chapters in it
  private turns: Array<Turn | null>;
  private speed: Turn[];
  private chapter: Chapter | null = null;
  private since = 0;               // beats since that chapter's look began to come in
  private over = 0;                // and how many it takes
  private falls = false;           // that chapter is a build that falls into a breakdown
  private lastBeat = NaN;
  private foretold = 0;            // seconds since a drop was told ahead of the story (0: none is)
  private called = false;          // and it did not come: a loop held before it
  private strikes = new Strikes(); // the lines' accents
  private now: Now | null = null;  // the moment last worked out
  private start: { light: Float32Array; t: number } | null = null; // where the lamps stood when the sending began, and when that was
  private made: Float32Array;      // the look with the scenes' words in it: what `hold` keeps

  constructor(rig: Rig, zones: Zone[] = [], level?: number) {
    const plot = this.plot = plotOf(rig, zones, level), n = plot.cells.length;
    this.guard = new Guard(plot.shares, plot.parts);
    this.look = noLook(plot);
    this.from = new Float32Array(3 * n);
    this.shown = new Float32Array(3 * n);
    this.made = new Float32Array(3 * n);
    this.turns = rig.fixtures.map(function (f) { return f.kind === 'head' ? { pan: 0, tilt: 0 } : null; });
    this.speed = rig.fixtures.map(function () { return { pan: 0, tilt: 0 }; });
  }

  key(k: Key): void {
    if (k === 'blackout') this.blackout = !this.blackout;
    else if (k === 'hold') this.hold = !this.hold;
    else if (k === 'flash') this.flashing = true;
    else if (k === 'flash-end') this.flashing = false;
    else this.master = Math.min(1, Math.max(0, Math.round((this.master + (k === 'up' ? STEP : -STEP)) * 100) / 100));
  }

  /** Goes on where another rig's engine stood: he has saved the rig, or mapped more of the ceiling, while the show runs, and the room must not see it. */
  follow(was: Engine): void {
    const mine = this.plot, its = was.plot, same = function (c: Cell): number { return its.cells.findIndex(function (d) { return d.kind === c.kind && d.id === c.id; }); };
    this.master = was.master; this.blackout = was.blackout; this.hold = was.hold; this.flashing = was.flashing;
    this.chapter = was.chapter; this.falls = was.falls; this.since = was.since; this.over = was.over; this.lastBeat = was.lastBeat; this.foretold = was.foretold; this.called = was.called; this.strikes = was.strikes;
    const from = mine.cells.map(same), take = function (a: Float32Array, b: Float32Array): void { from.forEach(function (k, i) { if (k >= 0) a.set(b.subarray(3 * k, 3 * k + 3), 3 * i); }); };
    take(this.from, was.from); take(this.shown, was.shown); take(this.made, was.made);
    mine.rig.fixtures.forEach((f, n) => {
      const k = its.rig.fixtures.findIndex(function (g) { return g.id === f.id; });
      if (k >= 0 && this.turns[n] && was.turns[k]) { this.turns[n] = was.turns[k]; this.speed[n] = was.speed[k]; }
    });
    if (was.start) { this.start = { light: new Float32Array(3 * from.length), t: was.start.t }; take(this.start.light, was.start.light); }
    const hangs = function (p: Plot): string { return JSON.stringify([p.zones, p.cells.slice(p.stage).map(function (c) { return [c.id, c.at]; })]); };
    this.guard.follow(was.guard, function (light) { const l = new Float32Array(3 * from.length); take(l, light); return l; }, hangs(mine) === hangs(its));
  }

  /**
   * The sending begins, or begins again, at `t`: from `frame`, which is what the bridge sends the lamps now. From there they glide to the look, and for as
   * long nothing is sharp: whatever was before (another page, this one before a reload, the bridge's rest look) cannot add up with what comes.
   */
  begin(t: number, frame: ArrayLike<number>): void {
    const stood = standing(this.plot, frame);
    this.turns = stood.turns; this.speed = stood.turns.map(function () { return { pan: 0, tilt: 0 }; });
    this.start = { light: stood.light, t };
    this.guard.begin(t, stood.light);
  }

  /** The calm look, whole and at once: what the bridge shows when the page is gone, at the master level. In a blackout it is dark too. */
  rest(): Uint8Array {
    if (this.blackout) return new Uint8Array(512);
    const plot = this.plot, l = restLook(plot, noLook(plot));
    const turns = plot.rig.fixtures.map(function (f, n) { const i = plot.cells.findIndex(function (c) { return c.fixture === n; }); return f.kind === 'head' && i >= 0 ? aim(plot.rig, plot.cells[i], l.aim[i], { pan: 0, tilt: 0 }) : null; });
    return write(plot, this.open(l.light, this.master), turns, new Uint8Array(512));
  }

  /** The light with the master level over all of it, and over the ceiling its own (its lights have nothing to come on top of a full mix). */
  private open(light: Float32Array, master: number): Float32Array {
    const { stage, level } = this.plot, open = master * master;
    return light.map(function (v, j) { return (j < 3 * stage ? v : Math.min(1, v) * level * level) * open; });
  }

  /** One frame of the lights, at `t` (seconds), `dt` after the last. `m` null: the show is not on yet, the lamps rest. */
  step(t: number, dt: number, m: Moment | null, said: Accents['heard'] = []): Uint8Array {
    let lit = this.made; // (a held look is the look without a line's accent: that would stand in the room at its brightest)
    if (!this.hold) {
      if (m) this.speak(m, dt); else { restLook(this.plot, this.look); this.shown.set(this.look.light); this.chapter = null; }
      const light = this.made = Float32Array.from(this.shown), left = m ? this.listen(light, said, m.story) : 0;
      lit = Float32Array.from(light);
      if (m) struck(this.now!, this.plot, lit, left);
      this.turn(light, lit, dt);
    }
    const out = shown(this.plot, this.open(this.flashing ? this.made.map(function () { return 2; }) : lit, this.blackout ? 0 : this.master));
    const from = this.start, k = from ? smooth((t - from.t) / GLIDE) : 1;
    if (from) { for (let j = 0; j < out.length; j++) out[j] = from.light[j] + (out[j] - from.light[j]) * k; if (k >= 1) this.start = null; }
    return write(this.plot, this.guard.step(t, out), this.turns, this.frame);
  }

  /** The language's look of this moment, and the way there from the last chapter's. */
  private speak(m: Moment, dt: number): void {
    const lead = (this.plot.latencyMs / 1000 + (m.old || 0)) * Math.max(0, m.bpm) / 60, L = this.look;
    // A drop told ahead is the story's own within a fifth of a second. When it is not, or he goes back, he holds a loop before it: one hit was enough
    const s = m.story, early = s.chapter !== 'drop' && s.toDrop !== null && s.toDrop <= lead;
    if (s.chapter === 'drop' || s.toDrop === null || s.toDrop > 16) this.called = false;
    else if (this.foretold > 0 && (!early || this.foretold > 0.4)) this.called = true;
    this.foretold = early && !this.called ? this.foretold + Math.max(1e-6, dt) : 0;
    const n = this.now = ahead(m, lead, this.called, this.strikes.step(m.beatPos, m.between, s, m.energy, lead, dt * m.bpm / 60)), step = this.lastBeat === this.lastBeat ? Math.min(1, Math.max(0, n.beat - this.lastBeat)) : 0;
    this.lastBeat = n.beat;
    if (n.chapter !== this.chapter) {
      this.over = this.chapter === 'drop' && n.chapter === 'build' ? 0.5 : this.falls && n.chapter === 'breakdown' ? FALL : COME[n.chapter]; // (a drop that did not come leaves nothing behind)
      this.chapter = n.chapter; this.from.set(this.shown); this.since = 0;
    } else this.since += step;
    this.falls = n.falls;
    lookOf(n, this.plot, L);
    const k = this.over > 0 ? smooth(this.since / this.over) : 1;
    for (let j = 0; j < this.shown.length; j++) this.shown[j] = this.from[j] + (L.light[j] - this.from[j]) * k;
  }

  /** The scenes' words of this frame, over the language's light: first what takes the lamps over, then the dark (a drop's hit is not held back by a scene's), then what flashes in it. Gives how much of the light the dark leaves, 0 to 1. */
  private listen(light: Float32Array, said: Accents['heard'], s: Readonly<Story>): number {
    const plot = this.plot, L = this.look, hits = this.chapter === 'drop' && (s.chapter !== 'drop' || s.beatsIn < 1);
    let dark = 0;
    for (const w of said) {
      if (w.what === 'wash') plot.cells.forEach(function (c, i) {
        if (!is(c, w.where)) return;
        const own = Math.max(light[3 * i], light[3 * i + 1], light[3 * i + 2]), v = w.level === null ? own : w.level * w.level;
        for (let j = 0; j < 3; j++) light[3 * i + j] += (w.colour[j] * v - light[3 * i + j]) * w.much;
      });
      else if (w.what === 'dark' && !hits) dark = Math.max(dark, w.much);
      else if (w.what === 'look') L.aim.forEach((a, i) => { const to = this.point(w.to, plot.cells[i]); L.aim[i] = [0, 1, 2].map(function (j) { return a[j] + (to[j] - a[j]) * w.much; }) as Vec; });
    }
    for (let j = 0; j < light.length; j++) light[j] *= L.open * (1 - dark);
    for (const w of said) if (w.what === 'flash') plot.cells.forEach(function (c, i) {
      if (!is(c, w.where)) return;
      const v = Math.pow(Math.min(1.4, w.much), 2) * (w.at === null ? 1 : 1 - 0.67 * smooth(Math.abs(c.u - w.at) / 1.6)), k = Math.min(1, v);
      for (let j = 0; j < 3; j++) light[3 * i + j] = light[3 * i + j] * (1 - k) + w.colour[j] * v; // (it takes the lamp over as far as it is bright: white light, not a mix with what was there)
    });
    return L.open * (1 - dark);
  }

  private point(p: [number, number, number], c: Cell): Vec {
    const g = this.plot, z = [g.booth[0] + (g.crowd[0] - g.booth[0]) * p[2], g.height * (c.hung ? 1 - p[1] : p[1]), g.booth[2] + (g.crowd[2] - g.booth[2]) * p[2]] as Vec;
    return add(z, [g.right[0] * p[0] * g.radius, 0, g.right[2] * p[0] * g.radius]);
  }

  /** Turns the heads towards where they are to look, no faster than they can; one that has far to go goes there dimmed, in the look and with a line's accent on it (`lit`). */
  private turn(light: Float32Array, lit: Float32Array, dt: number): void {
    const plot = this.plot, bright = this.chapter !== 'drop';
    this.seen.ticks++;
    plot.cells.forEach((c, i) => {
      const now = this.turns[c.fixture];
      if (!now || c.section > 0) return; // (it is no head: nothing turns it)
      const to = aim(plot.rig, c, this.look.aim[i], now), v = this.speed[c.fixture], d = Math.min(0.25, Math.max(0, dt)), w = 7;
      for (const k of ['pan', 'tilt'] as const) { // (a spring that never swings over, held to the pace)
        const x = now[k] - to[k], a = (v[k] + w * x) * d, e = Math.exp(-w * d), most = PACE * d;
        const next = to[k] + (x + a) * e, go = Math.min(most, Math.max(-most, next - now[k]));
        v[k] = d > 0 ? go / d : 0;
        now[k] += go;
      }
      const off = Math.max(Math.abs(to.pan - now.pan) * Math.abs(Math.sin(now.tilt * Math.PI / 180)), Math.abs(to.tilt - now.tilt)); // (near its middle a head turns round itself: that moves no light)
      const m = Math.max(light[3 * i], light[3 * i + 1], light[3 * i + 2]);
      if (off > 20 && m > 0.02) this.seen.late++;
      if (bright) { const dim = 1 - 0.6 * smooth((off - 12) / 25); for (let j = 3 * i; j < 3 * i + 3; j++) { light[j] *= dim; lit[j] *= dim; } }
    });
  }
}
