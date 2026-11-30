// Liquid Metal: everything that moves on the beat follows the MUSIC's beat clock, never the scene's own count.
// A scene comes on between two beats nearly always; a pulse timed by its own count would land beside the kick.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { ShadertoyDesc, ShadertoyScene } from '../src/visualizer/scenes/shadertoy-kit';
import { POUR_FULL, liquidMetal, pourEdge, pourFront, seenReach } from '../src/visualizer/scenes/liquid-metal';

function audio(o: Partial<AudioFrame> = {}): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 1, dropFlash: 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, o) as AudioFrame;
}

/** A frame of the live beat `a`, for a scene that came on `sceneBeats` beats ago (its own count). */
function frame(a: AudioFrame, sceneBeats: number): Frame {
  const sec = sceneBeats * 60 / a.bpm;
  return {
    audio: a, t: sec, beats: sceneBeats, travel: 100 + sceneBeats, dt: 1 / 60,
    colors: { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.5, 0.5), c: new THREE.Color(0.1, 0.1, 0.1) }, variant: 0,
  };
}

function onFrame(s: ShadertoyScene): (f: Frame, s: ShadertoyScene) => void {
  return (s as unknown as { desc: ShadertoyDesc }).desc.onFrame as (f: Frame, s: ShadertoyScene) => void;
}

// What the scene drives from the beat (deterministic on a frame; the random splash spot is not compared)
const BEAT_UNIFORMS = ['lmFlow', 'lmSweep', 'lmLift', 'lmThump'];
const shove = function (fb: number): number { return 1 - Math.pow(1 - fb, 3) - fb; };

test('beat uniforms follow the live beat, whatever beat the scene came on at', function () {
  const lives: AudioFrame[] = [
    audio({ beatPhase: 0.25, barPhase: 0.3125, beat: Math.exp(-1.25), beatInBar: 1 }),
    audio({ beatPhase: 0, barPhase: 0, beat: 1, kick: 1, onBeat: true, onKick: true, onBar: true }),
    audio({ beatPhase: 0.7, barPhase: 0.925, beat: Math.exp(-3.5), beatInBar: 3, intensity: 0.2, breakdown: true }),
  ];
  lives.forEach(function (live) {
    const seen: string[] = [];
    [0, 0.4, 2.7, 13.55].forEach(function (cameOnAgo) {
      const s = liquidMetal();
      onFrame(s)(frame(live, cameOnAgo), s);
      seen.push(JSON.stringify(BEAT_UNIFORMS.map(function (n) { return s.uniforms[n].value; })));
      assert.ok(Math.abs(s.uniforms.lmFlow.value - shove(live.beatPhase) * Math.min(1, live.intensity)) < 1e-9,
        'on entry the stream is the shove at the music\'s beat phase');
    });
    assert.deepEqual(seen, seen.map(function () { return seen[0]; }), 'same live beat, same beat uniforms: ' + seen.join(' | '));
  });
});

// The stream as drawn, over 12 s of a set: never back, and forward over every beat. The travel advances as the
// director's (dt * bpm/60 * min(1, .12 + .9 * intensity)); the beat clock wraps on its own; cases: tempos, levels,
// a level that falls mid-beat (into a breakdown) and the drop's phase reset to 0 mid-beat.
test('the metal\'s stream, as drawn, never runs backwards and moves on every beat', function () {
  interface Case { name: string; bpm: number; level: (sec: number) => number; resetAt?: number }
  const cases: Case[] = [
    { name: '126 bpm, full', bpm: 126, level: function () { return 1; } },
    { name: '140 bpm, full', bpm: 140, level: function () { return 1; } },
    { name: '140 bpm, no music (0.65)', bpm: 140, level: function () { return 0.65; } },
    { name: '126 bpm, 0.3', bpm: 126, level: function () { return 0.3; } },
    { name: '132 bpm, falls mid-beat', bpm: 132, level: function (sec) { return sec < 4.1 ? 1 : 0.15; } },
    { name: '126 bpm, drop resets the phase', bpm: 126, level: function () { return 1; }, resetAt: 6.2 },
  ];
  cases.forEach(function (c) {
    const s = liquidMetal();
    const dt = 1 / 60;
    let travel = 7.3, beatPos = 0.37, prev = -1, beatStart = -1;
    let minGain = Infinity;
    for (let i = 0; i < 720; i++) {
      const sec = i * dt, level = c.level(sec);
      travel += dt * c.bpm / 60 * Math.min(1, 0.12 + 0.9 * level);
      const before = beatPos;
      beatPos += dt * c.bpm / 60;
      if (c.resetAt !== undefined && Math.abs(sec - c.resetAt) < dt / 2) beatPos = Math.ceil(beatPos);
      const onBeat = Math.floor(beatPos) !== Math.floor(before);
      const a = audio({ time: sec, bpm: c.bpm, beatPos, beatPhase: beatPos - Math.floor(beatPos), onBeat, intensity: level });
      const f: Frame = Object.assign(frame(a, sec * c.bpm / 60), { t: sec, travel, dt });
      onFrame(s)(f, s);
      const v = s.uniforms.lmFlow.value as number;
      assert.ok(v >= prev, c.name + ': ran backwards at ' + sec.toFixed(3) + ' s (' + prev + ' to ' + v + ')');
      if (onBeat) { if (beatStart >= 0) minGain = Math.min(minGain, v - beatStart); beatStart = v; }
      prev = v;
    }
    assert.ok(minGain > 0.05, c.name + ': a beat passed with the stream at a standstill (gain ' + minGain + ')');
  });
});

test('no pass reads the scene\'s own beat count (aphexBeats, or aphexJourney, which is built on it)', function () {
  const own = /aphexBeats|aphexJourney/g;
  const header = new ShadertoyScene({ name: 'Bare', kind: 'both', bloom: 0, passes: [{ id: 'image', glsl: 'void mainImage(out vec4 c, in vec2 f) { c = vec4(0.0); }' }] });
  const base = (header.passes[0].material.fragmentShader.match(own) || []).length;
  liquidMetal().passes.forEach(function (p) {
    const n = (p.material.fragmentShader.match(own) || []).length;
    assert.equal(n, base, 'pass ' + p.id + ' reads the scene\'s own beat count ' + (n - base) + ' time(s)');
  });
});

// ---- The pool's forcing (round 2 of the gate) ----
// Every push into the ripple buffer is a term the scene sets frame by frame (the kick's splash, the drips, the
// letters' thump), so how long each stays on is visible here; the bead landings are one-frame events in Buffer A.

