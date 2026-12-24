// The Chrome scene: an angle or any wrapped value feeds only a pattern whose period divides the wrap, and
// is never interpolated across its cut (the class that cost three scenes a round). Each row is a pattern
// of the shader, written as the shader writes it, evaluated just either side of its wrap. Then: no
// per-vertex angle in any material, no triangle of the light shafts spans their seam, and update() is safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Hero, BALL_CELLS, GATE_SP, NB, NG, RING_DASHES, RING_TICKS, SHAFT_CELLS, SPIN_WRAPS } from '../src/visualizer/scenes/chrome';
import { AT_REST, Frame } from '../src/visualizer/scene';
import { STORY_AT_REST } from '../src/visualizer/story';

const PI = Math.PI, TAU = 2 * Math.PI, EPS = 1e-9;
const fract = (x: number) => x - Math.floor(x);
const mod = (x: number, y: number) => x - y * Math.floor(x / y);
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// [what, value just before the wrap, value just after it]
const ROWS: Array<[string, number, number]> = [
  // backdrop: dashes and ticks round the ring, by atan of the ring-plane point (cut at +-PI)
  ['ring dashes', fract((PI - EPS) / TAU * RING_DASHES + 0.37), fract((-PI + EPS) / TAU * RING_DASHES + 0.37)],
  ['ring ticks', fract((PI - EPS) / TAU * RING_TICKS - 0.37 * 0.5), fract((-PI + EPS) / TAU * RING_TICKS - 0.37 * 0.5)],
  // backdrop shapes: polygon sectors by atan; the shader uses cos() of the sector angle (shapeD), which is
  // the same either side of a sector's edge, and the cut falls on a whole number of sectors
  ['triangle sectors', Math.cos(mod(PI - EPS, 2 * PI / 3) - PI / 3), Math.cos(mod(-PI + EPS, 2 * PI / 3) - PI / 3)],
  ['hexagon sectors', Math.cos(mod(PI - EPS, 2 * PI / 6) - PI / 6), Math.cos(mod(-PI + EPS, 2 * PI / 6) - PI / 6)],
  ['octagon sectors', Math.cos(mod(PI - EPS, 2 * PI / 8) - PI / 8), Math.cos(mod(-PI + EPS, 2 * PI / 8) - PI / 8)],
  // light shafts: noise cells round the cone by the cylinder's u (0 at one side of the seam, 1 at the other)
  ['shaft noise cell', mod(Math.floor(0 * SHAFT_CELLS), SHAFT_CELLS), mod(Math.floor(1 * SHAFT_CELLS), SHAFT_CELLS)],
  // sky: clouds and pinpoints are laid out by angle; they are gone before its cut, straight behind (rd.z = 1)
  ['sky patterns at the cut', 1 - smoothstep(-0.1, 0.35, 1 - EPS), 0],
  // gate lamps and the trusses' heads: the chases step by the music's beat index, which the scene wraps at 192
  ['lamp chase over the beat wrap (192 where 0 follows)', mod(5 - 192 * 2, 8), mod(5 - 0 * 2, 8)],
  ['truss chase over the beat wrap (192 where 0 follows)', mod(4 + 192, 3), mod(4 + 0, 3)],
  // the hall: the director wraps travel every 4096 beats = 1024 * GATE_SP here; the gates, the floor grid, its
  // seams and its tile hash (mod 64 of 4-unit tiles) all repeat a whole number of times in that jump
  ['gates over the travel wrap', mod(1024 * GATE_SP, GATE_SP * NG), 0],
  ['floor cells over the travel wrap', mod(1024 * GATE_SP, 2), 0],
  ['floor seams over the travel wrap', mod(1024 * GATE_SP, 8), 0],
  ['floor tiles over the travel wrap', mod(1024 * GATE_SP / 4, 64), 0],
  // the fins stand 6 apart, and the panels behind them take their look from one of 16
  ['fins over the travel wrap', mod(1024 * GATE_SP, 6), 0],
  ['wall panels over the travel wrap', mod(1024 * GATE_SP / 6, 16), 0],
  // the spins: each wraps at a period its readers repeat over (the ring's dashes and ticks, the lasers' angles)
  ['ring dashes over the ring spin wrap', fract(0.3 * RING_DASHES + SPIN_WRAPS.ring), fract(0.3 * RING_DASHES + 0)],
  ['ring ticks over the ring spin wrap', fract(0.3 * RING_TICKS - SPIN_WRAPS.ring * 0.5), fract(0.3 * RING_TICKS - 0)],
  ['burst lasers over their spin wrap', Math.cos(0.7 + SPIN_WRAPS.laser), Math.cos(0.7 + 0)],
  ['tunnel lasers over their spin wrap', Math.sin(0.7 - SPIN_WRAPS.laser), Math.sin(0.7 - 0)],
  ['the mirror tiles in the letters over the ball\'s wrap', mod(7 + SPIN_WRAPS.laser * BALL_CELLS / TAU, BALL_CELLS), 7],
  ['the burst\'s steps over their wrap (2 NB steps of half a spoke)', Math.cos(0.7 + 2 * NB * TAU / NB / 2), Math.cos(0.7)],
  ['the scene\'s own travel modulus', mod(GATE_SP * NG * 8, GATE_SP * NG) + mod(GATE_SP * NG * 8, 8) + mod(GATE_SP * NG * 8 / 4, 64) + mod(GATE_SP * NG * 8 / 6, 16), 0],
];

for (const [what, before, after] of ROWS) {
  test('no seam: ' + what, () => {
    assert.ok(Math.abs(before - after) < 1e-6, what + ': ' + before + ' before the wrap, ' + after + ' after it');
  });
}

