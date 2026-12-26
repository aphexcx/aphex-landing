// Shaderlamp: grown from 'Shaderlamp' by lherm, shadertoy.com/view/MdjyRm
// (a straight port at first, on Afik's word of 2026-11-28). The folding tunnel is lherm's: distort(), the torus,
// the trap colouring and the odd but lovely reflection term (a second trace from the camera along the reflected
// ray) are his. Around it stands a story, a light inside something alive: the solid Aphex logo is the lamp, and the
// tunnel is a body. Its walls swell with the bass, a tree of veins runs under its skin and carries the light, and
// the tube opens: wider than its own ring, the torus closes over its hole and is one great room, like the inside of
// a heart. Every chapter is a pose of that one body (poseOf): the tube's width, how soft its folds are, where the
// eye and the lamp are, and which light is on. Any pose follows any other: what jumps in the target runs out
// smoothly (the springs in update()). And it has a valve, as a heart has: three leaves that close over the lamp from
// time to time, so that it is only the light in their seams, and open on it again.

import * as THREE from 'three';
import { Frame, Moves, OwnStory, ShaderScene } from '../scene';
import { Chapter, Story } from '../story';
import { ShaderlampHint } from './shaderlamp-hint';
import { ease, journey, mod } from './kit';

/** One full lap of the torus, in beats of the plain groove (a power of two, so the travel wrap is seamless). */
const LAP_BEATS = 32;
/** The original's time runs at iTime * 0.25; distort() repeats every 1.0 of it. */
const FLOW_PER_BEAT = 0.125;
/** The slow light under the skin and everything that floats go round once in this many beats. */
const DRIFT_BEATS = 64;

// ---- its own exit and entrance: the lamp goes out, the lamp strikes ----
// The lamp's reach is measured in shares of the walls the camera sees, nearest the lamp first: their distances from
// the logo's bar of light are spread about as a logistic in ln(distance), its median and spread per pose (Pose.mid,
// Pose.spread), so the dark takes the picture at an even pace. The reach's front runs from beyond every wall (share
// 1) to inside every wall (share 0), its soft edge outside both.
/** How long one wall takes to go dark or light, in beats (at the move's fastest): the soft edge is that share of
 *  the move, at least a fifth, so a short move (a drop's one beat, a return squeezed into its 4) never pops. */
const RAMP_BEATS = 0.3;
/** The rim of light at the reach's edge (at its strongest, mid-move), its width a share of the soft edge's. */
const RIM = 0.9, RIM_DROP = 1.0, RIM_W = 0.35;
/** The lamp's own glow at the end of its exit: the logo is the last light, dimmed but readable. */
const EMBER = 0.4;
/** On a drop the camera is hurled forward round the torus: this many beats of travel, made up within the beat. */
const LUNGE = 1.5;

function clamp01(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x; }
function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
function step(a: number, b: number, x: number): number { return ease((x - a) / (b - a)); }

// ---------------- the veins ----------------
/** The vein map: once round the torus across, once round the tube up. */
const VEIN_W = 2048, VEIN_H = 1024;
/** How far from a vein's edge the map still knows the distance to it, and the longest way out along a branch. */
const VEIN_R = 0.04, VEIN_E = 3;

/**
 * A tree of veins on the tube's skin, that repeats both ways round. Five arteries wind along the tube; branches leave
 * them, thinner at every fork, and stop where they meet another vein, as real ones do. Per texel: the distance to
 * the nearest vein's edge (0.5 on the edge, more inside), how far out along its branch that vein is here (the light
 * runs along the branches by it), how strong it is, and the skin's own grain.
 */
export function growVeins(): Uint8Array {
  let seed = 20261;
  const rnd = function (): number { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const LX = Math.PI * 2, LY = 4.4;
  const OW = 640, OH = 448;
  const taken = new Int32Array(OW * OH);
  const cell = function (x: number, y: number): number {
    return Math.min(OW - 1, Math.floor(mod(x, LX) / LX * OW)) + OW * Math.min(OH - 1, Math.floor(mod(y, LY) / LY * OH));
  };
  const segs: number[][] = [];
  const tips: Array<{ x: number; y: number; dir: number; len: number; r: number; e: number; gen: number; from: number }> = [];
  let id = 0;
  const fork = function (x: number, y: number, dir: number, r: number, e: number, gen: number, from: number, side: number): void {
    if (gen > 4 || r < 0.0024) return;
    const len = [0, 1.05, 0.5, 0.26, 0.13][gen] * (0.55 + 0.9 * rnd());
    tips.push({ x: x, y: y, dir: dir + side * (0.55 + 0.6 * rnd()), len: len, r: r * (0.5 + 0.2 * rnd()), e: e, gen: gen, from: from });
  };
  for (let k = 0; k < 5; k++) {
    const y0 = (k + 0.3 * rnd()) / 5 * LY, p1 = rnd() * 6.28, p2 = rnd() * 6.28, h1 = 1 + Math.floor(rnd() * 3), h2 = 4 + Math.floor(rnd() * 4);
    const at = function (x: number): number { return y0 + 0.26 * Math.sin(x * h1 + p1) + 0.07 * Math.sin(x * h2 + p2); };
    const wide = function (x: number): number { return 0.022 + 0.007 * Math.sin(x * 3 + p2); };
    const n = 260, me = ++id;
    let next = rnd() * 0.2, side = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const x = i / n * LX, x1 = (i + 1) / n * LX;
      segs.push([x, at(x), x1, at(x1), wide(x), wide(x1), 0, 0, 1]);
      taken[cell(x, at(x))] = me;
      if (x > next) {
        next = x + 0.1 + 0.2 * rnd(); side = -side;
        fork(x, at(x), Math.atan2(at(x1) - at(x), x1 - x), wide(x), 0, 1, me, side);
      }
    }
  }
  for (let q = 0; q < tips.length; q++) { // the tips grow longer as branches fork: the thick ones first
    const t = tips[q], ds = 0.022, n = Math.max(2, Math.round(t.len / ds)), me = ++id;
    let x = t.x, y = t.y, dir = t.dir, bend = 0, side = rnd() < 0.5 ? 1 : -1, next = n * 0.16;
    const tone = 0.45 + 0.55 * rnd();
    for (let i = 0; i < n; i++) {
      bend = bend * 0.8 + (rnd() - 0.5) * 0.24;
      dir += bend - side * 0.004;
      const x1 = x + Math.cos(dir) * ds, y1 = y + Math.sin(dir) * ds;
      const r0 = t.r * (1 - 0.7 * i / n), r1 = t.r * (1 - 0.7 * (i + 1) / n);
      segs.push([x, y, x1, y1, r0, r1, t.e + 0.6 * i * ds, t.e + 0.6 * (i + 1) * ds, tone]);
      const c = cell(x1, y1), o = taken[c];
      if (i > 3 && o !== 0 && o !== me) break; // it meets another vein and ends there
      if (i > 1) taken[c] = me;
      x = x1; y = y1;
      if (i > next) { next = i + n * (0.12 + 0.14 * rnd()); side = -side; fork(x, y, dir, r1, t.e + 0.6 * i * ds, t.gen + 1, me, side); }
    }
  }
  const W = VEIN_W, H = VEIN_H, dx = LX / W, dy = LY / H;
  const near = new Float32Array(W * H).fill(VEIN_R), out = new Uint8Array(W * H * 4);
  for (const [x0, y0, x1, y1, r0, r1, e0, e1, tone] of segs) {
    // only as far out as the map knows distances (a thread's glow is narrower than an artery's)
    const R = Math.max(r0, r1) + VEIN_R, RR = R * R, vx = x1 - x0, vy = y1 - y0, iv = 1 / Math.max(vx * vx + vy * vy, 1e-12);
    const ax = Math.floor((Math.min(x0, x1) - R) / dx), bx = Math.ceil((Math.max(x0, x1) + R) / dx);
    const ay = Math.floor((Math.min(y0, y1) - R) / dy), by = Math.ceil((Math.max(y0, y1) + R) / dy);
    for (let j = ay; j <= by; j++) {
      const py = (j + 0.5) * dy - y0, row = (j & (H - 1)) * W;
      for (let i = ax; i <= bx; i++) {
        const px = (i + 0.5) * dx - x0;
        let k = (px * vx + py * vy) * iv; k = k < 0 ? 0 : k > 1 ? 1 : k;
        const qx = px - vx * k, qy = py - vy * k, dd = qx * qx + qy * qy;
        if (dd > RR) continue;
        const d = Math.sqrt(dd) - r0 - (r1 - r0) * k, at = row + (i & (W - 1));
        if (d < near[at]) {
          near[at] = d;
          out[at * 4 + 1] = Math.min(255, (e0 + (e1 - e0) * k) / VEIN_E * 255);
          out[at * 4 + 2] = tone * 255;
        }
      }
    }
  }
  // the skin's grain: two octaves of noise on a lattice that repeats (their weights along a texel's row are the same everywhere)
  const lat = new Float32Array(256 * 128);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const grain = new Float32Array(W * H);
  for (const [cellSize, share] of [[8, 0.6], [4, 0.4]]) {
    for (let j = 0; j < H; j++) {
      const yi = Math.floor(j / cellSize), v = ease(j / cellSize - yi), r0 = 256 * (yi & 127), r1 = 256 * ((yi + 1) & 127);
      let a = 0, b = lat[r0] + (lat[r1] - lat[r0]) * v;
      for (let i = 0; i < W; i++) {
        const xi = Math.floor(i / cellSize), in0 = i - xi * cellSize;
        if (in0 === 0) { a = b; const n = (xi + 1) & 255; b = lat[r0 + n] + (lat[r1 + n] - lat[r0 + n]) * v; }
        grain[j * W + i] += share * (a + (b - a) * in0 / cellSize);
      }
    }
  }
  for (let at = 0; at < W * H; at++) {
    out[at * 4] = 255 * (0.5 - near[at] / (2 * VEIN_R)) + 0.5;     // (never under 0: near starts at VEIN_R)
    out[at * 4 + 3] = 255 * grain[at];
  }
  return out;
}

