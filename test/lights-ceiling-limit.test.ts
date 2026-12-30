// Two rules of the LED ceiling that nothing goes past (from the reads of #246). No part of it changes sharply more than three times in a second, however the
// part is cut, whatever a hand does at the keys and whenever, and also while its file changes; and the stage never pays for that, nor for the ceiling's
// channels: its frames are the same to the byte as in a room without a ceiling. The rigs, ceilings and tracks are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Zone } from '../src/rig/ceiling';
import { defaultRig, Rig } from '../src/rig/rig';
import { Engine, Key, RATE } from '../src/visualizer/lights/engine';
import { changed, countSharp, Guard, MOST } from '../src/visualizer/lights/guard';
import { plotOf } from '../src/visualizer/lights/plot';
import { BEATS, given, mapped, moment, shows, told, TRACK } from './lights-player';

/** Cables from the front to the back, side by side: as the ceiling is before it is mapped. */
function strips(): Zone[] { return Array.from({ length: 24 }, function (_, i) { return { id: 'c' + (i + 1), address: 317 + 3 * i, x: -5 + 10 * i / 23, y: 4, z: [-1.6, 0.9, 1.7, -0.4, -1.1, 1.8, 0.2][i % 7] }; }); }
const CEILINGS: Array<[string, () => Zone[]]> = [['24 strips', strips], ['a mapped one', mapped]];

type Press = [number, Key];
interface Run { bpm?: number; palette?: number; level?: number; from?: number; to?: number; keys?: Press[]; swap?: [number, (z: Zone[]) => Zone[]] }
interface Frame { t: number; beat: number; bytes: Uint8Array }
/** The track with a hand at the keys (at these beats), and at `swap` another ceiling file. */
function drive(zones: Zone[], o: Run, rig: Rig = defaultRig()): { frames: Frame[]; engines: Engine[] } {
  const bpm = o.bpm || 140, level = o.level === undefined ? 1 : o.level, engines = [new Engine(rig, zones, level)], frames: Frame[] = [], keys = (o.keys || []).slice();
  for (let i = 0; ; i++) {
    const t = i / RATE, beat = (o.from || 0) + t * bpm / 60, story = told(TRACK, beat);
    if (beat >= (o.to || BEATS)) return { frames, engines };
    if (o.swap && engines.length < 2 && beat >= o.swap[0]) { const next = new Engine(rig, zones.length ? o.swap[1](zones) : [], level); next.follow(engines[0]); engines.push(next); }
    const e = engines[engines.length - 1];
    while (keys.length && beat >= keys[0][0]) e.key(keys.shift()![1]);
    frames.push({ t, beat, bytes: Uint8Array.from(e.step(t, i ? 1 / RATE : 0, moment(story, beat, bpm, (o.palette || 0) + story.drops))) });
  }
}
/** `key` held for `sec` seconds, every `every` seconds from beat `from` to beat `to`. */
function taps(from: number, to: number, every: number, sec: number): Press[] { const out: Press[] = []; for (let b = from; b < to; b += every * 140 / 60) out.push([b, 'flash'], [b + sec * 140 / 60, 'flash-end']); return out; }

/** Numbers that are the same every time, 0 to 1. */
function dice(seed: number): () => number { let s = seed * 7919 + 13; return function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }
/** Zones that hang together, by their numbers: `size` of them, grown from a random one, each time by one that hangs beside it. */
function connected(e: Engine, size: number, random: () => number): number[] {
  const at = e.plot.cells.slice(e.plot.stage).map(function (c) { return c.at; }), set = [Math.floor(random() * at.length)];
  while (set.length < Math.min(size, at.length)) {
    const next = at.map(function (_, i) { return i; }).filter(function (i) { return set.indexOf(i) < 0 && set.some(function (j) { return Math.abs(at[i][0] - at[j][0]) < 1.8 && Math.hypot(at[i][0] - at[j][0], at[i][2] - at[j][2]) < (at.length === 24 ? 4 : 1.8); }); });
    if (!next.length) break;
    set.push(next[Math.floor(next.length * random())]);
  }
  return set;
}
/** The quarter of the zones that is nearest to a point of the ceiling. */
function around(e: Engine, x: number, z: number): number[] {
  const at = e.plot.cells.slice(e.plot.stage).map(function (c, i) { return { i, d: Math.hypot(c.at[0] - x, c.at[2] - z) }; }).sort(function (a, b) { return a.d - b.d; });
  return at.slice(0, Math.ceil(at.length / 4)).map(function (a) { return a.i; });
}
/**
 * The rules, over what was sent: the stage as in a room without a ceiling, and at most three sharp changes in any second on the stage and in any of the `sets`
 * of zones (and in each one alone, and in all). The zones by the bytes on their channels, from the first frame to the last, whichever file had them then.
 */
