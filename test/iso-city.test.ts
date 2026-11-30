// Iso City: its shader uses no GLSL built-in in a way whose result GLSL ES leaves undefined, and its
// update() never throws and keeps every uniform finite and bounded, whatever the page feeds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { IsoCity } from '../src/visualizer/scenes/iso-city';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import * as THREE from 'three';

/** The scene's own GLSL: what ShaderScene puts after its shared prefix. */
function ownGlsl(s: IsoCity): string {
  const marker = 'varying vec2 vUv;\n';
  const src = s.material.fragmentShader;
  return src.slice(src.indexOf(marker) + marker.length).replace(/\/\/[^\n]*/g, ''); // without its comments
}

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

/** Do the first two arguments fail to rise? Names in them are set to positive values (they are widths and
 *  scales); an edge that cannot be evaluated that way counts as failing, so edges stay simple enough to check. */
function descending(a: string[]): boolean {
  if (/^float /.test(a[0])) return false;   // the function's own declaration
  return [1, 0.37, 2.5].some(function (x) {
    try {
      const e0 = Function('return (' + a[0].replace(/[A-Za-z_][\w.]*/g, String(x)) + ');')() as number;
      const e1 = Function('return (' + a[1].replace(/[A-Za-z_][\w.]*/g, String(x)) + ');')() as number;
      return !(e0 < e1);
    } catch (e) { return true; }
  });
}

// The class: built-ins whose result GLSL ES leaves undefined for some arguments.
const UNDEFINED_USES: Array<{ name: string; bad: (args: string[]) => boolean; why: string }> = [
  {
    name: 'smoothstep',
    // edge0 >= edge1 is undefined: write a falling edge as sdown(lo, hi, x). The edges are evaluated with
    // every name in them set to a positive value (they are widths and scales); an edge that cannot be
    // evaluated that way counts as bad, so edges stay simple enough to check.
    bad: function (a) { return !(a[0] === 'lo' && a[1] === 'hi') && descending(a); },   // sdown's own body is checked at its calls
    why: 'edge0 >= edge1',
  },
  { name: 'sdown', bad: descending, why: 'lo >= hi (sdown(lo, hi, x) falls from 1 at lo to 0 at hi)' },
  {
    name: 'pow',
    // a negative base is undefined: the base must be visibly non-negative (max, abs, clamp, a literal,
    // or a sum with a positive literal of something clamped at 0)
    bad: function (a) { return !/^(max|abs|clamp|exp|\(c \+ 0\.055\))/.test(a[0]) && isNaN(Number(a[0])); },
    why: 'base can be negative',
  },
  {
    name: 'normalize',
    // a zero vector is undefined: only fixed, non-zero vectors may be normalized; gradients go through safeNormal
    bad: function (a) { return !/^uLight - dir$/.test(a[0]); },
    why: 'argument can be zero',
  },
];

test('Iso City: no GLSL built-in is used where GLSL ES leaves its result undefined', function () {
  const src = ownGlsl(new IsoCity());
  assert.ok(src.length > 1000, 'found the scene\'s GLSL');
  for (const rule of UNDEFINED_USES) {
    for (const args of calls(src, rule.name)) {
      assert.ok(!rule.bad(args), rule.name + '(' + args.join(', ') + '): ' + rule.why);
    }
  }
});

function audio(o: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.8, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, o);
}

const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.3, 0.5, 0.7), c: new THREE.Color(0, 0, 0) };

interface Row { name: string; frames: Array<{ a: Partial<AudioFrame>; travel: number; beats: number; variant: number; dt: number }> }

const ROWS: Row[] = [
  { name: 'no audio at all: bpm 0, dt 0, intensity 0, no signal', frames: Array.from({ length: 5 }, function () {
    return { a: { bpm: 0, dt: 0, intensity: 0, hasSignal: false, beatPhase: 0 }, travel: 0, beats: 0, variant: 0, dt: 0 };
  }) },
  { name: 'a long stall (dt 0.5) in a breakdown, after hours of phrases', frames: Array.from({ length: 5 }, function (_, i) {
    return { a: { breakdown: true, intensity: 0.1, dt: 0.5 }, travel: i * 0.2, beats: i, variant: 1e6 + i, dt: 0.5 };
  }) },
  { name: 'the director wraps travel at 4096 beats', frames: [4095.5, 4095.8, 0.1, 0.4].map(function (tr, i) {
    return { a: { onKick: i === 2, kick: 1, beat: 1 }, travel: tr, beats: 100 + i, variant: 3, dt: 1 / 60 };
  }) },
  { name: 'a drop after a breakdown, beats far past the 64-beat wrap', frames: [true, true, false, false].map(function (bd, i) {
    return { a: { breakdown: bd, onDrop: i === 2, dropFlash: i >= 2 ? 1 : 0, onKick: i === 3, intensity: bd ? 0.1 : 1, beatPos: 1e7 + i + 0.37, beatPhase: 0.37 }, travel: i, beats: 1e7 + i, variant: 7, dt: 1 / 60 };
  }) },
];

