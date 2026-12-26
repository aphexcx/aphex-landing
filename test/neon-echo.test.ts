// Neon Echo: its story (one state per chapter, any after any other, each held as long as the music does), its lightning
// (on the music's beat and never faster), and its own exit and entrance (Frame.exit, Frame.arrive): the sign STRIKES as it comes in (its tubes light one by
// one, then the light spills out of it down the trail of echoes, along the bollards and across the wet floor, out to
// the horizon) and GATHERS its light as it leaves (the dark closes in from the horizon while the light runs up the
// trail into the sign, which holds it all, bright on black). Both are pure functions of exit / arrive:
// - at rest (exit 0, arrive 1, or a move that is not its own) every value it draws with is its usual one, bit for bit;
// - a change that runs back leaves it exactly where it would have been had it never moved, frame for frame;
// - a whole move at the tempos of a set, with frames of dt 0 and a stall, stays finite and bounded and ends at home;
// - nothing comes on or goes off in one frame, even in the shortest move at 174 BPM.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Look, TUBE_ORDER, WRAPS, WireEcho, awayFor, dustAt, fillAt, hushFor, lookFor, parked, spill2, spillAt, strikeAt, strikeFor, tubeLight } from '../src/visualizer/scenes/neon-echo';
import { LETTER_CENTERS } from '../src/visualizer/logo';
import { Director } from '../src/visualizer/director';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { CHAPTERS, Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Decks } from '../src/visualizer/story/decks';
import { heard } from './booth';
import { madeUp } from './made-up-tracks';

function colors() {
  return { a: new THREE.Color(1, 0.3, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };
}
/** The music's clock at `beat` (bpm) as the page's audio frame has it, its events on the frame they happen. */
function clock(bpm: number, beat: number, prev: number, dt: number, breakdown: boolean, origin = 0): Frame['audio'] {
  const whole = Math.floor(beat), ph = beat - whole, bi = whole - origin;   // beatIndex counts from the last phrase reset
  const crossed = Math.floor(prev) !== whole;
  const int = breakdown ? 0.2 : 0.9;
  return {
    time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: ((((bi % 4) + 4) % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: breakdown ? 0 : 0.8 * Math.exp(-ph * 8),
    bass: 0.5, mid: 0.5, high: 0.4, level: 0.5, intensity: int, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: breakdown,
    onBeat: crossed, onKick: crossed && !breakdown, onBar: crossed && bi % 4 === 0, onPhrase: crossed && bi % 16 === 0, onDrop: false, onBreakdown: false,
  } as unknown as Frame['audio'];
}
/** A frame of the show `beat` beats into its groove at `bpm`, with the change fields given (none: at rest). */
function at(bpm: number, beat: number, prev: number, dt: number, change: Partial<Frame>, breakdown = false): Frame {
  return Object.assign({ audio: clock(bpm, beat, prev, dt, breakdown), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt: dt,
    colors: colors(), variant: 5, story: STORY_AT_REST }, AT_REST, change);
}

function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof Float32Array ? Array.from(v)
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : Array.isArray(v) ? v.reduce(function (all: number[], x) { return all.concat(numbers(x)); }, [])
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements)
    : [];
}
/** Everything the show draws with that a frame can change: every uniform of every material, the bolts, the body, the camera. */
function snapshot(s: WireEcho): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  let i = 0;
  s.scene.traverse(function (o) {
    const n = 'o' + (i++) + '.';
    const m = (o as THREE.Mesh).material;
    if (m instanceof THREE.ShaderMaterial) for (const k of Object.keys(m.uniforms)) out[n + k] = numbers(m.uniforms[k].value);
    const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
    for (const k of ['aA', 'aB', 'aCar']) {
      const at = g && g.getAttribute(k) as THREE.InstancedBufferAttribute | undefined;
      if (at && at.usage === THREE.DynamicDrawUsage) out[n + k] = Array.from(at.array as Float32Array).slice(0, g!.instanceCount * 4);
    }
    out[n + 'matrix'] = Array.from(o.matrix.elements);
  });
  const cam = s.camera;
  out['camera'] = Array.from(cam.matrixWorld.elements).concat(Array.from(cam.projectionMatrix.elements), [cam.fov]);
  return out;
}
function scene(): WireEcho {
  const s = new WireEcho();
  s.resize(1920, 1080);
  s.enter();
  return s;
}
/** Its own move's two uniforms: the spill (front, width, crest) and the sign's light (fill, white-hot, glass, sky). */
function moveUniforms(s: WireEcho): { spill: THREE.Vector3; light: THREE.Vector4 } {
  const m = s as unknown as { uSpill: { value: THREE.Vector3 }; uLight: { value: THREE.Vector4 } };
  return { spill: m.uSpill.value, light: m.uLight.value };
}

test('Neon Echo declares its strike where it comes in and its gather where it leaves', function () {
  const m = new WireEcho().moves!;
  assert.deepEqual(m.arrive, { break: { own: 12, under: 'fade' }, phrase: { own: 6, under: 'fade' }, return: { own: 3, under: 'fade' } });
  assert.deepEqual(m.exit, { return: { own: 3, under: 'add' }, phrase: { own: 6, under: 'fade' } });
  assert.equal(new WireEcho().story.drop, 'own', 'the strike is its own bang');
});

// Every way a frame says 'no own move of mine now': everything it draws with is that of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'drop', own: false, moveBeats: 1 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'break', own: false, moveBeats: 16 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'return', own: true, moveBeats: 3 }],
  ['its own phrase exit at its first frame (exit 0)', { exit: 0, moment: 'phrase', own: true, moveBeats: 6 }],
  ['its own break entrance at its last frame (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 12 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Neon Echo at rest, ' + name + ': exactly its usual picture', function () {
    const a = scene(), b = scene();
    for (let i = 0; i < 6; i++) {
      const beat = 20 + i / 28, prev = 20 + (i - 1) / 28;
      a.update(at(128, beat, prev, 1 / 60, {}));
      b.update(at(128, beat, prev, 1 / 60, change));
      assert.deepEqual(snapshot(b), snapshot(a), 'frame ' + i);
    }
    // and its own move's values are at home: all lit, no crest; the tubes full, no white-hot point, glass and sky as usual
    const u = moveUniforms(a);
    assert.deepEqual(u.spill.toArray(), [2, 1, 0]);
    assert.deepEqual(u.light.toArray(), [1, 0, 1, 1]);
  });
}

