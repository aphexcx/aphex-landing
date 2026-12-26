// The logo as part of its scene (Dancing Cubes, Sign, Logo Tunnel): from time to time the scene's own things cover it, or it
// goes away, and it comes back. Nothing of that pops: not in a track that simply plays, not at a change of chapter, not
// after a hot cue onto a chapter's first beat, out of the middle of each of these moments. On the page's own deck clock
// (cdj.ts), one table for all three.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AT_REST, Frame, Scene } from '../src/visualizer/scene';
import { DancingCubes } from '../src/visualizer/scenes/dancing-cubes';
import { LogoTunnel } from '../src/visualizer/scenes/logo-tunnel';
import { letDown, Sign } from '../src/visualizer/scenes/sign';
import { Chapter, PEAK_BEATS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { buildMap } from '../src/visualizer/story/map';
import { BEAT, Cdj, ms, named, Rig } from './cdj';
import { behindCubes, inTunnel, onPole, Seen } from './word-cover';

const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.3, 0.5, 0.7), c: new THREE.Color(0.1, 0.1, 0.3) };

// a made-up track whose chapters are long enough for all of these moments
const TRACK = named('A');
const PARTS = [['intro', 1], ['groove', 5], ['breakdown', 21], ['build', 37], ['drop', 45], ['outro', 67]].map(function ([chapter, bar]) { return { chapter: chapter as Chapter, bar: bar as number }; });
const CHAPTERS = buildMap(TRACK, [{ id: TRACK.id, starts: PARTS }]).chapters;
const start = function (c: Chapter): number { return CHAPTERS.filter(function (x) { return x.chapter === c; })[0].fromBeat; };