let veins: THREE.DataTexture | null = null;
/** The vein map as a texture, drawn once (it takes about an eighth of a second). */
function veinTexture(): THREE.DataTexture {
  if (veins) return veins;
  const t = veins = new THREE.DataTexture(growVeins(), VEIN_W, VEIN_H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ---------------- the poses ----------------
/** Everything a chapter decides, as plain numbers: any two poses can be mixed. */
interface Pose {
  // the eye and the lamp, in the torus's own cylinder: radius, height, and how far round the lamp is ahead of the eye
  camR: number; camH: number; lampA: number; lampR: number; lampH: number;
  roll: number; focal: number;
  size: number;   // the logo's width, in widths of the picture
  sway: number;   // how freely the lamp hangs: its turning, and its wandering off the middle
  // the body
  tube: number;   // the tube's radius (the torus's ring is 1: wider than that and it is one room)
  soft: number;   // 0: lherm's hard folds; 1: soft flesh
  amp: number;    // how deep his folds are
  fold: number;   // how deep the soft ones are
  clear: number;  // the tissue keeps this far from the line between the eye and the lamp
  swell: number;  // the swelling that runs down the tube from the lamp on each beat
  wave: number;   // the great swallow on every phrase line (in a build, on every bar)
  beatIn: number; // how far the walls pull in on a heartbeat
  shut: number;   // how far the valve between the eye and the lamp has closed (1: of the lamp only the light in its seams)
  // the light
  skin: number;   // his own light on the tunnel
  lamp: number;   // the lamp's
  fall: number;   // how fast the lamp's light falls off
  vein: number;   // the veins, at rest
  out: number;    // the light a kick sends out along them
  race: number;   // the light that races in along them, towards the lamp
  slow: number;   // the slow light under the skin
  fill: number;   // how high it stands: it fills the room from the floor (3: all of it)
  awake: number;  // how far from the lamp the body is awake (dark and colourless beyond)
  drain: number;  // how much of the colour is gone beyond that
  haze: number;
  carry: number;  // how fast a kick's light fades on its way
  bloom: number; split: number; // how much of the page's bloom and colour split it takes
  dust: number;
  cells: number;  // the cells that float in the tube
  deep: number;   // how deep under the skin the veins lie: 0 on it, 1 far under
  cords: number;  // the strings of the heart, across the room
  sides: number;  // the vessels that leave the tube
  route: number;  // colour routing: 0 = hot B / cold C, 1 = swapped
  hot: number;    // the veins' colour: 0 the palette's second, 1 its first: the drop turns it, for good
  pace: number;   // the travel, in the groove's
  mid: number;    // the walls it sees: the median of ln(their distance from the lamp), for its own exit and entrance
  spread: number; // and their spread (a logistic's scale, in ln)
}
type Key = keyof Pose;
const REST: Pose = {
  camR: 1.15, camH: 0, lampA: 0.75, lampR: 0.95, lampH: 0, roll: 0, focal: 1, size: 0.3, sway: 1,
  tube: 0.72, soft: 0.25, amp: 0.1, fold: 0.1, clear: 0.12, swell: 0.07, wave: 0.12, beatIn: 0, shut: 0,
  skin: 0.42, lamp: 1.1, fall: 6, vein: 0.05, out: 0.8, race: 0, slow: 0.12, fill: 3, awake: 1.25, drain: 0.25, haze: 0.35, carry: 0.9, bloom: 0.9, split: 0.4, dust: 1, cells: 0.25, deep: 0, cords: 0, sides: 1,
  route: 0, hot: 0, pace: 1, mid: -0.1, spread: 0.32,
};
const KEYS = Object.keys(REST) as Key[];
/** The keys that are light: they settle faster than what moves. */
const LIGHT: ReadonlySet<Key> = new Set<Key>(['skin', 'lamp', 'vein', 'out', 'race', 'slow', 'fill', 'awake', 'drain', 'haze', 'carry', 'bloom', 'split', 'dust']);

/**
 * The eye at radius camR looks down the tube along the line that passes the torus's axis at `past`, and the lamp hangs
 * `ahead` on that line: so the depth of the tunnel lies behind the lamp, not the outer wall.
 */
function down(camR: number, past: number, ahead: number): Pick<Pose, 'camR' | 'lampA' | 'lampR'> {
  const along = past / camR, inward = Math.sqrt(1 - along * along);
  const x = camR - inward * ahead, y = along * ahead;
  return { camR: camR, lampA: Math.atan2(y, x), lampR: Math.hypot(x, y) };
}
/** The groove's views, one a phrase: the lamp leads down the winding tube, the eye follows. */
const GROOVE: Array<Partial<Pose>> = [
  { ...down(1.38, 0.66, 0.92), camH: 0.0, lampH: 0.0, roll: 0.0, mid: -0.29, spread: 0.33 },
  { ...down(1.24, 0.7, 0.8), camH: -0.3, lampH: 0.0, roll: -0.25, route: 1, mid: -0.29, spread: 0.29 },
  { ...down(1.46, 0.62, 1.15), camH: 0.1, lampH: 0.0, roll: 0.15, size: 0.26, mid: -0.2, spread: 0.28 },
  { camR: 1.4, camH: 0.05, lampA: 0.1, lampR: 0.72, lampH: 0.0, roll: 0.08, size: 0.34, route: 1, mid: 0.16, spread: 0.29 }, // lherm's framing: the hole's pillar behind the lamp
  { ...down(1.3, 0.72, 0.85), camH: 0.32, lampH: -0.06, roll: 0.35, mid: -0.29, spread: 0.28 },
  { ...down(1.34, 0.66, 0.85), camH: 0.0, lampH: 0.03, roll: 1.05, route: 1, lamp: 0.85, mid: -0.5, spread: 0.31 },
];
/** After the drop: closer, wider, faster. */
const PEAK: Array<Partial<Pose>> = [
  { ...down(1.36, 0.72, 0.72), camH: 0.0, lampH: 0.0, roll: 0.0, mid: -0.15, spread: 0.41 },
  { ...down(1.22, 0.76, 0.66), camH: -0.32, lampH: 0.02, roll: -0.45, route: 1, mid: -0.22, spread: 0.37 },
  { ...down(1.48, 0.68, 0.85), camH: 0.12, lampH: 0.0, roll: 0.25, mid: -0.16, spread: 0.37 },
  { ...down(1.24, 0.76, 0.66), camH: 0.3, lampH: -0.03, roll: 0.9, route: 1, mid: -0.33, spread: 0.34 },
];

/**
 * How far up a build is. With a drop that is known it is the build's own progress. The microphone knows no end: its drop
 * comes with the progress at about two thirds, so there the way up is climbed sooner, and its top can be held.
 */
function climb(s: Readonly<Story>): number { return clamp01(s.toDrop === null ? s.p * 1.45 : s.p); }

/**
 * The body's valve, where it plays: it draws shut over the lamp in the last eight beats before a phrase line and is open
 * again on it: from beat VALVE_AT of the chapter, every VALVE_EVERY beats.
 */
const VALVE_AT = 48, VALVE_EVERY = 48;
function gulp(b: number): number {
  const x = b < VALVE_AT - 9 ? 0 : mod(b - VALVE_AT + 9, VALVE_EVERY);   // 9: on the line
  return step(0.5, 4.5, x) * (1 - step(7.2, 9, x));
}

/**
 * Where the story stands, as a pose. In a chapter that can last (his breakdowns run for minutes) something one can see
 * goes with its progress, so that its end is a place its beginning was not. Pure: the same story and phrase always give the
 * same pose.
 */
export function poseOf(s: Readonly<Story>, phrase: number, o: Pose): Pose {
  Object.assign(o, REST);
  const p = clamp01(s.p), b = Math.max(0, s.beatsIn), more = Math.min(s.drops, 3);
  const k = Math.PI * 2;
  o.hot = more > 0 ? 1 : 0;
  switch (s.chapter) {
    case 'intro': { // far in, one small light; it lets us come nearer
      const q = ease(p);
      Object.assign(o, down(1.46, lerp(0.56, 0.64, q), lerp(2.1, 1.1, q))); o.camH = lerp(0.12, 0, q);
      o.size = lerp(0.085, 0.2, q); o.sway = 0.5;
      o.swell = 0.05; o.wave = 0.05; o.beatIn = 0.03;
      o.skin = lerp(0.05, 0.3, q); o.lamp = lerp(0.75, 1.05, q); o.vein = lerp(0.02, 0.05, q); o.out = lerp(0.35, 0.75, q); o.sides = 0.8;
      o.slow = 0.05; o.awake = lerp(0.6, 1.2, q); o.drain = 0.5; o.haze = lerp(0.8, 0.5, q); o.dust = 0.5; o.cells = 0.1; o.pace = lerp(0.5, 0.9, q); o.mid = lerp(0.41, -0.21, q); o.spread = lerp(0.14, 0.25, q);
      break;
    }
    case 'groove': // the body wakes: the light round the lamp reaches further and further into it
      o.awake = lerp(0.95, 1.75, p); o.vein = lerp(0.03, 0.12, p); o.out = lerp(0.65, 0.95, p); o.sides = lerp(0.6, 1.2, p); o.cells = lerp(0.14, 0.36, p);
      Object.assign(o, GROOVE[mod(phrase, GROOVE.length)]);
      o.shut = gulp(b);
      break;
    case 'breakdown': // the tube has opened into one great soft room; the lamp floats in the middle of it
      // we come in low, at the wall, the lamp small and far; we drift up and in to it, while the light under the skin
      // fills the room from its floor and the strings of the heart come into it
      o.camR = lerp(2.1, 1.4, p) + 0.1 * Math.sin(k * b / 48); o.camH = lerp(-0.75, 0.45, p) + 0.1 * Math.sin(k * b / 40);
      o.lampA = 0; o.lampR = 0; o.lampH = lerp(-0.3, 0.12, p) + 0.06 * Math.sin(k * b / 24); o.roll = 0.12 * Math.sin(k * b / 80); o.focal = 0.82; o.size = lerp(0.15, 0.25, p); o.sway = 2.2;
      o.tube = lerp(1.78, 1.58, p); o.soft = 1; o.fold = 0.24; o.swell = 0; o.wave = 0; o.beatIn = 0.05;
      o.skin = 0.12; o.lamp = lerp(1.6, 2, p); o.fall = 0.8; o.vein = 0.05 + 0.08 * more; o.out = 0; o.slow = lerp(0.6, 0.9, p) + 0.2 * more; o.fill = lerp(-1.0, 1.9, p);
      o.deep = lerp(0.95, 0.55, p) - 0.15 * more; o.cords = lerp(0.3, 1.15, p) + 0.25 * more; o.sides = 0; o.awake = 9; o.drain = 0;
      o.haze = 1.2; o.bloom = 1.1; o.dust = 0.7; o.cells = lerp(0.2, 0.4, p) + 0.12 * more; o.pace = 1 + 0.4 * more;
      o.route = more & 1; o.mid = 0.67; o.spread = 0.1;
      // before its middle a valve closes across the room, and the lamp is only the light in its seams; then it opens on it
      o.shut = step(0.34, 0.43, p) * (1 - step(0.54, 0.66, p));
      break;
    case 'build': { // a heartbeat, faster and faster; the walls pull in; light races through them to the lamp
      // (what tells the way up is kept for its end: seven tenths of the squeeze come in its second half)
      const p = climb(s), q = ease(p), late = p * p, close = Math.pow(p, 1.8), go = ease(p * 1.5), far = down(1.32, 0.72, 0.85);
      o.camR = lerp(1.4, far.camR, go); o.camH = lerp(0.45, 0, go); o.lampA = far.lampA * go; o.lampR = far.lampR * go; o.focal = lerp(0.82, 0.95, q);
      o.size = lerp(0.25, 0.27, q); o.sway = lerp(2, 0.3, q); o.roll = 0.25 * late;
      o.tube = lerp(1.5, 0.42, close); o.soft = lerp(1, 0.55, q); o.fold = lerp(0.24, 0.12, q); o.swell = 0; o.wave = 0.1 * q; o.beatIn = lerp(0.06, 0.13, late); o.clear = lerp(0.12, 0.16, q);
      o.skin = lerp(0.12, 0.2, q); o.lamp = lerp(1.9, 2.3, late); o.fall = lerp(0.8, 8, q); o.vein = lerp(0.05 + 0.08 * more, 0.02, q); o.out = 0; o.race = lerp(0.25, 1.7, late);
      o.deep = lerp(0.55 - 0.15 * more, 0, ease(p * 1.6)); o.cords = (1.15 + 0.25 * more) * (1 - ease((p - 0.25) * 2.2)); o.sides = q; o.slow = (0.9 + 0.2 * more) * (1 - q); o.awake = 9;
      o.haze = lerp(1.2, 0.6, q); o.cells = lerp(0.3, 0.55, q); o.pace = lerp(1, 3, late); o.route = more & 1; o.mid = lerp(0.55, -0.62, step(0.35, 0.95, p)); o.spread = 0.14;
      break;
    }
    case 'drop': { // the whole body lights up at once, and the lamp beats in the middle of it, giant
      const later = step(8, 16, b);
      o.camR = lerp(1.3, 1.45, later); o.camH = 0.06 * Math.sin(k * b / 16); o.lampA = 0; o.lampR = 0; o.roll = 0.1 * Math.sin(k * b / 32); o.focal = 1.55;
      o.size = lerp(0.8, 0.72, later); o.sway = 0.2; o.hot = 1;
      o.tube = 1.55 + 0.22 * Math.exp(-b * 0.9); o.soft = 0.75; o.fold = 0.2; o.swell = 0.16; o.wave = 0; o.beatIn = 0;
      o.skin = 0.16; o.lamp = 1.1; o.fall = 1.9; o.vein = 0.3; o.out = 2; o.carry = 0.16; o.slow = 0.25; o.bloom = 0.72; o.split = 0.22; o.deep = 0; o.sides = 0; o.awake = 9; o.drain = 0; o.haze = 0.1; o.dust = 1.2; o.cells = 0.35 + 0.15 * more; o.pace = 2.5;
      o.route = more & 1; o.mid = 0.6; o.spread = 0.16;
      break;
    }
    case 'peak': // fully awake: every kick sends light down a thousand veins, and we race along with it
      o.focal = 0.76; o.size = 0.4; o.sway = 0.7; o.hot = 1;
      Object.assign(o, PEAK[mod(phrase, PEAK.length)]);
      o.route = mod(o.route + more + 1, 2);
      o.shut = gulp(b);
      o.tube = 0.8; o.soft = 0.4; o.swell = 0.13; o.wave = 0.13;
      o.skin = 0.3; o.lamp = 0.9; o.fall = 5; o.vein = lerp(0.14, 0.3, p) + 0.05 * more; o.out = lerp(1.5, 1.9, p); o.carry = 0.32; o.slow = 0.2; o.bloom = 0.85; o.split = 0.3; o.awake = 9; o.drain = 0; o.haze = 0.2; o.dust = 1.3; o.cells = lerp(0.4, 0.7, p) + 0.12 * more; o.sides = lerp(0.8, 1.7, p); o.pace = lerp(2.1, 3.2, p) + 0.35 * more; // faster, and more and more ways lead off
      break;
    case 'outro': { // the colour drains back into the lamp; it glows and fades like slow breath
      const q = ease(p * 2.5), breath = 0.5 - 0.5 * Math.cos(k * b / 8); // (drained before its middle: then it only breathes, and the lamp goes ahead, further and further)
      Object.assign(o, down(1.46, lerp(0.62, 0.57, p), lerp(1.0, 1.95, p))); o.camH = 0.05 * Math.sin(k * b / 32); o.size = lerp(0.24, 0.15, p);
      o.tube = 0.72 + 0.04 * breath; o.soft = 0.5; o.swell = 0.04; o.wave = 0.04;
      o.skin = lerp(0.3, 0.12, q); o.lamp = 0.7 + 0.5 * breath; o.vein = 0.04; o.out = lerp(0.7, 0.4, q); o.slow = 0.1; o.awake = lerp(1.2, 0.5, q) + 0.22 * breath; o.drain = lerp(0.6, 1, q);
      o.haze = 0.3 + 0.2 * breath; o.dust = 0.6; o.cells = 0.15; o.pace = lerp(0.6, 0.35, q); o.mid = lerp(-0.25, 0.27, p); o.spread = lerp(0.31, 0.15, p);
      o.shut = step(0.6, 0.85, p) * (0.9 - 0.35 * breath);              // at last the valve closes over it, all but a spark of it, and gives a little on each breath
      break;
    }
  }
  return o;
}
/** How fast each chapter's pose is taken up, per beat (a spring's rate: it is there after about 5 of these). */
const SETTLE: Record<Chapter, number> = { intro: 1, groove: 1.1, breakdown: 0.6, build: 1.2, drop: 9, peak: 0.9, outro: 0.5 };

/** The side vessels: the cosine and sine of the way each leaves the tube, and its width. */
const VESSEL_TABLE = [0, 1, 2, 3, 4, 5, 6].map(function (i) {
  const th = 0.9 * Math.sin(i * 1.9 + 0.6) + 0.5;
  return 'vec3(' + [Math.cos(th), Math.sin(th), 0.17 + 0.05 * Math.sin(i * 2.7)].map(function (x) { return x.toFixed(5); }).join(', ') + ')';
}).join(', ');

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform sampler2D uVeins; // growVeins(): the distance to the nearest vein, the way out along it, its strength, grain
uniform vec3 uCamPos;
uniform mat3 uCamRot;     // camera to world: right, up, back
uniform float uFocal;
uniform float uFlow;      // the original's time, 0..1 (distort repeats every 1)
uniform float uDrift;     // the slow clock of what floats, 0..1
uniform float uBead;      // the light that leaves the lamp on every bar and runs out along the strings: its way, 0..1
uniform vec3 uLogoPos;
uniform mat3 uLogoRot;    // logo to world: right, up, out of its face
uniform float uLogoScale; // world units per logo unit (the logo spans x -1..1)
uniform vec4 uBody;       // the tube's radius, how soft, his folds' depth, the soft folds' depth
uniform vec3 uSwell;      // a swelling that runs down the tube: how high, how far from the lamp; and the clear way
uniform vec3 uWave;       // a great swallow that runs through the body: how far the walls close, how far from the eye it is, its light
uniform vec4 uValve;      // the valve between the eye and the lamp: how far from the eye, how wide open, how thick (0: none), how far it bulges to us
uniform vec4 uLight;      // his light, the lamp's power, its fall-off, the haze
uniform vec4 uVein;       // the veins: at rest, a kick's light, the racing light, the racing light's place 0..1
uniform vec4 uAwake;      // how far the body is awake, how much colour is gone beyond, the slow light, the lights of the drop
uniform vec4 uSmall;      // dust, cells, route, how deep under the skin the veins lie
uniform vec4 uMore;       // the strings of the heart, the vessels that leave the tube (0: none); how fast a kick's light fades on its way; how high the slow light stands
uniform float uHot;       // the veins' colour: 0 the palette's second, 1 its first
uniform float uKickE;     // kick, smoothed
uniform float uSweep;     // a light that swings across the logo and back every two bars
// Its own exit and entrance (the lamp goes out, the lamp strikes): uMove is 0 while it simply plays
uniform float uMove;
uniform float uReach;     // how far the lamp's light reaches, in shares of the walls seen (dark beyond)
uniform vec3 uEdge;       // the reach's soft edge (half width), its rim's sharpness, the rim's strength
uniform vec2 uShare;      // the walls seen: the median of ln(their distance from the lamp), and their spread
uniform float uEmber;     // the lamp's own glow (1 while it simply plays)

// ---------------- lherm's Shaderlamp (MdjyRm) ----------------
#define eps 0.005
#define far 14.

vec3 tri(in vec3 x) { return abs(x - floor(x) - .5); } // Triangle function.
float distort(vec3 p) {     // his tri + sin(tri); an angle under .5, so three terms of the sine are all of it
  vec3 t = tri(p + uFlow), s = t * t;
  return dot(t * (2. - s * (1. / 6. - s / 120.)), vec3(.666));
}
// ---------------- end of lherm's code (his torus and trap are in map() and trapAt()) ----------------

float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
float segment(vec3 p, vec3 a, vec3 b) {
  vec3 v = b - a, w = p - a;
  return length(w - v * clamp(dot(w, v) / max(dot(v, v), 1e-8), 0.0, 1.0));
}
// The folds of soft flesh: broad swellings, and cords of muscle that run over them
float folds(vec3 q) {
  vec3 a = q * 1.7 + vec3(0.0, uFlow * TAU, 0.0);
  float g = dot(sin(a), cos(a.zxy));
  vec3 b = q * 4.3 + g;
  float h = dot(sin(b), cos(b.yzx));
  return g * 0.45 + (1.0 - sqrt(h * h + 0.03)) * 0.4;
}
// The vessels that leave the tube: one in every seventh of the ring, each its own way out (its direction from the
// tube's middle, its width). Above 0 inside one
const float VESSELS = 7.0;
const vec3 VESSEL[7] = vec3[7](${VESSEL_TABLE});
float vessels(vec3 q) {
  float rho = length(q.xz), a = atan(q.z, q.x + 1e-6) * (VESSELS / TAU), id = floor(a), x = (a - id - 0.5) * (TAU / VESSELS);
  vec3 v = VESSEL[int(mod(id, VESSELS))];
  vec2 p = vec2(rho - 1.0, q.y);
  float out_ = dot(p, v.xy), off = p.y * v.x - p.x * v.y, z = rho * x * (1.0 - x * x / 6.0);
  return min(min(v.z * uMore.y - length(vec2(z, off)), out_), uBody.x + 1.3 - out_);
}
vec3 warped(vec3 q) { return q + distort(q * distort(q)) * uBody.z * (1.0 - uBody.y); }
// How far the walls are: above 0 in the open
float map(vec3 p) {
  vec3 q = p; q.z += .2;
  vec3 w = q;
  float d = uBody.x;
  if (uBody.y < 0.999) { w = warped(q); d += distort(w) * .05 * (1.0 - uBody.y); }
  if (uBody.y > 0.001) d -= folds(q) * uBody.w * uBody.y;
  float dl = (length(p - uLogoPos) - uSwell.y) * 3.0;
  d += uSwell.x * exp(-dl * dl);
  float dw = (length(p - uCamPos) - uWave.y) * 2.6;
  d -= uWave.x * exp(-dw * dw);
  d -= length(vec2(sqrt(dot(w.xz, w.xz) + 0.01) - 1.0, w.y));
  if (uMore.y > 0.01 && d < 0.6) d = smax(d, vessels(q), 0.34 * min(uMore.y, 1.0));
  // the tissue parts round the lamp, and round the eye's way to it (which widens to the logo's width)
  vec3 bar = uLogoRot[0] * uLogoScale * 0.8;
  float room = uLogoScale * 0.42 - segment(p, uLogoPos - bar, uLogoPos + bar);
  vec3 v = uLogoPos - uCamPos, r = p - uCamPos;
  float h = clamp(dot(r, v) / max(dot(v, v), 1e-8), 0.0, 1.0);
  r -= v * h;
  r -= uLogoRot[0] * dot(r, uLogoRot[0]) * (1.0 - uSwell.z / (uSwell.z + uLogoScale * h));
  return smax(d, max(uSwell.z - length(r), room), 0.26);
}
float trapAt(vec3 p) {
  vec3 q = p; q.z += .2;
  vec3 w = warped(q) * mix(1.0, 0.62, uBody.y);
  return dot(sin(w), 1. - abs(w)) * 1.2;
}
vec3 calcNormal(vec3 p, float e) {
  vec2 k = vec2(1.0, -1.0);
  vec3 g = k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e);
  return g / max(length(g), 1e-9);
}
// The valve: three leaves across the eye's way to the lamp, as in a heart. It is no part of map(): the eye's ray meets it once,
// and nothing else is traced through it. At q across that way: x: how far from the eye its front is, y: how thick it is (thin
// where two leaves meet: there the lamp shines through), z: how far in from its open edge (under 0: in the hole)
vec3 leaves(vec2 q) {
  q += 0.045 * sin(q.yx * 6.0 + vec2(uFlow * TAU, 1.0)) + 0.012 * sin(q.yx * 19.0 + 2.0);          // (soft: no edge of it is straight)
  float a = q.y, b = 0.866 * q.x - 0.5 * q.y, e = -0.866 * q.x - 0.5 * q.y, wide = max(uValve.y, 0.0), k = 0.05 + 0.9 * wide;
  float hi = max(a, max(b, e)), seam = (2.0 * hi + min(a, min(b, e))) * 0.577;                      // (how far from where it meets the next leaf)
  float in_ = smax(smax(a, b, k), e, k) - uValve.y;                                                 // (the hole is round when it is wide)
  float plump = 1.0 - exp(-seam * 9.0), thick = uValve.z * (0.25 + 0.75 * plump) * (0.3 + 0.7 * smoothstep(0.0, 0.16, in_));
  return vec3(uValve.x - uValve.w * plump - thick + 0.35 * wide * smoothstep(0.0, 0.6, hi), thick, in_);   // (they fold away from us as they open)
}
// Where the eye's ray meets it (far: nowhere), and which way it faces there
float valve(vec3 rd, out vec3 n, out vec3 l) {
  vec3 v = normalize(uLogoPos - uCamPos), across = rd - v * dot(rd, v);
  float c = dot(rd, v);
  n = -v; l = vec3(0.0, uValve.z, -1.0);
  if (c < 0.1) return far;
  vec2 q = vec2(dot(across, uLogoRot[0]), dot(across, uLogoRot[1]));
  // (its leaves lie near one plane: from there two steps are close enough to their front, and the same for every ray beside it)
  float t = leaves(q * uValve.x / c).x / c;
  l = leaves(q * t);
  t = l.x / c;
  if (l.z < 0.0) return far;
  vec2 h = vec2(0.006, 0.0);
  n = normalize(uLogoRot[0] * (leaves(q * t + h.xy).x - l.x) / h.x + uLogoRot[1] * (leaves(q * t + h.yx).x - l.x) / h.x - v);
  return t;
}
float trace(vec3 r, vec3 d, float start, float end, int steps) {
  float m, was = 0.0, t = start;
  for (int i = 0; i < steps; i++) {
    m = map(r + d * t);
    if (m < eps * (0.2 + 0.4 * t) || t > end) break;
    was = m;
    t += m * 0.93;
  }
  // the last two samples point at the wall itself: without it a wall seen at a slant shows a band for every step
  if (was > 0.0 && t < end) t += clamp(m * was * 0.93 / max(was - m, 1e-5), -0.05, 0.06);
  return t;
}

// His colours through the live palette: his red, green and blue become the palette's
// b, a and c (b and c swap on alternate looks). Deep colours stay deep, but never black.
vec3 lift(vec3 c, float m) { return c / max(max(c.r, max(c.g, c.b)), m); }
mat3 palM() {
  vec3 A = lift(uColA, 0.5), B = lift(uColB, 0.45), C = lift(uColC, 0.3);
  return mat3(mix(B, C, uSmall.z), A * 0.5, mix(C, B, uSmall.z));
}
vec3 objColor(float tr) { return vec3(tr / max(abs(1. - tr), 1e-4), tr * tr, 1. - tr); }   // his (divide guarded)

// ---------------- the solid logo: the lamp of Shaderlamp ----------------
// The logo's picture (x) and glow (y) at p in logo units, at the size it has on the screen; nothing outside its box
vec2 logoAt(vec2 p, float lod) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5), e = smoothstep(vec2(0.0), vec2(0.01, 0.05), min(uv, 1.0 - uv));
  return e.x * e.y > 0.0 ? textureLod(uLogo, uv, lod).rg * e.x * e.y : vec2(0.0);
}
const float LH = 0.08;   // half depth (logo units)
const float LB = 0.02;   // bevel
float sdLogo2(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(p - q);
}
float sdLogo3(vec3 q) {
  float d2 = sdLogo2(q.xy);
  vec2 w = vec2(d2 + LB, abs(q.z) - LH + LB);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - LB;
}
// The logo's normal from its 2D field, differenced over 1.5 texels (smooth on the diagonals)
vec3 logoNormal(vec3 q, float d2) {
  const float h = 0.006;
  vec2 g = vec2(sdLogo2(q.xy + vec2(h, 0.0)) - sdLogo2(q.xy - vec2(h, 0.0)),
                sdLogo2(q.xy + vec2(0.0, h)) - sdLogo2(q.xy - vec2(0.0, h)));
  g /= max(length(g), 1e-6);
  vec2 w = vec2(d2 + LB, abs(q.z) - LH + LB);
  float sz = q.z >= 0.0 ? 1.0 : -1.0;
  if (w.x > 0.0 && w.y > 0.0) return normalize(vec3(g * w.x, sz * w.y));
  return w.x > w.y ? vec3(g, 0.0) : vec3(0.0, 0.0, sz);
}
// March the logo inside its box (logo units). x: distance of the hit or of the closest
// approach, y: the miss distance (0 on a hit); x < 0 when the box is missed.
vec2 traceLogo(vec3 lo, vec3 ld) {
  vec3 bmax = vec3(1.03, 0.28, LH + 0.03);
  vec3 inv = 1.0 / mix(vec3(1e-6), ld, step(1e-6, abs(ld)));
  vec3 t0 = (-bmax - lo) * inv, t1 = (bmax - lo) * inv;
  vec3 tmn = min(t0, t1), tmx = max(t0, t1);
  float tn = max(max(tmn.x, tmn.y), tmn.z), tf = min(min(tmx.x, tmx.y), tmx.z);
  if (tf < max(tn, 0.0)) return vec2(-1.0, 1e3);
  float t = max(tn, 0.0), best = 1e3, bt = t;
  for (int i = 0; i < 56; i++) {
    float d = sdLogo3(lo + ld * t);
    if (d < best) { best = d; bt = t; }
    if (d < 0.0004) return vec2(t, 0.0);
    t += d;
    if (t > tf) break;
  }
  return vec2(bt, best);
}
// From p to the nearest point of the lamp: the logo is a bar of light along its own x axis
vec3 toLamp(vec3 p) {
  vec3 lr = uLogoRot[0];
  return uLogoPos + lr * clamp(dot(p - uLogoPos, lr), -uLogoScale, uLogoScale) - p;
}
// Its own exit and entrance: how far the lamp's light reaches. x: 1 inside the reach, 0 beyond it (the tunnel is
// dark there); y: the rim of light at its edge. A point's place is its share of the walls the camera sees that are
// nearer the lamp, so the dark goes at an even pace.
vec2 reach(vec3 p) {
  vec3 v = toLamp(p);
  float x = 1.0 / (1.0 + exp((uShare.x - 0.5 * log(max(dot(v, v), 1e-8))) / uShare.y)) - uReach;
  return vec2(1.0 - smoothstep(-uEdge.x, uEdge.x, x), exp(-x * x * uEdge.y));
}

