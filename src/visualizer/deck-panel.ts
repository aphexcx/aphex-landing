// The decks in the stats overlay, each as its own player's display has it: the track, its time and tempo, what the deck is
// doing, and its waveform in the three bands' colours; and on the waveform what only this show knows: the chapters of the
// track's map, and the lines of 32 beats on which something happens.
//
// The picture's frame rate comes first. The whole track's waveform is drawn once, when the track comes. Of the large one there
// are three pieces of fourteen seconds, each drawn once, before it comes into view, and never two in one frame. In between a frame
// moves what is drawn (a transform, which the compositor does), and the words are written when one of them has changed.
//
// All of it is laid out in shares of the window's height (vh): the same on every screen, and nothing to work out when it changes.

import { Chapter } from './story';
import { beatAt, DeckShown, Loop, timeOf } from './story/decks';
import { linesOf } from './story/lines';
import { Cue, TrackAnalysis } from './story/map';

export const COLORS: { [c in Chapter]: string } = {
  intro: '#5f7488', groove: '#1f9d5b', breakdown: '#7657f0', build: '#e39a12', drop: '#f0322b', peak: '#ea4aa0', outro: '#5f7488',
};

type Wave = NonNullable<TrackAnalysis['wave']>;

// ---- What a card says ----

/** Minutes and seconds, as a player counts them. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
}

/** The pitch as a player writes it; empty when it is not told. */
export function pitch(p: number | null): string {
  if (p === null) return '';
  const t = Math.abs(p).toFixed(2);
  return (t === '0.00' ? '±' : p < 0 ? '−' : '+') + t + '%';
}

/** The bar a beat is in, as corrections.json counts them: 1 is the first with a downbeat, a pickup before it is 0. And which beat of it, 0 to 3. */
export function barOf(beats: TrackAnalysis['beats'], at: number): { bar: number; beat: number } {
  const first = beats.findIndex(function (b) { return b.bar === 1; }), k = Math.floor(at) - Math.max(0, first);
  return { bar: Math.floor(k / 4) + 1, beat: ((k % 4) + 4) % 4 };
}

/** How long a loop is, in beats: 4, or 1/2. A shorter one has no number: its edges are known to about 33 ms each. */
export function loopText(beats: TrackAnalysis['beats'], l: Loop): string {
  const n = beats.length > 1 ? beatAt(beats, l.to) - beatAt(beats, l.from) : 0;
  return 'LOOP' + (n >= 0.75 ? ' ' + Math.round(n) : n >= 0.375 ? ' 1/2' : '');
}

/** Where the show has the track: its chapter, in how many beats the next accent falls (on the next of its `lines`), and what comes after the chapter and when. */
export function told(d: DeckShown, lines: number[]): { chapter: Chapter; accent: string; next: string } | null {
  if (!d.data || !d.map) return null;
  const at = beatAt(d.data.beats, d.ms), all = d.map.chapters, i = Math.max(0, all.filter(function (c) { return c.fromBeat <= at; }).length - 1);
  const line = lines.filter(function (b) { return b > at; })[0], to = Math.max(0, Math.ceil(all[i].toBeat - at));
  return { chapter: all[i].chapter, accent: line === undefined ? '' : 'accent in ' + Math.ceil(line - at), next: (i + 1 < all.length ? all[i + 1].chapter : 'end') + ' in ' + to };
}

// ---- The waveform ----

/** How tall each band stands against the lowest, as the players draw them. */
const BAND = { low: 1, mid: 0.8, high: 0.5 };
/** The bytes of a waveform go to about this; and where a column is the mean of many samples, to this. */
const FULL = 118, MEAN = 74;
const ink = function (r: number, g: number, b: number): number { return (255 << 24 | b << 16 | g << 8 | r) >>> 0; };
export const INK = { low: ink(38, 92, 235), both: ink(176, 112, 44), mid: ink(244, 172, 62), high: ink(255, 255, 255) };

