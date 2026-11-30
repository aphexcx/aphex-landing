// Chillwave Planet: the class "a wrapped phase or a restarting effect must not make the picture jump".
// One row per phase that the scene's onFrame wraps (each reader of it must repeat a whole number of times
// over the wrap), and one row per effect that restarts on the beat clock (it must be invisible as it restarts).
// The numbers come from the scene file, the same ones its GLSL is built from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as C from '../src/visualizer/scenes/chillwave-planet';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { ShadertoyScene } from '../src/visualizer/scenes/shadertoy-kit';
import { plan } from '../src/visualizer/transitions';

const TAU = Math.PI * 2;
function whole(x: number): boolean { return Math.abs(x - Math.round(x)) < 1e-6; }
function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// A wrap of `wrap` moves the reader's input by wrap * scale; the reader repeats every `period`.
// The planet's noise texture repeats every 1.0, at every fbm octave (each octave reads FBM_LAC times finer).
const WRAPS: Array<{ name: string; wrap: number; scale: number; period: number }> = [];
for (let k = 0; k < 4; k++) {
  const oct = Math.pow(C.FBM_LAC, k);
  WRAPS.push({ name: 'planet spin -> surface noise, octave ' + k, wrap: C.SPIN_WRAP, scale: C.PLANET_LON * oct, period: 1 });
  WRAPS.push({ name: 'planet spin -> warp noise, octave ' + k, wrap: C.SPIN_WRAP, scale: C.PLANET_LON * C.WARP_SCALE * oct, period: 1 });
}
C.RAY_FREQS.forEach(function (f) {
  WRAPS.push({ name: 'ray turn -> fan of ' + f, wrap: C.TURN_WRAP, scale: f, period: TAU });
});
WRAPS.push({ name: 'scan lines on the logo', wrap: C.SCAN_WRAP, scale: 1 / C.SCAN_WRAP, period: 1 });

for (const r of WRAPS) {
  test('wrap is seamless: ' + r.name, function () {
    const turns = r.wrap * r.scale / r.period;
    assert.ok(whole(turns), r.name + ': the wrap moves the reader by ' + turns.toFixed(6) + ' periods, not a whole number');
  });
}

// How visible each restarting effect is at the instant it restarts (0 = not at all).
// The sheen is the line x + SHEEN_SLOPE * y = sweep over the logo (x -1..1, y -0.2..0.2), falling off as
// exp(-distance * SHEEN_SHARP); the shooting star fades in over STAR_FADE_IN of its flight and out as (1 - flight).
const reach = 1 + C.SHEEN_SLOPE * 0.2;
function sheenAt(sweep: number): number {
  const dist = Math.max(0, Math.abs(sweep) - reach);
  return Math.exp(-dist * C.SHEEN_SHARP);
}
function starAt(flight: number): number {
  const fadeIn = C.STAR_FADE_IN > 0 ? smoothstep(0, C.STAR_FADE_IN, flight) : 1;
  return fadeIn * (1 - flight);
}
const RESTARTS: Array<{ name: string; visible: number }> = [
  { name: 'logo sheen as a bar starts', visible: sheenAt(C.SHEEN_FROM) },
  { name: 'shooting star as a phrase starts', visible: starAt(0) },
  { name: 'shooting star as its flight ends', visible: starAt(1) },
];

for (const r of RESTARTS) {
  test('restart is invisible: ' + r.name, function () {
    assert.ok(r.visible < 0.01, r.name + ': ' + r.visible.toFixed(4) + ' of full brightness on the restart frame');
  });
}

