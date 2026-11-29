// Nixie: a divergence meter of five nixie tubes whose cathodes are the Aphex
// logo's own letters, driven by the page's beat.
//
// Ported from 'NIXIE' by objreader, shadertoy.com/view/NfSyWz. Its passes
// (Image, Cube A and Buffers A and B, which decode the handwritten equations
// behind the tubes) run as they are; its microphone pass (Buffer C) is
// replaced by the beat clock below.

import * as THREE from 'three';
import { Frame } from '../scene';
import { LETTER_CENTERS, LOGO_WIDTH } from '../logo';

/** Letter centres in logo space (the logo spans x -1..1), for the cathodes. */
const LC = LETTER_CENTERS.map(function (c) { return c / (LOGO_WIDTH / 2); });

function smooth(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }

/** Framings, one per phrase variant: zoom (< 1 = wider), pan x, pan y. */
const SHOTS: Array<[number, number, number]> = [
  [1.0, 0, 0],          // the original's framing: the row fills the screen
  [0.84, 0, -0.22],     // pulled back: the floor's reflection of the letters below
  [0.92, 0.05, -0.07],
  [0.8, -0.03, -0.26],  // wide
];

/**
 * The beat in place of the original's microphone pass: glow level, the
 * phrase-end roll of the cathodes, the decimal point that steps with the
 * beat, the flare on the one, the light sweep, the background's travel and
 * the framing. Fills uniforms; nothing is allocated per frame.
 */
export class NixieDriver {
  bloom = 0.15;
  readonly uniforms = {
    uNxLvl: { value: 0 },
    uNxRoll: { value: [-1, -1, -1, -1, -1] },
    uNxHit: { value: [0, 0, 0, 0, 0] },
    uNxDot: { value: -1 },
    uNxFlare: { value: 0 },
    uNxCalm: { value: 0 },
    uNxSweep: { value: -1 },
    uNxTime: { value: 0 },
    uNxCam: { value: new THREE.Vector2() },
    uNxZoom: { value: 1 },
    uNxLC: { value: LC.slice() },
  };
  private lvl = 0;
  private calm = 0;
  private tb = 0;
  private lastTravel = NaN;
  private dropAt = -1e9;
  private shot = -1;
  private glide = 1;
  private from = [1, 0, 0];
  private cur = [1, 0, 0];
  private lastT = 0;
  private landed = [0, 0, 0, 0, 0];
  private wasRolling = [false, false, false, false, false];

  enter(): void {
    this.lvl = 0;
    this.lastTravel = NaN;
    this.dropAt = -1e9;
    this.shot = -1;
    this.glide = 1;
    this.lastT = 0;
    for (let i = 0; i < 5; i++) { this.landed[i] = -1e9; this.wasRolling[i] = false; }
  }

  update(f: Frame): void {
    const a = f.audio;
    const t = f.t || 0;
    if (t < this.lastT - 0.25) this.enter(); // Frame.t restarts when the director brings the scene back
    this.lastT = t;
    const dt = Math.max(0, Math.min(0.1, f.dt || 0));
    const intensity = a ? a.intensity : 0.6;
    const kick = a ? a.kick : 0;
    const bass = a ? a.bass : 0;
    const beatPhase = a ? a.beatPhase : 0;
    const beatInBar = a ? a.beatInBar : 0;
    const beatIndex = a ? a.beatIndex : 0;
    const peak = smooth((intensity - 0.3) / 0.4); // 0 in a breakdown, 1 with the kick in
    const u = this.uniforms;
    this.calm += (1 - peak - this.calm) * (1 - Math.exp(-dt * 1.5));
    u.uNxCalm.value = this.calm;

    // Glow level: the original's fast attack and slow release, fed by the kick
    const target = peak * Math.min(1, 0.15 + 0.85 * kick * intensity + 0.2 * bass * intensity)
      + (1 - peak) * (0.12 + 0.1 * (0.5 + 0.5 * Math.sin(t * 0.9)));
    this.lvl += (target - this.lvl) * (1 - Math.exp(-dt * (target > this.lvl ? 20 : 3)));
    u.uNxLvl.value = this.lvl;

    // The roll: in the phrase's last bar the tubes scramble one at a time, left
    // to right (never more than one at once, so the logo always reads), and the
    // one lights them all together. A drop scrambles them all at once.
    if (a && a.onDrop) this.dropAt = t;
    const pp = ((beatIndex % 16) + 16) % 16 + beatPhase;
    const phrase = Math.floor((f.beats || 0) / 16);
    const bar = Math.floor(pp / 4);
    for (let i = 0; i < 5; i++) {
      let r = -1;
      const s = 12 + i * 0.75;
      if (peak > 0.5 && pp >= s && pp < s + 0.6) r = phrase * 5 + i;
      // and on the one of the phrase's first three bars, one tube (a different one each bar) rolls quickly
      if (peak > 0.5 && bar < 3 && pp - bar * 4 < 0.3 && i === (phrase * 3 + bar) % 5) r = 500 + phrase * 5 + i;
      if (t - this.dropAt < 0.45 + i * 0.07) r = 1000 + i;
      u.uNxRoll.value[i] = r;
      // the moment a cathode lands back on its letter, the tube flashes
      if (this.wasRolling[i] && r < 0) this.landed[i] = t;
      this.wasRolling[i] = r >= 0;
      u.uNxHit.value[i] = Math.exp(-Math.max(0, t - this.landed[i]) * 9);
    }
    u.uNxDot.value = peak > 0.5 ? beatInBar : -1;
    const one = beatInBar === 0 ? Math.exp(-beatPhase * 3) * peak * (pp < 1 ? 1 : 0.35) : 0;
    u.uNxFlare.value = one + (a ? a.dropFlash : 0);
    // A band of light crosses the glass every other bar (once a phrase, slowly, in a breakdown)
    u.uNxSweep.value = peak > 0.5 ? (bar % 2 === 0 ? Math.min(1.2, (pp % 4) / 2.5) : -1) : pp / 16;

    // The background layers travel with the music (and so slow down in a breakdown).
    // Wrapped at 500: a whole number of turns for every layer's own speed.
    const tr = f.travel || 0;
    if (this.lastTravel === this.lastTravel) {
      let d = tr - this.lastTravel;
      if (d < -1000) d += 4096; // the director wraps travel at 4096 beats
      if (d > 0 && d < 50) this.tb += d * 0.5;
    }
    this.lastTravel = tr;
    if (this.tb > 500) this.tb -= 500;
    u.uNxTime.value = this.tb;

    // Framing: one per phrase variant, glided between, with a slow breathing push
    const v = ((Math.floor(f.variant || 0) % SHOTS.length) + SHOTS.length) % SHOTS.length;
    if (v !== this.shot) {
      if (this.shot < 0) { this.cur[0] = SHOTS[v][0]; this.cur[1] = SHOTS[v][1]; this.cur[2] = SHOTS[v][2]; this.glide = 1; }
      else { this.from[0] = this.cur[0]; this.from[1] = this.cur[1]; this.from[2] = this.cur[2]; this.glide = 0; }
      this.shot = v;
    }
    if (this.glide < 1) {
      this.glide = Math.min(1, this.glide + dt / (2 + 2 * this.calm));
      const k = smooth(this.glide);
      for (let j = 0; j < 3; j++) this.cur[j] = this.from[j] + (SHOTS[v][j] - this.from[j]) * k;
    }
    u.uNxZoom.value = this.cur[0] * (1 + 0.02 * Math.sin(t * 0.15)) * (1 + 0.012 * kick * intensity);
    u.uNxCam.value.set(this.cur[1], this.cur[2]);
  }
}
