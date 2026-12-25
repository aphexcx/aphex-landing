// Fractal Pyramid, the gift: its story chapter by chapter, and what every show promises: every number finite whatever
// the page feeds it, any chapter can follow any other and can be held for minutes or last two beats, a DJ's loop does
// not run it backwards, what moves on the beat follows the music's clock, one flash a drop, a scene that comes back
// shows what a fresh one shows, and its own exit and entrance leave no trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { warmFrame } from '../src/visualizer/warmup';
import { between, COUNT, FORM, FractalPyramid, fractalPyramid, FULL, leaving, Look, lookOf } from '../src/visualizer/scenes/fractal-pyramid';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { BEAT, Cdj, MAP, ms, named, Rig } from './cdj';

// ---------------------------------------------------------------------------------------------------------------
// The shaders
// ---------------------------------------------------------------------------------------------------------------
function materials(s: FractalPyramid): THREE.ShaderMaterial[] {
  const out = new Set<THREE.ShaderMaterial>();
  [s.scene as THREE.Object3D].concat(s.passScenes()).forEach(function (g) {
    g.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) out.add(m); });
  });
  return Array.from(out);
}
/** The scene's own part of a shader, without its comments. */
function bare(src: string): string { return src.slice(src.indexOf('vec3 pal(float t)')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''); }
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