test('the counts per turn are whole numbers', () => {
  for (const n of [RING_DASHES, RING_TICKS, SHAFT_CELLS, NG]) assert.equal(n, Math.round(n));
  assert.equal(1024 % NG, 0);
});

test('the studio lights never reach their angle\'s cut (they live in front of +z only)', () => {
  for (let i = 0; i <= 1000; i++) {
    const a = (i / 1000) * PI - PI / 2;            // every direction with d.z >= 0
    const az = Math.atan2(Math.sin(a), Math.cos(a));
    assert.ok(Math.abs(az) <= PI / 2 + 1e-9);
  }
});

const hero = new Hero();

test('no material takes a per-vertex angle (it would be interpolated across the cut)', () => {
  hero.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m || !m.vertexShader) return;
    assert.ok(!/atan\s*\(\s*position/.test(m.vertexShader), 'a vertex shader takes atan of position');
  });
});

test('no triangle of a light shaft spans its seam', () => {
  let shafts = 0;
  hero.scene.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!g || g.type !== 'CylinderGeometry') return;
    shafts++;
    const uv = g.getAttribute('uv');
    const idx = g.getIndex()!;
    for (let t = 0; t < idx.count; t += 3) {
      const u = [uv.getX(idx.getX(t)), uv.getX(idx.getX(t + 1)), uv.getX(idx.getX(t + 2))];
      assert.ok(Math.max(...u) - Math.min(...u) < 0.5, 'triangle ' + t / 3 + ' spans u ' + u.join(', '));
    }
  });
  assert.ok(shafts > 0, 'found the light shafts');
});

function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
const FRAMES: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false, onBeat: false }) }],
  ['a stall (dt 10 s)', { dt: 10 }],
  ['a breakdown', { audio: audio({ intensity: 0.18, breakdown: true, kick: 0, onKick: false }) }],
  ['the drop', { audio: audio({ onDrop: true, dropFlash: 1 }) }],
  ['travel at the director\'s wrap', { travel: 4095.99 }],
];
test('the spins cross their wraps without a jump (the real scene, a frame either side)', () => {
  const h = new Hero();
  type Spins = { ringSpin: number; spinA: number; spinB: number };
  const sp = h as unknown as Spins & { seed: number };
  const S = (h as unknown as { S: { uRingSpin: { value: number }; uBeamB: { value: THREE.Vector4[] } } }).S;
  // the turn of a beam over x, y, z only (.w is its colour blend, not a direction)
  const turn = (a: THREE.Vector4, b: THREE.Vector4) => {
    const dot = a.x * b.x + a.y * b.y + a.z * b.z;
    const la = Math.hypot(a.x, a.y, a.z), lb = Math.hypot(b.x, b.y, b.z);
    return Math.acos(Math.max(-1, Math.min(1, dot / (la * lb))));
  };
  const dashes = () => fract(0.3 * RING_DASHES + S.uRingSpin.value);
  const ticks = () => fract(0.3 * RING_TICKS - S.uRingSpin.value * 0.5);
  const step = (a: number, b: number) => { const d = Math.abs(a - b); return Math.min(d, 1 - d); };
  for (const pattern of [0, 1]) {
    h.enter();
    sp.seed = 0;
    const f = Object.assign({ audio: audio({ intensity: 1 }), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors, variant: pattern, story: STORY_AT_REST }, AT_REST) as Frame;
    h.update(f);                                   // settles the phrase state for this pattern
    // each spin just short of its wrap; an update with dt 0 writes the uniforms without moving them,
    // so 'before' really is the pre-wrap state and the next frame is the crossing
    sp.ringSpin = SPIN_WRAPS.ring - 1e-4;
    sp.spinA = SPIN_WRAPS.laser - 1e-4;
    sp.spinB = SPIN_WRAPS.laser - 1e-4;
    h.update(Object.assign({}, f, { dt: 0 }));
    const was: Spins = { ringSpin: sp.ringSpin, spinA: sp.spinA, spinB: sp.spinB };
    const before = S.uBeamB.value.map((v) => v.clone());
    const dashBefore = dashes(), ticksBefore = ticks();
    h.update(f);                                   // this frame crosses every wrap
    for (const k of ['ringSpin', 'spinA', 'spinB'] as const) {
      assert.ok(sp[k] < was[k], 'pattern ' + pattern + ': ' + k + ' did not wrap (' + was[k] + ' -> ' + sp[k] + ')');
    }
    assert.ok(step(dashes(), dashBefore) < 0.01, 'pattern ' + pattern + ': the ring dashes jump by ' + step(dashes(), dashBefore));
    assert.ok(step(ticks(), ticksBefore) < 0.01, 'pattern ' + pattern + ': the ring ticks jump by ' + step(ticks(), ticksBefore));
    S.uBeamB.value.forEach((v, i) => {
      const ang = turn(v, before[i]);
      assert.ok(ang < 0.01, 'pattern ' + pattern + ', beam ' + i + ': turns by ' + ang.toFixed(3) + ' rad in one frame');
    });
  }
});

test('enter, resize and update are safe on every kind of frame', () => {
  hero.enter();
  hero.resize(1920, 1080);
  hero.resize(3, 2);
  for (const [what, over] of FRAMES) {
    const f = Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors, variant: 3, story: STORY_AT_REST }, AT_REST, over) as Frame;
    assert.doesNotThrow(() => hero.update(f), what);
    assert.ok(Number.isFinite(hero.camera.position.x + hero.camera.position.y + hero.camera.position.z), what + ': camera');
  }
});
