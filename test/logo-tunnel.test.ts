// The Logo Tunnel scene, the chase: update() never throws and keeps every uniform finite, whatever the frame holds;
// everything that keeps time with the beat follows the MUSIC's beat clock, not the scene's own count (a scene comes on
// mid-beat, so f.beats is off the music by a fraction of a beat); its story holds in every chapter, and any chapter can
// follow any other; its own exit and entrance work from all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { Look, LogoTunnel, lookOf, tunnel } from '../src/visualizer/scenes/logo-tunnel';
import { Packed } from '../src/visualizer/stock';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';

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
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0,
    story: STORY_AT_REST }, AT_REST, over);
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
  ['no story', { story: undefined as unknown as Story }],
  ['a story of no numbers', { story: { chapter: 'build', p: NAN, beatsIn: NAN, beatsLeft: NAN, toDrop: NAN, drops: NAN, vocal: NAN, source: 'decks', entered: true, from: null } }],
  ['a build at its very first beat', { story: Object.assign({}, STORY_AT_REST, { chapter: 'build', entered: true, toDrop: 0 }) }],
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

/** A scene with enter()'s random picks pinned, so two of them draw the same frames alike. */
function pinned(lot = 0.6): LogoTunnel {
  const random = Math.random;
  Math.random = function () { return lot; };
  try {
    const s = new LogoTunnel();
    s.enter();
    return s;
  } finally { Math.random = random; }
}

test('Logo Tunnel: the scene\'s own beat count moves nothing (only the music\'s clock does)', function () {
  // The same live moment, seen by a scene that came on at beat 0 and by one that came on at beat 0.4
  const runs = [20, 19.6].map(function (beats) {
    const s = pinned();
    for (let i = 0; i < 3; i++) s.update(frame({ beats: beats }));
    return ownUniforms(s);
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
    colors: colors(), variant: 0, story: STORY_AT_REST }, AT_REST, change);
}

test('Logo Tunnel declares its own power moves where the contract allows them, and the zoom at a phrase', function () {
  const m = tunnel().moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' });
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
        assert.ok(u.uLogoPos[2] >= 6.3 * 0.92 - 1e-9 && u.uLogoPos[2] <= 7.6 + 3.5 + 1e-9, 'logo ' + u.uLogoPos);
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

// ---- The story ----

/** A moment of a made-up track: `beatsIn` beats into a chapter of `len`, its first beat on a bar line. */
function told(chapter: Chapter, beatsIn: number, len: number, over: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn, p: Math.min(1, beatsIn / len), beatsLeft: Math.max(0, len - beatsIn),
    toDrop: chapter === 'build' ? Math.max(0, len - beatsIn) : null, drops: ['drop', 'peak', 'outro'].indexOf(chapter) >= 0 ? 1 : 0 }, over);
}
const LOOK = Object.keys(lookOf(STORY_AT_REST, 0)) as Array<keyof Look>;
let LOW = {} as Look, HIGH = {} as Look;
/** How far each number of the look goes over all chapters: what a step is measured against. */
const REACH = (function () {
  const lo = {} as Look, hi = {} as Look;
  for (const c of CHAPTERS) for (let b = 0; b <= 160; b += 0.25) for (const len of [32, 64, 160]) {
    const l = lookOf(told(c, b, len), b % 4);
    for (const k of LOOK) { lo[k] = Math.min(l[k], lo[k] === undefined ? l[k] : lo[k]); hi[k] = Math.max(l[k], hi[k] === undefined ? l[k] : hi[k]); }
  }
  const out = {} as Look;
  for (const k of LOOK) out[k] = hi[k] - lo[k];
  LOW = lo; HIGH = hi;
  return out;
})();
/** Every number of the look lies between the least and the most any chapter asks for: a change never goes past its two ends. */
function inRange(l: Look, when: string): void {
  for (const k of LOOK) assert.ok(l[k] >= LOW[k] - 1e-6 && l[k] <= HIGH[k] + 1e-6, k + ' is ' + l[k] + ', out of ' + LOW[k] + ' to ' + HIGH[k] + ': ' + when);
}
function lookNow(s: LogoTunnel): Look { return Object.assign({}, (s as unknown as { look: Look }).look); }

for (const a of CHAPTERS) {
  for (const b of CHAPTERS) {
    test('Logo Tunnel, the story: ' + b + ' can follow ' + a + ' at any moment, with no jump in the picture but the drop\'s', function () {
      const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
      const cut = 21.3;                     // in the middle of a beat, as a deck's jump may come
      let beat = 0, last: Look | null = null, z = -Infinity;
      for (let i = 0; beat < cut + 24; i++, beat += per) {
        const after = beat >= cut;
        const st = after ? told(b, a === b ? beat - cut : beat - cut + 5, 48) : told(a, beat, 32);
        s.update(at(bpm, 16 + beat, dt, { story: st }));
        const u = ownUniforms(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'beat ' + beat);
        const now = lookNow(s);
        inRange(now, 'beat ' + beat.toFixed(2));
        // on a drop everything lands within half a beat; else no number goes more than a twelfth of its reach in a frame
        if (last && !(b === 'drop' && after && beat < cut + 0.6)) for (const k of LOOK) {
          const step = Math.abs(now[k] - last[k]) / (REACH[k] || 1);
          assert.ok(step < 0.085, k + ' jumps by ' + step.toFixed(3) + ' of its reach at beat ' + beat.toFixed(2) + ' (cut at ' + cut + ')');
        }
        last = now;
        const c = camZ(u);
        assert.ok(c >= z - 1e-9 || c < z - 4000, 'the camera went back at beat ' + beat);
        z = c;
      }
      // and there it is: the chapter's own look, whatever came before
      const want = lookOf(told(b, a === b ? beat - per - cut : beat - per - cut + 5, 48), (16 + beat - per) % 4), got = lookNow(s);
      for (const k of LOOK) assert.ok(Math.abs(got[k] - want[k]) < 0.02 * (REACH[k] || 1) + 1e-6, k + ': ' + got[k] + ', not ' + want[k]);
    });
  }
}

test('Logo Tunnel, every chapter holds for four minutes: finite, never black, something moves on every kick', function () {
  for (const c of CHAPTERS) {
    const s = pinned(), bpm = 138, len = 32;
    let kicks = 0, still = 0, gone = 0;
    for (let beat = 0; beat < bpm * 4; beat += 0.25) {
      s.update(at(bpm, beat, 0.25 * 60 / bpm, { story: told(c, beat, len, { toDrop: null }), variant: Math.floor(beat / 16) }));
      const u = ownUniforms(s);
      const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
      assert.deepEqual(bad, [], c + ' at beat ' + beat);
      // the light the logo hangs in, and the logo
      // (now and then it gets away from us; never for long)
      const l = lookNow(s), off = l.curve > 0 || l.murk > 0 || l.dist > 8.5;
      gone = off && c !== 'intro' ? gone + 0.25 : 0;
      assert.ok(c === 'breakdown' ? gone < 60 : gone < 30, c + ': the logo is away for ' + gone.toFixed(0) + ' beats at beat ' + beat);
      if (!off || c === 'intro') assert.ok(u.uLight[0] > 0.3 && u.uLight[1] > 0.3 && u.uLogoSize[0] > 1.9 && u.uLogoPos[2] < 18, c + ': the logo hangs in its light at beat ' + beat);
      if (c === 'breakdown') continue;       // there is no kick in one
      if (beat % 1 === 0) { kicks++; if (!(u.uHoop[2] > 0.25) || u.uWave[0] !== 0) still++; } // a ring sets off
    }
    assert.equal(still, 0, c + ': ' + still + ' of ' + kicks + ' kicks with nothing on them');
  }
});

test('Logo Tunnel, the groove: the ribs of the tunnel pass on the beat', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  const off: number[] = [];
  let before = 0;
  for (let beat = 3.37; beat < 90; beat += per) {
    s.update(at(bpm, beat, dt, { story: told('groove', beat, 128) }));
    const z = camZ(ownUniforms(s)) / 2;
    if (beat > 60 && Math.floor(beat) !== Math.floor(beat - per)) { // the first frame of a beat: taken back to the beat itself
      const on = z - (beat - Math.floor(beat)) * (z - before) / per;
      off.push(Math.abs(on - Math.round(on)));
    }
    before = z;
  }
  assert.ok(off.length > 20 && Math.max.apply(null, off) < 0.12, 'segments off the beat: ' + Math.max.apply(null, off));
});

