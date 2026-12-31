// The rig room (/live/rig/): the rig file's reading and writing, the two ways it is kept, and what the values on the DMX
// line make of a light through its profile. Everything here is made up.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { DARK, follow, Identify, lightOf, lightsOf, mean, screenColour, Values, whiteOf } from '../src/rig/dmx';
import { anglesOf, turnOf } from '../src/rig/room';
import { another, bringIn, defaultRig, Fixture, merge, outside, parseRig, Rig, rigText } from '../src/rig/rig';
import { bridgeOf } from '../src/bridge';
import { browser, findStore } from '../src/rig/store';

type Any = { [key: string]: any };
/** The default rig as text, with something done to it. */
function changed(how: (rig: Any) => void): string { const r = defaultRig() as Any; how(r); return JSON.stringify(r); }
function big(r: Any): Any { return r.fixtures.find(function (f: Any) { return f.kind === 'bigbar'; }); }

const GOOD: Array<[string, string]> = [
  ['the rig a new room starts with', rigText(defaultRig())],
  ['no lights at all', changed(function (r) { r.fixtures = []; })],
  ['two lights on one address (they do the same)', changed(function (r) { r.fixtures[1].address = r.fixtures[0].address; })],
  ['a profile nobody has written down yet', changed(function (r) { r.fixtures[0].profile = 'new'; })],
  ['a head that turns by 630 degrees', changed(function (r) { r.profiles['head-wash'].panRange = 630; })],
];
for (const [what, text] of GOOD) test('a rig file with ' + what + ' is read, and written again as it was read', function () {
  assert.deepEqual(JSON.parse(rigText(parseRig(text))), JSON.parse(text));
});
test('a rig file with a big bar without a length: it is a metre long', function () {
  assert.equal(big(parseRig(changed(function (r) { delete big(r).length; }))).length, 1);
});

test('a rig file from before anybody knew the heads\' channels gets them; a list of its own, and a name nobody knows, stay as they are', function () {
  const p = parseRig(changed(function (r) { r.profiles['head-wash'].channels = []; r.profiles.bigbar.channels = ['white']; r.profiles.mine = { channels: [] }; })).profiles;
  assert.deepEqual([p['head-wash'].channels, p.bigbar.channels, p.mine.channels], [defaultRig().profiles['head-wash'].channels, ['white'], []]);
});

const BAD: Array<[string, string, RegExp]> = [
  ['nothing in it', '', /not JSON/],
  ['half a file', rigText(defaultRig()).slice(0, 400), /not JSON/],
  ['a list', '[]', /not a rig file/],
  ['null', 'null', /not a rig file/],
  ['another file of the show', '{"tracks": []}', /version 1/],
  ['a later version', changed(function (r) { r.v = 2; }), /version 1/],
  ['a square room', changed(function (r) { r.room.shape = 'square'; }), /room\.shape/],
  ['a room of no size', changed(function (r) { r.room.radius = 0; }), /room\.radius must be more/],
  ['no booth', changed(function (r) { delete r.booth; }), /booth is missing/],
  ['no lights', changed(function (r) { delete r.fixtures; }), /fixtures is not a list/],
  ['a light that is null', changed(function (r) { r.fixtures[2] = null; }), /light 3/],
  ['a light with no id', changed(function (r) { delete r.fixtures[0].id; }), /light 1 has no id/],
  ['two lights of one name', changed(function (r) { r.fixtures[1].id = 'bar1'; }), /two lights are called bar1/],
  ['a kind nobody knows', changed(function (r) { r.fixtures[0].kind = 'laser'; }), /bar1\.kind/],
  ['a place that is a word', changed(function (r) { r.fixtures[0].x = '3'; }), /bar1\.x is not a number/],
  ['a place that is null (NaN, written)', changed(function (r) { r.fixtures[0].z = null; }), /bar1\.z is not a number/],
  ['address 0', changed(function (r) { r.fixtures[0].address = 0; }), /bar1\.address/],
  ['address 513', changed(function (r) { r.fixtures[0].address = 513; }), /bar1\.address/],
  ['address 1.5', changed(function (r) { r.fixtures[0].address = 1.5; }), /bar1\.address/],
  ['a big bar of no length', changed(function (r) { big(r).length = 0; }), /bigbar1\.length/],
  ['channels that are not names', changed(function (r) { r.profiles['bar-rgbw'].channels = [1, 2]; }), /bar-rgbw\.channels/],
  ['no profiles', changed(function (r) { delete r.profiles; }), /profiles is missing/],
];
for (const [what, text, says] of BAD) test('a rig file with ' + what + ' is refused, and the reason names it', function () { assert.throws(function () { parseRig(text); }, says); });

