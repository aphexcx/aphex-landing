// The Letters scene: one story in seven chapters (letters.ts), each of which can hold for minutes and follow any other.
//
// 1. The bars (Bars): any chapter follows any other, and a deck that jumps inside one, without a bar jumping; only the
//    drop slams. The intro gets every bar up in time, the build locks A, P, H, E on the beat and never the X, the X
//    lands with the drop, the word of the peak is whole on the beats that say so, from EYE the breakdown is the word.
// 2. The picture (Letters): every number of it stays finite through a whole track from the decks and from the
//    microphone, with jumps, a frame of dt 0 and a stall; whatever happens on a beat happens on the music's, wherever
//    between two beats the scene was first seen; no bar goes into the floor, the camera never into a bar; the
//    word is as wide as the screen at the drop, on every shape of screen; in the drops and the peaks whatever goes
//    through the word does so on a beat, the gates of the peak on the bar line.
// 3. Its own exit and entrance (OwnMove, from any chapter): with no own move, or at exit 0 and arrive 1, the scene is
//    its usual one; a move run part way and back leaves it where it would be had it never moved, frame for frame; every
//    level is monotone in the move and exact at its ends.
// 4. Shown again after the page did not show it, the scene is a fresh one.
// 5. What the wrapped way feeds repeats across the wrap, so nothing jumps there.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  Bars, DIST_WRAP, EYE, FIGURES, FLOOR_GRID, FLOOR_NOISE, FLOOR_WRAP, FLOOR_Y, introPlan, Letters, lockBeats, lowest, Music, OwnMove, passing, pieceShapes, Pose,
  shot, shotFor, THROWS,
} from '../src/visualizer/scenes/letters';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, StoryClock } from '../src/visualizer/story';

const FPS = 60, DT = 1 / FPS;
const SHAPES = pieceShapes();

// logo.ts draws into a canvas for the sparks' places: a canvas that is all logo
(globalThis as unknown as { document: unknown }).document = {
  createElement: function () {
    const c = {
      width: 0, height: 0,
      getContext: function () {
        const nop = function (): void { /* */ };
        return { fillStyle: '', save: nop, restore: nop, translate: nop, scale: nop, beginPath: nop, moveTo: nop, lineTo: nop, closePath: nop, fill: nop,
          getImageData: function () { return { data: new Uint8ClampedArray(c.width * c.height * 4).fill(255) }; } };
      },
    };
    return c;
  },
};

// ---- A made-up track, told by the decks or by the microphone ----

type Track = Array<[Chapter, number]>;
const TRACK: Track = [['intro', 32], ['groove', 32], ['breakdown', 40], ['build', 32], ['drop', 16], ['peak', 32], ['breakdown', 24], ['build', 16], ['drop', 16], ['peak', 32], ['outro', 32]];

/** The story at a beat of a track. From the microphone no length is known, and a chapter's p creeps towards 1. */
function storyAt(track: Track, b: number, last: Story | null, mic = false): Story {
  let from = 0, i = 0, drops = 0;
  while (i < track.length - 1 && b >= from + track[i][1]) { if (track[i][0] === 'drop') drops++; from += track[i][1]; i++; }
  const [chapter, len] = track[i], inn = b - from;
  if (chapter === 'drop') drops++;
  let toDrop: number | null = null, at = from + len;
  for (let k = i + 1; k < track.length && toDrop === null; k++) { if (track[k][0] === 'drop') toDrop = at - b; at += track[k][1]; }
  const entered = !last || last.chapter !== chapter;
  return {
    chapter, p: Math.min(1, mic ? 1 - Math.exp(-2.2 * inn / len) : inn / len), beatsIn: inn, beatsLeft: mic ? null : Math.max(0, len - inn), toDrop: mic ? null : toDrop,
    drops, vocal: 0, source: mic ? 'microphone' : 'decks', entered, from: !last ? null : entered ? last.chapter : last.from,
  };
}
function music(b: number, bpm = 140, amp = 1): Music {
  const index = Math.floor(b);
  return { pos: b, index, phase: b - index, amp, bass: 0.7, mid: 0.5, high: 0.4, t: b * 60 / bpm };
}
const clone = (ps: Pose[]): Pose[] => ps.map((p) => ({ p: p.p.clone(), q: p.q.clone(), s: p.s }));

// ---- 1. The bars ----

/** The longest step of any bar between two frames, and which. */
function farthest(a: Pose[], b: Pose[]): { step: number; turn: number; i: number } {
  let step = 0, turn = 0, i = 0;
  for (let k = 0; k < a.length; k++) {
    const d = a[k].p.distanceTo(b[k].p);
    if (d > step) { step = d; i = k; }
    turn = Math.max(turn, a[k].q.angleTo(b[k].q));
  }
  return { step, turn, i };
}

for (const from of CHAPTERS) {
  test('Letters: any chapter can follow ' + from + ', and no bar jumps (only the drop slams)', () => {
    const bad: string[] = [];
    // sixteen frames where the page has one: a real motion's step shrinks with them, a jump's does not
    const db = 140 / 60 / FPS / 16;
    for (const to of CHAPTERS) for (const mic of [false, true]) for (const cut of [9.3, 21.7]) {
      const bars = new Bars(SHAPES);
      const tr: Track = [[from, cut], [to, to === 'drop' ? 16 : 40]];
      let last: Story | null = null, was: Pose[] | null = null, worst = 0, turn = 0, at = '';
      for (let b = 0; b < cut + 10; b += db) {
        const s = storyAt(tr, b, last, mic);
        bars.step(s, music(b), last ? db : 0, 5);
        const slams = s.chapter === 'drop' && s.beatsIn < 0.2;
        if (was && !slams) {
          const f = farthest(was, bars.shown);
          if (f.step > worst) { worst = f.step; at = 'bar ' + f.i + ' at beat ' + b.toFixed(2) + ' (' + s.chapter + ')'; }
          turn = Math.max(turn, f.turn);
        }
        was = clone(bars.shown);
        last = s;
        if (bars.shown.some((p) => !isFinite(p.p.length() + p.q.length() + p.s) || p.s <= 0)) { bad.push(to + ': not finite at beat ' + b.toFixed(2)); break; }
      }
      if (worst > 0.28) bad.push(to + (mic ? ' (microphone)' : '') + ' at ' + cut + ': moved ' + worst.toFixed(3) + ', ' + at);
      if (turn > 0.25) bad.push(to + (mic ? ' (microphone)' : '') + ' at ' + cut + ': turned ' + turn.toFixed(3));
    }
    assert.deepEqual(bad, []);
  });
}

test('Letters: a deck that jumps inside a chapter: the bars run over to where the story is, none jumps', () => {
  const bad: string[] = [];
  const db = 140 / 60 / FPS / 16;
  for (const chapter of CHAPTERS) for (const to of [2.3, 30.6]) {
    const bars = new Bars(SHAPES);
    const tr: Track = [[chapter, 48]];
    let last: Story | null = null, was: Pose[] | null = null, worst = 0;
    for (let n = 0; n * db < 8; n++) {
      const b = (n * db < 4 ? 14.2 : to) + n * db;
      const s = storyAt(tr, b, last);
      bars.step(s, music(b), last ? db : 0, 6);
      if (was) worst = Math.max(worst, farthest(was, bars.shown).step);
      was = clone(bars.shown); last = s;
    }
    if (worst > 0.28) bad.push(chapter + ' to beat ' + to + ': moved ' + worst.toFixed(3));
  }
  assert.deepEqual(bad, []);
});

test('Letters: the intro gets every bar up and home before it ends, on whole beats, one after the other', () => {
  const orders = SHAPES.map((p) => p.order).sort((a, b) => a - b);
  assert.deepEqual(orders, SHAPES.map((_, i) => i), 'each has its turn');
  for (const L of [16, 24, 32, 33, 48, 64, 128, 271]) {
    const { first, gap, fly } = introPlan(L);
    assert.ok(first + 13 * gap + fly <= L, L + ' beats: the last is home at ' + (first + 13 * gap + fly));
    assert.equal(2 * gap, Math.floor(2 * gap), L + ' beats: they rise on the beat or half way to the next');
    assert.ok(gap > 0 && first >= 7, L + ' beats: after another show they have fallen on to the floor first');
    const bars = new Bars(SHAPES);
    let last: Story | null = null, lifts = 0;
    for (let b = 0; b < L - 0.01; b += 1 / 24) {
      const s = storyAt([['intro', L], ['groove', 64]], b, last);
      bars.step(s, music(b), last ? 1 / 24 : 0, 0);
      lifts += bars.hits.filter((h) => h.what === 'lift').length;
      last = s;
    }
    assert.equal(lifts, 14, L + ' beats: fourteen get up');
    SHAPES.forEach((p, i) => assert.ok(bars.shown[i].p.distanceTo(p.home) < 0.1, L + ' beats: bar ' + i + ' is home'));
  }
});

test('Letters: in the intro the bars lie on the floor, none on another, each flat on a face of its own', () => {
  SHAPES.forEach((p, i) => {
    assert.ok(Math.abs(p.lie.p.y + lowest(p.box, p.lie.q) - FLOOR_Y) < 0.02, 'bar ' + i + ' touches the floor');
    const down = new THREE.Vector3(0, 1, 0).applyQuaternion(p.lie.q.clone().invert());
    assert.ok(Math.max(Math.abs(down.x), Math.abs(down.y), Math.abs(down.z)) > 0.999, 'bar ' + i + ' lies flat');
    const r = (o: typeof p): number => (o.box.max.x - o.box.min.x) / 2;
    SHAPES.slice(0, i).forEach((o, k) => assert.ok(p.lie.p.distanceTo(o.lie.p) > r(p) + r(o), 'bars ' + k + ' and ' + i + ' are apart'));
  });
});

test('Letters: in the groove every kick throws a letter and it is back on the next, whatever the phrase', () => {
  THROWS.forEach((row) => { assert.equal(row.length, 16); row.forEach((m) => assert.ok(m > 0 && m < 32)); });
  for (let v = 0; v < THROWS.length; v++) for (let n = 0; n < 16; n++) {
    const bars = new Bars(SHAPES);
    const at = (b: number): Pose[] => { bars.enter(); bars.step(storyAt([['groove', 64]], b, null), music(b), 0, v); return clone(bars.shown); };
    const up = at(n + 0.5), down = at(n + 0.999);
    SHAPES.forEach((p, i) => {
      if (THROWS[v][n] & (1 << p.letter)) assert.ok(up[i].p.y > p.home.y + 0.7, 'beat ' + n + ' throws bar ' + i);
      else assert.ok(up[i].p.distanceTo(p.home) < 0.05, 'beat ' + n + ' leaves bar ' + i);
      assert.ok(down[i].p.distanceTo(p.home) < 0.05 && down[i].q.angleTo(new THREE.Quaternion()) < 0.05, 'bar ' + i + ' has landed after beat ' + n);
    });
  }
});

