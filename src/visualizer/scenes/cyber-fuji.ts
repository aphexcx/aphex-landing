// Cyber Fuji: the mountain wakes. One night of a volcano, told across one track (Frame.story):
//
//   intro      before dawn: mist over black water, the mountain showing through it and hiding again
//   groove     the striped sun comes up beside Fuji; light runs over the grid and up the mountain on every beat
//   breakdown  night: the grid lets go into a still lake full of stars; blossom falls, lanterns float out
//              (a long one takes us out over the lake, through a bank of mist in which the far shore and the word are lost:
//              its last third stands among them)
//   build      the lake trembles and takes the word down, cracks of light climb the mountain, the lanterns lift off, the
//              snow glows
//   drop       Fuji erupts: a pillar of light, and the logo rises out of it, wider than the mountain
//   peak       a burning sky, rivers of light down to the grid, embers on every kick; every 64 beats the crater's smoke
//              swallows the word for a while
//              (a long one takes us round the mountain: the sun rises behind the fire and Fuji passes before it)
//   outro      the ash turns to snow; the mountain stands white and quiet under a thin moon
//
// It grew out of 'Cyber Fuji 2020 audio reactive' by Chaotnix, shadertoy.com/view/fd2GRw, which is built on 'Cyber
// Fuji 2020' by kaiware007, shadertoy.com/view/Wt33Wf: the striped sun, the pill clouds (sdCloud and its parts are
// theirs), the grid floor and Fuji's neon outline are from there. The flat picture has become a place: the mountain is a
// heightfield worn by simulated rain (its gullies are where the snow lies and where the light runs down), the floor a
// real mirror, and the camera moves through it.
//
// Every chapter is a state (lookOf) that can hold for minutes and can follow any other: update() glides from the one
// it is in to the one the story names, and what must land on a beat (the drop) is a pure function of the story.

import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { LOGO_WIDTH, logoGeometry } from '../logo';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { Stock } from '../stock';
import { CyberFujiHint } from './cyber-fuji-hint';
import { Story, STORY_AT_REST } from '../story';
import { Base, journey, mod, persp } from './kit';

// ---------------------------------------------------------------- the place (world units)
/** Fuji's middle, its summit's height and how far its foot reaches; the far shore is at z = CENTRE_Z + FOOT. */
export const CENTRE_Z = -96;
export const SUMMIT = 25;
export const FOOT = 46;
const SHORE_Z = CENTRE_Z + FOOT;
const RIM = 2.7;        // the crater's radius
const SPAN = 100;       // the baked square's side
const CELL = 2.5;       // the floor grid
const RAYS = 120;       // rivers on the floor round the mountain (about half of them run)
const PACE = 5;         // floor units a beat: two cells, as the original
const GATE_GAP = 160;   // between two torii of the road: 32 beats
/** The side vent on Fuji's flank (the real one is Hoei-zan): it opens at a second drop. */
const VENT: [number, number] = [12.5, 11];
/** From where the moon lights the land: low from the left, so that every ridge has a bright side and throws a shadow. */
const MOONLIGHT: [number, number, number] = [-0.846, 0.44, 0.30];

// ---------------------------------------------------------------- the mountain, baked once on the CPU
export const N = 512;   // texels of the height map
const NL = 1024;        // texels of the river map

function hash2(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fuji before the rain: a volcano's long concave slopes, radial ribs, a flat broken summit with a crater, a side vent. */
function rawHeight(x: number, z: number): number {
  const r = Math.sqrt(x * x + z * z) + 1e-6;
  const L = 27, e0 = Math.exp(-(FOOT - RIM) / L);
  const wide = r * (1 + 0.1 * (vnoise(x * 0.05 + 9, z * 0.05 + 3) - 0.5));
  let h = SUMMIT * (Math.exp(-(wide - RIM) / L) - e0) / (1 - e0);
  const mid = Math.min(1, r / 7) * Math.min(1, Math.max(0, (FOOT - r) / 20));
  const cx = x / r, cz = z / r;
  const rib = 1 - Math.abs(2 * vnoise(cx * 9 + r * 0.05 + 20, cz * 9 - r * 0.04 + 20) - 1);
  const rib2 = 1 - Math.abs(2 * vnoise(cx * 21 + r * 0.09 + 50, cz * 21 + 50) - 1);
  h += mid * (1.0 * (rib - 0.5) + 0.45 * (rib2 - 0.5));
  h += mid * 0.7 * (vnoise(x * 0.35, z * 0.35) - 0.5) + 0.25 * mid * (vnoise(x * 1.1 + 4, z * 1.1) - 0.5);
  const vx = x - VENT[0], vz = z - VENT[1], v = Math.sqrt(vx * vx + vz * vz);
  h += 1.5 * Math.exp(-(v - 2) * (v - 2) * 0.6) - 1.0 * Math.exp(-v * v * 0.7);
  const rim = SUMMIT + 0.9 * (vnoise(cx * 2.6 + 7, cz * 2.6 + 7) - 0.5) + 0.35 * (vnoise(cx * 7 + 1, cz * 7 + 1) - 0.5);
  if (r < RIM) h = rim - 2.2 * (1 - (r / RIM) * (r / RIM));
  else h = Math.min(h, rim);
  return h;
}

/** Rain: drops run down the slope, take rock where they are fast and leave it where they slow. */
export function erode(h: Float32Array, drops: number): void {
  const R = rng(77);
  const brush: Array<[number, number, number]> = [];
  let sum = 0;
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const w = Math.max(0, 2.4 - Math.sqrt(x * x + y * y)); if (w > 0) { brush.push([x, y, w]); sum += w; } }
  for (const b of brush) b[2] /= sum;
  for (let d = 0; d < drops; d++) {
    // more of them start high up: the summit's gullies are what the picture shows
    const a = R() * Math.PI * 2, rr = (RIM + 0.5 + (FOOT - RIM - 4) * Math.pow(R(), 1.3)) / SPAN * N;
    let px = N / 2 + Math.cos(a) * rr, py = N / 2 + Math.sin(a) * rr, dx = 0, dy = 0, v = 1, water = 1, load = 0;
    for (let i = 0; i < 44; i++) {
      const ix = Math.floor(px), iy = Math.floor(py);
      if (ix < 3 || iy < 3 || ix > N - 5 || iy > N - 5) break;
      const u = px - ix, w = py - iy, k = iy * N + ix;
      const a0 = h[k], b0 = h[k + 1], c0 = h[k + N], d0 = h[k + N + 1];
      const gx = (b0 - a0) * (1 - w) + (d0 - c0) * w, gy = (c0 - a0) * (1 - u) + (d0 - b0) * u;
      dx = dx * 0.08 - gx * 0.92; dy = dy * 0.08 - gy * 0.92;
      const l = Math.sqrt(dx * dx + dy * dy);
      if (l < 1e-6) break;
      dx /= l; dy /= l;
      const nx = px + dx, ny = py + dy;
      const jx = Math.floor(nx), jy = Math.floor(ny), s = nx - jx, t = ny - jy, q = jy * N + jx;
      const h0 = a0 * (1 - u) * (1 - w) + b0 * u * (1 - w) + c0 * (1 - u) * w + d0 * u * w;
      const h1 = h[q] * (1 - s) * (1 - t) + h[q + 1] * s * (1 - t) + h[q + N] * (1 - s) * t + h[q + N + 1] * s * t;
      const dh = h1 - h0;
      const cap = Math.max(-dh, 0.004) * v * water * 3.2;
      if (load > cap || dh > 0) {
        const put = dh > 0 ? Math.min(dh, load) : (load - cap) * 0.25;
        load -= put;
        h[k] += put * (1 - u) * (1 - w); h[k + 1] += put * u * (1 - w); h[k + N] += put * (1 - u) * w; h[k + N + 1] += put * u * w;
      } else {
        const take = Math.min((cap - load) * 0.3, -dh);
        for (const b of brush) h[k + b[1] * N + b[0]] -= take * b[2];
        load += take;
      }
      v = Math.sqrt(Math.max(0.01, v * v - dh * 5));
      water *= 0.985;
      px = nx; py = ny;
    }
  }
}

export function sample(h: Float32Array, n: number, x: number, z: number): number {
  const u = Math.min(n - 1.001, Math.max(0, (x / SPAN + 0.5) * n - 0.5)), v = Math.min(n - 1.001, Math.max(0, (z / SPAN + 0.5) * n - 0.5));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * n + i;
  return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + n] * (1 - a) + h[k + n + 1] * a) * b;
}
/** Two passes of a box of 2r + 1 cells, over what of it lies on the map: a constant stays what it is, up to the border. */
export function blur(src: Float32Array, r: number): Float32Array {
  // one line of the map, `step` cells apart, from `at` on
  const line = function (a: Float32Array, out: Float32Array, at: number, step: number): void {
    let s = 0;
    for (let x = 0; x < Math.min(r, N); x++) s += a[at + x * step];
    for (let x = 0; x < N; x++) {
      if (x + r < N) s += a[at + (x + r) * step];
      if (x - r - 1 >= 0) s -= a[at + (x - r - 1) * step];
      out[at + x * step] = s / (Math.min(N - 1, x + r) - Math.max(0, x - r) + 1);
    }
  };
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(N * N), out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) line(a, tmp, y * N, 1);
    for (let x = 0; x < N; x++) line(tmp, out, x, N);
    a = out;
  }
  return a;
}
/** Where the water gathers: every cell hands its own cell of rain, and all it was given, to its lowest neighbour, from the top down. */
export function gather(h: Float32Array): Float32Array {
  const order = new Uint32Array(N * N), BK = 8192, count = new Uint32Array(BK + 1);
  const bucket = function (v: number): number { return Math.min(BK - 1, Math.max(0, Math.floor((SUMMIT + 2 - v) / (SUMMIT + 6) * BK))); };
  for (let k = 0; k < N * N; k++) count[bucket(h[k]) + 1]++;
  for (let b = 0; b < BK; b++) count[b + 1] += count[b];
  for (let k = 0; k < N * N; k++) order[count[bucket(h[k])]++] = k;
  const acc = new Float32Array(N * N).fill(1);
  const around = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
  for (let o = 0; o < N * N; o++) {
    const k = order[o], x = k % N, y = (k / N) | 0;
    if (x < 1 || y < 1 || x > N - 2 || y > N - 2) continue;
    let best = -1, drop = 0;
    for (let n = 0; n < 8; n++) { const d = (h[k] - h[k + around[n]]) * (n < 4 ? 1 : 0.7071); if (d > drop) { drop = d; best = k + around[n]; } }
    if (best >= 0) acc[best] += acc[k];
  }
  return acc;
}

/** How much of the moon's light (MOONLIGHT) reaches the ground, 0..1: the ridges' long shadows, softer the farther they fall. 256 x 256. */
export function moonShade(h: Float32Array): Uint8Array {
  const n = 256, out = new Uint8Array(n * n), flat = Math.hypot(MOONLIGHT[0], MOONLIGHT[2]);
  const dx = MOONLIGHT[0] / flat, dz = MOONLIGHT[2] / flat, up = MOONLIGHT[1] / flat, step = 0.55;
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = ((i + 0.5) / n - 0.5) * SPAN, z = ((j + 0.5) / n - 0.5) * SPAN, y = sample(h, N, x, z);
    let lit = 1;
    for (let s = step * 1.5; lit > 0 && y + up * s < SUMMIT + 1; s += step) {
      const over = y + up * s - sample(h, N, x + dx * s, z + dz * s); // how far the ray passes over the ground there
      lit = Math.min(lit, 0.5 + over / (0.12 + 0.07 * s));
    }
    out[k] = Math.round(255 * clamp01(lit));
  }
  return out;
}

export interface Mountain {
  height: Float32Array;     // N x N, world units
  surf: THREE.DataTexture;  // normal x, normal z, how hollow the ground is, the veins (where water would gather)
  lava: THREE.DataTexture;  // the rivers: how deep in one, how far down it (0 at its spring, 1 at the shore), the vent's; a: the far side's
  shade: THREE.DataTexture; // how much of the moon's light arrives (moonShade)
  vol: THREE.Data3DTexture; // a tiling cloud of noise: soft in r, billows in g
}
let baked: Mountain | null = null;
/** Baked at the first call (about a third of a second), then kept: every Cyber Fuji is the same mountain. */
export function mountain(): Mountain {
  if (baked) return baked;
  const h = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = rawHeight(((i + 0.5) / N - 0.5) * SPAN, ((j + 0.5) / N - 0.5) * SPAN);
  const dry = h.slice();
  erode(h, 42000);
  // the rain digs a moat round the summit, where every drop begins: the rim keeps the shape it had
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N - 0.5) * SPAN, z = ((j + 0.5) / N - 0.5) * SPAN, r = Math.sqrt(x * x + z * z), k = j * N + i;
    const keep = Math.min(1, Math.max(0, (RIM + 7 - r) / 7));
    if (keep > 0) h[k] += (dry[k] - h[k]) * keep * (1.6 - 0.6 * keep) * 0.94;
  }

  const acc = gather(h);
  const soft = blur(h, 4), veins = acc.map(function (v) { return Math.min(1, Math.max(0, (Math.log(v) - 1.6) / 4)); });
  const surf = new Uint8Array(N * N * 4), cell = SPAN / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x;
    const gx = (h[y * N + Math.min(N - 1, x + 1)] - h[y * N + Math.max(0, x - 1)]) / (2 * cell);
    const gz = (h[Math.min(N - 1, y + 1) * N + x] - h[Math.max(0, y - 1) * N + x]) / (2 * cell);
    const l = 1 / Math.sqrt(gx * gx + gz * gz + 1);
    surf[k * 4] = Math.round((-gx * l * 0.5 + 0.5) * 255);
    surf[k * 4 + 1] = Math.round((-gz * l * 0.5 + 0.5) * 255);
    surf[k * 4 + 2] = Math.round(Math.min(1, Math.max(0, 0.5 + (soft[k] - h[k]) * 1.4)) * 255);
    // (a line one texel wide is a stair on the screen: its neighbours take a little of it)
    const at = function (dx: number, dy: number): number { return veins[Math.min(N - 1, Math.max(0, y + dy)) * N + Math.min(N - 1, Math.max(0, x + dx))]; };
    const side = (at(-1, 0) + at(1, 0) + at(0, -1) + at(0, 1)) * 0.25, corner = (at(-1, -1) + at(1, -1) + at(-1, 1) + at(1, 1)) * 0.25;
    surf[k * 4 + 3] = Math.round(Math.min(1, veins[k] * 0.62 + side * 0.34 + corner * 0.10) * 255);
  }

  // ---- the rivers: from the crater's rim (and the side vent) down the worn slope to the shore, branching ----
  const riv = new Uint8Array(NL * NL * 4), R = rng(5);
  interface Run { x: number; z: number; dx: number; dz: number; far: number; w: number; vent: number; aim: number; kids: number }
  const runs: Run[] = [];
  for (let i = 0; i < 11; i++) {
    const a = (i + 0.25 + 0.5 * R()) / 11 * 3.7 - 1.85; // the side the camera sees: +z is towards it
    runs.push({ x: Math.sin(a) * RIM * 1.05, z: Math.cos(a) * RIM * 1.05, dx: Math.sin(a), dz: Math.cos(a), far: 0, w: 0.17 + 0.15 * R(), vent: 0, aim: a, kids: 2 });
  }
  for (let i = 0; i < 3; i++) runs.push({ x: VENT[0] + (i - 1) * 0.8, z: VENT[1] + 1.2, dx: 0.5 + 0.25 * i, dz: 0.8, far: 0, w: 0.2, vent: 1, aim: 0.55 + 0.24 * i, kids: 1 });
  const step = 0.09, scale = NL / SPAN;
  let behind = 8; // and on the far side, which only the way round it shows (ringOf): in a channel of their own, lit only there
  while (runs.length || behind) {
    if (!runs.length) {
      const a = Math.PI + (--behind - 3.5) * 0.3;
      runs.push({ x: Math.sin(a) * RIM * 1.05, z: Math.cos(a) * RIM * 1.05, dx: Math.sin(a), dz: Math.cos(a), far: 0, w: 0.17 + 0.15 * R(), vent: 0, aim: a, kids: 2 });
    }
    const c = runs.pop() as Run, far = behind < 8;
    let next = 5 + 9 * R();
    for (let i = 0; i < 900; i++) {
      const e = 0.35;
      const gx = sample(soft, N, c.x + e, c.z) - sample(soft, N, c.x - e, c.z), gz = sample(soft, N, c.x, c.z + e) - sample(soft, N, c.x, c.z - e);
      const l = Math.sqrt(gx * gx + gz * gz) + 1e-5;
      const wander = 1.5 * (vnoise(c.far * 0.42 + 31 * c.w * 100, 3.3) - 0.5);
      // down the gully, but also outwards: left to the slope alone they would all find the one deepest valley
      const off = mod(Math.atan2(c.x, c.z) - c.aim + Math.PI, 2 * Math.PI) - Math.PI, way = c.aim - 0.8 * Math.max(-0.5, Math.min(0.5, off)), ox = Math.sin(way), oz = Math.cos(way);
      const wx = -gx / l * 0.3 + ox * 0.9 - oz * wander, wz = -gz / l * 0.3 + oz * 0.9 + ox * wander;
      c.dx = c.dx * 0.9 + wx * 0.1; c.dz = c.dz * 0.9 + wz * 0.1;
      const m = 1 / (Math.sqrt(c.dx * c.dx + c.dz * c.dz) + 1e-5);
      c.x += c.dx * m * step; c.z += c.dz * m * step; c.far += step;
      const y = sample(h, N, c.x, c.z);
      if (y < -0.4 || Math.sqrt(c.x * c.x + c.z * c.z) > FOOT + 1) break;
      const path = Math.min(1, c.far / 48);
      const w = (c.w * (1 + 1.3 * path)) * (0.75 + 0.5 * vnoise(c.far * 1.7, c.w * 90)), reach = w * 2.6;
      const cu = (c.x / SPAN + 0.5) * NL, cv = (c.z / SPAN + 0.5) * NL, rr = Math.ceil(reach * scale);
      for (let v = Math.max(0, Math.floor(cv) - rr); v <= Math.min(NL - 1, Math.floor(cv) + rr); v++) {
        for (let u = Math.max(0, Math.floor(cu) - rr); u <= Math.min(NL - 1, Math.floor(cu) + rr); u++) {
          const ex = (u + 0.5 - cu) / scale, ez = (v + 0.5 - cv) / scale, g = Math.exp(-(ex * ex + ez * ez) / (w * w)) * 255;
          const k = (v * NL + u) * 4;
          if (far) { if (g > riv[k + 3]) riv[k + 3] = g; } else if (g > riv[k]) { riv[k] = g; riv[k + 1] = Math.round(path * 255); riv[k + 2] = c.vent * 255; }
        }
      }
      if (c.far > next && c.kids > 0) {
        next = c.far + 8 + 10 * R(); c.kids--;
        const s = R() < 0.5 ? -1 : 1;
        runs.push({ x: c.x, z: c.z, dx: c.dx * m * 0.7 - s * c.dz * m * 0.7, dz: c.dz * m * 0.7 + s * c.dx * m * 0.7, far: c.far, w: c.w * 0.72, vent: c.vent, aim: c.aim + s * (0.07 + 0.08 * R()), kids: c.kids > 0 ? 1 : 0 });
      }
    }
  }

  // ---- noise in three dimensions, tiling: smooth in r, billowing (cells) in g ----
  const V = 48, vol = new Uint8Array(V * V * V * 4);
  const lat = function (per: number, x: number, y: number, z: number, s: number): number { return hash2(mod(x, per) + 57 * mod(y, per) + s * 1013, mod(z, per) + s * 7); };
  const value = function (p: number, per: number, x: number, y: number, z: number, s: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let f = x - ix, g = y - iy, k = z - iz;
    f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); k = k * k * (3 - 2 * k);
    let r = 0;
    for (let c = 0; c < 8; c++) r += lat(per, ix + (c & 1), iy + ((c >> 1) & 1), iz + (c >> 2), s) * (c & 1 ? f : 1 - f) * ((c >> 1) & 1 ? g : 1 - g) * (c >> 2 ? k : 1 - k);
    return r * p;
  };
  const worley = function (per: number, x: number, y: number, z: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let d = 9;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const px = ix + a, py = iy + b, pz = iz + c;
      const ex = px + lat(per, px, py, pz, 11) - x, ey = py + lat(per, px, py, pz, 12) - y, ez = pz + lat(per, px, py, pz, 13) - z;
      d = Math.min(d, ex * ex + ey * ey + ez * ez);
    }
    return 1 - Math.min(1, Math.sqrt(d));
  };
  for (let z = 0, k = 0; z < V; z++) for (let y = 0; y < V; y++) for (let x = 0; x < V; x++, k += 4) {
    const u = x / V, v = y / V, w = z / V;
    vol[k] = Math.round(255 * (value(0.55, 4, u * 4, v * 4, w * 4, 1) + value(0.28, 8, u * 8, v * 8, w * 8, 2) + value(0.17, 16, u * 16, v * 16, w * 16, 3)));
    vol[k + 1] = Math.round(255 * (0.65 * worley(4, u * 4, v * 4, w * 4) + 0.35 * worley(9, u * 9, v * 9, w * 9)));
    vol[k + 2] = 0; vol[k + 3] = 255;
  }

  const tex = function (data: Uint8Array, n: number): THREE.DataTexture {
    const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  const shade = new THREE.DataTexture(moonShade(h), 256, 256, THREE.RedFormat);
  shade.magFilter = shade.minFilter = THREE.LinearFilter; shade.needsUpdate = true;
  const t3 = new THREE.Data3DTexture(vol, V, V, V);
  t3.format = THREE.RGBAFormat;
  t3.wrapS = t3.wrapT = t3.wrapR = THREE.RepeatWrapping;
  t3.magFilter = t3.minFilter = THREE.LinearFilter;
  t3.needsUpdate = true;
  baked = { height: h, surf: tex(surf, N), lava: tex(riv, NL), shade, vol: t3 };
  return baked;
}

// ---------------------------------------------------------------- what every material of the place shares
const PLACE = GLSL_COMMON + /* glsl */ `
#define CZ ${CENTRE_Z.toFixed(1)}
#define SUMMIT ${SUMMIT.toFixed(1)}
#define SPAN ${SPAN.toFixed(1)}
#define FOOT ${FOOT.toFixed(1)}
#define MOONLIGHT vec3(${MOONLIGHT.map(function (x) { return x.toFixed(3); }).join(', ')})
// a direction on the screen, also of something that has none
vec2 dir2(vec2 v) { return v / max(length(v), 1e-4); }
`;
const WORLD = PLACE + /* glsl */ `
uniform highp sampler3D uVol;
// The live palette brought to set brightnesses (JS, colours()): pale, mid, deep; and its warmest and coolest of the
// three: fire is warm, water and night are cool, whatever the palette
uniform vec3 uPale, uMidc, uDeep, uWarm, uCool;
uniform float uClock;    // the music's beat position, wrapped at 64
uniform vec3 uSunD, uKeyD; // where the sun stands; from where its light rakes the ground
uniform vec4 uSky;       // x day (the sunrise), y stars, z the burning sky, w clouds
uniform vec4 uMist;      // x how much, y how high it stands, z its drift, w the veil before the mountain
uniform float uBank;     // the bank of mist we go through on the way over the lake: all that stands on the far shore is lost in it
uniform vec4 uMoon;      // x azimuth, y height, z size, w light
uniform vec4 uHeat;      // x the crater's glow, y the pillar, z lightning, w where the lightning is
uniform vec4 uWay;       // x the bang (drop), y ring's reach, z ring's strength, w sky turn
uniform float uFog;      // the light that lies in the mist
uniform vec2 uRound;     // the way round the mountain (ringOf): x 1 while we are on it, y how high above we are
// Its own exit and entrance, the night (nightOf): x the sky, y how far from the camera the floor has gone out, z the
// shadow's height on Fuji, w the logo's light. At rest 0, -100, -100, 1
uniform vec4 uNight;

float vol(vec3 p) { return texture(uVol, p).r; }
float bil(vec3 p) { return texture(uVol, p).g; }
float fall(float hi, float lo, float x) { return 1.0 - smoothstep(lo, hi, x); }
vec3 white(vec3 c, float k) { return mix(c, vec3(1.0), k); }
// The black crust of the burning lake: low where the light comes through
float crust(vec2 p) {
  float warp = vol(vec3(p * 0.05, 0.8)) * 0.12;
  return bil(vec3(p * 0.05 + warp, 0.3)) * 0.6 + bil(vec3(p * 0.15 - warp, 0.7)) * 0.4;
}
// How much snow lies at the end where slope and lake meet (p from Fuji's middle): it runs out over the ice in tongues, and
// between them the shore is bare. The mountain and the floor both ask here, so that no line shows where one ends
float shoreSnow(vec2 p) {
  float n = vol(vec3(p * vec2(0.026, 0.012), 0.37)) * 0.6 + vol(vec3(p * vec2(0.085, 0.04), 0.71)) * 0.4;
  float d = length(p) - FOOT - mix(-6.0, 24.0, smoothstep(0.38, 0.62, n)) + 9.0 * (vol(vec3(p * vec2(0.23, 0.11), 0.13)) - 0.5);
  return fall(3.4, -2.6, d);
}
// The colour of heat: a dull warm glow, then the palette's warm colour, then nearly white
vec3 hot(float t) {
  t = max(t, 0.0);
  return uWarm * 1.9 * min(t, 1.3) + white(uPale, 0.4) * 0.95 * smoothstep(0.55, 1.5, t);
}
// The haze low in the sky, which is also what far things fade into
vec3 haze(vec3 rd) {
  float sun = max(dot(normalize(vec3(rd.x, 0.02, rd.z)), normalize(vec3(uSunD.x, 0.02, uSunD.z))), 0.0);
  vec3 night = uDeep * 0.17 + uCool * 0.028;
  vec3 dawn = mix(uDeep * 0.75 + uCool * 0.045, uWarm * 0.42 + uPale * 0.07, pow(sun, 16.0));
  vec3 c = mix(night, dawn, uSky.x);
  float fz = exp(-abs(atan(rd.x, -rd.z)) * 1.6);
  c += uWarm * (uSky.z * (0.006 + 0.045 * fz * fz) + uHeat.x * 0.02 * fz);
  return c * (1.0 - 0.85 * uNight.x);
}
vec3 bareSky(vec3 rd) {
  vec3 zen = uDeep * 0.035 + vec3(0.0006, 0.001, 0.003);
  return mix(haze(rd), zen, 1.0 - exp(-max(rd.y, 0.0) * mix(9.0, 6.0, max(uSky.x, uSky.z))));
}
// Mist lying on the water: six sheets of it, one behind the other, that drift at their own pace. rgb its light, a what
// it lets through
vec3 mistLight(vec3 rd) {
  float sun = max(dot(normalize(vec3(rd.x, 0.02, rd.z)), normalize(vec3(uSunD.x, 0.02, uSunD.z))), 0.0);
  return haze(rd) * 0.7 + mix(uCool, uPale, 0.6) * (uFog + 0.14 * uSky.x) * (1.0 - 0.9 * uNight.x) + uWarm * (uSky.z * 0.05 + uSky.x * 0.35 * pow(sun, 24.0) * (1.0 - uNight.x));
}
vec4 mistOn(vec3 ro, vec3 rd, float far) {
  if (uMist.x + uBank < 0.004 || rd.z > -0.02) return vec4(0.0, 0.0, 0.0, 1.0);
  float tr = 1.0;
  vec3 light = mistLight(rd), sum = vec3(0.0);
  float top = max(uMist.y * 1.7, 13.0 * step(0.004, uBank));
  for (int i = 0; i < 6; i++) {
    float k = float(i), z = -7.0 - 9.5 * k - 1.35 * k * k, t = (z - ro.z) / rd.z;
    if (t < 3.0) continue;
    if (t > far) break;
    vec3 p = ro + rd * t;
    if (p.y < 0.0 || p.y > top) continue;
    float s = 1.0 + 0.23 * k, dir = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
    float n = vol(vec3(p.x * 0.019 / s + dir * uMist.z + k * 0.31, p.y * 0.065, k * 0.37)) * 0.66
      + vol(vec3(p.x * 0.062 / s + dir * uMist.z * 2.0, p.y * 0.17, k * 0.21 + 0.4)) * 0.34;
    float d = smoothstep(0.42, 0.66, n + 0.08 * uMist.x) * exp(-p.y * 2.4 / uMist.y);
    float o = clamp(d * uMist.x * (0.05 + 0.18 * k), 0.0, 0.92);
    // the bank: patches first, that close as it thickens; its crown stands over the far shore, under the summit, torn and lit by the moon
    float crown = rd.y / -rd.z + 0.34 * (0.5 - n), low = 0.78 - 0.74 * uBank;
    float b = 0.86 * smoothstep(low, low + 0.2, n) * smoothstep(0.0, 0.12, uBank) * fall(0.17, 0.10, crown);
    o = max(o, b) * clamp((far - t) / 7.0, 0.0, 1.0) * smoothstep(3.0, 12.0, t);
    sum += tr * o * light * (0.75 + 0.5 * n + b * (1.5 * smoothstep(0.03, 0.15, crown) + 1.1 * (n - 0.5)));
    tr *= 1.0 - o;
  }
  return vec4(sum, tr);
}
// The veil the mountain hides behind before dawn: torn banks before its slopes. h its height, x across it
float veilAt(vec3 P) {
  if (uMist.w < 0.004) return 0.0;
  float n = vol(vec3(P.x * 0.012 + uMist.z * 2.0, P.y * 0.045, 0.5)) * 0.68 + vol(vec3(P.x * 0.037 - uMist.z * 3.0, P.y * 0.09, 0.2)) * 0.32;
  return uMist.w * smoothstep(0.40, 0.60, n + 0.42 * uMist.w * uMist.w - 0.08);
}
// The same veil before what stands on the shore, looked at along V: it tears where the mountain's does
float veiled(vec3 V) { return V.z > -0.02 ? 0.0 : clamp(veilAt(vec3(0.0, 2.0, 24.0) + (cameraPosition + V * ((CZ + 24.0 - cameraPosition.z) / V.z)) * vec3(1.0, 1.0, 0.0)), 0.0, 1.0); }
vec3 aerial(vec3 col, vec3 ro, vec3 rd, float dist) {
  col = mix(haze(rd), col, exp(-dist * (0.0022 + 0.002 * uSky.z)));
  vec4 m = mistOn(ro, rd, dist);
  return col * m.a + m.rgb + white(uPale, 0.5) * (0.34 * uWay.x * uWay.x);
}
`;

