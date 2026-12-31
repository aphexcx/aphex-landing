// From the values on the DMX line to what a light does, through its profile: the names of its channels, in order.

import { Fixture, Profile, Rig } from './rig';

/** The values on the line, by channel from 1; what is not there is 0. */
export type Values = { [channel: string]: number };
/** Red, green and blue as amounts of light: 1 is that colour's LEDs full on, and the white ones add to all three. */
export interface Colour { r: number; g: number; b: number }
/** What a light gives: the colour of each of its sections from left to right (most have one), and where a head is turned, in degrees from the middle of its way (null: nobody knows). */
export interface Light { sections: Colour[]; pan: number | null; tilt: number | null }
export const DARK: Light = { sections: [{ r: 0, g: 0, b: 0 }], pan: null, tilt: null };

const COLOUR: { [channel: string]: [number, number, number] } = {
  red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], white: [1, 1, 1], amber: [1, 0.55, 0], uv: [0.35, 0, 1],
};
/** Degrees a head turns from 0 to 255, unless its profile says otherwise. */
const RANGE = { pan: 540, tilt: 180 };

/** For each channel of a profile, the section it colours, from 0; -1 for one that is no colour. A colour that comes again begins the next section. */
function sectionsOf(channels: string[]): number[] {
  let n = 0, had: string[] = [];
  return channels.map(function (name) {
    if (!COLOUR[name]) return -1;
    if (had.indexOf(name) >= 0) { n++; had = []; }
    had.push(name);
    return n;
  });
}

/** Whether two sticks are one lamp that stands in two places: they hear the same channels and understand the same by them. */
export function alike(a: Fixture, b: Fixture): boolean { return a.kind === 'stick' && b.kind === 'stick' && a.address === b.address && a.profile === b.profile; }
/**
 * Why this stick is not played, in words; '' when it is. Its profile must name colours, and its channels must be nobody else's: another light's, the ceiling's
 * (`zones`: three channels each), or those of a stick before it in the rig that is played and shows something else. An address typed wrong at a stick must not
 * cost any other light its values.
 */
export function idle(rig: Rig, f: Fixture, zones: Array<{ address: number }> = []): string {
  if (f.kind !== 'stick') return '';
  const names = function (g: Fixture): string[] { const p = rig.profiles[g.profile]; return p ? p.channels : []; }, last = function (g: Fixture): number { return g.address + Math.max(1, names(g).length) - 1; };
  if (!names(f).some(function (n) { return !!COLOUR[n]; })) return f.id + ': profile ' + f.profile + ' names no colours';
  const me = rig.fixtures.indexOf(f), on = rig.fixtures.filter(function (g, i) {
    return g !== f && g.address <= last(f) && last(g) >= f.address && (g.kind !== 'stick' || (i < me && !alike(f, g) && !idle(rig, g, zones)));
  }).map(function (g) { return g.id; }).concat(zones.some(function (z) { return z.address <= last(f) && z.address + 2 >= f.address; }) ? 'the ceiling' : []);
  return on.length ? f.id + ' lies on ' + on.join(', ') : '';
}

export function lightOf(f: Pick<Fixture, 'address'>, profile: Profile | undefined, values: Values): Light {
  const names = profile ? profile.channels : [], section = sectionsOf(names);
  const at = function (i: number): number { return i < 0 ? 0 : Math.min(255, Math.max(0, Number(values[f.address + i]) || 0)); };
  const dim = names.indexOf('dimmer') >= 0 ? at(names.indexOf('dimmer')) / 255 : 1;
  const sections: Colour[] = [];
  for (let n = Math.max(0, ...section); n >= 0; n--) sections.push({ r: 0, g: 0, b: 0 });
  names.forEach(function (name, i) {
    if (section[i] < 0) return;
    const c = COLOUR[name], v = at(i) / 255 * dim, s = sections[section[i]];
    s.r += c[0] * v; s.g += c[1] * v; s.b += c[2] * v;
  });
  const turn = function (what: 'pan' | 'tilt', range: number): number | null {
    if (names.indexOf(what) < 0) return null;
    const way = at(names.indexOf(what)), fine = names.indexOf(what + '-fine');
    return ((fine < 0 ? way / 255 : (way * 256 + at(fine)) / 65535) - 0.5) * range;
  };
  return { sections, pan: turn('pan', profile && profile.panRange || RANGE.pan), tilt: turn('tilt', profile && profile.tiltRange || RANGE.tilt) };
}
/** All of its sections in one. */
export function mean(l: Light): Colour {
  const n = l.sections.length, sum = function (k: keyof Colour): number { return l.sections.reduce(function (s, c) { return s + c[k]; }, 0) / n; };
  return { r: sum('r'), g: sum('g'), b: sum('b') };
}

export function lightsOf(rig: Rig, values: Values): Map<string, Light> {
  return new Map(rig.fixtures.map(function (f): [string, Light] { return [f.id, lightOf(f, rig.profiles[f.profile], values)]; }));
}

