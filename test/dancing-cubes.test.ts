// Dancing Cubes (src/visualizer/scenes/dancing-cubes.ts): the plan of its cubes, its story chapter by chapter, and what
// every show promises: it never throws and keeps every number finite whatever the page feeds it, any chapter can follow
// any other and can be held for minutes, what moves on the beat follows the music's clock, and its own exit and
// entrance leave no trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment, Scene, U } from '../src/visualizer/scene';
import { COLS, DancingCubes, HOLDS, introSteps, laid, lengthOf, MOVE_LN, MOVE_R0, NE, NX, NZ, PITCH, planCubes, ROWS, setMove, softCube, STRIDE, WALL_Z } from '../src/visualizer/scenes/dancing-cubes';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { plan } from '../src/visualizer/transitions';
import { buildMap } from '../src/visualizer/story/map';
import { BEAT, Cdj, ms, named, Rig } from './cdj';

// ---------------------------------------------------------------------------------------------------------------
// The shaders
// ---------------------------------------------------------------------------------------------------------------
function materials(s: DancingCubes): THREE.ShaderMaterial[] {
  const out = new Set<THREE.ShaderMaterial>();
  [s.scene as THREE.Object3D].concat(s.passScenes()).forEach(function (g) {
    g.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) out.add(m); });
  });
  return Array.from(out);
}
function bare(src: string): string { return src.replace(/\/\/[^\n]*/g, ''); }

/** Each call of a built-in, with its argument list (balanced parentheses). */
function calls(src: string, name: string): string[][] {
  const out: string[][] = [];
  const re = new RegExp('\\b' + name + '\\s*\\(', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 1, i = m.index + m[0].length, cur = '';
    const args: string[] = [];
    for (; i < src.length && depth > 0; i++) {
      const c = src[i];
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (depth === 1 && c === ',') { args.push(cur.trim()); cur = ''; continue; }
      if (depth > 0) cur += c;
    }
    args.push(cur.trim());
    out.push(args);
  }
  return out;
}
const UNDEFINED_USES: Array<{ name: string; bad: (args: string[]) => boolean; why: string }> = [
  { name: 'smoothstep', bad: function (a) { const x = Number(a[0].replace(/\.$/, '')), y = Number(a[1].replace(/\.$/, '')); return !isNaN(x) && !isNaN(y) && x >= y; }, why: 'edge0 >= edge1' },
  { name: 'pow', bad: function (a) { return !/^(max|abs|clamp|exp)\(/.test(a[0]) && !/^1\.0 - (fb|uPhase)$/.test(a[0]); }, why: 'its base can be negative' },
  // what is normalized can never be zero: an interpolated normal, or a sum that keeps clear of it (a turn of the skin is shorter than the normal it is added to: at most 0.71 and 0.11)
  { name: 'normalize', bad: function (a) { return !/^(vN|vM \+ wob \* 0\.9 \+ lifted\(bent, f\) \* 0\.5|en \+ wob \* 0\.6 \+ vec3\(1e-4\)|uSunDir - V \* 1\.0001|vec3\(r1 - 0\.5, 0\.35 \+ r2, 0\.45 - r3\)|N \+ turn\(vQ, lifted\(bump, f\) \* 0\.35 \+ wob \* 0\.4\))$/.test(a[0]); }, why: 'its argument can be zero' },
  { name: 'isnan', bad: function () { return true; }, why: 'no guard after the fact (it blacks out whole parts on Metal)' },
];
test('Dancing Cubes: no GLSL built-in is used where GLSL ES leaves its result undefined', function () {
  const own = materials(new DancingCubes());
  assert.ok(own.length >= 8, 'found the materials: ' + own.length);
  for (const m of own) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) for (const rule of UNDEFINED_USES) {
    for (const args of calls(src, rule.name)) assert.ok(!rule.bad(args), rule.name + '(' + args.join(', ') + '): ' + rule.why);
  }
});

test('Dancing Cubes: every uniform a shader declares is fed', function () {
  for (const m of materials(new DancingCubes())) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) {
    const re = /uniform\s+\w+\s+([^;]+);/g;
    let d: RegExpExecArray | null;
    while ((d = re.exec(src))) for (const n of d[1].split(',').map(function (x) { return x.trim().replace(/\[.*/, ''); })) assert.ok(n in m.uniforms, n + ' is declared and not fed');
  }
});

test('Dancing Cubes: the soft cube is closed, faces outwards and fills -1..1', function () {
  for (const [bevel, seg] of [[0.11, 2], [0.08, 1]]) {
    const g = softCube(bevel, seg), p = g.getAttribute('position'), n = g.getAttribute('normal'), ix = g.index!;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let volume = 0, most = 0;
    for (let i = 0; i < ix.count; i += 3) {
      a.fromBufferAttribute(p, ix.getX(i)); b.fromBufferAttribute(p, ix.getX(i + 1)); c.fromBufferAttribute(p, ix.getX(i + 2));
      volume += a.dot(b.cross(c)) / 6;
    }
    for (let i = 0; i < p.count; i++) {
      most = Math.max(most, Math.abs(p.getX(i)), Math.abs(p.getY(i)), Math.abs(p.getZ(i)));
      assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5);
    }
    assert.ok(volume > 7.6 && volume < 8, 'the volume of a cube of side 2, less its edges: ' + volume);
    assert.ok(Math.abs(most - 1) < 1e-6);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------------------------------------------
const P = planCubes();
test('Dancing Cubes: the cubes are the same cubes every night, and no two share a place', function () {
  assert.deepEqual(planCubes(), P);
  const places: Array<[string, (i: number) => string | null]> = [
    ['the lattice', function (i) { return P.len[i] ? [P.cx[i], P.cy[i], P.k[i]].join() : null; }],
    ['the wall', function (i) { return P.turn[i] >= 0 ? [P.bx[i].toFixed(3), P.by[i].toFixed(3)].join() : null; }],
    ['the sea', function (i) { return [P.gx[i], P.gz[i]].join(); }],
  ];
  const many = places.map(function ([name, at]) {
    const seen = new Set<string>();
    let n = 0;
    for (let i = 0; i < NE; i++) { const k = at(i); if (k === null) continue; n++; assert.ok(!seen.has(k), name + ': two cubes at ' + k); seen.add(k); }
    return n;
  });
  assert.ok(many[0] > NE * 0.95, 'the lattice takes nearly all of them: ' + many[0]);
  assert.equal(many[1], ROWS * COLS, 'the wall has all its bricks');
  assert.equal(many[2], NX * NZ);
  for (const k of ['ang', 'ring', 'high', 'ice', 'hx', 'hy', 'hz', 'hs', 'rank', 'axis'] as const) assert.ok(P[k].every(Number.isFinite), k);
});

test('Dancing Cubes: a column of the lattice wraps on whole colour families', function () {
  for (let i = 0; i < NE; i++) if (P.len[i]) assert.equal(P.len[i] % 3, 0);
});

// ---------------------------------------------------------------------------------------------------------------
// A track to play it
// ---------------------------------------------------------------------------------------------------------------
const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.3, 0.5, 0.7), c: new THREE.Color(0.1, 0.1, 0.3) };
function audio(o: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.8, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, o);
}
/** The music at `beat`; its bars and phrases count from `origin` (the engine starts them anew on every drop). */
function clock(bpm: number, beat: number, dt: number, quiet: boolean, origin = 0): AudioFrame {
  const bi = Math.floor(beat) - origin, ph = beat - Math.floor(beat);
  return audio({ time: beat * 60 / bpm, dt, bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, bass: quiet ? 0 : 0.6, mid: 0.4, high: 0.4,
    barPhase: (((bi % 4) + 4) % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: quiet ? 0 : Math.exp(-ph * 6), breakdown: quiet, intensity: quiet ? 0.15 : 0.9 });
}
function tell(chapter: Chapter, beatsIn: number, length: number, more: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn, p: Math.min(1, beatsIn / length), beatsLeft: Math.max(0, length - beatsIn), source: 'decks',
    drops: chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0 }, more);
}
/** A show entered with its random picks pinned. */
function cubes(): DancingCubes {
  const r = Math.random;
  Math.random = function () { return 0; };
  try { const s = new DancingCubes(); s.resize(1920, 1080); s.enter(); return s; } finally { Math.random = r; }
}
interface Play { length?: number; bpm?: number; dt?: number; change?: (beatsIn: number) => Partial<Frame>; each?: (beatsIn: number) => void; more?: Partial<Story>; variant?: number; at?: number; origin?: number; loud?: boolean }
/** Plays `beats` of a chapter from `from`, 60 frames a second; `each` sees every frame. Returns the beat it got to. */
function play(s: DancingCubes, chapter: Chapter, from: number, beats: number, o: Play = {}): number {
  const bpm = o.bpm || 140, dt = o.dt || 1 / 60, per = dt * bpm / 60, n = Math.round(beats / per);
  for (let i = 0; i < n; i++) {
    const inn = (o.at || 0) + i * per, beat = from + i * per;
    s.update(Object.assign({ audio: clock(bpm, beat, dt, chapter === 'breakdown' && !o.loud, o.origin), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt, colors,
      variant: o.variant === undefined ? 0 : o.variant, story: tell(chapter, inn, o.length || beats, Object.assign({ entered: i === 0 }, o.more)) }, AT_REST, o.change ? o.change(inn) : {}) as Frame);
    if (o.each) o.each(inn);
  }
  return from + n * per;
}
/** Every number the scene hands the GPU, by name (the page's shared uniforms left out). */
function read(s: DancingCubes): Record<string, number[]> {
  const out: Record<string, number[]> = { cubes: Array.from(s.cubes), camera: s.camera.matrixWorld.toArray().concat(s.camera.projectionMatrix.toArray()) };
  for (const [k, v] of Object.entries(s.u as Record<string, { value: unknown }>)) {
    if (k in U || k === 'uShadow' || (v.value as THREE.Texture).isTexture) continue;
    const many = (Array.isArray(v.value) ? v.value : [v.value]) as Array<number | THREE.Vector4>;
    out[k] = many.flatMap(function (x) { return typeof x === 'number' ? [x] : x.toArray(); });
  }
  return out;
}
/** Two shows hand the GPU the same numbers: names the first that differs (a diff of all of them takes minutes). */
function same(a: DancingCubes, b: DancingCubes, what: string): void {
  const x = read(a), y = read(b);
  assert.deepEqual(Object.keys(x), Object.keys(y));
  for (const k of Object.keys(x)) { const i = x[k].findIndex(function (v, n) { return !Object.is(v + 0, y[k][n] + 0); }); assert.ok(i < 0, what + ': ' + k + '[' + i + '] is ' + x[k][i] + ' and not ' + y[k][i]); }
}
function finite(s: DancingCubes, what: string): void {
  const u = read(s);
  for (const k of Object.keys(u)) { const bad = u[k].findIndex(function (x) { return !Number.isFinite(x); }); assert.ok(bad < 0, what + ': ' + k + '[' + bad + '] is ' + u[k][bad]); }
}
const at = function (s: DancingCubes, i: number): THREE.Vector3 { return new THREE.Vector3(s.cubes[i * STRIDE], s.cubes[i * STRIDE + 1], s.cubes[i * STRIDE + 2]); };
const half = function (s: DancingCubes, i: number): number { return s.cubes[i * STRIDE + 3]; };
/** Where a cube is in the picture (-1..1 both ways), and how far away. */
function seen(s: DancingCubes, i: number): THREE.Vector3 { const v = at(s, i).applyMatrix4(s.camera.matrixWorldInverse), d = -v.z; v.applyMatrix4(s.camera.projectionMatrix); v.z = d; return v; }
/** The logo's width as a share of the picture's: its outermost cubes. */
function logoShare(s: DancingCubes): number {
  let lo = 9, hi = -9;
  P.voxels.forEach(function (v, n) { if (Math.abs(v[0]) >= 36) { const x = seen(s, NE + n).x; lo = Math.min(lo, x); hi = Math.max(hi, x); } });
  return (hi - lo) / 2;
}
function shown(s: DancingCubes, from = 0, to = NE): number { let n = 0; for (let i = from; i < to; i++) if (half(s, i) > 0.003) n++; return n; }

