// The rig: which lights hang or stand where in the room, with their DMX addresses, as one JSON file (its shape is in the
// README, "The rig room"). The editor at /live/rig/ writes it, and whatever drives the lights reads it. This file knows the
// shape and nothing else: no page, no three.js, no store.
//
// Metres and degrees; y is up and the room's centre is 0, 0. What is turned by nothing looks along +z, and a positive yaw
// turns it towards +x. A light's x, y, z is the spot it stands on: y is 0 on the floor and more on a speaker or a truss.

/** A small bar and a moving head stand somewhere; a big bar hangs, and is as long as it is; a stick stands upright on its foot and shines all round. */
export type Kind = 'bar' | 'head' | 'bigbar' | 'stick';
export const KINDS: Kind[] = ['bar', 'head', 'bigbar', 'stick'];
/** Metres: how tall a stick is, and how much of that, at its lower end, is its foot and gives no light. */
export const STICK = { tall: 1.55, foot: 0.08 };
export interface Fixture {
  id: string; kind: Kind;
  /** The DMX channel, from 1, of the first thing its profile names. */
  address: number;
  /** A name in Rig.profiles. */
  profile: string;
  x: number; y: number; z: number;
  /** Turned about its own way out (roll), then up from the horizontal (pitch: 90 shines at the ceiling), then about the vertical (yaw). */
  yaw: number; pitch: number; roll: number;
  /** Metres from end to end, of a big bar only. */
  length?: number;
}
/** What each channel of a kind of light does, in order, by name; empty while nobody knows. `panRange` and `tiltRange`: degrees a head turns from 0 to 255, less than 0 when it turns the other way. A light with sections names its colours again for each of them, from left to right as one sees who looks into it; a stick from its foot up, or, with `first` "top", from its top down. */
export interface Profile { channels: string[]; panRange?: number; tiltRange?: number; first?: 'top' }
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

export function part(of: Loose, key: string, where: string): Loose {
  const v = of[key];
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(where + key + ' is missing');
  return v as Loose;
}
export function numbers(of: Loose, where: string, keys: string[], above = -Infinity): void {
  keys.forEach(function (k) {
    const v = of[k];
    if (typeof v !== 'number' || !isFinite(v)) throw new Error(where + '.' + k + ' is not a number');
    if (v <= above) throw new Error(where + '.' + k + ' must be more than ' + above);
  });
}

/** How far up a stick its section `k` of `n` is, 0 at the foot to 1 at the top; `first`: its profile's. */
export function upStick(first: Profile['first'], k: number, n: number): number { const at = (k + 0.5) / n; return first === 'top' ? 1 - at : at; }

/** Whether two sticks are one lamp that stands in two places: they hear the same channels and understand the same by them. */
export function alike(a: Fixture, b: Fixture): boolean { return a.kind === 'stick' && b.kind === 'stick' && a.address === b.address && a.profile === b.profile; }
/**
 * Whose channels this stick lies on, by name: another light's, the ceiling's (`zones`: three channels each), or those of a stick before it in the rig that
 * is played and shows something else. The channels are theirs, and it is not played: an address typed wrong at a stick must not cost any other light its values.
 */
export function beneath(rig: Rig, f: Fixture, zones: Array<{ address: number }> = []): string[] {
  const last = function (g: Fixture): number { const p = rig.profiles[g.profile]; return g.address + Math.max(1, p ? p.channels.length : 1) - 1; }, me = rig.fixtures.indexOf(f);
  if (f.kind !== 'stick') return [];
  return rig.fixtures.filter(function (g, i) { return g !== f && g.address <= last(f) && last(g) >= f.address && (g.kind !== 'stick' || (i < me && !alike(f, g) && !beneath(rig, g, zones).length)); }).map(function (g) { return g.id; })
    .concat(zones.some(function (z) { return z.address <= last(f) && z.address + 2 >= f.address; }) ? 'the ceiling' : []);
}