test('a field another program added lives through reading and writing', function () {
  const rig = parseRig(changed(function (r) { r.universe = 0; r.fixtures[3].note = 'on a speaker'; r.profiles['bar-rgbw'].maker = 'x'; }));
  const again = JSON.parse(rigText(rig)) as Any;
  assert.deepEqual([again.universe, again.fixtures[3].note, again.profiles['bar-rgbw'].maker], [0, 'on a speaker', 'x']);
});

test('the rig a new room starts with: every light inside the room, no two on the same channels, left ones left of the booth', function () {
  const rig = defaultRig();
  rig.fixtures.forEach(function (f) { assert.ok(Math.hypot(f.x, f.z) < rig.room.radius && f.y < rig.room.height, f.id); });
  const starts = rig.fixtures.map(function (f) { return f.address; }).sort(function (a, b) { return a - b; });
  starts.slice(1).forEach(function (a, i) { assert.ok(a - starts[i] >= 10, a + ' after ' + starts[i]); });
  const side = function (kind: string): string { return rig.fixtures.filter(function (f) { return f.kind === kind; }).map(function (f) { return f.x < 0 ? 'L' : f.x > 0 ? 'R' : 'M'; }).join(''); };
  assert.deepEqual([side('bar'), side('head'), side('bigbar')], ['LLLRRRR', 'LLLLRRR', 'M']);
});

test('one more light gets a free name and free channels, also when its kind is new to an older file', function () {
  const rig = defaultRig();
  rig.fixtures = rig.fixtures.filter(function (f) { return f.id !== 'bar3' && f.kind !== 'bigbar'; });
  delete rig.profiles.bigbar;
  const bar = another(rig, 'bar'), over = another(rig, 'bigbar');
  assert.deepEqual([bar.id, bar.address, bar.profile], ['bar3', 21, 'bar-rgbw']);
  assert.deepEqual([over.id, over.address, over.y, over.length, rig.profiles[over.profile].channels.length], ['bigbar1', 301, 2.5, 1, 16]);
  parseRig(rigText(rig));
});

test('one more light never shares a channel with one that is there, however wide its profile is', function () {
  const rig = defaultRig(), wide = function (f: Fixture): number { return rig.profiles[f.profile].channels.length; };
  assert.equal(another(rig, 'bigbar').address, 321, 'the first big bar has 301 to 316');
  assert.equal(another(rig, 'head').address, 171);
  for (let i = 0; i < 24; i++) another(rig, (['bigbar', 'bar', 'head'] as const)[i % 3]);
  const all = rig.fixtures.slice().sort(function (a, b) { return a.address - b.address; });
  all.forEach(function (f, i) { assert.ok(f.address + wide(f) - 1 <= 512, f.id); if (i) assert.ok(f.address >= all[i - 1].address + wide(all[i - 1]), f.id + ' on ' + f.address + ' and ' + all[i - 1].id + ' on ' + all[i - 1].address); });
  parseRig(rigText(rig));
});

test('a room that is too small names what stands outside and moves nothing; asked to, it brings that in and leaves alone what fits', function () {
  assert.deepEqual(outside(defaultRig()), []);
  for (const radius of [5, 4, 3, 1]) {
    const rig = defaultRig(), before = defaultRig();
    rig.room.radius = radius; rig.room.height = 2.4;
    const out = outside(rig);
    assert.ok(out.includes('bar1') && out.includes('bigbar1'), radius + ': ' + out);
    assert.deepEqual(rig.fixtures, before.fixtures);
    bringIn(rig);
    assert.deepEqual(outside(rig), []);
    [rig.booth, rig.audience, ...rig.fixtures].forEach(function (o, i) {
      const was = [before.booth, before.audience, ...before.fixtures][i];
      if (Math.hypot(was.x, was.z) <= radius - 0.05) assert.deepEqual([o.x, o.z], [was.x, was.z]);
    });
    parseRig(rigText(rig));
  }
  const four = defaultRig(); four.room.radius = 4; bringIn(four);
  const r = function (id: string): number { const f = four.fixtures.find(function (x) { return x.id === id; })!; return Math.hypot(f.x, f.z); };
  assert.ok(Math.abs(r('bar1') - 3.95) < 0.02 && Math.abs(r('head1') - 2.85) < 0.02, 'the heads are still 1.1 m before the bars');
});

