// Aphex logo as geometry: built from the exact polygons in /aphex-logo.svg
// (viewBox 1200x300). Everything here is generated once at startup.

import * as THREE from 'three';

type Pt = [number, number];

// Each letter is a list of simple polygons (SVG coordinates, y down).
// The A's inner cut-out touches the baseline, so it is drawn as one
// concave outline (a notch) rather than a shape with a hole.
export const LETTERS: Pt[][][] = [
  // A
  [[[1, 270], [106, 30], [211, 270], [154.3, 270], [106, 126], [57.7, 270]]],
  // P
  [rect(248, 30, 210, 48), rect(248, 126, 210, 48), rect(248, 222, 42, 48)],
  // H
  [rect(495, 30, 42, 48), rect(663, 30, 42, 48), rect(495, 222, 42, 48),
   rect(663, 222, 42, 48), rect(495, 126, 210, 48)],
  // E
  [rect(742, 30, 210, 48), rect(742, 126, 210, 48), rect(742, 222, 210, 48)],
  // X
  [[[989, 30], [1035.2, 30], [1199, 270], [1152.8, 270]],
   [[1152.8, 30], [1199, 30], [1035.2, 270], [989, 270]]],
];

function rect(x: number, y: number, w: number, h: number): Pt[] {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** World width of the logo; height follows (letters span 240/1200 of it). */
export const LOGO_WIDTH = 10;
const S = LOGO_WIDTH / 1200;
const CX = 600;
const CY = 150;

/** The X's two strokes overlap; extruding both is fine (same material). */
function toShape(poly: Pt[], ox: number): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach(function (p, i) {
    const x = (p[0] - CX) * S - ox;
    const y = -(p[1] - CY) * S;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

/** Letter centers in world units (x only; all letters share y = 0). */
export const LETTER_CENTERS: number[] = LETTERS.map(function (polys) {
  let min = Infinity, max = -Infinity;
  polys.forEach(function (poly) {
    poly.forEach(function (p) { min = Math.min(min, p[0]); max = Math.max(max, p[0]); });
  });
  return ((min + max) / 2 - CX) * S;
});

export interface ExtrudeOpts {
  depth: number;
  bevel: number;
  curveSegments?: number;
}

/** Whole logo, extruded and centered (including in z). */
export function logoGeometry(o: ExtrudeOpts): THREE.BufferGeometry {
  const shapes: THREE.Shape[] = [];
  LETTERS.forEach(function (polys) {
    polys.forEach(function (poly) { shapes.push(toShape(poly, 0)); });
  });
  return extrude(shapes, o);
}

/** One geometry per letter, each centered on its own origin. */
export function letterGeometries(o: ExtrudeOpts): THREE.BufferGeometry[] {
  return LETTERS.map(function (polys, i) {
    const shapes = polys.map(function (poly) { return toShape(poly, LETTER_CENTERS[i]); });
    return extrude(shapes, o);
  });
}

function extrude(shapes: THREE.Shape[], o: ExtrudeOpts): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shapes, {
    depth: o.depth,
    bevelEnabled: o.bevel > 0,
    bevelThickness: o.bevel,
    bevelSize: o.bevel * 0.6,
    bevelSegments: 2,
    curveSegments: o.curveSegments || 1,
  });
  g.translate(0, 0, -o.depth / 2);
  g.computeVertexNormals();
  return g;
}

/** Draw the logo (white on transparent) into a 2D context. */
function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  const k = w / 1200;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.fillStyle = '#fff';
  LETTERS.forEach(function (polys) {
    polys.forEach(function (poly) {
      ctx.beginPath();
      poly.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.closePath();
      ctx.fill();
    });
  });
  ctx.restore();
}

/**
 * Logo texture for the shader scenes, 4:1 like the SVG. Red = crisp logo,
 * green = soft glow (blurred copy), so one sample gives both.
 */