/** How loud a band is over the samples from `a` until `b`: 1 is as loud as it gets. */
function loud(band: Uint8Array, a: number, b: number): number {
  let v = 0;
  for (let i = Math.max(0, a); i < b && i < band.length; i++) v += band[i];
  return v / (b - a) / (b - a > 4 ? MEAN : FULL);
}

/**
 * The waveform into w x h pixels, a column for every `per` samples from sample `from` on: round its middle (`mirror`), or
 * standing on the lower edge.
 */
export function paintWave(px: Uint32Array, w: number, h: number, wave: Wave, from: number, per: number, mirror: boolean): void {
  px.fill(0);
  const room = mirror ? Math.floor(h / 2) : h;
  for (let x = 0; x < w; x++) {
    const a = Math.floor(from + x * per), b = Math.max(a + 1, Math.floor(from + (x + 1) * per));
    if (b <= 0 || a >= wave.low.length) continue;
    const of = function (band: Uint8Array, k: number): number { return Math.min(room, Math.round(loud(band, a, b) * k * room)); };
    const low = of(wave.low, BAND.low), mid = of(wave.mid, BAND.mid), high = of(wave.high, BAND.high), both = Math.min(low, mid), most = Math.max(low, mid, high);
    for (let y = 0; y < most; y++) {
      const c = y < high ? INK.high : y < both ? INK.both : mid > low ? INK.mid : INK.low;
      px[((mirror ? room : h) - 1 - y) * w + x] = c;
      if (mirror) px[(room + y) * w + x] = c;
    }
  }
}

/** A piece of the large waveform, in its canvas's pixels: one to a sample across. */
const PIECE = 2048, STRIP = 40, WAVE = 160, TALL = STRIP + WAVE;
/** The large waveform's height on the screen (vh; index.html has it too), and what a pixel of a piece is there. */
const ZOOM = 9.2, VH = ZOOM / TALL;
/** Where the playhead stands across it: what comes is worth more than what was. */
const HEAD = 0.3;
/** A card is no wider than this (vh; index.html has it too): so two pieces cover it, and the third is ready before it comes. */
const CARD = 88;
const PIECES = 3;
/** The whole track's waveform, in its canvas's pixels. */
const WHOLE_W = 1200, WHOLE_H = 64, WHOLE_STRIP = 14;

/** Which pieces a deck at sample `at` needs, the first one first: those in view, and the one that comes next. */
export function pieces(at: number): number[] {
  const on = Math.floor(at / PIECE), first = Math.floor((at - HEAD * CARD / VH) / PIECE), out = [on];
  for (let i = first; i < first + PIECES; i++) if (i !== on) out.push(i);
  return out;
}

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d')!;
}

