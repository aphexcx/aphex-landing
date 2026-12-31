// Sticks (src/rig/rig.ts, src/visualizer/lights/sticks.ts): lamps lit in sixteen sections one over the other. How the rig file keeps them, that a rig is the
// same to the byte for every other light whether it has some or not, that nothing is sent beside their own channels, and what rises when. All made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { idle, lightOf, Values } from '../src/rig/dmx';
import { another, defaultRig, Fixture, parseRig, Rig, rigText, STICK } from '../src/rig/rig';
import { Accents } from '../src/visualizer/lights/accents';
import { Engine, Key, RATE } from '../src/visualizer/lights/engine';
import { countSharp, MOST } from '../src/visualizer/lights/guard';
import { plotOf } from '../src/visualizer/lights/plot';
import { Any, BEATS, mapped, moment, play, Sent, shows, told, TRACK } from './lights-player';

/** Where four sticks stand: either side of the booth, and further out. */
const PLACES = [[-1.6, -3.6], [1.6, -3.6], [-3.9, -2.6], [3.9, -2.6]];
/** The rig of a new room with four sticks: the inner two on one address, the outer two on another. */
function four(change: (sticks: Fixture[], rig: Rig) => void = function () { /* as they are */ }): Rig {
  const rig = defaultRig(), sticks = [0, 1, 2, 3].map(function () { return another(rig, 'stick'); });
  sticks.forEach(function (f, i) { f.x = PLACES[i][0]; f.z = PLACES[i][1]; f.address = i < 2 ? 171 : 221; });
  change(sticks, rig);
  return rig;
}
function without(rig: Rig): Rig { return Object.assign({}, rig, { fixtures: rig.fixtures.filter(function (f) { return f.kind !== 'stick'; }) }); }

// ---- The file ----

test('in the file the sticks have a list of their own: a page from before there were any finds only lights it knows, and all comes back', function () {
  const rig = four(), raw = JSON.parse(rigText(rig)) as Any;
  assert.deepEqual(raw.fixtures, JSON.parse(rigText(defaultRig())).fixtures);
  assert.deepEqual(raw.sticks.map(function (f: Any) { return [f.id, f.address]; }), [['stick1', 171], ['stick2', 171], ['stick3', 221], ['stick4', 221]]);
  assert.deepEqual(parseRig(rigText(rig)), JSON.parse(JSON.stringify(rig)));
  assert.equal(rigText(parseRig(rigText(rig))), rigText(rig));
  assert.ok(!('sticks' in JSON.parse(rigText(defaultRig()))) && !/stick/.test(rigText(defaultRig())), 'a rig without any says nothing of them');
});

