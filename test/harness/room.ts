// A signal as it sounds in a room: convolved with a made-up impulse response, the direct sound, a few early reflections
// and a diffuse tail (noise that dies away, slower in the lows). For the detector's rows and for tools/mic-check.mjs.
//
// The audio itself has to go through the room. A tail added to the band energies only fills the gaps between the kicks;
// in a room it also interferes with each kick, and the detector hears something else (it rested through 63 % of the
// groove on such energies, and 13 % on the audio in the same room).

import { Biquad } from './biquad';
import { Source } from './run';
import { rng } from './synth';

export interface Room {
  what: string;
  /** The direct sound's energy over the tail's (dB), in the lows (under 150 Hz) and above them. */
  lows: number;
  rest: number;
  /** The tail's 60 dB decay (s): under 150 Hz, to 500 Hz, to 2 kHz, above. */
  rt: [number, number, number, number];
}
export const ROOMS: { [name: string]: Room } = {
  booth: { what: 'beside the decks, the monitors close', lows: 3, rest: 6, rt: [1.4, 1.1, 0.9, 0.7] },
  floor: { what: 'on the dance floor', lows: -3, rest: 0, rt: [1.8, 1.3, 1.1, 0.8] },
  far: { what: 'far back', lows: -9, rest: -5, rt: [2.2, 1.5, 1.2, 0.9] },
  boomy: { what: 'far back in a big, hard hall', lows: -13, rest: -7, rt: [3.2, 2.0, 1.5, 1.0] },
};
const BANDS: { type: string; hz: number }[][] = [
  [{ type: 'lowpass', hz: 150 }], [{ type: 'highpass', hz: 150 }, { type: 'lowpass', hz: 500 }],
  [{ type: 'highpass', hz: 500 }, { type: 'lowpass', hz: 2000 }], [{ type: 'highpass', hz: 2000 }],
];

function band(x: Float32Array, k: number, rate: number): Float32Array {
  const y = x.slice();
  for (const f of BANDS[k]) for (let i = 0; i < 2; i++) new Biquad(f.type, f.hz, 0, rate).run(y, y);
  return y;
}
function energy(x: Float32Array): number { let s = 0; for (const v of x) s += v * v; return s; }

function impulse(r: Room, rate: number, seed: number): Float32Array {
  const rand = rng(seed), n = Math.ceil(rate * Math.max(...r.rt)), h = new Float32Array(n);
  const click = new Float32Array(4096);
  click[0] = 1;
  for (let k = 0; k < 4; k++) {
    const noise = new Float32Array(n);
    for (let i = 0; i < n; i++) noise[i] = (rand() + rand() + rand() - 1.5) * Math.min(1, i / rate / 0.02) * Math.exp(-6.9078 * i / rate / r.rt[k]);
    const tail = band(noise, k, rate);
    const g = Math.sqrt(energy(band(click, k, rate)) / energy(tail) / Math.pow(10, (k === 0 ? r.lows : r.rest) / 10));
    for (let i = 0; i < n; i++) h[i] += g * tail[i];
  }
  h[0] += 1;
  for (let i = 0; i < 6; i++) h[Math.floor((0.002 + 0.043 * rand()) * rate)] += (rand() < 0.5 ? -1 : 1) * (0.15 + 0.3 * rand());
  return h;
}

/** An in-place FFT of 2^m points. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = re[i], b = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, wr = Math.cos(2 * Math.PI / size), wi = -Math.sin(2 * Math.PI / size);
    let cr = 1, ci = 0;
    for (let k = 0; k < half; k++) {
      for (let a = k; a < n; a += size) {
        const b = a + half, x = re[b] * cr - im[b] * ci, y = re[b] * ci + im[b] * cr;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
      const t = cr * wr - ci * wi;
      ci = cr * wi + ci * wr;
      cr = t;
    }
  }
}

/** x convolved with h, as long as x. */
export function convolve(x: Float32Array, h: Float32Array): Float32Array {
  let n = 1 << 12;
  while (n < 3 * h.length) n <<= 1;
  const step = n - h.length + 1, out = new Float32Array(x.length);
  const hr = new Float64Array(n), hi = new Float64Array(n);
  hr.set(h);
  fft(hr, hi);
  // Two blocks of the real signal in one transform: one as its real, one as its imaginary part
  for (let at = 0; at < x.length; at += 2 * step) {
    const re = new Float64Array(n), im = new Float64Array(n);
    re.set(x.subarray(at, Math.min(x.length, at + step)));
    im.set(x.subarray(Math.min(x.length, at + step), Math.min(x.length, at + 2 * step)));
    fft(re, im);
    // The inverse is the forward transform of the conjugate
    for (let i = 0; i < n; i++) { const a = re[i] * hr[i] - im[i] * hi[i]; im[i] = -(re[i] * hi[i] + im[i] * hr[i]); re[i] = a; }
    fft(re, im);
    for (let i = 0; i < n; i++) {
      if (at + i < x.length) out[at + i] += re[i] / n;
      if (at + step + i < x.length) out[at + step + i] -= im[i] / n;
    }
  }
  return out;
}

/** A signal in a room, at the loudness it had. */
export function inRoom(src: Source, rate: number, name: string, seed = 1): Source {
  const room = ROOMS[name];
  if (!room) throw new Error('no room named ' + name + ' (there is ' + Object.keys(ROOMS).join(', ') + ')');
  const x = new Float32Array(src.length), chunk = new Float32Array(4096);
  for (let at = 0; at < x.length; at += chunk.length) {
    src.render(chunk, at);
    x.set(chunk.subarray(0, Math.min(chunk.length, x.length - at)), at);
  }
  const y = convolve(x, impulse(room, rate, seed)), g = Math.sqrt(energy(x) / Math.max(1e-12, energy(y)));
  return {
    length: y.length,
    render: function (out: Float32Array, s0: number): void { for (let i = 0; i < out.length; i++) out[i] = s0 + i < y.length ? g * y[s0 + i] : 0; },
  };
}
