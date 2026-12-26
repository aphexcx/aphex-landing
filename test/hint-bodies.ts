// What of a hint stands where on a screen of 1920 by 1080 (or as high as screen() says), reckoned from what it hands the GPU: the real models, turned and placed
// as its vertex shaders do it, seen by its own eye. For the table in hints.test.ts: nothing of a hint is there, elsewhere or
// gone from one frame to the next.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { Scene, U } from '../src/visualizer/scene';
import { BROAD, PIECE, PLANE, ROOF } from '../src/visualizer/scenes/iso-city-hint';
import { FOOT, LOBES, SHORE, SIDES, UNDER } from '../src/visualizer/scenes/liquid-metal-hint';
import { REACH, STAR_X, STAR_Y } from '../src/visualizer/scenes/zoom-through-hint';

export const W = 1920;
export let H = 1080, WIDE = 0.5 * W / H;
/** The screen is so many pixels high from here on. */
export function screen(high: number): void { H = high; WIDE = 0.5 * W / H; U.uRes.value.set(W, H); }

/** One thing of a hint. `whole`: how many pixels of it are in the picture; `px`: that times its opacity; `at`: some points of it, in pixels. A light may come up within a few frames; what is solid may not. `turn`: it comes in its turn, and is not always there. `outline`: round what of it is in the picture. */
export interface Body { name: string; whole: number; px: number; at: number[][]; light: boolean; turn?: boolean; outline?: P[] }

/** Unpacks the scene's models from live/, as its load() does (its pictures are not asked for). */
export async function unpack(scene: Scene): Promise<void> {
  const stock = (scene as unknown as { stock?: { folder: string; jobs: { [file: string]: Array<(b: Blob) => Promise<void>> } } }).stock;
  if (!stock) return;
  for (const f of Object.keys(stock.jobs)) if (f.endsWith('.bin.gz')) {
    const b = new Blob([fs.readFileSync(path.join(__dirname, '..', '..', 'live', stock.folder, f))]);
    for (const job of stock.jobs[f]) await job(b);
  }
}

export type P = [number, number];
/** The outline round some points, as far as it lies in a box. */
export function outlined(points: P[], x0: number, y0: number, x1: number, y1: number): P[] {
  const s = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), half = function (all: P[]): P[] {
    const o: P[] = [];
    for (const p of all) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (p[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (p[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(p); }
    return o.slice(0, -1);
  };
  let hull = half(s).concat(half(s.reverse()));
  for (const [k, sign, edge] of [[0, 1, x0], [0, -1, x1], [1, 1, y0], [1, -1, y1]] as const) {
    const out: P[] = [];
    hull.forEach(function (a, i) {
      const b = hull[(i + 1) % hull.length], da = sign * (a[k] - edge), db = sign * (b[k] - edge);
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    });
    hull = out;
  }
  return hull;
}
/** How much of a letter's bar, which may have a notch, lies under an outline. */
export function under(bar: P[], outline: P[]): number {
  let turn = 0;
  outline.forEach(function (a, i) { const b = outline[(i + 1) % outline.length]; turn += a[0] * b[1] - a[1] * b[0]; });
  let left = bar;
  outline.forEach(function (a, i) {
    const b = outline[(i + 1) % outline.length], side = function (p: P): number { return Math.sign(turn) * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])); }, out: P[] = [];
    left.forEach(function (p, k) {
      const n = left[(k + 1) % left.length], dp = side(p), dn = side(n);
      if (dp >= 0) out.push(p);
      if (dp >= 0 !== dn >= 0) { const t = dp / (dp - dn); out.push([p[0] + (n[0] - p[0]) * t, p[1] + (n[1] - p[1]) * t]); }
    });
    left = out;
  });
  return area(left);
}
export function area(o: P[]): number {
  let sum = 0;
  o.forEach(function (a, i) { const b = o[(i + 1) % o.length]; sum += a[0] * b[1] - a[1] * b[0]; });
  return Math.abs(sum) / 2;
}
const px = function (x: number, y: number): P { return [(x + WIDE) * H, (y + 0.5) * H]; };
function box(name: string, x0: number, y0: number, x1: number, y1: number, opacity: number, light = false): Body {
  const c = [px(x0, y0), px(x1, y0), px(x1, y1), px(x0, y1)];
  const outline = outlined(c, 0, 0, W, H), whole = area(outline);
  return { name, whole, px: opacity * whole, at: c, light, outline };
}
function disc(name: string, x: number, y: number, r: number, opacity: number): Body {
  const c = Array.from({ length: 24 }, function (_, i) { return px(x + r * Math.cos(i * Math.PI / 12), y + r * Math.sin(i * Math.PI / 12)); });
  const outline = outlined(c, 0, 0, W, H), whole = area(outline);
  return { name, whole, px: opacity * whole, at: [c[0], c[6], c[12]], light: false, outline };
}
/** A light of which only the strength matters, 0 to 1. */
function glow(name: string, strength: number, at: number[][] = []): Body { return { name, whole: 1e4, px: strength * 1e4, at, light: true }; }