// The sky, all of it at infinity
const SKY = /* glsl */ `
uniform vec4 uSunS;      // x its radius (tangent), y the slats' scroll, z their closing, w its light
uniform vec4 uShoot;     // a shooting star: start azimuth, height, angle, progress
vec3 stars(vec2 w, vec3 rd) {
  vec3 col = vec3(0.0);
  vec2 g = w * 60.0, id = floor(g);
  float h = hash21(id);
  vec2 o = vec2(hash21(id + 7.1), hash21(id + 3.7)) - 0.5;
  float d = length(fract(g) - 0.5 - o * 0.6);
  float tw = 0.6 + 0.4 * sin(uTime * (1.3 + h * 3.0) + h * 40.0);
  col += white(uPale, 0.6) * step(0.86, h) * fall(0.16, 0.02, d) * tw * (0.25 + (h - 0.86) * 5.0);
  g = w * 13.0 + 31.0; id = floor(g); h = hash21(id);
  o = vec2(hash21(id + 1.3), hash21(id + 9.7)) - 0.5;
  vec2 f = fract(g) - 0.5 - o * 0.6;
  float tw2 = 0.55 + 0.45 * sin(uTime * (0.7 + h * 1.5) + h * 17.0) + uHigh * 0.4;
  float core = fall(0.05, 0.0, length(f));
  float flare = (exp(-abs(f.x) * 70.0) * exp(-abs(f.y) * 9.0) + exp(-abs(f.y) * 70.0) * exp(-abs(f.x) * 9.0)) * 0.6;
  col += white(uMidc, 0.6) * step(0.9, h) * (core * 2.4 + flare) * tw2;
  return col;
}
// Where a direction (azimuth, height, radians) is on the photographed storm: half a turn across, and the other half its mirror
// image, so that it closes; it drifts, and its shapes work a little
uniform sampler2D uStorm, uMilky;
vec2 onStorm(vec2 q) {
  vec2 t = vec2(q.x / PI + 0.5 + uMist.z * 0.12, 1.0 - q.y / 0.80);
  return t + 0.012 * (vec2(vol(vec3(t * vec2(2.0, 0.6), uTime * 0.004)), vol(vec3(t * vec2(2.0, 0.6) + 0.5, uTime * 0.004 + 0.3))) - 0.5);
}
float stormAt(vec2 t) { float s = texture2D(uStorm, vec2(t.x, clamp(t.y, 0.004, 0.996))).r; return smoothstep(0.32, 0.98, s); }
float ridge(float a, float s) {
  float x = a * s;
  return 0.55 * abs(fract(x) - 0.5) * 2.0 + 0.3 * abs(fract(x * 2.13 + 0.3) - 0.5) * 2.0 + 0.15 * abs(fract(x * 5.7) - 0.5) * 2.0;
}
vec3 sky(vec3 rd) {
  float az = atan(rd.x, -rd.z), up = max(rd.y, 0.0);
  float dayK = uSky.x, fire = uSky.z;
  vec3 hz = haze(rd), col = bareSky(rd);
  // ---- stars, the milky way, the moon ----
  if (uSky.y > 0.004) {
    vec2 w = vec2(az + uWay.w, rd.y);
    float st = uSky.y * smoothstep(0.0, 0.22, rd.y + 0.02);
    col += stars(w, rd) * st;
    // the Milky Way, a photograph of it, climbing out from behind the mountain; what the air was glowing that night is taken out
    vec2 q = rot(-0.62) * (vec2(az * cos(asin(up)), asin(up)) - vec2(0.16, 0.36)), g = vec2(q.x / 1.38 + 0.5, 0.5 - q.y / 0.56);
    float in1 = smoothstep(0.0, 0.16, g.x) * fall(1.0, 0.84, g.x) * smoothstep(0.0, 0.26, g.y) * fall(1.0, 0.74, g.y);
    vec3 far = texture2D(uMilky, g).rgb;
    // (its glow from a softer picture of it, without the camera's own grain; only the stars from the sharp one)
    float l = dot(far, vec3(0.3, 0.5, 0.2)), glow = dot(texture2D(uMilky, g, 2.2).rgb, vec3(0.3, 0.5, 0.2)), cloud = dot(texture2D(uMilky, g, 5.0).rgb, vec3(0.3, 0.5, 0.2)), point = smoothstep(0.07, 0.30, l - cloud);
    col += (mix(uDeep * 2.4 + uCool * 0.25, white(uPale, 0.45), smoothstep(0.05, 0.42, glow)) * max(glow - 0.035, 0.0) * 1.8 + white(uPale, 0.6) * point * l * 1.7) * in1 * st * (1.0 - dayK);
  }
  if (uMoon.w > 0.004) {
    vec3 md = vec3(sin(uMoon.x) * cos(uMoon.y), sin(uMoon.y), -cos(uMoon.x) * cos(uMoon.y));
    vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), md)), my = cross(md, mx);
    float f = dot(rd, md);
    if (f > 0.5) {
      vec2 q = vec2(-dot(rd, mx), dot(rd, my)) / (f * uMoon.z);
      float r = length(q), disc = fall(1.03, 0.97, r);
      float bite = smoothstep(0.93, 1.08, length(q - vec2(0.42, 0.26)) );
      float sea = 0.75 + 0.35 * vol(vec3(q * 0.23, 0.4));
      col *= 1.0 - disc * 0.92 * uMoon.w;
      col += white(uPale, 0.7) * (disc * bite * sea * 1.7 + disc * 0.035 * sea + exp(-max(r - 1.0, 0.0) * 1.3) * 0.05 + exp(-max(r - 1.0, 0.0) * 0.32) * 0.022) * uMoon.w;
    }
  }
  if (uShoot.w > 0.0 && uShoot.w < 1.0) {
    vec2 dir = vec2(cos(uShoot.z), sin(uShoot.z)), pa = vec2(az, rd.y) - (uShoot.xy + dir * uShoot.w * 0.8);
    float along = clamp(-dot(pa, dir), 0.0, 0.24), dl = length(pa + dir * along), fade = sin(uShoot.w * PI);
    col += white(uPale, 0.6) * (exp(-dl * 700.0) * (1.0 - along * 4.0) * 3.0 + exp(-length(pa) * 190.0) * 2.0) * fade * (1.0 - uNight.x);
  }
  // ---- the striped sun ----
  float open_ = 1.0; // the clouds part before it
  if (uSunS.w > 0.004) {
    vec3 sx = normalize(cross(vec3(0.0, 1.0, 0.0), uSunD)), sy = cross(uSunD, sx);
    float f = dot(rd, uSunD);
    if (f > 0.2) {
      vec2 q = vec2(-dot(rd, sx), dot(rd, sy)) / (f * uSunS.x);
      float r = length(q), px = fwidth(q.y) + 1e-4;
      float disc = fall(1.0 + px, 1.0 - px, r);
      // the slats: thick at its foot, none at its crown, sinking through it
      float s = q.y * 5.5 + uSunS.y, gap = clamp(0.42 - q.y * 0.55 + uSunS.z, 0.0, 1.0);
      float sl = abs(fract(s) - 0.5) * 2.0, spx = px * 11.0;
      float cut = smoothstep(gap - spx, gap + spx, sl);
      cut = mix(1.0, cut, step(0.001, gap));
      vec3 sc = mix(uWarm * 1.5, white(uPale, 0.1) * 1.5, smoothstep(-0.9, 0.8, q.y));
      float pump = 1.0 + 0.16 * uBeat;
      open_ = 1.0 - 0.88 * uSunS.w * fall(1.35, 0.95, r);
      col += sc * (disc * cut * 0.8 * pump + (1.0 - disc) * (0.07 * exp(-max(r - 1.0, 0.0) * 3.0) + 0.035 * exp(-max(r - 1.0, 0.0) * 0.9))) * uSunS.w;
    }
  }
  // ---- the land burns to both sides ----
  if (fire > 0.004) {
    float side = smoothstep(0.10, 0.45, abs(az)), tongue = vol(vec3(az * 1.9, up * 1.6 - uTime * 0.05, 0.3)) * 0.6 + vol(vec3(az * 5.3, up * 3.9 - uTime * 0.11, 0.7)) * 0.4;
    col += hot(side * exp(-up * 13.0) * smoothstep(0.30, 0.75, tongue) * (0.55 + 0.2 * uBeat)) * fire * 0.55;
  }
  // ---- clouds high over the place, a photographed storm: lit from under by the sun, or by the fire ----
  if (uSky.w > 0.004 && rd.y > 0.0) {
    float el = asin(min(rd.y, 1.0));
    vec2 q = vec2(az, el), t = onStorm(q), from = q - vec2(0.0, 0.20);
    float s = stormAt(t);                                                  // 0 the heavy cloud, 1 where the light comes through
    vec2 to = -from / max(length(from), 0.05) * vec2(1.0, -1.0);           // on the picture, towards the crater
    float face = clamp((stormAt(t + to * vec2(0.010, 0.022)) - s) * 3.0, -0.5, 1.0); // the side of a cloud that looks at the fire
    float seam = s * s * 1.6;
    float thick = smoothstep(0.62 - 0.75 * uSky.w, 0.92 - 0.55 * uSky.w, 1.0 - s);
    float sun = pow(max(dot(rd, uSunD), 0.0), 6.0), core = exp(-length(vec2(az * 0.8, rd.y - 0.26)) * 2.0);
    vec3 lit = (uWarm * 0.6 + uPale * 0.12) * sun * dayK * (0.25 + seam)
      + hot((0.002 + 0.95 * core * core * seam * s + 0.055 * core * s + (0.10 + 0.75 * core) * core * max(face, 0.0) * (0.4 + s)) * (1.0 + 0.18 * uBeat)) * fire * 0.8
      + white(uPale, 0.4) * uHeat.y * core * (0.06 + seam + 0.6 * max(face, 0.0)) * 0.34
      + uCool * (0.012 + 0.05 * s);
    lit += white(uCool, 0.55) * uHeat.z * exp(-abs(az - uHeat.w) * 3.0) * (0.15 + 1.2 * seam) * 0.9;
    float vis = thick * smoothstep(0.0, 0.05, rd.y) * clamp(uSky.w * 1.3, 0.0, 1.0);
    col = mix(col, uDeep * 0.03 + lit, vis * 0.94 * open_);
  }
  // ---- the pillar's light on the whole sky, and the bang: a ball of light out of the crater ----
  float ax = abs(az), blast = length(vec2(az, rd.y - 0.24));
  col += (white(uPale, 0.5) * 2.2 * exp(-blast * blast * 34.0) + white(uWarm, 0.35) * 2.0 * exp(-blast * 2.6) + white(uPale, 0.5) * 0.34) * uWay.x * uWay.x;
  col += white(uWarm, 0.25) * uHeat.y * (0.10 * exp(-ax * 3.6) + 0.30 * exp(-ax * 11.0));
  // ---- three ranges of hills along the horizon ----
  float px = fwidth(rd.y) + 1e-5;
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float hgt = (0.030 - 0.007 * k) * ridge(az + 3.0 + k * 1.7, 2.6 + k * 1.9) + 0.010 - 0.004 * k;
    float in1 = fall(px, -px, rd.y - hgt);
    vec3 body = mix(hz * (0.62 - 0.24 * k), uDeep * 0.02, 0.35 + 0.22 * k);
    col = mix(col, body, in1);
    col += mix(uWarm, uMidc, 0.35) * exp(-abs(rd.y - hgt) / (px * 1.5)) * (0.05 + 0.5 * dayK * exp(-abs(az - atan(uSunD.x, -uSunD.z)) * 3.0) + 0.25 * fire) * (0.5 + 0.25 * k);
  }
  return col * (1.0 - 0.97 * uNight.x);
}
`;

const SKY_VS = /* glsl */ `
varying vec3 vRd;
void main() {
  // the ray of this corner of the screen (the mirror's bent near plane changes only the matrix's third row)
  vec3 v = vec3((position.xy + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0);
  vRd = transpose(mat3(viewMatrix)) * v;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const SKY_FS = WORLD + SKY + /* glsl */ `
