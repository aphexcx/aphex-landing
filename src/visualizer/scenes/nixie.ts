// Nixie: a divergence meter of five nixie tubes whose cathodes are the Aphex logo's own letters, and the story of
// which world it stands in (story.ts names the chapters):
//   intro      a dark lab bench; a switch clicks; the five tubes strike one by one and flicker through numbers
//   groove     the numbers roll on the beat; a tube lands on its letter, holds it, loses it again; equations write
//              themselves in the air, and the board behind is full of them
//   breakdown  inside the glass: wires and numbers stand around us like a forest, equations drift by like smoke
//   build      the numbers race; every bar more tubes light up behind the five
//   drop       the tubes lock and the lab is gone: another world, five giant letters burning in its sky
//   peak       tubes without end, out to the horizon, in patterns that roll on the beat under the letters; when it goes
//              on we climb high over them and go down among them, the second time the ground closes over us
//              (the word is part of it: we look down and leave it behind, it sets behind the tubes and rises again, and
//              the second time its letters give their places to numbers for a while)
//   outro      back at the bench, with stars where the wall was; the five glow low and tick slowly
//
// Grown from 'NIXIE' by objreader, shadertoy.com/view/NfSyWz. Its Cube A and Buffers A and B, which decode the
// handwritten equations, run as they are (the end of this file); pass D makes a sheet of them that everything here
// writes with. The Image pass is the far picture (the board, the sky, the letters). The tubes, the bench, the wires and
// the equations stand in front of it as meshes, seen by one camera. Each tube is traced inside its own cylinder: glass,
// anode mesh, ten cathodes one behind the other, the lit one in its glow.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Frame, Moves, OwnStory, U } from '../scene';
import { Stock } from '../stock';
import { STORY_AT_REST, Story } from '../story';
import { LETTERS, LETTER_CENTERS, LOGO_WIDTH } from '../logo';
import { Burning, FIRE_AT, WordFire } from './fire';
import { ShadertoyScene } from './shadertoy-kit';
import { NixieHint } from './nixie-hint';

/** Letter centres in logo space (the logo spans x -1..1), for the cathodes. */
const LC = LETTER_CENTERS.map(function (c) { return c / (LOGO_WIDTH / 2); });

/** Half a texel of the logo's distance field (512 wide over the logo's 2 units), in logo units. */
const HALF_TEXEL = 1 / 512;
/**
 * Each letter's x range for its distance-field lookup, as (lo, hi) pairs relative to its centre: the
 * letter's box (0.203 each side) cut to the texture, half a texel in from its edges, so the lookup never
 * leaves the texture (where clamp-to-edge would repeat the border texel).
 */
export const LETTER_X: number[] = [];
LC.forEach(function (c) {
  LETTER_X.push(Math.max(-0.203, -1 + HALF_TEXEL - c), Math.min(0.203, 1 - HALF_TEXEL - c));
});

function clamp01(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x; }
function smooth(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
/** 0 before a, 1 after b, smooth between. */
function ramp(x: number, a: number, b: number): number { return smooth((x - a) / (b - a)); }
function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
function mod(a: number, n: number): number { return ((a % n) + n) % n; }
function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

// ---- Its own exit and entrance: the tubes' power ----

/**
 * Its own exit and entrance (transitions-interface.md): the tubes' power. Leaving, the tubes go out one by one, right
 * to left, each cathode's glow drawing back from the plate to its wire and dying there, and everything they light goes
 * with them: the room, the letters in the sky, the field from the horizon in, the forest. Leaving at a phrase each tube
 * scrambles off its letter as it goes out. Coming in they strike left to right: gently, the glow catching on the wire
 * and filling the plate, into a breakdown; at a return or a phrase each tube rolls through its digits and lands on its
 * letter; on a drop all five strike on the kick, scrambling, and land in the beat.
 */
export const MOVES: Moves = {
  exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  arrive: {
    drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' },
    return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' },
  },
};

/**
 * How the tubes' power goes or comes, by the move: 'down' out (no roll), 'scramble' out (each tube scrambles off
 * its letter as it dies), 'warm' in (no roll), 'strike' in (each rolls and lands, one at a time), 'slam' in (all
 * strike at once, scrambling, landings staggered in the beat).
 */
export type PowerStyle = 'down' | 'scramble' | 'warm' | 'strike' | 'slam';

export function powerStyle(f: Pick<Frame, 'exit' | 'moment'>): PowerStyle {
  if (f.exit > 0) return f.moment === 'phrase' ? 'scramble' : 'down';
  return f.moment === 'drop' ? 'slam' : f.moment === 'break' ? 'warm' : 'strike';
}

/** One tube in a move: glow power (0 cold to 1), plate fill (0 to 1), whether it rolls, its landing flash. */
export interface TubePower { pow: number; fill: number; roll: boolean; hit: number; on: boolean }

/** A tube's stutter as its neon catches or dies: a deterministic flicker on the show's clock (about 15 Hz). */
function stutter(t: number, i: number): number { return hash(Math.floor(t * 15) * 0.37 + i * 1.7); }

/**
 * Tube i's power in a move, a pure function of q (1 = the usual picture, 0 = cold: the exit is 1 - exit, the
 * entrance arrive), so a change that runs back undoes it frame for frame. The tubes come on left to right and go
 * out right to left: one layout of windows in q serves both. At q = 1 every tube is exactly as usual
 * (pow = fill = 1, no roll, no flash, on). Writes into `o` (nothing allocated).
 */
export function tubePower(style: PowerStyle, q: number, i: number, t: number, o: TubePower): TubePower {
  if (q >= 1) { o.pow = 1; o.fill = 1; o.roll = false; o.hit = 0; o.on = true; return o; }
  q = q > 0 ? q : 0;
  if (style === 'slam') {
    // all five strike on the kick (staggered by a frame or two), scrambling; they land one after another
    const s = smooth((q - i * 0.025) / 0.2);
    const land = 0.5 + i * 0.09;
    o.pow = s;
    o.fill = q >= land ? 1 : 0;
    o.roll = q > i * 0.025 && q < land;
    o.hit = 0; // the drop's flash is the bang
    o.on = q >= land;
    return o;
  }
  if (style === 'down' || style === 'warm') {
    // overlapping windows: a slow cascade. The glow catches on the wire first and the plate fills after it
    // (going out, the plate empties first and the glow dies on the wire), stuttering while it is partial.
    const a = i * 0.14;
    const l = Math.min(1, Math.max(0, (q - a) / 0.44));
    const g = smooth(l / 0.6);
    const s = Math.min(1, l / 0.6);
    o.pow = g * (1 - 0.4 * 4 * s * (1 - s) * stutter(t, i));
    o.fill = smooth((l - 0.35) / 0.65);
    o.roll = false;
    o.hit = 0;
    o.on = l >= 1;
    return o;
  }
  // 'strike' and 'scramble': windows in a row, so at most one tube rolls at a time and the rest read as letters
  const a = 0.04 + i * 0.18, land = a + 0.18;
  const l = Math.min(1, Math.max(0, (q - a) / 0.18));
  const s = Math.min(1, l / 0.5);
  o.pow = smooth(s) * (1 - 0.35 * 4 * s * (1 - s) * stutter(t, i));
  o.fill = l >= 1 ? 1 : 0;
  o.roll = l > 0 && l < 1;
  // coming in, the tube flashes as its cathode lands on its letter (up over the last bit of its roll, down
  // after); the last lands at 0.94 and its flash is gone at q = 1
  o.hit = style === 'strike'
    ? (q < land ? smooth((q - land + 0.03) / 0.03) : 1 - smooth((q - land) / 0.06)) * 0.8
    : 0;
  o.on = l >= 1;
  return o;
}

// ---- The story: what each chapter asks for ----

/** Between two of the five tubes (a tube's glass has radius 1), and the top of the box they stand on. */
const HX = 2.4;
const HY = 0.95;
/** The field: between two columns, between two rows, how many of each, and where its first row stands. */
export const FX = 3.7, FZ = 4.6;
const COLS = 91, ROWS = 96;
const FIRST = 29.6; // rows stand at FIRST - k * FZ: one of them just behind the five
const HORIZON = 420; // as far out as a tube burns; from there the floor carries their light on to the horizon
/** Where the board hangs behind the bench, and where the letters burn behind the field. */
const WALL = -14, SKY = -150;
/** The beat and the rows flown are counted round this: a whole number of turns for every pattern (2, 9, 12, 16, 32, 64). */
const ROUND = 4608;

/**
 * The numbers one frame of the picture is made of. A chapter asks for them (lookOf); on a change the picture goes
 * from what was on screen to what is asked for over a few beats, never past either, so any chapter follows any other with
 * no jump, and only a drop cuts.
 */
export const LOOK_KEYS = [
  'lab',    // the room's light on the box, the instruments and the bench
  'bench',  // the box and the instruments: standing (1) or sunk into the bench (0)
  'wall',   // the board behind the bench
  'work',   // how much of it is written
  'stars',  // the sky in the wall's place (outro)
  'hero',   // the five tubes on their box: shown
  'gone',   // how far they have been left behind (world units toward us)
  'glow',   // how bright the tubes burn
  'race',   // how fast the numbers run: 0 on the beat, 1 too fast to read
  'air',    // equations writing themselves in the air
  'inside', // inside the glass
  'again',  // the second time round: the forest burns in the night's colours, and the letters stand in it
  'deep',   // how far we have come in there: past the ten great numbers from the 9 to the 0, and more and more wires burn
  'rows',   // how far out the field of tubes stands and burns (world units from the five)
  'wave',   // how hard the patterns roll over it
  'hush',   // the breath before the drop: the field goes dark and only the five burn
  'fold',   // how far the world folds up at its sides
  'world',  // the other world's sky and floor
  'word',   // the letters in the sky: burning
  'wide',   // their width, as a share of the screen's
  'fly',    // how fast we fly over the field (world units a beat)
  'split',  // how much of the page's colour split it takes
  'swap',   // the night's two colours: 1 the other way round (after a second drop)
  'warm',   // the gas: 1 neon's own orange, 0 the colour of the night
  'bare',   // where the ground has folded up: how far the tubes before the word go out for it (0: they stand before it)
  'near',   // how far we are down between two rows of tubes: the camera strays less, and those beside us burn steadily
  'lift', 'sink', 'down', 'px', 'py', 'pz', 'tx', 'ty', 'tz', 'fov', 'roll', // the camera: how far the word has risen with it, how far it has set behind the field, how far we look down on the figures, its place, what it looks at, its lens, its lean
] as const;
export type LookKey = typeof LOOK_KEYS[number];
export type Look = { [K in LookKey]: number };
/** The camera's keys: a new phrase moves only these. */
const CAMERA_KEYS: LookKey[] = ['lift', 'sink', 'down', 'px', 'py', 'pz', 'tx', 'ty', 'tz', 'fov', 'roll'];

export function emptyLook(): Look {
  const o = {} as Look;
  for (let i = 0; i < LOOK_KEYS.length; i++) o[LOOK_KEYS[i]] = 0;
  return o;
}

type Shot = [number, number, number, number, number, number, number, number]; // px py pz tx ty tz fov roll
/** At the bench, one per phrase. The five are about half the picture wide: small, till the drop. */
const LAB_SHOTS: Shot[] = [
  [0, 3.4, 25, 0, 3.3, 0, 32, 0],               // from the front
  [-13.5, 2.3, 17.5, 0.3, 3.1, -1.5, 34, 0.02], // low, along the row from the left
  [9.5, 9.6, 19.5, 0.3, 2.3, -0.8, 33, -0.02],  // from above, on the right
  [6.6, 2.9, 14.6, -1.6, 3.2, -2.0, 38, 0],     // close, past the last tube
  [0, 1.5, 17.5, 0, 3.9, -3, 42, 0],            // from the bench, looking up at them
  [-8.6, 5.2, 18.5, -1.4, 3.2, -1.5, 36, -0.015], // over the oscilloscope's shoulder
];
/** Over the field, one per phrase: high enough to see the patterns, low enough for the letters to stand over us. */
const WORLD_SHOTS: Shot[] = [
  [0, 13.5, 27, 0, 23.5, SKY, 46, 0],
  [1.6, 8.2, 26, -3, 28, SKY, 50, 0.035],
  [-30, 16, 22, -6, 20, SKY, 44, -0.05],
  [26, 11.4, 26, 6, 25, SKY, 47, 0.045],
];
/**
 * A peak that goes on: after its first two phrases it travels, a new view of the field every three phrases, round and round.
 * A view: from where to where the camera drifts while it lasts, the word's width, how far it has risen, how much further
 * the ground has folded up than the chapter has it by itself, whether it is down between two rows; and what takes the word
 * away for a while: 'down', the camera looks down on the figures and leaves it behind over the picture's upper edge;
 * 'set', it sets behind the field like the sun, and rises again.
 */
interface View { from: Shot; to: Shot; wide: number; lift: number; fold: number; near: number; away?: 'down' | 'set' }
const FIRST_LOOK = 32, STAY = 48, TRAVEL = 14, LEAST = 30.5; // LEAST: with fewer beats to go no new view begins, it would be over as we come there
/** The first time: high over the field, where the patterns are figures; down between two rows, the tubes taller than we, the word going down behind them; home. */
const VIEWS: View[] = [
  { from: [-14, 29, 27, 3, 27, SKY, 58, 0.03], to: [16, 44, 22, -5, 32, SKY, 60, -0.03], wide: 0.62, lift: 33, fold: 0.05, near: 0, away: 'down' },
  { from: [FX / 2, 2.4, 24, 3, 32, SKY, 60, 0], to: [FX / 2, 1.5, 24, 0, 38, SKY, 64, 0], wide: 0.48, lift: 58, fold: 0.3, near: 1, away: 'set' },
  { from: [0, 13.5, 27, 0, 23.5, SKY, 46, 0], to: [-14, 10, 24, -4, 25, SKY, 48, -0.03], wide: 0.83, lift: 0, fold: 0.3, near: 0 },
];
/** The second time: the ground closes over us and the word burns at the tunnel's end; low between two rows with tubes hanging over us; from the valley's side, across it. */
const VIEWS_AGAIN: View[] = [
  { from: [0, 26, 26, 0, 40, SKY, 60, 0], to: [0, 44, 20, 0, 50, SKY, 66, 0], wide: 0.46, lift: 38, fold: 0.73, near: 0 },
  { from: [-FX / 2, 2.4, 24, -3, 34, SKY, 62, 0], to: [-FX / 2, 1.5, 24, 0, 40, SKY, 66, 0], wide: 0.46, lift: 60, fold: 0.73, near: 1 },
  { from: [-64, 40, 26, 30, 34, SKY, 56, -0.05], to: [-46, 52, 16, 18, 42, SKY, 58, -0.05], wide: 0.56, lift: 38, fold: 0.25, near: 0 },
];
/** Which view a peak is in, counted from 0; -1 in its first two phrases, and where it ends too soon after them. */
export function viewNo(s: Readonly<Story>): number {
  const b = s.beatsIn;
  if (s.chapter !== 'peak' || !(b >= FIRST_LOOK)) return -1;
  const n = Math.floor((b - FIRST_LOOK) / STAY);
  return s.beatsLeft !== null && b + s.beatsLeft - FIRST_LOOK - n * STAY < LEAST ? n - 1 : n;
}
/** How far the word is away in a view, `into` beats after it began: [it goes from, is gone by, comes back from, is whole again by]. All of it inside the least a view lasts, but for the sun's rise. */
const DOWN = [10, 19, 26, 35], SET = [11, 25, 32, 45];
function awayBy(at: number[], into: number): number { return ramp(into, at[0], at[1]) * (1 - ramp(into, at[2], at[3])); }
/** How far a view has drifted, x of its time gone: held longer than that it goes on slower and slower, never past a quarter more. */
function drift(x: number): number { return x <= 1 ? x : 1.25 - 0.25 * Math.exp((1 - x) * 4); }
/** A long peak at beat b, in view n: on the way there from the one before, and then drifting on. */
function travel(o: Look, list: View[], n: number, b: number, long: number | null): void {
  const next = list[n % list.length], last = n > 0 ? list[(n - 1) % list.length] : null, into = b - FIRST_LOOK - n * STAY, k = ramp(into, 0, TRAVEL);
  aim(o, last ? last.from : WORLD_SHOTS[0]);
  if (last) toward(o, last.to, drift(1 + into / STAY));
  toward(o, next.from, k);
  // the drift of the new view, as much of it as we have come there
  const x = drift(into / STAY) * k;
  o.px += (next.to[0] - next.from[0]) * x; o.py += (next.to[1] - next.from[1]) * x; o.pz += (next.to[2] - next.from[2]) * x;
  o.tx += (next.to[3] - next.from[3]) * x; o.ty += (next.to[4] - next.from[4]) * x; o.fov += (next.to[6] - next.from[6]) * x; o.roll += (next.to[7] - next.from[7]) * x;
  o.lift = lerp(last ? last.lift : 0, next.lift, k);
  o.wide = lerp(last ? last.wide : o.wide, next.wide, k);
  o.fold += lerp(last ? last.fold : 0, next.fold, k);
  o.near = lerp(last ? last.near : 0, next.near, k);
  const lasts = long === null ? 1e9 : long - FIRST_LOOK - n * STAY; // the word goes only where the view lasts until it is back
  if (next.away === 'down' && lasts > DOWN[3]) { o.down = awayBy(DOWN, into); o.ty -= 112 * o.down; }
  if (next.away === 'set' && lasts > SET[3]) o.sink = awayBy(SET, into);
}
const SWITCH: Shot = [7.2, 1.5, 10.4, 4.9, 0.95, 1.4, 27, 0];   // the switch on the box, before it clicks
const GLASS: Shot = [0, 2.95, 2.3, 0, 2.9, -4, 62, 0];          // against the middle tube's glass, going in
const RISE: Shot = [0, 12.2, 31, 0, 4.6, -16, 38, 0];           // over the five, the rows behind them in sight
const LOW: Shot = [0, 3.7, 19.5, 0, 3.5, -2, 35, 0];            // before the five, as the race begins
const UNDER: Shot = [0, 7.4, 25.5, 0, 25, SKY, 48, 0];           // under the letters, on the drop
const NIGHT: Shot = [0, 2.6, 26, 0, 6.2, 0, 34, 0];             // the bench under the stars

function aim(o: Look, a: Shot): void {
  o.px = a[0]; o.py = a[1]; o.pz = a[2]; o.tx = a[3]; o.ty = a[4]; o.tz = a[5]; o.fov = a[6]; o.roll = a[7];
}
function toward(o: Look, b: Shot, k: number): void {
  o.px = lerp(o.px, b[0], k); o.py = lerp(o.py, b[1], k); o.pz = lerp(o.pz, b[2], k);
  o.tx = lerp(o.tx, b[3], k); o.ty = lerp(o.ty, b[4], k); o.tz = lerp(o.tz, b[5], k);
  o.fov = lerp(o.fov, b[6], k); o.roll = lerp(o.roll, b[7], k);
}
function shotOf(list: Shot[], n: number): Shot { return list[mod(n, list.length)]; }
/** Which of its shots a chapter is in: a new one each phrase, where it has any (the intro after its first bars; a long peak travels instead). */
function shotNo(s: Readonly<Story>, variant: number, view: number): number {
  const v = Math.floor(variant) || 0;
  if (view >= 0) return -1;
  return s.chapter === 'groove' || s.chapter === 'peak' || (s.chapter === 'intro' && s.beatsIn >= 24) ? v : 0;
}

/** How far a build has come, in steps: every bar more tubes light up, over the bar's first beat and a half. */
export function climb(s: Pick<Story, 'p' | 'beatsIn' | 'beatsLeft'>, lateBar = 0): number {
  const len = s.beatsLeft === null ? 0 : s.beatsIn + s.beatsLeft;
  if (!(len >= 8)) return clamp01(s.p); // the length is not known, or too short for bars: as far as the build itself says
  const bars = len / 4, b = Math.max(0, s.beatsIn + lateBar), bar = Math.floor(b / 4);
  return clamp01((bar + smooth((b - bar * 4) / 1.5)) / bars);
}

/**
 * What a chapter looks like, from the story alone (and the phrase, for the camera): no memory, so a jump into the
 * middle of a chapter shows its middle. `late`, `lateBar`: what brings the chapter's count onto the music's beats and bars
 * (0 where it began on one, as a deck's map has it; the microphone's need not). `view`: the view a long peak is in.
 */
export function lookOf(s: Readonly<Story>, variant: number, o: Look, late = 0, lateBar = 0, view = viewNo(s)): Look {
  const b = Math.max(0, s.beatsIn), onBeat = Math.max(0, b + late), again = s.drops > 0, shot = shotNo(s, variant, view);
  o.lab = 1; o.bench = 1; o.wall = 1; o.stars = 0; o.hero = 1; o.gone = 0; o.split = 0.4; o.glow = 1; o.race = 0; o.air = 0; o.inside = 0; o.deep = 0; o.again = again ? 1 : 0;
  o.rows = 0; o.wave = 0; o.hush = 0; o.fold = 0; o.swap = 0; o.work = 1; o.world = 0; o.word = 0; o.wide = 0.95; o.fly = 0; o.warm = 1; o.bare = 1; o.near = 0; o.lift = 0; o.sink = 0; o.down = 0;
  switch (s.chapter) {
    case 'intro': {
      // the switch clicks on beat 4; the tubes strike from there (tubeStrike); the room comes up with them
      o.lab = 0.45 + 0.55 * ramp(onBeat, 4, 12);
      o.work = 0.3;
      o.wall = 0.10 + 0.75 * ramp(b, 6, 16);
      o.glow = 0.8;
      aim(o, SWITCH);
      toward(o, shotOf(LAB_SHOTS, shot), ramp(b, 4.5, 15));
      break;
    }
    case 'groove':
      o.air = 1;
      o.work = 0.3 + 0.7 * clamp01(s.p); // the board fills as long as it goes on
      aim(o, shotOf(LAB_SHOTS, shot));
      break;
    case 'breakdown': {
      // down into the glass: the camera goes to the tube and through it, and the forest comes up round us
      const k = ramp(b, 0, 9);
      o.inside = ramp(b, 6, 9.5);
      // the great numbers set off, softly, when the forest is there to be seen, and reach the 0 at the end
      const x = Math.max(0, b - 7), seen = x < 2 ? x * x / 4 : x - 1;
      o.deep = clamp01(s.p * seen / Math.max(seen + 8 * (1 - s.p), 1e-6));
      o.lab = o.wall = o.hero = 1 - ramp(b, 5.5, 8.5);
      o.air = 1 - ramp(b, 2, 7);
      if (again) { // from the other world: the field burns down as we sink into it
        o.lab = o.wall = o.bench = 0;
        o.air = 0;
        o.split = 0.35;
        o.world = 1 - ramp(b, 4, 9);
        o.word = 1 - ramp(b, 0, 6);
        o.rows = lerp(HORIZON, 0, ramp(b, 0, 9));
        o.wide = 0.62;
        o.warm = 0;
        o.hero = 0;
        aim(o, WORLD_SHOTS[1]);
      } else aim(o, LAB_SHOTS[0]);
      toward(o, GLASS, k);
      break;
    }
    case 'build': {
      // out of the glass again if we were inside, and the race is on
      const up = climb(s, lateBar), p = clamp01(s.p);
      o.inside = s.from === 'breakdown' ? 1 - ramp(b, 0.5, 3.5) : 0;
      o.deep = 1;
      o.race = 0.35 + 0.65 * p;
      o.glow = 1 + 0.25 * p;
      o.lab = again ? 0 : 1 - ramp(p, 0.05, 0.45);
      o.bench = again ? 0 : 1 - ramp(p, 0.08, 0.4);
      o.wall = again ? 0 : 1 - ramp(p, 0, 0.22);
      o.air = again ? 0 : 1 - ramp(p, 0, 0.3);
      o.rows = 2 + 150 * up * (0.35 + 0.65 * up);
      o.wave = 0.25 + 0.5 * p;
      if (s.toDrop !== null) o.hush = 1 - ramp(s.toDrop, 0.35, 1.5); // only where the drop's beat is known
      if (again) { // the second time the ground begins to fold up round them
        o.fold = 0.6 * up;
        o.warm = 0;
      }
      o.world = 0.32 * ramp(p, 0.15, 1); // over them another sky begins to show
      o.split = 0.6;
      if (s.from === 'breakdown') { aim(o, GLASS); toward(o, LOW, ramp(b, 0, 6)); } else aim(o, LOW);
      toward(o, RISE, ramp(p, 0.1, 1));
      break;
    }
    case 'drop':
      // the lab is gone on the beat; the field lights up under the ring that runs out from the hit
      o.lab = o.wall = o.bench = 0;
      o.hero = 1 - ramp(b, 2, 4);
      o.gone = 7 * Math.min(b, 6);
      o.world = 1; o.word = 1;
      o.glow = 1.15;
      o.rows = Math.min(HORIZON, 16 + 26 * b + 1.1 * b * b);
      o.wave = 0.5 + 0.5 * ramp(b, 4, 8);
      o.fold = s.drops > 1 ? 0.6 + 0.4 * ramp(b, 0, 10) : 0;
      o.swap = s.drops > 1 ? 1 : 0;
      o.fly = 5.2;
      o.split = 0.45;
      o.warm = 1 - ramp(b, 0.5, 6);
      aim(o, UNDER);
      toward(o, WORLD_SHOTS[0], ramp(b, 7, 16) * 0.55);
      break;
    case 'peak':
      o.lab = o.wall = o.hero = o.bench = 0;
      o.world = 1; o.word = 1;
      o.split = 0.35; // a field of small lights: the split would tear every one of them in three
      o.wide = 0.95 - 0.12 * ramp(b, 0, 8);
      o.glow = 1.1;
      o.rows = HORIZON;
      o.wave = 1.5;
      o.fold = s.drops > 1 ? 1 : 0.42 * clamp01(s.p); // as long as it goes on the ground curls up at its sides
      o.swap = s.drops > 1 ? 1 : 0;
      o.fly = 4.2;
      o.warm = 0;
      if (view < 0) aim(o, shotOf(WORLD_SHOTS, shot)); else travel(o, s.drops > 1 ? VIEWS_AGAIN : VIEWS, view, b, s.beatsLeft === null ? null : b + s.beatsLeft);
      // the second time the tubes of the closing tunnel stand before the word for a while, then those before it go out
      if (s.drops > 1) o.bare = 1 - ramp(b, 16, 20) * (1 - ramp(b, 52, 64));
      break;
    case 'outro':
      o.lab = 0.55; o.wall = 0; o.stars = 1;
      o.split = 0.12; // the stars are too fine to be torn into colours
      o.glow = 0.46;
      o.air = 0.55;
      aim(o, NIGHT);
      o.pz += 7 * (1 - 1 / (1 + b / 48)); // it draws back for as long as it holds, slower and slower
      break;
  }
  return o;
}

/** Over how many beats the picture runs from what was on screen to the new chapter's. A drop cuts. */
export const GLIDE: { [K in Story['chapter']]: number } = { intro: 6, groove: 6, breakdown: 5, build: 4, drop: 0, peak: 6, outro: 6 };
const SHOT_GLIDE = 8;
/** A way back of no more than this many beats inside a chapter is a deck's loop: the picture holds. */
const LOOP = 8.5;
/** And a way ahead of more than this in one frame is a jump. */
const AHEAD = 1.5;
/** The drop's hit, the cut and the flash, is good for this long after its beat (beats): at 138 BPM the decks' clock says a drop 0.18 to 0.25 late. */
const HIT = 0.5;
/** A drop entered later than that (a deck cued into it, a loop over its end) has no hit to cut on: it glides, fast, and nothing flashes. */
const DROP_GLIDE = 3;

// ---- What the five tubes show ----

/**
 * The groove's sixteen bars: which tubes stand on their letter. One lands at a time; the whole word stands in every
 * eighth bar.
 */
const FOUND: number[][] = [
  [1, 0, 0, 0, 0], [1, 0, 0, 1, 0], [0, 0, 1, 1, 0], [0, 0, 1, 1, 1], [0, 1, 1, 0, 1], [1, 1, 1, 0, 1], [1, 1, 0, 1, 1], [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 1], [0, 1, 0, 0, 1], [0, 1, 0, 1, 1], [0, 1, 1, 1, 0], [1, 1, 1, 0, 0], [1, 0, 1, 1, 0], [1, 1, 1, 1, 0], [1, 1, 1, 1, 1],
];
/** One tube's face: the digit (10 + i: its letter), the one before, how far it has turned to the new one, how blurred
 *  the race is, and the flash of a cathode that has just landed on its letter. */
export interface Face { now: number; was: number; mix: number; blur: number; hit: number }

/** The digit tube i shows in step k of a row of numbers: never the same twice running. */
function digitAt(k: number, i: number): number { return mod(Math.floor(hash(mod(k, 8192) * 1.37 + i * 17.3) * 9) + k, 10); }

/** A roll through numbers, from step k on, `x` 0..1 through it: it runs, slows and lands on `to`. */
function rollTo(o: Face, x: number, k: number, i: number, was: number, to: number): void {
  x = Math.max(0, x); // before its turn it shows what it showed
  if (x >= 1) { o.now = to; o.was = to; o.mix = 1; o.blur = 0; return; }
  const n = 5, y = (1 - (1 - x) * (1 - x)) * n, j = Math.floor(y);
  o.now = j >= n - 1 ? to : digitAt(k * 7 + j, i + 40);
  o.was = j === 0 ? was : digitAt(k * 7 + j - 1, i + 40);
  o.mix = smooth((y - j) / 0.6);
  o.blur = 0.6 * (1 - x);
}

/**
 * What tube i shows, from the story and the music's own beat (never the scene's count), so a jump shows the right face.
 * `beat` is the music's position in beats, `raced` how many numbers the build's race has run through.
 */
export function faceOf(s: Readonly<Story>, beat: number, race: number, i: number, o: Face, raced: number): Face {
  const k = Math.floor(beat), ph = beat - k, letter = 10 + i;
  o.hit = 0; o.blur = 0; o.mix = 1;
  switch (s.chapter) {
    case 'drop': case 'peak':
      o.now = o.was = letter;
      o.hit = s.chapter === 'drop' ? Math.exp(-s.beatsIn * 1.6) : 0;
      return o;
    case 'groove': {
      const bar = Math.floor(k / 4), row = FOUND[mod(bar, FOUND.length)][i], before = FOUND[mod(bar - 1, FOUND.length)][i];
      const inBar = beat - bar * 4;
      if (row && before) { o.now = o.was = letter; return o; }
      if (row) { // it lands on its letter in the bar's first beat
        rollTo(o, inBar / 0.75, bar, i, digitAt(k - 1, i), letter);
        if (inBar >= 0.75) o.hit = Math.exp(-(inBar - 0.75) * 2.4);
        return o;
      }
      // on the beat, one tube after the other
      rollTo(o, (ph - i * 0.05) / 0.4, k, i, inBar < 1 && before ? letter : digitAt(k - 1, i), digitAt(k, i));
      return o;
    }
    case 'intro': case 'breakdown': case 'outro': {
      // slowly: one tube a beat, the others stand. In the outro they stand on their letters
      const mine = s.chapter === 'outro' ? mod(Math.floor(k / 4) * 2, 5) === i : mod(k, 5) === i;
      if (s.chapter === 'outro') {
        const last = mod(k, 4) === 3;
        if (!mine) { o.now = o.was = letter; return o; }
        rollTo(o, ph / 0.5, k, i, mod(k, 4) === 0 ? letter : digitAt(k - 1, i), last ? letter : digitAt(k, i));
        return o;
      }
      const turn = Math.floor((k - i) / 5); // how often it has turned
      if (mine) rollTo(o, ph / 0.5, k, i, digitAt(turn - 1, i), digitAt(turn, i)); else o.now = o.was = digitAt(turn, i);
      return o;
    }
    default: { // build: they race. Faster than a frame can show, the numbers run into each other
      const y = raced + i * 0.37, j = Math.floor(y);
      o.now = digitAt(j, i); o.was = digitAt(j - 1, i);
      o.mix = lerp(smooth((y - j) / 0.5), 0.5, race * 0.8);
      o.blur = 0.25 + 0.75 * race;
      return o;
    }
  }
}

/**
 * How much of its letter the word in the sky has at tube i. The second time round it is a meter once more, as on the bench:
 * in the peak's second phrase one letter after another goes out and numbers run in their places, and they come back one by one.
 */
const OUT_AT = [18, 16, 20, 17, 19], BACK_AT = [27, 30, 28, 31, 29];
export function skyLetter(s: Readonly<Story>, i: number, late = 0): number {
  const b = s.beatsIn + late;
  if (s.chapter !== 'peak' || s.drops < 2 || (s.beatsLeft !== null && s.beatsIn + s.beatsLeft < 32)) return 1;
  return 1 - ramp(b, OUT_AT[i], OUT_AT[i] + 0.8) * (1 - ramp(b, BACK_AT[i], BACK_AT[i] + 0.8));
}

/** How far tube i has struck in the intro: cold until the switch clicks on beat 4, then one on every second beat. */
export function tubeStrike(s: Readonly<Story>, i: number, t: number, late = 0): number {
  if (s.chapter !== 'intro') return 1;
  const x = clamp01((s.beatsIn + late - 4 - i * 2) / 1.5);
  return smooth(x) * (1 - 0.5 * 4 * x * (1 - x) * stutter(t, i));
}

// ---- The driver ----

/** The most of its own flashes: one in two seconds, whatever a deck does with a loop on the drop. */
const FLASH_REST = 2;

/** The scene's own state: what is on screen, the glide to what the story asks for, the flight. Fills the uniforms. */
export class NixieDriver {
  bloom = 0.15;
  readonly look = emptyLook();   // what is on screen
  private want = emptyLook();    // what the story asks for
  private was = emptyLook();     // what was on screen as the chapter (for the camera: the shot) changed
  private way = 1;               // how far from there to here (0..1), and over how many beats
  private span = 1;
  private pan = 1;               // the camera's own way: a new shot begins it anew
  private panSpan = 1;
  private far = 0;               // the furthest beat of this chapter shown yet: a deck's loop holds the picture there
  private toldP = 0;
  private late = 0;
  private lateBar = 0;
  private told: Story = Object.assign({}, STORY_AT_REST);
  private chapter: Story['chapter'] | '' = '';
  private shot = 0;
  private view = -1;             // the view a long peak is in
  private lightsLast = false;    // the picture went to one of those views: settled as it set off, a view that begins on the way changes nothing
  private length: number | null = null; // the chapter's, as it was last told
  private tp: TubePower = { pow: 1, fill: 1, roll: false, hit: 0, on: true };
  private face: Face = { now: 0, was: 0, mix: 1, blur: 0, hit: 0 };
  private struck = [1, 1, 1, 1, 1]; // how far each tube has struck, without the chapter's low glow
  private click = 1;
  private held = [0, 0, 0, 0, 0]; // what each tube showed as the chapter changed, and how many beats ago that was
  private rolled = 99;
  private raced = 0;             // how many numbers the race has run through
  private hush = 0;
  private heard = -1;            // where in its chapter the story was a frame ago
  private voice = 0;
  private lvl = 0;
  private lastT = 0;
  private lastBeat = NaN;
  private lastTravel = NaN;
  private scroll = 0;            // how far we have flown over the field (world units)
  private drift = 0;             // inside the glass: how far the forest has gone by
  private haze = 0;              // slow time: smoke, clouds, stars
  private flashAt = -1e9;
  private ring = 99;             // beats since the last hit
  private pattern = 0;
  private patternWas = 0;
  private patternAt = -1e9;
  aspect = 16 / 9;

  readonly uniforms = {
    uNxLvl: { value: 0 },
    uNxFace: { value: [0, 1, 2, 3, 4].map(function () { return new THREE.Vector4(0, 0, 1, 0); }) },
    uNxHit: { value: [0, 0, 0, 0, 0] },
    // each tube's glow power and plate fill, and the light the tubes give the room (all 1 while no own move plays)
    uNxPow: { value: [1, 1, 1, 1, 1] },
    uNxFill: { value: [1, 1, 1, 1, 1] },
    uNxRoom: { value: 1 },
    uNxLC: { value: LC.slice() },
    uNxLX: { value: LETTER_X.slice() },
    uNxTime: { value: 0 },                          // slow time
    uNxBeat: { value: new THREE.Vector4() },        // the music's beat (whole, wrapped), its part, the bar's beat, its pulse
    uNxSet: { value: new THREE.Vector4(1, 1, 0, 0) },   // the room's light, the five shown, the other world, inside
    uNxFar: { value: new THREE.Vector4(1, 0, 0, 0.95) },// the board, the stars, the letters' fire, their width
    uNxField: { value: new THREE.Vector4() },       // whole rows flown, the part of one, how far out it burns, its light
    uNxFold: { value: 0 },                          // how far the other world folds up at its sides
    uNxLift: { value: 0 },                          // how far the word has risen
    uNxSink: { value: 0 },                          // how far it has set behind the field
    uNxSky: { value: [0, 1, 2, 3, 4].map(function () { return new THREE.Vector4(0, 0, 1, 1); }) }, // each of its letters: the number in its place, the one before, how far between, how much of the letter is there
    uNxBare: { value: 1 },                          // how far the tubes before the word go out for it
    uNxNear: { value: 0 },                          // how far we are down between two rows
    uNxPat: { value: new THREE.Vector4() },         // the pattern, the one before, how far between, how hard
    uNxRing: { value: new THREE.Vector2(0, 0) },    // the drop's ring: how far it has run, how bright it is
    uNxWarm: { value: 1 },
    uNxAir: { value: new THREE.Vector4() },         // equations in the air: how much, the beat they are timed by, how deep inside we are, race
    uNxIn: { value: new THREE.Vector4() },          // inside: how far gone by, slow beats, the second time (1), a voice
    uNxFlash: { value: 0 },
    uNxClick: { value: 0 },                         // the switch: 0 up, 1 thrown
    uNxHero: { value: new THREE.Vector3(HX, HY, 0) },
    uNxBench: { value: 1 },
    uNxSwap: { value: 0 },
    uNxWork: { value: 1 },                          // how much of the board is written
    uNxCamP: { value: new THREE.Vector3(0, 3, 25) },
    uNxCamX: { value: new THREE.Vector3(1, 0, 0) },
    uNxCamY: { value: new THREE.Vector3(0, 1, 0) },
    uNxCamZ: { value: new THREE.Vector3(0, 0, -1) },
    uNxPx: { value: 0.001 },
    uNxInCam: { value: new THREE.Matrix4() },
    uNxInEye: { value: new THREE.Vector3() },
    uNxInX: { value: new THREE.Vector3(1, 0, 0) },
    uNxInY: { value: new THREE.Vector3(0, 1, 0) },
    uNxInZ: { value: new THREE.Vector3(0, 0, -1) },
  };
  /** The word's flames: they climb with the kick and with the drop's flash, each letter's with its power. */
  readonly burning: Burning = { t: 0, tall: 0, power: [1, 1, 1, 1, 1], low: 0.3 };
  private lit = [1, 1, 1, 1, 1]; // how much of each letter is in the sky
  readonly camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.3, 1200);
  private inCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.2, 200);

  enter(): void {
    this.lvl = 0;
    this.lastT = 0;
    this.lastBeat = NaN;
    this.lastTravel = NaN;
    this.scroll = this.drift = this.haze = 0;
    this.chapter = '';
    this.shot = 0;
    this.view = -1;
    this.length = null;
    this.way = this.pan = 1;
    this.far = this.toldP = 0;
    this.flashAt = -1e9;
    this.ring = this.rolled = 99;
    this.raced = this.hush = this.voice = 0;
    this.heard = -1;
    this.pattern = this.patternWas = 0;
    this.patternAt = -1e9;
  }

  update(f: Frame): void {
    const a = f.audio, live = f.story || STORY_AT_REST, u = this.uniforms, L = this.look;
    const t = f.t || 0;
    if (t < this.lastT || t === 0) this.enter(); // Frame.t restarts when the director brings the scene back
    this.lastT = t;
    const dt = Math.max(0, Math.min(0.1, f.dt || 0));
    // The bars and phrases are counted on beatIndex, which the page sets to the drop's own downbeat; beatPos runs free
    const run = a && isFinite(a.beatPos) ? a.beatPos : 0, ph = a && isFinite(a.beatPhase) ? clamp01(a.beatPhase) : 0;
    const k = a && isFinite(a.beatIndex) ? Math.floor(a.beatIndex) : 0, beat = k + Math.min(ph, 0.999999);
    const inBar = a && isFinite(a.beatInBar) ? mod(Math.floor(a.beatInBar), 4) : 0; // the grid's own bar: a track may begin with a pickup
    const bpm = a && a.bpm > 0 ? a.bpm : 120, db = dt * bpm / 60;
    const bass = a ? a.bass : 0, intensity = a ? a.intensity : 0.6;
    const variant = Math.floor(f.variant || 0);

    // ---- what the story asks for, and the way there from what is on screen ----
    // A loop of a few beats (a deck's) holds the picture where it is until the music comes by there again; a longer way
    // back is a jump, and the picture goes there as to a new chapter.
    const back = this.far - live.beatsIn, same = this.chapter === live.chapter;
    // Another teller (a deck takes over, or falls silent) counts, and knows the length, in its own way: a jump as well.
    // And so does another length (another deck, a corrected map): the chapter's progress is another then. With no beat left
    // there is none: a scene that is leaving runs its chapter on past its end.
    const length = live.beatsLeft ? live.beatsIn + live.beatsLeft : same ? this.length : null;
    const longer = length !== null && this.length !== null && Math.abs(length - this.length) > 0.5;
    this.length = length;
    const jump = same && (back > LOOP || back < -AHEAD || longer || live.drops !== this.told.drops || live.source !== this.told.source);
    const turn = !same || jump, held = !turn && back > 0;
    Object.assign(this.told, live);
    if (held) {
      this.told.beatsIn = this.far;
      this.told.p = Math.max(this.toldP, live.p);
      if (live.beatsLeft !== null) this.told.beatsLeft = Math.max(0, live.beatsLeft - back);
      if (live.toDrop !== null) this.told.toDrop = Math.max(0, live.toDrop - back);
    }
    this.far = this.told.beatsIn;
    this.toldP = this.told.p;
    const s: Readonly<Story> = this.told;
    // The chapter's own count, brought onto the music's beats and bars. The page's beat slides onto a deck's after it took
    // over, and after a roll: while the story moves this goes along, never faster than the beat
    const off = live.beatsIn - ph, bar = off - inBar, most = turn ? 4 : held || !(live.beatsIn > this.heard) ? 0 : db;
    this.late += Math.max(-most, Math.min(most, Math.round(off) - off - this.late));
    this.lateBar += Math.max(-most, Math.min(most, Math.round(bar / 4) * 4 - bar - this.lateBar));
    // A view begins on its own line, or where the picture jumps to it; between the two nothing changes it
    const view = viewNo(s);
    if (turn) this.lightsLast = view >= 0;
    if (turn || (view > this.view && s.beatsIn - FIRST_LOOK - view * STAY <= AHEAD)) this.view = view;
    lookOf(s, variant, this.want, this.late, this.lateBar, this.view);
    const shot = shotNo(s, variant, this.view), first = this.chapter === '', onHit = s.chapter === 'drop' && live.beatsIn < HIT;
    if (turn || shot !== this.shot) {
      const keys = turn ? LOOK_KEYS : CAMERA_KEYS;
      for (let i = 0; i < keys.length; i++) this.was[keys[i]] = L[keys[i]];
      const cut = first || onHit;
      if (turn) { this.span = cut ? 0 : GLIDE[s.chapter] || DROP_GLIDE; this.way = this.span > 0 ? 0 : 1; }
      this.panSpan = turn ? this.span : SHOT_GLIDE;
      this.pan = this.panSpan > 0 ? 0 : 1;
      if (turn) { // the numbers roll over to the new chapter's (on a drop they lock at once)
        for (let i = 0; i < 5; i++) { const v = u.uNxFace.value[i]; this.held[i] = v.z < 0.5 ? v.y : v.x; }
        this.rolled = cut ? 99 : 0;
      }
      this.chapter = s.chapter;
      this.shot = shot;
    }
    if (this.way < 1) this.way = Math.min(1, this.way + db / this.span);
    if (this.pan < 1) this.pan = Math.min(1, this.pan + db / this.panSpan);
    // the breath before the drop: a deck that loops there lets it out again, over a beat
    const breath = held ? 0 : this.want.hush;
    this.hush = first || onHit ? breath : this.hush + Math.max(-db, Math.min(db * 1.4, breath - this.hush));
    const way = smooth(this.way), pan = smooth(this.pan);
    for (let i = 0; i < LOOK_KEYS.length; i++) {
      // what burns in the sky and on the field goes out first; then the picture goes on
      const n = LOOK_KEYS[i], out = (n === 'word' || n === 'rows') && this.want[n] < this.was[n];
      // and on a cue into one of a long peak's views the word lights up last, when the camera is nearly there
      const last = n === 'word' && !out && this.lightsLast;
      const x = i >= LOOK_KEYS.length - CAMERA_KEYS.length ? pan : out ? smooth(this.way * 1.8) : last ? smooth(this.way * 3 - 2) : way;
      L[n] = x >= 1 ? this.want[n] : lerp(this.was[n], this.want[n], x);
    }

    // ---- the beat ----
    // the page's beat, never its raw kick: in a roll that comes eight times a beat, and light on it would strobe
    const pulse = a ? clamp01(a.beat * intensity) : 0;
    const target = Math.min(1, 0.12 + 0.85 * pulse + 0.2 * bass * intensity);
    this.lvl += (target - this.lvl) * (1 - Math.exp(-dt * (target > this.lvl ? 24 : 4)));
    u.uNxLvl.value = this.lvl * L.glow;
    const low = Math.min(1, L.glow); // a low glow is a tube with less power
    u.uNxBeat.value.set(mod(k, ROUND), ph, inBar, pulse);
    let step = 0;
    if (this.lastBeat === this.lastBeat) { step = run - this.lastBeat; if (!(step > 0 && step < 4)) step = 0; } // a jump moves nothing
    // each beat pushes: it runs ahead on the kick and eases into the next
    const surge = function (x: number): number { const p = x - Math.floor(x); return x + 0.55 * (1 - Math.pow(1 - p, 3) - p); };
    const go = step > 0 ? surge(run) - surge(run - step) : 0;
    this.lastBeat = run;
    this.scroll = mod(this.scroll + go * L.fly, FZ * ROUND);
    let tr = 0;
    if (this.lastTravel === this.lastTravel) { tr = (f.travel || 0) - this.lastTravel; if (tr < -1000) tr += 4096; if (!(tr > 0 && tr < 8)) tr = 0; }
    this.lastTravel = f.travel || 0;
    this.voice += (clamp01(s.vocal || 0) - this.voice) * (1 - Math.exp(-dt * 5));
    this.haze = mod(this.haze + tr * 0.2 + dt * 0.12, 50000);
    this.drift = mod(this.drift + db * (0.55 + 1.6 * L.race), 4096);

    // ---- the five ----
    let room = 0;
    this.rolled = Math.min(99, this.rolled + db);
    this.raced = mod(this.raced + step * (6 + 12 * L.race * L.race), 8192);
    for (let i = 0; i < 5; i++) {
      const w = faceOf(s, beat, L.race, i, this.face, this.raced), over = (this.rolled - i * 0.06) / 0.5;
      if (over < 1 && this.held[i] !== w.now) rollTo(w, over, k, i, this.held[i], w.now);
      // it strikes or goes out over two thirds of a beat at the least, also where the story jumps
      const to = tubeStrike(s, i, t, this.late), most = db * 1.5;
      const strike = first ? to : this.struck[i] + Math.max(-most, Math.min(most, to - this.struck[i]));
      u.uNxFace.value[i].set(w.now, w.was, w.mix, w.blur);
      u.uNxHit.value[i] = w.hit;
      this.struck[i] = strike;
      u.uNxPow.value[i] = strike * low;
      u.uNxFill.value[i] = 1;
      room += strike;
    }
    u.uNxRoom.value = room / 5;
    // the word in the sky: a letter goes and comes within a beat at the least, also where the story jumps; the numbers run on
    // the beat, each into the next, one of them half over before another begins
    for (let i = 0; i < 5; i++) {
      const v = u.uNxSky.value[i], to = skyLetter(s, i, this.late), n = digitAt(k, i + 11);
      if (first || (v.w >= 1 && to >= 1)) v.set(n, n, 1, to); // nobody sees the number
      else {
        v.w += Math.max(-db * 2, Math.min(db * 2, to - v.w));
        v.z = Math.min(1, v.z + db / 0.4);
        if (v.x !== n && v.z >= 1) { v.y = v.x; v.x = n; v.z = 0; }
      }
      this.lit[i] = v.w;
    }
    const thrown = s.chapter === 'intro' ? ramp(s.beatsIn + this.late, 3.86, 4) : 1;
    this.click = first ? thrown : this.click + Math.max(-db * 7, Math.min(db * 7, thrown - this.click));
    u.uNxClick.value = this.click;

    // ---- the drop's flash: one hit, and never two within two seconds ----
    const hit = onHit && (turn || live.beatsIn < this.heard - 0.2); // it begins, or a loop brings it round
    if (hit && t - this.flashAt >= FLASH_REST) this.flashAt = t;
    this.heard = live.beatsIn;
    u.uNxFlash.value = Math.exp(-Math.min(60, Math.max(0, t - this.flashAt) * bpm / 60 * 2.4)); // it dies away by itself, whatever comes next
    this.ring = s.chapter === 'drop' ? s.beatsIn : Math.min(99, this.ring + db);
    u.uNxRing.value.set(this.ring * 26, Math.exp(-this.ring * 0.35));

    // ---- the pattern on the field: a new one each phrase, laid over the old one in a beat ----
    const pat = mod(variant, 6);
    if (pat !== this.pattern) { this.patternWas = this.pattern; this.pattern = pat; this.patternAt = run; }
    const over = run - this.patternAt;
    u.uNxPat.value.set(this.pattern, this.patternWas, over >= 0 && over < 1 ? smooth(over) : 1, L.wave);

    const rowsGone = Math.floor(this.scroll / FZ);
    u.uNxField.value.set(rowsGone, this.scroll - rowsGone * FZ, L.rows, (1 - 0.94 * this.hush) * (1 - 0.34 * L.down)); // (looked down on, the field is the whole picture: a new figure on it would flash)
    u.uNxFold.value = L.fold;
    u.uNxLift.value = L.lift; u.uNxSink.value = L.sink; u.uNxNear.value = L.near; u.uNxBare.value = L.bare * (1 - L.sink);
    u.uNxSet.value.set(L.lab, L.hero, L.world, L.inside);
    u.uNxFar.value.set(L.wall, L.stars, L.word, L.wide);
    u.uNxWarm.value = L.warm;
    u.uNxAir.value.set(L.air, mod(run, ROUND), L.deep, L.race);
    u.uNxIn.value.set(this.drift, mod(run, ROUND), L.again, this.voice);
    u.uNxTime.value = this.haze;
    u.uNxHero.value.set(HX, HY * L.bench, L.gone);
    u.uNxBench.value = L.bench;
    u.uNxSwap.value = L.swap;
    u.uNxWork.value = L.work;
    // bright letters and a bright field need less of the page's bloom than a dark bench
    this.bloom = lerp(lerp(0.27, 0.12, L.world), 0.2, L.inside);

    this.power(f, t);
    for (let i = 0; i < 5; i++) (this.burning.power as number[])[i] = u.uNxPow.value[i] * this.lit[i]; // a number does not burn
    this.burning.t = this.haze * 1.6; this.burning.tall = 0.25 + 0.05 * u.uNxLvl.value + 0.11 * u.uNxFlash.value;
    this.place(t, pulse);
  }

  /**
   * Its own exit and entrance, over what the story wrote above: written from the change's value alone (no state
   * of its own, nothing the driver's state sees), so it runs back frame for frame and leaves nothing behind.
   */
  private power(f: Frame, t: number): void {
    const u = this.uniforms;
    // how far the power is gone: its exit, or its entrance played backwards; 0 while no own move plays
    const m = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    if (!(m > 0)) return;
    // coming in at the story's beginning the intro strikes the tubes itself: the entrance only lets it
    const begins = !(f.exit > 0) && ((this.told.chapter === 'intro' && this.told.from === null) || this.told.from === 'intro');
    const style = begins ? 'warm' : powerStyle(f), q = begins ? Math.min(1, (1 - m) / 0.12) : 1 - Math.min(1, m);
    let room = 0;
    for (let i = 0; i < 5; i++) {
      const p = tubePower(style, q, i, t, this.tp), face = u.uNxFace.value[i];
      u.uNxPow.value[i] *= p.pow;
      u.uNxFill.value[i] = p.fill;
      room += this.struck[i] * p.pow;
      u.uNxHit.value[i] = p.hit + u.uNxHit.value[i] * (1 - smooth(m / 0.15));
      if (p.roll) { const j = Math.floor(t * 22); face.set(digitAt(j, i), digitAt(j - 1, i), 0.6, 0.5); }
    }
    u.uNxRoom.value = room / 5;
    u.uNxLvl.value *= room / 5;
    u.uNxFlash.value *= f.exit > 0 ? q : 1;
  }

  /** The camera, where the look has it, breathing a little and pushed by the kick; and the one inside the glass. */
  private place(t: number, pulse: number): void {
    const L = this.look, c = this.camera, u = this.uniforms;
    const still = 1 - 0.8 * L.near, sway = (0.35 + 0.65 * (1 - L.world)) * still, wide = (1 + 1.5 * L.world) * still;
    c.position.set(L.px + Math.sin(t * 0.13) * 0.55 * wide, L.py + Math.sin(t * 0.17 + 1) * 0.22 * wide, L.pz + Math.sin(t * 0.11 + 2) * 0.6 * sway - pulse * 0.22);
    if (c.position.y < 0.5) c.position.y = 0.5;
    c.up.set(Math.sin(L.roll + Math.sin(t * 0.09) * 0.008), Math.cos(L.roll), 0);
    c.lookAt(L.tx, L.ty, L.tz);
    c.fov = Math.max(10, L.fov);
    c.aspect = this.aspect;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const h = Math.tan(c.fov * Math.PI / 360), e = c.matrixWorld.elements;
    u.uNxCamP.value.copy(c.position);
    u.uNxCamX.value.set(e[0], e[1], e[2]).multiplyScalar(h * c.aspect);
    u.uNxCamY.value.set(e[4], e[5], e[6]).multiplyScalar(h);
    u.uNxCamZ.value.set(-e[8], -e[9], -e[10]);
    u.uNxPx.value = 2 * h / Math.max(1, U.uRes.value.y);
    // inside the glass: we float through the wires, looking about
    const d = this.inCam;
    d.aspect = this.aspect;
    d.fov = 58 + 26 * (1 - smooth(L.inside)); // it opens up as we come through the glass
    d.position.set(Math.sin(t * 0.07) * 1.3, 0.4 + Math.sin(t * 0.09 + 1.3) * 0.9, 0);
    d.up.set(Math.sin(Math.sin(t * 0.05) * 0.07), 1, 0);
    d.lookAt(Math.sin(t * 0.045 + 0.6) * 3.2, 0.9 + Math.sin(t * 0.06) * 1.6, -12);
    d.updateProjectionMatrix();
    d.updateMatrixWorld();
    u.uNxInCam.value.multiplyMatrices(d.projectionMatrix, d.matrixWorldInverse);
    u.uNxInEye.value.copy(d.position);
    const j = Math.tan(d.fov * Math.PI / 360), m = d.matrixWorld.elements;
    u.uNxInX.value.set(m[0], m[1], m[2]).multiplyScalar(j * d.aspect);
    u.uNxInY.value.set(m[4], m[5], m[6]).multiplyScalar(j);
    u.uNxInZ.value.set(-m[8], -m[9], -m[10]);
  }
}

/** Where the brass top spins on the bench. */
const TOP = [3.55, 0.01, 4.6];

// ---- What every shader here knows ----

const UNIFORMS = /* glsl */ `
uniform float uNxLvl, uNxRoom, uNxTime, uNxWarm, uNxFlash, uNxClick, uNxPx, uNxFold, uNxLift, uNxSink, uNxBare, uNxNear, uNxBench, uNxSwap, uNxWork;
uniform vec4 uNxFace[5], uNxSky[5];
uniform float uNxHit[5], uNxPow[5], uNxFill[5], uNxLC[5], uNxLX[10];
uniform vec4 uNxBeat, uNxSet, uNxFar, uNxField, uNxPat, uNxAir, uNxIn;
uniform vec2 uNxRing;
uniform vec3 uNxHero, uNxCamP, uNxCamX, uNxCamY, uNxCamZ, uNxInX, uNxInY, uNxInZ, uNxInEye;
uniform mat4 uNxInCam;
const vec3 NEON = vec3(1.0, 0.31, 0.045); // the gas as it burns on a lab bench
const float WALL = ${WALL.toFixed(1)}, SKY = ${SKY.toFixed(1)}, ROUND = ${ROUND.toFixed(1)};
float sq(float x) { return x * x; }
vec3 nrm(vec3 v) { return v / max(length(v), 1e-6); }
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int k = 0; k < 4; k++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; } return s; }
// the word in the sky: half its width in the world, and the height of its middle
vec2 wordPlace() { float hw = uNxFar.w * (uNxCamP.z - SKY) * length(uNxCamX) * (1.0 + 0.012 * uNxLvl); return vec2(hw, mix(13.0 + uNxLift + hw * 0.30, uNxCamP.y - hw * 0.95, uNxSink)); } // set: the tips of its flames are under the horizon
float fbm2(vec2 p) { return 0.62 * vn(p) + 0.38 * vn(mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3); }
// a palette colour as a light: its hue at full strength, a pale one held back so it does not outshine the others
vec3 lamp(vec3 c) { float m = max(max(c.r, c.g), max(c.b, 1e-3)); c /= m; return c * (1.0 - 0.35 * min(c.r, min(c.g, c.b))); }
`;

/** What the meshes know besides: the palette, the textures, the letters and digits as distances. */
const MESH = UNIFORMS + /* glsl */ `
uniform vec3 uColA, uColB, uColC;
uniform float uBass, uMid, uHigh, uTime, uInt;
uniform sampler2D uSdf, uDigits, uSheet, uBack;
#define flatout flat varying
// the gas: neon on the bench, the colour of the night in the other world
vec3 gasOf(float pick) { float k = smoothstep(0.55, 0.8, pick); return mix(mix(lamp(uColB), lamp(uColA), mix(k, 1.0 - k, uNxSwap)), NEON, uNxWarm); }
vec3 hazeOf() { return mix(lamp(uColB), lamp(uColC), 0.4) * 0.098 * uNxSet.z * uNxSet.z * (0.85 + 0.35 * uNxLvl) * mix(1.0, uNxRoom, 0.8); }
vec3 hotOf(vec3 g) { return mix(g, vec3(1.0, 0.80, 0.55), 0.5); }
`;

/** The cathodes' shapes. Digit n in a box x -0.5..0.5, y -1..1; letter i 1.36 wide, 1.56 tall. */
const SHAPES = /* glsl */ `
const float LETTER = 3.9; // a letter's size in the tube: logo units times this
float digitSd(vec2 q, float n) {
  vec2 c = clamp(q, vec2(-0.78, -1.28), vec2(0.78, 1.28));
  return textureLod(uDigits, vec2((n + c.x / 1.6 + 0.5) * 0.1, c.y / 2.6 + 0.5), 0.0).r + length(q - c);
}
// The lookup stays inside the texture (uNxLX: each letter's x range, half a texel in from the edges): past its edge
// clamp-to-edge would repeat the border texel and draw a flag out of the A's foot and the X's tips.
float letterSd(vec2 q, int i) {
  vec2 qc = vec2(clamp(q.x, uNxLX[2 * i], uNxLX[2 * i + 1]), clamp(q.y, -0.235, 0.235));
  vec2 uv = vec2((uNxLC[i] + qc.x) * 0.5 + 0.5, qc.y * 2.0 + 0.5);
  return (textureLod(uSdf, uv, 0.0).r - 0.5) * 0.25 + length(q - qc);
}
float offWord(vec2 q) { // how far from the letters in the sky, in halves of the word; q: from its middle
  vec2 qc = clamp(q, vec2(-0.998, -0.246), vec2(0.998, 0.246)); // inside the texture
  return (textureLod(uSdf, vec2(qc.x * 0.5 + 0.5, qc.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25 + length(q - qc);
}
`;

/** The field of tubes: where each stands and how bright it burns. The same sum lights the floor under it. */
const FIELD = /* glsl */ `
const float FX = ${FX.toFixed(2)}, FZ = ${FZ.toFixed(2)}, FIRST = ${FIRST.toFixed(2)};
const float FOLD_AT = 34.0, FOLD_R = 92.0;
// how bright pattern k has tube 'id' burn; w: where it stands. All of them move on the music's beat
float pattern(float k, vec2 id, vec2 w) {
  float b = uNxBeat.x, ph = uNxBeat.y, go = b + 1.0 - pow(max(1.0 - ph, 0.0), 3.0);
  if (k < 0.5) { // rings run out from under the letters
    float d = length(vec2(w.x, (w.y + 60.0) * 0.8)), s = 0.0;
    for (int j = 0; j < 5; j++) { float fj = float(j), r = (ph + fj) * 22.0; s += exp(-sq((d - r) / (3.0 + fj * 1.4))) * (1.0 - fj * 0.17); }
    return s * 1.15;
  }
  if (k < 1.5) { // a chessboard turns over
    float on = mod(floor(id.x * 0.5) + floor(id.y * 0.5) + b, 2.0);
    return on < 0.5 ? 0.16 + 0.84 * exp(-ph * 2.0) : 0.3 * exp(-ph * 7.0);
  }
  if (k < 2.5) { // walls of light march at us, two rows a beat
    float f = fract((id.y + go * 2.0) / 9.0);
    return exp(-sq((f - 0.5) * 6.0)) * (0.85 + 0.35 * exp(-ph * 4.0));
  }
  if (k < 3.5) { // the music's bands stand as columns, bass in the middle
    float lane = floor(abs(id.x + 0.5) / 2.0), far = 24.0 - w.y;
    float band = lane < 2.0 ? uBass : lane < 6.0 ? mix(uBass, uMid, (lane - 1.0) / 5.0) : mix(uMid, uHigh, min((lane - 6.0) / 8.0, 1.0));
    float top = (0.12 + band * (0.75 + 0.5 * h11(lane * 3.7 + floor(id.x / 40.0)))) * 125.0;
    return smoothstep(5.0, -5.0, far - top) * (0.16 + 0.42 * exp(-ph * 3.0)) + exp(-sq((far - top) / 3.0)) * 0.7;
  }
  if (k < 4.5) { // three arms turn, an eighth of the way round a beat
    vec2 q = vec2(w.x, w.y + 55.0);
    float a = atan(q.y, abs(q.x) < 1e-3 ? 1e-3 : q.x), d = length(q);
    float f = fract((a / 6.2831853) * 3.0 + d * 0.011 - go * 0.375);
    return exp(-sq((f - 0.5) * 4.6)) * 1.1;
  }
  float r = h21(vec2(id.x, mod(id.y, ROUND)) + mod(b, 128.0) * 3.0 + 0.5); // rain: some of them, others on each beat
  return step(0.8, r) * (0.25 + 1.15 * exp(-ph * 2.4)) + 0.12;
}
// x: how far this tube is up (0 under the floor), y: how bright it burns
vec2 cellLight(vec2 id, vec2 w, float reach) { // reach: how far out it burns
  float m = length(vec2(w.x * 0.62, w.y)); // from the five outwards
  float up = smoothstep(0.0, 9.0, reach * uNxRoom - m);
  up *= mix(1.0, smoothstep(0.35, 0.65, uNxSet.z), smoothstep(-2.5, -1.2, w.y)); // before the five none stands till the lab is gone
  up *= 1.0 - smoothstep(0.0, 0.3, uNxSet.y) * smoothstep(8.8, 7.4, abs(w.x)) * smoothstep(5.0, 2.55, abs(w.y - uNxHero.z)); // room for the five
  if (up <= 0.0) return vec2(0.0);
  float p = mix(pattern(uNxPat.y, id, w), pattern(uNxPat.x, id, w), uNxPat.z) * uNxPat.w;
  p = 1.25 * (1.0 - exp(-p * 1.1)); // a crest stands out, a field all alight does not white out
  float ring = uNxRing.y * exp(-sq((m - uNxRing.x) / 8.0)) * 1.8;
  float edge = exp(-sq((uNxField.z - 9.0 - m) / 5.0)) * 0.6 * (1.0 - smoothstep(150.0, 220.0, uNxField.z)); // the newest burn brightest
  float high = smoothstep(8.0, 30.0, uNxLift); // from high up they are further off: they burn brighter, and swing less on the beat
  return vec2(up, up * (0.055 + p + ring + edge) * mix(0.74 + 0.52 * uNxBeat.w, 1.18 + 0.30 * uNxBeat.w, high) * uNxRoom * uNxField.w);
}
`;

// ---- One tube, traced in its own space: the axis is y, the glass has radius 1 ----

const TUBE_VS = MESH + SHAPES + FIELD + /* glsl */ `
#ifdef FIELD_TUBES
attribute vec2 aCell; // column, row
#else
attribute float aTube;
#endif
uniform float uMir; // 1, or -1 for its image in the floor
varying vec3 vL;
flatout vec3 vCam;
flatout vec4 vA;    // power, how far the plate glows, the flash of a landing, how near (0: far, drawn plainly)
flatout vec4 vFace; // the digit, the one before, how far between, blur
flatout vec3 vGas;
flatout vec2 vFade; // how much of it is there, the haze of the distance
void main() {
  vL = position;
  vec3 at, cam = cameraPosition;
  cam.y *= uMir; // the camera under the floor sees the tube itself
#ifdef FIELD_TUBES
  vec2 w = vec2(aCell.x * FX, FIRST - aCell.y * FZ + uNxField.y), id = vec2(aCell.x, mod(aCell.y + uNxField.x, ROUND));
  vec2 l = cellLight(id, w, uNxField.z);
  // the second time round the world folds up at its sides
  // (past 1 its flat middle goes too, and at 1.73 the two sides meet over us)
  float flat1 = FOLD_AT * (1.0 - smoothstep(1.0, 1.7, uNxFold)), g = w.x < 0.0 ? -1.0 : 1.0, a = max(abs(w.x) - flat1, 0.0), curl = uNxFold / FOLD_R, th = a * curl;
  float along = th > 1e-3 ? sin(th) / curl : a, rise = th > 1e-3 ? (1.0 - cos(th)) / curl : 0.0;
  at = vec3(g * (min(abs(w.x), flat1) + along), rise - 4.7 * (1.0 - l.x), w.y);
  vec2 T = vec2(cos(th), g * sin(th)), N = vec2(-g * sin(th), cos(th));
  vec3 d = cam - at;
  vCam = vec3(dot(d.xy, T), dot(d.xy, N), d.z);
  vec3 p = vec3(at.xy + T * position.x + N * position.y, at.z + position.z);
  float dist = length(d);
  // those beside us burn steadily, whatever pattern runs over the field: as large as they are there, it would flash
  float beside = uNxNear * (1.0 - smoothstep(16.0, 60.0, dist));
  l.y = mix(l.y, l.x * uNxRoom * uNxField.w * (0.36 + 0.05 * uNxBeat.w + 0.07 * min(l.y, 1.5)), beside);
  vec3 f = p - cameraPosition * vec3(1.0, uMir, 1.0);
  float pick = h21(id * 1.7 + 3.1);
  float n = floor(h21(vec2(id.x * 3.1 + 0.5, id.y + 7.0) + mod(uNxBeat.x + floor(h21(id) * 4.0), 64.0) * 0.61) * 10.0);
  float r = uNxAir.w > 0.02 ? floor(uNxBeat.x * 8.0 + uNxBeat.y * 8.0 + pick * 9.0) : 0.0;
  if (r > 0.0) n = floor(h11(mod(r, 911.0) + pick * 31.0) * 10.0);
  // on the first bar of a phrase the whole field stands on the word
  if (mod(uNxBeat.x, 16.0) < 4.0 && uNxAir.w <= 0.02) n = 10.0 + mod(id.x + 2.0, 5.0);
  vFace = vec4(n, n, 1.0, 0.0);
  vA = vec4(l.y, 1.0 - 0.9 * beside, 0.0, uMir < 0.0 ? 0.0 : 1.0 - smoothstep(22.0, 34.0, dist)); // in the floor its number is enough
  vGas = gasOf(0.45 + 0.4 * smoothstep(0.55, 1.05, l.y)); // the crest of a wave burns in the other colour
  vFade = vec2(smoothstep(0.0, 0.1, l.x) * smoothstep(2.0 + uNxNear, 5.0 + 2.0 * uNxNear, dist), exp(-dist * 0.0042));
  // and where the ground has folded up, those before a letter are only just there
  vec2 word = wordPlace(), see = cameraPosition.xy + (at.xy + N * 2.0 - cameraPosition.xy) * ((SKY - cameraPosition.z) / min(at.z - cameraPosition.z, -0.5));
  vec2 q = vec2(see.x, see.y - word.y) / word.x;
  float off = offWord(q);
  if (uNxFold > 1.0) off = mix(off, min(off, offWord(q - vec2(0.0, 0.10))), smoothstep(1.0, 1.3, uNxFold)); // where they hang over us, those before its fire as well
  vFade.x *= mix(1.0, mix(0.10, 1.0, smoothstep(0.015, 0.085, off)), smoothstep(0.02, 0.08, th) * uNxFar.z * uNxBare);
  // the floor mirrors those that stand on it; as the ground closes over us its middle rises too, and their image goes little by little
  if (uMir < 0.0) vFade.x *= mix(1.0 - step(0.02, th), 1.0 - smoothstep(0.075, 0.15, th), smoothstep(1.0, 1.08, uNxFold));
  // what cannot be seen goes out of the picture before it costs anything
  if (l.x <= 0.002 || vFade.x <= 0.002 || dot(f, uNxCamZ * vec3(1.0, uMir, 1.0)) < 0.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
#else
  int i = int(aTube + 0.5);
  at = vec3((aTube - 2.0) * uNxHero.x, uNxHero.y, uNxHero.z);
  vCam = cam - at;
  vec3 p = at + position;
  vFace = uNxFace[i];
  vA = vec4(uNxPow[i] * (0.46 + 0.52 * uNxLvl), uNxFill[i], uNxHit[i], 1.0);
  vGas = mix(gasOf(0.5), NEON, uNxSet.x);
  vFade = vec2(uNxSet.y, 1.0);
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, p.y * uMir, p.z, 1.0);
}`;

const TUBE_FS = MESH + SHAPES + /* glsl */ `
uniform float uMir;
varying vec3 vL;
flatout vec3 vCam;
flatout vec4 vA;
flatout vec4 vFace;
flatout vec3 vGas;
flatout vec2 vFade;
const float YB = 0.46, YT = 3.2, DH = 0.74; // the base's top, where the dome begins, how high it is
const float RC = 0.82, MID = 1.88;          // the anode mesh, the middle of the cathodes
vec3 col = vec3(0.0);
float al = 0.0;
void over(vec3 c, float a) { col = c * a + col * (1.0 - a); al = a + al * (1.0 - a); }
// the wires of a honeycomb; w: a pixel in its cells (it becomes an even veil where they are finer than that)
float hexLine(vec2 p, float w) {
  vec2 r = vec2(1.0, 1.7320508), h = r * 0.5, a = mod(p, r) - h, b = mod(p - h, r) - h, g = dot(a, a) < dot(b, b) ? a : b;
  g = abs(g);
  float e = 0.5 - max(dot(g, vec2(0.5, 0.8660254)), g.x);
  return mix(1.0 - smoothstep(0.055 - 0.5 * w, 0.055 + 0.5 * w + 0.015, e), 0.24, smoothstep(0.3, 0.9, w));
}
// what the glass mirrors: a tall window of the room's colour on the left with its bars, a thin strip on the right,
// and the neighbours' light at both sides
vec3 roomIn(vec3 r) {
#ifdef FIELD_TUBES
  return mix(lamp(uColC), lamp(uColB), 0.4) * 0.16 * smoothstep(-0.1, 0.9, r.y) * uNxRoom + gasOf(0.9) * 0.9 * uNxFar.z * uNxRoom * exp(-sq((r.y - 0.30) * 3.6)) * smoothstep(-0.1, -0.8, r.z);
#endif
  float a = atan(r.x, abs(r.z) < 1e-4 ? 1e-4 : r.z), y = r.y;
  float win = smoothstep(-1.62, -1.54, a) * (1.0 - smoothstep(-1.06, -0.98, a)) * smoothstep(-0.42, -0.36, y) * (1.0 - smoothstep(0.62, 0.70, y));
  win *= 1.0 - 0.8 * smoothstep(0.035, 0.02, abs(a + 1.30)) - 0.8 * smoothstep(0.03, 0.015, abs(y - 0.14));
  float strip = smoothstep(1.10, 1.14, a) * (1.0 - smoothstep(1.22, 1.26, a)) * smoothstep(-0.7, -0.5, y) * (1.0 - smoothstep(0.5, 0.8, y));
  vec3 c = mix(vec3(1.0), lamp(uColA), 0.6) * win * 0.85 + lamp(uColB) * strip * 0.8;
  c += vGas * vA.x * 0.35 * exp(-sq((abs(a) - 1.75) * 3.4)) * exp(-y * y * 3.0);
  c += lamp(uColC) * 0.10 * smoothstep(0.0, 0.9, y);
  return c;
}
vec3 wire(float d, vec3 gas, vec3 hot, float px) {
  return gas * (exp(-d * 2.6) * 0.12 + exp(-d * 8.0) * 0.34 + smoothstep(0.17, 0.06, d) * 0.80) + hot * smoothstep(0.075 + px, 0.030, d) * 1.05 * min(1.0, 0.07 / px);
}
// the light of cathode n at q in its plane
vec3 cathode(vec2 q, float n, float fill, vec3 gas, vec3 hot, float px) {
  if (n < 9.5) return wire(digitSd(q, n), gas, hot, px);
  float s = letterSd(q / LETTER, int(n - 9.5)) * LETTER;
  float in1 = smoothstep(px, -px, s);
  // a plate cut to the letter, the hot wire round its edge
  return wire(abs(s + 0.035), gas, hot, px) * mix(0.75, 1.0, fill) + (gas * 0.80 + hot * 0.06) * in1 * fill;
}
float depthOf(float k) { return (k - 4.5) * 0.072; }
void main() {
  vec3 ro = vCam, dir = vL - vCam;
  float len = max(length(dir), 1e-4);
  vec3 rd = dir / len;
  float px = max(uNxPx * len, 1e-5); // one pixel, here
  float A = max(dot(rd.xz, rd.xz), 1e-5), tm = -dot(ro.xz, rd.xz) / A, inv = inversesqrt(max(A, 1e-5));
  float rho = length(ro.xz + rd.xz * tm);
  // the glass: a cylinder, and a dome on it
  float hc = sqrt(max(1.0 - rho * rho, 0.0)) * inv, y0 = ro.y + rd.y * (tm - hc), y1 = ro.y + rd.y * (tm + hc);
  vec3 sc = vec3(1.0, 1.0 / DH, 1.0), so = (ro - vec3(0.0, YT, 0.0)) * sc, sd = rd * sc;
  float a2 = max(dot(sd, sd), 1e-6), tq = -dot(so, sd) / a2, rr = length(so + sd * tq), hd = sqrt(max(1.0 - rr * rr, 0.0) / a2);
  bool dome = y0 > YT;
  float cov = dome ? 1.0 - smoothstep(1.0 - px * 1.7, 1.0, rr) : 1.0 - smoothstep(1.0 - px * 1.5, 1.0, rho);
  float tF = dome ? tq - hd : tm - hc, tE = y1 > YT ? tq + hd : tm + hc;
  vec3 pF = ro + rd * tF;
  if (dome && pF.y < YT - 0.03) cov = 0.0;
  cov *= step(YB, y0);
  // the base: a disc of bakelite with a bright rim
  float rb = 1.05, tb = tm - sqrt(max(rb * rb - rho * rho, 0.0)) * inv, yb = ro.y + rd.y * tb;
  float covB = (1.0 - smoothstep(rb - px * 1.5, rb, rho)) * step(yb, YB) * step(-0.05, yb);
  if (cov + covB <= 0.002) discard;
  vec3 gas = vGas, hot = hotOf(vGas);
  float pw = vA.x, L = pw * (1.0 + 1.1 * vA.z), near = vA.w;
  if (covB > 0.0) {
    vec3 p = ro + rd * tb, n = vec3(p.x, 0.0, p.z) / rb;
    float an = atan(p.x, abs(p.z) < 1e-4 ? 1e-4 : p.z);
    vec3 c = vec3(0.020, 0.019, 0.022) + gas * L * 0.16 * exp(-(YB - p.y) * 5.0) + roomIn(reflect(rd, n)) * 0.10;
    c *= 0.65 + 0.35 * smoothstep(-0.3, 0.3, sin(an * 44.0)) * step(p.y, YB - 0.16);
    float rim = smoothstep(YB - 0.105 - px, YB - 0.095, p.y);
    c = mix(c, vec3(0.09, 0.085, 0.085) + gas * L * 0.55 + roomIn(reflect(rd, n)) * 0.6, rim);
    over(c, covB);
  }
  if (cov > 0.0) {
    vec3 keep = col; float keepA = al;
    col = vec3(0.0); al = 0.0;
    float tf = rd.y < -1e-4 ? (YB - ro.y) / rd.y : 1e9, lvl = L;
    if (tf < tE) { // looking down into it: the base's top, lit by the cathode
      vec3 p = ro + rd * tf;
      float r = length(p.xz);
      over(vec3(0.03, 0.027, 0.028) + gas * lvl * (0.10 + 0.22 * exp(-r * r * 3.0)) + vec3(0.10) * smoothstep(0.05, 0.02, abs(r - 0.6)), 1.0);
    } else { // the back of the glass, dark
      vec3 p = ro + rd * tE;
      over(vec3(0.010, 0.008, 0.010) + gas * lvl * 0.05, 0.42);
      if (near > 0.0 && p.y > YT) { // the getter's mirror inside the dome
        float g = smoothstep(YT + 0.20, YT + 0.36, p.y + 0.05 * sin(atan(p.x, abs(p.z) < 1e-4 ? 1e-4 : p.z) * 3.0));
#ifdef FIELD_TUBES
        g *= 0.35;
#endif
        over(vec3(0.05, 0.048, 0.055) + gas * lvl * 0.34 + roomIn(vec3(-p.x, 0.4, p.z)) * 0.25, g * 0.85);
      }
    }
    float hm = sqrt(max(RC * RC - rho * rho, 0.0)) * inv, inMesh = smoothstep(RC, RC - 2.0 * px - 0.004, rho);
    if (near > 0.0) {
      // the back of the anode mesh
      vec3 p = ro + rd * (tm + hm);
      float m = inMesh * step(0.84, p.y) * step(p.y, 3.0);
      if (m > 0.0) over(vec3(0.016) + gas * lvl * 0.42 * exp(-sq(p.y - MID) * 0.7), m * 0.62 * hexLine(vec2(atan(p.x, abs(p.z) < 1e-4 ? 1e-4 : p.z) * RC, p.y) * 9.0, px * 9.0));
      // the mica discs the cathodes hang between, and the ring over them
      for (int j = 0; j < 2; j++) {
        float yd = j == 0 ? 0.80 : 3.05, ay = max(abs(rd.y), 1e-3), td = (yd - ro.y) / (rd.y < 0.0 ? -ay : ay);
        float r = length(ro.xz + rd.xz * td), wd = px / ay;
        float in2 = smoothstep(0.86, 0.86 - wd - 0.005, r);
        over(vec3(0.05, 0.045, 0.042) + gas * lvl * (0.14 + 0.5 * exp(-r * 2.5)), in2 * 0.45);
        over(vec3(0.11, 0.10, 0.095) + gas * lvl * 0.5, smoothstep(0.02 + wd, 0.0, abs(r - 0.85)) * min(1.0, 0.03 / wd + 0.35) * 0.8);
        if (j == 1) col += (gas + hot * 0.5) * lvl * (smoothstep(0.035 + wd, 0.0, abs(r - 0.46)) * 0.9 + exp(-abs(r - 0.46) * 7.0) * 0.16) * in2;
      }
      // four rods hold it all
      vec2 u = rd.xz * inv;
      for (int j = 0; j < 4; j++) {
        vec2 q = vec2(j < 2 ? -0.60 : 0.60, (j == 0 || j == 2) ? -0.44 : 0.44) - ro.xz;
        float d = u.x * q.y - u.y * q.x, y = ro.y + rd.y * dot(q, u) * inv;
        float m = smoothstep(0.034 + px, 0.034 - px, abs(d)) * step(YB, y) * step(y, 3.05);
        over(vec3(0.035) + gas * lvl * (0.32 - 0.25 * abs(d) / 0.034) + vec3(0.10) * smoothstep(0.012, 0.0, abs(d + 0.012)), m * 0.9);
      }
    }
    // the cathodes, from the back to the front: nine cold ones of thin dark wire, and the one that burns
    float rz = abs(rd.z) < 1e-3 ? (rd.z < 0.0 ? -1e-3 : 1e-3) : rd.z;
    if (near > 0.0) {
      float before = 1.0; // the cold wires in front of the lit one cut it up less than they would
      for (int k = 0; k < 10; k++) {
        float fk = rz < 0.0 ? float(k) : 9.0 - float(k), n = mod(fk * 7.0 + 3.0, 10.0);
        float t = (depthOf(fk) - ro.z) / rz;
        vec2 q = ro.xy + rd.xy * t - vec2(0.0, MID);
        if (abs(q.x) > 0.8 || abs(q.y) > 1.3) continue;
        float d = digitSd(q, n);
        over(vec3(0.030, 0.026, 0.026) + gas * lvl * 0.13, smoothstep(0.034 + px, 0.018, d) * 0.85 * near * before);
        float lit = (n == vFace.x ? vFace.z : 0.0) + (n == vFace.y ? 1.0 - vFace.z : 0.0);
        if (lit > 0.0) before = 0.32;
        if (lit > 0.0) col += wire(d + vFace.w * 0.02, gas, hot, px + 0.03 * vFace.w) * lvl * lit * (1.0 - 0.25 * vFace.w);
      }
    }
    if (near < 1.0) { // far away one plane carries it all
      vec2 q = ro.xy + rd.xy * (-ro.z / rz) - vec2(0.0, MID);
      float dot1 = smoothstep(0.035, 0.11, px); // narrower than about twenty pixels it is a glow
      vec3 c = mix(cathode(q, vFace.x, 1.0, gas, hot, px), (gas * 0.62 + hot * 0.10) * exp(-dot(q * vec2(1.5, 0.8), q * vec2(1.5, 0.8)) * 1.1), dot1) * lvl * (1.0 - near);
      col += c;
      al = max(al, mix(0.5, 0.85, dot1) * (1.0 - near));
    }
    if (near > 0.0) {
      // the letter's plate hangs before them all: dark metal when it is cold
      float t = (0.42 - ro.z) / rz;
      vec2 q = ro.xy + rd.xy * t - vec2(0.0, MID);
      float now = vFace.x > 9.5 ? vFace.z : 0.0, was = vFace.y > 9.5 ? 1.0 - vFace.z : 0.0, lit = clamp(now + was, 0.0, 1.0);
      float n = vFace.x > 9.5 ? vFace.x : vFace.y;
      if (lit > 0.0) {
        float s = letterSd(q / LETTER, int(n - 9.5)) * LETTER;
        over(vec3(0.050, 0.040, 0.036), smoothstep(px, -px, s) * 0.9 * near * lit);
        col += cathode(q, n, vA.y, gas, hot, px) * lvl * lit * near;
      }
      // the gas between
      col += gas * lvl * 0.085 * sqrt(max(RC * RC - rho * rho, 0.0)) * exp(-sq((ro.y + rd.y * tm - MID) * 0.8)) * near;
      // the front of the mesh, dark against the light
      vec3 p = ro + rd * (tm - hm);
      float m = inMesh * step(0.84, p.y) * step(p.y, 3.0) * step(0.0, tm - hm);
      over(vec3(0.012) + gas * lvl * 0.075, m * 0.74 * near * hexLine(vec2(atan(p.x, abs(p.z) < 1e-4 ? 1e-4 : p.z) * RC, p.y) * 9.0, px * 9.0));
      if (dome) {
        float g = smoothstep(YT + 0.30, YT + 0.46, pF.y + 0.04 * sin(atan(pF.x, abs(pF.z) < 1e-4 ? 1e-4 : pF.z) * 3.0 + 1.0));
#ifdef FIELD_TUBES
        g *= 0.35; // we look down on these: their numbers are to be seen through the dome
#endif
        over(vec3(0.030, 0.029, 0.034) + roomIn(vec3(pF.x, 0.5, pF.z)) * 0.18 + gas * lvl * 0.10, g * 0.72 * near);
      }
    }
    // the front of the glass: its edge, and the room in it
    vec3 n = dome ? nrm(vec3(pF.x, (pF.y - YT) / (DH * DH), pF.z)) : vec3(pF.x, 0.0, pF.z);
    float face = clamp(-dot(n, rd), 0.0, 1.0), fres = pow(max(1.0 - face, 0.0), 3.0);
    vec3 mir = roomIn(reflect(rd, n));
    al = max(al, 0.6 * fres);
    col += mir * (0.035 + 0.75 * fres) * mix(0.4, 1.0, near) + gas * lvl * fres * 0.22 + mix(vec3(0.05), lamp(uColA) * 0.07, 0.6) * fres;
    col = keep * (1.0 - cov * al) + col * cov;
    al = al * cov + keepA * (1.0 - al * cov);
  }
  float k = vFade.x;
  if (uMir < 0.0) k *= 0.42 * exp(-max(vL.y, 0.0) * 0.30); // in the lacquer
  gl_FragColor = vec4(max(col, 0.0) * vFade.y + hazeOf() * al * (1.0 - vFade.y), al) * k;
}`;

// ---- The bench, and the floor of the other world ----

const FLOOR_VS = /* glsl */ `
varying vec3 vW;
void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FLOOR_FS = MESH + FIELD + /* glsl */ `
varying vec3 vW;
vec3 unpage(vec3 c) { // the far picture's display values, back to light
  c = mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  vec3 a = 2.51 - 2.43 * c, b = 0.03 - 0.59 * c;
  return (-b + sqrt(max(b * b + 0.56 * a * c, 0.0))) / (2.0 * a);
}
// the far picture where the ray R from here meets it
vec3 farIn(vec3 R, float z) {
  float k = max(z - vW.z, -5000.0) / min(R.z, -0.02);
  if (k <= 0.0) return vec3(0.0);
  vec3 d = vW + R * k - uNxCamP;
  float zz = max(dot(d, uNxCamZ), 0.01);
  vec2 q = vec2(dot(d, uNxCamX) / (dot(uNxCamX, uNxCamX) * zz), dot(d, uNxCamY) / (dot(uNxCamY, uNxCamY) * zz));
  float in1 = (1.0 - smoothstep(0.86, 1.0, abs(q.x))) * (1.0 - smoothstep(0.80, 1.0, abs(q.y)));
  return unpage(textureLod(uBack, q * 0.5 + 0.5, 0.0).rgb) * in1;
}
void main() {
  vec3 V = vW - cameraPosition;
  float len = max(length(V), 1e-3);
  V /= len;
  vec2 w = vW.xz;
  float reach = uNxField.z + 600.0 * smoothstep(${(HORIZON - 80).toFixed(1)}, ${HORIZON.toFixed(1)}, uNxField.z);
  float lab = uNxSet.x, world = uNxSet.z, foot = uNxPx * len / max(-V.y, 0.02); // a pixel along the floor
  float fine = 1.0 - smoothstep(0.1, 0.6, foot);
  // the lacquer is not quite even
  vec2 bump = (vec2(vn(w * 0.7 + 3.0), vn(w * 0.7 + 19.0)) - 0.5) * mix(0.010, 0.030, world);
  bump += (vec2(vn(w * vec2(3.0, 9.0)), vn(w * vec2(3.0, 9.0) + 31.0)) - 0.5) * 0.012 * fine;
  vec3 R = reflect(V, nrm(vec3(bump.x, 1.0, bump.y)));
  float F = 0.05 + 0.95 * pow(max(1.0 + V.y, 0.0), 5.0);
  vec3 mir = vec3(0.0);
  float board = uNxFar.x, past = smoothstep(SKY + 70.0, SKY + 8.0, vW.z);
  for (int j = 0; j < 5; j++) {
    vec3 q = R;
    q.y *= 1.0 + (float(j) - 2.0) * 0.07;
    if (board > 0.003) mir += farIn(q, WALL) * board;
    if (board < 0.997 && past < 0.997) mir += farIn(q, SKY) * (1.0 - board) * (1.0 - past);
    if (board < 0.997 && past > 0.003) mir += farIn(q, SKY - 4000.0) * (1.0 - board) * past;
  }
  vec3 c = mir * 0.2 * mix(0.25 + 0.75 * F, 0.03 + 0.80 * F, world) * mix(0.55, 1.0, world);
  // the five light the bench
  vec3 gas = mix(gasOf(0.5), NEON, lab);
  float pool = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 d = w - vec2((float(i) - 2.0) * uNxHero.x, uNxHero.z);
    pool += uNxPow[i] * (0.55 + 0.6 * uNxLvl) * (1.0 + uNxHit[i]) / (1.0 + dot(d, d) * 0.055) * 0.075;
  }
  float grain = 0.75 + 0.5 * vn(w * vec2(0.6, 7.0)) * fine;
  vec3 wood = mix(vec3(0.42, 0.36, 0.34), lamp(uColC) * 0.5 + 0.12, 0.35);
  c += gas * pool * uNxSet.y * grain * wood * exp(-len * 0.012);
  // a rule engraved along the bench, and a grid too fine to see from afar
  vec2 g1 = abs(fract(w * 0.5 + 0.5) - 0.5) * 2.0, g5 = abs(fract(w * 0.1 + 0.5) - 0.5) * 10.0;
  float lines = (1.0 - smoothstep(0.012, 0.012 + foot, min(g1.x, g1.y))) * 0.35 + (1.0 - smoothstep(0.018, 0.018 + foot, min(g5.x, g5.y))) * 0.65;
  c += lamp(uColB) * lines * (0.010 + 0.05 * pool) * lab * exp(-len * 0.03) * min(1.0, 0.06 / foot + 0.1);
  // the field's light under each tube, and the lines of current between the columns
  if (uNxField.z > 0.5) {
    float ci = floor(w.x / FX + 0.5), ri = floor((FIRST + uNxField.y - w.y) / FZ + 0.5), s = 0.0, far = smoothstep(FZ * 0.35, FZ * 0.9, foot);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 k = vec2(ci + float(i), ri + float(j)), at = vec2(k.x * FX, FIRST - k.y * FZ + uNxField.y), d = w - at;
      if (abs(k.x) > ${((COLS - 1) / 2 + 0.5).toFixed(1)}) continue;
      s += cellLight(vec2(k.x, mod(k.y + uNxField.x, ROUND)), at, reach).y * mix(exp(-dot(d, d) * 0.42), 0.17, far) * mix(1.0, 3.2, smoothstep(330.0, 430.0, len));
    }
    float haze = exp(-len * 0.0042);
    c += gasOf(0.5) * s * 0.30 * haze;
    float lane = abs(fract(w.x / FX) - 0.5) * FX, run = fract((w.y - uNxField.y - uNxField.x * FZ) / (12.0 * FZ) + uNxBeat.x * 0.5 + 0.5 * (1.0 - pow(max(1.0 - uNxBeat.y, 0.0), 3.0)));
    float thin = 0.022 + 0.7 * uNxPx * len, on = smoothstep(thin + 0.02, thin, lane) + 0.6 * smoothstep(thin + 0.02, thin, abs(lane - 0.34));
    float m = length(vec2(w.x * 0.62, w.y)), up = smoothstep(0.0, 9.0, reach * uNxRoom - m) * mix(1.0, smoothstep(0.35, 0.65, world), smoothstep(-2.5, -1.2, w.y));
    c += lamp(mix(uColA, uColB, 0.4)) * on * min(1.0, 0.05 / thin) * up * (0.02 + 0.42 * exp(-run * 7.0) * uNxPat.w) * haze * uNxRoom * uNxField.w;
  }
  float veil = 1.0 - exp(-len * 0.0042);
  c = mix(c, hazeOf(), veil * uNxSet.z);
  float end = 1.0 - smoothstep(700.0, 1100.0, len) * (1.0 - uNxSet.z), there = 1.0 - uNxFar.x * step(w.y, WALL); // behind the board there is none
  gl_FragColor = vec4(max(c, 0.0) * end, 1.0) * there;
}`;

// ---- What stands on the bench: the box with its lamps and its switch, an oscilloscope, a meter, their cables ----

const PROP_VS = /* glsl */ `
attribute vec2 aMat; // what it is made of, which one of its kind
attribute vec3 aLoc; // its place in the room, or on its own face (the screen, the dial)
varying vec3 vW, vN, vO;
flat varying vec2 vMat;
uniform float uNxClick, uNxTime, uNxBench, uMir;
void main() {
  vMat = aMat;
  vec3 p = position, n = normal;
  if (aMat.x > 6.5 && aMat.x < 7.5 && aMat.y < 0.5) { // the switch's lever turns about its pivot
    vec3 o = vec3(${(HX * 2.02).toFixed(3)}, 0.5, 1.62);
    float a = mix(-0.55, 0.55, uNxClick), c = cos(a), s = sin(a);
    p -= o; p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z); p += o;
    n.yz = vec2(c * n.y - s * n.z, s * n.y + c * n.z);
  }
  if (aMat.x > 8.5) { // the top: it spins on its point, leaning a little, and goes on spinning
    vec3 o = vec3(${TOP[0].toFixed(2)}, ${TOP[1].toFixed(2)}, ${TOP[2].toFixed(2)});
    float lean = 0.10 + 0.035 * sin(uNxTime * 0.9), a = uNxTime * 2.6, spin = mod(uNxTime * 90.0, 6.2831853), c = cos(spin), s = sin(spin);
    p -= o; p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z); n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z);
    vec2 l = vec2(cos(a), sin(a)) * lean;
    p.xz += l * p.y; p.y -= dot(l, p.xz) * 0.8; n.xz += l * n.y; n.y -= dot(l, n.xz);
    p += o;
  }
  p.y -= (1.0 - uNxBench) * 6.2; // when the lab goes, it goes down
  vO = aLoc; vN = n; vW = p;
  p.y *= uMir;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
/** What a prop is made of (aMat.x). */
const MAT = { metal: 0, wood: 1, brass: 2, lamp: 3, screen: 4, dial: 5, rubber: 6, lever: 7, socket: 8, top: 9 };
const PROP_FS = MESH + /* glsl */ `
varying vec3 vW, vN, vO;
flat varying vec2 vMat;
uniform float uMir;
void main() {
  vec3 N = nrm(vN), V = nrm(cameraPosition * vec3(1.0, uMir, 1.0) - vW);
  float m = vMat.x, lab = uNxSet.x;
  vec3 alb = vec3(0.10, 0.105, 0.115), own = vec3(0.0);
  float gloss = 0.55, metal = 0.6;
  if (m > 0.5 && m < 1.5) { // walnut
    float ring = fbm(vec2(vO.x * 0.35, vO.y * 5.0 + vO.z * 5.0) + 0.6 * vn(vO.xy * 0.8));
    alb = mix(vec3(0.16, 0.075, 0.035), vec3(0.34, 0.17, 0.08), smoothstep(0.3, 0.7, ring)) * (0.85 + 0.3 * vn(vec2(vO.x * 1.5, vO.y * 60.0)));
    gloss = 0.7; metal = 0.0;
  } else if (m > 1.5 && m < 2.5) { alb = vec3(0.74, 0.46, 0.15); gloss = 0.85; metal = 1.0; }
  else if (m > 2.5 && m < 3.5) { // a jewel: one of four counts the beat, the red one says the power is on
    float on = vMat.y < 3.5 ? (abs(uNxBeat.z - vMat.y) < 0.5 ? exp(-uNxBeat.y * 2.6) : 0.0) * uNxClick : uNxClick;
    vec3 c = vMat.y < 3.5 ? lamp(uColA) : vec3(1.0, 0.10, 0.05);
    own = c * (0.05 + 2.4 * on) * (0.35 + 0.65 * pow(max(dot(N, V), 0.0), 1.5)) * uNxRoom;
    alb = c * 0.12; gloss = 0.95; metal = 0.0;
  } else if (m > 3.5 && m < 4.5) { // the oscilloscope's tube: the bass turns the figure, the beat kicks it
    vec2 q = vO.xy; // laid out by the builder in the screen's own plane
    float r = length(q), a = uNxTime * 0.9, amp = 0.30 + 0.25 * uNxLvl;
    float d = 1e3;
    vec2 was = vec2(0.0);
    for (int i = 0; i <= 28; i++) {
      float x = float(i) / 28.0 * 6.2831853;
      vec2 p = vec2(sin(x * 2.0 + a), sin(x * 3.0 + 0.7 * a) * (0.7 + 0.3 * uBass)) * amp * vec2(1.0, 0.85);
      if (i > 0) { vec2 e = p - was, f = q - was; d = min(d, length(f - e * clamp(dot(f, e) / max(dot(e, e), 1e-6), 0.0, 1.0))); }
      was = p;
    }
    vec3 ph = lamp(mix(uColB, vec3(0.2, 1.0, 0.6), 0.25));
    vec2 gr = abs(fract(q * 5.0 + 0.5) - 0.5);
    own = ph * (0.035 + 0.03 * smoothstep(0.04, 0.0, min(gr.x, gr.y))) + ph * (smoothstep(0.022, 0.006, d) * 1.7 + exp(-d * 14.0) * 0.28);
    own *= smoothstep(0.92, 0.80, r) * (0.35 + 0.65 * lab);
    alb = vec3(0.02); gloss = 0.95; metal = 0.0;
  } else if (m > 4.5 && m < 5.5) { // a dial: its needle kicks
    vec2 q = vO.xy - vec2(0.0, -0.55);
    float r = length(q), a = atan(q.x, max(q.y, 1e-3));
    float want = mix(-0.75, 0.75, clamp(0.12 + 0.8 * uNxLvl, 0.0, 1.0));
    vec3 paper = mix(vec3(0.95, 0.80, 0.55), lamp(uColA), 0.35);
    float tick = smoothstep(0.06, 0.02, abs(fract(a * 6.6 + 0.5) - 0.5)) * step(0.98, r) * step(r, 1.12) * step(abs(a), 0.80);
    float arc = smoothstep(0.018, 0.006, abs(r - 0.98)) * step(abs(a), 0.80);
    float needle = smoothstep(0.022, 0.006, abs(r * sin(a - want))) * step(r, 1.10) * step(0.0, cos(a - want));
    vec3 ink = a > 0.42 && r > 0.95 ? vec3(0.8, 0.05, 0.02) : vec3(0.05);
    own = mix(mix(paper, ink, clamp(tick + arc, 0.0, 1.0)), vec3(0.03), needle) * (0.10 + 0.30 * lab) * (0.6 + 0.5 * uNxLvl);
    alb = vec3(0.03); gloss = 0.9; metal = 0.0;
  } else if (m > 5.5 && m < 6.5) { alb = vec3(0.030); gloss = 0.35; metal = 0.0; }
  else if (m > 6.5 && m < 7.5) { alb = vec3(0.55, 0.56, 0.60); gloss = 0.95; metal = 1.0; }
  else if (m > 7.5 && m < 8.5) { alb = vec3(0.45, 0.40, 0.36); gloss = 0.8; metal = 1.0; }
  else if (m > 8.5) { alb = vec3(0.86, 0.52, 0.15) * (0.8 + 0.4 * step(0.0, sin(atan(vO.z - ${TOP[2].toFixed(2)}, abs(vO.x - ${TOP[0].toFixed(2)}) + 1e-3) * 5.0))); gloss = 0.92; metal = 1.0; }
  else { // black crackle paint, brushed where it is flat
    alb *= 0.7 + 0.6 * vn(vO.xz * vec2(1.0, 40.0) + vO.y * 40.0);
  }
  vec3 c = own;
  float sp = mix(10.0, 90.0, gloss);
  vec3 F0 = mix(vec3(0.05), alb, metal);
  for (int i = 0; i < 5; i++) {
    vec3 l = vec3((float(i) - 2.0) * uNxHero.x, uNxHero.y + 1.9, uNxHero.z) - vW;
    float d2 = dot(l, l);
    l /= sqrt(max(d2, 1e-4));
    float w = uNxPow[i] * (0.5 + 0.7 * uNxLvl) * (1.0 + uNxHit[i]) * 2.4 / (1.0 + d2 * 0.30);
    c += NEON * w * (alb * max(dot(N, l), 0.0) * (1.0 - 0.6 * metal) + F0 * pow(max(dot(N, nrm(l + V)), 0.0), sp) * gloss * 2.2);
  }
  vec3 sw = vec3(${(HX * 2.02).toFixed(3)}, 1.25, 2.9) - vW; // a small lamp over the switch: the only thing to see till it is thrown
  c += vec3(1.0, 0.72, 0.42) * (alb * max(dot(N, nrm(sw)), 0.0) * 2.6 + F0 * pow(max(dot(N, nrm(nrm(sw) + V)), 0.0), sp) * gloss * 1.6) * exp(-dot(sw, sw) * 0.55) * (1.0 - 0.75 * uNxClick);
  // the room's own light: a window of the night's colour, high on the left
  vec3 K = nrm(vec3(-0.55, 0.62, 0.45)), H = nrm(K + V), B = nrm(vec3(0.35, 0.5, -0.8));
  vec3 night = mix(lamp(uColB), vec3(1.0, 0.93, 0.84), 0.62);
  float dim = 0.16 + 0.84 * lab;
  c += night * dim * (alb * max(dot(N, K), 0.0) * 0.30 + F0 * pow(max(dot(N, H), 0.0), sp) * gloss * 0.7);
  c += lamp(uColC) * dim * pow(max(1.0 - max(dot(N, V), 0.0), 0.0), 3.0) * (0.12 + 0.5 * max(dot(N, B), 0.0));
  float k = smoothstep(0.0, 0.12, uNxBench);
  if (uMir < 0.0) k *= 0.30 * exp(-max(vW.y, 0.0) * 0.5);
  gl_FragColor = vec4(max(c, 0.0) * k, 1.0) * (uMir < 0.0 ? 1.0 : k);
  gl_FragColor.a = uMir < 0.0 ? 0.0 : k;
}`;

// ---- Equations that write themselves in the air ----

/** The sheet's five lines: left edge, middle, width, half height (shares of the sheet, v up). */
const LINES = [[0.008, 0.836, 0.988, 0.066], [0.412, 0.734, 0.485, 0.056], [0.004, 0.645, 0.262, 0.052], [0.672, 0.266, 0.305, 0.056], [0.0, 0.100, 0.672, 0.066]];
/**
 * Where they are written, round the five and never over them, each place with room for the lines it takes:
 * x, y, z, half a line's height, then the two lines that take turns there.
 */
const PLACES = [
  [0.8, 8.7, 1.6, 0.56, 4, 1], [-8.3, 8.6, -3.2, 0.60, 3, 2], [8.0, 8.9, -4.2, 0.58, 1, 3],
  [-10.6, 6.5, 0.4, 0.52, 2, 3], [10.4, 6.6, -0.6, 0.52, 3, 2],
];
const AIR_VS = MESH + /* glsl */ `
attribute vec4 aAt;   // where, and half a line's height
attribute vec4 aLine; // the line of the sheet it takes first
attribute vec4 aNext; // and the one after
attribute float aOne;
varying vec2 vUv;
flatout vec4 vLine; // where on the sheet: left, middle, width, half height
flatout vec4 vLife; // written so far, gone so far, how bright, seed
void main() {
  vUv = uv;
  const float SPAN = 32.0;
  float b = uNxAir.y / SPAN + aOne * 0.29, gen = mod(floor(b), ROUND / SPAN), x = fract(b) * SPAN;
  vLine = mod(gen, 2.0) < 0.5 ? aLine : aNext;
  vLife = vec4(x / 8.0, smoothstep(21.0, 29.0, x), uNxAir.x * smoothstep(0.0, 0.6, x) * (1.0 - smoothstep(28.0, 30.0, x)), h21(vec2(gen, aOne)));
  float wide = aAt.w * vLine.z / vLine.w, side = sign(aAt.x + 0.01); // half its width: the sheet is twice as wide as tall
  vec3 at = aAt.xyz + vec3(side * (x / SPAN - 0.5) * 0.9, sin(uNxTime * 0.5 + aOne * 2.0) * 0.16 + uNxFar.y * 1.2, 0.0);
  vec3 q = vec3(position.x * wide, position.y * aAt.w, 0.0);
  float turn = -0.016 * at.x; // each a little toward us
  vec3 p = at + vec3(q.x * cos(turn), q.y, -q.x * sin(turn));
  // in the build the numbers' rush blows them away
  p += (p - vec3(0.0, 3.0, 0.0)) * uNxAir.w * 1.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  if (vLife.z <= 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const AIR_FS = MESH + /* glsl */ `
varying vec2 vUv;
flatout vec4 vLine;
flatout vec4 vLife;
void main() {
  vec2 uv = vec2(vLine.x + vUv.x * vLine.z, vLine.y + (vUv.y - 0.5) * 2.0 * vLine.w);
  vec3 s = texture2D(uSheet, uv).rgb;
  float front = vLife.x * 1.06, wet = exp(-max(front - vUv.x, 0.0) * 9.0) * step(vLife.x, 1.15);
  float there = smoothstep(front, front - 0.012, vUv.x), edge = smoothstep(0.0, 0.015, vUv.x) * smoothstep(1.0, 0.985, vUv.x) * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
  // it goes as dust: the ink breaks up into grains
  float grit = vn(uv * vec2(420.0, 210.0)) * 0.6 + vn(uv * vec2(90.0, 45.0)) * 0.4, stay = smoothstep(vLife.y * 1.2 - 0.12, vLife.y * 1.2, grit);
  vec3 ink = mix(lamp(uColB), lamp(uColA), 0.35 + 0.4 * vLife.w), c = ink * (s.r * 0.68 + s.g * 0.17 + s.b * 0.07) * stay;
  c = mix(c, (NEON + 0.30) * (s.r * 1.5 + s.g * 0.5), wet * 0.8); // the ink is hot where it has just been put down
  vec2 pen = (vUv - vec2(front, 0.5 + 0.20 * sin(front * 60.0))) * vec2(vLine.z / vLine.w, 1.0);
  c += (NEON + 0.3) * exp(-dot(pen, pen) * 70.0) * smoothstep(1.02, 0.98, vLife.x) * 1.1;
  float beat = 0.75 + 0.5 * uNxLvl;
  gl_FragColor = vec4(max(c, 0.0) * there * edge * vLife.z * beat * uNxRoom, 1.0);
}`;

// ---- Dust over the bench, embers in the other world ----

const MOTE_VS = MESH + /* glsl */ `
attribute vec4 aSeed;
varying vec2 vQ;
varying vec4 vC;
void main() {
  float world = step(0.5, uNxSet.z), t = uNxTime;
  vec3 lo = mix(vec3(-15.0, 0.1, -9.0), vec3(-105.0, 0.0, SKY), world), hi = mix(vec3(15.0, 11.0, 19.0), vec3(105.0, 78.0, 20.0), world);
  vec3 v = mix(vec3(0.010, 0.006, 0.004), vec3(0.004, 0.024 + 0.03 * aSeed.w, 0.012), world);
  vec3 f = fract(aSeed.xyz + v * t * (0.5 + aSeed.w) + 0.01 * sin(t * (0.6 + aSeed.w) + aSeed.zxy * 40.0));
  vec3 p = mix(lo, hi, f);
  vec4 q = viewMatrix * vec4(p, 1.0);
  float d = max(-q.z, 0.01), size = mix(0.014 + 0.024 * aSeed.w * aSeed.w, 0.07 + 0.13 * aSeed.w * aSeed.w, world);
  float r = max(size, uNxPx * d * 0.9), dim = min(1.0, sq(size / r));
  vQ = position.xy;
  float glow = exp(-dot(p - vec3(clamp(p.x, -5.0, 5.0), 3.0, 0.0), p - vec3(clamp(p.x, -5.0, 5.0), 3.0, 0.0)) * 0.035) * uNxRoom;
  vec3 labc = mix(lamp(uColB) * 0.18, NEON * 1.2, glow) * (0.25 + uNxSet.x);
  vec3 wor = mix(gasOf(aSeed.w), NEON, step(0.6, aSeed.x)) * (1.0 + 0.8 * uNxLvl) * uNxSet.z * uNxFar.z * uNxRoom;
  float twinkle = 0.55 + 0.45 * sin(t * (2.0 + 5.0 * aSeed.w) + aSeed.y * 50.0);
  float edge = smoothstep(0.0, 0.08, f.y) * smoothstep(1.0, 0.8, f.y) * smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.05, f.z) * smoothstep(1.0, 0.95, f.z) * smoothstep(1.5, 4.0, d); // each way comes round unseen
  vC = vec4(mix(labc, wor, world) * twinkle * dim * edge * smoothstep(0.0, 0.25, abs(uNxSet.z - 0.5)), 1.0); // none as the one becomes the other
  q.xy += position.xy * r;
  gl_Position = projectionMatrix * q;
  if (d < 1.0 || edge <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const MOTE_FS = /* glsl */ `
varying vec2 vQ;
varying vec4 vC;
void main() { gl_FragColor = vec4(vC.rgb * exp(-dot(vQ, vQ) * 3.5) * smoothstep(1.0, 0.7, length(vQ)), 1.0); }`;

/** A soft light round each of the five. */
const HALO_VS = MESH + /* glsl */ `
attribute float aTube;
varying vec2 vQ;
flatout vec3 vC;
void main() {
  int i = int(aTube + 0.5);
  vQ = position.xy;
  vC = mix(gasOf(0.5), NEON, uNxSet.x) * uNxPow[i] * (0.55 + 0.75 * uNxLvl + 1.2 * uNxHit[i]) * uNxSet.y;
  vec4 q = viewMatrix * vec4((aTube - 2.0) * uNxHero.x, uNxHero.y + 1.9, uNxHero.z - 1.1, 1.0);
  q.xy += position.xy * vec2(4.6, 5.0);
  gl_Position = projectionMatrix * q;
  if (uNxSet.y <= 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const HALO_FS = /* glsl */ `
varying vec2 vQ;
flat varying vec3 vC;
void main() { float d = dot(vQ, vQ); gl_FragColor = vec4(vC * (exp(-d * 5.0) * 0.10 + exp(-d * 2.0) * 0.035) * smoothstep(1.0, 0.55, d), 1.0); }`;

// ---- Inside the glass ----

const INSIDE = MESH + /* glsl */ `
const float DEEP = 64.0; // the forest's length: it comes round again
float inGone() { return uNxIn.x * 1.5; }
// the gas in here: neon the first time, the night's colour the second
vec3 inGas(float pick) { return mix(NEON, mix(lamp(uColB), lamp(uColA), step(0.5, pick)), uNxIn.z); }
vec3 inFog(vec3 d) {
  vec3 low = inGas(0.2), deep = lamp(mix(uColC, uColB, 0.35));
  float up = d.y;
  return low * 0.075 * exp(-sq(max(up + 0.40, 0.0) * 2.9)) + deep * (0.012 + 0.018 * smoothstep(-0.1, 0.8, up)) + low * 0.024 * exp(-dot(d.xy - vec2(0.0, 0.06), d.xy - vec2(0.0, 0.06)) * 9.0);
}
float inDim(float dist) { return exp(-dist * 0.036); }
// one burns, then another: each has its turn, slowly
float inLit(float seed) { float x = fract(uNxIn.y / 32.0 + seed * 7.13); float on = 0.24 + 0.34 * uNxAir.z; return smoothstep(0.0, 0.10, x) * (1.0 - smoothstep(on, on + 0.28, x)); }
// Where a number hangs. The forest comes round and round; down its middle hangs the tube's own stack, ten numbers as
// tall as houses, 9 the nearest, and the breakdown's own way through it (uNxAir.z) carries us past them to the 0.
float inZ(vec4 at, vec4 how) {
  if (how.z > 1.5) return -((10.0 - how.w) * 0.1 - uNxAir.z) * 170.0 - 8.0;
  return mod(at.z * DEEP + inGone(), DEEP) - DEEP + 3.0;
}
float inThere(float z, vec4 how) { // how much of it is there
  float h = smoothstep(1.5, -3.0, z);
  if (how.z > 1.5) return h * smoothstep(-95.0, -55.0, z);
  return h * smoothstep(-DEEP + 3.0, -DEEP + 14.0, z) * mix(1.0, uNxIn.z, step(0.5, how.z)); // the letters come the second time
}
// how bright it burns; a great one goes by softly
float inBurn(float z, vec4 how) { return how.z > 1.5 ? (0.25 + 0.85 * smoothstep(-75.0, -18.0, z)) * mix(1.0, 0.30, smoothstep(-17.0, -4.0, z)) : inLit(how.y) * (0.8 + 0.5 * uNxIn.w); }
vec4 inClip(vec3 p) { vec4 c = uNxInCam * vec4(p, 1.0); c.z = c.z * 0.4 - 0.6 * c.w; return c; } // before all that stands on the bench
`;
const WIRE_VS = INSIDE + /* glsl */ `
attribute vec4 aAt;  // x, y, how far along (0..1), size
attribute vec4 aHow; // how it is turned, seed, its kind (0 the forest's, 1 a letter, 2 one of the great stack), its shape
varying vec3 vN, vP;
flatout vec3 vS; // how bright it burns, seed, how much of it is there
void main() {
  float z = inZ(aAt, aHow), a = aHow.x + (aHow.z > 1.5 ? 0.05 : 0.16) * sin(uNxTime * 0.35 + aHow.y * 40.0), c = cos(a), s = sin(a);
  vec3 p = position * aAt.w, n = normal;
  p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z); n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z);
  p += vec3(aAt.x, aAt.y + 0.25 * sin(uNxTime * 0.5 + aHow.y * 30.0), z);
  vP = p; vN = n;
  vS = vec3(inBurn(z, aHow), aHow.y, inThere(z, aHow));
  gl_Position = inClip(p);
  if (vS.z <= 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WIRE_FS = INSIDE + /* glsl */ `
varying vec3 vN, vP;
flatout vec3 vS;
void main() {
  vec3 d = vP - uNxInEye;
  float dist = max(length(d), 1e-3);
  vec3 V = -d / dist, N = nrm(vN), gas = inGas(vS.y), hot = hotOf(gas);
  float f = max(dot(N, V), 0.0), dim = inDim(dist), L = vS.x * uNxRoom;
  // cold it is dark metal with the forest's light on its sides; burning, a sheath of gas round a white wire
  vec3 metal = vec3(0.020) + inGas(0.2) * (0.10 * max(-N.y, 0.0) + 0.16 * pow(max(1.0 - f, 0.0), 2.5)) + lamp(uColB) * 0.16 * pow(max(dot(N, nrm(V + vec3(-0.5, 0.8, 0.3))), 0.0), 24.0) + lamp(uColB) * 0.03 * max(N.y, 0.0);
  vec3 c = metal * uNxRoom + (gas * (0.26 + 1.15 * f * f) + hot * 2.6 * sq(sq(f)) * f * f) * L;
  c = mix(inFog(-V) * uNxRoom, c, dim);
  gl_FragColor = vec4(max(c, 0.0), 1.0) * (vS.z * uNxSet.w);
}`;
const GLOW_VS = INSIDE + /* glsl */ `
attribute vec4 aAt;
attribute vec4 aHow;
varying vec2 vQ;
flatout vec4 vS; // how bright, seed, which shape, haze
void main() {
  float z = inZ(aAt, aHow), a = aHow.x + (aHow.z > 1.5 ? 0.05 : 0.16) * sin(uNxTime * 0.35 + aHow.y * 40.0), c = cos(a), s = sin(a);
  vQ = position.xy * vec2(1.9, 2.4);
  vec3 p = vec3(vQ * aAt.w, 0.0);
  p.xz = vec2(c * p.x, -s * p.x);
  p += vec3(aAt.x, aAt.y + 0.25 * sin(uNxTime * 0.5 + aHow.y * 30.0), z);
  vS = vec4(inBurn(z, aHow) * inThere(z, aHow) * uNxRoom * uNxSet.w, aHow.y, aHow.w, inDim(length(p - uNxInEye)));
  gl_Position = inClip(p);
  if (vS.x <= 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const GLOW_FS = INSIDE + SHAPES + /* glsl */ `
varying vec2 vQ;
flatout vec4 vS;
void main() {
  float d = vS.z < 9.5 ? digitSd(vQ, vS.z) : max(letterSd(vQ * 0.2, int(vS.z - 9.5)) * 5.0, 0.0);
  float e = smoothstep(1.9, 1.1, abs(vQ.x)) * smoothstep(2.4, 1.5, abs(vQ.y));
  gl_FragColor = vec4(inGas(vS.y) * (exp(-d * 6.0) * 0.30 + exp(-d * 1.9) * 0.085) * vS.x * vS.w * e, 1.0);
}`;
const ROD_VS = INSIDE + /* glsl */ `
attribute vec4 aAt; // x, how thick, how far along, seed
varying vec3 vN, vP;
flatout vec2 vS;
void main() {
  float z = mod(aAt.z * DEEP + inGone(), DEEP) - DEEP + 3.0;
  vec3 p = vec3(position.x * aAt.y, position.y, position.z * aAt.y);
  p.x += sin(p.y * 0.11 + aAt.w * 30.0) * 0.5 * step(aAt.y, 0.05); // the thin ones sag a little, like wire
  p += vec3(aAt.x, 2.0, z);
  vP = p; vN = normal;
  vS = vec2(aAt.w, smoothstep(1.0, -4.0, z) * smoothstep(-DEEP + 3.0, -DEEP + 12.0, z));
  gl_Position = inClip(p);
}`;
const ROD_FS = INSIDE + /* glsl */ `
varying vec3 vN, vP;
flatout vec2 vS;
void main() {
  vec3 d = vP - uNxInEye;
  float dist = max(length(d), 1e-3);
  vec3 V = -d / dist, N = nrm(vN), gas = inGas(fract(vS.x * 7.0));
  float f = max(dot(N, V), 0.0), low = exp(-max(vP.y + 7.0, 0.0) * 0.16);
  vec3 c = vec3(0.016) + inGas(0.2) * (0.05 + 0.30 * low) * (0.35 + 0.65 * pow(max(1.0 - f, 0.0), 1.5)) + lamp(uColB) * 0.20 * pow(max(dot(N, nrm(V + vec3(-0.8, 0.0, 0.2))), 0.0), 20.0);
  // current climbs some of them
  float on = step(vS.x, 0.34), y = fract(vP.y * 0.035 - uNxIn.y / 16.0 + vS.x * 11.0);
  c += (gas * 0.7 + hotOf(gas) * 1.1 * f * f) * on * (exp(-y * 9.0) + 0.10);
  c = mix(inFog(-V), c, inDim(dist)) * uNxRoom;
  gl_FragColor = vec4(max(c, 0.0), 1.0) * (vS.y * uNxSet.w);
}`;
/** The glass far round us, the mesh on it, the smoke. A picture as big as the screen, behind the forest. */
const DEEP_FS = INSIDE + /* glsl */ `
varying vec2 vUv;
float hexIn(vec2 p, float w) {
  vec2 r = vec2(1.0, 1.7320508), h = r * 0.5, a = mod(p, r) - h, b = mod(p - h, r) - h, g = dot(a, a) < dot(b, b) ? a : b;
  g = abs(g);
  float e = 0.5 - max(dot(g, vec2(0.5, 0.8660254)), g.x);
  return 1.0 - smoothstep(0.045 - 0.5 * w, 0.045 + 0.5 * w + 0.02, e);
}
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  vec3 d = nrm(uNxInZ + uNxInX * q.x + uNxInY * q.y);
  float t = uNxTime, a = atan(d.x, max(-d.z, 1e-3)), y = d.y / max(length(d.xz), 1e-3);
  float s = fbm(vec2(a * 1.6 + t * 0.05, y * 1.8 - t * 0.09) + 1.3 * fbm2(vec2(a, y) * 1.1 - t * 0.04));
  vec3 c = inFog(d) * (0.55 + 1.0 * s);
  c += inGas(0.8) * 0.035 * sq(s) * exp(-sq((y + 0.1) * 1.4));
  float hex = hexIn(vec2(a, y) * 13.0 + vec2(t * 0.02, 0.0), 0.05), show = smoothstep(0.34, 0.66, fbm2(vec2(a, y) * 2.2 + 5.0 + t * 0.02)); // the light picks out a part of the mesh, now here, now there
  c *= 1.0 - 0.35 * hex;
  c += (inGas(0.2) * 0.10 * exp(-sq((y + 0.25) * 2.2)) + lamp(uColB) * 0.022) * hex * show;
  c += lamp(uColA) * 0.10 * (exp(-sq((a + 0.92) * 13.0)) + 0.5 * exp(-sq((a - 1.02) * 26.0))) * smoothstep(-0.7, 0.3, y); // the lab's window, from in here
  // as we come through it, the mesh goes past
  float go = uNxSet.w, near = go * (1.0 - go) * 4.0;
  c += inGas(0.2) * near * 0.10;
  gl_FragColor = vec4(max(c, 0.0) * uNxRoom, 1.0) * smoothstep(0.0, 1.0, go);
}`;
const SMOKE_VS = INSIDE + /* glsl */ `
attribute float aOne;
varying vec2 vQ;
flatout vec3 vS;
void main() {
  float s = h11(aOne * 3.7 + 0.3), z = mod(aOne / 6.0 * DEEP + inGone() * 1.25, DEEP) - DEEP + 2.0;
  vQ = uv;
  float side = mod(aOne, 2.0) < 0.5 ? -1.0 : 1.0, a = side * (0.35 + 0.3 * s), c = cos(a), n = sin(a);
  vec2 q = position.xy * vec2(17.0, 8.5) * (0.8 + 0.5 * s);
  vec3 p = vec3(q.x * c, q.y, -q.x * n) + vec3(side * (6.5 + 4.5 * s), 1.4 + 5.0 * (s - 0.45) + 0.6 * sin(uNxTime * 0.3 + aOne), z);
  p.y += 0.8 * sin(q.x * 0.35 + uNxTime * 0.5 + aOne * 2.0); p.z += 1.2 * sin(q.x * 0.28 + uNxTime * 0.4 + aOne);
  vS = vec3(aOne, smoothstep(-0.5, -9.0, z) * smoothstep(-DEEP + 2.0, -DEEP + 20.0, z), s);
  gl_Position = inClip(p);
}`;
const SMOKE_FS = INSIDE + /* glsl */ `
varying vec2 vQ;
flatout vec3 vS;
void main() {
  float t = uNxTime;
  // the writing curls and thins like smoke
  if (vS.y * uNxSet.w <= 0.003) discard;
  vec2 w = vec2(fbm2(vQ * vec2(5.0, 3.0) + t * 0.16 + vS.x * 3.0), fbm2(vQ * vec2(5.0, 3.0) - t * 0.13 + vS.x * 5.0 + 9.0)) - 0.5;
  vec2 q = vQ + w * vec2(0.05, 0.17);
  vec3 s = textureLod(uSheet, q, 0.0).rgb;
  float thin = smoothstep(0.32, 0.74, fbm2(vQ * vec2(3.0, 2.0) + vec2(t * 0.07, vS.x * 7.0)));
  float e = smoothstep(0.0, 0.18, vQ.x) * smoothstep(1.0, 0.82, vQ.x) * smoothstep(0.0, 0.12, vQ.y) * smoothstep(1.0, 0.88, vQ.y);
  vec3 ink = mix(lamp(uColB), lamp(uColA), vS.z);
  gl_FragColor = vec4(ink * (s.r * 0.34 + s.g * 0.20 + s.b * 0.20) * thin * e * vS.y * uNxSet.w * uNxRoom * (0.85 + 0.6 * uNxIn.w), 1.0);
}`;
const ION_VS = INSIDE + /* glsl */ `
attribute vec4 aSeed;
varying vec2 vQ;
flatout vec3 vC;
void main() {
  float z = mod(aSeed.z * DEEP + inGone(), DEEP) - DEEP + 2.0, t = uNxTime;
  vec3 p = vec3((aSeed.x - 0.5) * 34.0 + sin(t * 0.4 + aSeed.w * 40.0) * 0.6, fract(aSeed.y + t * (0.010 + 0.014 * aSeed.w)) * 20.0 - 7.5, z);
  float h = fract(aSeed.y + t * (0.010 + 0.014 * aSeed.w)), round1 = smoothstep(0.0, 0.06, h) * smoothstep(1.0, 0.94, h) * smoothstep(-DEEP + 2.0, -DEEP + 14.0, z); // it comes round unseen
  float dist = length(p - uNxInEye), r = max(0.018 + 0.05 * aSeed.w * aSeed.w, dist * 0.0011);
  vec4 c = inClip(p);
  c.xy += position.xy * r * vec2(uNxInCam[0][0] == 0.0 ? 1.0 : length(vec3(uNxInCam[0][0], uNxInCam[1][0], uNxInCam[2][0])), length(vec3(uNxInCam[0][1], uNxInCam[1][1], uNxInCam[2][1])));
  vQ = position.xy;
  vC = mix(inGas(aSeed.x), hotOf(inGas(0.2)), 0.4) * (0.5 + 0.5 * sin(t * (1.0 + aSeed.w * 2.0) + aSeed.y * 60.0)) * inDim(dist) * smoothstep(1.0, 4.0, dist) * round1 * uNxSet.w * uNxRoom * 0.9;
  gl_Position = c;
  if (z > 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const ION_FS = /* glsl */ `
varying vec2 vQ;
flat varying vec3 vC;
void main() { gl_FragColor = vec4(vC * exp(-dot(vQ, vQ) * 4.0) * smoothstep(1.0, 0.6, length(vQ)), 1.0); }`;

/** The hit: one flash out of the five tubes. */
const FLASH_FS = MESH + /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 q = (vUv - vec2(0.5, 0.20)) * vec2(1.0, 1.5);
  float d = dot(q, q);
  gl_FragColor = vec4(mix(NEON, vec3(1.0, 0.90, 0.76), 0.5 * uNxFlash) * uNxFlash * (0.035 + 0.95 * exp(-d * 8.0)), 1.0);
}`;
const SCREEN_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// ---- The far picture (the kit's Image pass): the board, the sky, the letters burning in it ----

/** Pass D: the decoded handwriting as a sheet. r the ink, g a near glow, b a wide one. Drawn while it is decoded, then kept. */
const SHEET = /* glsl */ `
float inkAt(vec2 u) {
  const vec2 size = vec2(1024.0, 512.0);
  vec2 p = clamp(vec2(u.x, 1.0 - u.y) * size, vec2(0.5), size - 0.5), st = p / 512.0 - 1.0;
  float y = textureLod(iChannel0, vec3(1.0, -st.y, -st.x), 0.0).r;
  return clamp((y + 128.0) / 255.0, 0.0, 1.0);
}
void mainImage(out vec4 o, in vec2 fc) {
  if (iFrame > 24) discard; // it does not change any more: what is there stays
  o = vec4(0.0);
  if (iFrame < 19) return;
  vec2 u = fc / iResolution.xy;
  float g = 0.0, b = 0.0;
  for (int k = 0; k < 12; k++) {
    float a = float(k) * 0.5235988;
    vec2 d = vec2(cos(a), 2.0 * sin(a)) / 1024.0;
    g += inkAt(u + d * 2.5) + inkAt(u + d * 5.0);
    b += inkAt(u + d * 9.0) + inkAt(u + d * 16.0);
  }
  o = vec4(inkAt(u), g / 24.0, b / 24.0, 1.0);
}`;

/** The Image pass (exported for the test that keeps it free of undefined maths). */
export const IMAGE = /* glsl */ `
// iChannel0 = the sheet of equations (pass D)
vec3 toPage(vec3 x) { // light to display values: the kit turns them back into the same light
  x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  return mix(x * 12.92, 1.055 * pow(max(x, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
}
float sheetOn() { return clamp(float(iFrame - 20) / 24.0, 0.0, 1.0); }

// ---- the board behind the bench: what was worked out, wiped and worked out again ----
vec3 boardAt(vec3 ro, vec3 rd) {
  if (rd.z > -0.01) return vec3(0.0);
  vec2 q = (ro + rd * ((WALL - ro.z) / rd.z)).xy;
  vec2 b = q - vec2(0.0, 7.6);          // from the board's middle: it is 38 wide and 11.4 tall
  vec2 e = abs(b) - vec2(19.0, 5.7);
  float in1 = smoothstep(0.04, -0.04, max(e.x, e.y));
  // light on it: from the five, and a lamp on the board's top edge
  float warm = 0.0;
  for (int i = 0; i < 5; i++) { vec2 d = q - vec2((float(i) - 2.0) * uNxHero.x, uNxHero.y + 2.4); warm += uNxPow[i] * (0.55 + 0.6 * uNxLvl) / (1.0 + dot(d, d) * 0.045); }
  vec3 light = NEON * warm * 0.24;
  float lampAt = 0.0;
  for (int i = 0; i < 3; i++) { vec2 d = q - vec2((float(i) - 1.0) * 12.5, 14.2); lampAt += exp(-sq(d.x / max(2.2 - d.y * 0.75, 0.1)) * 1.1) * exp(d.y * 0.16) * step(d.y, 0.0); }
  light += mix(vec3(1.0), lamp(aphexColB), 0.75) * (0.035 + 0.20 * lampAt);
  float dusty = fbm(q * vec2(0.45, 0.22) + 3.0) * 0.7 + 0.3 * fbm(q * vec2(3.0, 0.8));
  vec3 slate = mix(vec3(0.050, 0.062, 0.062), lamp(aphexColC) * 0.09 + 0.02, 0.45) * (0.7 + 0.9 * dusty);
  // chalk: the lines of the sheet, some large, some small, broken by the grain of the board
  float grain = 0.55 + 0.45 * vn(q * 46.0);
  vec2 u1 = vec2(b.x / 27.0 + 0.5, b.y / 13.0 + 0.5), u2 = vec2(b.x / 15.5 + 0.13, b.y / 7.6 + 0.22);
  float line = floor((1.0 - clamp(u1.y, 0.0, 0.999)) * 6.0), done = uNxWork * 7.2; // line by line, from the top
  float ink = texture(iChannel0, vec2(fract(u1.x), clamp(u1.y, 0.0, 1.0))).r * step(abs(u1.x - 0.5), 0.5) * smoothstep(0.0, 0.03, done - line - clamp(u1.x, 0.0, 1.0));
  float small = texture(iChannel0, vec2(fract(u2.x), fract(u2.y))).r * smoothstep(0.35, 0.65, vn(q * 0.23 + 11.0)) * smoothstep(0.0, 0.06, uNxWork * 1.1 - fract(b.x / 38.0 + 0.5));
  float old = texture(iChannel0, vec2(fract(b.x / 21.0 + 0.4), fract(b.y / 10.0 + 0.55))).b; // wiped, not quite gone
  float chalk = (max(ink * 0.95, small * 0.6) * grain + old * 0.22) * sheetOn();
  vec3 c = (slate + mix(vec3(0.75), lamp(aphexColA), 0.35) * chalk * 0.46) * light * 1.6;
  // its frame, the ledge, and the dark wall round it
  float frame = smoothstep(0.55, 0.50, max(e.x, e.y)) * (1.0 - in1);
  vec3 wood = vec3(0.20, 0.10, 0.05) * (0.6 + 0.8 * vn(q * vec2(0.8, 14.0))) * light * 1.1;
  float tiles = max(smoothstep(0.96, 0.99, abs(fract(q.x * 0.42) * 2.0 - 1.0)), smoothstep(0.96, 0.99, abs(fract(q.y * 0.42) * 2.0 - 1.0)));
  vec3 wall = mix(vec3(0.09, 0.09, 0.10), lamp(aphexColC) * 0.10, 0.5) * (0.75 + 0.35 * dusty) * (1.0 - 0.45 * tiles) * light * 1.2;
  return mix(mix(wall, wood, frame), c, in1);
}

// ---- the sky ----
vec3 starsAt(vec2 p, float n, float t) {
  vec3 c = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    float fk = float(k), sc = n * (1.0 + fk * 0.9);
    vec2 q = p * sc + fk * 17.3, id = floor(q), f = fract(q) - 0.5;
    float h = h21(id + fk * 5.1), r = h21(id + 9.7);
    vec2 o = (vec2(h21(id + 2.3), h21(id + 4.9)) - 0.5) * 0.8;
    float d = length(f - o), big = pow(max(r, 0.0), 9.0), w = 1.6 * sc * uNxPx;
    float s = smoothstep(0.016 + 0.014 * r + 0.045 * big + w, 0.0, d) * min(1.0, 0.05 / max(w, 1e-4));
    float tw = 0.7 + 0.3 * sin(t * (1.0 + 3.0 * h) + h * 60.0);
    c += mix(vec3(1.0), lamp(h < 0.5 ? aphexColB : aphexColA), 0.55) * (s * (0.22 + 0.5 * r * r + 2.6 * big) + big * exp(-d * 16.0) * 0.4) * step(0.66, h) * tw;
  }
  return c;
}
uniform sampler2D uNight;
vec3 skyAt(vec3 rd, float world, float stars) {
  vec2 p = rd.xy / max(-rd.z, 0.25);
  float t = uNxTime, up = rd.y;
  vec3 b = lamp(aphexColB), c = lamp(aphexColC), a = lamp(aphexColA);
  vec2 q = p * 1.25 + vec2(t * 0.006, 0.0), w = vec2(fbm(q * 1.4 + 2.0), fbm(q * 1.4 + 8.0));
  float n = fbm(q * 1.6 + 1.9 * w + t * 0.012), m = fbm(q * 3.1 - 1.4 * w - t * 0.01);
  float cloud = smoothstep(0.42, 0.86, n), vein = smoothstep(0.10, 0.0, abs(m - 0.5)) * cloud;
  vec3 col = c * 0.010 + (mix(c, b, smoothstep(0.35, 0.75, m)) * cloud * cloud * 0.15 + a * vein * 0.07) * (0.35 + 0.75 * world);
  col += starsAt(p, 26.0, t) * 0.55 * (1.0 - stars) * (1.0 - 0.7 * cloud * world);
  if (stars > 0.002) { // over the bench: the Milky Way as it was photographed (live/night/), its own colours mixed with the palette's
    vec2 u = vec2((p.x + 0.8) / 1.6, (0.6 - p.y) / 0.65), e = smoothstep(vec2(0.0), vec2(0.06), u) * smoothstep(vec2(1.0), vec2(0.94), u);
    vec3 night = textureLod(uNight, u, max(0.0, log2(5120.0 * length(uNxCamY) / iResolution.y))).rgb;
    float lit = dot(night, vec3(0.3, 0.5, 0.2)), point = smoothstep(0.08, 0.35, lit - dot(textureLod(uNight, u, 5.0).rgb, vec3(0.3, 0.5, 0.2))); // a star, not the cloud
    night = mix(night, lit * mix(b, vec3(1.0), 0.40) * 1.25, 0.62) * (1.0 + 0.45 * point * sin(t * 2.6 + 40.0 * vn(p * 60.0)));
    col = col * (1.0 - 0.6 * stars) + night * mix(0.45, 1.0, smoothstep(0.03, 0.30, lit)) * (0.56 - 0.20 * smoothstep(0.08, 0.40, lit) * (1.0 - point)) * e.x * e.y * smoothstep(0.0, 0.10, up) * stars;
  }
  col += mix(b, c, 0.4) * exp(-max(up, 0.0) * 13.0) * (0.105 * world + 0.055 * stars) * (0.85 + 0.35 * uNxLvl); // light over the horizon
  // from high up the floor ends before the horizon does: below it lies the haze the floor ends in
  vec3 under = mix(b, c, 0.4) * 0.098 * world * (0.85 + 0.35 * uNxLvl) * smoothstep(0.0, 12.0, uNxLift);
  return mix(under, col, smoothstep(-0.03, 0.01, up));
}
// equations wheel round the letters like the stars round the pole
vec3 wheelAt(vec2 p, float much) {
  vec2 d = p - vec2(0.0, 0.17);
  float r = length(d), a = atan(d.y, abs(d.x) < 1e-5 ? 1e-5 : d.x) / 6.2831853;
  vec3 c = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    float fk = float(k), r0 = 0.62 + 0.21 * fk, h = 0.045 + 0.008 * fk;
    float v = (r - r0) / h;
    if (abs(v) > 1.0) continue;
    float row = k == 0 ? 0.850 : k == 1 ? 0.104 : 0.720;
    vec2 u = vec2(fract(-a * (4.0 + 2.0 * fk) + uNxTime * 0.012 * (k == 1 ? -1.0 : 1.0)), row + v * 0.062);
    vec3 s = textureLod(iChannel0, u, 0.0).rgb;
    c += lamp(k == 1 ? aphexColA : aphexColB) * (s.r * 0.55 + s.g * 0.25) * smoothstep(1.0, 0.8, abs(v)) * (1.0 - 0.2 * fk);
  }
  return c * much * sheetOn() * smoothstep(0.02, 0.2, p.y);
}

// ---- the letters: five cathodes as wide as the sky, on fire ----
uniform sampler2D uDigits;
// the wire of number n in a letter's place (r: from its middle, in halves of the word): how far it is, in the same measure
float skyDigit(vec2 r, float n) {
  vec2 q = r / 0.19, c = clamp(q, vec2(-0.78, -1.28), vec2(0.78, 1.28));
  return (textureLod(uDigits, vec2((n + c.x / 1.6 + 0.5) * 0.1, c.y / 2.6 + 0.5), 0.0).r + length(q - c)) * 0.19;
}
${FIRE_AT}float inkOf(vec2 q) { return smoothstep(0.006, -0.006, aphexLogoDist(q)); }
vec3 wireAt(float d, float px, vec3 gas, vec3 hot) { return hot * smoothstep(0.011 + px, 0.007, d) * 1.5 + gas * (exp(-max(d, 0.0) * 60.0) * 0.75 + exp(-max(d, 0.0) * 16.0) * 0.22); }
vec3 wordAt(vec3 ro, vec3 rd) {
  if (rd.z > -0.02) return vec3(0.0);
  float hw = wordPlace().x, fire = uNxFar.z;
  vec2 mid = vec2(0.0, wordPlace().y), q = ((ro + rd * ((SKY - ro.z) / rd.z)).xy - mid) / hw;
  if (abs(q.x) > 1.7 || q.y > 1.0 || q.y < -0.75) return vec3(0.0);
  float pw[5];
  int ni = 0;
  float best = 9.0, glow = 0.0, soft = 0.0, all = 1e-4;
  for (int i = 0; i < 5; i++) {
    pw[i] = uNxPow[i] * uNxSky[i].w;
    float d = abs(q.x - uNxLC[i]);
    if (d < best) { best = d; ni = i; }
    vec2 g = (q - vec2(uNxLC[i], 0.0)) * vec2(2.6, 3.2);
    glow += uNxPow[i] * exp(-dot(g, g));
    float near = exp(-sq(d * 5.5));
    soft += pw[i] * near; all += near;
  }
  float p = pw[ni], round1 = soft / all, t = uNxTime; // a letter's own power, and what it is between two of them
  vec3 gas = mix(mix(lamp(aphexColB), lamp(aphexColA), uNxSwap), NEON, uNxWarm), hi = mix(lamp(aphexColA), lamp(aphexColB), uNxSwap), hot = mix(hi, vec3(1.0, 0.95, 0.88), 0.35);
  float d = aphexLogoDist(q), in1 = smoothstep(0.004, -0.004, d);
  vec3 c = gas * glow * 0.060;
  // they are thick: behind the face its sides go back into the sky
  for (int k = 6; k >= 1; k--) {
    float z = SKY - float(k) * 2.4;
    vec2 u = ((ro + rd * ((z - ro.z) / rd.z)).xy - mid) / hw;
    c = mix(c, mix(gas, lamp(aphexColC), 0.35) * (0.40 - 0.045 * float(k)) * p, inkOf(u) * 0.85 * uNxSky[ni].w);
  }
  // the flames that stand on its edges (fire.ts); the letter's face lies before them
  float px = uNxPx * length(rd) / max(length(uNxCamX) * uNxFar.w, 1e-3); // a pixel, in halves of the word
  float heat = fireAt(q, px), red = 1.0 - exp(-heat * 2.2), gold = 1.0 - exp(-heat * heat * 1.7), white = 1.0 - exp(-heat * heat * heat * 0.5);
  // before the gas's own light: orange over blue were pink
  c = c * exp(-heat * 5.0) + (mix(gas, vec3(1.0, 0.20, 0.008), 0.95) * red * 0.80 + mix(hi, vec3(1.0, 0.50, 0.04), 0.95) * gold * 0.80 + hot * white * 0.44) * (1.06 - 0.18 * uNxLvl) * (1.0 - in1); // (it climbs with the kick: it need not flash with it as well)
  c += aphexLogo(q).y * gas * 0.16 * round1 * (1.0 - in1) * (1.0 - 0.85 * red);
  // the face: a plate under a mesh, white-hot along its edge
  float e = abs(d + 0.007), scale = 78.0;
  vec2 hp = q * scale, r2 = vec2(1.0, 1.7320508), hh = r2 * 0.5, ga = mod(hp, r2) - hh, gb = mod(hp - hh, r2) - hh, gg = abs(dot(ga, ga) < dot(gb, gb) ? ga : gb);
  float cell = 0.5 - max(dot(gg, vec2(0.5, 0.8660254)), gg.x), w = scale * px;
  float mesh = mix(smoothstep(0.03, 0.03 + 0.10 + w, cell), 0.8, smoothstep(0.35, 0.9, w));
  float roil = 0.75 + 0.55 * fbm(vec2(q.x * 7.0, q.y * 7.0 - t * 1.6));
  vec3 plate = (gas * 0.55 + hi * 0.10) * roil * roil * mix(0.30, 1.0, mesh);
  vec3 rim = hot * smoothstep(0.010, 0.002, e) * 1.25 + mix(gas, hi, 0.35) * exp(-e * 105.0) * 0.70;
  c = mix(c, plate * p, in1 * uNxSky[ni].w) + rim * p * smoothstep(0.06, 0.02, d);
  float gone = 1.0 - uNxSky[ni].w;
  if (gone > 0.002) { // a number stands where the letter was: a hot wire in its own light, a cold one a little behind it
    vec2 r = q - vec2(uNxLC[ni], 0.0);
    float now = skyDigit(r, uNxSky[ni].x), was = skyDigit(r, uNxSky[ni].y), m = uNxSky[ni].z;
    c += (wireAt(now, px, gas, hot) * m + wireAt(was, px, gas, hot) * (1.0 - m)) * gone * uNxPow[ni] * smoothstep(0.200, 0.115, abs(r.x)); // (its light ends where its neighbour's place begins)
  }
  return c * fire * (0.80 + 0.34 * uNxLvl + 0.45 * uNxFlash);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = (2.0 * fragCoord - iResolution.xy) / iResolution.xy;
  vec3 ray = uNxCamZ + uNxCamX * p.x + uNxCamY * p.y, rd = nrm(ray), ro = uNxCamP, col = vec3(0.0);
  if (uNxSet.w < 0.995) { // inside the glass nothing of it is seen
    float world = uNxSet.z, stars = uNxFar.y, sky = max(world, stars);
    if (uNxFar.x > 0.002) col += boardAt(ro, rd) * uNxFar.x;
    if (sky > 0.002) {
      col += skyAt(rd, world, stars) * sky * mix(1.0, uNxRoom, 0.8);
      col += wheelAt(rd.xy / max(-rd.z, 0.25), max(world * 0.30, stars * 0.10)) * sky * uNxRoom;
    }
    if (uNxFar.z > 0.002) { vec3 w = wordAt(ro, rd); col = col * (1.0 - min(1.0, max(w.r, max(w.g, w.b)))) + w; }
  }
  fragColor = vec4(toPage(max(col, 0.0)), 1.0);
}
`;

// ---- The shapes of the numbers ----

type Line = Array<[number, number]>;
/** An arc of an ellipse as a line: centre, radii, from angle a0 to a1. */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Line {
  const out: Line = [], n = 44;
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  return out;
}
const TURN = 2 * Math.PI;
/** The ten digits as bent wire, in a box x -0.5..0.5, y -1..1 (the strokes of the scene this one grew from). */
export const DIGITS: Line[][] = [
  [arc(0, 0, 0.48, 0.98, 0, TURN)],
  [[[-0.18, 0.78], [0, 1], [0, -1]]],
  [arc(0, 0.5, 0.46, 0.48, Math.PI, -0.6).concat([[-0.48, -1], [0.5, -1]])],
  [[[-0.46, 1], [0.46, 1], [-0.05, 0.12]], arc(0, -0.44, 0.48, 0.56, Math.PI * 0.62, -Math.PI * 0.85)],
  [[[0.22, -1], [0.22, 1], [-0.5, -0.4], [0.5, -0.4]]],
  [[[0.44, 1], [-0.38, 1], [-0.44, 0.08]], arc(0, -0.44, 0.48, 0.56, Math.PI * 0.75, -Math.PI * 0.85)],
  [arc(0, -0.46, 0.48, 0.54, 0, TURN), arc(0.48, -0.46, 0.96, 1.46, Math.PI * 0.5, Math.PI * 0.97)],
  [[[-0.48, 1], [0.48, 1], [-0.18, -1]]],
  [arc(0, 0.52, 0.38, 0.46, 0, TURN), arc(0, -0.46, 0.48, 0.54, 0, TURN)],
  [arc(0, 0.46, 0.48, 0.54, 0, TURN), arc(-0.48, 0.46, 0.96, 1.46, -Math.PI * 0.5, -Math.PI * 0.03)],
];
/** The logo's letters as bent wire round their outlines, 2 tall like the digits. */
const LETTER_WIRES: Line[][] = LETTERS.map(function (polys, i) {
  const cx = 600 + LETTER_CENTERS[i] * 1200 / LOGO_WIDTH;
  return polys.map(function (p) {
    const l: Line = p.map(function (v) { return [(v[0] - cx) / 120, (150 - v[1]) / 120] as [number, number]; });
    l.push(l[0]);
    return l;
  });
});

/** How far (x, y) is from a set of lines. */
function lineDist(lines: Line[], x: number, y: number): number {
  let best = 1e9;
  for (let l = 0; l < lines.length; l++) {
    const p = lines[l];
    for (let i = 1; i < p.length; i++) {
      const ax = p[i - 1][0], ay = p[i - 1][1], dx = p[i][0] - ax, dy = p[i][1] - ay;
      const t = clamp01(((x - ax) * dx + (y - ay) * dy) / Math.max(1e-12, dx * dx + dy * dy));
      const ex = ax + dx * t - x, ey = ay + dy * t - y, d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}
/** The digits as distances: ten cells side by side, each x -0.8..0.8, y -1.3..1.3. */
function digitTexture(): THREE.DataTexture {
  const w = 80, h = 130, data = new Uint16Array(w * 10 * h);
  for (let n = 0; n < 10; n++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = lineDist(DIGITS[n], ((i + 0.5) / w - 0.5) * 1.6, ((j + 0.5) / h - 0.5) * 2.6);
    data[j * w * 10 + n * w + i] = THREE.DataUtils.toHalfFloat(d);
  }
  const t = new THREE.DataTexture(data, w * 10, h, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Bent wire: a round tube of radius r along each line (all in the plane z = 0). */
function wireGeometry(lines: Line[], r: number, sides: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  lines.forEach(function (p) {
    const closed = Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6;
    const base = pos.length / 3, n = p.length;
    const dir = function (i: number): [number, number] { const a = p[i], b = p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    for (let i = 0; i < n; i++) {
      const d0 = i > 0 ? dir(i - 1) : closed ? dir(n - 2) : dir(0), d1 = i < n - 1 ? dir(i) : closed ? dir(0) : dir(n - 2);
      let nx = -(d0[1] + d1[1]), ny = d0[0] + d1[0];
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      const wide = Math.min(2.5, 1 / Math.max(0.3, -d0[1] * nx + d0[0] * ny)); // a corner is mitred
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TURN, c = Math.cos(a), s = Math.sin(a);
        pos.push(p[i][0] + nx * c * r * wide, p[i][1] + ny * c * r * wide, s * r);
        nor.push(nx * c, ny * c, s);
      }
    }
    for (let i = 0; i + 1 < n; i++) for (let k = 0; k < sides; k++) {
      const a = base + i * sides + k, b = base + i * sides + (k + 1) % sides, c = a + sides, d = b + sides;
      idx.push(a, b, c, b, d, c);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Numbers that look random and are the same on every visit. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `g` drawn once for each row of the attributes given. */
function many(g: THREE.BufferGeometry, rows: { [name: string]: [Float32Array, number] }): THREE.InstancedBufferGeometry {
  const o = new THREE.InstancedBufferGeometry();
  if (g.index) o.setIndex(g.index);
  Object.keys(g.attributes).forEach(function (k) { o.setAttribute(k, g.getAttribute(k)); });
  let n = 0;
  Object.keys(rows).forEach(function (k) { const a = new THREE.InstancedBufferAttribute(rows[k][0], rows[k][1]); o.setAttribute(k, a); n = a.count; });
  o.instanceCount = n;
  return o;
}

/** The cylinder a tube is traced in. */
function tubeBox(sides: number): THREE.BufferGeometry {
  const r = 1.07 / Math.cos(Math.PI / sides);
  return new THREE.CylinderGeometry(r, r, 4.05, sides, 1).translate(0, 1.98, 0);
}

/** Everything that stands on the bench, as one mesh. */
function bench(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  /** `loc`: the part's own coordinates times this (the screen, the dial), in place of its place in the room. */
  const add = function (g0: THREE.BufferGeometry, mat: number, id: number, m: THREE.Matrix4, loc?: number): void {
    const g = g0.index ? g0.toNonIndexed() : g0, n = g.getAttribute('position').count;
    Object.keys(g.attributes).forEach(function (k) { if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); });
    const own = loc ? (g.getAttribute('position').clone() as THREE.BufferAttribute) : null;
    g.applyMatrix4(m);
    const at = own || (g.getAttribute('position').clone() as THREE.BufferAttribute);
    if (loc) for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) * loc, at.getY(i) * loc, at.getZ(i) * loc);
    g.setAttribute('aLoc', at);
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { a[i * 2] = mat; a[i * 2 + 1] = id; }
    g.setAttribute('aMat', new THREE.BufferAttribute(a, 2));
    parts.push(g);
  };
  const at = function (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  };
  const box = function (w: number, h: number, d: number, r: number): THREE.BufferGeometry { return new RoundedBoxGeometry(w, h, d, 4, r); };
  const Q = Math.PI / 2;
  // the box the five stand on
  add(box(13.8, 0.86, 3.3, 0.13), MAT.wood, 0, at(0, 0.45, 0));
  add(box(13.3, 0.10, 2.8, 0.04), MAT.metal, 0, at(0, 0.90, 0));
  add(box(12.9, 0.56, 0.10, 0.04), MAT.metal, 0, at(0, 0.46, 1.65));
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * HX;
    add(new THREE.TorusGeometry(1.12, 0.075, 10, 48), MAT.socket, 0, at(x, 0.97, 0, Q));
    for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 10), MAT.brass, 0, at(x + Math.cos(Q * k + Q / 2) * 1.52, 0.965, Math.sin(Q * k + Q / 2) * 1.28));
  }
  for (let k = 0; k < 4; k++) {
    const x = -5.9 + k * 0.46;
    add(new THREE.SphereGeometry(0.125, 18, 12), MAT.lamp, k, at(x, 0.48, 1.70));
    add(new THREE.TorusGeometry(0.15, 0.028, 8, 28), MAT.brass, 0, at(x, 0.48, 1.71));
  }
  const sx = HX * 2.02;
  add(new THREE.SphereGeometry(0.14, 18, 12), MAT.lamp, 4, at(sx + 0.72, 0.50, 1.70));
  add(new THREE.TorusGeometry(0.17, 0.03, 8, 28), MAT.brass, 0, at(sx + 0.72, 0.50, 1.71));
  add(box(0.42, 0.50, 0.05, 0.02), MAT.brass, 0, at(sx, 0.5, 1.71));
  add(new THREE.CylinderGeometry(0.15, 0.17, 0.12, 6), MAT.lever, 1, at(sx, 0.5, 1.77, Q));
  add(new THREE.CylinderGeometry(0.075, 0.045, 0.46, 14), MAT.lever, 0, at(sx, 0.5, 1.90, Q));
  add(new THREE.SphereGeometry(0.10, 16, 12), MAT.lever, 0, at(sx, 0.5, 2.14));
  for (let k = 0; k < 3; k++) {
    const x = 1.9 + k * 0.72;
    add(new THREE.CylinderGeometry(0.19, 0.23, 0.22, 22), MAT.rubber, 0, at(x, 0.47, 1.80, Q));
    add(box(0.035, 0.17, 0.03, 0.01), MAT.lever, 1, at(x + 0.05 * (k - 1), 0.55, 1.915, 0, 0, -0.5 * (k - 1)));
  }
  add(box(2.6, 0.26, 0.03, 0.01), MAT.brass, 0, at(-1.8, 0.47, 1.70)); // a plate with nothing on it any more
  // the oscilloscope, on the left
  const L = at(-12.4, 0, -4.4, 0, 0.42);
  const put = function (g: THREE.BufferGeometry, mat: number, id: number, frame: THREE.Matrix4, m: THREE.Matrix4, loc?: number): void { add(g, mat, id, new THREE.Matrix4().multiplyMatrices(frame, m), loc); };
  put(box(5.4, 4.5, 5.0, 0.18), MAT.metal, 0, L, at(0, 2.45, 0));
  put(box(5.0, 4.1, 0.12, 0.05), MAT.metal, 0, L, at(0, 2.45, 2.5));
  put(new THREE.CircleGeometry(1.32, 48), MAT.screen, 0, L, at(-0.95, 2.95, 2.58), 0.70);
  put(new THREE.TorusGeometry(1.36, 0.10, 12, 56), MAT.lever, 1, L, at(-0.95, 2.95, 2.58));
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) put(new THREE.CylinderGeometry(0.19, 0.22, 0.24, 20), MAT.rubber, 0, L, at(1.15 + i * 0.75, 1.25 + j * 0.85, 2.66, Q));
  for (let i = 0; i < 4; i++) put(new THREE.CylinderGeometry(0.10, 0.10, 0.18, 14), MAT.brass, 0, L, at(-1.95 + i * 0.66, 0.95, 2.62, Q));
  put(new THREE.TorusGeometry(1.1, 0.09, 10, 28, Math.PI), MAT.lever, 1, L, at(0, 4.68, 0));
  // the meter, on the right
  const R = at(12.2, 0, -4.2, 0, -0.44);
  put(box(4.6, 3.5, 3.4, 0.16), MAT.wood, 0, R, at(0, 1.80, 0));
  put(box(4.1, 3.0, 0.12, 0.05), MAT.metal, 0, R, at(0, 1.80, 1.70));
  put(new THREE.PlaneGeometry(3.3, 1.75), MAT.dial, 0, R, at(0, 2.25, 1.78), 0.72);
  put(box(3.55, 0.10, 0.10, 0.03), MAT.lever, 1, R, at(0, 3.16, 1.79));
  put(box(3.55, 0.10, 0.10, 0.03), MAT.lever, 1, R, at(0, 1.34, 1.79));
  put(box(0.10, 1.90, 0.10, 0.03), MAT.lever, 1, R, at(-1.72, 2.25, 1.79));
  put(box(0.10, 1.90, 0.10, 0.03), MAT.lever, 1, R, at(1.72, 2.25, 1.79));
  for (let i = 0; i < 3; i++) put(new THREE.CylinderGeometry(0.20, 0.24, 0.24, 20), MAT.rubber, 0, R, at(-1.1 + i * 1.1, 0.78, 1.86, Q));
  // a brass top. It spins, whichever world this is
  add(new THREE.LatheGeometry([[0, 0], [0.035, 0.05], [0.10, 0.20], [0.42, 0.34], [0.46, 0.40], [0.42, 0.46], [0.13, 0.54], [0.06, 0.60], [0.05, 0.92], [0.075, 0.95], [0.06, 0.99], [0, 1.0]].map(function (v) { return new THREE.Vector2(v[0], v[1]); }), 40), MAT.top, 0, at(TOP[0], TOP[1], TOP[2]));
  // cables on the bench
  const cable = function (p: number[][], r: number): void {
    const c = new THREE.CatmullRomCurve3(p.map(function (v) { return new THREE.Vector3(v[0], v[1], v[2]); }));
    add(new THREE.TubeGeometry(c, 60, r, 9), MAT.rubber, 0, new THREE.Matrix4());
  };
  cable([[-6.8, 0.5, -0.4], [-8.0, 0.14, 0.6], [-9.4, 0.12, 1.8], [-11.4, 0.12, 1.0], [-11.7, 0.4, -1.4], [-11.6, 0.95, -1.9]], 0.11);
  cable([[-6.8, 0.42, 0.3], [-8.4, 0.12, 1.6], [-10.6, 0.12, 3.0], [-13.6, 0.12, 2.4], [-17.0, 0.12, 4.6]], 0.09);
  cable([[6.8, 0.5, -0.4], [8.2, 0.13, 0.4], [9.2, 0.12, 1.5], [10.6, 0.12, 0.8], [10.9, 0.5, -1.6], [11.3, 0.78, -2.3]], 0.11);
  cable([[6.8, 0.42, 0.5], [8.6, 0.12, 2.2], [11.5, 0.12, 3.4], [14.5, 0.12, 2.2], [19.0, 0.12, 3.6]], 0.08);
  return mergeGeometries(parts);
}

/** One blending for what covers (its colour comes with its cover), one for what only shines. */
const COVERS = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const SHINES = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false };

/** The scene: the far picture through the Shadertoy kit, and before it the bench, the tubes, the field, the forest. */
class NixieScene extends ShadertoyScene {
  moves = MOVES;
  /** It tells its own story, and its drop is its own bang. */
  story: OwnStory = { drop: 'own' };
  /** What of it is seen over the scene before it, and after it. */
  hint: NixieHint;
  private back = { value: null as THREE.Texture | null };
  private sheet = { value: null as THREE.Texture | null };
  private shown: Array<{ mesh: THREE.Mesh; on: () => boolean }> = [];

  constructor(private drv: NixieDriver, private fire = new WordFire(), private night = new Stock('night'), digits = digitTexture()) {
    super({
      name: 'Nixie',
      kind: 'both',
      bloom: drv.bloom,
      time: 'seconds',
      cubeSize: 1024,
      common: UNIFORMS,
      uniforms: Object.assign({ uDigits: { value: digits }, uNight: { value: night.picture('milkyway.webp', { colour: true }) } }, drv.uniforms, fire.uniforms),
      onFrame: function (f: Frame) { drv.update(f); fire.draw(drv.burning, drv.uniforms.uNxFar.value.z > 0.002); },
      passes: [
        { id: 'A', glsl: BUF_A },
        { id: 'B', glsl: BUF_B },
        { id: 'D', glsl: SHEET, channels: { 0: { source: 'cube' } } },
        { id: 'cube', glsl: CUBE_A, float: 'full', channels: { 0: { source: 'A' }, 1: { source: 'B' }, 2: { source: 'cube' } } },
        { id: 'image', glsl: IMAGE, channels: { 0: { source: 'D', wrap: 'repeat' } } },
      ],
    });
    this.camera = drv.camera as unknown as THREE.OrthographicCamera; // the kit's own pictures fill the frame whatever the camera
    const v = drv.uniforms;
    this.hint = new NixieHint(digits);
    const uniforms = Object.assign({ uBack: this.back, uSheet: this.sheet, uDigits: { value: digits }, uSdf: U.uSdf,
      uColA: U.uColA, uColB: U.uColB, uColC: U.uColC, uBass: U.uBass, uMid: U.uMid, uHigh: U.uHigh, uTime: U.uTime, uInt: U.uInt }, v) as { [k: string]: THREE.IUniform };
    const plain = { value: 1 }, image = { value: -1 };
    const add = (order: number, g: THREE.BufferGeometry, vs: string, fs: string, o: THREE.ShaderMaterialParameters, on: () => boolean, mirror = plain): void => {
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({ uMir: mirror }, uniforms), vertexShader: vs, fragmentShader: fs }, o)));
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.shown.push({ mesh, on });
    };
    const out = function (): boolean { return v.uNxSet.value.w < 0.995; };               // anything but deep inside the glass
    const lab = function (): boolean { return out() && v.uNxBench.value > 0.002; };
    const five = function (): boolean { return out() && v.uNxSet.value.y > 0.002; };
    const field = function (): boolean { return out() && v.uNxField.value.z > 2.5; };
    const world = function (): boolean { return out(); };
    const inside = function (): boolean { return v.uNxSet.value.w > 0.002; };

    // ---- the bench, the five, the field ----
    add(1, new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), FLOOR_VS, FLOOR_FS, Object.assign({}, COVERS, { depthWrite: true }), world);
    const props = bench();
    const row = { aTube: [new Float32Array([0, 1, 2, 3, 4]), 1] as [Float32Array, number] };
    const cells = new Float32Array(COLS * ROWS * 2);
    for (let r = 0, i = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++, i += 2) { // the farthest first: each lies over those behind it
      cells[i] = c % 2 ? (c + 1) / 2 : -c / 2;
      cells[i + 1] = ROWS - 1 - r;
    }
    const hero = many(tubeBox(24), row), all = many(tubeBox(8), { aCell: [cells, 2] });
    const FIELDS = { defines: { FIELD_TUBES: 1 } };
    const under = { side: THREE.BackSide, depthTest: false, depthWrite: false };
    add(2, props, PROP_VS, PROP_FS, Object.assign({}, COVERS, under), lab, image);
    add(3, all, TUBE_VS, TUBE_FS, Object.assign({}, COVERS, under, FIELDS), field, image);
    add(4, hero, TUBE_VS, TUBE_FS, Object.assign({}, COVERS, under), five, image);
    add(5, props, PROP_VS, PROP_FS, Object.assign({}, COVERS, { depthWrite: true }), lab);
    add(6, many(new THREE.PlaneGeometry(2, 2), row), HALO_VS, HALO_FS, SHINES, five);
    add(7, all, TUBE_VS, TUBE_FS, Object.assign({}, COVERS, { depthWrite: false }, FIELDS), field);
    add(8, hero, TUBE_VS, TUBE_FS, Object.assign({}, COVERS, { depthWrite: false }), five);
    const count = function (n: number): Float32Array { return new Float32Array(n).map(function (_x, i) { return i; }); };
    const pick = function (f: (p: number[]) => number[]): [Float32Array, number] { return [new Float32Array(([] as number[]).concat(...PLACES.map(f))), 4]; };
    add(9, many(new THREE.PlaneGeometry(2, 2), { aOne: [count(PLACES.length), 1], aAt: pick(function (p) { return p.slice(0, 4); }), aLine: pick(function (p) { return LINES[p[4]]; }), aNext: pick(function (p) { return LINES[p[5]]; }) }), AIR_VS, AIR_FS, SHINES, function () { return out() && v.uNxAir.value.x > 0.002; });
    const seeds = function (n: number, seed: number): Float32Array { const r = dice(seed); return new Float32Array(n * 4).map(function () { return r(); }); };
    add(10, many(new THREE.PlaneGeometry(2, 2), { aSeed: [seeds(1400, 7), 4] }), MOTE_VS, MOTE_FS, SHINES, out);

    // ---- the forest inside the glass ----
    add(20, new THREE.PlaneGeometry(2, 2), SCREEN_VS, DEEP_FS, Object.assign({}, COVERS, { depthTest: false, depthWrite: false }), inside);
    const r = dice(20), glowAt: number[] = [], glowHow: number[] = [];
    for (let n = 0; n < 15; n++) {
      const letter = n >= 10, wild = letter ? 3 : 11, c = letter ? wild : wild + 1, at = new Float32Array(c * 4), how = new Float32Array(c * 4);
      for (let i = 0; i < wild; i++) {
        const side = letter ? (n + i) % 2 ? 1 : -1 : r() < 0.5 ? -1 : 1, off = r(), size = letter ? 4.4 + 1.2 * r() : 2.1 + 3.2 * r() * r();
        const x = side * (letter ? 7.2 + 3 * off : 3.6 + size * 0.45 + 15 * off * off), y = letter ? 1.5 + 2 * r() : (r() - 0.42) * 9;
        at.set([x, y, letter ? ((n - 10) / 5 + i) / wild : (i + r()) / wild, size], i * 4);
        how.set([-side * (0.15 + 0.55 * r()), r(), letter ? 1 : 0, n], i * 4);
      }
      if (!letter) { at.set([0, 0.9, 0, 5.2], wild * 4); how.set([0, 0.13 + n * 0.07, 2, n], wild * 4); }
      for (let i = 0; i < c * 4; i++) { glowAt.push(at[i]); glowHow.push(how[i]); }
      add(21, many(wireGeometry(letter ? LETTER_WIRES[n - 10] : DIGITS[n], letter ? 0.03 : 0.042, 9), { aAt: [at, 4], aHow: [how, 4] }), WIRE_VS, WIRE_FS, Object.assign({}, COVERS, { depthWrite: true }), inside);
    }
    const rods = new Float32Array(230 * 4), q = dice(77);
    for (let i = 0; i < 230; i++) { const side = q() < 0.5 ? -1 : 1, off = q(); rods.set([side * (2.4 + 23 * off * off), 0.018 + 0.10 * Math.pow(q(), 5), (i + q()) / 230, q()], i * 4); }
    add(22, many(new THREE.CylinderGeometry(1, 1, 46, 7, 60, true), { aAt: [rods, 4] }), ROD_VS, ROD_FS, Object.assign({}, COVERS, { depthWrite: true }), inside);
    add(23, many(new THREE.PlaneGeometry(2, 2, 48, 14), { aOne: [count(6), 1] }), SMOKE_VS, SMOKE_FS, Object.assign({ side: THREE.DoubleSide }, SHINES), inside);
    add(24, many(new THREE.PlaneGeometry(2, 2), { aAt: [new Float32Array(glowAt), 4], aHow: [new Float32Array(glowHow), 4] }), GLOW_VS, GLOW_FS, Object.assign({ side: THREE.DoubleSide }, SHINES), inside);
    add(25, many(new THREE.PlaneGeometry(2, 2), { aSeed: [seeds(700, 11), 4] }), ION_VS, ION_FS, SHINES, inside);
    add(30, new THREE.PlaneGeometry(2, 2), SCREEN_VS, FLASH_FS, Object.assign({}, SHINES, { depthTest: false }), function () { return v.uNxFlash.value > 0.002; });
  }

  load(): Promise<void> { return Promise.all([this.fire.load(), this.night.load()]).then(function () { /* both are in */ }); }
  passScenes(): THREE.Scene[] { return super.passScenes().concat(this.fire.passes()); }

  enter(): void { super.enter(); this.drv.enter(); } // every visit starts anew

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.drv.aspect = w / h;
  }

  update(f: Frame): void {
    super.update(f);
    const D = this.passes[2], I = this.passes[4];
    this.sheet.value = D.targets[D.latest].texture;
    this.back.value = I.targets[I.latest].texture;
    this.bloom = this.drv.bloom;
    this.split = this.drv.look.split;
    for (let i = 0; i < this.shown.length; i++) this.shown[i].mesh.visible = this.shown[i].on();
  }
}

export function nixie(): ShadertoyScene { return new NixieScene(new NixieDriver()); }

// ---------------------------------------------------------------------------
// Cube A and Buffers A and B are the original's tabs, unchanged: they decode the picture of handwritten equations
// (JPEG 2000 coefficients). The original's microphone pass is gone: NixieDriver hears the page's beat instead.

const CUBE_A = String.raw`/*
Adapted from Selfie, Tonny Espeset, 2026
https://www.shadertoy.com/view/NfXcWB
JPEG 2000 coefficient extraction and sparse tile transport experiment.
*/
const int W = 1024, H = 512;
const int TILEX = 128, TILEY = 64;
const int GROUPS = 768;
const int NACTIVE = 2701;
const int PAYLOAD_BYTES = 65487;
const int F_DECODE = 4, F_IDWT = 8, F_READY = 18;
const ivec2 SIZES[6] = ivec2[](ivec2(1024,512),ivec2(512,256),ivec2(256,128),ivec2(128,64),ivec2(64,32),ivec2(32,16));
const float QSTEP[16] = float[](3.351093769,3.351093769,3.351093769,1.675546885,1.675546885,1.675546885,0.837773442,0.837773442,0.837773442,0.418886721,0.418886721,0.418886721,0.209443361,0.209443361,0.209443361,0.209443361);
const float A97 = -1.586134342, B97 = -.052980119, G97 = .882911076, D97 = .443506852, K97 = 1.230174105;
int gZero = 0;
vec3 faceDir(int face, vec2 st) {
    if (face == 0) return vec3(1., -st.y, -st.x);
    if (face == 1) return vec3(-1., -st.y, st.x);
    if (face == 2) return vec3(st.x, 1., st.y);
    if (face == 3) return vec3(st.x, -1., -st.y);
    if (face == 4) return vec3(st.x, -st.y, 1.);
    return vec3(-st.x, -st.y, -1.);
}
vec4 own(int face, ivec2 p) { return textureLod(iChannel2, faceDir(face, (vec2(p) + .5) / 512. - 1.), 0.); }
vec4 packedTx(int w) { return own(1, ivec2(w & 1023, w >> 10)); }
uint wordAt(int w) { uvec4 b = uvec4(packedTx(w)); return b.x | (b.y << 8) | (b.z << 16) | (b.w << 24); }
uint bitsAt(int i, int n) {
    int w = i >> 5, sh = i & 31;
    uint v = wordAt(w) >> sh;
    if (sh + n > 32) v |= wordAt(w + 1) << (32 - sh);
    return v & ((1u << n) - 1u);
}
uint byteAt(int i) { return bitsAt(i * 8, 8); }
int countBits(uint x) {
    x -= (x >> 1) & 0x55555555u;
    x = (x & 0x33333333u) + ((x >> 2) & 0x33333333u);
    return int((((x + (x >> 4)) & 0x0f0f0f0fu) * 0x01010101u) >> 24);
}
float stepAt(ivec2 p) {
    for (int l = gZero; l < 5; l++) {
        bvec2 hi = greaterThanEqual(p, SIZES[l+1]);
        if (any(hi)) return QSTEP[l*3 + (hi.x ? (hi.y ? 2 : 0) : 1)];
    }
    return QSTEP[15];
}
int coeff(ivec2 p, int plane) {
    ivec2 t = p >> 3;
    int idx = plane * TILEX * TILEY + t.y * TILEX + t.x;
    uint mask = wordAt((idx >> 5) * 2);
    uint bit = 1u << (idx & 31);
    if ((mask & bit) == 0u) return 0;
    int j = int(wordAt((idx >> 5) * 2 + 1)) + countBits(mask & (bit - 1u));
    int o = GROUPS * 8 + NACTIVE * 2 + int(bitsAt((GROUPS * 8 + j * 2) * 8, 16));
    int n = int(byteAt(o));
    uint rows = byteAt(o+1);
    int y = p.y & 7, x = p.x & 7;
    uint rb = 1u << y;
    if ((rows & rb) == 0u) return 0;
    int r = countBits(rows & (rb-1u));
    uint row = byteAt(o+2+r);
    uint xb = 1u << x;
    if ((row & xb) == 0u) return 0;
    int k = countBits(row & (xb-1u));
    for (int i = gZero; i < r; i++) k += countBits(byteAt(o+2+i));
    uint v = bitsAt((o+2+countBits(rows))*8+k*n,n);
    return (v & 1u) != 0u ? -int((v+1u)>>1) : int(v>>1);
}
// CDF 9/7 inverse lifting, adapted from Espeset's synth().
vec3 lineAt(ivec2 at, ivec2 dir, int p, int len) {
    int period = 2 * len - 2;
    p = abs(p) % period;
    p = p < len ? p : period-p;
    int i = (p & 1) == 0 ? p >> 1 : ((len+1)>>1) + (p>>1);
    return own(0, at + dir * (i - (at.x*dir.x+at.y*dir.y))).rgb;
}
vec3 synth(ivec2 at, ivec2 dir, int len) {
    int n = at.x*dir.x + at.y*dir.y, e = n & ~1;
    vec3 s0 = K97*lineAt(at,dir,e-2,len), s1 = K97*lineAt(at,dir,e,len);
    vec3 s2 = K97*lineAt(at,dir,e+2,len), s3 = K97*lineAt(at,dir,e+4,len);
    vec3 d0 = (2./K97)*lineAt(at,dir,e-3,len), d1 = (2./K97)*lineAt(at,dir,e-1,len);
    vec3 d2 = (2./K97)*lineAt(at,dir,e+1,len), d3 = (2./K97)*lineAt(at,dir,e+3,len), d4 = (2./K97)*lineAt(at,dir,e+5,len);
    s0 -= D97*(d0+d1); s1 -= D97*(d1+d2); s2 -= D97*(d2+d3); s3 -= D97*(d3+d4);
    d1 -= G97*(s0+s1); d2 -= G97*(s1+s2); d3 -= G97*(s2+s3);
    s1 -= B97*(d1+d2); s2 -= B97*(d2+d3);
    return (n & 1) == 0 ? s1 : d2-A97*(s1+s2);
}
void mainCubemap(out vec4 c, in vec2 f, in vec3 ro, in vec3 rd) {
    vec3 a = abs(rd);
    int face = a.x > max(a.y,a.z) ? (rd.x > 0. ? 0 : 1) : a.y > a.z ? (rd.y > 0. ? 2 : 3) : (rd.z > 0. ? 4 : 5);
    ivec2 t = ivec2(f);
    int frame = iFrame;
    gZero = min(frame,0);
    if (face > 1) discard;
    if (frame >= F_READY) { if (face != 0) discard; c=own(0,t); return; }
    if (face == 1) {
        int i = t.y*1024+t.x;
        if (frame < 4 && i*4 < PAYLOAD_BYTES) {
            int j = i & 8191;
            if (j/2048 == frame) {
                int k = j & 2047;
                ivec2 p = ivec2(k & 63,k >> 6);
                c = i < 8192 ? texelFetch(iChannel0,p,0) : texelFetch(iChannel1,p,0);
                return;
            }
        }
        c=own(1,t); return;
    }
    if (t.x >= W || t.y >= H) { c=vec4(0); return; }
    c=own(0,t);
    if (frame >= F_DECODE && frame < F_IDWT && (t.y & 3)==frame-F_DECODE) {
        c=vec4(vec3(float(coeff(t,0)),float(coeff(t,1)),float(coeff(t,2)))*stepAt(t),1.);
    } else if (frame >= F_IDWT && frame < F_READY) {
        int k=frame-F_IDWT;
        ivec2 len=SIZES[4-k/2];
        ivec2 dir=(k&1)==0 ? ivec2(0,1) : ivec2(1,0);
        if (all(lessThan(t,len))) c=vec4(synth(t,dir,(k&1)==0 ? len.y : len.x),1.);
    }
}
`;

const BUF_A = String.raw`/*
Converted by Wavelet2GLSL.
Coefficient transport adapted from Selfie, Tonny Espeset, 2026.
https://www.shadertoy.com/view/NfXcWB
*/
// Four bytes an int, low first; short arrays compile faster
#define I ivec4
const int NVEC = 2048;
I dataWords(int k) {
    const I PAGE0[95] = I[95](I(-1,0,0,32),I(0,32,0,32),I(-1,32,-16793754,64),I(0,90,0,90),I(2145386495,90,-1,120),I(-2143551488,152,786823,157),I(1048575,164,2147405682,184),I(-939639780,208,-190025729,227),I(65535,250,536862768,266),I(-268468226,284,-16777217,313),I(-1,344,141574399,376),I(872284142,389,2139094552,414),I(-1,437,182,469),I(8132608,474,803100,481),I(134217727,488,0,515),I(-536870912,515,31064008,518),I(-1,535,0,567),I(-134217728,567,33554431,572),I(-1,597,0,629),I(2013268992,629,16748087,635),I(2144305119,652,-1,679),I(53030,711,7680,720),I(983055,724,2145386496,732),I(65534,742,0,757),I(1074200575,757,-2097152,776),I(1536,787,0,789),I(-1,789,4169726,821),I(0,840,0,840),I(-1,840,4194303,872),I(0,894,0,894),I(134154239,894,1941223,916),I(0,931,0,931),I(0,931,0,931),I(0,931,0,931),I(-16793626,931,-16793754,958),I(0,984,0,984),I(-1,984,-1,1016),I(0,1048,0,1048),I(-78238,1048,1610534752,1071),I(0,1092,0,1092),I(536862768,1092,536862768,1110),I(-1,1128,-1,1160),I(7340287,1192,7340287,1203),I(-1,1214,-1,1246),I(183,1278,53,1284),I(0,1288,1057894400,1288),I(0,1299,0,1299),I(0,1299,534771712,1299),I(0,1316,0,1316),I(0,1316,2122283008,1316),I(0,1333,0,1333),I(0,1333,33751040,1333),I(-1,1336,-1,1368),I(4096,1400,64,1401),I(-4194304,1402,-2097152,1412),I(-1040974212,1423,1907,1444),I(-2097152,1452,-2097152,1463),I(-234881025,1474,2043,1503),I(4169726,1513,4165630,1532),I(-131141,1550,1021,1579),I(4194303,1588,4194303,1610),I(-2124354557,1632,112,1643),I(1940709,1646,1940709,1659),I(1024,1672,0,1673),I(0,1673,0,1673),I(0,1673,0,1673),I(0,1673,0,1673),I(0,1673,0,1673),I(-2143420416,1673,787399,1679),I(-2143551488,1688,787335,1693),I(-939639788,1701,-55817217,1719),I(-939639788,1741,-190034945,1759),I(-134217858,1780,-1,1809),I(-402669698,1841,-16908289,1868),I(-201326610,1898,2122317823,1926),I(469532398,1955,2139094040,1977),I(8132608,1999,804632,2006),I(8132608,2014,812316,2021),I(-536870912,2030,31195080,2033),I(-536870912,2051,31162312,2054),I(-134217728,2071,33554431,2076),I(-134217728,2101,33554415,2106),I(939527680,2130,16748087,2136),I(671092224,2153,16748039,2158),I(65382,2173,3584,2185),I(57122,2188,3584,2197),I(65534,2200,0,2215),I(32510,2215,0,2228),I(512,2228,0,2229),I(512,2229,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230));
    const I PAGE1[95] = I[95](I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(0,2230,0,2230),I(-1,2230,-1,2262),I(25184391,2294,-863993784,2302),I(-1,2310,-1,2342),I(0,2374,-1946157056,2374),I(0,2377,1041117184,2377),I(0,2387,1041117184,2387),I(0,2397,2143287296,2397),I(0,2416,1073737728,2416),I(0,2434,1983805440,2434),I(0,2448,1983805440,2448),I(0,2462,637665280,2462),I(0,2466,131072,2466),I(4096,2467,64,2468),I(4096,2469,64,2470),I(-2115764612,2471,1907,2490),I(-2115764612,2498,1907,2517),I(-570425345,2525,2047,2555),I(-775946241,2566,2043,2593),I(-33685573,2603,1021,2631),I(-131653,2640,1005,2668),I(-2124362749,2676,97,2686),I(23129089,2689,96,2698),I(1024,2700,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701));
    const I PAGE2[95] = I[95](I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701));
    const I PAGE3[95] = I[95](I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701));
    const I PAGE4[95] = I[95](I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(0,2701,0,2701),I(6422528,19267780,30343560,38732296),I(45875854,53740278,60818276,67830740),I(72025155,73335893,75891822,78775458),I(81986756,84870391,86377751,87688499),I(94831941,107677193,118097613,124782395),I(129238936,132319196,136054780,140314685),I(143657061,148375722,154798339,161614199),I(167905743,175704629,184027832,190647086),I(194317193,196348834,198577092,204147714),I(206375999,209390683,215092396,218565861),I(221056293,221646129,224070994,225316201),I(226364787,232459664,240979475,249368218),I(256315151,261033852,263327650,265883589),I(270012406,273748026,277680231,279515301),I(282857655,286658811,292229448,297734551),I(299831749,305074714,308548160,315036304),I(317526744,324080416,331420548,333714389),I(337515518,342824012,346952841,353965291),I(359404869,366155164,370284024,376903231),I(380180131,380966576,381556410,382277317),I(383129296,383915742,388830950,398464890),I(404756461,410654795,416225440,423041285),I(429791593,434248132,436279802,437459464),I(438114841,438901282,439884337,443554391),I(444930681,448273040,450960077,455219969),I(459283264,463215470,464395172,465247159),I(466361279,467934160,469638126,471473169),I(475339821,480189555,483007682,485039327),I(486808819,491265308,496115045,500047288),I(502603227,505486865,509615692,510402148),I(511188592,513744524,515841706,516562630),I(517676755,521412333,527769404,534716324),I(541925398,547692671,554377429,561652032),I(568926640,572269080,574038560,578888296),I(583344806,586883813,592257820,596124514),I(602547138,608707607,609952849,614343812),I(615916720,616834239,618144968,621094129),I(625878311,626533715,628696420,632759705),I(635053522,639968768,643311176,644032092),I(646784625,650258088,654124768,655828737),I(658581296,661137239,665397122,667756467),I(671229943,672802831,675293231,678766670),I(681388174,683288749,685779156,689973505),I(693250355,696199544,699083153,702818760),I(705047019,707799594,710486595,713697907),I(716057231,720120525,724118283,728050504),I(731851649,736242624,743975958,751381638),I(756559099,760229167,763899231,768093619),I(770584042,772419065,773008911,777072172),I(778579554,779365998,781725304,784084643),I(786771661,787427050,788279029,791424792),I(792997683,797519719,799354784,801255340),I(802893775,807546883,811085872,814297215),I(817180832,820326604,824455422,825635121),I(827797830,830943595,835465648,838218209),I(841036299,844575286,850276995,851980986),I(853947095,856830710,861090612,862073689),I(864629616,866136983,866988966,869086137),I(871445470,874984465,878130240,878654555),I(879965294,880489591,883504259,886256826),I(887174361,890909936,892351788,894776631),I(899757429,906704346,912799285,916600461),I(920336052,926955279,933246832,936851394),I(941438954,947861577,954349747,960182550),I(966080878,971979216,973355517,974731788),I(976828963,980892245,984300188,987511495),I(991116038,993082146,994065206,995179335),I(996424536,998259569,1001929626,1004223436),I(1007762425,1010187307,1012808779,1014905963),I(1016282247,1017986206,1021459655,1023884533),I(1027554597,1029848409,1032207733,1034042769),I(1036336568,1039941096,1041513989,1043676699),I(1045052993,1047019096,1048854137,1052393115),I(1054424774,1056390887,1060126475,1063665489),I(1068384141,1072709569,1074610182,1079001139),I(1084571770,1091977434,1097810234,1105412519),I(1113997866,1121665699,1127695115,1131430747),I(1136018322,1142375396,1147028538,1153123473),I(1161118965,1168131440,1173636557,1174160888),I(1175930378,1177634349,1178945083,1180059218),I(1181632096,1185564297,1187792572,1189627609),I(1191069426,1193887500,1195788078,1200441186),I(1202538408,1205225402,1209092085,1214531646),I(1219250311,1221609654,1225345251,1227835684),I(1231702350,1235634560,1239566786,1242122757),I(1245661731,1249725024,1253526172,1257327316),I(1261062926,1264995143,1268271998,1271876533),I(1275284455,1278823454,1282755673,1286556816),I(1290489040,1294224649,1298484546,1302285698),I(1303465389,1306152386,1311788545,1313951309),I(1315589728,1316900466,1317424770,1318473355));
    const I PAGE5[95] = I[95](I(1319063195,1320046243,1320963762,1323912928),I(1328828176,1331056457,1337216893,1341083602),I(1342984193,1345343527,1346064436,1347309631),I(1349013602,1351503997,1353797805,1354322101),I(1354911933,1355436230,1355960526,1356484822),I(1357009118,1357533414,1358188783,1358713080),I(1359761664,1362317610,1365856592,1368478093),I(1370968484,1373721050,1375425013,1378767381),I(1382175303,1385058935,1387811491,1391219410),I(1396724485,1404588932,1412781048,1415730253),I(1419007098,1421890727,1424708821,1427854595),I(1433294141,1440109996,1447319060,1448498766),I(1449612897,1453217407,1454986922,1455904445),I(1456887506,1458591453,1459836660,1461475091),I(1462458146,1464489784,1467438950,1468684163),I(1470388116,1472944058,1475827678,1478383627),I(1479825453,1481791554,1484413036,1485723783),I(1487100056,1489459384,1492277463,1494702339),I(1498044709,1504074096,1507940801,1513904654),I(1520851580,1526749909,1533500223,1537301372),I(1544313820,1549753390,1555520645,1558600896),I(1564433674,1570135411,1575574977,1580686868),I(1585471080,1590189735,1595956981,1601199941),I(1606180751,1611030488,1613455392,1614045231),I(1616535636,1617911915,1618960502,1619812486),I(1621516433,1622630579,1624531139,1627349226),I(1628791044,1634165060,1636327804,1639473562),I(1644716519,1648779811,1652187760,1653105278),I(1656054443,1657627336,1659265755,1661166330),I(1663066895,1665622836,1670669166,1672569766),I(1675715523,1680172041,1683383353,1685808243),I(1686594689,1688888482,1690264763,1691378885),I(1694000353,1699112240,1704355175,1709532603),I(1713333758,1720804953,1726768823,1729980162),I(1735288644,1742235555,1747806210,1754425444),I(1759668417,1766746394,1771071860,1778149828),I(1782409765,1786800748,1789946514,1794140877),I(1795844855,1801612093,1806396289,1808427965),I(1811049435,1815637017,1818389577,1823829139),I(1827237077,1832611087,1836150105,1842310559),I(1844604398,1845325302,1848929815,1850568254),I(1853910620,1857187482,1860660942,1864789764),I(1868590899,1870360429,1871409030,1871998864),I(1872785306,1874816932,1876651987,1878159335),I(1881108497,1883861043,1887596644,1890218144),I(1892708554,1894084828,1894871273,1897033978),I(1901162804,1905750383,1910141364,1917350407),I(1923117682,1928295114,1933210385,1934193476),I(1935766352,1939501955,1942844339,1945400290),I(1950053388,1953330254,1958376599,1962898647),I(1964209414,1966241060,1967289654,1969190225),I(1971221870,1972336010,1974105500,1975940535),I(1977710038,1979151852,1980659203,1982363162),I(1984132663,1985705550,1986885218,1988458105),I(1989834383,1991145125,1992718010,1994356433),I(1995929324,1997502210,1998944026,2000647985),I(2002417486,2003990374,2005497722,2007070613),I(2009102256,2010871757,2012641256,2014476291),I(2016835616,2020702292,2025486474,2030401772),I(2033154344,2034858307,2037021019,2039773573),I(2044623291,2047769070,2049014294,2050325029),I(2052356678,2053470808,2055305844,2057599637),I(2058779314,2060614340,2062777055,2064546563),I(2066250522,2067757876,2069527371,2071624558),I(2073197445,2074508186,2076212147,2077653962),I(2079095779,2080668664,2082634768,2084273200),I(2085977159,2087484512,2089254008,2091482267),I(2093186230,2094693580,2096397543,2098691336),I(2100919590,2102885705,2105048420,2106359175),I(2106883472,2107997599,2108521897,2109504945),I(2110488000,2112912849,2114092537,2117041674),I(2120842831,2121956978,2125102725,2126085813),I(2127134400,2130738909,2134343447,2135785278),I(2138079068,2140766091,2143977401,-2146664479),I(-2145943533,-2142142408,-2138800032,-2135785299),I(-2133032759,-2131328799,-2128510691,-2127920859),I(-2126085842,-2122546848,-2118745703,-2115599924),I(-2111864318,-2108521927,-2105179536,-2102033765),I(-2098822451,-2095217919,-2091416775,-2088205455),I(-2084142170,-2080472095,-2076670951,-2073000874),I(-2069789556,-2067430224,-2064612134,-2062580482),I(-2060090075,-2057927355,-2055568019,-2053732986),I(-2051897948,-2049538619,-2047179286,-2044754418),I(-2041870794,-2039445924,-2036758909,-2033809739),I(-2032040227,-2028894490,-2024896735,-2020964495),I(-2016639074,-2010609657,-2009954259,-2007398319),I(-2003400584,-2001499992,-1996322604,-1994356452),I(-1993176788,-1992652490,-1991341755,-1988720279),I(-1984656995,-1983215171,-1981904428,-1980855838),I(-1979807238,-1979282942,-1978299894,-1976661464),I(-1974826437,-1973712303,-1972663707,-1970238842),I(-1967224147,-1964537120,-1962308871,-1960342752),I(-1958245586,-1956148402,-1953068167,-1951757414),I(-1949267016,-1948677164,-1946711064,-1943434240),I(-1941271490,-1939698603,-1936683917,-1933865814));
    const I PAGE6[95] = I[95](I(-1929999148,-1927049962,-1924494023,-1922593450),I(-1919251076,-1915253323,-1913942553,-1910010362),I(-1906930107,-1904505248,-1902342504,-1898869072),I(-1896640791,-1894936831,-1893626085,-1889562822),I(-1887006863,-1885892725,-1884647517,-1882157132),I(-1880584235,-1878487043,-1877045230,-1875865563),I(-1873833927,-1870819220,-1869311856,-1867738976),I(-1866166091,-1864920888,-1862954772,-1860857604),I(-1856794313,-1853189763,-1850764901,-1850109517),I(-1847815738,-1845128730,-1841196503,-1838050728),I(-1836084601,-1831431500,-1828809992,-1827433724),I(-1824287949,-1819372690,-1816947796,-1815178297),I(-1812753428,-1807838184,-1805413310,-1799777145),I(-1795517231,-1788111561,-1782803055,-1776642580),I(-1770809780,-1766877554,-1761175837,-1756129500),I(-1750755457,-1748133967,-1743677461,-1740597208),I(-1736206236,-1730963285,-1725982470,-1721067190),I(-1718118023,-1713137212,-1709532680,-1704879559),I(-1704093080,-1701668239,-1699964250,-1699112268),I(-1698391360,-1697867064,-1695245614,-1693672700),I(-1691968752,-1690723542,-1689740481,-1688888498),I(-1687315620,-1686267015,-1685546108,-1683973221),I(-1682924630,-1682138186,-1681613888,-1680303151),I(-1679778852,-1679057948,-1677550595,-1676764150),I(-1674929119,-1674142670,-1672504259,-1671717804),I(-1670669211,-1669948302,-1669292932,-1668572025),I(-1667851119,-1667064674,-1666540378,-1664508750),I(-1662870317,-1660707596,-1657823973,-1654743733),I(-1652515469,-1651335800,-1648910945,-1645961783),I(-1642881536,-1640653276,-1637900731,-1634951560),I(-1631150410,-1629708591,-1626497299,-1624203497),I(-1622302919,-1621057705,-1619026070,-1617846394),I(-1616470117,-1614700616,-1612800049,-1610571796),I(-1609392115,-1608277990,-1606967254,-1604804537),I(-1602379672,-1600348019,-1598840668,-1596546875),I(-1594646297,-1593663238,-1591434988,-1589927634),I(-1589337792,-1588616887,-1586912933,-1583570561),I(-1581473352,-1578589739,-1575640578,-1573543387),I(-1571708339,-1570004385,-1565154673,-1560501540),I(-1557486821,-1555651791,-1552178331,-1550539895),I(-1547263065,-1542937620,-1538415580,-1533827990),I(-1528585027,-1524062964,-1520720582,-1518557848),I(-1515936355,-1514887763,-1509841451,-1507547630),I(-1504205249,-1503025573,-1500207503,-1497848160),I(-1494309164,-1492670729,-1490704614,-1490114774),I(-1488869582,-1487624370,-1485527198,-1485002888),I(-1483692156,-1481988195,-1481136206,-1479563328),I(-1477793825,-1477138448,-1475762180,-1474254828),I(-1472878543,-1471371198,-1470125996,-1468815257),I(-1467373436,-1465210730,-1464489807,-1463113534),I(-1461606187,-1459902224,-1458919166,-1456625374),I(-1454855876,-1452693165,-1449612925,-1447384669),I(-1446401602,-1443911200,-1442731532,-1441682932),I(-1439782363,-1438143949,-1433032083,-1430934875),I(-1427854646,-1424905475,-1423922405,-1423267035),I(-1422611665,-1418024104,-1417237632,-1416451188),I(-1413895272,-1411863597,-1407734790,-1406161888),I(-1404195780,-1401181084,-1399411570,-1397379932),I(-1393120035,-1389777646,-1388073675,-1387025073),I(-1386369703,-1385058968,-1384469131,-1383748223),I(-1381782131,-1380340300,-1378898493,-1377391141),I(-1376866838,-1375031811,-1373524455,-1372148187),I(-1370509751,-1369723306,-1368150427,-1366380929),I(-1365660011,-1364349282,-1362448707,-1360285986),I(-1359302929,-1356746982,-1353797820,-1350717611),I(-1348227171,-1347702873,-1345605706,-1343639579),I(-1342132242,-1340362745,-1339641823,-1337544659),I(-1336364972,-1335840676,-1334661018,-1332694913),I(-1331187561,-1329286982,-1325420317,-1322798830),I(-1319980745,-1316376218,-1315458675,-1313885795),I(-1312509511,-1310936628,-1309625879,-1308380680),I(-1306742259,-1304907223,-1303006645,-1300909466),I(-1299402105,-1298353520,-1297501534,-1296518480),I(-1294355758,-1291734300,-1289309427,-1286687951),I(-1284656287,-1280658556,-1274825766,-1269320656),I(-1263881090,-1258375981,-1255951086,-1252936387),I(-1249069711,-1245661797,-1243302442,-1242253841),I(-1240287743,-1239435752,-1237928411,-1236814273),I(-1235700144,-1234520481,-1233340813,-1232554364),I(-1231440239,-1229867357,-1227966786,-1226197283),I(-1223706881,-1222723818,-1222068444,-1221150926),I(-1218988211,-1217480866,-1216628878,-1214204027),I(-1210599479,-1208633366,-1207257087,-1205749739),I(-1204307917,-1203718084,-1203193788,-1202276271),I(-1201424293,-1199982485,-1197885298,-1197033312),I(-1196181332,-1195263813,-1194411830,-1193494312),I(-1191921425,-1187923695,-1185433274,-1184908965),I(-1183336092,-1182287489,-1180517990,-1178617425),I(-1176127022,-1175078415,-1173898759,-1173243379),I(-1171146217,-1168328128,-1166558617,-1164723583),I(-1161839964,-1158890787,-1157121287,-1154630871),I(-1153582283,-1152664765,-1152074928,-1151091879),I(-1150043281,-1149387911,-1147421813,-1146045528),I(-1144538181,-1143358513,-1141916702,-1140540422),I(-1139426291,-1138181089,-1136870351,-1135428538));
    const I PAGE7[95] = I[95](I(-1134248869,-1132872595,-1131561854,-1130316648),I(-1129071446,-1128022853,-1126712115,-1125597985),I(-1124483855,-1123107579,-1121731304,-1120355028),I(-1119044285,-1117799083,-1116488344,-1115112066),I(-1113539179,-1112425048,-1111114309,-1109738032),I(-1108427293,-1107182088,-1105871350,-1104822751),I(-1104298455,-1103774159,-1103249863,-1102725567),I(-1102201271,-1101676975,-1101152679,-1100169631),I(-1098596747,-1097351538,-1095844192,-1094271301),I(-1093026097,-1091322138,-1089880321,-1088438509),I(-1086800084,-1085489341,-1083981992,-1082671252),I(-1081032829,-1079525477,-1078083664,-1076576312),I(-1075331106,-1073889293,-1072513015,-1071005667),I(-1069694924,-1068187576,-1066680224,-1065566092),I(-1063927673,-1062682467,-1061240655,-1059667765),I(-1058357025,-1055735547,-1054293730,-1053310669),I(-1052589762,-1050885804,-1048657550,-1045184114),I(-1042169398,-1039416836,-1038630382,-1037188570),I(-1035156942,-1033518505,-1032732052,-1030241675),I(-1029389665,-1026637126,-1022967059,-1019886824),I(-1017068741,-1013398669,-1008024632,-1007434769),I(-1005861897,-1005272048,-1004616679,-1002912730),I(-1001143231,-1000553385,-999373722,-997800841),I(-997014387,-996227946,-993672016,-990919477),I(-989084418,-986004191,-983644848,-981154457),I(-980302455,-978729574,-977156691,-976042549),I(-974207521,-972700164,-970537461,-969619926),I(-968964550,-968440254,-967195058,-966539683),I(-965097867,-964245886,-962410852,-959658304),I(-955857166,-953628913,-951204036,-949368993),I(-948713619,-946747526,-945109083,-942553158),I(-941242406,-939931665,-939341827,-938227706),I(-936785895,-934623183,-933246887,-931936150),I(-930756484,-930035572,-929511276,-928135008),I(-927217485,-925972279,-925120299,-923219744),I(-920729333,-917190335,-915355289,-912340607),I(-907163195,-903099893,-901592522,-898643377),I(-896218494,-893465947,-892024126,-889926929),I(-888288520,-885535970,-882914493,-881800349),I(-877999229,-875639874,-872494114,-870921201),I(-869282782,-867513290,-865678246,-864957334),I(-863384452,-861877097,-860762967,-859452228),I(-857813801,-856240919,-854471422,-852439773),I(-850670278,-849228463,-847983258,-846934657),I(-845623925,-844247642,-841626185,-837759507),I(-836252133,-834351559,-831730090,-828911989),I(-826618193,-824455476,-821375243,-819671278),I(-815345852,-812855424,-809906258,-806039593),I(-804466683,-802566107,-800337859,-797257627),I(-796471168,-794505066,-792932170,-792014654),I(-790769456,-789524244,-788279044,-787230451),I(-785460959,-784019148,-781921964,-781266583),I(-779431559,-778055281,-776941140,-776154699),I(-775171641,-773336614,-772746773,-771239436),I(-768945636,-768093647,-767438276,-766913979),I(-764882340,-763833748,-762850685,-762326389),I(-761802093,-760753509,-16002383,-1),I(-1,753261767,1607235979,-1047104826),I(-1825118500,1315425369,-1393452109,-658050469),I(-1376387385,1563222902,-939997400,-1825530348),I(812031171,1892448663,-946359466,925754364),I(-303576775,-54553679,-114351008,847644104),I(-424884854,-864448718,-1707925917,-245),I(-1,1288306687,1499408357,-216640053),I(-442710633,-839283930,-1720514955,1742040215),I(-1481525666,2139107845,-1498292036,-2042644104),I(-1932946638,-109106971,1905154508,1714204538),I(-870742226,-1858982307,828775607,1657559435),I(-979881194,-1959696852,375573593,-16017229),I(-1,-1,719645859,1540004175),I(-1483312418,-684235492,1852164537,-1709990605),I(360365262,1857395112,-453214379,-891710819),I(1563481573,257965175,2075375647,-1183912539),I(791339868,-1241330631,482580272,2038903014),I(857106123,1715258775,-866546895,-1733097889),I(-245,-1,-591003649,-647025051),I(1925078987,1700579221,-860240087,-1636592023),I(-698520457,-54258026,-2057998907,785603724),I(1041223032,1538618159,-686893216,-1286707519),I(-484678759,-883402976,-1741488545,795221187),I(1657543047,-979848426,-1892587972,375573593),I(-16213837,-3,1073741823,16909057),I(100991494,67176449,1594755074,50943766),I(1294946305,236659536,69093337,50463241),I(251857420,604702749,353634382,118764107),I(33821195,33621254,-1619064830,-1),I(117555709,168558852,237116431,251921425),I(1400922431,-2044721484,1680038689,386540856),I(285741827,303567874,33947909,35986442),I(-16186879,-1,284884990,1076627458),I(-2067693120,540417793,-2116021832,168886792),I(377504300,336842463,816002158,279268933),I(-1438618592,-1937439630,408161542,-979123848),I(134480132,538980364,-226555648,-1),I(35002111,556832832,33721728,1625318402));
    const I PAGE8[95] = I[95](I(31854786,1531977793,1771264149,-2140124900),I(1083035857,1245092512,1082132484,740985664),I(268961820,8437792,-31654904,-421527553),I(33685768,17957653,285278466,208536568),I(538838022,1461068725,201603968,84421421),I(16843274,-66518780,-132,100793855),I(-2146422752,84508928,541111310,880853088),I(1774804117,-1660288975,833783601,23372108),I(-2107964784,-2140135320,67371200,1049612),I(-33227255,-131073,671876095,1086333008),I(1443103744,1653733836,302383239,817465600),I(-1878179070,950534753,55353841,1033110791),I(1090552913,-1945436008,1643141444,-33029504),I(-2128256,66648063,118359554,67439641),I(1712219929,402985912,1148197223,2135298824),I(739906318,85329154,50463745,-33029111),I(-32825,50200575,16909318,84872458),I(100992003,201419402,709041160,1636652376),I(186589098,470950916,67897880,1932218124),I(67174678,101981995,-33025259,-53758),I(66584319,50397962,236743432,50924034),I(1265601402,106463017,-1703006973,1930961765),I(791282209,839941639,856705044,-33022702),I(-70132,25165823,84148482,201720070),I(386662987,302192129,-569747583,-1924808689),I(2068782350,34804279,170414663,16843279),I(50421306,-50591481,-1,67503466),I(-1061154808,537658112,1080049680,-2129592192),I(276352070,-1828103422,1629328517,25726567),I(-1669972213,-2117947256,268698625,817890560),I(705962480,31458822,1086457603,100774744),I(-1023909696,-995682272,115345152,8658703),I(-1004531231,8499168,-398397432,84016382),I(34020365,705372169,285876539,1631083149),I(-955781112,16969695,151782660,1905131778),I(50398872,1177994242,1058146866,907075591),I(-2143092353,846487664,9671822,-528420856),I(100790512,755240452,1845777703,-267877308),I(-57540,17039617,67637004,991436551),I(239311491,1715930884,304965255,-1663039713),I(1090617340,1614315808,1641515546,1079693840),I(116393994,82800391,134939649,139011585),I(-646249983,100929555,415237377,1208500536),I(552601344,-2098143072,-94420730,135097904),I(-53624826,-2130173878,-389543296,1086325760),I(-2045664915,-120012794,-1039916924,187458597),I(-1,-1,-435370497,-866546896),I(-1741482399,837172423,1674344847,-1650920674),I(589751452,1984809241,-1130392910,1496262372),I(846614217,1713162131,-862355664,-1749879202),I(921070787,1875646907,2107208454,-891625108),I(-1112750057,1545039467,2036524514,1873152197),I(-62595,-1,-973078529,-1959696852),I(375573593,1019713715,2039427558,-216112180),I(1693225368,-912710874,-1817016751,652541079),I(1355405611,-1114393978,-2093881828,509922297),I(2094373043,966734694,-1289854770,1642809753),I(-1344784645,-2093935005,-1807351,1437857926),I(192901254,-1,-1,1714210303),I(-866546895,-1733093790,837172423,1674344847),I(-1550257378,656893116,1984481689,-593391182),I(-1188092060,-239186487,1712110993,-879131855),I(-2043799950,887520473,1741511015,1201156982),I(2064048331,505134039,-1950247053,-1227681691),I(-1292478018,-62568,-1,-973078529),I(-1959696852,375573593,751278259,2039427558),I(-217161268,-456356456,-921097438,-1837984175),I(526474367,-1010378421,1603383365,987749148),I(-441399912,482969967,965686630,-212443955),I(-438517353,-870744274,-1737294241,828779717),I(1657559435,161002262,-1073806595,-16386),I(538708993,4243568,202114050,1082142736),I(67371264,1077942276,83951873,1348474910),I(43450720,-1830507910,-1199041728,474884682),I(90674657,2105408520,-8289,50595075),I(50398722,67240708,16908547,100926465),I(17565705,370630935,201953101,2031884714),I(588736845,-260072,2147483647,84280383),I(50398471,17040385,973930757,167838732),I(647170561,721815307,270142980,-199451135),I(105871747,-687712183,2114457101,-16864),I(100828411,218301200,37232642,808987666),I(-2076304874,1311443238,84875843,17829639),I(1040646404,-8389626,1619034640,136060992),I(1490444810,-1744669623,420563086,1057423884),I(-106982,1115842559,70258848,130491396),I(1414027361,-1276769271,839162532,-1288592767),I(-2121006068,151191616,354681336,-133232639),I(377026808,1096118805,1065585582,201788176),I(50594054,252182785,394264543,-2044329194),I(-2011222769,1560696991,184625193,134351630),I(84148994,520618242,-2032164865,275931916),I(-1911933561,17894043,70189624,124028707),I(134356484,134349569,-16777457,320739748),I(-2011758304,943922547,873471009,117506423));
    const I PAGE9[95] = I[95](I(102891787,100860418,16843527,134537785),I(-16974785,22838526,372999954,1511917579),I(178589059,1826359123,1292502375,404335135),I(201393676,33622788,520487428,-50479225),I(74251904,137642826,1757812837,606784516),I(18358593,-17006840,-1864957953,235471744),I(35266326,977875969,638340882,103525247),I(167862028,137177352,251789834,21825544),I(2131230984,-1073742049,805374983,160301909),I(1713581428,50398220,1970872455,403318546),I(893128815,604045574,16909574,-16840702),I(-118298625,212924668,-1719325101,168325290),I(305598223,606028653,738788103,722732035),I(1109985899,134290948,1762277538,101780738),I(16909327,-33016,1073741823,-1653127617),I(1628571466,-1722056055,352852021,50598801),I(-469096956,722096136,56823300,275340846),I(527050500,487864324,252642818,16912136),I(2143225860,253747134,-1374928881,202837433),I(212494342,-1526595040,52058841,-1889072894),I(67766078,50463492,16843267,-34210040),I(134516223,16972812,-1639899894,34277379),I(641610539,85796613,33620484,16909314),I(487391748,68223316,-63486,-253498369),I(181461232,-1640357831,139372136,375200880),I(38410038,33622025,67240197,486842387),I(1963908402,402999403,152240660,-248),I(117641023,204730854,-1304531648,134353030),I(237453585,151061296,33817604,17304899),I(206114832,17040134,134349577,137112097),I(-67108865,-66834,700411903,1650135054),I(826151764,-649263867,923730276,-2127702416),I(-632092158,100799812,68887568,33882373),I(117506566,105120078,989987879,1343505700),I(135333421,-2129921,-82296833,268571647),I(68881491,1761807929,402919855,-817857515),I(488145333,1655964751,100795913,1713901062),I(185402407,470949126,541065730,120003848),I(-16248537,-16777228,-459012,386862082),I(857147406,290455818,992287493,119356419),I(106640647,506237194,-1106509566,16864560),I(1971605258,101384769,69338626,100730114),I(-16242939,1069547518,-1190062305,140926226),I(236521986,415322377,923287574,1033886854),I(774701318,173086382,151519500,67375112),I(50464257,253037826,-16633,1827602175),I(33589763,310765825,724977666,-2036922231),I(844640079,1787739832,146576468,1124272130),I(33818737,134252289,-193,454434426),I(1521221904,270280451,109076249,340198795),I(190078822,-2113269101,68765211,286721281),I(117571842,529007840,-1337917182,101215937),I(252642272,-1926213438,37062144,2116870151),I(1082294908,776015984,-1744453374,-536477679),I(-2055259620,1204820116,282570032,-133824062),I(-1057955648,606094048,-1616351094,152775122),I(-48694265,-1,1350598786,-2112214943),I(-878583547,436879900,273806435,-1035531772),I(337392221,340836783,1712789529,990051335),I(-129,809517314,-2087402456,816277892),I(-628678512,894964109,-1418965434,1558522000),I(1996519519,552601347,-2097677536,-1205845887),I(-838719656,350265412,417334801,541228632),I(-128941548,100696767,505351392,1193566338),I(-2007418811,-2130966784,-16979792,8421882),I(1444939985,-1190542582,-1435624895,1111993751),I(1093217492,133957647,-145,33620735),I(33621515,355206405,286265664,171251761),I(472975365,67508535,843711234,386013727),I(-2043860709,-66567607,-1626405118,117571583),I(1076167464,1681654811,33752589,386672257),I(218236698,1209087273,1107958585,-211755001),I(88245503,1881180257,-1866183895,126154305),I(-2084404996,50331599,270688513,-2032256484),I(675856448,-1602191102,1853639200,277171997),I(318244608,2139044415,-1499102955,-1123513135),I(4243659,-2082584843,-2064047808,83954580),I(-2097667904,50474688,84181120,330303360),I(-28510201,58219614,-1996423103,44961288),I(681264290,-1602086124,2215233,-2147373050),I(411058912,551552821,42201584,71365062),I(51429902,570491328,-1254326269,-2132802046),I(545448385,-768539644,-1065291769,8516592),I(-1669287870,591462668,-16186301,-67108873),I(-1493172226,137891841,58835008,349326087),I(1281511456,1131811995,-318397720,687933570),I(1881673738,50463107,1497108997,494952480),I(1485845521,1080345090,168232846,-1034942356),I(67240064,-1086387968,-1,-2009857087),I(41992352,236782849,173234396,476579777),I(2056282260,36441793,1209807884,-1925079023),I(271057922,-1887346624,134352403,-8451584),I(-1,-1742834945,436601152,58761264),I(-913300465,1353983020,140255301,1511621088),I(-1987459912,28332052,-1858841855,-1876942902));
    const I PAGE10[95] = I[95](I(253231779,21176540,6301700,-1861477374),I(67175809,151060640,-385,169869311),I(807934986,-2063466432,-1264305152,-761073319),I(-256092371,-811553439,556455044,-1310096090),I(990398944,221816058,-2122252000,807143936),I(2101312,-33685752,-131073,16850687),I(33816834,186258947,940185864,1363358831),I(1008196886,16849674,86527489,184944129),I(520291115,604579391,69080614,201920282),I(17039628,134283778,-24705,1103232766),I(17302787,1377895946,72032868,507267846),I(1024754968,540096796,352585035,167838999),I(1930761220,16911107,-25229310,-1),I(117575934,252320262,1147104513,-2041891935),I(2085435164,1064354607,570753326,957111849),I(2083200771,998528029,67371589,34605340),I(-499185405,-1,1008474135,1312837752),I(-436075259,-259739104,1647674248,1445716110),I(17924226,3691026,625844593,201601585),I(1088434216,1879376002,569901054,-1874714104),I(1713909349,285745426,2070938882,-1937604609),I(1787840544,277144495,2163746,-1079152635),I(562594233,881514102,34097176,-8491002),I(270549397,1764065474,668817793,100680196),I(-595595408,-2080108286,-1860168688,69536357),I(117448833,-1067536,1614873084,404543552),I(272665244,302254088,-935296958,118282040),I(-17436664,50528254,16843268,269029127),I(1175262986,33820947,-1509097215,290195478),I(-267894265,2147483514,33620230,268501252),I(201786651,1162216707,33882640,1395151618),I(103534610,134805511,-2097218024,-933211262),I(-2088209847,468279554,117573144,-2154784),I(1097761154,19934288,1059078337,-1006041080),I(553387781,-140,1090650547,977803297),I(-2076818036,577824856,-120445477,1351042068),I(138453767,100865332,-1195792,138445439),I(1116029441,-2000279182,-1919827426,50348098),I(100925728,-522141681,-1000307520,1160155665),I(-29423616,236953583,958138884,135601934),I(90188548,17170696,397041501,640615944),I(33686032,252117508,1073741811,1367392386),I(-2126221976,176726405,-494447524,201868238),I(1086489100,-217118975,135167935,-573292415),I(76301848,1950364870,1615270696,528464),I(-1073905912,-117637889,606485832,654544998),I(236655884,18287660,118096386,137246268),I(639116051,23725125,18371101,67436807),I(1057423874,-504365569,-85114687,-1263954511),I(-1606186734,48566529,-2141175679,755507305),I(139509853,-14743552,-1644167169,739837058),I(20709634,1394544672,-1475997421,1863608959),I(-2079709833,202057733,453247495,16843265),I(-146864380,1568669695,-2143169520,-1801157878),I(248087623,-1949283940,1243630945,-2113659367),I(273713314,541262082,50529280,119898371),I(-253697796,27324656,563168001,165170704),I(408041379,-2138568638,-1073805568,2147483647),I(-1977647313,136332954,-1615461344,-1809243869),I(1145561206,706493139,1135543180,-1221320374),I(269504159,168327776,876369473,1615083368),I(544819,252149510,-1065303931,-1338500224),I(-2113126191,-2134608832,142345477,69191199),I(1281524995,-527505888,-33093489,-34021184),I(-2064582416,560144898,-1346093560,212377632),I(2038793538,-1136914123,-2128540899,-16318392),I(-1007419458,-1044135485,1671988866,-1928067040),I(1614979978,-2130638748,676373152,-1031659650),I(864029249,1625064326,-16318144,2080374783),I(863757299,1623975967,-1657011112,-252673270),I(333865564,-1600576477,1615071831,286151504),I(-246656116,-2040043470,1643151503,-2138410457),I(20907266,-595066623,286344732,-1979640760),I(1057357859,119861488,1220935943,89752126),I(-619700030,117781638,-1,-52383692),I(198939902,581243859,1093491862,-2109759029),I(-2003794805,-2130633619,208212096,-2138983652),I(179056688,-1778301032,-16318448,2080309119),I(121060121,132888298,-1565720311,1943317580),I(-829280760,136401453,1082229000,302516288),I(550028548,-2112223044,117457421,-252578817),I(-50790913,-2113862338,268981329,1078043548),I(67774909,1596203267,1140982412,453014161),I(1318893400,168702833,939835670,-16318413),I(-1049858,2013265919,808492936,756555363),I(564519568,70238276,-925277759,572365332),I(704973360,-2143219730,-598051560,-121396605),I(77991069,73933027,100696578,220139383),I(-905903744,-56163004,135283744,83894531),I(-70156228,-2096881391,143399013,520555624),I(-1044587266,88441345,347529258,591302853),I(-1928051544,1065090,-57593,268699647),I(-1774283835,-653043927,612553576,-259682292),I(235720722,4309249,-249,-259917345),I(-1716457328,-1918277467,379318900,92140627));
    const I PAGE11[95] = I[95](I(-1583151146,-2113520456,274751616,-737868788),I(2020094017,-16375246,1626995199,51318532),I(688922695,1351093438,137030748,-2129894641),I(973407280,-1944779992,2131691274,-535478913),I(-1141642093,-484073432,272635937,1132626448),I(117442592,1312767999,-1061101330,1716685440),I(1444420934,1095256514,16926760,838918209),I(1107953668,1257674,-50528505,-2),I(-1903902721,695219828,1254562418,-1967644653),I(-2119611862,-1692176231,1752179460,533727337),I(1009351938,4646470,1117129125,554108372),I(-2078777992,-1040251135,-118365248,100270077),I(-745453758,-1744567784,1885962656,675512592),I(-794025950,1156825367,-1705980880,1075874400),I(118709768,521078783,457129791,94688271),I(1577702356,-532478967,964205787,861291844),I(1530532877,941717395,1287851344,117453116),I(-1136916226,1010630655,568459522,109518912),I(1077960834,67579061,-1523564383,1107364636),I(201868373,-16318195,-1746076044,2122087835),I(-2141060734,50487496,141804501,1099763280),I(345509952,-1065254652,68551536,1705315978),I(-473949168,-16317820,-200208,-251658241),I(628461956,136897616,-88014398,-1920912379),I(-595844502,1733099848,70808424,-1046119899),I(151324680,1758159761,1108356976,-243333376),I(253714431,-2105015549,135832421,-2084009470),I(613871953,-1593818613,-2096608199,1668300933),I(2114323548,-50794495,1912926448,-1128232794),I(1249141691,1565270291,574342699,2092891910),I(2113665272,-1539113314,-2071738282,590391794),I(-192867844,543705609,-2112208987,581284208),I(271764996,-1055386339,-402716928,-16974352),I(-1099169793,298926212,-1817573880,-193978336),I(-2067450528,203710800,948266801,-1659370136),I(-367591268,110430856,-1975132863,687932442),I(-402716925,254803967,-2063530481,2048975497),I(35628214,677474753,-2142944928,403179571),I(1631601971,-937549252,-2143264229,-1061158144),I(50420288,170726592,-2147286713,67432846),I(667488128,41975810,1057538051,34673466),I(67242112,555681984,-1073537461,25804928),I(772718596,36155992,35684354,52461570),I(-503,-257,201720831,-1067438056),I(-1405091456,-977088224,53022856,268960770),I(8437792,405803012,58867968,-1532616445),I(1172836545,-528464368,-2073522074,926911638),I(-1870114562,170312608,-2,-69),I(-1070593021,806093568,5767360,1209435329),I(285450448,1074793473,806093056,269353024),I(16941184,163991560,-2039415795,1616118019),I(1972378631,-32595968,25515088,1236386853),I(23347458,-503,-4097,201720703),I(1080045592,-1741160064,1149419776,53481355),I(805833730,159875168,1343229968,-2075205248),I(677526325,-2101087912,1678192896,1090240809),I(274104386,-1036360630,1040711776,-67),I(50529279,1644364803,1447978042,72620568),I(809567274,286085862,757687071,101008144),I(101191186,151259148,-65548,437321727),I(-1595897816,100991360,1076364296,67207680),I(-1605867989,189145873,1959072092,-940829783),I(474370452,-2008000500,-200800235,-24707),I(168495615,84804617,50529795,723265542),I(151072806,-2092678069,153182498,1577786500),I(604779602,-260040,2139062256,185338431),I(50531089,-2046557949,268503068,943853315),I(614929465,856105542,941306738,727843636),I(219052584,-1088274936,29229055,470810884),I(104271111,472877098,843324734,286600026),I(237645071,16909826,-66584319,-712),I(100773631,50397955,50464785,1327373830),I(135048082,320877719,-1961187553,269631813),I(50468100,16843016,285083651,-33346),I(16973823,67568641,521142529,100736322),I(1063269745,1326658593,456333124,126659610),I(174795524,21898859,69017610,134676748),I(-3152900,32505855,50594818,84148488),I(-1671753726,1983709981,212239282,403802458),I(169812640,1259611139,17307471,201852162),I(-1040447484,-16777217,16843263,16908554),I(68027142,235476523,274666504,-2125848214),I(1819709872,421595652,68100141,100729345),I(134480385,-68009730,-33554433,33751556),I(286523657,1712915972,205926412,605587206),I(1126355019,974654400,84679976,-1987176678),I(134285848,136513807,956104455,252643199),I(-1198652665,970103429,541133350,34082832),I(-188710775,793391946,684163201,252184076),I(54525951,1870549007,1311196366,119106599),I(50596359,17041670,33620486,1073680135),I(-2054421954,1592918829,-1864694264,270295569),I(4260097,138281732,68313826,-2096978173),I(117842466,1107559998,-788450588,1040253970),I(34366771,50733313,9232385,-2134899962));
    const I PAGE12[95] = I[95](I(83912902,-1274861821,67268890,-2139062258),I(520553126,-807952449,1925318786,1711544480),I(-1069494312,100828696,287484611,-1063776244),I(253691648,289349387,286254597,427296946),I(556835329,-2111619068,50659392,-614197729),I(101221541,-253730592,-1943240575,101149329),I(-998688320,-2097018848,-16317866,-587399944),I(1893744888,-1255026686,-1923283903,175195072),I(-1036485054,145408390,1082229250,101201952),I(520559108,520946951,1100340236,36730912),I(577471108,100665352,-289666832,410026748),I(-467394494,-440117096,117895262,-737378055),I(-2114715652,943734848,-2129850324,1678979840),I(-2025585132,573131348,117895230,33861883),I(-6353137,270565633,-2111932368,-800740852),I(1091576633,758851937,84085544,1082784518),I(2147401856,73417087,-922161022,591530020),I(208028496,-271455420,-83415518,251724039),I(700366615,1614823567,-838785948,141058728),I(-527965625,1119366304,-268041724,-951910143),I(-2112397118,8590043,-16843001,545714047),I(-1618544400,146679217,-996572392,974148562),I(1206064096,-2126994381,270740355,1174864392),I(1947738177,-1996225230,553845152,-1073348156),I(1094897540,270640016,18923782,-1933475577),I(67174916,-2130640382,819987721,339967224),I(1361087203,537002424,-268107136,1044332318),I(-856649663,553926920,-916319982,-1207697372),I(-2141134784,157357073,117635077,554108687),I(335065528,72746311,-1329529852,1043872952),I(690639425,336750886,67355348,-536673384),I(94578987,-133104124,-255819584,824586616),I(-919840878,84003107,-135151361,-33560577),I(303645564,210461013,-2111143261,1266988876),I(-2075062844,647556712,617448776,85026993),I(-2147410945,-147328,572278271,-1873997500),I(1651688481,-1572593248,509786402,536806699),I(-9254,-1564999689,285876409,1215512100),I(1185474641,-781139000,152770114,-1444908766),I(-823617298,-183898472,134153472,1326386951),I(1673003006,-2108401624,1224244293,402934163),I(-1068937020,1369786402,553928912,235069444),I(19366404,252639237,-1052885442,295203084),I(572601873,1983661147,-522189820,785576032),I(67939107,990053344,556344617,-454032126),I(1139831022,-1961746164,241206462,-33226197),I(-255795008,-487524112,570860937,-2042581357),I(289345296,-16445368,-5184,-6145),I(-1002315422,2118943025,474047304,639798819),I(1806329570,-1025433374,1999424880,1417769160),I(-16447240,-2147272845,-791159935,-801428410),I(573325584,71567492,1276776145,85522716),I(-4702465,-2097153,975774335,1015286918),I(-418346989,555387056,321638829,572378729),I(967999683,1699455554,42480569,524091141),I(-6349041,512229286,1135929617,-2039978467),I(-1693873013,584147736,210243908,1646520469),I(-268107079,-135417,-2036234206,1444267792),I(284596484,122733591,151121925,-1860107457),I(37356072,-520616695,-1114436,-2110714751),I(1376330288,1157897224,-1919596425,83894788),I(521077998,1140850673,1917108764,1425081415),I(-1324781560,-1716614684,67196069,-524255009),I(117850208,569060130,92349250,-136329217),I(-285278466,-1599697426,747450844,1736459346),I(202141976,239833636,-1790144751,442767618),I(1249414673,-16447608,84345603,84279813),I(-1904073655,638157360,-2147347837,-1073479040),I(667356431,-2147352005,-1073479040,667356431),I(-16513989,-1058998152,-1065304000,1760827124),I(591626835,-83586489,117583920,-1056502001),I(-1574600159,673394471,1625293825,-231409544),I(35738280,940111877,-2122516226,953430796),I(1693518332,599893009,1086325760,32056048),I(67272707,1887494148,-760536656,130024450),I(940708367,-252705534,1106311420,429793936),I(1176569698,141478678,-16827268,33869567),I(33686026,168039697,722797068,687961718),I(1007944718,688521876,68682257,-66649078),I(-1048708,-2013196097,1079025921,965588484),I(-1443427922,-1683950037,454400398,1621729936),I(-2109008864,-33029886,-964,117243903),I(587990026,107156293,908528132,723526243),I(1529307424,2066588458,-1687860469,-1958522715),I(1577323058,18779664,587727687,117965851),I(-7372546,-101187585,-1589411326,730736648),I(-790511470,-957972354,334028720,-1388163356),I(546032987,1640235778,286527497,-33028130),I(-241,216005631,1459752454,234973987),I(554829318,593440305,1318667282,-1888275567),I(1939414791,447441267,207314779,443977748),I(67770896,154210066,66979880,-32801),I(201916391,101344061,1040321538,524754462),I(620972312,1843400273,1734808126,1583766112),I(219289438,54206467,139333151,741882142));
    const I PAGE13[95] = I[95](I(-635896312,-1,50468063,134618039),I(1359287809,169151255,135630087,976557877),I(895947009,355561627,1546785284,68948574),I(822411528,135731055,-9732,104595455),I(68554260,-1558445026,27596405,1666274053),I(775369593,-261273332,161498262,319687688),I(68164627,33686037,477890561,-285212683),I(33948430,67183719,893976835,17965968),I(1562903582,588122689,33752618,134415875),I(-33028,35192831,168691459,755369475),I(646656770,423829762,742630146,727069997),I(402722600,151192617,17307180,134284548),I(-1112834,-50331681,839516421,235212310),I(2065074945,84043625,286138150,939802651),I(1997290762,22501647,2003246617,119545621),I(34341388,-1057093631,-18,84015835),I(16846340,1192049160,84282640,-2007882222),I(942346789,-1978780402,1243679234,33751307),I(50529281,419825665,-33025005,-57),I(48234109,16910344,189089540,269683205),I(22758821,270343220,1513359679,706618900),I(67576324,1124466958,16908565,168363521),I(824776969,788725256,-3,772081151),I(151192329,772287546,506005783,624893743),I(1460801172,376511492,169030844,604441877),I(844238119,691013132,-33023741,-500),I(33553919,488244482,234949125,1124927233),I(705190151,1510151683,761287701,1974798113),I(36117058,192710659,151192077,202901535),I(135278340,-772,119762943,50397955),I(1107691788,606215736,1409426443,1750216772),I(1292772374,1835874225,34473240,235799052),I(-2147352063,-2147337504,2114325002,-118951872),I(1895973104,1634796218,-1366548338,279200801),I(-117504256,-33556232,-2112291588,1080324615),I(-1047906660,-400450943,214106654,177285284),I(-771171960,560865298,-2010832185,-2130569568),I(1057358176,-2026406851,-780074749,174539784),I(1164611725,541272096,117539332,-1618737921),I(80535551,1078002180,70713424,1988117896),I(-1391718280,148537538,79056920,1052737),I(-2064634,488574798,71649284,25977294),I(277908533,-595322448,-972497279,117573746),I(2081427711,272137982,1619132944,67640674),I(273384585,252053521,-1334796057,100794885),I(-436568545,-473825021,1283875133,-2006677556),I(914490400,-68221180,1079024127,35774656),I(152375458,-960363191,107311448,541163911),I(-2046552056,-16316906,235380719,-68075522),I(597855671,891451424,404768097,16908844),I(-1606913854,1619102466,570958402,1160479130),I(554440096,100680533,268427031,1105971457),I(1674603471,625419784,269517332,-1749025017),I(-522137382,1392689392,269572684,-2130633464),I(67375136,383943307,621838400,-1178377970),I(-16317436,-9,144703487,1346443424),I(628643328,-265256507,-2021145596,1548392321),I(1214713128,1584748582,1097028610,-1861435250),I(702689030,-1006566216,1060928,-101056762),I(-806359055,822215812,136159625,1481987044),I(-2057475936,-1004403172,1209691973,445459655),I(135319564,-947421433,-403177489,-2121821245),I(135172752,581797258,252992560,-1742698773),I(53043000,70480066,-2134831336,34081298),I(-536934654,1061142523,654511903,809690472),I(295910988,697372737,63801864,-1470300143),I(1111516785,101852337,286934629,-2135404024),I(117768256,872548097,67117365,-1194286880),I(1227039011,2097087746,-549570946,-2114060417),I(868500616,-2100229968,556615704,205619614),I(572639538,152494729,-935709502,-33291724),I(-13644672,303959935,571546402,312365601),I(849249572,23406292,253693701,-1046186953),I(-1037330909,809640221,-1073479611,28475584),I(-515842044,729883280,29360897,-2147281792),I(-268160576,-71501648,1378427954,843015314),I(-16444876,821620928,117901059,252021129),I(1653107321,-1337626490,85024807,-2079915009),I(-2134867840,285754848,-998170492,84086305),I(521879551,130535375,-1793515005,474105988),I(-1500999963,1007169808,1143150690,386492960),I(-587266816,-67273986,578583613,147108100),I(1213513826,1360013890,-2008931499,-1576496380),I(1520846120,79182916,16843523,549454100),I(251921216,201723452,649215122,520421941),I(-50418152,-458653048,235348100,1782090273),I(84168964,-16777409,605559807,193078722),I(1561463051,-1056676302,1287725186,571017399),I(83890592,1072693055,327208927,-1173166682),I(-1004185909,599338539,340078750,84954167),I(2134836498,523402735,-426691069,1287893262),I(-2028862444,686039597,72422466,505331716),I(702621537,1044315909,-1136771522,-1310523489),I(-1989917661,555673744,708986327,600318572),I(-2050213754,1109009986,-16448700,-117903184));
    const I PAGE14[95] = I[95](I(2146303229,1283561954,1086378275,-2011031394),I(-1575824320,679745552,-2109601690,85059080),I(-562086657,253741795,1158275599,157823300),I(-2128509678,148267140,-1897720734,-1568119144),I(251920538,132071032,2123507177,1414253890),I(67241142,-1073413631,-1855823776,-534838006),I(-2134851392,-917365695,83929365,-109052097),I(-1306494599,308621841,-323942084,550560368),I(78813452,84428881,-16998881,-1314752001),I(-852750624,809944237,-938208214,-251114636),I(520421472,1073741822,-474622592,2115453330),I(355533847,277099813,69310597,2147434245),I(20174847,1490239123,-1842948328,343304932),I(875168921,185733640,-553320414,-570458242),I(-1017094112,-1693117944,1109956724,-1224466094),I(-2050674364,34112561,84017412,-120680673),I(-777899270,-1573796829,466384404,-2102261695),I(-15792888,-1887436929,1146163998,-2034071476),I(1698484113,71946370,251987059,521080591),I(-1505563866,584770589,84044562,-50791393),I(-788160272,-1892588991,1212739852,1115718694),I(99550208,268501767,-1205309328,1294012898),I(-16448844,-524238656,-134971168,-2011655966),I(-2126215064,-1974982398,34145860,-233832699),I(522125303,755638143,-1910291263,1225003564),I(-1995306832,-796638710,-2006906620,-2112728032),I(67118148,117506364,615916551,-1057028827),I(-522141504,-491260736,1753749648,1143096456),I(-1861909216,84091080,1869234175,2125462911),I(1621428991,-2008990970,-233809307,958546328),I(-970880990,637879088,-1465810414,1360301236),I(32507136,-1576860925,14951048,-524226555),I(-1870536480,-463058647,32507178,-519896317),I(19023753,-253698299,34625776,-1861688825),I(360782216,1159808145,119473422,552630531),I(-2078177050,2014062136,-536543100,-1562381728),I(411603224,39880760,754777861,-47300996),I(690159359,680068278,1753797136,-2060317176),I(573900048,243474650,1175050785,83927688),I(1065582844,1644658663,299913488,-1003151295),I(554314256,8466818,524160772,2125611807),I(1764223778,86552867,470817016,-1606181828),I(811653345,67421452,-1059000177,944898432),I(19474098,-2021523708,876224271,875722364),I(1263100434,1920488022,619995924,-486201369),I(1082131202,831295712,-16440892,2095118456),I(-899612932,-1505644382,551609200,1284254610),I(-502195614,143177484,83921953,1058672639),I(941045303,849363260,-929881978,-1991195614),I(809773456,-1978069747,520422488,1623096568),I(1136763908,-2008714556,1092128485,910034692),I(114229247,813729026,-1996319720,-1072633716),I(1647339656,145266952,16843780,-569491705),I(116391935,-1306459646,-2113660599,-1543371643),I(-989714844,1074812392,-2046748987,67903522),I(218366722,1174470960,-133757124,1090681080),I(85522372,-1056490159,117452896,-268435705),I(1375781380,-1550010320,-930841893,50608702),I(403742851,-15792384,169672191,-1698371923),I(361971008,2089508131,677151256,269492289),I(117965318,436207359,436292458,190070792),I(324080533,101470075,34472466,50663444),I(-1331756285,505284353,-2074673665,1479549057),I(-1022484912,405287171,-1589073651,268384),I(2114600711,48758783,-1608073086,-1861745639),I(-1864038633,177163420,-490106421,1096352786),I(1052768,20710658,117899878,41479420),I(-1586651061,-819955192,203968769,2131166976),I(168458103,-1734831239,-1986935702,68956369),I(117473411,268435215,1151184396,412363266),I(-1517940093,30416904,273788164,-16316672),I(-608049411,-710106624,-1564048346,43688179),I(6357250,16843524,-417397122,1157619711),I(1107562625,-1597610848,-1806298816,843473685),I(-2130370287,2118204,-6545658,-2120630273),I(-1593441264,552782428,-920373720,-2138880519),I(142723652,100667458,-52449,272772095),I(140678920,-754138028,1691394338,69374294),I(1108665418,520488992,-57,69223106),I(206857666,-1143793549,1818796125,238846277),I(273621073,-601946616,285212671,33824834),I(-1042658285,1444189968,-1319837142,-2083513326),I(100698888,-298209,545337855,961643012),I(1597026705,658593897,545507448,-2128571891),I(252051472,-25,1107562625,1918649504),I(1289098024,354162034,1666331725,100961552),I(-13281,545328317,1285768964,-682569260),I(-1242690474,1089604416,101192457,-560865),I(541208059,1487179524,-1438878961,1896432201),I(1151356998,-2113396534,-283179520,-1526726657),I(1107566658,-1554365408,1284899104,541069536),I(-1546777528,150177040,-16383870,-33554980),I(-1065320440,33824834,1125194131,2132234308),I(1247122441,-1870121854,-1000177148,-9306361),I(121110527,1090641807,72990784,-2109533924));
    const I PAGE15[95] = I[95](I(739281569,37785217,219162761,136364612),I(226558980,1598873700,-356843243,607133824),I(-3670264,-554762241,33684479,167838209),I(118556179,68685578,187243787,137496582),I(67963407,68160776,33820695,50529793),I(67502604,72037636,557399194,998060564),I(-16315372,-1073741940,-150797427,1614823681),I(-2060956592,958693896,1351965708,1010843876),I(545524000,134744096,-1928460405,171709456),I(-147587320,-16779265,16973823,169280001),I(236390406,369824515,638784274,34083095),I(51906314,185729282,588329730,975721473),I(202572632,1077813315,454117508,51121167),I(117773572,-47105,252659711,545292831),I(408170864,-765361268,574643418,1079289411),I(42212420,134750562,-2126441982,70323216),I(545467779,-2130835712,-252649248,1090664688),I(135291425,-853862652,307013968,277203138),I(-66715518,-217906943,1904347131,810654473),I(1108844803,-1752358895,-1057094127,2146232544),I(541138495,1076912148,-1943175095,-1600188383),I(1012957748,-469229489,2080636998,-327089919),I(555819516,-1810227436,-184613374,-4194562),I(-2084536207,1615471825,415078257,629515332),I(353568916,607115080,-1840504441,541330471),I(-16383484,2147172157,93309823,1142527304),I(-1060593979,-1696829832,413151566,-448718885),I(146011701,1292112001,813839745,1022362893),I(-1023607555,-1383325379,1795493957,664821025),I(-33159996,2139025456,85921567,278341746),I(71451144,1242608773,708126769,233052164),I(36971082,34603266,-522189050,200689792),I(100668175,33537799,-265019032,-796777305),I(142656544,16843522,67174922,-62978814),I(-591597444,891380352,296388872,134758937),I(546448909,2131034242,-806388233,319811455),I(1012757017,-2100983743,-1323547576,1415717841),I(558943508,143017658,67179713,117637439),I(336465679,633545570,39209797,-1059060221),I(100930657,471101472,-2134899965,16908401),I(1057294721,-16892225,885354238,-1927215388),I(1527255588,1688310850,-1543232752,608571586),I(486802465,50792193,846865761,-520157950),I(-522133280,616620256,2023322162,304751696),I(177377557,-16514809,16974595,50529025),I(1428770597,85478695,1044266047,52303644),I(1252409521,-2068368316,656163728,33708678),I(176193539,297861380,587399944,52860675),I(1367109824,2131084660,-587663256,-2126095156),I(558764812,1158400290,571312433,83964118),I(-66846685,193447809,1917009693,-1810601902),I(-1843035356,469968776,1392575235,83690517),I(-524255104,1128462496,593578799,2131035175),I(-1,-1576859707,1619150513,507558213),I(1092407563,499677998,1177198113,948879884),I(-8452862,2097084159,210180156,607721155),I(2031042700,574738561,-788115910,-2008837886),I(84952869,-150796481,1242632703,290751502),I(-2032067519,1379222280,50464840,76939651),I(2013677315,-50060526,-117960672,310364400),I(1294078881,1378267768,305276196,807468036),I(117506337,1108552212,-2143484638,-2134851392),I(-917361598,-805370612,-67108881,-849288969),I(1356742808,414582921,2031165969,214242264),I(-917349285,142873033,-884701624,1065288992),I(-551612609,742665409,136906996,1645887766),I(-937383388,621561187,4331656,-1065337595),I(1115734977,602554796,-16447900,-4113),I(1625356155,1109432525,1108421145,608314114),I(-1568983198,1268482456,-2078656214,1149650952),I(-16441141,-710983809,522133311,1279349846),I(579429253,845421192,1730840084,1762153232),I(219285126,553968140,118424576,-167706365),I(84021540,-467738497,-1059004192,1286677092),I(1914856456,877697305,2131037212,52116491),I(1291911939,1754448008,575177796,83894905),I(-1065351169,-1059004224,1082458608,950163626),I(574640402,-33224407,252117763,-1474355441),I(418132248,-2006480536,287689368,84031638),I(-52412609,-2127507204,1267536389,1210459204),I(1083575057,4264066,-33019,1610547039),I(1167238670,-1870314296,-1576352697,957105840),I(1422102894,-501970063,-2075163320,520358563),I(50530063,1579255041,34780242,125861891),I(1008483845,17308720,-2141159247,1387585),I(-2130477308,-262111104,1965171952,-1304776078),I(1065288732,252053023,1720846344,571631907),I(321241409,-260111098,1006172384,568460143),I(-2028808077,731521313,1141970977,286017936),I(-8452856,-1025,1556184702,605066612),I(566547204,-531646367,-1463735800,-1201593916),I(-786328428,1925452341,2131037257,440350270),I(-1576596705,206063760,304419906,-1592496583),I(-1874327414,2013528097,-8705,1180968002),I(1550076012,1114231463,71582756,-8519816));
    const I PAGE16[95] = I[95](I(1143235839,1181385316,-768032039,1145315908),I(2147448836,1145372663,1686398020,1128821378),I(1145316567,-8911804,620756735,-1507573214),I(-863491448,575300586,67249186,-104857736),I(1145324287,1212557382,620135366,38020164),I(2080372742,83427319,1090654305,677479448),I(219689094,1091249476,980484624,-1512218044),I(-522234,-8388642,67372550,67372548),I(67373058,252511754,252052993,1308755974),I(168235830,782508550,723920901,-522156),I(2146410495,67503620,100926468,302055938),I(33687046,923013897,470158082,36442024),I(1182947334,523437676,-53244,-1756585103),I(2003051892,2131261444,945883263,308726359),I(2013533379,62783237,-748272351,1736324481),I(-730332143,562377087,711029009,17970759),I(-15042556,-1055778097,1166681398,287720833),I(-150341626,-2116224529,-1312291760,405916676),I(-2127555898,545489504,29563996,-12519417),I(33550239,1616994373,1141313040,338722915),I(-1898854378,574363664,1445894576,-133823712),I(2146434824,83952127,103326021,1116432433),I(1813746208,1368925421,311003560,-260045568),I(83971777,1094648768,790250928,-1338974202),I(544244476,-1225691002,-267911104,-5273854),I(67764737,290786049,1309410308,33917026),I(124060949,-1089928736,-1996421500,-2113664936),I(-1598028544,-1765793028,-1073454941,27329281),I(-530530300,117853201,503710944,1895891201),I(117442612,2083528944,1627521535,216289376),I(11110274,100798701,-2134851385,675953945),I(68223928,36470923,268373766,-966063090),I(549526948,1338132763,117573714,-225),I(-2130508730,1308041504,650510608,239668324),I(1077250690,-2113663968,134234244,119533327),I(136381954,218499846,269714706,151130120),I(-14744061,135020223,-1255661498,-1862204254),I(269598081,-1006037209,252182560,202317631),I(353305754,755499535,101066772,33887503),I(33620482,67174658,-535886335,-2109706000),I(39915682,2283282,16844035,117506580),I(-1073675223,251856018,-1592257523,-25230077),I(-16826372,287450879,1847259540,1950628164),I(-518912889,1133839138,-1997789117,1126205094),I(83890452,-1056898567,1119936736,1120186632),I(4231844,1060568836,-418969827,603226304),I(1663542418,308364583,-1578425736,56624130),I(69937411,-765404157,83960646,-1061126025),I(1119928512,193671700,-16442298,-8193),I(271843319,-2090497779,571262488,-1873972796),I(1099009569,151279132,1145284706,-2093170152),I(203755654,252604164,-261094649,1652302522),I(329720611,-2147351970,-2130443744,1488060959),I(-251722462,-117901088,605043772,315900570),I(438354127,-1759468455,-2000381692,83919463),I(1044193279,-260277124,924952096,-1874120632),I(-936867768,689578277,-958256062,135285136),I(-34564,136740671,17172994,152634380),I(268635471,1963855687,420030484,-1875898758),I(304546364,18091009,151060746,-1073991426),I(-722468865,1881671682,16982256,134484997),I(-884899256,-1036435580,680901228,1093764550),I(1388082506,185027050,306722824,46671473),I(1841155,-1704952,-234881027,67372046),I(420099588,286595092,-1962511611,1527067205),I(1090734372,2114130438,335677459,508758550),I(302055686,-2114189309,-1140850693,822478897),I(134874638,320746256,792931103,21646921),I(141167380,135354496,168824834,134283528),I(-1588482,1643116543,33686017,420479506),I(457713679,911937548,403208212,1728721751),I(68302937,91577093,201524827,335970900),I(2131232001,520581372,17239823,881216784),I(100797971,688259590,17180930,121795873),I(85608320,117509138,117440263,-1591588723),I(-1943364719,809567589,17302544,2122254087),I(856163076,449040979,1621165103,-66650080),I(-1073742024,1140919271,135794849,-1044338026),I(35279716,90511021,658317507,674612098),I(1149439496,821954560,-70,16966911),I(203753475,873071363,184750173,894240018),I(1649619229,406654364,1562844949,168690547),I(557188135,134818107,-470022130,-1),I(100925928,421397768,386140942,1378827287),I(759759133,544292615,136348697,17571103),I(771818246,151064114,-66584313,-63),I(50588159,67578369,805767683,555892762),I(1093666610,168572558,89875783,33755208),I(50791941,33686298,-33028862,-4460224),I(81919995,788923652,71513603,521680676),I(288824360,106235697,-1777989626,52835351),I(1227034113,17109549,2131231490,252147900),I(50530063,321791282,17302021,587399940),I(922818574,-2013129894,50662706,-63737),I(-1235673597,372339472,-2145282662,17040448));
    const I PAGE17[95] = I[95](I(-1106835710,780609151,202639015,-2113824710),I(33820689,-16875768,-825229313,134414596),I(305350153,791091713,268962570,246580593),I(270800644,135026017,106128140,68175108),I(17171204,134283521,-16577,1367705551),I(1612521224,-983955955,51716393,-1951384312),I(33821211,218771201,1091045451,101190686),I(134283521,-129,2029578215,420086018),I(88479571,789187615,1041974585,53091109),I(252316162,251856417,16922381,24540674),I(1250695940,470745602,-8452095,-33685539),I(-1039509384,-1744038996,671774225,794912532),I(939853376,961564966,-971570650,22784530),I(539771656,33823529,33622531,-1086388223),I(-503316481,789328353,168232022,386469408),I(620914698,201917590,1679131659,16908666),I(609189892,50858244,33620482,-164088),I(1002438591,959317008,1259616831,119811860),I(-2145899457,235016112,1000117621,-1576466899),I(204825469,790432260,16845070,16976898),I(-956088568,-2088255489,1195641921,1979974154),I(235472584,2115310346,201656325,239100676),I(16844801,-213972991,-9,201721951),I(555636565,1677984263,-1035330951,-1944578300),I(453903072,576412457,167848058,470024710),I(16909828,33620225,-14729464,-2105280525),I(22522382,1313357066,201589773,40590607),I(-2079508973,84018725,103949092,134283522),I(-6324225,482344959,2101283852,17040481),I(252260872,705776390,973537807,134889222),I(68179569,201394512,172564290,251790595),I(239032748,17040641,1057489156,252133183),I(330040067,138352396,1476730410,852689939),I(240894722,50529538,1089995779,236761328),I(874086674,57223314,-1061158544,-1073385830),I(-1618279673,-536543167,-1048808396,277516812),I(50406923,1080049912,-1785102208,49808386),I(-16497,-451765710,408310317,597982932),I(84440007,-118425345,33660156,906273283),I(474325700,-1439136683,152182928,83958849),I(-50794242,-3227912,-1776214719,605831721),I(508238102,1892556322,272904453,-1701366065),I(486475013,253705020,1173356287,278307461),I(1817259469,-2120652873,344552432,643700409),I(497431234,-268101274,-521681280,-2075065214),I(288449049,1627129113,-6717960,-2121784836),I(73795726,655411285,558135612,79039569),I(-1057159935,65060992,-1927135477,1884406816),I(142755296,-16447118,-39153,-288424193),I(1481710660,285507890,-1876742072,727734117),I(-1996002672,1209554064,59024036,1776427717),I(-2130577404,310608769,723677713,133170434),I(1745817351,-1010366840,81476685,1579671557),I(285778686,742552648,69290103,629346176),I(1040769028,736961596,-536598623,830521408),I(132121642,1365313295,87986910,216015040),I(-536475526,34539267,79996177,-536411625),I(-1963405248,807449664,102132268,1058997984),I(966533766,2112511043,-267975985,-16844592),I(-794720766,-2107623384,2030769667,-863763811),I(24412515,-1894780920,67305439,621347848),I(17177393,100735002,419900169,176428808),I(-536408059,150993760,813711617,1090592548),I(74767491,-536411319,-2064584480,1366328450),I(1612710450,1005586178,150986623,-1465892219),I(-993852799,780697869,1091207500,143938886),I(117514257,-132640,539067394,-989062104),I(272684944,-1029176430,117519393,-551614480),I(1116014319,35802007,543327406,1012535376),I(1374716265,834667776,630801535,4958466),I(-522129400,268760304,2139564302,1699681793),I(789054210,-2082470068,-2122195014,68198434),I(1098941862,11278976,-607928313,-1589378943),I(-419031031,-2132801769,100990969,-1945099647),I(557875622,1315284,-265240570,1123573829),I(65013505,-1065089273,-1630006779,-255851000),I(204637176,33108290,252108807,1652590623),I(1601450152,134324152,-17252112,184615358),I(224665346,204872450,53749874,990743072),I(133170987,-2063601721,-897293823,-356253175),I(1217925289,-2091885048,4003968,2133909511),I(1078002047,711464977,-516668415,118194528),I(-253722384,-2130312200,2075060325,612795010),I(1022363394,-2080374913,-1979686399,1211057313),I(-2059343776,50599462,1297718840,118145541),I(-2260752,-2143256193,342102032,-133575167),I(494951521,1264894538,133170944,50327311),I(-219119549,-1930968572,403726432,4262836),I(83904611,-2088953664,171524248,-257888248),I(17101024,302525698,118229854,117941290),I(-1360182816,1080082565,17315864,88093578),I(-43925499,-969898973,117497504,-69680928),I(-1065254655,-1962536840,6324324,2084108293),I(1102821756,326160661,-1037575774,856983393),I(-402317108,-1010712448,-501179326,84026385));
    const I PAGE18[95] = I[95](I(203373311,-142088241,555041267,-2063451490),I(-367487226,1696735664,-2068115385,566882408),I(-16498602,1643167872,16850697,1439508053),I(-2126304477,117703041,403571459,67252769),I(943208696,611496496,909800041,-1073479391),I(986890688,469239044,2071952253,1213306978),I(-737393854,212603344,-1558146399,67118528),I(538918415,576492034,52831687,-1602191120),I(34773808,117897220,620960519,908575388),I(1862537746,821616832,-945487101,1159957797),I(117772561,1127530495,991085960,1427706946),I(67117619,-1014955249,1663837632,252039794),I(67108863,-1419471549,-2037494469,-1859253461),I(1980845153,-2161408,68124670,430225616),I(-502754127,412297624,-1022912082,1636060528),I(23345282,-1059025148,-771669824,34678062),I(-194811,1547977723,746795414,1780129316),I(84685340,406797831,-2111381276,277460520),I(-33094400,-509420296,-1524359611,814359480),I(-2115042047,-1635745663,138510542,1197491265),I(-2004451172,268371201,-230224113,259915711),I(317780279,-451862765,1091847688,-1721626020),I(-2079812831,-1849393020,-16449395,18905208),I(-25174121,-1942830622,2033991945,141173314),I(-888528318,-2084302299,84227207,58753270),I(1115635475,1616298688,238421065,20385569),I(-251,-126289421,-1457342280,1194363458),I(411705621,1189217353,554471712,-1314768226),I(1112720416,83895604,387911679,1044200207),I(1100006167,880945290,-2008890332,272914444),I(-601847570,18457105,-259983355,1123858616),I(1120149772,1142034533,85216132,2013261823),I(-41,555836159,-1655893882,-2079826814),I(1805018125,105162786,873506377,229148884),I(-393700235,945591092,-16512658,1676730560),I(117769987,-1490251118,589566581,36971049),I(50791172,134361694,-16844769,185137406),I(23808264,332665100,33686088,187773963),I(1292239109,321848117,235145736,320800770),I(808515583,654583386,1644626443,101069028),I(-1633287166,101058562,520618241,-1073741825),I(68028632,-1975499005,997017878,201556518),I(999379717,17442125,84937218,17188641),I(134285324,-49400,51109855,-1943730940),I(235275799,56165390,-1991966205,101320195),I(54334209,69535523,256183302,134350854),I(-129,1895364861,-2012347384,138677350),I(-1870129595,945573014,993854759,1429023037),I(201590278,20448059,272061708,490737412),I(67895816,-4194552,2147483647,1011352071),I(136786947,1619822083,102930038,948187149),I(218185021,185270558,740888068,84152083),I(457901569,2027451906,67633669,16909324),I(1065328392,-2146488545,505351945,1613009938),I(491726680,137638403,724899899,100759851),I(68027912,-134746360,2086205439,202245374),I(336069130,1852277541,158759562,889469747),I(37304635,101059084,67241478,555024898),I(251791106,537264938,-63474,-251658241),I(166904032,58330686,543574114,1821147764),I(797610102,926628151,134821175,101058054),I(39521544,61148169,67909666,17433090),I(-63448,67108863,501736271,912001300),I(-668321968,-896219442,-2033657650,555032462),I(505356577,67241535,738460676,148024343),I(34211844,101005569,789119489,-63486),I(-150994945,117440495,168392260,-901052414),I(699706554,554178438,119610141,70456415),I(990380548,36700727,101713922,320012812),I(16912132,67179265,67582994,453323056),I(74588434,-249,2071822333,11239423),I(1433047361,155535624,308324495,-1487322195),I(-1908276109,185732574,-1014099944,270540933),I(-1505689290,-1601421086,1101988872,577541184),I(-1114360,-100864257,17227563,1042563590),I(755444998,588449292,572667907,1734702869),I(235543302,17302552,67570948,1107362306),I(18321626,134875652,218439438,-63454),I(528449471,317403907,789318410,713567773),I(117755939,74515634,419760148,1295324164),I(17313039,101451789,235015174,923271682),I(152437263,-63486,-922812417,335741185),I(270994945,28120343,1497584904,18882316),I(1497452294,22743813,235806990,302410292),I(503775752,-14743536,1065353215,235012989),I(1611078227,1150294820,587605242,1044451417),I(101266525,157749564,201465655,302779908),I(-601946108,1560215166,34537987,740557579),I(41095451,1765776649,503383361,755237139),I(134349569,-2029058556,1367407871,1082917922),I(1746637444,-2076953016,1057423382,-1130381314),I(1149403344,1226122055,679740170,504678419),I(1367807188,-1828292598,3424448,-4243705),I(17805227,-450090660,-1603925992,425747403),I(8726588,1679118689,608239900,526368));
    const I PAGE19[95] = I[95](I(-134250745,-117900297,1665401264,107411476),I(1916946718,185883250,-517963455,-1929313275),I(-804609536,1636631442,206337239,1057489284),I(-33,423509883,34754341,773205766),I(117513744,721687895,941101318,102402646),I(1057299459,17990666,587348762,17180434),I(2141128710,253693855,757996352,18757155),I(288496910,562431497,539640387,117641757),I(16843781,-1708282,2080900605,-1246739714),I(1635796183,5712065,135283233,856186946),I(1069680673,2720545,-248,-521084677),I(1955910624,69565714,588660811,218568709),I(33620748,84148737,688063007,555556098),I(86135299,33622017,118229250,264240639),I(-775487229,694393587,236327148,1619296513),I(-2009723888,871438784,1090655268,141135904),I(227311874,-63741,-352518405,301858623),I(-392146867,-712911740,-1529242842,-674921976),I(940331745,1112858140,17045512,816850881),I(-1979574232,269595159,-413036542,134232113),I(1065320447,-8701057,134418687,70884625),I(828311570,404424196,202070805,437917824),I(86049342,687997697,201458696,687932685),I(755368716,235539508,203035675,117573398),I(-4097,-101122305,570556925,606611360),I(-243032941,170266657,-1475173426,1275856408),I(1092685856,83919618,638142998,539298821),I(67768344,538125068,-16226636,1060896766),I(965804318,287510802,203838989,1091830337),I(285409555,71111317,453452044,101056796),I(67502338,69009922,-1626851025,-16777217),I(84149100,855973920,503393820,52571951),I(469829551,354299693,503654020,774767388),I(16843029,134360579,-225,17571386),I(121129985,1728467743,203176782,940382210),I(587683970,957808900,17039937,-2147417087),I(-2147286656,117769217,-1569162116,-1304156199),I(77139023,-1061150971,578863296,-1734990967),I(-515963647,84406641,597706765,-1599585782),I(1108470818,33576460,67240193,943208455),I(-221304174,-536410874,1243791584,69258482),I(1627340039,336684941,34710132,25166081),I(117901060,658668039,-133889423,-255803264),I(-2138545760,136815684,-118423803,50731516),I(-1327364346,1092226595,277116708,1429277761),I(84214545,133620735,255737359,872688655),I(-1777790772,710445122,277808520,304160269),I(9446161,-1059045628,947435760,-886276366),I(1091733287,251925009,-1193418253,824411947),I(-483974568,117711139,374210504,-2092178653),I(84095508,2021489927,1153123396,287772944),I(117641416,870379760,20601775,119475972),I(-1743650042,336881234,-50591995,600466560),I(-1742321526,1057292342,1048551415,-1829881732),I(1301350977,584352276,1141946627,859603522),I(16855108,50397699,-1139216377,-2121924868),I(135315776,-524189170,-1204284928,94422104),I(940636167,-2100305924,1615872704,-2130574324),I(204292517,-1568571130,5589057,-59180025),I(-285212673,1619034372,522071368,-98336701),I(1502228612,-1864866560,-838629320,1898034279),I(-264196282,101191872,-173637128,276922111),I(741589512,-1945835838,-1802823199,1215809828),I(805438371,118096129,-1061101553,1195573632),I(273951810,2147032839,-2113661315,360803142),I(-2054812984,341344498,-2143091438,1057296),I(-61689,1267087103,-1978085344,1872824984),I(204765489,1344490113,134355400,134284034),I(-16845297,186189324,236476440,2116564548),I(352551548,67502605,134350854,-10433),I(936950014,621873679,1954185751,1653375108),I(67503664,910179086,134283567,186451489),I(1208289543,101058562,-8438008,25289215),I(660537660,1779901473,2021688446,102662782),I(101058050,185534978,272434689,520552966),I(-1090519041,1959103234,-1531961006,1695666693),I(169090736,999486612,-2121711072,136348033),I(-48297984,553385975,1191774083,1225661727),I(1965885188,425987611,756229386,67764791),I(136909316,117900801,1510015239,1065090),I(403240967,-2097218402,1088430154,1537147434),I(276893830,1619596852,-133890016,-954427384),I(823173879,-1843977832,604635802,1828455968),I(-1026,70287677,674796801,-1958206445),I(624034660,2088663430,-469561024,269715272),I(100669857,-1998600,272711675,677399072),I(141615235,-1331937247,609337864,251988374),I(1077985504,1328425665,-1088485632,101662719),I(1963983875,-2061629040,138504517,-1735980024),I(1074270530,8422922,-8450297,1166813823),I(10571808,1699383577,100928156,1105347336),I(33687561,-651513,1083179534,139020482),I(-410155992,68946000,1057423494,-117639169),I(-810751784,948585422,1635909938,106719809),I(-1954527840,-1809301103,1368531781,17039888));
    const I PAGE20[95] = I[95](I(-269017337,21029345,1139024329,1099236880),I(209289312,548411910,285088,-323833),I(-2004770817,953217154,-1907125941,201859665),I(-1066660202,84376640,6332610,-57593),I(-1777304065,-494722749,-927521694,-1340702688),I(-981123830,106524721,1132544134,50332712),I(86049537,-553668996,342383870,-1573157756),I(1641843913,-900257947,546443698,-75758332),I(-1310721025,-1036998494,585647465,386034390),I(38392465,419730575,41813250,-67108865),I(320872951,-1922885436,782400787,-1037502267),I(-1618570826,562577698,2080702530,-29),I(319325099,483204754,-852783910,236851492),I(1155271819,83902736,-8437634,-1590690049),I(1090929044,-1828837882,-1206185880,-370779174),I(1091196983,2080702724,-218104069,872760037),I(-1203646398,1104174628,1981424824,-937348025),I(-579074800,-1426063361,1182959877,-501897639),I(162228558,-263631135,273342756,2080702593),I(-262155,824247723,-1556977532,992689334),I(-1295302219,-2088395247,83894800,-67166340),I(-2073856001,-1424715152,1309689481,-1863175027),I(573328200,8589506,-536904699,1113579215),I(163844492,1445537601,-1780411877,-1390263312),I(34096144,-553550331,-338296873,1411488001),I(-315301095,-400057262,-1738994304,142876988),I(-277084926,-167772161,1113854052,1804152801),I(-1247051365,1876132428,140216240,1115202),I(-12682236,954056703,-224508655,-224516313),I(-763484377,1126383959,-33588219,1186003449),I(944124932,1445247058,-729207149,757218208),I(2080703538,-142606344,294404859,658580292),I(1126385705,-1055511518,1111591183,83894544),I(-16850052,149057246,1147706017,591715588),I(371583074,302274569,1082000392,-117703810),I(1131557179,-759713256,-1677780191,303209531),I(-612629246,-38076418,-2112715454,-252626418),I(-514187646,-1299435312,147067145,2038170882),I(-420610065,-1907324731,2116489784,721523140),I(-1853617539,12857870,-17466363,93503487),I(-2101075191,-845035351,583576328,1084601039),I(83904556,-49026,1643610107,1078857868),I(-693024474,-1797191910,-1995469742,1628510868),I(84156552,-807436420,-1941840161,1049216017),I(-1547382455,-254724344,562651715,83955778),I(-2106244,-1472008741,1091639858,411620539),I(1219715130,1083303104,2080706628,-17),I(1678796021,-1993350846,-1417602197,-754824011),I(1535619183,285491720,553518336,-5),I(-1809743721,974147649,725923577,-554505894),I(919745066,205728344,2080703041,-570434065),I(310658620,-247950910,180380853,-1944013689),I(-1037982414,-25426688,-167804929,1177619528),I(-1624398248,229337252,1736601738,272926689),I(83919937,-16850052,149073662,-429352429),I(860149456,371557449,1082767385,2080702594),I(-16777345,839689647,-248499704,-662322025),I(911922624,1589755727,17310216,-525307),I(2028994559,1110709286,-1760506448,163652548),I(767771799,189036296,-2077162462,83895865),I(-8836,-1996117249,-1504098686,1766777365),I(1323370923,-517672887,8458314,-689147),I(95158267,1754550561,207004466,557136683),I(-1643007286,-1039105436,1894777856,1102117104),I(1260488273,33694582,67240256,-252645128),I(841201776,980555585,73028485,-1065288187),I(-1124536096,-1322753652,-2002110304,118523522),I(17043725,-1627586811,2012942108,-1868367873),I(1816694401,1480872460,-2012051342,1169187336),I(-1997260394,2021312064,85218580,-16843265),I(-18,598221565,621351492,-400469902),I(-1815916024,-1555712501,1360604185,1353201860),I(630545496,541762521,-16449073,654771975),I(202313597,-2072639252,596148765,-2071696626),I(151556243,33563277,67272832,205396728),I(323290894,1128474977,117783185,56672368),I(8528310,-1023277308,488711808,-481360124),I(-1541175871,19053075,33620482,579862787),I(583401731,470222341,-259979236,4318992),I(1748238596,402719240,33620747,503776774),I(323093518,70549767,17301761,-2139033594),I(839041152,-66638056,1061109534,1107398431),I(1563430977,-960358616,271968314,-201305693),I(-1977147359,839967110,-1073413112,272824704),I(117768755,-118480641,-10030864,29426369),I(236728853,-1755086642,757076016,983572611),I(1083188744,888156192,-100204284,2146336257),I(-1023111233,137376137,940873488,-1136390076),I(1615037587,-2046016136,1115718017,-267972571),I(-1625616633,-1329577727,-1370352512,-2058239335),I(84083838,-51867424,-1842308958,15231144),I(-127893753,-16979720,562070559,67940624),I(1625690290,-2045309632,226246804,-1902441463),I(876736866,117571850,1866333439,1736409087),I(-1467055393,134754674,-1044245080,17357097));
    const I PAGE21[95] = I[95](I(850796917,-217562336,1080783395,1170253832),I(100935840,-2097102078,35015832,-66649853),I(252149565,-2138995954,342892576,1146295124),I(285829184,1505892257,24425506,-50790652),I(534314716,845481483,412453162,2027045252),I(656648482,829563239,33489922,17236227),I(1963069191,-1551730558,52590131,1674494006),I(907561536,-16448668,-1057890176,813234416),I(1143185441,1654172035,491458636,-2127816159),I(403636992,-1862204666,134350018,201591136),I(1418901696,134283794,-678755070,86016246),I(274510614,34671681,1089338116,470686750),I(-1893584634,1546732081,336728353,1074005762),I(2131073376,-790568768,-977223456,-1572510327),I(-393148383,67224497,50397567,-2117877499),I(656484211,87892601,1058832133,930838395),I(1896121185,-1599909424,1746439843,316941208),I(-938276634,17310753,33620225,34215040),I(44718720,44714880,44739968,-1431994366),I(-1431011326,34635778,-1436909566,709525506),I(707362818,-1431994366,-1431011326,710049794),I(-1436909566,-1435795454,-1384119806,-2147417430),I(-2147417848,-2147417855,117899521,146858176),I(1302585618,520552488,-1661010305,98325824),I(772073681,-2015296616,270408273,571875678),I(8534108,26412805,-1870375167,-1052834036),I(-126291720,-2105376112,185094608,1615071884),I(84564168,150029785,520486920,-2130968641),I(71250689,-1254342527,277418081,1155549472),I(117981506,-2273,59199871,-1863801967),I(-2092777712,1817598341,-504737386,203302480),I(409166595,50463752,101056770,-524238817),I(281211120,318472801,-1995935833,520486949),I(50562975,757253121,504689154,286724657),I(-148961536,2029846015,1881282721,422099049),I(156680321,-2055077231,286951440,1094914386),I(67635216,16844547,67180289,2096689215),I(1159220440,698712916,1412637165,33690194),I(16843019,-14744278,1124073117,1259515177),I(898147162,272900360,654890545,84157356),I(1600126751,-1910292229,1713097430,285356689),I(1314068612,17670441,1342119685,-1423901825),I(189692053,137726115,823149601,355142090),I(-14744319,33554429,-501830481,-1307811495),I(146944068,1666811938,281178532,973020932),I(1065680885,934671741,1111778420,-782672619),I(-14744542,83885983,-140566633,1119437585),I(858022948,40974139,-1258348796,-1252851757),I(331038521,308699697,666220923,-14744542),I(1124031194,1595659251,643895633,-1250608266),I(520421925,-8425729,2022024993,746789838),I(1142982769,961720848,69244193,-1073799419),I(-318640131,702691220,-1773959135,1108378160),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0));
    I v = I(0);
    v = k >= 0 && k < 95 ? PAGE0[clamp(k - 0, 0, 94)] : v;
    v = k >= 95 && k < 190 ? PAGE1[clamp(k - 95, 0, 94)] : v;
    v = k >= 190 && k < 285 ? PAGE2[clamp(k - 190, 0, 94)] : v;
    v = k >= 285 && k < 380 ? PAGE3[clamp(k - 285, 0, 94)] : v;
    v = k >= 380 && k < 475 ? PAGE4[clamp(k - 380, 0, 94)] : v;
    v = k >= 475 && k < 570 ? PAGE5[clamp(k - 475, 0, 94)] : v;
    v = k >= 570 && k < 665 ? PAGE6[clamp(k - 570, 0, 94)] : v;
    v = k >= 665 && k < 760 ? PAGE7[clamp(k - 665, 0, 94)] : v;
    v = k >= 760 && k < 855 ? PAGE8[clamp(k - 760, 0, 94)] : v;
    v = k >= 855 && k < 950 ? PAGE9[clamp(k - 855, 0, 94)] : v;
    v = k >= 950 && k < 1045 ? PAGE10[clamp(k - 950, 0, 94)] : v;
    v = k >= 1045 && k < 1140 ? PAGE11[clamp(k - 1045, 0, 94)] : v;
    v = k >= 1140 && k < 1235 ? PAGE12[clamp(k - 1140, 0, 94)] : v;
    v = k >= 1235 && k < 1330 ? PAGE13[clamp(k - 1235, 0, 94)] : v;
    v = k >= 1330 && k < 1425 ? PAGE14[clamp(k - 1330, 0, 94)] : v;
    v = k >= 1425 && k < 1520 ? PAGE15[clamp(k - 1425, 0, 94)] : v;
    v = k >= 1520 && k < 1615 ? PAGE16[clamp(k - 1520, 0, 94)] : v;
    v = k >= 1615 && k < 1710 ? PAGE17[clamp(k - 1615, 0, 94)] : v;
    v = k >= 1710 && k < 1805 ? PAGE18[clamp(k - 1710, 0, 94)] : v;
    v = k >= 1805 && k < 1900 ? PAGE19[clamp(k - 1805, 0, 94)] : v;
    v = k >= 1900 && k < 1995 ? PAGE20[clamp(k - 1900, 0, 94)] : v;
    v = k >= 1995 && k < 2090 ? PAGE21[clamp(k - 1995, 0, 94)] : v;
    return v;
}
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 t = ivec2(fragCoord);
    if (t.x >= 64 || t.y >= 32 || iFrame >= 4) discard;
    int k = iFrame * 2048 + t.y * 64 + t.x;
    if ((k >> 2) >= NVEC) { fragColor = vec4(0); return; }
    I q = dataWords(k >> 2);
    int w = q[k & 3];
    fragColor = vec4(w & 255, (w >> 8) & 255, (w >> 16) & 255, (w >> 24) & 255);
}
`;

const BUF_B = String.raw`/*
Converted by Wavelet2GLSL.
Coefficient transport adapted from Selfie, Tonny Espeset, 2026.
https://www.shadertoy.com/view/NfXcWB
*/
// Four bytes an int, low first; short arrays compile faster
#define I ivec4
const int NVEC = 2045;
I dataWords(int k) {
    const I PAGE0[95] = I[95](I(-1666634936,-1090255727,-184833,1069580420),I(397801853,610419825,387174742,147997227),I(-23199745,-1626401281,251987967,118034177),I(67306255,67242761,67503106,185140482),I(16975619,34079751,19703303,120209155),I(1865155330,68358406,-16206300,-18875393),I(-65794,118034181,185532687,50399492),I(67176194,67241476,17105412,83954438),I(773522439,134284816,102697734,855882758),I(421486427,692719641,640770891,-16315281),I(-77635585,-2128064,-1314830205,-2079966200),I(135307397,-2096887792,339235008,1086686478),I(201871520,545604497,-1724890104,271656385),I(-16318182,-32769,-2050,1377912459),I(-2097007512,673276162,-2113665020,406864000),I(8455430,77957185,599284248,-2079062296),I(602022476,1826170668,-734080906,693682058),I(-16252397,-513,1059004175,218825999),I(185012481,67306241,67305995,67241474),I(184813058,50921731,167969031,704777991),I(34245260,67176450,100991746,84021005),I(-21106929,-1843575297,-1315755568,1277317666),I(566760452,67147874,-4195057,1652314847),I(-204038937,1932759468,85287718,-545583355),I(-1863548929,174654084,1355952662,1211302984),I(27288593,-67170555,-1461125121,1632750609),I(975873298,1445337321,1091340041,251920782),I(2079315711,-2060010987,862148645,-2096000666),I(-15792879,125288447,168731017,-1367209931),I(872999746,-1738261866,251920451,-68097),I(2054441351,-2092805593,876097809,67330358),I(-131313,633692927,558272918,864228147),I(305541954,2064581891,-1468022785,545948816),I(1246893582,831065152,-1604050740,-15792895),I(1760458751,852234913,-530411486,1695335232),I(214122696,-1112572,-2130968738,-1606172480),I(542165532,-2028375867,1623925777,470827780),I(1141379140,119867488,-1141047297,-1761147017),I(1619200991,102774944,-1562246654,-2013126608),I(808534721,-2113467380,-505925343,635648010),I(372371504,42469144,-249,-33622097),I(-989462529,673726657,1698890510,69736480),I(547505028,-2063072192,537968832,84163844),I(91754593,101780744,405582034,-1864158691),I(929707024,-284818350,-33570819,-990386430),I(1904350401,274876984,-1054309439,-2117925760),I(203474452,1123021061,303694928,36739352),I(-8651001,-196609,59571199,269009121),I(-2075784166,103028800,1625408522,34215976),I(-2130443965,1351570056,-1599056816,-1421207245),I(751352229,-2096149119,369889289,-16317822),I(2147482623,520294149,274891656,-2129912784),I(-1465827063,-2088169980,608706945,1086457606),I(135018560,1354891846,135018713,-1073348090),I(579288604,447765512,-763314171,22086786),I(100851719,1082491399,83889185,146833600),I(-1997535379,33464095,-785350527,294391304),I(514883778,1082886662,33031936,2139062047),I(320899458,588776472,-2011093617,1502249476),I(1949327687,18883418,2129182726,1107611969),I(21114626,-1492983802,439551223,35401858),I(51580209,100925824,-2080886592,1759189090),I(81790464,1363314438,3125016,151224322),I(-662126589,117515025,-4517664,-1866398590),I(-2078406631,-763006203,-2147352484,-268041727),I(2092466304,50872452,973765697,41420288),I(-837873905,1137089780,634815022,1103103236),I(1124368867,-1073413838,306381569,-262094842),I(2087718977,381683458,-1061025153,1678572945),I(-536411736,50196704,-1869602751,-2004745168),I(46913304,-1895632888,17235967,33688625),I(460603673,352715270,168303883,983567618),I(453238791,-406780801,123211906,545302785),I(1220544256,1098974461,316697668,29361676),I(219105287,-222248954,1241784390,-536411891),I(138350342,863543363,624578592,-267976638),I(-8591328,277528710,926820416,-1528733566),I(8675956,-2139045113,-2120843501,-1534558016),I(1088820232,-16316672,-1627317090,134825925),I(-1287552760,69218321,-8450297,33688606),I(-1594135928,-339377661,67913793,-2134841423),I(-1090058496,-1665724609,403720193,843354906),I(202907664,-32569848,102243390,1100300467),I(557089544,68245956,488572679,46204428),I(-1842863960,84017415,-445636416,-536473708),I(-1023470832,-1972761536,69453660,1890639879),I(-524156164,1980762242,34023084,-2029850616),I(33685487,855705122,101339481,186719748),I(1426327329,-536441076,-960557823,322115612),I(1082430,-1078149114,-2095570879,944990256),I(29361842,7996163,-253706234,671354947),I(-536477643,18810116,-1486280351,552601360),I(-2118158728,135446657,-2137903596,-1664670752),I(-1023015652,1058635968,1092140802,-108911728),I(1057425160,-499315682,-1810861407,1082170178));
    const I PAGE1[95] = I[95](I(-15792384,17195007,-872215551,100738198),I(1145082093,675676432,67375120,530515719),I(4477699,1082134625,1346388377,-1659959552),I(17571358,273727684,-2138987924,268968867),I(252118528,839584799,1597294629,117448963),I(-50562820,-2105737988,-1474223231,43001464),I(1750225507,-2034004878,1143061185,1080493459),I(17636896,1061093126,-236861769,-943267600),I(-1317993938,1527783891,545392720,1346542628),I(-252943845,-1809199964,-16314024,-1073742193),I(524238655,-2118069626,588293504,43196805),I(30702143,149164673,1077985826,-1061404349),I(288529157,-2051010494,275065090,51315815),I(117931783,-1059012409,-2130474560,204736704),I(-255475453,-1976410084,117743904,-473907073),I(51847127,-1050594043,303171600,275792397),I(243666948,70378531,117578756,-2097153),I(-192905037,-1190449160,112278884,-424732012),I(526411633,-1335859903,1090651732,68186176),I(1195507972,235937825,2139029255,-2016946307),I(-662142073,137455143,-1471528176,470552740),I(539003294,84018184,-1200602681,-2063199676),I(1010835621,-16316660,-258,-67108865),I(-2142790008,-1173827192,-1132420580,21391897),I(809592802,-1056687830,-938716235,-1652079839),I(103613520,811929668,-1005946344,-1598504559),I(906854727,-16318446,536245219,50794423),I(1369538825,252446786,-779075515,1897595965),I(-1521995004,8455468,-871884652,2655023),I(-2147352825,-16777249,33973502,274313345),I(-503245556,1041781304,-1293613378,825775232),I(-1193087033,1501959425,75641219,117506564),I(-545525505,-1894840561,-2024534077,940838992),I(1646788887,-2113513208,-2143270745,1714624532),I(207126594,1090554888,-16318128,-290),I(-257,-2142864633,434646280,356589697),I(34465860,-734820447,-1500871536,987517043),I(63593985,-1822513581,1406668294,-2019219919),I(425492856,906726930,67045121,522129155),I(487559135,1650006596,228526125,1704469106),I(-389728492,69311108,550064651,-2005186544),I(-2131229184,-2133721191,-2046017470,1187513397),I(538997528,-33161103,-1625354490,1117781981),I(1347566656,679666105,-2078174943,-1316604961),I(1969310783,1093350022,118032400,-16974593),I(-12615681,1108838143,873994305,594938799),I(-1591244472,968960135,29377042,-1118711166),I(-1408948914,2062093602,-2118776791,-1774307030),I(1356003592,-16311276,1073741823,117640975),I(-1005566974,34781416,1089953924,109184589),I(543781307,-971077610,706744352,465585215),I(-1247241182,-16317809,-132046847,1886452988),I(545292546,34840728,1573019905,-2038166524),I(-260562707,4981019,-50528505,-313524418),I(-603524880,71554444,-858184812,362330176),I(48382213,17827868,1477575618,75629072),I(-644325135,1572899422,-2130770176,-50536320),I(145881592,177225986,1293486096,-669941585),I(1338127934,202993716,-1975286489,120590352),I(-874002433,255819775,1091844879,351613329),I(1002802566,36878369,958786054,-1917123580),I(278401233,1120086350,1584478240,602475660),I(51315712,1677787905,1057493475,-50529036),I(17433759,537526838,220667824,373761303),I(421069060,67307125,654639415,101318932),I(-57593,101179359,1013099800,-1725755384),I(272306418,1659622762,511447168,270638533),I(169619536,-262392,-252576769,168386656),I(1747195138,22228758,1363777343,188295491),I(1971155843,235411831,151324432,-2095839996),I(1361315120,34342151,-12646398,-1),I(321002673,184615452,-1824170220,84152639),I(2003673864,67506051,235936771,71374094),I(16908548,24069894,201851209,-14743800),I(-504893442,316853003,320341026,1286715721),I(-1884610450,-1136405086,541229572,268963913),I(-268484857,285212671,1650852003,1208752152),I(-1469846065,-2096451564,357048353,-2084427485),I(73291809,-895434618,135544880,-55489),I(503391231,1711408132,17043288,1040583441),I(1342248474,101017804,33622077,319291910),I(117702916,-10433,-2004811777,-111099646),I(1107883100,1551905446,633480112,1132898574),I(-1846688447,-2012729160,138510976,1057423368),I(-2013274149,-2079784569,742408611,-530672380),I(68421649,-1413430776,-1828441867,1346379877),I(-58784000,-1,336469022,879764034),I(667354180,1318654292,1580857023,67637752),I(1215414804,-527891449,141566243,-1048139726),I(520552608,102702903,-469695485,-2042789870),I(-184475737,237113356,1057424004,-16843010),I(42271951,405881572,-2017866228,1174993024),I(1382056644,-2093188082,1209124352,1082328672),I(-14743808,-2049980449,-726898013,119538706),I(1623345126,-1981829860,-2133531487,1623982342));
    const I PAGE2[95] = I[95](I(-16318448,2008023039,540080368,329286024),I(558641882,-1597864881,1209084496,821043269),I(784400902,728371384,828541570,117705744),I(-2241,75037945,-1029582172,-987875616),I(1550422884,1170343268,238559460,-247393916),I(219310088,270541074,520617988,-234897411),I(1261248224,469834498,17631758,1108433928),I(100861469,394599732,555756801,117703428),I(-1052865,-2104426497,269668354,9324108),I(-299335038,683704850,680050611,-1802988927),I(50464032,1076964099,1057423884,-939530365),I(1174929795,71539616,-1961063932,1042874672),I(1349064709,50736432,-146864127,-536879617),I(17568384,373240070,67248953,119808031),I(1628774557,538512651,974132254,17052945),I(67175169,520487431,-470288561,-1920462653),I(26538306,1091656962,-893034224,-986148792),I(2131166240,2113929182,-1927536929,1345373520),I(28661772,706834657,-1605855726,1107801635),I(299944218,557234240,-1032798143,8588296),I(1061101319,704841487,140968197,346053684),I(167850018,-532411902,117899344,151521340),I(269502056,-1073675776,134414857,1057425921),I(1048477310,1367868444,674419712,1088139044),I(1342550145,-1115634903,86511650,17170561),I(43090625,2080311046,1008823360,1210467402),I(541328416,67174656,-536673023,23732800),I(1137902341,1146127699,117638672,69432321),I(83034882,17114537,117477638,-117901297),I(-1156939240,184833701,360778386,100973651),I(50532103,-1055325949,940310861,117506560),I(216007974,-2004578658,67667417,116393733),I(68093703,-2135678847,-2038025888,-267976539),I(2096397368,-1874819838,-2130422439,538993702),I(34431020,941158406,277544894,1479574425),I(185639213,-1832511340,29360642,-133820927),I(-524230464,1411482848,-871934480,119682146),I(-8900354,2013263871,-1323236606,-2080106437),I(478744201,1208031944,-871223034,-1040055508),I(137682976,296326659,-1761339272,-66714984),I(-1971355850,545697791,150292008,51646665),I(-528404431,340919308,1646010698,1354828865),I(1626342912,73924467,365039713,135306741),I(-1648881013,-536542176,40957976,957354253),I(-268041630,522067212,-1444671098,311626848),I(3507224,-120522745,117374188,281059841),I(1090652764,739778817,1082360418,186253424),I(-33095550,-1073787130,48228351,559014401),I(895235624,203432002,-951476440,471077008),I(843170570,-1626600424,403726722,-2088238530),I(50071299,-4520186,1686307583,35665984),I(541098630,1345458208,273735879,-2068499420),I(-267976480,-530496,1094763778,-1469684688),I(561021790,327426214,1423491169,-2130966784),I(-269514874,-2130574593,304920640,558025237),I(590911496,1210097988,125905980,1071234),I(520355335,1065303871,708903998,235950147),I(598853510,305151152,1156137538,1083051568),I(-1313853342,1883865602,-536477581,-1036492768),I(201525284,394362883,100851718,205832711),I(-66649616,-587399944,-2062911368,-330817214),I(98812798,336103553,-1547517688,-1979314160),I(277889216,-2132802048,-1337401184,117670666),I(-253697808,545522416,671386642,1625327657),I(-1073545158,119734529,50133184,142672389),I(-1622778776,-2132802033,1115980739,137107720),I(-1048514553,1107616755,138499106,1863993350),I(5273664,-1912283132,1924097162,132122163),I(583534343,-1197389480,149947915,-2109965252),I(-532277935,-866086524,-268107243,-4243960),I(1155347489,549698064,-1737963368,-133824488),I(-522133312,2088813296,-2093420266,395445860),I(956040707,-33554435,135350015,-1823946040),I(-1508963760,245419040,17306312,-762768910),I(202476833,372089094,1060371462,-193),I(1241784577,1909264420,547668237,-1049042780),I(-253950912,233866837,-2094358138,-267978464),I(1400074544,387457281,1384654865,2115724),I(2082004996,319951480,117891428,236914928),I(1098940687,1110968512,2017624476,-2130967040),I(-50529040,203440622,220844120,-1556862573),I(1565677577,453554389,100731079,-1082175492),I(1224736763,-759102335,613434376,202994587),I(-1870583641,945242957,238133316,818965546),I(101178641,50791164,1203765147,-741210559),I(140658712,-1917652221,1212221936,100712965),I(-138415648,1263321154,-218033979,885423753),I(100718753,-2021408516,24903623,1912868883),I(141614344,1095776391,-1849552783,159066916),I(520354822,1042235167,1225240969,579244225),I(473188949,18096340,554899670,952108040),I(730337768,-2134899701,67641729,-2130574400),I(1090258439,1012825326,279986748,524305346),I(50411538,1481654918,145846339,-1602166780),I(342372832,-264179706,-1333595919,1617969692));
    const I PAGE3[95] = I[95](I(-2035014687,20972034,-1132461054,84023335),I(-1010712352,-2093676479,-268036280,-403521408),I(1107657025,282207398,101116184,-522157826),I(-1059004192,1115963464,549717378,-296704992),I(-16318074,-1028,912228191,1631650178),I(-2046545888,412336205,-602733508,163078444),I(-528052730,35170340,-1300101486,-2072323064),I(-1336622848,-1056111223,2131165376,-2138763513),I(-1820295040,-1261892927,16912921,1126593),I(521108999,252665631,-1321007610,-2024098374),I(460712651,-1957788520,104632352,1099171883),I(-2130770176,-64,81850623,1352730435),I(-1970926552,806966320,1732838662,1595284470),I(-1593606014,-2079840176,-256864690,34015370),I(1061027591,84083647,1166328195,149510243),I(182098178,271061014,-802619260,688197706),I(941654275,-63744,1077081591,23798625),I(1759527365,1082199241,297575584,1187414536),I(69732369,1344356484,-1120139184,117457152),I(-268369601,-2114915088,1082179840,-1496744300),I(-1578858432,33751556,-121618681,33161209),I(-1866392831,-1492605512,1526017113,810287633),I(484846680,-2117892342,-63744,2147483647),I(2029970664,-508444460,110300228,1356653193),I(-1294421756,1598913535,760819808,-2018954474),I(676389315,-2029976440,695312577,-497220093),I(117463473,-1,192937983,-477330934),I(639109216,1103324422,-1257463760,-1674122398),I(-1234540787,-1828262566,-1251490367,236727194),I(1111818396,471730187,117448836,-2025651457),I(-1129810993,562234430,202218288,541175134),I(50994216,-1608482751,-1013574112,619802688),I(-520157432,-137889801,58064893,810616771),I(-64587648,1014590404,-322361526,640430146),I(822214806,-1878642831,305660686,1552614496),I(136331503,923207704,17768223,1825145347),I(241205368,-2139045721,34211888,-1080083449),I(50470591,875069698,-228276882,-2125942560),I(539136562,118495264,-25569,1082327039),I(405823552,595798028,1725274960,757947071),I(1656849142,947738800,-1014559204,520552673),I(-1,570788607,101201968,1107334412),I(-184023952,2067329115,-1318426955,-1961489256),I(-507279423,236730480,-2294009,-251658241),I(-1669009168,811623532,38714388,1662921347),I(904681393,1656853284,1032624176,-1014559204),I(68440929,1627459140,1416120609,-134281453),I(-1,419890959,1896907012,-2079714235),I(1795563650,-1285108330,-2127102599,-1492213696),I(-981016109,811647715,-1607044072,-1877950298),I(520553510,-129,-2126478081,470575702),I(-498908278,-879615808,1819914723,473461046),I(-507279602,-1048377844,1585248,-79790329),I(-2130706433,-2050293376,-332382192,-800979702),I(-910221716,-1014942875,456684769,405823694),I(1099105804,117448720,-286852865,-805311105),I(-2109537793,572526880,962710959,56127665),I(269848714,-1987378160,470827072,1623262813),I(1452833233,1624944902,-2113762240,-16317357),I(-236756093,-234882095,-1692385104,-2076172272),I(681734851,-2094365616,153669984,195265026),I(134488305,1623905039,554702896,1058012935),I(1061109567,-2121789921,771232397,-2130672506),I(68317330,-777944319,-2128209896,-1600052719),I(-1039171415,276419360,134350416,-254852),I(100818044,185796378,33686809,812281352),I(352533642,152505621,35128322,-17498360),I(-16843010,151351352,34673419,2054967330),I(521484928,858992943,1818778653,1751937140),I(1328230185,70070077,33752580,100729862),I(16908548,987823879,-38535169,1107426556),I(408961089,641861938,-603713104,-1251539802),I(-1855846392,-1335877494,18451476,-2003029598),I(-2105468656,1050768,-135004409,34541567),I(-1039924991,892170594,-1526592462,73159059),I(1090683334,559343784,539068101,-16381876),I(-51331008,1080094960,236464198,-1136524094),I(1056437575,-1944534603,-16311856,-235275028),I(-50528771,-1749464190,-1540481012,1074856839),I(-1786170284,-1677131359,-402094590,570966145),I(325274256,1959833872,-1970020161,-16306555),I(-50547773,-67108865,-1604302139,-1877467104),I(1261805824,-821491556,135283077,1161922566),I(340068497,1642562835,-1492726847,-124567269),I(1082658876,-16318202,266856431,50792207),I(-264191807,137413696,-1404434300,-2105340411),I(207271392,-528151256,861931749,100731522),I(-522174210,-1594826528,-1975476031,1124148561),I(77624964,100667462,-6657,792550911),I(70369851,-872144624,1204508262,699735848),I(169636612,369174642,143674264,1226054415),I(293869763,1057358088,-1061122297,1264107648),I(69272916,-2128080127,2080637104,231726239),I(294789892,-2092429038,38479890,-528417019),I(-252053264,-1205669648,1244979223,-2134620340));
    const I PAGE4[95] = I[95](I(1682094374,-2131356860,-16449402,-2088501444),I(-1048378431,-2101192321,-771407056,472013124),I(1098978881,83988741,-201359361,1668378729),I(565284135,409805879,1715558614,408035899),I(-2078238655,-1861212144,402923608,660704396),I(-266402243,17115120,1110110722,-1606348781),I(7621640,-16777465,-521084674,26148860),I(280531393,1669499686,137367589,-1597964149),I(35000344,1211458113,1107763456,68707456),I(-510742502,100665409,2013261823,54475024),I(101763075,320640645,616896548,404802064),I(1275879624,-264099440,-2137531384,-2147352827),I(-122624057,-2011021570,-2128903664,299504400),I(34703814,1652855691,100758846,-1107561345),I(-134228193,-2079002365,-2074207168,2086733376),I(-2076864444,812390528,77072904,-1785678969),I(831197425,255788548,-2139094753,360450561),I(1091055685,84018208,-1812348900,36771041),I(11038849,-61075707,-1796996615,-99496415),I(1099317770,-15792637,134528495,122171675),I(629829186,-1693691542,8520721,-65786),I(-522141317,2055401712,157421981,1300893826),I(285365525,341902344,-668720190,438379552),I(101304266,-252118529,118425092,1224753667),I(-1906556363,285542449,70468104,-2130419502),I(117833955,135737151,826956145,170001432),I(83890305,-25284865,-2139062176,-1054537856),I(71374222,557384275,6050320,-117899514),I(-277381122,1644690687,743466020,1107597272),I(-2042096255,1145113417,67466072,1896643697),I(1364398360,-2111004025,1615205442,-2080439040),I(-101654141,1237974521,1217008284,1730962625),I(-950159328,-1056114230,698702048,83911940),I(521865215,522132255,379595271,953901264),I(-376895870,-405695727,1354442139,83903800),I(-1338242946,1108367997,549856408,-1630704476),I(103039808,1174338815,607666075,81725820),I(1233654031,-1869793264,135318796,1308893569),I(553911331,273842716,-520157692,-6296215),I(99679487,1346504769,80072212,1383355905),I(-1006361567,137397028,1185186059,-2109271023),I(72422184,-209779196,119218167,-1874591485),I(693244521,-2012454269,1888835991,945833507),I(68161665,686842367,-261587732,-1475276448),I(1769739281,572093025,101783745,-100893441),I(2130574203,1490111022,319889473,1124271124),I(68289125,19427662,273686899,216376584),I(1143517314,818676770,-469826048,-42140439),I(167243775,277223457,540082952,-1912290352),I(-796835374,203590692,2020966539,1673668850),I(741443632,101978180,-402717183,117924341),I(184747271,1771605091,350684436,1376264519),I(1690453185,68211729,33685762,109052163),I(50529030,119562787,515669535,-2038167922),I(136331302,-2130671526,572278083,1078084655),I(253691648,524238619,-1339980926,-2079575808),I(153315162,1623291628,676372554,50726420),I(-1740501954,8487187,-528420858,1615261920),I(184698548,100717321,897397216,1108091015),I(276961184,-16314796,-118431504,-521092880),I(1350994314,-633338584,967852353,-2113636835),I(135283008,583382540,1594294304,253693191),I(1225982223,-736050304,1615270718,343809015),I(4261130,-63377401,50527480,1019301953),I(272990728,303120593,82053034,-1677132795),I(-4202532,1445065956,9552693,-2004610931),I(624444222,416026888,80279813,-1078248177),I(-2111666042,588309263,624775236,489816593),I(-2131163646,-268465536,473990783,-1207545596),I(637601856,213079850,-1724377889,-16383666),I(251855367,790601503,34634178,830887217),I(1343442714,1108390082,576015672,1829672),I(50589701,-1002257725,1629524035,1627326309),I(-50397444,32634944,1350648129,1241581096),I(418001962,811443460,337181624,545424650),I(477367312,-787431295,-855244700,50397472),I(69222917,83894148,-540146464,-2044494812),I(1082813960,65013248,1627522821,1317643),I(-1258815229,1124139817,16908564,50659841),I(104956096,16843525,67240021,520487552),I(-812654657,771327616,185340034,-1820260959),I(269773356,-1962667637,119473664,272178971),I(-1521470077,-527666160,81839644,520291329),I(325173510,-522189566,-1786515216,-348885792),I(31458843,545330237,-1473117636,-252641530),I(1077999868,837710032,2049133329,1285108162),I(1137194121,296780296,83929282,218432287),I(2096366606,185658497,686818825,1123873980),I(1393321088,-1166876920,839473734,1291322631),I(-218468658,-441415577,1084343116,-1934876459),I(112430832,117900537,1107278619,-1760819120),I(538988324,1460152584,-2049047471,-117037036),I(-1077116736,-2143158337,151012368,1107915330),I(1125348066,1754727228,34363843,50592518),I(-1650516729,135384607,1751388678,-1505537008));
    const I PAGE5[95] = I[95](I(403866633,-832556924,-268107693,-1069481727),I(286347874,-25362683,541246446,405272824),I(-517371885,302166292,1347880046,-1690025200),I(1685094476,50446341,-536605055,298831620),I(376381895,-536474568,16974594,33790085),I(84017409,-2065121088,86724880,-2109795136),I(231551252,-532644089,-1061095200,-2117991360),I(75798928,-2021120766,34223152,-1846477050),I(-1191607375,1375809784,1144013336,27279556),I(553715746,1976697624,-2045066046,1057423392),I(-2025898177,-2130444030,346714528,-389509838),I(137531762,568377606,100927504,-560591745),I(135044831,1108091010,383345936,-1423048440),I(101208250,583342114,-159447296,790560751),I(-1023016689,138088736,1715831842,1443895476),I(545357974,36346008,335716770,-2122053540),I(813631232,1895495768,-2130440144,1554522272),I(1082201910,46764712,1897956358,520552464),I(-33028,776309758,135332033,73978765),I(1285364289,1217975077,1420382877,270550314),I(16909320,-556531961,-1056964609,1191870592),I(406413377,88510980,-1860553591,-1791843000),I(-1454201526,541100628,33818640,136331297),I(-1073805568,-1,-2013528065,270573953),I(1117131876,204488897,178472588,1395811497),I(904515497,-2011869523,273843779,1200054920),I(403259879,16847400,1308909969,-750468847),I(520552464,-1,1107501055,37787809),I(1082377619,1309418560,879284900,1420528930),I(-1521838806,-2130507694,135274560,1058995975),I(-520093697,100909248,1546657924,-780073398),I(-2062392152,-1792392956,-2125554358,541098240),I(-2054683632,1161397152,2131100172,-268468488),I(69057983,1616152610,74603156,-1975107004),I(335874071,270582558,-632262293,-1874208479),I(4260360,-168722682,-1882206289,1418805773),I(-315849772,449792213,1334105112,352883082),I(1078725685,136334140,-2021718526,-941104153),I(-2128935993,72839952,-1038415548,281545217),I(226633480,-2109776368,100802592,-1614815233),I(253173567,-1742601204,-1784360824,1933774087),I(271801632,-2123549810,-1761121006,142639925),I(35166020,50530054,1847057667,-2147221242),I(77111792,287246528,2130975364,2029002848),I(557867104,-1557953242,103499295,-1310166785),I(-122103589,144869136,68218951,809643521),I(270603268,202912333,541198898,1027540480),I(25366335,375554305,1159778948,550068321),I(69239892,-2046525691,-1936916577,1100760068),I(1032194818,1645332978,547242138,1883178498),I(521080822,-1601764090,-2112077293,-2008833576),I(1683621462,85463307,2081951871,270012638),I(-667874172,-1097768400,5181828,-117698810),I(610075427,70108233,1094197712,-419035024),I(-1068368935,-1038696256,606330237,-2110213739),I(-502920160,-16382706,-569454641,-101187586),I(1109180546,554900537,69271820,34118038),I(296508770,208733457,-805009127,576276513),I(437799036,2132739329,16844671,1499280434),I(1629325977,136382604,505413382,-253701936),I(-1270718224,538084418,1108353089,394921232),I(538461752,101192203,-67201,-2000752641),I(-668196735,-526825456,346129932,-954902491),I(1650203825,-2067756024,-2127015292,591599892),I(-125893112,-842015759,-784202545,280054333),I(-2128731568,-2074916720,626249221,1107952322),I(8848420,1728265990,-473700381,1109955209),I(-1853674272,205686140,1481401154,-2134828935),I(-872479232,1061142495,-2029648113,-1248714736),I(606166065,-2007186302,1476609056,1288995144),I(-1035726586,306972704,50529544,67408643),I(513339395,877321436,1734102695,-806354170),I(-1962934292,-1503556334,986346297,-268238605),I(-808980329,-731340207,147763768,17305601),I(-31395837,328888838,18113358,-75436029),I(-417726469,-1718072700,52009043,-1881075728),I(1754434207,1320278225,-202374399,1258027907),I(-495765228,375180905,502919171,-1568014337),I(1194560560,898577315,1987567619,686234239),I(204063457,-1073663998,653263653,1250396135),I(-1280621338,-268238022,-101107215,1636180618),I(1492487453,2086793219,-1571720335,-723276743),I(1055916801,1375731632,888222100,1733915495),I(-484446205,340918239,1369678662,59201777),I(237039619,328797966,50356558,-520568592),I(-1489745184,-536666802,-469963540,-1491327716),I(418382640,-1969447778,-1025757758,1223688965),I(-1977876193,9080339,1893789699,-1034817296),I(37573076,-603721725,-963969061,985814137),I(-268221796,-40580,-1953721263,-879150681),I(-1729100934,1243356319,1403599266,82838279),I(-762935609,52006056,-209457149,-1198865469),I(-1368725912,166723846,520159489,1043394563),I(877279288,52252327,1060879328,-517399325),I(50431288,-2014902544,1756908167,61741793));
    const I PAGE6[95] = I[95](I(50533360,-954447357,1626342145,-1972342664),I(118195650,1987502083,622650238,53520156),I(-1061158416,13080896,-282791933,-1035301248),I(27433797,-238948349,-1470963231,1892093040),I(-62853117,328918028,52595822,2133868272),I(831803775,1707927198,217056061,-1966158129),I(-1797157438,-268231568,252579360,1632506777),I(-2131754240,-1698162440,5344787,-319823869),I(1194906621,1632511753,418382592,-1977869154),I(945563074,256700419,877268494,52252327),I(-261037840,-725462544,50478417,-606338064),I(2043054847,-1673870764,2096104258,1375731553),I(-1484026732,2060163385,-15667197,328906883),I(-2002449586,-1646403581,614702239,19965532),I(-217845757,923439923,1170791463,50966531),I(18287107,-1904414717,-1806565762,-1314674128),I(50391838,1060879328,-517399325,50431288),I(-2014902544,1756908167,61741793,-75238416),I(957631227,-831921549,-268233124,-57863),I(-1942969719,866338611,-536660593,452982391),I(316745959,50749774,1071128560,831803711),I(1707554034,653263677,1250396135,-1280621338),I(-268238022,-101107215,1636180618,1492487453),I(2086793219,-1571720335,-723276743,1055916801),I(1375731632,888222100,1733915495,1138749443),I(-1806614753,-777811576,-16376477,-1065320320),I(-521092928,168092226,809769009,1020586412),I(16907783,-505159455,1077969639,302260288),I(1981826053,-1962234387,539141057,-16382952),I(-255803264,472415193,-2077835134,-1603637216),I(68175676,84529924,117584977,16974335),I(2021167105,-1602190800,604508448,279585082),I(33823849,-589496570,-2,-1857322753),I(852516648,1344545489,1628177443,349878464),I(1775662794,1936580155,1295374165,68173975),I(147329089,-536871162,-2060,-1035729921),I(138447364,1091604993,1627456660,300091460),I(-644587372,-178815562,-1909011060,1259460835),I(1090785378,-66648828,-63948783,1090695224),I(337650016,789725212,169355296,100696327),I(1685078271,522139646,708854287,285483586),I(274901121,273704008,-1878478059,-1262243494),I(50727192,1551990976,-16316672,163111155),I(1643298913,566297013,67676498,50529282),I(67186177,-1597980418,284225696,1160025954),I(1147220802,33031174,63175329,1477587730),I(-2128405951,-528417018,962132160,813829132),I(139581740,1100546569,571551760,67209508),I(16843134,583597248,-1240066031,-1090121194),I(-2162946,-1025474057,1673666643,80937988),I(-1692892921,289546480,511738385,-802414463),I(272762064,738133252,-1083179025,-2013198453),I(1793020176,1020004530,1738173449,612530350),I(-954170191,304366345,941160452,1134082300),I(770540086,1679107364,1882783238,521091062),I(421708303,-802656094,353306768,1964638732),I(-1926695358,17043568,-1059060987,7487906),I(167707397,1480100063,33571953,67240193),I(-1663247345,1479632318,560292118,51515922),I(-268435697,2040358223,-784753453,38883096),I(-959508733,868022208,622388182,134348938),I(251857288,830351090,1965593681,50472130),I(-67903729,1505926279,1315497569,251864348),I(-830370401,-291070493,67192090,-201590001),I(1166218999,842404197,305271318,50467346),I(501219087,-566440215,-241525554,251865234),I(242640767,170267875,42716439,-1716451326),I(-2021191933,1450569607,1159099751,251854929),I(-784745991,1320404908,8998713,1903365891),I(491714928,1158916567,-15793135,-2093039873),I(1630627141,305226531,555815986,-15793407),I(517850107,491680239,621972421,252642050),I(169938444,4967875,-522187005,-361367840),I(85217748,-855896317,-1029956116,1328831528),I(251854929,1016896668,-248638751,251872538),I(1277102364,1277629578,-267451628,-173248400),I(-1835112616,-15793408,-147072865,343246136),I(85111622,-61692,1479638141,907097684),I(555955762,18948419,471600899,-361382372),I(85217748,-2038034685,-966555770,51663244),I(-1010580721,-707961625,289975646,16846594),I(643140353,943197955,-361398984,144869844),I(859770627,-1029961925,791960616,-2029059318),I(-506493049,452046362,251857477,386073347),I(170451854,1886392067,-1025379472,144856005),I(1719537411,-1029960074,791960616,1074725642),I(-1993228096,251865322,-426802034,-869951862),I(251865250,-505290271,-1938766068,251865255),I(1643924708,1319442513,251938072,1044283263),I(325404035,305541686,303174706,-825356541),I(-1193156914,683428464,251863690,554568719),I(1271776010,-938540288,1371994264,-1794517854),I(-15793400,169668044,-1760939865,51666536),I(471604239,-977084100,251863691,1594756622),I(1372908149,251856148,-1401917200,-1637394187));
    const I PAGE7[95] = I[95](I(251854994,1004052479,1971665143,313738772),I(-15793147,830242303,288773208,588657206),I(555828001,-133233919,-1969700973,328870082),I(50352422,-1650876657,-2070391933,155575947),I(865275651,-1000568845,681401925,51315466),I(1367933697,251872536,1963912958,1320122613),I(340359581,859770627,-1029961925,791960616),I(-2029059318,-506493049,452046362,251923013),I(-135005189,1699054358,372389393,303182354),I(251855378,-383918081,-824296242,-1829660004),I(-15793368,-485591321,-1739495916,10679108),I(1061129988,1484824351,842413652,338825782),I(52564498,-2021161073,1450515439,1159099751),I(50670161,968489231,-1278759727,-1991296690),I(1930363648,1324970097,329897757,251924805),I(1052704767,828720515,828580705,554971666),I(520290593,-586998977,955195008,-1859610699),I(-536804608,16974132,16918019,251986440),I(-1061134144,791972230,50529297,34351105),I(17433345,33624065,84018177,-522133497),I(-1315744830,16843825,-536608511,293506692),I(2127708449,62915634,85598979,2129424638),I(943488893,-667874109,127967506,474030403),I(-1169663887,149500425,-536608699,300970016),I(75420178,454821088,439493441,-2139039741),I(43286656,2132213253,-73921,-2105261187),I(1413689414,295945274,541868183,1332121737),I(1805181522,1548642435,-1057028853,-29040512),I(-487102467,153686276,1825715657,1234183195),I(-2002646717,1262502664,502727936,1057096479),I(337906878,604537447,-2117054199,-1817606075),I(67125520,1295612864,-2112808878,251846660),I(308023809,-2139031548,583057600,90428050),I(-134230273,235501535,839451935,-2008320955),I(573604368,308606220,-2036167485,1963540752),I(145361032,50794245,150077699,34638357),I(67272768,566460768,1879359787,-1845422020),I(84223258,236863039,570606210,-725342487),I(1142172741,83902984,-1191677697,1984871932),I(285804030,406917853,1649188385,282349832),I(-1709102814,286811194,-553316012,236920638),I(1686142979,138683338,-1969126358,545801008),I(419169540,-34818,1669873983,876755598),I(-2079649579,1753376648,-1964964496,-1014385544),I(-2134375424,958562496,-203163644,689975584),I(1629630849,86512145,-2139045825,570956936),I(1892032786,251985987,32499199,-1705227212),I(1082673442,205594770,-419102687,24340479),I(114817148,220488753,277246470,1754337415),I(615064116,505873664,154141455,282079518),I(84018212,477920511,521027134,615637519),I(206009028,1231275139,143591304,-1761179518),I(85348112,1893785631,971161840,1211669649),I(4766004,2134892292,-2141130259,593639808),I(571746117,824317010,102310298,-24833),I(56081407,271646977,320393352,1096168501),I(341002813,-599391547,1137143910,404917552),I(-569634675,117637185,-687799549,-2139094491),I(1996358914,1048361215,-1876857057,1631765538),I(1371807953,-2072566718,-1324814760,499847516),I(520421921,-1888747521,884597254,-1188947580),I(119574082,1553617161,67145762,50528575),I(310380431,314192194,-16441055,-469959559),I(-1060204547,1143248961,839404995,365236585),I(1918393889,151974409,-1844378428,2131100687),I(-33,16853885,1904281617,746833460),I(-1890543993,549917106,1232540032,-871357866),I(591529123,33669892,167837955,1625357317),I(-1128482568,-1000173535,302352787,230185100),I(88274129,829439167,16843523,-1904859645),I(-786110456,100800580,84574336,-2029056017),I(-2134851456,-323943295,555665683,11604676),I(-134676731,1073741823,-2011102463,1179320996),I(-1267134300,1119156850,1091806786,642851154),I(128140673,33563545,16908548,50429953),I(646891265,37748994,-165642491,1043341553),I(-1298308562,144969794,-1871559102,407525912),I(-611746043,-83689149,1434993369,279525594),I(-995077599,685547841,2131037285,611249700),I(1114111332,307377548,-2011066140,724084056),I(-2006752254,2131034641,-2100323438,1119551363),I(1531360136,-2044655518,623174416,-802393725),I(85543441,-303085441,1216310600,1450253378),I(1099448665,-1939599090,1242173971,13066758),I(-1224579323,586612609,290107828,472332354),I(1385474084,2131034306,136109321,1120919320),I(986362028,-2104422236,118669667,346230983),I(2116321029,-412736386,362037797,144976578),I(588318802,-1257488219,3245094,-611221755),I(-16580277,-1803009285,141367886,-1876343775),I(-2121202427,1110543393,75433217,201600620),I(-1524437505,1108395124,1686291092,1177827713),I(83895064,-1481174401,851345922,-634024894),I(554738744,139860680,86562023,-582385915),I(-808629763,1434993225,-1872275370,-2112830397));
    const I PAGE8[95] = I[95](I(441586568,-783609806,1728381720,-24070624),I(-1298832642,302911618,623449316,84029836),I(1088127335,-1270678533,38390448,-2104948934),I(-971860827,612304128,1612739174,-1941803009),I(1125159574,-2121248120,1175865388,84173608),I(1239126119,-1539129345,1114135091,-2121464312),I(1112651852,83927848,-454213505,1568497728),I(1446224994,303096848,147874706,50906715),I(-1221427451,-147840859,-796376394,-2008724922),I(-1037482976,704841529,83985445,-2065839745),I(-538984320,1118898242,545859851,1082814794),I(-1592205081,83890324,-1635900289,1962870532),I(1108710466,554214411,405346440,1634961434),I(83907204,-874802817,-71335039,1318357058),I(1091070746,749019278,-898465079,281424014),I(75433219,201600365,-1537020673,1108938388),I(-2143006072,1114124332,83895576,-1984228745),I(1110949760,953816716,543262786,1353305619),I(2131044678,1241374025,1112133581,1482053000),I(-1002205081,327713296,271718994,51958091),I(-165216507,-1086905100,-2008891226,554355348),I(545538960,-2037345118,307790211,12847298),I(-610697467,-82309040,-787987749,86460994),I(-831436255,693936321,83987489,1852712063),I(1744792612,1381336130,554468642,-1465578940),I(746605920,4337932,-1685029115,-8355639),I(866403007,205656794,-969664367,155664561),I(83989665,-303085313,1216310600,1897677408),I(-2008983210,1678839361,168956812,-949877174),I(-16382416,42448386,2026042886,1160540866),I(545393697,948241188,-1005813490,20341856),I(-586580219,-552073188,-1330887985,279198410),I(-1050443119,281478930,2131039395,612302372),I(1109780326,717362580,172037249,346317345),I(-2003394168,2114192944,1487976878,304198876),I(310915875,1144262945,50471186,38775662),I(-1538180935,1159502476,2114191498,-533676058),I(573780190,394339346,643965217,67183957),I(-1009827458,315345571,307761541,588325153),I(18948385,-546865660,217780044,1360204354),I(554833464,1647653394,1711481124,-1561867398),I(-1723194287,4867618,1021148676,-2138308076),I(404824370,1176576291,897451009,-1156868361),I(856887958,287846792,608375073,52568406),I(23664510,-1569360381,445261300,51663245),I(111574142,-1840882932,-1568047326,51548596),I(-2132814978,1536196544,710175272,715298501),I(-341017084,1644155241,-2043141839,304156981),I(340140833,50405938,-593940890,1285853652),I(21284492,1169974787,613068977,85254505),I(870350339,870015024,-1975577966,340899014),I(-578591229,-1773024530,622088840,1845690505),I(-79637394,-843937272,177775241,-1153794557),I(-1161873360,-1662434159,1943095714,50352457),I(-1058217602,-1830361376,877979940,1159057293),I(-1224376828,-1766128762,1646932754,605102354),I(34739474,-371753469,97911553,-1585597278),I(598881556,-1485013500,1188760582,2014450210),I(1377902867,17961493,-607093245,-1719811968),I(-1792400735,-1570101086,-1401027584,-3053077),I(941699425,554767750,1176707346,19018260),I(-281543165,-2013853914,-1657629984,-750476173),I(-1806544013,-1132592344,-1139009443,-383479236),I(2045354652,2114209956,1630682854,571683030),I(293089666,1432494354,2114191649,-1597977277),I(824298190,287397905,554832402,1736311809),I(-74494881,319963660,287717457,892412194),I(86066274,63927806,2016667398,1344341057),I(546054681,-1872623486,52446240,67116150),I(339533182,847285250,588783905,21373217),I(-134906364,-1761932522,858919698,287584648),I(1648636178,34742593,50924672,15800960),I(1042218503,524173119,-2113600785,912025808),I(849658114,134352131,-1743715642,-1021606708),I(414798720,587569670,100667440,-202252064),I(-1022852600,1351697881,118454220,1894834431),I(-33555360,625969405,205373840,1078002325),I(236722240,168837252,-658932994,-1667665758),I(9286494,338190433,-1472594426,1031764348),I(545391165,1359748059,-2105399251,135415868),I(-1927485893,1619316128,117474328,520488184),I(-1023213809,716255429,-2008677630,179855488),I(14729346,-253693945,-2113605136,716464448),I(-353312945,176470224,-261030137,-233232),I(-796787458,1309225289,-983495154,404230192),I(344163857,-645735408,-1743081483,-896590252),I(540041412,-16316404,2055174015,-65),I(551584772,-1251568359,1616994627,16911908),I(537412116,1192034838,74490144,959109823),I(51823982,39994642,1124604041,270540931),I(1056835076,71204735,-2113346298,976307224),I(1158216226,653614941,274761752,17043522),I(-1073478607,64094465,981500096,520289797),I(522133311,389300991,1149962901,1238041713),I(-1050586723,-526416625,68698640,834222272));
    const I PAGE9[95] = I[95](I(93475202,1895362815,-704667552,321208659),I(650551172,1091865201,949621021,1284577380),I(-33160696,775845380,1091508798,272762976),I(293819428,1175830982,1119964932,18452496),I(252702725,-1790845045,-282492128,358285581),I(-536593279,1114176664,1152670237,1761543794),I(-117911312,-2122281038,-704352141,-666495076),I(758145160,1133003816,69239080,-16383871),I(-48267270,249519935,1244755906,-981328832),I(347275524,34107845,385944129,226203412),I(151548417,-2143016861,9978884,1024785925),I(-2029775297,-1533263117,-2025444842,-2129574267),I(290070824,-2147275710,-536542207,568391856),I(1364250896,-1073456734,757924611,555253763),I(-1296023548,521003012,1944290078,86607139),I(-528449312,15239330,-253690875,-146862594),I(-453962365,-964156917,-1866069818,-954626201),I(84450373,125829608,923550775,2391330),I(-1104675067,-469762050,421689584,1639239761),I(143844744,1213537350,579887987,833065932),I(1096860738,84067208,252118010,1780358943),I(-1840769764,-2066332541,1100083320,-536608626),I(300998720,74101304,-117800720,1103303328),I(-2092359129,101052420,-1591410429,-1073413834),I(-2002453280,64242337,41959426,923721732),I(984752443,39010597,2084364293,547463712),I(21257246,58753026,33652738,25198593),I(67207171,62976004,1916891266,84587201),I(2134311920,302794233,-2006828988,-787444958),I(-1073544921,1320870080,25227269,-2006827245),I(-1337437151,1060570120,18285116,-2061265774),I(909964073,1646231557,67118273,-521092896),I(1129624097,31458565,360777479,83961569),I(1740668931,-283179408,284747263,345425222),I(-397802473,144852290,1114429508,8785955),I(31655685,-2078263295,1057423498,-252649231),I(1090842864,-1259808256,-410876388,67676240),I(590010513,100929600,-1300283897,-1895276351),I(-448658143,139559447,-151052537,-2079260677),I(-1067432877,-1038676856,1007734978,675512992),I(68952274,545359235,50593808,-2008546831),I(-1069611502,-1059028768,606192320,-466087704),I(100928210,51186975,1447756035,191906200),I(100671586,-487591137,302387424,1144053792),I(-2010255294,1092298992,117769232,1912668417),I(-1073544176,30582496,-16838906,374405340),I(142005057,-1204737840,-998043565,68240936),I(17236993,19464449,-118472954,282622072),I(-2128015096,4419746,-2067718775,-2046521210),I(-1090058752,-775184129,1209046488,-1720700859),I(101189648,-241,274910815,-883870946),I(1231358066,211984140,1208570129,17304592),I(37748994,-1061150970,-993992480,-1518202285),I(276433693,118300421,-2113863421,495592584),I(520486953,-118440973,1961937928,18913291),I(1355431426,136364593,16842817,-1073479423),I(76775552,-14729248,841336081,426345044),I(520356504,1018706160,1379439112,1763841078),I(30147377,-1309638655,-16447148,1056898812),I(-271000609,-1969188510,1099188296,608442948),I(1146753043,2021836076,1579223588,336339763),I(67834114,-2096954881,67618279,1367503365),I(617563284,572660805,252514052,828446979),I(944996920,-1065291771,1552269504,84265330),I(117900272,635481607,162665316,-524239100),I(1088479328,718431494,287519763,-197196525),I(-1627652101,566879234,-1872095098,-158791036),I(-178497895,-2112543675,520421673,2138734447),I(557189617,1690712964,848857116,-1521999448),I(74847429,-530571515,-2017398544,-1790437091),I(-1976290233,532612353,118427167,-756752381),I(1268041765,973747736,-1035958142,-16449152),I(2029582576,1044282492,237349218,-1237024430),I(-2010374076,152081096,311304478,148327554),I(-126746875,511458544,608320574,1667339810),I(1388586136,-2068368314,-1466873816,145758358),I(67232005,207802126,761579650,-255917008),I(-807651208,555942150,-1820125679,1018303066),I(84222292,-252644880,371475184,474063684),I(58868792,-524226556,1915937008,1484269346),I(-1065288700,522126274,1639066914,1161967281),I(1042220363,322375455,-1004289758,1462519666),I(84036356,-16448478,813201528,2088533048),I(-1910454046,1355342364,340004956,-1366784970),I(324874769,-524222715,-1057951552,-1874759174),I(185696840,1632178745,1122275437,84182312),I(521077759,2138054430,-2119651585,-2006550074),I(-752843129,814104868,-2099167737,1427451944),I(821036036,318766692,1767977283,840331794),I(25166808,-1057028860,-259989312,-1568675600),I(1084376085,575021410,615522857,813895818),I(2131230468,1476362109,-1029824753,610054697),I(-1305780633,-2041302410,286937925,-1124833132),I(-251722494,569964736,1679588477,1484957378),I(-449705682,-1324809710,-760995104,73548838));
    const I PAGE10[95] = I[95](I(118390047,-1994259482,1160147491,101855843),I(503635972,840439070,-16448980,-2132746016),I(2096689248,-1519238428,638347832,746670994),I(1097024663,1073677568,119487807,-887086847),I(852031556,235998607,-1004780947,142815682),I(-2147221439,-33180480,-1065320320,-2101483328),I(751350020,-2112742334,-16448231,252387103),I(2080311043,-1908176606,558122866,826432132),I(1112245395,193247540,84197602,-253706049),I(252762360,-989492894,-1741928590,-2078136188),I(83921504,16974615,555528194,417334792),I(-1861992900,68192680,117454015,113151168),I(441483396,100794890,252643296,1847337348),I(338127908,-1061157888,122847680,-12904208),I(1099008505,1376289600,-1876508092,-1607727024),I(12068995,1057422343,2122284862,-1818197244),I(-1929109486,680911045,211046924,1227915365),I(-2139060470,1775300768,2027947782,84080888),I(98095138,1681949104,117447096,-808516880),I(1270940835,135278608,903905482,218381338),I(16891908,1625294722,1107718256,202445345),I(216007941,-1471750644,1091151396,29361664),I(139053063,-124731386,93601926,-267976639),I(-16777700,1344340482,100951305,-410402751),I(-913891646,72896994,-1073605482,118358273),I(-126844688,1107427708,319092768,323043585),I(-66715551,252642310,1359218439,873574168),I(1695820751,100933672,-2033811232,1695031812),I(-536464352,-972619007,5559353,504684549),I(-1383587298,23142489,-1820147708,109306241),I(117900000,186273858,-536543206,566280320),I(100668248,-1088484112,138527871,120858257),I(1887700005,1154630259,83625475,1061109271),I(674398525,-1923814590,713337008,612389436),I(-1841294973,-536477644,-2097357592,314704928),I(494996804,100795265,-142146832,81805795),I(-2130119423,1083648082,1073812132,-536477439),I(-1049038784,-1606344254,-536541772,1104055814),I(1652698012,-1073403869,75627656,84476537),I(-100983584,2051711009,1209074105,-2147321776),I(-268041727,1014794368,235151425,-1253964591),I(100402841,252643079,-1876934399,-584747646),I(1627718823,-536608252,293757760,100765202),I(84083136,-16449474,-522133280,-1059004192),I(-1865340510,1195133560,-1860885722,84116106),I(-279553,51460082,-1987038717,564268036),I(-1542398951,1078338202,-1944896441,630318216),I(-1199635200,-119997192,-1587380004,-2078701519),I(961329484,-2044655506,302588432,-64252),I(-285212721,604467059,1753490312,-1641870295),I(822510401,93176132,-1568831279,845161488),I(1143132577,67118632,117770015,1646002947),I(690234754,-1061667067,-2134851392,371295425),I(378168505,322897152,117901087,1426596353),I(162799684,-2107702053,100729344,-1061158137),I(68850096,-1065320198,620937920,-2079226958),I(520175365,487001871,75244993,2016178793),I(-2002637948,-1325072350,-2139062048,104924675),I(253558533,252383007,373679887,1292931313),I(470561069,447252815,-1526157287,83976386),I(-1616965889,262119199,-251050690,1417814880),I(-652146438,1303265582,-1620471710,548446744),I(84024090,488586367,16977677,-590278420),I(582099298,633999682,83907649,-253341889),I(-1570705168,688267416,119900200,1804645513),I(520425543,-50531138,1738057436,342626376),I(-2112234223,285783108,83921035,253697823),I(-1068943233,1301532708,541780128,102930633),I(-2132802518,1125310592,1895761161,-1065218),I(1879510927,282636552,-1763276252,622912040),I(764617614,39554593,299111045,-16512922),I(-33587201,-1868506145,-1204137051,-465956226),I(2087078177,390439749,1914973402,18113580),I(-143196411,259122331,906497807,194151141),I(1762963657,304187490,1201857050,-1061004642),I(100859940,22134912,25232899,1057292722),I(-2134670464,-2006810496,1703478288,-12647148),I(2113927167,-1324823295,-1786631032,-1441984958),I(-2107034100,-728721333,1896358920,-2143353592),I(-2088648320,839410368,-2008976955,-67173116),I(-131073,191920381,554570253,-1700425626),I(-501953647,339964306,1108905050,545798404),I(1142997057,10003875,252706565,301952783),I(-1199474654,1427133680,325407285,-998681533),I(285492528,2377858,1044315909,522128926),I(-1331558898,-1885027294,273369224,146289732),I(76132505,100945991,580051168,243205157),I(135188196,616762390,1411651489,309478529),I(403112705,77791489,807468293,-17236868),I(1359487486,304225432,-2078260044,680825096),I(-758542032,-1056766125,-1761541760,-8452864),I(-536870913,876789984,-500904873,851714224),I(-1977232732,852108368,-1717398440,-1792763295),I(2131035934,2147450847,1128218399,1753400712),I(1360479364,890552611,-1584717116,77174307));
    const I PAGE11[95] = I[95](I(575222581,74984583,151388418,-118424058),I(-126291720,144868088,-852085566,1913105793),I(1076954696,1599357415,-1568397185,1056900872),I(-1044017569,-2067734336,270739209,-1521451004),I(405360704,-2071821822,1914972288,1078628097),I(520029952,2134875894,52379455,135335945),I(134349864,221974817,-1808530008,370763794),I(539165830,-2006309845,1655744580,-2021192579),I(117465154,-1048115585,-2134851391,1276183169),I(100946962,-1876335551,117575688,-406617601),I(65529855,575013377,343422992,-241040632),I(17094153,807915159,-1581028856,540041473),I(16946448,-249,-1,1099824312),I(685830304,1695431948,474036928,557942705),I(1142036592,-741912801,-507282191,236730480),I(33818767,337133697,545392006,-2078552040),I(2113865472,-131,16846843,816930881),I(-1994784252,407937190,-1039943920,1961964352),I(-1232167100,-1014565591,-1338543903,-2079846368),I(139765889,-320927974,652274904,-2097020978),I(135839778,1614873860,101713984,1614840322),I(-2079453136,342083270,118837252,-9968641),I(51318783,8520961,135270593,840994949),I(-1288301464,1116831956,-2113403725,221839552),I(-972947182,-16318431,-29431,-925040906),I(-801062655,100928560,-1201618416,-842321400),I(276846001,545326112,337133602,-1873869306),I(73825289,-16318078,931102713,-997255409),I(-729562878,-2079706080,1164347648,-796645718),I(279589221,1703150088,-1674299359,325124866),I(285478976,-2121466105,-67176196,-1065158657),I(134750272,-2117892856,90304752,-771669759),I(67385656,2070177602,42278956,-2145357340),I(-1568406506,-16318159,522128135,119475999),I(-1329410164,-1237048288,-657202940,1108411928),I(1249911010,1690863048,881330277,527959812),I(77578015,1214317061,-954329052,-1239672730),I(33686020,270465,521076230,-1690363105),I(274826259,117749783,823144086,545472808),I(1834225734,-2113403024,-117504256,-270533984),I(27260927,-924753144,-2113532660,1210983763),I(583041444,179054720,-1860041980,-1794370173),I(-89929902,-1864076252,143159424,-218167332),I(74247661,33751811,687146049,590088196),I(-1542970801,-2143188706,34607136,123568263),I(1661042439,-117665696,-2139061520,202135584),I(1224835330,-1392287277,1615145038,-16316360),I(-8585992,-1597965825,553666181,1416369168),I(-2005868412,25297596,-338252976,1656816829),I(1922349394,1614840067,17569856,-1057093887),I(-268435473,-2096995855,137388225,346635558),I(1411667210,367810486,453384267,274776323),I(-1056873420,403191591,-989919728,1023278792),I(118427453,822349841,1008967940,-1962400715),I(1527586845,829458806,1113097602,100815924),I(50529039,727833089,100671961,-117933828),I(1176303736,337077892,68191609,226538137),I(297950374,100697612,-2042683649,-524230432),I(588597952,-1927711548,-1874524032,751469177),I(93741649,-536935167,857186303,1645952319),I(285359384,-2077999966,1964786190,207950810),I(-1438799302,204882954,117477521,-1048116257),I(-2139078432,1900135108,151259168,1078059457),I(2131034116,399884736,-2130635489,138547599),I(1457594662,288891400,-150601278,-1061425153),I(-2055406400,1594431648,748056596,104084362),I(-796390335,269503492,303575297,-16382750),I(-1019986884,-2130213949,88617924,574833835),I(1349535252,1367384206,1627527568,-318831104),I(661087950,-872418653,555164740,477271065),I(17318729,277353538,69223692,236749507),I(285881457,1912538914,255852531,-2080308473),I(538476672,-2088677352,541631073,1119912466),I(137125986,285757704,-2110519128,-855767551),I(-118296577,277243134,477135136,1183121474),I(-934538031,-2042559208,1655984258,847317216),I(2113824,-8782074,218565439,-259866421),I(138660878,-2076893043,558631510,1434471972),I(84980358,286000147,1191118338,-16992640),I(1106508799,-2138824672,-1537140444,-987897142),I(1619421506,-1999404472,291304397,-494140039),I(5555204,117702406,-1886449905,-2100690161),I(1683686936,1227965894,277365792,341870656),I(55587083,-1693386748,1904263355,-1054260350),I(100737313,-1895364866,280956831,-392388542),I(543327655,135588958,-692478797,-1874193360),I(-1191246332,-1755317700,165658615,293735618),I(1547797820,-679898484,1126830192,1695727880),I(1713975562,-501147447,272909332,-16383678),I(112656380,117506820,760521285,-1333524463),I(136564876,1225531656,-1828253664,561907208),I(-188964816,339804704,1209016451,344130617),I(-16445436,1870560376,-257891889,641819841),I(1921271521,-950988456,1645806752,689971338),I(6594697,-528417274,-117900036,280101521));
    const I PAGE12[95] = I[95](I(94659075,1719739430,-1578089951,85499991),I(100729922,-588650497,119488127,69354759),I(33844366,-254796396,-1925085928,923550942),I(4331541,484589873,83927750,16843015),I(50599059,54280320,85263105,-1191649025),I(2029582584,-250231304,572793308,-2056150463),I(-1190881188,-460250698,18222352,487530245),I(1225721631,291246349,-1910134494,19285770),I(-2134899963,50597476,555221851,17039682),I(69079928,1925214211,16974360,16974849),I(16852739,939655440,713064576,-2195707),I(-2016425985,548454659,283805848,810064146),I(1381273865,-1700289466,277425424,2130968706),I(117506817,-788397305,631414404,50659681),I(188028984,16973889,520495619,1014791228),I(91473932,1260606981,-2129588942,136414840),I(33620226,-805371130,25148367,1652973297),I(83953168,-1568620541,-956103149,135377665),I(50594308,43581955,-2138307835,83973250),I(-1224539389,252117257,-521080800,-1319091324),I(-287492000,117514817,50528527,-2118024191),I(50342218,86115585,-1542972413,16974106),I(520422401,1010711612,1355658756,-324871907),I(1091656929,-2147286272,50663040,-1871814405),I(34151169,-2134899964,50594424,339476803),I(16974596,16974381,16974852,251921410),I(821082352,-1181604287,51544484,50528519),I(16914605,16908802,-2147284688,-536664896),I(1380040832,250611001,-2109784306,-2142030200),I(1317051922,50367516,14818432,101113860),I(1643594245,344031235,1040773125,-2076016769),I(73958451,1368012706,84027527,808980704),I(73450532,503635971,1152733722,34111490),I(-2139037692,83984768,-1358493712,2005435127),I(270960527,-1323758031,29361180,-1073442303),I(-1306337056,801113171,1377968767,56317269),I(1782628544,432014081,286806557,739016707),I(17285123,-2147349862,-1073544576,340408611),I(343933450,180355850,33643522,109084864),I(117628931,684165539,33652738,170950658),I(707821571,1881174019,52140384,235731973),I(507395134,315852866,2025071349,88285316),I(83941521,-1061125988,625271424,33293327),I(117769989,670417159,600016162,-524222972),I(141080688,798114324,1633825353,-33283790),I(16843009,-1830232063,-229293380,-520157816),I(-2141138704,-1548689216,220226014,-1903032083),I(1729899594,-1044445952,318924547,406127361),I(1091592731,541201424,1073415428,529467152),I(272870095,-2079292751,-1060414532,1450222294),I(302531339,352256772,-1581020282,-718270367),I(664355988,17996357,17039108,-530563065),I(608428530,371012129,1125217298,133170444),I(1140918023,1687591560,469959014,1628183556),I(-133955306,1086357632,289518112,16906244),I(-764386527,-1055059418,1895564548,-386336648),I(1385186544,-1193765797,1142442608,445519132),I(-2130770942,1623212224,585162880,1126253331),I(84235206,1444643839,50791903,1661775619),I(-2076112698,1091110432,-1600466672,-83556762),I(504112495,1114021566,277246476,1454475330),I(294818912,140737746,-16580061,-1910897652),I(1630651203,1531257545,-1567332204,117375760),I(-914290941,1935720512,-728611564,-133947003),I(-1886417659,311894659,890337452,84087620),I(521080560,-1307819491,-1509532650,85003972),I(-59219716,1658648828,1217991048,137463362),I(546358345,143335878,150930689,-850588660),I(-1480414138,1237747216,1120999490,1619576457),I(-16422846,-1061109632,118161792,-1944871868),I(-1584553459,-16449248,-9437321,-117901058),I(473992583,-762821620,82394824,-2112136574),I(679756560,-1606129999,-675535453,4464900),I(33652484,117899779,-1323158521,290596369),I(100986883,1139459855,50762023,252052720),I(658762271,-16514415,-2134843168,-1065320384),I(1106648120,91365926,1065320447,252118787),I(-952512506,-1385600488,1108427477,839533064),I(135335011,50340873,-1864351504,1175914960),I(956040449,2021424252,1351631996,462163163),I(-2028845545,1216521360,-536541076,-2109685568),I(83904924,-32,138547332,2078209825),I(558153199,88182916,117900256,-2078679932),I(-1058012128,578822336,-536604267,554503943),I(908237074,1885404165,-252649232,315852866),I(600679157,-1323155256,1491075585,363726960),I(521793539,577901080,50633949,-1067425544),I(474644608,133694341,50529026,363934890),I(-1327432700,438860024,840122930,1669419873),I(-603843805,-536805119,56207008,-2138042114),I(820035776,1657345675,-1065417916,-1861024895),I(322076800,20488485,-2146894590,-288866176),I(-1432380700,-16580234,-1593588854,140079585),I(-1993522031,622011848,-687668947,536936705),I(853733616,33733719,436405344,201604099));
    const I PAGE13[95] = I[95](I(358682632,1086386179,-1530093344,30409604),I(151662593,-2076116989,-1703907204,1500615956),I(-2130771199,1625309376,1415585888,877948202),I(-1052835071,646876615,622350630,1395468443),I(-217906920,-1619000573,-1537614653,1360321064),I(-16579886,-947420156,1899094979,-1725623131),I(612972068,50481449,33751807,543473921),I(1757907696,76620626,-1013987344,287454401),I(-2127293934,-536672475,-486335222,-66881260),I(384624704,1481704024,-2001296490,83821313),I(1611531782,1388684390,885802262,69356105),I(-524254993,84346560,575088964,34956065),I(1397210883,-1666154356,1768199952,-1859832751),I(24576770,33751299,1235394819,132121089),I(1861092103,117956610,24047123,-1594818812),I(-2134884128,554811520,844390776,-50056158),I(117506400,403113730,605176705,-268229325),I(1884352576,425306770,1043920899,1362896964),I(-1031191230,549454408,-2147285472,1610752259),I(43950240,-619837760,-923794430,1653653752),I(-1800986095,-2131229374,-790585152,-2105424862),I(67912000,402925823,-892614783,571547907),I(1787957746,1108492850,-1661074173,1059012510),I(276957246,-1551050207,273712156,-966607546),I(-1601682928,520489032,1061043999,216154686),I(1194115522,672670738,1024494634,-2112871985),I(-2147352544,-268107136,2147483517,-967734238),I(-969832934,1108377870,1108412485,83894792),I(-800,1143015490,-139106008,831418786),I(-66773818,-235872064,-2004711063,1212269875),I(155476244,4237412,-524222715,54747617),I(-1643839229,-291273358,143295372,84412514),I(252641583,-1736081401,-2122524143,67113488),I(-2046031297,562201478,-1844305599,67184673),I(1061059711,553852703,725836660,866431364),I(836925537,19016466,83984512,1124073408),I(554189328,-209988053,-1058011971,576831968),I(799551441,-125893372,-10420996,-859439105),I(-804715109,1531986410,69273731,-142065119),I(1039104990,1246925989,125764905,-458777),I(662175743,1678814636,1522672004,-1387714507),I(-695959024,-1108378674,1246927541,85239081),I(930445311,-242,285762160,136393284),I(1125140068,1896366596,-554203006,-1522667637),I(-1450286444,2131034866,504173596,-1560281089),I(822354824,1145116166,-217562576,-1108378658),I(1246925992,2131035433,957391072,1124073471),I(273031444,1210206286,-136560112,837778398),I(1246925989,24184065,1141837583,-1948376824),I(2435401,-2071928830,67263754,1511047421),I(521084443,841228577,648818171,306259890),I(1598603013,1996421111,570958081,-1503328126),I(1412451345,719390520,-2076990110,84165136),I(-16975841,100994140,-1275572701,1193337414),I(-2074692350,-20970224,1108361983,-701822712),I(84276091,-2088730384,-2129567101,1896100846),I(-64,572662338,-222,-1431655681),I(58656170,-17608384,-2008875009,-1055651294),I(545530400,-554199007,-1522684037,692736660),I(769425157,-49297,546316799,761344580),I(-1299151338,827752712,1445010498,-139071621),I(692736660,2130968741,1010575480,855638015),I(407258900,1679959443,-56796,-1431633921),I(2131012266,-235900720,1107296252,-1368985321),I(1109636402,-134042,-1431654401,-16446806),I(2109693843,-1056964609,-1969092223,840182601),I(-2008934880,1108476594,2038972944,-419971601),I(-1524020651,85019152,-64015,272891903),I(-2078209982,-1108378660,277095159,415565890),I(36801635,2082012933,-41378,-1989083137),I(1662010146,-1518202579,-2078074751,2078204977),I(555204079,675418244,-1939662650,-1325464303),I(-9178639,570425343,1250037952,-903761722),I(1125664008,-595316344,-138547333,1108378658),I(1662567688,84029836,202313727,-244),I(553968639,-1794631612,-2076080058,-1108381168),I(277602039,337709122,-969831325,-117504760),I(-990984,1191182335,411177220,1111885929),I(1108380785,-555474420,398323579,1108378657),I(1662567976,-16445044,16843266,1061109567),I(140617796,2078032929,554200687,831277188),I(-200997434,2088253568,303071546,415448167),I(57280165,-1595801851,-50463494,339805400),I(605061653,216142600,1361316453,1120167456),I(-1870392358,58459136,50530051,-219620574),I(-66780597,2016968832,270645884,1737286210),I(1087677208,-16448403,-268817287,-1031246386),I(68292705,545793033,-1786546044,-1033828262),I(562869388,50464802,16908720,-1207762867),I(1484816512,33596586,520159664,-16439338),I(-523181856,-16843536,-871200606,727304472),I(-1939666878,-865008079,1393092409,84291980),I(2138253311,-41089,285763839,-1667147640),I(-703460749,140856154,-970947551,831283992),I(969831324,-1939662617,67159601,-473923336));
    const I PAGE14[95] = I[95](I(891479975,888030501,21056708,136379909),I(59183875,823140868,71970967,-133889501),I(-67177099,1107829103,103905410,-665712046),I(994870152,-2072704991,2115962112,237960958),I(1214300450,450280722,546108064,-2112758127),I(-2139094776,148374529,602926344,1060319506),I(34244708,-2143240057,84781827,536870911),I(1010313279,415179550,84446307,-2094987197),I(285483908,-2007955230,554525216,-486260478),I(-1065352953,321118656,-16514543,47218816),I(-1076981938,388112698,-455818478,324198958),I(-16447710,1041502467,50806591,-2045734865),I(1904755248,696322274,1351648293,520487044),I(-118162184,216154864,-886017918,101256305),I(1024494730,34095247,-1334779901,1220749912),I(150930181,-1065349100,-1971272767,588076578),I(-2130836473,454072204,840173597,403915075),I(20328801,51318531,882651416,33589894),I(109084768,180363266,25182209,815855620),I(313079928,358814228,50467864,1894826143),I(-1409219839,609496376,100737794,1057184384),I(-997978614,850592706,77773354,1989992195),I(673649950,698558992,-1675290414,-2147415916),I(-2147352192,117639713,302778396,520290899),I(-2001172990,681894200,520299171,453385589),I(1453629968,57190043,320740383,-1257078773),I(19157324,1625297667,145140745,67919874),I(-2131754199,-1430076800,-50125596,390074496),I(1225460497,953256230,822018821,234968336),I(151061764,-1731491677,940507912,-1409134948),I(72567096,1077993474,134321667,503447936),I(1884295425,520337766,34028668,1227148081),I(52996233,841758735,1706369564,520291402),I(1905811632,682969857,-1895558502,1949802182),I(562106912,556933921,16913186,50397441),I(-1103357937,683838646,40440586,549588739),I(-1559092880,251789864,235536897,251864667),I(-1866405748,-883878175,27853312,-1725943807),I(-2132409598,936120448,1548262481,-1560345848),I(72441952,1377048600,327764246,402784561),I(50725121,-2139062034,1362578448,140264674),I(943357699,2055972653,684173890,1229274193),I(13378890,16904194,40239361,51036176),I(-1330585441,1543639056,76172500,822284034),I(-1448517600,1614868483,-714939678,50361432),I(268968173,-1845359742,50418068,1597047800),I(-1559033989,1163463784,251855945,23267086),I(-1859242852,144179968,9797640,-1059028221),I(29641217,126091012,473832975,1361321492),I(941700644,846299971,1126306850,34071299),I(-1402945344,52596388,1351631039,399067200),I(1380230281,990086484,337119755,682029332),I(251854993,210017528,1519260828,-1606482650),I(-252120864,839402096,541161798,790253863),I(83902728,-1014775169,-993597981,-1809603455),I(1360290827,1631785698,1124820070,58656008),I(118425350,608372486,769216769,970475012),I(251988098,-2134851392,574368161,2131690753),I(-1321238657,1886092254,1365715210,1472082316),I(142876936,58720514,-1637628,580194853),I(71442978,-259947137,1752759544,1109541149),I(1651480347,-764981526,1057293346,50725635),I(-1937440509,1193968904,-2141191672,-452654464),I(100860161,822362637,67611144,201599097),I(-2094987252,50604342,87720064,-249),I(-1801113128,398324082,277118051,86050882),I(16892679,78710868,-1426128638,-2030166),I(1115486320,277094664,1387333698,-1475304933),I(-64000,-59197192,-2113397508,-1952839648),I(80954120,-937938811,289542240,674584396),I(-969873260,84022448,-16777217,336526335),I(-2078210500,-420265456,-1932627044,849946954),I(1454747179,554190354,214245764,83903553),I(50462495,138805507,1360036897,67375761),I(-1065351175,586215520,1930580514,90491941),I(-960329537,25281155,-2111798206,1225271584),I(2232772,252673797,826215695,1132740912),I(-1323998898,1111001924,432284168,1057292354),I(2122273856,-2008926594,1830405667,-2087148743),I(-1904852957,84427024,-16777465,-1801045238),I(-138534062,277122146,83953730,50530055),I(-2001237362,-16711168,16951978,44739327),I(-1431634175,-1426128638,-16710998,-16405846),I(-252645121,-1616970512,203491394,1272865106),I(-1539223288,1109525036,2022449416,-1873738329),I(-553320141,2139062271,1241973566,563127593),I(1803280119,-1558116288,-1238266928,1143016530),I(30172040,620691715,17011273,-1840700161),I(620691715,17011273,-1840700161,608108803),I(2131034441,1043758973,-2115592641,272769540),I(69437505,47523929,634548487,-2129600814),I(84181136,-393212675,817429756,1142032417),I(1132741256,-1437581212,1108464149,18350848),I(2131039233,1052147709,-2115592641,142746116),I(-2072967134,1418267424,1237593099,1132152983));
    const I PAGE15[95] = I[95](I(302137860,1757347588,850917301,1125326362),I(291992084,-1368874104,580237091,-1472122078),I(51315714,-2080308733,654647825,-2140079912),I(673257833,545531045,520553728,553780767),I(211094643,-687603579,-2139030274,-1145978816),I(572664763,69275922,100401151,151585282),I(-1145455847,572678843,556274226,1057296673),I(-253709497,90956016,1678787617,-1550563180),I(-2077846303,1132397568,-893238397,-1861088244),I(338789905,835355442,118360835,152382465),I(-286321915,122850320,-2078209115,-50001904),I(-1065320445,1287700672,1677865348,83954089),I(386342911,-1,822649359,406982858),I(1662011425,953307788,-1593429626,-1186295181),I(-2078057770,84968480,-1038049025,59237351),I(285491458,-2004784828,1344328896,306582082),I(2145844996,-1692964889,-1574823912,304255302),I(-1374605765,558076949,578243234,808484613),I(186588949,554705667,-1874769786,-2112257472),I(50475322,-524281825,-1500935984,50633258),I(21078335,-888770399,-1551224660,19858176),I(101123843,-1990905190,1610744576,805700401),I(33583392,33783809,-1065319361,-1526413184),I(520227255,33620737,17458689,33652864),I(1493500864,235419650,50947596,53592065),I(477919424,67257795,-126326657,72244412),I(1184109443,1016205737,403782740,-1023671278),I(386205574,1114841628,1395143462,201535842),I(51118337,-522174224,823350472,-1069743318),I(54772230,321208914,203358981,134679823),I(-500906335,1075708708,-1977917062,344609186),I(25166081,100729091,-669975549,-1010155280),I(-1250867500,70928916,18903292,-2130312447),I(672420433,589528835,537992240,709155680),I(55388307,749471800,21676705,50397448),I(-1331485825,1612714396,-917355301,10113316),I(1712774915,168159218,1355450894,-1824180655),I(33695924,16843527,1277363126,1149927488),I(17826562,49086986,-1061126016,60384640),I(33751543,34080007,1243915633,1914635008),I(1620107424,591734345,1132397333,-536673533),I(709493774,624087725,17106691,33755393),I(17006593,253237265,-2147385596,1623244928),I(672473696,67183889,118296415,872942338),I(841057635,50401813,-2143231937,1224929840),I(615139492,1449492227,-725358905,706234908),I(1936299093,581117412,403717891,101518098),I(-1703308533,-2147417562,252118274,1233454095),I(35340839,1827995397,-553846654,-1669261220),I(740327970,-1580580332,1323458017,287233104),I(4461278,-2139049981,83932032,235806463),I(1107295639,1376543487,71571718,1729168482),I(1088565908,-1928904240,554189321,-133951356),I(16843009,43954689,1357906692,86127013),I(-120022017,2146402302,547111367,-1941761268),I(1260455473,-1672854600,-1461511028,-223321027),I(142870670,83919906,50792447,1618968418),I(-1573329025,-2004739966,-1289139662,874317888),I(-2078206932,67125776,-1830805312,1082131026),I(142606594,214107137,-1155070708,625549858),I(545324804,-789516112,556986416,840048914),I(573042309,150865186,2139039784,71581536),I(1697204753,-2086600572,-2079059928,34095632),I(33718273,1526992131,1545355011,2063265806),I(-1994046387,-1269610074,1879245424,1384169664),I(243205186,-955971825,554860738,914503189),I(841032273,24117762,36045057,48691201),I(-2139066110,79331456,-254108289,276610300),I(873734449,1377247570,-2061409194,51471171),I(50822915,1345323265,1195797344,-2147343791),I(-2147340576,-2147351028,-2130574720,43648778),I(813725443,404234256,38060689,402947843),I(671621136,680807456,-1057225724,955314368),I(297738772,592536550,1879376403,-2055176064),I(66585878,117901059,1495778370,319045912),I(418907392,1010596920,-1940278142,1367615078),I(2766984,-1065305085,696287360,-33226073),I(-1010367741,1124073462,284001724,81182050),I(1621738769,472127618,-468696011,-524351976),I(-235867920,1681981747,471008520,238031558),I(1380650280,136331788,1090454273,942158048),I(-1343828852,-1562163916,295983684,203226884),I(-2134408178,841072833,589378578,1158834481),I(-2081422076,604489607,-1857525880,-2072967959),I(1828455680,1747939183,554451599,755645378),I(739789186,302412596,1116235,-2122253307),I(252677003,-1003315131,1896424977,889859210),I(-1151140091,-912838657,-2051969800,1169179265),I(323490460,-934512318,285492010,-1108539260),I(18941968,67174720,117637692,441266690),I(549454593,67205728,-1139008264,-232587560),I(841186967,564602152,132121635,1914834695),I(70404183,1343756528,645210740,-268136175),I(-2139062144,-133880861,117638915,414990855),I(482675500,-134021067,1014018176,1176672796));
    const I PAGE16[95] = I[95](I(50435682,-2143239968,-536608093,822280961),I(-268237948,740047888,-1137665967,1626866432),I(-1065320256,59024026,-1750924552,-1252893829),I(-1985240527,1057174613,-1470566272,592511240),I(36983133,405295358,-422802252,-1682248854),I(-16577626,51318284,-1058979390,-1976223563),I(-397719273,-2131754238,176211651,50997429),I(-1552125700,1252104495,-1001181022,-2062382552),I(-2139030013,117555648,1161325063,67161756),I(1642800111,339757184,840462706,303113122),I(51905057,-2147342079,-268237264,-19131898),I(-515521462,-1073582811,199823110,202694658),I(53140044,-2139045664,-536673183,-1559886077),I(-66778476,-20434896,144834302,-485981149),I(-2112712308,-819390190,129803643,16900100),I(34325249,92409021,1501577218,-16448919),I(1607057536,51322655,-1742623583,280273491),I(349717186,1230035479,67117448,117901071),I(1945246215,86255571,-1335860996,635371260),I(142745888,-2070641435,406343811,32336858),I(16904197,1357021955,83904242,977148158),I(1798273916,-1894741948,-1826811352,75698702),I(588284433,139227652,2117996293,-1197329282),I(-441955808,1523384844,83953697,-524254992),I(35414752,84900065,33686270,1059004174),I(-1004494686,638920969,-1137998688,-16448809),I(-555687744,-16842753,-1659724413,303072340),I(-692742072,1384164153,1248143690,-2070633175),I(17318416,-134611195,-129,-2077884417),I(1110508230,2077631185,274802083,1376831538),I(-692736661,1385473322,1246927178,-2077973207),I(17318416,117964549,-249,-2056978433),I(-2127000160,554189328,1801115300,692737453),I(-1523411803,1229607572,277094664,-1493236478),I(-35853,1107296255,277090572,-1005512666),I(1645249048,-692872948,1385524058,1285892426),I(1385473321,554189330,-16449404,-14655324),I(-16385,169935906,1125155345,-692871864),I(1385473817,1246947146,-2074668759,-2088484336),I(33490176,-16192,1660944383,554221764),I(1780617348,1524020653,1246925989,-415640791),I(1791398812,1490415,-1282670843,-361),I(-2064187393,168854480,553791643,1782714564),I(1524020653,1246925989,692736809,277124261),I(2164802,320864005,-240,78184447),I(-2055175630,554451472,1801115300,692737453),I(-1523411803,1229607572,277094664,-117504766),I(-3888,570425343,614208132,138456167),I(1377355297,-692736661,1385473322,1246927178),I(-2077973207,17318416,252704773,-2071523569),I(1298878736,1385515602,8929834,1623260164),I(-1051676191,1750184466,-1843260399,1895761154),I(387122019,557878031,-1999625952,-1961842097),I(277204016,67176518,251855356,1914650431),I(1947345989,1280124201,85273618,-63045889),I(-2134843138,278758880,1380386948,-2110072206),I(688136456,437784623,83943713,521410559),I(185538327,277374209,-2078138236,-1837083817),I(273585817,-66844606,-1327447872,-1658662784),I(305273955,1627325781,-201327112,1154976723),I(553808393,1712403618,572048156,-1943727092),I(-1575943630,542642312,-16446235,-2101231168),I(117638147,-1909225310,554706306,2633810),I(252120837,-1871837434,1230524986,-335412984),I(-1188024272,-1449760453,29360741,-16643839),I(-2122316280,-1065320256,73111910,-1597996801),I(17239041,303523841,34677313,16974595),I(-872284009,538972176,-2132802922,56230273),I(20650236,-1858457809,387082406,29545129),I(655230723,1179991046,48759298,1493242115),I(-1073282295,1487696112,50528805,-1559580959),I(235078217,1635811843,-435223774,-905875360),I(5319960,1086382339,642990192,1082589969),I(-499007360,117637268,-905788535,17002918),I(117640707,-1709672328,34227732,-2079585040),I(52783424,-804233032,814914160,1090191874),I(-1759935648,1521303559,50697881,1057161720),I(-1570566397,161636968,-1276666109,-801095642),I(1385043770,9522452,168812291,201592328),I(621981964,50635858,-793763592,-1835868000),I(51171625,-2075129601,-981082889,681087485),I(-1909648758,-1568069342,-1057029359,50569696),I(-1979580158,580207922,50791181,51577089),I(-256851964,153522706,403750915,-2147417654),I(251855619,540025054,355616034,33620226),I(-526352635,235882342,554705164,-2071783294),I(613548580,50611124,1616960527,-364568032),I(17237009,25460864,1877935877,-1583313563),I(-2002611902,34638354,616562947,35458819),I(-988675582,-2131229941,-2139045824,84022347),I(-202313473,117638083,1353736709,541215950),I(1113312852,948974136,-16375583,516882431),I(-15069684,-1635671416,1376072071,481346324),I(-2113375997,1896032304,137430792,70262849),I(50464833,1891663935,421558384,311217493));
    const I PAGE17[95] = I[95](I(-518060799,-521080720,-759971710,-223177563),I(4465246,-913305852,-2127396727,69539042),I(1882401551,590501920,52539780,-1065304049),I(22384256,117640964,-1466498553,84022662),I(1894830087,1446156806,67125776,-757096673),I(-1490718688,387060454,-2112732853,50397953),I(-125828580,-2147351962,-2147284712,67240961),I(486738224,50528832,33634066,168828934),I(1082131202,2013463302,1235687991,-1061682687),I(-1233076032,1352598574,16853096,307384839),I(51925282,258442239,253629962,715541007),I(-498785654,647714072,1077944067,-1854390192),I(33714612,-1740066809,117616041,-1522497408),I(805503747,117572236,1732296896,117900034),I(-963509500,-402455808,53188872,541099799),I(2031407664,184746242,1616934916,-2041491360),I(-2147409643,-33292031,-1067392832,586215648),I(909428693,-2038483686,22020465,-16448767),I(-522129216,-118951696,-784235483,604801864),I(88410634,-2079825359,83923873,570292479),I(-505384848,-1549466753,-2009001914,90752064),I(411186521,1310887043,67119146,1120180479),I(423297382,554771208,287383825,-497925342),I(151109380,947403784,-2123230204,1412818201),I(-2139094462,25166595,1015022341,-33290902),I(471079948,572399112,1091757529,1451734838),I(-536673019,1086612192,117900312,-1823604479),I(-16317182,-316571905,-2042860710,1160333914),I(34636833,272691202,-1453756304,-267322366),I(687395008,1533786734,-788659454,946888928),I(584124444,1767156329,-2063662318,2013924620),I(1253630048,-1802885868,20203912,-1035927805),I(690055110,349309980,1368838706,51422858),I(1006895549,-788264924,17510676,33652864),I(69606528,201984764,302059020,1412858129),I(-536673774,50525792,36569857,-1375647997),I(553452802,-84146160,-2075984644,571507744),I(602077340,1124614670,84156680,117572348),I(553845507,-2124541688,1057293360,-16974608),I(-1939792770,-798815200,978490500,-1898531421),I(-1505619424,1594034242,-2139062080,1787896000),I(-954268347,16975623,-1776217054,581201537),I(-2145516284,1652605120,84099892,522133278),I(554189319,1231911902,554308840,-284752896),I(572719103,-18878,572682239,-821755358),I(-2130706465,1346691296,-1384576915,299816926),I(1143017602,1921532432,-1996552950,218103560),I(-989454818,2112009616,-1742656149,1099448881),I(1086670914,67158662,-4194033,-1145953665),I(572636091,1996759586,1089495168,304382080),I(51519865,251920767,16844294,304404050),I(1023345923,-92861058,1191339007,1212682929),I(34669638,1703421465,1086413062,1686127666),I(33820964,34215937,168050793,34166022),I(16974456,33712386,1111506970,1078788714),I(1696628896,84279810,134358273,100794944),I(50991232,-2134754681,681894192,1148781322),I(33951246,-1282598838,1073873408,-2141126142),I(18514048,33620996,185015871,1718554380),I(-1721319834,-264305655,1626398912,1143038784),I(1655510836,2015298343,275308656,-1856985174),I(939786598,855901724,-670885823,101092751),I(1246048841,-419953848,50405473,165197387),I(1882718981,-857141200,687342336,269488184),I(63252123,135796440,-2002593524,-1014106108),I(856031872,293868081,-472382684,1270923424),I(18949394,835835907,584671264,-670886875),I(403714092,59286233,42339896,67521769),I(1103218488,1719865651,-1579678959,-608157600),I(939806868,823138417,50430995,406076632),I(681724184,-670891743,201590426,42246747),I(-960104445,1526923840,143235354,820066308),I(-2079116512,1490551553,-651157408,939821218),I(1392774684,50407459,-2071033096,878380036),I(50432345,-2134817832,-2069308032,-1061955581),I(-1236573888,50401832,812153048,681724208),I(939786529,855901724,939792449,830587783),I(293758515,1640183812,1110652224,1899496216),I(1732841520,943195142,1093863436,383255320),I(-653522792,67388706,-2117892296,-2077740205),I(-482868463,978002016,1882719283,592646200),I(-670891736,403714092,59286233,33951288),I(50384105,1120388600,-1503985150,73553609),I(544268600,310523187,1884354563,-1692393440),I(-670841562,404239420,556311113,-1908931583),I(324207111,-134016382,37799621,-1726326013),I(-134018935,1077993633,691329856,1490551558),I(-651157408,939821218,1392774684,67184675),I(-2105307592,377753907,1138230017,-578780991),I(-670858072,1631633587,304657995,2027422465),I(1227894888,18950306,471136259,-1693972472),I(-133905114,75549835,557003014,54661506),I(-2134817800,-1528987520,939722281,1259352433),I(-670878937,806361192,55612507,144185048),I(1159911692,-2026372092,861110723,51479592));
    const I PAGE18[95] = I[95](I(-1063197736,621956032,-670891743,1612722641),I(337978073,808245251,-1562830832,517473160),I(1225526426,151619746,-1043908604,-2096024767),I(-670887578,-1069522783,72389851,270037304),I(25432881,876402691,-1572268008,50405672),I(-2138662152,-1571091452,16818488,33652752),I(16908560,33624080,17379344,33628176),I(34145808,17370128,16875536,33628176),I(34145808,34147344,34156560,17367824),I(33628176,17368592,67190800,75382300),I(1747128625,218305158,-1995501818,68060470),I(-419364065,840122599,341913889,201594500),I(859042803,-2038011855,269487876,1361252625),I(202310532,-1727263224,520407700,-825359866),I(556929920,404833841,-406844156,588321263),I(1093166643,1611596550,-1948131040,6695092),I(270012163,-1801906148,-1106508598,288437182),I(69502598,-2116038884,1748054291,18367110),I(1086328580,303286215,1720062771,-115604476),I(319951097,-2039996111,403505921,914963772),I(50361385,-1677456369,-921269476,51315724),I(834913026,1713583378,-149158904,288432375),I(-2109185773,251920742,859381808,-2062405071),I(470025762,857767036,677806385,68092929),I(595887108,251947061,-1886420864,-2095901917),I(251880582,1668497505,1697191113,806159204),I(914978936,470027909,822378046,-2039995631),I(-1625553902,825295519,-2038004685,-283376639),I(320029935,579232049,201593192,858912755),I(1751287345,2098988040,319883517,-2039995343),I(202310418,-1727263224,470076052,864608223),I(1719865649,68256296,300934924,677778227),I(470025862,327218163,1749561651,251855238),I(421335064,844407449,1044253700,1751200051),I(35587144,-2134719998,-2071784157,-418642943),I(322122215,73827974,589307935,321061155),I(50430597,1010571277,243611273,1052646404),I(556872464,68322920,-1023278321,890384835),I(67659299,1195393039,1362174791,251888774),I(808984624,80385177,545029148,1719742771),I(470024488,822263711,1719808785,251926056),I(-1886420864,-2095901917,251880582,1668497505),I(1697191113,806159204,914978936,251924101),I(134744072,251954467,-2037971962,592519729),I(-2145450874,76517248,1695748899,67207814),I(871428108,59147825,1896886287,-2001564815),I(251854950,202246156,80385177,-1998594276),I(-2096025293,293742694,-406844156,588321263),I(1093166643,1611596550,-1948131040,6695092),I(270012163,-1801906148,210568138,-1988059490),I(611591478,-540017659,1059003521,101811235),I(-2113337806,-2008801214,69856050,67114595),I(-952057841,856822727,73827859,-101114876),I(823333392,25585697,1008209155,691439933),I(251854964,-1667496948,214242955,-2139094527),I(29360898,27437599,41945090,2020669444),I(585673980,-1005078254,712316844,-268238046),I(33751297,1057302330,1048082512,-1876808178),I(578015284,-1873591396,69244136,-1065289724),I(306208992,38913049,184809476,571940111),I(2004533883,36840266,976813829,-134283524),I(-2008962757,1326634626,809771200,-1037595159),I(1362678353,69286466,587760738,-2139159288),I(256839552,136382215,797721634,439389957),I(1116193,387972868,505287682,1461849606),I(555884835,704074468,84177442,-16844552),I(138604286,-315079615,-1819510331,-766451124),I(1091118363,-133885820,117637891,-2067512825),I(138623705,-857734655,636028940,16867330),I(2021524238,51320604,1369643528,155838035),I(1616961538,33708352,-301461920,909639172),I(186642046,571626083,589443873,577906050),I(1097142819,1593967123,-2067758976,-1499790590),I(536019715,201530371,1235393548,40440467),I(271610080,1610746598,17170690,83984512),I(-18872065,473955837,310657589,-1339355000),I(-1468898704,173631492,-2101901278,1376272672),I(17761284,-2097086207,29361187,-268070399),I(-16844040,38966369,1405210210,166279626),I(68191265,-252642299,16904688,-290320254),I(727370429,148965446,403226373,-67109009),I(1107902776,-555609788,-1053210027,138547802),I(-2078211039,84443664,-386907907,-1394542360),I(-1038020574,-884987511,-1876199294,86016544),I(252231428,17239823,-1202642175,-1839668287),I(-33218015,-554926984,-1572979560,1653743892),I(1109631143,1091060000,137041986,50931970),I(-893353792,2130576641,2147352318,272764543),I(-174405566,-1222091810,1243964052,1468293417),I(946821979,610477355,1040515204,-117903232),I(571507440,318225730,554544491,-415300348),I(-1,815039231,80513602,1202980099),I(-842526448,-1352933645,1801115317,-2078209939),I(-16383472,-14621,955711487,-2129911487),I(554317859,203457032,-818080309,-980599565));
    const I PAGE19[95] = I[95](I(-2117624199,1261220062,546133108,136413472),I(2131034575,2134707983,1732214655,299729337),I(-635369333,-524423301,-1960904771,727373493),I(277094664,203440386,-2071985370,25166394),I(-1996553469,63927652,-1994519038,-1538046700),I(757406284,17170961,-2147350271,1610744321),I(35291520,-1776805864,67378691,1146159746),I(541130499,270039208,-1567494032,1764282696),I(251789449,101387012,50522969,1514410238),I(438066270,-1977244527,-987093736,-2139094526),I(-2141191678,1812137600,540066625,40420554),I(-2139089149,90245248,760088323,-1928160767),I(1642529540,947413217,1160925480,912954577),I(118358787,33634442,621287441,113278978),I(1077943811,627294272,2087657220,574681336),I(674375521,305947947,2130969125,1019758776),I(1107365884,1142362385,-2099007106,88220177),I(-1308557053,1023345920,1014791292,595427134),I(-2052282922,-2003720863,-1861925088,231280856),I(659230242,-148336243,2015298576,109232866),I(-2094833374,35804452,50536196,654444295),I(622053042,478086146,521995054,570262174),I(1399009826,623134738,84156690,2096405567),I(570900014,281155856,36735201,-508802703),I(4329860,-2139029755,1088479424,488829152),I(51597371,-1861307767,-117112614,50397976),I(79757569,92298849,100798211,984679942),I(-956365559,1062103670,553715994,152048901),I(-837712831,1145578514,413604228,50593873),I(35127553,1082146831,33724768,407649807),I(-1634019744,1548508931,21585048,-1920593268),I(34825762,50528513,2121281791,186004528),I(1160155489,-1975176095,33637652,-1033571825),I(-1184147197,17498626,26903298,118717443),I(-1820323957,-963998404,-367066359,607804542),I(163885714,923419801,-796853245,-253747024),I(439424660,-654176747,16843016,33741569),I(-2147286762,-553712487,1065242023,553713935),I(555909939,942817555,345518354,34808134),I(16843009,2088633092,1117511468,50594338),I(584933472,33620226,33620226,151191810),I(1008517124,31445538,470343686,80757308),I(33851654,53350016,-1994520384,-1057487300),I(-522133280,-1857810302,-238056958,33654040),I(84017472,-2098138944,1306685712,33652738),I(235337734,-2112020705,-1056748336,747652753),I(-2130165557,-1073545199,17678464,-1061093883),I(2136465390,588013944,-2008018812,-1588013323),I(721963057,1179748553,-536607736,327106054),I(1662132774,-16377895,1056872620,-525943234),I(118497558,319228146,410190088,170414799),I(-1815399863,270565652,17043651,50593540),I(151915022,974460951,306344286,287397154),I(-1065291773,333103232,486016257,-547488066),I(-426735486,709411370,-1247139699,1109426738),I(-66780924,252645126,-2004745465,-2009971949),I(436605704,-268105694,-117933968,-282031998),I(816914019,100796490,1008602864,611336764),I(1395398668,302190625,276301056,-502255568),I(17180677,50430080,-519896640,62915584),I(580330083,-186582011,-2134835970,-904853438),I(-1559355031,554189720,84967986,956367356),I(-499615620,944140576,651335198,67175713),I(-2088730432,252702725,136451359,1184613554),I(273027896,406601477,440287006,1145116203),I(847528992,-1517282597,69239318,504106208),I(673306914,-1061097467,-1002258240,68176706),I(50529008,313995779,-1059060730,308404464),I(33985622,50463008,9228416,41959426),I(235270148,-2129522929,-2061077485,-2132803069),I(60473408,1874870518,1628245773,-1001828844),I(50352456,1057096416,74557041,-560195841),I(268532727,390350144,606235457,556863881),I(19023201,50462467,67241735,-353302520),I(34890864,549470432,-1863318693,-1545543568),I(26324258,117536771,1481244935,1625293711),I(-1471055764,-536664763,-1407705585,52337960),I(268966000,-2147285940,-2147351168,-2147352062),I(-670955005,-1061158272,-134019671,1484071169),I(1427278392,33716321,1086357728,65012314),I(1723535118,505349121,18746892,-440055518),I(34678179,-301855040,-522166269,50374428),I(318964640,-2134900221,-133887616,2134851096),I(831014047,550049939,-981400334,541466768),I(520421415,-126324624,-2120703248,292882628),I(1093421897,33424656,-1073675517,-2069696288),I(-502233065,67916077,-51839227,-68676404),I(407100395,1293453330,272777604,-2076047295),I(-1177180911,713982722,84138754,-2130508801),I(16875655,814762241,-1912467186,520424036),I(488312335,-1600102129,342972550,-2112298214),I(-524286704,1368425712,-133888657,503513859),I(319840575,-1937497982,84763411,-1061109505),I(-16990016,335831804,283456138,-1589540798),I(904887254,8659208,-2025062651,-16271577));
    const I PAGE20[95] = I[95](I(-2008809473,17338944,570704141,206865442),I(1108378674,-554189330,138547579,83919905),I(2004238335,-40857,54804991,-2010673079),I(1158188705,945856773,-1941827450,2078209825),I(554221039,88215684,1088454911,-16192),I(1116226811,277287686,-434042814,-1108378922),I(277088599,67044674,117900041,1124073343),I(1410495240,-1870621272,2073068577,385203695),I(138547332,549388809,537935968,-1717235704),I(1352711938,270536720,27630340,-1140264956),I(705949860,-931335884,-385939963,-118687624),I(1107362288,-2134834080,212992260,-1602727743),I(-1823525790,203457040,1090258177,-1136598848),I(-2138791236,277090376,193850001,-1065289723),I(1122478048,553931036,-484929502,-66846448),I(520488450,-1032714465,320194153,86327881),I(1059003967,570623807,210641329,1868465446),I(1662751873,4332242,35684354,-2143226876),I(1107279518,-1521278174,-1566502533,-16514030),I(1058347779,578501439,303174209,-1307352542),I(-1500831203,1412536898,-58719662,-2147349846),I(-133889535,-1191413712,411337970,-2050488125),I(1128415810,83890436,1044136168,570966463),I(-1988928572,39133282,1920106244,-553849680),I(293414632,-1791868474,-863785761,580092213),I(-2135489758,823214112,1150585864,473892353),I(251558526,140624396,1108361733,-1537776335),I(675520568,-2112040766,-2139094528,150471682),I(-150468600,574888050,-50003388,-1069514624),I(569434336,436486792,-1457185433,369034501),I(253697823,1258291198,272900748,440677676),I(-1818729053,138551560,692736578,-1801086299),I(21645906,-8187,1108378879,-415690488),I(-1802603620,1705593426,-262082555,-1937442584),I(-1770992806,5665541,18020612,-254713504),I(-653123311,-1323227630,-524222714,-403640096),I(566365959,1415696420,1100005762,553788658),I(1420854288,39912081,50536198,-905509113),I(323948560,338797192,-2132802815,18514048),I(454881283,-1769318307,230967876,2028998404),I(412358776,631454866,29622802,44773536),I(-1265303805,-595034092,-430298438,1175734572),I(38147283,-2097025276,16892803,336737281),I(555815480,117903108,-1484584677,337717543),I(59801601,50436099,51667203,-2134851553),I(-1125326752,520295248,-1768447199,-1332391422),I(53876874,856630815,882794609,756569198),I(-1600257534,29368512,1510185690,1073939978),I(34456329,271073457,50435588,808497295),I(382863400,-268234447,-1709177340,70357714),I(1014528095,1375831164,-2128108744,571634727),I(1620574754,649479776,-524226557,-1699941152),I(52236933,-2105507588,167905807,18037029),I(220073731,-1521346794,18401897,-1065289981),I(990920768,1762937933,67421850,135005823),I(272579336,556939281,873599508,821035873),I(-1975574802,596858154,-335408526,713064640),I(111830307,2037481219,286791721,625238792),I(1243948105,1078526464,69865504,236862495),I(412353071,329595538,33624630,100926512),I(-2134835454,-1595916160,-1695672192,1577255509),I(51185409,1161326880,-2134900207,-536667456),I(1385171976,149357337,-261093884,1757565344),I(-553441143,1624285376,-1576991696,344746406),I(16976643,50894082,-2139062055,320454848),I(-1291909877,1064785107,1107362878,276959492),I(-2076105694,17582656,81938589,83985441),I(-526339969,1886451952,71373889,591717177),I(-1931177328,83952678,-644550785,-403703299),I(136381477,1888248881,-1866313596,239649424),I(281159697,-1866425241,788791824,50464258),I(573735169,-267975422,1401479392,1108530842),I(1060570368,33692735,1300844804,547171112),I(67242116,-771949053,1146093567,-486276028),I(-1069481985,-32,1145324799,-2129309116),I(-1276,109215872,-249,1145324799),I(495088196,2131035498,252706815,286199055),I(2078210489,138755361,1907401761,-1624956832),I(-2113283291,-16579576,-129,1145324607),I(83297540,2080638986,-2010906628,-2079292384),I(778769804,898177123,283182423,1110456332),I(1409725196,2029928196,50790684,-1571560687),I(555958823,654672161,1077460156,-1026993264),I(554249050,-817953532,1894836151,560108656),I(-1876473148,-1991736284,432587544,84019277),I(992674623,1192245307,428093968,35761638),I(18145925,-1065295868,212275904,134807300),I(84640388,286458627,1410486818,-16448894),I(-1893999393,538120095,-1005513535,554197520),I(380052168,1198824567,277542280,-16447452),I(2145357664,117907071,-2010999772,-1583078864),I(1099043458,1796751955,277614853,220271649),I(-61691,-1532887041,144466678,-1809774526),I(-625629721,1108378251,520429832,-2122120959),I(280922496,2131036292,-69795,1090685919));
    const I PAGE21[95] = I[95](I(276959880,-1776252665,278168896,807545484),I(571558182,8659845,16858628,1375830785),I(84026232,503987071,2004295455,68326465),I(1905058833,1229476258,577293874,1615339788),I(50136328,2122251876,-1874730764,321440289),I(-1550548471,307364897,-2083692015,-100334428),I(17564700,-2011099385,1664648208,84224072),I(-2139062265,1325733581,2012739575,397850376),I(1104462567,693823817,277107885,16844866),I(67624961,1889591295,-1870127072,-1861152496),I(-2127944965,67253265,33554307,-1682195525),I(572662306,-58784511,1819603168,71401652),I(-1571257791,-2113395156,-2077968283,67135504),I(-522141441,421079392,1203881241,-1039064795),I(572880268,34013956,-1073535052,25780288),I(1129357059,18038647,1364010066,345795012),I(-1596965117,147906752,1398088347,2130903348),I(-108934399,1224958173,-1559672412,-1918610551),I(16975363,50528531,6586512,18551555),I(19419393,-1595883518,-83688978,-1065320320),I(302187200,52717781,252644671,-1962736889),I(984188226,16845445,-888995520,1107561998),I(1217565379,-536668077,321390728,1043137301),I(-1711078394,51065016,1667253763,-232848606),I(148435168,441001545,50489491,1057685791),I(860491817,9737097,-2139037694,-83650976),I(-2063298412,-1845296249,585781394,2130903441),I(244888219,-1576005631,307374226,-570226135),I(393311573,-1471020543,682271560,100794505),I(17399936,50429957,16858883,-2139062144),I(50411594,-1128317153,-1723085290,1286134856),I(172828313,-2147407870,492765961,488512538),I(1158847280,-750475627,553386760,806511216),I(1713689120,1073874017,50463234,34488384),I(142918691,-201128090,674770992,841142848),I(-2147417583,142541570,439105608,344752192),I(9605669,1088450307,487919632,-1859840859),I(50397734,-1073544695,16920448,-16514303),I(1621123264,1886437568,-2110295020,337777283),I(243205429,117901070,71369475,-469171695),I(1487225110,117770311,-1979565057,156956058),I(69339361,812647172,50471771,-1749008381),I(16974592,50534145,18285058,17022977),I(50792193,1979892861,-1812068353,-1079883466),I(1227181494,2114125970,84214273,857277190),I(16913002,1594032960,544227424,618795104),I(520295245,117768710,1690587650,-2147417852),I(33620481,671154690,-536804858,16843054),I(16843265,37683970,92538122,-2069607934),I(20841234,33686275,35000977,679937),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0),I(0,0,0,0));
    I v = I(0);
    v = k >= 0 && k < 95 ? PAGE0[clamp(k - 0, 0, 94)] : v;
    v = k >= 95 && k < 190 ? PAGE1[clamp(k - 95, 0, 94)] : v;
    v = k >= 190 && k < 285 ? PAGE2[clamp(k - 190, 0, 94)] : v;
    v = k >= 285 && k < 380 ? PAGE3[clamp(k - 285, 0, 94)] : v;
    v = k >= 380 && k < 475 ? PAGE4[clamp(k - 380, 0, 94)] : v;
    v = k >= 475 && k < 570 ? PAGE5[clamp(k - 475, 0, 94)] : v;
    v = k >= 570 && k < 665 ? PAGE6[clamp(k - 570, 0, 94)] : v;
    v = k >= 665 && k < 760 ? PAGE7[clamp(k - 665, 0, 94)] : v;
    v = k >= 760 && k < 855 ? PAGE8[clamp(k - 760, 0, 94)] : v;
    v = k >= 855 && k < 950 ? PAGE9[clamp(k - 855, 0, 94)] : v;
    v = k >= 950 && k < 1045 ? PAGE10[clamp(k - 950, 0, 94)] : v;
    v = k >= 1045 && k < 1140 ? PAGE11[clamp(k - 1045, 0, 94)] : v;
    v = k >= 1140 && k < 1235 ? PAGE12[clamp(k - 1140, 0, 94)] : v;
    v = k >= 1235 && k < 1330 ? PAGE13[clamp(k - 1235, 0, 94)] : v;
    v = k >= 1330 && k < 1425 ? PAGE14[clamp(k - 1330, 0, 94)] : v;
    v = k >= 1425 && k < 1520 ? PAGE15[clamp(k - 1425, 0, 94)] : v;
    v = k >= 1520 && k < 1615 ? PAGE16[clamp(k - 1520, 0, 94)] : v;
    v = k >= 1615 && k < 1710 ? PAGE17[clamp(k - 1615, 0, 94)] : v;
    v = k >= 1710 && k < 1805 ? PAGE18[clamp(k - 1710, 0, 94)] : v;
    v = k >= 1805 && k < 1900 ? PAGE19[clamp(k - 1805, 0, 94)] : v;
    v = k >= 1900 && k < 1995 ? PAGE20[clamp(k - 1900, 0, 94)] : v;
    v = k >= 1995 && k < 2090 ? PAGE21[clamp(k - 1995, 0, 94)] : v;
    return v;
}
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 t = ivec2(fragCoord);
    if (t.x >= 64 || t.y >= 32 || iFrame >= 4) discard;
    int k = iFrame * 2048 + t.y * 64 + t.x;
    if ((k >> 2) >= NVEC) { fragColor = vec4(0); return; }
    I q = dataWords(k >> 2);
    int w = q[k & 3];
    fragColor = vec4(w & 255, (w >> 8) & 255, (w >> 16) & 255, (w >> 24) & 255);
}
`;