// ---------------- the light in the veins ----------------
// s: how far the light has come from the lamp to this place, along the tube and then out along the branch.
// A kick's light leaves the lamp on the beat and runs out; the ones before it are still on their way.
const float STRIDE = 0.85;   // how far it runs in a beat
float kicked(float s, float tail) {
  float x = fract(uPhase - s / STRIDE);
  return (exp(-x * tail) + smoothstep(0.93, 1.0, x)) * exp(-s * uMore.z) * smoothstep(0.0, 0.12, s);
}
// The racing light runs the other way, in towards the lamp, and gathers there
float raced(float s, float tail) {
  float x = fract(s / 0.55 + uVein.w);
  return (exp(-x * tail) + smoothstep(0.9, 1.0, x)) * (0.35 + 0.9 * exp(-s * 0.9));
}
// The slow light under the skin: two broad fields that pass through each other
float slowed(vec3 q) {
  float a = sin(q.x * 1.6 + q.y * 1.1 + TAU * uDrift * 2.0) * sin(q.z * 1.4 - q.y * 0.9 + TAU * uDrift);
  float b = sin(q.y * 2.3 - q.x * 0.8 + TAU * uDrift * 3.0) * sin(q.z * 1.9 + q.x * 1.2 - TAU * uDrift * 2.0);
  float f = clamp(0.5 + 0.42 * a + 0.42 * b, 0.0, 1.3);
  return f * f * f * 1.35;
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Dust in the lamp's light: two motes in every cell of a world grid, found by walking the cells the ray crosses, so
// each mote stays put as the camera flies through.
vec3 dust(vec3 ro, vec3 rd, float tmax, vec3 lampC, float lampPow) {
  const float CS = 0.27;
  vec3 acc = vec3(0.0);
  vec3 p = ro / CS;
  vec3 cell = floor(p);
  vec3 st = step(0.0, rd) * 2.0 - 1.0;
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-4));
  vec3 tm = (cell + max(st, 0.0) - p) * st * inv;   // cell units
  float pixK = 2.0 / (uRes.y * uFocal);
  for (int i = 0; i < 9; i++) {
    vec3 h = hash33(cell);
    for (int k = 0; k < 2; k++) {
      vec3 w = (cell + 0.06 + 0.88 * h) * CS + 0.012 * sin(TAU * (h.yzx + uFlow)) - ro;   // a slow drift, periodic with the flow
      float al = dot(w, rd), dd2 = dot(w, w) - al * al, s = max(0.0042, al * pixK);
      if (al > 0.03 && al < tmax && dd2 < s * s) {
        vec3 m = ro + w;
        float dd = sqrt(max(dd2, 0.0));
        float rad = 0.0014 * (0.5 + h.y) + 0.0022 * (1.0 - smoothstep(0.05, 0.3, al));   // near motes blur into discs
        s = max(rad, al * pixK);
        float f = rad / s;
        float disc = (1.0 - smoothstep(s * 0.6, s, dd)) * f * f * mix(1.0, 0.45, 1.0 - smoothstep(0.05, 0.2, al));
        float lit = 0.12 + 1.6 / (1.0 + dot(m - uLogoPos, m - uLogoPos) * 10.0);
        if (uMove > 0.0) lit *= reach(m).x;                 // beyond the lamp's reach the dust is dark too
        float tw = 0.55 + 0.45 * sin(h.z * 60.0 + uTime * (2.0 + 6.0 * h.y));
        acc += mix(lampC, vec3(1.0), 0.4 * h.z) * disc * lit * tw * lampPow * (0.5 + 0.8 * uHigh);
      }
      h = fract(h.zxy * 7.31 + 0.37);
    }
    float tn = min(tm.x, min(tm.y, tm.z));
    if (tn * CS > tmax) break;
    vec3 sel = step(tm, vec3(tn));
    cell += sel * st;
    tm += sel * inv;
  }
  return acc;
}
// The cells that float in the tube: thin discs, hollow in the middle, turning slowly, lit by the lamp and lit through.
// Colour in rgb (already covered), what is left of the picture behind them in a.
vec4 cells(vec3 ro, vec3 rd, float tmax, vec3 lampC, vec3 body, float power) {
  const float CS = 0.46;
  vec4 acc = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 p = ro / CS;
  vec3 cell = floor(p);
  vec3 st = step(0.0, rd) * 2.0 - 1.0;
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-4));
  vec3 tm = (cell + max(st, 0.0) - p) * st * inv;
  float pixK = 2.0 / (uRes.y * uFocal);
  for (int i = 0; i < 11; i++) {
    float is = hash21(cell.xy + cell.z * vec2(17.31, 5.77));      // is there one here at all
    if (is < uSmall.y) {
      vec3 h = hash33(cell + 3.7);
      vec3 g = hash33(cell + 11.1);
      vec3 m = (cell + 0.25 + 0.5 * g) * CS + 0.05 * sin(TAU * (g.zxy + uDrift * 4.0));
      float R = 0.028 + 0.026 * h.y;
      vec3 w = m - ro;
      float al = dot(w, rd);
      if (al > 0.12 && al < tmax && dot(w, w) - al * al < R * R * 1.3) {
        vec3 ax = sin(TAU * (h.yzx + uDrift * vec3(5.0, 3.0, 4.0))) + vec3(0.02, 0.01, 0.0);
        ax /= max(length(ax), 1e-4);
        const float K = 2.6;                                  // its thickness is 1 / (1 + K) of its width
        vec3 o = -w, dd = rd + ax * dot(rd, ax) * K;
        o += ax * dot(o, ax) * K;
        float A = dot(dd, dd), B = dot(o, dd), near = sqrt(max(dot(o, o) - B * B / A, 0.0));   // the closest it comes, in the disc's own space
        float px = al * pixK * 2.5;
        float cov = (1.0 - smoothstep(R - px, R, near)) * smoothstep(0.12, 0.34, al) * (1.0 - smoothstep(2.8, 3.5, al));
        // (never over the letters: gone where its middle would stand before them)
        vec3 ml = (m - uCamPos) * uLogoRot, el = (uCamPos - uLogoPos) * uLogoRot;
        vec2 on = (el + ml * (ml.z < -1e-4 ? min(-el.z / ml.z, 40.0) : 40.0)).xy / uLogoScale;
        cov *= smoothstep(0.06, 0.3, length(max(abs(on) - vec2(1.0, 0.2), 0.0)));
        cov *= smoothstep(0.0, 0.07, uSmall.y - is);           // more or fewer of them: each fades in and out
        if (cov > 0.0) {
          float hit = (-B - sqrt(max(R * R - near * near, 0.0) * A)) / A;
          vec3 c = rd * hit - w;                              // from its middle to the hit
          float hgt = dot(c, ax);
          vec3 rim = c - ax * hgt;
          float rr = length(rim) / R;
          vec3 n = ax * hgt * (1.0 + K) * (1.0 + K) + rim * mix(-1.6, 1.0, smoothstep(0.25, 0.8, rr));
          n /= max(length(n), 1e-6);
          vec3 l = uLogoPos - m;
          float ld = length(l);
          l /= max(ld, 1e-4);
          float fall = 1.0 / (1.0 + ld * ld * uLight.z * 0.35);
          float dif = max(dot(n, l), 0.0), thru = pow(clamp(dot(rd, l), 0.0, 1.0), 3.0);
          float f = pow(clamp(1.0 - abs(dot(n, rd)), 0.0, 1.0), 2.0);
          cov *= mix(0.5, 1.0, max(f, smoothstep(0.3, 0.9, rr)));     // thin in the middle: one sees through
          vec3 c3 = body * (0.03 + 0.35 * dif * fall + 1.3 * thru * fall + 0.9 * f * fall) + lampC * pow(max(dot(reflect(rd, n), l), 0.0), 24.0) * fall * 0.7;
          if (uMove > 0.0) c3 *= reach(m).x;
          acc.rgb += acc.a * cov * c3 * power;
          acc.a *= 1.0 - cov;
        }
      }
    }
    float tn = min(tm.x, min(tm.y, tm.z));
    if (tn * CS > tmax || acc.a < 0.02) break;
    vec3 sel = step(tm, vec3(tn));
    cell += sel * st;
    tm += sel * inv;
  }
  return acc;
}

