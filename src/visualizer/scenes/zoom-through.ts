// Zoom Through: into the light. An endless fall through nested Aphex logos, in real depth, told as one story.
//
// The nest is one solid logo slab repeated at smaller and smaller scales
// around a fixed point that sits in the logo's own upper gap (the open row
// above the H's crossbar). Each logo is S times the next one in, so the
// camera flies through the gap of one logo straight into the gap of the
// next, for ever, with no seam: moving one layer forward is the same
// picture scaled by S. A light at the fixed point (the core) rim-lights the
// inner walls and pours through the letters as shafts in the haze; because
// the nest is self-similar around that light, every layer casts the very
// same logo-shaped shadow cone, so the shafts cost one lookup per sample.
//
// It is one world, and the story (Frame.story) moves us through it:
//   intro      a point of light far below; it becomes a tiny logo, and the nest lights up from the core out to us
//   groove     the fall: one logo a bar, on the bar, a push on every beat; as it goes on the letters fill with light
//   breakdown  the fall stops and we turn over: above us stands the ladder, every logo we fell through, hung from the
//              star we came from, the letters' own light falling down through them; late in a long one it winds itself up
//              into a spiral. Behind it the Milky Way as it was photographed, round the star a real nebula, and beside it
//              the telescope that photographed that, its golden mirror turning towards us (zoom-through-webb.ts)
//   build      we turn over and fall again, each logo faster than the last and each on a beat, towards a light that
//              grows into a sun
//   drop       the light: one burst with a giant logo black in it, right across the screen; then its letters take fire
//              and the light pours through them at us, and with each bar more of the hall behind it comes up
//   peak       it stays, and the hall of mirrors is lit all the way down: the logo above, below and beside us for ever,
//              a wave of light running out through it on every kick. Every phrase the hall is built another way (rows,
//              wheels turning round us, a floor and a ceiling), and on every second one we fall through the giant logo:
//              for two bars nothing stands before us but the hall and a point of light, then the next one comes up out of
//              it. By the end of it the whole hall burns
//   outro      the hall goes dark, the fall runs backwards: the logos shrink away, a step on every beat, into the point
// Every chapter is a state (poseOf) that can be held for ever; from any one to any other the picture eases over (Glide).
//
// Music: everything on the beat follows the music's clock; a pulse of light leaves the core on the off-beat and lands
// on the big logo on the kick; the trims and the dust follow the bands; every phrase changes the camera and the
// colour routing. Each logo of the nest is another machine: plates, an LED wall, circuit traces, fluted glass.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene, U } from '../scene';
import { Stock } from '../stock';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { pageRenderer } from './kit';
import { ZoomThroughHint } from './zoom-through-hint';
import { COLOURS, NEBULA, Webb, webbAt } from './zoom-through-webb';

/** Each logo is this many times the next one in; and how high its gap lies above its middle (S and OL in the shader). */
const NEST = 6;
const CORE_Y = 0.096;
/** Beats from one logo to the next in the groove: one a bar, its plane on the bar line. */
const BEATS_A_LOGO = 4;
/** How much each layer's cycle lingers (0: not at all), and where: just after a pass, the next logo a third of the screen wide. */
const WARP = 0.5;
const WARP_AT = 0.08;
/** How hard the kick pushes the fall (1: it stands still at the end of each beat). */
const PUSH = 0.9;
/** The ladder: how far we turn over to look up at it (radians). */
const TURN = 2.79;
/** How wide the giant logo stands: this share of the screen's width (and on a very wide one no higher than two thirds of it); the kick takes it no further than the edge. */
const GIANT = 0.9;
/**
 * Its own move (transitions-interface.md): the light's front, in log-depth (layers from the camera), from where
 * the whole nest is lit (OUT_FROM: nearer than the passing layer) to where all of it is dark, the nebula too
 * (OUT_TO: past the deepest layer drawn, NL = 5, and the nebula behind it at 6); its softness; the flare riding it;
 * and how much wider the lens is when an entrance begins (it closes to the usual one as the light pours out: a push
 * into the nest on top of the flight; an exit leaves the lens alone, so the flight never runs backwards on screen).
 */
export const OUT_FROM = -1.2;
export const OUT_TO = 7.5;
export const OUT_SOFT = 0.7;
export const OUT_FLARE = 1.3;
export const OUT_LENS = 0.2;
/**
 * Where the front is when the move is at g (0..1): it spends the move on the logos one can see (a logo two
 * layers in is a thirty-sixth of the first one's size), then runs through the deep ones into the core at the end.
 * Rises all the way (its slope is never below 4.2), so the front never steps back while the move goes on.
 */
export function outFront(g: number): number {
  const g3 = g * g * g;
  return OUT_FROM + 4.2 * g + (OUT_TO - OUT_FROM - 4.2) * g3 * g3;
}

// ---- The story: where the picture stands at each moment of each chapter ----

/** Everything a chapter sets. All of it eases from one chapter to the next (Glide). */
export interface Pose {
  turn: number;   // 0: looking down the fall; 1: turned over, looking back up the ladder
  rate: number;   // logos a beat while the fall runs free (below 0: they shrink away)
  hold: number;   // 1: the giant logo stands across the screen
  front: number;  // the nest is lit from the core out to this log-depth (LIT: all of it)
  core: number;   // the size of the light ahead (its radius, in screen heights)
  glow: number;   // its strength
  haze: number;   // the shafts in the haze
  stars: number;
  ladder: number; // the ladder's light
  wide: number;   // the ladders to its left and right
  open: number;   // the light through the giant logo's letters
  beam: number;   // how long its beams are
  hall: number;   // how much of the hall of mirrors is lit
  bloom: number;
  solid: number;  // the nest's and the ladder's letters: 0 outlines, 1 filled with light
  fire: number;   // the hall's: 0 outlines, 1 all of them burning
  far: number;    // the star the ladder hangs from
  look: number;   // how much further up the ladder we look (radians)
  door: number;   // light flooding in on the bar, as we come through a gap
  gate: number;   // the rings the build races through
  spiral: number; // how far the ladder has wound itself up
  split: number;  // how much of the page's colour split: little where the picture is points of light on black
}
const FIELDS: Array<keyof Pose> = ['turn', 'rate', 'hold', 'front', 'core', 'glow', 'haze', 'stars', 'ladder', 'wide', 'open', 'beam', 'hall', 'bloom', 'solid', 'fire', 'far', 'look', 'door', 'gate', 'spiral', 'split'];
/** The front when the whole nest is lit: nearer than the passing logo, so the shader's toldAt() is exactly 1 on every layer. */
export const LIT = -1.2;

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function smooth(x: number): number { const k = clamp01(x); return k * k * (3 - 2 * k); }
function mix(a: number, b: number, k: number): number { return a + (b - a) * k; }

/** From 0 to 1, softly at both ends. */
function turnOf(x: number): number { const k = clamp01(x); return k * k * k * (10 + k * (6 * k - 15)); }

/** Where the picture stands: a pure function of the story, so a chapter can be entered anywhere and held for ever. */
export function poseOf(s: Readonly<Story>): Pose {
  const p = clamp01(s.p), inn = s.beatsIn > 0 ? s.beatsIn : 0;
  // the stakes: 0 before the first drop, then 1, then 2 (a drop and its peak count as the round they end)
  const again = Math.min(2, Math.max(0, (s.drops || 0) - (s.chapter === 'drop' || s.chapter === 'peak' ? 1 : 0)));
  const o: Pose = { turn: 0, rate: 1 / BEATS_A_LOGO, hold: 0, front: LIT, core: 0, glow: 1, haze: 1, stars: 0.25, ladder: 0, wide: 0, open: 0, beam: 0, hall: 0, bloom: 1, solid: 0.3, fire: 0, far: 1, look: 0, door: 0, gate: 0, spiral: 0, split: 0.5 };
  if (s.chapter === 'groove') {
    // as it goes on the logos fill with light, the haze thickens, the stars go, and the light ahead begins to have a size
    o.door = 1;
    o.solid = mix(0.25, 1.3, p);
    o.haze = mix(0.8, 1.25, p);
    o.stars = mix(0.45, 0.1, p);
    o.core = 0.012 * p;
  } else if (s.chapter === 'intro') {
    // a point for the first moments, then a tiny logo, then logo after logo out towards us
    o.front = mix(3.7, LIT, Math.pow(smooth((p - 0.06) / 0.94), 0.85));
    o.rate = mix(0.02, 1 / BEATS_A_LOGO, p * p * p);
    o.haze = 0.4 + 0.6 * p;
    o.split = 0.15 + 0.35 * p;
    o.glow = 1.7 - 0.7 * p;
    o.stars = 1 - 0.55 * smooth((p - 0.5) / 0.5);
    o.solid = 0.25;
  } else if (s.chapter === 'breakdown') {
    o.turn = 1;
    o.rate = 0.01;
    o.ladder = 1;
    o.bloom = 0.8;
    o.wide = again > 0 ? 0.55 + 0.25 * again : 0;
    o.split = 0.15;
    // as it goes on we sink: the star goes further off, we look straighter up, the letters fill, and late it winds itself up
    o.spiral = smooth((p - 0.35) / 0.65);
    o.far = mix(1.5, 0.35, p);
    o.look = mix(-0.06, 0.12, p);
    o.solid = mix(0.2, 1.2, p);
    o.stars = 0.9;
    o.haze = 0.8;
  } else if (s.chapter === 'build') {
    o.rate = mix(1 / BEATS_A_LOGO, 1 + 0.12 * again, p * p);
    o.core = 0.012 + (0.29 + 0.03 * again) * Math.pow(p, 2.2);
    o.glow = 1 + 0.6 * p;
    o.haze = 1 + 0.5 * p;
    o.gate = smooth(4 * p);
    o.solid = mix(0.6, 0.15, p);
    o.split = 0.35;
    o.bloom = 1 - 0.35 * p;
    o.stars = 0.25 * (1 - p);
  } else if (s.chapter === 'drop') {
    // the hit, then the picture unfolds: another part of the hall on the first beat of each bar that follows
    const u = smooth(inn / 14);
    o.rate = 0;
    o.hold = 1;
    o.open = 1;
    o.beam = mix(3.4, 2.2, u);
    o.glow = mix(1.9, 1.4, u);
    o.core = mix(0.05, 0.02, u);
    o.haze = mix(0.8, 0.4, u);
    o.stars = 0;
    o.hall = 0.17 * (smooth(inn - 4) + smooth(inn - 8) + smooth(inn - 12));
    o.bloom = mix(1.1, 0.85, u);
    o.split = mix(1, 0.4, smooth(inn / 2));
  } else if (s.chapter === 'peak') {
    o.rate = 0;
    o.hold = 1;
    o.open = 0.9;
    o.beam = 2.2;
    o.glow = 1.4;
    o.core = 0.02;
    o.haze = 0.4;
    o.stars = 0;
    o.hall = mix(0.51, 0.86 + 0.07 * again, smooth(inn / 8));
    o.fire = p; // as it goes on the whole hall takes fire
    o.bloom = 0.85;
    o.split = 0.4;
  } else if (s.chapter === 'outro') {
    o.rate = -mix(0.16, 0.09, p);
    o.front = mix(LIT, 0.85, smooth(p * 1.6));
    o.glow = 1.3;
    o.haze = mix(0.9, 0.7, p);
    o.split = mix(0.5, 0.15, p);
    o.solid = mix(0.7, 0.3, p);
    o.stars = 0.25 + 0.65 * p;
  }
  return o;
}

/** How many beats the picture takes from the chapter before into this one (but a drop's hit comes at once, under its own burst). */
export function glideBeats(to: Chapter): number {
  return to === 'breakdown' ? 12 : to === 'build' ? 6 : to === 'outro' ? 12 : to === 'intro' ? 6 : 4;
}

/**
 * From any chapter to any other without a jump: a blend from the picture as it stood to the chapter's own pose, which
 * goes on moving meanwhile. So nothing ever leaves the range between the two, and the pose is followed exactly once the
 * glide is done.
 */
