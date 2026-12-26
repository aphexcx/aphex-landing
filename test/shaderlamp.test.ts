// The Shaderlamp scene: update() never throws and keeps every uniform finite, whatever the frame holds
// (and a bad frame does not poison what it carries to the next); the DRAWN journey (the camera round the
// torus, the facets' flow) never runs backwards, also when the music's beat clock is re-set at a drop or
// the intensity falls; the light that swings across the logo never jumps; only the music's clock moves
// anything on the beat; and the director's 4096-beat travel blocks never show. Its own exit and entrance (the
// lamp goes out, the lamp strikes): at rest exactly its usual uniforms, a change run back leaves it where it would
// have been, and a whole move at a set's tempos is finite, bounded, even (no wall's light jumps) and ends at home.
// Its story (a light inside something alive): any chapter follows any other without a jump, the eye is never in a
// wall and nothing ever hides the lamp (worked out on a twin of the shader's walls), every chapter can be held, and
// something moves on every kick in all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { growVeins, poseOf, Shaderlamp } from '../src/visualizer/scenes/shaderlamp';
import { AT_REST, Frame, Moment, U } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { BEAT, Cdj, MAP, ms, named, Rig } from './cdj';

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
function frame(over: Partial<Frame> = {}): Frame {
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0, story: STORY_AT_REST }, AT_REST, over);
}

function finiteUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector4 || v instanceof THREE.Vector3 || v instanceof THREE.Vector2 ? v.toArray()
      : v instanceof THREE.Matrix3 ? Array.from(v.elements)
      : [];
    if (nums.some((n) => !Number.isFinite(n))) bad.push(k);
  }
  return bad;
}

const NAN = Number.NaN;
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio({ intensity: NAN, kick: NAN, beatPhase: NAN, barPhase: NAN, beatIndex: NAN, bpm: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['hours into a set', { t: 4e4, beats: 9e4, travel: 4095.99, audio: audio({ beatPos: 3e5, beatIndex: 3e5 }) }],
];

for (const [name, over] of ROWS) {
  test('Shaderlamp update() with ' + name + ': no throw, every uniform finite, and the next good frame too', function () {
    const s = new Shaderlamp();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    assert.deepEqual(finiteUniforms(s.material), []);
    for (let i = 0; i < 3; i++) s.update(frame({ travel: 21 + i * 0.01 }));
    assert.deepEqual(finiteUniforms(s.material), [], 'a bad frame must not poison the scene');
  });
}

/** Where the camera is round the torus (its axis stands at z -0.2). */
function angle(s: Shaderlamp): number {
  const c = s.material.uniforms.uCamPos.value as THREE.Vector3;
  return Math.atan2(c.x, c.z + 0.2);
}
/** Plays frames at 60 a second through a scripted stretch of music; returns the drawn camera angle and the
 *  flow, unwrapped, and the swing light, one entry per frame. */
function play(s: Shaderlamp, beats: number, script: (k: number, t: number) => { travelRate: number; intensity: number; dropAt?: number }) {
  const dt = 1 / 60, bps = 126 / 60;
  let travel = 300.2, beatPos = 77.42, origin = 64, t = 0;
  const ang: number[] = [], flow: number[] = [], sweep: number[] = [], tilt: number[] = [];
  let a0 = 0, f0 = 0, aU = 0, fU = 0;
  for (let k = 0; k < beats / bps / dt; k++, t += dt) {
    const sc = script(k, t);
    travel += dt * bps * sc.travelRate;
    beatPos += dt * bps;
    let onDrop = false;
    if (sc.dropAt === k) { beatPos = Math.round(beatPos); origin = beatPos; onDrop = true; }   // as audio.ts does at a drop
    const bi = Math.floor(beatPos), rel = Math.floor(beatPos - origin);
    s.update(frame({ t: 10 + t, dt, travel, audio: audio({ beatPos, beatPhase: beatPos - bi, beatIndex: rel, beatInBar: ((rel % 4) + 4) % 4,
      barPhase: ((((rel % 4) + 4) % 4) + beatPos - bi) / 4, intensity: sc.intensity, onDrop, kick: 0.5, onKick: false }) }));
    const a = angle(s), f = s.material.uniforms.uFlow.value as number;
    if (k > 0) {
      let da = a - a0; da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2;
      let df = f - f0; df -= Math.round(df);
      aU += da; fU += df;
    }
    a0 = a; f0 = f;
    ang.push(aU); flow.push(fU); sweep.push(s.material.uniforms.uSweep.value as number);
    // the logo's tilt against the camera: how its face turns, whatever the camera does
    const lr = (s.material.uniforms.uLogoRot.value as THREE.Matrix3).elements, cr = (s.material.uniforms.uCamRot.value as THREE.Matrix3).elements;
    tilt.push(lr[0] * cr[0] + lr[1] * cr[1] + lr[2] * cr[2]);
  }
  return { ang, flow, sweep, tilt };
}
function minStep(xs: number[]): number { let m = Infinity; for (let i = 1; i < xs.length; i++) m = Math.min(m, xs[i] - xs[i - 1]); return m; }
function maxJump(xs: number[]): number { let m = 0; for (let i = 1; i < xs.length; i++) m = Math.max(m, Math.abs(xs[i] - xs[i - 1])); return m; }

test('Shaderlamp: the drawn journey never runs backwards when a drop re-sets the beat clock mid-beat', function () {
  const s = new Shaderlamp();
  s.enter();
  const r = play(s, 8, (k) => ({ travelRate: 1, intensity: 1, dropAt: 60 }));
  assert.ok(minStep(r.ang) >= -1e-9, 'camera angle stepped back by ' + (-minStep(r.ang)).toFixed(4) + ' rad');
  assert.ok(minStep(r.flow) >= -1e-9, 'flow stepped back by ' + (-minStep(r.flow)).toFixed(4));
});

test('Shaderlamp: the drawn journey never runs backwards while the intensity falls (breakdown, from 1.1 and from 0.65)', function () {
  for (const from of [1.1, 0.9, 0.65]) {
    const s = new Shaderlamp();
    s.enter();
    let inten = from;
    const r = play(s, 12, () => {
      inten += (1 - Math.exp(-(1 / 60) / 1.5)) * (0.18 - inten);    // audio.ts's fall
      return { travelRate: Math.min(1, 0.12 + 0.9 * inten), intensity: inten };   // director.ts's travel
    });
    assert.ok(minStep(r.ang) >= -1e-9, 'from ' + from + ': camera stepped back by ' + (-minStep(r.ang)).toExponential(2));
  }
});

test('Shaderlamp: the light swinging across the logo and the logo\'s sway never jump (a drop re-sets the phrase; the 8-beat wrap)', function () {
  for (const dropAt of [100, 150, 200, 250, 300, 350]) {
    const s = new Shaderlamp();
    s.enter();
    const r = play(s, 20, () => ({ travelRate: 1, intensity: 1, dropAt }));
    // at 126 BPM the swing moves at most 1.2 * 2 pi * (2.1 / 8) per second = 0.033 a frame; a jump is up to 2.4
    assert.ok(maxJump(r.sweep) < 0.12, 'drop at frame ' + dropAt + ': the swing jumped by ' + maxJump(r.sweep).toFixed(3));
    // the logo's own sway moves its face by up to 6e-4 a frame; the old per-bar sway jumped by 1e-2 at a drop
    assert.ok(maxJump(r.tilt) < 3e-3, 'drop at frame ' + dropAt + ': the logo\'s sway jumped by ' + maxJump(r.tilt).toExponential(2));
  }
});

test('Shaderlamp: the scene\'s own beat count moves nothing; the live clock does', function () {
  const at = (sceneBeats: number, phase: number) => {
    const s = new Shaderlamp();
    s.enter();
    s.update(frame({ travel: 50, beats: sceneBeats, audio: audio({ beatPos: 120 + phase, beatPhase: phase, beatIndex: 8, intensity: 1 }) }));
    const u = s.material.uniforms;
    return [angle(s), u.uFlow.value as number, u.uSwell.value.y as number, u.uSweep.value as number];
  };
  assert.deepEqual(at(7.0, 0.25), at(7.6, 0.25));
  assert.notDeepEqual(at(7.0, 0.25), at(7.0, 0.5));
});

test('Shaderlamp: a travel 4096 beats on (the director\'s next block) draws the same camera and flow', function () {
  for (const x of [0, 0.3, 17.7, 100.25]) {
    const a = new Shaderlamp(), b = new Shaderlamp();
    a.enter(); b.enter();
    a.update(frame({ travel: x })); b.update(frame({ travel: 4096 + x }));
    const ua = a.material.uniforms, ub = b.material.uniforms;
    assert.ok(Math.abs(angle(a) - angle(b)) < 1e-6, 'angle at ' + x);
    assert.ok(Math.abs((ua.uFlow.value as number) - (ub.uFlow.value as number)) < 1e-6, 'flow at ' + x);
  }
});

// ---- Its own exit and entrance (transitions-interface.md): the lamp goes out, the lamp strikes ----

const SHARED = new Set(Object.keys(U).concat(['uSeed']));
/** The scene's own uniforms (not the shared ones, not enter()'s random seed), as numbers. */
function ownUniforms(s: Shaderlamp): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(s.material.uniforms)) {
    const v = s.material.uniforms[k].value as unknown;
    if (SHARED.has(k) || v instanceof THREE.Texture) continue;
    out[k] = typeof v === 'number' ? [v] : v instanceof THREE.Matrix3 ? Array.from(v.elements) : (v as THREE.Vector3).toArray();
  }
  return out;
}
function lamp(): Shaderlamp {
  const s = new Shaderlamp();
  s.enter();
  s.resize(1920, 1080);
  return s;
}
/** The music's clock at `beat` (bpm), as the page's audio frame has it, the kick in. */
function clock(bpm: number, beat: number, dt: number): Frame['audio'] {
  const bi = Math.floor(beat), ph = beat - bi;
  return audio({ time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4,
    barPhase: ((bi % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 8), onKick: ph < 60 / bpm / 60, onBeat: false, onBar: false });
}
/** A frame of a show `beat` beats into a groove at `bpm`, with the change fields given. */
function at(bpm: number, beat: number, dt: number, change: Partial<Frame>, variant = 0): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt: dt,
    colors: colors(), variant: variant, story: STORY_AT_REST }, AT_REST, change);
}