test('Letters: seen from EYE the bars of the breakdown are the word, though they are near and far, small and huge', () => {
  const bars = new Bars(SHAPES);
  let last: Story | null = null;
  // held at the beginning of the float: the camera is at EYE
  for (let b = 0; b < 20; b += 1 / 24) { const s = storyAt([['breakdown', 64]], b, last); bars.step(s, music(b), last ? 1 / 24 : 0, 0); bars.orbit = (bars as unknown as { way: number }).way = 0; last = s; }
  const from = shotFor(last!, 0, 3, 0, 16 / 9, shot());
  assert.ok(new THREE.Vector3(from.x, from.y, from.z).distanceTo(EYE) < 1e-6, 'the float begins at EYE');
  const sizes: number[] = [];
  SHAPES.forEach((p, i) => {
    const o = bars.shown[i];
    sizes.push(o.s);
    for (let c = 0; c < 8; c++) {
      const local = new THREE.Vector3(c & 1 ? p.box.max.x : p.box.min.x, c & 2 ? p.box.max.y : p.box.min.y, c & 4 ? p.box.max.z : p.box.min.z);
      const seen = local.clone().multiplyScalar(o.s).applyQuaternion(o.q).add(o.p).sub(EYE).normalize();
      const word = local.clone().add(p.home).sub(EYE).normalize();
      assert.ok(seen.angleTo(word) < 0.004, 'bar ' + i + ' is off its place by ' + seen.angleTo(word));
    }
  });
  assert.ok(Math.max(...sizes) / Math.min(...sizes) > 5, 'some are giants');
});

test('Letters: where a build falls into a breakdown the X comes home too, a beat before: the word is whole once, and comes apart', () => {
  const off = function (fell: boolean): number { // how far from home its bars are at the end of a build whose drop is still far
    const bars = new Bars(SHAPES), far: Track = [['build', 32], ['breakdown', 64], ['build', 32], ['drop', 16]];
    let last: Story | null = null;
    for (let b = 0; b < 31.98; b += 1 / 24) { const s = Object.assign(storyAt(far, b, last), { toBreak: fell ? 32 - b : null }); bars.step(s, music(b), last ? 1 / 24 : 0, 0); last = s; }
    return Math.max(...SHAPES.map((p, i) => bars.shown[i].p.distanceTo(p.home)));
  };
  assert.ok(off(true) < 0.05, 'a bar is still ' + off(true).toFixed(2) + ' away');
  assert.ok(off(false) > 1.2, 'without it the X would hang in the ring: ' + off(false).toFixed(2));
});

test('Letters: the build locks A, P, H, E in turn, on the beat, with room left for the X; the X only with the drop', () => {
  for (const L of [2, 4, 8, 12, 16, 24, 32, 36, 64]) {
    const at = lockBeats(L);
    for (let k = 0; k < 4; k++) assert.ok(at[k] >= 0 && at[k] < L && at[k] === Math.round(at[k]) && (k === 0 || at[k] >= at[k - 1]), L + ' beats: ' + at);
  }
  for (const L of [16, 24, 32, 36]) for (const mic of [false, true]) {
    const bars = new Bars(SHAPES);
    let last: Story | null = null;
    const locked: string[] = [], when: number[] = [];
    for (let b = 0; b < 8 + L - 0.02; b += 1 / 48) {
      const s = storyAt([['breakdown', 8], ['build', L], ['drop', 16]], b, last, mic);
      bars.step(s, music(b), last ? 1 / 48 : 0, 0);
      for (const h of bars.hits) if (h.what === 'lock') { locked.push('APHEX'[h.letter]); when.push(b); }
      if (s.chapter === 'build') {
        const e = new THREE.Quaternion(), x = SHAPES.map((p, i) => p.letter === 4 && bars.shown[i].p.distanceTo(p.home) < 0.3 && bars.shown[i].q.angleTo(e) < 0.1);
        assert.ok(s.toDrop !== null && s.toDrop < 0.3 || !x.some(Boolean), 'the X is out at beat ' + b);
      }
      last = s;
    }
    const name = L + ' beats' + (mic ? ' (microphone)' : '');
    assert.equal(locked.join(''), 'APHE', name);
    when.forEach((b) => assert.ok(Math.abs(b - Math.round(b)) < 0.03, name + ': a lock at ' + b));
    if (!mic) assert.deepEqual(when.map((b) => Math.round(b) - 8), lockBeats(L), name);
    SHAPES.forEach((p, i) => { if (p.letter < 4) assert.ok(bars.shown[i].p.distanceTo(p.home) < 0.1, name + ': bar ' + i + ' is home'); });
  }
});

test('Letters: a build the microphone hears, which the drop ends at two thirds of its rise: A, P, H and E have locked by then', () => {
  for (const L of [12, 16, 32]) {
    const bars = new Bars(SHAPES);
    let last: Story | null = null, locked = '';
    for (let b = 0; b < 8 + L; b += 1 / 48) {
      const s = storyAt([['breakdown', 8], ['build', L], ['drop', 16]], b, last, true);
      if (s.chapter === 'build') s.p = 0.67 * s.beatsIn / L;
      bars.step(s, music(b), last ? 1 / 48 : 0, 0);
      for (const h of bars.hits) if (h.what === 'lock') locked += 'APHEX'[h.letter];
      last = s;
    }
    assert.equal(locked, 'APHE', L + ' beats');
  }
});

test('Letters: the X lands with the drop: a sixth of a beat into it the word is whole, whatever came before', () => {
  for (const from of CHAPTERS) for (const mic of [false, true]) {
    if (from === 'drop') continue;
    const bars = new Bars(SHAPES);
    let last: Story | null = null, hits = 0;
    for (let b = 0; b < 12.17; b += 1 / 48) {
      const s = storyAt([[from, 12], ['drop', 16]], b, last, mic);
      bars.step(s, music(b), last ? 1 / 48 : 0, 0);
      if (s.chapter === 'drop') hits += bars.hits.filter((h) => h.what === 'drop').length;
      last = s;
    }
    assert.equal(hits, 1, 'one hit, from ' + from);
    SHAPES.forEach((p, i) => {
      const d = bars.shown[i].p.clone().sub(p.home);
      assert.ok(Math.hypot(d.x, d.y) < 0.12 && Math.abs(d.z) < 0.5, 'from ' + from + ': bar ' + i + ' is ' + d.length().toFixed(2) + ' off');
    });
  }
});

test('Letters: in the peak the bars change places, and the word is whole on the beats of its first half and on the one', () => {
  for (let v = 0; v < FIGURES.length; v++) {
    const bars = new Bars(SHAPES);
    const at = (b: number): Pose[] => { bars.enter(); bars.step(storyAt([['peak', 64]], b, null), music(b), 0, v); return clone(bars.shown); };
    let moved = 0;
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 16]) {
      const now = at(n);
      SHAPES.forEach((p, i) => {
        const here = now.findIndex((o, k) => SHAPES[k].form === p.form && o.p.distanceTo(p.home) < 0.05 && Math.abs(o.s - 1) < 1e-6);
        assert.ok(here >= 0, 'phrase ' + v + ', beat ' + n + ': the place of bar ' + i + ' is taken by one of its form');
        if (here !== i) moved++;
      });
    }
    assert.ok(moved > 8, 'phrase ' + v + ': they do change places (' + moved + ')');
    // and letter by letter it comes back
    for (let l = 0; l < 4; l++) { const now = at(12 + l); SHAPES.forEach((p, i) => { if (p.letter <= l) assert.ok(now[i].p.distanceTo(p.home) < 0.05, 'phrase ' + v + ': bar ' + i + ' is back on beat ' + (12 + l)); }); }
    const away = at(10); assert.ok(SHAPES.filter((p, i) => away[i].p.distanceTo(p.home) > 0.5).length >= 9, 'phrase ' + v + ': a figure of its own');
  }
});

test('Letters: a DJ loops the last beats of a build: the bars go round again, nothing piles up, and the X still lands with the drop', () => {
  for (const [L, loop] of [[32, 0.25], [32, 0.5], [32, 1], [32, 2], [32, 4], [16, 2], [2, 2]]) {
    // (forty frames where the page has one, and from the build's last bars on: a motion's step shrinks with them, a jump's does not)
    const bars = new Bars(SHAPES), db = 140 / 60 / FPS / 40;
    let last: Story | null = null, was: Pose[] | null = null, b = Math.max(6, L - 2), rounds = 0, worst = 0, locks = 0, spin = -1;
    const end = 8 + L;
    for (let n = 0; b < end + 1; n++) {
      const s = storyAt([['outro', 8], ['build', L], ['drop', 16]], b, last);
      bars.step(s, music(b), last ? db : 0, 0);
      assert.ok(bars.spin >= spin, 'the ring never turns back'); spin = bars.spin;
      if (s.chapter === 'build') locks += bars.hits.filter((h) => h.what === 'lock').length;
      if (was && s.chapter === 'build') worst = Math.max(worst, farthest(was, bars.shown).step);
      bars.shown.forEach((p, i) => assert.ok(p.p.length() < 24 && p.s > 0.9 && p.s < 2.1, L + '/' + loop + ': bar ' + i + ' is lost at beat ' + b.toFixed(2)));
      was = clone(bars.shown); last = s;
      b += db;
      if (b >= end - 0.01 && rounds < 8) { b -= loop; rounds++; }
    }
    assert.ok(worst < 0.15, L + ' beats, a loop of ' + loop + ': a bar jumped ' + worst.toFixed(2));
    assert.ok(locks <= 4 + 8, L + ' beats, a loop of ' + loop + ': ' + locks + ' locks');
    SHAPES.forEach((p, i) => assert.ok(bars.shown[i].p.distanceTo(p.home) < 0.5, 'bar ' + i + ' is home after the drop'));
  }
});

test('Letters: in the groove exactly the letters that were thrown land on the next beat, across phrases too', () => {
  const bars = new Bars(SHAPES);
  let last: Story | null = null, up = -1, beats = 0;
  const at = (b: number): number => {
    const n = Math.floor(b), m = clone(bars.shown);
    return n >= 0 ? [0, 1, 2, 3, 4].reduce((bits, l) => bits | (SHAPES.some((p, i) => p.letter === l && m[i].p.y > p.home.y + 0.5) ? 1 << l : 0), 0) : 0;
  };
  for (let b = 0; b < 100; b += 1 / 24) {
    const s = storyAt([['groove', 128]], b, last);
    bars.step(s, music(b), last ? 1 / 24 : 0, Math.floor(b / 16));
    const landed = bars.hits.filter((h) => h.what === 'land').reduce((bits, h) => bits | (1 << h.letter), 0);
    if (landed) { assert.equal(landed, up, 'beat ' + b.toFixed(1)); beats++; }
    if (b % 1 > 0.45 && b % 1 < 0.49) up = at(b);
    last = s;
  }
  assert.ok(beats >= 98, 'something lands on every beat: ' + beats);
});

test('Letters: the build whirls faster and faster; when it is known to come the X is on its way to the drop; the outro shivers on the kick', () => {
  const bars = new Bars(SHAPES);
  let last: Story | null = null;
  const spin: number[] = [];
  let near = 99;
  for (let b = 0; b < 40; b += 1 / 48) {
    const s = storyAt([['build', 32], ['outro', 32]], b, last);
    if (s.chapter === 'build') s.toDrop = 32 - b;
    bars.step(s, music(b), last ? 1 / 48 : 0, 0);
    if (Math.abs(b - Math.round(b)) < 0.005 && b < 32.5) spin[Math.round(b)] = bars.spin;
    if (s.toDrop !== null && s.toDrop < 0.16) near = Math.min(near, bars.shown[12].p.distanceTo(SHAPES[12].home));
    last = s;
  }
  assert.ok(spin[31] - spin[29] > 4 * (spin[3] - spin[1]) && spin[3] > spin[1], 'a turn of ' + (spin[3] - spin[1]).toFixed(2) + ' at first, of ' + (spin[31] - spin[29]).toFixed(2) + ' at the end');
  assert.ok(near < 3.2, 'the X is nearly there: ' + near.toFixed(1));
  for (const n of [12, 13]) {
    let most = 0;
    for (let x = 0; x < 1; x += 1 / 40) { bars.enter(); bars.step(storyAt([['outro', 32]], n + x, null), music(n + x), 0, 0); SHAPES.forEach((p, i) => { most = Math.max(most, Math.abs(bars.shown[i].p.z - p.home.z)); }); }
    assert.ok(most > 0.05 && most < 0.3, 'the kick of beat ' + n + ' shakes the bars by ' + most.toFixed(3));
  }
});

