// The build ear alone (src/visualizer/build-ear.ts): what is a climb and what is a step, and what one build does from
// its start to its end, on made-up band energies. Whole signals through the whole engine are the detector's table
// (test/harness/rows.ts, buildRows); every row there is also held to "no build in the drums".

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { BuildEar, climbs } from '../src/visualizer/build-ear';

/** `n` floors (dB) from a rule. */
function floors(n: number, f: (i: number) => number): number[] { return Array.from({ length: n }, function (_, i) { return -40 + f(i); }); }

interface Climb { name: string; y: number[]; n: number; rise: number; is: boolean }
const CLIMBS: Climb[] = [
  { name: 'a steady climb', y: floors(16, function (i) { return i * 0.4; }), n: 16, rise: 3.5, is: true },
  { name: 'a steady climb after something else', y: floors(40, function (i) { return i < 24 ? 5 * Math.sin(i) : (i - 24) * 0.4; }), n: 16, rise: 3.5, is: true },
  { name: 'a climb with a bar\'s ripple on it', y: floors(24, function (i) { return i * 0.35 + (i % 4 < 2 ? 0.6 : -0.6); }), n: 24, rise: 3.5, is: true },
  { name: 'a climb too small', y: floors(16, function (i) { return i * 0.2; }), n: 16, rise: 3.5, is: false },
  { name: 'a fall', y: floors(16, function (i) { return -i * 0.4; }), n: 16, rise: 3.5, is: false },
  { name: 'a level', y: floors(16, function () { return 0; }), n: 16, rise: 3.5, is: false },
  { name: 'something that comes in at once, smeared over the floor\'s 2 s', y: floors(16, function (i) { return 8 * Math.max(0, Math.min(1, (i - 5) / 4)); }), n: 16, rise: 3.5, is: false },
  { name: 'the same over a longer stretch', y: floors(32, function (i) { return 8 * Math.max(0, Math.min(1, (i - 13) / 4)); }), n: 32, rise: 3.5, is: false },
  { name: 'a voice: the floor jumps up and down', y: floors(16, function (i) { return i * 0.3 + (i % 3 === 0 ? 6 : 0); }), n: 16, rise: 3.5, is: false },
  { name: 'fewer floors than it looks at', y: floors(15, function (i) { return i * 0.4; }), n: 16, rise: 3.5, is: false },
];
for (const c of CLIMBS) test('climbs: ' + c.name + (c.is ? ' is one' : ' is none'), function () { assert.equal(climbs(c.y, c.n, c.rise), c.is); });

/** dB to mean square. */
function e(dB: number): number { return Math.pow(10, dB / 10); }

const HOP = 512 / 48000;
const LOUD = -20; // the room's loud level of the bass and of the highs here (dB)
const ROOM = { bass: e(-40), bassRef: e(LOUD), highRef: e(LOUD) };

interface Heard { t: number; value: number; started: boolean }
interface Part { secs: number; high: (k: number) => number; bass?: (t: number) => number; breakdown?: boolean }

/** Plays parts (levels in dB; k: 0 to 1 through the part) to an ear, a frame every 16 ms at 128 BPM. */
function play(ear: BuildEar, parts: Part[]): Heard[] {
  const out: Heard[] = [];
  let hops = 0, frames = 0, from = 0;
  for (const p of parts) {
    const to = from + p.secs;
    while ((frames + 1) / 60 <= to) {
      const t = (frames + 1) / 60;
      while ((hops + 1) * HOP <= t) {
        const at = (hops + 1) * HOP, bass = p.bass ? p.bass(at) : -45;
        ear.hop(HOP, e(bass), e(p.high(Math.max(0, (at - from) / p.secs))), 0, 0, Object.assign({}, ROOM, { bass: e(bass) }));
        hops++;
      }
      ear.frame(128 / 3600, p.breakdown !== false);
      out.push({ t: t, value: ear.value, started: ear.started });
      frames++;
    }
    from = to;
  }
  return out;
}
const spans = function (h: Heard[]): [number, number][] {
  const out: [number, number][] = [];
  h.forEach(function (x, i) {
    const was = i ? h[i - 1].value : 0;
    if (x.value > 0 && was === 0) out.push([x.t, Infinity]);
    if (x.value === 0 && was > 0) out[out.length - 1][1] = x.t;
  });
  return out;
};
const calm: Part = { secs: 12, high: function () { return -45; } };
const rise: Part = { secs: 14, high: function (k) { return -45 + 27 * k; } };
const kick = function (dB: number) { return function (t: number): number { return dB + 8 - 40 * ((t / (60 / 128)) % 1); }; };

test('one build: it starts once, says so on that frame alone, only rises, and stays under 1', function () {
  const h = play(new BuildEar(), [calm, rise]);
  const s = spans(h);
  assert.equal(s.length, 1);
  assert.ok(s[0][0] > 12 && s[0][0] < 24, 'started at ' + s[0][0].toFixed(1));
  assert.deepEqual(h.filter(function (x) { return x.started; }).map(function (x) { return x.t; }), [s[0][0]]);
  for (let i = 1; i < h.length; i++) if (h[i].t > s[0][0]) assert.ok(h[i].value > h[i - 1].value && h[i].value < 1, 'at ' + h[i].t.toFixed(2));
});

interface End { name: string; then: Part[]; over: [number, number] }
// The climb ends at 26 s
const ENDS: End[] = [
  { name: 'the breakdown ends: with it', then: [{ secs: 2, high: function () { return -20; }, breakdown: false }], over: [26, 26.05] },
  { name: 'a bar and a half of nothing: it holds', then: [{ secs: 2.8, high: function () { return -90; }, bass: function () { return -90; } }], over: [Infinity, Infinity] },
  { name: 'nothing for longer: given up', then: [{ secs: 10, high: function () { return -90; }, bass: function () { return -90; } }], over: [30.5, 32.5] },
  { name: 'the highs stay up without a new high: given up', then: [{ secs: 20, high: function () { return -18; } }], over: [37, 41] },
  { name: 'the kick and its bass are back, the detector still resting', then: [{ secs: 6, high: function () { return -18; }, bass: kick(-20) }], over: [26.5, 28.1] },
  { name: 'the same without a kick that stands out', then: [{ secs: 6, high: function () { return -18; }, bass: function () { return -20; } }], over: [27, 28.1] },
  { name: 'the groove is back far quieter', then: [{ secs: 6, high: function () { return -45; }, bass: kick(-32) }], over: [27, 28.1] },
];
for (const c of ENDS) {
  test('a build\'s end: ' + c.name, function () {
    const h = play(new BuildEar(), [calm, rise].concat(c.then));
    const s = spans(h);
    assert.equal(s.length, 1, 'builds ' + JSON.stringify(s));
    assert.ok(s[0][1] >= c.over[0] && s[0][1] <= c.over[1], 'over at ' + s[0][1]);
  });
}

test('it says nothing outside a breakdown, and nothing while the bass is at the room\'s loud level', function () {
  const none = function (p: Partial<Part>): void { assert.deepEqual(spans(play(new BuildEar(), [Object.assign({}, calm, p), Object.assign({}, rise, p)])), []); };
  none({ breakdown: false });
  none({ bass: function () { return -20; } });
  none({ bass: kick(-20) });
});

test('after clear() what was heard before is no part of a climb', function () {
  const ear = new BuildEar();
  play(ear, [calm, rise]);
  assert.ok(ear.value > 0);
  ear.clear();
  assert.equal(ear.value, 0);
  assert.deepEqual(spans(play(ear, [{ secs: 5, high: function (k) { return -28 + 8 * k; } }])), []);
});
