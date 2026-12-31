// The LED ceiling in the rig room (/live/rig/): the ceiling file's reading and every reason to refuse it, the zone and the
// colour of a light, and that nothing of the boxes that drive it gets into the page. Everything here is made up; the
// addresses are this Mac's own (127.).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Ceiling, ceilingLine, fingerprint, parseCeiling, unplaced, zoneColours } from '../src/rig/ceiling';
import { lampColour } from '../src/rig/dmx';
import { defaultRig, rigText } from '../src/rig/rig';
import { bridgeOf } from '../src/bridge';
import { browser, findStore } from '../src/rig/store';

type Any = { [key: string]: any };
/** Three zones; output 2 of box A is one zone, output 3 has a zone for each light, output 1 of box B a light that stays dark. */
function file(how: (f: Any) => void = function () { /* as it is */ }): string {
  const f: Any = {
    v: 1, bind: '127.0.0.1', boxes: { A: '127.0.0.2', B: '127.0.0.3' },
    zones: [{ id: 'c01', address: 317, x: -2, y: 3.9, z: 1 }, { id: 'c02', address: 320, x: 0, y: 3.9, z: 0 }, { id: 'c03', address: 509, x: 2, y: 3.9, z: 1 }],
    runs: [{ box: 'A', output: 2, zone: ['c01', 'c01', 'c01'] }, { box: 'A', output: 3, zone: ['c03', 'c02', 'c01'] }, { box: 'B', output: 1, zone: ['c02', null, 'c02'] }],
    lights: [{ box: 'A', output: 2, light: 3, x: -2.31, y: 3.9, z: 0.84, seen: 3 }],
    unseen: [{ box: 'B', output: 1, light: 3 }],
  };
  how(f);
  return JSON.stringify(f);
}

const ZONES: Array<[string, string, number, number, string | null]> = [
  ['the first of a run that is one zone', 'A', 2, 1, 'c01'],
  ['the last of a run that is one zone', 'A', 2, 3, 'c01'],
  ['the first of a run with a zone for each light: the one nearest the box', 'A', 3, 1, 'c03'],
  ['the second of it', 'A', 3, 2, 'c02'],
  ['the third of it', 'A', 3, 3, 'c01'],
  ['the same number on another box', 'B', 1, 1, 'c02'],
  ['a light the run keeps dark', 'B', 1, 2, null],
  ['a light after the end of its run', 'A', 2, 4, null],
  ['a light of an output that has no run', 'B', 2, 1, null],
];
for (const [what, box, output, light, zone] of ZONES) test('the zone of a ceiling light: ' + what, function () {
  const c = parseCeiling(file(function (f) { f.lights = [{ box, output, light, x: 1, y: 3.8, z: -2 }]; }));
  assert.deepEqual(c.lights, [{ x: 1, y: 3.8, z: -2, zone, guessed: false }]);
});

test('the colour of a zone: red at its address, green and blue after it, also at the end of the line; dark where nothing is', function () {
  const c = parseCeiling(file()), of = function (values: { [channel: string]: number }): Any { return Object.fromEntries(zoneColours(c, values)); };
  assert.deepEqual(of({ 316: 255, 317: 255, 318: 51, 319: 0, 322: 255, 509: 0, 510: 102, 511: 255, 512: 255 }), { c01: { r: 1, g: 0.2, b: 0 }, c02: { r: 0, g: 0, b: 1 }, c03: { r: 0, g: 0.4, b: 1 } });
  assert.deepEqual(of({}), { c01: { r: 0, g: 0, b: 0 }, c02: { r: 0, g: 0, b: 0 }, c03: { r: 0, g: 0, b: 0 } });
});

test('zones without a placed light leave that list one by one as the map fills in', function () {
  const left = function (lights: Any[]): string[] { return unplaced(parseCeiling(file(function (f) { f.lights = lights; }))).map(function (z) { return z.id; }); };
  const at = function (box: string, output: number, light: number): Any { return { box, output, light, x: 0, y: 3.9, z: 0 }; };
  assert.deepEqual(left([]), ['c01', 'c02', 'c03']);
  assert.deepEqual(left([at('A', 2, 1)]), ['c02', 'c03']);
  assert.deepEqual(left([at('A', 2, 1), at('B', 1, 2)]), ['c02', 'c03'], 'a light that stays dark is no place for a zone');
  assert.deepEqual(left([at('A', 3, 1), at('A', 3, 2), at('A', 3, 3)]), []);
});

test('the ceiling in one line', function () {
  const line = function (lights: number, unseen: number, zones: number, guessed = 0): string { return ceilingLine({ lights: Array.from({ length: lights }, function (_, i) { return { x: 0, y: 0, z: 0, zone: null, guessed: i < guessed }; }), unseen, zones: new Array(zones).fill(null) } as Ceiling); };
  assert.equal(line(1134, 16, 24), 'Ceiling: 1,134 lights placed, 16 not seen, 24 zones');
  assert.equal(line(1, 0, 1), 'Ceiling: 1 light placed, 1 zone');
  assert.equal(line(0, 0, 24), 'Ceiling: no light placed yet, 24 zones');
  assert.equal(line(1184, 0, 24, 1184), 'Ceiling: 1,184 lights at provisional places (not measured yet), 24 zones');
  assert.equal(line(1184, 16, 24, 1000), 'Ceiling: 1,184 lights placed, 1,000 of them provisionally (not measured yet), 16 not seen, 24 zones');
});

