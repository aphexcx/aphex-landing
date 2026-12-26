// Iso City on the decks (cdj.ts, long-track.ts): what goes before the word, and what does not. A bank of cotton clouds drifts over
// it, the plane crosses it on every other round, the towers of a build climb before it: it is wholly or nearly gone at moments,
// there for most of the track, and neither goes nor comes in one frame, in a track that plays and after ONE hot cue. The trees and
// the people on its square stand beside it, not in it. A body stands before the word when a line from it, straight on the way
// the camera looks, meets the word's box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';
import { CITY, IsoCity, bankFor } from '../src/visualizer/scenes/iso-city';
import { TrackAnalysis } from '../src/visualizer/story/map';
import { BASE, BEAT, Cdj, MAP, ms, Rig } from './cdj';
import { chapters, play, tell, track } from './long-track';

const wrap = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); };

/** The word's box, and lines that meet it. */
class Word {
  private box: THREE.Box3; private mesh: THREE.Mesh; private inv = new THREE.Matrix4(); private to = new THREE.Matrix4(); private way = new THREE.Vector3();
  constructor(private s: IsoCity) {
    let mesh: THREE.Mesh | null = null;
    s.scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.uniforms && /uniform float uPale/.test(m.fragmentShader)) mesh = o as THREE.Mesh; });
    assert.ok(mesh, 'found the word'); this.mesh = mesh!;
    this.mesh.geometry.computeBoundingBox(); this.box = this.mesh.geometry.boundingBox!;
  }
  /** How many of these points (places in a body's own measure, `body` puts it into the city) stand before the word. */
  before(points: ArrayLike<number>, body: THREE.Matrix4, step = 3): number {
    this.inv.copy(this.mesh.matrix).invert(); this.to.multiplyMatrices(this.inv, body);
    const f = this.way.copy(this.s.u.uView.value).transformDirection(this.inv), q = this.to.elements, a = [this.box.min.x, this.box.min.y, this.box.min.z], b = [this.box.max.x, this.box.max.y, this.box.max.z], d = [f.x, f.y, f.z];
    // (transformDirection makes it one long again: only where it meets the box counts, not how far off)
    let n = 0;
    for (let i = 0; i < points.length; i += step) {
      let near = 0, far = 1e9;
      for (let k = 0; k < 3 && near <= far; k++) {
        const p = q[k] * points[i] + q[4 + k] * points[i + 1] + q[8 + k] * points[i + 2] + q[12 + k];
        if (Math.abs(d[k]) < 1e-9) { if (p < a[k] || p > b[k]) far = -1; continue; }
        const u = (a[k] - p) / d[k], v = (b[k] - p) / d[k];
        near = Math.max(near, Math.min(u, v)); far = Math.min(far, Math.max(u, v));
      }
      if (near <= far) n++;
    }
    return n;
  }
}
/** The tops of the trees, as TREE_VS puts them. */
class Trees {
  private at: Float32Array; private own = new THREE.Matrix4();
  constructor(private s: IsoCity) { this.at = new Float32Array(s.plan.trees.length / 10 * 3); }
  tops(): Float32Array {
    const t = this.s.plan.trees, st = this.s.state, m = this.s.u.uTile.value;
    for (let i = 0, k = 0; i < t.length; i += 10, k += 3) {
      const o = (Math.round(t[i + 3] * 32 - 0.5) * 64 + Math.round(t[i + 2] * 64 - 0.5)) * 4, H = Math.max(st[o], 0), up = Math.min(1, H * 2.5), roof = t[i + 6] + t[i + 7] > 0, w = Math.min(1, Math.max(0, (st[o + 3] - 0.02) / 0.28)), size = up * (roof ? 1 - w * w * (3 - 2 * w) : 1);
      this.at[k] = m.x + wrap(t[i] - m.x) + t[i + 4]; this.at[k + 1] = H * t[i + 6] + t[i + 7] * up + t[i + 9] * size; this.at[k + 2] = m.y + wrap(t[i + 1] - m.y) + t[i + 5];
      if (size < 0.05) this.at[k + 1] = -9;
    }
    return this.at;
  }
  before(w: Word): number { return w.before(this.tops(), this.own); }
}

