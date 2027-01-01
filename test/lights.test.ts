// The room's lights (src/visualizer/lights/): the rules that every look keeps, whatever the story does; a frame through the lights' profiles, read
// back by the rig room's own reader; where the heads turn; the flash limit; the latency; the keys; the road to the bridge. Rigs and tracks are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lightOf, lightsOf, Values } from '../src/rig/dmx';
import { defaultRig, Rig, rigText } from '../src/rig/rig';
import { turnOf } from '../src/rig/room';
import { AudioFrame } from '../src/visualizer/audio';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Accents, stageLights } from '../src/visualizer/lights/accents';
import { ahead, Engine, Key, PACE, RATE } from '../src/visualizer/lights/engine';
import { changed, countSharp, Guard, MOST } from '../src/visualizer/lights/guard';
import { noLook, restLook } from '../src/visualizer/lights/language';
import { aim, emit, LATENCY_MS, plotOf, rangeOf, Rgb, Turn, turned, Vec, write } from '../src/visualizer/lights/plot';
import { Lights, openLights } from '../src/visualizer/lights/road';
import { DARK } from '../src/visualizer/lights/shapes';
import { Any, Bridge, colours, given, mapped, moment, Part, play, Sent, shareOf, shows, told, TRACK } from './lights-player';

/** The kinds of channel of each light, by what is sent on them. */
function channels(rig: Rig): Array<{ name: string; at: number; id: string }> {
  const out: Array<{ name: string; at: number; id: string }> = [];
  rig.fixtures.forEach(function (f) { rig.profiles[f.profile].channels.forEach(function (name, k) { out.push({ name, at: f.address - 1 + k, id: f.id }); }); });
  return out;
}

/** Another rig: other places, a head upside down on a truss, fine channels, a bar with a strobe and a dimmer, a light nobody knows. */
function other(): Rig {
  const r = defaultRig();
  r.booth = { x: 2, z: 0, width: 2, depth: 1, height: 1, yaw: -90 };
  r.audience = { x: -3, z: 0.5 };
  r.profiles.fine = { channels: ['dimmer', 'pan', 'pan-fine', 'tilt', 'tilt-fine', 'speed', 'red', 'green', 'blue', 'strobe'], panRange: 360, tiltRange: 270 };
  r.profiles.back = Object.assign({}, r.profiles.fine, { panRange: -540, tiltRange: -180 }); // it turns the other way
  r.profiles.odd = { channels: [] };
  r.profiles.washer = { channels: ['strobe', 'dimmer', 'red', 'green', 'blue', 'amber', 'uv', 'unknown'] };
  const f = function (id: string, kind: string, address: number, profile: string, x: number, y: number, z: number, more: Any = {}): Any { return Object.assign({ id, kind, address, profile, x, y, z, yaw: -90, pitch: kind === 'bar' ? 90 : 0, roll: 0 }, more); };
  r.fixtures = [f('h1', 'head', 200, 'fine', 1, 3, -2, { roll: 180 }), f('h2', 'head', 220, 'back', 1, 0, 2, { yaw: 37 }), f('b1', 'bar', 1, 'washer', 3, 0, -3), f('b2', 'bar', 21, 'washer', 3, 0, 3), f('b3', 'bar', 505, 'washer', 3, 0, 4), f('x', 'bar', 400, 'odd', 0, 0, 0)] as Rig['fixtures'];
  return r;
}

// ---- The rules every look keeps ----

const RUNS: Array<[string, () => Rig, { bpm: number; ear?: boolean; palette?: number }]> = [
  ['the decks, 140 beats a minute', defaultRig, { bpm: 140 }],
  ['the decks, as fast as it gets', defaultRig, { bpm: 170, palette: 3 }],
  ['the decks, slow', defaultRig, { bpm: 118, palette: 5 }],
  ['the microphone', defaultRig, { bpm: 138, ear: true, palette: 6 }],
  ['another rig', other, { bpm: 132, palette: 1 }],
];
for (const [what, rig, o] of RUNS) test('a whole track, ' + what + ': at most three sharp changes in a second, no strobe, nothing on a channel nobody knows, no head too fast', function () {
  const e = new Engine(rig()), sent = play(e, o), of = channels(e.plot.rig), known = /^(red|green|blue|white|amber|dimmer|pan|tilt|pan-fine|tilt-fine)$/;
  const count = countSharp(sent, e.plot.shares);
  assert.ok(count.most <= MOST, count.most + ' in a second');
  assert.ok(count.all > 3, 'nothing happens');
  const mine = new Set(of.map(function (c) { return c.at; }));
  sent.forEach(function (s) {
    assert.equal(s.bytes.length, 512);
    of.forEach(function (c) { if (!known.test(c.name)) assert.equal(s.bytes[c.at] || 0, 0, c.name + ' of ' + c.id + ' at beat ' + s.beat); });
    s.bytes.forEach(function (b, i) { if (b && !mine.has(i)) assert.fail('channel ' + (i + 1) + ' is no light\'s'); });
  });
  // a head's way in a quarter of a second, by its own bytes (a step of one is up to two degrees)
  e.plot.rig.fixtures.forEach(function (f) {
    if (f.kind !== 'head') return;
    const pans = new Set(sent.map(function (s) { return s.bytes[f.address - 1 + e.plot.rig.profiles[f.profile].channels.indexOf('pan')]; }));
    assert.ok(pans.size > 12, f.id + ' stands still');
    const at = function (s: Sent): Turn { const v: Values = {}; s.bytes.forEach(function (b, i) { v[i + 1] = b; }); const l = lightOf(f, e.plot.rig.profiles[f.profile], v); return { pan: l.pan!, tilt: l.tilt! }; };
    const r = rangeOf(e.plot.rig, f);
    for (let i = 10; i < sent.length; i += 5) {
      const a = at(sent[i - 10]), b = at(sent[i]);
      assert.ok(Math.abs(a.pan - b.pan) <= PACE / 4 + 2 * Math.abs(r.pan) / 255 && Math.abs(a.tilt - b.tilt) <= PACE / 4 + 2 * Math.abs(r.tilt) / 255, f.id + ' at beat ' + sent[i].beat);
    }
  });
});

test('before a drop that the decks announce every lamp is dark, and on its first beat nearly all of the rig is on', function () {
  const e = new Engine(defaultRig()), sent = play(e), lead = LATENCY_MS / 1000 * 140 / 60;
  const drops: number[] = [];
  TRACK.reduce(function (b, p) { if (p[0] === 'drop') drops.push(b); return b + p[1]; }, 0);
  assert.equal(drops.length, 2);
  for (const d of drops) {
    sent.filter(function (s) { return s.beat > d - DARK + 0.1 && s.beat < d - lead - 0.1; }).forEach(function (s) { assert.equal(given(e, s.light), 0, 'at ' + (s.beat - d)); });
    const hit = sent.filter(function (s) { return s.beat >= d - lead; })[0];
    assert.ok(given(e, hit.light) > 0.95, 'the hit: ' + given(e, hit.light));
    assert.ok(hit.beat - d < -lead + 0.07, 'it is sent early enough to be seen on the beat: ' + (hit.beat - d));
  }
});

test('a build that falls into a breakdown climbs to its own end as one before a drop does; there nothing goes dark, nothing hits, and the light falls within two beats', function () {
  const rest: Part[] = [['build', 32], ['breakdown', 64], ['build', 32], ['drop', 16], ['peak', 32]], end = 96;
  for (const before of [[['intro', 16], ['groove', 48]], [['drop', 16], ['peak', 48]]] as Part[][]) for (const ceiling of [false, true]) {
    const e = new Engine(defaultRig(), ceiling ? mapped() : []), sent = play(e, { track: before.concat(rest), from: 40, to: 200 }), what = (ceiling ? 'the ceiling' : 'the stage') + ' after a ' + before[1][0];
    const of = function (from: number, to: number): number[] { return sent.filter(function (s) { return s.beat >= from && s.beat < to; }).map(function (s) { return given(e, s.light, ceiling); }); };
    const mean = function (v: number[]): number { return v.reduce(function (a, b) { return a + b; }, 0) / v.length; };
    const first = mean(of(end - 28, end - 20)), last = mean(of(end - 4, end)), real = mean(of(end + 96 - 6, end + 96 - 2.5)), groove = mean(of(end - 48, end - 32)), begins = mean(of(end - 30, end - 24));
    assert.ok(begins > 0.9 * groove, what + ' goes calm as the riser begins: ' + groove + ' to ' + begins);
    assert.ok(last > 1.15 * first, what + ' does not climb: ' + first + ' to ' + last);
    assert.ok(last > 0.8 * real, what + ' stands lower than at the top of a build before a drop: ' + last + ', ' + real);
    assert.ok(Math.min(...of(end - 4, end)) > 0.5 * last, what + ' goes dark before the breakdown');
    assert.ok(Math.max(...of(end, end + 8)) <= 1.02 * Math.max(...of(end - 4, end)), what + ' is hit');
    assert.ok(mean(of(end + 2, end + 4)) < 0.6 * last, what + ' does not fall: ' + last + ' to ' + mean(of(end + 2, end + 4)));
  }
});