/** The rig in this text, or an error that says in plain words what is wrong with it. What it does not know it leaves in place, so that a field another program added lives through a save. */
export function parseRig(text: string): Rig {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { throw new Error('this is no rig file (not JSON' + (/ at position \d+/.exec((e as Error).message) || [''])[0] + ')'); }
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
  const named = part(rig, 'profiles', ''), known = everyProfile();
  Object.keys(named).forEach(function (name) {
    const p = part(named, name, 'profiles.'), c = p.channels;
    if (!Array.isArray(c) || c.some(function (x) { return typeof x !== 'string'; })) throw new Error('profiles.' + name + '.channels is not a list of names');
    numbers(p, 'profiles.' + name, ['panRange', 'tiltRange'].filter(function (k) { return k in p; }));
    if (!c.length && known[name]) p.channels = known[name].channels; // written down before anybody knew
  });
  if (!Array.isArray(rig.fixtures)) throw new Error('fixtures is not a list');
  // The sticks have a list of their own in the file: a page from before there were any leaves it alone and plays all the others, where a kind it does not know would cost it the whole rig
  if ('sticks' in rig) {
    if (!Array.isArray(rig.sticks)) throw new Error('sticks is not a list');
    rig.fixtures = rig.fixtures.concat(rig.sticks.map(function (f: unknown) { return typeof f === 'object' && f !== null ? Object.assign({}, f, { kind: 'stick' }) : f; }));
    delete rig.sticks;
  }
  const seen = new Set<unknown>();
  (rig.fixtures as Loose[]).forEach(function (f, i) {
    if (typeof f !== 'object' || f === null) throw new Error('light ' + (i + 1) + ' is not a light');
    if (typeof f.id !== 'string' || !f.id) throw new Error('light ' + (i + 1) + ' has no id');
    if (seen.has(f.id)) throw new Error('two lights are called ' + f.id);
    seen.add(f.id);
    if (KINDS.indexOf(f.kind as Kind) < 0) throw new Error(f.id + '.kind is none of ' + KINDS.join(', '));
    if (!isAddress(f.address)) throw new Error(f.id + '.address is not a whole number from 1 to ' + LAST);
    if (typeof f.profile !== 'string') throw new Error(f.id + '.profile is not a name');
    numbers(f, f.id, ['x', 'y', 'z', 'yaw', 'pitch', 'roll']);
    if (f.kind === 'bigbar' && !('length' in f)) f.length = BIG;
    if ('length' in f) numbers(f, f.id, ['length'], 0);
  });
  return raw as Rig;
}

export function isAddress(v: unknown): boolean { return typeof v === 'number' && Math.floor(v) === v && v >= 1 && v <= LAST; }

export function rigText(rig: Rig): string {
  const is = function (f: Fixture): boolean { return f.kind === 'stick'; }, sticks = rig.fixtures.filter(is);
  return JSON.stringify(sticks.length ? Object.assign({}, rig, { fixtures: rig.fixtures.filter(function (f) { return !is(f); }), sticks }) : rig, null, 2) + '\n';
}

/** What a light of each kind starts with: its profile, and the address of the first one. */
const START: { [kind in Kind]: { profile: string; address: number } } = {
  bar: { profile: 'bar-rgbw', address: 1 }, head: { profile: 'head-wash', address: 101 }, bigbar: { profile: 'bigbar', address: 301 },
  stick: { profile: 'stick-48', address: 171 },
};
/** The profiles of the first three. What the unknown channels do is not known: nothing sends them anything. */
function profiles(): Rig['profiles'] {
  return {
    'bar-rgbw': { channels: ['red', 'green', 'blue', 'white'] },
    'head-wash': { channels: ['pan', 'tilt', 'dimmer', 'red', 'green', 'blue', 'white', 'unknown', 'unknown'] },
    bigbar: { channels: ['red', 'green', 'blue', 'amber', 'red', 'green', 'blue', 'amber', 'red', 'green', 'blue', 'amber', 'strobe', 'unknown', 'unknown', 'dimmer'] },
  };
}
/** And a stick's, which a rig has only when it has one: sixteen sections of red, green and blue. It has no strobe, no dimmer and no programme that a wrong value could start. */
function everyProfile(): Rig['profiles'] {
  const channels: string[] = [];
  for (let k = 0; k < 16; k++) channels.push('red', 'green', 'blue');
  return Object.assign(profiles(), { 'stick-48': { channels } });
}
const BIG = 1; // metres: a big bar's length until somebody measures it

function cm(v: number): number { return Math.round(v * 100) / 100 || 0; }

/** A light at `angle` degrees round the room from straight behind the booth (more is to the right), `r` from the middle, facing in. */
function around(kind: Kind, id: string, address: number, angle: number, r: number): Fixture {
  const a = angle * Math.PI / 180;
  return {
    id, kind, address, profile: START[kind].profile, x: cm(r * Math.sin(a)), y: 0, z: cm(-r * Math.cos(a)),
    yaw: -angle, pitch: kind === 'bar' ? 90 : 0, roll: 0,
  };
}

/** A big bar over the booth, looking the way the booth looks. */
function over(booth: Booth, room: Rig['room'], id: string, address: number): Fixture {
  return { id, kind: 'bigbar', address, profile: START.bigbar.profile, x: booth.x, y: Math.min(2.5, cm(room.height - 0.2)), z: booth.z, yaw: booth.yaw, pitch: 0, roll: 0, length: BIG };
}

/** The rig a page without a saved one starts from: bars along the wall and heads in front of them, either side of the booth, and a big bar over it. */
export function defaultRig(): Rig {
  const room: Rig['room'] = { shape: 'round', radius: 6, height: 4 }, booth = { x: 0, z: -4, width: 2, depth: 1, height: 1.1, yaw: 0 };
  return {
    v: 1, room, booth,
    audience: { x: 0, z: 1.5 },
    fixtures: [
      ...[-52, -39, -26, 26, 39, 52, 65].map(function (a, i) { return around('bar', 'bar' + (i + 1), START.bar.address + 10 * i, a, 5.4); }),
      ...[-72, -58, -44, -30, 30, 44, 58].map(function (a, i) { return around('head', 'head' + (i + 1), START.head.address + 10 * i, a, 4.3); }),
      over(booth, room, 'bigbar1', START.bigbar.address),
    ],
    profiles: profiles(),
  };
}