test('Letters: in the peak the letters come home with a lock each, A P H E on the last four beats, and the X on the one', () => {
  const bars = new Bars(SHAPES);
  let last: Story | null = null;
  const seen: string[] = [];
  for (let b = 0; b < 33; b += 1 / 24) {
    const s = storyAt([['peak', 64]], b, last);
    bars.step(s, music(b), last ? 1 / 24 : 0, Math.floor(b / 16));
    for (const h of bars.hits) if (h.what !== 'beat') seen.push((h.what === 'drop' ? '*' : 'APHEX'[h.letter]) + Math.round(b));
    last = s;
  }
  assert.deepEqual(seen, ['A12', 'P13', 'H14', 'E15', '*16', 'A28', 'P29', 'H30', 'E31', '*32']);
});

test('Letters: a drop is a drop also when the deck is cued back to its first beat, and none when it is cued into its middle', () => {
  const bars = new Bars(SHAPES);
  let last: Story | null = null, b = 0;
  const hits: number[] = [];
  for (let n = 0; n < 2400; n++) {
    b += 1 / 48;
    if (n === 700) b = 8;            // back to the drop's first beat, from its seventh
    if (n === 1100) b = 13;          // and on into its middle
    const s = storyAt([['build', 8], ['drop', 60]], b, last);
    bars.step(s, music(b), last ? 1 / 48 : 0, 0);
    if (bars.hits.some((h) => h.what === 'drop')) hits.push(n);
    last = s;
  }
  assert.deepEqual(hits.map((n) => (n < 600 ? 'the drop' : n === 700 ? 'cued back' : n)), ['the drop', 'cued back']);
});

test('Letters: the decks take over from the microphone inside an intro, or fall silent: no bar jumps', () => {
  const db = 140 / 60 / FPS / 16;
  for (const first of [true, false]) for (const at of [6.2, 9.4, 13.3]) {
    const bars = new Bars(SHAPES);
    let last: Story | null = null, was: Pose[] | null = null, worst = 0;
    for (let b = 0; b < 15.5; b += db) {
      const s = storyAt([['intro', (b < at) === first ? 16 : 48]], b, last, false);
      bars.step(s, music(b), last ? db : 0, 0);
      if (was) worst = Math.max(worst, farthest(was, bars.shown).step);
      was = clone(bars.shown); last = s;
    }
    assert.ok(worst < 0.28, 'at beat ' + at + ': moved ' + worst.toFixed(2));
  }
});

// ---- 2. The picture ----

type Move = Partial<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>>;
const COLORS = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.35, 0.45, 0.6), c: new THREE.Color(0.05, 0.08, 0.13) };
const LOUD: Record<Chapter, number> = { intro: 0.7, groove: 0.95, breakdown: 0.12, build: 0.5, drop: 1, peak: 1, outro: 0.7 };

/** A frame of the page at a beat of the story: the scene's own beats and time count from `from`. */
function frameOf(s: Story, b: number, dt: number, bpm: number, from: number, mv: Move = {}, clockB = b): Frame {
  const bi = Math.floor(clockB), ph = clockB - bi, on = Math.floor(clockB - dt * bpm / 60) !== bi;
  const loud = LOUD[s.chapter], kick = s.chapter === 'breakdown' ? 0 : Math.exp(-ph * 8);
  const audio = {
    time: 50 + (b - from) * 60 / bpm, dt, bpm, beatPos: clockB, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: ((((bi % 4) + 4) % 4) + ph) / 4,
    beat: Math.exp(-ph * 5), kick, bass: 0.6, mid: 0.5, high: 0.4, level: 0.6, intensity: loud, dropFlash: s.chapter === 'drop' ? Math.exp(-s.beatsIn / 2) : 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: loud < 0.3, onBeat: on, onKick: on && kick > 0, onBar: on && bi % 4 === 0,
    onPhrase: on && bi % 16 === 0, onDrop: s.chapter === 'drop' && s.entered, onBreakdown: false,
  } as AudioFrame;
  const beats = b - from;
  return Object.assign({ audio, t: beats * 60 / bpm, beats, travel: 300 + beats, dt, colors: COLORS, variant: Math.floor(clockB / 16), story: s }, AT_REST, mv) as Frame;
}

interface Inside { meshes: THREE.Mesh[]; at: Pose[]; gates: THREE.Mesh[]; up: number; hallD: number; burstU: Record<string, THREE.IUniform>; sparkU: Record<string, THREE.IUniform>; floorU: Record<string, THREE.IUniform>; ghostU: Record<string, THREE.IUniform>; flareU: Record<string, THREE.IUniform>; slabU: Record<string, THREE.IUniform> }
const inside = (s: Letters): Inside => s as unknown as Inside;

// Everything the scene holds that a frame can change: every number, flag, vector, colour, quaternion and matrix
// reachable from it, in a fixed order. Left out: ids, geometry and textures, functions, and the scratch a frame writes
// before it reads it.
const SKIP = new Set(['uuid', 'id', 'parent', 'geometry', 'image', 'source', 'data', '_listeners', 'userData', 'onBeforeCompile', 'shapes',
  'a', 'b', 'v', 'v2', 'q', 'e', 'tmpC', 'tmpQ', 'tmpV', 'look']);
function walk(o: unknown, path: string, seen: Set<unknown>, vals: number[], paths: string[] | null): void {
  if (typeof o === 'number') { vals.push(o); if (paths) paths.push(path); return; }
  if (typeof o === 'boolean') { vals.push(o ? 1 : 0); if (paths) paths.push(path); return; }
  if (!o || typeof o !== 'object' || seen.has(o)) return;
  if (ArrayBuffer.isView(o) || o instanceof THREE.BufferGeometry || o instanceof THREE.Texture || o instanceof THREE.RenderTarget || o instanceof Map || o instanceof Set) return;
  seen.add(o);
  for (const k of Object.keys(o)) {
    // (a, b, v, q, e: the scratch of Bars alone; a pose's own p, q and s are not)
    if (SKIP.has(k) && !(k.length === 1 && !path.endsWith('.bars'))) continue;
    walk((o as Record<string, unknown>)[k], path + '.' + k, seen, vals, paths);
  }
}
function snap(s: Letters, paths: string[] | null = null): number[] {
  const vals: number[] = [];
  walk(s, 'letters', new Set(), vals, paths);
  return vals;
}
function firstDiff(a: Letters, b: Letters, tol: number, but: RegExp | null = null): string | null {
  const x = snap(a), y = snap(b);
  if (x.length !== y.length) return 'the scene holds ' + x.length + ' values, its twin ' + y.length;
  let paths: string[] | null = null;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i] - y[i]) <= tol * (1 + Math.abs(y[i])) || (x[i] !== x[i] && y[i] !== y[i])) continue;
    if (!paths) { paths = []; snap(a, paths); }
    if (but && but.test(paths[i])) continue;
    return paths[i] + ': ' + x[i] + ' (its twin ' + y[i] + ')';
  }
  return null;
}

const corner = new THREE.Vector3();
/** How far the camera is from the nearest bar's box. */
function nearestBar(s: Letters): { d: number; i: number } {
  let d = 1e9, i = -1;
  inside(s).at.forEach((o, k) => {
    corner.copy(s.camera.position).sub(o.p).applyQuaternion(o.q.clone().invert()).divideScalar(o.s);
    const x = SHAPES[k].box.distanceToPoint(corner) * o.s;
    if (x < d) { d = x; i = k; }
  });
  return { d, i };
}

for (const mic of [false, true]) {
  test('Letters: a whole track from the ' + (mic ? 'microphone' : 'decks') + ', with jumps, a still frame and a stall: finite, off the floor, clear of the camera', () => {
    const s = new Letters();
    s.resize(1920, 1080);
    s.enter();
    let last: Story | null = null, b = 0;
    const total = TRACK.reduce((n, c) => n + c[1], 0), bad: string[] = [];
    const JUMPS: Record<number, number> = { 900: 200, 1500: 20, 2200: 150, 2600: 70, 3300: 290 };
    let far = 0, lastJump = -999;
    for (let n = 0; b < total && n < 9000; n++) {
      const dt = n % 500 === 250 ? 0 : n % 700 === 350 ? 0.4 : DT;
      if (JUMPS[n] !== undefined) { far += JUMPS[n] - b; lastJump = n; }
      b = JUMPS[n] !== undefined ? JUMPS[n] : b + dt * 140 / 60;
      const st = storyAt(TRACK, b, last, mic);
      // the page counts the scene's beats on through a jump of the deck
      s.update(frameOf(st, b - far, dt, 140, 0, {}, b));
      last = st;
      if (n % 7 === 0) {
        const paths: string[] = [], v = snap(s, paths), k = v.findIndex((x) => !isFinite(x) || x !== x);
        const known = /\.locks\.|\.held\.|lastIndex/;  // (NaN: not yet)
        if (k >= 0 && !known.test(paths[k])) { bad.push('beat ' + b.toFixed(1) + ': ' + paths[k] + ' is ' + v[k]); break; }
      }
      inside(s).at.forEach((o, i) => { const y = o.p.y + lowest(SHAPES[i].box, o.q) * o.s; if (y < FLOOR_Y - 1e-6) bad.push('beat ' + b.toFixed(1) + ': bar ' + i + ' reaches ' + y.toFixed(3)); });
      if (s.camera.position.y < FLOOR_Y + 0.15) bad.push('beat ' + b.toFixed(1) + ': the camera is in the floor');
      const near = nearestBar(s);
      // (while the bars run over from one chapter to the next, one may cross the lens)
      if (near.d < 0.35 && st.beatsIn > 6 && n - lastJump > 160) bad.push('beat ' + b.toFixed(1) + ' (' + st.chapter + '): the camera is ' + near.d.toFixed(2) + ' from bar ' + near.i);
      if (bad.length > 6) break;
    }
    assert.deepEqual(bad, []);
  });
}

test('Letters: held for four minutes, a breakdown keeps the camera clear of every bar, and comes back to the word', () => {
  for (const drops of [0, 1]) for (const known of [true, false]) {
    const s = new Letters();
    s.resize(1920, 1080);
    s.enter();
    const len = 240 * 140 / 60, bad: string[] = [];
    let back = 0, last: Story | null = null;
    for (let n = 0; n < 240 * 20; n++) {
      const b = n * 0.05 * 140 / 60;
      const st: Story = { chapter: 'breakdown', p: b / len, beatsIn: b, beatsLeft: known ? len - b : null, toDrop: null, drops, vocal: 0, source: 'decks', entered: n === 0, from: null };
      s.update(frameOf(st, b, 0.05, 140, 0));
      const near = nearestBar(s);
      if (near.d < 0.9 && bad.length < 5) bad.push('beat ' + b.toFixed(1) + ': ' + near.d.toFixed(2) + ' from bar ' + near.i);
      if (b > 40 && s.camera.position.distanceTo(EYE) < 1.2) back++;
      last = st;
    }
    assert.deepEqual(bad, [], drops + ' drops');
    assert.ok(back > 0, 'the bars were the word again');
    if (known) assert.ok(s.camera.position.distanceTo(EYE) < 4 && last!.p > 0.99, 'and it ends there, when the end is known: ' + s.camera.position.distanceTo(EYE).toFixed(2));
  }
});