/** The crowd round the word on its square, as CROWD_VS puts it: everybody with both hands up, at the top of a jump. */
class Crowd {
  private men: number[] = []; private at: Float32Array; private own = new THREE.Matrix4(); private side: number; private front: number;
  constructor(private s: IsoCity) {
    let src = '';
    s.scene.traverse((o) => { const m = o as THREE.Mesh, g = m.geometry as THREE.BufferGeometry | undefined; if (g && g.attributes.iMan && !g.attributes.iWho) { this.men.push(...Array.from(g.attributes.iMan.array as ArrayLike<number>)); src = (m.material as THREE.ShaderMaterial).vertexShader; } });
    const m = /abs\(q\) \/ vec2\(\w+\.[xyzw] \+ ([\d.]+), \w+(?:\.w)? \* 0\.8 \+ ([\d.]+)\)/.exec(src);
    assert.ok(m && this.men.length > 2000, 'found the crowd'); this.side = Number(m![1]); this.front = Number(m![2]);
    this.at = new Float32Array(this.men.length / 4 * 3);
  }
  before(w: Word): number {
    const u = this.s.u, c = u.uSquare.value, D = u.uSquareD.value, b = u.uSquareB.value, a = this.men, here = u.uCrowd.value.x;
    if (c.w < 0.98) return 0; // (the word is still up in the air: nobody on the ground is before it)
    for (let i = 0, k = 0; i < a.length; i += 4, k += 3) {
      let x = a[i] * (c.z + 0.52), y = a[i + 1] * (D + 0.52);
      const m = Math.max(Math.abs(x) / (c.z + this.side), Math.abs(y) / (D * 0.8 + this.front)); if (m < 1) { x /= Math.max(m, 0.001); y /= Math.max(m, 0.001); }
      x = Math.max(-c.z - 0.52, Math.min(c.z + 0.52, x)); y = Math.max(-D - 0.52, Math.min(D + 0.52, y));
      this.at[k] = c.x + b.x * x - b.y * y; this.at[k + 1] = here > a[i + 2] * 0.94 ? 2.05 * a[i + 3] + 0.06 : -9; this.at[k + 2] = c.y + b.y * x + b.x * y;
    }
    return w.before(this.at, this.own);
  }
}

/** Plays the decks' track from beat `from` to `to`, the phrases counted `variant` further, come in over place `spot`: the most trees and the most people before the word. */
function beside(from: number, to: number, variant: number, spot: number): { trees: number; crowd: number } {
  const dice = Math.random; Math.random = function () { return spot; };
  const s = new IsoCity(); s.resize(1920, 1080); s.enter(); Math.random = dice;
  const rig = new Rig({}, ['Iso City']), deck = new Cdj(1), word = new Word(s), trees = new Trees(s), crowd = new Crowd(s), out = { trees: 0, crowd: 0 };
  (rig.director.cur.scene as unknown as { story: unknown }).story = s.story;
  deck.load(BASE, 0.05, ms(from), true); deck.onAir = deck.master = true; rig.cdjs.push(deck);
  rig.each = function () {
    if (!rig.lead) return;
    const f = rig.director.cur.frame as Frame & { audio: AudioFrame };
    s.update(Object.assign({}, f, { variant: f.variant + variant }));
    if (rig.frames % 6 === 0) { if (f.story.chapter !== 'build' && !(f.story.chapter === 'drop' && f.story.beatsIn < 1.5)) out.trees = Math.max(out.trees, trees.before(word)); /* (there the roof gardens go up before it with their towers) */ out.crowd = Math.max(out.crowd, crowd.before(word)); }
  };
  rig.run((to - from) * BEAT / 1000);
  return out;
}
for (const c of MAP.chapters) test('Iso City, on the decks: no tree and nobody of the crowd stands in the word ' + (c.fromBeat ? 'on the way into the ' : 'in the ') + c.chapter + ' at beat ' + Math.round(c.fromBeat) + ' of the track, nor in it', function () {
  const at = Math.round(c.fromBeat);
  for (let variant = 0; variant < 4; variant++) {
    const r = beside(Math.max(0, at - 9), at + 24, variant, [0.1, 0.3, 0.6, 0.9][variant]);
    assert.deepEqual(r, { trees: 0, crowd: 0 }, 'way ' + variant);
  }
});

