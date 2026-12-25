// The live visualizer's microphone engine, driven by fake Web Audio on one clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { breakdown, FakeContext, flush, Gen, groove, install, mark, reset, world } from './fakes';
import { AudioEngine, AudioFrame } from '../src/visualizer/audio';

install();

const FPS = 60;
const DT = 1 / FPS;
let fps = FPS; // frames per second of run()
const silence: Gen = function () { return [0, 0, 0]; };

interface Seen { t: number; f: AudioFrame }

/** Render frames up to `until` seconds (world clock), with the page's 3 s watchdog unless `noWatchdog`. */
async function run(e: AudioEngine, until: number, each?: (s: Seen) => void, noWatchdog?: boolean): Promise<void> {
  let n = Math.round(world.t * fps);
  const end = Math.round(until * fps);
  while (n < end) {
    const prev = world.t;
    n++;
    world.t = n / fps;
    world.contexts.forEach(function (c) { c.advance(); });
    if (!world.hidden) {
      const f = e.update(world.t, 1 / fps);
      if (each) each({ t: world.t, f: Object.assign({}, f) });
    }
    if (!noWatchdog && Math.floor(world.t / 3) > Math.floor(prev / 3)) {
      (e as unknown as { watchdog(t: number): void }).watchdog(world.t);
    }
    await flush();
  }
}

function hearing(f: AudioFrame): boolean { return f.micState === 'live' && f.hasSignal; }

/** Mic engine started the way the page starts it: at load, then a click. */
async function startMic(opts?: { gen?: Gen }): Promise<AudioEngine> {
  reset();
  world.gen = opts && opts.gen ? opts.gen : groove(0.5);
  const e = new AudioEngine();
  e.start();
  await flush();
  world.gesture = true; e.poke(); world.gesture = false;
  await flush();
  return e;
}

function liveStreams(): number { return world.streams.filter(function (s) { return !s.stopped; }).length; }
function openContexts(): number { return world.contexts.filter(function (c) { return c.state !== 'closed'; }).length; }

// ---- The class: what the page says and does about its input comes from samples actually arriving ----

interface StallRow {
  name: string;
  fault: () => void;     // at 20 s, while a groove plays
  recoverBy: number;     // seconds after the fault
}

const STALLS: StallRow[] = [
  {
    name: 'the processor callbacks stop while the track stays live',
    fault: function () { world.contexts.forEach(function (c) { c.procs.forEach(function (p) { p.dead = true; }); }); },
    recoverBy: 10,
  },
  {
    name: 'the context is suspended under the page',
    fault: function () { world.contexts.forEach(function (c) { c.suspend(); }); },
    recoverBy: 6,
  },
  {
    name: 'the device is unplugged: the browser ends the track',
    fault: function () { world.streams.forEach(function (s) { s.tracks.forEach(function (t) { t.end(); }); }); },
    recoverBy: 10,
  },
];

// Each stall at two moments: well before a watchdog look (they come every 3 s), and just before one
for (const row of STALLS) for (const at of [18.2, 20.05]) {
  test('input stall at ' + at + ' s: ' + row.name, async function (t) {
    const e = await startMic();
    await run(e, at);
    assert.ok(hearing(e.frame), 'hears the groove before the fault');
    row.fault();
    const T = world.t;
    let staleAt = -1, backAt = -1, minIntensity = 9, breakdownWhileStale = false, liveWhileStale = '';
    await run(e, T + 120, function (s) {
      if (staleAt < 0 && !s.f.hasSignal && s.f.micState !== 'live') staleAt = s.t;
      if (staleAt >= 0 && backAt < 0) {
        if (hearing(s.f)) backAt = s.t;
        else {
          if (s.f.breakdown) breakdownWhileStale = true;
          if (s.f.micState === 'live' && !liveWhileStale) liveWhileStale = 'says live at +' + (s.t - T).toFixed(2) + ' s';
          if (s.t - staleAt > 2) minIntensity = Math.min(minIntensity, s.f.intensity);
        }
      }
    });
    t.diagnostic('stale at +' + (staleAt - T).toFixed(2) + ' s, back at +' + (backAt - T).toFixed(2) + ' s, lowest intensity ' + minIntensity.toFixed(2));
    assert.ok(staleAt >= 0, 'says it hears nothing once nothing arrives (it never did in 120 s)');
    assert.ok(staleAt - T <= 1.2, 'says so within about a second (took ' + (staleAt - T).toFixed(2) + ' s)');
    assert.ok(backAt >= 0, 'recovers (it never did in 120 s)');
    assert.ok(backAt - T <= row.recoverBy, 'recovers within ' + row.recoverBy + ' s (took ' + (backAt - T).toFixed(2) + ' s)');
    assert.equal(liveWhileStale, '', 'never says live again until hops arrive');
    assert.equal(breakdownWhileStale, false, 'no breakdown while nothing arrives');
    assert.ok(minIntensity >= 0.5, 'the picture stays lively while nothing arrives (intensity fell to ' + minIntensity.toFixed(2) + ')');
    assert.equal(liveStreams(), 1, 'one stream left running');
    assert.equal(openContexts(), 1, 'one context left open');
  });
}

