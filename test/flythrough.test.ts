// The Flythrough scene: what is drawn and when.
// - Every pass mirrored under the floor turns its faces inside out, so it must cull the other side.
// - Every layer that scrolls with the travel comes TOWARD the camera, as the frames and gates do.
// - Everything that keeps time with the beat follows the MUSIC's beat clock: the frames pass on the
//   kick at any intensity in a groove, each gate is passed once on its downbeat, and a visit that
//   began 0.4 beat later shows the same picture at the same live beat.
// - update() never throws and keeps every uniform finite, whatever the frame holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DUST_VS, FLOOR_FS, Flythrough, STREAK_VS, TOWER_VS, warp } from '../src/visualizer/scenes/flythrough';
import { Frame } from '../src/visualizer/scene';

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

type Internals = { dist: number; lastVis: number; seg: { L: number; v: number }; passBeats: number; burstT: number; mode: string; fOff: THREE.InstancedBufferAttribute; fInfo: THREE.InstancedBufferAttribute; rOff: THREE.InstancedBufferAttribute; rInfo: THREE.InstancedBufferAttribute; u: { uGateA: { value: THREE.Vector4 } } };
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
  const gateAway: string[] = [];
  const watchVis = function (rel: number, tol: number = step, snap = false): void {
    const v = inner(s).lastVis;
    const w = warp(v);
    const gz = inner(s).u.uGateA.value.z;
    const gate = w * 10 - gz;   // where the gate ahead stands down the corridor (world units): which gate it is
    const offBeat = Math.min(gmod(rel, 1), 1 - gmod(rel, 1)) > tol + 1e-9;
    frames++;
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
    if (Number.isFinite(lastV) && Math.floor(v / 8) > Math.floor(lastV / 8) && off > step + 1e-9 && offBeatVisGates.length < 3) {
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
  return { back, fastest, offBeatPasses, rejoin, endLag, visBack, offBeatVisGates, drawnBack, gateAway, gatesDrawn, fastestDrawn, frames };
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
  for (const st of [0.3, 0.4, 0.5]) {
    rows.push(['a ' + st + ' s frame (a stall) in a groove', [{ beats: 16, breakdown: false }, { beats: 24, breakdown: false, stall: st }]]);
  }
  const bad: string[] = [];
  const total = { rows: rows.length, frames: 0, gatesDrawn: 0, fastest: 0, fastestDrawn: 0, back: 0, drawnBack: 0, offBeat: 0 };
  for (const [name, phases] of rows) {
    const o = play(phases);
    total.frames += o.frames;
    total.gatesDrawn += o.gatesDrawn;
    total.fastest = Math.max(total.fastest, o.fastest);
    total.fastestDrawn = Math.max(total.fastestDrawn, o.fastestDrawn);
    total.back += o.back + o.visBack.length;
    total.drawnBack += o.drawnBack.length;
    total.offBeat += o.offBeatPasses.length + o.offBeatVisGates.length + o.gateAway.length;
    if (o.drawnBack.length) bad.push(name + ': the camera went back down the corridor (' + o.drawnBack.join('; ') + ')');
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