// A change that runs back (a return called off, an entrance called off) leaves the show exactly where it would have
// been had it never moved: from the frame its value is home again, everything it draws with, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number, boolean]> = [
  ['its gather at a return, exit 0 to 0.6 and back', function (v) { return { exit: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.6, false],
  ['its gather at a phrase, exit 0 to 0.6 and back', function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 6 }; }, 0.6, false],
  ['its strike at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 12 }; }, 0.4, true],
  ['its strike at a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4, false],
  ['its strike at a phrase, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'phrase', own: true, moveBeats: 6 }; }, 0.4, false],
];
/** The move's own values this frame: the spill, the sign's light, and what the head's tubes are multiplied by. */
function moveValues(moved: WireEcho, still: WireEcho): number[] {
  const { spill, light } = moveUniforms(moved);
  const gain = function (s: WireEcho): number { return (s as unknown as { uHeadGain: { value: number } }).uHeadGain.value; };
  return spill.toArray().concat(light.toArray(), [gain(moved) / gain(still)]);
}
for (const [name, change, peak, bd] of RUN_BACK) {
  test('Neon Echo runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = scene(), moved = scene();
    const N = 60;
    let differed = false;
    let prev = 19.9;
    const out: number[][] = [];
    for (let i = 0; i <= 2 * N + 30; i++) {
      const beat = 20 + i * (128 / 60) / 60;
      // to the peak over N frames, back over N, then 30 frames at rest
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      // an exit runs back to exit 0; an entrance runs back to arrive 0 (it is then not shown), and drawn again
      // later it is simply playing: from then on both are the show that never moved
      const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
      still.update(at(128, beat, prev, 1 / 60, {}, bd));
      moved.update(at(128, beat, prev, 1 / 60, c, bd));
      prev = beat;
      // the move is a function of the value: on the way back it is what it was at the same value on the way out
      const mv = moveValues(moved, still);
      if (i <= N) out.push(mv);
      else if (i <= 2 * N) {
        const was = out[2 * N - i];
        assert.ok(mv.every(function (x, k) { return Math.abs(x - was[k]) <= 1e-12; }), 'frame ' + i + ' on the way back: ' + mv + ' was ' + was);
      }
      if (i > 0 && i < 2 * N && JSON.stringify(snapshot(moved)) !== JSON.stringify(snapshot(still))) differed = true;
      if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(snapshot(moved), snapshot(still), 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: everything finite, the move's values in
// their bounds, its end exactly the show's usual picture.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'gather at a return', moment: 'return', side: 'exit', beats: 3 },
  { name: 'gather at a phrase', moment: 'phrase', side: 'exit', beats: 6 },
  { name: 'strike at a breakdown', moment: 'break', side: 'arrive', beats: 12 },
  { name: 'strike at a phrase', moment: 'phrase', side: 'arrive', beats: 6 },
  { name: 'strike at a return', moment: 'return', side: 'arrive', beats: 3 },
  // squeezed: two own moves meeting in a return's 4 beats shrink in proportion
  { name: 'gather squeezed into 1.7 beats', moment: 'return', side: 'exit', beats: 1.7 },
  { name: 'strike squeezed into 1.7 beats', moment: 'return', side: 'arrive', beats: 1.7 },
];
function change(m: { moment: Moment; side: 'exit' | 'arrive'; beats: number }, v: number): Partial<Frame> {
  return m.side === 'exit' ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats } : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
}
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Neon Echo, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, ends at home', function () {
      const s = scene(), ref = scene();
      const spb = 60 / bpm;
      let beat = 16, prev = 15.9, step = 0, dark = 0, bright = 0;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        beat += dt / spb;
        step += dt / spb;
        const done = step >= m.beats;
        const c = done ? {} : change(m, Math.min(1, step / m.beats));
        s.update(at(bpm, beat, prev, dt, c, m.moment === 'break'));
        ref.update(at(bpm, beat, prev, dt, {}, m.moment === 'break'));
        prev = beat;
        const snap = snapshot(s);
        const bad = Object.keys(snap).filter(function (k) { return snap[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const { spill, light } = moveUniforms(s);
        assert.ok(spill.x >= -0.23 && spill.x <= 2 && spill.y >= 0.12 && spill.y <= 1 && spill.z >= 0 && spill.z <= 0.8, 'spill ' + spill.toArray());
        assert.ok(light.x >= 0 && light.x <= 1 && light.y >= 0 && light.y <= 1 && light.z >= 0 && light.z <= 1.8 && light.w >= 0.3 && light.w <= 1.3, 'light ' + light.toArray());
        for (const d of [0, 1, 3, 8, 20, 50, 300]) {
          const l = spillAt(spill, d);
          assert.ok(l >= 0 && l <= 1.8, 'the light at ' + d + ': ' + l);
          if (l < 0.01) dark++;
        }
        if (light.z > 1.5) bright++;
        if (done) assert.deepEqual(snap, snapshot(ref), 'at home after the move, frame ' + i);
      }
      // the move showed: the strike begins in the dark, the gather ends in it with the sign at its brightest
      assert.ok(dark > 0, 'the world went dark somewhere in the move');
      if (m.side === 'exit') assert.ok(bright > 0, 'the sign gathered its light');
    });
  }
}

// Nothing comes on or goes off in one frame: at 174 BPM, 60 frames a second, the light anywhere in the world and the
// head's tubes change by a small step each frame, in every move, also the shortest and the squeezed ones.
for (const m of MOVES) {
  test('Neon Echo, ' + m.name + ' at 174 BPM: no light anywhere jumps in a frame', function () {
    const s = scene();
    const spb = 60 / 174;
    const frames = Math.ceil(m.beats * spb * 60);
    const D = [0, 0.5, 1, 2, 3, 5, 8, 12, 20, 35, 60, 120, 300];
    let last: number[] | null = null, lastFill = NaN, lastSky = NaN, lastGlass = NaN, worst = 0, worstFill = 0, worstSky = 0;
    // as the page shows it: an exit from the show simply playing to exit 1 (then it is gone); an entrance from
    // arrive 0 (held there through the hand-over before it) to the show simply playing
    const from = m.side === 'exit' ? -3 : 0, to = m.side === 'exit' ? frames : frames + 3;
    for (let i = from; i <= to; i++) {
      const v = Math.max(0, Math.min(1, i / frames));
      const c = i < 0 || i > frames || (m.side === 'arrive' && v >= 1) ? {} : change(m, v);
      s.update(at(174, 16 + i / 60 / spb, 16 + (i - 1) / 60 / spb, 1 / 60, c));
      const { spill, light } = moveUniforms(s);
      // what the frame draws: the light at each distance, the tubes' fill (1 at rest), the sky and the glass
      const now = D.map(function (d) { return spillAt(spill, d); });
      if (last) for (let k = 0; k < D.length; k++) worst = Math.max(worst, Math.abs(now[k] - last[k]));
      if (lastFill === lastFill) worstFill = Math.max(worstFill, Math.abs(light.x - lastFill));
      if (lastSky === lastSky) worstSky = Math.max(worstSky, Math.abs(light.w - lastSky), Math.abs(light.z - lastGlass));
      last = now; lastFill = light.x; lastSky = light.w; lastGlass = light.z;
    }
    const said = 'light ' + worst.toFixed(3) + ', fill ' + worstFill.toFixed(3) + ', sky or glass ' + worstSky.toFixed(3);
    assert.ok(worst <= 0.3 && worstFill <= 0.12 && worstSky <= 0.15, 'the largest steps in a frame: ' + said);
  });
}

// What the change fields can hold that a move must survive: everything it draws with stays finite.
const ODD: Array<[string, Partial<Frame>]> = [
  ['exit NaN', { exit: NaN, moment: 'return', own: true, moveBeats: 3 }],
  ['arrive NaN', { arrive: NaN, moment: 'break', own: true, moveBeats: 12 }],
  ['moveBeats 0', { arrive: 0.5, moment: 'return', own: true, moveBeats: 0 }],
  ['moveBeats NaN', { exit: 0.5, moment: 'return', own: true, moveBeats: NaN }],
  ['exit past 1', { exit: 1.7, moment: 'phrase', own: true, moveBeats: 6 }],
  ['arrive below 0', { arrive: -0.4, moment: 'phrase', own: true, moveBeats: 6 }],
];
for (const [name, c] of ODD) {
  test('Neon Echo with ' + name + ': everything it draws with is finite', function () {
    const s = scene();
    for (let i = 0; i < 4; i++) s.update(at(128, 20 + i / 28, 20 + (i - 1) / 28, 1 / 60, c));
    const snap = snapshot(s);
    assert.deepEqual(Object.keys(snap).filter(function (k) { return snap[k].some(function (n) { return !Number.isFinite(n); }); }), []);
  });
}

// ---- Every layer the show draws, at the move's value 0, mid and 1 (round 2, the gate's class: what must be gone, or
// must follow the move, when the move says so). Each layer is read from the values the frame draws with: the head's
// tubes and their white-hot point (fillAt / strikeAt, WIRE_FS's formulas), the trail, the street, the roadside and the ground's lights and band
// (spill2, WORLD_GLSL's), the glass with its pool and the dust it lights (uLight.z), the sky
// (uLight.w). Exact at rest, gone when gone, and never ahead of what it belongs to: the trail and the glass light only
// from the sign's tubes, and the light always spreads out from the sign (or closes in on it) in order.
const PHASES = Array.from({ length: 100 }, function (_, i) { return i / 100; });
const US = [0, 0.001, 0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1];
const DS = [0, 0.5, 1, 1.2, 2, 3, 5, 8, 12, 20, 35, 60, 120, 300];
interface Layers { tubesMin: number; tubesMax: number; hot: number; trail: number[]; crest: number; glass: number; sky: number; dustFar: number; dustUsual: number }
function layers(s: WireEcho, ref: WireEcho): Layers {
  const { spill, light } = moveUniforms(s);
  let tubesMin = 1, tubesMax = 0, hot = 0;
  for (const ph of PHASES) for (const u of US) {
    const f = fillAt(light.x, ph, u);
    tubesMin = Math.min(tubesMin, f); tubesMax = Math.max(tubesMax, f);
    hot = Math.max(hot, strikeAt(light.x, light.y, ph, u));
  }
  const trail = DS.map(function (d) { return spill2(spill, d)[0]; });
  const crest = Math.max.apply(null, DS.map(function (d) { return spill2(spill, d)[1]; }));
  return { tubesMin, tubesMax, hot, trail, crest, glass: light.z, sky: light.w,
    dustFar: dustAt(light, 0), dustUsual: dustAt(moveUniforms(ref).light, 0) };
}
/** The phases of each letter's loops on the head, from the drawn geometry (the head's tubes, echo 0), A to X. */
function letterLoops(s: WireEcho): number[][] {
  let wires: THREE.Mesh | null = null;
  s.scene.traverse(function (o) { if ((o as THREE.Mesh).renderOrder === 20) wires = o as THREE.Mesh; });
  const g = (wires as unknown as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  const seg = g.getAttribute('aSeg'), u = g.getAttribute('aU'), x = g.getAttribute('aX');
  const out: number[][] = [[], [], [], [], []];
  for (let i = 0; i < seg.count; i++) {
    if (x.getX(i) !== 0) continue;
    const mx = (seg.getX(i) + seg.getZ(i)) / 2;
    let li = 0;
    for (let k = 1; k < 5; k++) if (Math.abs(mx - LETTER_CENTERS[k]) < Math.abs(mx - LETTER_CENTERS[li])) li = k;
    if (out[li].indexOf(u.getW(i)) < 0) out[li].push(u.getW(i));
  }
  return out;
}
const near = function (a: number, b: number): boolean { return Math.abs(a - b) <= 1e-12; };
type Check = (l: Layers, say: string) => void;
const USUAL: Check = function (l, say) {
  assert.ok(l.tubesMin === 1 && l.hot === 0, say + ': the tubes full, no white-hot point');
  assert.ok(l.trail.every(function (x) { return x === 1; }) && l.crest === 0, say + ': the trail and floor fully lit, no band');
  assert.ok(l.glass === 1 && l.sky === 1, say + ': the glass and the sky as usual');
};
const DARK_NIGHT: Check = function (l, say) {
  assert.ok(l.tubesMax === 0 && l.hot === 0, say + ': every tube dark (max ' + l.tubesMax + '), no white-hot point (' + l.hot + ')');
  assert.ok(l.trail.every(function (x) { return x === 0; }) && l.crest === 0, say + ': no trail, no floor light, no band');
  assert.ok(l.glass === 0 && near(l.sky, 0.55), say + ': the glass dark, the sky dim (' + l.sky + ')');
};
const BRIGHT_ON_BLACK: Check = function (l, say) {
  assert.ok(l.tubesMin === 1 && l.hot === 0, say + ': the tubes full');
  assert.ok(l.trail.every(function (x) { return x === 0; }) && l.crest === 0, say + ': the world dark');
  assert.ok(near(l.glass, 1.8) && near(l.sky, 0.3), say + ': the sign at its brightest (' + l.glass + '), the sky dim (' + l.sky + ')');
};
const MIDWAY: Check = function (l, say) {
  assert.ok(l.tubesMin === 1, say + ': the tubes full');
  assert.ok(l.trail[0] === 1 && l.trail[l.trail.length - 1] === 0, say + ': lit near the sign, dark at the horizon');
};
const CLASS: Array<[string, Partial<Frame>, Check]> = [
  ['the strike held at arrive 0 (a breakdown, through the hand-over before it)', { arrive: 0, moment: 'break', own: true, moveBeats: 12 }, DARK_NIGHT],
  ['the strike held at arrive 0 (a return)', { arrive: 0, moment: 'return', own: true, moveBeats: 3 }, DARK_NIGHT],
  ['the strike held at arrive 0 (a phrase)', { arrive: 0, moment: 'phrase', own: true, moveBeats: 6 }, DARK_NIGHT],
  ['the strike squeezed to 1.7 beats, at arrive 0', { arrive: 0, moment: 'return', own: true, moveBeats: 1.7 }, DARK_NIGHT],
  ['the strike halfway (arrive 0.5)', { arrive: 0.5, moment: 'break', own: true, moveBeats: 12 }, MIDWAY],
  ['the strike done (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 12 }, USUAL],
  ['the gather not begun (exit 0)', { exit: 0, moment: 'return', own: true, moveBeats: 3 }, USUAL],
  ['the gather halfway (exit 0.5)', { exit: 0.5, moment: 'return', own: true, moveBeats: 3 }, MIDWAY],
  ['the gather done (exit 1, held through the hand-over after it)', { exit: 1, moment: 'return', own: true, moveBeats: 3 }, BRIGHT_ON_BLACK],
  ['the gather at a phrase done (exit 1)', { exit: 1, moment: 'phrase', own: true, moveBeats: 6 }, BRIGHT_ON_BLACK],
];
for (const [name, c, check] of CLASS) {
  test('Neon Echo, every layer it draws: ' + name, function () {
    const s = scene(), ref = scene();
    for (let i = 0; i < 3; i++) {
      s.update(at(128, 20 + i / 28, 20 + (i - 1) / 28, 1 / 60, c));
      ref.update(at(128, 20 + i / 28, 20 + (i - 1) / 28, 1 / 60, {}));
    }
    const l = layers(s, ref);
    check(l, name);
    // the dust away from the sign is lit by the night sky: it dims with it (and is its usual light at rest)
    assert.ok(near(l.dustFar, l.dustUsual * l.sky), name + ': the far dust at ' + l.dustFar + ', the sky at ' + l.sky + ' of ' + l.dustUsual);
  });
}
// ... and in order through whole moves at 60 frames a second: nothing ahead of what it belongs to
const ORDER: Array<{ name: string; side: 'exit' | 'arrive'; moment: Moment; beats: number; bpm: number }> = [
  { name: 'the strike at a breakdown, 12 beats at 120 BPM', side: 'arrive', moment: 'break', beats: 12, bpm: 120 },
  { name: 'the strike at a return, 3 beats at 174 BPM', side: 'arrive', moment: 'return', beats: 3, bpm: 174 },
  { name: 'the strike squeezed to 1.7 beats at 174 BPM', side: 'arrive', moment: 'return', beats: 1.7, bpm: 174 },
  { name: 'the gather at a return, 3 beats at 128 BPM', side: 'exit', moment: 'return', beats: 3, bpm: 128 },
  { name: 'the gather squeezed to 1.7 beats at 174 BPM', side: 'exit', moment: 'return', beats: 1.7, bpm: 174 },
];
for (const m of ORDER) {
  test('Neon Echo, every layer in order through ' + m.name, function () {
    const s = scene(), ref = scene();
    const frames = Math.ceil(m.beats * 60 / m.bpm * 60);
    const letters = letterLoops(s);
    assert.equal(letters.filter(function (ph) { return ph.length > 0; }).length, 5, 'every letter has loops');
    for (let i = 0; i <= frames; i++) {
      const v = i / frames, beat = 16 + i / 60 * m.bpm / 60;
      const c: Partial<Frame> = m.side === 'exit' ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats } : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
      s.update(at(m.bpm, beat, beat - m.bpm / 3600, 1 / 60, c));
      ref.update(at(m.bpm, beat, beat - m.bpm / 3600, 1 / 60, {}));
      const l = layers(s, ref), say = m.name + ', frame ' + i;
      // the light spreads out from the sign, or closes in on it: never lit farther out than nearer in
      for (let k = 1; k < l.trail.length; k++) assert.ok(l.trail[k] <= l.trail[k - 1], say + ': lit at ' + DS[k] + ' but less at ' + DS[k - 1]);
      // the trail (from where an echo has light of its own, 1.2 out) and the glass light only from the sign's tubes
      if (spill2(moveUniforms(s).spill, 1.2)[0] > 0) assert.ok(l.tubesMin === 1, say + ': the trail lit before the tubes were full (' + l.tubesMin + ')');
      if (l.glass > 0) assert.ok(l.tubesMax > 0, say + ': the glass lit with every tube dark');
      // the glass is one light over every letter: it lights only once every letter has a lit stroke of its own
      if (l.glass > 0) {
        const x = moveUniforms(s).light.x;
        letters.forEach(function (ph, li) {
          assert.ok(ph.some(function (p) { return fillAt(x, p, 0) > 0; }), say + ': the glass lit (' + l.glass + ') before letter ' + li + ' has a lit stroke');
        });
      }
      if (m.side === 'exit') assert.ok(l.tubesMin === 1 && l.hot === 0, say + ': the sign holds its light through the gather');
    }
  });
}

// ---- Its story ----

/** The story in a chapter, p of the way through its `len` beats. */
function tale(chapter: Chapter, p: number, drops = chapter === 'drop' || chapter === 'peak' ? 1 : 0, len = 64): Story {
  const n = chapter === 'drop' ? 16 : len;
  return { chapter, p, beatsIn: p * n, beatsLeft: (1 - p) * n, toDrop: chapter === 'build' ? (1 - p) * n : null, drops, vocal: 0, source: 'decks', entered: p === 0, from: null };
}
const look = function (s: Story): Look { return lookFor(s, {} as Look); };
const PS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];
const WAYS: Array<[Chapter, number]> = [];   // every chapter, before and after a drop
for (const c of CHAPTERS) for (const d of [0, 1, 2]) if (!((c === 'drop' || c === 'peak') && d === 0)) WAYS.push([c, d]);

test('Neon Echo, every chapter anywhere in it: every number of its look is a sane one', function () {
  for (const [c, d] of WAYS) for (const p of PS) {
    const l = look(tale(c, p, d)), say = c + ' at ' + p + ' after ' + d + ' drops: ';
    for (const k of Object.keys(l) as Array<keyof Look>) assert.ok(Number.isFinite(l[k]), say + k + ' ' + l[k]);
    for (const k of ['rain', 'water', 'chop', 'deep', 'storm', 'mist', 'trail', 'smoke', 'stack', 'rise', 'lit', 'poles', 'neon', 'power'] as Array<keyof Look>) assert.ok(l[k] >= 0 && l[k] <= 1, say + k + ' ' + l[k]);
    assert.ok(l.size >= 1 && l.size <= 2.1 && l.fall > 0, say + 'size ' + l.size + ', fall ' + l.fall);
  }
});

test('Neon Echo tells its story: what each chapter is', function () {
  const at = function (c: Chapter, p: number, d?: number): Look { return look(tale(c, p, d)); };
  assert.ok(at('intro', 0).tubes < 1 && at('intro', 1).tubes >= TUBE_ORDER.length, 'the intro: from its first tube to its last');
  assert.ok(at('intro', 0.5).trail === 0 && at('groove', 0.5).trail === 1, 'the copies come with the groove');
  assert.ok(at('groove', 0.5).water === 0 && at('breakdown', 0).water === 1 && at('breakdown', 0.5).smoke === 1, 'the breakdown: deep water, the copies are smoke');
  assert.ok(at('breakdown', 0.5).rain > at('groove', 0.5).rain && at('build', 1).rain > at('breakdown', 1).rain, 'it rains, then it pours');
  assert.ok(at('build', 0).stack === 0 && at('build', 0.5).stack > 0.4 && at('build', 1).stack === 1, 'the build pulls the copies back with its progress');
  for (const c of ['drop', 'peak'] as Chapter[]) for (const p of PS) {
    const l = at(c, p);
    assert.ok(l.rise === 1 && l.lit === 1 && l.size === 2.1 && l.neon === 1, c + ' at ' + p + ': the street stands and is lit, the sign is big');
  }
  assert.ok(at('peak', 0.5).flow < 0 && at('groove', 0.5).flow > 0, 'the sign glides towards us in the groove, we fly down the street in the peak');
  // once there has been a drop the street stays: dark giants in the second breakdown, some lit again in the second build
  assert.ok(at('breakdown', 0.5, 0).rise === 0 && at('breakdown', 0.5, 1).rise === 1 && at('breakdown', 0.5, 1).lit < 0.2, 'a second breakdown is among the dark signs');
  assert.ok(at('build', 1, 1).lit > at('build', 0, 1).lit, 'a second build lights some of them');
  for (const d of [0, 1]) {
    const l = at('outro', 1, d);
    assert.ok(l.rain === 0 && l.water === 1 && l.size === 1 && l.rise === 0 && l.power === 1 && l.tubes > TUBE_ORDER.length, 'the outro ends on one lit sign over still water');
    assert.equal(at('outro', 0.75, d).rise, 0, 'the street is gone well before the end: the last bars have one sign');
    assert.ok(l.far < 0 && l.deep === 0, 'and nothing else is lit, not on the bottom either');
    let last = Infinity;
    for (let i = 0; i <= 50; i++) { const f = at('outro', i / 50, d).far; assert.ok(f <= last + 1e-9, 'the dark comes from the far end, and never goes back'); last = f; }
  }
});

test('Neon Echo, a long groove: its weather turns every 32 beats, comes round, and the sign and its trail stay', function () {
  const turns = [0, 1, 2, 3].map(function (n) { return lookFor(tale('groove', 0.5), {} as Look, n); });
  for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) assert.notDeepEqual(turns[i], turns[j], 'turns ' + j + ' and ' + i + ' differ');
  assert.deepEqual(lookFor(tale('groove', 0.5), {} as Look, 7), turns[3]);
  assert.deepEqual(lookFor(tale('groove', 0.5), {} as Look, -1), turns[3]);
  for (const l of turns) assert.ok(l.trail === 1 && l.size === 1 && l.tubes > TUBE_ORDER.length && l.power === 1);
  assert.deepEqual(lookFor(tale('peak', 0.5), {} as Look, 2), look(tale('peak', 0.5)), 'only the groove has weather of its own');
});

test('Neon Echo, the breakdown goes somewhere: the water climbs the poles, the smoke thins, and its lightning stays in the clouds', function () {
  let poles = Infinity, trail = Infinity;
  for (const p of PS) { const l = look(tale('breakdown', p, 0)); assert.ok(l.poles < poles && l.trail < trail && l.trail >= 0.5); poles = l.poles; trail = l.trail; }
  for (const p of PS) for (let b = 0; b < 64; b++) { const st = strikeFor(tale('breakdown', p), b); assert.ok(!st || st.on === 'cloud'); }
});

test('Neon Echo, the power fails on the beat before a drop that is known, and only then', function () {
  const b = tale('build', 0.98, 0, 32);
  assert.ok(look(Object.assign({}, b, { toDrop: 0.6 })).power < 0.1);
  assert.ok(look(Object.assign({}, b, { toDrop: 1.5 })).power > 0.6);
  assert.ok(look(Object.assign({}, b, { toDrop: null })).power > 0.6, 'from the microphone nobody knows');
});

test('Neon Echo, the intro: the tubes catch one at a time, in their order, and stay on', function () {
  assert.deepEqual(TUBE_ORDER.slice().sort(function (a, b) { return a - b; }), Array.from({ length: 14 }, function (_, i) { return i; }), 'every tube once');
  for (let c = 0; c <= 15; c += 0.05) for (let i = 0; i < 14; i++) for (const t of [0, 0.31, 7.77, 100.2]) {
    const l = tubeLight(TUBE_ORDER[i], c, t, 0);
    assert.ok(l >= 0 && l <= 1);
    if (c >= i + 1) assert.equal(l, 1, 'tube ' + i + ' of the order is on with ' + c + ' caught');
    if (c <= i) assert.equal(l, 0, 'tube ' + i + ' of the order is dark with ' + c + ' caught');
  }
});

test('Neon Echo, the lightning: none in the calm chapters, nearer and more often through the build, once a beat at the most', function () {
  for (const c of ['intro', 'groove', 'outro'] as Chapter[]) for (const p of PS) for (let b = 0; b < 32; b++) assert.equal(strikeFor(tale(c, p, 1), b), null, c);
  const many = function (p: number): number { let n = 0; for (let b = 0; b < 64; b++) if (strikeFor(tale('build', p), b)) n++; return n; };
  assert.deepEqual([many(0), many(0.4), many(0.7), many(0.95)], [8, 16, 32, 64]);
  let near = -1;
  for (const p of PS) { const s = strikeFor(tale('build', p), 0)!; assert.ok(s.near >= near && s.near <= 1); near = s.near; }
  for (let b = 0; b < 32; b++) assert.ok(strikeFor(tale('peak', 0.5), b), 'the street has it on every beat');
});

/** Plays `script` ([chapter, beats, drops]...) through the show at `bpm` and `fps`; `each` sees every frame. */
function play(bpm: number, fps: number, script: Array<[Chapter, number, number]>, each: (s: WireEcho, f: Frame, fresh: boolean) => void, start = 0, origin = 0, s = scene(), variant = 5): WireEcho {
  let beat = start, prev = start - 0.01, from: Chapter | null = null;
  for (const [c, len, drops] of script) {
    const frames = Math.max(1, Math.round(len * 60 / bpm * fps));
    for (let i = 0; i < frames; i++) {
      const inn = i / fps * bpm / 60;
      const story: Story = { chapter: c, p: Math.min(1, inn / len), beatsIn: inn, beatsLeft: Math.max(0, len - inn), toDrop: c === 'build' ? len - inn : null, drops, vocal: 0, source: 'decks', entered: i === 0, from };
      const f = Object.assign(at(bpm, beat, prev, 1 / fps, {}, c === 'breakdown' || c === 'build'), { story, variant, audio: clock(bpm, beat, prev, 1 / fps, c === 'breakdown' || c === 'build', origin) });
      s.update(f);
      each(s, f, i === 0);
      prev = beat;
      beat += bpm / 60 / fps;
    }
    from = c;
  }
  return s;
}
const finite = function (s: WireEcho, say: string): void {
  const snap = snapshot(s);
  assert.deepEqual(Object.keys(snap).filter(function (k) { return snap[k].some(function (n) { return !Number.isFinite(n); }); }), [], say);
};
/** What the frame shows of the look, as the shaders get it. */
function shown(s: WireEcho): { [k: string]: number } {
  const m = s as unknown as { w: { [k: string]: { value: THREE.Vector4 } }; pose: { [k: string]: { value: THREE.Vector4 } }; camera: THREE.PerspectiveCamera; camPos: THREE.Vector3; look: Look };
  const we = m.w.uWeather.value, st = m.w.uStreet.value, tr = m.pose.uTrail.value;
  return { rain: we.x, storm: we.y, water: we.z, mist: we.w, rise: st.x, lit: m.look.lit, poles: st.w, trail: tr.x, smoke: tr.z, stack: tr.w, sunk: m.look.sunk, fog: m.look.fog,
    over: m.w.uAway.value.x, shore: m.w.uAway.value.y, tilt: (m.pose.uPitchX as unknown as { value: number }).value,
    size: (m.w.uHeadScale as unknown as { value: number }).value, headY: m.w.uHead.value.y / 8, camX: m.camPos.x / 20, camY: m.camPos.y / 20, camZ: m.camPos.z / 20, fov: m.camera.fov / 60 };
}

for (const [c, d] of WAYS) {
  test('Neon Echo, any chapter into ' + c + ' (after ' + d + ' drops): finite, and nothing jumps but the drop', function () {
    for (const [from, fd] of WAYS) {
      if (fd > d || (from === c && fd === d)) continue;
      let last: { [k: string]: number } | null = null, worst = 0, what = '';
      play(140, 60, [[from, 3.3, fd], [c, 3, d]], function (s, f, fresh) {
        const now = shown(s);
        if (last && !(fresh && f.story.chapter === 'drop')) for (const k of Object.keys(now)) { const st = Math.abs(now[k] - last[k]); if (st > worst) { worst = st; what = k; } }
        last = now;
        if (fresh) finite(s, from + ' to ' + c);
      });
      assert.ok(worst < 0.13, from + ' to ' + c + ': the largest step in a frame is ' + worst.toFixed(3) + ' (' + what + ')');
    }
  });
}

test('Neon Echo, each chapter held for four minutes: finite, and something still moves', function () {
  for (const [c, d] of WAYS) {
    let first: number[] = [], n = 0;
    const s = play(138, 12, [[c, 552, d]], function (sc) {
      if (++n === 2400) first = numbers(sc.camera.matrixWorld);
      if (n % 400 === 0) finite(sc, c + ' at frame ' + n);
    });
    const end = numbers(s.camera.matrixWorld);
    assert.ok(end.some(function (x, i) { return Math.abs(x - first[i]) > 1e-3; }), c + ': the camera still drifts');
  }
});

test('Neon Echo brought in on a drop: the lightning is its entrance, all of it lit from the first frame', function () {
  const drop = Object.assign(tale('drop', 0), { drops: 1, entered: true });
  for (const v of [0, 0.4, 1]) {
    const s = scene();
    s.update(Object.assign(at(138, 32, 31.98, 1 / 60, { arrive: v, moment: 'phrase', own: true, moveBeats: 12 }), { story: drop }));
    const { spill, light } = moveUniforms(s);
    assert.deepEqual([spill.toArray(), light.toArray()], [[2, 1, 0], [1, 0, 1, 1]], 'arrive ' + v);
    assert.equal((s as unknown as { bolts: unknown[] }).bolts.length, 1, 'and it strikes');
  }
});

test('Neon Echo: nothing jumps when a number of the world wraps', function () {
  for (const [what, wrap, step] of WRAPS) assert.ok(Math.abs(wrap / step - Math.round(wrap / step)) < 1e-9, what + ': ' + wrap + ' is no multiple of ' + step);
});

test('Neon Echo, the camera\'s roll does not snap as a build is called off', function () {
  let last: THREE.Quaternion | null = null, worst = 0;
  play(140, 60, [['groove', 90, 0], ['build', 16, 0], ['groove', 8, 0]], function (s) {
    if (last) worst = Math.max(worst, last.angleTo(s.camera.quaternion));
    last = s.camera.quaternion.clone();
  });
  assert.ok(worst < 0.012, 'the largest turn in a frame: ' + worst.toFixed(4));
});

test('Neon Echo, the camera never runs into the world: clear of the poles on the open road, between the signs on the street, over the water', function () {
  for (const [c, d] of WAYS) play(138, 12, [[c, 552, d]], function (s) {
    const m = s as unknown as { look: Look }, cam = s.camera.position;
    // the poles stand 19 from the road's middle, which winds up to 3.8 of its path; the street's blades hang 11 from its middle
    if (m.look.poles > 0.05) assert.ok(Math.abs(cam.x) < 19 - 1.2 - 3.8 * m.look.amp - 0.5, c + ' after ' + d + ': a pole at ' + cam.x.toFixed(1));
    if (m.look.rise > 0.05) assert.ok(Math.abs(cam.x) < 10.5 && cam.y < 10.6, c + ' after ' + d + ': a sign at ' + cam.x.toFixed(1) + ', or an arch at ' + cam.y.toFixed(1));
    assert.ok(cam.y > -2.25 + 0.2, c + ' after ' + d + ': over the ground');
  });
});

// ---- What stands at the kerbs and along the open road (live/neon-echo/cars.bin.gz, poles.bin.gz)

/** The things drawn alike this frame: [x, z, turn, how much is there] each. */
function fleet(s: WireEcho, name: string): number[][] {
  const m = s as unknown as Record<string, Record<string, { at: THREE.InstancedBufferAttribute; drawn: THREE.InstancedBufferGeometry[] }>>;
  const f = (m.fleets[name] || m.posts[name] || m[name] as unknown as typeof m.fleets[string]), a = f.at.array as Float32Array;
  return Array.from({ length: f.drawn[0].instanceCount }, function (_, i) { return Array.from(a.slice(i * 4, i * 4 + 4)); });
}
test('Neon Echo, the parked cars: along both kerbs, none in another, none on the crossing, on the crossroads or in an arch\'s post', function () {
  const cars = parked();
  assert.ok(cars.length > 30 && cars.some(function (c) { return c.cover; }));
  for (const side of [-1, 1]) {
    const row = cars.filter(function (c) { return Math.sign(c.x) === side; }).sort(function (a, b) { return a.anchor - b.anchor; });
    assert.ok(row.length > 14, 'on side ' + side + ': ' + row.length);
    row.forEach(function (c, i) {
      const next = i + 1 < row.length ? row[i + 1].anchor : row[0].anchor + 240;   // the belt goes round
      assert.ok(next - c.anchor > 7.6, 'two at ' + c.anchor.toFixed(1));
      assert.ok(Math.abs(c.x) - 1.5 > 8 && Math.abs(c.x) + 1.5 < 11.67, 'between the road and the posts: ' + c.x);
      for (const [from, to, what] of [[3, 7, 'the crossing'], [123, 127, 'the crossing'], [108, 126, 'the crossroads']] as Array<[number, number, string]>) assert.ok(c.anchor + 3.7 < from || c.anchor - 3.7 > to, what + ': ' + c.anchor.toFixed(1));
    });
  }
});
test('Neon Echo, the cars and the poles come and go with their world, and none is in the camera', function () {
  let seen = 0, poles = 0;
  for (const [c, d] of WAYS) play(138, 12, [[c, 552, d]], function (s) {
    const m = s as unknown as { look: Look }, cam = s.camera.position, there = ['near', 'far', 'cover'].reduce(function (all: number[][], n) { return all.concat(fleet(s, n)); }, []).filter(function (a) { return a[3] > 0; });
    const posts = ['post', 'post-far', 'trafo', 'trafo-far'].reduce(function (all: number[][], n) { return all.concat(fleet(s, n)); }, []).filter(function (a) { return a[3] > 0; });
    if (m.look.rise < 0.002) assert.equal(there.length, 0, c + ' after ' + d + ': cars on the open road');
    if (m.look.poles < 0.002) assert.equal(posts.length, 0, c + ' after ' + d + ': poles in the street');
    seen = Math.max(seen, there.length); poles = Math.max(poles, posts.length);
    if (cam.y < -2.25 + 2.2) for (const a of there) assert.ok(Math.abs(cam.x - a[0]) > 1.45 || Math.abs(cam.z - a[1]) > 3.7, c + ' after ' + d + ': the camera is in a car');
  });
  assert.ok(seen > 20 && poles > 10, seen + ' cars, ' + poles + ' poles');
});

test('Neon Echo, one car a phrase drives down the street: past us within the phrase, clear of the camera, on the music\'s place', function () {
  let past = 0, back = 0, last = -999, gone = 1, phrase = -1;
  for (let v = 0; v < 4; v++) play(138, 60, [['drop', 16, 1], ['peak', 40, 1], ['outro', 8, 1]], function (s, f, fresh) {
    if (fresh && f.story.chapter === 'drop') phrase = -1;
    const d = (s as unknown as { w: { uDrive: { value: THREE.Vector4 } } }).w.uDrive.value, cam = s.camera.position, at = Math.floor((f.audio.beatIndex + f.audio.beatPhase) / 16);
    if (at === phrase) {
      if (d.w > 0.002 && gone > 0.002) assert.ok(d.y >= last, 'it comes nearer all the way');
      assert.ok(Math.abs(d.w - gone) < 0.12, 'it comes and goes, no jump: ' + gone.toFixed(2) + ' to ' + d.w.toFixed(2));
      if (last < cam.z && d.y >= cam.z && d.w > 0.3) { if (d.z < 0) past++; else back++; }
      if (d.w > 0.3 && Math.abs(d.y - cam.z) < 3.7) assert.ok(Math.abs(d.x - cam.x) > 1.45 || cam.y > -2.25 + 2, 'not through us: ' + d.x + ' and ' + cam.x.toFixed(1));
    } else if (phrase >= 0) assert.ok(gone < 0.1 && d.w < 0.1, 'a new phrase takes it from out of sight');
    last = d.y; gone = d.w; phrase = at;
  }, 0, 0, scene(), v);
  assert.ok(past >= 4 && back >= 4, past + ' overtaken, ' + back + ' came towards us');
});
// The page counts its phrases from the chapter's first beat (decks.ts, phraseFrom): the count starts again at a chapter line,
// wherever the phrase was, and at a cue. A thing in the picture never leaves it in one frame for that.
/** A deck plays a track whose peak has `peak` beats, from `lead` beats before the drop on; `cue`: from this beat of the peak on
 *  it plays from another place, in beats from the drop. Looks at every frame until eight beats after the peak or the cue. */
function deckPlays(peak: number, cue: [number, number] | null, look: (s: WireEcho, f: Frame) => void): void {
  const bars = 17 + 4 + peak / 4 + 16, a = madeUp([['full', bars + 8]]), beat = 60000 / a.bpm, drop = 64, ref = 'on deck 1';
  let t = 0, ms = a.beats[drop - 8].ms, said = -1, end = a.beats[drop + 16 + peak + 8].ms, cued = false;
  const decks = new Decks(function () { return t; }), s = scene();
  decks.setLocal({ [a.id]: 'neonecho' }, [{ id: a.id, starts: [{ chapter: 'groove', bar: 1 }, { chapter: 'build', bar: 9 }, { chapter: 'drop', bar: 17 }, { chapter: 'breakdown', bar: 21 + peak / 4 }] }]);
  const show = { name: 'Neon Echo', kind: 'break', scene: s.scene, camera: s.camera, bloom: 1, story: s.story, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } } as unknown as Scene;
  const page = new Director([show], 0, 5);
  decks.receive({ t: 'track', deck: 1, ref, analysis: a });
  while (ms < end) {
    t += 1 / 60; ms += 1000 / 60;
    if (cue && !cued && ms >= a.beats[drop + 16 + cue[0]].ms) { cued = true; ms = a.beats[drop + cue[1]].ms; end = ms + 24 * beat; }
    if (t - said > 0.03) { said = t; decks.receive({ t: 'pos', deck: 1, ref, ms, bpm: a.bpm, playing: true, onAir: true, master: true, at: t + 4321 }); }
    const heardNow = heard(t, 1 / 60, t * 2), lead = decks.step(heardNow, page);
    page.update(heardNow, lead);
    if (t < 0.5) continue;   // the deck takes over
    s.update(page.cur.frame);
    look(s, page.cur.frame);
  }
}
test('Neon Echo, the car that drives never leaves the picture in one frame: peaks of any length played to their end, and a cue', function () {
  const slips: string[] = [];
  let out = 0;
  const cases: Array<[number, [number, number] | null]> = [[48, null], [60, null], [64, null], [96, null], [112, null], [52, null], [112, [12, 16]], [112, [12, 0]], [112, [28, 16 + 8]], [112, [6, 16 + 61]]];
  for (const [peak, cue] of cases) {
    let was: number[] | null = null;
    deckPlays(peak, cue, function (s, f) {
      const d = (s as unknown as { w: { uDrive: { value: THREE.Vector4 } } }).w.uDrive.value, cam = s.camera.position, at = 'a peak of ' + peak + (cue ? ', from its beat ' + cue[0] + ' to beat ' + cue[1] + ' after the drop' : '') + ', ' + f.story.chapter + ' ' + f.story.beatsIn.toFixed(2);
      if (was && was[3] > 0.2 && was[1] < cam.z + 4) {
        out++;
        if (d.w < was[3] - 0.15) slips.push(at + ': gone in one frame, from ' + was[3].toFixed(2) + ' to ' + d.w.toFixed(2));
        else if (d.z !== was[2] || Math.abs(d.y - was[1]) > 2) slips.push(at + ': it is somewhere else in one frame, ' + was[1].toFixed(1) + ' to ' + d.y.toFixed(1));
      }
      if (d.w > 0.2 && Math.abs(d.y - cam.z) < 3.7) assert.ok(Math.abs(d.x - cam.x) > 1.45, at + ': through us');
      // what comes, comes from its end of the road
      if (d.w > 0.2 && (!was || was[3] <= 0.2) && d.y > -30) slips.push(at + ': it comes up in the middle of the road, at ' + d.y.toFixed(1));
      was = d.toArray();
    });
  }
  assert.ok(out > 2000, 'it was seen: ' + out + ' frames');
  assert.deepEqual(slips, []);
});
test('Neon Echo, a parked car takes its shadow along as it goes under the water', function () {
  let under = 0, dark = 0;
  play(138, 30, [['peak', 16, 1], ['breakdown', 24, 1]], function (s) {
    const water = (s as unknown as { look: Look }).look.water, shade = fleet(s, 'shades');
    const share = Math.max(0, ...shade.map(function (a) { return a[3]; }));
    if (2.4 * water > 1.78) { under++; assert.ok(share < 0.002, 'its roof is under at water ' + water.toFixed(2) + ', its shadow still ' + share.toFixed(2)); }
    else if (water < 0.02 && share > 0.9) dark++;
  });
  assert.ok(under > 20 && dark > 20, under + ' frames under, ' + dark + ' on the dry road');
});
// A polygon seen end-on hands over values guessed far beyond its corners (this is how one white sun came to sit on a car, and
// how single frames went black): what the models' shaders are given is taken inside the polygon
test('Neon Echo, the models\' shaders guess nothing beyond a polygon\'s edge', function () {
  let n = 0;
  scene().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m || !m.vertexShader || !/attribute vec4 aPart;/.test(m.vertexShader)) return;
    n++;
    for (const text of [m.vertexShader, m.fragmentShader]) for (const l of text.split('\n')) if (/^varying/.test(l)) assert.ok(/^varying vec2 (vCar|vUv);/.test(l), l);   // a car's own numbers, the same all over it; a place on a picture
  });
  assert.ok(n >= 8, n + ' of them');
});