function finiteUniforms(s: IsoCity): void {
  const u = s.material.uniforms;
  for (const k of ['uRot', 'uPan', 'uLight', 'uAnchor', 'uCam', 'uWave', 'uRing2', 'uLand']) {
    const v = u[k].value as { toArray(): number[] };
    for (const x of v.toArray()) assert.ok(Number.isFinite(x), k + ' has ' + x);
  }
}

for (const row of ROWS) {
  test('Iso City update(): ' + row.name, function () {
    const s = new IsoCity();
    s.resize(0, 0);
    s.enter();
    for (const fr of row.frames) {
      const f: Frame = { audio: audio(fr.a), t: 0, beats: fr.beats, travel: fr.travel, dt: fr.dt, colors, variant: fr.variant };
      s.update(f);
      finiteUniforms(s);
      const u = s.material.uniforms;
      const land = u.uLand.value as THREE.Vector4;
      assert.ok(land.w >= 0 && land.w < 64, 'beats mod 64 is bounded: ' + land.w);
      const pan = u.uPan.value as THREE.Vector3;
      assert.ok(Math.abs(pan.x) < 40 && Math.abs(pan.z) < 40, 'the view stays near the city tile: ' + pan.toArray());
      const anchor = u.uAnchor.value as THREE.Vector3;
      assert.ok(anchor.y > 1.5 && anchor.y < 6, 'the logo hovers between its plaza and the rooftops: ' + anchor.y);
    }
  });
}

// Everything that moves on the beat follows the music's beat clock: the same live beat with two different
// scene beat counts (the scene came on at a different moment) moves nothing.
test('Iso City update(): beat moves follow the music\'s clock, not the scene\'s own count', function () {
  const a = new IsoCity(), b = new IsoCity();
  a.enter(); b.enter();
  for (let i = 0; i < 40; i++) {
    const beatPos = 100 + i * 0.13;
    const fa = audio({ beatPos: beatPos, beatPhase: beatPos % 1, barPhase: (beatPos / 4) % 1, beat: Math.exp(-(beatPos % 1) * 4), onKick: i % 8 === 0, kick: 1 });
    const fb = audio({ beatPos: beatPos, beatPhase: beatPos % 1, barPhase: (beatPos / 4) % 1, beat: Math.exp(-(beatPos % 1) * 4), onKick: i % 8 === 0, kick: 1 });
    a.update({ audio: fa, t: i / 60, beats: i * 0.13, travel: i * 0.1, dt: 1 / 60, colors, variant: 2 });
    b.update({ audio: fb, t: i / 60, beats: i * 0.13 + 0.4, travel: i * 0.1, dt: 1 / 60, colors, variant: 2 });
    for (const k of ['uWave', 'uRing2', 'uLand', 'uCam', 'uRot', 'uLight']) {
      assert.deepEqual((a.material.uniforms[k].value as { toArray(): number[] }).toArray(),
        (b.material.uniforms[k].value as { toArray(): number[] }).toArray(), k + ' moved with the scene\'s own beat count');
    }
  }
});

