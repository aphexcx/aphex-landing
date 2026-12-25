// How the window cracks and breaks: where the cracks run, when, which pieces they cut, and how a crack and a flying piece
// look.
//
// Window glass breaks from the blow outwards: long cracks run to the wood, bend a little on the way and fork; the short ones
// between them come after, most of them close round the blow. Wood stops a crack: each pane breaks by itself, and only the
// struck one is broken before the drop. The pieces are what the cracks leave between them (piecesOf), so they fit.
//
// A piece in the air is a slab: flat glass, next to nothing to see, and round it the broken edge, as wide as the slab is
// thick and as we see it slantwise. Each stretch of that edge mirrors what lies its way: the sky, the fire, or the dark room,
// and then it is the bottle green of glass seen along itself.

import * as THREE from 'three';
import { BAR, BLOW, hash, lerp, POST, TAU, WIN } from './contract';
import { RAIL, SASH } from './joinery';

/** A crack: the places along its way (x, y), when it comes past each (0 to 1, uAloft.z), and how thick it is there (half, room units). */
export interface Crack { way: number[][]; when: number[]; wide: number[] }
/** A piece of glass: its outline, counterclockwise; when the last crack round it has come; which pane it is of (0: the struck one). */
export interface Piece { edge: number[][]; free: number; pane: number }

/** How the glass is broken: its cracks; the pieces they have cut the struck pane into before the drop; and all that flies at the drop. */
export interface Broken { cracks: Crack[]; standing: Piece[]; pieces: Piece[] }

/** A crack that runs away from the blow: its direction at each distance r, where it begins and ends, and what else begins or ends on it. */
interface Arm { id: number; turn: (r: number) => number; from: number; to: number; joints: number[]; when: (r: number) => number; wide: number; root: Arm | null }

/** When a crack comes that is not there before the drop: any time over 1. */
const THROWN = 9;
/** The panes: left, right, bottom, top of each one's glass, with what the wood hides of it; the struck one first. */
const TUCK = 0.05, IN = POST - 0.2 + TUCK, OUT = POST + 0.2 - TUCK, LOW = WIN[2] + RAIL - TUCK, UNDER = BAR - 0.14 + TUCK, OVER_ = BAR + 0.14 - TUCK, SASHES = SASH + 0.02;
const PANES = [[-IN, IN, LOW, UNDER], [OUT + SASHES, WIN[1] - SASHES + TUCK, LOW + SASHES, UNDER - SASHES], [-WIN[1] + SASHES - TUCK, -OUT - SASHES, LOW + SASHES, UNDER - SASHES],
  [-IN, IN, OVER_, WIN[3] + TUCK], [OUT, WIN[1] + TUCK, OVER_, WIN[3] + TUCK], [-WIN[1] - TUCK, -OUT, OVER_, WIN[3] + TUCK]];

/**
 * The pieces a net of lines cuts the glass into: `links` joins places by their numbers. Whoever comes to a place and always
 * takes the next way on his left walks round one piece; round the whole he walks the other way, and that is no piece.
 */
function piecesOf(at: number[][], links: number[][]): number[][] {
  const ways: number[][] = at.map(function () { return []; }), seen = new Set<string>(), out: number[][] = [];
  for (const l of links) { ways[l[0]].push(l[1]); ways[l[1]].push(l[0]); }
  ways.forEach(function (w, i) { const turn = function (j: number): number { return Math.atan2(at[j][1] - at[i][1], at[j][0] - at[i][0]); }; w.sort(function (a, b) { return turn(a) - turn(b); }); });
  ways.forEach(function (w, i) {
    for (const j of w) {
      if (seen.has(i + '>' + j)) continue;
      const round: number[] = [];
      let a = i, b = j;
      do { seen.add(a + '>' + b); round.push(a); const l = ways[b], next = l[(l.indexOf(a) - 1 + l.length) % l.length]; a = b; b = next; } while (a !== i || b !== j);
      if (area(round.map(function (k) { return at[k]; })) > 1e-7) out.push(round);
    }
  });
  return out;
}
export function area(p: number[][]): number { return p.reduce(function (s, a, i) { const b = p[(i + 1) % p.length]; return s + (a[0] * b[1] - a[1] * b[0]) / 2; }, 0); }

/**
 * One pane breaks: the cracks that run out from `mid` in the directions `turns`, those that join them, and the pieces.
 * `when`: when the crack in direction i has come that share of its way; THROWN: only with the drop.
 */