// The same class in space: a pattern read across the sky's azimuth cut (behind the camera, seen in the logo's
// mirror face) must repeat across it; a per-cell or per-box glow must be gone before its cell or box ends.
const SEAMS: Array<{ name: string; wrap: number; scale: number; period: number }> = [
  { name: 'sky azimuth cut -> stars', wrap: C.ENV_CUT, scale: C.STAR_SCALE, period: 1 },
  { name: 'sky azimuth cut -> twinkle', wrap: C.ENV_CUT, scale: C.TWINKLE_SCALE, period: 1 },
];
for (const r of SEAMS) {
  test('seam is invisible: ' + r.name, function () {
    const turns = r.wrap * r.scale / r.period;
    assert.ok(whole(turns), r.name + ': the cut moves the reader by ' + turns.toFixed(6) + ' periods, not a whole number');
  });
}
// A fade of width w (0 = a hard cut) leaves this much of the glow at the border itself.
function atBorder(w: number): number { return w > 0 ? smoothstep(0, w, 0) : 1; }
const EDGES: Array<{ name: string; visible: number }> = [
  { name: 'a firefly at its cell border', visible: atBorder(C.MOTE_EDGE) },
  { name: 'a firefly at the top or bottom of its layer', visible: atBorder(C.MOTE_FADE_H) },
  { name: 'the logo halo where the logo texture ends', visible: atBorder(C.HALO_EDGE) },
];
for (const r of EDGES) {
  test('edge is invisible: ' + r.name, function () {
    assert.ok(r.visible < 0.01, r.name + ': ' + r.visible.toFixed(4) + ' of the glow is cut off there');
  });
}

// ---- Its own exit and entrance (transitions-interface.md): night falls on the plain, the planet rises ----
// Everything the move draws is the scene's two night uniforms (uNight, uNightHz), each a pure function of the
// frame's exit / arrive. The tests play the scene's own onFrame (the kit's update also needs a GPU) on a music clock
// with kicks, bars and phrases, so all of its state (camera glide, kick wave, light, palette) runs as on the page.

type Change = Partial<Frame>;
function sceneOf(): ShadertoyScene { return C.chillwavePlanet(); }
function play(s: ShadertoyScene, f: Frame): void {
  (s as unknown as { desc: { onFrame(f: Frame, s: ShadertoyScene): void } }).desc.onFrame(f, s);
}
function numbers(v: unknown): number[] {
  if (typeof v === 'number') return [v];
  if (v && typeof (v as { toArray?: unknown }).toArray === 'function') return (v as { toArray(): number[] }).toArray();
  throw new Error('a uniform that is not a number or vector: ' + String(v));
}
/** Every uniform the scene owns, as numbers. */
function uniforms(s: ShadertoyScene): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(s.uniforms)) out[k] = numbers(s.uniforms[k].value);
  return out;
}
const NIGHT_KEYS = ['uNight', 'uNightHz'];
function night(u: Record<string, number[]>): { uNight: number[]; uNightHz: number[] } { return { uNight: u.uNight, uNightHz: u.uNightHz }; }
function others(u: Record<string, number[]>): Record<string, number[]> {
  const o: Record<string, number[]> = {};
  for (const k of Object.keys(u)) if (NIGHT_KEYS.indexOf(k) < 0) o[k] = u[k];
  return o;
}
// the night uniforms while the show simply plays, and at full night (an entrance's start, an exit's end)
const HOME = { uNight: [0, 0, -C.GRID_EDGE, 0], uNightHz: [0] };
const FULL_NIGHT = { uNight: [C.NIGHT_SINK, 1, C.GRID_FAR + C.GRID_EDGE, 1], uNightHz: [1] };

function audio(over: Record<string, unknown>): Frame['audio'] {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 128, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0.6, mid: 0.5, high: 0.4, level: 0.5, intensity: 0.9, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
/** The music's clock at `beat` (bpm), with a kick on every beat, bars and phrases, as the page's audio frame has it. */
function clock(bpm: number, beat: number, dt: number): Frame['audio'] {
  const bps = bpm / 60, bi = Math.floor(beat), ph = beat - bi;
  const crossed = dt > 0 && Math.floor(beat - dt * bps) !== bi;
  return audio({ time: beat / bps, dt: dt, bpm: bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4,
    barPhase: ((bi % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 8),
    onBeat: crossed, onKick: crossed, onBar: crossed && bi % 4 === 0, onPhrase: crossed && bi % 16 === 0 });
}
/** A frame of the show `beat` beats into a groove at `bpm`, with the change fields given (a new phrase each 16). */
function at(bpm: number, beat: number, dt: number, change: Change): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt), t: beat * 60 / bpm, beats: beat, travel: beat, dt: dt,
    colors: { a: new THREE.Color(1, 0.9, 0.75), b: new THREE.Color(1, 0.35, 0), c: new THREE.Color(0.6, 0, 0.05) },
    variant: Math.floor(beat / 16) }, AT_REST, change) as Frame;
}

