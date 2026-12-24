// The Flythrough scene: what is drawn and when.
// - Every pass mirrored under the floor turns its faces inside out, so it must cull the other side.
// - Every layer that scrolls with the travel comes TOWARD the camera, as the frames and gates do.
// - Everything that keeps time with the beat follows the MUSIC's beat clock: the frames pass on the
//   kick at any intensity in a groove, each gate is passed once on its downbeat, and a visit that
//   began 0.4 beat later shows the same picture at the same live beat.
// - update() never throws and keeps every uniform finite, whatever the frame holds.
// - Its own exit and entrance (the corridor's lights) are drawn from exit and arrive alone: exactly the usual picture
//   at rest, the same state after a change that runs out and back, bounded at every tempo, nothing popping on.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DUST_VS, FLOOR_FS, Flythrough, SPARK_VS, STREAK_VS, TOWER_VS, lightsOn, litBase, warp } from '../src/visualizer/scenes/flythrough';
import { AT_REST, Frame, Kind, Moment, Moves, Scene } from '../src/visualizer/scene';
import { plan } from '../src/visualizer/transitions';

const BPM = 126;
const DT = 1 / 60;

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
/** The page's audio frame for a perfect clock at live beat `pos` (one phrase from beat 0). */
function audio(pos: number, intensity: number, over: Record<string, unknown> = {}): Frame['audio'] {
  const bi = Math.floor(pos);
  const ph = pos - bi;
  return Object.assign({
    time: pos * 60 / BPM, dt: DT, bpm: BPM, beatPos: pos, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: (((bi % 4) + 4) % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: 0.5, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5,
    intensity, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}

type Internals = {
  dist: number; lastVis: number; seg: { L: number; v: number }; passBeats: number;
  sparkU: { uBurstT: { value: number }; uBurstPos: { value: THREE.Vector3 } }; sparks: THREE.Points; floor: THREE.Mesh;
  gates: THREE.Mesh[]; gateU: Array<{ uOff: { value: THREE.Vector3 } }>;
} & { burstT: number; mode: string; fOff: THREE.InstancedBufferAttribute; fInfo: THREE.InstancedBufferAttribute; rOff: THREE.InstancedBufferAttribute; rInfo: THREE.InstancedBufferAttribute; u: { uGateA: { value: THREE.Vector4 }; uFloorY: { value: number } } };
function inner(s: Flythrough): Internals { return s as unknown as Internals; }

/** Run a visit from live beat `from` to live beat `to` (frames at 60 a second). `onStep` sees every frame. */
function visit(s: Flythrough, from: number, to: number, intensity: number, sceneBeatsOffset: number,
  onStep?: (pos: number, a: Frame['audio']) => void): void {
  const n = Math.round((to - from) / (DT * BPM / 60));
  const step = (to - from) / n;   // ends exactly on `to`
  for (let i = 0; i <= n; i++) {
    const pos = i === n ? to : from + i * step;
    const a = audio(pos, intensity, { onBeat: Math.floor(pos) > Math.floor(pos - step) });
    const t = (pos - from) * 60 / BPM;
    s.update({ audio: a, t, beats: pos - from + sceneBeatsOffset, travel: (pos - from) * 0.8 + sceneBeatsOffset, dt: DT, colors: colors(), variant: 0 });
    if (onStep) onStep(pos, a);
  }
}

// ---- 1. Mirrored passes cull the other side --------------------------------------------------
test('Flythrough: every pass mirrored under the floor culls the other side (its faces turn inside out)', function () {
  const s = new Flythrough();
  const rows: Array<[string, number]> = [];
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m && m.uniforms && m.uniforms.uMirror && m.uniforms.uMirror.value === 1) rows.push([o.type + ' ro' + o.renderOrder, m.side]);
  });
  assert.ok(rows.length >= 2, 'the frames and the gates are mirrored');
  const wrong = rows.filter(function (r) { return r[1] !== THREE.BackSide && r[1] !== THREE.DoubleSide; }).map(function (r) { return r[0]; });
  assert.deepEqual(wrong, []);
});

