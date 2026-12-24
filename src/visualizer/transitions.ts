// A change of show: its moment (why it changes) decides how hard and how long; what the two shows declare
// (scene.ts, Moves) comes first; otherwise a hand-over from the shared set. The contract for the shows:
// artifacts/aphex-landing/briefs-20261128/transitions-interface.md.
//
// A change runs three parts in a row, on the music's beat clock:
//   OUT  the leaving show's own exit (0 beats unless it declared 'own' for the moment)
//   MIX  the hand-over between the two pictures, drawn by the mixer below
//   IN   the arriving show's own entrance (0 beats unless it declared 'own')

import * as THREE from 'three';
import { HardHandOver, MediumHandOver, Moment, Own, Scene, SlowHandOver, U, Under } from './scene';

export type HandOver = HardHandOver | SlowHandOver | MediumHandOver | Under;
export type Energy = 'hard' | 'slow' | 'medium';

/**
 * The shared set, in the mixer's order (the index is the shader's style). `beats`: its own length. `flash`: how
 * much of the page's own drop flash (main.ts's final pass) it keeps when it brings in a drop: a hand-over that
 * is its own bang takes less, so that a drop is one flash, not two on top of each other. `back`: the director may run
 * it back (its picture goes back to the leaving one as p falls to 0, with no step and no flash on the way); a cut and a
 * drop's bangs cannot: they draw none of the leaving picture once p is over 0, or flash again.
 */
export const HAND_OVERS: ReadonlyArray<{ name: HandOver; energy: Energy | 'plain'; beats: number; flash: number; back: boolean }> = [
  { name: 'cut', energy: 'plain', beats: 0, flash: 1, back: false },
  { name: 'fade', energy: 'plain', beats: 1, flash: 1, back: true },
  { name: 'add', energy: 'plain', beats: 1, flash: 1, back: true },
  { name: 'flash-cut', energy: 'hard', beats: 1, flash: 1, back: false },
  { name: 'white-out', energy: 'hard', beats: 1, flash: 0, back: false },
  { name: 'zoom-punch', energy: 'hard', beats: 1, flash: 0, back: false },
  { name: 'shockwave', energy: 'hard', beats: 1, flash: 0, back: false },
  { name: 'glitch-burst', energy: 'hard', beats: 1, flash: 0, back: false },
  { name: 'luma-melt', energy: 'slow', beats: 16, flash: 1, back: true },
  { name: 'defocus', energy: 'slow', beats: 16, flash: 1, back: true },
  { name: 'sink', energy: 'slow', beats: 16, flash: 1, back: true },
  { name: 'drift', energy: 'slow', beats: 16, flash: 1, back: true },
  { name: 'push', energy: 'medium', beats: 4, flash: 1, back: true },
  { name: 'logo-iris', energy: 'medium', beats: 8, flash: 1, back: true },
  { name: 'radial-wipe', energy: 'medium', beats: 4, flash: 1, back: true },
  { name: 'zoom-through', energy: 'medium', beats: 4, flash: 1, back: true },
  { name: 'glitch-slices', energy: 'medium', beats: 4, flash: 1, back: true },
  { name: 'rgb-split', energy: 'medium', beats: 4, flash: 1, back: true },
];

/** Each moment's energy and the length of its whole change, in beats (phrase: whole bars). */
export const MOMENTS: Readonly<Record<Moment, { energy: Energy; lo: number; hi: number; bars: boolean }>> = {
  drop: { energy: 'hard', lo: 1, hi: 1, bars: false },
  break: { energy: 'slow', lo: 8, hi: 32, bars: false },
  return: { energy: 'medium', lo: 2, hi: 4, bars: false },
  phrase: { energy: 'medium', lo: 8, hi: 32, bars: true },
  manual: { energy: 'medium', lo: 1, hi: 1, bars: false },
};

export function styleOf(name: HandOver): number {
  for (let i = 0; i < HAND_OVERS.length; i++) if (HAND_OVERS[i].name === name) return i;
  return -1;
}