test('from the microphone nobody knows when the drop comes: nothing goes dark before it, and the hit is there with the story\'s own word', function () {
  const e = new Engine(defaultRig()), sent = play(e, { ear: true }), drop = 100;
  sent.filter(function (s) { return s.beat > 86 && s.beat < drop; }).forEach(function (s) { assert.ok(given(e, s.light) > 0.05, 'dark at ' + s.beat); });
  assert.ok(given(e, sent.filter(function (s) { return s.beat >= drop; })[0].light) > 0.95);
});

test('a drop that the ear hears in the middle of a beat beats with the music all the same', function () {
  const e = new Engine(defaultRig()), late = 0.42, top: number[] = [];
  let last = 0;
  for (let i = 0; i < 40 * 6; i++) {
    const beat = 100 + late + i / RATE * 140 / 60, s = Object.assign({}, STORY_AT_REST, { chapter: 'drop', beatsIn: beat - 100 - late, p: 0.2, beatsLeft: null, drops: 1 }) as Story;
    const now = given(e, shows(e, e.step(i / RATE, 1 / RATE, moment(s, beat, 140))));
    if (beat > 104.5 && beat < 107.5 && now > last + 0.05) top.push((beat + LATENCY_MS / 1000 * 140 / 60) % 1);
    last = now;
  }
  assert.ok(top.length >= 3);
  top.forEach(function (x) { assert.ok(x < 0.08 || x > 0.97, 'a hit at ' + x.toFixed(2) + ' of the beat'); });
});

test('every chapter is lit, and each in its measure: the drop the most, the peak more than the groove, the intro and the outro the least', function () {
  const e = new Engine(defaultRig()), by: { [c: string]: number[] } = {};
  play(e).forEach(function (s) { (by[s.story.chapter] = by[s.story.chapter] || []).push(given(e, s.light)); });
  const mean = function (c: Chapter): number { return by[c].reduce(function (a, b) { return a + b; }, 0) / by[c].length; };
  const order: Chapter[] = ['drop', 'peak', 'groove', 'intro'];
  order.slice(1).forEach(function (c, i) { assert.ok(mean(order[i]) > 1.2 * mean(c), order[i] + ' ' + mean(order[i]) + ', ' + c + ' ' + mean(c)); });
  assert.ok(mean('outro') < mean('groove') && Math.min(...by.outro) > 0.01, 'the outro thins, and is never black');
});

test('the build closes in: the heads\' spots come together under the ceiling', function () {
  const e = new Engine(defaultRig()), rig = e.plot.rig, spread: number[] = [];
  /** Where a head's beam meets the height of the ceiling. */
  const spot = function (s: Sent, i: number): Vec {
    const c = e.plot.cells[i], f = rig.fixtures[c.fixture], v: Values = {};
    s.bytes.forEach(function (b, k) { v[k + 1] = b; });
    const l = lightOf(f, rig.profiles[f.profile], v), p = l.pan! * Math.PI / 180, t = l.tilt! * Math.PI / 180;
    const d = turned(f, [-Math.sin(t) * Math.sin(p), Math.cos(t), -Math.sin(t) * Math.cos(p)]), k = (rig.room.height - c.at[1]) / Math.max(0.05, d[1]);
    return [c.at[0] + d[0] * k, rig.room.height, c.at[2] + d[2] * k];
  };
  const heads = e.plot.cells.map(function (c, i) { return c.kind === 'head' ? i : -1; }).filter(function (i) { return i >= 0; });
  play(e, { from: 60, to: 97.5 }).forEach(function (s) { if (Math.abs(s.beat - 88) < 0.03 || Math.abs(s.beat - 97) < 0.03) { const xs = heads.map(function (i) { return spot(s, i)[0]; }); spread.push(Math.max(...xs) - Math.min(...xs)); } });
  assert.ok(spread[spread.length - 1] < 0.4 * spread[0], spread.join(' '));
});

test('a loop held just before a drop lights one hit, not one at every turn; and when he lets go the drop is lit', function () {
  const e = new Engine(defaultRig()), power: number[] = [];
  let t = 0;
  const go = function (b: number): number { const s = told(TRACK, b), out = given(e, shows(e, e.step(t, 1 / RATE, moment(s, b, 140, 2, TRACK)))); t += 1 / RATE; return out; };
  for (let b = 92; b < 98; b += 140 / 60 / RATE) go(b);
  // the last two beats before the drop, six times round: at each end the deck stands within the lead of the drop
  for (let turn = 0; turn < 6; turn++) { let most = 0; for (let b = 98; b < 99.97; b += 140 / 60 / RATE) { const p = go(b); if (b > 99) most = Math.max(most, p); } power.push(most); }
  assert.ok(power[0] > 0.9, 'the first is taken for the drop');
  power.slice(1).forEach(function (p, i) { assert.equal(p, 0, 'turn ' + (i + 2) + ' lit it again'); });
  let hit = 0;
  for (let b = 98; b < 101; b += 140 / 60 / RATE) hit = Math.max(hit, b >= 100 ? go(b) : (go(b), 0));
  assert.ok(hit > 0.9, 'the drop itself: ' + hit);
});

// ---- Ahead of the music ----

const LEADS: Array<[string, number, number, Partial<Story>, { chapter: Chapter; beatsIn: number; toDrop: number | null; drops: number }]> = [
  ['in the middle of a groove', 60, 120, { chapter: 'groove', beatsIn: 8, beatsLeft: 24, toDrop: null }, { chapter: 'groove', beatsIn: 8.12, toDrop: null, drops: 0 }],
  ['a drop still far', 60, 120, { chapter: 'build', beatsIn: 8, beatsLeft: 8, toDrop: 8 }, { chapter: 'build', beatsIn: 8.12, toDrop: 7.88, drops: 0 }],
  ['a drop that is there by the time the light is', 60, 120, { chapter: 'build', beatsIn: 15.95, beatsLeft: 0.05, toDrop: 0.05 }, { chapter: 'drop', beatsIn: 0.07, toDrop: null, drops: 1 }],
  ['the same with a slower rig', 200, 120, { chapter: 'build', beatsIn: 15.7, beatsLeft: 0.3, toDrop: 0.3 }, { chapter: 'drop', beatsIn: 0.1, toDrop: null, drops: 1 }],
  ['no other chapter is told ahead', 60, 120, { chapter: 'groove', beatsIn: 31.95, beatsLeft: 0.05, toDrop: null }, { chapter: 'groove', beatsIn: 31.99, toDrop: null, drops: 0 }],
  ['by ear', 60, 120, { chapter: 'build', beatsIn: 9, beatsLeft: null, toDrop: null }, { chapter: 'build', beatsIn: 9.12, toDrop: null, drops: 0 }],
];
for (const [what, ms, bpm, s, want] of LEADS) test('what is sent now is the light of ' + ms + ' ms from now: ' + what, function () {
  const n = ahead(moment(Object.assign({}, STORY_AT_REST, s), 100, bpm), ms / 1000 * bpm / 60);
  const near = function (a: number | null, b: number | null): boolean { return a === b || (a !== null && b !== null && Math.abs(a - b) < 1e-9); };
  assert.ok(n.chapter === want.chapter && near(n.beatsIn, want.beatsIn) && near(n.toDrop, want.toDrop) && n.drops === want.drops, JSON.stringify(n));
  assert.ok(near(n.beat, 100 + ms / 1000 * bpm / 60));
});
test('the rig file says how long the light takes; without a number, or with none that can be, it is ' + LATENCY_MS + ' ms', function () {
  const of = function (v: unknown): number { return plotOf(Object.assign(defaultRig(), { latencyMs: v }) as Rig).latencyMs; };
  assert.deepEqual([of(undefined), of(0), of(120), of('80'), of(-5), of(NaN)], [LATENCY_MS, 0, 120, LATENCY_MS, LATENCY_MS, LATENCY_MS]);
});

