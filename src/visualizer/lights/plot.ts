// The rig as the light language sees it: every lamp with its place in the room as the crowd sees it (left, right, near the
// booth, far out), where a head has to turn to for a point in the room, and the bytes on the DMX line that make it so.
// All of it comes from the rig file (src/rig/rig.ts, its reader) and, where there is an LED ceiling, from its zones (src/rig/ceiling.ts); no
// lamp, address or venue is known here.
//
// Sticks that have one address show the same, whatever anybody wants: they are one lamp here that stands in several places. And one that lies on the
// channels of another light, or of the ceiling, is no lamp here at all: the channels are the other's.

import { Zone } from '../../rig/ceiling';
import { alike, idle, lightsOf, Values } from '../../rig/dmx';
import { Fixture, Rig, STICK, upStick } from '../../rig/rig';

/** An amount of red, green and blue light: 1 is a colour's LEDs full on. Up to 2: then the white LEDs come on top of a full mix. */
export type Rgb = [number, number, number];
export type Vec = [number, number, number];

/** One lamp of the language: a small bar, a head, one section of a big bar, one of a stick, or a zone of the ceiling. */
export interface Cell {
  kind: 'bar' | 'head' | 'big' | 'stick' | 'zone';
  /** What it stays known by when a file is read again. */
  id: string;
  /** Which light of the rig file (-1: none, it is a zone), and which of its sections. */
  fixture: number; section: number;
  at: Vec;
  /** From the left (-1) to the right (1) of the rig, as the crowd sees it; and which side of the booth. */
  u: number; side: -1 | 1;
  /** Its place among its kind on its side: 0 beside the booth, 1 the furthest out. (Of sticks, both sides together.) */
  out: number;
  /** Which bar or head of its side it is, counted from the booth: 0, 1, 2. What every other one does goes by this, however many there are. (Of all others 0.) */
  nth: number;
  /** Its place in the row of bars and big bar, 0 the leftmost to 1. */
  row: number;
  /** Of a stick's section: how high up in it, 0 its lower end to 1 its upper one, however it hangs. */
  high: number;
  /** Of a zone: how far from the booth it is (0 over it, 1 the furthest), how far from the ceiling's middle (1 its edge), and which way from there (in turns, 0 towards the crowd). */
  far: number; rim: number; turn: number;
  /** The colours of LED it has. */
  has: string[];
  /** It hangs head down: what the others throw at the ceiling it throws at the floor. */
  hung: boolean;
}

/** What the language needs to know of the room, in metres. */
export interface Plot {
  /** (Of the sticks that share an address, only the first; and none that lies on another light.) */
  rig: Rig;
  /** How many lights that are: of the sticks every one. */
  lights: number;
  /** The bars, the heads and the big bar, `lamps` of them; after them the sticks' sections, up to `stage`; and after those the ceiling's zones. */
  cells: Cell[];
  lamps: number;
  stage: number;
  /** The first channel of each zone, in the cells' order. */
  zones: number[];
  /** How much of the light of the bars, heads and big bar each cell has; (with a ceiling) how much of the ceiling's; and (with sticks) how much of theirs. And of each part of the ceiling that one person has over them. What the flash limit goes by (guard.ts). */
  shares: number[][]; parts: number[][];
  /** What makes each of those but the stage what it is, in the guard's order (the ceiling, the sticks, the ceiling's parts): the same words in another plot mean the same lamps. */
  areas: string[];
  /** The crowd's right, and the way from the booth to the crowd. */
  right: Vec; front: Vec;
  booth: Vec; crowd: Vec;
  radius: number; height: number;
  /** How much earlier than the music the lights are told (ms). */
  latencyMs: number;
  /** How bright the ceiling is beside the stage, 0 to 1 as the eye sees it: over everything it does, a flash too. */
  level: number;
  /** The channels, from 0, that stay 0 whatever else lies on them: a strobe's, and any that nobody knows, of any light. And the lights that lie on one another, in words. */
  never: number[];
  overlaps: string[];
  /** The sticks that are not played, and why, in words. */
  aside: string[];
  /** The zones that are not played, because a light of the stage lies on their channels, in words. */
  clashes: string[];
}