varying vec3 vRd;
void main() {
  vec3 rd = normalize(vRd);
  vec3 col = sky(rd);
  vec4 m = mistOn(cameraPosition, rd, 200.0);
  gl_FragColor = vec4(max(col * m.a + m.rgb, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- Fuji
const FUJI_VS = /* glsl */ `
uniform sampler2D tSurf;
uniform vec2 uShake;     // the ground trembling
uniform float uHull;     // the outline: how far it stands off, in pixels
varying vec3 vP;
void main() {
  vP = position;
  vec3 p = position;
  p.xy += uShake * smoothstep(-1.0, 12.0, p.y);
  if (uHull > 0.0) {
    vec4 s = texture2D(tSurf, p.xz / ${SPAN.toFixed(1)} + 0.5);
    vec3 n = vec3(s.x * 2.0 - 1.0, 0.0, s.y * 2.0 - 1.0);
    n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.05));
    vec4 v = modelViewMatrix * vec4(p, 1.0);
    p += n * uHull * -v.z / (projectionMatrix[1][1] * 540.0);
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FUJI_FS = WORLD + /* glsl */ `
uniform sampler2D tSurf, tLava, tShade, uRibs, uCracks;
uniform vec4 uSnow;      // x where its line stands (height), y its own light, z whiteness over all, w contour light
uniform float uSoul;     // the light of the word that has gone down into the lake: how far up the gullies it has come, 0 .. 1 the crater
uniform vec4 uCrack;     // x how high the cracks have climbed (height), y their light, z the vent, w flow (scrolls)
uniform vec4 uLava;      // x how far down the rivers have run (0..1), y their heat, z the slug of the beat (0..1), w its light
uniform float uWide;     // how far the rivers have left their beds
uniform vec4 uGrid;      // the floor's: y its scroll
uniform float uMolten;   // how much of the lake burns
uniform vec2 uPulse;     // the light that runs up the contours on the beat: its height, its strength
varying vec3 vP;
// Photographed rock on the slope, its ribs running down the mountain on every side of it: ten sectors, each with the picture
// laid straight down its middle, two neighbours running into each other. xy: which way the ground leans, z: how far a stone
// stands out (0.5: not at all). d: how p changes from pixel to pixel (the sectors' seams would show without it)
vec3 sector(sampler2D t, vec2 p, vec4 d, float k, float size) {
  float a = k * TAU / 10.0;
  vec2 T = vec2(cos(a), -sin(a)), D = vec2(sin(a), cos(a)), way = vec2(1.0, 1.15) / size;
  vec3 c = textureGrad(t, vec2(dot(p, T), dot(p, D)) * way + vec2(0.37, 0.61) * mod(k, 10.0), vec2(dot(d.xy, T), dot(d.xy, D)) * way, vec2(dot(d.zw, T), dot(d.zw, D)) * way).rgb;
  vec2 n = c.xy * 2.0 - 1.0;
  return vec3(T * n.x - D * n.y, c.z);
}
// The veins, one texel wide and laid from cell to cell: read as a cubic they are lines and no stairs
float veinAt(vec2 uv) {
  vec2 p = uv * ${N.toFixed(1)} - 0.5, i = floor(p), f = p - i, g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 s0 = w0 + w1, s1 = w2 + w3, a = (i - 0.5 + w1 / s0) / ${N.toFixed(1)}, b = (i + 1.5 + w3 / s1) / ${N.toFixed(1)};
  return (texture2D(tSurf, a).a * s0.x + texture2D(tSurf, vec2(b.x, a.y)).a * s1.x) * s0.y + (texture2D(tSurf, vec2(a.x, b.y)).a * s0.x + texture2D(tSurf, b).a * s1.x) * s1.y;
}
vec3 skin(sampler2D t, vec2 p, vec4 d, float size) {
  float a = atan(p.x, p.y) / TAU * 10.0, k = floor(a);
  return mix(sector(t, p, d, k, size), sector(t, p, d, k + 1.0, size), smoothstep(0.32, 0.68, a - k));
}
void main() {
  vec3 W = vP + vec3(0.0, 0.0, CZ), V = W - cameraPosition;
  float dist = length(V), h = vP.y;
  V /= dist;
  vec2 uv = vP.xz / SPAN + 0.5;
  vec4 s = texture2D(tSurf, uv);
  vec3 n = vec3(s.x * 2.0 - 1.0, 0.0, s.y * 2.0 - 1.0);
  n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.02));
  float cav = s.z;
  float g1 = vol(vP * vec3(0.05, 0.02, 0.05)), g2 = vol(vP * 0.19 + 0.3), g3 = vol(vP * vec3(0.7, 0.5, 0.7));
  vec4 dp = vec4(dFdx(vP.xz), dFdy(vP.xz));
  vec3 ribs = skin(uRibs, vP.xz, dp, 19.0), cracks = skin(uCracks, vP.xz, dp, 7.0);
  float stone = ribs.z * 0.6 + cracks.z * 0.4, vein = veinAt(uv + (cracks.xy * 0.5 + ribs.xy) * 0.0022);
  vec3 nb = normalize(n + vec3(ribs.x, 0.0, ribs.y) * 0.95 + vec3(cracks.x, 0.0, cracks.y) * 0.6);

  // ---- rock, forest at the foot, snow lying deeper in the gullies ----
  vec3 rock = mix(uDeep, uMidc, 0.25) * (0.10 + 0.16 * g2) * (0.45 + 1.1 * stone) * (1.25 - 0.7 * cav);
  float wood = fall(6.5, 2.0, h + (g2 - 0.5) * 5.0);
  rock = mix(rock, uDeep * 0.05 * (0.5 + g3), wood * (1.0 - uSnow.z));
  rock += (uCool * 0.10 + uPale * 0.05) * stone * uSnow.z; // a winter's bare rock is frosted
  float line = h - uSnow.x + (g1 - 0.5) * 6.0 + (cav - 0.5) * 9.0 + (vein - 0.3) * 1.5 + (0.5 - stone) * 7.0 + 7.0 * uSnow.z;
  float snow = smoothstep(-0.5, 0.7, line + (g3 - 0.5) * 1.4) * smoothstep(0.30, 0.52, n.y + 0.30 * (cav - 0.4) + 0.5 * uSnow.z);
  snow *= 1.0 - 0.9 * smoothstep(0.62, 0.74, stone + 0.5 * (0.82 - n.y) - 0.10 * cav); // what stands out steep stays bare
  if (uSnow.z > 0.25) snow *= mix(1.0, smoothstep(0.0, 0.3, shoreSnow(vP.xz) + 0.45 - 0.75 * smoothstep(0.42, 0.62, stone)), smoothstep(0.25, 0.9, uSnow.z));
  vec3 snowC = white(uPale, 0.45 + 0.3 * uSnow.z);
  vec3 alb = mix(rock, snowC * 0.95 * (0.82 + 0.18 * g3) * (1.1 - 0.35 * cav), snow);

  // ---- light: the sunrise raking it from the sun's side, the moon, the sky, and its own fire ----
  float key = max(dot(nb, uKeyD), 0.0), rim = pow(1.0 - clamp(dot(nb, -V), 0.0, 1.0), 3.0);
  float moon = max(dot(nb, MOONLIGHT), 0.0) * texture2D(tShade, uv).r;
  float ao = clamp(1.25 - 0.9 * cav, 0.25, 1.0);
  vec3 light = (uDeep * 0.7 + uCool * 0.14) * (0.45 + 0.55 * nb.y) * ao * (0.55 + 0.45 * uSky.x + 0.5 * uSky.y) * (1.0 - 0.45 * uSnow.z);
  light += (uWarm * 0.9 + uPale * 1.15) * key * uSky.x;
  light += white(uCool, 0.55) * moon * uMoon.w * (1.0 + 0.6 * uSnow.z);
  vec3 toC = vec3(0.0, SUMMIT + 9.0, 0.0) - vP;
  float cl = dot(toC, toC);
  light += (uWarm * 2.2 + uPale * 0.6) * max(dot(nb, toC / sqrt(cl)), 0.0) * (uHeat.x * 1.0 + uHeat.y * 3.0) / (1.0 + cl * 0.006);
  light += white(uCool, 0.5) * uHeat.z * 0.7 * (0.3 + nb.y);
  vec3 col = alb * light;
  col += snowC * snow * uSnow.y * (0.10 + 0.9 * smoothstep(8.0, SUMMIT, h)); // the snow glowing by itself
  col += (uWarm * 0.8 + uPale * 0.2) * rim * 0.10 * uSky.x;

  // ---- the neon map: height lines, and the light that runs up them on the beat ----
  float f = h / 1.35, fw = fwidth(f) + 1e-4;
  float ln = fall(1.6, 0.3, abs(fract(f - 0.5) - 0.5) / fw) * fall(0.9, 0.3, fw);
  float run = exp(-abs(h - uPulse.x) * 0.42) * uPulse.y;
  vec3 neon = mix(uMidc, uCool, 0.4) * 1.5;
  col += (neon * 0.13 + mix(neon, white(uPale, 0.3) * 1.2, 0.5) * run * 0.75) * ln * uSnow.w * (1.0 - 0.75 * snow) * smoothstep(-0.2, 1.5, h);
  col += neon * 0.05 * run * uSnow.w * ao;

  // ---- cracks of light climbing the worn gullies ----
  vec4 r = texture2D(tLava, uv);
  if (r.w * uRound.x > r.x) r = vec4(r.w * uRound.x, clamp((length(vP.xz) - ${RIM.toFixed(1)}) / 45.0, 0.0, 1.0), 0.0, r.w); // a far river: how far down it is, by its place
  float vent = mix(1.0, uCrack.z, step(0.5, r.z));
  if (uCrack.y > 0.003) {
    float up = fall(0.0, -3.0, h - uCrack.x + (g1 - 0.5) * 7.0);
    float tip = exp(-abs(h - uCrack.x + (g1 - 0.5) * 7.0) * 0.45);
    float thin = smoothstep(0.14, 0.46, vein), web = (thin * thin + 0.8 * smoothstep(0.25, 0.9, r.x)) * mix(0.3, 1.0, smoothstep(0.5, 6.0, h)); // (at the foot, where all of them meet, less of each)
    float beatK = 0.55 + 0.75 * uBeat;
    col += hot(web * (0.35 + 0.65 * tip) * up * beatK) * uCrack.y * 1.5;
    col += uWarm * 0.10 * up * uCrack.y * smoothstep(0.1, 0.5, vein) * beatK;
  }
  // ---- and the word's own light among them, from where it sank up to the crater: that is where it comes out again ----
  if (uSoul > 0.003) {
    float d = h - mix(-1.0, SUMMIT + 0.5, uSoul), wide = vP.x / mix(11.0, 3.0, uSoul);
    float glow = (exp(-d * d * 0.16) + 0.45 * step(d, 0.0) * exp(d * 0.16)) * exp(-wide * wide) * smoothstep(-4.0, 4.0, vP.z) * smoothstep(0.0, 0.1, uSoul);
    col += (uMidc * 2.2 + white(uPale, 0.4) * 0.5) * glow * (0.10 + 1.5 * smoothstep(0.10, 0.42, vein)) * (0.75 + 0.45 * uBeat);
  }
  // ---- the rivers ----
  if (uLava.y > 0.003) {
    float path = r.y, on = fall(uLava.x + 0.03, uLava.x - 0.03, path) * vent;
    float bed = smoothstep(mix(0.10, 0.02, uWide), mix(0.75, 0.22, uWide), r.x);
    // a crust that breaks as it is carried down
    float cr = bil(vec3(vP.x * 0.16, path * 7.0 - uCrack.w, vP.z * 0.16)) * 0.65 + vol(vec3(vP.x * 0.33, path * 15.0 - uCrack.w * 2.0, vP.z * 0.33)) * 0.35;
    float open = fall(0.78, 0.38, cr);
    float slug = exp(-abs(path - uLava.z) * 14.0) * uLava.w;
    float front = exp(-abs(path - uLava.x) * 18.0) * step(uLava.x, 0.99);
    float cold = fall(0.75, 0.25, uLava.y), ember = smoothstep(0.55, 0.95, r.x) * open;
    float t = bed * on * mix(0.26 + 0.62 * open + 0.45 * slug + 0.7 * front, 1.9 * ember * (0.8 + 0.4 * uBeat) + 0.10 * open, cold) * uLava.y;
    col = mix(col, col * 0.25, bed * on * mix(min(uLava.y, 1.0), 0.85 * min(uLava.y * 7.0, 1.0), cold));
    col += hot(t) * 1.15;
    // the light it throws on the ground beside it: its own map, blurred
    vec4 g = textureLod(tLava, uv, 4.5);
    g.x += g.w * uRound.x;
    col += (uWarm * 1.3) * (alb * 3.0 + 0.05) * g.x * fall(uLava.x + 0.1, uLava.x - 0.1, g.y / max(g.x * 1.2, 0.05) * 0.5) * uLava.y * (1.1 + 0.8 * slug);
  }
  // ---- seen from all round, the burning lake eats into the foot: bays and spits, no round edge ----
  if (uRound.x > 0.003 && h < 6.0) {
    vec2 p = W.xz;
    float bay = 12.0 * smoothstep(0.34, 0.66, vol(vec3(p * 0.021, 0.44)) * 0.65 + vol(vec3(p * 0.075, 0.12)) * 0.35);
    float drowned = smoothstep(-1.2, 1.2, length(vP.xz) - FOOT + bay) * uRound.x * uMolten;
    float open = fall(0.53, 0.37, crust(vec2(p.x, p.y - uGrid.y)));
    col = mix(col, uDeep * 0.02 + uWarm * 0.012 + hot(open * open * (0.42 + 0.16 * uBeat)) * 0.8 * (1.0 - 0.4 * uRound.y), drowned);
    col += hot(0.5 * exp(-abs(length(vP.xz) - FOOT + bay) * 0.9)) * 0.5 * uRound.x * uMolten; // where rock and fire meet
  }
  // the crater's edge burning
  float lip = smoothstep(SUMMIT - 1.6, SUMMIT + 0.4, h) * fall(5.0, 2.0, length(vP.xz));
  col += hot(lip * (uHeat.x * 0.9 + uHeat.y * 1.6));

  // ---- a village at the foot: a few hundred windows along the shore ----
  vec2 vc = vP.xz * 1.9, vi = floor(vc);
  float vh = hash21(vi + 3.0);
  float near = fall(2.6, 0.5, h) * smoothstep(-0.05, 0.25, h) * smoothstep(0.35, 0.62, vol(vec3(vi * 0.021, 0.7)));
  float lamp = step(0.72, vh) * fall(0.42, 0.10, length(fract(vc) - 0.5));
  col += mix(uWarm, uPale, fract(vh * 37.0)) * lamp * near * (0.7 + 0.3 * sin(uTime * (0.4 + vh) + vh * 90.0)) * (1.3 - 0.7 * uSky.x) * (1.0 - 0.8 * min(uLava.y, 1.0)) * (1.0 - 0.8 * uSnow.z) * 1.4;

  // its own exit: the shadow climbs from the foot, the summit keeps the light last
  col *= 1.0 - 0.95 * fall(3.0, -3.0, h - uNight.z);
  col = aerial(col, cameraPosition, V, dist);
  // the veil the mountain hides behind before dawn
  col = mix(col, bareSky(V) + mistLight(V) * 0.10, clamp(veilAt(vP), 0.0, 1.0));
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
const HULL_FS = WORLD + /* glsl */ `
uniform vec4 uEdge;      // x its light, y how much of it is fire
varying vec3 vP;
void main() {
  vec3 W = vP + vec3(0.0, 0.0, CZ), V = W - cameraPosition;
  float dist = length(V), h = vP.y;
  V /= dist;
  vec3 c = mix(mix(uMidc, uPale, 0.35) * 1.5, hot(0.7), uEdge.y);
  c *= uEdge.x * (0.75 + 0.6 * uBeat) * smoothstep(-2.0, 13.0, h);
  c *= 1.0 - fall(3.0, -3.0, h - uNight.z);
  vec4 m = mistOn(cameraPosition, V, dist);
  c = mix(c, bareSky(V) + mistLight(V) * 0.10, clamp(veilAt(vP), 0.0, 1.0)) * m.a + m.rgb;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- the floor: grid, lake, ice
const FLOOR_VS = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vR;
varying vec3 vW;
void main() {
  vR = textureMatrix * vec4(position, 1.0);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FLOOR_FS = WORLD + /* glsl */ `
#define CELL ${CELL.toFixed(2)}
uniform sampler2D tDiffuse;
uniform vec4 uGrid;      // x the grid's light, y its scroll (floor units), z the kick's sideways jolt, w rivers of light in it
uniform vec4 uWater;     // x ripples, y the trembling, z ice, w rings of the kick
uniform vec4 uWave;      // x the light wave's place (z in the world), y its strength, z the ring's radius, w the kick's ring strength
uniform float uMolten;   // how much of the lake burns
uniform vec4 uStone[2];  // a great stone over the lake: xy where, z how high (under 0: seconds since it went in), w its light
uniform vec4 uRingAt;    // xy where the kick's ring starts, z beat count, w petals lying on the water
varying vec4 vR;
varying vec3 vW;
float hatch(vec2 g, vec2 fw, float w) {
  vec2 a = abs(fract(g - 0.5) - 0.5) / fw;
  vec2 l = (1.0 - smoothstep(vec2(w * 0.4), vec2(w), a)) * (1.0 - smoothstep(vec2(0.25), vec2(0.8), fw));
  return clamp(l.x + l.y, 0.0, 1.0);
}
// One of the rivers' beds on the grid: x across them (one a unit), id which one, fw a pixel's width there, far along them
float river(float x, float id, float fw, float far, float wave) {
  float hh = hash21(vec2(id, 4.0)), hw = 0.05 + 0.10 * hash21(vec2(id, 9.0));
  float along = fract(far / 60.0 + uClock * floor(1.0 + hash21(vec2(id, 6.0)) * 3.0) / 16.0 + hh * 7.0);
  float wide = max(hw, fw), body = exp(-abs(fract(x + 0.5) - 0.5) / wide) * hw / wide * step(0.52, hh);
  return body * (0.22 + 1.5 * pow(along, 5.0) + 0.6 * wave);
}
void main() {
  vec3 V = vW - cameraPosition;
  float dist = length(V);
  V /= dist;
  vec2 p = vW.xz;
  float near = exp(-dist * 0.028);
  // ---- the water's slope: a slow swell, fine ripples, the kick's rings, the trembling of the build ----
  float t = uTime;
  vec2 q = p * vec2(0.09, 0.05);
  vec2 n = (vec2(vol(vec3(q, t * 0.021)), vol(vec3(q + 0.37, t * 0.021 + 0.5))) - 0.5) * 0.9;
  n += (vec2(vol(vec3(p * vec2(0.31, 0.21), t * 0.05)), vol(vec3(p * vec2(0.31, 0.21) + 0.61, t * 0.05 + 0.5))) - 0.5) * 0.8 * near;
  n *= uWater.x;
  vec2 rc = p - uRingAt.xy;
  float rr = length(rc) + 1e-4, rb = (rr - uWave.z) / (1.2 + uWave.z * 0.06);
  float ring = exp(-rb * rb) * uWave.w;
  n += rc / rr * ring * sin(rb * 5.0) * 0.55;
  float glare = 0.0; // the great stones: their light on the water, and the wave where one has gone in
  for (int i = 0; i < 2; i++) {
    vec4 st = uStone[i];
    if (st.w < 0.003) continue;
    vec2 sc = p - st.xy;
    float d = length(sc) + 1e-3, h = max(st.z, 0.0) + 0.7, gone = max(-st.z, 0.0);
    glare += st.w * 1.6 * exp(-gone * 1.4) * h / (pow(h * h + d * d, 1.5) + 0.2);
    float w = (d - gone * 5.0) / (0.5 + 0.45 * gone), wv = exp(-w * w) * exp(-gone * 0.8) * st.w * step(0.001, gone);
    n += sc / d * wv * sin(w * 4.0) * 1.3;
    glare += wv * 0.30 * exp(-gone * 0.9);
  }
  float shiver = 0.0;
  if (uWater.y > 0.003) {
    // standing waves, as on a plate that is made to sound
    float k = 1.1;
    vec2 a = vec2(p.x, p.y * 0.9);
    float go = TAU * uClock / 8.0; // they run outwards, one length in two bars
    shiver = sin(a.x * k) * sin(a.y * k - go) + sin((a.x + a.y) * k * 0.72 - go) * 0.7 + sin((a.x - a.y) * k * 0.72 + go + 1.0) * 0.7;
    n += vec2(cos(a.x * k + a.y * 0.7), cos(a.y * k - a.x * 0.6)) * shiver * cos(TAU * uClock * 2.0) * 0.32 * uWater.y * near;
  }
  // ---- the mirror ----
  vec2 ruv = vR.xy / vR.w;
  float bend = 0.045 * (0.25 + 0.75 * near);
  ruv += n * vec2(0.5, 1.0) * bend;
  float sm = 0.0016 + 0.011 * uWater.z + 0.004 * uWater.x;
  vec3 refl = texture2D(tDiffuse, ruv).rgb * 0.4 + texture2D(tDiffuse, ruv + vec2(0.0, sm)).rgb * 0.2 + texture2D(tDiffuse, ruv - vec2(0.0, sm)).rgb * 0.2
    + texture2D(tDiffuse, ruv + vec2(0.0, sm * 2.4)).rgb * 0.1 + texture2D(tDiffuse, ruv - vec2(0.0, sm * 2.4)).rgb * 0.1;
  float fres = 0.22 + 0.78 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
  vec3 col = uDeep * 0.02 + refl * fres * (0.92 - 0.35 * uWater.z) * (1.0 - 0.45 * smoothstep(0.1, 0.2, uFog)); // black water under the mist
  // ---- ice and snow on it ----
  float bank = 0.0; // the snow of the slopes, on over the ice
  if (uWater.z > 0.003) {
    float d1 = vol(vec3(p * vec2(0.021, 0.035), 0.3)), d2 = vol(vec3(p * vec2(0.09, 0.2), 0.6));
    float drift = smoothstep(0.52, 0.72, d1 * 0.7 + d2 * 0.3 + 0.10 * uWater.z);
    vec3 ice = (uDeep * 0.5 + uCool * 0.10) * 0.35 + white(uCool, 0.5) * uMoon.w * 0.05;
    col = mix(col, (ice + white(uPale, 0.5) * (0.035 + 0.05 * uMoon.w)) * (0.7 + 0.6 * d2), drift * uWater.z * 0.75);
    bank = shoreSnow(p - vec2(0.0, CZ)) * smoothstep(0.25, 0.9, uWater.z);
    vec3 lies = (uDeep * 0.7 + uCool * 0.14) * (0.30 + 0.27 * uSky.y) + white(uCool, 0.55) * 0.65 * uMoon.w; // the slope's light, on level ground
    col = mix(col, white(uPale, 0.45 + 0.3 * smoothstep(0.25, 0.9, uWater.z)) * (0.72 + 0.3 * d2) * lies, bank);
  }
  // ---- the grid ----
  vec2 g = vec2(p.x + uGrid.z, p.y - uGrid.y) / CELL;
  vec2 fw = fwidth(g) + 1e-5;
  // How far out from Fuji's foot, on every side of it: the floor lies all round the mountain and on to the horizon
  float out1 = max(length(p - vec2(0.0, CZ)) - FOOT, 0.0);
  float wave = exp(-abs(mix(p.y, CZ + FOOT + out1, uRound.x) - uWave.x) * 0.17) * uWave.y;
  float kf = uBeat;
  vec3 lc = mix(uMidc, uPale, 0.18) * 1.35;
  float lines = hatch(g, fw, 1.7) * mix(1.0, smoothstep(0.0, 16.0, out1), uRound.x), fine = hatch(g * 4.0, fw * 4.0, 1.3) * near * near;
  float haloed = exp(-min(abs(fract(g.x - 0.5) - 0.5), abs(fract(g.y - 0.5) - 0.5)) * 9.0) * near;
  float awake = 0.04 + 0.96 * smoothstep(uNight.y - 3.0, uNight.y + 9.0, dist), lit = uGrid.x * awake * (1.0 - bank);
  float burns = mix(1.0, awake, uRound.x) * (1.0 - 0.4 * uRound.y);
  vec3 gl = mix(lc, white(uPale, 0.3) * 1.5, clamp(wave, 0.0, 1.0)) * (0.50 + 0.85 * wave + 0.22 * kf);
  col = mix(col, gl, lines * lit * (0.35 + 0.65 * near));
  col += gl * (fine * 0.10 + haloed * 0.07) * lit;
  col += gl * wave * 0.03 * lit;
  // glints at the crossings, a new set on each beat
  vec2 gi = floor(g + 0.5);
  gi.y = mod(gi.y, ${(2 * GATE_GAP / CELL).toFixed(1)}); // the scroll's wrap is no new set
  float gh = hash21(gi + uRingAt.z * 13.1);
  vec2 gf = fract(g + 0.5) - 0.5;
  col += white(uPale, 0.5) * step(0.94, gh) * exp(-dot(gf, gf) * 260.0) * 2.4 * uBeat * near * lit;
  // ---- the lake takes fire: a black crust that comes towards us with the floor, light in its cracks ----
  if (uMolten > 0.003) {
    float cr = crust(vec2(p.x, p.y - uGrid.y)); // the scroll wraps at ${(2 * GATE_GAP).toFixed(0)}, where it comes round
    float vein = fall(0.53, 0.37, cr), from = exp(-out1 * 0.016), on = uMolten * smoothstep(1.05 - 1.15 * uMolten, 1.35 - 1.15 * uMolten, from + 0.12 * cr);
    on *= mix(1.0, smoothstep(0.30, 0.72, from + 0.35 * (cr - 0.5)), uRound.x); // seen whole, it is a burning shore in dark water
    col = mix(col, col * 0.30 + uWarm * 0.012, on * 0.8);
    col += hot(vein * vein * (0.42 + 0.26 * wave + 0.16 * uBeat)) * on * 0.8 * burns;
  }
  // ---- the rivers of light, on down the grid from the shore ----
  if (uGrid.w > 0.003) {
    float cr = 0.6 + 0.6 * vol(vec3(p.x * 0.4, p.y * 0.12 - uClock * 0.125, 0.2));
    float far = 0.45 * exp(-out1 * 0.006) + 0.55 * exp(-out1 * 0.03);
    if (uRound.x < 0.997) col += hot(river(g.x, floor(g.x + 0.5), fw.x, -p.y, wave) * cr * far) * uGrid.w * (1.0 - uRound.x);
    if (uRound.x > 0.003) {
      // seen from every side they run from the foot straight out: ${RAYS} beds round the mountain
      float ray = atan(p.x, p.y - CZ) * ${(RAYS / (2 * Math.PI)).toFixed(5)}, rw = ${(RAYS / (2 * Math.PI)).toFixed(5)} / (FOOT + out1);
      col += hot(river(ray, mod(floor(ray + 0.5), ${RAYS}.0), rw * max(fwidth(p.x), fwidth(p.y)), out1, wave) * cr * far) * uGrid.w * uRound.x * burns;
    }
  }
  col += hot(min(glare * (0.7 + 0.6 * vol(vec3(p * 0.5, uTime * 0.2))), 1.2)) * 0.8;
  // the crests of the trembling catch the light, more and more
  col += (uWarm * 0.9 + uPale * 0.35) * smoothstep(0.9, 2.0, abs(shiver)) * uWater.y * uWater.y * (0.16 + 0.34 * uBeat) * near;
  col += mix(uCool, uPale, 0.4) * ring * (0.10 + 0.5 * uWater.w) * exp(-rr * 0.02);
  // ---- the shock ring of the drop ----
  float sr = (length(p - vec2(0.0, CZ)) - uWay.y) / 2.2;
  col += white(uWarm, 0.45) * exp(-sr * sr) * uWay.z * 1.6;
  // ---- petals that have come down on the lake ----
  if (uRingAt.w > 0.003) {
    vec2 pc = p * 1.15 + vec2(sin(p.y * 0.3 + t * 0.08) * 0.4 + t * 0.03, t * 0.012), pi = floor(pc);
    float ph = hash21(pi + 11.0), pa = ph * 40.0 + t * 0.12;
    vec2 pf = rot(pa) * (fract(pc) - 0.5 - (vec2(hash21(pi + 1.7), hash21(pi + 5.1)) - 0.5) * 0.5);
    float pd = length(pf * vec2(1.0, 1.7)) - 0.10 * (0.7 + 0.5 * hash21(pi + 2.2));
    float pw = fwidth(pf.x) + 1e-4;
    col = mix(col, mix(uWarm, white(uPale, 0.6), 0.55) * (0.32 + 0.35 * uMoon.w), fall(pw, -pw, pd) * step(1.0 - 0.38 * uRingAt.w, ph) * near);
  }
  // the horizon, where the floor meets the sky
  col += mix(uPale, uMidc, 0.3) * exp(-abs(-V.y) * 170.0) * (0.10 + 0.22 * uBeat) * uGrid.x;
  col *= 1.0 - 0.6 * uNight.x;
  col = aerial(col, cameraPosition, V, dist);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
// ---------------------------------------------------------------- the logo: a chrome body, and the light round it
const LOGO_VS = /* glsl */ `
varying vec3 vN, vW, vL;
void main() {
  vL = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal); // it is only turned and evenly scaled
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const LOGO_FS = WORLD + /* glsl */ `
uniform vec4 uBody;      // x heat, y snow on it, z its light, w how much of the mist lies on it (over the summit little of it does)
uniform vec3 uFace;      // where its face looks: straight at the lake, unless it is turned far
varying vec3 vN, vW, vL;
void main() {
  vec3 V = vW - cameraPosition;
  float dist = length(V);
  V /= dist;
  vec3 n = normalize(vN), rf = reflect(V, n);
  float face = smoothstep(0.75, 0.95, dot(n, uFace) * sign(dot(cameraPosition - vW, uFace)));
  float ly = vL.y / ${(LOGO_WIDTH * 0.1).toFixed(2)};                 // -1 the foot of the letters, 1 their top
  // the 80s chrome: deep sky at the top, bright at its horizon, a hard line, the ground glowing up from below
  const float HL = 0.4;
  float e = fwidth(ly) + 1e-4;
  vec3 topc = mix(mix(uMidc, uPale, 0.5) * 1.35, uDeep * 0.6, smoothstep(HL, 1.0, ly));
  vec3 bot = mix(mix(uDeep, uMidc, 0.6) * 0.9, uMidc * 1.35, fall(HL, -1.0, ly));
  vec3 front = mix(bot, topc, smoothstep(HL - e, HL + e, ly)) + white(uPale, 0.5) * 1.1 * exp(-abs(ly - HL - 0.015) * 38.0);
  // its bevels and sides mirror the place: haze, sun, dark water, and the fire when there is one
  float sunG = pow(max(dot(rf, uSunD), 0.0), 26.0);
  vec3 side = mix(uDeep * 0.12, haze(rf) * 2.2, smoothstep(-0.05, 0.25, rf.y)) + white(uPale, 0.4) * sunG * 2.0 * uSky.x;
  side += (uMidc * 0.5 + uPale * 0.25) * pow(1.0 - clamp(dot(n, -V), 0.0, 1.0), 2.0);
  side += (uWarm * 1.6 + uPale * 0.3) * (uHeat.x * 0.7 + uSky.z * 0.5) * max(-n.y, 0.0);
  vec3 col = mix(side, front, face);
  col += white(uPale, 0.4) * (1.0 - face) * (0.35 + 1.0 * uBeat) * max(n.y * 0.7 + 0.3, 0.0);
  // a glint sweeps across it on every bar
  float gx = (vL.x + vL.y * 1.2 - mix(-7.5, 7.5, uBar)) * 2.3;
  col += white(uPale, 0.6) * exp(-gx * gx) * 0.7 * (0.3 + 0.7 * uInt);
  // out of the fire: white hot, then cooling from its top edges down
  float grain = vol(vec3(vL.xy * 0.17, 0.4)) * 0.7 + vol(vec3(vL.xy * 0.6, 0.8)) * 0.3;
  float heat = clamp(uBody.x * 1.6 - (1.0 - uBody.x) * (0.25 + 1.1 * (grain - 0.2) + 0.25 * ly), 0.0, 1.6);
  col = mix(col, hot(heat * 1.05), clamp(heat * 1.4, 0.0, 1.0) * 0.92);
  // lit from the crater under it
  col += (uWarm * 1.1 + uPale * 0.15) * fall(0.6, -1.0, ly) * (uHeat.x * 0.13 + 0.12 * uHeat.x * uBeat) * (0.5 + 0.5 * face);
  // the fire moving in its polished faces
  float lick = vol(vec3(vL.x * 0.09, vL.y * 0.16 - uClock * 0.125, 0.3)) * 0.6 + vol(vec3(vL.x * 0.23, vL.y * 0.31 - uClock * 0.25, 0.6)) * 0.4;
  col = mix(col, col * (0.35 + 0.9 * lick) + hot(0.55 * smoothstep(0.48, 0.72, lick) * fall(1.1, -1.0, ly)), clamp(uSky.z, 0.0, 1.0) * 0.8 * face);
  // snow settling on every ledge, frost on its faces
  float cap = smoothstep(0.35, 0.75, n.y) + face * smoothstep(0.62, 0.95, vol(vec3(vL.xy * 0.45, 0.2)) * 0.7 + 0.55 * uBody.y * fract(ly * 1.25 + 0.5));
  col = mix(col, white(uPale, 0.6) * (0.55 + 0.3 * n.y), clamp(cap, 0.0, 1.0) * uBody.y * 0.9);
  col = mix(col, col * 0.5 + uCool * 0.06, uBody.y * 0.5 * face);
  col *= uBody.z * uNight.w;
  vec4 m = mistOn(cameraPosition, V, dist);
  m = mix(vec4(0.0, 0.0, 0.0, 1.0), m, uBody.w);
  col = mix(col, bareSky(V) + mistLight(V) * 0.10, veiled(V) * uBody.w); // before dawn it hides with the mountain
  gl_FragColor = vec4(max(col * m.a + m.rgb, 0.0), 1.0);
}`;
const HALO_VS = 'varying vec2 vQ; varying vec3 vW; void main() { vQ = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const HALO_FS = WORLD + /* glsl */ `
uniform sampler2D uSdf;
uniform vec4 uAura;      // x the neon's light, y the dark behind the letters, z heat, w how much of the mist lies on it
varying vec2 vQ;         // logo units: x -1..1 across it
varying vec3 vW;
void main() {
  vec2 b = vec2(1.0, 0.25), c = clamp(vQ, -b, b);
  float d = (texture2D(uSdf, c * vec2(0.5, 2.0) + 0.5).r - 0.5) * 0.25 + length(vQ - c);
  d = max(d, 0.0);
  float edge = fall(1.42, 1.0, abs(vQ.x)) * fall(0.62, 0.3, abs(vQ.y));
  float neon = (exp(-d * 60.0) * 0.9 + exp(-d * 13.0) * 0.16) * edge;
  vec3 col = mix(uMidc * 1.2, hot(0.75), uAura.z) * neon * uAura.x * (0.6 + 0.55 * uBeat);
  float shade = exp(-d * mix(9.0, 6.0, smoothstep(0.6, 0.85, uAura.y))) * edge * uAura.y;
  float k = uNight.w;
  if (uAura.w > 0.01) { vec3 V = vW - cameraPosition; float l = length(V); V /= l; k *= mix(1.0, mistOn(cameraPosition, V, l).a * (1.0 - veiled(V)), uAura.w); }
  gl_FragColor = vec4(max(col * k, 0.0), clamp(shade, 0.0, 1.0) * k); // the dark takes light away, the neon adds it
}`;

// The smoke that swallows the word over the summit: it wells up out of the crater before it, spreads until nothing of it is
// seen but a glow here and there, and lifts off. It stands in the word's own space (it turns to us with it), units of the word
const SMOTHER_VS = 'varying vec3 vL, vE; void main() { vL = position; vE = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const SMOTHER_FS = WORLD + /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uSmother;   // x how far it has spread, y how far it has lifted off, z its rise (integrated, tiles at 1)
varying vec3 vL, vE;
const vec3 LO = vec3(-9.4, -2.9, 0.72), HI = vec3(9.4, 3.2, 3.4);
float dens(vec3 p) {
  float g = uSmother.x, o = uSmother.y, h = max(p.y + 1.5, 0.0);
  vec3 e = min(p - LO, HI - p), q = vec3(p.x * 0.27, p.y * 0.23 - uSmother.z, p.z * 0.27);
  float walls = smoothstep(0.0, 0.5, min(e.x, e.y)) * smoothstep(0.0, 2.1, HI.z - p.z); // (towards us it thins slowly: there the billows stand out)
  if (walls < 0.01 || g < 0.02) return 0.0;
  // a column out of the crater, that widens as it climbs; then what it has carried up rolls out to both sides
  float up = 3.6 * smoothstep(0.0, 0.5, g), out1 = smoothstep(0.25, 1.0, g), x = p.x - 1.6 * o * o;
  float stem = (1.0 - smoothstep(0.3, 1.5, length(vec2(x, 0.8 * (p.z - 1.7))) / (0.34 + 0.36 * h))) * fall(up, up - 1.6, h) * smoothstep(-1.9, -1.2, p.y) * (1.0 - 0.8 * o);
  vec2 R = vec2(mix(0.8, 8.2, out1), mix(0.7, 2.6, out1));
  float cap = 1.0 - smoothstep(mix(0.35, 0.68, out1), 1.2, length(vec2(x, p.y - mix(0.9, -0.05, out1) - 1.7 * o) / R)), body = max(stem * 1.1, cap * smoothstep(0.22, 0.45, g)) * walls;
  if (body < 0.01) return 0.0;
  float b = bil(q) * 0.60 + bil(q * 2.0 + vec3(0.3, -uSmother.z, 0.0)) * 0.27 + bil(q * 5.0 + vec3(0.1, -uSmother.z * 2.0, 0.7)) * 0.16;
  b = 0.52 + (b - 0.52) * (1.0 + 1.8 * o); // (as it lifts off it tears open: holes, no thinning veil)
  return clamp((b + body * 0.96 - 1.03 - 0.8 * o) * 4.6, 0.0, 1.0);
}
void main() {
  vec3 rd = normalize(vL - vE), inv = 1.0 / (rd + vec3(equal(rd, vec3(0.0))) * 1e-5);
  vec3 ta = (LO - vE) * inv, tb = (HI - vE) * inv, mn = min(ta, tb), mx = max(ta, tb);
  float t0 = max(max(mn.x, mn.y), max(mn.z, 0.0)), t1 = min(mx.x, min(mx.y, mx.z));
  if (t1 <= t0) discard;
  const int STEPS = 14;
  float dt = (t1 - t0) / float(STEPS), t = t0 + dt * hash21(gl_FragCoord.xy), tr = 1.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = vE + rd * t;
    float d = dens(p);
    if (d > 0.01) {
      float sh = exp(-dens(p + normalize(vec3(-p.x * 0.2, -1.0, 0.7)) * 0.3) * 3.6), o = 1.0 - exp(-d * dt * 14.0);
      // lit by the crater under it, and by the burning letters it lies on
      vec2 u = p.xy / 5.0, a = vec2(1.0, 0.25), n = clamp(u, -a, a);
      float word = max((texture2D(uSdf, n * vec2(0.5, 2.0) + 0.5).r - 0.5) * 0.25 + length(u - n), 0.0), fire = exp(-(p.y + 1.5) * 0.75) * (1.0 + 0.5 * uBeat);
      vec3 ash = hot((0.02 + 0.8 * fire) * (0.02 + sh) * 0.5) * (0.2 + 0.4 * uHeat.x) + (uDeep * 0.07 + uWarm * 0.035 * uSky.z + uCool * 0.025) * (0.2 + 0.8 * sh);
      ash += white(uPale, 0.4) * uHeat.y * exp(-length(p.xz) * 1.4 - max(p.y, 0.0)) * 0.8;
      ash += hot(0.8) * 0.7 * exp(-word * 16.0 - (p.z - 0.7) * 2.2);
      sum += tr * o * ash;
      tr *= 1.0 - o;
      if (tr < 0.02) break;
    }
    t += dt;
  }
  float k = 1.0 - uNight.x;
  gl_FragColor = vec4(max(sum, 0.0) * k, (1.0 - tr) * k);
}`;

// ---------------------------------------------------------------- the pill clouds (fd2GRw's), standing in the air
const PILL_VS = 'varying vec2 vQ; varying vec3 vW; void main() { vQ = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const PILL_FS = WORLD + /* glsl */ `
uniform vec4 uPill;      // x its light, y its seed, z which of the two shapes, w how blown apart
varying vec2 vQ;
varying vec3 vW;
float sdLine(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0); }
float opSmoothUnion(float d1, float d2, float k) { float h = clamp(0.5 + 0.5 * (d2 - d1) / k, 0.0, 1.0); return mix(d2, d1, h) - k * h * (1.0 - h); }
float sdCloud(vec2 p, vec2 a1, vec2 b1, vec2 a2, vec2 b2, float w) {
  float l1 = sdLine(p, a1, b1), l2 = sdLine(p, a2, b2);
  vec2 ww = vec2(w * 1.5, 0.0), left = max(a1 + ww, a2 + ww), right = min(b1 - ww, b2 - ww), mid = (left + right) * 0.5;
  float bx = sdBox(p - mid, vec2(0.04, abs(a2.y - a1.y) * 0.5)) + w;
  return min(opSmoothUnion(l1, bx, 0.05), opSmoothUnion(l2, bx, 0.05));
}
void main() {
  if (uPill.x < 0.004) discard;
  float t = uTime * 0.5 + uPill.y * 40.0;
  vec2 a = vec2(-0.45 + sin(t + 1.5) * 0.1, -0.125), b = vec2(0.5 + cos(t * 0.9 - 3.6) * 0.1, -0.125);
  vec2 c = vec2(mix(-0.35, -0.75, uPill.z) + cos(t * 0.867 + 3.1) * 0.1, 0.125), d = vec2(mix(-0.05, 0.12, uPill.z) + cos(t * 0.9675 - 1.2) * 0.09, 0.125);
  float v = sdCloud(vQ, a, b, c, d, 0.075) - 0.075;
  float px = fwidth(v) + 1e-5;
  vec3 V = vW - cameraPosition;
  float dist = length(V);
  V /= dist;
  float in1 = fall(px, -px, v), ln = fall(2.2, 0.6, abs(v) / px), glow = exp(-max(v, 0.0) * 34.0);
  float under = fall(0.2, -0.2, vQ.y);
  vec3 body = mix(uDeep, uMidc, 0.3) * (0.05 + 0.10 * under) + uWarm * 0.14 * under * uSky.x;
  body = mix(body, haze(V) * 0.6, 1.0 - exp(-dist * 0.004));
  vec3 edge = mix(uPale, uMidc, 0.45) * (0.8 + 0.35 * uBeat);
  float k = uPill.x * (1.0 - uNight.x);
  vec3 col = body * in1 * 0.93 + (edge * ln + edge * glow * 0.10 * (1.0 - in1)) * 0.95;
  gl_FragColor = vec4(max(col, 0.0) * k, in1 * 0.93 * k);
}`;

// ---------------------------------------------------------------- the eruption: the pillar, and the column of ash
const PILLAR_VS = 'uniform vec4 uBase; varying vec2 vQ; void main() { vQ = position.xy; vec4 v = viewMatrix * vec4(uBase.xyz, 1.0); vec3 up = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0); v.xyz += vec3(1.0, 0.0, 0.0) * position.x * uBase.w + up * position.y; gl_Position = projectionMatrix * v; }';
const PILLAR_FS = WORLD + /* glsl */ `
uniform vec4 uBeam;      // x its light, y its width, z the ring in the air: radius, w its strength
varying vec2 vQ;         // units: x across -40..40, y up from the crater
void main() {
  float y = max(vQ.y, 0.0), ax = abs(vQ.x);
  vec3 col = vec3(0.0);
  if (uBeam.x > 0.003) {
    float w = uBeam.y * (1.0 + 0.55 * exp(-y * 0.5) + y * 0.004);
    float run = vol(vec3(vQ.x * 0.05 / max(w, 0.2) * 2.0, y * 0.012 - uTime * 0.9, 0.2)) * 0.6 + vol(vec3(vQ.x * 0.16, y * 0.03 - uTime * 1.9, 0.7)) * 0.4;
    float core = exp(-ax * ax / (w * w) * 1.6), skirt = exp(-ax / (w * 2.4));
    float shaft = core * (0.7 + 1.1 * run) * 1.35 + skirt * (0.06 + 0.75 * run * run);
    float base = smoothstep(-1.4, 0.4, vQ.y);
    float top = exp(-y * 0.006);
    vec3 c = mix(uWarm * 1.5, white(uPale, 0.6) * 1.6, clamp(core * 1.4, 0.0, 1.0));
    col += c * shaft * base * top * uBeam.x;
    col += white(uWarm, 0.3) * exp(-length(vec2(vQ.x * 0.55, vQ.y)) * 0.28) * uBeam.x * 1.2;
  }
  if (uBeam.w > 0.003) {
    float r = length(vec2(vQ.x, (vQ.y - 2.0) * 3.6)), rb = (r - uBeam.z) / (0.9 + uBeam.z * 0.035);
    col += white(uPale, 0.4) * exp(-rb * rb) * uBeam.w * (vQ.y > 2.0 ? 1.0 : 0.55);
  }
  gl_FragColor = vec4(max(col, 0.0) * (1.0 - uNight.x) * fall(39.0, 30.0, ax), 0.0);
}`;
const PLUME_VS = 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const PLUME_FS = WORLD + /* glsl */ `
uniform vec4 uAsh;       // x how high it stands, y its rise (integrated, tiles at 1), z its wind, w 0 a wisp of smoke, 1 an eruption's column
uniform vec4 uBolt;      // x its light, y its seed, z where it starts (height), w its side
varying vec3 vW;
const vec3 C = vec3(0.0, SUMMIT - 0.6, CZ);
float dens(vec3 p, out float y) {
  y = p.y;
  if (y < 0.0) return 0.0;
  float lean = uAsh.z * y * y * 0.006;
  vec2 c = vec2(p.x - lean, p.z);
  float R = mix(0.7 + 0.16 * y, 1.4 + 0.55 * y + 12.0 * smoothstep(5.0, 24.0, y), uAsh.w);
  float r = length(c) / R;
  if (r > 1.5) return 0.0;
  vec3 q = vec3(c.x * 0.034, y * 0.026 - uAsh.y, c.y * 0.034);
  float b = bil(q) * 0.55 + bil(q * 2.0 + vec3(0.3, -uAsh.y, 0.0)) * 0.25 + bil(q * 5.0 + vec3(0.1, -uAsh.y * 2.0, 0.7)) * 0.21;
  float body = 1.0 - smoothstep(0.25, 1.25, r);
  float reach = fall(uAsh.x * 62.0, uAsh.x * 62.0 - 16.0, y);
  float side = mix(1.0, fall(20.0, 9.0, abs(p.z)), uRound.x); // from the flank its box is seen from its narrow side
  return clamp((b + body * 0.85 - 1.03) * 4.6, 0.0, 1.0) * reach * smoothstep(0.0, 1.5, y) * side;
}
void main() {
  if (uAsh.x < 0.01) discard;
  vec3 ro = cameraPosition - C, rd = normalize(vW - cameraPosition);
  // the box the column stands in
  vec3 lo = vec3(-46.0, 0.0, -20.0), hi = vec3(46.0, 58.0, 20.0);
  vec3 inv = 1.0 / (rd + vec3(equal(rd, vec3(0.0))) * 1e-5);
  vec3 ta = (lo - ro) * inv, tb = (hi - ro) * inv, mn = min(ta, tb), mx = max(ta, tb);
  float t0 = max(max(mn.x, mn.y), max(mn.z, 0.0)), t1 = min(mx.x, min(mx.y, mx.z));
  if (t1 <= t0) discard;
  const int STEPS = 26;
  float dt = (t1 - t0) / float(STEPS), t = t0 + dt * hash21(gl_FragCoord.xy), tr = 1.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    float y, d = dens(p, y);
    if (d > 0.01) {
      float y2, dl = dens(p + normalize(vec3(-p.x * 0.5, -6.0, 5.0)) * 2.3, y2); // towards the fire below, on our side
      float sh = exp(-dl * 1.9);
      float o = 1.0 - exp(-d * dt * 0.62 * mix(0.35, 1.0, uAsh.w));
      float fire = exp(-y * 0.085) * (1.0 + 0.7 * uBeat);
      vec3 l = hot((0.03 + fire) * (0.05 + sh * sh) * 0.62) * (0.3 + 0.6 * uHeat.x) * mix(0.35, 1.0, uAsh.w);
      l += (uDeep * 0.07 + uWarm * 0.035 * uSky.z + uCool * 0.025) * (0.3 + 0.7 * sh);
      l += white(uPale, 0.4) * uHeat.y * exp(-length(p.xz) * 0.16) * 1.3;
      vec3 bp = p - vec3(uBolt.w * (4.0 + uBolt.z * 0.3), uBolt.z, 2.0);
      l += white(uCool, 0.6) * uBolt.x * exp(-dot(bp, bp) * 0.012) * (0.4 + sh) * 1.6;
      sum += tr * o * l;
      tr *= 1.0 - o;
      if (tr < 0.02) break;
    }
    t += dt;
  }
  // the bolt itself: one jagged stroke (and a branch) in the column's face
  if (uBolt.x > 0.02) {
    float tz = (4.0 - ro.z) / rd.z;
    vec2 q = (ro + rd * tz).xy;
    float u = (uBolt.z + 13.0 - q.y) / 24.0;
    if (u > 0.0 && u < 1.0) {
      float s = uBolt.y * 17.0;
      float jag = (vol(vec3(s, q.y * 0.05, 0.1)) - 0.5) * 15.0 + (vol(vec3(s + 0.3, q.y * 0.21, 0.5)) - 0.5) * 4.0 + (vol(vec3(s, q.y * 0.9, 0.8)) - 0.5) * 1.2;
      float x = uBolt.w * (4.0 + uBolt.z * 0.3) + jag * smoothstep(0.0, 0.15, u);
      float w = 0.10 + 0.05 * (1.0 - u);
      float bl = exp(-abs(q.x - x) / w) + 0.10 * exp(-abs(q.x - x) * 0.9);
      sum += white(uCool, 0.75) * bl * uBolt.x * 3.0 * fall(1.0, 0.8, u);
    }
  }
  float a = (1.0 - tr);
  float k = 1.0 - uNight.x;
  gl_FragColor = vec4(max(sum, 0.0) * k, a * mix(1.0, 0.0, uNight.x));
}`;

// ---------------------------------------------------------------- what is in the air
// One field of small things in a box that goes with the camera (each keeps its place in the world): petals; snow; sparks
const TURN = /* glsl */ `
mat3 turn(vec3 a) {
  vec3 c = cos(a), s = sin(a);
  return mat3(c.y * c.z, c.y * s.z, -s.y, s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y, c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y);
}
`;
const FIELD = PLACE + TURN + /* glsl */ `
attribute vec4 aSeed;
uniform vec4 uField;     // x how many (share), y how far they have fallen, z how far the wind took them, w size
uniform vec3 uBoxC;
const vec3 SIZE = vec3(56.0, 28.0, 48.0);
// Where this one is; how: x its strength here, y how fast it falls, z a number of its own
vec3 falling(out vec3 how) {
  float s = aSeed.w, own = fract(s * 7.31);
  vec3 p = aSeed.xyz * SIZE;
  float sp = floor(6.0 + s * 7.0) / 8.0;
  p.y -= uField.y * sp;
  p.x += uField.z * floor(5.0 + own * 8.0) / 8.0 + sin(uTime * (0.5 + own * 0.5) + s * 60.0) * 0.9;
  p.z += sin(uTime * (0.4 + s * 0.5) + own * 60.0) * 0.9;
  p = mod(p - uBoxC + SIZE * 0.5, SIZE) - SIZE * 0.5 + uBoxC;
  float dry = smoothstep(0.0, 0.5, p.y);
  float on = step(aSeed.x * 0.37 + s * 0.63, uField.x) * dry;
  float far = -(viewMatrix * vec4(p, 1.0)).z;
  how = vec3(on * smoothstep(1.6, 5.5, far) * (1.0 - smoothstep(26.0, 40.0, far)), sp, own);
  return p;
}
`;
const PETAL_VS = FIELD + /* glsl */ `
attribute vec4 aKind;
centroid varying vec3 vN;
centroid varying vec4 vK;
varying vec2 vC;         // its own number, its strength
void main() {
  float s = aSeed.w; vec3 how, p = falling(how);
  mat3 r = turn(vec3(uTime * (0.7 + s) + s * 40.0, uTime * (0.5 + how.z * 0.8) + how.z * 40.0, s * 6.28));
  vN = r * normal;
  vK = aKind;
  how.x *= smoothstep(4.0, 11.0, -(viewMatrix * vec4(p, 1.0)).z);
  vC = vec2(s, how.x);
  p += r * position * uField.w * (0.45 + 0.6 * how.z);
  gl_Position = how.x > 0.002 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FALL_VS = FIELD + /* glsl */ `
uniform vec4 uKindF;     // x 0 flakes, 1 sparks; y how much light; z ash (0) or snow (1); w a spark's way: 1 down, -1 up
varying vec2 vQ;
varying vec4 vC;         // rgb free, a its strength
void main() {
  float s = aSeed.w; vec3 how, p = falling(how);
  vec4 v = viewMatrix * vec4(p, 1.0);
  float size = uField.w * (0.6 + 0.8 * how.z);
  if (uKindF.x < 0.5) v.xy += position.xy * size;
  else {
    // a spark is drawn along its way
    vec3 way = mat3(viewMatrix) * normalize(vec3(0.35 + 0.5 * how.z, -how.y * uKindF.w, 0.15));
    vec2 d = dir2(way.xy);
    v.xy += (d * position.y * (2.0 + 3.0 * how.z) + vec2(d.y, -d.x) * position.x * 0.55) * size;
  }
  vQ = position.xy;
  vC = vec4(s, how.z, fract(s * 19.7), how.x);
  gl_Position = how.x > 0.002 ? projectionMatrix * v : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FALL_FS = WORLD + /* glsl */ `
uniform vec4 uField, uKindF;
varying vec2 vQ;
varying vec4 vC;
void main() {
  float k = vC.a * uKindF.y * (1.0 - uNight.x);
  if (uKindF.x < 0.5) {
    float r = dot(vQ, vQ);
    if (r > 1.0) discard;
    float d = exp(-r * 4.0) - 0.018;
    vec3 c = mix(uDeep * 0.35 + hot(0.25 * uSky.z), white(uPale, 0.7) * (0.30 + 0.35 * uMoon.w), uKindF.z);
    gl_FragColor = vec4(max(c * d * k, 0.0), d * 0.75 * vC.a * mix(0.8, 0.35, uKindF.z) * (1.0 - uNight.x));
  } else {
    float d = exp(-vQ.x * vQ.x * 5.0) * fall(1.0, 0.2, abs(vQ.y));
    float tw = 0.55 + 0.45 * sin(uTime * (5.0 + 6.0 * vC.y) + vC.x * 50.0);
    float beat = 0.45 + 1.0 * uBeat;
    gl_FragColor = vec4(hot((0.4 + 0.9 * vC.z) * tw * beat) * d * k, 0.0);
  }
}`;

// What the crater throws: eight throws in the air at once, one on each beat; a stone's way is worked out from its age
const THROWN = PLACE + /* glsl */ `
attribute vec4 aSeed;    // xyz random, w which of the eight throws
uniform vec4 uThrow;     // x beats, by the throws' own count (wrapped at 64), y seconds a beat, z heat, w how many
uniform vec4 uThrowB;    // x beats since the mountain blew: nothing in the air is older; y the side vent's share, z its height, w the last throw that goes higher
// Where it is and how fast it goes; how: x is it in the air, y the life it has left, z and w its own numbers; t: its seconds
void thrown(out vec3 p, out vec3 vel, out vec4 how, out float t) {
  float slot = aSeed.w, born = floor((uThrow.x - slot) / 8.0) * 8.0 + slot, age = uThrow.x - born;
  float bn = mod(born, 64.0);
  float seed = hash21(vec2(bn + 3.0, aSeed.x * 91.0)), s2 = hash21(vec2(aSeed.y * 77.0, bn + 9.0)), s3 = hash21(vec2(aSeed.z * 53.0, bn * 1.7 + 1.0));
  t = max(age * uThrow.y - s3 * 0.12, 0.0);
  bool side = aSeed.x > 1.0 - uThrowB.y;
  // the first throw, and the one of every eighth bar, go higher
  float big = max(step(abs(uThrowB.x - age), 0.6), step(abs(bn - uThrowB.w), 0.5));
  float a = seed * TAU, wide = pow(s2, 0.7) * (side ? 7.0 : 15.0);
  vec3 v0 = vec3(sin(a) * wide, (0.42 + 0.58 * s3) * (side ? 17.0 : 27.0) * (1.0 + 0.28 * big), cos(a) * wide);
  vec3 c = side ? vec3(${VENT[0].toFixed(2)}, uThrowB.z, CZ + ${VENT[1].toFixed(2)}) : vec3(0.0, SUMMIT, CZ);
  const float G = 19.0;
  p = c + v0 * t - vec3(0.0, 0.5 * G * t * t, 0.0); vel = v0 - vec3(0.0, G * t, 0.0);
  float r = length(p.xz - vec2(0.0, CZ)), ground = SUMMIT * max(exp(-max(r - 2.7, 0.0) / 27.0) * 1.25 - 0.25, 0.0);
  float life = clamp(1.0 - age / 7.6, 0.0, 1.0); // out before its throw comes round again, at any tempo
  how = vec4(step(age, uThrowB.x + 0.05) * step(ground, p.y + 0.4) * smoothstep(0.0, 0.05, t), life, s2, s3);
}
`;
const BOMB_VS = THROWN + /* glsl */ `
varying vec2 vQ;
varying float vHot;
void main() {
  vec3 p, vel; vec4 how; float t;
  thrown(p, vel, how, t);
  float on = step(aSeed.y, uThrow.w) * how.x, life = how.y;
  vHot = sqrt(life) * (0.6 + 0.8 * how.w) * uThrow.z;
  vec4 v = viewMatrix * vec4(p, 1.0);
  vec3 dv = mat3(viewMatrix) * vel;
  vec2 d = dir2(dv.xy);
  float size = (0.12 + 0.20 * aSeed.z * aSeed.z) * (0.5 + 0.5 * life);
  v.xy += d * position.y * (size + length(dv.xy) * 0.022) + vec2(d.y, -d.x) * position.x * size;
  vQ = position.xy;
  gl_Position = on * vHot > 0.01 ? projectionMatrix * v : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BOMB_FS = WORLD + /* glsl */ `
varying vec2 vQ;
varying float vHot;
void main() {
  float d = exp(-vQ.x * vQ.x * 5.0) * fall(1.0, 0.0, abs(vQ.y));
  gl_FragColor = vec4(hot(vHot * d) * d * 1.3 * (1.0 - uNight.x), 0.0);
}`;

// The stones among them: scans of real a'a lava, turning over as they fly
const STONE_VS = THROWN + TURN + /* glsl */ `
attribute vec4 aRock;    // of the scan: x how light the stone is there, y how deep in a hollow
centroid varying vec3 vN, vW, vR; // vR: x and y as above, z its heat
void main() {
  vec3 p, vel; vec4 how; float t;
  thrown(p, vel, how, t);
  float size = mix(0.42, 1.5, how.z * how.z) * smoothstep(0.0, 0.08, uThrow.w - aSeed.y) * how.x;
  mat3 m = turn(aSeed.xyz * TAU + (0.8 + 2.6 * aSeed.yzx) * t);
  vN = m * normal;
  vW = p + m * position * size;
  vR = vec3(aRock.xy, sqrt(how.y) * (0.55 + 0.75 * how.w) * uThrow.z);
  gl_Position = size > 0.01 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
// One of the great ones, that come all the way to us
const ROCK_VS = /* glsl */ `
attribute vec4 aRock;
uniform float uRockHot;
centroid varying vec3 vN, vW, vR;
void main() {
  vN = mat3(modelMatrix) * normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vR = vec3(aRock.xy, uRockHot);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const STONE_FS = WORLD + /* glsl */ `
centroid varying vec3 vN, vW, vR;
void main() {
  vec3 V = vW - cameraPosition, toC = vec3(0.0, SUMMIT + 4.0, CZ) - vW;
  float dist = length(V), far = length(toC), deep = vR.y;
  V /= dist;
  vec3 n = vN / max(length(vN), 1e-4);
  // black stone, lit by the fire it comes from and by the burning sky; what looks away from both is nearly night
  vec3 alb = mix(uDeep * 0.5, vec3(0.05), 0.55) * (0.10 + 1.1 * vR.x * vR.x) * (1.2 - 0.9 * deep);
  vec3 light = (uDeep * 0.6 + uCool * 0.12) * (0.6 + 0.4 * n.y) + (uWarm * 2.0 + uPale * 0.5) * max(dot(n, toC / far), 0.0) * (uHeat.x + 2.0 * uHeat.y) * 26.0 / (12.0 + far);
  light += uWarm * uSky.z * (0.10 + 0.55 * max(-n.y, 0.0)) + white(uCool, 0.5) * uHeat.z * (0.4 + 0.5 * n.y);
  vec3 col = alb * light;
  // it cools from its ridges in: the hollows glow last
  float e = vR.z * 1.15 + deep * 2.9 - 2.35, rim = pow(1.0 - min(abs(dot(n, V)), 1.0), 3.0);
  col += hot(e * (0.95 + 0.15 * uBeat)) * smoothstep(0.0, 0.4, e) + hot(0.55 * rim * (0.4 + vR.z));
  col = aerial(col, cameraPosition, V, dist);
  gl_FragColor = vec4(max(col, 0.0) * (1.0 - 0.97 * uNight.x), 1.0);
}`;

// What a great stone leaves in the air: embers and smoke along its way, and where it goes into the lake a fountain and steam
const WAKE_VS = PLACE + /* glsl */ `
attribute vec4 aSeed;
uniform vec4 uTo;        // where it comes down; w how far its way bulges up
uniform vec4 uFly;       // x how far along it is (1: down), y its seconds from the crater to us, z how much there is of it, w its size
varying vec2 vQ;
varying vec3 vK;         // x heat, y how much it hides, z its light when cold
varying float vOwn;
void main() {
  bool wet = aSeed.z > 0.62; // of the fountain
  float own = fract(aSeed.x * 7.13 + aSeed.y * 3.7), puff = step(wet ? 0.95 : 0.55, own);
  float at = wet ? 1.0 : mix(0.06, 0.34, puff) + mix(0.94, 0.66, puff) * aSeed.w, s = (uFly.x - at) * uFly.y;
  vec3 p = mix(vec3(0.0, SUMMIT, CZ), uTo.xyz, at) + vec3(0.0, uTo.w * 4.0 * at * (1.0 - at), 0.0);
  vec3 r = vec3(aSeed.x, aSeed.y, fract(aSeed.x * 17.0 + aSeed.w * 9.0)) * 2.0 - 1.0;
  float size, life;
  vec3 vel = vec3(0.0);
  if (wet) {
    p.y = 0.0;
    // a crown: what flies steeply flies high, the rest falls wide of it
    float a = aSeed.x * TAU, steep = aSeed.w * aSeed.w;
    bool jet = aSeed.y > 0.55; // (half of it a column straight up, half a ring thrown wide)
    vec3 v = vec3(sin(a), 0.0, cos(a)) * mix(jet ? 0.3 + 1.1 * own : 3.4 + 1.5 * own * own, 0.8 + 3.4 * aSeed.y, puff) + vec3(0.0, mix(jet ? 5.0 + 9.0 * aSeed.w : 3.2 + 3.0 * steep, 0.6 + 2.2 * aSeed.w, puff), 0.0);
    p += v * s - vec3(0.0, mix(7.0, 0.5, puff) * s * s, 0.0);
    vel = v - vec3(0.0, 14.0 * s, 0.0);
    life = clamp(1.0 - s / mix(1.5, 1.7, puff), 0.0, 1.0) * step(-0.3, p.y) * smoothstep(0.0, 0.14, s); // (they all start in one point: not all their light)
    size = mix(0.018 + 0.05 * own * own * own, 0.4 + 1.4 * s, puff);
    vK = vec3(mix(1.25, 0.26, puff) * life, puff * 0.16 * life, mix(0.9, 0.07, puff) * life);
  } else {
    p += r * mix(0.55, 0.35, puff) * uFly.w + r * s * mix(0.7, 0.3, puff) + vec3(0.0, mix(-1.6, 0.5, puff) * s, 0.0);
    vel = (uTo.xyz - vec3(0.0, SUMMIT, CZ) + vec3(0.0, uTo.w * 4.0 * (1.0 - 2.0 * at), 0.0)) / uFly.y;
    life = exp(-s * mix(2.6, 1.6, puff)) * (1.0 - smoothstep(1.2, 1.7, uFly.x));
    size = mix(0.02 + 0.05 * own * own, 0.45 + 1.0 * s, puff) * uFly.w;
    vK = vec3(mix(1.5, 0.75 * exp(-s * 3.2), puff) * life, puff * 0.26 * life, puff * 0.02 * life);
  }
  float on = step(0.0, s) * step(0.01, life) * uFly.z;
  vK *= uFly.z;
  vec4 v = viewMatrix * vec4(p, 1.0);
  vK *= smoothstep(mix(1.0, 7.0, puff), mix(4.0, 18.0, puff), -v.z); // no puff of steam lies on the lens
  vec2 dv = (mat3(viewMatrix) * vel).xy, d = dir2(dv);
  v.xy += puff > 0.5 ? position.xy * size : d * position.y * (size + length(dv) * (wet ? 0.008 : 0.016)) + vec2(d.y, -d.x) * position.x * size;
  vOwn = own;
  vQ = position.xy;
  gl_Position = on > 0.004 && -v.z > 1.0 ? projectionMatrix * v : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WAKE_FS = WORLD + /* glsl */ `
varying vec2 vQ;
varying vec3 vK;
varying float vOwn;
void main() {
  float r = dot(vQ, vQ), d = (exp(-r * 3.2) - 0.041) * step(r, 1.0), k = 1.0 - uNight.x;
  if (vK.y > 0.0) d *= smoothstep(0.36, 0.72, vol(vec3(vQ * 0.17 + vOwn * 5.0, uTime * 0.05 + vOwn)) * 0.6 + vol(vec3(vQ * 0.45 + vOwn * 3.0, uTime * 0.09)) * 0.4 + 0.22 * (1.0 - r));
  gl_FragColor = vec4((hot(vK.x) * (vK.y > 0.0 ? 0.35 : 1.6) + mix(uCool, uPale, 0.6) * vK.z) * d * k, clamp(vK.y * d * 1.6, 0.0, 1.0) * k);
}`;

// Paper lanterns: they float out on the lake; in the build they let go of it and rise
const LAMP_VS = PLACE + /* glsl */ `
attribute vec4 aSeed;
uniform vec4 uLamp;      // x how many are lit (share), y how far they have risen (0..1), z their drift, w their light
uniform float uOut;      // how far out on the lake we are: there they lift past us, and then hang in the picture
varying vec2 vQ;
varying vec4 vC;         // its light, its own number, how far it has risen, how it is turned to us (radians)
varying float vH;        // the height over the water
void main() {
  float s = aSeed.w, own = fract(s * 5.77);
  vec3 p = vec3((aSeed.x - 0.5) * 84.0, 0.42, mix(-15.0, ${(SHORE_Z + 3).toFixed(1)}, pow(aSeed.y, 0.8)));
  p.x = mod(p.x + uLamp.z * (0.6 + 0.6 * own) + 42.0, 84.0) - 42.0;
  p.z += sin(uTime * 0.13 + s * 30.0) * 0.8;
  // the water we come over is free: as near as this they keep out of our lane
  float lit = mix(1.0, smoothstep(3.0, 4.4, abs(p.x - cameraPosition.x)), smoothstep(-26.0, -24.4, p.z));
  float go = clamp((uLamp.y - 0.35 * s) / 0.65, 0.0, 1.0);
  p.y += 0.05 * sin(uTime * 1.1 + s * 50.0) * (1.0 - go) + (13.0 + 22.0 * own) * mix(go * go, 0.42 * smoothstep(0.0, 0.85, go), uOut);
  p.xz += go * vec2(sin(s * 80.0 + uTime * 0.4), cos(s * 60.0)) * 2.2;
  vec4 v = viewMatrix * vec4(p, 1.0);
  lit *= smoothstep(s * 0.97, s * 0.97 + 0.03, uLamp.x) * (1.0 - smoothstep(33.0, 41.0, abs(p.x))) * smoothstep(2.5, 4.0, -v.z);
  float size = 0.46 * (0.8 + 0.4 * own);
  float roll = 0.07 * sin(uTime * 0.9 + s * 70.0), c = cos(roll), n = sin(roll);
  vec2 q = mat2(c, n, -n, c) * position.xy * size * 2.6;
  v.xy += q * sign(viewMatrix[1][1]); // the mirror's camera hangs head down: there they do too
  vH = p.y + q.y;
  vQ = position.xy * 2.6;
  vC = vec4(lit, own, go, 0.56 * sin(uTime * 0.11 + s * 90.0));
  gl_Position = lit > 0.002 && -v.z > 2.5 ? projectionMatrix * v : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LAMP_FS = WORLD + /* glsl */ `
uniform vec4 uLamp;
varying vec2 vQ;
varying vec4 vC;
varying float vH;
// From afar a glowing box. Close to, a frame of wood with paper on it and a candle inside: its front and, as it turns, a side
void main() {
  float px = fwidth(vQ.x) + 1e-4, near = fall(0.075, 0.022, px); // near: how much of its make can be seen
  float turn = abs(vC.w) * near, cs = cos(turn), sn = sin(turn), way = vC.w < 0.0 ? -1.0 : 1.0, x = way * vQ.x;
  float a = 0.52 + 0.08 * vC.z * vQ.y * (1.0 - near), soft = mix(0.12, 0.03, near);
  // the corner between them is nearest to us: from it both run away, and their edges with them (we look down on it a little)
  float edge = x - a * (sn - cs), deep = min(edge < 0.0 ? -edge * cs / max(sn, 0.02) : edge * sn / cs, 1.04) * near;
  vec2 q = vec2(vQ.x, vQ.y / (1.0 - (vQ.y > 0.0 ? 0.10 : 0.24) * deep));
  float y = q.y / 0.72;
  vec2 d2 = abs(q) - vec2(a * (cs + sn), 0.72) + soft;
  float d = length(max(d2, vec2(0.0))) + min(max(d2.x, d2.y), 0.0) - soft;
  float in1 = fall(px, -px, d), halo = length(max(vec2(d2.x, abs(vQ.y) - 0.72 + soft), vec2(0.0))) - soft; // (of the plain box)
  float flick = 0.88 + 0.12 * sin(uTime * (3.0 + 2.0 * vC.y) + vC.y * 70.0);
  float flame = exp(-length(vec2(vQ.x * 1.5, y + 0.45)) * 1.7);
  float rib = 1.0 - 0.32 * smoothstep(0.75, 0.95, abs(fract(y * 2.5) - 0.5) * 2.0);
  vec3 c = hot(0.34 + 0.85 * flame * flick) * rib;
  // where we are on the front, or on the side beyond the corner: u from -1 to 1 across it
  float side = 1.0 - smoothstep(-px, px, edge);
  float u = mix((x - a * sn) / (a * cs), (x + a * cs) / max(a * sn, 0.02), side);
  float fibre = vol(vec3(vec2(way * u + 2.0 * side, y) * vec2(0.17, 0.05) + vC.y * 7.0, 0.3)) - 0.5;
  float glow = exp(-length(vec2(u * 0.8, y + 0.5)) * 2.1), candle = exp(-length(vec2(u * 2.2, max(abs(y + 0.44) - 0.12, 0.0) * 2.0)) * 5.0);
  vec3 paper = hot((0.16 + 0.80 * glow * flick) * (1.0 + 0.8 * fibre)) * (1.0 - 0.5 * side) + white(uPale, 0.5) * candle * flick * 0.8 * (1.0 - side);
  // on every second one a cherry blossom in ink; the posts, and a rail above and below
  vec2 m = vec2(u * 0.52, q.y - 0.12);
  float r = length(m), five = abs(fract(atan(m.x, m.y + 1e-5) * 5.0 / 6.28318 + 0.5) - 0.5) * 2.0;
  float petal = 0.255 * (0.62 + 0.38 * sqrt(max(1.0 - five * five, 0.0))) - 0.035 * fall(0.16, 0.0, five);
  paper *= 1.0 - 0.72 * step(0.5, fract(vC.y * 13.7)) * fall(px, -px, r - petal) * smoothstep(-px, px, r - 0.052) * (1.0 - side);
  paper *= 1.0 - 0.86 * max(smoothstep(0.90 - px, 0.90 + px, abs(u)), smoothstep(0.86 - px, 0.86 + px, abs(y)));
  c = mix(c, paper * 1.25, near) * in1 * 1.05;
  // its glow, down to the water as bright as the water gives it back
  c += (uWarm * 0.9 + uPale * 0.1) * exp(-max(halo, 0.0) * 3.2) * (1.0 - in1) * 0.24 * flick * fall(2.55, 1.2, length(vQ)) * mix(0.4, 1.0, smoothstep(0.0, 0.6, vH));
  float k = vC.x * uLamp.w * (1.0 - uNight.x);
  gl_FragColor = vec4(max(c, 0.0) * k, in1 * 0.9 * k);
}`;

// A string of cranes that crosses the picture now and then, their wings on the beat
const CRANE_VS = PLACE + /* glsl */ `
attribute vec4 aBird;    // its place in the string (x along, y across), z its own time, w its size
attribute float aSpan;   // -1..1 across the wings, 0 on the body
uniform vec4 uCrane;     // x how much they are there, y how far along their way (0..1), z which way, w beats
varying float vTip;
varying vec3 vW;
void main() {
  vTip = abs(aSpan);
  float beatN = uCrane.w * 0.5 + aBird.z * 0.35, up = sin(TAU * beatN) * 0.75 + 0.18, bend = sin(TAU * (beatN - 0.12)) * 0.5;
  vec3 q = position;
  q.y += abs(aSpan) * up * 1.2 + aSpan * aSpan * bend * 1.1 - 0.12 * sin(TAU * beatN);
  const vec3 A = vec3(-46.0, 12.0, -34.0), B = vec3(52.0, 47.0, -150.0);
  vec3 way = normalize(vec3(B.x - A.x, 0.0, B.z - A.z)), side = vec3(-way.z, 0.0, way.x);
  vec3 c = mix(A, B, uCrane.y) - way * aBird.x * 3.4 + side * aBird.y * 4.0 + vec3(0.0, 0.8 * sin(uTime * 0.3 + aBird.z * 5.0) - 0.5 * aBird.x, 0.0);
  vec3 w = c + (way * q.x + vec3(0.0, q.y, 0.0) + side * q.z) * aBird.w;
  w.x *= uCrane.z;
  vW = w;
  gl_Position = uCrane.x > 0.004 ? projectionMatrix * viewMatrix * vec4(w, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const CRANE_FS = WORLD + /* glsl */ `
uniform vec4 uCrane;
varying float vTip;
varying vec3 vW;
void main() {
  vec3 V = normalize(vW - cameraPosition);
  vec3 c = mix(white(uPale, 0.5) * (0.30 + 0.35 * uSky.x + 0.35 * uMoon.w), uDeep * 0.05, smoothstep(0.62, 0.8, vTip)); // white, with black wing tips
  c = mix(c, haze(V), 0.18);
  float k = uCrane.x * (1.0 - uNight.x);
  gl_FragColor = vec4(max(c, 0.0) * k, k);
}`;

// A bough of cherry before the lens: photographed bark, and on it the scan of a real Somei Yoshino twig in flower, many times
const GRAIN = 'fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))'; // an even noise, for what goes grain by grain
const BARK_VS = /* glsl */ `
centroid varying vec3 vN, vT;
centroid varying vec2 vQ;
attribute vec3 aAlong;   // which way the bough runs here
void main() {
  vQ = uv;
  mat3 m = mat3(modelMatrix);
  vN = m * normal; vT = m * aAlong;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
/** The light on the bough: from the moon's side on the land, and through the petals from the moon itself, which stands behind them. */
const BOUGH = /* glsl */ `
uniform float uBloomK;
uniform vec3 uLook;      // the way the camera looks
vec3 boughLight(vec3 n, float thin) {
  vec3 md = vec3(sin(uMoon.x) * cos(uMoon.y), sin(uMoon.y), -cos(uMoon.x) * cos(uMoon.y));
  float front = 0.5 + 0.5 * dot(n, MOONLIGHT), back = max(dot(-n, md), 0.0), edge = max(dot(n, md), 0.0), rim = pow(1.0 - min(abs(dot(n, uLook)), 1.0), 3.0);
  return white(uCool, 0.75) * (0.05 + uMoon.w * (0.62 * front * front + 0.55 * back * thin + 0.35 * edge + 0.75 * rim) + 0.55 * uSky.x * (0.4 + 0.6 * front))
    + uWarm * (0.05 + 0.25 * uHeat.x + 0.5 * uSky.z) * max(-n.y * 0.7 + 0.3, 0.0);
}
// A place on the scan in this light. k: the photographed colour, and how open to the light it lies. The colours name the part, the
// palette gives it its own: white petals, warm buds and stalks, golden threads
vec3 blossom(vec4 k, vec3 n) {
  vec3 c = k.rgb * k.rgb;
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  float red = clamp((c.r - c.g) / max(c.r, 1e-3) * 1.9 - 0.12, 0.0, 1.0), gold = clamp((c.g - c.b) / max(c.g, 1e-3) * 1.5 - 0.35, 0.0, 1.0);
  vec3 alb = mix(white(uPale, 0.55), white(uCool, 0.35) * 1.5, 0.40) * l * 2.0;
  alb = mix(alb, uWarm * (0.05 + 1.7 * l), red * 0.85);
  alb = mix(alb, (uWarm + uPale * 0.5) * (0.04 + 1.3 * l), gold * 0.75);
  return alb * boughLight(n, smoothstep(0.25, 0.5, l)) * (0.14 + 1.05 * k.a * k.a);
}
`;
const BARK_FS = WORLD + BOUGH + /* glsl */ `
uniform sampler2D uBark, uBarkN;
centroid varying vec3 vN, vT;
centroid varying vec2 vQ;
void main() {
  if (uBloomK < 1.0 && ${GRAIN} >= uBloomK) discard;
  vec3 N = vN / max(length(vN), 1e-4), T = vT / max(length(vT), 1e-4), b = texture2D(uBarkN, vQ).xyz * 2.0 - 1.0, n = normalize(N + 0.9 * (b.x * cross(T, N) + b.y * T));
  float l = dot(texture2D(uBark, vQ).rgb, vec3(0.3, 0.55, 0.15));
  vec3 c = (mix(uDeep, uWarm, 0.35) * 0.4 + uPale * 0.14) * (0.15 + 2.6 * l) * boughLight(n, 0.0) * 1.7;
  gl_FragColor = vec4(max(c, 0.0) * (1.0 - uNight.x), 1.0);
}`;
const BLOSSOM_VS = PLACE + /* glsl */ `
attribute vec4 aKind;    // the scan's colours, and how open to the light it lies
attribute vec4 aAt;      // where on the bough this one sits, w its size
attribute vec4 aTurn;    // how it is turned (a quaternion)
centroid varying vec3 vN;
centroid varying vec4 vK;
vec3 spin(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  float own = fract(aAt.x * 3.17 + aAt.y * 5.31), far = length(position); // far: from where it holds on
  vec3 p = position;
  // the wind: the whole twig nods, and every petal by itself
  p += far * far * vec3(0.035 * sin(uTime * 0.9 + own * 40.0), 0.0, 0.03 * sin(uTime * 0.7 + own * 60.0));
  p += normal * 0.006 * sin(uTime * 2.3 + dot(position, vec3(9.0, 7.0, 11.0)) + own * 30.0) * smoothstep(0.4, 0.8, aKind.g);
  vN = mat3(modelMatrix) * spin(aTurn, normal);
  vK = aKind;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aAt.xyz + spin(aTurn, p) * aAt.w, 1.0);
}`;
const BLOSSOM_FS = WORLD + BOUGH + /* glsl */ `
centroid varying vec3 vN;
centroid varying vec4 vK;
void main() {
  if (uBloomK < 1.0 && ${GRAIN} >= uBloomK) discard;
  gl_FragColor = vec4(max(blossom(clamp(vK, 0.0, 1.0), vN / max(length(vN), 1e-4)), 0.0) * (1.0 - uNight.x), 1.0);
}`;
const PETAL_FS = WORLD + BOUGH + /* glsl */ `
centroid varying vec3 vN;
centroid varying vec4 vK;
varying vec2 vC;
void main() {
  vec3 n = vN / max(length(vN), 1e-4), c = blossom(clamp(vK, 0.0, 1.0), n) * 1.1;
  c += hot(uSky.z * (0.5 + vC.x)) * 0.9; // the fire lights them; the last ones burn
  float k = clamp(vC.y, 0.0, 1.0) * (1.0 - uNight.x);
  gl_FragColor = vec4(max(c, 0.0) * k, k);
}`;

// ---------------------------------------------------------------- what people built: torii in the water, a pagoda on the shore
const BUILT_VS = /* glsl */ `
attribute float aPart;   // 0 painted wood, 1 a window
varying vec3 vN, vW;
varying vec2 vU;
varying float vPart;
void main() {
  vU = uv; vPart = aPart;
  mat3 m = mat3(modelMatrix); // the gates are not scaled evenly: a normal goes the other way
  vN = normalize(m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))));
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const BUILT_FS = WORLD + /* glsl */ `
uniform vec4 uPaint;     // x neon edges, y windows, z its own light, w how much of it is there
varying vec3 vN, vW;
varying vec2 vU;
varying float vPart;
void main() {
  // it goes grain by grain (an even noise), so that it stays a solid: in the mirror, and for all that is behind it
  if (uPaint.w < 1.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= uPaint.w) discard;
  vec3 V = vW - cameraPosition;
  float dist = length(V);
  V /= dist;
  vec3 n = normalize(vN);
  vec3 alb = mix(uWarm, uDeep, 0.45) * 0.5;
  vec3 col = alb * ((uDeep + uCool * 0.2) * (0.5 + 0.4 * n.y) + (uWarm + uPale) * max(dot(n, uKeyD), 0.0) * uSky.x + white(uCool, 0.5) * uMoon.w * max(dot(n, MOONLIGHT), 0.0) * 0.7 + uWarm * (uHeat.x + uSky.z * 0.5) * max(-n.z * 0.6 + 0.3, 0.0));
  vec2 e = min(vU, 1.0 - vU), fw = fwidth(vU) + 1e-5;
  float ln = max(fall(1.8, 0.4, e.x / fw.x), fall(1.8, 0.4, e.y / fw.y)) * fall(0.35, 0.08, max(fw.x, fw.y));
  col += mix(uWarm * 1.5, uPale, 0.25) * ln * uPaint.x * (0.7 + 0.6 * uBeat);
  if (vPart > 0.5) {
    vec2 c = fract(vU * vec2(5.0, 1.0)) - 0.5;
    col = mix(col, hot(0.62) * uPaint.y, fall(0.42, 0.34, abs(c.x)) * fall(0.40, 0.30, abs(c.y)));
  }
  col *= uPaint.z * (1.0 - 0.9 * uNight.x);
  col = aerial(col, cameraPosition, V, dist);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- the story: what each chapter looks like
function clamp01(x: number): number { return x > 0 ? Math.min(1, x) : 0; } // NaN: 0
function ramp(x: number, a: number, b: number): number { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }

/** A weight (0..1) on a damped spring: it sets off and comes to rest softly, wherever `to` goes; `w`: how stiff, a beat. */
function follow(q: { x: number; v: number }, to: number, w: number, beats: number): void {
  const e = q.x - to, j = q.v + w * e, k = Math.exp(-w * beats);
  q.x = clamp01(to + (e + j * beats) * k);
  q.v = (q.v - w * j * beats) * k;
}

/** Everything a chapter sets, as plain numbers: update() glides from one to the next. */
export interface Look {
  sun: number;      // the sun's height (radians); under -0.15 it is gone
  sunAt: number;    // where along the horizon it stands (radians, 0 straight ahead over the lake)
  day: number;      // its light on the place
  stars: number;
  fire: number;     // the burning sky
  clouds: number;   // high clouds
  mist: number;     // on the water
  mistTop: number;
  fog: number;      // how much light lies in it
  veil: number;     // before the mountain
  moon: number;
  moonAt: number;   // its height (radians)
  grid: number;
  neon: number;     // the height lines on the mountain
  edge: number;     // Fuji's neon outline
  pills: number;    // the pill clouds
  gates: number;    // the road's torii (they rise out of the floor)
  torii: number;    // the one that stands in the lake
  ripple: number;
  tremble: number;
  ice: number;
  snowLine: number; // the height the snow reaches down to
  snowGlow: number;
  white: number;    // snow over everything
  crackTo: number;  // the height the cracks have climbed to
  crack: number;
  lavaTo: number;   // how far down the rivers have run
  lava: number;     // their heat
  crater: number;
  gridFire: number; // the rivers on the grid
  wide: number;     // how far the rivers have left their beds
  molten: number;   // the lake itself
  round: number;    // the beat's wave on the floor: a line (0), a ring round the mountain (1)
  ash: number;      // the column over the crater
  throwN: number;   // stones thrown on the kick
  sparks: number;
  petals: number;
  flakes: number;
  snowing: number;  // 0 the flakes are ash, 1 snow
  lamps: number;
  rise: number;     // the lanterns, off the lake
  cranes: number;
  branch: number;   // the blossom before the lens
  // the logo: 0 on the far shore .. 1 over the summit; its width (world units); its heat, frost and light
  logoAt: number;
  logoW: number;
  logoHeat: number;
  frost: number;
  logoLight: number;
  // what takes the word away for a while: the bank of mist on the lake, the lake itself (how far it has sunk into it), and
  // over the summit the smoke (how far it has spread before it, how far it has lifted off again)
  bank: number;
  sunk: number;
  soul: number;     // the light of it that climbs the mountain from there
  smother: number;
  lifted: number;
  split: number;    // of the page's colour split
}
const KEYS: Array<keyof Look> = ['sun', 'day', 'stars', 'fire', 'clouds', 'mist', 'mistTop', 'fog', 'veil', 'moon', 'moonAt', 'grid', 'neon', 'edge',
  'pills', 'gates', 'torii', 'ripple', 'tremble', 'ice', 'snowLine', 'snowGlow', 'white', 'crackTo', 'crack', 'lavaTo', 'lava', 'crater', 'gridFire', 'wide', 'molten', 'round',
  'ash', 'throwN', 'sparks', 'petals', 'flakes', 'snowing', 'lamps', 'rise', 'cranes', 'branch', 'logoAt', 'logoW', 'logoHeat', 'frost', 'logoLight', 'bank', 'sunk', 'soul', 'smother', 'lifted', 'split'];
// (not sunAt: the sun never slides along the horizon, see update())
/** How many beats a value takes to come most of the way to a new chapter's (left out: GLIDE). Slow things are slow. */
const GLIDE = 2.5;
const SLOW: { [k in keyof Look]?: number } = { molten: 6, wide: 6, branch: 5, sun: 5, mist: 5, mistTop: 6, white: 3.5, snowLine: 3.5, lava: 6, ice: 4, petals: 4, lamps: 3, logoAt: 4, logoW: 4, ash: 5, frost: 4, moonAt: 5, logoHeat: 4, bank: 4, sunk: 3, soul: 1.5 };

const SMALL = 15.5;     // the logo's width on the far shore: a quarter of the screen
export const HUGE = 88; // and over the summit

/** How big the story has become: 0 at the first drop, 1 from the second on. */
function stakes(s: Story): number { return clamp01(s.drops - 1); }

/**
 * A peak's smoke comes over the word once in so many beats: half of them after the pillar has come up again (surgeOf), so that
 * one sees where it is from, and it is gone before the next one does.
 */
const SMOKES = 64;

/** The look of a moment of the story: a pure function of it. */
export function lookOf(s: Story): Look {
  const p = clamp01(s.p), b = s.beatsIn > 0 ? Math.min(1e6, s.beatsIn) : 0, more = stakes(s), after = s.drops > 0 ? 1 : 0;
  // the groove is where everything starts from; the others say what is different
  // The sun comes up out of the intro's night; a groove that is jumped into has it up already
  const up = s.from === 'intro' ? ramp(b, -10, 44) : 1;
  const l: Look = {
    sun: mix(-0.06, 0.19, up), sunAt: 0, day: 1, stars: 0.1, fire: 0, clouds: 0.42, mist: 0.22, mistTop: 5, fog: 0.10, veil: 0, moon: 0, moonAt: 0.1,
    grid: 1, neon: 1, edge: 1, pills: 1, gates: 1, torii: 0, ripple: 0.5, tremble: 0, ice: 0, snowLine: 11.5, snowGlow: 0.1, white: 0,
    crackTo: -8, crack: 0, lavaTo: 0, lava: 0, crater: 0.05 * after, gridFire: 0, wide: 0, molten: 0, round: 0, ash: 0, throwN: 0, sparks: 0, petals: 0.05, flakes: 0, snowing: 0,
    lamps: 0, rise: 0, cranes: 1, branch: 0, logoAt: 0, logoW: SMALL, logoHeat: 0, frost: 0, logoLight: 1, bank: 0, sunk: 0, soul: 0, smother: 0, lifted: 0, split: 0.8,
  };
  switch (s.chapter) {
    case 'intro': {
      // mist that opens on the mountain and closes again, every sixteen beats, and thins as the night ends
      const sway = 0.5 - 0.5 * Math.cos(b * Math.PI / 8), thin = Math.max(p * 0.7, ramp(b, 0, 96) * 0.7);
      l.sun = -0.2 + 0.06 * thin; l.day = 0.04 + 0.26 * thin; l.stars = 0.5 - 0.25 * thin; l.clouds = 0.2;
      l.mist = 1.2 - 0.3 * thin; l.mistTop = mix(9, 6, thin); l.fog = 0.17; l.veil = clamp01((1 - 0.4 * thin) * (0.15 + 1.15 * sway));
      l.grid = 0.05 + 0.13 * thin; l.neon = 0.10 + 0.25 * thin; l.edge = 0.2 + 0.35 * thin; l.pills = 0; l.gates = 0; l.torii = 1;
      l.split = 0.3; l.ripple = 0.3; l.cranes = 0.6 * thin; l.crater = 0.10; l.logoLight = 0.35 + 0.35 * thin; l.petals = 0;
      break;
    }
    case 'groove': break;
    case 'breakdown': {
      l.sun = -0.32; l.day = 0; l.stars = 1; l.clouds = 0.1 * after; l.mist = 0.34; l.mistTop = 3.5; l.fog = 0.08;
      l.moon = ramp(b, 4, 24); l.moonAt = mix(0.10, 0.36, clamp01(b / 220));
      l.grid = 0; l.neon = 0.10; l.edge = 0.42; l.pills = 0.22; l.gates = 0; l.torii = 1; l.ripple = 0.42;
      l.petals = 0.25 + 0.6 * ramp(b, 4, 48) + 0.15 * more; l.lamps = clamp01(Math.max(p, b / 160) * 1.15) * ramp(b, 6, 16);
      l.split = 0.2; l.branch = ramp(b, 10, 34); l.lava = 0.16 * after; l.lavaTo = after; l.crater = 0.06 + 0.16 * after; l.ash = 0.34 * after; l.logoLight = 0.62;
      l.white = 0.12;
      // out there it is still: the water a mirror full of stars, the mist and most of the blossom left behind
      const out = crossOf(s);
      l.ripple = mix(l.ripple, 0.16, out); l.mist = mix(l.mist, 0.16, out); l.petals *= 1 - 0.55 * out;
      // the way there leads through a bank of mist: the far shore and the word on it are lost in it, and stand there again, near
      l.bank = ramp(out, 0.02, 0.36) * (1 - ramp(out, 0.62, 0.96));
      break;
    }
    case 'build': {
      const e = p * p;
      l.sun = -0.32; l.day = 0; l.stars = 1 - 0.55 * p; l.fire = 0.30 * e + 0.1 * more * p; l.clouds = 0.15 + 0.45 * p; l.mist = 0.3 * (1 - p); l.mistTop = 4;
      l.moon = 1 - 0.7 * p; l.moonAt = 0.36; l.grid = 0.55 * e; l.neon = 0.15 + 0.35 * p; l.edge = 0.45 + 0.75 * p; l.pills = 0.22 * (1 - ramp(p, 0, 0.2)); l.gates = 0; l.torii = 1 - ramp(p, 0.02, 0.3);
      l.ripple = 0.42 + 0.5 * p; l.tremble = 0.12 + 0.88 * p; l.snowGlow = 0.1 + e; l.white = 0.12;
      l.crackTo = mix(-2, SUMMIT + 6, Math.pow(p, 1.15)); l.crack = 0.55 + 0.75 * p; l.crater = 0.1 + 0.2 * after + 1.0 * e; l.lava = 0.16 * after * (1 - p); l.lavaTo = after;
      l.split = 0.2; l.cranes = 1 - ramp(p, 0, 0.3); l.branch = 1 - ramp(p, 0.1, 0.55); l.petals = 0.9; l.lamps = 1; l.rise = ramp(p, 0.04, 1); l.sparks = 0.35 * e; l.ash = 0.34 * after + 0.06 * e;
      l.logoLight = 0.62 + 0.5 * p; l.logoHeat = 0.5 * e; l.logoW = SMALL * (1 - 0.3 * e);
      // the trembling lake takes the word down; its light climbs the gullies to the crater, where it comes out again
      l.sunk = ramp(p, 0.2, 0.62); l.soul = clamp01((p - 0.6) / 0.38); l.mist += 0.3 * l.sunk;
      break;
    }
    case 'drop':
    case 'peak': {
      // the drop unfolds over its sixteen beats; the peak is where it has come to
      const d = s.chapter === 'peak' ? 1e3 : b;
      l.sun = -0.32; l.day = 0; l.stars = 0.12; l.fire = 0.85 + 0.25 * more; l.clouds = 0.85 + 0.12 * more; l.mist = 0.12; l.mistTop = 4;
      l.grid = 0.75; l.neon = 0.32; l.edge = 0.9; l.pills = 0; l.gates = 0; l.torii = 0; l.ripple = 0.75; l.snowLine = mix(11.5, 19.5, ramp(d, 1, 14));
      l.lavaTo = Math.min(1.05, 0.12 + 0.95 * Math.pow(clamp01(d / 13), 0.8)); l.lava = 1.0 + 0.25 * more; l.crater = 1; l.gridFire = ramp(d, 9, 16) * (0.9 + 0.25 * more);
      l.ash = ramp(d, 0.5, 9) * (0.92 + 0.08 * more); l.throwN = 0.62 + 0.38 * more; l.sparks = 0.55 + 0.4 * more; l.cranes = 0; l.petals = 0; l.flakes = 0.22; l.logoAt = 1; l.logoW = HUGE;
      l.crackTo = SUMMIT + 6; l.crack = 0.5 * (1 - ramp(d, 2, 12)) + 0.16;
      if (s.chapter === 'peak') {
        // it does not stand still: the rivers leave their beds, the cracks open again, then the lake itself takes fire;
        // after that it breathes, a wave of 32 bars, for as long as the music stays
        const grown = ramp(b, 12, 72), flood = ramp(b, 56, 120), turn = b > 136 ? 0.5 - 0.5 * Math.cos((b - 136) * Math.PI / 64) : 0;
        l.wide = grown * (1 - 0.4 * turn); l.crack += 0.34 * ramp(b, 28, 88) * (1 - 0.5 * turn); l.gridFire *= 1 - 0.45 * flood;
        l.molten = flood * (1 - 0.65 * turn); l.throwN = Math.min(1, l.throwN + 0.25 * grown); l.sparks = Math.min(1, l.sparks + 0.3 * grown);
        const m = mod(b, SMOKES);
        l.smother = ramp(m, 33, 44) * (1 - ramp(m, 61, 64)); l.lifted = b > SMOKES && m < 12 ? 1 - ramp(m, 5, 11) : ramp(m, 49, 60);
        if (b > ROUND) {
          // on the way round it (ringOf): the sun comes up behind the fire, the lake burns on every side
          const dawn = ramp(b, ROUND + 4, ROUND + 44), off = ramp(b, ROUND, ROUND + 24), top = aloftOf(b);
          l.sunAt = SUN_AZ; l.sun = mix(-0.32, 0.155, dawn); l.day = 0.6 * ramp(b, ROUND + 19, ROUND + 44); l.fire *= 1 - 0.25 * dawn;
          l.mist *= 1 - off; l.round = off; l.molten = mix(l.molten, 1, off * 0.8); l.ash *= 1 - 0.75 * top; l.split = mix(l.split, 0.4, off);
        }
      } l.logoHeat = mix(1, 0.10, ramp(d, 0.3, 7)); l.logoLight = 0.85;
      break;
    }
    case 'outro': {
      const c = Math.max(ramp(b, 0, 40), ramp(p, 0, 0.8)); // sixteen beats, from the microphone
      l.sun = -0.32; l.day = 0; l.stars = 0.35 + 0.5 * c; l.clouds = 0.42 * (1 - 0.6 * c); l.mist = 0.5; l.mistTop = 4; l.fog = 0.14; l.moon = c; l.moonAt = 0.30;
      l.fire = 0; l.grid = 0.17; l.neon = 0.07; l.edge = 0.42; l.pills = 0; l.gates = 0; l.torii = 1; l.ripple = 0.16; l.ice = c;
      l.snowLine = mix(12, -3, c); l.white = c; l.lava = 0.20 * after * (1 - c); l.lavaTo = after; l.crater = 0.10 * after; l.ash = 0.30 * after * (1 - c);
      l.split = 0.15; l.petals = 0; l.flakes = 1; l.snowing = c; l.logoAt = 1; l.logoW = 40; l.frost = c; l.logoLight = 0.75;
      break;
    }
  }
  return l;
}

/** In the peak, on the first beat of every eighth bar (`count`: beats, as the music's bars count them), the pillar comes up again. */
export function surgeOf(s: Story, count: number): number {
  const b = mod(count, 32);
  return s.chapter === 'peak' && s.beatsIn > 4 ? ramp(b, 0, 0.12) * Math.exp(-b / 2.6) : 0;
}

/** The breath before the drop, 0..1 in the last beat of a build whose end is known: the place goes dark, but for the summit. */
export function hushOf(s: Story): number { return s.chapter === 'build' && s.toDrop !== null ? ramp(1 - s.toDrop, 0, 0.6) : 0; }

export interface Bang { flash: number; pillar: number; width: number; ring: number; ringLight: number; land: number; shake: number }
const BANG_KEYS: Array<keyof Bang> = ['flash', 'pillar', 'width', 'ring', 'ringLight', 'land', 'shake'];
/** The bang and what is left of it, from the drop's own beats: nothing kept, so a jump into its middle is right. */
export function bangOf(s: Story, spb: number): Bang {
  if (s.chapter !== 'drop') return { flash: 0, pillar: s.chapter === 'peak' ? 0.10 : 0, width: 1.3, ring: 0, ringLight: 0, land: 1, shake: 0 };
  const b = Math.max(0, s.beatsIn || 0), more = stakes(s), t = b * spb;
  return {
    flash: Math.exp(-t / 0.24),
    pillar: (0.10 + (1.05 + 0.35 * more) * Math.exp(-Math.max(0, b - 1.5) / 3.6)) * Math.min(1, 0.55 + b * 2),
    width: (1.2 + 2.6 * Math.exp(-b / 2.2)) * (1 + 0.35 * more),
    ring: 4 + 95 * (1 - Math.exp(-t / 1.1)), ringLight: Math.exp(-t / 0.85),
    // the logo rises out of the crater through the pillar, past its place and back onto it: four beats, so that it is seen
    land: b < 4 ? 1 - Math.pow(1 - b / 4, 2.2) * Math.cos(b * 0.75) : 1,
    shake: Math.exp(-t / 0.7),
  };
}

// ---------------------------------------------------------------- the camera
/**
 * Where it stands, where it looks, how wide, and where on the far shore the logo stands in this view. The sun is straight
 * ahead of the world's middle: from the right of it Fuji is to its left, from the left to its right, from the middle it
 * stands on the summit.
 */
type Shot = [number, number, number, number, number, number, number, number]; // x y z, look x y z, fov, the logo's x
const SHOTS: { [k in Story['chapter']]: Shot[] } = {
  intro: [[-4, 2.2, 2, 0, 9.3, CENTRE_Z, 36, 0], [-10, 1.5, 0, 0, 9, CENTRE_Z, 35, 0]],
  groove: [[21, 3, 2, 9.8, 8.8, CENTRE_Z, 38, 21], [-21, 2.6, 0, -9.8, 9, CENTRE_Z, 38, -21], [0, 5.6, 4, 0, 7.6, CENTRE_Z, 40, 0], [-9, 1.5, -2, -4, 9.8, CENTRE_Z, 44, -9]],
  breakdown: [[-5, 2.2, -2, 1, 7.8, CENTRE_Z, 40, 0], [-8, 3.8, -5, -2, 7.6, CENTRE_Z, 41, 0], [-9, 1.5, -6, 2, 8.4, CENTRE_Z, 40, 0], [-4, 6.4, 0, 0, 5.6, CENTRE_Z, 42, 0]],
  build: [[-2, 2.2, 0, 0, 9.5, CENTRE_Z, 39, 0]],
  drop: [[0, 2.0, 2, 0, 22.5, CENTRE_Z, 41, 0]],
  // from the lake; from low on the shore, close, looking up; from over the crater's height; from the other side
  peak: [[0, 2.4, 2, 0, 22, CENTRE_Z, 41, 0], [-34, 1.4, -30, -1, 25, CENTRE_Z, 50, 0], [0, 44, -4, 0, 20.5, CENTRE_Z, 47, 0], [30, 4, -12, -2, 22.5, CENTRE_Z, 45, 0]],
  outro: [[-2, 2.8, 2, 0, 16.4, CENTRE_Z, 39, 0], [-11, 2.2, -2, 1, 16.4, CENTRE_Z, 40, 0], [-6, 6.5, 2, 0, 14.6, CENTRE_Z, 40, 0]],
};
/**
 * The same four views of the breakdown from out on the lake, among the lanterns: low over the water, Fuji and the word grown, with
 * the torii and the branch left behind on the shore. crossOf() says how far we are on the way from one to the other.
 */
const LAKE: Shot[] = [[-5.5, 1.35, -19.5, 0.8, 8.8, CENTRE_Z, 46.5, 0], [-7, 2.3, -18, 0.5, 8, CENTRE_Z, 46, 0], [-6.5, 1.2, -20, 1.5, 9.4, CENTRE_Z, 47, 0], [-4.5, 3.6, -18.5, 0.6, 6.6, CENTRE_Z, 47, 0]];
/** The build, when it begins out there: we stay among the lanterns as they lift off. */
const LAKE_BUILD: Shot = [-5.5, 1.4, -20, 0.4, 8.8, CENTRE_Z, 46.5, 0];
/**
 * How far over the lake a breakdown has come (0 the shore, 1 among the lanterns): its middle part is the way there. By p,
 * so that a long one arrives in its last third, however long it is; and never faster than the beats allow, so that a short
 * one stays on the shore. A pure function of the story: the way itself is the camera's (glide()).
 */
export function crossOf(s: Story): number {
  return s.chapter === 'breakdown' ? Math.min(ramp(clamp01(s.p), 0.34, 0.76), ramp(s.beatsIn > 0 ? s.beatsIn : 0, 24, 136)) : 0;
}
/**
 * The second minute of a peak: its four views have each been shown once, and from here on the camera is on one way round
 * the burning mountain that never comes to rest. By the chapter's own beats, so a peak of 128 beats or less has none of it.
 */
export const ROUND = 128;
/** Where the sun comes up then: from Fuji's right flank it stands beside it, until the summit passes before it. */
const SUN_AZ = -0.925;
/** Beats after ROUND, and where the camera is then. From the third on (LOOP) they come round again every RING_BEATS. */
const RING: Array<[number, Shot]> = [
  [0, [16, 2.0, -4, 0, 20, CENTRE_Z, 45, 0]],           // off, low over the burning lake
  [13, [62, 3, -14, 0, 21, CENTRE_Z + 2, 50, 0]],       // wide of it, so that the whole word stays in the picture
  [28, [94, 5, -72, 0, 23.5, CENTRE_Z + 4, 52, 0]],     // round to the flank: the sun comes up under the word's near end
  [62, [76, 8, -42, 0, 21.5, CENTRE_Z + 4, 48, 0]],     // back along the shore, until the summit stands before it
  [77, [50, 42, -8, 0, 23, CENTRE_Z + 6, 51, 0]],       // out and up
  [92, [9, 82, -20, 0, 25, CENTRE_Z + 6, 51, 0]],       // over it: the whole island burning
  [120, [-10, 90, -14, 0, 23, CENTRE_Z + 6, 51, 0]],
  [148, [57, 9, 15, -14, 17, CENTRE_Z, 46, 0]],         // from far out over the lake, the sun beside it
  [184, [46, 4, 31, -14, 18, CENTRE_Z, 45, 0]],
];
const LOOP = 2, RING_BEATS = 192;
/** The camera on that way, `b` beats into the peak: through every place of RING in turn, never outside two neighbours, never at a jolt. */
export function ringOf(b: number): number[] {
  const n = RING.length, w0 = Math.max(0, b - ROUND), first = RING[LOOP][0], w = w0 < first ? w0 : first + mod(w0 - first, RING_BEATS);
  const at = function (i: number): [number, number[]] { // the i-th place, going on round the ring
    if (i < n) return RING[Math.max(0, i)];
    const q = RING[LOOP + (i - n)];
    return [q[0] + RING_BEATS, q[1]];
  };
  let i = 0;
  while (at(i + 1)[0] <= w) i++;
  // how fast it passes the i-th place: not at all where it turns round, else no faster than would carry it past the next
  const pace = function (i: number, k: number): number {
    if (i === 0) return 0;
    const a = i === LOOP ? [RING[n - 1][0] - RING_BEATS, RING[n - 1][1]] as [number, number[]] : at(i - 1), b = at(i), c = at(i + 1);
    const u = (b[1][k] - a[1][k]) / (b[0] - a[0]), v = (c[1][k] - b[1][k]) / (c[0] - b[0]);
    return u * v > 0 ? 2 * u * v / (u + v) : 0;
  };
  const p = at(i), q = at(i + 1), d = q[0] - p[0], t = (w - p[0]) / d, t2 = t * t, t3 = t2 * t;
  return p[1].map(function (x, k) {
    return x * (2 * t3 - 3 * t2 + 1) + q[1][k] * (3 * t2 - 2 * t3) + d * (pace(i, k) * (t3 - 2 * t2 + t) + pace(i + 1, k) * (t3 - t2));
  });
}
/** How far the logo's place on the far shore is from the middle of a view, 0 (well in it) .. 1 (out of it). */
function shoreAside(c: number[]): number {
  const x = c[7] - c[0], y = 0.55 + 0.1 * SMALL - c[1], z = SHORE_Z + 4.5 - c[2], lx = c[3] - c[0], lz = c[5] - c[2];
  const side = mod(Math.atan2(x, -z) - Math.atan2(lx, -lz) + Math.PI, 2 * Math.PI) - Math.PI;
  const up = Math.atan2(y, Math.sqrt(x * x + z * z)) - Math.atan2(c[4] - c[1], Math.sqrt(lx * lx + lz * lz));
  return Math.max(ramp(Math.abs(side), 0.25, 0.7), ramp(Math.abs(up), 0.14, 0.38));
}
/** How far above the mountain that way is, 0..1: the smoke makes room for the look down. */
function aloftOf(b: number): number { return ramp(ringOf(b)[1], 26, 84); }
/** How long the camera's way into a chapter is, in beats, when it does not cut. */
const WAY_BEATS: { [k in Story['chapter']]: number } = { intro: 12, groove: 12, breakdown: 16, build: 14, drop: 2, peak: 8, outro: 16 };
const AHEAD = new THREE.Vector3(0, 0, 1);
/** Where the moon stands: left of all that matters. */
const MOON_AZ = -0.31;

/**
 * How the logo turns to a camera that stands `side` radians round from straight ahead of it and `up` radians over it: most of
 * the way (all that the lake's views need), but it lets us see it from the side when we go round it, and leans back when we
 * are high above.
 */
export function logoTurn(side: number, up: number): { lean: number; turn: number } {
  const a = Math.abs(side), most = 0.62, more = 0.2;
  const turn = a < most ? 0.85 * a : 0.85 * (most + more * (1 - Math.exp((most - a) / more)));
  return { lean: 0.82 * up * ramp(up, 0.2, 0.7), turn: side < 0 ? -turn : turn };
}
/** Where the logo stands `at` between the far shore and the summit, how wide it is, and the crater it comes out of. */
export function logoPlace(at: number, w: number, land: number): { y: number; z: number; w: number } {
  const half = 0.1 * w, k = clamp01(land);
  const width = w * mix(0.16, 1, k) * (land > 1 ? land : 1);
  const over = SUMMIT + 2.6 + half * 1.02;
  return { y: mix(0.55 + half, mix(SUMMIT - 3, over, land), at), z: mix(SHORE_Z + 4.5, CENTRE_Z + 10, at), w: width };
}

// ---------------------------------------------------------------- its own exit and entrance: the night
/**
 * Leaving, from any chapter, the night takes the place: the floor's light goes out from the camera to the far shore,
 * the shadow climbs Fuji from its foot, the sky and its fire die down to nothing, and the logo's neon is the last light.
 * Coming in, the same backwards, but only from half way: the hand-over gives a show that comes in some beats before its
 * own entrance begins, and its story runs already; they must not be black. On a drop there is no night at all: the
 * eruption is the entrance. `n` is how far into the night; every value is
 * a pure function of the frame's change fields, so a change that runs back undoes it frame for frame.
 */
const DAY: [number, number, number, number] = [0, -100, -100, 1];
export function nightOf(f: Pick<Frame, 'own' | 'exit' | 'arrive' | 'moment'>): [number, number, number, number] {
  const raw = !f.own ? 0 : f.exit > 0 ? f.exit : f.moment === 'drop' ? 0 : 0.5 * (1 - f.arrive), n = clamp01(raw);
  if (!(n > 0)) return DAY;
  return [ramp(n, 0.12, 0.92), mix(-12, 170, ramp(n, 0, 0.7)), mix(-5, SUMMIT + 6, ramp(n, 0.1, 0.85)), 1 - ramp(n, 0.72, 1)];
}

// ---------------------------------------------------------------- the parts
type Uni = { [k: string]: THREE.IUniform };
const v4 = function (x = 0, y = 0, z = 0, w = 0): { value: THREE.Vector4 } { return { value: new THREE.Vector4(x, y, z, w) }; };

/** Light laid over the picture: rgb is added, a takes away what is behind (0: pure light). */
const OVER = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
} as const;

/** Fuji as a net round its summit: close-meshed at the top, where the picture is sharpest. */
function fujiGeometry(NT: number, NR: number): THREE.BufferGeometry {
  const m = mountain();
  const pos = new Float32Array((NT + 1) * (NR + 1) * 3), idx = new Uint32Array(NT * NR * 6);
  for (let j = 0, k = 0; j <= NR; j++) for (let i = 0; i <= NT; i++, k += 3) {
    const r = (FOOT + 2) * Math.pow(j / NR, 1.45), a = i / NT * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r;
    pos[k] = x; pos[k + 1] = sample(m.height, N, x, z); pos[k + 2] = z;
  }
  for (let j = 0, k = 0; j < NR; j++) for (let i = 0; i < NT; i++) {
    const a = j * (NT + 1) + i, b = a + 1, c = a + NT + 1, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Puts plain solids together into one geometry, each with its part (0 painted wood, 1 windows). */
function join(parts: Array<[THREE.BufferGeometry, number]>): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], part: number[] = [];
  for (const [g0, kind] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(t.getX(i), t.getY(i)); part.push(kind); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}
function beam(w: number, h: number, d: number, x: number, y: number, z = 0, curl = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, curl ? 14 : 1, 1, 1), p = g.getAttribute('position');
  if (curl) for (let i = 0; i < p.count; i++) { const u = p.getX(i) / (w / 2); p.setY(i, p.getY(i) + curl * u * u * u * u); }
  g.translate(x, y, z);
  g.computeVertexNormals();
  return g;
}
/** A torii, its feet at y 0, 9 units between its posts. */
function toriiGeometry(): THREE.BufferGeometry {
  const post = function (x: number): THREE.BufferGeometry { const g = new THREE.CylinderGeometry(0.36, 0.46, 9.4, 14); g.translate(x, 4.4, 0); return g; };
  const foot = function (x: number): THREE.BufferGeometry { const g = new THREE.CylinderGeometry(0.62, 0.66, 1.0, 14); g.translate(x, 0.2, 0); return g; };
  return join([[post(-4.5), 0], [post(4.5), 0], [foot(-4.5), 0], [foot(4.5), 0], [beam(11.2, 0.62, 0.5, 0, 7.1), 0], [beam(0.7, 1.3, 0.3, 0, 8.1), 0],
    [beam(12.6, 0.5, 0.8, 0, 9.0, 0, 0.35), 0], [beam(13.8, 0.55, 1.15, 0, 9.55, 0, 0.6), 0]]);
}
/** A five-storeyed pagoda on its mound. */
function pagodaGeometry(): THREE.BufferGeometry {
  const parts: Array<[THREE.BufferGeometry, number]> = [];
  const mound = new THREE.CylinderGeometry(3.4, 7.5, 1.6, 18); mound.translate(0, 0.1, 0); parts.push([mound, 0]);
  let y = 0.9;
  for (let i = 0; i < 5; i++) {
    const w = 2.7 - 0.32 * i, h = 1.05 - 0.06 * i;
    parts.push([beam(w, h, w, 0, y + h / 2), 0], [beam(w * 0.86, h * 0.5, w + 0.06, 0, y + h * 0.5), 1], [beam(w + 0.06, h * 0.5, w * 0.86, 0, y + h * 0.5), 1]);
    y += h;
    // the roof: four sides, swinging up at the eaves
    const roof = new THREE.CylinderGeometry(w * 0.42, w * 1.18, 0.62, 4, 4, true), p = roof.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const r = Math.min(1, Math.sqrt(p.getX(k) * p.getX(k) + p.getZ(k) * p.getZ(k)) / (w * 1.18));
      p.setY(k, 0.8 * Math.pow(1 - r, 1.6) + 0.10 * Math.pow(r, 6));
    }
    roof.rotateY(Math.PI / 4); roof.translate(0, y, 0); roof.computeVertexNormals(); parts.push([roof, 0]);
    y += 0.42;
  }
  const spire = new THREE.CylinderGeometry(0.03, 0.09, 2.3, 8); spire.translate(0, y + 1.3, 0); parts.push([spire, 0]);
  return join(parts);
}
/** Many small quads, each with four random numbers (the last is one of `slots` whole numbers when given). */
function swarm(count: number, seed: number, slots = 0): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), R = rng(seed), s = new Float32Array(count * 4);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < count; i++) { s[i * 4] = R(); s[i * 4 + 1] = R(); s[i * 4 + 2] = R(); s[i * 4 + 3] = slots ? i % slots : R(); }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = count;
  return g;
}

/** Fills `g` with one of the two scanned lava stones, whole ('near') or light ('far'), as soon as it is in. */
function rock(stock: Stock, g: THREE.BufferGeometry, which: number, name: 'near' | 'far'): THREE.BufferGeometry {
  stock.model('lava-' + (which + 1) + '.bin.gz', function (p) { p.into(g, name); g.setAttribute('aRock', new THREE.BufferAttribute(p.numbers(name + '.k') as Uint8Array, 4, true)); });
  return g;
}

/** A swarm whose second number says how far off each one lies, put in the order to draw it in: the farthest first. */
function farFirst(g: THREE.InstancedBufferGeometry): THREE.InstancedBufferGeometry {
  const a = g.getAttribute('aSeed') as THREE.InstancedBufferAttribute, one: number[][] = [];
  for (let i = 0; i < a.count; i++) one.push([a.getX(i), a.getY(i), a.getZ(i), a.getW(i)]);
  one.sort(function (p, q) { return q[1] - p[1]; });
  one.forEach(function (v, i) { a.setXYZW(i, v[0], v[1], v[2], v[3]); });
  return g;
}

/** Eleven cranes in a string, each two long wings, a body, a neck and legs trailing behind. */
function craneGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], span: number[] = [];
  const tri = function (...p: Array<[number, number, number, number]>): void { for (const q of p) { pos.push(q[0], q[1], q[2]); span.push(q[3]); } };
  for (const s of [-1, 1]) {
    // the wing: broad at the body, bent at the wrist, a narrow hand; x is the way it flies, z across
    tri([0.34, 0, 0, 0], [-0.36, 0, 0, 0], [0.26, 0, s * 1.05, s * 0.55], [-0.36, 0, 0, 0], [-0.30, 0, s * 1.05, s * 0.55], [0.26, 0, s * 1.05, s * 0.55]);
    tri([0.26, 0, s * 1.05, s * 0.55], [-0.30, 0, s * 1.05, s * 0.55], [-0.12, 0, s * 2.0, s]);
  }
  tri([0.55, 0.05, 0, 0], [0, 0.13, 0, 0], [0, -0.10, 0, 0], [0, 0.13, 0, 0], [-0.7, 0.02, 0, 0], [0, -0.10, 0, 0]); // the body
  tri([0.5, 0.06, 0, 0], [0.5, -0.02, 0, 0], [1.45, 0.13, 0, 0.0], [1.42, 0.17, 0, 0], [1.42, 0.09, 0, 0], [1.78, 0.10, 0, 0.8]); // neck and bill
  tri([-0.6, 0.03, 0, 0.8], [-0.6, -0.02, 0, 0.8], [-1.5, 0.0, 0, 0.8]); // legs
  const R = rng(41), n = 11, b = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const arm = i < 6 ? 1 : -1, k = i < 6 ? i : i - 5; b[i * 4] = k * 0.9 + 0.25 * R(); b[i * 4 + 1] = arm * k * 0.8 + 0.3 * R(); b[i * 4 + 2] = R(); b[i * 4 + 3] = 1.0 + 0.25 * R(); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSpan', new THREE.Float32BufferAttribute(span, 1));
  g.setAttribute('aBird', new THREE.InstancedBufferAttribute(b, 4));
  g.instanceCount = n;
  return g;
}
/**
 * A bough that comes in from the top right corner (units of a frame five away from the lens): its wood, and where on it the
 * flowering twigs sit. Each run: where it goes, how thick it is at its root and at its tip.
 */
