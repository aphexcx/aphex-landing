// The Cyber Fuji scene tells its story: any chapter can follow any other at any moment and can hold for minutes; the
// logo is small until the drop and wider than the mountain from then on, and always in the picture; what lands on the
// beat follows the music's clock; nothing flashes faster than the beat; its own exit works from every chapter and runs
// back cleanly; every uniform stays finite.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bangOf, blur, CENTRE_Z, CyberFuji, erode, FOOT, gather, HUGE, hushOf, logoTurn, Look, lookOf, moonShade, mountain, N, nightOf, ringOf, ROUND, sample, SUMMIT, surgeOf, vnoise } from '../src/visualizer/scenes/cyber-fuji';
import { LOGO_WIDTH } from '../src/visualizer/logo';
import { AT_REST, Frame, Moment, PALETTES, Scene, U } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { plan } from '../src/visualizer/transitions';
import { BEAT, Cdj, ms, named, Rig } from './cdj';

// ---------------------------------------------------------------- frames
function colors(i = 1): Frame['colors'] {
  const p = PALETTES[i];
  return { a: new THREE.Color(p.a), b: new THREE.Color(p.b), c: new THREE.Color(p.c) };
}
function story(chapter: Chapter, over: Partial<Story> = {}): Story {
  const late = chapter === 'drop' || chapter === 'peak' || chapter === 'outro';
  return Object.assign({}, STORY_AT_REST, { chapter, p: 0.5, beatsIn: 8, drops: late ? 1 : 0 }, over);
}
/** The music's clock at `beat`, as the page's audio frame has it. */
function clock(bpm: number, beat: number, dt: number, over: Record<string, unknown> = {}): Frame['audio'] {
  const bi = Math.floor(beat), ph = beat - bi;
  return Object.assign({
    time: beat * 60 / bpm, dt, bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: ((((bi % 4) + 4) % 4) + ph) / 4,
    beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 4.3), bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as unknown as Frame['audio'];
}
function frame(bpm: number, beat: number, dt: number, s: Story, over: Partial<Frame> = {}): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt), t: beat * 60 / bpm, beats: beat, travel: beat, dt, colors: colors(), variant: 0, story: s }, AT_REST, over);
}
/** A scene with enter()'s random pick pinned, so that two of them draw the same frames alike. */
function pinned(seed = 0): CyberFuji {
  const s = new CyberFuji();
  enter(s, seed);
  s.resize(1920, 1080);
  return s;
}
function enter(s: CyberFuji, seed: number): void {
  const r = Math.random;
  Math.random = function () { return (seed + 0.5) / 1000; };
  try { s.enter(); } finally { Math.random = r; }
}
/** Every number the scene hands the GPU (its own uniforms, each once), and where its camera and its things stand. */
function numbers(s: CyberFuji): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  let n = 0;
  s.scene.updateMatrixWorld(true);
  s.camera.updateMatrixWorld(true);
  s.scene.traverse(function (o) {
    out['at ' + n] = o.matrixWorld.toArray();
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m && m.uniforms) {
      for (const k of Object.keys(m.uniforms)) {
        if (k in U) continue;
        const v = m.uniforms[k].value as unknown;
        if (typeof v === 'number') out[n + ' ' + k] = [v];
        else if (v instanceof THREE.Color) out[n + ' ' + k] = [v.r, v.g, v.b];
        else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4) out[n + ' ' + k] = v.toArray();
      }
    }
    n++;
  });
  out.camera = s.camera.matrixWorld.toArray().concat(s.camera.projectionMatrix.toArray());
  return out;
}
function broken(s: CyberFuji): string[] {
  const n = numbers(s);
  return Object.keys(n).filter(function (k) { return n[k].some(function (x) { return !Number.isFinite(x); }); });
}
/** A uniform of the scene by its name (the same object in every material that has it). */
function uniform(s: CyberFuji, name: string): number[] {
  let v: unknown = null;
  s.scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.uniforms && m.uniforms[name]) v = m.uniforms[name].value; });
  assert.ok(v !== null, 'the scene has ' + name);
  return typeof v === 'number' ? [v] : v instanceof THREE.Color ? [v.r, v.g, v.b] : (v as THREE.Vector4).toArray();
}
/** Plays a chapter for `seconds` at 60 frames a second from `beat` on; `each` sees every frame. Returns the last beat. */
function play(s: CyberFuji, bpm: number, beat: number, seconds: number, at: (beatsIn: number, i: number) => Story, each?: (beat: number, i: number) => void, over: (beat: number) => Partial<Frame> = function () { return {}; }): number {
  const from = beat, n = Math.round(seconds * 60);
  for (let i = 0; i <= n; i++) {
    beat = from + i * bpm / 3600;
    s.update(frame(bpm, beat, 1 / 60, at(beat - from, i), over(beat)));
    if (each) each(beat, i);
  }
  return beat;
}

// ---------------------------------------------------------------- it never breaks
const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['dt 0', { dt: 0 }],
  ['a negative dt and a NaN time', { dt: -1, t: NaN }],
  ['bpm 0 and silence', { audio: clock(120, 20, 1 / 60, { bpm: 0, intensity: 0, kick: 0, beat: 0 }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['a beat clock before zero', { audio: clock(126, -3.25, 1 / 60) }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 4095.99, audio: clock(126, 9e4 + 0.5, 1 / 60) }],
];
for (const [name, over] of ROWS) {
  test('Cyber Fuji update() with ' + name + ': no throw, every number finite', function () {
    const s = pinned();
    for (let i = 0; i < 3; i++) s.update(frame(126, 20 + i / 30, 1 / 60, STORY_AT_REST as Story, over));
    assert.deepEqual(broken(s), []);
  });
}

const ODD: Array<[string, Partial<Story>]> = [
  ['its first frame', { p: 0, beatsIn: 0, entered: true }],
  ['its end', { p: 1, beatsIn: 900, beatsLeft: 0 }],
  ['a length nobody knows', { p: 0.4, beatsIn: 70, beatsLeft: null, toDrop: null, source: 'microphone' }],
  ['two beats long', { p: 0.5, beatsIn: 1, beatsLeft: 1, toDrop: 1 }],
  ['a broken p and count', { p: NaN, beatsIn: NaN }],
  ['out of its bounds', { p: 7, beatsIn: -3 }],
  ['the fifth drop', { drops: 5 }],
];
test('every chapter, at every odd moment of it: a finite look, its shares inside their bounds', function () {
  for (const c of CHAPTERS) for (const [name, over] of ODD) for (const from of [null, 'intro', 'peak'] as Array<Chapter | null>) {
    const l = lookOf(story(c, Object.assign({ from }, over))) as unknown as Record<string, number>;
    for (const k of Object.keys(l)) assert.ok(Number.isFinite(l[k]), c + ', ' + name + ': ' + k + ' is ' + l[k]);
    for (const k of ['day', 'stars', 'moon', 'grid', 'neon', 'pills', 'gates', 'torii', 'tremble', 'ice', 'white', 'throwN', 'sparks', 'petals', 'flakes', 'snowing', 'lamps', 'rise', 'cranes', 'branch', 'logoAt', 'logoHeat', 'frost', 'ash', 'wide', 'molten', 'split', 'veil', 'round']) {
      assert.ok(l[k] >= 0 && l[k] <= 1, c + ', ' + name + ': ' + k + ' is ' + l[k]);
    }
    const b = bangOf(story(c, over), 0.45) as unknown as Record<string, number>;
    for (const k of Object.keys(b)) assert.ok(Number.isFinite(b[k]), c + ', ' + name + ': the bang\'s ' + k + ' is ' + b[k]);
  }
});

test('any chapter can follow any other at any moment: finite on every frame, and the new one is reached', function () {
  for (const a of CHAPTERS) {
    for (const b of CHAPTERS) {
      if (a === b) continue;
      const s = pinned();
      let beat = play(s, 138, 16.3, 0.5, function (n) { return story(a, { beatsIn: 20 + n }); });
      const drops = a === 'drop' || a === 'peak' || a === 'outro' || b === 'drop' || b === 'peak' || b === 'outro' ? 1 : 0;
      const at = function (n: number, i: number): Story { return story(b, { beatsIn: n, p: Math.min(1, n / 64), drops, entered: i === 0, from: a }); };
      s.update(frame(138, beat + 0.02, 1 / 60, at(0, 0)));
      assert.deepEqual(broken(s), [], a + ' to ' + b + ', the first frame');
      const spread = function (l: Look): number { const w = lookOf(at(110, 1)) as unknown as Record<string, number>, h = l as unknown as Record<string, number>; let d = 0; for (const k of Object.keys(w)) d = Math.max(d, Math.abs(w[k] - h[k]) / (Math.abs(w[k]) + Math.abs(h[k]) + 1)); return d; };
      beat = play(s, 138, beat + 0.02, 50, function (n) { return at(n, 1); });
      assert.deepEqual(broken(s), [], a + ' to ' + b);
      if (b !== 'drop') assert.ok(spread(s.at) < 0.05, a + ' to ' + b + ' has arrived: ' + spread(s.at));
    }
  }
});

test('a scene that enters a chapter is in it on its first frame', function () {
  for (const c of CHAPTERS) {
    const s = pinned(), st = story(c, { beatsIn: 37, p: 0.6 });
    s.update(frame(132, 50.2, 1 / 60, st));
    assert.deepEqual(Object.assign({}, s.at), lookOf(st), c);
  }
});

test('a jump into the middle of the drop shows the drop as it would have been: nothing of it is counted by the scene', function () {
  const a = pinned(), b = pinned();
  play(a, 140, 64, 6 * 60 / 140, function (n, i) { return story('drop', { beatsIn: n, p: n / 16, entered: i === 0 }); });
  play(b, 140, 10, 2, function (n) { return story('breakdown', { beatsIn: 30 + n, drops: 0 }); });
  const st = story('drop', { beatsIn: 6, p: 6 / 16, entered: true, from: 'breakdown' });
  b.update(frame(140, 70, 0, st, { audio: clock(140, 70, 0, { time: (10 + 2 * 140 / 60) * 60 / 140 + 1 / 60 }) })); // one frame later on the clock on the wall
  a.update(frame(140, 70, 0, story('drop', { beatsIn: 6, p: 6 / 16 })));
  const la = a.at as unknown as Record<string, number>, lb = b.at as unknown as Record<string, number>;
  for (const k of Object.keys(la)) assert.ok(Math.abs(la[k] - lb[k]) < 1e-3, k + ' ' + lb[k] + ', not ' + la[k]);
  for (const k of ['uHeat', 'uWay', 'uBeam', 'uLava']) uniform(a, k).slice(0, 3).forEach(function (v, i) { assert.ok(Math.abs(v - uniform(b, k)[i]) < 0.02, k + ' ' + i + ': ' + uniform(b, k)[i] + ', not ' + v); });
  assert.ok(Math.abs(a.logo.position.y - b.logo.position.y) < 1.5, 'the logo is where it belongs');
});

// ---------------------------------------------------------------- the story
test('the story reads as it was told', function () {
  const at = function (c: Chapter, over: Partial<Story> = {}): Look { return lookOf(story(c, over)); };
  // the sun comes up out of the intro's night; a groove jumped into, or a story at rest, has it up
  assert.ok(at('groove', { beatsIn: 0, from: 'intro' }).sun < 0 && at('groove', { beatsIn: 60, from: 'intro' }).sun > 0.15);
  assert.ok(lookOf(STORY_AT_REST as Story).sun > 0.15);
  // the grid lets go into a lake with stars, petals and lanterns, which fill the lake as the night goes on
  assert.ok(at('groove').grid === 1 && at('breakdown', { beatsIn: 60 }).grid === 0 && at('breakdown').stars === 1);
  assert.ok(at('breakdown', { beatsIn: 150, p: 0.9 }).lamps > 0.9 && at('breakdown', { beatsIn: 20, p: 0.1 }).lamps < 0.2);
  // the cracks climb from the foot to over the summit, the lanterns lift off, the snow begins to glow
  assert.ok(at('build', { p: 0 }).crackTo < 0 && at('build', { p: 1 }).crackTo > SUMMIT);
  for (let p = 0; p < 1; p += 0.05) {
    const a = at('build', { p }), b = at('build', { p: p + 0.05 });
    for (const k of ['crackTo', 'crack', 'tremble', 'rise', 'snowGlow', 'crater', 'edge'] as Array<keyof Look>) assert.ok(b[k] >= a[k], k + ' rises through the build at ' + p);
  }
  // the rivers run down from the drop on and stay; the outro is white and quiet, and not dark
  assert.ok(at('drop', { beatsIn: 0 }).lavaTo < 0.2 && at('drop', { beatsIn: 15 }).lavaTo >= 1 && at('peak').lavaTo >= 1 && at('peak').lava >= 1);
  const end = at('outro', { beatsIn: 60 });
  assert.ok(end.white === 1 && end.snowing === 1 && end.fire === 0 && end.throwN === 0 && end.moon === 1 && end.logoLight > 0.5);
});

test('an outro as short as the microphone\'s (sixteen beats) still ends in white', function () {
  const s = pinned();
  play(s, 140, 64, 2, function (n) { return story('peak', { beatsIn: 100 + n }); });
  play(s, 140, 70, 16 * 60 / 140, function (n) { return story('outro', { beatsIn: n, p: n / 16, from: 'peak' }); });
  assert.ok(s.at.white > 0.75 && s.at.snowLine < 1.5 && s.at.fire < 0.05, 'white ' + s.at.white + ', the snow down to ' + s.at.snowLine + ', fire ' + s.at.fire);
});

test('the breath before the drop: only in the last beat of a build whose end is known', function () {
  assert.equal(hushOf(story('build', { toDrop: null, p: 1 })), 0);
  assert.equal(hushOf(story('build', { toDrop: 1.2 })), 0);
  assert.equal(hushOf(story('build', { toDrop: 0.1 })), 1);
  for (const c of CHAPTERS) if (c !== 'build') assert.equal(hushOf(story(c, { toDrop: 0.1 })), 0, c);
});

test('after a drop the mountain is not what it was; a second drop is bigger', function () {
  const first = lookOf(story('breakdown', { beatsIn: 60 })), again = lookOf(story('breakdown', { beatsIn: 60, drops: 1 }));
  assert.ok(again.lava > first.lava && again.ash > first.ash && again.crater > first.crater, 'embers in its rivers, smoke over it');
  const one = lookOf(story('peak')), two = lookOf(story('peak', { drops: 2 }));
  assert.ok(two.lava > one.lava && two.fire > one.fire && two.throwN > one.throwN);
  assert.ok(bangOf(story('drop', { beatsIn: 0, drops: 2 }), 0.43).pillar > bangOf(story('drop', { beatsIn: 0 }), 0.43).pillar);
});

test('the peak begins where the drop has come to', function () {
  for (const drops of [1, 2]) {
    const a = lookOf(story('drop', { beatsIn: 16, p: 1, drops })) as unknown as Record<string, number>, b = lookOf(story('peak', { beatsIn: 0, p: 0, drops })) as unknown as Record<string, number>;
    for (const k of Object.keys(a)) assert.ok(Math.abs(a[k] - b[k]) <= 0.02 * (1 + Math.abs(a[k])), drops + ': ' + k + ' ' + a[k] + ' then ' + b[k]);
  }
});

// ---------------------------------------------------------------- what is in the picture
/** The logo's box on the screen: left, right, bottom, top, in -1..1. */
function onScreen(s: CyberFuji): [number, number, number, number] {
  s.scene.updateMatrixWorld(true);
  const m = new THREE.Matrix4().multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse).multiply(s.logo.matrixWorld);
  const box: [number, number, number, number] = [9, -9, 9, -9];
  for (const x of [-0.5, 0.5]) for (const y of [-0.1, 0.1]) {
    const p = new THREE.Vector3(x * LOGO_WIDTH, y * LOGO_WIDTH, 0).applyMatrix4(m);
    box[0] = Math.min(box[0], p.x); box[1] = Math.max(box[1], p.x); box[2] = Math.min(box[2], p.y); box[3] = Math.max(box[3], p.y);
  }
  return box;
}
test('the logo is in the picture in every look of every chapter: small before the drop, as wide as the screen from it', function () {
  for (const c of CHAPTERS) for (let look = 0; look < 4; look++) {
    const s = pinned(look), variant = 0;
    let i0 = 0;
    // four minutes of it, looked at twice a second
    const dt = c === 'drop' ? 1 / 60 : 0.1;
    for (let sec = 0; sec <= (c === 'drop' ? 6.8 : 240); sec += dt) {
      const n = sec * 140 / 60;
      s.update(frame(140, 64 + n, i0++ ? dt : 0, story(c, { beatsIn: n, p: c === 'drop' ? n / 16 : Math.min(1, sec / 240), entered: i0 === 1 }), { variant }));
      if (c === 'drop' ? n < 3 : i0 % 5) continue; // (in the drop's first beats it is on its way up)
      const [l, r, b, t] = onScreen(s), w = (r - l) / 2;
      assert.ok(l > -0.98 && r < 0.98 && b > -0.98 && t < 0.98, c + ' look ' + look + ' at ' + sec.toFixed(1) + ' s: ' + [l, r, b, t].map(function (x) { return x.toFixed(2); }));
      if (c === 'peak' && n > ROUND) assert.ok(w > 0.38, 'on the way round, look ' + look + ', beat ' + n.toFixed(0) + ': it is ' + w.toFixed(2) + ' of the screen');
      else if (c === 'drop' || c === 'peak') assert.ok(w > 0.66, c + ' look ' + look + ': it is ' + w.toFixed(2) + ' of the screen');
      else if (c === 'outro') assert.ok(w > 0.25 && w < 0.5, 'outro: ' + w.toFixed(2));
      else assert.ok(w > 0.17 && w < 0.42, c + ' look ' + look + ': it is ' + w.toFixed(2) + ' of the screen');
    }
  }
});
test('the torii in the lake and the moon keep clear of the logo, in every look, while a chapter holds', function () {
  for (const c of ['intro', 'breakdown', 'outro'] as Chapter[]) for (let look = 0; look < 4; look++) {
    const s = pinned(look), variant = 0;
    for (let i = 0; i <= 2400; i++) {
      const sec = i / 10, n = sec * 140 / 60;
      s.update(frame(140, 64 + n, i ? 0.1 : 0, story(c, { beatsIn: n, p: Math.min(1, sec / 240) }), { variant }));
      if (i % 5) continue;
      const [l, r] = onScreen(s), m = uniform(s, 'uMoon');
      const moon = new THREE.Vector3(Math.sin(m[0]) * Math.cos(m[1]), Math.sin(m[1]), -Math.cos(m[0]) * Math.cos(m[1])).multiplyScalar(300).add(s.camera.position).project(s.camera);
      if (c !== 'intro' && m[3] > 0.5) assert.ok(moon.x > -0.97 && moon.x + 0.07 < l, c + ' look ' + look + ' at ' + sec + ' s: the moon at ' + moon.x.toFixed(2) + ', the logo from ' + l.toFixed(2));
      let left = 9;
      const t = (s as unknown as { torii: THREE.Mesh }).torii, p = t.geometry.getAttribute('position');
      t.updateMatrixWorld(true);
      for (let i = 0; i < p.count; i += 7) left = Math.min(left, new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(t.matrixWorld).project(s.camera).x);
      assert.ok(left > r, c + ' look ' + look + ' at ' + sec + ' s: the torii from ' + left.toFixed(2) + ', the logo to ' + r.toFixed(2));
    }
  }
});
/** A torii's posts, feet and beams as boxes in its own units: x, y and z, from and to. */
const TIMBER = [[-4.96, -4.04, -0.3, 9.1, -0.4, 0.4], [4.04, 4.96, -0.3, 9.1, -0.4, 0.4], [-5.16, -3.84, -0.3, 0.7, -0.6, 0.6], [3.84, 5.16, -0.3, 0.7, -0.6, 0.6],
  [-5.6, 5.6, 6.79, 7.41, -0.25, 0.25], [-0.35, 0.35, 7.45, 8.75, -0.15, 0.15], [-6.3, 6.3, 8.75, 9.4, -0.4, 0.4], [-6.9, 6.9, 9.27, 10.2, -0.58, 0.58]];
