// How the window is made, as a joiner makes it: a moulding's section (Cut) run round each light of glass, its corners mitred;
// the frame's flat faces; the sill's board with its round nose; the ironwork; and the plaster of the deep opening in the wall.
//
// Every surface knows its own grain (uv: along the wood and across it, in room units) and how it has worn (aHow: x where
// hands and years rub it bare, on what stands out; y where dirt lies and light does not reach, in what lies back).

import * as THREE from 'three';
import { BAR, hash, POST, WIN } from './contract';

/** The rail under the glass, over the sill; and how far in front of the glass the wood's face stands. */
export const RAIL = 0.20, FACE = 0.34;
/** The sashes' own wood: how wide it is round their glass, how thick, and the gap they swing in. */
export const SASH = 0.24, THICK = 0.12, GAP = 0.02;
/** The opening in the wall: half its width, its head, how deep it is, and where the wall behind the curtains lies. */
export const ALCOVE = 10.55, HEAD = 5.35, DEEP = 4.75, BACK = 0.22;
export const SILL_NOSE = 4.95;
/** The curtains' rod: its height, how far from the glass. */
export const ROD_Y = 4.60, ROD_Z = 1.6;

/** A point of a section: a (across), b (towards the room), the way it faces, how worn, how deep in a corner, the way along. */
interface Cut { a: number; b: number; na: number; nb: number; worn: number; dirt: number; s: number }

/**
 * A section from its corners [a, b, radius]: straight from one to the next, each corner rounded (radius 0: sharp). `face` 1:
 * it faces the left of its way, -1 the right. What stands out is worn, what lies back is dirty.
 */
export function section(corners: number[][], face: number, steps = 6): Cut[] {
  const out: Cut[] = [];
  let s = 0, pa = corners[0][0], pb = corners[0][1];
  const put = function (a: number, b: number, na: number, nb: number, worn: number, dirt: number): void {
    s += Math.hypot(a - pa, b - pb); pa = a; pb = b;
    out.push({ a, b, na: na * face, nb: nb * face, worn, dirt, s });
  };
  const way = function (p: number[], q: number[]): number[] { const l = Math.max(1e-6, Math.hypot(q[0] - p[0], q[1] - p[1])); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l, l]; };
  corners.forEach(function (c, i) {
    const u = i ? way(corners[i - 1], c) : null, w = i < corners.length - 1 ? way(c, corners[i + 1]) : null;
    if (!u || !w) { const d = (u || w)!; put(c[0], c[1], -d[1], d[0], 0, 0); return; }
    const turn = u[0] * w[1] - u[1] * w[0], out_ = turn * face < 0;    // it turns away from the way it faces: it stands out
    const half = Math.abs(Math.atan2(turn, u[0] * w[0] + u[1] * w[1])) / 2, r = Math.min(c[2] || 0, 0.49 * Math.min(u[2], w[2]) / Math.max(1e-3, Math.tan(half)));
    if (r < 1e-4) { put(c[0], c[1], -u[1], u[0], out_ ? 1 : 0, out_ ? 0 : 1); put(c[0], c[1], -w[1], w[0], out_ ? 1 : 0, out_ ? 0 : 1); return; }
    const back = r * Math.tan(half), a0 = Math.atan2(u[1], u[0]), da = 2 * half * Math.sign(turn), side = Math.sign(turn);
    const ma = c[0] - u[0] * back - u[1] * r * side, mb = c[1] - u[1] * back + u[0] * r * side;
    for (let k = 0; k <= steps; k++) {
      const t = a0 + da * k / steps, ease = Math.sin(Math.PI * k / steps) * Math.min(1, 0.4 + half);
      put(ma + Math.sin(t) * r * side, mb - Math.cos(t) * r * side, -Math.sin(t), Math.cos(t), out_ ? ease : 0, out_ ? 0 : ease);
    }
  });
  return out;
}

