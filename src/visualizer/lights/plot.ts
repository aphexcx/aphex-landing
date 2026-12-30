// The rig as the light language sees it: every lamp with its place in the room as the crowd sees it (left, right, near the
// booth, far out), where a head has to turn to for a point in the room, and the bytes on the DMX line that make it so.
// All of it comes from the rig file (src/rig/rig.ts, its reader); no lamp, address or venue is known here.

import { lightsOf, Values } from '../../rig/dmx';
import { Fixture, Rig } from '../../rig/rig';

/** An amount of red, green and blue light: 1 is a colour's LEDs full on. Up to 2: then the white LEDs come on top of a full mix. */
export type Rgb = [number, number, number];
export type Vec = [number, number, number];

/** One lamp of the language: a small bar, a head, or one section of a big bar. */
export interface Cell {
  kind: 'bar' | 'head' | 'big';
  /** Which light of the rig file, and which of its sections. */
  fixture: number; section: number;
  at: Vec;
  /** From the left (-1) to the right (1) of the rig, as the crowd sees it; and which side of the booth. */
  u: number; side: -1 | 1;
  /** Its place among its kind on its side: 0 beside the booth, 1 the furthest out. */
  out: number;
  /** Its place in the row of bars and big bar, 0 the leftmost to 1. */
  row: number;
  /** How much of the rig's light is its own. */
  share: number;
  /** The colours of LED it has. */
  has: string[];
  /** It hangs head down: what the others throw at the ceiling it throws at the floor. */
  hung: boolean;
}

/** What the language needs to know of the room, in metres. */
export interface Plot {
  rig: Rig;
  cells: Cell[];
  /** The crowd's right, and the way from the booth to the crowd. */
  right: Vec; front: Vec;
  booth: Vec; crowd: Vec;
  radius: number; height: number;
  /** How much earlier than the music the lights are told (ms). */
  latencyMs: number;
  /** The channels, from 0, that stay 0 whatever else lies on them: a strobe's, and any that nobody knows, of any light. And the lights that lie on one another, in words. */
  never: number[];
  overlaps: string[];
}

/** The light a lamp of each kind can give beside the others (its LEDs, roughly). */
const POWER = { bar: 1, head: 0.8, big: 0.7 };
/** From the page to the lit lamp, unless the rig file knows better: Wi-Fi, the node, the lamp itself (ms). */
export const LATENCY_MS = 60;
const DEG = Math.PI / 180;
/** The lens of a head over the spot it stands on (m). */
const LENS = 0.2;

export function dot(a: Vec, b: Vec): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

/** A direction of the light's own turned into the room: roll about its own way out, then pitch up, then yaw (the rig file's order). */
export function turned(f: Pick<Fixture, 'yaw' | 'pitch' | 'roll'>, v: Vec): Vec {
  const cz = Math.cos(f.roll * DEG), sz = Math.sin(f.roll * DEG), cx = Math.cos(f.pitch * DEG), sx = Math.sin(f.pitch * DEG), cy = Math.cos(f.yaw * DEG), sy = Math.sin(f.yaw * DEG);
  const x = v[0] * cz - v[1] * sz, y = v[0] * sz + v[1] * cz, up = y * cx + v[2] * sx, z = v[2] * cx - y * sx;
  return [x * cy + z * sy, up, z * cy - x * sy];
}
/** And back: a direction of the room as the light sees it. */
function within(f: Pick<Fixture, 'yaw' | 'pitch' | 'roll'>, v: Vec): Vec {
  return [dot(v, turned(f, [1, 0, 0])), dot(v, turned(f, [0, 1, 0])), dot(v, turned(f, [0, 0, 1]))];
}