interface Built { gates: THREE.Mesh[]; torii: THREE.Mesh }
/** How much of a torii is there, 0..1. */
function there(m: THREE.Mesh): number { return m.visible ? ((m.material as THREE.ShaderMaterial).uniforms.uPaint.value as THREE.Vector4).w : 0; }
/** The share of the word that a torii lies before, over the water, by sight lines from the camera to points of the word. */
function before(s: CyberFuji, m: THREE.Mesh): number {
  m.updateMatrixWorld(true); s.logo.updateMatrixWorld(true);
  const inv = m.matrixWorld.clone().invert(), e = s.camera.position.clone().applyMatrix4(inv), dry = -m.position.y / m.scale.y, q = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < 20; i++) for (let j = 0; j < 5; j++) {
    q.set(((i + 0.5) / 20 - 0.5) * LOGO_WIDTH, ((j + 0.5) / 5 - 0.5) * 0.2 * LOGO_WIDTH, 0).applyMatrix4(s.logo.matrixWorld).applyMatrix4(inv);
    const from = [e.x, e.y, e.z], way = [q.x - e.x, q.y - e.y, q.z - e.z];
    if (TIMBER.some(function (b) {
      let a = 0, z = 1;
      for (let k = 0; k < 3; k++) { const u = (b[2 * k] - from[k]) / way[k], v = (b[2 * k + 1] - from[k]) / way[k]; a = Math.max(a, Math.min(u, v)); z = Math.min(z, Math.max(u, v)); }
      return a < z && from[1] + way[1] * a > dry;
    })) n++;
  }
  return n / 100;
}
/** What the page gives a chapter: how loud it is, a view that changes every 16 beats, and a road that is anywhere. */
function heard(c: Chapter, beat: number, road: number): Partial<Frame> {
  return { variant: Math.floor(beat / 16), travel: road + beat, audio: clock(138, beat, 1 / 60, { intensity: c === 'breakdown' ? 0.12 : c === 'build' ? 0.3 : c === 'intro' || c === 'outro' ? 0.7 : 1 }) };
}
test('no torii lies across the word, whichever chapter follows which, in every view, wherever on the road the gates are', function () {
  const s = pinned(), built = s as unknown as Built, bad: string[] = [];
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (a === b) continue;
    let worst = 0, where = '';
    for (let look = 0; look < 4; look++) for (let road = 0; road < 32; road += 4) {
      enter(s, look);
      // 6 beats of the one, 20 of the other
      for (let i = 0; i <= 104; i++) {
        const n = i / 4 - 6, beat = 320 + n, st = n < 0 ? story(a, { beatsIn: 46 + n }) : story(b, { beatsIn: n, p: n / 64, from: a });
        s.update(frame(138, beat, 0.25 * 60 / 138, st, heard(st.chapter, beat, road)));
        if (n < 0) continue;
        for (const m of [built.torii, built.gates[0], built.gates[1]]) {
          const k = there(m) > 0 ? there(m) * before(s, m) : 0;
          if (k > worst) { worst = k; where = (m === built.torii ? 'the lake\'s' : 'a gate') + ', view ' + look + ', road ' + road + ', beat ' + n; }
        }
      }
    }
    if (worst > 0.05) bad.push(a + ' to ' + b + ': ' + (worst * 100).toFixed(0) + '% (' + where + ')');
  }
  assert.deepEqual(bad, []);
});
test('while a chapter holds every torii is whole; between two chapters none comes or goes in less than three frames', function () {
  const s = pinned(), built = s as unknown as Built;
  for (const c of ['intro', 'groove', 'breakdown', 'outro'] as Chapter[]) for (let look = 0; look < 4; look++) {
    enter(s, look);
    let seen = 0;
    for (let i = 0; i <= 2400; i++) {
      const n = i * 0.1 * 138 / 60;
      s.update(frame(138, 64 + n, i ? 0.1 : 0, story(c, { beatsIn: 60 + n, p: Math.min(1, i / 2400) })));
      if (c !== 'groove') { assert.equal(there(built.torii), 1, c + ' look ' + look + ' at beat ' + n); seen++; } else {
        for (const g of built.gates) if (g.position.z < s.camera.position.z) { assert.equal(there(g), 1, 'look ' + look + ', a gate at ' + g.position.z.toFixed(1)); seen++; }
      }
    }
    assert.ok(seen > 400, c + ': ' + seen);
  }
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (a === b || b === 'drop') continue;
    enter(s, 0);
    const beat = play(s, 138, 332, 1, function (n) { return story(a, { beatsIn: 40 + n }); });
    let last: number[] | null = null;
    play(s, 138, beat + 0.04, 8, function (n) { return story(b, { beatsIn: n, p: n / 64, from: a }); }, function (_at, i) {
      const was = last, now = [built.torii, built.gates[0], built.gates[1]].map(function (m) { return m.position.z < s.camera.position.z ? there(m) : -1; });
      if (was) now.forEach(function (v, k) { if (v >= 0 && was[k] >= 0) assert.ok(Math.abs(v - was[k]) < 1 / 3, a + ' to ' + b + ', frame ' + i + ', torii ' + k + ': ' + was[k].toFixed(2) + ' to ' + v.toFixed(2)); });
      last = now;
    });
  }
});
test('a gate stays in its lane for as long as it is seen, also when the level falls; none comes up once the groove is over', function () {
  const s = pinned(), built = s as unknown as Built;
  for (const b of CHAPTERS) for (let look = 0; look < 4; look++) for (let road = 0; road < 32; road += 2) {
    if (b === 'groove') continue;
    enter(s, look);
    const was = built.gates.map(function () { return { x: 0, z: 1e3, on: 0 }; }), from = 312 - 0.1 * look;
    play(s, 138, from, 14 * 60 / 138, function (n) { return n < 8 ? story('groove', { beatsIn: 40 + n }) : story(b, { beatsIn: n - 8, p: (n - 8) / 64, from: 'groove' }); }, function (beat) {
      built.gates.forEach(function (g, i) {
        const q = was[i], on = there(g), z = g.position.z, over = beat - from >= 8;
        if (over && on > 0 && q.on > 0) assert.equal(g.position.x, q.x, b + ' look ' + look + ' road ' + road + ', beat ' + (beat - from - 8).toFixed(2) + ': gate ' + i + ' at ' + z.toFixed(0) + ' jumped');
        // (a peak may cut to another view; and in an outro the word flies off through a gate that stands just round it, at -46)
        if (over && b !== 'drop' && b !== 'peak' && (z > -44 || b !== 'outro') && Math.abs(z - q.z) < 9 && z < s.camera.position.z) assert.ok(Math.abs(on - q.on) < 1 / 3, b + ' look ' + look + ' road ' + road + ', beat ' + (beat - from - 8).toFixed(2) + ': gate ' + i + ' at ' + z.toFixed(0) + ' jumped from ' + q.on.toFixed(2) + ' to ' + on.toFixed(2));
        if (over && z < q.z - 100) q.on = -1;
        if (q.on < 0) assert.equal(on, 0, b + ' look ' + look + ' road ' + road + ': a gate comes up in ' + g.position.x); else was[i] = { x: g.position.x, z, on };
      });
    }, function (beat) {
      // the level falls over some beats and the road slows down with it: the shove on the beat takes the gates a step back
      const m = Math.max(0, beat - from - 8), low = b === 'breakdown' ? 0.12 : 0.3;
      return { variant: Math.floor(beat / 16), travel: road + beat - 0.65 * m, audio: clock(138, beat, 1 / 60, { intensity: low + (1 - low) * Math.exp(-m / 1.5) }) };
    });
  }
});
// ---------------------------------------------------------------- the way over the lake
/** Where the lanterns lie: this far out (z) the camera is among them. */
const AMONG = -16;
/** A breakdown of `of` beats, `n` beats in, as the decks tell it. */
function calm(n: number, of: number, over: Partial<Story> = {}): Story { return story('breakdown', Object.assign({ beatsIn: n, p: Math.min(1, n / of) }, over)); }
test('a long breakdown goes somewhere: from the shore out over the lake, and its last third stands among the lanterns, whichever view it is in', function () {
  for (let look = 0; look < 4; look++) {
    const s = pinned(look), z: Record<number, number> = {};
    play(s, 138, 64, 240 * 60 / 138, function (n) { return calm(n, 240); }, function (beat) { z[Math.floor(beat - 64)] = s.camera.position.z; });
    assert.ok(z[15] > -11 && z[80] > -11, 'look ' + look + ', the first third is on the shore: ' + z[15] + ', ' + z[80]);
    for (const b of [195, 215, 238]) assert.ok(z[b] < AMONG, 'look ' + look + ', beat ' + b + ' is among the lanterns: ' + z[b]);
  }
});
test('a short breakdown stays on the shore, one of half the length gets half the way: nobody is rushed over the lake', function () {
  for (const [of, least, most] of [[8, -11, 9], [32, -11, 9], [64, -16, 9], [128, -26, AMONG]] as Array<[number, number, number]>) {
    const s = pinned();
    let last: THREE.Vector3 | null = null, fastest = 0;
    play(s, 138, 64, of * 60 / 138, function (n) { return calm(n, of); }, function () { if (last) fastest = Math.max(fastest, last.distanceTo(s.camera.position) * 60); last = s.camera.position.clone(); });
    assert.ok(s.camera.position.z > least && s.camera.position.z < most, of + ' beats end at ' + s.camera.position.z);
    assert.ok(fastest < 4, of + ' beats: ' + fastest + ' units a second');
  }
  // from the microphone nobody knows the end: it goes out all the same, and stays there
  const mic = pinned();
  play(mic, 138, 64, 260 * 60 / 138, function (n) { return story('breakdown', { beatsIn: n, p: 1 - Math.exp(-n / 32) }); });
  assert.ok(mic.camera.position.z < AMONG, 'the microphone: ' + mic.camera.position.z);
});
test('p jumps back (a DJ loops, or goes back in the track) and forth: the camera turns round slowly, it never snaps', function () {
  const jumps: Array<[string, (n: number) => number]> = [
    ['a loop of 4 beats', function (n) { return n < 150 ? n : 146 + (n - 146) % 4; }],
    ['a loop of 32 beats', function (n) { return n < 160 ? n : 128 + (n - 128) % 32; }],
    ['back to its beginning', function (n) { return n < 200 ? n : n - 200; }],
    ['on to its end', function (n) { return n < 20 ? n : 215 + (n - 20) * 0.1; }],
  ];
  for (const [name, at] of jumps) {
    const s = pinned();
    let last: THREE.Vector3 | null = null, was: THREE.Vector3 | null = null, fov = 0;
    play(s, 174, 64, 280 * 60 / 174, function (n) { return calm(at(n), 240); }, function (beat) {
      const p = s.camera.position.clone(), v = last ? p.clone().sub(last).multiplyScalar(60) : null;
      if (v) assert.ok(v.length() < 5, name + ', beat ' + (beat - 64) + ': ' + v.length() + ' units a second');
      if (v && was) assert.ok(v.distanceTo(was) < 0.12, name + ', beat ' + (beat - 64) + ': its speed changes in one frame, by ' + v.distanceTo(was));
      if (last) assert.ok(Math.abs(s.camera.fov - fov) < 0.12, name + ': the lens');
      last = p; was = v; fov = s.camera.fov;
    });
  }
});
test('the build begins where the breakdown has come to and stays there: among the lanterns as they lift, the word and the summit in the picture', function () {
  for (const of of [16, 64, 96, 240]) for (const len of [8, 32]) {
    const s = pinned();
    const beat = play(s, 138, 64, of * 60 / 138, function (n) { return calm(n, of); });
    const start = s.camera.position.z;
    let last = s.camera.position.clone();
    play(s, 138, beat + 0.04, len * 60 / 138, function (n) { return story('build', { beatsIn: n, p: Math.min(1, n / len), toDrop: len - n, source: 'decks', from: 'breakdown' }); }, function (b) {
      const name = of + ' beats, then ' + len + ', beat ' + (b - beat).toFixed(1);
      assert.ok(last.distanceTo(s.camera.position) < 0.35, name + ': the camera leaps ' + last.distanceTo(s.camera.position));
      last = s.camera.position.clone();
      const [l, r, lo, hi] = onScreen(s), w = (r - l) / 2, top = new THREE.Vector3(0, SUMMIT, CENTRE_Z).project(s.camera);
      assert.ok(l > -0.98 && r < 0.98 && lo > -0.98 && hi < 0.98 && w > 0.17 && w < 0.42, name + ': the word at ' + [l, r, lo, hi].map(function (x) { return x.toFixed(2); }));
      assert.ok(top.y < 0.93 && top.y > 0.2 && Math.abs(top.x) < 0.5, name + ': the summit at ' + top.x.toFixed(2) + ', ' + top.y.toFixed(2));
      if (of === 240) assert.ok(s.camera.position.z < AMONG, name + ': still among the lanterns: ' + s.camera.position.z);
    });
    if (of === 240) assert.ok(start < AMONG);
  }
});
test('a build that no long breakdown came before is as it was: it goes in over the lake by itself', function () {
  const s = pinned();
  s.update(frame(138, 200, 1 / 60, story('build', { beatsIn: 1, p: 0.03 })));
  assert.ok(s.camera.position.z > -4, 'it begins on the shore: ' + s.camera.position.z);
});
test('a show that comes back in the last third of a breakdown is out on the lake at once', function () {
  const back = pinned(), fresh = pinned(), f = frame(138, 900.25, 1 / 60, calm(220, 240));
  play(back, 138, 16, 3, function (n) { return story('peak', { beatsIn: 40 + n }); });
  back.update(f); fresh.update(f);
  assert.ok(fresh.camera.position.z < AMONG, 'among the lanterns: ' + fresh.camera.position.z);
  assert.deepEqual(back.camera.matrixWorld.toArray(), fresh.camera.matrixWorld.toArray());
});
test('the way over the lake is one way: no stall and no surge where the view changes in the middle of it, or where the build begins', function () {
  for (const of of [64, 96, 128, 240]) for (let look = 0; look < 4; look++) {
    const s = pinned(look), z: THREE.Vector3[] = [];
    const over = function (beat: number): Partial<Frame> { return { variant: Math.floor(beat / 16) }; };
    const keep = function (): void { z.push(s.camera.position.clone()); };
    const beat = play(s, 138, 64, of * 60 / 138, function (n) { return calm(n, of); }, keep, over);
    play(s, 138, beat + 0.038, 8 * 60 / 138, function (n) { return story('build', { beatsIn: n, p: n / 32, toDrop: 32 - n, source: 'decks', from: 'breakdown' }); }, keep, over);
    // the change of its speed over a fifth of a second, from the eighth beat on
    let worst = 0, at = 0;
    for (let i = Math.round(8 * 60 / 138 * 60); i + 24 < z.length; i++) {
      const v0 = z[i + 12].clone().sub(z[i]).multiplyScalar(5), v1 = z[i + 24].clone().sub(z[i + 12]).multiplyScalar(5), acc = v1.sub(v0).length() * 5;
      if (acc > worst) { worst = acc; at = (i + 12) / 60 * 138 / 60; }
    }
    assert.ok(worst < 0.9, of + ' beats, view ' + look + ': ' + worst.toFixed(2) + ' units a second, a second, at beat ' + at.toFixed(1));
  }
});
test('a DJ loops the build: the camera goes back as slowly as over the lake, it does not rush', function () {
  for (const before of [0, 240]) for (const loop of [8, 32]) {
    const s = pinned();
    let beat = 64, last: THREE.Vector3 | null = null;
    if (before) beat = play(s, 138, beat, before * 60 / 138, function (n) { return calm(n, before); });
    play(s, 138, beat + 0.04, 100 * 60 / 138, function (n) { const b = n < 31 ? n : 31 - loop + (n - 31) % loop; return story('build', { beatsIn: b, p: b / 32, toDrop: 32 - b, source: 'decks', from: 'breakdown' }); }, function (b) {
      if (last && b - beat > 12) assert.ok(last.distanceTo(s.camera.position) * 60 < 5, 'a loop of ' + loop + ' after ' + before + ', beat ' + (b - beat).toFixed(1) + ': ' + last.distanceTo(s.camera.position) * 60 + ' units a second');
      last = s.camera.position.clone();
    });
  }
});
/** The lanterns' mesh. */
function lanterns(): THREE.Mesh {
  let mesh: THREE.Mesh | null = null;
  pinned().scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.uniforms && m.uniforms.uLamp) mesh = o as THREE.Mesh; });
  assert.ok(mesh, 'the lanterns are there');
  return mesh!;
}
test('the lanterns: dark before the lens would cut them, drawn from the far shore to us, and upside down in the water', function () {
  const vs = (lanterns().material as THREE.ShaderMaterial).vertexShader;
  const cut = /-v\.z > ([\d.]+)/.exec(vs), fade = /smoothstep\(([\d.]+), ([\d.]+), -v\.z\)/.exec(vs);
  assert.ok(cut && fade, 'the cut and the fade are there');
  assert.ok(Number(fade![1]) >= Number(cut![1]) && Number(fade![2]) > Number(fade![1]) + 1, 'dark before it is cut: ' + fade![0] + ', cut at ' + cut![1]);
  const seed = lanterns().geometry.getAttribute('aSeed');
  for (let i = 1; i < seed.count; i++) assert.ok(seed.getY(i) <= seed.getY(i - 1), 'lantern ' + i + ' lies before the one drawn ahead of it');
  // the mirror's camera hangs head down under the water: what faces the camera must be turned with it
  assert.match(vs, /sign\(viewMatrix\[1\]\[1\]\)/);
});