// A second onset soon after a kick (a snare, a double hit) starts a new ring and never snaps away the one on
// screen: the old ring carries on, running out and fading, in the second slot.
test('Iso City update(): a double hit keeps the ring that is on screen', function () {
  const s = new IsoCity();
  s.enter();
  const dt = 1 / 60;
  let before: number[] = [];
  for (let i = 0; i <= 13; i++) {
    const onKick = i === 1 || i === 13;          // a kick, then a second onset 0.2 s later
    s.update({ audio: audio({ onKick: onKick, kick: 1, beatPos: 100 + i * dt * 2.1, dt: dt }), t: i * dt, beats: i * dt * 2.1, travel: i * dt * 2, dt: dt, colors, variant: 0 });
    const w = (s.material.uniforms.uWave.value as THREE.Vector4).toArray();
    if (i === 12) before = w;
    if (i === 13) {
      const r2 = (s.material.uniforms.uRing2.value as THREE.Vector2).toArray();
      assert.ok(before[1] > 0.2, 'the first ring is still strong on screen: ' + before[1]);
      assert.ok(Math.abs(r2[0] - before[0]) < 0.5, 'the old ring carries on from its radius: ' + r2[0] + ' vs ' + before[0]);
      assert.ok(Math.abs(r2[1] - before[1]) < 0.05, 'the old ring keeps its strength: ' + r2[1] + ' vs ' + before[1]);
      assert.ok(w[0] < 0.5, 'and a new ring starts under the logo: ' + w[0]);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Its own exit and entrance (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): the city sinks into
// the ground from the edges in to the logo, and rises out of it round the logo. What the contract asks of it:
//  - while no own move plays it is exactly the usual show (the move's uniforms at rest, whatever exit/arrive say);
//  - a move is a pure function of exit / arrive: a change called off leaves the show exactly where it was;
//  - a whole move is finite and bounded at any tempo, with dt 0 and a stall, and ends on exactly the usual show;
//  - the front spans what the camera sees (all of it sunk at one end, all of it standing at the other), and no
//    block of the city stands up or sinks in one frame, even in a drop's one beat at 174 BPM.

const OWN = ['uRot', 'uPan', 'uLight', 'uAnchor', 'uCam', 'uWave', 'uRing2', 'uLand', 'uFront', 'uMove'];

/** An Iso City entered at a fixed place in the city (enter() picks a random one). */
function pinned(): IsoCity {
  const s = new IsoCity();
  s.resize(1920, 1080);
  s.enter();
  const q = s as unknown as { panX: number; panZ: number };
  q.panX = 3; q.panZ = 5;
  return s;
}
/** The scene's own uniforms, as numbers. */
function own(s: IsoCity): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of OWN) out[k] = (s.material.uniforms[k].value as { toArray(): number[] }).toArray();
  return out;
}
/** The music's clock at `beat` (bpm), as the page's audio frame has it. */
function clock(bpm: number, beat: number, dt: number, breakdown: boolean): AudioFrame {
  const bi = Math.floor(beat);
  return audio({ time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: beat - bi, beatIndex: bi,
    beatInBar: bi % 4, barPhase: ((bi % 4) + beat - bi) / 4, beat: Math.exp(-(beat - bi) * 5), breakdown: breakdown,
    intensity: breakdown ? 0.15 : 0.9, onKick: !breakdown && beat - bi < dt * bpm / 60 });
}
/** A frame of the show `beat` beats into the music at `bpm`, with the change fields given. */
function at(bpm: number, beat: number, dt: number, change: Partial<Frame>, breakdown = false): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt, breakdown), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9,
    dt: dt, colors, variant: 2 }, AT_REST, change);
}

test('Iso City declares its own moves where the contract allows them, and the push at a phrase or a return', function () {
  const m = new IsoCity().moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: 'push', phrase: 'push' });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' },
    return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': the uniforms are exactly those of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own break entrance at its last frame (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 12 }],
  ['an own frame with nonsense in it (NaN)', { exit: NaN, arrive: NaN, moment: 'phrase', own: true, moveBeats: NaN }],
];
for (const [name, change] of RESTS) {
  test('Iso City at rest, ' + name + ': exactly its usual picture', function () {
    const a = pinned(), b = pinned();
    for (let i = 0; i < 4; i++) {
      a.update(at(128, 20 + i / 30, 1 / 60, {}));
      b.update(at(128, 20 + i / 30, 1 / 60, change));
      assert.deepEqual(own(b), own(a), 'frame ' + i);
    }
    // and the move's own uniforms are at home: the shader skips the move
    assert.deepEqual(own(a).uFront, [0, 0, 0, 0]);
    assert.deepEqual(own(a).uMove, [0, 0, 0, 0]);
  });
}