test('Letters: in a long groove the camera leaves the word behind in its sixth phrase, whatever the page counts, and is back in front of it', () => {
  for (const [len, times] of [[272, 2], [128, 1], [104, 1], [96, 0], [64, 0], [32, 0]]) for (const variant of len > 128 ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 3, 7]) {
    const s = new Letters();
    s.resize(1920, 1080);
    s.enter();
    let last: Story | null = null, away = 0, was = false, lost = 0;
    const where = new THREE.Vector3();
    for (let b = 0; b < len; b += DT * 2 * 140 / 60) {
      const st: Story = { chapter: 'groove', p: b / len, beatsIn: b, beatsLeft: len - b, toDrop: null, drops: 0, vocal: 0, source: 'decks', entered: b === 0, from: null };
      s.update(Object.assign(frameOf(st, b, b ? DT * 2 : 0, 140, 1), { variant: variant + Math.floor(b / 16) }));
      last = st;
      const gone = s.camera.position.z < 0, c = s.camera.position;
      if (Math.abs(c.z) < 8) { const near = nearestBar(s); assert.ok(near.d > 2, 'a groove of ' + len + ', the page at phrase ' + variant + ', beat ' + b.toFixed(1) + ': ' + near.d.toFixed(2) + ' from bar ' + near.i); }
      if (b > 1) assert.ok(c.distanceTo(where) < 1.6, 'beat ' + b.toFixed(1) + ': the camera goes ' + c.distanceTo(where).toFixed(2) + ' in a frame');
      where.copy(c);
      if (gone && !was) { away++; assert.ok(passing(st), 'it goes by in its own phrase: beat ' + b.toFixed(1)); }
      if (gone) lost += DT * 2 * 140 / 60;
      was = gone;
    }
    assert.equal(away, times, 'a groove of ' + len + ' beats, the page at phrase ' + variant + ': it went by ' + away + ' times');
    assert.ok(lost <= times * 18, 'and was away for ' + lost.toFixed(0) + ' beats');
    assert.ok(last && s.camera.position.z > 8, 'it ends in front of the word: ' + s.camera.position.z.toFixed(1));
  }
});

/** The groove's flight past the word from beat 74 on, the page's phrase lines `off` beats after the groove's own: at beat `cut` the chapter `to` begins (NaN: none). The nearest a bar comes to the camera, and the farthest that goes in a frame. */
function flight(mic: boolean, off: number, variant: number, cut: number, to: Chapter, bpm: number, until: number): { near: number; at: number; far: number } {
  const s = new Letters(), out = { near: 1e9, at: 0, far: 0 }, was = new THREE.Vector3(), step = DT * bpm / 60;
  s.resize(1920, 1080);
  s.enter();
  for (let b = 74, n = 0; b < until; b += step, n++) {
    const over = b >= cut, inn = over ? b - cut : b, left = mic ? null : over ? 64 - inn : Math.min(cut || 1e9, 144) - b;
    const st: Story = { chapter: over ? to : 'groove', p: over ? inn / 64 : mic ? 1 - Math.exp(-b / 64) : b / 144, beatsIn: inn, beatsLeft: cut ? (over || !mic ? left : null) : left, toDrop: null, drops: over && to === 'drop' ? 1 : 0, vocal: 0, source: mic ? 'microphone' : 'decks',
      entered: n === 0 || (over && b - step < cut), from: over ? 'groove' : null };
    s.update(Object.assign(frameOf(st, b, n ? DT : 0, bpm, 1), { variant: variant + Math.floor((b - off + 16) / 16) }));
    const near = nearestBar(s), c = s.camera.position;
    if (near.d < out.near) { out.near = near.d; out.at = b; }
    if (n > 60 && !(over && to === 'drop' && inn < 1)) out.far = Math.max(out.far, c.distanceTo(was));
    was.copy(c);
  }
  return out;
}

test('Letters: wherever the page\'s phrase lines fall in the flight past the word and back, by ear and from the decks, the camera goes round the word and through no bar', () => {
  const wrong: string[] = [];
  for (const mic of [true, false]) for (let off = 0; off < 16; off += 0.5) for (const variant of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const r = flight(mic, off, variant, NaN, 'groove', off % 1 ? 120 : 140, 112);
    if (r.near < 3 || r.far > 1) wrong.push((mic ? 'by ear' : 'decks') + ', phrase lines ' + off + ' beats late, phrase ' + variant + ': ' + r.near.toFixed(2) + ' from a bar at beat ' + r.at.toFixed(1) + ', at most ' + r.far.toFixed(2) + ' in a frame');
  }
  assert.deepEqual(wrong.slice(0, 6), [], wrong.length + ' of 512');
});

test('Letters: a chapter that begins while the camera is past the word, or on its way back, or a cue back to the groove\'s first beat: it goes through no bar', () => {
  const wrong: string[] = [];
  for (const to of ['breakdown', 'build', 'drop', 'peak', 'outro', 'groove'] as Chapter[]) for (let cut = 80; cut < 106; cut += 0.5) for (const variant of [1, 3, 5]) {
    const r = flight(true, 1.5, variant, cut, to, 140, cut + 14);
    if (r.near < 0.9) wrong.push(to + ' at beat ' + cut + ', phrase ' + variant + ': ' + r.near.toFixed(2) + ' from a bar at beat ' + r.at.toFixed(1));
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' of 936');
});

test('Letters: at the drop the word is as wide as the screen and never cut, on every shape of screen, through all four bars', () => {
  const v = new THREE.Vector3();
  for (const [w, h] of [[1920, 1080], [3840, 2160], [1024, 768], [2560, 1080], [3840, 1080], [1080, 1080]]) {
    const s = new Letters();
    s.resize(w, h);
    s.enter();
    let last: Story | null = null;
    for (let n = 0; n < 16 / (140 / 60) * FPS - 1; n++) {
      const b = 4 + n * DT * 140 / 60;
      const st = storyAt([['build', 4], ['drop', 17]], b, last);
      s.update(frameOf(st, b, n ? DT : 0, 140, 0));
      last = st;
      if (n < 20) continue;                 // (the X has slammed in, the shake is out)
      s.camera.updateMatrixWorld();
      let x0 = 9, x1 = -9;
      inside(s).at.forEach((o, i) => { for (const x of [SHAPES[i].box.min.x, SHAPES[i].box.max.x]) for (const z of [SHAPES[i].box.min.z, SHAPES[i].box.max.z]) { v.set(x, 0, z).applyQuaternion(o.q).add(o.p).project(s.camera); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); } });
      const wide = (x1 - x0) / 2;
      assert.ok(wide > 0.85 && x0 > -1.03 && x1 < 1.03, w + 'x' + h + ', beat ' + (b - 4).toFixed(1) + ': ' + (wide * 100).toFixed(0) + '% of the frame, from ' + x0.toFixed(2) + ' to ' + x1.toFixed(2));
    }
  }
});

test('Letters: the drop carries the word down the hall and out', () => {
  const s = new Letters();
  s.resize(1920, 1080);
  s.enter();
  let last: Story | null = null, gone = NaN;
  const tr: Track = [['build', 16], ['drop', 16], ['peak', 80]];
  for (let n = 0; n < 60 / (140 / 60) * FPS; n++) {
    const b = n * DT * 140 / 60;
    const st = storyAt(tr, b, last);
    s.update(frameOf(st, b, n ? DT : 0, 140, 0));
    last = st;
    if (st.chapter === 'build') assert.ok(inside(s).up === 1 && inside(s).hallD === 0, 'the hall stands');
    if (gone !== gone && inside(s).up === 0) gone = b - 16;
  }
  assert.ok(gone > 13 && gone < 24, 'the hall is behind us ' + gone.toFixed(1) + ' beats after the hit');
});

/** What goes through the word in the drops and the peaks, and on which beat of the music's count: gates, rows of the hall, the A of light. */
/** Where the rows of pillars stand, read from what is drawn. */
function hallRows(s: Letters): number[] {
  const at: number[] = [];
  s.scene.traverse((o) => {
    const m = o as THREE.Mesh, u = m.material && (m.material as THREE.ShaderMaterial).uniforms;
    if (u && u.uChaseAt) { const a = m.geometry.getAttribute('aPos'); for (let i = 0; i < a.count; i++) if (a.getY(i) === 0 && !at.includes(a.getZ(i))) at.push(a.getZ(i)); }
  });
  assert.equal(at.length, 9, 'the hall has nine rows');
  return at;
}
interface Pass { what: 'gate' | 'between' | 'row' | 'the A'; chapter: Chapter; inn: number; at: number }
function passes(tr: Track, off: number, bpm: number, fps = FPS): Pass[] {
  const s = new Letters(), out: Pass[] = [], dt = 1 / fps, step = dt * bpm / 60;
  s.resize(1920, 1080);
  s.enter();
  const o = s as unknown as { lightU: Record<string, THREE.IUniform>; gateU: Array<Record<string, THREE.IUniform>> };
  const was = new Map<string, number>(), rows = hallRows(s);
  let last: Story | null = null;
  const total = tr.reduce((n, c) => n + c[1], 0);
  for (let n = 0; n * step < total; n++) {
    const b = n * step, st = storyAt(tr, b, last);
    s.update(frameOf(st, b, n ? dt : 0, bpm, 0, {}, b + off));
    last = st;
    const through = (key: string, what: Pass['what'], z: number, seen: boolean): void => {
      const w = was.get(key);
      was.set(key, z);
      if (w === undefined || w >= 0 || z < 0 || z - w > 8 || !seen || (st.chapter !== 'drop' && st.chapter !== 'peak')) return;
      out.push({ what, chapter: st.chapter, inn: st.beatsIn, at: b + off - step * z / (z - w) });
    };
    inside(s).gates.forEach((g, i) => through('gate' + i, i % 2 ? 'between' : 'gate', g.position.z, (o.gateU[i].uAmt.value as number) > 0.03));
    through('A', 'the A', o.lightU.uDoorZ.value as number, (o.lightU.uDoor.value as number) > 0.03);
    const run = o.lightU.uHallD.value as number;
    rows.forEach((z, k) => through('row' + k, 'row', z + run, inside(s).up > 0.99));
  }
  return out;
}

test('Letters: in the drops and the peaks whatever goes through the word goes through it on a beat, from the first one on', () => {
  const tr: Track = [['build', 16], ['drop', 16], ['peak', 64], ['breakdown', 24], ['build', 16], ['drop', 16], ['peak', 48]];
  // (the story and the music count from different places: the scene may be first seen anywhere between two beats)
  for (const [off, bpm, fps] of [[0, 140, 60], [0.4, 140, 60], [16.4, 122, 60], [64, 174, 30]]) {
    const all = passes(tr, off, bpm, fps), name = bpm + ' BPM, ' + fps + ' frames, ' + off + ' beats apart: ';
    for (const p of all) assert.ok(Math.abs(p.at - Math.round(p.at)) < 0.07, name + p.what + ' goes through ' + (p.at - Math.floor(p.at)).toFixed(2) + ' into a beat, ' + p.inn.toFixed(1) + ' beats into the ' + p.chapter);
    // in the peak the first five on the bar line, every one of them; from the second drop on the others half way between
    const gates = all.filter((p) => p.chapter === 'peak' && p.what === 'gate'), between = all.filter((p) => p.chapter === 'peak' && p.what === 'between');
    for (const p of gates) assert.equal(Math.round(p.at) % 4, 0, name + 'a gate on the bar line, ' + p.inn.toFixed(1) + ' beats into the peak');
    for (const p of between) assert.equal(Math.round(p.at) % 4, 2, name + 'one between two bar lines, ' + p.inn.toFixed(1) + ' beats into the peak');
    assert.ok(gates.length >= 26, name + 'a gate on every bar line of both peaks: ' + gates.length);
    assert.ok(between.length >= 11, name + 'and one between them after the second drop: ' + between.length);
    // the drop: faster and faster
    const drop = all.filter((p) => p.chapter === 'drop');
    for (const what of ['gate', 'between', 'row', 'the A']) assert.ok(drop.some((p) => p.what === what), name + 'in the drops there is: ' + what);
    assert.deepEqual(drop.filter((p) => p.what === 'row').map((p) => Math.round(p.inn + off % 1)), [8, 10, 12, 13, 14], name + 'every row that stood before the word went through it in the first drop, the last one with the A');
  }
});

