// The word as a finger writes it in the mist: the logo's own shapes (LETTERS), each one stroke of a fingertip, the A two. The ends are
// round where the finger was put down and lifted, the edges are not quite straight, and each place knows when it is written.

import * as THREE from 'three';
import { LETTERS } from '../../logo';
import { c01, hash, lerp, WORD_W, WORD_Y } from './contract';

/**
 * The A is one polygon of six corners, and a hand writes it in two strokes: the left leg from the top down, then the right one.
 * Each leg goes on up to the letter's other side: together they have the logo's outline. The finger comes down for the second one a little
 * lower, on what the first has cleared (LATER, logo units), so that one sees where it goes over the other.
 */
const LATER = 18;
function legs(a: number[][]): number[][][] {
  const [left, top, right, rightIn, crotch, leftIn] = a, up = function (from: number[], end: number[]): number[] {   // where the line from a foot through the crotch meets the other side
    const u = [crotch[0] - from[0], crotch[1] - from[1]], v = [end[0] - top[0], end[1] - top[1]], k = ((top[0] - from[0]) * v[1] - (top[1] - from[1]) * v[0]) / (u[0] * v[1] - u[1] * v[0]);
    return [from[0] + u[0] * k, from[1] + u[1] * k];
  };
  const on = function (p: number[], q: number[]): number[] { const k = LATER / Math.hypot(q[0] - p[0], q[1] - p[1]); return [lerp(p[0], q[0], k), lerp(p[1], q[1], k)]; };
  return [[top, up(leftIn, right), leftIn, left], [on(up(rightIn, left), rightIn), on(top, right), right, rightIn]];
}
/** The strokes in the order a finger writes them: LETTERS' polygons, flat, and the A's two legs. */
const BARS: number[][][] = LETTERS.reduce(function (all: number[][][], l) { return all.concat(l.length === 1 ? legs(l[0]) : l); }, []);
export const STROKES = BARS.length;
/** The part of its turn a stroke takes: then the finger is up. */
const DOWN = 0.82;
/** One logo unit on the glass; the picture's size (the logo's box, 1200 by 300, and MORE all round it: strokeAt() in glass.ts reads it so); how far off an edge the distance still counts. */
const K = WORD_W / 600, W = 1024, H = 256, REACH = 60;
export const MORE = [40, 10];

