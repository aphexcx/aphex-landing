// The LED ceiling in the light language (src/visualizer/lights/ceiling.ts): its zones on their channels, its look in every chapter, the zones nobody has
// placed yet, the flash limit with a ceiling over the crowd, the keys, the rest look, and the file as the page reads it. Every ceiling here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Zone } from '../src/rig/ceiling';
import { defaultRig, rigText } from '../src/rig/rig';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { Accents } from '../src/visualizer/lights/accents';
import { Engine, GLIDE, Key, RATE } from '../src/visualizer/lights/engine';
import { changed, countSharp, Guard, MOST } from '../src/visualizer/lights/guard';
import { LEVEL, plotOf } from '../src/visualizer/lights/plot';
import { openLights } from '../src/visualizer/lights/road';
import { DARK } from '../src/visualizer/lights/shapes';
import { Any, Bridge, colours, given, mapped, moment, partsOf, play, Sent, shows, told, TOP, TRACK } from './lights-player';

/** The ceiling before anybody has mapped it: 24 cable runs, all in one spot. */
function runs(): Zone[] { return Array.from({ length: 24 }, function (_, i) { return { id: 'c' + (i + 1), address: 317 + 3 * i, x: 0, y: TOP, z: 0 }; }); }
/** Half a map: the first ten have their places, the others have none. */
function half(): Zone[] { return runs().map(function (z, i) { return i < 10 ? Object.assign({}, z, { x: -3 + 0.6 * i, z: i % 2 ? 2 : -2 }) : z; }); }
/** Cables that run from the front to the back, side by side: how far a zone is to the side is known, but the middle of a long strip says nothing of front and back. */
function strips(): Zone[] { return Array.from({ length: 24 }, function (_, i) { return { id: 'c' + (i + 1), address: 317 + 3 * i, x: -5 + 10 * i / 23, y: TOP, z: [-1.6, 0.9, 1.7, -0.4, -1.1, 1.8, 0.2][i % 7] }; }); }
const CEILINGS: Array<[string, () => Zone[]]> = [['strips side by side', strips], ['a mapped ceiling', mapped], ['the cable runs, with no places', runs], ['half a map', half], ['one zone', function () { return runs().slice(0, 1); }]];

function file(zones: Zone[]): string { return JSON.stringify({ v: 1, bind: '127.0.0.1', boxes: { a: '127.0.0.2' }, zones, runs: [], lights: [], unseen: [] }); }
/** The light of zone k in a frame. */
function zone(e: Engine, s: Sent, k: number): number { const i = 3 * (e.plot.stage + k); return Math.max(s.light[i], s.light[i + 1], s.light[i + 2]); }

test('every zone is on its own three channels, wherever the file puts them; the stage\'s channels stay the stage\'s, and nothing else is lit', function () {
  const zones = mapped().slice(0, 5).map(function (z, i) { return Object.assign(z, { address: [500, 317, 509, 401, 330][i] }); }), e = new Engine(defaultRig(), zones), alone = new Engine(defaultRig());
  const stage = play(alone, { to: 90 }), both = play(e, { to: 90 }), theirs = new Set<number>();
  zones.forEach(function (z) { [0, 1, 2].forEach(function (j) { theirs.add(z.address - 1 + j); }); });
  let lit = 0;
  both.forEach(function (s, i) {
    s.bytes.forEach(function (b, k) { if (k < 316) assert.equal(b, stage[i].bytes[k], 'channel ' + (k + 1) + ' at beat ' + s.beat); else if (theirs.has(k)) lit += b; else assert.equal(b, 0, 'channel ' + (k + 1)); });
  });
  assert.ok(lit > 0);
  const said = new Accents();
  said.wash(1, [1, 0.5, 0], 'ceiling', 1); said.take(1);
  let f = e.frame;
  for (let i = 0; i < 2 * RATE; i++) f = e.step(100 + i / RATE, 1 / RATE, moment(told(TRACK, 60), 60, 140, 2, TRACK), said.heard); // (by itself the ceiling comes to it in its time)
  zones.forEach(function (z) { assert.ok(f[z.address - 1] > 200 && Math.abs(f[z.address] - f[z.address - 1] / 2) < 3 && f[z.address + 1] === 0, z.id + ': red, green and blue in this order'); });
});