/** The default rig with one thing done to it, as three hands do it: before, here, there; and what must come of it. */
const HANDS: Array<[string, (r: Any) => void, (r: Any) => void, (r: Any) => void]> = [
  ['nothing done here: it is as there', function () { /* */ }, function (r) { r.fixtures[0].x = 1; r.fixtures.pop(); r.room.radius = 5; }, function (r) { r.fixtures[0].x = 1; r.fixtures.pop(); r.room.radius = 5; }],
  ['nothing done there: it is as here', function (r) { r.fixtures[1].z = 2; r.fixtures.shift(); }, function () { /* */ }, function (r) { r.fixtures[1].z = 2; r.fixtures.shift(); }],
  ['two lights moved, one by each', function (r) { r.fixtures[0].x = 1; }, function (r) { r.fixtures[4].x = 2; }, function (r) { r.fixtures[0].x = 1; r.fixtures[4].x = 2; }],
  ['one light: moved here, its address corrected there', function (r) { r.fixtures[0].x = 1; }, function (r) { r.fixtures[0].address = 200; }, function (r) { r.fixtures[0].x = 1; r.fixtures[0].address = 200; }],
  ['the same number by both: this one', function (r) { r.fixtures[0].x = 1; }, function (r) { r.fixtures[0].x = 2; }, function (r) { r.fixtures[0].x = 1; }],
  ['a profile written down there, a light moved here', function (r) { r.fixtures[8].x = 1; }, function (r) { r.profiles['head-wash'].channels = ['red']; }, function (r) { r.fixtures[8].x = 1; r.profiles['head-wash'].channels = ['red']; }],
  ['removed here, untouched there', function (r) { r.fixtures.splice(2, 1); }, function (r) { r.booth.x = 1; }, function (r) { r.fixtures.splice(2, 1); r.booth.x = 1; }],
  ['removed there, moved here: it stays', function (r) { r.fixtures[14].x = 1; }, function (r) { r.fixtures.pop(); }, function (r) { r.fixtures[14].x = 1; }],
  ['one more light by each', function (r) { another(r as Rig, 'bar'); }, function (r) { another(r as Rig, 'head'); }, function (r) { another(r as Rig, 'head'); another(r as Rig, 'bar'); }],
];
for (const [what, here, there, want] of HANDS) test('two hands on one rig: ' + what, function () {
  const made = function (how: (r: Any) => void): Rig { return parseRig(changed(how)); }, base = defaultRig();
  assert.deepEqual(parseRig(rigText(merge(base, made(here), made(there)))), made(want));
  assert.deepEqual(base, defaultRig());
});

test('kept in the browser: a new rig keeps the one before, and one that cannot be read is put aside, not lost', async function () {
  const held = new Map<string, string>();
  const at = { getItem: function (k: string) { return held.has(k) ? held.get(k)! : null; }, setItem: function (k: string, v: string) { held.set(k, v); } };
  const store = browser(at, function (t) { try { parseRig(t); return false; } catch (e) { return true; } });
  const one = rigText(defaultRig()), two = one.replace('"radius": 6', '"radius": 7'), three = one.replace('"radius": 6', '"radius": 8');
  assert.equal(await store.read(), null);
  await store.write(one); await store.write(two);
  assert.deepEqual([held.get('aphex-rig'), held.get('aphex-rig-before')], [two, one]);
  held.set('aphex-rig', '{"half');
  await store.write(three);
  assert.deepEqual([held.get('aphex-rig'), held.get('aphex-rig-before'), held.get('aphex-rig-unreadable')], [three, one, '{"half']);
});

