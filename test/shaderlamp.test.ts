// The Shaderlamp scene: update() never throws and keeps every uniform finite, whatever the frame holds
// (and a bad frame does not poison what it carries to the next); the DRAWN journey (the camera round the
// torus, the facets' flow) never runs backwards, also when the music's beat clock is re-set at a drop or
// the intensity falls; the light that swings across the logo never jumps; only the music's clock moves
// anything on the beat; and the director's 4096-beat travel blocks never show. Its own exit and entrance (the
// lamp goes out, the lamp strikes): at rest exactly its usual uniforms, a change run back leaves it where it would
// have been, and a whole move at a set's tempos is finite, bounded, even (no wall's light jumps) and ends at home.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Shaderlamp } from '../src/visualizer/scenes/shaderlamp';
import { AT_REST, Frame, Moment, U } from '../src/visualizer/scene';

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
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0 }, over);
}

function finiteUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector3 || v instanceof THREE.Vector2 ? v.toArray()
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
    const a = s.material.uniforms.uCamAng.value as number, f = s.material.uniforms.uFlow.value as number;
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
    return [u.uCamAng.value as number, u.uFlow.value as number, u.uBP.value as number, u.uSweep.value as number];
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
    assert.ok(Math.abs((ua.uCamAng.value as number) - (ub.uCamAng.value as number)) < 1e-6, 'angle at ' + x);
    assert.ok(Math.abs((ua.uFlow.value as number) - (ub.uFlow.value as number)) < 1e-6, 'flow at ' + x);
  }
});

// ---- Its own exit and entrance (transitions-interface.md): the lamp goes out, the lamp strikes ----

const SHARED = new Set(Object.keys(U).concat(['uSeed']));
/** The scene's own uniforms (not the shared ones, not enter()'s random seed), as numbers. */
function ownUniforms(s: Shaderlamp): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(s.material.uniforms)) {
    if (SHARED.has(k)) continue;
    const v = s.material.uniforms[k].value as unknown;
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
    colors: colors(), variant: variant }, AT_REST, change);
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
        const ang = u.uCamAng[0];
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