test('Shaderlamp declares the lamp going out and striking up where the contract allows them, the logo iris at a phrase', function () {
  const m = new Shaderlamp().moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'logo-iris' });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': the uniforms are bit for bit those of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in on a drop (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own phrase entrance at its last frame (arrive 1)', { arrive: 1, moment: 'phrase', own: true, moveBeats: 4 }],
];
for (const [name, change] of RESTS) {
  test('Shaderlamp at rest, ' + name + ': exactly its usual picture', function () {
    for (const variant of [0, 3, 6]) {
      const a = lamp(), b = lamp();
      for (let i = 0; i < 30; i++) {
        a.update(at(128, 20 + i / 30, 1 / 60, {}, variant));
        b.update(at(128, 20 + i / 30, 1 / 60, change, variant));
        assert.deepEqual(ownUniforms(b), ownUniforms(a), 'look ' + variant + ', frame ' + i);
      }
      // and the move's own uniforms are at home: no move, the reach past every wall, the lamp at full
      const u = ownUniforms(a);
      assert.deepEqual([u.uMove, u.uReach, u.uEdge, u.uEmber], [[0], [1], [0, 0, 0], [1]]);
    }
  });
}

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved: from the frame its value is home again, every uniform, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number]> = [
  ['its exit at a breakdown, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6],
  ['its exit at a return, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.6],
  ['its entrance on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4],
  ['its entrance on a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4],
  ['its entrance at a phrase, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'phrase', own: true, moveBeats: 4 }; }, 0.4],
];
for (const [name, change, peak] of RUN_BACK) {
  test('Shaderlamp runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = lamp(), moved = lamp();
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

// A whole own move at the tempos of a set, with frames of dt 0, once with a stall and once without (a 0.4 s stall
// carries a 1-beat drop to its end, so only the pass without one sees its second half): every uniform finite, the
// move's values in their bounds, even (between two frames no wall's light changes by more than a quarter, and the rim
// slides less than its own width), an exit leaving rest and an entrance coming to rest without a jump or a rim on any
// wall, its end exactly the show's usual picture, and the camera's drawn place never going back.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8 },
  { name: 'exit at a return', moment: 'return', side: 'exit', beats: 3 },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1 },
  { name: 'entrance on a return', moment: 'return', side: 'arrive', beats: 3 },
  { name: 'entrance on a return, squeezed (after a show\'s own exit)', moment: 'return', side: 'arrive', beats: 12 / 7 },
  { name: 'entrance at a phrase', moment: 'phrase', side: 'arrive', beats: 4 },
];
/** The rim as drawn on the walls: their shares lie in 0..1, so its peak on them is at the share nearest the reach. */
function drawnRim(u: Record<string, number[]>): number {
  const r = u.uReach[0], off = Math.max(0, r - 1, -r);
  return u.uEdge[2] * Math.exp(-off * off * u.uEdge[1]);
}
for (const bpm of BPMS) {
  for (const m of MOVES) {
    for (const stalled of [true, false]) {
    test('Shaderlamp, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0' + (stalled ? ' and a stall' : ', no stall') + '): finite, bounded, even, ends at home', function () {
      const s = lamp(), ref = lamp();
      const spb = 60 / bpm;
      let beat = 16, step = 0, last = -Infinity, unwrapped = 0, prevAng = NaN, dark = 0, fromRest = 0, toRest = 0;
      let prev: Record<string, number[]> | null = null;
      // an exit starts from the show simply playing (ten frames of it first); an entrance starts unseen, at arrive 0
      const START = m.side === 'exit' ? 10 : 0;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      const stall = stalled ? START + Math.floor(frames / 3) : -1;
      for (let i = 0; i <= START + frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and (stalled) a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === stall ? 0.4 : 1 / 60;
        beat += dt / spb;
        if (i >= START) step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        const change: Partial<Frame> = i < START || done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        s.update(at(bpm, beat, dt, change));
        ref.update(at(bpm, beat, dt, {}));
        const u = ownUniforms(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const [edge, rimK, rim] = u.uEdge, reach = u.uReach[0], ember = u.uEmber[0];
        if (u.uMove[0] > 0) {
          assert.ok(edge >= 0.125 - 1e-9 && edge <= 0.75 + 1e-9 && rimK > 0, 'edge ' + u.uEdge);
          assert.ok(reach >= -edge - 1e-9 && reach <= 1 + edge + 1e-9, 'reach ' + reach);
          assert.ok(rim >= 0 && rim <= 1, 'rim ' + rim);
          if (reach < 0.5) dark++;
          // even: a wall's light is 1 - smoothstep over two edges of the reach (its slope at most 1.5 / (2 edge)),
          // and the rim (half width 1 / sqrt(rimK), its full width at half height 1.665 times that) slides. An exit's
          // first frame is measured from rest, where the reach is past every wall (1 + edge lights them all).
          if (prev && i !== stall) {
            const d = Math.abs(reach - (prev.uMove[0] > 0 ? prev.uReach[0] : 1 + edge));
            assert.ok(1.5 * d / (2 * edge) <= 0.25, 'a wall\'s light jumped by ' + (1.5 * d / (2 * edge)).toFixed(3) + ' at frame ' + i);
            assert.ok(d < 1.665 / Math.sqrt(rimK), 'the rim jumped by ' + d.toFixed(3) + ' (its width ' + (1.665 / Math.sqrt(rimK)).toFixed(3) + ')');
            if (prev.uMove[0] === 0) {
              fromRest++;
              assert.ok(drawnRim(u) < 0.05, 'the rim came in at ' + drawnRim(u).toFixed(3) + ' on a wall');
            }
          }
        } else {
          assert.deepEqual([reach, u.uEdge, ember], [1, [0, 0, 0], 1], 'at rest, frame ' + i);
          // an entrance ends at rest without a jump: its last frame had every wall lit, and no rim on any wall
          if (prev && prev.uMove[0] > 0 && m.side === 'arrive' && i !== stall) {
            toRest++;
            const pe = prev.uEdge[0], d = 1.5 * Math.abs(1 + pe - prev.uReach[0]) / (2 * pe);
            assert.ok(d <= 0.25, 'the entrance ended with a wall\'s light jumping by ' + d.toFixed(3) + ' at frame ' + i);
            assert.ok(drawnRim(prev) < 0.05, 'the entrance ended with a rim of ' + drawnRim(prev).toFixed(3) + ' on a wall');
          }
        }
        // the logo stays the lamp: dimmed at most to 60% at the end of an exit
        assert.ok(ember >= 0.6 - 1e-9 && ember <= 1, 'ember ' + ember);
        // the camera's drawn place round the torus never steps back (a drop's lunge only ever adds speed)
        const ang = angle(s);
        if (Number.isFinite(prevAng)) { let da = ang - prevAng; da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2; unwrapped += da; }
        prevAng = ang;
        assert.ok(unwrapped >= last - 1e-9, 'the camera went back at frame ' + i);
        last = unwrapped;
        if (i < START || done) assert.deepEqual(u, ownUniforms(ref), 'at home, frame ' + i);
        prev = u;
      }
      assert.ok(dark > 0, 'the move showed at all');
      // the checks at the two ends ran: an exit left rest once; an entrance came to rest once (unless the stall
      // carried it there)
      if (m.side === 'exit') assert.equal(fromRest, 1, 'the exit left rest');
      else if (!stalled) assert.equal(toRest, 1, 'the entrance came to rest');
    });
    }
  }
}

// ---- Its story: a light inside something alive ----

/** The story `beat` beats into a chapter of `len` beats. */
function story(chapter: Chapter, beat: number, len: number, over: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter: chapter, p: Math.min(1, beat / len), beatsIn: beat, beatsLeft: Math.max(0, len - beat),
    drops: chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0 }, over);
}
const INTENSITY: Record<Chapter, number> = { intro: 0.7, groove: 1, breakdown: 0.12, build: 0.4, drop: 1, peak: 1, outro: 0.7 };
/** A frame of the story at `beat` beats of the music, with the sound that chapter has. */
function told(bpm: number, beat: number, travel: number, dt: number, st: Story, change: Partial<Frame> = {}): Frame {
  const a = clock(bpm, beat, dt);
  a.intensity = INTENSITY[st.chapter];
  if (st.chapter === 'breakdown') { a.kick = 0; a.onKick = false; a.bass = 0.1; }
  return Object.assign({ audio: a, t: beat * 60 / bpm, beats: beat, travel: travel, dt: dt, colors: colors(), variant: Math.floor(beat / 16), story: st }, AT_REST, change);
}

/**
 * The walls of the scene's shader in numbers: map() and what it calls. The last test holds the shader's text to
 * this copy: whoever changes map() there changes it here.
 */
const WALLS = `
vec3 tri(in vec3 x) { return abs(x - floor(x) - .5); }
float distort(vec3 p) {
vec3 t = tri(p + uFlow), s = t * t;
return dot(t * (2. - s * (1. / 6. - s / 120.)), vec3(.666));
}
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
float segment(vec3 p, vec3 a, vec3 b) {
  vec3 v = b - a, w = p - a;
  return length(w - v * clamp(dot(w, v) / max(dot(v, v), 1e-8), 0.0, 1.0));
}
// The folds of soft flesh: broad swellings, and cords of muscle that run over them
float folds(vec3 q) {
  vec3 a = q * 1.7 + vec3(0.0, uFlow * TAU, 0.0);
  float g = dot(sin(a), cos(a.zxy));
  vec3 b = q * 4.3 + g;
  float h = dot(sin(b), cos(b.yzx));
  return g * 0.45 + (1.0 - sqrt(h * h + 0.03)) * 0.4;
}
// The vessels that leave the tube: one in every seventh of the ring, each its own way out (its direction from the
// tube's middle, its width). Above 0 inside one
const float VESSELS = 7.0;
const vec3 VESSEL[7] = vec3[7](@TABLE@);
float vessels(vec3 q) {
  float rho = length(q.xz), a = atan(q.z, q.x + 1e-6) * (VESSELS / TAU), id = floor(a), x = (a - id - 0.5) * (TAU / VESSELS);
  vec3 v = VESSEL[int(mod(id, VESSELS))];
  vec2 p = vec2(rho - 1.0, q.y);
  float out_ = dot(p, v.xy), off = p.y * v.x - p.x * v.y, z = rho * x * (1.0 - x * x / 6.0);
  return min(min(v.z * uMore.y - length(vec2(z, off)), out_), uBody.x + 1.3 - out_);
}
vec3 warped(vec3 q) { return q + distort(q * distort(q)) * uBody.z * (1.0 - uBody.y); }
// The valve: three leaves across the eye's way to the lamp, as in a heart. x: how far it is (above 0 in the open), y: how
// thick it is here (thin where two leaves meet: there the lamp shines through), z: how far in from its open edge
vec3 valve(vec3 p) {
  vec3 r = p - uCamPos, v = normalize(uLogoPos - uCamPos), c = r - v * dot(r, v);
  vec2 q = vec2(dot(c, uLogoRot[0]), dot(c, uLogoRot[1]));
  q += 0.045 * sin(q.yx * 6.0 + vec2(uFlow * TAU, 1.0)) + 0.012 * sin(q.yx * 19.0 + 2.0);          
  float a = q.y, b = 0.866 * q.x - 0.5 * q.y, e = -0.866 * q.x - 0.5 * q.y, wide = max(uValve.y, 0.0), k = 0.05 + 0.9 * wide;
  float hi = max(a, max(b, e)), seam = (2.0 * hi + min(a, min(b, e))) * 0.577;                      
  float in_ = smax(smax(a, b, k), e, k) - uValve.y;                                                 
  float plump = 1.0 - exp(-seam * 9.0), thick = uValve.z * (0.25 + 0.75 * plump) * (0.3 + 0.7 * smoothstep(0.0, 0.16, in_));
  float at = uValve.x - uValve.w * plump + 0.35 * wide * smoothstep(0.0, 0.6, hi);                  
  return vec3(max(abs(dot(r, v) - at) - thick, -in_) * 0.7, thick, in_);
}
// How far the walls are: above 0 in the open
float map(vec3 p) {
  vec3 q = p; q.z += .2;
  vec3 w = q;
  float d = uBody.x;
  if (uBody.y < 0.999) { w = warped(q); d += distort(w) * .05 * (1.0 - uBody.y); }
  if (uBody.y > 0.001) d -= folds(q) * uBody.w * uBody.y;
  float dl = (length(p - uLogoPos) - uSwell.y) * 3.0;
  d += uSwell.x * exp(-dl * dl);
  float dw = (length(p - uCamPos) - uWave.y) * 2.6;
  d -= uWave.x * exp(-dw * dw);
  d -= length(vec2(sqrt(dot(w.xz, w.xz) + 0.01) - 1.0, w.y));
  if (uMore.y > 0.01 && d < 0.6) d = smax(d, vessels(q), 0.34 * min(uMore.y, 1.0));
  // the tissue parts round the lamp, and round the eye's way to it (which widens to the logo's width)
  vec3 bar = uLogoRot[0] * uLogoScale * 0.8;
  float room = uLogoScale * 0.42 - segment(p, uLogoPos - bar, uLogoPos + bar);
  vec3 v = uLogoPos - uCamPos, r = p - uCamPos;
  float h = clamp(dot(r, v) / max(dot(v, v), 1e-8), 0.0, 1.0);
  r -= v * h;
  r -= uLogoRot[0] * dot(r, uLogoRot[0]) * (1.0 - uSwell.z / (uSwell.z + uLogoScale * h));
  d = smax(d, max(uSwell.z - length(r), room), 0.26);
  return uValve.z > 0.0 ? -smax(-d, -valve(p).x, 0.12) : d;
}`;
type P3 = [number, number, number];
function walls(s: Shaderlamp, valve = true): (x: number, y: number, z: number) => number {
  const u = s.material.uniforms, flow = u.uFlow.value as number, B = u.uBody.value, S = u.uSwell.value, W = u.uWave.value, L = u.uLogoPos.value, C = u.uCamPos.value;
  const R = (u.uLogoRot.value as THREE.Matrix3).elements, size = u.uLogoScale.value as number, b = size * 0.8;
  const g = function (x: number): number { const a = x + flow, t = Math.abs(a - Math.floor(a) - 0.5); return t + Math.sin(t); };
  const distort = function (x: number, y: number, z: number): number { return (g(x) + g(y) + g(z)) * 0.666; };
  const segment = function (x: number, y: number, z: number, a: P3, e: P3): number {
    const vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2], wx = x - a[0], wy = y - a[1], wz = z - a[2];
    const k = Math.min(1, Math.max(0, (wx * vx + wy * vy + wz * vz) / Math.max(vx * vx + vy * vy + vz * vz, 1e-8)));
    return Math.hypot(wx - vx * k, wy - vy * k, wz - vz * k);
  };
  const folds = function (x: number, y: number, z: number): number {
    const ax = x * 1.7, ay = y * 1.7 + flow * 6.28318531, az = z * 1.7;
    const q = Math.sin(ax) * Math.cos(az) + Math.sin(ay) * Math.cos(ax) + Math.sin(az) * Math.cos(ay);
    const bx = x * 4.3 + q, by = y * 4.3 + q, bz = z * 4.3 + q;
    const h = Math.sin(bx) * Math.cos(by) + Math.sin(by) * Math.cos(bz) + Math.sin(bz) * Math.cos(bx);
    return q * 0.45 + (1 - Math.sqrt(h * h + 0.03)) * 0.4;
  };
  const M = u.uMore.value, TAU = 6.28318531;
  const smax = function (a: number, c: number, k: number): number { const h = Math.max(k - Math.abs(a - c), 0) / k; return Math.max(a, c) + h * h * k * 0.25; };
  const vessels = function (x: number, y: number, z: number): number {
    const rho = Math.hypot(x, z), a = Math.atan2(z, x + 1e-6) / TAU * 7, id = Math.floor(a);
    const n = ((id % 7) + 7) % 7, th = 0.9 * Math.sin(n * 1.9 + 0.6) + 0.5, q = rho * Math.sin((a - id - 0.5) / 7 * TAU);
    const out = (rho - 1) * Math.cos(th) + y * Math.sin(th), off = y * Math.cos(th) - (rho - 1) * Math.sin(th);
    return Math.min((0.17 + 0.05 * Math.sin(n * 2.7)) * M.y - Math.hypot(q, off), out, B.x + 1.3 - out);
  };
  const vx = L.x - C.x, vy = L.y - C.y, vz = L.z - C.z, vv = Math.max(vx * vx + vy * vy + vz * vz, 1e-8);
  const e0: P3 = [L.x - R[0] * b, L.y - R[1] * b, L.z - R[2] * b], e1: P3 = [L.x + R[0] * b, L.y + R[1] * b, L.z + R[2] * b];
  return function (x, y, z) {
    const qz = z + 0.2;
    let wx = x, wy = y, wz = qz, d = B.x;
    if (B.y < 0.999) {
      const i = distort(x, y, qz), k = distort(x * i, y * i, qz * i) * B.z * (1 - B.y);
      wx += k; wy += k; wz += k;
      d += distort(wx, wy, wz) * 0.05 * (1 - B.y);
    }
    if (B.y > 0.001) d -= folds(x, y, qz) * B.w * B.y;
    const dl = (Math.hypot(x - L.x, y - L.y, z - L.z) - S.y) * 3;
    const dw = (Math.hypot(x - C.x, y - C.y, z - C.z) - W.y) * 2.6;
    d += S.x * Math.exp(-dl * dl) - W.x * Math.exp(-dw * dw) - Math.hypot(Math.sqrt(wx * wx + wz * wz + 0.01) - 1, wy);
    if (M.y > 0.01 && d < 0.6) d = smax(d, vessels(x, y, qz), 0.34 * Math.min(M.y, 1));
    const px = x - C.x, py = y - C.y, pz = z - C.z, h = Math.min(1, Math.max(0, (px * vx + py * vy + pz * vz) / vv));
    const rx = px - vx * h, ry = py - vy * h, rz = pz - vz * h, k = (rx * R[0] + ry * R[1] + rz * R[2]) * (1 - S.z / (S.z + size * h));
    const o = Math.max(S.z - Math.hypot(rx - R[0] * k, ry - R[1] * k, rz - R[2] * k), size * 0.42 - segment(x, y, z, e0, e1));
    const wall = smax(d, o, 0.26), A = u.uValve.value;
    if (!valve || !(A.z > 0)) return wall;
    // the valve's three leaves
    const l = Math.sqrt(vv), al = (px * vx + py * vy + pz * vz) / l, cx = px - vx / l * al, cy = py - vy / l * al, cz = pz - vz / l * al;
    const sx = cx * R[0] + cy * R[1] + cz * R[2], sy = cx * R[3] + cy * R[4] + cz * R[5];
    const qx = sx + 0.045 * Math.sin(sy * 6 + flow * TAU) + 0.012 * Math.sin(sy * 19 + 2), qy = sy + 0.045 * Math.sin(sx * 6 + 1) + 0.012 * Math.sin(sx * 19 + 2);
    const a = qy, b2 = 0.866 * qx - 0.5 * qy, e2 = -0.866 * qx - 0.5 * qy, wide = Math.max(A.y, 0), k2 = 0.05 + 0.9 * wide;
    const hi = Math.max(a, b2, e2), into = smax(smax(a, b2, k2), e2, k2) - A.y, plump = 1 - Math.exp(-(2 * hi + Math.min(a, b2, e2)) * 0.577 * 9);
    const ss = function (lo: number, up: number, z: number): number { const f = Math.min(1, Math.max(0, (z - lo) / (up - lo))); return f * f * (3 - 2 * f); };
    const thick = A.z * (0.25 + 0.75 * plump) * (0.3 + 0.7 * ss(0, 0.16, into)), at = A.x - A.w * plump + 0.35 * wide * ss(0, 0.6, hi);
    return -smax(-wall, -Math.max(Math.abs(al - at) - thick, -into) * 0.7, 0.12);
  };
}
/** How far the eye is from a wall or the valve, and whether anything but the valve stands between it and any part of the lamp. */
function sight(s: Shaderlamp): { clear: number; hidden: boolean } {
  const map = walls(s, false), u = s.material.uniforms, C = u.uCamPos.value, L = u.uLogoPos.value, R = (u.uLogoRot.value as THREE.Matrix3).elements, size = u.uLogoScale.value as number;
  let hidden = false;
  for (const k of [-1, -0.5, 0, 0.5, 1]) {
    const v = [L.x + R[0] * size * k - C.x, L.y + R[1] * size * k - C.y, L.z + R[2] * size * k - C.z], l = Math.hypot(v[0], v[1], v[2]);
    for (let t = 0.02, n = 0; t < l && n < 160 && !hidden; n++) {
      const m = map(C.x + v[0] / l * t, C.y + v[1] / l * t, C.z + v[2] / l * t);
      if (m < 0.002) hidden = true;
      t += m * 0.8;
    }
  }
  return { clear: walls(s)(C.x, C.y, C.z), hidden: hidden };
}

for (const from of CHAPTERS) {
  test('Shaderlamp: any chapter can follow the ' + from + ', no jump, the eye clear of the walls, the lamp in sight', function () {
    const s = lamp();
    for (const to of CHAPTERS) {
      for (const at of [0, 21.4]) { // from its beginning, and cued into its middle
        s.enter();
        const bpm = 136, spb = 60 / bpm;
        let beat = 40.37, travel = 40, prev: number[] | null = null;
        const step = function (st: Story): void {
          beat += 1 / 60 / spb; travel += 1 / 60 / spb * Math.min(1, 0.12 + 0.9 * INTENSITY[st.chapter]);
          s.update(told(bpm, beat, travel, 1 / 60, st, { variant: 2 }));
          const u = s.material.uniforms, c = u.uCamPos.value, l = u.uLogoPos.value, m = (u.uCamRot.value as THREE.Matrix3).elements;
          assert.deepEqual(finiteUniforms(s.material), []);
          // where the eye is, where it looks, where the lamp is, how wide and how soft the tube is: never a jump
          const now = [c.x, c.y, c.z, l.x, l.y, l.z, m[0], m[4], m[8], u.uBody.value.x, u.uBody.value.y, u.uFocal.value];
          if (prev) for (let i = 0; i < now.length; i++) assert.ok(Math.abs(now[i] - prev[i]) < 0.2, from + ' to ' + to + ': number ' + i + ' jumped by ' + (now[i] - prev[i]).toFixed(3));
          prev = now;
        };
        for (let i = 0; i < 240; i++) step(story(from, 12 + i / 60 / spb, 32));
        for (let i = 0; i < 420; i++) {
          step(story(to, at + i / 60 / spb, 32, { entered: i === 0, from: from }));
          if (i % 12 === 0) {
            const e = sight(s);
            assert.ok(e.clear > 0.07, from + ' to ' + to + ', frame ' + i + ': the eye is ' + e.clear.toFixed(3) + ' from a wall');
            assert.ok(!e.hidden, from + ' to ' + to + ', frame ' + i + ': a wall hides the lamp');
          }
        }
      }
    }
  });
}

for (const ch of CHAPTERS) {
  test('Shaderlamp: the ' + ch + ' can be held for four minutes: in bounds, in sight, and never still', function () {
    const s = lamp(), bpm = 136, spb = 60 / bpm, seen = new Set<string>();
    const N = 240 * 6;
    for (let i = 0; i < N; i++) { // two looks a second, three frames in a row each
      const beat = 16 + Math.floor(i / 3) * 0.5 / spb + (i % 3) / 60 / spb;
      s.update(told(bpm, beat, beat, i % 3 === 0 ? 0.1 : 1 / 60, story(ch, beat - 16, 32)));
      assert.deepEqual(finiteUniforms(s.material), []);
      if (i % 60 === 0) {
        const e = sight(s);
        assert.ok(e.clear > 0.07 && !e.hidden, 'beat ' + beat.toFixed(1) + ': clear ' + e.clear.toFixed(3) + (e.hidden ? ', the lamp hidden' : ''));
      }
      seen.add(JSON.stringify((s.material.uniforms.uCamPos.value as THREE.Vector3).toArray()));
    }
    assert.ok(seen.size > N * 0.99, 'the eye moves all the time');
  });
}

test('Shaderlamp: something moves on every kick in every chapter that has one, on the music\'s beat', function () {
  for (const ch of ['intro', 'groove', 'drop', 'peak', 'outro'] as Chapter[]) for (const p of [0, 0.5, 1]) {
    const s = lamp();
    let high = 0;
    for (let i = 0; i < 200; i++) {
      const beat = 32 + i / 60 * 136 / 60;
      s.update(told(136, beat, beat, 1 / 60, story(ch, 32 * p + 0.01, 32)));
      const u = s.material.uniforms, ph = beat - Math.floor(beat);
      assert.ok(Math.abs(u.uSwell.value.y - (0.15 + 1.7 * ph)) < 1e-6, 'the swelling starts at the lamp on the beat');
      high = Math.max(high, u.uSwell.value.x);
      assert.ok(u.uVein.value.y > 0.1, ch + ' at ' + p + ': a kick sends light into the veins (' + u.uVein.value.y.toFixed(2) + ')');
    }
    assert.ok(high > 0.015, ch + ' at ' + p + ': the walls swell (' + high.toFixed(3) + ')');
  }
});

test('Shaderlamp: the logo is small through the story, giant at the drop; the outro is never dark', function () {
  const o = {} as ReturnType<typeof poseOf>;
  for (let phrase = 0; phrase < 12; phrase++) for (let b = 0; b <= 256; b += 1.7) {
    for (const ch of ['intro', 'groove', 'breakdown', 'build'] as Chapter[]) assert.ok(poseOf(story(ch, b, 64), phrase, o).size <= 0.35, ch + ' ' + o.size);
    if (b < 16) assert.ok(poseOf(story('drop', b, 16), phrase, o).size >= 0.7, 'drop ' + o.size);
    poseOf(story('outro', b, 64), phrase, o);
    assert.ok(o.lamp >= 0.55 && o.awake >= 0.5 && o.size >= 0.15, 'outro at beat ' + b);
  }
});

test('Shaderlamp: the great swallow starts on the phrase line, also after a drop that is not on the old one', function () {
  for (const [ch, every] of [['groove', 16], ['peak', 16], ['build', 4]] as Array<[Chapter, number]>) {
    const s = lamp();
    for (let i = 0; i < 400; i++) { // the music's phrase starts at its beat 37 (a drop there): beatIndex counts from it, beatPos does not
      const beat = 37.001 + i / 26, st = story(ch, 20, 32), f = told(136, beat, beat, 1 / 60, st);
      f.audio.beatIndex = Math.floor(beat) - 37;
      s.update(f);
      const x = (beat - 37) % every, w = s.material.uniforms.uWave.value;
      if (x < 0.05 || x > 4) assert.ok(w.x < 0.01, ch + ' at ' + x.toFixed(2) + ' beats of ' + every + ': ' + w.x);
      if (x > 1.8 && x < 2.2) assert.ok(w.x > 0.03 && w.y > 1.2 && w.y < 2, ch + ': half way in the middle');
    }
  }
});

test('Shaderlamp: the light that runs out along the strings keeps to the music\'s bars, and neither jumps nor runs back when they are counted anew', function () {
  // where that light stands, in bars, by the clock its own line in the shader reads
  const line = /float bead = [^\n]* - (u\w+)(?: \* (\d+)\.0)?\)\), 16\.0\);/.exec(new Shaderlamp().material.fragmentShader);
  assert.ok(line, 'the light on the strings is found in the shader');
  const bpm = 136, per = bpm / 3600, turn = function (x: number): number { return x - Math.round(x); };
  /** `beats` of a breakdown the scene comes into at beat `from`; `count` is the music's count of its beats. */
  const run = function (from: number, beats: number, count: (beat: number) => number, look: (beat: number, off: number, step: number) => void): void {
    const s = lamp();
    let was = NaN;
    for (let beat = from; beat < from + beats; beat += per) {
      const f = told(bpm, beat, beat, 1 / 60, story('breakdown', beat - from, 128), { variant: 1 });
      f.audio.beatIndex = Math.floor(count(beat));
      s.update(f);
      const at = (s.material.uniforms[line![1]].value as number) * Number(line![2] || 1);
      look(beat, turn(at - count(beat) / 4), turn(at - was));
      was = at;
    }
  };
  // whenever the scene comes in, and wherever the last drop put the first beat of the bar
  for (const from of [40.02, 41.3, 42.6, 43.9]) for (const origin of [0, 37, 38]) run(from, 24, (b) => b - origin, function (beat, off) {
    assert.ok(Math.abs(off) < 1e-6, 'in at beat ' + from + ', bars from beat ' + origin + ': at beat ' + beat.toFixed(2) + ' it is ' + off.toFixed(3) + ' of a bar off');
  });
  // the beats are counted anew, by one, two or three of them: two bars later it is on the bar again
  for (const by of [1, 2, 3]) run(40.02, 24, (b) => b < 50 ? b : b + by, function (beat, off, step) {
    assert.ok(!(step < 0) && !(step > per / 2), 'counted anew by ' + by + ': at beat ' + beat.toFixed(2) + ' it moves by ' + step.toFixed(4) + ' of a bar in a frame');
    if (beat > 58) assert.ok(Math.abs(off) < 0.01, 'counted anew by ' + by + ': at beat ' + beat.toFixed(2) + ' it is ' + off.toFixed(3) + ' of a bar off');
  });
});