// ---- 2. Every scrolling layer comes toward the camera ------------------------------------------
// The shipped GLSL expressions, evaluated: GLSL mod() is x - y * floor(x / y).
function gmod(x: number, y: number): number { return x - y * Math.floor(x / y); }
function glsl(src: string, re: RegExp, what: string): string {
  const m = re.exec(src);
  assert.ok(m, what + ': its line is not in the shader any more; update this test with it');
  return m![1];
}
function fn(expr: string, args: string[]): (...v: unknown[]) => number {
  // The expression is a line of this repo's own shader: plain arithmetic only, nothing else is evaluated
  assert.ok(/^[A-Za-z0-9_\s.+\-*/(),]+$/.test(expr), 'not plain arithmetic: ' + expr);
  // eslint-disable-next-line no-new-func
  const f = new Function(...args, 'gmod', 'return ' + expr.replace(/\bmod\(/g, 'gmod(') + ';') as (...v: unknown[]) => number;
  return function (...v: unknown[]): number { return f(...v, gmod); };
}

test('Flythrough: the floor seams, the speed lines and the dust come toward the camera with the travel (as the frames do)', function () {
  // A frame k sits at z = -(k - vis) * 10: its z grows with the travel. Each layer's pattern must move the same way.
  const run = 37.3, dRun = 0.5;   // world units of travel, away from any wrap
  const seam = fn(glsl(FLOOR_FS, /float zw = ([^;]+);/, 'the floor seams'), ['p', 'uZoff']);
  // a seam is where zw is a multiple of 10: follow the one near p.z = -50 as uZoff grows
  const zSeam = function (u: number): number { const zw0 = seam({ z: -50 }, u); return -50 + (Math.round(zw0 / 10) * 10 - zw0) / (seam({ z: -49 }, u) - zw0); };
  const streak = fn(glsl(STREAK_VS, /float z = ([^;]+);/, 'the speed lines'), ['aS', 'span', 'uRun', 'speed']);
  const dust = fn(glsl(DUST_VS, /vec3 p = vec3\([^,]+,[^,]+, ([^;]+)\);/, 'the dust'), ['aS', 'span', 'uRun']);
  const tower = fn(glsl(TOWER_VS, /float z = ([^;]+);/, 'the monoliths'), ['aT', 'span', 'uRun']);
  const rows: Array<[string, number]> = [
    ['floor seams', zSeam(run + dRun) - zSeam(run)],
    ['speed lines', streak({ z: 0.3 }, 240, run + dRun, 1) - streak({ z: 0.3 }, 240, run, 1)],
    ['dust', dust({ z: 0.3 }, 160, run + dRun) - dust({ z: 0.3 }, 160, run)],
    ['monoliths', tower({ y: 0.3 }, 800, run + dRun) - tower({ y: 0.3 }, 800, run)],
  ];
  const away = rows.filter(function (r) { return !(r[1] > 0); }).map(function (r) { return r[0] + ' moves ' + r[1].toFixed(2); });
  assert.deepEqual(away, []);
});

test('Flythrough: a speed line is brightest at its head, the end nearest the camera', function () {
  const line = /vC = [^;]*\* \(([^()]*position\.y[^()]*)\);/.exec(STREAK_VS);
  assert.ok(line, 'the streak colour line is not in the shader any more; update this test with it');
  const glow = fn(line![1], ['position']);
  // the quad runs from z (position.y = 0) to z + len (position.y = 1): y = 1 is the end nearest the camera
  assert.ok(/z \+ position\.y \* len/.test(STREAK_VS), 'the streak geometry changed; update this test with it');
  assert.ok(glow({ y: 1 }) > glow({ y: 0 }), 'brighter at the head than at the tail');
});

// ---- 2b. The rush into a gate ------------------------------------------------------------------
test('Flythrough: the rush through a gate keeps every frame on its beat (the distance is continuous, increasing, the same each gate)', function () {
  const bad: string[] = [];
  const h = 1e-4;
  let last = warp(-20);
  let peak = 0;
  for (let d = -20 + 0.01; d < 60; d += 0.01) {
    const w = warp(d);
    if (!(w > last)) bad.push('not increasing at ' + d.toFixed(2));
    if (w - last > 0.01 * 5 + 1e-6) bad.push('jumps at ' + d.toFixed(2));
    last = w;
    const each = warp(d + 8) - warp(d);
    if (Math.abs(each - warp(8) + warp(0)) > 1e-9) bad.push('a gate of ' + each.toFixed(4) + ' at ' + d.toFixed(2));
  }
  for (const g of [-8, 0, 8, 16, 8 * 125000]) {
    const sp = (warp(g + h) - warp(g - h)) / (2 * h);
    peak = Math.max(peak, sp);
    if (Math.abs(sp - 5) > 1e-3) bad.push('speed ' + sp.toFixed(3) + ' through the gate at ' + g);
    for (const away of [2, 4, 6]) {
      const sa = (warp(g + away + h) - warp(g + away - h)) / (2 * h);
      if (Math.abs(sa - 1) > 1e-3) bad.push('speed ' + sa.toFixed(3) + ' ' + away + ' beats after the gate at ' + g);
    }
  }
  assert.deepEqual(bad, []);
  assert.equal(peak > 4.99, true);
});

// ---- 3. The beat clock -----------------------------------------------------------------------
const INTENSITIES = [0.45, 0.5, 0.55, 0.6, 0.75, 1];

for (const I of INTENSITIES) {
  test('Flythrough at intensity ' + I + ' in a groove: the frames pass on the kick (travel on the music\'s clock, no lag)', function () {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    visit(s, 16.4, 48.0, I, 0);
    const live = 48.0;
    const lag = gmod(live - inner(s).dist + 0.5, 1) - 0.5;   // beats the travel trails the live beat (mod 1)
    assert.ok(Math.abs(lag) < 1e-6, 'the travel is ' + lag.toFixed(3) + ' beat off the live beat');
    const gateLag = gmod(live - inner(s).dist + 4, 8) - 4;    // and on the 8-beat gate grid of the phrase
    assert.ok(Math.abs(gateLag) < 1e-6, 'the gates are ' + gateLag.toFixed(3) + ' beat off the phrase');
  });
}

for (const I of [0.5, 0.75, 1]) {
  test('Flythrough at intensity ' + I + ': each gate is passed once, on its downbeat', function () {
    const s = new Flythrough();
    s.enter();
    let last = inner(s).burstT;
    const fired: number[] = [];
    visit(s, 3.3, 41.0, I, 0, function (pos) {
      const b = inner(s).burstT;
      if (b < last) fired.push(pos);   // burstT is set back to 0 by a pass
      last = b;
    });
    const step = DT * BPM / 60;
    const expected = [8, 16, 24, 32, 40];
    assert.equal(fired.length, expected.length, 'passes at ' + fired.map(function (p) { return p.toFixed(2); }).join(', '));
    fired.forEach(function (p, i) { assert.ok(p >= expected[i] - 1e-9 && p < expected[i] + step + 1e-9, 'a pass at beat ' + p.toFixed(3) + ', not on ' + expected[i]); });
  });
}

test('Flythrough: a visit that began 0.4 beat later shows the same picture at the same live beat', function () {
  const runs = [16.0, 16.4].map(function (from, i) {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    visit(s, from, 48.0, 0.45, i * 7.3);   // a quiet groove; the scene's own counts differ as well
    return {
      camera: s.camera.position.toArray(),
      frames: Array.from(inner(s).fOff.array as Float32Array),
      ribs: Array.from(inner(s).rOff.array as Float32Array),
      gate: inner(s).u.uGateA.value.toArray(),
    };
  });
  const close = function (a: number[], b: number[]): boolean { return a.length === b.length && a.every(function (v, k) { return Math.abs(v - b[k]) < 1e-6; }); };
  assert.ok(close(runs[0].camera, runs[1].camera), 'camera ' + runs[0].camera + ' vs ' + runs[1].camera);
  assert.ok(close(runs[0].gate, runs[1].gate), 'gate ' + runs[0].gate + ' vs ' + runs[1].gate);
  assert.ok(close(runs[0].frames, runs[1].frames), 'frame positions differ');
  assert.ok(close(runs[0].ribs, runs[1].ribs), 'rib positions differ');
});

// ---- 3b. Every way the travel leaves the music's clock and comes back --------------------------
const GLIDE_MAX = 2.5;     // the fastest the travel may move, frames a beat (a frame a beat is normal); the drop's snap aside
const REJOIN_BEATS = 32;   // back on the clock within this many beats of the kick's return
interface Phase { beats: number; breakdown: boolean; drop?: boolean; jump?: number; stall?: number }
interface Outcome {
  frozen: string[];
  back: number; fastest: number; offBeatPasses: string[]; rejoin: number; endLag: number; visBack: string[]; offBeatVisGates: string[];
  drawnBack: string[]; gateAway: string[]; gatesDrawn: number; fastestDrawn: number; frames: number;
}
/** Play phases of the page's clock through one visit and watch the travel. */
function play(phases: Phase[]): Outcome {
  const s = new Flythrough();
  s.enter();
  const step = DT * BPM / 60;
  let pos = 3.3, origin = 0, last = NaN, back = 0, fastest = 0, lastBurst = 99, rejoin = 0;   // burstT is 99 until a pass
  const offBeatPasses: string[] = [];
  let returnAt = NaN;
  // What is DRAWN (the travel plus the kick's shove): it never moves backwards, and it crosses each gate on a beat
  let lastV = NaN;
  const visBack: string[] = [];
  const offBeatVisGates: string[] = [];
  // ... and with the rush (5x through each gate): the camera's distance down the corridor, warp(drawn travel), never
  // goes back, and the gate ahead as drawn (uGateA.z, its z from the camera) only ever comes nearer, until it is
  // passed and the next one takes its place, which happens on a beat
  let lastW = NaN, lastGz = NaN, lastGate = NaN, gatesDrawn = 0, fastestDrawn = 0, frames = 0;
  const drawnBack: string[] = [];
  const frozen: string[] = [];
  let lastDist = NaN;
  const gateAway: string[] = [];
  const watchVis = function (rel: number, tol: number = step, snap = false): void {
    const v = inner(s).lastVis;
    const w = warp(v);
    const gz = inner(s).u.uGateA.value.z;
    const gate = w * 10 - gz;   // where the gate ahead stands down the corridor (world units): which gate it is
    const offBeat = Math.min(gmod(rel, 1), 1 - gmod(rel, 1)) > tol + 1e-9;
    frames++;
    const d = inner(s).dist;
    // the drawn travel never stands still while the travel moves (a freeze is on the screen)
    if (Number.isFinite(lastDist) && d > lastDist + 1e-9 && !(v > lastV + 1e-12) && frozen.length < 3) frozen.push('still at phrase beat ' + rel.toFixed(3));
    lastDist = d;
    if (Number.isFinite(lastW)) {
      if (w < lastW - 1e-9 && drawnBack.length < 3) drawnBack.push('distance back ' + (lastW - w).toFixed(3) + ' at phrase beat ' + rel.toFixed(3));
      if (!snap) fastestDrawn = Math.max(fastestDrawn, (w - lastW) / tol);   // (the drop's snap under its flash aside)
      if (Math.abs(gate - lastGate) > 1) {      // the gate ahead was passed: the next one took its place
        gatesDrawn++;
        if (offBeat && gateAway.length < 3) gateAway.push('drawn through a gate at phrase beat ' + rel.toFixed(3));
      } else if (gz < lastGz - 1e-6 && gateAway.length < 3) {
        gateAway.push('the gate ahead moved away ' + (lastGz - gz).toFixed(3) + ' at phrase beat ' + rel.toFixed(3));
      }
    }
    lastW = w;
    lastGz = gz;
    lastGate = gate;
    if (Number.isFinite(lastV) && v < lastV - 1e-9 && visBack.length < 3) visBack.push('back ' + (lastV - v).toFixed(3) + ' at phrase beat ' + rel.toFixed(3));
    const off = Math.min(gmod(rel, 1), 1 - gmod(rel, 1));   // from the nearest beat
    if (Number.isFinite(lastV) && Math.floor(v / 8) > Math.floor(lastV / 8) && off > tol + 1e-9 && offBeatVisGates.length < 3) {
      offBeatVisGates.push('drawn past gate ' + 8 * Math.floor(v / 8) + ' at phrase beat ' + rel.toFixed(3));
    }
    lastV = v;
  };
  for (const p of phases) {
    if (p.stall) {                               // one long frame (the page clamps dt at 0.5 s; the clock keeps real time)
      pos += p.stall * BPM / 60;
      s.update({ audio: audio(pos - origin, 1, { dt: p.stall }), t: pos, beats: pos, travel: pos, dt: p.stall, colors: colors(), variant: 0 });
      last = inner(s).dist;
      watchVis(pos - origin, p.stall * BPM / 60);
    }
    if (p.jump) pos += p.jump;                   // the clock steps (a hidden page, a re-lock)
    if (p.drop) origin = pos;                    // a drop starts a new phrase where it lands
    if (!p.breakdown && !p.jump) returnAt = pos;
    const end = pos + p.beats;
    let first = true;
    while (pos < end - 1e-9) {
      const rel = pos - origin;
      const dropNow = !!p.drop && first;
      s.update({ audio: audio(rel, p.breakdown ? 0.18 : 1, { breakdown: p.breakdown, onDrop: dropNow, dropFlash: dropNow ? 1 : 0 }), t: pos, beats: pos, travel: pos, dt: DT, colors: colors(), variant: 0 });
      const d = inner(s).dist;
      if (d < last - 1e-9) back++;
      if (!dropNow && Number.isFinite(last)) fastest = Math.max(fastest, (d - last) / step);
      const b = inner(s).burstT;
      if (b < lastBurst && gmod(rel, 1) > step + 1e-9) offBeatPasses.push('gate ' + Math.round(d) + ' at phrase beat ' + rel.toFixed(3));
      lastBurst = b;
      watchVis(rel, step, dropNow);
      if (!p.breakdown && Number.isFinite(returnAt) && inner(s).mode === 'locked' && Math.abs(gmod(rel - d + 4, 8) - 4) < 1e-6) {
        rejoin = Math.max(rejoin, pos - returnAt);
        returnAt = NaN;
      }
      last = d;
      pos += step;
      first = false;
    }
  }
  const endLag = Math.abs(gmod(pos - step - origin - last + 4, 8) - 4);
  return { frozen, back, fastest, offBeatPasses, rejoin, endLag, visBack, offBeatVisGates, drawnBack, gateAway, gatesDrawn, fastestDrawn, frames };
}

test('Flythrough: every way the travel leaves the music\'s clock comes back with a bounded speed, no gate off the beat, never backwards', function () {
  const rows: Array<[string, Phase[]]> = [];
  for (const L of [1, 4, 16, 32, 64, 128]) {
    for (const finalDrop of [false, true]) {
      const ends = ' then the kick ' + (finalDrop ? 'drops back in' : 'is back without a drop');
      rows.push(['a breakdown of ' + L + ' beats' + ends,
        [{ beats: 16, breakdown: false }, { beats: L, breakdown: true }, { beats: 48, breakdown: false, drop: finalDrop }]]);
      // the same breakdown ending without a drop, broken into by a second breakdown part-way through the glide back
      const glide = play([{ beats: 16, breakdown: false }, { beats: L, breakdown: true }, { beats: 48, breakdown: false }]).rejoin || 1;
      for (const f of [0.25, 0.5, 0.75]) {
        if (glide * f < DT * BPM / 60) continue;
        rows.push(['a breakdown of ' + L + ' beats, another at ' + f + ' of the glide back,' + ends,
          [{ beats: 16, breakdown: false }, { beats: L, breakdown: true }, { beats: glide * f, breakdown: false },
            { beats: 4, breakdown: true }, { beats: 48, breakdown: false, drop: finalDrop }]]);
      }
    }
  }
  for (const j of [0.37, 3.9, 13.3, 64.6]) {
    rows.push(['the clock steps ' + j + ' beats forward in a groove', [{ beats: 16, breakdown: false }, { beats: 40, breakdown: false, jump: j }]]);
  }
  rows.push(['a breakdown at the scene\'s entry, then the kick', [{ beats: 12, breakdown: true }, { beats: 48, breakdown: false }]]);
  for (const g of [16.12, 16.3, 16.55, 16.8]) {   // the kick stops at once anywhere in a beat, the shove's peak included
    rows.push(['a sudden breakdown ' + (g - 16 + 0.3).toFixed(2) + ' into a beat', [{ beats: g, breakdown: false }, { beats: 12, breakdown: true }, { beats: 48, breakdown: false }]]);
  }
  for (const st of [0.3, 0.4, 0.5]) {
    rows.push(['a ' + st + ' s frame (a stall) in a groove', [{ beats: 16, breakdown: false }, { beats: 24, breakdown: false, stall: st }]]);
  }
  const bad: string[] = [];
  const total = { rows: rows.length, frozen: 0, frames: 0, gatesDrawn: 0, fastest: 0, fastestDrawn: 0, back: 0, drawnBack: 0, offBeat: 0 };
  for (const [name, phases] of rows) {
    const o = play(phases);
    total.frames += o.frames;
    total.frozen += o.frozen.length;
    total.gatesDrawn += o.gatesDrawn;
    total.fastest = Math.max(total.fastest, o.fastest);
    total.fastestDrawn = Math.max(total.fastestDrawn, o.fastestDrawn);
    total.back += o.back + o.visBack.length;
    total.drawnBack += o.drawnBack.length;
    total.offBeat += o.offBeatPasses.length + o.offBeatVisGates.length + o.gateAway.length;
    if (o.drawnBack.length) bad.push(name + ': the camera went back down the corridor (' + o.drawnBack.join('; ') + ')');
    if (o.frozen.length) bad.push(name + ': the drawn travel stood still while the travel moved (' + o.frozen.join('; ') + ')');
    if (o.gateAway.length) bad.push(name + ': ' + o.gateAway.join(', '));
    if (o.back) bad.push(name + ': went backwards ' + o.back + ' times');
    if (o.fastest > GLIDE_MAX + 1e-6) bad.push(name + ': moved ' + o.fastest.toFixed(2) + ' frames a beat');
    if (o.offBeatPasses.length) bad.push(name + ': ' + o.offBeatPasses.join(', '));
    if (o.rejoin > REJOIN_BEATS) bad.push(name + ': on the clock only ' + o.rejoin.toFixed(1) + ' beats after the kick');
    if (o.endLag > 1e-6) bad.push(name + ': ends ' + o.endLag.toFixed(3) + ' beat off the clock');
    if (o.visBack.length) bad.push(name + ': the drawn travel went backwards (' + o.visBack.join('; ') + ')');
    if (o.offBeatVisGates.length) bad.push(name + ': ' + o.offBeatVisGates.join(', '));
  }
  assert.ok(rows.length >= 50, rows.length + ' rows');
  console.log('TABLE ' + JSON.stringify(total));
  // the fastest the camera moves down the corridor: the rush (5x) on the fastest glide (2.5) with the shove's surge
  // (up to 3x the rate at the start of a beat): never a pop
  assert.ok(total.fastestDrawn <= 5 * (2.5 + 2) + 0.5, 'the camera moved ' + total.fastestDrawn.toFixed(1) + ' beats of distance in a beat');
  assert.deepEqual(bad, []);
});

test('Flythrough: a long frame (0.3 to 0.5 s, which the page passes on whole) is not taken for a clock step: the groove stays locked', function () {
  const bad: string[] = [];
  for (const st of [0.3, 0.4, 0.5]) {
    const s = new Flythrough();
    s.enter();
    visit(s, 16.0, 24.3, 1, 0);
    const pos = 24.3 + st * BPM / 60;
    s.update({ audio: audio(pos, 1, { dt: st }), t: 9, beats: pos, travel: pos, dt: st, colors: colors(), variant: 0 });
    if (inner(s).mode !== 'locked') bad.push(st + ' s: mode ' + inner(s).mode);
    const lag = Math.abs(gmod(pos - inner(s).dist + 4, 8) - 4);
    if (lag > 1e-6) bad.push(st + ' s: ' + lag.toFixed(3) + ' beat off the clock');
  }
  assert.deepEqual(bad, []);
});

test('Flythrough: a glide that starts just short of a gate lands it on the next beat, not two beats on for a downbeat', function () {
  const s = new Flythrough();
  const seg = (s as unknown as { segment(d: number, l: number, speed: number, downbeat: boolean): void });
  const rows: string[] = [];
  for (const short of [0.02, 0.05, 0.1, 0.2]) {
    for (const l of [5.5, 5.9, 6.0, 6.2]) {   // beat 8 (a downbeat) is two beats on from beat 6
      seg.segment.call(s, 16 - short, l, 1, true);
      const L = inner(s).seg.L;
      if (L !== Math.floor(l) + 1) rows.push(short + ' short at beat ' + l + ': lands on beat ' + L + ' at ' + inner(s).seg.v.toFixed(3) + ' frames a beat');
    }
  }
  assert.deepEqual(rows, []);
});

// ---- 3c. What the far plane would cut, and whether a gate's sparks reach the screen -------------
test('Flythrough: the far plane lies beyond everything each stream draws, to the end of its rise and fade (nothing is cut by it)', function () {
  const s = new Flythrough();
  s.enter();
  s.resize(1920, 1080);
  // The monoliths: from the shipped GLSL (their span and where they start) and the scene's own instances
  const span = Number(glsl(TOWER_VS, /float span = ([0-9.]+);/, 'the monoliths\' span'));
  const z0 = Number(glsl(TOWER_VS, /float z = ([0-9.]+) - mod\(/, 'where the monoliths start'));
  let geo: THREE.BufferGeometry | null = null;
  s.scene.traverse(function (o) { const g = (o as THREE.Mesh).geometry; if (g && g.getAttribute('aT') && !geo) geo = g; });
  const aT = geo!.getAttribute('aT'), aU = geo!.getAttribute('aU');
  let xMax = 0, hMax = 0, dMax = 0;
  for (let i = 0; i < aT.count; i++) { xMax = Math.max(xMax, Math.abs(aT.getX(i)) + aT.getZ(i) / 2); hMax = Math.max(hMax, aU.getX(i)); dMax = Math.max(dMax, aT.getW(i)); }
  const rows: Record<string, number> = {};
  const far = function (name: string, pts: THREE.Vector3[]): void {
    for (const p of pts) rows[name] = Math.max(rows[name] || 0, -p.clone().applyMatrix4(s.camera.matrixWorldInverse).z);
  };
  visit(s, 16.0, 60.0, 1, 0, function (pos) {
    if (Math.round(pos * 60) % 7) return;
    const fy = inner(s).u.uFloorY.value;
    const zFar = z0 - span - dMax / 2;
    const tw: THREE.Vector3[] = [];
    for (const x of [-xMax, xMax]) for (const y of [fy - hMax, fy, fy + hMax]) tw.push(new THREE.Vector3(x, y, zFar));
    far('monoliths (and their mirror images)', tw);
    const fl = inner(s).floor;
    fl.updateMatrixWorld();
    const bb = new THREE.Box3().setFromObject(fl);
    far('floor', [new THREE.Vector3(bb.min.x, fy, bb.min.z), new THREE.Vector3(bb.max.x, fy, bb.min.z)]);
    const ro = inner(s).rOff.array as Float32Array;
    const rb: THREE.Vector3[] = [];
    for (let i = 0; i < ro.length; i += 3) for (const x of [-50, 50]) rb.push(new THREE.Vector3(ro[i] + x, fy + 30, ro[i + 2]));
    far('ribs', rb);
    const gb: THREE.Vector3[] = [];
    inner(s).gates.forEach(function (g, j) { if (g.visible) { const o = inner(s).gateU[j].uOff.value; for (const x of [-40, 40]) gb.push(new THREE.Vector3(o.x + x, o.y + 10, o.z - 4)); } });
    far('gates', gb);
  });
  const bad = Object.keys(rows).filter(function (k) { return !(rows[k] < s.camera.far); }).map(function (k) { return k + ' reaches ' + rows[k].toFixed(0) + ', the far plane is at ' + s.camera.far; });
  console.log('FAR ' + s.camera.far + ' ' + JSON.stringify(Object.keys(rows).map(function (k) { return k + ' ' + rows[k].toFixed(0); })));
  assert.deepEqual(bad, []);
});

/** Where spark i is t seconds after a pass: the same sums as SPARK_VS (checked against its lines below). */
function sparkAt(a: number[], t: number, burst: THREE.Vector3, floorY: number): THREE.Vector3 {
  const ang = a[0] * 6.2831853;
  const dir = [Math.cos(ang) * 1.8, Math.sin(ang)];
  const k = 1.6 + a[3] * 1.4;
  const e = (1 - Math.exp(-k * t)) / k;
  const ahead = (50 + a[2] * 30) * (1 - Math.exp(-(5.5 + a[3] * 2) * t));
  const side = 1.2 + a[1] * 2.5 + (6 + a[1] * 22) * e;
  const p = new THREE.Vector3(burst.x + dir[0] * side, burst.y + dir[1] * side - 4 * t * t, burst.z - ahead);
  p.y = Math.max(p.y, floorY + 0.1);
  return p;
}
test('Flythrough: the sparks of a gate pass reach the screen at 120 to 132 BPM, ahead of the camera, and the camera flies through them', function () {
  for (const line of ['float e = (1.0 - exp(-k * t)) / k;', 'float ahead = (50.0 + aS.z * 30.0) * (1.0 - exp(-(5.5 + aS.w * 2.0) * t));',
    'vec3 p = uBurstPos + vec3(dir * (1.2 + aS.y * 2.5 + (6.0 + aS.y * 22.0) * e), -ahead);', 'p.y -= 4.0 * t * t;']) {
    assert.ok(SPARK_VS.indexOf(line) >= 0, 'SPARK_VS changed (' + line + '): update sparkAt() with it');
  }
  const rows: string[] = [];
  const counts: string[] = [];
  for (const bpm of [120, 126, 132]) {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    const aS = inner(s).sparks.geometry.getAttribute('aS');
    const seen = new Set<number>(), through = new Set<number>(), ahead1 = new Set<number>();
    const step = DT * bpm / 60;
    let passedAt = NaN;
    for (let pos = 13.3; pos < 23; pos += step) {
      s.update({ audio: audio(pos, 1, { bpm, time: pos * 60 / bpm }), t: pos * 60 / bpm, beats: pos, travel: pos, dt: DT, colors: colors(), variant: 0 });
      const T = inner(s).sparkU.uBurstT.value;
      if (T >= 2.6) continue;
      if (!Number.isFinite(passedAt)) passedAt = pos;
      s.camera.updateMatrixWorld();
      const fy = inner(s).u.uFloorY.value;
      for (let i = 0; i < aS.count; i++) {
        const p = sparkAt([aS.getX(i), aS.getY(i), aS.getZ(i), aS.getW(i)], T, inner(s).sparkU.uBurstPos.value, fy);
        const v = p.clone().applyMatrix4(s.camera.matrixWorldInverse);
        const c = p.clone().project(s.camera);
        const inside = v.z < -s.camera.near && Math.abs(c.x) <= 1 && Math.abs(c.y) <= 1;
        if (inside && T < 2.2) seen.add(i);
        if (inside && pos - passedAt < 1) ahead1.add(i);
        if (seen.has(i) && v.z > 0 && T < 2.2) through.add(i);
      }
    }
    counts.push(bpm + ' BPM: ' + seen.size + ' of ' + aS.count + ' on screen, ' + ahead1.size + ' ahead in the first beat, ' + through.size + ' flown through');
    if (seen.size < aS.count * 0.5) rows.push(bpm + ' BPM: only ' + seen.size + ' sparks on screen');
    if (ahead1.size < aS.count * 0.3) rows.push(bpm + ' BPM: only ' + ahead1.size + ' ahead of the camera in the first beat');
    if (through.size < aS.count * 0.2) rows.push(bpm + ' BPM: the camera flies through only ' + through.size);
  }
  console.log('SPARKS ' + counts.join('; '));
  assert.deepEqual(rows, []);
});

// ---- 4. Robust whatever the frame holds -------------------------------------------------------
const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio(20.3, 0, { bpm: 0, kick: 0, beat: 0 }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio(20.3, NAN, { beatPos: NAN, beatPhase: NAN, bpm: NAN, beatIndex: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['a breakdown', { audio: audio(20.3, 0.18, { breakdown: true }) }],
  ['a drop', { audio: audio(0, 1, { onDrop: true, dropFlash: 1, beatIndex: 0, beatPhase: 0 }) }],
  ['hours into a set', { t: 4e4, beats: 9e4, travel: 9e4, audio: audio(1e6 + 0.3, 0.9) }],
  // its own exit and entrance, whatever their fields hold
  ['its own exit at its end', { own: true, moment: 'break', exit: 1, arrive: 1, moveBeats: 8 }],
  ['its own entrance at its start, on a drop', { own: true, moment: 'drop', exit: 0, arrive: 0, moveBeats: 1, audio: audio(0, 1, { onDrop: true, dropFlash: 1, beatIndex: 0, beatPhase: 0 }) }],
  ['its own move with NaN fields', { own: true, moment: 'break', exit: NAN, arrive: NAN, moveBeats: NAN }],
  ['its own entrance with no beats', { own: true, moment: 'phrase', exit: 0, arrive: 0.5, moveBeats: 0 }],
  ['its own entrance with a huge length', { own: true, moment: 'phrase', exit: 0, arrive: 0.5, moveBeats: 1e9 }],
  ['its own move out of range', { own: true, moment: 'return', exit: -3, arrive: 7, moveBeats: -2 }],
];
function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements)
    : [];
}
for (const [name, over] of ROWS) {
  test('Flythrough update() with ' + name + ': no throw, every uniform and instance value finite', function () {
    const s = new Flythrough();
    s.enter();
    s.resize(1920, 1080);
    const base = { audio: audio(20.3, 0.9), t: 10, beats: 20, travel: 20, dt: DT, colors: colors(), variant: 0 };
    for (let i = 0; i < 3; i++) s.update(Object.assign({}, base, over) as Frame);
    const bad: string[] = [];
    s.scene.traverse(function (o) {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!m || !m.uniforms) return;
      for (const k of Object.keys(m.uniforms)) if (numbers(m.uniforms[k].value).some(function (n) { return !Number.isFinite(n); })) bad.push(k);
    });
    const arrays = [inner(s).fOff.array, inner(s).fInfo.array, inner(s).rOff.array, inner(s).rInfo.array] as Float32Array[];
    arrays.forEach(function (arr) { if (Array.from(arr).some(function (n) { return !Number.isFinite(n); })) bad.push('instances'); });
    if (!s.camera.position.toArray().every(Number.isFinite)) bad.push('camera');
    assert.deepEqual(Array.from(new Set(bad)), []);
  });
}

// ---- 5. Its own exit and entrance: the corridor's lights (transitions-interface.md) -------------------------------
function stub(name: string, kind: Kind, moves?: Moves): Scene {
  return { name, kind, moves, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}

test('Flythrough: its moves are taken by the engine as declared (lights out at a breakdown, ignition coming in; between two tracks its lights out too)', function () {
  const fly = new Flythrough();
  const rest = stub('rest', 'break'), peak = stub('peak', 'peak');
  const r = function () { return 0.3; };
  const rows: Array<[string, Moment, Scene, Scene, Record<string, unknown>]> = [
    ['leaving at a breakdown', 'break', fly, rest, { outOwn: true, out: 8, style: 'fade' }],
    ['leaving between two tracks', 'phrase', fly, peak, { outOwn: true, out: 8, style: 'fade', outMoment: 'break' }],
    ['coming in on a drop', 'drop', rest, fly, { inOwn: true, into: 1, style: 'cut', beats: 1 }],
    ['coming in at a return', 'return', rest, fly, { inOwn: true, into: 3, style: 'fade' }],
    ['coming in at a phrase', 'phrase', peak, fly, { inOwn: true, into: 6, style: 'fade', beats: 8 }],
  ];
  const bad: string[] = [];
  for (const [name, m, from, to, want] of rows) {
    const pl = plan(m, from, to, r, null) as unknown as Record<string, unknown>;
    for (const k of Object.keys(want)) if (pl[k] !== want[k]) bad.push(name + ': ' + k + ' ' + pl[k] + ' (want ' + want[k] + ')');
  }
  assert.deepEqual(bad, []);
});

/** Every number the scene hands the GPU: every uniform of every material, which meshes are drawn, the instances, the camera. */
function snap(s: Flythrough): number[] {
  const out: number[] = [];
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    out.push(o.visible ? 1 : 0);
    if (!m || !m.uniforms) return;
    for (const k of Object.keys(m.uniforms).sort()) for (const n of numbers(m.uniforms[k].value)) out.push(n);
  });
  for (const arr of [inner(s).fOff.array, inner(s).fInfo.array, inner(s).rOff.array, inner(s).rInfo.array] as Float32Array[]) for (const n of arr) out.push(n);
  for (const n of s.camera.position.toArray()) out.push(n);
  out.push(s.camera.fov);
  return out;
}
function firstDiff(a: number[], b: number[]): string {
  if (a.length !== b.length) return 'length ' + a.length + ' vs ' + b.length;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return 'value ' + i + ': ' + a[i] + ' vs ' + b[i];
  return '';
}
type Move = Partial<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>>;
/**
 * Plays scenes side by side on one clock at 60 frames a second, live beats `from` to `to` at `bpm`; `move(pos)` gives
 * each scene's change fields (null: a frame without them, as before the contract), `music(pos)` the audio's extras.
 */