test('Neon Echo, a build of two beats, a chapter of no length, a p of 1 held: nothing divides by nothing', function () {
  finite(play(174, 60, [['breakdown', 0.01, 0], ['build', 2, 0], ['drop', 16, 1], ['peak', 0.01, 1], ['outro', 0.01, 1]], function () { /* */ }), 'short chapters');
});

test('Neon Echo, the peak: the street dims at a phrase\'s end, and from a strike on the sign on it comes back', function () {
  assert.ok(hushFor(0) === 1 && hushFor(13.5) === 1 && hushFor(15.95) < 0.6 && hushFor(15.95) > 0.5 && hushFor(16) === 1 && hushFor(-0.05) < 0.6);
  assert.equal(strikeFor(tale('peak', 0.5), 32)!.on, 'sign');
  assert.equal(strikeFor(tale('peak', 0.5), 33)!.on, 'street');
});

test('Neon Echo, the lightning keeps the music\'s beat: at most one bolt a beat, on the frame the beat begins', function () {
  for (const bpm of [128, 174]) {
    const seen: number[] = [];
    play(bpm, 60, [['breakdown', 8, 0], ['build', 16, 0], ['drop', 16, 1], ['peak', 16, 1]], function (s, f) {
      const b = (s as unknown as { bolts: Array<{ age: number }> }).bolts;
      if (b.filter(function (x) { return x.age === 0; }).length) seen.push(f.audio.beatPos);
      assert.ok(b.filter(function (x) { return x.age === 0; }).length <= 1, 'one at a time');
    }, 0);
    assert.ok(seen.length > 30, 'it struck: ' + seen.length);
    for (let i = 0; i < seen.length; i++) {
      const b = Math.round(seen[i]);   // the frame on which it begins is within one frame of it
      assert.ok(Math.abs(seen[i] - b) < bpm / 60 / 60 + 1e-6, 'on the beat: ' + seen[i]);
      if (i) assert.ok(b > Math.round(seen[i - 1]), 'never twice in a beat');
    }
  }
});