/** The colour a screen shows for it, as CSS, at its own strength but never too dark to see; '' when it is dark. */
export function screenColour(c: Colour): string {
  const most = Math.max(c.r, c.g, c.b);
  if (most <= 0) return '';
  const k = Math.max(0.25, Math.min(1, most)) / most;
  return 'rgb(' + [c.r, c.g, c.b].map(function (v) { return Math.round(255 * Math.pow(v * k, 1 / 2.2)); }).join(',') + ')';
}

/** Amounts of light: of a lamp that is not lit, so that one still sees where it is; and what each colour counts for the eye. */
const UNLIT = [0.1, 0.11, 0.14], EYE = [0.2126, 0.7152, 0.0722];
function bright(c: number[]): number { return c.reduce(function (n, v, i) { return n + v * EYE[i]; }, 0); }
/** How a small lamp looks on the screen (red, green and blue, 0 to 1): its own colour, and while that is less light than the grey of an unlit one, as much of the grey as is missing. So one that fades never gets darker than one that is off. */
export function lampColour(c: Colour): [number, number, number] {
  const own = [c.r, c.g, c.b].map(function (v) { return Math.min(1, v); }), grey = Math.max(0, 1 - bright(own) / bright(UNLIT));
  return own.map(function (v, i) { return Math.pow(Math.min(1, v + UNLIT[i] * grey), 1 / 2.2); }) as [number, number, number];
}

/** The values that light this one as white as it can be: its white LEDs alone, or its red, green, blue and amber together where it has none, in every section; the dimmer open and no strobe. What aims it and what nobody knows is not among them. Null when its profile names no colour. */
export function whiteOf(f: Fixture, profile: Profile | undefined): Values | null {
  const names = profile ? profile.channels : [], out: Values = {};
  const full = names.indexOf('white') >= 0 ? ['white'] : ['red', 'green', 'blue', 'amber'];
  if (!names.some(function (n) { return full.indexOf(n) >= 0; })) return null;
  names.forEach(function (n, i) {
    if (n === 'dimmer' || full.indexOf(n) >= 0) out[f.address + i] = 255;
    else if (n === 'strobe' || COLOUR[n]) out[f.address + i] = 0;
  });
  return out;
}

/** The values on the line, wherever they are kept. `last`: the page is closing and will hear no answer. */
export interface Line { read(): Promise<Values>; write(values: Values, last?: boolean): Promise<void> }

/** The lamps get a new frame every 25 ms. The line is read twice in that time, so that none is missed, whatever moment it comes in; and no more than ten times a second while nobody answers. */
const READ = 12, RETRY = 100;
/** Reads the line for as long as the page is open, one question at a time: `heard` gets every answer, `missed` why there was none. */
export async function follow(line: Pick<Line, 'read'>, heard: (now: Values) => void, missed: (e: unknown) => void): Promise<void> {
  const wait = function (ms: number): Promise<void> { return new Promise(function (go) { setTimeout(go, ms); }); };
  for (;;) {
    const next = wait(READ); // from question to question, however long the answer takes
    try { heard(await line.read()); } catch (e) { missed(e); await wait(RETRY); }
    await next;
  }
}

const BLINK = 400; // ms dark before it is lit: also one that is white already answers
/** Lights one real light for a while and then puts back what stood there: only its own channels, and only those nobody else has set meanwhile. One at a time: the next one ends the one before. A light that cannot be put back is tried again every second until it is; `failed` hears why, and null once it is back. */
export class Identify {
  private on: { set: Values; was: Values } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private turn: Promise<void> = Promise.resolve();
  constructor(private line: Line, private ms = 3000, private failed: (e: unknown) => void = function () { /* */ }) {}
  private missed = false;

  /** Ends with an error when it could not be lit. */
  start(set: Values): Promise<void> {
    return this.next(async () => {
      clearTimeout(this.timer);
      try {
        await this.back();
        const was = await this.line.read(), dark: Values = {};
        Object.keys(set).forEach(function (c) { dark[c] = 0; });
        this.on = { set: dark, was };
        await this.line.write(Object.assign({}, was, dark));
        await new Promise<void>(function (go) { setTimeout(go, BLINK); });
        const now = await this.line.read();
        this.on = { set, was };
        await this.line.write(Object.assign({}, now, set));
        this.later(this.ms);
      } catch (e) { if (this.on) this.later(1000); throw e; }
    });
  }
  /** The page is closing: `now` is what was last read from the line. */
  leave(now: Values): void { if (this.on) this.line.write(this.without(now, this.on), true); }

  private later(ms: number): void {
    this.timer = setTimeout(() => { this.next(() => this.back()).catch((e) => { this.missed = true; this.failed(e); this.later(1000); }); }, ms);
  }
  private next(what: () => Promise<void>): Promise<void> { const p = this.turn.then(what); this.turn = p.catch(function () { /* said by whoever asked */ }); return p; }
  private async back(): Promise<void> {
    if (!this.on) return;
    await this.line.write(this.without(await this.line.read(), this.on));
    this.on = null;
    if (this.missed) { this.missed = false; this.failed(null); }
  }
  private without(now: Values, on: { set: Values; was: Values }): Values {
    const out = Object.assign({}, now);
    Object.keys(on.set).forEach(function (c) { if ((now[c] || 0) !== on.set[c]) return; if (c in on.was) out[c] = on.was[c]; else delete out[c]; });
    return out;
  }
}