function side(scenes: Flythrough[], from: number, to: number, bpm: number, move: (pos: number, k: number) => Move | null,
  music: (pos: number) => Record<string, unknown>, onFrame: (pos: number) => void, dtAt?: (i: number) => number): void {
  const step = bpm / 60 / 60;
  const n = Math.round((to - from) / step);
  for (let i = 0; i <= n; i++) {
    const pos = from + (to - from) * i / n;
    const dt = dtAt ? dtAt(i) : DT;
    const a = audio(pos, 0.9, Object.assign({ bpm, time: pos * 60 / bpm, dt }, music(pos)));
    scenes.forEach(function (s, k) {
      const f = { audio: a, t: pos * 60 / bpm, beats: pos, travel: pos * 0.8, dt, colors: colors(), variant: 0 } as Frame;
      const m = move(pos, k);
      s.update(m ? Object.assign(f, AT_REST, m) : f);
    });
    onFrame(pos);
  }
}
function fresh(n: number): Flythrough[] {
  const r: Flythrough[] = [];
  for (let i = 0; i < n; i++) { const s = new Flythrough(); s.enter(); s.resize(1920, 1080); r.push(s); }
  return r;
}

test('Flythrough: at rest (AT_REST, or an own move at exit 0 and arrive 1) it hands the GPU exactly its usual numbers, frame for frame', function () {
  // 0: the usual frame (no change fields); 1: AT_REST; 2, 3: an own exit and an own entrance at their resting ends
  const s = fresh(4);
  const moves: Array<Move | null> = [null, {}, { own: true, moment: 'break', moveBeats: 8, exit: 0, arrive: 1 }, { own: true, moment: 'phrase', moveBeats: 6, exit: 0, arrive: 1 }];
  const bad: string[] = [];
  // a groove, a breakdown and the kick back: the usual picture through all of the scene's own modes
  side(s, 12.3, 60, 126, function (_p, k) { return moves[k]; }, function (p) { return { breakdown: p > 30 && p < 44 }; }, function (p) {
    const ref = snap(s[0]);
    for (let k = 1; k < 4; k++) { const d = firstDiff(ref, snap(s[k])); if (d && bad.length < 5) bad.push('scene ' + k + ' at beat ' + p.toFixed(2) + ': ' + d); }
  });
  assert.deepEqual(bad, []);
});

