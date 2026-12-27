// What the storm does between its strikes (those of the whole sky are in rain-window.ts): here and there a cloud lights up from
// inside, in two or three uneven pulses over half a second, now far off behind two towers, now close by as we pass; and now and
// then a bolt crawls from one tower to another, half hidden by them. Each has a place of its own IN THE STORM (sky.ts), and stays
// there while we fly by. Over the lake they stand in the clouds behind the hills, and the lake shows them.
//
// None is a flash of the sky: it lights its own part of the picture, comes up over some frames, and all of them together have no
// more than so much light (SHINE). What they light: shineAt() the towers, cellsTo() what is behind them, cellsIn() the air before them.

import * as THREE from 'three';
import { Frame } from '../../scene';
import { Story } from '../../story';
import { ease } from '../kit';
import { ADD, c01, hash, Kit, lerp, mat, mesh, Part, quads } from './contract';
import { towerAt } from './sky';
import { FINALE } from './way';

/** So many may burn at once. */
export const CELLS = 6;
/** For WORLD: the cells that burn, and their light. */
export const CELL_LIGHT = /* glsl */ `
#define CELLS ${CELLS}
uniform int uLit;            // THE CELLS of light in the storm's clouds (cells.ts): so many burn now
uniform vec4 uCell[CELLS];   // where (from us, as the world lies; a unit is a hundred metres), how bright
uniform vec2 uCellOf[CELLS]; // the square of how wide it is; how much of it what is far behind the towers takes
/** The colour of so much of it: blue, and white only where it is strongest. */
vec3 cellC(float s) { return mix(boltC(0.60) * vec3(0.66, 0.88, 1.28), vec3(1.00, 1.05, 1.14), smoothstep(0.12, 0.75, s)); }
/** Their light on what is far off in the direction d (one long). */
float cellsTo(vec3 d) {
  float s = 0.0;
  for (int i = 0; i < uLit; i++) {
    float b = dot(uCell[i].xyz, d), o = max(dot(uCell[i].xyz, uCell[i].xyz) - b * b, 0.0);   // (by how much a look that way goes past it)
    s += uCell[i].w * uCellOf[i].y * smoothstep(0.0, 1.0, b) * exp(-o / uCellOf[i].x);
  }
  return s;
}
/** What the wet air has of it on the way from us to a place so far off: a glow round each, and only before what hides it. */
float cellsIn(vec3 d, float far) {
  float s = 0.0;
  for (int i = 0; i < uLit; i++) {
    float b = dot(uCell[i].xyz, d), r2 = 0.80 * uCellOf[i].x, k = sqrt(max(dot(uCell[i].xyz, uCell[i].xyz) - b * b, 0.0) + r2);
    s += uCell[i].w * r2 / k * (atan((far - b) / k) + atan(b / k));
  }
  return s;
}
`;

/** One of them. */
interface Cell {
  /** Where it is from us (units), as the storm lies; `sky`: as the world lies, and it does not go by. */
  at: THREE.Vector3; sky: boolean;
  wide: number; light: number; behind: number;
  /** Seconds since it began (under 0: it is still to come), and its pulses: moments and how bright it then is. */
  age: number; pulse: number[];
}

/**
 * How it burns: two or three uneven pulses, up in four frames or more and down over more, never quite dark between them. The moments
 * (s) and how bright it is at each (0 to 1), one pair after the other.
 */