interface Show {
  name: string; make: () => Scene; seen: (s: Scene) => Seen;
  /** The moments: the chapter, a beat of it at which the logo is away (`least`: that much of it hidden, or it is out of the picture). */
  away: Array<[Chapter, number, number]>;
  /** At most so much of the hidden share, and so many points of a picture 1920 wide, in one frame. */
  cover: number; far: number;
}
const SHOWS: Show[] = [
  { name: 'Dancing Cubes', make: function () { return new DancingCubes(); }, seen: function (s) { return behindCubes(s as DancingCubes); },
    away: [['groove', 44, 0.6], ['breakdown', 29, 0.6], ['peak', 56, 0.9], ['outro', 55, 0.9]], cover: 0.36, far: 60 }, // (a near cube that grows on the kick covers up to 0.33 of it in a frame of plain play)
  { name: 'Sign', make: function () { return new Sign(); }, seen: function (s) { return onPole(s as Sign); },
    away: [['groove', 22, 0.5], ['breakdown', 36, 0.8], ['outro', 68, 0.8]], cover: 0.4, far: 60 }, // (left early it is lifted in a second, past their heads in a few frames)
  { name: 'Logo Tunnel', make: function () { return new LogoTunnel(); }, seen: function (s) { return inTunnel(s as LogoTunnel); },
    away: [['groove', 47, 0.9], ['breakdown', 38, 0.9], ['peak', 48, 0.6]], cover: 0.3, far: 60 },
];
/** A show on a deck that plays that track from beat `from` on; `each` sees every frame. */
function onDeck(show: Show, from: number, each: (now: Seen, s: Scene, rig: Rig) => void, parts = PARTS): { rig: Rig; deck: Cdj } {
  const rig = new Rig(), deck = new Cdj(1), dice = Math.random;
  Math.random = function () { return 0; };
  let s: Scene;
  try { s = show.make(); s.resize(1920, 1080); s.enter(); } finally { Math.random = dice; }
  rig.page.setLocal({}, [{ id: TRACK.id, starts: parts }]);
  rig.send({ t: 'track', deck: 1, analysis: TRACK });
  deck.ms = ms(from); deck.playing = deck.onAir = true;
  rig.cdjs.push(deck);
  rig.each = function () {
    const f = rig.a;
    s.update(Object.assign({ audio: f, t: rig.t, beats: f.beatPos, travel: f.beatPos, dt: f.dt, colors, variant: 0, story: rig.director.cur.clock.story }, AT_REST) as Frame);
    each(show.seen(s), s, rig);
  };
  return { rig, deck };
}
test('Sign: it is let down once in a long breakdown and a long outro, gone for eight beats, and up again as a phrase begins; never in a short one', function () {
  for (const chapter of ['breakdown', 'outro'] as Chapter[]) for (const length of [16, 32, 48, 64, 80, 125, 168, 288]) {
    let first = -1, last = -1, full = 0;
    for (let b = 0; b <= length; b += 0.25) { const x = letDown(chapter, b, length); if (x > 0) { if (first < 0) first = b; last = b; } if (x === 1) full += 0.25; }
    if (length < 56) { assert.equal(first, -1, chapter + ' of ' + length); continue; }
    assert.ok(full >= 8 && last - first <= 22 && (last + 0.25) % 16 === 0 && last < length - 7, chapter + ' of ' + length + ': from ' + first + ' to ' + last + ', gone for ' + full);
  }
  for (const chapter of ['intro', 'groove', 'build', 'drop', 'peak'] as Chapter[]) assert.equal(letDown(chapter, 40, 128), 0);
});
const inPicture = function (x: Seen): boolean { return Math.abs(x.x) - x.wide < 1 && Math.abs(x.y) - x.wide * 0.4 < 1; };
/** What of a step from one frame to the next is a pop ('' : nothing); a frame of 1/60 s, or `frames` of them. */
function pop(show: Show, was: Seen, now: Seen, frames = 1): string {
  const cover = now.wide > 1.2 ? 0 : Math.abs(now.hidden - was.hidden), far = Math.hypot((now.x - was.x) * 960, (now.y - was.y) * 540, (now.wide - was.wide) * 960) / Math.max(1, now.wide); // (wider than the picture: by its own measure, a zoom)
  const shown = Math.min(now.hidden, was.hidden) < 0.95 && (inPicture(now) || inPicture(was)), lamps = Math.abs((now.lamps || 0) - (was.lamps || 0)); // (what is wholly hidden, or outside, may be anywhere)
  if (!now.wide || !was.wide) return ''; // (Sign's own dive into a lamp, and out of it)
  const bad = (shown && (cover > show.cover * frames || far > show.far * frames)) || lamps > 0.08 * frames;
  return bad ? 'the logo goes ' + far.toFixed(0) + ' points, ' + (100 * cover).toFixed(0) + '% of it is covered or bared' + (lamps > 0.08 * frames ? ', the lamps step by ' + lamps.toFixed(2) : '') + ' in one frame' : '';
}
const isBack = function (x: Seen): boolean { return inPicture(x) && Math.abs(x.x) < 0.8 && Math.abs(x.y) < 0.95 && x.hidden < 0.35 && x.wide > 0.05 && x.wide < 1.2; };
/** After a cue out of a moment the logo is back within so many beats (a short intro builds it, or lifts the sign, in that time). */
const BACK_IN = 16;
for (const show of SHOWS) for (const [chapter, beat, least] of show.away) test(show.name + ', on the decks: the logo is away at beat ' + beat + ' of the ' + chapter + ', a cue from there onto any chapter\'s first beat pops nothing, and the logo comes back', function () {
  const bad: string[] = [];
  for (const to of ['intro', 'groove', 'breakdown', 'build', 'peak', 'outro'] as Chapter[]) {
    let was: Seen | null = null, cued = false, most = 0, back = NaN;
    // (a show that comes on in a groove tells 16 beats of intro first)
    const { rig, deck } = onDeck(show, start(chapter) + beat - (chapter === 'groove' ? 28 : 8), function (now, _s, r) {
      const st = r.director.cur.clock.story;
      if (was && cued) {
        const what = pop(show, was, now);
        if (what && bad.length < 12) bad.push('onto the ' + to + ': ' + what);
        if (back !== back && st.chapter === to && st.beatsIn < beat - 1 && st.beatsIn > 0.5 && isBack(now)) back = st.beatsIn; // (a frame after the cue, in the new place)
      } else if (!cued) most = Math.max(most, inPicture(now) ? now.hidden : 1);
      was = now;
    });
    while (deck.ms < ms(start(chapter) + beat)) rig.step();
    assert.ok(most >= least, 'the logo is away there: ' + (100 * most).toFixed(0) + '% of it');
    cued = true;
    deck.ms = ms(start(to));
    rig.run(7 * BEAT / 1000);
    while (back !== back && deck.ms < ms(start(to) + BACK_IN)) rig.step();
    if (!(back <= BACK_IN)) bad.push('onto the ' + to + ': the logo is not back in ' + BACK_IN + ' beats');
  }
  assert.deepEqual(bad, []);
});
for (const show of SHOWS) for (const [chapter, beat] of show.away) test(show.name + ', on the decks: a cue from beat ' + beat + ' of the ' + chapter + ' onto the drop is a cut, as every drop is: the logo stands whole within two beats, and stays', function () {
  let cued = false, late = 0, seen = 0;
  const { rig, deck } = onDeck(show, start(chapter) + beat - (chapter === 'groove' ? 28 : 8), function (now, _s, r) {
    const st = r.director.cur.clock.story;
    if (!cued || st.chapter !== 'drop' || st.beatsIn < 2 || st.beatsIn > 10) return;
    seen++; if (!(inPicture(now) && now.hidden < 0.35 && now.wide > 0.4)) late++;
  });
  while (deck.ms < ms(start(chapter) + beat)) rig.step();
  cued = true; deck.ms = ms(start('drop')); rig.run(10 * BEAT / 1000);
  assert.ok(seen > 100, 'looked at ' + seen + ' frames of the drop');
  assert.equal(late, 0, 'the logo is not whole in ' + late + ' of ' + seen + ' frames');
});