test('Flythrough: an own exit run 0 to 0.6 and back to 0 leaves it exactly as if it had never moved, frame for frame', function () {
  for (const bpm of [120, 174]) {
    const s = fresh(2);
    const start = 20, turn = start + 0.6 * 8, back = turn + 0.6 * 8 / Math.max(1, 0.6 * 8 / 4);
    const exitAt = function (p: number): number { return p < start ? 0 : p < turn ? (p - start) / 8 : Math.max(0, 0.6 - (p - turn) * Math.max(1, 0.6 * 8 / 4) / 8); };
    let moved = 0, after = 0, home = false;
    const bad: string[] = [];
    side(s, 8, back + 24, bpm, function (p, k) {
      if (k === 0) return {};
      const e = exitAt(p);
      return p >= start && p <= back && e > 0 ? { own: true, moment: 'break', moveBeats: 8, exit: e, arrive: 1 } : {};
    }, function (p) { return { breakdown: p >= start && p < turn, intensity: p >= start && p < turn ? 0.2 : 0.9 }; }, function (p) {
      const d = firstDiff(snap(s[0]), snap(s[1]));
      if (p > start + 0.5 && p < back - 0.5 && d) moved++;
      home = home || (p > turn && exitAt(p) === 0);   // back at exactly 0: from here on, the same
      if (home) { after++; if (d && bad.length < 5) bad.push(bpm + ' BPM, beat ' + p.toFixed(2) + ': ' + d); }
    });
    assert.ok(moved > 100, bpm + ' BPM: the exit shows (' + moved + ' frames differ)');
    assert.ok(after > 100);
    assert.deepEqual(bad, []);
  }
});