// ---- Round 2: what the gate found, as classes ----

/** The text of every shader the show draws with. */
function shaders(s: WireEcho): string {
  let all = '';
  s.scene.traverse(function (o) { const m = (o as THREE.Mesh).material; if (m instanceof THREE.ShaderMaterial) all += m.vertexShader + m.fragmentShader; });
  return all;
}
// Every number of the scene that runs on and on, as the shaders get it, and after how much of it the picture is the same
// again (null: never, so it may never be wrapped). What a frame adds to it, whole turns taken off, must be a frame's worth.
type Uniforms = { w: { [k: string]: { value: THREE.Vector4 } }; pose: { [k: string]: { value: number } }; uRainT: { value: number }; uFall: { value: THREE.Vector4 }; uSpark: { value: number } };
const SCROLLS: Array<[string, (u: Uniforms) => number, number | null, number]> = [
  ['the belts', function (u) { return u.w.uPath.value.y; }, 960, 1.6],
  ['the ground', function (u) { return u.w.uPath.value.z; }, null, 1.6],
  ['the rain\'s own time (rings, splashes, sheets)', function (u) { return u.uRainT.value; }, null, 0.05],
  ['how far the rain has fallen', function (u) { return u.uFall.value.x; }, 960, 0.5],
  ['the path', function (u) { return u.w.uPh.value.x; }, Math.PI * 2, 0.05],
  ['the newest copy\'s age', function (u) { return u.pose.uAge1.value; }, 2.56, 0.1],
  ['the spark', function (u) { return u.uSpark.value; }, 1, 0.1],
];
function scrolls(s: WireEcho, say: string, last: { at: number[] | null }): void {
  const now = SCROLLS.map(function (x) { return x[1](s as unknown as Uniforms); });
  if (last.at) SCROLLS.forEach(function ([what, , turn, most], i) {
    let d = now[i] - last.at![i];
    if (turn !== null) d -= turn * Math.round(d / turn);
    assert.ok(Math.abs(d) <= most, say + ': ' + what + ' jumps by ' + d.toFixed(2) + ' in a frame (from ' + last.at![i].toFixed(2) + ' to ' + now[i].toFixed(2) + ')');
  });
  last.at = now;
}
test('Neon Echo, every scroll runs on without a jump, forwards and backwards, from a fresh start and when it comes back', function () {
  const s = scene(), T: Array<[Chapter, number, number]> = [['intro', 16, 0], ['groove', 32, 0], ['breakdown', 32, 0], ['build', 16, 0], ['drop', 16, 1], ['peak', 64, 1],
    ['breakdown', 32, 1], ['build', 16, 1], ['drop', 16, 2], ['peak', 16, 2], ['groove', 64, 2]];
  for (const again of ['first shown', 'come back']) {
    const last: { at: number[] | null } = { at: null };
    play(138, 60, T, function (x, f) { scrolls(x, again + ', ' + f.story.chapter + ' beat ' + f.story.beatsIn.toFixed(1), last); }, 0, 0, s);
    s.enter();
  }
});
test('Neon Echo, every scroll through its wrap, both ways: a show that has gone on for very long', function () {
  const s = scene(), road = s as unknown as { road: number; uRainT: { value: number }; uFall: { value: THREE.Vector4 } };
  play(138, 60, [['peak', 2, 1]], function () { /* under way */ }, 0, 0, s);
  for (const [c, at] of [['peak', 4], ['peak', 964], ['peak', -956], ['groove', -4], ['groove', 956], ['groove', 30716], ['peak', 30724]] as Array<[Chapter, number]>) {
    const last: { at: number[] | null } = { at: null };
    // the show goes on where it is (no new entry): straight frames of the chapter
    for (let i = 0; i < 240; i++) {
      const beat = 100 + i * 138 / 3600, story = tale(c, 0.5, 1);
      s.update(Object.assign(at0(beat), { story }));
      if (i === 0) { road.road = at; road.uRainT.value = 4095.5; road.uFall.value.x = 955; }
      else if (i > 1) scrolls(s, c + ' from ' + at, last);
    }
  }
  function at0(beat: number): Frame { return at(138, beat, beat - 138 / 3600, 1 / 60, {}); }
});
test('Neon Echo, the belts\' scroll is read only where it comes out even, the ground\'s own everywhere else', function () {
  const uses = shaders(scene()).split('\n').filter(function (l) { return /uPath\.y/.test(l) && !/^uniform/.test(l); });
  assert.ok(uses.length > 0);
  const even = [/mod\(NEAR - \(anchor - uPath\.y\), LEN\)/, /mod\(floor\(\(NEAR - \(anchor - uPath\.y\)\) \/ LEN\), 4\.0\)/, /mod\(ahead - \(aRand\.z \* BOX\.z \* 4\.0 - uPath\.y\), BOX\.z\)/, /mod\(p\.z - uPath\.y, 48\.0\)/];
  for (const l of uses) assert.ok(even.some(function (e) { return e.test(l); }), 'the belts\' scroll in: ' + l.trim());
});