test('Logo Tunnel, the build: the logo comes nearer with every bar and the way goes faster, with the drop known or not', function () {
  for (const known of [true, false]) {
    let near = Infinity, pace = 0;
    for (let bar = 0; bar < 8; bar++) {
      const l = lookOf(told('build', bar * 4 + 2, 32, known ? {} : { toDrop: null }), 2);
      assert.ok(l.dist < near, 'bar ' + bar + ': ' + l.dist);
      assert.ok(l.pace > pace, 'bar ' + bar + ' pace ' + l.pace);
      near = l.dist; pace = l.pace;
    }
    assert.ok(near < 5, 'it ends close: ' + near);
  }
});

test('Logo Tunnel, the drop: one flash that only fades, no walls half a beat later, the logo big and staying', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  let flash = Infinity, first = 0;
  for (let beat = -16; beat < 48; beat += per) {
    const st = beat < 0 ? told('build', beat + 32, 32) : beat < 16 ? told('drop', beat, 16) : told('peak', beat - 16, 128);
    s.update(at(bpm, 64 + beat, dt, { story: st }));
    const u = ownUniforms(s);
    if (beat < 0) { assert.equal(u.uFlash[0], 0); continue; }
    if (!first) first = u.uFlash[0];
    assert.ok(u.uFlash[0] <= flash, 'the flash came back at beat ' + beat);
    flash = u.uFlash[0];
    if (beat > 0.6) {
      assert.deepEqual(u.uWalls, [1e5, 1e5], 'walls at beat ' + beat);
      // its width as a share of a 16:9 frame, seen flat
      const share = 2 * u.uLogoSize[0] / (u.uLogoPos[2] * 2 * u.uTanHalf[0]) * 9 / 16;
      assert.ok(share > 0.55 && share < 1.1, 'the logo is ' + share.toFixed(2) + ' of the screen at beat ' + beat);
    }
  }
  assert.ok(first > 0.8, 'there is a flash');
});

test('Logo Tunnel: the walls end ahead of us and fly past, and begin ahead of us when the tunnel takes us in again', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  const seen: Record<string, number[]> = { out: [], back: [] };
  for (let beat = 0; beat < 72; beat += per) {
    s.update(at(bpm, beat, dt, { story: beat < 16 ? told('groove', beat, 16) : beat < 48 ? told('outro', beat - 16, 32) : told('breakdown', beat - 48, 32) }));
    const w = ownUniforms(s).uWalls;
    if (w[1] < 1e4) { assert.ok(beat >= 16 && beat < 48); seen.out.push(w[1]); }
    if (w[0] > -1e4 && w[0] < 1e4) { assert.ok(beat >= 48); seen.back.push(w[0]); }
  }
  for (const k of ['out', 'back']) {
    assert.ok(seen[k].length > 60, k + ' takes its time: ' + seen[k].length);
    assert.ok(seen[k][0] > 50 && seen[k][seen[k].length - 1] < 3, k + ' from ' + seen[k][0] + ' to ' + seen[k][seen[k].length - 1]);
    for (let i = 1; i < seen[k].length; i++) assert.ok(seen[k][i] <= seen[k][i - 1] + 1e-9, k + ' comes nearer all the way');
  }
});

interface Swims { mesh: { visible: boolean }; pose: THREE.Matrix4; glow: THREE.Vector4 }
/** The things of the deep: what swims, where the ship lies (x, z ahead, her ground's height, her side) and how she stands. */
function deepOf(s: LogoTunnel): { whales: Swims[]; mantas: Swims[]; wreck: THREE.Vector4; ship: THREE.Matrix4; bottom: Array<{ visible: boolean }>; floor(x: number, z: number, way: number, depth: number): number; clear(x: number, y: number, z: number, way: number, depth: number): number; lay(ahead: number, side: number, way: number, depth: number): void } {
  return (s as unknown as { deep: ReturnType<typeof deepOf> }).deep;
}
/** How many whales show in this frame. */
function whalesOf(s: LogoTunnel): number {
  return deepOf(s).whales.slice(0, -1).filter(function (w) { return w.mesh.visible; }).length;   // (the last is the one that crosses before the logo)
}
test('Logo Tunnel: whales swim by in the breakdown and fly with us after the drop, and there are more the second time', function () {
  const count = function (c: Chapter, drops: number, beats = 48): number {
    const s = pinned();
    let most = 0;
    for (let beat = 0; beat < beats; beat += 0.25) { s.update(at(138, beat, 0.25 * 60 / 138, { story: told(c, beat, beats, { drops }) })); most = Math.max(most, whalesOf(s)); }
    return most;
  };
  assert.equal(count('intro', 0), 0);
  assert.ok(count('breakdown', 0) >= 3);
  assert.equal(count('drop', 1, 11), 0, 'the drop itself is the logo\'s alone');
  assert.ok(count('breakdown', 1) > count('breakdown', 0));
  assert.ok(count('peak', 1) >= 2);
  assert.ok(count('outro', 1) >= 2, 'and in the outro they cross far ahead');
  assert.ok(count('peak', 2) > count('peak', 1));
  assert.ok(count('peak', 1, 140) > count('peak', 1), 'a long groove after the drop grows');
});

test('Logo Tunnel leaves from any chapter: its own exit called off leaves the show where it would have been', function () {
  for (const c of CHAPTERS) {
    const still = pinned(), moved = pinned(), N = 40;
    let differed = false;
    for (let i = 0; i <= 2 * N + 10; i++) {
      const beat = 20 + i * (138 / 60) / 60, v = i <= N ? 0.7 * i / N : i <= 2 * N ? 0.7 * (2 * N - i) / N : 0;
      const story = told(c, beat - 12, 64);
      still.update(at(138, beat, 1 / 60, { story }));
      moved.update(at(138, beat, 1 / 60, { story, exit: v, moment: 'phrase', own: true, moveBeats: 8 }));
      if (i === N) differed = JSON.stringify(ownUniforms(moved)) !== JSON.stringify(ownUniforms(still));
      if (i === 0 || i >= 2 * N) assert.deepEqual(ownUniforms(moved), ownUniforms(still), c + ' frame ' + i);
    }
    assert.ok(differed, c + ': the exit showed');
  }
});

test('Logo Tunnel: every uniform its shaders declare is given, and is of the type they declare', function () {
  const typeOf = function (v: unknown): string {
    return typeof v === 'number' ? 'float' : v === null || (v as THREE.Texture).isTexture ? 'sampler2D' : v instanceof THREE.Vector2 ? 'vec2'
      : v instanceof THREE.Vector3 || v instanceof THREE.Color ? 'vec3' : v instanceof THREE.Vector4 ? 'vec4' : v instanceof THREE.Matrix3 ? 'mat3' : v instanceof THREE.Matrix4 ? 'mat4' : '?';
  };
  let seen = 0;
  tunnel().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m) return;
    const src = m.vertexShader + m.fragmentShader, re = /uniform\s+(\w+)\s+([^;]+);/g;
    for (let x = re.exec(src); x; x = re.exec(src)) for (const name of x[2].split(',').map(function (n) { return n.trim(); })) {
      seen++;
      assert.ok(m.uniforms[name], name + ' is declared and not given');
      assert.equal(typeOf(m.uniforms[name].value), x[1], name);
    }
  });
  assert.ok(seen > 100, 'uniforms seen: ' + seen);
});

/** A packed model of the scene's, as the page reads it. */
function packed(file: string): Packed {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'live', 'logo-tunnel', file)));
  return new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
}
test('Logo Tunnel: the whale is one unit long, the manta one unit wide, both even enough, finite, and every face looks outward', function () {
  for (const [name, axis] of [['whale', 2], ['manta', 0]] as Array<[string, number]>) {
    const p = packed('beasts.bin.gz'), g = p.into(new THREE.BufferGeometry(), name), q = g.getAttribute('position'), n = g.getAttribute('normal'), part = p.numbers(name + '.a');
    g.computeBoundingBox();
    const b = g.boundingBox!, lo = b.min.toArray(), hi = b.max.toArray();
    assert.ok(Math.abs(hi[axis] - lo[axis] - 1) < 0.01 && Math.abs(hi[axis] + lo[axis]) < 0.03, name + ' from ' + lo[axis] + ' to ' + hi[axis]);
    assert.ok(Math.abs(hi[0] + lo[0]) < 0.04, name + ': its two sides reach ' + lo[0] + ' and ' + hi[0]);
    assert.equal(part.length, q.count * 4);
    for (let i = 0; i < q.count; i++) assert.ok(Number.isFinite(q.getX(i) + q.getY(i) + q.getZ(i)) && Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.9);
    const v = [0, 1, 2].map(function () { return new THREE.Vector3(); }), ix = g.index!;
    let volume = 0;
    for (let i = 0; i < ix.count; i += 3) { v.forEach(function (w, k) { w.fromBufferAttribute(q, ix.getX(i + k)); }); volume += v[0].dot(v[1].cross(v[2])) / 6; }
    assert.ok(volume > 0.005, name + ': ' + volume);
  }
});

