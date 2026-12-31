// What the tests of Rain Window share: made-up tracks and what the decks tell of them (or the ear), a player that shows the
// scene a track frame by frame without a GPU, and a made-up synth. Every track here is made up.
import * as fs from 'node:fs';
import * as THREE from 'three';
import { AT_REST, Frame } from '../src/visualizer/scene';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Look, RainWindow, Water } from '../src/visualizer/scenes/rain-window';
import { WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';
import { CUPS } from '../src/visualizer/scenes/rain-window/indoors';
import { Stock } from '../src/visualizer/scenes/rain-window/stock';

export type U = { [name: string]: { value: unknown } };
export interface Inside { w: U; glass: U; look: Look; water: Water; at: THREE.Vector3; struck: number; broke: number; shards: THREE.Mesh; uCloudWord: { value: THREE.Vector4 }; uBroke: { value: number }; best: number; clock: number }
export interface Parts { glass: Pick<Inside, 'water' | 'shards' | 'uBroke'> & { uniforms: U }; sky: Pick<Inside, 'uCloudWord'>; stock: Stock }
/** The scene's own fields, and those of its parts that the tests look at. */
export const inside = function (s: RainWindow): Inside {
  const p = s as unknown as Parts;
  return Object.assign(Object.create(s), { glass: p.glass.uniforms, water: p.glass.water, shards: p.glass.shards, uBroke: p.glass.uBroke, uCloudWord: p.sky.uCloudWord }) as Inside;
};
export const v4 = function (s: RainWindow, k: string): THREE.Vector4 { return inside(s).w[k].value as THREE.Vector4; };
const COLORS = { a: new THREE.Color('#eaf7ff'), b: new THREE.Color('#3fb6ff'), c: new THREE.Color('#1b2dff') };
export const DT = 1 / 60;

/** A story as the decks tell it (or, with `mic`, as the microphone does). */
export function told(chapter: Chapter, into: number, length: number, drops: number, o: { dropAhead?: number | null; mic?: boolean; vocal?: number } = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, p: Math.min(1, into / length), beatsIn: into, beatsLeft: o.mic ? null : Math.max(0, length - into),
    toDrop: o.mic || o.dropAhead === undefined ? null : o.dropAhead, drops, vocal: o.vocal || 0, source: o.mic ? 'microphone' as const : 'decks' as const });
}
export type Part = [Chapter, number];
/** A made-up track with three rounds, each of another length. */
export const THREE_ROUNDS: Part[] = [['intro', 32], ['groove', 48], ['breakdown', 128], ['build', 32], ['drop', 16], ['peak', 40], ['breakdown', 64], ['build', 48], ['drop', 16], ['peak', 56], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 72], ['outro', 40]];
export const ONE_ROUND: Part[] = [['intro', 32], ['groove', 64], ['breakdown', 96], ['build', 32], ['drop', 16], ['peak', 144], ['outro', 64]];
export const TWO_ROUNDS: Part[] = THREE_ROUNDS.slice(0, 10).concat([['outro', 64]]);
/** The story at beat `b` of a track. */
export function at(track: Part[], b: number, mic = false): Story {
  let from = 0, drops = 0, i = 0;
  while (i < track.length - 1 && b >= from + track[i][1]) { if (track[i][0] === 'drop') drops++; from += track[i][1]; i++; }
  if (track[i][0] === 'drop') drops++;
  let ahead: number | null = null, acc = from + track[i][1];
  for (let j = i + 1; j < track.length && ahead === null; j++) { if (track[j][0] === 'drop') ahead = acc - b; acc += track[j][1]; }
  let calm: number | null = null;                          // the next breakdown, where no drop comes before it
  for (let j = i + 1, a = from + track[i][1]; j < track.length && calm === null && track[j][0] !== 'drop'; a += track[j][1], j++) if (track[j][0] === 'breakdown') calm = a - b;
  return Object.assign(told(track[i][0], b - from, track[i][1], drops, { dropAhead: ahead, mic }), { toBreak: mic ? null : calm });
}
export function length(track: Part[]): number { return track.reduce(function (n, p) { return n + p[1]; }, 0); }