/** What a person can get wrong in the file's `sticks`: how many of the four are played all the same, and what the rig says of the others. */
const TYPED: Array<[string, (sticks: Any[], raw: Any) => void, number, RegExp[]]> = [
  ['an empty list', function (_, r) { r.sticks = []; }, 0, []],
  ['no list but a word', function (_, r) { r.sticks = 'four'; }, 0, [/^sticks is not a list/]],
  ['no list but one stick', function (s, r) { r.sticks = s[0]; }, 0, [/^sticks is not a list/]],
  ['nothing', function (_, r) { r.sticks = null; }, 0, [/^sticks is not a list/]],
  ['a number among them', function (s) { s[0] = 171; }, 3, [/^stick 1 of the list is not a light/]],
  ['a list among them', function (s) { s[1] = [171]; }, 3, [/^stick 2 of the list is not a light/]],
  ['nothing among them', function (s) { s[3] = null; }, 3, [/^stick 4 of the list is not a light/]],
  ['one without a name', function (s) { delete s[1].id; }, 3, [/^stick 2 of the list has no id/]],
  ['one without an address', function (s) { delete s[2].address; }, 3, [/^stick3\.address is not a whole number from 1 to 512/]],
  ['a word for an address', function (s) { s[0].address = '171'; }, 3, [/^stick1\.address/]],
  ['addresses there are not', function (s) { s[0].address = 0; s[1].address = 513; s[2].address = -171; s[3].address = 171.5; }, 0, [/^stick1\.address/, /^stick2\.address/, /^stick3\.address/, /^stick4\.address/]],
  ['one without a place', function (s) { delete s[1].x; }, 3, [/^stick2\.x is not a number/]],
  ['a word for a place', function (s) { s[1].z = 'left'; }, 3, [/^stick2\.z is not a number/]],
  ['one without a profile', function (s) { delete s[1].profile; }, 3, [/^stick2\.profile is not a name/]],
  ['a profile that is not there', function (s) { s[1].profile = 'stick-49'; }, 3, [/^stick2: profile stick-49 names no colours/]],
  ['another light\'s profile', function (s) { s[0].profile = 'bigbar'; s[1].profile = 'bigbar'; }, 4, []],
  ['the same stick twice', function (s) { s.push(Object.assign({}, s[3])); }, 4, [/^two lights are called stick4/]],
  ['the name of another light', function (s) { s[3].id = 'bar1'; }, 3, [/^two lights are called bar1/]],
  ['another kind', function (s) { s[0].kind = 'bar'; s[1].kind = 7; }, 4, []],
  ['far outside', function (s) { s[0].x = 1e9; s[1].z = -1e200; s[2].y = -4; }, 4, []],
  ['one alone, 17 for 171', function (s, r) { s[0].address = 17; r.sticks = [s[0]]; }, 0, [/^stick1 lies on bar3, bar4, bar5, bar6, bar7$/]],
  ['one alone, on the ceiling', function (s, r) { s[0].address = 321; r.sticks = [s[0]]; }, 0, [/^stick1 lies on the ceiling$/]],
  ['every one of them on other lights', function (s) { s[0].address = 1; s[1].address = 101; s[2].address = 290; s[3].address = 400; }, 0, [/^stick1 lies on bar1/, /^stick2 lies on head1/, /^stick3 lies on bigbar1, the ceiling$/, /^stick4 lies on the ceiling$/]],
];
for (const [what, spoil, played, why] of TYPED) test('typed into the file\'s sticks: ' + what + '. All other lights play as if there were none; ' + played + ' sticks play; it says why the others do not; and it is kept', function () {
  const raw = JSON.parse(rigText(four())) as Any, zones = mapped(), f = new Engine(defaultRig(), zones);
  spoil(raw.sticks, raw);
  const rig = parseRig(JSON.stringify(raw)), e = new Engine(rig, zones), own = new Set<number>(), p = e.plot;
  p.rig.fixtures.forEach(function (g) { if (g.kind === 'stick') p.rig.profiles[g.profile].channels.forEach(function (_, k) { own.add(g.address - 1 + k); }); });
  const quiet = function (b: Uint8Array): number[] { return Array.from(b, function (v, ch) { return own.has(ch) ? 0 : v; }); };
  const before = new Engine(defaultRig(), zones), sent = play(e, { from: 92, to: 112 }), bare = play(f, { from: 92, to: 112 });
  sent.forEach(function (s, i) { assert.deepEqual(quiet(s.bytes), Array.from(bare[i].bytes), 'at beat ' + s.beat); });
  assert.deepEqual(quiet(e.rest()), Array.from(f.rest()));
  play(before, { from: 92, to: 96 });
  const next = new Engine(rig, zones);                                                             // (and when the file comes while the show runs)
  next.follow(before); next.begin(9, before.frame); play(next, { from: 96, to: 98 });
  assert.equal(p.lights, defaultRig().fixtures.length + played);
  assert.equal(p.aside.length, why.length, p.aside.join('; '));
  why.forEach(function (w, i) { assert.match(p.aside[i], w); });
  if (raw.sticks && raw.sticks.length !== 0) assert.deepEqual([].concat(JSON.parse(rigText(rig)).sticks).length, Array.isArray(raw.sticks) ? raw.sticks.length : 1, 'a save loses none');
  assert.equal(rigText(parseRig(rigText(rig))), rigText(rig));
  assert.equal(plotOf(parseRig(rigText(rig)), zones).lights, p.lights, 'a save makes none play that did not');
});