/** What a change will do, decided once as it begins. */
export interface Plan {
  moment: Moment;
  /** The MIX's hand-over. */
  style: HandOver;
  /** The beats of OUT, MIX and IN; `beats` is the whole change. */
  out: number;
  mix: number;
  into: number;
  beats: number;
  /** The leaving show plays its own exit; the arriving show its own entrance. */
  outOwn: boolean;
  inOwn: boolean;
  /** The moment whose move each side plays (what the show reads as Frame.moment): see `fullest`. */
  outMoment: Moment;
  inMoment: Moment;
  /** 0..1: the hand-over's own randomness (a push's direction, where the slices tear). */
  seed: number;
}

/** Where a change stands `pos` beats in. `p` is the MIX's progress: 0 = only the leaving picture, 1 = only the arriving. */
export interface At { exit: number; arrive: number; p: number }

function clamp01(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x; }

function isOwn(v: unknown): v is Own {
  const o = v as Own;
  return !!o && typeof o === 'object' && typeof o.own === 'number' && isFinite(o.own) && o.own > 0 &&
    (o.under === 'cut' || o.under === 'fade' || o.under === 'add');
}

/** A show's word for one side of a change, checked: a name that fits the moment, or a sound `own`. */
function side(s: Scene | null, which: 'exit' | 'arrive', m: Moment): HandOver | Own | null {
  if (!s || !s.moves || m === 'manual' || (which === 'exit' && m === 'drop')) return null;
  const d = (which === 'exit' ? s.moves.exit : s.moves.arrive) as { [k: string]: unknown } | undefined;
  const v = d ? d[m] : undefined;
  if (typeof v === 'string') {
    const i = styleOf(v as HandOver);
    return i >= 0 && HAND_OVERS[i].energy === MOMENTS[m].energy ? v as HandOver : null;
  }
  return isOwn(v) ? v : null;
}

/**
 * Between two tracks (the phrase moment) a show plays its fullest own exit and entrance: the one it declared for the
 * phrase, or for a breakdown where that is longer (its great slow exit, 8 to 12 beats, was made for that moment).
 */
function fullest(s: Scene | null, which: 'exit' | 'arrive', m: Moment): { word: HandOver | Own | null; moment: Moment } {
  const word = side(s, which, m);
  if (m !== 'phrase') return { word, moment: m };
  const slow = side(s, which, 'break');
  return isOwn(slow) && !(isOwn(word) && word.own >= slow.own) ? { word: slow, moment: 'break' } : { word, moment: m };
}

/** The set's pick for an energy: never `last` again (when there is another), from `rnd` (0..1). */
export function pickHandOver(energy: Energy, rnd: () => number, last: HandOver | null): HandOver {
  const pool = HAND_OVERS.filter(function (h) { return h.energy === energy && h.name !== last; });
  const r = rnd();
  return pool[Math.min(pool.length - 1, Math.floor((r >= 0 && r < 1 ? r : 0) * pool.length))].name;
}

/**
 * Plans a change from `from` (null: nothing was on screen) to `to` at a moment. The hand-over: the arriving
 * show's word wins, else the leaving show's, else the set's pick (never `last` for this energy again).
 */
