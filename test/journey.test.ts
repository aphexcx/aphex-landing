// The journey: no scene sees a step when the shared distance passes the old 4096-beat wrap, whatever the
// periods it moves in; and the shove on the beat falls on the live beat, whatever phase the scene began at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director, Slot } from '../src/visualizer/director';
import { GLSL_COMMON, Kind, Scene, U, updateShared } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { journey as kitJourney } from '../src/visualizer/scenes/kit';

function scene(name: string, kind: Kind): Scene {
  return { name, kind, scene: null as never, camera: null as never, bloom: 1, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}

function frame(time: number, bpm: number, breakdown: boolean, beatPos?: number): AudioFrame {
  const bp = beatPos === undefined ? time * bpm / 60 : beatPos;
  return {
    time, dt: 0, bpm, beatPos: bp, beatPhase: bp - Math.floor(bp), beatIndex: Math.floor(bp), beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 1, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false, onFalseReturn: false,
  };
}

const BPM = 170, DT = 0.1;
const STEP = DT * BPM / 60; // travel a frame at full intensity
/** The most the plain story lets a show travel, against its usual pace with the kick in (plain.ts, TOP_PACE). */
const TOP = 2.2;

/** Drives a director far past 4096 beats of travel; calls back with every slot's travel on every frame. */
function drive(d: Director, seconds: number, breakdownAt: (t: number) => boolean, each: (s: Slot, travel: number) => void): void {
  for (let t = DT; t < seconds; t += DT) {
    const a = frame(t, BPM, breakdownAt(t));
    a.dt = DT;
    a.onPhrase = Math.floor(t * BPM / 60 / 16) !== Math.floor((t - DT) * BPM / 60 / 16);
    a.onBar = Math.floor(t * BPM / 60 / 4) !== Math.floor((t - DT) * BPM / 60 / 4); // the director moves on bar lines
    d.update(a);
    each(d.cur, d.cur.frame.travel);
    if (d.prev) each(d.prev, d.prev.frame.travel);
  }
}

const PAST_WRAP = 4096 / (BPM / 60) + 120; // seconds: the old wrap, and two minutes more

// What moves with the travel, in beats of travel per period (Infinity: never repeats), as far as known
const PERIODS: Array<[string, number]> = [
  ['Machine: its 30-ring tunnel (2 units a ring, 1 unit a beat)', 60],
  ['Chamber: its 26 rings (2.6 a ring, 1.3 a beat)', 52],
  ['Logo Tunnel: a ring every 2 beats', 2],
  ['Logo Tunnel: the rings\' colours (0.13 of the palette a ring)', 200],
  ['Zoom Through: each layer\'s turn (sin of its index: never repeats)', Infinity],
  ['Horizon: its wave (a sixth of half the travel)', 12],
  ['Letters: its floor grid', 4],
  ['Galaxy: its loop', 64],
  ['Galaxy: its camera\'s turn (1.5 a loop)', 64 / 1.5],
  ['Galaxy: its camera\'s sway (sin of 3.1 a loop)', 64 * 2 * Math.PI / 3.1],
  ['Galaxy: its logos\' circle (0.03 rad a beat)', 2 * Math.PI / 0.03],
  ['Black Hole (new): 16 orbits in 4096 beats', 256],
  ['Solines (new): its drifting lights (0.004 of 1.5 a beat)', 1.5 / 0.004],
  ['Cyber Fuji (new): its stars (a scroll that never repeats)', Infinity],
];

function step(prev: number, next: number, period: number): number {
  if (!isFinite(period)) return next - prev;
  let d = ((next - prev) % period + period) % period;
  if (d > period / 2) d -= period;
  return d;
}

test('journey: a scene that plays across the old wrap sees no step, in any of its periods', function (t) {
  // a show with its own story: the page leaves its pace alone (the plain story's is the next test's)
  const s = [scene('locked', 'peak'), scene('other', 'break')];
  s[0].story = { drop: 'own' };
  const d = new Director(s, 0);
  d.lock(s[0], true); // as ?scene= does: it plays for as long as the run
  const trace: number[] = [];
  drive(d, PAST_WRAP, function () { return false; }, function (slot, tr) { if (slot.scene === s[0]) trace.push(tr); });
  assert.ok(trace[trace.length - 1] > 4096 + 100, 'the run went past the old wrap');
  for (const [name, period] of PERIODS) {
    let worst = 0;
    for (let i = 1; i < trace.length; i++) worst = Math.max(worst, Math.abs(step(trace[i - 1], trace[i], period) - STEP));
    const old = isFinite(period) ? step(0, 4096, period) : 4096;
    t.diagnostic(name + ': worst step off by ' + worst.toExponential(1) + ' beats (the old wrap: ' + (Math.abs(old) < 1e-9 ? 'none' : 'a jump of ' + old.toFixed(2)) + ')');
    assert.ok(worst < 1e-6, name + ': a step of ' + worst);
  }
});

test('journey: scenes switching and crossfading across the old wrap: no slot ever steps', function () {
  const s = [scene('p1', 'peak'), scene('p2', 'peak'), scene('b1', 'break'), scene('b2', 'break'), scene('both', 'both')];
  const d = new Director(s, 0);
  const last = new Map<Slot, number>();
  let checked = 0, slots = 0;
  // a breakdown of 20 s every 70 s, and a key every 60 s: scenes change, and crossfade, all the way through
  let keys = 0;
  drive(d, PAST_WRAP, function (t) { if (t > 60 * (keys + 1)) { keys++; d.jump(1, frame(t, BPM, false)); } return t % 70 > 50; }, function (slot, tr) {
    const was = last.get(slot);
    if (was === undefined) {
      slots++;
      assert.ok(tr >= 0 && tr < 4096 + TOP * STEP, 'a scene enters with its travel under 4096: ' + tr);
    } else {
      const dt = tr - was;
      assert.ok(dt >= 0 && dt <= TOP * STEP + 1e-9, 'a slot stepped by ' + dt);
      checked++;
    }
    last.set(slot, tr);
  });
  assert.ok(slots > 20 && checked > 10000, slots + ' slots, ' + checked + ' frames');
});

// ---- the shove ----

/**
 * The shader's journey(), run as written in GLSL_COMMON: its body is plain arithmetic, so it is evaluated
 * here on the uniforms updateShared() set (a function it does not know makes the test fail, not pass).
 */
function shaderJourney(): number {
  const m = /float journey\(\) \{([\s\S]*?)\n\}/.exec(GLSL_COMMON);
  assert.ok(m, 'journey() in GLSL_COMMON');
  const body = (m as RegExpExecArray)[1].replace(/\bfloat\s+/g, 'let ');
  const clamp = function (x: number, a: number, b: number): number { return Math.min(b, Math.max(a, x)); };
  const fract = function (x: number): number { return x - Math.floor(x); };
  const run = new Function('uPhase', 'uBeats', 'uTravel', 'uInt', 'pow', 'clamp', 'fract', body);
  return run(U.uPhase.value, U.uBeats.value, U.uTravel.value, U.uInt.value, Math.pow, clamp, fract) as number;
}

for (const entry of [0, 0.25, 0.5, 0.73, 0.98]) {
  test('journey: the shove peaks on the live beat for a scene that began ' + entry + ' of a beat after one', function () {
    const s = [scene('a', 'break'), scene('b', 'peak')];
    const d = new Director(s, 0);
    const bpm = 128, beatSec = 60 / bpm;
    const t0 = (8 + entry) * beatSec; // the scene begins here
    d.update(Object.assign(frame(t0 - 0.001, bpm, false), { dt: 0.001 }));
    d.jump(s[0] === d.cur.scene ? s[1] : s[0], frame(t0, bpm, false));
    // 1 ms frames for four beats; the shove's speed peaks where its phase starts again
    const ms = 0.001;
    for (const which of ['shader', 'kit'] as const) {
      let prevPos = NaN, prevV = NaN, rising = false, peak = 0;
      const peaks: number[] = [];
      for (let t = t0; t < t0 + 4 * beatSec; t += ms) {
        const a = Object.assign(frame(t, bpm, false), { dt: ms });
        d.update(a);
        updateShared(d.cur.frame);
        const pos = which === 'shader' ? shaderJourney() - U.uTravel.value : kitJourney(d.cur.frame) - d.cur.frame.travel;
        peak = Math.max(peak, pos);
        if (!isNaN(prevPos)) {
          const v = pos - prevPos;
          if (!isNaN(prevV)) {
            if (v < prevV && rising) peaks.push(t - ms); // the speed turned down: its peak was the frame before
            rising = v > prevV;
          }
          prevV = v;
        }
        prevPos = pos;
      }
      assert.ok(peak > 0.3, which + ': a shove of ' + peak.toFixed(2) + ' (none, or too small)');
      assert.ok(peaks.length >= 3, which + ': ' + peaks.length + ' shoves');
      for (const p of peaks) {
        const off = p / beatSec - Math.round(p / beatSec);
        assert.ok(Math.abs(off * beatSec) < 0.003, which + ': a shove ' + (off * beatSec * 1000).toFixed(0) + ' ms off the beat');
      }
    }
  });
}