test('one more stick has channels of its own while there is room before the big bar; then it shows what another one shows', function () {
  const rig = defaultRig();
  assert.deepEqual([1, 2, 3, 4, 5].map(function () { return another(rig, 'stick').address; }), [171, 221, 171, 221, 171]);
  assert.equal(rig.profiles['stick-48'].channels.length, 48);
});

test('the rig file that the README shows is one that the page plays, every light of it', function () {
  const rig = parseRig(/```json\n(\{[\s\S]*?"sticks"[\s\S]*?)```/.exec(fs.readFileSync('README.md', 'utf8'))![1]), p = plotOf(rig);
  assert.deepEqual([p.cells.filter(function (c) { return c.kind === 'stick'; }).length, p.lights, p.overlaps.concat(p.aside)], [16, rig.fixtures.length, []]);
});

// ---- The bytes ----

/** Each: the rig, the first channels of its sticks, and how many lamps they are. */
const RIGS: Array<[string, () => Rig, number[]]> = [
  ['two on each of two addresses', four, [171, 221]],
  ['left and right apart', function () { return four(function (s) { s.forEach(function (f, i) { f.address = i % 2 ? 221 : 171; }); }); }, [171, 221]],
  ['all on one address', function () { return four(function (s) { s.forEach(function (f) { f.address = 171; }); }); }, [171]],
  ['one alone, its first section at the top, hung upside down', function () { return four(function (s, r) { r.fixtures = r.fixtures.filter(function (f) { return s.indexOf(f) < 1; }); r.profiles['stick-48'].first = 'top'; s[0].roll = 180; }); }, [171]],
];
/** A hand at the keys, and a scene that has something to say. */
const KEYS: Array<[number, Key]> = [[20, 'flash'], [21, 'flash-end'], [21.4, 'flash'], [21.6, 'flash-end'], [22, 'flash'], [22.4, 'flash-end'], [60, 'blackout'], [62, 'blackout'], [110, 'down'], [111, 'up'], [130, 'hold'], [134, 'hold']];
function hand(e: Engine): (beat: number, said: Accents) => void {
  const keys = KEYS.slice();
  return function (beat, said) {
    while (keys.length && keys[0][0] <= beat) e.key(keys.shift()![1]);
    if (beat > 70 && beat < 72) said.flash(1.2, [1, 1, 1], 'bars', -0.5);
    if (beat > 150 && beat < 160) said.wash(0.7, [1, 0.4, 0], 'all', 0.6);
  };
}

for (const [what, make, at] of RIGS) for (const ceiling of [false, true]) test('sticks, ' + what + (ceiling ? ', under a ceiling' : '') + ': all other channels carry what they carry without them, to the byte; theirs are their own; and no flash too many', function () {
  const rig = make(), zones = ceiling ? mapped() : [], e = new Engine(rig, zones), f = new Engine(without(rig), zones), own = new Set<number>();
  at.forEach(function (a) { for (let k = 0; k < 48; k++) own.add(a - 1 + k); });
  const sent = play(e, { each: hand(e) }), bare = play(f, { each: hand(f) });
  assert.equal(sent.length, bare.length);
  let lit = 0;
  sent.forEach(function (s, i) { s.bytes.forEach(function (b, ch) {
    if (own.has(ch)) { lit = Math.max(lit, b); assert.equal(bare[i].bytes[ch], 0); } else if (b !== bare[i].bytes[ch]) assert.fail('channel ' + (ch + 1) + ' at beat ' + s.beat + ': ' + b + ', without sticks ' + bare[i].bytes[ch]);
  }); });
  assert.ok(lit > 200, 'they are never bright: ' + lit);
  e.rest().forEach(function (b, ch) { if (!own.has(ch)) assert.equal(b, f.rest()[ch]); });
  const p = e.plot, sticks = p.shares[p.shares.length - 1], both = p.cells.map(function (_, i) { return 0.82 * p.shares[0][i] + 0.18 * sticks[i]; });
  for (const [name, share] of [['the sticks', sticks], ['the stage with them', both]] as Array<[string, number[]]>) { const c = countSharp(sent, [share]); assert.ok(c.most <= MOST, name + ': ' + c.most + ' in a second'); }
  assert.ok(countSharp(sent, [sticks]).all >= 4, 'the hits are not theirs');
});

