// The room's ear (src/visualizer/room.ts): what tells a room from a dry signal, and what counts as the kick in one. Whole
// signals in a room through the whole engine are rows of the detector's table (test/harness/rows.ts, roomRows).

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { AudioEngine, KB_ROOM } from '../src/visualizer/audio';
import { RoomPulse } from '../src/visualizer/room';
import { convolve, inRoom, ROOMS } from './harness/room';
import { rng } from './harness/synth';

const HOP = 512 / 48000, LOUD = -20;
function e(dB: number): number { return Math.pow(10, dB / 10); }

/**
 * Highs that are hit twice a second and fall so many dB in the tenth of a second after; a bass at a level (1: loud) that
 * swells so many dB (its amplitude) with a beat.
 */
interface Sound { secs: number; fall: number; swell: number; bpm?: number; level?: number }
function hear(ear: RoomPulse, sounds: Sound[]): RoomPulse {
  let t = 0;
  for (const s of sounds) for (const end = t + s.secs; t < end; t += HOP) {
    const level = s.level === undefined ? 1 : s.level;
    ear.hop(HOP, level * e(LOUD + s.swell * Math.cos(2 * Math.PI * (s.bpm || 128) / 60 * t)), e(LOUD - s.fall * Math.min(1, (t % 0.5) / 0.1)), level);
  }
  return ear;
}
const ROOM: Sound = { secs: 80, fall: 3, swell: 3 }, DRY: Sound = { secs: 80, fall: 15, swell: 3 };
const PADS: Sound = { secs: 240, fall: 0, swell: 0, level: 0.1 };

interface Case { name: string; sounds: Sound[]; room: boolean; kick: boolean }
const CASES: Case[] = [
  { name: 'a groove in a room', sounds: [ROOM], room: true, kick: true },
  { name: 'the same dry', sounds: [DRY], room: false, kick: false },
  { name: 'falls of 5 dB are still a room\'s', sounds: [{ secs: 80, fall: 5, swell: 3 }], room: true, kick: true },
  { name: 'falls of 8 dB are not', sounds: [{ secs: 80, fall: 8, swell: 3 }], room: false, kick: false },
  { name: 'half a minute of groove in a room: nothing is said yet', sounds: [{ secs: 40, fall: 3, swell: 3 }], room: false, kick: false },
  // What tells nothing of the place is not counted, neither for a room nor against one
  { name: 'four minutes of pads, or of a quiet room before the show', sounds: [PADS], room: false, kick: false },
  { name: 'four minutes of a dry pad at its full bass that trembles by 0.7 dB', sounds: [{ secs: 240, fall: 0, swell: 0.7 }], room: false, kick: false },
  { name: 'a room, then a kick in it that swells by only 0.7 dB', sounds: [ROOM, { secs: 40, fall: 3, swell: 0.7 }], room: true, kick: true },
  { name: 'a dry set, then four minutes of pads', sounds: [DRY, PADS], room: false, kick: false },
  { name: 'half an hour of talk beside the laptop (falls, no beat), then a groove in a room', sounds: [{ secs: 1800, fall: 20, swell: 0 }, ROOM], room: true, kick: true },
  // The last three minutes of groove count: a new place is known after them
  { name: 'ten minutes dry, then two in a room', sounds: [{ secs: 600, fall: 15, swell: 3 }, { secs: 120, fall: 3, swell: 3 }], room: false, kick: false },
  { name: 'ten minutes dry, then three and a half in a room', sounds: [{ secs: 600, fall: 15, swell: 3 }, { secs: 210, fall: 3, swell: 3 }], room: true, kick: true },
  { name: 'ten minutes in a room, then forty seconds dry', sounds: [{ secs: 600, fall: 3, swell: 3 }, { secs: 40, fall: 15, swell: 3 }], room: false, kick: false },
  // What is no kick in a room
  { name: 'a held bass in a room', sounds: [ROOM, { secs: 30, fall: 3, swell: 0 }], room: true, kick: false },
  { name: 'a breakdown\'s low bass that swells with the beat, in a room', sounds: [ROOM, { secs: 30, fall: 3, swell: 3, level: 0.5 }], room: true, kick: false },
  { name: 'a slow swell of the bass (once a bar), in a room', sounds: [ROOM, { secs: 30, fall: 3, swell: 3, bpm: 32 }], room: true, kick: false },
  { name: 'a groove at 90 BPM in a room', sounds: [{ secs: 80, fall: 3, swell: 3, bpm: 90 }], room: true, kick: true },
  { name: 'a groove at 150 BPM in a room', sounds: [{ secs: 80, fall: 3, swell: 3, bpm: 150 }], room: true, kick: true },
  { name: 'a groove at 174 BPM in a room, over the tempos it listens for', sounds: [{ secs: 80, fall: 3, swell: 3, bpm: 174 }], room: true, kick: true },
];
for (const c of CASES) test('room: ' + c.name, function () {
  const ear = hear(new RoomPulse(), c.sounds);
  assert.equal(ear.reverberant, c.room);
  assert.equal(ear.kick, c.kick);
});