// The strings of the heart: from the two poles of the room out to its walls, one in every ninth of the ring, up
// and down by turns, each with its own sag: a parabola that stands in a plane through the axis. Where a ray comes
// nearest to it is worked out (from where it crosses that plane, twice along the string's tangent), so that a string
// has a smooth edge and a round body however thin it is. Colour in rgb, what is left of the picture behind in a.
const float STRINGS = 9.0, REACH = 3.2;
vec4 strings(vec3 ro, vec3 rd, float tmax, vec3 lampC, vec3 light, vec3 body, float power) {
  vec4 acc = vec4(0.0, 0.0, 0.0, 1.0);
  float front = 1e3, pixK = 2.0 / (uRes.y * uFocal);
  vec3 lampQ = uLogoPos + vec3(0.0, 0.0, 0.2);
  for (float k = 0.0; k < STRINGS; k++) {
    float h = sin(k * 2.399), up = mod(k, 2.0) < 0.5 ? 1.0 : -1.0, an = (k + 0.5 + 0.28 * h) / STRINGS * TAU;
    vec2 di = vec2(cos(an), sin(an));
    float den = rd.z * di.x - rd.x * di.y;
    float t = (ro.x * di.y - ro.z * di.x) / (abs(den) < 1e-4 ? 1e-4 : den);
    float sag = 0.55 + 0.14 * h + 0.05 * sin(TAU * uDrift * 8.0 + k), end = 0.35 + 0.5 * h, x = 0.0;
    vec3 S, T;
    for (int j = 0; j < 3; j++) {
      vec3 P = ro + rd * t;
      x = clamp(dot(P.xz, di) / REACH, 0.0, 1.0);
      float y = 2.0 * x - 1.0;
      S = vec3(di.x * x * REACH, up * (1.45 + (end - 1.45) * x - sag * (1.0 - y * y)), di.y * x * REACH);
      T = normalize(vec3(di.x, up * (end - 1.45 + 4.0 * sag * y) / REACH, di.y));
      float b = dot(rd, T);
      t = dot(S - ro, rd - T * b) / max(1.0 - b * b, 1e-3);
    }
    if (t < 0.1 || t > tmax) continue;
    vec3 o = ro + rd * t - S;
    float past = dot(o, T);                                    // over 0 only where the string has ended already
    o -= T * past;
    float dist = length(o), y = 2.0 * x - 1.0;
    float r = (0.021 + 0.008 * h + 0.07 * y * y * y * y) * uMore.x * smoothstep(0.1, 0.9, t), px = t * pixK;
    float cov = (1.0 - smoothstep(max(r - px, 0.0), r + px, dist)) * min(1.0, r / px) * smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.03, 0.08, abs(past)));
    float root = 1.0 - smoothstep(0.0, 0.5, tmax - t);         // it grows out of what it meets
    cov *= smoothstep(0.0, 0.3, tmax - t);
    if (cov < 0.004) continue;
    vec3 Q = S + vec3(0.0, 0.0, -0.2);                         // in the world
    vec3 e = rd - T * dot(rd, T);
    float side = clamp(dist / max(r, 1e-5), 0.0, 1.0);
    vec3 n = o / max(dist, 1e-6) * side - e / max(length(e), 1e-4) * sqrt(1.0 - side * side);
    vec3 l = lampQ - S;
    float ld = length(l);
    l /= max(ld, 1e-4);
    float fall = 1.0 / (1.0 + ld * ld * uLight.z), edge = side * side * side;
    // its fibres, twisted along it
    float fibre = 0.75 + 0.25 * sin(x * 210.0 + 9.0 * asin(clamp(dot(o, vec3(-di.y, 0.0, di.x)) / max(r, 1e-5), -1.0, 1.0)) + k);
    float bead = pow(0.5 + 0.5 * cos(TAU * (ld * 0.8 - uBead)), 16.0);
    vec3 c = body * (0.09 + 0.16 * root * (1.0 + uAwake.z) + 0.9 * max(dot(n, l), 0.0) * fall * power) * fibre;
    c += light * (0.35 * edge * fall * power + uAwake.z * (0.1 * edge + 0.4 * bead) + 1.2 * uVein.z * raced(ld, 3.0) + 0.9 * uVein.y * kicked(ld, 4.0));
    c += lampC * pow(max(dot(reflect(rd, n), l), 0.0), 30.0) * fall * power * 1.2;
    if (uMove > 0.0) c *= reach(Q).x;
    if (t < front) { acc.rgb = c * cov + acc.rgb * (1.0 - cov); front = t; } else acc.rgb += acc.a * c * cov;
    acc.a *= 1.0 - cov;
  }
  return acc;
}

