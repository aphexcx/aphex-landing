// The LED ceiling: up to 1,200 small lights over the room, in zones of one colour each, as one JSON file that the ceiling's
// own tools write (README, "The rig room"). This file reads it and knows nothing of the page or of three.js. The boxes that
// drive the lights are in the file too, with their addresses in the house: those are not taken in, so that nothing that
// holds a Ceiling can show or store them.

import { Colour, lightOf, Values } from './dmx';
import { numbers, part } from './rig';

/** Lights that show one colour: red at `address`, green and blue on the two channels after it. Its place is the middle of its lights, in the rig's metres. */
export interface Zone { id: string; address: number; x: number; y: number; z: number }
/** A light that has a place, and the id of the zone it shows; null: none, it stays dark. `guessed`: nobody has measured the place yet. */
export interface CeilingLight { x: number; y: number; z: number; zone: string | null; guessed: boolean }
/** `unseen`: how many lights were looked for and not found. `level`: how bright the ceiling is to be beside the stage lights, for who plays it: 0 to 1; NaN when the file says something else there, and left out when it says nothing. */
export interface Ceiling { zones: Zone[]; lights: CeilingLight[]; unseen: number; level?: number }

const FIRST = 317, LAST = 509; // where a zone's red may be: after the stage's lights, and with blue still on the line
const MOST = 65;      // zones
const OUTPUTS = 8;    // of a box
const LONGEST = 170;  // lights of an output: three channels each, of 512
const RGB = { channels: ['red', 'green', 'blue'] };

type Loose = { [key: string]: unknown };
function whole(v: unknown, from: number, to: number): v is number { return typeof v === 'number' && Math.floor(v) === v && v >= from && v <= to; }
function list(of: Loose, key: string): Loose[] {
  const v = of[key];
  if (!Array.isArray(v)) throw new Error(key + ' is not a list');
  v.forEach(function (x, i) { if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error(key + ', entry ' + (i + 1) + ', is nothing that can be read'); });
  return v as Loose[];
}

/** The ceiling in this text, or an error that says in plain words what is wrong and where. No address of a box is ever in it. */
export function parseCeiling(text: string): Ceiling {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) {
    // Only the place: what a browser says of bad JSON quotes the file.
    throw new Error('this is not JSON' + (/ at position \d+(?: \(line \d+ column \d+\))?/.exec((e as Error).message) || [''])[0]);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('this is not a ceiling file');
  const file = raw as Loose;
  if (file.v !== 1) throw new Error('this is not a ceiling file of version 1');
  const boxes = part(file, 'boxes', '');

  const ids = new Set<unknown>();
  const zones = list(file, 'zones').map(function (z, i): Zone {
    if (typeof z.id !== 'string' || !z.id) throw new Error('zones, entry ' + (i + 1) + ', has no id');
    if (ids.has(z.id)) throw new Error('two zones are called ' + z.id);
    ids.add(z.id);
    if (!whole(z.address, FIRST, LAST)) throw new Error('zone ' + z.id + ': its address is not a whole number from ' + FIRST + ' to ' + LAST);
    numbers(z, 'zone ' + z.id, ['x', 'y', 'z']);
    return { id: z.id, address: z.address, x: z.x as number, y: z.y as number, z: z.z as number };
  });
  if (zones.length > MOST) throw new Error('there are ' + zones.length + ' zones, and no more than ' + MOST + ' fit');
  zones.slice().sort(function (a, b) { return a.address - b.address; }).forEach(function (z, i, all) {
    if (i && z.address < all[i - 1].address + 3) throw new Error('zones ' + all[i - 1].id + ' and ' + z.id + ' share a channel');
  });

  /** Which output this is about, in words and as a key. */
  const output = function (o: Loose, where: string): string {
    if (typeof o.box !== 'string' || !Object.prototype.hasOwnProperty.call(boxes, o.box)) throw new Error(where + ', names a box that is not in this file');
    if (!whole(o.output, 1, OUTPUTS)) throw new Error(where + ': its output is not a whole number from 1 to ' + OUTPUTS);
    return 'box ' + o.box + ', output ' + o.output;
  };
  const runs = new Map<string, Array<string | null>>();
  list(file, 'runs').forEach(function (r, i) {
    const at = output(r, 'runs, entry ' + (i + 1));
    if (runs.has(at)) throw new Error('there are two runs for ' + at);
    if (!Array.isArray(r.zone)) throw new Error('the run of ' + at + ' has no list of zones');
    if (r.zone.length > LONGEST) throw new Error('the run of ' + at + ' has ' + r.zone.length + ' lights, and an output has no more than ' + LONGEST);
    r.zone.forEach(function (id: unknown, k: number) { if (id !== null && !ids.has(id)) throw new Error('the run of ' + at + ': light ' + (k + 1) + ' shows a zone that is not in this file'); });
    runs.set(at, r.zone as Array<string | null>);
  });

  /** One light of a list, by name; no list has it twice. */
  const named = function (key: string): Array<{ of: Loose; at: string; n: number }> {
    const had = new Set<string>();
    return list(file, key).map(function (l, i) {
      const at = output(l, key + ', entry ' + (i + 1));
      if (!whole(l.light, 1, LONGEST)) throw new Error(key + ', entry ' + (i + 1) + ': its light is not a whole number from 1 to ' + LONGEST);
      const name = at + ', light ' + l.light;
      if (had.has(name)) throw new Error(key + ' has ' + name + ' twice');
      had.add(name);
      return { of: l, at, n: l.light };
    });
  };
  const lights = named('lights').map(function (l): CeilingLight {
    numbers(l.of, l.at + ', light ' + l.n, ['x', 'y', 'z']);
    const run = runs.get(l.at);
    return { x: l.of.x as number, y: l.of.y as number, z: l.of.z as number, zone: run && run[l.n - 1] || null, guessed: l.of.seen === 0 };
  });
  const c: Ceiling = { zones, lights, unseen: named('unseen').length }, level = file.level;
  if (level !== undefined) c.level = typeof level === 'number' && level >= 0 && level <= 1 ? level : NaN;
  return c;
}

/** Tells one text of the file from another without keeping it: the boxes' addresses are in it. */
export async function fingerprint(text: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}

/** The colour of every zone, by id, from the values on the DMX line. */
export function zoneColours(c: Ceiling, values: Values): Map<string, Colour> {
  return new Map(c.zones.map(function (z): [string, Colour] { return [z.id, lightOf(z, RGB, values).sections[0]]; }));
}

/** The zones none of whose lights has a place yet. */
export function unplaced(c: Ceiling): Zone[] {
  const placed = new Set(c.lights.map(function (l) { return l.zone; }));
  return c.zones.filter(function (z) { return !placed.has(z.id); });
}

/** The ceiling in one line, for a person. */
export function ceilingLine(c: Ceiling): string {
  const n = function (v: number, one: string): string { return v.toLocaleString('en-US') + ' ' + one + (v === 1 ? '' : 's'); };
  const all = c.lights.length, guessed = c.lights.filter(function (l) { return l.guessed; }).length;
  const places = !all ? 'no light placed yet' : guessed === all ? n(all, 'light') + ' at provisional places (not measured yet)'
    : n(all, 'light') + ' placed' + (guessed ? ', ' + guessed.toLocaleString('en-US') + ' of them provisionally (not measured yet)' : '');
  return 'Ceiling: ' + places + (c.unseen ? ', ' + c.unseen.toLocaleString('en-US') + ' not seen' : '') + ', ' + n(c.zones.length, 'zone');
}
