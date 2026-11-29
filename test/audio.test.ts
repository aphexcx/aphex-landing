// The live visualizer's microphone engine, driven by fake Web Audio on one clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { breakdown, FakeContext, flush, Gen, groove, install, reset, world } from './fakes';
import { AudioEngine, AudioFrame } from '../src/visualizer/audio';

install();

const FPS = 60;
const DT = 1 / FPS;
const silence: Gen = function () { return [0, 0, 0]; };

interface Seen { t: number; f: AudioFrame }

/** Render frames up to `until` seconds (world clock), with the page's 3 s watchdog unless `noWatchdog`. */
async function run(e: AudioEngine, until: number, each?: (s: Seen) => void, noWatchdog?: boolean): Promise<void> {
  let n = Math.round(world.t * FPS);
  const end = Math.round(until * FPS);
  while (n < end) {
    const prev = world.t;
    n++;
    world.t = n / FPS;
    world.contexts.forEach(function (c) { c.advance(); });
    const f = e.update(world.t, DT);
    if (each) each({ t: world.t, f: Object.assign({}, f) });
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
    name: 'the context stops delivering anything while it says running and the track stays live',
    fault: function () { world.contexts.forEach(function (c) { c.dead = true; }); },
    recoverBy: 12,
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