for (const [what, zones] of CEILINGS) for (const o of [{ bpm: 140 }, { bpm: 174, palette: 3 }, { bpm: 120, palette: 5 }, { bpm: 138, ear: true, palette: 6 }]) test('the flash limit over a whole track, ' + what + ', ' + o.bpm + ' beats a minute' + (o.ear ? ', by ear' : ''), function () {
  const e = new Engine(defaultRig(), zones()), sent = play(e, o), [stage, ceiling] = e.plot.shares;
  for (const [of, shares] of [['the room', e.plot.shares], ['the stage alone', [stage]], ['the ceiling alone', [ceiling]]] as Array<[string, number[][]]>) {
    const n = countSharp(sent, shares);
    assert.ok(n.most <= MOST, of + ': ' + n.most + ' in a second');
  }
  partsOf(e).forEach(function (part, k) { const n = countSharp(sent, [part]); assert.ok(n.most <= MOST, 'the quarter of the ceiling around zone ' + (k + 1) + ': ' + n.most + ' in a second'); });
});

test('the ceiling counts as much as the stage: either of them flashing alone is held back, and so are both in turn', function () {
  const shares = [[0.5, 0.5, 0, 0], [0, 0, 0.5, 0.5]], on = function (a: number, b: number): Float32Array { return Float32Array.from([a, a, a, a, a, a, b, b, b, b, b, b]); };
  const wants: Array<[string, (i: number) => Float32Array]> = [
    ['the ceiling, ten times a second', function (i) { return on(0.2, i % 4 < 2 ? 1 : 0); }],
    ['the stage under a still ceiling', function (i) { return on(i % 4 < 2 ? 1 : 0, 0.5); }],
    ['the one and the other in turn', function (i) { return i % 4 < 2 ? on(1, 0) : on(0, 1); }],
    ['half of each', function (i) { const v = i % 4 < 2 ? 1 : 0; return Float32Array.from([v, v, v, 0, 0, 0, v, v, v, 0, 0, 0]); }],
  ];
  for (const [what, want] of wants) {
    const g = new Guard(shares), sent = [{ t: -1e-9, light: new Float32Array(12) }];
    for (let i = 0; i < 160; i++) sent.push({ t: i / 40, light: g.step(i / 40, want(i)) });
    for (const s of [shares, [shares[0]], [shares[1]], [[0.25, 0.25, 0.25, 0.25]], [[0.05, 0.05, 0.45, 0.45]]]) assert.ok(countSharp(sent, s).most <= MOST, what);
  }
});

// ---- The looks ----

/** One moment of a chapter `into` beats after its beginning, without the way there from the one before. */
function at(e: Engine, chapter: Chapter, into: number, length: number, more: Partial<Story> = {}): Sent {
  const s = Object.assign({}, STORY_AT_REST, { chapter, beatsIn: into, p: into / length, beatsLeft: length - into, drops: 1 }, more) as Story;
  let bytes = new Uint8Array(512);
  for (let i = 0; i < 80; i++) bytes = Uint8Array.from(e.step(i / RATE, 1 / RATE, Object.assign(moment(s, 64 + into - 0.14 + 0.05 * i, 140), {}))); // (long enough for a chapter to have come in; the last one counts)
  return { t: 0, beat: into, story: s, bytes, light: shows(e, bytes) };
}
function mean(xs: number[]): number { return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; }

for (const [what, zones] of CEILINGS) test('each chapter\'s ceiling, ' + what + ': always lit, the drop the most, the breakdown and the ends the least, and dark before the drop with the stage', function () {
  const e = new Engine(defaultRig(), zones()), sent = play(e), by: { [c: string]: number[] } = {};
  sent.forEach(function (s) { if (s.beat > 8) (by[s.story.chapter] = by[s.story.chapter] || []).push(given(e, s.light, true)); }); // (the show comes up out of the black in its first beats)
  const m = function (c: Chapter): number { return mean(by[c]); };
  assert.ok(m('drop') > 1.4 * m('peak') && m('peak') > 1.2 * m('groove') && m('groove') > Math.max(m('intro'), m('breakdown'), m('outro')), JSON.stringify(Object.keys(by).map(function (c) { return [c, m(c as Chapter).toFixed(3)]; })));
  for (const c of ['intro', 'groove', 'breakdown', 'outro'] as Chapter[]) assert.ok(Math.min(...by[c]) > 0.02, c + ' goes black: ' + Math.min(...by[c]));
  sent.filter(function (s) { return s.beat > 100 - DARK + 0.1 && s.beat < 99.75; }).forEach(function (s) { assert.equal(given(e, s.light, true), 0, 'at beat ' + s.beat); });
  const hit = sent.filter(function (s) { return s.beat >= 100 - 0.14; })[0];
  assert.ok(given(e, hit.light, true) > 0.75, 'the hit: ' + given(e, hit.light, true));
});

test('a mapped ceiling carries shapes: the groove\'s wave and the drop\'s colour come out from the booth, the build closes from the walls to the middle', function () {
  const e = new Engine(defaultRig(), mapped()), cells = e.plot.cells.slice(e.plot.stage), n = cells.length;
  assert.ok(cells[3].far < 0.01 && cells[0].far < 0.7 && cells[n - 1].far > 0.99 && cells[0].u < 0 && cells[7].u > 0, 'the first row is over the booth, and the crowd\'s left is to the left');
  assert.ok(cells[27].rim < 0.3 && cells[0].rim > 0.95);
  /** The mean of `of` over the zones, each by how bright it is over the dimmest. */
  const middle = function (s: Sent, of: (i: number) => number): number { const l = cells.map(function (_, i) { return zone(e, s, i); }), low = Math.min(...l); return l.reduce(function (a, v, i) { return a + (v - low) * of(i); }, 0) / l.reduce(function (a, v) { return a + v - low; }, 1e-9); };
  const sent = play(e), find = function (b: number): Sent { return sent.filter(function (s) { return s.beat >= b; })[0]; }, far = function (i: number): number { return cells[i].far; };
  const wave = [1, 2, 3].map(function (b) { return middle(find(32 + 4 + b - 0.14), far); }); // (its second four bars)
  assert.ok(wave[0] < wave[1] - 0.12 && wave[1] < wave[2] - 0.12, 'the groove\'s wave stands at ' + wave.map(function (x) { return x.toFixed(2); }));
  const rim = [2, 7, 12].map(function (b) { return middle(find(84 + b), function (i) { return cells[i].rim; }); });
  assert.ok(rim[0] > rim[2] + 0.1, 'the ring stands at ' + rim.map(function (x) { return x.toFixed(2); }));
  // on a beat of the drop the booth's end has the new colour, the back still has the last beat's
  const early = find(100 + 6.38 - 0.14), late = find(100 + 6.95 - 0.14), hue = function (s: Sent, i: number): number[] { const j = 3 * (e.plot.stage + i), v = [0, 1, 2].map(function (k) { return s.light[j + k]; }), top = Math.max(...v); return v.map(function (x) { return x / top; }); };
  const apart = function (a: number[], b: number[]): number { return Math.max(...a.map(function (x, i) { return Math.abs(x - b[i]); })); };
  const first = apart(hue(early, 3), hue(early, n - 4)), then = apart(hue(late, 3), hue(late, n - 4));
  assert.ok(first > 0.25 && then < 0.1, 'the booth and the back are ' + first.toFixed(2) + ' apart early in the beat, ' + then.toFixed(2) + ' at its end');
});

test('strips side by side: every wave goes from one to the next, and none jumps about among them', function () {
  const e = new Engine(defaultRig(), strips()), sent = play(e), n = 24;
  let most = 0;
  sent.forEach(function (s) {
    if (s.story.chapter === 'breakdown' || s.story.chapter === 'build' && s.story.beatsIn < 4 || s.beat < 20) return; // (its stars come up here and there: that is meant)
    const l = strips().map(function (_, k) { return Math.sqrt(zone(e, s, k)); }), wide = Math.max(...l) - Math.min(...l);
    if (wide < 0.12) return;
    if (s.story.chapter === 'build') { for (let k = 0; k < n / 2; k++) assert.ok(Math.abs(l[k] - l[n - 1 - k]) < 0.05, 'the build at beat ' + s.beat.toFixed(1) + ': its rings are not alike on both sides, strip ' + (k + 1)); return; }
    let way = 0;
    for (let k = 1; k < n; k++) way += Math.abs(l[k] - l[k - 1]);
    most = Math.max(most, way / wide);
    assert.ok(way < 4.6 * wide, s.story.chapter + ' at beat ' + s.beat.toFixed(1) + ': up and down ' + (way / wide).toFixed(1) + ' times over the row'); // (a wave to each side is four)
  });
  assert.ok(most > 1.5, 'there were waves: ' + most);
});

test('zones that nobody has placed: they do not all do the same, and they stand still where they were given their place', function () {
  for (const zones of [runs(), half()]) {
    const p = plotOf(defaultRig(), zones), c = p.cells.slice(p.stage), spots = new Set(c.map(function (x) { return x.at.map(function (v) { return v.toFixed(2); }).join(); }));
    assert.equal(spots.size, zones.length, 'two zones in one spot');
    c.forEach(function (x) { assert.ok(Math.hypot(x.at[0], x.at[2]) <= p.radius && x.far >= 0 && x.far <= 1 && x.rim >= 0 && x.rim <= 1 && Math.abs(x.u) <= 1, x.id); });
    assert.deepEqual(plotOf(defaultRig(), zones).cells.slice(p.stage).map(function (x) { return x.at; }), c.map(function (x) { return x.at; }));
  }
  const p = plotOf(defaultRig(), half()), c = p.cells.slice(p.stage);
  half().slice(0, 10).forEach(function (z, i) { assert.deepEqual(c[i].at, [z.x, z.y, z.z], 'a zone with a place keeps it'); });
  const e = new Engine(defaultRig(), runs()), s = at(e, 'groove', 6, 64), l = runs().map(function (_, k) { return zone(e, s, k); });
  assert.ok(Math.max(...l) > 1.5 * Math.min(...l), 'the wave goes through them in some order: ' + Math.min(...l) + ' to ' + Math.max(...l));
});

// ---- The hand, the scenes' words, and rest ----

test('the keys act on the ceiling as on every lamp', function () {
  const end = function (keys: Key[]): number { const e = new Engine(defaultRig(), mapped()); let done = false; const sent = play(e, { from: 18, to: 22, each: function (b) { if (b > 20 && !done) { done = true; keys.forEach(function (k) { e.key(k); }); } } }); return given(e, sent[sent.length - 1].light, true); };
  const plain = end([]), half = end(['down', 'down', 'down', 'down', 'down']);
  assert.ok(plain > 0.03);
  assert.equal(end(['blackout']), 0);
  assert.equal(end(['blackout', 'flash']), 0);
  assert.ok(Math.abs(end(['flash']) - LEVEL * LEVEL) < 0.01, 'all of it, as far as its own level lets it');
  assert.ok(half > 0.15 * plain && half < 0.4 * plain);
});
test('a scene\'s words reach the ceiling: by its own name, and with `all`; a strike is over the side it comes from; the bars\' words leave it alone', function () {
  const e = new Engine(defaultRig(), mapped()), base = play(e, { from: 20, to: 24 }).pop()!, cells = e.plot.cells.slice(e.plot.stage);
  const say = function (how: (a: Accents) => void): Sent { return play(new Engine(defaultRig(), mapped()), { from: 20, to: 24, each: function (b, a) { if (b > 21) how(a); } }).pop()!; };
  const strike = say(function (a) { a.flash(1, [1, 1, 1], 'ceiling', -1); }), dark = say(function (a) { a.dark(1); }), bars = say(function (a) { a.wash(1, [1, 0, 0], 'bars', 1); });
  cells.forEach(function (c, i) {
    if (c.u < -0.9) assert.ok(zone(e, strike, i) > 0.95 * LEVEL * LEVEL); else if (c.u > 0.9) assert.ok(zone(e, strike, i) < 0.6 * LEVEL * LEVEL);
    assert.equal(zone(e, dark, i), 0);
    assert.ok(Math.abs(zone(e, bars, i) - zone(e, base, i)) < 0.01);
  });
  for (let i = 0; i < 3 * e.plot.stage; i++) assert.ok(Math.abs(strike.light[i] - base.light[i]) < 0.01, 'the ceiling\'s word on the stage');
});
test('at rest the ceiling is a low warm glow, in a blackout dark', function () {
  const e = new Engine(defaultRig(), mapped()), light = shows(e, e.rest());
  mapped().forEach(function (_, k) { const i = 3 * (e.plot.stage + k); assert.ok(light[i] > 0.03 && light[i] < 0.12 && light[i + 1] < light[i] && light[i + 2] < 0.01); });
  // As dark as the room was when the page went: at half the master level a quarter of it, in a blackout nothing
  const red = function (of: Engine): number { return shows(of, of.rest())[3 * of.plot.stage]; }, full = red(e);
  for (let i = 0; i < 5; i++) e.key('down');
  assert.ok(Math.abs(red(e) - full / 4) < 0.004, 'at half the master level: ' + red(e) + ' of ' + full);
  assert.ok(red(new Engine(defaultRig(), mapped(), 0.45)) < 0.3 * full && red(new Engine(defaultRig(), mapped(), 0)) === 0, 'and by the ceiling\'s own level');
  e.key('blackout');
  assert.ok(e.rest().every(function (b) { return b === 0; }));
});

// ---- The music's beat, by ear ----

/** A chapter by ear, begun `late` of a beat after the music's own bar line at beat 100, without any lead: the ceiling at every frame. */
function heard(zones: Zone[], chapter: Chapter, late: number, beats: number): Array<{ beat: number; light: Float32Array; much: number }> {
  const e = new Engine(Object.assign(defaultRig(), { latencyMs: 0 }), zones), out: Array<{ beat: number; light: Float32Array; much: number }> = [];
  for (let i = 0; ; i++) {
    const beat = 100 + late + i / RATE * 140 / 60;
    if (beat > 100 + beats) return out;
    const s = Object.assign({}, STORY_AT_REST, { chapter, beatsIn: beat - 100 - late, p: (beat - 100) / 80, drops: 2, source: 'microphone' }) as Story, light = shows(e, e.step(i / RATE, 1 / RATE, moment(s, beat, 140)));
    out.push({ beat, light, much: given(e, light, true) });
  }
}
for (const late of [0.25, 0.42, 0.75]) for (const [chapter, beats, from] of [['groove', 68, 1], ['drop', 16, 5], ['peak', 70, 1]] as Array<[Chapter, number, number]>) test('a ' + chapter + ' that begins ' + late + ' of a beat late: the ceiling\'s waves and hits are where they are in one that began in time', function () {
  const now = heard(mapped(), chapter, 0, beats), then = heard(mapped(), chapter, late, beats), e = new Engine(defaultRig(), mapped()), step = 140 / 60 / RATE;
  const at = function (f: typeof now, b: number): Float32Array { return f.filter(function (x) { return Math.abs(x.beat - b) <= step / 2 + 1e-9; })[0].light; };
  let n = 0;
  for (let b = 100 + from; b < 100 + beats - 1; b++) for (const x of [0.42, 0.65, 0.9]) { n++; const d = changed(at(now, b + x), at(then, b + x), [e.plot.shares[1]]); assert.ok(d < 0.08, 'at beat ' + (b + x - 100) + ' they are ' + d.toFixed(2) + ' apart'); }
  assert.ok(n > 15);
  // and its hits (the drop's second one, a peak's after eight bars) come within one frame of a kick
  const hits = then.filter(function (x, i) { return i > 8 && x.much - then[i - 1].much > 0.2; });
  assert.ok(hits.length >= (chapter === 'groove' ? 0 : 1) && hits.every(function (x) { return x.beat % 1 < step + 1e-6; }), hits.map(function (x) { return x.beat.toFixed(2); }).join());
});

// ---- The file, as the page reads it ----