/** The colours a channel can be. */
const COLOURS = ['red', 'green', 'blue', 'white', 'amber', 'uv'];
/** For each channel the section it colours, from 0 (-1: no colour): a colour that comes again begins the next section. */
export function sectionsOf(channels: string[]): number[] {
  let n = 0, had: string[] = [];
  return channels.map(function (name) {
    if (COLOURS.indexOf(name) < 0) return -1;
    if (had.indexOf(name) >= 0) { n++; had = []; }
    had.push(name);
    return n;
  });
}

function channelsOf(rig: Rig, f: Fixture): string[] { const p = rig.profiles[f.profile]; return p ? p.channels : []; }

/** What this page knows how to use: every other channel stays 0. */
const KNOWN = COLOURS.concat('dimmer', 'pan', 'pan-fine', 'tilt', 'tilt-fine');
function neverOf(rig: Rig): number[] {
  const out: number[] = [];
  rig.fixtures.forEach(function (f) { channelsOf(rig, f).forEach(function (name, k) { if (KNOWN.indexOf(name) < 0) out.push(f.address - 1 + k); }); });
  return out;
}
function overlapsOf(rig: Rig): string[] {
  const out: string[] = [], last = function (f: Fixture): number { return f.address + channelsOf(rig, f).length - 1; };
  rig.fixtures.forEach(function (f, i) { rig.fixtures.slice(i + 1).forEach(function (g) {
    const from = Math.max(f.address, g.address), to = Math.min(last(f), last(g));
    if (from <= to) out.push(f.id + ' and ' + g.id + ' (channels ' + from + ' to ' + to + ')');
  }); });
  return out;
}

export function plotOf(rig: Rig): Plot {
  const dx = rig.audience.x - rig.booth.x, dz = rig.audience.z - rig.booth.z, d = Math.hypot(dx, dz);
  const yaw = rig.booth.yaw * DEG, front: Vec = d > 0.01 ? [dx / d, 0, dz / d] : [Math.sin(yaw), 0, Math.cos(yaw)], right: Vec = [front[2], 0, -front[0]]; // (the crowd looks at the booth)
  const booth: Vec = [rig.booth.x, rig.booth.height, rig.booth.z], cells: Cell[] = [];
  rig.fixtures.forEach(function (f, fixture) {
    const names = channelsOf(rig, f), of = sectionsOf(names), n = Math.max(-1, ...of) + 1; // (a light whose profile names no colour cannot be lit)
    for (let section = 0; section < n; section++) {
      const along = turned(f, [((section + 0.5) / n - 0.5) * (f.length || 0.45), 0, 0]);
      const at: Vec = f.kind === 'head' ? add([f.x, f.y, f.z], turned(f, [0, LENS, 0])) : add([f.x, f.y, f.z], along);
      cells.push({ kind: f.kind === 'bigbar' ? 'big' : f.kind, fixture, section, at, u: 0, side: 1, out: 0, row: 0, share: 0, has: names.filter(function (_, k) { return of[k] === section; }), hung: f.kind === 'head' && turned(f, [0, 1, 0])[1] < -0.3 });
    }
  });
  const across = function (c: Cell): number { return dot([c.at[0] - booth[0], 0, c.at[2] - booth[2]], right); };
  const wide = Math.max(0.01, ...cells.map(function (c) { return Math.abs(across(c)); }));
  const power = cells.reduce(function (s, c) { return s + POWER[c.kind]; }, 0);
  cells.forEach(function (c) { c.u = across(c) / wide; c.side = c.u < 0 ? -1 : 1; c.share = POWER[c.kind] / power; });
  const rank = function (of: Cell[], by: (c: Cell) => number, put: (c: Cell, k: number) => void): void {
    of.sort(function (a, b) { return by(a) - by(b); }).forEach(function (c, i) { put(c, of.length > 1 ? i / (of.length - 1) : 0); });
  };
  for (const kind of ['bar', 'head']) for (const side of [-1, 1]) rank(cells.filter(function (c) { return c.kind === kind && c.side === side; }), function (c) { return Math.abs(c.u); }, function (c, k) { c.out = k; });
  const big = cells.filter(function (c) { return c.kind === 'big'; }), end = Math.max(0.01, ...big.map(function (c) { return Math.abs(c.u); }));
  big.forEach(function (c) { c.out = Math.abs(c.u) / end; }); // (its two ends together, its middle by itself)
  rank(cells.filter(function (c) { return c.kind !== 'head'; }), function (c) { return c.u; }, function (c, k) { c.row = k; });
  const said = (rig as { latencyMs?: unknown }).latencyMs;
  return {
    rig, cells, right, front, booth, crowd: [rig.audience.x, 1.6, rig.audience.z], radius: rig.room.radius, height: rig.room.height,
    latencyMs: typeof said === 'number' && said >= 0 && said <= 1000 ? said : LATENCY_MS,
    never: neverOf(rig), overlaps: overlapsOf(rig),
  };
}
export function add(a: Vec, b: Vec): Vec { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }

// ---- Where a head turns to ----

/** Degrees from the middle of its way. In the middle a head looks straight away from its base. As a range: from the byte 0 to 255, below 0 for a head that turns the other way. */
export interface Turn { pan: number; tilt: number }
export const RANGE = { pan: 540, tilt: 180 };
export function rangeOf(rig: Rig, f: Fixture): Turn {
  const p = rig.profiles[f.profile];
  return { pan: p && p.panRange || RANGE.pan, tilt: p && p.tiltRange || RANGE.tilt };
}

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }

/**
 * How the head turns to look at `to` (a point in the room). Every point can be looked at in several ways (pan half round, tilt the other way; or a
 * whole turn on): the one nearest to how it stands `now`. A point behind its base, which its tilt does not reach, it looks past as near as it can.
 */
export function aim(rig: Rig, c: Cell, to: Vec, now: Turn): Turn {
  const f = rig.fixtures[c.fixture], all = rangeOf(rig, f), range = { pan: Math.abs(all.pan), tilt: Math.abs(all.tilt) }, d = within(f, [to[0] - c.at[0], to[1] - c.at[1], to[2] - c.at[2]]), long = Math.hypot(d[0], d[1], d[2]) || 1;
  const off = Math.acos(clamp(d[1] / long, -1, 1)) / DEG, flat = Math.hypot(d[0], d[2]) / long;
  const round = flat < 0.02 ? now.pan : Math.atan2(d[0], d[2]) / DEG; // (straight away from its base: any pan will do)
  let best: Turn = now, least = Infinity;
  for (const way of [-1, 1]) for (const turn of [-360, 0, 360]) {
    const pan = (way < 0 ? round : round + 180) + turn, tilt = clamp(way * off, -range.tilt / 2, range.tilt / 2);
    if (Math.abs(pan) > range.pan / 2) continue;
    const far = Math.max(Math.abs(pan - now.pan), Math.abs(tilt - now.tilt));
    if (far < least - 1e-6) { least = far; best = { pan, tilt }; }
  }
  return best;
}

// ---- The bytes ----

function byte(x: number): number { return x > 0 ? (x < 1 ? Math.round(x * 255) : 255) : 0; }

/** What each colour of LED gives so that together they make `c`: white from the white ones first, warmth from the amber ones. */
export function emit(c: ArrayLike<number>, at: number, has: string[]): { [colour: string]: number } {
  let r = Math.max(0, c[at]), g = Math.max(0, c[at + 1]), b = Math.max(0, c[at + 2]), white = 0, amber = 0;
  if (has.indexOf('white') >= 0) { white = Math.min(1, r, g, b); r -= white; g -= white; b -= white; }
  if (has.indexOf('amber') >= 0) {
    amber = Math.min(1, r, g / 0.55) * (1 - b / Math.max(r, g, b, 1e-6)); // (an amber LED: red, and 0.55 of green)
    r -= amber; g -= 0.55 * amber;
    const more = Math.min(1 - amber, Math.max(0, r - 1));   // what the red ones cannot give any more
    amber += more;
  }
  return { red: Math.min(1, r), green: Math.min(1, g), blue: Math.min(1, b), white, amber, uv: 0 };
}