test('room: a bass that comes in at once, however loud, passes for a beat for less than three beats in a row (KB_ROOM), up to the beat clock\'s 170 BPM', function () {
  for (const rise of [6, 10, 20, 40]) {
    const ear = hear(new RoomPulse(), [ROOM, { secs: 14, fall: 3, swell: 0, level: e(-rise) }]);
    let on = 0, longest = 0;
    for (let i = 0; i < 2000; i++) { ear.hop(HOP, e(LOUD), e(LOUD), 1); on = ear.kick ? on + HOP : 0; longest = Math.max(longest, on); }
    assert.ok(longest < (KB_ROOM - 1) * 60 / 170, rise + ' dB: for ' + longest.toFixed(2) + ' s');
  }
});

test('room: after the sound broke off the room is known, the swell is read anew', function () {
  const ear = hear(new RoomPulse(), [ROOM]);
  ear.broke();
  assert.ok(ear.reverberant && !ear.kick);
  ear.hop(HOP, e(LOUD - 30), e(LOUD), 1);
  for (let i = 0; i < 400; i++) { ear.hop(HOP, e(LOUD - 30), e(LOUD), 1); assert.ok(!ear.kick, 'a level bass after it, ' + (i * HOP).toFixed(1) + ' s'); }
  assert.ok(hear(ear, [{ secs: 8, fall: 3, swell: 3 }]).kick);
});

// How far under its full level (dB) the bass of the first hops is when a microphone's stream begins; measured in Chrome but for the last
const STARTS: { name: string; under: number[] }[] = [
  { name: 'a silent hop, then one 16 dB short', under: [Infinity, 16] },
  { name: 'a hop 38 dB short', under: [38] },
  { name: 'half a second of silence', under: new Array(47).fill(Infinity) },
];
for (const s of STARTS) test('room: the sound comes back with ' + s.name + ': the kick is held within 2 s of it, and stays; a held bass is none', function () {
  const back = function (): RoomPulse {
    const ear = hear(new RoomPulse(), [ROOM]);
    ear.broke();
    for (const under of s.under) ear.hop(HOP, e(LOUD - under), e(LOUD - under), 1);
    return ear;
  };
  const held = back();
  for (let i = 0; i < 1000; i++) { held.hop(HOP, e(LOUD), e(LOUD), 1); assert.ok(!held.kick, 'a held bass, ' + (i * HOP).toFixed(1) + ' s after it'); }
  const ear = back();
  hear(ear, [{ secs: 2, fall: 3, swell: 3 }]);
  for (let at = 2; at < 15; at += 0.5) { assert.ok(ear.kick, at + ' s after it'); hear(ear, [{ secs: 0.5, fall: 3, swell: 3 }]); }
});

test('room: when the engine\'s sound breaks off, the pulse is read anew and the room stays known', function () {
  const engine = new AudioEngine() as unknown as { pulse: RoomPulse; soundBroke(): void };
  hear(engine.pulse, [ROOM]);
  assert.ok(engine.pulse.kick);
  engine.soundBroke();
  assert.ok(engine.pulse.reverberant && !engine.pulse.swells);
});

test('the harness\'s room: the fast convolution is the sum itself', function () {
  const r = rng(4), noise = function (n: number): Float32Array { return new Float32Array(n).map(function () { return r() - 0.5; }); };
  const x = noise(9000), h = noise(700), y = convolve(x, h);
  for (let i = 0; i < x.length; i += 41) {
    let s = 0;
    for (let k = 0; k <= Math.min(i, h.length - 1); k++) s += x[i - k] * h[k];
    assert.ok(Math.abs(s - y[i]) < 1e-5, 'at ' + i);
  }
});

test('the harness\'s rooms: a click dies away slower the bigger the room, and none is as loud as another', function () {
  const click = { length: 48000 * 3, render: function (out: Float32Array, at: number): void { out.fill(0); if (at === 0) out[0] = 1; } };
  const late = ['booth', 'floor', 'far', 'boomy'].map(function (name) {
    assert.ok(ROOMS[name]);
    const y = new Float32Array(click.length);
    inRoom(click, 48000, name).render(y, 0);
    let all = 0, tail = 0;
    for (let i = 0; i < y.length; i++) { all += y[i] * y[i]; if (i > 4800) tail += y[i] * y[i]; }
    assert.ok(Math.abs(all - 1) < 0.01, name + ' is as loud as the click was');
    return tail / all;
  });
  for (let i = 1; i < late.length; i++) assert.ok(late[i] > late[i - 1], late.map(function (x) { return x.toFixed(3); }).join(' '));
});