export class Build {
  private pos: number[] = []; private nor: number[] = []; private tex: number[] = []; private part: number[] = []; private how: number[] = []; private idx: number[] = [];
  private pieces = 0;
  get count(): number { return this.pos.length / 3; }
  /** The next piece of wood: where in the plank it was cut. */
  plank(): number[] { const k = ++this.pieces; return [hash(k * 1.7) * 7.4, hash(k * 3.1 + 4) * 7.4]; }
  vert(p: number[], n: number[], u: number, v: number, part = 0, worn = 0, dirt = 0): number {
    const l = Math.max(1e-6, Math.hypot(n[0], n[1], n[2]));
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0] / l, n[1] / l, n[2] / l); this.tex.push(u, v); this.part.push(part); this.how.push(worn, dirt);
    return this.pos.length / 3 - 1;
  }
  /** Rows of `across` places each, `rows` of them, from vert number `at`: the faces between. */
  sheet(at: number, across: number, rows: number, closed = false): void {
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < across - (closed ? 0 : 1); i++) {
      const a = at + j * across + i, b = at + j * across + (i + 1) % across;
      this.idx.push(a, b, b + across, a, b + across, a + across);
    }
  }
  /** A section run round an opening x0..x1, y0..y1: `a` goes outwards from it, `b` is z. Each side is a piece of wood of its own. */
  round(x0: number, x1: number, y0: number, y1: number, cut: Cut[], part = 0, sides = [0, 1, 2, 3]): void {
    for (const side of sides) {
      const flat = side % 2 === 0, long = flat ? x1 - x0 : y1 - y0, o = side === 0 ? [0, -1] : side === 1 ? [1, 0] : side === 2 ? [0, 1] : [-1, 0], [pu, pv] = this.plank();
      const stops = this.stops(long), at = this.count;
      for (const t of stops) for (const c of cut) {
        const l = -c.a + t * (long + 2 * c.a), end = Math.min(t * long, (1 - t) * long);
        const x = flat ? x0 + l : side === 1 ? x1 + c.a : x0 - c.a, y = flat ? (side === 0 ? y0 - c.a : y1 + c.a) : y0 + l;
        this.vert([x, y, c.b], [o[0] * c.na, o[1] * c.na, c.nb], pu + l, pv + c.s, part, c.worn, Math.min(1, c.dirt + 0.7 * Math.exp(-end / 0.10)));
      }
      this.sheet(at, cut.length, stops.length);
    }
  }
  /** Where along a piece its places lie: close together at its ends, where the light fails. */
  private stops(long: number): number[] {
    const o = [0], n = Math.max(3, Math.ceil(long / 0.8));
    for (const e of [0.06, 0.16, 0.36]) o.push(e / long);
    for (let i = 1; i < n; i++) { const t = i / n; if (t * long > 0.45 && (1 - t) * long > 0.45) o.push(t); }
    for (const e of [0.36, 0.16, 0.06]) o.push(1 - e / long);
    o.push(1);
    return o;
  }
  /** A section run straight along x (`a` is y) or along y (`a` is x), from `from` to `to`; b is z. */
  run(along: 'x' | 'y', from: number, to: number, at0: number, cut: Cut[], part = 0): void {
    const stops = this.stops(to - from), at = this.count, [pu, pv] = this.plank();
    for (const t of stops) for (const c of cut) {
      const l = from + t * (to - from);
      this.vert(along === 'x' ? [l, at0 + c.a, c.b] : [at0 + c.a, l, c.b], along === 'x' ? [0, c.na, c.nb] : [c.na, 0, c.nb], pu + l, pv + c.s, part, c.worn, c.dirt);
    }
    this.sheet(at, cut.length, stops.length);
  }
  /** A round bar through the points of `way`, as thick at each as `thick` says: a rod, a lever, a ring. */
  bar(way: number[][], thick: (t: number) => number, part = 0, sides = 14, flat = 1): void {
    const at = this.count, V = way.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); }), n = V.length;
    const up = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), nor = new THREE.Vector3();
    let s = 0;
    for (let j = 0; j < n; j++) {
      dir.copy(V[Math.min(n - 1, j + 1)]).sub(V[Math.max(0, j - 1)]).normalize();
      if (j === 0) up.set(Math.abs(dir.z) < 0.9 ? 0 : 1, 0, Math.abs(dir.z) < 0.9 ? 1 : 0);
      side.crossVectors(dir, up).normalize(); up.crossVectors(side, dir).normalize();
      if (j) s += V[j].distanceTo(V[j - 1]);
      const r = Math.max(1e-4, thick(j / (n - 1)));
      for (let i = 0; i < sides; i++) {
        const a = i / sides * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
        nor.set(0, 0, 0).addScaledVector(side, c * flat).addScaledVector(up, q);
        this.vert([V[j].x + (side.x * c + up.x * q * flat) * r, V[j].y + (side.y * c + up.y * q * flat) * r, V[j].z + (side.z * c + up.z * q * flat) * r], [nor.x, nor.y, nor.z], s, i / sides, part);
      }
    }
    this.sheet(at, sides, n, true);
  }
  /** A turned thing: [radius, height] from below up, round a line through (x, z) from height y; `axis` z: it points into the room. */
  turned(x: number, y: number, z: number, line: number[][], part = 0, axis: 'y' | 'z' = 'y', sides = 20): void {
    const at = this.count;
    line.forEach(function (this: Build, p, j) {
      const a = line[Math.max(0, j - 1)], b = line[Math.min(line.length - 1, j + 1)], nr = b[1] - a[1], nh = a[0] - b[0];
      for (let i = 0; i < sides; i++) {
        const t = i / sides * Math.PI * 2, c = Math.cos(t), q = Math.sin(t);
        if (axis === 'y') this.vert([x + c * p[0], y + p[1], z + q * p[0]], [c * nr, nh, q * nr], p[1], i / sides, part);
        else this.vert([x + c * p[0], y + q * p[0], z + p[1]], [c * nr, q * nr, nh], p[1], i / sides, part);
      }
    }, this);
    this.sheet(at, sides, line.length, true);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), f = function (a: number[], n: number): THREE.BufferAttribute { return new THREE.Float32BufferAttribute(a, n); };
    g.setAttribute('position', f(this.pos, 3)); g.setAttribute('normal', f(this.nor, 3)); g.setAttribute('uv', f(this.tex, 2));
    g.setAttribute('aPart', f(this.part, 1)); g.setAttribute('aHow', f(this.how, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** The lights: left, right, bottom, top of each one's glass; the last two are the openings the sashes stand in. */
const LOW = WIN[2] + RAIL, IN = POST - 0.2, OUT = POST + 0.2, UNDER = BAR - 0.14, OVER_ = BAR + 0.14;
const FIXED = [[-IN, IN, LOW, UNDER], [-IN, IN, OVER_, WIN[3]], [OUT, WIN[1], OVER_, WIN[3]], [WIN[0], -OUT, OVER_, WIN[3]]];
/** The sash's own glass, on the right side. */
export const SASH_GLASS = [OUT + GAP + SASH, WIN[1] - GAP - SASH, LOW + GAP + SASH, UNDER - GAP - SASH];

export function frame(): THREE.BufferGeometry {
  const w = new Build();
  // round each fixed light: a glazing bead against the glass, a quarter round, a fillet, and the frame's face
  const bead = section([[0, -0.04, 0], [0, 0.045, 0.012], [0.026, 0.075, 0.016], [0.026, 0.115, 0.006], [0.048, 0.115, 0.006], [0.048, 0.255, 0.060], [0.112, 0.255, 0.006], [0.112, FACE, 0.018], [0.14, FACE, 0]], 1);
  for (const l of FIXED) w.round(l[0], l[1], l[2], l[3], bead);
  // the openings of the casements: a stop they shut against, and a rounded edge
  const stop = section([[-0.08, -0.34, 0], [-0.08, -THICK - 0.03, 0.01], [0, -THICK - 0.03, 0.008], [0, FACE, 0.030], [0.14, FACE, 0]], 1);
  w.round(OUT, WIN[1], LOW, UNDER, stop); w.round(WIN[0], -OUT, LOW, UNDER, stop);
  // down the middle of each post a bead between two quirks; under the glass a rail with a slope that sheds the water
  const post = section([[-0.06, FACE, 0], [-0.042, FACE, 0.006], [-0.036, FACE - 0.022, 0.004], [-0.030, FACE, 0.004], [-0.018, FACE + 0.026, 0.016], [0.018, FACE + 0.026, 0.016], [0.030, FACE, 0.004], [0.036, FACE - 0.022, 0.004], [0.042, FACE, 0.006], [0.06, FACE, 0]], 1, 4);
  for (const s of [-1, 1]) w.run('y', WIN[2] - 0.05, WIN[3] + 0.14, s * POST, post);
  w.run('x', WIN[0], WIN[1], LOW, section([[-0.14, FACE, 0], [-0.17, FACE, 0.01], [-0.17, FACE + 0.05, 0.02], [-0.30, FACE + 0.05, 0]], -1));
  // the casing round it all, over the plaster
  w.round(WIN[0], WIN[1], WIN[2] - 0.2, WIN[3], section([[0.14, FACE, 0], [0.20, FACE, 0.008], [0.20, FACE + 0.035, 0.010], [0.46, FACE + 0.035, 0.012], [0.48, FACE + 0.075, 0.018], [0.60, FACE + 0.075, 0.030], [0.60, 0.05, 0]], 1), 0, [1, 2, 3]);
  // the sashes: a bead, a round and a flat, and their outer edge
  const sash = section([[0, -THICK, 0], [0, 0.030, 0.008], [0.022, 0.052, 0.012], [0.022, 0.066, 0.004], [0.036, 0.066, 0.004], [0.036, THICK, 0.034], [SASH, THICK, 0.022], [SASH, -THICK, 0.012], [0, -THICK, 0]], 1);
  const g = SASH_GLASS;
  w.round(g[0], g[1], g[2], g[3], sash, 1); w.round(-g[1], -g[0], g[2], g[3], sash, -1);
  return w.geometry();
}

/** The sill: two old boards joined along their length, a round nose, and a small cove under it. */
export function sill(): THREE.BufferGeometry {
  const w = new Build(), y = WIN[2], wide = ALCOVE + 0.75, at = w.count, line = section([[0.20, y, 0], [2.78, y, 0], [SILL_NOSE, y, 0.17], [SILL_NOSE, y - 0.42, 0.13], [SILL_NOSE - 0.22, y - 0.42, 0.02], [SILL_NOSE - 0.22, y - 0.50, 0.02], [SILL_NOSE - 0.30, y - 0.62, 0.05], [SILL_NOSE - 0.34, y - 0.62, 0]], 1, 10);
  const n = 96;
  for (let i = 0; i <= n; i++) for (const c of line) w.vert([-wide + 2 * wide * i / n, c.b, c.a], [0, c.nb, c.na], -wide + 2 * wide * i / n, c.s, 0, c.worn, c.dirt);
  w.sheet(at, line.length, n + 1);
  return w.geometry();
}

/** The plaster: the wall behind the curtains, the sides and the head of the deep opening, the wall of the room round it. */
export function plaster(): THREE.BufferGeometry {
  const w = new Build();
  w.round(-ALCOVE, ALCOVE, WIN[2] - 0.1, HEAD, section([[-0.45, BACK, 0], [0, BACK, 0.10], [0.28, DEEP, 0.28], [7, DEEP, 0]], 1, 8), 0, [1, 2, 3]);
  for (const s of [-1, 1]) w.run('y', WIN[2] - 0.1, HEAD - 0.4, s * (WIN[1] + 1.1), section([[-0.62, BACK, 0], [0.62, BACK, 0]], 1));
  w.run('x', -17, 17, -7.5, section([[-4, DEEP - 0.05, 0], [2.75, DEEP - 0.05, 0]], 1));
  return w.geometry();
}

/** Brass and iron: the hinges, a fastener on each sash and its stay along the rail, the curtains' rod and rings (at |x| each). */
export function metal(rings: number[][]): THREE.BufferGeometry {
  const w = new Build(), g = SASH_GLASS;
  for (const s of [-1, 1]) {
    for (const y of [LOW + 0.75, (LOW + UNDER) / 2, UNDER - 0.75]) {
      w.turned(s * (WIN[1] - 0.002), y - 0.30, THICK + 0.045, [[0.001, -0.05], [0.026, -0.045], [0.034, -0.025], [0.022, -0.004], [0.044, 0], [0.046, 0.19], [0.040, 0.194], [0.046, 0.198], [0.046, 0.40], [0.040, 0.404], [0.046, 0.408], [0.044, 0.60], [0.022, 0.604], [0.034, 0.625], [0.026, 0.645], [0.001, 0.65]]);
      const x = s * (WIN[1] - GAP - 0.11);
      w.bar([[x, y - 0.29, THICK + 0.004], [x, y - 0.28, THICK + 0.004], [x, y + 0.28, THICK + 0.004], [x, y + 0.29, THICK + 0.004]], function () { return 0.085; }, s, 4, 0.16);
    }
    // the fastener: a plate, a boss, and a lever that ends in a curl
    const x = s * (g[0] - 0.105), y = -0.55, z = THICK;
    w.bar([-0.30, -0.27, -0.22, 0.22, 0.27, 0.30].map(function (d) { return [x, y + d, z + 0.004]; }), function (t) { return 0.075 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t * 2 - 1), 6))) + 0.002; }, s, 16, 0.22);
    w.turned(x, y + 0.08, z, [[0.060, 0], [0.060, 0.02], [0.044, 0.035], [0.040, 0.085], [0.050, 0.10], [0.050, 0.125], [0.030, 0.14], [0.001, 0.145]], s, 'z');
    const lever: number[][] = [];
    for (let i = 0; i <= 34; i++) { const t = i / 34, c = Math.max(0, t - 0.72) / 0.28, a = c * 4.4; lever.push([x + s * (0.02 * Math.sin(t * 5) + 0.075 * (1 - Math.cos(a)) * (1 - 0.45 * c)), y + 0.08 - 0.62 * Math.min(t, 0.72) / 0.72 - 0.075 * Math.sin(a) * (1 - 0.45 * c), z + 0.105 + 0.045 * Math.sin(Math.PI * Math.min(1, t / 0.72))]); }
    w.bar(lever, function (t) { return 0.040 - 0.020 * t; }, s, 12);
    // the stay: a flat bar with a knob, on two pins along the bottom rail
    const ys = g[2] - 0.115, a = g[0] + 0.25, b = a + 1.9, stay: number[][] = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; stay.push([s * (a + (b - a) * t), ys + 0.05 * Math.max(0, t - 0.9) * 10, z + 0.075]); }
    w.bar(stay, function (t) { return t < 0.9 ? 0.032 : 0.024; }, s, 10, 0.45);
    w.turned(s * b, ys + 0.03, z + 0.075, [[0.001, 0], [0.03, 0.008], [0.044, 0.04], [0.03, 0.075], [0.001, 0.085]], s);
    for (const p of [a + 0.1, a + 1.45]) w.turned(s * p, ys, z, [[0.045, 0], [0.045, 0.016], [0.018, 0.024], [0.016, 0.10], [0.028, 0.105], [0.022, 0.125], [0.001, 0.13]], s, 'z', 14);
  }
  w.bar([[-ALCOVE - 0.1, ROD_Y, ROD_Z], [-3, ROD_Y - 0.03, ROD_Z], [3, ROD_Y - 0.03, ROD_Z], [ALCOVE + 0.1, ROD_Y, ROD_Z]], function () { return 0.085; }, 0, 24);
  for (const s of [-1, 1]) w.turned(s * (ALCOVE - 0.02), ROD_Y - 0.0, ROD_Z, [[0.001, -0.19], [0.19, -0.18], [0.20, 0], [0.19, 0.18], [0.001, 0.19]], 0);
  for (const r of rings) {
    const way: number[][] = [], lean = 0.25 * (hash(r[0] * 9.1) - 0.5);
    for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, c = Math.cos(a) * 0.17; way.push([r[0] + lean * c, ROD_Y - 0.062 + Math.sin(a) * 0.17, r[1] + c]); }
    w.bar(way, function () { return 0.020; }, 0, 10);
    w.turned(r[0], ROD_Y - 0.33, r[1], [[0.001, 0], [0.020, 0.012], [0.028, 0.05], [0.014, 0.09], [0.012, 0.12]], 0, 'y', 10);
  }
  return w.geometry();
}

/** The sashes' panes, seen only when they stand open: shut, the window's own glass is drawn (glass.ts). */
export function panes(): THREE.BufferGeometry {
  const w = new Build(), g = SASH_GLASS;
  for (const s of [-1, 1]) {
    const at = w.count;
    for (const y of [g[2] - 0.02, g[3] + 0.02]) for (const x of [g[0] - 0.02, g[1] + 0.02]) w.vert([s * x, y, 0], [0, 0, 1], x, y, s);
    w.sheet(at, 2, 2);
  }
  return w.geometry();
}