test('Fractal Pyramid: no GLSL built-in is fed what it leaves undefined (one bad pixel and the bloom blanks the picture)', function () {
  const own = materials(fractalPyramid());
  assert.ok(own.length >= 14, 'found the materials: ' + own.length);
  let seen = 0;
  for (const m of own) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) {
    for (const a of calls(src, 'smoothstep')) {
      seen++;
      const lo = Number(a[0]), hi = Number(a[1]);
      if (Number.isFinite(lo) && Number.isFinite(hi)) assert.ok(lo < hi, 'smoothstep(' + a.join(', ') + ')');
    }
    // a base that cannot be negative, by its own form
    for (const a of calls(src, 'pow')) { seen++; assert.ok(/^(max\(|v$|1\.0 - v$|rnd\(|ax \/ 0\.70$)/.test(a[0]), 'pow(' + a.join(', ') + ')'); }
    for (const a of calls(src, 'sqrt')) { seen++; assert.ok(/^(max\(|rnd\(|t \+ 1\.0$|e$|k$|r2$|\(r2 \+ .*\/ max\()/.test(a[0]), 'sqrt(' + a[0] + ')'); }
    // a vector that cannot be nought: only these, each with a part that never is
    for (const a of calls(src, 'normalize')) {
      seen++;
      assert.ok(/^(cross\(S, N\)|-R \* sin\(up\) \+ Y \* cos\(up\)|vec3\(rnd\(\w+, 4u\).*|vec3\(.*, 1\.0\)|N - V \* \(dot\(N, V\) \+ 0\.02\))$/.test(a[0]), 'normalize(' + a[0] + ')');
    }
    for (const a of calls(src, 'inversesqrt')) assert.fail('inversesqrt(' + a[0] + ')');
  }
  assert.ok(seen > 60, 'calls looked at: ' + seen);
});

test('Fractal Pyramid: every uniform a shader declares is fed', function () {
  for (const m of materials(fractalPyramid())) for (const src of [m.vertexShader, m.fragmentShader]) {
    const re = /uniform\s+(?:highp\s+)?\w+\s+([^;]+);/g;
    let d: RegExpExecArray | null;
    while ((d = re.exec(src.replace(/\/\/[^\n]*/g, '')))) for (const n of d[1].split(',').map(function (x) { return x.trim().replace(/\[.*$/, ''); })) assert.ok(n in m.uniforms, n + ' is declared and not fed');
  }
});

test('Fractal Pyramid: its shaders read no beat count that starts with the scene (what its own code times is tested below, chapter by chapter)', function () {
  for (const m of materials(fractalPyramid())) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) assert.ok(!/\buBeats\b|\buTravel\b/.test(src), 'uBeats counts from the scene\'s entry');
});

test('Fractal Pyramid: a crystal is an octahedron with every face outward, and there are ' + COUNT + ' of them', function () {
  const mesh = fractalPyramid().scene.children.filter(function (o) { return ((o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount === COUNT; })[0] as THREE.Mesh;
  const p = mesh.geometry.getAttribute('position'), f = mesh.geometry.getAttribute('aFace');
  assert.equal(p.count, 24);
  const at = function (i: number) { return new THREE.Vector3().fromBufferAttribute(p, i); };
  for (let i = 0; i < 24; i += 3) {
    const n = at(i + 1).sub(at(i)).cross(at(i + 2).sub(at(i))), face = new THREE.Vector3().fromBufferAttribute(f, i);
    assert.ok(n.dot(at(i).add(at(i + 1)).add(at(i + 2))) > 0, 'face ' + i / 3 + ' looks out');
    assert.ok(n.normalize().distanceTo(face.normalize()) < 1e-9, 'and says so');
  }
});

// ---------------------------------------------------------------------------------------------------------------
// A track to play it
// ---------------------------------------------------------------------------------------------------------------
const colors = { a: new THREE.Color(1, 0.31, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };
/** The music `beat` beats after its phrase's first (beatIndex counts from there); `pos` is the free-running count. */
function clock(bpm: number, beat: number, dt: number, quiet: boolean, pos = beat): AudioFrame {
  const bi = Math.floor(beat), ph = beat - bi, bar = ((bi % 4) + 4) % 4;
  return {
    time: pos * 60 / bpm, dt, bpm, beatPos: pos, beatPhase: ph, beatIndex: bi, beatInBar: bar, barPhase: (bar + ph) / 4,
    beat: Math.exp(-ph * 5), kick: quiet ? 0 : Math.exp(-ph * 8), bass: 0.5, mid: 0.5, high: 0.5, level: 0.5, intensity: quiet ? 0.15 : 0.9, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: quiet, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as unknown as AudioFrame;
}
function tell(chapter: Chapter, beatsIn: number, length: number, more: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn, p: Math.min(1, beatsIn / length), drops: chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0, from: 'groove' }, more) as Story;
}
/** A scene entered with a fixed pick, so that two of them draw the same frames alike. */
function fresh(): FractalPyramid {
  const r = Math.random;
  Math.random = function () { return 0.4321; };
  try { const s = fractalPyramid(); s.resize(1920, 1080); s.enter(); return s; } finally { Math.random = r; }
}
interface Play { length?: number; bpm?: number; dt?: number; variant?: number; more?: Partial<Story>; change?: (beatsIn: number) => Partial<Frame>; each?: (beatsIn: number, f: Frame) => void; pos?: number }
function frame(chapter: Chapter, beat: number, beatsIn: number, o: Play, entered: boolean): Frame {
  const bpm = o.bpm || 140, dt = o.dt === undefined ? 1 / 60 : o.dt;
  return Object.assign({ audio: clock(bpm, beat, dt, chapter === 'breakdown', o.pos === undefined ? beat : beat + o.pos), t: 100 + beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt, colors,
    variant: o.variant || 0, story: tell(chapter, beatsIn, o.length || 32, Object.assign({ entered }, o.more)) }, AT_REST, o.change ? o.change(beatsIn) : {}) as Frame;
}
/** Plays `beats` of a chapter from `from`, 60 frames a second; `each` sees every frame. */
function play(s: FractalPyramid, chapter: Chapter, from: number, beats: number, o: Play = {}): number {
  const per = (o.dt === undefined ? 1 / 60 : o.dt) * (o.bpm || 140) / 60, n = Math.max(1, Math.round(beats / per));
  for (let i = 0; i < n; i++) {
    const f = frame(chapter, from + i * per, i * per, Object.assign({ length: beats }, o), i === 0);
    s.update(f);
    if (o.each) o.each(i * per, f);
  }
  return from + n * per;
}
function flat(v: unknown): number[] {
  if (typeof v === 'number') return [v];
  if (Array.isArray(v)) return ([] as number[]).concat.apply([], v.map(flat));
  if (v && typeof (v as { toArray?: unknown }).toArray === 'function') return (v as { toArray(): number[] }).toArray();
  return [];
}
/** Every number the shaders read, by uniform (and the camera). */
function read(s: FractalPyramid): Record<string, number[]> {
  const out: Record<string, number[]> = { camera: s.camera.matrixWorld.toArray().concat(s.camera.projectionMatrix.toArray()), logo: (s.scene.children[s.scene.children.length - 1] as THREE.Mesh).matrixWorld.toArray(), bloom: [s.bloom] };
  for (const k of Object.keys(s.u)) if (!/^t[A-Z]|^uSdf$/.test(k)) out[k] = flat(s.u[k].value);
  return out;
}
function finite(s: FractalPyramid, where: string): void {
  const r = read(s);
  for (const k of Object.keys(r)) assert.ok(r[k].length > 0 && r[k].every(Number.isFinite), k + ' at ' + where + ': ' + r[k]);
}
/** How wide the logo stands on the screen, as a share of its width. */
function logoShare(s: FractalPyramid): number {
  const cam = s.camera, d = cam.position.distanceTo(s.u.uHeartAt.value);
  return 10 * s.look.logo / (2 * d * Math.tan(cam.fov * Math.PI / 360) * cam.aspect);
}
const NOW = { at: 0, variant: 0 };
const TELL = { p: 0, beatsIn: 0, toDrop: null, drops: 0 };

// ---------------------------------------------------------------------------------------------------------------
// The story
// ---------------------------------------------------------------------------------------------------------------
test('Fractal Pyramid tells its own story and draws its own drop', function () { assert.deepEqual(fractalPyramid().story, { drop: 'own' }); });

test('Fractal Pyramid, the look is a pure function of the story: finite and in its bounds for every chapter, length, phrase and drop', function () {
  for (const chapter of CHAPTERS) for (const beatsIn of [0, 0.01, 0.7, 2, 15.9, 64, 600]) for (const p of [0, 0.3, 0.75, 1]) for (const variant of [0, 1, 2, 3, 7, -1]) for (const drops of [0, 1, 3]) for (const toDrop of [null, 0, 0.4, 30]) {
    const s = { chapter, p, beatsIn, toDrop, drops }, n = { at: beatsIn, variant }, L = lookOf(s, n);
    assert.deepEqual(lookOf(s, n), L);
    for (const k of Object.keys(L) as Array<keyof Look>) assert.ok(Number.isFinite(L[k]), k + ' in ' + chapter);
    assert.ok(L.folds >= 0 && L.folds <= FULL && L.logo >= 0 && L.gift >= 0 && L.dist > 5 && L.dist < 30 && L.dim >= 0 && L.dim < 0.95 && L.open <= 1 + 1e-9, chapter + ': ' + JSON.stringify(L));
  }
});

test('Fractal Pyramid, groove: the one crystal is two, then four, then eight: a fold every second beat, until the swarm is whole', function () {
  for (let k = 0; k < FULL; k++) assert.ok(Math.abs(lookOf(Object.assign({ chapter: 'groove' as Chapter }, TELL, { beatsIn: 2 * k + 1.9 }), { at: 2 * k + 1.9, variant: 0 }).folds - (k + 1)) < 1e-6, 'fold ' + k);
  assert.equal(lookOf(Object.assign({ chapter: 'groove' as Chapter }, TELL, { beatsIn: 200 }), { at: 200, variant: 3 }).folds, FULL);
});

test('Fractal Pyramid, build: the folds close one after another until one pyramid is left, and it stays', function () {
  let last = Infinity, gift = 0;
  for (let p = 0; p <= 1.0001; p += 0.01) {
    const L = lookOf(Object.assign({}, TELL, { chapter: 'build' as Chapter, p }), NOW);
    assert.ok(L.folds <= last, 'a fold opened again at ' + p); last = L.folds;
    assert.ok(L.gift >= gift, 'the gift shrank at ' + p); gift = L.gift;
  }
  assert.equal(last, 0);
  assert.ok(gift > 1.5);
  // from the microphone a build is over at about two thirds, with no count to its end: the pyramid stands there by then
  const heard = lookOf(Object.assign({}, TELL, { chapter: 'build' as Chapter, p: 0.66 }), NOW);
  assert.ok(heard.folds === 0 && heard.gift > 1.9 && heard.shake > 0.01 && heard.dim === 0, JSON.stringify(heard));
});

test('Fractal Pyramid, the logo: a small light through the story, as wide as the screen at the drop, and there in every chapter', function () {
  const share: Record<string, number> = {};
  for (const chapter of CHAPTERS) {
    const s = fresh();
    play(s, chapter, 0, 24, { length: chapter === 'drop' ? 24 : 32 });
    share[chapter] = logoShare(s);
  }
  assert.ok(share.drop > 0.7 && share.drop < 0.95, 'at the drop ' + share.drop);
  for (const c of ['intro', 'groove', 'breakdown', 'build', 'outro']) assert.ok(share[c] > 0.05 && share[c] < 0.3, c + ' ' + share[c]);
  assert.ok(share.peak > share.groove && share.peak < 0.6, 'after it ' + share.peak);
});

test('Fractal Pyramid, drop: one flash on its first frame, gone within a beat and a half, and none in any other chapter', function () {
  const s = fresh();
  let at = 0, flash: number[] = [];
  for (const chapter of ['intro', 'groove', 'breakdown', 'build'] as Chapter[]) at = play(s, chapter, at, 16, { each: function () { assert.ok(s.u.uFlash.value < 1e-9, chapter); } });
  play(s, 'drop', at, 16, { each: function (b) { flash.push(s.u.uFlash.value); if (b > 1.5) assert.ok(s.u.uFlash.value < 0.01, 'at beat ' + b); } });
  assert.ok(flash[0] > 1.5);
  for (let i = 1; i < flash.length; i++) assert.ok(flash[i] <= flash[i - 1], 'it flashed again');
});

test('Fractal Pyramid, the gift opens at the drop and lies flat, and the palace is standing when the drop ends', function () {
  const s = fresh();
  const at = play(s, 'build', 0, 32);
  play(s, 'drop', at, 16, { each: function (b) { if (b > 4) assert.ok(s.look.open > 0.95, 'open at beat ' + b); } });
  assert.equal(s.chain.length, 1);
  assert.equal(s.chain[0].form, FORM.PALACE);
});

test('Fractal Pyramid, outro: it can be held for four minutes and never goes dark', function () {
  const s = fresh();
  play(s, 'outro', 0, 560, { dt: 1 / 20, length: 16, each: function (b) { if (b > 40) assert.ok(s.look.dim < 0.01 && s.look.room > 0.4 && s.look.logo > 0.2 && s.chain[0].form === FORM.FEW, 'at beat ' + b); } });
});

// ---------------------------------------------------------------------------------------------------------------
// Any chapter, any length, any order
// ---------------------------------------------------------------------------------------------------------------
test('Fractal Pyramid: any chapter can follow any other after two beats: finite, and every value of the look between its two ends', function () {
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    const s = fresh();
    let at = play(s, a, 3, 6, { length: 40 }), was: Look | null = Object.assign({}, s.look);
    for (const c of [b, a, b]) {
      const from = was!, part = at - Math.round(at);   // how far into a beat the chapter begins: its look counts on the beats
      at = play(s, c, at, 2, { length: 2, each: function (beatsIn, f) {
        finite(s, a + ' > ' + c + ' at ' + beatsIn);
        const to = lookOf(f.story, { at: Math.max(0, beatsIn + part), variant: 0 }), up = lookOf(f.story, { at: Math.max(0, beatsIn + part + 0.5), variant: 0 });
        for (const k of ['logo', 'gift', 'dist', 'room', 'floor', 'glass', 'beams', 'stars', 'seam', 'etch'] as Array<keyof Look>) {
          const lo = Math.min(from[k], to[k], up[k]) - 1e-6, hi = Math.max(from[k], to[k], up[k]) + 1e-6;
          assert.ok(s.look[k] >= lo && s.look[k] <= hi, k + ' left its range in ' + a + ' > ' + c + ' at ' + beatsIn + ': ' + from[k] + ' to ' + to[k] + ', shown ' + s.look[k]);
        }
      } });
      was = Object.assign({}, s.look);
    }
  }
});

test('Fractal Pyramid, between two looks every value stays between them, and the camera goes round by the shorter way', function () {
  const a = lookOf(Object.assign({ chapter: 'peak' as Chapter }, TELL), NOW), b = lookOf(Object.assign({ chapter: 'breakdown' as Chapter }, TELL), { at: 0, variant: 3 });
  a.az = 3; b.az = -3;
  for (let m = 0; m <= 1; m += 0.05) {
    const o = between(a, b, m);
    for (const k of Object.keys(o) as Array<keyof Look>) if (k !== 'az') assert.ok(o[k] >= Math.min(a[k], b[k]) - 1e-12 && o[k] <= Math.max(a[k], b[k]) + 1e-12, k);
    assert.ok(Math.abs(o.az + 3) <= 2 * Math.PI - 6 + 1e-9, 'round the long way: ' + o.az);
  }
});

test('Fractal Pyramid, a loop of the build\'s last two beats, eight times: nothing runs back, nothing piles up', function () {
  const s = fresh(), per = 140 / 3600;
  let at = play(s, 'build', 0, 32, { more: { toDrop: 20 } }), folds = s.look.folds, gift = s.look.gift, turn = s.u.uGift.value.w;
  for (let k = 0; k < 8; k++) for (let i = 0; i * per < 2; i++) {
    s.update(frame('build', 30 + i * per, 30 + i * per, { length: 32, more: { toDrop: 2 - i * per } }, false));
    assert.ok(s.look.folds <= folds + 1e-9 && s.look.gift >= gift - 1e-9, 'round ' + k + ' went back');
    folds = s.look.folds; gift = s.look.gift;
    assert.ok(s.u.uGift.value.w >= turn - 0.05, 'the gift turned back'); turn = s.u.uGift.value.w;
    if (k > 0) assert.ok(s.look.dim < 0.3, 'dark in a loop: ' + s.look.dim);
    finite(s, 'round ' + k);
  }
  at = play(s, 'drop', 32, 4);
  assert.ok(s.look.dim < 0.01 && s.look.logo > 1);
});

test('Fractal Pyramid, a loop of the drop\'s first four beats: the gift does not shut and it does not flash again', function () {
  const s = fresh(), per = 140 / 3600;
  play(s, 'drop', 0, 4, { length: 16 });
  for (let k = 0; k < 6; k++) for (let i = 0; i * per < 4; i++) {
    s.update(frame('drop', i * per, i * per, { length: 16 }, false));
    assert.ok(s.look.open > 0.9 && s.u.uFlash.value < 0.01, 'round ' + k + ', beat ' + i * per);
  }
});

test('Fractal Pyramid, a jump inside a chapter glides: the look steps by a small share in any one frame', function () {
  const s = fresh();
  play(s, 'intro', 0, 4, { length: 64 });
  let last = Object.assign({}, s.look);
  play(s, 'intro', 60, 8, { length: 64, more: { beatsIn: 60, p: 0.95, entered: false }, each: function () {
    for (const k of ['etch', 'seam', 'dist', 'dark'] as Array<keyof Look>) assert.ok(Math.abs(s.look[k] - last[k]) < 0.35, k + ' jumped from ' + last[k] + ' to ' + s.look[k]);
    last = Object.assign({}, s.look);
  } });
  assert.ok(s.look.etch > 2);
});

test('Fractal Pyramid: a chapter that lasts four minutes, or two beats, at 120 and 174 BPM, with stalls: every number finite', function () {
  for (const chapter of CHAPTERS) for (const bpm of [120, 174]) {
    const s = fresh();
    const at = play(s, chapter, 0, 2, { bpm, length: 2 });
    play(s, chapter, at, 4 * bpm, { bpm, dt: 1 / 8, length: 32 });
    s.update(frame(chapter, at + 4 * bpm, 4 * bpm, { dt: 0 }, false));
    finite(s, chapter + ' after four minutes at ' + bpm);
  }
});

test('Fractal Pyramid: into any chapter but the drop nothing switches: no light, no size and no camera steps in one frame', function () {
  const watched = ['uRoomLight', 'uHeart', 'uShafts', 'uBeams', 'uGlass', 'uRainbow', 'uFloor', 'uStars', 'uNebula', 'uEdge', 'uGlow', 'uFlash', 'uDim', 'uGift', 'uEtch', 'uSeam', 'uCharge', 'uBladeLight', 'uGiftShow',
    'uCut', 'uHot', 'uGlints', 'uMoteLight', 'uPull', 'uOpen', 'uRing', 'uSize', 'uGrow', 'uBud', 'uWave', 'uEye', 'uRight', 'uUp', 'uVeil', 'uFar', 'bloom'];
  const even = function (s: FractalPyramid, chapter: Chapter, beat: number, beatsIn: number, entered: boolean): Record<string, number[]> {
    const f = frame(chapter, beat, beatsIn, { length: 24 }, entered);
    // the same sound through it, held in the middle of a beat: only the story moves
    f.audio = Object.assign(clock(140, 1000.5, 1 / 60, false), { kick: 0 });
    s.update(f);
    return read(s);
  };
  const per = 140 / 3600;
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (b === 'drop' || a === b) continue;
    const s = fresh();
    let beat = 0, last: Record<string, number[]> = {};
    for (; beat < 9.5; beat += per) last = even(s, a, beat, beat, beat === 0);
    for (let at = 0; at < 6; at += per, beat += per) {
      const now = even(s, b, beat, at, at === 0);
      for (const k of watched) for (let i = 0; i < now[k].length; i++) {
        if (k === 'uGift' && i === 3) continue; // its turn: a full circle is no step
        if (k === 'uGift' && i === 2 && last.uGift[0] < 0.02) continue; // how far open it is while there is none to see
        if ((k === 'uOpen' || k === 'uRing') && b === 'groove') continue; // the folds snap open on the beat, by design, and the ring draws in with them
        const step = Math.abs(now[k][i] - last[k][i]);
        assert.ok(step < (k === 'uEye' ? 0.5 : k === 'uEtch' || k === 'uSeam' || k === 'uOpen' ? 0.6 : 0.16), a + ' > ' + b + ': ' + k + '[' + i + '] stepped by ' + step + ' at beat ' + at.toFixed(2));
      }
      last = now;
    }
  }
});

test('Fractal Pyramid, a loop over the line between two chapters: the crystals never wait in more than four formations, nor jump between them', function () {
  for (const [a, b] of [['groove', 'breakdown'], ['build', 'drop'], ['peak', 'breakdown'], ['drop', 'peak'], ['outro', 'intro']] as Array<[Chapter, Chapter]>) for (const half of [0.5, 1, 2]) {
    const s = fresh(), per = 140 / 3600;
    play(s, a, 0, 12);
    for (let k = 0; k < 16; k++) {
      const c = k % 2 ? a : b;
      for (let i = 0; i * per < half; i++) {
        const before = s.chain.slice();
        s.update(frame(c, 12 + i * per, (c === a ? 12 - half : 0) + i * per, { length: 16 }, i === 0));
        assert.ok(s.chain.length <= 4, 'formations: ' + s.chain.length);
        // one falls away only when the next has quite taken its place (a drop throws everything into the air at once)
        if (c !== 'drop' && before.length > 1 && s.chain[0] !== before[0]) assert.ok(s.chain[0].gone >= 1, a + ' / ' + b + ' of ' + half + ': cut off at ' + s.chain[0].gone);
      }
    }
    finite(s, a + ' / ' + b);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The music's clock
// ---------------------------------------------------------------------------------------------------------------
test('Fractal Pyramid counts its patterns from the phrase\'s own first beat: a drop off the sixteens changes nothing', function () {
  const a = fresh(), b = fresh();
  for (const chapter of ['drop', 'peak', 'groove', 'outro'] as Chapter[]) {
    play(a, chapter, 0, 12);
    play(b, chapter, 0, 12, { pos: 1237 });
    assert.deepEqual(read(b), read(a), chapter);
  }
});

/** How far a point of the beat clock is from a beat. */
function offBeat(beat: number): number { return Math.abs(beat - Math.round(beat)); }
const PARTS = [0, 0.1, 0.25, 0.4, 0.49, 0.51, 0.6, 0.75, 0.95];
test('Fractal Pyramid: in whatever part of a beat a chapter begins, what it times falls on the beat clock\'s own beats', function () {
  for (const bpm of [120, 174]) for (const part of PARTS) {
    const per = bpm / 3600, where = ', begun ' + part + ' of a beat in, at ' + bpm;
    // the drop: its flash comes with the event; the sides land, the ring runs out and the palace rises on beats
    const s = fresh(), at = 8 + part;
    play(s, 'build', at - 8, 8, { bpm });
    let ring = NaN, landed = NaN, raised = NaN, was = -9;
    const flash: number[] = [];
    for (let b = 0; b < 16; b += per) {
      s.update(frame('drop', at + b, b, { bpm, length: 16 }, b === 0));
      flash.push(s.u.uFlash.value);
      if (isNaN(ring) && was < 0 && s.u.uImpact.value >= 0) ring = at + b;
      if (isNaN(landed) && s.look.open > 0.985) landed = at + b;
      if (isNaN(raised) && s.chain[s.chain.length - 1].form === FORM.PALACE) raised = at + b;
      was = s.u.uImpact.value;
    }
    for (const [what, beat] of [['the ring', ring], ['the landing', landed], ['the palace', raised]] as Array<[string, number]>) assert.ok(offBeat(beat) <= 1.5 * per, what + ' at beat ' + beat.toFixed(2) + where);
    assert.ok(Math.abs(ring - landed) <= 2 * per && landed - at < 1.6, 'they land together, soon after the hit: ' + (landed - at) + where);
    assert.ok(flash[0] > 2.3 && flash.every(function (x, i) { return i === 0 || x <= flash[i - 1]; }), 'the flash waits for no beat: ' + flash[0] + where);
    // the groove: every fold after the first begins to open on a beat
    const g = fresh();
    let folds = -1, rising = true, seen = 0;
    for (let b = 0; b < 19; b += per) {
      g.update(frame('groove', at + b, b, { bpm, length: 64 }, b === 0));
      const up = g.look.folds > folds + 1e-3;
      if (up && !rising && b > 0) { seen++; assert.ok(offBeat(at + b) <= 1.5 * per, 'a fold at beat ' + (at + b).toFixed(2) + where); }
      rising = up; folds = g.look.folds;
    }
    assert.ok(seen >= 8, 'folds seen: ' + seen + where);
  }
});

test('Fractal Pyramid, a chapter begun half way between two beats: the two clocks may tremble, its count does not leap a beat', function () {
  for (const chapter of ['groove', 'drop'] as Chapter[]) for (const slides of [false, true]) for (const drift of slides ? [0] : [0, 0.004, -0.004]) for (const side of [0.02, -0.02]) {
    const s = fresh(), per = 140 / 3600;
    let last: Look | null = null, part = 0;
    for (let i = 0; i * per < 8; i++) {
      const b = i * per, slid = slides ? Math.min(0.5, Math.max(0, i - 10) * 0.8 * per) : 0;
      // (a deck's clock then slides onto the beat it is nearer to)
      const off = 0.5 + (i % 2 ? -side : side) * (slid < 0.5 ? 1 : 0) + (side > 0 ? slid : -slid) + drift * i;
      s.update(frame(chapter, 40 + off + b, b, { length: 32 }, i === 0));
      if (last && i > 0) {
        const most = chapter === 'drop' ? 0.2 : 0.4;
        assert.ok(Math.abs(s.look.open - last.open) < most && Math.abs(s.look.folds - last.folds) < most, chapter + ' leapt at ' + b.toFixed(2) + (slides ? ', sliding' : '') + ', drifting by ' + drift + ', from ' + (0.5 + side));
      }
      last = Object.assign({}, s.look);
      if (i === 0) part = s['held']!.part;
      if (!slides && !drift) assert.ok(Math.abs(s['held']!.at - Math.max(0, b + part)) < 0.05, chapter + ': its count went ' + (s['held']!.at - b - part).toFixed(2) + ' off at ' + b.toFixed(2) + ', from ' + (0.5 + side));
    }
  }
});

test('Fractal Pyramid, drop: the crystals and the ring keep the beat clock\'s count from the first frame, over a stall too, and fly on through a loop', function () {
  const s = fresh(), at = play(s, 'build', 0, 8), start = Math.round(at);
  let b = 0;
  for (let i = 0; i < 300; i++) {
    const dt = i === 9 ? 0.4 : i % 5 === 3 ? 0.03 : 1 / 60;
    if (i > 0) b += dt * 140 / 60;
    s.update(frame('drop', start + b, b, { dt, length: 16 }, i === 0));
    assert.ok(Math.abs(s.u.uBurst.value - b) < 1e-9, 'frame ' + i + ': ' + s.u.uBurst.value + ' of ' + b);
  }
  const l = fresh(), per = 140 / 3600;
  play(l, 'drop', 0, 4, { length: 16 });
  let last = l.u.uBurst.value;
  for (let k = 0; k < 4; k++) for (let i = 0; i * per < 4; i++) {
    l.update(frame('drop', i * per, i * per, { length: 16 }, false));
    assert.ok(l.u.uBurst.value > last && l.u.uBurst.value < last + 3 * per, 'they hang in the air, or leap, in round ' + k + ' at ' + i * per);
    last = l.u.uBurst.value;
  }
  // and a jump ahead inside the drop does not throw them there in one frame
  const j = fresh();
  play(j, 'drop', 0, 1.5, { length: 16 });
  last = j.u.uBurst.value;
  for (let b = 9; b < 11; b += per) { j.update(frame('drop', b, b, { length: 16 }, false)); assert.ok(j.u.uBurst.value - last < 3 * per, 'they leapt by ' + (j.u.uBurst.value - last)); last = j.u.uBurst.value; }
});

// ---- a DJ's loops and rolls, as the decks really tell of them: a CDJ's packets, the page's deck code, its story clock ----
interface Seen { s: FractalPyramid; story: Story; pace: number }   // pace: how far the page's beat clock went in this frame (it slides back onto a deck's beats a little faster or slower than they pass)
/** Plays into `chapter` (`begun`: cued to its first beat at this part of one of the page's) and on for `into` beats, holds a loop of `len` beats that ends there for `hold` beats, and lets go of it (`slip`: to where the track would be by now); `each` sees every frame of the scene. */
function looped(chapter: Chapter, into: number, len: number, hold: number, slip: boolean, packets: boolean, phase: number, each: (at: 'before' | 'held' | 'after', since: number, x: Seen) => void, begun = 0): void {
  const r = new Rig({ 'A|nobody|167': 'horizon' }), c = new Cdj(1, packets), s = fresh();
  const from = MAP.chapters.filter(function (x) { return x.chapter === chapter; })[0].fromBeat;
  r.send({ t: 'track', deck: 1, analysis: named('A') });
  c.ms = ms(from - 6); c.playing = c.onAir = true; c.precisePhase = phase; r.cdjs = [c];
  let now: 'before' | 'held' | 'after' = 'before', since = 0, was = 0;
  r.each = function () {
    const story = r.director.cur.clock.story;
    s.update(Object.assign({ audio: r.a, t: r.t, beats: r.a.beatPos, travel: r.a.beatPos, dt: 0.017, colors, variant: 0, story }, AT_REST) as Frame);
    each(now, (r.t - since) * 1000 / BEAT, { s, story, pace: r.a.beatPos - was });
    was = r.a.beatPos;
  };
  const go = function (beats: number): void { r.run(beats * BEAT / 1000); };
  if (begun > 0) { go(5 + begun); c.ms = ms(from); go(into); } else go(6 + into);
  const end = c.ms;
  c.loop = [end - len * BEAT, end]; now = 'held'; since = r.t;
  go(hold);
  c.loop = null; if (slip) c.ms = end + hold * BEAT; now = 'after'; since = r.t;
  go(6);
}
const ROLLS = [0.125, 0.25, 0.5, 0.75, 1, 2];
test('Fractal Pyramid, a loop roll of any length on a deck: let go, its count is the story\'s again', function () {
  for (const into of [3, 2.3]) for (const len of ROLLS) for (const slip of [false, true]) for (const packets of [false, true]) for (const phase of [0, 0.011, 0.023]) {
    const where = 'a roll of ' + len + ' at ' + into + (slip ? ', slip' : '') + ', beat packets ' + packets + ', phase ' + phase;
    looped('groove', into, len, 4, slip, packets, phase, function (at, since, x) {
      if (at !== 'after' || since < (slip ? 2.2 : 1.2) || x.story.chapter !== 'groove') return; // (slipped on, it is there within two beats)
      const b = x.story.beatsIn, folds = function (beat: number): number { return lookOf(Object.assign({}, TELL, { chapter: 'groove' as Chapter, beatsIn: b }), { at: Math.max(0, beat), variant: 0 }).folds; };
      const f = x.s.look.folds;
      assert.ok(f >= folds(b - 0.55) - 1e-6 && f <= folds(b + 0.55) + 1e-6, where + ': ' + f.toFixed(2) + ' folds open at beat ' + b.toFixed(2) + ', where ' + folds(b).toFixed(2) + ' should be');
    });
  }
});

test('Fractal Pyramid, a loop roll held for any time, in a chapter begun in any part of a beat: its count never leaps, and let go it is the story\'s, not a beat beside it', function () {
  /** What must hold of every frame: `b` the story's beats, `at` the scene's count, `glides`: the picture sets out for another place, `since` the roll was let go (beats), `off` how far from the story's beats the page's are for good. */
  const watch = function (where: string): (b: number, at: number, glides: boolean, beats: number, since: number, off: number) => void {
    let was = NaN;
    return function (b, at, glides, beats, since, off) {
      // a way ahead of up to a beat it makes good at twice the pace at most; a longer one is a jump, and the picture glides
      const step = at - was;
      if (was === was) assert.ok(step <= 2 * beats + 1e-6 ? step >= -1e-9 && !glides : step > 1 && glides, where + ': the count went ' + step.toFixed(3) + ' in a frame of ' + beats.toFixed(3) + (glides ? ', with' : ', without') + ' a glide, ' + since.toFixed(2) + ' after');
      if (since > 1.1) assert.ok(at > b - 0.57, where + ': ' + (b - at).toFixed(2) + ' behind the story, ' + since.toFixed(2) + ' after');
      if (since > 3.5) assert.ok(at < b + 0.57 && offBeat(at - b - off) < 0.03, where + ': the count is ' + (at - b).toFixed(2) + ' of a beat off, ' + since.toFixed(2) + ' after');
      was = at;
    };
  };
  const PHASES = [0, 0.3, 0.5, 0.8], per = 140 / 3600;
  // two clocks and nothing else: the page's beat runs on, the story goes round
  for (const len of ROLLS) for (const slip of [false, true]) for (const begun of PHASES) for (let hold = 0.1; hold < 4; hold += per) {
    const s = fresh(), see = watch('a roll of ' + len + (slip ? ', slip' : '') + ' held for ' + hold.toFixed(2) + ', begun ' + begun + ' in');
    let off = 0, b = 0, p = 0;   // off: how far the story is behind where the track would be
    for (let i = 0; i * per < 3 + hold + 4; i++) {
      const t = i * per, since = t - 3 - hold;
      if (t >= 3 && since < 0) off = len * (Math.floor((t - 3) / len) + 1); else if (since >= 0 && slip) off = 0;
      const n = s['told'](tell('groove', t - off, 32, { entered: i === 0 }), 40 + begun + t, per);
      see(t - off, n.at, n.jumped, per, since, begun + off);
      assert.ok(n.jumped || (n.beatsIn <= b + 2 * per + 1e-6 && 32 * n.p <= 32 * p + 2 * per + 1e-6), 'the story itself leaps, a roll of ' + len + ' held for ' + hold.toFixed(2));
      b = n.beatsIn; p = n.p;
    }
  }
  // the page's own deck code and story clock, a CDJ's packets, and the whole scene
  let n = 0, played = 0;
  for (const len of ROLLS) for (const slip of [false, true]) for (let hold = 0.1; hold < 4; hold += hold < 1.2 ? 0.047 : 0.31) {
    const k = n++, begun = PHASES[k % 4], into = [3, 2.3, 1.15][k % 3], packets = k % 5 < 2, phase = [0, 0.011, 0.023][(k >> 2) % 3], chapter: Chapter = (k >> 1) % 2 ? 'drop' : 'groove';
    if (len > into - 0.2) continue;
    played++;
    const see = watch(chapter + ', a roll of ' + len + ' at ' + into + (slip ? ', slip' : '') + ' held for ' + hold.toFixed(2) + ', begun ' + begun + ' in, beat packets ' + packets + ', phase ' + phase);
    let gone = 0;
    looped(chapter, into, len, hold, slip, packets, phase, function (at, since, x) {
      if (x.story.chapter !== chapter || (at === 'before' && since < 7.5)) return;
      see(x.story.beatsIn, x.s['held']!.at, x.s['gone'] < gone, 17 / BEAT, at === 'after' ? since : -1, 0);
      gone = x.s['gone'];
    }, begun);
  }
  assert.ok(played > 300, 'rolls played: ' + played);
});

test('Fractal Pyramid, let go of a slip roll: what was on its way goes on at its own pace, and only a jump over music nobody heard hurries it', function () {
  const per = 140 / 3600;
  for (const len of ROLLS) for (const hold of [0.4, 1, 2, 4]) {
    const s = fresh(), at = Math.round(play(s, 'groove', 0, 8));
    for (let i = 0; i * per < 3 + hold + 1; i++) {
      const t = i * per;
      s.update(frame('breakdown', at + t, t < 3 || t >= 3 + hold ? t : t - len * (Math.floor((t - 3) / len) + 1), { length: 32 }, i === 0));
    }
    const way = s.chain[s.chain.length - 1], gone = (3 + hold + 1) / 14;
    assert.ok(way.form === FORM.FLOWER && Math.abs(way.gone - gone) < 0.01, 'a roll of ' + len + ' held for ' + hold + ': the flower has come ' + way.gone.toFixed(2) + ' of its way, of ' + gone.toFixed(2));
  }
  const s = fresh(), at = Math.round(play(s, 'groove', 0, 8));
  for (let b = 0; b < 3; b += per) s.update(frame('breakdown', at + b, b, { length: 32 }, b === 0));
  for (let b = 10; b < 12.1; b += per) s.update(frame('breakdown', at + b, b, { length: 32 }, false));
  assert.ok(s.chain[s.chain.length - 1].form === FORM.FLOWER && s.chain[s.chain.length - 1].gone > 0.99, 'thrown ahead by seven beats it is there within two');
});

// ---- several loops in one chapter ----
/** One loop: played for `before` beats, then `len` beats go round for `hold`; then out of it to where the track would be (slip), on from where it is (stay), or straight into the next loop (on: the next pad is held before this one is let go). `again`: back into the loop before (reloop). */
type Loop = [before: number, len: number, hold: number, then: 'slip' | 'stay' | 'on', again?: boolean];
/** What each chapter's crystals set out for, and in how many beats they are there. */
const WAYS: Array<[Chapter, Chapter, number, number]> = [['intro', 'outro', FORM.DUST, 5], ['groove', 'intro', FORM.FOLD, 2.5], ['breakdown', 'groove', FORM.FLOWER, 14], ['build', 'breakdown', FORM.FOLD, 6], ['drop', 'build', FORM.PALACE, 10.5], ['peak', 'groove', FORM.PALACE, 8], ['outro', 'groove', FORM.FEW, 14]];
/** Watches one formation: in every frame it has come as far as the clock says, whatever was looped. How far it was when last seen. */
function onItsWay(form: number, takes: number, where: string): (s: FractalPyramid, beats: number) => number {
  let gone = NaN;
  return function (s, beats) {
    const way = s.chain[s.chain.length - 1];
    if (way.form !== form) return 0;
    gone = gone === gone ? gone + beats : beats;
    const due = Math.min(1, gone / takes);
    assert.ok(Math.abs(way.gone - due) < 0.02, where + ': the crystals have come ' + way.gone.toFixed(2) + ' of their way, where the clock says ' + due.toFixed(2));
    return due;
  };
}
test('Fractal Pyramid, several loops and rolls in one chapter, on any chapter\'s way: the crystals stand where the clock says, as after the first', function () {
  const per = 140 / 3600;
  const run = function ([chapter, before, form, takes]: typeof WAYS[number], loops: Loop[], what: string): number {
    const s = fresh(), at = Math.round(play(s, before, 0, 8)), see = onItsWay(form, takes, chapter + ', ' + what + ', loops ' + JSON.stringify(loops));
    let story = 0, track = 0, t = 0, due = 0, out = 0;
    const step = function (): void { s.update(frame(chapter, at + t, story, { length: 32 }, t === 0)); due = see(s, per); t += per; track += per; story += per; };
    for (const [first, len, hold, then, again] of loops) {
      for (const end = t + first; t < end;) step();
      if (again) story = out - len; else out = story + len;
      for (const end = t + hold; t < end;) { if (story >= out) story -= len; step(); }
      if (then === 'slip') story = track; else if (then === 'stay') track = story;
    }
    const letGo = due;
    for (const end = t + 3; t < end;) step();
    return letGo;
  };
  // the case it was found in: a 4-beat loop let go without slip, a beat later a slip roll held for two
  for (const len of ROLLS) assert.ok(run(WAYS[2], [[0.2, 4, 8, 'stay'], [1, len, 2, 'slip']], 'the case') < 1, 'still on its way');
  // back into the loop that was let go of; and two more while the picture is still on its way out of a long slip roll
  assert.ok(run(WAYS[2], [[0.2, 1, 3, 'stay'], [1.8, 1, 2, 'slip', true]], 'reloop') < 1, 'still on its way');
  assert.ok(run(WAYS[2], [[0.2, 1, 6, 'slip'], [0.4, 0.5, 2, 'stay'], [0.4, 0.5, 1.7, 'slip']], 'after a long roll') < 1, 'still on its way');
  let onWay = 0;
  for (const way of WAYS) {
    const start = way[0] === 'drop' ? 5.2 : 0.2;   // (the palace sets out in the drop's sixth beat)
    for (const a of [0.25, 0.5, 1]) for (const b of [0.25, 0.5, 1, 2]) for (const gap of [0.4, 1, 2.3]) for (const held of [1.3, 2, 3.1]) {
      // two: the first let go without slip
      if (run(way, [[start, a, held + a, 'stay'], [gap, b, held, 'slip']], 'two') < 1) onWay |= 1 << WAYS.indexOf(way);
      if (gap > 0.4 || held === 2) continue;
      // three one after another: in slip; without; and from pad to pad, none let go before the next is held
      run(way, [[start, a, held, 'slip'], [gap, b, held, 'slip'], [gap, a, held, 'slip']], 'three');
      run(way, [[start, a, held + a, 'stay'], [gap, b, held + b, 'stay'], [gap, a, held, 'slip']], 'three');
      run(way, [[start, a, held, 'on'], [0, b, held, 'on'], [0, a, held, 'slip']], 'from pad to pad');
    }
  }
  // (the groove's crystals are there before two loops of over a beat are over)
  assert.equal(onWay, (1 << WAYS.length) - 1 - (1 << 1), 'the second loop is let go while they are on their way, in every chapter but the groove');
});

test('Fractal Pyramid, a jump ahead by as much as an earlier loop took is a jump all the same: what was on its way is there within two beats', function () {
  const per = 140 / 3600;
  for (const [held, lost] of [[false, 1.5], [false, 2], [false, 3], [true, 3], [true, 4]] as Array<[boolean, number]>) {
    const s = fresh(), at = Math.round(play(s, 'groove', 0, 8));
    const gone = function (): number { const w = s.chain[s.chain.length - 1]; assert.equal(w.form, FORM.FLOWER); return w.gone; };
    let t = 0, story = 0;
    const go = function (beats: number): void { for (const end = t + beats; t < end; t += per, story += per) s.update(frame('breakdown', at + t, story, { length: 32 }, t === 0)); };
    go(1.5);
    for (const end = t + lost; t < end;) { story -= 0.5; go(0.5); }
    if (!held) go(5);
    assert.ok(gone() < 0.75, 'on its way still: ' + gone());
    story += held ? lost / 2 + 0.3 : Math.round(lost / 0.5) * 0.5; // (out of a held one: not to where the track would be)
    go(2.1);
    assert.ok(gone() > 0.99, (held ? 'out of' : 'after') + ' a loop held for ' + lost + ' beats, a jump ahead: ' + gone().toFixed(2));
  }
});

test('Fractal Pyramid, several loops in one chapter on a deck: the crystals stand where the clock says', function () {
  let n = 0;
  for (const [chapter, , form, takes] of WAYS) for (const loops of [
    [[0.3, 4, 8, 'stay'], [1, 0.5, 2, 'slip']], [[1, 1, 3, 'stay'], [1, 0.25, 2, 'slip']], [[1, 0.5, 1.5, 'slip'], [0.7, 0.25, 1.5, 'slip'], [0.7, 1, 2, 'slip']], [[1, 0.25, 1.5, 'on'], [0, 1, 2, 'on'], [0, 0.5, 1.5, 'slip']], [[0.3, 0.5, 8, 'slip']], [[0.6, 1, 8, 'slip']],
  ] as Loop[][]) for (const packets of [false, true]) for (const phase of [0, 0.011, 0.023]) {
    if (chapter === 'intro' || chapter === 'peak') continue; // (on a deck its crystals are there when it begins)
    const c = MAP.chapters.filter(function (x) { return x.chapter === chapter; })[0];
    const r = new Rig({ 'A|nobody|167': 'horizon' }), deck = new Cdj(1, packets), s = fresh(), first = chapter === 'drop' ? 5 : 0;
    r.send({ t: 'track', deck: 1, analysis: named('A') });
    deck.ms = ms(c.fromBeat - 6); deck.playing = deck.onAir = true; deck.precisePhase = phase; r.cdjs = [deck];
    const see = onItsWay(form, takes, chapter + ', loops ' + JSON.stringify(loops) + ', beat packets ' + packets + ', phase ' + phase);
    let on = false;
    r.each = function () {
      const story = r.director.cur.clock.story;
      s.update(Object.assign({ audio: r.a, t: r.t, beats: r.a.beatPos, travel: r.a.beatPos, dt: 0.017, colors, variant: 0, story }, AT_REST) as Frame);
      on = on || (story.chapter === chapter && r.t > 1);
      if (on && story.chapter === chapter) { see(s, 17 / BEAT); assert.ok(s['held']!.loops.length <= 2 * loops.length, chapter + ', loops ' + JSON.stringify(loops) + ', beat packets ' + packets + ', phase ' + phase + ': ' + s['held']!.loops.length + ' loops counted'); } // (a beat packet can make one look like two)
    };
    const go = function (beats: number): void { r.run(beats * BEAT / 1000); };
    go(6 + first);
    for (const [before, len, hold, then] of loops) {
      go(before);
      const at = deck.ms;
      deck.loop = [at, at + len * BEAT];
      go(hold);
      if (then !== 'on') { deck.loop = null; if (then === 'slip') deck.ms = at + hold * BEAT; }
    }
    go(3);
    n++;
  }
  assert.ok(n > 100, 'played: ' + n);
});

test('Fractal Pyramid, a loop roll in a drop: the crystals fly on at the music\'s pace, neither faster nor hanging, and the ring runs only when the sides have landed', function () {
  for (const into of [0.7, 0.9, 2.3, 3]) for (const len of ROLLS) for (const slip of [false, true]) for (const packets of [false, true]) for (const phase of [0, 0.011, 0.023]) {
    if (len > into) continue;
    const where = 'a roll of ' + len + ' at ' + into + (slip ? ', slip' : '') + ', beat packets ' + packets + ', phase ' + phase;
    let last = NaN;
    looped('drop', into, len, 4, slip, packets, phase, function (at, since, x) {
      if (x.story.chapter !== 'drop') { last = NaN; return; }
      const b = x.s.u.uBurst.value, beats = 17 / BEAT, step = b - last, ring = x.s.u.uImpact.value;
      if (last === last) assert.ok(step < Math.max(beats, x.pace) * 1.02 + 1e-6 && step > Math.min(beats, x.pace) * 0.98 - 1e-6, where + ': ' + (step / beats).toFixed(2) + ' of the pace, the clock at ' + (x.pace / beats).toFixed(2) + ', ' + at + ' ' + since.toFixed(2));
      if (ring >= 0 && ring < 5) assert.ok(x.s.look.open > 0.9, where + ': the ring at ' + ring.toFixed(2) + ' with the sides at ' + x.s.look.open.toFixed(2));
      last = b;
    });
  }
});

test('Fractal Pyramid, a loop held over a drop\'s first beat: never two flashes within a beat, and no flicker between them and the dark', function () {
  for (const len of [0.5, 0.75, 1, 2]) for (const over of [0.2, 0.25, 0.4]) for (const packets of [false, true]) for (const phase of [0, 0.011, 0.023]) {
    let last = 0, since = Infinity, seen = 0;
    looped('drop', over, len, 8, false, packets, phase, function (at, t, x) {
      const f = x.s.u.uFlash.value;
      since += 17 / BEAT;
      if (seen) assert.ok(x.s.look.dim < 0.1, 'a loop of ' + len + ', ' + over + ' over the line: dark by ' + x.s.look.dim.toFixed(2) + ' again');
      if (f > last + 0.05) { seen++; assert.ok(since > 0.97, 'a loop of ' + len + ', ' + over + ' over the line: flashes ' + since.toFixed(2) + ' beats apart'); since = 0; }
      last = f;
    });
    assert.ok(seen >= 1, 'it flashed');
  }
});

test('Fractal Pyramid, a drop first seen in its first beat strikes, as the page has it: cut to at once, its flash full, the breath let go', function () {
  for (const late of [0, 0.17, 0.49, 0.51, 0.7, 0.95]) for (const a of CHAPTERS) {
    if (a === 'drop') continue;
    const s = fresh(), per = 140 / 3600, where = a + ' > the drop, seen ' + late + ' in';
    const at = Math.round(play(s, a, 0, a === 'build' ? 19.8 : 9.5, a === 'build' ? { length: 20, more: { toDrop: 0.1 } } : { length: 20 }));
    let ring = NaN, landed = NaN, was = -9;
    for (let b = late; b < 3; b += per) {
      s.update(frame('drop', at + b, b, { length: 16 }, b === late));
      if (b === late) assert.ok(s.u.uFlash.value > 2.3 && s.look.dim < 1e-9 && s.chain[0].form === FORM.BURST, where + ': flash ' + s.u.uFlash.value + ', dark ' + s.look.dim);
      if (isNaN(ring) && was < 0 && s.u.uImpact.value >= 0) ring = b;
      if (isNaN(landed) && s.look.open > 0.985) landed = b;
      was = s.u.uImpact.value;
    }
    assert.ok(Math.abs(ring - landed) <= 2 * per && Math.abs(landed - 1) <= 2 * per, where + ': the ring at ' + ring + ', the landing at ' + landed);
  }
});

test('Fractal Pyramid, cued into a drop, or thrown ahead in it before its sides have landed: no ring without a landing', function () {
  const per = 140 / 3600;
  for (const a of ['groove', 'intro', 'build'] as Chapter[]) for (const [from, to] of [[NaN, 1.05], [NaN, 1.6], [NaN, 3], [0.3, 0.9], [0.3, 1.4], [0.5, 4], [0.9, 9]]) {
    const s = fresh(), at = Math.round(play(s, a, 0, 9));
    const see = function (b: number, entered: boolean): void {
      s.update(frame('drop', at + b, b, { length: 16 }, entered));
      const ring = s.u.uImpact.value;
      if (ring >= 0 && ring < 5) assert.ok(s.look.open > 0.9, a + ', from ' + from + ' to ' + to + ': the ring at ' + ring.toFixed(2) + ' with the sides at ' + s.look.open.toFixed(2));
    };
    if (from === from) for (let b = 0; b < from; b += per) see(b, b === 0);
    for (let b = to; b < to + 4; b += per) see(b, from !== from && b === to);
  }
});

test('Fractal Pyramid: in every chapter, whatever part of a beat it began in, all that its own code makes strike strikes on a beat', function () {
  const skip = /^(uForm|uPass|uFlash|uClock|uPhase|uSweep|uUp|uRight|uFwd|uPose|uRoom|uLogoRot|logo|camera|uGate|uGateAt|uSun|uBladeLight)$/;   // the event's own, cyclic counts, frames of reference, the light that goes out as the gift opens
  let struck = 0;
  for (const chapter of CHAPTERS) for (const part of [0.37, 0.8]) {
    const s = fresh(), per = 128 / 3600, at = play(s, 'intro', part, 6, { bpm: 128 }) + 2 - (6 % 1);
    const from = Math.floor(at) + part, rows: Array<Record<string, number[]>> = [];
    for (let b = 0; b < 24; b += per) {
      const f = frame(chapter, from + b, b, { bpm: 128, length: 24, more: { drops: 1 } }, b === 0);
      f.audio = Object.assign(f.audio, { kick: 0 }); // (what follows the kick that is heard is on it by itself)
      s.update(f);
      rows.push(read(s));
    }
    for (const k of Object.keys(rows[0])) if (!skip.test(k)) for (let i = 0; i < rows[0][k].length; i++) {
      const v = rows.map(function (x) { return x[k][i]; }), range = Math.max.apply(null, v) - Math.min.apply(null, v);
      if (range < 1e-3) continue;
      for (let j = 3; j < v.length; j++) {
        const jolt = Math.abs((v[j] - v[j - 1]) - (v[j - 1] - v[j - 2])) / range;
        if (jolt < 0.05) continue;
        struck++;
        const beat = from + (j - 1) * per;
        assert.ok(offBeat(beat) <= 1.6 * per, chapter + ' begun ' + part + ' in: ' + k + '[' + i + '] strikes at beat ' + beat.toFixed(2) + ' (' + jolt.toFixed(2) + ' of its range)');
      }
    }
  }
  assert.ok(struck > 200, 'things that struck: ' + struck);
});

test('Fractal Pyramid, drop: the breath held before it is let go on its first frame', function () {
  const s = fresh(), per = 140 / 3600;
  for (let b = 0; b < 8; b += per) s.update(frame('build', b, b, { length: 8, more: { toDrop: 8 - b } }, b === 0));
  assert.ok(s.look.dim > 0.7, 'it was held: ' + s.look.dim);
  play(s, 'drop', 8, 2, { length: 16, each: function (b) { assert.ok(s.look.dim < 1e-9, 'dark by ' + s.look.dim + ' at beat ' + b); } });
});

test('Fractal Pyramid: in the groove and the peak another pattern stands on every beat, and in a breakdown they rest', function () {
  const turns = function (chapter: Chapter): number {
    const s = fresh();
    play(s, chapter, 0, 40);
    let moved = 0, last = '';
    for (let b = 40; b < 56; b++) {
      play(s, chapter, b, 0.95, { more: { beatsIn: b, entered: false } });
      const now = s.u.uLev.value.slice(0, 2).map(function (v: THREE.Vector4) { return v.x.toFixed(2) + ' ' + v.y.toFixed(1); }).join() + (chapter === 'peak' ? s.u.uPat.value.toArray().map(Math.round).join() : '');
      if (now !== last) moved++;
      last = now;
    }
    return moved;
  };
  assert.ok(turns('groove') >= 14, 'groove ' + turns('groove'));
  assert.ok(turns('peak') >= 14, 'peak ' + turns('peak'));
});

test('Fractal Pyramid: over the wrap of its beat count nothing steps', function () {
  const s = fresh();
  play(s, 'outro', 950, 9.99, { length: 400 });
  const a = s.u.uClock.value;
  s.update(frame('outro', 960.01, 10.01, { length: 400 }, false));
  const b = s.u.uClock.value;
  assert.ok(a > 959.9 && b < 0.1);
  // what the shaders make of it repeats every 12 beats (whose turn it is in the outro), every 4 (the rings that climb the
  // palace) and every 64 (the star behind the logo); the rest is drawn by lot anew each beat or half beat
  const src = materials(s).map(function (m) { return m.fragmentShader; }).join();
  for (const [use, every] of [['mod(fg * 5.0 - floor(uClock), 12.0)', 12], ['fract(v * 2.5 - 0.25 * step1)', 4], ['(float(n) + 0.5 * step1) / 32.0 * TAU', 64]] as Array<[string, number]>) {
    assert.ok(src.indexOf(use) >= 0, 'the shader still has ' + use);
    assert.equal(960 % every, 0, use);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// It comes back, it leaves, it comes in
// ---------------------------------------------------------------------------------------------------------------
test('Fractal Pyramid: come back without enter(), it shows what a fresh one shows', function () {
  const old = fresh();
  let at = 0;
  for (const c of CHAPTERS) at = play(old, c, at, 9);
  const born = fresh();
  for (const c of ['intro', 'groove'] as Chapter[]) {
    const more: Partial<Story> = c === 'intro' ? { from: null } : { from: 'intro' };
    play(old, c, 0, 10, { more }); play(born, c, 0, 10, { more });
    assert.deepEqual(read(old), read(born), c);
  }
});

test('Fractal Pyramid declares its own fold where it has one, and the set\'s rgb-split at a phrase', function () {
  const m = fractalPyramid().moves;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' });
});

/** The change fields of a move at `x` of it (0: at rest). */
function moving(side: 'exit' | 'arrive', x: number, moment: Moment, own = true): Partial<Frame> {
  return side === 'exit' ? { exit: x, moment, own, moveBeats: 8 } : { arrive: 1 - x, moment, own, moveBeats: 8 };
}
test('Fractal Pyramid leaves from any chapter: everything goes into the gift, the gift into the dark, and called off it leaves no trace', function () {
  for (const chapter of CHAPTERS) for (const side of ['exit', 'arrive'] as const) {
    const a = fresh(), b = fresh();
    let at = play(a, chapter, 0, 12); play(b, chapter, 0, 12);
    const N = 60, per = 140 / 3600;
    let out = 0;
    for (let i = 0; i <= 2 * N; i++) {
      const x = i <= N ? i / N : 2 - i / N, beat = at + i * per;
      a.update(frame(chapter, beat, 12 + i * per, { change: function () { return moving(side, x, 'break'); } }, false));
      b.update(frame(chapter, beat, 12 + i * per, {}, false));
      finite(a, chapter + ' ' + side + ' ' + x);
      if (side === 'exit' && i > 0 && i <= N) { assert.ok(a.look.dim >= out - 1e-9 || chapter === 'build', 'lighter again at ' + x); out = a.look.dim; }
      if (i === N) {
        assert.ok(a.u.uAway.value === 1 && a.look.gift > 1 && a.look.open < 1e-9, chapter + ': the gift is shut at the end');
        // gone, it is dark; about to come in, the gift stands there under the stars
        if (side === 'exit') assert.ok(a.look.dim > 0.999 && a.look.room < 1e-9 && a.look.seam < 1e-9, chapter + ': dark at the end');
        else assert.ok(a.look.dim < 0.9 && a.look.room > 0.25 && a.look.stars > 0.5, chapter + ': there at the start');
      }
    }
    assert.deepEqual(read(a), read(b), chapter + ' ' + side + ': called off');
  }
});

test('Fractal Pyramid at rest: a move of the page\'s, or its own at its end, is its usual picture', function () {
  const rests: Array<[string, Partial<Frame>]> = [
    ['the set\'s hand-over as it leaves', moving('exit', 0.5, 'phrase', false)], ['the set\'s hand-over as it comes in', moving('arrive', 0.7, 'drop', false)],
    ['its own exit at its first frame', moving('exit', 0, 'break')], ['its own entrance at its last frame', moving('arrive', 0, 'break')],
  ];
  for (const [name, change] of rests) {
    const a = fresh(), b = fresh();
    play(a, 'groove', 0, 6); play(b, 'groove', 0, 6, { change: function () { return change; } });
    assert.deepEqual(read(b), read(a), name);
  }
});

test('Fractal Pyramid, leaving is a pure function that goes evenly: no value takes more than a twentieth of its way in one frame', function () {
  for (const chapter of CHAPTERS) {
    const L = lookOf(Object.assign({}, TELL, { chapter, beatsIn: 20, p: 0.6 }), { at: 20, variant: 1 });
    assert.equal(leaving(L, 0), L);
    const way = [L];
    for (let i = 1; i <= 160; i++) way.push(leaving(L, i / 160));
    for (const k of Object.keys(L) as Array<keyof Look>) {
      const v = way.map(function (o) { return o[k]; }), range = Math.max.apply(null, v) - Math.min.apply(null, v);
      for (let i = 1; i < v.length; i++) assert.ok(Math.abs(v[i] - v[i - 1]) <= 0.05 * range + 1e-9, chapter + ' ' + k + ' at ' + i);
    }
  }
});

test('Fractal Pyramid: the page\'s warm-up draws every pass of its own, also the mirror that only some chapters need', function () {
  const s = fresh(), asked: boolean[] = [];
  s.passes = function (all: boolean) { asked.push(all); };
  const live = frame('groove', 8, 8, {}, false);
  s.update(warmFrame(live));
  s.update(live);
  assert.deepEqual(asked, [true, false]);
  assert.equal(s.passScenes().length, 3);
});

test('Fractal Pyramid comes in on a drop with its bang: the flash and the opening gift, from the first frame', function () {
  const a = fresh(), b = fresh();
  for (let i = 0; i < 60; i++) {
    const at = 0.16 + i * 140 / 3600, more: Partial<Story> = { from: null };
    a.update(frame('drop', at, at, { length: 16, more, change: function () { return moving('arrive', Math.max(0, 1 - at), 'drop'); } }, i === 0));
    b.update(frame('drop', at, at, { length: 16, more }, i === 0));
    assert.deepEqual(read(a), read(b), 'frame ' + i);
    if (i === 0) assert.ok(a.u.uFlash.value > 1, 'the flash ' + a.u.uFlash.value);
  }
});

test('Fractal Pyramid: beat jumps back that add up to more than a loop are a jump, not a picture that waits', function () {
  const s = fresh(), per = 140 / 3600;
  play(s, 'groove', 0, 60, { length: 80 });
  for (let i = 0; i < 40; i++) s.update(frame('groove', 48 + i * per, 48 + i * per, { length: 80 }, false));   // twelve beats back
  assert.equal(s.look.folds, FULL);
  for (let i = 0; i < 120; i++) s.update(frame('groove', 4 + i * per, 4 + i * per, { length: 80 }, false));    // and all the way
  assert.ok(s.look.folds < 6, 'it still shows ' + s.look.folds + ' folds');
});

test('Fractal Pyramid, cued into the middle of a chapter: from any other it stands there three beats later', function () {
  const home: Record<Chapter, number> = { intro: FORM.DUST, groove: FORM.FOLD, breakdown: FORM.FLOWER, build: FORM.FOLD, drop: FORM.PALACE, peak: FORM.PALACE, outro: FORM.FEW };
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (a === b) continue;
    const s = fresh(), at = play(s, a, 0, 9, { length: 20 }), per = 140 / 3600;
    let beatsIn = 17;
    for (let i = 0; i * per < 3; i++) { beatsIn = 17 + i * per; s.update(frame(b, at + i * per, beatsIn, { length: 64 }, i === 0)); }
    assert.deepEqual(s.chain.map(function (c) { return c.form; }), [home[b]], a + ' > ' + b);
    const to = lookOf(Object.assign({}, TELL, { chapter: b, beatsIn, p: beatsIn / 64, drops: b === 'drop' || b === 'peak' || b === 'outro' ? 1 : 0 }), { at: beatsIn, variant: 0 });
    for (const k of ['dist', 'logo', 'gift', 'open', 'glass', 'floor'] as Array<keyof Look>) assert.ok(Math.abs(s.look[k] - to[k]) < 0.02, a + ' > ' + b + ': ' + k + ' ' + s.look[k] + ' of ' + to[k]);
  }
});

test('Fractal Pyramid, cued into a drop that is under way: no flash, nothing cut in one frame, and the picture stands within two beats', function () {
  for (const a of CHAPTERS) for (const into of [1.05, 1.5, 3, 6, 9, 13]) {
    if (a === 'drop') continue;
    const s = fresh(), per = 140 / 3600, where = a + ' > the drop at ' + into;
    const at = Math.round(play(s, a, 0, a === 'build' ? 19.8 : 9.5, a === 'build' ? { length: 20, more: { toDrop: 0.1 } } : { length: 20 })) + into % 1;
    const from = s.chain[s.chain.length - 1].form;
    let eye = s.u.uEye.value.clone(), turn = s.u.uGift.value.w, dim = s.look.dim, open = s.look.open, gift = s.look.gift, b = into;
    for (let i = 0; i * per < 2 + 2 * per; i++) {
      b = into + i * per;
      s.update(frame('drop', at + i * per, b, { length: 16 }, i === 0));
      if (i === 0) assert.ok(s.chain.some(function (c) { return c.form === from; }), where + ': the crystals were cut');
      assert.ok(s.u.uFlash.value < 0.01, where + ': a flash');
      assert.ok(s.u.uEye.value.distanceTo(eye) < 0.6, where + ': the camera leapt by ' + s.u.uEye.value.distanceTo(eye));
      if (gift > 0.02) assert.ok(Math.abs(s.u.uGift.value.w - turn) < 0.16 && Math.abs(s.look.open - open) < 0.16, where + ': the gift leapt');
      assert.ok(Math.abs(s.look.dim - dim) < 0.3, where + ': the light leapt by ' + (s.look.dim - dim));
      eye = s.u.uEye.value.clone(); turn = s.u.uGift.value.w; dim = s.look.dim; open = s.look.open; gift = s.look.gift;
    }
    if (into >= 5 || b < 5) assert.deepEqual(s.chain.map(function (c) { return c.form; }), [into >= 5 ? FORM.PALACE : FORM.BURST], where);
    const to = lookOf(Object.assign({}, TELL, { chapter: 'drop' as Chapter, beatsIn: b, p: b / 16, drops: 1 }), { at: b, variant: 0 });
    for (const k of ['dist', 'logo', 'gift', 'open', 'floor'] as Array<keyof Look>) assert.ok(Math.abs(s.look[k] - to[k]) < 0.05, where + ': ' + k + ' ' + s.look[k] + ' of ' + to[k]);
  }
});

test('Fractal Pyramid, first seen in a drop that is under way: the palace stands there at once', function () {
  const s = fresh();
  s.update(frame('drop', 9, 9, { length: 16, more: { from: null } }, true));
  assert.deepEqual(s.chain.map(function (c) { return [c.form, c.gone]; }), [[FORM.PALACE, 1]]);
  assert.ok(s.look.open > 0.99 && s.u.uGift.value.w === 0 && s.u.uFlash.value < 1e-9);
});

test('Fractal Pyramid, outro: the palace has folded up before the shortest outro (the microphone\'s sixteen beats) is over', function () {
  const s = fresh();
  let at = play(s, 'peak', 0, 40);
  play(s, 'outro', at, 15.5, { length: 16 });
  assert.deepEqual(s.chain.map(function (c) { return c.form; }), [FORM.FEW]);
});

test('Fractal Pyramid, a long chapter travels: its beginning, its middle and its end are different places', function () {
  const at = function (chapter: Chapter, p: number): Look { return lookOf({ chapter, p, beatsIn: 40 + p * 160, toDrop: null, drops: 1 }, { at: 40 + p * 160, variant: 1 }); };
  const way: Array<[Chapter, keyof Look, number]> = [['intro', 'etch', 1.5], ['intro', 'dist', 1.5], ['breakdown', 'bud', 0.35], ['breakdown', 'wake', 0.35], ['breakdown', 'dist', 1.5], ['groove', 'deep', 0.35], ['peak', 'unfold', 0.35]];
  for (const [chapter, k, step] of way) {
    const a = at(chapter, 0.05)[k], b = at(chapter, 0.5)[k], c = at(chapter, 0.95)[k];
    assert.ok(Math.abs(b - a) >= step && Math.abs(c - b) >= step * 0.4 && Math.sign(b - a) === Math.sign(c - b), chapter + ' ' + k + ': ' + [a, b, c]);
  }
});

test('Fractal Pyramid, a jump ahead inside a chapter: crystals still on their way stand there three beats later', function () {
  const home: Array<[Chapter, number, number]> = [['breakdown', FORM.FLOWER, 13], ['outro', FORM.FEW, 13], ['groove', FORM.FOLD, 13], ['peak', FORM.PALACE, 21], ['drop', FORM.PALACE, 9]];
  for (const [chapter, form, to] of home) {
    const s = fresh(), per = 140 / 3600, before: Chapter = chapter === 'drop' ? 'build' : 'intro', at = play(s, before, 0, 9);
    play(s, chapter, at, 1.5, { length: 64 });
    for (let i = 0; i * per < 3; i++) s.update(frame(chapter, at + to + i * per, to + i * per, { length: 64 }, false));
    assert.deepEqual(s.chain.map(function (c) { return c.form; }), [form], chapter);
  }
});
