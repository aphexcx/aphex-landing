// A sound file read whole into memory for a rehearsal: whatever the browser decodes, and AIFF, which Chrome does not.

/** What an AIFF or AIFF-C file holds, a channel at a time in -1..1; null when it is no such file or packed another way. */
export function readAiff(file: ArrayBuffer): { rate: number; channels: Float32Array[] } | null {
  const v = new DataView(file);
  const word = function (o: number): string { return String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)); };
  if (file.byteLength < 12 || word(0) !== 'FORM' || (word(8) !== 'AIFF' && word(8) !== 'AIFC')) return null;
  let n = 0, frames = 0, bits = 0, rate = 0, pack = 'NONE', data = -1, size = 0;
  for (let o = 12; o + 8 <= file.byteLength;) {
    const id = word(o), len = v.getUint32(o + 4), at = o + 8;
    if (id === 'COMM') {
      n = v.getUint16(at); frames = v.getUint32(at + 2); bits = v.getUint16(at + 6);
      rate = v.getUint32(at + 10) * Math.pow(2, (v.getUint16(at + 8) & 0x7fff) - 16383 - 31); // an 80-bit float; its low half is 0 for any real rate
      if (word(8) === 'AIFC' && len >= 22) pack = word(at + 18);
    } else if (id === 'SSND') { data = at + 8 + v.getUint32(at); size = len - 8; }
    o = at + len + (len & 1);
  }
  const little = pack === 'sowt', whole = bits / 8;
  if (!n || data < 0 || !(rate > 0) || (pack !== 'NONE' && pack !== 'twos' && !little) || (bits !== 16 && bits !== 24 && bits !== 32)) return null;
  frames = Math.min(frames, Math.floor(Math.min(size, file.byteLength - data) / (n * whole)));
  const channels: Float32Array[] = [];
  for (let c = 0; c < n; c++) {
    const out = new Float32Array(frames);
    for (let i = 0, o = data + c * whole; i < frames; i++, o += n * whole) {
      out[i] = bits === 16 ? v.getInt16(o, little) / 32768
        : bits === 32 ? v.getInt32(o, little) / 2147483648
        : (little ? (v.getInt8(o + 2) << 16) | v.getUint16(o, true) : (v.getInt8(o) << 16) | v.getUint16(o + 1)) / 8388608;
    }
    channels.push(out);
  }
  return { rate, channels };
}

/** The sound at `url`, decoded. */
export async function loadSound(ctx: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('the sound is not there (' + r.status + '): ' + url);
  const file = await r.arrayBuffer();
  const aiff = readAiff(file);
  if (!aiff) return ctx.decodeAudioData(file).catch(function () { throw new Error('the sound is in a format the browser does not read: ' + url); });
  const b = ctx.createBuffer(aiff.channels.length, Math.max(1, aiff.channels[0].length), aiff.rate);
  aiff.channels.forEach(function (c, i) { b.getChannelData(i).set(c); });
  return b;
}