const BOUGH_RUNS: Array<{ way: Array<[number, number, number]>; from: number; to: number }> = [
  { way: [[4.5, 1.62, -0.1], [3.75, 1.60, 0], [3.05, 1.47, 0.05], [2.40, 1.36, 0.02], [1.78, 1.33, 0.08], [1.30, 1.20, 0.10]], from: 0.085, to: 0.020 },
  { way: [[3.05, 1.47, 0.05], [2.78, 1.16, 0.14], [2.62, 0.90, 0.18], [2.50, 0.72, 0.16]], from: 0.040, to: 0.014 },
  { way: [[3.75, 1.60, 0], [3.42, 1.22, -0.08], [3.24, 0.86, -0.06], [3.16, 0.62, -0.02]], from: 0.046, to: 0.014 },
  { way: [[2.40, 1.36, 0.02], [2.12, 1.62, -0.10], [1.92, 1.80, -0.14]], from: 0.030, to: 0.013 },
];
/** Where a flowering twig holds on: x y z, its size, which way it grows, and how it is turned about that way. */
const TWIGS: Array<[number, number, number, number, number, number, number, number]> = [
  [1.32, 1.21, 0.10, 0.56, -1.0, -0.15, 0.35, 0.4], [1.62, 1.30, 0.08, 0.50, -0.25, -1.0, 0.55, 2.2], [1.88, 1.34, 0.07, 0.48, -0.3, 0.9, 0.5, 4.0], [2.24, 1.35, 0.03, 0.52, 0.1, -0.8, 0.8, 5.3],
  [2.50, 0.74, 0.16, 0.56, -0.45, -1.0, 0.35, 1.2], [2.68, 1.00, 0.16, 0.50, -1.0, 0.05, 0.5, 3.1], [2.72, 1.42, 0.04, 0.52, 0.2, 0.9, 0.55, 0.9], [2.76, 1.12, 0.14, 0.46, 0.9, -0.5, 0.7, 2.7],
  [3.17, 0.64, -0.02, 0.56, -0.2, -1.0, 0.3, 4.6], [3.28, 0.94, -0.06, 0.52, -0.9, -0.2, 0.6, 1.9], [3.34, 1.50, 0.02, 0.52, 0.1, 0.7, 0.8, 3.6], [3.40, 1.20, -0.08, 0.50, 0.9, 0.1, 0.6, 5.8], [1.94, 1.78, -0.14, 0.50, -0.6, 0.6, 0.4, 2.0],
];
/** `limb`: how much of the wood's index is the bough itself, without its branches. */
function boughGeometry(): { wood: THREE.BufferGeometry; limb: number; twigs: THREE.InstancedBufferGeometry } {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], along: number[] = [], idx: number[] = [], R = rng(1912), ROUND_ = 14;
  let limb = 0;
  for (const run of BOUGH_RUNS) {
    const curve = new THREE.CatmullRomCurve3(run.way.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); })), long = curve.getLength(), n = Math.ceil(long / 0.035), base = pos.length / 3;
    const T = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), knot = R() * 50;
    for (let i = 0; i <= n; i++) {
      const u = i / n; // (thick at its joints, thin between them, never quite straight)
      curve.getPointAt(u, P); curve.getTangentAt(u, T);
      A.crossVectors(T, Z).normalize(); B.crossVectors(T, A);
      const w = mix(run.from, run.to, Math.pow(u, 0.8)) * (0.86 + 0.34 * vnoise(u * long * 7 + knot, 1.5) + 0.22 * Math.pow(vnoise(u * long * 3.1 + knot, 7.5), 4));
      P.x += 0.05 * (vnoise(u * long * 3 + knot, 3.3) - 0.5) * Math.min(1, u * 6); P.y += 0.05 * (vnoise(u * long * 3 + knot, 9.3) - 0.5) * Math.min(1, u * 6);
      for (let k = 0; k <= ROUND_; k++) {
        const a = k / ROUND_ * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        nor.push(A.x * c + B.x * s, A.y * c + B.y * s, A.z * c + B.z * s);
        pos.push(P.x + (A.x * c + B.x * s) * w, P.y + (A.y * c + B.y * s) * w, P.z + (A.z * c + B.z * s) * w);
        along.push(T.x, T.y, T.z); uv.push(k / ROUND_, u * long * 1.6);
        if (i < n && k < ROUND_) { const q = base + i * (ROUND_ + 1) + k, o = q + ROUND_ + 1; idx.push(q, o, q + 1, q + 1, o, o + 1); }
      }
    }
    limb = limb || idx.length;
  }
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wood.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  wood.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); wood.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 3)); wood.setIndex(idx);
  const twigs = new THREE.InstancedBufferGeometry(), at: number[] = [], turn: number[] = [], q = new THREE.Quaternion(), about = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  for (const w of TWIGS) {
    q.setFromUnitVectors(UP, new THREE.Vector3(w[4], w[5], w[6]).normalize()).multiply(about.setFromAxisAngle(UP, w[7]));
    at.push(w[0], w[1], w[2], w[3]); turn.push(q.x, q.y, q.z, q.w);
  }
  twigs.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  twigs.setAttribute('aTurn', new THREE.InstancedBufferAttribute(new Float32Array(turn), 4));
  twigs.instanceCount = TWIGS.length;
  return { wood, limb, twigs };
}