/** The points of the ship, thinned out. */
function shipPoints(): THREE.Vector3[] {
  const p = packed('ship.bin.gz'), out: THREE.Vector3[] = [];
  for (const part of ['hull', 'rigging', 'sails']) { const a = p.places(part + '.p'); for (let i = 0; i < a.length; i += 3 * 23) out.push(new THREE.Vector3(a[i], a[i + 1], a[i + 2])); }
  return out;
}
/** Plays a groove of 16 beats and then a breakdown (or comes on in it, or is cued into it, at beat `from`), a frame every `step` beats. */
function sink(o: { beats: number; from?: number; fresh?: boolean; mic?: boolean; step?: number }, see: (s: LogoTunnel, beat: number, depth: number) => void): void {
  const s = pinned(), step = o.step || 0.125, from = o.from || 0;
  const play = function (at0: number, story: Story): void { s.update(at(138, at0, step * 60 / 138, { story })); };
  if (!o.fresh) for (let b = 0; b < 16; b += step) play(b, told('groove', b, 16));
  for (let b = from; b < o.beats; b += step) {
    const story = told('breakdown', b, o.beats);
    if (o.mic) Object.assign(story, { source: 'microphone', beatsLeft: null, toDrop: null, p: 1 - Math.exp(-b / 40) });
    play(16 + b - from, story);
    see(s, b, ownUniforms(s).uDepth[0]);
  }
}
const SINKS: Array<[string, Parameters<typeof sink>[0]]> = [
  ['a breakdown of 128 beats', { beats: 128 }], ['of 64', { beats: 64 }], ['of 32', { beats: 32 }], ['of 256', { beats: 256 }], ['of a length nobody knew, and very long', { beats: 400, mic: true, step: 0.25 }],
  ['cued into its middle', { beats: 128, from: 60 }], ['the scene comes on in its middle', { beats: 128, from: 50, fresh: true }], ['heard by the microphone', { beats: 96, mic: true }],
];
for (const [name, o] of SINKS) test('Logo Tunnel, the ship, ' + name + ': we pass her while we are down there, and she never jumps while the ground is in sight', function () {
  let passed = NaN, side = 0, was = NaN, wasDepth = 0, deepest = 0;
  sink(o, function (s, beat, depth) {
    const d = deepOf(s), ahead = d.wreck.y;
    assert.equal(d.bottom.every(function (m) { return m.visible === depth > 0.03; }), true, 'beat ' + beat);
    if (depth > 0.03 && wasDepth > 0.03) {
      assert.ok(was - ahead > -1e-3 && was - ahead < 1.5 || was < -69 && ahead > 180, 'beat ' + beat + ': from ' + was.toFixed(1) + ' to ' + ahead.toFixed(1));
      if (was > 0 && ahead <= 0 && Number.isNaN(passed)) { passed = beat; side = d.wreck.w; }
    }
    deepest = Math.max(deepest, depth); was = depth > 0.03 ? ahead : NaN; wasDepth = depth;
  });
  assert.ok(deepest > 0.8, 'we were down there: ' + deepest);
  // (where nobody knows how long it is, after two phrases of 32 or so)
  const due = o.mic ? 66 : 0.88 * o.beats;
  assert.ok(Math.abs(passed - due) < 4 && side === 1, 'abreast at beat ' + passed + ' and not ' + due + ', on side ' + side);
});

test('Logo Tunnel, the ship: she never comes through the glass, on either side of our way, however high we are over the ground', function () {
  const points = shipPoints(), s = pinned(), d = deepOf(s) as unknown as { lay(ahead: number, side: number, way: number, depth: number): void; ship: THREE.Matrix4 }, v = new THREE.Vector3();
  for (const side of [1, -1]) for (const depth of [0.45, 0.7, 1]) for (let ahead = -24; ahead <= 60; ahead += 7) for (const way of [0, 41, 77]) {
    d.lay(ahead, side, way, depth);
    let near = Infinity;
    for (const p of points) { v.copy(p).applyMatrix4(d.ship); if (v.z > -2 && v.z < 70) near = Math.min(near, Math.hypot(v.x, v.y)); }
    assert.ok(near > 4.3, 'side ' + side + ', depth ' + depth + ', ahead ' + ahead + ': ' + near.toFixed(1) + ' from our way');
  }
});

test('Logo Tunnel: down at the seabed no whale swims through the ground, nor through the ship', function () {
  sink({ beats: 128, step: 0.5 }, function (s, beat, depth) {
    if (depth < 0.1) return;
    const d = deepOf(s), way = ownUniforms(s).uDist[0];
    for (const w of d.whales) if (w.mesh.visible) {
      const m = w.pose.elements, size = Math.hypot(m[8], m[9], m[10]);
      const over = m[13] - d.floor(m[12], m[14], way, depth), dx = (m[12] - d.wreck.x) / 17, dz = (m[14] - d.wreck.y) / 28;
      assert.ok(w.glow.x < 0.05 || over > 18 || Math.hypot(dx, dz) > 0.75, 'beat ' + beat + ': a whale in her at ' + [m[12], m[13], m[14]].map(Math.round) + ', she lies at ' + [d.wreck.x, d.wreck.y].map(Math.round));
      assert.ok(m[13] - d.floor(m[12], m[14], way, depth) > size * 0.1, 'beat ' + beat + ': ' + (m[13] - d.floor(m[12], m[14], way, depth)).toFixed(1) + ' over it');
    }
  });
});

test('Logo Tunnel, class: what a body\'s place is taken from has no step in it: the ground under it, and how far it is from the ship', function () {
  // across our way and along it, over the hills and over the ship\'s mound, in small steps
  const d = deepOf(pinned()), STEP = 0.02, worst = { ground: 0, clear: 0 };
  let where = '';
  const walk = function (at0: (k: number) => [number, number], n: number, way: number, depth: number): void {
    let was: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const [x, z] = at0(i * STEP), now = [d.floor(x, z, way, depth), d.clear(x, 4 - 12 * depth, z, way, depth)];
      if (was) {
        const g = Math.abs(now[0] - was[0]) / STEP;
        if (g > worst.ground) { worst.ground = g; where = 'x ' + x.toFixed(2) + ', z ' + z.toFixed(2) + ', way ' + way; }
        worst.clear = Math.max(worst.clear, Math.abs(now[1] - was[1]) / STEP);
      }
      was = now;
    }
  };
  for (const side of [1, -1]) for (const depth of [0.3, 1]) for (const way of [0, 37, 81, 4090]) {
    d.lay(24, side, way, depth);
    for (const z of [-4, 6, 13, 24, 40]) walk(function (k) { return [k - 30, z]; }, 60 / STEP, way, depth);
    for (const x of [-20, -8, 0, 8, 20]) walk(function (k) { return [x, k - 5]; }, 60 / STEP, way, depth);
  }
  assert.ok(worst.ground < 6, 'the ground rises by ' + worst.ground.toFixed(1) + ' a unit at ' + where);
  assert.ok(worst.clear < 1, 'and how much of a whale shows there by ' + worst.clear.toFixed(2) + ' a unit');
});