test('at the drop the logo stands over the summit and is wider than the mountain that is seen', function () {
  const s = pinned();
  play(s, 140, 64, 5, function (n, i) { return story('drop', { beatsIn: n, p: n / 16, entered: i === 0 }); });
  assert.ok(s.logo.position.y - 0.1 * HUGE > SUMMIT + 1, 'clear of the summit: ' + s.logo.position.y);
  assert.ok(s.logo.scale.x * LOGO_WIDTH >= 1.8 * FOOT, 'wide: ' + s.logo.scale.x * LOGO_WIDTH);
});

test('no light comes on or goes out in one frame when a chapter follows another (the drop alone hits)', function () {
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (a === b || b === 'drop') continue;
    const s = pinned();
    const beat = play(s, 174, 16, 0.3, function (n) { return story(a, { beatsIn: 40 + n, drops: 1 }); });
    let last = Object.assign({}, s.at) as unknown as Record<string, number>;
    play(s, 174, beat + 0.05, 1, function (n) { return story(b, { beatsIn: n, p: n / 32, drops: 1, from: a }); }, function (_b, i) {
      const now = Object.assign({}, s.at) as unknown as Record<string, number>;
      for (const k of ['day', 'stars', 'fire', 'grid', 'lava', 'crack', 'crater', 'edge', 'snowGlow', 'moon', 'white', 'logoLight', 'logoAt']) assert.ok(Math.abs(now[k] - last[k]) < 0.06, a + ' to ' + b + ', frame ' + i + ': ' + k + ' ' + last[k] + ' to ' + now[k]);
      last = now;
    });
  }
});