function lum(c: THREE.Color): number { return c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722; }
/** The first twelfth of a beat: a light that comes on in it shows no cut where the beat wraps. */
function comesOn(ph: number): number { return ramp(ph, 0, 0.08); }

/** Beats from the crater to us, and between two of the great stones: each goes into the lake on the first beat of a bar. */
const FLIGHT = 5, APART = 8;
/**
 * Where the k-th great stone comes down, seen from a camera (a Shot): in the lake before us, to one side, or close past us;
 * and how far its way bulges over the straight line: one in two is thrown high and passes before the word on its way.
 */
export function stoneTo(c: number[], k: number): { x: number; y: number; z: number; w: number } {
  const lx = c[3] - c[0], lz = c[5] - c[2], l = Math.sqrt(lx * lx + lz * lz) + 1e-6, fx = lx / l, fz = lz / l, high = c[1] > 14;
  const past = high || hash2(k, 22) < 0.3, far = past ? 5 : 18 + 9 * hash2(k, 23), side = (hash2(k, 21) < 0.5 ? -1 : 1) * (past ? 7.5 : far * (0.30 + 0.17 * hash2(k, 24)));
  return { x: c[0] + fx * far - fz * side, y: high ? c[1] - 11 : past ? 0.4 : 0, z: c[2] + fz * far + fx * side, w: high ? -3 : hash2(k, 29) < 0.5 ? 1 : 13 + 8 * hash2(k, 30) };
}