/** A track that simply plays, at 60 frames a second; `lot`: the dice as the scene comes on (0.6: its way begins at segment 96). */
const PLAYS: Array<{ bpm: number; lot: number; view: number | null; chapters: Array<[Chapter, number]> }> = [
  { bpm: 120, lot: 0.6, view: 7, chapters: [['intro', 16], ['groove', 64], ['breakdown', 64]] },
  { bpm: 145, lot: 0.6, view: null, chapters: [['groove', 16], ['breakdown', 128], ['build', 32]] },
  { bpm: 145, lot: 0.13, view: null, chapters: [['groove', 32], ['breakdown', 128], ['build', 32]] },
  { bpm: 138, lot: 0.31, view: null, chapters: [['groove', 32], ['breakdown', 96], ['build', 32]] },
  { bpm: 128, lot: 0.87, view: null, chapters: [['groove', 16], ['breakdown', 64], ['groove', 16], ['breakdown', 64]] },
  { bpm: 140, lot: 0.45, view: null, chapters: [['build', 32], ['drop', 16], ['peak', 64], ['outro', 32]] },
];
for (const p of PLAYS) test('Logo Tunnel, a track that simply plays (' + p.bpm + ' BPM, ' + p.chapters.map(function (c) { return c[0] + ' ' + c[1]; }).join(', ') + ', dice ' + p.lot + '): no whale and no manta jumps on the screen', function () {
  // (how much more or less a body moved than in the frame before, in pixels at its distance: swimming is smooth, a jump is not)
  const s = pinned(p.lot), dt = 1 / 60, per = dt * p.bpm / 60, was = new Map<Swims, { p: THREE.Vector3; v: THREE.Vector3 | null }>();
  let from = 0, c = 0, seen = 0, worst = 0, where = '';
  for (let beat = 0; ; beat += per) {
    if (beat >= from + p.chapters[c][1]) { from += p.chapters[c++][1]; if (c === p.chapters.length) break; }
    s.update(at(p.bpm, beat, dt, { story: told(p.chapters[c][0], beat - from, p.chapters[c][1]), variant: p.view === null ? Math.floor(beat / 16) : p.view }));
    const u = ownUniforms(s), R = u.uCamRot, cam = u.uCamPos, d = deepOf(s);
    d.whales.concat(d.mantas).forEach(function (w, i) {
      const m = w.pose.elements, ahead = (m[12] - cam[0]) * R[6] + (m[13] - cam[1]) * R[7] + (m[14] - cam[2]) * R[8];
      if (!w.mesh.visible || w.glow.x < 0.02 || ahead < 2) { was.delete(w); return; }
      const place = new THREE.Vector3(m[12], m[13], m[14]), old = was.get(w), go = old ? place.clone().sub(old.p) : null;
      if (go && old!.v) {
        const jump = go.distanceTo(old!.v) * 1080 / (2 * u.uTanHalf[0] * ahead);
        seen++;
        if (jump > worst) { worst = jump; where = (i < d.whales.length ? 'whale ' + i : 'manta ' + (i - d.whales.length)) + ' in the ' + p.chapters[c][0] + ', ' + (beat * 60 / p.bpm).toFixed(3) + ' s'; }
      }
      was.set(w, { p: place, v: go });
    });
  }
  assert.ok(seen > 1000, 'seen in ' + seen + ' frames');
  assert.ok(worst < 3, 'a jump of ' + worst.toFixed(1) + ' pixels: ' + where);
});

test('Logo Tunnel: mantas fly over us in the breakdown and beside us, left and right, in the build, and nowhere else', function () {
  const seen = function (c: Chapter, beats: number): { over: number; left: number; right: number } {
    const s = pinned(), out = { over: 0, left: 0, right: 0 };
    for (let beat = 0; beat < beats; beat += 0.25) {
      s.update(at(138, beat, 0.25 * 60 / 138, { story: told(c, beat, beats) }));
      const now = deepOf(s).mantas.filter(function (w) { return w.mesh.visible && w.glow.x > 0.5; }).map(function (w) { return w.pose.elements; });
      out.over = Math.max(out.over, now.filter(function (m) { return m[13] > 5; }).length);
      out.left = Math.max(out.left, now.filter(function (m) { return m[12] < -4; }).length); out.right = Math.max(out.right, now.filter(function (m) { return m[12] > 4; }).length);
    }
    return out;
  };
  assert.equal(seen('breakdown', 128).over, 5);
  const build = seen('build', 64);
  assert.ok(build.left >= 2 && build.right >= 2, JSON.stringify(build));
  for (const c of ['intro', 'groove', 'drop', 'peak', 'outro'] as Chapter[]) assert.deepEqual(seen(c, 64), { over: 0, left: 0, right: 0 }, c);
});

test('Logo Tunnel: no whale is ever seen end-on, in any chapter', function () {
  for (const c of CHAPTERS) {
    const s = pinned();
    let shown = 0;
    for (let beat = 0; beat < 240; beat += 0.5) {
      s.update(at(138, beat, 0.5 * 60 / 138, { story: told(c, beat, 200, { drops: 2, toDrop: null }), variant: Math.floor(beat / 16) }));
      const cam = ownUniforms(s).uCamPos;
      for (const w of deepOf(s).whales) {
        if (!w.mesh.visible || w.glow.x < 0.12) continue;
        shown++;
        const m = w.pose.elements, len = Math.hypot(m[8], m[9], m[10]), d = [m[12] - cam[0], m[13] - cam[1], m[14] - cam[2]], far = Math.hypot(d[0], d[1], d[2]);
        const cos = Math.abs((m[8] * d[0] + m[9] * d[1] + m[10] * d[2]) / (len * far));
        assert.ok(cos < 0.82, c + ' at beat ' + beat + ': ' + (Math.acos(cos) * 180 / Math.PI).toFixed(0) + ' degrees off its axis');
      }
    }
    if (c === 'breakdown' || c === 'peak' || c === 'outro') assert.ok(shown > 100, c + ': whales are there: ' + shown);
  }
});

test('Logo Tunnel: a long chapter goes somewhere: early, middle and late are three pictures', function () {
  const look = function (c: Chapter, p: number, len: number): Look { return lookOf(told(c, p * len, len), 2.5); };
  // the breakdown: under the surface, over the seabed, then a light ahead
  const a = look('breakdown', 0.05, 160), b = look('breakdown', 0.6, 160), z = look('breakdown', 0.98, 160);
  assert.ok(a.depth < 0.1 && b.depth > 0.9 && z.depth < 0.6, 'deep: ' + [a.depth, b.depth, z.depth]);
  assert.ok(z.sun > 2 * b.sun, 'the light opens: ' + [a.sun, b.sun, z.sun]);
  // the groove: the steel gives way to windows; the peak: another step every 64 beats; the outro draws off
  assert.ok(look('groove', 0.95, 256).windows > 2.5 * look('groove', 0.05, 256).windows);
  assert.ok(look('groove', 0.77, 256).dist < look('groove', 0.05, 256).dist - 1);
  assert.ok(look('peak', 0.05, 256).more < 0.01 && look('peak', 0.35, 256).more > 0.9 && look('peak', 0.9, 256).more > 1.9);
  assert.ok(look('outro', 0.95, 120).dist > look('outro', 0.05, 120).dist + 1);
});

test('Logo Tunnel: where we see out, up is up: however the groove has rolled the camera, it comes upright, and gently', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  let last = 0, rolled = 0;
  for (let beat = 0; beat < 160; beat += per) {
    const story = beat < 100 ? told('groove', beat, 100) : beat < 144 ? told('breakdown', beat - 100, 44) : told('build', beat - 144, 16);
    s.update(at(bpm, beat, dt, { story, variant: 2 }));                 // the look whose camera rolls the most
    const m = ownUniforms(s).uCamRot, roll = Math.atan2(m[1], m[4]);
    if (beat < 100) rolled = Math.max(rolled, Math.abs(roll));
    else {
      let step = Math.abs(roll - last); if (step > Math.PI) step = Math.abs(step - 2 * Math.PI);
      assert.ok(step < 0.02, 'it swings by ' + step + ' in a frame at beat ' + beat);
    }
    if (beat > 118) assert.ok(Math.abs(roll) < 0.5, 'rolled by ' + roll.toFixed(2) + ' at beat ' + beat);
    last = roll;
  }
  assert.ok(rolled > 2.5, 'the groove did roll it: ' + rolled);
});

test('Logo Tunnel: cued into the middle of a chapter, the scene is there within two beats; walked into, it takes its time', function () {
  const bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  const after = function (beats: number, inn: number): number { // how far the breakdown has come over a groove
    const s = pinned();
    for (let beat = 0; beat < 16; beat += per) s.update(at(bpm, beat, dt, { story: told('groove', beat, 64) }));
    for (let b = 0; b < beats; b += per) s.update(at(bpm, 16 + b, dt, { story: told('breakdown', inn + b, 96) }));
    return lookNow(s).glass;
  };
  assert.ok(after(2.1, 40) > 0.999, 'cued: ' + after(2.1, 40));
  assert.ok(after(2.1, 0) < 0.2, 'walked into: ' + after(2.1, 0));
  // and the whales are where that beat of the breakdown has them
  const s = pinned();
  for (let beat = 0; beat < 8; beat += per) s.update(at(bpm, beat, dt, { story: told('groove', beat, 64) }));
  for (let b = 0; b < 4; b += per) s.update(at(bpm, 8 + b, dt, { story: told('breakdown', 48 + b, 96) }));
  assert.ok(Math.abs((s as unknown as { swimBy: number }).swimBy - 52) < 0.2);
});

// ---- What a live set does to a show ----

/** The music's clock where the bars were set anew: beat `beat` of beatPos is beat `count` of the phrase count (a.beatIndex). */
function shifted(bpm: number, beat: number, count: number, dt: number): Frame['audio'] {
  const bi = Math.floor(count);
  return Object.assign(clock(bpm, beat, dt), { beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: (((bi % 4) + 4) % 4 + count - bi) / 4 });
}
/** How far the logo is rolled over on its long axis: 1 its face is upright, -1 it is upside down (its up against the camera's). */
function upright(s: LogoTunnel): number {
  const u = ownUniforms(s), l = u.uLogoRot, c = u.uCamRot;
  return l[3] * c[3] + l[4] * c[4] + l[5] * c[5];
}

