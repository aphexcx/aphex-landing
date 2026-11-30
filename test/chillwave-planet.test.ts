// Chillwave Planet: the class "a wrapped phase or a restarting effect must not make the picture jump".
// One row per phase that the scene's onFrame wraps (each reader of it must repeat a whole number of times
// over the wrap), and one row per effect that restarts on the beat clock (it must be invisible as it restarts).
// The numbers come from the scene file, the same ones its GLSL is built from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/visualizer/scenes/chillwave-planet';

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