test('Flythrough: an own entrance run 0 to 0.4 and back to 0 is as if it never moved, then comes in the same, frame for frame', function () {
  for (const bpm of [120, 174]) {
    const s = fresh(2);
    // 1 holds at arrive 0 (the arriving show waiting through the leaving one's exit); 0 goes to 0.4 and back first
    const start = 20, turn = start + 0.4 * 6, back = turn + 0.4 * 6, go = back + 8;
    const arriveAt = function (p: number, k: number): number {
      if (p >= go) return Math.min(1, (p - go) / 6);
      if (k === 1 || p < start) return 0;
      return p < turn ? (p - start) / 6 : Math.max(0, 0.4 - (p - turn) / 6);
    };
    let moved = 0, after = 0, home = false;
    const bad: string[] = [];
    side(s, 8, go + 14, bpm, function (p, k) {
      const ar = arriveAt(p, k);
      return ar < 1 ? { own: true, moment: 'phrase', moveBeats: 6, exit: 0, arrive: ar } : {};
    }, function () { return {}; }, function (p) {
      const d = firstDiff(snap(s[0]), snap(s[1]));
      if (p > start + 0.5 && p < back - 0.5 && d) moved++;
      home = home || (p > turn && arriveAt(p, 0) === 0);   // back at exactly 0: from here on, the same
      if (home) { after++; if (d && bad.length < 5) bad.push(bpm + ' BPM, beat ' + p.toFixed(2) + ': ' + d); }
    });
    assert.ok(moved > 50, bpm + ' BPM: the entrance shows (' + moved + ' frames differ)');
    assert.ok(after > 100);
    assert.deepEqual(bad, []);
  }
});