test('Logo Tunnel, fault: after a drop off the old grid the logo rolls on the new bars, over by their second beat', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60, dropAt = 37.4;  // its downbeat is on no old bar line
  let rolled = 0;
  for (let beat = 0; beat < dropAt + 64; beat += per) {
    const inn = beat - dropAt;
    const story = inn < 0 ? told('build', beat, dropAt) : inn < 16 ? told('drop', inn, 16) : told('peak', inn - 16, 128);
    const f = at(bpm, beat, dt, { story });
    f.audio = inn < 0 ? clock(bpm, beat, dt) : shifted(bpm, beat, inn, dt);
    f.audio.beatPhase = inn < 0 ? beat - Math.floor(beat) : inn - Math.floor(inn);
    s.update(f);
    if (inn < 20) continue;
    if (upright(s) < 0) { rolled++; assert.ok(inn % 4 < 1.7, 'upside down at beat ' + (inn % 4).toFixed(2) + ' of a bar'); }
  }
  assert.ok(rolled > 20, 'it rolls: ' + rolled);
});

test('Logo Tunnel, fault: every pattern along the way repeats where the counters of the way wrap', function () {
  // seg wraps at 4096 segments, uDist at 4096 units: what reads them must come round in a whole number of its own periods
  let src = '';
  tunnel().scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) src += m.vertexShader + m.fragmentShader; });
  let seen = 0;
  const whole = function (x: number, what: string): void { seen++; assert.ok(Math.abs(x - Math.round(x)) < 1e-6, what + ': ' + x + ' periods'); };
  for (const m of src.match(/mod\(seg, [\d.]+\)/g) || []) whole(4096 / parseFloat(m.slice(9)), m);
  for (const m of src.match(/floor\(seg \/ [\d.]+\)/g) || []) whole(4096 / parseFloat(m.slice(12)), m);
  for (const m of src.match(/\buDist\) \* \([\d.]+ \/ 256\.0\)/g) || []) whole(4096 * parseFloat(m.split('(')[1]) / 256, m);
  const units = src.match(/uDist \/ [\d.]+/g) || [];
  for (const m of units) whole(4096 / parseFloat(m.slice(8)), m);
  // (the web of light repeats every 256 / 9 units, the hills every 128, the sand every 32: each place that reads one, by its scale)
  for (const m of src.match(/\bweb\(q \* [\d.]+/g) || []) whole(4096 * parseFloat(m.slice(8)) * 9 / 256, m);
  for (const m of src.match(/uDist\)\) \* [\d.]+, 0\.0\)/g) || []) whole(4096 * parseFloat(m.slice(9)) * 9 / 256, m);
  for (const m of src.match(/\bq \/ [\d.]+/g) || []) whole(4096 / parseFloat(m.slice(4)), m);
  assert.deepEqual(src.match(/uDist \* [\d.]+/g), null, 'a scale of its own on the way: say it where this test sees it');
  assert.ok(seen >= 12, 'patterns seen: ' + seen);
  // and the counters themselves step by whole wraps, a move that runs the way back in it too
  const s = pinned();
  let last: Record<string, number[]> | null = null;
  for (let i = 0; i < 9000; i++) {
    const beat = i * 0.25;
    s.update(at(138, beat, 0.25 * 60 / 138, { story: told('groove', beat, 256), arrive: i % 40 < 4 ? 0.25 * (i % 40) : 1, moment: 'drop', own: true }));
    const u = ownUniforms(s);
    if (last) {
      const flown = (u.uZOff[0] + u.uSegBase[0] * 2) - (last.uZOff[0] + last.uSegBase[0] * 2);
      const same = u.uDist[0] - last.uDist[0];
      const off = (flown - same) / 4096;
      assert.ok(Math.abs(off - Math.round(off)) < 1e-6, 'the two counters part at step ' + i + ': ' + flown + ', ' + same);
    }
    last = u;
  }
});

test('Logo Tunnel, fault: a DJ loops the last two beats of the build, then the drop\'s first beat: nothing runs back, one flash', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  let beat = 0, near = Infinity, crack = 0, edge = Infinity, flashes = 0, flash = 0;
  const play = function (story: Story): void {
    s.update(at(bpm, beat, dt, { story }));
    beat += per;
    const u = ownUniforms(s), l = lookNow(s);
    if (story.chapter === 'build') {
      assert.ok(l.dist <= near + 1e-6, 'the logo falls back at beat ' + beat);
      assert.ok(l.crack >= crack - 1e-6, 'the glass heals at beat ' + beat);
      assert.ok(u.uWalls[1] <= edge + 1e-6, 'the tunnel\'s end moves away at beat ' + beat);
      near = l.dist; crack = l.crack; edge = u.uWalls[1];
    }
    if (u.uFlash[0] > flash + 1e-9) flashes++;
    flash = u.uFlash[0];
  };
  for (let b = 6; b < 32; b += per) play(told('build', b, 32));
  for (let i = 0; i < 8; i++) for (let b = 30; b < 32; b += per) play(told('build', b, 32));
  assert.ok(lookNow(s).lamps > 0.8, 'and it does not go dark while he loops');
  for (let i = 0; i < 8; i++) for (let b = 0; b < 1; b += per) play(told('drop', b, 16));
  assert.equal(flashes, 1);
});

test('Logo Tunnel, fault: a build of two beats after an outro, and chapters that follow each other in a hurry, stay in range', function () {
  const s = pinned(), bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  const order: Array<[Chapter, number]> = [['outro', 9], ['build', 2], ['drop', 3], ['breakdown', 1.5], ['groove', 2], ['build', 2], ['intro', 1], ['peak', 2.2], ['build', 0.6], ['drop', 0.4], ['outro', 3], ['breakdown', 2]];
  let beat = 0;
  for (let round = 0; round < 3; round++) for (const [c, len] of order) for (let b = 0; b < len; b += per, beat += per) {
    s.update(at(bpm, beat, dt, { story: told(c, b, len) }));
    inRange(lookNow(s), c + ' at beat ' + b.toFixed(2));
    const u = ownUniforms(s);
    assert.deepEqual(Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); }), []);
  }
});

test('Logo Tunnel, fault: brought back without enter(), it shows what a fresh one shows', function () {
  for (const c of CHAPTERS) {
    const back = pinned(), fresh = pinned();
    for (let beat = 0; beat < 90; beat += 0.1) back.update(at(138, beat, 0.1 * 60 / 138, { story: told(beat < 40 ? 'peak' : 'breakdown', beat, 90), variant: Math.floor(beat / 16) }));
    for (let i = 0; i < 30; i++) {
      const f = function (): Frame { return Object.assign(at(138, 200.6 + i / 26, 1 / 60, { story: told(c, 3 + i / 26, 32), variant: 6 }), { t: i / 60 }); };
      back.update(f()); fresh.update(f());
      assert.deepEqual(ownUniforms(back), ownUniforms(fresh), c + ' frame ' + i);
      assert.equal(whalesOf(back), whalesOf(fresh));
      const placed = function (s: LogoTunnel): unknown { const d = deepOf(s); return [d.mantas.map(function (w) { return w.mesh.visible ? w.pose.elements.map(function (x) { return Math.round(x * 1e6); }) : null; }), d.bottom[0].visible ? [Math.round(d.wreck.x * 1e3), Math.round(d.wreck.y * 1e3)] : null]; };
      assert.deepEqual(placed(back), placed(fresh), c + ' frame ' + i + ': the mantas and the ship');
    }
  }
});

