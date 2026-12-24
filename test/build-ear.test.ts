// The build ear (src/visualizer/build-ear.ts): what is a climb and what is a step, what is a groove's bass, what one
// build does from its start to its end, and that the engine starts a new ear when its input is lost or replaced. Whole
// signals through the whole engine are the detector's table (test/harness/rows.ts, buildRows); every row there is also
// held to "no build in the drums".

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { AudioEngine } from '../src/visualizer/audio';
import { BuildEar, climbs, grooving } from '../src/visualizer/build-ear';
import { FakeContext, FakeNode } from './harness/fake-audio';

/** `n` floors (dB) from a rule. */
function floors(n: number, f: (i: number) => number): number[] { return Array.from({ length: n }, function (_, i) { return -40 + f(i); }); }

interface Climb { name: string; y: number[]; n: number; is: boolean }
const CLIMBS: Climb[] = [
  { name: 'a steady climb', y: floors(16, function (i) { return i * 0.4; }), n: 16, is: true },
  { name: 'a steady climb after something else', y: floors(40, function (i) { return i < 24 ? 5 * Math.sin(i) : (i - 24) * 0.4; }), n: 16, is: true },
  { name: 'a climb with a bar\'s ripple on it', y: floors(24, function (i) { return i * 0.35 + (i % 4 < 2 ? 0.6 : -0.6); }), n: 24, is: true },
  { name: 'a climb too small', y: floors(16, function (i) { return i * 0.15; }), n: 16, is: false },
  { name: 'a fall', y: floors(16, function (i) { return -i * 0.4; }), n: 16, is: false },
  { name: 'a level', y: floors(16, function () { return 0; }), n: 16, is: false },
  { name: 'something that comes in at once, smeared over the floor\'s 2 s', y: floors(16, function (i) { return 8 * Math.max(0, Math.min(1, (i - 5) / 4)); }), n: 16, is: false },
  { name: 'the same over a longer stretch', y: floors(32, function (i) { return 8 * Math.max(0, Math.min(1, (i - 13) / 4)); }), n: 32, is: false },
  { name: 'a voice: the floor jumps up and down', y: floors(16, function (i) { return i * 0.3 + (i % 3 === 0 ? 6 : 0); }), n: 16, is: false },
  { name: 'fewer floors than it looks at', y: floors(15, function (i) { return i * 0.4; }), n: 16, is: false },
];
for (const c of CLIMBS) test('climbs: ' + c.name + (c.is ? ' is one' : ' is none'), function () { assert.equal(climbs(c.y, c.n), c.is); });

interface Bass { name: string; bass: number; mid: number; lowest: number; is: boolean }
const BASSES: Bass[] = [
  { name: 'a groove at the room\'s loud level', bass: 0, mid: 0, lowest: -20, is: true },
  { name: 'the same under a bright lead', bass: -2, mid: 4, lowest: -2, is: true },
  { name: 'a groove turned down 6 dB', bass: -6, mid: -6, lowest: -6, is: true },
  { name: 'a quieter track\'s groove, 9 dB down', bass: -9, mid: -8, lowest: -25, is: true },
  { name: 'a limited master\'s groove, less bass for its mids', bass: -7, mid: -2, lowest: -22, is: true },
  { name: 'a breakdown on a pad', bass: -22, mid: -2, lowest: -23, is: false },
  { name: 'a breakdown over a held bass', bass: -6, mid: -1, lowest: -8, is: false },
  { name: 'its bass a little up again', bass: -12, mid: -1, lowest: -24, is: false },
  { name: 'a quiet breakdown, everything down', bass: -20, mid: -22, lowest: -24, is: false },
];
for (const c of BASSES) test('a groove\'s bass: ' + c.name + (c.is ? ' is one' : ' is none'), function () { assert.equal(grooving(c.bass, c.mid, c.lowest), c.is); });

/** dB to mean square. */
function e(dB: number): number { return Math.pow(10, dB / 10); }

const HOP = 512 / 48000;
const LOUD = -20; // the room's loud level of every band here (dB)
const ROOM = { bassRef: e(LOUD), midRef: e(LOUD), highRef: e(LOUD) };