test('Flythrough: lights out ends dark with every gate sunk under the floor and the light in the core; arrive 0 begins there', function () {
  const FLOOR = -0.42 * 8 - 9.6;
  const ends: Array<[string, Move]> = [
    ['exit 1', { own: true, moment: 'break', moveBeats: 8, exit: 1, arrive: 1 }],
    ['arrive 0, a drop', { own: true, moment: 'drop', moveBeats: 1, exit: 0, arrive: 0 }],
    ['arrive 0, a phrase', { own: true, moment: 'phrase', moveBeats: 6, exit: 0, arrive: 0 }],
  ];
  const bad: string[] = [];
  for (const [name, m] of ends) {
    const s = fresh(1)[0];
    side([s], 10, 30, 126, function (p) { return p > 20 ? m : {}; }, function () { return {}; }, function () { /* */ });
    const u = (s as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
    const L = u.uLights.value, W = u.uLitW.value;
    for (let ahead = -40; ahead <= 1000; ahead += 1) if (litBase(L, W, ahead) !== 0) { bad.push(name + ': lit ' + litBase(L, W, ahead) + ' at ' + ahead); break; }
    if (L.w !== 1) bad.push(name + ': gathered ' + L.w);
    const fi = inner(s).fInfo.array as Float32Array, ri = inner(s).rInfo.array as Float32Array;
    for (let i = 0; i < 2; i++) if (fi[i * 4] !== 0) bad.push(name + ': outline ' + i + ' ' + fi[i * 4]);
    for (let i = 0; i < ri.length; i += 4) if (ri[i] !== 0) { bad.push(name + ': rib ' + i / 4 + ' ' + ri[i]); break; }
    inner(s).gateU.forEach(function (g, j) {
      const u = g as unknown as { uOn: { value: number }; uSink: { value: number }; uOff: { value: THREE.Vector3 } };
      if (u.uOn.value !== 0) bad.push(name + ': gate ' + j + ' lit ' + u.uOn.value);
      // the logo stands 8.17 above its centre: sunk, its top is under the floor
      if (!(u.uOff.value.y - u.uSink.value + 8.17 < FLOOR)) bad.push(name + ': gate ' + j + ' not under the floor');
    });
  }
  assert.deepEqual(bad, []);
});

/** The lights (with their flare) at each distance ahead, every 2 world units out to the far plane. */
function lights(s: Flythrough): number[] {
  const u = (s as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
  const r: number[] = [];
  for (let ahead = 0; ahead <= 1000; ahead += 2) r.push(lightsOn(u.uLights.value, u.uLitW.value, ahead));
  return r;
}
const TEMPI = [120, 128, 140, 174];
// Each moment's own move as the page plays it: exit and arrive linear in beats, a stall and frames of dt 0 inside it;
// the call-off runs the exit back at the page's speed (4 beats at most)
// `step`: the most a light may change in one frame (at least 3 frames to come on or go out, a drop's at least 2)
const MOVES: Array<{ name: string; beats: number; field: 'exit' | 'arrive'; moment: Moment; back?: number; step: number }> = [
  { name: 'lights out at a breakdown', beats: 8, field: 'exit', moment: 'break', step: 0.34 },
  { name: 'lights out called off at 0.6', beats: 8, field: 'exit', moment: 'break', back: 0.6, step: 0.34 },
  { name: 'ignition on a drop', beats: 1, field: 'arrive', moment: 'drop', step: 0.5 },
  { name: 'ignition at a return', beats: 3, field: 'arrive', moment: 'return', step: 0.34 },
  { name: 'ignition at a return beside an own exit', beats: 12 / 7, field: 'arrive', moment: 'return', step: 0.34 },
  { name: 'ignition at a phrase', beats: 6, field: 'arrive', moment: 'phrase', step: 0.34 },
];

test('Flythrough: a whole own exit and entrance is finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const bad: string[] = [];
  for (const bpm of TEMPI) for (const mv of MOVES) {
    const s = fresh(1)[0];
    const start = 16, len = mv.back ? mv.beats * mv.back * 2 : mv.beats;
    // exit, or arrive: linear in beats; a call-off runs it back as fast as it came
    const value = function (p: number): number {
      const x = (p - start) / mv.beats;
      return mv.back ? (x < mv.back ? x : Math.max(0, 2 * mv.back - x)) : Math.min(1, x);
    };
    let fovLo = 999, fovHi = -999;
    side([s], 8, start + len + 4, bpm, function (p) {
      if (p < start || p > start + len) return {};
      const v = Math.max(0, Math.min(1, value(p)));
      return mv.field === 'exit' ? { own: true, moment: mv.moment, moveBeats: mv.beats, exit: v, arrive: 1 } : { own: true, moment: mv.moment, moveBeats: mv.beats, exit: 0, arrive: v };
    }, function (p) { return mv.moment === 'drop' && Math.abs(p - start) < 1e-9 ? { onDrop: true, dropFlash: 1 } : {}; }, function () {
      const v = snap(s);
      if (v.some(function (n) { return !Number.isFinite(n); })) bad.push(mv.name + ' at ' + bpm + ': not finite');
      const ri = inner(s).rInfo.array as Float32Array, fi = inner(s).fInfo.array as Float32Array;
      for (let i = 0; i < ri.length; i += 4) if (ri[i] < 0 || ri[i] > 12) { bad.push(mv.name + ' at ' + bpm + ': rib ' + ri[i]); break; }
      for (let i = 0; i < fi.length; i += 4) if (fi[i] < 0 || fi[i] > 12) { bad.push(mv.name + ' at ' + bpm + ': outline ' + fi[i]); break; }
      inner(s).gateU.forEach(function (g) {
        const u = g as unknown as { uOn: { value: number }; uSink: { value: number } };
        if (u.uOn.value < 0 || u.uOn.value > 2.61 || u.uSink.value < 0 || u.uSink.value > 20) bad.push(mv.name + ' at ' + bpm + ': gate ' + u.uOn.value + ' ' + u.uSink.value);
      });
      fovLo = Math.min(fovLo, s.camera.fov); fovHi = Math.max(fovHi, s.camera.fov);
    }, function (i) { return i % 7 === 3 ? 0 : i === 40 ? 0.5 : DT; });
    if (fovLo < 50 || fovHi > 110) bad.push(mv.name + ' at ' + bpm + ': fov ' + fovLo.toFixed(1) + '..' + fovHi.toFixed(1));
  }
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 8), []);
});