/** A scene that takes the vocal tease to begin on the first breakdown's first beat, whatever its own number says (TEASE): the tracks here are made up. rain-window-way.test.ts tells others. */
export function spoken(s = new RainWindow()): RainWindow { (s as unknown as { tease: number }).tease = 0; return s; }
/** A scene without the drops on its glass, for the tests that do not look at them: they take most of a frame. */
export function dry(s = spoken()): RainWindow { (inside(s).water as unknown as { step: () => void }).step = function () { /* none */ }; return s; }

/** One scene played frame by frame; `story` says what the music tells at each beat of the clock. */
export class Player {
  beat = 100.3; count = 0; time = 0;
  was: Chapter | null = null;
  move: Partial<Frame> = {};
  /** `scene`: one that has played already (making one takes a tenth of a second): enter() makes it a fresh one. */
  constructor(public bpm = 140, public scene = spoken()) { this.scene.resize(1920, 1080); this.scene.enter(); }
  frame(story: Story, dt = DT): Frame {
    const ph = this.beat - Math.floor(this.beat), bi = Math.floor(this.beat), step = dt * this.bpm / 60, crossed = Math.floor(this.beat) !== Math.floor(this.beat - step);
    const calm = story.chapter === 'breakdown', bar = ((bi % 4) + 4) % 4;
    const s = Object.assign({}, story, { entered: story.chapter !== this.was, from: this.was });
    this.was = story.chapter;
    const audio = { time: this.time, dt, bpm: this.bpm, beatPos: this.beat, beatPhase: ph, beatIndex: bi, beatInBar: bar, barPhase: (bar + ph) / 4, beat: Math.exp(-ph * 5), kick: calm ? 0 : Math.exp(-ph * 8),
      bass: 0.5, mid: 0.5, high: 0.4, level: 0.5, intensity: calm ? 0.12 : 0.9, dropFlash: s.chapter === 'drop' ? Math.exp(-s.beatsIn) : 0, build: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: calm,
      onBeat: crossed, onKick: crossed && !calm, onBar: crossed && bar === 0, onPhrase: crossed && bi % 16 === 0, onDrop: false, onBreakdown: false, onBuild: false };
    return Object.assign({ audio, t: this.time, beats: this.beat, travel: this.beat, dt, frame: ++this.count, colors: COLORS, variant: Math.floor(this.beat / 16), story: s }, AT_REST, this.move) as unknown as Frame;
  }
  step(story: Story, dt = DT): void { this.scene.update(this.frame(story, dt)); this.beat += dt * this.bpm / 60; this.time += dt; }
  /** `beats` of a chapter of `len` beats, from `into` on. */
  play(chapter: Chapter, beats: number, drops: number, o: { into?: number; len?: number; dropAhead?: number | null; mic?: boolean; each?: () => void } = {}): void {
    const into = o.into || 0, from = this.beat;
    while (this.beat - from < beats) { this.step(told(chapter, into + this.beat - from, o.len || beats, drops, o)); if (o.each) o.each(); }
  }
}

function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v] : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray() : v instanceof THREE.Color ? [v.r, v.g, v.b] : [];
}
/** Every number its shaders read, by name, and the camera. */
export function snapshot(s: RainWindow): { [name: string]: number[] } {
  const out: { [name: string]: number[] } = {};
  [s.scene as THREE.Object3D].concat(s.passScenes()).forEach(function (g, k) {
    g.traverse(function (o) {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.ShaderMaterial) for (const n of Object.keys(m.uniforms)) { const v = numbers(m.uniforms[n].value); if (v.length) out[k + '.' + n] = v; }
    });
  });
  out.camera = Array.from(s.camera.matrixWorld.elements).concat(Array.from(s.camera.projectionMatrix.elements));
  const w = inside(s).water;
  out.water = [w.n].concat(Array.from(w.x.slice(0, w.n)), Array.from(w.y.slice(0, w.n)), Array.from(w.r.slice(0, w.n)));
  return out;
}
export function broken(s: RainWindow): string[] { const v = snapshot(s); return Object.keys(v).filter(function (k) { return v[k].some(function (x) { return !Number.isFinite(x); }); }); }