test('Logo Tunnel, fault: a jump out of the drop cuts nothing off in one frame, nor does the first or last frame of its own moves', function () {
  // the brightness of what is in the air, the camera, the logo: no step from frame to frame bigger than a glide makes
  const bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  const seen = function (s: LogoTunnel): Record<string, number> {
    const u = ownUniforms(s);
    return { flash: u.uFlash[0], shards: u.uBurst[1], fov: u.uTanHalf[0], sun: u.uLight[1] * u.uPowSun[0], sea: u.uSea[0], air: u.uAir[0], wake: u.uWake[0], fish: u.uSchoolA[3], motes: u.uMotes[0], ring: u.uHoop[2], bloom: s.bloom, split: s.split,
      power: u.uPow[3] * (1 - u.uPow[0]), camX: u.uCamPos[0], camY: u.uCamPos[1], logo: u.uLogoSize[0] / u.uLogoPos[2] };
  };
  for (const c of CHAPTERS) for (const side of ['exit', 'arrive']) {
    const s = pinned();
    let last: Record<string, number> | null = null;
    for (let beat = 0; beat < 44; beat += per) {
      const story = beat < 16.3 ? told('build', beat, 16.3) : beat < 17.1 ? told('drop', beat - 16.3, 16) : told(c, beat - 17.1 + (c === 'drop' ? 0.8 : 0), 48);
      const v = beat < 30 ? 0 : (beat - 30) / 8;
      if (side === 'exit' && v >= 1) break;       // it has left: nobody sees it any more
      const own = v > 0 && v < 1 ? { [side]: v, moment: 'break' as Moment, own: true, moveBeats: 8 } : {};
      s.update(at(bpm, beat, dt, Object.assign({ story }, own) as Partial<Frame>));
      const now = seen(s);
      // the drop itself may hit at once, and so may the first frame of an entrance (nothing was there before it)
      if (last && !(beat >= 16.3 && beat < 16.3 + 0.5) && !(side === 'arrive' && v > 0 && v * 8 < 2 * per)) for (const k of Object.keys(now)) {
        assert.ok(Math.abs(now[k] - last[k]) < 0.17, c + ', ' + side + ': ' + k + ' steps from ' + last[k].toFixed(3) + ' to ' + now[k].toFixed(3) + ' at beat ' + beat.toFixed(2));
      }
      last = now;
    }
  }
});

// ---- What the scene counts up itself keeps the music's time ----

/** Steps of 1/27 beat from 10/27: a scene that comes on off the beat, with a frame exactly on every beat after it. */
const FINE = 27;
/** How far a place along the tunnel is from a rib (0..0.5) and from a gate (0..2), in segments. */
function offRib(z: number): number { return Math.abs(z / 2 - Math.round(z / 2)); }
function offGate(z: number): number { return Math.abs(z / 2 - 4 * Math.round(z / 8)); }
/** The beats of the phrase count on which a leaping whale stands level, at the top of its leap, as it is seen. */
function tops(s: LogoTunnel, last: Map<number, number>, count: number, out: number[]): void {
  deepOf(s).whales.forEach(function (w, i) {
    if (i < 7 || i > 13) return;                              // the seven that leap
    const up = w.pose.elements[9], was = last.get(i);
    if (w.mesh.visible && w.glow.x > 0.2 && was !== undefined && was * up < 0) out.push(count - 1 / FINE * Math.abs(up) / (Math.abs(up) + Math.abs(was)));
    if (w.mesh.visible) last.set(i, up); else last.delete(i);
  });
}
/** A frame `count` beats after the drop's downbeat, that came at beat 37.4 of a clock that runs on. */
function live(bpm: number, count: number, story: Story, change: Partial<Frame> = {}): Frame {
  const dt = 60 / bpm / FINE;
  const f = Object.assign(at(bpm, count, dt, { story }), change);
  f.audio = Object.assign(shifted(bpm, 37.4 + count, count, dt), { beatPhase: count - Math.floor(count) });
  return f;
}

test('Logo Tunnel, on the music\'s time: a scene that comes on off the beat in the groove has its ribs and gates on the beat at once', function () {
  for (const bpm of [128, 138, 150]) for (const c of ['groove'] as Chapter[]) for (const N of [3, 37, 218]) {
    const s = pinned();
    for (let i = 10; i < 10 + 12 * FINE; i++) {
      const n = N + i / FINE;
      s.update(live(bpm, n, told(c, n, 400)));
      if (i % FINE) continue;
      const z = camZ(ownUniforms(s)), gate = 2;                         // two segments a beat: on a gate every second beat
      assert.ok(offRib(z) < 0.02, c + ' at ' + bpm + ', beat ' + n + ': ' + offRib(z).toFixed(3) + ' of a segment off the rib');
      if (n % gate === 0) assert.ok(offGate(z) < 0.02, c + ' at ' + bpm + ', beat ' + n + ': ' + offGate(z).toFixed(3) + ' segments off the gate');
    }
  }
  // and from half a beat after the drop until a breakdown there are no ribs to be on the beat: the scene draws no walls
  for (const c of ['drop', 'peak', 'outro'] as Chapter[]) {
    const s = pinned();
    for (let i = 14; i < 200; i++) { s.update(live(138, i / FINE, told(c, i / FINE, 64))); assert.deepEqual(ownUniforms(s).uWalls, [1e5, 1e5], c); }
  }
  // walked in as well: a drop has no walls half a beat in, whatever came before it; a peak that comes without a drop flies
  // out of them while the change is under way (its pace changes then too), and has none after it
  for (const from of CHAPTERS) for (const [c, gone] of [['drop', 0.5], ['peak', 4]] as Array<[Chapter, number]>) {
    if (from === c) continue;
    const s = pinned();
    for (let i = 0; i < 26 * FINE; i++) {
      const n = i / FINE;
      s.update(live(138, n, n < 16 ? told(from, n, 16, from === 'build' ? {} : { toDrop: null }) : told(c, n - 16, 64)));
      if (n >= 16 + gone) assert.deepEqual(ownUniforms(s).uWalls, [1e5, 1e5], from + ' to ' + c + ', beat ' + (n - 16).toFixed(2));
    }
  }
});

test('Logo Tunnel, on the music\'s time: whatever chapter the groove follows, and wherever a deck jumps to, the ribs are on the beat as the change is over', function () {
  for (const from of CHAPTERS) for (const cut of [16, 21 + 13 / FINE]) for (const bpm of [128, 138]) {
    const s = pinned();
    let z0 = -Infinity;
    for (let i = 10; i < (cut + 12) * FINE; i++) {
      const n = i / FINE, after = n >= cut;
      s.update(live(bpm, n, after ? told('groove', from === 'groove' ? n - cut + 40 : n - cut, 128) : told(from, n, 64)));
      const z = camZ(ownUniforms(s));
      assert.ok(z >= z0 - 1e-9, from + ': the camera goes back at beat ' + n);
      z0 = z;
      if (n >= cut + 7 && i % FINE === 0) {
        assert.ok(offRib(z) < 0.03, from + ' to groove at beat ' + cut.toFixed(2) + ', ' + bpm + ': ' + offRib(z).toFixed(3) + ' off the rib at beat ' + n);
        if (n % 2 === 0) assert.ok(offGate(z) < 0.03, from + ' to groove: ' + offGate(z).toFixed(3) + ' off the gate at beat ' + n);
      }
    }
  }
  // the decks' clock itself jumps, inside the groove: made up within three beats
  for (const jump of [0.5, 5.31, 37.62]) {
    const s = pinned();
    for (let i = 10; i < 24 * FINE; i++) {
      const n = i / FINE + (i >= 12 * FINE ? jump : 0), k = Math.round(n * FINE);
      s.update(live(138, n, told('groove', n, 400)));
      if (i < 15.5 * FINE || Math.floor(n) === Math.floor(n - 1 / FINE)) continue;
      const z = camZ(ownUniforms(s)), on = z - 2 * 2 * (n - Math.floor(n)) * 2.5;   // (taken back to the beat: a beat begins at 2.5 times its pace)
      assert.ok(offRib(on) < 0.12, 'a jump of ' + jump + ' beats: ' + offRib(on).toFixed(3) + ' off the rib at beat ' + n.toFixed(2) + ' ' + k);
    }
  }
});

test('Logo Tunnel, on the music\'s time: every leap has its top on a bar line, come on fresh, cued or walked through the drop', function () {
  const run = function (start: number, before: number): number[] {
    const s = pinned(), out: number[] = [], last = new Map<number, number>();
    for (let i = Math.round((start - before) * FINE); i < 116 * FINE; i++) {
      const n = i / FINE;
      const story = n < start ? told('groove', n - start + before, before + 1, { drops: 1 }) : n < 16 ? told('drop', n, 16) : told('peak', n - 16, 256);
      s.update(live(138, n, story));
      if (n >= start) tops(s, last, n, out);
    }
    return out;
  };
  const walked = run(0, 0);
  assert.ok(walked.length >= 8, 'leaps seen: ' + walked.length);
  const ways: Array<[string, number[], number]> = [['walked through the drop', walked, 0], ['fresh in the peak', run(53 + 11 / FINE, 0), 55.4],
    ['fresh in the drop', run(6 + 11 / FINE, 0), 8.4], ['cued into the drop', run(5 + 11 / FINE, 9), 9], ['cued into the peak', run(41 + 11 / FINE, 9), 45]];
  for (const [name, t, from] of ways) {
    for (const x of t) assert.ok(Math.abs(x / 4 - Math.round(x / 4)) < 0.03, name + ': a top at beat ' + x.toFixed(2));
    assert.deepEqual(t.filter(function (x) { return x > from; }).map(Math.round), walked.filter(function (x) { return x > from; }).map(Math.round), name + ': the leaps of a scene that was there all along');
  }
});

