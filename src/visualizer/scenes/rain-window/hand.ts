// The hand that somebody laid on the misted glass under the word: a right hand, seen from the room, so its thumb is on the left.
//
// What of a hand touches a window is not its outline: the pads of the fingertips, whole and clear; less of the joints below them,
// each off the next by its crease; under every finger the round pad of the knuckle; the outer edge, the heel, and the ball of the thumb, the
// largest piece. The hollow of the palm never touches and stays misted, with a ragged border. It is all laid out here in
// centimetres on the upright hand (the wrist's crease is y = 0, the middle finger ends at 17.4), then turned and put on the glass.

import * as THREE from 'three';
import { c01, hash, lerp } from './contract';

/** Where on the glass the middle of the hand is, how far it is turned (to the left, as a right arm reaches up), and a centimetre of it there. */
const AT = [0.40, -1.05], TURN = 0.20, CM = 0.1, MIDDLE = [-0.9, 8.7];
/** The picture of it: its middle on the glass and half its size; pixels to a glass unit; how far off the skin the distance still counts (cm). */
export const HAND = [0.33, -1.01, 1.06, 1.22];
const FINE = 200, REACH = 3;

/** A piece of skin that touches: from, to (cm), half its width at both, how firmly it is pressed (0..1), when its warmth has come through (0..1), how its lines run (0 rings, 1 along it, 2 bent across the palm). */
interface Pad { x: number; y: number; ux: number; uy: number; long: number; r0: number; r1: number; firm: number; when: number; skin: number }
const PADS: Pad[] = [];
function pad(x: number, y: number, x1: number, y1: number, r0: number, r1: number, firm: number, when: number, skin = 2): void {
  const long = Math.hypot(x1 - x, y1 - y);
  PADS.push({ x, y, ux: (x1 - x) / long, uy: (y1 - y) / long, long, r0, r1, firm, when, skin });
}
/** A finger: where it leaves the palm, how far it leans (to the right), its three joints' lengths, half its width; how firmly each lies, the tip first; when. */
function finger(x: number, y: number, lean: number, long: number[], half: number, firm: number[], when: number): void {
  const s = Math.sin(lean), c = Math.cos(lean), one = long[0], two = one + long[1], end = two + long[2];
  const on = function (from: number, to: number, r0: number, r1: number, f: number, w: number, skin: number): void { if (f > 0) pad(x + (from + r0) * s, y + (from + r0) * c, x + (to - r1) * s, y + (to - r1) * c, r0, r1, f, w, skin); };
  on(two + 0.10, end - 0.10, half * 0.72, half * 0.92, firm[0], when, 0);
  on(one + 0.12, two - 0.12, half * 0.62, half * 0.70, firm[1], when + 0.46, 1);
  on(0.62, one - 0.14, half * 0.50, half * 0.64, firm[2], when + 0.60, 1);
}
finger(-2.65, 9.30, -0.17, [2.35, 2.25, 2.35], 0.84, [1, 0.84, 0.56], 0.04);
finger(-0.80, 9.80, -0.03, [2.60, 2.55, 2.50], 0.86, [1, 0.70, 0.36], 0.0);
finger(1.10, 9.40, 0.10, [2.40, 2.40, 2.40], 0.81, [0.96, 0.48, 0.30], 0.07);
finger(2.80, 8.40, 0.30, [1.75, 1.75, 2.10], 0.70, [0.88, 0.72, 0], 0.12);
// the thumb lies on its side
pad(-5.45, 7.60, -6.15, 8.55, 0.72, 0.76, 0.92, 0.14, 0);
pad(-4.10, 6.10, -4.60, 6.72, 0.58, 0.50, 0.58, 0.62, 1);
// the pads under the fingers, run together into a band; the outer edge down to the heel
pad(-2.65, 7.50, -2.45, 7.80, 0.98, 0.90, 0.84, 0.34);
pad(-2.45, 7.60, -0.75, 8.00, 0.66, 0.70, 0.62, 0.46);
pad(-0.85, 7.95, -0.65, 8.10, 0.92, 0.84, 0.78, 0.38);
pad(-0.75, 7.95, 1.00, 7.75, 0.66, 0.72, 0.60, 0.48);
pad(0.90, 7.65, 1.15, 7.80, 0.92, 0.84, 0.76, 0.40);
pad(1.05, 7.65, 2.55, 6.90, 0.74, 0.84, 0.68, 0.44);
pad(2.50, 6.90, 2.75, 5.00, 0.98, 1.08, 0.80, 0.34);
pad(2.75, 5.00, 2.30, 2.75, 1.08, 1.40, 0.92, 0.20);
pad(2.30, 2.75, 1.70, 1.95, 1.40, 1.16, 1.0, 0.08);
pad(1.70, 1.95, 0.20, 1.85, 1.02, 0.66, 0.74, 0.28);
// the ball of the thumb, and what lies beside it, off it by the long crease that goes round it
pad(-1.55, 2.25, -2.45, 4.10, 1.36, 1.52, 1.0, 0.10);
pad(-2.45, 4.10, -3.20, 5.20, 1.46, 0.98, 0.72, 0.36);
pad(0.05, 2.70, 0.42, 4.00, 0.44, 0.30, 0.42, 0.58);