// ---------------------------------------------------------------- the music's clock
test('what moves on the beat follows the music\'s beat, not the scene\'s own count', function () {
  for (const c of ['groove', 'peak'] as Chapter[]) {
    const at = function (own: number): Record<string, number[]> {
      const s = pinned();
      s.update(frame(126, 120.25, 1 / 60, story(c), { beats: own, t: 57, travel: 7.25 }));
      return numbers(s);
    };
    assert.deepEqual(at(7), at(7.6), c);
  }
  const s = pinned();
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m) for (const src of [m.vertexShader, m.fragmentShader]) assert.equal((src.match(/\buBeats\b/g) || []).length, (src.match(/uniform float uTime, uBeats/g) || []).length, 'a shader reads the scene\'s own count');
  });
});
/** A frame after a live drop on beat `drop`: the bars and phrases count from there (audio.ts, phraseOrigin), the beat position runs on. */
function dropped(bpm: number, beat: number, drop: number, s: Story, over: Partial<Frame> = {}): Frame {
  const a = clock(bpm, beat, 1 / 60) as unknown as Record<string, number>, bi = Math.floor(beat - drop + 1e-9);
  a.beatIndex = bi; a.beatInBar = ((bi % 4) + 4) % 4; a.barPhase = (a.beatInBar + a.beatPhase) / 4;
  return frame(bpm, beat, 1 / 60, s, Object.assign({ audio: a as unknown as Frame['audio'] }, over));
}
test('bars and phrases count from the drop\'s downbeat, wherever on the beat clock the drop came', function () {
  for (const at of [32, 37, 50, 63]) {
    const s = pinned();
    let last = 0, hits = 0, ups = 0, lastSurge = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const beat = at + i * 140 / 3600, n = beat - at;
      s.update(dropped(140, beat, at, n < 16 ? story('drop', { beatsIn: n, p: n / 16, entered: i === 0 }) : story('peak', { beatsIn: n - 16 })));
      const bolt = uniform(s, 'uBolt')[0], surge = uniform(s, 'uHeat')[1];
      if (bolt > 0.2 && last <= 0.2) { hits++; assert.ok(n % 4 < 0.12, 'a drop on beat ' + at + ': lightning ' + (n % 4) + ' into the bar'); }
      if (n > 24 && surge > 0.3 && lastSurge <= 0.3) { ups++; assert.ok(n % 32 < 0.2, 'a drop on beat ' + at + ': the pillar comes back ' + (n % 32) + ' into the eight bars'); }
      last = bolt; lastSurge = surge;
    }
    assert.ok(hits > 3 && ups === 4, 'a drop on beat ' + at + ': ' + hits + ' strikes, ' + ups + ' surges');
  }
});

test('a DJ loops: the last beats of the build, the first of the drop, and back and forth over the line between them', function () {
  // [name, the loop's length in beats, the story `x` beats into the loop]
  const loops: Array<[string, number, (x: number) => Story]> = [
    ['the last 2 beats of the build', 2, function (x) { return story('build', { p: (30 + x) / 32, beatsIn: 30 + x, toDrop: 2 - x, source: 'decks' }); }],
    ['the last half beat of the build', 0.5, function (x) { return story('build', { p: (31.5 + x) / 32, beatsIn: 31.5 + x, toDrop: 0.5 - x, source: 'decks' }); }],
    ['the first beat of the drop', 1, function (x) { return story('drop', { p: x / 16, beatsIn: x }); }],
    ['the first half beat of the drop', 0.5, function (x) { return story('drop', { p: x / 16, beatsIn: x }); }],
    ['half a beat over the line', 0.5, function (x) { return x < 0.25 ? story('build', { p: 0.99, beatsIn: 31.75 + x, toDrop: 0.25 - x, source: 'decks' }) : story('drop', { p: 0, beatsIn: x - 0.25 }); }],
  ];
  for (const [name, len, at] of loops) {
    const s = pinned();
    play(s, 140, 32, 6, function (n) { return story('build', { p: 0.5 + n / 32, beatsIn: 16 + n, toDrop: 16 - n, source: 'decks' }); });
    let flash = 0, lastUp = -99, dim = -1, was = 0, turns = 0, chapter = '', worst = 0, from: THREE.Vector3 | null = null;
    for (let i = 0; i < 60 * 14; i++) {
      const beat = 46 + i * 140 / 3600, st = at((beat - 46) % len);
      s.update(frame(140, beat, 1 / 60, Object.assign(st, { entered: st.chapter !== chapter, from: chapter || 'build' })));
      const f = uniform(s, 'uWay')[0], body = uniform(s, 'uBody')[2], hit = f > flash + 0.2;
      if (hit) { assert.ok(beat - lastUp >= 3.9, name + ': two hits ' + (beat - lastUp).toFixed(2) + ' beats apart'); lastUp = beat; }
      if (chapter === 'build' && st.chapter === 'build' && dim >= 0) { const up = Math.sign(Math.round((body - dim) * 400)); if (up && was && up !== was) turns++; if (up) was = up; }
      const c = s.camera.position.clone();
      if (from && !hit) worst = Math.max(worst, c.distanceTo(from));
      from = c; flash = f; dim = body; chapter = st.chapter;
    }
    assert.deepEqual(broken(s), [], name);
    assert.ok(turns <= 2 * 14 * 140 / 60, name + ': the light turns no faster than the beat: ' + turns);
    assert.ok(worst < 0.9, name + ': the camera never jumps: ' + worst);
  }
});

test('a drop called off, a jump out of the hit, a build that ends in its breath: no light is cut in one frame', function () {
  const cases: Array<[string, (n: number) => Story, Chapter]> = [
    ['out of the drop, a beat in', function (n) { return story('drop', { beatsIn: n * 0.5, p: 0.05 }); }, 'breakdown'],
    ['out of the drop, a beat in, to the outro', function (n) { return story('drop', { beatsIn: n * 0.5, p: 0.05 }); }, 'outro'],
    ['out of a second drop that never was', function (n) { return story('drop', { beatsIn: n * 1.5, p: 0.1, drops: 2 }); }, 'breakdown'],
    ['out of a surge', function (n) { return story('peak', { beatsIn: 30 + n }); }, 'breakdown'],
    ['out of the breath', function (n) { return story('build', { p: 0.99, beatsIn: 31, toDrop: 0.2 * (2 - n) + 0.1, source: 'decks' }); }, 'breakdown'],
  ];
  for (const [name, at, to] of cases) {
    // without the beat's own pulse: that is meant to come on at once
    const quiet = function (b: number): Partial<Frame> { return { audio: clock(174, b, 1 / 60, { beat: 0, kick: 0 }) }; };
    const s = pinned(), beat = play(s, 174, 62, 2 * 60 / 174, function (n) { return at(n); }, undefined, quiet);
    let last: number[] | null = null, y = 0, air = uniform(s, 'uThrowB')[0];
    const lights = function (): number[] { return [uniform(s, 'uWay')[0], uniform(s, 'uHeat')[1], uniform(s, 'uHeat')[0], uniform(s, 'uBody')[2], uniform(s, 'uBeam')[0], uniform(s, 'uGrid')[0], uniform(s, 'uSky')[1], uniform(s, 'uCrack')[2], uniform(s, 'uThrow')[3], uniform(s, 'uMolten')[0], s.camera.fov / 20]; };
    last = lights(); y = s.logo.position.y;
    play(s, 174, beat + 0.048, 1.5, function (n) { return story(to, { beatsIn: n, p: n / 32, drops: 1, from: 'drop' }); }, function (_b, i) {
      const now = lights();
      now.forEach(function (v, k) { assert.ok(Math.abs(v - last![k]) < 0.14, name + ', frame ' + i + ': light ' + k + ' from ' + last![k] + ' to ' + v); });
      assert.ok(uniform(s, 'uThrowB')[0] >= air - 1e-9 && uniform(s, 'uThrowB')[0] < air + 0.2, name + ': no stone is in the air that was not thrown');
      air = uniform(s, 'uThrowB')[0];
      assert.ok(Math.abs(s.logo.position.y - y) < 2.5, name + ', frame ' + i + ': the logo from ' + y + ' to ' + s.logo.position.y);
      last = now; y = s.logo.position.y;
    }, quiet);
  }
});

test('a build of two beats after an outro, then the drop: everything stays between where it was and where it goes', function () {
  const s = pinned();
  play(s, 140, 16, 4, function (n) { return story('outro', { beatsIn: 60 + n, p: 0.9 }); });
  const lo = Object.assign({}, s.at) as unknown as Record<string, number>, hi = Object.assign({}, s.at) as unknown as Record<string, number>;
  const inside = function (st: Story): void {
    const to = lookOf(st) as unknown as Record<string, number>, now = s.at as unknown as Record<string, number>;
    for (const k of Object.keys(to)) { lo[k] = Math.min(lo[k], to[k]); hi[k] = Math.max(hi[k], to[k]); assert.ok(now[k] >= lo[k] - 1e-9 && now[k] <= hi[k] + 1e-9, st.chapter + ': ' + k + ' is ' + now[k] + ', not in ' + lo[k] + '..' + hi[k]); }
  };
  let st = story('build');
  play(s, 140, 25.4, 2 * 60 / 140, function (n) { return st = story('build', { beatsIn: n, p: Math.min(1, n / 2), drops: 1 }); }, function () { inside(st); });
  play(s, 140, 27.44, 16 * 60 / 140, function (n) { return st = story('drop', { beatsIn: n, p: n / 16, drops: 2 }); }, function () { inside(st); });
  play(s, 140, 43.48, 8, function (n) { return st = story('peak', { beatsIn: n, p: n / 128, drops: 2 }); }, function () { inside(st); });
  assert.deepEqual(broken(s), []);
});

test('a show that comes back after it was away, without enter(), is there at once, as a new one would be', function () {
  for (const c of CHAPTERS) {
    const back = pinned(), fresh = pinned();
    play(back, 140, 16, 3, function (n) { return story(c === 'peak' ? 'breakdown' : 'peak', { beatsIn: 40 + n }); });
    const f = frame(140, 400.25, 1 / 60, story(c, { beatsIn: 20, p: 0.4 }));
    back.update(f);
    fresh.update(f);
    assert.deepEqual(Object.assign({}, back.at), Object.assign({}, fresh.at), c);
    assert.deepEqual(back.camera.matrixWorld.toArray(), fresh.camera.matrixWorld.toArray(), c + ': the camera');
    assert.deepEqual(back.logo.matrix.toArray(), fresh.logo.matrix.toArray());
    // (which side the last lightning was on is still there, but no light: the fourth numbers are left out)
    for (const k of ['uWay', 'uHeat', 'uBeam', 'uBody', 'uLava', 'uThrowB']) uniform(fresh, k).slice(0, 3).forEach(function (v, i) { assert.ok(Math.abs(v - uniform(back, k)[i]) < 1e-9, c + ': ' + k + ' ' + i); });
  }
});

test('the world stands still while the camera moves: the torii, the pagoda, the sun and the moon; a gate comes straight down the road', function () {
  const s = pinned(), stills = new Set<string>();
  const torii = (s as unknown as { torii: THREE.Mesh }).torii, gates = (s as unknown as { gates: THREE.Mesh[] }).gates;
  play(s, 140, 16, 150, function (n) { return story('breakdown', { beatsIn: n, p: n / 400 }); }, function () {
    stills.add([torii.position.x, torii.position.z, uniform(s, 'uMoon')[0], uniform(s, 'uSunD')[0]].join());
  }, function (beat) { return { variant: Math.floor(beat / 16) }; });
  assert.equal(stills.size, 1);
  const last: Array<{ x: number; z: number; v: number } | null> = [null, null];
  play(s, 140, 400, 60, function (n) { return story('groove', { beatsIn: 60 + n }); }, function (beat) {
    const v = Math.floor(beat / 32);
    gates.forEach(function (g, i) { const q = last[i]; if (q && q.v === v && g.position.z > q.z) assert.equal(g.position.x, q.x, 'gate ' + i); last[i] = { x: g.position.x, z: g.position.z, v }; });
  }, function (beat) { return { variant: Math.floor(beat / 16) }; });
});

test('the peak grows: rivers, cracks and the lake, over minutes, and it never comes to a stop', function () {
  const at = function (b: number): Look { return lookOf(story('peak', { beatsIn: b })); };
  assert.ok(at(0).wide === 0 && at(0).molten === 0 && at(70).wide > 0.9 && at(120).molten > 0.95);
  assert.ok(at(200).molten > 0.8 && at(264).molten > 0.8, 'and it burns on while we go round it');
  for (let b = 0; b < 560; b += 32) { const a = at(b), c = at(b + 32); assert.ok(Math.abs(a.molten - c.molten) + Math.abs(a.wide - c.wide) + Math.abs(a.crack - c.crack) > 0.02, 'something changes from beat ' + b); }
});

