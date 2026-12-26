// What of a hint stands where on a screen of 1920 by 1080, reckoned from what it hands the GPU: the real models, turned and placed
// as its vertex shaders do it, seen by its own eye. For the table in hints.test.ts: nothing of a hint is there, elsewhere or
// gone from one frame to the next.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { Scene } from '../src/visualizer/scene';

export const W = 1920, H = 1080;
const WIDE = 0.5 * W / H;

/** One thing of a hint. `whole`: how many pixels of it are in the picture; `px`: that times its opacity; `at`: some points of it, in pixels. A light may come up within a few frames; what is solid may not. `turn`: it comes in its turn, and is not always there; `cut`: the share of it that the edge of its part of the screen cuts off in the picture. */
export interface Body { name: string; whole: number; px: number; at: number[][]; light: boolean; turn?: boolean; cut?: number }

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
const v = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion();
/** A solid thing of an inset, by `count` points of it that `point` puts where they stand, seen by the inset's eye, as far as they are in its part of the screen. */
function seen(name: string, inset: Inset, mesh: THREE.Object3D, count: number, point: (i: number, p: THREE.Vector3) => void, light = false): Body {
  const lay = uniforms(inset.lay), part = lay.uPart.value as THREE.Vector4, all: P[] = [];
  for (let i = 0; i < count; i++) {
    point(i, v); v.sub(inset.eye.position);
    if (v.z > -0.1) continue;
    v.applyMatrix4(inset.eye.projectionMatrix);
    all.push(px(part.x + part.z * (v.x * 0.5 + 0.5), part.y + part.w * (v.y * 0.5 + 0.5)));
  }
  const [x0, y0] = px(part.x, part.y), [x1, y1] = px(part.x + part.z, part.y + part.w), drawn = mesh.visible ? lay.uSeen.value as number : 0;
  const whole = all.length > 2 ? area(all, Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, W), Math.min(y1, H)) : 0;
  const cut = all.filter(function (p) { return p[0] > 0 && p[0] < W && p[1] > 0 && p[1] < H && (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1); }).length / Math.max(1, all.length);
  return { name, whole, px: drawn * whole, at: [0, 0.31, 0.62, 0.93].map(function (k) { return all[Math.floor(k * all.length)] || [NaN, NaN]; }), light, cut: light || drawn < 0.02 ? 0 : cut };
}
/** The same by its real corners, put where `place` says. */
function solid(name: string, inset: Inset, mesh: THREE.Object3D, place: (p: THREE.Vector3) => void, light = false): Body {
  const a = (mesh as THREE.Mesh).geometry.getAttribute('position'), step = Math.max(1, Math.floor(a.count / 600));
  return seen(name, inset, mesh, Math.ceil(a.count / step), function (i, p) { place(p.fromBufferAttribute(a, i * step)); }, light);
}
/** Where the scene graph has put a thing. */
const posed = function (o: THREE.Object3D) { return function (p: THREE.Vector3): void { p.applyMatrix4(o.matrixWorld); }; };
const smooth = function (a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Where a hint's own quad stands on the screen: how far from the side, how high, as its vertex shader has it. */
const placed = function (m: THREE.Object3D): number[] { const at = /uHintRes\.x \/ uHintRes\.y [+-] ([\d.]+), ([\d.]+)/.exec(((m as THREE.Mesh).material as THREE.ShaderMaterial).vertexShader)!; return [Number(at[1]), Number(at[2])]; };
/** A car as FLYTHROUGH's and NEON ECHO's shaders stand it: turned about its own origin, then put at uCar. */
const parked = function (car: THREE.Vector4) { return function (p: THREE.Vector3): void { const c = Math.cos(car.w), s = Math.sin(car.w); p.set(c * p.x + s * p.z + car.x, p.y + car.y, c * p.z - s * p.x + car.z); }; };
const street = function (car: THREE.Vector4, w: number, z: number, d: number) { return function (p: THREE.Vector3): void { p.set(car.x + p.x * w, 0, car.z + z + p.y * d); }; };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
/** Things of which some come in their turn: now and then they are not there. */
const there = function (all: Body[]): Body[] { all.forEach(function (b) { b.turn = true; }); return all; };
/** LIQUID METAL's ground, and what stands over it: to the right, into the picture, up. */
const onMetal = function (p: THREE.Vector3): void { const s = Math.sin(0.30), c = Math.cos(0.30), q = p.y, up = p.z; p.set(p.x, -0.435 + s * q + c * up, -5 - c * q + s * up); };
const metalAt = function (x: number, q: number, up: number): P { onMetal(v.set(x, q, up)); return px(v.x / -v.z * 5, v.y / -v.z * 5); };
/** ISO CITY's ways as its eye sees them, from the middle of a thing. */
const inCity = function (p: THREE.Vector3, from: THREE.Vector3): void { const k = Math.SQRT1_2, s = Math.sin(0.60), c = Math.cos(0.60), x = p.x, y = p.y, z = p.z; p.set(from.x + (x - z) * k, from.y - (x + z) * k * s + y * c, from.z + (x + z) * k * c + y * s); };
/** Everything of the hint of this name, as it stands after update(); `level`: what it was told. */
export const BODIES: { [name: string]: (h: Any, level: number) => Body[] } = {
  'Fractal Pyramid': function (h) {
    // (the ends of its belt go round as it turns)
    return h.uAt.value.map(function (a: THREE.Vector4, i: number) {
      const w = 0.42 * a.z * Math.cos(a.w), y = 0.5 * a.y, high = 0.9 * a.z, half = 0.21 * a.z, c = [px(0.5 * a.x - half, y), px(0.5 * a.x, y + high / 2), px(0.5 * a.x + half, y), px(0.5 * a.x, y - high / 2)], whole = area(c, 0, 0, W, H);
      return { name: 'crystal ' + i, whole, px: whole * h.uHow.value[i].y, at: [c[1], px(0.5 * a.x + w / 2, y)], light: false };
    });
  },
  'Galaxy': function (h, level) {
    // (Voyager is seen flat on by an eye of its own: from the picture's upper right corner, in heights of it)
    const a = h.probe.geometry.getAttribute('position'), step = Math.max(1, Math.floor(a.count / 600)), all: P[] = [];
    for (let i = 0; i < a.count; i += step) { v.fromBufferAttribute(a, i).applyMatrix4(h.probe.matrix); all.push(px(WIDE + v.x, 0.5 + v.y)); }
    const [x0, y0] = px(WIDE + h.eye.left, 0.5 + h.eye.bottom), whole = area(all, x0, y0, W, H);
    const cut = all.filter(function (p) { return p[0] > 0 && p[0] < W && p[1] > 0 && p[1] < H && (p[0] < x0 || p[1] < y0); }).length / all.length;
    return [{ name: 'Voyager', whole, px: whole * smooth(0, 0.10, level), at: [0, 0.31, 0.62, 0.93].map(function (k) { return all[Math.floor(k * all.length)]; }), light: false, cut }];
  },
  'Horizon': function (h, level) {
    const e = h.uEclipse.value, k = placed(h.scene.children[0]), x = k[0] - WIDE, y = k[1] - 0.05 * e.w, on = smooth(0, 0.14, level);
    return [disc('the sun', x, y, 0.082, on), disc('the Moon', x + e.x, y + e.y, 0.0865, on), glow('the corona', e.z * on), ...there([glow('a bead', h.uBead.value.y * on)])];
  },
  'Chamber': function (h, level) {
    const k = placed(h.scene.children[0]), rose = disc('the rose', WIDE - k[0], k[1], 0.1445 * 1.07, smooth(0, 0.16, level)), a = h.uWindow.value.x;
    rose.at = [0, 1, 2].map(function (i) { return px(WIDE - k[0] + 0.1445 * Math.cos(a + 2 * i), k[1] + 0.1445 * Math.sin(a + 2 * i)); });
    return [rose, glow('its panes', h.uWindow.value.y / 1.2)];
  },
  'Particles': function (h) {
    const b = h.uBird.value;
    return [glow('the firebird', b.w * (1 - h.uBeats.value.y), [px(b.x, b.y)])];
  },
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
    const at = h.uAt.value, how = h.uHow.value, s = h.uSplash.value, a = s.z, S = s.w, rise = h.uRise.value, here = smooth(0, 0.06, level), basin = uniforms(h.basin.lay).uSeen.value as number, d = h.uDrop.value, hang = h.uHang.value;
    // the horse: its nose up, turned to where it looks; what is under the metal is not seen
    const horse = solid('the horse', h.stall, h.stall.scene.children[1], function (p) {
      let c = Math.cos(how.y), n = Math.sin(how.y); const x = p.x - 0.10, z = p.z + 0.10; p.set((x * c + z * n + 0.10) * how.x, p.y * how.x, (z * c - x * n - 0.10) * how.x);
      c = Math.cos(at.w); n = Math.sin(at.w); p.set(at.x + p.x * c - p.y * n, at.y + p.x * n + p.y * c, at.z + p.z);
      if (p.z < 0) p.set(0, 0, 1); else onMetal(p);
    });
    horse.at = [metalAt(at.x, at.y, at.z)];
    const up = function (name: string, r: number, high: number): Body { const o = metalAt(s.x - r, 0, 0), e = metalAt(s.x + r, 0, high), whole = area([o, [e[0], o[1]], e, [o[0], e[1]]], 0, 0, W, H); return { name, whole, px: whole * basin, at: [o], light: false }; };
    const wide = smooth(0.35, 0.7, a) * (1 - smooth(2.4, 2.75, a)), foot = metalAt(0, 0, 0)[1], shore = Math.max(0, metalAt(0, -0.34 + 0.37 * rise, 0)[1]);
    // the drop: it hangs, falls, and goes under where it meets the metal
    const ball = d[0].z > 0 ? d[0] : hang, r = ball.z * (d[0].z > 0 ? 1 : hang.w), round = Array.from({ length: 24 }, function (_, i) { return px(ball.x + r * Math.cos(i * Math.PI / 12), ball.y + r * (d[0].z > 0 ? ball.w : 1) * Math.sin(i * Math.PI / 12)); }), drop = r > 0 ? area(round, 0, foot, W, H) : 0;
    return there([
      { name: 'the metal', whole: W * shore, px: W * shore * here, at: [], light: false }, horse,
      up('the crown', S * (1.3 + 1.9 * Math.sqrt(a)), a < 1.6 ? S * 3.4 * Math.pow(Math.max(0, Math.sin(Math.PI * a / 1.6)), 0.8) : 0), up('the column', S * 0.95 * wide, S * 4.6 * Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (a - 0.35) / 2.5))))),
      { name: 'the drop', whole: drop, px: drop * smooth(0, 0.06, level), at: [round[0], round[12]], light: false },
      ...d.slice(1).map(function (b: THREE.Vector4, i: number) { return disc('bead ' + i, b.x, b.y, b.z, smooth(0, 0.06, level)); }),
      ...h.uRing.value.map(function (k: THREE.Vector4, i: number) { const s = k.w > 0 ? smooth(0, 0.3, k.z) * (1 - smooth(2.5, 5.5, k.z)) * Math.exp(-0.55 * k.z) * k.w / 1.9 * rise : 0; return Object.assign(glow('ring ' + i, s), { whole: 100, px: 100 * s }); }),   // (a hundredth of a ring is nothing)
    ]);
  },
  'Zoom Through': function (h, level) {
    return there([
      solid('the telescope', h.inset, h.webb, function (p) { p.applyMatrix4(h.webb.matrix); }), disc('the nebula', WIDE - 0.155, 0.355, 0.2 * h.uFall.value.w, 1),
      glow('the star', smooth(0, 0.12, level)), glow('the dust', smooth(0, 0.2, level)),
    ]);
  },
  'Iso City': function (h) {
    const club = h.uClub.value, yard = h.uYard.value, plane = h.uPlane.value.elements, track = h.yard.scene.children[0];
    return there([
      solid('the roof', h.club, h.club.scene.children[0], function (p) { p.set(p.x * 0.128, (p.y - 1) * 0.30, p.z * 0.128); inCity(p, club); }),
      ...h.men.map(function (m: Any, i: number) { const u = m.uMan.value; v.set(u.x * 0.128, 0.04 * u.w, u.y * 0.128); inCity(v, club); return disc('dancer ' + i, v.x, v.y, 0.036 * u.w, 1); }),
      ...h.uLaid.value.map(function (k: number, i: number) { return solid('piece ' + i, h.yard, track, function (p) { p.set(p.x * 0.040 * k, p.y * 0.006 * k + 0.10 * (1 - k) - 0.006, p.z * 0.07564 * k - (i - 2.5) * 0.155); inCity(p, yard); }); }),
      ...h.cars.map(function (c: Any, i: number) { const r = c.uRide.value; return solid('car ' + i, h.yard, c.mesh, function (p) { p.set(p.x * r.y, p.y * r.y, p.z * r.y - r.x); inCity(p, yard); }); }),
      solid('the plane', h.sky, h.sky.scene.children[0], function (p) { const x = p.x, y = p.y, z = p.z; p.set(plane[0] * x + plane[4] * y + plane[8] * z, plane[1] * x + plane[5] * y + plane[9] * z, plane[2] * x + plane[6] * y + plane[10] * z).multiplyScalar(0.360); inCity(p, h.uSky.value); }),
    ]);
  },
  'Logo Tunnel': function (h, level) {
    h.pod.scene.updateMatrixWorld(true);
    return there([
      ...h.swim.map(function (w: Any, i: number) {
        // (bent as WHALE_SWIM bends them)
        return solid(i ? 'the calf' : 'the whale', h.pod, w.mesh, function (p) { const s = 0.5 - p.z, k = w.stroke.value; p.y += (0.008 + 0.075 * s * s) * Math.sin(k - 3 * s) - 0.012 * Math.sin(k); p.applyMatrix4(w.mesh.matrixWorld); });
      }),
      glow('a hoop', h.uHoop.value.y / 0.6), glow('the light from above', smooth(0, 0.5, level)),
    ]);
  },
  'Sign': function (h) {
    h.corner.scene.updateMatrixWorld(true); h.crowd.scene.updateMatrixWorld(true);
    const [face, body, coat, post] = h.sign.children, g = coat.geometry, root = g.getAttribute('aRoot'), dir = g.getAttribute('aDir'), own = g.getAttribute('aP'), swing = h.uSwing.value, step = Math.floor(root.count / 300);
    return [
      solid('the sign', h.corner, body, posed(body)), solid('its face', h.corner, face, posed(face)), solid('its pole', h.corner, post, posed(post)),
      seen('its fur', h.corner, coat, 300, function (i, p) { const k = i * step, L = own.getX(k); p.fromBufferAttribute(dir, k).multiplyScalar(L).add(v2.fromBufferAttribute(root, k)); p.x += swing.x * 9 * L; p.y += swing.y * 9 * L; p.applyMatrix4(coat.matrixWorld); }),
      ...h.totems.flatMap(function (t: Any, i: number) { const [thing, stick] = t.all.children; return [solid(i ? 'the gnome' : 'the duck', h.crowd, thing, posed(thing)), solid(i ? 'the gnome\'s stick' : 'the duck\'s stick', h.crowd, stick, posed(stick))]; }),
    ];
  },
  'Cyber Fuji': function (h) {
    for (const i of [h.place, h.branch, h.thrown]) i.scene.updateMatrixWorld(true);
    const [wood, blossom] = h.bough.children, g = blossom.geometry, twig = g.getAttribute('position'), at = g.getAttribute('aAt'), turn = g.getAttribute('aTurn'), lake = h.uLake.value, deep = W * H * Math.max(0, lake.x + 0.5);
    return there([
      solid('Fuji', h.place, h.fuji, posed(h.fuji)), { name: 'the lake', whole: deep, px: deep * lake.y, at: [], light: false },
      solid('the bough', h.branch, wood, posed(wood)),
      seen('its blossom', h.branch, blossom, 90 * g.instanceCount, function (i, p) { const j = Math.floor(i / 90); p.fromBufferAttribute(twig, Math.floor(i % 90 * twig.count / 90)).applyQuaternion(q.set(turn.getX(j), turn.getY(j), turn.getZ(j), turn.getW(j))).multiplyScalar(at.getW(j)); p.x += at.getX(j); p.y += at.getY(j); p.z += at.getZ(j); p.applyMatrix4(blossom.matrixWorld); }),
      solid('the stone', h.thrown, h.stone, posed(h.stone)),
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