/** How far apart two places are on a circle once round 1. */
function apart(a: number, b: number): number { const d = a - b; return Math.abs(d - Math.round(d)); }
// The page's bars and phrases count on AudioFrame.beatIndex, which a drop sets anew; beatPos never starts again.
test('Neon Echo, everything with a place in a bar or a phrase keeps the page\'s bars and phrases, wherever they begin', function () {
  for (let origin = 0; origin < 16; origin++) {
    const say = 'phrases from beat ' + origin + ': ';
    let relit = 0, before = 1, signs = 0, struck: number | null = null;
    play(138, 60, [['drop', 16, 1], ['peak', 40, 1]], function (s, f, fresh) {
      const m = s as unknown as { bolts: Array<{ age: number; on: string }>; w: { uStreet: { value: THREE.Vector4 }; uRun: { value: THREE.Vector4 } } };
      const a = f.audio, lit = m.w.uStreet.value.y, sky = m.bolts.some(function (b) { return b.age === 0 && b.on === 'sign'; });
      const run = m.w.uRun.value;
      assert.ok(apart(run.x, a.barPhase) < 1e-6, say + 'the wave down the street is on the bar at ' + a.beatPos.toFixed(2) + ': ' + run.x.toFixed(3) + ', the bar at ' + a.barPhase.toFixed(3));
      assert.ok(apart(run.w, (a.beatIndex + a.beatPhase) / 2) < 1e-6, say + 'the light up the houses is on the beat at ' + a.beatPos.toFixed(2));
      if (f.story.chapter === 'peak') {
        // the street is dimmer just before a phrase, the sign is struck on the phrase's first frame and at no other time,
        // and from there the street comes back, sign by sign, within two beats
        if (a.onPhrase && f.story.beatsIn > 1) { assert.ok(before < 0.65 && sky, say + 'struck on the phrase line, the street at ' + before.toFixed(2)); struck = a.beatPos; }
        else assert.ok(!sky || a.onPhrase, say + 'a strike on the sign at peak beat ' + f.story.beatsIn.toFixed(2));
        assert.ok(lit > before - 0.06 && lit < before + 0.03, say + 'peak beat ' + f.story.beatsIn.toFixed(2) + ': the street goes from ' + before.toFixed(2) + ' to ' + lit.toFixed(2) + ' in a frame');
        if (struck !== null && a.beatPos > struck + 2) { assert.equal(lit, 1, say + 'the street is back'); struck = null; relit++; }
      } else if (sky && !fresh) { assert.ok(a.onBar, say + 'a strike on the sign off the bar at ' + a.beatPos.toFixed(2)); signs++; }
      before = lit;
    }, 32 + origin, origin);
    assert.ok(relit === 2 && signs === 3, say + relit + ' phrase lines, ' + signs + ' strikes in the drop');
  }
});
test('Neon Echo, the peak: where the music\'s place jumps or the page stalls, the street\'s lights are back on it within a beat and a half, and never run backwards', function () {
  for (const [origin, gap] of [[1, 0], [2, 0], [3, 0], [0, 0.6], [0, 1.1], [0, 2.1], [1, 1.6]]) {   // beats the bars begin later; beats nobody drew
    const say = 'bars ' + origin + ' beats later, ' + gap + ' beats not drawn: ', s = scene();
    play(138, 60, [['peak', 8, 1]], function () { /* on */ }, 32, 0, s);
    let n = 0, last: THREE.Vector4 | null = null;
    play(138, 60, [['peak', 6, 1]], function (_s, f) {
      const run = (s as unknown as { w: { uRun: { value: THREE.Vector4 } } }).w.uRun.value, a = f.audio;
      if (last) for (const k of ['x', 'w'] as const) assert.ok((run[k] - last[k] + 1.001) % 1 < 0.1, say + k + ' goes from ' + last[k].toFixed(3) + ' to ' + run[k].toFixed(3));
      last = run.clone();
      if (n++ * 138 / 3600 > 1.5) {
        assert.ok(apart(run.x, a.barPhase) < 1e-6, say + 'the wave is ' + apart(run.x, a.barPhase).toFixed(3) + ' of a bar off, ' + (n * 138 / 3600).toFixed(2) + ' beats on');
        assert.ok(apart(run.w, (a.beatIndex + a.beatPhase) / 2) < 1e-6, say + 'the light up the houses is off');
      }
    }, 40 + gap, origin, s);
  }
});