/** How often a pass's own code (not the kit's header) matches re: the count in the pass minus a bare kit pass's. */
function ownCount(s: ShadertoyScene, id: string, re: RegExp): number {
  const bare = new ShadertoyScene({ name: 'Bare', kind: 'both', bloom: 0, passes: [
    { id: 'A', glsl: 'void mainImage(out vec4 c, in vec2 f) { c = vec4(0.0); }' },
    { id: 'image', glsl: 'void mainImage(out vec4 c, in vec2 f) { c = vec4(0.0); }' },
  ] });
  const src = function (k: ShadertoyScene): string { return k.passes.filter(function (p) { return p.id === id; })[0].material.fragmentShader; };
  return (src(s).match(re) || []).length - (src(bare).match(re) || []).length;
}

/** The buffer's ripple scheme on a CPU grid (h' = half the four neighbours' sum - last h, times DAMP), forced at its
 *  centre frame by frame: by a spot (sigma2 in texels^2) or by a ring 9 texels off a wall (the letters' thump).
 *  Returns the deepest h. */
function poolPeak(seq: number[], sigma2: number, ring = false): number {
  const size = 161, steps = 240, m = size >> 1, DAMP = 0.992;
  let a = new Float32Array(size * size), b = new Float32Array(size * size), c = new Float32Array(size * size);
  let lo = 0;
  for (let s = 0; s < steps; s++) {
    const amp = seq[s] || 0;
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        let h = ((a[i + 1] + a[i - 1] + a[i + size] + a[i - size]) * 0.5 - b[i]) * DAMP;
        if (amp) {
          if (ring) { const u = (x - m) / 9 - 1; h -= amp * Math.exp(-u * u); } else { const dx = x - m, dy = y - m; h -= amp * Math.exp(-(dx * dx + dy * dy) / sigma2); }
        }
        if (ring && x < m) h = 0;
        c[i] = h;
        if (h < lo) lo = h;
      }
    }
    const t = b; b = a; a = c; c = t;
  }
  return lo;
}
const BR = 6 * 300 / 450; // the brush in texels, as Buffer A works it out (BRUSH x texels per pool unit / 450)

interface Run { forcing: { [name: string]: number[] }; spots: number[][]; variants: Set<number> }

/** 300 s of a set at 60 frames a second through the scene's frame hook: the demo's arrangement (64 beats with the
 *  kick, 32 without, the drop) when kicks, else the page with no music in (intensity 0.65, no kick). */
function play(kicks: boolean): Run {
  const s = liquidMetal();
  const run: Run = { forcing: { lmSplashNow: [], lmDrip: [], lmThump: [] }, spots: [], variants: new Set<number>() };
  const dt = 1 / 60, bpm = 126;
  let beatPos = 0, travel = 0, kick = 0, variant = 0, wasBreak = false;
  for (let i = 0; i < 300 * 60; i++) {
    const before = beatPos;
    beatPos += dt * bpm / 60;
    const beatInt = Math.floor(beatPos), onBeat = beatInt !== Math.floor(before);
    const inCycle = ((beatInt % 96) + 96) % 96;
    const breakdown = kicks && inCycle >= 64;
    const level = !kicks ? 0.65 : breakdown ? 0.15 : 1;
    const onKick = kicks && onBeat && !breakdown;
    const onDrop = kicks && onBeat && wasBreak && !breakdown;
    wasBreak = breakdown;
    kick = onKick ? 1 : kick * Math.exp(-dt * 9);
    const onPhrase = onBeat && beatInt % 16 === 0;
    if (onPhrase) variant++;
    run.variants.add(breakdown ? -1 : variant % 4);
    travel += dt * bpm / 60 * Math.min(1, 0.12 + 0.9 * level);
    const a = audio({
      time: i * dt, bpm, beatPos, beatPhase: beatPos - beatInt, beatIndex: beatInt, beatInBar: beatInt % 4,
      barPhase: ((beatInt % 4) + beatPos - beatInt) / 4, beat: Math.exp(-(beatPos - beatInt) * 5), kick, intensity: level,
      breakdown, onBeat, onKick, onBar: onBeat && beatInt % 4 === 0, onPhrase, onDrop, dropFlash: onDrop ? 1 : 0,
    });
    const f: Frame = Object.assign(frame(a, beatPos), { t: i * dt, travel, dt, variant });
    onFrame(s)(f, s);
    Object.keys(run.forcing).forEach(function (n) { run.forcing[n].push(s.uniforms[n].value as number); });
    if (onKick) run.spots.push([(s.uniforms.lmSplash.value as THREE.Vector4).x, (s.uniforms.lmSplash.value as THREE.Vector4).y]);
    if ((s.uniforms.lmDrip.value as number) > 0) run.spots.push([(s.uniforms.lmDripAt.value as THREE.Vector2).x, (s.uniforms.lmDripAt.value as THREE.Vector2).y]);
  }
  return run;
}

/** The runs of frames a term is on: each run's sequence of strengths. */
function events(seq: number[]): number[][] {
  const out: number[][] = [];
  let cur: number[] | null = null;
  seq.forEach(function (v) {
    if (v > 0) { if (!cur) { cur = []; out.push(cur); } cur.push(v); } else cur = null;
  });
  return out;
}

test('the pool\'s forcing: no term stays on longer than meant, no push drives the pool past its bound (300 s, with and without kicks, every look)', function (t) {
  const kickPeak = poolPeak(events(play(true).forcing.lmSplashNow)[0], BR * BR * 1.5);
  assert.ok(kickPeak < -1 && kickPeak > -3, 'a full kick splash reaches ' + kickPeak);
  // term: [longest it may stay on, in frames; the gaussian's width (0 = the ring); the bound, in full kick splashes]
  const TERMS: { [name: string]: [number, number, number] } = {
    lmSplashNow: [5, BR * BR * 1.5, 1.01],
    lmDrip: [1, BR * BR * 1.2, 2.5],
    lmThump: [1, 0, 2.5],
  };
  [true, false].forEach(function (kicks) {
    const run = play(kicks);
    if (kicks) assert.deepEqual(Array.from(run.variants).sort(), [-1, 0, 1, 2, 3], 'every look and the breakdown visited');
    Object.keys(TERMS).forEach(function (n) {
      const ev = events(run.forcing[n]);
      const seen: { [key: string]: boolean } = {};
      let longest = 0, deepest = 0;
      ev.forEach(function (e) {
        assert.ok(e.length <= TERMS[n][0], n + ' stayed on ' + e.length + ' frames (meant at most ' + TERMS[n][0] + ')' + (kicks ? '' : ' without music'));
        const key = e.map(function (v) { return v.toFixed(3); }).join(',');
        if (seen[key]) return;
        seen[key] = true;
        const drop = n === 'lmThump' && e[0] > 0.9; // the drop's thump: the show's biggest push, once a drop
        const bound = (drop ? 5 : TERMS[n][2]) * kickPeak;
        const p = poolPeak(e, TERMS[n][1], TERMS[n][1] === 0);
        assert.ok(p >= bound, n + ' [' + key + '] drives the pool to ' + p.toFixed(2) + ', past ' + bound.toFixed(2));
        deepest = Math.min(deepest, p);
      });
      ev.forEach(function (e) { longest = Math.max(longest, e.length); });
      t.diagnostic((kicks ? 'with kicks' : 'no music') + ': ' + n + ' ' + ev.length + ' pushes, longest ' + longest +
        ' frame(s), deepest ' + (deepest / kickPeak).toFixed(2) + ' kick splashes (a kick splash: ' + kickPeak.toFixed(2) + ')');
    });
  });
  // Buffer A pushes nothing by time of its own (the ambient drip did: a period's fraction read as seconds)
  assert.equal(ownCount(liquidMetal(), 'A', /\biTime\b/g), 0, 'Buffer A gates a push on iTime');
});