void main() {
  vec2 u = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;   // the original's u

  float inten = clamp(uInt, 0.0, 1.0);
  float kick = clamp(uKickE, 0.0, 1.0) * inten;
  mat3 PM = palM();
  vec3 lampC = lift(mix(uColA, uColB, 0.3), 0.5);
  // the veins' two colours: before the drop the palette's second, a little deeper where its first is white; after it the
  // first, or the second at its brightest where the first is white (white is for the light that runs, not for the veins)
  float vivid = smoothstep(0.2, 0.8, 1.0 - min(uColA.r, min(uColA.g, uColA.b)) / max(max(uColA.r, max(uColA.g, uColA.b)), 1e-3));
  vec3 coolC = lift(mix(uColB, mix(uColC, uColA, vivid), mix(0.45, 0.1, vivid)), 0.5) * mix(0.75, 1.0, vivid);
  vec3 veinC = mix(coolC, lift(mix(uColB, uColA, mix(0.12, 0.85, vivid)), 0.5), uHot), deepC = lift(mix(uColC, uColB, 0.2), 0.35);
  // a pale palette (mono) gets a darker tunnel, so the white logo still stands out
  float sat = 1.0 - min(uColB.r, min(uColB.g, uColB.b)) / max(max(uColB.r, max(uColB.g, uColB.b)), 1e-3);
  float gain = mix(0.5, 1.0, smoothstep(0.45, 0.8, sat));
  float lampPow = uLight.y * (0.75 + 0.7 * kick) * uEmber;

  vec3 r = uCamPos;
  vec3 back = uCamRot[2];
  vec3 d = normalize(uCamRot * vec3(u, -uFocal));

  // ---- the body ----
  vec3 col = vec3(0.0);
  float leaf = 0.0, end = far;                               // on the valve: the lamp is behind it
  vec3 vn = back, vl = vec3(0.0);
  if (uValve.z > 0.0) end = valve(d, vn, vl);
  float t = trace(r, d, min(uSwell.z, 0.1), end, 80);
  if (end < far && t >= end - 0.02) { t = end; leaf = 1.0; }
  if (t < far) {
    vec3 p = r + d * t;
    float foot = t * 2.0 / (uRes.y * uFocal);
    vec3 n = leaf > 0.0 ? vn : calcNormal(p, max(0.0025, foot));
    vec3 q = p; q.z += .2;
    float rho = length(q.xz);
    vec3 l = toLamp(p);
    float ld = length(l);
    l /= max(ld, 1e-4);

    // where this is on the skin: round the torus, round the tube
    vec2 uv = vec2(atan(q.x, q.z + 1e-6) / TAU, atan(q.y, rho - 1.0 + 1e-6) / TAU);
    vec2 texel = vec2(max(rho, 0.15) * TAU / 2048.0, max(length(vec2(rho - 1.0, q.y)), 0.1) * TAU / 1024.0);
    if (leaf > 0.0) {                                        // on the valve the veins lie flat, as fine as on the walls
      uv = vec2(dot(p - uCamPos, uLogoRot[0]), dot(p - uCamPos, uLogoRot[1])) / vec2(3.4, 2.3) + vec2(0.31, 0.47);
      texel = vec2(3.4 / 2048.0, 2.3 / 1024.0);
    }
    float lod = clamp(log2(max(foot, 1e-6) / min(texel.x, texel.y)), 0.0, 9.0);
    float sunk = uSmall.w;                                   // how deep the veins lie: out of focus, no relief
    float l1od = max(lod, sunk * 3.2), l2od = max(lod + 1.3, sunk * 3.0);
    vec4 v1 = textureLod(uVeins, uv, l1od);
    vec4 v2 = textureLod(uVeins, uv * vec2(3.0, 2.0) + 0.37, l2od);
    // the vein stands up out of the skin: its slope, along the two ways round; and the skin's grain
    vec2 h = 0.5 * vec2(textureLod(uVeins, uv + vec2(2.0 / 2048.0, 0.0), l1od).r - textureLod(uVeins, uv - vec2(2.0 / 2048.0, 0.0), l1od).r,
                        textureLod(uVeins, uv + vec2(0.0, 1.5 / 1024.0), l1od).r - textureLod(uVeins, uv - vec2(0.0, 1.5 / 1024.0), l1od).r) * smoothstep(0.2, 0.55, v1.r) * (1.0 - 0.8 * sunk);
    vec2 guv = uv * vec2(5.0, 3.0);
    float glod = lod + 3.0, g0 = textureLod(uVeins, guv, glod).a;
    vec2 g2 = vec2(textureLod(uVeins, guv + vec2(0.004, 0.0), glod).a, textureLod(uVeins, guv + vec2(0.0, 0.008), glod).a) - g0;
    vec3 eu = vec3(q.z, 0.0, -q.x) / max(rho, 1e-3);
    vec3 er = vec3(q.x, 0.0, q.z) / max(rho, 1e-3);
    vec3 ev = cross(er, eu) * (rho - 1.0) - er * q.y;
    ev /= max(length(ev), 1e-4);
    if (leaf > 0.0) { eu = uLogoRot[0]; ev = uLogoRot[1]; }
    vec3 nb = n - (eu * h.x + ev * h.y) * 4.5 - (eu * g2.x + ev * g2.y) * 0.22;
    nb /= max(length(nb), 1e-4);

    float ao = clamp(0.14 + map(p + n * 0.15) * 5.2, 0.0, 1.0);
    float ndv = clamp(dot(nb, -d), 0.0, 1.0);
    // how far down a side vessel
    float down_ = uMore.y > 0.01 && leaf < 0.5 ? smoothstep(0.12, 1.1, length(vec2(rho - 1.0, q.y)) - uBody.x) * smoothstep(-0.12, 0.02, vessels(q)) : 0.0;

    float tr = trapAt(p);
    vec3 objcol = objColor(tr);
    // his picture, as Shadertoy shows it, in the palette
    vec3 lp = r + uCamRot * vec3(1, 3, 2);
    vec3 hl = lp - p;
    float len = max(length(hl), 1e-3);
    float atten = max(0., 1. / (len * len));
    hl /= len;
    float diff = max(0., dot(hl, nb));
    float spec = pow(max(0., dot(reflect(-hl, nb), back)), 8.);
    float ref = 0.75;
    if (uBody.y < 0.98) {
      vec3 rq = r + vec3(0.0, 0.0, 0.2), rw = reflect(d, n);
      float rt = 0.025;
      for (int i = 0; i < 9; i++) { vec3 w = rq + rw * rt; rt += uBody.x + 0.07 - length(vec2(length(w.xz) - 1.0, w.y)); }
      ref = mix(clamp(rt, 0.0, 4.0), 0.75, uBody.y);
    }
    vec3 his = objcol * (((diff * .8 + .2) + .1 * spec) + atten * .1) * ref;
    his = PM * pow(clamp(his, 0.0, 1.0), vec3(2.0)) * 0.4 * gain;
    // the flesh: two deep colours that meet along his trap's lines, never pale
    float tone = smoothstep(-0.5, 1.0, tr);
    vec3 flesh = mix(PM[2], PM[0], tone * 0.85) * (0.24 + 0.3 * tone) * gain * (0.7 + 0.6 * g0);

    // how awake the body is here: beyond, his light is gone and the colour with it
    float s = ld + v1.g * 3.0;
    float awake = 1.0 - smoothstep(uAwake.x * 0.55, uAwake.x * 1.25 + 1e-3, ld);
    col = his * uLight.x * mix(0.12, 1.0, awake) * (0.3 + 0.7 * ao) * 0.8;

    // the lamp lights the skin, and shines a little way through it
    float fall = 1.0 / (1.0 + ld * ld * uLight.z);
    float front = mix(0.3, 1.0, smoothstep(-0.1, 0.3, dot(p - uLogoPos, uLogoRot[2])));
    float lw = max(dot(nb, l), 0.0) * fall * front;
    float thru = pow(clamp(0.55 + 0.45 * dot(n, l), 0.0, 1.0), 2.0) * fall;
    col += (flesh * 1.15 + lampC * 0.05 * gain) * lw * lampPow * (0.3 + 0.7 * ao);
    col += mix(deepC, flesh, 0.6) * thru * lampPow * 0.3 * gain * (0.5 + 0.5 * ao);
    // wet: the lamp in the skin
    vec3 rf = reflect(d, nb);
    float rl = max(dot(rf, l), 0.0), edge = pow(1.0 - ndv, 3.0);
    col += lampC * (pow(rl, 90.0) * 1.5 + pow(rl, 14.0) * 0.12) * (0.2 + 0.8 * edge) * fall * lampPow * ao * (0.5 + g0);
    col += deepC * edge * (0.05 + 0.14 * uLight.x * awake) * gain * ao;

    // the veins: a dark thread at rest, and the light in them: white hot only where it runs, in the middle
    float aa = max(foot * 0.6, 0.45 * max(texel.x, texel.y)) / 0.08 + 0.1 * sunk;
    // (in the room the map runs together at the two poles: it fades there)
    float skinOnly = leaf > 0.0 ? 1.0 : (1.0 - down_) * smoothstep(0.06, 0.4, rho) * mix(1.0, smoothstep(0.25, 1.15, rho), smoothstep(0.95, 1.3, uBody.x));
    float c1 = smoothstep(0.5 - aa, 0.5 + aa, v1.r) * skinOnly, core = smoothstep(0.52, 0.72, v1.r) * skinOnly;
    float c2 = smoothstep(0.5 - aa * 2.0, 0.5 + aa * 2.0, v2.r) * (1.0 - smoothstep(0.6, 2.4, lod)) * (1.0 - 0.7 * sunk) * skinOnly;
    float g1 = v1.r * v1.r * 1.5 * skinOnly;          // the glow round a vein, under the skin
    float s2 = ld + v1.g * 3.0 + v2.g;
    float run1 = uVein.y * kicked(s, 5.0) + uVein.z * raced(s, 4.0);
    float run2 = uVein.y * kicked(s2, 4.0) + uVein.z * raced(s2, 3.0);
    float slow = uAwake.z * slowed(q) * (1.0 - smoothstep(-0.45, 0.45, q.y + 0.18 * sin(q.x * 2.1 + TAU * uDrift * 3.0) * sin(q.z * 1.7) - uMore.w));
    float wv = (t - uWave.y) * 3.4, swallow = uWave.z * exp(-wv * wv);
    run1 += swallow; run2 += swallow;
    float round_ = 0.35 + 0.65 * ndv;                 // a tube: darker towards its sides
    col *= 1.0 - 0.6 * c1 * (1.0 - clamp(run1, 0.0, 1.0));   // at rest a vein is darker than the flesh round it
    vec3 lights = veinC * c1 * (0.3 + 0.7 * v1.b) * round_ * (uVein.x * 0.75 + run1 * 0.9 + slow * 0.3);
    lights += mix(lampC, vec3(1.0), 0.35) * core * run1 * run1 * 0.9;
    lights += veinC * c2 * (uVein.x * 0.2 + run2 * 0.45 + slow * 0.12);
    lights += mix(deepC, veinC, 0.3) * g1 * (run1 * 0.6 + slow * 0.55 + uVein.x * 0.25);
    // the slow light itself, under all of it
    lights += flesh * slow * (0.15 + 0.85 * ao) * 0.62;
    // the side vessels glow from far inside, and answer the kick
    lights += mix(PM[2], veinC, 0.35) * down_ * (0.25 + 1.2 * uVein.y * kicked(ld * 0.6 + 0.4, 3.0) + 0.9 * uVein.z * raced(ld, 3.0) + 0.4 * slow) * (0.4 + 0.6 * uLight.x);
    // the lights of the drop: all of it at once
    lights += (veinC * (c1 * 1.7 + g1 * 0.35 + c2 * 0.5) + vec3(1.0) * core * 0.7 + flesh * 0.5) * uAwake.w;
    col += lights * awake * gain;

    if (leaf > 0.0) {                                        // the lamp behind the valve: through its flesh, and white hot in its seams
      float seam = clamp((vl.y / uValve.z / (0.3 + 0.7 * smoothstep(0.0, 0.16, vl.z)) - 0.25) / 0.75, 0.0, 1.0), rim = exp(-max(vl.z, 0.0) * 26.0);
      float near_ = 1.0 / (1.0 + ld * ld * uLight.z * 0.3);    // (it hangs in the lamp's own light, however far that reaches along the walls)
      float lit = 1.0 - 0.85 * smoothstep(0.35, 1.0, uValve.y);              // (wide open it is a part of the wall)
      col += lampPow * near_ * gain * lit * (0.5 * veinC * (c1 * (0.4 + 0.6 * v1.b) + 0.35 * g1) * round_ + flesh * (0.9 * exp(-seam * 1.6) + 1.2 * rim) + lampC * (0.7 * exp(-seam * seam * 36.0) * (0.4 + 0.6 * smoothstep(0.0, 0.2, vl.z)) + 0.12 * rim));
    }

    // the colour drains out of what is not awake
    float grey = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(grey) * mix(vec3(1.0), lift(uColC, 0.3), 0.3) * 0.7, uAwake.y * (1.0 - awake));

    // its own exit and entrance: beyond the lamp's reach the tunnel is dark, a rim of its light at the edge
    if (uMove > 0.0) {
      vec2 rc = reach(p);
      float vv = smoothstep(0.42, 0.56, v1.r) + 0.5 * v2.r * v2.r;
      col = col * rc.x + mix(veinC, lampC, 0.3) * rc.y * uEdge.z * (0.08 + 0.12 * diff + 1.1 * vv) * (0.35 + 0.65 * min(uLight.x * 2.0 + uVein.y * 0.4, 1.0)) * gain;
    }
  }
  col = max(col, 0.0);

  // the haze round the lamp: its light, gathered along the ray
  vec3 L = uLogoPos - r;
  float lb = dot(L, d), lc = sqrt(max(dot(L, L) - lb * lb, 0.0) + 0.02 + 0.12 * uLogoScale * uLogoScale);
  float te = min(t, 8.0);
  float glow = (atan((te - lb) / lc) + atan(lb / lc)) / lc;
  col += mix(lampC, veinC, 0.55) * glow * uLight.w * lampPow * 0.022 * gain * (uMove > 0.0 ? mix(0.3, 1.0, clamp(uReach, 0.0, 1.0)) : 1.0);   // (it thins out as the lamp does)

  // ---- the logo ----
  vec3 lo = (r - uLogoPos) * uLogoRot / uLogoScale;
  vec3 ldl = d * uLogoRot;
  float tp = ldl.z < -1e-4 ? -lo.z / ldl.z : -1.0;
  if (tp > 0.0) {
    vec2 xy = (lo + ldl * tp).xy;
    float ll = max(0.0, log2(length(uLogoPos - r) * 2048.0 / (uRes.y * uFocal * uLogoScale)));
    vec2 g = logoAt(xy, ll);
    float box = length(max(abs(xy) - vec2(0.95, 0.16), 0.0));
    // a shade round the letters so they read from the back of the room
    col *= 1.0 - (1.0 - leaf) * (0.62 * smoothstep(0.0, 0.6, g.y) + mix(0.34, 0.42, smoothstep(0.4, 1.0, uLogoScale)) * exp(-box * 4.0) * (1.0 - smoothstep(0.0, 0.6, g.y)));
    // the lamp's glow and its shafts in the haze
    float rays = 0.0, w = 1.0, ws = 0.0;
    for (int i = 0; i < 16; i++) {
      float s = 1.0 - float(i) * 0.045;
      rays += logoAt(xy * s, ll + 1.0).x * w;
      ws += w;
      w *= 0.86;
    }
    rays /= ws;
    float a = atan(xy.y * 2.0, abs(xy.x) < 1e-6 ? 1e-6 : xy.x);
    float streak = (0.35 + 0.65 * pow(abs(sin(a * 17.0 + TAU * uDrift * 6.0) * sin(a * 7.0 - TAU * uDrift * 3.0)), 3.0)) * mix(1.0, 0.5, dot(lampC, vec3(0.2126, 0.7152, 0.0722)));
    col += (1.0 - leaf) * lampC * ((g.y * g.y) * 0.25 + exp(-box * 9.0) * 0.04) * lampPow * (1.0 - g.x) * gain;
    col += (1.0 - leaf) * lampC * rays * streak * (0.12 + 0.55 * kick + 0.5 * uAwake.w) * (1.0 - g.x) * gain * uEmber;   // the shafts flare on the kick (dim with the lamp)
  }
  vec2 lh = traceLogo(lo, ldl);
  if (lh.x >= 0.0 && lh.x * uLogoScale < t + 0.02) {        // (behind the valve it is not seen)
    float pix = max(lh.x * 3.0 / (uRes.y * uFocal), 1e-5);
    float cov = lh.y == 0.0 ? 1.0 : 1.0 - smoothstep(0.0, pix, lh.y);
    if (cov > 0.0) {
      vec3 q = lo + ldl * lh.x;
      float d2 = sdLogo2(q.xy);
      vec3 nl = logoNormal(q, d2);
      vec3 nw = uLogoRot * nl;
      float tw = lh.x * uLogoScale;
      vec3 pw = r + d * tw;
      float ndv = max(dot(nw, -d), 0.0);
      float fres = pow(clamp(1.0 - ndv, 0.0, 1.0), 3.0);
      // chrome: the tunnel reflected
      vec3 rr = reflect(d, nw);
      float trf = trace(pw, rr, 0.01, far, 40);
      vec3 pr = pw + rr * trf;
      vec3 refl = PM * clamp(objColor(trapAt(pr)) * 0.9, 0.0, 1.0) * mix(0.6, 0.34, smoothstep(0.4, 1.0, uLogoScale)) * min(uLight.x + 0.25, 1.0);
      if (uMove > 0.0) refl *= reach(pr).x;     // the chrome reflects the tunnel as lit
      // a key light that swings across with the bar: speculars sweep the bevels
      vec3 kd = normalize(uCamRot * vec3(uSweep * 2.0, 1.2, 1.5));
      float sp = pow(max(dot(reflect(-kd, nw), -d), 0.0), 36.0);
      float face = smoothstep(0.86, 0.97, nl.z);
      float sw = (q.x - uSweep * 1.4) * 2.4;
      float sweep = exp(-sw * sw);
      // the face is the lamp: lit glass, brighter at the top
      vec3 em = mix(lampC, vec3(1.0), 0.5) * (0.62 + 0.38 * smoothstep(-0.22, 0.2, q.y)) * (0.64 + 0.3 * min(uLight.y, 2.2) + mix(0.45, 0.16, smoothstep(0.25, 0.8, uLogoScale)) * kick) * uEmber;
      em *= 0.75 + 0.55 * (1.0 - smoothstep(-0.04, -0.02, d2));    // light gathers in the core of each stroke
      vec3 glass = em + refl * (0.2 + 0.6 * fres) + vec3(1.0) * sweep * 0.25 * uEmber;
      // the bevels and sides are chrome
      vec3 chrome = refl * (0.45 + 0.9 * fres) + lampC * pow(clamp(1.0 - abs(nl.z), 0.0, 1.0), 2.0) * mix(0.35, 0.1, smoothstep(0.4, 1.0, uLogoScale)) * lampPow;
      vec3 lcol = mix(chrome, glass, face) + vec3(1.0) * sp * (0.6 + 1.2 * kick);
      col = mix(col, lcol, cov);
      if (lh.y == 0.0) t = min(t, tw);
    }
  }

  // the strings of the heart, and what floats, in front of whatever the eye ray meets
  if (uMore.x > 0.01) {
    vec4 st = strings(r + vec3(0.0, 0.0, 0.2), d, min(t, 9.0), lampC, veinC * gain, mix(PM[0], veinC, 0.4) * gain, lampPow);
    col = col * st.a + st.rgb;
  }
  if (uSmall.y > 0.0) {
    vec4 cl = cells(r, d, min(t, 3.6), lampC, mix(veinC, PM[0], 0.5) * gain, lampPow);
    col = col * cl.a + cl.rgb;
  }
  col += dust(r, d, min(t, 1.4), lampC, lampPow) * uSmall.x;

  col *= 1.0 + 0.15 * kick;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

