// Iso City on the decks (cdj.ts: a player's packets, Decks, the Director): whatever stands, drives, floats, flies or dances in
// the city stays where it is from one frame to the next, while a track plays through every change of chapter, and after ONE hot
// cue: from inside a peak back onto its first beat, onto a drop's first beat, from the one breakdown into the other, and so on.
// Nothing leaps (15 pixels a frame over the ground, the camera's own way left out; the plane, the clouds and their shadows, which fly
// with the picture, 30 in it), nothing is gone and nothing is there in one frame. Where a body is, is worked out here as its shader does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';
import { CITY, IsoCity, SHADE_SIZE } from '../src/visualizer/scenes/iso-city';
import { BASE, BEAT, Cdj, MAP, ms, Rig } from './cdj';

const TAU = 2 * Math.PI, W = 1920, H = 1080;
const fract = function (x: number): number { return x - Math.floor(x); }, wrap = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); };
const smooth = function (a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const list = function (g: THREE.BufferGeometry, name: string): ArrayLike<number> { return g.attributes[name].array as ArrayLike<number>; };

/** Every body in the city, one after another, always in the same order: where it is on the screen (pixels from the middle) and how much of its full size it has. */
class Bodies {
  names: string[] = [];
  x: Float32Array; y: Float32Array; size: Float32Array; ground: Float32Array;
  private meshes: Array<{ kind: 'car' | 'run' | 'tree' | 'crowd' | 'cloud'; g: THREE.BufferGeometry }> = [];
  private n = 0; private naming = true;
  /** The first so many of them fly with the picture. */
  flown = 1;
  private there: (seed: number, w: number) => number; private come: (s: number, x: number) => number;
  constructor(private s: IsoCity) {
    const people: string[] = [];
    s.scene.traverse((o) => {
      const m = o as THREE.Mesh, g = m.geometry as THREE.BufferGeometry | undefined, mat = m.material as THREE.ShaderMaterial | undefined;
      if (!g || !mat) return;
      if (mat.uniforms.uToy && g.attributes.iCar) this.meshes.push({ kind: 'car', g });
      if (mat.uniforms.uToy && g.attributes.iRun) this.meshes.push({ kind: 'run', g });
      if (g.attributes.iPut) this.meshes.push({ kind: 'tree', g });
      if (g.attributes.iCloud && !/#define FLUFF/.test(mat.fragmentShader)) this.meshes.push({ kind: 'cloud', g });
      if (g.attributes.iMan && !g.attributes.iWho) this.meshes.push({ kind: 'crowd', g });
      if (g.attributes.iMan) people.push(mat.vertexShader.replace(/\/\/[^\n]*/g, ''));
    });
    // how a dancer comes, and one of the crowd: the shaders' own lines
    const js = function (src: string, re: RegExp, args: string): Function {
      const m = re.exec(src); assert.ok(m, 'found the line: ' + re);
      const body = m!.slice(1).map(function (x) { return x || ''; });
      return Function('smoothstep', args, body[0].replace(/float (\w+) = /, 'const $1 = ').replace(/iWho\.x/g, 'seed').replace(/st\.w/g, 'w').replace(/uCrowd\.x/g, 'x') + ' return ' + body[1].replace(/iWho\.x/g, 'seed').replace(/st\.w/g, 'w').replace(/uCrowd\.x/g, 'x') + ';').bind(null, smooth);
    };
    const roofs = people.find(function (v) { return v.includes('attribute vec2 iWho'); })!, square = people.find(function (v) { return !v.includes('attribute vec2 iWho'); })!;
    this.there = js(roofs, /(float t = [^;]+;)?\s*float k = ([^;]+);/, 'seed,w') as (seed: number, w: number) => number;
    this.come = js(square, /()k = (smoothstep\([^;]+uCrowd\.x\));/, 's,x') as (s: number, x: number) => number;
    this.x = new Float32Array(20000); this.y = new Float32Array(20000); this.size = new Float32Array(20000); this.ground = new Float32Array(60000);
  }
  private put(name: string, wx: number, wy: number, wz: number, size: number): void {
    const u = this.s.u, t = u.uTile.value, R = u.uRight.value, U = u.uUp.value, k = H / (this.s.camera.top * 2), i = this.n++, dx = wx - t.x, dz = wz - t.y;
    if (this.naming) this.names.push(name);
    this.x[i] = (dx * R.x + dz * R.z) * k; this.y[i] = (dx * U.x + wy * U.y + dz * U.z) * k; this.size[i] = size;
    this.ground[i * 3] = wx; this.ground[i * 3 + 1] = wy; this.ground[i * 3 + 2] = wz;
  }
  /** How far a body went, in pixels: where it was a frame ago and where it is now, both seen by the camera of now. */
  step(i: number, was: Float32Array): number {
    const g = this.ground, u = this.s.u, R = u.uRight.value, U = u.uUp.value, k = H / (this.s.camera.top * 2), dx = wrap(g[i * 3] - was[i * 3]), dy = g[i * 3 + 1] - was[i * 3 + 1], dz = wrap(g[i * 3 + 2] - was[i * 3 + 2]);
    return Math.hypot(dx * R.x + dz * R.z, dx * U.x + dy * U.y + dz * U.z) * k;
  }
  /** Where they all are now. */
  look(): void {
    const s = this.s, u = s.u, t = u.uTile.value, st = s.state, sq = u.uSquare.value, qb = u.uSquareB.value, q = s.plan;
    const near = function (x: number, z: number): [number, number] { return [t.x + wrap(x - t.x), t.y + wrap(z - t.y)]; };
    const off = function (x: number, z: number): number { // offSquare()
      const dx = x - sq.x, dz = z - sq.y, a = Math.abs(dx * qb.x + dz * qb.y) - sq.z - 0.7, b = Math.abs(-dx * qb.y + dz * qb.x) - u.uSquareD.value - 0.7;
      return Math.max(smooth(0, 0.5, Math.max(a, b)), 1 - sq.w);
    };
    const round = u.uClock.value, at = u.uCrowdAt.value;
    this.n = 0;
    const m = u.uPlane.value.elements;
    this.put('the plane', m[12], m[13], m[14], 1);
    for (const { kind, g } of this.meshes) if (kind === 'cloud') { // (they fly with the picture, as the plane does)
      const a = list(g, 'iCloud'), b = u.uBank.value, i0 = this.n;
      for (let i = 0; i < a.length; i += 4) { this.put('a cloud', 0, 0, 0, Math.abs(b.x) > 1.2 ? 0 : 1); this.x[i0 + i / 4] = (b.x + a[i]) * W; this.y[i0 + i / 4] = (b.y + a[i + 1]) * H; }
      // and the shadows they throw on the city: they fall beside their clouds, some in the picture while these are still out of it
      const e = Math.max(0, Math.min(1, (1.2 - Math.abs(b.x)) / 0.25)), grown = Math.abs(b.x) > 1.2 ? 0 : e * e * (3 - 2 * e), F = u.uView.value, sun = u.uSunDir.value, U = u.uUp.value, R = u.uRight.value;
      for (let i = 0; i < a.length; i += 4) {
        const across = (b.x + a[i]) * b.z * b.w, up = (b.y + a[i + 1]) * b.z, c = [t.x + R.x * across + U.x * up, U.y * up, t.y + R.z * across + U.z * up], high = 0.42 * u.uBankH.value, k = (high - c[1]) / F.y, d = high / Math.max(sun.y, 0.05);
        this.put('the shadow of a cloud', c[0] + F.x * k - sun.x * d, 0, c[2] + F.z * k - sun.z * d, grown);
      }
      this.flown = this.n;
    }
    for (const { kind, g } of this.meshes) {
      if (kind === 'cloud') continue;
      if (kind === 'car') {
        const a = list(g, 'iCar');
        for (let i = 0; i < a.length; i += 4) {
          const z = fract(a[i + 3] * 3) < 0.5, d = fract(a[i + 3] * 7) < 0.5 ? 1 : -1, l = a[i + 1] + d * u.uDrive.value * a[i + 2], p = z ? near(a[i] + d * 0.17, l) : near(l, a[i] - d * 0.17);
          this.put('a car', p[0], 0, p[1], (1 - u.uShade.value) * off(p[0], p[1]));
        }
      } else if (kind === 'run') {
        const a = list(g, 'iRun'), r = u.uRun.value;
        for (let i = 0; i < a.length; i += 4) {
          const boat = a[i] > 1.5, d = fract(a[i + 3] * 7) < 0.5 ? 1 : -1, l = a[i + 1] + d * ((boat ? r.y : r.x) - a[i + 2]);
          const p = a[i] < 0.5 ? near(25, l) : boat ? near(40 + d * 0.19, l) : near(l, 45);
          this.put(boat ? 'a boat' : 'a train', p[0], boat ? 0 : 0.94, p[1], (boat ? 1 - u.uShade.value : r.z) * off(p[0], p[1]));
        }
      } else if (kind === 'tree') {
        const a = (g.attributes.iPut as THREE.InterleavedBufferAttribute).data.array as Float32Array;
        for (let i = 0; i < a.length; i += 10) {
          const o = (Math.round(a[i + 3] * 32 - 0.5) * 64 + Math.round(a[i + 2] * 64 - 0.5)) * 4, h = Math.max(st[o], 0), roof = a[i + 6] + a[i + 7] > 0, p = near(a[i], a[i + 1]);
          this.put(roof ? 'a tree on a roof' : 'a tree', p[0] + a[i + 4], roof ? 0 : 0, p[1] + a[i + 5], Math.min(1, h * 2.5) * (roof ? 1 - smooth(0.02, 0.3, st[o + 3]) : 1));
        }
      } else {
        const a = list(g, 'iMan');
        for (let i = 0; i < a.length; i += 4) {
          const hb = [at.z + 0.52, at.w + 0.52], c = [a[i] * hb[0], a[i + 1] * hb[1]], far = Math.max(Math.abs(c[0]) / (at.z + 0.3), Math.abs(c[1]) / (at.w * 0.8 + 0.5)), k = far < 1 ? 1 / Math.max(far, 0.001) : 1;
          const x = Math.max(-hb[0], Math.min(hb[0], c[0] * k)), y = Math.max(-hb[1], Math.min(hb[1], c[1] * k));
          this.put('one of the crowd', at.x + qb.x * x - qb.y * y, 0, at.y + qb.y * x + qb.x * y, this.come(a[i + 2], u.uCrowd.value.x) * u.uCrowd.value.w);
        }
      }
    }
    for (const f of s.floors) {
      const b = q.buildings[f.r.b], p = near(b.x, b.z), w = st[f.r.b * 4 + 3];                          // (their roof bounces on the beat: they are seen from it)
      s.dancers.forEach((men, k) => { for (let i = f.from[k]; i < f.to[k]; i += 10) this.put('a dancer', p[0] + men[i + 4], 0, p[1] + men[i + 5], this.there(men[i + 8], w)); });
    }
    for (let o = 0; o < q.boxes.lot.length; o += 4) { // the big wheels' cabins, the cranes' jibs
      const kind = q.boxes.sty[o], cabin = kind === 10 && q.boxes.sty[o + 3] === 1;
      if (!cabin && !(kind === 9 && q.boxes.sty[o + 3] > 0.5)) continue;
      const p = near(q.boxes.lot[o], q.boxes.lot[o + 1]);
      if (cabin) { const a = (q.boxes.box[o] + round / 32) * TAU; this.put('a cabin of the wheel', p[0] + Math.cos(a) * q.boxes.box[o + 1], Math.sin(a) * q.boxes.box[o + 1], p[1], 1); continue; }
      const y = q.boxes.sty[o + 1], a = y * TAU + Math.sin(round * TAU / 32 + y * 40) * 1.3;
      this.put('a crane', p[0] + q.boxes.box[o] + Math.cos(a) * 0.7, 0, p[1] + q.boxes.box[o + 1] + Math.sin(a) * 0.7, 1);
    }
    this.naming = false;
  }
  count(): number { return this.n; }
}

/** The page plays the made-up track from beat `from` to `to`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`. What went wrong, and how much was seen. */
function watch(from: number, to: number, cue: [number, number] | null): { wrong: string[]; seen: number; far: number; clouds: number } {
  const dice = Math.random; Math.random = function () { return 0.3; };
  const s = new IsoCity(); s.resize(W, H); s.enter(); Math.random = dice;
  const rig = new Rig({}, ['Iso City']), deck = new Cdj(1), b = new Bodies(s), wrong: { [what: string]: number } = {};
  (rig.director.cur.scene as unknown as { story: unknown }).story = s.story;
  deck.load(BASE, 0.05, ms(from), true); deck.onAir = deck.master = true; rig.cdjs.push(deck);
  let was: { x: Float32Array; y: Float32Array; size: Float32Array; ground: Float32Array } | null = null, cued = cue === null, seen = 0, far = 0, clouds = 0;
  rig.each = function () {
    if (!rig.lead) return;
    const f = rig.director.cur.frame as Frame & { audio: AudioFrame }, beat = (deck.ms - BASE.beats[0].ms) / BEAT;
    s.update(f); b.look();
    const n = b.count(), ch = f.story.chapter + ' ' + f.story.beatsIn.toFixed(1);
    if (was) for (let i = 0; i < n; i++) {
      const inside = Math.abs(was.x[i]) < W / 2 && Math.abs(was.y[i]) < H / 2 || Math.abs(b.x[i]) < W / 2 && Math.abs(b.y[i]) < H / 2;
      if (!inside) continue;
      const a = was.size[i], z = b.size[i];
      if (Math.max(a, z) < 0.05) continue;
      seen++; if (b.names[i] === 'a cloud' && b.x[i] !== was.x[i]) clouds++;
      const px = Math.min(a, z) < 0.1 ? 0 : i < b.flown ? Math.hypot(b.x[i] - was.x[i], b.y[i] - was.y[i]) : b.step(i, was.ground), most = i < b.flown ? 30 : 15; // (the plane, the clouds and their shadows fly with the picture, all else over the ground)
      far = Math.max(far, px);
      const how = px > most ? 'leaps' : a > 0.4 && z < 0.05 ? 'is gone in one frame' : a < 0.05 && z > 0.4 ? 'is there in one frame' : '';
      if (how) { const k = b.names[i] + ' ' + how + ' (' + ch.split(' ')[0] + ', beat ' + ch.split(' ')[1] + (px > most ? ', ' + px.toFixed(0) + ' pixels' : '') + ')', key = Object.keys(wrong).find(function (w) { return w.startsWith(b.names[i] + ' ' + how); }) || k; wrong[key] = (wrong[key] || 0) + 1; }
    }
    if (!was) was = { x: new Float32Array(b.x.length), y: new Float32Array(b.x.length), size: new Float32Array(b.x.length), ground: new Float32Array(b.ground.length) };
    was.x.set(b.x); was.y.set(b.y); was.size.set(b.size); was.ground.set(b.ground);
    if (!cued && beat >= cue![0]) { deck.ms = ms(cue![1]); cued = true; }
  };
  rig.run((cue ? cue[0] - from + to - cue[1] : to - from) * BEAT / 1000);
  assert.ok(cued, 'the cue was hit');
  return { wrong: Object.keys(wrong).map(function (k) { return k + (wrong[k] > 1 ? ', ' + wrong[k] + ' times' : ''); }), seen, far, clouds };
}
const CH = MAP.chapters, first = function (name: string, n = 0): { from: number; to: number } { const c = CH.filter(function (q) { return q.chapter === name; })[n], next = CH[CH.indexOf(c) + 1]; return { from: Math.round(c.fromBeat), to: Math.round(next ? next.fromBeat : c.fromBeat + 32) }; };

for (const c of CH.slice(1)) test('Iso City, on the decks: into the ' + c.chapter + ' at beat ' + Math.round(c.fromBeat) + ' of the track, no body in the picture leaps, goes or comes in one frame', function () {
  const r = watch(Math.max(0, Math.round(c.fromBeat) - 8), Math.round(c.fromBeat) + 14, null);
  assert.ok(r.seen > 20000, 'bodies were seen: ' + r.seen);
  assert.deepEqual(r.wrong, []);
});

const GROOVE = first('groove');
test('Iso City, on the decks: a bank of clouds goes over the city with its shadows, and none of them leaps, goes or comes in one frame', function () {
  const s = new IsoCity(); let shade = '';
  s.passScenes().forEach(function (o) { o.traverse(function (m) { const mat = (m as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (mat && /#define SHADE/.test(mat.vertexShader)) shade = mat.vertexShader; }); });
  assert.ok(SHADE_SIZE === 'sdown(0.95, 1.2, abs(uBank.x))' && shade.includes('#define COTTON_SIZE ' + SHADE_SIZE) && /iCloud\.z \* uBank\.z \* COTTON_SIZE/.test(shade), 'the shadows grow as this test has it');
  const r = watch(GROOVE.from + 12, GROOVE.from + 52, null);
  assert.ok(r.clouds > 3000, 'clouds were seen to move: ' + r.clouds);
  assert.deepEqual(r.wrong, []);
});
for (const [what, to] of [['the breakdown', first('breakdown').from], ['the groove\'s first beat', GROOVE.from]] as Array<[string, number]>) test('Iso City, on the decks: a cue from among the clouds onto ' + what + ': they drift on and out, and none leaps, goes or comes in one frame', function () {
  const r = watch(GROOVE.from + 14, to + 10, [GROOVE.from + 31, to]);
  assert.ok(r.clouds > 1500, 'clouds were seen to move: ' + r.clouds);
  assert.deepEqual(r.wrong, []);
});

const PEAK = first('peak'), DROP = first('drop'), B1 = first('breakdown'), B2 = first('breakdown', 1), P2 = first('peak', 1), D2 = first('drop', 1), IN = first('intro');
const CUES: Array<[string, number, number]> = [
  ['from inside a peak back onto its first beat', PEAK.from + 22, PEAK.from], ['from inside a peak onto the drop before it', PEAK.from + 22, DROP.from], ['from inside the last peak onto its drop', P2.from + 21, D2.from],
  ['from inside a peak onto the next drop', PEAK.from + 19, D2.from], ['from the first breakdown into the second', B1.from + 20, B2.from], ['from the second breakdown into the first', B2.from + 20, B1.from],
  ['from a breakdown onto a drop', B1.from + 21, DROP.from], ['from a breakdown onto a peak', B2.from + 21, PEAK.from], ['from a drop back into the breakdown', DROP.from + 9, B1.from], ['from a peak back to the first beat of the track', PEAK.from + 21, IN.from],
];
for (const [what, at, to] of CUES) test('Iso City, on the decks: a cue ' + what + ': no body in the picture leaps, goes or comes in one frame', function () {
  const r = watch(at - 14, to + 12, [at, to]);
  assert.ok(r.seen > 20000, 'bodies were seen: ' + r.seen);
  assert.deepEqual(r.wrong, []);
});