function star(box: number[], mid: number[], turns: number[], when: (i: number, share: number) => number, rnd: () => number, pane: number): Broken {
  const struck = pane === 0, inBox = function (p: number[], by = 0): boolean { return p[0] > box[0] + by && p[0] < box[1] - by && p[1] > box[2] + by && p[1] < box[3] - by; };
  const placeOf = function (a: Arm, r: number): number[] { const t = a.turn(r); return [mid[0] + Math.cos(t) * r, mid[1] + Math.sin(t) * r]; };
  /** Where a way out from the blow crosses the wood between r0 and r1. */
  const rim = function (a: Arm, r0: number, r1: number): number { const was = inBox(placeOf(a, r0)); for (let i = 0; i < 40; i++) { const r = (r0 + r1) / 2; if (inBox(placeOf(a, r)) === was) r0 = r; else r1 = r; } return (r0 + r1) / 2; };
  const until = function (a: Arm): boolean {
    let r = a.from;
    while (!inBox(placeOf(a, r + 1e-4)) && r < 14) r += 0.05;
    if (r >= 14) return false;
    if (r > a.from) a.from = rim(a, r - 0.05, r);
    while (inBox(placeOf(a, r + 1e-4))) r += 0.05;
    a.to = rim(a, r - 0.05, r);
    return a.to - a.from > 0.25;
  };

  // ---- The long ones: each bends its own way and wanders a little, as a crack does that follows the strain in the glass
  const arms: Arm[] = [];
  turns.forEach(function (t, i) {
    const lean = 0.10 * Math.sin(2 * t + 0.7) + 0.03 * (rnd() - 0.5), p = [rnd() * TAU, rnd() * TAU, rnd() * TAU], big = 0.7 + 0.6 * rnd();
    const turn = function (r: number): number { const near = Math.min(1, r * r) / Math.max(r, 1e-3); return t + lean * Math.min(r, 6) / 3 + near * (0.060 * big * Math.sin(r * 1.2 + p[0]) + 0.020 * Math.sin(r * 3.4 + p[1]) + 0.0045 * Math.sin(r * 12 + p[2])); };
    const a: Arm = { id: i, turn, from: 0, to: 0, joints: [], when: function (r) { return when(i, (r - a.from) / (a.to - a.from)); }, wide: 1, root: null };
    if (until(a)) arms.push(a);
  });
  const closed = inBox(mid);                              // (struck in the middle, they go all the way round; from the wood they are a fan)
  const first = arms.slice(), cells: Array<{ a: Arm; b: Arm; from: number; to: number }> = [];
  first.forEach(function (a, i) {
    if (!closed && i === first.length - 1) return;
    const b = first[(i + 1) % first.length], wrap = i === first.length - 1 ? TAU : 0, most = Math.min(a.to, b.to), wide = b.turn(2) + wrap - a.turn(2);
    const right: Arm = wrap ? Object.assign({}, b, { turn: function (r: number) { return b.turn(r) + wrap; } }) : b;
    const from = Math.max(a.from, b.from);
    // one in two forks on its way, sooner where the next one is far off
    const at = lerp(1.0, 2.6, rnd()) * (wide > 0.45 ? 0.75 : 1.1), forks = rnd() < (wide > 0.45 ? 0.95 : 0.5) && at > from + 0.3 && at < most - 0.9;
    if (!forks) { cells.push({ a, b: right, from, to: most }); return; }
    const left = rnd() < 0.5, parent = left ? a : right, other = left ? right : a, open = 0.34 + 0.24 * rnd(), soon = 0.7 + 0.8 * rnd(), late = 0.03 + 0.22 * rnd();
    const c: Arm = { id: 100 + i, turn: function (r) { const u = open * (1 - Math.exp(-Math.max(r - at, 0) / soon)); return parent.turn(r) * (1 - u) + other.turn(r) * u; }, from: at, to: 0, joints: [], wide: 0.62, root: parent,
      when: function (r) { const w = parent.when(at); return w > 1 ? w : Math.min(0.94, Math.max(w, 0.30) + late + 0.07 * (r - at) / (c.to - at)); } };
    until(c); c.from = at; parent.joints.push(at);
    for (const r of [0.03, 0.07, 0.12, 0.19, 0.28]) { parent.joints.push(at + r); c.joints.push(at + r); }   // (so close together they have to bend alike)
    arms.push(c);
    cells.push({ a, b: right, from, to: at }, { a: left ? a : c, b: left ? c : right, from: at, to: Math.min(left ? a.to : c.to, left ? c.to : right.to) }, { a: left ? c : a, b: left ? right : c, from: at, to: Math.min(left ? c.to : a.to, left ? right.to : c.to) });
  });

  // ---- The short ones from one long one to the next: close together round the blow, hardly any further out
  const short: Array<{ a: Arm; b: Arm; ra: number; rb: number; way: number[][]; when: number }> = [], hair: Crack[] = [];
  for (const c of cells) {
    const tries: number[] = [];
    if (c.from === 0) [0.085, 0.17, 0.30, 0.50, 0.80].forEach(function (r, i) { if (rnd() < [0.8, 0.65, 0.5, 0.34, 0.26][i]) tries.push(r * (0.6 + 0.9 * rnd())); });
    if (rnd() < (struck ? 0.42 : 0.85)) tries.push(lerp(Math.max(c.from + 0.35, 1.2), c.to - 0.3, 0.15 + 0.7 * rnd()));
    // (what is still longer than a hand and a half breaks once more as it is thrown out)
    const seen = tries.length; if (struck) for (const r of [1.0 + 0.7 * rnd(), 2.0 + 0.9 * rnd()]) if (rnd() < 0.75) tries.push(r);
    const last = new Set(tries.slice(seen)); tries.sort(function (x, y) { return x - y; });
    let la = c.from * 1.05 + 0.02, lb = la;
    const gaps: number[][] = [];
    for (const r of tries) {
      const slant = r > 1 ? 0.24 : 0.17, ra = r * (1 + slant * (2 * rnd() - 1)), rb = r * (1 + slant * (2 * rnd() - 1)), sag = r * (rnd() - 0.35) * 0.09, late = rnd();
      if (ra < la * 1.22 || rb < lb * 1.22 || ra > c.to - 0.12 || rb > c.to - 0.12 || r < c.from + 0.12) continue;
      const long = r * Math.abs(c.b.turn(r) - c.a.turn(r)) + Math.abs(rb - ra), n = Math.max(2, Math.ceil(long / 0.10)), way: number[][] = [], flat = 0.8 * (1 - Math.cos((c.b.turn(r) - c.a.turn(r)) / 2));   // (nearly straight: no circle)
      for (let i = 0; i <= n; i++) { const t = i / n, q = lerp(ra, rb, t) * (1 - flat * 4 * t * (1 - t)) + sag * 4 * t * (1 - t) + 0.004 * Math.sin(t * long * 21 + r * 9) * Math.sin(Math.PI * t), d = lerp(c.a.turn(q), c.b.turn(q), t); way.push([mid[0] + Math.cos(d) * q, mid[1] + Math.sin(d) * q]); }
      if (!way.every(function (p) { return inBox(p, 0.1); })) continue;
      c.a.joints.push(ra); c.b.joints.push(rb);
      const both = last.has(r) ? THROWN : Math.max(c.a.when(ra), c.b.when(rb));
      short.push({ a: c.a, b: c.b, ra, rb, way, when: both > 1 ? both : Math.min(0.93, Math.max(both, r > 1 ? 0.55 + 0.33 * late : 0.18) + 0.02 + 0.22 * late) });
      gaps.push([Math.max(la, lb), Math.min(ra, rb)]);
      la = ra; lb = rb;
    }
    gaps.push([Math.max(la, lb), c.to]);
    // and here and there one as thin as a hair that comes to nothing
    if (struck) for (const g of gaps) {
      const at = lerp(g[0], g[1], 0.15 + 0.3 * rnd()), left = rnd() < 0.5, root = left ? c.a : c.b, to = Math.min(g[1] * 0.93, at + 0.5 + 1.1 * rnd()), open = 0.25 + 0.35 * rnd(), soon = 0.35 + 0.5 * rnd(), late = rnd();
      if (g[1] - g[0] < 0.8 || at < 0.7 || to - at < 0.4 || rnd() < 0.35) continue;
      const w: Crack = { way: [], when: [], wide: [] }, n = Math.ceil((to - at) / 0.09), from = Math.min(0.86, Math.max(root.when(at) + 0.05, 0.34 + 0.52 * late));
      for (let i = 0; i <= n; i++) { const r = lerp(at, to, i / n), u = open * (1 - Math.exp(-(r - at) / soon)), d = lerp(c.a.turn(r), c.b.turn(r), left ? u : 1 - u); w.way.push([mid[0] + Math.cos(d) * r, mid[1] + Math.sin(d) * r]); w.when.push(from + 0.05 * i / n); w.wide.push(0.0016 * (1 - 0.8 * i / n)); }
      if (w.way.every(function (p) { return inBox(p); })) { root.joints.push(at); hair.push(w); }
    }
  }

  // and where it was struck many tiny ones, this way and that, that part nothing
  if (struck) for (let i = 0; i < 90; i++) {
    const r = 0.02 + 0.30 * Math.pow(rnd(), 1.6), t = rnd() * TAU, d = t + (rnd() < 0.6 ? 1.57 : 0) + 1.1 * (rnd() - 0.5), l = (0.02 + 0.07 * rnd()) * (0.5 + 2 * r), from = 0.03 + 0.7 * rnd() * (0.3 + 2 * r), x = mid[0] + Math.cos(t) * r, y = mid[1] + Math.sin(t) * r, bow = 0.3 * l * (rnd() - 0.5);
    hair.push({ way: [-1, -0.4, 0.4, 1].map(function (k) { return [x + Math.cos(d) * l * k - Math.sin(d) * bow * (1 - k * k), y + Math.sin(d) * l * k + Math.cos(d) * bow * (1 - k * k)]; }), when: [from, from, from, from], wide: [0.0005, 0.0028, 0.0028, 0.0005] });
  }

  // ---- All of it as one net of places, each there once
  const at: number[][] = [], whens: number[] = [], links: number[][] = [], thrown: number[][] = [], cracks: Crack[] = [], known = new Map<string, number>();
  const put = function (p: number[], w: number): number { at.push(p); whens.push(w); return at.length - 1; };
  const on = function (a: Arm, r: number): number {
    if (r === 0) return on0;
    const k = a.id + ':' + r;
    if (!known.has(k)) known.set(k, put(placeOf(a, r), a.when(r)));
    return known.get(k)!;
  }, on0 = closed ? put(mid.slice(), 0) : -1;
  const rims: number[] = [];
  for (const a of arms) {
    const all = a.joints.concat([a.from, a.to]);
    for (let r = 0.05; r < a.to; r += Math.min(0.13, 0.04 + 0.10 * r)) if (r > a.from && !all.some(function (q) { return Math.abs(q - r) < 0.02; })) all.push(r);   // (all at the same steps: then no two cross)
    all.sort(function (x, y) { return x - y; });
    const way = all.map(function (r, i) { return i === 0 && a.root ? on(a.root, r) : on(a, r); });
    for (let i = 1; i < way.length; i++) if (way[i] !== way[i - 1]) links.push([way[i - 1], way[i]]);
    rims.push(way[way.length - 1]);
    if (!closed && !a.root) rims.push(way[0]);
    if (a.when(a.to) < 1) cracks.push({ way: way.map(function (i) { return at[i]; }), when: all.map(function (r) { return a.when(r); }), wide: all.map(function (r) { return a.wide * 0.0052 / (1 + 0.45 * (r - (closed ? 0 : a.from))); }) });
  }
  for (const s of short) {
    const way = s.way.map(function (p, i) { return i === 0 ? on(s.a, s.ra) : i === s.way.length - 1 ? on(s.b, s.rb) : put(p, s.when); }), n = way.length - 1;
    for (let i = 1; i <= n; i++) (s.when < 1 ? links : thrown).push([way[i - 1], way[i]]);
    if (s.when < 1) cracks.push({ way: way.map(function (i) { return at[i]; }), when: way.map(function (_, i) { return s.when + 0.02 * i / n; }), wide: way.map(function (_, i) { return (0.0036 - 0.0012 * i / n) / (1 + 0.4 * s.ra); }) });
  }
  // the wood round it closes the outer ones
  const W = box[1] - box[0], H = box[3] - box[2];
  const along = function (p: number[]): number { const d = [p[1] - box[2], box[1] - p[0], box[3] - p[1], p[0] - box[0]], s = d.indexOf(Math.min.apply(null, d)); return s === 0 ? p[0] - box[0] : s === 1 ? W + p[1] - box[2] : s === 2 ? W + H + box[1] - p[0] : 2 * W + H + box[3] - p[1]; };
  const edge = rims.concat([put([box[0], box[2]], 0), put([box[1], box[2]], 0), put([box[1], box[3]], 0), put([box[0], box[3]], 0)]).map(function (i) { return [along(at[i]), i]; }).sort(function (a, b) { return a[0] - b[0]; });
  edge.forEach(function (e, i) { links.push([e[1], edge[(i + 1) % edge.length][1]]); });
  const cut = function (l: number[][]): Piece[] { return piecesOf(at, l).map(function (p) { return { edge: p.map(function (i) { return at[i]; }), free: Math.max.apply(null, p.map(function (i) { return whens[i]; })), pane }; }); };
  return { cracks: cracks.concat(hair), standing: struck ? cut(links) : [], pieces: cut(links.concat(thrown)) };
}