// ---- A frame through a profile ----

const MIXES: Array<[string, string[], Rgb, { [colour: string]: number }]> = [
  ['a pure colour', ['red', 'green', 'blue', 'white'], [0, 0.5, 1], { red: 0, green: 0.5, blue: 1, white: 0 }],
  ['a pale one: its white comes from the white LEDs', ['red', 'green', 'blue', 'white'], [1, 0.75, 0.5], { red: 0.5, green: 0.25, blue: 0, white: 0.5 }],
  ['more than a full mix: the white ones and the others together', ['red', 'green', 'blue', 'white'], [2, 2, 2], { red: 1, green: 1, blue: 1, white: 1 }],
  ['white where there are no white LEDs', ['red', 'green', 'blue', 'amber'], [1, 1, 1], { red: 1, green: 1, blue: 1, amber: 0 }],
  ['a sunrise: from the amber ones', ['red', 'green', 'blue', 'amber'], [1, 0.55, 0], { red: 0, green: 0, blue: 0, amber: 1 }],
  ['red stays red beside amber', ['red', 'green', 'blue', 'amber'], [1, 0, 0], { red: 1, green: 0, blue: 0, amber: 0 }],
];
for (const [what, has, colour, want] of MIXES) test('a colour through the LEDs a lamp has: ' + what, function () {
  const m = emit(colour, 0, has);
  Object.keys(want).forEach(function (k) { assert.ok(Math.abs(m[k] - want[k]) < 1e-9, k + ' ' + m[k]); });
});

test('what is sent is what was meant: every light, every section of the big bar, dim and bright, read back by the rig room', function () {
  for (const rig of [defaultRig(), other()]) {
    const plot = plotOf(rig), light = new Float32Array(3 * plot.cells.length), turns = rig.fixtures.map(function (f): Turn | null { return f.kind === 'head' ? { pan: 40, tilt: -30 } : null; });
    plot.cells.forEach(function (c, i) { light.set([[1, 0.2, 0], [0.02, 0.1, 0.1], [0.3, 0.3, 0.9], [0, 0.6, 0.05]][i % 4], 3 * i); });
    const v: Values = {};
    write(plot, light, turns, new Uint8Array(512)).forEach(function (b, i) { v[i + 1] = b; });
    const lights = lightsOf(rig, v);
    plot.cells.forEach(function (c, i) {
      const f = rig.fixtures[c.fixture], l = lights.get(f.id)!, s = l.sections[c.section];
      if (f.address + rig.profiles[f.profile].channels.length > 513) return; // it hangs over the end of the line
      [s.r, s.g, s.b].forEach(function (x, k) { assert.ok(Math.abs(x - light[3 * i + k]) < 0.012, f.id + '/' + c.section + ' ' + [s.r, s.g, s.b] + ' for ' + Array.from(light.slice(3 * i, 3 * i + 3))); });
      if (c.kind === 'head') assert.ok(Math.abs(l.pan! - 40) < 1.1 && Math.abs(l.tilt! + 30) < 0.6, l.pan + ' ' + l.tilt);
    });
  }
});

test('left and right are the crowd\'s, by where the lights stand: not by their addresses, and wherever the booth is', function () {
  const p = plotOf(defaultRig()), u = function (id: string): number { return p.cells.filter(function (c) { return p.rig.fixtures[c.fixture].id === id; })[0].u; };
  assert.ok(u('bar1') < u('bar2') && u('bar3') < 0 && u('bar4') > 0 && u('head1') < 0 && u('head7') > 0);
  assert.deepEqual(p.cells.filter(function (c) { return c.kind === 'big'; }).map(function (c) { return Math.sign(Math.round(100 * c.u)); }), [-1, 0, 1], 'the big bar\'s sections');
  const beside = p.cells.filter(function (c) { return c.kind === 'bar' && c.out === 0; }).map(function (c) { return p.rig.fixtures[c.fixture].id; });
  assert.deepEqual(beside, ['bar3', 'bar4']);
  const q = plotOf(other()); // the crowd looks towards +x there: its right is +z
  const b = q.cells.filter(function (c) { return c.kind === 'bar'; });
  assert.ok(b[0].u < 0 && b[1].u > 0 && b[2].u > b[1].u);
});

test('in a look of two colours the heads take turns from the booth outwards, each side by itself, however many stand there; and the two beside the booth are alike', function () {
  const MOMENTS: Array<[string, number]> = [['the groove', 24], ['its next four bars', 40], ['the peak', 118.5], ['its next bar', 122.5]];
  for (let left = 1; left <= 5; left++) for (let right = 1; right <= 5; right++) {
    const rig = defaultRig(), add = function (side: string, i: number, x: number, address: number): void { rig.fixtures.push({ id: side + i, kind: 'head', address, profile: 'head-wash', x, y: 0, z: -3, yaw: 0, pitch: 0, roll: 0 }); };
    rig.fixtures = rig.fixtures.filter(function (f) { return f.kind !== 'head'; });
    for (let i = 4; i >= 0; i--) { if (i < left) add('left', i, -1.5 - 0.6 * i, 101 + 10 * i); if (i < right) add('right', i, 1.5 + 0.6 * i, 151 + 10 * i); } // (in the file the outermost first)
    for (const [what, beat] of MOMENTS) {
      const e = new Engine(rig), m = moment(told(TRACK, beat), beat, 140, 2, TRACK);
      let light = new Float32Array(0);
      for (let i = 0; i < 2 * RATE; i++) light = shows(e, e.step(i / RATE, 1 / RATE, m));
      const hue = function (id: string): number[] {
        const i = e.plot.cells.findIndex(function (c) { return c.id === id + '/0'; }), c = Array.from(light.subarray(3 * i, 3 * i + 3)), most = Math.max(...c);
        assert.ok(most > 0.05, id + ' is dark');
        return c.map(function (v) { return v / most; });
      };
      const row = function (side: string, n: number): string {
        let all = '';
        for (let i = 0; i < n; i++) {
          const a = hue('left0'), b = hue(side + i), far = Math.max(...a.map(function (v, j) { return Math.abs(v - b[j]); }));
          assert.ok(far < 0.05 || far > 0.3, side + i + ' has neither colour: ' + far);
          all += far > 0.3 ? 'B' : 'A';
        }
        return all;
      };
      assert.deepEqual([row('left', left), row('right', right)], ['ABABA'.slice(0, left), 'ABABA'.slice(0, right)], what + ', ' + left + ' on the left, ' + right + ' on the right');
    }
  }
  // With four on a side, which the looks were first made with, it is what it was then: one colour or the other by every third of the way out
  const four = plotOf(defaultRig()).cells.filter(function (c) { return c.kind === 'head' && c.side < 0; });
  assert.deepEqual(four.map(function (c) { return c.nth % 2; }), four.map(function (c) { return Math.round(c.out * 3) % 2; }));
  assert.equal(four.length, 4);
});

test('a light is turned as the rig room draws it', function () {
  for (const [yaw, pitch, roll] of [[0, 0, 0], [30, 0, 0], [-75, 90, 0], [10, 40, 180], [200, -35, 25]]) for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -0.4, 0.8]] as Vec[]) {
    const want = new THREE.Vector3(...v).applyQuaternion(turnOf({ yaw, pitch, roll })), is = turned({ yaw, pitch, roll }, v);
    is.forEach(function (x, i) { assert.ok(Math.abs(x - want.getComponent(i)) < 1e-9, [yaw, pitch, roll] + ': ' + is + ' for ' + want.toArray()); });
  }
});