// ---------------------------------------------------------------------------------------------------------------
// Whatever the page feeds it
// ---------------------------------------------------------------------------------------------------------------
interface Row { name: string; frames: Array<Partial<Frame>> }
const ROWS_IN: Row[] = [
  { name: 'no audio at all', frames: [{}, {}].map(function () { return { audio: null as unknown as AudioFrame }; }) },
  { name: 'bpm 0, dt 0, intensity 0', frames: [0, 1, 2].map(function () { return { audio: audio({ bpm: 0, dt: 0, intensity: 0 }), dt: 0 }; }) },
  { name: 'a long stall, after hours of phrases', frames: [0, 1, 2].map(function (i) { return { audio: audio({ beatPos: 1e6 + i * 1.1 }), dt: 0.5, variant: 1e6 + i, t: 9000 + i }; }) },
  { name: 'no variant, no t', frames: [0, 1].map(function () { return { variant: undefined as unknown as number, t: undefined as unknown as number }; }) },
  { name: 'beats before 0 and numbers that are none', frames: [-3.2, -2.9, NaN].map(function (b) { return { audio: audio({ beatPos: b, beatPhase: b, bpm: b, barPhase: b, dropFlash: 1 }), dt: b }; }) },
];
for (const row of ROWS_IN) test('Dancing Cubes, every chapter: ' + row.name, function () {
  for (const ch of CHAPTERS) {
    const s = cubes();
    s.resize(0, 0);
    row.frames.forEach(function (fr, i) {
      s.update(Object.assign({ audio: audio({}), t: i, beats: i, travel: i, dt: 1 / 60, colors, variant: 0, story: tell(ch, i, 4) }, AT_REST, fr) as Frame);
      finite(s, ch);
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Any chapter after any other, at any moment
// ---------------------------------------------------------------------------------------------------------------
/**
 * The worst jump of any cube in the picture as `to` follows `from`: how unlike its step in one frame is to its step in
 * the frame before (fast is fine, a jump is not), and how much its size changes in a frame; both as shares of the
 * picture's height. And the worst step of the logo's width.
 */
/** All the light there is in the beams, and the letters' and the cubes' mean colour: what a reader of the uniforms would miss. */
function beams(s: DancingCubes): number { let e = 0; for (let i = 11; i < s.beamAt.length; i += 12) e += s.beamAt[i]; return e; }
function hues(s: DancingCubes): Float32Array { return new Float32Array(s.N).map(function (_, i) { return s.cubes[i * STRIDE + 8]; }); }
/** How many cubes have changed colour at once (the families' colours go round every 3; the letters' do not). */
function recoloured(a: Float32Array, b: Float32Array, by: number): number { let n = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if ((i < NE ? Math.abs(d - 3 * Math.round(d / 3)) : d) > by) n++; } return n; }
/** Nothing seen switches in one frame: every number of the light and the camera a frame apart, between two beats. */
function smooth(s: DancingCubes, step: () => void, what: string): void {
  const skip = ['cubes', 'uWave', 'uDust', 'uShadowMat', 'uMove'], // (uMove: a front's width means nothing at 0; what it does to a cube is tested below)
    x = read(s), b = beams(s), h = hues(s);
  step();
  const y = read(s);
  // (the picture of what is frozen in a block matters only while that block is in the frame)
  const off = P.holds.map(function (i) { const v = seen(s, i), r = half(s, i) * 3 / Math.max(0.5, v.z); return v.z < 0 || Math.abs(v.x) > 1 + r || Math.abs(v.y) > 1 + 2 * r; });
  for (const k of Object.keys(x)) if (!skip.includes(k)) x[k].forEach(function (v, i) { if ((k === 'uFrozenAt' && off[Math.floor(i / 16)]) || (k === 'uFrozenOn' && off[Math.floor(i / 4)])) return; assert.ok(Math.abs(y[k][i] - v) < (/Pos|camera/.test(k) ? 0.15 : 0.06) * Math.max(1, Math.abs(v)), what + ': ' + k + '[' + i + '] steps from ' + v.toFixed(3) + ' to ' + y[k][i].toFixed(3)); });
  assert.ok(Math.abs(beams(s) - b) < 0.25 * Math.max(0.5, b), /* (the kick's own fall is 0.18 a frame) */ what + ': the beams step from ' + b.toFixed(2) + ' to ' + beams(s).toFixed(2));
  const n = recoloured(h, hues(s), 0.12);
  assert.ok(n < 200, what + ': ' + n + ' cubes change colour at once');
}
const FRAME = 1 / 60 * 140 / 60; // a frame at 140 BPM, in beats
test('Dancing Cubes: no light and no colour switches in one frame, as chapters change between two beats and as a phrase begins', function () {
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to || to === 'drop') continue; // (only a drop may hit at once)
    const s = cubes();
    play(s, from, 16.3, 2, { length: 32, at: from === 'drop' ? 0 : 24, loud: true }); // (the sound's own level is the page's to smooth)
    smooth(s, function () { play(s, to, 18.3 + FRAME, FRAME, { length: 32, at: 5, more: { from }, loud: true }); }, from + ' to ' + to);
  }
  // the floor takes its colours as the waves go down, whatever they were; and the colours may wrap round inside a change
  for (const [from, to, drops, start, variant] of [['peak', 'outro', 1, 8, 0], ['peak', 'outro', 2, 8, 0], ['peak', 'outro', 3, 8, 0], ['breakdown', 'groove', 0, 41, 2]] as Array<[Chapter, Chapter, number, number, number]>) {
    const s = cubes(), beat = play(s, from, start, 3, { length: 64, variant, more: { drops } });
    let was = hues(s);
    play(s, to, beat, to === 'outro' ? 20 : 9, { length: 64, variant: to === 'outro' ? 0 : variant + 1, more: { drops }, each: function (b) { const now = hues(s), n = recoloured(was, now, 0.3); assert.ok(n < 120, from + ' to ' + to + ' after ' + drops + ' drops, beat ' + b.toFixed(1) + ': ' + n + ' cubes change colour at once'); /* (a few hop into a crest's colour) */ was = now; } });
  }
  for (const ch of ['groove', 'peak'] as Chapter[]) {
    const s = cubes();
    play(s, ch, 30, 2 - 0.01, { length: 64, variant: 3 });
    smooth(s, function () { play(s, ch, 32, FRAME, { length: 64, at: 2, variant: 4 }); }, ch + ', a new phrase');
  }
});
test('Dancing Cubes: its own exit fades what is in the air, first frame and last, and leaves the logo alone', function () {
  for (const ch of CHAPTERS) {
    const s = cubes(), at0 = ch === 'drop' ? 0.4 : 24, move = function (v: number): Play { return { length: 32, change: function () { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; } }; };
    play(s, ch, 16.3, 2, { length: 32, at: at0 });
    smooth(s, function () { play(s, ch, 18.3 + FRAME, FRAME, Object.assign({ at: at0 + 2 }, move(0.005))); }, ch + ', the exit begins');
    play(s, ch, 18.4, 0.2, Object.assign({ at: at0 + 2 }, move(0.99)));
    smooth(s, function () { play(s, ch, 18.6 + FRAME, FRAME, Object.assign({ at: at0 + 2.2 }, move(1))); }, ch + ', the exit ends');
    assert.equal(beams(s), 0, ch + ': beams are left');
  }
});

const LIGHTS = ['sun', 'lamp', 'back', 'lit', 'edge', 'haze', 'water', 'horizon', 'stars', 'crack', 'field', 'bloom', 'air', 'halo', 'studio', 'above', 'lw', 'ld', 'fogA'] as const;
function steps(s: DancingCubes, from: Chapter, to: Chapter, beats = 5): { move: number; grow: number; logo: number } {
  let beat = play(s, from, 16.3, 2, { length: 32, at: 18 });
  const was = new Float32Array(s.N * 7), A = s.cubes; // where it was, its step, its size
  let grow = 0, move = 0, logo = 0, share = logoShare(s), n = 0;
  const look = function (): void {
    const v = s.camera.matrixWorldInverse.elements, tan = Math.tan(s.camera.fov * Math.PI / 360);
    for (let i = 0; i < s.N; i++) {
      const o = i * STRIDE, k = i * 7, X = A[o], Y = A[o + 1], Z = A[o + 2], z = -(v[2] * X + v[6] * Y + v[10] * Z + v[14]);
      const x = v[0] * X + v[4] * Y + v[8] * Z + v[12], y = v[1] * X + v[5] * Y + v[9] * Z + v[13], dx = X - was[k], dy = Y - was[k + 1], dz = Z - was[k + 2];
      const on = z > 1.5 && Math.abs(x) < z * tan * s.camera.aspect && Math.abs(y) < z * tan, h = on ? A[o + 3] / z / tan : 0;
      if (n > 1 && on && h > 0.004 && was[k + 6] / z / tan > 0.004) { // (one too small to be seen may be anywhere)
        move = Math.max(move, Math.hypot(dx - was[k + 3], dy - was[k + 4], dz - was[k + 5]) / (2 * z * tan));
        grow = Math.max(grow, Math.abs(A[o + 3] - was[k + 6]) / z / tan);
      }
      was[k] = X; was[k + 1] = Y; was[k + 2] = Z; was[k + 3] = dx; was[k + 4] = dy; was[k + 5] = dz; was[k + 6] = A[o + 3];
    }
    for (const k of LIGHTS) assert.ok(s.pose[k] >= 0, from + ' to ' + to + ': ' + k + ' is ' + s.pose[k]);
    const w = logoShare(s);
    if (n++) logo = Math.max(logo, Math.abs(w - share) / Math.max(1, share)); // (wider than the picture: by its own measure, a zoom)
    share = w;
  };
  beat = play(s, from, beat, 0.12, { length: 32, at: 20, each: look }); // three frames, for a step to compare with
  play(s, to, beat, beats, { length: 32, at: to === 'drop' ? 0 : 9, more: { from }, each: look });
  finite(s, from + ' to ' + to);
  return { move, grow, logo };
}
for (const from of CHAPTERS) test('Dancing Cubes: any chapter can follow ' + from + ', and no cube jumps', function () {
  for (const to of CHAPTERS) {
    if (from === to) continue;
    const w = steps(cubes(), from, to);
    // (a drop throws them: that is the burst; else the most is a landing, or the kick's shove close to the eye)
    assert.ok(w.move < (to === 'drop' ? 0.4 : 0.2), from + ' to ' + to + ': a cube jumped by ' + w.move.toFixed(3) + ' of the picture');
    assert.ok(w.grow < (to === 'drop' ? 0.3 : 0.2), from + ' to ' + to + ': a cube grew by ' + w.grow.toFixed(3) + ' of the picture in one frame');
    assert.ok(w.logo < (to === 'drop' ? 0.2 : 0.1), from + ' to ' + to + ': the logo changed by ' + w.logo.toFixed(3) + ' of the picture in one frame');
  }
});

for (const ch of CHAPTERS) test('Dancing Cubes: ' + ch + ' can be held for four minutes, and it never stands still', function () {
  const s = cubes();
  let still = 0, dark = 0, n = 0;
  const was = new Float32Array(s.cubes.length);
  play(s, ch, 4, 560, { length: 32, dt: 1 / 4, each: function (b) { // held far past its length: p stays at 1
    let d = 0;
    for (let i = 0; i < s.cubes.length; i += STRIDE * 17) d += Math.abs(s.cubes[i] - was[i]) + Math.abs(s.cubes[i + 1] - was[i + 1]) + Math.abs(s.cubes[i + 9] - was[i + 9]);
    was.set(s.cubes);
    if (b > 0) { n++; if (d < 0.05) still++; }
    if (s.pose.lit * s.pose.halo < 0.05 && s.pose.lamp + s.pose.sun < 0.1) dark++;
  } });
  finite(s, ch);
  assert.equal(still, 0, ch + ': ' + still + ' of ' + n + ' frames stood still');
  assert.equal(dark, 0, ch + ': it went dark');
});

/** The share of the logo's rectangle that nearer cubes hide, on a raster of 60 x 15. */
function hidden(s: DancingCubes): number {
  const v = s.camera.matrixWorldInverse.elements, A = s.cubes, c = new THREE.Vector3().copy(s.u.uLogoPos.value).applyMatrix4(s.camera.matrixWorldInverse);
  const hw = s.pose.lw / 2 / -c.z, hh = hw / 5, left = c.x / -c.z - hw, low = c.y / -c.z - hh, g = new Uint8Array(900);
  for (let i = 0; i < NE; i++) {
    const o = i * STRIDE, X = A[o], Y = A[o + 1], Z = A[o + 2], h = A[o + 3], z = -(v[2] * X + v[6] * Y + v[10] * Z + v[14]);
    if (h < 0.004 || z < 0.05 || z > -c.z) continue;
    const x = (v[0] * X + v[4] * Y + v[8] * Z + v[12]) / z - left, y = (v[1] * X + v[5] * Y + v[9] * Z + v[13]) / z - low, r = h * 1.15 / z;
    const x1 = Math.min(59, Math.floor((x + r) / hw * 30)), y1 = Math.min(14, Math.floor((y + r) / hh * 7.5));
    for (let b = Math.max(0, Math.floor((y - r) / hh * 7.5)); b <= y1; b++) for (let a = Math.max(0, Math.floor((x - r) / hw * 30)); a <= x1; a++) g[b * 60 + a] = 1;
  }
  return g.reduce(function (n, x) { return n + x; }, 0) / 900;
}
test('Dancing Cubes: whatever flies or rolls by, the letters come out again: never more than half of them hidden for three bars', function () {
  const rows: Array<[Chapter, Chapter, number]> = [['groove', 'breakdown', 0], ['groove', 'groove', 0], ['breakdown', 'groove', 0]];
  for (const v of [0, 1, 2, 3]) rows.push(['drop', 'peak', v], ['peak', 'peak', v], ['peak', 'outro', v], ['peak', 'breakdown', v]);
  for (const drops of [1, 2]) for (const [from, to, v] of rows) {
    const s = cubes(), more = { drops };
    let beat = play(s, from, 46, 3, { length: 32, at: 12, variant: v, more, dt: 1 / 30 }), sum = 0, last = 0;
    for (let b = 0; b < 12; b++) { beat = play(s, to, beat, 1, { length: 64, at: from === to ? 15 + b : b, variant: v, more, dt: 1 / 30 }); last = hidden(s); sum += last / 12; }
    assert.ok(sum < 0.5 && last < 0.4, from + ' to ' + to + ', drops ' + drops + ', look ' + v + ': ' + (sum * 100).toFixed(0) + '% hidden over three bars, ' + (last * 100).toFixed(0) + '% at their end');
  }
});
/** The moments the logo goes away in: the chapter, how long it is, the drops before it; at these beats it is there, away, and there again. */
const AWAY: Array<[Chapter, number, number, number, number, number]> = [
  ['intro', 193, 0, 128, 140, 149.5], ['groove', 128, 0, 32, 44, 53], ['groove', 128, 0, 96, 108, 117], ['breakdown', 288, 0, 60, 157, 240], ['breakdown', 48, 1, 9, 21, 38],
  ['peak', 96, 1, 44, 56, 66], ['peak', 80, 2, 44, 56, 66], ['outro', 125, 2, 40, 55, 67],
];
for (const [ch, length, drops, before, away, after] of AWAY) test('Dancing Cubes, ' + ch + ' of ' + length + ' beats after ' + drops + ' drops: the logo goes away and comes back, over beats', function () {
  for (const variant of ch === 'peak' ? [0, 1, 2, 3] : [0]) {
    const s = cubes(), from = 64, per = 140 / 60 / 60, part = { length, variant, more: { drops } };
    play(s, ch, from + before - 12, 12, Object.assign({ at: before - 12, dt: 1 / 30 }, part));
    const at0 = hidden(s);
    let was = at0, worst = 0, most = 0, n = 0;
    play(s, ch, from + before, away - before, Object.assign({ at: before }, part, { each: function (b: number) { if (n++ % 4) return; const h = hidden(s); worst = Math.max(worst, Math.abs(h - was)); was = h; if (Math.abs(b - away) < 1.5) most = Math.max(most, h); } }));
    play(s, ch, from + away, after - away, Object.assign({ at: away }, part, { each: function () { if (n++ % 4) return; const h = hidden(s); worst = Math.max(worst, Math.abs(h - was)); was = h; } }));
    const what = 'look ' + variant + ': ' + [at0, most, hidden(s)].map(function (x) { return (100 * x).toFixed(0) + '%'; }) + ' hidden before, then and after; at most ' + (100 * worst).toFixed(0) + '% in four frames';
    assert.ok(at0 < 0.35 && most > 0.55 && hidden(s) < 0.35 && worst < 0.6, what); // (the most is a ring of the sea that rolls over it)
  }
});

// ---------------------------------------------------------------------------------------------------------------
// What is frozen in the ice
// ---------------------------------------------------------------------------------------------------------------
/** The great block's place in the picture as its middle and half its width there (-1..1), the farthest corner counted. */
function great(s: DancingCubes): { x: number; y: number; r: number; d: number } {
  const i = P.holds[0], v = seen(s, i), h = half(s, i) * 1.25 / v.z / Math.tan(s.camera.fov * Math.PI / 360);
  return { x: v.x, y: v.y, r: h / s.camera.aspect, d: v.z };
}
for (const [length, drops] of [[288, 0], [48, 1], [32, 0], [64, 2]]) test('Dancing Cubes, a breakdown of ' + length + ' beats after ' + drops + ' drops: the great block comes up beside the letters, drifts across before them, and goes by', function () {
  const s = cubes(), from = 64, side = drops ? -1 : 1;
  let beat = play(s, drops ? 'peak' : 'groove', from, 8, { length: 32, at: 20, more: { drops } }), whole = 0, over = 0, was = NaN, worst = 0, first = NaN, last = NaN, near = 9;
  play(s, 'breakdown', beat, length, { length, more: { drops }, dt: 1 / 20, each: function (b) {
    const g = great(s), wide = s.pose.lw / 2 / s.pose.ld / Math.tan(s.camera.fov * Math.PI / 360) / s.camera.aspect;
    if (b < 12) return; // (it is on its way there from the chapter before)
    if (g.d > 1 && g.d < 11 && Math.abs(g.x) + g.r * 0.6 < 1 && Math.abs(g.y) < 0.8) whole += 1 / 20 * 140 / 60;
    if (g.d > 1 && Math.abs(g.x) < wide) { over += 1 / 20 * 140 / 60; near = Math.min(near, s.pose.ld - g.d - half(s, P.holds[0])); }
    if (g.d > 1 && was === was) worst = Math.max(worst, Math.abs(g.x - was)); was = g.x;
    if (g.d > 1) { if (first !== first) first = g.x; last = g.x; }
  } });
  assert.ok(whole > length * 0.3, 'most of its beast is in the picture for ' + whole.toFixed(0) + ' beats');
  assert.ok(length < 40 || first * side > 0.2, 'it comes from its own side: ' + first.toFixed(2));
  assert.ok(last * side < -0.2, 'and leaves on the other: ' + last.toFixed(2));
  assert.ok(over > 2 && over < length * 0.3, 'its middle is before the letters for ' + over.toFixed(0) + ' beats');
  assert.ok(near > 0.4, 'the letters are well behind it then, not in it: ' + near.toFixed(2));
  assert.ok(worst < 0.08, 'it goes by ' + worst.toFixed(3) + ' of the picture in one step');
});
test('Dancing Cubes: the great block does not jump when the length of a breakdown turns out to be another', function () {
  const s = cubes(), was = new THREE.Vector3(), i = P.holds[0];
  let beat = play(s, 'groove', 40, 4, { length: 32, at: 20 }), n = 0;
  const each = function (): void { const now = at(s, i), d = now.distanceTo(was); if (n++) assert.ok(d < 0.3 || (n < 90), 'frame ' + n + ': it goes ' + d.toFixed(2) + ' in one frame'); was.copy(now); };
  play(s, 'breakdown', beat, 12, { length: 32, more: { source: 'microphone', beatsLeft: null }, each }); beat += 12;
  // the microphone says it will be longer, then much longer, then that it ends now, and the build begins too early
  for (const [length, inn] of [[64, 12], [256, 20], [30, 28]] as Array<[number, number]>) { play(s, 'breakdown', beat, 8, { length, at: inn, more: { source: 'microphone', beatsLeft: null }, each }); beat += 8; }
  play(s, 'breakdown', beat, 6, { length: 256, at: 30, more: { source: 'microphone', beatsLeft: null }, each }); beat += 6;
  play(s, 'build', beat, 12, { length: 32, more: { source: 'microphone', beatsLeft: null }, each });
});
/**
 * The class: two breakdowns (or two builds) are two chapters, though they share a name. The drops before them tell them
 * apart, and with the drops the great block's side, its beast, and the blocks' size and colours: a cue from the one into the
 * other changes these through the scene's own change, never in one frame. On the page's own deck clock (cdj.ts).
 */
/** Points of a picture 1920 wide a block may go in one frame (on its way from one chapter into the next one goes 48 at the most; a jump was 100 to 1200). */
const FAST = 60;
const TRACK = named('A'), PARTS = [['intro', 1], ['groove', 9], ['breakdown', 17], ['build', 29], ['drop', 37], ['breakdown', 53], ['build', 65], ['drop', 73], ['outro', 89]].map(function ([chapter, bar]) { return { chapter: chapter as Chapter, bar: bar as number }; });
const TWICE = buildMap(TRACK, [{ id: TRACK.id, starts: PARTS }]).chapters;
for (const ch of ['breakdown', 'build'] as Chapter[]) for (const [way, a, b] of [['the second back into the first', 1, 0], ['the first on into the second', 0, 1]] as Array<[string, number, number]>) {
  test('Dancing Cubes, on the decks: a cue from ' + way + ' ' + ch + ' moves no block with something in it in one frame', function () {
    const two = TWICE.filter(function (c) { return c.chapter === ch; });
    assert.ok(two.length === 2 && two.every(function (c) { return c.toBeat - c.fromBeat >= (ch === 'build' ? 32 : 48); }), 'two of them, long enough: ' + JSON.stringify(TWICE.map(function (c) { return [c.chapter, c.fromBeat]; })));
    const bad = new Map<string, string>();
    for (const inside of ch === 'build' ? [2, 5, 9, 16] : [1, 5, 9, 12, 16, 20, 40]) for (const lands of [0, 3]) {
      const rig = new Rig(), deck = new Cdj(1), s = cubes(), was: THREE.Vector3[] = [], seenWas: number[] = [], name = 'from beat ' + inside + ' onto beat ' + lands + ': ';
      rig.page.setLocal({}, [{ id: TRACK.id, starts: PARTS }]);
      rig.send({ t: 'track', deck: 1, analysis: TRACK });
      deck.ms = ms(two[a].fromBeat + inside - Math.min(12, inside + 4)); deck.playing = deck.onAir = true;
      rig.cdjs.push(deck);
      let cued = false, drops = NaN, met = 0, hue: Float32Array | null = null;
      rig.each = function () {
        const f = rig.a, st = rig.director.cur.clock.story;
        s.update(Object.assign({ audio: f, t: rig.t, beats: f.beatPos, travel: f.beatPos, dt: f.dt, colors, variant: 1, story: st }, AT_REST) as Frame);
        if (cued && st.drops !== drops) met++;
        drops = st.drops;
        P.holds.forEach(function (i, k) {
          const v = seen(s, i), there = v.z > 1 && half(s, i) > 0.05 ? s.u.uFrozenOn.value[k].z : 0;
          if (cued && there > 0.05 && seenWas[k] > 0.05 && Math.min(Math.abs(v.x), Math.abs(was[k].x)) < 1.3 && Math.min(Math.abs(v.y), Math.abs(was[k].y)) < 1.3) {
            const far = Math.hypot((v.x - was[k].x) * 960, (v.y - was[k].y) * 540);
            if (far >= FAST && !bad.has(name + k)) bad.set(name + k, name + 'block ' + k + ' goes ' + far.toFixed(0) + ' of 1920 points in one frame, x ' + ((was[k].x + 1) * 960).toFixed(0) + ' to ' + ((v.x + 1) * 960).toFixed(0) + ', its beast ' + (100 * there).toFixed(0) + '% there');
          }
          was[k] = v; seenWas[k] = there;
        });
        const now = hues(s), n = cued && hue ? recoloured(hue, now, 0.3) : 0;
        if (n >= 120 && !bad.has(name)) bad.set(name, name + n + ' cubes change colour at once');
        hue = now;
      };
      while (deck.ms < ms(two[a].fromBeat + inside)) rig.step();
      cued = true;
      deck.ms = ms(two[b].fromBeat + lands);
      rig.run(14 * BEAT / 1000);
      assert.equal(met, 1, name + 'the story went from the one to the other once');
      assert.equal(s.beast(), b ? 'triceratops' : 'mammoth', name + 'the other beast is in it now');
    }
    assert.deepEqual(Array.from(bad.values()), []);
  });
}
test('Dancing Cubes: the decks take over from the microphone inside a breakdown and count other drops: no block with something in it jumps', function () {
  for (const [heard, told] of [[0, 1], [1, 0], [0, 2]]) for (const at0 of [6, 14, 30]) {
    const s = cubes(), was: THREE.Vector3[] = [];
    let beat = play(s, 'breakdown', 40, at0, { length: 64, more: { drops: heard, source: 'microphone', beatsLeft: null } }), there: number[] = [];
    const look = function (): void { P.holds.forEach(function (i, k) {
      const v = seen(s, i), on = v.z > 1 && half(s, i) > 0.05 ? s.u.uFrozenOn.value[k].z : 0;
      if (was[k] && on > 0.05 && there[k] > 0.05 && Math.abs(was[k].x) < 1.3 && Math.abs(was[k].y) < 1.3) { const far = Math.hypot((v.x - was[k].x) * 960, (v.y - was[k].y) * 540); assert.ok(far < FAST, heard + ' drops heard, ' + told + ' told at beat ' + at0 + ': block ' + k + ' goes ' + far.toFixed(0) + ' of 1920 points in one frame'); }
      was[k] = v; there[k] = on;
    }); };
    beat = play(s, 'breakdown', beat, 0.2, { length: 64, at: at0, more: { drops: heard, source: 'microphone', beatsLeft: null }, each: look });
    play(s, 'breakdown', beat, 12, { length: 64, at: at0 + 0.2, more: { drops: told }, each: look });
  }
});
test('Dancing Cubes: what is frozen in a block is looked at through that block, whole, and only in ice', function () {
  for (const ch of CHAPTERS) {
    const s = cubes();
    for (let k = 0, beat = 40; k < 12; k++) {
      beat = play(s, ch, beat, 2, { length: 48, at: 6 + k * 3.5 });
      P.holds.forEach(function (i, n) {
        const on = s.u.uFrozenOn.value[n], ice = s.cubes[i * STRIDE + 10];
        if (!(ice > 0.001)) assert.equal(on.z, 0, ch + ': something is frozen in a block that is no ice');
        if (!on.z) return;
        for (let c = 0; c < 8; c++) { // the corners of the box the body fills
          const q = new THREE.Vector3((c & 1 ? 1 : -1) * 0.9, (c & 2 ? 1 : -1) * 0.62, (c & 4 ? 1 : -1) * 0.35).multiplyScalar(half(s, i));
          const o = i * STRIDE + 4, w = q.applyQuaternion(new THREE.Quaternion(s.cubes[o], s.cubes[o + 1], s.cubes[o + 2], s.cubes[o + 3])).add(at(s, i)).applyMatrix4(s.u.uFrozenAt.value[n]);
          assert.ok(Math.abs(w.x) < 1 && Math.abs(w.y) < 1 && Math.abs(w.z) <= 1, ch + ', block ' + n + ': a corner of what is in it is off its picture: ' + w.toArray().map(function (x) { return x.toFixed(2); }));
        }
      });
    }
  }
  const s = cubes();
  play(s, 'breakdown', 40, 60, { length: 120, at: 30, dt: 1 / 20 });
  assert.equal(s.u.uFrozenOn.value.filter(function (v) { return v.z === 1; }).length, HOLDS, 'all of them are there in the middle of a breakdown');
});
test('Dancing Cubes: the beast in the great block is another one after the first drop, and it never changes before our eyes', function () {
  const s = cubes(), log: string[] = [];
  let beat = 40, was = '', there = 1;
  for (const [ch, beats, drops] of [['breakdown', 12, 0], ['build', 8, 0], ['drop', 8, 1], ['peak', 8, 1], ['breakdown', 12, 1], ['breakdown', 12, 0]] as Array<[Chapter, number, number]>) {
    beat = play(s, ch, beat, beats, { length: 48, at: ch === 'breakdown' ? 20 : 0, more: { drops }, each: function () {
      const now = s.beast(), z = s.u.uFrozenOn.value[0].z;
      if (now !== was) { if (was) assert.ok(there < 0.05 && z < 0.05, was + ' became ' + now + ' while ' + there.toFixed(2) + ' of it was to be seen'); log.push(now); }
      was = now; there = z;
    } });
  }
  assert.deepEqual(log, ['mammoth', 'triceratops', 'mammoth']);
});
/** How deep one block sticks in another (0: not at all): boxes, by the axis that parts them best. */
function sunk(s: DancingCubes, i: number, j: number): number {
  const ax = [i, j].map(function (n) { const o = n * STRIDE + 4, q = new THREE.Quaternion(s.cubes[o], s.cubes[o + 1], s.cubes[o + 2], s.cubes[o + 3]); return [0, 1, 2].map(function (k) { return new THREE.Vector3().setComponent(k, 1).applyQuaternion(q); }); });
  const d = at(s, j).sub(at(s, i)), all = ax[0].concat(ax[1]);
  for (const u of ax[0]) for (const v of ax[1]) { const c = new THREE.Vector3().crossVectors(u, v); if (c.lengthSq() > 1e-4) all.push(c.normalize()); }
  let least = Infinity;
  for (const n of all) {
    const r = [i, j].map(function (m, k) { return half(s, m) * ax[k].reduce(function (x, u) { return x + Math.abs(u.dot(n)); }, 0); });
    least = Math.min(least, r[0] + r[1] - Math.abs(d.dot(n)));
  }
  return Math.max(0, least);
}
for (const [length, drops] of [[288, 0], [96, 0], [48, 1], [32, 0]]) test('Dancing Cubes, a breakdown of ' + length + ' beats after ' + drops + ' drops: nothing sticks in the three blocks, hangs before what is in the great one, or comes over us like a roof', function () {
  const s = cubes(), eye = s.camera.position;
  let beat = 40;
  for (let b = 0; b < length - 1; b += length / 24) {
    beat = play(s, 'breakdown', beat, length / 24, { length, at: b, dt: 1 / 20, more: { drops } });
    if (b < 11) continue; // (they are on their way)
    const G = at(s, P.holds[0]), way = G.clone().sub(eye), far = way.length();
    for (let j = 0; j < NE; j++) {
      const h = half(s, j), k = P.holds.indexOf(j), what = length + ' beats, beat ' + (b + length / 24).toFixed(0) + ': block ' + j + ' of ' + h.toFixed(2);
      if (h < 0.03) continue;
      for (const i of P.holds.slice(k + 1)) if (at(s, i).distanceTo(at(s, j)) < 1.74 * (half(s, i) + h)) assert.ok(sunk(s, i, j) < 0.02, what + ' sticks ' + sunk(s, i, j).toFixed(2) + ' deep in one of the three');
      if (k >= 0) continue;
      if (h > 0.95) assert.ok(at(s, j).distanceTo(eye) > 5, what + ' is ' + at(s, j).distanceTo(eye).toFixed(1) + ' from the eye');
      const d = at(s, j).sub(eye), u = d.dot(way) / far;
      if (h > 0.12 && u > 0.5 && u < far * 0.9 && far > 2) assert.ok(d.addScaledVector(way, -u / far).length() > half(s, P.holds[0]) * 0.4 * u / far, what + ' hangs before the beast');
    }
  }
});
test('Dancing Cubes: the sky is drawn with the camera\'s own axes, in every chapter', function () {
  for (const ch of CHAPTERS) {
    const s = cubes(), sky = materials(s).filter(function (m) { return 'uCamR' in m.uniforms && m.uniforms.uFine.value === 1; })[0].uniforms;
    play(s, ch, 40, 3, { length: 32, at: 12 });
    const e = s.camera.matrixWorld.elements;
    [[sky.uCamR.value, 0, 1], [sky.uCamU.value, 4, 1], [sky.uCamF.value, 8, -1]].forEach(function ([v, k, sg]) {
      const d = Math.hypot(v.x - sg * e[k], v.y - sg * e[k + 1], v.z - sg * e[k + 2]);
      assert.ok(d < 1e-6, ch + ': an axis of the sky is off by ' + d);
    });
  }
});
test('Dancing Cubes: the letters stay in their own halo when a chapter changes on the beat', function () {
  for (const [from, to] of [['intro', 'groove'], ['groove', 'build'], ['drop', 'peak'], ['peak', 'outro']] as Array<[Chapter, Chapter]>) {
    const s = cubes();
    const beat = play(s, from, 16, 4 - 0.02, { length: 64, at: from === 'drop' ? 12 : 60 }); // the change falls on the beat, with the kick in it
    play(s, to, beat, 3, { length: 64, each: function (b) {
      let far = 0;
      P.voxels.forEach(function (v, n) { far = Math.max(far, Math.abs(at(s, NE + n).sub(s.u.uLogoPos.value).dot(s.u.uLogoX.value))); });
      const wide = far / (s.pose.lw / 2 * 37 / 37.5);
      assert.ok(to === 'peak' ? wide > 0.9 && wide < 1.2 : Math.abs(wide - 1) < 0.1, from + ' to ' + to + ' at ' + b.toFixed(2) + ': the letters are ' + wide.toFixed(2) + ' of their halo');
    } });
  }
});

test('Dancing Cubes: what flies past begins again far ahead, and nobody sees it jump', function () {
  for (const ch of ['groove', 'peak', 'outro'] as Chapter[]) {
    const s = cubes(), first = s.plan.k.length, w = steps(s, ch, ch, 24);
    assert.ok(first > 0 && w.move < 0.2 && w.grow < 0.2, ch + ': ' + JSON.stringify(w));
  }
});

// A DJ loops: the story goes back by a few beats, again and again
test('Dancing Cubes: the last beats of a build looped eight times take no brick down, and nothing piles up', function () {
  for (const loop of [1, 2, 4, 8, 16]) {
    const s = cubes();
    let beat = play(s, 'build', 0, 8, { length: 32, at: 24 });
    const A = s.cubes, bricks = function (): number { let n = 0; for (let i = 0; i < NE; i++) if (P.turn[i] >= 0 && Math.abs(A[i * STRIDE] - P.bx[i]) < 0.3 && Math.abs(A[i * STRIDE + 1] - P.by[i]) < 0.3) n++; return n; };
    assert.equal(bricks(), ROWS * COLS);
    for (let k = 0; k < (loop > 4 ? 2 : 8); k++) beat = play(s, 'build', beat, loop, { length: 32, at: 32 - loop, dt: 1 / 30, each: function () { assert.equal(bricks(), ROWS * COLS, 'a loop of ' + loop); } });
    finite(s, 'looped');
  }
  // a build of two beats after an outro: the wall still stands at its end
  const s = cubes(), beat = play(s, 'outro', 0, 4, { length: 32 });
  play(s, 'build', beat, 2, { length: 2 });
  finite(s, 'a build of two beats');
  let far = 0;
  for (let i = 0; i < NE; i++) far = Math.max(far, at(s, i).length());
  assert.ok(far < 80, 'a cube is ' + far + ' away');
});
test('Dancing Cubes: a drop looped in its first beats is one burst, not eight', function () {
  const s = cubes();
  let beat = play(s, 'drop', 0, 4, {}), k = 0;
  for (; k < 6; k++) beat = play(s, 'drop', beat, 4, { length: 16, each: function () { assert.ok(s.u.uFog.value.w < 0.01, 'the bang again'); assert.ok(logoShare(s) > 0.75); } });
});

test('Dancing Cubes: a show that comes back without enter() starts like a new one', function () {
  for (const ch of CHAPTERS) {
    const fresh = cubes(), back = cubes();
    let beat = play(back, 'peak', 700, 8, { length: 32, more: { drops: 2 } });
    beat = play(back, 'breakdown', beat, 3, { length: 32 }); // it was last seen in the middle of a change
    play(fresh, ch, 2, 3, { length: 32, at: 6 });
    play(back, ch, 2, 3, { length: 32, at: 6 });
    same(back, fresh, ch);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The story
// ---------------------------------------------------------------------------------------------------------------
test('Dancing Cubes: how long a chapter is, as far as it is known', function () {
  assert.equal(lengthOf(tell('intro', 8, 64), 16), 64);
  assert.equal(lengthOf(tell('intro', 8, 32, { beatsLeft: null }), 16), 32); // the microphone's estimate
  assert.equal(lengthOf(tell('intro', 0, 32, { beatsLeft: null }), 16), 16);
  assert.equal(lengthOf(tell('build', 200, 32, { beatsLeft: null }), 32), 200);  // held: p stands at 1
});

for (const length of [16, 64, 416]) test('Dancing Cubes, an intro of ' + length + ' beats: one cube, then a row, then the letters, then they are everywhere', function () {
  const s = cubes(), t = introSteps(tell('intro', 0, length)), log: Array<[number, number]> = [], total = P.voxels.length;
  const row = P.voxels.filter(function (v) { return v[1] === 0; }).length;
  assert.ok(t.row > 1 && t.row < t.all && t.all < t.out && t.out < length);
  const marks = [t.row * 0.28, t.row * 0.95, t.all, t.out + 1, length - 0.5];
  for (const m of marks) { const q = cubes(), cue = Math.max(0, m - 3); play(q, 'intro', 4 + cue, Math.min(m, 3), { length, at: cue }); log.push([shown(q, NE, q.N), shown(q)]); }
  assert.deepEqual(log[0], [1, 0], 'one cube: ' + log[0]);
  assert.deepEqual(log[1], [1, 0], 'still one: ' + log[1]);
  assert.ok(log[2][0] >= row * 0.9 && log[2][0] < total * 0.4, 'a row: ' + log[2]);
  assert.equal(log[3][0], total, 'the letters are whole');
  assert.ok(log[4][1] > NE * 0.55, 'they are everywhere: ' + log[4]);
  finite(s, 'intro');
});

/** A letter's cube as it stands in the logo's own frame, in cubes from its place: along x, up, and its roll about x in degrees. */
function inPlace(s: DancingCubes, n: number): { x: number; y: number; roll: number } {
  const u = s.u, d = at(s, NE + n).sub(u.uLogoPos.value), V = s.pose.lw / 75, o = (NE + n) * STRIDE + 4, v = P.voxels[n];
  const Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u.uLogoX.value, u.uLogoY.value, u.uLogoZ.value)).invert().multiply(new THREE.Quaternion(s.cubes[o], s.cubes[o + 1], s.cubes[o + 2], s.cubes[o + 3]));
  return { x: d.dot(u.uLogoX.value) / V - v[0], y: d.dot(u.uLogoY.value) / V - v[1], roll: 2 * Math.atan2(Q.x, Q.w) * 180 / Math.PI };
}
/** The class: what happens ON the beat is told by the music's clock, never by the chapter's count from the moment the show came in. */
const ENTRIES = [0, 0.25, 0.5, 0.75]; // how far into a beat the show comes in
for (const [who, length, more] of [['the microphone', 16, { source: 'microphone' }], ['an intro of an odd length', 18, {}], ['a long intro', 64, {}]] as Array<[string, number, Partial<Story>]>) {
  test('Dancing Cubes, intro (' + who + '): every cube lands and flashes at its own place in the beat, whatever moment the show came in at', function () {
    const until = introSteps(tell('intro', 0, length)).out + 1.5;
    let first: number[] | null = null;
    for (const late of ENTRIES) {
      const s = cubes(), landed = P.voxels.map(function () { return NaN; }), was = new Float32Array(P.voxels.length).fill(9);
      play(s, 'intro', 32 + late, until, { length, more, each: function (b) { P.voxels.forEach(function (_, n) { const g = s.cubes[(NE + n) * STRIDE + 9]; if (g - was[n] > 0.5) landed[n] = (b + late) % 1; was[n] = g; }); } });
      assert.ok(landed.filter(function (x) { return x === x; }).length > P.voxels.length * 0.9, 'they land: ' + landed.filter(function (x) { return x === x; }).length);
      if (!first) { first = landed; continue; }
      landed.forEach(function (x, n) { const d = x - first![n]; if (d === d) assert.ok(Math.abs(d - Math.round(d)) < 0.06, 'came in ' + late + ' into a beat: cube ' + P.voxels[n] + ' lands ' + x.toFixed(2) + ' into the beat, and ' + first![n].toFixed(2) + ' when the show comes in on one'); });
    }
  });
  test('Dancing Cubes, intro (' + who + '): no cube of the row pops up or snaps round, whatever moment the show came in at', function () {
    const until = introSteps(tell('intro', 0, length)).out + 1.5, row = P.voxels.map(function (_, n) { return n; }).filter(function (n) { return P.voxels[n][1] === 0; });
    for (const late of ENTRIES) {
      const s = cubes(), glow = new Float32Array(P.voxels.length).fill(9), y = new Float32Array(P.voxels.length), roll = new Float32Array(P.voxels.length), size = new Float32Array(P.voxels.length), down = new Uint8Array(P.voxels.length);
      play(s, 'intro', 32 + late, until, { length, more, each: function (b) { for (const n of row) {
        const q = inPlace(s, n), g = s.cubes[(NE + n) * STRIDE + 9], where = 'came in ' + late + ' into a beat, beat ' + b.toFixed(2) + ': cube ' + P.voxels[n];
        if (g - glow[n] > 0.5) { down[n] = 1; assert.ok(q.y < 0.2, where + ' lands ' + q.y.toFixed(2) + ' of its height over its place'); }
        else if (down[n]) assert.ok(Math.abs(q.y - y[n]) < 0.3, where + ' jumps by ' + (q.y - y[n]).toFixed(2) + ' of its height in a frame');
        const turn = q.roll - roll[n]; // (a quarter turn of a cube is no turn)
        if (size[n] > 0) assert.ok(Math.abs(turn - 90 * Math.round(turn / 90)) < 12, where + ' snaps round by ' + turn.toFixed(0) + ' degrees');
        glow[n] = g; y[n] = q.y; roll[n] = q.roll; size[n] = half(s, NE + n);
      } } });
    }
  });
}
/**
 * The class: a motion ON the beat takes its place in the beat from the music (audio.beatPhase), never from the show's
 * own count, which can stand still while the music plays: a deck loops, its story stalls, the beat clock is set back.
 * At 120 BPM a beat is 30 frames, so each frame of a held state has its twin in a beat of free play.
 */
const HELD: Array<{ name: string; hold: (s: DancingCubes, beat: number, at: number, each: () => void) => void }> = [1, 2, 4].map(function (loop) {
  return { name: 'the last ' + loop + ' beats looped', hold: function (s: DancingCubes, beat: number, at: number, each: () => void) { for (let k = 0; k * loop < 6; k++) beat = play(s, 'intro', beat, loop, { length: 64, bpm: 120, at: at - loop, each }); } };
}).concat([
  { name: 'the count stands still', hold: function (s, beat, at, each) { play(s, 'intro', beat, 6, { length: 64, bpm: 120, at, more: { beatsIn: at, p: at / 64, beatsLeft: 64 - at }, each }); } },
].concat([-0.4, -0.2, 0.2, 0.4].map(function (shift) {
  return { name: 'the beat clock set by ' + shift, hold: function (s: DancingCubes, beat: number, at: number, each: () => void) { play(s, 'intro', beat + shift, 6, { length: 64, bpm: 120, at, each, change: function (inn) { return { t: (32 + inn) / 2 }; } }); } }; // (the show's own time goes on from where it was)
})));
/** What the letters' cubes do in one beat of free play, frame by frame, from beat `at` of an intro. */
function freeBeat(at: number, look: (s: DancingCubes) => number): number[] {
  const s = cubes(), out: number[] = [], beat = play(s, 'intro', 32, at, { length: 64, bpm: 120 });
  play(s, 'intro', beat, 1, { length: 64, bpm: 120, at, each: function () { out.push(look(s)); } });
  return out;
}
const rowAt = function (gx: number): number { return P.voxels.findIndex(function (v) { return v[0] === gx && v[1] === 0 && v[2] === 2; }); };
const inBeat = function (): number { return Math.round(U_PHASE.now * 30) % 30; };
const U_PHASE = { now: 0 };
for (const h of HELD) test('Dancing Cubes, intro, ' + h.name + ': the row hops and the first cube rolls on every beat of the music, as in free play', function () {
  // the hop, after 13 beats: a cube that landed long ago
  const n = rowAt(1), hop = freeBeat(14, function (s) { return inPlace(s, n).y; }), top = Math.max.apply(null, hop);
  assert.ok(top > 0.3, 'it hops at all: ' + top);
  let s = cubes(), beat = play(s, 'intro', 32, 13, { length: 64, bpm: 120 }), f = 0;
  const spy = function (sc: DancingCubes): void { const up = sc.update.bind(sc); sc.update = function (fr: Frame) { U_PHASE.now = fr.audio.beatPhase; up(fr); }; };
  spy(s);
  h.hold(s, beat, 13, function () { if (f++ < 1) return; const y = inPlace(s, n).y, want = hop[inBeat()]; assert.ok(Math.abs(y - want) < 0.03, 'frame ' + f + ', ' + U_PHASE.now.toFixed(2) + ' into the beat: the cube stands ' + y.toFixed(2) + ' up, in free play ' + want.toFixed(2)); });
  // whatever has landed hops along from the next beat on, also what landed just before
  s = cubes(); beat = play(s, 'intro', 32, 13, { length: 64, bpm: 120 });
  const lo = new Float32Array(75).fill(9), hi = new Float32Array(75).fill(-9), down: number[] = [];
  for (let gx = -37; gx <= 37; gx++) if (rowAt(gx) >= 0 && half(s, NE + rowAt(gx)) > 0 && inPlace(s, rowAt(gx)).y < 0.3) down.push(gx);
  f = 0;
  h.hold(s, beat, 13, function () { if (f++ < 45) return; for (const gx of down) { const y = inPlace(s, rowAt(gx)).y; lo[gx + 37] = Math.min(lo[gx + 37], y); hi[gx + 37] = Math.max(hi[gx + 37], y); } });
  assert.ok(down.length > 20, 'cubes that have landed: ' + down.length);
  for (const gx of down) assert.ok(hi[gx + 37] - lo[gx + 37] > 0.2, 'cube ' + gx + ' stands still');
  // the first cube's roll, after 5 beats
  const m = rowAt(0), turn = freeBeat(5, function (sc) { return inPlace(sc, m).roll; });
  s = cubes(); beat = play(s, 'intro', 32, 5, { length: 64, bpm: 120 }); f = 0;
  spy(s);
  const steps = new Set<number>();
  h.hold(s, beat, 5, function () { if (f++ < 1 || f > 75) return; const d = inPlace(s, m).roll - turn[inBeat()], e = Math.abs(d - 90 * Math.round(d / 90)); steps.add(Math.round(inPlace(s, m).roll)); assert.ok(e < 3, 'frame ' + f + ', ' + U_PHASE.now.toFixed(2) + ' into the beat: the first cube is turned ' + e.toFixed(0) + ' degrees off'); });
  assert.ok(steps.size > 10, 'it rolls');
});
for (const h of HELD.slice(0, 4)) test('Dancing Cubes, intro, ' + h.name + ': what was falling comes down and joins in, its flash goes out, and nothing new begins to fall', function () {
  for (const at of [9.4, 13, 13.6, 22.2]) { // in the row, and in the other rows of the letters
    const s = cubes(), N = P.voxels.length, hi = new Float32Array(N).fill(-9), lo = new Float32Array(N).fill(9), beat = play(s, 'intro', 32, at, { length: 64, bpm: 120 });
    const there = P.voxels.map(function (_, n) { return half(s, NE + n) > 0; }), falling = P.voxels.filter(function (_, n) { return there[n] && inPlace(s, n).y > 0.6; }).length;
    assert.ok(falling > 0, 'some are falling at ' + at);
    let f = 0;
    h.hold(s, beat, at, function () { if (f++ < 60) return; P.voxels.forEach(function (v, n) { if (!there[n]) return; const y = inPlace(s, n).y; hi[n] = Math.max(hi[n], y); lo[n] = Math.min(lo[n], y); assert.ok(s.cubes[(NE + n) * STRIDE + 9] < 0.4, 'held at ' + at + ': cube ' + v + ' still flashes'); }); });
    P.voxels.forEach(function (v, n) {
      assert.equal(half(s, NE + n) > 0, there[n], 'held at ' + at + ': cube ' + v + (there[n] ? ' is gone' : ' has begun to fall'));
      if (!there[n]) return;
      assert.ok(hi[n] < 0.8 && lo[n] < 0.15, /* (the first cube's own hop is 0.71) */ 'held at ' + at + ': cube ' + v + ' hangs ' + lo[n].toFixed(2) + ' over its place');
      if (v[1] === 0) assert.ok(hi[n] - lo[n] > 0.2, 'held at ' + at + ': cube ' + v + ' stands still');
    });
    // and as the story goes on nobody goes back up
    play(s, 'intro', beat + (h.name.includes('looped') ? 8 : 6), 3, { length: 64, bpm: 120, at, each: function () { P.voxels.forEach(function (v, n) { if (there[n]) assert.ok(inPlace(s, n).y < 0.8, 'let go at ' + at + ': cube ' + v + ' is up in the air again'); }); } });
  }
});
test('Dancing Cubes, intro: a loop on the decks holds what has landed, and nobody jumps', function () {
  for (const loop of [0.5, 1, 4]) for (const late of [0, 0.5]) {
    const s = cubes(), y = new Float32Array(P.voxels.length);
    let beat = play(s, 'intro', 32 + late, 13, { length: 64, bpm: 120 });
    const many = shown(s, NE, s.N), row = P.voxels.map(function (_, n) { return n; }).filter(function (n) { return P.voxels[n][1] === 0 && half(s, NE + n) > 0 && inPlace(s, n).y < 0.6; }); // (those that have landed: what still falls is fast)
    for (const n of row) y[n] = inPlace(s, n).y;
    for (let k = 0; k * loop < 8; k++) beat = play(s, 'intro', beat, loop, { length: 64, bpm: 120, at: 13 - loop, each: function () {
      assert.ok(shown(s, NE, s.N) >= many, 'a cube is gone');
      for (const n of row) { const q = inPlace(s, n).y; assert.ok(Math.abs(q - y[n]) < 0.3, 'loop of ' + loop + ': cube ' + P.voxels[n] + ' jumps by ' + (q - y[n]).toFixed(2)); y[n] = q; }
    } });
  }
});
test('Dancing Cubes, intro: where the beat clock is set anew the eye glides on, and never backs up', function () {
  for (const length of [16, 64]) for (const shift of [-0.45, -0.2, 0.2, 0.45]) {
    const change = function (inn: number): Partial<Frame> { return { t: inn / 2 }; };
    const track = function (by: number): number[] { const s = cubes(), from = length * 0.25, beat = play(s, 'intro', 32, from, { length, bpm: 120, change }), out = [Math.log(s.pose.ld)]; play(s, 'intro', beat + by, 3, { length, bpm: 120, at: from, change, each: function () { out.push(Math.log(s.pose.ld)); } }); return out; };
    const steps = function (a: number[]): number[] { return a.slice(1).map(function (x, i) { return x - a[i]; }); };
    const most = Math.max.apply(null, steps(track(0))), now = steps(track(shift));
    assert.ok(Math.max.apply(null, now) < most * 2 + 1e-6, 'an intro of ' + length + ', set by ' + shift + ': the eye steps by ' + (Math.max.apply(null, now) * 100).toFixed(1) + '% of its distance in a frame, in free play by ' + (most * 100).toFixed(1) + '%');
    assert.ok(Math.min.apply(null, now) > -1e-6, 'an intro of ' + length + ', set by ' + shift + ': the eye backs up');
  }
});
test('Dancing Cubes, intro: where the beat clock is set anew, as the decks take over, nothing that has landed goes back up', function () {
  const row = P.voxels.map(function (_, n) { return n; }).filter(function (n) { return P.voxels[n][1] === 0; });
  for (const shift of [-0.45, -0.2, 0.2, 0.45]) {
    const s = cubes(), change = function (inn: number): Partial<Frame> { return { t: inn * 60 / 140 }; }; // (only the beat is set anew, the show's own time goes on)
    let beat = play(s, 'intro', 32, 12, { length: 64, change }), y = row.map(function (n) { return inPlace(s, n).y; });
    const landed = row.map(function (n, k) { return half(s, NE + n) > 0 && y[k] < 0.6; }), many = shown(s, NE, s.N);
    beat = play(s, 'intro', beat + shift, 2, { length: 64, at: 12, change, each: function (b) {
      assert.ok(shown(s, NE, s.N) >= many, 'set by ' + shift + ': a cube is gone at beat ' + b.toFixed(2));
      row.forEach(function (n, k) { const q = inPlace(s, n).y; if (landed[k]) assert.ok(q < 0.75, 'set by ' + shift + ', beat ' + b.toFixed(2) + ': cube ' + P.voxels[n] + ' stands ' + q.toFixed(2) + ' over its place'); y[k] = q; });
    } });
  }
});
test('Dancing Cubes: in no other chapter does a letter\'s cube jump out of its place, whatever moment the chapter began at', function () {
  for (const ch of ['groove', 'breakdown', 'build', 'peak', 'outro'] as Chapter[]) for (const late of ENTRIES) {
    const s = cubes(), x = new Float32Array(P.voxels.length), y = new Float32Array(P.voxels.length);
    play(s, ch, 32 + late, 8, { length: 17, more: { source: 'microphone' }, each: function (b) { for (let n = 0; n < P.voxels.length; n += 7) {
      const q = inPlace(s, n);
      if (b > 0) assert.ok(Math.hypot(q.x - x[n], q.y - y[n]) < 0.2, ch + ', begun ' + late + ' into a beat, beat ' + b.toFixed(2) + ': cube ' + P.voxels[n]);
      x[n] = q.x; y[n] = q.y;
    } } });
  }
});

test('Dancing Cubes, groove: the bass cubes swell on the beat and the hats\' cubes between two, on the music\'s clock, not the scene\'s', function () {
  for (const late of [0, 0.5]) { // the scene came in on the beat, or between two
    const s = cubes(), swell = [0, 2].map(function () { return Array.from({ length: 10 }, function () { return [0, 0]; }); });
    play(s, 'groove', 32 + late, 8, { length: 64, bpm: 120, each: function (b) {
      const n = [0, 0], at10 = Math.floor(((b + late) % 1) * 10);
      for (let i = 0; i < NE; i += 3) if (P.fam[i] !== 1) n[P.fam[i] / 2] += half(s, i);
      n.forEach(function (x, k) { swell[k][at10][0] += x; swell[k][at10][1]++; });
    } });
    const peak = swell.map(function (a) { const m = a.map(function (x) { return x[0] / x[1]; }), top = Math.max.apply(null, m); assert.ok(top > Math.min.apply(null, m) * 1.08); return m.indexOf(top); });
    assert.ok(peak[0] <= 1 && peak[1] >= 5 && peak[1] <= 6, 'the biggest at ' + peak + ' tenths of the beat');
  }
});

test('Dancing Cubes, breakdown: they let go and float like ice, slowly, and only a few of the smaller ones are before the logo', function () {
  const s = cubes();
  const beat = play(s, 'groove', 0, 6, { length: 32 });
  let fast = 0;
  const p0 = Array.from({ length: 200 }, function () { return new THREE.Vector3(); });
  play(s, 'breakdown', beat, 40, { length: 40, each: function (b) {
    if (b > 12) for (let k = 0; k < 200; k++) { const p = at(s, k * 60); if (b > 12.1) fast = Math.max(fast, p.distanceTo(p0[k])); p0[k].copy(p); }
  } });
  let ice = 0, inWay = 0;
  for (let i = 0; i < NE; i++) {
    ice += s.cubes[i * STRIDE + 10];
    const v = seen(s, i);
    if (v.z > 0.5 && v.z < 5.5 && half(s, i) / v.z > 0.02 && Math.abs(v.x) < 0.3 && Math.abs(v.y) < 0.1) inWay++;
  }
  assert.equal(ice, NE, 'all of them are ice');
  assert.ok(fast < 0.03, 'nothing hurries: ' + fast);
  assert.ok(inWay < 40 && hidden(s) < 0.4, inWay + ' cubes before the letters');
});

for (const length of [2, 32, 128]) test('Dancing Cubes, a build of ' + length + ' beats: row on row a wall goes up, whole before the drop, and it hides the sky', function () {
  let last = -1;
  const rows: number[] = [];
  for (const p of [0.1, 0.3, 0.5, 0.7, 0.85, 0.97]) {
    const s = cubes();
    play(s, 'build', 8, Math.min(length * p, 4), { length, at: Math.max(0, length * p - 4) });
    let n = 0, top = 0;
    for (let i = 0; i < NE; i++) if (P.turn[i] >= 0 && Math.hypot(at(s, i).x - P.bx[i], at(s, i).y - P.by[i]) < 0.12 && Math.abs(at(s, i).z - WALL_Z) < 0.7) { n++; top = Math.max(top, P.by[i]); }
    assert.ok(n >= last, 'bricks at ' + p + ': ' + n + ' after ' + last);
    last = n; rows.push(n);
    if (p < 0.9) continue;
    assert.equal(n, ROWS * COLS, 'the wall is whole');
    // whatever way the eye looks it sees bricks: the wall's corners lie outside the picture
    const w = (COLS - 0.6) / 2 * PITCH, h = ROWS / 2 * PITCH;
    for (const x of [-w, w]) for (const y of [-h, h]) {
      const v = new THREE.Vector3(x, y, WALL_Z).applyMatrix4(s.camera.matrixWorldInverse).applyMatrix4(s.camera.projectionMatrix);
      assert.ok(Math.abs(v.x) > 1 && Math.abs(v.y) > 1, 'a corner of the wall is in the picture: ' + v.x.toFixed(2) + ', ' + v.y.toFixed(2));
    }
    // and the logo is behind it, grown as wide as the picture
    assert.ok(s.u.uLogoPos.value.z < WALL_Z - 0.5 && logoShare(s) > 0.8, 'the logo waits behind it');
  }
  assert.ok(rows[0] < ROWS * COLS * 0.2 && rows[2] > ROWS * COLS * 0.2, 'it grows: ' + rows);
  assert.equal(laid(1), 1);
});

test('Dancing Cubes, a build heard by the microphone: the wall stands whole when p has come two thirds of the way', function () {
  const s = cubes(), mic: Partial<Story> = { source: 'microphone', beatsLeft: null, toDrop: null };
  let n = 0;
  play(s, 'build', 8, 9, { length: 13.5, more: mic });
  for (let i = 0; i < NE; i++) if (P.turn[i] >= 0 && Math.abs(at(s, i).x - P.bx[i]) < 0.3 && Math.abs(at(s, i).y - P.by[i]) < 0.3) n++;
  assert.equal(n, ROWS * COLS);
  assert.ok(logoShare(s) > 0.75, 'and the logo has grown behind it: ' + logoShare(s).toFixed(2));
});

test('Dancing Cubes, drop: the wall bursts, and within two beats the logo stands as wide as the picture, with nothing before it', function () {
  const s = cubes();
  const beat = play(s, 'build', 0, 4, { length: 32, at: 28 });
  const wall = Array.from({ length: NE }, function (_, i) { return i; }).filter(function (i) { return P.turn[i] >= 0; });
  let near = 0, thrown = 0;
  play(s, 'drop', beat, 16, { each: function (b) {
    if (b > 0.9 && !thrown) thrown = wall.filter(function (i) { return Math.hypot(at(s, i).x - P.bx[i], at(s, i).y - P.by[i], at(s, i).z - WALL_Z) > 1.5; }).length;
    if (b < 2) return;
    assert.ok(logoShare(s) > 0.78 && logoShare(s) < 1, 'its width at ' + b.toFixed(1) + ': ' + logoShare(s).toFixed(2));
    for (const i of wall) { const v = seen(s, i); if (v.z > 0.5 && v.z < 7 && half(s, i) > 0.01 && Math.abs(v.x) < 0.8 && Math.abs(v.y) < 0.3) near++; }
  } });
  assert.ok(thrown > wall.length * 0.8, 'the bricks fly: ' + thrown + ' of ' + wall.length);
  assert.equal(near, 0, 'bricks hang before the letters');
});

test('Dancing Cubes, peak: a sea in waves, the eye always over it, and a new colour runs through the letters on every bar', function () {
  for (const variant of [0, 1, 2, 3]) {
    const s = cubes();
    let lowest = 9, high = 0;
    const hues: number[] = [];
    play(s, 'peak', 0, 26, { length: 64, variant, each: function (b) {
      if (b < 8) return;
      const cam = s.camera.position;
      for (let i = 0; i < NE; i++) {
        const o = i * STRIDE, dx = s.cubes[o] - cam.x, dz = s.cubes[o + 2] - cam.z;
        if (Math.abs(dx) < 0.45 && Math.abs(dz) < 0.45) lowest = Math.min(lowest, Math.abs(cam.y - s.cubes[o + 1]) - s.cubes[o + 3]);
        high = Math.max(high, s.cubes[o + 1]);
      }
      if (Math.abs(b % 4 - 3.8) < 0.02) hues.push(s.cubes[NE * STRIDE + 8]);
    } });
    assert.ok(lowest > 0.25, 'look ' + variant + ': the eye is ' + lowest.toFixed(2) + ' from a cube');
    if (variant !== 2) assert.ok(high > -0.6, 'look ' + variant + ': waves as tall as ' + high.toFixed(2)); // (the sea lies at -2.6)
    assert.equal(new Set(hues.map(Math.round)).size, 3, 'three colours in turn: ' + hues);
  }
});

test('Dancing Cubes, peak: the bar the letters turn on is the music\'s, counted from the drop, wherever that fell', function () {
  for (const origin of [0, 1, 7, 18]) {
    const s = cubes(), turns: number[] = [];
    let was = NaN;
    play(s, 'peak', 40, 12, { length: 64, origin, each: function (b) { const h = Math.round(s.cubes[NE * STRIDE + 8]); if (b > 0.1 && h !== was && was === was) turns.push(40 + b - origin); was = h; } });
    assert.ok(turns.length >= 2, 'it turns');
    for (const t of turns) assert.ok(((t % 4) + 4) % 4 < 0.6, 'origin ' + origin + ': it turns at beat ' + t.toFixed(2) + ' of the phrase');
  }
});

test('Dancing Cubes, peak: the giants come nearer with the dawn, and never stand behind the letters', function () {
  for (const variant of [0, 1, 2, 3]) for (const p of [0, 1]) {
    const s = cubes();
    play(s, 'peak', 0, 12, { length: 64, variant, at: 20, more: { p }, dt: 1 / 30 });
    const c = s.u.uLogoPos.value.clone().applyMatrix4(s.camera.matrixWorldInverse).applyMatrix4(s.camera.projectionMatrix), w = logoShare(s);
    for (const i of P.giants) { const v = seen(s, i), r = half(s, i) * 1.4 / v.z / Math.tan(s.camera.fov * Math.PI / 360) / s.camera.aspect; assert.ok(half(s, i) === 0 || Math.abs(v.x - c.x) - r > w * 0.9, 'look ' + variant + ', p ' + p + ': a giant at ' + v.x.toFixed(2) + ', the letters reach ' + w.toFixed(2)); }
  }
});

test('Dancing Cubes, peak: the letters\' halo has the colours the letters have, and no third one on the way', function () {
  const rgb = { a: new THREE.Color(1, 0, 0), b: new THREE.Color(0, 1, 0), c: new THREE.Color(0, 0, 1) }, s = cubes();
  play(s, 'peak', 32, 16, { length: 64, change: function () { return { colors: rgb }; }, each: function (b) {
    if (b < 1) return;
    let second = 0;
    for (let n = 0; n < P.voxels.length; n++) second += Math.max(0, 1 - Math.abs(s.cubes[(NE + n) * STRIDE + 8] - 1)) / P.voxels.length;
    const g = s.u.uTint.value.y;
    assert.ok(Math.abs(g - second) < 0.2, 'beat ' + b.toFixed(2) + ': ' + (second * 100).toFixed(0) + '% of the letters show the second colour, the halo ' + (g * 100).toFixed(0) + '%'); // (a deep third colour is lifted by a tenth of white)
  } });
});
test('Dancing Cubes: a build cut short leaves no brick marked as on its way', function () {
  const s = cubes(), flying = (s as unknown as { flying: Uint8Array }).flying, many = function (): number { return flying.reduce(function (n, x) { return n + x; }, 0); };
  let beat = play(s, 'build', 0, 3, { length: 32, at: 12 });
  assert.ok(many() > 10, 'bricks were on their way: ' + many());
  beat = play(s, 'groove', beat, 1, { length: 32 });
  assert.equal(many(), 0);
});

test('Dancing Cubes, outro: the waves settle into a level floor, and on every beat a key goes down', function () {
  const s = cubes();
  const beat = play(s, 'peak', 0, 12, { length: 32 });
  const downs: number[] = [];
  let was = new Set<number>();
  play(s, 'outro', beat, 48, { length: 64, each: function (b) {
    if (b < 24) return;
    const now = new Set<number>();
    for (let i = 0; i < NE; i++) if (P.gx[i] % 4 === 1 && at(s, i).z > -8 && at(s, i).z < -2 && at(s, i).y < -2.6 - 0.1) now.add(Math.floor(P.gx[i] / 4));
    now.forEach(function (k) { if (!was.has(k)) downs.push(b); });
    was = now;
  } });
  const ys = Array.from({ length: NE }, function (_, i) { return i; }).filter(function (i) { return !P.giants.includes(i) && Math.abs(at(s, i).x) < 4.5; }) // (its sides fall away towards the end)
   .map(function (i) { return at(s, i).y; });
  assert.ok(Math.max.apply(null, ys) < -2.55 && Math.min.apply(null, ys) > -3.1, 'a floor: ' + Math.min.apply(null, ys) + ' to ' + Math.max.apply(null, ys));
  for (let b = 25; b < 47; b++) assert.ok(downs.some(function (d) { return Math.abs(d - b) < 0.45; }), 'no key goes down about beat ' + b);
});

test('Dancing Cubes: at every drop the logo is as wide as the picture and no wider: no letter is cut', function () {
  for (const drops of [1, 2, 3]) {
    const s = cubes();
    let most = 0;
    play(s, 'drop', 0, 16, { more: { drops }, each: function (b) { if (b > 2) P.voxels.forEach(function (v, n) { if (Math.abs(v[0]) >= 36) most = Math.max(most, Math.abs(seen(s, NE + n).x)); }); } });
    assert.ok(most > 0.8 && most < 1, 'after ' + drops + ': its ends stand at ' + most.toFixed(2));
  }
});

test('Dancing Cubes, intro: the row that grows stays in the picture', function () {
  for (const length of [16, 64]) {
    const s = cubes(), t = introSteps(tell('intro', 0, length));
    play(s, 'intro', 0, t.out, { length, each: function (b) {
      if (b < t.row + 0.2) return;
      P.voxels.forEach(function (v, n) { if (v[1] === 0 && v[2] === 2 && half(s, NE + n) > 0.012) { const q = seen(s, NE + n), x = Math.abs(q.x); assert.ok(x < 1.02 || Math.abs(q.y) > 1, 'length ' + length + ', beat ' + b.toFixed(1) + ': a cube of the row stands at ' + x.toFixed(2)); } });
    } });
  }
});

test('Dancing Cubes: the logo is small through the story and as wide as the picture at the drop', function () {
  const share: Partial<Record<Chapter, number>> = {};
  for (const ch of CHAPTERS) { const s = cubes(); play(s, ch, 4, 6, { length: 64, at: ch === 'intro' ? 56 : 4 }); share[ch] = logoShare(s); }
  for (const ch of ['intro', 'groove', 'breakdown', 'build', 'outro'] as Chapter[]) assert.ok(share[ch]! > 0.2 && share[ch]! < 0.42, ch + ': ' + share[ch]!.toFixed(2));
  assert.ok(share.drop! > 0.78, 'drop: ' + share.drop!.toFixed(2));
  assert.ok(share.peak! > 0.3 && share.peak! < 0.65, 'peak: ' + share.peak!.toFixed(2));
});

test('Dancing Cubes: it goes on from where it is when a deck jumps inside a chapter', function () {
  const s = cubes();
  let beat = play(s, 'build', 0, 4, { length: 64, at: 50 });
  const before = Array.from(s.cubes);
  beat = play(s, 'build', beat, 1 / 60 * 140 / 60, { length: 64, at: 8 }); // one frame, 42 beats back
  let worst = 0;
  for (let i = 0; i < NE; i++) worst = Math.max(worst, Math.hypot(s.cubes[i * STRIDE] - before[i * STRIDE], s.cubes[i * STRIDE + 1] - before[i * STRIDE + 1]));
  assert.ok(worst < 0.4, 'a cube jumped by ' + worst); // (the ice goes round fast by then; a real jump is several units)
});

test('Dancing Cubes: cued into the middle of a chapter, it is there within a bar', function () {
  const there: Partial<Record<Chapter, (s: DancingCubes) => boolean>> = {
    groove: function (s) { return Math.abs(s.pose.lamp - 0.875) < 0.03 && s.cubes[10] === 0; },
    breakdown: function (s) { let n = 0; for (let i = 0; i < NE; i++) n += s.cubes[i * STRIDE + 10]; return n === NE && s.pose.water === 1; },
    outro: function (s) { let high = 0; for (let i = 0; i < NE; i++) if (!P.giants.includes(i) && half(s, i) > 0.01 && at(s, i).y > -2.5) high++; return high === 0; },
  };
  for (const ch of Object.keys(there) as Chapter[]) for (const from of CHAPTERS) {
    if (from === ch) continue;
    const s = cubes(), beat = play(s, from, 0, 4, { length: 32, at: 14 });
    play(s, ch, beat, 4, { length: 64, at: 30 });
    assert.ok(there[ch]!(s), from + ' to the middle of ' + ch);
  }
});

test('Dancing Cubes: a long chapter goes somewhere: its beginning, its middle and its end are three places', function () {
  const light = ['sun', 'lamp', 'back', 'haze', 'air', 'horizon', 'lw'] as const;
  for (const ch of ['groove', 'breakdown', 'peak', 'outro'] as Chapter[]) {
    // the same beat, the same look, the same clocks: only how far through the chapter it is differs
    const three = [0.05, 0.5, 0.95].map(function (p) { const s = cubes(); play(s, ch, 64, 8, { length: 200, at: 30, more: { p } }); return s; });
    for (let k = 1; k < 3; k++) {
      const a = three[k - 1], b = three[k];
      let moved = 0;
      for (let i = 0; i < NE; i++) { const v = seen(b, i); if (v.z > 0.5 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && at(a, i).distanceTo(at(b, i)) + 4 * Math.abs(half(a, i) - half(b, i)) > 0.25) moved++; }
      const lit = light.filter(function (l) { return Math.abs(a.pose[l] - b.pose[l]) > 0.1 * Math.max(0.3, a.pose[l]); });
      assert.ok(moved > 60, ch + ', part ' + k + ': ' + moved + ' of the cubes in the picture have changed place or size');
      assert.ok(lit.length >= 2, ch + ', part ' + k + ': only ' + lit + ' changed in the light');
    }
  }
});

test('Dancing Cubes: it draws its own drop, and no hit comes faster than the beat', function () {
  assert.deepEqual(new DancingCubes().story, { drop: 'own' });
  const s = cubes(), bang: number[] = [];
  play(s, 'drop', 0, 16, { each: function () { bang.push(s.u.uFog.value.w); } });
  for (let i = 1; i < bang.length; i++) assert.ok(bang[i] <= bang[i - 1], 'one hit, which only fades');
  assert.ok(bang[0] > 0.5 && bang[Math.floor(bang.length / 6)] < 0.02);
});

// ---------------------------------------------------------------------------------------------------------------
// Its own exit and entrance (transitions-interface.md): the cubes part and gather around the logo
// ---------------------------------------------------------------------------------------------------------------
/** The shader's moveGone(), line for line: how far a cube dl from the logo is gone. */
function gone(m: THREE.Vector3, dl: number): number {
  const ec = (1 - m.y) * Math.min(1, Math.max(0, Math.log(Math.max(dl, MOVE_R0) / MOVE_R0) / MOVE_LN));
  const t = Math.min(1, Math.max(0, (m.x - ec) / m.y)), s = t * t * (3 - 2 * t);
  return m.z < 1.5 ? s : 1 - s;
}
const DLS: number[] = [];
for (let d = 0; d <= 48; d += 0.05) DLS.push(d);
const REST_MOVE = [0, 0.5, 0];

test('move: the shader\'s front is the one the tests read, and nothing of it runs while the show simply plays', function () {
  const vs = bare(materials(new DancingCubes()).map(function (m) { return m.vertexShader; }).filter(function (v) { return v.includes('moveGone'); })[0]);
  assert.equal(Number((vs.match(/#define MOVE_R0 ([\d.]+)/) || [])[1]), MOVE_R0);
  assert.ok(Math.abs(Number((vs.match(/#define MOVE_LN ([\d.]+)/) || [])[1]) - MOVE_LN) < 1e-6);
  assert.match(vs, /float ec = \(1\.0 - uMove\.y\) \* clamp\(log\(max\(dl, MOVE_R0\) \/ MOVE_R0\) \/ MOVE_LN, 0\.0, 1\.0\);/);
  assert.match(vs, /float s = smoothstep\(ec, ec \+ uMove\.y, uMove\.x\);\s*return uMove\.z < 1\.5 \? s : 1\.0 - s;/);
  assert.match(vs, /if \(uMove\.z < 0\.5 \|\| iSty\.y > 0\.5\) return vec2\(iPos\.w, 0\.0\);/); // and the logo's own cubes stay
});

test('move: Dancing Cubes declares its own moves where the contract allows them, and the engine takes them so', function () {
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

// Every way a frame says 'no own move of mine now': every number is exactly the show's usual one.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own entrance at its last frame', { arrive: 1, moment: 'phrase', own: true, moveBeats: 3 }],
];
test('move: at rest every number is exactly the usual one, whatever the frame says', function () {
  for (const [name, change] of RESTS) {
    const a = cubes(), b = cubes();
    play(a, 'groove', 20, 0.5, { length: 32 });
    play(b, 'groove', 20, 0.5, { length: 32, change: function () { return change; } });
    same(b, a, name);
    assert.deepEqual(read(a).uMove, REST_MOVE);
  }
});

// A change that runs back (one called off): the move touches nothing but the picture's front and light, and those are
// home again with the value, so the show is exactly where it would have been. From every chapter.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>]> = [
  ['its exit', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }],
  ['its entrance at a phrase', function (v) { return { arrive: 1 - v, moment: 'phrase', own: true, moveBeats: 3 }; }],
  ['its entrance on a drop', function (v) { return { arrive: 1 - v, moment: 'drop', own: true, moveBeats: 1 }; }],
];
test('move: a change called off runs back and leaves no trace, from every chapter', function () {
  for (const ch of CHAPTERS) for (const [name, change] of RUN_BACK) {
    const still = cubes(), moved = cubes();
    let showed = 0;
    play(still, ch, 20, 2, { length: 32, at: 6 });
    play(moved, ch, 20, 2, { length: 32, at: 6, change: function (b) { return change(0.6 * Math.max(0, Math.sin((b - 6) / 1.8 * Math.PI))); }, each: function () { if (moved.u.uMove.value.z > 0) showed++; } });
    assert.ok(showed > 20, name + ' showed at all');
    same(moved, still, ch + ', ' + name);
  }
});

test('move: its ends are the contract\'s pictures: the logo alone at exit 1 and arrive 0, every cube there at home', function () {
  const m = new THREE.Vector3();
  for (const beats of [1, 3, 8, 0.5, 32]) for (const burst of [false, true]) {
    setMove(m, 1, burst, beats);
    for (const d of DLS) assert.equal(gone(m, d), 1, 'gone, a cube at ' + d);
    setMove(m, 1e-9, burst, beats);
    for (const d of DLS) assert.ok(gone(m, d) < 1e-6, 'there, a cube at ' + d);
  }
  for (const bad of [NaN, -1, 0]) { setMove(m, bad, true, 1); assert.deepEqual(m.toArray(), REST_MOVE, 'fall ' + bad); }
  setMove(m, 0.5, false, NaN);
  assert.ok(m.toArray().every(Number.isFinite) && m.y >= 0.12 && m.y <= 0.45);
});

test('move: the front goes one way, and at 174 BPM no cube comes or goes in one frame', function () {
  for (const [beats, burst] of [[8, false], [3, false], [1, true]] as Array<[number, boolean]>) {
    const frames = Math.ceil(beats * (60 / 174) * 60), mv = new THREE.Vector3();
    let worst = 0, prev: number[] | null = null;
    for (let i = 0; i <= frames; i++) {
      setMove(mv, burst ? 1 - i / frames : i / frames, burst, beats);
      const g = DLS.map(function (d) { return mv.z === 0 ? 0 : gone(mv, d); });
      if (prev) for (let k = 0; k < g.length; k++) { worst = Math.max(worst, Math.abs(g[k] - prev[k])); assert.ok(burst ? g[k] <= prev[k] + 1e-9 : g[k] >= prev[k] - 1e-9, 'it stepped back'); }
      prev = g;
    }
    assert.ok(worst <= (burst ? 0.3 : 0.17), 'a cube changed by ' + worst.toFixed(3) + ' in one frame');
  }
});

test('Dancing Cubes: five minutes of groove: finite, and the eye never whips round', function () {
  const s = cubes(), F = new THREE.Vector3(), prev = new THREE.Vector3();
  let worst = 0, first = true;
  play(s, 'groove', 1e5, 300 * 126 / 60, { bpm: 126, length: 1e6, dt: 1 / 10, each: function () {
    s.camera.getWorldDirection(F);
    if (!first) worst = Math.max(worst, F.angleTo(prev));
    prev.copy(F); first = false;
  } });
  finite(s, 'after five minutes');
  assert.ok(worst < 0.05, 'the view turned by ' + worst + ' in a frame');
});