export function logoTexture(): THREE.Texture {
  const W = 2048, H = 512;
  const sharp = document.createElement('canvas');
  sharp.width = W; sharp.height = H;
  const sctx = sharp.getContext('2d')!;
  drawLogo(sctx, 0, 0, W);

  const glow = document.createElement('canvas');
  glow.width = W; glow.height = H;
  const gctx = glow.getContext('2d')!;
  // Several blur radii stacked = a nicer falloff than one Gaussian
  const radii = [6, 18, 42];
  radii.forEach(function (r) {
    if ('filter' in gctx) gctx.filter = 'blur(' + r + 'px)';
    gctx.globalAlpha = 0.6;
    gctx.drawImage(sharp, 0, 0);
  });
  gctx.filter = 'none';
  gctx.globalAlpha = 1;

  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const octx = out.getContext('2d')!;
  octx.fillStyle = '#000';
  octx.fillRect(0, 0, W, H);
  const a = sctx.getImageData(0, 0, W, H).data;
  const b = gctx.getImageData(0, 0, W, H).data;
  const img = octx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = a[i + 3];
    d[i + 1] = Math.min(255, b[i + 3] * 1.4);
    d[i + 2] = 0;
    d[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Random points inside the logo (world units, centered), for particle scenes. */
export function logoPoints(count: number): Float32Array {
  const W = 1200, H = 300;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  drawLogo(ctx, 0, 0, W);
  const data = ctx.getImageData(0, 0, W, H).data;
  const filled: number[] = [];
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      if (data[(y * W + x) * 4 + 3] > 128) filled.push(x, y);
    }
  }
  const out = new Float32Array(count * 3);
  const n = filled.length / 2;
  for (let i = 0; i < count; i++) {
    const r = Math.floor(Math.random() * n);
    out[i * 3] = (filled[r * 2] + Math.random() * 2 - CX) * S;
    out[i * 3 + 1] = -(filled[r * 2 + 1] + Math.random() * 2 - CY) * S;
    out[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
  }
  return out;
}

/**
 * Signed distance field of the logo (512x128, red channel; 0.5 = edge,
 * full range = +-32px = +-0.125 logo units, negative inside). Lets shaders
 * raymarch a solid 3D logo. Exact, from the polygons (no raster, so no
 * staircase on the A's and the X's diagonals): each texel centre's distance
 * to the outline, signed by an inside test. Run once at startup.
 */
export function logoSdfTexture(): THREE.Texture {
  const W = 512, H = 128, R = 32;
  const k = W / 1200; // pixels per SVG unit
  const polys: Pt[][] = [];
  LETTERS.forEach(function (l) { l.forEach(function (p) { polys.push(p); }); });
  const segs = outline(polys);
  // Nearest outline point within R of each texel centre (squared, in pixels); farther ones saturate anyway
  const best = new Float32Array(W * H).fill(R * R);
  for (let s = 0; s < segs.length; s += 4) {
    const ax = segs[s] * k, ay = segs[s + 1] * k, bx = segs[s + 2] * k, by = segs[s + 3] * k;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - R)), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + R));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - R)), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + R));
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        let t = ((px - ax) * dx + (py - ay) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + dx * t - px, ey = ay + dy * t - py;
        const d2 = ex * ex + ey * ey;
        if (d2 < best[y * W + x]) best[y * W + x] = d2;
      }
    }
  }
  const data = new Uint8Array(W * H * 4);
  // Inside test by scanline (even-odd per polygon, as inPoly): a texel centre between two crossings of its row
  const inside = new Uint8Array(W * H);
  const xs: number[] = [];
  for (let y = 0; y < H; y++) {
    const sy = (y + 0.5) / k;
    polys.forEach(function (p) {
      xs.length = 0;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if ((p[i][1] > sy) !== (p[j][1] > sy)) xs.push(((p[j][0] - p[i][0]) * (sy - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) * k);
      }
      xs.sort(function (m, n) { return m - n; });
      for (let n = 0; n + 1 < xs.length; n += 2) {
        for (let x = Math.max(0, Math.ceil(xs[n] - 0.5)); x < Math.min(W, Math.ceil(xs[n + 1] - 0.5)); x++) inside[y * W + x] = 1;
      }
    });
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.sqrt(best[y * W + x]) * (inside[y * W + x] ? -1 : 1);
      const o = ((H - 1 - y) * W + x) * 4; // flip: texture v points up
      data[o] = Math.max(0, Math.min(255, Math.round((d / R * 0.5 + 0.5) * 255)));
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The logo's outline as segments (x0, y0, x1, y1, ... in SVG units): every
 * polygon edge, less the parts inside another polygon (the X's two strokes
 * cross, and their edges inside the crossing are not the outline).
 */
export function outline(polys: Pt[][]): number[] {
  const out: number[] = [];
  polys.forEach(function (p, pi) {
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      const ts = [0, 1];
      polys.forEach(function (q, qi) {
        if (qi === pi) return;
        for (let j = 0; j < q.length; j++) {
          const t = crossAt(a, b, q[j], q[(j + 1) % q.length]);
          if (t > 0 && t < 1) ts.push(t);
        }
      });
      ts.sort(function (m, n) { return m - n; });
      for (let n = 0; n + 1 < ts.length; n++) {
        const tm = (ts[n] + ts[n + 1]) / 2;
        const mx = a[0] + (b[0] - a[0]) * tm, my = a[1] + (b[1] - a[1]) * tm;
        if (polys.some(function (q, qi) { return qi !== pi && inPoly(q, mx, my); })) continue;
        out.push(a[0] + (b[0] - a[0]) * ts[n], a[1] + (b[1] - a[1]) * ts[n],
          a[0] + (b[0] - a[0]) * ts[n + 1], a[1] + (b[1] - a[1]) * ts[n + 1]);
      }
    }
  });
  return out;
}

/** Where along a->b (0..1) the segment c->d crosses it; -1 when it does not. */
function crossAt(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (den === 0) return -1;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return u >= 0 && u <= 1 ? t : -1;
}

/** Even-odd inside test. */
function inPoly(p: Pt[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
}