test('a head sent to a point looks at it, on its feet and upside down, and by the shorter way', function () {
  for (const rig of [defaultRig(), other()]) {
    const plot = plotOf(rig);
    plot.cells.forEach(function (c) {
      if (c.kind !== 'head') return;
      const f = rig.fixtures[c.fixture], r = rangeOf(rig, f);
      for (const to of [[0, 4, 0], [1, 3.4, 2], [-3, 2, -1]] as Vec[]) for (const now of [{ pan: 0, tilt: 0 }, { pan: 120, tilt: 50 }, { pan: -170, tilt: -40 }]) {
        const a = aim(rig, c, to, now), p = a.pan * Math.PI / 180, t = a.tilt * Math.PI / 180;
        assert.ok(Math.abs(a.pan) <= Math.abs(r.pan) / 2 && Math.abs(a.tilt) <= Math.abs(r.tilt) / 2, 'inside its ranges');
        const d = turned(f, [-Math.sin(t) * Math.sin(p), Math.cos(t), -Math.sin(t) * Math.cos(p)]), w = to.map(function (x, i) { return x - c.at[i]; }), n = Math.hypot(...w);
        const off = Math.acos(Math.min(1, (d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) / n)) * 180 / Math.PI;
        if (Math.abs(a.tilt) < Math.abs(r.tilt) / 2 - 0.01) assert.ok(off < 0.01, f.id + ' looks ' + off + ' degrees past ' + to);
        if (Math.abs(r.pan) === 540) assert.ok(Math.abs(a.pan - now.pan) <= 200, f.id + ' turns from ' + now.pan + ' to ' + a.pan);
      }
    });
  }
});

// ---- The flash limit ----

const SHARE = [[0.25, 0.25, 0.25, 0.25]];
function all(v: number): number[] { return new Array(12).fill(v); }
const STROBES: Array<[string, (i: number) => number[], number]> = [ // of forty frames a second; the most sharp changes that are asked for in a second
  ['the whole rig on and off at every frame', function (i) { return all(i % 2); }, 40],
  ['ten flashes a second', function (i) { return all(i % 4 < 2 ? 1 : 0); }, 20],
  ['two halves in turn, eight times a second: as much light, in other places', function (i) { return all(0).map(function (_, k) { return (k < 6) === (i % 5 < 3) ? 1 : 0; }); }, 16],
  ['from red to blue, ten times a second', function (i) { return all(0).map(function (_, k) { return k % 3 === (i % 4 < 2 ? 0 : 2) ? 1 : 0; }); }, 20],
  ['short flashes, five a second', function (i) { return all(i % 8 === 0 ? 1 : 0); }, 10],
];
for (const [what, light, asked] of STROBES) test('the flash limit: ' + what, function () {
  const g = new Guard(SHARE), sent = [{ t: -1e-9, light: new Float32Array(12) }], want = [{ t: -1e-9, light: new Float32Array(12) }];
  for (let i = 0; i < 160; i++) { const w = Float32Array.from(light(i + 1)); want.push({ t: i / 40, light: w }); sent.push({ t: i / 40, light: g.step(i / 40, w) }); }
  assert.ok(countSharp(sent, SHARE).most <= MOST, 'sent ' + countSharp(sent, SHARE).most);
  // and by eye, without the counter: how often the whole rig together jumps by more than a quarter from one frame to the next
  let most = 0;
  for (let i = 0; i + 40 < sent.length; i++) { let n = 0; for (let j = i + 1; j <= i + 40; j++) if (changed(sent[j - 1].light, sent[j].light, SHARE) > 0.25) n++; most = Math.max(most, n); }
  assert.ok(most <= MOST, most + ' jumps in forty frames');
  assert.ok(asked > MOST);
});
test('the flash limit leaves alone what is no flash: a hit a beat that dies away, a lamp that goes on alone, a slow swell', function () {
  const calm: Array<(t: number) => number[]> = [
    function (t) { return all(0.3 + 0.6 * Math.exp(-4 * ((t * 2.4) % 1) / 2.4)); },
    function (t) { return all(0.2).map(function (v, k) { return Math.floor(k / 3) === Math.floor(t * 12) % 4 ? 0.95 : v; }).map(function (v, k) { return k < 3 ? v : 0.2; }); },
    function (t) { return all(0.5 - 0.5 * Math.cos(t * 2)); },
  ];
  for (const f of calm) { const g = new Guard(SHARE); for (let i = 0; i < 200; i++) { const w = Float32Array.from(f(i / 40)), out = g.step(i / 40, w); if (i > 4) assert.deepEqual(Array.from(out), Array.from(w), 'at ' + i); } }
});
test('the flash limit holds for any light at all, also over a page that stands still', function () {
  let s = 11;
  const rnd = function (): number { s = s * 16807 % 2147483647; return s / 2147483647; };
  for (let run = 0; run < 150; run++) {
    const g = new Guard(SHARE), sent = [{ t: -1e-9, light: new Float32Array(12) }];
    let t = 0, w = new Float32Array(12);
    for (let i = 0; i < 160; i++) {
      t += rnd() < 0.02 ? 0.4 : 0.017 + 0.016 * rnd();
      if (run % 3 === 0) w = w.map(function () { return rnd(); }); else if (run % 3 === 1) w = w.map(function (v) { return Math.min(1, Math.max(0, v + 0.7 * (rnd() - 0.5))); }); else w = rnd() < 0.2 ? w.map(function (_, k) { return k % 3 === i % 3 ? 1 : 0; }) : w.map(function (v) { return 0.9 * v; });
      sent.push({ t, light: g.step(t, w) });
    }
    assert.ok(countSharp(sent, SHARE).most <= MOST, 'run ' + run + ': ' + countSharp(sent, SHARE).most);
  }
});

// ---- What a scene says ----

test('a scene\'s words: a flash is on the lamps it names and strongest where it comes from, a wash takes them over, the dark is dark; and all of it is over with the frame', function () {
  const e = new Engine(defaultRig()), cells = e.plot.cells, base = play(e, { from: 20, to: 24 }).pop()!;
  const say = function (how: (a: Accents) => void): Sent { return play(new Engine(defaultRig()), { from: 20, to: 24, each: function (b, a) { if (b > 21) how(a); } }).pop()!; };
  const most = function (s: Sent, i: number): number { return Math.max(s.light[3 * i], s.light[3 * i + 1], s.light[3 * i + 2]); };
  const flash = say(function (a) { a.flash(1, [0.5, 0.5, 0.5], 'bars', -1); });
  cells.forEach(function (c, i) {
    if (c.kind !== 'bar') assert.ok(Math.abs(most(flash, i) - most(base, i)) < 0.01, 'no bar, and it changed');
    else if (c.u < -0.9) [0, 1, 2].forEach(function (j) { assert.ok(flash.light[3 * i + j] > 0.97, 'the bar it comes from is white'); });
    else if (c.u > 0.9) assert.ok(flash.light[3 * i + 2] < 0.97 && most(flash, i) > 0.3, 'the far one has less');
  });
  const wash = say(function (a) { a.wash(1, new THREE.Color(0.5, 0.25, 0), 'big', 0.5); });
  cells.forEach(function (c, i) { if (c.kind === 'big') assert.ok(Math.abs(wash.light[3 * i] - 0.25) < 0.02 && Math.abs(wash.light[3 * i + 1] - 0.125) < 0.02 && wash.light[3 * i + 2] < 0.01, String(wash.light.slice(3 * i, 3 * i + 3))); });
  assert.equal(given(e, say(function (a) { a.dark(1); }).light), 0);
  assert.ok(given(e, say(function (a) { a.dark(1); a.flash(1, [1, 1, 1]); }).light) > 0.95, 'a flash in the dark is seen');
  const over = play(new Engine(defaultRig()), { from: 20, to: 24, each: function (b, a) { if (b < 21) { a.flash(1, [1, 1, 1]); a.dark(0.5); a.wash(1, [0, 1, 0], 'all'); } } }).pop()!;
  over.light.forEach(function (v, i) { assert.ok(Math.abs(v - base.light[i]) < 0.01, 'something stayed'); });
});
test('a scene\'s dark does not hold back a drop\'s hit, which is there before the scene has heard of the drop', function () {
  const e = new Engine(defaultRig()), sent = play(e, { from: 90, to: 101, each: function (b, a) { a.dark(b < 100.2 ? 1 : 0); } });
  assert.ok(given(e, sent.filter(function (s) { return s.beat >= 100 - 0.13; })[0].light) > 0.95);
  assert.equal(given(e, sent.filter(function (s) { return s.beat > 95; })[0].light), 0);
});
test('a scene sends the heads to a point, and they are there when they can be', function () {
  const e = new Engine(defaultRig()), rig = e.plot.rig, last = play(e, { from: 20, to: 32, each: function (b, a) { if (b > 21) a.look(0, 1, 0); } }).pop()!, v: Values = {};
  last.bytes.forEach(function (b, i) { v[i + 1] = b; });
  e.plot.cells.forEach(function (c) {
    if (c.kind !== 'head') return;
    const f = rig.fixtures[c.fixture], l = lightOf(f, rig.profiles[f.profile], v), a = aim(rig, c, [rig.booth.x, rig.room.height, rig.booth.z], { pan: l.pan!, tilt: l.tilt! });
    assert.ok(Math.abs(a.pan - l.pan!) < 3 && Math.abs(a.tilt - l.tilt!) < 3, f.id);
  });
});
test('two scenes on the screen speak by their share of the picture; one made ready behind it is not heard', function () {
  const a = new Accents();
  a.flash(1, [1, 1, 1]); a.begin();                 // the warm-up's, before the frame
  a.flash(1, [1, 0, 0]); a.take(0.25);
  a.dark(0.8); a.take(0.75);
  a.look(0, 0, 0); a.take(0);
  assert.deepEqual(a.heard.map(function (w) { return [w.what, w.much]; }), [['flash', 0.25], ['dark', 0.8 * 0.75]]);
  a.begin();
  assert.deepEqual(a.heard, []);
});

