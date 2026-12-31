// Machine: the reactor. An endless shaft of machined blocks, a core that burns behind the logo, and the story of
// one track told by its power: it is switched on, it runs, it is cut off, it starts again, it blows open, it runs
// past its limits, it cools.
//
// Look: Scott Pagano's visuals for Gareth Emery (scottpagano.com/clients/gareth-emery): dark hard-surface
// machinery, emissive strips, haze and light shafts, the logo in the middle. Everything here is this repo's code.
//
// The story (Frame.story; stateOf() below says what each chapter sets, and every value glides there, so any
// chapter can follow any other and each can hold as long as the music does):
//   intro      pitch dark. The lamps come on ring after ring, a step on every beat, and show how deep the shaft goes
//   groove     it runs: a wave of light down the shaft on every beat, the rings click round a notch, the logo small
//              on its plate before the core, the core turning in its gimbals between the claws. It runs hotter and
//              hotter: the heat climbs from the core up the shaft, ring by ring
//   breakdown  the power is cut, from both ends into the core. We drift along the wall of the stopped shaft with a
//              torch, past dead blocks with a few small windows lit; loose parts hang in the air; the core breathes, and
//              the small lamps with it. All the way through we sink towards the core, until it stands before us between
//              the claws, and frost creeps over the dead blocks. In a long one a whole block comes adrift and crosses
//              in front of the core
//   build      the grid comes back ring by ring out of the core, a step on every beat; everything turns faster,
//              sparks and steam, arcs from the claws into the core, and the core goes from an ember to white. When
//              the drop is known, the last beat before it is a held breath: dark but for the core's rim
//   drop       the core blows the claws open and the logo comes out of it at us, as wide as the shaft; a shock runs
//              up the walls and throws the blocks back; the gimbals fly out past us
//   peak       overload: the blocks stay thrown back from a wall of running plasma, neighbouring rings spin against
//              each other, the gimbals go round the giant logo, white-hot sparks and arcs on the kick. Every 64 beats
//              it goes a step further: hotter, faster, the gimbals and the camera another way. A long one goes
//              somewhere (WAY): the core swells into a molten star that fills the shaft; then the shaft cannot hold it
//              and comes apart, and we see it from outside, its rings hung round the star in the dark; then it closes
//              round us again
//   outro      it winds down: the panels go out ring by ring, the metal glows and cools, steam hangs in the shaft
// The core swells with a voice, when one is known (Story.vocal).
// A second breakdown and a second drop are the same chapters with more of everything (Story.drops).
//
// The logo is a part of the machine, and it is not always to be seen. In the groove the gimbals leave the core for some
// phrases and turn round the plate, and their arms go across it (State.gyro); in the build the core draws the word in,
// smaller and smaller, until it is gone in the light, and the drop throws it out again (State.into); in the long
// breakdown the block adrift covers it; and when the shaft has come apart, two of its bands swing over and roll by right
// before the giant letters (State.swing).
//
// Layers, back to front: the outer wall; the shaft (512 instanced modules whose ring, twist, look and light are
// worked out on the GPU from the travel distance); the hub (a machined portal ring, twelve hinged claws, three
// gimbal rings, the burning core); the logo and its plate; loose parts, dust, sparks, arcs and steam; and the haze,
// a raymarched volume lit by the core in which the logo's letters cast light shafts towards the camera.
//
// Every beat pattern runs on the music's clock (audio.beatPhase, audio.beatPos), and nothing flashes more than once
// a beat.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Frame, GLSL_COMMON, Kind, Moves, OwnStory, Scene, U } from '../scene';
import { Chapter, falls, midway, Story } from '../story';
import { logoGeometry } from '../logo';
import { MachineHint } from './machine-hint';

// ---- Layout (kept in step with the GLSL constants below) ----
const SP = 2.0;          // ring spacing (world units)
const NR = 32;           // rings alive at once
const LEN = SP * NR;     // shaft length that is drawn
const PER = 16;          // modules per ring
const Z_PER_BEAT = 2.0;  // one ring passes per beat at full speed
const LOGO_Z = -8.2;     // the small logo
const CORE_Z = -11.4;
const RING_Z = -10.9;    // the hub's portal ring, clear of the small logo's plate
const BIG_Z = -5.0;      // the giant logo
const SMALL = 0.56;      // the small logo's scale (its geometry is 10 units wide)
const ARMS = 12;         // the claws round the core
const DIVE_Z = -7.6;     // where the camera stands at the end of a long breakdown: before the claws
const HINGE = 4.55;      // the radius they are hinged at
/**
 * The shaft come apart: eight bands round the star, the widest OUT, each STEP less; a block's size as a share of its band's.
 * They open like a fan: the widest leans by LEAN, each one further in by MORE more, over an axis that lies more or less level
 * (AXIS, a little further round from one to the next). The narrowest (13.8) still goes round the ends of the giant logo where
 * it crosses its plane; and a band is no thicker than a STEP, so no two run through each other.
 */
export const BANDS = { OUT: 19.4, STEP: 0.8, SIZE: 0.048, AXIS: 0.8, LEAN: 0.35, MORE: 0.07, SWAY: 0.1 };

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function smooth01(x: number): number { const t = clamp01(x); return t * t * (3 - 2 * t); }
function mod(a: number, n: number): number { return ((a % n) + n) % n; }

/**
 * Its own exit and entrance: the machine powers down and up. A front runs along the shaft between the two ends of
 * what the camera sees of it (NEAR, where the first modules come into the frame, and FAR, where the fog takes the
 * shaft: dn = 1, and everything beyond) and the core (dn = 0); a piece of the machine at dn, whose turn in the
 * spiral is jit (0..J), runs at power clamp((front - dn - jit) / W): 1 as usual, 0 shut down.
 * REST puts the front past both ends with the stagger and the width, so while no move plays every piece is at
 * exactly 1; OFF puts it below the core, so every piece is at exactly 0. BAND: the light riding the front;
 * SLAM: how far the modules overshoot as they punch home on a drop; EMBER: what is left of the core.
 */
export const POWER = { W: 0.25, J: 0.3, REST: 1.57, OFF: -0.02, BAND: 1.5, SLAM: 1.7, EMBER: 0.3, NEAR: -3.0, FAR: -40.0 };

/**
 * The move as the shaders see it, a pure function of the frame's move value: its exit (`down`, v = exit), its
 * entrance (`up`, v = arrive) or a drop's entrance (`slam`, v = arrive). Sets uPow (front, band, slam, beat light)
 * and returns the core's factor. Exactly the rest values at exit 0 and at arrive 1.
 */
function powerMove(side: 'down' | 'up' | 'slam', v: number, out: THREE.Vector4): number {
  // q: how far the front has gone into the core (0: past both ends, all on; 1: below the core, all off)
  let q: number, beat: number, core: number, band: number;
  if (side === 'down') {
    // the light runs into the core over the first 80%; the beat's light dies in the first half; the core takes
    // the light in (a swell as the two fronts meet in it), then settles to an ember
    q = smooth01(v / 0.8);
    beat = 1 - smooth01(v / 0.55);
    const swell = smooth01((v - 0.5) / 0.25) * (1 - smooth01((v - 0.75) / 0.25));
    core = 1 - (1 - POWER.EMBER) * smooth01((v - 0.6) / 0.4) + 0.6 * swell;
    band = 4 * q * (1 - q);
  } else if (side === 'up') {
    // the core charges first (it swells out of its ember), then the light runs out of it to both ends and the
    // modules come home behind it; the beat's light comes back over the second half
    q = 1 - smooth01((v - 0.1) / 0.75);
    beat = smooth01((v - 0.3) / 0.55);
    const swell = smooth01(v / 0.15) * (1 - smooth01((v - 0.15) / 0.3));
    core = 1 - (1 - POWER.EMBER) * (1 - smooth01(v / 0.25)) + 0.6 * swell;
    band = 4 * q * (1 - q);
  } else {
    // a drop: the light bursts out of the core and the modules punch home, the nearest last, in 80% of the beat
    const u = clamp01(v / 0.8);
    q = Math.pow(1 - u, 1.25);   // fast out of the core, the nearest last; each module still over two frames at 174
    beat = smooth01(v / 0.5);
    core = 1 - (1 - POWER.EMBER) * (1 - smooth01(v / 0.3));
    const su = smooth01(u);   // the light riding the burst rises and falls with it, never in a frame
    band = 4 * su * (1 - su);
  }
  // (the front as a weighted sum: exactly REST at q = 0 and exactly OFF at q = 1)
  out.set(POWER.REST * (1 - q) + POWER.OFF * q, POWER.BAND * band, side === 'slam' && q > 0 ? POWER.SLAM : 0, beat);
  return core;
}

// ---- The story: what each chapter sets ----

/** What the machine is doing. Each value is a target the scene glides to, so any chapter can follow any other. */
export interface State {
  speed: number;    // rings that pass in a beat
  hub: number;      // how far the core, its claws and the small logo stand from their usual place (below 0: deeper)
  big: number;      // the logo: 0 small on its plate before the core, 1 as wide as the shaft
  grid: number;     // the panels that have power: 0 none, 1 all, from the core outwards
  dead: number;     // the share of the panels that have failed
  panel: number;    // the panels' level
  lampTo: number;   // how deep the small lamps are on: 0 none, 1 the whole shaft
  lamp: number;     // the lamps' level
  windows: number;  // the small lit windows on the blocks
  heat: number;     // the core: 0 an ember, 1 white
  core: number;     // the light it gives
  wave: number;     // the beat's wave of light
  open: number;     // the claws and gimbals: 0 closed round the core, 1 blown open, the gimbals round the logo
  over: number;     // the overload: plasma on the wall, the blocks thrown back
  metal: number;    // how hot the blocks are
  steam: number;    // steam hanging in the shaft
  jets: number;     // steam blown out of the walls
  sparks: number;
  arcs: number;
  torch: number;    // the camera's own lamp
  afloat: number;   // loose parts in the air
  gear: number;     // how far the rings click round on the beat (1: a whole notch)
  counter: number;  // neighbouring rings against each other, radians a beat
  gimbal: number;   // the gimbals, radians a beat
  haze: number;
  face: number;     // light on the logo's face
  shake: number;
  close: number;    // how far the lens closes in, degrees
  floor: number;    // the least intensity it plays at, whatever the sound's
  free: number;     // 0: it travels and turns with the sound's intensity, 1: at its own pace
  climb: number;    // how far up the shaft the heat has climbed: 0 at the core, 1 at our end
  dive: number;     // how far we have sunk towards the core: 0 in the shaft, 1 between the claws
  frost: number;    // on what is dead and far from the core
  stand: number;    // the gimbals round the giant logo: 0 wide hoops about it, 1 upright circles behind it
  star: number;     // the core: 0 a ball between the claws, 1 a star that fills the shaft
  apart: number;    // the shaft: 0 whole, to WAY.STOP it comes to a stand, 1 come apart, its rings hung round the star
  near: number;     // how far we have drawn nearer to them
  swing: number;    // the two narrowest bands: 0 hung round the star with the others, 1 swung over, rolling by before the logo
  gyro: number;     // the gimbals (closed): 0 round the core, 1 come forward and turning round the small logo
  into: number;     // the small logo: 0 on its plate, 1 drawn into the core
}

const GROOVE: Readonly<State> = {
  speed: 1, hub: 0, big: 0, grid: 1, dead: 0, panel: 1, lampTo: 1, lamp: 0.7, windows: 0.35, heat: 0.5, core: 0.85, wave: 1,
  open: 0, over: 0, metal: 0, steam: 0.12, jets: 0.25, sparks: 0.3, arcs: 0, torch: 0, afloat: 0, gear: 1, counter: 0,
  gimbal: 0.7, haze: 0.7, face: 0.42, shake: 0, stand: 0, close: 0, floor: 0, free: 0,
  climb: 0, dive: 0, frost: 0, star: 0, apart: 0, near: 0, swing: 0, gyro: 0, into: 0,
};

/** The groove after a drop goes a step further every 64 beats: how far its heat has got, and which stretch of its way it is on (WAY). */
function stageOf(s: Readonly<Story>): number { return s.chapter === 'peak' ? Math.min(3, Math.max(0, Math.floor(s.beatsIn / 64))) : 0; }
function stretchOf(s: Readonly<Story>): number { const n = s.chapter === 'peak' ? Math.max(0, Math.floor(s.beatsIn / 64)) : 0; return n > 3 ? 1 + (n - 1) % 3 : n; }

/**
 * The way through a long peak, on the music's own phrases. For 48 beats it is as the drop left it. Then the core swells into
 * a star that fills the shaft (48 to 64). On beat 112 the shaft, which has stopped, comes apart, and its rings hang round
 * the star, seen from outside; we draw nearer to them. By 192, or by the chapter's end when that comes first, it has closed
 * round us again; the core stays bigger than it was, and 48 beats later the way begins anew. The shaft opens only in a
 * chapter whose length (whole, in beats) is known and leaves two phrases for it and one to shut (OPEN): by the microphone,
 * which cannot know, the star stays. While it is open two bands swing over (SWING), so that their blocks roll by between us and
 * the letters for four bars, and swing back before it shuts.
 */
export const WAY = { FIRST: 48, LAP: 192, TURN: 16, APART: 64, HOME: 128, OPEN: 48, STOP: 0.15, REST: 0.4, SWING: 80 };
export function wayOf(beatsIn: number, whole: number | null): { star: number; apart: number; near: number; swing: number } {
  const b = beatsIn - WAY.FIRST;
  if (!(b > 0)) return { star: 0, apart: 0, near: 0, swing: 0 };
  const lap = Math.floor(b / WAY.LAP), c = b - lap * WAY.LAP, rest = lap > 0 ? WAY.REST : 0;
  const star = rest + (1 - rest) * smooth01(c / WAY.TURN) - (1 - WAY.REST) * smooth01((c - WAY.HOME) / WAY.TURN);
  const room = whole === null ? 0 : whole - WAY.FIRST - lap * WAY.LAP;   // from this lap's start to the chapter's end: the same all through the lap
  if (room < WAY.APART + WAY.OPEN) return { star, apart: 0, near: 0, swing: 0 };
  // up to STOP the shaft only comes to a stand (two bars before the line); from the line on it opens, at once and then ever
  // slower; it shuts ever faster, so that it is whole on the line, or on the chapter's last beat
  const end = Math.min(WAY.HOME + WAY.TURN, room), o = clamp01((c - WAY.APART) / 12), shut = clamp01((c - end) / WAY.TURN + 1);
  const swing = end - WAY.TURN < WAY.SWING + 32 ? 0 : smooth01((c - WAY.SWING) / 8) * (1 - smooth01((c - WAY.SWING - 24) / 8));   // (over by the bar, for four of them, and back)
  const open = WAY.STOP * smooth01((c - WAY.APART + 8) / 8) + (1 - WAY.STOP) * (1 - (1 - o) * (1 - o));
  return { star, apart: open * (1 - shut * shut), near: smooth01((c - WAY.APART - WAY.TURN) / 48) * (1 - shut), swing };
}

/**
 * How long the chapter is (beats), as far as it was ever told; was: what was known a frame ago. A show that is leaving runs on
 * past its chapter's end with nothing left of it (StoryClock.coast), and decks that fall silent say no more: it stays.
 */
export function wholeOf(was: number | null, s: Readonly<Story>): number | null {
  if (!s.beatsLeft) return was;
  const now = s.beatsIn + s.beatsLeft;
  return was !== null && Math.abs(now - was) < 0.01 ? was : now;   // (one number all through, whatever the sum rounds to)
}

/** How far the core has drawn the word in, a build's progress p from its beginning. */
function intoAt(p: number): number { return smooth01((p - 0.33) / 0.3); }
/** The gimbals round the logo: for the second half of every 64 beats of a groove, forward by the phrase line and home by the next. */
function gyroAt(beatsIn: number): number { const t = mod(beatsIn, 64); return smooth01((t - 27) / 5) * (1 - smooth01((t - 59) / 5)); }

/** The chapter's state: a pure function of the story, finite and bounded for any progress and any number of drops. */
export function stateOf(s: Readonly<Story>, whole: number | null = wholeOf(null, s)): State {
  const p = clamp01(s.p);
  const again = Math.min(2, Math.max(0, s.drops - (s.chapter === 'drop' || s.chapter === 'peak' || s.chapter === 'outro' ? 1 : 0)));
  const v: State = Object.assign({}, GROOVE);
  if (s.chapter === 'intro') {
    // pitch dark: the lamps, an ember, the logo's edge. The panels stay off; the groove switches them on
    Object.assign(v, {
      speed: 0.3, hub: -3 * (1 - smooth01(p)), grid: 0, panel: 0, lampTo: lampDepth(p), lamp: 0.6, windows: 0.9 * smooth01((p - 0.45) / 0.55), heat: 0.12 + 0.2 * p * p,
      core: 0.16 + 0.3 * p * p, wave: 0.1 + 0.1 * p, steam: 0.1, jets: 0, sparks: 0, free: 1, gear: 0, gimbal: 0.12, haze: 0.45, face: 0.16 + 0.16 * p,
    });
  } else if (s.chapter === 'groove') {
    // it runs hotter and hotter, from the core up the shaft, until the breakdown cuts it off
    Object.assign(v, { climb: p, heat: 0.4 + 0.32 * p, core: 0.78 + 0.2 * p, steam: 0.08 + 0.3 * p, jets: 0.2 + 0.35 * p, sparks: 0.25 + 0.3 * p, haze: 0.75 - 0.2 * p, gyro: gyroAt(s.beatsIn) });
  } else if (s.chapter === 'breakdown') {
    // we sink down the shaft to the core, and the cold comes over the dead blocks behind us
    const w = smooth01((p - 0.06) / 0.82);
    Object.assign(v, {
      dive: w, frost: smooth01((p - 0.05) / 0.85),
      speed: 0.2, hub: -4, grid: 0, panel: 0, lamp: 0.4, windows: 1 - 0.6 * w, heat: 0.3 + 0.05 * again + 0.14 * w, core: 0.9 + 0.25 * w, wave: 0, steam: 0.24, jets: 0,
      sparks: 0, free: 1, torch: 2.2, afloat: Math.min(1, 0.7 + 0.3 * again), gear: 0, gimbal: 0.07, haze: 0.62, face: 0.45, metal: 0.22 * again,
    });
  } else if (s.chapter === 'build') {
    const q = p * p;
    Object.assign(v, {
      speed: 0.3 + 2.4 * q, close: 6 * q, floor: 0.15 + 0.6 * p, hub: -4 * (1 - smooth01(p)), grid: p, panel: 0.7 + 0.5 * p, lamp: 0.5, windows: 0.8 - 0.5 * p, heat: 0.22 + 0.88 * p,
      core: 0.5 + 0.6 * q, wave: 0.15 + 0.9 * p, steam: 0.4 + 0.2 * p, jets: 0.3 + 0.7 * p, sparks: 0.15 + 0.85 * q, arcs: smooth01((p - 0.35) / 0.5),
      torch: 1.6 * (1 - smooth01(p * 2.5)), afloat: 0.7 * (1 - smooth01(p * 1.4)), gear: 0.5 + 0.5 * p, counter: 0.05 + (0.75 + 0.2 * again) * q,
      gimbal: 0.3 + 4.2 * q, haze: 0.75 - 0.35 * q, face: 0.38 + 0.2 * p, metal: 0.2 * again * (1 - p), shake: q, into: intoAt(p),
    });
  } else if (s.chapter === 'drop' || s.chapter === 'peak') {
    const hit = s.chapter === 'drop' ? 1 : 0;
    const step = stageOf(s);   // it runs further past its limits every 64 beats: hotter, faster, the gimbals another way
    Object.assign(v, {
      speed: 1.5 + 0.25 * again, floor: 0.95 * hit, big: 1 + 0.02 * again, panel: 0.8, lamp: 0.6, heat: 0.85 + 0.15 * hit, core: 0.6 + 0.1 * hit + 0.08 * step, wave: 1.15, open: 1, over: 1,
      metal: Math.min(0.85, 0.28 + 0.1 * again + 0.16 * step), steam: 0.1 + 0.08 * hit, jets: 0.45, sparks: 1, arcs: Math.min(1, 0.7 + 0.15 * again + 0.1 * step), gear: 1, stand: stretchOf(s) > 0 ? 1 : 0,
      counter: 0.16 + 0.08 * again + 0.08 * step, gimbal: 0.55 + 0.15 * step, haze: 0.2, face: 0.62, shake: 0.12,
    });
    if (s.chapter === 'peak') {
      const w = wayOf(s.beatsIn, whole), a = w.apart;
      // in the open: no lightning and no steam from walls that are gone, the bands click round less than half as far (their
      // blocks stand four times as close: a whole notch would look like a turn the other way)
      Object.assign(v, w, {
        hub: w.star, arcs: v.arcs * (1 - 0.3 * w.star) * (1 - a), jets: v.jets * (1 - a), sparks: 1 - 0.4 * a, gear: 1 - 0.6 * a, counter: v.counter * (1 - 0.5 * a),
        haze: v.haze * (1 - 0.5 * w.star + 1.2 * a), core: v.core * (1 - 0.25 * w.star + 0.15 * a),
      });
    }
  } else if (s.chapter === 'outro') {
    // the power goes for the last time, ring by ring into the core; what stays is the core, the hot metal and the steam
    const w = smooth01(p);
    Object.assign(v, {
      speed: 0.8 - 0.67 * w, free: 1, big: 1 - 0.4 * w, grid: 1 - w, dead: 0.2 + 0.5 * w, panel: 0.7 - 0.3 * w, lamp: 0.4 - 0.2 * w, windows: 0.4 - 0.2 * w,
      heat: 0.6 - 0.34 * w, core: 0.52 - 0.16 * w, wave: 0.5 - 0.3 * w, open: 1, over: 0.25 * (1 - smooth01(p * 2)), metal: 0.92 - 0.4 * w, steam: 0.8 - 0.15 * w,
      jets: 0.2 * (1 - w), sparks: 0.12 * (1 - w), arcs: 0, gear: 0.6 - 0.5 * w, counter: 0.1 * (1 - w), gimbal: 0.3 - 0.24 * w, haze: 0.24 - 0.08 * w,
      face: 0.5 - 0.16 * w,
    });
  }
  return v;
}