test('Flythrough: in its own moves no light comes on or goes out in one frame, at 120 to 174 BPM (a drop within two)', function () {
  const rows: string[] = [];
  const bad: string[] = [];
  for (const mv of MOVES) {
    let worst = 0, where = '';
    // an entrance also from off the beat (after a leaving show's own exit), at the fastest tempo
    const runs: Array<[number, number]> = [];
    for (const bpm of TEMPI) runs.push([bpm, 0]);
    if (mv.field === 'arrive') runs.push([174, 2 / 7], [174, 0.64]);
    for (const [bpm, ph] of runs) {
      const s = fresh(1)[0];
      const start = 16 + ph, len = mv.back ? mv.beats * mv.back * 2 : mv.beats;
      let last: number[] | null = null;
      side([s], 12, start + len + 1, bpm, function (p) {
        // outside its run the move holds its ends, as the page does (an entrance waits at 0, an exit leaves at 1)
        const x = Math.max(0, (p - start) / mv.beats);
        // the call-off runs back at the page's speed: max(1, done / 4) beats a beat
        const v = mv.back ? (x < mv.back ? x : Math.max(0, mv.back - (x - mv.back) * Math.max(1, mv.back * mv.beats / 4))) : Math.min(1, x);
        return mv.field === 'exit' ? { own: true, moment: mv.moment, moveBeats: mv.beats, exit: v, arrive: 1 } : { own: true, moment: mv.moment, moveBeats: mv.beats, exit: 0, arrive: v };
      }, function () { return {}; }, function (p) {
        const now = lights(s);
        if (last) for (let i = 0; i < now.length; i++) if (Math.abs(now[i] - last[i]) > worst) { worst = Math.abs(now[i] - last[i]); where = bpm + ' BPM from ' + ph.toFixed(2) + ', beat ' + (p - start).toFixed(3) + ' of the move, ' + i * 2 + ' ahead'; }
        last = now;
      });
    }
    rows.push(mv.name + ' ' + worst.toFixed(3) + ' (' + where + ')');
    if (worst > mv.step) bad.push(mv.name + ': a light changes by ' + worst.toFixed(3) + ' in one frame (bound ' + mv.step + ')');
  }
  console.log('# fastest light change in one frame: ' + rows.join('; '));
  assert.deepEqual(bad, [], rows.join('; '));
});

// ---- 6. Every beat-shaped part of its moves is on the MUSIC's beat, whatever beat the move starts on ----------------
// After a leaving show's own exit the entrance starts off the beat (Galaxy's return: 16/7 beats in; a 4-beat own phrase
// exit: 40/11). The ignition's leaps and flares must still land on the music's beats; the exit's parts are not
// beat-shaped, so they must not depend on where the move starts at all.
const PHASES = [0, 2 / 7, 0.64];
type Lv = { u: { uLights: { value: THREE.Vector4 } } };
test('Flythrough: the ignition leaps and flares on the music\'s beats, whatever beat its entrance starts on', function () {
  const ENTRANCES: Array<{ name: string; B: number; moment: Moment }> = [
    { name: 'drop', B: 1, moment: 'drop' }, { name: 'return beside an own exit', B: 12 / 7, moment: 'return' },
    { name: 'return', B: 3, moment: 'return' }, { name: 'phrase', B: 6, moment: 'phrase' },
  ];
  const bad: string[] = [];
  let leaps = 0, peaks = 0;
  for (const bpm of [120, 174]) for (const e of ENTRANCES) for (const ph of PHASES) {
    const s = fresh(1)[0];
    const start = 16 + ph, end = start + e.B, frame = bpm / 3600;
    const ys: number[] = [], zs: number[] = [], ps: number[] = [];
    side([s], 12, end + 1, bpm, function (p) {
      const ar = Math.max(0, Math.min(1, (p - start) / e.B));
      return { own: true, moment: e.moment, moveBeats: e.B, exit: 0, arrive: ar };
    }, function () { return {}; }, function (p) {
      const L = (s as unknown as Lv).u.uLights.value;
      ys.push(L.y); zs.push(L.z); ps.push(p);
    });
    const tag = e.name + ' from ' + ph.toFixed(3) + ' of a beat at ' + bpm + ' BPM';
    // a leap: the front's step per frame grows again (the move's own start aside); it must cross a whole beat
    // (a restart can span two frames: the frame that crosses the beat carries only part of the new step; count its first)
    const leapAt: number[] = [];
    let was = false;
    for (let i = 2; i < ys.length; i++) {
      const a = ys[i - 1] - ys[i - 2], b = ys[i] - ys[i - 1];
      // (both steps wholly inside the move: the frame that holds its start is only part of a step)
      const grows = b > 1e-9 && b > a * 1.05 && ps[i - 2] >= start - 1e-9 && ps[i] < end;
      if (grows && !was) {
        // the step that grows is the frame's from ps[i - 1] to ps[i]: a whole beat must lie in it (either end counts)
        const k = Math.ceil(ps[i - 1] - 1e-9);
        leaps++; leapAt.push(k);
        if (k > ps[i] + 1e-9) bad.push(tag + ': a leap at ' + ps[i].toFixed(3) + ', off the beat');
      }
      was = grows;
    }
    for (let k = Math.floor(start) + 1; k < end - 1e-9; k++) if (leapAt.indexOf(k) < 0) bad.push(tag + ': no leap on beat ' + k);
    // a flare's peak: within a frame of a whole beat
    for (let i = 1; i + 1 < zs.length; i++) {
      if (zs[i] > 0.01 && zs[i] > zs[i - 1] && zs[i] >= zs[i + 1]) {
        peaks++;
        if (Math.abs(ps[i] - Math.round(ps[i])) > frame + 1e-9) bad.push(tag + ': a flare peaks at ' + ps[i].toFixed(3) + ', off the beat');
      }
    }
  }
  assert.ok(leaps > 20 && peaks > 10, leaps + ' leaps, ' + peaks + ' flare peaks seen');
  assert.deepEqual(bad.slice(0, 8), []);
});