/** The levels a scene gets from a made-up synth, eased and handed over as audio.ts does it: hops of 11.6 ms, two at a time, against a room that has heard a groove. */
export class Synth {
  private t = 0; private hop = 0; private m = 0; private h = 0; private room = [0.6, 0.6]; mid = 0; high = 0;
  /** `stabs`: when (s); each stands for 90 ms, then falls away over `tail` s, `rings` as loud (a room: much louder), onto a held chord of `pad`. */
  constructor(private stabs: number[], private pad = 0.03, private tail = 0.2, private rings = 0.12) {}
  private inAt(t: number): number { let e = this.pad; for (const s of this.stabs) if (t >= s && t < s + 1.2) e += t < s + 0.09 ? 1 : this.rings * Math.exp(-(t - s - 0.09) / this.tail); return e; }
  step(dt: number): void {
    this.t += dt;
    while (this.hop + 2 * 0.0116 <= this.t) for (let i = 0; i < 2; i++) { this.hop += 0.0116; const e = this.inAt(this.hop); this.m += (1 - Math.exp(-0.0116 / 0.3)) * (e - this.m); this.h += (1 - Math.exp(-0.0116 / 0.2)) * (e - this.h); }
    const soft = (x: number, k: number): number => { const r = this.room[k]; this.room[k] = x > r ? r + (1 - Math.exp(-dt / 0.8)) * (x - r) : r * Math.exp(-dt / 120); return Math.min(1.5, Math.pow(x / this.room[k], 0.6)); };
    this.mid = soft(this.m, 0); this.high = soft(this.h, 1);
  }
}
/** Stabs that begin slow and get faster: every 8 beats, then 4, 2, 1, and at last three to a beat (s, at `bpm`). */
export function faster(bpm: number): number[] {
  const at: number[] = []; let b = 4;
  for (const [step, n] of [[8, 3], [4, 3], [2, 6], [1, 12], [1 / 3, 24]]) for (let i = 0; i < n; i++) { at.push(b * 60 / bpm); b += step; }
  return at;
}

/** A track played from its first beat with a synth in its first breakdown and build; `each` after every frame. */
export function sing(track: Part[], stabs: boolean, o: { mic?: boolean; until: number; bpm?: number; each: (b: number, s: Story, p: Player) => void }): Player {
  const bpm = o.bpm || 140, p = new Player(bpm), from = track.reduce(function (a: number[], q) { return a.concat(a[a.length - 1] + q[1]); }, [0])[Math.max(0, track.findIndex(function (q) { return q[0] === 'breakdown'; }))];
  const y = new Synth(stabs ? faster(bpm) : []), frame = p.frame.bind(p);
  p.beat = 0;
  p.frame = function (s, dt) { const f = frame(s, dt); Object.assign(f.audio, { mid: y.mid, high: y.high }); return f; };
  while (p.beat < o.until) { const b = p.beat, s = at(track, b, o.mic); if (b >= from) y.step(DT); p.step(s); o.each(b, s, p); }
  return p;
}
export const written = function (p: Player): number { return (inside(p.scene).glass.uWord.value as THREE.Vector4).x; };

/** The same track as the microphone alone tells it (StoryClock.reach): how far a groove or a breakdown is it can only guess, and what comes nobody knows. */
export function heard(track: Part[], b: number): Story {
  const s = at(track, b), c = s.chapter, p = c === 'groove' || c === 'breakdown' ? 1 - Math.exp(-s.beatsIn / (c === 'groove' ? 64 : 40)) : c === 'peak' ? Math.min(1, s.beatsIn / 128) : s.p;
  return Object.assign(s, { p, toDrop: null, toBreak: null, source: 'microphone' as const }, c === 'groove' || c === 'breakdown' || c === 'build' || c === 'peak' ? { beatsLeft: null } : {});
}