/** How deep the intro's lamps are on: from the frame's edge inwards in even steps on the screen (even in 1 / depth). */
function lampDepth(p: number): number { return Math.min(1, smooth01(p / 0.04) / (7.04 - 6.06 * p)); }

/** How fast each chapter's values are reached (a second): the drop hits, a breakdown sinks. */
const PACE: Readonly<Record<Chapter, number>> = { intro: 1.6, groove: 3, breakdown: 1.1, build: 3, drop: 11, peak: 2, outro: 1 };
/** In how many beats the panels' power runs the whole shaft when a chapter calls for it. */
const GRID_BEATS: Readonly<Record<Chapter, number>> = { intro: 3, groove: 2, breakdown: 5, build: 1.5, drop: 0.5, peak: 1, outro: 4 };

// Uniforms of this scene only (shared by its materials; the page's own are in U)
const M = {
  uZm: { value: 0 },                       // shaft distance mod LEN
  uZb: { value: 0 },                       // whole LEN laps (exact integer)
  uSpin: { value: 0 },                     // whole-shaft rotation (rad)
  uTurn: { value: new THREE.Vector2() },   // the even and the odd rings' own rotation on top of it
  uTwistDir: { value: 1 },
  uWave: { value: new THREE.Vector4(-60, 0, 0, 0) }, // front z, amplitude, bar accent, beat phase
  uChase: { value: 0 },
  uLevel: { value: new THREE.Vector3() },  // smoothed bass / mid / high
  uPulse: { value: 0 },
  uCalm: { value: 0 },                     // 1 deep in a breakdown
  uDropE: { value: 0 },
  uAper: { value: 0 },                     // near blocks reach further in
  uGlint: { value: -3 },                   // logo highlight sweep position
  uRingRot: { value: 0 },
  uArrive: { value: 0 },                   // the beat wave reaching the logo
  uSurge: { value: new THREE.Vector2(-100, 0) }, // phrase surge: front z (runs up the shaft), amplitude
  uCoreP: { value: new THREE.Vector3(0, 0, CORE_Z) },
  uCoreI: { value: 1 },
  uCoreL: { value: new THREE.Vector3() },  // core position in the logo's local space
  uLogoInv: { value: new THREE.Matrix4() },
  uCamWorld: { value: new THREE.Matrix4() },
  uProjInv: { value: new THREE.Matrix4() },
  uP1: { value: new THREE.Color() },       // main panel colour
  uP2: { value: new THREE.Color() },       // second panel colour
  uP3: { value: new THREE.Color() },       // accent (hot)
  uCore: { value: new THREE.Color() },
  uEdge: { value: new THREE.Color() },
  uHaze: { value: new THREE.Color() },
  uEmber: { value: new THREE.Color() },    // what hot metal glows in
  uPx: { value: 1 },
  uBeatN: { value: 0 },                    // integer beat count, for spark bursts
  uBeatM: { value: 0 },                    // the MUSIC's beat position (audio.beatPos) mod 1024: every beat pattern runs on it
  uPow: { value: new THREE.Vector4(POWER.REST, 0, 0, 1) }, // its own move: front, band, slam, beat light (see POWER)
  // the story's (State)
  uGrid: { value: new THREE.Vector4(POWER.REST, 0, 0, 1) },  // front (as uPow's), flare at it, failed share, panel level
  uLamp: { value: new THREE.Vector3(2, 0.7, 0) },            // how deep they are on, level, small windows
  uFlush: { value: new THREE.Vector2(-13, -5.2) },           // the blocks stand flush between these two depths
  uOver: { value: 0 },
  uMetal: { value: 0 },
  uTorch: { value: new THREE.Vector4(0, 0, -1, 0) },         // direction, level
  uShock: { value: new THREE.Vector2(-9, 0) },               // the drop's shock: how far from the core, amplitude
  uHeat: { value: 0.5 },
  uFlow: { value: 0 },                                       // the core's own clock: faster as it heats
  uOpen: { value: 0 },
  uLive: { value: 1 },                                       // the intensity it plays at
  uBurst: { value: 0 },                                      // the drop's own bang, at the core
  uClimb: { value: 0 },                                      // the heat's front, 0 at the core to 1 at our end
  uFrost: { value: 0 },
  uEclipse: { value: 0 },
  uGyro: { value: 0 },
  uGrip: { value: 0 },                                       // the held breath before a drop: dark but for the core's rim
  uHubZ: { value: 0 },
  uStar: { value: new THREE.Vector2(1, 0) },                 // the core as a star: its size (1: the ball), how far it is one
  uApart: { value: 0 },                                      // the shaft come apart: 0 whole (exactly), 1 its rings round the star
  uRoll: { value: 0 },                                       // how far the two that swing over have stayed behind the others' turning
  uSwing: { value: new THREE.Vector4(0, 1.57, 1.57, 0) },    // the two narrowest bands: how far they have swung over, the lean of each before the logo, and their axis there
  uAir: { value: new THREE.Vector4(0, 0, 0, 0) },            // steam, jets, haze, light shafts
  uSparks: { value: 0 },
  uArcs: { value: 0 },
  uLoose: { value: new THREE.Vector2(0, 99) },               // loose parts afloat; beats since the drop's burst
  uLogoK: { value: new THREE.Vector4(0.5, 1, 0, 1) },        // face light, edge light, heat, scale
  uHulkM: { value: new THREE.Matrix4() },                    // the block adrift in a long breakdown
  uHulkInv: { value: new THREE.Matrix4() },
  uHulkOn: { value: 0 },
  uShade: { value: 1 },                                      // what it leaves of the lens flare as it covers the core
  uGimM: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
  uGimR: { value: new THREE.Vector3(1.9, 2.22, 2.54) },
  uGimA: { value: new THREE.Vector3() },
};

const GLSL_MACHINE = GLSL_COMMON + /* glsl */ `
uniform float uBeatM, uZm, uZb, uSpin, uTwistDir, uChase, uPulse, uCalm, uDropE, uAper, uGlint, uRingRot, uArrive, uCoreI, uPx, uBeatN;
uniform float uRoll, uApart, uOver, uMetal, uHeat, uFlow, uOpen, uHubZ, uSparks, uArcs, uGrip, uLive, uBurst, uClimb, uFrost;
uniform vec4 uWave;
uniform vec2 uSurge, uTurn, uFlush, uShock, uLoose, uStar;
uniform vec3 uLevel, uCoreP, uCoreL, uP1, uP2, uP3, uCore, uEdge, uHaze, uEmber, uLamp;
uniform mat4 uLogoInv;
uniform vec4 uPow, uGrid, uTorch, uAir, uLogoK, uSwing;
const float SP = ${SP.toFixed(1)}, NR = ${NR.toFixed(1)}, SLEN = ${LEN.toFixed(1)}, PER = ${PER.toFixed(1)};
const float PW = ${POWER.W.toFixed(3)}, PJ = ${POWER.J.toFixed(3)};
const float PNEAR = ${POWER.NEAR.toFixed(2)}, PFAR = ${POWER.FAR.toFixed(2)};
const float RING_Z = ${RING_Z.toFixed(2)}, HINGE = ${HINGE.toFixed(2)}, ARMS = ${ARMS.toFixed(1)};
const float NPER = 4096.0;               // ring ids repeat: travel wraps at 4096 beats = 4096 rings
const float TW = TAU * 78.0 / NPER;      // mean twist per ring (whole turns over NPER rings)
const float TWW = TAU * 40.0 / NPER;     // the twist rate itself drifts along the shaft
const float TA = 2.3;
const float FOGK = 0.042;

float twist(float n) { return uTwistDir * (n * TW + TA * sin(n * TWW)); }
// a ring's whole rotation: the helix, the shaft's spin, and its own (neighbours turn against each other)
float ringAng(float n) { return twist(n) + uSpin + (mod(n, 2.0) < 0.5 ? uTurn.x : uTurn.y); }
vec4 blockHash(float n, float k) {
  float nm = mod(n, NPER);
  return vec4(hash21(vec2(nm, k)), hash21(vec2(nm + 17.31, k * 1.7 + 3.1)),
              hash21(vec2(k + 5.13, nm * 0.371 + 9.7)), hash21(vec2(nm * 1.31 + 2.9, k + 11.3)));
}
mat3 turnAbout(vec3 ax, float a) {
  float c = cos(a), s = sin(a), t = 1.0 - c;
  return mat3(t * ax.x * ax.x + c, t * ax.x * ax.y + s * ax.z, t * ax.x * ax.z - s * ax.y,
              t * ax.x * ax.y - s * ax.z, t * ax.y * ax.y + c, t * ax.y * ax.z + s * ax.x,
              t * ax.x * ax.z + s * ax.y, t * ax.y * ax.z - s * ax.x, t * ax.z * ax.z + c);
}
// The shaft come apart: how one of its eight bands is turned (go: how far it has gone out to its place). The two
// narrowest swing over, and then roll by right before the letters.
mat3 bandTurn(float band, float go) {
  float dir = ${BANDS.AXIS.toFixed(2)} * sin(band * 0.4 + 0.07 * uTime);
  float lean = ${BANDS.LEAN.toFixed(3)} + ${BANDS.MORE.toFixed(3)} * band + ${BANDS.SWAY.toFixed(3)} * sin(0.09 * uTime + band * 0.4);
  if (band > 5.5) { dir = mix(dir, uSwing.w, uSwing.x); lean = mix(lean, band > 6.5 ? uSwing.y : uSwing.z, uSwing.x); }
  return turnAbout(vec3(cos(dir), sin(dir), 0.0), go * lean);
}
float hash31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0)), f.x), f.y), f.z);
}
float fbm3(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.03 + 7.1) * 0.29 + vnoise(p * 4.1 + 3.7) * 0.16; }
// hueOf: the colour at full strength (for thin glowing edges). normCol: the same hue with its
// luminance capped, so a white or pale palette lights the scene no harder than a saturated one
// the logo's coverage at full resolution: its lookups sit at jittered spots or on a
// stepped LED grid, whose screen derivatives would otherwise pick a blurred mip
float logoLod(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, 0.0).r;
}
vec3 hueOf(vec3 c) { return c / max(max(c.r, max(c.g, c.b)), 0.02); }
vec3 normCol(vec3 c) { vec3 n = hueOf(c); return n * min(1.0, 0.36 / max(dot(n, vec3(0.2126, 0.7152, 0.0722)), 0.01)); }
// hot metal: a deep glow that brightens to the panels' colour, never to white
vec3 ember(float x) { float y = 1.0 - exp(-max(x, 0.0)); y *= y; return normCol(uEmber) * y * 0.34 + hueOf(uEmber) * y * y * 0.42; }
// How far a depth is from the core: 0 at it, 1 at both ends of what the camera sees of the shaft
float awayAt(float z) { return min(z > uCoreP.z ? (z - uCoreP.z) / (PNEAR - uCoreP.z) : (uCoreP.z - z) / (uCoreP.z - PFAR), 1.0); }
// Its own move (POWER in the code): how far the piece of the machine at z, whose turn in the spiral is jit, runs:
// 1 as usual (exactly, while no move plays), 0 shut down. The front runs between the shaft's two ends and the core.
float powerAt(float z, float jit) { return clamp((uPow.x - awayAt(z) - jit) / PW, 0.0, 1.0); }
// The story's grid, the same way: its front (exactly 1 behind it at rest), and the panels that have failed (by hash)
float gridAt(float z, float jit, float h) {
  return clamp((uGrid.x - awayAt(z) - jit) / PW, 0.0, 1.0) * clamp((0.1 + 0.9 * h - uGrid.z) / 0.1, 0.0, 1.0);
}
// The small lamps: on down to a depth, flaring as they catch
float lampAt(float z, float h) {
  float d = uLamp.x * 1.12 - clamp(-z / 44.0, 0.0, 1.0) - 0.02 * h * uLamp.x;
  return clamp(d / 0.008, 0.0, 1.0) * uLamp.y * mix(1.0, 0.3, smoothstep(-6.0, -2.5, z)) * (1.0 + 1.6 * (1.0 - smoothstep(0.0, 0.03 + 0.2 * uLamp.x, d)) * (1.0 - smoothstep(0.8, 1.0, uLamp.x)));
}
// The heat that climbs from the core up the shaft: how hot it makes what stands at z (0 where it has not come yet)
float climbAt(float z) { return min(uClimb * 5.0, 1.0) * smoothstep(0.0, 0.22, uClimb * 1.25 - awayAt(z)); }
// The shock of a drop (and of each bar after it): a ring of force running away from the core
float shockAt(float z) { float d = abs(z - uCoreP.z) - uShock.x; return uShock.y * exp(-d * d * (d > 0.0 ? 1.6 : 0.22)); }
// a module's turn: round each ring like a clock hand, a little further round on each ring (a helix down the shaft)
// (56 / 4096 of a turn a ring: whole turns over the NPER rings, so the order repeats exactly where the ids do)
float powerJit(float nm, float k, vec4 h) { return PJ * (0.85 * fract(k / PER + nm * 0.013671875) + 0.15 * h.z); }
// Panel light of one module (colour * level), from its hash and where it is in the shaft
vec3 blockLight(float n, float k, float z, vec4 h) {
  if (h.x < 0.1) return vec3(0.0);
  float lit = h.y > 0.42 ? 1.0 : 0.05;
  vec3 c = h.w < 0.62 ? uP1 : h.w < 0.88 ? uP2 : uP3;
  c = normCol(c);
  // the beat's wave of light running down the shaft (sharp front, glowing wake)
  // (come apart, it runs the other way: out of the star, from the narrowest band to the widest)
  float dz = z + uApart * (-60.0 - 2.0 * z) - uWave.x;
  float wave = uWave.y * (dz > 0.0 ? exp(-dz * 0.3) : exp(dz * 1.6));
  // chase lights running down the spiral rows
  float nm = mod(n, NPER);
  // its own move and the story's grid: the panel dies (or comes on) as a front passes, flaring as it goes
  float jit = powerJit(nm, k, h);
  float mv = powerAt(z, jit), gr = gridAt(z, jit, h.y);
  float pw = mv * gr;
  float flare = uPow.y * mv * (1.0 - mv) * 4.0 * (0.25 + 0.75 * gr) + uGrid.y * gr * (1.0 - gr) * 4.0 * mv;
  float ch = fract(nm * 0.0625 - uChase + k * 0.1875);
  float chase = smoothstep(0.88, 0.97, ch) * (1.0 - uCalm * 0.8);
  // slow breathing in breakdowns
  float breath = 0.5 + 0.5 * sin(uBeatM * TAU / 8.0 + nm * 0.21 + k * 0.4);
  float base = mix(0.28, 0.18 + 0.36 * breath, uCalm);
  // the phrase's surge: one bright ring racing up the shaft towards the camera
  float ds = z - uSurge.x;
  float surge = uSurge.y * exp(-ds * ds * 0.12);
  float lvl = lit * (base + uLevel.y * 0.25) + wave * (1.4 + uWave.z) * (0.4 + lit) + chase * 1.1 + uDropE * 0.5 * lit + surge * (1.2 + lit)
    + shockAt(z) * (0.8 + lit);
  vec3 wc = mix(c, normCol(uP3), clamp(uWave.z * 0.6 * wave + surge, 0.0, 1.0));
  // the light gathers towards the logo: the big blocks at the edges of the frame stay calmer
  float toLogo = mix(0.42, 1.0, 1.0 - smoothstep(-9.0, -1.5, z));
  return wc * (lvl * pw * uGrid.w + flare * (1.0 + lit)) * toLogo;
}
// Light from the shaft's own panels, seen along ray P + tR (cheap analytic reflection)
vec3 panelSeen(vec3 H, float blur) {
  float u = uZb * SLEN + uZm - H.z;
  float n = floor(u / SP + 0.5);
  float v = u / SP - n;
  float ang = atan(H.y, H.x) - ringAng(n);
  float kf = ang / (TAU / PER);
  float k = floor(kf + 0.5);
  float w = kf - k;
  k = mod(k, PER);
  vec4 h = blockHash(n, k);
  float zr = uZb * SLEN + uZm - n * SP;
  float b = 0.06 + blur;
  float win = (1.0 - smoothstep(0.32 - b, 0.32 + b, abs(w))) * (1.0 - smoothstep(0.34 - b, 0.34 + b, abs(v)));
  return blockLight(n, k, zr, h) * win;    // zr is the ring's own z, the z BLOCK_VS lights it at
}
vec3 envRefl(vec3 P, vec3 R, float rough) {
  vec3 c = vec3(0.0);
  vec3 Lc = uCoreP - P;
  float dc = length(Lc);
  float cs = max(dot(R, Lc / max(dc, 1e-4)), 0.0);
  c += normCol(uCore) * uCoreI * pow(cs, mix(300.0, 18.0, rough)) * mix(3.0, 0.8, rough) * 6.0 / (6.0 + dc * dc * 0.15);
  float a = dot(R.xy, R.xy), RC = 5.9 + 1.45 * uOver;   // the panels' radius: the overload throws them back
  if (a > 1e-4) {
    float b = dot(P.xy, R.xy), cc = dot(P.xy, P.xy) - RC * RC;
    float disc = b * b - a * cc;
    if (disc > 0.0) {
      float t = (-b + sqrt(disc)) / a;
      if (t > 0.0) c += panelSeen(P + R * t, rough * 0.5 + t * 0.012) * exp(-t * FOGK * 1.5) * (1.0 - uApart);
    }
  }
  return c;
}
// Lighting of the dark machined metal
vec3 shadeMetal(vec3 P, vec3 N, vec3 V, vec3 alb, float rough, float specK) {
  vec3 Lv = uCoreP - P;
  float d2 = dot(Lv, Lv);
  vec3 L = Lv * inversesqrt(max(d2, 1e-6));
  float ndl = max(dot(N, L), 0.0);
  vec3 Hv = L + V;
  vec3 Hh = Hv * inversesqrt(max(dot(Hv, Hv), 1e-8));
  float sp = pow(max(dot(N, Hh), 0.0), mix(160.0, 14.0, rough)) * mix(3.0, 0.5, rough);
  vec3 core = normCol(uCore) * uCoreI * 3.0 * (1.0 + 4.0 * uApart) / (1.0 + d2 * 0.06);   // (come apart, a star lights the bands)
  // the beat wave is a ring of light on the axis
  vec3 Lw = vec3(0.0, 0.0, uWave.x) - P;
  float dw2 = dot(Lw, Lw);
  float ndw = max(dot(N, Lw * inversesqrt(max(dw2, 1e-6))), 0.0);
  vec3 wl = normCol(uP1) * uWave.y * 1.05 / (1.0 + dw2 * 0.25);
  float fres = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0);
  vec3 env = envRefl(P, reflect(-V, N), rough);
  vec3 amb = normCol(uHaze) * 0.02;
  // the camera's own lamp: a soft cone, where it points
  float dt2 = dot(P - cameraPosition, P - cameraPosition);
  float cone = smoothstep(0.72, 0.96, dot(-V, uTorch.xyz));
  float nv = max(dot(N, V), 0.0);
  vec3 torch = mix(normCol(uEdge), vec3(0.36), 0.5) * uTorch.w * cone * 9.0 * smoothstep(-6.0, 22.0, dt2) / (1.0 + dt2 * 0.055);
  vec3 lit = alb * (core * ndl + wl * ndw + amb + torch * nv) + torch * pow(nv, mix(60.0, 8.0, rough)) * 0.012;
  return lit + mix(0.02, 0.32, fres) * (1.0 - 0.55 * rough) * specK * (env + core * sp * 0.45);
}
vec3 fogIt(vec3 col, float dist) {
  float f = exp(-dist * FOGK * (1.0 - 0.6 * uApart));   // (come apart, we look at it from further off)
  return col * f + normCol(uHaze) * (1.0 - f) * 0.015;
}
`;

// ---------------------------------------------------------------------------
// The module: one machined block, built once. Local frame: x across the shaft wall,
// y outwards from the inner face (y = 0), z along the shaft. aPart: 0 metal, 1 panel,
// 2 light strip. aGrp: optional detail groups, switched per block in the shader.
function piece(g: THREE.BufferGeometry, part: number, grp: number, x: number, y: number, z: number, panelUv = false): THREE.BufferGeometry {
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
  g.setAttribute('aGrp', new THREE.Float32BufferAttribute(new Float32Array(n).fill(grp), 1));
  if (panelUv) {
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < n; i++) {
      uv.setXY(i, (p.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (p.getZ(i) - bb.min.z) / (bb.max.z - bb.min.z));
    }
  }
  return g;
}

