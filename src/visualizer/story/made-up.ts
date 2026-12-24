// A made-up track for a rehearsal without a file: every chapter of a story, its sound, and the analysis a deck would
// give of it (beat grid, three-band waveform measured from that very sound, phrases, a voice). Nothing in it is
// anybody's music.

import { TrackAnalysis } from './map';

/** Samples a second of the sound. */
export const RATE = 22050;
const BPM = 138;
const BEAT = 60 / BPM;
/** Silence before the first downbeat, as on a real file (seconds). */
const LEAD_IN = 0.25;

/** The arrangement in bars: what plays (k kick, b bass, h hats, p pad, l lead, v a voice, r the rise of a build). */
const PARTS: { bars: number; plays: string; phrase: string }[] = [
  { bars: 8, plays: 'kh', phrase: 'Intro' },
  { bars: 16, plays: 'kbhp', phrase: 'Up' },
  { bars: 8, plays: 'pv', phrase: 'Down' },
  { bars: 8, plays: 'pr', phrase: 'Up' },
  { bars: 16, plays: 'kbhpl', phrase: 'Chorus' },
  { bars: 8, plays: 'pv', phrase: 'Down' },
  { bars: 8, plays: 'pr', phrase: 'Up' },
  { bars: 16, plays: 'kbhpl', phrase: 'Chorus' },
  { bars: 8, plays: 'kh', phrase: 'Outro' },
];
export const MADE_UP_BARS = PARTS.reduce(function (n, p) { return n + p.bars; }, 0);

/** A repeatable noise in -1..1, so that two rehearsals are the same. */
function noise(): () => number {
  let s = 0x2f6e2b1;
  return function (): number {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return s / 2147483648;
  };
}

/** One sound of `sec` seconds. */
function shot(sec: number, at: (t: number) => number): Float32Array {
  const out = new Float32Array(Math.floor(sec * RATE));
  for (let i = 0; i < out.length; i++) out[i] = at(i / RATE) * Math.min(1, (out.length - i) / (0.005 * RATE));
  return out;
}

function saw(phase: number): number { return 2 * (phase - Math.floor(phase + 0.5)); }

function sound(): Float32Array {
  const out = new Float32Array(Math.ceil((LEAD_IN + MADE_UP_BARS * 4 * BEAT + 0.5) * RATE));
  const add = function (s: Float32Array, sec: number, gain: number): void {
    const o = Math.round(sec * RATE);
    for (let i = 0; i < s.length && o + i < out.length; i++) out[o + i] += s[i] * gain;
  };
  const hiss = noise();
  const kick = shot(0.32, function (t) { return Math.sin(2 * Math.PI * (48 * t + 7 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 9) + 0.25 * hiss() * Math.exp(-t * 300); });
  let last = 0;
  const bright = function (): number { const n = hiss(), d = n - last; last = n; return d; }; // a difference: only its highs are left
  const hat = shot(0.07, function (t) { return bright() * Math.exp(-t * 55); });
  const snare = shot(0.14, function (t) { return (0.6 * hiss() + 0.3 * Math.sin(2 * Math.PI * 210 * t)) * Math.exp(-t * 26); });
  const roots = [55, 43.65, 65.41, 49]; // a bar each
  const bass = roots.map(function (f) {
    let y = 0;
    return shot(BEAT / 4 * 0.9, function (t) { y += 0.09 * (saw(f * t) - y); return y * 2; }); // a saw with its highs taken off
  });
  const pads = roots.map(function (f) {
    return shot(4 * BEAT, function (t) {
      const env = Math.min(1, t * 6) * Math.min(1, (4 * BEAT - t) * 6);
      return env * (saw(4 * f * t) + saw(4.02 * f * t) + saw(6 * f * t) + saw(9.51 * f * t)) * 0.25;
    });
  });
  const notes = [8, 12, 9.51, 12, 16, 12, 9.51, 8];
  const leads = roots.map(function (f) { return notes.map(function (n) { return shot(BEAT / 2, function (t) { return saw(n * f * t) * Math.exp(-t * 7); }); }); });
  const voice = shot(6 * BEAT, function (t) {
    const f = 330 * Math.pow(2, Math.sin(2 * Math.PI * 5.2 * t) * 0.02);
    return Math.min(1, t * 5) * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t)) * 0.4;
  });

  let bar = 0;
  for (const part of PARTS) {
    const has = function (x: string): boolean { return part.plays.indexOf(x) >= 0; };
    for (let b = 0; b < part.bars; b++, bar++) {
      const t0 = LEAD_IN + bar * 4 * BEAT, q = b / part.bars;
      if (has('p')) add(pads[bar % 4], t0, has('k') ? 0.12 : 0.16 + (has('r') ? 0.12 * q : 0));
      if (has('v') && b % 2 === 0) add(voice, t0 + BEAT, 0.22);
      for (let i = 0; i < 16; i++) {
        const t = t0 + i * BEAT / 4;
        if (has('k') && i % 4 === 0) add(kick, t, 0.85);
        if (has('b') && i % 4 !== 0) add(bass[bar % 4], t, 0.4);
        if (has('h')) add(hat, t, i % 4 === 2 ? 0.4 : 0.14);
        if (has('l') && i % 2 === 0) add(leads[bar % 4][i / 2], t, 0.16);
        // the build: snares on the beat, then twice as fast every two bars, over a noise that swells
        if (has('r') && i % Math.max(1, 4 >> Math.floor(q * 4)) === 0) add(snare, t, 0.18 + 0.35 * q);
      }
      if (has('r')) {
        const o = Math.round(t0 * RATE), n = Math.round(4 * BEAT * RATE);
        for (let i = 0; i < n; i++) { const g = (b + i / n) / part.bars; out[o + i] += bright() * 0.3 * g * g; }
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]);
  return out;
}