test('splashes and drips land off the letters, the column over and under the H included (300 s)', function () {
  const spots = play(true).spots.concat(play(false).spots);
  const inBox = spots.filter(function (p) { return Math.abs(p[0]) < 0.54 && Math.abs(p[1]) < 0.16; });
  const overH = spots.filter(function (p) { return Math.abs(p[0]) < 0.12; });
  assert.ok(spots.length > 500, 'spots: ' + spots.length);
  assert.equal(inBox.length, 0, inBox.length + ' of ' + spots.length + ' land inside the letters\' box');
  assert.ok(overH.length > spots.length * 0.02, 'only ' + overH.length + ' land in the column over and under the H');
});

test('entering on the drop: the drop\'s thump reaches the buffer (no frames thrown away at entry)', function () {
  const s = liquidMetal();
  const a = audio({ onBeat: true, onBar: true, onPhrase: true, onDrop: true, onKick: true, kick: 1, dropFlash: 1 });
  onFrame(s)(frame(a, 0), s);
  assert.equal(s.uniforms.lmThump.value, 1.2, 'the drop\'s thump is set on the entry frame');
  assert.equal(ownCount(s, 'A', /\biFrame\b/g), 0, 'Buffer A reads iFrame (a guard that drops the entry frames\' pushes)');
});

test('entering on a beat frame adds the beat\'s shove once', function () {
  const s = liquidMetal();
  const a = audio({ onBeat: true, beatPhase: 0.1, intensity: 1 });
  onFrame(s)(frame(a, 0), s);
  assert.ok(Math.abs((s.uniforms.lmFlow.value as number) - shove(0.1)) < 1e-9, 'lmFlow ' + s.uniforms.lmFlow.value + ', want ' + shove(0.1));
});

// The engine's intensity rises from the breakdown's over about 0.3 s after a drop: the drop must not open calm.
test('a drop opens in the groove: no calm, no breakdown look, no drip on top of the thump (entered on the drop, or playing)', function () {
  [true, false].forEach(function (cutIn) {
    const s = liquidMetal();
    const step = function (a: AudioFrame, sec: number): void {
      onFrame(s)(Object.assign(frame(a, sec * a.bpm / 60), { t: sec, variant: 1 }), s);
    };
    if (!cutIn) for (let i = 0; i < 120; i++) step(audio({ intensity: 0.15, breakdown: true, time: i / 60 }), i / 60);
    const t0 = cutIn ? 0 : 2;
    step(audio({ intensity: 0.23, breakdown: false, onDrop: true, onBeat: true, onBar: true, onPhrase: true, onKick: true, kick: 1, dropFlash: 1 }), t0);
    assert.equal(s.uniforms.lmDrip.value, 0, (cutIn ? 'cut in' : 'playing') + ': a drip on top of the drop\'s thump');
    assert.equal(s.uniforms.lmThump.value, 1.2, 'the drop\'s thump');
    for (let i = 1; i <= 30; i++) step(audio({ intensity: Math.min(1, 0.23 + 0.77 * i / 18), breakdown: false, time: t0 + i / 60 }), t0 + i / 60);
    assert.ok((s.uniforms.lmCalm.value as number) < 0.1, (cutIn ? 'cut in' : 'playing') + ': still calm half a second into the drop (' + s.uniforms.lmCalm.value + ')');
    if (cutIn) assert.ok((s.uniforms.lmCam.value as THREE.Vector4).x > 0.5, 'cut in on the drop: the camera opens in the breakdown look');
  });
});

// ---- Its own exit and entrance (transitions-interface.md): the metal drains into the letters and pours back ----

/** Math.random seeded (mulberry32) while fn runs, so two runs throw their splashes and drips at the same spots. */
function seeded<T>(seed: number, fn: () => T): T {
  const orig = Math.random;
  let st = seed >>> 0;
  Math.random = function () {
    st = (st + 0x6D2B79F5) >>> 0;
    let x = st;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  try { return fn(); } finally { Math.random = orig; }
}

/** Every uniform of the scene, as numbers. */
function snapshot(s: ShadertoyScene): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  Object.keys(s.uniforms).forEach(function (k) {
    const v = s.uniforms[k].value as number | { toArray(): number[] };
    out[k] = typeof v === 'number' ? [v] : v.toArray();
  });
  return out;
}

type Change = Partial<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>>;
/** One frame of a run: its dt (seconds) and its change fields (none: the show simply playing). */
interface Step { dt: number; change: Change }

/**
 * Plays steps through a fresh Liquid Metal at bpm, its random spots seeded alike, the music a groove with the kick
 * (or a breakdown), a tilted look; returns every uniform after each step.
 */
function playSteps(steps: Step[], bpm: number, breakdown = false): Array<Record<string, number[]>> {
  return seeded(7, function () {
    const s = liquidMetal();
    const out: Array<Record<string, number[]>> = [];
    const colors = { a: new THREE.Color(1, 0.3, 0.8), b: new THREE.Color(0.2, 0.9, 1), c: new THREE.Color(0.4, 0, 1) };
    let sec = 0, beatPos = 20.37, travel = 50, kick = 0;
    steps.forEach(function (st) {
      const dt = st.dt;
      sec += dt;
      const before = beatPos;
      beatPos += dt * bpm / 60;
      const bi = Math.floor(beatPos), onBeat = bi !== Math.floor(before);
      const level = breakdown ? 0.15 : 0.9;
      kick = onBeat && !breakdown ? 1 : kick * Math.exp(-dt * 9);
      travel += dt * bpm / 60 * Math.min(1, 0.12 + 0.9 * level);
      const a = audio({
        time: sec, dt, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: bi % 4, barPhase: ((bi % 4) + beatPos - bi) / 4,
        beat: Math.exp(-(beatPos - bi) * 5), kick, intensity: level, breakdown, onBeat, onKick: onBeat && !breakdown,
        onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0,
      });
      const f = Object.assign({ audio: a, t: sec, beats: beatPos - 20.37, travel, dt, colors, variant: 1 }, AT_REST, st.change) as Frame;
      onFrame(s)(f, s);
      out.push(snapshot(s));
    });
    return out;
  });
}
function still(n: number): Step[] { const r: Step[] = []; for (let i = 0; i < n; i++) r.push({ dt: 1 / 60, change: {} }); return r; }
/**
 * Frame i of a moved run and of a run that never moved, as the show draws them once its move is over: every uniform
 * exactly, but a splash launched while the move played (the front not past everything on its kick's frame) keeps the
 * strength decided then for its whole life (round 3: a kick on the bare floor never throws a bead later), so its
 * strength, and while it is the newest its push, are left out (past 0.8 s nothing reads them: its landings and beads are
 * over). The time rows check those splashes themselves.
 */
