// Rain Window, THE ACCENT ON THE LINE: every 32 beats the page would strike the picture (accent.ts); over this scene it does not, the scene does
// (rain-window.ts, answerFor): lightning in the clouds while the storm is with us, the sun's flare once it is out, the dawn's own light in
// between. On every line of every kind of track, by the decks and by ear, wherever the scene comes in; and it takes nothing from a drop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Accent, LASTS, Shares, Strikes } from '../src/visualizer/accent';
import { Director } from '../src/visualizer/director';
import { Scene } from '../src/visualizer/scene';
import { Story, STORY_AT_REST } from '../src/visualizer/story';
import { Between, between, linesOf } from '../src/visualizer/story/lines';
import { TrackAnalysis, TrackMap } from '../src/visualizer/story/map';
import { answerFor, FINALE, flareAt, strikeOnLine, swellsAt } from '../src/visualizer/scenes/rain-window';
import { heard as heardAt } from './booth';
import { at, begins, dry, heard, inside, length, ONE_ROUND, Part, Player, Synth, THREE_ROUNDS, TWO_ROUNDS, v4 } from './rain-window-player';

const SCENE = dry();
interface Mine { line: { how: string; sky: number } | null; struck: number; strike: { line?: boolean; big?: boolean; sky?: number }; lens: { flare: number; uGlare: { value: { x: number; y: number; z: number; w: number } } }; reveal: number }
const S = SCENE as unknown as Mine;
/** The lines of a made-up track, as the decks have them (story/lines.ts). */
function lined(track: Part[]): { lines: number[]; at: (b: number) => Between | null } {
  let b = 0;
  const chapters = track.map(function (q) { const c = { chapter: q[0], fromBeat: b, toBeat: b + q[1], confidence: 1 }; b += q[1]; return c; });
  const map: TrackMap = { id: 'x', source: 'computed', chapters }, beats = Array.from({ length: b }, function (_, i) { return { ms: i * 400, bar: (i % 4 + 1) as 1 | 2 | 3 | 4 }; }), lines = linesOf({ beats } as unknown as TrackAnalysis, map);
  return { lines, at: function (x) { return between(lines, map, x); } };
}
/** By ear: every 32 beats of the page's own count, which begins anew at a drop. */
function counted(track: Part[], b: number): Between {
  let from = 0, n = 0;
  for (const q of track) { if (n > b) break; if (q[0] === 'drop') from = n; n += q[1]; }
  const since = (b - from) % 32;
  return { nth: Math.floor((b - from) / 32), since, left: 32 - since, on: { chapter: null, first: false }, next: { chapter: null, first: false } };
}
interface Hit { beat: number; kind: string; how: string; seen: number; story: Story }
/** The track from beat `from` on, with its accents: one entry for each line that is struck, and what was seen of the scene's answer over the next two beats. */
function played(track: Part[], o: { ear: boolean; bpm: number; from?: number; each?: (s: Story, b: number, a: Accent | null) => void }): Hit[] {
  const p = new Player(o.bpm, SCENE), k = new Strikes(), l = lined(track), hits: Hit[] = [], step = o.bpm / 3600;
  p.beat = o.from || 0;
  let was: Accent | null = null, base = 0;
  while (p.beat < length(track) - 0.5) {
    const b = p.beat, s = o.ear ? heard(track, b) : at(track, b), a = k.step(b, o.ear ? counted(track, b) : l.at(b), s, s.chapter === 'intro' && b < 16 ? 0.2 : 0.9, 0, step), begins_ = a && (!was || a.since < was.since);
    p.move = { accent: a }; p.step(s);
    const bright = v4(SCENE, 'uMorn').z, bolt = v4(SCENE, 'uBolt').w;
    if (begins_) { hits.push({ beat: b - a!.since, kind: a!.kind, how: S.line ? S.line.how : 'nothing', seen: 0, story: Object.assign({}, s) }); base = bright; }
    const h = hits[hits.length - 1];
    if (a && h && a.since < 2.2) h.seen = Math.max(h.seen, h.how === 'bolt' ? (S.strike.line ? bolt : 0) : h.how === 'sun' ? S.lens.flare : h.how === 'dawn' ? bright / base - 1 : 0);
    was = a;
    if (o.each) o.each(s, b, a);
  }
  return hits;
}
/** Playlist number 9's own shape of a first round: its last line lies four beats before the drop. */
const NINE: Part[] = [['intro', 32], ['groove', 64], ['breakdown', 164], ['build', 32], ['drop', 16], ['peak', 48], ['breakdown', 80], ['build', 64], ['drop', 16], ['peak', 48], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 80], ['outro', 40]];
const TRACKS: Array<[string, Part[]]> = [['three rounds', THREE_ROUNDS], ['two', TWO_ROUNDS], ['one', ONE_ROUND], ['the shape of number 9', NINE], ['no groove', [['intro', 32], ['breakdown', 64], ['build', 32], ['drop', 16], ['peak', 80], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 64], ['outro', 64]]], ['no drop at all', [['intro', 32], ['groove', 96], ['outro', 96]]]];