test('Neon Echo, a peak that begins late in a phrase (a deck jumps): the street does not go dark in one frame', function () {
  for (let k = 0; k < 16; k += 0.5) {
    let last = NaN;
    play(138, 60, [['groove', k + 0.01, 1], ['peak', 6, 1]], function (s, f) {
      const lit = (s as unknown as { w: { uStreet: { value: THREE.Vector4 } } }).w.uStreet.value.y;
      if (last === last && !f.audio.onPhrase) assert.ok(Math.abs(lit - last) < 0.12, 'from beat ' + k + ' of a phrase: ' + last.toFixed(2) + ' to ' + lit.toFixed(2));
      last = lit;
    });
  }
});

test('Neon Echo, a drop out of a phrase\'s dark end: the whole street is lit on its first frame', function () {
  let seen = 0;
  play(138, 60, [['peak', 15.7, 1], ['drop', 1, 2]], function (s, f, fresh) {
    const lit = (s as unknown as { w: { uStreet: { value: THREE.Vector4 } } }).w.uStreet.value.y;
    if (f.story.chapter === 'drop' && fresh) { assert.equal(lit, 1); seen++; }
  });
  assert.equal(seen, 1);
});

// One letter's board shows that letter alone. Its place in the logo cannot say that it is one: H's is 0, the whole word's too.
test('Neon Echo, a board with one letter shows no part of its neighbours, for each of the five', function () {
  const s = scene(), text = shaders(s);
  const seen: { [k: string]: number } = {};
  s.scene.traverse(function (o) {
    const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry, f = g && g.getAttribute('aFace');
    if (!f) return;
    for (let i = 0; i < f.count; i++) {
      const half = f.getX(i), middle = f.getZ(i), unit = f.getW(i);
      if (unit === 0) continue;                                            // a bare board
      const letter = LETTER_CENTERS.findIndex(function (c) { return Math.abs(c / 5 - middle) < 1e-6; });
      if (half < unit * 0.5) { assert.ok(letter >= 0, 'a narrow board is one letter\'s'); seen['APHEX'[letter]] = (seen['APHEX'[letter]] || 0) + 1; }
      else assert.ok(half > unit && middle === 0, 'a wide board has the whole word');
    }
  });
  assert.deepEqual(Object.keys(seen).sort(), ['A', 'E', 'H', 'P', 'X']);
  // the shader tells them apart as this test does, and keeps to the letter in all it draws of the glass, lit or not
  assert.ok(/vHalf\.x < 0\.5 \* vLogo\.y \? step\(abs\(p\.x - vLogo\.x\), 0\.215\) : 1\.0/.test(text), 'the shader\'s test for one letter');
  assert.ok(!/vLogo\.x\s*[!=]=/.test(text), 'a place is no flag');
  for (const l of text.split('\n').filter(function (x) { return /col \+=.*\bglass\b.*uLight\.w|col \+= lit \* .*glass/.test(x) && !/shop/.test(x); })) assert.ok(/\bin_\b/.test(l), 'glass past its letter: ' + l.trim());
});

// ---- A DJ loops, and the director comes back to a show without entering it ----

/** Plays frames of a story given beat by beat of real time: what the music does there may jump about. */
function dj(s: WireEcho, beats: number, story: (real: number) => Story, each: (f: Frame, real: number) => void, from = 100): void {
  const step = 138 / 3600;
  for (let i = 0; i * step < beats; i++) {
    const f = Object.assign(at(138, from + i * step, from + (i - 1) * step, 1 / 60, {}), { story: story(i * step) });
    s.update(f);
    each(f, i * step);
  }
}
const parts = function (s: WireEcho): { look: Look; bang: number; power: number } {
  const m = s as unknown as { look: Look; uBang: { value: number }; w: { uClock: { value: THREE.Vector3 } } };
  return { look: m.look, bang: m.uBang.value, power: m.w.uClock.value.z };
};
test('Neon Echo, a DJ loops the first beat of the drop eight times: one flash of white, not eight', function () {
  const s = scene();
  dj(s, 4, function (r) { return tale('build', (12 + r) / 16, 0, 16); }, function () { /* the end of the build */ });
  let flashes = 0, last = 0;
  dj(s, 8, function (r) { return tale('drop', (r % 1) / 16); }, function () { const b = parts(s).bang; if (b > last + 0.2) flashes++; last = b; }, 104);
  assert.equal(flashes, 1);
});
test('Neon Echo, a DJ loops the end of the build: it holds what it has built, and the dark before the drop does not stay', function () {
  for (const loop of [1, 2, 4]) {
    const s = scene(), toEnd = function (r: number): Story { return tale('build', (32 - loop + r % loop) / 32, 0, 32); };
    dj(s, 32 - loop, function (r) { return tale('build', r / 32, 0, 32); }, function () { /* up to the loop */ });
    let stack = 0, dark = 0, most = 0;
    dj(s, 8 * loop, toEnd, function () {
      const p = parts(s);
      assert.ok(p.look.stack >= stack - 1e-9, 'loop of ' + loop + ': the stack comes apart, ' + stack.toFixed(3) + ' to ' + p.look.stack.toFixed(3));
      stack = p.look.stack;
      dark = p.power < 0.4 ? dark + 138 / 3600 : 0;
      most = Math.max(most, dark);
    }, 132 - loop);
    assert.ok(most < 2, 'loop of ' + loop + ': dark for ' + most.toFixed(1) + ' beats on end');
  }
});
test('Neon Echo, a DJ loops in the intro and the outro: no tube goes out again, no sign lights up again', function () {
  const intro = scene();
  let caught = 0;
  dj(intro, 40, function (r) { return tale('intro', (r < 20 ? r : 16 + r % 4) / 32, 0, 32); }, function () { const t = parts(intro).look.tubes; assert.ok(t >= caught - 1e-9, 'a tube went out: ' + caught.toFixed(2) + ' to ' + t.toFixed(2)); caught = t; });
  const outro = scene();
  let far = Infinity;
  dj(outro, 40, function (r) { return tale('outro', (r < 20 ? r : 16 + r % 4) / 64, 1, 64); }, function () { const x = parts(outro).look.far; assert.ok(x <= far + 1e-9, 'signs lit up again: ' + far.toFixed(1) + ' to ' + x.toFixed(1)); far = x; });
});
test('Neon Echo, a DJ goes back to the start of the chapter: the story goes back with him', function () {
  const s = scene();
  dj(s, 30, function (r) { return tale('intro', r / 32, 0, 32); }, function () { /* nearly told */ });
  dj(s, 4, function (r) { return tale('intro', r / 32, 0, 32); }, function () { /* from the top */ }, 130);
  assert.ok(parts(s).look.tubes < 3, 'the sign catches anew: ' + parts(s).look.tubes);
});
for (const [c, d] of WAYS) test('Neon Echo, come back to without an entry, in ' + c + ' after ' + d + ' drops: what a fresh one shows', function () {
  const back = scene(), fresh = scene();
  play(138, 60, [['intro', 8, 0], ['groove', 12, 0], ['breakdown', 8, 0], ['build', 8, 0], ['drop', 6, 1], ['peak', 18, 1]], function () { /* it was on */ }, 0, 0, back);
  // the change is called off after a while: its own time has gone on, nobody drew it
  const f = Object.assign(at(138, 100.4, 100.36, 1 / 60, {}), { story: tale(c, 0.4, d) });
  back.update(f); fresh.update(f);
  assert.deepEqual(snapshot(back), snapshot(fresh));
  for (let i = 1; i < 40; i++) {
    const g = Object.assign(at(138, 100.4 + i * 138 / 3600, 100.4 + (i - 1) * 138 / 3600, 1 / 60, {}), { story: tale(c, 0.4, d) });
    back.update(g); fresh.update(g);
  }
  assert.deepEqual(snapshot(back), snapshot(fresh), 'and goes on as it does');
});

