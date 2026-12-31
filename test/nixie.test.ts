// Nixie's story: what each chapter asks for, that any chapter follows any other at any moment with no jump (a drop cuts),
// that the five find the logo a letter at a time and keep it small till the drop, that it never throws or writes a
// non-number whatever the page hands it, and that its shaders hold no maths that GLSL leaves undefined (a NaN on some
// GPUs, a black blot after the bloom). Its own exit and entrance (the tubes' power): exactly the usual show at rest,
// run back frame for frame, bounded.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  climb, DIGITS, emptyLook, Face, faceOf, FZ, LETTER_X, Look, LOOK_KEYS, lookOf, MOVES, nixie, NixieDriver, PowerStyle,
  TubePower, tubePower, tubeStrike, viewNo,
} from '../src/visualizer/scenes/nixie';
import { LETTER_CENTERS, LOGO_WIDTH } from '../src/visualizer/logo';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, StoryClock, STORY_AT_REST, Told } from '../src/visualizer/story';
import { Cdj, MAP, ms, named, Rig } from './cdj';

function audio(): AudioFrame {
  return {
    time: 0, dt: 0, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  };
}
function frame(a: AudioFrame | undefined): Frame {
  return Object.assign({ audio: a as AudioFrame, t: 0, beats: 0, travel: 0, dt: 1 / 60, colors: null as unknown as Frame['colors'], variant: 0, story: STORY_AT_REST }, AT_REST);
}
function story(chapter: Chapter, o?: Partial<Story>): Story { return Object.assign({}, STORY_AT_REST, { chapter }, o); }

/** Every number the driver writes, by name (arrays, vectors and the matrix spread out). */
function numbers(d: NixieDriver): Array<[string, number]> {
  const out: Array<[string, number]> = [], u = d.uniforms as unknown as Record<string, { value: unknown }>;
  const push = function (v: unknown, n: string): void {
    if (typeof v === 'number') out.push([n, v]);
    else if (Array.isArray(v)) v.forEach(function (x, i) { push(x, n + '[' + i + ']'); });
    else (v as { toArray(): number[] }).toArray().forEach(function (x, i) { out.push([n + '.' + i, x]); });
  };
  Object.keys(u).forEach(function (k) { push(u[k].value, k); });
  return out;
}
/** How far a beat of the music lies after (or before, negative) the nearest beat, or the nearest line of `every`. */
function offBeat(x: number, every = 1): number { return x - Math.round(x / every) * every; }
function notNumbers(d: NixieDriver): string { return numbers(d).filter(function (n) { return !Number.isFinite(n[1]); }).map(function (n) { return n[0]; }).join(' '); }

/** What the story asks of this driver now: its chapter's count brought onto the music's beats, as the driver has it. */
function asked(d: NixieDriver, s: Story, variant: number, o: Look): Look {
  const l = d as unknown as { late: number; lateBar: number };
  assert.ok(Math.abs(l.late) <= 0.5 && Math.abs(l.lateBar) <= 2, 'more than half a beat or half a bar off: ' + l.late + ', ' + l.lateBar);
  return lookOf(s, variant, o, l.late, l.lateBar);
}

/** A track: chapters with their lengths in beats. The story at a beat of it, as the decks give it (or the microphone). */
type Track = Array<[Chapter, number]>;
function storyOf(tr: Track, beat: number, mic: boolean): Story {
  let from = 0, i = 0, drops = 0;
  while (i < tr.length - 1 && beat >= from + tr[i][1]) { if (tr[i][0] === 'drop') drops++; from += tr[i][1]; i++; }
  if (tr[i][0] === 'drop') drops++;
  const len = tr[i][1], b = beat - from;
  return { chapter: tr[i][0], p: Math.min(1, b / len), beatsIn: b, beatsLeft: mic ? null : Math.max(0, len - b), toDrop: !mic && tr[i][0] === 'build' ? len - b : null, drops, vocal: 0,
    source: mic ? 'microphone' : 'decks', entered: false, from: i ? tr[i - 1][0] : null };
}
/** Plays a track through a driver at 60 frames a second. */
function play(d: NixieDriver, tr: Track, look: (f: Frame, beat: number) => void, o: { bpm?: number; mic?: boolean; shape?: (f: Frame, n: number) => Frame } = {}): void {
  const bpm = o.bpm || 126, a = audio(), f = frame(a), end = tr.reduce(function (s, c) { return s + c[1]; }, 0);
  a.bpm = bpm;
  for (let n = 0; ; n++) {
    const beat = n / 60 * bpm / 60;
    if (beat >= end) return;
    const s = storyOf(tr, beat, !!o.mic), quiet = s.chapter === 'breakdown', bi = Math.floor(beat);
    a.beatPos = beat; a.beatIndex = bi; a.beatPhase = beat - bi; a.beatInBar = bi % 4;
    a.kick = quiet ? 0 : Math.exp(-a.beatPhase * 5); a.beat = quiet ? 0 : Math.exp(-a.beatPhase * 5); a.bass = quiet ? 0.1 : 0.6; a.intensity = quiet ? 0.15 : 1;
    f.t = n / 60; f.beats = beat; f.travel = beat * (quiet ? 0.2 : 1); f.variant = Math.floor(beat / 16); f.story = s;
    const g = o.shape ? o.shape(f, n) : f;
    d.update(g);
    look(g, beat);
  }
}
const TRACK: Track = [['intro', 32], ['groove', 64], ['breakdown', 48], ['build', 32], ['drop', 16], ['peak', 48], ['breakdown', 32], ['build', 16], ['drop', 16], ['peak', 32], ['outro', 48]];

// ---- The story ----

test('a whole track with two breakdowns: every number stays a number, in the range of its kind', function () {
  for (const mic of [false, true]) {
    const d = new NixieDriver();
    play(d, TRACK, function (f, beat) {
      const at = f.story.chapter + ', beat ' + beat.toFixed(2), u = d.uniforms;
      assert.equal(notNumbers(d), '', at);
      for (let i = 0; i < 5; i++) {
        assert.ok(u.uNxPow.value[i] >= 0 && u.uNxPow.value[i] <= 1, at + ': power ' + u.uNxPow.value[i]);
        const v = u.uNxFace.value[i];
        assert.ok(v.x >= 0 && v.x <= 14 && v.x === Math.floor(v.x) && v.y >= 0 && v.y <= 14 && v.z >= 0 && v.z <= 1 && v.w >= 0 && v.w <= 1, at + ': face ' + v.toArray().join(' '));
      }
      for (const x of u.uNxSet.value.toArray().concat(u.uNxFar.value.toArray())) assert.ok(x >= 0 && x <= 1, at + ': a share of ' + x);
      assert.ok(d.camera.position.y >= 0.5, at + ': the camera is under the bench');
      assert.ok(d.camera.fov > 15 && d.camera.fov < 80, at + ': a lens of ' + d.camera.fov);
    }, { mic });
  }
});

test('any chapter follows any other at any moment: nothing jumps, and only a drop cuts', function () {
  // the most one frame may move each number at 126 BPM (a share: 0.075)
  const step: { [k: string]: number } = { lift: 0.9, px: 1.2, py: 0.9, pz: 1.4, tx: 1.2, ty: 1.2, tz: 7, fov: 1.8, roll: 0.02, rows: 36, fly: 0.3, gone: 2, wave: 0.12 };
  // a long peak travels: into each of its views, and out of each (`deep`: how many beats the chapter before has gone on)
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (const [at, deep] of [[0, 18], [21, 18]].concat(to === 'peak' ? [[46, 18], [90, 18], [150, 18]] : from === 'peak' ? [[0, 25], [0, 60], [0, 110], [0, 150]] : [])) {
    if (from === to) continue;
    const d = new NixieDriver(), a = audio(), f = frame(a), turn = 40 + 7 * 2.1;
    a.intensity = 1;
    let was: Look | null = null, lit: number[] = [];
    const drops = to === 'peak' || from === 'peak' ? 1 : 0, name = from + ' at beat ' + deep + ' to ' + to + ' (' + at + ' beats in)';
    for (let n = 0; n < 60 * 16.5; n++) { // on past the phrase line at beat 64, and its shot's glide
      const beat = 40 + n / 60 * 2.1;
      f.story = beat < turn ? story(from, { beatsIn: deep + beat - 40, p: 0.4, drops }) : story(to, { beatsIn: at + beat - turn, p: Math.min(1, (at + beat - turn) / 32), drops, from });
      a.beatPos = beat; a.beatPhase = beat % 1; a.beatIndex = Math.floor(beat);
      f.t = n / 60; f.travel = beat; f.variant = Math.floor(beat / 16);
      d.update(f);
      assert.equal(notNumbers(d), '', name);
      const now = Object.assign({}, d.look), u = d.uniforms;
      // and what the look does not hold: each tube's power, the room, the switch, the hit's flash and ring, how loud the bloom is
      const light = u.uNxPow.value.concat([u.uNxRoom.value, u.uNxClick.value, u.uNxFlash.value, u.uNxRing.value.y, d.bloom * 4]);
      if (lit.length && f.story.chapter !== 'drop') light.forEach(function (x, i) { assert.ok(Math.abs(x - lit[i]) <= (i === 6 ? 0.3 : 0.16), name + ': light ' + i + ' jumps from ' + lit[i].toFixed(3) + ' to ' + x.toFixed(3) + ' at ' + (beat - turn).toFixed(2) + ' beats'); });
      lit = light;
      if (was && f.story.chapter !== 'drop') {
        for (const k of LOOK_KEYS) {
          assert.ok(Math.abs(now[k] - was[k]) <= (step[k] || 0.075), name + ': ' + k + ' jumps from ' + was[k].toFixed(3) + ' to ' + now[k].toFixed(3) + ' at ' + (beat - turn).toFixed(2) + ' beats');
        }
      }
      was = now;
    }
    const want = asked(d, f.story, f.variant, emptyLook());
    for (const k of LOOK_KEYS) assert.ok(Math.abs(d.look[k] - want[k]) < 1e-9, name + ': ' + k + ' has not arrived');
  }
});

test('between two chapters every number stays between what was shown and what is asked for', function () {
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to) continue;
    const d = new NixieDriver(), a = audio(), f = frame(a), want = emptyLook();
    let was: Look | null = null;
    for (let n = 0; n < 60 * 8; n++) {
      const beat = 1 + n / 60 * 2.1, first = n < 60;
      f.story = first ? story(from, { beatsIn: 30 + beat, p: 0.5, drops: 1 }) : story(to, { beatsIn: beat - 1 - 2.1, p: Math.min(1, (beat - 3.1) / 32), beatsLeft: 34, drops: 1, from });
      a.beatPos = beat; a.beatPhase = beat % 1; a.beatIndex = Math.floor(beat);
      f.t = 1 + n / 60; f.travel = beat;
      d.update(f);
      if (first) { was = Object.assign({}, d.look); continue; }
      asked(d, f.story, 0, want);
      for (const k of LOOK_KEYS) {
        const lo = Math.min(was![k], want[k]) - 1e-9, hi = Math.max(was![k], want[k]) + 1e-9;
        assert.ok(d.look[k] >= lo && d.look[k] <= hi, from + ' to ' + to + ': ' + k + ' is ' + d.look[k] + ', not between ' + lo + ' and ' + hi);
      }
    }
  }
});