/** The light a lamp of each kind can give beside the others (its LEDs, roughly). */
const POWER = { bar: 1, head: 0.8, big: 0.7 };
/** From the page to the lit lamp, unless the rig file knows better: Wi-Fi, the node, the lamp itself (ms). */
export const LATENCY_MS = 60;
/** The ceiling beside the stage, unless its file knows better. */
export const LEVEL = 0.9;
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

/**
 * Where the zones hang, in metres from the room's middle. The ones that share one spot have no place yet (until somebody has mapped the ceiling the file
 * has them all in the middle): they are laid out over the whole of it in their order, from the middle outwards, so that every look has its ways to go.
 */
function hang(zones: Zone[], radius: number): Array<[number, number]> {
  const alone = zones.map(function (z) { return zones.filter(function (o) { return Math.hypot(o.x - z.x, o.z - z.z) < 0.05; }).length === 1; }), n = alone.filter(function (a) { return !a; }).length;
  let k = 0;
  return zones.map(function (z, i): [number, number] {
    if (alone[i]) return [z.x, z.z];
    const r = 0.95 * radius * Math.sqrt((k + 0.5) / n), a = 2.39996 * k++;                         // (the seeds of a sunflower)
    return [r * Math.sin(a), r * Math.cos(a)];
  });
}

/** The zones whose channels no light of the stage has: the stage's channels are the stage's. And the others, in words. */
function clear(rig: Rig, zones: Zone[]): { zones: Zone[]; clashes: string[] } {
  const clashes: string[] = [];
  return { clashes, zones: zones.filter(function (z) {
    const on = rig.fixtures.filter(function (f) { return f.address <= z.address + 2 && f.address + channelsOf(rig, f).length - 1 >= z.address; });
    on.forEach(function (f) { clashes.push(z.id + ' (channels ' + z.address + ' to ' + (z.address + 2) + ') on ' + f.id); });
    return !on.length;
  }) };
}

/** The rig with one stick for every address they have, after all the other lights; where each of those stands; and the ones that are not played, in words. */
function lone(rig: Rig, zones: Zone[]): { rig: Rig; sticks: Fixture[][]; aside: string[] } {
  const sticks: Fixture[][] = [], aside = (rig.odd || []).map(function (o) { return o.why; }), others = rig.fixtures.filter(function (f) { return f.kind !== 'stick'; });
  rig.fixtures.forEach(function (f) {
    if (f.kind !== 'stick') return;
    const why = idle(rig, f, zones), same = sticks.filter(function (s) { return alike(s[0], f); })[0];
    if (why) aside.push(why); else if (same) same.push(f); else sticks.push([f]);
  });
  return { sticks, aside, rig: others.length < rig.fixtures.length ? Object.assign({}, rig, { fixtures: others.concat(sticks.map(function (s) { return s[0]; })) }) : rig };
}