// ---- The room's ear (src/visualizer/room.ts) hears the place through one microphone: that one back knows the room and holds the kick in it, another does not ----

/** A groove far from the speakers: the bass swells with the beat, the highs never fall. */
const inRoom: Gen = function (t) { return [0.01 * Math.pow(10, 0.3 * Math.cos(2 * Math.PI * 2 * t)), 1e-3, 1e-3]; };
const end = function (): void { world.streams.forEach(function (s) { if (!s.stopped) s.tracks.forEach(function (t) { t.end(); }); }); };
const ROOMS: { name: string; fault: () => void; back: number; knows: boolean }[] = [
  { name: 'the same microphone comes back after its track ended', fault: end, back: 10, knows: true },
  { name: 'the microphone went quiet and is asked for anew', fault: function () { world.streams.forEach(function (s) { s.dead = true; }); }, back: 70, knows: true },
  { name: 'the callbacks stop: a new graph on the same stream', fault: function () { world.contexts.forEach(function (c) { c.procs.forEach(function (p) { p.dead = true; }); }); }, back: 10, knows: true },
  { name: 'the browser closed the context', fault: function () { world.contexts.forEach(function (c) { c.browserClose(); }); }, back: 10, knows: true },
  { name: 'another microphone takes over', fault: function () { world.mic = 'Mixer'; end(); }, back: 10, knows: false },
];
for (const row of ROOMS) test('the room: ' + row.name, async function () {
  const e = await startMic({ gen: inRoom }), pulse = function (): { reverberant: boolean; kick: boolean } { return (e as unknown as { pulse: { reverberant: boolean; kick: boolean } }).pulse; };
  const room = function (): boolean { return pulse().reverberant; };
  await run(e, 90);
  assert.ok(hearing(e.frame) && room(), 'the room is known before the fault');
  row.fault();
  await run(e, 92.5);
  assert.ok(!hearing(e.frame), 'nothing is heard after it');
  let back = -1, held = -1; // since when the sound is there again, and since when the kick is held without a break
  await run(e, 90 + row.back + 8, function (s) {
    if (back < 0 && hearing(s.f)) back = s.t;
    if (!pulse().kick) held = -1; else if (held < 0) held = s.t;
  });
  assert.ok(back >= 0 && back <= 90 + row.back, 'heard again');
  assert.equal(room(), row.knows);
  if (row.knows) assert.ok(held >= 0 && held - back <= 2, 'the kick is held within 2 s of the sound (' + (held < 0 ? 'not in ' + (world.t - back).toFixed(1) : (held - back).toFixed(1)) + ' s)');
});

interface ReplaceRow {
  name: string;
  at: number;        // when the fault happens, during 15..135 s of digital silence (the watchdog re-opens the mic at 63 s and 123 s)
  fault: () => void;
}

const REPLACEMENTS: ReplaceRow[] = [
  { name: 'the re-open is refused', at: 40, fault: function () { world.gum = 'deny'; } },
  { name: 'the re-open finds no device', at: 40, fault: function () { world.gum = 'notfound'; } },
  { name: 'the new stream arrives but building its graph throws', at: 40, fault: function () { world.failBuild = true; } },
  // The re-open's spare exists (on a context of its own) but has not delivered yet
  { name: 'the old track ends while its replacement is on its way', at: 63, fault: function () { world.streams[0].tracks[0].end(); } },
];

