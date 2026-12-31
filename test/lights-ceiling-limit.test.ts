// Two rules of the LED ceiling that nothing goes past (from the read of #246). No part of it that a person has over them changes sharply more than three
// times in a second, whatever a hand does at the keys and whenever; and the stage never pays for that, nor for the ceiling's channels: its frames are the
// same to the byte as in a room without a ceiling. The rigs, ceilings and tracks are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Zone } from '../src/rig/ceiling';
import { defaultRig, Rig } from '../src/rig/rig';
import { Engine, Key, RATE } from '../src/visualizer/lights/engine';
import { countSharp, MOST } from '../src/visualizer/lights/guard';
import { plotOf } from '../src/visualizer/lights/plot';
import { BEATS, given, mapped, moment, partsOf, shows, told, TRACK } from './lights-player';

/** Cables from the front to the back, side by side: as the ceiling is before it is mapped. */
function strips(): Zone[] { return Array.from({ length: 24 }, function (_, i) { return { id: 'c' + (i + 1), address: 317 + 3 * i, x: -5 + 10 * i / 23, y: 4, z: [-1.6, 0.9, 1.7, -0.4, -1.1, 1.8, 0.2][i % 7] }; }); }
const CEILINGS: Array<[string, () => Zone[]]> = [['24 strips', strips], ['a mapped one', mapped]];

type Press = [number, Key];
interface Run { bpm?: number; palette?: number; level?: number; from?: number; to?: number; keys?: Press[]; swap?: [number, () => Zone[]] }
interface Frame { t: number; beat: number; bytes: Uint8Array }
/** The track with a hand at the keys (at these beats), and at `swap` another ceiling file. */
function drive(zones: Zone[], o: Run, rig: Rig = defaultRig()): { frames: Frame[]; engines: Engine[] } {
  const bpm = o.bpm || 140, level = o.level === undefined ? 1 : o.level, engines = [new Engine(rig, zones, level)], frames: Frame[] = [], keys = (o.keys || []).slice();
  for (let i = 0; ; i++) {
    const t = i / RATE, beat = (o.from || 0) + t * bpm / 60, story = told(TRACK, beat);
    if (beat >= (o.to || BEATS)) return { frames, engines };
    if (o.swap && engines.length < 2 && beat >= o.swap[0]) { const next = new Engine(rig, zones.length ? o.swap[1]() : [], level); next.follow(engines[0]); engines.push(next); }
    const e = engines[engines.length - 1];
    while (keys.length && beat >= keys[0][0]) e.key(keys.shift()![1]);
    frames.push({ t, beat, bytes: Uint8Array.from(e.step(t, i ? 1 / RATE : 0, moment(story, beat, bpm, (o.palette || 0) + story.drops, TRACK))) });
  }
}
/** `key` held for `sec` seconds, every `every` seconds from beat `from` to beat `to`. */
function taps(from: number, to: number, every: number, sec: number): Press[] { const out: Press[] = []; for (let b = from; b < to; b += every * 140 / 60) out.push([b, 'flash'], [b + sec * 140 / 60, 'flash-end']); return out; }