test('Chillwave Planet declares its own night: the planet rises at a breakdown, on a return and at a phrase; night falls when the kick is back or the phrase moves on', function () {
  const s: Scene = sceneOf();
  assert.deepEqual(s.moves, {
    arrive: { break: { own: 16, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 4, under: 'fade' } },
  });
  // and the engine plays them: the rise at a breakdown whole (a peak show's 8-beat exit and a fade before it fit
  // in 32), the night under the next show's light when the kick is back
  const peak: Scene = Object.assign(sceneOf(), { moves: { exit: { break: { own: 8, under: 'fade' } } } });
  const rise = plan('break', peak, s, function () { return 0.3; }, null);
  assert.ok(rise.inOwn && rise.into === 16 && rise.out === 8 && rise.style === 'fade', JSON.stringify(rise));
  const fall = plan('return', s, sceneOf(), function () { return 0.3; }, null);
  assert.ok(fall.outOwn && fall.style === 'fade', JSON.stringify(fall)); // the arriving show's word wins (its own 'fade')
  const fallToPeak = plan('return', s, peak, function () { return 0.3; }, null);
  assert.ok(fallToPeak.outOwn && fallToPeak.out === 3 && fallToPeak.style === 'add', JSON.stringify(fallToPeak));
});

// Every way a frame says 'no own move of mine now': every uniform is exactly that of the show simply playing.
const RESTS: Array<[string, Change]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Change],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'drop', own: false, moveBeats: 1 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'manual', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'return', own: true, moveBeats: 3 }],
  ['its own breakdown entrance at its last frame (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 16 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
  ['its own phrase entrance at its last frame (arrive 1)', { arrive: 1, moment: 'phrase', own: true, moveBeats: 4 }],
  ['a broken frame (exit and arrive NaN, own)', { exit: NaN, arrive: NaN, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Chillwave Planet at rest, ' + name + ': exactly its usual uniforms', function () {
    const a = sceneOf(), b = sceneOf();
    for (let i = 0; i < 6; i++) {
      play(a, at(128, 20 + i / 30, 1 / 60, {}));
      play(b, at(128, 20 + i / 30, 1 / 60, change));
      assert.deepEqual(uniforms(b), uniforms(a), 'frame ' + i);
    }
    assert.deepEqual(night(uniforms(a)), HOME);
  });
}

test('Chillwave Planet at the start of its own entrance and the end of its own exit: full night', function () {
  const rows: Change[] = [
    { arrive: 0, moment: 'break', own: true, moveBeats: 16 },
    { arrive: 0, moment: 'return', own: true, moveBeats: 3 },
    { exit: 1, moment: 'return', own: true, moveBeats: 3 },
    { exit: 1, moment: 'phrase', own: true, moveBeats: 4 },
  ];
  for (const c of rows) {
    const s = sceneOf();
    play(s, at(128, 20, 1 / 60, c));
    assert.deepEqual(night(uniforms(s)), FULL_NIGHT, JSON.stringify(c));
  }
});

