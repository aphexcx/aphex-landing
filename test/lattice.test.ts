// Lattice, the station: twelve thousand logos in three formations, one story.
// What must hold whatever the music does: update() never throws and every number it hands the GPU is finite; any
// chapter can follow any other without a jump, and ends in the same picture; a chapter can be held for minutes and
// still moves on every kick; nothing flies into the camera; what covers the big logo comes and goes over beats and
// leaves it whole again; its own exit and entrance
// run from any chapter, can run backwards, and leave no trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COUNT, girders, Lattice, lattice, SHARES, slab } from '../src/visualizer/scenes/lattice';
import { AT_REST, Frame, GLSL_COMMON, Moment, Scene } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { plan } from '../src/visualizer/transitions';

const BPM = 140;
const COLS = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };

/** A scene entered with a fixed random draw, so two of them start alike (enter() picks the first look at random). */
function fresh(): Lattice {
  const r = Math.random;
  Math.random = () => 0.3;
  try {
    const s = lattice();
    s.enter();
    s.resize(1920, 1080);
    return s;
  } finally {
    Math.random = r;
  }
}

function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: BPM, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}

/** A made-up track: its chapters and their lengths in beats. The frame at beat `b` of it (the music starts at beat 100). */
type Track = Array<[Chapter, number]>;
function storyAt(track: Track, b: number, mic = false): Story {
  let from = 0, i = 0, drops = 0;
  while (i < track.length - 1 && b >= from + track[i][1]) { if (track[i][0] === 'drop') drops++; from += track[i][1]; i++; }
  if (track[i][0] === 'drop') drops++;
  const len = track[i][1], inside = b - from;
  let toDrop: number | null = null, at = from + len;
  for (let j = i + 1; j < track.length && toDrop === null; j++) { if (track[j][0] === 'drop') toDrop = at - b; at += track[j][1]; }
  return { chapter: track[i][0], p: Math.min(1, inside / len), beatsIn: inside, beatsLeft: mic ? null : Math.max(0, len - inside), toDrop: mic ? null : toDrop,
    drops, vocal: 0, source: mic ? 'microphone' : 'decks', entered: false, from: null };
}
function at(track: Track, b: number, change: Partial<Frame> = {}, dt = 1 / 60, bpm = BPM): Frame {
  const beatPos = 100 + b, phase = beatPos - Math.floor(beatPos), t = b * 60 / bpm, story = storyAt(track, b);
  const quiet = story.chapter === 'breakdown';
  const a = audio({ time: 30 + t, dt, bpm, beatPos, beatPhase: phase, beatIndex: Math.floor(beatPos), beatInBar: Math.floor(beatPos) % 4, barPhase: (beatPos % 4) / 4,
    beat: Math.exp(-phase * 5), kick: quiet ? 0 : Math.exp(-phase * 6), intensity: quiet ? 0.12 : 0.9, onKick: !quiet && phase < bpm / 3600, onBeat: phase < bpm / 3600 });
  return Object.assign({ audio: a, t, beats: b, travel: b * 0.9, dt, colors: COLS, variant: Math.floor(b / 16), story }, AT_REST, change) as Frame;
}
const STEP = BPM / 3600;

function batches(s: Lattice): Array<{ n: number; data: Float32Array }> {
  const x = s as unknown as { near: { n: number; data: Float32Array }; far: { n: number; data: Float32Array } };
  return [x.near, x.far];
}
function uniforms(s: Lattice): Record<string, THREE.IUniform> { return (s as unknown as { u: Record<string, THREE.IUniform> }).u; }

/** Everything that reaches the GPU this frame and is not a finite number. */
function broken(s: Lattice): string[] {
  const bad: string[] = [];
  for (const [k, v] of Object.entries(snapUniforms(s))) if (v.some((n) => !Number.isFinite(n))) bad.push(k);
  for (const b of batches(s)) for (let i = 0; i < b.n * 16; i++) if (!Number.isFinite(b.data[i])) { bad.push('a logo, number ' + i % 16); break; }
  if (!s.camera.projectionMatrix.elements.concat(s.camera.quaternion.toArray(), s.camera.position.toArray()).every(Number.isFinite)) bad.push('the camera');
  return bad;
}
function snapUniforms(s: Lattice): Record<string, number[]> {
  const out: Record<string, number[]> = {}, u = uniforms(s);
  for (const k of Object.keys(u).sort()) {
    const v = u[k].value as unknown;
    if (typeof v === 'number') out[k] = [v];
    else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4) out[k] = v.toArray();
    else if (v instanceof THREE.Color) out[k] = [v.r, v.g, v.b];
    else if (v instanceof THREE.Matrix3) out[k] = Array.from(v.elements);
  }
  return out;
}
/** The whole picture as numbers: every uniform, the camera, every drawn logo. */
function snap(s: Lattice): number[] {
  const out: number[] = ([] as number[]).concat(...Object.values(snapUniforms(s)), s.camera.position.toArray(), s.camera.quaternion.toArray());
  for (const b of batches(s)) { out.push(b.n); for (let i = 0; i < b.n * 16; i += 37) out.push(b.data[i]); }
  return out;
}