const QUIET_END = 135;

for (const row of REPLACEMENTS) {
  test('replacement during digital silence: ' + row.name, async function (t) {
    const music = groove(0.5);
    const e = await startMic({ gen: function (t) { return t >= 15 && t < QUIET_END ? silence(t) : music(t); } });
    await run(e, row.at);
    row.fault();
    // Samples arrive the whole time (silent ones, then music): the page says live throughout
    let wrongState = '';
    const watch = function (s: Seen): void { if (s.f.micState !== 'live') wrongState = s.f.micState + ' at ' + s.t.toFixed(1) + ' s'; };
    await run(e, QUIET_END, watch);
    assert.ok(world.gumCalls.length >= 2, 'the watchdog did re-open the mic during the silence');
    let back = -1;
    await run(e, QUIET_END + 45, function (s) { watch(s); if (back < 0 && hearing(s.f)) back = s.t; });
    t.diagnostic('mic asked at ' + world.gumCalls.map(function (c) { return c.toFixed(0); }).join(', ') + ' s; heard again at +' + (back - QUIET_END).toFixed(2) + ' s');
    assert.ok(back >= 0 && back - QUIET_END < 1, 'hears the music when it returns');
    assert.equal(wrongState, '', 'says live while samples arrive');
    // The 60 s spacing of re-opens has run out by 123 s, still in the silence: only the refusal holds it back
    if (row.name.indexOf('refused') >= 0) assert.deepEqual(world.gumCalls.map(Math.round), [0, 63], 'a refusal is not asked again without a gesture');
    assert.equal(liveStreams(), 1, 'nothing acquired is left running');
    assert.equal(openContexts(), 1, 'no context left open');
  });
}

test('start-up: the click comes while the permission prompt is still up; one click is enough', async function (t) {
  reset();
  world.gen = groove(0.5);
  world.autoplay = false; // contexts run only when made or resumed inside a gesture
  world.gum = 'hang';
  const e = new AudioEngine();
  e.start();
  await run(e, 2);
  world.gesture = true; e.poke(); world.gesture = false; // the click, prompt still up
  await run(e, 4);
  world.asking.forEach(function (allow) { allow(); }); // Allow, later, outside the gesture
  let back = -1;
  await run(e, 12, function (s) { if (back < 0 && hearing(s.f)) back = s.t; });
  t.diagnostic('heard at +' + (back - 4).toFixed(2) + ' s after Allow');
  assert.ok(back >= 0 && back - 4 < 2, 'hears without a second click');
});

test('demo mode: an existing source is heard without the watchdog', async function () {
  reset();
  world.gen = groove(0.5);
  const e = new AudioEngine();
  const ctx = new FakeContext();
  e.useSource(ctx as unknown as AudioContext, ctx.createGain() as AudioNode);
  await run(e, 3, undefined, true);
  assert.ok(hearing(e.frame));
  assert.equal(world.gumCalls.length, 0);
});

// ---- Recovery never stalls and never needs what it cannot get: ONE context for the life of the page ----
// Rows are timelines of events at world times (s); the page asks for the mic at load ('load'), the
// watchdog looks every 3 s. Steps, as the fakes log them from `from` on: resume (a held context is
// resumed), ask (a new stream), graph (a new graph on a context made before `from`), graph* (on a
// context made after it).

type Ev = 'mark' | 'load' | 'click' | 'allow' | 'hang' | 'ok' | 'refuse' | 'stall' | 'dead' | 'suspend' | 'close' | 'end' | 'silent';

function act(e: AudioEngine, ev: Ev): void {
  switch (ev) {
    case 'mark': mark(); break;
    case 'load': e.start(); break;
    case 'click': world.gesture = true; e.poke(); world.gesture = false; break;
    case 'allow': { const a = world.asking; world.asking = []; a.forEach(function (f) { f(); }); break; }
    case 'hang': world.gum = 'hang'; break;
    case 'ok': world.gum = 'ok'; break;
    case 'refuse': world.gum = 'deny'; break;
    case 'stall': world.contexts.forEach(function (c) { c.procs.forEach(function (p) { p.dead = true; }); }); break;
    case 'dead': world.contexts.forEach(function (c) { c.dead = true; }); break;
    case 'suspend': world.contexts.forEach(function (c) { c.suspend(); }); break;
    case 'close': world.contexts.forEach(function (c) { c.browserClose(); }); break;
    case 'end': world.streams.forEach(function (s) { if (!s.stopped) s.tracks.forEach(function (t) { t.end(); }); }); break;
    case 'silent': world.streams.forEach(function (s) { s.dead = true; }); break;
  }
}

