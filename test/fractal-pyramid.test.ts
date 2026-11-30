// Fractal Pyramid's own exit and entrance (transitions-interface.md): the fold. Leaving, its eight folds come
// undone and the swarm falls back into one crystal grown out of the heart; coming in, it folds itself out again.
// The move is drawn by three of its uniforms (uFoldW, uGem, uHeart) as pure functions of exit / arrive: these
// tests hold it to the contract's rules (exactly the usual picture at rest, a change that runs back undoes itself
// frame for frame, a whole move finite and bounded at a set's tempos, nothing popping in one frame).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fractalPyramid } from '../src/visualizer/scenes/fractal-pyramid';
import { AT_REST, Frame, Moment, ShaderScene } from '../src/visualizer/scene';

function colors() {
  return { a: new THREE.Color(1, 0.31, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };
}
function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20.3, beatPhase: 0.3, beatIndex: 20, beatInBar: 0, barPhase: 0.075,
    beat: 0.6, kick: 0.5, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
/** The music's clock at `beat` (bpm), as the page's audio frame has it. */
function clock(bpm: number, beat: number, dt: number): Frame['audio'] {
  const bi = Math.floor(beat);
  return audio({ time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: beat - bi, beatIndex: bi,
    beatInBar: bi % 4, barPhase: ((bi % 4) + beat - bi) / 4, beat: Math.exp(-(beat - bi) * 5),
    kick: Math.exp(-(beat - bi) * 8) });
}
/** A frame of the show `beat` beats into a groove at `bpm`, with the change fields given. */
function at(bpm: number, beat: number, dt: number, change: Partial<Frame>, variant = 0): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt), t: beat * 60 / bpm, beats: beat, travel: beat, dt: dt,
    colors: colors(), variant: variant }, AT_REST, change);
}

/** A scene with enter()'s random pick pinned, so two of them draw the same frames alike. */
function pinned(): ShaderScene {
  const s = fractalPyramid();
  const r = Math.random;
  Math.random = function () { return 0.4321; };
  try { s.enter(); } finally { Math.random = r; }
  return s;
}
// The scene's own uniforms (the shared ones, U, are the page's and are left out), as numbers
const OWN = ['uRot', 'uSym', 'uCam', 'uPulse', 'uRoute', 'uTilt', 'uFoldW', 'uHeart', 'uGem'];
function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : Array.isArray(v) ? v.slice()
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : [];
}
function own(s: ShaderScene): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of OWN) {
    const u = s.material.uniforms[k];
    assert.ok(u, 'the material has ' + k);
    out[k] = numbers(u.value);
  }
  return out;
}
/** The move's own uniforms only (the rest is the show's usual motion). */
function move(u: Record<string, number[]>): Record<string, number[]> {
  return { uFoldW: u.uFoldW, uHeart: u.uHeart, uGem: u.uGem };
}
function usual(u: Record<string, number[]>): Record<string, number[]> {
  const o = Object.assign({}, u);
  delete o.uFoldW; delete o.uHeart; delete o.uGem;
  return o;
}
const HOME = { uFoldW: [1, 1, 1, 1, 1, 1, 1, 1], uHeart: [0], uGem: [0] };

test('Fractal Pyramid declares its own fold where it has one, and the set\'s rgb-split at a phrase', function () {
  const m = fractalPyramid().moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' });
});