interface Heard { t: number; value: number; started: boolean }
/** Levels in dB (`k`: 0 to 1 through the part, `t`: s from the start), hits a second in the highs, and whether the show is in a breakdown. */
interface Part { secs: number; high: (k: number) => number; bass?: (t: number) => number; mid?: number; hits?: (t: number) => number; breakdown?: boolean }

/** Plays parts to an ear, a frame every 16.7 ms at 128 BPM. */
function play(parts: Part[], ear = new BuildEar()): Heard[] {
  const out: Heard[] = [];
  let hops = 0, frames = 0, from = 0, beat = 0;
  for (const p of parts) {
    const to = from + p.secs;
    while ((frames + 1) / 60 <= to) {
      const t = (frames + 1) / 60;
      while ((hops + 1) * HOP <= t) {
        const at = (hops + 1) * HOP, was = beat;
        beat += (p.hits ? p.hits(at) : 0) * HOP;
        ear.hop(HOP, e(p.bass ? p.bass(at) : -45), e(p.mid === undefined ? -22 : p.mid), e(p.high(Math.max(0, (at - from) / p.secs))), 0,
          Math.floor(beat) > Math.floor(was) ? 20 : 0, ROOM);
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
  const h = play([calm, rise]);
  const s = spans(h);
  assert.equal(s.length, 1);
  assert.ok(s[0][0] > 12 && s[0][0] < 24.5, 'started at ' + s[0][0].toFixed(1));
  assert.deepEqual(h.filter(function (x) { return x.started; }).map(function (x) { return x.t; }), [s[0][0]]);
  for (let i = 1; i < h.length; i++) if (h[i].t > s[0][0]) assert.ok(h[i].value > h[i - 1].value && h[i].value < 1, 'at ' + h[i].t.toFixed(2));
});

interface End { name: string; then: Part[]; over: [number, number] }
const nothing = function (secs: number): Part { return { secs: secs, mid: -90, high: function () { return -90; }, bass: function () { return -90; } }; };
// The climb ends at 26 s
const ENDS: End[] = [
  { name: 'the breakdown ends: with it', then: [{ secs: 2, high: function () { return -20; }, breakdown: false }], over: [26, 26.05] },
  { name: 'a bar and a half of nothing: it holds', then: [nothing(2.8)], over: [Infinity, Infinity] },
  { name: 'nothing for longer: given up', then: [nothing(10)], over: [30.5, 32.5] },
  { name: 'the highs stay up and creep on by half a dB: given up, and not taken up again', then: [{ secs: 40, high: function (k) { return -18 + 0.5 * k; } }], over: [36, 40] },
  { name: 'a slow climb goes on for 32 bars more: it goes on with it', then: [{ secs: 60, high: function (k) { return -18 + 8 * k; } }], over: [Infinity, Infinity] },
  { name: 'the kick and its bass are back, the detector still resting', then: [{ secs: 6, high: function () { return -18; }, bass: kick(-20) }], over: [27, 28.1] },
  { name: 'the groove is back 8 dB quieter, its hats opening', then: [{ secs: 12, mid: -28, high: function (k) { return -26 + 10 * k; }, bass: kick(-28) }], over: [27, 29.2] },
];
for (const c of ENDS) {
  test('a build\'s end: ' + c.name, function () {
    const s = spans(play([calm, rise].concat(c.then)));
    assert.equal(s.length, 1, 'builds ' + JSON.stringify(s));
    assert.ok(s[0][1] >= c.over[0] && s[0][1] <= c.over[1], 'over at ' + s[0][1]);
  });
}

/** A build is heard by this many seconds after its rise began. */
const HEARD: { name: string; parts: Part[]; by: number }[] = [
  { name: 'a short, steep rise', parts: [{ secs: 20, high: function () { return -24; } }, { secs: 10, high: function (k) { return -24 + 8 * k; } }], by: 5.5 },
  { name: 'a long, slow one', parts: [{ secs: 20, high: function () { return -24; } }, { secs: 40, high: function (k) { return -24 + 8 * k; } }], by: 14 },
  { name: 'a slow one with a thump in it', parts: [{ secs: 20, high: function () { return -24; } },
    { secs: 24, high: function (k) { return -24 + 5 * k; }, bass: function (t) { return t > 29 && t < 29.5 ? -18 : -45; } }], by: 14 },
  { name: 'one after a breakdown that opened bright', parts: [{ secs: 12, high: function () { return -20; }, bass: kick(-20) },
    { secs: 5, high: function () { return -20; } }, { secs: 5, high: function () { return -38; } }, { secs: 10, high: function (k) { return -38 + 20 * k; } }], by: 10 },
  { name: 'one over a held bass, in a second breakdown', parts: [calm, { secs: 6, high: function () { return -30; }, bass: kick(-20), breakdown: false },
    { secs: 2, high: function () { return -45; }, bass: function () { return -27; } }, Object.assign({}, rise, { bass: function () { return -27; } })], by: 13 },
];
for (const c of HEARD) test('heard: ' + c.name, function () {
  const from = c.parts.slice(0, -1).reduce(function (n, p) { return n + p.secs; }, 0);
  const s = spans(play(c.parts));
  assert.ok(s.length === 1 && s[0][0] > from && s[0][0] < from + c.by, JSON.stringify(s) + ', the rise from ' + from);
});

interface None { name: string; parts: Part[] }
const with_ = function (p: Partial<Part>): Part[] { return [Object.assign({}, calm, p), Object.assign({}, rise, p)]; };
const NONE: None[] = [
  { name: 'outside a breakdown', parts: with_({ breakdown: false }) },
  { name: 'over a held bass at the loud level', parts: with_({ bass: function () { return -20; } }) },
  { name: 'over a groove turned down 8 dB', parts: with_({ mid: -28, bass: kick(-28) }) },
  { name: 'of highs far under the room\'s', parts: [calm, { secs: 14, high: function (k) { return -60 + 30 * k; } }] },
  { name: 'of a rise that ended with the groove', parts: [{ secs: 14, high: function (k) { return -30 + 10 * k; }, bass: kick(-20) }, { secs: 14, high: function () { return -20; } }] },
];
for (const c of NONE) test('no build ' + c.name, function () { assert.deepEqual(spans(play(c.parts)), []); });

interface Roll { name: string; hits: (t: number) => number; high: number; is: boolean }
// The highs' level never moves; the hits change at 14 s
const ROLLS: Roll[] = [
  { name: 'eighths into sixteenths', hits: function (t) { return t < 14 ? 4.27 : 8.53; }, high: -22, is: true },
  { name: 'steady sixteenths', hits: function () { return 8.53; }, high: -22, is: false },
  { name: 'sixteenths out of nothing', hits: function (t) { return t < 14 ? 0 : 8.53; }, high: -22, is: false },
  { name: 'a few slow hits into a few more', hits: function (t) { return t < 14 ? 2.1 : 3.5; }, high: -22, is: false },
  { name: 'eighths into sixteenths far under the room\'s highs', hits: function (t) { return t < 14 ? 4.27 : 8.53; }, high: -40, is: false },
];
for (const c of ROLLS) test('hits: ' + c.name + (c.is ? ' are a build' : ' are none'), function () {
  assert.equal(spans(play([{ secs: 20, high: function () { return c.high; }, hits: c.hits }])).length > 0, c.is);
});

interface Breaks {
  /** No sound reaches the engine at these times. */
  dead?: (t: number) => boolean;
  /** The page draws no frame at these times: the sound goes on, its hops queue up (the frame after has the page's dt, at most 0.5 s). */
  still?: (t: number) => boolean;
  /** Called before each frame. */
  at?: (t: number, engine: AudioEngine, ctx: FakeContext) => void;
}
/** The engine itself on band energies: its callback gets buffers of the level asked for. What it says on every frame it drew. */
function drive(until: number, energies: (t: number) => [number, number, number], o: Breaks = {}): Heard[] {
  let now = 0;
  const real = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { value: function () { return now * 1000; }, configurable: true, writable: true });
  try {
    const engine = new AudioEngine();
    const ctx = new FakeContext(48000);
    engine.useSource(ctx as unknown as AudioContext, new FakeNode('source') as unknown as AudioNode);
    const ch = [new Float32Array(1024), new Float32Array(1024), new Float32Array(1024)];
    const ev = { inputBuffer: { length: 1024, numberOfChannels: 3, getChannelData: function (c: number) { return ch[c]; } } };
    const out: Heard[] = [];
    let fed = 0, drawn = 0;
    for (let k = 1; k / 60 <= until; k++) {
      const t = k / 60;
      while ((fed + 1) * 1024 / 48000 <= t) {
        now = (fed + 1) * 1024 / 48000;
        for (let h = 0; h < 2; h++) energies((fed * 1024 + h * 512) / 48000).forEach(function (x, c) { ch[c].fill(Math.sqrt(x), h * 512, h * 512 + 512); });
        if (!o.dead || !o.dead(now)) ctx.processors[ctx.processors.length - 1].onaudioprocess!(ev);
        fed++;
      }
      now = t;
      if (o.still && o.still(t)) continue;
      if (o.at) o.at(t, engine, ctx);
      const f = engine.update(t, Math.min(0.5, t - drawn));
      drawn = t;
      out.push({ t: t, value: f.build, started: f.onBuild });
    }
    return out;
  } finally { if (real) Object.defineProperty(performance, 'now', real); else delete (performance as { now?: unknown }).now; }
}
/**
 * 20 s of a groove, 8 s of calm, then highs that climb 1.2 dB a second. From `cut` on they stand still; from `back` on
 * they climb as much again if `anew`.
 */
const song = function (cut = Infinity, back = Infinity, anew = false) {
  return function (t: number): [number, number, number] {
    if (t < 20) return [e(kick(-20)(t)), e(-26), e(-26)];
    return [e(-50), e(-28), e(-48 + 1.2 * (Math.max(0, Math.min(t, cut) - 28) + (anew ? Math.max(0, t - back) : 0)))];
  };
};
const START = spans(drive(47, song()))[0][0];
test('the engine hears that song\'s build', function () { assert.ok(START > 28 && START < 45, 'started at ' + START); });

// Every way the sound breaks off: whatever was heard before it is no part of what is heard next
interface Gap { name: string; back: number; breaks: (cut: number) => Breaks }
const GAPS: Gap[] = [
  { name: 'nothing arrives for 1.5 s', back: 1.5, breaks: function (cut) { return { dead: function (t) { return t > cut && t <= cut + 1.5; } }; } },
  { name: 'nothing arrives for 3 s', back: 3, breaks: function (cut) { return { dead: function (t) { return t > cut && t <= cut + 3; } }; } },
  // The last second of what queued up is heard when the page draws again: the sound is back a second before that
  { name: 'the page draws nothing for 6.5 s and throws hops away', back: 5.5, breaks: function (cut) { return { still: function (t) { return t > cut && t < cut + 6.5; } }; } },
  // The main thread stalls: neither a frame nor a sound callback runs, so no frame ever sees that nothing arrived
  { name: 'the page and its sound stand still together for 1.5 s', back: 1.5, breaks: function (cut) {
    const gone = function (t: number): boolean { return t > cut && t <= cut + 1.5; };
    return { dead: gone, still: gone };
  } },
  { name: 'another input takes over', back: 0, breaks: function (cut) {
    let done = false;
    return { at: function (t, engine, ctx) {
      if (done || t < cut) return;
      done = true;
      engine.useSource(ctx as unknown as AudioContext, new FakeNode('source') as unknown as AudioNode);
    } };
  } },
];
for (const g of GAPS) for (const w of [{ when: 'just before the build is heard', cut: START - 1 }, { when: 'in the build', cut: START + 1.5 }]) {
  const back = w.cut + g.back, name = g.name + ', ' + w.when;
  const heard = function (anew: boolean): [number, number][] { return spans(drive(back + 30, song(w.cut, back, anew), g.breaks(w.cut))); };
  test(name + ': the build is over, and flat sound after it is none', function () {
    const s = heard(false);
    assert.ok(s.every(function (x) { return x[0] < w.cut && x[1] < back + 1.1; }), JSON.stringify(s) + ', the sound back at ' + back.toFixed(2));
  });
  test(name + ': a rise after it is a build once it has climbed for 6 s of its own', function () {
    const s = heard(true).filter(function (x) { return x[0] > w.cut; });
    assert.ok(s.length === 1 && s[0][0] >= back + 6 && s[0][0] < back + 15, JSON.stringify(s) + ', the sound back at ' + back.toFixed(2));
  });
}
// A hitch that throws nothing away is no gap: the build goes on through it
test('the page draws nothing for 0.8 s in the build: it goes on', function () {
  const s = spans(drive(47, song(), { still: function (t) { return t > START + 1 && t < START + 1.8; } }));
  assert.deepEqual(s, [[START, Infinity]]);
});