/** An address typed wrong, or a profile picked wrong: the stick that has it, what it lies on, and which channels the others keep. */
const WRONG: Array<[string, (s: Fixture[], r: Rig) => void, string[], number[]]> = [
  ['17 for 171: on bars', function (s) { s[0].address = 17; }, ['bar3', 'bar4', 'bar5', 'bar6', 'bar7'], [171, 221]],
  ['121 for 221: on heads', function (s) { s[2].address = 121; }, ['head3', 'head4', 'head5', 'head6', 'head7'], [171, 221]],
  ['271: on the big bar', function (s) { s[3].address = 271; }, ['bigbar1', 'the ceiling'], [171, 221]],
  ['321: on the ceiling', function (s) { s[1].address = 321; }, ['the ceiling'], [171, 221]],
  ['180: on another stick\'s, by nine channels', function (s) { s[1].address = 180; }, ['stick1'], [171, 221]],
  ['its first section at the other end than that of its twin', function (s, r) { r.profiles.other = Object.assign({ first: 'top' as const }, r.profiles['stick-48']); s[3].profile = 'other'; }, ['stick3'], [171, 221]],
];
for (const [what, change, on, at] of WRONG) test('a stick on channels that are another\'s, ' + what + ': it is not played, and nobody else sees it', function () {
  const rig = four(change), zones = mapped(), e = new Engine(rig, zones), f = new Engine(without(rig), zones), own = new Set<number>(), p = e.plot;
  at.forEach(function (a) { for (let k = 0; k < 48; k++) own.add(a - 1 + k); });
  const sent = play(e, { each: hand(e), from: 90, to: 180 }), bare = play(f, { each: hand(f), from: 90, to: 180 });
  sent.forEach(function (s, i) { s.bytes.forEach(function (b, ch) { if (!own.has(ch) && b !== bare[i].bytes[ch]) assert.fail('channel ' + (ch + 1) + ' at beat ' + s.beat); }); });
  const it = rig.fixtures.filter(function (g) { return idle(rig, g, zones); });
  assert.equal(it.length, 1);
  assert.deepEqual([p.aside, p.overlaps, p.lights], [[it[0].id + ' lies on ' + on.join(', ')], [], rig.fixtures.length - 1]);
  assert.ok(countSharp(sent, [p.shares[2]]).most <= MOST);
});

test('he puts the sticks into the file just before a drop, and takes them out again: no other light sees it, and for a second theirs only come to their look', function () {
  const rig = four(), bare = without(rig), a = new Engine(bare, mapped()), out: Sent[] = [], on = Math.round((99.8 - 40) * 60 / 140 * RATE), off = on + 400;
  let e = new Engine(bare, mapped());
  for (let i = 0; i < off + 100; i++) {
    const t = i / RATE, beat = 40 + t * 140 / 60, story = told(TRACK, beat), m = moment(story, beat, 140, 2, TRACK);
    if (i === on || i === off) { const next = new Engine(i === on ? rig : bare, mapped()); next.follow(e); e = next; }
    const plain = a.step(t, 1 / RATE, m), bytes = Uint8Array.from(e.step(t, 1 / RATE, m));
    bytes.forEach(function (b, ch) { if (ch < 170 || ch >= 268) assert.equal(b, plain[ch], 'channel ' + (ch + 1) + ' at ' + t); });
    if (i >= on && i < off) out.push({ t, beat, story, bytes, light: shows(e, bytes) });
  }
  const sticks = new Engine(rig, mapped()).plot.shares[2];
  const dark = Object.assign({}, out[0], { t: (on - 1) / RATE, light: new Float32Array(out[0].light.length) });
  assert.equal(countSharp([dark].concat(out.filter(function (s) { return s.t < on / RATE + 0.95; })), [sticks]).all, 0, 'sharp as they come');
  assert.ok(countSharp(out, [sticks]).all > 0, 'and then they have the hits');
});