/** Concatenate geometries (indexed or not) that carry the same attributes. */
function merge(parts: THREE.BufferGeometry[], names: string[]): THREE.BufferGeometry {
  let vCount = 0, iCount = 0;
  parts.forEach((g) => { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; });
  const size = names.map((nm) => parts[0].getAttribute(nm).itemSize);
  const arrays = names.map((nm, j) => new Float32Array(vCount * size[j]));
  const index = new Uint32Array(iCount);
  let vo = 0, io = 0;
  parts.forEach((g) => {
    names.forEach((nm, j) => arrays[j].set(g.getAttribute(nm).array as Float32Array, vo * size[j]));
    const cnt = g.attributes.position.count;
    const ix = g.index;
    if (ix) { for (let i = 0; i < ix.count; i++) index[io + i] = ix.getX(i) + vo; io += ix.count; }
    else { for (let i = 0; i < cnt; i++) index[io + i] = i + vo; io += cnt; }
    vo += cnt;
    g.dispose();
  });
  const out = new THREE.BufferGeometry();
  names.forEach((nm, j) => out.setAttribute(nm, new THREE.BufferAttribute(arrays[j], size[j])));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

function moduleGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const rb = (w: number, h: number, d: number, r: number, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, r);
  const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  // body and the glowing face, framed by two lips
  P.push(piece(rb(2.0, 2.6, 1.72, 0.09, 2), 0, 0, 0, 1.3, 0));
  P.push(piece(bx(1.42, 0.05, 1.34), 1, 0, 0, -0.012, 0, true));
  P.push(piece(rb(0.22, 0.34, 1.66, 0.05), 0, 0, -0.84, -0.08, 0));
  P.push(piece(rb(0.22, 0.34, 1.66, 0.05), 0, 0, 0.84, -0.08, 0));
  // every module's own small lamp, caged on its lip (LAMP_AT in BLOCK_VS)
  P.push(piece(bx(0.13, 0.07, 0.2), 3, 0, 0.84, -0.275, 0.5));
  for (const z of [0.36, 0.64]) P.push(piece(bx(0.2, 0.13, 0.045), 0, 0, 0.84, -0.29, z));
  // 1: a grille of fins in front of the light
  for (let i = 0; i < 7; i++) P.push(piece(bx(1.46, 0.07, 0.05), 0, 1, 0, -0.07, -0.57 + i * 0.19));
  // 2: a cover over half the face, with a light strip on its edge
  P.push(piece(rb(1.46, 0.2, 0.62, 0.04), 0, 2, 0, -0.1, 0.36));
  P.push(piece(bx(1.3, 0.03, 0.05), 2, 2, 0, -0.205, 0.04));
  // 3: two pipes along the face, with clamps
  for (const x of [-0.5, 0.5]) {
    const pipe = new THREE.CylinderGeometry(0.075, 0.075, 1.9, 10, 1);
    pipe.rotateX(Math.PI / 2);
    P.push(piece(pipe, 0, 3, x, -0.16, 0));
    for (const z of [-0.6, 0.6]) P.push(piece(bx(0.2, 0.12, 0.08), 0, 3, x, -0.2, z));
  }
  // 4: bolts and a status strip on the lips
  for (const x of [-0.84, 0.84]) {
    for (const z of [-0.72, 0.72]) P.push(piece(bx(0.14, 0.1, 0.14), 0, 4, x, -0.28, z));
    P.push(piece(bx(0.05, 0.02, 0.8), 2, 4, x, -0.255, -0.2));
  }
  // 5: a raised housing on one side, with its own lamp
  P.push(piece(rb(0.56, 0.5, 0.86, 0.06), 0, 5, 0.52, -0.25, -0.32));
  P.push(piece(bx(0.36, 0.03, 0.12), 2, 5, 0.52, -0.505, -0.32));
  // 6: a catwalk along the face: a deck, posts and a rail (what makes a dead block read as big as a house)
  P.push(piece(bx(0.34, 0.025, 1.7), 0, 6, -0.5, -0.22, 0));
  for (let i = 0; i < 6; i++) P.push(piece(bx(0.018, 0.17, 0.018), 0, 6, -0.35, -0.315, -0.8 + i * 0.32));
  P.push(piece(bx(0.02, 0.02, 1.7), 0, 6, -0.35, -0.4, 0));
  P.push(piece(bx(0.012, 0.012, 1.7), 0, 6, -0.35, -0.32, 0));
  return merge(P, ['position', 'normal', 'uv', 'aPart', 'aGrp']);
}

// ---------------------------------------------------------------------------
const BLOCK_VS = GLSL_MACHINE + /* glsl */ `
#ifdef HULK
uniform mat4 uHulkM;
const vec2 aInst = vec2(0.0, 7.0);
#else
attribute vec2 aInst;
#endif
attribute float aPart, aGrp;
varying vec3 vW, vN, vLoc, vLN, vEmit;
varying vec2 vUv;
varying vec4 vH;
varying float vPart, vRing;
flat varying vec3 vPow;    // per module: its power (the move's and the grid's), the move's alone with the dark's breath, the climbing heat
flat varying vec4 vLamp;   // per module: where its small lamp is (local), and how bright
void main() {
  float r = aInst.x, k = aInst.y;
  float z0 = -mod(r * SP - uZm, SLEN);
  float n = r + NR * (uZb - floor((r * SP - uZm) / SLEN));
#ifdef HULK
  n = 47.0;
#endif
  float nm = mod(n, NPER);
  vec4 h = blockHash(n, k);
#ifdef HULK
  h = vec4(0.7, 0.62, 0.1, 0.4);   // a light box with a turbine, long dead
  z0 = uHulkM[3].z;                // where it is: its power, its lamp and its breath are of that place
#endif
  // optional detail groups
  float on = 1.0;
  if (aGrp > 0.5) {
    float g = hash21(vec2(nm * 0.73 + aGrp * 13.1, k * 2.3 + aGrp));
    float want = aGrp < 1.5 ? 0.7 : aGrp < 2.5 ? 0.78 : aGrp < 3.5 ? 0.8 : aGrp < 4.5 ? 0.45 : aGrp < 5.5 ? 0.82 : 0.66;
    on = step(want, g);
    if (aGrp > 0.5 && aGrp < 1.5 && h.z * 6.0 >= 4.0 && h.z * 6.0 < 5.0) on = 0.0; // never hide the logo marquee
  }
  if (h.x < 0.1 || on < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // how far the block reaches in: flush (r 6.0, greebles to 5.42) around the logo and the hub (uFlush), whose
  // ring reaches r 5.29; free near the camera and far down the shaft
  float nearF = smoothstep(uFlush.y, uFlush.y + 2.5, z0);
  float farF = 1.0 - smoothstep(uFlush.x - 3.0, uFlush.x, z0);
  float reach = h.y * 0.35 + step(0.84, h.z) * 0.4;
  reach = min(reach, nearF * (0.8 + 0.9 * uAper) + farF * 0.35) + nearF * uAper * 0.5 * step(0.5, h.w);
  // the overload has thrown the blocks back, each its own way, and the shock throws them again
  float rin = 6.0 - reach + uOver * (1.2 + 0.5 * h.z) + 1.1 * shockAt(z0) * (0.5 + h.w);
  // its own move: a module that is shut down is drawn back into the wall, behind it (it punches home past its
  // place and settles on a drop's slam: an ease that overshoots by uPow.z); exactly in place while no move plays
  float jit = powerJit(nm, k, h);
  float pw = powerAt(z0, jit);
  float pe = pw - 1.0;
  float mech = 1.0 + (uPow.z + 1.0) * pe * pe * pe + uPow.z * pe * pe;
  rin += (9.3 - rin) * (1.0 - mech);
  float gr = gridAt(z0, jit, h.y);
#ifdef HULK
  gr = 0.0;                        // torn off the grid
#endif
  // a block kicks as the power reaches it
  rin -= 0.35 * uGrid.y * gr * (1.0 - gr) * 4.0;
  // in the dark the lamps swell with the core's breath, a wave that leaves it and runs out along the shaft
  float slow = 0.5 + 0.5 * sin(uBeatM * TAU / 8.0 - awayAt(z0) * TAU * 1.25);
  slow = mix(1.0, 0.3 + 1.1 * slow * slow, uCalm);
  vPow = vec3(pw * gr, pw * slow, climbAt(z0) * pw);
  float ang = k * (TAU / PER) + ringAng(n);
  vec2 er = vec2(cos(ang), sin(ang));
  vec2 et = vec2(er.y, -er.x);   // (et, er, z) right-handed: det +1, so the modules are not drawn inside out
  vec3 sc = vec3(0.82 + 0.26 * h.w, 0.85 + 0.3 * h.y, 1.0);
  vec3 lp = position * sc;
  // its own move: a module drawn back also folds over like a flap (about its middle, across the shaft; half one
  // way, half the other); exactly upright while no move plays (the turn is added as a change: + 0 at rest)
  float tilt = (1.0 - mech) * (h.w < 0.5 ? 1.1 : -1.1);
  float th = sin(0.5 * tilt);
  float ct = -2.0 * th * th, st = sin(tilt);   // cos(tilt) - 1, written so that it is exactly 0 at rest
  vec3 lq = lp;
  lq.yz += vec2((lp.y - 1.3) * ct - lp.z * st, (lp.y - 1.3) * st + lp.z * ct);
  vec3 w = vec3(et * lq.x + er * (rin + lq.y), z0 + lq.z);
  vec3 ln = normal / sc;
  ln.yz += vec2(ln.y * ct - ln.z * st, ln.y * st + ln.z * ct);
  vN = normalize(vec3(et * ln.x + er * ln.y, ln.z));
  vW = w;
  vLoc = lp;
  vLN = normal;
  vUv = uv;
  vH = h;
  vPart = aPart;
  vRing = nm;
  vEmit = blockLight(n, k, z0, h);
#ifndef HULK
  // the shaft come apart: four neighbouring rings close up into one band, and eight bands hang round the star, each at
  // its own tilt, the nearest to us the widest. What was nearest to the star goes first
  if (uApart > 0.0) {
    float rank = floor(-z0 / SP), band = floor(rank * 0.25);
    float go = clamp(uApart * 1.5 - 0.5 * awayAt(z0), 0.0, 1.0);
    go *= go * (3.0 - 2.0 * go);
    float R = ${BANDS.OUT.toFixed(2)} - ${BANDS.STEP.toFixed(2)} * band, big = mix(1.0, ${BANDS.SIZE.toFixed(4)} * R, go);
    // (the helix goes out of a band: its blocks stand in even steps, the neighbours' between them)
    float a2 = ang - go * (mod(twist(n) + PI / PER, TAU / PER) - PI / PER - mod(floor(rank * 0.5), 2.0) * TAU / PER * 0.25);
    if (band > 5.5) a2 += go * uRoll;
    er = vec2(cos(a2), sin(a2)); et = vec2(er.y, -er.x);
    // the two that swing over turn their blocks round as they come: their lit faces look at us
    if (band > 5.5) {
      float f = PI * uSwing.x * go, cf = cos(f), sf = sin(f);
      lq.yz = vec2(1.3, 0.0) + vec2((lq.y - 1.3) * cf - lq.z * sf, (lq.y - 1.3) * sf + lq.z * cf);
      ln.yz = vec2(ln.y * cf - ln.z * sf, ln.y * sf + ln.z * cf);
    }
    vec3 q = vec3(et * lq.x * big + er * (mix(rin, R, go) + lq.y * big * (1.0 - 0.65 * go)), lq.z * big * (1.0 + 0.35 * go));
    mat3 T = bandTurn(band, go);
    w = T * q + vec3(0.0, 0.0, mix(z0, uCoreP.z, go));
    vN = normalize(T * vec3(et * ln.x + er * ln.y, ln.z));
    vW = w;
    vEmit *= band > 5.5 ? mix(1.0 + 2.2 * go, 0.09, smoothstep(0.0, 0.45, uSwing.x)) : 1.0 + 2.2 * go;   // (so near to us their meters and running lights are a wall that twitches with the sound: they burn low)
  }
#endif
#ifdef HULK
  w = (uHulkM * vec4(lp - vec3(0.0, 1.3, 0.0), 1.0)).xyz;
  vN = normalize(mat3(uHulkM) * (normal / sc));
  vW = w;
  vEmit = vec3(0.0);
#endif
  vLamp = vec4(vec3(0.84, -0.33, 0.5) * sc, lampAt(z0, h.w) * pw * slow * (1.0 - 0.75 * step(0.72, h.w) * smoothstep(0.7, 1.0, uLamp.x)));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const BLOCK_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc, vLN, vEmit;
varying vec2 vUv;
varying vec4 vH;
varying float vPart, vRing;
flat varying vec3 vPow;    // per module: its power (the move's and the grid's), the move's alone with the dark's breath, the climbing heat
flat varying vec4 vLamp;   // per module: where its small lamp is (local), and how bright

float aaStep(float e, float x) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }
// the same with a width given (for a fract'ed coordinate: fwidth across its wrap is ~1 and bled a line)
float aaStepW(float e, float x, float w) { w = w * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }
float panelPattern(vec2 q, vec4 h, float n, float up, out float detail) {
  float t = floor(h.z * 6.0);
  vec2 fw = fwidth(q);
  detail = clamp(1.6 - max(fw.x, fw.y) * 22.0, 0.0, 1.0);
  float edge = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
  float frame = 1.0 - smoothstep(0.0, 0.07, edge);
  float p;
  if (t < 1.0) {                       // lightbox
    p = 0.32 + 0.15 * sin(q.y * 3.14159) + 0.65 * frame;
    if (h.x > 0.5) {                   // some hold a turbine: blades in front of the light, a quarter turn a beat
      vec2 c = (q - 0.5) * 2.0;
      float r = length(c), a = atan(c.y, c.x + 1e-5) + uBeatM * TAU / 4.0 * (h.w < 0.5 ? 1.0 : -1.0);
      float bl = abs(fract(a / TAU * 7.0 + r * 0.35) - 0.5) * 2.0;
      float blade = smoothstep(0.42, 0.5, bl) * smoothstep(0.2, 0.26, r) * (1.0 - smoothstep(0.84, 0.88, r));
      float hoop = smoothstep(0.86, 0.9, r) * (1.0 - smoothstep(0.93, 0.97, r));
      p = blade * (0.55 + 0.5 * r) + hoop * 1.1 + 0.05;
    }
  } else if (t < 2.0) {                // level meter, bars across the panel
    float rows = 8.0;
    float i = floor(q.y * rows), f = fract(q.y * rows);
    float band = h.w < 0.33 ? uLevel.x : h.w < 0.66 ? uLevel.y : uLevel.z;
    float lvl = clamp(band * 0.9 + 0.12 * sin(uBeatM * PI + n), 0.0, 1.0) * mix(1.0, 0.5, uCalm);
    float onb = step(i / rows, lvl);
    float fwr = fwidth(q.y * rows);
    float bar = aaStepW(0.18, f, fwr) * (1.0 - aaStepW(0.82, f, fwr)) * aaStep(0.06, q.x) * (1.0 - aaStep(0.94, q.x));
    p = bar * (0.12 + 1.1 * onb * (0.7 + 0.3 * i / rows));
  } else if (t < 3.0) {                // LED matrix, twinkling with the highs
    vec2 g = q * vec2(6.0, 7.0);
    vec2 id = floor(g), fp = fract(g) - 0.5;
    float dm = 1.0 - smoothstep(0.2, 0.34, length(fp));
    float blink = step(0.55 - 0.35 * uLevel.z, hash21(id + vec2(mod(n, 97.0), floor(uBeatM * 4.0))));
    p = dm * (0.1 + 1.1 * blink);
  } else if (t < 4.0) {                // a tube with dashes running down the shaft
    float tx = (q.x - 0.5) * 7.0;
    float tube = exp(-tx * tx);
    float dash = smoothstep(0.35, 0.5, fract(q.y * 2.0 + uBeatM * 2.0)) * (1.0 - smoothstep(0.85, 1.0, fract(q.y * 2.0 + uBeatM * 2.0)));
    p = tube * (0.45 + 0.9 * dash) + 0.1 + 0.3 * frame;
  } else if (t < 5.0) {                // the logo, scrolling as an LED marquee
    // the right way round on every wall (local x runs along et), turned 180 degrees where it would
    // otherwise stand on its head (up: -N.x, > 0 where the face's text-up points to the world's up)
    vec2 qm = up > 0.0 ? vec2(1.0 - q.x, q.y) : vec2(q.x, 1.0 - q.y);
    float turn = smoothstep(0.08, 0.3, abs(up));   // dark through the turn at 12 and 6 o'clock
    vec2 g = vec2(qm.y * 34.0 + uBeatM * 3.625, qm.x * 9.0);   // 58/16 columns a beat: whole laps of 58 over 1024 beats
    vec2 id = floor(g), fp = fract(g) - 0.5;
    float col = mod(id.x, 58.0);
    vec2 lp = vec2((col - 5.0) / 24.0 - 1.0, (id.y + 0.5) / 9.0 * 0.5 - 0.25);
    float lit = col > 4.0 && col < 54.0 ? logoLod(lp) : 0.0;
    float dm = 1.0 - smoothstep(0.24, 0.42, length(fp));
    p = dm * (0.06 + 1.5 * step(0.4, lit) * turn);
  } else {                             // dark panel with status lights
    vec2 g = q * vec2(3.0, 5.0);
    vec2 id = floor(g), fp = fract(g) - 0.5;
    float s = hash21(id + mod(n, 53.0));
    float led = (1.0 - smoothstep(0.08, 0.16, length(fp * vec2(1.0, 0.6)))) * step(0.6, s) * (0.4 + 0.6 * step(0.5, fract(s * 7.0 + uBeatM * 0.5)));
    p = 0.05 + led * 2.0 + 0.25 * frame;
  }
  float avg = t < 1.0 ? 0.7 : t < 2.0 ? 0.35 : t < 3.0 ? 0.3 : t < 4.0 ? 0.35 : t < 5.0 ? 0.25 : 0.12;
  return mix(avg, p, detail);
}

// a seven-segment figure in the unit square (0 outside)
float digit(float d, vec2 p) {
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 0.0;
  vec2 a = abs(p - 0.5);
  float hx = step(a.x, 0.3), up = step(0.5, p.y), rt = step(0.5, p.x);
  float top = hx * step(0.86, p.y), mid = hx * step(abs(p.y - 0.5), 0.07), bot = hx * step(p.y, 0.14);
  float sd = step(0.32, a.x) * step(a.x, 0.5) * step(0.06, abs(p.y - 0.5)) * step(a.y, 0.44);
  float s = 0.0;
  if (d != 1.0 && d != 4.0) s = max(s, top);
  if (d != 0.0 && d != 1.0 && d != 7.0) s = max(s, mid);
  if (d != 1.0 && d != 4.0 && d != 7.0) s = max(s, bot);
  float ul = d != 1.0 && d != 2.0 && d != 3.0 && d != 7.0 ? 1.0 : 0.0;
  float ur = d != 5.0 && d != 6.0 ? 1.0 : 0.0;
  float ll = d == 0.0 || d == 2.0 || d == 6.0 || d == 8.0 ? 1.0 : 0.0;
  float lr = d != 2.0 ? 1.0 : 0.0;
  return max(s, sd * mix(mix(ll, lr, rt), mix(ul, ur, rt), up));
}
// paint on the metal: the block's number, the logo, or hazard stripes; x: paint, y: its brightness
vec2 paint(vec2 fc, vec3 an, float side) {
  float px = max(fwidth(fc.x), fwidth(fc.y));
  float clear = clamp(1.6 - px * 26.0, 0.0, 1.0);
  if (clear <= 0.0) return vec2(0.0);
  float kind = fract(vH.y * 17.3 + side * 0.37);
  if (an.z > 0.5 && kind < 0.55) {             // on the end that faces along the shaft: its number, big
    vec2 q = (vec2(fc.x * side, fc.y) - vec2(-0.62, 0.5)) / vec2(0.3, 0.5);
    float num = floor(mod(vRing, 100.0));
    float d = max(digit(floor(num / 10.0), q), digit(mod(num, 10.0), q - vec2(1.35, 0.0)));
    d = max(d, step(abs(q.x - 1.17), 1.35) * step(abs(q.y + 0.32), 0.05));
    return vec2(d * clear, 0.55);
  }
  if (an.x > 0.5 && kind < 0.4) {              // on a flank: the logo, stencilled
    vec2 q = vec2(-fc.x * side, fc.y - 1.15) / 0.68;   // (seen from outside, z runs to the left on the +x flank)
    return vec2(step(0.5, logoLod(q)) * clear, 0.5);
  }
  if (an.z > 0.5 && kind > 0.8 || an.x > 0.5 && kind > 0.86) {   // hazard stripes along the inner edge
    float w = fwidth(fc.x + fc.y) * 4.0 + 1e-3;
    float st = smoothstep(0.5 - w, 0.5 + w, abs(fract((fc.x + fc.y) * 4.0) - 0.5) * 2.0);
    return vec2(step(0.06, fc.y) * step(fc.y, 0.3) * st * clear, 0.5);
  }
  return vec2(0.0);
}

void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  vec3 col;
  // the small lamp's light on its own block
  vec3 dl = vLamp.xyz - vLoc;
  float dl2 = dot(dl, dl);
  vec3 lampC = normCol(uP3);
  float hot = uMetal + 0.95 * vPow.z;
  if (vPart > 0.5 && vPart < 1.5) {
    float detail;
    float p = panelPattern(vUv, vH, vRing, -N.x, detail);
    col = vEmit * p * 1.5;
    col += 0.25 * envRefl(vW, reflect(-V, N), 0.05);      // glass over the light
    // a dead panel under a lamp: the figure behind the glass, unlit
    col += shadeMetal(vW, N, V, vec3(0.015 + 0.05 * p), 0.3, 0.0) + lampC * vLamp.w * 0.05 * (0.2 + p) / (0.12 + dl2);
    col += ember(hot * (0.15 + 0.7 * vH.z * vH.z)) * 0.5;
    // frost on the dead glass, from its frame inwards
    float rime = uFrost * 1.25 - 1.6 * min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)) - 0.35 * vnoise(vec3(vUv * 9.0, vH.x * 40.0));
    col += mix(normCol(uEdge), vec3(0.36), 0.6) * 0.07 * smoothstep(0.0, 0.25, rime) * step(0.001, uFrost) * smoothstep(3.0, 8.0, length(vW - uCoreP));
  } else if (vPart > 2.5) {
    col = lampC * vLamp.w * 3.2;
  } else if (vPart > 1.5) {
    float blink = 0.5 + 0.5 * step(0.5, fract(vH.y * 9.0 + uBeatM * (0.5 + floor(vH.x * 3.0) * 0.5)));
    col = normCol(mix(uP3, uP2, step(0.5, vH.z))) * (0.5 + 1.6 * blink * (0.4 + uLevel.z)) * vPow.x * uGrid.w + vEmit * 0.5;
  } else {
    // machined panel seams on every face of the housing
    vec3 an = abs(vLN);
    vec2 fc = an.x > 0.5 ? vLoc.zy : an.y > 0.5 ? vLoc.xz : vLoc.xy;
    vec2 cell = fc * vec2(2.2, 2.6) + vH.xy * 3.0;
    vec2 sd = abs(fract(cell) - 0.5);
    vec2 fw = fwidth(cell);
    float gx = smoothstep(0.5 - fw.x * 1.5 - 1e-4, 0.5, sd.x), gy = smoothstep(0.5 - fw.y * 1.5 - 1e-4, 0.5, sd.y);
    float fine = clamp(1.5 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
    float groove = max(gx, gy) * fine;
    vec2 cid = floor(cell);
    float tone = hash21(cid + vH.zw * 7.0);
    // rivets in the corners of the seams' plates, worn edges, streaks of dirt
    vec2 rv = (abs(fract(cell) - 0.5) - 0.4) / vec2(2.2, 2.6);
    float near1 = clamp(2.0 - max(fw.x, fw.y) * 26.0, 0.0, 1.0);
    float rivet = (1.0 - smoothstep(0.012, 0.02, length(rv))) * near1;
    float worn = smoothstep(0.02, 0.25, 1.0 - max(an.x, max(an.y, an.z))) * step(0.35, hash21(floor(vLoc.xy * 23.0) + floor(vLoc.z * 19.0)));
    float dirt = near1 * (vnoise(vec3(fc * vec2(9.0, 2.0), vH.x * 50.0)) - 0.5);
    vec2 pt = paint(fc, an, an.x > 0.5 ? sign(vLN.x) : an.z > 0.5 ? sign(vLN.z) : 0.0);
    pt.x *= smoothstep(0.18, 0.5, vnoise(vec3(fc * 7.0, vH.z * 31.0)) + 0.12);
    vec3 alb = vec3(0.032, 0.035, 0.042) * (0.7 + 0.6 * tone + 0.7 * dirt) * (1.0 - groove * 0.8) * (1.0 + 1.6 * worn + 0.8 * rivet);
    alb = mix(alb, vec3(0.3) * pt.y, pt.x * 0.75);
    float rough = clamp(0.25 + 0.35 * tone - 0.15 * worn + 0.3 * pt.x, 0.1, 0.9);
    // frost: it starts at the seams and the edges and grows over the plates; the core keeps what is near it bare
    float ice = 0.0;
    if (uFrost > 0.001) {
      float grain = 0.6 * vnoise(vLoc * 2.2 + vH.xyz * 30.0) + 0.4 * vnoise(vLoc * 9.0 + vH.zxy * 30.0);
      ice = smoothstep(0.0, 0.2, uFrost * 1.3 - 0.85 * grain - 0.22 * (1.0 - groove) + 0.15 * worn) * smoothstep(3.0, 8.0, length(vW - uCoreP));
#ifdef HULK
      ice *= 0.2;   // it hangs dark between us and the core
#endif
      alb = mix(alb, mix(normCol(uEdge), vec3(0.36), 0.6) * (0.2 + 0.16 * grain), ice * 0.85);
      rough = mix(rough, 0.85, ice);
    }
    col = shadeMetal(vW, N, V, alb, rough, 1.0 - groove * 0.7);
    // it scatters what little light there is, and its crystals catch the camera's lamp
    float facing = max(dot(N, V), 0.0);   // (it keeps the blocks' shape: bright where it faces us, dark on the flanks)
    col += mix(normCol(uEdge), vec3(0.36), 0.6) * ice * (0.055 + 0.025 * tone) * (0.15 + 0.85 * facing * facing) * (1.0 - 0.6 * groove);
    if (ice > 0.0) col += vec3(0.8) * ice * near1 * step(0.985, hash31(floor(vLoc * 42.0) + vH.x * 91.0)) * uTorch.w * smoothstep(0.72, 0.96, dot(-V, uTorch.xyz)) / (1.0 + dist * dist * 0.06);
    // light spilling from the module's own panel onto its lips and fins
    float near = 1.0 - smoothstep(-0.05, 0.6, vLoc.y);
    col += vEmit * 0.22 * near * max(dot(N, -vec3(vW.xy / max(length(vW.xy), 1e-4), 0.0)), 0.15);
    // and from its small lamp
    float nl = 0.25 + 0.75 * max(dot(vLN, dl * inversesqrt(max(dl2, 1e-4))), 0.0);
    col += lampC * vLamp.w * nl * (alb * 6.0 + 0.03) * (1.0 - groove * 0.6) / (0.06 + dl2 * 1.4);
    // hot metal: hottest on the side of the shaft, darker in the seams, uneven
    float crust = vnoise(vLoc * 2.6 + vH.xyz * 40.0) * 0.65 + vnoise(vLoc * 7.0 + vH.zxy * 40.0) * 0.35;
    float field = hot * (0.1 + 1.2 * vH.z * vH.z * vH.z) * (0.35 + 0.75 * (1.0 - smoothstep(-0.3, 1.9, vLoc.y))) * (0.45 + 1.15 * smoothstep(0.3, 0.7, crust));
    col += ember(field * 1.25 + 0.25 * hot * groove);
    // tiny LEDs on the block's flanks, and in the dark small lit windows
    if (an.x > 0.5 || an.z > 0.5) {
      vec2 lg = vec2(fc.x * 6.0, vLoc.y * 3.0);
      vec2 lid = floor(lg), lf = fract(lg) - 0.5;
      float s = hash21(lid + vec2(mod(vRing, 61.0), vH.w * 50.0));
      float led = (1.0 - smoothstep(0.1, 0.2, length(lf))) * step(0.82, s) * step(0.0, vLoc.y) * step(vLoc.y, 1.2) * step(0.5, an.x);
      col += normCol(s > 0.91 ? uP3 : uP2) * led * (0.6 + 1.4 * uLevel.z) * fine * vPow.x;
      vec2 wg = vec2(fc.x * 15.0, vLoc.y * 9.0);
      vec2 wi = floor(wg), wf = abs(fract(wg) - 0.5);
      vec2 ww = fwidth(wg) + 1e-3;
      float ws = hash21(wi + vec2(mod(vRing, 47.0) * 3.0, vH.w * 90.0));
      float win = (1.0 - smoothstep(0.24, 0.24 + ww.x, wf.x)) * (1.0 - smoothstep(0.3, 0.3 + ww.y, wf.y)) * clamp(1.7 - max(ww.x, ww.y) * 1.6, 0.0, 1.0);
      float floorOn = step(0.62, hash21(vec2(wi.y, vH.z * 71.0)));
      win *= step(0.7, ws) * floorOn * step(0.1, vLoc.y) * step(vLoc.y, 2.3) * (0.5 + ws);
      col += normCol(ws > 0.93 ? uP2 : uP3) * win * uLamp.z * 0.9 * vPow.y;
    }
  }
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

// ---------------------------------------------------------------------------
// Outer wall: deep machinery seen through the gaps between modules; in the overload a wall of running plasma
const WALL_VS = /* glsl */ `
uniform float uApart;
varying vec3 vW, vAt;   // its place in the shaft, and where it stands: it draws far back as the shaft comes apart
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  w.xyz += (w.xyz - vec3(0.0, 0.0, ${CORE_Z.toFixed(1)})) * 5.0 * smoothstep(0.0, 0.6, uApart);
  vAt = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WALL_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vAt;
