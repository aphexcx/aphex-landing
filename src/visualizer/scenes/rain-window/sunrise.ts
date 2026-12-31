// THE SUNRISE of Rain Window's second round: when the sun comes, how high it is, and what the clear air makes of its light.
//
// While she sings the sky over the hills lightens, ever so slowly; the sun is under them. Where she ends and the synth begins again
// THE SUN BREACHES THE RIDGE (BREACH). It climbs through all of the build, and at the second drop it stands free. (What it shines
// on is in rain-window.ts, lookFor and colours; the sky itself in sky.ts, morning().)
//
// The colours are no palette's: they are worked out, as the air makes them. Sunlight goes through a round air of three kinds:
// what scatters blue the most (so that a low sun is red), haze that lies near the ground, and ozone high up, which takes the
// yellow and leaves the hour before sunrise its blue; and, thin and very high, a veil of dust: it still has the sun when all below
// lies in the earth's shade, and gives the sky its purple. Light that is scattered again and again fills in the rest (after
// Hillaire 2020). It is done once for the page, for every height of the sun; the GPU has it as a table.

import * as THREE from 'three';
import { Story } from '../../story';
import { ease } from '../kit';
import { c01, lerp } from './contract';
import { lastWay, PHOTO_AT } from './way';

// ---------------------------------------------------------------------------
// When, and how high

/**
 * WHERE THE SUN BREACHES THE RIDGE: so many beats after the first beat of the second round's build (under 0: before it, still in the
 * breakdown). On playlist number 9 that build begins on beat 436 of the track, with the bass and the synth's phrase, as the voice ends:
 * for a breach on beat n of the track this is n - 436. On another track it is as far through its breakdown, or its build, as on that one.
 */
export const BREACH = 0;
/** That moment on the reveal's way (revealFor: 0 to 1 the breakdown, 1 to 2 its build). (Number 9's have 80 and 64 beats.) */
export function breachAt(beats = BREACH): number { return Math.max(0.5, Math.min(1.8, 1 + (beats < 0 ? beats / 80 : beats / 64))); }

/** The notch in the far ridge over which it comes (the plane one unit ahead), how high the ridge is there, and how large the sun is: larger than it is, as one remembers it. */
export const NOTCH = 0.078, RIDGE = 0.035, DISC = 0.024;
/** How high its middle stands: with 1 its upper edge is about to show, with 2 it stands as by day. */
const LOW = -0.13, SHOWS = RIDGE - DISC - 0.0004, HIGH = 0.255;
export function sunHigh(rise: number): number { return rise < 1 ? lerp(LOW, SHOWS, c01(rise)) : lerp(SHOWS, HIGH, c01(rise - 1)); }
/** So far has it come as the second drop hits: its lower edge leaves the ridge with that drop. */
export const BY_THE_DROP = 0.196;
/** And where that drop leaves it: from here on the camera in the peak goes by it (camera.ts looks at it past the word). */
const AFTER_IT = 1.422;
/** How much of its disc stands over the ridge, 0 to 1. */
export function discOut(rise: number): number { const x = c01((sunHigh(rise) + DISC - RIDGE) / (2 * DISC)); return x * x * (3 - 2 * x); }

/**
 * How high the sun is: 0 deep under the hills, 1 as its edge breaches the ridge, 2 where it stands by day. It climbs behind them through the
 * breakdown after the first drop, breaches the ridge at its moment, and goes on climbing, as slowly, through the build; THE SECOND DROP has
 * all of it. It rises on through the peak. Where no second drop comes it rises by itself, once the photograph has been found (`r`: revealFor).
 * ONCE IT HAS RISEN IT NEVER GOES DOWN AGAIN, whatever chapter comes next (`risen`: how high it was): only where the decks take the story back.
 */