interface LadderRow {
  name: string;
  gated?: boolean;                  // a context runs only if made or resumed in a gesture
  events: Array<[number, Ev]>;      // in time order
  from: number;                     // the step log starts here (the first fault)
  steps?: string;                   // the steps taken from `from` until it hears again (or the first ones)
  hearsBy: number | null;           // world time by which it hears, and goes on hearing; null: it cannot (watched 40 s)
  contexts: number;                 // contexts ever made
  status?: Array<[number, string]>; // the mic state published at these times
}

const PRE: Array<[number, Ev]> = [[0, 'load'], [1, 'click']]; // the page asks at load, the operator clicks

const LADDER: LadderRow[] = [
  // The order of events at the start, in a browser that runs new contexts and in one that holds them
  { name: 'start: request pending, a click, then Allow', events: [[0, 'hang'], [0, 'load'], [2, 'click'], [4, 'allow']], from: 0, hearsBy: 4.2, contexts: 1, status: [[3, 'pending']] },
  { name: 'start: request pending, a click, then Allow', gated: true, events: [[0, 'hang'], [0, 'load'], [2, 'click'], [4, 'allow']], from: 0, hearsBy: 4.2, contexts: 1, status: [[3, 'pending']] },
  { name: 'start: Allow, then a click', events: [[0, 'hang'], [0, 'load'], [2, 'allow'], [4, 'click']], from: 0, hearsBy: 2.2, contexts: 1 },
  { name: 'start: Allow, then a click', gated: true, events: [[0, 'hang'], [0, 'load'], [2, 'allow'], [4, 'click']], from: 0, hearsBy: 4.2, contexts: 1, status: [[3, 'off']] },
  { name: 'start: a click before the page asks, then Allow', events: [[0, 'hang'], [0, 'click'], [0.05, 'load'], [2, 'allow']], from: 0, hearsBy: 2.2, contexts: 1 },
  { name: 'start: a click before the page asks, then Allow', gated: true, events: [[0, 'hang'], [0, 'click'], [0.05, 'load'], [2, 'allow']], from: 0, hearsBy: 2.2, contexts: 1 },
  { name: 'start: refused, then a click and Allow', events: [[0, 'refuse'], [0, 'load'], [2, 'hang'], [2, 'click'], [4, 'allow']], from: 0, hearsBy: 4.2, contexts: 1, status: [[1, 'denied'], [3, 'pending']] },
  { name: 'start: refused, then a click and Allow', gated: true, events: [[0, 'refuse'], [0, 'load'], [2, 'hang'], [2, 'click'], [4, 'allow']], from: 0, hearsBy: 4.2, contexts: 1, status: [[1, 'denied'], [3, 'pending']] },
  // A closure at each point (the browser's doing: the engine never closes its context)
  { name: 'closed before the first hop, then a click', gated: true, events: [[0, 'hang'], [0, 'load'], [2, 'allow'], [3, 'close'], [5, 'click']], from: 3, steps: 'graph*', hearsBy: 5.2, contexts: 2, status: [[4, 'off']] },
  { name: 'closed mid-stream, the track live: the live stream goes on a new context, nothing asked', events: PRE.concat([[10, 'close']]), from: 10, steps: 'graph*', hearsBy: 12.2, contexts: 2 },
  { name: 'closed mid-stream, the track live, no click', gated: true, events: PRE.concat([[10, 'close']]), from: 10, steps: 'graph* resume resume resume', hearsBy: null, contexts: 2, status: [[20, 'off']] },
  { name: 'closed mid-stream, the track live, then a click', gated: true, events: PRE.concat([[10, 'close'], [20, 'click']]), from: 10, hearsBy: 20.2, contexts: 2 },
  { name: 'closed within a second before a click', gated: true, events: PRE.concat([[10, 'close'], [10.5, 'click']]), from: 10, steps: 'graph*', hearsBy: 10.7, contexts: 2 },
  { name: 'closed with the track ended: a new stream on a new context', events: PRE.concat([[10, 'end'], [10, 'close']]), from: 10, steps: 'ask graph*', hearsBy: 12.2, contexts: 2 },
  { name: 'closed after a refusal: the live stream is used, nothing asked', events: PRE.concat([[10, 'refuse'], [10, 'close']]), from: 10, steps: 'graph*', hearsBy: 12.2, contexts: 2 },
  { name: 'closed while a request is pending, then a click and Allow at once', gated: true, events: PRE.concat([[20, 'silent'], [55, 'hang'], [64, 'close'], [66, 'click'], [66, 'allow']]), from: 64, hearsBy: 66.2, contexts: 2 },
  // Stalls on the one context
  { name: 'running, its graph stalled', events: PRE.concat([[20, 'stall']]), from: 20, steps: 'graph', hearsBy: 24.2, contexts: 1 },
  { name: 'suspended, resumable', events: PRE.concat([[20, 'suspend']]), from: 20, steps: 'resume', hearsBy: 24.2, contexts: 1 },
  { name: 'suspended, resumable, then a click', events: PRE.concat([[20, 'suspend'], [22, 'click']]), from: 20, steps: 'resume', hearsBy: 22.2, contexts: 1 },
  { name: 'suspended, held, no click: it only resumes, nothing asked', gated: true, events: PRE.concat([[20, 'suspend']]), from: 20, steps: 'resume resume resume', hearsBy: null, contexts: 1, status: [[30, 'off']] },
  { name: 'suspended, held, then a click', gated: true, events: PRE.concat([[20, 'suspend'], [30, 'click']]), from: 20, hearsBy: 30.2, contexts: 1 },
  { name: 'running but delivering nothing, a click too: not replaced (Known)', events: PRE.concat([[20, 'dead'], [30, 'click']]), from: 20, steps: 'graph ask graph', hearsBy: null, contexts: 1 },
  { name: 'the track ended', events: PRE.concat([[20, 'end']]), from: 20, steps: 'ask graph', hearsBy: 21.2, contexts: 1 },
  { name: 'the device went quiet: the new stream goes on the one context', gated: true, events: PRE.concat([[20, 'silent']]), from: 20, steps: 'ask graph', hearsBy: 63.2, contexts: 1 },
  { name: 'a replacement refused, then the track ends: denied until a click and Allow', events: PRE.concat([[20, 'silent'], [40, 'refuse'], [70, 'end'], [80, 'ok'], [80, 'click']]), from: 20, hearsBy: 80.2, contexts: 1, status: [[71, 'denied'], [79, 'denied']] },
];