// A change that runs back (a breakdown called off, a return called off) leaves the show exactly where it would
// have been had it never moved. The move keeps no state: every other uniform is the twin's on every frame, the
// night uniforms on the way back are those of the same value on the way out, and once home all are the twin's.
const RUN_BACK: Array<[string, (v: number) => Change, number]> = [
  ['its exit when the kick is back, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.6],
  ['its exit at a phrase, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 4 }; }, 0.6],
  ['its entrance at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 16 }; }, 0.4],
  ['its entrance on a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4],
  ['its entrance at a phrase, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'phrase', own: true, moveBeats: 4 }; }, 0.4],
];
for (const [name, change, peak] of RUN_BACK) {
  test('Chillwave Planet runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = sceneOf(), moved = sceneOf();
    const N = 60;
    const out: string[] = [];
    let differed = false;
    for (let i = 0; i <= 2 * N + 30; i++) {
      const beat = 20 + i * (128 / 60) / 60;
      // to the peak over N frames, back over N, then 30 frames at rest (an entrance run back is not shown; drawn
      // again later it simply plays)
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      const c = entrance && i > 2 * N ? {} : change(v);
      play(still, at(128, beat, 1 / 60, {}));
      play(moved, at(128, beat, 1 / 60, c));
      const um = uniforms(moved), us = uniforms(still);
      assert.deepEqual(others(um), others(us), 'frame ' + i + ': the move touched the show\'s own state');
      const n = JSON.stringify(night(um));
      if (i <= N) out[i] = n;
      else if (i <= 2 * N) assert.equal(n, out[2 * N - i], 'frame ' + i + ': not the way it came');
      if (i > 0 && i < 2 * N && n !== JSON.stringify(night(us))) differed = true;
      if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(um, us, 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: every uniform finite, the night's
// values in their bounds, the planet moving one way only, no value stepping more than a quarter of its range in a
// frame (the soft grid front in its own width), and the move's end exactly the show's usual uniforms.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'entrance at a breakdown', moment: 'break', side: 'arrive', beats: 16 },
  { name: 'entrance on a return', moment: 'return', side: 'arrive', beats: 3 },
  { name: 'entrance at a phrase', moment: 'phrase', side: 'arrive', beats: 4 },
  { name: 'exit when the kick is back', moment: 'return', side: 'exit', beats: 3 },
  // beside an arriving show's own 3-beat entrance and a 1-beat add, the return's 4 beats squeeze it to 12/7
  { name: 'exit when the kick is back, squeezed', moment: 'return', side: 'exit', beats: 12 / 7 },
  { name: 'exit at a phrase', moment: 'phrase', side: 'exit', beats: 4 },
];
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Chillwave Planet, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, no pop, ends at home', function () {
      const s = sceneOf(), ref = sceneOf();
      const spb = 60 / bpm;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      const stall = Math.floor(frames / 3);
      let beat = 16, step = 0, worst = 0, worstAt = '';
      let last: number[] | null = null;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === stall ? 0.4 : 1 / 60;
        beat += dt / spb;
        step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        const change: Change = done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        play(s, at(bpm, beat, dt, change));
        play(ref, at(bpm, beat, dt, {}));
        const u = uniforms(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (x) { return !Number.isFinite(x); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const [sink, sky, front, eq] = u.uNight;
        const hz = u.uNightHz[0];
        assert.ok(sink >= 0 && sink <= C.NIGHT_SINK && sky >= 0 && sky <= 1 && eq >= 0 && eq <= 1 && hz >= 0 && hz <= 1, 'uNight ' + u.uNight + ' ' + hz);
        assert.ok(front >= -C.GRID_EDGE && front <= C.GRID_FAR + C.GRID_EDGE, 'front ' + front);
        // shares of each value's range (the front in its soft edge's width: how much a point of the grid changes)
        const now = [sink / C.NIGHT_SINK, sky, front / C.GRID_EDGE, eq, hz];
        if (last && i !== stall && !(m.side === 'exit' && done)) {
          for (let j = 0; j < now.length; j++) {
            const d = now[j] - last[j];
            if (Math.abs(d) > worst) { worst = Math.abs(d); worstAt = 'value ' + j + ' at frame ' + i; }
            // the planet only rises in an entrance and only sets in an exit (its drawn place never steps back)
            if (j === 0) assert.ok(m.side === 'exit' ? d >= 0 : d <= 0, 'the planet went the wrong way at frame ' + i);
          }
        }
        last = now;
        if (done) assert.deepEqual(u, uniforms(ref), 'at home after the move, frame ' + i);
      }
      assert.ok(worst <= 0.25, 'a value stepped ' + worst.toFixed(3) + ' of its range in one frame (' + worstAt + ')');
      assert.ok(worst > 0, 'the move showed at all');
    });
  }
}