/** The palm's two creases and the one round the thumb's ball (cm): thin lines the skin leaves out. */
const CREASES = [[[4.0, 5.95], [2.9, 5.95], [1.9, 6.40], [0.7, 7.00]], [[4.1, 3.95], [3.0, 4.25], [1.7, 4.80]], [[-1.0, 5.6], [-0.75, 4.4], [-0.40, 3.0], [-0.20, 1.0]]];

const ANY = Float32Array.from({ length: 4096 }, function (_, i) { return hash(i * 1.7 + 0.3) * 2 - 1; });
/** Smooth noise over the hand, -1 to 1. */
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), n = i * 57 + j * 131, a = ANY[n & 4095], b = ANY[(n + 57) & 4095], c = ANY[(n + 131) & 4095], d = ANY[(n + 188) & 4095];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const SKIN = [0, 0, 0, 0];
/** The skin at a place of the upright hand (cm): how far its edge is (under 0 in it), when it has come through (0..1), how clear it leaves the glass (0..1), and how far along we are across its lines (cm). */
export function skinAt(x: number, y: number): number[] {
  let least = REACH;
  for (const p of PADS) {
    const vx = x - p.x, vy = y - p.y, t = Math.max(0, Math.min(p.long, vx * p.ux + vy * p.uy)), qx = vx - p.ux * t, qy = vy - p.uy * t, d = Math.sqrt(qx * qx + qy * qy) - Math.max(p.r0, p.r1);
    if (d < least) least = d;
  }
  SKIN[0] = least; SKIN[1] = 1; SKIN[2] = SKIN[3] = 0;
  if (least > 0.8) return SKIN;
  // no edge of it is a drawn line: it gives here and there, the more the lighter it lies, and most of all round the hollow
  const wx = x + 0.09 * noise(x * 0.9 + 3, y * 0.9) + 0.045 * noise(x * 3.1, y * 3.1 + 7), wy = y + 0.09 * noise(x * 0.9 + 40, y * 0.9 + 9) + 0.045 * noise(x * 3.1 + 20, y * 3.1);
  const hollow = Math.exp(-(Math.pow(x - 0.1, 2) + Math.pow((y - 5.2) * 0.85, 2)) / 5.5), rough = 0.50 * noise(x * 1.6 + 11, y * 1.6 + 5) + 0.32 * noise(x * 3.9, y * 3.9 + 31) + 0.24 * noise(x * 8.3 + 9, y * 8.3);
  let sum = 0, when = 0, firm = 0, soft = 0, best = REACH, on = PADS[0];
  for (const p of PADS) {
    const vx = wx - p.x, vy = wy - p.y, t = Math.max(0, Math.min(p.long, vx * p.ux + vy * p.uy)), qx = vx - p.ux * t, qy = vy - p.uy * t, r = lerp(p.r0, p.r1, t / p.long);
    const d = Math.sqrt(qx * qx + qy * qy) - r + (1 - p.firm) * (0.14 + 0.45 * rough);
    if (d > 1.4) continue;
    const w = Math.exp(-d * 5);
    sum += w; when += w * (p.when + 0.30 * (1 - c01(-d / r))); firm += w * p.firm;
    if (p.skin === 2) soft += w * w;
    if (d < best) { best = d; on = p; }
  }
  if (!sum) return SKIN;
  when /= sum; firm /= sum;
  let crease = 9;
  if (on.skin === 2) {
    best = -Math.log(soft) / 10 + 0.42 * hollow * (0.55 + rough);                    // (in the palm one piece runs into the next)
    for (const c of CREASES) for (let i = 1; i < c.length; i++) {
      const a = c[i - 1], ex = c[i][0] - a[0], ey = c[i][1] - a[1], u = x + 0.12 * noise(x * 1.3, y * 1.3 + 70) - a[0], v = y + 0.12 * noise(x * 1.3 + 90, y * 1.3) - a[1], t = c01((u * ex + v * ey) / (ex * ex + ey * ey));
      crease = Math.min(crease, Math.hypot(u - ex * t, v - ey * t));
    }
    best = Math.max(best, 0.065 + 0.05 * rough - crease);
  }
  // a net of wrinkles, finest on the thumb's ball: skin that folds touches less
  const net = Math.min(Math.abs(noise(x * 0.75 + 0.5 * y, y * 2.1 - 0.7 * x)), Math.abs(noise(x * 1.7 - 0.6 * y + 30, y * 0.8 + 0.6 * x + 12))), fold = on.skin === 2 ? (1 - c01(net / 0.10)) * 0.55 : 0;
  // across the lines of the skin: rings round a fingertip's middle, along the joints, bent across the palm
  const mx = x - on.x - 0.45 * on.long * on.ux, my = y - on.y - 0.45 * on.long * on.uy, s = mx * on.ux + my * on.uy, c = mx * on.uy - my * on.ux;
  SKIN[0] = best;
  SKIN[1] = c01(when + 0.06 * noise(x * 1.9 + 60, y * 1.9));
  SKIN[2] = c01((0.50 + 0.50 * firm) * (0.70 + 0.30 * c01(-best / 0.25)) * (1 - fold) - 0.10 * (1 - firm) * (1 + noise(x * 1.4 + 17, y * 1.4)));
  SKIN[3] = on.skin === 0 ? Math.hypot(c * 1.25, s < 0 ? s * 0.45 : s * 0.9) : on.skin === 1 ? c + 0.05 * noise(s * 2, 5) : 0.75 * x + 0.66 * y + 0.35 * noise(x * 0.45, y * 0.45 + 50);
  return SKIN;
}