export function pulses(n: number): number[] {
  const h = function (k: number): number { return hash(n * 1.7 + k * 3.1); }, first = 0.62 + 0.38 * h(1), dip = first * (0.50 + 0.2 * h(2)), second = h(3) < 0.5 ? 1 : Math.min(1, dip + 0.18 + 0.25 * h(4)), out = [0, 0];
  let t = 0;
  const to = function (by: number, light: number): void { out.push(t += by, light); };
  to(0.066 + 0.02 * h(5), first); to(0.07 + 0.05 * h(6), dip); to(0.066 + 0.02 * h(7), second);
  if (h(8) > 0.45) { const last = second * (0.42 + 0.2 * h(9)); to(0.08 + 0.05 * h(10), last); to(0.07, last + 0.12 + 0.10 * h(11)); }
  to(0.17 + 0.07 * h(12), 0);
  return out;
}
/** Its light `t` seconds after it began. */
export function pulseAt(p: readonly number[], t: number): number {
  if (!(t > 0)) return 0;
  for (let i = 2; i < p.length; i += 2) if (t < p[i]) return lerp(p[i - 1], p[i + 1], ease((t - p[i - 2]) / (p[i] - p[i - 2])));
  return 0;
}

/**
 * How many light up as beat `beat` begins, or (`off`) on the half of it: 0 to 2. By the story and a chance of the beat's own; some bars
 * have few of them and some a flurry. `up`: we are up in the clouds.
 */
export function litFor(s: Readonly<Story>, beat: number, off: boolean, up: boolean): number {
  const p = c01(s.p), n = beat * 2 + (off ? 1 : 0), mood = hash(Math.floor(beat / 4) * 2.3 + 7), of = s.chapter === 'intro' ? 1 : mood < 0.25 ? 0.45 : mood > 0.68 ? 1.45 : 1;
  let on = 0, half = 0, more = 0;                          // the chance on the beat, on its half, and that it is two of them
  if (s.chapter === 'intro') { on = up ? 0.85 : 0.45; half = up ? 0.16 : 0.08; more = up ? 0.14 : 0; }
  else if (s.drops >= FINALE) {
    if (!up) return 0;
    if (s.chapter === 'breakdown') on = 0.14;
    else if (s.chapter === 'build') { on = lerp(0.14, 0.6, p); half = 0.3 * p * p; more = 0.3 * p; }
    else if (s.chapter === 'outro') { on = lerp(0.55, 0.06, p); half = 0.2 * (1 - p) * (1 - p); }
    else { const w = s.chapter === 'peak' ? s.source === 'decks' ? p : c01(s.beatsIn / 96) : 0; on = lerp(0.50, 0.92, w); half = lerp(0.14, 0.58, w); more = lerp(0.16, 0.56, w); }
  } else if (s.drops < 1 && s.chapter === 'groove') on = lerp(0.42, 0.16, ease(p));
  else if (s.drops === 1 && (s.chapter === 'drop' || s.chapter === 'peak')) return !off && hash(beat * 2.9 + 1) < 0.42 ? 1 : 0;   // (the storm after the first drop)
  if (hash(n * 0.731 + s.drops * 5.3) >= (off ? half : on) * of) return 0;
  return hash(n * 1.93 + 2) < more * of ? 2 : 1;
}
/** Does a bolt crawl through the clouds as this beat begins? Now and then in the flight, once near by in the intro's clouds, never twice in four beats. */
export function crawlsFor(s: Readonly<Story>, beat: number): boolean {
  if (s.chapter === 'intro') { const b = Math.floor(s.beatsIn + 0.5); return b === 2 || b === 8; }
  if (s.drops < FINALE || s.chapter === 'breakdown' || s.chapter === 'outro' || (s.chapter === 'build' && s.p < 0.5)) return false;
  const eight = Math.floor(beat / 8), at = 1 + Math.floor(5 * hash(eight * 3.7 + 1));   // (one of the second to the sixth)
  return beat - eight * 8 === at && hash(eight * 1.9 + 4) < (s.chapter === 'peak' || s.chapter === 'drop' ? 1 : 0.6);
}

/** The most light there is of them all at once: each counts by how much of the picture it takes. */
export const SHINE = 0.20;
/** How much of the picture a cell takes, about: nearer and wider ones more, never more than a part. */
export function shareOf(wide: number, off: number): number { return Math.min(0.5, 1.6 * wide * wide / Math.max(1, off * off)); }