/** What stands on the sill: the places it reaches furthest to, all round (room units). */
export interface Thing { name: string; hull: THREE.Vector3[] }
/** The furthest places of a cloud of points, in 400 directions: between them nothing of it is left out by more than a hundredth of its size. */
function hullOf(name: string, points: THREE.Vector3[]): Thing {
  const out = new Set<THREE.Vector3>();
  for (let i = 0; i < 400; i++) {
    const y = 1 - 2 * (i + 0.5) / 400, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a));
    let best = points[0], far = -Infinity;
    for (const p of points) { const k = p.dot(d); if (k > far) { far = k; best = p; } }
    out.add(best);
  }
  return { name, hull: [...out] };
}
/** The two cups, the pot and the photograph's frame, from the files the scene itself is made of, where it puts them. */
export async function standing(s: RainWindow): Promise<Thing[]> {
  const jobs = (s as unknown as { stock: { jobs: { [file: string]: Array<(b: Blob) => Promise<void>> } } }).stock.jobs;
  for (const file of ['room.bin.gz', 'photo.bin.gz']) for (const job of jobs[file]) await job(new Blob([fs.readFileSync('live/rain-window/' + file)]));
  const china: THREE.Vector3[] = [], frame: THREE.Vector3[] = [];
  s.scene.traverse(function (o) {
    const m = o as THREE.Mesh, a = m.geometry && m.geometry.getAttribute('position'), u = m.material instanceof THREE.ShaderMaterial ? m.material : null;
    if (!a || !u) return;
    const all = function (out: THREE.Vector3[]): void { for (let i = 0; i < a.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(a, i)); };
    if (u.uniforms.uTea) all(china);
    if (u.uniforms.uFrameC && a.count > 1000) {
      all(frame);
      // (its shader lays it down: LIE_VS)
      const l = u.uniforms.uLies.value as THREE.Vector4, c = Math.cos(l.w), n = Math.sin(l.w);
      frame.forEach(function (p) { p.set(l.x + c * p.x + n * p.z, l.z + p.y, l.y - n * p.x + c * p.z); });
    }
  });
  // (a cup is what is within its saucer or, as the spoon is, hardly beyond; the pot is all the rest)
  const off = function (p: THREE.Vector3): number[] { return CUPS.map(function (c) { return Math.hypot(p.x - c[0], p.z - c[1]); }); };
  const things = [0, 1].map(function (k) { return china.filter(function (p) { const d = off(p); return d[k] < 0.95 && d[k] <= d[1 - k]; }); });
  return [hullOf('the photograph', frame), hullOf('a cup', things[0]), hullOf('the other cup', things[1]), hullOf('the pot', china.filter(function (p) { return Math.min.apply(null, off(p)) >= 0.95; }))];
}
const M = new THREE.Matrix4(), Q = new THREE.Vector4();
/** How much of a thing, as it is seen from here, lies within the picture: 0 none of it, 1 all of it. (Its outline against the picture's four edges; what is behind the camera is not seen.) */
export function seen(cam: THREE.PerspectiveCamera, t: Thing): number {
  M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const at: number[][] = [], beyond = [0, 0, 0, 0];
  let out = 0;
  for (const p of t.hull) {
    Q.set(p.x, p.y, p.z, 1).applyMatrix4(M);
    if (Q.w < cam.near) continue;
    const x = Q.x / Q.w, y = Q.y / Q.w;
    at.push([x, y]);
    if (x < -1) beyond[0]++; if (x > 1) beyond[1]++; if (y < -1) beyond[2]++; if (y > 1) beyond[3]++;
    if (Math.abs(x) > 1 || Math.abs(y) > 1) out++;
  }
  if (!at.length || beyond.some(function (n) { return n === at.length; })) return 0;
  if (!out) return at.length / t.hull.length;
  const line = outline(at), whole = areaOf(line);
  let cut = line;
  for (const [k, side] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
    const was = cut, over = function (q: number[]): number { return 1 - side * q[k]; };   // (under 0: beyond this edge)
    cut = [];
    was.forEach(function (q, i) {
      const n = was[(i + 1) % was.length], a = over(q), b = over(n);
      if (a >= 0) cut.push(q);
      if ((a < 0) !== (b < 0)) cut.push([q[0] + (n[0] - q[0]) * a / (a - b), q[1] + (n[1] - q[1]) * a / (a - b)]);
    });
  }
  return areaOf(cut) / Math.max(whole, 1e-9);
}
function areaOf(line: number[][]): number { return Math.abs(line.reduce(function (s, q, i) { const n = line[(i + 1) % line.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2; }
/** The line round a cloud of points in the plane (Andrew's chain). */
function outline(points: number[][]): number[][] {
  const all = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), half = function (l: number[][]): number[][] {
    const o: number[][] = [];
    for (const q of l) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q); }
    return o.slice(0, -1);
  };
  return half(all).concat(half(all.reverse()));
}

/** How a track is shown: by the decks or by ear alone, how fast, from which beat to which, in how many frames a second, which stabs (s from the first frame on), and where the weather's clock begins (the camera sways with it). */
export interface Showing { ear?: boolean; bpm?: number; from?: number; until?: number; fps?: number; stabs?: number[]; clock?: number; scene?: RainWindow; wide?: number }
/** A track shown frame by frame; `each` after every one of them: what was told, how far into the track, the player. */
export function show(track: Part[], o: Showing, each: (s: Story, b: number, p: Player) => void): Player {
  const p = new Player(o.bpm || 140, o.scene), dt = 1 / (o.fps || 60), frame = p.frame.bind(p), y = new Synth(o.stabs || []), until = o.until === undefined ? length(track) : o.until;
  p.scene.resize(1080 * (o.wide || 16 / 9), 1080);
  p.beat = o.from || 0;
  (p.scene as unknown as { clock: number }).clock = o.clock || 0;
  p.frame = function (s, step) { const f = frame(s, step); Object.assign(f.audio, { mid: y.mid, high: y.high }); return f; };
  while (p.beat < until) { const b = p.beat, s = o.ear ? heard(track, b) : at(track, b); y.step(dt); p.step(s, dt); each(s, b, p); }
  return p;
}
/** The beat on which the n-th chapter of this name begins. */
export function begins(track: Part[], chapter: Chapter, n = 1): number {
  let b = 0;
  for (const q of track) { if (q[0] === chapter && --n === 0) return b; b += q[1]; }
  throw new Error('no such ' + chapter);
}
/** Where the word on the glass is in the picture: its left and right end and its middle's height (-1 to 1 over the picture). */
export function wordIn(s: RainWindow): { left: number; right: number; y: number } {
  const l = new THREE.Vector3(-WORD_W, WORD_Y, 0).project(s.camera), r = new THREE.Vector3(WORD_W, WORD_Y, 0).project(s.camera);
  return { left: l.x, right: r.x, y: Math.max(Math.abs(l.y), Math.abs(r.y)) };
}
/** Watches how something goes from frame to frame: how fast at most, and by how much that changed in one frame at most (and when). */
export class Gait {
  top = 0; step = 0; when = ''; speed = 0;
  private x: number[] | null = null; private v: number[] | null = null;
  see(x: number[], dt: number, what: string): void {
    const { x: x0, v: v0 } = this, len = function (a: number[]): number { return Math.hypot.apply(null, a); };
    if (x0) {
      const v = x.map(function (q, i) { return (q - x0[i]) / dt; });
      this.speed = len(v); this.top = Math.max(this.top, this.speed);
      const by = v0 ? len(v.map(function (q, i) { return q - v0[i]; })) : 0;
      if (by > this.step) { this.step = by; this.when = what; }
      this.v = v;
    }
    this.x = x;
  }
  /** The largest change of its speed in one frame, as a share of the top speed it has on the way. */
  get jerk(): number { return this.step / Math.max(this.top, 1e-9); }
}