function atHome(moved: Array<Record<string, number[]>>, plain: Array<Record<string, number[]>>, i: number): [Record<string, number[]>, Record<string, number[]>] {
  let launchA = -1, launchB = -1;
  for (let j = 0; j <= i; j++) {
    if (j > 0 && moved[j].lmSplash[2] < moved[j - 1].lmSplash[2]) { launchB = launchA; launchA = j; }
  }
  const inMove = function (j: number): boolean { return j >= 0 && moved[j].lmFront[0] < 2; };
  const a = JSON.parse(JSON.stringify(moved[i])), b = JSON.parse(JSON.stringify(plain[i]));
  if (inMove(launchA)) { a.lmSplash[3] = b.lmSplash[3] = -1; a.lmSplashNow[0] = b.lmSplashNow[0] = -1; }
  if (inMove(launchB)) a.lmSplashB[3] = b.lmSplashB[3] = -1;
  return [a, b];
}

test('Liquid Metal declares its own moves: the drain at a breakdown and a phrase, the pour at a breakdown, a return, a phrase and on a drop', function () {
  const m = liquidMetal().moves;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': every uniform is exactly that of the show simply playing.
const RESTS: Array<[string, Change]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Change],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own drain at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own pour at its last frame (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 12 }],
  ['its own flood on a drop at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
];
RESTS.forEach(function ([name, change]) {
  test('Liquid Metal at rest, ' + name + ': exactly its usual uniforms, the pour skipped', function () {
    const steps = still(40);
    const plain = playSteps(steps, 128);
    const other = playSteps(steps.map(function (s) { return { dt: s.dt, change }; }), 128);
    other.forEach(function (u, i) { assert.deepEqual(u, plain[i], 'frame ' + i); });
    plain.forEach(function (u, i) { assert.deepEqual(u.lmFront.slice(0, 2), [POUR_FULL, 0], 'frame ' + i + ': the front is past everything'); });
  });
});

test('every pour term of the Image pass is behind its guard, which the front at rest is past', function () {
  // the code only: comments stripped (they name the functions too)
  const src = liquidMetal().passes.filter(function (p) { return p.id === 'image'; })[0].material.fragmentShader.replace(/\/\/[^\n]*/g, '');
  const count = function (re: RegExp): number { return (src.match(re) || []).length; };
  assert.ok(POUR_FULL >= 2, 'the front at rest is past the guard');
  assert.equal(count(/if\(lmFront\.x < 2\.\)/g), 3, 'three guarded places: the walls\' mirror, the lip, the floor');
  // pourWet and bareFloor are defined once and called only in guarded places; POUR_LIP only in the lip's
  assert.equal(count(/pourWet\(/g), 4, 'pourWet: its definition, two calls in guarded blocks and the beads\' (round 2)');
  assert.ok(/float vb = lmFront\.x < 2\. \? pourWet\(c\.xy, SWELL_MAX\) : 1\.;/.test(src), 'the beads\' call is guarded (round 3: each bead\'s own ground)');
  assert.equal(count(/bareFloor\(/g), 3, 'bareFloor: its definition and two guarded calls');
  assert.ok(/if\(lmFront\.x < 2\.\) c = mix\(bareFloor\(r\), c, pourWet\(qq, h0\)\);/.test(src), 'the walls\' mirror of the bare floor is guarded');
  assert.ok(/if\(lmFront\.x < 2\.\)\{\s*wet = pourWet\(q, h0\);[^}]*POUR_LIP[^}]*\}/.test(src), 'the lip is inside the guarded block');
  assert.ok(/if\(lmFront\.x < 2\.\) col = mix\(bareFloor\(rd\), col, wet\);/.test(src), 'the floor is guarded');
});

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved, every uniform, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Change, number, boolean]> = [
  ['the drain at a breakdown, exit 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6, true],
  ['the drain at a phrase, exit 0 to 0.6 and back', function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 4 }; }, 0.6, false],
  ['the pour at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 12 }; }, 0.4, true],
  ['the pour at a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4, false],
  ['the pour at a phrase, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'phrase', own: true, moveBeats: 6 }; }, 0.4, false],
  ['the flood on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4, false],
];
RUN_BACK.forEach(function ([name, change, peak, breakdown]) {
  test('Liquid Metal runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const N = 60;
    const steps: Step[] = [];
    for (let i = 0; i <= 2 * N + 30; i++) {
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      // an exit runs back to exit 0; an entrance back to arrive 0 (then not shown), and seen again later it simply plays
      steps.push({ dt: 1 / 60, change: entrance ? (i <= 2 * N ? change(v) : {}) : change(v) });
    }
    const plain = playSteps(still(steps.length), 128, breakdown);
    const moved = playSteps(steps, 128, breakdown);
    let differed = false;
    moved.forEach(function (u, i) {
      if (i > 0 && i < 2 * N && JSON.stringify(u) !== JSON.stringify(plain[i])) differed = true;
      if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) { const [x, y] = atHome(moved, plain, i); assert.deepEqual(x, y, 'frame ' + i); }
    });
    assert.ok(differed, 'the move showed at all');
  });
});

// The moves as the page plays them: exit and arrive linear in beats; an own move beside another own move is fitted
// into the moment's length (a return's 3 + 1 + 3 into 4, a phrase's 4 + 1 + 6 into 8).
const WHOLE: Array<{ name: string; side: 'exit' | 'arrive'; moment: Moment; beats: number; breakdown: boolean; step: number }> = [
  { name: 'the drain at a breakdown', side: 'exit', moment: 'break', beats: 8, breakdown: true, step: 0.34 },
  { name: 'the drain at a phrase', side: 'exit', moment: 'phrase', beats: 4, breakdown: false, step: 0.34 },
  { name: 'the drain at a phrase, fitted beside an own entrance', side: 'exit', moment: 'phrase', beats: 32 / 11, breakdown: false, step: 0.34 },
  { name: 'the pour at a breakdown', side: 'arrive', moment: 'break', beats: 12, breakdown: true, step: 0.34 },
  { name: 'the pour at a return', side: 'arrive', moment: 'return', beats: 3, breakdown: false, step: 0.34 },
  { name: 'the pour at a return, fitted beside an own exit', side: 'arrive', moment: 'return', beats: 12 / 7, breakdown: false, step: 0.34 },
  { name: 'the pour at a phrase', side: 'arrive', moment: 'phrase', beats: 6, breakdown: false, step: 0.34 },
  { name: 'the flood on a drop', side: 'arrive', moment: 'drop', beats: 1, breakdown: false, step: 0.5 },
];
const TEMPI = [120, 128, 140, 174];
function smooth01(x: number): number { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); }
/** How much metal the shader draws at a spot `s` out (a share of what the camera sees), for the front [x, y]. */
function wetAt(front: number[], s: number): number { return front[0] >= 2 ? 1 : smooth01((front[0] - s) / front[1]); }