export function plotOf(file: Rig, all: Zone[] = [], level = LEVEL): Plot {
  const { rig, sticks, aside } = lone(file, all), { zones, clashes } = clear(rig, all);
  const dx = rig.audience.x - rig.booth.x, dz = rig.audience.z - rig.booth.z, d = Math.hypot(dx, dz);
  const yaw = rig.booth.yaw * DEG, front: Vec = d > 0.01 ? [dx / d, 0, dz / d] : [Math.sin(yaw), 0, Math.cos(yaw)], right: Vec = [front[2], 0, -front[0]]; // (the crowd looks at the booth)
  const booth: Vec = [rig.booth.x, rig.booth.height, rig.booth.z], cells: Cell[] = [];
  rig.fixtures.forEach(function (f, fixture) {
    if (f.kind === 'stick') return;
    const names = channelsOf(rig, f), of = sectionsOf(names), n = Math.max(-1, ...of) + 1; // (a light whose profile names no colour cannot be lit)
    for (let section = 0; section < n; section++) {
      const along = turned(f, [((section + 0.5) / n - 0.5) * (f.length || 0.45), 0, 0]);
      const at: Vec = f.kind === 'head' ? add([f.x, f.y, f.z], turned(f, [0, LENS, 0])) : add([f.x, f.y, f.z], along);
      cells.push({ kind: f.kind === 'bigbar' ? 'big' : f.kind, id: f.id + '/' + section, fixture, section, at, u: 0, side: 1, out: 0, nth: 0, row: 0, high: 0, far: 0, rim: 0, turn: 0, has: names.filter(function (_, k) { return of[k] === section; }), hung: f.kind === 'head' && turned(f, [0, 1, 0])[1] < -0.3 });
    }
  });
  const across = function (c: Cell): number { return dot([c.at[0] - booth[0], 0, c.at[2] - booth[2]], right); };
  const wide = Math.max(0.01, ...cells.map(function (c) { return Math.abs(across(c)); }));
  cells.forEach(function (c) { c.u = across(c) / wide; c.side = c.u < 0 ? -1 : 1; });
  const rank = function (of: Cell[], by: (c: Cell) => number, put: (c: Cell, k: number, nth: number) => void): void {
    of.sort(function (a, b) { return by(a) - by(b); }).forEach(function (c, i) { put(c, of.length > 1 ? i / (of.length - 1) : 0, i); });
  };
  for (const kind of ['bar', 'head']) for (const side of [-1, 1]) rank(cells.filter(function (c) { return c.kind === kind && c.side === side; }), function (c) { return Math.abs(c.u); }, function (c, k, nth) { c.out = k; c.nth = nth; });
  const big = cells.filter(function (c) { return c.kind === 'big'; }), end = Math.max(0.01, ...big.map(function (c) { return Math.abs(c.u); }));
  big.forEach(function (c) { c.out = Math.abs(c.u) / end; }); // (its two ends together, its middle by itself)
  rank(cells.filter(function (c) { return c.kind !== 'head'; }), function (c) { return c.u; }, function (c, k) { c.row = k; });
  const lamps = cells.length, bodies: number[] = [];
  const away = sticks.map(function (s) { return s.reduce(function (sum, f) { return sum + Math.hypot(f.x - booth[0], f.z - booth[2]); }, 0) / s.length; });
  sticks.forEach(function (s, k) {
    const f = s[0], names = channelsOf(rig, f), of = sectionsOf(names), n = Math.max(-1, ...of) + 1, down = turned(f, [0, 1, 0])[1] < -0.3;
    const out = away.filter(function (d, j) { return d < away[k] || (d === away[k] && j < k); }).length / Math.max(1, sticks.length - 1);
    for (let section = 0; section < n; section++) {
      const up = upStick(rig.profiles[f.profile].first, section, n), long = STICK.foot + up * (STICK.tall - STICK.foot), k0 = 1 / s.length;
      const at = s.reduce(function (sum, g) { const p = add([g.x, g.y, g.z], turned(g, [0, long, 0])); return add(sum, [p[0] * k0, p[1] * k0, p[2] * k0]); }, [0, 0, 0] as Vec);
      const u = clamp(dot([at[0] - booth[0], 0, at[2] - booth[2]], right) / wide, -1, 1), high = n > 1 ? (up * n - 0.5) / (n - 1) : 0.5;
      cells.push({ kind: 'stick', id: f.address + ' ' + f.profile + '/' + section, fixture: rig.fixtures.indexOf(f), section, at, u, side: u < 0 ? -1 : 1, out, nth: 0, row: 0, high: down ? 1 - high : high, far: 0, rim: 0, turn: 0, has: names.filter(function (_, j) { return of[j] === section; }), hung: false });
      bodies.push(s.length);
    }
  });
  const stage = cells.length, hung = hang(zones, rig.room.radius);
  if (zones.length) {
    // How far each is to the right and to the front. The zones may be long strips side by side (a cable each): then their middles lie apart one way and
    // close together the other, and where they lie that way says nothing. So a way counts by how far apart they are in it, beside the other one.
    const ways = [right, front].map(function (way) {
      const v = hung.map(function (p) { return dot([p[0], 0, p[1]], way); }), mid = v.reduce(function (s, x) { return s + x; }, 0) / v.length;
      return { v, apart: Math.sqrt(v.reduce(function (s, x) { return s + (x - mid) * (x - mid); }, 0) / v.length), dj: dot(booth, way) };
    }), most = Math.max(0.01, ways[0].apart, ways[1].apart);
    const [r, f] = ways.map(function (w) { const k = clamp((w.apart / most - 0.4) / 0.35, 0, 1), counts = k * k * (3 - 2 * k); return { v: w.v.map(function (x) { return x * counts; }), dj: w.dj * counts }; });
    const from = hung.map(function (_, k) { return Math.hypot(r.v[k] - r.dj, f.v[k] - f.dj); }), rim = hung.map(function (_, k) { return Math.hypot(r.v[k], f.v[k]); });
    const near = Math.min(...from), deep = Math.max(0.01, Math.max(...from) - near), edge = Math.max(0.01, ...rim), side = Math.max(0.01, ...r.v.map(Math.abs));
    zones.forEach(function (z, k) {
      const u = r.v[k] / side;
      cells.push({ kind: 'zone', id: z.id, fixture: -1, section: 0, at: [hung[k][0], z.y, hung[k][1]], u, side: u < 0 ? -1 : 1, out: 0, nth: 0, row: 0, high: 0, far: (from[k] - near) / deep, rim: rim[k] / edge, turn: Math.atan2(r.v[k], f.v[k]) / (2 * Math.PI), has: ['red', 'green', 'blue'], hung: false });
    });
  }
  const power = cells.slice(0, lamps).reduce(function (s, c) { return s + POWER[c.kind as keyof typeof POWER]; }, 0);
  const shares = [cells.map(function (c, i) { return i < lamps ? POWER[c.kind as keyof typeof POWER] / power : 0; })];
  if (zones.length) shares.push(cells.map(function (_, i) { return i < stage ? 0 : 1 / zones.length; }));
  const lit = bodies.reduce(function (s, b) { return s + b; }, 0);
  if (lit) shares.push(cells.map(function (_, i) { return (bodies[i - lamps] || 0) / lit; }));
  // (The quarter of them around each: in a room of eleven metres that is what hangs within some three metres of a person)
  const quarters = zones.map(function (_, k) {
    const apart = zones.map(function (_z, j) { return { j, d: Math.hypot(hung[j][0] - hung[k][0], hung[j][1] - hung[k][1]) }; }).sort(function (a, b) { return a.d - b.d || a.j - b.j; });
    return apart.slice(0, Math.ceil(zones.length / 4)).map(function (x) { return x.j; }).sort(function (a, b) { return a - b; });
  });
  const parts = quarters.filter(function (q, k) { return quarters.findIndex(function (o) { return o.join() === q.join(); }) === k; }).map(function (q) { return cells.map(function (_, i) { return q.indexOf(i - stage) < 0 ? 0 : 1 / q.length; }); });
  const roof = JSON.stringify(cells.slice(stage).map(function (c, k) { return [c.id, zones[k].address, c.at]; })), areas = (zones.length ? [roof] : []).concat(lit ? JSON.stringify([bodies, cells.slice(lamps, stage).map(function (c) { return c.id; })]) : [], parts.map(function (_, k) { return k + ' of ' + roof; }));
  const said = (rig as { latencyMs?: unknown }).latencyMs;
  return {
    rig, lights: rig.fixtures.length + sticks.reduce(function (n, s) { return n + s.length - 1; }, 0), cells, lamps, stage, zones: zones.map(function (z) { return z.address; }), shares, parts, areas, right, front, booth, crowd: [rig.audience.x, 1.6, rig.audience.z], radius: rig.room.radius, height: rig.room.height,
    latencyMs: typeof said === 'number' && said >= 0 && said <= 1000 ? said : LATENCY_MS,
    level, never: neverOf(rig), overlaps: overlapsOf(rig), aside, clashes,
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
  plot.cells.forEach(function (c, i) {
    if (c.kind === 'zone') { for (let j = 0; j < 3; j++) light[3 * i + j] = (frame[plot.zones[i - plot.stage] - 1 + j] || 0) / 255; return; }
    const s = lights.get(plot.rig.fixtures[c.fixture].id)!.sections[c.section];
    light.set([s.r, s.g, s.b], 3 * i);
  });
  return { light, turns: plot.rig.fixtures.map(function (f) { const l = lights.get(f.id)!; return f.kind === 'head' ? { pan: l.pan || 0, tilt: l.tilt || 0 } : null; }) };
}

/**
 * The whole line: every lamp's light (`light`: red, green, blue for each cell) and every head's turn (by fixture), through the lights' profiles. A channel that
 * nobody knows, or that makes a lamp strobe or run a programme of its own, stays 0. The ceiling's zones have no profile: three channels each.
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
  plot.zones.forEach(function (address, k) { for (let j = 0; j < 3; j++) to[address - 1 + j] = byte(light[3 * (plot.stage + k) + j]); });
  plot.never.forEach(function (ch) { if (ch < to.length) to[ch] = 0; }); // (last: also where another light's colour lies on it)
  return to;
}
