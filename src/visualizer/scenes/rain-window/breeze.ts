// THE BREEZE: how the meadow and the tree hear the beat. With every beat a front of wind sets out, from the left and from the water, as the
// gusts do, and runs over the land: what it reaches it lays over, and lets it swing back; the next beat's comes behind it. So nothing out
// there ever moves at once: each plant has the beat a little later than the one before it.

import * as THREE from 'three';
import { Frame } from '../../scene';
import { mod } from '../kit';
import { c01, hash, lerp } from './contract';

/** How many fronts are on their way at once; how far one runs in a beat (m); and how far before the house's own place, on their way, they set out (m). */
export const FRONTS = 15, STRIDE = 3.4, FROM = 20;
/** Which way they run (x, z). */
export const BLOWS = [0.912, 0.410];
/** How strong the front of each beat of a bar is: not one like the other, or the meadow would be corduroy. */
const IN_BAR = [1, 0.5, 0.82, 0.45];

/**
 * How a plant swings: it is laid over within some three quarters of a beat, comes back up more slowly, goes a little beyond, and is at rest
 * after LASTS beats. Grass is not quick: at a dance floor's tempo that is about a second. (UP: the beats until it is upright again.)
 */
const LASTS = 3, UP = 2, DAMPED = 0.6, MOST = 1.72, SOFT = 0.55;
/** How far it is bent `a` beats after a front has reached it. The shader has the same (swings). */
export function swingAt(a: number): number {
  if (!(a > 0 && a < LASTS)) return 0;
  const on = c01(a / SOFT), off = c01((a - UP) / (LASTS - UP));
  return MOST * Math.sin(Math.PI * a / UP) * Math.exp(-DAMPED * a) * on * on * (3 - 2 * on) * (1 - off * off * (3 - 2 * off));
}

/** Goes after gustAt() in LIT. */
export const BREEZE = /* glsl */ `
uniform vec2 uFronts[${FRONTS}];  // THE BREEZE: the fronts that set out 0, 1, 2 ... beats ago: how strong each is, and a number of its own. uGust.z: how long ago (beats) the last one did
float swings(float a) { return ${MOST.toFixed(3)} * sin(${(Math.PI / UP).toFixed(5)} * a) * exp(-${DAMPED.toFixed(3)} * a) * smoothstep(0.0, ${SOFT.toFixed(3)}, a) * (1.0 - smoothstep(${UP.toFixed(3)}, ${LASTS.toFixed(3)}, a)); }
/** How far the breeze bends what stands at p: 0 not at all, 1 as far as the front of a bar's first beat does, under 0 beyond the upright. late: how many beats later than the wind itself it answers. */
float breezeAt(vec2 p, float late) {
  float along_ = dot(p, vec2(${BLOWS[0].toFixed(3)}, ${BLOWS[1].toFixed(3)})), side = dot(p, vec2(-${BLOWS[1].toFixed(3)}, ${BLOWS[0].toFixed(3)}));
  // (no front is drawn with a ruler: here it is ahead, there it hangs back)
  float way = max((along_ + ${FROM.toFixed(1)} + 0.75 * sin(side * 0.41 + 1.0) + 0.40 * sin(side * 1.07 + along_ * 0.31)) / ${STRIDE.toFixed(2)} + late, 0.0);
  float k = ceil(way - uGust.z), a = uGust.z + k - way, sum = 0.0;   // the last one that is here by now, and for how long
  for (int j = 0; j < ${LASTS}; j++) {
    int i = int(k) + j;
    if (i < 0 || i >= ${FRONTS}) continue;
    vec2 f = uFronts[i];
    sum += f.x * (0.30 + 0.90 * smoothstep(0.18, 0.78, vnoise(vec2(side * 0.27 + f.y * 61.0, f.y * 37.0 + along_ * 0.06)))) * swings(a + float(j));   // (and here it is strong, there it has a gap)
  }
  return sum;
}
`;

/** The fronts from frame to frame. */
export class Breeze {
  readonly uFronts = { value: Array.from({ length: FRONTS }, function () { return new THREE.Vector2(); }) };
  /** How far into its beat the last one is, 0 to 1. */
  since = 0;
  private n = 0;
  private fresh = true;
  enter(): void { this.since = this.n = 0; this.fresh = true; for (const f of this.uFronts.value) f.set(0, 0); }
  /**
   * On the music's own beat. Where that jumps (a cue, a deck that takes over) the fronts that are out there run a little faster or
   * slower until they are on it again: the wind never starts, and never turns back.
   */
  go(a: Frame['audio'], beats: number, wind: number): void {
    if (this.fresh) { this.fresh = false; this.since = c01(a.beatPhase); return; }
    const now = this.since + beats, off = mod(a.beatPhase - now + 0.5, 1) - 0.5;
    this.since = now + Math.max(-0.4 * beats, Math.min(0.4 * beats, off));
    if (!(this.since >= 1)) return;
    this.since = mod(this.since, 1); this.n = (this.n + 1) % 4096;
    const f = this.uFronts.value, last = f.pop()!;
    f.unshift(last);
    // (a front keeps the strength it set out with: when the kick comes back the first strong one runs in from the left)
    last.set(lerp(0.34, 1, c01(a.intensity)) * lerp(0.9, 1.25, c01(wind)) * IN_BAR[mod(Math.round(a.beatIndex), 4)] * (0.85 + 0.3 * hash(this.n * 1.7)), hash(this.n * 0.37 + 2));
  }
}