test('a deck loops the last beats of a build: the picture holds, nothing runs backwards, nothing piles up', function () {
  for (const loop of [1, 2, 4]) {
    const d = new NixieDriver(), a = audio(), f = frame(a);
    let was: Look | null = null, n = 0;
    const at = function (b: number, look: boolean): void {
      f.story = story('build', { beatsIn: b, p: b / 32, beatsLeft: 32 - b, from: 'groove' });
      n++; f.t = n / 60; f.travel = a.beatPos = b + 64; a.beatPhase = b % 1; a.beatIndex = 64 + Math.floor(b);
      d.update(f);
      const now = Object.assign({}, d.look);
      if (look && was) {
        assert.ok(now.rows >= was.rows - 1e-9 && now.race >= was.race - 1e-9 && now.glow >= was.glow - 1e-9, 'a loop of ' + loop + ': it runs back at beat ' + b.toFixed(2));
        assert.ok(Math.abs(now.py - was.py) < 0.3 && Math.abs(now.pz - was.pz) < 0.6, 'a loop of ' + loop + ': the camera leaps at beat ' + b.toFixed(2));
      }
      was = now;
    };
    for (let b = 0; b < 32; b += 0.035) at(b, b > 6);
    for (let k = 0; k < 8; k++) for (let b = 32 - loop; b < 32; b += 0.035) at(b, true);
    const want = asked(d, f.story, 0, emptyLook());
    for (const k of LOOK_KEYS) assert.ok(Math.abs(d.look[k] - want[k]) < 0.05 * (1 + Math.abs(want[k])), k + ' after the loops');
  }
});

test('a long way back inside a chapter is a jump: the picture goes there', function () {
  const d = new NixieDriver();
  play(d, [['build', 30]], function () { /* */ }, { mic: false });
  const f = frame(audio());
  for (let n = 0; n < 200; n++) { f.t = 60 + n / 60; f.audio.beatPos = f.travel = 100 + n / 30; f.audio.beatIndex = Math.floor(f.audio.beatPos); f.story = story('build', { beatsIn: 2 + n / 30, p: (2 + n / 30) / 64, beatsLeft: 62 - n / 30 }); d.update(f); }
  assert.ok(Math.abs(d.look.rows - asked(d, f.story, 0, emptyLook()).rows) < 1e-9);
});

test('bars and phrases are the music\'s: a drop that moves the count moves them with it', function () {
  // the page sets beatIndex to the drop's downbeat; beatPos runs on
  const d = new NixieDriver(), a = audio(), f = frame(a);
  for (let n = 0; n < 400; n++) {
    const pos = 37.3 + n / 28, i = Math.floor(pos) - 37;
    a.beatPos = pos; a.beatPhase = pos % 1; a.beatIndex = i; a.beatInBar = i % 4; f.t = 1 + n / 60; f.travel = pos; f.story = story('groove', { beatsIn: 20 + n / 28 });
    d.update(f);
    assert.equal(d.uniforms.uNxBeat.value.x, i);
    assert.equal(d.uniforms.uNxBeat.value.z, i % 4);
    for (const k of FIVE) assert.equal(d.uniforms.uNxFace.value[k].x, face(f.story, i + a.beatPhase, d.look.race, k).now);
  }
});

test('nothing pops where a count comes round: the beat, the rows flown, the way through the forest', function () {
  const src = shaders().map(function (x) { return x[1]; }).join('\n'), ROUND = 4608;
  assert.ok(src.indexOf('ROUND = ' + ROUND + '.0') >= 0, 'the shaders know the count');
  // every whole number of beats or rows a pattern turns in goes into it
  for (const n of [2, 4, 8, 9, 12, 16, 32, 64, 128]) assert.equal(ROUND % n, 0, n + ' does not go into ' + ROUND);
  assert.equal(ROUND * 0.375 % 1, 0, 'the arms of the spiral');
  assert.equal(4096 * 1.5 % 64, 0, 'the forest comes round'); assert.equal(4096 * 1.5 * 1.25 % 64, 0, 'and its smoke');
  // the flight over the seam: the rows run on
  const d = new NixieDriver(), a = audio(), f = frame(a);
  (d as unknown as { scroll: number }).scroll = 0;
  let was = -1, seam = 0;
  for (let n = 0; n < 600; n++) {
    a.beatPos = n / 26; a.beatPhase = a.beatPos % 1; a.beatIndex = Math.floor(a.beatPos); f.t = 1 + n / 60; f.travel = a.beatPos; f.story = story('peak', { beatsIn: 30 + a.beatPos, drops: 1 });
    if (n === 100) (d as unknown as { scroll: number }).scroll = FZ * ROUND - 3;
    d.update(f);
    const v = d.uniforms.uNxField.value, at = v.x * FZ + v.y;
    assert.ok(v.y >= 0 && v.y < FZ + 1e-6 && v.x >= 0 && v.x < ROUND);
    if (n > 101) { const step = (at - was + FZ * ROUND) % (FZ * ROUND); assert.ok(step >= 0 && step < 1, 'the field leaps by ' + step); if (at < was) seam++; }
    was = at;
  }
  assert.equal(seam, 1, 'the seam was crossed');
});

test('a returning scene shows what a fresh one shows, also when the director does not say so', function () {
  const d = new NixieDriver(), fresh = new NixieDriver(), twin: string[] = [];
  play(fresh, [['peak', 10]], function () { twin.push(snap(fresh)); });
  play(d, [['intro', 3]], function () { /* */ });
  let n = 0;
  play(d, [['peak', 10]], function () { assert.equal(snap(d), twin[n], 'frame ' + n); n++; });
});

/** Plays a list of story positions, one a frame, through a driver; `look` sees each frame. */
function dj(d: NixieDriver, at: Array<[Chapter, number, number, Chapter | null]>, len: number, look: (i: number) => void, mic = false): void {
  const a = audio(), f = frame(a);
  a.intensity = 1;
  at.forEach(function ([c, b, drops, from], i) {
    const pos = 100 + i * 0.038;
    a.beatPos = pos; a.beatIndex = Math.floor(pos); a.beatPhase = pos % 1; a.beat = Math.exp(-a.beatPhase * 5);
    f.t = 1 + i / 60; f.travel = pos; f.variant = 3;
    f.story = story(c, { beatsIn: b, p: Math.min(1, b / len), beatsLeft: mic ? null : Math.max(0, len - b), toDrop: !mic && c === 'build' ? Math.max(0, len - b) : null, drops, from });
    d.update(f);
    assert.equal(notNumbers(d), '', c + ' at ' + b);
    look(i);
  });
}
/** The most one frame may move what is seen, outside a drop's own first beat. */
const STEP: { [k: string]: number } = { lift: 1.2, px: 1.6, py: 1.2, pz: 1.8, tx: 1.6, ty: 1.8, tz: 14, fov: 2.6, roll: 0.03, rows: 75, fly: 0.5, gone: 5, wave: 0.2 };
function noStep(d: NixieDriver, was: Look | null, name: string): Look {
  const now = Object.assign({}, d.look);
  if (was) for (const k of LOOK_KEYS) assert.ok(Math.abs(now[k] - was[k]) <= (STEP[k] || 0.1), name + ': ' + k + ' steps from ' + was[k].toFixed(3) + ' to ' + now[k].toFixed(3));
  return now;
}
test('a jump inside a chapter, a cue into the middle of a drop, a second drop out of the first: it glides', function () {
  const rows: Array<[string, [Chapter, number, number], [Chapter, number, number]]> = [
    ['the breakdown, beat 2 to 10', ['breakdown', 2, 0], ['breakdown', 10, 0]], ['the intro, beat 5 to 20', ['intro', 5, 0], ['intro', 20, 0]],
    ['the build, beat 2 to 28', ['build', 2, 0], ['build', 28, 0]], ['the first peak to the second', ['peak', 20, 1], ['peak', 20, 2]],
    ['the groove into the middle of a drop', ['groove', 20, 0], ['drop', 7, 1]], ['the peak back into the drop', ['peak', 8, 1], ['drop', 8, 1]],
    ['the first breakdown to the second', ['breakdown', 30, 0], ['breakdown', 30, 1]], ['the first drop to the second', ['drop', 9, 1], ['drop', 9, 2]],
  ];
  for (const mic of [false, true]) for (const [name, a, b] of rows) {
    const d = new NixieDriver(), at: Array<[Chapter, number, number, Chapter | null]> = [];
    for (let i = 0; i < 40; i++) at.push([a[0], a[1] + i * 0.038, a[2], null]);
    for (let i = 0; i < 240; i++) at.push([b[0], b[1] + i * 0.038, b[2], a[0] === b[0] ? null : a[0]]);
    let was: Look | null = null;
    dj(d, at, 32, function (i) { was = noStep(d, was, name + ', frame ' + (i - 40)); }, mic);
  }
});
test('loops of half a beat to sixteen in every chapter, also over the line to the next: no step, no strobe, and it comes to rest', function () {
  const next: { [c: string]: Chapter } = { intro: 'groove', groove: 'breakdown', breakdown: 'build', build: 'drop', drop: 'peak', peak: 'breakdown', outro: 'outro' };
  for (const c of CHAPTERS) for (const loop of [0.5, 1, 2, 4, 16]) for (const over of [0, 0.5]) {
    // the loop ends `over` of its length past the chapter's end
    const d = new NixieDriver(), at: Array<[Chapter, number, number, Chapter | null]> = [], len = 24, end = len - 0.01 + loop * over;
    const put = function (b: number): void { const past = b >= len; at.push([past ? next[c] : c, past ? b - len : b, c === 'peak' || c === 'drop' || (past && next[c] === 'drop') ? 1 : 0, past ? c : null]); };
    for (let b = end - loop - 2; b < end; b += 0.038) put(b);
    for (let n = 0; n < 12; n++) for (let b = end - loop; b < end; b += 0.038) put(b);
    let was: Look | null = null, hits = 0, last = -99, flash = 0;
    dj(d, at.slice(0, 1500), len, function (i) {
      const s = at[i], name = c + ', a loop of ' + loop + (over ? ' over its end' : '') + ', frame ' + i, now = d.uniforms.uNxFlash.value;
      if (s[0] === 'drop' && s[1] < 1) was = Object.assign({}, d.look); else was = noStep(d, was, name);
      if (now > flash + 0.2) { hits++; assert.ok(i - last >= 119, name + ': two flashes in ' + (i - last) + ' frames'); assert.ok(s[0] === 'drop' && s[1] < 0.3, name + ': a flash with no hit under it'); last = i; }
      flash = now;
    });
    if (c !== 'build' && c !== 'drop') assert.equal(hits, 0, c + ': a flash');
  }
});
test('the race runs as fast at any place in the track, and the breath before the drop is let out in a loop', function () {
  const counts = [64, 1024, 5000].map(function (from) {
    const d = new NixieDriver(), a = audio(), f = frame(a);
    let turns = 0, was = -1;
    for (let n = 0; n < 480; n++) {
      const b = n / 28;
      a.beatPos = from + b; a.beatIndex = Math.floor(a.beatPos); a.beatPhase = a.beatPos % 1; f.t = 1 + n / 60; f.travel = a.beatPos;
      f.story = story('build', { beatsIn: b, p: b / 32, beatsLeft: 32 - b });
      d.update(f);
      const x = d.uniforms.uNxFace.value[2].x;
      if (x !== was) turns++;
      was = x;
    }
    return turns;
  });
  for (const n of counts) assert.ok(Math.abs(n - counts[0]) <= 3 && n > 60, 'numbers in seventeen beats: ' + counts.join(', '));
  const d = new NixieDriver(), at: Array<[Chapter, number, number, Chapter | null]> = [];
  for (let b = 28; b < 32; b += 0.038) at.push(['build', b, 0, 'groove']);
  const first = at.length;
  for (let k = 0; k < 6; k++) for (let b = 31; b < 32; b += 0.038) at.push(['build', b, 0, 'groove']);
  let least = 1;
  dj(d, at, 32, function (i) { const l = d.uniforms.uNxField.value.w; if (i < first) least = Math.min(least, l); });
  assert.ok(least < 0.15, 'no breath before the drop: ' + least);
  assert.ok(d.uniforms.uNxField.value.w > 0.9, 'the loop holds its breath: ' + d.uniforms.uNxField.value.w);
});
test('from one chapter to the next the numbers roll, and a tube waits for its turn', function () {
  const d = new NixieDriver();
  let was = [0, 0, 0, 0, 0], leaps = 0;
  play(d, [['groove', 32], ['breakdown', 8]], function (f) {
    const now = d.uniforms.uNxFace.value.map(function (v) { return v.z < 0.5 ? v.y : v.x; }); // what is seen
    if (f.story.chapter === 'breakdown' && f.story.beatsIn < 0.04) leaps = now.filter(function (x, i) { return x !== was[i]; }).length;
    was = now;
  });
  assert.ok(leaps <= 1, leaps + ' tubes change on the line');
  // tube 5's turn comes a fifth of a beat into the beat: till then it shows what it showed
  const g = story('groove');
  for (let b = 0; b < 64; b++) {
    if (b % 4 === 0 && face(g, b + 0.9, 0, 4).now === 14) continue; // it lands on its letter in this beat: that begins at once
    const before = face(g, b - 0.02, 0, 4), at = face(g, b + 0.1, 0, 4); assert.equal(at.mix < 0.5 ? at.was : at.now, before.now, 'beat ' + b);
  }
});