const WALL = 0.05; // metres a thing keeps from the wall and the ceiling
/** How far from the middle a thing may be. */
export function reach(rig: Rig): number { return rig.room.radius - WALL; }
function far(o: { x: number; z: number }): number { return Math.hypot(o.x, o.z); }
/** What stands outside the wall or over the ceiling, by name. The page says so and moves nothing by itself: a size typed wrong must not cost a place. */
export function outside(rig: Rig): string[] {
  const most = reach(rig) + 0.005;
  return (far(rig.booth) > most ? ['the booth'] : []).concat(far(rig.audience) > most ? 'the crowd' : [],
    rig.fixtures.filter(function (f) { return far(f) > most || f.y > rig.room.height; }).map(function (f) { return f.id; }));
}
/** Brings all of that in: straight towards the middle, all by the same way, so that rows stay rows. */
export function bringIn(rig: Rig): void {
  const all = [rig.booth, rig.audience, ...rig.fixtures], most = reach(rig), over = Math.max(...all.map(far)) - most;
  all.forEach(function (o) {
    const d = far(o);
    if (d <= most) return;
    const k = Math.max(0, d - over) / d;
    o.x = Math.trunc(o.x * k * 100) / 100 || 0; o.z = Math.trunc(o.z * k * 100) / 100 || 0;
  });
  rig.fixtures.forEach(function (f) { f.y = Math.min(f.y, cm(rig.room.height - WALL)); });
}

type Tree = { [key: string]: unknown };
function isTree(v: unknown): v is Tree { return typeof v === 'object' && v !== null && !Array.isArray(v); }
function same(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }
function merged(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || !isTree(mine) || !isTree(theirs)) return mine;
  const out: Tree = {}, was = isTree(base) ? base : {};
  Object.keys(Object.assign({}, theirs, mine)).forEach(function (k) { const v = merged(was[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; });
  return out;
}
/** Two hands on one rig: what was changed here since `base` stays, down to a single number of a single light, and all else is as it is there. */
export function merge(base: Rig, mine: Rig, theirs: Rig): Rig {
  const byId = function (r: Rig): Tree { return Object.assign({} as Tree, r, { fixtures: r.fixtures.reduce(function (t, f) { t[f.id] = f; return t; }, {} as Tree) }); };
  const m = merged(byId(base), byId(mine), byId(theirs)) as Tree, lights = m.fixtures as Tree;
  return JSON.parse(JSON.stringify(Object.assign(m, { fixtures: Object.keys(lights).map(function (id) { return lights[id]; }) }))) as Rig;
}

/** The first address from `from` on where `wide` channels are free. In steps of ten while there are any, as lights are set by hand and may use more channels than their profile says; then anywhere. */
function free(rig: Rig, from: number, wide: number): number {
  const taken = new Set<number>();
  rig.fixtures.forEach(function (f) { const p = rig.profiles[f.profile]; for (let c = Math.max(1, p ? p.channels.length : 1); c--;) taken.add(f.address + c); });
  for (const [first, step] of [[from, 10], [1, 1]]) for (let a = first; a + wide - 1 <= LAST; a += step) {
    let c = 0;
    while (c < wide && !taken.has(a + c)) c++;
    if (c === wide) return a;
  }
  throw new Error('no ' + wide + ' free DMX channels are left');
}

/**
 * The address of one more stick. They are many channels wide, and what lies from the big bar's on is the big bar's and a ceiling's: when there is no room for
 * one more before that, it goes on the address that the fewest of them have. Those of one address show the same, as one lamp that stands in several places.
 */
function shared(rig: Rig, wide: number): number {
  const at = free(rig, START.stick.address, wide), theirs = rig.fixtures.filter(function (f) { return f.kind === 'stick'; }).map(function (f) { return f.address; });
  if (!theirs.length || (at >= START.stick.address && at + wide <= START.bigbar.address)) return at;
  const many = function (a: number): number { return theirs.filter(function (b) { return b === a; }).length; };
  return theirs.reduce(function (a, b) { return many(b) < many(a) || (many(b) === many(a) && b < a) ? b : a; });
}

/** Puts one more light of this kind into the rig, in the middle of the room (a big bar: over the booth), under the first free name and on channels no other light has (a stick: shared()). */
export function another(rig: Rig, kind: Kind): Fixture {
  let n = 1;
  while (rig.fixtures.some(function (f) { return f.id === kind + n; })) n++;
  const alike = rig.fixtures.filter(function (f) { return f.kind === kind; }), profile = alike.length ? alike[alike.length - 1].profile : START[kind].profile;
  if (!(profile in rig.profiles)) rig.profiles[profile] = everyProfile()[profile] || { channels: [] };
  const wide = Math.max(1, rig.profiles[profile].channels.length), address = kind === 'stick' ? shared(rig, wide) : free(rig, START[kind].address, wide);
  const f = kind === 'bigbar' ? over(rig.booth, rig.room, kind + n, address) : around(kind, kind + n, address, 0, 0);
  f.profile = profile;
  rig.fixtures.push(f);
  return f;
}