/** The three bands' heights of a sound, 150 a second. */
function waveOf(s: Float32Array): NonNullable<TrackAnalysis['wave']> {
  const perSecond = 150, n = Math.ceil(s.length / RATE * perSecond);
  const top = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const kl = 1 - Math.exp(-2 * Math.PI * 150 / RATE), kh = 1 - Math.exp(-2 * Math.PI * 2500 / RATE);
  let l1 = 0, l2 = 0, h1 = 0;
  for (let i = 0; i < s.length; i++) {
    l1 += kl * (s[i] - l1); l2 += kl * (l1 - l2); h1 += kh * (s[i] - h1);
    const j = Math.floor(i / RATE * perSecond);
    top[0][j] = Math.max(top[0][j], Math.abs(l2));
    top[1][j] = Math.max(top[1][j], Math.abs(h1 - l1));
    top[2][j] = Math.max(top[2][j], Math.abs(s[i] - h1));
  }
  const bytes = top.map(function (b) {
    const max = b.reduce(function (m, v) { return Math.max(m, v); }, 1e-9);
    return Uint8Array.from(b, function (v) { return Math.round(255 * v / max); });
  });
  return { low: bytes[0], mid: bytes[1], high: bytes[2], perSecond };
}

export interface MadeUp { analysis: TrackAnalysis; sound: Float32Array; rate: number }

export function madeUp(): MadeUp {
  const s = sound();
  const beats: TrackAnalysis['beats'] = [];
  for (let i = 0; i < MADE_UP_BARS * 4; i++) beats.push({ ms: Math.round((LEAD_IN + i * BEAT) * 1000), bar: (i % 4 + 1) as 1 | 2 | 3 | 4 });
  const items: { beat: number; kind: string; fill: boolean }[] = [];
  const step = 0.046, values = new Uint8Array(Math.ceil(s.length / RATE / step));
  let bar = 0;
  for (const p of PARTS) {
    items.push({ beat: bar * 4, kind: p.phrase, fill: false });
    if (p.plays.indexOf('v') >= 0) {
      for (let b = 0; b < p.bars; b += 2) {
        const from = LEAD_IN + ((bar + b) * 4 + 1) * BEAT;
        for (let i = Math.ceil(from / step); i * step < from + 6 * BEAT; i++) values[i] = 4;
      }
    }
    bar += p.bars;
  }
  const durationSec = s.length / RATE;
  return {
    analysis: {
      id: 'Made-up track|nobody|' + Math.round(durationSec), title: 'Made-up track', artist: 'nobody', durationSec, bpm: BPM, beats,
      wave: waveOf(s), phrases: { mood: 'high', endBeat: MADE_UP_BARS * 4, items }, vocal: { values, perSecond: 1 / step },
    },
    sound: s, rate: RATE,
  };
}
