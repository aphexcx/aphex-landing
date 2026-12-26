// What of a hint stands where on a screen of 1920 by 1080, reckoned from what it hands the GPU: the real models, turned and placed
// as its vertex shaders do it, seen by its own eye. For the table in hints.test.ts: nothing of a hint is there, elsewhere or
// gone from one frame to the next.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { Scene } from '../src/visualizer/scene';

export const W = 1920, H = 1080;
const WIDE = 0.5 * W / H;

/** One thing of a hint. `whole`: how many pixels of it are in the picture; `px`: that times its opacity; `at`: some points of it, in pixels. A light may come up within a few frames; what is solid may not. */
export interface Body { name: string; whole: number; px: number; at: number[][]; light: boolean }

/** Unpacks the scene's models from live/, as its load() does (its pictures are not asked for). */
export async function unpack(scene: Scene): Promise<void> {
  const stock = (scene as unknown as { stock?: { folder: string; jobs: { [file: string]: Array<(b: Blob) => Promise<void>> } } }).stock;
  if (!stock) return;
  for (const f of Object.keys(stock.jobs)) if (f.endsWith('.bin.gz')) {
    const b = new Blob([fs.readFileSync(path.join(__dirname, '..', '..', 'live', stock.folder, f))]);
    for (const job of stock.jobs[f]) await job(b);
  }
}

type P = [number, number];
/** The outline round some points, and how much of it lies in a box. */
function area(points: P[], x0: number, y0: number, x1: number, y1: number): number {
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
  let sum = 0;
  hull.forEach(function (a, i) { const b = hull[(i + 1) % hull.length]; sum += a[0] * b[1] - a[1] * b[0]; });
  return Math.abs(sum) / 2;
}
const px = function (x: number, y: number): P { return [(x + WIDE) * H, (y + 0.5) * H]; };
function box(name: string, x0: number, y0: number, x1: number, y1: number, opacity: number, light = false): Body {
  const c = [px(x0, y0), px(x1, y0), px(x1, y1), px(x0, y1)];
  const whole = area(c, 0, 0, W, H);
  return { name, whole, px: opacity * whole, at: c, light };
}
function disc(name: string, x: number, y: number, r: number, opacity: number): Body {
  const c = Array.from({ length: 24 }, function (_, i) { return px(x + r * Math.cos(i * Math.PI / 12), y + r * Math.sin(i * Math.PI / 12)); });
  const whole = area(c, 0, 0, W, H);
  return { name, whole, px: opacity * whole, at: [c[0], c[6], c[12]], light: false };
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
  const whole = all.length > 2 ? area(all, Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, W), Math.min(y1, H)) : 0;
  return { name, whole, px: drawn * whole, at: [0, 0.31, 0.62, 0.93].map(function (k) { return all[Math.floor(k * all.length)] || [NaN, NaN]; }), light };
}
const smooth = function (a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A car as FLYTHROUGH's and NEON ECHO's shaders stand it: turned about its own origin, then put at uCar. */
const parked = function (car: THREE.Vector4) { return function (p: THREE.Vector3): void { const c = Math.cos(car.w), s = Math.sin(car.w); p.set(c * p.x + s * p.z + car.x, p.y + car.y, c * p.z - s * p.x + car.z); }; };
const street = function (car: THREE.Vector4, w: number, z: number, d: number) { return function (p: THREE.Vector3): void { p.set(car.x + p.x * w, 0, car.z + z + p.y * d); }; };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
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
  'Neon Echo': function (h, level) {
    const [wet, car] = h.inset.scene.children, a = h.uFrom.value, b = h.uTo.value, side = h.uSide.value;
    return [
      solid('the cruiser', h.inset, car, parked(h.uCar.value)), solid('its road', h.inset, wet, street(h.uCar.value, 5.4, 1.5, 7), true),
      box('the long tube', Math.min(a.x, b.x) + side, Math.min(a.y, b.y) - 0.02, Math.max(a.x, b.x) + side, Math.max(a.y, b.y) + 0.02, smooth(0, 0.1, level)),
      ...h.uSign.value.map(function (s: THREE.Vector4, i: number) { return box('sign ' + i, s.x - 1.1 * s.z, s.y - 0.9 * s.z, s.x + 1.1 * s.z, s.y + 0.9 * s.z, s.w * smooth(0, 0.1, level)); }),
    ];
  },
};