const FONT = '700 *px -apple-system, "Helvetica Neue", sans-serif';
let sheet: { image: ImageData; px: Uint32Array } | null = null; // one for all the pieces: 1.3 MB
function drawPiece(g: CanvasRenderingContext2D, d: DeckShown, lines: number[], nth: number): void {
  const data = d.data!, w = data.wave!, from = nth * PIECE, x = function (ms: number): number { return ms * w.perSecond / 1000 - from; };
  if (!sheet) { const image = g.createImageData(PIECE, WAVE); sheet = { image, px: new Uint32Array(image.data.buffer) }; }
  paintWave(sheet.px, PIECE, WAVE, w, from, 1, true);
  g.clearRect(0, 0, PIECE, TALL);
  g.putImageData(sheet.image, 0, STRIP);
  if (!d.map) return;
  g.globalCompositeOperation = 'destination-over'; // the chapter's colour lies behind the waveform
  const seen = d.map.chapters.map(function (c) { return { c, a: x(timeOf(data.beats, c.fromBeat)), b: x(timeOf(data.beats, c.toBeat)) }; }).filter(function (s) { return s.b > 0 && s.a < PIECE; });
  g.globalAlpha = 0.3;
  for (const s of seen) { g.fillStyle = COLORS[s.c.chapter]; g.fillRect(s.a, STRIP, s.b - s.a, WAVE); }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  for (const s of seen) { g.fillStyle = COLORS[s.c.chapter]; g.fillRect(s.a, 0, s.b - s.a, STRIP); }
  data.beats.forEach(function (b) {
    const at = Math.round(x(b.ms));
    if (at < -4 || at > PIECE + 4) return;
    const bar = b.bar === 1, tall = bar ? 18 : 9;
    g.fillStyle = bar ? '#ff4a3d' : 'rgba(255,255,255,0.75)';
    g.fillRect(at - 1, STRIP, bar ? 4 : 2, tall);
    g.fillRect(at - 1, TALL - tall, bar ? 4 : 2, tall);
  });
  g.font = FONT.replace('*', '35');
  g.textBaseline = 'middle';
  const name = function (at: number, text: string): void { g.fillStyle = '#fff'; g.fillText(text.toUpperCase(), at + 12, STRIP / 2 + 1); };
  for (const s of seen) if (s.a > -400) name(s.a, s.c.chapter);
  // The lines: the strongest thing on it; and each says the chapter again, for a long one's name is far behind
  for (const l of lines) {
    const at = Math.round(x(timeOf(data.beats, l)));
    if (at < -400 || at > PIECE + 8) continue;
    g.fillStyle = '#fff';
    g.fillRect(at - 3, 0, 6, TALL);
    const c = d.map.chapters.filter(function (y) { return y.fromBeat <= l && l < y.toBeat; })[0];
    if (c && l - c.fromBeat >= 4) name(at, c.chapter);
  }
  g.font = FONT.replace('*', '40');
  drawCues(g, data.cues || [], x);
}

/** The places he marked: a hot cue is a line with its letter, a memory point a small triangle, a saved loop lies along the lower edge. */
function drawCues(g: CanvasRenderingContext2D, cues: Cue[], x: (ms: number) => number): void {
  for (const c of cues.slice().sort(function (a, b) { return a.hot - b.hot; })) { // (a hot cue over a memory point in the same place)
    const at = Math.round(x(c.ms)), end = c.loopMs === null ? at : Math.round(x(c.loopMs));
    if (end < -40 || at > PIECE + 40) continue;
    g.fillStyle = c.color;
    if (end > at) { g.globalAlpha = 0.6; g.fillRect(at, TALL - 14, end - at, 14); g.globalAlpha = 1; }
    if (!c.hot) { g.beginPath(); g.moveTo(at - 17, TALL); g.lineTo(at + 17, TALL); g.lineTo(at, TALL - 29); g.fill(); continue; }
    g.fillRect(at - 2, STRIP, 5, WAVE);
    g.fillRect(at - 2, TALL - 48, 44, 48);
    const [r, gr, b] = [1, 3, 5].map(function (i) { return parseInt(c.color.slice(i, i + 2), 16); });
    g.fillStyle = 0.3 * r + 0.59 * gr + 0.11 * b > 110 ? '#000' : '#fff';
    g.fillText(String.fromCharCode(64 + c.hot), at + 7, TALL - 22);
  }
}