/** How the window breaks. The struck pane's cracks are all through at the drop; the others have one or two by then, and break with it. */
export function fracture(): Broken {
  let k = 4243;
  const rnd = function (): number { k = (k * 16807) % 2147483647; return k / 2147483647; };
  for (let i = 0; i < 5; i++) rnd();
  // the struck pane. The first crack is two of them, from the blow to the wood on either side; the others come in no order,
  // and half of them stop on their way and go on some beats later
  const N = 15, ONE = 2, TWO = 9, turns = Array.from({ length: N }, function (_, i) { const j = rnd() - 0.5; return i === ONE ? 0.84 : i === TWO ? 3.80 : (i + 0.60 * j) / N * TAU; });
  const rest = turns.map(function (_, i) { return [rnd(), i]; }).filter(function (q) { return q[1] !== ONE && q[1] !== TWO; }).sort(function (a, b) { return a[0] - b[0]; });
  const plan = turns.map(function (_, i) { const turn = rest.findIndex(function (q) { return q[1] === i; }), from = 0.15 + 0.46 * turn / rest.length, stop = 0.18 + 0.45 * rnd(); return { from, stop, on: rnd() < 0.55 ? from + 0.10 + 0.20 * rnd() : from + 0.02 }; });
  const all = star(PANES[0], BLOW, turns, function (i, s) {
    if (i === ONE || i === TWO) return 0.10 * s;
    const p = plan[i];
    return s < p.stop ? p.from + 0.04 * s / p.stop : Math.min(0.90, p.on + 0.04 + 0.05 * (s - p.stop) / (1 - p.stop));
  }, rnd, 0);
  // the others: the blow goes through the wood and cracks them from there, late, one crack here and one there
  const fans: Array<[number, number[], number, number, number, number[][]]> = [   // which, from where, its first direction, its last, how many, which of them show, and when
    [1, [4.55, 1.25], -1.45, 1.15, 9, [[3, 0.70]]], [2, [-4.55, -0.55], 1.75, 4.45, 9, [[4, 0.74]]], [3, [1.3, 3.05], 0.10, 3.04, 11, [[4, 0.80]]], [4, [4.6, 3.05], 0.06, 1.35, 5, []], [5, [-4.6, 3.05], 1.8, 3.08, 5, []]];
  for (const [pane, from, a, b, n, seen] of fans) {
    const ways = Array.from({ length: n }, function (_, i) { return lerp(a, b, (i + 0.7 * (rnd() - 0.5)) / (n - 1)); });
    const part = star(PANES[pane], from, ways, function (i, s) { const w = seen.find(function (q) { return q[0] === i; }); return w ? w[1] + 0.07 * Math.max(0, Math.min(1, s)) : THROWN; }, rnd, pane);
    all.cracks.push(...part.cracks); all.pieces.push(...part.pieces);
  }
  return all;
}

