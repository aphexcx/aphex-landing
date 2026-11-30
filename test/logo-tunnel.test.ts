// The Logo Tunnel scene: update() never throws and keeps every uniform finite, whatever the frame
// holds; and everything that keeps time with the beat follows the MUSIC's beat clock, not the scene's
// own count (a scene comes on mid-beat, so f.beats is off the music by a fraction of a beat).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tunnel } from '../src/visualizer/scenes/logo-tunnel';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20.3, beatPhase: 0.3, beatIndex: 20, beatInBar: 0, barPhase: 0.075,
    beat: 0.6, kick: 0.5, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
function frame(over: Partial<Frame> = {}): Frame {
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0 }, over);
}

type Uniforms = Record<string, { value: unknown }>;
function uniformsOf(s: Scene): Uniforms {
  return (s as unknown as { mat: THREE.ShaderMaterial }).mat.uniforms as Uniforms;
}
function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements)
    : [];
}

const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0 }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio({ intensity: NAN, beatPos: NAN, beatPhase: NAN, bpm: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['no colours', { colors: undefined as unknown as Frame['colors'] }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 9e4, audio: audio({ beatPos: 1e6 + 0.3 }) }],
];

for (const [name, over] of ROWS) {
  test('Logo Tunnel update() with ' + name + ': no throw, every uniform finite', function () {
    const s = tunnel();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    const u = uniformsOf(s);
    const bad = Object.keys(u).filter((k) => numbers(u[k].value).some((n) => !Number.isFinite(n)));
    assert.deepEqual(bad, []);
  });
}

test('Logo Tunnel: the scene\'s own beat count moves nothing (only the music\'s clock does)', function () {
  // The same live moment, seen by a scene that came on at beat 0 and by one that came on at beat 0.4
  const runs = [20, 19.6].map(function (beats) {
    const s = tunnel();
    s.enter();
    (s as unknown as { rollDir: number }).rollDir = 1;   // enter() picks a random roll direction and shaft;
    (s as unknown as { u: Uniforms }).u.uN.value = 8;    // pin them so only the beat count differs
    for (let i = 0; i < 3; i++) s.update(frame({ beats: beats }));
    const u = uniformsOf(s);
    const out: Record<string, number[]> = {};
    for (const k of Object.keys(u)) out[k] = numbers(u[k].value);
    return out;
  });
  assert.deepEqual(runs[0], runs[1]);
});

test('Logo Tunnel: the portal clicks one dash on the music\'s beat, not on the scene\'s', function () {
  const s = tunnel();
  s.enter();
  const u = (s as unknown as { u: Uniforms }).u;
  s.update(frame({ beats: 7.6, audio: audio({ beatPos: 40.0, beatPhase: 0 }) }));
  const atBeat = Math.abs(u.uRingRot.value as number);
  s.update(frame({ beats: 7.85, audio: audio({ beatPos: 40.25, beatPhase: 0.25 }) }));
  const quarter = Math.abs(u.uRingRot.value as number);
  s.update(frame({ beats: 8.3, audio: audio({ beatPos: 40.7, beatPhase: 0.7 }) }));
  const rest = Math.abs(u.uRingRot.value as number);
  assert.equal(atBeat, 40);
  assert.equal(quarter, 41);   // the click is over a quarter of the music's beat
  assert.equal(rest, 41);      // and it rests until the next one, whatever the scene's count does
});

// ---- Its own exit and entrance (transitions-interface.md): the tunnel's power ----

/** A scene with enter()'s random picks pinned, so two of them draw the same frames alike. */
function pinned(): Scene {
  const s = tunnel();
  s.enter();
  (s as unknown as { rollDir: number }).rollDir = 1;
  (s as unknown as { u: Uniforms }).u.uN.value = 8;
  return s;
}
/** The scene's own uniforms (not the shared ones), as numbers. */
function ownUniforms(s: Scene): Record<string, number[]> {
  const u = (s as unknown as { u: Uniforms }).u;
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(u)) out[k] = numbers(u[k].value);
  return out;
}
/** The music's clock at `beat` (bpm), as the page's audio frame has it. */
function clock(bpm: number, beat: number, dt: number): Frame['audio'] {
  const bi = Math.floor(beat);
  return audio({ time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: beat - bi, beatIndex: bi,
    beatInBar: bi % 4, barPhase: ((bi % 4) + beat - bi) / 4, beat: Math.exp(-(beat - bi) * 5) });
}
/** A frame of a show `beat` beats into a groove at `bpm`, with the change fields given. */
function at(bpm: number, beat: number, dt: number, change: Partial<Frame>): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt), t: beat * 60 / bpm, beats: beat, travel: beat, dt: dt,
    colors: colors(), variant: 0 }, AT_REST, change);
}