/** What the lamps make of the light they are asked for (`light`, changed in place): no LED gives more than all it has. */
export function shown(plot: Plot, light: Float32Array): Float32Array {
  plot.cells.forEach(function (c, i) {
    const m = emit(light, 3 * i, c.has);
    light[3 * i] = m.red + m.white + m.amber; light[3 * i + 1] = m.green + m.white + 0.55 * m.amber; light[3 * i + 2] = m.blue + m.white;
  });
  return light;
}

/** What the lamps show and where the heads stand in a frame that is being sent, by the rig room's own reader. (Nothing sent yet is all zeros too: a head told 0 goes to 0.) */
export function standing(plot: Plot, frame: ArrayLike<number>): { light: Float32Array; turns: Array<Turn | null> } {
  const values: Values = {}, light = new Float32Array(3 * plot.cells.length);
  for (let i = 0; i < frame.length; i++) values[i + 1] = frame[i];
  const lights = lightsOf(plot.rig, values);
  plot.cells.forEach(function (c, i) { const s = lights.get(plot.rig.fixtures[c.fixture].id)!.sections[c.section]; light.set([s.r, s.g, s.b], 3 * i); });
  return { light, turns: plot.rig.fixtures.map(function (f) { const l = lights.get(f.id)!; return f.kind === 'head' ? { pan: l.pan || 0, tilt: l.tilt || 0 } : null; }) };
}

/**
 * The whole line: every lamp's light (`light`: red, green, blue for each cell) and every head's turn (by fixture), through the lights' profiles. A channel that
 * nobody knows, or that makes a lamp strobe or run a programme of its own, stays 0.
 */
export function write(plot: Plot, light: ArrayLike<number>, turns: Array<Turn | null>, to: Uint8Array): Uint8Array {
  to.fill(0);
  const rig = plot.rig;
  rig.fixtures.forEach(function (f, n) {
    const names = channelsOf(rig, f), of = sectionsOf(names), mixes: Array<{ [colour: string]: number }> = [];
    plot.cells.forEach(function (c, i) { if (c.fixture === n) mixes[c.section] = emit(light, 3 * i, c.has); });
    // With a dimmer the colours stay as full as they can, and the dimmer has the brightness: a dim colour keeps its hue
    const most = Math.max(0, ...mixes.map(function (m) { return Math.max(m.red, m.green, m.blue, m.white, m.amber); }));
    const dims = names.indexOf('dimmer') >= 0, dim = dims ? Math.max(most > 0.002 ? 1 : 0, byte(most)) : 255;
    const turn = turns[n], range = rangeOf(rig, f);
    const way = function (deg: number, all: number): number { return clamp(deg / all + 0.5, 0, 1); };
    names.forEach(function (name, k) {
      const ch = f.address - 1 + k;
      if (ch >= to.length) return;
      if (of[k] >= 0) to[ch] = dim ? byte(mixes[of[k]][name] * 255 / dim) : 0;
      else if (name === 'dimmer') to[ch] = dim;
      else if (turn && (name === 'pan' || name === 'tilt')) to[ch] = names.indexOf(name + '-fine') < 0 ? byte(way(turn[name], range[name])) : Math.floor(way(turn[name], range[name]) * 65535 / 256);
      else if (turn && (name === 'pan-fine' || name === 'tilt-fine')) { const a = name === 'pan-fine' ? 'pan' : 'tilt'; to[ch] = Math.floor(way(turn[a], range[a]) * 65535) % 256; }
    });
  });
  plot.never.forEach(function (ch) { if (ch < to.length) to[ch] = 0; }); // (last: also where another light's colour lies on it)
  return to;
}