void main() {
  float u = uZb * SLEN + uZm - vW.z;
  float nc = u / SP;
  float ang = atan(vW.y, vW.x) - twist(nc) * 0.5 - uSpin;
  vec2 q = vec2(ang / TAU * 48.0, u);
  vec2 id = floor(q), f = fract(q);
  float hh = hash21(vec2(mod(id.x, 48.0), mod(id.y, NPER)));
  float rib = smoothstep(0.42, 0.5, abs(f.x - 0.5));
  float win = step(0.86, hh) * (1.0 - smoothstep(0.25, 0.35, abs(f.x - 0.5))) * (1.0 - smoothstep(0.3, 0.42, abs(f.y - 0.5)));
  float blink = 0.4 + 0.6 * step(0.3, fract(hh * 13.0 + uBeatM * 0.25));
  // its own move: the wall powers down (or up) with the modules in front of it, along the same helix (the turn
  // of a module there), and the light riding the front winds along its ribs into the core; the story's grid too
  float jit = PJ * 0.85 * fract((atan(vW.y, vW.x) - twist(nc) - uSpin) / TAU + mod(nc, NPER) * 0.013671875);
  float mv = powerAt(vW.z, jit), gr = gridAt(vW.z, jit, 0.35 + 0.65 * hh);
  float wp = mv * gr;
  vec3 lamp = normCol(hh > 0.95 ? uP3 : uP2) * win * blink * 0.9 * (wp + 0.25 * uLamp.z * mv);
  float dist = length(cameraPosition - vAt);
  // a hot band of light running down the wall with the beat
  float dz = vW.z - uWave.x;
  float wave = uWave.y * (dz > 0.0 ? exp(-dz * 0.15) : exp(dz * 1.2)) * (0.3 + rib) * mix(1.0, wp, 0.7);
  vec3 col = vec3(0.012, 0.013, 0.016) * (1.0 + rib * 2.0) + lamp + normCol(uP1) * wave * 0.5;
  col += mix(normCol(uP1), normCol(uP3), 0.35) * (uPow.y * mv * (1.0 - mv) * (0.25 + 0.75 * gr) + uGrid.y * gr * (1.0 - gr) * mv) * 4.0 * (0.2 + rib);
  // the overload: plasma running along the wall into the core, ribs dark in front of it
  if (uOver > 0.001) {
    float a = atan(vW.y, vW.x) - uSpin;
    vec3 np = vec3(cos(a) * 7.0, sin(a) * 7.0, vW.z * 0.42 + uFlow * 2.4);
    float n1 = fbm3(np * 0.6), n2 = vnoise(np * 1.5 + n1 * 3.0);
    float vein = 1.0 - smoothstep(0.0, 0.11, abs(n2 - 0.5));
    float pl = (0.02 + 0.5 * n1 * n1 * n1 + 0.95 * vein * n1) * (1.0 - 0.75 * rib) * (0.75 + 0.7 * uWave.y * (dz > 0.0 ? exp(-dz * 0.12) : exp(dz * 0.8)) + 1.5 * shockAt(vW.z));
    col += (mix(normCol(uEmber), normCol(uP1), n1) * pl + hueOf(uP1) * vein * vein * n1 * 0.3) * uOver * mv;
  }
  col += ember((uMetal + 0.95 * climbAt(vW.z) * mv) * (0.15 + 0.35 * rib + 0.5 * hh * hh)) * 0.25;
  float dzc = vW.z - uCoreP.z;
  col += normCol(uCore) * uCoreI * 0.6 / (1.0 + dzc * dzc * 0.02) * (0.15 + rib * 0.4) * (1.0 - 0.7 * uOver);
  // (come apart, the bands hang in the open: next to nothing of it is left)
  gl_FragColor = vec4(fogIt(col, dist) * (1.0 - 0.96 * smoothstep(0.0, 0.7, uApart)), 1.0);
}`;

// ---------------------------------------------------------------------------
// Logo: chrome face reflecting the shaft, glowing bevels; a highlight sweeps on each bar
const LOGO_VS = /* glsl */ `
varying vec3 vW, vN, vLoc;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vLoc = position;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const LOGO_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc;
void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  float fres = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 edge = hueOf(uEdge);
  float gx = vLoc.x / 5.0 + vLoc.y * 0.22;
  float gd = (gx - uGlint) * 6.0;
  float glint = exp(-gd * gd) * uLogoK.y;
  // hot metal of its own as it cools: uneven, hottest low in the letters
  float heat = uLogoK.z * (0.75 + 0.35 * vnoise(vec3(vLoc.xy * 1.7, 3.0)) - 0.12 * vLoc.y);
#ifdef EDGE
  // bevels and sides: light running round the letters
  float run = 0.75 + 0.25 * sin(vLoc.x * 2.2 - uBeatM * PI);
  // neon in the saturated colour round a white face
  vec3 ec = mix(edge, hueOf(uP1), 0.55 + 0.25 * sin(vLoc.x * 0.5 - uBeatM * TAU / 16.0));
  // (round the giant logo a pale palette's edges are held to the light of a saturated one)
  ec *= mix(1.0, min(1.0, 0.5 / max(dot(ec, vec3(0.2126, 0.7152, 0.0722)), 0.01)), min(uOpen, 1.0));
  float bevel = smoothstep(0.06, 0.45, abs(N.z));
  ec *= mix(0.12 + 0.4 * smoothstep(-0.3, 0.32, vLoc.z), 1.25, bevel);
  vec3 col = ec * (1.1 + 0.6 * uPulse + 1.6 * uArrive + 0.6 * uDropE) * run * uLogoK.y * (1.0 - 0.45 * uOpen);
  col += edge * glint * (2.2 - 1.3 * uOpen);
  col += (0.9 - 0.5 * bevel) * min(envRefl(vW, R, 0.12), vec3(0.8));
  col += ember(heat * 1.8) * 1.3;
#else
  // the shaft mirrored in the face, held under the bloom threshold (a pale palette's panels and the
  // beat wave would otherwise turn the face into a white blot)
  vec3 env = min(envRefl(vW, R, 0.06), vec3(0.7));
  // the wave lights the face as it arrives
  float front = uWave.y * exp(-abs(uWave.x - vW.z - 1.5) * 0.35);
  // satin white face, lit from above and brushed: the brightest solid thing in the frame
  // fine brushed lines, faded out where they would get finer than a pixel (no shimmer at low quality)
  float bph = vLoc.y * 140.0 + sin(vLoc.x * 3.0) * 2.0;
  float brush = 0.9 + 0.1 * sin(bph) * clamp(1.35 - fwidth(bph) * 0.95, 0.0, 1.0);
  float grad = 0.8 + 0.2 * clamp(vLoc.y, -1.0, 1.0);
  // the beat flares the neon edges; the face itself only lifts a little (a white face on a white
  // palette blooms into a blot if it carries the whole beat)
  vec3 face = mix(edge, vec3(1.0), 0.65) * uLogoK.x * (0.84 + 0.16 * uPulse + 0.2 * uArrive) * grad * brush;
  float mir = R.y * 2.2 + 0.18 * sin(vLoc.x * 0.55 + uBeatM * TAU / 32.0) + 0.1 * vLoc.y;
  face *= mix(0.62, 1.22, smoothstep(-0.34, 0.3, mir)) * (1.0 + 0.22 * exp(-mir * mir * 90.0));
  vec3 col = face + env * mix(0.4, 0.8, fres) + normCol(uP1) * front * 0.25;
  col += vec3(1.0) * glint * (0.75 - 0.4 * uOpen) * brush;
  col += ember(heat * 1.7) * brush;
#endif
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

// The small logo's plate: smoked glass that keeps the core's light out of the gaps between the letters' bars
const PLATE = { W: 5.75, H: 1.75, R: 0.28 };
const PLATE_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc;
void main() {
  vec2 b = vec2(${PLATE.W.toFixed(2)}, ${PLATE.H.toFixed(2)}) - ${PLATE.R.toFixed(2)};
  vec2 q = abs(vLoc.xy) - b;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${PLATE.R.toFixed(2)};
  float w = fwidth(d) + 1e-4;
  float in0 = 1.0 - smoothstep(-w, 0.0, d);
  float rim = in0 * smoothstep(-0.07 - w, -0.07, d);
  float bolt = 1.0 - smoothstep(0.07, 0.07 + w, length(abs(vLoc.xy) - vec2(${(PLATE.W - 0.3).toFixed(2)}, ${(PLATE.H - 0.3).toFixed(2)})));
  vec3 V = normalize(cameraPosition - vW);
  vec3 col = shadeMetal(vW, normalize(vN), V, vec3(0.03), 0.12, 0.6) * 0.5;
  col += hueOf(uP1) * rim * (0.5 + 0.7 * uArrive + 0.4 * uPulse) * uLogoK.y;
  col += normCol(uEdge) * bolt * 0.35 * uLogoK.x;
  if (in0 < 0.5) discard;
  float a = mix(0.98, 1.0, max(rim, bolt));   // it goes as a shutter does: its height, not its glass
  gl_FragColor = vec4(col, a);
}`;

// ---------------------------------------------------------------------------
// Portal ring behind the logo: machined segments with a chase of light, a thin hot hoop
const RING_VS = /* glsl */ `
attribute float aSeg, aPart;
uniform float uRingRot;
varying vec3 vW, vN;
varying float vSeg, vPart;
void main() {
  float c = cos(uRingRot), s = sin(uRingRot);
  mat2 R = mat2(c, s, -s, c);
  vec3 p = position;
  p.xy = R * p.xy;
  vec3 nn = normal;
  nn.xy = R * nn.xy;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * nn);
  vSeg = aSeg;
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const RING_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN;
varying float vSeg, vPart;
void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  vec3 col;
  // the hub is the last to lose the grid and the first to have it back
  float gr = gridAt(uCoreP.z + 0.5, PJ * vSeg / 40.0, 0.75 + 0.25 * fract(vSeg * 0.618)) * (1.0 - 0.9 * uGrip) * (1.0 - 0.9 * smoothstep(0.2, 0.7, uGrid.z));
  if (vPart > 0.5) {
    float segs = 40.0;
    float ch = fract((vSeg - uBeatM * 5.0) / segs);
    float chase = smoothstep(0.8, 1.0, ch) + smoothstep(0.8, 1.0, fract(ch + 0.5));
    float lvl = 0.35 + chase * (0.8 + uPulse) * (1.0 - 0.6 * uCalm) + uArrive * 1.4 + uDropE * 1.2;
    vec3 c = vPart > 1.5 ? hueOf(uEdge) * (1.1 + uArrive * 1.6) * (0.12 + 0.88 * gr) : normCol(mix(uP1, uP3, chase * 0.5)) * lvl * gr;
    // its own move: the ring's lights go out segment by segment, round it like a clock; the hoop keeps an ember
    // (as 1 - (1 - power) * k: exactly 1 at rest, where a mix(0.15, 1.0, 1.0) may round below it)
    col = c * (1.0 - (1.0 - powerAt(vW.z, PJ * vSeg / 40.0)) * (vPart > 1.5 ? 0.85 : 1.0));
  } else {
    col = shadeMetal(vW, N, V, vec3(0.05), 0.3, 1.0) + ember(uMetal * (0.7 + 0.3 * fract(vSeg * 0.618)));
  }
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

function ringGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const segs = 40;
  const tag = (g: THREE.BufferGeometry, seg: number, part: number, ang: number, r: number) => {
    g.translate(0, r, 0);
    g.rotateZ(ang - Math.PI / 2);
    const n = g.attributes.position.count;
    g.setAttribute('aSeg', new THREE.Float32BufferAttribute(new Float32Array(n).fill(seg), 1));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
    g.deleteAttribute('uv');
    return g;
  };
  for (let s = 0; s < segs; s++) {
    const ang = (s / segs) * Math.PI * 2;
    const arc = (Math.PI * 2 * 4.95) / segs;
    P.push(tag(new RoundedBoxGeometry(arc * 0.86, 0.5, 0.7, 1, 0.05), s, 0, ang, 5.0));
    P.push(tag(new THREE.BoxGeometry(arc * 0.62, 0.04, 0.3), s, 1, ang, 4.73));
    if (s % 5 === 0) P.push(tag(new RoundedBoxGeometry(0.26, 0.42, 1.1, 1, 0.04), s, 0, ang + Math.PI / segs, 5.08));
  }
  const hoop = new THREE.TorusGeometry(4.6, 0.028, 6, 160);
  hoop.translate(0, 0, 0.2);
  const hn = hoop.attributes.position.count;
  hoop.setAttribute('aSeg', new THREE.Float32BufferAttribute(new Float32Array(hn), 1));
  hoop.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(hn).fill(2), 1));
  hoop.deleteAttribute('uv');
  P.push(hoop);
  return merge(P, ['position', 'normal', 'aSeg', 'aPart']);
}