export function plan(moment: Moment, from: Scene | null, to: Scene, rnd: () => number, last: HandOver | null, force?: HandOver, noExit?: boolean): Plan {
  const M = MOMENTS[moment];
  // `force` (a rehearsal of one hand-over, ?look=): that hand-over alone, without the shows' own parts.
  // `noExit`: the leaving show is in the middle of a move that it runs out: no new exit of its own
  const exit = force || noExit ? { word: null, moment } : fullest(from, 'exit', moment);
  const entrance = force ? { word: styleOf(force) >= 0 ? force : null, moment } : fullest(to, 'arrive', moment);
  const ex = exit.word, ar = entrance.word;
  const outOwn = isOwn(ex), inOwn = isOwn(ar);
  let style: HandOver;
  if (typeof ar === 'string') style = ar;
  else if (isOwn(ar)) style = moment === 'drop' ? 'cut' : ar.under;
  else if (typeof ex === 'string') style = ex;
  else if (isOwn(ex)) style = ex.under;
  else style = pickHandOver(M.energy, rnd, last);
  let out = isOwn(ex) ? ex.own : 0;
  let into = isOwn(ar) ? ar.own : 0;
  // The MIX: a named hand-over at its own length inside the moment's limits; a plain one at its own (a cut: 0)
  const h = HAND_OVERS[styleOf(style)];
  let mix = h.energy === 'plain' ? Math.min(M.hi, h.beats) : Math.min(M.hi, Math.max(M.lo, h.beats));
  // Fit the parts inside the moment's limits: all shrink in proportion when too long; when too short the MIX
  // gets the rest (a cut has no length: then the own parts stretch)
  let total = out + mix + into;
  if (total > M.hi) { const k = M.hi / total; out *= k; mix *= k; into *= k; total = M.hi; }
  let beats = Math.max(total, M.lo);
  if (M.bars) beats = Math.min(M.hi, Math.ceil(beats / 4 - 1e-9) * 4);
  if (beats > total) {
    // A cut has no length: the own parts stretch to the moment's least length; with none, the MIX takes it
    // (the cut falls halfway through it)
    if (style !== 'cut' || out + into <= 0) mix += beats - total;
    else { const k = beats / (out + into); out *= k; into *= k; }
  }
  return { moment, style, out, mix, into, beats: out + mix + into, outOwn, inOwn, outMoment: exit.moment, inMoment: entrance.moment, seed: rnd() };
}

/** Where a change stands `pos` beats in (pos is clamped to the change). */
export function at(pl: Plan, pos: number, outAt?: At): At {
  const r = outAt || { exit: 0, arrive: 0, p: 0 };
  const o = pl.out, m = pl.mix, i = pl.into;
  const x = pos <= 0 ? 0 : pos >= pl.beats ? pl.beats : pos;
  // a cut with nothing before it (a drop's cut into an own entrance) is the arriving picture from the first frame
  const p = m > 0 ? clamp01((x - o) / m) : x >= o && (x > 0 || o === 0) ? 1 : 0;
  r.p = x >= pl.beats ? 1 : p;
  r.exit = x >= pl.beats ? 1 : pl.outOwn ? clamp01(x / o) : r.p;
  r.arrive = x >= pl.beats ? 1 : pl.inOwn ? clamp01((x - o - m) / i) : r.p;
  return r;
}

// ---------------------------------------------------------------------------------------------------------
// The mixer: one pass that hands the leaving picture (tFrom) over to the arriving one (tTo), both linear HDR
// as the scenes drew them, before the bloom and the final pass. At p <= 0 it is exactly the leaving picture,
// at p >= 1 exactly the arriving one (copied, to the bit); in between each style is continuous where it must
// be, never NaN or negative for any input, and flashes the full frame at most once in its change.

