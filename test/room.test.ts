// The room's ear (src/visualizer/room.ts): what tells a room from a dry signal, and what counts as the kick in one. Whole
// signals in a room through the whole engine are rows of the detector's table (test/harness/rows.ts, roomRows).

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { RoomPulse } from '../src/visualizer/room';
import { convolve, inRoom, ROOMS } from './harness/room';
import { rng } from './harness/synth';

const HOP = 512 / 48000, LOUD = -20;
function e(dB: number): number { return Math.pow(10, dB / 10); }

/** Highs that are hit twice a second and fall `fall` dB in the tenth of a second after; a bass that swells `swell` dB (amplitude) with a beat. */
interface Sound { secs: number; fall: number; swell: number; bpm?: number; high?: number }
function hear(ear: RoomPulse, sounds: Sound[]): RoomPulse {
  let t = 0;
  for (const s of sounds) for (const end = t + s.secs; t < end; t += HOP) {
    const since = t % 0.5;
    ear.hop(HOP, e(LOUD + s.swell * Math.cos(2 * Math.PI * (s.bpm || 128) / 60 * t)), e((s.high === undefined ? LOUD : s.high) - s.fall * Math.min(1, since / 0.1)), e(LOUD));
  }
  return ear;
}
const ROOM: Sound = { secs: 120, fall: 3, swell: 3 }, DRY: Sound = { secs: 120, fall: 15, swell: 3 };

interface Case { name: string; sounds: Sound[]; level?: number; room: boolean; kick: boolean }
const CASES: Case[] = [
  { name: 'a groove in a room', sounds: [ROOM], room: true, kick: true },
  { name: 'the same dry', sounds: [DRY], room: false, kick: false },
  { name: 'a room heard for a minute only: nothing is said yet', sounds: [{ secs: 60, fall: 3, swell: 3 }], room: false, kick: false },
  { name: 'a dry set, then four minutes without a hat', sounds: [{ secs: 300, fall: 15, swell: 3 }, { secs: 240, fall: 0, swell: 0 }], room: false, kick: false },
  { name: 'a held bass in a room', sounds: [ROOM, { secs: 30, fall: 3, swell: 0 }], room: true, kick: false },
  { name: 'a breakdown\'s low bass that swells with the beat, in a room', sounds: [ROOM], level: 0.4, room: true, kick: false },
  { name: 'a slow swell of the bass (once a bar), in a room', sounds: [ROOM, { secs: 30, fall: 3, swell: 3, bpm: 32 }], room: true, kick: false },
  { name: 'a groove at 90 BPM in a room', sounds: [{ secs: 120, fall: 3, swell: 3, bpm: 90 }], room: true, kick: true },
  { name: 'a groove at 150 BPM in a room', sounds: [{ secs: 120, fall: 3, swell: 3, bpm: 150 }], room: true, kick: true },
  { name: 'a room, then ten minutes of near silence', sounds: [DRY, { secs: 600, fall: 0, swell: 0, high: LOUD - 30 }], room: false, kick: false },
];
for (const c of CASES) test('room: ' + c.name, function () {
  const ear = hear(new RoomPulse(), c.sounds);
  assert.equal(ear.reverberant, c.room);
  assert.equal(ear.kick(c.level === undefined ? 1 : c.level), c.kick);
});

test('room: after the sound broke off the room is known, the swell is read anew', function () {
  const ear = hear(new RoomPulse(), [ROOM]);
  ear.broke();
  assert.ok(ear.reverberant && !ear.kick(1));
  hear(ear, [{ secs: 8, fall: 3, swell: 3 }]);
  assert.ok(ear.kick(1));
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