function drawWhole(g: CanvasRenderingContext2D, d: DeckShown, lines: number[]): void {
  const data = d.data!, w = data.wave, long = lengthOf(data);
  g.clearRect(0, 0, WHOLE_W, WHOLE_H);
  if (w) {
    const image = g.createImageData(WHOLE_W, WHOLE_H - WHOLE_STRIP - 2);
    paintWave(new Uint32Array(image.data.buffer), WHOLE_W, image.height, w, 0, long * w.perSecond / 1000 / WHOLE_W, false);
    g.putImageData(image, 0, WHOLE_STRIP + 2);
  }
  if (!d.map) return;
  const x = function (beat: number): number { return timeOf(data.beats, beat) / long * WHOLE_W; };
  d.map.chapters.forEach(function (c, i) {
    const a = i ? x(c.fromBeat) : 0, b = i + 1 < d.map!.chapters.length ? x(c.toBeat) : WHOLE_W;
    g.fillStyle = COLORS[c.chapter];
    g.fillRect(a, 0, b - a - 1, WHOLE_STRIP);
    g.globalAlpha = 0.3;
    g.globalCompositeOperation = 'destination-over';
    g.fillRect(a, WHOLE_STRIP, b - a - 1, WHOLE_H - WHOLE_STRIP);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  });
  g.fillStyle = 'rgba(255,255,255,0.85)';
  for (const l of lines) g.fillRect(Math.round(x(l)), 0, 2, WHOLE_STRIP + 7);
  for (const c of data.cues || []) { g.fillStyle = c.color; g.fillRect(Math.round(c.ms / long * WHOLE_W) - 2, WHOLE_H - (c.hot ? 28 : 13), 5, c.hot ? 28 : 13); }
}

/** The track's length (ms): never shorter than its grid. */
function lengthOf(a: TrackAnalysis): number { return Math.max(1, a.durationSec * 1000 || 0, a.beats[a.beats.length - 1].ms || 0); }

// ---- The cards ----

function add(to: HTMLElement, name: string, tag = 'div'): HTMLElement {
  const e = document.createElement(tag);
  e.className = name;
  to.appendChild(e);
  return e;
}

/** The words of a card are looked at this often (seconds), and when a beat of its track begins. */
const WRITE_SEC = 0.25;
/** Between two tracks a deck says for a moment that it has none, and the next one's data comes up to a second later: its card keeps its place for this long (seconds). */
const HOLD_SEC = 5;
/** The bridge tells nothing of a track before it has the beat grid: after this long there is none (seconds). */
const GRID_SEC = 15;

class Card {
  readonly el = document.createElement('div');
  private words: { [name: string]: HTMLElement } = {};
  private was: { [name: string]: string } = {};
  private strip: HTMLElement;
  private large: { g: CanvasRenderingContext2D; nth: number }[] = [];
  private whole: CanvasRenderingContext2D;
  private at: HTMLElement;
  private gone: HTMLElement;
  /** The loop and the cue point, on the large waveform and on the small one. */
  private marks: { loop: HTMLElement; cue: HTMLElement }[] = [];
  /** The track it is about, as it was told last (its parts come one by one); and the one that is drawn. */
  private about: unknown = null;
  private lines: number[] = [];
  private drawn: unknown = null;
  private failed: unknown = null;
  private said: unknown;
  private since = Infinity;
  /** How long it has been without a track's data, and whether it ever had any; and how long it has held a track without. */
  private bare = 0;
  private had = false;
  private waits = 0;
  private beat = NaN;

  constructor(readonly n: number) {
    this.el.className = 'deck';
    const head = add(this.el, 'head'), name = add(head, 'name'), row = add(this.el, 'row');
    head.insertBefore(this.word(head, 'n'), name);
    this.word(name, 'title');
    const under = add(name, 'under');
    this.word(under, 'artist');
    const flags = add(under, 'flags');
    for (const f of ['leads', 'air', 'loops', 'master', 'sync']) this.word(flags, f);
    for (const f of ['play', 'time', 'left', 'bpm', 'pitch', 'key', 'bar', 'beat']) this.word(row, f);
    const told = add(this.el, 'row told');
    for (const f of ['chapter', 'accent', 'next']) this.word(told, f);
    const zoom = add(this.el, 'zoom'), whole = add(this.el, 'whole');
    this.strip = add(zoom, 'strip');
    this.strip.style.left = HEAD * 100 + '%';
    add(zoom, 'now').style.left = HEAD * 100 + '%';
    for (let i = 0; i < PIECES; i++) {
      const g = canvas(PIECE, TALL);
      g.canvas.style.width = PIECE * VH + 'vh';
      this.strip.appendChild(g.canvas);
      this.large.push({ g, nth: NaN });
    }
    this.whole = canvas(WHOLE_W, WHOLE_H);
    whole.appendChild(this.whole.canvas);
    this.gone = add(whole, 'gone');
    this.at = add(whole, 'at');
    for (const on of [this.strip, whole]) this.marks.push({ loop: add(on, 'loop'), cue: add(on, 'cue') });
    this.write('n', String(n));
  }

