// A small synthesizer for the detector's test signals: a kick, hats, an
// offbeat bass, held sub, pads, snares, a riser, a lone impact, crowd and
// talking, laid on a beat grid, with level changes, heard through a laptop
// microphone (lows rolled off below 100 Hz) and clipped at full scale.
// Everything is seeded, so a row sounds the same on every run.

/** The sample rate tracks are built and rendered at (a row at another rate sets it around both). */
export let SR = 48000;
export function setRate(r: number): void { SR = r; }

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RBJ biquad for shaping the synth's sounds (Q linear; not the page's filters). */
class Shape {
  private b0 = 0; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(private type: 'lp' | 'hp' | 'bp', f: number, private q: number) { this.set(f); }
  set(f: number): void {
    const w0 = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, cw = Math.cos(w0), al = Math.sin(w0) / (2 * this.q);
    let b0: number, b1: number, b2: number;
    if (this.type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; }
    else if (this.type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * cw / a0; this.a2 = (1 - al) / a0;
  }
  step(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

/** A sound that starts at a sample and is rendered strictly in order. */
interface Voice { start: number; len: number; next(): number }

function voice(t0: number, dur: number, gen: (t: number) => number): Voice {
  const start = Math.round(t0 * SR);
  let i = 0;
  return { start: start, len: Math.round(dur * SR), next: function () { return gen((i++) / SR); } };
}

export class Track {
  readonly length: number;
  private voices: Voice[] = [];
  private sorted = false;
  private active: Voice[] = [];
  private nextVoice = 0;
  private gains: { t: number; g: number }[] = [{ t: 0, g: 1 }];
  private clipAt = 0;
  private seed = 1;
  // A laptop's microphone: its small capsule rolls the lows off below 100 Hz
  private mic: Shape | null = new Shape('hp', 100, 0.7);
  // The master's limiter: `drive` of gain into a ceiling (off when drive is 1)
  private drive = 1;
  private ceiling = 1;
  private env = 0;
  private rel = Math.exp(-1 / (0.12 * SR));
  /** True onset times of every kick (s): what the beat should follow. */
  readonly kickTimes: number[] = [];
  /** When the kick really comes back after a breakdown (s). */
  readonly returns: number[] = [];

  constructor(readonly seconds: number, seed = 1) {
    this.length = Math.round(seconds * SR);
    this.seed = seed;
  }

  private add(v: Voice): void { this.voices.push(v); this.sorted = false; }
  private rand(): () => number { return rng(this.seed++ * 7919); }

  /** Gain step (dB) at time t, with a 20 ms ramp. */
  gainAt(t: number, dB: number): this { this.gains.push({ t: t, g: Math.pow(10, dB / 20) }); return this; }
  /** Hard-limit the mix at full scale after `driveDb` of gain. */
  clip(driveDb: number): this { this.clipAt = Math.pow(10, driveDb / 20); return this; }
  /** Heard straight, not through the laptop microphone's low cut. */
  noMic(): this { this.mic = null; return this; }
  /**
   * A mastering limiter: `dB` of gain into a ceiling at `ceiling` (instant
   * attack, 120 ms release), so a peak that reached the ceiling loses `dB`
   * and everything under it is `dB` louder: the kick stands `dB` less far
   * above the rest of the mix. Applied to the mix before the room and mic.
   */
  limit(dB: number, ceiling: number): this { this.drive = Math.pow(10, dB / 20); this.ceiling = ceiling; return this; }

  kick(t: number, amp = 0.6): this {
    this.kickTimes.push(t);
    const r = this.rand();
    let ph = 0;
    this.add(voice(t, 0.42, function (s) {
      const f = 50 + 100 * Math.exp(-s / 0.03);
      ph += 2 * Math.PI * f / SR;
      const env = Math.min(1, s / 0.001) * Math.exp(-s / 0.12);
      const click = s < 0.004 ? (r() * 2 - 1) * 0.25 * (1 - s / 0.004) : 0;
      return amp * (env * Math.sin(ph) + click);
    }));
    return this;
  }

  /**
   * A kick whose bass comes late, as on tech trance: its click and a short knock in the mids at t, and a
   * `hz` sub that starts 14 dB under its peak, swells evenly (in dB) to the peak `late` s after the click
   * and dies away (10 dB in about 100 ms). Recorded as a kick at its click.
   */
  lateKick(t: number, amp = 0.6, late = 0.07, hz = 50, knock = 0.3): this {
    this.kickTimes.push(t);
    const r = this.rand();
    let kp = 0;
    this.add(voice(t, late + 0.6, function (s) {
      const env = s < late ? Math.min(1, s / 0.002) * Math.pow(10, -14 * (1 - s / late) / 20) : Math.exp(-(s - late) / 0.087);
      const click = s < 0.004 ? (r() * 2 - 1) * 0.25 * (1 - s / 0.004) : 0;
      kp += 2 * Math.PI * (200 + 300 * Math.exp(-s / 0.01)) / SR;
      const top = knock * Math.min(1, s / 0.0005) * Math.exp(-s / 0.02) * Math.sin(kp);
      return amp * (env * Math.sin(2 * Math.PI * hz * s) + click + top);
    }));
    return this;
  }

  /** A kick without its fundamental (a small speaker or a laptop microphone): its click and its 150 to 90 Hz punch. */
  punchKick(t: number, amp = 0.6): this {
    this.kickTimes.push(t);
    const r = this.rand();
    let ph = 0;
    this.add(voice(t, 0.25, function (s) {
      const f = 90 + 60 * Math.exp(-s / 0.03);
      ph += 2 * Math.PI * f / SR;
      const env = Math.min(1, s / 0.001) * Math.exp(-s / 0.05);
      const click = s < 0.004 ? (r() * 2 - 1) * 0.25 * (1 - s / 0.004) : 0;
      return amp * (env * Math.sin(ph) + click);
    }));
    return this;
  }

  /** A bass note with a soft attack (`attack` s): a 55 Hz saw rolled off above 200 Hz. */
  rollNote(t: number, dur: number, amp = 0.2, hz = 55, attack = 0.02): this {
    const lp = new Shape('lp', 200, 0.7);
    let ph = 0;
    this.add(voice(t, dur + 0.03, function (s) {
      ph += hz / SR; if (ph >= 1) ph -= 1;
      const env = Math.min(1, Math.pow(Math.sin(0.5 * Math.PI * Math.min(1, s / attack)), 2), s < dur ? 1 : Math.max(0, 1 - (s - dur) / 0.03));
      return amp * env * lp.step(2 * ph - 1);
    }));
    return this;
  }

  hat(t: number, amp = 0.12, decay = 0.04, hpHz = 7000): this {
    const r = this.rand();
    const hp = new Shape('hp', hpHz, 0.7);
    this.add(voice(t, decay * 6, function (s) {
      return amp * Math.min(1, s / 0.0005) * Math.exp(-s / decay) * hp.step(r() * 2 - 1);
    }));
    return this;
  }

  /** A plucked saw bass note (the offbeat bass of trance). */
  bassNote(t: number, dur: number, amp = 0.3, hz = 55): this {
    const lp = new Shape('lp', 300, 0.8);
    let ph = 0;
    this.add(voice(t, dur + 0.05, function (s) {
      ph += hz / SR; if (ph >= 1) ph -= 1;
      const env = Math.min(1, s / 0.005) * (s < dur ? 1 : Math.max(0, 1 - (s - dur) / 0.03));
      return amp * env * lp.step(2 * ph - 1);
    }));
    return this;
  }

  /** A held sine (sub bass), with 50 ms fades. */
  sub(t0: number, t1: number, amp = 0.3, hz = 45): this {
    const dur = t1 - t0;
    this.add(voice(t0, dur, function (s) {
      const fade = Math.min(1, s / 0.05, Math.max(0, dur - s) / 0.05);
      return amp * fade * Math.sin(2 * Math.PI * hz * s);
    }));
    return this;
  }

  /**
   * A limited master: a held bass that a kick lifts by only `liftDb` (sharp
   * attack, 120 ms decay), with the kick's click on top. Each lift is
   * recorded as a kick.
   */
  squashed(t0: number, t1: number, kicks: number[], liftDb: number, amp = 0.3, hz = 45): this {
    const dur = t1 - t0;
    const g = Math.pow(10, liftDb / 20) - 1;
    const ks = kicks.slice();
    for (const k of ks) this.kickTimes.push(k);
    let i = 0;
    this.add(voice(t0, dur, function (s) {
      const t = t0 + s;
      while (i + 1 < ks.length && ks[i + 1] <= t) i++;
      const a = ks.length && t >= ks[i] ? t - ks[i] : -1;
      const env = a >= 0 ? Math.min(1, a / 0.002) * Math.exp(-a / 0.12) : 0;
      const fade = Math.min(1, s / 0.05, Math.max(0, dur - s) / 0.05);
      return amp * fade * (1 + g * env) * Math.sin(2 * Math.PI * hz * s);
    }));
    for (const k of ks) {
      const r = this.rand();
      this.add(voice(k, 0.004, function (s) { return 0.1 * (r() * 2 - 1) * (1 - s / 0.004); }));
    }
    return this;
  }

  /** A held sine whose level swings by `depth` at `rate` Hz (a tremolo). */
  tremolo(t0: number, t1: number, amp: number, hz: number, rate: number, depth: number): this {
    const dur = t1 - t0;
    this.add(voice(t0, dur, function (s) {
      const fade = Math.min(1, s / 0.05, Math.max(0, dur - s) / 0.05);
      return amp * fade * (1 - depth * (0.5 + 0.5 * Math.cos(2 * Math.PI * rate * s))) * Math.sin(2 * Math.PI * hz * s);
    }));
    return this;
  }

  /** A held sub and pad ducked on every beat and let back over 150 ms (a sidechain left on). */
  pumped(t0: number, t1: number, bpm: number, amp: number, hz: number): this {
    const dur = t1 - t0, bs = 60 / bpm;
    const fs = [220, 277.2, 329.6];
    this.add(voice(t0, dur, function (s) {
      const fade = Math.min(1, s / 0.05, Math.max(0, dur - s) / 0.05);
      const duck = 1 - 0.8 * Math.exp(-(s % bs) / 0.15);
      let pad = 0;
      for (const f of fs) { const p = (f * s) % 1; pad += 4 * Math.abs(p - 0.5) - 1; }
      return fade * duck * (amp * Math.sin(2 * Math.PI * hz * s) + 0.05 * pad);
    }));
    return this;
  }

  /**
   * A held bass or a low pad under a sidechain left on, with no kick: on every beat from t0 it falls by
   * `depth` (linear) over 10 ms, then comes back with time constant `release` s. 'bass': a 55 Hz sine;
   * 'pad': a low chord (55, 82.4, 110, 164.8 Hz triangles).
   */
  ducked(t0: number, t1: number, bpm: number, what: 'bass' | 'pad', amp: number, release: number, depth = 0.85): this {
    const dur = t1 - t0, bs = 60 / bpm;
    const fs = what === 'bass' ? [55] : [55, 82.4, 110, 164.8];
    this.add(voice(t0, dur, function (s) {
      const fade = Math.min(1, s / 0.05, Math.max(0, dur - s) / 0.05);
      const u = s % bs;
      const duck = u < 0.01 ? 1 - depth * (u / 0.01) : 1 - depth * Math.exp(-(u - 0.01) / release);
      let v = 0;
      for (const f of fs) v += what === 'bass' ? Math.sin(2 * Math.PI * f * s) : 4 * Math.abs((f * s) % 1 - 0.5) - 1;
      return amp * fade * duck * v / fs.length;
    }));
    return this;
  }

  /** A held chord in the mids. */
  pad(t0: number, t1: number, amp = 0.05): this {
    const dur = t1 - t0;
    const fs = [220, 277.2, 329.6];
    this.add(voice(t0, dur, function (s) {
      const fade = Math.min(1, s / 0.3, Math.max(0, dur - s) / 0.3);
      let v = 0;
      for (const f of fs) { const p = (f * s) % 1; v += 4 * Math.abs(p - 0.5) - 1; }
      return amp * fade * v;
    }));
    return this;
  }

  /** A plucked saw lead: an arpeggio of eighth notes in the mids (A minor, 440 to 880 Hz). */
  lead(t0: number, t1: number, bpm: number, amp: number): this {
    const step = 30 / bpm, notes = [440, 523.25, 659.26, 880, 659.26, 523.25];
    let k = 0;
    for (let t = t0; t < t1 - step * 0.5; t += step) {
      const hz = notes[k++ % notes.length], dur = step * 0.9;
      const lp = new Shape('lp', 2500, 0.7);
      let ph = 0;
      this.add(voice(t, dur, function (s) {
        ph += hz / SR; if (ph >= 1) ph -= 1;
        const env = Math.min(1, s / 0.002, Math.max(0, dur - s) / 0.01) * (0.35 + 0.65 * Math.exp(-s / 0.12));
        return amp * env * lp.step(2 * ph - 1);
      }));
    }
    return this;
  }

  snare(t: number, amp = 0.35): this {
    const r = this.rand();
    const hp = new Shape('hp', 1000, 0.7);
    this.add(voice(t, 0.3, function (s) {
      const env = Math.min(1, s / 0.001);
      return amp * env * (Math.exp(-s / 0.06) * hp.step(r() * 2 - 1) + 0.5 * Math.exp(-s / 0.05) * Math.sin(2 * Math.PI * 190 * s));
    }));
    return this;
  }

  /** A clap: three quick bursts of noise around 1.5 kHz, then a short tail. */
  clap(t: number, amp = 0.3): this {
    const r = this.rand();
    const bp = new Shape('bp', 1500, 0.9);
    this.add(voice(t, 0.25, function (s) {
      const burst = s < 0.03 ? Math.exp(-(s % 0.01) / 0.003) : Math.exp(-(s - 0.03) / 0.06);
      return amp * Math.min(1, s / 0.0005) * burst * bp.step(r() * 2 - 1) * 2;
    }));
    return this;
  }

  /** A kick through a DJ's bass kill: the kick above a 24 dB/octave low cut at 300 Hz (its click and what is left of its body). */
  killedKick(t: number, amp = 0.6): this {
    const r = this.rand();
    const hpA = new Shape('hp', 300, 0.7), hpB = new Shape('hp', 300, 0.7);
    let ph = 0;
    this.add(voice(t, 0.42, function (s) {
      const f = 50 + 100 * Math.exp(-s / 0.03);
      ph += 2 * Math.PI * f / SR;
      const env = Math.min(1, s / 0.001) * Math.exp(-s / 0.12);
      const click = s < 0.004 ? (r() * 2 - 1) * 0.25 * (1 - s / 0.004) : 0;
      return hpB.step(hpA.step(amp * (env * Math.sin(ph) + click)));
    }));
    return this;
  }

  /**
   * The kick with its bass filtered out, as a track's kick-only stretch has it: the same kick through `stages`
   * high-passes at `hz` (gentler than a DJ's bass kill, which killedKick is: two at 300 Hz). Recorded as a kick.
   */
  cutKick(t: number, amp = 0.6, hz = 150, stages = 1): this {
    this.kickTimes.push(t);
    const r = this.rand();
    const hp = new Shape('hp', hz, 0.7), hp2 = new Shape('hp', hz, 0.7);
    let ph = 0;
    this.add(voice(t, 0.42, function (s) {
      const f = 50 + 100 * Math.exp(-s / 0.03);
      ph += 2 * Math.PI * f / SR;
      const env = Math.min(1, s / 0.001) * Math.exp(-s / 0.12);
      const click = s < 0.004 ? (r() * 2 - 1) * 0.25 * (1 - s / 0.004) : 0;
      const y = hp.step(amp * (env * Math.sin(ph) + click));
      return stages > 1 ? hp2.step(y) : y;
    }));
    return this;
  }

  /** Noise swept up from 300 Hz to 8 kHz while it swells. */
  riser(t0: number, t1: number, amp = 0.2): this {
    const r = this.rand();
    const hp = new Shape('hp', 300, 0.9);
    const dur = t1 - t0;
    let n = 0;
    this.add(voice(t0, dur, function (s) {
      const k = s / dur;
      if ((n++ & 255) === 0) hp.set(300 * Math.pow(8000 / 300, k));
      return amp * k * k * hp.step(r() * 2 - 1);
    }));
    return this;
  }

  /** One big low hit: a sub drop gliding from 90 Hz down to 35 Hz, with a noise burst on top. */
  impact(t: number, amp = 0.8): this {
    const r = this.rand();
    const hp = new Shape('hp', 800, 0.7);
    let ph = 0;
    this.add(voice(t, 2.5, function (s) {
      const f = 35 + 55 * Math.exp(-s / 0.4);
      ph += 2 * Math.PI * f / SR;
      const env = Math.min(1, s / 0.002);
      return amp * env * (Math.exp(-s / 0.6) * Math.sin(ph) + 0.2 * Math.exp(-s / 0.3) * hp.step(r() * 2 - 1));
    }));
    return this;
  }

  /**
   * A crowd: babble-shaped noise (pink, rolled off below 200 Hz and above
   * 4 kHz like many voices at once) that swells and falls slowly.
   */
  crowd(t0: number, t1: number, amp = 0.02): this {
    const r = this.rand();
    const hp = new Shape('hp', 200, 0.7), lp = new Shape('lp', 4000, 0.7);
    let b0 = 0, b1 = 0, b2 = 0, m = 0.5, mt = 0.5;
    let n = 0;
    this.add(voice(t0, t1 - t0, function () {
      const w = r() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      if ((n++ % 4800) === 0) mt = 0.3 + 0.7 * r();
      m += (mt - m) * 0.00005;
      return amp * m * lp.step(hp.step((b0 + b1 + b2 + w * 0.1848) * 0.25)) * 2;
    }));
    return this;
  }

  /** The microphone's own noise floor (white, far below any music). */
  floor(t0: number, t1: number, amp = 0.00003): this {
    const r = this.rand();
    this.add(voice(t0, t1 - t0, function () { return amp * (r() * 2 - 1); }));
    return this;
  }

  /** A voice talking near the microphone: voiced syllables and consonants. */
  talk(t0: number, t1: number, amp = 0.1): this {
    const r = this.rand();
    let t = t0;
    const vowels = [[700, 1200, 2600], [400, 2000, 2550], [300, 900, 2300], [500, 1500, 2500], [600, 1000, 2400]];
    while (t < t1 - 0.5) {
      const words = 2 + Math.floor(r() * 6);
      for (let w = 0; w < words && t < t1 - 0.5; w++) {
        const dur = 0.12 + r() * 0.16;
        const f0 = 100 + r() * 40;
        const v = vowels[Math.floor(r() * vowels.length)];
        const fm = v.map(function (f) { return new Shape('bp', f, 6); });
        if (r() < 0.5) { // a consonant before the vowel
          const hp = new Shape('hp', 3000, 0.7);
          const rr = rng(Math.floor(r() * 1e9));
          this.add(voice(t, 0.05, function (s) { return amp * 0.4 * Math.exp(-s / 0.015) * hp.step(rr() * 2 - 1); }));
          t += 0.04;
        }
        let ph = 0;
        this.add(voice(t, dur, function (s) {
          const f = f0 * (1 + 0.08 * Math.sin(2 * Math.PI * 3 * s));
          ph += f / SR;
          let pulse = 0;
          if (ph >= 1) { ph -= 1; pulse = 1; }
          const env = Math.min(1, s / 0.03, Math.max(0, dur - s) / 0.04);
          const x = pulse * 8;
          return amp * env * (fm[0].step(x) + 0.6 * fm[1].step(x) + 0.3 * fm[2].step(x));
        }));
        t += dur + 0.02 + r() * 0.08;
      }
      t += 0.3 + r() * 0.9; // a pause between phrases
    }
    return this;
  }

  /** Render samples [s0, s0 + out.length) of the mix into out. */
  render(out: Float32Array, s0: number): void {
    if (!this.sorted) {
      this.voices.sort(function (a, b) { return a.start - b.start; });
      this.sorted = true;
    }
    out.fill(0);
    const n = out.length;
    while (this.nextVoice < this.voices.length && this.voices[this.nextVoice].start < s0 + n) {
      this.active.push(this.voices[this.nextVoice]);
      this.nextVoice++;
    }
    for (let k = 0; k < this.active.length; k++) {
      const v = this.active[k];
      const a = Math.max(0, v.start - s0);
      const b = Math.min(n, v.start + v.len - s0);
      for (let i = a; i < b; i++) out[i] += v.next();
    }
    for (let k = this.active.length - 1; k >= 0; k--) {
      const v = this.active[k];
      if (v.start + v.len <= s0 + n) this.active.splice(k, 1);
    }
    // Level changes (20 ms ramps) and clipping
    const gs = this.gains;
    for (let i = 0; i < n; i++) {
      const t = (s0 + i) / SR;
      let g = gs[0].g;
      for (let j = 1; j < gs.length && t >= gs[j].t; j++) {
        const k = Math.min(1, (t - gs[j].t) / 0.02);
        g = gs[j - 1].g + (gs[j].g - gs[j - 1].g) * k;
      }
      let y = out[i];
      if (this.drive !== 1) {
        y *= this.drive;
        const a = y < 0 ? -y : y;
        this.env = a > this.env ? a : this.env * this.rel;
        if (this.env > this.ceiling) y *= this.ceiling / this.env;
      }
      let x = this.mic ? this.mic.step(y * g) : y * g;
      if (this.clipAt) { x *= this.clipAt; x = x > 1 ? 1 : x < -1 ? -1 : x; }
      out[i] = x;
    }
  }
}