// ---------------------------------------------------------------- the second minute of a peak: round the mountain
const HERE = ['intro', 'groove', 'breakdown', 'build', 'peak', 'outro'] as Chapter[];
/** A peak on the decks, `n` beats in. */
function late(n: number, over: Partial<Story> = {}): Story { return story('peak', Object.assign({ beatsIn: n, p: Math.min(1, n / 304), drops: 2, source: 'decks' }, over)); }
/** What is wrong with where the camera stands: under the water, in the mountain, in the smoke. */
function inside(p: THREE.Vector3): string {
  const x = p.x, z = p.z - CENTRE_Z, h = Math.sqrt(x * x + z * z) < FOOT ? sample(mountain().height, N, x, z) : 0;
  return p.y < Math.max(0, h) + 0.6 ? 'it is ' + (p.y - h).toFixed(1) + ' over the ground at ' + x.toFixed(0) + ', ' + z.toFixed(0)
    : Math.abs(x) < 46 && Math.abs(z) < 20 && p.y > SUMMIT - 1 && p.y < SUMMIT + 58 ? 'it is in the smoke' : '';
}
/** Is the mountain between the camera and the word? */
function hidden(s: CyberFuji): boolean {
  s.scene.updateMatrixWorld(true);
  for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const q = new THREE.Vector3(x * LOGO_WIDTH, -0.1 * LOGO_WIDTH, 0).applyMatrix4(s.logo.matrixWorld);
    for (let k = 0.02; k < 1; k += 0.02) {
      const p = s.camera.position.clone().lerp(q, k), z = p.z - CENTRE_Z;
      if (Math.sqrt(p.x * p.x + z * z) < FOOT && sample(mountain().height, N, p.x, z) > p.y) return true;
    }
  }
  return false;
}
test('a peak of 128 beats or less has nothing of the way round the mountain', function () {
  assert.equal(ROUND, 128);
  for (let b = 0; b <= 128; b += 0.5) {
    const l = lookOf(late(b));
    assert.deepEqual([l.sun, l.sunAt, l.day, l.round, l.split, l.mist], [-0.32, 0, 0, 0, 0.8, 0.12], 'beat ' + b);
  }
  const s = pinned(); // its cuts are where they were: on every second phrase, to the next of the four views
  const cuts: number[] = [], was = new THREE.Vector3();
  play(s, 140, 64, ROUND * 60 / 140, function (n) { return late(n); }, function (beat, i) { if (i && was.distanceTo(s.camera.position) > 5) cuts.push(Math.round(beat - 64)); was.copy(s.camera.position); }, function (beat) { return { variant: Math.floor((beat - 64) / 16) }; });
  assert.deepEqual(cuts, [32, 64, 96]);
});
test('a long peak goes somewhere: round to the flank, high over the island, far out over the lake, and round again', function () {
  const from = function (b: number): { side: number; far: number; y: number } { const c = ringOf(b); return { side: Math.atan2(c[0], c[2] - CENTRE_Z), far: Math.hypot(c[0], c[2] - CENTRE_Z), y: c[1] }; };
  assert.ok(from(ROUND + 28).side > 1.2 && from(ROUND + 28).y < 8, 'the flank');
  assert.ok(from(ROUND + 106).y > 75, 'over it');
  assert.ok(from(ROUND + 166).far > 125 && from(ROUND + 166).y < 9, 'far out');
  for (let b = ROUND + 28; b < ROUND + 400; b += 7) assert.deepEqual(ringOf(b + 192).map(function (x) { return x.toFixed(9); }), ringOf(b).map(function (x) { return x.toFixed(9); }), 'round again, beat ' + b);
  // the sun stands on the summit once, seen from the shore
  const apart = function (b: number): number { return Math.abs(lookOf(late(b)).sunAt + from(b).side); }; // it stands at sunAt from everywhere, the summit at -side
  assert.ok(apart(ROUND + 28) > 0.35 && apart(ROUND + 62) < 0.12, 'beside the mountain, then behind its top: ' + apart(ROUND + 28) + ', ' + apart(ROUND + 62));
  // no two of its phrases look alike
  for (let b = ROUND + 16; b < ROUND + 176; b += 16) { const p = ringOf(b), q = ringOf(b + 16); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 7, 'it moves on, beat ' + b); }
});
test('the way round is one way: no jolt anywhere in it, the word in the picture and never behind the mountain, no camera in rock, water or smoke', function () {
  for (let look = 0; look < 4; look++) {
    const s = pinned(look), at: THREE.Vector3[] = [], dir: THREE.Vector3[] = [];
    play(s, 140, 64, 480 * 60 / 140, function (n) { return late(n); }, function (beat, i) {
      const n = beat - 64;
      if (n < ROUND - 8) return; // (also the moment it sets off from the last of the four views)
      at.push(s.camera.position.clone());
      dir.push(new THREE.Vector3(0, 0, -1).applyQuaternion(s.camera.quaternion));
      if (i % 12 || n < ROUND) return;
      assert.equal(inside(s.camera.position), '', 'view ' + look + ', beat ' + n.toFixed(1));
      assert.ok(!hidden(s), 'the word is behind the mountain, view ' + look + ', beat ' + n.toFixed(1));
      const [l, r, b, t] = onScreen(s);
      const edge = n < ROUND + 20 ? 0.97 : 0.92; // (it sets off from a view that has the word nearer)
      assert.ok(l > -edge && r < edge && b > -edge && t < edge, 'view ' + look + ', beat ' + n.toFixed(1) + ': ' + [l, r, b, t].map(function (x) { return x.toFixed(2); }));
    }, function (beat) { return { variant: Math.floor((beat - 64) / 16) }; });
    let speed = 0, jolt = 0, turn = 0, when = 0;
    for (let i = 0; i + 24 < at.length; i++) {
      const v0 = at[i + 12].clone().sub(at[i]).multiplyScalar(5), v1 = at[i + 24].clone().sub(at[i + 12]).multiplyScalar(5), acc = v1.clone().sub(v0).length() * 5;
      speed = Math.max(speed, v0.length());
      if (acc > jolt) { jolt = acc; when = ROUND - 8 + (i + 12) / 60 * 140 / 60; }
      turn = Math.max(turn, dir[i].angleTo(dir[i + 1]) * 60);
    }
    assert.ok(speed < 22 && jolt < 14 && turn < 0.5, 'view ' + look + ': ' + speed.toFixed(1) + ' units a second, ' + jolt.toFixed(1) + ' a second more in a second at beat ' + when.toFixed(0) + ', ' + turn.toFixed(2) + ' radians a second');
  }
});
test('onto the way round and off it, from and to every chapter, at every half beat, and by a cue inside it: nothing is there or gone in one frame', function () {
  // what is followed: where the camera is, and every light that the way round brings
  const lights = ['day', 'fire', 'molten', 'ash', 'round', 'split', 'mist'];
  const s = pinned(), bad: string[] = [];
  const go = function (name: string, a: (n: number) => Story, b: (n: number) => Story, start: number): void {
    enter(s, 1);
    const v = function (beat: number): Partial<Frame> { return { variant: Math.floor(beat / 16) }; };
    const beat = play(s, 140, 320 + start, 0.4, a, undefined, v);
    const pos = s.camera.position.clone();
    let last = Object.assign({}, s.at) as unknown as Record<string, number>, sun = s.at.sunAt;
    play(s, 140, beat + 0.03, 3.2, b, function (_beat, i) {
      const now = Object.assign({}, s.at) as unknown as Record<string, number>, step = pos.distanceTo(s.camera.position);
      if (step > 1.6) bad.push(name + ', frame ' + i + ': the camera steps ' + step.toFixed(1));
      if (inside(s.camera.position)) bad.push(name + ', frame ' + i + ': ' + inside(s.camera.position));
      for (const k of lights) if (Math.abs(now[k] - last[k]) > 0.06) bad.push(name + ', frame ' + i + ': ' + k + ' ' + last[k].toFixed(2) + ' to ' + now[k].toFixed(2));
      if (s.at.sunAt !== sun && (last.day > 0.02 || last.sun > -0.19)) bad.push(name + ', frame ' + i + ': the sun slides while it is up');
      sun = s.at.sunAt; pos.copy(s.camera.position); last = now;
    }, v);
  };
  for (let half = 0; half < 8; half++) for (const w of [ROUND + 0.6, ROUND + 14, ROUND + 34, ROUND + 62, ROUND + 80, ROUND + 106, ROUND + 132, ROUND + 170]) {
    const n0 = w + half / 2, on = function (n: number): Story { return late(n0 + n); };
    for (const c of HERE) {
      if (c === 'peak') continue;
      const other = function (n: number): Story { return story(c, { beatsIn: 60 + n, p: 0.5, drops: 2 }); };
      go(c + ' into beat ' + n0, other, function (n) { return late(n0 + n, { from: c }); }, half / 2);
      go('beat ' + n0 + ' into ' + c, on, function (n) { return story(c, { beatsIn: n, p: n / 64, drops: 2, from: 'peak' }); }, half / 2);
    }
    if (half % 4 === 0) for (const to of [20, 100, ROUND + 40, ROUND + 100, ROUND + 160]) go('a cue from beat ' + n0 + ' to ' + to, on, function (n) { return late(to + n); }, half / 2);
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' in all');
});
/** Follows where the camera looks and where the word stands and how wide it is, frame by frame: what of it steps? */
function watch(s: CyberFuji): (what: string) => string[] {
  let was: { q: THREE.Quaternion; p: THREE.Vector3; w: number } | null = null;
  return function (what) {
    const now = { q: s.camera.quaternion.clone(), p: s.logo.position.clone(), w: s.logo.scale.x * LOGO_WIDTH }, bad: string[] = [];
    if (was) {
      const turn = now.q.angleTo(was.q), step = now.p.distanceTo(was.p), wide = Math.abs(now.w - was.w);
      if (turn > 0.025) bad.push(what + ': the camera turns by ' + turn.toFixed(3));
      if (step > 2.4) bad.push(what + ': the word steps by ' + step.toFixed(1));
      if (wide > 2.4) bad.push(what + ': the word is ' + wide.toFixed(1) + ' wider or narrower');
    }
    was = now;
    return bad;
  };
}
test('the story changes a second time while we are still on the way off the round: neither the camera\'s aim nor the word steps', function () {
  const s = pinned(), bad: string[] = [];
  let cases = 0;
  const places = [ROUND + 1, ROUND + 20, ROUND + 34, ROUND + 62, ROUND + 80, ROUND + 100, ROUND + 118, ROUND + 170];
  places.forEach(function (w, place) {
    for (const c of HERE) for (let at = 1 + place % 2; at <= 20; at += 2) for (const kind of ['its next view', 'another chapter', 'back onto the round', 'the peak before 128 and over it']) {
      if (kind === 'its next view' && (c === 'peak' || c === 'groove')) continue; // (there a new view is a cut)
      const next = HERE.filter(function (x) { return x !== c && x !== 'peak'; })[(place + at) % 4];
      const first = function (n: number): Story { return c === 'peak' ? late(84 + n) : story(c, { beatsIn: n, p: n / 64, drops: 2, from: 'peak' }); };
      const second = function (n: number): Story {
        return kind === 'its next view' ? first(at + n) : kind === 'another chapter' ? story(next, { beatsIn: n, p: n / 64, drops: 2, from: c })
          : late((kind === 'back onto the round' ? w + 8 : 125.5) + n, { from: c });
      };
      enter(s, place % 4);
      const look = watch(s), name = 'beat ' + w + ' into ' + c + ', at beat ' + at + ' ' + kind;
      const see = function (part: string): (b: number, i: number) => void { return function (_b, i) { bad.push(...look(name + ', ' + part + ' frame ' + i)); }; };
      const beat = play(s, 140, 320, 0.1, function (n) { return late(w + n); }, see('first'));
      const on = play(s, 140, beat + 0.04, at * 60 / 140, first, see('second'));
      play(s, 140, on + 0.04, 2.2, second, see('third'), function () { return { variant: kind === 'its next view' ? 4 : 0 }; });
      cases++;
    }
  });
  assert.ok(cases > 1500, cases + ' cases');
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' in all');
});
test('changes in any order, on the way round and off it, some beats or half a beat apart: neither the camera\'s aim nor the word steps', function () {
  const s = pinned(), look = watch(s), bad: string[] = [];
  let seed = 11, beat = 320, last: Chapter = 'peak', rounds = 0;
  const any = function (n: number): number { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let k = 0; k < 900; k++) {
    // every second one is somewhere on the way round, or just before it
    const c: Chapter = k % 2 ? HERE[any(HERE.length)] : 'peak', from = last, b0 = k % 2 ? 90 + any(30) : ROUND - 3 + any(190), len = 0.5 + any(24) / 2;
    if (c === 'peak' && b0 > ROUND) rounds++;
    beat = play(s, 140, beat + 0.04, len * 60 / 140, function (n) { return c === 'peak' ? late(b0 + n, { from }) : story(c, { beatsIn: 1 + n, p: n / 64, drops: 2, from }); },
      function (_b, i) { bad.push(...look('change ' + k + ' (' + from + ' to ' + c + (c === 'peak' ? ' ' + b0 : '') + '), frame ' + i)); });
    last = c;
  }
  assert.ok(rounds > 300, rounds + ' times on the way round');
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' in all');
});
test('back into the same peak before beat 128 the camera only goes there: the word is over the summit, nobody looks up for it', function () {
  const s = pinned(), v = function (): Partial<Frame> { return { variant: 0 }; };
  let most = 0;
  for (const w of [ROUND + 30, ROUND + 80, ROUND + 100, ROUND + 170]) {
    enter(s, 0);
    const beat = play(s, 140, 320, 0.1, function (n) { return late(w + n); }, undefined, v);
    const cam = (s as unknown as { cam: number[] }).cam, dir = new THREE.Vector3();
    play(s, 140, beat + 0.04, 9, function (n) { return late(60 + n); }, function () {
      const aim = new THREE.Vector3(cam[3], cam[4], cam[5]).sub(s.camera.position).normalize();
      most = Math.max(most, Math.abs(Math.asin(s.camera.getWorldDirection(dir).y) - Math.asin(aim.y)));
    }, v);
  }
  assert.ok(most < 0.01, 'it looks ' + most.toFixed(3) + ' radians past where the view looks');
});
test('a groove that follows the way round has its sun within two bars', function () {
  const s = pinned();
  const beat = play(s, 140, 320, 0.1, function (n) { return late(ROUND + 100 + n); });
  let up = 99, seen = 0;
  play(s, 140, beat + 0.04, 12, function (n) { return story('groove', { beatsIn: n, p: n / 64, drops: 2, from: 'peak' }); }, function (b, i) {
    if (s.at.sunAt === 0 && s.at.sun > 0 && s.at.day > 0.2) up = Math.min(up, b - beat);
    if (i > 0 && s.at.sunAt !== 0 && s.at.sun > -0.19) seen = b - beat;
  });
  assert.ok(up < 8, 'it is up ahead after ' + up.toFixed(1) + ' beats, the other one was gone after ' + seen.toFixed(1));
});
test('whatever comes after the way round, the word stays in the picture', function () {
  // (all but the corner of a letter, for a moment, when a cue takes us from the flank back to the intro)
  const s = pinned(), bad: string[] = [];
  for (const c of HERE) if (c !== 'peak') for (let look = 0; look < 4; look++) for (let w = 4; w < 200; w += 12) {
    enter(s, look);
    const v = function (beat: number): Partial<Frame> { return { variant: Math.floor(beat / 16) }; };
    const beat = play(s, 140, 320, 0.4, function (n) { return late(ROUND + w + n); }, undefined, v);
    let out = 0, when = 0;
    play(s, 140, beat + 0.03, 10, function (n) { return story(c, { beatsIn: n, p: n / 64, drops: 2, from: 'peak' }); }, function (at, i) {
      if (i % 6) return;
      const [l, r, b, t] = onScreen(s), x = Math.max(-1 - l, r - 1, -1 - b, t - 1);
      if (x > out) { out = x; when = at - beat; }
    }, v);
    if (out > 0.08) bad.push(c + ' after beat ' + (ROUND + w) + ', view ' + look + ': ' + out.toFixed(2) + ' outside, ' + when.toFixed(1) + ' beats in');
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' in all');
});
test('the logo turns to whoever goes round it, as it did for the views of the lake, and leans back only for one high above', function () {
  for (const a of [0, 0.2, -0.45, 0.6]) assert.deepEqual(logoTurn(a, 0.1), { lean: 0, turn: 0.85 * a });
  let last = logoTurn(-3.1, 0);
  for (let a = -3.1; a <= 3.1; a += 0.01) { const now = logoTurn(a, 0); assert.ok(now.turn >= last.turn - 1e-9 && now.turn - last.turn < 0.01 && Math.abs(now.turn) < 0.75, 'at ' + a); last = now; }
  assert.ok(logoTurn(0, 0.95).lean > 0.6);
});
test('the snow at Fuji\'s foot is one thing on the slope and on the ice: both ask the same place of the same map', function () {
  const s = pinned(), src: string[] = [];
  s.scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.fragmentShader && !src.includes(m.fragmentShader)) src.push(m.fragmentShader); });
  const asks = src.map(function (x) { return x.slice(x.indexOf('void main')).match(/shoreSnow\((?:p - vec2\(0\.0, CZ\)|[\w.]+)\)/g); }).filter(Boolean).flat();
  assert.deepEqual(asks.sort(), ['shoreSnow(p - vec2(0.0, CZ))', 'shoreSnow(vP.xz)']);
});