test('a long chapter ends in another place than it began: the breakdown, the groove, the peak', function () {
  const at = function (c: Chapter, p: number, drops: number): Look { return lookOf(story(c, { beatsIn: 12 + 130 * p, p, beatsLeft: 142 - 142 * p, drops }), 0, emptyLook()); };
  for (const [c, k, drops] of [['breakdown', 'deep', 0], ['breakdown', 'deep', 1], ['groove', 'work', 0], ['peak', 'fold', 1]] as Array<[Chapter, 'deep' | 'work' | 'fold', number]>) {
    let was = -1;
    for (const p of [0, 0.25, 0.5, 0.75, 1]) { const x = at(c, p, drops)[k]; assert.ok(x > was + 0.08, c + ': ' + k + ' stands still at ' + p); was = x; }
  }
});

test('a chapter of two beats or of ten minutes, a build that never says how long it is: the picture stands', function () {
  for (const chapter of CHAPTERS) for (const [len, left] of [[2, 1], [1200, 400], [1200, null]] as Array<[number, number | null]>) {
    const s = story(chapter, { beatsIn: left === null ? len : len - left, beatsLeft: left, p: left === null ? 1 : 1 - left / len, drops: 1 });
    const l = lookOf(s, 1e6 + 1, emptyLook());
    for (const k of LOOK_KEYS) assert.ok(Number.isFinite(l[k]), chapter + ': ' + k + ' ' + l[k]);
    assert.ok(l.fov > 15 && l.fov < 80 && Math.abs(l.pz) < 60, chapter + ': the camera is gone');
  }
});

test('in a build more tubes light up every bar, and never fewer', function () {
  for (const len of [8, 16, 32, 64]) {
    let was = -1;
    for (let b = 0; b <= len; b += 0.125) {
      const c = climb({ p: b / len, beatsIn: b, beatsLeft: len - b });
      assert.ok(c >= was && c >= 0 && c <= 1, len + ' beats: ' + c + ' after ' + was);
      if (b % 4 === 0 && b < len) assert.ok(climb({ p: 0, beatsIn: b + 1.5, beatsLeft: len - b - 1.5 }) > c, len + ' beats: nothing lights up in the bar at ' + b);
      was = c;
    }
    assert.equal(was, 1);
  }
  assert.equal(climb({ p: 0.4, beatsIn: 9, beatsLeft: null }), 0.4, 'a build of unknown length: as far as it says itself');
});

test('every chapter after every other, begun at any half beat: nothing the shaders are handed steps in one frame', function () {
  // what runs by itself (the beat, the flight, slow time) and what a tube shows are left out: they step or come round on purpose
  const free = /^uNx(Beat|Face|Time|Hit|Pat|InCam|Air\.1|Field\.[01]|In\.[01]|Sky\[\d\]\.[012])/, most: { [k: string]: number } = {
    'uNxField.2': 75, uNxLift: 1.8, uNxHero: 5, 'uNxHero.1': 0.12, uNxCam: 1.8, 'uNxRing.0': 4000, uNxFlash: 0.3, uNxLvl: 0.45, uNxPow: 0.16, uNxClick: 0.3, uNxIn: 0.35 };
  const limit = function (n: string): number { const k = Object.keys(most).filter(function (x) { return n.indexOf(x) === 0; }).sort(function (x, y) { return y.length - x.length; })[0]; return k ? most[k] : 0.12; };
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (let half = 0; half < 8; half++) {
    if (from === to || to === 'drop') continue;
    const deep = from === 'peak' ? [11, 60, 82, 110, 130][half % 5] : 11;
    const d = new NixieDriver(), a = audio(), f = frame(a), turn = 66 + half / 2;
    a.intensity = 1;
    let was: Array<[string, number]> = [];
    for (let n = 0; n < 200; n++) {
      const beat = turn - 2 + n * 0.036, bi = Math.floor(beat), drops = from === 'drop' || from === 'peak' || to === 'peak' ? 1 : 0;
      f.story = beat < turn ? story(from, { beatsIn: deep + beat - turn, p: 0.3, beatsLeft: 48, drops }) : story(to, { beatsIn: beat - turn, p: (beat - turn) / 32, beatsLeft: 32 - beat + turn, drops, from });
      a.beatPos = beat; a.beatIndex = bi; a.beatPhase = beat - bi; a.beatInBar = bi % 4; a.beat = Math.exp(-a.beatPhase * 5);
      f.t = 1 + n / 60; f.travel = beat; f.variant = Math.floor(beat / 16);
      d.update(f);
      const now = numbers(d);
      if (was.length) now.forEach(function (x, i) {
        if (!free.test(x[0])) assert.ok(Math.abs(x[1] - was[i][1]) <= limit(x[0]), from + ' to ' + to + ' on the half beat ' + half + ': ' + x[0] + ' steps from ' + was[i][1].toFixed(3) + ' to ' + x[1].toFixed(3) + ' at ' + (beat - turn).toFixed(2));
      });
      was = now;
    }
  }
});

test('the switch, the tubes and the rows of the build come on the music\'s beats and bars, wherever the chapter began', function () {
  for (const off of [0, 0.3, 0.5, 0.8, 1.6, 2.4]) {
    const d = new NixieDriver(), a = audio(), f = frame(a);
    let click = -1, first = -1, rows = 0, still = false;
    const steps: number[] = [];
    for (let n = 0; n < 900; n++) {
      const beat = 16 + off + n / 30, bi = Math.floor(beat), b = beat - 16 - off;
      a.beatPos = beat; a.beatIndex = bi; a.beatPhase = beat - bi; a.beatInBar = bi % 4;
      f.t = 1 + n / 60; f.travel = beat; f.story = story('intro', { beatsIn: b, p: b / 32, beatsLeft: 32 - b });
      d.update(f);
      if (click < 0 && d.uniforms.uNxClick.value > 0.99) click = beat;
      if (first < 0 && d.uniforms.uNxPow.value[1] > 0) first = beat;
    }
    // the switch is down on the beat, the tube begins on it: a frame is a thirtieth of a beat here
    assert.ok(offBeat(click) > -0.05 && offBeat(click) < 0.08 && offBeat(first) >= 0 && offBeat(first) < 0.05, off + ': the switch at ' + click.toFixed(2) + ', the second tube at ' + first.toFixed(2));
    const e = new NixieDriver();
    for (let n = 0; n < 900; n++) {
      const beat = 16 + off + n / 30, bi = Math.floor(beat), b = beat - 16 - off;
      a.beatPos = beat; a.beatIndex = bi; a.beatPhase = beat - bi; a.beatInBar = bi % 4;
      f.t = 1 + n / 60; f.travel = beat; f.story = story('build', { beatsIn: b, p: b / 32, beatsLeft: 32 - b, from: 'groove' });
      e.update(f);
      const r = e.look.rows;
      if (b > 5 && still && r - rows > 0.005) steps.push(beat); // they begin to come
      still = r - rows <= 0.005;
      rows = r;
    }
    assert.ok(steps.length >= 5, 'rows come ' + steps.length + ' times');
    for (const x of steps) assert.ok(offBeat(x, 4) >= 0 && offBeat(x, 4) < 0.15, off + ': rows come at beat ' + x.toFixed(2) + ' of the music, not on a bar');
  }
});

