// The rehearsal's own parts (src/visualizer/story): the sound files it reads, and where it starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readAiff } from '../src/visualizer/story/sound';
import { before, openDecks } from '../src/visualizer/story/rehearse';
import { AudioEngine } from '../src/visualizer/audio';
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

test('the public page, not let near this Mac, asks for no deck and no file, whatever its address says; the bridge\'s own page asks for its decks', async function () {
  const g = globalThis as unknown as Record<string, unknown>, kept = Object.assign({}, { location: g.location, window: g.window, document: g.document, AudioContext: g.AudioContext, WebSocket: g.WebSocket, fetch: g.fetch });
  const asked: string[] = [], said: string[] = [], error = console.error;
  console.error = function (x: unknown) { said.push(String(x)); };
  Object.assign(g, {
    window: { addEventListener: function () { /* */ } },
    document: { createElement: function () { return { style: {} }; }, body: { appendChild: function () { /* */ } } },
    AudioContext: function () { return { state: 'suspended', createGain: function () { return { connect: function () { /* */ } }; } }; },
    WebSocket: function (url: string) { asked.push(url); },
    fetch: function (url: string) { asked.push(url); return Promise.reject(new Error('none')); },
  });
  const open = async function (href: string): Promise<{ sounds: boolean; asked: string[] }> {
    asked.length = said.length = 0;
    g.location = new URL(href);
    const r = openDecks(new URL(href).searchParams, { useSource: function () { /* */ } } as unknown as AudioEngine);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    return { sounds: r.sounds, asked: asked.slice() };
  };
  try {
    for (const q of ['', '?demo', '?scene=sign', '?rehearse=/some.json&audio=/some.mp3', '?rehearse=https://elsewhere.example/a.json', '?rehearse=//elsewhere.example/a.json']) {
      assert.deepEqual((await open('https://aphex.cx/live/' + q)).asked, [], q);
    }
    assert.match(said[0], /only by a page of this Mac/);
    assert.deepEqual((await open('http://127.0.0.1:17352/live/?rehearse=https://elsewhere.example/a.json')).asked.filter(function (x) { return /elsewhere/.test(x); }), []);
    assert.deepEqual((await open('http://127.0.0.1:17352/live/')).asked, ['ws://127.0.0.1:17352/deck']);
    assert.deepEqual((await open('http://127.0.0.1:17352/live/?demo')).asked, []);
    const r = await open('http://127.0.0.1:17352/live/?rehearse=/media/a.json');
    assert.equal(r.sounds, true, 'no microphone is asked for');
    assert.ok(r.asked.indexOf('http://127.0.0.1:17352/media/a.json') >= 0);
  } finally { Object.assign(g, kept); console.error = error; }
});