/** A finite number, or the fallback: a bad frame never reaches the shader or the state carried on. */
function fin(x: number, d: number): number { return Number.isFinite(x) ? x : d; }
/** One heartbeat, x beats after it began: the first stroke, and the second a third of a beat after it. */
function heartbeat(x: number): number {
  const one = function (y: number): number { return y <= 0 ? 0 : y / 0.1 * Math.exp(1 - y / 0.1); };
  return one(x) + 0.6 * one(x - 0.36);
}

/** How far x is over the nearest whole number: -0.5..0.5. */
function nearest(x: number): number { return x - Math.round(x); }

/** A deck that goes back by fewer beats than this may be held in a loop (one of 16 leaves every bar in its place). */
const LOOP_BEATS = 16;

/**
 * A round of so many beats, 0..1, that keeps to the music's count of its beats, and never jumps or runs back. Where the
 * music counts anew (a drop, a deck's jump) it goes at half to one and a half times the music's pace until it is on the
 * count again. A count that goes back by a few beats may be a DJ's loop, and then does so again once it has run that
 * far: until it has run half a beat further the round goes on with the beat, and only then to the count.
 */
class Round {
  at = 0;
  private count = NaN; // the music's count on the last frame
  private back = 0;    // by how many beats it went back the last time it was set anew (under 0: on)
  private wait = 0;    // for so many beats a loop may be held
  constructor(private beats: number) {}
  /** The next frame starts where the music is. */
  fresh(): void { this.count = NaN; this.back = this.wait = 0; }
  /** On by a frame of `passed` beats, to where the music counts beat `count`. */
  go(count: number, passed: number): void {
    if (this.count !== this.count) this.at = mod(count / this.beats, 1);
    else {
      this.wait -= passed;
      const back = Math.round(this.count + passed - count);
      if (back !== 0) {
        // (the decks count from their chapter's first beat: a loop that runs over one goes back in two steps)
        const loop = back > 0 && back < LOOP_BEATS ? back : back + this.back;
        this.wait = loop > 0 && loop < LOOP_BEATS ? loop + 0.5 : 0;
        this.back = back;
      }
      const off = count - passed - this.at * this.beats, late = this.wait > 0 ? nearest(off) : nearest(off / this.beats) * this.beats;
      this.at = mod(this.at + (passed + Math.max(-passed / 2, Math.min(passed / 2, late * Math.min(1, passed * 2)))) / this.beats, 1);
    }
    this.count = count;
  }
}