// ---------------------------------------------------------------------------
// The claws round the core: twelve hinged arms on the portal ring. Closed they hold the core; a drop blows them open.
// Local frame of an arm: x across it, y from the hinge towards the core, z towards the camera
function clawGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, part: number, x: number, y: number, z: number) => { P.push(piece(g, part, 0, x, y, z)); };
  const rb = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 1, r);
  const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  add(rb(0.62, 0.36, 0.62, 0.06), 0, 0, 0.05, 0);            // the hinge block
  const pin = new THREE.CylinderGeometry(0.13, 0.13, 0.78, 14, 1); pin.rotateZ(Math.PI / 2);
  add(pin, 0, 0, 0.1, 0.12);
  add(rb(0.42, 0.95, 0.34, 0.05), 0, 0, 0.68, 0);            // the upper arm, light down its middle and flanks
  add(bx(0.09, 0.8, 0.03), 1, 0, 0.68, 0.18);
  for (const x of [-0.16, 0.16]) add(bx(0.05, 0.86, 0.1), 0, x, 0.68, 0.19);
  const rod = new THREE.CylinderGeometry(0.045, 0.045, 1.0, 8, 1);
  add(rod, 0, 0, 0.62, -0.27);
  add(rb(0.3, 0.6, 0.26, 0.05), 0, 0, 1.36, 0.02);           // the fore arm
  add(bx(0.06, 0.5, 0.03), 1, 0, 1.36, 0.165);
  for (const x of [-0.13, 0.13]) { const t = bx(0.07, 0.44, 0.16); t.rotateZ(x > 0 ? 0.22 : -0.22); add(t, 0, x * 0.75, 1.76, 0.03); }
  add(bx(0.1, 0.16, 0.12), 2, 0, 1.74, 0.04);                // the emitter between its two fingers
  return merge(P, ['position', 'normal', 'aPart']);
}
const CLAW_VS = GLSL_MACHINE + /* glsl */ `
attribute float aArm, aPart;
varying vec3 vW, vN, vLoc;
varying float vPart, vArm;
void main() {
  // each arm goes a little after the last, and they grip and give on the beat
  float o = clamp(uOpen * 1.35 - 0.35 * hash11(aArm + 3.0), 0.0, 1.15);
  float a = 0.12 - 0.05 * uPulse + 1.9 * o;
  float c = cos(a), s = sin(a);
  vec2 yz = vec2(position.y * c - position.z * s, position.y * s + position.z * c);
  vec2 nyz = vec2(normal.y * c - normal.z * s, normal.y * s + normal.z * c);
  float ang = (aArm + 0.5) * TAU / ARMS + uRingRot;
  vec2 er = vec2(cos(ang), sin(ang)), et = vec2(-er.y, er.x);
  vec3 w = vec3(er * (HINGE - yz.x) + et * position.x, RING_Z + uHubZ + yz.y);
  vN = normalize(vec3(-er * nyz.x + et * normal.x, nyz.y));
  vW = w;
  vLoc = position;
  vPart = aPart;
  vArm = aArm;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const CLAW_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc;
varying float vPart, vArm;
void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  vec3 col;
  float gr = gridAt(uCoreP.z + 0.5, PJ * (0.3 + 0.7 * fract(vArm * 0.618)), 0.7 + 0.3 * fract(vArm * 0.38)) * powerAt(vW.z, PJ * 0.5) * (1.0 - 0.85 * uGrip);
  if (vPart > 1.5) {
    col = mix(normCol(uP3), hueOf(uCore), 0.3) * (0.25 + (0.8 + 1.6 * uPulse) * gr + 2.5 * uArcs * uPulse);
  } else if (vPart > 0.5) {
    // light running down the arm into the core, one run a beat
    float run = fract(vLoc.y * 0.45 - uBeatM + vArm / ARMS * 2.0);
    col = normCol(uP1) * (0.35 + 1.7 * run * run * run * (0.3 + uPulse)) * gr + normCol(uP1) * 0.02;
  } else {
    float seam = smoothstep(0.42, 0.5, abs(fract(vLoc.y * 5.0) - 0.5));
    col = shadeMetal(vW, N, V, vec3(0.045) * (1.0 - 0.6 * seam), 0.28, 1.0);
    // the tips take the core's heat
    float tip = smoothstep(0.5, 1.8, vLoc.y);
    col += ember((uMetal * 0.75 + 0.7 * uHeat * uHeat * tip) * (0.8 + 0.2 * seam));
  }
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

// ---------------------------------------------------------------------------
// The gimbals: three machined rings that turn round the core, each its own way. A drop throws them out, and they go
// round the giant logo. Built flat: a vertex holds its angle on the ring, how far out and how far along the axis
// it sits, so a ring grows without its parts growing (uGimM: where each ring stands; uGimR; uGimA: its own turn).
function gimbalGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], tag: number[] = [], idx: number[] = [];
  const N = 180;
  // a cross-section: [radial, axial] corners with a part each side (0 metal, 1 the lit inlay)
  const box = (ring: number, r0: number, r1: number, z0: number, z1: number, part: number, on: (i: number) => boolean) => {
    const faces: Array<[number, number, number, number, number, number]> = [
      [r1, z0, r1, z1, 1, 0], [r0, z1, r0, z0, -1, 0], [r1, z1, r0, z1, 0, 1], [r0, z0, r1, z0, 0, -1]];
    for (let i = 0; i < N; i++) {
      if (!on(i)) continue;
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      faces.forEach((f) => {
        const b = pos.length / 3;
        [[a0, f[0], f[1]], [a0, f[2], f[3]], [a1, f[0], f[1]], [a1, f[2], f[3]]].forEach((v) => {
          pos.push(v[0], v[1], v[2]); nor.push(0, f[4], f[5]); tag.push(ring, part);
        });
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      });
      // the ends of a run
      [[i, a0, -1], [i, a1, 1]].forEach((e) => {
        if (on((e[0] + e[2] + N) % N)) return;
        const b = pos.length / 3;
        [[r0, z0], [r1, z0], [r0, z1], [r1, z1]].forEach((c) => { pos.push(e[1], c[0], c[1]); nor.push(e[2], 0, 0); tag.push(ring, part); });
        if (e[2] > 0) idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); else idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      });
    }
  };
  for (let g = 0; g < 3; g++) {
    const lug = 30 - g * 6;
    box(g, -0.05, 0.05, -0.1, 0.1, 0, () => true);
    box(g, 0.05, 0.12, -0.13, 0.13, 0, (i) => i % lug < 4);
    box(g, 0.052, 0.066, -0.05, 0.05, 1, (i) => i % lug > 5 && i % lug < lug - 2);
    box(g, -0.066, -0.052, -0.05, 0.05, 1, (i) => i % lug > 5 && i % lug < lug - 2);
    box(g, -0.03, 0.03, 0.1, 0.112, 1, (i) => i % 6 < 4);
    box(g, -0.03, 0.03, -0.112, -0.1, 1, (i) => i % 6 < 4);
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  o.setAttribute('aTag', new THREE.Float32BufferAttribute(tag, 2));
  o.setIndex(idx);
  return o;
}
const GIMBAL_VS = GLSL_MACHINE + /* glsl */ `
attribute vec2 aTag;
uniform mat4 uGimM[3];
uniform vec3 uGimR, uGimA;
varying vec3 vW, vN;
varying vec3 vTag;   // ring, part, angle
void main() {
  int g = int(aTag.x + 0.5);
  float R = g == 0 ? uGimR.x : g == 1 ? uGimR.y : uGimR.z;
  float a = position.x + (g == 0 ? uGimA.x : g == 1 ? uGimA.y : uGimA.z);
  float thick = 1.0 + 0.5 * uOpen;
  vec3 er = vec3(cos(a), sin(a), 0.0), et = vec3(-er.y, er.x, 0.0);
  mat4 G = g == 0 ? uGimM[0] : g == 1 ? uGimM[1] : uGimM[2];
  vec4 w = G * vec4(er * (R + position.y * thick) + vec3(0.0, 0.0, position.z * thick), 1.0);
  vN = mat3(G) * (et * normal.x + er * normal.y + vec3(0.0, 0.0, normal.z));
  vec3 row = vec3(G[0].z, G[1].z, G[2].z);
  vN.z /= max(dot(row, row), 1e-3);   // (their depth is pressed: a normal goes by the inverse)
  vN = normalize(vN);
  vW = w.xyz;
  vTag = vec3(aTag, position.x);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const GIMBAL_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN;
varying vec3 vTag;
uniform float uGyro;      // how far they have come forward, round the small logo: there their strips burn low
void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  vec3 col;
  if (vTag.y > 0.5) {
    float at = mix(uCoreP.z + 0.5, vW.z, clamp(uOpen, 0.0, 1.0));   // closed they are the hub's; open they stand at the logo
    float gr = gridAt(at, PJ * 0.3 * vTag.x, 0.8) * powerAt(at, PJ * 0.4) * (1.0 - 0.85 * uGrip);
    float dirn = vTag.x == 1.0 ? -1.0 : 1.0;
    float run = fract(vTag.z / TAU * 3.0 - uBeatM * 0.5 * dirn);
    // cells of light, brightest where the chase is
    float ce = abs(fract(vTag.z / TAU * 180.0) - 0.5), cw = fwidth(vTag.z / TAU * 180.0) + 1e-3;   // (0 on the end of a run, where the angle is one)
    float cell = mix(1.0 - smoothstep(0.3 - cw, 0.3 + cw, ce), 0.6, clamp(cw * 2.0 - 0.4, 0.0, 1.0));
    col = normCol(mix(uP1, uP2, 0.35 * run)) * cell * (0.16 + 1.5 * run * run * run * (0.5 + uPulse)) * (gr * 0.95 + 0.05) * (1.0 - 0.9 * uGrid.z) * (1.0 - 0.6 * uGyro);
  } else {
    float seam = smoothstep(0.4, 0.5, abs(fract(vTag.z / TAU * 60.0) - 0.5));
    col = shadeMetal(vW, N, V, vec3(0.055) * (1.0 - 0.6 * seam), 0.22, 1.2);
    col += ember(uMetal * (0.35 + 0.6 * vnoise(vec3(vTag.z * 6.0, vTag.x * 9.0, 0.0))) + 0.3 * uMetal * seam + 0.45 * uHeat * uHeat * (1.0 - uOpen));
  }
  // what comes close to the camera goes dark before it goes past it
  gl_FragColor = vec4(fogIt(col, dist) * smoothstep(0.3, 1.6, dist), 1.0);
}`;

// ---------------------------------------------------------------------------
// The core: a ball of plasma. An ember is a dark crust with light in its cracks; with heat the crust breaks up and
// it burns to white. Drawn on a quad that faces the camera; everything that moves in it runs on uFlow.
const CORE_Q = 5.0;      // half the quad, world units
const CORE_VS = /* glsl */ `
uniform vec2 uStar;
varying vec2 vQ;
void main() {
  vQ = position.xy * ${CORE_Q.toFixed(1)} * (1.0 - 0.32 * uStar.y);   // (a star's glow ends nearer to it: it need not cover the whole screen)
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += vQ * uStar.x;
  gl_Position = projectionMatrix * mv;
}`;
const CORE_FS = GLSL_MACHINE + /* glsl */ `
varying vec2 vQ;
uniform float uEclipse;   // the held breath with the word gone into it: a black disc in a burning rim
void main() {
  float r = length(vQ);
  float R = 1.55 * (1.0 + 0.04 * uPulse) * (1.0 - 0.15 * uOpen) * (1.0 - 0.33 * uGrip);
  float h1 = smoothstep(0.15, 0.85, uHeat), white = smoothstep(0.7, 1.15, uHeat);
  vec3 deep = mix(normCol(uEmber), normCol(uCore), smoothstep(0.1, 0.5, uHeat));
  vec3 mid = mix(hueOf(uCore), hueOf(uEdge), 0.25 + 0.5 * white);
  vec3 col = vec3(0.0);
  float lvl = (0.3 + 0.75 * uCoreI) * (1.0 + 1.3 * uGrip);
  if (r < R) {
    vec3 n = vec3(vQ, sqrt(max(R * R - r * r, 0.0))) / R;
    float mu = n.z;
    n.xz = rot(uFlow * 0.21) * n.xz;
    n.xy = rot(0.4) * n.xy;
    float f = fbm3(n * (2.4 + 1.6 * uStar.y) + vec3(0.0, uFlow * 0.22, 0.0));   // (a star has finer grain)
    float g = fbm3(n * (5.5 + 6.5 * uStar.y) + f * 2.2 - vec3(uFlow * 0.15, 0.0, 0.0));
    float crack = 1.0 - smoothstep(0.0, 0.05 + 0.13 * h1, abs(g - 0.47));
    float body = crack * (0.55 + 0.7 * h1) + h1 * (0.18 + 1.1 * f * f + 0.5 * white);
    body *= 0.45 + 0.55 * mu;
    col = deep * body * 1.6 + mid * body * body * 0.9 * h1 + vec3(1.0) * white * body * body * 0.5;
    float rim = 1.0 - mu;
    col += deep * rim * rim * rim * (0.3 + 0.8 * h1);
    // a star that fills the shaft would be one white disc behind white letters: it is molten, dark plates between
    // streams of light, and it glows at its limb
    if (uStar.y > 0.0) {
      float hotter = smoothstep(0.42, 0.66, f);            // where the plates are thin the streams run wide
      float seam = 1.0 - smoothstep(0.0, 0.03 + 0.11 * hotter, abs(g - 0.47));
      vec3 molten = deep * (0.05 + 0.5 * f * f + 0.25 * hotter + seam * (0.3 + 1.1 * f)) + mid * seam * seam * (0.15 + 0.75 * hotter) + deep * rim * rim * 0.9;
      col = mix(col, molten, uStar.y);
    }
    col *= 1.0 - 0.97 * uEclipse * smoothstep(0.12, 0.5, mu);
  }
  // the corona: tongues that stream off the ball (inside it they are nothing: not worked out)
  if (r > R - 0.03) {
    float o = max(r - R, 0.0);
    vec2 d = vQ / max(r, 1e-3);
    float tong = fbm3(vec3(d * 2.6, r * 0.9 - uFlow * 0.55));
    float cor = exp(-o * (mix(5.0, 1.7, h1) + 2.0 * uStar.y)) * smoothstep(R - 0.03, R + 0.03, r) * (0.25 + 1.5 * tong * tong) * (0.35 + 0.85 * h1);
    float loop = 1.0 - smoothstep(0.0, 0.05, abs(fbm3(vec3(d * 3.4, r * 1.7 - uFlow * 0.3)) - 0.5));
    cor += loop * exp(-o * 2.6) * smoothstep(R, R + 0.05, r) * 0.55 * h1;
    col += deep * cor * 1.5 + mid * cor * cor * 0.5;
  }
  // the bang: white in the middle, falling through the palette's colour to nothing inside the frame
  col += (hueOf(uP1) * 1.1 * exp(-r * 0.75) + hueOf(uEdge) * 1.6 * exp(-r * r * 0.5)) * uBurst;
  col *= lvl * (1.0 - 0.6 * uEclipse) * (1.0 - smoothstep(${(CORE_Q * 0.7).toFixed(2)} * (1.0 - 0.32 * uStar.y), ${(CORE_Q * 0.98).toFixed(2)} * (1.0 - 0.32 * uStar.y), r));
  // a star is solid: it hides the shaft behind it (the ball's light is only added to it)
  gl_FragColor = vec4(min(col, vec3(3.0)), max(uStar.y, uEclipse) * (1.0 - smoothstep(R - 0.05, R, r)));
}`;

// ---------------------------------------------------------------------------
// Haze: a raymarched volume lit by the core; the logo's letters shadow it, so light
// shafts stream out between them towards the camera. Drawn last, added on top.
const HAZE_VS = /* glsl */ `
uniform mat4 uCamWorld, uProjInv;
varying vec3 vDir;
void main() {
  vec4 p = uProjInv * vec4(position.xy, 1.0, 1.0);
  vDir = (uCamWorld * vec4(p.xyz / p.w, 0.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const HAZE_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vDir;
uniform mat4 uHulkInv;
uniform float uHulkOn;
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vDir);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.31));
  // where this pixel's ray meets the logo's plane (logo local units: the logo spans x -5..5)
  vec3 rl = (uLogoInv * vec4(ro, 1.0)).xyz;
  vec3 dl = (uLogoInv * vec4(rd, 0.0)).xyz;
  float tL = abs(dl.z) > 1e-5 ? -rl.z / dl.z : -1.0;
  vec2 q = rl.xy + dl.xy * tL;
  float onLogo = tL > 0.0 ? smoothstep(0.3, 0.7, logo(q / 5.0).x) : 0.0;
  // inside the logo's own box the gaps stay darker than the faces; the shafts belong outside it
  float inBox = tL > 0.0 ? (1.0 - smoothstep(4.9, 5.4, abs(q.x))) * (1.0 - smoothstep(1.1, 1.4, abs(q.y))) : 0.0;
  // the plate behind the small logo stops the light as the letters do
  float shut = clamp(1.0 - uOpen * 1.6, 0.0, 1.0);
  vec2 pq = abs(q) - vec2(${PLATE.W.toFixed(2)}, ${PLATE.H.toFixed(2)} * shut);
  float plate = tL > 0.0 ? (1.0 - smoothstep(-0.12, 0.05, max(pq.x, pq.y))) * min(1.0, shut * 8.0) : 0.0;

  // 1. glow of the haze in the shaft, lit by the core (no shadows: cheap)
  float a = dot(rd.xy, rd.xy), b = dot(ro.xy, rd.xy), rh = 5.5 + 14.0 * uApart, c = dot(ro.xy, ro.xy) - rh * rh;
  float tEnd = 48.0;
  if (a > 1e-5) tEnd = min(tEnd, (-b + sqrt(max(b * b - a * c, 0.0))) / a);
  if (rd.z < -1e-3) tEnd = min(tEnd, (uCoreP.z - 22.0 - ro.z) / rd.z);
  // the block adrift: the ray ends on it (a box in its own frame)
  float solid = 0.0;
  if (uHulkOn > 0.5) {
    vec3 bo = (uHulkInv * vec4(ro, 1.0)).xyz + vec3(0.0, 0.16, 0.0), bd = (uHulkInv * vec4(rd, 0.0)).xyz;
    vec3 inv = 1.0 / (bd + vec3(1e-6) * (step(0.0, bd) * 2.0 - 1.0));
    vec3 t0 = (-vec3(0.93, 1.5, 0.87) - bo) * inv, t1 = (vec3(0.93, 1.5, 0.87) - bo) * inv;
    vec3 a0 = min(t0, t1), a1 = max(t0, t1);
    float tn = max(a0.x, max(a0.y, a0.z)), tf = min(a1.x, min(a1.y, a1.z));
    if (tf > max(tn, 0.0) && tn > 0.0) { solid = 1.0; tEnd = min(tEnd, tn); }
  }
  // and on the two bands as they roll by before the letters (each a hoop about the star, as thick as its blocks are deep)
  if (uSwing.x > 0.0) for (int i = 6; i < 8; i++) {
    float band = float(i), R = ${BANDS.OUT.toFixed(2)} - ${BANDS.STEP.toFixed(2)} * band, big = ${BANDS.SIZE.toFixed(4)} * R;
    vec3 n = bandTurn(band, 1.0) * vec3(0.0, 0.0, 1.0), o = ro - uCoreP;
    float on = dot(o, n), dn = dot(rd, n);
    vec3 op = o - n * on, dp = rd - n * dn;
    float qa = max(dot(dp, dp), 1e-5), qb = dot(op, dp), h2 = qb * qb - qa * (dot(op, op) - (R + 0.9 * big) * (R + 0.9 * big));
    if (h2 <= 0.0) continue;
    float t = (-qb - sqrt(h2)) / qa;
    if (t > 0.0 && abs(on + dn * t) < 1.16 * big) { solid = 1.0; tEnd = min(tEnd, t); }
  }
  onLogo *= 1.0 - solid; inBox *= 1.0 - solid; plate *= 1.0 - solid;   // (what is behind a solid thing leaves no trace before it)
  const int STEPS = 18;
  float dt = tEnd / float(STEPS);
  vec3 coreC = normCol(uCore);
  vec3 waveC = normCol(uP1);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jit) * dt;
    vec3 X = ro + rd * t;
    vec3 Ld = uCoreP - X;
    float d2 = dot(Ld, Ld);
    float cosT = dot(rd, Ld * inversesqrt(max(d2, 1e-6)));
    float ph = 0.6975 / pow(1.3025 - 1.1 * cosT, 1.5);   // Henyey-Greenstein, g = 0.55
    float dens = 0.75 + 0.35 * sin(X.z * 0.37 + uTime * 0.6 + sin(X.x * 0.9 + uTime * 0.2) * cos(X.y * 0.8 - uTime * 0.15) * 1.5);
    // the letters are solid and shade the haze right in front of them
    float w = tL > 0.0 ? (t > tL ? 1.0 - max(onLogo, plate * 0.9) : 1.0 - max(onLogo, plate * 0.7) * 0.8 * smoothstep(tL - 4.0, tL, t)) : 1.0;
    float dzw = X.z - uWave.x;
    vec3 li = coreC * (uCoreI * 1.6 * ph / (1.0 + d2 * 0.25)) + waveC * (uWave.y * 0.25 * exp(-dzw * dzw * 0.25) + 0.18 * shockAt(X.z));
    glow += li * dens * w * dt * smoothstep(0.0, 1.5, t);
  }
  glow *= 0.009 * mix(1.0, 1.5, uCalm) * (1.0 - 0.4 * inBox) * uAir.z * 1.4;

  // 2. light shafts: in the logo's plane, walk from this pixel to the core's apparent
  // position, gathering a wide glow behind the logo that its letters block
  vec3 cl = rl + (uCoreL - rl) * (rl.z / max(rl.z - uCoreL.z, 1e-3));
  vec2 cp = cl.xy;
  const int RAYS = 26;
  float shaft = 0.0;
  float decay = 1.0;
  for (int i = 0; i < RAYS; i++) {
    vec2 P = mix(q, cp, (float(i) + jit) / float(RAYS));
    vec2 dv = P - cp;
    // the source is the hot haze right behind the letters: as wide as the logo, peaked in the middle
    float src = (1.0 - smoothstep(4.2, 5.2, abs(dv.x))) * (1.0 - smoothstep(0.9, 1.5, abs(dv.y))) * (0.45 + 0.55 * exp(-dv.x * dv.x * 0.08));
    float occ = logoLod(P / 5.0);
    shaft += src * (1.0 - occ) * decay;
    decay *= 0.89;
  }
  // the rays live around the logo: they fade with distance from it, so the edges of the frame stay dark
  vec2 qe = max(abs(q) - vec2(5.0, 1.0), 0.0);
  shaft *= (1.0 - onLogo * 0.92) * (1.0 - 0.68 * inBox) * (1.0 - 0.7 * plate) * step(0.0, tL) / float(RAYS) / (1.0 + dot(qe, qe) * 0.06);
  vec3 sc = mix(coreC, normCol(uEdge), 0.2) * shaft * uCoreI * (2.4 + 1.6 * uPulse) * mix(1.0, 0.8, uCalm) * uAir.w * (1.0 - solid);
  gl_FragColor = vec4(glow + sc, 1.0);
}`;

// The anamorphic streak behind the logo (a camera-facing quad)
const GLOW_VS = /* glsl */ `
uniform vec2 uSize;
varying vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FS = GLSL_MACHINE + /* glsl */ `
varying vec2 vQ;
uniform float uShade;
void main() {
  float x = abs(vQ.x), y = abs(vQ.y);
  // a lens flare: drawn over everything, absent across the logo, full from the logo's ends outwards
  float v = exp(-y * y * 18.0) * (1.0 - x) * (1.0 - x) * (0.3 + 0.5 * uPulse + 1.0 * uDropE) * uPow.w * smoothstep(0.15, 0.95, uCoreI);
  v *= smoothstep(0.19, 0.28, x);
  gl_FragColor = vec4(mix(normCol(uCore), normCol(uEdge), 0.4) * v * uShade * (1.0 - 0.7 * uApart), 1.0);
}`;