  private word(to: HTMLElement, name: string): HTMLElement { return this.words[name] = add(to, name, 'span'); }

  /** Only what has changed touches the page. */
  private write(name: string, text: string): boolean {
    if (this.was[name] === text) return false;
    this.was[name] = text;
    this.words[name].textContent = text;
    return true;
  }
  private kind(name: string, value: string): void {
    if (this.was['.' + name] === value) return;
    this.was['.' + name] = value;
    this.el.setAttribute('data-' + name, value);
  }

  /** Puts the loop and the cue point where they are, when one of them has moved. */
  private mark(d: DeckShown): void {
    const t = d.data, w = t && t.wave, loop = w ? d.loop : null, cue = w ? d.cue : NaN, long = t ? lengthOf(t) : 1;
    const now = [loop && loop.from, loop && loop.to, cue, long].join();
    if (this.was.marks === now) return;
    this.was.marks = now;
    this.marks.forEach(function (m, small) {
      const at = function (ms: number): string { return small ? ms / long * 100 + '%' : ms * w!.perSecond / 1000 * VH + 'vh'; };
      m.loop.style.display = loop ? 'block' : 'none';
      if (loop) { m.loop.style.left = at(loop.from); m.loop.style.width = at(loop.to - loop.from); }
      m.cue.style.display = cue === cue ? 'block' : 'none';
      if (cue === cue) m.cue.style.left = at(cue);
    });
  }

  /** The card could not be drawn: said once for a track, and from then on that track is a name here and no more. */
  fault(d: DeckShown, why: unknown): void {
    if (this.said !== d.data) console.error('the stats cannot show the track on deck ' + this.n + ': ' + String(why));
    this.said = this.failed = d.data;
  }

  /** Nothing of the track before is to be seen any more. */
  private blank(): void {
    this.large.forEach(function (p) { p.nth = NaN; p.g.canvas.style.display = 'none'; });
    this.whole.canvas.style.display = 'none';
    this.drawn = null;
  }

  /** One frame. `free`: nothing has been drawn in this frame yet; the answer: something was. */
  step(d: DeckShown, dt: number, free: boolean): boolean {
    if (d.data && d.data === this.failed) d = Object.assign({}, d, { data: null, map: null, lack: 'cannot be shown' });
    const t = d.data, key = d.map || t, beat = t ? Math.floor(beatAt(t.beats, d.ms)) : NaN;
    this.since += dt;
    if (t) { this.had = true; this.bare = 0; } else this.bare += dt;
    if (t || !d.loaded) this.waits = 0; else this.waits += dt;
    if (this.since > WRITE_SEC || key !== this.about || (beat === beat && beat !== this.beat)) {
      if (key !== this.about) { // the old waveform goes with the old name, at once: the new one waits for its turn to be drawn
        this.blank();
        this.lines = t && d.map ? linesOf(t, d.map) : [];
      }
      this.since = 0; this.about = key; this.beat = beat;
      this.say(d);
    }
    if (!t) return false;
    let drew = false;
    if (key !== this.drawn) {
      if (!free) return false; // (in the next frame, or the one after)
      this.drawn = key;
      this.whole.canvas.style.display = 'block';
      drawWhole(this.whole, d, this.lines);
      drew = true;
    }
    const w = t.wave;
    if (w) {
      const at = d.ms * w.perSecond / 1000;
      this.strip.style.transform = 'translate3d(' + (-at * VH).toFixed(3) + 'vh,0,0)';
      if (free && !drew) {
        const nth = pieces(at).filter((i) => i >= 0 && i * PIECE < w.low.length && this.large[i % PIECES].nth !== i)[0];
        if (nth !== undefined) {
          const p = this.large[nth % PIECES];
          drawPiece(p.g, d, this.lines, nth);
          p.nth = nth;
          p.g.canvas.style.left = nth * PIECE * VH + 'vh';
          p.g.canvas.style.display = 'block';
          drew = true;
        }
      }
    }
    const done = Math.max(0, Math.min(1, d.ms / lengthOf(t)));
    this.at.style.transform = 'translate3d(' + (done * 99.6).toFixed(3) + '%,0,0)'; // (at the track's end it is still seen)
    this.gone.style.transform = 'scaleX(' + done.toFixed(5) + ')';
    return drew;
  }