test('no shader can make a NaN where bloom would blank the frame with it: the forms that did it here before', function () {
  const seen = new Set<string>();
  pinned().scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) { seen.add(m.vertexShader); seen.add(m.fragmentShader); } });
  assert.ok(seen.size > 20);
  seen.forEach(function (src) {
    const own = src.slice(src.indexOf('#define CZ') + 1);
    assert.ok(!/pow\(1\.0 - max\(/.test(own), 'the dot of two unit vectors can be over 1: pow of a negative');
    assert.ok(!/normalize\([^()]*\+ 1e-/.test(own), 'normalize of a vector that can be nothing');
    const re = /smoothstep\((-?[\d.]+), (-?[\d.]+),/g;
    for (let m = re.exec(own); m; m = re.exec(own)) assert.ok(Number(m[1]) < Number(m[2]), m[0]);
    // the drift wraps at 100: whatever multiplies it must come round there
    const z = /uMist\.z \* ([\d.]+)/g;
    for (let m = z.exec(own); m; m = z.exec(own)) assert.ok(Math.abs(Number(m[1]) * 100 - Math.round(Number(m[1]) * 100)) < 1e-6, m[0]);
  });
});

test('what a scan carries on its points is read inside the triangle: at an edge seen from the side MSAA would take it far out of its range', function () {
  let scans = 0;
  pinned().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m || !/attribute vec4 (aRock|aKind);|attribute vec3 aAlong;/.test(m.vertexShader)) return;
    scans++;
    for (const src of [m.vertexShader, m.fragmentShader]) {
      const lines = src.match(/^.*varying vec[34] v[NKRTW]\b.*$/gm) || [];
      assert.ok(lines.length > 0 && lines.every(function (v) { return v.indexOf('centroid ') === 0; }), lines.join(' '));
    }
    assert.ok(!/normalize\(v[NT]/.test(m.fragmentShader), 'an outward way that can be nothing');
  });
  assert.ok(scans >= 8, scans + ' materials of scans');
});

test('the light on the floor and up the mountain has no cut where the beat wraps', function () {
  for (const c of CHAPTERS) {
    const at = function (beat: number): number[] { const s = pinned(); s.update(frame(126, beat, 1 / 60, story(c), { t: 60, travel: 9 })); return [uniform(s, 'uWave')[1], uniform(s, 'uWave')[3], uniform(s, 'uPulse')[1], uniform(s, 'uBolt')[0]]; };
    for (const v of at(23.9999).concat(at(24))) assert.ok(v < 0.03, c + ': ' + at(23.9999) + ' then ' + at(24));
  }
});
test('no strobing: the lightning strikes at most once a bar and only dies away after it; the bang is one hit', function () {
  const s = pinned();
  let hits = 0, last = 0, lastHit = -99, bars = 0;
  play(s, 150, 0, 60, function (n) { return story('peak', { beatsIn: n, drops: 3 }); }, function (beat) {
    const v = uniform(s, 'uBolt')[0], ph = beat - Math.floor(beat);
    if (v > last + 1e-6 && last < 0.02) { hits++; assert.ok(beat - lastHit > 3.5, 'two hits ' + (beat - lastHit) + ' beats apart'); lastHit = beat; assert.ok(ph < 0.1, 'on the beat: ' + ph); }
    last = v; bars = beat / 4;
  });
  assert.ok(hits > 4 && hits < bars * 0.9, hits + ' in ' + bars + ' bars');
  let flash = 9;
  for (let b = 0; b < 16; b += 0.02) { const f = bangOf(story('drop', { beatsIn: b }), 0.4).flash; assert.ok(f <= flash && f >= 0); flash = f; }
  assert.ok(flash < 1e-3);
  // and the peak's surges come eight bars apart
  let ups = 0, was = 0;
  for (let b = 0; b < 128; b += 0.02) { const v = surgeOf(story('peak', { beatsIn: 8 + b }), b); if (v > 0.5 && was <= 0.5) ups++; was = v; }
  assert.equal(ups, 4);
  for (const c of CHAPTERS) if (c !== 'peak') assert.equal(surgeOf(story(c), 0.5), 0, c);
});
test('no strobing in a roll: kicks that come eight times a beat move nothing but what the beat clock moves', function () {
  for (const c of ['build', 'groove', 'peak'] as Chapter[]) {
    const at = function (kick: number): Record<string, number[]> {
      const s = pinned();
      for (let i = 0; i < 3; i++) s.update(frame(140, 40.3 + i / 26, 1 / 60, story(c, { p: 0.9 }), { audio: clock(140, 40.3 + i / 26, 1 / 60, { kick }) }));
      return numbers(s);
    };
    assert.deepEqual(at(1), at(0), c);
  }
  const s = pinned();
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m) for (const src of [m.vertexShader, m.fragmentShader]) assert.ok((src.match(/\buKick\b/g) || []).length <= 1, 'a shader lights up on the raw kick (its one mention is the shared declaration)');
  });
});
test('the floor only ever runs towards us, and its gates come with it across the wrap', function () {
  const s = pinned();
  let last = -1, wraps = 0;
  play(s, 140, 8, 60, function (n) { return story('groove', { beatsIn: 60 + n }); }, function () {
    const v = uniform(s, 'uGrid')[1];
    if (last >= 0) { let d = v - last; if (d < -160) { d += 320; wraps++; } assert.ok(d >= -1e-6 && d < 2, 'it moved ' + d); }
    last = v;
  });
  assert.ok(wraps > 1);
});

