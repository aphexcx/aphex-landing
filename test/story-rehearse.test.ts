// The rehearsal's own parts (src/visualizer/story): the sound files it reads, and where it starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readAiff } from '../src/visualizer/story/sound';
import { before } from '../src/visualizer/story/rehearse';
import { madeUp } from '../src/visualizer/story/made-up';
import { buildMap } from '../src/visualizer/story/map';

/** An AIFF of two channels: a ramp up and the same ramp down. */
function aiff(bits: number, pack: string | null, values: number[]): ArrayBuffer {
  const whole = bits / 8, body = values.length * 2 * whole, comm = pack ? 24 : 18;
  const v = new DataView(new ArrayBuffer(12 + 8 + 3 + 1 + 8 + comm + 16 + body)); // with an odd chunk before COMM
  let o = 0;
  const word = function (s: string): void { for (const c of s) v.setUint8(o++, c.charCodeAt(0)); };
  const u32 = function (x: number): void { v.setUint32(o, x); o += 4; };
  const u16 = function (x: number): void { v.setUint16(o, x); o += 2; };
  word('FORM'); u32(v.byteLength - 8); word(pack ? 'AIFC' : 'AIFF');
  word('NAME'); u32(3); word('abc'); o++;
  word('COMM'); u32(comm); u16(2); u32(values.length); u16(bits);
  u16(16383 + 15); u32(44100 * 65536); u32(0); // 44100 as an 80-bit float
  if (pack) { word(pack); u16(0); }
  word('SSND'); u32(8 + body); u32(0); u32(0);
  for (const x of values) for (const y of [x, -x]) {
    const n = Math.round(y * Math.pow(2, bits - 1)), le = pack === 'sowt';
    for (let i = 0; i < whole; i++) v.setUint8(o++, (n >> (8 * (le ? i : whole - 1 - i))) & 255);
  }
  return v.buffer as ArrayBuffer;
}

test('an AIFF is read, 16 and 24 bits, either way round; anything else is not one', function () {
  const values = [0, 0.25, -0.5, 0.75, -0.999];
  for (const [bits, pack] of [[16, null], [24, null], [32, null], [16, 'sowt'], [24, 'sowt'], [24, 'NONE']] as [number, string | null][]) {
    const got = readAiff(aiff(bits, pack, values))!;
    assert.equal(got.rate, 44100);
    assert.equal(got.channels.length, 2);
    values.forEach(function (x, i) {
      assert.ok(Math.abs(got.channels[0][i] - x) < 1e-4 && Math.abs(got.channels[1][i] + x) < 1e-4, bits + ' ' + pack + ': ' + got.channels[0][i] + ' for ' + x);
    });
  }
  assert.equal(readAiff(aiff(16, 'fl32', values)), null);
  assert.equal(readAiff(new ArrayBuffer(4)), null);
  assert.equal(readAiff(new TextEncoder().encode('RIFF0000WAVEfmt 0000').buffer as ArrayBuffer), null);
});

test('a rehearsal starts eight beats before the chapter asked for, or at the beginning', function () {
  const a = madeUp().analysis, c = buildMap(a).chapters;
  const drop = c.filter(function (x) { return x.chapter === 'drop'; });
  assert.equal(before(c, a.beats, 'drop'), a.beats[drop[0].fromBeat - 8].ms);
  assert.equal(before(c, a.beats, 'drop', 1), a.beats[drop[1].fromBeat - 8].ms);
  assert.equal(before(c, a.beats, 'intro'), a.beats[0].ms);
  assert.equal(before(c, a.beats, 'finale'), null);
});