test('he moves a stick just before the drop: the ceiling has the hit as if he had not, and the stick too', function () {
  for (const before of [2, 1, 0.5]) {
    const rig = four(), moved = JSON.parse(JSON.stringify(rig)) as Rig, plain = new Engine(rig, mapped()), said = new Accents();
    moved.fixtures[moved.fixtures.length - 1].x += 0.1;
    let e = new Engine(rig, mapped()), swapped = false;
    for (let i = 0; i < 6 * RATE; i++) {
      const t = i / RATE, beat = 92 + t * 140 / 60, m = moment(told(TRACK, beat), beat, 140, 2, TRACK);
      if (!swapped && beat >= 100 - before) { const next = new Engine(moved, mapped()); next.follow(e); e = next; swapped = true; }
      assert.deepEqual(Array.from(e.step(t, 1 / RATE, m, said.heard)), Array.from(plain.step(t, 1 / RATE, m, said.heard)), before + ' beats before, at beat ' + beat);
    }
  }
});

test('he takes one of two sticks out that show the same, while the look is held: the other one stays lit', function () {
  const rig = four(), less = Object.assign({}, rig, { fixtures: rig.fixtures.filter(function (f) { return f.id !== 'stick1'; }) }), now = moment(told(TRACK, 24.1), 24.1, 140, 2, TRACK);
  const e = new Engine(rig), of = function (b: Uint8Array): number[] { return Array.from(b.subarray(170, 218)); };
  for (let i = 0; i < 80; i++) e.step(i / RATE, 1 / RATE, now);
  e.key('hold');
  const was = of(e.step(2, 1 / RATE, now)), next = new Engine(less);
  next.follow(e);
  assert.ok(Math.max(...was) > 30);
  for (let i = 1; i < 60; i++) assert.deepEqual(of(next.step(2 + i / RATE, 1 / RATE, now)), was);
});

// ---- The places and the looks ----

test('a stick\'s sections go up: by its profile\'s first end, and however it hangs', function () {
  const cases: Array<[string, (s: Fixture[], r: Rig) => void, boolean]> = [
    ['as it stands', function () { /* */ }, true],
    ['its first section at the top', function (_, r) { r.profiles['stick-48'].first = 'top'; }, false],
    ['hung by its foot', function (s) { s.forEach(function (f) { f.roll = 180; }); }, false],
    ['hung, its first section at the top', function (s, r) { r.profiles['stick-48'].first = 'top'; s.forEach(function (f) { f.pitch = 180; }); }, true],
  ];
  for (const [what, change, up] of cases) {
    const p = plotOf(four(change)), one = p.cells.filter(function (c) { return c.kind === 'stick' && c.out === 0; });
    assert.equal(one.length, 16);
    assert.deepEqual([one[0].high, one[15].high].map(function (h) { return Math.round(h); }), up ? [0, 1] : [1, 0], what);
    assert.equal(one[0].at[1] < one[15].at[1], up, what + ': the places');
    assert.ok(one.every(function (c) { return c.at[1] > -STICK.tall && c.at[1] < STICK.tall; }));
  }
});