// What keeps to the music's bars must not chase its count of the beats while a DJ holds a loop: the count goes back on
// every pass, and what chases it creeps, whips, stands still, or is left between two beats for as long as the loop is held.
const FOLLOWS: Array<[string, number, (s: Shaderlamp) => number]> = [['the light on the strings', 4, (s) => s['bar'].at], ['the light across the logo', 8, (s) => s['swing'].at]];
/** From x to the nearest whole number. */
function past(x: number): number { return x - Math.round(x); }

test('Shaderlamp: in a held loop what keeps to the music\'s bars goes on with the beat, and is on the bars again soon after it', function () {
  const bpm = 136, per = bpm / 3600;
  // the decks count from their chapter's first beat, and the page runs a few frames past a loop's end before it hears of the turn
  for (const where of ['inside a chapter', 'over a chapter\'s first beat', 'up to a chapter\'s first beat']) for (let loop = 1; loop <= 16; loop++) for (const from of [48, 49, 50, 51]) {
    const s = lamp(), end = from + loop * Math.max(3, Math.ceil(12 / loop)), late = where === 'inside a chapter' ? 0 : 2 * per;
    const edge = where === 'inside a chapter' ? 1e9 : where === 'up to a chapter\'s first beat' ? from + loop : from + Math.ceil(loop / 2);
    const place = function (b: number): number { return b < from + late ? b : b < end ? from + late + (b - from - late) % loop : b - end + from + loop; };
    const count = function (b: number): number { const x = place(b); return edge > 1e8 ? x : x < edge ? x - edge + 64 : x - edge; };
    const home = end + (late ? loop : 0) + 0.5, was = [NaN, NaN];
    for (let beat = 40.02; beat < home + 12; beat += per) {
      const f = told(bpm, beat, beat, 1 / 60, story('breakdown', beat - 40, 128), { variant: 1 });
      f.audio.beatIndex = Math.floor(beat) + Math.round(count(beat) - beat); // (whole beats back: the phase runs on)
      s.update(f);
      FOLLOWS.forEach(function ([what, round, at], i) {
        const x = at(s), pace = past(x - was[i]) * round / per;
        was[i] = x;
        const say = function (t: string): string { return what + ', a loop of ' + loop + ' ' + where + ', from beat ' + (from % 4) + ' of the bar: ' + (beat < end ? (beat - from).toFixed(2) + ' beats into it' : (beat - end).toFixed(2) + ' beats after it') + ' ' + t; };
        if (beat < from) return;
        assert.ok(pace > 0.49 && pace < 1.51, say('it goes at ' + pace.toFixed(2) + ' of the music\'s pace'));
        if (beat < end) {
          assert.ok(Math.abs(pace - 1) < 0.02, say('it goes at ' + pace.toFixed(2) + ' of the music\'s pace'));
          assert.ok(Math.abs(past(x * round - beat)) < 0.02, say('it is ' + past(x * round - beat).toFixed(2) + ' of a beat off the beat'));
        } else if (beat > home + 1.2 * round) assert.ok(Math.abs(past(x - count(beat) / round)) < 0.01, say('it is ' + (past(x - count(beat) / round) * round).toFixed(2) + ' beats off the bars'));
      });
    }
  }
});