// ---------------------------------------------------------------------------
// The cracks, drawn on the glass. A crack is a cut through it: we see its line on the near face, its line on the far one a
// little aside, and between them the broken surface itself, a mirror as wide as we stand aside of it and as it leans.
/** The cracks as ribbons. aCrack: which side of the way, how far along it, when it comes past, how thick; aLean: across the way, and its own number. */
export function crackGeometry(cracks: Crack[]): THREE.BufferGeometry {
  const pos: number[] = [], how: number[] = [], lean: number[] = [], idx: number[] = [];
  cracks.forEach(function (c, n) {
    let s = 0;
    c.way.forEach(function (p, i) {
      const a = c.way[Math.max(0, i - 1)], b = c.way[Math.min(c.way.length - 1, i + 1)], l = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1])), at = pos.length / 3;
      if (i) s += Math.hypot(p[0] - a[0], p[1] - a[1]);
      for (const side of [-1, 1]) { pos.push(p[0], p[1], 0); how.push(side, s, c.when[i], c.wide[i]); lean.push(-(b[1] - a[1]) / l, (b[0] - a[0]) / l, hash(n * 3.1 + 0.7)); }
      if (i) idx.push(at - 2, at - 1, at + 1, at - 2, at + 1, at);
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCrack', new THREE.Float32BufferAttribute(how, 4));
  g.setAttribute('aLean', new THREE.Float32BufferAttribute(lean, 3));
  g.setIndex(idx);
  return g;
}
export const CRACK_VS = /* glsl */ `
attribute vec4 aCrack; attribute vec3 aLean;
varying vec2 vG, vA; varying vec4 vC; varying vec3 vL;
void main() {
  float per = 0.5 * uRes.y / (uTan.y * max(uEye.z, 0.3));                // pixels to a unit
  // how it leans: more and less along its way, now to the one side and now to the other; most of all where the blow was
  float hurt = exp(-0.75 * length(position.xy - BLOW)), lean = (0.050 + 0.060 * hurt) * (vnoise(vec2(aCrack.y * 1.1 + aLean.z * 71.0, 3.0)) - 0.5) + (0.020 + 0.030 * hurt) * (vnoise(vec2(aCrack.y * 6.0, aLean.z * 57.0)) - 0.5);
  float deep = (dot(position.xy - uEye.xy, aLean.xy) / max(uEye.z, 0.3) * 0.030 + lean) * per * smoothstep(0.0, 0.0022, aCrack.w);   // where the far line lies, across the near one, in pixels
  float pad = aCrack.w * per + 1.5, x = aCrack.x < 0.0 ? min(deep, 0.0) - pad : max(deep, 0.0) + pad;
  vG = position.xy; vA = aLean.xy; vL = vec3(x, deep, aCrack.w * per); vC = vec4(aCrack.y, aCrack.z, aLean.z, lean);
  gl_Position = projectionMatrix * viewMatrix * vec4(position.xy + aLean.xy * x / per, 0.0, 1.0);
}`;
export const CRACK_FS = /* glsl */ `
uniform sampler2D uView;
uniform float uThrough;
varying vec2 vG, vA; varying vec4 vC; varying vec3 vL;
void main() {
  float s = vC.x, own = vC.z * 83.0, x = vL.x, deep = vL.y, hurt = exp(-0.75 * length(vG - BLOW));
  // the two lines: each hardly a hair, here thicker and there gone
  float thick = vL.z * (0.55 + 0.9 * vnoise(vec2(s * 2.6, own))) + 0.12;
  float near = clamp(0.5 + thick - abs(x), 0.0, 1.0) * min(1.0, 2.0 * thick), far = clamp(0.5 + 0.6 * thick - abs(x - deep), 0.0, 1.0) * min(1.0, 1.2 * thick);
  float face = clamp(0.5 + min(sign(deep) * x, sign(deep) * (deep - x)), 0.0, 1.0) * min(1.0, abs(deep));
  // the broken surface between them mirrors the view from the side. It is curved like the inside of a shell and ribbed, the
  // more the nearer to the blow: so it is light and dark by turns, and catches the light in places
  float k = clamp(x / (abs(deep) > 0.5 ? deep : 0.5), 0.0, 1.0), rib = vnoise(vec2(s * 19.0 + k * 1.5, own)) - 0.5, slow = vnoise(vec2(s * 1.9, own + 9.0)), fast = vnoise(vec2(s * 7.0 - k * 0.8, own + 5.0));
  vec3 d = unit(vec3(vG, 0.0) - uEye), n = unit(vec3(vA, 0.9 * (k - 0.5) + 0.8 * rib + 7.0 * vC.w)), r = reflect(d, n);
  r.z = -abs(r.z) - 0.15;
  vec3 seen = textureLod(uView, clamp(toScreen(plane(r)), 0.02, 0.98), 3.0).rgb;
  vec3 light = uHaze * 0.75 + uGlow * 0.12 + uBolt.z * 1.1 + uSunC * uSunAt.z * 0.5;
  // where it is turned right it shines, a finger's length of it, and that place wanders as we move
  float glint = smoothstep(0.80, 0.97, vnoise(vec2(s * 1.35 + dot(uEye.xy, vA) * 1.7, own + 40.0)) + 0.16 * rib + 0.10 * hurt);
  float turned_ = smoothstep(0.28, 0.72, 0.55 * fast + 0.45 * slow + 0.35 * (0.5 - k));        // towards the light, or away from it
  vec3 broad = mix(seen * 0.30, seen * 1.15 + light * (0.25 + 0.55 * hurt), turned_) + light * (0.45 * hurt * max(rib, 0.0) + 1.5 * glint * (1.0 - 0.6 * k));
  float af = face * clamp(0.30 + 0.45 * abs(turned_ - 0.45) + 0.3 * glint + 0.2 * hurt * fast, 0.0, 1.0);
  float an = min(near * (0.50 + 0.55 * slow + 0.5 * hurt), 1.0), ar = far * (0.35 + 0.4 * slow);
  vec3 line = seen * 0.5 + light * (0.48 + 0.60 * slow + 0.8 * hurt * (0.4 + fast) + 2.4 * glint), col = broad * af;
  float a = af;
  col = mix(col, seen * 0.35 + light * 0.30 * slow, ar); a = mix(a, 1.0, ar);
  col = mix(col, line, an); a = mix(a, 1.0, an);
  float there = smoothstep(vC.y - 0.001, vC.y + 0.006, uAloft.z) * uThrough * (1.0 - uVeil.x) * (1.0 - uVeil.y);
  gl_FragColor = vec4(col, a) * there;
}`;

// ---------------------------------------------------------------------------
// Which piece of the struck pane each place of the picture belongs to: how far its view is moved, once it has broken free.
export const PIECE_VS = /* glsl */ `
attribute vec4 aMid;      // its middle, its number, when it is free
varying vec2 vG, vM;
void main() { vG = position.xy - aMid.xy; vM = vec2(aMid.z, smoothstep(aMid.w, aMid.w + 0.05, uAloft.z)); gl_Position = projectionMatrix * viewMatrix * vec4(position.xy, 0.0, 1.0); }`;
export const PIECE_FS = /* glsl */ `
varying vec2 vG, vM;
void main() {
  vec2 tilt = vec2(fract(vM.x * 17.0), fract(vM.x * 41.0)) - 0.5;         // it sits a little askew: a wedge of air and glass
  gl_FragColor = vec4((tilt * 0.026 + vG * 0.004 * (fract(vM.x * 29.0) - 0.5)) * vM.y, 0.0, 1.0);
}`;

// ---------------------------------------------------------------------------
// The window in the air: its pieces, the slivers and the dust, one thing to draw.
/** How thick the glass is; how many slivers come off the cracks, and how much dust. */
const THICK = 0.031, SLIVERS = 120, SPLINTERS = 1900;
/** Of the pieces that touch the wood, how many it holds. */
const HELD = 0.4;
/**
 * What flies, as one mesh. position: a place on the glass, and what it is of: 0 a piece's face, 1 its broken edge, 2 a splinter.
 * aMid: the piece's middle, its own number, how far it reaches. aGo: how fast it goes. aSpin: what it turns about, times how fast.
 * aOut: outwards from the outline, which side of the line, and (face) how much room there is inwards, (edge) how far along.
 * Of a splinter: its corner, its length and its width.
 */
export function pieceGeometry(parts: Broken): { flying: THREE.BufferGeometry; standing: THREE.BufferGeometry } {
  const pos: number[] = [], mid: number[] = [], go: number[] = [], spin: number[] = [], out: number[] = [], idx: number[] = [];
  let seed = 11;
  const rnd = function (): number { return hash(seed++ * 1.618); };
  /**
   * How something at x, y flies off: outwards, away from us into the storm, the nearer the blow the faster, and apart; the end
   * the blow is at goes first. There it hangs and falls, and we come after it: what is right in our way makes room.
   */
  const flight = function (x: number, y: number, light: number): number[] {
    const dx = x - BLOW[0], dy = y - BLOW[1], far = Math.hypot(dx, dy), near = Math.exp(-far * 0.32), ax = dx / Math.max(far, 0.05), ay = dy / Math.max(far, 0.05);
    const off = Math.max((0.60 + 2.4 * rnd() * rnd() + 0.5 * light) * (0.40 + near), (0.75 - far) / 1.4), on = -0.5 - (1.6 + 4.0 * near) * (0.12 + 1.15 * rnd() * (1 - 0.30 * light)), side = 0.7 * (rnd() - 0.5) * (1 + light);
    const k = [ay * 1.2 + 1.3 * (rnd() - 0.5), -ax * 1.2 + 1.3 * (rnd() - 0.5), 0.9 * (rnd() - 0.5)], l = Math.max(0.1, Math.hypot(k[0], k[1], k[2])), fast = (0.55 + 0.9 * Math.min(1, 4 * light) + 2.6 * rnd() * rnd()) * (rnd() < 0.22 ? -1 : 1) * (1 + 6 * light);
    return [ax * off - ay * side, ay * off + ax * side, on, k[0] / l * fast, k[1] / l * fast, k[2] / l * fast];
  };
  const vert = function (p: number[], kind: number, m: number[], f: number[], o: number[]): number { pos.push(p[0], p[1], kind); mid.push(m[0], m[1], m[2], m[3]); go.push(f[0], f[1], f[2]); spin.push(f[3], f[4], f[5]); out.push(o[0], o[1], o[2], o[3]); return pos.length / 3 - 1; };

  const middle = function (e: number[][]): number[] { return e.reduce(function (s, q) { return [s[0] + q[0] / e.length, s[1] + q[1] / e.length]; }, [0, 0]); };
  // (a few of those that touch the wood stay in it, torn off: it holds them)
  const held = function (p: Piece): boolean { const b = PANES[p.pane], wood = p.edge.filter(function (q) { return Math.min(q[0] - b[0], b[1] - q[0], q[1] - b[2], b[3] - q[1]) < 1e-3; }).length; return wood > 0 && rnd() < HELD; };
  const flights = parts.pieces.map(function (p) { const c = middle(p.edge), f = flight(c[0], c[1], 0); return { e: p.edge, c, f: held(p) ? [0, 0, 0, 0, 0, 0] : f }; });
  // slivers: they come off the cracks, long and thin, no two alike
  const lines = parts.cracks.filter(function (c) { return Math.hypot(c.way[0][0] - BLOW[0], c.way[0][1] - BLOW[1]) < 3; });
  const off = function (many: number): number[] { const c = lines[Math.floor(rnd() * lines.length)].way, p = c[Math.floor(Math.pow(rnd(), many) * c.length)]; return [p[0] + 0.05 * (rnd() - 0.5), p[1] + 0.05 * (rnd() - 0.5)]; };
  for (let i = 0; i < SLIVERS; i++) {
    const c = off(1.1), l = 0.04 + 0.42 * Math.pow(rnd(), 2.8), w = l * (0.07 + 0.30 * rnd()), blunt = 1.4 * rnd(), d = rnd() * TAU, x = Math.cos(d), y = Math.sin(d);
    const e = [[-1, 0.2 * (rnd() - 0.5)], [-0.5 + 0.3 * rnd(), -0.4 - 0.6 * rnd()], [0.2 + 0.4 * rnd(), -0.3 - 0.7 * rnd()], [1, -0.9 * blunt * rnd()], [1 - 0.5 * rnd(), 0.2 + 0.9 * blunt * rnd()], [-0.3 - 0.3 * rnd(), 0.4 + 0.6 * rnd()]].map(function (q) { return [c[0] + x * q[0] * l - y * q[1] * w, c[1] + y * q[0] * l + x * q[1] * w]; });
    flights.push({ e, c, f: flight(c[0], c[1], 0.25 + 0.3 * rnd()) });
  }
  flights.sort(function (a, b) { return a.f[2] - b.f[2]; });      // those that stay nearest last: over the others
  flights.forEach(function (q, number) {
    const e = q.e, n = e.length, m = [q.c[0], q.c[1], hash(number * 1.7 + 0.3), Math.max.apply(null, e.map(function (p) { return Math.hypot(p[0] - q.c[0], p[1] - q.c[1]); }))];
    const way = e.map(function (p, i) { const b = e[(i + 1) % n], l = Math.max(1e-7, Math.hypot(b[0] - p[0], b[1] - p[1])); return [(b[0] - p[0]) / l, (b[1] - p[1]) / l, l]; });
    const round = way.reduce(function (s, w) { return s + w[2]; }, 0), room = Math.min(0.5, 1.6 * area(e) / round);
    // the face: a rim that is as soft as it has to be, and what is inside it
    const rim = e.map(function (p, i) {
      const a = way[(i + n - 1) % n], b = way[i], x = a[1] + b[1], y = -a[0] - b[0], l = Math.max(1e-6, Math.hypot(x, y)), long = Math.min(1.8, 2 / Math.max(l, 0.5));
      return [1, -1].map(function (side) { return vert(p, 0, m, q.f, [x / l * long, y / l * long, side, room]); });
    });
    const cut = THREE.ShapeUtils.triangulateShape(e.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), []);
    for (const t of cut) idx.push(rim[t[0]][1], rim[t[1]][1], rim[t[2]][1]);
    rim.forEach(function (r, i) { const b = rim[(i + 1) % n]; idx.push(r[0], b[0], b[1], r[0], b[1], r[1]); });
    // its broken edge, stretch by stretch; round a corner each stretch keeps its own direction
    let s = hash(number * 7.7) * 40;
    e.forEach(function (p, i) {
      const own = way[i], near = [way[(i + n - 1) % n], way[(i + 1) % n]], ends = [p, e[(i + 1) % n]], v: number[] = [];
      ends.forEach(function (at, k) {
        const w = near[k], same = own[0] * w[0] + own[1] * w[1] > 0.8, x = same ? own[1] + w[1] : own[1], y = same ? -own[0] - w[0] : -own[0], l = Math.max(1e-6, Math.hypot(x, y));
        for (const side of [1, -1]) v.push(vert(at, 1, m, q.f, [x / l, y / l, side, s + k * own[2]]));
      });
      s += own[2];
      idx.push(v[0], v[2], v[3], v[0], v[3], v[1]);
    });
  });
  // and the dust: grains and needles, most of them where the glass was struck
  for (let i = 0; i < SPLINTERS; i++) {
    const c = off(1.5), size = Math.pow(rnd(), 7), long = 0.0045 + 0.050 * size, wide = long * lerp(0.6, 0.08 + 0.12 * rnd(), Math.min(1, size * 8)), f = flight(c[0], c[1], 0.35 + 0.65 * rnd()), m = [c[0], c[1], hash(i * 2.3 + 0.9), 0];
    const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return vert(c, 2, m, f, [q[0], q[1], long, wide]); });
    idx.push(v[0], v[1], v[2], v[0], v[2], v[3]);
  }
  const buffer = function (a: number[], n: number): THREE.BufferAttribute { return new THREE.Float32BufferAttribute(a, n); };
  const g = new THREE.BufferGeometry(), b = new THREE.BufferGeometry();
  g.setAttribute('position', buffer(pos, 3)); g.setAttribute('aMid', buffer(mid, 4)); g.setAttribute('aGo', buffer(go, 3)); g.setAttribute('aSpin', buffer(spin, 3)); g.setAttribute('aOut', buffer(out, 4));
  g.setIndex(idx);
  // as they stand in the pane before that: which place of it is whose
  const sp: number[] = [], sm: number[] = [], si: number[] = [];
  parts.standing.forEach(function (p, number) {
    const c = middle(p.edge), at = sp.length / 3;
    for (const q of p.edge) { sp.push(q[0], q[1], 0); sm.push(c[0], c[1], hash(number * 1.7 + 0.3), p.free); }
    for (const t of THREE.ShapeUtils.triangulateShape(p.edge.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), [])) si.push(at + t[0], at + t[1], at + t[2]);
  });
  b.setAttribute('position', buffer(sp, 3)); b.setAttribute('aMid', buffer(sm, 4)); b.setIndex(si);
  return { flying: g, standing: b };
}

