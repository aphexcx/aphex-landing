// Iso City: its shader uses no GLSL built-in in a way whose result GLSL ES leaves undefined, and its
// update() never throws and keeps every uniform finite and bounded, whatever the page feeds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { IsoCity } from '../src/visualizer/scenes/iso-city';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';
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