function holds(it: { frames: Frame[]; engines: Engine[] }, alone: { frames: Frame[] }, sets: (e: Engine) => number[][]): void {
  it.frames.forEach(function (f, i) { assert.ok(Buffer.from(f.bytes.subarray(0, 316)).equals(Buffer.from(alone.frames[i].bytes.subarray(0, 316))), 'the stage at beat ' + f.beat.toFixed(2)); });
  const sent = [{ t: -1e-9, beat: 0, bytes: new Uint8Array(512) }].concat(it.frames); // (the lamps were dark before the first frame: the count has to know)
  const stage = countSharp(sent.map(function (f) { return { t: f.t, light: shows(it.engines[0], f.bytes) }; }), [it.engines[0].plot.shares[0]]).most;
  assert.ok(stage <= MOST, 'the stage: ' + stage + ' in a second');
  for (const e of it.engines) {
    const zones = e.plot.zones, n = zones.length, light = sent.map(function (f) { const l = new Float32Array(3 * n); zones.forEach(function (a, k) { for (let j = 0; j < 3; j++) l[3 * k + j] = f.bytes[a - 1 + j] / 255; }); return { t: f.t, light: l }; });
    for (const set of [zones.map(function (_, k) { return k; }), ...zones.map(function (_, k) { return [k]; }), ...sets(e)]) {
      const most = countSharp(light, [zones.map(function (_, k) { return set.indexOf(k) < 0 ? 0 : 1 / set.length; })]).most;
      assert.ok(most <= MOST, most + ' in a second over the ' + set.length + ' zones ' + set.map(function (k) { return e.plot.cells[e.plot.stage + k].id; }).join(' '));
    }
  }
}

// (In TRACK the drop begins at beat 100, its second hit is at 108; the drop has the palette after the one that is given: 4 gives it the violet and pink one)
const HANDS: Array<[string, Run]> = [
  ...[0, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5].map(function (after): [string, Run] { return ['the read\'s case: the flash held for 200 ms, ' + after + ' beats after the drop\'s second hit', { palette: 4, from: 84, to: 124, keys: [[108 + after, 'flash'], [108 + after + 0.2 * 140 / 60, 'flash-end']] }]; }),
  ['the second read\'s case: from beat 96, the flash held for 200 ms at beat 108.35', { palette: 4, from: 96, to: 120, keys: [[108.35, 'flash'], [108.35 + 0.2 * 140 / 60, 'flash-end']] }],
  ['the same, and one zone\'s height is another one at 5.75 seconds', { palette: 4, from: 96, to: 120, keys: [[108.35, 'flash'], [108.35 + 0.2 * 140 / 60, 'flash-end']], swap: [96 + 5.75 * 140 / 60, function (z) { return z.map(function (x, i) { return i === 11 ? Object.assign({}, x, { y: 3.8 }) : x; }); }] }],
  ['the same, and all zones have other channels at 5.75 seconds', { palette: 4, from: 96, to: 120, keys: [[108.35, 'flash'], [108.35 + 0.2 * 140 / 60, 'flash-end']], swap: [96 + 5.75 * 140 / 60, function (z) { return z.map(function (x, i) { return Object.assign({}, x, { address: z[(i + 7) % z.length].address }); }); }] }],
  ['the same, and most zones are gone at 5.75 seconds', { palette: 4, from: 96, to: 120, keys: [[108.35, 'flash'], [108.35 + 0.2 * 140 / 60, 'flash-end']], swap: [96 + 5.75 * 140 / 60, function (z) { return z.slice(0, 5); }] }],
  ['the flash held for 200 ms on the drop\'s first hit', { palette: 4, from: 84, to: 124, keys: [[100.2, 'flash'], [100.67, 'flash-end']] }],
  ['the flash tapped four times a second through the groove', { from: 14, to: 50, keys: taps(18, 48, 0.25, 0.1) }],
  ['the flash tapped four times a second through the breakdown and the build', { from: 60, to: 102, keys: taps(64, 98, 0.25, 0.1) }],
  ['the flash tapped four times a second through the drop and the peak', { palette: 4, from: 96, to: 140, keys: taps(99, 136, 0.25, 0.1) }],
  ['the flash tapped twelve times a second', { palette: 4, from: 96, to: 120, keys: taps(99, 118, 0.083, 0.04) }],
  ['blackout off and on through the drop', { palette: 4, from: 96, to: 124, keys: [100.6, 101.1, 101.9, 102.3, 104, 104.4, 107.8, 108.3, 108.9, 109.3].map(function (b): Press { return [b, 'blackout']; }) }],
  ['the master level all the way down and up in the drop, twice', { palette: 4, from: 96, to: 124, keys: ([] as Press[]).concat(...[101, 105].map(function (b) { return Array.from({ length: 20 }, function (_, i): Press { return [b + 0.08 * i, i < 10 ? 'down' : 'up']; }); })) }],
  ['another ceiling file in the drop, a beat before its second hit', { palette: 4, from: 84, to: 124, swap: [107, mapped] }],
  ['another ceiling file on the drop\'s first hit, and a flash after it', { palette: 4, from: 84, to: 124, swap: [100.1, strips], keys: [[101, 'flash'], [101.5, 'flash-end']] }],
];
for (const [what, zones] of CEILINGS) for (const [hand, o] of HANDS) test('no part of the ceiling flashes more than three times in a second, and the stage plays as without a ceiling, ' + what + ': ' + hand, function () {
  const random = dice(hand.length);
  // (the read's: strips 10 to 15, and the mapped quarter nearest to (1.05, -3.75); every quarter round a point; and any that hang together)
  holds(drive(zones(), o), drive([], o), function (e) { return [[9, 10, 11, 12, 13, 14].filter(function (k) { return k < e.plot.zones.length; }), around(e, 1.05, -3.75)].concat(Array.from({ length: 40 }, function (_, i) { return i % 2 ? around(e, 10 * random() - 5, 10 * random() - 5) : connected(e, 1 + Math.floor(e.plot.zones.length * random()), random); })); });
});

