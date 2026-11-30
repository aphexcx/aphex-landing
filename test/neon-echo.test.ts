// Neon Echo's own exit and entrance (transitions-interface.md): the sign STRIKES as it comes in (its tubes light one by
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
import { WireEcho, dustAt, fillAt, spill2, spillAt, strikeAt } from '../src/visualizer/scenes/neon-echo';
import { LETTER_CENTERS } from '../src/visualizer/logo';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';

function colors() {
  return { a: new THREE.Color(1, 0.3, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };
}
/** The music's clock at `beat` (bpm) as the page's audio frame has it, its events on the frame they happen. */
function clock(bpm: number, beat: number, prev: number, dt: number, breakdown: boolean): Frame['audio'] {
  const bi = Math.floor(beat), ph = beat - bi;
  const crossed = Math.floor(prev) !== bi;
  const int = breakdown ? 0.2 : 0.9;
  return {
    time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: ((((bi % 4) + 4) % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: breakdown ? 0 : 0.8 * Math.exp(-ph * 8),
    bass: 0.5, mid: 0.5, high: 0.4, level: 0.5, intensity: int, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: breakdown,
    onBeat: crossed, onKick: crossed && !breakdown, onBar: crossed && bi % 4 === 0, onPhrase: false, onDrop: false, onBreakdown: false,
  } as unknown as Frame['audio'];
}
/** A frame of the show `beat` beats into its groove at `bpm`, with the change fields given (none: at rest). */
function at(bpm: number, beat: number, prev: number, dt: number, change: Partial<Frame>, breakdown = false): Frame {
  return Object.assign({ audio: clock(bpm, beat, prev, dt, breakdown), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt: dt,
    colors: colors(), variant: 5 }, AT_REST, change);
}

function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof Float32Array ? Array.from(v)
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b]
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements)
    : [];
}
/** Everything the show draws with: every uniform of every material, the bollards' instances, the body, the camera. */
function snapshot(s: WireEcho): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  let i = 0;
  s.scene.traverse(function (o) {
    const n = 'o' + (i++) + '.';
    const m = (o as THREE.Mesh).material;
    if (m instanceof THREE.ShaderMaterial) for (const k of Object.keys(m.uniforms)) out[n + k] = numbers(m.uniforms[k].value);
    if (m instanceof THREE.MeshBasicMaterial) out[n + 'color'] = numbers(m.color);
    if (o instanceof THREE.InstancedMesh) {
      out[n + 'im'] = Array.from(o.instanceMatrix.array as Float32Array);
      out[n + 'ic'] = o.instanceColor ? Array.from(o.instanceColor.array as Float32Array) : [];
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
  assert.deepEqual(m.exit, { return: { own: 3, under: 'add' }, phrase: { own: 3, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': everything it draws with is that of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'drop', own: false, moveBeats: 1 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'break', own: false, moveBeats: 16 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'return', own: true, moveBeats: 3 }],
  ['its own phrase exit at its first frame (exit 0)', { exit: 0, moment: 'phrase', own: true, moveBeats: 3 }],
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
  ['its gather at a phrase, exit 0 to 0.6 and back', function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 3 }; }, 0.6, false],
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
  { name: 'gather at a phrase', moment: 'phrase', side: 'exit', beats: 3 },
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
  ['exit past 1', { exit: 1.7, moment: 'phrase', own: true, moveBeats: 3 }],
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
// tubes and their white-hot point (fillAt / strikeAt, WIRE_FS's formulas), the trail and the floor's lights and band
// (spill2, MOVE's), the bollards' colours as drawn, the glass with its pool and the dust it lights (uLight.z), the sky
// (uLight.w). Exact at rest, gone when gone, and never ahead of what it belongs to: the trail and the glass light only
// from the sign's tubes, and the light always spreads out from the sign (or closes in on it) in order.
const PHASES = Array.from({ length: 100 }, function (_, i) { return i / 100; });
const US = [0, 0.001, 0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1];
const DS = [0, 0.5, 1, 1.2, 2, 3, 5, 8, 12, 20, 35, 60, 120, 300];
interface Layers { tubesMin: number; tubesMax: number; hot: number; trail: number[]; crest: number; bollards: number; bollardsUsual: boolean; glass: number; sky: number; dustFar: number; dustUsual: number }
function bollardColors(s: WireEcho): number[] {
  const m = s as unknown as { pillars: THREE.InstancedMesh; pillarsMirror: THREE.InstancedMesh };
  return Array.from(m.pillars.instanceColor!.array as Float32Array).concat(Array.from(m.pillarsMirror.instanceColor!.array as Float32Array));
}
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
  const bc = bollardColors(s), br = bollardColors(ref);
  return { tubesMin, tubesMax, hot, trail, crest, bollards: Math.max.apply(null, bc), bollardsUsual: JSON.stringify(bc) === JSON.stringify(br), glass: light.z, sky: light.w,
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
  assert.ok(l.bollardsUsual && l.glass === 1 && l.sky === 1, say + ': the bollards, the glass and the sky as usual');
};
const DARK_NIGHT: Check = function (l, say) {
  assert.ok(l.tubesMax === 0 && l.hot === 0, say + ': every tube dark (max ' + l.tubesMax + '), no white-hot point (' + l.hot + ')');
  assert.ok(l.trail.every(function (x) { return x === 0; }) && l.crest === 0, say + ': no trail, no floor light, no band');
  assert.ok(l.bollards === 0 && l.glass === 0 && near(l.sky, 0.55), say + ': the bollards and the glass dark, the sky dim (' + l.sky + ')');
};
const BRIGHT_ON_BLACK: Check = function (l, say) {
  assert.ok(l.tubesMin === 1 && l.hot === 0, say + ': the tubes full');
  assert.ok(l.trail.every(function (x) { return x === 0; }) && l.crest === 0 && l.bollards === 0, say + ': the world dark');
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
  ['the gather at a phrase done (exit 1)', { exit: 1, moment: 'phrase', own: true, moveBeats: 3 }, BRIGHT_ON_BLACK],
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