test('Letters: a peak entered by a jump of the music, and not out of its drop, has its gates on the bar line from its first beat', () => {
  // the chapters begin at 0, 16, 48, 64, 80, 144, 168, 184, 200 and 248
  const tr: Track = [['intro', 16], ['groove', 32], ['build', 16], ['drop', 16], ['peak', 64], ['breakdown', 24], ['build', 16], ['drop', 16], ['peak', 48], ['outro', 40]];
  // from where to where, in beats of the track: a hot cue lands on a whole beat or a hair beside it
  const ways: Array<[string, number, number]> = [
    ['the breakdown, back to the peak\'s first beat', 160, 80], ['the breakdown, a hair late', 160.3, 80.05], ['the second build', 176, 80], ['the outro', 260, 200], ['the intro, before any drop', 10, 80],
    ['the groove', 40, 80], ['the first build', 58, 200], ['the middle of the drop', 70, 80], ['the end of the other drop', 198, 80], ['the breakdown, into the middle of a bar', 160, 97], ['the breakdown, into the middle of the other peak', 160, 230],
  ];
  for (const bpm of [138, 150]) for (const [name, from, to] of ways) {
    const s = new Letters(), lit = (s as unknown as { gateU: Array<Record<string, THREE.IUniform>> }).gateU, step = DT * bpm / 60;
    s.resize(1920, 1080);
    s.enter();
    let last: Story | null = null, was: number[] = [], pos = Math.max(0, from - 30), since = -1, first = 0;
    for (let n = 0; since < 24; n++) {
      if (since < 0 && pos >= from) { pos = to; since = 0; was = []; }
      const st = storyAt(tr, pos, last);
      s.update(frameOf(st, pos, n ? DT : 0, bpm, pos - n * step));
      last = st;
      const now = inside(s).gates.map((g) => g.position.z);
      if (since >= 0 && was.length && st.chapter === 'peak') now.forEach((z, i) => {
        if (i % 2 || !(was[i] < 0 && z >= 0) || z - was[i] > 8 || (lit[i].uAmt.value as number) < 0.05) return;
        const at = pos - step * z / (z - was[i]), off = at - 4 * Math.round(at / 4);
        assert.ok(Math.abs(off) < 0.1, bpm + ' BPM, from ' + name + ': a gate goes through ' + off.toFixed(2) + ' beats beside the bar line, ' + since.toFixed(1) + ' beats after the jump');
        first = first || since;
      });
      was = now; pos += step;
      if (since >= 0) since += step;
    }
    assert.ok(first > 0 && first < 12, bpm + ' BPM, from ' + name + ': the first gate is seen going through ' + first.toFixed(1) + ' beats after the jump');
  }
});

test('Letters: a drop that is cut short, or a loop held in the peak: the gates slide back on to the bar line, and never backwards', () => {
  const s = new Letters();
  s.resize(1920, 1080);
  s.enter();
  const lit = (s as unknown as { gateU: Array<Record<string, THREE.IUniform>> }).gateU;
  let last: Story | null = null, was: number[] = [], pos = 0, loops = 0, clean = 0, passed = 0;
  const tr: Track = [['build', 16], ['drop', 9], ['peak', 200]], step = DT * 140 / 60;
  for (let n = 0; n < 150 / step; n++) {
    // the music's place: from beat 60 on the last 3 beats six times over
    if (pos >= 63 && loops < 6) { pos -= 3; loops++; clean = 0; }
    const st = storyAt(tr, pos, last);
    if (last && last.chapter !== st.chapter) clean = 0;
    s.update(frameOf(st, pos, n ? DT : 0, 140, pos - n * step));
    last = st;
    const now = inside(s).gates.map((g) => g.position.z);
    if (was.length && st.chapter === 'peak') now.forEach((z, i) => {
      const d = z - was[i];
      if (d < -80 || (lit[i].uAmt.value as number) < 0.02) return;   // (behind us: it begins again far ahead; or not seen yet)
      assert.ok(d > -1e-6 && d < 24 * step, 'beat ' + pos.toFixed(2) + ': gate ' + i + ' goes ' + (d / step).toFixed(1) + ' units a beat');
      if (i % 2 === 0 && was[i] < 0 && z >= 0 && clean > 8) { assert.ok(Math.abs(pos - 4 * Math.round(pos / 4)) < 0.2, 'beat ' + pos.toFixed(2) + ': off the bar line ' + clean.toFixed(1) + ' beats later'); passed++; }
    });
    was = now;
    pos += step; clean += step;
  }
  assert.ok(loops === 6 && passed > 20, 'it was played: ' + loops + ', ' + passed);
});

test('Letters: a cue back before the first drop, or a drop that was none: the hall stands again, and nothing of it jumps', () => {
  const s = new Letters();
  s.enter();
  let last: Story | null = null, b = 0, up = -1;
  const tr: Track = [['groove', 8], ['drop', 9], ['groove', 24], ['peak', 8], ['breakdown', 24]];
  for (let n = 0; n < 73 / (140 / 60) * FPS; n++) {
    b = n * DT * 140 / 60;
    const st = storyAt(tr, b, last);
    if (st.chapter !== 'drop') st.drops = 0;
    s.update(frameOf(st, b, n ? DT : 0, 140, 0));
    last = st;
    if (up >= 0) assert.ok(Math.abs(inside(s).up - up) < 0.05 || inside(s).hallD === 0, 'beat ' + b.toFixed(1) + ': ' + up + ' to ' + inside(s).up);
    up = inside(s).up;
    if (st.chapter === 'groove' && st.beatsIn > 16 && b > 20) assert.ok(up === 1 && inside(s).hallD === 0, 'it stands at beat ' + b.toFixed(1));
  }
  assert.equal(up, 1, 'and after the peak that was no drop of ours');
});

test('Letters: a long chapter goes somewhere: its beginning, its middle and its end are not one picture', () => {
  type U1 = Record<string, THREE.IUniform>;
  const look = (chapter: Chapter, drops: number, ps: number[], len = 220): Array<Record<string, number>> => {
    const s = new Letters();
    s.resize(1920, 1080);
    s.enter();
    const out: Array<Record<string, number>> = [];
    let last: Story | null = null, k = 0;
    for (let b = 0; k < ps.length; b += 0.1) {
      const st = storyAt([[chapter, len]], b, last);
      st.drops = drops;
      s.update(frameOf(st, b, 0.1 * 60 / 140, 140, 0));
      last = st;
      const o = s as unknown as { lightU: U1; barU: U1; mistU: U1[] };
      if (b >= ps[k] * len) { out.push({ far: s.camera.position.z - (o.lightU.uDoorZ.value as number), door: o.lightU.uDoor.value as number, filled: o.barU.uFilled.value as number, glow: o.barU.uGlow.value as number, heat: o.barU.uHeat.value as number, mist: o.mistU[2].uTop.value as number, z: s.camera.position.z }); k++; }
    }
    return out;
  };
  const three = [0.06, 0.5, 0.97];
  const g = look('groove', 0, three);
  assert.ok(g[0].far - g[2].far > 18 && g[1].far < g[0].far - 6, 'the groove comes nearer to the A: ' + g.map((x) => x.far.toFixed(0)));
  for (const drops of [0, 1]) {
    const b = look('breakdown', drops, three);
    assert.ok(b[0].filled < 0.2 && b[1].filled > 0.4 && b[2].filled > 0.9, 'the breakdown\'s windows light up: ' + b.map((x) => x.filled.toFixed(2)));
    assert.ok(b[2].door > 1.6 * b[0].door && b[2].mist > 1.8 * b[0].mist, 'its A grows bright, its mist rises');
    const zs = look('breakdown', drops, [0.02, 0.1, 0.2, 0.3, 0.4, 0.5]).map((x) => x.z);
    assert.ok(Math.max(...zs) - Math.min(...zs) > 45, 'its camera floats in among the bars: ' + zs.map((z) => z.toFixed(0)));
  }
  const p = look('peak', 1, three);
  assert.ok(p[0].far - p[2].far > 75, 'the peak goes to the next A: ' + p.map((x) => x.far.toFixed(0)));
  const o = look('outro', 1, three);
  assert.ok(o[2].far - o[0].far > 60 && o[0].glow > 1.5 * o[2].glow && o[2].heat > 0.9 && o[0].heat < 0.6, 'the outro leaves it and cools: ' + JSON.stringify(o));
});

test('Letters: every drop flies through the A of light: the hall\'s, and the one outside; gates stand in the peak, slabs in the drop', () => {
  const s = new Letters();
  s.resize(1920, 1080);
  s.enter();
  let last: Story | null = null;
  const tr: Track = [['build', 16], ['drop', 16], ['peak', 96], ['build', 16], ['drop', 16], ['peak', 32]];
  const o = s as unknown as { lightU: Record<string, THREE.IUniform>; gateU: Array<Record<string, THREE.IUniform>> };
  const through: number[] = [];
  let was = -999, wave = 0, gate = 1, gap = 0;
  for (let n = 0; n < 190 / (140 / 60) * FPS; n++) {
    const b = n * DT * 140 / 60, st = storyAt(tr, b, last);
    s.update(frameOf(st, b, n ? DT : 0, 140, 0));
    last = st;
    const z = o.lightU.uDoorZ.value as number;
    if (was < s.camera.position.z && z >= s.camera.position.z) through.push(b);
    was = z;
    if (st.chapter === 'drop' && st.beatsIn > 0.2 && st.beatsIn < 0.5) wave = Math.max(wave, ...(inside(s).slabU.uWave.value as THREE.Vector4[]).map((w) => w.y));
    if (st.chapter === 'peak' && st.beatsIn > 8) gate = Math.min(gate, Math.max(...o.gateU.map((u) => u.uAmt.value as number)));
    if (st.chapter === 'build' && st.p > 0.93 && st.toDrop! > 0.3) gap = Math.max(gap, (inside(s).ghostU.uMissing.value as number[])[4]);
  }
  assert.equal(through.length, 2, 'through it at beats ' + through.map((b) => b.toFixed(1)));
  assert.ok(through[0] > 26 && through[0] < 36 && through[1] > 154 && through[1] < 164, 'about as the drop ends: ' + through.map((b) => b.toFixed(1)));
  assert.ok(wave > 1.5, 'the floor heaves: ' + wave);
  assert.ok(gate > 0.4, 'the gates are lit: ' + gate);
  assert.ok(gap > 0.5, 'the X\'s empty place shines: ' + gap);
});

test('Letters: in the peak the A outside only ever comes nearer, however far off the last drop left it, until we are through it', () => {
  for (const before of [4, 20, 60]) {
    const s = new Letters();
    s.enter();
    let last: Story | null = null, was = NaN, back = 0;
    for (let n = 0; n < (before + 80) / (140 / 60) * FPS; n++) {
      const b = n * DT * 140 / 60, st = storyAt([['peak', before], ['drop', 16], ['peak', 96]], b, last);
      s.update(frameOf(st, b, n ? DT : 0, 140, 0));
      last = st;
      const z = (s as unknown as { farZ: number }).farZ;
      if (st.chapter !== 'outro' && b > 1 && z < was - 1e-6 && z > -199) back++;
      was = z;
    }
    assert.equal(back, 0, 'a drop after ' + before + ' beats: it drew back in ' + back + ' frames');
  }
});

