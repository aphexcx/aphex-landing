// Reads a PCM (16/24/32-bit) or float (32-bit) WAV file as a mono Source,
// so a real recording can be run through the detector like any row.

import * as fs from 'fs';
import { Source } from './run';

export function readWav(path: string): Source & { sampleRate: number } {
  const b = fs.readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(path + ': not a WAV file');
  let p = 12, fmt = 0, ch = 0, sr = 0, bits = 0, data = -1, len = 0;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') {
      fmt = b.readUInt16LE(p + 8); ch = b.readUInt16LE(p + 10); sr = b.readUInt32LE(p + 12); bits = b.readUInt16LE(p + 22);
      if (fmt === 0xfffe) fmt = b.readUInt16LE(p + 32); // WAVE_FORMAT_EXTENSIBLE: the subformat's tag
    } else if (id === 'data') { data = p + 8; len = Math.min(size, b.length - data); break; }
    p += 8 + size + (size & 1);
  }
  if (data < 0 || !ch) throw new Error(path + ': no fmt or data chunk');
  const bps = bits / 8, frames = Math.floor(len / (bps * ch));
  const read = function (o: number): number {
    if (fmt === 3 && bits === 32) return b.readFloatLE(o);
    if (fmt === 1 && bits === 16) return b.readInt16LE(o) / 32768;
    if (fmt === 1 && bits === 24) return b.readIntLE(o, 3) / 8388608;
    if (fmt === 1 && bits === 32) return b.readInt32LE(o) / 2147483648;
    throw new Error(path + ': unsupported WAV format ' + fmt + '/' + bits + ' bit');
  };
  return {
    sampleRate: sr,
    length: frames,
    render: function (out: Float32Array, s0: number): void {
      for (let i = 0; i < out.length; i++) {
        const f = s0 + i;
        if (f >= frames) { out[i] = 0; continue; }
        let v = 0;
        for (let c = 0; c < ch; c++) v += read(data + (f * ch + c) * bps);
        out[i] = v / ch;
      }
    },
  };
}