test('a place nobody has measured is one with seen 0, and only that', function () {
  const guessed = function (seen: unknown): boolean { return parseCeiling(file(function (f) { f.lights[0].seen = seen; })).lights[0].guessed; };
  assert.deepEqual([guessed(0), guessed(1), guessed(3), guessed(undefined)], [true, false, false, false]);
});

test('a lamp that fades never looks darker than one that is off, nor brighter as it is given less; at full it is its own colour', function () {
  // What the eye gets of what the screen shows
  const bright = function (c: number[]): number { return c.reduce(function (n, v, i) { return n + Math.pow(v, 2.2) * [0.2126, 0.7152, 0.0722][i]; }, 0); };
  const off = bright(lampColour({ r: 0, g: 0, b: 0 }));
  for (const [r, g, b] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [1, 0, 1], [0.3, 0, 1], [1, 0.4, 0]]) {
    let last = off;
    for (let v = 1; v <= 255; v++) {
      const now = bright(lampColour({ r: r * v / 255, g: g * v / 255, b: b * v / 255 }));
      assert.ok(now >= last * 0.999 && now >= off * 0.95, [r, g, b] + ' at ' + v + ': ' + now + ' after ' + last + ', off is ' + off);
      last = now * (v > 200 ? 0.95 : 1); // a blue is at the end of what a screen can show
    }
  }
  assert.deepEqual(lampColour({ r: 1, g: 0, b: 0 }), [1, 0, 0]);
  assert.deepEqual(lampColour({ r: 3, g: 1, b: 1 }), [1, 1, 1]);
});

const REFUSED: Array<[string, string, RegExp]> = [
  ['nothing in it', '', /^this is not JSON$/],
  ['half a file', file().slice(0, 60), /^this is not JSON/],
  ['a list', '[]', /not a ceiling file$/],
  ['null', 'null', /not a ceiling file$/],
  ['a rig', rigText(defaultRig()), /^boxes is missing/],
  ['a later version', file(function (f) { f.v = 2; }), /version 1/],
  ['no boxes', file(function (f) { delete f.boxes; }), /^boxes is missing/],
  ['no zones', file(function (f) { delete f.zones; }), /^zones is not a list/],
  ['no runs', file(function (f) { delete f.runs; }), /^runs is not a list/],
  ['no lights', file(function (f) { delete f.lights; }), /^lights is not a list/],
  ['no list of what was not seen', file(function (f) { delete f.unseen; }), /^unseen is not a list/],
  ['a zone that is null', file(function (f) { f.zones[1] = null; }), /^zones, entry 2,/],
  ['a zone without an id', file(function (f) { delete f.zones[2].id; }), /^zones, entry 3, has no id/],
  ['two zones of one name', file(function (f) { f.zones[1].id = 'c01'; }), /^two zones are called c01/],
  ['a zone on the stage\'s channels', file(function (f) { f.zones[0].address = 316; }), /^zone c01: its address .* 317 to 509/],
  ['a zone whose blue is off the line', file(function (f) { f.zones[2].address = 511; }), /^zone c03: its address/],
  ['a zone at half a channel', file(function (f) { f.zones[0].address = 317.5; }), /^zone c01: its address/],
  ['two zones that share a channel', file(function (f) { f.zones[1].address = 319; }), /^zones c01 and c02 share a channel/],
  ['a zone whose place is a word', file(function (f) { f.zones[0].x = 'left'; }), /^zone c01\.x is not a number/],
  ['66 zones', file(function (f) { f.zones = Array.from({ length: 66 }, function (_, i) { return { id: 'z' + i, address: 317 + 2 * i, x: 0, y: 4, z: 0 }; }); f.runs = []; }), /66 zones/],
  ['a run of a box that is not there', file(function (f) { f.runs[1].box = 'C'; }), /^runs, entry 2, names a box/],
  ['a run of a box called as every object is', file(function (f) { f.runs[1].box = 'constructor'; }), /^runs, entry 2, names a box/],
  ['output 9', file(function (f) { f.runs[0].output = 9; }), /^runs, entry 1: its output .* 1 to 8/],
  ['two runs for one output', file(function (f) { f.runs[1].output = 2; }), /two runs for box A, output 2/],
  ['a run that names one zone and no list', file(function (f) { f.runs[0].zone = 'c01'; }), /box A, output 2 has no list/],
  ['a run of 171 lights', file(function (f) { f.runs[0].zone = new Array(171).fill('c01'); }), /box A, output 2 has 171 lights/],
  ['a run that shows a zone that is not there', file(function (f) { f.runs[2].zone[2] = 'c04'; }), /box B, output 1: light 3 shows a zone/],
  ['light 0', file(function (f) { f.lights[0].light = 0; }), /^lights, entry 1: its light/],
  ['a light without a height', file(function (f) { delete f.lights[0].y; }), /^box A, output 2, light 3\.y is not a number/],
  ['one light at two places', file(function (f) { f.lights.push(f.lights[0]); }), /^lights has box A, output 2, light 3 twice/],
  ['an unseen light of no box', file(function (f) { f.unseen[0].box = 3; }), /^unseen, entry 1, names a box/],
];
for (const [what, text, says] of REFUSED) test('a ceiling file with ' + what + ' is refused, and the reason says what and where', function () { assert.throws(function () { parseCeiling(text); }, function (e: Error) { assert.match(e.message, says); return true; }); });