test('Logo Tunnel declares its own power moves where the contract allows them, and the zoom at a phrase', function () {
  const m = tunnel().moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' });
});

// Every way a frame says 'no own move of mine now': the uniforms are exactly those of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Logo Tunnel at rest, ' + name + ': exactly its usual picture', function () {
    const a = pinned(), b = pinned();
    for (let i = 0; i < 4; i++) {
      a.update(at(128, 20 + i / 30, 1 / 60, {}));
      b.update(at(128, 20 + i / 30, 1 / 60, change));
      assert.deepEqual(ownUniforms(b), ownUniforms(a), 'frame ' + i);
    }
    // and the move's own uniforms are at home
    const u = ownUniforms(a);
    assert.deepEqual(u.uPow, [0, 0, 0, 1]);
    assert.deepEqual(u.uPowSun, [1]);
  });
}

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved: from the frame its value is home again, every uniform, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number]> = [
  ['its exit at a breakdown, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6],
  ['its exit at a return, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.6],
  ['its entrance on a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4],
  ['its entrance on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4],
];
for (const [name, change, peak] of RUN_BACK) {
  test('Logo Tunnel runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = pinned(), moved = pinned();
    const N = 60;
    let differed = false;
    for (let i = 0; i <= 2 * N + 30; i++) {
      const beat = 20 + i * (128 / 60) / 60;
      // to the peak over N frames, back over N, then 30 frames at rest
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      // an exit runs back to exit 0; an entrance runs back to arrive 0 (it is then not shown), and drawn
      // again later it is simply playing: from then on both are the show that never moved
      const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
      still.update(at(128, beat, 1 / 60, {}));
      moved.update(at(128, beat, 1 / 60, c));
      if (i > 0 && i < 2 * N && JSON.stringify(ownUniforms(moved)) !== JSON.stringify(ownUniforms(still))) differed = true;
      if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(ownUniforms(moved), ownUniforms(still), 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: every uniform finite, the move's values
// in their bounds, its end exactly the show's usual picture, and the camera's drawn place never going back.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8 },
  { name: 'exit at a return', moment: 'return', side: 'exit', beats: 3 },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1 },
  { name: 'entrance on a return', moment: 'return', side: 'arrive', beats: 3 },
];
/** The camera's place along the tunnel, as drawn (segment base plus the offset in its block). */
function camZ(u: Record<string, number[]>): number { return u.uSegBase[0] * 2 + u.uZOff[0]; }
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Logo Tunnel, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, ends at home', function () {
      const s = pinned(), ref = pinned();
      const spb = 60 / bpm;
      let beat = 16, last = -Infinity, step = 0, moved = 0;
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
        const u = ownUniforms(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const [dark, ign, open, level] = u.uPow;
        assert.ok(dark >= 0 && dark <= 1 && ign >= 0 && ign <= 2 && open >= 0 && open <= 1 && level >= 0 && level <= 1, 'uPow ' + u.uPow);
        assert.ok(u.uPowFront[0] >= 4.4 / 1.6 - 1e-9 && u.uPowFront[0] <= 4.4 / 0.07 + 1e-9 && u.uPowFront[1] > 0, 'front ' + u.uPowFront);
        assert.ok(u.uPowSun[0] > 0.5 && u.uPowSun[0] <= 1, 'sun ' + u.uPowSun);
        assert.ok(u.uLogoPos[2] >= 4.4 - 0.35 - 1e-9 && u.uLogoPos[2] <= 4.4 + 3.5 + 1e-9, 'logo ' + u.uLogoPos);
        if (dark > 0.5) moved++;
        // the camera's drawn place in the tunnel never steps back (the drop's lunge only ever adds speed)
        const z = camZ(u);
        assert.ok(z >= last - 1e-9, 'the camera went back at frame ' + i + ': ' + last + ' > ' + z);
        last = z;
        if (done) assert.deepEqual(u, ownUniforms(ref), 'at home after the move, frame ' + i);
      }
      assert.ok(moved > 0, 'the move showed at all');
    });
  }
}