test('Shaderlamp: a loop that begins while a light is still on its way to the bars leaves it on the beat', function () {
  const bpm = 136, per = bpm / 3600;
  for (const by of [1, 3, 5, 6]) for (const gone of [0.6, 1.3, 2.2]) for (const loop of [1, 2, 3, 5]) {
    const s = lamp(), from = 48 + gone;
    for (let beat = 40.02; beat < from + 12; beat += per) { // counted anew by `by` at beat 48, looped from a little later on
      const f = told(bpm, beat, beat, 1 / 60, story('breakdown', beat - 40, 128), { variant: 1 }), n = beat < from ? beat : from + (beat - from) % loop;
      f.audio.beatIndex = Math.floor(beat) + Math.round(n - beat) + (beat < 48 ? 0 : by);
      s.update(f);
      if (beat > from + loop + 2.5) for (const [what, round, at] of FOLLOWS) {
        const off = past(at(s) * round - beat);
        assert.ok(Math.abs(off) < 0.02, what + ', counted anew by ' + by + ', a loop of ' + loop + ' from ' + gone + ' beats later: ' + (beat - from).toFixed(1) + ' beats into it, it is ' + off.toFixed(2) + ' of a beat off the beat');
      }
    }
  }
});

test('Shaderlamp: a frame that takes long is no new count: what keeps to the bars is on them on the next one', function () {
  const bpm = 136, s = lamp();
  let beat = 40.02;
  for (let i = 0; i < 400; i++) {
    const dt = i === 200 || i === 230 ? 0.4 : 1 / 60; // (the page hands on up to half a second)
    beat += dt * bpm / 60;
    s.update(told(bpm, beat, beat, dt, story('breakdown', beat - 40, 128), { variant: 1 }));
    for (const [what, round, at] of FOLLOWS) assert.ok(Math.abs(past(at(s) - beat / round)) < 1e-6, what + ', frame ' + i + ': ' + (past(at(s) - beat / round) * round).toFixed(2) + ' beats off');
  }
});