test('whatever strikes does it on the music\'s beat: a chapter begun off the beat moves only what is slow', function () {
  // The same music twice, the chapter begun on a bar and up to half a beat beside it. What rides on the chapter's raw count
  // is then that much early or late: a slow move hardly shows it (a third of what it moves in the two beats around, at the
  // most), a strike does (half of it and more). Left out: the camera, and what is added up from the chapter's first frame.
  const free = /^uNx(Cam|InCam|InX|InY|InZ|InEye|Px|Time|Field\.[01]|In\.0)/, per = 24;
  for (const c of CHAPTERS) for (const off of [-0.45, -0.25, 0.25, 0.45]) {
    if (c === 'drop') continue; // it begins where its hit is seen
    const runs = [0, off].map(function (o): Array<Array<[string, number]>> {
      const d = new NixieDriver(), a = audio(), f = frame(a), out: Array<Array<[string, number]>> = [];
      a.intensity = 1; a.bpm = 120; f.dt = 1 / 2 / per;
      for (let n = 0; n < 34 * per; n++) {
        const beat = 62 + n / per, bi = Math.floor(beat), b = beat - 64 - o;
        a.beatPos = beat; a.beatIndex = bi; a.beatPhase = beat - bi; a.beatInBar = bi % 4; a.beat = Math.exp(-a.beatPhase * 5);
        f.t = 1 + n * f.dt; f.travel = beat; f.story = story(c, { beatsIn: b, p: b / 32, beatsLeft: 32 - b });
        if (b >= 0) d.update(f);
        out.push(numbers(d));
      }
      return out;
    });
    runs[0][0].forEach(function (x, i) {
      if (free.test(x[0]) || (c === 'build' && /Face/.test(x[0]))) return;
      const line = runs[0].map(function (r) { return r[i][1]; }), all = Math.max(...line) - Math.min(...line);
      for (let n = 3 * per; n < line.length - per; n++) { // from the first beat to the last but one
        const near = line.slice(n - per, n + per + 1), moves = Math.max(...near) - Math.min(...near), apart = Math.abs(runs[1][n][i][1] - line[n]);
        if (moves > 0.02 * all) assert.ok(apart <= 0.39 * moves, c + ' begun ' + off + ' off the beat: ' + x[0] + ' is ' + apart.toFixed(3) + ' apart at beat ' + (n / per - 2).toFixed(2) + ', where it moves by ' + moves.toFixed(3));
      }
    });
  }
});

// ---- On the page's own deck clock (cdj.ts: what a player says, the decks, the director) ----

const NIGHT = 60 / 138; // a beat of the made-up track, in seconds
/** The show alone on the page, and a deck to put on. */
function booth(ear: Partial<AudioFrame> & { build?: number } = {}): { r: Rig; d: NixieDriver; deck: (beat: number, phase: number) => Cdj; each: (look: (f: Frame) => void) => void } {
  const r = new Rig({ 'A|nobody|167': 'nixie' }, ['Nixie']), d = new NixieDriver();
  r.ear = ear;
  r.director.scenes.forEach(function (s) { s.story = nixie.story; });
  return {
    r, d,
    deck: function (beat, phase) {
      const c = new Cdj(1);
      c.precisePhase = phase;
      r.send({ t: 'track', deck: 1, analysis: named('A') });
      c.ms = ms(beat); c.playing = c.onAir = true;
      r.cdjs.push(c);
      return c;
    },
    each: function (look) { r.each = function () { const f = r.director.cur.frame; d.update(f); look(f); }; },
  };
}
function begins(c: Chapter): number { return MAP.chapters.filter(function (x) { return x.chapter === c; })[0].fromBeat; }

test('a deck takes over in the intro: the switch and the tubes come on the beat the page has slid onto', function () {
  for (let q = 0; q < 8; q++) {
    const { r, d, deck, each } = booth(), at = [-1, -1, -1, -1, -1], was = [0, 0, 0, 0, 0];
    let click = -1, taken = false;
    each(function (f) {
      const beat = f.audio.beatPos;
      taken = f.story.source === 'decks';
      if (f.story.chapter !== 'intro') return;
      if (click < 0 && d.uniforms.uNxClick.value > 0.99) click = beat;
      d.uniforms.uNxPow.value.forEach(function (x, i) { if (at[i] < 0 && x > 0 && !was[i]) at[i] = beat; was[i] = x; });
    });
    r.run(0.95 + q * 0.061); // (the page's beat has slid onto the deck's in half a beat, before the switch)
    deck(1 + q * 0.11, q * 0.003);
    r.run(14 * NIGHT);
    assert.ok(taken);
    assert.ok(offBeat(click) > -0.06 && offBeat(click) < 0.1, q + ': the switch is down at beat ' + click.toFixed(2));
    at.forEach(function (x, i) { assert.ok(offBeat(x) > -0.03 && offBeat(x) < 0.08, q + ': tube ' + i + ' strikes at beat ' + x.toFixed(2)); });
  }
});

test('the lamps on the box count the bar the music is in, also in an intro that begins with a pickup', function () {
  const d = new NixieDriver(), a = audio(), f = frame(a);
  for (let n = 0; n < 24 * 12; n++) { // two beats before the first bar: a deck's count of beats begins there, its bar does not
    const x = n / 24, bi = Math.floor(x);
    a.beatPos = x; a.beatIndex = bi; a.beatPhase = x - bi; a.beatInBar = (bi + 2) % 4;
    f.t = 1 + n / 48; f.travel = x; f.story = story('intro', { source: 'decks', beatsIn: x, p: x / 34, beatsLeft: 34 - x });
    d.update(f);
    assert.equal(d.uniforms.uNxBeat.value.z, a.beatInBar, 'beat ' + x.toFixed(2));
  }
});

test('a deck rolls half a beat, or stands still while the beat runs on: the light in the room does not flutter, no row comes and goes', function () {
  const holds: Array<[string, (x: number) => number]> = [['a roll of half a beat', function (x) { return x % 0.5; }], ['a roll of three quarters', function (x) { return x % 0.75; }], ['a deck that stands still', function () { return 0; }]];
  for (const [name, hold] of holds) for (const c of ['intro', 'build'] as Chapter[]) for (let q = 0; q < 8; q++) {
    const d = new NixieDriver(), a = audio(), f = frame(a), from = 8 + q / 8, held: number[][] = [];
    a.bpm = 120;
    for (let n = 0; n < 24 * 24; n++) {
      const x = n / 24, bi = Math.floor(x), b = x < from ? x : from + hold(x - from);
      a.beatPos = x; a.beatIndex = bi; a.beatPhase = x - bi; a.beatInBar = bi % 4;
      f.t = 1 + n / 48; f.dt = 1 / 48; f.travel = x; f.story = story(c, { source: 'decks', beatsIn: b, p: b / 32, beatsLeft: 32 - b });
      d.update(f);
      if (x > from + 2) held.push([d.uniforms.uNxSet.value.x, d.uniforms.uNxField.value.z / 150]);
    }
    held[0].forEach(function (_x, i) {
      const line = held.map(function (h) { return h[i]; }), moves = Math.max(...line) - Math.min(...line);
      assert.ok(moves < 0.02, name + ' at beat ' + from + ' of the ' + c + ': the ' + (i ? 'rows' : 'room') + ' moves by ' + moves.toFixed(3));
    });
  }
});

test('the decks take over in a build, and fall silent in it: no row of tubes comes or goes in one frame, and new ones come on the bar', function () {
  for (let q = 0; q < 6; q++) {
    const { r, d, deck, each } = booth({ breakdown: true, build: 0.85 }), said: string[] = [], bars: number[] = [];
    let was = NaN, still = false, since = 0;
    each(function (f) {
      const rows = d.uniforms.uNxField.value.z, src = f.story.source;
      if (src !== said[said.length - 1]) { said.push(src); since = r.t; }
      assert.ok(!(Math.abs(rows - was) > 8), q + ', ' + src + ': rows from ' + was.toFixed(0) + ' to ' + rows.toFixed(0) + ' at beat ' + f.story.beatsIn.toFixed(2) + ' of the ' + f.story.chapter);
      if (src === 'decks' && r.t - since > 5 * NIGHT) { if (still && rows - was > 0.01) bars.push(f.audio.beatInBar + f.audio.beatPhase); still = rows - was <= 0.01; }
      was = rows;
    });
    r.run(8 + q * 0.07);
    const c = deck(begins('build') + 5 + q, q * 0.004);
    r.run(14 * NIGHT);
    c.link = false;
    r.run(4);
    assert.deepEqual(said, ['microphone', 'decks', 'microphone']);
    assert.ok(bars.length >= 2, 'rows come ' + bars.length + ' times');
    for (const x of bars) assert.ok(offBeat(x, 4) >= 0 && offBeat(x, 4) < 0.2, q + ': rows come at beat ' + x.toFixed(2) + ' of the bar');
  }
});

test('the drop on the decks has its whole flash, told on its beat, and told a tenth of a second late after a cue just before it; one cued into past its hit has none, and no cut', function () {
  for (const cue of [0, 3]) for (let q = 0; q < 8; q++) { // (beats before the drop that he cues to; 0: he does not)
    const { r, d, deck, each } = booth();
    let first = -1, late = -1;
    each(function (f) { if (first < 0 && f.story.chapter === 'drop') { first = d.uniforms.uNxFlash.value; late = f.story.beatsIn; } });
    const c = deck(begins('drop') - 8 + q * 0.09, q * 0.004);
    if (cue) { r.run(4 * NIGHT); c.ms = ms(begins('drop') - cue); }
    r.run(10 * NIGHT);
    assert.ok(cue ? late > 0.1 && late < 0.4 : late >= 0 && late < 0.06, 'the clock says it ' + late + ' beats late' + (cue ? ' after a cue: look at SURE_MS' : ': look at playsInto()')); // (a frame is 0.04 beats)
    assert.ok(first > 0.99, 'the flash begins at ' + first.toFixed(2));
  }
  for (const into of [0.6, 0.75, 0.95]) {
    const d = new NixieDriver();
    let most = 0, was: Look | null = null, turned = false;
    play(d, [['groove', 20 - into], ['drop', 16 + into]], function (f) {
      if (f.story.chapter === 'drop') {
        most = Math.max(most, d.uniforms.uNxFlash.value);
        const want = asked(d, f.story, f.variant, emptyLook());
        if (!turned && was) for (const k of ['pz', 'tz', 'lab', 'world', 'word'] as Array<keyof Look>) assert.ok(Math.abs(d.look[k] - was[k]) < 0.02 * Math.abs(want[k] - was[k]), into + ' beats in: ' + k + ' cuts from ' + was[k] + ' to ' + d.look[k]);
        turned = true;
      }
      was = Object.assign({}, d.look);
    }, { shape: function (f) { if (f.story.chapter === 'drop') f.story.beatsIn += into; return f; } });
    assert.ok(most < 0.01, into + ' beats after the kick: a flash of ' + most.toFixed(2));
  }
});