// Dust drifting through the haze
const DUST_VS = GLSL_MACHINE + /* glsl */ `
attribute vec4 aRand;
varying vec3 vCol;
void main() {
  vec3 p = position;
  p.z = -mod(-position.z - uZm, 32.0);   // towards the camera, with the shaft
  p.xy += vec2(sin(uTime * (0.2 + aRand.z * 0.3) + aRand.w * 6.28), cos(uTime * (0.17 + aRand.x * 0.3) + aRand.y * 6.28)) * 0.5;
  vec3 Ld = uCoreP - p;
  float d2 = dot(Ld, Ld);
  vec3 Vc = p - cameraPosition;
  float dc2 = dot(Vc, Vc);
  vec3 V = Vc * inversesqrt(max(dc2, 1e-8));
  float fwd = pow(max(dot(V, Ld * inversesqrt(max(d2, 1e-8))), 0.0), 6.0);
  float dzw = p.z - uWave.x;
  float bright = uCoreI * (0.25 + 2.0 * fwd) * 14.0 / (6.0 + d2) + uWave.y * exp(-dzw * dzw * 0.3) * 0.6;
  bright += uTorch.w * smoothstep(0.8, 0.98, dot(V, uTorch.xyz)) * 2.2 / (1.0 + dc2 * 0.12);
  bright *= smoothstep(-32.0, -26.0, p.z) * (1.0 - smoothstep(-1.2, -0.2, p.z - cameraPosition.z));
  vCol = mix(normCol(uCore), vec3(1.0), 0.3) * bright * (0.4 + aRand.x);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPx * 30.0 * (0.35 + aRand.z) / max(0.6, -mv.z);
}`;
const DUST_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vCol * exp(-r * 16.0), 1.0);
}`;

// Sparks: streaks along their flight, thrown off where metal runs on metal, a burst on every beat. A spark lives two
// beats; every second one is born on the odd beats, so a burst never cuts off the last one. A pure function of the
// music's beat.
const SPARK_VS = GLSL_MACHINE + /* glsl */ `
attribute vec4 aRand;
varying vec3 vCol;
varying float vAcross;
vec3 at(float age, vec3 born, vec3 vel) {
  float s = (1.0 - exp(-age * 1.5)) / 1.5;                 // the air slows them
  return born + vel * s + vec3(0.0, -2.6, 0.0) * age * age * (1.0 - uApart);
}
void main() {
  float odd = step(0.5, aRand.w);
  float back = mod(uBeatN + odd, 2.0);
  float age = back + uWave.w;
  float id = aRand.x * 977.0 + aRand.w * 311.0 + mod(uBeatN - back, 509.0) * 7.13;
  float h1 = hash11(id), h2 = hash11(id + 3.1), h3 = hash11(id + 7.7), h4 = hash11(id + 11.9);
  // eleven places a beat round the shaft where the rings grind, so they come as showers, not as snow
  float spot = floor(h1 * 11.0);
  float sa = (spot + hash11(spot * 3.7 + mod(uBeatN - back, 509.0) * 1.31)) * TAU / 11.0 + (h2 - 0.5) * 0.07;
  float zz = mix(-13.0, -4.0, hash11(spot * 9.1 + mod(uBeatN - back, 509.0) * 2.17)) + (h3 - 0.5) * 0.7;
  vec2 er = vec2(cos(sa), sin(sa)), et = vec2(-er.y, er.x) * (mod(spot, 2.0) < 0.5 ? 1.0 : -1.0);
  float R = 5.35 + 1.2 * uOver;
  float v = 2.5 + 8.0 * h4 * h4;
  vec3 vel = vec3(et * v - er * (0.6 + 2.6 * h3), (h2 - 0.35) * 5.0);
  vec3 born = vec3(er * R, zz);
  // the shaft come apart, there is no wall for them to come from: the star throws them off its limb
  born = mix(born, vec3(er * 4.3, uCoreP.z), uApart);
  vel = mix(vel, vec3(er * (2.0 + 10.0 * h4) + et * v * 0.25, (h2 - 0.3) * 6.0), uApart);
  float life = clamp(1.0 - age / (0.7 + 1.3 * h2), 0.0, 1.0);
  float on = clamp((uSparks - 0.9 * aRand.z) * 10.0, 0.0, 1.0) * clamp(uLive * 1.4, 0.0, 1.0) * uPow.w;
  // a few of them are the hot spot itself, where the metal grinds
  bool spotGlow = aRand.y < 0.012;
  if (spotGlow) { vel = vec3(0.0); life = clamp(1.0 - age * 1.6, 0.0, 1.0); }
  vec3 p0 = at(age, born, vel), p1 = at(max(age - 0.035 - 0.05 * h3, 0.0), born, vel);
  vec4 c0 = projectionMatrix * viewMatrix * vec4(p0, 1.0), c1 = projectionMatrix * viewMatrix * vec4(p1, 1.0);
  if (on * life <= 0.0 || c0.w < 0.4 || c1.w < 0.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vAcross = 0.0; return; }
  vec2 asp = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  vec2 s0 = c0.xy / c0.w * asp, s1 = c1.xy / c1.w * asp;
  vec2 dir = s0 - s1;
  float len = length(dir);
  dir = len > 1e-5 ? dir / len : vec2(1.0, 0.0);
  vec4 c = position.x > 0.5 ? c0 : c1;
  float wide = spotGlow ? 0.45 / c.w : max(0.0022, 0.026 / c.w) * (0.6 + 0.8 * h1);
  vec2 s = c.xy / c.w * asp + vec2(-dir.y, dir.x) * position.y * wide + dir * (position.x - 0.5) * wide;
  gl_Position = vec4(s / asp * c.w, c.zw);
  vAcross = position.y;
  // white hot, then the colour, then an ember
  float hot = life * life;
  vCol = (mix(normCol(uEmber), hueOf(uP1), smoothstep(0.0, 0.35, life)) * 1.2 + vec3(1.2) * smoothstep(0.55, 1.0, life)) * hot * (0.35 + 0.65 * position.x) * smoothstep(0.0, 0.1, age) * (0.7 + 0.3 * uOver) * on;
  if (spotGlow) vCol = normCol(uP1) * 0.45 * life * life * on;
}`;
const SPARK_FS = /* glsl */ `
varying vec3 vCol;
varying float vAcross;
void main() { gl_FragColor = vec4(vCol * max(1.0 - vAcross * vAcross, 0.0), 1.0); }`;

// Loose parts: afloat in a breakdown, and thrown at us by a drop's burst
function looseGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const shape = (g: THREE.BufferGeometry, kind: number, x = 0, y = 0, z = 0) => { P.push(piece(g, 0, kind, x, y, z)); };
  shape(new RoundedBoxGeometry(0.9, 0.12, 0.62, 1, 0.03), 0);                                    // a cover plate
  for (const x of [-0.36, 0.36]) for (const z of [-0.22, 0.22]) shape(new THREE.CylinderGeometry(0.045, 0.045, 0.17, 6, 1), 0, x, 0, z);
  shape(new THREE.CylinderGeometry(0.3, 0.3, 0.26, 6, 1), 1); shape(new THREE.CylinderGeometry(0.15, 0.15, 0.8, 10, 1), 1, 0, -0.45, 0); // a bolt
  const pipe = new THREE.CylinderGeometry(0.13, 0.13, 1.3, 10, 1); shape(pipe, 2);                // a length of pipe
  shape(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10, 1), 2, 0, 0.55, 0); shape(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10, 1), 2, 0, -0.55, 0);
  shape(new RoundedBoxGeometry(0.42, 0.42, 0.42, 1, 0.05), 3); shape(new THREE.BoxGeometry(0.46, 0.1, 0.46), 3); // a small housing
  return merge(P, ['position', 'normal', 'aGrp']);
}
const LOOSE_VS = GLSL_MACHINE + /* glsl */ `
attribute vec4 aRand;
attribute float aGrp;
varying vec3 vW, vN, vLoc;
varying float vHot;
mat3 turn(vec3 ax, float a) {
  float c = cos(a), s = sin(a), t = 1.0 - c;
  return mat3(t * ax.x * ax.x + c, t * ax.x * ax.y + s * ax.z, t * ax.x * ax.z - s * ax.y,
              t * ax.x * ax.y - s * ax.z, t * ax.y * ax.y + c, t * ax.y * ax.z + s * ax.x,
              t * ax.x * ax.z + s * ax.y, t * ax.y * ax.z - s * ax.x, t * ax.z * ax.z + c);
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vHot = 0.0; vW = vec3(0.0); vN = vec3(0.0, 0.0, 1.0); vLoc = position;
  if (abs(aGrp - floor(aRand.w * 3.999)) > 0.5) return;
  vec3 ax = aRand.xyz - 0.5 + vec3(0.01, 0.02, 0.03);
  ax = dot(ax, ax) > 1e-6 ? normalize(ax) : vec3(0.0, 1.0, 0.0);
  vec3 p;
  float size, a;
  float ang = aRand.x * TAU;
  if (aRand.z > 0.5) {
    // the burst: out of the core and past us
    float b = uLoose.y;
    if (b > 7.0) return;
    vec3 dir = normalize(vec3(cos(ang) * (0.25 + 0.75 * aRand.y), sin(ang) * (0.25 + 0.75 * aRand.y), 0.75 + 1.3 * fract(aRand.z * 7.0)));
    p = vec3(0.0, 0.0, uCoreP.z) + dir * (2.0 + b * (5.0 + 7.0 * fract(aRand.y * 9.0)));
    p.y += (p.y < 0.0 ? -1.7 : 1.7) * smoothstep(-10.5, -7.0, p.z);
    float r = length(p.xy);
    p.xy *= min(1.0, 5.6 / max(r, 1e-3));
    size = (0.2 + 0.5 * fract(aRand.x * 13.0)) * smoothstep(0.0, 0.15, b) * (1.0 - smoothstep(5.0, 7.0, b));
    a = b * (2.0 + 5.0 * aRand.y);
    vHot = exp(-b * 0.8);
  } else {
    // afloat: slow turns, a slow drift with the shaft; pulled into the core as they go
    float gone = clamp(uLoose.x * 1.3 - 0.3 * aRand.y, 0.0, 1.0);
    if (gone <= 0.0) return;
    float rr = 1.3 + 3.0 * sqrt(aRand.y);
    float zz = -mod(aRand.z * 2.0 * 30.0 - uZm, 32.0);
    p = vec3(cos(ang + uTime * 0.02) * rr, sin(ang + uTime * 0.02) * rr, zz);
    p.xy += 0.35 * vec2(sin(uTime * 0.21 + ang * 5.0), cos(uTime * 0.17 + ang * 3.0));
    p = mix(uCoreP, p, gone * gone * (3.0 - 2.0 * gone));
    size = (0.16 + 0.42 * fract(aRand.x * 13.0) * aRand.w) * smoothstep(0.0, 0.3, gone) * smoothstep(-32.0, -27.0, zz) * smoothstep(0.7, 1.9, -(zz - cameraPosition.z));
    a = uTime * (0.12 + 0.3 * aRand.y) + ang * 7.0;
  }
  if (size <= 0.0) return;
  mat3 T = turn(ax, a);
  vW = p + T * (position * size);
  vN = T * normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const LOOSE_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc;
varying float vHot;
void main() {
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  float tone = hash21(floor(vLoc.xz * 9.0) + 3.0);
  vec3 col = shadeMetal(vW, normalize(vN), V, vec3(0.05 + 0.03 * tone), 0.3 + 0.2 * tone, 1.0) + ember((1.6 * vHot + 0.7 * uMetal) * smoothstep(0.35, 0.75, vnoise(vLoc * 6.0 + 11.0)));
  gl_FragColor = vec4(fogIt(col, dist) * smoothstep(0.2, 1.2, dist), 1.0);
}`;

// Arcs: one hit on a beat, gone within it. Closed, from the claws into the core; open, from the claws' tips and the
// wall to the giant logo's rim. A new path each beat.
const ARC_N = 14, ARC_SEG = 26;
const ARC_VS = GLSL_MACHINE + /* glsl */ `
varying float vAcross, vA;
float jag(float t, float s) {
  float a = 0.0, k = 1.0, f = 3.0;
  for (int i = 0; i < 4; i++) { float x = t * f + s * 17.0; float n = floor(x); a += k * (mix(hash11(n + s * 91.0), hash11(n + 1.0 + s * 91.0), fract(x)) - 0.5); k *= 0.55; f *= 2.3; }
  return a;
}
vec3 path(float id, float t, float bn) {
  float s = hash11(id * 7.31 + mod(bn, 509.0) * 3.17), s2 = hash11(id * 3.77 + mod(bn, 509.0) * 1.93);
  float arm = floor(s * ARMS);
  float ang = (arm + 0.5) * TAU / ARMS + uRingRot;
  vec2 er = vec2(cos(ang), sin(ang));
  vec3 A, B;
  if (uOpen < 0.5) {
    A = vec3(er * (HINGE - 1.75), RING_Z + uHubZ + 0.25);
    float ba = ang + (s2 - 0.5) * 1.4;
    B = vec3(cos(ba) * 1.45, sin(ba) * 1.45, uCoreP.z + 0.4);
  } else {
    float wa = s2 * TAU;
    float side = cos(wa) < 0.0 ? -1.0 : 1.0;
    A = vec3(cos(wa) * 6.7, sin(wa) * 6.7, -3.4 - 5.0 * s);
    // the logo's rim, in its own frame
    vec3 L = vec3(clamp(cos(wa) * 6.0, -4.7, 4.7), (sin(wa) < 0.0 ? -1.0 : 1.0) * 1.15, 0.1) * uLogoK.w;
    B = vec3(L.xy, uCoreP.z + 6.2 + L.z);
  }
  vec3 d = B - A;
  vec3 u = cross(d, vec3(0.13, 0.21, 0.97));
  u *= inversesqrt(max(dot(u, u), 1e-6));
  vec3 v = cross(d, u);
  v *= inversesqrt(max(dot(v, v), 1e-6));
  float amp = length(d) * 0.2 * sin(PI * t);
  return A + d * t + (u * jag(t, s + 0.01) + v * jag(t, s2 + 0.53)) * amp;
}
void main() {
  float id = position.z, t = position.x;
  float bn = uBeatN;
  float on = clamp((uArcs * 0.75 - hash11(id * 5.7 + mod(bn, 509.0) * 2.71)) * 8.0, 0.0, 1.0) * clamp(uLive * 1.3, 0.0, 1.0) * uPow.w;
  float fade = exp(-uWave.w * 6.5);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAcross = 0.0; vA = 0.0;
  if (on * fade < 0.004) return;
  vec4 c0 = projectionMatrix * viewMatrix * vec4(path(id, t, bn), 1.0);
  vec4 c1 = projectionMatrix * viewMatrix * vec4(path(id, t + (t < 0.99 ? 0.02 : -0.02), bn), 1.0);
  if (c0.w < 0.3 || c1.w < 0.3) return;
  vec2 asp = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  vec2 dir = (c1.xy / c1.w - c0.xy / c0.w) * asp * (t < 0.99 ? 1.0 : -1.0);
  float len = length(dir);
  dir = len > 1e-6 ? dir / len : vec2(1.0, 0.0);
  float wide = max(0.008, 0.17 / c0.w) * (0.45 + 0.55 * fade);
  vec2 s = c0.xy / c0.w * asp + vec2(-dir.y, dir.x) * position.y * wide;
  gl_Position = vec4(s / asp * c0.w, c0.zw);
  vAcross = position.y;
  vA = on * fade * (0.6 + 0.4 * hash11(id + bn));
}`;
const ARC_FS = GLSL_MACHINE + /* glsl */ `
varying float vAcross, vA;
void main() {
  float x = abs(vAcross);
  float core = 1.0 - smoothstep(0.08, 0.2, x), halo = max(1.0 - x, 0.0);
  vec3 col = vec3(1.0) * core * 2.4 + mix(hueOf(uEdge), hueOf(uP1), 0.6) * halo * halo * 0.7;
  gl_FragColor = vec4(col * vA, 1.0);
}`;

// Steam: soft sheets that face the camera, lit by the core. Jets blow out of the walls (every other beat, each vent in
// its turn), and what hangs in the shaft drifts
const STEAM_VS = GLSL_MACHINE + /* glsl */ `
attribute vec4 aRand;
varying vec2 vQ;
varying vec4 vS;   // seed, level, age, -
varying vec3 vLight, vAt;   // its light, and where in the shaft it is
uniform mat4 uCamWorld;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vQ = position.xy; vS = vec4(0.0); vLight = vec3(0.0); vAt = vec3(0.0);
  vec3 p;
  float size, lvl, age, spin;
  if (aRand.w < 0.55) {
    // a jet: six puffs a vent, one after another
    float id = floor(aRand.x * 9.0), puff = fract(aRand.x * 9.0);
    float cyc = uBeatM / 4.0 + hash11(id + 2.0) + 0.0;
    float n = mod(floor(cyc), 256.0);   // (uBeatM wraps at 1024)
    age = fract(cyc) * 1.6 - puff * 0.35;
    if (age <= 0.0 || age >= 1.0) return;
    float ang = hash11(id * 3.1 + n * 1.7) * TAU, zz = mix(-13.0, -2.8, hash11(id * 1.9 + n * 2.3));
    vec2 er = vec2(cos(ang), sin(ang));
    float s = 1.0 - exp(-age * 3.0);
    p = vec3(er * (5.5 + 1.2 * uOver - 4.2 * s) + vec2(-er.y, er.x) * (aRand.y - 0.5) * 1.6 * s, zz + (aRand.z - 0.5) * 1.8 * s + age * 1.5);
    size = 0.25 + 1.9 * s;
    lvl = uAir.y * (1.0 - age) * smoothstep(0.0, 0.08, age) * 0.55;
    spin = aRand.z * TAU + age;
  } else {
    float ang = aRand.x * TAU + uTime * 0.015, rr = 1.2 + 3.8 * sqrt(aRand.y);
    float zz = -mod(aRand.z * 32.0 - uZm - uTime * 0.12, 32.0);   // (uZm wraps at SLEN, two of these)
    p = vec3(cos(ang) * rr, sin(ang) * rr + 0.4 * sin(uTime * 0.1 + aRand.x * 20.0), zz);
    size = 2.3 + 2.4 * fract(aRand.x * 17.0);
    age = 0.5;
    lvl = uAir.x * 0.36 * smoothstep(-32.0, -24.0, zz) * (1.0 - smoothstep(-3.2, -1.2, zz));
    spin = aRand.y * TAU + uTime * 0.05 * (aRand.x - 0.5);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  lvl *= smoothstep(0.6, 2.4, -mv.z);
  if (lvl <= 0.002) return;
  vec3 Ld = uCoreP - p;
  float d2 = dot(Ld, Ld);
  float dzw = p.z - uWave.x;
  float gr = gridAt(p.z, 0.15, 0.6);
  vLight = normCol(uCore) * min(uCoreI, 1.3) * (0.1 + 1.7 / (1.0 + d2 * 0.05)) + normCol(uP1) * (0.05 * gr * uGrid.w + 0.35 * uWave.y * exp(-dzw * dzw * 0.08)) + ember(uMetal) * 0.5
    + normCol(uEdge) * uTorch.w * 0.25 * smoothstep(0.75, 0.97, dot(normalize(p - cameraPosition), uTorch.xyz));
  vS = vec4(aRand.x * 37.0 + aRand.y * 11.0, lvl, age, 0.0);
  mv.xy += rot(spin) * position.xy * size;
  vAt = (uCamWorld * mv).xyz;
  gl_Position = projectionMatrix * mv;
}`;
const STEAM_FS = GLSL_MACHINE + /* glsl */ `
varying vec2 vQ;
varying vec4 vS;
varying vec3 vLight, vAt;
uniform mat4 uHulkInv;
uniform float uHulkOn;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float n = fbm3(vec3(vQ * 1.7 + vS.x, vS.x + uTime * 0.12 + vS.z));
  float d = smoothstep(0.28 + 0.35 * r, 0.85, n + 0.22 * (1.0 - r)) * (1.0 - r * r) * vS.y;
  // it thins out towards the block adrift (a box in its own frame): a flat sheet would be cut by it in a straight line
  if (uHulkOn > 0.5) d *= smoothstep(0.0, 1.3, length(max(abs((uHulkInv * vec4(vAt, 1.0)).xyz + vec3(0.0, 0.16, 0.0)) - vec3(0.93, 1.5, 0.87), 0.0)));
  // thin and lit: it adds its light and hides a little of what is behind it
  gl_FragColor = vec4(vLight * d * 0.55, d * 0.4);
}`;

// ---------------------------------------------------------------------------
/** A long breakdown has an event: this many beats into it, and again and again after that, a block that came loose
 *  crosses the shaft right in front of us and covers the core. */
export const ADRIFT = { FIRST: 28, EVERY: 80, BEATS: 44 };

/** Where the camera stands and looks. It glides from one to the next, never cuts. */
interface Look {
  off: number; angle: number;    // off the axis, and how fast it goes round it (rad a second)
  y: number; z: number;
  aim: number;                   // how much of its offset it looks past: 0 at the axis, 1 straight along the shaft
  fov: number; roll: number;
  spin: number; aper: number;    // the whole shaft's turn (rad a second), and how far near blocks reach in
}
const look = (off: number, angle: number, y: number, z: number, aim: number, fov: number, roll: number, spin: number, aper: number): Look =>
  ({ off, angle, y, z, aim, fov, roll, spin, aper });
/** One look a phrase, chapter by chapter; they differ in a still, not only in motion. */
const LOOKS: Readonly<Record<Chapter, Look[]>> = {
  intro: [look(0.5, 0.05, 0, 0.6, 0.25, 62, 0, 0.02, 0), look(1.7, 0.06, -0.6, 0.2, 0.2, 60, 0.08, 0.02, 0)],
  groove: [
    look(0, 0, 0, 0, 0.25, 66, 0, 0.05, 0),                // straight down the axis
    look(2.6, 0.12, 0, 0, 0.25, 64, 0.12, -0.07, 0.3),     // a wide orbit off the axis
    look(0.5, -0.05, 0, -1.8, 0.25, 64, -0.1, 0.22, 0.8),  // close in on the hub, a fast screw, blocks reaching in
    look(0.6, 0.04, -2.1, -0.6, 0.25, 64, 0.06, -0.02, 0.2), // low, looking up at it
  ],
  // (how near the core is, is the story's: State.dive; these say where we float and look on the way)
  breakdown: [
    look(3.5, 0.045, 0, 0, 0.62, 60, 0.05, 0.01, 0),        // along the wall, the core far down the shaft
    look(3.3, 0.06, 0, -1.4, 0.1, 54, -0.12, -0.01, 0),     // past the plate's edge into the core
    look(3.5, 0.04, 0, -1.2, 1.15, 46, 0.1, 0.012, 0),      // a long lens into the wall of blocks, the core at the side
    look(2.0, -0.05, 0.5, 0, -0.9, 72, -0.2, -0.015, 0),    // wide, leaning out over the shaft
    look(3.7, -0.05, 0, -1.0, 0.45, 57, 0.16, 0.01, 0),     // the other wall, the hub beside it
    look(3.4, 0.05, 0, -0.4, 1.1, 50, -0.06, -0.01, 0),     // across to the blocks we have not seen
  ],
  build: [look(0.7, 0.1, 0, -0.6, 0.25, 62, 0, 0.1, 0.2), look(1.3, 0.16, 0, -0.3, 0.25, 60, 0.1, -0.12, 0.3)],
  drop: [look(0.15, 0.05, 0, 0, 0.25, 66, 0, 0.05, 0)],
  // two for each stretch of 64 beats
  peak: [
    look(0.3, 0.05, 0, 0, 0.25, 66, 0, 0.06, 0), look(1.3, 0.14, 0, 0, 0.32, 66, 0.13, -0.08, 0),
    look(0.5, 0.05, -2.3, -0.1, 0.2, 66, -0.1, 0.1, 0), look(0.5, -0.05, 2.2, -0.1, 0.2, 66, 0.12, -0.1, 0),       // low under it; high over it
    look(2.5, 0.2, 0, 0, 0.25, 66, 0.2, 0.14, 0), look(1.0, -0.12, -1.0, 0.1, 0.15, 67, -0.18, -0.14, 0),     // round its side
    look(0.4, 0.08, 1.4, 0, 0.2, 66, 0.1, 0.16, 0), look(0.6, -0.08, -1.8, 0.1, 0.12, 66, -0.14, -0.16, 0),
  ],
  outro: [look(0.7, 0.04, 0, 0.8, 0.25, 64, 0, 0.02, 0), look(1.9, 0.05, -0.5, 0.9, 0.2, 62, -0.07, -0.02, 0)],
};

/** The gimbals' poses: round the core each turns about its own axis; round the giant logo they are wide hoops. */
const HOOP = [
  { r: 6.2, tilt: 1.24, roll: 0.05, up: 3.35 }, { r: 6.45, tilt: 1.18, roll: -0.06, up: 4.1 }, { r: 6.7, tilt: 1.3, roll: 0.01, up: 4.85 },
];

export class Machine implements Scene {
  name = 'Machine';
  kind: Kind = 'peak';
  bloom = 0.8;
  split = 1;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.05, 400);
  /**
   * Its own exit and entrance (transitions-interface.md), from and into any chapter: it leaves by powering down (a
   * band of light spirals down the shaft into the core from both ends, the panels die behind it and the modules draw
   * back into the walls, the core takes the light in and settles to an ember behind the logo); it comes in by
   * powering up out of its core (the same, backwards); on a drop it slams on (the cut, then in one beat the light
   * bursts out of the core and the modules punch home).
   */
  moves: Moves = {
    exit: { break: { own: 11, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  /** It tells the story itself and draws the drop's bang: the page keeps its hands off its picture. */
  story: OwnStory = { drop: 'own' };
  /** What it teases itself with over another scene. */
  hint = new MachineHint();
  private logo: THREE.Mesh;
  private plate: THREE.Mesh;
  private ring: THREE.Mesh;
  private core: THREE.Mesh;
  private hulk: THREE.Mesh;
  private streak: THREE.Mesh;
  /** The story's values as they are now (they glide to stateOf()). */
  private s: State = Object.assign({}, GROOVE);
  private pose: Look = Object.assign({}, LOOKS.groove[0]);
  private snap = true;
  private lastBeat = 0;
  private far = 0;                   // how far through the chapter, never back in a loop
  private whole: number | null = null; // how long the chapter is, once that was told
  private late = false;              // the bands' swing was under way when it was first heard of
  private dive = 0;                  // how far we have sunk towards the core
  private stepP = 0;                 // the progress the grid and the lamps show: it moves on the beat
  private orbit = 0; private spin = 0; private ringTarget = 0; private ringRot = 0; private aim = 0;
  private dist = 0; private flow = 0; private grid = 1; private lamps = 1;
  private turnA = 0; private turnB = 0; private roll = 0;
  private gimbal = 0;
  private calm = 0; private lvB = 0; private lvM = 0; private lvH = 0;
  private surge = 99; private voice = 0; private hush = 0; private lens = 0; private flare = 0;
  private sinceHit = 99; private held = 0; private ringO = 0;   // beats since the drop's hit; the gimbals' openness then and now
  private barShocks = false; private lastBar = 0;               // the small shock on every bar, once the drop's is over
  private calmFor = 0; private drift = 2; private hurry = false; // beats in this breakdown; the block adrift, -1..1 on its way, 2: none
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();
  private q0 = new THREE.Quaternion(); private q1 = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private eu = new THREE.Euler();
  private v0 = new THREE.Vector3(); private v1 = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);

  constructor() {
    const uni = Object.assign({}, U, M);
    const mat = (vs: string, fs: string, extra?: Partial<THREE.ShaderMaterialParameters>) =>
      new THREE.ShaderMaterial(Object.assign({ uniforms: uni, vertexShader: vs, fragmentShader: fs }, extra || {}));
    const put = <T extends THREE.Object3D>(o: T, order = 0): T => { o.frustumCulled = false; o.renderOrder = order; this.scene.add(o); return o; };
    /** `src` drawn `count` times, its attribute `name` filled by `fill`. */
    const many = (src: THREE.BufferGeometry, count: number, name: string, size: number, fill: (i: number, j: number) => number): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = src.index;
      Object.keys(src.attributes).forEach((nm) => g.setAttribute(nm, src.getAttribute(nm)));
      const d = new Float32Array(count * size);
      for (let i = 0; i < count; i++) for (let j = 0; j < size; j++) d[i * size + j] = fill(i, j);
      g.setAttribute(name, new THREE.InstancedBufferAttribute(d, size));
      g.instanceCount = count;
      return g;
    };
    const rnd = (): number => Math.random();

    // the shaft (the first child: the tests read the scene's uniforms off it)
    put(new THREE.Mesh(many(moduleGeometry(), NR * PER, 'aInst', 2, (i, j) => (j === 0 ? Math.floor(i / PER) : i % PER)), mat(BLOCK_VS, BLOCK_FS)));

    // one more of them, adrift (HULK in the shader)
    this.hulk = put(new THREE.Mesh(moduleGeometry(), mat(BLOCK_VS, BLOCK_FS, { defines: { HULK: 1 } })));

    // the outer wall
    const wallGeo = new THREE.CylinderGeometry(8.6, 8.6, LEN + 20, 72, 1, true);
    wallGeo.rotateX(Math.PI / 2);
    put(new THREE.Mesh(wallGeo, mat(WALL_VS, WALL_FS, { side: THREE.BackSide }))).position.z = -LEN / 2;

    // the hub: the portal ring, the claws, the gimbals
    this.ring = put(new THREE.Mesh(ringGeometry(), mat(RING_VS, RING_FS)));
    put(new THREE.Mesh(many(clawGeometry(), ARMS, 'aArm', 1, (i) => i), mat(CLAW_VS, CLAW_FS)));
    put(new THREE.Mesh(gimbalGeometry(), mat(GIMBAL_VS, GIMBAL_FS, { side: THREE.DoubleSide })));

    // the logo: chrome faces (group 0), glowing bevels and sides (group 1); and the small logo's plate
    this.logo = put(new THREE.Mesh(logoGeometry({ depth: 0.5, bevel: 0.09 }), [mat(LOGO_VS, LOGO_FS), mat(LOGO_VS, LOGO_FS, { defines: { EDGE: 1 } })]));
    const quad = new THREE.PlaneGeometry(2, 2);
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.plate = put(new THREE.Mesh(new THREE.PlaneGeometry(PLATE.W * 2, PLATE.H * 2), mat(LOGO_VS, PLATE_FS, { transparent: true })), 2);

    // the core, and the streak
    const over = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };   // it adds its light and hides alpha of what is behind it
    this.core = put(new THREE.Mesh(quad, mat(CORE_VS, CORE_FS, over)), 1);
    this.streak = put(new THREE.Mesh(quad, mat(GLOW_VS, GLOW_FS, Object.assign({}, add, {
      depthTest: false, // a lens flare, over everything (behind the shaft walls its wings were never drawn)
      uniforms: Object.assign({}, uni, { uSize: { value: new THREE.Vector2(34, 0.38) } }),
    }))), 6);

    // loose parts, dust, sparks, arcs, steam
    put(new THREE.Mesh(many(looseGeometry(), 320, 'aRand', 4, rnd), mat(LOOSE_VS, LOOSE_FS)));
    const N = 1400, pos = new Float32Array(N * 3), rand = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const ang = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 5.0;
      pos[i * 3] = Math.cos(ang) * r; pos[i * 3 + 1] = Math.sin(ang) * r; pos[i * 3 + 2] = -rnd() * 32;
      for (let k = 0; k < 4; k++) rand[i * 4 + k] = rnd();
    }
    const dust = new THREE.BufferGeometry();
    dust.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dust.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    put(new THREE.Points(dust, mat(DUST_VS, DUST_FS, add)), 3);
    const strip = new THREE.BufferGeometry();
    strip.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
    strip.setIndex([0, 2, 1, 1, 2, 3]);
    put(new THREE.Mesh(many(strip, 1500, 'aRand', 4, rnd), mat(SPARK_VS, SPARK_FS, Object.assign({ side: THREE.DoubleSide }, add))), 4);
    const ap: number[] = [], ai: number[] = [];
    for (let i = 0; i < ARC_N; i++) for (let j = 0; j <= ARC_SEG; j++) {
      const b = ap.length / 3;
      ap.push(j / ARC_SEG, -1, i, j / ARC_SEG, 1, i);
      if (j < ARC_SEG) ai.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const arcs = new THREE.BufferGeometry();
    arcs.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3));
    arcs.setIndex(ai);
    put(new THREE.Mesh(arcs, mat(ARC_VS, ARC_FS, Object.assign({ side: THREE.DoubleSide }, add))), 4);
    put(new THREE.Mesh(many(quad, 84, 'aRand', 4, rnd), mat(STEAM_VS, STEAM_FS, {
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    })), 5);

    // the haze, last
    put(new THREE.Mesh(quad, mat(HAZE_VS, HAZE_FS, Object.assign({}, add, { depthTest: false }))), 10);
  }

  enter(): void {
    M.uTwistDir.value = Math.random() < 0.5 ? -1 : 1;
    this.snap = true; // everything takes its place on the first update
    this.surge = 99;
    this.flow = 0;
    this.spin = Math.random() * Math.PI * 2;
    this.orbit = Math.random() * Math.PI * 2;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    M.uPx.value = Math.max(1, h) / 1080;
  }

  update(f: Frame): void {
    const a = f.audio;
    if (!a) return; // a slot the director has not filled yet
    const st = midway(f.story, 0.35), ch = st.chapter;   // (out of a groove it is hot already)
    const dt = Math.max(0, Math.min(f.dt, 0.25));
    const bps = Math.max(0, a.bpm) / 60;
    const fb = a.beatPhase;
    const db = dt * bps;              // the beats of this frame
    const snap = this.snap || (st.entered && st.from === null);   // a scene shown again, with or without enter()
    this.snap = false;
    const ease = (rate: number): number => (snap ? 1 : 1 - Math.exp(-dt * rate));

    // ---- the chapter: every value glides to what it sets ----
    // (what follows the progress goes on through a DJ's loop: it is held, and only a cue far back lets go of it)
    const p0 = clamp01(st.p);
    this.far = snap || st.entered || p0 < this.far - 0.5 ? p0 : Math.max(this.far, p0);
    this.whole = wholeOf(snap || st.entered ? null : this.whole, st);
    const T = stateOf(Object.assign({}, st, { p: this.far }), this.whole), s = this.s;
    if (ch === 'build') T.into = intoAt(p0);   // (the word goes by the track's own count, whatever cue came before)
    // (the two bands swing over from their first beat on or not at all: a length told in the middle of it begins nothing)
    this.late = T.swing > 0 && (this.late || (T.swing > 0.25 && s.swing < 0.03));
    if (this.late) T.swing = 0;
    const k = ease(PACE[ch]);
    const wasApart = s.apart;
    (Object.keys(s) as Array<keyof State>).forEach((n) => { s[n] += (T[n] - s[n]) * k; });
    // (a cue into the open or out of it takes a second at the least: we go ten units with it; a drop may throw us)
    if (!snap && ch !== 'drop') s.apart = wasApart + Math.max(-0.9 * dt, Math.min(0.9 * dt, s.apart - wasApart));
    // the sound's intensity takes beats to rise after a drop, and is low through a build: there the story leads. Only a
    // drop does so at once
    if (ch === 'drop') s.floor = T.floor;
    const inten = clamp01(Math.max(a.intensity, s.floor));
    const pulse = a.beat * inten;
    // the grid and the lamps step on the beat (their progress is held between two) and run at a pace of their own
    // (a loop on the decks throws the progress back a little again and again: what has come on stays on)
    const far = clamp01(st.p);
    if (snap || st.entered) this.stepP = far;
    else if (Math.floor(a.beatPos) !== Math.floor(this.lastBeat)) this.stepP = far > this.stepP - 0.6 ? Math.max(this.stepP, far) : far;
    const run = (now: number, to: number, step: number): number => (snap ? to : now < to ? Math.min(to, now + step) : Math.max(to, now - step));
    const gridBefore = this.grid;
    this.grid = run(this.grid, ch === 'build' ? (falls(st) ? 1 : 0.04 + 0.96 * this.stepP) : T.grid, db / GRID_BEATS[ch]);
    this.lamps = run(this.lamps, ch === 'intro' ? lampDepth(this.stepP) : T.lampTo, db / (ch === 'intro' ? 3 : 2));
    const moving = snap || db <= 0 ? 0 : clamp01(Math.abs(this.grid - gridBefore) / db * 8);

    this.flare += (moving - this.flare) * ease(moving > this.flare ? 12 : 7);

    // ---- the drop's own curves, from its first beat ----
    // They run on a count of their own from the hit: a loop, or a drop taken back, leaves them to run out; and a loop
    // shorter than a beat over the drop's first beat is one hit, not a strobe
    this.sinceHit = Math.min(999, this.sinceHit + db);
    if (snap) this.sinceHit = ch === 'drop' ? Math.max(0, st.beatsIn) : 99;
    else if (st.entered && ch === 'drop' && this.sinceHit > 0.95) {
      this.sinceHit = st.beatsIn < 0.5 ? Math.max(0, st.beatsIn) : 0;
      this.held = this.ringO;
    }
    const b = this.sinceHit;
    const hit = Math.exp(-b * 1.1);
    const over = b < 16 ? Math.sin(b * 2.4) * Math.exp(-b * 0.75) : 0;   // it shoots past its place and settles

    // the held breath: with the drop known, the last beat before it goes dark but for the core's rim. A
    // pure function of the beats to the drop; never on a guess
    // (it comes at once and lets go slowly, so a loop inside it stays dark; the drop itself ends it)
    const breath = ch === 'build' && st.toDrop !== null ? smooth01((1 - st.toDrop) / 0.45) : 0;
    this.hush = snap || ch === 'drop' || breath > this.hush ? breath : this.hush + (breath - this.hush) * ease(1.5);
    const hush = this.hush;
    this.lens = snap || hush > this.lens ? hush : this.lens + (hush - this.lens) * ease(11);   // the lens never lets go at once
    this.voice += ((st.vocal > 0 ? Math.min(1, st.vocal) : 0) - this.voice) * ease(4);

    // ---- the look for this phrase, glided ----
    const v = Math.max(0, f.variant | 0);
    const L = LOOKS[ch][ch === 'peak' ? stretchOf(st) * 2 + v % 2 : v % LOOKS[ch].length], P = this.pose;
    const kl = ease(ch === 'drop' ? 7 : ch === 'breakdown' ? 0.55 : 0.9);
    (Object.keys(P) as Array<keyof Look>).forEach((n) => { P[n] += (L[n] - P[n]) * kl; });
    M.uAper.value = P.aper;
    this.calm += ((ch === 'breakdown' ? 1 : ch === 'intro' || ch === 'build' ? 0 : clamp01(1 - inten * 1.6)) - this.calm) * ease(1.5);
    const ks = ease(8);
    this.lvB += (a.bass - this.lvB) * ks; this.lvM += (a.mid - this.lvM) * ks; this.lvH += (a.high - this.lvH) * ks;

    // ---- colour routing: the three live colours, rotated per phrase (slower than the looks), and by each drop ----
    const route = (Math.floor(v / 2) + Math.max(0, st.drops)) % 4;
    const C = f.colors;
    const kc = ease(ch === 'drop' ? 12 : 1.2);
    // panels mostly in the saturated colours; the near-white one is an accent, never the flood
    const p1 = route === 1 || route === 3 ? C.c : C.b;
    const p2 = route === 1 || route === 3 ? C.b : route === 2 ? C.a : C.c;
    const p3 = route === 2 ? C.c : C.a;
    // the core and its haze in saturated colour; near-white stays an accent (logo edges, rare panels), and what the
    // core goes to as it heats
    const core = route === 1 || route === 3 ? this.tmp.copy(C.b).lerp(C.c, route === 1 ? 0.5 : 0.25) : this.tmp.copy(C.b);
    core.lerp(C.a, 0.25 * smooth01((s.heat - 0.6) / 0.6) * (1 - 0.6 * s.over));
    M.uP1.value.lerp(p1, kc); M.uP2.value.lerp(p2, kc); M.uP3.value.lerp(p3, kc);
    M.uCore.value.lerp(core, kc);
    M.uEdge.value.lerp(C.a, kc);
    M.uHaze.value.lerp(this.tmp2.copy(C.c).lerp(C.b, 0.5), kc);
    M.uEmber.value.lerp(this.tmp2.copy(C.c).lerp(C.b, 0.06), kc);

    // ---- motion ----
    const live = 0.35 + 0.65 * inten;   // it slows when the music stops
    // the shaft comes apart only once it stands still: no ring goes from one end to the other while its place can be seen
    const still = smooth01(s.apart / WAY.STOP), open = clamp01((s.apart - WAY.STOP) / (1 - WAY.STOP)), apart = smooth01(open);
    M.uApart.value = open;
    this.split = 1 - apart;   // small lit blocks on black: the page's colour split would take them to pieces on every beat
    this.dist = mod(this.dist + db * s.speed * (1 - still) * (live + (1 - live) * s.free), 4096);
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * inten * Math.min(1, s.speed) * (1 - still);
    const zT = (this.dist + shove) * Z_PER_BEAT;
    const laps = Math.floor(zT / LEN);
    M.uZb.value = laps;
    M.uZm.value = zT - laps * LEN;
    this.spin = mod(this.spin + P.spin * dt * live, Math.PI * 2);
    M.uSpin.value = this.spin;
    // the rings click round a notch: the even ones on one beat, the odd ones, the other way, on the next
    const notch = (x: number): number => { const n = Math.floor(x), q = clamp01((x - n) * 2.4); return n + q + Math.sin(q * Math.PI) * 0.12 * (1 - q); };
    const step = (off: number): number => {
      const d = notch((a.beatPos + off) / 2) - notch((this.lastBeat + off) / 2);
      return snap || !(d > 0 && d < 1) ? 0 : d;   // a jump of the music's clock turns nothing, and nothing turns back
    };
    const cw = db * s.counter * live;
    const onward = step(0) * s.gear * (Math.PI * 2 / PER) + cw;
    this.turnA = mod(this.turnA + onward, Math.PI * 2);
    // (the two bands that swing over roll by slowly: at the others' pace such great blocks, some lit and some black, would
    // make every place on the wall flicker)
    this.roll = still > 0 ? this.roll - 0.7 * smooth01(s.swing * 2) * onward : 0;
    M.uRoll.value = this.roll;
    // (come apart, two neighbours are one band: they turn as one, half a block apart)
    const turned = this.turnB + (step(0) * still - step(1) * (1 - still)) * s.gear * (Math.PI * 2 / PER) + cw * (2 * still - 1);
    const half = Math.PI / PER, off = mod(this.turnA + half - turned + half, 2 * half) - half;
    this.turnB = mod(turned + off * still * ease(3), Math.PI * 2);
    M.uTurn.value.set(this.turnA, this.turnB);
    this.lastBeat = a.beatPos;
    // every beat pattern runs on the music's beat clock, never on the scene's own count
    M.uBeatM.value = mod(a.beatPos, 1024);
    M.uChase.value = mod(a.beatPos * 0.5, 1024);
    M.uBeatN.value = mod(Math.floor(a.beatPos), 509 * 8);   // the sparks' and arcs' dice repeat every 509 beats
    this.flow = mod(this.flow + dt * (0.35 + 2.6 * s.heat * s.heat), 4096);
    M.uFlow.value = 2048 - Math.abs(this.flow - 2048);   // its noise has no period: after a quarter of an hour it turns round, it never jumps

    // ---- its own move: the machine powers down (its exit) or up (its entrance; on a drop it slams on) ----
    // exactly the usual picture while no own move plays and at exit 0 and arrive 1; a pure function of the value
    // (nothing integrated, nothing started once), so a change that runs back leaves no trace
    const coreF = powerMove(!f.own || f.exit > 0 ? 'down' : f.moment === 'drop' ? 'slam' : 'up', !f.own ? 0 : f.exit > 0 ? f.exit : f.arrive, M.uPow.value);
    const beatL = M.uPow.value.w;   // the beat's light (wave, bevel flare, surge, sparks) goes with the power

    // ---- the story in the shaders ----
    M.uGrid.value.set(POWER.OFF + (POWER.REST - POWER.OFF) * this.grid, 0.9 * this.flare, s.dead, s.panel * (1 - 0.9 * hush));
    M.uLamp.value.set(this.lamps, s.lamp * (1 - 0.8 * hush), s.windows * (1 - 0.8 * hush));
    M.uGrip.value = hush;
    M.uEclipse.value = hush * s.into;
    M.uGyro.value = s.gyro;
    M.uClimb.value = s.climb;
    M.uFrost.value = s.frost;
    M.uBurst.value = b < 8 ? hit : 0;
    this.bloom = 0.8 - 0.4 * hit * (b < 8 ? 1 : 0);   // the page adds its own on a drop: the picture keeps its blacks
    M.uLive.value = inten;
    M.uOver.value = s.over;
    M.uMetal.value = s.metal * (1 + 0.28 * pulse) * beatL;
    M.uOpen.value = Math.max(0, s.open + 0.12 * over);
    M.uHubZ.value = s.hub;
    M.uAir.value.set(s.steam * beatL * (1 - 0.8 * hush), s.jets * beatL * (1 - 0.8 * hush), s.haze * (1 - 0.75 * hush) * (1 - 0.6 * hit), (1 - 0.6 * s.big) * (1 - 0.6 * hush));
    M.uSparks.value = s.sparks * (1 - hush);
    M.uArcs.value = s.arcs * (1 - hush);
    M.uLoose.value.set(s.afloat, b);
    // the shock: a drop's runs once up the walls; in the overload a small one leaves the core on every bar
    const bar4 = a.barPhase * 4;
    // (a bar's own begin with the first bar line from 8 beats after the hit; by then the drop's has died away)
    if (snap || b < 7) this.barShocks = snap && b >= 8;
    else if (a.barPhase < this.lastBar - 0.4 && b >= 7.8) this.barShocks = true;
    this.lastBar = a.barPhase;
    if (!this.barShocks) M.uShock.value.set(b * 8, Math.exp(-b * 0.35) * smooth01(b * 6) * (1 - smooth01((b - 6) / 2)) * beatL);
    else M.uShock.value.set(bar4 * 8, 0.32 * s.over * inten * Math.exp(-bar4 * 0.7) * smooth01(bar4 * 6) * beatL);

    // ---- the beat wave, the bar's sweep, the phrase ----
    const bar = a.beatInBar === 0 ? 1 : 0;
    const waveAmp = inten * Math.pow(1 - fb, 1.3) * (0.75 + 0.5 * bar) * s.wave * (1 - hush);
    M.uWave.value.set(1.0 - 62 * Math.pow(fb, 0.8), waveAmp * beatL, bar * inten, fb);
    if (a.onPhrase) this.surge = 0;
    this.surge = Math.min(99, this.surge + db);
    M.uSurge.value.set(-62 + 64 * smooth01(this.surge / 1.5), (this.surge < 2.5 ? (1 - this.surge / 2.5) * Math.max(0.25, inten) : 0) * beatL * Math.min(1, s.wave));
    M.uArrive.value = (inten * Math.exp(-Math.pow((fb - 0.1) / 0.09, 2)) * (0.6 + 0.6 * bar) + 0.3 * pulse) * beatL * Math.min(1, s.wave);
    M.uGlint.value = -1.7 + 3.4 * smooth01(a.barPhase / 0.45);
    if (a.onBar) this.ringTarget += Math.PI / 20 * (a.beatIndex % 16 === 0 ? 5 : 1);
    this.ringRot += (this.ringTarget - this.ringRot) * (snap ? 1 : 1 - Math.exp(-dt * 9));
    if (this.ringTarget > 1000) { this.ringTarget -= Math.PI * 200; this.ringRot -= Math.PI * 200; }
    M.uRingRot.value = this.ringRot;
    M.uPulse.value = pulse;
    M.uCalm.value = this.calm;
    M.uDropE.value = a.dropFlash;
    M.uLevel.value.set(Math.min(1.5, this.lvB), Math.min(1.5, this.lvM), Math.min(1.5, this.lvH));
    // the core: it jumps on the beat; in a breakdown it breathes, two bars in, two bars out
    const breathe = 0.5 + 0.5 * Math.sin(a.beatPos * Math.PI / 4);
    M.uCoreI.value = (s.core * (1 + (0.35 + 0.3 * s.wave * (1 - 0.6 * s.over)) * (1 - 0.6 * s.star) * pulse + 0.2 * Math.min(1.5, this.lvB)) * (1 - this.calm * (0.55 - 0.55 * breathe)) + 0.35 * hit) * (1 + 0.45 * this.voice * (1 - s.over)) * (1 - 0.6 * hush) * coreF;
    M.uCoreI.value *= (1 - 0.34 * s.into) * (1 - 0.35 * s.swing);   // (with the word gone into it nothing stands before it: it gives that much less light, and the wall is no brighter; nor is it to blink through the gaps of the two bands)
    M.uHeat.value = s.heat * (1 - 0.25 * this.calm * (1 - breathe)) + 0.2 * hit;

    // ---- the logo: small on its plate before the core; at the drop it comes out of the core at us ----
    const t = f.t;
    const big = Math.max(0, Math.min(1.12, s.big + 0.09 * over));
    const fly = b < 1.5 ? Math.sin(clamp01(b / 1.5) * Math.PI) : 0;   // from inside the core, not past it
    // (drawn into the core it goes back and dwindles to nothing: it is never cut off by the light)
    const left = Math.max(0.012, Math.pow(1 - clamp01(s.into), 1.4)), small = SMALL * left, smallZ = LOGO_Z + s.hub + (CORE_Z + 0.4 - LOGO_Z) * s.into;
    const lz = smallZ * (1 - big) + BIG_Z * big - 1.6 * fly * (1 - Math.min(1, big)) - 0.2 * pulse * (0.4 + 0.6 * s.big);
    const down = this.dive * (1 - Math.min(1, big));
    const scale = (small + (0.95 - small) * big) * (1 - 0.54 * down) * (1 + 0.75 * apart * apart);   // (it grows after the bands have made way)

    // ---- camera: always on the logo or the core, which stay level on screen ----
    const cam = this.camera;
    const sink = this.drift <= 1 ? Math.min(T.dive, 0.8) : T.dive;
    this.dive += (sink - this.dive) * ease(ch === 'drop' ? 7 : ch === 'breakdown' ? 0.8 : 0.5);
    const D = this.dive * (1 - Math.min(1, big)), bare = 1 - D;   // (never with the giant logo in the way)
    const go = 0.4 + 0.6 * inten;
    this.orbit = mod(this.orbit + P.angle * dt * (go + (1 - go) * s.free), Math.PI * 2);
    const tremble = 0.045 * s.shake * (0.4 + 0.6 * pulse) + 0.16 * hit;
    const ox = Math.cos(this.orbit) * P.off * (1 - 0.74 * D) * (1 + 0.8 * apart) + Math.sin(t * 0.31) * 0.3 + tremble * Math.sin(t * 61);
    const oy = Math.sin(this.orbit) * P.off * 0.85 * (1 - 0.74 * D) * (1 + 0.8 * apart) + P.y * bare + Math.cos(t * 0.23) * 0.22 + tremble * Math.sin(t * 73 + 1);
    cam.position.set(ox, oy, P.z * bare + DIVE_Z * D + 0.9 * over * (b < 16 ? 1 : 0) + (10 - 3 * s.near) * apart);
    const roll = P.roll + Math.sin(t * 0.13) * 0.06;
    cam.up.set(Math.sin(roll), Math.cos(roll), 0);
    const bigA = Math.min(1, big);
    const aim = P.aim * bare + 0.15 * D;
    cam.lookAt(ox * aim * (1 - 0.6 * bigA), oy * aim * (1 - 0.6 * bigA), (LOGO_Z - 3 + s.hub) * (1 - bigA) + BIG_Z * bigA);
    cam.fov = P.fov * bare + 43 * D + 2.5 * pulse * (0.4 + 0.6 * Math.min(1, s.wave)) + 24 * hit * smooth01(b * 8) - s.close - 5 * this.lens;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    this.logo.position.set(0, -1.12 * down * (1 - s.into), lz);
    this.logo.visible = scale > 0.013;
    this.logo.rotation.set(Math.sin(t * 0.37) * 0.05 + oy * 0.03, Math.sin(t * 0.29) * 0.09 + ox * 0.035 * (1 - 0.6 * apart), -roll * 0.9 + Math.sin(t * 0.21) * 0.03);
    this.logo.scale.setScalar(scale);
    this.logo.updateMatrixWorld();
    this.plate.position.copy(this.v0.set(0, 0, -0.42).applyMatrix4(this.logo.matrixWorld));
    this.plate.quaternion.copy(this.logo.quaternion);
    const shut = clamp01(1 - M.uOpen.value * 1.6);   // a shutter: solid while it is there, so nothing behind it is switched
    this.plate.scale.set(scale, scale * shut, scale);
    this.plate.visible = shut > 0.001 && this.logo.visible;
    const dim = 1 - 0.8 * s.swing;   // (behind the two bands it goes dark: no chips of it shine through their gaps)
    M.uLogoK.value.set(s.face * (1 - 0.5 * hush) * dim, (0.22 + 0.78 * Math.min(1, s.wave * 0.7 + s.big * 0.6)) * dim, 0.85 * s.metal * smooth01((s.metal - 0.35) / 0.4), scale);
    M.uFlush.value.set(Math.min(-13, -13 + s.hub), -5.2 + s.hub * (1 - big) + (BIG_Z - LOGO_Z) * big);

    // ---- the hub ----
    const cz = CORE_Z + s.hub;
    M.uCoreP.value.set(0, 0, cz);
    M.uStar.value.set(1 + 2.2 * s.star, s.star);
    this.core.position.set(0, 0, cz);
    this.streak.position.set(0, 0, (cz + 0.5) * (1 - big) + (lz - 0.6) * big);
    this.ring.position.z = RING_Z + s.hub;
    this.ring.rotation.set(oy * 0.02, ox * 0.02, 0);
    const gd = db * s.gimbal * (live + (1 - live) * s.free);
    this.gimbal = mod(this.gimbal + gd, Math.PI * 200);
    // a drop throws them out past us and out of sight (its first 0.7 beats); then they close in round the giant logo
    const back = smooth01(s.stand * 2), rise = smooth01(s.stand * 2 - 1);
    const thrown = clamp01(b / 0.7);
    if (snap) this.held = 0;
    const g = this.gimbal, o = this.ringO = b < 0.7 ? this.held : Math.min(1, smooth01(s.open));
    const out = b < 0.7 ? 13 * thrown * thrown : b < 16 ? 9 * Math.exp(-(b - 0.7) * 1.5) : 0;
    const R = M.uGimR.value, A = M.uGimA.value, mm = M.uGimM.value;
    for (let i = 0; i < 3; i++) {
      const H = HOOP[i];
      // (they come forward as wide as the plate, clear of its corners: first they open, then they come)
      const wide = smooth01(s.gyro * 1.7), forth = smooth01(s.gyro * 1.7 - 0.7);
      const rr = ((1.9 + 0.32 * i + (1.74 - 0.07 * i) * wide) * (1 - o) + (H.r * (1 - rise) + H.up * rise) * o) * (1 + 0.8 * apart) + out;
      if (i === 0) R.x = rr; else if (i === 1) R.y = rr; else R.z = rr;
      const own = (i === 1 ? -1 : 1) * g * (0.7 + 0.15 * i);
      if (i === 0) A.x = own; else if (i === 1) A.y = own; else A.z = own;
      // closed: a gyroscope, each ring about its own axis; open: a hoop round the logo that sways
      this.q0.setFromEuler(this.eu.set(g * [0.5, -0.31, 0.2][i] + i, g * [0.23, 0.42, -0.36][i] + i * 2.1, 0));
      const sw = a.beatPos * Math.PI / 16 + i * 2.1;
      this.q1.setFromEuler(this.eu.set(-H.tilt + 0.06 * Math.sin(sw), 0, H.roll + 0.03 * Math.cos(sw * 0.5) - roll * 0.9, 'ZXY'));
      // to stand up, a hoop first draws back behind the logo, then rises there
      this.q1.slerp(this.q2.setFromEuler(this.eu.set(0.1 * Math.sin(sw), 0.1 * Math.cos(sw), 0)), rise);
      this.q0.slerp(this.q1, o);
      this.v0.set(0, 0, cz + (lz + 0.3 - cz) * forth).lerp(this.v1.set(0, oy * 0.3 * (1 - back), lz - 0.3 - 2.5 * back), o);
      mm[i].compose(this.v0, this.q0, this.one);
      // the hoops are flat towards the camera, which stands close: their depth is pressed
      const sq = 1 - 0.62 * o * (1 - rise), e = mm[i].elements;
      e[2] *= sq; e[6] *= sq; e[10] *= sq;
    }

    // ---- the two bands that swing over: each leans just so that its near side goes by before the logo ----
    if (s.swing > 0.0005) {
      const axis = this.logo.rotation.z, at = (R: number, off: number): number => {
        const near = cz + R, share = (near - lz) / Math.max(1, cam.position.z - lz);   // where our line to the logo passes the band's depth
        return Math.acos(Math.max(-0.5, Math.min(0.5, (share * (cam.position.y * Math.cos(axis) - cam.position.x * Math.sin(axis)) + off) / R)));
      };
      M.uSwing.value.set(s.swing, at(BANDS.OUT - 7 * BANDS.STEP, 0.5), at(BANDS.OUT - 6 * BANDS.STEP, -0.62), axis);
    } else M.uSwing.value.x = 0;

    // ---- the block adrift: across the line from us to the core, near enough to cover it, turning slowly ----
    // under way on a count of its own (a loop does not throw it back), and whatever comes next it leaves the frame before it goes
    // (it sets out on its beat of the track's own count, and after a cue back it makes way for the next)
    const was = this.calmFor;
    this.calmFor = snap || ch !== 'breakdown' ? 0 : st.beatsIn;
    if (this.calmFor < was - 17) this.hurry = true;
    const due = (x: number): number => Math.floor((x - ADRIFT.FIRST) / ADRIFT.EVERY);
    if (snap) this.drift = 2;
    else if (this.drift > 1) { this.hurry = false; if (this.calmFor >= ADRIFT.FIRST && due(this.calmFor) > due(was) && this.calmFor - was < 2 && this.dive < 0.7) this.drift = -1; }
    else this.drift += db * 2 / ADRIFT.BEATS * (ch === 'breakdown' ? (this.hurry ? 3 : 1) : ch === 'build' ? 3 : 24);
    const hq = this.drift;
    this.hulk.visible = hq <= 1;
    M.uHulkOn.value = hq <= 1 ? 1 : 0;
    M.uShade.value = hq <= 1 ? smooth01((Math.abs(hq) - 0.1) / 0.45) : 1;
    if (hq <= 1) {
      const away = this.v0.set(0, 0, cz).sub(cam.position).normalize().multiplyScalar(Math.min(4.3, cam.position.z - lz - 2.2)).add(cam.position);
      // slowest in the middle; it comes out of the wall on one side and goes into it on the other
      const x = 11 * (0.3 * hq + 0.7 * hq * hq * hq);
      away.add(this.v1.set(-Math.sin(this.orbit), Math.cos(this.orbit), 0.12).multiplyScalar(x));
      this.q0.setFromEuler(this.eu.set(0.5 + 0.9 * hq, 0.35 - 0.7 * hq, 0.25 + 0.5 * hq));
      M.uHulkM.value.compose(away, this.q0, this.one);
      M.uHulkInv.value.copy(M.uHulkM.value).invert();
    }

    // ---- the torch, sweeping slowly along the wall we drift past ----
    this.aim = mod(this.aim + dt * 0.19, Math.PI * 200);
    this.v0.set(Math.cos(this.orbit + 0.5 * Math.sin(this.aim)) * 4.6, Math.sin(this.orbit + 0.5 * Math.sin(this.aim)) * 4.6, -7.5 - 3.5 * Math.sin(this.aim * 0.63)).sub(cam.position).normalize();
    M.uTorch.value.set(this.v0.x, this.v0.y, this.v0.z, s.torch * beatL);

    M.uLogoInv.value.copy(this.logo.matrixWorld).invert();
    M.uCoreL.value.copy(M.uCoreP.value).applyMatrix4(M.uLogoInv.value);
    M.uCamWorld.value.copy(cam.matrixWorld);
    M.uProjInv.value.copy(cam.projectionMatrixInverse);
  }
}