// ---------------------------------------------------------------- the great stones
type Great = { mesh: THREE.Mesh; fly: { value: THREE.Vector4 }; to: { value: THREE.Vector4 }; lit: THREE.Vector4 };
const great = function (s: CyberFuji): Great[] { return (s as unknown as { great: Great[] }).great; };
/** How far the great stones keep from the word on the screen (under 0: one lies on it), in halves of the screen's height, once they are larger there than the small ones ever are; Infinity: none in sight. */
function clearOfWord(s: CyberFuji): number {
  s.scene.updateMatrixWorld(true); s.camera.updateMatrixWorld(true);
  const box = new THREE.Box2(), p = new THREE.Vector3(), wide = s.camera.aspect;
  for (const x of [-0.5, 0.5]) for (const y of [-0.1, 0.1]) for (const z of [0, 0.62]) { s.logo.localToWorld(p.set(x * LOGO_WIDTH, y * LOGO_WIDTH, z)).project(s.camera); box.expandByPoint(new THREE.Vector2(p.x * wide, p.y)); }
  let least = Infinity;
  for (const q of great(s)) {
    if (!q.mesh.visible || q.fly.value.z < 0.5 || q.mesh.position.y < 0) continue;
    const far = -p.copy(q.mesh.position).applyMatrix4(s.camera.matrixWorldInverse).z;
    if (far < 1) continue;
    const r = 0.85 * q.mesh.scale.x / far / Math.tan(s.camera.fov * Math.PI / 360);
    p.copy(q.mesh.position).project(s.camera);
    if (r > 0.05) least = Math.min(least, box.distanceToPoint(new THREE.Vector2(p.x * wide, p.y)) - r);
  }
  return least;
}
test('a great stone never comes before the word: not in any view of the peak, nor on the way round the mountain', function () {
  let seen = 0;
  const bad: string[] = [];
  const watch = function (s: CyberFuji, what: string): void { const c = clearOfWord(s); if (c < Infinity) seen++; if (c < 0) bad.push(what + ': ' + c.toFixed(3)); };
  for (let view = 0; view < 4; view++) {
    const s = pinned(view);
    play(s, 140, 16, 52, function (n) { return story('peak', { beatsIn: Math.min(n + 2, ROUND), drops: 2 }); }, function (b, i) { if (b > 24 && i % 4 === 0) watch(s, 'view ' + view + ' beat ' + b.toFixed(1)); });
  }
  const s = pinned();
  play(s, 140, 16, 100, function (n) { return story('peak', { beatsIn: n + ROUND - 8, drops: 2 }); }, function (b, i) { if (b > 24 && i % 4 === 0) watch(s, 'round, beat ' + (b - 24 + ROUND).toFixed(1)); });
  assert.ok(seen > 1000, seen + ' looks');
  // one that is in the air as the peak ends flies on, and the word comes down from the summit meanwhile
  let after = 0;
  for (let view = 0; view < 4; view++) for (const next of ['breakdown', 'outro', 'groove', 'build'] as Chapter[]) for (const end of [16, 18.5, 20.5, 22]) for (const from of [40, ROUND + 40]) {
    const h = pinned(view);
    play(h, 140, 16, 13, function (n) { return n < end ? story('peak', { beatsIn: from + n, drops: 2 }) : story(next, { p: (n - end) / 64, beatsIn: n - end, drops: 2, from: 'peak' }); }, function (b, i) {
      if (b < 16 + end || i % 2) return;
      const c = clearOfWord(h);
      if (c < Infinity) after++;
      if (c < 0) bad.push('view ' + view + ', from beat ' + (from + end) + ' into a ' + next + ', ' + (b - 16 - end).toFixed(1) + ' beats on: ' + c.toFixed(3));
    });
  }
  assert.ok(after > 500, after + ' looks after a peak');
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' of ' + seen);
});
test('a great stone goes into the lake on the first beat of a bar, flies without a jump, and none is there when nothing burns', function () {
  for (const c of CHAPTERS) if (c !== 'drop' && c !== 'peak') {
    const s = pinned();
    play(s, 140, 16, 5, function (n) { return story(c, { p: 0.3, beatsIn: n, drops: 2 }); }, function () { assert.ok(great(s).every(function (q) { return !q.mesh.visible && q.fly.value.z < 0.01; }), c); });
  }
  const s = pinned(), was = [new THREE.Vector3(), new THREE.Vector3()], u = [9, 9], seen = [false, false];
  let down = 0;
  play(s, 140, 16, 40, function (n) { return story('peak', { beatsIn: n, drops: 2 }); }, function (beat) {
    great(s).forEach(function (q, i) {
      const at = q.fly.value.x;
      if (u[i] < 1 && at >= 1) { down++; const off = Math.abs(beat / 4 - Math.round(beat / 4)) * 4; assert.ok(off < 0.05, 'down at beat ' + beat); }
      if (seen[i] && q.mesh.visible) assert.ok(q.mesh.position.distanceTo(was[i]) < 1.6, 'a jump of ' + q.mesh.position.distanceTo(was[i]) + ' at beat ' + beat);
      was[i].copy(q.mesh.position); u[i] = at; seen[i] = q.mesh.visible;
    });
  });
  assert.ok(down >= 20, down + ' came down');
  // and one that is on its way as the peak ends goes in all the same, whole
  let whole = 0;
  for (const next of ['breakdown', 'outro', 'groove'] as Chapter[]) for (const end of [18, 19.5, 21, 22.5]) {
    const h = pinned(), on = [false, false];
    play(h, 140, 16, 13, function (n) { return n < end ? story('peak', { beatsIn: n + 20, drops: 2 }) : story(next, { p: 0.1, beatsIn: n - end, drops: 2, from: 'peak' }); }, function (beat) {
      great(h).forEach(function (q, i) {
        const v = q.fly.value;
        if (beat < 16 + end) on[i] = v.x > 0.1 && v.x < 0.95;
        else if (on[i] && v.x >= 1) { on[i] = false; whole++; assert.ok(v.z > 0.95 && q.lit.w > 0.95, next + ', ' + end + ': of its splash only ' + v.z.toFixed(2)); }
      });
    });
    assert.ok(!on[0] && !on[1], next + ', ' + end + ': one never came down');
  }
  assert.ok(whole >= 12, whole + ' went in after a peak');
});
/** The made-up track on a deck, from beat `from` on, `beats` of it, through the page's own deck code into the scene; at beat `at` the DJ cues to beat `to`. */
function decked(seed: number, from: number, beats: number, at: number, to: number, each: (s: CyberFuji, beat: number, step: number) => void): void {
  const r = new Rig({ 'A|nobody|167': 'cyberfuji' }, ['Cyber Fuji', 'Horizon']), c = new Cdj(1), s = pinned(seed);
  r.send({ t: 'track', deck: 1, analysis: named('A') });
  c.ms = ms(from); c.playing = c.onAir = true; r.cdjs = [c];
  let step = 0, cued = false;
  r.each = function () {
    s.update(Object.assign({ audio: r.a, t: r.t, beats: r.a.beatPos, travel: r.a.beatPos, dt: 0.017, colors: colors(), variant: 0, story: r.director.cur.clock.story }, AT_REST) as Frame);
    each(s, c.ms / BEAT, step++);
  };
  for (let i = 0; i < beats * BEAT; i++) { if (!cued && at >= 0 && c.ms >= ms(at)) { cued = true; c.ms = ms(to); } r.step(); }
  assert.ok(at < 0 || cued, 'the cue was made');
}
const DROP = 160, PEAK = 176, PEAK_END = 224; // of the made-up track: its first drop, the peak after it
test('what is in the air flies on through every cue and over the end of the peak: nothing goes to another place, comes or leaves in one frame', function () {
  const cues: Array<[string, number, number]> = [];
  for (const b of [4, 8, 11.8, 20, 34.5]) { cues.push(['from beat ' + b + ' back to the peak\'s first', PEAK + b, PEAK]); cues.push(['from beat ' + b + ' back to the drop\'s first', PEAK + b, DROP]); }
  cues.push(['forward from beat 2.6 to 21', PEAK + 2.6, PEAK + 21], ['out of the peak, back into the groove', PEAK + 11.5, 40], ['none: over the peak\'s end', -1, 0], ['none: over the peak\'s end, from elsewhere', -1, 1]);
  const bad: string[] = [];
  let flying = 0, looks = 0;
  for (let view = 0; view < 4; view++) for (const [what, at, to] of cues) {
    const from = at < 0 ? PEAK_END - 14 + to : at - 9, p = new THREE.Vector3(), eye = new THREE.Vector3(), was = [new THREE.Vector4(), new THREE.Vector4()], wake = [new THREE.Vector4(), new THREE.Vector4()];
    let thrown = NaN, told = 0;
    decked(view, from, 24, at, to, function (s, beat, step) {
      s.scene.updateMatrixWorld(true); s.camera.updateMatrixWorld(true);
      const other = step < 90 || eye.distanceTo(s.camera.position) > 6; // it begins, or the camera cuts to another place: another picture
      eye.copy(s.camera.position);
      const say = function (x: string): void { if (told++ < 2) bad.push('view ' + view + ', ' + what + ', at beat ' + beat.toFixed(2) + ': ' + x); };
      great(s).forEach(function (q, i) {
        // where it is on a screen of 1920 x 1080 and its size there; is it there at all (not: nothing of it, or it has gone under)
        const far = -p.copy(q.mesh.position).applyMatrix4(s.camera.matrixWorldInverse).z, there = q.mesh.visible && q.mesh.position.y > -0.3;
        p.copy(q.mesh.position).project(s.camera);
        const inside = far > 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1, px = 0.85 * q.mesh.scale.x / Math.max(far, 1) / Math.tan(s.camera.fov * Math.PI / 360) * 540, x = 960 + 960 * p.x, y = 540 - 540 * p.y, o = was[i];
        const name = 'a great stone of ' + Math.max(px, o.z).toFixed(0) + ' pixels';
        if (!other && there && o.w > 0 && (inside || o.w > 1)) { looks++; const d = Math.hypot(x - o.x, y - o.y); if (d > 60 + 1.5 * px) say(name + ' goes from ' + o.x.toFixed(0) + ' ' + o.y.toFixed(0) + ' to ' + x.toFixed(0) + ' ' + y.toFixed(0)); }
        else if (!other && there && inside && px > 3 && o.w === 0) say(name + ' comes in one frame');
        else if (!other && !there && inside && q.mesh.position.y > -0.3 && o.w > 1 && o.z > 3) say(name + ' leaves in one frame');
        if (at >= 0 && Math.abs(beat - at) < 0.05 && there && inside) flying++;
        o.set(x, y, px, there ? (inside ? 2 : 1) : 0);
        // its splash, its ring and its trail
        const f = q.fly.value, w = wake[i];
        if (!other && w.z > 0.05 && w.x > 0.1 && f.x < w.x) say('its splash or its trail begins anew at ' + f.x.toFixed(2) + ' from ' + w.x.toFixed(2));
        w.copy(f);
      });
      // the small ones and the sparks: a stone's place is worked out from this clock
      const now = uniform(s, 'uThrow')[0], d = ((now - thrown + 32) % 64 + 64) % 64 - 32;
      if (!other && Math.abs(uniform(s, 'uThrow')[3]) > 0.02 && !(d > -1e-6 && d < 0.12)) say('the small ones\' clock goes on by ' + d.toFixed(2) + ' beats');
      thrown = now;
    });
  }
  assert.ok(flying >= 12 && looks > 2000, flying + ' cues with a great stone in the air, ' + looks + ' looks');
  assert.deepEqual(bad.slice(0, 24), [], bad.length + ' in all');
});
test('the ring on the lake and its light stay where the stone went in, as the splash does', function () {
  const s = pinned(), off: string[] = [];
  let rings = 0;
  play(s, 140, 16, 30, function (n) { return story('peak', { beatsIn: n, drops: 2 }); }, function (beat) {
    great(s).forEach(function (q) {
      if (q.lit.z >= 0 || q.lit.w < 0.01) return; // still in the air
      rings++;
      const d = Math.hypot(q.lit.x - q.to.value.x, q.lit.y - q.to.value.z);
      if (d > 0.01) off.push('at beat ' + beat.toFixed(2) + ' the ring is ' + d.toFixed(1) + ' from its splash');
    });
  });
  assert.ok(rings > 300, rings + ' looks at a ring');
  assert.deepEqual(off.slice(0, 5), [], off.length + ' of ' + rings);
});