// ---- The hand at the keys, and rest ----

test('the keys: blackout wins over the flash, the master level turns everything down, a held look stays, a flash is on while its key is down', function () {
  const after = function (keys: Key[], beats = 2): { e: Engine; sent: Sent[] } { const e = new Engine(defaultRig()); let done = false; return { e, sent: play(e, { from: 18, to: 20 + beats, each: function (b) { if (b > 20 && !done) { done = true; keys.forEach(function (k) { e.key(k); }); } } }) }; };
  const end = function (r: { e: Engine; sent: Sent[] }): number { return given(r.e, r.sent[r.sent.length - 1].light); };
  const plain = end(after([]));
  assert.ok(plain > 0.05);
  assert.equal(end(after(['blackout'])), 0);
  assert.equal(end(after(['blackout', 'flash'])), 0);
  assert.ok(Math.abs(end(after(['blackout', 'blackout'])) - plain) < 1e-6);
  assert.ok(end(after(['flash'])) > 0.99);
  assert.ok(Math.abs(end(after(['flash', 'flash-end'])) - plain) < 1e-6);
  const half = end(after(['down', 'down', 'down', 'down', 'down']));
  assert.ok(half > 0.15 * plain && half < 0.4 * plain, 'half the level is a quarter of the light: ' + half + ' of ' + plain);
  const ten = new Engine(defaultRig());
  for (let i = 0; i < 14; i++) ten.key('down');
  assert.equal(ten.master, 0);
  for (let i = 0; i < 14; i++) ten.key('up');
  assert.equal(ten.master, 1);
  const held = after(['hold'], 6).sent.filter(function (s) { return s.beat > 20.1; });
  held.forEach(function (s) { assert.deepEqual(s.bytes, held[0].bytes, 'it moved at ' + s.beat); });
});
test('a flash key hammered, over a drop, is limited like everything', function () {
  const e = new Engine(defaultRig());
  let i = 0;
  const sent = play(e, { from: 96, to: 110, each: function () { e.key(i++ % 4 < 2 ? 'flash' : 'flash-end'); if (i % 7 === 0) e.key('blackout'); } });
  assert.ok(countSharp(sent, e.plot.shares).most <= MOST);
});
test('the rest look: low and warm, lit, the heads as far down as they go; and it is what is sent until the show is on', function () {
  const e = new Engine(defaultRig()), plot = e.plot, rest = e.rest(), light = shows(e, rest);
  plot.cells.forEach(function (c, i) { assert.ok(light[3 * i] > 0.03 && light[3 * i] < 0.2 && light[3 * i + 2] < 0.02, c.kind + ' ' + light.slice(3 * i, 3 * i + 3)); });
  plot.rig.fixtures.forEach(function (f, n) { if (f.kind === 'head') assert.ok(rest[f.address] < 40 || rest[f.address] > 215, 'tilt ' + rest[f.address]); });
  let last = new Uint8Array(512);
  for (let i = 0; i < 160; i++) last = Uint8Array.from(e.step(i / RATE, 1 / RATE, null));
  assert.deepEqual(shows(e, last), light);
  assert.equal(restLook(plot, noLook(plot)).open, 1);
});

// ---- The road to the bridge ----