test('Letters: it declares a story with a bang of its own', () => {
  assert.deepEqual(new Letters().story, { drop: 'own' });
});

/** What began on this frame: the bars' hits, and the scene's new rings on the water, sparks and waves of the floor. */
function begun(s: Letters, was: Map<string, number>): string[] {
  const o = s as unknown as { rips: Array<{ at: number }>; waves: Array<{ at: number }>; bars: Bars };
  const out = o.bars.hits.map((h) => h.what);
  const look = (name: string, at: number): void => { if (was.has(name) && was.get(name) !== at) out.push(name.replace(/\d+$/, '') as never); was.set(name, at); };
  o.rips.forEach((r, i) => look('ring' + i, r.at));
  o.waves.forEach((w, i) => look('wave' + i, w.at));
  (inside(s).sparkU.uBT.value as number[]).forEach((x, i) => look('sparks' + i, x));
  return out;
}

test('Letters: whatever happens on a beat happens on the music\'s, in every chapter, wherever between two beats the scene was first seen', () => {
  const step = DT * 140 / 60, bad: string[] = [], seen = new Map<string, number>();
  for (const mic of [true, false]) for (const off of [0, 0.2, 0.37, 0.5, 0.63, 0.81]) {
    const s = new Letters(), was = new Map<string, number>();
    s.enter();
    let last: Story | null = null;
    // the story's count begins with the scene, `off` into a beat; a drop comes on the beat, as the detector has it
    const tr: Track = [['intro', 16], ['groove', 16 - off], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 32], ['outro', 16]];
    for (let n = 0; n * step < 127; n++) {
      const b = n * step, st = storyAt(tr, b, last, mic), clock = b + off;
      s.update(frameOf(st, b, n ? DT : 0, 140, 0, {}, clock));
      last = st;
      const ph = clock - Math.floor(clock);
      for (const what of begun(s, was)) {
        seen.set(st.chapter + ' ' + what, (seen.get(st.chapter + ' ' + what) || 0) + 1);
        // (the short intro has two bars a beat: one of them half way to the next)
        if (ph > step + 1e-6 && !(st.chapter === 'intro' && ph >= 0.5 - 1e-6 && ph <= 0.5 + step + 1e-6)) bad.push('first seen at ' + off + (mic ? ' (microphone)' : '') + ': ' + st.chapter + ', ' + what + ' at ' + ph.toFixed(2) + ' of a beat');
      }
    }
  }
  for (const what of ['intro lift', 'intro home', 'intro ring', 'intro sparks', 'groove land', 'breakdown ring', 'build lock', 'build wave', 'drop drop', 'peak lock', 'peak wave', 'outro ring']) assert.ok(seen.get(what), 'there was a ' + what);
  assert.deepEqual([...new Set(bad)].slice(0, 12), [], bad.length + ' off the beat');
});

test('Letters: opened in the middle of a beat, from the microphone, by the page\'s own story clock: the intro\'s bars leave and land on the kick, or half way to the next one', () => {
  for (const off of [0.25, 0.5, 0.7]) {
    const s = new Letters(), clock = new StoryClock();
    s.enter();
    let lifts = 0, homes = 0;
    for (let n = 0; n < 17 / (140 / 60) * FPS; n++) {
      const b = n * DT * 140 / 60, f = frameOf(storyAt([['intro', 16], ['groove', 32]], b, null, true), b, n ? DT : 0, 140, 0, {}, 32 + off + b);
      f.story = clock.update(f.audio);
      s.update(f);
      const ph = f.audio.beatPhase % 0.5;
      for (const h of (s as unknown as { bars: Bars }).bars.hits) {
        if (h.what !== 'lift' && h.what !== 'home') continue;
        if (h.what === 'lift') lifts++; else homes++;
        assert.ok(ph <= DT * 140 / 60 + 1e-6, 'opened at ' + off + ': a ' + h.what + ' at ' + f.audio.beatPhase.toFixed(2) + ' of a beat');
      }
    }
    assert.equal(lifts, 14); assert.equal(homes, 14);
  }
});

/**
 * The bars of an intro, and what went wrong with them on the way: which were up and came down, how many got up or landed
 * twice, and how far from its place a bar was drawn on the frame its landing was played.
 */
class Watched {
  bars = new Bars(SHAPES);
  down = new Set<number>();
  short = 0;
  private flags = this.bars as unknown as { rose: boolean[]; home: boolean[] };
  private was = SHAPES.map(() => ({ rose: false, home: false, high: 0, stood: false }));   // (high: how far from where it lay it has been, up to 1)
  private lifts = 0;
  private lands = 0;
  step(s: Story, m: Music, db: number): void {
    const bars = this.bars;
    bars.step(s, m, db, 0);
    this.lifts += bars.hits.filter((h) => h.what === 'lift').length;
    this.lands += bars.hits.filter((h) => h.what === 'home').length;
    SHAPES.forEach((p, i) => {
      const w = this.was[i], rose = this.flags.rose[i], home = this.flags.home[i], far = bars.shown[i].p.distanceTo(p.lie.p), off = bars.shown[i].p.distanceTo(p.home);
      if (home && !w.home && bars.hits.some((h) => h.what === 'home' && h.x === p.home.x && h.letter === p.letter)) this.short = Math.max(this.short, off);
      if (far < w.high - 0.1 || (w.stood && off > 0.1) || (w.rose && !rose) || (w.home && !home)) this.down.add(i);
      this.was[i] = { rose, home, high: Math.min(1, Math.max(w.high, far)), stood: w.stood || off < 0.06 };
    });
  }
  get up(): number { return this.was.filter((w) => w.rose).length; }
  get homes(): number { return this.was.filter((w) => w.home).length; }
  get twice(): number { return Math.max(0, this.lifts - 14) + Math.max(0, this.lands - 14); }
}

/**
 * The ear opens the scene `off` into a beat; `at` beats later a deck leads (or its track's map is there at last), the
 * track's intro of `len` beats `ago` beats older than the scene, its beats `skew` away from the ear's: the page's beat
 * slides on to them, and its count starts from the track's chapter (decks.ts, follow and byTrack) unless `ears` is set.
 * Runs to the intro's end; `up`: how many had got up when the deck took over.
 */
function takeover(len: number, ago: number, at: number, off: number, skew: number, ears = false): { homes: number; up: number; down: number[]; twice: number; short: number } {
  const db = 1 / 26, clock = new StoryClock(), w = new Watched();
  let slip = skew, up = 0;
  for (let n = 0; ; n++) {
    const deck = 32 + off + n * db + skew, told = n * db >= at;   // where the deck is, in beats; its intro began at 32 - ago
    if (told) slip -= Math.sign(slip) * Math.min(Math.abs(slip), 0.8 * db);
    const beat = deck - slip, into = deck - 32 + ago, index = Math.floor(beat) - (told && !ears ? 32 - ago : 0), phase = beat - Math.floor(beat);
    const st = clock.update({ time: n * db * 60 / 140, beatPos: beat, hasSignal: true, breakdown: false, onBar: false, onPhrase: false, onDrop: false } as AudioFrame,
      !told ? null : { chapter: into < len ? 'intro' : 'groove', p: Math.min(1, into / len), beatsIn: into < len ? into : into - len, beatsLeft: into < len ? len - into : 64, toDrop: null, drops: 0, vocal: 0 });
    if (st.chapter !== 'intro') break;
    w.step(st, { pos: index + phase, index, phase, amp: 1, bass: 0.6, mid: 0.5, high: 0.4, t: n * db * 60 / 140 }, n ? db : 0);
    if (!told) up = w.up;
  }
  return { homes: w.homes, up, down: [...w.down], twice: w.twice, short: w.short };
}

test('Letters: the decks take over inside the intro, their beats not yet the ear\'s: every bar still comes home before the intro ends', () => {
  const bad: string[] = [];
  for (const len of [12, 16, 17, 24, 32]) for (const ago of [-1, 0, 1, 4]) for (const at of [2.3, 5.6]) for (let off = 0; off < 0.99; off += 0.05) for (const skew of [-0.45, -0.2, 0, 0.1, 0.3, 0.45]) {
    const { homes } = takeover(len, ago, at, off, skew, true);
    if (homes !== 14) bad.push('an intro of ' + len + ', opened at ' + off.toFixed(2) + ', a deck ' + skew + ' off after ' + at + ' beats (' + ago + ' older): ' + homes + ' are home');
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' takeovers');
});

test('Letters: a track\'s map that arrives late, its intro longer than the ear\'s: the bars that have got up stay up', () => {
  assert.ok(SHAPES.every((p) => p.home.distanceTo(p.lie.p) > 1), 'each lies well away from its place in the word');
  // a track's intro of 64 beats, its map there 15 beats after the scene came in; one of 32, its map there after 12
  const runs = [takeover(64, 0, 15, 0, 0), takeover(32, 0, 12, 0, 0)].map(({ homes, up, down, twice }) => ({ homes, up, down, twice }));
  assert.deepEqual(runs, [{ homes: 14, up: 14, down: [], twice: 0 }, { homes: 14, up: 10, down: [], twice: 0 }]);
});

test('Letters: a bar in the air as a track\'s map arrives flies on as it was: its landing is played as it comes home, not before', () => {
  const bad: string[] = [];
  for (const ears of [false, true]) for (const len of [16, 24, 32, 64]) for (let at = 7.2; at < 15.8; at += 0.4) {
    const { short } = takeover(len, 0, at, 0, 0, ears);
    if (short > 0.1) bad.push('an intro of ' + len + ', its map there after ' + at.toFixed(1) + ' beats: ' + short.toFixed(2) + ' from its place');
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' late maps');
});

test('Letters: whenever in the ear\'s intro the decks take over, and however long theirs is: no bar comes down again, none gets up or lands twice', () => {
  const bad: string[] = [];
  for (const ears of [false, true]) for (const len of [16, 24, 32, 64]) for (const ago of [-1, 0, 4, 8]) for (let at = 6.5; at < 15.8; at += 1.3) for (const off of [0, 0.3, 0.7]) for (const skew of [-0.45, 0, 0.3]) {
    if (at + ago > len - 2) continue;
    const r = takeover(len, ago, at, off, skew, ears);
    if (r.down.length || r.twice || r.homes !== 14) bad.push('an intro of ' + len + ', opened at ' + off + ', its map there after ' + at.toFixed(1) + ' beats (' + ago + ' older, ' + skew + ' off): down ' + r.down + ', twice ' + r.twice + ', home ' + r.homes);
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' late maps');
});

test('Letters: a deck\'s intro whose end slides a little nearer, so that it is a beat shorter to plan with: no bar comes down again', () => {
  // (24 beats fly for three, the 23 left for two, and with twice the gap between them: many a bar\'s turn is later)
  const bad: string[] = [], db = 1 / 26;
  for (const len of [24, 32, 48]) for (let at = 7; at < len - 2; at += 0.13) {
    const w = new Watched();
    let last: Story | null = null;
    for (let n = 0; n * db < len - 0.6; n++) {
      const b = n * db, st = storyAt([['intro', len], ['groove', 32]], b, last);
      if (b >= at) st.beatsLeft! -= 0.45;
      w.step(st, music(32 + b), n ? db : 0);
      last = st;
    }
    if (w.down.size || w.twice) bad.push('an intro of ' + len + ', its end nearer from beat ' + at.toFixed(2) + ' on: down ' + [...w.down] + ', twice ' + w.twice);
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' slides');
});