test('Logo Tunnel, on the music\'s time: a stall of the page is no new visit', function () {
  for (const c of ['breakdown', 'groove', 'outro'] as Chapter[]) for (const sec of [0.6, 1.5, 4]) {
    const s = pinned(), bpm = 138;
    const own = s as unknown as { swimBy: number; crossed: number; dist: number };
    let gap = 0, last = -Infinity;
    for (let i = 10; i < 30 * FINE; i++) {
      if (i === 24 * FINE) gap = sec * bpm / 60;
      const n = i / FINE + gap, before = [own.swimBy, own.crossed, own.dist];
      s.update(live(bpm, n, told(c, n, 128), i === 24 * FINE ? { dt: sec } : {}));
      assert.ok(own.dist >= last, c + ', ' + sec + ' s: the tunnel starts anew');
      last = own.dist;
      if (i === 24 * FINE) assert.ok((c !== 'breakdown' || own.swimBy >= before[0]) && own.crossed > before[1], c + ', ' + sec + ' s: the whales start anew');
    }
  }
});

test('Logo Tunnel, on the music\'s time: no lamp and no whale comes or goes in one frame, whatever chapter follows which, on any half beat', function () {
  // the lamps' light at depth z, as the shader has it (lampsAt), from the nearest wall the widest look shows
  const lamps = function (u: Record<string, number[]>, z: number): number {
    const [level, front, soft, all] = u.uLamps, x = (z - front) / soft, c = Math.max(0, Math.min(1, x));
    return level * (c * c * (3 - 2 * c) * (1 - all) + all) + 0.9 * Math.exp(-(x - 0.7) * (x - 0.7) * 5) * (1 - all);
  };
  const DEPTHS = [1.6, 2, 2.4, 2.9, 3.5, 5];     // (far down the tunnel a bank does light up on the beat: here they are as large as the frame)
  const bpm = 138, dt = 1 / 60, per = dt * bpm / 60;
  for (const a of CHAPTERS) for (const b of CHAPTERS) for (let half = 0; half < 8; half++) {
    const cut = 24 + half * 4.5, s = pinned();
    let last: number[] | null = null;
    for (let beat = cut - 24; beat < cut + 9; beat += per) {
      const on = beat >= cut;
      s.update(at(bpm, beat, dt, { story: on ? told(b, beat - cut, 32, { drops: 1 }) : told(a, beat - cut + 24, 24.5, { drops: 0 }) }));
      const u = ownUniforms(s);
      const now = DEPTHS.map(function (z) { return lamps(u, z); }).concat(
        deepOf(s).whales.concat(deepOf(s).mantas).map(function (w) { return w.mesh.visible ? w.glow.x : 0; }));
      if (last && !(b === 'drop' && on && beat < cut + 0.6)) for (let i = 0; i < now.length; i++) {
        const lamp = i < DEPTHS.length, step = Math.abs(now[i] - last[i]);
        assert.ok(step < (lamp ? 0.3 : 0.17), (lamp ? 'the lamps ' + DEPTHS[i] + ' ahead' : 'whale ' + (i - DEPTHS.length)) + ' step by ' + step.toFixed(2)
          + ', ' + a + ' to ' + b + ', ' + (beat - cut).toFixed(2) + ' beats from the change');
      }
      last = now;
    }
  }
});

test('Logo Tunnel, on the music\'s time: the way never surges: it slows evenly out of a drop into the groove after it, and a held build runs evenly', function () {
  /** Segments flown in each beat, from one beat to the next, as `story` tells it. */
  const run = function (from: number, to: number, bpm: number, intensity: number, start: number, story: (n: number) => Story): Array<{ n: number; flown: number }> {
    const s = pinned(), out: Array<{ n: number; flown: number }> = [];
    (s as unknown as { start: number }).start = start;            // wherever along the tunnel the visit began
    let last = NaN;
    for (let i = Math.round(from * FINE); i <= to * FINE; i++) {
      const n = i / FINE, f = live(bpm, n + 200, story(n));       // (200: a whole number of bars, so that no count is below 0)
      f.audio.intensity = intensity;
      s.update(f);
      if (i % FINE) continue;
      const d = (s as unknown as { dist: number }).dist;
      if (!isNaN(last)) out.push({ n, flown: d - last });
      last = d;
    }
    return out;
  };
  const walked = function (n: number): Story { return n < 0 ? told('build', n + 32, 32) : n < 16 ? told('drop', n, 16) : told('peak', n - 16, 128); };
  for (const bpm of [128, 150]) for (const intensity of [0.4, 0.7, 1]) for (const start of [0, 1.3, 2.6]) {
    const way = ', ' + bpm + ' BPM, intensity ' + intensity + ', from ' + start;
    // walked through the drop, and cued into it: no beat is flown faster than the one before, but for a hair, and never far off the look's pace
    for (const cue of [-16, 5 + 11 / FINE]) {
      const beats = run(-16, 30, bpm, intensity, start, function (n) { return n < cue ? told('groove', n + 40, 64) : walked(n); }).filter(function (b) { return b.n > Math.max(cue, 0) + 3; });
      for (let i = 0; i < beats.length; i++) {
        const b = beats[i], pace = (lookOf(walked(b.n - 1), 0).pace + lookOf(walked(b.n - 0.5), 2).pace * 4 + lookOf(walked(b.n - 1e-6), 0).pace) / 6;
        assert.ok(Math.abs(b.flown / pace - 1) < 0.09, 'beat ' + b.n + ' after the drop: ' + b.flown.toFixed(2) + ' segments flown, its pace is ' + pace.toFixed(2) + way + ', cue ' + cue);
        if (i) assert.ok(b.flown < beats[i - 1].flown + 0.08, 'beat ' + b.n + ' after the drop surges: ' + beats[i - 1].flown.toFixed(2) + ' then ' + b.flown.toFixed(2) + way);
      }
    }
    // a build whose end does not come: it stays at its fastest, evenly
    const held = run(-8, 44, bpm, intensity, start, function (n) { return n < 0 ? told('breakdown', n + 60, 60) : Object.assign(told('build', n, 32), { toDrop: null }); });
    for (const b of held) if (b.n > 33) assert.ok(Math.abs(b.flown - 8) < 0.1, 'a held build, beat ' + b.n + ': ' + b.flown.toFixed(2) + ' segments, not 8' + way);
  }
});

// ---- A loop as the decks tell it ----

/** The angle between two rotations (3 x 3, column by column). */
function turned(a: number[], b: number[]): number {
  let tr = 0;
  for (let i = 0; i < 9; i++) tr += a[i] * b[i];
  return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
}
/**
 * A deck plays a chapter from `from`, loops the `len` beats before `out` for `passes` passes, and plays on (story/decks.ts):
 * beatPos runs on, but beatIndex, the bar and the story's own beats are the deck's position, which jumps back.
 */
function looped(c: Chapter, from: number, out: number, len: number, passes: number, after: number, see: (s: LogoTunnel, beat: number, pos: number, looping: boolean) => void): void {
  const s = pinned(), bpm = 138, dt = 60 / bpm / FINE, long = 96;
  const turns = (passes - 1) * len, end = (out - from) + turns + after;
  for (let i = 0; i <= end * FINE; i++) {
    const beat = i / FINE, over = Math.max(0, beat - (out - from)), again = Math.min(passes - 1, Math.ceil(over / len - 1e-9));
    const pos = from + beat - again * len;                             // where the deck stands, in beats of the chapter
    const f = at(bpm, beat, dt, { story: told(c, pos, c === 'drop' ? 16 : long, { toDrop: null }) });
    // (a roll, a loop that is no whole beat long: the beat runs on through it, and the index is what is nearest to the deck's)
    const run = Math.floor(beat + 1e-9), count = len < 1 ? 64 + run - Math.round(beat - pos) + beat - run : 64 + pos;
    f.audio = Object.assign(shifted(bpm, 512 + beat, count, dt), { beatPhase: count - Math.floor(count + 1e-9) });
    s.update(f);
    see(s, beat, pos, again > 0 && again < passes - 1 || (again > 0 && over < turns));
  }
}
const LOOPS: Array<[number, number]> = [];                             // [the beat it ends on, its length]
for (const out of [1, 2, 5, 10, 14]) for (const len of [0.25, 0.5, 0.75, 1, 2, 4]) if (len <= out) LOOPS.push([out, len]);

