// Iso City on the decks (cdj.ts): nothing that was put into the city stands before the word, in any chapter and in every change
// from one chapter into the next, where the word itself is on its way (it lands on its square, it goes up again, it grows).
// A body stands before the word when a line from it, straight on the way the camera looks, meets the word's box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';
import { CITY, IsoCity } from '../src/visualizer/scenes/iso-city';
import { Packed } from '../src/visualizer/stock';
import { BASE, BEAT, Cdj, MAP, ms, Rig } from './cdj';

const raw = zlib.gunzipSync(fs.readFileSync('live/iso-city/toys.bin.gz')), PLANE = new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer).places('plane.p');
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

/** Plays the decks' track from beat `from` to `to`, the phrases counted `variant` further (`held`: always that one) and the beat `later`, come in over place `spot`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`: for how long the plane is before the word, how much of it at most, and the most trees. */
function through(from: number, to: number, variant: number, later: number, spot: number, held = false, cue: [number, number] | null = null): { sec: number; most: number; when: string; trees: number; crowd: number; seen: number } {
  const dice = Math.random; Math.random = function () { return spot; };
  const s = new IsoCity(); s.resize(1920, 1080); s.enter(); Math.random = dice;
  const rig = new Rig({}, ['Iso City']), deck = new Cdj(1), word = new Word(s), trees = new Trees(s), crowd = new Crowd(s), out = { sec: 0, most: 0, when: '', trees: 0, crowd: 0, seen: 0 };
  (rig.director.cur.scene as unknown as { story: unknown }).story = s.story;
  deck.load(BASE, 0.05, ms(from), true); deck.onAir = deck.master = true; rig.cdjs.push(deck);
  const p = new THREE.Vector3();
  let cued = !cue;
  rig.each = function () {
    if (!rig.lead) return;
    if (!cued && (deck.ms - BASE.beats[0].ms) / BEAT >= cue![0]) { deck.ms = ms(cue![1]); cued = true; }
    const f = rig.director.cur.frame as Frame & { audio: AudioFrame }, a = f.audio;
    s.update(Object.assign({}, f, { variant: held ? variant : f.variant + variant, audio: Object.assign({}, a, { beatPos: a.beatPos + later }) }));
    const n = word.before(PLANE, s.u.uPlane.value);
    p.set(0, 0, 0).applyMatrix4(s.u.uPlane.value).project(s.camera); if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1) out.seen++;
    if (n) out.sec += 0.017;
    if (n > out.most) { out.most = n; out.when = f.story.chapter + ' ' + f.story.beatsIn.toFixed(1); }
    if (rig.frames % 6 === 0) { out.trees = Math.max(out.trees, trees.before(word)); out.crowd = Math.max(out.crowd, crowd.before(word)); }
  };
  rig.run((cue ? cue[0] - from + to - cue[1] : to - from) * BEAT / 1000);
  assert.ok(cued, 'the cue was hit');
  return out;
}

test('Iso City, on the decks: the plane is not before the letters as they land out of a groove (beat 88 of the track on, the second of the camera\'s ways)', function () {
  const wrong: string[] = [];
  for (const spot of [0.1, 0.3, 0.6, 0.9]) {
    const r = through(88, 124, 1, 0, spot, true);
    assert.ok(r.seen > 60, 'the plane was in the picture: ' + r.seen);
    if (r.sec) wrong.push('come in at ' + spot + ': before the word for ' + r.sec.toFixed(2) + ' s, at most ' + r.most + ' of its ' + PLANE.length / 3 + ' points, ' + r.when);
  }
  assert.deepEqual(wrong, []);
});

const LATER = [0, 7, 13, 20, 26];
for (const c of MAP.chapters) test('Iso City, on the decks: nothing stands before the word ' + (c.fromBeat ? 'on the way into the ' : 'in the ') + c.chapter + ' at beat ' + Math.round(c.fromBeat) + ' of the track, nor in it', function () {
  const wrong: string[] = [], at = Math.round(c.fromBeat);
  let trees = 0, crowd = 0, seen = 0;
  for (let variant = 0; variant < 4; variant++) LATER.forEach(function (later, k) { // (whichever way the camera takes, wherever the plane is on its round, wherever the show came in)
    const r = through(Math.max(0, at - 9), at + 24, variant, later, [0.1, 0.3, 0.6, 0.9][(variant + k) % 4]);
    seen += r.seen; trees = Math.max(trees, r.trees); crowd = Math.max(crowd, r.crowd);
    if (r.sec > 0) wrong.push('way ' + variant + ', the plane ' + later + ' beats on: ' + r.sec.toFixed(2) + ' s, at most ' + r.most + ' points, ' + r.when);
  });
  assert.ok(seen > 0 || c.chapter === 'intro', 'the plane was in the picture');
  assert.deepEqual(wrong, []);
  assert.equal(trees, 0, 'trees before the word: ' + trees);
  assert.equal(crowd, 0, 'people of the crowd before the word: ' + crowd);
});

const START = function (name: string, n = 0): number { return Math.round(MAP.chapters.filter(function (q) { return q.chapter === name; })[n].fromBeat); };
const CUES: Array<[string, number, number]> = [
  ['from inside a peak back onto its first beat', START('peak') + 22, START('peak')], ['from inside a peak onto the drop before it', START('peak') + 22, START('drop')], ['from inside a peak onto the next drop', START('peak') + 19, START('drop', 1)],
  ['from the first breakdown into the second', START('breakdown') + 20, START('breakdown', 1)], ['from the second breakdown into the first', START('breakdown', 1) + 20, START('breakdown')], ['from a breakdown onto a drop', START('breakdown') + 21, START('drop')],
  ['from a breakdown onto a peak', START('breakdown', 1) + 21, START('peak')], ['from a drop back into the breakdown', START('drop') + 9, START('breakdown')], ['from a peak into a breakdown', START('peak') + 21, START('breakdown')],
];
for (const [what, at, to] of CUES) test('Iso City, on the decks: a cue ' + what + ', and the plane is not before the word', function () {
  const wrong: string[] = [];
  for (let variant = 0; variant < 4; variant++) for (const later of [0, 13, 20]) {
    const r = through(at - 12, to + 14, variant, later, [0.1, 0.3, 0.6, 0.9][(variant + later) % 4], false, [at, to]);
    if (r.sec > 0) wrong.push('way ' + variant + ', the plane ' + later + ' beats on: ' + r.sec.toFixed(2) + ' s, at most ' + r.most + ' points, ' + r.when);
  }
  assert.deepEqual(wrong, []);
});