/** What it needs to know in a frame. */
export interface Sees {
  story: Readonly<Story>; audio: Frame['audio']; dt: number; aloft: number;
  /** Where we are in the storm, which way we head and how much we turn on each unit, how far we have come, and how fast we go (units a second). */
  place: THREE.Vector3; head: number; bend: number; way: number; fast: number;
  /** How high up in the plane one unit ahead the picture reaches. */
  top: number;
  /** Are we inside a cloud? There one does not see far. */
  within: boolean;
  /** The word: its middle and half its width in the plane one unit ahead. */
  word: THREE.Vector4;
  /** Seconds since the whole sky was lit: for a while none begins after that, longest where a light fills the picture. */
  struck: number;
  /** A hot cue has just brought us here, or the weather is fair: none begins now. */
  still: boolean;
}

// The bolt that crawls: broken lines in the storm, among its towers, which hide what of it is behind them (sky.ts writes how far off what we see is)
const CRAWL_VS = /* glsl */ `
attribute vec3 aFrom, aTo; // from its middle, as the world lies (units)
attribute vec3 aHow;       // half its width, its light, how far along the way it is (0 to 1)
uniform vec4 uCrawl;       // its middle; how bright
uniform float uGrown;      // how far it has come
varying vec2 vP; varying vec4 vL;
void main() {
  vec3 A = uCrawl.xyz + aFrom, B = uCrawl.xyz + aTo;
  vec2 a = A.xy / max(-A.z, 0.3), b = B.xy / max(-B.z, 0.3), u = (b - a) / max(length(b - a), 1e-5), n = vec2(-u.y, u.x);
  float off = max(-0.5 * (A.z + B.z), 0.3), wide = aHow.x / off, thin = max(wide, 1.5 * uTan.y / uRes.y), w = thin * 6.5;
  vec2 q = mix(a - u * w, b + u * w, position.x * 0.5 + 0.5) + n * position.y * w;
  vP = vec2(dot(q - a, u), dot(q - a, n));
  vL = vec4(length(b - a), thin, uCrawl.w * aHow.y * wide / thin * smoothstep(0.0, 0.10, uGrown - aHow.z), length(0.5 * (A + B)));
  vec3 d = vec3(q, -1.0);
  gl_Position = max(A.z, B.z) > -0.3 || vL.z < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : vec4(dot(d, uCamR) / uTan.x, dot(d, uCamU) / uTan.y, 0.0, dot(d, uCamF));
}`;
const CRAWL_FS = /* glsl */ `
uniform sampler2D uCloudsFar;
varying vec2 vP; varying vec4 vL;
void main() {
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL.x), vP.y)) / max(vL.y, 1e-5), k = max(min(2.5 * vL.y, 0.5 * vL.x), 1e-6), ends = smoothstep(-k, k, vP.x) * smoothstep(-k, k, vL.x - vP.x);
  vec2 at = gl_FragCoord.xy / uRes, e = 1.0 / vec2(textureSize(uCloudsFar, 0));   // (four of the march's dots: one alone is noise)
  float far = 0.25 * (textureLod(uCloudsFar, at + e, 0.0).r + textureLod(uCloudsFar, at - e, 0.0).r + textureLod(uCloudsFar, at + vec2(e.x, -e.y), 0.0).r + textureLod(uCloudsFar, at + vec2(-e.x, e.y), 0.0).r);
  vec3 c = vec3(1.0) * smoothstep(1.2, 0.4, d) * 9.0 + boltC(0.5) * exp(-d * 0.75) * smoothstep(6.5, 4.0, d);
  gl_FragColor = vec4(c * ends * vL.z * smoothstep(-0.9, 0.5, far - vL.w), 0.0);
}`;
const SEGS = 260;