// Nothing in the air is drawn sharper than a camera sees it: what we come near to is out of focus, and what is quick is smeared
// along its way, its own and ours together, in the time the shutter is open. Both move the outline: outwards on the one side of the rim, inwards on the other.
export const SHARD_VS = /* glsl */ `
attribute vec4 aMid, aOut; attribute vec3 aGo, aSpin;
uniform float uBroke;    // seconds since
varying vec4 vS;         // face: how much of it is here, how soft; edge: across it, half its width, how soft, along it; splinter: along, across, how long, how sharp
varying vec4 vK;         // its number, what it is, how much of all of it is to be seen, how much it sparkles (a large piece less)
varying vec2 vG; varying vec3 vN, vOut, vEye;
#define THICK ${THICK.toFixed(3)}
vec3 turned(vec3 v, vec3 k, float a) { float c = cos(a), n = sin(a); return v * c + cross(k, v) * n + k * dot(k, v) * (1.0 - c); }
vec3 K; float fast;
/** How far everything has come t seconds after the blow: it bursts, then hangs in the air and drifts on; and falls, but for what the wood holds. */
float wayAt(float t) { return 1.05 * (1.0 - exp(-2.4 * t)) + 0.24 * t; }
vec3 flown(vec3 q, float t) { float s = wayAt(t); return vec3(aMid.xy, 0.0) + aGo * s - vec3(0.0, 0.42 * t * t * step(0.01, -aGo.z), 0.0) + turned(q, K, fast * s); }
void main() {
  fast = length(aSpin); K = aSpin / max(fast, 1e-5);
  float kind = position.z, t0 = max(uBroke - 0.011, 0.0), a = fast * wayAt(uBroke);
  vec3 q = kind > 1.5 ? vec3(0.0) : vec3(position.xy - aMid.xy, 0.0), p = flown(q, uBroke);
  vec3 c = (viewMatrix * vec4(p, 1.0)).xyz, c0 = (viewMatrix * vec4(flown(q, t0) + uGoes * 0.011, 1.0)).xyz;
  float d = max(-c.z, 0.05), d0 = max(-c0.z, 0.05), px = 2.0 * d * uTan.y / uRes.y;
  vec2 smear = (c.xy / d - c0.xy / d0) * d;
  float soft = 0.085 * max(1.0 - d / 3.5, 0.0) + 0.6 * px;
  vN = turned(vec3(0.0, 0.0, 1.0), K, a); vOut = vec3(0.0); vG = position.xy; vEye = uEye - p;
  vK = vec4(aMid.z, kind, smoothstep(3.6, 2.2, uBroke) * smoothstep(0.10, 0.75, -c.z), 1.0 / (1.0 + 2.5 * aMid.w * aMid.w));
  #define SEEN(v) ((viewMatrix * vec4(v, 0.0)).xy + c.xy / d * (viewMatrix * vec4(v, 0.0)).z)
  if (kind < 1.5) {
    vec3 o = turned(vec3(aOut.xy, 0.0), K, a), l = turned(vec3(-aOut.y, aOut.x, 0.0), K, a);
    vec2 u = SEEN(l), n = vec2(u.y, -u.x) / max(length(u), 1e-5);
    if (dot(n, SEEN(o)) < 0.0) n = -n;
    vec2 by = smear * 0.5 * dot(n, smear) / max(length(smear), 1e-5);
    if (kind < 0.5) {
      by += n * soft * length(aOut.xy);
      float much = length(by);
      c.xy += aOut.z > 0.0 ? by : -by * min(1.0, aOut.w * 0.8 / max(much, 1e-5));
      vS = vec4(0.5 - 0.5 * aOut.z, much / px, 0.0, 0.0);
      vK.z *= aOut.w * 1.5 / (aOut.w * 1.5 + max(much - px, 0.0));
    } else {
      float w = dot(SEEN(vN * THICK), n) * (0.45 + 1.2 * vnoise(position.xy * 5.0 + aMid.z * 20.0)), h = max(0.5 * abs(w), 0.30 * px), s = soft + length(by);
      c.xy += n * aOut.z * (h + s);
      vOut = unit(o);
      vS = vec4(aOut.z * (h + s) * (w < 0.0 ? -1.0 : 1.0) / px, h / px, s / px, aOut.w);
    }
  } else {
    // a splinter: a needle or a grain, drawn out into a short line by its own way
    vec2 l = SEEN(turned(vec3(aOut.z, 0.0, 0.0), K, a + aMid.z * 40.0));
    vec2 m = l + smear * 0.5 * (dot(l, smear) < 0.0 ? -1.0 : 1.0); float far = max(length(m), 1e-5); vec2 u = m / far;
    float w = max(aOut.w, 0.6 * px) + abs(l.x * smear.y - l.y * smear.x) / far * 0.5 + soft - 0.6 * px;
    far += w;
    c.xy += u * aOut.x * far + vec2(-u.y, u.x) * aOut.y * w;
    vS = vec4(aOut.x * far / w, aOut.y, far / w - 1.0, smoothstep(2.5, 1.2, w / max(aOut.w, 0.6 * px)));
    vK.z *= clamp((aOut.w + 0.12 * px) * (aOut.z + 0.3 * px) / (w * far), 0.0, 1.0) * smoothstep(0.7, 1.9, -c.z);   // (no more light than before, on more of the picture)
    vK.w = pow(abs(cos(0.5 * a + aMid.z * 90.0)), 240.0);
  }
  gl_Position = projectionMatrix * vec4(c, 1.0);
}`;
export const SHARD_FS = /* glsl */ `
uniform sampler2D uView;
uniform float uBroke;
varying vec4 vS, vK; varying vec2 vG; varying vec3 vN, vOut, vEye;
vec2 fold(vec2 p) { return clamp(1.0 - abs(1.0 - mod(p, 2.0)), 0.002, 0.998); }
/** What comes to a piece from direction d: from outside the view, as if a mirror stood where the picture ends; from behind us the dark room and its fire. */
vec3 around(vec3 d, float lod) {
  float out_ = smoothstep(0.35, -0.10, d.z);
  vec3 far = min(textureLod(uView, fold(toScreen(d.xy / max(-d.z, 0.40))), lod).rgb, 6.0);
  return far * out_ + (uHaze * (0.03 + 0.10 * max(d.y, 0.0)) + uFire * 0.10 * exp(5.0 * (dot(d, unit(uFireAt)) - 1.0))) * (1.0 - out_);
}
/** The one bright light there is: a long narrow gap in the clouds, overhead and behind us. Whoever turns through it flashes. */
float gapAt(vec3 d, float wide) { return exp(-sq(dot(d, normalize(vec3(0.35, -0.50, 0.79))) / wide)) * smoothstep(0.15, 0.75, dot(d, normalize(vec3(-0.15, 0.80, 0.58)))); }
void main() {
  vec2 scr = gl_FragCoord.xy / uRes;
  vec3 v = unit(vEye), n = unit(vN), light = mix(uGlow, vec3(1.0), 0.55) * (0.75 + 0.6 * uBolt.z), col;
  float r = vK.x, a;
  // (what is read with mip levels, before any way out)
  vec4 h = texture2D(uGlassDrops, vG / GLASS_TILE);
  float word = uBroke < 0.4 ? wordMask(vG) : 0.0, whose = texture2D(uGlassWhose, vG / GLASS_TILE).r;
  if (dot(n, v) < 0.0) n = -n;
  if (vK.y < 0.5) {
    // the face: rolled glass, flat but for a slow swell. It takes next to nothing from the view and moves it a little; the
    // flatter we look along it, the more of a mirror it is
    a = smoothstep(0.0, 1.0, vS.x) * vK.z;
    vec2 swell = vec2(vnoise(vG * 1.6 + r * 30.0), vnoise(vG * 1.6 + r * 30.0 + 9.0)) - 0.5;
    vec3 m = unit(n + (uCamR * swell.x + uCamU * swell.y) * 0.13);
    float nv = clamp(dot(m, v), 0.0, 1.0), f = 0.04 + 0.96 * edgeOn(nv, 5.0), lod = 0.4 + log2(1.0 + vS.y * 0.35);
    f = 2.0 * f / (1.0 + f);                                                     // (it has two faces)
    vec2 off = (vec2(fract(r * 17.0), fract(r * 41.0)) - 0.5) * 0.030 + swell * 0.036;
    vec3 was = textureLod(uView, scr, 0.0).rgb, to = reflect(-v, m);
    col = mix(textureLod(uView, fold(scr + off), lod).rgb * mix(vec3(0.95, 0.975, 0.965), vec3(0.62, 0.80, 0.73), edgeOn(nv, 3.0)), around(to, 3.0 + lod), f);
    // the rain it still carries: each drop holds the view upside down, dark round its rim
    float has = step(fract(whose * 3.7), 0.30), drop_ = smoothstep(EDGE * 0.75, EDGE * 1.3, h.x) * has * smoothstep(9.0, 2.0, vS.y);
    vec2 q = h.yz / (4.0 * RIM * sqrt(max(h.x, 1e-4)));
    float l = min(length(q), 1.0);
    vec3 in_ = textureLod(uView, fold(scr - q * 0.20), 3.5).rgb * (1.12 - 0.95 * l * l * l) + light * 0.5 * smoothstep(0.24, 0.06, length(q - vec2(-0.30, 0.42)));
    col = mix(col, in_, drop_);
    float torn = vnoise(vG * 5.0 + r * 9.0);
    col += light * vK.w / (1.0 + 0.12 * vS.y) * (6.0 * gapAt(to, 0.010 + 0.016 * torn) * smoothstep(0.15, 0.75, torn) + 0.9 * gapAt(to, 0.060));
    col += uGlow * word * 0.8 * exp(-uBroke * 16.0);                        // its bit of the word goes out
    // it is laid over the picture by what it adds and what it takes away: so whatever flies behind it is still seen through it
    vec3 s = col / max(was, vec3(1e-4));
    float left_ = clamp(min(s.r, min(s.g, s.b)), 0.0, 1.0);
    gl_FragColor = vec4((col - left_ * was) * a, (1.0 - left_) * a) * (1.0 - uVeil.y);
    return;
  }
  if (vK.y < 1.5) {
    // the broken edge. It is no plane: curved like the inside of a shell from one face of the glass to the other, and ribbed
    float h = vS.y, s = vS.z, x = abs(vS.x), y = clamp(vS.x / max(h, 1e-3), -1.0, 1.0);
    a = clamp((h + s - x) / (2.0 * s), 0.0, 1.0) * min(1.0, 2.0 * h / (h + s));
    float slow = vnoise(vec2(vS.w * 2.3, r * 91.0)) - 0.5, rib = vnoise(vec2(vS.w * 15.0 + y * 2.0, r * 37.0)) - 0.5;
    vec3 o = unit(vOut), z = unit(vN), m = unit(o + z * (0.75 * y + 1.1 * slow + 0.22 * rib * smoothstep(2.0, 6.0, h)));
    float straight = dot(o, v);                                                   // over 0 we look at it, under 0 we see it through the glass
    vec3 to = reflect(-v, m), into = textureLod(uView, vec2(0.5) + 0.3 * vec2(dot(o, uCamR), dot(o, uCamU)), 7.0).rgb;   // (what light the glass gathers from that side)
    float lod = clamp(log2(0.75 * uRes.y / (uTan.y * max(h, 0.7))), 3.0, 9.0);   // (it bends the whole view into its few pixels)
    float nv = clamp(abs(dot(m, v)), 0.0, 1.0), f = straight > 0.0 ? 0.05 + 0.95 * edgeOn(nv, 4.0) : 0.55;
    // the light is overhead: the stretch that is turned to it is lit along its ribs, the one below lies in the glass's own dark
    float key = smoothstep(-0.25, 0.95, dot(o, vec3(-0.40, 0.80, 0.45)) + 0.5 * slow), thin = smoothstep(2.6, 0.7, h);
    // (so curved, some line of it always points at the light: it shines only on the lit side, and there in places; wider the fewer its pixels)
    float wide = max(0.13, 0.9 / max(h, 0.7)), gap = gapAt(to, wide) * 0.13 / wide * (0.04 + 0.96 * key) * smoothstep(-0.32, 0.12, slow) * smoothstep(0.02, 0.30, key);
    f *= mix(1.0, key * key, thin);                                                // (a thin line mirrors what is right behind it: hardly to be seen)
    vec3 deep = into * vec3(0.21, 0.47, 0.375) * (0.7 + 0.6 * slow + 0.5 * y * straight) + uHaze * vec3(0.035, 0.085, 0.068);
    col = mix(deep, around(to, lod) * mix(vec3(0.62, 0.92, 0.80), vec3(1.0), smoothstep(-0.2, 0.3, straight)), f);
    // where two faces meet the edge is sharp and holds a line of light
    float arris = smoothstep(0.55, 0.95, abs(y)) * step(0.0, y * (0.5 - fract(r * 7.0) + slow));
    col += light * (4.6 * gap + 0.42 * arris * smoothstep(0.1, 0.6, to.y + slow));
    col *= mix(1.0, mix(0.30, 1.25, key), 0.35 + 0.65 * thin);
    a *= clamp(mix(0.85, 0.10 + 0.65 * key, thin) + gap, 0.0, 0.95) * vK.z;
  } else {
    // a splinter: a glint in passing. In focus it runs to a point at both ends; out of it a round-ended smudge
    float x = max(abs(vS.x) - vS.z, 0.0), y = vS.y / mix(1.0, max(1.0 - 0.9 * abs(vS.x) / (vS.z + 1.0), 0.1), vS.w * step(0.8, vS.z)), q = x * x + y * y;
    a = mix(sq(max(1.0 - q, 0.0)), smoothstep(1.0, 0.45, q), vS.w) * vK.z * (1.0 - 0.8 * sq(vS.x / (vS.z + 1.0)) * step(0.8, vS.z));
    col = textureLod(uView, fold(scr + (vec2(fract(r * 19.0), fract(r * 7.0)) - 0.5) * 0.3), 5.0).rgb * mix(vec3(0.25, 0.42, 0.36), vec3(1.9), fract(r * 53.0)) + light * (0.10 + mix(1.2, 11.0, vS.w) * vK.w);
    a = min(a * (1.0 + 2.0 * vK.w * vS.w), 1.0);
  }
  gl_FragColor = vec4(col * a, a) * (1.0 - uVeil.y);
}`;
