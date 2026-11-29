// Nixie's beat driver: it never throws or writes a non-number, whatever the page hands it, and the logo
// always reads: in a phrase's roll at most one tube scrambles at a time, and in a breakdown none does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NixieDriver } from '../src/visualizer/scenes/nixie';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';

function audio(): AudioFrame {
  return {
    time: 0, dt: 0, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  };
}
function frame(a: AudioFrame | undefined): Frame {
  return { audio: a as AudioFrame, t: 0, beats: 0, travel: 0, dt: 1 / 60, colors: null as unknown as Frame['colors'], variant: 0 };
}

/** Every uniform the driver writes is a finite number (arrays and vectors included). */
function allFinite(d: NixieDriver): boolean {
  const u = d.uniforms as unknown as Record<string, { value: unknown }>;
  return Object.keys(u).every(function (k) {
    const v = u[k].value as number | number[] | { x: number; y: number };
    if (typeof v === 'number') return Number.isFinite(v);
    if (Array.isArray(v)) return v.every(Number.isFinite);
    return Number.isFinite(v.x) && Number.isFinite(v.y);
  });
}

/** The demo's arrangement at 126 BPM: 64 beats with the kick, 32 without, a drop, round again. */
function run(d: NixieDriver, seconds: number, onFrame: (a: AudioFrame, f: Frame) => void): void {
  const a = audio();
  const f = frame(a);
  const spb = 60 / 126;
  let last = -1, intensity = 0.6, kick = 0, wasBreak = false;
  for (let s = 0; s * (1 / 60) < seconds; s++) {
    const t = s / 60;
    const beatPos = t / spb, bi = Math.floor(beatPos), loop = beatPos % 96;
    const groove = loop < 64, inBreak = loop >= 70;
    a.onBeat = bi !== last; last = bi;
    a.onDrop = wasBreak && groove; wasBreak = inBreak || (wasBreak && !groove);
    if (a.onBeat && groove) kick = 1;
    kick *= Math.exp(-9 / 60);
    intensity += ((inBreak ? 0.18 : groove ? 1 : 0.6) - intensity) * 0.05;
    a.beatPos = beatPos; a.beatPhase = beatPos - bi; a.beatIndex = bi; a.beatInBar = bi % 4;
    a.kick = kick; a.intensity = intensity; a.breakdown = inBreak; a.dropFlash = a.onDrop ? 1 : a.dropFlash * 0.98;
    f.t = t; f.beats = beatPos; f.travel += (1 / 60) * 2.1 * Math.min(1, 0.12 + 0.9 * intensity); f.variant = Math.floor(bi / 16);
    d.update(f);
    onFrame(a, f);
  }
}

test('the logo always reads: one tube scrambles at a time in a roll, none in a breakdown', function () {
  const d = new NixieDriver();
  let dropAt = -1e9, rolls = 0;
  run(d, 100, function (a, f) {
    if (a.onDrop) dropAt = f.t;
    const scrambling = d.uniforms.uNxRoll.value.filter(function (r) { return r >= 0; }).length;
    if (scrambling > 0) rolls++;
    if (f.t - dropAt < 1) return; // the drop scrambles all five at once, under the page's flash
    assert.ok(scrambling <= 1, 'at ' + f.t.toFixed(2) + ' s ' + scrambling + ' tubes scramble');
    if (a.intensity < 0.3) assert.equal(scrambling, 0, 'a tube scrambles in the breakdown at ' + f.t.toFixed(2) + ' s');
    assert.ok(allFinite(d), 'a uniform is not a number at ' + f.t.toFixed(2) + ' s');
  });
  assert.ok(rolls > 0, 'the tubes never roll');
});

// What the page may hand the driver at any time: it must not throw, and must write only numbers
const EDGES: Array<[string, (f: Frame) => void]> = [
  ['no audio at all', function (f) { f.audio = undefined as unknown as AudioFrame; }],
  ['a bpm of 0', function (f) { f.audio.bpm = 0; }],
  ['a dt of 0', function (f) { f.dt = 0; }],
  ['a negative dt', function (f) { f.dt = -1; }],
  ['a variant that is not a whole number', function (f) { f.variant = NaN; }],
  ['a negative beat index', function (f) { f.audio.beatIndex = -37; f.audio.beatInBar = 3; }],
  ['the director wrapping travel at 4096', function (f) { f.travel = f.t < 1 ? 4095.9 : 0.1; }],
  ['the scene coming back (t restarts)', function (f) { f.t = f.t < 1 ? 50 : 0; }],
];
for (const [name, edit] of EDGES) {
  test('the driver is safe with ' + name, function () {
    const d = new NixieDriver();
    const f = frame(audio());
    for (let s = 0; s < 120; s++) {
      f.t = s / 60; f.beats = s / 30; f.travel = s / 30; f.dt = 1 / 60; f.variant = 2;
      if (f.audio) f.audio.beatPhase = (s / 30) % 1;
      edit(f);
      assert.doesNotThrow(function () { d.update(f); });
      assert.ok(allFinite(d), name + ': a uniform is not a number');
    }
    const tb = d.uniforms.uNxTime.value;
    assert.ok(tb >= 0 && tb < 500, name + ': background time ' + tb);
  });
}