/** How much of the word is seen, 0 to 1: of 45 places on it, how many no cloud, no roof and no wing stands before. */
class Sight {
  private word: THREE.Mesh; private clouds: ArrayLike<number>; private v = new THREE.Vector3();
  constructor(private s: IsoCity) {
    let word: THREE.Mesh | null = null, clouds: ArrayLike<number> | null = null;
    s.scene.traverse(function (o) {
      const m = o as THREE.Mesh, mat = m.material as THREE.ShaderMaterial | undefined, g = m.geometry as THREE.BufferGeometry | undefined;
      if (mat && mat.uniforms && /uniform float uPale/.test(mat.fragmentShader)) word = m;
      if (g && g.attributes.iCloud && !clouds) clouds = g.attributes.iCloud.array as ArrayLike<number>;
    });
    assert.ok(word && clouds, 'found the word and the clouds'); this.word = word!; this.clouds = clouds!;
  }
  see(): { seen: number; plane: number } {
    const s = this.s, u = s.u, t = u.uTile.value, R = u.uRight.value, U = u.uUp.value, F = u.uView.value, zoom = s.camera.top * 2, aspect = s.camera.right / s.camera.top, bank = u.uBank.value, flat = Math.hypot(F.x, F.z), v = this.v;
    // the clouds' middles in the picture (heights from the middle)
    const lumps: number[][] = [];
    if (Math.abs(bank.x) < 1.2) for (let i = 0; i < this.clouds.length; i += 4) { const z = this.clouds[i + 2]; lumps.push([(bank.x + this.clouds[i]) * aspect, bank.y + this.clouds[i + 1] + 0.2 * z, 0.92 * z, 0.36 * z]); }
    const m = u.uPlane.value.elements, px = ((m[12] - t.x) * R.x + (m[14] - t.y) * R.z) / zoom, py = ((m[12] - t.x) * U.x + m[13] * U.y + (m[14] - t.y) * U.z) / zoom, wing = 0.75 / zoom;
    // the roofs that could stand before it
    const at = u.uShip.value, roofs: number[][] = [];
    for (let i = 0; i < s.plan.buildings.length; i++) {
      const b = s.plan.buildings[i], x = wrap(b.x - at.x), z = wrap(b.z - at.z), h = s.state[i * 4];
      if (h > 0.05 && h > at.y - 0.5 && Math.abs(x) < 20 && Math.abs(z) < 20) roofs.push([x, z, h, b.r * 0.7]);
    }
    let seen = 0, plane = 0;
    for (let a = 0; a < 15; a++) for (let c = 0; c < 3; c++) {
      v.set((a / 7 - 1) * 4.8, (c - 1) * 0.8, 0.3).applyMatrix4(this.word.matrix);
      const x = ((v.x - t.x) * R.x + (v.z - t.y) * R.z) / zoom, y = ((v.x - t.x) * U.x + v.y * U.y + (v.z - t.y) * U.z) / zoom;
      const hit = Math.hypot(x - px, y - py) < wing; if (hit) plane++;
      if (hit || lumps.some(function (l) { return Math.pow((x - l[0]) / l[2], 2) + Math.pow((y - l[1]) / l[3], 2) < 1; })) continue;
      const gx = wrap(v.x - at.x), gz = wrap(v.z - at.z);
      if (roofs.some(function (q) { const dx = gx - q[0], dz = gz - q[1], behind = (dx * F.x + dz * F.z) / flat; return behind > 0 && behind * -F.y / flat < q[2] - v.y && Math.abs(dx * R.x + dz * R.z) < q[3]; })) continue;
      seen++;
    }
    return { seen: seen / 45, plane: plane / 45 };
  }
}
interface Seen { ch: string; b: number; beat: number; see: number; plane: number }
/** The word through the track from beat `from` to `to`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`. */
function through(a: TrackAnalysis, from: number, to: number, cue: [number, number] | null = null): Seen[] {
  const dice = Math.random; Math.random = function () { return 0.3; };
  const s = new IsoCity(), eye = new Sight(s), out: Seen[] = [];
  play(s, 'isocity', a, from, to, cue, function (at) { const e = eye.see(); out.push({ ch: at.story.chapter, b: at.story.beatsIn, beat: at.beat, see: e.seen, plane: e.plane }); });
  Math.random = dice;
  return out;
}
/** Where more than a letter and a half of it goes or comes in one frame (a drop is a cut). */
function jumps(run: Seen[]): string[] {
  const bad: string[] = [];
  for (let i = 1; i < run.length; i++) if (run[i].ch !== 'drop' && Math.abs(run[i].see - run[i - 1].see) > 0.25) bad.push(run[i].ch + ' ' + run[i].b.toFixed(2) + ': ' + run[i - 1].see.toFixed(2) + ' to ' + run[i].see.toFixed(2));
  return bad;
}
/** What was seen after the cue. */
function after(run: Seen[]): Seen[] { return run.slice(run.findIndex(function (x, i) { return i > 0 && Math.abs(x.beat - run[i - 1].beat) > 2; })); }
/** From beat a to beat b of the track: the least and the most of it that was seen. */
function range(run: Seen[], a: number, b: number): [number, number] {
  const v = run.filter(function (x) { return x.beat >= a && x.beat < b; }).map(function (x) { return x.see; });
  assert.ok(v.length > 10, 'seen between ' + a + ' and ' + b);
  return [Math.min.apply(null, v), Math.max.apply(null, v)];
}
const A = track('a long one', [['intro', 32], ['groove', 64], ['breakdown', 32], ['build', 32], ['drop', 128], ['outro', 64]]);
const CH = chapters(A), first = function (ch: string): { from: number; to: number } { return CH.filter(function (c) { return c.ch === ch; })[0]; };
const G = first('groove'), B = first('breakdown'), U = first('build'), D = first('drop'), P = first('peak'), O = first('outro');