test('Shaderlamp: on the decks, in a loop held in the breakdown or on the last beats before the drop, the lights go on with the beat, and to the bars after it', function () {
  const br = MAP.chapters.find((c) => c.chapter === 'breakdown')!, drop = MAP.chapters.find((c) => c.chapter === 'drop')!.fromBeat;
  for (const loop of [0.5, 1, 2, 3, 4]) for (const from of [br.fromBeat + 9, drop - loop]) {
    const rig = new Rig(), deck = new Cdj(1), s = lamp(), was = [NaN, NaN], name = 'a loop of ' + loop + ' from the track\'s beat ' + from + ': ';
    rig.send({ t: 'track', deck: 1, analysis: named('A') });
    deck.ms = ms(from - 14); deck.playing = deck.onAir = true;
    rig.cdjs.push(deck);
    let held = -1, turns = 0, count = NaN;
    rig.each = function () {
      const a = rig.a, by = a.dt * a.bpm / 60;
      s.update(Object.assign({ audio: a, t: rig.t, beats: a.beatPos, travel: a.beatPos, dt: a.dt, colors: colors(), variant: 1, story: rig.director.cur.clock.story }, AT_REST));
      if (a.beatIndex + a.beatPhase < count - 0.5) turns++;
      count = a.beatIndex + a.beatPhase;
      FOLLOWS.forEach(function ([what, round, at], i) {
        const x = at(s), pace = past(x - was[i]) * round / by, off = past(x * round - a.beatPhase);
        was[i] = x;
        if (held >= 0) assert.ok(pace > 0.49 && pace < 1.51, name + what + ' goes at ' + pace.toFixed(2) + ' of the music\'s pace, ' + held.toFixed(1) + ' beats into it');
        // (in a roll of half a beat the page's own beat hurries and lingers, more than a light may)
        if (held > 0.2 && loop >= 1) assert.ok(Math.abs(off) < 0.05, name + what + ' is ' + off.toFixed(2) + ' of a beat off the beat, ' + held.toFixed(1) + ' beats into it');
      });
      if (held >= 0) held += by;
    };
    while (deck.ms < ms(from) + 5) rig.step();
    deck.loop = [ms(from), ms(from + loop)];
    held = 0; turns = 0;
    rig.run(12 * BEAT / 1000);
    assert.ok(turns >= 2, name + 'the page heard it go back ' + turns + ' times');
    deck.loop = null; held = -1;
    rig.run((2 * loop + 0.5 + 1.2 * 8) * BEAT / 1000);
    for (const [what, round, at] of FOLLOWS) assert.ok(Math.abs(past(at(s) - count / round)) < 0.01, name + 'let go, ' + what + ' is still ' + (past(at(s) - count / round) * round).toFixed(2) + ' beats off the bars');
  }
});

