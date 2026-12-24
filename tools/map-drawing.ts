// Draws a track's map (src/visualizer/story/map.ts) as an SVG, for eyes: one big picture of a track, and one sheet
// of many. tools/map-picture.mjs writes the files.
//
// How to read one: the coloured blocks are the chapters; a white column is a drop. A boundary's line is solid where
// the map is sure, dashed amber where it is half sure, dotted red with a question mark where it guesses.

import { Correction, MapChapter, readCorrection, sameTrack, TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { Chapter } from '../src/visualizer/story';

export interface Track { a: TrackAnalysis; m: TrackMap; nr: number }

/** Told apart by every eye, side by side on the dark ground (checked); a drop is white. */
export const COLOR: Record<Chapter, string> = {
  intro: '#9887ef', groove: '#0aac23', breakdown: '#338ced', build: '#d28e05', drop: '#ffffff', peak: '#e24d8b', outro: '#8a8f98',
};
const GROUND = '#101114', INK = '#f2f2f2', SOFT = '#a4a8b0', LINE = '#33363d';
const BAND = { low: '#2456e0', mid: '#e8963c', high: '#ffffff' }; // as a CDJ-3000 draws them
const SURE = 0.75, HALF = 0.45; // below SURE a boundary is marked, below HALF it is a guess

const W = 2400, LEFT = 150, RIGHT = 40;
const NARROW = 80; // a block this wide or less has no room for its bar and its minute

export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
}
/** The bar a beat is in, counted as a correction counts them: bar 1 is the first downbeat. */
export function barOf(a: TrackAnalysis, beat: number): number {
  let n = 0;
  for (let i = 0; i <= beat && i < a.beats.length; i++) if (a.beats[i].bar === 1) n++;
  return Math.max(1, n);
}
/** From a place in the track to a place in the picture. */
export function scaleOf(a: TrackAnalysis, longestMs = lengthOf(a)): (ms: number) => number {
  return function (ms) { return LEFT + Math.max(0, Math.min(ms, longestMs)) / longestMs * (W - LEFT - RIGHT); };
}
function lengthOf(a: TrackAnalysis): number {
  return Math.max(1000, a.durationSec * 1000, a.beats.length ? a.beats[a.beats.length - 1].ms : 0);
}
/** Where a beat lies; the track's first chapter begins with the track, its last one ends with it. */
function msAt(a: TrackAnalysis, beat: number): number {
  if (beat <= 0) return 0;
  if (!a.beats.length) return beat * 60000 / (a.bpm || 120);
  return beat < a.beats.length ? a.beats[beat].ms : lengthOf(a);
}