/** What a server answers: GET rig.json, PUT dmx.json with nothing in it; and what the page makes of it. */
const SERVERS: Array<[string, [number, string], number, string, boolean, boolean]> = [
  ['the one for setting up', [200, 'application/json'], 400, 'on this Mac', true, true],
  ['the same without a rig yet', [204, ''], 400, 'on this Mac', true, true],
  ['the deck bridge, in a show', [200, 'application/json; charset=UTF-8'], 405, 'on this Mac', true, false],
  ['a plain one', [404, 'text/html'], 405, 'in this browser', false, false],
  ['one that answers every path with a page', [200, 'text/html'], 200, 'in this browser', false, false],
];
for (const [what, [status, type], put, where, line, mayLight] of SERVERS) test('where the rig is kept, and whether a real light may be lit: ' + what, async function () {
  const g = globalThis as Any, was = g.fetch, had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), sent: string[] = [];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: function () { return null; }, setItem: function () { /* */ } } });
  g.fetch = async function (url: string, o: Any) {
    if (o && o.method) { sent.push(o.method + ' ' + url + ' ' + JSON.stringify(o.body)); return new Response('', { status: put }); }
    return new Response(status === 204 ? null : '{}', { status, headers: { 'content-type': type } });
  };
  try {
    const s = await findStore(function () { return false; }, bridgeOf(new URL('http://127.0.0.1:17352/live/rig/')));
    assert.deepEqual([s.where, !!s.line, s.mayLight], [where, line, mayLight]);
    assert.deepEqual(sent, line ? ['PUT /local/dmx.json ""'] : [], 'asked once, with no values');
  } finally { g.fetch = was; if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete g.localStorage; }
});

test('a light\'s angles: out of a rotation come the angles that make the same one, straight up and down too', function () {
  for (const pitch of [-90, -45, 0, 30, 90]) for (const yaw of [-170, -52, 0, 45, 90]) for (const roll of [0, 20, -90]) {
    const q = turnOf({ yaw, pitch, roll }), a = anglesOf(q);
    assert.ok(q.angleTo(turnOf(a)) < 0.003, JSON.stringify({ yaw, pitch, roll, a }));
    if (Math.abs(pitch) < 90) assert.deepEqual(a, { yaw, pitch, roll });
  }
  const out = function (p: { yaw: number; pitch: number; roll: number }): number[] { return new THREE.Vector3(0, 0, 1).applyQuaternion(turnOf(p)).toArray().map(function (v) { return Math.round(v) || 0; }); };
  assert.deepEqual([out({ yaw: 0, pitch: 0, roll: 0 }), out({ yaw: 0, pitch: 90, roll: 0 }), out({ yaw: 90, pitch: 0, roll: 0 })], [[0, 0, 1], [0, 1, 0], [1, 0, 0]]);
});