/** A page of this Mac: its files, its sockets and its timers in a test's hand. */
async function road(rig: () => { status: number; text: string }, run: (h: { lights: Lights; sockets: Any[]; see: (seen: boolean) => void; tick: (ms: number) => Promise<void>; page: (at: number, open?: boolean) => void; lamps: (at: number) => void; frame: (at: number) => void; begins: (socket: number, at: number) => Promise<void>; settle: () => Promise<void> }) => Promise<void>, kept: { [key: string]: string } = {}, bridge = new Bridge()): Promise<void> {
  const g = globalThis as Any, was = { fetch: g.fetch, WebSocket: g.WebSocket, setTimeout: g.setTimeout, setInterval: g.setInterval, sessionStorage: g.sessionStorage }, sockets: Any[] = [], beats: Array<() => void> = [], waits: Array<{ at: number; fn: () => void }> = [];
  let now = 0, clock = 0;
  const settle = async function (): Promise<void> { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  g.fetch = async function (url: string) {
    if (url === '/local/dmx.json') { const o: Values = {}; bridge.now(clock).forEach(function (v, i) { if (v) o[i + 1] = v; }); return { ok: true, status: 200, text: async function () { return JSON.stringify(o); } }; }
    assert.match(url, /^\/local\/(rig|ceiling)\.json$/); const r = url === '/local/rig.json' ? rig() : { status: 204, text: '' }; return { ok: r.status === 200, status: r.status, text: async function () { return r.text; } };
  };
  g.WebSocket = class { readyState = 0; sent: unknown[] = []; constructor(public url: string) { sockets.push(this); } send(m: unknown): void { const x = typeof m === 'string' ? m : Uint8Array.from(m as Uint8Array); this.sent.push(x); bridge.heard(x, clock); } };
  g.setTimeout = function (fn: () => void, ms: number) { waits.push({ at: now + ms, fn }); return 0; };
  g.setInterval = function (fn: () => void, ms: number) { assert.equal(ms, 1000 / RATE); beats.push(fn); return 0; };
  g.sessionStorage = { getItem: function (k: string) { return k in kept ? kept[k] : null; }, setItem: function (k: string, v: string) { kept[k] = v; } };
  try {
    let heard: () => void = function () { /* */ };
    const page: Any = { hidden: false, addEventListener: function (what: string, fn: () => void) { assert.equal(what, 'visibilitychange'); heard = fn; } };
    const lights = openLights({ protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1:17352' }, page as Document, function () { return clock; });
    await settle();
    const h = {
      lights, sockets,
      see: function (seen) { page.hidden = !seen; heard(); },
      tick: async function (ms) { now += ms; for (const w of waits.splice(0)) if (w.at <= now) w.fn(); else waits.push(w); await settle(); },
      lamps: function (t) { clock = t; beats.forEach(function (fn) { fn(); }); },
      page: function (t, open = true) {
        clock = t;
        const slot = { unseen: false, clock: { story: told(TRACK, 20 + t) }, frame: { colors: colours(1) } };
        lights.step({ beatPos: 20 + t, beatInBar: Math.floor(t) % 4, beatPhase: t % 1, bpm: 60, intensity: 1 } as AudioFrame, { open, cur: slot, prev: null });
      },
      /** One of the page's, and one of the lamps' with it. */
      frame: function (t: number): void { h.page(t); h.lamps(t); },
      /** The bridge is there: the page asks it what it sends, and hears. The next frame is the first it sends. */
      begins: async function (i: number, t: number): Promise<void> { sockets[i].readyState = 1; h.frame(t); await settle(); },
      settle,
    } as Parameters<typeof run>[0];
    await run(h);
  } finally { Object.assign(g, was); stageLights.begin(); }
}
const SAVED = function (): { status: number; text: string } { return { status: 200, text: rigText(defaultRig()) }; };

test('with a rig the page sends the rest look once and then forty frames of 512 bytes a second, whether it draws twenty-two frames, sixty or a hundred and forty-four', async function () {
  for (const hz of [22, 60, 144]) await road(SAVED, async function (h) {
    assert.equal(h.sockets[0].url, 'ws://127.0.0.1:17352/lights');
    await h.begins(0, 0);
    for (let i = 0, n = 0; i < 160; i++) { while (n / hz <= i / RATE) h.page(n++ / hz); h.lamps(i / RATE); }
    const rest = JSON.parse(h.sockets[0].sent[0]), frames = h.sockets[0].sent.slice(1);
    assert.equal(rest.t, 'rest');
    assert.deepEqual(Uint8Array.from(atob(rest.dmx), function (c) { return c.charCodeAt(0); }), new Engine(defaultRig()).rest());
    assert.equal(frames.length, 160);
    frames.forEach(function (f: Uint8Array) { assert.ok(f instanceof Uint8Array && f.length === 512); });
    assert.match(h.lights.line(), /^lights 15 \u00b7 (39|40|41) a second \u00b7 master 100%$/);
  });
});
test('between two frames of the page the lamps\' beat goes on; when the page stands still it stops, and soon nothing is sent', async function () {
  await road(SAVED, async function (h) {
    const ws = h.sockets[0], bars = function (): number { return ws.sent[ws.sent.length - 1].slice(0, 70).reduce(function (a: number, v: number) { return a + v; }, 0); };
    await h.begins(0, 3.4);
    for (let t = 3.5; t < 4.85; t += 0.1) h.frame(t);
    h.page(4.88);                                                        // 0.12 of a beat before the beat, at 60 a minute; with the lead of 0.06 the light is still the last beat's
    h.lamps(4.88);
    const before = bars();
    h.lamps(4.905); h.lamps(4.93); h.lamps(4.955);
    assert.ok(bars() > before + 60, 'the next beat is lit without another frame of the page: ' + before + ', ' + bars());
    h.lamps(5.37);
    const n = ws.sent.length;
    for (let t = 5.4; t < 9; t += 0.025) h.lamps(t);
    assert.equal(ws.sent.length, n, 'half a second after its last frame the page is silent');
  });
});
test('without a rig nothing is worked out, asked for or sent; and when one is saved later the lights begin', async function () {
  let saved = false;
  await road(function () { return saved ? SAVED() : { status: 204, text: '' }; }, async function (h) {
    h.frame(1);
    h.lights.key('blackout');
    assert.deepEqual([h.sockets.length, h.lights.line(), h.lights.trouble()], [0, '', '']);
    saved = true;
    await h.tick(5000);
    assert.equal(h.sockets.length, 1);
  });
});
test('a page without a bridge, or in a browser that lets it reach none, has no lights: it does not even ask', function () {
  const g = globalThis as Any, was = g.fetch;
  let asked = 0;
  g.fetch = function () { asked++; return Promise.reject(new Error('no')); };
  try { for (const at of [{ protocol: 'https:', hostname: 'aphex.cx', host: 'aphex.cx' }, { protocol: 'http:', hostname: '192.168.1.5', host: '192.168.1.5:80' }]) { const l = openLights(at, { hidden: false, addEventListener: function () { asked++; } } as unknown as Document); l.step({} as AudioFrame, {} as never); assert.equal(l.line(), ''); } } finally { g.fetch = was; }
  assert.equal(asked, 0);
});
test('the bridge goes and comes: the page connects again, and says the rest look again', async function () {
  await road(SAVED, async function (h) {
    await h.begins(0, 0.4);
    h.frame(0.5);
    assert.equal(h.sockets[0].sent.length, 2);
    h.sockets[0].readyState = 3; h.sockets[0].onclose();
    h.frame(1); // (nobody is there: nothing breaks)
    assert.match(h.lights.line(), /NOT SENT/);
    await h.tick(1000);
    await h.begins(1, 1.9);
    h.frame(2);
    assert.deepEqual([JSON.parse(h.sockets[1].sent[0]).t, h.sockets[1].sent.length], ['rest', 2]);
  });
});
test('he moves a light while the page is open: the new rig is used and its rest look said, with the master level as it stood; a file that cannot be read changes nothing', async function () {
  let text = rigText(defaultRig());
  await road(function () { return { status: 200, text }; }, async function (h) {
    const ws = h.sockets[0], rests = function (): number { return ws.sent.filter(function (m: unknown) { return typeof m === 'string'; }).length; };
    await h.begins(0, 0);
    let t = 0;
    const later = async function (): Promise<number> { await h.tick(5000); h.frame(t += 0.1); h.frame(t += 0.1); return rests(); };
    h.lights.key('down');
    assert.equal(await later(), 1);
    assert.equal(await later(), 1, 'the same file: nothing to say');
    const r = defaultRig(); r.fixtures.pop(); text = rigText(r);
    assert.equal(await later(), 2);
    text = '{"v": 1';
    assert.equal(await later(), 2);
    assert.match(h.lights.trouble(), /rig\.json cannot be used, the lights stay as they were: .*not JSON/);
    h.frame(1.7);
    assert.match(h.lights.line(), /^lights 14 .* master 90%/);
  });
});
test('a page that nobody sees says nothing to the lamps, no frame and no rest look; seen again it begins with its rest look', async function () {
  await road(SAVED, async function (h) {
    const ws = h.sockets[0], said = function (): string[] { return ws.sent.splice(0).map(function (m: unknown) { return typeof m === 'string' ? 'rest' : 'frame'; }); };
    h.see(false);
    ws.readyState = 1;
    h.frame(0.1); h.frame(0.2);
    assert.deepEqual(said(), [], 'opened behind another page');
    h.see(true);
    await h.begins(0, 0.25);
    h.frame(0.3); h.frame(0.4);
    assert.deepEqual(said(), ['rest', 'frame', 'frame']);
    h.see(false);
    for (let t = 0.5; t < 3; t += 0.1) h.frame(t);
    assert.deepEqual(said(), []);
    h.see(true);
    await h.begins(0, 3);
    h.frame(3.1);
    assert.deepEqual(said(), ['rest', 'frame']);
  });
});
test('he saves the rig while the show runs: the room does not see it, the heads stand where they stood, and the flash limit goes on counting', async function () {
  const was = new Engine(defaultRig()), sent = play(was, { from: 104, to: 118 }), last = sent[sent.length - 1], t = last.t + 1 / RATE, moved = defaultRig();
  moved.fixtures[0].x += 0.3;
  moved.fixtures.splice(3, 1);
  was.key('hold'); was.key('hold');
  const now = new Engine(moved);
  now.follow(was);
  const bytes = now.step(t, 1 / RATE, moment(told(TRACK, 118), 118, 140, 1, TRACK));
  moved.fixtures.forEach(function (f) { if (f.kind === 'head') [0, 1].forEach(function (k) { assert.ok(Math.abs(bytes[f.address - 1 + k] - last.bytes[f.address - 1 + k]) <= 3, f.id + ' jumped'); }); });
  assert.ok(given(now, shows(now, bytes)) > 0.7 * given(was, last.light), 'the room went dark');
  assert.deepEqual(now.guard.sharp.slice(0, was.guard.sharp.length), was.guard.sharp);
});
test('a reload finds the blackout and the master level again; in a blackout the bridge is told to rest dark', async function () {
  const kept: { [key: string]: string } = {}, rest = function (ws: Any): number[] { const r = ws.sent.filter(function (m: unknown) { return typeof m === 'string'; }).pop(); return Array.from(atob(JSON.parse(r).dmx), function (c) { return c.charCodeAt(0); }); };
  await road(SAVED, async function (h) {
    await h.begins(0, 0.9);
    h.frame(1);
    assert.ok(Math.max(...rest(h.sockets[0])) > 0);
    h.lights.key('down'); h.lights.key('down'); h.lights.key('blackout');
    h.frame(1.1);
    assert.equal(Math.max(...rest(h.sockets[0])), 0);
  }, kept);
  await road(SAVED, async function (h) { assert.match(h.lights.line(), /master 80% \u00b7 BLACKOUT/); }, kept);
});

// ---- What comes on the beat comes on the music's beat ----

/** The groove, the drop and so on by ear, begun `late` of a beat after the music's own bar line at beat 100, without any lead: the light at every frame. */
function heard(chapter: Chapter, late: number, beats: number, bpm = 140): Array<{ beat: number; light: number; all: Float32Array }> {
  const e = new Engine(Object.assign(defaultRig(), { latencyMs: 0 }) as Rig), out: Array<{ beat: number; light: number; all: Float32Array }> = [];
  for (let i = 0; ; i++) {
    const beat = 100 + late + i / RATE * bpm / 60;
    if (beat > 100 + beats) return out;
    const s = Object.assign({}, STORY_AT_REST, { chapter, beatsIn: beat - 100 - late, p: (beat - 100) / 80, drops: 2, source: 'microphone' }) as Story, m = moment(s, beat, bpm), all = shows(e, e.step(i / RATE, 1 / RATE, m));
    out.push({ beat, light: given(e, all), all });
  }
}
const FRAME = 140 / 60 / RATE; // beats
/** The same out of the chapter before it, sixteen beats of that first: `off` beats from the bar line at beat 100 the chapter begins. How much light the room has at every frame of its first three bars, the ceiling's apart. */
function entered(chapter: Chapter, off: number, bpm: number): Array<{ into: number; stage: number; ceiling: number }> {
  const zones = Array.from({ length: 25 }, function (_, i) { return { id: 'c' + i, address: 317 + 3 * i, x: 2 * (i % 5) - 4, y: 4, z: 2 * Math.floor(i / 5) - 4 }; });
  const e = new Engine(Object.assign(defaultRig(), { latencyMs: 0 }) as Rig, zones), before = ({ groove: 'intro', drop: 'build', peak: 'drop' } as { [c: string]: Chapter })[chapter], out: Array<{ into: number; stage: number; ceiling: number }> = [];
  for (let i = 0; ; i++) {
    const beat = 100 + off - 16 + i / RATE * bpm / 60, into = beat - 100 - off, on = into >= 0;
    if (into > 12) return out;
    const s = Object.assign({}, STORY_AT_REST, { chapter: on ? chapter : before, beatsIn: on ? into : into + 16, p: on ? into / 80 : 0.5, drops: 1, source: 'microphone' }) as Story, all = shows(e, e.step(i / RATE, 1 / RATE, moment(s, beat, bpm)));
    if (into > -0.1) out.push({ into, stage: given(e, all), ceiling: given(e, all, true) }); // (the last ones before it too: it can begin with a hit)
  }
}
// (The heads turn to a groove's first look as it begins, dimmed on their way: that is what the 0.6 is for. A count of beats from the bar line NEAREST to a chapter's beginning is below 0 for up to two beats: that is no end of the phrase before. The read of #245 found the peak right after the drop dark for 600 ms, at 100 beats a minute.)
for (const bpm of [100, 140]) for (const chapter of ['groove', 'drop', 'peak'] as Chapter[]) for (const off of [-3, -2, -1.4, -1, -0.5, 1, 2, 3]) test('by ear, ' + bpm + ' beats a minute, a ' + chapter + ' that begins ' + Math.abs(off) + (off < 0 ? ' before' : ' after') + ' a bar line: no dark beat and no hit that one begun on the line does not have', function () {
  const line = entered(chapter, 0, bpm), it = entered(chapter, off, bpm);
  for (const of of ['stage', 'ceiling'] as const) {
    const low = function (f: typeof it): number { return Math.min(...f.filter(function (x) { return x.into > 0.2; }).map(function (x) { return x[of]; })); };
    const hits = function (f: typeof it): number { return f.filter(function (x, i) { return i > 0 && x[of] - f[i - 1][of] > 0.2; }).length; };
    assert.ok(low(it) > 0.6 * low(line), 'the ' + of + ' goes down to ' + low(it).toFixed(3) + ', on the line to ' + low(line).toFixed(3));
    assert.ok(hits(it) <= hits(line), 'the ' + of + ' has ' + hits(it) + ' hits, on the line ' + hits(line));
  }
});
for (const late of [0, 0.25, 0.42, 0.75]) for (const [chapter, beats, least, times] of [['groove', 68, 0.12, 20], ['drop', 16, 0.15, 10], ['peak', 70, 0.12, 20], ['outro', 24, 0.1, 3]] as Array<[Chapter, number, number, number]>) test('by ear a ' + chapter + ' begins ' + late + ' of a beat late: every hit after that is within one frame of a kick', function () {
  const f = heard(chapter, late, beats);
  let hits = 0;
  f.forEach(function (x, i) {
    if (i < 8 || x.light - f[i - 1].light < least) return;
    hits++;
    assert.ok(x.beat % 1 < FRAME + 1e-6, 'a hit ' + (x.beat % 1).toFixed(2) + ' after the kick, at beat ' + (x.beat - 100).toFixed(2));
  });
  assert.ok(hits >= times, hits + ' hits');
});
for (const late of [0.25, 0.42, 0.75]) for (const [chapter, beats, from] of [['groove', 68, 1], ['build', 60, 6], ['drop', 16, 5], ['peak', 70, 1]] as Array<[Chapter, number, number]>) test('a ' + chapter + ' that begins ' + late + ' of a beat late does what one does that began in time: its figures, its steps and its chase are on the same beats', function () {
  const now = heard(chapter, 0, beats), then = heard(chapter, late, beats), at = function (f: typeof now, beat: number): Float32Array { return f.filter(function (x) { return Math.abs(x.beat - beat) <= FRAME / 2 + 1e-9; })[0].all; };
  let worst = 0, where = 0, n = 0;
  for (let k = 100 + from; k < 100 + beats - 1; k++) for (const x of [0.42, 0.65, 0.9]) { // (no step of a figure falls on these: there two frames of one moment are alike)
    const b = k + x, share = shareOf(new Engine(defaultRig())), d = changed(at(now, b), at(then, b), share);
    n++;
    if (d > worst) { worst = d; where = b - 100; }
  }
  assert.ok(n > 15 && worst < 0.08, 'at beat ' + where + ' they are ' + worst.toFixed(2) + ' apart');
});

// ---- Every beginning of the sending begins from what the bridge sends ----

interface Told { t: number; bytes: Uint8Array; page: boolean }
/** Runs the page from `from` to `to` (seconds), and keeps what the bridge sends the lamps at every frame; `page`: the page sent it. */
function drive(h: { page: (t: number) => void; lamps: (t: number) => void }, b: Bridge, from: number, to: number, log: Told[], each: (t: number) => void = function () { /* */ }): void {
  for (let i = 0; from + i / RATE < to - 1e-9; i++) { const t = from + i / RATE; each(t); h.page(t); h.lamps(t); log.push({ t: b.base + t, bytes: b.now(t), page: b.at === b.base + t }); }
}
/** The largest step of any head between two frames, the later of which the page sent (degrees in pan and in tilt). */
function steps(log: Told[]): number {
  const rig = defaultRig();
  let most = 0;
  log.forEach(function (x, i) { if (i && x.page) rig.fixtures.forEach(function (f) { if (f.kind === 'head') [[0, 540], [1, 180]].forEach(function (c) { most = Math.max(most, Math.max(0, Math.abs(x.bytes[f.address - 1 + c[0]] - log[i - 1].bytes[f.address - 1 + c[0]]) - 1) * c[1] / 255); }); }); });
  return most;
}
function sharp(log: Told[]): { all: number; most: number } { const e = new Engine(defaultRig()); return countSharp(log.map(function (x) { return { t: x.t, light: shows(e, x.bytes) }; }), shareOf(e)); }
/** From frame `at` of the log on: it goes on from the frame before it, no head too fast, and nothing sharp for a second. */
function begun(log: Told[], at: number): void {
  assert.ok(log[at].page, 'the page has not begun');
  const e = new Engine(defaultRig()), was = shows(e, log[at - 1].bytes), is = shows(e, log[at].bytes); // (the light, not the bytes: white can come from the white LEDs or from the others)
  is.forEach(function (v, i) { assert.ok(Math.abs(v - was[i]) < 0.03, 'a lamp begins with ' + v.toFixed(2) + ' after ' + was[i].toFixed(2)); });
  e.plot.rig.fixtures.forEach(function (f) { if (f.kind === 'head') [0, 1].forEach(function (k) { assert.ok(Math.abs(log[at].bytes[f.address - 1 + k] - log[at - 1].bytes[f.address - 1 + k]) <= 2, f.id + ' begins somewhere else'); }); });
  assert.ok(steps(log.slice(at - 1)) <= PACE / RATE + 1e-6, 'a head steps by ' + steps(log.slice(at - 1)) + ' degrees in a frame');
  assert.equal(sharp(log.slice(at - 1, at + RATE)).all, 0, 'a sharp change in the first second');
}
const tap = function (h: { lights: Lights }, at: number[]): (t: number) => void { return function (t) { at.forEach(function (x) { if (Math.abs(t - x) < 1e-6) h.lights.key('flash'); if (Math.abs(t - x - 0.1) < 1e-6) h.lights.key('flash-end'); }); }; };
/** Something the bridge may be sending: another page's frame, the heads far from the middle, every lamp on. */
function strange(b: Bridge): void { const e = new Engine(defaultRig()); e.plot.rig.fixtures.forEach(function (f) { e.plot.rig.profiles[f.profile].channels.forEach(function (c, k) { b.frame[f.address - 1 + k] = c === 'pan' ? 30 : c === 'tilt' ? 215 : /red|dimmer/.test(c) ? 255 : 0; }); }); b.at = 0; }

const BEGINNINGS: Array<[string, (log: Told[]) => Promise<number | [number, number]>]> = [ // where the page begins (and from where on it answers for the sharp changes: not for another page's)
  ['the page is opened while the bridge sends something else', async function (log) {
    const b = new Bridge(); let at = 0; strange(b);
    await road(SAVED, async function (h) { log.push({ t: 0, bytes: b.now(0), page: false }); await h.begins(0, 0.05); at = log.length; drive(h, b, 0.1, 4, log); }, {}, b);
    return at;
  }],
  ['the first page ever: the bridge has sent nothing yet', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { log.push({ t: 0, bytes: b.now(0), page: false }); await h.begins(0, 0.05); at = log.length; drive(h, b, 0.1, 6, log); }, {}, b);
    return at;
  }],
  ['two taps of the flash key, a reload 0.3 seconds later, and two more', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { await h.begins(0, 0); drive(h, b, 0.025, 3.7, log, tap(h, [3.025, 3.275])); }, {}, b);
    b.base = 4;
    await road(SAVED, async function (h) { await h.begins(0, 0); at = log.length; drive(h, b, 0.025, 4, log, tap(h, [0.125, 0.375])); }, {}, b);
    return at;
  }],
  ['five seconds hidden, by then the bridge is at rest', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { await h.begins(0, 0); drive(h, b, 0.025, 3, log); h.see(false); drive(h, b, 3, 8, log); assert.ok(!log[log.length - 1].page); h.see(true); await h.begins(0, 8); at = log.length; drive(h, b, 8.025, 12, log); }, {}, b);
    return at;
  }],
  ['hidden for a moment, while the bridge is on its way to rest', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { await h.begins(0, 0); drive(h, b, 0.025, 3, log); h.see(false); drive(h, b, 3, 6, log); log.push({ t: 6, bytes: b.now(6), page: false }); h.see(true); await h.begins(0, 6); at = log.length; drive(h, b, 6.025, 9, log); }, {}, b);
    return at;
  }],
  ['hidden for one second, in which another page has had the lamps', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { await h.begins(0, 0); drive(h, b, 0.025, 3, log); h.see(false); strange(b); b.at = 3.9; log.push({ t: 4, bytes: b.now(4), page: false }); h.see(true); await h.begins(0, 4); at = log.length; drive(h, b, 4.025, 8, log); }, {}, b);
    return [at, at - 1];
  }],
  ['the socket is dropped, and there again after three seconds', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { await h.begins(0, 0); drive(h, b, 0.025, 3, log); h.sockets[0].readyState = 3; h.sockets[0].onclose(); drive(h, b, 3, 6, log); log.push({ t: 6, bytes: b.now(6), page: false }); await h.tick(1000); await h.begins(1, 6); at = log.length; drive(h, b, 6.025, 9, log); }, {}, b);
    return at;
  }],
  ['the page stood still for three seconds', async function (log) {
    const b = new Bridge(); let at = 0;
    await road(SAVED, async function (h) { await h.begins(0, 0); drive(h, b, 0.025, 3, log); for (let t = 3; t < 6; t += 0.025) log.push({ t, bytes: b.now(t), page: false }); await h.begins(0, 6); at = log.length; drive(h, b, 6.025, 9, log); }, {}, b);
    return at;
  }],
];
for (const [what, run] of BEGINNINGS) test('the sending begins from what the bridge sends: ' + what, async function () {
  const log: Told[] = [], r = await run(log), [at, from] = typeof r === 'number' ? [r, 0] : r, n = sharp(log.slice(from)).most;
  begun(log, at);
  assert.ok(n <= MOST, n + ' sharp changes in a second over all of it');
});
test('an answer of the bridge that is late or fails: nothing is sent before one is there, and it is asked again', async function () {
  const g = globalThis as Any;
  await road(SAVED, async function (h) {
    const real = g.fetch; let asked = 0;
    g.fetch = async function (url: string) { if (url === '/local/dmx.json') { asked++; if (asked < 3) throw new Error('away'); } return real(url); };
    await h.begins(0, 0);
    h.frame(0.1); h.frame(0.2);
    assert.deepEqual([asked, h.sockets[0].sent.length], [1, 0]);
    await h.tick(1000); h.frame(0.3); await h.settle();
    await h.tick(1000); h.frame(0.4); await h.settle(); h.frame(0.5);
    assert.deepEqual([asked, h.sockets[0].sent.length], [3, 2]);
  });
});