// (In TRACK the drop begins at beat 100, its second hit is at 108; the drop has the palette after the one that is given: 4 gives it the violet and pink one)
const HANDS: Array<[string, Run]> = [
  ...[0, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5].map(function (after): [string, Run] { return ['the read\'s case: the flash held for 200 ms, ' + after + ' beats after the drop\'s second hit', { palette: 4, from: 84, to: 124, keys: [[108 + after, 'flash'], [108 + after + 0.2 * 140 / 60, 'flash-end']] }]; }),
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
  const it = drive(zones(), o), alone = drive([], o);
  it.frames.forEach(function (f, i) { assert.ok(Buffer.from(f.bytes.subarray(0, 316)).equals(Buffer.from(alone.frames[i].bytes.subarray(0, 316))), 'the stage at beat ' + f.beat.toFixed(2)); });
  it.engines.forEach(function (e, k) {
    // (the first file's zones up to where the second one comes; the second one's over all of it: its channels were the first one's before)
    const lights = it.frames.filter(function (f) { return k > 0 || !o.swap || f.beat < o.swap[0]; }).map(function (f) { return { t: f.t, light: shows(e, f.bytes) }; });
    assert.ok(countSharp(lights, e.plot.shares).most <= MOST, 'stage and ceiling together');
    assert.ok(countSharp(lights, [e.plot.shares[1]]).most <= MOST, 'all of the ceiling');
    partsOf(e).forEach(function (part, z) { const n = countSharp(lights, [part]).most; assert.ok(n <= MOST, 'the part around zone ' + (z + 1) + ': ' + n + ' in a second'); });
  });
});

test('random hands, tempos, colours, ceilings and new files, a hundred times six seconds: the stage, the ceiling, the two together and every part keep to it, and the stage plays as without a ceiling', function () {
  for (let seed = 1; seed <= 100; seed++) {
    let s = seed * 7919 + 13;
    const random = function (): number { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }, pick = function <T>(a: T[]): T { return a[Math.floor(random() * a.length)]; };
    const from = 190 * random(), bpm = 100 + 74 * random(), to = from + 6 * bpm / 60, often = pick([0.3, 0.8, 2]), keys: Press[] = [];
    for (let b = from; b < to; b += 2 * often * random()) keys.push([b, pick<Key>(['flash', 'flash-end', 'blackout', 'up', 'down', 'hold'])]);
    const o: Run = { bpm, from, to, keys, palette: Math.floor(8 * random()), level: pick([1, 0.9, 0.5]), swap: random() < 0.3 ? [from + random() * (to - from), pick([strips, mapped])] : undefined };
    const it = drive(pick([strips, mapped])(), o), alone = drive([], o);
    it.frames.forEach(function (f, i) { assert.ok(Buffer.from(f.bytes.subarray(0, 316)).equals(Buffer.from(alone.frames[i].bytes.subarray(0, 316))), 'seed ' + seed + ': the stage at beat ' + f.beat.toFixed(2)); });
    it.engines.forEach(function (e, k) {
      const lights = it.frames.filter(function (f) { return k > 0 || !o.swap || f.beat < o.swap[0]; }).map(function (f) { return { t: f.t, light: shows(e, f.bytes) }; }), [stage, ceiling] = e.plot.shares;
      ([['the stage', [stage]], ['the ceiling', [ceiling]], ['the two together', [stage, ceiling]]] as Array<[string, number[][]]>).concat(partsOf(e).map(function (p, z) { return ['the part around zone ' + (z + 1), [p]]; })).forEach(function ([what, of]) {
        const n = countSharp(lights, of).most;
        assert.ok(n <= MOST, 'seed ' + seed + ', ' + what + ': ' + n + ' in a second');
      });
    });
  }
});

test('the price is small: with nobody at the keys the drop\'s first hit is on all of the ceiling with the first kick, and its second one within a fifth of a second', function () {
  for (const [what, zones] of CEILINGS) for (const palette of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const { frames, engines: [e] } = drive(zones(), { palette, from: 84, to: 112 }), at = function (b: number): number { return given(e, shows(e, frames.filter(function (f) { return f.beat >= b - 0.14; })[0].bytes), true); };
    assert.ok(at(100) > 0.98, what + ', palette ' + palette + ': ' + at(100).toFixed(2) + ' of its light on the first frame of the drop');
    assert.ok(at(108) > 0.55 && at(108 + 0.2 * 140 / 60) > 0.9, what + ', palette ' + palette + ': ' + at(108).toFixed(2) + ' of it on the second hit\'s first frame, ' + at(108 + 0.2 * 140 / 60).toFixed(2) + ' a fifth of a second later'); // (it goes as far at once as the stage does)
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
