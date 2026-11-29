// The logo's distance field (uSdf) against the exact distance to the letters' polygons.
// Class: every edge of every letter, the A's and the X's diagonals included. A field built
// from a binary raster follows the pixel staircase along a diagonal; this test sees it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// A canvas for code that draws the logo first: fills each polygon at pixel centres
// (the old field thresholded coverage at one half, so this is the raster it saw).
class FakeCtx {
  fillStyle = '';
  private tx = 0; private ty = 0; private s = 1;
  private path: Array<[number, number]> = [];
  constructor(private w: number, private h: number, private px: Uint8ClampedArray) {}
  save(): void { /* */ }
  restore(): void { this.tx = 0; this.ty = 0; this.s = 1; }
  translate(x: number, y: number): void { this.tx += x * this.s; this.ty += y * this.s; }
  scale(k: number): void { this.s *= k; }
  beginPath(): void { this.path = []; }
  moveTo(x: number, y: number): void { this.path.push([this.tx + x * this.s, this.ty + y * this.s]); }
  lineTo(x: number, y: number): void { this.moveTo(x, y); }
  closePath(): void { /* */ }
  fill(): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (inPoly(this.path, x + 0.5, y + 0.5)) this.px[(y * this.w + x) * 4 + 3] = 255;
      }
    }
  }
  getImageData(): { data: Uint8ClampedArray } { return { data: this.px }; }
}
class FakeCanvas {
  width = 0; height = 0;
  private ctx: FakeCtx | null = null;
  getContext(): FakeCtx {
    if (!this.ctx) this.ctx = new FakeCtx(this.width, this.height, new Uint8ClampedArray(this.width * this.height * 4));
    return this.ctx;
  }
}
(globalThis as unknown as { document: unknown }).document = { createElement: function () { return new FakeCanvas(); } };

import * as logo from '../src/visualizer/logo';

type Pt = [number, number];
function inPoly(poly: Pt[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

const letters = (logo as unknown as { LETTERS?: Pt[][][] }).LETTERS;
test('LETTERS, the logo\'s polygons, is exported', function () {
  assert.ok(Array.isArray(letters) && letters.length === 5, 'LETTERS: the A, P, H, E and X');
});

// ---- the reference: the outline sampled densely (independent of the code under test) ----
const polys: Pt[][] = [];
(letters || []).forEach(function (l) { l.forEach(function (p) { polys.push(p); }); });
const inside = function (x: number, y: number): boolean { return polys.some(function (p) { return inPoly(p, x, y); }); };
const outline: number[] = []; // x, y pairs on the union's boundary, SVG units
polys.forEach(function (p, pi) {
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2);
    for (let k = 0; k <= n; k++) {
      const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
      if (!polys.some(function (q, qi) { return qi !== pi && inPoly(q, x, y); })) outline.push(x, y);
    }
  }
});
function exact(x: number, y: number): number { // signed distance in SVG units, negative inside
  let best = Infinity;
  for (let i = 0; i < outline.length; i += 2) best = Math.min(best, (outline[i] - x) ** 2 + (outline[i + 1] - y) ** 2);
  return (inside(x, y) ? -1 : 1) * Math.sqrt(best);
}

// ---- the field, read the way a shader reads it (bilinear, clamp to edge), in SVG units ----
const tex = logo.logoSdfTexture() as THREE.DataTexture;
const img = tex.image as { data: Uint8Array; width: number; height: number };
const W = img.width, H = img.height;
const TEXEL = 1200 / W; // SVG units per texel (old and new: the logo spans the texture's width)
function field(x: number, y: number): number {
  const u = x / 1200, v = 1 - y / 300; // texture v points up
  const fx = u * W - 0.5, fy = v * H - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  const r = function (i: number, j: number): number {
    return img.data[(Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))) * 4] / 255;
  };
  const s = (r(x0, y0) * (1 - ax) + r(x0 + 1, y0) * ax) * (1 - ay) + (r(x0, y0 + 1) * (1 - ax) + r(x0 + 1, y0 + 1) * ax) * ay;
  return (s - 0.5) * 0.25 * 600; // the encoding: 0.5 = the edge, 1 unit of value = 0.25 logo units = 150 SVG units
}