test('Flythrough: lights out is not beat-shaped: it draws the same whatever beat it starts on', function () {
  const curves: number[][] = [];
  for (const ph of PHASES) {
    const s = fresh(1)[0];
    const start = 16 + ph, c: number[] = [];
    side([s], 12, start + 9, 126, function (p) {
      const ex = Math.max(0, Math.min(1, (p - start) / 8));
      return { own: true, moment: 'break', moveBeats: 8, exit: ex, arrive: 1 };
    }, function () { return {}; }, function (p) {
      const L = (s as unknown as Lv).u.uLights.value;
      if (p >= start && p <= start + 8) c.push(L.x, L.w);
    });
    curves.push(c);
  }
  // the same samples of the move (each run's frames are the move's own beats, shifted by the phase)
  const n = Math.min(curves[0].length, curves[1].length, curves[2].length);
  let worst = 0;
  for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(curves[0][i] - curves[1][i]), Math.abs(curves[0][i] - curves[2][i]));
  assert.ok(n > 400 && worst < 0.02, n + ' samples, worst difference ' + worst);
});

// ---- 7. The ignition run forward, called off, and resumed (the gate's r2 m2 and m3) ----------------------------------
// arrive advancing, falling (a called-off or interrupted entrance runs back), and falling then advancing again, from
// five beat phases at 174 BPM: no light changes faster than the bound; while arrive falls the front never moves forward
// and no flare rises; an entrance ending just after a beat lets its flare go without a jump.
test('Flythrough: the ignition forward, called off and resumed: nothing pops, the retreat only retreats, no flare fires in it', function () {
  const bad: string[] = [];
  const rows: string[] = [];
  const bpm = 174, rate = function (B: number, at: number): number { return Math.max(1, at * B / 4) / B; };
  for (const B of [1, 12 / 7, 3, 6]) for (const ph of [0, 0.08, 2 / 7, 0.38, 0.64]) for (const kind of ['forward', 'calloff', 'resume', 'twice']) {
    const s = fresh(1)[0];
    const start = 16 + ph;
    // arrive as the director moves it: forward 1/B a beat; called off at 0.7, back at its undo speed; resumed at 0.3
    // the turns: called off at 0.7; resumed at 0.3; ('twice') called off again at 0.9, after it passed where it first turned
    const turns = kind === 'forward' ? [] : kind === 'calloff' ? [0.7] : kind === 'resume' ? [0.7, 0.3] : [0.7, 0.3, 0.9];
    let ar = 0, dir = 1, last = start;
    const at: Array<[number, number]> = [];
    side([s], 12, start + 3 * B + 8, bpm, function (p) {
      const db = Math.max(0, p - Math.max(last, start)); last = Math.max(last, p);
      if (p > start) {
        if (dir > 0) { ar = Math.min(1, ar + db / B); if (at.length < turns.length && ar >= turns[at.length]) { dir = -1; at.push([p, ar]); } }
        else { ar = Math.max(0, ar - db * rate(B, 0.7)); if (at.length < turns.length && ar <= turns[at.length]) { dir = 1; at.push([p, ar]); } }
      }
      return { own: true, moment: 'return', moveBeats: B, exit: 0, arrive: ar };
    }, function () { return {}; }, (function () {
      let prevAr = 0, prevY = -1, prevZ = 0, prevL: number[] | null = null;
      return function () {
        const u = (s as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
        const L = u.uLights.value, W = u.uLitW.value;
        const now: number[] = [];
        for (let a = 0; a <= 1000; a += 5) now.push(lightsOn(L, W, a));
        const tag = 'B ' + B.toFixed(2) + ' from ' + ph.toFixed(2) + ' ' + kind + ' at arrive ' + ar.toFixed(3);
        if (prevL) {
          let w = 0; for (let i = 0; i < now.length; i++) w = Math.max(w, Math.abs(now[i] - prevL[i]));
          if (w > (B <= 1 ? 0.5 : 0.34)) bad.push(tag + ': a light changes by ' + w.toFixed(3) + ' in one frame');
        }
        if (ar < prevAr && ar > 0) {
          if (L.y > prevY + 1e-9) bad.push(tag + ': the front moves forward while arrive falls');
          if (L.z > prevZ + 1e-9) bad.push(tag + ': a flare rises while arrive falls');
        }
        prevAr = ar; prevY = L.y; prevZ = L.z; prevL = now;
      };
    })());
    rows.push(B.toFixed(2) + '/' + ph.toFixed(2) + '/' + kind);
  }
  assert.ok(rows.length === 80);
  assert.deepEqual(Array.from(new Set(bad)).slice(0, 10), []);
});

test('Flythrough: enter() starts an entrance fresh, whatever an earlier one left (a called-off return cut short, then a drop)', function () {
  const [a, b] = fresh(2);
  // a: a return's ignition called off at 0.7 and left mid-retreat: the show leaves the screen, no more updates
  side([a], 12, 20, 174, function (p) {
    const ar = p < 16 ? 0 : p < 18.1 ? Math.min(1, (p - 16) / 3) : Math.max(0, 0.7 - (p - 18.1) / 3);
    return { own: true, moment: 'return', moveBeats: 3, exit: 0, arrive: ar };
  }, function () { return {}; }, function () { /* */ });
  a.enter(); b.enter();
  // both come in again on a drop whose first seen frame is already a little way in: the lights must match frame for frame
  const bad: string[] = [];
  side([a, b], 40.03, 42, 174, function (p) {
    return { own: true, moment: 'drop', moveBeats: 1, exit: 0, arrive: Math.min(1, Math.max(0, p - 40)) };
  }, function () { return {}; }, function (p) {
    const ua = (a as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
    const ub = (b as unknown as { u: { uLights: { value: THREE.Vector4 }; uLitW: { value: THREE.Vector2 } } }).u;
    const d = firstDiff(ua.uLights.value.toArray().concat(ua.uLitW.value.toArray()), ub.uLights.value.toArray().concat(ub.uLitW.value.toArray()));
    if (d && bad.length < 3) bad.push('beat ' + p.toFixed(3) + ': ' + d);
  });
  assert.deepEqual(bad, []);
});