export function riseFor(s: Readonly<Story>, r: number, risen = 0, breach = breachAt()): number {
  if (s.chapter === 'intro' || s.drops < 1) return 0;
  if (s.drops > 2) return 2;
  if (s.drops === 1) return Math.max(risen, r < breach ? r / breach : s.chapter === 'peak' || s.chapter === 'outro' ? 1 + 0.8 * ease((r - breach) / Math.max(0.1, 1.4 - breach)) : 1 + BY_THE_DROP * climbs(c01((r - breach) / (2 - breach))));
  const up = 1 + BY_THE_DROP + 0.06 * (1 - Math.exp(-s.beatsIn / 0.8)) + (AFTER_IT - 1.06 - BY_THE_DROP) * c01(s.beatsIn / 16);
  return Math.max(risen, s.chapter === 'drop' ? up : s.chapter === 'peak' ? AFTER_IT + (2 - AFTER_IT) * ease(lastWay(s) / 0.9) : 2);
}
/** Its way through the build: a first thin rim of it is there at once, over some two of 64 beats; then slowly on, all the way. */
function climbs(x: number): number { return 0.05 * ease(x / 0.04) + 0.95 * x; }
/** How far it has come free of the ridge: 0 at the breach, 1 as its lower edge leaves the ridge, which is the second drop. */
export function freeAt(rise: number): number { return c01((rise - 1) / BY_THE_DROP); }
/**
 * THE BLOOM: how much of the white hot sun is in the lens, 0 to 1. It is no flash on the breach: it begins as a spark, as the synth does, and
 * grows with what is over the ridge, by the same share of itself with every beat, for that is what an eye sees as even; the drop has all of it.
 */
export function bloomAt(rise: number): number { return 0.1 * Math.pow(10, freeAt(rise)); }
/** How many beats all of the reveal's way would take, as fast as this chapter goes along it. `from`: how far that was as the chapter began. */
function whole(s: Readonly<Story>, from: number): number {
  const len = s.beatsLeft === null ? 0 : s.beatsIn + s.beatsLeft;
  return s.chapter === 'breakdown' ? len || 40 : s.chapter === 'build' ? (len || 32) / Math.max(0.2, 2 - from) : s.chapter === 'peak' ? (len ? 0.75 * len : 72) / 1.4 : 32;
}
/** Beats since the breach (under 0: until it). */
export function sinceBreach(s: Readonly<Story>, r: number, from = 1, breach = breachAt()): number { return s.drops > 1 ? 99 : (r - breach) * whole(s, from); }
/** So many beats before it the photograph begins to catch the light: as the sun is about to peek. Never before it lies in the picture (PHOTO_AT; by ear that comes a little late). */
export function catches(s: Readonly<Story>, from = 1, breach = breachAt()): number { return Math.max(0.5, Math.min(7, 0.55 * (breach - PHOTO_AT) * whole(s, from) - (s.source === 'decks' ? 0 : 3))); }

/** Between the places of a list, straight on. */
function read(list: number[][], x: number): number {
  let i = 0;
  while (i < list.length - 2 && x > list[i + 1][0]) i++;
  return lerp(list[i][1], list[i + 1][1], c01((x - list[i][0]) / (list[i + 1][0] - list[i][0])));
}
/** Where the sun really would be for such a sky (degrees over the horizon): it breaches the ridge under a sky that still has all its red; and how bright all of it is to an eye that has got used to the dark. */
export function degreesAt(rise: number): number { return read([[0, -9.5], [0.5, -6.8], [0.75, -5.3], [1, -3.5], [1.10, -1.7], [1 + BY_THE_DROP, 0.0], [1.26, 0.7], [1.38, 1.7], [1.7, 5], [2, 14]], rise); }
export function brightAt(rise: number): number { return read([[0, 0.040], [0.3, 0.062], [0.6, 0.094], [0.85, 0.122], [1, 0.148], [1.10, 0.168], [1 + BY_THE_DROP, 0.178], [1.38, 0.185], [1.7, 0.24], [2, 0.34]], rise); }
/** How much more an eye that is used to the dark sees of what lies in it: on a projector the meadow and the room would drown before the sun is there. */
export function eyesAt(rise: number): number { return read([[0, 2.9], [0.4, 3.0], [0.75, 3.4], [1, 3.0], [1.05, 1.9], [1 + BY_THE_DROP, 1.1], [1.38, 1]], rise); }

// ---------------------------------------------------------------------------
// The air