test('the breath before the drop comes only where the drop\'s beat is known', function () {
  const hush = function (toDrop: number | null): number { return lookOf(story('build', { beatsIn: 30, p: 0.97, toDrop }), 0, emptyLook()).hush; };
  assert.equal(hush(null), 0); assert.equal(hush(2), 0); assert.equal(hush(0.2), 1);
  assert.equal(lookOf(story('drop', { beatsIn: 0, drops: 1 }), 0, emptyLook()).hush, 0);
});

test('the lab is gone after the drop, in the outro there are stars for the board, and more the second time round', function () {
  const at = function (c: Chapter, b: number, drops: number): Look { return lookOf(story(c, { beatsIn: b, p: 0.5, beatsLeft: 20, drops }), 0, emptyLook()); };
  for (const b of [0, 5, 15]) { const l = at('drop', b, 1); assert.ok(l.lab === 0 && l.wall === 0 && l.world === 1 && l.word === 1 && l.wide > 0.9, 'the drop at ' + b); }
  const p = at('peak', 100, 1);
  assert.ok(p.lab === 0 && p.world === 1 && p.word === 1 && p.rows > 300 && p.wave >= 1 && p.wide > 0.4 && at('peak', 20, 1).wide > 0.8);
  const o = at('outro', 200, 1);
  assert.ok(o.bench === 1 && p.bench === 0 && o.wall === 0 && o.stars === 1 && o.lab > 0.3 && o.glow > 0.3 && o.glow < 0.6 && o.hero === 1);
  assert.equal(at('groove', 40, 0).wall, 1);
  assert.equal(at('breakdown', 40, 0).inside, 1);
  assert.ok(at('drop', 14, 2).fold > 0.9 && at('drop', 14, 1).fold === 0 && at('build', 14, 1).fold > 0);
});

// ---- The five ----

/** How wide the row of five is on screen, as a share of the picture's width. */
function rowWide(d: NixieDriver): number {
  const l = new THREE.Vector3(-2 * 2.4 - 0.7, 2.8, 0).project(d.camera), r = new THREE.Vector3(2 * 2.4 + 0.7, 2.8, 0).project(d.camera);
  return Math.abs(r.x - l.x) / 2;
}
test('the logo is small on the bench and as wide as the screen at the drop', function () {
  const d = new NixieDriver();
  play(d, [['groove', 80]], function (_f, beat) {
    const w = rowWide(d);
    assert.ok(w > 0.3 && w < 0.62, 'beat ' + beat.toFixed(1) + ': the row is ' + (w * 100).toFixed(0) + '% wide');
  });
  play(d, [['groove', 8], ['drop', 16]], function (f) { if (f.story.chapter === 'drop') assert.ok(d.uniforms.uNxFar.value.w >= 0.9); });
});

/** The beats of a long first peak in which the camera has left the word behind, and those in which it has set (the bounds of all that is not whole). */
const LEFT = [42, 67], SETS = [91, 125];
function between(b: number, x: number[]): boolean { return b >= x[0] && b <= x[1]; }
test('the word in the sky is whole in every shot over the field, with room at its edges and its foot over the horizon, but where the camera leaves it behind and where it sets', function () {
  for (const drops of [1, 2]) for (const [aspect, len] of [[16 / 9, 260], [16 / 10, 260], [16 / 9, 108], [16 / 9, 156], [16 / 9, 204]]) {
    const d = new NixieDriver();
    d.aspect = aspect;
    play(d, [['drop', 16], ['peak', len]], function (f, beat) { // round all its views and into the first again; or each of them held to the chapter's end
      const u = d.uniforms, c = d.camera, half = u.uNxFar.value.w * (c.position.z + 150) * u.uNxCamX.value.length() * 1.012, mid = 13 + u.uNxLift.value + half * 0.3;
      const at = f.story.chapter + (drops > 1 ? ' again' : '') + ' at beat ' + beat.toFixed(1) + ': ', b = f.story.beatsIn % 144;
      if (f.story.chapter === 'peak' && drops === 1 && (between(b, LEFT) || between(b, SETS))) return;
      for (const [x, y] of [[-1, 0.2], [1, 0.2], [-1, -0.2], [1, -0.2]]) {
        const p = new THREE.Vector3(x * half, mid + y * half, -150).project(c);
        assert.ok(Math.abs(p.x) <= (beat < 24 ? 0.985 : 0.93) && Math.abs(p.y) < 0.9, at + 'a corner of the word at ' + p.x.toFixed(3) + ', ' + p.y.toFixed(3));
      }
      // the floor is drawn over what lies below the eye's own height
      if (f.story.chapter === 'peak') assert.ok(mid - 0.24 * half > c.position.y, at + 'the word\'s foot at ' + (mid - 0.24 * half).toFixed(1) + ', the eye at ' + c.position.y.toFixed(1));
    }, { shape: function (f) { f.story.drops = drops; return f; } });
  }
});

test('a cue from any chapter into any view of a long peak: the word is whole when it burns', function () {
  for (const from of CHAPTERS) for (const drops of [1, 2]) for (const at of [46, 64, 78, 94, 110, 126, 144, 170]) {
    const d = new NixieDriver();
    dj(d, Array.from({ length: 420 }, function (_x, i): [Chapter, number, number, Chapter | null] {
      return i < 60 ? [from, 9 + i * 0.038, from === 'drop' || from === 'peak' ? drops : drops - 1, null] : ['peak', at + (i - 60) * 0.038, drops, from];
    }), 400, function (i) {
      const u = d.uniforms, c = d.camera, half = u.uNxFar.value.w * (c.position.z + 150) * u.uNxCamX.value.length(), mid = 13 + u.uNxLift.value + half * 0.3;
      const b = at + (i - 60) * 0.038;
      if (i < 60 || u.uNxFar.value.z < 0.25 || (drops === 1 && (between(b, LEFT) || between(b, SETS)))) return;
      for (const [x, y] of [[-1, 0.2], [1, 0.2], [-1, -0.2], [1, -0.2]]) {
        const p = new THREE.Vector3(x * half, mid + y * half, -150).project(c);
        assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1, from + ' to beat ' + at + ' of peak ' + drops + ', ' + ((i - 60) * 0.038).toFixed(1) + ' beats on: a corner at ' + p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ' with its fire at ' + u.uNxFar.value.z.toFixed(2));
      }
    });
  }
});

/** What a peak shows at beat b of `len` (null: nobody knows). */
function peakAt(b: number, drops: number, len: number | null = 176, variant = 0): Look { return lookOf(story('peak', { beatsIn: b, p: len ? b / len : 0.5, beatsLeft: len === null ? null : len - b, drops }), variant, emptyLook()); }

test('a short peak is what it was: for two phrases the word stands still in the sky and the camera takes its four shots', function () {
  const shots = new Set<string>();
  for (const drops of [1, 2]) for (const len of [32, 40, 48, 60, 176, null]) for (let b = 0; b < (len !== null && len < 62 ? len : 32); b += 0.25) {
    const l = peakAt(b, drops, len, Math.floor(b / 4)), at = 'beat ' + b + ' of ' + len;
    assert.equal(l.lift, 0, at); assert.equal(l.near, 0, at);
    assert.equal(l.fold, drops > 1 ? 1 : 0.42 * (len ? b / len : 0.5), at);
    assert.ok(Math.abs(l.wide - (b >= 8 ? 0.83 : l.wide)) < 1e-12 && l.wide >= 0.83 && l.wide <= 0.95, at + ': ' + l.wide);
    shots.add([l.px, l.py, l.pz, l.tx, l.ty, l.fov, l.roll].join());
  }
  assert.equal(shots.size, 4);
});

test('a long peak goes somewhere: each view another place, the second time others than the first, and none begun as the chapter ends', function () {
  const far = function (a: Look, b: Look): number { return Math.hypot(a.px - b.px, a.py - b.py, a.pz - b.pz) / 12 + Math.abs(a.fold - b.fold) / 0.25; };
  const first = [20, 62, 110].map(function (b) { return peakAt(b, 1); }), again = [20, 62, 110, 158].map(function (b) { return peakAt(b, 2); });
  for (const list of [first, again]) list.forEach(function (a, i) { list.forEach(function (b, j) { if (i < j) assert.ok(far(a, b) > 1, 'views ' + i + ' and ' + j + ' are one place: ' + far(a, b).toFixed(2)); }); });
  first.slice(1).forEach(function (a, i) { again.slice(1).forEach(function (b, j) { assert.ok(far(a, b) > 1, 'the second peak\'s view ' + (j + 1) + ' is the first\'s ' + (i + 1)); }); });
  // the ground closes over us only the second time, and there it does (at 1.73 its two sides meet)
  assert.ok(again[1].fold > 1.7 && again[2].fold > 1.7 && first.every(function (l) { return l.fold < 1; }), 'folded to ' + first.concat(again).map(function (l) { return l.fold.toFixed(2); }).join(' '));
  for (const [b, left, n] of [[31.9, null, -1], [32, null, 0], [79.9, null, 0], [80, null, 1], [128, null, 2], [500, null, 9], [33, 31, 0], [33, 15, -1], [47, 1, -1], [81, 95, 1], [81, 31, 1], [81, 15, 0], [89, 3, 0], [130, 14, 1]] as Array<[number, number | null, number]>)
    assert.equal(viewNo(story('peak', { beatsIn: b, beatsLeft: left })), n, 'beat ' + b + ', ' + left + ' to go');
  assert.equal(viewNo(story('groove', { beatsIn: 100 })), -1);
  assert.ok(Number.isFinite(viewNo(story('peak', { beatsIn: NaN }))));
});

test('as the ground closes over us no image in the floor switches: those that stand on it keep theirs, those that have risen have none', function () {
  const src = shaders().map(function (x) { return x[1]; }).join('\n');
  const num = function (re: RegExp): number[] { const m = re.exec(src); assert.ok(m, 'the shader has no ' + re); return m!.slice(1).map(Number); };
  const [at, r] = num(/FOLD_AT = ([\d.]+), FOLD_R = ([\d.]+)/), [f0, f1] = num(/flat1 = FOLD_AT \* \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), uNxFold\)\)/);
  const [hard, a, b, m0, m1] = num(/if \(uMir < 0\.0\) vFade\.x \*= mix\(1\.0 - step\(([\d.]+), th\), 1\.0 - smoothstep\(([\d.]+), ([\d.]+), th\), smoothstep\(([\d.]+), ([\d.]+), uNxFold\)\)/);
  const step = function (x: number, p: number, q: number): number { const k = Math.min(1, Math.max(0, (x - p) / (q - p))); return k * k * (3 - 2 * k); };
  const image = function (fold: number, column: number): number { // how much of its image a column keeps
    const th = Math.max(column * 3.7 - at * (1 - step(fold, f0, f1)), 0) * fold / r, k = step(fold, m0, m1);
    return (th < hard ? 1 : 0) * (1 - k) + (1 - step(th, a, b)) * k;
  };
  const d = new NixieDriver(), was: number[] = [];
  let far = 0;
  play(d, [['drop', 16], ['peak', 176]], function (f, beat) {
    const fold = d.uniforms.uNxFold.value;
    for (let c = 0; c < 10; c++) { // the columns that stand on the flat floor before it closes
      const now = image(fold, c);
      if (beat > 48) assert.ok(Math.abs(now - was[c]) <= 0.2, 'column ' + c + ' at peak beat ' + (beat - 16).toFixed(2) + ': its image goes from ' + was[c].toFixed(2) + ' to ' + now.toFixed(2));
      was[c] = now;
    }
    if (beat > 112 && beat < 140) { far++; assert.ok(was[0] > 0.99 && was[1] > 0.9 && was[2] < 0.1, 'between the rows: ' + was.slice(0, 4).map(function (x) { return x.toFixed(2); }).join(' ')); }
  }, { shape: function (f) { f.story.drops = 2; return f; } });
  assert.ok(far > 100);
});