const MIX_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export const MIX_FS = /* glsl */ `
uniform sampler2D tFrom, tTo, uSdf;
uniform float uP, uStyle, uSeed, uBeats, uAspect, uPhase;
uniform vec3 uColA, uColB;
varying vec2 vUv;
#define PI 3.14159265

vec3 A(vec2 uv) { return texture2D(tFrom, uv).rgb; }
vec3 B(vec2 uv) { return texture2D(tTo, uv).rgb; }
// Guarded at the source: no input (black, white, saturated, a scene's negative or huge value) makes a NaN
vec3 pos3(vec3 c) { return max(c, vec3(0.0)); }
float lum(vec3 c) { return max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0); }
float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float hash(float x) { return fract(sin(mod(x, 1000.0) * 91.7 + uSeed * 57.3) * 43758.5453); }
// Centred, aspect-true coordinates: y -0.5..0.5, x -aspect/2..aspect/2
vec2 cen(vec2 uv) { return (uv - 0.5) * vec2(uAspect, 1.0); }
// The distance from the centre to a corner (1.02 at 16:9; 1.81 at 32:9): what a circle must pass to fill the frame
float hd() { return length(vec2(uAspect * 0.5, 0.5)); }
// 1 inside the unit square, falling to 0 within f outside it
float inside01(vec2 q, float f) {
  vec2 o = max(max(-q, q - 1.0), 0.0);
  return 1.0 - clamp(length(o) / f, 0.0, 1.0);
}
// The logo's signed distance in logo units (x -1..1, y -0.25..0.25), negative inside; exact near the outline
float logoDist(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  vec2 q = clamp(uv, 0.0, 1.0);
  return (texture2D(uSdf, q).r - 0.5) * 0.25 + length((uv - q) * vec2(2.0, 0.5));
}
// A soft disc blur of radius r (height units), 6 taps on a golden-angle spiral (the targets' linear filtering
// smooths between them)
vec3 blurA(vec2 uv, float r) {
  vec3 s = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323, rr = r * sqrt(fi / 6.0);
    s += A(uv + vec2(cos(a), sin(a)) * rr / vec2(uAspect, 1.0));
  }
  return s / 6.0;
}

// ---- plain: what goes under an own exit or entrance ----
vec3 cut(vec2 uv, float p) { return p < 0.5 ? A(uv) : B(uv); }
vec3 fade(vec2 uv, float p) { return mix(A(uv), B(uv), ease(p)); }
vec3 addOver(vec2 uv, float p) {        // the leaving light stays on top as the next picture comes up under it
  float k = 1.0 - p;
  return pos3(A(uv)) * k * k + pos3(B(uv)) * ease(min(1.0, p * 1.6));
}

// ---- hard (a drop): on the kick, done within the beat ----
vec3 flashCut(vec2 uv, float p) {       // the next show at once, lifted by one flash that decays over the beat
  float k = 1.0 - p;
  return pos3(B(uv)) * (1.0 + 0.9 * k * k * k);
}
vec3 whiteOut(vec2 uv, float p) {       // a bang: up to white in a tenth of the beat, then the next show out of it
  vec3 W = mix(vec3(1.0), uColA, 0.2) * 1.4;
  if (p < 0.08) return mix(pos3(A(uv)), W, ease(p / 0.08));
  float k = 1.0 - (p - 0.08) / 0.92;
  return mix(pos3(B(uv)), W, k * k * k);
}
vec3 zoomPunch(vec2 uv, float p) {      // the next show punches in from the centre as the last is blown outward
  float s = clamp(p / 0.55, 0.0, 1.0);
  float k = 1.0 - (1.0 - s) * (1.0 - s) * (1.0 - s);
  float sc = mix(0.22, 1.0, k) * (1.0 + 0.07 * sin(PI * s));
  vec2 c = uv - 0.5;
  vec2 qb = c / sc + 0.5;
  float inB = inside01(qb, 0.006);
  // the last picture, blown towards the viewer with a radial smear
  vec3 a = vec3(0.0);
  for (int i = 0; i < 4; i++) a += A(c / (1.0 + (2.2 + 0.25 * float(i)) * k) + 0.5);
  a *= 0.25 * (1.0 + 1.2 * k) * (1.0 - k);
  float lift = 1.0 + 0.6 * (1.0 - p) * (1.0 - p);  // its own bang: the new picture arrives hot and settles
  return mix(pos3(a), pos3(B(qb)) * lift, inB);
}
vec3 shockwave(vec2 uv, float p) {      // a bright ring from the centre opens the next show inside half a beat
  float s = clamp(p / 0.5, 0.0, 1.0);
  float r = (hd() + 0.23) * (1.0 - (1.0 - s) * (1.0 - s));
  vec2 c = cen(uv);
  float d = length(c);
  vec2 dir = d > 1e-5 ? c / d : vec2(0.0);
  float band = (d - r) / 0.04;
  float ring = exp(-band * band) * (1.0 - s);
  vec2 off = dir * ring * 0.035 / vec2(uAspect, 1.0);
  float inB = 1.0 - smoothstep(r - 0.015, r + 0.015, d);
  vec3 col = mix(pos3(A(uv + off)), pos3(B(uv - off)), inB);
  float k = 1.0 - p;
  return col * (1.0 + 0.5 * k * k * k) + (mix(vec3(1.0), uColA, 0.4) * 2.2) * ring;
}
vec3 glitchBurst(vec2 uv, float p) {    // three steps of torn slices, then the next show, clean
  if (p >= 0.3) { float k = 1.0 - p; return pos3(B(uv)) * (1.0 + 0.5 * k * k * k); }
  float st = floor(p / 0.1);
  float rows = 10.0 + 9.0 * st;
  float row = floor(uv.y * rows);
  float hr = hash(row * 3.1 + st * 17.0);
  float showB = step(hr, (st + 1.0) / 3.5);
  float off = (hash(row * 7.7 + st * 5.0) - 0.5) * 0.14;
  vec2 q = vec2(uv.x + off, uv.y);
  vec2 sp = vec2(0.012 * (st + 1.0), 0.0);
  vec3 a = vec3(A(q + sp).r, A(q).g, A(q - sp).b);
  vec3 b = vec3(B(q - sp).r, B(q).g, B(q + sp).b);
  return pos3(mix(a, b, showB));
}

// ---- slow (a breakdown): a letting go, over many beats ----
vec3 lumaMelt(vec2 uv, float p) {       // the last picture's bright parts linger as the next comes up under them
  vec3 a = pos3(A(uv)), b = pos3(B(uv));
  float l = lum(a);
  l = l / (l + 0.6);
  float tf = 0.12 + 0.68 * l;           // dark parts let go first, bright ones last (all by p = 0.95)
  float keep = 1.0 - smoothstep(tf - 0.15, tf + 0.15, p);
  return mix(b * ease(p / 0.85), a, keep);
}
vec3 defocus(vec2 uv, float p) {        // the last picture blurs and blooms away as the next one comes up, sharp, under it
  float e = ease(p);
  float w = ease((p - 0.1) / 0.75);
  vec3 a = w < 1.0 ? blurA(uv, 0.03 * e) * (1.0 + 0.25 * sin(PI * p)) : vec3(0.0); // only while it still counts
  return pos3(mix(a, B(uv), w));
}
vec3 sink(vec2 uv, float p) {           // the last picture closes to black from the edges; the next rises in the middle
  float d = length(cen(uv));
  float ra = mix(hd() + 0.3, -0.3, ease(p / 0.8));
  float ma = 1.0 - smoothstep(ra - 0.28, ra, d);
  float rb = mix(0.0, hd() + 0.58, ease((p - 0.1) / 0.8));
  float mb = (1.0 - smoothstep(rb - 0.45, rb, d)) * ease((p - 0.1) / 0.9);
  vec3 b = B((uv - 0.5) / mix(1.1, 1.0, ease(p)) + 0.5);
  return mix(pos3(A(uv)) * ma, pos3(b), mb);
}
vec3 drift(vec2 uv, float p) {          // the last picture recedes slowly as the next fades up behind it
  float e = ease(p);
  float sa = mix(1.0, 0.5, e);
  vec2 qa = (uv - 0.5) / sa + 0.5;
  float ia = inside01(qa, 0.03) * (1.0 - ease((p - 0.3) / 0.62));
  vec3 b = B((uv - 0.5) / mix(1.06, 1.0, e) + 0.5) * ease(p / 0.75);
  return mix(pos3(b), pos3(A(qa)), ia);
}

// ---- medium (a return, a phrase, a key) ----
vec3 push(vec2 uv, float p) {           // the next show pushes the last one out, a step on every beat
  float n = max(1.0, floor(uBeats + 0.5));
  // the steps rest on the music's beats: uPhase is where in its beat the MIX began (0 and 1 still exactly the ends)
  float y = p * n + uPhase;
  float q = (floor(y) + ease(fract(y)) - ease(uPhase)) / n;
  float k = floor(uSeed * 4.0);
  vec2 dir = k < 1.0 ? vec2(1.0, 0.0) : k < 2.0 ? vec2(-1.0, 0.0) : k < 3.0 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
  vec2 qa = uv - dir * q;                        // the last picture moves along dir by q
  vec2 qb = uv + dir * (1.0 - q);                // the next one follows it in from behind
  float along = dir.x != 0.0 ? uv.x : uv.y;
  bool fwd = dir.x + dir.y > 0.0;
  float seamAt = fwd ? q : 1.0 - q;              // where the two meet, along the push
  float onA = fwd ? step(seamAt, along) : step(along, seamAt);
  float g = (along - seamAt) / 0.004;
  vec3 seam = mix(vec3(1.0), uColA, 0.5) * 1.6 * exp(-g * g) * sin(PI * q);
  return mix(pos3(B(qb)), pos3(A(qa)), onA) + seam;
}
vec3 logoIris(vec2 uv, float p) {       // the next show opens through the logo's own shape, then through its H
  float e = ease(p);
  float w = 0.004 * pow(5000.0, e);              // the logo's half-width in frame heights: a dot, 0.28 halfway, 20
  vec2 lp = cen(uv) / w;
  float d = logoDist(lp) * w;                    // in frame heights
  float r = (hd() + 0.23) * ease((p - 0.82) / 0.18); // a disc closes the last of it exactly
  float inB = max(1.0 - smoothstep(-0.002, 0.002, d), 1.0 - smoothstep(r - 0.02, r, length(cen(uv))));
  float g = d / 0.006;
  float rim = exp(-g * g) * ease(p / 0.12) * (1.0 - ease((p - 0.55) / 0.35));
  return mix(pos3(A(uv)), pos3(B(uv)), inB) + mix(vec3(1.0), uColA, 0.5) * 1.8 * rim;
}
vec3 radialWipe(vec2 uv, float p) {     // a circle opens the next show from the centre
  float d = length(cen(uv));
  float r = p * (hd() + 0.33);
  float e = 1.0 - smoothstep(r - 0.12, r, d);
  float g = (d - r + 0.06) / 0.02;
  return mix(pos3(A(uv)), pos3(B(uv)), e) + uColA * 1.2 * exp(-g * g) * (1.0 - p) * step(1e-4, p);
}
vec3 zoomThrough(vec2 uv, float p) {    // into the last picture's middle and out into the next
  vec2 c = uv - 0.5;
  vec3 a = pos3(A(c / (1.0 + p * p * 6.0) + 0.5)) * (1.0 - 0.35 * p);
  vec3 b = pos3(B(c * (1.0 + (1.0 - p) * 0.6) + 0.5));
  return mix(a, b, smoothstep(0.35, 1.0, p));
}
vec3 glitchSlices(vec2 uv, float p) {   // rows tear over to the next show
  float row = floor(uv.y * 24.0);
  float on = step(hash(row), p * 1.1 - 0.05);
  float off = (hash(row + 7.0) - 0.5) * 0.15 * (1.0 - abs(p - 0.5) * 2.0);
  return mix(pos3(A(uv + vec2(off * (1.0 - on), 0.0))), pos3(B(uv + vec2(off * on, 0.0))), on);
}
vec3 rgbSplit(vec2 uv, float p) {       // the colour channels cross over one beat apart
  float n = max(uBeats, 0.01);
  float gap = min(1.0, n / 3.0), span = n - 2.0 * gap;
  float x = p * n;
  vec3 k = vec3(ease(x / span), ease((x - gap) / span), ease((x - 2.0 * gap) / span));
  vec3 dsp = 0.035 * sin(PI * k);
  vec3 a = vec3(A(uv - vec2(dsp.r, 0.0)).r, A(uv).g, A(uv + vec2(dsp.b, 0.0)).b);
  vec3 b = vec3(B(uv + vec2(dsp.r, 0.0)).r, B(uv + vec2(0.0, dsp.g)).g, B(uv - vec2(dsp.b, 0.0)).b);
  return pos3(mix(a, b, k));
}

void main() {
  vec2 uv = vUv;
  float p = uP;
  vec3 c;
  // The ends are the pictures themselves, to the bit
  if (p <= 0.0) c = A(uv);
  else if (p >= 1.0) c = B(uv);
  else {
    int s = int(uStyle + 0.5);
    if (s == 0) c = cut(uv, p);
    else if (s == 1) c = fade(uv, p);
    else if (s == 2) c = addOver(uv, p);
    else if (s == 3) c = flashCut(uv, p);
    else if (s == 4) c = whiteOut(uv, p);
    else if (s == 5) c = zoomPunch(uv, p);
    else if (s == 6) c = shockwave(uv, p);
    else if (s == 7) c = glitchBurst(uv, p);
    else if (s == 8) c = lumaMelt(uv, p);
    else if (s == 9) c = defocus(uv, p);
    else if (s == 10) c = sink(uv, p);
    else if (s == 11) c = drift(uv, p);
    else if (s == 12) c = push(uv, p);
    else if (s == 13) c = logoIris(uv, p);
    else if (s == 14) c = radialWipe(uv, p);
    else if (s == 15) c = zoomThrough(uv, p);
    else if (s == 16) c = glitchSlices(uv, p);
    else c = rgbSplit(uv, p);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/** The mixer's pass: draws `view` from the two pictures into the target it is rendered to. */
export class Mixer {
  readonly scene = new THREE.Scene();
  readonly material: THREE.ShaderMaterial;
  private u: { [k: string]: THREE.IUniform };

  constructor(private from: THREE.Texture, private to: THREE.Texture) {
    this.u = {
      tFrom: { value: from }, tTo: { value: to }, uSdf: U.uSdf, uColA: U.uColA, uColB: U.uColB,
      uP: { value: 1 }, uStyle: { value: 0 }, uSeed: { value: 0 }, uBeats: { value: 1 }, uAspect: { value: 16 / 9 }, uPhase: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: MIX_VS, fragmentShader: MIX_FS, depthTest: false, depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /**
   * What to draw: a style of the set, its progress (1: only `to`), seed and length in beats; the frame's size; where
   * in its beat the MIX began (a hand-over that steps on the beat steps on the music's). `over`: no show leaves, the
   * hand-over plays over the arriving show's own picture (a drop's effect: the show bursts out of itself).
   */
  set(style: number, p: number, seed: number, beats: number, w: number, h: number, phase = 0, over = false): void {
    const u = this.u;
    u.tFrom.value = over ? this.to : this.from;
    u.uPhase.value = phase >= 0 && phase < 1 ? phase : 0;
    u.uStyle.value = style;
    u.uP.value = p === p ? p : 1;
    u.uSeed.value = seed;
    u.uBeats.value = beats;
    u.uAspect.value = w / Math.max(1, h);
  }
}

/**
 * How much of the page's drop flash a show's own drop entrance keeps: the entrance is the bang and must be seen in
 * every palette (under the full flash a pale palette is white for its whole beat). The bloom and the aberration of
 * the drop stay whole.
 */
export const OWN_DROP_FLASH = 0.2;

/**
 * How much of an effect's share of the flash is left when it plays over the show that stays: the show bursts out of
 * itself, and must be seen again inside the beat (in a pale palette the whole flash is white for most of a second).
 */
export const OVER_DROP_FLASH = 0.35;

/**
 * How far main.ts's final pass pulls red and blue apart: the lens's own fringe, and what swells over it with the beat
 * and a drop and in the plain story (`plain`), of which the shows on screen take `share` (Scene.split). It is the beat
 * clock's pulse, as for the bloom, not the kicks heard: a roll of eight a beat would shake the whole frame's edges.
 */
export function splitLevel(beat: number, intensity: number, dropFlash: number, plain: number, share: number): number {
  return 0.004 + 0.02 * beat * intensity * share + 0.05 * dropFlash * share + plain * share;
}

/** main.ts's final pass adds the palette's first colour times this over the frame on a drop (`share`: the director's). */
export function flashLevel(dropFlash: number, share: number): number {
  return dropFlash * dropFlash * 1.5 * share;
}