type V3 = [number, number, number];
const GROUND = 6360, TOP = 6460;                           // km
/** What a kilometre of it takes out of red, green and blue at the ground: scattered by the air itself; by haze (and swallowed by it); swallowed by ozone; scattered by the high dust. */
const AIR: V3 = [0.005802, 0.013558, 0.0331], HAZE = 0.0045, SOOT = 0.0011, OZONE: V3 = [0.0021, 0.0021, 0.0001], DUST = 0.0006;
/** How much there is of each so high up: the air, the haze, the ozone, the dust. */
function thick(h: number, o: number[]): void { o[0] = Math.exp(-h / 8); o[1] = Math.exp(-h / 1.2); o[2] = Math.max(0, 1 - Math.abs(h - 25) / 15); o[3] = Math.max(0, 1 - Math.abs(h - 19) / 6); }
const D = [0, 0, 0, 0];

/** How much of the sun's light comes so high up from outside, by the sine of the sun's height there: a table, finest where the light grazes the ground. */
const TM = 128, TH = 48;
let sunTable: Float32Array | null = null;
function horizon(h: number): number { const q = GROUND / (GROUND + h); return -Math.sqrt(Math.max(0, 1 - q * q)); }
function sunlight(): Float32Array {
  const t = new Float32Array(TM * TH * 3);
  for (let j = 0; j < TH; j++) {
    const h = 100 * Math.pow(j / (TH - 1), 2), r = GROUND + h + 0.001, low = horizon(h);
    for (let i = 0; i < TM; i++) {
      const mu = low + (1 - low) * Math.pow(i / (TM - 1), 3), far = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + TOP * TOP)), od = [0, 0, 0], N = 48;
      for (let k = 0; k < N; k++) {
        const a = Math.pow(k / N, 1.5) * far, b = Math.pow((k + 1) / N, 1.5) * far, x = (a + b) / 2;
        thick(Math.max(0, Math.sqrt(r * r + x * x + 2 * r * mu * x) - GROUND), D);
        for (let c = 0; c < 3; c++) od[c] += (b - a) * (AIR[c] * D[0] + (HAZE + SOOT) * D[1] + OZONE[c] * D[2] + DUST * D[3]);
      }
      for (let c = 0; c < 3; c++) t[(j * TM + i) * 3 + c] = Math.exp(-od[c]);
    }
  }
  return t;
}
/** Into `o`: the sunlight so high up (km), with the sun's height there as a sine. In the earth's shade there is none; the sun is half a degree wide. */
function sunAt(h: number, mu: number, o: number[]): void {
  const t = sunTable!, low = horizon(h);
  if (mu < low - 0.006) { o[0] = o[1] = o[2] = 0; return; }
  const u = Math.pow(c01((mu - low) / (1 - low)), 1 / 3) * (TM - 1), v = Math.sqrt(c01(h / 100)) * (TH - 1), i = Math.min(TM - 2, Math.floor(u)), j = Math.min(TH - 2, Math.floor(v)), a = u - i, b = v - j, edge = c01((mu - low + 0.006) / 0.012);
  for (let c = 0; c < 3; c++) {
    const p = (j * TM + i) * 3 + c, q = p + TM * 3;
    o[c] = edge * ((t[p] * (1 - a) + t[p + 3] * a) * (1 - b) + (t[q] * (1 - a) + t[q + 3] * a) * b);
  }
}
/** The light that has been scattered more than once: from everywhere the same, by the height and the sun's. */
const MM = 32, MH = 10;
let moreTable: Float32Array | null = null;
function moreAt(h: number, mu: number, o: number[]): void {
  const t = moreTable!, u = c01((mu + 0.35) / 0.85) * (MM - 1), v = Math.sqrt(c01(h / 60)) * (MH - 1), i = Math.min(MM - 2, Math.floor(u)), j = Math.min(MH - 2, Math.floor(v)), a = u - i, b = v - j;
  for (let c = 0; c < 3; c++) { const p = (j * MM + i) * 3 + c, q = p + MM * 3; o[c] = (t[p] * (1 - a) + t[p + 3] * a) * (1 - b) + (t[q] * (1 - a) + t[q + 3] * a) * b; }
}
const S = [0, 0, 0], M = [0, 0, 0];
/** Along a way from height h that goes up as `up` (a sine), with the sun at `sun` (a sine) and `c` the cosine between them: light into `out`; into `again` what an even light all round would become. */
function along(h: number, up: number, sun: number, c: number, side: number, N: number, more: boolean, out: number[], again: number[] | null): void {
  const r = GROUND + h, down = r * r * (up * up - 1) + GROUND * GROUND, hits = up < 0 && down >= 0;
  const far = hits ? -r * up - Math.sqrt(down) : -r * up + Math.sqrt(Math.max(0, r * r * (up * up - 1) + TOP * TOP));
  const ray = 3 / (16 * Math.PI) * (1 + c * c), hg = function (g: number): number { return (1 - g * g) / (4 * Math.PI * Math.pow(Math.max(1e-4, 1 + g * g - 2 * g * c), 1.5)); }, haze = 0.75 * hg(0.76) + 0.25 * hg(0.2), dust = hg(0.72);
  const T = [1, 1, 1];
  out[0] = out[1] = out[2] = 0; if (again) again[0] = again[1] = again[2] = 0;
  for (let k = 0; k < N; k++) {
    const a = Math.pow(k / N, 2) * far, b = Math.pow((k + 1) / N, 2) * far, x = (a + b) / 2, R = Math.sqrt(r * r + x * x + 2 * r * up * x), hh = Math.max(0, R - GROUND);
    thick(hh, D);
    const d0 = D[0], d1 = D[1], d2 = D[2], d3 = D[3], mu = (r * sun + x * side) / R;
    sunAt(hh, mu, S); if (more) moreAt(hh, mu, M);
    for (let i = 0; i < 3; i++) {
      const air = AIR[i] * d0, hz = HAZE * d1, du = DUST * d3, all = air + hz + SOOT * d1 + OZONE[i] * d2 + du, step = Math.exp(-all * (b - a)), of = T[i] * (all > 1e-9 ? (1 - step) / all : b - a);
      out[i] += of * (S[i] * (air * ray + hz * haze + du * dust) + (more ? M[i] * (air + hz + du) : 0));
      if (again) again[i] += of * (air + hz + du);
      T[i] *= step;
    }
  }
  if (hits && !more) { sunAt(0, sun, S); for (let i = 0; i < 3; i++) out[i] += T[i] * S[i] * Math.max(0, sun) * 0.12 / Math.PI; }
}
function moreThanOnce(): Float32Array {
  const t = new Float32Array(MM * MH * 3), L = [0, 0, 0], F = [0, 0, 0], DIRS = 40;
  for (let j = 0; j < MH; j++) for (let i = 0; i < MM; i++) {
    const h = 60 * Math.pow(j / (MH - 1), 2) + 0.01, sun = -0.35 + 0.85 * i / (MM - 1), flat = Math.sqrt(1 - sun * sun), l = [0, 0, 0], f = [0, 0, 0];
    for (let k = 0; k < DIRS; k++) {
      const up = 1 - 2 * (k + 0.5) / DIRS, a = k * 2.39996, side = sun * up + flat * Math.sqrt(1 - up * up) * Math.cos(a);
      along(h, up, sun, side, side, 14, false, L, F);
      for (let c = 0; c < 3; c++) { l[c] += L[c] / DIRS; f[c] += F[c] / DIRS; }
    }
    for (let c = 0; c < 3; c++) t[(j * MM + i) * 3 + c] = l[c] / Math.max(0.05, 1 - f[c]);
  }
  return t;
}