// ---- The chapter's length is not a fixed number: it is told anew, and past its end it grows with the beat ----

const PER = 0.038; // beats a frame
/** Plays the page's own story clock through a driver, a frame at a time; `next` gives it its story for frame i, or ends it. */
function clocked(name: string, next: (c: StoryClock, a: AudioFrame, i: number) => boolean): void {
  const d = new NixieDriver(), c = new StoryClock(), a = audio(), f = frame(a);
  a.intensity = 1;
  let was: Look | null = null;
  for (let i = 0; ; i++) {
    const pos = 100 + i * PER;
    a.time = 1 + i / 60; a.beatPos = pos; a.beatIndex = Math.floor(pos); a.beatPhase = pos % 1; a.beatInBar = a.beatIndex % 4; a.beat = Math.exp(-a.beatPhase * 5);
    if (!next(c, a, i)) return;
    f.t = 1 + i / 60; f.travel = pos; f.variant = 3; f.story = c.story;
    d.update(f);
    was = noStep(d, was, name + ', beat ' + c.story.beatsIn.toFixed(2) + ' of ' + (c.story.beatsLeft === null ? '?' : (c.story.beatsIn + c.story.beatsLeft).toFixed(1)));
  }
}
/** What a deck's map says at beat b of a chapter `len` long. */
function mapSays(chapter: Chapter, b: number, len: number, drops: number): Told {
  return { chapter, p: Math.min(1, b / len), beatsIn: b, beatsLeft: Math.max(0, len - b), toDrop: chapter === 'build' ? Math.max(0, len - b) : null, drops, vocal: 0 };
}

test('a scene that leaves runs its chapter on past its end: whatever the length and wherever it leaves, no view is cut to', function () {
  for (const chapter of CHAPTERS) for (let len = 32; len <= 260; len += chapter === 'peak' ? 4 : 76) for (const left of [1, 9, 16]) for (const drops of [1, 2]) {
    const from = len - left - 1;
    clocked('a ' + chapter + ' ' + drops + ' of ' + len + ' beats, left ' + left + ' before its end', function (c, a, i) {
      const b = from + i * PER;
      if (b < len - left) c.update(a, mapSays(chapter, b, len, drops)); else c.coast(PER);
      return b < len - left + 32;
    });
  }
});

test('the length is told anew inside a chapter (another deck, a corrected map, a take-over\'s head start dropped): it glides', function () {
  for (const chapter of CHAPTERS) for (const at of [36, 62, 70, 100, 112, 150]) for (const drops of [1, 2]) {
    // another deck, or the map corrected: near the same beat, another length
    for (const [one, two] of [[at + 60, at + 6], [at + 6, at + 60], [at + 20, at + 200], [at + 200, at + 32]]) for (const off of [-8, -1, 0, 1.4]) {
      clocked('a ' + chapter + ' ' + drops + ' of ' + one + ' beats, at beat ' + at + ' of ' + two + ' and ' + off + ' off', function (c, a, i) {
        const b = at - 2 + i * PER;
        c.update(a, b < at ? mapSays(chapter, b, one, drops) : mapSays(chapter, b + off, two, drops));
        return b < at + 5;
      });
    }
    // the decks took over from the microphone a few beats behind it; then a small jump back, and the head start is dropped
    for (const ahead of [2, 5, 8]) for (const len of [at + 25, at + 32, at + 40]) {
      clocked('a ' + chapter + ' ' + drops + ' taken over ' + ahead + ' beats behind, dropped at beat ' + at + ' of ' + len, function (c, a, i) {
        const b = at - 2 + i * PER;
        if (i === 0) { c.update(a, mapSays(chapter, b + ahead, len, drops)); (c.story as { source: string }).source = 'microphone'; return true; }
        c.update(a, mapSays(chapter, b < at ? b : b - 0.3, len, drops));
        return b < at + 5;
      });
    }
  }
});

test('a cue inside a long peak, a roll over the line where a new view begins, a phrase looped there: it glides', function () {
  for (const drops of [1, 2]) for (const line of [32, 80, 128, 176]) for (const loop of [0.5, 1, 4, 16, -40, 100]) {
    const d = new NixieDriver(), at: Array<[Chapter, number, number, Chapter | null]> = [];
    for (let b = line - 20; b < line + 0.4; b += 0.038) at.push(['peak', b, drops, null]);
    if (loop > 0 && loop < 20) for (let n = 0; n < 6; n++) for (let b = line + 0.4 - loop; b < line + 0.4; b += 0.038) at.push(['peak', b, drops, null]);
    const on = loop > 20 || loop < 0 ? Math.max(0, line + loop) : line + 0.4; // a cue ahead or back
    for (let b = on; b < on + 20; b += 0.038) at.push(['peak', b, drops, null]);
    let was: Look | null = null;
    dj(d, at, 400, function (i) { was = noStep(d, was, 'peak ' + drops + ' at beat ' + line + ', ' + loop + ', frame ' + i); });
  }
});

function face(s: Story, beat: number, race: number, i: number): Face { return faceOf(s, beat, race, i, { now: 0, was: 0, mix: 0, blur: 0, hit: 0 }, beat * 8); }
const FIVE = [0, 1, 2, 3, 4];
test('in the groove the tubes find the logo a letter at a time, and in every eighth bar the word stands', function () {
  const g = story('groove'), stands = function (beat: number): boolean[] { return FIVE.map(function (i) { return face(g, beat, 0, i).now === 10 + i; }); };
  let whole = 0;
  for (let bar = 0; bar < 32; bar++) {
    const found = stands(bar * 4 + 3.99), next = stands(bar * 4 + 7.99);
    if (found.every(Boolean)) whole++;
    assert.ok(found.some(Boolean), 'bar ' + bar + ': no letter stands');
    assert.ok(next.filter(function (x, i) { return x && !found[i]; }).length <= 1, 'bar ' + (bar + 1) + ': letters land together');
  }
  assert.equal(whole, 4);
});
test('a tube off its letter shows numbers that turn on the beat; on the drop and after it all five are locked', function () {
  for (const c of ['groove', 'build', 'intro', 'outro', 'breakdown'] as Chapter[]) {
    let turned = 0;
    for (let b = 0; b < 64; b++) {
      const all = function (ph: number): string { return FIVE.map(function (i) { return face(story(c), b + ph, 0.5, i).now; }).join(); };
      if (all(0.02) !== all(0.7)) turned++;
      for (const i of FIVE) { const n = face(story(c), b + 0.3, 0.5, i).now; assert.ok(n < 10 || n === 10 + i, c + ': tube ' + i + ' shows another tube\'s letter'); }
    }
    assert.ok(turned >= (c === 'groove' ? 55 : 40), c + ': the numbers turn on ' + turned + ' of 64 beats');
  }
  for (const c of ['drop', 'peak'] as Chapter[]) for (const i of FIVE) assert.equal(face(story(c, { beatsIn: 3 }), 7.3, 1, i).now, 10 + i);
});
test('in the intro the switch clicks and the five strike one after another, all inside its first sixteen beats', function () {
  const on = [-1, -1, -1, -1, -1];
  for (let b = 0; b < 32; b += 0.05) for (const i of FIVE) {
    const p = tubeStrike(story('intro', { beatsIn: b }), i, b);
    assert.ok(p >= 0 && p <= 1);
    if (b < 4) assert.equal(p, 0, 'a tube burns before the switch');
    if (p === 1 && on[i] < 0) on[i] = b;
  }
  for (const i of FIVE) assert.ok(on[i] > (i ? on[i - 1] : 4) && on[i] < 16, 'tube ' + i + ' burns from beat ' + on[i]);
  assert.equal(tubeStrike(story('groove'), 4, 0), 1);
});

test('the drop\'s flash is a single hit, never two within two seconds, whatever a deck loops', function () {
  for (const loop of [0.5, 1, 2, 4, 16]) {
    const d = new NixieDriver(), a = audio(), f = frame(a), hits: number[] = [];
    let was = 0;
    for (let n = 0; n < 60 * 20; n++) {
      const beat = n / 60 * 2.3, b = beat % loop;
      a.beatPos = beat; f.t = n / 60; f.story = story('drop', { beatsIn: b, p: b / 16, drops: 1 });
      d.update(f);
      const now = d.uniforms.uNxFlash.value;
      if (now > was + 0.2) hits.push(f.t);
      was = now;
    }
    assert.ok(hits.length >= 1, 'no flash');
    for (let i = 1; i < hits.length; i++) assert.ok(hits[i] - hits[i - 1] >= 1.99, 'a loop of ' + loop + ' beats: flashes at ' + hits[i - 1].toFixed(2) + ' and ' + hits[i].toFixed(2) + ' s');
  }
});

test('no light flashes faster than the beat: a drum roll in the build moves nothing by itself', function () {
  const steady = new NixieDriver(), roll = new NixieDriver();
  play(steady, [['groove', 8], ['build', 32]], function (f) {
    roll.update(Object.assign({}, f, { audio: Object.assign({}, f.audio, { kick: Math.exp(-((f.audio.beatPos * 8) % 1) * 5), onKick: true }) }));
    assert.equal(snap(roll), snap(steady), 'the roll shows at ' + f.t.toFixed(2) + ' s');
  });
  let rises = 0, was = 0, up = false;
  const d = new NixieDriver();
  play(d, [['build', 32]], function () { const l = d.uniforms.uNxLvl.value; if (l > was + 1e-4 && !up) { rises++; up = true; } else if (l < was) up = false; was = l; });
  assert.ok(rises <= 34, 'the light rises ' + rises + ' times in 32 beats');
});

// ---- What the page may hand it ----