test('no address of a box is in what the page holds, nor in any reason it gives', function () {
  const address = /127\./;
  assert.match(file(), address);
  assert.doesNotMatch(JSON.stringify(parseCeiling(file())), address);
  assert.deepEqual(Object.keys(parseCeiling(file())), ['zones', 'lights', 'unseen']);
  // Broken at every place, and with an address where a name belongs.
  const whole = file(), broken = Array.from(whole, function (_, i) { return [whole.slice(0, i), whole.slice(0, i) + '#' + whole.slice(i + 1), whole.slice(0, i) + whole.slice(i + 1)]; }).flat();
  broken.push(file(function (f) { f.runs[0].box = '127.0.0.2'; }), file(function (f) { f.lights[0].box = '127.0.0.2'; }), file(function (f) { f.runs[0].zone[0] = '127.0.0.2'; }), file(function (f) { f.zones[0].address = '127.0.0.2'; }));
  let refused = 0;
  broken.forEach(function (text) { try { parseCeiling(text); } catch (e) { refused++; assert.doesNotMatch((e as Error).message, address, text); } });
  assert.ok(refused > whole.length, refused + ' refused');
});

test('the page keeps a fingerprint of the file, not its text: one for each text, and nothing of it in there', async function () {
  const one = await fingerprint(file()), other = await fingerprint(file(function (f) { f.boxes.A = '127.0.0.4'; }));
  assert.match(one, /^[0-9a-f]{64}$/);
  assert.equal(await fingerprint(file()), one);
  assert.notEqual(other, one);
  // What the page keeps of the ceiling from one look to the next
  const main = fs.readFileSync('src/rig/main.ts', 'utf8');
  assert.deepEqual(Array.from(main.matchAll(/^let (ceiling\w*)/gm), function (m) { return m[1]; }), ['ceiling', 'ceilingMark']);
  assert.ok(main.includes('ceilingMark = mark; ceiling = null;'));
});

/** What a server answers when it is asked for the ceiling file, and what the page gets of it. */
const ANSWERS: Array<[string, number, string | null, string | null | 'error']> = [
  ['a file', 200, '{"v":1}', '{"v":1}'],
  ['none yet', 204, null, null],
  ['a server that knows of no ceiling', 404, 'not found', null],
  ['a server that fails', 500, 'oh', 'error'],
];
for (const [what, status, body, want] of ANSWERS) test('asking for the ceiling file: ' + what, async function () {
  const g = globalThis as Any, was = g.fetch, asked: string[] = [];
  g.fetch = async function (url: string, o: Any) {
    if (url === '/local/ceiling.json') { asked.push((o && o.method || 'GET') + ' ' + o.cache); return new Response(body, { status }); }
    return o && o.method ? new Response('', { status: 400 }) : new Response(null, { status: 204 });
  };
  try {
    const s = await findStore(function () { return false; }, bridgeOf(new URL('http://127.0.0.1:17352/live/rig/')));
    if (want === 'error') await assert.rejects(s.ceiling(), /500/); else assert.equal(await s.ceiling(), want);
    assert.deepEqual(asked, ['GET no-store']);
  } finally { g.fetch = was; }
});
test('a page that keeps its rig in the browser has no ceiling, and asks nobody for one', async function () {
  const g = globalThis as Any, was = g.fetch;
  g.fetch = function () { throw new Error('asked'); };
  try { assert.equal(await browser({ getItem: function () { return null; }, setItem: function () { /* */ } }, function () { return false; }).ceiling(), null); } finally { g.fetch = was; }
});

test('the page only reads the ceiling, and what it exports and saves is the rig alone', function () {
  const main = fs.readFileSync('src/rig/main.ts', 'utf8'), store = fs.readFileSync('src/rig/store.ts', 'utf8');
  assert.equal(store.split('CEILING').length, 3, 'named, and fetched once');
  assert.match(main, /new Blob\(\[rigText\(rig\)\]/);
  assert.match(main, /const text = rigText\(rig\);\s+try \{ await store!\.write\(text\)/);
  assert.equal((main.match(/new Blob|\.write\(/g) || []).length, 2, 'nothing else is written or given out');
});