/** How round the corners are, in logo units (a bar is 48 thick): a bar's, and those of the A, whose legs are thinner at the top. */
const ROUND = 17, ROUND_A = 15;
/** A polygon with each side moved inwards by r. */
function inset(b: number[][], r: number): number[][] {
  const n = b.length;
  let area = 0;
  b.forEach(function (p, i) { const q = b[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; });
  const s = area > 0 ? 1 : -1;
  const side = b.map(function (p, i) { const q = b[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); return [p[0] - s * dy / l * r, p[1] + s * dx / l * r, dx, dy]; });
  return side.map(function (e, i) {
    const d = side[(i + n - 1) % n], k = d[2] * e[3] - d[3] * e[2], t = ((e[0] - d[0]) * e[3] - (e[1] - d[1]) * e[2]) / k;
    return [d[0] + d[2] * t, d[1] + d[3] * t];
  });
}
/** How far (x, y) is from a polygon's edge: under 0 inside. */
function toEdge(b: number[][], x: number, y: number): number {
  let d = Infinity, inside = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
    const ax = b[j][0], ay = b[j][1], bx = b[i][0], by = b[i][1], ex = bx - ax, ey = by - ay, t = c01(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    const px = ax + ex * t - x, py = ay + ey * t - y;
    d = Math.min(d, px * px + py * py);
    if ((by > y) !== (ay > y) && x < (ax - bx) * (y - by) / (ay - by) + bx) inside = !inside;
  }
  return inside ? -Math.sqrt(d) : Math.sqrt(d);
}
/** The way the finger's middle goes in a stroke. */
function wayOf(b: number[][]): number[][] {
  const mid = function (p: number[], q: number[]): number[] { return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
  return b[1][0] - b[0][0] > b[2][1] - b[1][1] ? [mid(b[0], b[3]), mid(b[1], b[2])] : [mid(b[0], b[1]), mid(b[2], b[3])];
}
const ANY = Float32Array.from({ length: 1024 }, function (_, i) { return hash(i) * 2 - 1; });
function noise(x: number): number { const i = Math.floor(x), f = x - i; return lerp(ANY[i & 1023], ANY[(i + 1) & 1023], f * f * (3 - 2 * f)); }

let made: THREE.DataTexture | null = null;
/**
 * Over the logo's box and a little more: red the distance to the strokes' edge (logo units, under 0 inside), green when the finger comes past
 * here (0..1 over the whole word), blue the fine lines a fingertip leaves along its way (0..1). In two layers, one above the
 * other, the strokes by turns: two that cross or meet (the A's, the X's) follow each other, so that each keeps its own edge and
 * lines there (strokeAt() in glass.ts lays the later one over the other).
 */
export function strokeTexture(): THREE.DataTexture {
  if (made) return made;
  const data = new Uint16Array(W * H * 2 * 4), half = THREE.DataUtils.toHalfFloat;
  const strokes = BARS.map(function (b, i) {
    const r = i < 2 ? ROUND_A : Math.min(ROUND, Math.min(b[1][0] - b[0][0], 48) * 0.36), xs = b.map(function (q) { return q[0]; }), ys = b.map(function (q) { return q[1]; });
    const way = wayOf(b), long = Math.hypot(way[1][0] - way[0][0], way[1][1] - way[0][1]);
    return { i, r, long, from: way[0], to: [(way[1][0] - way[0][0]) / long, (way[1][1] - way[0][1]) / long], inner: inset(b, r), box: [Math.min.apply(null, xs), Math.max.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, ys)] };
  });
  for (let layer = 0; layer < 2; layer++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const lx = (x + 0.5) / W * (1200 + 2 * MORE[0]) - MORE[0], ly = 300 + MORE[1] - (y + 0.5) / H * (300 + 2 * MORE[1]), o = ((layer * H + y) * W + x) * 4;
    let best = REACH, at = strokes[layer];
    for (let i = layer; i < strokes.length; i += 2) {
      const s = strokes[i], b = s.box;
      if (Math.max(b[0] - lx, lx - b[1], b[2] - ly, ly - b[3]) > REACH) continue;
      // the hand is not a ruler: each stroke wanders a little, and presses harder here than there
      const n = i * 13.7, px = lx + 2.0 * noise(ly * 0.021 + n) + 0.8 * noise(ly * 0.09 + n), py = ly + 2.4 * noise(lx * 0.013 + n + 5) + 1.0 * noise(lx * 0.07 + n);
      const d = toEdge(s.inner, px, py) - s.r + 1.3 * noise((lx + ly) * 0.031 + n + 9);
      if (d < best) { best = d; at = s; }
    }
    const vx = lx - at.from[0], vy = ly - at.from[1], along = Math.max(0, Math.min(at.long, vx * at.to[0] + vy * at.to[1])), over = Math.max(-1, Math.min(1, (vy * at.to[0] - vx * at.to[1]) / 25));
    // the fingertip is round: the middle of a stroke is written before its sides
    const when = c01((along + 14 * (1 - Math.sqrt(1 - over * over))) / (at.long + 14)), k = over * 6.5 + at.i * 7.3 + 0.5 * noise(along * 0.02);
    const lines = 0.5 + 0.30 * noise(k + 0.4 * noise(along * 0.013 + 3)) + 0.20 * noise(k * 2.7 + 11);
    data[o] = half(best); data[o + 1] = half((at.i + DOWN * when) / STROKES); data[o + 2] = half(c01(lines));
  }
  made = new THREE.DataTexture(data, W, 2 * H, THREE.RGBAFormat, THREE.HalfFloatType);
  made.minFilter = made.magFilter = THREE.LinearFilter;
  made.needsUpdate = true;
  return made;
}

/** The word's lower edges on the glass, where its water gathers and drips: x from, x to, y, and the stroke it belongs to. */
export const LEDGES: number[][] = BARS.reduce(function (all: number[][], b, stroke) {
  const low = Math.max.apply(null, b.map(function (z) { return z[1]; }));
  b.forEach(function (q, i) {
    const r = b[(i + 1) % b.length];
    if (q[1] === r[1] && q[1] === low) all.push([(Math.min(q[0], r[0]) + 9 - 600) * K, (Math.max(q[0], r[0]) - 9 - 600) * K, WORD_Y + (150 - q[1]) * K, stroke]);
  });
  return all;
}, []);
/** Which letter of the word is at x (-1 to 1 over the word), as GLSL: a step in each gap between two. */
export function letterStep(): string {
  const xs = LETTERS.map(function (l) { const x = l.reduce(function (a: number[], b) { return a.concat(b.map(function (q) { return q[0]; })); }, []); return [Math.min.apply(null, x), Math.max.apply(null, x)]; });
  return xs.slice(1).map(function (x, i) { return 'step(' + ((x[0] + xs[i][1]) / 1200 - 1).toFixed(4) + ', x)'; }).join(' + ');
}