export class Cells implements Part {
  uniforms = {
    uLit: { value: 0 },
    uCell: { value: Array.from({ length: CELLS }, function () { return new THREE.Vector4(); }) },
    uCellOf: { value: Array.from({ length: CELLS }, function () { return new THREE.Vector2(1, 0); }) },
  };
  /** All there are now, burning or still to come. */
  all: Cell[] = [];
  /** How many there have been, and seconds since the last one began. */
  begun = 0; since = 99;
  /** Does a bolt crawl through the clouds, and where is it? */
  get crawling(): boolean { return this.crawls !== null; }
  get bolt(): THREE.Vector3 { return this.crawls!.at; }
  private count = 0;                                       // (each has a number of its own)
  outside: THREE.Object3D[] = [];
  private lastAt = [9, 9, 9, 9];                           // where the last two stood in the picture: the next ones stand elsewhere
  private half = true;                                     // this beat's half has been
  private was = new THREE.Vector3();
  private uCrawl = { value: new THREE.Vector4() };
  private uGrown = { value: 0 };
  private crawl: THREE.Mesh | null = null;
  private crawls: { at: THREE.Vector3; age: number; pulse: number[] } | null = null;
  private segs = quads(SEGS, { aFrom: 3, aTo: 3, aHow: 3 });

  /** (The shared uniforms are there before the Kit is: what is drawn comes after them.) */
  build(kit: Kit, far: THREE.Texture): this {
    this.crawl = mesh(this.segs, mat(kit, CRAWL_VS, CRAWL_FS, { uCrawl: this.uCrawl, uGrown: this.uGrown, uCloudsFar: { value: far } }, Object.assign({}, ADD, { side: THREE.DoubleSide })), 9.5);
    this.outside = [this.crawl];
    return this;
  }
  enter(): void { this.all = []; this.crawls = null; this.count = this.begun = 0; this.since = 99; this.half = true; this.lastAt = [9, 9, 9, 9]; this.was.set(0, 0, 0); this.uCrawl.value.set(0, 0, 0, 0); this.show(0); }

  /** The next frame. */
  go(o: Sees): void {
    const { story: s, audio: a, dt } = o, up = o.aloft > 0.55, still = o.still || o.struck < (up && !o.within ? 0.5 : 1.1);
    this.since = Math.min(99, this.since + dt);
    // they stay where they are: it is we who move (what is a jump of ours, a drop's or a cue's, moves them along)
    TO.copy(o.place).sub(this.was); this.was.copy(o.place);
    if (TO.length() < 1) this.all.forEach(function (c) { if (!c.sky) c.at.sub(TO); });
    if (this.crawls && TO.length() < 1) this.crawls.at.sub(TO);
    if (still) this.all = this.all.filter(function (c) { return c.age > 0; });
    this.all.forEach(function (c) { c.age += dt; });
    this.all = this.all.filter(function (c) { return c.age < c.pulse[c.pulse.length - 2]; });
    if (this.crawls) { this.crawls.age += dt; if (this.crawls.age > 0.62) this.crawls = null; }
    const off = !a.onBeat && !this.half && a.beatPhase >= 0.5;
    if (a.onBeat) this.half = false; else if (off) this.half = true;
    // (under the clouds each lights the whole lake a little: there they come one by one)
    if (!still && (a.onBeat || off) && (up || this.since > (s.chapter === 'intro' ? 0.7 : 1))) {
      if (up && a.onBeat && !this.crawls && !o.within && crawlsFor(s, a.beatIndex)) this.strike(o);
      else { const n = Math.max(litFor(s, a.beatIndex, off, up), up && s.drops >= FINALE && (s.chapter === 'peak' || s.chapter === 'drop') && this.since > 90 / a.bpm ? 1 : 0); for (let i = 0; i < n; i++) this.light(o, i === 0 ? 0 : 0.07 + 0.13 * hash(this.count * 1.3)); }
    }
    this.show(o.head);
  }