// Points along every edge of every letter (corners left out), across it at several offsets
const ALONG = [0.2, 0.35, 0.5, 0.65, 0.8];
const ACROSS = [-4, -2, -1, 0, 1, 2, 4]; // texels
// oneEdge: the four texels a bilinear read of this point blends all lie where this edge is the nearest
// outline (the exact field is this edge's plane there). Elsewhere (by a corner, or where the X's strokes
// meet) the exact field has a ridge that bilinear sampling of any field cannot follow.
interface Miss { letter: string; diagonal: boolean; oneEdge: boolean; err: number; at: string }
const NAMES = ['A', 'P', 'H', 'E', 'X'];
function oneEdge(x: number, y: number, a: Pt, nx: number, ny: number): boolean {
  const u = x / 1200 * W - 0.5, v = (1 - y / 300) * H - 0.5;
  const i0 = Math.floor(u), j0 = Math.floor(v);
  for (let di = 0; di < 2; di++) {
    for (let dj = 0; dj < 2; dj++) {
      const tx = (i0 + di + 0.5) / W * 1200, ty = (1 - (j0 + dj + 0.5) / H) * 300; // the texel's centre, SVG units
      const plane = (tx - a[0]) * nx + (ty - a[1]) * ny; // signed distance to the edge's line
      if (Math.abs(Math.abs(plane) - Math.abs(exact(tx, ty))) > 0.05 * TEXEL) return false;
    }
  }
  return true;
}
function misses(): Miss[] {
  const out: Miss[] = [];
  (letters || []).forEach(function (l, li) {
    l.forEach(function (p, pi) {
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len;
        const diagonal = a[0] !== b[0] && a[1] !== b[1];
        ALONG.forEach(function (t) {
          const ex = a[0] + (b[0] - a[0]) * t, ey = a[1] + (b[1] - a[1]) * t;
          const other = polys.some(function (q) { return q !== p && inPoly(q, ex, ey); });
          if (other) return; // this part of the edge is inside the other stroke of the X: not the outline
          ACROSS.forEach(function (o) {
            const x = ex + nx * o * TEXEL, y = ey + ny * o * TEXEL;
            out.push({ letter: NAMES[li], diagonal, oneEdge: oneEdge(x, y, a, nx, ny), err: Math.abs(field(x, y) - exact(x, y)) / TEXEL, at: x.toFixed(1) + ',' + y.toFixed(1) });
          });
        });
      }
      void pi;
    });
  });
  return out;
}

test('the field follows the exact distance to every edge of every letter, to a small fraction of a texel', function () {
  const m = misses();
  const along = m.filter(function (x) { return x.oneEdge; });
  assert.ok(along.length > 500, 'points along the edges: ' + along.length + ' of ' + m.length);
  const worst = function (list: Miss[], diag: boolean): Miss {
    return list.filter(function (x) { return x.diagonal === diag; }).sort(function (p, q) { return q.err - p.err; })[0];
  };
  const d = worst(along, true), s = worst(along, false), c = m.slice().sort(function (p, q) { return q.err - p.err; })[0];
  console.log('worst along a diagonal: ' + d.err.toFixed(3) + ' texel (' + d.letter + ' at ' + d.at + '); along a straight edge: ' +
    s.err.toFixed(3) + ' texel (' + s.letter + ' at ' + s.at + '); anywhere, corners too: ' + c.err.toFixed(3) + ' texel (' + c.letter + ' at ' + c.at + ')');
  // 8-bit encoding: one step of value is 0.25 texel, so rounding alone is up to 0.125
  assert.ok(d.err < 0.2, 'along a diagonal: ' + d.err.toFixed(3) + ' texel off at ' + d.letter + ' ' + d.at);
  assert.ok(s.err < 0.2, 'along a straight edge: ' + s.err.toFixed(3) + ' texel off at ' + s.letter + ' ' + s.at);
  assert.ok(c.err < 0.5, 'by a corner: ' + c.err.toFixed(3) + ' texel off at ' + c.letter + ' ' + c.at);
});

test('the interface stays: 4:1, RGBA, linear, red 0.5 at the edge, negative inside', function () {
  assert.equal(W, 4 * H);
  assert.equal(tex.format, THREE.RGBAFormat);
  assert.equal(tex.minFilter, THREE.LinearFilter);
  assert.equal(tex.magFilter, THREE.LinearFilter);
  assert.ok(field(106, 90) < 0, 'inside the A');
  assert.ok(field(600, 10) > 0, 'above the logo');
});