// ---- Whether a moment comes hangs on how long the chapter is; by ear nobody knows that, and the decks may come to say another ----
/** The story as the microphone tells it (story.ts): p comes 63% of the way in 64 beats of a groove, in 40 of a breakdown, and evenly in the PEAK_BEATS of a peak. */
function byEar(chapter: Chapter, b: number, drops: number): Story { return Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: chapter === 'peak' ? Math.min(1, b / PEAK_BEATS) : 1 - Math.exp(-b / (chapter === 'breakdown' ? 40 : 64)), beatsLeft: null, toDrop: null, drops, source: 'microphone' as const }); }
function byDeck(chapter: Chapter, b: number, drops: number, length: number): Story { return Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: Math.min(1, b / length), beatsLeft: Math.max(0, length - b), toDrop: null, drops, source: 'decks' as const }); }
/** Feeds a show a story beat by beat, 30 frames a second, and says what popped and how much of the logo was hidden at the most. `off`: the music's phrase lines fall so many beats before the chapter's. */
function feed(show: Show, from: number, to: number, tell: (b: number) => Story, off = 0, each: (b: number, now: Seen) => void = function () { /* */ }): { bad: string[]; most: number; last: Seen } {
  const dice = Math.random, bpm = 128, dt = 1 / 30, bad: string[] = [];
  Math.random = function () { return 0; };
  let s: Scene, was: Seen | null = null, most = 0;
  try { s = show.make(); s.resize(1920, 1080); s.enter(); } finally { Math.random = dice; }
  for (let b = from; b < to; b += dt * bpm / 60) {
    const bi = Math.floor(b), ph = b - bi, st = tell(b), quiet = st.chapter === 'breakdown';
    s.update(Object.assign({ audio: { time: 5 + b * 60 / bpm, dt, bpm, beatPos: b, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4, barPhase: (bi % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: quiet ? 0 : Math.exp(-ph * 6), bass: quiet ? 0.1 : 0.6, mid: 0.4, high: 0.4,
      level: 0.5, intensity: quiet ? 0.15 : 0.9, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: quiet, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false },
      t: (b - from) * 60 / bpm, beats: b - from, travel: b - from, dt, colors, variant: Math.floor((b + off) / 16), story: st }, AT_REST) as unknown as Frame);
    const now = show.seen(s), what = was ? pop(show, was, now, 2) : '';
    if (what && bad.length < 5 && b > from + 1) bad.push('beat ' + b.toFixed(2) + ': ' + what);
    most = Math.max(most, inPicture(now) ? now.hidden : 1); was = now;
    each(b, now);
  }
  return { bad, most, last: was! };
}
for (const show of SHOWS) for (const [chapter, long] of [['groove', 200], ['breakdown', 130], ['peak', 140]] as Array<[Chapter, number]>) test(show.name + ', by ear: a ' + chapter + ' whose length nobody knows runs on for ' + long + ' beats, and no moment of it begins late or breaks off', function () {
  assert.deepEqual(feed(show, 0, long, function (b) { return byEar(chapter, b, chapter === 'peak' ? 1 : 0); }).bad, []);
});
for (const ear of [true, false]) test('Dancing Cubes, ' + (ear ? 'by ear' : 'on the decks') + ': in a peak that begins between two phrase lines the logo comes up out of the water at one pace, over the end of its round too', function () {
  const high: Array<[number, number]> = [];
  const r = feed(SHOWS[0], 30, 134, function (b) { return ear ? byEar('peak', b, 1) : byDeck('peak', b, 1, 208); }, 6, function (b, now) { high.push([b, now.y * 540]); });
  const fastest = function (from: number, to: number): number { return high.reduce(function (n, x, i) { return i && x[0] >= from && x[0] < to ? Math.max(n, Math.abs(x[1] - high[i - 1][1])) : n; }, 0); };
  assert.deepEqual(r.bad, []);
  for (const line of [64, 128]) { const up = fastest(line - 2.5, line - 0.2), over = fastest(line - 0.2, line + 1); assert.ok(up > 10 && over < up, 'over beat ' + line + ' it goes ' + over.toFixed(0) + ' points in a frame, on its way up ' + up.toFixed(0)); }
});
for (const show of SHOWS) for (const [chapter, beat] of show.away) test(show.name + ': the length of the ' + chapter + ' turns out to be another, before its moment, inside it and after: nothing of it is switched', function () {
  const drops = chapter === 'peak' || chapter === 'outro' ? 1 : 0, bad: string[] = [];
  for (const at of [beat - 16, beat - 5, beat]) for (const [first, then] of [[0, 40], [0, 200], [200, 44], [44, 200], [100, 60]]) { // (0: by ear)
    const told = function (n: number, b: number): Story { return n ? byDeck(chapter, b, drops, n) : byEar(chapter, b, drops); };
    const p0 = told(first, at).p;   // (p goes on from where it stood, to 1 at the end that is known now: story.ts, join)
    const r = feed(show, Math.max(0, beat - 22), beat + 14, function (b) {
      if (b < at) return told(first, b);
      const st = told(then, b);
      return Object.assign(st, { p: then ? Math.min(1, p0 + (1 - p0) * (b - at) / Math.max(1, then - at)) : Math.max(p0, st.p) });
    });
    if (r.bad.length) bad.push((first || 'by ear') + ' to ' + (then || 'by ear') + ' beats at beat ' + at + ': ' + r.bad[0]);
  }
  assert.deepEqual(bad, []);
});
for (const show of SHOWS) for (const [chapter, beat] of show.away) test(show.name + ', on the decks: one hot cue forward inside the ' + chapter + ', by 8 and by 16 beats, from before its moment at beat ' + beat + ' and from inside it, pops nothing', function () {
  const bad: string[] = [], length = CHAPTERS.filter(function (x) { return x.chapter === chapter; }).map(function (x) { return x.toBeat - x.fromBeat; })[0];
  for (const from of [beat - 18, beat - 10, beat - 3, beat, beat + 4]) for (const by of [8, 16]) {
    if (from + by > length - 4) continue; // (that is no longer inside it)
    let was: Seen | null = null, cued = false, seen = 0;
    const { rig, deck } = onDeck(show, start(chapter) + from - (chapter === 'groove' ? 28 : 8), function (now, _s, r) {
      const st = r.director.cur.clock.story;
      if (was && cued && st.chapter === chapter) { seen++; const what = pop(show, was, now); if (what && bad.length < 12) bad.push('from beat ' + from + ' by ' + by + ', at ' + st.beatsIn.toFixed(2) + ': ' + what); }
      was = now;
    });
    while (deck.ms < ms(start(chapter) + from)) rig.step();
    cued = true; deck.ms = ms(start(chapter) + from + by); rig.run(6 * BEAT / 1000);
    assert.ok(seen > 30, 'looked at ' + seen + ' frames after the cue');
  }
  assert.deepEqual(bad, []);
});
test('Logo Tunnel, on the decks: one cue of eight beats back in a breakdown of 44, too short for its moment, switches nothing', function () {
  const parts = [['intro', 1], ['groove', 5], ['breakdown', 21], ['build', 32], ['drop', 40], ['outro', 62]].map(function ([chapter, bar]) { return { chapter: chapter as Chapter, bar: bar as number }; });
  const show = SHOWS[2], bad: string[] = [];
  let was: Seen | null = null, cued = false;
  const { rig, deck } = onDeck(show, 80 + 12, function (now, _s, r) { if (was && cued) { const what = pop(show, was, now); if (what) bad.push('beat ' + r.director.cur.clock.story.beatsIn.toFixed(2) + ': ' + what); } was = now; }, parts);
  while (deck.ms < ms(80 + 24)) rig.step();
  assert.equal(rig.director.cur.clock.story.chapter, 'breakdown');
  assert.ok(Math.abs(rig.director.cur.clock.story.beatsIn + (rig.director.cur.clock.story.beatsLeft || 0) - 44) < 1, 'it is 44 beats long');
  cued = true; deck.ms = ms(80 + 16); rig.run(10 * BEAT / 1000);
  assert.deepEqual(bad.slice(0, 4), []);
});

/** Plays `show` from `from` beats into the chapter, cues once (from this beat of it onto that one), and says at which beat of the track's own count the logo is first away after that. */
function awayFrom(show: Show, chapter: Chapter, beat: number, least: number, from: number, cue: [number, number] | null): number {
  let cued = !cue, first = NaN;
  const { rig, deck } = onDeck(show, start(chapter) + from, function (now, _s, r) {
    const st = r.director.cur.clock.story;
    if (cued && first !== first && st.chapter === chapter && st.beatsIn > beat - 16 && (inPicture(now) ? now.hidden : 1) >= least * 0.8) first = st.beatsIn;
  });
  if (cue) { while (deck.ms < ms(start(chapter) + cue[0])) rig.step(); deck.ms = ms(start(chapter) + cue[1]); rig.run(0.2); cued = true; }
  while (first !== first && deck.ms < ms(start(chapter) + beat + 8)) rig.step();
  return first;
}
for (const show of SHOWS) for (const [chapter, beat, least] of show.away) test(show.name + ', on the decks: after one hot cue inside the ' + chapter + ' the logo goes away where the track\'s own count says, at beat ' + beat, function () {
  const plain = awayFrom(show, chapter, beat, least, chapter === 'groove' ? -4 : 2, null);
  assert.ok(Math.abs(plain - beat) < 14, 'it goes away as the track simply plays, at beat ' + plain.toFixed(1));
  // back to the chapter's first beat from deep inside it, and eight beats back (as far as a loop may go)
  for (const cue of [[beat, 0], [14, 6]] as Array<[number, number]>) {
    const got = awayFrom(show, chapter, beat, least, chapter === 'groove' && cue[0] < 20 ? -4 : cue[0] - (chapter === 'groove' ? 20 : 6), cue);
    assert.ok(Math.abs(got - plain) < 1.5, 'cued from beat ' + cue[0] + ' back to ' + cue[1] + ': away at beat ' + got.toFixed(1) + ' of the track\'s count, not at ' + plain.toFixed(1));
  }
});