test('Shaderlamp: no heartbeat is cut off: in a build the walls let go no faster than a stroke does', function () {
  for (const bpm of [128, 136, 174]) for (const p of [0.2, 0.5, 0.7, 0.8, 0.9, 1]) { // held there, as a build that waits for its drop
    const s = lamp(), per = bpm / 3600;
    let was = NaN, most = 0, least = 0, at = 0;
    for (let i = 0; i < 700; i++) {
      const beat = 40.02 + i * per;
      s.update(told(bpm, beat, beat, 1 / 60, story('build', 32 * p, 32, { toDrop: 4 }), { variant: 1 }));
      const x = s.material.uniforms.uBody.value.x as number;
      if (i > 400) { least = Math.min(least, x - was); if (x - was > most) { most = x - was; at = beat % 4; } }
      was = x;
    }
    // (a stroke is at most 0.13 high and lets go by at most 3.7 times its height a beat)
    assert.ok(most < 0.5 * per, bpm + ' BPM, ' + p + ' of the way up: on beat ' + at.toFixed(2) + ' of the bar the walls let go by ' + most.toFixed(3) + ' in one frame');
    if (p > 0.4) assert.ok(least < -0.03, 'and they do beat: ' + least.toFixed(3));
  }
});

// A breakdown can run two minutes, a peak longer: its end is a place its beginning was not, and it goes there steadily.
test('Shaderlamp: every chapter that can last goes somewhere with its progress', function () {
  const goes: Array<[Chapter, Array<[keyof ReturnType<typeof poseOf>, number]>]> = [ // what moves, and by how much at least
    ['groove', [['awake', 0.6], ['vein', 0.06], ['sides', 0.4]]],
    ['breakdown', [['camH', 0.8], ['camR', 0.4], ['fill', 2.5], ['cords', 0.7], ['size', 0.08]]],
    ['peak', [['sides', 0.7], ['pace', 0.8], ['vein', 0.12]]],
    ['outro', [['lampA', 0.3], ['size', 0.07]]],
  ];
  for (const [ch, list] of goes) for (const drops of [0, 1, 2]) for (const [key, least] of list) {
    // at the same beat of the slow sways, so that only the progress is seen
    const at = [0, 0.25, 0.5, 0.75, 1].map(function (p) { return poseOf(story(ch, 240, 480, { p: p, drops: drops }), 0, {} as ReturnType<typeof poseOf>)[key]; });
    const way = Math.sign(at[4] - at[0]);
    assert.ok(Math.abs(at[4] - at[0]) >= least, ch + ': ' + key + ' goes from ' + at[0].toFixed(2) + ' to ' + at[4].toFixed(2));
    for (let i = 1; i < 5; i++) assert.ok((at[i] - at[i - 1]) * way >= least * 0.1, ch + ': ' + key + ' stands still between ' + (i - 1) / 4 + ' and ' + i / 4);
  }
});

test('Shaderlamp: at the drop and after it no letter leaves the frame, whatever the kick and the sway do', function () {
  for (const [ch, len] of [['drop', 16], ['peak', 128]] as Array<[Chapter, number]>) for (const t0 of [0, 97, 311]) {
    const s = lamp();
    let most = 0;
    for (let i = 0; i < len / 136 * 3600; i++) {
      const beat = 32 + i / 3600 * 136, f = told(136, beat, beat, 1 / 60, story(ch, beat - 32, len));
      f.t = t0 + i / 60;
      s.update(f);
      const u = s.material.uniforms, C = u.uCamPos.value, L = u.uLogoPos.value, k = u.uLogoScale.value as number;
      const R = (u.uLogoRot.value as THREE.Matrix3).elements, M = (u.uCamRot.value as THREE.Matrix3).elements;
      for (const x of [-1, 1]) for (const y of [-0.2, 0.2]) { // the ends of the A and the X, on the face
        const v = [0, 1, 2].map((a) => [L.x, L.y, L.z][a] + (R[a] * x + R[3 + a] * y + R[6 + a] * 0.08) * k - [C.x, C.y, C.z][a]);
        const at = (a: number): number => v[0] * M[a] + v[1] * M[a + 1] + v[2] * M[a + 2];
        most = Math.max(most, Math.abs(at(0) / -at(6)) * (u.uFocal.value as number) / (1920 / 1080), Math.abs(at(3) / -at(6)) * (u.uFocal.value as number));
      }
    }
    assert.ok(most < 0.985, ch + ' from second ' + t0 + ': a letter reaches ' + most.toFixed(3) + ' of the way to the edge');
    if (ch === 'drop') assert.ok(most > 0.8, 'and the logo is about as wide as the screen: ' + most.toFixed(3));
  }
});

test('Shaderlamp: the breath is held in the last beat before a drop that is known, and only there', function () {
  const light = function (st: Story): number {
    const s = lamp();
    for (let i = 0; i < 30; i++) s.update(told(136, 60 + i / 30, 60, 1 / 60, st));
    return s.material.uniforms.uLight.value.x as number;
  };
  const open = light(story('build', 31.9, 32));
  assert.ok(open > 0.15, 'from the microphone, with no drop known, a build never goes dark');
  assert.ok(light(story('build', 24, 32, { toDrop: 8 })) > 0.15, 'eight beats before it the walls are lit');
  assert.ok(light(story('build', 31.9, 32, { toDrop: 0.1 })) < open * 0.2, 'the walls are dark just before it');
});