TEMPI.forEach(function (bpm) {
  WHOLE.forEach(function (m) {
    test('Liquid Metal, ' + m.name + ' whole at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, one way, ends at home', function () {
      const spb = 60 / bpm, frames = Math.ceil(m.beats * spb * 60) + 3;
      const steps: Step[] = [];
      let beats = 0;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        beats += dt / spb;
        const v = Math.min(1, beats / m.beats);
        steps.push({ dt, change: beats >= m.beats ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats } });
      }
      const plain = playSteps(still(steps.length).map(function (s, i) { return { dt: steps[i].dt, change: s.change }; }), bpm, m.breakdown);
      const moved = playSteps(steps, bpm, m.breakdown);
      const edge = pourEdge(m.beats);
      let last = m.side === 'exit' ? Infinity : -Infinity, showed = false;
      moved.forEach(function (u, i) {
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i + ': not finite');
        const [x, y, z] = u.lmFront;
        if (Object.keys(steps[i].change).length === 0) { const [x, y] = atHome(moved, plain, i); assert.deepEqual(x, y, 'at home after the move, frame ' + i); return; }
        assert.ok(x >= 0 && x <= 1 + edge + 1e-12 && y === edge && z > 0 && z <= 4, 'frame ' + i + ': front ' + u.lmFront);
        // the front, as a share of what is seen, only ever goes the move's way (equal on a frame of dt 0)
        assert.ok(m.side === 'exit' ? x <= last + 1e-12 : x >= last - 1e-12, 'frame ' + i + ': the front went back (' + last + ' to ' + x + ')');
        last = x;
        const lift = u.lmCam[2] / plain[i].lmCam[2];
        assert.ok(lift >= 1 - 1e-12 && lift <= 1.14 + 1e-12, 'frame ' + i + ': the camera rose by ' + lift);
        if (x < 0.5) showed = true;
      });
      assert.ok(showed, 'the move showed at all');
    });
  });
});

test('Liquid Metal\'s ends: an exit leaves no metal and an entrance begins with none; at an entrance\'s end it covers all the camera sees', function () {
  WHOLE.forEach(function (m) {
    const own = { own: true, moment: m.moment, moveBeats: m.beats };
    const start = pourFront(Object.assign({}, AT_REST, own, m.side === 'exit' ? { exit: 1 } : { arrive: 0 }));
    const near = pourFront(Object.assign({}, AT_REST, own, m.side === 'exit' ? { exit: 1e-6 } : { arrive: 1 - 1e-6 }));
    for (let s = 0; s <= 1; s += 0.01) {
      assert.equal(wetAt(start, s), 0, m.name + ': metal at ' + s.toFixed(2) + ' with the pool empty');
      assert.ok(wetAt(near, s) > 0.999, m.name + ': bare at ' + s.toFixed(2) + ' with the pool full');
    }
  });
});

// No spot of the pool goes from bare to metal (or back) within a few frames: the most the metal at any spot changes
// in one frame of 60, at 120 to 174 BPM, under the bound (at least 3 frames, a drop's at least 2), for each move and
// for a drain and a pour called off and run back at the page's speed (max(1, done / 4) beats a beat).
test('Liquid Metal: in its own moves no spot of the pool goes bare or fills in one frame, at 120 to 174 BPM (a drop within two)', function () {
  const rows: string[] = [];
  const bad: string[] = [];
  const cases = WHOLE.map(function (m) { return Object.assign({ back: 0 }, m); }).concat([
    Object.assign({}, WHOLE[0], { back: 0.6, name: 'the drain at a breakdown called off at 0.6' }),
    Object.assign({}, WHOLE[3], { back: 0.4, name: 'the pour at a breakdown called off at 0.4' }),
  ]);
  cases.forEach(function (m) {
    let worst = 0, where = '';
    TEMPI.forEach(function (bpm) {
      const spb = 60 / bpm, steps: Step[] = [];
      const turn = m.back * m.beats, speed = Math.max(1, turn / 4);
      for (let i = 0; ; i++) {
        const b = i / 60 / spb;
        const v = m.back ? (b < turn ? b / m.beats : Math.max(0, turn - (b - turn) * speed) / m.beats) : Math.min(1, b / m.beats);
        steps.push({ dt: 1 / 60, change: m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats } });
        if ((m.back && b > turn && v <= 0) || (!m.back && v >= 1)) break;
      }
      const run = playSteps(steps, bpm, m.breakdown);
      // every spot the camera sees lies at a share under 1 (its distance at most the reach, its swell at most 0.93
      // of the 0.95 the reach is given for it)
      for (let i = 1; i < run.length; i++) {
        for (let s = 0; s <= 1; s += 0.002) {
          const d = Math.abs(wetAt(run[i].lmFront, s) - wetAt(run[i - 1].lmFront, s));
          if (d > worst) { worst = d; where = bpm + ' BPM, frame ' + i + ', ' + s.toFixed(3) + ' out'; }
        }
      }
    });
    rows.push(m.name + ' ' + worst.toFixed(3) + ' (' + where + ')');
    if (worst > m.step) bad.push(m.name + ': a spot changes by ' + worst.toFixed(3) + ' in one frame (bound ' + m.step + ')');
  });
  console.log('# fastest change of the metal at a spot in one frame: ' + rows.join('; '));
  assert.deepEqual(bad, [], rows.join('; '));
});

// ---- Round 2 (gate r1, major 1): nothing of the metal where the metal is not ----
// Every layer the show draws on or over the pool, or pushes into its ripple grid, follows the front: as much as the
// metal at its spot, never more. The pool's own layers (the swell and ripples with the letters mirrored in it, the
// lip, the walls' mirror) are drawn x the metal there; a push into the grid (a kick's splash, a drip, a bead's
// landing, the letters' thump) and the beads a splash throws are gated by the metal SURELY there (the front's metal
// for the swell's highest, 0.93: never more than what is drawn for any swell). Checked against the shader's own
// source (each layer's gate is in its line) and, on a mirror of its pourWet, over the pool for every swell.

