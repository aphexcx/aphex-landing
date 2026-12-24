// Dancing Cubes (src/visualizer/scenes/dancing-cubes.ts): the three classes its second read found.
// 1. Maths GLSL leaves undefined (a NaN on some GPUs, spread by the bloom into a black blot).
// 2. Wrap periods that must agree, or the lattice jumps when a locked scene runs past one.
// 3. A scene that must never throw or go non-finite, whatever the page hands it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { DancingCubes, MOVE_LN, MOVE_R0, setMove } from '../src/visualizer/scenes/dancing-cubes';
import { AT_REST, U } from '../src/visualizer/scene';
import type { Frame, Moment, Scene } from '../src/visualizer/scene';
import { plan } from '../src/visualizer/transitions';

const SRC = readFileSync('src/visualizer/scenes/dancing-cubes.ts', 'utf8');
const FRAG = (SRC.match(/const FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/) || [])[1] || '';
const CODE = FRAG.replace(/\/\/[^\n]*/g, '');

test('the shader was found', () => {
  assert.ok(FRAG.length > 1000);
});

/** One row per undefined operation: what to find, and what each call's arguments must satisfy. */
const UNDEFINED_MATHS: Array<[string, RegExp, (args: string) => boolean]> = [
  // smoothstep(e0, e1, x) is undefined for e0 >= e1
  ['smoothstep edges in order', /smoothstep\(([^,]+),([^,]+),/g, (a) => {
    const [e0, e1] = a.split('|').map((x) => x.trim());
    const n0 = Number(e0.replace(/\.$/, '.0')), n1 = Number(e1.replace(/\.$/, '.0'));
    return Number.isNaN(n0) || Number.isNaN(n1) ? true : n0 < n1;
  }],
  // pow(x, y) is undefined for x < 0: its base must be clamped at the source
  ['pow of a clamped base', /pow\(([^,]+(?:\([^()]*\)[^,]*)*),/g, (a) => /^max\(/.test(a.trim()) || a.trim() === 'aura'],
  // no guard after the fact (it blacks out whole parts on Metal)
  ['no isnan / isinf', /\b(isnan|isinf)\(/g, () => false],
  // no normalize of a vector that can be zero (the gradient is divided by a floored length instead)
  ['no normalize of the gradient', /normalize\((e\.xyy[^;]*)\)/g, () => false],
];

for (const [name, re, ok] of UNDEFINED_MATHS) {
  test('shader: ' + name, () => {
    for (const m of CODE.matchAll(re)) {
      const args = m.length > 2 ? m[1] + '|' + m[2] : (m[1] || '');
      assert.ok(ok(args), name + ': ' + m[0]);
    }
  });
}

test('wrap periods agree: the lattice, its 3 families, the sparks and the camera', () => {
  const wrap = Number((FRAG.match(/#define WRAP ([\d.]+)/) || [])[1]);
  const sparkCell = Number((FRAG.match(/const float S = ([\d.]+);/) || [])[1]);
  const sparkWrap = Number((FRAG.match(/vec3 hc = mod\(c, ([\d.]+)\)/) || [])[1]);
  const camWrap = Number((SRC.match(/Math\.floor\(z \/ (\d+)\) \* (\d+)/) || [])[1]);
  assert.equal(wrap % 3, 0, 'WRAP must be a multiple of the three families');
  assert.equal(sparkWrap, Math.round(wrap / sparkCell), 'the sparks wrap with the lattice');
  assert.ok(Number.isInteger(sparkWrap));
  assert.equal(camWrap, wrap, 'the camera wraps where the lattice repeats');
});

function vecs(sc: DancingCubes): number[] {
  const u = sc.material.uniforms;
  const out: number[] = [];
  for (const k of ['uCamPos', 'uCamR', 'uCamU', 'uCamF', 'uLogoPos', 'uLogoX', 'uLogoY', 'uLogoZ', 'uLightPos', 'uBackPos']) {
    const v = u[k].value as THREE.Vector3;
    out.push(v.x, v.y, v.z);
  }
  for (const k of ['uFocal', 'uRound', 'uPhrase', 'uRoute', 'uClear', 'uWave', 'uGain']) out.push(u[k].value as number);
  return out;
}

const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.6, 0.7), c: new THREE.Color(0.1, 0.1, 0.2) };
type Audio = Frame['audio'];
const quiet = { bpm: 0, beatPhase: 0, beatIndex: 0, barPhase: 0, kick: 0, intensity: 0, dropFlash: 0 } as unknown as Audio;

/** Whatever the page can hand the scene: no audio, a dt of 0, a bpm of 0, no variant, odd sizes. */
const HOSTILE: Array<[string, Partial<Frame>]> = [
  ['no audio at all', { audio: null as unknown as Audio }],
  ['dt 0, bpm 0', { audio: quiet, dt: 0 }],
  ['no variant', { audio: quiet, variant: undefined as unknown as number }],
  ['no travel, no t', { audio: quiet, travel: undefined as unknown as number, t: undefined as unknown as number }],
  ['a travel that jumped back', { audio: quiet, travel: 3 }],
];

test('enter, update and resize are safe and finite with whatever the page hands them', () => {
  const sc = new DancingCubes();
  for (const [w, h] of [[0, 0], [1, 1], [3840, 2160]]) sc.resize(w, h);
  sc.enter();
  for (const [name, f] of HOSTILE) {
    sc.update(Object.assign({ audio: quiet, t: 1, beats: 1, travel: 100, dt: 1 / 60, colors, variant: 0 }, f) as Frame);
    assert.ok(vecs(sc).every(Number.isFinite), name);
  }
});

test('three hours at 126 BPM: finite, a unit view, no whip, the travel wrap at 4096 crossed', () => {
  const sc = new DancingCubes();
  sc.enter();
  const u = sc.material.uniforms;
  const prev = new THREE.Vector3().copy(u.uCamF.value as THREE.Vector3);
  const a = { ...(quiet as object) } as Record<string, number>;
  let travel = 4000, worst = 0;
  for (let i = 0; i < 60 * 60 * 60 * 3; i++) {
    const dt = 1 / 60, beats = i * dt * 2.1;
    travel += dt * 2.1;
    if (travel > 4096) travel -= 4096;
    a.bpm = 126; a.beatPhase = beats % 1; a.beatIndex = Math.floor(beats); a.barPhase = (beats / 4) % 1;
    a.kick = Math.exp(-(beats % 1) * 4); a.intensity = Math.floor(beats / 64) % 3 ? 1 : 0.1;
    a.dropFlash = beats % 96 < 2 ? 1 - (beats % 96) / 2 : 0;
    sc.update({ audio: a as unknown as Audio, t: i * dt, beats, travel, dt, colors, variant: Math.floor(beats / 16) });
    const F = u.uCamF.value as THREE.Vector3;
    if (i > 0) worst = Math.max(worst, Math.acos(Math.min(1, F.dot(prev)))); // frame 0 places the camera
    prev.copy(F);
    if (i % 4999 === 0) {
      assert.ok(vecs(sc).every(Number.isFinite), 'frame ' + i);
      assert.ok(Math.abs(F.length() - 1) < 1e-6, 'unit view');
      assert.ok((u.uCamPos.value as THREE.Vector3).z < 960, 'camera wrapped');
    }
  }
  assert.ok(worst < 0.05, 'the view never turns more than 0.05 rad in a frame: ' + worst);
});

// 4. A wrapped value never makes a jump: what a wrapping clock feeds is the same just either side of its wrap.
/** Every term the bar's or the phrase's position feeds through (1 - x) must also fade in from x = 0. */
const WRAPPING_CLOCKS: Array<[string, RegExp]> = [
  ['the bar shell (uBar)', /[^\n]*\(1\.0 - uBar\)[^\n]*/g],
  ['the phrase shell (uPhrase)', /[^\n]*\(1\.0 - uPhrase\)[^\n]*/g],
];
for (const [name, re] of WRAPPING_CLOCKS) {
  test('wrap: ' + name + ' fades in from the wrap, so nothing jumps there', () => {
    const lines = CODE.match(re) || [];
    assert.ok(lines.length > 0, name + ': found');
    const clock = name.includes('uBar') ? 'uBar' : 'uPhrase';
    for (const l of lines) assert.match(l, new RegExp('smoothstep\\(0\\.0, [\\d.]+, ' + clock + '\\)'), l.trim());
  });
}

test('wrap: the light wave through the letters is dark at both ends of the bar, so it does not jump at the wrap', () => {
  const width = Number((FRAG.match(/exp\(-sq\(\(q\.x - uWave\) \* ([\d.]+)\)\)/) || [])[1]);
  assert.ok(width > 0);
  const sc = new DancingCubes();
  sc.enter();
  for (const bar of [0, 0.9999]) {
    const a = { ...(quiet as object), bpm: 126, barPhase: bar, intensity: 0.65 } as unknown as Audio;
    sc.update({ audio: a, t: 1, beats: 1, travel: 10, dt: 1 / 60, colors, variant: 0 });
    const wave = sc.material.uniforms.uWave.value as number;
    for (const edge of [-2.5, 2.5]) {
      const lit = Math.exp(-Math.pow((edge - wave) * width, 2));
      assert.ok(lit < 0.01, 'bar ' + bar + ': the wave lights the letter edge at ' + edge + ' by ' + lit.toFixed(3));
    }
  }
});

test('drawn: the camera never runs backwards, also when the tracker pulls the beat phase back', () => {
  const sc = new DancingCubes();
  sc.enter();
  const u = sc.material.uniforms;
  const a = { ...(quiet as object), bpm: 126, intensity: 0.65 } as Record<string, number>;
  let travel = 0, prevZ = -1, phase = 0;
  for (let i = 0; i < 60 * 120; i++) {
    const dt = 1 / 60;
    travel += dt * 2.1 * Math.min(1, 0.12 + 0.9 * a.intensity);
    phase += dt * 2.1;
    if (i % 600 === 300) phase -= 0.3;            // a tempo re-lock pulls the phase back
    a.beatPhase = ((phase % 1) + 1) % 1;
    a.intensity = [0.3, 0.65, 0.75, 0.9][Math.floor(i / 1800) % 4];
    sc.update({ audio: a as unknown as Audio, t: i * dt, beats: phase, travel, dt, colors, variant: 0 });
    const z = (u.uCamPos.value as THREE.Vector3).z;
    if (prevZ >= 0 && !(prevZ - z > 900)) assert.ok(z >= prevZ - 1e-9, 'frame ' + i + ': z ' + prevZ.toFixed(4) + ' -> ' + z.toFixed(4));
    prevZ = z;
  }
});

// ---- Its own exit and entrance (transitions-interface.md): the lattice parts and gathers around the logo ----

/** The shader's moveGone(), line for line: how far the cell whose centre is dl from the logo is gone. */
function gone(m: THREE.Vector4, dl: number): number {
  const ec = (1 - m.y) * Math.min(1, Math.max(0, Math.log(Math.max(dl, MOVE_R0) / MOVE_R0) / MOVE_LN));
  const t = Math.min(1, Math.max(0, (m.x - ec) / m.y));
  const s = t * t * (3 - 2 * t);
  return m.z < 1.5 ? s : 1 - s;
}
/** Cell centres from the logo out past the haze (the camera sees up to about 32). */
const DLS: number[] = [];
for (let d = 0; d <= 48; d += 0.05) DLS.push(d);

test('move: the shader\'s front is the one the tests read (its constants, its safe margin, its gate)', () => {
  assert.equal(Number((FRAG.match(/#define MOVE_R0 ([\d.]+)/) || [])[1]), MOVE_R0);
  assert.ok(Math.abs(Number((FRAG.match(/#define MOVE_LN ([\d.]+)/) || [])[1]) - MOVE_LN) < 1e-6);
  assert.match(CODE, /float ec = \(1\.0 - uMove\.y\) \* clamp\(log\(max\(dl, MOVE_R0\) \/ MOVE_R0\) \/ MOVE_LN, 0\.0, 1\.0\);/);
  assert.match(CODE, /float s = smoothstep\(ec, ec \+ uMove\.y, uMove\.x\);\s*return uMove\.z < 1\.5 \? s : 1\.0 - s;/);
  // every cube lies inside its cell, within sqrt(3)/2 of its centre: the safe step keeps at least that margin
  const margins = [...CODE.matchAll(/uMove\.w - ([\d.]+) - r|r - uMove\.w - ([\d.]+)/g)].map((m) => Number(m[1] || m[2]));
  assert.equal(margins.length, 2);
  for (const k of margins) assert.ok(k >= Math.sqrt(3) / 2, 'margin ' + k);
  // nothing of the move runs while it simply plays (mode 0): outside its two helpers every line that reads uMove
  // is behind the mode's gate (the size, the flare, the safe step, the burst's bang)
  const HELPER = /^\s*(uniform vec4 uMove;|float ec = \(1\.0 - uMove\.y\)|float s = smoothstep\(ec, ec \+ uMove\.y, uMove\.x\);|return uMove\.z < 1\.5 \? s : 1\.0 - s;|float moveSafe\(float r\) \{)/;
  const reads = CODE.split('\n').filter((l) => l.includes('uMove') && !HELPER.test(l));
  for (const l of reads) assert.match(l, /^\s*if \(uMove\.z > [01]\.5\)/, l.trim());
  assert.equal(reads.length, 4);
  assert.equal((CODE.match(/moveGone\(dl\)|moveSafe\(length/g) || []).length, 3);
});

test('move: Dancing Cubes declares its own moves where the contract allows them, and the engine takes them so', () => {
  const sc = new DancingCubes();
  assert.deepEqual(sc.moves, {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  });
  const other = { name: 'Other', kind: 'both', moves: undefined } as unknown as Scene;
  const r = () => 0.3;
  const row = (pl: ReturnType<typeof plan>) => [pl.style, pl.out, pl.mix, pl.into, pl.beats, pl.outOwn, pl.inOwn];
  assert.deepEqual(row(plan('break', sc, other, r, null)), ['fade', 8, 1, 0, 9, true, false]);
  assert.deepEqual(row(plan('phrase', sc, other, r, null)), ['fade', 8, 4, 0, 12, true, false]); // its fullest exit
  assert.deepEqual(row(plan('drop', other, sc, r, null)), ['cut', 0, 0, 1, 1, false, true]);
  assert.deepEqual(row(plan('return', other, sc, r, null)), ['fade', 0, 1, 3, 4, false, true]);
  assert.deepEqual(row(plan('phrase', other, sc, r, null)), ['fade', 0, 5, 3, 8, false, true]);
});

/** Two shows alike: enter()'s random picks pinned. */
function pinned(): DancingCubes {
  const sc = new DancingCubes();
  sc.enter();
  const p = sc as unknown as { seed: number; beats: number; rollAcc: number };
  p.seed = 1; p.beats = 20; p.rollAcc = 0.7;
  sc.uSeed.value = 7;
  return sc;
}
/** Every uniform the show owns (not the shared ones the page sets), as numbers. */
function own(sc: DancingCubes): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(sc.material.uniforms)) {
    if (k in U) continue;
    const x = v.value as unknown;
    out[k] = typeof x === 'number' ? [x] : (x as THREE.Vector4).toArray ? Array.from((x as THREE.Vector4).toArray()) : [NaN];
  }
  return out;
}
function except(u: Record<string, number[]>, key: string): Record<string, number[]> {
  const c = { ...u };
  delete c[key];
  return c;
}
const REST_MOVE = [0, 0.5, 0, 0];
/** The music's clock at `beat` (bpm), the kick in. */
function clock(bpm: number, beat: number): Audio {
  const bi = Math.floor(beat), ph = beat - bi;
  return { bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, barPhase: ((bi % 4) + ph) / 4, kick: Math.exp(-ph * 6),
    beat: Math.exp(-ph * 5), intensity: 0.8, dropFlash: 0, bass: 0.6, mid: 0.5, high: 0.4 } as unknown as Audio;
}
function at(bpm: number, beat: number, dt: number, change: Partial<Frame>): Frame {
  return Object.assign({ audio: clock(bpm, beat), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt, colors,
    variant: Math.floor(beat / 16) }, AT_REST, change) as Frame;
}

// Every way a frame says 'no own move of mine now': every uniform is exactly the show's usual one.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
  ['its own phrase entrance at its last frame (arrive 1)', { arrive: 1, moment: 'phrase', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('move: at rest, ' + name + ': exactly its usual uniforms, frame for frame', () => {
    const a = pinned(), b = pinned();
    for (let i = 0; i < 6; i++) {
      a.update(at(128, 20 + i / 28, 1 / 60, {}));
      b.update(at(128, 20 + i / 28, 1 / 60, change));
      assert.deepEqual(own(b), own(a), 'frame ' + i);
    }
    assert.deepEqual(own(a).uMove, REST_MOVE);
  });
}

// A change that runs back (a breakdown called off, an entrance called off): the move touches nothing but its
// front, and the front is home again with the value, so the show is exactly where it would have been.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number]> = [
  ['its exit at a breakdown, exit 0 to 0.6 and back', (v) => ({ exit: v, moment: 'break', own: true, moveBeats: 8 }), 0.6],
  ['its entrance on a drop, arrive 0 to 0.4 and back', (v) => ({ arrive: v, moment: 'drop', own: true, moveBeats: 1 }), 0.4],
  ['its entrance at a return, arrive 0 to 0.4 and back', (v) => ({ arrive: v, moment: 'return', own: true, moveBeats: 3 }), 0.4],
  ['its entrance at a phrase, arrive 0 to 0.4 and back', (v) => ({ arrive: v, moment: 'phrase', own: true, moveBeats: 3 }), 0.4],
];
for (const bpm of [120, 174]) {
  for (const [name, change, peak] of RUN_BACK) {
    test('move: runs back cleanly at ' + bpm + ' BPM, ' + name, () => {
      const entrance = 'arrive' in change(0);
      const still = pinned(), moved = pinned();
      const N = 60;
      let showed = false;
      for (let i = 0; i <= 2 * N + 30; i++) {
        const beat = 20 + i * (bpm / 60) / 60;
        const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
        // an entrance runs back to arrive 0 (it is then not shown); drawn again later it simply plays
        const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
        still.update(at(bpm, beat, 1 / 60, {}));
        moved.update(at(bpm, beat, 1 / 60, c));
        const um = own(moved), us = own(still);
        assert.deepEqual(except(um, 'uMove'), except(us, 'uMove'), 'frame ' + i + ': the move touched more than its front');
        if (JSON.stringify(um.uMove) !== JSON.stringify(REST_MOVE)) showed = true;
        if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(um, us, 'frame ' + i);
      }
      assert.ok(showed, 'the move showed at all');
    });
  }
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: every uniform finite, the front in its
// bounds and only ever going one way, its ends the contract's pictures, and the show at home after it.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8 },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1 },
  { name: 'entrance at a return', moment: 'return', side: 'arrive', beats: 3 },
  { name: 'entrance at a phrase', moment: 'phrase', side: 'arrive', beats: 3 },
];
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('move: a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, one way, ends at home', () => {
      const sc = pinned(), ref = pinned();
      const spb = 60 / bpm;
      let beat = 16, step = 0, lastP = -1;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      const burst = m.moment === 'drop';
      for (let i = 0; i <= frames + 40; i++) {
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        beat += dt / spb;
        step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        const change: Partial<Frame> = done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        sc.update(at(bpm, beat, dt, change));
        ref.update(at(bpm, beat, dt, {}));
        const u = own(sc);
        const bad = Object.keys(u).filter((k) => u[k].some((n) => !Number.isFinite(n)));
        assert.deepEqual(bad, [], 'frame ' + i);
        const [p, w, mode, r] = u.uMove;
        if (done) { assert.deepEqual(u, own(ref), 'at home after the move, frame ' + i); continue; }
        if (mode === 0) continue;   // its value is at home (the first frame of an exit)
        assert.ok(p >= 0 && p <= 1 && w >= 0.12 && w <= 0.45 && r >= 0, 'uMove ' + u.uMove);
        assert.equal(mode, burst ? 2 : 1);
        // the front goes one way through a whole move: out through an exit or a burst, in through a gathering
        const fwd = m.side === 'exit' || burst ? p : 1 - p;
        assert.ok(fwd >= lastP - 1e-12, 'the front stepped back at frame ' + i);
        lastP = fwd;
      }
    });
  }
}

test('move: its ends are the contract\'s pictures (the logo alone at exit 1 and arrive 0, the lattice whole at home)', () => {
  const m = new THREE.Vector4();
  for (const beats of [1, 3, 8, 0.5, 32]) {
    setMove(m, 1, false, beats);    // exit 1, and a gathering's arrive 0
    for (const d of DLS) assert.equal(gone(m, d), 1, 'exit 1, cell at ' + d);
    setMove(m, 1, true, beats);     // a burst's arrive 0
    for (const d of DLS) assert.equal(gone(m, d), 1, 'burst arrive 0, cell at ' + d);
    setMove(m, 1e-9, false, beats); // a hair into an exit: every cell still there
    for (const d of DLS) assert.ok(gone(m, d) < 1e-6, 'exit 0+, cell at ' + d);
    setMove(m, 1e-9, true, beats);  // a hair before a burst's end
    for (const d of DLS) assert.ok(gone(m, d) < 1e-6, 'burst arrive 1-, cell at ' + d);
  }
  for (const bad of [NaN, -1, 0]) {
    setMove(m, bad, true, 1);
    assert.deepEqual(m.toArray(), REST_MOVE, 'fall ' + bad);
  }
  setMove(m, 0.5, false, NaN);
  assert.ok(m.toArray().every(Number.isFinite) && m.y >= 0.12 && m.y <= 0.45);
});

test('move: the march\'s safe step is sound: no cell is left where it says none is', () => {
  const m = new THREE.Vector4();
  for (const burst of [false, true]) {
    for (const beats of [1, 3, 8]) {
      for (let i = 0; i <= 400; i++) {
        setMove(m, i / 400, burst, beats);
        if (m.z === 0) continue;
        for (const d of DLS) {
          const inside = burst ? d > m.w : d < m.w;   // (a cell right at r: its cube is within 0.87 of r, the margin is 1)
          // (a cell gone by more than 0.96 is empty: its box is below zero whatever its beat; 0.999 leaves room for rounding)
          if (inside) assert.ok(gone(m, d) >= 0.999, (burst ? 'burst' : 'exit') + ' fall ' + i / 400 + ' r ' + m.w + ': a cell at ' + d + ' is ' + gone(m, d));
        }
      }
    }
  }
});

// No cube comes or goes in one frame (the class: a thing that enters the picture at full strength in one frame).
// The front's width is a share of the move, so it holds at the fastest tempo of a set, frame by frame.
for (const m of MOVES) {
  test('move: in its ' + m.name + ' at 174 BPM no cube comes or goes in one frame', () => {
    const frames = Math.ceil(m.beats * (60 / 174) * 60);
    const mv = new THREE.Vector4();
    let worst = 0, prev: number[] | null = null;
    for (let i = 0; i <= frames; i++) {
      const v = Math.min(1, i / frames);
      const fall = m.side === 'exit' ? v : 1 - v;
      setMove(mv, fall, m.moment === 'drop' && m.side === 'arrive', m.beats);
      const g = DLS.map((d) => (mv.z === 0 ? 0 : gone(mv, d)));
      if (prev) for (let k = 0; k < g.length; k++) worst = Math.max(worst, Math.abs(g[k] - prev[k]));
      prev = g;
    }
    assert.ok(worst <= (m.moment === 'drop' ? 0.3 : 0.17), 'a cube changed by ' + worst.toFixed(3) + ' in one frame');
  });
}