const EDGES: Array<[string, (f: Frame) => void]> = [
  ['no audio at all', function (f) { f.audio = undefined as unknown as AudioFrame; }],
  ['no story at all', function (f) { f.story = undefined as unknown as Story; }],
  ['a bpm of 0', function (f) { f.audio.bpm = 0; }],
  ['a dt of 0', function (f) { f.dt = 0; }],
  ['a negative dt', function (f) { f.dt = -1; }],
  ['a variant that is not a whole number', function (f) { f.variant = NaN; }],
  ['a negative beat', function (f) { f.audio.beatIndex = -37; f.audio.beatPos = -36.4; f.audio.beatInBar = 3; }],
  ['a beat that is not a number', function (f) { f.audio.beatPos = NaN; }],
  ['a deck that jumps to and fro', function (f) { f.audio.beatPos = f.t % 0.2 < 0.1 ? 900.3 : 12.7; }],
  ['the director wrapping travel at 4096', function (f) { f.travel = f.t < 1 ? 4095.9 : 0.1; }],
  ['the scene coming back (t restarts)', function (f) { f.t = f.t < 1 ? 50 : 0; }],
];
for (const [name, edit] of EDGES) {
  test('the driver is safe with ' + name, function () {
    for (const c of CHAPTERS) {
      const d = new NixieDriver();
      for (let s = 0; s < 90; s++) {
        const f = frame(audio());
        f.t = s / 60; f.beats = f.travel = s / 30; f.variant = 2; f.story = story(c, { beatsIn: s / 30 });
        f.audio.beatPhase = (s / 30) % 1; f.audio.beatPos = s / 30;
        edit(f);
        assert.doesNotThrow(function () { d.update(f); });
        assert.equal(notNumbers(d), '', c + ', ' + name);
      }
    }
  });
}

test('beat moves follow the music: the scene\'s own beat count moves nothing', function () {
  const d1 = new NixieDriver(), d2 = new NixieDriver();
  play(d1, TRACK, function (f) {
    d2.update(Object.assign({}, f, { beats: f.beats + 7.3 }));
    assert.equal(snap(d2), snap(d1), 'at ' + f.t.toFixed(2) + ' s');
  });
});

test('a new visit starts anew: nothing of the last one is left', function () {
  const d = new NixieDriver(), fresh = new NixieDriver(), twin: string[] = [];
  play(d, [['groove', 20], ['drop', 7]], function () { /* */ });
  d.enter();
  play(fresh, [['intro', 12]], function () { twin.push(snap(fresh)); });
  let n = 0;
  play(d, [['intro', 12]], function () { assert.equal(snap(d), twin[n], 'frame ' + n); n++; });
});

// ---- The shaders ----

/** Every shader of the scene but the original's decoder. */
function shaders(): Array<[string, string]> {
  const s = nixie(), out: Array<[string, string]> = [];
  s.scene.children.forEach(function (o, i) {
    if (i === 0) return; // the kit's own
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial;
    out.push(['mesh ' + i + ' vertex', m.vertexShader], ['mesh ' + i + ' fragment', m.fragmentShader]);
  });
  s.passes.forEach(function (p) { if (p.id === 'D' || p.id === 'image') out.push(['pass ' + p.id, p.material.fragmentShader]); });
  return out;
}
/** Each call of fn in src, as its list of top-level arguments. */
function calls(src: string, fn: string): string[][] {
  const out: string[][] = [];
  const re = new RegExp('(^|[^A-Za-z0-9_])' + fn + '\\(', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1, start = i;
    const args: string[] = [];
    for (; depth > 0 && i < src.length; i++) {
      const c = src[i];
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) args.push(src.slice(start, i).trim()); }
      else if (c === ',' && depth === 1) { args.push(src.slice(start, i).trim()); start = i + 1; }
    }
    out.push(args);
  }
  return out;
}