  /** One more, `wait` seconds from now. */
  private light(o: Sees, wait: number): void {
    if (this.all.length >= CELLS) return;
    const n = ++this.count, up = o.aloft > 0.55, ahead = o.fast * 0.25, h = function (k: number): number { return hash(n * 2.17 + k * 5.3); };   // (ahead: how far we are in the middle of it)
    if (!up) {
      // under the clouds: they are over the hills, ten units off, where we see the sky, and softer than up there
      const x = (h(1) - 0.5) * 1.5, y = lerp(0.05, Math.max(0.08, Math.min(0.28, o.top)), h(2));
      this.put(n, new THREE.Vector3(10 * x, 10 * y, -10), true, 1.3 + 1.0 * h(3), (o.story.chapter === 'intro' ? 0.70 : o.story.drops ? 0.20 : 0.38) * (0.7 + 0.3 * h(4)), 1, wait);
      return;
    }
    if (o.within) {
      // in the cloud with us: it lights that from within, before us or a little to one side, and we go by it while it burns
      const x = (h(1) < 0.5 ? -1 : 1) * (0.15 + 0.60 * h(2)), y = -0.25 + 0.55 * h(3), z = 1.4 + 1.1 * h(4) + ahead;
      TO.set(x * z, y * z, -z); inStorm(TO, o.head);
      this.put(n, TO.clone(), false, 0.9 + 0.5 * h(6), 0.36 * (0.7 + 0.3 * h(7)), 1, wait, 1.35);   // (and slower: so near it is a large part of the picture)
      return;
    }
    // near by as we pass (from one side), in a tower ahead, or far off behind them: of so many places the one that is best for that
    const kind = h(5) < 0.24 ? 0 : h(5) < 0.62 ? 1 : 2;
    let best = -99, bx = 0, by = 0, bz = 0;
    for (let k = 0; k < 14; k++) {
      const r = function (j: number): number { return hash(n * 3.3 + k * 7.1 + j * 1.9); }, side = r(1) < 0.5 ? -1 : 1;
      const z = kind === 0 ? 1.6 + 2.2 * r(2) : kind === 1 ? 4.5 + 4.0 * r(2) : 9 + 4.5 * r(2), qx = side * (kind === 0 ? 1.0 + 0.5 * r(3) : 0.10 + 0.85 * r(3)), y = kind === 0 ? -0.8 + 2.4 * r(4) : z * (-0.30 + 0.62 * r(4)), x = qx * z;
      const fit = this.fits(o, kind, x, y, z + ahead) - (Math.abs(qx - o.word.x) < o.word.z + 0.05 && Math.abs(y / z - o.word.y) < 0.28 * o.word.z + 0.04 ? 0.7 : 0)
        - (Math.hypot(qx - this.lastAt[0], y / z - this.lastAt[1]) < 0.45 ? 0.8 : 0) - (Math.hypot(qx - this.lastAt[2], y / z - this.lastAt[3]) < 0.35 ? 0.4 : 0);
      if (fit > best) { best = fit; bx = x; by = y; bz = z + ahead; }
    }
    this.lastAt = [bx / bz, by / bz, this.lastAt[0], this.lastAt[1]];
    TO.set(bx, by, -bz); inStorm(TO, o.head);
    this.put(n, TO.clone(), false, kind === 0 ? 1.1 + 0.6 * h(6) : kind === 1 ? 1.2 + 0.9 * h(6) : 2.2 + 1.2 * h(6), (o.story.chapter === 'intro' ? 0.58 : kind === 0 ? 0.75 : 1) * (0.7 + 0.3 * h(7)), kind === 0 ? 0 : kind === 1 ? 0.5 : 1, wait);
  }
  private put(n: number, at: THREE.Vector3, sky: boolean, wide: number, light: number, behind: number, wait: number, slow = 1): void {
    const off = at.length();
    let left = SHINE;
    for (const c of this.all) left -= c.light * shareOf(c.wide, c.at.length());
    light = Math.min(light, left / shareOf(wide, off));
    if (light < 0.12) return;
    this.all.push({ at, sky, wide, light, behind, age: -wait, pulse: pulses(n).map(function (x, i) { return i % 2 ? x : x * slow; }) }); this.begun++; this.since = 0;
  }
  /** How good a place is, z units ahead of us: 0 (near by) beside a tower, 1 inside one that we see, 2 right over the heads of those before it. */
  private fits(o: Sees, kind: number, x: number, y: number, z: number): number {
    const over = (k: number): number => {                  // how much tower there is over the way to it, k of the way there
      TO.set(x * k, 0, -z * k); inStorm(TO, o.head);
      const lane = x * k - 0.5 * o.bend * z * k * z * k + 0.45 * Math.sin((o.way + z * k) * 0.31);
      return towerAt(o.place.x + TO.x, o.place.z + TO.z) - (4.3 + 0.8 * Math.sin((o.way + z * k) * 0.47 + 1)) * Math.exp(-lane * lane * 0.42) - o.place.y - y * k;
    };
    const here = over(1);
    let hid = -9;                                          // (the highest of the towers before it)
    for (let k = 0.25; k < (kind === 1 ? 0.8 : 0.9); k += 0.13) hid = Math.max(hid, over(k));
    if (kind === 0) return 1 - Math.min(1, Math.abs(here - 0.1) * 0.6) - 0.5 * c01(hid);
    if (kind === 1) return 1 - Math.min(1, Math.abs(here - 0.8) * 0.7) - 1.2 * c01(hid + 0.4);
    return 1 - Math.min(1.5, Math.abs(hid + 0.45) * 0.9);
  }