const SEG = 0.42, LOBE = 0.22, SWELL_MAX = 0.93;
/** The shader's pourWet: the metal at pool spot (x, y) with the swell there h0, for lmFront = [front, edge, reach]. */
function pourWetAt(fr: number[], x: number, y: number, h0: number): number {
  if (fr[0] >= 2) return 1;
  const d = Math.hypot(Math.max(Math.abs(x) - SEG, 0), y);
  return smooth01((fr[0] - Math.min((d + LOBE * h0) / fr[2], 1)) / fr[1]);
}
/** The image pass and Buffer A as the kit builds them. */
function passSource(id: string): string { return liquidMetal().passes.filter(function (p) { return p.id === id; })[0].material.fragmentShader; }

// layer: [its name, the pass, a pattern its gate must match in that pass's source, its strength at a spot as a share of the metal]
const LAYERS: Array<[string, string, RegExp, (fr: number[], x: number, y: number, h0: number) => number]> = [
  ['the pool: the swell, the ripples, the meniscus, the letters mirrored in it', 'image', /col = mix\(bareFloor\(rd\), col, wet\);/, pourWetAt],
  ['the lip (the metal\'s own normal, its colour drawn x the metal)', 'image', /g -= [^;]*POUR_LIP\*4\.\*wet\*\(1\. - wet\)/, pourWetAt],
  ['the letters\' walls mirroring the pool', 'image', /c = mix\(bareFloor\(r\), c, pourWet\(qq, h0\)\);/, pourWetAt],
  ['the beads a kick\'s splash throws (each at its own ground, round 3)', 'image', /float vb = lmFront\.x < 2\. \? pourWet\(c\.xy, SWELL_MAX\) : 1\.;/, function (fr, x, y) { return pourWetAt(fr, x, y, SWELL_MAX); }],
  ['a kick\'s splash pushed into the ripple grid', 'A', /h -= sure\*lmSplashNow\*/, function (fr, x, y) { return pourWetAt(fr, x, y, SWELL_MAX); }],
  ['a drip pushed into the ripple grid', 'A', /h -= sure\*lmDrip\*/, function (fr, x, y) { return pourWetAt(fr, x, y, SWELL_MAX); }],
  ['a bead\'s landing pushed into the ripple grid', 'A', /h -= sure\*\.35\*/, function (fr, x, y) { return pourWetAt(fr, x, y, SWELL_MAX); }],
  ['the letters\' thump pushed into the ripple grid', 'A', /h -= sure\*lmThump\*/, function (fr, x, y) { return pourWetAt(fr, x, y, SWELL_MAX); }],
];