/** How high the light of the sticks of one address stands (0 to 1), and how much there is of it. */
function stands(e: Engine, s: Sent, out: number): { high: number; much: number } {
  let sum = 0, up = 0;
  e.plot.cells.forEach(function (c, i) { if (c.kind !== 'stick' || c.out !== out) return; const v = Math.max(s.light[3 * i], s.light[3 * i + 1], s.light[3 * i + 2]); sum += v; up += v * c.high; });
  return { high: sum > 0 ? up / sum : 0, much: sum / 16 };
}
test('what the sticks do: the build fills them from the foot up and leaves them dark before the drop, which is all of them; the outro sinks; a groove beats on them in turn', function () {
  const e = new Engine(four()), sent = play(e), at: { [part: string]: number } = {};
  TRACK.reduce(function (b, p, i) { at[p[0] + i] = b; return b + p[1]; }, 0);
  const see = function (from: number, to: number, out: number): { high: number; much: number } {
    const all = sent.filter(function (s) { return s.beat >= from && s.beat < to; }).map(function (s) { return stands(e, s, out); });
    return { high: all.reduce(function (n, x) { return n + x.high; }, 0) / all.length, much: all.reduce(function (n, x) { return n + x.much; }, 0) / all.length };
  };
  const build = at.build3, drop = at.drop4, outro = at.outro10;
  for (const out of [0, 1]) {
    const steps = [4, 7, 10, 13].map(function (b) { return see(build + b, build + b + 1.4, out); });
    steps.slice(1).forEach(function (s, i) { assert.ok(s.high > steps[i].high + 0.03 && s.much > steps[i].much, 'the build does not climb: ' + JSON.stringify(steps)); });
    assert.equal(see(drop - 1.2, drop - 0.3, out).much, 0, 'dark before the drop');
    assert.ok(see(drop + 0.1, drop + 0.4, out).much > 0.8, 'the hit');
    assert.ok(see(BEATS - 3, BEATS, out).much < 0.6 * see(outro + 1, outro + 8, out).much, 'the outro sinks');
  }
  const from = at.groove1 + 4;
  for (let b = 0; b < 8; b++) { // (a beat of the left bars is one of the inner sticks')
    const [a, z] = [0, 1].map(function (out) { return see(from + b, from + b + 0.4, out).much; });
    assert.ok(b % 2 === 0 ? a > 1.5 * z : z > 1.5 * a, 'beat ' + b + ' of the groove: ' + a + ', ' + z);
  }
});

test('the sticks beat in turn, however many addresses they have: next ones never together', function () {
  for (const at of [[171, 221], [171, 221, 321], [71, 171, 221, 321, 371]]) {
    const rig = defaultRig();
    if (at.length > 4) rig.fixtures = rig.fixtures.filter(function (f) { return f.kind !== 'head'; });
    at.forEach(function (address, i) { const f = another(rig, 'stick'); f.address = address; f.x = 1 + i; f.z = -4; });
    const e = new Engine(rig), s = play(e, { from: 20, to: 24.2 }).slice(-1)[0], much = at.map(function (_, i) { return stands(e, s, i / (at.length - 1)).much; });
    much.forEach(function (m, i) { assert.ok(i % 2 === 0 ? m > 1.5 * much[1] : much[0] > 1.5 * m, at.length + ' addresses: ' + much); });
  }
});

test('the rig room reads a stick\'s sixteen colours from the line', function () {
  const rig = four(), f = rig.fixtures[rig.fixtures.length - 1], v: Values = {};
  v[f.address + 3 * 5] = 255; v[f.address + 3 * 15 + 2] = 51;
  const l = lightOf(f, rig.profiles[f.profile], v);
  assert.equal(l.sections.length, 16);
  assert.deepEqual([l.sections[5], l.sections[15], l.sections[0]], [{ r: 1, g: 0, b: 0 }, { r: 0, g: 0, b: 0.2 }, { r: 0, g: 0, b: 0 }]);
});