// Every way a frame says 'no own move of mine now': the uniforms are exactly those of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own return exit at its first frame (exit 0)', { exit: 0, moment: 'return', own: true, moveBeats: 3 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own break entrance at its last frame (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 12 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Fractal Pyramid at rest, ' + name + ': exactly its usual uniforms', function () {
    for (const variant of [0, 1, 2, 3]) {
      const a = pinned(), b = pinned();
      for (let i = 0; i < 6; i++) {
        a.update(at(128, 20 + i / 30, 1 / 60, {}, variant));
        b.update(at(128, 20 + i / 30, 1 / 60, change, variant));
        assert.deepEqual(own(b), own(a), 'look ' + variant + ', frame ' + i);
      }
      // and the move's own uniforms are at home: every fold whole, no crystal, no gathered light
      assert.deepEqual(move(own(a)), HOME);
    }
  });
}

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved: from the frame its value is home again, every uniform, frame for frame. And while
// it moves, the show's own motion (fold turns, orbit, logo tilt, glow) is untouched: only the move's uniforms differ.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number]> = [
  ['its exit at a breakdown, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6],
  ['its exit at a return, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.6],
  ['its entrance at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 12 }; }, 0.4],
  ['its entrance on a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4],
  ['its entrance on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4],
];
for (const [name, change, peak] of RUN_BACK) {
  test('Fractal Pyramid runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = pinned(), moved = pinned();
    const N = 60;
    let differed = false;
    for (let i = 0; i <= 2 * N + 30; i++) {
      const beat = 20 + i * (128 / 60) / 60;
      // to the peak over N frames, back over N, then 30 frames at rest
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      // an exit runs back to exit 0; an entrance runs back to arrive 0 (it is then not shown), and drawn again
      // later it is simply playing: from then on both are the show that never moved
      const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
      still.update(at(128, beat, 1 / 60, {}));
      moved.update(at(128, beat, 1 / 60, c));
      const um = own(moved), us = own(still);
      assert.deepEqual(usual(um), usual(us), 'its own motion is untouched by the move, frame ' + i);
      if (JSON.stringify(move(um)) !== JSON.stringify(move(us))) differed = true;
      if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(um, us, 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: every uniform finite, the move's values
// in their bounds and going one way only (the folds never fold back while it leaves, the crystal never shrinks),
// the show's own motion untouched, and its end exactly the show's usual uniforms.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8 },
  { name: 'exit at a return', moment: 'return', side: 'exit', beats: 3 },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1 },
  { name: 'entrance at a breakdown', moment: 'break', side: 'arrive', beats: 12 },
  { name: 'entrance on a return', moment: 'return', side: 'arrive', beats: 3 },
];
// the crystal's full size: 0.055 per unit of camera distance, the farthest look at 50
const GEM_MAX = 0.055 * 50;
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Fractal Pyramid, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, one way, ends at home', function () {
      const s = pinned(), ref = pinned();
      const spb = 60 / bpm;
      let beat = 16, step = 0, gemMax = 0;
      let last: Record<string, number[]> | null = null;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        beat += dt / spb;
        step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        const change: Partial<Frame> = done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        s.update(at(bpm, beat, dt, change));
        ref.update(at(bpm, beat, dt, {}));
        const u = own(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        assert.ok(u.uFoldW.length === 8 && u.uFoldW.every(function (w) { return w >= 0 && w <= 1; }), 'folds ' + u.uFoldW);
        assert.ok(u.uGem[0] >= 0 && u.uGem[0] <= GEM_MAX + 1e-12, 'crystal ' + u.uGem);
        assert.ok(u.uHeart[0] >= 0 && u.uHeart[0] <= 1, 'heart ' + u.uHeart);
        assert.deepEqual(usual(u), usual(own(ref)), 'its own motion is untouched by the move, frame ' + i);
        gemMax = Math.max(gemMax, u.uGem[0]);
        if (last && !done) {
          // leaving, the fold only comes undone and the crystal only grows; coming in, the other way
          const sgn = m.side === 'exit' ? 1 : -1;
          for (let k = 0; k < 8; k++) assert.ok(sgn * (u.uFoldW[k] - last.uFoldW[k]) <= 0, 'fold ' + k + ' went back at frame ' + i);
          assert.ok(sgn * (u.uGem[0] - last.uGem[0]) >= 0, 'the crystal went back at frame ' + i);
          assert.ok(sgn * (u.uHeart[0] - last.uHeart[0]) >= 0, 'the heart went back at frame ' + i);
        }
        last = u;
        if (done) assert.deepEqual(u, own(ref), 'at home after the move, frame ' + i);
      }
      assert.ok(gemMax > 0.5 * GEM_MAX, 'the crystal showed at all: ' + gemMax);
    });
  }
}

// Nothing of the move enters the picture at full strength in one frame: at 174 BPM (the fastest set; a one-beat
// drop is about 21 frames) and 60 frames a second, the largest change in one frame of any fold (a share of its
// offset) and of the crystal (a share of its full size). The slow and medium moves glide; a drop bursts open from
// the kick (most of it in the first third of its beat) but over several frames, never in one.
const LIMITS: Array<[string, Moment, 'exit' | 'arrive', number, number]> = [
  ['exit at a breakdown', 'break', 'exit', 8, 0.1],
  ['exit at a return', 'return', 'exit', 3, 0.15],
  ['entrance at a breakdown', 'break', 'arrive', 12, 0.1],
  ['entrance on a return', 'return', 'arrive', 3, 0.15],
  ['entrance on a drop', 'drop', 'arrive', 1, 0.25],
];
for (const [name, moment, side, beats, limit] of LIMITS) {
  test('Fractal Pyramid, ' + name + ' at 174 BPM: no fold and no crystal changes by more than ' + limit + ' in one frame', function () {
    const s = pinned();
    const frames = Math.round(beats * 60 / 174 * 60);
    let worst = 0, where = '';
    let last: Record<string, number[]> | null = null;
    for (let i = 0; i <= frames; i++) {
      const v = i / frames;
      const change: Partial<Frame> = side === 'exit'
        ? { exit: v, moment: moment, own: true, moveBeats: beats }
        : { arrive: v, moment: moment, own: true, moveBeats: beats };
      s.update(at(174, 30 + i * 174 / 3600, 1 / 60, change));
      const u = own(s);
      if (last) {
        for (let k = 0; k < 8; k++) {
          const d = Math.abs(u.uFoldW[k] - last.uFoldW[k]);
          if (d > worst) { worst = d; where = 'fold ' + k + ' at frame ' + i; }
        }
        const g = Math.abs(u.uGem[0] - last.uGem[0]) / GEM_MAX;
        if (g > worst) { worst = g; where = 'the crystal at frame ' + i; }
      }
      last = u;
    }
    assert.ok(worst <= limit, 'largest change in one frame ' + worst.toFixed(3) + ' (' + where + ')');
  });
}

// The show must never throw and keeps every uniform finite, whatever the frame holds (a scene that throws is
// dropped for the session): odd audio and odd change fields, mid-move.
const NAN = Number.NaN;
const ODD: Array<[string, Partial<Frame>]> = [
  ['no audio at all, mid-exit', { audio: undefined as unknown as Frame['audio'], exit: 0.5, moment: 'break', own: true, moveBeats: 8 }],
  ['bpm 0 and dt 0, mid-entrance', { audio: audio({ bpm: 0 }), dt: 0, arrive: 0.5, moment: 'drop', own: true, moveBeats: 1 }],
  ['NaN exit and arrive', { exit: NAN, arrive: NAN, moment: 'break', own: true, moveBeats: 8 }],
  ['NaN and zero move beats', { exit: 0.4, moment: 'return', own: true, moveBeats: NAN }],
  ['zero move beats on a drop', { arrive: 0.2, moment: 'drop', own: true, moveBeats: 0 }],
  ['exit and arrive out of range', { exit: 7, arrive: -3, moment: 'phrase', own: true, moveBeats: 4 }],
];
for (const [name, change] of ODD) {
  test('Fractal Pyramid never throws and stays finite: ' + name, function () {
    const s = pinned();
    for (let i = 0; i < 5; i++) {
      const f = Object.assign({ audio: audio(), t: 10 + i / 60, beats: 20 + i / 30, travel: 20, dt: 1 / 60, colors: colors(), variant: i }, AT_REST, change);
      s.update(f);
      const u = own(s);
      for (const k of Object.keys(u)) assert.ok(u[k].every(Number.isFinite), k + ' ' + u[k]);
    }
  });
}

// ---- The crystal is seen only by the map's readers that come to it from outside (gate r1 major, round 2) ----
// The class: a reader of the scene's map that starts INSIDE the crystal sits in its negative distance (its glow pinned
// at the floor and its step at the minimum, every step), so it must read the fold alone; a reader that comes to the
// crystal from outside, or stands on it, reads both. The table: each reader of the map in the shader, where it starts
// at the end of an exit (the crystal whole) in every look, from the scene's own uniforms, and the map it must read.
const FRAG_SRC = fractalPyramid().material.fragmentShader;
function bodyOf(name: string): string {
  const i = FRAG_SRC.indexOf('float ' + name + '(vec3 p) {');
  assert.ok(i >= 0, name + ' is defined in the shader');
  return FRAG_SRC.slice(i, FRAG_SRC.indexOf('\n}', i));
}
function lineOf(marker: string): string {
  const ls = FRAG_SRC.split('\n').filter(function (l) { return l.indexOf(marker) >= 0; });
  assert.equal(ls.length, 1, 'one line of the shader has ' + marker);
  return ls[0];
}
const LW = 3.1, LT = 0.09;   // the shader's logo half width (world) and half thickness (logo units)
type Start = 'camera' | 'crystal surface' | 'logo face';
const READERS: Array<{ reader: string; marker: string; start: Start }> = [
  { reader: 'the march (its hit and its glow)', marker: 'float mF = ', start: 'camera' },
  { reader: 'the normal at a hit', marker: 'e.xyy) - ', start: 'crystal surface' },
  { reader: 'the logo\'s mirror (the swarm seen in its black face)', marker: 'float m3 = ', start: 'logo face' },
];
test('Fractal Pyramid: a reader of the map that starts inside the crystal reads the fold alone, every other reads both', function () {
  // where each kind of start lies against the whole crystal (L1 radius uGem), in every look
  for (let look = 0; look < 4; look++) {
    const s = pinned();
    s.update(at(128, 30, 1 / 60, { exit: 1, moment: 'break', own: true, moveBeats: 8 }, look));
    const u = own(s);
    const R = u.uGem[0];
    assert.ok(R > 1.5, 'the crystal is whole at exit 1: ' + R);
    const [orbit, dist, height] = u.uCam;
    const cam = Math.abs(Math.sin(orbit) * dist) + Math.abs(height) + Math.abs(Math.cos(orbit) * dist);
    // the logo's front face at its centre lies LT * LW from the origin (the logo faces the camera from the heart)
    const face = LT * LW * Math.sqrt(3);
    const inside: Record<Start, boolean> = { 'camera': cam < R, 'crystal surface': false, 'logo face': face < R };
    assert.equal(inside.camera, false, 'look ' + look + ': the camera is outside the crystal');
    assert.equal(inside['logo face'], true, 'look ' + look + ': the logo\'s face is inside the crystal');
    for (const r of READERS) {
      const line = lineOf(r.marker);
      const want = inside[r.start] ? 'mapFold(' : 'mapF(';
      const not = inside[r.start] ? 'mapF(' : 'mapFold(';
      assert.ok(line.indexOf(want) >= 0 && line.indexOf(not) < 0, 'look ' + look + ', ' + r.reader + ' (from the ' + r.start + ') reads ' + want + ': ' + line.trim());
    }
  }
  // and the two maps are what they say: the fold alone has no crystal; the full map is the fold with the crystal
  assert.ok(bodyOf('mapFold').indexOf('uGem') < 0, 'mapFold has no crystal');
  const full = bodyOf('mapF');
  assert.ok(full.indexOf('mapFold(p)') >= 0 && full.indexOf('uGem') >= 0, 'mapF is the fold with the crystal');
});

// ---- The folds come undone from the move's first frame (gate r2 minor 2, follow-up) ----
// Fold 7 (the first to come undone) begins to move on the first frame of an own exit, so no beat of the move passes
// with nothing drawn moving; and fold 0 (the last) still ends exactly where the folds' share of the move ends.
const FIRST: Array<[string, Moment, number]> = [['a breakdown', 'break', 8], ['a return', 'return', 3]];
for (const [name, moment, beats] of FIRST) {
  for (const bpm of [120, 174]) {
    test('Fractal Pyramid, its exit at ' + name + ' at ' + bpm + ' BPM: the first fold moves on the move\'s first frame, the last ends at the span\'s end', function () {
      const s = pinned();
      const frame = 1 / (beats * 60 / bpm * 60);   // one frame of the move, as a share of it
      s.update(at(bpm, 30, 1 / 60, { exit: frame, moment: moment, own: true, moveBeats: beats }));
      const w1 = own(s).uFoldW;
      assert.ok(w1[7] < 1, 'fold 7 after one frame: ' + w1[7]);
      assert.deepEqual(w1.slice(0, 7), [1, 1, 1, 1, 1, 1, 1], 'the other folds wait their turn');
      s.update(at(bpm, 30, 1 / 60, { exit: 0.7, moment: moment, own: true, moveBeats: beats }));
      assert.deepEqual(own(s).uFoldW, [0, 0, 0, 0, 0, 0, 0, 0], 'every fold undone at the span\'s end');
      s.update(at(bpm, 30, 1 / 60, { exit: 0.69, moment: moment, own: true, moveBeats: beats }));
      assert.ok(own(s).uFoldW[0] > 0, 'fold 0 still moving just before it: ' + own(s).uFoldW[0]);
    });
  }
}