test('any set of zones that hang together, of any size, under random hands, tempos, colours, ceilings and new files, a hundred times six seconds', function () {
  let sets = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const random = dice(seed), pick = function <T>(a: T[]): T { return a[Math.floor(random() * a.length)]; };
    const from = 190 * random(), bpm = 100 + 74 * random(), to = from + 6 * bpm / 60, often = pick([0.3, 0.8, 2]), keys: Press[] = [];
    for (let b = from; b < to; b += 2 * often * random()) keys.push([b, pick<Key>(['flash', 'flash-end', 'blackout', 'up', 'down', 'hold'])]);
    const o: Run = { bpm, from, to, keys, palette: Math.floor(8 * random()), level: pick([1, 0.9, 0.5]), swap: random() < 0.4 ? [from + random() * (to - from), pick([strips, mapped, function (z: Zone[]) { return z.slice().reverse().map(function (x, i) { return Object.assign({}, x, { address: z[i].address }); }); }])] : undefined };
    try { holds(drive(pick([strips, mapped])(), o), drive([], o), function (e) { return Array.from({ length: 20 }, function () { sets++; return connected(e, 1 + Math.floor(e.plot.zones.length * Math.pow(random(), 1.5)), random); }); }); } catch (x) { throw new Error('seed ' + seed + ': ' + (x as Error).message); }
  }
  assert.ok(sets >= 2000);
});

/** One stage lamp and two zones (channels 317 and 320), white: what they want at frame i, and what they get. `news`: at this frame the ceiling's file is another one. */
function small(want: (i: number) => [number, number, number], frames: number, news = -1): Array<{ t: number; light: Float32Array }> {
  const out: Array<{ t: number; light: Float32Array }> = [];
  let g = new Guard([1, 0, 0], [317, 320]);
  for (let i = 0; i < frames; i++) {
    if (i === news) { const n = new Guard([1, 0, 0], [317, 320]); n.follow(g, function (l) { return l; }); g = n; }
    out.push({ t: i / RATE, light: g.step(i / RATE, Float32Array.from(want(i).flatMap(function (v) { return [v, v, v]; }))) });
  }
  return out;
}
for (const news of [-1, 60]) test('a zone that comes to its sharp change only just after the hit: four hits of the stage in 1.05 seconds are not four for it' + (news < 0 ? '' : ', also with a new file between them'), function () {
  // The stage and the second zone go on and off at 40, 54, 68 and 82 (never more than three in a second). The first zone goes 0.2 with each hit, and from the first one a little further
  // for a tenth of a second: so its first sharp change is counted at 44, and one with the fourth hit would be the fourth within a second
  const hits = [40, 54, 68, 82], on = function (i: number): boolean { return hits.filter(function (h) { return i >= h; }).length % 2 === 1; };
  const got = small(function (i) { return [on(i) ? 1 : 0, on(i) ? 0.2 + 0.06 * Math.min(1, (i - 40) / 4) + (i >= 68 ? 0.1 : 0) : 0, on(i) ? 1 : 0]; }, 130, news);
  assert.equal(countSharp(got, [[1, 0, 0]]).all, 4, 'the stage has its four');
  [[0, 1, 0], [0, 0, 1], [0, 0.5, 0.5]].forEach(function (set) { const n = countSharp(got, [set]); assert.ok(n.most <= MOST, 'zones ' + set.join() + ': ' + n.most + ' in a second'); });
  const jumps = got.filter(function (f, i) { return i && changed(got[i - 1].light, f.light, [[0, 0, 1]]) > 0.25; }).map(function (f) { return f.t; });
  jumps.forEach(function (t, k) { assert.ok(k < MOST || t - jumps[k - MOST] > 1.1, 'hits at ' + jumps.join(' ')); });
});
test('the ceiling has no hit of its own: what it wants while the stage stands still, or goes slowly, it comes to in its time', function () {
  for (const stage of [function () { return 0.5; }, function (i: number) { return 0.5 + 0.3 * Math.sin(i / 12); }]) {
    const got = small(function (i) { const v = i % 30 < 15 ? 1 : 0; return [stage(i), v, v]; }, 200);
    got.forEach(function (f, i) { if (i) assert.ok(changed(got[i - 1].light, f.light, [[0, 1, 0]]) <= 0.25, 'a jump at frame ' + i); });
    assert.ok(Math.max(...got.map(function (f) { return f.light[3]; })) > 0.9, 'and it does come to it');
  }
});