const BAR = ['red', 'green', 'blue', 'white'], HEAD = ['pan', 'tilt', 'dimmer', 'red', 'green', 'blue', 'white', 'strobe'], FINE = ['pan', 'pan-fine', 'tilt', 'tilt-fine', 'red'];
function at(address: number): Fixture { return { id: 'a', kind: 'bar', address, profile: 'p', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }; }
/** What is on the line, for a light on `address` with these channels: what it gives [r, g, b, pan, tilt]. */
const MAPPED: Array<[string, string[], number, Values, Array<number | null>]> = [
  ['nothing', BAR, 1, {}, [0, 0, 0, null, null]],
  ['red', BAR, 1, { 1: 255 }, [1, 0, 0, null, null]],
  ['the last channel before it and the first after it are not its own', BAR, 11, { 10: 255, 15: 255 }, [0, 0, 0, null, null]],
  ['yellow at an address of its own', BAR, 11, { 11: 255, 12: 204 }, [1, 0.8, 0, null, null]],
  ['white adds to all three', BAR, 1, { 1: 255, 4: 255 }, [2, 1, 1, null, null]],
  ['a value too large, and one that is no number', BAR, 1, { 1: 999, 2: 'x' as unknown as number }, [1, 0, 0, null, null]],
  ['a dimmer that is shut', HEAD, 1, { 1: 128, 4: 255 }, [0, 0, 0, 0.5 / 255 * 540, -90]],
  ['a dimmer a fifth open, turned all the way', HEAD, 1, { 1: 255, 2: 255, 3: 51, 6: 255 }, [0, 0, 0.2, 270, 90]],
  ['fine channels: all of both is the end of the way', FINE, 1, { 1: 255, 2: 255, 3: 0, 4: 0, 5: 255 }, [1, 0, 0, 270, -90]],
  ['a profile nobody has filled in', [], 1, { 1: 255 }, [0, 0, 0, null, null]],
];
for (const [what, channels, address, values, want] of MAPPED) test('from the line to a light: ' + what, function () {
  const l = lightOf(at(address), { channels }, values);
  assert.equal(l.sections.length, 1);
  [l.sections[0].r, l.sections[0].g, l.sections[0].b, l.pan, l.tilt].forEach(function (v, i) { if (want[i] === null) assert.equal(v, null); else assert.ok(v !== null && Math.abs(v - want[i]!) < 1e-6, i + ': ' + v + ', not ' + want[i]); });
});
test('from the line to a light: every light of a rig, one without a profile dark, and a head with ways of its own', function () {
  const rig: Rig = defaultRig();
  rig.fixtures[1].profile = 'none';
  rig.profiles['head-wash'] = { channels: HEAD, panRange: 360, tiltRange: 270 };
  const l = lightsOf(rig, { 1: 255, 11: 255, 101: 255, 102: 0 });
  assert.equal(l.size, rig.fixtures.length);
  assert.deepEqual([l.get('bar1')!.sections[0].r, l.get('bar2'), l.get('head1')!.pan, l.get('head1')!.tilt], [1, DARK, 180, -135]);
});
test('a light with sections: a colour named again begins the next one, from the left, and one dimmer is over all', function () {
  const rgba = ['red', 'green', 'blue', 'amber'], of = function (channels: string[], values: Values): number[][] { return lightOf(at(301), { channels }, values).sections.map(function (c) { return [c.r, c.g, c.b]; }); };
  const three = rgba.concat(rgba, rgba, 'strobe', 'unknown', 'unknown', 'dimmer');
  assert.deepEqual(defaultRig().profiles.bigbar.channels, three);
  assert.deepEqual(of(three, { 301: 255, 306: 255, 311: 255, 316: 255 }), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  assert.deepEqual(of(three, { 312: 255, 316: 51 }), [[0, 0, 0], [0, 0, 0], [0.2, 0.55 * 0.2, 0]]);
  assert.deepEqual(of(three, { 301: 255, 306: 255 }), [[0, 0, 0], [0, 0, 0], [0, 0, 0]], 'dark without its dimmer');
  assert.deepEqual(of(['red', 'red', 'red'], { 302: 255 }), [[0, 0, 0], [1, 0, 0], [0, 0, 0]]);
  assert.deepEqual(mean(lightOf(at(1), { channels: rgba.concat(rgba) }, { 1: 255 })), { r: 0.5, g: 0, b: 0 });
});
test('the colour on the screen: dark is none, full is full, faint can still be seen', function () {
  const c = function (r: number, g: number, b: number): string { return screenColour({ r, g, b }); };
  assert.deepEqual([c(0, 0, 0), c(1, 0, 0), c(2, 2, 2)], ['', 'rgb(255,0,0)', 'rgb(255,255,255)']);
  assert.equal(c(0.004, 0, 0), c(0.25, 0, 0));
});

test('to light a light white: its white LEDs and its dimmer full, no strobe, and its aim is left alone', function () {
  assert.deepEqual(whiteOf(at(31), { channels: BAR }), { 31: 0, 32: 0, 33: 0, 34: 255 });
  assert.deepEqual(whiteOf(at(101), { channels: HEAD }), { 103: 255, 104: 0, 105: 0, 106: 0, 107: 255, 108: 0 });
  assert.deepEqual(whiteOf(at(1), { channels: ['red', 'green', 'blue', 'amber'] }), { 1: 255, 2: 255, 3: 255, 4: 255 }, 'without white LEDs');
  const rig = defaultRig(), by = function (id: string): Values | null { const f = rig.fixtures.find(function (x) { return x.id === id; })!; return whiteOf(f, rig.profiles[f.profile]); };
  assert.deepEqual([by('head1'), by('bigbar1')], [{ 103: 255, 104: 0, 105: 0, 106: 0, 107: 255 }, { 301: 255, 302: 255, 303: 255, 304: 255, 305: 255, 306: 255, 307: 255, 308: 255, 309: 255, 310: 255, 311: 255, 312: 255, 313: 0, 316: 255 }], 'nothing is sent to a channel nobody knows');
  assert.equal(whiteOf(at(101), { channels: [] }), null);
  assert.equal(whiteOf(at(101), { channels: ['dimmer', 'pan'] }), null, 'a dimmer alone is no colour');
  assert.equal(whiteOf(at(101), undefined), null);
});

/** Lets every promise that can go on do so. */
async function settle(): Promise<void> { for (let i = 0; i < 40; i++) await Promise.resolve(); }
function line(v: Values): { now: Values; lost: boolean; read(): Promise<Values>; write(x: Values): Promise<void> } {
  return {
    now: v, lost: false,
    read: async function () { if (this.lost) throw new Error('gone'); return Object.assign({}, this.now); },
    write: async function (x) { if (this.lost) throw new Error('gone'); this.now = x; },
  };
}
/** A test with the clock in its own hand. */
function timed(what: string, how: () => Promise<void>): void {
  test(what, async function () {
    mock.timers.enable({ apis: ['setTimeout'] });
    try { await how(); } finally { mock.timers.reset(); }
  });
}
/** Asks for it and lets the dark moment before it pass. */
async function ask(id: Identify, set: Values): Promise<void> { const p = id.start(set); p.catch(function () { /* the caller's */ }); await settle(); mock.timers.tick(400); await settle(); return p; }
/** A server whose lamps get a new frame every 25 ms, the first `phase` ms after the page began, and that takes `answers` ms for an answer; and what the page hears in half a second. */
async function heardFrom(phase: number, answers: number): Promise<{ asked: number; most: number; late: number[] }> {
  let ms = 0, frame = -1, open = 0, asked = 0, most = 0;
  const came: number[] = [], late: number[] = [];
  follow({
    read: async function () {
      asked++; most = Math.max(most, ++open);
      const now = { 1: frame + 1 };
      await new Promise(function (go) { setTimeout(go, answers); });
      open--;
      return now;
    },
  }, function (now) { for (let i = late.length; i < now[1]; i++) late.push(i === now[1] - 1 ? ms - came[i] : Infinity); }, function (e) { throw e; });
  for (; ms < 575; ms++) {
    if (ms % 25 === phase) { frame++; came.push(ms); }
    await settle();
    mock.timers.tick(1);
  }
  await settle();
  return { asked, most, late: late.slice(0, 20) };
}
for (const answers of [1, 3, 8]) timed('the line is read at the lamps\' own rate: each of their forty frames a second is heard, soon, whatever moment it comes in; an answer takes ' + answers + ' ms', async function () {
  for (let phase = 0; phase < 25; phase++) {
    const s = await heardFrom(phase, answers);
    assert.equal(s.late.length, 20);
    assert.ok(Math.max(...s.late) <= 17 + answers, 'phase ' + phase + ': heard after ' + Math.max(...s.late) + ' ms (Infinity: never)');
  }
});
timed('a slow server is asked one thing at a time', async function () {
  const s = await heardFrom(0, 60);
  assert.equal(s.most, 1);
  assert.ok(s.asked >= 9, 'and again as soon as it has answered: ' + s.asked);
});
timed('a server that is gone is asked ten times a second, and heard again when it is back', async function () {
  const l = line({ 7: 7 }), heard: Values[] = [], why: unknown[] = [];
  let asked = 0;
  l.lost = true;
  follow({ read: function () { asked++; return l.read(); } }, function (now) { heard.push(now); }, function (e) { why.push(e); });
  for (let i = 0; i < 1000; i++) { await settle(); mock.timers.tick(1); }
  assert.ok(asked >= 9 && asked <= 11, asked + ' times');
  assert.deepEqual([why.length, heard.length], [asked, 0]);
  l.lost = false;
  for (let i = 0; i < 100; i++) { await settle(); mock.timers.tick(1); }
  await settle();
  assert.deepEqual(heard[0], { 7: 7 });
});
timed('Identify: a light that is white already goes dark first, so that it answers too', async function () {
  const l = line({ 4: 255 }), id = new Identify(l), p = id.start({ 1: 0, 4: 255 });
  await settle();
  assert.deepEqual(l.now, { 1: 0, 4: 0 });
  l.now[9] = 9; // set by another hand in that moment
  mock.timers.tick(400); await p;
  assert.deepEqual(l.now, { 1: 0, 4: 255, 9: 9 });
  mock.timers.tick(3100); await settle();
  assert.deepEqual(l.now, { 4: 255, 9: 9 });
});
timed('Identify: a page that closes in the dark moment puts the light back too', async function () {
  const l = line({ 4: 200 }), id = new Identify(l);
  id.start({ 4: 255 }); await settle(); id.leave(l.now); await settle();
  assert.deepEqual(l.now, { 4: 200 });
});
timed('Identify: lit for its time, then exactly what stood there; the next one ends the one before', async function () {
  const l = line({ 1: 40, 21: 255 }), id = new Identify(l, 3000);
  await ask(id, { 1: 255, 2: 255 });
  assert.deepEqual(l.now, { 1: 255, 2: 255, 21: 255 });
  mock.timers.tick(2900); await settle();
  assert.deepEqual(l.now, { 1: 255, 2: 255, 21: 255 });
  mock.timers.tick(200); await settle();
  assert.deepEqual(l.now, { 1: 40, 21: 255 });
  await ask(id, { 1: 255 }); mock.timers.tick(1000); await ask(id, { 11: 255 });
  assert.deepEqual(l.now, { 1: 40, 11: 255, 21: 255 }, 'the first is back before its time');
  mock.timers.tick(2100); await settle();
  assert.equal(l.now[11], 255, 'and its clock does not end the second');
  await ask(id, { 11: 255 }); mock.timers.tick(3100); await settle();
  assert.deepEqual(l.now, { 1: 40, 21: 255 }, 'the same one twice ends dark too');
});
timed('Identify: what another hand set meanwhile stays', async function () {
  const l = line({}), id = new Identify(l, 3000);
  await ask(id, { 1: 255, 2: 255 });
  l.now = { 1: 100, 2: 255, 9: 9 };
  mock.timers.tick(3100); await settle();
  assert.deepEqual(l.now, { 1: 100, 9: 9 });
});
timed('Identify: a line that cannot be reached is said, and what was lit is put back as soon as it can', async function () {
  const said: unknown[] = [], l = line({ 5: 5 }), id = new Identify(l, 3000, function (e) { said.push(e); });
  l.lost = true;
  await assert.rejects(ask(id, { 1: 255 }), /gone/);
  l.lost = false;
  await ask(id, { 1: 255 }); l.lost = true;
  mock.timers.tick(3100); await settle();
  mock.timers.tick(1100); await settle();
  assert.deepEqual([said.length, l.now], [2, { 1: 255, 5: 5 }]);
  l.lost = false;
  mock.timers.tick(1100); await settle();
  assert.deepEqual([l.now, said[2]], [{ 5: 5 }, null]);
  await ask(id, { 1: 255 }); l.lost = true;
  await assert.rejects(ask(id, { 2: 255 }), /gone/, 'the next one cannot be lit');
  l.lost = false;
  mock.timers.tick(1100); await settle();
  assert.deepEqual(l.now, { 5: 5 }, 'and the first one is still put back');
});
timed('Identify: a page that closes puts the light back at once', async function () {
  const l = line({ 1: 7 }), id = new Identify(l);
  await ask(id, { 1: 255 }); id.leave(l.now); await settle();
  assert.deepEqual(l.now, { 1: 7 });
});

test('the page: it loads nothing from elsewhere, and every element its script asks for is there', function () {
  const page = fs.readFileSync('live/rig/index.html', 'utf8'), script = fs.readFileSync('src/rig/main.ts', 'utf8');
  assert.doesNotMatch(page.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, ''), /https?:/);
  const asked = Array.from(script.matchAll(/\bel(?:<\w+>)?\('([\w-]+)'\)/g), function (m) { return m[1]; }).filter(function (id) { return id !== 'profile'; });
  assert.ok(asked.length > 20);
  asked.forEach(function (id) { assert.ok(page.includes('id="' + id + '"'), id); });
});