/** Where the pill clouds hang: x, y, z, size, seed, shape; some before the mountain, some behind it. */
const PILLS: Array<[number, number, number, number, number, number]> = [
  [-30, 17.5, -70, 11, 0.13, 0], [22, 13.5, -62, 8.5, 0.55, 1], [44, 24, -116, 15, 0.31, 0], [-52, 27, -118, 16, 0.77, 1], [4, 27.5, -84, 9, 0.91, 0], [62, 15.5, -80, 10, 0.42, 1],
];

export class CyberFuji extends Base {
  name = 'Cyber Fuji';
  kind: Kind = 'both';
  bloom = 1.0;
  camera = persp(38);
  /** How much of the page's colour split on the kick it takes; set by the chapter. */
  split = 1;
  /** It tells its own story, and its drop is its own bang. */
  story = { drop: 'own' as const };
  /** The night (nightOf): 8 beats as it leaves; it comes in as a dawn, and on a drop with its own eruption. */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 8, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: 'drift', return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };

  /** The look the place is in now. */
  readonly at: Look = lookOf(STORY_AT_REST);
  private fresh = true;
  private seed = 0;
  // what moves by itself, integrated (each wraps where the noise it drives tiles)
  private drift = 0;
  private slats = 0;
  private flow = 0;
  private ashRise = 0;
  private fell = 0;
  private wind = 0;
  private shoots = 0;
  // what the music has done to it: kept so that a loop, a jump or a call-off never shows as a cut or a flicker
  private lastTime = NaN;
  private lastChapter: Story['chapter'] | null = null;
  private sinceHit = 1e3;    // beats since the mountain blew
  private sinceStrike = 99;  // beats since the last lightning
  private bang = bangOf(STORY_AT_REST, 0.45);
  private surge = 0;
  private more = 0;
  private hush = 0;

  // the bough's bark is Rain Window's, the Milky Way is there for every scene
  hint: CyberFujiHint;
  private bark = new Stock('rain-window');
  private night = new Stock('night');
  private stock = new Stock('cyber-fuji');
  load(): Promise<void> { return Promise.all([this.bark.load(), this.night.load(), this.stock.load()]).then(function () { /* all are in */ }); }

  private w: Uni = {  // shared by every material of the place
    uVol: { value: null }, uClock: { value: 0 }, uPale: { value: new THREE.Color() }, uMidc: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() },
    uWarm: { value: new THREE.Color() }, uCool: { value: new THREE.Color() }, uSunD: { value: new THREE.Vector3(0, 0.1, -1) }, uKeyD: { value: new THREE.Vector3(0.8, 0.4, 0.3) },
    uSky: v4(), uFog: { value: 0 }, uMist: v4(), uBank: { value: 0 }, uMoon: v4(), uHeat: v4(), uWay: v4(), uNight: v4(0, -100, -100, 1), uRound: { value: new THREE.Vector2() },
  };
  private sunS = v4(0.112, 0, 0, 1);
  private shootU = v4(0, 0, 0, 2);
  private fujiU: Uni = {};
  private edgeU = v4(1, 0, 0, 0);
  private floor: Reflector;
  private floorU = { uGrid: v4(), uWater: v4(), uWave: v4(), uRingAt: v4(), uMolten: { value: 0 }, uStone: { value: [new THREE.Vector4(), new THREE.Vector4()] } };
  readonly logo = new THREE.Group();
  private bodyU = v4(0, 0, 1, 1);
  private auraU = v4(1, 0.7, 0, 1);
  private smother: THREE.Mesh;
  private smotherU = { value: new THREE.Vector3() };
  private faceU = { value: new THREE.Vector3(0, 0, 1) };
  private pills: Array<{ mesh: THREE.Mesh; u: { value: THREE.Vector4 }; home: [number, number, number, number, number, number] }> = [];
  private beams: Array<{ base: { value: THREE.Vector4 }; beam: { value: THREE.Vector4 } }> = [];
  private ashU = v4();
  private boltU = v4();
  private fields: Array<{ field: { value: THREE.Vector4 }; kind: { value: THREE.Vector4 } }> = [];
  private boxC = { value: new THREE.Vector3() };
  private look = { value: new THREE.Vector3(0, 0, -1) };
  private throwU = v4();
  private throwB = v4(1e3, 0, 0, 0);
  private great: Array<{ mesh: THREE.Mesh; to: { value: THREE.Vector4 }; fly: { value: THREE.Vector4 }; hot: { value: number }; lit: THREE.Vector4; k: number; age: number; on: number }> = []; // age: beats since it was thrown (APART: none is there), on: how much of it there is
  private thrown = 0;        // beats, as those in the air count them: it goes on through a cue
  private high = 0;          // the last throw that goes higher, by that count
  private lampU = v4();
  private outU = { value: 0 };
  private gates: THREE.Mesh[] = [];
  private torii: THREE.Mesh;
  private ventY = 0;
  private hullU = { value: 1.7 };
  private gateU = [v4(1, 0, 1, 1), v4(1, 0, 1, 1)];
  private toriiU = v4(0.6, 0, 1, 1);
  private pagodaU = v4(0.3, 1, 1, 1);
  private craneU = v4(0, 0, 1, 0);
  private branch = new THREE.Group();
  private branchK = { value: 0 };

  // where the camera is (a Shot) and where it is steered to (aim, and how fast that moves, a beat); the view it goes to, how
  // far beside that it began and how fast it was moving against it, how far it has come and over how many beats
  private cam: number[] = SHOTS.groove[0].slice();
  private shot = '';
  private aim: number[] = SHOTS.groove[0].slice();
  private speed: number[] = SHOTS.groove[0].map(function () { return 0; });
  private beside: number[] = this.speed.slice();
  private run: number[] = this.speed.slice();
  private way = 1;
  private gone = 0;
  private wayBeats = 8;
  private roundAt = 0;       // where on the way round the mountain it was (beats into the peak)
  private offRound = false;  // it is on its way down from there into another chapter
  private wait = 0;          // how far the logo is held over the summit then, 0..1
  private up = { x: 0, v: 0 }; // and how far we look up at it
  // how far over the lake it is (crossOf), and how far into the build's own way (its p): each with its speed, a beat
  private cross = { x: 0, v: 0 };
  private into = { x: 0, v: 0 };
  private lastT = 0;
  private lookAt = new THREE.Vector3();

  constructor() {
    super();
    const m = mountain();
    this.w.uVol.value = m.vol;
    this.camera.near = 0.3;
    this.camera.far = 3200;
    this.camera.layers.enable(1); // 1: what the mirror does not need to see

    const add = (geo: THREE.BufferGeometry, order: number, vs: string, fs: string, u: Uni, o: THREE.ShaderMaterialParameters = {}, layer = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial(Object.assign({ vertexShader: vs, fragmentShader: fs, uniforms: Object.assign({}, U, this.w, u) }, o)));
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      mesh.layers.set(layer);
      this.scene.add(mesh);
      return mesh;
    };

    const clouds = this.stock.picture('storm.webp');
    clouds.wrapS = THREE.MirroredRepeatWrapping;
    add(new THREE.PlaneGeometry(2, 2), -10, SKY_VS, SKY_FS, { uSunS: this.sunS, uShoot: this.shootU, uStorm: { value: clouds }, uMilky: { value: this.night.picture('milkyway.webp', { colour: true }) } }, { depthTest: false, depthWrite: false });

    // ---- Fuji and its outline ----
    const geo = fujiGeometry(640, 190), far = fujiGeometry(320, 110);
    this.fujiU = {
      tSurf: { value: m.surf }, tLava: { value: m.lava }, tShade: { value: m.shade },
      uRibs: { value: this.stock.picture('ribs.webp', { repeat: true }) }, uCracks: { value: this.stock.picture('cracks.webp', { repeat: true }) }, uShake: { value: new THREE.Vector2() }, uHull: { value: 0 },
      uSnow: v4(), uSoul: { value: 0 }, uCrack: v4(), uLava: v4(), uPulse: { value: new THREE.Vector2() }, uWide: { value: 0 }, uGrid: this.floorU.uGrid, uMolten: this.floorU.uMolten,
    };
    const fuji = add(geo, 0, FUJI_VS, FUJI_FS, this.fujiU, {}, 1);
    fuji.position.z = CENTRE_Z;
    const hull: Uni = { tSurf: this.fujiU.tSurf, uShake: this.fujiU.uShake, uHull: this.hullU, uEdge: this.edgeU };
    const line = add(geo, -1, FUJI_VS, HULL_FS, hull, { side: THREE.BackSide }, 1);
    line.position.z = CENTRE_Z;
    // the mirror's own, a third of the triangles: it is half the size and ripples (layer 2, which only the mirror sees)
    for (const m of [fuji, line]) {
      const copy = new THREE.Mesh(far, m.material);
      copy.renderOrder = m.renderOrder; copy.frustumCulled = false; copy.position.z = CENTRE_Z; copy.layers.set(2);
      this.scene.add(copy);
    }

    // ---- the floor: a mirror (it draws the place once more, at half size) ----
    this.floor = new Reflector(new THREE.PlaneGeometry(6000, 3000), {
      textureWidth: 640, textureHeight: 360, clipBias: 0.002, multisample: 4,
      shader: { name: 'FujiLake', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } }, vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS },
    });
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, 0, -1460); // from behind the camera to the horizon, also for a view from above
    this.floor.frustumCulled = false;
    this.floor.camera.layers.enable(2);
    Object.assign((this.floor.material as THREE.ShaderMaterial).uniforms, U, this.w, this.floorU);
    this.scene.add(this.floor);

    // ---- what people built ----
    const gate = toriiGeometry();
    for (let i = 0; i < 2; i++) { const g = add(gate, 0, BUILT_VS, BUILT_FS, { uPaint: this.gateU[i] }); g.scale.set(2.15, 1.75, 1.6); g.userData = { x: 0, run: 0, on: 0 }; this.gates.push(g); } // the logo fits between their posts
    this.torii = add(gate, 0, BUILT_VS, BUILT_FS, { uPaint: this.toriiU });
    this.torii.scale.setScalar(0.72);
    this.torii.position.set(11, 0, -27); // (every view of the lake is from its left, and so is the way over it)
    this.torii.rotation.y = -0.22;
    const pagoda = add(pagodaGeometry(), 0, BUILT_VS, BUILT_FS, { uPaint: this.pagodaU });
    pagoda.position.set(-34, 0, SHORE_Z - 7);

    // ---- the eruption ----
    const sheet = new THREE.PlaneGeometry(80, 162); // from 26 under the crater: its glow has died away at every edge
    sheet.translate(0, 55, 0);
    this.ventY = sample(m.height, N, VENT[0], VENT[1]);
    const spots = [new THREE.Vector4(0, SUMMIT - 0.8, CENTRE_Z, 1), new THREE.Vector4(VENT[0], this.ventY - 0.6, CENTRE_Z + VENT[1], 1)];
    for (const at of spots) {
      const b = { base: { value: at }, beam: v4() };
      this.beams.push(b);
      add(sheet, 1, PILLAR_VS, PILLAR_FS, { uBase: b.base, uBeam: b.beam }, Object.assign({}, OVER, { depthTest: false }));
    }
    const box = new THREE.BoxGeometry(92, 58, 40);
    box.translate(0, 29 + SUMMIT - 0.6, CENTRE_Z);
    add(box, 2, PLUME_VS, PLUME_FS, { uAsh: this.ashU, uBolt: this.boltU }, Object.assign({}, OVER, { depthTest: false }));

    // ---- the pill clouds ----
    for (const home of PILLS) {
      const u = v4(1, home[4], home[5], 0);
      this.pills.push({ mesh: add(new THREE.PlaneGeometry(2.6, 0.9), 3, PILL_VS, PILL_FS, { uPill: u }, OVER), u, home });
    }

    // ---- the logo ----
    const body = add(logoGeometry({ depth: 0.62, bevel: 0.07 }), 5, LOGO_VS, LOGO_FS, { uBody: this.bodyU, uFace: this.faceU }, { transparent: true });
    const halo = add(new THREE.PlaneGeometry(3, 1.4), 4, HALO_VS, HALO_FS, { uAura: this.auraU }, OVER);
    halo.scale.setScalar(LOGO_WIDTH / 2);
    halo.position.z = -0.45;
    const cloud = new THREE.BoxGeometry(18.8, 6.1, 2.68);
    cloud.translate(0, 0.15, 2.06);
    this.smother = add(cloud, 6, SMOTHER_VS, SMOTHER_FS, { uSmother: this.smotherU }, OVER, 1);
    this.logo.add(body, halo, this.smother);
    this.scene.add(this.logo);

    // ---- what lives here ----
    add(craneGeometry(), 3, CRANE_VS, CRANE_FS, { uCrane: this.craneU }, Object.assign({}, OVER, { side: THREE.DoubleSide }));
    const tree = boughGeometry();
    this.stock.model('cherry.bin.gz', function (p) { p.into(tree.twigs, 'twig'); tree.twigs.setAttribute('aKind', new THREE.BufferAttribute(p.numbers('twig.k') as Uint8Array, 4, true)); });
    this.branch.add(add(tree.wood, 0, BARK_VS, BARK_FS, { uBloomK: this.branchK, uLook: this.look, uBark: { value: this.bark.picture('bark.webp', { repeat: true, colour: true }) }, uBarkN: { value: this.bark.picture('bark-n.webp', { repeat: true }) } }, { side: THREE.DoubleSide }, 1),
      add(tree.twigs, 0, BLOSSOM_VS, BLOSSOM_FS, { uBloomK: this.branchK, uLook: this.look }, { side: THREE.DoubleSide }, 1));
    this.scene.add(this.branch);

    // ---- in the air ----
    add(farFirst(swarm(200, 3)), 6, LAMP_VS, LAMP_FS, { uLamp: this.lampU, uOut: this.outU }, OVER);
    add(swarm(2230, 4, 8), 5.5, BOMB_VS, BOMB_FS, { uThrow: this.throwU, uThrowB: this.throwB }, OVER);
    for (let i = 0; i < 2; i++) {
      const g = new THREE.InstancedBufferGeometry(), R = rng(60 + i), n = 88, s = new Float32Array(n * 4);
      for (let j = 0; j < n; j++) { s[j * 4] = R(); s[j * 4 + 1] = R(); s[j * 4 + 2] = R(); s[j * 4 + 3] = j % 8; }
      g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
      g.instanceCount = n;
      add(rock(this.stock, g, i, 'far'), 0, STONE_VS, STONE_FS, { uThrow: this.throwU, uThrowB: this.throwB });
      const to = v4(), fly = v4(), hot = { value: 0 };
      const mesh = add(rock(this.stock, new THREE.BufferGeometry(), i, 'near'), 0, ROCK_VS, STONE_FS, { uRockHot: hot });
      mesh.visible = false;
      add(swarm(1100, 70 + i), 7, WAKE_VS, WAKE_FS, { uTo: to, uFly: fly }, OVER);
      this.great.push({ mesh, to, fly, hot, lit: this.floorU.uStone.value[i], k: 0, age: APART, on: 0 });
    }
    this.hint = new CyberFujiHint({ mountain: far, summit: SUMMIT, span: SPAN, surf: m.surf, shade: m.shade, moon: MOONLIGHT, ribs: this.fujiU.uRibs.value as THREE.Texture,
      wood: tree.wood, limb: tree.limb, twigs: tree.twigs, bark: this.bark.picture('bark.webp', { repeat: true, colour: true }), stone: this.great[0].mesh.geometry });
    [900, 1700, 900].forEach((n, i) => {
      const f = { field: v4(), kind: v4(i - 1, 1, 0, 1) }, over = Object.assign({}, OVER, { side: THREE.DoubleSide });
      this.fields.push(f);
      if (i) { add(swarm(n, 10 + i), 8 + i, FALL_VS, FALL_FS, { uField: f.field, uKindF: f.kind, uBoxC: this.boxC }, over, 1); return; }
      for (let j = 0; j < 3; j++) { // three petals of the scanned blossom
        const g = swarm(n / 3, 10 + 20 * j);
        this.stock.model('cherry.bin.gz', function (p) { p.into(g, 'petal' + j); g.setAttribute('aKind', new THREE.BufferAttribute(p.numbers('petal' + j + '.k') as Uint8Array, 4, true)); });
        add(g, 8, PETAL_VS, PETAL_FS, { uField: f.field, uBoxC: this.boxC, uBloomK: { value: 1 }, uLook: this.look }, over, 1);
      }
    });
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.floor.getRenderTarget().setSize(Math.max(16, Math.round(w / 2)), Math.max(16, Math.round(h / 2)));
  }

  enter(): void {
    this.fresh = true;
    this.seed = Math.floor(Math.random() * 1000);
    this.shootU.value.w = 2;
  }

  /** The palette's three colours as the place uses them. */
  private colours(f: Frame): void {
    const cs = [f.colors.a, f.colors.b, f.colors.c], w = this.w;
    const set = function (u: THREE.IUniform, c: THREE.Color, L: number): void {
      (u.value as THREE.Color).copy(c).multiplyScalar(Math.min(4, Math.max(0.2, L / Math.max(lum(c), 1e-3))));
    };
    set(w.uPale, cs[0], 0.45); set(w.uMidc, cs[1], 0.30); set(w.uDeep, cs[2], 0.085);
    // how warm each is: red over blue, by its own strength; a soft choice, so that a palette's glide never flips it
    const warm = cs.map(function (c) { const m = Math.max(c.r, c.g, c.b, 1e-3), n = Math.min(c.r, c.g, c.b); return (c.r - c.b) / m + 0.25 * (m - n) / m; });
    const pick = function (u: THREE.IUniform, k: number, L: number): void {
      const e = warm.map(function (x) { return Math.exp(k * x); }), s = e[0] + e[1] + e[2], c = u.value as THREE.Color;
      c.setRGB(0, 0, 0);
      cs.forEach(function (x, i) { const q = e[i] / s / Math.max(lum(x), 0.02); c.r += x.r * q; c.g += x.g * q; c.b += x.b * q; });
      c.multiplyScalar(Math.min(6, L / Math.max(lum(c), 1e-3)));
      const top = Math.max(c.r, c.g, c.b); // a pure hue is dark for its strength: held, so that it does not burn out
      if (top > 1.1) c.multiplyScalar(1.1 / top);
    };
    pick(w.uWarm, 7, 0.27); pick(w.uCool, -7, 0.2);
  }

  /** Where the camera wants to be (Shot), with the slow ways of its own that every chapter has. */
  private shotOf(s: Story, index: number, t: number, b: number, more: number, over: number, into: number): number[] {
    const c = SHOTS[s.chapter][index].slice() as number[];
    if (s.chapter === 'breakdown') {
      // out over the lake in a long one; and adrift all the time, a long slow way there and back that never ends
      for (let i = 0; i < c.length; i++) c[i] = mix(c[i], LAKE[index][i], over);
      const k = 1 - 0.55 * over;
      c[0] += 4 * k * Math.sin(t * 0.045); c[2] += 3 * k * Math.sin(t * 0.031 + 1); c[1] += 0.7 * (1 - 0.65 * over) * Math.sin(t * 0.06);
      c[3] += 1.5 * Math.sin(t * 0.045 + 0.6);
    } else if (s.chapter === 'build') {
      const p = into, e = p * p;
      c[2] -= 17 * e; c[1] += 0.7 * p; c[4] += 3.5 * e; c[6] -= 4.5 * e;
      const l = LAKE_BUILD.slice(); // from out there: up with the lanterns and a little back, as the lens closes: Fuji grows
      l[1] += 1.4 * p; l[2] += 2.4 * e; l[4] += 5 * e; l[6] -= 4 * e;
      for (let i = 0; i < c.length; i++) c[i] = mix(c[i], l[i], over);
      c[0] += 1.6 * Math.sin(t * 0.09) * (1 - p);
    } else if (s.chapter === 'drop') {
      c[6] += 9 * Math.exp(-b / 1.6) + 2 * more; c[2] -= 4 * Math.exp(-b / 2.5);
    } else {
      if (s.chapter === 'peak' && s.beatsIn > ROUND) ringOf(b).forEach(function (v, i) { c[i] = v; });
      const k = s.chapter === 'outro' ? 0.7 : 1;
      c[0] += 1.2 * k * Math.sin(t * 0.08); c[1] += 0.35 * k * Math.sin(t * 0.063); c[3] += 0.8 * k * Math.sin(t * 0.05 + 1);
    }
    return c;
  }

  /**
   * The way over the lake and the build's way in: after what the story says as a weight on a damped spring, so that they set
   * off and come to rest softly, and a p that jumps (a DJ's loop, a cue) turns the camera round and never throws it. The
   * build stays where the breakdown has come to; in any other chapter nobody sees that and it goes back to the shore.
   */
  private glide(s: Story, beats: number, fresh: boolean): void {
    const build = s.chapter === 'build', p = clamp01(s.p);
    if (fresh) { this.cross.x = crossOf(s); this.cross.v = 0; }
    else { const to = build ? this.cross.x : crossOf(s); follow(this.cross, to, to < this.cross.x ? 1 / 12 : 1 / 6, beats); }
    if (fresh || (build && this.shot.indexOf('build') !== 0)) { this.into.x = build ? p : 0; this.into.v = 0; }
    else if (build) follow(this.into, p, p < this.into.x - 0.02 ? 1 / 7 : mix(3, 0.4, ramp(p - this.into.x, 0.2, 0.5)), beats); // close behind as it plays, slowly after a jump
  }

  /**
   * Moves the camera (this.cam). In the groove and the peak it cuts to a new view on every second phrase; a drop cuts;
   * everything else is one slow way, eased in and out, from where the camera is: it runs along beside the new view, as far
   * off as it was and still at its own speed for a moment, and closes in. So it also sets off on the way round the mountain
   * (ringOf), and goes to another part of it when the music jumps. Returns whether it cut.
   */
  private fly(s: Story, variant: number, t: number, beats: number, hit: boolean, more: number): boolean {
    const list = SHOTS[s.chapter], every = s.chapter === 'groove' || s.chapter === 'peak' ? 2 : 4;
    const round = s.chapter === 'peak' && s.beatsIn > ROUND, was0 = this.shot === 'round';
    const index = mod(Math.floor(variant / every) + this.seed, list.length), key = round ? 'round' : s.chapter + index;
    const over = this.cross, into = this.into, b = round ? Math.min(1e6, s.beatsIn) : this.sinceHit;
    const want = this.shotOf(s, index, t, b, more, over.x, into.x), c = this.cam;
    const leapt = round && was0 && Math.abs(b - this.roundAt - beats) > 1; // the music jumped: a cue, a loop
    this.roundAt = b;
    const same = this.shot.replace(/\d+$/, '') === s.chapter;
    const step = Math.abs(t - this.lastT) < 0.2 ? t - this.lastT : 0; // 0: the clock jumped, or this is the first frame
    this.lastT = t;
    let cut = this.fresh || hit;
    if (key !== this.shot || leapt) {
      if ((same || this.shot.indexOf('drop') === 0) && every === 2 && !round) cut = true;
      this.shot = key;
      this.offRound = !round && (was0 || (this.offRound && this.way < 1));
      this.way = 0;
      this.gone = 0;
      this.wayBeats = round || (was0 && s.chapter === 'peak') ? 20 : same ? 24 : WAY_BEATS[s.chapter];
      // where the new view was a frame ago, beside where we were: and how fast it moves by itself
      const was = this.shotOf(s, index, t - step, round ? b - beats : b, more, clamp01(over.x - over.v * beats), clamp01(into.x - into.v * beats));
      for (let i = 0; i < c.length; i++) {
        this.beside[i] = this.aim[i] - was[i];
        this.run[i] = beats > 1e-6 && step > 0 ? this.speed[i] - (want[i] - was[i]) / beats : 0;
      }
    }
    if (cut) {
      this.way = 1;
      this.offRound = false;
      for (let i = 0; i < c.length; i++) { c[i] = this.aim[i] = want[i]; this.speed[i] = 0; }
      return true;
    }
    this.way = Math.min(1, this.way + beats / this.wayBeats);
    if (this.way >= 1) this.offRound = false;
    this.gone += beats;
    const k = this.way * this.way * this.way * (this.way * (this.way * 6 - 15) + 10), near = 1 - Math.exp(-beats / 0.5), coast = 4 * (1 - Math.exp(-this.gone / 4));
    for (let i = 0; i < c.length; i++) {
      const aim = want[i] + (this.beside[i] + this.run[i] * coast) * (1 - k);
      if (beats > 1e-6) this.speed[i] = (aim - this.aim[i]) / beats;
      this.aim[i] = aim;
      c[i] += (aim - c[i]) * near;
    }
    return false;
  }

  /** A pattern's light that begins on its beat and dies away by itself: it never begins again before `apart` beats. */
  private strikes(count: number, more: number, on: boolean, beats: number): number {
    this.sinceStrike += beats;
    const bar = Math.floor(count / 4), into = count - bar * 4;
    if (on && into < 0.25 && this.sinceStrike >= 3.5 && hash2(bar, 7) < 0.3 + 0.3 * more) {
      this.sinceStrike = into;
      this.boltU.value.set(0, hash2(bar, 9), 14 + 12 * hash2(bar, 10), hash2(bar, 8) < 0.5 ? -1 : 1);
    }
    return Math.exp(-this.sinceStrike * 4.5) * comesOn(this.sinceStrike);
  }

  update(f: Frame): void {
    const a = f.audio, s = f.story, w = this.w, l = this.at;
    const dt = Math.min(Math.max(f.dt || 0, 0), 0.1), t = f.t || 0;
    const bpm = a.bpm > 0 ? a.bpm : 126, spb = 60 / bpm, beats = dt / spb;
    // Two clocks of the music. `count` starts anew at a drop's downbeat: what has a place in a bar or a phrase takes it.
    // a.beatPos never does: what only runs free takes that
    const lvl = clamp01(a.intensity), ph = clamp01(a.beatPhase), count = a.beatIndex + ph;
    // Every pulse is the beat clock's, never the raw kick's: a roll's kicks come four and eight times a beat, and light on
    // each of them would be a strobe
    const pump = clamp01(a.beat) * lvl;
    const drop = s.chapter === 'drop';

    // ---- a story that begins, or a show that comes back after it was away: it is there at once, as a new one would be ----
    const away = a.time - this.lastTime;
    this.lastTime = a.time;
    if ((s.entered && s.from === null) || !(away >= 0 && away < 1.5)) this.fresh = true;
    const fresh = this.fresh;
    if (fresh) { this.shootU.value.w = 2; this.sinceStrike = 99; }

    // ---- how long ago the mountain blew. A DJ's loop takes the story back over the same beats again and again: the
    // eruption goes on through it, and there are always four beats or more between two hits ----
    const inside = s.beatsIn > 0 ? s.beatsIn : 0;
    let hit = false;
    this.sinceHit += beats;
    if (drop) {
      const anew = this.lastChapter !== 'drop' || inside < 1;
      if (fresh || inside > this.sinceHit) this.sinceHit = inside;
      else if (this.sinceHit >= 4 && anew && this.sinceHit - inside > 1) { this.sinceHit = inside; hit = true; }
      else if (this.sinceHit - inside < 0.1) this.sinceHit -= 0.1 * (this.sinceHit - inside); // playing on: the story's own count, gently
    } else if (fresh) this.sinceHit = 1e3;
    this.lastChapter = s.chapter;
    const told = drop ? Object.assign({}, s, { beatsIn: this.sinceHit }) : s;

    // ---- from the look it is in to the chapter's: at once as it begins and in a drop, else in a glide ----
    const to = lookOf(told) as unknown as { [k: string]: number }, at = l as unknown as { [k: string]: number };
    let hurry = false;
    // the sun never slides along the horizon: when it is wanted elsewhere it goes down first, and comes up there
    if (fresh || drop || (l.day < 0.01 && l.sun < -0.2)) l.sunAt = to.sunAt;
    else if (l.sunAt !== to.sunAt) { hurry = to.day > 0.5; to.day = 0; to.sun = -0.32; } // (quickly when a groove waits for it)
    for (const k of KEYS) {
      const slow = k === 'rise' && to[k] < at[k] ? 10 // lanterns come down as slowly as paper does
        : k === 'lamps' && to[k] < at[k] && s.chapter === 'breakdown' ? 20 : hurry && k === 'day' ? 0.8 : hurry && k === 'sun' ? 2.5 : SLOW[k] || GLIDE; // and stay lit while a story that went back takes us to the shore
      at[k] = fresh || drop ? to[k] : at[k] + (to[k] - at[k]) * (1 - Math.exp(-beats / slow));
    }
    // how big it has become: a drop says it at once, a drop taken back lets it go slowly
    const more = this.more = drop || fresh ? stakes(s) : this.more + (stakes(s) - this.more) * (1 - Math.exp(-beats / 3));
    // the bang is the drop's; whatever is left of it when the story goes elsewhere dies away, and never in one frame
    const bang = this.bang, now = bangOf(told, spb), fade = 1 - Math.exp(-beats / 1.2);
    for (const k of BANG_KEYS) bang[k] = drop || fresh ? now[k] : k === 'ring' ? bang[k] : bang[k] + (now[k] - bang[k]) * fade;
    const surge = this.surge = fresh ? 0 : Math.max(Math.min(surgeOf(s, count), this.surge + beats / 0.15), this.surge * Math.exp(-beats / 1.2));
    const hush = hushOf(s);
    this.hush = drop || fresh ? hush : this.hush + (hush - this.hush) * (1 - Math.exp(-beats / (hush > this.hush ? 0.12 : 1.5)));
    const dim = 1 - 0.85 * this.hush;

    // ---- the camera ----
    this.glide(s, beats, fresh);
    const eye = this.cam.slice(0, 3);
    const cut = this.fly(s, Math.floor(f.variant || 0), t, beats, hit, more), c = this.cam;
    const elsewhere = fresh || (cut && Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]) > 6); // another picture (a drop's cut can lead to the view we were in)
    // When we leave from the way round the mountain into a chapter that has the logo on the shore, it waits over the summit
    // until we have its place there before us, and we look up at it. Both are states that glide: the story can change again
    // at any moment of that way, which then begins anew
    const down = to.logoAt < 1, aside = down && this.offRound ? shoreAside(c) : 0;
    if (cut) this.wait = this.up.x = this.up.v = 0;
    else if (down) this.wait = Math.max(this.wait + (aside - this.wait) * (1 - Math.exp(-beats)), Math.min(aside, l.logoAt)); // (under logoAt nobody sees it)
    else if (l.logoAt >= 0.999 * this.wait) this.wait = 0; // it rises from where it waits
    if (!cut) follow(this.up, down ? this.wait : 0, 0.7, beats);
    const wait = this.wait;
    const quake = 0.10 * l.tremble * l.tremble + 0.9 * bang.shake + 0.22 * surge + 0.05 * l.fire * pump;
    const qx = quake * (Math.sin(t * 47) + 0.6 * Math.sin(t * 71 + 1)) * 0.5, qy = quake * (Math.sin(t * 53 + 2) + 0.6 * Math.sin(t * 83)) * 0.5;
    this.camera.position.set(c[0], Math.max(0.7, c[1]), c[2]);
    this.lookAt.set(c[3] + qx * 2.2, c[4] + qy * 2.2 + 9 * this.up.x, c[5]);
    this.camera.up.set(Math.sin(0.010 * Math.sin(t * 0.17) + qx * 0.012), 1, 0);
    this.camera.lookAt(this.lookAt);
    const fov = c[6] - 0.5 * l.fire * pump;
    if (Math.abs(fov - this.camera.fov) > 1e-4) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld();

    this.bloom = 1 - 0.42 * clamp01(l.fire);
    this.split = l.split;

    // ---- what moves by itself: each wraps where all it drives comes round (drift: whatever it is multiplied by has two
    // decimals at most, so at 100 every one is whole) ----
    this.drift = (this.drift + dt * (0.006 + 0.010 * l.fire)) % 100;
    this.slats = (this.slats + dt * 0.10) % 1;
    this.flow = (this.flow + dt * (0.05 + 0.13 * l.lava)) % 1;
    this.ashRise = (this.ashRise + dt * (0.028 + 0.05 * l.fire + 0.12 * bang.flash)) % 1;
    const sink = 0.95 - 4.2 * l.rise * clamp01(l.tremble * 1.5) + 1.6 * l.fire; // below 0 in a build: all that is in the air rises
    this.fell = mod(this.fell + dt * sink, 224);
    this.wind = (this.wind + dt * (0.8 + 1.6 * l.fire)) % 448;
    const shoot = this.shootU.value;
    if (a.onPhrase && l.stars > 0.4) {
      const h = hash2(++this.shoots, this.seed), left = h < 0.5; // somewhere new each time
      shoot.set(left ? -0.5 + 0.5 * h : 0.1 + 0.4 * h, 0.34 + 0.12 * h, left ? -0.35 : Math.PI + 0.35, 0);
    } else if (shoot.w < 2) shoot.w += dt / 1.1;

    // ---- the place's own uniforms ----
    this.colours(f);
    const night = nightOf(f);
    (w.uNight.value as THREE.Vector4).set(night[0], night[1], night[2], night[3]);
    w.uClock.value = mod(a.beatPos, 64);
    // the sun, the moon and the stars stand still; it is we who move, and Fuji with us before them
    (w.uSunD.value as THREE.Vector3).set(Math.sin(l.sunAt) * Math.cos(l.sun), Math.sin(l.sun), -Math.cos(l.sunAt) * Math.cos(l.sun));
    (w.uKeyD.value as THREE.Vector3).set(Math.max(-0.86, Math.min(0.86, c[0] / 14)), 0.42, 0.35).normalize();
    (w.uSky.value as THREE.Vector4).set(l.day, l.stars * dim, l.fire * dim, l.clouds);
    w.uFog.value = l.fog;
    (w.uMist.value as THREE.Vector4).set(l.mist, l.mistTop, this.drift, l.veil);
    w.uBank.value = l.bank;
    (w.uMoon.value as THREE.Vector4).set(MOON_AZ, l.moonAt, 0.042 - 0.010 * l.frost, l.moon * dim);
    const strike = this.strikes(count, more, l.ash > 0.5 && l.fire > 0.6, beats), bolt = this.boltU.value;
    bolt.x = strike;
    (w.uHeat.value as THREE.Vector4).set(l.crater * (1 + 0.35 * pump), bang.pillar + 0.4 * surge, strike * 0.6, bolt.w * 0.16);
    (w.uWay.value as THREE.Vector4).set(bang.flash, bang.ring, bang.ringLight, t * 0.0012);
    this.sunS.value.set(l.sunAt === 0 ? 0.112 : 0.15, this.slats, // (it changes only while the sun is down)
       0.35 * (1 - l.day), l.sun > -0.19 ? clamp01(l.day * 1.6) : 0);

    // Fuji
    const fu = this.fujiU;
    (fu.uShake.value as THREE.Vector2).set(qx * 0.10, qy * 0.07);
    (fu.uSnow.value as THREE.Vector4).set(l.snowLine, l.snowGlow, l.white, l.neon);
    (fu.uCrack.value as THREE.Vector4).set(l.crackTo, l.crack * dim, 0.12 + 0.88 * more, this.flow);
    (fu.uLava.value as THREE.Vector4).set(l.lavaTo, l.lava * dim, ph * 1.2 - 0.06, lvl);
    fu.uWide.value = l.wide;
    fu.uSoul.value = l.soul;
    const run = comesOn(ph) * (1 - ramp(ph, 0.75, 1)) * lvl;
    (fu.uPulse.value as THREE.Vector2).set(ph * (SUMMIT + 5) - 1, run);
    this.edgeU.value.set(l.edge * dim, clamp01(l.fire * 0.8 + 0.6 * l.snowGlow), 0, 0);
    this.hullU.value = 1.7 * (1 - 0.55 * l.white);

    // the floor
    const scroll = mod(journey(f) * PACE, 2 * GATE_GAP);
    const ringK = comesOn(ph) * (1 - ph) * (1 - ph) * Math.max(lvl, 0.3) * mix(1, 0.25, clamp01(l.grid * 1.6)) * (1 - 0.8 * l.lamps);
    this.floorU.uGrid.value.set(l.grid * dim, scroll, 0.10 * pump * l.grid, l.gridFire);
    this.floorU.uWater.value.set(l.ripple, l.tremble * dim, l.ice, mix(1, 0.35, clamp01(l.grid * 2)));
    this.floorU.uWave.value.set(SHORE_Z + Math.pow(ph, 0.8) * (4 - SHORE_Z), run, 1 + ph * 46, ringK);
    this.floorU.uMolten.value = l.molten;
    (w.uRound.value as THREE.Vector2).set(l.round, l.round * ramp(c[1], 46, 78));

    // the logo: on the shore where the view has it, over the summit when it has risen
    const risen = Math.max(l.logoAt, wait);
    const roams = this.shot === 'round' || this.offRound;
    const place = logoPlace(risen, Math.max(l.logoW, 38 * wait), bang.land), x = c[7] * (1 - risen);
    if (roams) place.y += 13 * ramp(c[1], 46, 78); // from high above the crater is seen under it
    const bob = 0.12 * Math.sin(t * 0.5) * (1 + 4 * risen);
    const deep = l.sunk * (1 - risen) * (0.2 * place.w + 2); // (its own height and a little: nothing of it shows, also not its light)
    this.logo.position.set(x + qx * 0.1, place.y + bob + 0.012 * place.w * pump * risen - deep, place.z);
    this.logo.scale.setScalar(place.w / LOGO_WIDTH * (1 + 0.012 * pump));
    const off = Math.sqrt((c[0] - x) * (c[0] - x) + (c[2] - place.z) * (c[2] - place.z));
    const side = Math.atan2(c[0] - x, c[2] - place.z);
    const stand = roams ? logoTurn(side, Math.atan2(Math.max(0, c[1] - place.y), off)) : { lean: 0, turn: 0.85 * side };
    this.logo.rotation.set(-stand.lean, stand.turn + 0.05 * Math.sin(t * 0.21) * risen, 0, 'YXZ');
    const face = this.faceU.value.set(0, 0, 1).applyEuler(this.logo.rotation);
    face.lerp(AHEAD, roams ? 1 - ramp(Math.acos(Math.min(1, face.z)), 0.62, 0.85) : 1).normalize();
    this.floorU.uRingAt.value.set(x, SHORE_Z + 4, Math.floor(a.beatPos) % 4096, l.petals * (1 - clamp01(l.rise * 2)));
    this.bodyU.value.set(clamp01(l.logoHeat + 0.8 * bang.flash), l.frost, l.logoLight * dim, mix(1, 0.3, risen));
    this.auraU.value.set(l.logoLight * dim * (0.75 - 0.42 * risen + 0.5 * bang.flash), 0.55 + 0.25 * l.fire + 0.35 * l.tremble * (1 - risen), clamp01(l.fire * 0.9 + l.logoHeat), ramp(1 - risen, 0, 0.5));
    this.smotherU.value.set(l.smother, l.lifted, this.ashRise * 2 % 1);
    this.smother.visible = l.smother > 0.03;

    // the clouds: they drift, and bob on the bar
    for (const q of this.pills) {
      const h = q.home, span = 150, px = mod(h[0] + t * 0.55 * (0.7 + h[4] * 0.6) + span / 2, span) - span / 2;
      q.mesh.position.set(px, h[1] + 0.35 * Math.sin(Math.PI * 2 * (a.barPhase + h[4])) * lvl, h[2]);
      q.mesh.scale.setScalar(h[3]);
      q.u.value.x = l.pills * ramp(span / 2 - Math.abs(px), 2, 16);
    }

    // the eruption
    this.beams[0].beam.value.set((bang.pillar + 0.75 * surge) * (1 + 0.10 * pump), bang.width + 0.9 * surge, bang.ring * 0.8, bang.ringLight);
    this.beams[1].beam.value.set((Math.max(0, bang.pillar - 0.1) + 0.6 * surge) * 0.55 * more, bang.width * 0.5, 0, 0);
    this.ashU.value.set(l.ash, this.ashRise, 0.45 + 0.5 * Math.sin(t * 0.021 + this.seed), ramp(l.ash, 0.2, 0.8));
    // The throws: a beat's stones are worked out from its number, and a cue or a new chapter begins the bars' count anew. So they
    // have a count of their own, which goes on; it keeps to the music's beat, and takes its number where the picture changes
    this.thrown += beats;
    const apart = count - this.thrown, whole = Math.round(apart);
    this.thrown = elsewhere ? count : this.thrown + Math.max(-0.5 * beats, Math.min(0.5 * beats, apart - whole));
    if (elsewhere) this.high = mod(32 * Math.floor(count / 32), 64); // every eighth bar's goes higher
    else if (mod(Math.floor(count), 32) === 0) this.high = mod(Math.floor(count) - whole, 64);
    this.throwU.value.set(mod(this.thrown, 64), spb, 0.85 + 0.5 * bang.flash + 0.2 * more, l.throwN * (0.4 + 0.6 * lvl));
    this.throwB.value.set(this.sinceHit, 0.28 * more, this.ventY, this.high);

    // the great stones: one on its way in every second bar (after a second drop one in every bar), into the lake on a bar's first beat.
    // The bars say when one is thrown; from then on it has its own count: whatever the music does (a cue, a loop, the peak's
    // end), it flies on to where it was going and lands. Only another picture (elsewhere) has the stones the bars give it
    const burns = drop || s.chapter === 'peak';
    this.great.forEach((q, i) => {
      const n = count + APART - FLIGHT - 2 + i * APART / 2, due = mod(n, APART), p = q.to.value;
      const thrown = (age: number): void => {
        const k = q.k = Math.floor(n / APART) * 2 + i, to = stoneTo(this.shot === 'round' ? ringOf(s.beatsIn + FLIGHT - 1) : c, k);
        q.age = age; q.on = 0; p.set(to.x, to.y, to.z, to.w);
      };
      if (elsewhere || (hit && q.age >= APART)) { if (burns && due - this.sinceHit < 1.2) thrown(due); else q.age = APART; }
      else if (q.age < APART) {
        q.age += beats;
        const off = mod(due - q.age + APART / 2, APART) - APART / 2; // (the music's own small corrections, gently)
        if (Math.abs(off) < 0.75) q.age += Math.max(-0.5 * beats, Math.min(0.5 * beats, off));
      }
      if (q.age >= APART) { q.age = APART; if (burns && due < 0.5) thrown(0); }
      // one thrown under a high camera (stoneTo) comes down with it, and falls to the lake when the peak is over: the word comes down then too
      p.y = burns ? Math.min(p.y, Math.max(0, c[1] - 11)) : p.y * Math.exp(-beats / 0.8);
      q.on = q.age < APART ? Math.max(q.on, ramp(l.fire, 0.5, 0.8) * (i ? more : 1)) : 0;
      const age = q.age, u = age / FLIGHT, down = Math.min(u, 1), on = q.on, left = on * (1 - ramp(age, APART - 1.5, APART)), size = 1.0 + 0.55 * hash2(q.k, 25);
      const x = p.x * u, y = SUMMIT + (p.y - SUMMIT) * u + p.w * 4 * u * (1 - u), z = CENTRE_Z + (p.z - CENTRE_Z) * u;
      q.mesh.visible = on > 0.01 && u < 1.12;
      q.mesh.position.set(x, y, z);
      q.mesh.scale.setScalar(size * Math.min(1, on * 1.5) * ramp(u, 0, 0.12));
      q.mesh.rotation.set(age * (0.9 + 0.8 * hash2(q.k, 26)), 6 * hash2(q.k, 27) + age * 0.5, age * (0.5 + 0.9 * hash2(q.k, 28)));
      q.hot.value = 1.15 - 0.5 * u;
      q.fly.value.set(u, FLIGHT * spb, left, size);
      // its light on the lake; once it is down, the wave it made, which stays where it went in, as the fountain does
      q.lit.set(p.x * down, CENTRE_Z + (p.z - CENTRE_Z) * down, u < 1 ? Math.max(0, y) : -(age - FLIGHT) * spb, left * ramp(u, 0.3, 0.8));
    });

    // in the air
    const cp = this.camera.position;
    this.boxC.value.set(cp.x + (c[3] - c[0]) * 0.18, cp.y + 8, cp.z - 19);
    const [petal, flake, spark] = this.fields;
    petal.field.value.set(l.petals, this.fell, this.wind, 0.19);
    flake.field.value.set(l.flakes, this.fell, this.wind, 0.085);
    flake.kind.value.z = l.snowing;
    spark.field.value.set(l.sparks, mod(this.fell * 2, 224), this.wind, 0.06);
    spark.kind.value.w = Math.max(-1, Math.min(1, sink));
    this.lampU.value.set(l.lamps, l.rise, t * 0.28, dim);
    this.outU.value = this.cross.x;

    // the cranes cross in 48 beats of every 64, one time from the left, the next from the right, and are lost in the distance
    const trip = Math.floor(a.beatPos / 64), way = mod(a.beatPos, 64) / 48;
    this.craneU.value.set(way < 1 ? l.cranes * ramp(way, 0, 0.06) * (1 - ramp(way, 0.8, 1)) : 0, clamp01(way), mod(trip, 2) ? -1 : 1, mod(a.beatPos, 64));
    // the branch hangs before the lens, swaying, and is drawn aside when it goes
    this.branch.quaternion.copy(this.camera.quaternion);
    this.look.value.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const bough = l.branch * (1 - ramp(this.cross.x, 0.12, 0.6)); // it grows on the shore: out on the lake it is behind us
    this.branch.position.set(0.05 * Math.sin(t * 0.5) + 2.1 * (1 - bough), 0.04 * Math.sin(t * 0.37 + 1) + 1.4 * (1 - bough), -5).applyQuaternion(this.camera.quaternion).add(cp);
    this.branch.scale.setScalar(Math.tan(fov * Math.PI / 360) / Math.tan(20 * Math.PI / 180));
    this.branchK.value = clamp01(bough * 1.5);

    // the road's gates rise out of the water at the far shore and come down the floor in a straight line: over us, and
    // round the logo, which stands straight ahead in every view of the groove. With the groove they come and go where they
    // are, on their way: one that is seen keeps its lane, any other takes that of the view we are in; none comes up after it
    for (let i = 0; i < this.gates.length; i++) {
      const g = this.gates[i], run1 = mod(scroll + i * GATE_GAP, 2 * GATE_GAP), z = SHORE_Z - 6 + run1;
      if (fresh || cut || !g.visible || g.userData.run - run1 > GATE_GAP) { // (the shove on the beat can take it a step back)
        g.userData.x = SHOTS.groove[mod(Math.floor(Math.floor(f.variant || 0) / 2) + this.seed, SHOTS.groove.length)][0];
        g.userData.on = s.chapter === 'groove' ? 1 : 0;
      }
      g.userData.run = run1;
      g.position.set(g.userData.x, -20 * (1 - ramp(z, SHORE_Z - 6, SHORE_Z + 9)), z);
      this.gateU[i].value.w = g.userData.on * ramp(l.gates, 0.08, 0.92);
      g.visible = this.gateU[i].value.w > 0;
    }
    this.torii.position.y = -8 * (1 - l.torii);
    this.torii.visible = l.torii > 0.001;
    this.toriiU.value.set(0.22 + 0.5 * l.grid, 0, 0.9, 1);
    this.pagodaU.value.set(0.10 + 0.4 * l.neon, 0.35 + 0.65 * l.stars, 1, 1 - ramp(c[1], 46, 70)); // from high above nobody would know it
    this.fresh = false;
  }
}