export class Glide {
  shown: Pose = poseOf(STORY_AT_REST);
  private from: Pose | null = null;
  private age = 0;
  private len = 0;
  private lastIn = 0;
  /**
   * One frame, `db` beats after the last. `changed`: another chapter than the last frame's; `cut`: there is no picture
   * before it, or a drop's burst covers it. A jump inside a chapter (a loop, a cue) glides too.
   */
  step(s: Readonly<Story>, db: number, changed: boolean, cut: boolean): Pose {
    const o = poseOf(s);
    const jumped = Math.abs(s.beatsIn - this.lastIn - db) > 0.5;
    this.lastIn = s.beatsIn;
    if (cut) this.from = null;
    else if (changed || jumped) {
      this.len = changed ? glideBeats(s.chapter) : 4;
      this.age = 0;
      this.from = this.shown;
    } else this.age += db;
    if (this.from && this.age >= this.len) this.from = null;
    if (this.from) {
      const x = this.age / this.len, k = turnOf(x);
      const lit = turnOf(o.ladder > this.from.ladder ? x / 0.4 : (x - 0.6) / 0.4); // lit before we look up at it, and until we have looked away
      for (const f of FIELDS) o[f] = mix(this.from[f], o[f], f === 'ladder' || f === 'wide' ? lit : k);
    }
    this.shown = o;
    return o;
  }
}