// ---------------------------------------------------------------- the mountain
test('the moon\'s shadows: none on a plain, one on the far side of a wall and none on the near one', function () {
  const ground = new Float32Array(N * N).fill(2);
  assert.ok(moonShade(ground).every(function (v) { return v === 255; }));
  for (let y = 0; y < N; y++) for (let x = 250; x < 262; x++) ground[y * N + x] = 9; // a wall from front to back; the moon is at its left
  const lit = moonShade(ground), row = 128 * 256;
  assert.ok(lit[row + 118] === 255 && lit[row + 134] === 0 && lit[row + 240] === 255, [118, 134, 240].map(function (x) { return lit[row + x]; }).join(' '));
  const real = moonShade(mountain().height);
  let dark = 0;
  for (const v of real) if (v < 60) dark++;
  assert.ok(dark > 0.04 * real.length && dark < 0.4 * real.length, 'Fuji has a dark side, and is not all dark: ' + dark / real.length);
});
test('every helper that bakes the mountain is right on the simplest input: a constant, and a single cell', function () {
  const flat = function (v: number): Float32Array { return new Float32Array(N * N).fill(v); }, one = function (k: number, v: number, base = 0): Float32Array { const a = flat(base); a[k] = v; return a; };
  const sum = function (a: Float32Array): number { let s = 0; for (const v of a) s += v; return s; }, mid = 256 * N + 256;
  for (const r of [1, 4, 9]) {
    for (const v of blur(flat(10), r)) assert.ok(Math.abs(v - 10) < 1e-3, 'blur of a constant 10, r ' + r + ': ' + v);
    const b = blur(one(mid, 1), r);
    assert.ok(Math.abs(sum(b) - 1) < 1e-4, 'blur of one cell sums to it, r ' + r + ': ' + sum(b));
    assert.ok(Math.abs(b[mid - 1] - b[mid + 1]) < 1e-7 && Math.abs(b[mid - N] - b[mid + N]) < 1e-7 && b[mid - 2 * r - 1] < 1e-9, 'and lies evenly round it');
  }
  // rain on a plain does nothing; on one high cell it only takes from it, and never makes rock
  const plain = flat(5);
  erode(plain, 2000);
  for (const v of plain) assert.equal(v, 5);
  const peak = one(mid + 40, 9, 5), before = sum(peak);
  erode(peak, 20000);
  assert.ok(peak.every(Number.isFinite) && peak[mid + 40] <= 9 && sum(peak) <= before + 0.5, 'one high cell: ' + peak[mid + 40] + ', in all ' + (sum(peak) - before));
  // water: none runs on a plain; one low cell gets its eight neighbours' and its own; down a slope a row gives all it has
  for (const v of gather(flat(5))) assert.equal(v, 1);
  const well = gather(one(mid, 4, 5));
  assert.equal(well[mid], 9);
  const slope = flat(0);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) slope[y * N + x] = 20 - x * 0.03;
  assert.equal(gather(slope)[256 * N + 300], 300, 'every cell above it in its row (the border gives none), and its own');
  // a look between the cells
  assert.equal(sample(flat(3), N, 12.3, -7.7), 3);
  const at = function (i: number): number { return ((i + 0.5) / N - 0.5) * 100; };
  assert.ok(Math.abs(sample(one(mid, 1), N, at(256), at(256)) - 1) < 1e-6 && Math.abs(sample(one(mid, 1), N, at(256.5), at(256)) - 0.5) < 1e-6);
  // the noise: inside 0..1, one with itself across a cell's edge; the cloud of it tiles
  for (let i = 0; i < 400; i++) { const x = i * 0.37 - 60, y = i * 0.21 - 30, v = vnoise(x, y); assert.ok(v >= 0 && v <= 1 && Math.abs(vnoise(Math.ceil(x) - 1e-7, y) - vnoise(Math.ceil(x) + 1e-7, y)) < 1e-5); }
  const vol = mountain().vol.image as unknown as { data: Uint8Array; width: number }, V = vol.width;
  for (const ch of [0, 1]) {
    let seam = 0, near = 0;
    for (let y = 0; y < V; y++) for (let z = 0; z < V; z++) { const c = function (x: number): number { return vol.data[((z * V + y) * V + x) * 4 + ch]; }; seam += Math.abs(c(V - 1) - c(0)); near += Math.abs(c(20) - c(21)); }
    assert.ok(seam < near * 1.6, 'channel ' + ch + ': the seam ' + seam + ', beside it ' + near);
  }
});
test('the hollows of the mountain are a map of its gullies: high in them, low on the ribs, dead nowhere', function () {
  const d = mountain().surf.image.data as unknown as Uint8Array;
  let dead = 0, all = 0, total = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.hypot(x - 256, y - 256) * 100 / N;
    if (r < 4 || r > 42) continue;
    const v = d[(y * N + x) * 4 + 2];
    all++; total += v; if (v === 0 || v === 255) dead++;
  }
  assert.ok(dead / all < 0.08, (100 * dead / all).toFixed(1) + ' % of it is at an end of its range');
  assert.ok(Math.abs(total / all / 255 - 0.5) < 0.08, 'its middle is the even slope: ' + total / all / 255);
});
test('no falloff is written for one side of its origin only: past the line it is measured from it would grow', function () {
  pinned().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m) return;
    for (const src of [m.vertexShader, m.fragmentShader]) {
      // exp(-(a - b) ...) is over 1 where a < b: it wants max(a - b, 0.0), abs() or a length
      const bad = src.slice(src.indexOf('#define CZ') + 1).match(/exp\(-\([^()]* - [^()]*\)[^;]{0,40}/g);
      assert.equal(bad, null, String(bad));
    }
  });
});
test('a spark is drawn along the way it goes: down, and up in a build', function () {
  const s = pinned();
  let was = -1, up = 0, down = 0;
  const look = function (): void {
    const fell = uniform(s, 'uField'), spark = (s as unknown as { fields: Array<{ field: { value: THREE.Vector4 }; kind: { value: THREE.Vector4 } }> }).fields[2];
    assert.ok(fell.length === 4);
    let d = spark.field.value.y - was;
    if (was >= 0) { if (d > 112) d -= 224; if (d < -112) d += 224; if (Math.abs(d) > 2e-3) { assert.equal(Math.sign(d), Math.sign(spark.kind.value.w), d + ' and ' + spark.kind.value.w); if (d < 0) up++; else down++; } }
    was = spark.field.value.y;
  };
  play(s, 140, 16, 12, function (n) { return story('build', { p: Math.min(1, n / 28), beatsIn: n }); }, look);
  play(s, 140, 44.1, 5, function (n) { return story('drop', { p: n / 16, beatsIn: n }); }, look);
  assert.ok(up > 100 && down > 100, up + ' up, ' + down + ' down');
});
test('the mountain: the summit at its height, long slopes to the shore, no pit round the rim', function () {
  const h = mountain().height, n = Math.sqrt(h.length), at = function (x: number, z: number): number { return h[Math.round((z / 100 + 0.5) * n) * n + Math.round((x / 100 + 0.5) * n)]; };
  let last = SUMMIT + 1;
  for (const r of [3, 6, 10, 15, 21, 28, 36, 44]) {
    let sum = 0;
    for (let i = 0; i < 48; i++) sum += at(Math.sin(i / 48 * Math.PI * 2) * r, Math.cos(i / 48 * Math.PI * 2) * r) / 48;
    assert.ok(sum < last - 0.8, 'it falls all the way: ' + sum + ' at ' + r + ', before ' + last);
    last = sum;
  }
  assert.ok(last < 1.6, 'it reaches the water: ' + last);
  let top = 0;
  for (const v of h) { assert.ok(Number.isFinite(v)); top = Math.max(top, v); }
  assert.ok(Math.abs(top - SUMMIT) < 1.2, 'the summit: ' + top);
});
test('the rivers start at the crater, reach the shore, and run on every side the camera sees', function () {
  const t = mountain().lava, d = t.image.data as unknown as Uint8Array, n = t.image.width, ring = function (r: number): number[] {
    const on: number[] = [];
    for (let a = -80; a <= 80; a++) { const x = Math.sin(a * Math.PI / 180) * r, z = Math.cos(a * Math.PI / 180) * r, k = (Math.round((z / 100 + 0.5) * n) * n + Math.round((x / 100 + 0.5) * n)) * 4; if (d[k] > 90 && d[k + 2] < 128) on.push(a); }
    return on;
  };
  const sides = function (on: number[]): number { return [[-80, -48], [-48, -16], [-16, 16], [16, 48], [48, 80]].filter(function (s) { return on.some(function (a) { return a >= s[0] && a <= s[1]; }); }).length; };
  // and round the back, which the way round it shows: no third of it is dark. In a channel of their own: only there are they lit
  for (const r of [12, 24, 40]) for (const from of [80, 147, 213]) {
    let on = 0;
    for (let a = from; a < from + 67; a++) { const x = Math.sin(a * Math.PI / 180) * r, z = Math.cos(a * Math.PI / 180) * r; if (d[(Math.round((z / 100 + 0.5) * n) * n + Math.round((x / 100 + 0.5) * n)) * 4 + 3] > 90) on++; }
    assert.ok(on >= 2, 'behind, at ' + r + ', from ' + from + ' degrees: ' + on);
  }
  let own = 0, spoilt = 0; // where only a far river runs, the three channels the old views read are empty
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 0 && d[k] === 0) { own++; if (d[k + 1] > 0 || d[k + 2] > 0) spoilt++; }
  // (a near river's faintest edge is 0 deep, rounded, and has its path all the same: some dozens of texels)
  assert.ok(own > 50000 && spoilt < own / 1000, spoilt + ' of ' + own + ' texels of the far rivers write into the near rivers\' channels');
  for (const r of [12, 24, 40]) { const on = ring(r); assert.ok(sides(on) >= 4, 'at ' + r + ': ' + on); assert.ok(on.length < 100, 'rivers, not a sheet, at ' + r + ': ' + on.length); }
});

// ---------------------------------------------------------------- the palettes
test('in all eight palettes the fire is warmer than the water, and no colour is out of its range', function () {
  const lum = function (c: number[]): number { return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722; };
  PALETTES.forEach(function (p, i) {
    const s = pinned();
    s.update(frame(126, 20, 1 / 60, story('peak'), { colors: colors(i) }));
    const warm = uniform(s, 'uWarm'), cool = uniform(s, 'uCool'), pale = uniform(s, 'uPale'), deep = uniform(s, 'uDeep');
    assert.ok(warm[0] - warm[2] >= cool[0] - cool[2] - 1e-6, p.name + ': warm ' + warm + ', cool ' + cool);
    for (const c of [warm, cool, pale, deep]) assert.ok(c.every(function (x) { return x >= 0 && x <= 2; }) && lum(c) > 0.02, p.name + ': ' + c);
    assert.ok(lum(pale) > lum(deep), p.name);
  });
});

// ---------------------------------------------------------------- its own exit and entrance
const OWN: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number }> = [
  { name: 'the night, between two tracks', moment: 'phrase', side: 'exit', beats: 8 },
  { name: 'the night at a breakdown', moment: 'break', side: 'exit', beats: 8 },
  { name: 'the night at a return', moment: 'return', side: 'exit', beats: 3 },
  { name: 'its eruption, on a drop', moment: 'drop', side: 'arrive', beats: 1 },
  { name: 'the dawn at a return', moment: 'return', side: 'arrive', beats: 3 },
  { name: 'the dawn between two tracks', moment: 'phrase', side: 'arrive', beats: 6 },
];
const change = function (m: { moment: Moment; side: 'exit' | 'arrive'; beats: number }, v: number): Partial<Frame> {
  return m.side === 'exit' ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats } : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
};
test('it declares its own exit and entrance, and says that its drop is its own', function () {
  const s = new CyberFuji();
  const own: string[] = [];
  for (const side of ['exit', 'arrive'] as const) {
    const w = s.moves[side] as Record<string, unknown>;
    for (const k of Object.keys(w)) if (typeof w[k] === 'object') own.push(side + ' ' + k + ' ' + (w[k] as { own: number }).own);
  }
  assert.deepEqual(own.sort(), OWN.map(function (m) { return m.side + ' ' + m.moment + ' ' + m.beats; }).sort());
  assert.equal(s.story.drop, 'own');
  const plain = { name: 'Plain', kind: 'both', moves: undefined } as unknown as Scene;
  const p = plan('phrase', s, plain, function () { return 0.5; }, null);
  assert.ok(p.outOwn && p.style === 'fade' && p.out > 0, 'between two tracks it leaves with its own night');
});

const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over over it as it comes in (not own)', { arrive: 0.3, moment: 'break', own: false, moveBeats: 16 }],
  ['its own exit at its first frame', { exit: 0, moment: 'phrase', own: true, moveBeats: 8 }],
  ['its own entrance at its last frame', { arrive: 1, moment: 'phrase', own: true, moveBeats: 6 }],
];
for (const [name, over] of RESTS) {
  test('at rest, ' + name + ': exactly its usual picture', function () {
    const a = pinned(), b = pinned();
    for (let i = 0; i < 4; i++) {
      const st = story('groove', { beatsIn: 30 + i / 30 });
      a.update(frame(128, 20 + i / 30, 1 / 60, st));
      b.update(frame(128, 20 + i / 30, 1 / 60, st, over));
      assert.deepEqual(numbers(b), numbers(a), 'frame ' + i);
    }
    assert.deepEqual(uniform(a, 'uNight'), [0, -100, -100, 1]);
  });
}
test('its exit and entrance from every chapter run back cleanly: afterwards it is where it would have been', function () {
  for (const m of OWN) for (const c of CHAPTERS) {
    const still = pinned(), moved = pinned();
    let differed = false;
    for (let i = 0; i <= 50; i++) {
      const beat = 20 + i * 140 / 3600, v = i <= 20 ? i / 40 : i <= 40 ? (40 - i) / 40 : 0, st = story(c, { beatsIn: 10 + beat });
      const over = m.side === 'exit' ? change(m, v) : i <= 40 ? change(m, 1 - v) : {};
      still.update(frame(140, beat, 1 / 60, st));
      moved.update(frame(140, beat, 1 / 60, st, over));
      if (i === 20) differed = uniform(moved, 'uNight')[0] > 0.04 && uniform(moved, 'uNight')[2] > -5;
      if (i >= 40) assert.deepEqual(numbers(moved), numbers(still), m.name + ' from ' + c + ', frame ' + i);
    }
    assert.equal(differed, m.moment !== 'drop', m.name + ' from ' + c + ': the night shows, but not over a drop');
  }
});
test('it can come in on its own drop: the hit is there on the first frame, whole, and no night lies over it', function () {
  const s = pinned();
  for (let i = 0; i < 26; i++) {
    const n = i * 140 / 3600;
    s.update(frame(140, 64 + n, i ? 1 / 60 : 0, story('drop', { beatsIn: n, p: n / 16, entered: i === 0, from: null }), change({ moment: 'drop', side: 'arrive', beats: 1 }, Math.min(1, n))));
    if (i === 0) assert.ok(uniform(s, 'uWay')[0] === 1 && uniform(s, 'uHeat')[1] > 0.5, 'the flash and the pillar: ' + uniform(s, 'uWay') + ' ' + uniform(s, 'uHeat'));
    assert.deepEqual(uniform(s, 'uNight'), [0, -100, -100, 1], 'frame ' + i);
  }
});
test('the night: a pure function of the change; the logo is the last light; no part of it in one frame, also at 174 BPM', function () {
  assert.deepEqual(nightOf({ own: true, exit: 0, arrive: 1, moment: 'phrase' }), [0, -100, -100, 1]);
  const full = nightOf({ own: true, exit: 1, arrive: 1, moment: 'phrase' });
  assert.ok(full[0] === 1 && full[1] > 120 && full[2] > SUMMIT + 3 && full[3] === 0, 'all of it: ' + full);
  const first = nightOf({ own: true, exit: 0, arrive: 0, moment: 'phrase' });
  assert.ok(first[0] < 0.6 && first[2] < SUMMIT - 8 && first[3] === 1, 'it comes in out of the half dark, its summit and its logo lit: ' + first);
  const late = nightOf({ own: true, exit: 0.7, arrive: 1, moment: 'phrase' });
  assert.ok(late[0] > 0.6 && late[1] > 100 && late[3] === 1, 'the logo still shines when the rest has gone: ' + late);
  for (const v of [NaN, -2, 3]) for (const x of nightOf({ own: true, exit: v, arrive: v, moment: 'phrase' })) assert.ok(Number.isFinite(x));
  for (const m of OWN) {
    const step = 174 / 3600 / m.beats;
    for (let v = 0.0001; v + step <= 1; v += step) {
      const a = nightOf({ own: true, exit: v, arrive: 1, moment: m.moment }), b = nightOf({ own: true, exit: v + step, arrive: 1, moment: m.moment });
      assert.ok(Math.abs(a[0] - b[0]) < 0.1 && Math.abs(a[3] - b[3]) < 0.28, m.name + ' at ' + v.toFixed(2) + ': ' + a + ' to ' + b);
    }
  }
});

test('the scene stands at the page\'s sizes: the mirror follows the frame', function () {
  const s = pinned();
  s.resize(3840, 2160);
  assert.ok(Math.abs(s.camera.aspect - 16 / 9) < 1e-6);
  assert.ok(CENTRE_Z + FOOT < -40, 'the lake has room before the mountain');
});