  /** A bolt from one tower to another: a broken line, its arms, and the light it has in the clouds at both its ends. */
  private strike(o: Sees): void {
    const n = ++this.count, h = function (k: number): number { return hash(n * 1.91 + k * 4.7); }, intro = o.story.chapter === 'intro';
    // (in the flight further off than the word: where they meet the letters stand before it)
    const z = (intro ? 4.6 : 7.2) + 2.8 * h(1), long = (0.30 + 0.20 * h(2)) * z, side = h(3) < 0.5 ? -1 : 1, x = side * z * (0.15 + 0.32 * h(4)), y = z * (intro ? 0.10 + 0.12 * h(5) : 0.25 + 0.08 * h(5)), tilt = (h(6) - 0.45) * 0.5;
    const a = [-long * side, -long * tilt, 0.5 * long * (h(7) - 0.5)], b = [long * side, long * tilt, -0.5 * long * (h(7) - 0.5)];
    const from = this.segs.getAttribute('aFrom') as THREE.InstancedBufferAttribute, to = this.segs.getAttribute('aTo') as THREE.InstancedBufferAttribute, how = this.segs.getAttribute('aHow') as THREE.InstancedBufferAttribute;
    let m = 0;
    /** A broken line of `count` pieces (a power of 2): its corners. */
    const line = function (p: number[], q: number[], count: number, rough: number, salt: number): number[][] {
      const all: number[][] = []; all[0] = p; all[count] = q;
      for (let s = count; s > 1; s /= 2) for (let i = 0; i < count; i += s) {
        const u = all[i], v = all[i + s], l = Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]) * rough, r = function (k: number): number { return hash(salt + (i + s / 2) * 3.31 + k * 17.3) - 0.5; };
        all[i + s / 2] = [(u[0] + v[0]) / 2 + l * r(0), (u[1] + v[1]) / 2 + l * r(1), (u[2] + v[2]) / 2 + l * r(2)];
      }
      return all;
    };
    const put = function (p: number[][], wide: number, lit: number, begins: number, ends: number): void {
      for (let i = 0; i + 1 < p.length && m < SEGS; i++, m++) {
        const k = i / (p.length - 1), l = p[i], q = p[i + 1];
        from.setXYZ(m, l[0], l[1], l[2]); to.setXYZ(m, q[0], q[1], q[2]); how.setXYZ(m, wide * lerp(1, 0.5, k), lit * lerp(1, 0.35, k), lerp(begins, ends, k));
      }
    };
    const main = line(a, b, 64, 0.42, n * 3.7);
    put(main, 0.014, 1, 0, 1);
    for (let j = 0; j < 7; j++) {
      const i = Math.floor(64 * (0.06 + 0.86 * (j + h(20 + j)) / 7)), p = main[i], l = long * (0.35 + 0.65 * h(30 + j)), turn = (0.35 + 0.8 * h(40 + j)) * (h(50 + j) < 0.42 ? -1 : 1), w = i / 64;
      const arm = line(p, [p[0] + side * l * Math.cos(turn), p[1] - l * Math.sin(turn), p[2] + l * (h(60 + j) - 0.5)], 16, 0.5, n * 5.1 + j * 41);
      put(arm, 0.008, 0.42, w, w + 0.3);
      if (j % 2 === 0) { const e = arm[7]; put(line(e, [e[0] + side * l * 0.4 * Math.cos(turn + 0.8), e[1] - l * 0.4 * Math.sin(turn + 0.8), e[2]], 8, 0.5, n * 7.3 + j), 0.006, 0.25, w + 0.15, w + 0.4); }
    }
    this.segs.instanceCount = m;
    from.needsUpdate = to.needsUpdate = how.needsUpdate = true;
    TO.set(x, y, -z - o.fast * 0.2); inStorm(TO, o.head);
    this.crawls = { at: TO.clone(), age: 0, pulse: pulses(n) };
    for (const [e, wait, light] of [[a, 0, 1], [b, 0.10, 0.9]] as Array<[number[], number, number]>) {
      if (this.all.length >= CELLS) break;
      TO.set(e[0] * 0.75, e[1] * 0.75, e[2] * 0.75); inStorm(TO, o.head);
      this.put(n, TO.clone().add(this.crawls.at), false, 1.3, intro ? 0.45 * light : light, 0.7, wait);
    }
    this.lastAt = [x / z, y / z, this.lastAt[0], this.lastAt[1]];
  }

  /** What the shaders read. Those that are dark are nowhere. */
  private show(head: number): void {
    const { uLit, uCell, uCellOf } = this.uniforms, c = Math.cos(head), s = Math.sin(head);
    let n = 0, all = 0;
    for (const q of this.all) {
      const l = q.light * pulseAt(q.pulse, q.age);
      if (l < 0.004) continue;
      if (q.sky) uCell.value[n].set(q.at.x, q.at.y, q.at.z, l); else uCell.value[n].set(c * q.at.x + s * q.at.z, q.at.y, c * q.at.z - s * q.at.x, l);
      uCellOf.value[n++].set(q.wide * q.wide, q.behind); all += l * shareOf(q.wide, q.at.length());
    }
    if (all > SHINE) for (let i = 0; i < n; i++) uCell.value[i].w *= SHINE / all;   // (we fly to them: what was a small part of the picture is a large one soon)
    uLit.value = n;
    const b = this.crawls, t = b ? b.age : 0, light = b ? pulseAt(b.pulse, t) * (1 - ease((t - 0.30) / 0.30)) : 0;
    if (b) this.uCrawl.value.set(c * b.at.x + s * b.at.z, b.at.y, c * b.at.z - s * b.at.x, light); else this.uCrawl.value.w = 0;
    this.uGrown.value = t / 0.16;                          // (from one end to the other in ten frames: one sees it go)
    if (this.crawl) this.crawl.visible = light > 0.004;
  }
}
const TO = new THREE.Vector3();
/** From the way the world lies to the way the storm does (sky.ts, storms()). */
function inStorm(v: THREE.Vector3, head: number): void { const c = Math.cos(head), s = Math.sin(head); v.set(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }
