// The decks in the stats overlay (src/visualizer/deck-panel.ts), on made-up tracks: what Decks.shown() says of each deck, what a
// card writes, what is drawn into the waveform, and how seldom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { barOf, clock, COLORS, DeckPanel, INK, loopText, paintWave, pieces, pitch, told } from '../src/visualizer/deck-panel';
import { CHAPTERS } from '../src/visualizer/story';
import { DeckShown, timeOf } from '../src/visualizer/story/decks';
import { linesOf } from '../src/visualizer/story/lines';
import { at, Booth, MAP, TRACK, track } from './booth';

// ---- What the decks say of themselves

test('every deck on the network is shown, in its order: the one that leads, one that waits, one without a track', function () {
  const b = new Booth();
  b.decks.receive({ t: 'devices', decks: [{ n: 4, name: 'CDJ-3000' }, { n: 1, name: 'CDJ-3000' }, { n: 2, name: 'CDJ-3000' }], mixer: true });
  b.load(2, track('A'), { playing: true, onAir: true, ms: at(60), pitch: 1.02 });
  b.load(1, track('B'), { ms: at(8), master: true }); // (the tempo master need not be the one that leads)
  b.run(2);
  const s = b.decks.shown();
  assert.deepEqual(s.map(function (d) { return [d.n, d.loaded, d.heard, d.leads, d.playing, d.onAir, d.master]; }), [
    [1, true, true, false, false, false, true], [2, true, true, true, true, true, false], [4, false, false, false, false, null, false]]);
  assert.equal(s[1].data!.title, 'A');
  assert.ok(Math.abs(s[1].ms - b.on[2].ms) < 6, 'where it is: ' + s[1].ms + ' for ' + b.on[2].ms);
  assert.ok(Math.abs(s[1].bpm - TRACK.bpm * 1.02) < 1e-9);
  assert.deepEqual(s[1].map!.chapters, MAP.chapters);
  assert.equal(s[2].data, null);
});

test('a deck that falls silent is marked while the bridge has it on the network, and goes with it', function () {
  const b = new Booth();
  b.decks.receive({ t: 'devices', decks: [{ n: 1, name: 'CDJ-3000' }], mixer: true });
  b.load(1, track('A'), { playing: true, onAir: true });
  b.run(2);
  b.alive = false;
  b.run(2);
  assert.deepEqual(b.decks.shown().map(function (d) { return [d.n, d.heard, d.loaded]; }), [[1, false, true]]);
  b.decks.receive({ t: 'devices', decks: [], mixer: false });
  assert.deepEqual(b.decks.shown(), []);
});

/** What the bridge says of deck 1, at `ms`; the page's next frame, and what the stats have of it then. */
function told1(b: Booth, more: object): DeckShown {
  b.decks.receive(Object.assign({ t: 'pos' as const, deck: 1, ref: b.on[1].ref, ms: 0, bpm: TRACK.bpm, playing: false, onAir: false, master: false, at: b.t + b.helper }, more));
  return b.decks.shown()[0];
}

test('sync, the loop and the cue point are the deck\'s, and go with its track', function () {
  const b = new Booth();
  b.load(1, track('A'));
  const plain = told1(b, { ms: 500 });
  assert.deepEqual([plain.synced, plain.loop, plain.cue, plain.pitch], [false, null, NaN, null]);
  assert.equal(told1(b, { ms: 500, pitch: -1.25 }).pitch, -1.25, 'the fader\'s own, whatever the tempo is there');
  const loop = told1(b, { ms: 900, playing: true, synced: true, cued: false, loop: { from: 800, to: 1600 } });
  assert.deepEqual([loop.synced, loop.loop], [true, { from: 800, to: 1600 }]);
  assert.deepEqual(told1(b, { ms: 1700, playing: true, loop: null }).loop, null, 'he has left it');
  told1(b, { ms: 4000, cued: true });
  assert.equal(told1(b, { ms: 4000, cued: true }).cue, 4000, 'it stands there');
  told1(b, { ms: 4120, cued: true });
  assert.equal(told1(b, { ms: 9000, playing: true }).cue, 4000, 'it has begun to play, and was still called cued');
  b.load(1, track('B'), { ms: 0 });
  assert.deepEqual([b.decks.shown()[0].cue, b.decks.shown()[0].loop], [NaN, null]);
});

test('to be looked at changes nothing: the page tells the same story with the stats up', function () {
  const run = function (look: boolean): string {
    const b = new Booth();
    b.load(1, track('A'), { playing: true, onAir: true, ms: at(100) });
    b.load(2, track('B'), { playing: true, onAir: false, ms: at(0) });
    b.run(30, function () { if (look) b.decks.shown(); });
    return JSON.stringify([b.calls, b.frames.map(function (f) { return [f.a, f.lead && f.lead.positionMs]; })]);
  };
  assert.equal(run(true), run(false));
});

// ---- What a card says

const DECK: DeckShown = { n: 1, heard: true, loaded: true, leads: true, playing: true, onAir: true, master: true, synced: false, loop: null, cue: NaN, bpm: TRACK.bpm, pitch: 0, ms: 0, data: TRACK, map: MAP, title: TRACK.title, artist: TRACK.artist, lack: '' };
const LINES = linesOf(TRACK, MAP);
/** A deck as Decks.shown() has it: its name is its track's. */
function deck(more: Partial<DeckShown>): DeckShown {
  const d = Object.assign({}, DECK, more), t = d.data;
  return Object.assign(d, { title: t ? t.title : '', artist: t ? t.artist : '', lack: t ? '' : d.loaded ? 'no data yet' : 'no track' }, more);
}

test('times are minutes and seconds', function () {
  assert.deepEqual([-20, 0, 999, 61000, 599999, 3661000].map(clock), ['0:00', '0:00', '0:00', '1:01', '9:59', '61:01']);
});

test('the pitch is written as a player writes it, and not at all when it is not told', function () {
  assert.deepEqual([0, 2, -2.004, 0.001, -0.001, null].map(pitch), ['±0.00%', '+2.00%', '−2.00%', '±0.00%', '±0.00%', '']);
});

test('a loop is as many beats as a player says, though its edges are told only roughly', function () {
  for (const [n, want] of [[4, 'LOOP 4'], [16, 'LOOP 16'], [1, 'LOOP 1'], [0.5, 'LOOP 1/2'], [0.25, 'LOOP'], [1 / 32, 'LOOP']] as [number, string][]) {
    for (const [a, b] of [[0, 0], [26, -26], [-26, 26], [30, 30]]) assert.equal(loopText(TRACK.beats, { from: at(40) + a, to: timeOf(TRACK.beats, 40 + n) + b }), want, n + ' beats, ' + a + ' and ' + b + ' ms off');
  }
  assert.equal(loopText([], { from: 0, to: 1000 }), 'LOOP');
});

test('bars are counted from the first downbeat, as corrections.json counts them, with a pickup before it', function () {
  assert.deepEqual([0, 3.9, 4, 7].map(function (k) { return barOf(TRACK.beats, k); }), [{ bar: 1, beat: 0 }, { bar: 1, beat: 3 }, { bar: 2, beat: 0 }, { bar: 2, beat: 3 }]);
  const pickup = TRACK.beats.map(function (b, i) { return { ms: b.ms, bar: ((i + 1) % 4 + 1) as 1 | 2 | 3 | 4 }; }); // 2 3 4 | 1 2 3 4
  assert.deepEqual([0, 2, 3, 7].map(function (k) { return barOf(pickup, k); }), [{ bar: 0, beat: 1 }, { bar: 0, beat: 3 }, { bar: 1, beat: 0 }, { bar: 2, beat: 0 }]);
});

test('at every beat of a track the card has the map\'s chapter, the beats to the next line and to the next chapter', function () {
  for (let k = 0; k < TRACK.beats.length; k++) {
    const s = told(deck({ ms: at(k) + 1 }), LINES)!, i = MAP.chapters.findIndex(function (c) { return k < c.toBeat; }), c = MAP.chapters[i], n = MAP.chapters[i + 1];
    assert.equal(s.chapter, c.chapter, 'beat ' + k);
    assert.equal(s.next, (n ? n.chapter : 'end') + ' in ' + (c.toBeat - k), 'beat ' + k);
    const l = LINES.filter(function (b) { return b > k; })[0];
    assert.equal(s.accent, l === undefined ? '' : 'accent in ' + (l - k), 'beat ' + k); // (after the last line none falls any more)
  }
});

test('a track that cannot be followed has no chapter, and no word of one', function () {
  assert.equal(told(deck({ map: null }), []), null);
  assert.equal(told(deck({ data: null, map: null }), []), null);
});

test('every chapter has its colour, and those that follow each other never the same', function () {
  for (const c of CHAPTERS) assert.match(COLORS[c], /^#[0-9a-f]{6}$/);
  MAP.chapters.forEach(function (c, i) { if (i) assert.notEqual(COLORS[c.chapter], COLORS[MAP.chapters[i - 1].chapter]); });
});

// ---- The waveform

const W = 8, H = 40;
function wave(low: number, mid: number, high: number): NonNullable<typeof TRACK.wave> { const of = function (v: number): Uint8Array { return new Uint8Array(100).fill(v); }; return { low: of(low), mid: of(mid), high: of(high), perSecond: 150 }; }
function column(px: Uint32Array, x: number): number[] { return Array.from({ length: H }, function (_, y) { return px[y * W + x]; }); }

test('the waveform has its bands\' colours: the highs in the middle, and what stands out above the others in its own', function () {
  const px = new Uint32Array(W * H);
  for (const [low, mid, high, most] of [[118, 40, 20, INK.low], [30, 110, 20, INK.mid]]) {
    paintWave(px, W, H, wave(low, mid, high), 0, 1, true);
    const c = column(px, 3), seen = c.filter(function (v) { return v !== 0; });
    assert.equal(seen[0], most, 'the outermost');
    assert.equal(c[H / 2], INK.high); assert.equal(c[H / 2 - 1], INK.high);
    assert.ok(seen.indexOf(INK.both) > 0, 'where low and mid lie over each other');
    assert.deepEqual(c, c.slice().reverse(), 'the same above and below');
  }
  paintWave(px, W, H, wave(118, 40, 20), 0, 1, false);
  assert.equal(column(px, 0)[H - 1], INK.high, 'the small one stands on its lower edge');
});

test('outside the track there is no waveform, and nothing is left of what was drawn before', function () {
  const px = new Uint32Array(W * H).fill(7);
  paintWave(px, W, H, wave(118, 40, 20), 97, 1, true);
  for (let x = 0; x < W; x++) assert.equal(column(px, x).some(Boolean), x < 3, 'column ' + x);
  paintWave(px, W, H, wave(118, 40, 20), -200, 1, true);
  assert.ok(!px.some(Boolean));
});

test('the pieces in view and the one that comes next are asked for, the one under the playhead first, each in a place of its own', function () {
  for (let x = 0; x < 20000; x += 37) {
    const p = pieces(x);
    assert.equal(p[0], Math.floor(x / 2048));
    assert.equal(new Set(p.map(function (i) { return ((i % 3) + 3) % 3; })).size, 3, 'at ' + x);
    for (const px of [x - 573, x + 1339]) assert.ok(p.indexOf(Math.floor(px / 2048)) >= 0, 'a gap at ' + px + ' with the playhead at ' + x);
  }
});

// ---- The page: a stand-in that counts what is done to it

class El {
  /** Called with everything that is drawn, and its colour, while a test looks. */
  static drawn: ((what: string, args: unknown[], color: string) => void) | null = null;
  children: El[] = []; style: { [k: string]: string } = {}; className = ''; attrs: { [k: string]: string } = {}; text = ''; writes = 0; width = 0; height = 0;
  constructor(public tag: string, private log: string[]) {}
  appendChild(e: El): void { this.children = this.children.filter(function (x) { return x !== e; }); this.children.push(e); }
  insertBefore(e: El, before: El): void { this.children = this.children.filter(function (x) { return x !== e; }); this.children.splice(this.children.indexOf(before), 0, e); }
  setAttribute(k: string, v: string): void { this.attrs[k] = v; this.log.push('attr'); }
  set textContent(v: string) { this.text = v; if (!v) this.children = []; this.writes++; this.log.push('text ' + this.className); }
  get textContent(): string { return this.text + this.children.map(function (c) { return c.textContent; }).join(' '); }
  getContext(): unknown {
    const log = this.log;
    return new Proxy({ canvas: this } as { [k: string]: unknown }, {
      get: function (o, k: string) {
        if (k in o) return o[k];
        if (k === 'createImageData') return function (w: number, h: number) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; };
        return function (...args: unknown[]) { if (k === 'clearRect') log.push('draw'); if (El.drawn) El.drawn(k, args, o.fillStyle as string); };
      },
      set: function (o, k: string, v) { o[k] = v; return true; },
    });
  }
  find(name: string): El { const all = this.all(); return all.filter(function (e) { return e.className === name; })[0]; }
  all(): El[] { return ([this] as El[]).concat(...this.children.map(function (c) { return c.all(); })); }
}
function page(): { el: El; panel: DeckPanel; log: string[] } {
  const log: string[] = [];
  (globalThis as unknown as { document: unknown }).document = { createElement: function (tag: string) { return new El(tag, log); } };
  const el = new El('div', log);
  return { el, panel: new DeckPanel(el as unknown as HTMLElement), log };
}
const FRAME = 1 / 60;

test('a card says what its player\'s display says', function () {
  const p = page(), title = Object.assign({}, TRACK, { title: 'A Title', artist: 'An Artist' }), k = MAP.chapters[1].fromBeat;
  p.panel.step([deck({ data: title, ms: at(k + 5) + 1, bpm: TRACK.bpm * 1.02, pitch: 2 }), deck({ n: 3, data: null, map: null, loaded: false, leads: false, playing: false, onAir: null, master: false })], FRAME);
  const [one, three] = p.el.children, said = function (e: El, name: string): string { return e.find(name).text; };
  assert.deepEqual(['n', 'title', 'artist', 'leads', 'air', 'master', 'time', 'bpm', 'pitch', 'bar', 'beat', 'chapter'].map(function (x) { return said(one, x); }),
    ['1', 'A Title', 'An Artist', 'LEADS', 'ON AIR', 'MASTER', clock(at(k + 5)), (TRACK.bpm * 1.02).toFixed(2), '+2.00%', (k / 4 + 2) + '.2', '○●○○', MAP.chapters[1].chapter.toUpperCase()]);
  assert.deepEqual([said(three, 'n'), said(three, 'title'), said(three, 'leads'), said(three, 'air'), said(three, 'master'), three.attrs['data-holds']], ['3', 'no track', '', '', '', 'none']);
});

test('the key, sync and the loop are on the card when there are any, and gone when there are none', function () {
  const p = page(), has = Object.assign({}, TRACK, { key: '8A' });
  const said = function (): string[] { return ['key', 'sync', 'loops'].map(function (x) { return p.el.children[0].find(x).text; }); };
  p.panel.step([deck({ data: has, synced: true, loop: { from: at(16), to: at(20) } })], 1);
  assert.deepEqual(said(), ['8A', 'SYNC', 'LOOP 4']);
  p.panel.step([deck({})], 1);
  assert.deepEqual(said(), ['', '', '']);
});

test('the loop and the cue point lie on both waveforms at their time, and are moved only when they are others', function () {
  const p = page(), long = TRACK.durationSec * 1000, d = deck({ loop: { from: 10000, to: 12000 }, cue: 4000 });
  p.panel.step([d], 1);
  const [large, small] = [p.el.children[0].find('strip'), p.el.children[0].find('whole')], unit = parseFloat(large.children[0].style.width) / 2048 * 0.15; // vh for a millisecond
  const near = function (a: string, b: number): void { assert.ok(Math.abs(parseFloat(a) - b) < 1e-6, a + ' for ' + b); };
  near(large.find('loop').style.left, 10000 * unit); near(large.find('loop').style.width, 2000 * unit); near(large.find('cue').style.left, 4000 * unit);
  near(small.find('loop').style.left, 1000000 / long); near(small.find('loop').style.width, 200000 / long); near(small.find('cue').style.left, 400000 / long);
  large.find('loop').style.left = 'mine';
  p.panel.step([Object.assign({}, d, { ms: 500 })], 1);
  assert.equal(large.find('loop').style.left, 'mine', 'written again, and it had not moved');
  p.panel.step([deck({})], 1);
  for (const on of [large, small]) assert.deepEqual([on.find('loop').style.display, on.find('cue').style.display], ['none', 'none']);
});

test('the places he marked are drawn in their colours, each at its time: letters for the hot cues, none for a memory point', function () {
  const cues = [{ ms: at(8), hot: 1, loopMs: null, color: '#ff1a00' }, { ms: at(16), hot: 8, loopMs: at(20), color: '#00e0ff' }, { ms: at(24), hot: 0, loopMs: null, color: '#ffc800' }];
  const p = page(), ink: { [k: string]: number[] } = {}, letters: string[] = [];
  El.drawn = function (k, args, color) { if (k === 'fillRect') (ink[color] = ink[color] || []).push(args[0] as number); if (k === 'moveTo') (ink[color] = ink[color] || []).push(args[0] as number + 17); if (k === 'fillText') letters.push(args[0] as string); };
  for (let i = 0; i < 6; i++) p.panel.step([deck({ data: Object.assign({}, TRACK, { cues }) })], FRAME);
  El.drawn = null;
  for (const c of cues) {
    const x = ink[c.color], large = c.ms * 0.15, small = c.ms / (TRACK.durationSec * 1000) * 1200;
    for (const want of [large, small]) assert.ok(x.some(function (v) { return Math.abs(v - want) <= 3; }), c.color + ' at ' + want + ' in ' + x);
  }
  assert.deepEqual(letters.filter(function (l) { return l.length === 1; }).sort(), ['A', 'H']);
});

test('off the air, no mixer, and not heard any more are three things', function () {
  for (const [more, want] of [[{ onAir: false }, 'OFF AIR'], [{ onAir: null }, ''], [{ heard: false }, 'NOT HEARD']] as [Partial<DeckShown>, string][]) {
    const p = page();
    p.panel.step([deck(more)], FRAME);
    assert.equal(p.el.children[0].find('air').text, want);
  }
});

/** The panel over `sec` seconds of decks that play from beat `from` on, at 60 frames a second: what was done to the page, frame by frame. */
function played(n: number, sec: number, from = 0): string[][] {
  const p = page(), out: string[][] = [];
  for (let i = 0; i < sec * 60; i++) {
    p.log.length = 0;
    p.panel.step(Array.from({ length: n }, function (_, j) { return deck({ n: j + 1, ms: at(from) + i * FRAME * 1000 }); }), FRAME);
    out.push(p.log.slice());
  }
  return out;
}

test('the waveform is drawn once: the whole track and three pieces as it comes, then a piece every 14 seconds, never two in a frame', function () {
  const f = played(2, 60), drawn = f.map(function (l) { return l.filter(function (x) { return x === 'draw'; }).length; }), sum = function (a: number[]): number { return a.reduce(function (s, x) { return s + x; }, 0); };
  assert.ok(Math.max(...drawn) <= 1, 'two in one frame');
  assert.equal(sum(drawn.slice(0, 20)), 2 * 3, 'the whole one and the first two pieces of each deck'); // (what lies before the track's beginning is no piece)
  assert.ok(sum(drawn.slice(20)) <= 2 * Math.ceil(60 / (2048 / 150)), sum(drawn.slice(20)) + ' in the minute after');
});

test('in most frames no word is written', function () {
  const f = played(2, 30, 40).slice(20), busy = f.filter(function (l) { return l.some(function (x) { return x !== 'draw'; }); }).length;
  assert.ok(busy < f.length * 0.15, busy + ' of ' + f.length + ' frames');
  const words = f.reduce(function (n, l) { return n + l.filter(function (x) { return x.indexOf('text') === 0; }).length; }, 0) / 2, beats = 30 * TRACK.bpm / 60;
  assert.ok(words < 4 * beats + 2 * 30 + 10, words + ' words in ' + beats + ' beats: only those that have changed'); // the bar and beat, its dots, two countdowns; the times
});

test('the waveform stands where the deck is: the sample of its time lies at the playhead', function () {
  const p = page();
  for (const k of [0, 33.5, 200]) {
    const d = deck({ ms: timeOf(TRACK.beats, k) });
    for (let i = 0; i < 6; i++) p.panel.step([d], FRAME);
    const strip = p.el.children[0].find('strip'), move = Number(/translate3d\((-?[\d.]+)vh/.exec(strip.style.transform)![1]), sample = d.ms * 150 / 1000;
    const on = strip.children.filter(function (c) { const left = parseFloat(c.style.left), w = parseFloat(c.style.width); return c.style.display === 'block' && left <= -move && left + w > -move; });
    assert.equal(on.length, 1, 'one piece under the playhead at beat ' + k);
    const px = (-move - parseFloat(on[0].style.left)) / (parseFloat(on[0].style.width) / 2048);
    assert.ok(Math.abs(px - sample % 2048) < 0.2, px + ' for ' + sample % 2048);
  }
});

test('another track on the deck: nothing of the old waveform stays, and the new one is drawn', function () {
  const p = page(), other = track('B');
  for (let i = 0; i < 6; i++) p.panel.step([deck({ ms: at(100) })], FRAME);
  const strip = p.el.children[0].find('strip');
  p.log.length = 0;
  const next = deck({ data: other, map: Object.assign({}, MAP), ms: 0 });
  p.panel.step([next], FRAME);
  assert.ok(strip.children.every(function (c) { return c.style.display === 'none'; }), 'an old piece is still there');
  for (let i = 0; i < 6; i++) p.panel.step([next], FRAME);
  assert.equal(p.log.filter(function (x) { return x === 'draw'; }).length, 3, 'the whole one and two pieces');
});

test('another track on the deck is named in that very frame', function () {
  const p = page();
  p.panel.step([deck({ ms: at(100) })], FRAME);
  p.panel.step([deck({ data: track('B'), map: Object.assign({}, MAP), ms: 0 })], FRAME);
  assert.equal(p.el.children[0].find('title').text, 'B');
  p.panel.step([deck({ data: null, map: null, loaded: false })], FRAME);
  assert.equal(p.el.children[0].find('title').text, 'no track');
});

test('while he loads another track the card keeps its place, without a word or a picture of the old one, and then the new one is there', function () {
  const p = page(), none = deck({ data: null, map: null, loaded: false }), named = deck({ data: null, map: null }), holds = function (): string { return p.el.children[0].attrs['data-holds']; };
  const title = function (): string { return p.el.children[0].find('title').text; };
  p.panel.step([none], FRAME);
  assert.equal(holds(), 'none', 'it has had no track yet');
  p.panel.step([deck({ ms: at(100) })], FRAME);
  assert.equal(holds(), 'track');
  for (let i = 0; i < 60; i++) { p.panel.step([i < 12 ? none : named], FRAME); assert.equal(holds(), 'soon', 'frame ' + i); }
  assert.equal(title(), 'no data yet');
  p.panel.step([deck({ data: track('B'), map: Object.assign({}, MAP), ms: 0 })], FRAME);
  assert.deepEqual([holds(), title()], ['track', 'B']);
  for (let i = 0; i < 7 * 60; i++) p.panel.step([none], FRAME);
  assert.deepEqual([holds(), title()], ['none', 'no track'], 'he has taken it out for good');
});

test('a track whose beat grid never comes is said to have none', function () {
  const p = page();
  for (let i = 0; i < 20 * 60; i++) p.panel.step([deck({ data: null, map: null })], FRAME);
  assert.equal(p.el.children[0].find('title').text, 'no beat grid');
});

test('a deck that was empty for an hour and is loaded now has its data on the way, not none', function () {
  const p = page();
  for (let i = 0; i < 3600; i++) p.panel.step([deck({ data: null, map: null, loaded: false })], 1);
  for (let i = 0; i < 60; i++) p.panel.step([deck({ data: null, map: null })], FRAME);
  assert.equal(p.el.children[0].find('title').text, 'no data yet');
});

// ---- Nothing that a deck sends stops the panel

/** A deck that sent this, and a healthy one beside it, played for a second: the page's cards, and what was said in the console. */
function beside(sent: unknown, sec = 1): { bad: El; good: El; said: string[] } {
  const p = page(), b = new Booth(), said: string[] = [], real = console.error;
  console.error = function (...a: unknown[]) { said.push(a.map(String).join(' ')); };
  try {
    b.load(1, sent as typeof TRACK, { playing: true, onAir: true, ms: at(40) });
    b.load(2, track('healthy'), { playing: true, onAir: true, ms: at(40) });
    b.run(sec, function () { p.panel.step(b.decks.shown(), FRAME); });
  } finally { console.error = real; }
  const [bad, good] = p.el.children, t = b.on[2].ms;
  assert.equal(p.el.children.length, 2);
  assert.equal(good.find('title').text, 'healthy');
  assert.equal(good.find('time').text, clock(t), 'the healthy deck goes on');
  assert.ok(Math.abs(parseFloat(/translate3d\((-?[\d.]+)vh/.exec(good.find('strip').style.transform)![1]) + t * 0.15 * parseFloat(good.find('strip').children[0].style.width) / 2048) < 0.1, 'and its waveform moves');
  return { bad, good, said };
}
const NAMED = { id: 'x|y|167', title: 'A Title', artist: 'An Artist' };

for (const [what, beats] of [['no beats', []], ['no word of beats', undefined], ['beats that are no list', 'none'], ['beats that are a number', 7], ['one beat', [{ ms: 0, bar: 1 }]], ['beats that are nothing', [null, null, null]], ['beats without a time', TRACK.beats.map(function () { return { bar: 1 }; })], ['beats whose times are no numbers', TRACK.beats.map(function (b) { return { ms: b.ms % 2 ? null : { toString: null }, bar: b.bar }; })]] as [string, unknown][]) {
  test('a track with ' + what + ' is a card with its name, and the deck beside it goes on', function () {
    const { bad, said } = beside(Object.assign({}, TRACK, NAMED, { beats }));
    assert.deepEqual([bad.find('title').text, bad.find('artist').text, bad.attrs['data-holds']], ['A Title', 'no beat grid', 'none']);
    assert.equal(said.length, 1, said.join('\n'));
  });
}

const short = function (n: number): object { const w = TRACK.wave!; return { low: w.low.slice(0, n), mid: w.mid.slice(0, n), high: w.high.slice(0, n), perSecond: 150 }; };
for (const [what, more] of [
  ['no waveform', { wave: null }], ['no word of a waveform', { wave: undefined }], ['a waveform shorter than the track', { wave: short(900) }], ['a waveform with nothing in it', { wave: short(0) }],
  ['a waveform without its highs', { wave: { low: TRACK.wave!.low, mid: TRACK.wave!.mid, perSecond: 150 } }], ['bands of different lengths', { wave: Object.assign({}, TRACK.wave, { mid: TRACK.wave!.mid.slice(0, 10) }) }],
  ['a waveform with no word of its pace', { wave: Object.assign({}, TRACK.wave, { perSecond: undefined }) }], ['a waveform that is no waveform', { wave: 'x' }],
  ['phrases past the end', { phrases: { mood: 'high', endBeat: 99999, items: [{ beat: 0, kind: 'Intro', fill: false }, { beat: 50000, kind: 'Chorus', fill: false }] } }], ['phrases that are no list', { phrases: { mood: 'high', endBeat: 1, items: 7 } }],
  ['a length of 0', { durationSec: 0 }], ['no length', { durationSec: undefined }], ['no name', { title: undefined, artist: undefined }], ['a name that is no text', { title: 7, artist: {} }], ['no tempo', { bpm: undefined }],
  ['cues that are no list', { cues: 7 }], ['a cue without a colour', { cues: [{ ms: at(41), hot: 1, loopMs: null }] }], ['a cue without a time', { cues: [{ hot: 1, loopMs: null, color: '#ff0000' }] }], ['no key', { key: null, cues: null }],
  ['beats that all come at once', { beats: TRACK.beats.map(function () { return { ms: 0, bar: 1 }; }) }],
] as [string, object][]) {
  test('a track with ' + what + ' stops nothing: no fault is said more than once, and no word is NaN or undefined', function () {
    const { bad, said } = beside(Object.assign({}, TRACK, NAMED, more), 2);
    assert.ok(said.length <= 1, said.length + ' times: ' + said[0]);
    const words = bad.all().map(function (e) { return e.text; }).join(' ');
    assert.ok(!/NaN|undefined|null|object/.test(words), words);
  });
}

for (const part of ['wave', 'cues']) test('a card whose drawing fails (its ' + part + ') is the only one that stops: it keeps its name, the fault is said once, and its next track is drawn', function () {
  const p = page(), said: string[] = [], real = console.error, trap = Object.assign({}, TRACK, { title: 'A Title' });
  Object.defineProperty(trap, part, { get: function () { throw new Error('a fault nobody thought of'); } });
  console.error = function (...a: unknown[]) { said.push(a.map(String).join(' ')); };
  try {
    for (let i = 0; i < 120; i++) p.panel.step([deck({ data: trap, title: 'A Title', ms: at(40) + i * 16 }), deck({ n: 2, ms: at(40) + i * 16 })], FRAME);
    const [one, two] = p.el.children;
    assert.equal(said.length, 1, said.join('\n'));
    assert.match(said[0], /deck 1.*a fault nobody thought of/);
    assert.deepEqual([one.find('title').text, one.attrs['data-holds']], ['A Title', 'none']);
    assert.equal(two.find('time').text, clock(at(40) + 119 * 16));
    for (let i = 0; i < 10; i++) p.panel.step([deck({}), deck({ n: 2 })], FRAME);
    assert.equal(one.attrs['data-holds'], 'track');
    assert.equal(one.find('whole').children[0].style.display, 'block');
  } finally { console.error = real; }
});

test('a new title never stands over the old track\'s waveform, however many decks load in one frame', function () {
  const p = page(), four = [1, 2, 3, 4];
  for (let i = 0; i < 20; i++) p.panel.step(four.map(function (n) { return deck({ n, ms: at(100) }); }), FRAME);
  /** Whose waveforms are to be seen on a card. */
  const seen = function (c: El): number { return c.find('strip').children.concat(c.find('whole').children[0]).filter(function (e) { return e.tag === 'canvas' && e.style.display === 'block'; }).length; };
  for (const c of p.el.children) assert.ok(seen(c) >= 3, 'the old ones are drawn');
  const drawn = four.map(function () { return 0; }), next = four.map(function (n) { return deck({ n, data: track('B'), title: 'B', map: Object.assign({}, MAP), ms: at(4) }); });
  for (let i = 0; i < 20; i++) {
    p.log.length = 0;
    p.panel.step(next, FRAME);
    const draws = p.log.filter(function (x) { return x === 'draw'; }).length;
    assert.ok(draws <= 1, draws + ' drawings in frame ' + i);
    p.el.children.forEach(function (c, k) {
      assert.equal(c.find('title').text, 'B', 'frame ' + i);
      assert.ok(seen(c) <= drawn[k] + draws, 'frame ' + i + ', deck ' + (k + 1) + ': an old waveform under the new title');
      drawn[k] = seen(c);
    });
  }
  assert.ok(drawn.every(function (n) { return n >= 3; }), 'and all the new ones come: ' + drawn);
});

test('a deck that comes or goes leaves the other cards as they are', function () {
  const p = page();
  p.panel.step([deck({ n: 2 })], FRAME);
  const two = p.el.children[0];
  p.panel.step([deck({ n: 1 }), deck({ n: 2 })], FRAME);
  assert.equal(p.el.children[1], two);
  p.panel.step([deck({ n: 2 })], FRAME);
  assert.deepEqual(p.el.children, [two]);
});

test('a track without a waveform is shown for what is known of it', function () {
  const p = page();
  for (let i = 0; i < 30; i++) p.panel.step([deck({ ms: 20000 + i * 16, data: Object.assign({}, TRACK, { wave: null }) })], FRAME);
  assert.deepEqual([p.el.children[0].find('title').text, p.el.children[0].find('time').text], [TRACK.title, '0:20']);
});