test('Liquid Metal: nothing of the metal where the metal is not (every layer x exit and entrance x front 0, mid, full)', function () {
  const image = passSource('image'), bufA = passSource('A');
  // the shader's gate: the metal there, spots past what the camera sees counted at its edge; and Buffer A's 'sure'
  assert.ok(/float pourWet\(vec2 q, float h0\)\{\s*return smoothstep\(0\., 1\., \(lmFront\.x - min\(\(length\(pourOut\(q\)\) \+ POUR_LOBE\*h0\)\/lmFront\.z, 1\.\)\)\/lmFront\.y\);/.test(bufA),
    'pourWet (shared by both passes) is the mirror\'s: a spot past what the camera sees counts as at its edge');
  assert.ok(/float sure = 1\.;\s*if\(lmFront\.x < 2\.\) sure = pourWet\(q, SWELL_MAX\);/.test(bufA), 'Buffer A gates its pushes by the metal surely at the texel');
  const states: Array<[string, Change, string]> = [
    ['exit 1 (all drained)', { exit: 1, moment: 'break', own: true, moveBeats: 8 }, 'none'],
    ['exit 0.5', { exit: 0.5, moment: 'break', own: true, moveBeats: 8 }, 'mid'],
    ['exit 0 (at rest)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }, 'full'],
    ['arrive 0 (none yet)', { arrive: 0, moment: 'return', own: true, moveBeats: 3 }, 'none'],
    ['arrive 0.5', { arrive: 0.5, moment: 'return', own: true, moveBeats: 3 }, 'mid'],
    ['arrive 1 (at rest)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }, 'full'],
  ];
  const rows: string[] = [];
  LAYERS.forEach(function ([name, pass, gate, strength]) {
    assert.ok(gate.test(pass === 'A' ? bufA : image), name + ': its gate is not in the ' + pass + ' pass\'s source (' + gate + ')');
    states.forEach(function ([label, change, kind]) {
      const steps: Step[] = [];
      for (let i = 0; i < 12; i++) steps.push({ dt: 1 / 60, change });
      const fr = playSteps(steps, 128)[11].lmFront;
      let most = 0, least = 1, worst = -1, where = '';
      for (let x = -2.6; x <= 2.6; x += 0.05) {
        for (let y = -2; y <= 2; y += 0.05) {
          [0, 0.31, 0.62, SWELL_MAX].forEach(function (h0) {
            const v = strength(fr, x, y, h0), drawn = pourWetAt(fr, x, y, h0);
            most = Math.max(most, v); least = Math.min(least, v);
            if (v - drawn > worst) { worst = v - drawn; where = x.toFixed(2) + ',' + y.toFixed(2) + ' swell ' + h0; }
          });
        }
      }
      assert.ok(worst <= 1e-12, name + ', ' + label + ': ' + worst.toFixed(4) + ' more than the metal there at ' + where);
      if (kind === 'none') assert.equal(most, 0, name + ', ' + label + ': drawn where no metal is');
      if (kind === 'full') assert.equal(least, 1, name + ', ' + label + ': not whole at rest');
      if (kind === 'mid') assert.ok(most === 1 && least === 0, name + ', ' + label + ': the move shows in it (' + least + ' .. ' + most + ')');
    });
    rows.push(name);
  });
  console.log('# layers x 6 states: ' + rows.length + ' x 6 = ' + rows.length * 6 + ' rows');
});

// Gate r1, minor 2: at the end of a pour (and the start of a drain) the walls' grazing reflections sample the pool
// past what the camera sees: those spots count as at its edge, so they are metal with the rest and nothing snaps.
test('Liquid Metal: at a pour\'s end and a drain\'s start the pool past what the camera sees is metal too (no snap in the walls\' mirror)', function () {
  WHOLE.forEach(function (m) {
    const own = { own: true, moment: m.moment, moveBeats: m.beats };
    const near = pourFront(Object.assign({}, AT_REST, own, m.side === 'exit' ? { exit: 1e-6 } : { arrive: 1 - 1e-6 }));
    const fr = [near[0], near[1], 0.79];
    for (const d of [0.5, 1, 1.5, 3, 8]) assert.ok(pourWetAt(fr, SEG + d, 0, SWELL_MAX) > 0.999, m.name + ': bare ' + d + ' out');
  });
  assert.ok(/min\(\(length\(pourOut\(q\)\) \+ POUR_LOBE\*h0\)\/lmFront\.z, 1\.\)/.test(passSource('image')), 'the shader counts a spot past the reach as at its edge');
});

// ---- Round 3 (gate r2): what is decided at one moment stays decided (TIME rows: the front moves) ----
// A kick's splash is decided on the kick's frame by that frame's front: its strength is the metal surely at its spot
// then, kept for its whole life (a splash that struck the bare floor never throws a bead or pushes a ring, however the
// front moves after). Each bead is drawn as the metal under it now, and once gone it never comes back. The drop's
// thump, owed on the drop's frame, lands inside the drop's beat on the first frame the metal surely covers its ring.

const BASE_SPLASH = 1; // the splash's strength at intensity 0.9: min(1, 0.3 + 0.9)
const THUMP_REACH = 0.24; // the thump ring's farthest from the letters' midline (its peak 0.03 out of the outline, +1 width)
interface TimedStep { dt: number; change: Change; kick?: boolean; drop?: boolean }
/**
 * Plays timed steps through a fresh Liquid Metal at bpm: a groove at intensity 0.9 with no kick, bar or phrase but
 * where a step says (a kick, the drop), every splash at `spot` (Math.random answers so); look `variant`. Returns every
 * uniform after each step.
 */
function playTimed(steps: TimedStep[], bpm: number, spot: [number, number], variant = 1): Array<Record<string, number[]>> {
  const orig = Math.random;
  const r = [(spot[0] / 0.8 + 1) / 2, (spot[1] / 0.55 + 1) / 2];
  let n = 0;
  Math.random = function () { return r[n++ % 2]; };
  try {
    const s = liquidMetal();
    const out: Array<Record<string, number[]>> = [];
    const colors = { a: new THREE.Color(1, 0.3, 0.8), b: new THREE.Color(0.2, 0.9, 1), c: new THREE.Color(0.4, 0, 1) };
    let sec = 0, beatPos = 20.37, travel = 50, kick = 0;
    steps.forEach(function (st) {
      sec += st.dt;
      beatPos += st.dt * bpm / 60;
      const bi = Math.floor(beatPos);
      kick = st.kick || st.drop ? 1 : kick * Math.exp(-st.dt * 9);
      travel += st.dt * bpm / 60;
      const a = audio({
        time: sec, dt: st.dt, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: bi % 4, barPhase: ((bi % 4) + beatPos - bi) / 4,
        beat: Math.exp(-(beatPos - bi) * 5), kick, intensity: 0.9, onBeat: !!(st.kick || st.drop), onKick: !!(st.kick || st.drop),
        onDrop: !!st.drop, dropFlash: st.drop ? 1 : 0,
      });
      const f = Object.assign({ audio: a, t: sec, beats: beatPos - 20.37, travel, dt: st.dt, colors, variant }, AT_REST, st.change) as Frame;
      onFrame(s)(f, s);
      out.push(snapshot(s));
    });
    return out;
  } finally { Math.random = orig; }
}
/** A whole own move at bpm and fps as the page plays it (its first frame one frame's worth in), then `after` s at rest. */
function moveSteps(side: 'exit' | 'arrive', moment: Moment, beats: number, bpm: number, fps: number, after: number): TimedStep[] {
  const steps: TimedStep[] = [];
  const dt = 1 / fps, total = Math.ceil(beats * 60 / bpm * fps) + Math.ceil(after * fps);
  for (let i = 1; i <= total; i++) {
    const v = i * dt * bpm / 60 / beats;
    steps.push({ dt, change: v >= 1 ? {} : side === 'exit' ? { exit: v, moment, own: true, moveBeats: beats } : { arrive: v, moment, own: true, moveBeats: beats } });
  }
  return steps;
}
const TIMED: Array<{ name: string; side: 'exit' | 'arrive'; moment: Moment; beats: number }> = [
  { name: 'the flood on a drop', side: 'arrive', moment: 'drop', beats: 1 },
  { name: 'the pour at a return', side: 'arrive', moment: 'return', beats: 3 },
  { name: 'the pour at a return, fitted', side: 'arrive', moment: 'return', beats: 12 / 7 },
  { name: 'the pour at a phrase', side: 'arrive', moment: 'phrase', beats: 6 },
  { name: 'the drain at a phrase', side: 'exit', moment: 'phrase', beats: 4 },
  { name: 'the drain at a breakdown', side: 'exit', moment: 'break', beats: 8 },
];
const SPOTS: Array<[number, number]> = [[0.65, 0.3], [-0.7, 0.35], [0.2, -0.45], [-0.75, -0.1]];
// beads in flight, sampled over the shader's launch ranges: a direction every 45 degrees, speeds 0.1 and 0.3 a second
const BEAD_V: Array<[number, number]> = [];
for (let k = 0; k < 8; k++) for (const sp of [0.1, 0.3]) BEAD_V.push([Math.cos(k * Math.PI / 4) * sp, Math.sin(k * Math.PI / 4) * sp]);

test('Liquid Metal: a splash is decided on its kick\'s frame and stays so; a bead once gone never comes back (TIME rows: moving fronts x a kick before, as and after the front passes x 0.8 s after)', function () {
  let rows = 0;
  const bad: string[] = [];
  TIMED.forEach(function (m) {
    [120, 128, 140, 174].forEach(function (bpm) {
      SPOTS.forEach(function (spot) {
        const steps = moveSteps(m.side, m.moment, m.beats, bpm, 60, 1);
        if (m.moment === 'drop') steps[0].drop = true; // the drop's frame carries the drop and its kick
        // the metal surely at the spot, frame by frame, with no kick of mine (the drop's own kick is at the spot too)
        const probe = playTimed(steps, bpm, spot);
        const sure = probe.map(function (u) { return pourWetAt(u.lmFront, spot[0], spot[1], SWELL_MAX); });
        const moving = steps.map(function (s) { return Object.keys(s.change).length > 0; });
        const at: { [k: string]: number } = {};
        const firstDry = sure.findIndex(function (v, i) { return moving[i] && v === 0; });
        const firstAs = sure.findIndex(function (v, i) { return moving[i] && v > 0 && v < 1; });
        const firstWet = sure.findIndex(function (v, i) { return moving[i] && v === 1; });
        if (firstDry >= 0) at.dry = firstDry;
        if (firstAs >= 0) at.as = firstAs;
        if (firstWet >= 0) at.wet = firstWet;
        Object.keys(at).forEach(function (when) {
          const k = at[when];
          const run = steps.map(function (s, i) { return Object.assign({}, s, { kick: s.kick || i === k }); });
          const u = playTimed(run, bpm, spot);
          const launched = pourWetAt(u[k].lmFront, spot[0], spot[1], SWELL_MAX); // the metal surely there at the kick
          const w = u[k].lmSplash[3];
          const label = m.name + ' ' + bpm + ' BPM, spot ' + spot + ', kick ' + when + ' (frame ' + k + ', metal ' + launched.toFixed(3) + ')';
          if (Math.abs(w - BASE_SPLASH * launched) > 1e-9) bad.push(label + ': strength ' + w + ', the metal there at the kick ' + launched);
          const seenOnce = BEAD_V.map(function () { return false; }), goneAfter = BEAD_V.map(function () { return false; });
          for (let j = k; j < u.length && (j - k) / 60 <= 0.8; j++) {
            const sa = u[j].lmSplash;
            if (Math.abs(sa[0] - spot[0]) > 1e-12 || Math.abs(sa[1] - spot[1]) > 1e-12 || sa[3] !== w) { bad.push(label + ': the splash changed at frame ' + j + ' (' + sa + ')'); break; }
            if (launched === 0 && u[j].lmSplashNow[0] !== 0) { bad.push(label + ': a ring pushed at frame ' + j + ' from a splash that struck the bare floor'); break; }
            if (u[j].lmSplashNow[0] > 0.25 * launched + 1e-12) { bad.push(label + ': the splash pushes more than the metal at its kick at frame ' + j); break; }
            const age = sa[2];
            if (w <= 0 || age > 0.55) continue;
            BEAD_V.forEach(function (v, b) {
              const vis = pourWetAt(u[j].lmFront, spot[0] + v[0] * age, spot[1] + v[1] * age, SWELL_MAX);
              if (vis > 0 && goneAfter[b]) bad.push(label + ': bead ' + b + ' came back at frame ' + j);
              if (vis > 0) seenOnce[b] = true; else if (seenOnce[b]) goneAfter[b] = true;
            });
          }
          rows++;
        });
      });
    });
  });
  console.log('# time rows (moving front x kick before / as / after the front passes x 0.8 s): ' + rows);
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
  assert.ok(rows >= 100, 'rows: ' + rows);
});

// The drop's thump, owed on the drop's frame, lands inside the drop's beat on the metal: fed the real drop frame (own,
// moment drop, moveBeats 1, arrive one frame's worth, the drop and its kick) at 120 to 174 BPM, 60 and 120 frames a
// second, the straight-down look and a tilted one; and while it simply plays, on the drop's frame itself as before.
test('Liquid Metal: the drop\'s thump lands on the metal inside the drop\'s beat (TIME rows: the real drop frame)', function () {
  const rows: string[] = [];
  [120, 128, 140, 174].forEach(function (bpm) {
    [60, 120].forEach(function (fps) {
      [0, 1].forEach(function (variant) {
        const steps = moveSteps('arrive', 'drop', 1, bpm, fps, 1);
        steps[0].drop = true;
        const u = playTimed(steps, bpm, [0.65, 0.3], variant);
        const thumps = u.map(function (x, i) { return [i, x.lmThump[0]]; }).filter(function (p) { return p[1] > 0; });
        const label = bpm + ' BPM ' + fps + ' fps look ' + variant;
        assert.equal(thumps.length, 1, label + ': thumps ' + JSON.stringify(thumps));
        const [i, v] = thumps[0];
        assert.equal(v, 1.2, label + ': the drop\'s thump');
        assert.ok((i + 1) / fps * bpm / 60 <= 1, label + ': it landed after the drop\'s beat (frame ' + i + ')');
        const ring = pourWetAt(u[i].lmFront, 0, THUMP_REACH, SWELL_MAX);
        assert.ok(ring >= 0.9, label + ': it landed where the metal is not (the ring\'s farthest ' + ring.toFixed(3) + ', frame ' + i + ')');
        rows.push(label + ' frame ' + i + ' (' + ((i + 1) / fps * bpm / 60).toFixed(2) + ' beat)');
      });
    });
    // simply playing: the drop's frame itself, as before
    const rest: TimedStep[] = [{ dt: 1 / 60, change: {}, drop: true }, { dt: 1 / 60, change: {} }];
    const u = playTimed(rest, bpm, [0.65, 0.3]);
    assert.deepEqual([u[0].lmThump[0], u[1].lmThump[0]], [1.2, 0], bpm + ' BPM at rest');
  });
  console.log('# the drop\'s thump lands: ' + rows.join('; '));
});

// Gate r1, minor 3: the lip leans away from the letters' midline, which turns over across it in the gaps between the
// letters; it is let go at the midline, so it has no crease there.
test('Liquid Metal: the lip is let go along the letters\' midline (no crease where its lean turns over)', function () {
  assert.ok(/g -= [^;]*\*smoothstep\(0\., \.03, length\(po\)\);/.test(passSource('image')), 'the lip fades to nothing within 0.03 of the midline');
});

// The front is a share of what the camera sees: seenReach must be the farthest spot from the letters' midline over
// the whole screen, for any camera the scene can set (its looks, the drift, the camera risen by a move), at any aspect.
test('Liquid Metal\'s front spans what the camera sees: seenReach is the farthest seen spot, over every pixel, any camera', function () {
  seeded(3, function () {
    for (let n = 0; n < 300; n++) {
      const cam = new THREE.Vector4(Math.random() * 1.05, (Math.random() * 2 - 1) * 0.3, 1.1 + Math.random() * 1.3, Math.random() * 0.05);
      const aspect = [16 / 9, 4 / 3, 21 / 9, 1][n % 4];
      // the shader's camera, built as mainImage builds it
      const cp = Math.cos(cam.x), sp = Math.sin(cam.x), cy = Math.cos(cam.y), sy = Math.sin(cam.y);
      const yaw = function (v: number[]): number[] { return [cy * v[0] - sy * v[1], sy * v[0] + cy * v[1], v[2]]; };
      const fw = yaw([0, sp, -cp]), up = yaw([0, cp, sp]), rt = yaw([1, 0, 0]), ro = yaw([0, -cam.z * sp, cam.z * cp]);
      ro[1] += cam.w;
      let most = 0;
      for (let i = 0; i <= 40; i++) {
        for (let j = 0; j <= 24; j++) {
          const px = (i / 40 - 0.5) * aspect, py = j / 24 - 0.5;
          const d = [0, 1, 2].map(function (k) { return rt[k] * px * 0.6 + up[k] * py * 0.6 + fw[k]; });
          const l = Math.hypot(d[0], d[1], d[2]);
          const rd = d.map(function (c) { return c / l; });
          let field = 4;
          if (rd[2] < -1e-3) {
            const tp = ro[2] / -rd[2], qx = ro[0] + rd[0] * tp, qy = ro[1] + rd[1] * tp;
            field = Math.min(4, Math.hypot(Math.max(Math.abs(qx) - 0.42, 0), qy));
          }
          most = Math.max(most, field);
        }
      }
      const reach = seenReach(cam, aspect);
      assert.ok(Math.abs(most - reach) < 1e-9, 'camera ' + cam.toArray().map(function (v) { return v.toFixed(3); }) + ' at ' + aspect.toFixed(2) + ': the screen sees ' + most + ', seenReach says ' + reach);
    }
  });
});