/** The page and the bridge that serves it; `frame`: the files are read again, and the show plays on for `sec` seconds, standing at one beat; what the bridge sends then (null: the page has sent nothing). */
async function page(files: { [url: string]: () => { status: number; text?: string } | null }, run: (h: { trouble: () => string; line: () => string; frame: (sec?: number) => Promise<Uint8Array | null>; rests: () => number; bridge: Bridge; sent: unknown[] }) => Promise<void>): Promise<void> {
  const g = globalThis as Any, was = { fetch: g.fetch, WebSocket: g.WebSocket, setTimeout: g.setTimeout, setInterval: g.setInterval, sessionStorage: g.sessionStorage }, sent: unknown[] = [], bridge = new Bridge();
  let waits: Array<() => void> = [], beat: () => void = function () { /* */ }, clock = 0;
  const settle = async function (): Promise<void> { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  g.fetch = async function (url: string) {
    if (url === '/local/dmx.json') { const o: Any = {}; bridge.now(clock).forEach(function (v, i) { if (v) o[i + 1] = v; }); return { ok: true, status: 200, text: async function () { return JSON.stringify(o); } }; }
    const r = files[url](); if (!r) throw new Error('the bridge is away'); return { ok: r.status === 200, status: r.status, text: async function () { return r.text || ''; } };
  };
  g.WebSocket = class { readyState = 1; send(m: unknown): void { const x = typeof m === 'string' ? m : Uint8Array.from(m as Uint8Array); sent.push(x); bridge.heard(x, clock); } };
  g.setTimeout = function (fn: () => void) { waits.push(fn); return 0; };
  g.setInterval = function (fn: () => void) { beat = fn; return 0; };
  g.sessionStorage = { getItem: function () { return null; }, setItem: function () { /* */ } };
  try {
    const lights = openLights({ protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1:17352' }, { hidden: false, addEventListener: function () { /* */ } } as unknown as Document, function () { return clock; });
    await settle();
    await run({
      trouble: function () { return lights.trouble(); }, line: function () { return lights.line(); }, rests: function () { return sent.filter(function (m) { return typeof m === 'string'; }).length; }, bridge, sent,
      frame: async function (sec = GLIDE + 0.5) {
        const w = waits; waits = []; w.forEach(function (fn) { fn(); }); await settle();
        const n = sent.length, slot = { unseen: false, clock: { story: told(TRACK, 20) }, frame: { colors: colours(1) } };
        for (let i = 0; i < sec * RATE; i++) {
          clock += 1 / RATE;
          lights.step({ beatPos: 20, beatInBar: 0, beatPhase: 0, bpm: 120, intensity: 1 } as never, { open: true, cur: slot, prev: null } as never);
          beat(); await settle();
        }
        return sent.length > n ? sent[sent.length - 1] as Uint8Array : null;
      },
    });
  } finally { Object.assign(g, was); }
}
const RIG = function (): { status: number; text: string } { return { status: 200, text: rigText(defaultRig()) }; };
function over(f: Uint8Array | null): number { let n = 0; for (let i = 316; i < 512; i++) n += f![i]; return n; }

test('no ceiling file, or none that can be used: the stage plays as it does without one, and the page says what is wrong with it', async function () {
  const frames: Uint8Array[] = [];
  const cases: Array<[() => { status: number; text?: string } | null, RegExp]> = [
    [function () { return { status: 204 }; }, /^$/], [function () { return { status: 404 }; }, /^$/], [function () { return null; }, /^$/], [function () { return { status: 200, text: file([]) }; }, /^$/],
    [function () { return { status: 200, text: '{"v": 1' }; }, /^ceiling\.json cannot be used, no ceiling: this is not JSON/],
    [function () { return { status: 200, text: file(mapped().map(function (z) { return Object.assign(z, { address: 300 }); })) }; }, /ceiling\.json cannot be used, no ceiling: zone c1/],
  ];
  for (const [ceiling, says] of cases) await page({ '/local/rig.json': RIG, '/local/ceiling.json': ceiling }, async function (h) { frames.push((await h.frame())!); assert.match(h.trouble(), says); assert.match(h.line(), /^lights 15 · /); });
  frames.forEach(function (f) { assert.deepEqual(f, frames[0]); assert.equal(over(f), 0); });
});
test('the map gets better while the page runs: the new zones are taken in with a new rest look; a file that breaks leaves the ceiling as it was; one that is taken away ends it; without a rig nothing plays', async function () {
  let ceiling: { status: number; text?: string } | null = { status: 204 }, rig = { status: 204, text: '' };
  await page({ '/local/rig.json': function () { return rig; }, '/local/ceiling.json': function () { return ceiling; } }, async function (h) {
    ceiling = { status: 200, text: file(runs()) };
    assert.equal(await h.frame(), null, 'a ceiling and no rig');
    rig = RIG();
    assert.ok(over(await h.frame()) > 0 && h.rests() === 1);
    assert.match(h.line(), /^lights 15 and 24 ceiling zones · /);
    ceiling = { status: 200, text: file(mapped()) };
    await h.frame();
    assert.ok(/ 64 ceiling zones/.test(h.line()) && h.rests() === 2);
    await h.frame();
    assert.equal(h.rests(), 2, 'the same file: nothing new to say');
    ceiling = { status: 200, text: 'half a fi' };
    assert.ok(over(await h.frame()) > 0);
    assert.match(h.trouble(), /^ceiling\.json cannot be used, the ceiling stays as it was: /);
    ceiling = null;
    assert.ok(over(await h.frame()) > 0, 'the bridge is away for a moment');
    ceiling = { status: 204 };
    for (let i = 0; i < 4; i++) await h.frame();
    assert.equal(over(await h.frame()), 0);
    assert.equal(h.trouble(), '');
  });
});
test('a zone that keeps its name keeps its light when the map changes under it', function () {
  const was = new Engine(defaultRig(), runs()), last = play(was, { from: 104, to: 118 }).pop()!, now = new Engine(defaultRig(), mapped());
  now.follow(was);
  const bytes = now.step(last.t + 1 / RATE, 1 / RATE, moment(told(TRACK, 118), 118, 140, 1, TRACK)), light = shows(now, bytes);
  assert.ok(given(now, light, true) > 0.1);
  // While the look is kept nothing works it out anew: then what is shown is what each zone had, by its name and not by its place in the file
  const kept = new Engine(defaultRig(), mapped().reverse());
  was.key('hold'); kept.follow(was);
  const held = shows(kept, kept.step(last.t + 1 / RATE, 1 / RATE, moment(told(TRACK, 118), 118, 140, 1, TRACK)));
  runs().forEach(function (z, k) { const i = kept.plot.cells.findIndex(function (c) { return c.id === z.id; }); for (let j = 0; j < 3; j++) assert.ok(Math.abs(held[3 * i + j] - last.light[3 * (was.plot.stage + k) + j]) < 0.02, z.id); });
  assert.ok(changed(last.light.slice(0, 3 * was.plot.stage), light.slice(0, 3 * now.plot.stage), [now.plot.shares[0].slice(0, now.plot.stage)]) < 0.3, 'the stage did not notice');
});

test('the ceiling\'s own level, one number in its file: over everything it does, taken in while the page runs; one that is no number from 0 to 1 is said, and the zones play on at the usual one', async function () {
  let level: unknown;
  const rows: Array<[unknown, number, RegExp]> = [[undefined, LEVEL, /^$/], [0.5, 0.5, /^$/], [0, 0, /^$/], [1, 1, /^$/], [-0.1, LEVEL, /level is not a number/], [2, LEVEL, /level is not a number/], ['0.5', LEVEL, /level is not a number/], [null, LEVEL, /level is not a number/], [0.5, 0.5, /^$/]];
  await page({ '/local/rig.json': RIG, '/local/ceiling.json': function () { return { status: 200, text: JSON.stringify(Object.assign(JSON.parse(file(mapped())), level === undefined ? {} : { level })) }; } }, async function (h) {
    let one = 0, stage = '';
    await h.frame(6); // (the heads get to their places)
    for (const [says, is, trouble] of rows) {
      level = says;
      const f = (await h.frame())!, much = over(f) / (LEVEL * LEVEL), now = f.slice(0, 316).join();
      one = one || much; stage = stage || now;
      assert.ok(Math.abs(over(f) - one * is * is) < 0.04 * one, JSON.stringify(says) + ': ' + over(f) + ' of ' + one);
      assert.equal(now, stage, 'the stage does not change with it');
      assert.match(h.trouble(), trouble);
      assert.match(h.line(), /and 64 ceiling zones/);
    }
  });
});
test('the sending begins from what the bridge sends the ceiling too, and for a second nothing there is sharp', async function () {
  await page({ '/local/rig.json': RIG, '/local/ceiling.json': function () { return { status: 200, text: file(mapped()) }; } }, async function (h) {
    for (let i = 316; i < 316 + 3 * 64; i += 3) h.bridge.frame[i] = 255; // (another page's last frame: the whole ceiling red)
    h.bridge.at = 0;
    const e = new Engine(defaultRig(), mapped()), end = (await h.frame())!, frames = h.sent.filter(function (m): m is Uint8Array { return typeof m !== 'string'; });
    assert.ok(frames[0][316] > 250 && frames[0][317] < 3 && frames[0][505] > 250, 'the first frame: ' + frames[0].slice(316, 322));
    assert.ok(end[316] < 200 && end[317] + end[318] > 5, 'and a second later its own look: ' + end.slice(316, 322));
    const n = countSharp(frames.map(function (f, i) { return { t: i / RATE, light: shows(e, f) }; }).filter(function (x) { return x.t < GLIDE; }), e.plot.shares);
    assert.equal(n.all, 0);
  });
});
