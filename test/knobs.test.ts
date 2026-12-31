// The mixer's LOW knobs by MIDI (story/knobs.ts), with a made-up browser and a made-up mixer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { known, lowOf, Midi, openKnobs } from '../src/visualizer/story/knobs';

const tick = function (): Promise<void> { return new Promise(function (ok) { setTimeout(ok, 0); }); };

class Browser implements Midi {
  asked = 0;
  inputs = new Map<string, { name: string; state: string; onmidimessage: ((e: { data: Uint8Array }) => void) | null }>();
  access = { inputs: this.inputs, onstatechange: null as (() => void) | null };
  said: string[] = [];
  decks = { turned: (n: number, low: number): void => { this.said.push(n + ':' + low); }, unplugged: (): void => { this.said.push('unplugged'); } };
  constructor(private state: string, private allows = true) {}
  permissions = { query: (): Promise<{ state: string }> => Promise.resolve({ state: this.state }) };
  requestMIDIAccess(): Promise<MIDIAccess> { this.asked++; return this.allows ? Promise.resolve(this.access as unknown as MIDIAccess) : Promise.reject(new Error('refused')); }
  plug(name: string): void { this.inputs.set(name, { name, state: 'connected', onmidimessage: null }); if (this.access.onstatechange) this.access.onstatechange(); }
  pull(name: string): void { this.inputs.get(name)!.state = 'disconnected'; this.access.onstatechange!(); }
  send(name: string, ...b: number[]): void { const f = this.inputs.get(name)!.onmidimessage; if (f) f({ data: new Uint8Array(b) }); }
}

test('a LOW knob\'s message: the four channels\' numbers in Pioneer\'s lists, on any MIDI channel; everything else is none', function () {
  assert.deepEqual([0x04, 0x09, 0x15, 0x52].map(function (n) { return lowOf([0xb0, n, 100]); }), [1, 2, 3, 4].map(function (channel) { return { channel, low: 100 }; }));
  assert.deepEqual(lowOf([0xbf, 0x15, 0]), { channel: 3, low: 0 });
  // the clock (sent all the time), a button with the same number, LOW of the microphone, MID, a fader
  for (const m of [[0xf8], [0x90, 0x09, 127], [0xb0, 0x1f, 9], [0xb0, 0x08, 9], [0xb0, 0x12, 9]]) assert.equal(lowOf(m), null, String(m));
  assert.deepEqual(['DJM-900NXS2', 'DJM-A9', 'DJM-V10', 'V61 Out', '', null].map(known), [true, true, false, false, false, false]);
});

test('the browser asks once, with the click, and then the mixer is heard: also one plugged in later, and never another instrument', async function () {
  const b = new Browser('prompt');
  b.plug('V61 Out');
  const k = openKnobs(b, b.decks);
  await tick();
  assert.equal(b.asked, 0, 'not before the click');
  k.ask(); k.ask(); await tick(); k.ask(); await tick();
  assert.equal(b.asked, 1);
  assert.deepEqual(b.said, ['unplugged'], 'no mixer yet');
  b.plug('DJM-900NXS2');
  b.send('V61 Out', 0xb0, 0x04, 1);
  b.send('DJM-900NXS2', 0xf8);
  b.send('DJM-900NXS2', 0xb0, 0x09, 12);
  b.send('DJM-900NXS2', 0xb0, 0x15, 64);
  assert.deepEqual(b.said, ['unplugged', '2:12', '3:64']);
  b.pull('DJM-900NXS2');
  assert.deepEqual(b.said.slice(3), ['unplugged'], 'what a mixer said that is gone is forgotten');
});

test('allowed before: it listens from the start, without a click; refused, or a browser without MIDI: nothing is known and nothing breaks', async function () {
  const b = new Browser('granted');
  b.plug('DJM-A9');
  openKnobs(b, b.decks);
  await tick(); await tick();
  assert.equal(b.asked, 1);
  b.send('DJM-A9', 0xb0, 0x52, 5);
  assert.deepEqual(b.said, ['4:5']);
  const no = new Browser('denied', false), warn = console.warn;
  console.warn = function () { /* it is said there */ };
  openKnobs(no, no.decks).ask();
  await tick(); await tick();
  console.warn = warn;
  assert.deepEqual(no.said, []);
  openKnobs({}, no.decks).ask();
});

test('the page: only one that has a deck bridge listens, and it asks with the click that starts the show, never later, and only once it may reach the bridge', function () {
  const main = readFileSync('src/visualizer/main.ts', 'utf8');
  assert.ok(main.includes('const knobs = !sounds && !demo && bridgeOf(location) ? openKnobs(navigator, decks) : null;'));
  assert.equal(main.split('knobs.ask()').length, 2, 'in one place');
  assert.match(main, /if \(knobs && link && link\.may === 'granted' && e\.mode === 'show' && mode === 'setup'\) knobs\.ask\(\);/);
});