/** lherm's torus tunnel as something alive, with the Aphex logo as the light inside it. */
export class Shaderlamp extends ShaderScene {
  /**
   * Its own exit and entrance (transitions-interface.md): the logo is the lamp that lights the body. As it leaves,
   * the lamp goes out: its light draws back into it, the dark closing in from the far end, a rim of light at the
   * edge, until the logo hangs alone as the last light. It strikes up again on the way in: the light spreads out of
   * it along the tube; on a drop it bursts out within the beat and the camera is hurled forward with it.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'logo-iris' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  };
  /** It tells its own story, and its drop's bang is its own. */
  story: OwnStory = { drop: 'own' };
  /** What it teases itself with over another scene. */
  hint = new ShaderlampHint();

  private uCamPos = { value: new THREE.Vector3(0, 0, 1) };
  private uCamRot = { value: new THREE.Matrix3() };
  private uFocal = { value: 1 };
  private uFlow = { value: 0 };
  private uDrift = { value: 0 };
  private uBead = { value: 0 };
  private uLogoPos = { value: new THREE.Vector3(0, 0, 0.58) };
  private uLogoRot = { value: new THREE.Matrix3() };
  private uLogoScale = { value: 0.37 };
  private uBody = { value: new THREE.Vector4(0.7, 0, 0.1, 0) };
  private uSwell = { value: new THREE.Vector3(0, 0, 0.1) };
  private uWave = { value: new THREE.Vector3(0, 0, 0) };
  private uValve = { value: new THREE.Vector4(0.5, 9, 0, 0) };
  private uLight = { value: new THREE.Vector4(1, 1, 9, 0) };
  private uVein = { value: new THREE.Vector4(0, 0, 0, 0) };
  private uAwake = { value: new THREE.Vector4(9, 0, 0, 0) };
  private uSmall = { value: new THREE.Vector4(1, 0, 0, 0) };
  private uMore = { value: new THREE.Vector4(0, 0, 0.55, 3) };
  private uHot = { value: 0 };
  private uKickE = { value: 0 };
  private uSweep = { value: 0 };
  private uMove = { value: 0 };
  private uReach = { value: 1 };
  private uEdge = { value: new THREE.Vector3(0, 0, 0) };
  private uShare = { value: new THREE.Vector2(0, 1) };
  private uEmber = { value: 1 };

  // the pose drawn = the target + what is left of the last jump (a spring that runs out, one per number)
  private target: Pose = Object.assign({}, REST);
  private cur: Pose = Object.assign({}, REST);
  private left = new Float64Array(KEYS.length);
  private speed = new Float64Array(KEYS.length);
  private since = new Float64Array(KEYS.length); // the value drawn when the last jump came
  private phrase = NaN;
  private chapter: Chapter | null = null;
  private beatsIn = 0;
  private blind = false; // no drop was known ahead
  private heardAt = NaN; // the music's time of the last frame
  private aspect = 16 / 9;
  // logo nod (a damped spring, kicked on the beat)
  private nod = 0;
  private nodV = 0;
  private kickE = 0;
  // the drawn journey (only ever forward), its flow, and the journey() it last saw
  private drawn = 0;
  private flow = 0;
  private lastJ = NaN;
  private drift = 0;
  private race = 0;
  // how far up a build is, how much of the breath is held, the light of the drop's hit
  private rise = 0;
  private held = 0;
  private gulps = 0;     // how much of the great swallow this bar has
  private gulpAt = NaN;  // and how many beats it is on its way
  private bang = 0;
  // the two-bar swing of the light across the logo, and the bar of the light on the strings
  private swing = new Round(8);
  private bar = new Round(4);

  // scratch vectors (nothing is allocated per frame)
  private er = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  private lr = new THREE.Vector3();
  private lu = new THREE.Vector3();
  private lf = new THREE.Vector3();

  constructor() {
    super('Shaderlamp', 'peak', 1.0, FRAG);
    Object.assign(this.material.uniforms, {
      uVeins: { value: veinTexture() },
      uCamPos: this.uCamPos, uCamRot: this.uCamRot, uFocal: this.uFocal, uFlow: this.uFlow, uDrift: this.uDrift, uBead: this.uBead,
      uLogoPos: this.uLogoPos, uLogoRot: this.uLogoRot, uLogoScale: this.uLogoScale,
      uBody: this.uBody, uSwell: this.uSwell, uWave: this.uWave, uValve: this.uValve, uLight: this.uLight, uVein: this.uVein, uAwake: this.uAwake, uSmall: this.uSmall, uMore: this.uMore,
      uHot: this.uHot, uKickE: this.uKickE, uSweep: this.uSweep,
      uMove: this.uMove, uReach: this.uReach, uEdge: this.uEdge, uShare: this.uShare, uEmber: this.uEmber,
    });
  }

  enter(): void {
    super.enter();
    this.fresh();
  }

  /** Nothing is carried over from when it was last shown. */
  private fresh(): void {
    this.heardAt = NaN;
    this.drift = 0;
    this.race = 0;
    this.rise = this.held = this.bang = this.gulps = 0;
    this.gulpAt = NaN;
    this.phrase = NaN;
    this.chapter = null;
    this.nod = 0;
    this.nodV = 0;
    this.kickE = 0;
    this.lastJ = NaN;
    this.swing.fresh();
    this.bar.fresh();
  }

  resize(w: number, h: number): void {
    if (w > 0 && h > 0) this.aspect = w / h;
  }

  /**
   * The pose for this frame: the story's, and what is left of the last jump on top. Never outside the two it goes
   * between (the value drawn when the jump came, and the target as it is now): no light under 0, no wall through the eye.
   */
  private settle(s: Readonly<Story>, phrase: number, dt: number, bps: number): Pose {
    const T = poseOf(s, phrase, this.target), first = this.chapter === null;
    const jumped = s.chapter !== this.chapter || phrase !== this.phrase || (s.toDrop === null) !== this.blind || Math.abs(s.beatsIn - this.beatsIn - dt * bps) > 0.1; // (a DJ's loop can be half a beat long)
    const rate = SETTLE[s.chapter] * bps;
    for (let i = 0; i < KEYS.length; i++) {
      const key = KEYS[i];
      let x = this.left[i], v = this.speed[i];
      if (first) { x = 0; v = 0; } else if (jumped) { this.since[i] = this.cur[key]; x = this.cur[key] - T[key]; }
      const w = LIGHT.has(key) ? rate * 1.7 : rate, y = v + w * x, e = Math.exp(-w * dt);
      x = (x + y * dt) * e;
      v = (v - w * y * dt) * e;
      const from = this.since[i] - T[key]; // (in the same measure as x: the target is 0)
      if (x > Math.max(from, 0) || x < Math.min(from, 0)) { x = Math.min(Math.max(x, Math.min(from, 0)), Math.max(from, 0)); v = 0; }
      if (Math.abs(x) + Math.abs(v) < 1e-7) { x = 0; v = 0; this.since[i] = T[key]; }
      this.left[i] = x; this.speed[i] = v;
      this.cur[key] = T[key] + x;
    }
    this.chapter = s.chapter; this.phrase = phrase; this.beatsIn = s.beatsIn; this.blind = s.toDrop === null;
    return this.cur;
  }