const NAN = Number.NaN;
const ODD: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['no story at all', { story: undefined as unknown as Story }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false }) }],
  ['NaN everywhere', { t: NAN, beats: NAN, travel: NAN, dt: NAN, variant: NAN, audio: audio({ intensity: NAN, beatPos: NAN, beatPhase: NAN, barPhase: NAN, kick: NAN, bpm: NAN }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['no colours', { colors: undefined as unknown as Frame['colors'] }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 4095.99, audio: audio({ beatPos: 9.3e4 + 0.4, beatPhase: 0.4 }) }],
];
for (const [name, over] of ODD) {
  test('Lattice with ' + name + ': no throw, every number finite, in every chapter', function () {
    for (const chapter of CHAPTERS) for (const p of [0, 0.4, 1]) {
      const s = fresh();
      const story = Object.assign({}, STORY_AT_REST, { chapter, p, beatsIn: p * 32, beatsLeft: p === 1 ? 0 : null, toDrop: p === 0.4 ? 0 : null });
      for (let i = 0; i < 2; i++) s.update(Object.assign(at([['groove', 64]], 3 + i * STEP), { story }, over));
      assert.deepEqual(broken(s), [], chapter + ' at ' + p);
    }
  });
}

// ---- any chapter can follow any other ----------------------------------------------------------------------------

function eye(s: Lattice): THREE.Vector3 { return s.camera.position.clone(); }

for (const to of CHAPTERS) {
  test('Lattice: ' + to + ' can follow any chapter: no jump of the camera or the logos on the way, and the same picture in the end', function () {
    const LEN = 48;
    for (const before of CHAPTERS) {
      if (before === to) continue;
      const s = fresh();
      const track: Track = [[before, 20.5], [to, LEN]];
      let last: { eye: THREE.Vector3; pos: Float32Array; size: Float32Array } | null = null;
      for (let b = 14; b < 20.5 + 12; b += STEP) {
        s.update(at(track, b));
        const now = { eye: eye(s), pos: s.pos.slice(), size: s.size.slice() };
        const cut = to === 'drop' && b >= 20.5 && b < 20.5 + 1; // the drop is a cut under its flash
        if (last && !cut && b > 14.5) {
          const d = now.eye.distanceTo(last.eye);
          assert.ok(d < 3.2, before + ' to ' + to + ': the camera moves ' + d.toFixed(2) + ' in a frame at beat ' + b.toFixed(2));
          // a logo that is seen before and after does not jump (when a layer comes round again it is grown out first)
          let far = 0, which = -1;
          for (let i = 0; i < COUNT; i += 5) {
            if (now.size[i] < 0.25 || last.size[i] < 0.25) continue;
            const m = Math.hypot(now.pos[i * 3] - last.pos[i * 3], now.pos[i * 3 + 1] - last.pos[i * 3 + 1], now.pos[i * 3 + 2] - last.pos[i * 3 + 2]);
            if (m > far) { far = m; which = i; }
          }
          assert.ok(far < 8, before + ' to ' + to + ': logo ' + which + ' moves ' + far.toFixed(2) + ' in a frame at beat ' + b.toFixed(2));
        }
        last = now;
        // what is shown on the way lies between the two chapters: no light below nothing or over the top, no camera through the logo
        SHARES.forEach((k) => assert.ok(s.now[k] >= 0 && s.now[k] <= 1, before + ' to ' + to + ': number ' + k + ' is ' + s.now[k] + ' at beat ' + b.toFixed(2)));
        assert.ok(now.eye.length() > 13, before + ' to ' + to + ': ' + now.eye.length().toFixed(1) + ' from the big logo at beat ' + b.toFixed(2));
      }
      assert.deepEqual(broken(s), []);
      for (let b = 20.5 + 12; b < 20.5 + 47.9; b += 0.25) s.update(at(track, b, {}, 0.25 * 60 / BPM));
      const p = fresh();
      for (let b = 20.5; b < 20.5 + 47.9; b += 0.25) p.update(at([[before, 20.5], [to, LEN]], b, {}, 0.25 * 60 / BPM));
      assert.ok(eye(s).distanceTo(eye(p)) < 0.4, before + ' to ' + to + ': the camera ends where the chapter wants it');
      for (const k of ['uAir', 'uHero', 'uBore', 'uChamb']) {
        const x = uniforms(s)[k].value.toArray() as number[], y = uniforms(p)[k].value.toArray() as number[];
        x.forEach((n, i) => assert.ok(Math.abs(n - y[i]) < 0.02 + 0.01 * Math.abs(y[i]), before + ' to ' + to + ': ' + k + '[' + i + '] ' + n + ' against ' + y[i]));
      }
    }
  });
}

/** Which formation the logos stand in, chapter by chapter. */
const FORMS: Record<Chapter, string> = { intro: 'site', groove: 'crystal', breakdown: 'crystal', build: 'crystal', drop: 'crystal', peak: 'flock', outro: 'rows' };

test('Lattice: what moves goes on moving when the chapter changes: neither the logos nor the camera stop dead on the change', function () {
  const wrong: string[] = [];
  for (const before of CHAPTERS) for (const to of CHAPTERS) {
    if (to === before || to === 'drop') continue;                      // (the drop is a cut)
    for (const phase of [0.02, 0.17, 0.5]) {                           // on the beat, as late as the decks say it, off the beat
      const s = fresh(), when = 24 + phase, track: Track = [[before, when], [to, 32]];
      let b = 16 + phase / 2;
      for (; b < when - 3; b += 0.1) s.update(at(track, b, {}, 0.1 * 60 / BPM));
      let pos = s.pos.slice(), size = s.size.slice(), e = eye(s), was = [0, 0];
      for (; ; b += STEP) {
        s.update(at(track, b));
        let sum = 0, n = 0;
        for (let i = 0; i < COUNT; i += 3) if (size[i] > 0.25 && s.size[i] > 0.25) { sum += Math.hypot(s.pos[i * 3] - pos[i * 3], s.pos[i * 3 + 1] - pos[i * 3 + 1], s.pos[i * 3 + 2] - pos[i * 3 + 2]); n++; }
        const now = [n ? sum / n : 0, eye(s).distanceTo(e)];
        pos = s.pos.slice(); size = s.size.slice(); e = eye(s);
        if (b >= when) {
          const how = before + ' to ' + to + ' at ' + phase + ' of a beat: ';
          if (FORMS[before] !== FORMS[to] && was[0] > 0.02 && now[0] < 0.5 * was[0]) wrong.push(how + 'the logos go from ' + was[0].toFixed(3) + ' a frame to ' + now[0].toFixed(3));
          if (was[1] > 0.02 && now[1] < 0.3 * was[1]) wrong.push(how + 'the camera goes from ' + was[1].toFixed(3) + ' a frame to ' + now[1].toFixed(3));
          break;
        }
        was = now;
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test('Lattice: nothing switches in one frame when a chapter gives way to another: not a light, not a colour, not a uniform', function () {
  const glow = (s: Lattice): number[] => {
    const out = [0, 0, 0, 0];
    for (let i = 0; i < COUNT; i++) for (let k = 0; k < 4; k++) out[k] += s.size[i] * s.lit[i * 4 + k];
    return out;
  };
  for (const before of CHAPTERS) for (const to of CHAPTERS) {
    if (to === before || to === 'drop') continue;                      // (a drop hits at once)
    const s = fresh(), track: Track = [['groove', 4], [before, 24.6], [to, 32]];
    for (let b = 20; b < 28.59; b += 0.1) s.update(at(track, b, {}, 0.1 * 60 / BPM));
    const EPS = 0.002;
    s.update(at(track, 28.6 - EPS, {}, EPS * 60 / BPM));
    const light = glow(s), un = snapUniforms(s);
    const sound = at([[before, 64]], 28.6 + EPS).audio;                 // the music goes on: only the chapter changes
    s.update(at(track, 28.6 + EPS, { audio: sound }, 2 * EPS * 60 / BPM));
    glow(s).forEach((x, k) => assert.ok(Math.abs(x - light[k]) < 12 + 0.03 * Math.abs(light[k]), before + ' to ' + to + ': the logos\' light ' + k + ' goes from ' + light[k].toFixed(0) + ' to ' + x.toFixed(0)));
    const now = snapUniforms(s);
    for (const k of Object.keys(un)) un[k].forEach((x, i) => assert.ok(Math.abs(now[k][i] - x) < 0.03 + 0.03 * Math.abs(x), before + ' to ' + to + ': ' + k + '[' + i + '] goes from ' + x + ' to ' + now[k][i]));
  }
});

test('Lattice: from the microphone, where nobody knows how long a chapter lasts, every chapter still tells its story', function () {
  for (const chapter of CHAPTERS) {
    const s = fresh();
    for (let i = 0; i < 300; i++) {
      const b = i * STEP * 4, f = at([[chapter, 64]], b, {}, 4 / 60);
      f.story = Object.assign({}, storyAt([[chapter, 64]], b, true), { p: 1 - Math.exp(-b / 30) });
      s.update(f);
    }
    assert.deepEqual(broken(s), [], chapter);
    assert.ok(batches(s)[0].n + batches(s)[1].n > 300, chapter + ': there are logos on screen');
  }
});

for (const chapter of CHAPTERS) {
  test('Lattice: ' + chapter + ' held for four minutes is alive to the end' + (chapter === 'breakdown' ? '' : ', and moves on every kick'), function () {
    const s = fresh();
    const beats = 4 * BPM, track: Track = [[chapter, beats]];
    for (let b = 0; b < beats - 6; b += 0.4) s.update(at(track, b, {}, 0.4 * 60 / BPM));
    const light: number[] = [], places: THREE.Vector3[] = [];
    for (let b = beats - 6; b < beats - 1; b += STEP) {
      s.update(at(track, b));
      let sum = 0;
      for (const g of batches(s)) for (let i = 0; i < g.n; i++) sum += g.data[i * 16 + 8] + g.data[i * 16 + 9] * 2;
      light.push(sum + (uniforms(s).uHero.value as THREE.Vector4).z * 400);
      places.push(eye(s));
    }
    assert.deepEqual(broken(s), []);
    assert.ok(light[0] > 20, 'it is not dark: ' + light[0]);
    assert.ok(places[0].distanceTo(places[places.length - 1]) > 0.01, 'the camera is not still');
    if (chapter === 'breakdown') return;
    const beat = Math.round(1 / STEP);
    for (let k = 0; k + beat < light.length; k += beat) {
      const one = light.slice(k, k + beat), hi = Math.max(...one), lo = Math.min(...one);
      assert.ok(hi > lo * 1.12, 'beat ' + k / beat + ': its light swings from ' + lo.toFixed(0) + ' to ' + hi.toFixed(0));
    }
  });
}

test('Lattice: a long chapter travels: its end is a place its beginning was not', function () {
  // how big the big logo stands in the frame, how high the sun is, how much light the logos give
  const look = (s: Lattice): number[] => {
    const u = uniforms(s), c = s.camera;
    let sum = 0;
    for (const g of batches(s)) for (let i = 0; i < g.n; i++) sum += g.data[i * 16 + 8] + 2 * g.data[i * 16 + 9];
    return [(u.uHero.value as THREE.Vector4).x / (c.position.length() * Math.tan(c.fov * Math.PI / 360)), (u.uSun.value as THREE.Vector3).y, sum];
  };
  const MOVES: Array<[Chapter, number, number]> = [['groove', 0, 1.3], ['breakdown', 0, 1.3], ['breakdown', 2, 1.5], ['peak', 0, 1.15], ['peak', 2, 1.1]];
  for (const [chapter, what, much] of MOVES) {
    const track: Track = [[chapter, 336]], at3 = [40, 184, 328].map(function (b) {   // (the flock in one and the same of its three figures)
     
      const s = fresh();
      let v = 0;
      for (let k = 0; k < 24; k++) { s.update(at(track, b + k * 0.25, {}, 0.25 * 60 / BPM)); v += look(s)[what] / 24; }   // (over six beats: the pulse and the sway go out of it)
      return v;
    });
    assert.ok(at3[2] > at3[0] * much && at3[1] > at3[0], chapter + ', measure ' + what + ': ' + at3.map((x) => x.toFixed(3)).join(', '));
  }
  for (const chapter of ['breakdown', 'peak', 'outro'] as Chapter[]) {
    const sun = [20, 316].map(function (b) { const s = fresh(); s.update(at([[chapter, 336]], b)); return look(s)[1]; });
    assert.ok(Math.abs(sun[1] - sun[0]) > 0.12, chapter + ': the sun moves from ' + sun[0].toFixed(2) + ' to ' + sun[1].toFixed(2));
  }
});

test('Lattice: a whole track, with a second breakdown and drop: nothing in the camera, the big logo free of birds but where the flock winds round it, every number finite', function () {
  const track: Track = [['intro', 16], ['groove', 24], ['breakdown', 32], ['build', 16], ['drop', 16], ['peak', 32], ['breakdown', 24], ['build', 16], ['drop', 16], ['peak', 24], ['outro', 24]];
  const s = fresh();
  const v = new THREE.Vector3();
  let whole = 0;
  for (const c of track) whole += c[1];
  for (let b = 0, n = 0; b < whole; b += STEP * 2, n++) {
    s.update(at(track, b, {}, 2 / 60));
    if (n % 3) continue;
    const story = storyAt(track, b), c = s.camera;
    c.updateMatrixWorld(true);
    const R = c.position.length(), H = (uniforms(s).uHero.value as THREE.Vector4).x;
    let nearest = 1e9, covers = 0;
    for (const g of batches(s)) for (let i = 0; i < g.n; i++) {
      const o = i * 16;
      v.set(g.data[o], g.data[o + 1], g.data[o + 2]);
      const d = v.distanceTo(c.position);
      nearest = Math.min(nearest, d);
      if (story.chapter === 'peak' && story.beatsIn > 10 && d < R - 1) { // in front of the big logo: is it over its letters? (in every third phrase it is, and for two beats after it)
        v.applyMatrix4(c.matrixWorldInverse);
        const k = -R / v.z, half = g.data[o + 3] * 0.2 * k;
        if (v.z < -1 && Math.abs(v.x * k) < H * 0.9 && Math.abs(v.y * k) + half < H * 0.2) covers++;
      }
    }
    assert.ok(nearest > 1.2, story.chapter + ' beat ' + story.beatsIn.toFixed(1) + ': a logo ' + nearest.toFixed(2) + ' from the camera');
    if ((story.beatsIn / 16 + 1) % 3 > 1.16) assert.ok(covers < 6, 'peak beat ' + story.beatsIn.toFixed(1) + ': ' + covers + ' birds over the big logo');
    assert.deepEqual(broken(s), []);
  }
});

test('Lattice: the logos keep off the big one\'s letters on their way into the flock, and no loose one goes by close to us across it', function () {
  const v = new THREE.Vector3(), wrong: string[] = [];
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (FORMS[from] === 'flock' || FORMS[to] !== 'flock') continue;
    const s = fresh(), len = from === 'peak' ? 48 : 16, track: Track = [[from, len], [to, 64]];
    let worst = 0, when = 0;
    for (let b = len - 8, n = 0; b < len + 10; b += STEP * 2, n++) {
      s.update(at(track, b, {}, 2 / 60));
      if (b < len + 0.3 || n % 4) continue;                            // (the breakdown's and the build's own window is another matter: this is the flight)
      const c = s.camera;
      c.updateMatrixWorld(true);
      const R = c.position.length(), H = (uniforms(s).uHero.value as THREE.Vector4).x;
      let covers = 0;
      for (const g of batches(s)) for (let i = 0; i < g.n; i++) {
        const o = i * 16;
        v.set(g.data[o], g.data[o + 1], g.data[o + 2]).applyMatrix4(c.matrixWorldInverse);
        const k = -R / v.z;                                              // (where it stands against the letters, seen from here)
        if (v.z < -1 && v.z > 1 - R && g.data[o + 3] > 0.1 && Math.abs(v.x * k) < H * 0.9 && Math.abs(v.y * k) < H * 0.2) covers++;
      }
      if (covers > worst) { worst = covers; when = b - len; }
    }
    if (worst > 3) wrong.push(from + ' to ' + to + ': ' + worst + ' logos over the letters, ' + when.toFixed(1) + ' beats into it');
  }
  // and as the walls let go: no loose one goes by close to us across the big logo
  for (const from of ['intro', 'groove', 'breakdown', 'build', 'drop', 'outro'] as Chapter[]) for (const len of [16, 16.17, 16.5]) {
    const s = fresh(), track: Track = [[from, len], ['peak', 48]];
    let widest = 0, when = 0;
    for (let b = 10; b < len + 10; b += STEP * 2) {
      s.update(at(track, b, {}, 2 / 60));
      if (b < len) continue;
      const c = s.camera;
      c.updateMatrixWorld(true);
      const R = c.position.length(), H = (uniforms(s).uHero.value as THREE.Vector4).x;
      for (const g of batches(s)) for (let i = 0; i < g.n; i++) {
        const o = i * 16;
        v.set(g.data[o], g.data[o + 1], g.data[o + 2]).applyMatrix4(c.matrixWorldInverse);
        const k = -R / v.z, w = g.data[o + 3] * k;                       // its half width against the big logo's, seen from here
        if (v.z < -1 && v.z > 1 - R && w / H > widest && Math.abs(v.x * k) < H + w * 0.8 && Math.abs(v.y * k) < H * 0.25 + w * 0.2) { widest = w / H; when = b - len; }
      }
    }
    if (widest > 0.25) wrong.push(from + ' (' + len + ' beats) to peak: a loose logo ' + widest.toFixed(2) + ' times as wide as the big one across it, ' + when.toFixed(1) + ' beats into it');
  }
  assert.deepEqual(wrong, []);
});

/** How many logos stand before the big one's letters as the camera sees them, weighed by how much of them each hides (1: all). */
function hides(s: Lattice): number {
  const c = s.camera, v = new THREE.Vector3(), R = c.position.length(), H = (uniforms(s).uHero.value as THREE.Vector4).x;
  c.updateMatrixWorld(true);
  let sum = 0;
  for (const g of batches(s)) for (let i = 0; i < g.n; i++) {
    const o = i * 16;
    v.set(g.data[o], g.data[o + 1], g.data[o + 2]).applyMatrix4(c.matrixWorldInverse);
    const k = -R / v.z, w = g.data[o + 3] * k;
    if (v.z < -1 && v.z > 1 - R && Math.abs(v.x * k) < H + w && Math.abs(v.y * k) < H * 0.25 + w * 0.25) sum += Math.min(1, w * w / (H * H));
  }
  return sum;
}
test('Lattice: the big logo is covered from time to time, and comes back: by a door in the groove, the closed crystal, the flock, a swell of the rows', function () {
  // [the chapters, from which beat of the last to which, it must be hidden for at least so many beats, clear from beat, to beat]
  const ROWS: Array<[string, Track, number, number, number, number, number]> = [
    ['a door, open on the phrase\'s first beat', [['groove', 128]], 16, 31, 3, 32, 60],
    ['the next door', [['groove', 128]], 84, 95, 3, 96, 120],
    ['the closed crystal', [['groove', 16], ['breakdown', 160]], 16 + 12, 16 + 48, 34, 16 + 76, 16 + 150],
    ['the flock', [['drop', 16], ['peak', 96]], 48 + 3, 48 + 16, 2, 48 + 20, 48 + 46],
    ['the rows', [['peak', 16], ['outro', 64]], 16 + 14, 16 + 36, 3, 16 + 38, 16 + 42],
  ];
  for (const [name, track, from, to, least, clear, until] of ROWS) {
    const s = fresh();
    let hidden = 0, left = 0;
    for (let b = 0, n = 0; b < until; b += STEP * 2, n++) {
      s.update(at(track, b, {}, 2 / 60));
      if (b < from) continue;
      const h = hides(s);
      if (b < to && h > 0.5) hidden += STEP * 2;
      if (b >= clear + 0.02) left = Math.max(left, h);
    }
    assert.ok(hidden >= least, name + ': the big logo is hidden for ' + hidden.toFixed(1) + ' beats');
    assert.ok(left < 0.35, name + ': afterwards it is still hidden by ' + left.toFixed(2));
  }
});

test('Lattice: no door is still shut when a groove ends, and none begins that a short one has no time for', function () {
  for (const len of [16, 32, 35, 36, 64, 97, 100, 192]) {
    const s = fresh(), track: Track = [['groove', len], ['build', 32]];
    let h = 0;
    for (let b = 0; b < len; b += STEP * 2) { s.update(at(track, b, {}, 2 / 60)); if (b > len - 2) h = Math.max(h, hides(s)); }
    assert.ok(h < 0.35, 'a groove of ' + len + ' beats ends with the big logo hidden by ' + h.toFixed(2));
  }
});

test('Lattice: a DJ loops the last beats of a build: it holds its breath, and nothing runs back or piles up', function () {
  const s = fresh();
  const track: Track = [['breakdown', 32], ['build', 32], ['drop', 16]];
  let b = 20, last: THREE.Vector3 | null = null;
  const go = (to: number, look: (where: string) => void): void => { for (; b < to; b += STEP) { s.update(at(track, b, { audio: at(track, music).audio, t: music * 60 / BPM })); music += STEP; look('beat ' + b.toFixed(2)); } };
  let music = 20;
  const steady = (where: string): void => {
    const e = eye(s);
    if (last) assert.ok(e.distanceTo(last) < 3.2, where + ': the camera moves ' + e.distanceTo(last).toFixed(2) + ' in a frame');
    last = e;
  };
  go(63.9, steady);
  const near = eye(s).length();
  for (let n = 0; n < 8; n++) {
    b = 61.9;
    go(63.9, (where) => { steady('loop ' + n + ', ' + where); assert.ok(eye(s).length() < near + 0.5, 'loop ' + n + ': it does not back out of the mouth: ' + eye(s).length().toFixed(1)); });
  }
  go(66, () => { /* the drop is a cut */ });
  assert.deepEqual(broken(s), []);
  const plain = fresh();
  for (let x = 62; x < 66; x += STEP) plain.update(at(track, x));
  assert.ok(Math.abs(eye(s).length() - eye(plain).length()) < 0.5, 'and drops as ever');
  // a loop in any chapter: nothing on screen is thrown back (a seat of the outro's rows that come round by two takes the place of the one two rows on)
  for (const chapter of CHAPTERS) {
    if (chapter === 'drop') continue;
    const l = fresh(), t2: Track = [[chapter, 64]];
    let pos: Float32Array | null = null, size = l.size.slice(), e = eye(l), heard = 20;
    for (let n = 0; n < 6; n++) for (let x = 24; x < 28; x += STEP, heard += STEP) {
      const f = at(t2, x, { t: heard * 60 / BPM });
      Object.assign(f.audio, { beatPos: 100 + heard, beatPhase: heard % 1, beatIndex: 100 + Math.floor(heard) });
      l.update(f);
      if (pos) {
        assert.ok(eye(l).distanceTo(e) < 3.2, chapter + ', loop ' + n + ': the camera jumps');
        for (let i = 0; i < COUNT; i += 5) if (size[i] > 0.25 && l.size[i] > 0.25) {
          const was = pos, off = (q: number): number => q < COUNT ? Math.hypot(l.pos[i * 3] - was[q * 3], l.pos[i * 3 + 1] - was[q * 3 + 1], l.pos[i * 3 + 2] - was[q * 3 + 2]) : 1e9;
          const m = chapter === 'outro' && off(i + 4 * 61) < 1 ? off(i + 4 * 61) : off(i);
          assert.ok(m < 7, chapter + ', loop ' + n + ' at beat ' + x.toFixed(2) + ': logo ' + i + ' moves ' + m.toFixed(1));
        }
      }
      pos = l.pos.slice(); size = l.size.slice(); e = eye(l);
    }
  }
  // chapters two beats long
  const quick: Track = [['outro', 8], ['build', 2], ['drop', 2], ['breakdown', 2], ['build', 2], ['drop', 2], ['peak', 2], ['intro', 2], ['groove', 8]];
  const q = fresh();
  for (let x = 4; x < 28; x += STEP) { q.update(at(quick, x)); assert.deepEqual(broken(q), [], 'at beat ' + x); assert.ok(eye(q).length() > 13 && eye(q).length() < 190); }
});

test('Lattice: the belt round the crystal never runs backwards, also into a build after a breakdown of minutes', function () {
  const s = fresh(), track: Track = [['breakdown', 280], ['build', 32]];
  const belt = (): number => (s as unknown as { belt: number }).belt;
  let last = 0;
  for (let b = 0; b < 300; b += b < 270 ? 0.5 : STEP) {
    s.update(at(track, b, {}, b < 270 ? 0.5 * 60 / BPM : 1 / 60));
    assert.ok(belt() >= last && belt() - last < 0.05, 'at beat ' + b);
    last = belt();
  }
});

test('Lattice: what has its place in a bar or a phrase counts on the music\'s bars, which a drop sets anew, not on the beats since the start', function () {
  for (const chapter of ['groove', 'peak', 'breakdown'] as Chapter[]) {
    const one = fresh(), other = fresh(), track: Track = [[chapter, 64]];
    for (let b = 10; b < 14; b += STEP) {
      const f = at(track, b), g = at(track, b);
      Object.assign(g.audio, { beatPos: f.audio.beatPos + 5 });       // the same bar and phrase, five beats more on the free clock
      one.update(f); other.update(g);
    }
    assert.deepEqual(snap(other), snap(one), chapter);
  }
});

test('Lattice: what moves on the beat moves on the music\'s, wherever between two beats the scene or its chapter began', function () {
  // no shader of its own reads the beats since the scene began
  lattice().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m) for (const src of [m.vertexShader, m.fragmentShader]) assert.ok(!/\buBeats\b/.test(src.replace(GLSL_COMMON, '')), 'a shader counts on uBeats');
  });
  // the gears of the drop, from its first frame on: still, then a notch on every beat of the music, the first one too,
  // also when the drop was heard between two beats
  for (const late of [0, 0.17, 0.3, 0.6]) {
    const s = fresh(), track: Track = [['drop', 16]], how = 'a drop heard ' + late + ' of a beat late: ';
    let fast = 0, slow = 0, first = -1, pos: Float32Array | null = null;
    for (let b = late + 0.001; b < 12; b += STEP) {                    // (at() has the music's beats on the whole numbers)
      const f = at(track, b);
      f.story.beatsIn = b - late;
      s.update(f);
      if (pos) {
        let turn = 0, n = 0;
        for (let i = 0; i < COUNT; i += 7) if (s.size[i] > 0.5) {      // (what the kick and the sway do to a place is no turn: they are far under this)
          let d = Math.abs(Math.atan2(s.pos[i * 3 + 1], s.pos[i * 3]) - Math.atan2(pos[i * 3 + 1], pos[i * 3]));
          if (d > Math.PI) d = Math.PI * 2 - d;
          if (d < 0.5) { turn += d; n++; }
        }
        turn /= Math.max(1, n);
        if (first < 0 && turn > 0.002) first = b;
        if (b % 1 < 0.25) fast += turn; else if (b % 1 > 0.75) slow += turn;
      }
      pos = s.pos.slice();
    }
    assert.ok(first > 4 && first < 6.1, how + 'the layers begin to turn at beat ' + first.toFixed(2));
    assert.ok(first % 1 < 0.1, how + 'their first notch begins ' + (first % 1).toFixed(2) + ' of a beat after the kick');
    assert.ok(fast > 6 * slow, how + 'the layers turn ' + fast.toFixed(2) + ' in the first quarter of the music\'s beat, ' + slow.toFixed(2) + ' in the last');
  }
});

test('Lattice: a returning scene shows what a new one shows, also when the page brings it back without enter()', function () {
  const back = fresh(), track: Track = [['intro', 12], ['groove', 12], ['breakdown', 12], ['build', 8], ['drop', 16], ['peak', 12], ['outro', 12]];
  for (let b = 0; b < 84; b += 0.25) back.update(at(track, b, {}, 0.25 * 60 / BPM));
  for (const [first, change] of [['intro', {}], ['peak', {}], ['build', { arrive: 0.3, own: true, moment: 'phrase', moveBeats: 3 }]] as Array<[Chapter, Partial<Frame>]>) {
    const anew = fresh(), t2: Track = [[first, 32]];
    for (let b = 0.2; b < 3; b += STEP) {
      const f = at(t2, b, change);
      f.story.entered = b === 0.2;
      f.t -= 0.2 * 60 / BPM;
      back.update(f); anew.update(f);
      assert.deepEqual(snap(back), snap(anew), first + ' at beat ' + b.toFixed(2));
    }
  }
});

test('Lattice: nothing pops where a count comes round again: hours of flight, the rows, the dust', function () {
  const s = fresh();
  const inner = s as unknown as { scroll: number };
  const track: Track = [['groove', 64]];
  s.update(at(track, 3));
  inner.scroll = 64 * 22 * 25 - 1 + 0.1;                     // a layer before it wraps
  const dust = (): number => (uniforms(s).uDust.value as THREE.Vector3).x;
  let pos = s.pos.slice(), size = s.size.slice(), d = dust(), wrapped = false, was = inner.scroll;
  for (let b = 3 + STEP, n = 0; b < 6; b += STEP, n++) {
    s.update(at(track, b));
    wrapped = wrapped || inner.scroll < was; was = inner.scroll;
    if (n > 2) {
      for (let i = 0; i < COUNT; i += 3) if (size[i] > 0.1 && s.size[i] > 0.1) assert.ok(Math.abs(s.pos[i * 3 + 2] - pos[i * 3 + 2]) < 2, 'a logo moves ' + (s.pos[i * 3 + 2] - pos[i * 3 + 2]) + ' at beat ' + b);
      const m = Math.abs(dust() - d) % 60;
      assert.ok(Math.min(m, 60 - m) < 2, 'the dust moves ' + m);
    }
    pos = s.pos.slice(); size = s.size.slice(); d = dust();
  }
  assert.ok(wrapped, 'it came round');
  const r = fresh(), rows: Track = [['outro', 200]];
  pos = r.pos.slice(); size = new Float32Array(COUNT);
  let rounds = 0, slid = 0;
  for (let b = 30; b < 80; b += STEP * 2) {
    r.update(at(rows, b, {}, 2 / 60));
    const on = (b * 60 / BPM * 0.35) % 6.2, again = on < slid ? 4 * 61 : 0; slid = on;             // the rows come round by two: each logo stands where the one two rows on stood
    if (again) rounds++;
    for (let i = 0; i + again < COUNT; i += 3) {
      const j = i + again;
      if (size[j] > 0.1 && r.size[i] > 0.1) assert.ok(Math.hypot(r.pos[i * 3] - pos[j * 3], r.pos[i * 3 + 1] - pos[j * 3 + 1], r.pos[i * 3 + 2] - pos[j * 3 + 2]) < 0.5, 'a seat moves at beat ' + b);
    }
    pos = r.pos.slice(); size = r.size.slice();
  }
  assert.ok(rounds > 0, 'the rows came round');
});

test('Lattice: small through the story, as wide as the screen at the drop, whatever the screen', function () {
  for (const [w, h] of [[1920, 1080], [3840, 1080], [1024, 768]]) {
    const share = (track: Track, b: number): number => {
      const s = fresh();
      s.resize(w, h);
      for (let x = Math.max(0, b - 1); x <= b; x += STEP) s.update(at(track, x));
      const H = (uniforms(s).uHero.value as THREE.Vector4).x, c = s.camera;
      return H / (c.position.length() * Math.tan(c.fov * Math.PI / 360) * c.aspect);
    };
    for (const chapter of ['intro', 'groove', 'breakdown'] as Chapter[]) assert.ok(share([[chapter, 32]], 16) < 0.26, chapter + ' at ' + w + 'x' + h);
    const drop = share([['drop', 16]], 6);
    assert.ok(drop > 0.78 && drop < 0.98, 'the drop at ' + w + 'x' + h + ': ' + drop.toFixed(2) + ' of the width');
  }
});

test('Lattice: the flight passes a layer on every beat, and never runs backwards', function () {
  const s = fresh();
  const scroll = (): number => (s as unknown as { scroll: number }).scroll;
  let last = -Infinity;
  for (let b = 0.3; b < 40; b += STEP) {
    s.update(at([['groove', 64]], b));
    assert.ok(scroll() >= last - 1e-9 || last - scroll() > 1000, 'at beat ' + b);
    last = scroll();
  }
  const off = scroll() - (100 + 40 - STEP);
  assert.ok(Math.abs(off - Math.round(off)) < 0.08, 'in step with the music: off by ' + (off - Math.round(off)).toFixed(3) + ' of a layer');
});

// ---- its own exit and entrance --------------------------------------------------------------------------------------

const OTHER: Scene = { name: 'Other', kind: 'break', scene: new THREE.Scene(), camera: new THREE.Camera(), bloom: 1, enter() { /* */ }, update() { /* */ }, resize() { /* */ } };

test('Lattice moves: its own exit and entrances, as the page plans them', function () {
  const s = lattice(), rnd = () => 0.5;
  const out = plan('break', s, OTHER, rnd, null);
  assert.ok(out.outOwn && out.out >= 8 && out.style === 'fade', 'its own exit, then a fade (it ends calm)');
  const drop = plan('drop', OTHER, s, rnd, null);
  assert.ok(drop.inOwn && drop.style === 'cut' && drop.beats <= 1, 'a drop: the cut on the kick, its own entrance inside the beat');
  for (const m of ['return', 'phrase'] as Moment[]) {
    const p = plan(m, OTHER, s, rnd, null);
    assert.ok(p.inOwn && p.style === 'fade' && p.into === 3 && p.beats === (m === 'return' ? 4 : 8), m + ': a fade and its own entrance, in whole bars');
  }
  const on = plan('phrase', s, OTHER, rnd, null);
  assert.ok(on.outOwn && on.out === out.out && on.outMoment === 'break', 'between two tracks: the same great exit');
  assert.deepEqual(s.story, { drop: 'own' }, 'it tells its own story, its drop included');
});

for (const chapter of CHAPTERS) {
  test('Lattice moves: out of ' + chapter + ' its own exit leaves the big logo alone, and one that is called off leaves no trace', function () {
    const track: Track = [[chapter, 64]];
    const moved = fresh(), never = fresh();
    const UP = 60, DOWN = 40;
    const drawn = (s: Lattice): number => batches(s)[0].n + batches(s)[1].n;
    for (let i = 0; i < UP + DOWN + 20; i++) {
      const x = i < UP ? i / UP : i < UP + DOWN ? 1 - (i - UP) / DOWN : 0;
      const b = 20 + i * STEP;
      moved.update(at(track, b, i < UP + DOWN ? { exit: x, own: true, moment: 'phrase', moveBeats: 8 } : {}));
      never.update(at(track, b));
      assert.deepEqual(broken(moved), []);
      if (i === 0 || i >= UP + DOWN) assert.deepEqual(snap(moved), snap(never), 'at rest, frame ' + i);
      if (i === UP - 1) assert.ok(drawn(moved) < 0.02 * drawn(never) + 5, 'all but the big logo has gone: ' + drawn(moved) + ' of ' + drawn(never));
    }
    // the shared hand-overs run over its usual picture
    const set = fresh(), rest = fresh();
    set.update(at(track, 20, { exit: 0.5, own: false, moment: 'phrase', moveBeats: 8 }));
    rest.update(at(track, 20));
    assert.deepEqual(snap(set), snap(rest));
  });
}

for (const bpm of [120, 174]) {
  for (const [moment, beats] of [['drop', 1], ['return', 3], ['phrase', 3]] as Array<[Moment, number]>) {
    test('Lattice moves: its entrance at a ' + moment + ', ' + bpm + ' BPM, with frames of dt 0 and a stall, is finite and ends in its usual picture', function () {
      const s = fresh(), rest = fresh();
      const frames = Math.ceil(beats * 3600 / bpm);
      let clock = 0;
      for (let i = 0; i <= frames + 8; i++) {
        const dt = i === frames >> 1 ? 0.5 : i % 7 === 3 ? 0 : 1 / 60;
        clock += dt * 60;
        const x = Math.min(1, clock / frames), b = clock * bpm / 3600;
        s.update(at([['intro', 32]], b, { arrive: x, own: x < 1, moment: x < 1 ? moment : null, moveBeats: x < 1 ? beats : 0 }, dt, bpm));
        rest.update(at([['intro', 32]], b, {}, dt, bpm));
        assert.deepEqual(broken(s), [], 'frame ' + i);
      }
      assert.deepEqual(snap(s), snap(rest));
    });
  }
}

// ---- what it is made of ---------------------------------------------------------------------------------------------

test('Lattice: the station comes in over the Alps, flies on over Italy, and never leaves its maps, however long a visit lasts', function () {
  const s = fresh(), M = new THREE.Matrix3(), up = new THREE.Vector3(); 
  const KM = 6371, HALF = 1536, CORE = 1000;                                 // the Earth, the maps' reach and how far they are true (km)
  const sit = function (): { east: number; south: number } {                 // the ground right under the station, from the maps' middle
    M.copy(uniforms(s).uEarth.value as THREE.Matrix3);
    assert.ok(Math.abs(M.determinant() - 1) < 1e-9 && M.clone().multiply(M.clone().transpose()).elements.every((x, i) => Math.abs(x - (i % 4 ? 0 : 1)) < 1e-9), 'a turn, nothing else');
    up.set(0, 1, 0).applyMatrix3(M);
    const off = Math.hypot(up.x, up.z), a = Math.atan2(off, up.y) * KM / Math.max(off, 1e-12);
    return { east: up.x * a, south: up.z * a };
  };
  const held: Track = [['intro', 128], ['groove', 192], ['breakdown', 160], ['build', 64], ['drop', 16], ['peak', 1e6]];
  let was = -Infinity, step = Infinity, lastBeat = 0;
  for (const [until, dt] of [[128, 1 / 10], [320, 1 / 10], [560, 1 / 10], [6000, 0.25]]) for (let b = lastBeat; b < until; b += dt * BPM / 60) {
    s.update(at(held, b, {}, dt)); lastBeat = b;
    const w = sit(), way = w.east * Math.sin(145 * Math.PI / 180) - w.south * Math.cos(145 * Math.PI / 180);
    if (was > -Infinity) {
      assert.ok(way > was - 1e-6, 'it flies on, at beat ' + b);
      if (dt < 0.2) { assert.ok(way - was <= step + 1e-6, 'and never faster, at beat ' + b); step = way - was; }
    }
    was = way;
    // the farthest ground the highest camera sees: over the station's own place, out where it circles the crystal, and on to the horizon
    const far = Math.hypot(w.east, w.south) + (152 + Math.sqrt(2 * 2400 * 115)) * KM / 2400;
    const drawn = far < CORE ? far : CORE + (HALF - CORE) * (1 - Math.exp(-(far - CORE) / (HALF - CORE)));
    assert.ok(drawn < HALF - 5, 'the horizon is on the maps, at beat ' + b + ': ' + drawn.toFixed(0));
  }
  assert.ok(was > 60 && was < 180, 'it hovers over Tuscany in the end, and the peak looks down the whole of Italy: ' + was.toFixed(0) + ' km past the middle of the maps');
  s.enter(); s.update(at(held, 0));
  const w = sit();
  assert.ok(w.south < -200 && w.east < -100, 'and the next visit comes in over the Alps again: ' + w.east.toFixed(0) + ' km east, ' + w.south.toFixed(0) + ' south of the middle');
});

test('Lattice: the logo is a closed solid whose faces look outward', function () {
  for (const bevel of [0, 0.012, 0.022]) {
    const g = slab(bevel);
    const v = (i: number): THREE.Vector3 => new THREE.Vector3().fromArray(g.position, i * 3);
    let volume = 0;
    for (let t = 0; t < g.index.length; t += 3) {
      const [a, b, c] = [g.index[t], g.index[t + 1], g.index[t + 2]];
      const n = v(b).sub(v(a)).cross(v(c).sub(v(a)));
      assert.ok(n.dot(new THREE.Vector3().fromArray(g.normal, a * 3)) > 0, 'bevel ' + bevel + ', triangle ' + t / 3 + ' winds the wrong way');
      volume += v(a).dot(v(b).cross(v(c))) / 6;
    }
    assert.ok(volume > 0.02 && volume < 0.1, 'its volume: ' + volume); // an open solid has none to speak of
    assert.ok(Math.max(...g.position) <= 1 + 1e-9 && Math.min(...g.position) >= -1 - 1e-9);
  }
});

test('Lattice: the girders are the edges of one closed body (Euler: corners - edges + facets = 2)', function () {
  const g = girders(1.8);
  const facets = 3 * 2 + 3 * 4 + 8;
  assert.equal(g.corners.length - g.edges.length + facets, 2, g.corners.length + ' corners, ' + g.edges.length + ' edges');
  for (const p of g.corners) assert.ok(g.corners.some((q) => Math.abs(q.x + p.x) + Math.abs(q.y - p.y) + Math.abs(q.z - p.z) < 1e-6), 'the same left and right');
});

test('Lattice shaders: every smoothstep with literal edges has them in order (reversed edges are undefined in GLSL)', function () {
  const seen = new Set<string>();
  lattice().scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m) { seen.add(m.vertexShader); seen.add(m.fragmentShader); }
  });
  let n = 0;
  for (const src of seen) {
    const re = /smoothstep\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      n++;
      assert.ok(parseFloat(m[1]) < parseFloat(m[2]), 'smoothstep(' + m[1] + ', ' + m[2] + ', ...)');
    }
  }
  assert.ok(n > 5, 'found the smoothsteps');
});