test('Rain Window, the accent: every line the page strikes is answered, on every kind of track, by the decks and by ear: lightning in the storm and up in it, the dawn before the sun is there, the sun once it is; none passes with nothing', function () {
  const wrong: string[] = [], seen: { [how: string]: number } = {};
  for (const [name, track] of TRACKS) for (const ear of [false, true]) for (const bpm of [124, 150, 174]) {
    const hits = played(track, { ear, bpm }), lines = ear ? [] : lined(track).lines, what = name + (ear ? ', by ear' : ', by the decks') + ', ' + bpm + ': ';
    if (!ear) { const drops = [1, 2, 3].filter(function (n) { return track.filter(function (q) { return q[0] === 'drop'; }).length >= n; }).map(function (n) { return begins(track, 'drop', n); }); assert.deepEqual(hits.map(function (h) { return Math.round(h.beat); }), lines.filter(function (b) { return !drops.includes(b) && b < length(track) - 1; }), what + 'the lines'); }
    assert.ok(hits.length > 4, what + hits.length + ' lines');
    for (const h of hits) {
      const s = h.story, when = what + s.chapter + ' ' + s.drops + ' beat ' + s.beatsIn.toFixed(1) + ' (' + h.kind + '): ' + h.how + ', ' + h.seen.toFixed(2);
      seen[h.how] = (seen[h.how] || 0) + 1;
      if (!(h.seen > (h.how === 'bolt' ? 0.12 : h.how === 'sun' ? 0.2 : 0.1))) wrong.push(when + ': nobody sees it');   // (0.14 is one that comes right after another strike: its bolt is whole, the sky is not lit twice)
      if ((s.drops < 1 || s.drops >= FINALE || (s.drops === 1 && s.chapter === 'drop')) && h.how !== 'bolt') wrong.push(when + ' in the storm');
      if (s.drops === 2 && (s.chapter === 'drop' || s.chapter === 'peak') && h.how !== 'sun') wrong.push(when + ' on the fair day');
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
  assert.ok(seen.bolt > 60 && seen.sun > 20 && seen.dawn > 8 && !seen.nothing, JSON.stringify(seen));
});

test('Rain Window, the accent: it takes nothing from a drop: a line four beats before one, or by ear at any time in its build, leaves the drop its whole flash; and no two flashes of the whole sky are nearer than a second and a half', function () {
  const wrong: string[] = [];
  for (const [name, track] of TRACKS) for (const ear of [false, true]) for (const bpm of [124, 150, 174]) {
    const what = name + (ear ? ', by ear' : ', by the decks') + ', ' + bpm + ': ';
    let sec = 0, lit = -9, was = 99, wasFlare = 0;
    played(track, { ear, bpm, each: function (s, b, a) {
      sec += 1 / 60;
      const whole = (S.struck < was && (S.strike.sky === undefined || S.strike.sky > 0.9) && (S.strike.line || S.strike.big)) || (S.lens.flare > 0 && wasFlare === 0 && S.line !== null && S.line.sky > 0.9);
      if (S.struck < was && S.strike.big && s.chapter === 'drop' && S.strike.sky! < 0.9 && !ear) wrong.push(what + 'the drop at beat ' + b.toFixed(1) + ' is held back to ' + S.strike.sky);
      if (whole) { if (sec - lit < 1.45) wrong.push(what + 'two within ' + (sec - lit).toFixed(2) + ' s at beat ' + b.toFixed(1)); lit = sec; }
      was = S.struck; wasFlare = S.lens.flare;
      if (!a && S.lens.flare !== 0) wrong.push(what + 'a flare without a line at beat ' + b.toFixed(1));
    } });
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
});

test('Rain Window, the accent: each of its lights comes up in frames and only falls after that, and is over before the page\'s accent is', function () {
  for (const [name, at_, per, up, last] of [['the flare', function (b: number): number { return flareAt(b, 2.5); }, 2.5, 0.25, LASTS.lift], ['the swell', swellsAt, 2.5, 2.1, LASTS.soft]] as Array<[string, (b: number) => number, number, number, number]>) {
    let was = 0, top = 0, falls = false;
    for (let b = 0; b <= last; b += per / 60) { const x = at_(b); assert.ok(x - was < 0.6, name + ' jumps at beat ' + b.toFixed(2)); if (x < was - 1e-12) falls = true; if (falls) assert.ok(x <= was + 1e-12 && b > 0.5 * up * 0.5, name + ' rises again at beat ' + b.toFixed(2)); top = Math.max(top, x); was = x; }
    assert.ok(top > 0.8 && at_(last - 0.5) < 0.02, name + ': up to ' + top.toFixed(2) + ', at its end ' + at_(last - 0.5).toFixed(3));
  }
});

test('Rain Window, the accent: a cue that lands in the middle of one begins none, a cue onto a line does; held or stopped it stays the one it was; and with none said nothing of it is there', function () {
  const track = NINE, l = lined(track), p = new Player(150, SCENE), k = new Strikes();
  let page = 100;                                          // (the page's own beats go on, whatever a cue does)
  const run = function (from: number, to: number): string[] { const got: string[] = []; let had: unknown = S.line; p.beat = from; while (p.beat < to) { const s = at(track, p.beat); p.move = { accent: k.step(page, l.at(p.beat), s, 0.9, 0, 150 / 3600) }; p.step(s); page += 150 / 3600; if (S.line !== had && S.line) got.push(S.line.how); had = S.line; } return got; };
  assert.deepEqual(run(520, 531), [], 'before the line');
  assert.deepEqual(run(532, 536), ['sun'], 'onto it');
  run(520, 531);
  assert.deepEqual(run(325.5, 330), [], 'into the middle of another');
  assert.deepEqual(run(356, 358), ['bolt'], 'the storm\'s last');
  p.move = { accent: null }; p.step(at(track, p.beat));
  assert.ok(S.line === null && S.lens.flare === 0);
  assert.equal(answerFor(at(track, 440), { day: 0.9, rise: 1.02, sun: 0.2, morn: 1 }), 'sun');
  assert.equal(answerFor(at(track, 400), { day: 0.7, rise: 0.5, sun: 0, morn: 1 }), 'dawn');
  for (let n = 0; n < 40; n++) for (const kind of ['crash', 'soft', 'lift'] as const) for (const s of [at(track, 64), at(track, 128), at(track, 288), at(track, 324), at(track, 628)]) { const x = strikeOnLine(s, { kind, much: 1 }, n); assert.ok(x.bolt && !x.big && x.gain < 1.3 && x.near < 0.95, 'in the clouds, and less than a drop\'s: ' + JSON.stringify(x)); }
  assert.ok(inside(SCENE).look.day > 0);
});

test('Rain Window, the accent: a slow stab of the synth within eight beats of a line lights the clouds up and brings no bolt down, so that the line\'s is the only one; further off it has its bolt', function () {
  const track = NINE, l = lined(track), near: string[] = [], far: string[] = [], wrong: string[] = [];
  for (const bpm of [124, 150, 174]) {
    // (the lines of the first breakdown lie on 96, 128, 160, 192, 224 and 256: a stab 4 and 7 beats after each, one between two, and one 5 beats before the next)
    const per = 60 / bpm, on = [96, 128, 160, 192, 224].flatMap(function (b) { return [4, 7, 14, 27].map(function (k) { return b + k; }); }), y = new Synth(on.map(function (b) { return (b - 90) * per; }));
    const p = new Player(bpm, SCENE), k = new Strikes(), frame = p.frame.bind(p);
    p.beat = 90;
    p.frame = function (s, dt) { const f = frame(s, dt); Object.assign(f.audio, { mid: y.mid, high: y.high }); return f; };
    let was = 99, light = 0, last: { bolt: boolean; what: string } | null = null;
    while (p.beat < 256) {
      const b = p.beat, s = at(track, b);
      y.step(1 / 60); p.move = { accent: k.step(b, l.at(b), s, 0.9, 0, bpm / 3600) }; p.step(s);
      const mine = S.strike as { line?: boolean; bolt?: boolean; rise?: number };
      if (S.struck < was) {
        if (last && !(light > 0.02)) wrong.push(last.what + ': no light in the clouds');
        const off = Math.min(...l.lines.map(function (x) { return Math.abs(b - x); })), after = Math.min(...l.lines.filter(function (x) { return x <= b; }).map(function (x) { return b - x; }));
        last = mine.line || b < 96.5 ? null : { bolt: !!mine.bolt, what: bpm + ', the stab at beat ' + b.toFixed(1) + ', ' + after.toFixed(1) + ' after a line' };
        if (last) { const close = off < 7.5; (close ? near : far).push(last.what); if (last.bolt === close) wrong.push(last.what + (close ? ': a second bolt' : ': no bolt')); }
        light = 0;
      }
      light = Math.max(light, v4(SCENE, 'uBolt').w); was = S.struck;
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
  assert.ok(near.length > 20 && far.length > 9, near.length + ' near a line, ' + far.length + ' further off');
});

test('Rain Window, the accent: in a hand-over it strikes the line that falls while it is on the screen, once, and none that falls while the other show is; what it began it ends', function () {
  const wrong: string[] = [], other = function (): Scene { return { name: 'Another', kind: 'both', scene: null as never, camera: null as never, bloom: 1, moves: { arrive: { phrase: { own: 6, under: 'fade' } }, exit: { phrase: { own: 8, under: 'fade' } } }, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } }; };
  SCENE.resize(1920, 1080);
  for (const out of [false, true]) for (const kind of ['groove', 'breakdown'] as const) for (const line of [0, 4, 7, 8, 9, 10, 12, 15]) {
    const from = out ? SCENE : other(), to = out ? other() : SCENE, d = new Director([from, to], 0, 5), k = new Strikes(), shares = new Shares(), what = (out ? 'out of it' : 'into it') + ', a ' + kind + '\'s line ' + line + ' beats in: ';
    const on = { chapter: kind, first: false }, story = Object.assign({}, STORY_AT_REST, { chapter: kind });
    d.open = false; d.handOver(from.name, heardAt(0, 1 / 60, 0)); d.open = true;
    let begun = 0, page = 0, seen = 0, had: unknown = null, who = '', was = 99, beside = 0;
    for (let i = 0, b = 20; b < 40 + line + 12; b = 20 + ++i / 24) {   // (150 beats a minute)
      const a = Object.assign(heardAt(b / 2.5, 1 / 60, b), { bpm: 150 }), since = b - 40 - line;
      if (b - 1 / 24 < 40 && b >= 40) d.handOver(to.name, a);
      d.update(a);
      const x = k.step(b, since < 0 ? null : { nth: 1, since, left: 32 - since, on, next: on }, story, 0.9, 0, 1 / 24), p = shares.take(x, d.shown(), d.cur, d.prev), mine = d.cur.scene === SCENE ? d.mix : d.prev ? 1 - d.mix : 0;
      if (x && !who) who = p ? 'the page\'s' : 'its own';
      d.drawSeen(a, function () { /* no GPU */ });
      if (p) page++;
      if (mine > 0) {
        if (S.line !== had && S.line) begun++;
        had = S.line;
        if (S.line && S.strike.line) seen = Math.max(seen, mine * through('bolt') * v4(SCENE, 'uBolt').w);
        if (S.struck < was && !S.strike.line && (S.strike as { bolt?: boolean }).bolt && x && x.since < 8) beside++;
        was = S.struck;
      }
    }
    if (who === 'its own' ? !(begun === 1 && page === 0 && seen > 0.1) : !(begun === 0 && page > 100)) wrong.push(what + who + '; struck ' + begun + ' times, seen ' + seen.toFixed(2) + ', ' + page + ' frames of the page\'s');
    if (beside) wrong.push(what + who + '; ' + beside + ' of the storm\'s own bolts beside it');
    if (line !== 9 && who !== ((out ? line < 5 : line > 9) ? 'its own' : 'the page\'s')) wrong.push(what + who);   // (out of it the dark begins to fall on beat 4.8)
  }
  assert.deepEqual(wrong, [], wrong.length + ' wrong');
});

/**
 * How much of an accent's light the screen shows through Rain Window's own exit and entrance (glass.ts, veiled): 1 all of it, 0 it is dark. The dark takes all; the mist blurs what is behind it and lets
 * most of a bolt's light through, but little of what the sun does in the lens. (Measured on the page's own pictures, a line on every beat of the exit: within a tenth.)
 */
function through(what: string): number {
  const veil = inside(SCENE).w.uVeil.value as { x: number; y: number };
  return (1 - veil.y) * (1 - (what === 'sun' ? 0.8 : 0.3) * veil.x);
}

test('Rain Window, the accent: in a hand-over every line is seen once ON THE SCREEN, behind the mist and the dark of its own exit and entrance: its own while its picture can show it, the page\'s once it cannot, never both and never nothing', function () {
  const wrong: string[] = [], other = function (): Scene { return { name: 'Another', kind: 'both', scene: null as never, camera: null as never, bloom: 1, moves: { arrive: { phrase: { own: 6, under: 'fade' } }, exit: { phrase: { own: 8, under: 'fade' } } }, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } }; };
  const track = NINE, takes: { [how: string]: number } = {};
  SCENE.resize(1920, 1080);
  // (the storm, the dawn, the fair day and the last flight: where the leaving track, or the new one, is as the lead passes)
  // (on its way in it is never dark: the mist is still closed as it takes the screen over, and lifts within two beats; a flare that begins just there is a faint one, and grows clear with the picture)
  for (const out of [true, false]) for (const from of [48, 400, 536, 640]) for (const line of [0, 1, 2, 3, 4, 4.5, 5, 6, 7, 8, 8.9, 9.1, 10, 11, 12, 14, 15]) {
    const show = other(), d = new Director(out ? [SCENE, show] : [show, SCENE], 0, 5), k = new Strikes(), shares = new Shares(), l = lined(track);
    let begun = 0, page = 0, most = 0, bare = 0, had: unknown = null, how = '', owner = '';
    d.open = false; d.handOver(out ? 'Rain Window' : 'Another', heardAt(0, 1 / 60, 0)); d.open = true;
    for (let i = 0, b = -6; b < line + 8; b = -6 + ++i / 24) {          // (150 beats a minute; 0: the lead passes)
      const beat = 100 + b, a = Object.assign(heardAt(beat / 2.5, 1 / 60, beat), { bpm: 150 }), s = at(track, from + b), since = b - line;
      if (b - 1 / 24 < 0 && b >= 0) d.handOver(out ? 'Another' : 'Rain Window', a);
      d.update(a);
      const mine = d.cur.scene === SCENE ? d.cur : d.prev && d.prev.scene === SCENE ? d.prev : null, share = !mine ? 0 : mine === d.cur ? d.mix : 1 - d.mix;
      if (mine) mine.frame.story = Object.assign({}, s, { entered: false, from: null });
      const on = { chapter: s.chapter, first: false }, x = k.step(beat, since < 0 ? null : { nth: 1, since, left: 32 - since, on, next: on }, s, 0.9, 0, 1 / 24), p = shares.take(x, d.shown(), d.cur, d.prev);
      if (x && !owner) owner = p ? 'the page' : 'its own';
      d.drawSeen(a, function () { /* no GPU */ });
      if (p) page++;
      if (!mine || share <= 0) continue;
      if (S.line !== had && S.line) { begun++; how = S.line.how; }
      had = S.line;
      const light = !S.line ? 0 : how === 'bolt' ? (S.strike.line ? v4(SCENE, 'uBolt').w : 0) : how === 'sun' ? S.lens.flare : S.line.how === 'dawn' ? swellsAt(x!.since) : 0;
      most = Math.max(most, share * through(how) * light); bare = Math.max(bare, light);
    }
    const what = (out ? 'out of it' : 'into it') + ' at beat ' + from + ', the line ' + line + ' beats in: ' + owner + (how ? ' (' + how + ')' : '') + ', seen ' + most.toFixed(2) + ' of ' + bare.toFixed(2) + ', the page ' + page + ' frames';
    if (owner === 'its own' ? !(begun === 1 && page === 0 && bare > 0.1 && most > (out ? 0.25 : 0.12) * bare) : !(begun === 0 && page > 100)) wrong.push(what);
    takes[(out ? 'out, ' : 'in, ') + owner] = (takes[(out ? 'out, ' : 'in, ') + owner] || 0) + 1;
  }
  assert.deepEqual(wrong, [], wrong.length + ' wrong');
  assert.ok(takes['out, its own'] >= 20 && takes['out, the page'] >= 20 && takes['in, its own'] >= 16 && takes['in, the page'] >= 20, JSON.stringify(takes));
});