// A change that runs back (a breakdown called off, an entrance called off or interrupted) leaves the show exactly
// where it would have been had it never moved: from the frame its value is home again, every uniform, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number, boolean]> = [
  ['its exit at a breakdown, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6, true],
  ['its entrance on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4, false],
  ['its entrance at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 12 }; }, 0.4, true],
  ['its entrance on a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4, false],
  ['its entrance at a phrase, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'phrase', own: true, moveBeats: 6 }; }, 0.4, false],
];
for (const [name, change, peak, bd] of RUN_BACK) {
  test('Iso City runs back cleanly: ' + name, function () {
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
      still.update(at(128, beat, 1 / 60, {}, bd));
      moved.update(at(128, beat, 1 / 60, c, bd));
      if (i > 0 && i < 2 * N && JSON.stringify(own(moved)) !== JSON.stringify(own(still))) differed = true;
      if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(own(moved), own(still), 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// What the camera sees, from the uniforms alone (not from the scene's own sums): the ground under a grid of points
// of the picture, at the heights the city's surface can be seen at. The shader: from = uRot * (uv * zoom, 0) + uPan,
// along uRot's third column.
const ASPECT = 16 / 9;
function seenGround(u: Record<string, number[]>): Array<[number, number]> {
  const r = u.uRot, pan = u.uPan, zoom = u.uCam[0];
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 8; j++) for (const y of [-0.5, 0, 1, 2, 3, 4.6]) {
    const su = (i / 12 - 0.5) * ASPECT * zoom, sv = (j / 8 - 0.5) * zoom;
    const px = pan[0] + r[0] * su + r[3] * sv, py = pan[1] + r[1] * su + r[4] * sv, pz = pan[2] + r[2] * su + r[5] * sv;
    const t = (py - y) / -r[7];
    out.push([px + r[6] * t, pz + r[8] * t]);
  }
  return out;
}
/** The shader's cityRise() as the city's drawn height: how much of it stands (with the front's lift) at a ground point. */
function standing(u: Record<string, number[]>, g: [number, number]): number {
  const f = u.uFront;
  if (!(f[3] > 0)) return 1;
  const s = Math.min(1, Math.max(0, (f[2] - Math.hypot(g[0] - f[0], g[1] - f[1])) / f[3]));
  return s * s * (3 - 2 * s) * (1 + 0.45 * Math.min(6.75 * s * s * (1 - s) * u.uMove[2], 1));
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: every uniform finite, the move's values
// in their bounds, its end exactly the show's usual picture; the front spans what the camera sees, and no part of
// the city it sees stands up or sinks too far in one frame.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; perFrame: number }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8, perFrame: 0.1 },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1, perFrame: 0.45 },
  { name: 'entrance at a breakdown', moment: 'break', side: 'arrive', beats: 12, perFrame: 0.1 },
  { name: 'entrance on a return (fitted into 1.71 beats beside an own exit)', moment: 'return', side: 'arrive', beats: 12 / 7, perFrame: 0.3 },
  { name: 'entrance at a phrase', moment: 'phrase', side: 'arrive', beats: 6, perFrame: 0.15 },
];
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Iso City, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): bounded, ends at home', function () {
      const bd = m.moment === 'break';
      const s = pinned(), ref = pinned();
      const spb = 60 / bpm;
      let beat = 16, step = 0, shown = 0, worst = 0;
      let prev: Record<string, number[]> | null = null;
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
        s.update(at(bpm, beat, dt, change, bd));
        ref.update(at(bpm, beat, dt, {}, bd));
        const u = own(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        if (done) { assert.deepEqual(u, own(ref), 'at home after the move, frame ' + i); prev = null; continue; }
        const [, , radius, width] = u.uFront;
        assert.ok(width > 0 && radius >= 0 && radius < 40, 'front ' + u.uFront);
        assert.ok(u.uMove.every(function (x) { return x >= 0 && x <= 1; }), 'move ' + u.uMove);
        // the move's ends: all of the city it sees sunk at exit 1 / arrive 0, all of it standing near exit 0 / arrive 1
        const fall = m.side === 'exit' ? v : 1 - v;
        const seen = seenGround(u).map(function (g) { return standing(u, g); });
        if (fall === 1) assert.ok(seen.every(function (h) { return h === 0; }), 'all sunk at the end of the move');
        if (fall <= 0.01) assert.ok(seen.every(function (h) { return h > 0.98; }), 'all standing at its start: ' + Math.min.apply(null, seen));
        if (seen.some(function (h) { return h < 0.5; })) shown++;
        // no block of the city stands up (or sinks) in one frame: the drawn height at any place in the picture moves
        // at most perFrame of the city's height a frame (each frame's own ground under that place: the city slides
        // under the camera and wraps at its 16-unit period, and the front goes with the camera)
        if (prev && dt > 0 && dt < 0.1) {
          const gp = seenGround(prev), gu = seenGround(u);
          for (let k = 0; k < gu.length; k++) worst = Math.max(worst, Math.abs(standing(u, gu[k]) - standing(prev, gp[k])));
        }
        prev = u;
      }
      assert.ok(shown > 0, 'the move showed at all');
      assert.ok(worst <= m.perFrame, 'the city moved ' + worst.toFixed(3) + ' of its height in one frame (at most ' + m.perFrame + ')');
    });
  }
}