// A value on its way from one chapter to another stays between where it was and where it goes, however the music
// jumps: a DJ who loops the end of a build, a build of two beats after an outro, every chapter after every other.
test('Shaderlamp: on the way from one state to the next, no number leaves the range of its two ends', function () {
  const bpm = 136, per = bpm / 60 / 60;
  const ways: Array<[string, Array<[Chapter, number, number]>]> = [['the last two beats of a build, looped eight times', []], ['a build of two beats after an outro', [['outro', 40, 60], ['build', 0, 2], ['drop', 0, 16], ['peak', 0, 60]]]];
  for (let i = 0; i < 8; i++) ways[0][1].push(['build', 30, 32]);
  ways[0][1].push(['drop', 0, 16]);
  for (const a of CHAPTERS) for (const b of CHAPTERS) ways.push([a + ' to ' + b, [[a, 4, 24], [b, 0, 12]]]);
  for (const [name, legs] of ways) {
    const s = lamp(), o = {} as ReturnType<typeof poseOf>, inner = s as unknown as { cur: Record<string, number> };
    let beat = 7.31, was: Record<string, number> | null = null;
    for (const [ch, from, to] of legs) {
      const held = was ? Object.assign({}, was) : null;
      for (let b = from; b < to; b += per) {
        beat += per;
        const st = story(ch, b, Math.max(to, 32), { entered: b === from });
        s.update(told(bpm, beat, beat, 1 / 60, st, { variant: 1 }));
        poseOf(st, 1, o);
        for (const k of Object.keys(o) as Array<keyof typeof o>) {
          const x = inner.cur[k], lo = Math.min(o[k], held ? held[k] : o[k]), hi = Math.max(o[k], held ? held[k] : o[k]);
          assert.ok(x >= lo - 1e-9 && x <= hi + 1e-9, name + ', ' + ch + ' at beat ' + b.toFixed(1) + ': ' + k + ' is ' + x.toFixed(3) + ', outside ' + lo.toFixed(3) + ' to ' + hi.toFixed(3));
        }
      }
      was = Object.assign({}, inner.cur);
    }
  }
});

// Only a drop may hit at once: whatever else the music does between two beats, nothing that is seen steps in one frame.
test('Shaderlamp: a jump out of any chapter, between two beats, steps no light, no wall and no camera in one frame', function () {
  /** What is seen, each with the most it may move in one frame (the kick's own hits are on the beat, and no beat falls here). */
  const seen = function (s: Shaderlamp): Array<[string, number, number]> {
    const u = s.material.uniforms, L = u.uLight.value, V = u.uVein.value, A = u.uAwake.value, B = u.uBody.value, M = u.uMore.value, S = u.uSmall.value;
    return [['his light', L.x, 0.06], ['the lamp', L.y, 0.12], ['the haze', L.w, 0.08], ['the veins', V.x, 0.05], ['the kick\'s light', V.y, 0.15], ['the racing light', V.z, 0.17],
      ['the slow light', A.z, 0.08], ['the drop\'s light', A.w, 0.12], ['the tube', B.x, 0.05], ['the folds', B.w, 0.03], ['the strings', M.x, 0.08], ['the vessels', M.y, 0.08],
      ['the cells', S.y, 0.05], ['the swallow', u.uWave.value.x, 0.02], ['its light', u.uWave.value.z, 0.06], ['the lens', u.uFocal.value, 0.08], ['bloom', s.bloom, 0.05], ['split', s.split!, 0.05]];
  };
  const bpm = 136, per = bpm / 3600, deep: Record<Chapter, [number, number]> = { intro: [30, 32], groove: [33, 64], breakdown: [30, 64], build: [31.7, 32], drop: [0.3, 16], peak: [33, 64], outro: [50, 64] };
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (to === 'drop' || to === from) continue;
    const s = lamp();
    let beat = 37.75 - 300 * per, was: Array<[string, number, number]> | null = null, heard = INTENSITY[from];
    for (let i = 0; i < 305; i++) { // the last frame of `from` is the 300th: late in a beat (the heart is still), in a phrase's second bar
      const [at, len] = deep[from], b = Math.max(0, at - (300 - i) * per), gone = (i - 300) * per;
      const st = i < 300 ? story(from, b, len, from === 'build' ? { toDrop: len - b } : {}) : story(to, 9 + gone, 32, { entered: i === 300, from: from });
      const f = told(bpm, beat, beat, 1 / 60, st, { variant: 2 });
      heard += (1 - Math.exp(-1 / 60 / 1.5)) * (INTENSITY[st.chapter] - heard); // as audio.ts lets it rise and fall
      f.audio.intensity = heard;
      s.update(f);
      beat += per;
      const now = seen(s);
      if (was && i >= 300) now.forEach(function (x, k) { assert.ok(Math.abs(x[1] - was![k][1]) <= x[2], from + ' to ' + to + ', frame ' + (i - 299) + ': ' + x[0] + ' stepped from ' + was![k][1].toFixed(3) + ' to ' + x[1].toFixed(3)); });
      was = now;
    }
  }
});

test('Shaderlamp: a build the microphone hears is at its height where its drop comes; a drop that gets known on the way steps nothing', function () {
  const o = {} as ReturnType<typeof poseOf>, bpm = 136, per = bpm / 3600;
  const known = Object.assign({}, poseOf(story('build', 32, 32, { toDrop: 0 }), 0, {} as typeof o));
  poseOf(story('build', 9, 13.4), 0, o); // the progress stands at 0.67, no end known
  assert.ok(o.race > known.race * 0.9 && o.tube < known.tube + 0.12, 'race ' + o.race.toFixed(2) + ', tube ' + o.tube.toFixed(2));
  const s = lamp();
  let beat = 40, was: number[] | null = null;
  for (let i = 0; i < 400; i++, beat += per) {
    const b = 8 + i * per / 4;
    s.update(told(bpm, beat, beat, 1 / 60, story('build', b, 32, i < 200 ? {} : { toDrop: 32 - b }), { variant: 1 }));
    const u = s.material.uniforms, now = [s['cur'].tube, u.uVein.value.z, u.uCamPos.value.y, s['cur'].camR, u.uLight.value.x];
    if (was && i >= 198 && i < 204) now.forEach(function (x, k) { assert.ok(Math.abs(x - was![k]) < 0.05, 'frame ' + i + ': number ' + k + ' stepped by ' + (x - was![k]).toFixed(3)); });
    was = now;
  }
});

test('Shaderlamp: a DJ\'s loop: the drop hits once, the body stays awake, and the end of a build looped comes to no harm', function () {
  const bpm = 136, per = bpm / 3600, s = lamp();
  let beat = 60, hits = 0, was = 1, dark = Infinity;
  const play = function (ch: Chapter, from: number, to: number, len: number): void {
    for (let b = from; b < to; b += per, beat += per) {
      s.update(told(bpm, beat, beat, 1 / 60, story(ch, b, len), { variant: 1 }));
      const u = s.material.uniforms, bang = u.uAwake.value.w as number;
      if (bang > was + 0.2) hits++;
      was = bang;
      assert.deepEqual(finiteUniforms(s.material), []);
      if (ch === 'drop') dark = Math.min(dark, u.uAwake.value.x);
      if (ch === 'build') assert.ok(u.uBody.value.x > 0.25 && u.uBody.value.x < 1.8 && s.material.uniforms.uVein.value.z < 1.75, 'the build keeps its bounds');
    }
  };
  for (let i = 0; i < 8; i++) play('build', 30, 32, 32);
  was = s.material.uniforms.uAwake.value.w;
  for (let i = 0; i < 8; i++) play('drop', 0, 2, 16);
  play('drop', 2, 16, 16);
  assert.equal(hits, 1, 'the drop\'s light came ' + hits + ' times');
  assert.ok(dark > 5, 'the body stays awake through it: ' + dark.toFixed(2));
});

test('Shaderlamp: a loop of one beat, or of half a one, moves the camera and the walls no further in a frame than the music does', function () {
  const bpm = 136, per = bpm / 3600;
  for (const [ch, at, len] of [['build', 11.2, 32], ['drop', 0, 16], ['outro', 20, 64], ['breakdown', 30, 64]] as Array<[Chapter, number, number]>) for (const loop of [1, 0.5]) {
    const s = lamp(), step = [0, 0];
    let beat = 64.2, was: number[] | null = null;
    for (let i = 0; i < 400; i++, beat += per) {
      const n = i < 100 ? i * per : 100 * per + (i - 100) * per % loop; // it plays on, then loops
      s.update(told(bpm, beat, beat, 1 / 60, story(ch, at + n, len, ch === 'build' ? { toDrop: len - at - n } : {}), { variant: 1 })); // (decks: the drop is known)
      const u = s.material.uniforms, m = (u.uCamRot.value as THREE.Matrix3).elements, now = [m[6], m[7], m[8], u.uLight.value.y / 4, s['cur'].tube / 2];
      if (was) { const d = Math.max(...now.map((x, k) => Math.abs(x - was![k]))); if (i > 40) step[i < 100 ? 0 : 1] = Math.max(step[i < 100 ? 0 : 1], d); }
      was = now;
    }
    assert.ok(step[1] < step[0] * 1.6 + 0.012, ch + ', a loop of ' + loop + ': a frame moves by ' + step[1].toFixed(4) + ', without the loop by ' + step[0].toFixed(4));
  }
});