function heldOpen(e: AudioEngine): string {
  const x = e as unknown as { input: { stream: unknown; ctx: unknown } | null; spare: { stream: unknown; ctx: unknown } | null };
  const ok = [x.input, x.spare].filter(function (i) { return i !== null; }) as Array<{ stream: unknown; ctx: unknown }>;
  const streams = world.streams.filter(function (s) { return !s.stopped && !ok.some(function (i) { return i.stream === s; }); }).length;
  return (x.input ? '' : 'no input; ') + (streams ? streams + ' stray stream(s)' : '');
}

/** Play a row's events; every frame's published state is checked against when samples last arrived. */
async function play(e: AudioEngine, events: Array<[number, Ev]>, until: number, each: (s: Seen) => void): Promise<string> {
  let lie = '';
  const watch = function (s: Seen): void {
    if (!lie && s.f.micState === 'live' && s.t - world.lastFire > 1.05) lie = 'says live at ' + s.t.toFixed(2) + ' s with no samples since ' + world.lastFire.toFixed(2) + ' s';
    each(s);
  };
  for (const [at, ev] of events) { await run(e, at, watch); act(e, ev); await flush(); }
  await run(e, until, watch);
  return lie;
}

for (const row of LADDER) {
  test('one context: ' + row.name + (row.gated ? ' (contexts held until a gesture)' : ''), async function (t) {
    reset();
    world.gen = groove(0.5);
    if (row.gated) world.autoplay = false;
    const e = new AudioEngine();
    const last = row.events[row.events.length - 1][0];
    const until = row.hearsBy === null ? Math.max(last, row.from) + 40 : row.hearsBy + 5;
    let heardAt = -1, deaf = false, afterHears = '';
    const status: string[] = [];
    // The step log starts at `from`, before the events of that moment
    const i0 = row.events.findIndex(function (x) { return x[0] >= row.from; });
    const events = row.events.slice();
    events.splice(i0 < 0 ? events.length : i0, 0, [row.from, 'mark']);
    const lie = await play(e, events, until, function (s) {
      if (s.t > row.from && !hearing(s.f)) deaf = true;
      if (s.t > row.from && heardAt < 0 && hearing(s.f) && (deaf || row.from === 0)) heardAt = s.t;
      if (row.hearsBy !== null && s.t >= row.hearsBy && !hearing(s.f) && !afterHears) afterHears = 'not hearing at ' + s.t.toFixed(2) + ' s';
      if (row.hearsBy === null && s.t > Math.max(last, row.from) + 2 && hearing(s.f) && !afterHears) afterHears = 'hears at ' + s.t.toFixed(2) + ' s';
      (row.status || []).forEach(function (st, i) { if (status[i] === undefined && s.t >= st[0]) status[i] = s.f.micState; });
    });
    const steps = world.log.filter(function (l) { return l.t >= row.from && (heardAt < 0 || l.t <= heardAt); }).map(function (l) { return l.what; });
    t.diagnostic('steps ' + (steps.slice(0, 8).join(' ') || '-') + ' | hears ' + (heardAt < 0 ? 'never' : 'at ' + heardAt.toFixed(2) + ' s') +
      ' | contexts made ' + world.contexts.length + ', closed by the page ' + world.closedByPage + ' | asks ' + world.gumCalls.length + ' | status ' + status.join(','));
    assert.equal(lie, '', 'the published state is true');
    assert.equal(world.closedByPage, 0, 'the page never closes a context');
    assert.equal(world.contexts.length, row.contexts, 'contexts ever made');
    if (row.steps) assert.equal(steps.slice(0, row.steps.split(' ').length).join(' '), row.steps, 'steps taken');
    assert.equal(afterHears, '', row.hearsBy === null ? 'cannot hear without a gesture' : 'hears by ' + row.hearsBy + ' s and goes on');
    (row.status || []).forEach(function (st, i) { assert.equal(status[i], st[1], 'status at ' + st[0] + ' s'); });
    assert.equal(heldOpen(e), '', 'nothing left open but the input and a replacement on its way');
  });
}