function esc(s: string): string { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function n1(x: number): string { return String(Math.round(x * 10) / 10); }
function text(x: number, y: number, size: number, s: string, o: { fill?: string; bold?: boolean; anchor?: string; more?: string } = {}): string {
  return `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" fill="${o.fill || INK}"${o.bold ? ' font-weight="700"' : ''}${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.more || ''}>${esc(s)}</text>`;
}
function rect(x: number, y: number, w: number, h: number, fill: string, more = ''): string {
  return `<rect${more} x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(0.5, w))}" height="${n1(h)}" fill="${fill}"/>`;
}
function svgOf(h: number, body: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${n1(h)}" viewBox="0 0 ${W} ${n1(h)}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">${rect(0, 0, W, h, GROUND)}${body.join('')}</svg>`;
}

/** The three bands around a middle line, the lows at the back as the deck draws them. */
function wave(a: TrackAnalysis, x: (ms: number) => number, mid: number, half: number): string {
  const w = a.wave;
  if (!w || !w.low.length) return text(x(0) + 20, mid + 8, 24, 'no waveform', { fill: SOFT });
  const from = Math.floor(x(0)), to = Math.ceil(x(w.low.length / w.perSecond * 1000)), per = w.low.length / (to - from);
  return (['low', 'mid', 'high'] as ('low' | 'mid' | 'high')[]).map(function (k) {
    const d = w[k], up: string[] = [], down: string[] = [];
    for (let px = from; px < to; px++) {
      let sum = 0, top = 0, n = 0;
      for (let i = Math.floor((px - from) * per); i < Math.max(Math.floor((px - from) * per) + 1, (px - from + 1) * per); i++) { sum += d[i] || 0; top = Math.max(top, d[i] || 0); n++; }
      const v = (0.5 * top + 0.5 * sum / n) / 127 * half * (k === 'low' ? 1 : k === 'mid' ? 0.72 : 0.5);
      up.push(`${px} ${n1(mid - v)}`); down.unshift(`${px} ${n1(mid + v)}`);
    }
    return `<path d="M${up.concat(down).join('L')}Z" fill="${BAND[k]}"${k === 'high' ? ' fill-opacity="0.9"' : ''}/>`;
  }).join('');
}

/** A chapter's block, with its name as large as fits. */
function block(c: MapChapter, x0: number, x1: number, y: number, h: number, size: number, under: string[]): string {
  const w = x1 - x0, name = c.chapter.toUpperCase(), ink = '#101114';
  const fit = Math.min(size, (w - 12) / (name.length * 0.74));
  let s = rect(x0, y, w - 2, h, COLOR[c.chapter], ` class="chapter" data-chapter="${c.chapter}" rx="4"`);
  const small = Math.max(13, size * 0.55), wide = under.length && w > NARROW;
  if (fit >= 11) {
    s += text(x0 + w / 2 - 1, y + (wide ? h * 0.42 : h / 2 + fit * 0.36), Math.floor(fit), name, { fill: ink, bold: true, anchor: 'middle' });
    if (wide) under.forEach(function (u, i) { s += text(x0 + w / 2 - 1, y + h * 0.42 + small * 1.2 * (i + 1), Math.floor(small), u, { fill: ink, anchor: 'middle' }); });
  } else if (h > 90 && w > 20) { // too narrow: the name stands upright
    const up = Math.floor(Math.min(20, w - 8, (h - 8) / (name.length * 0.74))), cx = n1(x0 + w / 2 - 1 + up * 0.36), cy = n1(y + h / 2);
    s += text(Number(cx), Number(cy), up, name, { fill: ink, bold: true, anchor: 'middle', more: ` transform="rotate(-90 ${cx} ${cy})"` });
  }
  return s;
}

/** The line where a chapter begins, by how sure it is. */
function edge(c: MapChapter, x: number, y0: number, y1: number, thick: number): string {
  const sure = c.confidence >= SURE, half = c.confidence >= HALF, col = sure ? INK : half ? '#ffc247' : '#ff5d5d';
  const dash = sure ? '' : half ? ` stroke-dasharray="${thick * 5} ${thick * 3}"` : ` stroke-dasharray="${thick} ${thick * 1.6}"`;
  return `<path${sure ? '' : ` class="doubt ${half ? 'half' : 'guess'}"`} d="M${n1(x)} ${n1(y0)}V${n1(y1)}" stroke="${col}" stroke-width="${thick}"${dash} fill="none"/>`;
}

/** The first of some rows in which a box from x0 to x1 touches nothing. It is taken there. */
function rowFor(rows: number[], x0: number, x1: number): number {
  let r = 0;
  while (r < rows.length && rows[r] > x0) r++;
  rows[r] = x1 + 4;
  return r;
}
/** Something with words on it that must touch nothing of its kind; its box is written down for the test. */
function label(x0: number, y0: number, x1: number, y1: number, body: string): string {
  return `<g data-box="${[x0, y0, x1, y1].map(n1).join(' ')}">${body}</g>`;
}

/** One track, large. */
export function picture(t: Track): string {
  const { a, m } = t, x = scaleOf(a), end = lengthOf(a), s: string[] = [];
  const flags = 184, top = 254, high = 110, tags = top + high + 8, waveTop = tags + 62, half = 150, waveEnd = waveTop + 2 * half;
  const phr = waveEnd + 18, voice = phr + 58, bars = voice + 52, mins = bars + 46;
  s.push(text(LEFT, 64, 46, `${t.nr}. ${a.title}`, { bold: true }));
  s.push(text(LEFT, 104, 26, `${a.artist}   ·   ${a.bpm.toFixed(1)} BPM   ·   ${clock(end)}${m.source === 'corrected' ? '   ·   corrected by hand' : ''}`, { fill: SOFT }));
  [['chapters', top + high / 2 + 8], ['waveform', waveTop + half + 8], ['rekordbox', phr + 30], ['voice', voice + 16], ['bars', bars + 8], ['minutes', mins + 8]].forEach(function (l) {
    s.push(text(LEFT - 18, l[1] as number, 22, l[0] as string, { fill: SOFT, anchor: 'end' }));
  });

  // the chapters, and their colour behind the waveform
  const flagRows: number[] = [], tagRows: number[] = [];
  m.chapters.forEach(function (c, i) {
    const ms = msAt(a, c.fromBeat), x0 = x(ms), x1 = x(msAt(a, c.toBeat)), bar = 'bar ' + barOf(a, c.fromBeat);
    s.push(rect(x0, waveTop, x1 - x0, 2 * half, COLOR[c.chapter], ` fill-opacity="${c.chapter === 'drop' ? 0.28 : 0.16}"`));
    s.push(block(c, x0, x1, top, high, 34, [bar, clock(ms)]));
    if (c.chapter === 'drop') { // too narrow for its own name: a flag over it
      const fx = x0 + 250 < W ? x0 + 6 : x0 - 246, y = flags - 34 * rowFor(flagRows, fx, fx + 236); // near the right edge it flies to the left
      s.push(`<path d="M${n1(x0)} ${y - 10}V${top - 8}" stroke="${INK}" stroke-width="2"/>`);
      s.push(label(fx, y - 10, fx + 236, y + 20, text(fx, y + 14, 28, 'DROP', { bold: true }) + text(fx + 86, y + 14, 22, bar) + text(fx + 86 + bar.length * 11.5, y + 14, 22, clock(ms), { bold: true })));
    } else if (x1 - x0 <= NARROW) { // no room in the block for where it begins
      s.push(text(x0 + 2, top - 28, 15, bar.slice(4), { fill: SOFT }) + text(x0 + 2, top - 12, 15, clock(ms), { fill: SOFT }));
    }
  });
  s.push(wave(a, x, waveTop + half, half - 4));
  m.chapters.forEach(function (c, i) { // over the waveform: the lines, and how sure they are. A peak's is just the drop's and 16 beats
    if (i === 0 || c.chapter === 'peak') return;
    const x0 = x(msAt(a, c.fromBeat));
    s.push(edge(c, x0, top - 8, phr + 44, 4));
    if (c.confidence < SURE) s.push(mark(x0, tags, tagRows, c));
  });

  // rekordbox's phrases
  const p = a.phrases ? a.phrases.items : [];
  p.forEach(function (it, i) {
    const from = x(msAt(a, it.beat)), to = x(msAt(a, i + 1 < p.length ? p[i + 1].beat : a.phrases!.endBeat));
    s.push(rect(from, phr, to - from - 2, 44, i % 2 ? '#2b2e35' : '#383c45', ' rx="3"'));
    const size = Math.min(20, Math.floor((to - from - 6) / it.kind.length * 1.75));
    if (size >= 12) s.push(text((from + to) / 2, phr + 29, size, it.kind, { anchor: 'middle' }));
  });
  if (!p.length) s.push(text(LEFT + 20, phr + 30, 22, 'no phrases', { fill: SOFT }));

  // where a voice sings
  if (a.vocal) for (let i = 0, on = -1; i <= a.vocal.values.length; i++) {
    const sings = i < a.vocal.values.length && a.vocal.values[i] >= 2;
    if (sings && on < 0) on = i;
    if (!sings && on >= 0) { s.push(rect(x(on / a.vocal.perSecond * 1000), voice, x(i / a.vocal.perSecond * 1000) - x(on / a.vocal.perSecond * 1000), 18, '#c9b8ff')); on = -1; }
  }
  if (!a.vocal || !a.vocal.values.some(function (v) { return v >= 2; })) s.push(text(LEFT + 20, voice + 16, 20, a.vocal ? 'none' : 'not known', { fill: SOFT }));

  s.push(ruler(a, m, x, bars, mins, end));
  s.push(text(LEFT, mins + 62, 20, 'A solid line: the map is sure.', { fill: SOFT }));
  s.push(text(LEFT + 320, mins + 62, 20, 'Dashed amber: half sure.', { fill: '#ffc247' }) + text(LEFT + 590, mins + 62, 20, 'Dotted red with a ?: a guess.', { fill: '#ff5d5d' }));
  s.push(text(LEFT + 900, mins + 62, 20, 'Waveform: lows blue, mids orange, highs white.', { fill: SOFT }));
  return svgOf(mins + 84, s);
}

/** How sure a doubtful boundary is, in per cent, in the strip between the chapters and the waveform. */
function mark(x: number, y: number, rows: number[], c: MapChapter): string {
  const half = c.confidence >= HALF, col = half ? '#ffc247' : '#ff5d5d', words = (half ? '' : '? ') + Math.round(c.confidence * 100) + '%';
  const x0 = x + 3, w = words.length * 11.5 + 10, y0 = y + 28 * rowFor(rows, x0, x0 + w);
  return label(x0, y0, x0 + w, y0 + 25, rect(x0, y0, w, 25, col, ' rx="4"') + text(x0 + 5, y0 + 19, 19, words, { fill: '#101114', bold: true }));
}

/** Bars and minutes under the picture. The ticks stand where the track's own phrases of 8 bars begin. */
function ruler(a: TrackAnalysis, m: TrackMap, x: (ms: number) => number, bars: number, mins: number, end: number): string {
  const s: string[] = [], votes = [0, 0, 0, 0, 0, 0, 0, 0];
  m.chapters.forEach(function (c, i) { if (i > 0 && c.chapter !== 'peak') votes[barOf(a, c.fromBeat) % 8]++; });
  const most = Math.max.apply(null, votes), on = votes[1] === most ? 1 : votes.indexOf(most);
  let bar = 0;
  a.beats.forEach(function (b) {
    if (b.bar !== 1) return;
    bar++;
    if (bar % 8 !== on) return;
    const big = bar % 16 === on;
    s.push(`<path d="M${n1(x(b.ms))} ${bars - (big ? 28 : 22)}v${big ? 14 : 8}" stroke="${big ? SOFT : LINE}" stroke-width="2"/>`);
    if (big) s.push(text(x(b.ms), bars + 8, 22, String(bar), { anchor: 'middle' }));
  });
  for (let ms = 0; ms <= end; ms += 30000) {
    const whole = ms % 60000 === 0;
    s.push(text(x(ms), mins + 8, whole ? 24 : 18, clock(ms), { anchor: ms ? 'middle' : 'start', fill: whole ? INK : SOFT, bold: whole }));
  }
  return s.join('');
}

/** The whole map as a correction, to change one bar of it by hand and keep the rest. A drop's peak is not in it: the map makes that. */
export function correctionOf(a: TrackAnalysis, m: TrackMap): Correction {
  const starts: Correction['starts'] = [];
  m.chapters.forEach(function (c, i) {
    if (c.chapter !== 'peak' || !i || m.chapters[i - 1].chapter !== 'drop') starts.push({ chapter: c.chapter, bar: i ? barOf(a, c.fromBeat) : 1 });
  });
  return { id: a.id, starts };
}

/** What in a corrections file keeps the map from using it, in words. `tracks`: those whose bars it can be held against. */
export function unusable(list: unknown, tracks: TrackAnalysis[] = []): string[] {
  if (!Array.isArray(list)) return ['the file is not a list'];
  const out: string[] = [];
  list.forEach(function (typed: unknown, i) {
    const id = readCorrection(typed).id, a = tracks.filter(function (t) { return sameTrack(t.id, id); })[0];
    readCorrection(typed, a && barOf(a, a.beats.length)).slips.forEach(function (slip) { out.push(`${id || 'entry ' + (i + 1)}: ${slip}`); });
  });
  return out;
}

/** All tracks on one scale of minutes. */
export function sheet(tracks: Track[]): string {
  const longest = Math.max.apply(null, tracks.map(function (t) { return lengthOf(t.a); })), s: string[] = [];
  const high = 178, head = 96;
  s.push(text(40, 58, 40, 'The track maps', { bold: true }));
  let kx = 420;
  (Object.keys(COLOR) as Chapter[]).forEach(function (c) { s.push(rect(kx, 30, 30, 30, COLOR[c], ' rx="4"') + text(kx + 40, 54, 26, c)); kx += 70 + c.length * 15; });
  s.push(text(kx + 20, 54, 22, 'dashed amber: half sure', { fill: '#ffc247' }) + text(kx + 290, 54, 22, 'dotted red: a guess', { fill: '#ff5d5d' }));
  tracks.forEach(function (t, k) {
    const { a, m } = t, x = scaleOf(a, longest), y = head + k * high, wy = y + 126;
    s.push(text(40, y + 74, 46, String(t.nr), { bold: true }));
    s.push(text(LEFT, y + 26, 24, `${a.title}`, { bold: true }) + text(W - RIGHT, y + 26, 20, `${a.artist}  ·  ${a.bpm.toFixed(0)} BPM  ·  ${clock(lengthOf(a))}`, { fill: SOFT, anchor: 'end' }));
    m.chapters.forEach(function (c, i) {
      const x0 = x(msAt(a, c.fromBeat)), x1 = x(msAt(a, c.toBeat));
      s.push(block(c, x0, x1, y + 38, 46, 22, []));
      s.push(rect(x0, y + 90, x1 - x0, 72, COLOR[c.chapter], ' fill-opacity="0.16"'));
      if (i > 0 && c.chapter !== 'peak') s.push(edge(c, x0, y + 34, y + 162, 3));
    });
    s.push(wave(a, x, wy, 34));
  });
  return svgOf(head + tracks.length * high + 10, s);
}