// ---------------------------------------------------------------------------
// The table for the GPU

/** Its sides: how far round from the sun (0 to 180 degrees, finer near it), how high (0 to 90 degrees, finer near the horizon), and the sun's height in degrees. */
const AZ = 24, EL = 48, SUNS = 40;
export const FROM = -13, TO = 16;
/** Where the sun's height is on that side of the table: finest round the horizon. */
export function momentOf(degrees: number): number { return c01((degrees - FROM) / (TO - FROM)); }
export interface Morning {
  /** The clear sky (red, green, blue), each moment as bright as the others: over the mean light of what we see of it. */
  sky: Float32Array;
  /** And that mean light, by the moment. */
  mean: Float32Array;
}
let made: Morning | null = null;
function lum(c: ArrayLike<number>, i = 0): number { return 0.3 * c[i] + 0.55 * c[i + 1] + 0.15 * c[i + 2]; }
export function morning(): Morning {
  if (made) return made;
  sunTable = sunlight(); moreTable = moreThanOnce();
  const sky = new Float32Array(AZ * EL * SUNS * 3), mean = new Float32Array(SUNS), L = [0, 0, 0];
  for (let k = 0; k < SUNS; k++) {
    const deg = lerp(FROM, TO, k / (SUNS - 1)) * Math.PI / 180, sun = Math.sin(deg), flat = Math.cos(deg);
    let sum = 0, n = 0;
    for (let j = 0; j < EL; j++) {
      const el = Math.PI / 2 * Math.pow(j / (EL - 1), 2), up = Math.sin(el), out = Math.cos(el);
      for (let i = 0; i < AZ; i++) {
        const c = up * sun + out * flat * Math.cos(Math.PI * Math.pow(i / (AZ - 1), 1.5)), p = ((k * EL + j) * AZ + i) * 3;
        along(0.4, Math.max(up, 0.001), sun, c, c, 32, true, L, null);
        sky[p] = L[0]; sky[p + 1] = L[1]; sky[p + 2] = L[2];
        if (j > 4 && j < 30 && i < 9) { sum += Math.log(Math.max(1e-9, lum(L))); n++; }
      }
    }
    mean[k] = Math.exp(sum / n);
    for (let p = k * EL * AZ * 3; p < (k + 1) * EL * AZ * 3; p++) sky[p] /= mean[k];
  }
  return made = { sky, mean };
}
/** The clear sky in one direction: degrees round from the sun, degrees up, the sun's height in degrees. Into `o`. (The GPU's own reading of the table, once more.) */
export function skyAt(round: number, up: number, deg: number, o: number[]): number[] {
  const t = morning().sky, x = [Math.pow(c01(Math.abs(round) / 180), 1 / 1.5) * (AZ - 1), Math.sqrt(c01(up / 90)) * (EL - 1), momentOf(deg) * (SUNS - 1)], n = [AZ, EL, SUNS], i = x.map(function (v, k) { return Math.min(n[k] - 2, Math.floor(v)); }), f = x.map(function (v, k) { return v - i[k]; });
  o[0] = o[1] = o[2] = 0;
  for (let q = 0; q < 8; q++) {
    const a = q & 1, b = (q >> 1) & 1, c = q >> 2, w = (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (c ? f[2] : 1 - f[2]), p = (((i[2] + c) * EL + i[1] + b) * AZ + i[0] + a) * 3;
    for (let k = 0; k < 3; k++) o[k] += w * t[p + k];
  }
  return o;
}
/** The sun's own light where it is so many degrees high and we `h` km up: over the sky's mean light at the moment `deg`. Into `o`. */
export function sunC(high: number, h: number, deg: number, o: number[]): number[] {
  const m = morning().mean, x = momentOf(deg) * (SUNS - 1), i = Math.min(SUNS - 2, Math.floor(x));
  sunAt(h, Math.sin(high * Math.PI / 180), o);
  const mean = Math.exp(lerp(Math.log(m[i]), Math.log(m[i + 1]), x - i));
  for (let k = 0; k < 3; k++) o[k] /= mean;
  return o;
}

let skyTexture: THREE.Data3DTexture | null = null, fireTexture: THREE.DataTexture | null = null;
export function morningSky(): THREE.Data3DTexture {
  if (skyTexture) return skyTexture;
  const m = morning().sky, H = THREE.DataUtils.toHalfFloat, d = new Uint16Array(AZ * EL * SUNS * 4);
  for (let i = 0; i < AZ * EL * SUNS; i++) { for (let k = 0; k < 3; k++) d[4 * i + k] = H(Math.min(6e4, m[3 * i + k])); d[4 * i + 3] = H(1); }
  const t = skyTexture = new THREE.Data3DTexture(d, AZ, EL, SUNS);
  t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
/** What of the sun gets to a cloud nine kilometres up, by its height there (across: -5 to 11 degrees), as it is: not over any mean. */
export const FIRE_FROM = -5, FIRE_TO = 11;
export function fireOnClouds(): THREE.DataTexture {
  if (fireTexture) return fireTexture;
  morning();
  const N = 128, H = THREE.DataUtils.toHalfFloat, d = new Uint16Array(N * 4), o = [0, 0, 0];
  for (let i = 0; i < N; i++) { sunAt(9, Math.sin(lerp(FIRE_FROM, FIRE_TO, i / (N - 1)) * Math.PI / 180), o); for (let k = 0; k < 3; k++) d[4 * i + k] = H(o[k]); d[4 * i + 3] = H(1); }
  const t = fireTexture = new THREE.DataTexture(d, N, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** How the eye takes it: a hair less green (no lemon in it), its light and dark drawn together, its colour a little fuller. The same as eyed() on the GPU. */
export const PRINT: V3 = [1.06, 0.90, 1.02], DRAWN = 0.72, FULLER = 1.28;
export function eyed(o: number[], bright: number): number[] {
  for (let k = 0; k < 3; k++) o[k] *= PRINT[k];
  const l = Math.max(1e-4, lum(o)), s = bright * Math.pow(l, DRAWN - 1);
  for (let k = 0; k < 3; k++) o[k] = Math.max(0, l + (o[k] - l) * FULLER) * s;
  return o;
}
/** What the hour gives everything it shines on: the high sky, the light low over the hills, the sun itself (as bright as 1), the land. */
export function hourAt(rise: number): { zenith: number[]; haze: number[]; sun: number[]; land: number[] } {
  const deg = degreesAt(rise), bright = brightAt(rise), zenith = eyed(skyAt(100, 32, deg, [0, 0, 0]), bright * lerp(0.75, 0.42, c01((rise - 0.35) / 0.85))), haze = [0, 0, 0], o = [0, 0, 0];
  // (the light on things is the whole sky's, and most of that is blue: the shadows are cool, before a horizon that burns; and an eye that is used to the dark sees into them)
  for (const [round, up, much] of [[15, 5, 0.16], [60, 9, 0.30], [110, 14, 0.54]]) { eyed(skyAt(round, up, deg, o), bright * lerp(2.0, 0.95, c01((rise - 0.35) / 0.8))); for (let k = 0; k < 3; k++) haze[k] += o[k] * much; }
  const sun = sunC(Math.max(1.7, Math.min(14, deg + 4.2)), 0.4, 5, [0, 0, 0]), l = lum(sun);
  for (let k = 0; k < 3; k++) sun[k] = lerp(1, sun[k] / l, 0.68);
  const land = [0.30, 0.52, 0.20].map(function (g, k) { return g * (haze[k] + 0.6 * zenith[k]); }), dim = bright * 0.42 / Math.max(1e-4, lum(land));
  for (let k = 0; k < 3; k++) land[k] *= dim;
  return { zenith, haze, sun, land };
}
/** The sky's mean light at that moment, as the table was made with it: what a light that is not in the table is weighed by. */
export function meanAt(rise: number): number {
  const m = morning().mean, x = momentOf(degreesAt(rise)) * (SUNS - 1), i = Math.min(SUNS - 2, Math.floor(x));
  return Math.exp(lerp(Math.log(m[i]), Math.log(m[i + 1]), x - i));
}
/** The table and its reading, for the GPU. */
export const MORNING = /* glsl */ `
uniform highp sampler3D uAirAt;   // the clear sky, by the way round from the sun, the height, the moment
uniform sampler2D uEmbers;        // what of the sun gets to the clouds, by its height there
const vec3 SIDES = vec3(${AZ}.0, ${EL}.0, ${SUNS}.0);
/** The clear sky, so far round from the sun and so high up (radians): over its own mean light. */
vec3 clearSky(float round_, float up) {
  vec3 t = vec3(pow(clamp(round_ / 3.14159265, 0.0, 1.0), 0.6666667), sqrt(clamp(up / 1.57079633, 0.0, 1.0)), uMorn.y);
  return texture(uAirAt, (t * (SIDES - 1.0) + 0.5) / SIDES).rgb;
}
/** The sunlight on a cloud where the sun stands so high (degrees). */
vec3 fireAt(float high) { return texture(uEmbers, vec2(clamp((high - (${FIRE_FROM.toFixed(1)})) / ${(FIRE_TO - FIRE_FROM).toFixed(1)}, 0.004, 0.996), 0.5)).rgb * uMorn2.x; }
vec3 eyed(vec3 c) { c *= vec3(${PRINT.join(', ')}); float l = max(lum(c), 1e-4); return max(mix(vec3(l), c, ${FULLER}), 0.0) * uMorn.z * pow(l, ${(DRAWN - 1).toFixed(2)}); }
`;