  private say(d: DeckShown): void {
    const t = d.data;
    const lack = d.loaded && !d.title && this.waits >= GRID_SEC ? 'no beat grid' : d.lack;
    this.kind('holds', t ? 'track' : this.had && !d.title && this.bare < HOLD_SEC ? 'soon' : 'none');
    this.kind('leads', String(d.leads));
    this.kind('heard', String(d.heard));
    this.write('title', d.title || (t ? 'no title' : lack));
    this.write('artist', t ? d.artist : d.title && lack);
    this.write('leads', d.leads ? 'LEADS' : '');
    this.write('air', !d.loaded ? '' : !d.heard ? 'NOT HEARD' : d.onAir === null ? '' : d.onAir ? 'ON AIR' : 'OFF AIR');
    this.kind('air', String(d.heard && d.onAir === true));
    this.write('master', d.master ? 'MASTER' : '');
    this.write('sync', d.synced ? 'SYNC' : '');
    this.write('loops', d.loop && t ? loopText(t.beats, d.loop) : '');
    this.mark(d);
    this.kind('plays', String(d.playing));
    this.write('play', d.playing ? '▶\uFE0E' : '❚❚');
    if (!t) return;
    this.write('time', clock(d.ms));
    this.write('left', '−' + clock(Math.max(0, lengthOf(t) - d.ms)));
    this.write('bpm', d.bpm > 0 ? d.bpm.toFixed(2) : '');
    this.write('pitch', pitch(d.pitch));
    this.write('key', t.key || '');
    const b = barOf(t.beats, beatAt(t.beats, d.ms)), s = told(d, this.lines);
    this.write('bar', b.bar + '.' + (b.beat + 1)); // as a player writes it
    this.write('beat', '○○○○'.slice(0, b.beat) + '●' + '○○○○'.slice(b.beat + 1));
    if (this.write('chapter', s ? s.chapter.toUpperCase() : '') && s) this.words.chapter.style.background = COLORS[s.chapter];
    this.write('accent', s ? s.accent : '');
    this.write('next', s ? s.next : '');
  }
}

export class DeckPanel {
  private cards: Card[] = [];
  /** `el`: where the cards stand side by side, as the decks do. */
  constructor(private el: HTMLElement) {}

  /** Once a frame while the overlay is up, after the picture is drawn. */
  step(decks: DeckShown[], dt: number): void {
    if (this.cards.map(function (c) { return c.n; }).join() !== decks.map(function (d) { return d.n; }).join()) {
      this.cards = decks.map((d) => this.cards.filter(function (c) { return c.n === d.n; })[0] || new Card(d.n));
      this.el.textContent = '';
      this.cards.forEach((c) => { this.el.appendChild(c.el); });
    }
    let free = true;
    decks.forEach((d, i) => { // each card for itself: whatever one meets, the others go on
      try { if (this.cards[i].step(d, dt, free)) free = false; } catch (e) { this.cards[i].fault(d, e); }
    });
  }
}