test('Logo Tunnel, a deck\'s loop: the way flies on at the pace of the place that is held, and does not surge when he lets go', function () {
  const bad: string[] = [];
  for (const c of CHAPTERS) for (const [out, len] of LOOPS) {
    const flown: Array<[number, number, number]> = [];                 // beat, segments flown in it, the pace shown in it
    let last = NaN, pace = 0, n = 0;
    looped(c, 0, out, len, 8, 12, function (s, beat) {
      pace += lookNow(s).pace; n++;
      if (Math.abs(beat - Math.round(beat)) > 1e-9) return;
      const d = (s as unknown as { dist: number }).dist;
      if (!isNaN(last) && beat > 1) flown.push([Math.round(beat), d - last, pace / n]);
      last = d; pace = n = 0;
    });
    // (in the groove the gates come back to the bar after it: over six beats, at most a sixth faster or slower)
    const free = out + 7 * len;
    for (const [beat, d, p] of flown) if (Math.abs(d - p) > (c === 'groove' && beat > free && beat <= free + 7 ? 0.17 : 0.09) * p + 0.03) { bad.push(c + ', loop of ' + len + ' to beat ' + out + ', beat ' + beat + ': ' + d.toFixed(2) + ' segments at a pace of ' + p.toFixed(2)); break; }
  }
  assert.deepEqual(bad, []);
});

test('Logo Tunnel, a deck\'s loop: the logo never snaps, and the leaping whales keep their speed', function () {
  const bad: string[] = [];
  for (const c of CHAPTERS) for (const [out, len] of LOOPS) for (const from of [0, 28]) {
    let rot: number[] | null = null, leap = NaN, said = false;
    looped(c, from, from + out, len, 8, 12, function (s, beat, pos) {
      const u = ownUniforms(s), l = (s as unknown as { leaping: number }).leaping;
      const step = rot ? turned(rot, u.uLogoRot) : 0, ran = (l - leap) * FINE;
      if (!said && beat > 1 && step > 0.3) { said = true; bad.push(c + ' from ' + from + ', loop of ' + len + ' to beat ' + out + ': the logo snaps by ' + (step * 180 / Math.PI).toFixed(0) + ' degrees at beat ' + pos.toFixed(2)); }
      if (!said && beat > 1 && c === 'peak' && Math.abs(ran - 1) > 0.3) { said = true; bad.push(c + ', loop of ' + len + ' to beat ' + out + ': the whales leap at ' + ran.toFixed(2) + ' of their speed at beat ' + pos.toFixed(2)); }
      rot = u.uLogoRot; leap = l;
    });
  }
  assert.deepEqual(bad, []);
  // and after a loop that was no whole number of bars, their leaps come back to the bar lines
  for (const [out, len, passes] of [[5, 1, 6], [6, 2, 4], [9, 1, 4]]) {
    let off = 1;
    looped('peak', 0, out, len, passes, 24, function (s, beat, pos) {
      const l = (s as unknown as { leaping: number }).leaping, d = l - (64 + pos);
      off = Math.abs(d - 4 * Math.round(d / 4));
    });
    assert.ok(off < 0.05, passes + ' passes of ' + len + ' beats: ' + off.toFixed(2) + ' beats off the bar after 24');
  }
});

test('Logo Tunnel, on the music\'s time: in the groove the gates stand on the bar\'s beats again seven beats after anything a DJ does', function () {
  const bad = new Set<string>();
  /** One flight over deck positions: `at(beat)` is the chapter and where the deck stands in the phrase; from `check` on every even beat is looked at. */
  const fly = function (name: string, bpm: number, start: number, end: number, check: number, at: (beat: number) => { c: Chapter; inn: number; count: number }, jumpAt = Infinity, jump = 0): void {
    const s = pinned(), dt = 60 / bpm / FINE;
    (s as unknown as { start: number }).start = start;
    for (let i = 10; i <= end * FINE; i++) {
      const beat = i / FINE, w = at(beat), run = beat + (beat >= jumpAt ? jump : 0);
      const f = Object.assign({}, live(bpm, w.count, told(w.c, w.inn, 200, { toDrop: null })), { t: beat * 60 / bpm, dt });
      f.audio = Object.assign({}, f.audio, { beatPos: 512 + run, beatIndex: Math.floor(w.count + 1e-9), beatPhase: w.count - Math.floor(w.count + 1e-9) });
      s.update(f);
      const k = Math.round(w.count * FINE);
      if (beat < check || k % (2 * FINE)) continue;
      const off = offGate(camZ(ownUniforms(s)));
      if (off > 0.03) bad.add(name + ': ' + off.toFixed(2) + ' segments off the gate');
    }
  };
  for (const bpm of [128, 150]) for (const start of [0, 1, 2.3]) {
    for (const c of CHAPTERS) {
      fly('walked in from ' + c, bpm, start, 40, 16 + 7, function (b) { return b < 16 ? { c, inn: b, count: b } : { c: 'groove', inn: b - 16, count: b }; });
      for (const to of [2, 32, 33, 47]) for (const cut of [14, 14 + 13 / FINE]) // cued: the deck stands on a whole beat, or jumps in the beat's own phase
        fly('cued from ' + c + ' to beat ' + to, bpm, start, cut + 22, cut + 7, function (b) { return b < cut ? { c, inn: b, count: b } : { c: 'groove', inn: to + b - Math.floor(cut), count: to + b - Math.floor(cut) }; });
    }
    for (const jump of [0.5 + 0.5 / FINE, 3, 5 + 8 / FINE]) fly('the clock jumps by ' + jump, bpm, start, 40, 20 + 7, function (b) { return { c: 'groove', inn: b < 20 ? b : b + jump, count: b < 20 ? b : b + jump }; }, 20, jump);
    // loops let go: `extra` passes of `len` beats that end on beat `out`; and one that begins while the change is still under way
    for (const [out, len, extra] of [[17, 1, 1], [17, 1, 5], [18, 1, 6], [20, 3, 1], [20, 2, 3], [3, 1, 3], [4, 1, 2], [3, 2, 2]]) for (const c of ['groove', 'intro', 'breakdown'] as Chapter[]) {
      const come = c === 'groove' ? 0 : 12;
      fly('a loop of ' + len + ' to beat ' + out + ', ' + extra + ' more passes' + (come ? ', come from ' + c : ''), bpm, start, come + out + extra * len + 22, come + out + extra * len + 7, function (b) {
        if (b < come) return { c, inn: b, count: b };
        const over = Math.max(0, b - come - out), pos = b - come - Math.min(extra, Math.ceil(over / len - 1e-9)) * len;
        return { c: 'groove', inn: pos, count: come + pos };
      });
    }
  }
  assert.deepEqual(Array.from(bad).slice(0, 12), [], bad.size + ' ways');
});

test('Logo Tunnel: the logo is as big as the frame lets it be, and never past its edge, in any chapter and any look', function () {
  const bpm = 138, bad: string[] = [], widest: number[] = [];
  for (let k = 0; k < 16; k++) {
    const s = pinned(), t0 = k * 17.3;                                  // (its sway goes by the scene's own seconds)
    for (let n = -16; n < 130; n += 1 / 20) {
      const st = n < 0 ? told('build', n + 16, 16) : n < 16 ? told('drop', n, 16) : n < 114 ? told('peak', n - 16, 98) : told('outro', n - 114, 64);
      s.update(Object.assign(at(bpm, 64 + n, 60 / bpm / 20, { story: st, variant: k + Math.floor((n + 16) / 16) }), { t: 1 + t0 + (n + 16) * 60 / bpm }));
      const u = ownUniforms(s), R = u.uLogoRot, C = u.uCamRot;
      let reach = 0;
      for (const x of [-1, 1]) for (const y of [-0.2, 0.2]) {
        const w = [0, 1, 2].map(function (a) { return u.uLogoPos[a] + u.uLogoSize[0] * (R[a] * x + R[3 + a] * y) - u.uCamPos[a]; });
        const q = [0, 1, 2].map(function (a) { return C[a * 3] * w[0] + C[a * 3 + 1] * w[1] + C[a * 3 + 2] * w[2]; });
        reach = Math.max(reach, Math.abs(q[0] / q[2] / u.uTanHalf[0]) * 9 / 16, Math.abs(q[1] / q[2] / u.uTanHalf[0]));
      }
      if (reach > 0.98) bad.push(st.chapter + ', beat ' + st.beatsIn.toFixed(1) + ': ' + reach.toFixed(2) + ' of the way to the edge');
      if (n > 1 && n < 16) widest.push(reach);
    }
  }
  assert.deepEqual(bad.slice(0, 5), [], bad.length + ' frames');
  widest.sort(function (a, b) { return a - b; });
  assert.ok(widest[widest.length >> 1] > 0.74, 'and it is big at the drop: ' + widest[widest.length >> 1].toFixed(2));
});