// ---- A protected channel is 0 whatever the rig says ----

const OVER: Array<[string, (r: Rig) => void, number[], RegExp]> = [
  ['a bar at 311 beside the big bar at 301: its strobe, its programme and that one\'s speed', function (r) { r.fixtures[6].address = 311; }, [313, 314, 315], /bar7 and bigbar1 \(channels 311 to 314\)/],
  ['a bar over the two last channels of a head', function (r) { r.fixtures[0].address = 108; }, [108, 109], /bar1 and head1 \(channels 108 to 109\)/],
  ['a head over a head, one channel on', function (r) { r.fixtures[8].address = 102; }, [108, 109, 110], /head1 and head2 \(channels 102 to 109\)/],
  ['two lights on one address, both known', function (r) { r.fixtures[1].address = 1; }, [], /bar1 and bar2 \(channels 1 to 4\)/],
];
for (const [what, how, zero, says] of OVER) test('a strobe and an unknown channel stay 0 also under another light: ' + what, async function () {
  const rig = defaultRig(); how(rig);
  const e = new Engine(rig), sent: Uint8Array[] = [e.rest()];
  e.key('flash');
  for (let i = 0; i < 120; i++) sent.push(Uint8Array.from(e.step(i / RATE, 1 / RATE, moment(told(TRACK, 98 + i / 20), 98 + i / 20, 120, 2, TRACK))));
  assert.ok(sent[sent.length - 1].filter(function (v) { return v === 255; }).length > 30, 'everything is on');
  sent.forEach(function (f) { zero.forEach(function (c) { assert.equal(f[c - 1], 0, 'channel ' + c); }); });
  const was = console.warn, lines: string[] = [];
  console.warn = function (x: string) { lines.push(x); };
  try { await road(function () { return { status: 200, text: rigText(rig) }; }, async function (h) { await h.tick(5000); await h.tick(5000); }); } finally { console.warn = was; }
  assert.equal(lines.length, 1);
  assert.match(lines[0], says);
});