test('Letters: a DJ loops inside the intro: what has got up stays up through every round, and the rest get up as the track goes on', () => {
  const bad: string[] = [], db = 1 / 26;
  for (const loop of [0.5, 1, 4, 8]) for (let end = 10; end < 40; end += 1.7) {
    const w = new Watched();
    let last: Story | null = null, back = 0;
    for (let b = 0, n = 0; b < 47.9; b += db, n++) {
      if (b >= end && back < 6) { b -= loop; back++; }          // (the deck's own count goes back with it)
      last = storyAt([['intro', 48], ['groove', 32]], b, last);
      w.step(last, music(b), n ? db : 0);
    }
    if (w.down.size || w.twice || w.homes !== 14) bad.push('a loop of ' + loop + ' beats at beat ' + end.toFixed(1) + ': down ' + [...w.down] + ', twice ' + w.twice + ', home ' + w.homes);
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' loops');
});

test('Letters: a track cued back to its start from the groove: the bars lie down and get up again, every one', () => {
  const bars = new Bars(SHAPES);
  let last: Story | null = null, lifts = 0, lands = 0;
  for (let b = 0; b < 48; b += 1 / 26) {
    const s = storyAt([['intro', 16], ['groove', 16], ['intro', 16]], b, last);
    bars.step(s, music(b), last ? 1 / 26 : 0, 0);
    last = s;
    if (b < 32) continue;
    lifts += bars.hits.filter((h) => h.what === 'lift').length;
    lands += bars.hits.filter((h) => h.what === 'home').length;
    if (s.beatsIn > 4.5 && s.beatsIn < 6.5) SHAPES.forEach((p, i) => assert.ok(bars.shown[i].p.distanceTo(p.lie.p) < 0.1, 'bar ' + i + ' lies on the floor at beat ' + s.beatsIn.toFixed(1)));
  }
  assert.deepEqual([lifts, lands], [14, 14]);
});

test('Letters: an intro of any length from nine beats on, first seen anywhere in a beat: every bar is home before it ends', () => {
  // (the page's own end on a beat; one that ends between two is the hardest case for the plan)
  const bad: string[] = [];
  for (let len = 9; len < 34; len += 0.3) for (let off = 0; off < 0.99; off += 0.1) {
    const bars = new Bars(SHAPES);
    let last: Story | null = null;
    for (let b = 0; b < len; b += 1 / 26) { last = storyAt([['intro', len], ['groove', 32]], b, last); bars.step(last, music(32 + off + b), b ? 1 / 26 : 0, 0); }
    const homes = (bars as unknown as { home: boolean[] }).home.filter(Boolean).length;
    if (homes !== 14) bad.push('of ' + len.toFixed(1) + ' beats, seen at ' + off.toFixed(1) + ': ' + homes + ' are home');
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' intros');
});

test('Letters: what falls where is the music\'s too: of a scene opened a hair before a beat and one opened a hair after it the same rings are on the water', () => {
  // every ring that begins, by the beat of the music's count it falls on: where
  const rings = (from: number): Map<number, Array<[number, number]>> => {
    const s = new Letters(), out = new Map<number, Array<[number, number]>>(), was: number[] = [];
    s.enter();
    let last: Story | null = null;
    for (let n = 0; n < 1600; n++) {
      const b = from + n * DT * 140 / 60, st = storyAt([['intro', 16], ['breakdown', 16], ['outro', 32]], b, last), i = Math.floor(b);
      s.update(frameOf(st, b, n ? DT : 0, 140, from));
      last = st;
      (s as unknown as { rips: Array<{ x: number; z: number; at: number }> }).rips.forEach((r, k) => {
        if (n && r.at !== was[k]) { if (!out.has(i)) out.set(i, []); out.get(i)!.push([r.x, r.z]); }
        was[k] = r.at;
      });
    }
    return out;
  };
  const a = rings(1 - 0.01), b = rings(1 + 0.01), bad: string[] = [], seen = { shiver: 0, drip: 0, outro: 0 };
  for (let i = 2; i < 60; i++) {
    const p = (a.get(i) || []).sort((x, y) => x[0] - y[0]), q = (b.get(i) || []).sort((x, y) => x[0] - y[0]);
    if (i < 7) seen.shiver += p.length; else if (i >= 16 && i < 32) seen.drip += p.length; else if (i >= 32) seen.outro += p.length;
    // (the camera floats a hair further on in one of them, and the drops fall before it)
    if (p.length !== q.length || p.some((x, k) => Math.hypot(x[0] - q[k][0], x[1] - q[k][1]) > 0.2)) bad.push('beat ' + i + ': ' + JSON.stringify(p) + ' and ' + JSON.stringify(q));
  }
  assert.deepEqual(bad.slice(0, 6), [], bad.length + ' beats');
  assert.ok(seen.shiver >= 8 && seen.drip === 8 && seen.outro > 25, 'under the bars of the intro, in the breakdown, in the outro: ' + JSON.stringify(seen));
});

test('Letters: in a breakdown a drop falls into the water on every second beat, at any frame rate', () => {
  for (const fps of [30, 60, 120]) for (const bpm of [128, 174]) {
    const s = new Letters(), was = new Map<string, number>();
    s.enter();
    let last: Story | null = null, rings = 0;
    for (let n = 0; n * bpm / 60 / fps < 32.5; n++) {
      const b = n * bpm / 60 / fps, st = storyAt([['breakdown', 64]], b, last);
      s.update(frameOf(st, b, n ? 1 / fps : 0, bpm, 0));
      last = st;
      rings += begun(s, was).filter((w) => (w as string) === 'ring').length;
    }
    assert.equal(rings, 16, fps + ' frames a second at ' + bpm + ' BPM');
  }
});

test('Letters: a live drop starts the count of the beats anew, wherever it comes: the peak dances from its own one', () => {
  // audio.ts puts beatIndex on the drop's downbeat; beatPos runs on. Here the drop is beat 37 of the sound's count
  const s = new Letters();
  s.enter();
  let last: Story | null = null;
  for (let n = 0; n < 60 / (140 / 60) * FPS; n++) {
    const b = n * DT * 140 / 60, st = storyAt([['build', 5], ['drop', 16], ['peak', 80]], b, last, true);
    const count = b < 5 ? 32 + b : b - 5;
    s.update(frameOf(st, b, n ? DT : 0, 140, 0, {}, count));
    last = st;
    const q = ((count % 16) + 16) % 16;
    if (st.chapter === 'peak' && st.beatsIn > 4 && q < 0.02) {
      SHAPES.forEach((p, i) => assert.ok(inside(s).at[i].p.distanceTo(p.home) < 0.2, 'beat ' + count.toFixed(1) + ': bar ' + i + ' is home on the one'));
    }
  }
});

test('Letters: on the way from one chapter to another the camera stays between where it was and where it goes', () => {
  const bad: string[] = [];
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    const s = new Letters();
    s.resize(1920, 1080);
    s.enter();
    let last: Story | null = null, held: number[] | null = null;
    const o = s as unknown as { shown: Record<string, number>; aimShot: Record<string, number> };
    const lo: Record<string, number> = {}, hi: Record<string, number> = {};
    for (let n = 0; n < 16 / (140 / 60) * FPS; n++) {
      const b = n * DT * 140 / 60, st = storyAt([[from, 7.5], [to, to === 'drop' ? 16 : 40]], b, last);
      s.update(frameOf(st, b, n ? DT : 0, 140, 0));
      last = st;
      if (b < 7.4) continue;
      for (const k of Object.keys(o.shown)) {
        if (!held) { lo[k] = hi[k] = o.shown[k]; }
        lo[k] = Math.min(lo[k], o.aimShot[k]); hi[k] = Math.max(hi[k], o.aimShot[k]);
        if (o.shown[k] < lo[k] - 1e-6 || o.shown[k] > hi[k] + 1e-6) bad.push(from + ' to ' + to + ', beat ' + b.toFixed(2) + ': ' + k + ' ' + o.shown[k] + ' leaves ' + lo[k] + ' to ' + hi[k]);
      }
      held = held || [1];
    }
  }
  assert.deepEqual(bad.slice(0, 6), []);
});

/** Every level of the picture that a change could switch: light, camera, sizes. */
function levels(s: Letters): Record<string, number> {
  const out: Record<string, number> = { bloom: s.bloom, split: s.split, fov: s.camera.fov / 40, camY: s.camera.position.y / 10 };
  const o = s as unknown as Record<string, Record<string, THREE.IUniform>>;
  for (const [u, keys] of [['lightU', ['uOpen', 'uKey', 'uStrip', 'uDoor', 'uSkyL', 'uHallUp']], ['barU', ['uGlow', 'uWin', 'uHeat', 'uGridL', 'uChill']], ['ghostU', ['uAmt', 'uRipple']],
    ['chipU', ['uRingK', 'uBlastK', 'uStretch', 'uAmt']], ['hallU', ['uWord', 'uChase']], ['floorU', ['uCalm', 'uRing', 'uShock']], ['dustU', ['uAmt']], ['trailU', ['uAmt']], ['burstU', ['uAmt']],
    ['flareU', ['uAmt']], ['doorU', ['uAmt']], ['skyU', ['uStars']], ['sparkU', ['uAmt']]] as Array<[string, string[]]>) {
    for (const k of keys) { const v = o[u][k].value as number | THREE.Vector2; out[u + '.' + k] = typeof v === 'number' ? v : v.y; }
  }
  out['chipU.uStretch'] /= 5;             // (it runs from 0 to 5)
  for (const k of ['gateU', 'beamU', 'mistU']) (s as unknown as Record<string, Array<Record<string, THREE.IUniform>>>)[k].forEach((u, i) => { out[k + i] = u.uAmt.value as number; });
  return out;
}

test('Letters: no level of the picture switches in one frame when a chapter changes between two beats, or its own move begins or ends (only a drop may)', () => {
  const bad = new Set<string>();
  const watch = (name: string, at: (b: number) => { st: Story; mv: Move }, beats: number, edges: number[]): void => {
    const s = new Letters();
    s.resize(1920, 1080);
    s.enter();
    let was: Record<string, number> | null = null;
    for (let n = 0; n < beats / (140 / 60) * FPS; n++) {
      const b = 0.02 + n * DT * 140 / 60, { st, mv } = at(b);
      s.update(frameOf(st, b, n ? DT : 0, 140, 0, mv));
      const now = levels(s);
      // the frames about the change itself, which is half way between two beats: a beat's own hits are none of this
      if (was && edges.some((e) => Math.abs(b - e) < 0.2)) for (const k of Object.keys(now)) if (Math.abs(now[k] - was[k]) > 0.1) bad.add(name + ': ' + k + ' went from ' + was[k].toFixed(2) + ' to ' + now[k].toFixed(2) + ' at beat ' + b.toFixed(2));
      was = now;
    }
  };
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (to === 'drop') continue;
    let last: Story | null = null;
    watch(from + ' to ' + to, (b) => { last = storyAt([[from, 6.5], [to, 40]], b, last); return { st: last, mv: {} }; }, 7, [6.5]);
  }
  for (const chapter of CHAPTERS) {
    let last: Story | null = null;
    // the leaving show's move, and the page's hand-over before an own entrance: four beats with arrive at 0
    watch(chapter + ', its exit', (b) => { last = storyAt([[chapter, 40]], b, last); return { st: last, mv: b < 2.5 ? {} : OWN_EXIT((x) => clamp((x - 2.5) / 8))(b) }; }, 11, [2.5, 10.5]);
    last = null;
    watch(chapter + ', its entrance', (b) => { last = storyAt([[chapter, 40]], b, last); return { st: last, mv: b < 7.5 ? OWN_IN('phrase', 3, (x) => clamp((x - 4.5) / 3))(b) : {} }; }, 7.4, [4.5]);   // (its end is a landing: a hit)
  }
  assert.deepEqual([...bad].slice(0, 14), [], bad.size + ' switches');
});