test('one context, property: 200 random orders of events never leave the page deaf after a click with permission granted', async function (t) {
  const POOL: Ev[] = ['click', 'allow', 'hang', 'refuse', 'ok', 'stall', 'close', 'end', 'silent', 'suspend'];
  let seed = 20261129;
  const rnd = function (): number { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const fails: string[] = [];
  fps = 20;
  try {
    for (let k = 0; k < 200; k++) {
      reset();
      world.gen = groove(0.5);
      const gated = rnd() < 0.5;
      if (gated) world.autoplay = false;
      const evs: Array<[number, Ev]> = PRE.slice();
      const times: number[] = [];
      for (let i = 0; i < 6; i++) times.push(3 + rnd() * 32);
      times.sort(function (a, b) { return a - b; });
      times.forEach(function (x) { evs.push([Math.round(x * 20) / 20, POOL[Math.floor(rnd() * POOL.length)]]); });
      // The end: permission granted, any prompt answered, and a click
      evs.push([40, 'ok'], [40, 'allow'], [40, 'click']);
      const e = new AudioEngine();
      let deafAt = '';
      const lie = await play(e, evs, 45, function (s) { if (s.t >= 45 - 1e-9 && s.f.micState !== 'live') deafAt = s.f.micState; });
      if (lie || deafAt || world.closedByPage) {
        fails.push((gated ? 'held: ' : 'runs: ') + evs.slice(2, 8).map(function (x) { return x[1] + '@' + x[0]; }).join(' ') + ' -> ' + (lie || deafAt + ' 5 s after the click') + (world.closedByPage ? ', closed ' + world.closedByPage : ''));
      }
    }
  } finally { fps = FPS; }
  t.diagnostic(fails.length + ' of 200 orders fail' + (fails.length ? ': ' + fails.slice(0, 3).join(' | ') : ''));
  assert.deepEqual(fails, []);
});

// ---- A hidden tab: what the page says comes from when samples arrived, not when someone looked ----

test('hidden tab: the input dies while hidden and the watchdog looks just before the tab returns', async function () {
  const e = await startMic();
  await run(e, 15);
  world.hidden = true;
  await run(e, 15.5);
  act(e, 'dead');        // the last samples arrived at 15.5 s
  await run(e, 18.1 - DT); // the watchdog looks at 18 s
  world.hidden = false;
  let first: AudioFrame | null = null;
  await run(e, 18.1, function (s) { if (!first) first = s.f; });
  assert.ok(first, 'a frame ran');
  const f = first as unknown as AudioFrame;
  assert.ok(!(f.micState === 'live' || f.hasSignal), 'says ' + f.micState + (f.hasSignal ? ' with signal' : '') + ' 2.6 s after the last samples');
});

test('hidden tab: a working input is left alone while no frame runs', async function () {
  const e = await startMic();
  await run(e, 15);
  world.hidden = true;
  mark();
  await run(e, 75);
  world.hidden = false;
  let first: AudioFrame | null = null;
  await run(e, 76, function (s) { if (!first) first = s.f; });
  assert.deepEqual(world.log.map(function (l) { return l.what; }), [], 'no recovery step');
  assert.ok(first && hearing(first), 'hears on return');
});

// ---- The mic is never asked for again in a loop without a gesture ----

interface AskRow {
  name: string;
  gum: 'deny' | 'notfound' | 'hang';
  check: (calls: number[]) => void;
}

const ASKS: AskRow[] = [
  { name: 'denied (or the prompt dismissed)', gum: 'deny', check: function (c) { assert.equal(c.length, 1); } },
  { name: 'the prompt is never answered', gum: 'hang', check: function (c) { assert.equal(c.length, 1); } },
  {
    name: 'no device: it looks again, no faster than every 5 s',
    gum: 'notfound',
    check: function (c) {
      assert.ok(c.length > 1);
      for (let i = 1; i < c.length; i++) assert.ok(c[i] - c[i - 1] >= 5, 'gap ' + (c[i] - c[i - 1]).toFixed(1) + ' s');
    },
  },
];

for (const row of ASKS) {
  test('asking without a gesture: ' + row.name, async function (t) {
    reset();
    world.gum = row.gum;
    const e = new AudioEngine();
    e.start();
    await run(e, 120);
    t.diagnostic(world.gumCalls.length + ' asks in 120 s');
    row.check(world.gumCalls);
    if (row.gum === 'deny') {
      world.gesture = true; e.poke(); world.gesture = false;
      await flush();
      assert.equal(world.gumCalls.length, 2, 'a click asks again');
    }
  });
}

// ---- A frame's published values are written after every adjustment made in that frame ----

test('the drop frame publishes the whole beat it resets to, and the next frame continues from it', async function (t) {
  const g = groove(0.5), b = breakdown();
  const e = await startMic({ gen: function (t) { return t >= 20 && t < 32 ? b(t) : g(t); } });
  const seen: Seen[] = [];
  await run(e, 40, function (s) { seen.push(s); });
  const drops = seen.filter(function (s) { return s.f.onDrop; });
  assert.equal(drops.length, 1, 'one drop');
  const i = seen.indexOf(drops[0]);
  const d = drops[0].f, next = seen[i + 1].f;
  assert.equal(d.beatPos, Math.round(d.beatPos), 'whole beat on the drop frame (got ' + d.beatPos + ')');
  assert.equal(d.beatPhase, 0);
  assert.equal(d.beatIndex, 0);
  assert.equal(d.beatInBar, 0);
  assert.equal(d.barPhase, 0);
  assert.equal(d.beat, 1);
  assert.ok(d.onBeat && d.onBar && d.onPhrase, 'beat, bar and phrase start on the drop');
  const step = next.beatPos - d.beatPos;
  t.diagnostic('drop at ' + drops[0].t.toFixed(2) + ' s: beatPos ' + d.beatPos + ', next ' + next.beatPos.toFixed(3));
  assert.ok(step > 0 && step < 2 * DT * next.bpm / 60, 'next frame continues from it (step ' + step + ')');
});