  update(f: Frame): void {
    const a = f.audio;
    if (!a) return;
    const dt = Math.min(Math.max(f.dt || 0, 0), 0.1);
    const bps = Math.max(a.bpm || 0, 60) / 60;
    const t = fin(f.t, 0);
    const phase = fin(a.beatPhase, 0);
    const s = f.story;
    // Back after it was not shown (the page may bring it back without enter()): it starts as a fresh one does
    const now = fin(a.time, 0);
    if (Math.abs(now - this.heardAt) > 1) this.fresh();
    this.heardAt = now;
    const comes = s.chapter !== this.chapter;
    const L = this.settle(s, f.variant | 0, dt, bps);

    // ---- its own exit and entrance: the lamp goes out, the lamp strikes ----
    // `out`: how far the lamp is out (its exit, or its entrance played backwards). 0 while no own move plays, and
    // then every value below is exactly its usual one; all are pure functions of it, so a change that runs back
    // undoes them frame for frame. Eased gracefully; on a drop linear in its one beat (the burst at a steady pace).
    const coming = !(f.exit > 0);
    const out = f.own ? clamp01(fin(coming ? 1 - f.arrive : f.exit, 0)) : 0;
    const drop = out > 0 && f.moment === 'drop';
    const e = drop ? out : out * out * (3 - 2 * out);
    // the soft edge: each wall goes dark (or light) over RAMP_BEATS at the move's fastest (an eased move's is 1.5
    // times its mean), a share of the move; at rest it is 0 and the reach is past every wall (share 1)
    const q = out > 0 ? Math.min(0.6, Math.max(0.2, RAMP_BEATS * (drop ? 1 : 1.5) / Math.max(fin(f.moveBeats, 1), 0.25))) : 0;
    const edge = q / (2 * (1 - q));
    this.uMove.value = out > 0 ? 1 : 0;
    this.uReach.value = 1 + edge - (1 + 2 * edge) * e;
    this.uEdge.value.set(edge, out > 0 ? 1 / ((RIM_W * edge) * (RIM_W * edge)) : 0, (drop ? RIM_DROP : RIM) * 4 * e * (1 - e));
    this.uShare.value.set(L.mid, L.spread);
    // the lamp dims at the end of its exit (on a drop it blazes from the kick)
    const dim = drop ? 0 : clamp01((e - 0.7) / 0.3);
    this.uEmber.value = 1 - EMBER * dim * dim * (3 - 2 * dim);
    // on a drop the camera is hurled forward with the burst: fastest at the kick, at its usual place by the beat's end
    const lunge = drop ? LUNGE * out * out : 0;

    // ---- travel round the torus: the DRAWN journey only ever moves forward ----
    // journey() is the travel plus the beat's shove; when a drop re-sets the music's beat clock mid-beat
    // the shove falls back to nothing and journey() steps back: the drawn journey waits for it instead.
    const jr = journey(f);
    if (Number.isFinite(jr)) {
      if (!Number.isFinite(this.lastJ)) { this.drawn = jr; this.flow = jr * FLOW_PER_BEAT; }
      else if (jr > this.lastJ) {
        this.drawn += (jr - this.lastJ) * L.pace;
        this.flow += (jr - this.lastJ) * FLOW_PER_BEAT;
      }
      this.lastJ = jr;
    }
    const ang = (mod(this.drawn - lunge, LAP_BEATS) / LAP_BEATS) * Math.PI * 2;
    this.uFlow.value = mod(this.flow - lunge * FLOW_PER_BEAT, 1);
    this.drift = mod(this.drift + dt * bps / DRIFT_BEATS, 1);
    this.uDrift.value = this.drift;

    // ---- beat ----
    const kick = Math.max(0, Math.min(1, a.kick || 0)), inten = Math.max(0, Math.min(1, a.intensity || 0));
    this.kickE = Math.max(kick, this.kickE - dt * 4);
    this.uKickE.value = this.kickE;
    // the heart: once a bar at rest; in a build it doubles, and doubles again (each new beat fades in between the old ones)
    const inPhrase = mod(fin(a.beatIndex, 0), 16) + phase, inBar = inPhrase % 4;
    // how far up a build is, the breath held before a drop, the drop's light: when the music jumps in or out of them, they
    // come and go within a beat or two
    const easeOut = Math.exp(-dt * bps * 2.5);
    const risen = s.chapter === 'build' ? climb(s) : 0;
    this.rise = risen + (this.rise - risen) * easeOut;
    this.held = Math.max(this.held * easeOut, s.chapter === 'build' && s.toDrop !== null ? step(1, 0.2, s.toDrop) : 0);
    // (the drop hits once, as it comes: a DJ who loops its first beats does not flash the room each time round)
    if (s.chapter === 'drop') { this.held = 0; this.bang = Math.min(comes ? 1 : this.bang, Math.exp(-Math.max(0, s.beatsIn) * 3)); } else this.bang *= easeOut;
    const up = this.rise, half = phase % 0.5; // (at two strokes a beat one begins while the last still lets go: that one is played out)
    const heart = Math.max(heartbeat(inBar), step(0.12, 0.4, up) * heartbeat(inBar % 2), step(0.45, 0.68, up) * heartbeat(phase), step(0.74, 0.9, up) * 0.8 * Math.max(heartbeat(half), heartbeat(half + 0.5)));
    // on the music's bars: a light swings across the logo and back every two, and one runs out along the strings on each
    // (a frame that takes long counts whole here, as it does in the music's count)
    const count = fin(a.beatIndex, 0) + phase, passed = Math.max(0, fin(f.dt, 0)) * bps;
    this.swing.go(count, passed);
    this.bar.go(count, passed);
    this.uSweep.value = -1.2 * Math.cos(this.swing.at * Math.PI * 2);
    this.uBead.value = this.bar.at;

    // ---- the body ----
    this.uBody.value.set(L.tube + 0.03 * Math.min(1, a.bass || 0) - L.beatIn * heart, clamp01(L.soft), L.amp + 0.012 * this.kickE * inten, L.fold);
    this.uSwell.value.set(L.swell * (1 - phase) * (1 - phase) * inten, 0.15 + 1.7 * phase, L.clear);
    // the great swallow: a bar long, from the deep to the eye, on the first bar of every phrase (in a build, on every bar)
    // (it comes and goes where a bar begins, when there is nothing of it; a cue in the middle of one lets it fade in or out,
    // and one that is on its way as the music's bar jumps runs on from where it is, and only then is it told by that bar again; a drop takes it at once)
    const on = this.gulpAt + passed, off = Math.abs(mod(inBar - on + 2, 4) - 2) > 0.2;
    if (off && !(comes && s.chapter === 'drop') && this.gulps > 0 && on < 4 && Math.sin(Math.PI * on / 4) >= 0.12) this.gulpAt = on;
    else { if (off) this.gulps = 0; this.gulpAt = inBar; }
    const gone = this.gulpAt / 4, swell = Math.sin(Math.PI * gone), due = inPhrase < 4 ? 1 : Math.min(1, up * 4), most = swell < 0.12 ? 1 : 1.5 * dt * bps;
    this.gulps += Math.max(-most, Math.min(most, due - this.gulps));
    const wave = L.wave * swell * this.gulps;
    this.uWave.value.set(wave, 3.2 * (1 - gone), 3.2 * wave * swell);
    // the last beat before a drop that is known: the breath is held, all light but the lamp's is gone
    const held = 1 - 0.9 * this.held;
    this.uLight.value.set(L.skin * held, L.lamp * (0.5 + 0.5 * held) * (1 + 0.2 * s.vocal), L.fall, L.haze);
    this.race = mod(this.race + dt * bps * (0.4 + 3.2 * up * up), 1);
    this.uVein.value.set(L.vein * held, L.out * (0.25 + 0.75 * inten), L.race * held, this.race);
    this.uAwake.value.set(L.awake, clamp01(L.drain), L.slow * (1 + 0.6 * s.vocal), 0.6 * this.bang);
    this.uSmall.value.set(L.dust, L.cells, clamp01(L.route), clamp01(L.deep));
    this.uMore.value.set(L.cords, L.sides, L.carry, L.fill);
    this.bloom = L.bloom;
    this.split = L.split;
    this.uHot.value = clamp01(L.hot);

    // ---- the eye and the lamp ----
    const sn = Math.sin(ang), cs = Math.cos(ang);
    const pos = this.uCamPos.value, lp = this.uLogoPos.value;
    pos.set(sn * L.camR, L.camH + 0.012 * Math.sin(t * 0.7), cs * L.camR - 0.2);
    lp.set(Math.sin(ang + L.lampA) * L.lampR, L.lampH + 0.01 * Math.sin(t * 0.9), Math.cos(ang + L.lampA) * L.lampR - 0.2);
    this.fwd.copy(lp).sub(pos);
    const dist = Math.max(this.fwd.length(), 0.05);
    this.fwd.divideScalar(dist);
    this.right.crossVectors(this.fwd, this.tmp.set(0, 1, 0)).normalize();
    this.up.crossVectors(this.right, this.fwd);
    const cr = Math.cos(L.roll), sr = Math.sin(L.roll);
    this.tmp.copy(this.right).multiplyScalar(cr).addScaledVector(this.up, sr);
    this.up.multiplyScalar(cr).addScaledVector(this.right, -sr);
    this.right.copy(this.tmp);
    // the valve hangs half way to the lamp, its leaves as wide as the tube; each heartbeat pushes them out
    const open = 1 - clamp01(L.shut);
    this.uValve.value.set(dist * 0.47, open * (0.35 + 1.2 * L.tube) - 0.03, L.shut > 0.002 ? 0.045 + 0.03 * L.tube : 0, 0.03 + 0.03 * L.tube + 0.05 * heart);
    // the logo faces the eye, and sways: on a slow clock, on the bar (from the swing), and a nod on each kick
    if (a.onKick) this.nodV += 0.9 * Math.min(1, 0.3 + (a.intensity || 0));
    this.nodV += (-70 * this.nod - 10 * this.nodV) * dt;
    this.nod += this.nodV * dt;
    const yaw = L.sway * 0.16 * Math.sin(t * 0.37) + 0.06 * (1 - 0.6 * step(0.4, 0.8, L.size)) * Math.sin(this.swing.at * Math.PI * 4);
    const pitch = L.sway * 0.08 * Math.sin(t * 0.29) - this.nod;
    this.lf.copy(this.fwd).negate();
    this.lr.copy(this.right).multiplyScalar(Math.cos(yaw)).addScaledVector(this.lf, Math.sin(yaw));
    this.lf.crossVectors(this.lr, this.up).normalize();
    this.lu.copy(this.up).multiplyScalar(Math.cos(pitch)).addScaledVector(this.lf, -Math.sin(pitch));
    this.lf.crossVectors(this.lr, this.lu).normalize();
    this.m4.makeBasis(this.lr, this.lu, this.lf);
    this.uLogoRot.value.setFromMatrix4(this.m4);
    const beat = this.kickE * inten;
    this.uLogoScale.value = L.size * this.aspect * dist / L.focal * (1 + (0.06 - 0.02 * L.size) * beat);
    // the eye looks a little past the lamp: a small lamp wanders about the middle of the picture
    const wander = L.sway * Math.max(0, 0.42 - L.size) * 0.28;
    this.fwd.addScaledVector(this.right, wander * Math.sin(t * 0.23)).addScaledVector(this.up, wander * 0.55 * Math.sin(t * 0.31 + 1)).normalize();
    this.right.addScaledVector(this.fwd, -this.right.dot(this.fwd)).normalize();
    this.up.crossVectors(this.right, this.fwd);
    this.er.copy(this.fwd).negate();
    this.m4.makeBasis(this.right, this.up, this.er);
    this.uCamRot.value.setFromMatrix4(this.m4);
    this.uFocal.value = L.focal;
  }
}