// ---- Dark stays dark ----

const DARKS: Array<[string, Key[], number]> = [ // the rest look's light beside that of the full master level
  ['nothing pressed', [], 1], ['the master level at 0', new Array(10).fill('down'), 0], ['at a half', new Array(5).fill('down'), 0.25], ['blackout', ['blackout'], 0],
  ['down to 0 and all the way up again', new Array(10).fill('down').concat(new Array(10).fill('up')), 1], ['blackout and out of it', ['blackout', 'blackout'], 1], ['blackout at half the level, and out of it', new Array(5).fill('down').concat('blackout', 'blackout') as Key[], 0.25],
];
for (const [what, keys, share] of DARKS) test('the page is hidden: the bridge rests as dark as the room was, ' + what, async function () {
  const b = new Bridge(), e = new Engine(defaultRig()), full = given(e, shows(e, e.rest()));
  await road(SAVED, async function (h) {
    await h.begins(0, 0);
    drive(h, b, 0.025, 2, []);
    keys.forEach(function (k) { h.lights.key(k); });
    drive(h, b, 2, 2.1, []);
    h.see(false);
    const is = given(e, shows(e, b.now(10)));
    assert.ok(Math.abs(is - share * full) < 0.012, is + ' of ' + full);
    if (keys.length === 1) assert.ok(b.now(10).every(function (v) { return v === 0; }), 'in a blackout every channel is 0');
  }, {}, b);
});

test('a server without a rig file for good (404: a bridge without lights) is asked once; one that has none yet (204) again and again', async function () {
  for (const [status, times] of [[404, 1], [204, 4]]) {
    let asked = 0;
    await road(function () { asked++; return { status, text: '' }; }, async function (h) { for (let i = 0; i < 3; i++) await h.tick(5000); });
    assert.equal(asked, times, String(status));
  }
});
