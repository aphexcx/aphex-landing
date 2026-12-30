// The rig: which lights hang or stand where in the room, with their DMX addresses, as one JSON file (its shape is in the
// README, "The rig room"). The editor at /live/rig/ writes it, and whatever drives the lights reads it. This file knows the
// shape and nothing else: no page, no three.js, no store.
//
// Metres and degrees; y is up and the room's centre is 0, 0. What is turned by nothing looks along +z, and a positive yaw
// turns it towards +x. A light's x, y, z is the spot it stands on: y is 0 on the floor and more on a speaker or a truss.

export type Kind = 'bar' | 'head';
export interface Fixture {
  id: string; kind: Kind;
  /** The DMX channel, from 1, of the first thing its profile names. */
  address: number;
  /** A name in Rig.profiles. */
  profile: string;
  x: number; y: number; z: number;
  /** Turned about its own way out (roll), then up from the horizontal (pitch: 90 shines at the ceiling), then about the vertical (yaw). */
  yaw: number; pitch: number; roll: number;
}
/** What each channel of a kind of light does, in order, by name; empty while nobody knows. */
export interface Profile { channels: string[]; panRange?: number; tiltRange?: number }
export interface Booth { x: number; z: number; width: number; depth: number; height: number; yaw: number }
export interface Rig {
  v: 1;
  room: { shape: 'round'; radius: number; height: number };
  booth: Booth;
  /** Where the crowd looks from: left and right are as seen from here, looking at the booth. */
  audience: { x: number; z: number };
  fixtures: Fixture[];
  profiles: { [name: string]: Profile };
}

const LAST = 512; // a DMX universe
type Loose = { [key: string]: unknown };

function part(of: Loose, key: string, where: string): Loose {
  const v = of[key];
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(where + key + ' is missing');
  return v as Loose;
}
function numbers(of: Loose, where: string, keys: string[], above = -Infinity): void {
  keys.forEach(function (k) {
    const v = of[k];
    if (typeof v !== 'number' || !isFinite(v)) throw new Error(where + '.' + k + ' is not a number');
    if (v <= above) throw new Error(where + '.' + k + ' must be more than ' + above);
  });
}

/** The rig in this text, or an error that says in plain words what is wrong with it. What it does not know it leaves in place, so that a field another program added lives through a save. */
export function parseRig(text: string): Rig {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { throw new Error('this is not JSON (' + (e as Error).message + ')'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('this is not a rig file');
  const rig = raw as Loose;
  if (rig.v !== 1) throw new Error('this is not a rig file of version 1');
  const room = part(rig, 'room', '');
  if (room.shape !== 'round') throw new Error('room.shape is not "round"');
  numbers(room, 'room', ['radius', 'height'], 0);
  const booth = part(rig, 'booth', '');
  numbers(booth, 'booth', ['x', 'z', 'yaw']);
  numbers(booth, 'booth', ['width', 'depth', 'height'], 0);
  numbers(part(rig, 'audience', ''), 'audience', ['x', 'z']);
  const profiles = part(rig, 'profiles', '');
  Object.keys(profiles).forEach(function (name) {
    const p = part(profiles, name, 'profiles.'), c = p.channels;
    if (!Array.isArray(c) || c.some(function (x) { return typeof x !== 'string'; })) throw new Error('profiles.' + name + '.channels is not a list of names');
    numbers(p, 'profiles.' + name, ['panRange', 'tiltRange'].filter(function (k) { return k in p; }), 0);
  });
  if (!Array.isArray(rig.fixtures)) throw new Error('fixtures is not a list');
  const seen = new Set<unknown>();
  rig.fixtures.forEach(function (f: Loose, i: number) {
    if (typeof f !== 'object' || f === null) throw new Error('light ' + (i + 1) + ' is not a light');
    if (typeof f.id !== 'string' || !f.id) throw new Error('light ' + (i + 1) + ' has no id');
    if (seen.has(f.id)) throw new Error('two lights are called ' + f.id);
    seen.add(f.id);
    if (f.kind !== 'bar' && f.kind !== 'head') throw new Error(f.id + '.kind is neither "bar" nor "head"');
    if (!isAddress(f.address)) throw new Error(f.id + '.address is not a whole number from 1 to ' + LAST);
    if (typeof f.profile !== 'string') throw new Error(f.id + '.profile is not a name');
    numbers(f, f.id, ['x', 'y', 'z', 'yaw', 'pitch', 'roll']);
  });
  return raw as Rig;
}

export function isAddress(v: unknown): boolean { return typeof v === 'number' && Math.floor(v) === v && v >= 1 && v <= LAST; }

export function rigText(rig: Rig): string { return JSON.stringify(rig, null, 2) + '\n'; }

const PROFILE: { [kind in Kind]: string } = { bar: 'bar-rgbw', head: 'head-wash' };

function cm(v: number): number { return Math.round(v * 100) / 100 || 0; }

/** A light at `angle` degrees round the room from straight behind the booth (more is to the right), `r` from the middle, facing in. */
function around(kind: Kind, id: string, address: number, angle: number, r: number): Fixture {
  const a = angle * Math.PI / 180;
  return {
    id, kind, address, profile: PROFILE[kind], x: cm(r * Math.sin(a)), y: 0, z: cm(-r * Math.cos(a)),
    yaw: -angle, pitch: kind === 'bar' ? 90 : 0, roll: 0,
  };
}

/** The rig a page without a saved one starts from: bars along the wall and heads in front of them, either side of the booth. */
export function defaultRig(): Rig {
  return {
    v: 1,
    room: { shape: 'round', radius: 6, height: 4 },
    booth: { x: 0, z: -4, width: 2, depth: 1, height: 1.1, yaw: 0 },
    audience: { x: 0, z: 1.5 },
    fixtures: [
      ...[-52, -39, -26, 26, 39, 52, 65].map(function (a, i) { return around('bar', 'bar' + (i + 1), 1 + 10 * i, a, 5.4); }),
      ...[-72, -58, -44, -30, 30, 44, 58].map(function (a, i) { return around('head', 'head' + (i + 1), 101 + 10 * i, a, 4.3); }),
    ],
    profiles: { 'bar-rgbw': { channels: ['red', 'green', 'blue', 'white'] }, 'head-wash': { channels: [] } },
  };
}

/** One more light of this kind, in the middle of the room, under the first free name and ten channels after the last one of its kind. */
export function another(rig: Rig, kind: Kind): Fixture {
  let n = 1;
  while (rig.fixtures.some(function (f) { return f.id === kind + n; })) n++;
  const alike = rig.fixtures.filter(function (f) { return f.kind === kind; });
  const next = alike.reduce(function (m, f) { return Math.max(m, f.address + 10); }, 1);
  const last = alike[alike.length - 1];
  return Object.assign(around(kind, kind + n, isAddress(next) ? next : 1, 0, 0), last ? { profile: last.profile } : {});
}