// smoothstep with two equal edges, and a width that comes from fwidth can be 0, is a NaN on this GPU, and the bloom spreads it
test('Neon Echo, no edge of the shaders can be as wide as nothing', function () {
  const text = shaders(scene());
  const widths = text.match(/=\s*fwidth\([^;]*;/g) || [];
  assert.ok(widths.length >= 3);
  for (const w of widths) assert.ok(/\+ (1e-4|0\.01)/.test(w), 'a width with no floor: ' + w);
});

// ---- Coming in: what the entrance may hide, and how it goes on when the chapter changes under it ----

/** A show that is only there to be left. */
function another(): Scene {
  return { name: 'Another', kind: 'peak', scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), bloom: 1, story: { drop: 'any' },
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
test('Neon Echo comes in after another show, on the microphone\'s intro of 16 beats: its tubes are seen to catch one by one', function () {
  const me = scene(), first = another(), d = new Director([first, me], 0);
  d.open = true;
  const seen: Array<[number, number, number]> = [];   // the intro's beat, how much of the first tube's light is seen, how many tubes are on
  const step = 138 / 3600;
  let on = false, count = 0;
  for (let beat = 0, prev = -step; beat < 90; prev = beat, beat += step) {
    const a = clock(138, beat, prev, 1 / 60, false);
    d.update(a);
    if (beat < 30 && d.cur.scene !== first && !d.change) d.handOver('Another', a);
    if (!on && beat >= 48 && !d.change) { assert.ok(d.cur.scene === first && d.handOver('Neon Echo', a)); on = true; }
    d.drawSeen(a, function () { /* drawn */ });
    if (!on || d.cur.scene !== me || d.cur.unseen || d.cur.frame.story.chapter !== 'intro') continue;
    const m = me as unknown as { uTubeOn: { value: Float32Array } }, x = moveUniforms(me).light.x;
    // a tube is seen where the entrance lets its own light through, all round it
    const light = TUBE_ORDER.map(function (k) { return m.uTubeOn.value[k] * Math.min(fillAt(x, 0, 1), fillAt(x, 0.99, 1)); });
    const now = light.filter(function (l) { return l === 1; }).length;
    assert.ok(now <= count + 1, 'at beat ' + d.cur.frame.story.beatsIn.toFixed(1) + ' of the intro ' + (now - count) + ' tubes come on in one frame');
    count = Math.max(count, now);
    seen.push([d.cur.frame.story.beatsIn, light[0], now]);
  }
  assert.ok(seen.length > 100 && seen[0][0] < 0.2, 'it was drawn from the start of its intro');
  const caught = seen.filter(function (x) { return x[1] === 1; })[0];
  assert.ok(caught && caught[0] < 2, 'the first tube is on by beat 2 of the intro, not at ' + (caught ? caught[0].toFixed(1) : 'no time'));
  assert.ok(seen.filter(function (x) { return x[0] < 4; }).some(function (x) { return x[2] >= 2; }), 'and a second one within its first bar');
});
/** Plays an own entrance of 12 beats from `from`, in chapter `one`, which gives way to `two` at arrive `at0`. */
function comeIn(one: Story, two: Story, at0: number, each: (s: WireEcho, v: number, light: THREE.Vector4, spill: THREE.Vector3) => void): WireEcho {
  const s = scene(), N = Math.round(12 * 60 / 138 * 60);
  for (let i = 0; i <= N; i++) {
    const v = i / N, b = 32 + i * 138 / 3600;
    s.update(Object.assign(at(138, b, b - 138 / 3600, 1 / 60, v < 1 ? { arrive: v, moment: 'break', own: true, moveBeats: 12 } : {}), { story: v < at0 ? one : two }));
    const u = moveUniforms(s);
    each(s, v, u.light, u.spill);
  }
  return s;
}
test('Neon Echo, the chapter changes while its entrance is under way: nothing that was lit goes dark, nothing dark lights up in one frame', function () {
  const D = [0, 2, 8, 20, 60, 200], CH: Chapter[] = ['intro', 'groove', 'breakdown', 'build', 'peak', 'outro'];
  for (const one of CH.concat('drop')) for (const two of CH) for (const v0 of [0.05, 0.15, 0.27, 0.4, 0.6, 0.9]) {
    let last: number[] | null = null;
    comeIn(tale(one, 0.4), tale(two, 0.4), v0, function (_s, v, light, spill) {
      const now = [light.x, light.z, light.w].concat(D.map(function (d) { return spillAt(spill, d); }));
      if (last) now.forEach(function (n, i) {
        assert.ok(Math.abs(n - last![i]) < 0.2, one + ' to ' + two + ' at arrive ' + v0 + ', at ' + v.toFixed(2) + ': ' + ['the tubes\' fill', 'the glass', 'the sky'].concat(D.map(function (d) { return 'the light at ' + d; }))[i] + ' goes from ' + last![i].toFixed(2) + ' to ' + n.toFixed(2));
      });
      last = now;
    });
  }
});
test('Neon Echo, a drop while its entrance is under way lights everything at once, and it stays lit', function () {
  for (const one of ['groove', 'build', 'breakdown'] as Chapter[]) {
    let struck = false;
    comeIn(tale(one, 0.4), tale('drop', 0), 0.3, function (_s, v, light, spill) { if (v >= 0.3) { struck = true; assert.deepEqual([spill.toArray(), light.toArray()], [[2, 1, 0], [1, 0, 1, 1]]); } });
    assert.ok(struck);
  }
});

// ---- What the fix round's read found ----

test('Neon Echo, a DJ holds the last beat of a build for 16 beats: the next build still has its dark beat', function () {
  const s = scene(), least = function (from: number): number {
    let low = 1;
    dj(s, 16, function (r) { return tale('build', r / 16, 1, 16); }, function (_f, r) { if (r > 15) low = Math.min(low, parts(s).power); }, from);
    return low;
  };
  assert.ok(least(100) < 0.15, 'the first build has it');
  dj(s, 16, function (r) { return tale('build', (15 + r % 1) / 16, 1, 16); }, function () { /* held */ }, 116);
  dj(s, 16, function (r) { return tale('drop', r / 16); }, function () { /* the drop */ }, 132);
  assert.ok(least(148) < 0.15, 'and so has the next');
});
test('Neon Echo, the page stands still for more than a second while it is on: the show goes on where it was', function () {
  const s = scene(), m = s as unknown as { road: number; look: Look; uRainT: { value: number } };
  dj(s, 8, function (r) { return tale('peak', 0.1 + r / 128, 1, 128); }, function () { /* on */ });
  const road = m.road, rain = m.uRainT.value, cam = s.camera.position.clone();
  // one frame for the whole stall: its own time has gone on, its dt is clamped by the page (main.ts)
  s.update(Object.assign(at(138, 112, 108, 0.5, {}), { story: tale('peak', 0.2, 1, 128) }));
  assert.ok(m.road !== 0 && Math.abs(m.road - road) < 40 && m.uRainT.value > rain, 'the street and the rain go on');
  assert.ok(s.camera.position.distanceTo(cam) < 1.5, 'the camera does not jump');
});

// ---- A calm peak: minutes of it on a wall several metres wide in a dark room ----

/** All that makes the whole picture brighter at once, as the shaders and the page get it: [what, now, how much more of it a frame may bring]. */
function wholeLight(s: WireEcho, a: Frame['audio']): Array<[string, number, number]> {
  const m = s as unknown as { w: { uStrike: { value: THREE.Vector4 }; uStreet: { value: THREE.Vector4 }; uHit: { value: THREE.Vector4 }; uEnergy: { value: Float32Array }; uClock: { value: THREE.Vector3 } } };
  return [
    ['the lightning on the world', m.w.uStrike.value.w, 0.03], ['the lit street', m.w.uStreet.value.y, 0.03], ['the kick in the street\'s lights', m.w.uEnergy.value[0], 0.3],
    ['the sign that is struck', m.w.uHit.value.y, 0.5], ['the page\'s bloom', s.bloom * (0.42 + 0.22 * a.beat * a.intensity) / 0.42, 0.08], ['the page\'s colour split', 0.02 * a.beat * a.intensity * s.split, 0.0075],
  ];
}
/** How the street's lights take turns, as its signs get it: [the wave's place, the place of the light up the houses, the right side's share, each half's share]. */
function turns(s: WireEcho): number[] {
  const w = (s as unknown as { w: { uRun: { value: THREE.Vector4 }; uHalf: { value: THREE.Vector2 } } }).w, r = w.uRun.value, h = w.uHalf.value;
  const out = [r.x, r.w, r.y];
  for (let i = 0; i < 24; i++) out.push((h.x === i ? 1 - r.z : 0) + (h.y === i ? r.z : 0));
  return out;
}
/** The largest step any of them makes in a frame (the first two come round at 1). */
function turned(now: number[], last: number[]): number {
  return Math.max(...now.map(function (x, i) { const d = Math.abs(x - last[i]); return i > 1 ? d : 4 * Math.min(d, 1 - d); }));
}
test('Neon Echo, the peak: nothing lights the whole picture in one frame, on no beat, from whatever chapter and at any half beat it comes', function () {
  for (const [from, fd] of WAYS) for (let k = 0; k < 16; k += 0.5) {
    let last: Array<[string, number, number]> | null = null, inPeak = 0, heard = 0, ways: number[] | null = null;
    play(138, 60, [[from, 1.3, fd], ['peak', 4, Math.max(1, fd)]], function (s, f) {
      const now = wholeLight(s, f.audio);
      // (its first two beats glide from the other chapter's light: they are held by the tests of every chapter into every other)
      if (last && f.story.chapter === 'peak' && f.story.beatsIn > 0) now.forEach(function ([what, x, most], i) {
        if (inPeak > 60 || i < 2) assert.ok(x - last![i][1] <= most, from + ' to the peak at beat ' + (k + 1.3) + ' of a phrase, peak beat ' + f.story.beatsIn.toFixed(2) + ': ' + what + ' goes from ' + last![i][1].toFixed(3) + ' to ' + x.toFixed(3));
      });
      if (ways) assert.ok(turned(turns(s), ways) < 0.25, 'the street\'s lights change over in a frame, ' + from + ' to the peak at beat ' + (k + 1.3));
      ways = turns(s);
      if (inPeak > 60 && f.audio.onBeat) heard++;
      if (f.story.chapter === 'peak') inPeak++;
      last = now;
    }, 32 + k);
    assert.ok(heard > 0, from + ' to the peak at beat ' + (k + 1.3) + ': a beat begins while all of it is held');
  }
});
test('Neon Echo, the peak: a frame that takes twice as long, on any beat, lights the whole picture no more suddenly', function () {
  const step = 138 / 3600;
  for (const after of [false, true]) {   // the frame in which the beat begins, or the one after it
    const s = scene();
    play(138, 60, [['peak', 8, 1]], function () { /* on */ }, 32, 0, s);
    let last = wholeLight(s, clock(138, 40 - step, 40 - 2 * step, 1 / 60, false)), prev = 40 - step, began = false, long = 0;
    while (prev < 76) {
      const twice = after ? began : Math.floor(prev + 2 * step) > Math.floor(prev), b = prev + (twice ? 2 : 1) * step, dt = twice ? 2 / 60 : 1 / 60;
      const f = Object.assign(at(138, b, prev, dt, {}), { story: tale('peak', (b - 32) / 128, 1, 128) });
      s.update(f);
      const now = wholeLight(s, f.audio);
      now.forEach(function ([what, x, most], i) { assert.ok(x - last[i][1] <= most, (twice ? 'a long' : 'a') + ' frame at beat ' + b.toFixed(2) + ': ' + what + ' goes from ' + last[i][1].toFixed(3) + ' to ' + x.toFixed(3)); });
      if (twice) long++;
      last = now; began = Math.floor(b) > Math.floor(prev); prev = b;
    }
    assert.ok(long >= 35, 'on every beat, two of them phrase lines: ' + long);
  }
});
test('Neon Echo, the drop: its hit lights the whole night at once, and after it no strike does', function () {
  let hit = 0;
  play(138, 60, [['build', 4, 0], ['drop', 16, 1], ['peak', 40, 1]], function (s, f, fresh) {
    const w = (s as unknown as { w: { uStrike: { value: THREE.Vector4 } } }).w.uStrike.value.w;
    if (f.story.chapter === 'drop' && fresh) hit = w;
    if (f.story.chapter === 'peak' || (f.story.chapter === 'drop' && f.story.beatsIn > 1.5)) assert.ok(w < 0.06, f.story.chapter + ' beat ' + f.story.beatsIn.toFixed(2) + ': ' + w.toFixed(3));
  });
  assert.ok(hit > 1.5, 'the hit is whole: ' + hit);
});
test('Neon Echo, the peak still has the beat: the sign swells on it, and an arc lands on a sign of the street', function () {
  const swell: number[] = [], lit: number[] = [];
  play(138, 60, [['drop', 16, 1], ['peak', 32, 1]], function (s, f) {
    const m = s as unknown as { uHeadGain: { value: number }; w: { uHit: { value: THREE.Vector4 } } };
    if (f.story.chapter !== 'peak' || f.story.beatsIn < 1) return;
    const b = Math.floor(f.audio.beatPos);
    swell[b] = Math.max(swell[b] || 0, m.uHeadGain.value); lit[b] = Math.max(lit[b] || 0, m.w.uHit.value.y);
  });
  const beats = Object.keys(swell).map(Number);
  assert.ok(beats.length >= 30);
  for (const b of beats.slice(1, -1)) { assert.ok(swell[b] > 1.08, 'beat ' + b + ' swells to ' + swell[b]); if (b % 16) assert.ok(lit[b] > 0.6, 'beat ' + b + ' lights a sign: ' + lit[b]); }
});
test('Neon Echo, a DJ loops the end of a phrase of the peak eight times: the street neither flashes nor stays dark, and its lights do not jump', function () {
  const s = scene(), street = function (): number { return (s as unknown as { w: { uStreet: { value: THREE.Vector4 } } }).w.uStreet.value.y; };
  for (const l of shaders(s).split('\n').filter(function (x) { return /uClock\.x/.test(x); })) assert.ok(/floor\(uClock\.x \* 2\.0\)/.test(l), 'the music\'s place jumps with a loop, only the marquees\' lamps, which step, may read it themselves: ' + l.trim());
  for (const loop of [1, 2, 3, 4]) {
    let last = NaN, ways: number[] | null = null;
    dj(s, 12, function (r) { return tale('peak', r / 64); }, function () { /* on */ }, 16);
    // the music's own place jumps back with the loop, then it runs on past it
    for (let i = 0; i * 138 / 3600 < loop * 8 + 4; i++) {
      const r = i * 138 / 3600, q = r < loop * 8 ? r % loop - loop : r - loop * 8, b = 32 + q;
      s.update(Object.assign(at(138, b, i ? b - 138 / 3600 : b, 1 / 60, {}), { t: (28 + r) * 60 / 138, story: tale('peak', (16 + q) / 64) }));
      if (last === last) assert.ok(Math.abs(street() - last) < 0.06, 'a loop of ' + loop + ' beats: from ' + last.toFixed(2) + ' to ' + street().toFixed(2));
      last = street();
      if (ways) assert.ok(turned(turns(s), ways) < 0.25, 'a loop of ' + loop + ' beats, ' + r.toFixed(2) + ' beats in: the lights change over in a frame');
      ways = turns(s);
    }
    assert.equal(street(), 1);
    s.enter();
  }
});

// ---- A long breakdown goes places (awayFor): over the drowned street, before the far shore, and home ----

/** A breakdown of `len` beats (null: nobody knows how long), `t` beats in. */
function calm(t: number, len: number | null, drops = 0): Story {
  return Object.assign(tale('breakdown', len === null ? 1 - Math.exp(-t / 40) : t / len, drops), { beatsIn: t, beatsLeft: len === null ? null : len - t });
}
test('Neon Echo, a long breakdown: it stays for two phrases, sets out on phrase lines only, and is home before the build', function () {
  for (let len = 16; len <= 600; len += 4) {
    let last = [0, 0], over = 0, shore = 0;
    const say = 'a breakdown of ' + len + ' beats';
    for (let t = 0; t <= len; t += 0.25) {
      const now = awayFor(calm(t, len)), sum = now[0] + now[1];
      assert.ok(now[0] >= 0 && now[1] >= 0 && sum <= 1 + 1e-9, say + ' at ' + t + ': ' + now);
      assert.ok(Math.max(Math.abs(now[0] - last[0]), Math.abs(now[1] - last[1])) < 0.02, say + ': it moves by itself and not in a jump, at ' + t);
      if (t <= 32 || t >= len - 8) assert.equal(sum, 0, say + ': home at ' + t);
      if ((now[0] !== last[0] || now[1] !== last[1]) && awayFor(calm(t - 0.5, len)).join() === last.join()) assert.equal((t - 0.25) % 16, 0, say + ' sets out at ' + (t - 0.25));
      if (now[0] === 1) over += 0.25;
      if (now[1] === 1) shore += 0.25;
      last = now;
    }
    assert.ok(len < 120 ? over + shore === 0 : over >= 15.9, say + ' is ' + over + ' beats over the drowned street');
    assert.ok(len < 200 ? shore === 0 : shore >= 31.9, say + ' is ' + shore + ' beats before the far shore');
  }
  for (const c of CHAPTERS) if (c !== 'breakdown') for (const p of PS) assert.deepEqual(awayFor(tale(c, p, 1, 240)), [0, 0], c);
});
test('Neon Echo, a breakdown whose length nobody knows goes round: over the street, to the shore, home, for as long as it lasts', function () {
  let last = [0, 0], been = '';
  for (let t = 0; t <= 600; t += 0.25) {
    const now = awayFor(calm(t, null));
    assert.ok(Math.max(Math.abs(now[0] - last[0]), Math.abs(now[1] - last[1])) < 0.02, 'at ' + t);
    const at = now[0] === 1 ? 'o' : now[1] === 1 ? 's' : now[0] + now[1] === 0 ? 'h' : '';
    if (at && been[been.length - 1] !== at) been += at;
    last = now;
  }
  assert.equal(been, 'hoshosho');
});
test('Neon Echo, a breakdown\'s first two phrases, and all of a short one, are what they were', function () {
  for (const d of [0, 1]) {
    // as told before it went anywhere: the numbers of the look a breakdown changes with its progress, and the ones it holds
    for (const [len, upTo] of [[16, 16], [32, 32], [64, 64], [112, 112], [240, 32], [272, 32]]) for (let t = 0; t <= upTo; t += 4) {
      const l = look(calm(t, len, d)), p = t / len;
      const was = { rain: 0.32 + 0.3 * p, storm: 0.4 + 0.3 * p, mist: 0.8, chop: 0.1, trail: 1 - 0.45 * p, lift: 0.45, flow: 0.7, water: 1, smoke: 1, poles: d ? 0 : 0.84 - 0.34 * p, sunk: 0, fog: 0 };
      for (const k of Object.keys(was) as Array<keyof typeof was>) assert.ok(Math.abs(l[k] - was[k]) < 1e-12, len + ' beats, at ' + t + ': ' + k + ' is ' + l[k] + ', it was ' + was[k]);
      assert.ok(l.over === 0 && l.shore === 0);
    }
  }
});
/** Plays a breakdown of `len` beats from beat `from` to beat `to` on. */
function drift(s: WireEcho, len: number | null, from: number, to: number, drops: number, clock0: number, each: (s: WireEcho, t: number) => void, fps = 60): void {
  const step = 138 / 60 / fps;
  for (let i = 0; from + i * step < to; i++) {
    const b = clock0 + i * step;
    s.update(Object.assign(at(138, b, b - step, 1 / fps, {}, true), { story: calm(from + i * step, len, drops) }));
    each(s, from + i * step);
  }
}
test('Neon Echo, a long breakdown lights the night less often than one that stays: no flash away from home, nor on the way back', function () {
  const strikes = function (len: number | null, to: number): number[] {
    const at: number[] = [];
    drift(scene(), len, 0, to, 0, 64, function (s, t) {
      const m = s as unknown as { bolts: Array<{ age: number }>; look: Look };
      if (m.bolts.some(function (b) { return b.age === 0; })) { at.push(Math.round(t)); assert.ok(m.look.over + m.look.shore <= 0.02, 'a breakdown of ' + len + ' beats: a flash at beat ' + t.toFixed(1) + ' while it is away'); }
    });
    return at;
  };
  assert.deepEqual(strikes(112, 112), [64, 80, 96], 'one that stays has its glow in the clouds');
  for (const len of [128, 160, 240, 272]) assert.deepEqual(strikes(len, len), [], 'a breakdown of ' + len + ' beats');
  assert.deepEqual(strikes(null, 300), [32, 240, 256, 272], 'one that goes round: at home alone');
});
test('Neon Echo, a long breakdown: where the sign is out of the water the whole word is in the picture, and never small', function () {
  for (const len of [128, 240, 272, null]) for (const d of [0, 1]) {
    const v = new THREE.Vector3(), least = { wide: 9 }, say = 'a breakdown of ' + len + ' beats after ' + d + ' drops';
    drift(scene(), len, 0, len || 300, d, 64, function (s, t) {
      if ((s as unknown as { look: Look }).look.sunk > 0.05) return;
      const m = (s as unknown as { body: THREE.Mesh }).body.matrix;
      const [l, r] = [-5, 5].map(function (x) { return v.set(x, 0, 0).applyMatrix4(m).project(s.camera).toArray(); });
      for (const e of [l, r]) assert.ok(Math.abs(e[0]) < 0.8 && Math.abs(e[1]) < 0.6, say + ' at ' + t.toFixed(1) + ': an end of the word is at ' + e[0].toFixed(2) + ', ' + e[1].toFixed(2));
      least.wide = Math.min(least.wide, (r[0] - l[0]) / 2);
    }, 12);
    assert.ok(least.wide > 0.18, say + ': the word is ' + (100 * least.wide).toFixed(0) + '% of the picture');
  }
});
/** The largest step in a frame of all that is seen of the look and the camera. */
function steps(): { see: (s: WireEcho, say: string) => void } {
  let last: { [k: string]: number } | null = null;
  return { see: function (s, say) {
    const now = shown(s);
    if (last) for (const k of Object.keys(now)) assert.ok(Math.abs(now[k] - last[k]) < 0.13, say + ': ' + k + ' goes from ' + last[k].toFixed(3) + ' to ' + now[k].toFixed(3) + ' in a frame');
    last = now;
  } };
}
test('Neon Echo, into a long breakdown anywhere in it from every chapter, out of it early into every other, at every half beat: nothing jumps', function () {
  for (const [c, d] of WAYS) for (let k = 0; k < 16; k++) {
    const into = 15 * k + 0.5 * (k % 2) + 0.25, st = steps(), s = scene(), say = c + ' into beat ' + into + ' of a breakdown';
    play(138, 60, [[c, 1.2, d]], function (x) { st.see(x, c); }, 32 + k / 2, 0, s);
    drift(s, 240, into, into + 4, d, 33.2 + k / 2, function (x) { st.see(x, say); });
    finite(s, say);
    if (c === 'drop') continue;   // a drop is a cut
    const back = steps(), t = scene();
    drift(t, 240, into, into + 1.2, d, 32 + k / 2, function (x) { back.see(x, 'a breakdown from beat ' + into); });
    play(138, 60, [[c, 4, d]], function (x) { back.see(x, 'beat ' + into + ' of a breakdown into ' + c); }, 33.2 + k / 2, 0, t);
    finite(t, 'into ' + c);
  }
});
test('Neon Echo, a cue back into a long breakdown: it glides to where the music is, and is there within two phrases', function () {
  for (const [from, to] of [[200, 0], [180, 40], [100, 8], [90, 150]]) {
    const s = scene(), st = steps(), say = 'from beat ' + from + ' to beat ' + to;
    drift(s, 240, from - 40, from, 0, 32, function (x) { st.see(x, say); });
    drift(s, 240, to, to + 32, 0, 72, function (x) { st.see(x, say); });
    const m = s as unknown as { look: Look }, want = awayFor(calm(to + 32, 240));
    assert.ok(Math.abs(m.look.over - want[0]) < 0.12 && Math.abs(m.look.shore - want[1]) < 0.12, say + ': ' + m.look.over.toFixed(2) + ', ' + m.look.shore.toFixed(2) + ' where the music is at ' + want);
  }
});
test('Neon Echo, a drop out of the middle of a long breakdown: its first frame is all the drop\'s', function () {
  for (const t of [90, 170]) {
    const s = scene(), f = scene(), one = tale('drop', 0, 1);
    drift(s, 240, t - 20, t, 0, 32, function () { /* away */ });
    s.update(Object.assign(at(138, 52, 51.96, 1 / 60, {}), { story: one }));
    f.update(Object.assign(at(138, 52, 51.96, 1 / 60, {}), { story: one }));
    const a = shown(s), b = shown(f);
    for (const k of ['over', 'shore', 'tilt', 'camY', 'camZ', 'fov', 'headY']) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, 'from beat ' + t + ': ' + k + ' is ' + a[k] + ', of a fresh one ' + b[k]);
  }
});