test('Shaderlamp: a side vessel opens from nothing', function () {
  const s = lamp();
  s.update(told(136, 40.3, 40.3, 1 / 60, story('peak', 20, 32)));
  const at = function (open: number): number[] {
    s.material.uniforms.uMore.value.y = open;
    const map = walls(s), out: number[] = [];
    for (let i = 0; i < 3000; i++) { const a = i * 2.4, r = 1 + 1.6 * ((i * 0.618) % 1), y = 1.5 * Math.sin(i * 1.3); out.push(map(r * Math.sin(a), y, r * Math.cos(a) - 0.2)); }
    return out;
  };
  const none = at(0), few = at(0.0101);
  // (above 0 is the open: only there, and at its edge, is a wall seen)
  none.forEach(function (x, i) { assert.ok(Math.abs(Math.max(x, 0) - Math.max(few[i], 0)) < 0.004, 'a wall moves by ' + (few[i] - x).toFixed(3) + ' as it opens'); });
});

test('Shaderlamp: brought back without enter(), it shows what a fresh one shows', function () {
  for (const ch of CHAPTERS) {
    const old = lamp(), young = lamp();
    for (let i = 0; i < 200; i++) old.update(told(136, 100 + i / 27, 100 + i / 27, 1 / 60, story('peak', i / 27, 32)));
    for (let i = 0; i < 20; i++) {
      const f = told(136, 300 + i / 27, 300 + i / 27, 1 / 60, story(ch, 8 + i / 27, 32));
      old.update(f); young.update(f);
      assert.deepEqual(ownUniforms(old), ownUniforms(young), ch + ', frame ' + i);
    }
  }
});

// Whatever is wrapped is periodic where the picture reads it: across each wrap the walls are the same walls.
test('Shaderlamp: the walls have no seam where the ring closes', function () {
  for (const ch of ['groove', 'peak', 'breakdown'] as Chapter[]) {
    const s = lamp();
    s.update(told(136, 40.3, 40.3, 1 / 60, story(ch, 20, 32)));
    const map = walls(s);
    for (let r = 0.4; r < 2.6; r += 0.05) for (let y = -1.2; y <= 1.2; y += 0.1) {
      const a = map(-r, y, 1e-5 - 0.2), b = map(-r, y, -1e-5 - 0.2);
      assert.ok(Math.abs(a - b) < 1e-3, ch + ' at ' + r.toFixed(2) + ', ' + y.toFixed(1) + ': ' + a.toFixed(3) + ' beside ' + b.toFixed(3));
    }
  }
});

test('Shaderlamp: nothing jumps where a clock is wrapped: the walls (the flow), what floats and glows (the slow drift)', function () {
  // the slow drift is only ever read as whole turns: every use of it is a whole number of rounds
  const uses = new Shaderlamp().material.fragmentShader.replace(/uniform float uDrift;[^\n]*/, '').match(/[^\n]{0,24}uDrift[^\n]{0,24}/g) || [];
  assert.ok(uses.length > 8);
  for (const use of uses) assert.match(use, /uDrift(?: \* (?:\d+\.0(?!\d)|vec3\((?:\d+\.0, ){2}\d+\.0\))|(?! \*))/, use);
  for (const ch of ['groove', 'breakdown'] as Chapter[]) for (const clockName of ['uFlow']) {
    const s = lamp();
    s.update(told(136, 40.3, 40.3, 1 / 60, story(ch, 20, 32)));
    const u = s.material.uniforms, at = function (x: number): number[] {
      u[clockName].value = x;
      const map = walls(s), out: number[] = [];
      for (let i = 0; i < 200; i++) out.push(map(1.3 * Math.sin(i * 1.7), 0.5 * Math.sin(i * 2.3), 1.3 * Math.cos(i * 1.7) - 0.2));
      return out;
    };
    const a = at(0.99999), b = at(0);
    a.forEach(function (x, i) { assert.ok(Math.abs(x - b[i]) < 1e-3, ch + ', ' + clockName + ': a wall jumped by ' + (x - b[i])); });
  }
});

test('Shaderlamp: the vein map repeats both ways round, covers the skin, and is the same every time', function () {
  const v = growVeins(), W = 2048, H = v.length / 4 / W;
  assert.equal(H, 1024);
  let inside = 0, far = 0;
  for (let i = 0; i < W * H; i++) { if (v[i * 4] >= 128) inside++; if (v[i * 4] === 0) far++; }
  assert.ok(inside / W / H > 0.1 && inside / W / H < 0.3, 'veins on ' + (inside / W / H * 100).toFixed(1) + '% of the skin');
  assert.ok(far / W / H < 0.4, 'bare skin on ' + (far / W / H * 100).toFixed(1) + '%');
  // the seams are no rougher than any other line of texels
  const rough = function (a: (k: number) => number, b: (k: number) => number, n: number): number {
    let r = 0;
    for (let k = 0; k < n; k++) r += Math.abs(v[a(k) * 4] - v[b(k) * 4]);
    return r / n;
  };
  const upSeam = rough((k) => k * W, (k) => k * W + W - 1, H), up = rough((k) => k * W + 700, (k) => k * W + 699, H);
  const acrossSeam = rough((k) => k, (k) => (H - 1) * W + k, W), across = rough((k) => 500 * W + k, (k) => 499 * W + k, W);
  assert.ok(upSeam < up * 2 + 1 && acrossSeam < across * 2 + 1, [upSeam, up, acrossSeam, across].map((x) => x.toFixed(1)).join(' '));
  assert.ok(Buffer.compare(Buffer.from(v), Buffer.from(growVeins())) === 0, 'the same map again');
});

/** How much of the lamp the valve hides (0..1): rays from the eye to places all over its letters. */
function valved(s: Shaderlamp): number {
  const map = walls(s), u = s.material.uniforms, C = u.uCamPos.value, L = u.uLogoPos.value, R = (u.uLogoRot.value as THREE.Matrix3).elements, size = u.uLogoScale.value as number;
  let n = 0, hit = 0;
  for (let i = -4; i <= 4; i++) for (const j of [-0.2, 0, 0.2]) {
    const a = size * i / 4.2, b = size * j, v = [L.x + R[0] * a + R[3] * b - C.x, L.y + R[1] * a + R[4] * b - C.y, L.z + R[2] * a + R[5] * b - C.z], l = Math.hypot(v[0], v[1], v[2]);
    n++;
    for (let t = 0.02, k = 0; t < l && k < 120; k++) { const m = map(C.x + v[0] / l * t, C.y + v[1] / l * t, C.z + v[2] / l * t); if (m < 0.003) { hit++; break; } t += Math.max(m * 0.8, 0.002); }
  }
  return hit / n;
}
test('Shaderlamp: a valve closes over the lamp from time to time, over beats, and opens on it again', function () {
  // [chapter, its length, the lamp all hidden from beat, to beat, all of it in sight again from beat, to beat]
  const ROWS: Array<[Chapter, number, number, number, number, number]> = [
    ['breakdown', 128, 57, 68, 90, 128], ['breakdown', 64, 31, 33, 46, 64], ['peak', 112, 44.5, 45.5, 48, 86], ['peak', 112, 92.5, 93.5, 96, 112], ['groove', 128, 44.5, 45.5, 48, 86],
  ];
  for (const [ch, len, from, to, open, until] of ROWS) {
    const s = lamp(), bpm = 136, dt = 1 / 60;
    let was = 0, step = 0;
    for (let b = 0, n = 0; b < Math.min(len, until); b += dt * bpm / 60, n++) {
      s.update(told(bpm, 32 + b, 32 + b, dt, story(ch, b, len)));
      const hole = s.material.uniforms.uValve.value.y as number;
      if (n) step = Math.max(step, Math.abs(hole - was));
      was = hole;
      if (n % 5) continue;
      const h = valved(s), name = ch + ' of ' + len + ', beat ' + b.toFixed(1) + ': ';
      if ((b > open - 40 && b < from - 14) || b > open + 0.1) assert.equal(h, 0, name + 'nothing before the lamp');
      if (b > from && b < to) assert.ok(h > 0.95, name + 'the lamp is hidden by ' + h.toFixed(2));
    }
    assert.ok(step < 0.075, ch + ' of ' + len + ': its leaves move ' + step.toFixed(3) + ' in one frame');
  }
});

test('Shaderlamp: the walls worked out here are the shader\'s', function () {
  const src = new Shaderlamp().material.fragmentShader;
  const line = function (t: string): string { return t.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim(); };
  const cut = function (a: string, b: string): string { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
  const table = [0, 1, 2, 3, 4, 5, 6].map(function (i) {
    const th = 0.9 * Math.sin(i * 1.9 + 0.6) + 0.5;
    return 'vec3(' + [Math.cos(th), Math.sin(th), 0.17 + 0.05 * Math.sin(i * 2.7)].map(function (x) { return x.toFixed(5); }).join(', ') + ')';
  }).join(', ');
  assert.equal(line(cut('vec3 tri(', '// ---------------- end of lherm') + cut('float smax(', 'float trapAt(')), line(WALLS.replace('@TABLE@', table)));
});