const FRAG = /* glsl */ `
uniform sampler2D uFine;  // the logo's distance field, fine (see fineSdf)
uniform float uZoom;     // layers travelled (continuous; wraps on a whole layer)
uniform vec3 uRo;        // camera position (the core is the origin; the fall is down -z, the ladder up +z)
uniform mat3 uCamM;      // camera basis: right, up, forward
uniform float uFoc;      // focal length
uniform vec4 uWave;      // x: beat wave depth (layers from the camera), y: its strength, z: drop shock depth, w: shock strength
uniform vec4 uFx;        // x: core flare, y: zoom speed (streaks), z: beams, w: beam angle
uniform vec4 uRoute;     // x: trim colour offset, y: core warmth, z: haze colour, w: phrase accent
uniform float uSweep;    // reflection sweep position (bar)
uniform float uCalm;     // 0 with the kick in, 1 deep in a breakdown
// Its own exit and entrance: the light drawn back into the core (and poured back out of it).
// x: the light's front in log-depth (layers from the camera; dark nearer than it), y: its softness,
// z: the flare riding the front, w: how far the light has gone (exactly 0 while the show simply plays)
uniform vec4 uOut;
uniform vec4 uLight;     // the story's own front: x: nest lit only deeper than this, y: its softness, z: stars, w: shafts in the haze
uniform vec4 uCore;      // the light ahead: x: its radius (screen heights), y: its strength, z: the hit's burst, w: beats since the hit (99: none)
uniform vec4 uHall;      // the hall of mirrors: x: how much of it is lit (0..1), y: its flow, z: the kick's wave (rings), w: colour turn
uniform float uGone;     // 1: we have fallen through the giant logo and the next one is still dark, far ahead
uniform vec4 uGiant;     // the giant logo: x: light through its letters, y: length of the beams, z: hall scale, w: a kick 0..1
uniform vec4 uBody;      // x: how far the letters are filled with light, y: the hall's, z: the ladder's star, w: the share of the haze's samples taken (fewer on a very fine screen)
uniform float uForm;     // how the hall is built: 0 rows above and below, 1 wheels round us, 2 a floor and a ceiling
uniform float uSpin;     // how far the hall's wheels have turned (radians)
uniform vec4 uFall;      // x: light flooding in as we come through a gap, y: the gates, z: how far the ladder winds up, w: how much of the hit is still let through (its own exit takes it)
uniform vec2 uRing;      // the drop's ring of light: x: beats since the last one began, y: how strong it began
uniform sampler2D uNight; // the Milky Way, a flat window of the sky (live/night/)
uniform sampler2D uWebb;  // the telescope beside the ladder, as the camera sees it
uniform vec2 uWebbAt;     // x: how far off it is, y: 1 when there is one to look for
uniform vec4 uLad;       // the ladder: x: its light, y: its climb, z: side ladders 0..1, w: where the slow light is on it (rungs)

const float S = 6.0;
const float LNS = 1.79175947;
const float A = 1.0;              // a layer's face sits at depth A * scale from the core
const float TH = 0.14;            // slab depth, per unit of scale
const vec2 OL = vec2(0.0, 0.096); // the core, in logo units (the middle of the upper gap: the next logo fits in it whole)
#define NL 5
#define NH 24
#define NP 28
#define NC 18
#define NR 11
#define NK 6
const float LS = 0.92;            // a rung's scale
const float LD = 1.25;            // rung to rung
const float LB = 1.5;             // how far beside us the ladder stands
const float LT = 0.42;            // how far a rung leans towards us (radians); the ones beside and below us turn to face us
const float LW = 2.7;             // ladder to ladder
const vec2 HC = vec2(2.7, 1.0);   // a cell of the hall, in logo units
const float HD = 1.55;            // plane to plane of the hall, in logo units

// Signed distance to the logo, in logo units (exact inside the logo's box, a safe bound outside it)
float sdLogo(vec2 q) {
  vec2 b = vec2(1.0, 0.25);
  vec2 c = clamp(q, -b, b);
  float d = texture2D(uFine, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r;
  float o = length(q - c);
  return o > 0.0 ? max(o, d - o) : d;
}
vec2 sdGrad(vec2 q) {
  vec2 e = vec2(4.0 / 1024.0, 0.0);
  vec2 g = vec2(sdLogo(q + e.xy) - sdLogo(q - e.xy), sdLogo(q + e.yx) - sdLogo(q - e.yx));
  return g / max(length(g), 1e-6);
}
float boxLine(float x, float w, float fp) {
  return max(0.0, min(x + 0.5 * fp, w) - max(x - 0.5 * fp, -w)) / fp;
}
// A glowing line whose light on screen stays about the same however close it comes:
// past a few pixels wide its body dims and a thin hot core carries it (like a tube seen close)
float glowLine(float x, float w, float fp) {
  float g = clamp(2.5 * fp / w, 0.2, 1.0);
  return boxLine(x, w, fp) * g * (0.3 + 0.7 * g) + boxLine(x, min(w, 1.5 * fp), fp) * (1.0 - g);
}
${COLOURS}${NEBULA}vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float sq(float x) { return x * x; }
// The way a point lies from the middle (nothing at the middle itself): noise over it has no seam as an angle would
vec2 dirOf(vec2 v) { return v / max(length(v), 1e-5); }
float vnoise(vec2 q) {
  vec2 i = floor(q), f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}
float vnoise3(vec3 q) {
  float k = floor(q.z), f = q.z - k;
  return mix(vnoise(q.xy + k * vec2(37.1, 17.3)), vnoise(q.xy + (k + 1.0) * vec2(37.1, 17.3)), f * f * (3.0 - 2.0 * f));
}
// Smoke in the light's own projection (qc), at a depth counted in half logos of the whole fall: it comes up past us as
// we fall. The depth repeats every 64 of its steps, which the fall's wrap (1024 logos) is a whole number of.
float smoke(vec2 qc, float deep) {
  float k = floor(deep), f = deep - k;
  f = f * f * (3.0 - 2.0 * f);
  return mix(vnoise(qc * 5.0 + mod(k, 64.0) * vec2(13.7, 7.3)), vnoise(qc * 5.0 + mod(k + 1.0, 64.0) * vec2(13.7, 7.3)), f);
}
// Is the light from the core reaching this point? (the shared shadow cone of every layer)
float coneLit(vec3 X, float soft) {
  if (X.z <= 1e-4) return 1.0;
  return smoothstep(-soft, soft, sdLogo(OL + A * X.xy / X.z));
}
// Light pulse travelling out of the core: how much of it is at log-depth L (layers from the camera)
float pulseAt(float L) {
  return uWave.y * exp(-sq((L - uWave.x) * 2.2)) + uWave.w * exp(-sq((L - uWave.z) * 1.4));
}
// Its own move: how lit a thing is at log-depth L (exactly 1 while the show simply plays). Behind the front
// a logo keeps an ember, so the nest still reads as dark logos round the core.
float litAt(float L, float ember) {
  return uOut.w > 0.0 ? mix(ember, 1.0, smoothstep(uOut.x - uOut.y, uOut.x + uOut.y, L)) : 1.0;
}
// The story's front: the nest is lit from the core out to here (the intro lights it logo by logo, the outro lets it go)
float toldAt(float L) { return smoothstep(uLight.x - uLight.y, uLight.x + uLight.y, L); }
// The flare riding the front: each logo's trim catches the light as it goes past (0 while the show simply plays)
float flareAt(float L) {
  return uOut.z * exp(-sq((L - uOut.x) / max(uOut.y, 0.05)));
}

// ---- What a logo's face is made of: every logo of the nest is another machine (kind 0..3, by its id) ----
// q: logo units, ins: how far inside the edge, fp: a pixel in logo units, near: 0 far .. 1 close (details fade in)
vec3 faceOf(float kind, vec2 q, float ins, float fp, float lid, vec3 trimC, vec3 coreC, float pulse) {
  float inner = smoothstep(0.030, 0.036, ins);
  if (kind < 0.5) {
    // small plates with hairline gaps, each a slightly different tone
    vec2 pf = fract(q * vec2(34.0, 68.0));
    float show = 1.0 - smoothstep(0.0005, 0.0016, fp);
    float tone = hash21(floor(q * vec2(34.0, 68.0)) + lid * 7.0);
    float gap = max(boxLine(min(pf.x, 1.0 - pf.x) / 34.0, 0.00045, fp), boxLine(min(pf.y, 1.0 - pf.y) / 68.0, 0.00045, fp));
    return trimC * inner * show * (0.05 * step(0.86, tone) * (0.4 + pulse) - 0.012 * gap) + neon(uColC) * 0.012 * tone * inner * show;
  }
  if (kind < 1.5) {
    // an LED wall: round dots, a slow figure running over them, brighter as the pulse lands
    float n = 40.0;
    vec2 g = q * n, c = floor(g), f = fract(g) - 0.5;
    float dot1 = 1.0 - smoothstep(0.42 - max(0.16, 1.5 * fp * n), 0.42, length(f));
    float wave = 0.5 + 0.5 * sin(q.x * 8.4 + 1.4 * sin(q.y * 14.0 + lid) - uSweep * 3.4906585);
    float on = smoothstep(0.35, 1.0, wave);
    return trimC * inner * mix(dot1, 0.5, smoothstep(0.05, 0.10, fp * n)) * (0.06 + (0.34 + 0.5 * pulse) * on);
  }
  if (kind < 2.5) {
    // circuit traces: lines that turn at the cells, with sparks running along them
    float n = 26.0;
    vec2 g = q * n, c = floor(g), f = fract(g) - 0.5;
    float h = hash21(c + lid * 13.0);
    float d1 = h < 0.5 ? min(abs(length(f - vec2(0.5, 0.5)) - 0.5), abs(length(f + vec2(0.5, 0.5)) - 0.5))
                       : min(abs(length(f - vec2(-0.5, 0.5)) - 0.5), abs(length(f + vec2(-0.5, 0.5)) - 0.5));
    float w = fp * n;
    float ln = clamp((0.055 - d1) / max(w, 0.02) + 0.5, 0.0, 1.0) * (1.0 - smoothstep(0.25, 0.8, w)) + 0.11 * smoothstep(0.25, 0.8, w);
    float run = smoothstep(0.80, 1.0, sin((c.x + c.y * 0.7) * 0.55 - uSweep * 6.9813170 + 4.0 * h));
    return trimC * inner * ln * (0.10 + (0.7 + 0.8 * pulse) * run);
  }
  // fluted glass: ribs that carry the core's light, strongest towards the gap
  float n = 48.0, x = fract(q.x * n) - 0.5;
  float rib = mix(1.0 - 4.0 * x * x, 0.66, smoothstep(0.3, 0.8, fp * n));
  float glow = exp(-dot((q - OL) * vec2(2.0, 5.0), (q - OL) * vec2(2.0, 5.0)));
  return mix(coreC, trimC, 0.5) * inner * rib * (0.035 + (0.22 + 0.25 * pulse) * glow);
}

// ---- One logo as a solid slab, in its own frame: the face at z = zf, seen from the +z side by a camera at ro ----
// off: the logo coordinate of the frame's axis; Lp: the light behind it; cone: 1 where the nest's shadow cone holds.
// Returns the colour and how much it covers; tw: where the ray meets it, m: its half width on screen (heights)
vec4 slab(vec3 ro, vec3 rd, float sg, float zf, float zb, vec2 off, float wide, vec3 Lp, float cone, float id,
          float pulse, float on, float fl, float open, out float tw, out float m) {
  float pix = 1.0 / uRes.y;
  tw = 1e3;
  m = uFoc * sg / max(ro.z - zf, 1e-3);
  float tf = (zf - ro.z) / rd.z;
  float tb = (zb - ro.z) / rd.z;
  if (tb <= 0.0) return vec4(0.0);
  float t0 = max(tf, 0.0);
  vec2 qa = (ro.xy + rd.xy * t0) / sg + off;
  vec2 qb = (ro.xy + rd.xy * tb) / sg + off;
  float there = 1.0;
  if (wide > 0.0) {   // a row of them side by side
    float c = clamp(floor(qa.x * LS / LW + 0.5), -1.0, 1.0);
    qa.x -= c * LW / LS; qb.x -= c * LW / LS;
    id += abs(c) * 3.0;
    if (c != 0.0) { on *= wide; there = clamp(4.0 * wide - 0.01, 0.0, 1.0); }
  }
  vec2 lo = min(qa, qb), hi = max(qa, qb);
  if (lo.x > 1.02 || hi.x < -1.02 || lo.y > 0.23 || hi.y < -0.23) return vec4(0.0);
  float fp = max(pix * max(t0, 1e-3) / (uFoc * sg), 1e-5);   // one pixel, in logo units
  float d = sdLogo(qa);
  float d0 = d;
  float dmin = d;
  float aF = tf > 0.0 ? clamp(0.5 - d / fp, 0.0, 1.0) : 0.0;
  // Walls: trace the ray's path through the slab in 2D
  vec2 dq = qb - qa;
  float L = length(dq);
  vec2 dir = dq / max(L, 1e-6);
  float s = 0.0, hitS = -1.0;
  if (d < 0.0) hitS = 0.0;
  else {
    float s0 = 0.0, dp = d;
    for (int i = 0; i < 18; i++) {
      s0 = s; dp = d;
      s += max(d, fp * 0.35);
      if (s > L) break;
      d = sdLogo(qa + dir * s);
      dmin = min(dmin, d);
      if (d < 0.0) { hitS = mix(s0, s, clamp(dp / max(dp - d, 1e-6), 0.0, 1.0)); break; }
    }
  }
  float aW = hitS >= 0.0 ? 1.0 : clamp(0.5 - dmin / fp, 0.0, 1.0);
  float a0 = max(aF, aW);
  // The deepest layers melt into the core glow instead of popping in
  // (and one far bigger than the screen goes as a whole before it would wipe over us)
  float a = a0 * smoothstep(0.003, 0.012, m) * there * (1.0 - smoothstep(4.0, 10.0, m));
  if (a <= 0.0) return vec4(0.0);

  tw = hitS >= 0.0 ? mix(t0, tb, hitS / max(L, 1e-6)) : t0;
  vec2 qw = hitS >= 0.0 ? qa + dir * hitS : qa;
  vec3 P = ro + rd * tw - Lp;
  float lid = mod(id, 8.0);                        // 8 divides the 1024-layer wrap of the travel
  // each layer's trim takes the next colour along; the palette's saturated colour leads
  vec3 coreC = mix(uColA, neon(uColB) * 0.5, 0.25 + 0.2 * uRoute.y);
  vec3 trimC = even(mix(neon(route(uRoute.x + lid * 0.375)), neon(uColB), 0.45));
  float toCore = length(P) / sg;                    // scale-free distance to the light
  float E = 1.0 / (0.15 + sq(toCore));              // its light reaching this layer
  // a letter bigger than the screen recedes so the eye goes to the logo in its gap
  float near = mix(1.0, 0.55, smoothstep(1.2, 3.0, m));

  // ---- front face: dark metal, a seam, a light strip, the neon trim ----
  vec3 cF = vec3(0.0);
  if (aF > 0.0) {
    vec2 q = qa;
    float ins = -d0;
    vec3 R = reflect(rd, vec3(0.0, 0.0, 1.0));
    float brushed = 0.8 + 0.2 * hash11(floor(q.y * 1400.0) + lid * 31.0);
    float band = exp(-sq((R.y - uSweep) * 8.0)) + 0.3 * exp(-sq((R.y + 0.35) * 4.0)) + 0.15 * exp(-sq(R.x * 2.0));
    vec3 env = mix(uColC, uColA, 0.4) * 0.05 * band * brushed;
    // glossy dark metal: a soft gradient across the letters, brighter toward the core
    float sheen = 0.5 + 0.5 * clamp(1.0 - length((q - OL) * vec2(0.7, 3.0)), 0.0, 1.0);
    cF = neon(uColC) * (0.006 + 0.012 * sheen) + env + coreC * 0.004 * E * sheen;
    // panel grooves: an inset seam and cross seams
    float seam = boxLine(ins - 0.024, 0.0014, fp);
    float cross1 = boxLine(fract(q.x * 7.0 + lid * 0.37) - 0.5, 0.0035 * 7.0, fp * 7.0) * step(0.03, ins);
    cF *= 1.0 - 0.8 * max(seam, cross1);
    cF += max(faceOf(mod(lid, 4.0), q, ins, fp, lid, trimC, coreC, pulse) * (0.7 + 0.6 * uBody.x), -cF * 0.8) * near;
    // a light strip inside the seam: dashes that pick up the hats, lit by the pulse
    float led = step(0.45, fract(q.x * 40.0 + lid)) * (0.35 + 0.65 * uHigh);
    cF += trimC * glowLine(ins - 0.024, 0.0007, fp) * (0.2 + 1.6 * pulse) * led;
    // the neon trim just inside the edge, with a bright band running across it once a bar
    float chase = exp(-sq((q.x + uSweep * 1.67) * 5.0)) * (0.4 + 0.6 * uInt);
    // (never thinner than about three pixels, so a logo far down the nest still reads from the back of the room)
    float tl = max(0.0026, 1.5 * fp);
    float trimL = glowLine(ins - max(0.007, tl + 0.0008), tl, fp);
    cF += trimC * trimL * (0.9 + 0.4 * uBeat + 2.4 * pulse + 0.6 * uRoute.w + 1.3 * chase) * near;
    // a faint glow in the letter's own colour, so the letters read as solid shapes, not outlines
    cF += trimC * (0.015 + 0.15 * uBody.x) * (1.0 + 1.6 * pulse) * near * smoothstep(0.0, 0.02, ins) * (0.7 + 0.6 * sheen);
    // bevel: the very edge catches the core light
    cF += coreC * glowLine(ins - 0.0008, 0.0008, fp) * (0.6 + 2.0 * pulse) * E * 0.4;
    // the giant logo: its letters are windows, and the light stands in them (hot at the rim's inside, a grain of rays in it)
    if (open > 0.0) {
      vec2 way = dirOf(q - OL);
      float from = length(q - OL);
      float ray = 0.55 * vnoise(way * 9.0 + vec2(0.0, 0.10 * uTime)) + 0.45 * vnoise(way * 26.0 - vec2(0.13 * uTime, 4.0));
      vec3 lightC = mix(uColA, neon(uColB), 0.08 + 0.55 * smoothstep(0.15, 1.0, from));
      float lip = smoothstep(0.004, 0.012, ins);
      vec3 win = (even(lightC) * (0.50 + 0.62 * ray) + vec3(0.42) * exp(-3.2 * from)) * (0.86 + 0.35 * uGiant.w) * lip + trimC * trimL * 1.2;
      cF = mix(cF, win, open);
    }
    // its own move: the logo's light goes out (or comes on) as the front goes past, its trim flaring
    cF = cF * on + trimC * trimL * fl * near;
  }
  // ---- inner walls: lit by the core ----
  vec3 cW = vec3(0.0);
  if (aF < a0) {
    vec3 n = vec3(sdGrad(qw), 0.0);
    vec3 Ld = -P / max(length(P), 1e-6);
    float dif = max(dot(n, Ld), 0.0);
    float k = clamp((zf - (P.z + Lp.z)) / max(zf - zb, 1e-6), 0.0, 1.0);   // 0 at the front edge, 1 at the back
    vec3 H = (Ld - rd) / max(length(Ld - rd), 1e-6);
    float spec = pow(max(dot(n, H), 0.0), 40.0);
    float lit = cone > 0.0 ? coneLit(P - n * 0.002 * sg + Ld * 0.03 * sg, 0.03) : 0.8;
    vec3 wallC = mix(coreC, neon(route(uRoute.x + lid * 0.375 + 1.0)) * 0.6, 0.45);
    // the core grazes walls that run along the axis: wrap the light so the slot glows toward the core
    float wrap = 0.3 + 0.7 * dif;
    cW = wallC * (wrap * (0.25 + 0.75 * k) + spec * 1.2) * E * 0.45 * (0.35 + 0.65 * lit) * (1.0 + 1.0 * uFx.x + 1.5 * open);
    cW += neon(uColC) * 0.01;
    // a lit line at its front edge, and a second one deeper in
    float edgeL = glowLine((k - 0.03) * TH, 0.02 * TH, fp);
    float midL = glowLine((k - 0.55) * TH, 0.012 * TH, fp);
    cW += trimC * (edgeL * (0.5 + 3.0 * pulse) + midL * (0.12 + 0.9 * pulse));
    cW = cW * on + trimC * edgeL * fl;
  }
  return vec4(mix(cW, cF, aF / max(a0, 1e-4)), a);   // the face/wall split of this pixel; a carries the fade
}

// A plane of drifting motes: qd in the plane, fpw a pixel there. xy: its light and its hash, z: its twinkle
vec3 mote(vec2 qd, float fpw, float seed, float stretch) {
  float cs = 0.09;
  float fade = smoothstep(3.0, 9.0, cs / fpw);       // cells under a few pixels would only sparkle
  if (fade <= 0.0) return vec3(0.0);
  vec2 cell = floor(qd / cs);
  vec2 hh = hash22(cell + mod(seed, 16.0) * 17.31);
  if (hh.y > 0.55) return vec3(0.0);                 // about half the cells hold a mote
  vec2 pos = (cell + 0.12 + 0.76 * hash22(cell * 1.7 + mod(seed, 16.0) * 5.3 + 91.0)) * cs;
  vec2 dv = qd - pos;
  vec2 rdir = normalize(pos + 1e-5);
  float rad = cs * 0.025 * (0.4 + hh.x);
  float rr = max(rad, fpw * 0.7);
  float ln = max(rr, min(rr * (1.0 + 7.0 * stretch), 0.2 * cs));
  float al = dot(dv, rdir), ac = dot(dv, vec2(-rdir.y, rdir.x));
  float gl = exp(-sq(al / ln) - sq(ac / rr)) * (rad * rad) / (rr * ln);
  return vec3(gl * fade * (1.0 - smoothstep(4.0, 9.0, rad / fpw)), hh.x, 0.5 + 0.5 * sin(uTime * (2.0 + 5.0 * hh.x) + hh.y * 40.0));
}

// Far stars, all round us
float starAt(vec3 d, float n) {
  vec3 a = abs(d);
  vec2 uv; float f;
  if (a.z >= a.x && a.z >= a.y) { uv = d.xy / a.z; f = d.z > 0.0 ? 1.0 : 2.0; }
  else if (a.y >= a.x) { uv = d.xz / a.y; f = d.y > 0.0 ? 3.0 : 4.0; }
  else { uv = d.yz / a.x; f = d.x > 0.0 ? 5.0 : 6.0; }
  vec2 g = uv * n, c = floor(g);
  vec2 h = hash22(c + f * 71.7);
  if (h.x > 0.22) return 0.0;
  vec2 q = (fract(g) - 0.2 - 0.6 * hash22(c + f * 31.3 + 5.0)) / n;
  float r = (0.75 + 1.5 * sq(h.y) * sq(h.y)) / (uRes.y * uFoc) * uRes.y / 1080.0;
  r = max(r, 0.75 / (uRes.y * uFoc));
  return exp(-dot(q, q) / (r * r)) * (0.10 + 0.90 * h.y * h.y * h.y) * (0.7 + 0.3 * sin(uTime * (0.6 + 2.0 * h.y) + h.x * 90.0));
}

// A light seen as a point far away: a hot heart, a flat streak and thin spikes. dp: from it, on screen
float farLight(vec2 dp, float turn) {
  float rl = length(dp);
  float ra = (rl > 1e-6 ? atan(dp.y, dp.x) : 0.0) + turn;
  float spikes = pow(abs(cos(ra * 3.0)), 60.0) + 0.5 * pow(abs(cos(ra * 3.0 + 0.5236)), 90.0);
  return exp(-abs(dp.y) * 300.0) * exp(-abs(dp.x) * 3.5) * 0.17 + spikes * exp(-rl * 12.0) * 0.06;
}

// How the ladder hangs at a height: x: to the side, y: how far it has turned (radians)
vec2 hang(float h) {
  h = max(h, 0.0);
  return vec2(0.30 * sin(0.23 * uTime + 0.45 * h), 0.13 * sin(0.17 * uTime - 0.38 * h + 1.0)) * min(1.0, 0.25 * h) + vec2(0.0, 0.17 * uFall.z * h);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float pix = 1.0 / uRes.y;
  vec3 ro = uRo;
  vec3 rd = normalize(uCamM * vec3(p, uFoc));
  bool down = rd.z < 0.0;
  rd.z = down ? min(rd.z, -1e-3) : max(rd.z, 1e-3);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.31));

  float fz = fract(uZoom);
  float base = floor(uZoom);
  float sgPass = 1.0 / (A - TH);
  float sg0 = sgPass * exp((fz - 1.0) * LNS);

  vec3 coreCol = mix(uColA, neon(uColB) * 0.5, 0.25 + 0.2 * uRoute.y);
  vec3 hazeCol = mix(neon(route(uRoute.z)) * 0.35, coreCol, 0.18);

  vec3 col = vec3(0.0);
  float T = 1.0;
  float tSum = 0.0;                                      // where the solid things of this pixel are, by how much of it each covers
  float upLight = uLad.x * smoothstep(0.0, 0.5, rd.z);

  // the hit: at first the giant logo stands black against the light, then its letters take fire
  float ignite = uCore.w < 40.0 ? smoothstep(0.15, 1.3, uCore.w) : 1.0;
  float giant = 0.0;                                     // how much of this pixel is the giant logo
  vec4 webb = vec4(0.0);
  if (uWebbAt.y > 0.0) {
    webb = texelFetch(uWebb, ivec2(gl_FragCoord.xy), 0) * smoothstep(0.0, 0.35, uLad.x);
    webb.rgb *= litAt(1.6, 0.04);
  }
  if (uLad.x > 0.0) {
    // ---- the ladder: every logo we fell through, standing one above the other over us ----
    float cl = fract(uLad.y), cb = floor(uLad.y);
    for (int k = 0; k < NR; k++) {
      float h = (float(k) + cl) * LD - 2.4;            // the lowest ones are beside us and below, just gone by
      float lt = LT + 0.75 * max(0.0, 0.4 - h), ct = cos(lt), st = sin(lt);
      vec3 ay = vec3(0.0, -ct, st), an = vec3(0.0, -st, -ct);
      vec3 rdl = vec3(rd.x, dot(rd, ay), dot(rd, an));
      if (rdl.z > -1e-3) continue;
      vec2 hg = hang(h);
      vec3 o = ro - vec3(hg.x, LB, 1.0 + h);
      vec3 rol = vec3(o.x, dot(o, ay), dot(o, an));
      if (rol.z <= 0.0) continue;
      mat2 hr = rot(hg.y);
      rol.xy = hr * rol.xy;
      vec3 rdk = vec3(hr * rdl.xy, rdl.z);
      float id = mod(float(k) - cb, 8.0);
      float Lh = 0.9 * log2(1.0 + max(h, 0.0));
      float glint = exp(-sq((h / LD - uLad.w) * 0.9));
      float far1 = exp(-max(h, 0.0) * 0.055);
      float in1 = smoothstep(-2.3, -1.5, h) * (1.0 - smoothstep(float(NR) - 1.5, float(NR) - 0.2, float(k) + cl));
      if (webb.a > 0.0 && rol.z / -rdl.z > uWebbAt.x) { col += T * webb.rgb; tSum += T * webb.a * uWebbAt.x; T *= 1.0 - webb.a; webb = vec4(0.0); } // (the first rung behind it)
      float tw, m;
      vec4 c = slab(rol, rdk, LS, 0.0, -TH * LS, vec2(0.0), max(uLad.z, 1e-3), vec3(0.0, 0.0, -1.6), 0.0, id,
                    0.12 + 0.62 * glint, litAt(Lh, 0.04) * far1 * in1 * uLad.x, flareAt(Lh), 0.0, tw, m);
      c.a *= in1 * smoothstep(0.0, 0.3, uLad.x);
      c.rgb *= 1.1;
      col += T * c.a * c.rgb;
      tSum += T * c.a * min(tw, 6.0);
      T *= 1.0 - c.a;
      if (T < 0.01) break;
    }
  }
  col += T * webb.rgb; tSum += T * webb.a * uWebbAt.x; T *= 1.0 - webb.a;
  if (down && T > 0.01) {
    // ---- the nest ----
    for (int j = 0; j < NL; j++) {
      float sg = sg0 * exp(-float(j) * LNS);
      float Lj = float(j) + 1.0 - fz;                  // log-depth from the passing plane
      float m0 = uFoc * sg / max(ro.z - sg * A, 1e-3);
      // the pulse lands on the logos you can read whole; a layer filling the screen only glints,
      // so a beat never flashes the full frame
      float hush = 1.0 - smoothstep(0.7, 2.2, m0);
      float told = toldAt(Lj);
      float pulse = pulseAt(Lj) * mix(0.25, 1.0, hush);
      float stands = smoothstep(0.30, 0.62, m0) * (1.0 - smoothstep(2.0, 3.6, m0)) * step(1e-3, uGiant.x);
      float open = uGiant.x * stands * ignite;
      float tw, m;
      vec4 c = slab(ro, rd, sg, sg * A, sg * (A - TH), OL, 0.0, vec3(0.0), 1.0, base + float(j), pulse,
                    litAt(Lj, 0.05) * told, flareAt(Lj) * mix(0.35, 1.0, hush), open, tw, m);
      told *= sq(1.0 - uGone * (1.0 - smoothstep(0.34, 0.62, m0))); // (it comes up out of the light)
      c.a *= smoothstep(0.02, 0.25, told);
      c.rgb *= mix(1.0, smoothstep(0.34, 0.80, m0), uGone);
      col += T * c.a * c.rgb;
      giant = max(giant, T * c.a * stands);
      tSum += T * c.a * min(tw, 6.0);
      T *= 1.0 - c.a;
      if (T < 0.01) break;
      float gate = smoothstep(0.14, 0.40, m0) * (1.0 - smoothstep(3.0, 9.0, m0)) * uFall.y;
      float tg = (sg * A - ro.z) / rd.z;
      if (gate > 0.0 && tg > 0.0) {
        vec2 q = (ro.xy + rd.xy * tg) / sg;
        float r = length(q);
        if (r > 1.25 && r < 1.75) {
          float fp = pix * tg / (uFoc * sg);
          float lid = mod(base + float(j), 8.0);
          float a = atan(q.y, q.x) / TAU, dirn = mod(lid, 2.0) < 0.5 ? 1.0 : -1.0;
          float arc = smoothstep(0.30, 0.34, abs(fract(a * 3.0 + dirn * uTime * 0.05) - 0.5));
          float tick = step(0.62, fract(a * 96.0 + dirn * uTime * 0.4));
          float l = glowLine(r - 1.36, 0.0045, fp) * (0.35 + 0.65 * arc) + 0.5 * glowLine(r - 1.42, 0.0016, fp)
                  + 0.9 * boxLine(r - 1.49, 0.018, fp) * tick * 0.5 + glowLine(r - 1.60, 0.0030, fp) * (1.0 - arc);
          vec3 gc = even(mix(neon(route(uRoute.x + lid * 0.375 + 0.8)), neon(uColC), 0.3));
          col += T * gc * l * gate * (0.24 + 1.1 * pulseAt(Lj) + 0.35 * uRoute.w) * told * litAt(Lj, 0.0);
        }
      }
    }
  }

  float tEnd = tSum + 6.0 * T;                           // how far the haze reaches
  float tHit = T < 0.999 ? tSum / (1.0 - T) : 1e3;       // where the solid lies: behind it only its clear share is seen

  // ---- the hall of mirrors: the giant logo again and again, above, below and beside us ----
  if (down && uHall.x > 0.0) {
    float hs = uGiant.z;                                // the giant logo's own scale: the hall is built on it
    float hallOn = litAt(1.0, 0.0);
    vec3 acc = vec3(0.0);
    float Th = 1.0, flow = fract(uHall.y), first = floor(uHall.y);
    if (uForm < 1.5) {
      for (int k = 0; k < NK; k++) {
        float dp = (float(k) - 0.75 - flow) * HD;          // how far behind the giant logo (below 0: it has come past it)
        float z = hs * (A - dp);
        if (z > ro.z - 0.04) continue;
        float t = (z - ro.z) / rd.z;
        vec2 q = (ro.xy + rd.xy * t) / hs;                 // about the light
        float fp = pix * t / (uFoc * hs);
        vec2 ql; float ring;
        if (uForm < 0.5) {                                 // rows of it, above and below us
          q += OL;
          vec2 cell = floor(q / HC + 0.5);
          if (abs(abs(cell.y) - 1.0) > 0.5 || abs(cell.x) > 1.5) continue;
          ql = q - cell * HC;
          ring = 1.0 + 0.9 * abs(cell.x) + 0.7 * max(dp, 0.0);
        } else {                                           // wheels of it round us, every second one turning the other way
          float turn = mod(float(k) + first, 2.0) < 0.5 ? 1.0 : -1.0;
          float r = length(q);
          if (r < 0.7 || r > 2.0) continue;
          float an = atan(q.y, q.x) + turn * uSpin, sec = TAU / 6.0;
          an -= sec * floor(an / sec + 0.5);
          ql = vec2(-r * sin(an), r * cos(an) - 1.35) / 0.56;
          fp /= 0.56;
          ring = 1.0 + 0.7 * max(dp, 0.0);
        }
        float d = sdLogo(ql);
        float cover = clamp(0.5 - d / fp, 0.0, 1.0);
        float inner = clamp(0.5 - sdLogo((ql - OL) * S + OL) / (S * fp), 0.0, 1.0) * (1.0 - smoothstep(0.004, 0.010, fp));
        if (cover + inner <= 0.0) continue;
        float lit = smoothstep(0.0, 1.0, uHall.x * 9.0 - ring);
        if (lit <= 0.0) continue;
        float edge = smoothstep(0.04, 0.22, ro.z - z) * smoothstep(-1.0, -0.5, float(k) - flow) * (1.0 - smoothstep(float(NK) - 2.2, float(NK) - 1.1, float(k) - flow));
        float fog = exp(-0.30 * max(dp, 0.0));
        float wave = exp(-sq((ring - uHall.z) * 0.9));
        float w = max(0.0045, 1.2 * fp);
        float line = max(glowLine(-d - w, w, fp), 0.8 * inner);
        cover = max(cover, inner);
        vec3 c = mix(even(neon(route(uHall.w + 0.30 * ring))), even(mix(uColA, neon(uColB), 0.25)), 0.6 * uBody.y);
        acc += c * (dp < 0.0 ? 1.0 : T) * Th * lit * fog * edge * (line * (0.42 + 1.9 * wave) + cover * (0.05 + 0.42 * wave + 0.70 * uBody.y));
        Th *= 1.0 - 0.94 * cover * lit * edge;
      }
    } else {
      // it lies on the floor and on the ceiling, one behind the other, and runs in under us
      for (int i = 0; i < 2; i++) {
        float up1 = i == 0 ? -1.0 : 1.0;
        float w0 = (0.80 * up1 - OL.y) * hs;
        if (rd.y * up1 < 1e-4) continue;
        float t = (w0 - ro.y) / rd.y;
        vec3 X = ro + rd * t;
        float dp = A - X.z / hs;
        if (dp > 9.0 || X.z > ro.z) continue;
        float x = X.x / hs, v = dp / 1.5 + flow;
        float cx = floor(x / HC.x + 0.5);
        if (abs(cx) > 1.5) continue;
        vec2 ql = vec2(x - cx * HC.x, -up1 * (fract(v) - 0.5) * 0.75);   // (stretched to twice its height: it is seen along the floor)
        float fx = pix * t / (uFoc * hs), fp = max(fx, 0.5 * fx * t / max(abs(w0), 0.05));
        float ring = 1.0 + 0.9 * abs(cx) + 0.7 * max(dp, 0.0);
        float lit = smoothstep(0.0, 1.0, uHall.x * 9.0 - ring);
        float d = sdLogo(ql);
        float cover = clamp(0.5 - d / fp, 0.0, 1.0);
        float w = max(0.0055, 1.2 * fp);
        float line = glowLine(-d - w, w, fp);
        float wave = exp(-sq((ring - uHall.z) * 0.9));
        float fog = exp(-0.26 * max(dp, 0.0)) * smoothstep(0.02, 0.3, ro.z - X.z) * (1.0 - smoothstep(7.0, 9.0, dp));
        // the floor itself: a dark mirror with the giant logo's light along its middle
        float sheen = exp(-sq(x * 0.8)) * exp(-0.5 * abs(dp)) * 0.05;
        vec3 c = mix(even(neon(route(uHall.w + 0.30 * ring))), even(mix(uColA, neon(uColB), 0.25)), 0.6 * uBody.y);
        acc += c * (dp < 0.0 ? 1.0 : T) * lit * fog * (line * (0.42 + 1.9 * wave) + cover * (0.10 + 0.55 * wave + 0.75 * uBody.y) + sheen);
      }
    }
    // the mirrors' edges: thin rails of light running away from us, and the seams across them
    if (uForm < 0.5) for (int i = 0; i < 4; i++) {
      bool lying = i < 2;
      float n = mod(float(i), 2.0) < 0.5 ? 0.5 : -0.5;
      float w0 = ((lying ? n * HC.y : n * HC.x) - (lying ? OL.y : OL.x)) * hs;
      float den = lying ? rd.y : rd.x;
      float t = (w0 - (lying ? ro.y : ro.x)) / (abs(den) > 1e-4 ? den : 1e-4);
      if (t <= 0.0) continue;
      vec3 X = ro + rd * t;
      float dp = A - X.z / hs;
      if (dp > 7.5 || X.z > ro.z) continue;
      float u = (lying ? X.x : X.y) / hs + (lying ? OL.x : OL.y);
      float cw = lying ? HC.x : HC.y;
      float fpU = pix * t / (uFoc * hs) / max(abs(lying ? rd.y : rd.x), 0.12);
      float au = abs(fract(u / cw) - 0.5) * cw;           // 0 on a cell's border
      float cellU = floor(u / cw + 0.5);
      if (abs(cellU) > 1.5) continue;
      float ring = 1.0 + 0.9 * abs(cellU) + 0.7 * max(dp, 0.0);
      float lit = smoothstep(0.0, 1.0, uHall.x * 9.0 - ring);
      float wave = exp(-sq((ring - uHall.z) * 0.9));
      float rail = glowLine(au, max(0.0022, 0.8 * fpU), fpU);
      float vz = dp / HD + flow + 0.25;
      float av = abs(fract(vz) - 0.5) * HD;
      float fpV = pix * t / (uFoc * hs) * t / max(abs(w0), 0.05) * 1.2;
      float seam = glowLine(av, max(0.0022, 0.8 * fpV), fpV) * (1.0 - smoothstep(0.15, 0.5, fpV));
      float fog = exp(-0.30 * max(dp, 0.0)) * exp(-0.5 * abs(cellU)) * smoothstep(0.02, 0.3, ro.z - X.z);
      acc += even(neon(route(uHall.w + 0.8 + 0.2 * ring))) * (dp < 0.0 ? 1.0 : T) * Th * lit * fog * (rail + 0.8 * seam) * (0.16 + 0.8 * wave);
    }
    col += acc * hallOn;
  }

  // ---- far behind everything: a faint nebula and stars, so no corner is flat black ----
  if (T > 0.0) {
    vec3 nq = rd * 2.2 + vec3(0.0, 0.0, uTime * 0.012);
    float nb = 0.0, amp = 0.5;
    for (int o = 0; o < 3; o++) {
      nb += amp * vnoise3(nq);
      nq = nq * 2.03 + vec3(1.7, 9.2, 3.1);
      amp *= 0.5;
    }
    nb = smoothstep(0.38, 0.82, nb);
    float deep = litAt(float(NL) + 1.0, 0.3), drawn = 1.0;
    if (rd.z > 0.2 && uLad.x > 0.0) {
      // up the ladder it is the real sky: the Milky Way climbs from the left behind it (its window lies square to the way we
      // look when we have turned over), the palette's colours in its clouds, its stars as they are
      vec3 q = vec3(rd.x, dot(rd.yz, vec2(${Math.cos(2.79).toFixed(5)}, ${Math.sin(2.79).toFixed(5)})), dot(rd.yz, vec2(${Math.sin(2.79).toFixed(5)}, ${(-Math.cos(2.79)).toFixed(5)})));
      vec2 u = vec2(q.x, -q.y) / (max(q.z, 0.2) * vec2(2.50, 1.016)) + 0.5, e = smoothstep(vec2(0.0), vec2(0.10), u) * smoothstep(vec2(1.0), vec2(0.90), u);
      float on = e.x * e.y * smoothstep(0.2, 0.5, rd.z) * uLad.x;
      vec3 night = textureLod(uNight, u, max(0.0, log2(4096.0 / 2.50 * pix / uFoc) + 0.7)).rgb, wide = textureLod(uNight, u, 5.0).rgb;
      float l = dot(night, vec3(0.3, 0.5, 0.2)), cloud = min(l, 1.5 * dot(wide, vec3(0.3, 0.5, 0.2)) + 0.02), star = max(l - cloud - 0.05, 0.0);
      float body = smoothstep(0.015, 0.22, cloud) * cloud;
      vec3 tint = mix(even(neon(route(uRoute.z + 0.5))), even(mix(uColA, neon(uColB), 0.3)), smoothstep(0.04, 0.26, cloud));
      col += T * on * deep * (mix(tint * body, night * smoothstep(0.015, 0.22, cloud), 0.25) * 0.95 + mix(vec3(1.0), night / max(l, 1e-3), 0.6) * star * 0.62) * (1.0 - 0.6 * smoothstep(uNeb.x, 0.6 * uNeb.x, length(rd.xy) / rd.z) * step(1e-3, uNeb.z)); // (behind the nebula's light only the brightest)
      col += T * nebulaAt(rd, pix / uFoc) * deep;
      drawn = 1.0 - on;
    }
    col += T * mix(neon(uColC), neon(route(uRoute.z + 0.5)), nb) * nb * 0.045 * deep * drawn;
    float st = starAt(rd, 34.0) + 0.7 * starAt(rd.yzx, 61.0);
    col += T * mix(uColA, neon(uColB), 0.25) * st * uLight.z * deep * drawn;
  }

  // Its own move: the core gathers the nest's light (it swells as the front reaches it and holds the light when
  // the nest has gone out: a glow at its heart that the dark logos stand against); exactly 1 while it simply plays
  float gather = uOut.w > 0.0 ? smoothstep(4.5, 7.5, uOut.x) : 0.0;
  float coreOn = (1.0 + 0.6 * gather + 0.8 * flareAt(float(NL) + 1.2)) * uCore.y * (1.0 + 1.1 * uFall.x);

  // ---- light in the haze ----
  float faceDown = 1.0 - smoothstep(-0.1, 0.35, rd.z);
  if (faceDown > 0.0) {
    // The core's halo: a point light's in-scattering, integrated exactly
    float tc = -dot(ro, rd);
    float h = max(length(ro + rd * tc), 0.004);
    float halo = (atan((tEnd - tc) / h) - atan(-tc / h)) / h;
    col += coreCol * (0.0008 * halo + 0.000004 * halo * halo) * (0.8 + 0.6 * uFx.x) * (coreOn + 2.5 * gather) * faceDown;
    // Shafts: the haze between the camera and the core, cut by the logo's shadow cone
    if (uLight.w > 0.0) {
      float tS = min(tEnd, down ? ro.z / -rd.z : 6.0);
      vec3 acc = vec3(0.0);
      float n = floor(float(NH) * uBody.w), smoky = 1.0;
      for (int i = 0; i < NH; i++) {
        if (float(i) >= n) break;
        float t = tS * (float(i) + jit) / n;
        vec3 X = ro + rd * t;
        float r2 = dot(X, X);
        vec2 qc = OL + A * X.xy / max(X.z, 1e-4);
        float lit = smoothstep(-0.006, 0.006 + 0.02 * r2, sdLogo(qc));
        // The core shines mostly through the logo's own footprint, so the gaps between
        // the letters become shafts and the rest of the room stays dark
        vec2 bq = qc - OL;
        lit *= 0.12 + 0.88 * (1.0 - smoothstep(0.7, 1.7, length(bq * vec2(0.85, 3.6))));
        // club beams from the core (some phrases): spokes turning around the gap
        if (uFx.z > 0.001) {
          float ang = dot(bq, bq) > 1e-12 ? atan(bq.y, bq.x) : 0.0;
          float sp = clamp(0.5 + 0.5 * cos(ang * 5.0 + uFx.w * 2.0), 0.0, 1.0);
          sp *= sp;
          lit *= 1.0 + uFx.z * (2.5 * sp * sp * sp - 0.6);
        }
        float L = log(max(sqrt(r2), 1e-5) / (sgPass * A)) / -LNS;
        if (mod(float(i), 2.0) < 0.5) smoky = 0.35 + 1.5 * smoothstep(0.25, 0.8, smoke(bq, 2.0 * (L + uZoom))); // (it is soft: every second sample asks)
        if (lit < 0.003) continue;
        lit *= smoky;
        // the pulse rings out through the deep haze and fades before it reaches the camera,
        // so a beat lifts the light around the logos and never flips the whole frame
        // its own move: the light in the haze is drawn back into the core with the nest's (the flare at its front
        // rings out deep in the haze only, like the pulse)
        acc += vec3(lit / (r2 + 0.05)) * ((1.0 + 2.5 * pulseAt(L) * smoothstep(0.6, 2.0, L)) * litAt(L, 0.04) * toldAt(L) + 1.5 * flareAt(L) * smoothstep(0.6, 2.0, L));
      }
      acc *= tS / n;
      col += hazeCol * acc * (0.034 + 0.018 * uBass) * (1.0 + 0.7 * uCalm) * uLight.w * (1.0 + 1.5 * uFall.x) * faceDown;
    }
  }

  // ---- the light through the giant logo's letters: beams of their own shape, pouring out at us ----
  if (down && uGiant.x > 0.0) {
    // In the light's own projection a ray is a straight line from the gap out to where it meets the logo's plane,
    // so the beams are the letters drawn along that line: no noise, the same at every size of screen
    vec2 qe = (ro.xy + rd.xy * ((sg0 * A - ro.z) / rd.z)) / sg0;
    float len = length(qe);
    float acc = 0.0, n = floor(float(NP) * uBody.w);
    for (int i = 0; i < NP; i++) {
      if (float(i) >= n) break;
      float s = (float(i) + jit) / n;            // 0 at the logo's plane, 1 at the end of the beam
      float k = 1.0 / (1.0 + uGiant.y * s * (1.0 + s));
      vec2 q = OL + qe * k;
      float soft = 0.004 + 0.03 * s + 0.35 * len * uGiant.y * k * k / n;
      acc += (1.0 - smoothstep(-soft, soft, sdLogo(q))) * sq(1.0 - s);
    }
    acc *= 3.0 / n;
    vec2 way = dirOf(qe);
    float ray = 0.45 + 0.9 * vnoise(way * 9.0 + vec2(0.12 * uTime, 3.0)) * vnoise(way * 24.0 - vec2(5.0, 0.2 * uTime));
    // (as we fall through it, or up to it, its beams leave with it: none at either end of a layer)
    ray *= smoothstep(0.0, 0.15, fz) * (1.0 - smoothstep(0.75, 0.95, fz)) * ignite;
    vec3 bc = even(mix(uColA, neon(uColB), clamp(0.25 + 0.5 * len, 0.0, 0.85)));
    col += bc * acc * ray * uGiant.x * (0.80 + 0.36 * uGiant.w) * litAt(1.0, 0.0) * exp(-0.22 * len);
  }

  // ---- the ladder's light: the letters' own columns, falling down to us from the star ----
  if (upLight > 0.0) {
    float hw = 0.25 * LS;
    if (rd.y > 1e-3) {
      float ta = max((LB - hw - ro.y) / rd.y, 0.0), tb = min((LB + hw - ro.y) / rd.y, tSum + 14.0 * T);
      if (tb > ta) {
        float acc = 0.0;
        for (int i = 0; i < NC; i++) {
          float t = mix(ta, tb, (float(i) + jit) / float(NC));
          vec3 X = ro + rd * t;
          float c = clamp(floor(X.x / LW + 0.5), -1.0, 1.0);
          float z = X.z - 1.0;
          vec2 hg = hang(z);
          vec2 q = rot(hg.y) * vec2(X.x - hg.x, LB - X.y);
          q = vec2(q.x - c * LW, q.y) / LS;
          float d = sdLogo(q);
          float beam = 1.0 - smoothstep(-0.012, 0.010 + 0.004 * z, d);
          float flow = 0.55 + 0.45 * sin(z * 1.7 + uTime * 0.5 + 3.0 * hash11(floor(q.x * 9.0)));
          acc += beam * flow * exp(-0.16 * z) * (c == 0.0 ? 1.0 : uLad.z * 0.7) * litAt(0.9 * log2(1.0 + max(z, 0.0)), 0.0);
        }
        col += mix(hazeCol, coreCol, 0.55) * acc * (tb - ta) / float(NC) * 0.75 * upLight; // (it fades out towards the level we are on: no edge there)
      }
    }
    // the star it hangs from: the light we came from, far above
    vec3 sv = transpose(uCamM) * vec3(0.0, 0.0, 1.0);
    if (sv.z > 0.05) {
      vec2 dp = p - sv.xy * uFoc / sv.z;
      float rl = length(dp);
      float on = uLad.x * uBody.z * (0.75 + 0.25 * sin(uTime * 0.7)) * litAt(3.2, 0.25);
      col += coreCol * on * (1.6 * farLight(dp, uTime * 0.03) + 0.9 * exp(-sq(rl / 0.012)) + 0.02 * exp(-rl * 9.0) + 0.006 / (0.06 + rl * rl * 30.0)); // (the wide glow round it is the nebula's)
    }
  }

  // ---- dust: one self-similar shell between each pair of layers; above us, level sheets of it ----
  for (int j = 0; j < NL; j++) {
    float sgs = down ? sg0 * exp(-(float(j) - 0.5) * LNS) : 0.8;
    float zs = down ? sgs * (A - 0.5 * TH) : 1.0 + (float(j) + fract(uLad.y * 1.5)) * 0.9 + 0.25;
    float t = (zs - ro.z) / rd.z;
    if (t <= 0.0 || t > 9.0) continue;
    vec3 X = ro + rd * t;
    float seed = down ? base + float(j) : float(j) - floor(uLad.y * 1.5) + 7.0;
    vec3 g = mote(X.xy / sgs, pix * t / (uFoc * sgs), seed, down ? uFx.y : 0.0);
    if (g.x < 0.003) continue;
    float on = down ? litAt(float(j) + 0.5 - fz, 0.0) : upLight * litAt(0.9 * log2(zs), 0.0);
    float lit = down ? coneLit(X, 0.01) : 0.6;
    float ring = down ? 1.2 * pulseAt(float(j) + 0.5 - fz) : 0.0;   // the beat's pulse shows in the dust as it goes by
    col += (t < tHit ? 1.0 : T) * mix(uColA, neon(uColB) * 0.5, g.y) * g.x * on * (0.08 + lit * (0.7 + 0.8 * g.z * uHigh + ring));
  }

  // ---- the core itself: a hot point and an anamorphic streak through it; in a build a sun that grows ----
  vec3 cv = transpose(uCamM) * (-ro);
  if (cv.z > 0.02) {
    vec2 dp = p - cv.xy * uFoc / cv.z;
    float rl = length(dp);
    float fl = (0.5 + 1.5 * uFx.x + 0.3 * uBass) * coreOn;
    col += coreCol * fl * farLight(dp, uFx.w / 3.0) * (1.0 - 0.6 * smoothstep(0.02, 0.09, uCore.x));
    float sunUp = smoothstep(0.02, 0.09, uCore.x);
    col += coreCol * exp(-sq(rl / 0.0035)) * 0.8 * coreOn * (1.0 - sunUp) * T;
    float R = uCore.x;
    if (R > 0.0005) {
      // long rays off its rim, always changing
      vec2 way = dirOf(dp);
      float r1 = vnoise(way * 4.0 + vec2(0.25 * uTime, 40.0)), r2 = vnoise(way * 11.0 - vec2(80.0, 0.4 * uTime));
      float rays = sq(r1) * 1.3 + r1 * r2 * 0.9;
      float out1 = max(rl - R, 0.0);
      float disc = 1.0 - smoothstep(0.80 * R, 1.06 * R, rl);
      float corona = exp(-out1 / (0.16 * R + 1e-4)) * 0.55 + exp(-out1 / (0.85 * R + 1e-4)) * 0.75 * rays;
      vec3 sun = mix(vec3(1.25), even(mix(neon(uColB), uColA, 0.6)) * 0.95, smoothstep(0.25, 1.0, rl / R + 0.12 * (r2 - 0.5)));
      col += T * (sun * disc + even(mix(neon(uColB), uColA, 0.25)) * corona * (1.0 - disc)) * (0.75 + 0.25 * uCore.y) * (0.92 + 0.22 * uFx.x);
      col += even(neon(uColB)) * exp(-rl / (1.3 * R + 1e-4)) * 0.10 * uCore.y;   // and a little of it in the haze before the logos
    }
  }

  // ---- speed: when the fall gets fast, threads of light rush out past us with it ----
  float rush = smoothstep(0.9, 2.6, uFx.y) * uLight.w * (1.0 - uGiant.x);
  if (rush > 0.0 && cv.z > 0.02) {
    vec2 dp = p - cv.xy * uFoc / cv.z;
    float rl = length(dp), ang = rl > 1e-6 ? atan(dp.y, dp.x) / TAU + 0.5 : 0.0;
    for (int l = 0; l < 3; l++) {
      float n = 40.0 + 34.0 * float(l);
      float c = floor(ang * n), f = fract(ang * n) - 0.5;
      vec2 h = hash22(vec2(c, float(l) * 7.0 + 21.0));
      float x = fract(uZoom * 0.5 + h.y);                 // one run from the light to the edge every two logos
      float at = 0.10 * exp(3.2 * x), ln = at * (0.10 + 0.22 * rush);
      float s = 1.0 - smoothstep(0.0, 1.0, abs(rl - at) / ln);
      s *= exp(-sq((f + 0.6 * (h.x - 0.5)) * TAU * rl / n / (0.0011 + 0.0016 * at)));
      col += even(mix(uColA, neon(uColB), h.x)) * s * rush * smoothstep(0.0, 0.25, x) * (1.0 - smoothstep(0.88, 1.0, x)) * T * 0.9 * litAt(0.5, 0.0);
    }
  }

  // ---- the hit: we reach the light. One burst, then sparks thrown out past us ----
  if (uCore.w < 40.0) {
    vec3 hv = transpose(uCamM) * (-ro);
    vec2 dp = p - (hv.z > 0.02 ? hv.xy * uFoc / hv.z : vec2(0.0));
    float rl = length(dp), b = uCore.w;
    col += mix(mix(uColA, vec3(1.0), 0.45), neon(uColB) * 0.6, 0.45 * smoothstep(0.1, 1.0, rl)) * uCore.z * uFall.w * (1.0 - 0.93 * giant * (1.0 - ignite));
    // a ring of light running out over the hall
    // (a softer one follows on the first beat of each of the drop's bars)
    float bb = uRing.x, rr = 0.12 + 0.62 * bb;
    col += even(neon(uColB)) * exp(-sq((rl - rr) / (0.03 + 0.05 * bb))) * uRing.y * exp(-0.9 * bb) * smoothstep(0.0, 0.15, bb) * (1.0 - 0.8 * giant) * uFall.w;
    float ang = rl > 1e-6 ? atan(dp.y, dp.x) / TAU + 0.5 : 0.0;
    for (int l = 0; l < 3; l++) {
      float n = 46.0 + 31.0 * float(l);
      float c = floor(ang * n), f = fract(ang * n) - 0.5;
      vec2 h = hash22(vec2(c, float(l) * 9.0 + 3.0));
      if (h.x < 0.35) continue;
      float v = 0.10 + 0.34 * h.y;
      float at = 0.06 + v * b * (1.0 + 0.10 * b);
      float ln = 0.02 + 0.10 * v * exp(-0.12 * b);
      float x = (rl - at) / ln;
      float s = (1.0 - smoothstep(0.0, 1.0, abs(x))) * exp(-sq(f * TAU * rl / n / 0.0016));
      col += mix(uColA, neon(uColB), h.x) * s * 1.6 * exp(-0.16 * b) * smoothstep(0.0, 0.25, b) * uFall.w;
    }
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/**
 * A finer distance field of the logo than the shared uSdf (which is 512x128,
 * 8 bit): here the camera flies close enough to fill the screen with one
 * letter. Built once, from the shared logo texture's own pixels (red =
 * coverage), by an exact Euclidean distance transform; stored in logo units
 * as half floats so it filters linearly everywhere. 2048x512, about 2 MB.
 */
function fineSdf(): THREE.DataTexture {
  const logo = U.uLogo.value;
  const img = logo ? (logo.image as HTMLCanvasElement | null) : null;
  if (!img || !img.width) throw new Error('Zoom Through needs the shared logo texture (a canvas)');
  const W = img.width, H = img.height;
  // Read a copy (one readback, so the browser does not warn about the shared canvas)
  const copy = document.createElement('canvas');
  copy.width = W; copy.height = H;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Zoom Through: no 2D canvas');
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, W, H).data;
  const n = W * H;
  const outside = new Float32Array(n), inside = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const on = src[i * 4] >= 128;
    outside[i] = on ? 0 : 1e20;
    inside[i] = on ? 1e20 : 0;
  }
  edt(outside, W, H);
  edt(inside, W, H);
  const unit = 2 / W; // logo units per pixel (the logo spans -1..1)
  const dist = outside; // reused: signed distance in pixels
  for (let i = 0; i < n; i++) {
    const c = src[i * 4] / 255;
    // Pixels on the edge know where it is from their coverage
    dist[i] = c > 0.02 && c < 0.98 ? 0.5 - c : Math.sqrt(outside[i]) - Math.sqrt(inside[i]) - (outside[i] > 0 ? 0.5 : -0.5);
  }
  // A small binomial blur irons out the pixel staircase on the A's and X's diagonals
  // (a straight edge is a linear field, which the blur leaves exactly where it was)
  blur5(dist, inside, W, H);
  const data = new Uint16Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      data[(H - 1 - y) * W + x] = THREE.DataUtils.toHalfFloat(dist[y * W + x] * unit); // flip: v points up
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** In-place [1 4 6 4 1] / 16 blur along x then y (edges clamped); tmp is scratch of the same size. */
function blur5(a: Float32Array, tmp: Float32Array, W: number, H: number): void {
  for (let y = 0; y < H; y++) {
    const r = y * W;
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(x - 2, 0), x1 = Math.max(x - 1, 0), x3 = Math.min(x + 1, W - 1), x4 = Math.min(x + 2, W - 1);
      tmp[r + x] = (a[r + x0] + 4 * a[r + x1] + 6 * a[r + x] + 4 * a[r + x3] + a[r + x4]) / 16;
    }
  }
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(y - 2, 0) * W, y1 = Math.max(y - 1, 0) * W, y2 = y * W, y3 = Math.min(y + 1, H - 1) * W, y4 = Math.min(y + 2, H - 1) * W;
    for (let x = 0; x < W; x++) {
      a[y2 + x] = (tmp[y0 + x] + 4 * tmp[y1 + x] + 6 * tmp[y2 + x] + 4 * tmp[y3 + x] + tmp[y4 + x]) / 16;
    }
  }
}

/** Squared Euclidean distance transform in place (Felzenszwalb and Huttenlocher). */
function edt(g: Float32Array, W: number, H: number): void {
  const len = Math.max(W, H);
  const f = new Float32Array(len), d = new Float32Array(len), z = new Float32Array(len + 1);
  const v = new Int32Array(len);
  function pass(m: number): void {
    let k = 0;
    v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (let q = 1; q < m; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++;
      v[k] = q; z[k] = s; z[k + 1] = 1e20;
    }
    k = 0;
    for (let q = 0; q < m; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = g[y * W + x];
    pass(H);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    pass(W);
    for (let x = 0; x < W; x++) g[y * W + x] = d[x];
  }
}

/** Where in its beat the kick has pushed the fall ahead: 0 at both ends of the beat, so the fall keeps its time. */
function shove(phase: number): number { return 1 - Math.pow(1 - phase, 3) - phase; }

/** The fall in the groove: how many logos deep at a beat of the music's clock. It rises all the way, and is whole on every bar line. */
export function fallAt(beatPos: number, push: number): number {
  const z = (beatPos + shove(beatPos - Math.floor(beatPos)) * push) / BEATS_A_LOGO;
  const cyc = Math.floor(z), u = z - cyc;
  return cyc + u - WARP / (2 * Math.PI) * (Math.sin(2 * Math.PI * (u - WARP_AT)) + Math.sin(2 * Math.PI * WARP_AT));
}

/**
 * How fast to fall (logos a beat) so that the next logo goes by exactly on a beat of the music's clock: the pace asked
 * for, bent to the beat that lies nearest to where it would go by. `beat` is where the music is, `fall` where we are.
 */
export function onBeats(fall: number, rate: number, beat: number): number {
  if (!(rate > 0)) return rate;
  const left = 1 - (fall - Math.floor(fall)), at = beat + left / rate; // the beat it would go by on
  const wait = Math.round(at) - beat;
  return wait > 1e-3 ? Math.min(1.8 * rate, Math.max(0.55 * rate, left / wait)) : rate;
}

/** A logo's scale when the fall is `u` past a whole layer (sg0 in the shader; A - TH = 0.86). */
const SG_PASS = 1 / 0.86;
export function scaleAt(u: number): number { return SG_PASS * Math.pow(NEST, u - 1); }
/** Half the giant logo's width, in screen heights, on a screen of this shape. */
export function giantHalf(aspect: number): number { return Math.min(GIANT * 0.5 * aspect, 1.5); }
/** Where between two layers it stands then. */
export function giantAt(aspect: number, foc: number): number {
  const half = giantHalf(aspect);
  return 1 + Math.log(half / (foc + half) / SG_PASS) / Math.log(NEST);
}

class ZoomThrough extends ShaderScene {
  private u = {
    uFine: { value: null as THREE.Texture | null },
    uZoom: { value: 0 },
    uRo: { value: new THREE.Vector3(0, 0, 1) },
    uCamM: { value: new THREE.Matrix3() },
    uFoc: { value: 1.0 },
    uWave: { value: new THREE.Vector4() },
    uFx: { value: new THREE.Vector4() },
    uRoute: { value: new THREE.Vector4() },
    uSweep: { value: 0 },
    uCalm: { value: 0 },
    uOut: { value: new THREE.Vector4(OUT_FROM, OUT_SOFT, 0, 0) },
    uLight: { value: new THREE.Vector4(LIT, 0.4, 0, 1) },
    uCore: { value: new THREE.Vector4(0, 1, 0, 99) },
    uHall: { value: new THREE.Vector4() },
    uGiant: { value: new THREE.Vector4(0, 0, 0.44, 0) },
    uLad: { value: new THREE.Vector4() },
    uGone: { value: 0 },
    uRing: { value: new THREE.Vector2(99, 0) },
    uBody: { value: new THREE.Vector4(0.3, 0, 1, 1) },
    uForm: { value: 0 },
    uSpin: { value: 0 },
    uFall: { value: new THREE.Vector4(0, 0, 0, 1) },
  };
  private stock = new Stock('zoom-through');
  private night = new Stock('night'); // (the night sky is every scene's)
  private uNight = { value: this.night.picture('milkyway.webp', { colour: true }) };
  private webb = new Webb(this.stock, { uFine: this.u.uFine, uRoute: this.u.uRoute, uLad: this.u.uLad, uFall: this.u.uFall, uFoc: this.u.uFoc, uNight: this.uNight });
  /** The telescope: how far through its breakdown it is, which breakdown that is, and on which side it hangs. */
  private hung = 0;
  private round = 0;
  private side = -1;
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private sway = 0;
  private swayY = 0;
  private roll = 0;
  private swayAmp = 0;
  private rollAmp = 0;
  private foc = 1;
  private trim = 0;
  private warm = 0;
  private haze = 1;
  private beams = 0;
  private beamAng = 0;
  private calm = 0;
  private accent = 0;
  private lastVariant = 0;
  private fresh = true;

  private glide = new Glide();
  private chapter: Chapter = 'groove';
  /** The fall, in logos: at the chapter's own rate without the push of the beat it is in, and as it runs with it. */
  private base = 0;
  private fall = 0;
  /** What is drawn: the fall, or the giant logo's stand, or on the way between the two. */
  private shown = 0;
  private speed = 0;
  /** In the groove the fall keeps the music's time: whole logos ahead of fallAt(), what was left over on the way in, and since when. */
  private lock: { ahead: number; rest: number; age: number } | null = null;
  private lastBeat = 0;
  /** The giant logo stands giantAt() past this whole layer (NaN: none stands), from which one, and how long since it changed. */
  private stand = NaN;
  private standFrom = NaN;
  private standAge = 0;
  /** How the hall is built, how much of that is up, and how far its wheels have turned. */
  private form = 0;
  private built = 1;
  private spin = 0;
  /** Where the ladder stands in the frame: another place every phrase, taken slowly. */
  private aside = 0;
  private lean = 0;
  private climb = 0;
  private flow = 0;
  /** Beats since the last bar line let the light in, and where in the bar the last frame was. */
  private flood = 0;
  private lastBar = 0;
  /** The music's beat the chapter began on (a whole one). */
  private first = 0;
  /** Which phrase since the drop: 0 the drop itself. It only rises: a loop over a phrase line does not turn it back and forth. */
  private nth = 0;
  private nthSoon = 0;
  /** How far into the drop or the peak the last frame was, in beats. */
  private innWas = 0;
  /** Which bar of the drop the last ring of light was for. */
  private ringBar = 0;
  /** Beats since the last burst (99: none that is still seen). */
  private hit = 99;

  /**
   * Its own exit and entrance: the light is drawn back down the nest into the core, logo by logo from the camera
   * in, each trim flaring as the front goes past, until the logos are embers round the glowing core; and it pours
   * back out of the core the same way, the lens pushing in as it comes (on a drop in one beat, the page's flash on
   * top). At a phrase it leaves through the set's zoom-through: into its own core and out.
   */
  moves: Moves = {
    exit: { break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };
  hint = new ZoomThroughHint(this.webb.shape, this.webb.uniforms.uNebula);
  /** It tells its own story, and draws the whole of its drop itself. */
  story: { drop: 'own' } = { drop: 'own' };

  constructor() {
    super('Zoom Through', 'peak', 1.0, FRAG);
    this.u.uFine.value = fineSdf();
    Object.assign(this.material.uniforms, this.u, this.webb.uniforms, { uNight: this.uNight });
  }

  load(): Promise<void> {
    const c = pageRenderer && pageRenderer.domElement;
    if (c) c.addEventListener('webglcontextrestored', () => { this.webb.restored(); });
    return Promise.all([this.stock.load(), this.night.load()]).then(function () { /* both are in */ });
  }
  /** What it draws besides its one shader: the page's warm-up compiles and checks it too. */
  passScenes(): THREE.Object3D[] { return [this.webb.scene]; }

  enter(): void {
    super.enter();
    this.sway = 0; this.swayY = 0; this.roll = 0; this.accent = 0;
    this.climb = 0; this.flow = 0; this.speed = 0; this.hit = 99;
    this.form = 0; this.built = 1; this.spin = 0; this.beamAng = 0; this.nth = 0; this.nthSoon = 0;
    this.stand = NaN; this.lock = null; this.u.uGone.value = 0;
    this.hung = 0; this.round = 0; this.side = -1; this.u.uLad.value.x = 0;
    this.u.uRing.value.set(99, 0); this.ringBar = 0;
    this.fresh = true;
  }

  update(f: Frame): void {
    const a = f.audio;
    const st = f.story || STORY_AT_REST;
    const dt = f.dt > 0 && f.dt < 0.25 ? f.dt : 0;
    const phase = a ? a.beatPhase : 0;
    const inten = a ? Math.min(1, Math.max(0, a.intensity)) : 0.6;
    const kick = a ? a.kick : 0;
    const bpm = a && a.bpm > 0 ? a.bpm : 0;
    // The music's beat, counted from the last drop's downbeat: bars and phrases are whole numbers of 4 and 16 of it
    const beat = a ? a.beatIndex + phase : 0;
    const db = dt * bpm / 60;

    // ---- the chapter: what the picture is to be, and the way there from what it was ----
    const changed = !this.fresh && st.chapter !== this.chapter;
    this.chapter = st.chapter;
    // From the microphone a chapter can begin between two beats: what unfolds in the drop and its peak counts whole beats
    if (this.fresh || changed || !(Math.abs(beat - this.first - st.beatsIn) <= 0.75)) this.first = Math.round(beat - st.beatsIn);
    const inn = Math.max(0, beat - this.first), after = st.chapter === 'drop' || st.chapter === 'peak';
    // The hit. (A DJ who loops the drop's first beat gets one burst, not a strobe: the next one comes eight beats later at the soonest)
    this.hit = Math.min(99, this.hit + db);
    const bang = st.chapter === 'drop' && st.beatsIn < 1 && (this.fresh || this.hit >= 8);
    if (bang) this.hit = Math.max(0, st.beatsIn);
    const hit = this.hit;
    const o = this.glide.step(after ? Object.assign({}, st, { beatsIn: inn }) : st, db, changed, this.fresh || bang);
    this.bloom = o.bloom;
    this.split = o.split;

    // Variant (every phrase): camera and colour routing, eased in
    const v = ((f.variant % 4) + 4) % 4;
    if (this.fresh) this.lastVariant = f.variant;
    if (f.variant !== this.lastVariant) { this.lastVariant = f.variant; this.accent = 1; }
    this.accent *= Math.exp(-dt * 1.2);
    // On entry the look starts where this phrase's variant wants it; later changes ease in
    const k = this.fresh ? 1 : 1 - Math.exp(-dt / 1.6);
    const tSwayAmp = v === 1 ? 0.16 : v === 3 ? 0.11 : 0.03;
    const tRollAmp = v === 2 ? 0.32 : v === 1 ? 0.1 : 0.05;
    const tFoc = v === 3 ? 1.2 : 1.05;
    this.swayAmp += (tSwayAmp - this.swayAmp) * k;
    this.rollAmp += (tRollAmp - this.rollAmp) * k;
    this.foc += (tFoc - this.foc) * k;
    this.trim += (v - this.trim) * k;
    this.warm += ((v === 0 || v === 2 ? 1 : 0) - this.warm) * k;
    this.haze += ((v === 1 ? 2.2 : v === 3 ? 0.5 : 1.0) - this.haze) * k;
    const kl = this.fresh ? 1 : 1 - Math.exp(-dt / 3.5);
    this.aside += ((v === 1 ? 0.20 : v === 3 ? -0.20 : 0) - this.aside) * kl;
    this.lean += ((v === 2 ? -0.14 : 0) - this.lean) * kl;
    // A breakdown is a rest: slow wide beams turn in the haze while the kick is out
    this.calm += (Math.min(1, Math.max(0, (0.55 - inten) / 0.35)) - this.calm) * (this.fresh ? 1 : 1 - Math.exp(-dt / 1.2));
    this.beams += (Math.max(v === 2 ? 1 : 0, 0.85 * this.calm) - this.beams) * k;
    this.beamAng = (this.beamAng + dt * (0.12 + 0.3 * inten)) % (Math.PI * 2);
    this.sway = (this.sway + dt * (0.35 + 0.25 * inten)) % (Math.PI * 2);
    this.swayY = (this.swayY + dt * 1.7 * (0.35 + 0.25 * inten)) % (Math.PI * 2);
    this.roll = (this.roll + dt * 0.21) % (Math.PI * 2);

    const screen = U.uRes.value.y > 0 ? U.uRes.value.x / U.uRes.value.y : 16 / 9;
    const at = giantAt(screen, this.foc);
    const fallThrough = this.count(st, after, inn, changed, bang);
    this.move(st, o, at, beat, phase, db, dt, inten, changed, bang, fallThrough);
    const zoom = this.shown + 0.025 * o.hold * kick * (0.4 + 0.6 * inten); // the giant logo pumps on the kick
    this.u.uZoom.value = ((zoom % 1024) + 1024) % 1024;                   // 1024: a whole number of the shader's ids

    // ---- the camera: down at the core (with a little lead in the sway's direction), the giant logo in the middle of
    // the screen; turned over, up the ladder with a slow look around ----
    const still = 1 - Math.max(o.hold * 0.55, o.turn);  // the giant logo stands nearly still, the ladder has a drift of its own
    const cx = this.swayAmp * Math.sin(this.sway) * still;
    const cy = 0.006 * Math.sin(this.swayY) * still;
    const r = this.rollAmp * Math.sin(this.roll) * (1 - 0.8 * Math.max(o.hold, o.turn)) - 0.6 * cx + 0.05 * o.turn * Math.sin(this.roll);
    this.u.uRo.value.set(cx, cy, 1);
    const pitch = (TURN + o.look + this.lean + 0.05 * Math.sin(this.swayY)) * o.turn - Math.atan(CORE_Y * giantHalf(screen) / this.foc) * o.hold;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(r), sr = Math.sin(r);
    this.fwd.set(-cx * 0.7 + (this.aside + 0.08 * Math.sin(this.sway)) * o.turn, sp - cy * cp, -cp - cy * sp).normalize();
    this.up.set(0, cp, sp);
    this.right.crossVectors(this.fwd, this.up).normalize();
    this.up.crossVectors(this.right, this.fwd);
    const R = this.right, Q = this.up, F = this.fwd;    // rolled about the way we look
    this.u.uCamM.value.set(
      R.x * cr - Q.x * sr, Q.x * cr + R.x * sr, F.x,
      R.y * cr - Q.y * sr, Q.y * cr + R.y * sr, F.y,
      R.z * cr - Q.z * sr, Q.z * cr + R.z * sr, F.z,
    );
    // Its own move: how far the light has gone into the core (its exit, or its entrance played backwards). 0 while
    // no own move plays, so the picture is the usual one at exit 0 and arrive 1; everything it changes is a pure
    // function of it (no state, no rate), so a change that runs backwards undoes it exactly.
    const g = moveOf(f);
    const ge = g * g * (3 - 2 * g);
    this.u.uOut.value.set(outFront(g), OUT_SOFT, OUT_FLARE * Math.min(1, g * 10), g);
    this.u.uFoc.value = this.foc * (1 - (f.exit > 0 ? 0 : OUT_LENS * ge));

    // A pulse leaves the core on the off-beat and lands on the big logo on the kick
    // (stronger when it lands on the bar's downbeat)
    const wp = (phase + 0.45) % 1;
    const lands = a ? (a.beatInBar + (phase >= 0.55 ? 1 : 0)) % 4 : 1;
    this.u.uWave.value.x = 1.35 + (0.45 - wp) * 9;
    this.u.uWave.value.y = (0.25 + 0.75 * inten) * (bpm > 0 ? 1 : 0) * Math.min(1, wp * 6) * (lands === 0 ? 1.15 : 0.75);
    // The hit: a shock front out of the core over about four beats, one burst, and the sparks it throws
    this.u.uWave.value.z = 5.5 - Math.min(hit, 20) * 1.6;
    this.u.uWave.value.w = hit < 6 ? 2.0 * Math.min(1, 1.6 * Math.exp(-hit * 0.5)) : 0;
    this.u.uFx.value.set(kick * (0.3 + 0.7 * inten), this.speed, this.beams, this.beamAng);
    this.u.uRoute.value.set(this.trim * 0.75, this.warm, this.haze, this.accent);
    // from just past one side to just past the other, so the wrap at the bar line is never seen
    this.u.uSweep.value = a ? 0.9 - 1.8 * a.barPhase : 0;
    this.u.uCalm.value = this.calm;

    // ---- the story's own light ----
    this.u.uLight.value.set(o.front, 0.4, o.stars, o.haze);
    this.u.uBody.value.set(o.solid, Math.max(o.fire, 0.55 * this.u.uGone.value), o.far, // (while no giant logo stands before us the hall itself takes light)
      Math.min(1, Math.max(0.5, 1080 / Math.max(1, U.uRes.value.y))));
    this.u.uCore.value.set(o.core * (1 + 0.10 * kick * inten) * (1 - 0.9 * ge), o.glow, 1.3 * Math.exp(-hit * 2.4), hit < 20 ? hit : 99);
    this.ring(st, inn, db, bang);
    // the hall flows towards us, a push on every beat, and the kick's wave runs out through it, ring by ring
    this.flow = (this.flow + db * 0.25) % 2; // (its wheels turn two ways, one and one: it repeats every two planes)
    this.build(st, after, db, bang);
    const turned = this.spin + 0.5 * PUSH * inten * shove(phase);
    this.u.uForm.value = this.form;
    this.u.uSpin.value = turned * Math.PI / 12 % (Math.PI / 3);
    this.u.uHall.value.set(o.hall * this.built, (this.flow + 0.25 * PUSH * inten * shove(phase)) % 2, bpm > 0 ? 9.5 * Math.pow(phase, 0.8) - 1.2 : -9, this.trim * 0.5);
    // light floods in on the bar line (a roll over that line gives it once a beat at the most)
    const bar = a ? a.barPhase : 0;
    this.flood = this.fresh ? 4 * bar : this.flood + db;
    if (bar < this.lastBar && this.flood >= 0.95) this.flood = 4 * bar;
    this.lastBar = bar;
    this.u.uFall.value.set(bpm > 0 ? o.door * inten * Math.exp(-1.5 * this.flood) : 0, o.gate, o.spiral, f.exit > 0 ? 1 - ge : 1);
    this.u.uGiant.value.set(o.open * o.hold * (1 - this.u.uGone.value), o.beam, scaleAt(at), kick * inten);
    // the ladder rises past us as we sink, and a slow light climbs down it from the star, rung by rung, once in eight bars
    this.climb = (this.climb + db * 0.045) % 1024;
    // the telescope comes up beside the ladder as we sink; a cue inside the breakdown, or into another one, takes it there within some beats
    if (st.chapter === 'breakdown') {
      if (this.fresh || this.u.uLad.value.x < 0.01) { this.hung = st.p; this.round = st.drops || 0; this.side = this.round % 2 ? 1 : -1; }
      else this.hung += (st.p - this.hung) * (1 - Math.exp(-db / 4));
    }
    this.u.uLad.value.set(o.ladder, this.climb, o.wide * o.ladder, bpm > 0 ? 9.5 - 14 * (beat / 32 - Math.floor(beat / 32)) : -9);
    this.webb.uniforms.uNeb.value.set((0.40 + 0.20 * this.hung) * (1 + 0.10 * Math.min(2, this.round)), 0.4 + 0.012 * f.t, 0.60 * o.ladder, 0);
    this.webb.place(webbAt(this.hung, this.round, this.side, this.aside), TURN, o.ladder > 0.01);
    this.webb.draw(this.u.uRo.value, this.u.uCamM.value, this.u.uFoc.value, Math.max(1, U.uRes.value.x), Math.max(1, U.uRes.value.y));
    this.fresh = false;
  }

  /**
   * Which phrase since the drop it is (nth), and which it is half a beat from now (nthSoon). True on the frame a phrase
   * begins on which we fall through the giant logo: the first line inside a peak and every second one after it.
   */
  private count(st: Readonly<Story>, after: boolean, inn: number, changed: boolean, bang: boolean): boolean {
    const back = this.innWas - inn;
    this.innWas = after ? inn : 0;
    if (!after) return false;
    const from = st.chapter === 'peak' ? 1 : 0, now = from + Math.floor(inn / 16), soon = from + Math.floor((inn + 0.5) / 16);
    // it starts anew with a drop, on the way in from elsewhere, and when a DJ cues back (by more than a loop of two bars)
    const anew = this.fresh || bang || (changed && now < this.nth) || now < this.nth - 1 || back > 8.5;
    const next = !anew && now > this.nth;
    if (anew) { this.nth = now; this.nthSoon = soon; }
    this.nth = Math.max(this.nth, now);
    this.nthSoon = Math.max(this.nthSoon, soon);
    return next && this.nth >= 2 && this.nth % 2 === 0 && inn % 16 < 1; // (a cue over the line does not begin it late)
  }

  /**
   * The drop's rings of light: one with the burst, a softer one on the first beat of each bar that follows. Once begun
   * a ring dies away by itself, whatever the music and the story do meanwhile: the next one waits until it is out of sight (three beats, also on a 4:1 screen).
   */
  private ring(st: Readonly<Story>, inn: number, db: number, bang: boolean): void {
    const r = this.u.uRing.value, bar = Math.floor(inn / 4);
    r.x = Math.min(99, r.x + db);
    if (bang) r.set(this.hit, 0.55);
    else if (st.chapter === 'drop' && inn < 16 && bar > this.ringBar && r.x >= 3) r.set(inn % 4, 0.22);
    this.ringBar = st.chapter === 'drop' ? bar : 99;
  }

  /** The hall is built another way every phrase after a drop (and begins another way after each): it goes dark for the last half beat, then comes up ring by ring. */
  private build(st: Readonly<Story>, after: boolean, db: number, bang: boolean): void {
    const want = after ? (Math.max(0, (st.drops || 1) - 1) + this.nthSoon) % 3 : this.form;
    if (this.fresh || bang) { this.form = want; this.built = 1; }
    if (want !== this.form) {
      this.built -= 2.4 * db;
      if (this.built <= 0) { this.built = 0; this.form = want; }
    } else this.built = Math.min(1, this.built + 0.6 * db);
    this.spin = (this.spin + 0.5 * db) % 4; // a sixth of a turn in four of these: the wheels have six logos
  }

  /** The fall: in the groove on the music's clock, else at the chapter's own rate; and the giant logo's stand. */
  private move(st: Readonly<Story>, o: Pose, at: number, beat: number, phase: number, db: number, dt: number, inten: number, changed: boolean, bang: boolean, fallThrough: boolean): void {
    const before = this.shown, was = this.fall;
    const push = PUSH * inten;
    const jumped = Math.abs(beat - this.lastBeat - db) > 0.5;
    this.lastBeat = beat;
    if (st.chapter === 'groove') {
      const now = fallAt(beat, push);
      if (this.fresh) this.lock = { ahead: 0, rest: 0, age: 0 };
      else if (!this.lock || jumped) { // on from where it is: less than a logo to make up, forwards (or a tenth to wait for, over twice the time: never back)
        const ahead = Math.ceil(was - now - 0.1);
        this.lock = { ahead, rest: was - now - ahead, age: 0 };
      } else this.lock.age += db;
      this.fall = now + this.lock.ahead + this.lock.rest * (1 - smooth(this.lock.age / (this.lock.rest > 0 ? 16 : 8)));
    } else {
      const surge = o.rate * 0.6 * push * shove(phase);
      if (this.fresh) this.base = 0;
      else if (this.lock || changed) this.base = was - surge; // the picture goes on from where it is
      else this.base += (st.chapter === 'build' ? onBeats(this.base, o.rate, beat - db) : o.rate) * db;
      this.lock = null;
      this.fall = this.base + surge;
    }
    this.shown = this.fall;
    if (o.hold > 0) {
      if (!(this.stand === this.stand) || bang) { // the next logo below us becomes the giant one
        this.stand = this.standFrom = Math.ceil(this.fall - at - 0.05);
        this.standAge = 99;
      } else this.standAge += db;
      if (fallThrough && o.hold === 1) { // through it, into the one in its gap
        this.standFrom = mix(this.standFrom, this.stand, through(this.standAge)); // (also when a cue brings it before the last fall is over)
        this.stand++;
        this.standAge = 0;
      }
      const stands = mix(this.standFrom, this.stand, through(this.standAge)) + at;
      this.shown = mix(this.fall, stands, o.hold);
      if (o.hold === 1) this.base = this.fall = this.shown; // from here it falls on
    } else this.stand = NaN;
    const dark = o.hold > 0 && this.standFrom !== this.stand ? darkOf(this.standAge) : 0;
    this.u.uGone.value = this.fresh || bang ? dark : this.u.uGone.value + (dark - this.u.uGone.value) * (1 - Math.exp(-1.6 * db));
    if (dt > 0 && !this.fresh) this.speed += (Math.min(3, Math.abs(this.shown - before) / dt) - this.speed) * (1 - Math.exp(-dt * 12));
  }
}

/**
 * The way from one giant logo to the next, 0..1, by the beats since it began: through the first in two beats, then slowly on
 * through the open hall, and the next one is there on the first beat of the third bar after. darkOf(): how dark that one is.
 */
export const THROUGH = 12;
export function through(age: number): number { return 0.42 * smooth(age / 2.4) + 0.12 * smooth(age / 10) + 0.46 * smooth((age - 8) / (THROUGH - 8)); }
function darkOf(age: number): number { return smooth(age / 1.1) * (1 - smooth((age - 9) / 3)); }

/** How far its own move has gone, 0..1 (0 while no own move plays; a frame's bad value counts as none). */
function moveOf(f: Frame): number {
  if (!f.own) return 0;
  const x = f.exit > 0 ? f.exit : 1 - f.arrive;
  return x > 0 ? (x < 1 ? x : 1) : 0;
}

/** Infinite zoom: logos nested inside logos, flying through each one. */
export function infiniteZoom(): ShaderScene {
  return new ZoomThrough();
}