// ---- 3. Its own exit and entrance, from any chapter ----

type MoveAt = (beat: number) => Move;
const clamp = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const OWN_EXIT = (x: (b: number) => number): MoveAt => (b) => ({ own: true, moment: 'phrase', moveBeats: 8, exit: x(b), arrive: 1 });
const OWN_IN = (moment: Moment, beats: number, x: (b: number) => number): MoveAt => (b) => ({ own: true, moment, moveBeats: beats, exit: 0, arrive: x(b) });
/** From 0 towards 1 over its beats from `from`, up to `peak`, then back to 0 in `back` beats. */
function excursion(from: number, beats: number, peak: number, back: number): (beat: number) => number {
  return (b) => (b < from ? 0 : b < from + peak * beats ? (b - from) / beats : clamp(peak * (1 - (b - from - peak * beats) / back)));
}

/** Two scenes on one clock, each with its own moves: the first frame from `compareFrom` on that they differ in. */
function twins(chapter: Chapter, secs: number, a: MoveAt, b: MoveAt, compareFrom: number, bpm = 140): string | null {
  const sa = new Letters(), sb = new Letters();
  sa.enter(); sb.enter();
  let last: Story | null = null;
  for (let i = 0; i < Math.round(secs * FPS); i++) {
    const beat = i * DT * bpm / 60;
    const st = storyAt([[chapter, chapter === 'drop' ? 16 : 48], ['outro', 32]], beat + 3, last);
    if (!last) st.entered = true;
    sa.update(frameOf(st, beat, i ? DT : 0, bpm, 0, a(beat)));
    sb.update(frameOf(st, beat, i ? DT : 0, bpm, 0, b(beat)));
    last = st;
    if (beat >= compareFrom + 1.01 * DT * bpm / 60 && i % 5 === 0) { const d = firstDiff(sa, sb, 1e-9); if (d) return 'beat ' + beat.toFixed(2) + ': ' + d; }
  }
  return null;
}

for (const chapter of CHAPTERS) {
  test('Letters, ' + chapter + ': at rest it is its usual picture, and a move called off leaves it as if it had never moved', () => {
    const rows: Array<[string, MoveAt]> = [
      ['own exit at exit 0', () => ({ own: true, moment: 'phrase', moveBeats: 8, exit: 0, arrive: 1 })],
      ['own entrance at arrive 1', () => ({ own: true, moment: 'phrase', moveBeats: 3, exit: 0, arrive: 1 })],
      ['an exit it is not own for', (b) => ({ own: false, moment: 'phrase', moveBeats: 4, exit: clamp(b / 4), arrive: 1 })],
    ];
    const bad: string[] = [];
    for (const [name, mv] of rows) { const d = twins(chapter, 1.6, mv, () => ({}), 0); if (d) bad.push(name + ': ' + d); }
    const back = excursion(1, 8, 0.4, 2.5);
    const d = twins(chapter, 4, OWN_EXIT(back), () => ({}), 1 + 3.2 + 2.5);
    if (d) bad.push('exit to 0.4 and back: ' + d);
    assert.deepEqual(bad, []);
  });
}

test('Letters: every level of the own move is monotone in it, exact at its ends, and lands a group a beat', () => {
  const m = new OwnMove();
  const f = (mv: Move, chapter: Chapter = 'groove'): Frame => frameOf(storyAt([[chapter, 32]], 1, null), 1, DT, 140, 0, mv);
  const levels = (): Record<string, number> => ({ beams: m.beams, gates: m.gates, floor: m.floor, sky: m.sky, chrome: m.chrome, home: m.home });
  let was: Record<string, number> | null = null, drift = -1;
  for (let i = 0; i <= 200; i++) {
    m.read(f({ own: true, moment: 'phrase', moveBeats: 8, exit: i / 200 }));
    const now = levels();
    for (const k of Object.keys(now)) { assert.ok(now[k] >= -1e-9 && now[k] <= 1 + 1e-9, k); if (was) assert.ok(now[k] <= was[k] + 1e-9, 'the exit: ' + k + ' at ' + i); }
    assert.ok(m.drift >= drift); drift = m.drift; was = now;
  }
  assert.ok(m.drift === 1 && m.beams === 0 && m.chrome === 0 && m.home === 0 && m.ghost > 0.3, 'gone, and its hologram glows on');
  for (const moment of ['phrase', 'drop'] as Moment[]) {
    was = null;
    const beats = moment === 'drop' ? 1 : 3, landed: number[] = [];
    for (let i = 0; i <= 300; i++) {
      m.read(f({ own: true, moment, moveBeats: beats, exit: 0, arrive: i / 300 }));
      const now = levels();
      if (was) for (const k of Object.keys(now)) assert.ok(now[k] >= was[k] - 1e-9, moment + ': ' + k + ' at ' + i);
      m.land.forEach((u, g) => { if (u >= 1 && landed[g] === undefined) landed[g] = i / 300 * beats; });
      was = now;
    }
    assert.deepEqual(landed.map((x) => Math.round(x * 10) / 10), moment === 'drop' ? [1, 1, 1] : [1, 2, 3], moment);
    for (const k of Object.keys(was!)) assert.ok(Math.abs(was![k] - 1) < 1e-9, moment + ' ends with ' + k + ' at ' + was![k]);
    assert.equal(m.entering, false);
  }
});

test('Letters: a whole exit and a whole entrance in every chapter: finite, off the floor, and into the intro the bars fall on to it', () => {
  const bad: string[] = [];
  for (const chapter of CHAPTERS) for (const way of ['exit', 'in'] as const) for (const bpm of [120, 174]) {
    const s = new Letters();
    s.enter();
    let last: Story | null = null, top = 0;
    const beats = way === 'exit' ? 8 : 3;
    for (let n = 0; n < (beats + 1) / (bpm / 60) * FPS; n++) {
      const b = n * DT * bpm / 60;
      const st = storyAt([[chapter, chapter === 'drop' ? 16 : 32]], b, last);
      s.update(frameOf(st, b, n ? DT : 0, bpm, 0, way === 'exit' ? OWN_EXIT((x) => clamp(x / 8))(b) : OWN_IN('phrase', 3, (x) => clamp(x / 3))(b)));
      last = st;
      if (n === 0) top = Math.min(...inside(s).at.map((o, i) => o.p.y - SHAPES[i].lie.p.y));
      inside(s).at.forEach((o, i) => {
        const y = o.p.y + lowest(SHAPES[i].box, o.q) * o.s;
        if (!(y >= FLOOR_Y - 1e-6)) bad.push(chapter + ' ' + way + ' at ' + b.toFixed(2) + ': bar ' + i + ' reaches ' + y);
      });
    }
    if (way === 'in' && chapter === 'intro') assert.ok(top > 10, 'they fall from high up: ' + top.toFixed(1));
    const v = snap(s);
    if (v.some((x) => !isFinite(x)) && !/locks|held|lastIndex/.test((() => { const p: string[] = []; snap(s, p); return p[v.findIndex((x) => !isFinite(x))]; })())) bad.push(chapter + ' ' + way + ': not finite');
  }
  assert.deepEqual(bad.slice(0, 8), []);
});

test('Letters: what happens to the word is seen only as much as the word is home', () => {
  // the same hit of the drop, with the own exit further and further on: its light goes out with the word
  const light = (exit: number): number[] => {
    const s = new Letters();
    s.enter();
    let last: Story | null = null;
    for (let n = 0; n < 14; n++) {
      const b = 3.9 + n * DT * 140 / 60;
      const st = storyAt([['build', 4], ['drop', 16]], b, last);
      s.update(frameOf(st, b, n ? DT : 0, 140, 3.9, exit > 0 ? { own: true, moment: 'phrase', moveBeats: 8, exit } : {}));
      last = st;
    }
    const i = inside(s);
    return [i.sparkU.uAmt.value, i.flareU.uAmt.value, i.burstU.uAmt.value, (i.floorU.uShock.value as THREE.Vector2).y, Math.max(...(i.slabU.uWave.value as THREE.Vector4[]).map((w) => w.y))] as number[];
  };
  const full = light(0), half = light(0.5), none = light(1);
  full.forEach((x, k) => { assert.ok(x > 0.05, 'light ' + k + ' is there: ' + x); assert.ok(half[k] < x * 0.75, 'light ' + k + ' fades'); assert.ok(none[k] < 1e-9, 'light ' + k + ' is out'); });
});

// ---- 4. Shown again ----

test('Letters: shown again after the page did not show it, it is a fresh one, whatever chapter it was in and comes back to', () => {
  const bad: string[] = [];
  for (const was of CHAPTERS) for (const now of ['intro', 'groove', 'breakdown', 'drop'] as Chapter[]) {
    const s = new Letters(), fresh = new Letters();
    s.enter(); fresh.enter();
    let last: Story | null = null;
    for (let n = 0; n < 100; n++) { const b = n * DT * 140 / 60; const st = storyAt([[was, 32]], b, last); s.update(frameOf(st, b, n ? DT : 0, 140, 0)); last = st; }
    const back = 20;                       // its slot's clock ran on meanwhile
    last = null;
    for (let n = 0; n < 30; n++) {
      const b = back + n * DT * 140 / 60, st = storyAt([[now, 32]], b - back + 2, last);
      s.update(frameOf(st, b, DT, 140, 0));
      fresh.update(frameOf(st, b, DT, 140, 0));
      last = st;
      if (n > 2 && n % 9 !== 0) continue;
      // the sparks of the last visit are dead, not forgotten: their places do not matter; nor do slots that hold nothing
      const d = firstDiff(s, fresh, 1e-9, /uBX|\.rips\.\d+\.(x|z)|uRip|\.waves\.\d+\.(speed|w)|uWave|\.off\.|\.from\.|\.locks\.|\.held\.|\.home\.|\.matrix|modelViewMatrix|normalMatrix|\.rose\./);
      if (d) { bad.push(was + ' to ' + now + ', frame ' + n + ': ' + d); break; }
    }
  }
  assert.deepEqual(bad, []);
});

// ---- 5. The wraps ----

function fract(x: number): number { return x - Math.floor(x); }
function lh(x: number, y: number): number {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoiseT(x: number, y: number, per: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const m = (v: number): number => ((v % per) + per) % per;
  const y0 = m(iy), y1 = m(iy + 1);
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  return mix(mix(lh(ix, y0), lh(ix + 1, y0), ux), mix(lh(ix, y1), lh(ix + 1, y1), ux), uy);
}

test('Letters: every pattern the wrapped way feeds repeats across the wrap', () => {
  for (const [what, period] of [['the floor', FLOOR_WRAP], ['the dust', 64], ['the trails', 96], ['the slabs', 2]] as Array<[string, number]>) {
    assert.equal(DIST_WRAP % period, 0, what);
  }
  for (const cell of FLOOR_GRID) assert.equal(FLOOR_WRAP % cell, 0, 'a grid of ' + cell);
  for (const n of FLOOR_NOISE) {
    const per = FLOOR_WRAP * n.scale;
    assert.equal(per, Math.round(per), n.name + ': a whole number of cells');
    for (let k = 0; k < 40; k++) {
      let s = n.scale, p = per;
      for (let o = 0; o < n.octaves; o++) {
        const x = k * 1.37, z = k * 0.913;
        assert.ok(Math.abs(vnoiseT(x * s, z * s, p) - vnoiseT(x * s, (z + FLOOR_WRAP) * s, p)) < 1e-9, n.name + ', octave ' + o);
        s *= 2; p *= 2;
      }
    }
  }
});