interface Inset { scene: THREE.Scene; lay: THREE.Mesh; eye: THREE.Camera }
const uniforms = function (m: THREE.Object3D): Record<string, THREE.IUniform> { return ((m as THREE.Mesh).material as THREE.ShaderMaterial).uniforms; };
const v = new THREE.Vector3(), q = new THREE.Quaternion();
/** A solid thing of an inset: its real corners, put where `place` says, seen by the inset's eye, as far as they are in its part of the screen. */
function solid(name: string, inset: Inset, mesh: THREE.Object3D, place: (p: THREE.Vector3) => void, light = false): Body {
  const lay = uniforms(inset.lay), part = lay.uPart.value as THREE.Vector4, a = (mesh as THREE.Mesh).geometry.getAttribute('position'), step = Math.max(1, Math.floor(a.count / 600)), all: P[] = [];
  for (let i = 0; i < a.count; i += step) {
    place(v.fromBufferAttribute(a, i)); v.sub(inset.eye.position);
    if (v.z > -0.1) continue;
    v.applyMatrix4(inset.eye.projectionMatrix);
    all.push(px(part.x + part.z * (v.x * 0.5 + 0.5), part.y + part.w * (v.y * 0.5 + 0.5)));
  }
  const [x0, y0] = px(part.x, part.y), [x1, y1] = px(part.x + part.z, part.y + part.w), drawn = mesh.visible ? lay.uSeen.value as number : 0;
  const outline = all.length > 2 ? outlined(all, Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, W), Math.min(y1, H)) : [], whole = area(outline);
  return { name, whole, px: drawn * whole, at: [0, 0.31, 0.62, 0.93].map(function (k) { return all[Math.floor(k * all.length)] || [NaN, NaN]; }), light, outline };
}
const smooth = function (a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A car as FLYTHROUGH's and NEON ECHO's shaders stand it: turned about its own origin, then put at uCar. */
const parked = function (car: THREE.Vector4) { return function (p: THREE.Vector3): void { const c = Math.cos(car.w), s = Math.sin(car.w); p.set(c * p.x + s * p.z + car.x, p.y + car.y, c * p.z - s * p.x + car.z); }; };
const street = function (car: THREE.Vector4, w: number, z: number, d: number) { return function (p: THREE.Vector3): void { p.set(car.x + p.x * w, 0, car.z + z + p.y * d); }; };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
/** Things of which some come in their turn: now and then they are not there. */
const there = function (all: Body[]): Body[] { all.forEach(function (b) { b.turn = true; }); return all; };
/** LIQUID METAL's ground, and what stands over it: to the right, into the picture, up. */
const onMetal = function (p: THREE.Vector3): void { const s = Math.sin(0.30), c = Math.cos(0.30), q = p.y, up = p.z; p.set(p.x, FOOT + s * q + c * up, -5 - c * q + s * up); };
const metalAt = function (x: number, q: number, up: number): P { onMetal(v.set(x, q, up)); return px(v.x / -v.z * 5, v.y / -v.z * 5); };
/** ISO CITY's ways as its eye sees them, from the middle of a thing. */
const inCity = function (p: THREE.Vector3, from: THREE.Vector3): void { const k = Math.SQRT1_2, s = Math.sin(0.60), c = Math.cos(0.60), x = p.x, y = p.y, z = p.z; p.set(from.x + (x - z) * k, from.y - (x + z) * k * s + y * c, from.z + (x + z) * k * c + y * s); };
/** Everything of the hint of this name, as it stands after update(); `level`: what it was told. */
export const BODIES: { [name: string]: (h: Any, level: number) => Body[] } = {
  'Flythrough': function (h, level) {
    const [ground, car] = h.inset.scene.children, up = h.uDown.value, k = 0.0185, at = WIDE - 0.085;
    return [
      solid('the car', h.inset, car, parked(h.uCar.value)), solid('its road', h.inset, ground, street(h.uCar.value, 6.4, -4, 11), true),
      box('the lamps', at - 16.8 * k, 0.5 + (7 - 13.7) * k + 0.22 * up, WIDE, 0.52 + 0.22 * up, smooth(0, 0.06, level)),
      glow('the gate', h.uGate.value.y),
    ];
  },
  'Chillwave Planet': function (h, level) {
    h.above.scene.updateMatrixWorld(true); h.below.scene.updateMatrixWorld(true);
    const m = h.uMoon.value, set = function (o: THREE.Object3D, down: number) { return function (p: THREE.Vector3): void { p.y -= down; p.applyMatrix4(o.matrixWorld); }; };
    return [
      solid('the man', h.above, h.man.children[0], set(h.man.children[0], 1.05)), disc('the moon', m.x, m.y, m.w, level > 0 ? 1 : 0),
      ...h.rocks.map(function (r: { o: THREE.Mesh }, i: number) { return solid('rock ' + i, h.below, r.o, set(r.o, 0)); }),
      glow('the ring', Math.min(1, h.uRing.value.w)),
    ];
  },
  'Solines': function (h, level) {
    const s = h.uSun.value, bubbles = h.scene.children[2], laps = /fract\((\w+) \/ \(26/.exec((bubbles.material as THREE.ShaderMaterial).vertexShader)![1], up = uniforms(bubbles)[laps].value as number;
    return [
      disc('the Sun', s.x, s.y, 1.3 * s.z, smooth(0, 0.1, level)),
      ...h.uLine.value.map(function (l: THREE.Vector4, i: number) { return glow('line ' + i, l.x); }),
      glow('a kick\'s light', h.uRun.value.y),
      glow('the bubbles', smooth(0, 0.25, level), [[0, up / 26 * 0.8 * H]]),
    ];
  },
  'Dancing Cubes': function (h) {
    const turned = function (u: Any) { return function (p: THREE.Vector3): void { const t = u.uTurn.value, a = u.uAt.value; p.multiplyScalar(a.w).applyQuaternion(q.set(t.x, t.y, t.z, t.w)); p.x += a.x; p.y += a.y; p.z += a.z; }; };
    return [solid('the block', h.right, h.block.mesh, turned(h.block)), ...h.small.map(function (c: Any, i: number) { return solid('cube ' + i, h.right.scene.children.includes(c.mesh) ? h.right : h.left, c.mesh, turned(c)); })];
  },
  'Liquid Metal': function (h, level) {
    const at = h.uAt.value, how = h.uHow.value, s = h.uSplash.value, a = s.z, S = s.w, rise = h.uRise.value, here = smooth(0, 0.06, level), basin = uniforms(h.basin.lay).uSeen.value as number, d = h.uDrop.value;
    // the horse: its nose up, turned to where it looks; what is under the metal is not seen
    const horse = solid('the horse', h.stall, h.stall.scene.children[1], function (p) {
      let c = Math.cos(how.y), n = Math.sin(how.y); const x = p.x - 0.10, z = p.z + 0.10; p.set((x * c + z * n + 0.10) * how.x, p.y * how.x, (z * c - x * n - 0.10) * how.x);
      c = Math.cos(at.w); n = Math.sin(at.w); p.set(at.x + p.x * c - p.y * n, at.y + p.x * n + p.y * c, at.z + p.z);
      if (p.z < 0) p.set(0, 0, 1); else onMetal(p);
    });
    horse.at = [metalAt(at.x, at.y, at.z)];
    const up = function (name: string, r: number, high: number): Body { const o = metalAt(s.x - r, 0, 0), e = metalAt(s.x + r, 0, high), outline = outlined([o, [e[0], o[1]], e, [o[0], e[1]]], 0, 0, W, H), whole = area(outline); return { name, whole, px: whole * basin, at: [o], light: false, outline }; };
    const wide = smooth(0.35, 0.7, a) * (1 - smooth(2.4, 2.75, a)), foot = metalAt(0, 0, 0)[1];
    // its shore, in strips: as far in as its lobes can reach
    const strips = Array.from({ length: 16 }, function (_, i): Body {
      const x0 = (i / 8 - 1) * WIDE, x1 = ((i + 1) / 8 - 1) * WIDE, far = Math.max(Math.abs(x0), Math.abs(x1)) / WIDE, up = metalAt(0, UNDER + (SHORE + SIDES * smooth(0.68, 1, far) - UNDER) * rise + LOBES, 0)[1] / H - 0.5;
      return box('the shore ' + i, x0, -0.5, x1, Math.max(up, -0.5), here);
    }), metal = strips.reduce(function (n, b) { return n + b.whole; }, 0);
    // the drop: it comes out of the metal and goes under again
    const ball = d[0], r = ball.z, round = Array.from({ length: 24 }, function (_, i) { return px(ball.x + r * Math.cos(i * Math.PI / 12), ball.y + r * ball.w * Math.sin(i * Math.PI / 12)); }), falls = r > 0 ? outlined(round, 0, foot, W, H) : [], drop = area(falls);
    return there([
      { name: 'the metal', whole: metal, px: metal * here, at: [], light: false }, ...strips, horse,
      up('the crown', S * (1.3 + 1.9 * Math.sqrt(a)), a < 1.6 ? S * 3.4 * Math.pow(Math.max(0, Math.sin(Math.PI * a / 1.6)), 0.8) : 0), up('the column', S * 0.95 * wide, S * 4.6 * Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (a - 0.35) / 2.5))))),
      { name: 'the drop', whole: drop, px: drop * smooth(0, 0.06, level), at: [round[0], round[12]], light: false, outline: falls },
      ...d.slice(1).map(function (b: THREE.Vector4, i: number) { return disc('bead ' + i, b.x, b.y, b.z, smooth(0, 0.06, level)); }),
      ...h.uRing.value.map(function (k: THREE.Vector4, i: number) { const s = k.w > 0 ? smooth(0, 0.3, k.z) * (1 - smooth(2.5, 5.5, k.z)) * Math.exp(-0.55 * k.z) * k.w / 1.9 * rise : 0; return Object.assign(glow('ring ' + i, s), { whole: 100, px: 100 * s }); }),   // (a hundredth of a ring is nothing)
    ]);
  },
  'Zoom Through': function (h, level) {
    return there([
      solid('the telescope', h.inset, h.webb, function (p) { p.applyMatrix4(h.webb.matrix); }), disc('the nebula', WIDE + STAR_X, 0.5 + STAR_Y, 1.2 * REACH * h.uFall.value.w, 1),
      glow('the star', smooth(0, 0.12, level)), glow('the dust', smooth(0, 0.2, level)),
    ]);
  },
  'Iso City': function (h) {
    const club = h.uClub.value, yard = h.uYard.value, plane = h.uPlane.value.elements, track = h.yard.scene.children[0];
    return there([
      solid('the roof', h.club, h.club.scene.children[0], function (p) { p.set(p.x * ROOF, (p.y - 1) * 0.30, p.z * ROOF); inCity(p, club); }),
      ...h.men.map(function (m: Any, i: number) { const u = m.uMan.value; v.set(u.x * ROOF, 0.0215 * u.w, u.y * ROOF); inCity(v, club); return disc('dancer ' + i, v.x, v.y, 0.019 * u.w, 1); }),
      ...h.uLaid.value.map(function (k: number, i: number) { return solid('piece ' + i, h.yard, track, function (p) { p.set(p.x * BROAD * k, p.y * 0.003 * k + 0.03 * (1 - k) - 0.003, p.z * PIECE * 0.488 * k - (i - 1.5) * PIECE); inCity(p, yard); }); }),
      ...h.cars.map(function (c: Any, i: number) { const r = c.uRide.value; return solid('car ' + i, h.yard, c.mesh, function (p) { p.set(p.x * r.y, p.y * r.y, p.z * r.y - r.x); inCity(p, yard); }); }),
      solid('the plane', h.sky, h.sky.scene.children[0], function (p) { const x = p.x, y = p.y, z = p.z; p.set(plane[0] * x + plane[4] * y + plane[8] * z, plane[1] * x + plane[5] * y + plane[9] * z, plane[2] * x + plane[6] * y + plane[10] * z).multiplyScalar(PLANE); inCity(p, h.uSky.value); }),
    ]);
  },
  'Neon Echo': function (h, level) {
    const [wet, car] = h.inset.scene.children, a = h.uFrom.value, b = h.uTo.value, side = h.uSide.value;
    return [
      solid('the cruiser', h.inset, car, parked(h.uCar.value)), solid('its road', h.inset, wet, street(h.uCar.value, 5.4, 1.5, 7), true),
      box('the long tube', Math.min(a.x, b.x) + side, Math.min(a.y, b.y) - 0.02, Math.max(a.x, b.x) + side, Math.max(a.y, b.y) + 0.02, smooth(0, 0.1, level)),
      ...h.uSign.value.map(function (s: THREE.Vector4, i: number) { return box('sign ' + i, s.x - 1.1 * s.z, s.y - 0.9 * s.z, s.x + 1.1 * s.z, s.y + 0.9 * s.z, s.w * smooth(0, 0.1, level)); }),
    ];
  },
};