test('Iso City, on the decks: the track of these tests has the chapters they name', function () {
  assert.deepEqual(CH.map(function (c) { return c.ch + ' ' + (c.to - c.from); }), ['intro 32', 'groove 64', 'breakdown 32', 'build 32', 'drop 16', 'peak 112', 'outro 64']);
});
for (const [what, c, from] of [['groove', G, 16], ['peak', P, 64], ['outro', O, 24]] as Array<[string, { from: number; to: number }, number]>) test('Iso City, on the decks: in the ' + what + ' a bank of clouds drifts over the word, and on', function () {
  const run = through(A, c.from + from - 6, Math.min(c.to - 1, c.from + from + 34));
  assert.ok(range(run, c.from + from + 12, c.from + from + 20)[0] < 0.12, 'behind them: ' + range(run, c.from + from + 12, c.from + from + 20));
  assert.ok(run.filter(function (x) { return x.beat > c.from + from + 30; }).every(function (x) { return x.see + x.plane > 0.95; }), 'and out again');
  assert.deepEqual(jumps(run), []);
});
test('Iso City, on the decks: the towers of a build climb before the word, and the drop throws it up over them', function () {
  const run = through(A, U.from - 2, D.from + 6);
  assert.ok(range(run, U.from, U.from + 9)[0] > 0.8, 'clear as it begins: ' + range(run, U.from, U.from + 9));
  assert.ok(range(run, U.to - 4, U.to - 0.2)[1] < 0.15, 'behind them before the drop: ' + range(run, U.to - 4, U.to - 0.2));
  assert.ok(range(run, D.from + 0.5, D.from + 5)[0] > 0.95, 'whole in the drop: ' + range(run, D.from + 0.5, D.from + 5));
  assert.deepEqual(jumps(run), []);
});
test('Iso City, on the decks: the word is there for most of the track', function () {
  const run = [through(A, 0, B.from), through(A, B.from, P.from), through(A, P.from, A.beats.length - 2)].reduce(function (a, b) { return a.concat(b); });
  const there = run.filter(function (x) { return x.see > 0.5; }).length / run.length, gone = run.filter(function (x) { return x.see < 0.2; }).length / run.length, plane = run.filter(function (x) { return x.plane > 0; }).length / run.length;
  assert.ok(there > 0.75 && gone > 0.03 && gone < 0.25 && plane > 0.01, (100 * there).toFixed(0) + '% there, ' + (100 * gone).toFixed(0) + '% gone, the plane before it ' + (100 * plane).toFixed(0) + '%');
});
const CUES: Array<[string, number, number]> = [
  ['from under the clouds back to the groove\'s first beat', G.from + 32, G.from], ['from under the clouds onto the breakdown', G.from + 30, B.from], ['from under the clouds onto the drop', P.from + 80, D.from],
  ['from behind the towers back into the groove', U.from + 27, G.from], ['from behind the towers back to the build\'s first beat', U.from + 27, U.from], ['from the groove into the middle of a build', G.from + 10, U.from + 24],
];
for (const [what, at, to] of CUES) test('Iso City, on the decks: a cue ' + what + ': the word neither goes nor comes in one frame', function () {
  const run = through(A, at - 6, to + 14, [at, to]);
  assert.deepEqual(jumps(run), []);
  if (to !== U.from + 24) assert.ok(range(after(run), to + 8, to + 13)[0] > 0.7, 'and it is there again within two bars: ' + range(after(run), to + 8, to + 13));
});
// ONE cue from inside a long chapter back to its first beat: what comes round in it comes on the track's own beat again
for (const [what, c, at, from] of [['groove', G, 45, 16], ['peak', P, 101, 64]] as Array<[string, { from: number; to: number }, number, number]>) test('Iso City, on the decks: after a cue back to the ' + what + '\'s first beat the clouds come on the beats the track says', function () {
  const run = through(A, c.from + at - 6, c.from + from + 32, [c.from + at, c.from]), now = after(run);
  assert.deepEqual(jumps(run), []);
  assert.ok(range(now, c.from + from + 12, c.from + from + 20)[0] < 0.12, 'behind them: ' + range(now, c.from + from + 12, c.from + from + 20));
  assert.ok(now.filter(function (x) { return x.beat > c.from + 6 && x.beat < c.from + from + 4; }).every(function (x) { return x.see + x.plane > 0.95; }), 'and not before');
});
/** The beats of a chapter on which the plane is before the word, the first and the last. */
const crossing = function (run: Seen[], from: number): [number, number] { const b = run.filter(function (x) { return x.plane > 0.02; }).map(function (x) { return x.beat - from; }); return [Math.min.apply(null, b), Math.max.apply(null, b)]; };
for (const [what, at] of [['as the track plays', 0], ['after a cue from its beat 29 back to its first', 29], ['after a cue from its beat 77 back to its first', 77]] as Array<[string, number]>) test('Iso City, on the decks: in the peak the plane crosses the word on the beats the track says, ' + what, function () {
  const run = at ? after(through(A, P.from + at - 4, P.from + 62, [P.from + at, P.from])) : through(A, P.from, P.from + 62), on = crossing(run, P.from);
  assert.ok(on[0] > 42 && on[0] < 48 && on[1] > 48 && on[1] < 54, 'before the word from beat ' + on[0].toFixed(1) + ' to ' + on[1].toFixed(1) + ' of the peak');
});
// A length that is lost or found in the middle (the decks fall silent, or come on), and a chapter nobody knows the end of
test('Iso City: whether the clouds come is settled as they set out, and a length lost or found in the middle switches nothing', function () {
  const told = function (from: number, to: number, len: (b: number) => number | null): Seen[] {
    const dice = Math.random; Math.random = function () { return 0.3; };
    const s = new IsoCity(), eye = new Sight(s), out: Seen[] = [];
    tell(s, 'groove', from, to, 0, len, function (b) { const e = eye.see(); out.push({ ch: 'groove', b, beat: b, see: e.seen, plane: e.plane }); });
    Math.random = dice; return out;
  };
  for (const at of [20, 31, 40]) {
    const under = told(8, 56, function (b) { return b < at ? null : 44; }), late = told(8, 56, function (b) { return b < at ? 44 : null; });
    assert.deepEqual(jumps(under), [], 'found at beat ' + at); assert.deepEqual(jumps(late), [], 'lost at beat ' + at);
    assert.ok(late.every(function (x) { return x.see + x.plane > 0.95; }), 'no cloud sets out late');
  }
  const long = told(0, 150, function () { return null; }); // the microphone's groove, long past every line
  assert.deepEqual(jumps(long), []); assert.ok(range(long, 28, 36)[0] < 0.12 && range(long, 124, 132)[0] < 0.12, 'and they come round');
});
test('Iso City, on the decks: one hot cue of eight beats back among the clouds, or while the towers climb: nothing switches', function () {
  for (const [at, to] of [[G.from + 32, G.from + 24], [G.from + 20, G.from + 12], [P.from + 80, P.from + 72], [U.from + 26, U.from + 18]]) assert.deepEqual(jumps(through(A, at - 6, at + 10, [at, to])), [], 'from beat ' + at + ' to ' + to);
});
test('Iso City: the clouds go with the city: up on their threads and out of the picture as it sinks, and down again', function () {
  const s = new IsoCity(), at: number[] = []; let n = 0;
  play(s, 'isocity', A, G.from + 24, G.from + 34, null, function () { n++; at.push(s.u.uBank.value.y); });
  assert.ok(n > 100 && Math.abs(s.u.uBank.value.x) < 0.4, 'they hang in the picture: ' + s.u.uBank.value.x);
  const f = { audio: { time: 99, dt: 1 / 60, bpm: 138, beatPos: 90, beatPhase: 0, beatIndex: 90, barPhase: 0.5, beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0 }, t: 99, beats: 90, travel: 90, dt: 1 / 60, variant: 1,
    colors: { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0, 0.5, 1), c: new THREE.Color(0, 0, 1) }, moment: 'phrase', own: true, moveBeats: 6, exit: 0, arrive: 1, story: { chapter: 'groove', p: 0.5, beatsIn: 34, beatsLeft: 30, toDrop: null, drops: 0, vocal: 0, source: 'decks', entered: false, from: 'intro' } };
  let last = at[at.length - 1];
  for (let i = 0; i <= 150; i++) { s.update(Object.assign({}, f, { exit: i / 150 }) as unknown as Frame); const y = s.u.uBank.value.y; assert.ok(y - last > -0.02 && y - last < 0.03, 'up and never in a jump: ' + (y - last)); last = y; }
  assert.ok(last > 1.2, 'out over the top edge: ' + last);
});
test('Iso City: a bank of clouds sets out only where it is out of the picture before the chapter ends', function () {
  for (const ch of ['intro', 'groove', 'breakdown', 'build', 'drop', 'peak', 'outro'] as const) for (let len = 8; len <= 300; len += 4) for (let b = 0; b <= len; b += 0.5) {
    const x = bankFor({ chapter: ch, beatsIn: b, beatsLeft: len - b });
    assert.ok(x === -1 || (x >= 0 && x <= 1 && (ch === 'groove' || ch === 'peak' || ch === 'outro')), ch);
    if (x >= 0) assert.ok(len - b >= 32 - 32 * x - 1e-9, ch + ' of ' + len + ' beats, at ' + b);
  }
  assert.ok(bankFor({ chapter: 'groove', beatsIn: 32, beatsLeft: null }) === 0.5, 'nor does the microphone keep them away');
});