test('with nobody at the keys the drop\'s hits are at full power on their kick, the second one too, on the stage and on all of the ceiling, at every tempo and in every palette', function () {
  for (const bpm of [100, 118, 124, 128, 132, 136, 140, 145, 150, 160, 174, 180]) for (const palette of [0, 1, 2, 3, 4, 5, 6, 7]) for (const [what, zones] of CEILINGS) {
    const { frames, engines: [e] } = drive(zones(), { bpm, palette, from: 96, to: 110 }), lead = 0.06 * bpm / 60; // (the lights are told 60 ms ahead)
    for (const beat of [100, 108]) {
      const light = shows(e, frames.filter(function (f) { return f.beat + lead >= beat - 1e-9; })[0].bytes);
      assert.ok(given(e, light) > 0.98 && given(e, light, true) > 0.98, what + ', ' + bpm + ' beats a minute, palette ' + palette + ', beat ' + beat + ': the stage has ' + given(e, light).toFixed(2) + ' of its light, the ceiling ' + given(e, light, true).toFixed(2));
    }
  }
});

// ---- The stage's channels are the stage's ----

/** The made-up rig with a second big bar at 321 to 336, as the rig room adds one. */
function two(): Rig { const rig = defaultRig(), big = rig.fixtures.filter(function (f) { return f.kind === 'bigbar'; })[0]; rig.fixtures.push(Object.assign({}, big, { id: 'bigbar2', address: 321, x: 2 })); return rig; }
const OWN: Array<[string, (z: Zone[]) => Zone[], number]> = [
  ['the read\'s case, zones from 317 on: six lie on the bar', function (z) { return z; }, 6],
  ['one zone that touches the bar\'s first channel with its blue', function (z) { return [Object.assign(z[0], { address: 319 })]; }, 1],
  ['one zone that touches its last channel with its red', function (z) { return [Object.assign(z[0], { address: 336 })]; }, 1],
  ['two zones clear of it, right before and right after', function (z) { return [Object.assign(z[0], { address: 318 }), Object.assign(z[1], { address: 337 })]; }, 0],
];
for (const [what, zones, out] of OWN) test('a light of the stage keeps its channels: ' + what, function () {
  const list = zones(mapped()), plot = plotOf(two(), list), mine = function (k: number): boolean { return k < 316 || k >= 320 && k < 336; };
  assert.equal(plot.clashes.length, out);
  assert.equal(plot.zones.length, list.length - out);
  plot.clashes.forEach(function (c) { assert.match(c, /^c\d+ \(channels \d+ to \d+\) on bigbar2$/); });
  const alone = drive([], { from: 84, to: 112 }, two()).frames;
  for (const level of [0, 1]) {
    let bar = 0, over = 0;
    drive(list, { from: 84, to: 112, level }, two()).frames.forEach(function (f, i) { f.bytes.forEach(function (b, k) { if (mine(k)) { assert.equal(b, alone[i].bytes[k], 'channel ' + (k + 1) + ' at beat ' + f.beat.toFixed(2)); if (k > 316) bar = Math.max(bar, b); } else over += b; }); });
    assert.equal(bar, 255, 'the bar has its hit');
    assert.equal(over > 0, level > 0 && plot.zones.length > 0);
  }
});
