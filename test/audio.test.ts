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
];

for (const row of STALLS) {
  test('input stall: ' + row.name, async function (t) {
    const e = await startMic();
    await run(e, 20);
    assert.ok(hearing(e.frame), 'hears the groove before the fault');
    row.fault();
    const T = world.t;
    let staleAt = -1, backAt = -1, minIntensity = 9, breakdownWhileStale = false;
    await run(e, T + 120, function (s) {
      if (staleAt < 0 && !s.f.hasSignal && s.f.micState !== 'live') staleAt = s.t;
      if (staleAt >= 0 && backAt < 0) {
        if (hearing(s.f)) backAt = s.t;
        else {
          if (s.f.breakdown) breakdownWhileStale = true;
          if (s.t - staleAt > 2) minIntensity = Math.min(minIntensity, s.f.intensity);
        }
      }
    });
    t.diagnostic('stale at +' + (staleAt - T).toFixed(2) + ' s, back at +' + (backAt - T).toFixed(2) + ' s, lowest intensity ' + minIntensity.toFixed(2));
    assert.ok(staleAt >= 0, 'says it hears nothing once nothing arrives (it never did in 120 s)');
    assert.ok(staleAt - T <= 1.2, 'says so within about a second (took ' + (staleAt - T).toFixed(2) + ' s)');
    assert.ok(backAt >= 0, 'recovers (it never did in 120 s)');
    assert.ok(backAt - T <= row.recoverBy, 'recovers within ' + row.recoverBy + ' s (took ' + (backAt - T).toFixed(2) + ' s)');
    assert.equal(breakdownWhileStale, false, 'no breakdown while nothing arrives');
    assert.ok(minIntensity >= 0.5, 'the picture stays lively while nothing arrives (intensity fell to ' + minIntensity.toFixed(2) + ')');
    assert.equal(liveStreams(), 1, 'one stream left running');
    assert.equal(openContexts(), 1, 'one context left open');
  });
}

interface ReplaceRow {
  name: string;
  fault: () => void; // at 40 s, during 15..75 s of digital silence (the watchdog re-opens the mic)
}

const REPLACEMENTS: ReplaceRow[] = [
  { name: 'the re-open is refused', fault: function () { world.gum = 'deny'; } },
  { name: 'the re-open finds no device', fault: function () { world.gum = 'notfound'; } },
  { name: 'the new stream arrives but building its graph throws', fault: function () { world.failBuild = true; } },
];

for (const row of REPLACEMENTS) {
  test('replacement that fails while the old track works: ' + row.name, async function (t) {
    const music = groove(0.5);
    const e = await startMic({ gen: function (t) { return t >= 15 && t < 75 ? silence(t) : music(t); } });
    await run(e, 40);
    row.fault();
    // The old track delivers samples the whole time (silent ones, then music): the page says live throughout
    let wrongState = '';
    const watch = function (s: Seen): void { if (s.f.micState !== 'live') wrongState = s.f.micState + ' at ' + s.t.toFixed(1) + ' s'; };
    await run(e, 75, watch);
    assert.ok(world.gumCalls.length >= 2, 'the watchdog did re-open the mic during the silence');
    const callsAtReturn = world.gumCalls.length;
    let back = -1;
    await run(e, 120, function (s) { watch(s); if (back < 0 && hearing(s.f)) back = s.t; });
    t.diagnostic('mic asked at ' + world.gumCalls.map(function (c) { return c.toFixed(0); }).join(', ') + ' s; heard again at +' + (back - 75).toFixed(2) + ' s');
    assert.ok(back >= 0 && back - 75 < 1, 'hears the old track again when the music returns');
    assert.equal(wrongState, '', 'says live while samples arrive');
    if (row.name.indexOf('refused') >= 0) assert.equal(world.gumCalls.length, callsAtReturn, 'a refusal is not asked again without a gesture');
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