// The class: a function whose result GLSL leaves undefined for some inputs gets a guarded argument
const GUARDS: Array<[string, (args: string[]) => boolean, string]> = [
  ['pow', function (a) { return /^max\(|^\(max\(/.test(a[0]); }, 'its base is not max()-guarded (pow of a negative base)'],
  ['sqrt', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['inversesqrt', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['log', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['asin', function (a) { return /^clamp\(/.test(a[0]); }, 'its argument is not clamped to -1..1'],
  ['acos', function (a) { return /^clamp\(/.test(a[0]); }, 'its argument is not clamped to -1..1'],
  ['atan', function (a) { return a.length < 2 || /abs\(|max\(/.test(a[1]); }, 'atan(y, x) where both can be 0'],
  ['normalize', function () { return false; }, 'normalize of what can be a zero vector'],
];
test('no shader holds maths that GLSL leaves undefined', function () {
  const all = shaders();
  let seen = 0;
  for (const [name, src] of all) {
    const at = src.indexOf('uniform float uNxLvl');
    const body = at < 0 ? src : src.slice(at); // what stands before it in a kit pass is the kit's
    for (const [fn, ok, why] of GUARDS) for (const args of calls(body, fn)) { seen++; assert.ok(ok(args), name + ': ' + fn + '(' + args.join(', ') + '): ' + why); }
  }
  assert.ok(all.length > 50 && seen > 100, all.length + ' shaders, ' + seen + ' calls');
  assert.equal(calls('a=pow(x,2.0)+pow(max(y,0.0),3.0);', 'pow').length, 2, 'the scan finds the calls it checks');
});

// The class: a lookup of the logo's field outside its texture repeats the border texel (clamp-to-edge)
// and smears a bright flag out of the letters at the texture's edges. Every cathode lookup stays inside.
test('every letter looks the logo field up inside its texture', function () {
  const halfTexelU = 0.5 / 512, halfTexelV = 0.5 / 128;
  assert.equal(LETTER_X.length, 10);
  LETTER_CENTERS.forEach(function (w, i) {
    const c = w / (LOGO_WIDTH / 2);
    const u0 = (c + LETTER_X[2 * i]) * 0.5 + 0.5, u1 = (c + LETTER_X[2 * i + 1]) * 0.5 + 0.5;
    assert.ok(u0 >= halfTexelU - 1e-9, 'letter ' + i + ' reaches u = ' + u0);
    assert.ok(u1 <= 1 - halfTexelU + 1e-9, 'letter ' + i + ' reaches u = ' + u1);
    assert.ok(LETTER_X[2 * i] < 0 && LETTER_X[2 * i + 1] > 0, 'letter ' + i + ' keeps its centre');
  });
  const v1 = 0.235 * 2 + 0.5; // the shader's y clamp
  assert.ok(v1 <= 1 - halfTexelV && 1 - v1 >= halfTexelV);
  for (const [name, src] of shaders()) {
    const looks = calls(src, 'textureLod').concat(calls(src, 'texture2D')).filter(function (a) { return a[0] === 'uSdf'; }).length;
    // letterSd, and the field's tubes that keep off the word in the sky
    const word = calls(src, 'clamp').filter(function (a) { return a[0] === 'q' && a[1] === 'vec2(-0.998, -0.246)' && a[2] === 'vec2(0.998, 0.246)'; }).length;
    assert.equal(looks, (src.indexOf('float letterSd(') >= 0 ? 1 : 0) + word, name + ': the logo field is read where its place is clamped');
  }
  assert.ok(0.998 * 0.5 + 0.5 <= 1 - halfTexelU && 0.246 * 2 + 0.5 <= 1 - halfTexelV);
  {
  }
});

test('a wire\'s faces look outwards: seen from outside, its lit side is drawn', function () {
  const s = nixie();
  let seen = 0;
  s.scene.children.forEach(function (o) {
    const m = o as THREE.Mesh;
    if (m.renderOrder !== 21) return; // the numbers in the forest
    seen++;
    const p = m.geometry.getAttribute('position'), n = m.geometry.getAttribute('normal'), ix = m.geometry.index!;
    const at = function (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | THREE.GLBufferAttribute, i: number): THREE.Vector3 { return new THREE.Vector3().fromBufferAttribute(a as THREE.BufferAttribute, i); };
    let out = 0, all = 0;
    for (let i = 0; i < ix.count; i += 3) {
      const a = at(p, ix.getX(i)), b = at(p, ix.getX(i + 1)), c = at(p, ix.getX(i + 2)), f = b.clone().sub(a).cross(c.clone().sub(a));
      if (f.length() < 1e-9) continue;
      all++;
      if (f.dot(at(n, ix.getX(i)).add(at(n, ix.getX(i + 1))).add(at(n, ix.getX(i + 2)))) > 0) out++;
    }
    assert.ok(out / all > 0.98, 'mesh ' + seen + ': ' + out + ' of ' + all + ' faces look outwards');
  });
  assert.equal(seen, 15);
});

test('the ten digits are wire inside their box', function () {
  assert.equal(DIGITS.length, 10);
  DIGITS.forEach(function (lines, n) {
    assert.ok(lines.length > 0);
    lines.forEach(function (l) { l.forEach(function (p) { assert.ok(Math.abs(p[0]) <= 0.55 && Math.abs(p[1]) <= 1.02, n + ' leaves its box at ' + p); }); });
  });
});

test('the scene draws only what a chapter shows: the forest when we are in it, the bench when we are not', function () {
  const s = nixie(), d = (s as unknown as { drv: NixieDriver }).drv, shown = (s as unknown as { shown: Array<{ mesh: THREE.Mesh; on: () => boolean }> }).shown;
  assert.deepEqual((s as unknown as { story: unknown }).story, { drop: 'own' });
  const count = function (c: Chapter, order: (n: number) => boolean): number {
    const f = frame(audio());
    d.enter(); f.story = story(c, { beatsIn: 40, drops: c === 'peak' ? 1 : 0 }); d.update(f);
    return shown.filter(function (x) { return order(x.mesh.renderOrder) && x.on(); }).length;
  };
  const forest = function (n: number): boolean { return n >= 20 && n < 30; }, room = function (n: number): boolean { return n < 20; };
  assert.equal(count('groove', forest), 0);
  assert.ok(count('groove', room) >= 8);
  assert.ok(count('breakdown', forest) >= 19);
  assert.equal(count('breakdown', room), 0, 'the bench is not drawn while we are inside the glass');
  assert.ok(count('peak', room) >= 4);
});

// ---- Its own exit and entrance (transitions-interface.md): the tubes' power ----

/** Every uniform's value, copied (so two drivers, or two frames, compare bit for bit). */
function snap(d: NixieDriver): string {
  return JSON.stringify(numbers(d));
}
/** The driver's own state (what decides every frame after this one), without its scratch object. */
function state(d: NixieDriver): string {
  const o = d as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(o).filter(function (k) { return ['uniforms', 'tp', 'face', 'camera', 'inCam'].indexOf(k) < 0; }).map(function (k) { return [k, o[k]]; }));
}

test('it declares its own moves where it has one, inside each moment\'s length', function () {
  assert.deepEqual(MOVES, {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  });
  // own + its hand-over within the moment's longest (drop 1, break 32, return 4, phrase 8); a drop's under is a cut
  const most: Record<string, number> = { drop: 1, break: 32, return: 4, phrase: 8 };
  for (const side of [MOVES.exit, MOVES.arrive] as unknown as Array<Record<string, { own: number; under: string }>>) {
    for (const k of Object.keys(side)) {
      const o = side[k];
      assert.ok(o.own + (o.under === 'cut' ? 0 : 1) <= most[k], k + ': ' + o.own + ' beats');
    }
  }
});

test('at rest it is exactly the usual show: a change that is not its own changes nothing', function () {
  const d1 = new NixieDriver(), d2 = new NixieDriver();
  let n = 0;
  play(d1, TRACK, function (f) {
    d2.update(Object.assign({}, f, { exit: (n % 300) / 300, arrive: ((n + 77) % 300) / 300, moment: 'phrase' as Moment, own: false, moveBeats: 4 }));
    n++;
    assert.equal(snap(d2), snap(d1), 'a change not its own differs at ' + f.t.toFixed(2) + ' s');
  });
});

/** A frame of its own move: exit (if `out`) or arrive at v, for the moment. */
function own(f: Frame, out: boolean, v: number, moment: Moment, beats: number): Frame {
  return Object.assign({}, f, { exit: out ? v : 0, arrive: out ? 1 : v, moment: moment, own: true, moveBeats: beats });
}

// A change called off: the move runs part way and back. The show ends as if it had never moved, frame for frame.
const CALLOFFS: Array<[string, boolean, Moment, number]> = [
  ['the exit into a breakdown', true, 'break', 0.6],
  ['the exit at a phrase', true, 'phrase', 0.6],
  ['the entrance at a breakdown', false, 'break', 0.4],
  ['the entrance at a return', false, 'return', 0.4],
  ['the entrance at a phrase', false, 'phrase', 0.4],
  ['the entrance on a drop', false, 'drop', 0.4],
];
for (const [name, out, moment, peak] of CALLOFFS) {
  test(name + ' called off ends as if it had never moved, frame for frame, in every chapter', function () {
    for (const c of CHAPTERS) {
      const ref = new NixieDriver(), d = new NixieDriver(), N = 240;
      let s = 0, moved = false;
      play(ref, [['groove', 6], [c, 24]], function (f) {
        s++;
        const k = s - 240;
        let g: Frame = Object.assign({}, f, AT_REST);
        if (k >= 0 && k < N) g = own(f, out, (k <= N / 2 ? k / (N / 2) : 2 - k / (N / 2)) * peak, moment, 8);
        d.update(g);
        if (k > 0 && k < N && snap(d) !== snap(ref)) moved = true;
        if (k >= N) {
          assert.equal(snap(d), snap(ref), name + ', ' + c + ': differs ' + ((k - N) / 60).toFixed(2) + ' s after the move');
          assert.equal(state(d), state(ref), name + ', ' + c + ': its state differs after the move');
        }
      });
      assert.ok(moved, name + ', ' + c + ': the move changed nothing');
    }
  });
}

test('the first and the last frame of its own exit and entrance change nothing in one step', function () {
  for (const c of CHAPTERS) for (const [out, moment, beats] of [[true, 'break', 8], [true, 'phrase', 4], [false, 'break', 12], [false, 'phrase', 4], [false, 'return', 3]] as Array<[boolean, Moment, number]>) {
    const d = new NixieDriver();
    let was: number[] = [], cam: number[] = [];
    play(d, [[c, 24 + beats]], function (f) {
      const u = d.uniforms, now = u.uNxPow.value.concat([u.uNxRoom.value, u.uNxLvl.value]), at = d.camera.position.toArray().concat([d.camera.fov]);
      if (was.length) {
        now.forEach(function (x, i) { assert.ok(Math.abs(x - was[i]) <= (moment === 'break' ? 0.3 : 0.6), c + ', ' + (out ? 'exit' : 'entrance') + ' ' + moment + ': light ' + i + ' steps from ' + was[i].toFixed(2) + ' to ' + x.toFixed(2) + ' at beat ' + f.audio.beatPos.toFixed(2)); });
        if (c !== 'drop') at.forEach(function (x, i) { assert.ok(Math.abs(x - cam[i]) <= 1.4, c + ': the camera steps by ' + (x - cam[i]).toFixed(2)); });
      }
      was = now; cam = at;
    }, { shape: function (f) {
      const x = (f.audio.beatPos - (out ? 20 : 0)) / beats;
      return x < 0 || x >= 1 ? (out && x >= 1 ? own(f, true, 1, moment, beats) : f) : own(f, out, x, moment, beats);
    } });
  }
});

test('leaving works from every chapter: at its end nothing burns, at 120 to 174 BPM, with a stall in it', function () {
  for (const bpm of [120, 138, 174]) for (const c of CHAPTERS) for (const [moment, beats] of [['break', 8], ['phrase', 4]] as Array<[Moment, number]>) {
    const d = new NixieDriver();
    play(d, [[c, 20 + beats]], function () { assert.equal(notNumbers(d), '', c); }, { bpm, shape: function (f, n) {
      const b = f.audio.beatPos - 20, g = b < 0 ? f : own(f, true, Math.min(1, b / (beats - 0.2)), moment, beats);
      return Object.assign({}, g, { dt: n % 50 === 7 ? 0.5 : n % 5 === 3 ? 0 : 1 / 60 });
    } });
    assert.equal(d.uniforms.uNxRoom.value, 0, c + ' at ' + bpm + ': the room still has light');
    assert.ok(d.uniforms.uNxPow.value.every(function (p) { return p === 0; }), c + ': a tube still burns');
  }
});

/** The five tubes' power through a move at 60 fps, at a fixed show time (the neon's stutter held still). */
function sweep(style: PowerStyle, frames: number, fn: (q: number, p: TubePower[]) => void): void {
  const o: TubePower[] = [0, 1, 2, 3, 4].map(function () { return { pow: 0, fill: 0, roll: false, hit: 0, on: false }; });
  for (let s = 0; s <= frames; s++) {
    const q = s / frames;
    for (let i = 0; i < 5; i++) tubePower(style, q, i, 0.01, o[i]);
    fn(q, o);
  }
}

test('nothing comes on or goes out in one frame: the largest change a frame at 174 BPM', function () {
  // by style, over the frames of its shortest use at 174 BPM (a drop entrance is one beat: about 21 frames): the
  // most a tube's power, its plate (where no digit rolls in front of it) or the room changes in one frame
  const spb = 60 / 174;
  const CASES: Array<[PowerStyle, number, number]> = [['down', 8, 0.08], ['scramble', 4, 0.25], ['warm', 12, 0.08], ['strike', 3, 0.3], ['slam', 1, 0.35]];
  for (const [style, beats, most] of CASES) {
    const frames = Math.round(beats * spb * 60);
    let prev: number[] | null = null, worst = 0;
    sweep(style, frames, function (q, p) {
      const now: number[] = [];
      for (let i = 0; i < 5; i++) {
        now.push(p[i].pow);
        now.push(!p[i].roll && style !== 'strike' && style !== 'scramble' && style !== 'slam' ? p[i].fill : -1);
      }
      now.push(p.reduce(function (s, x) { return s + x.pow; }, 0) / 5);
      if (prev) for (let j = 0; j < now.length; j++) if (now[j] >= 0 && prev[j] >= 0) worst = Math.max(worst, Math.abs(now[j] - prev[j]));
      prev = now;
    });
    assert.ok(worst <= most, style + ': ' + worst.toFixed(3) + ' in one frame (at most ' + most + ')');
  }
});

test('at both ends of a move the tubes are exactly as usual, or cold', function () {
  for (const style of ['down', 'scramble', 'warm', 'strike', 'slam'] as PowerStyle[]) {
    for (let i = 0; i < 5; i++) {
      const o: TubePower = { pow: 0, fill: 0, roll: true, hit: 1, on: false };
      assert.deepEqual(tubePower(style, 1, i, 3.3, o), { pow: 1, fill: 1, roll: false, hit: 0, on: true }, style + ' at rest');
      tubePower(style, 0, i, 3.3, o);
      assert.ok(o.pow === 0 && o.fill === 0 && !o.roll && o.hit === 0, style + ': tube ' + i + ' is not cold at the far end');
    }
  }
});

test('a move a drop interrupts runs out from where it was, with no jump', function () {
  // v4: own, moment and moveBeats are kept; the exit runs on to 1 over the drop's hand-over (one beat at 174)
  const d = new NixieDriver();
  const a = audio(); a.intensity = 1;
  const f = frame(a);
  const frames = Math.round(8 * (60 / 174) * 60), hand = Math.round((60 / 174) * 60), cut = Math.round(frames * 0.3);
  let prev: number[] | null = null;
  for (let s = 0; s <= cut + hand; s++) {
    const x = s <= cut ? s / frames : cut / frames + (1 - cut / frames) * (s - cut) / hand;
    f.t = s / 60;
    d.update(own(f, true, Math.min(1, x), 'break', 8));
    const now = d.uniforms.uNxPow.value.concat(d.uniforms.uNxFill.value, [d.uniforms.uNxRoom.value]);
    if (prev) {
      const p = prev;
      now.forEach(function (v, j) { assert.ok(Math.abs(v - p[j]) <= 0.45, 'a jump of ' + Math.abs(v - p[j]).toFixed(3) + ' at frame ' + s); });
    }
    prev = now;
  }
  assert.ok(d.uniforms.uNxPow.value.every(function (v) { return v === 0; }), 'the exit did not run out to cold');
});

test('the great numbers inside the glass set off when they can be seen, in a short breakdown too, and end at the 0', function () {
  // digit n of the stack stands at -((10 - n) * 0.1 - deep) * 170 - 8 (inZ): over 0 it is behind us
  const behind = function (n: number, deep: number): boolean { return -((10 - n) * 0.1 - deep) * 170 - 8 > 0; };
  for (const len of [16, 32, 64, 128]) for (const drops of [0, 1]) {
    const at = function (b: number): Look { return lookOf(story('breakdown', { beatsIn: b, p: b / len, beatsLeft: len - b, drops }), 0, emptyLook()); };
    let was = 0;
    for (let b = 0; b <= len; b += 0.25) {
      const l = at(b);
      if (l.inside < 0.5) assert.ok(!behind(9, l.deep), len + ' beats: the 9 has gone by unseen at beat ' + b);
      if (l.inside < 0.97) assert.ok(!behind(8, l.deep), len + ' beats: the 8 has gone by at beat ' + b);
      assert.ok(l.deep >= was && l.deep - was < 0.045, len + ' beats: it steps at beat ' + b);
      was = l.deep;
    }
    assert.ok(was === 1, 'and the breakdown ends before the 0');
  }
});