const COS = Math.cos(TURN), SIN = Math.sin(TURN);
/** A place of the upright hand (cm) on the glass, and back. */
function onGlass(x: number, y: number): number[] { const u = (x - MIDDLE[0]) * CM, v = (y - MIDDLE[1]) * CM; return [AT[0] + u * COS - v * SIN, AT[1] + u * SIN + v * COS]; }
function onHand(gx: number, gy: number): number[] { const u = (gx - AT[0]) / CM, v = (gy - AT[1]) / CM; return [MIDDLE[0] + u * COS + v * SIN, MIDDLE[1] - u * SIN + v * COS]; }

let made: THREE.DataTexture | null = null;
/** skinAt() over HAND, for the shaders: red in glass units. */
export function handTexture(): THREE.DataTexture {
  if (made) return made;
  const w = Math.round(2 * HAND[2] * FINE), h = Math.round(2 * HAND[3] * FINE), data = new Uint16Array(w * h * 4), half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = onHand(HAND[0] + ((i + 0.5) / w * 2 - 1) * HAND[2], HAND[1] + ((j + 0.5) / h * 2 - 1) * HAND[3]), s = skinAt(p[0], p[1]), o = (j * w + i) * 4;
    data[o] = half(s[0] * CM); data[o + 1] = half(s[1]); data[o + 2] = half(s[2]); data[o + 3] = half(s[3]);
  }
  made = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  made.minFilter = made.magFilter = THREE.LinearFilter;
  made.needsUpdate = true;
  return made;
}

/** From where to where the hand reaches on the glass, with its fingers. */
export const HAND_WIDE = [-0.30, 0.95];
/** Where its water gathers and lets go, on the glass: the lowest places of the heel, first and most often, then of a fingertip and the thumb. */
export const HAND_LEDGES: number[][] = [[2.0, 1.9], [-1.6, 2.2], [-3.0, 14.6], [1.7, 1.9], [-5.5, 7.6], [-1.3, 2.2]].map(function (p) {
  const g = onGlass(p[0], p[1]);
  for (let i = 0; i < 300; i++) { const q = onHand(g[0], g[1]); if (skinAt(q[0], q[1])[0] > 0) break; g[1] -= 0.01; }
  return g;
});
