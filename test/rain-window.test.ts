// Rain Window (src/visualizer/scenes/rain-window.ts), without a GPU: what its update() hands to its shaders. Its story in
// its order, and what the camera sees of it, is in rain-window-story.test.ts.
//  - the weather only gets better until the third drop is on its way; then the clouds gather, the window cracks on the
//    beats of the build, and the drop breaks it. A track with fewer drops ends in the beautiful day;
//  - any chapter can follow any other at any moment, and what is on screen glides there (only a drop cuts);
//  - lightning is here and there: a single flash, on a bar line of the music's own count, never two close together;
//  - the finger writes the word in the first breakdown, a stroke with each stab of the synth, and it is whole before the drop;
//  - it hears those stabs in the frame's eased levels; lightning, lamps and the fire in the room answer them;
//  - some drops always land on the glass; the sunlight's pulse is a swell;
//  - its exit works from every chapter and called off leaves nothing behind; brought back unseen it is as a fresh one.
// Every track here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as THREE from 'three';
import { GLSL_COMMON } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story } from '../src/visualizer/story';
import { crackFor, dayFor, FINALE, fracture, gathering, Look, lookFor, penMost, RainWindow, Stabs, strikeFor, strikeOn, STROKES, swellAt, Water } from '../src/visualizer/scenes/rain-window';
import { groundAt, LAKE } from '../src/visualizer/scenes/rain-window/contract';
import { meadow } from '../src/visualizer/scenes/rain-window/land';
import { area, Piece, pieceGeometry } from '../src/visualizer/scenes/rain-window/pieces';
import { Stock } from '../src/visualizer/scenes/rain-window/stock';
import { at, broken, dry, DT, faster, inside, length, ONE_ROUND, Part, Parts, Player, sing, snapshot, Synth, THREE_ROUNDS, told, TWO_ROUNDS, v4, written } from './rain-window-player';

/** One that several tests share, where they look at no drop on the glass. */
const SCENE = dry();

test('Rain Window: through the first two rounds the weather only gets better, and after the second drop it is a beautiful day', function () {
  let last = 0;
  for (let b = 0; b < 32 + 48 + 128 + 32 + 16 + 40 + 64 + 48 + 16 + 56; b += 0.25) {
    const s = at(THREE_ROUNDS, b), day = dayFor(s);
    assert.ok(day >= last - 1e-9, s.chapter + ' at beat ' + b + ': ' + day.toFixed(3) + ' after ' + last.toFixed(3));
    last = day;
  }
  assert.ok(last > 0.99, 'the second peak ends in the beautiful day: ' + last);
  assert.equal(dayFor(at(THREE_ROUNDS, 5)), 0, 'the intro is the storm');
});

test('Rain Window: before the third drop the clouds gather, and it brings the storm back for good', function () {
  const from = length(THREE_ROUNDS.slice(0, 10)), drop = length(THREE_ROUNDS.slice(0, 12));
  let last = 1;
  for (let b = from; b < drop; b += 0.25) { const d = dayFor(at(THREE_ROUNDS, b)); assert.ok(d <= last + 0.002, 'it only darkens, beat ' + (b - from) + ': ' + d.toFixed(4) + ' after ' + last.toFixed(4)); last = Math.min(last, d); }
  assert.ok(last < 0.08, 'the storm is there as the drop comes: ' + last);
  for (let b = drop; b < length(THREE_ROUNDS); b += 1) assert.ok(dayFor(at(THREE_ROUNDS, b)) < 0.05);
});

test('Rain Window: a track with one drop or two ends in the beautiful day, and its window never cracks', function () {
  for (const [name, track] of [['one drop', ONE_ROUND], ['two drops', TWO_ROUNDS]] as Array<[string, Part[]]>) {
    const end = length(track);
    for (let b = 0; b < end; b += 0.5) { const s = at(track, b), l = lookFor(s, {} as Look); assert.equal(l.crack, 0, name + ' beat ' + b); if (s.chapter !== 'intro') assert.equal(l.aloft, 0, name + ' beat ' + b); }   // (the intro comes down out of the clouds)
    assert.ok(dayFor(at(track, end - 0.1)) > 0.99, name);
  }
  // a breakdown after the second drop with no drop behind it (the decks know): nothing gathers
  assert.equal(gathering(told('breakdown', 30, 32, 2, { dropAhead: null })), 0);
  // the microphone cannot know, and there it does
  assert.ok(gathering(told('breakdown', 30, 32, 2, { mic: true })) > 0);
});

test('Rain Window: the first crack comes in the breakdown, the build cracks on, and its last beat brings the window to breaking point', function () {
  assert.equal(crackFor(told('breakdown', 2, 16, 2, { dropAhead: 30 })), 0);
  const first = crackFor(told('breakdown', 15.9, 16, 2, { dropAhead: 16.1 }));
  assert.ok(first > 0.1 && first < 0.2, 'one crack: ' + first);
  for (const len of [2, 8, 16, 64]) for (const mic of [false, true]) {
    let last = first - 1e-6;
    for (let b = 0; b < len; b += 0.05) { const c = crackFor(told('build', b, len, 2, { dropAhead: len - b, mic })); assert.ok(c >= last - 1e-9, len + ' beats: never back, at ' + b.toFixed(2)); last = c; }
    assert.ok(last > 0.97);
    if (!mic) assert.equal(crackFor(told('build', len - 1, len, 2, { dropAhead: 1 })), 1, len + ' beats');
  }
});

test('Rain Window: the pieces are what the cracks cut, each pane breaks by itself, and the first crack crosses the pane', function () {
  const f = fracture(), key = function (a: number[], b: number[]): string { return [a, b].map(function (q) { return q[0].toFixed(5) + ',' + q[1].toFixed(5); }).sort().join('|'); };
  const lines = new Set<string>();
  f.cracks.forEach(function (c) { c.way.forEach(function (q, i) { if (i) lines.add(key(c.way[i - 1], q)); }); });
  // each pane's wood, from the pieces that touch it
  const box = [0, 1, 2, 3, 4, 5].map(function (n) { const all = f.pieces.filter(function (p) { return p.pane === n; }).reduce(function (o: number[][], p) { return o.concat(p.edge); }, []), x = all.map(function (q) { return q[0]; }), y = all.map(function (q) { return q[1]; }); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; });
  const onWood = function (b: number[], p: number[], q: number[]): boolean { return b.some(function (w, i) { const k = i < 2 ? 0 : 1; return Math.abs(p[k] - w) < 1e-6 && Math.abs(q[k] - w) < 1e-6; }); };
  box.forEach(function (b, n) {
    const whole = (b[1] - b[0]) * (b[3] - b[2]), sum = function (l: Piece[]): number { return l.filter(function (p) { return p.pane === n; }).reduce(function (s, p) { return s + area(p.edge); }, 0); };
    assert.ok(Math.abs(sum(f.pieces) - whole) < 1e-6 * whole, 'pane ' + n + ': its pieces fill it, with no hole and none twice');
    if (n === 0) assert.ok(Math.abs(sum(f.standing) - whole) < 1e-6 * whole, 'and so do those that still stand in it');
  });
  f.standing.forEach(function (p) { p.edge.forEach(function (q, i) { const e = p.edge[(i + 1) % p.edge.length]; assert.ok(lines.has(key(q, e)) || onWood(box[0], q, e), 'every side of a piece that stands in the struck pane is a crack or the wood'); }); });
  // at the drop some of them break once more: the most of what flies is still what the cracks have cut
  let own = 0, sides = 0;
  f.pieces.filter(function (p) { return p.pane === 0; }).forEach(function (p) { p.edge.forEach(function (q, i) { const e = p.edge[(i + 1) % p.edge.length]; sides++; if (lines.has(key(q, e)) || onWood(box[0], q, e)) own++; }); });
  assert.ok(f.standing.length > 40 && f.pieces.length > 100 && own > 0.85 * sides, f.standing.length + ' stand, ' + f.pieces.length + ' fly, ' + (own / sides).toFixed(2));
  // wood stops a crack: each lies in one pane; and but for the struck one a pane has a few, late
  const count = [0, 0, 0, 0, 0, 0];
  f.cracks.forEach(function (c) {
    const n = box.findIndex(function (b) { return c.way.every(function (q) { return q[0] > b[0] - 1e-6 && q[0] < b[1] + 1e-6 && q[1] > b[2] - 1e-6 && q[1] < b[3] + 1e-6; }); });
    assert.ok(n >= 0, 'no crack runs through the wood');
    count[n]++;
    c.when.forEach(function (w, i) { assert.ok(w >= (n ? 0.6 : 0) && w <= 0.965 && (!i || w >= c.when[i - 1] - 1e-9), 'all are through at the drop, and none runs back: ' + w); });
  });
  assert.ok(count.slice(1).every(function (n) { return n <= 3; }), 'the other panes: ' + count);
  const first = f.cracks.filter(function (c) { return c.when[0] === 0 && c.when[c.when.length - 1] < 0.14; }).map(function (c) { return c.way[c.way.length - 1]; });
  assert.ok(first.length === 2 && first.every(function (q) { return onWood(box[0], q, q); }) && Math.hypot(first[0][0] - first[1][0], first[0][1] - first[1][1]) > 8, 'the first runs across the glass, from wood to wood');
});

test('Rain Window: lightning strikes here and there: on a bar line, never in a phrase\'s first bar, at most twice in sixteen beats, never in the sun', function () {
  for (const chapter of CHAPTERS) for (let drops = 0; drops < 5; drops++) {
    const hits: number[] = [];
    for (let beat = 0; beat < 640; beat++) if (strikeFor(told(chapter, beat, 640, drops, { mic: true }), beat)) hits.push(beat);
    hits.forEach(function (b, i) {
      assert.equal(b % 4, 0); assert.ok(b % 16 >= 4, 'not on a phrase line, where a deck\'s chapters turn');
      if (i) assert.ok(b - hits[i - 1] >= 8, chapter + ' ' + drops + ': ' + hits[i - 1] + ' and ' + b);
    });
    if (chapter === 'intro' || drops >= FINALE) assert.ok(hits.length > 20, chapter + ' ' + drops + ' has its lightning');
    if (drops < FINALE && (chapter === 'outro' || (drops === 2 && chapter === 'groove') || (drops !== 1 && (chapter === 'peak' || chapter === 'drop')))) assert.equal(hits.length, 0, chapter + ' ' + drops);
    // the first drop is the storm's: it strikes until the weather clears
    if (drops === 1 && (chapter === 'drop' || chapter === 'peak')) assert.ok(hits.length >= 7, chapter + ' after the first drop: ' + hits.length);
    if (chapter !== 'intro' && drops < FINALE) hits.forEach(function (b) { assert.ok(dayFor(told(chapter, b, 640, drops, { mic: true })) < 0.35, 'in fair weather: ' + chapter + ' ' + drops + ', beat ' + b); });
  }
});

test('Rain Window: a strike is one flash: it comes up in a few frames (inside the clouds in a fifth of a second) and only falls after that, and no other comes within a second and a half', function () {
  const p = new Player(174, SCENE);
  let last = 0, up = 0, flashes = 0, since = 99;
  p.play('intro', 200, 0, { each: function () {
    const now = v4(p.scene, 'uBolt').w;
    since += DT;
    if (now > last + 1e-6) { if (up === 0) { flashes++; assert.ok(since > 1.4, 'flashes ' + since.toFixed(2) + ' s apart'); since = 0; } up++; assert.ok(up <= (inside(p.scene).look.aloft > 0.02 ? 13 : 5), 'up in ' + up + ' frames, ' + inside(p.scene).look.aloft.toFixed(2) + ' of the way up in the clouds'); } else up = 0;
    last = now;
  } });
  assert.ok(flashes > 10, 'flashes: ' + flashes);
});

test('Rain Window: the sunlight\'s pulse is a swell: no jump, not even where one beat meets the next', function () {
  let worst = 0;
  for (let x = 0; x < 2; x += 0.01) worst = Math.max(worst, Math.abs(swellAt(x + 0.01) - swellAt(x)));
  assert.ok(worst < 0.05, 'the steepest hundredth of a beat: ' + worst.toFixed(3));
  // and in the peak of the beautiful day the sun moves by at most a seventh of itself in all, a small part of that in one frame
  const p = new Player(150);
  p.play('peak', 20, 2, { len: 64, dropAhead: 200 });
  let lo = 9, hi = 0, step = 0, was = -1;
  p.play('peak', 8, 2, { into: 20, len: 64, dropAhead: 180, each: function () { const s = v4(p.scene, 'uSunAt').z; lo = Math.min(lo, s); hi = Math.max(hi, s); if (was > 0) step = Math.max(step, Math.abs(s - was)); was = s; } });
  assert.ok(hi / lo < 1.28 && hi / lo > 1.1, 'it swells: ' + (hi / lo).toFixed(2));
  assert.ok(step / hi < 0.035, 'in one frame: ' + (step / hi).toFixed(3));
});

test('Rain Window: drops land on the glass on the best of days too, fewer than in the storm', function () {
  const land = function (chapter: Chapter, drops: number, ahead: number | null): number {
    const p = new Player(), w = inside(p.scene).water;
    p.play(chapter, 40, drops, { len: 400, into: 340, dropAhead: ahead });
    let n = 0;
    const add = w.add.bind(w);
    w.add = function (x, y, r, crit, v) { n++; return add(x, y, r, crit, v); };
    p.play(chapter, 46, drops, { len: 400, into: 350, dropAhead: ahead });
    return n;
  };
  const storm = land('groove', 0, 100), fair = land('peak', 2, null);
  assert.ok(fair >= 40, 'in twenty seconds of the beautiful day: ' + fair);
  assert.ok(fair < storm / 2, fair + ' against ' + storm);
});

// (every one of these is a hot cue: we stand at the new place at once, rain-window-cues.test.ts; what is a matter of light glides all the same)
test('Rain Window: any chapter follows any other, whatever the round: no number breaks, no light jumps but at a drop, and once we are there the camera does not either', function () {
  const p = new Player(), KEYS: Array<keyof Look> = ['day', 'rain', 'sun', 'ray', 'mist', 'soft', 'ink', 'blaze', 'cloud', 'shaft', 'open', 'find', 'aloft', 'whirl', 'wide'];
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (const [d0, d1] of [[0, 0], [0, 3], [3, 0], [1, 2], [2, 3], [3, 3]]) {
    if (from === to && d0 === d1) continue;
    const what = from + ' ' + d0 + ' to ' + to + ' ' + d1;
    p.scene.enter(); p.was = null;
    for (let i = 0; i < 50; i++) p.step(told(from, 7 + i * 0.4, 32, d0, { dropAhead: d0 < 3 ? 40 : null }), 0.1);
    const look = inside(p.scene).look, was = Object.assign({}, look), cam = inside(p.scene).at.clone(), aim = new THREE.Vector3(), aim0 = p.scene.camera.getWorldDirection(new THREE.Vector3());
    for (let i = 0; i < 40; i++) {
      p.step(told(to, 5 + i * 0.04, 32, d1, { dropAhead: d1 < 3 ? 40 : null }));
      assert.deepEqual(broken(p.scene), [], what);
      p.scene.camera.getWorldDirection(aim);
      if (to !== 'drop' || i > 0) {
        for (const k of KEYS) if (i > 0 || !['aloft', 'whirl', 'wide'].includes(k)) assert.ok(Math.abs(look[k] - was[k]) < 0.075, what + ': ' + k + ' goes from ' + was[k].toFixed(3) + ' to ' + look[k].toFixed(3) + ' in frame ' + i);
        if (i > 0) assert.ok(cam.distanceTo(inside(p.scene).at) < (to === 'drop' ? 1.1 : 0.45), what + ': the camera, frame ' + i + ': ' + cam.distanceTo(inside(p.scene).at).toFixed(2));
        if (i > 0) assert.ok(aim.angleTo(aim0) < 0.05, what + ': where it looks, frame ' + i + ': ' + aim.angleTo(aim0).toFixed(3));
      }
      Object.assign(was, look); cam.copy(inside(p.scene).at); aim0.copy(aim);
    }
  }
});

test('Rain Window: the third drop breaks the window at once, the word stands behind it, and after a cue back the window is whole', function () {
  const p = new Player(150);
  p.play('build', 16, 2, { dropAhead: 0.5 });
  assert.equal(v4(p.scene, 'uAloft').w, 1, 'whole until then');
  p.step(told('drop', 0.1, 16, 3));
  assert.equal(v4(p.scene, 'uAloft').w, 0);
  assert.ok(inside(p.scene).shards.visible && inside(p.scene).broke < 0.2);
  assert.ok(inside(p.scene).uCloudWord.value.w > 0.5, 'the word is there: ' + inside(p.scene).uCloudWord.value.w);
  p.play('drop', 15.8, 3, { into: 0.2, len: 16 });
  assert.ok(inside(p.scene).at.z < -3 && inside(p.scene).look.aloft > 0.95, 'we are out, and up');
  assert.ok(!inside(p.scene).shards.visible);
  // (cued back to the first groove we are out over the lake, on our way in: rain-window-way.test.ts. The window we come to at its end is a whole one)
  p.play('groove', 24, 0, { len: 64, dropAhead: 100 });
  const u = v4(p.scene, 'uAloft');
  assert.ok(u.w === 1 && u.z < 0.01 && u.x < 0.01, 'whole, no crack, out of the clouds');
  assert.ok(inside(p.scene).at.z < 0, 'before the glass: ' + inside(p.scene).at.z.toFixed(1));
  p.play('groove', 38, 0, { into: 24, len: 64, dropAhead: 76 });
  assert.ok(u.w === 1 && u.z < 0.01 && !inside(p.scene).shards.visible, 'whole as we go in through it');
  assert.ok(inside(p.scene).at.z > 4, 'and we are in the room: ' + inside(p.scene).at.z.toFixed(1));
});

test('Rain Window: whoever is cued in after the third drop is up in the storm too, with no pieces of glass about', function () {
  for (const chapter of ['groove', 'breakdown', 'build', 'peak', 'outro'] as Chapter[]) {
    const p = new Player();
    p.play(chapter, 4, 3, { into: 9, len: 64 });
    assert.ok(inside(p.scene).look.aloft > 0.9 && inside(p.scene).uCloudWord.value.w > 0.2, chapter);
    assert.ok(!inside(p.scene).shards.visible, chapter);
  }
});

test('Rain Window: a DJ loops the last beats before a drop: nothing runs backwards, the crack holds, the flash is one flash', function () {
  for (const loop of [0.5, 1, 2, 4]) {
    const p = new Player(150);
    p.play('build', 15.9, 2, { len: 16, dropAhead: 1 });
    let last = v4(p.scene, 'uAloft').z;
    for (let turn = 0; turn < 8; turn++) p.play('build', loop, 2, { into: 15.9 - loop, len: 16, dropAhead: loop, each: function () { const c = v4(p.scene, 'uAloft').z; assert.ok(c >= last - 1e-9, loop + ' beats: ' + c + ' after ' + last); last = c; } });
  }
});

test('Rain Window: a long chapter is on its way somewhere: early, in the middle and late it stands at three different places', function () {
  for (const [chapter, drops, ahead] of [['groove', 0, 300], ['breakdown', 0, 200], ['breakdown', 1, 200], ['build', 0, 60], ['peak', 1, 300], ['peak', 2, null], ['outro', 1, null]] as Array<[Chapter, number, number | null]>) {
    const seen: number[][] = [];
    for (const share of [0.05, 0.5, 0.95]) {
      const p = new Player();
      p.beat = 96.3;   // the same phrase, so that the peak's camera is the same one
      p.play(chapter, 12, drops, { into: share * 160 - 6, len: 160, dropAhead: ahead });
      const l = inside(p.scene).look, a = inside(p.scene).at;
      seen.push([a.x / 6, a.y / 3, a.z / 6, l.day * 2, l.write, l.ink, l.open, l.find, l.climb]);
    }
    const apart = function (a: number[], b: number[]): number { return Math.hypot.apply(null, a.map(function (x, i) { return x - b[i]; })); };
    assert.ok(apart(seen[0], seen[1]) > 0.08 && apart(seen[1], seen[2]) > 0.08, chapter + ' ' + drops + ': ' + apart(seen[0], seen[1]).toFixed(2) + ', ' + apart(seen[1], seen[2]).toFixed(2));
  }
});

test('Rain Window: its exit ends in the dark from every chapter; called off it leaves the show where its twin is; at rest there is no veil', function () {
  for (const chapter of CHAPTERS) for (const drops of [0, 2, 3]) {
    const a = new Player(), b = new Player();
    const o = { into: 5, len: 64, dropAhead: drops < 3 ? 90 : null };
    a.play(chapter, 3, drops, o); b.play(chapter, 3, drops, o);
    const veil = function (p: Player): THREE.Vector2 { return inside(p.scene).w.uVeil.value as THREE.Vector2; };
    assert.deepEqual(veil(a).toArray(), [0, 0], chapter);
    let was = veil(a).clone();
    for (let i = 0; i <= 90; i++) {
      a.move = { exit: i / 90, moment: 'phrase', own: true, moveBeats: 8 };
      const s = told(chapter, 8 + i * 0.02, 64, drops, o);
      a.step(s); b.step(s);
      assert.ok(veil(a).distanceTo(was) < 0.06, 'nothing goes in one frame'); was = veil(a).clone();
    }
    assert.ok(veil(a).x === 1 && veil(a).y === 1, chapter + ': misted over and dark');
    a.move = {};
    const s = told(chapter, 10, 64, drops, o);
    a.step(s); b.step(s);
    assert.deepEqual(snapshot(a.scene), snapshot(b.scene), chapter + ' ' + drops + ': called off');
  }
});

test('Rain Window: brought back after a while unseen, without enter(), it shows what a fresh one shows; a page that stood still goes on', function () {
  for (const [chapter, drops] of [['groove', 0], ['peak', 2], ['peak', 3], ['build', 2]] as Array<[Chapter, number]>) {
    const old = new Player(), fresh = new Player();
    old.play('intro', 20, 0); old.play('peak', 20, 3);
    old.count += 500; old.beat = fresh.beat = 212.3; old.was = fresh.was = null; old.time = fresh.time = 0;
    old.play(chapter, 6, drops, { into: 4, len: 64, dropAhead: 80 }); fresh.play(chapter, 6, drops, { into: 4, len: 64, dropAhead: 80 });
    assert.deepEqual(snapshot(old.scene), snapshot(fresh.scene), chapter + ' ' + drops);
  }
  const p = new Player();
  p.play('groove', 30, 0, { len: 64, dropAhead: 200 });
  const before = inside(p.scene).clock;
  p.step(told('groove', 31, 64, 0, { dropAhead: 199 }), 0.5);
  assert.ok(inside(p.scene).clock > before, 'a stall is no new visit');
});

test('Rain Window: the water holds: hours of rain, a stall in every minute, no drop too many and none outside the glass', function () {
  const w = new Water();
  w.begin(3);
  assert.ok(w.n > 150 && w.wiped > 50, 'it has rained for a while already: ' + w.n + ' drops, ' + w.wiped + ' wipes');
  for (let i = 0; i < 30000; i++) {
    w.wiped = 0;
    w.step(i % 1800 === 0 ? 0.1 : 1 / 30, i % 4000 < 2000 ? 1 : 0.1, (i % 900) / 900, i % 4000 < 2000 ? 0 : 1);
    if (i % 15 === 0) w.knock(0.3);
    if (i % 40 === 0) w.drip(i % 15);
    if (i % 100) continue;
    assert.ok(w.n > 20 && w.n <= 1500, 'drops: ' + w.n);
    for (let k = 0; k < w.n; k++) assert.ok(w.r[k] === 0 || (Math.abs(w.x[k]) < 9.4 && w.y[k] > -5 && w.y[k] < 4.9 && w.r[k] <= 0.2401 && Number.isFinite(w.x[k] + w.y[k] + w.r[k] + w.v[k])), 'drop ' + k);
  }
});

test('Rain Window: whatever a frame holds, no number breaks: a chapter of no length, a stall, a still frame, any tempo', function () {
  for (const chapter of CHAPTERS) for (const drops of [0, 1, 2, 3, 7]) {
    const p = new Player(drops % 2 ? 60 : 200);
    for (const [into, len] of [[0, 0], [0, 1e-6], [3, 2], [1000, 1000]]) {
      const s = told(chapter, into, len, drops, { dropAhead: 0, vocal: 1 });
      if (!Number.isFinite(s.p)) s.p = 0;
      p.step(s, 0); p.step(s, 0.5); p.step(s); p.step(s, 0.001);
      assert.deepEqual(broken(p.scene), [], chapter + ' ' + drops + ' ' + into + ' of ' + len);
    }
  }
});

test('Rain Window: an outro can be held: ten minutes in it is lit, moving, and its word still stands', function () {
  for (const drops of [0, 1, 3]) {
    const p = new Player();
    const hold = told('outro', 200, 200, drops);
    for (let i = 0; i < 6000; i++) p.step(Object.assign({}, hold, { beatsIn: 200 + i * 0.2 }), 0.1);
    const l = inside(p.scene).look, before = inside(p.scene).clock, cam = inside(p.scene).at.clone();
    for (let i = 0; i < 120; i++) p.step(Object.assign({}, hold, { beatsIn: 1400 + i / 30 }));
    assert.ok(inside(p.scene).clock > before + 1.9);
    if (drops < 3) assert.ok(l.day > 0.99 && l.sun > 0.7 && l.ink === 1 && l.open > 0.99, 'the beautiful day'); else assert.ok(inside(p.scene).uCloudWord.value.w > 0.3 && l.aloft > 0.99, 'up there');
    assert.ok(cam.distanceTo(inside(p.scene).at) > 0.001 || drops >= 3, 'and it breathes');
  }
});

test('Rain Window: every blade and flower stands on the ground, and none but the reeds in the water', function () {
  const all = meadow(), REEDS = 9;
  assert.ok(all.length > 100000 && all.length < 400000, 'plants: ' + all.length);
  let bad = '', reeds = 0;
  for (const c of all) {
    const ground = groundAt(c[0], c[2]);
    if (c[3] === REEDS) reeds++;
    if (!c.every(Number.isFinite) || Math.abs(c[1] - ground) > 0.06 || (c[3] !== REEDS && ground < LAKE)) { bad = c.join(' ') + ', the ground ' + ground; break; }
  }
  assert.equal(bad, '');
  assert.ok(reeds > 100 && reeds < all.length / 20, 'reeds: ' + reeds);
});

test('Rain Window: the rain on the glass never stands still: played from its first beat through a storm of minutes, drops keep landing and running', function () {
  const p = new Player(150), w = inside(p.scene).water;
  let refused = 0, still = 0, longest = 0;
  const add = w.add.bind(w);
  w.add = function (x, y, r, crit, v) { const i = add(x, y, r, crit, v); if (i < 0) refused++; return i; };
  const each = function (): void { let runs = false; for (let i = 0; i < w.n; i++) if (w.v[i] > 0.2 && Math.abs(w.x[i]) < 4.4 && w.r[i] > 0) runs = true; still = runs ? 0 : still + DT; longest = Math.max(longest, still); };
  p.play('intro', 32, 0, { dropAhead: 292 });
  p.play('groove', 64, 0, { dropAhead: 260, each });
  p.play('breakdown', 164, 0, { dropAhead: 196, each });
  assert.equal(refused, 0, 'drops with no place left: ' + refused);
  assert.ok(longest < 3, 'the longest time without one running in the middle pane: ' + longest.toFixed(1) + ' s');
});

test('Rain Window: the glass never simply vanishes: whoever comes from the room into the storm sees it break, whichever chapter it is', function () {
  for (const [from, d] of [['peak', 2], ['groove', 0], ['build', 2]] as Array<[Chapter, number]>) for (const to of ['peak', 'outro', 'breakdown', 'drop'] as Chapter[]) {
    const p = new Player();
    p.play(from, 6, d, { into: from === 'groove' ? 57 : 20, len: 64, dropAhead: 40 });   // (at the end of the first groove we are in the room)
    assert.ok(!inside(p.scene).shards.visible && inside(p.scene).at.z > 4, from + ': in the room');
    p.step(told(to, 6, 64, 3));
    p.step(told(to, 6.04, 64, 3)); p.step(told(to, 6.08, 64, 3));
    assert.ok(v4(p.scene, 'uAloft').w === 1 && v4(p.scene, 'uAloft').z > 0.1 && !inside(p.scene).shards.visible, from + ' to ' + to + ': it cracks through');
    for (let i = 3; i < 7; i++) p.step(told(to, 6 + i * 0.04, 64, 3));
    assert.ok(v4(p.scene, 'uAloft').w === 0 && inside(p.scene).shards.visible && inside(p.scene).broke < 0.1, from + ' to ' + to + ': and breaks');
  }
});

test('Rain Window: at the third drop the word does not move: it stands in the storm where it stood on the glass', function () {
  const p = new Player(150);
  p.play('build', 15.9, 2, { len: 16, dropAhead: 1 });
  p.step(told('drop', 0.02, 16, 3));
  const w = inside(p.scene).uCloudWord.value;
  assert.equal(w.x, 0);
  // its half width on the glass, as the camera of the hit sees it
  assert.ok(Math.abs(w.z - 2.6 / inside(p.scene).at.z) < 0.03, w.z + ' against ' + 2.6 / inside(p.scene).at.z);
});

test('Rain Window: a fourth drop strikes up there: nothing goes back into the room to break again', function () {
  const p = new Player(150);
  p.play('build', 16, 3, { len: 16 });
  const z = inside(p.scene).at.z;
  p.play('drop', 16, 4, { each: function () { assert.ok(Math.abs(inside(p.scene).at.z - z) < 1 && inside(p.scene).look.aloft > 0.95 && !inside(p.scene).shards.visible); } });
});

test('Rain Window: a drop cued back to its own beginning is a drop again; a roll in its first beats is not', function () {
  const p = new Player(150);
  p.play('drop', 13, 3, { len: 16 });
  assert.ok(!inside(p.scene).shards.visible);
  p.step(told('drop', 0.1, 16, 3));
  assert.ok(inside(p.scene).shards.visible && inside(p.scene).broke < 0.2, 'it breaks again');
  p.play('drop', 2, 3, { into: 0.2, len: 16 });
  const since = inside(p.scene).broke;
  p.step(told('drop', 0.2, 16, 3));
  assert.ok(inside(p.scene).broke > since, 'a roll does not strike it anew');
});

test('Rain Window: the window cracks on the music\'s beat, wherever between two beats the chapter began, from the decks and by ear', function () {
  const late: string[] = [];
  for (const mic of [false, true]) for (const off of [0, 0.3, 0.5, 0.7]) for (const [chapter, len] of [['breakdown', 16], ['build', 16], ['build', 64]] as Array<[Chapter, number]>) {
    const p = new Player(150), what = (mic ? 'ear, ' : 'decks, ') + chapter + ' of ' + len + ', begun ' + off + ' of a beat in';
    p.beat = 100 + off;
    let was = 0, worst = 0, steps = 0, on = -1, back = 0;
    if (chapter === 'build') { p.play('breakdown', 16, 2, { dropAhead: 80, mic }); was = v4(p.scene, 'uAloft').z; p.beat = 200 + off; }
    for (let b = 0; b < len; b += DT * 2.5) {
      const phase = p.beat - Math.floor(p.beat), n = Math.floor(p.beat);
      const s = told(chapter, b, len, 2, { dropAhead: chapter === 'build' ? len - b : len - b + 16, mic });
      if (mic) s.p = 0.9 * (1 - Math.exp(-2 * b / len));   // by ear p is an estimate, and no straight line
      p.step(s);
      const now = v4(p.scene, 'uAloft').z;
      back = Math.max(back, was - now);
      if (now > was + 1e-6) { worst = Math.max(worst, phase); if (n !== on) { steps++; on = n; } }
      was = now;
    }
    if (back > 1e-9) late.push(what + ': a crack goes back by ' + back.toFixed(4));
    if (worst > 0.25 + DT * 2.5) late.push(what + ': still cracking at ' + worst.toFixed(2) + ' of a beat');
    if (chapter === 'build') assert.ok(steps >= len - 2, what + ': a step with every beat: ' + steps);
    if (chapter === 'build' && !mic) assert.ok(was > 0.97, what + ': through as the drop comes: ' + was.toFixed(2));
    if (chapter === 'breakdown') assert.ok(was > 0.1 && was < 0.2 && steps <= 4, what + ': the first crack: ' + was.toFixed(2) + ' in ' + steps);
  }
  assert.deepEqual(late, []);
});

test('Rain Window: the same chapter of another round is no loop of this one: a cue from round to round is told at once, and the drop there strikes whole', function () {
  for (const chapter of CHAPTERS) for (const [d0, d1] of [[1, 2], [2, 3], [3, 2]]) {
    const p = new Player(150);
    p.play(chapter, 6, d0, { len: 64, dropAhead: 60 });
    p.step(told(chapter, 1, 64, d1, { dropAhead: 60 }));
    const o = (p.scene as unknown as { told: Story }).told;
    assert.equal(o.beatsIn, 1, chapter + ' ' + d0 + ' to ' + d1);
    assert.equal(o.p, 1 / 64, chapter + ' ' + d0 + ' to ' + d1);
  }
  for (const into of [2, 5, 8, 12]) {
    const cued = new Player(150), came = new Player(150);
    cued.play('drop', into, 2, { len: 16, dropAhead: 100 });
    came.play('build', 16, 2, { dropAhead: 1 });
    cued.step(told('drop', 0, 16, 3)); came.step(told('drop', 0, 16, 3));
    for (let i = 0; i < 6; i++) { const s = told('drop', 0.05 * (i + 1), 16, 3); cued.step(s); came.step(s); }
    assert.ok(inside(cued.scene).shards.visible && inside(cued.scene).broke < 0.3, 'after ' + into + ' beats of the second drop: it breaks');
    assert.ok(v4(cued.scene, 'uBolt').w > (into < 4 ? 0.25 : 0.5), 'after ' + into + ' beats: in a flash: ' + v4(cued.scene, 'uBolt').w.toFixed(2));
    const a = inside(cued.scene).uCloudWord.value, b = inside(came.scene).uCloudWord.value;
    assert.ok(a.w > 0.8 * b.w && Math.abs(a.z - b.z) < 0.02, 'after ' + into + ' beats: the word lands as big: ' + a.w.toFixed(2) + ' of ' + b.w.toFixed(2));
  }
});

test('Rain Window: when no third drop comes the window heals as slowly as the sky clears', function () {
  for (const [chapter, into] of [['breakdown', 14], ['build', 12]] as Array<[Chapter, number]>) for (const to of ['groove', 'peak'] as Chapter[]) {
    const p = new Player(150);
    p.play('breakdown', 16, 2, { mic: true });
    p.play(chapter, into, 2, { len: 16, mic: true });
    const from = v4(p.scene, 'uAloft').z;
    let was = from, fall = 0;
    p.play(to, 2.5, 2, { len: 64, mic: true, each: function () { const z = v4(p.scene, 'uAloft').z; fall = Math.max(fall, was - z); was = z; } });
    assert.ok(from > 0.1 && was > 0.4 * from, chapter + ' to ' + to + ': a second later ' + was.toFixed(2) + ' of ' + from.toFixed(2));
    assert.ok(fall < 0.03 * from, 'in one frame ' + fall.toFixed(3));
    p.play(to, 50, 2, { into: 3, len: 64, mic: true });
    assert.equal(v4(p.scene, 'uAloft').z, 0, 'and then it is whole');
  }
});

test('Rain Window: the flash in which the window breaks counts too: through the finale at most two flashes in any sixteen beats, none close together', function () {
  // (on the decks the count of beats begins at the drop; by ear it is set there too: every phrase it could stand in)
  for (const bpm of [120, 140, 150, 174]) for (const mic of [false, true]) for (let start = -16; start < 160; start += 16) {
    const p = new Player(bpm, SCENE), hits: number[] = [];
    p.beat = start;
    let last = 0, up = false;
    const each = function (): void { const w = v4(p.scene, 'uBolt').w; if (w > last + 1e-6 && !up) { hits.push(p.beat); up = true; } else if (w < last) up = false; last = w; };
    p.play('build', 16, 2, { dropAhead: 1, mic, each });
    const at = p.beat;
    p.play('drop', 16, 3, { mic, each }); p.play('peak', 80, 3, { mic, each }); p.play('outro', 32, 3, { mic, each });
    assert.ok(hits.some(function (h) { return Math.abs(h - at) < 0.2; }), bpm + ': it breaks in a flash');
    hits.forEach(function (h, i) {
      if (i) assert.ok((h - hits[i - 1]) * 60 / bpm > 1.4, bpm + ': ' + hits[i - 1].toFixed(1) + ' and ' + h.toFixed(1));
      if (i > 1) assert.ok(h - hits[i - 2] > 15.5, bpm + (mic ? ' by ear' : '') + ': three from beat ' + (hits[i - 2] - at).toFixed(1) + ' to ' + (h - at).toFixed(1) + ' of the finale');
    });
  }
});

test('Rain Window: a loop leaves the chapter as long as it is: what is told of its length does not move', function () {
  for (const chapter of ['breakdown', 'build', 'peak'] as Chapter[]) for (const loop of [0.5, 2, 4]) {
    const p = new Player(150), o = (p.scene as unknown as { told: Story }).told;
    p.play(chapter, 20, 1, { len: 40, dropAhead: 60 });
    for (let turn = 0; turn < 4; turn++) p.play(chapter, loop, 1, { into: 20 - loop, len: 40, dropAhead: 60, each: function () { assert.ok(Math.abs(o.beatsIn + o.beatsLeft! - 40) < 1e-9, chapter + ', loop of ' + loop + ': ' + (o.beatsIn + o.beatsLeft!)); } });
  }
});

test('Rain Window: it hears the stabs of a synth in the eased levels, slow or three to a beat, soon after each, and none in a held chord', function () {
  for (const bpm of [128, 138, 150]) for (const fps of [30, 60, 120]) for (const pad of [0.01, 0.05]) {
    const at = faster(bpm), y = new Synth(at, pad), ear = new Stabs(), heard: number[] = [], what = bpm + ' BPM, ' + fps + ' fps, chord ' + pad;
    for (let t = 0; t < at[at.length - 1] + 3; t += 1 / fps) { y.step(1 / fps); if (ear.hear(y.mid, y.high, 1 / fps)) heard.push(t + 1 / fps); }
    const late = at.map(function (s) { const h = heard.filter(function (x) { return x >= s && x < s + 0.12; }); return h.length ? h[0] - s : NaN; });
    assert.ok(late.filter(Number.isNaN).length <= (fps < 60 ? 6 : 1), what + ': missed ' + late.filter(Number.isNaN).length + ' of ' + at.length + ' (' + at.filter(function (_, i) { return Number.isNaN(late[i]); }).map(function (x) { return x.toFixed(2); }).join(' ') + ')');
    assert.ok(heard.length <= at.length + 1, what + ': ' + heard.length + ' for ' + at.length);
    // a chord that swells and falls slowly is none
    const held = new Stabs(); let n = 0;
    for (let t = 0; t < 20; t += 1 / fps) if (held.hear(0.6 + 0.4 * Math.sin(t), 0.5 + 0.3 * Math.sin(t * 1.3), 1 / fps)) n++;
    assert.equal(n, 0, what + ': in a held chord');
  }
});

test('Rain Window: in a room, where each stab rings on into the next, it hears nearly all of them too, the fast ones as well', function () {
  for (const [bpm, rings, tail] of [[150, 0.5, 0.08], [138, 0.5, 0.08]]) {
    const at = faster(bpm), y = new Synth(at, 0.05, tail, rings), ear = new Stabs(), heard: number[] = [];
    for (let t = 0; t < at[at.length - 1] + 3; t += DT) { y.step(DT); if (ear.hear(y.mid, y.high, DT)) heard.push(t + DT); }
    const got = at.filter(function (x) { return heard.some(function (h) { return h >= x && h < x + 0.12; }); }).length;
    assert.ok(got >= 0.85 * at.length, bpm + ' BPM, ringing at ' + rings + ': ' + got + ' of ' + at.length);
    assert.ok(heard.length <= at.length + 1, bpm + ': ' + heard.length + ' for ' + at.length);
  }
});

test('Rain Window: the finger writes in the first breakdown and not before, not at once, a stroke with each stab, and the word is whole before the first drop', function () {
  const SHAPES: Array<[string, Part[]]> = [
    ['a long breakdown', [['intro', 32], ['groove', 64], ['breakdown', 164], ['build', 32], ['drop', 16], ['peak', 32]]],
    ['a breakdown of 16 beats', [['intro', 32], ['groove', 32], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 32]]],
    ['no groove', [['intro', 64], ['breakdown', 96], ['build', 32], ['drop', 16], ['peak', 32]]],
    ['no groove and no breakdown', [['intro', 64], ['build', 32], ['drop', 16], ['peak', 32]]],
    ['a breakdown the ear hears for 20 beats, no build', [['intro', 32], ['groove', 32], ['breakdown', 20], ['drop', 16], ['peak', 32]]],
    ['no build', [['intro', 32], ['groove', 32], ['breakdown', 48], ['drop', 16], ['peak', 32]]],
    ['neither breakdown nor build', [['intro', 32], ['groove', 64], ['drop', 16], ['peak', 32]]]];
  for (const [name, track] of SHAPES) for (const mic of [false, true]) for (const stabs of [false, true]) {
    let drop = 0; for (const q of track) { if (q[0] === 'drop') break; drop += q[1]; }
    const what = name + (mic ? ', by ear' : '') + (stabs ? ', stabs' : ''), straight = name === 'neither breakdown nor build';
    let began = -1, whole = -1, last = 0;
    const p = sing(track, stabs, { mic, until: drop + 1, each: function (b, s, q) {
      const w = written(q);
      if (s.chapter === 'intro' || s.chapter === 'groove') { if (!straight || drop - b > 16) assert.equal(w, 0, what + ': nothing on the glass in the ' + s.chapter + ', beat ' + b.toFixed(1)); const inn = (q.scene as unknown as { inn: number }).inn, out = inside(q.scene).uCloudWord.value.w; if (w === 0 && inn > 0.85) assert.ok(out > 0.03, what + ': the word is out in the clouds, ' + s.chapter + ' beat ' + s.beatsIn.toFixed(1)); if (inn < 0.7) assert.ok(out < 0.01, what + ': and not before we look where it stands, ' + s.chapter + ' beat ' + s.beatsIn.toFixed(1) + ': ' + out.toFixed(3)); }   // (it lights up as the land comes under us: sooner the picture's upper edge would cut it)
      assert.ok(w >= last - 1e-9, what + ': it is never taken back, beat ' + b.toFixed(1));
      if (w > 0 && began < 0) began = b;
      if (w === 1 && whole < 0) whole = b;
      last = w;
    } });
    assert.equal(written(p), 1, what + ': whole at the drop');
    if (!(mic && straight)) assert.ok(whole > 0 && whole < drop - 0.5, what + ': whole at beat ' + whole.toFixed(1) + ', the drop at ' + drop);
    if (name === 'a long breakdown') assert.ok(began >= 96 + (mic ? 1 : 12) && whole > began + (mic ? 10 : 16) && whole > 96 + 8, what + ': from ' + began.toFixed(1) + ' to ' + whole.toFixed(1));
  }
});

test('Rain Window: in a long breakdown each stroke of the word begins with a stab', function () {
  const bpm = 140, times = faster(bpm).map(function (s) { return 96 + s * bpm / 60; }), begins: number[] = [];
  let was = 0, still = true;
  sing([['intro', 32], ['groove', 64], ['breakdown', 164], ['build', 32], ['drop', 16]], true, { until: 96 + 90, bpm, each: function (b, _s, p) { const w = written(p); if (w > was && still) begins.push(b); still = w === was; was = w; } });
  assert.ok(begins.length >= 9, 'strokes begun: ' + begins.length);
  begins.forEach(function (b) { assert.ok(times.some(function (t) { return b - t > -0.05 && b - t < 0.35; }), 'one begins at beat ' + (b - 96).toFixed(2) + ' of the breakdown, off every stab'); });
});

test('Rain Window: cued straight onto the first drop, or in after it, the word is whole; a track begun anew has a clean glass; a breakdown called off leaves one word, not two', function () {
  for (const chapter of ['drop', 'peak', 'outro'] as Chapter[]) { const p = new Player(); p.step(told(chapter, 0.1, 16, 1)); assert.equal(written(p), 1, chapter); }
  const ink = function (q: Player): number { return (inside(q.scene).glass.uWord.value as THREE.Vector4).y; };
  for (const into of [0.5, 1, 2, 4]) {
    const q = new Player();
    q.play('breakdown', 60, 0, { into: 90, len: 164, dropAhead: 100 }); q.play('groove', into, 0, { into: 20, len: 64, dropAhead: 240 });
    q.step(told('drop', 0.1, 16, 1));
    assert.ok(written(q) === 1 && ink(q) === 1, 'cued to the groove and ' + into + ' beats later onto the drop: as clear as ever: ' + ink(q).toFixed(2));
  }
  // cued back into the first breakdown the finger writes anew
  for (const [from, drops] of [['peak', 1], ['build', 0], ['breakdown', 0]] as Array<[Chapter, number]>) {
    const q = new Player();
    q.play(from, 8, drops, { into: 120, len: 164, dropAhead: 60 });
    q.play('breakdown', 12, 0, { len: 164, dropAhead: 196 });
    assert.ok(written(q) === 0, 'from the ' + from + ' back to the breakdown: a clean glass: ' + written(q));
    q.play('breakdown', 60, 0, { into: 12, len: 164, dropAhead: 184 });
    assert.ok(written(q) > 0.2 && written(q) < 1 && ink(q) > 0.95, 'and then the finger: ' + written(q).toFixed(2));
  }
  for (const from of ['intro', 'groove', 'breakdown'] as Chapter[]) { const p = new Player(); p.play(from, 10, 0, { len: 64, dropAhead: 200 }); p.step(told('drop', 0.1, 16, 1)); assert.equal(written(p), 1, from + ' to the drop'); }
  const p = new Player();
  p.play('peak', 10, 1, { len: 64 });
  p.play('intro', 12, 0, { len: 32, dropAhead: 200 });
  assert.equal(written(p), 0, 'the next track');
  p.play('groove', 20, 0, { len: 32, dropAhead: 180 }); p.play('breakdown', 11, 0, { mic: true, len: 64 });
  let jump = 0, was = inside(p.scene).uCloudWord.value.w;
  p.play('groove', 20, 0, { mic: true, len: 64, each: function () { const w = inside(p.scene).uCloudWord.value.w; if (inside(p.scene).struck > 1) jump = Math.max(jump, Math.abs(w - was)); was = w; } });
  assert.equal(written(p), 0, 'begun and called off: it mists over');
  assert.ok(inside(p.scene).uCloudWord.value.w > 0.05 && jump < 0.13, 'and the word is out there again: ' + jump.toFixed(2));   // (the kick lifts it by 0.11)
});

test('Rain Window: slow stabs strike in the clouds, fast ones do not; never more than two strikes in a second; the lamps, the glow and the fire answer every one', function () {
  const bpm = 150, S = 60 / bpm, slow: number[] = [], fast: number[] = [];
  let last = 0, up = false;
  const trace: number[][] = [];
  const times = faster(bpm).map(function (s) { return 96 + s / S; }), begin = times[24];
  sing([['intro', 32], ['groove', 64], ['breakdown', 164], ['build', 32], ['drop', 16]], true, { until: 96 + 80, bpm, each: function (b, _s, p) {
    const w = v4(p.scene, 'uBolt').w, g = v4(p.scene, 'uStab'), f = (inside(p.scene).w.uFire.value as THREE.Vector3).x;
    if (b > 98 && w > last + 1e-6 && !up) { (b < begin ? slow : fast).push(b); up = true; } else if (w < last) up = false;
    last = w;
    if (b > begin) trace.push([b, g.x, g.y, g.z, f]);
  } });
  assert.ok(slow.length >= 10, 'strikes with the slow stabs: ' + slow.length);
  slow.slice(0, 6).forEach(function (b) { assert.ok(times.some(function (t) { return b - t > -0.05 && b - t < 0.35; }), 'at beat ' + (b - 96).toFixed(2)); });
  assert.ok(fast.length <= 1, 'with the fast ones: ' + fast.length);
  const all = slow.concat(fast);
  all.forEach(function (b, i) { if (i > 1) assert.ok((b - all[i - 2]) * S > 1, 'three in a second at ' + b.toFixed(1)); });
  // each of the fast ones lights another third of the lamps (and letters) than the one before, up from nearly dark; the fire flares with it
  const lit: number[][] = [];
  for (const i of [1, 2, 3]) for (let k = 1, low = 9; k < trace.length - 1; k++) {
    const x = trace[k][i]; low = Math.min(low, x);
    if (x > trace[k - 1][i] && x >= trace[k + 1][i]) { lit.push([trace[k][0], i, x - low]); low = 9; }
  }
  const seen = lit.sort(function (q, w) { return q[0] - w[0]; }).filter(function (q) { return q[0] > times[25] && q[0] < times[47]; });
  assert.ok(seen.length >= 20 && seen.length <= 23, 'fast stabs answered: ' + seen.length + ' of 22');
  seen.forEach(function (q, i) { assert.ok(q[2] > 0.25, 'up by ' + q[2].toFixed(2)); if (i) assert.ok(q[1] !== seen[i - 1][1], 'by turns, beat ' + q[0].toFixed(2)); });
  // (the fire's mean at six moments between a stab and the next: its own flicker falls out)
  const sum = [0, 0, 0, 0, 0, 0], n = [0, 0, 0, 0, 0, 0];
  for (const q of trace) if (q[0] > times[25] && q[0] < times[47]) { const k = Math.floor((((q[0] - times[25]) * 3) % 1) * 6); sum[k] += q[4]; n[k]++; }
  const mean = sum.map(function (x, k) { return x / n[k]; }), swing = Math.max.apply(null, mean) - Math.min.apply(null, mean);
  assert.ok(swing > 0.08, 'the fire with each of them: ' + swing.toFixed(3));
  for (const chapter of CHAPTERS) if (chapter !== 'breakdown') assert.equal(strikeOn(told(chapter, 20, 64, 0, { dropAhead: 100 }), 3, 1), null, chapter);
  assert.equal(strikeOn(told('breakdown', 20, 64, 1, { dropAhead: 100 }), 3, 1), null, 'not in the sun');
});

test('Rain Window: the fire flares with the kick in a groove, no two flares alike; it burns through every chapter in the room, low on the beautiful day, and there is none up in the storm', function () {
  const fire = function (p: Player): number { return (inside(p.scene).w.uFire.value as THREE.Vector3).x; };
  const p = new Player(140), peaks: number[] = []; let top = 0, n = -1, on = 0, off = 0;
  // (after an intro of 16 beats we are in the room for all of the groove; the fire is not seen from outside)
  p.play('intro', 16, 0, { dropAhead: 200 }); p.play('groove', 8, 0, { len: 64, dropAhead: 200 });
  p.play('groove', 48, 0, { into: 8, len: 64, dropAhead: 200, each: function () { const ph = p.beat % 1, f = fire(p); if (Math.floor(p.beat) !== n) { if (n >= 0) peaks.push(top); top = 0; n = Math.floor(p.beat); } top = Math.max(top, f); if (ph > 0.15 && ph < 0.4) on += f; else if (ph > 0.75) off += f; } });
  assert.ok(on > 1.2 * off, 'brighter after the kick: ' + (on / off).toFixed(2));
  assert.ok(inside(p.scene).at.z > 4 && peaks.length > 40 && Math.min(...peaks) > 0.02, 'in the room, and never without it: ' + Math.min(...peaks).toFixed(3));
  const mean = peaks.reduce(function (a, x) { return a + x; }, 0) / peaks.length, spread = Math.sqrt(peaks.reduce(function (a, x) { return a + (x - mean) ** 2; }, 0) / peaks.length) / mean;
  assert.ok(spread > 0.05, 'no metronome: ' + spread.toFixed(3));
  for (const chapter of CHAPTERS) for (const drops of [0, 1, 2]) {
    if (chapter === 'intro') continue;                 // (we are outside)
    const q = new Player(); let low = 9, jump = 0, was = -1;
    if (chapter === 'groove' && drops === 0) q.play('intro', 16, 0, { dropAhead: 90 });
    q.play(chapter, 6, drops, { into: 40, len: 64, dropAhead: drops < 2 ? 90 : null });
    q.play(chapter, 16, drops, { into: 46, len: 64, dropAhead: drops < 2 ? 90 : null, each: function () { const f = fire(q); low = Math.min(low, f); if (was >= 0) jump = Math.max(jump, Math.abs(f - was)); was = f; } });
    assert.ok(low > 0.02, chapter + ' ' + drops + ': it never goes out: ' + low.toFixed(3));
    assert.ok(jump < 0.3, chapter + ' ' + drops + ': in one frame ' + jump.toFixed(2));
  }
  const up = new Player(); up.play('peak', 12, 3, { into: 8, len: 64 });
  assert.equal(fire(up), 0, 'up in the storm there is no room');
});

test('Rain Window: only the first bar of the third drop is kept free of lightning, not that bar of every phrase', function () {
  let first = 0, later = 0;
  for (let phrase = 0; phrase < 60; phrase++) for (const [into, add] of [[4, 0], [20, 1]]) if (strikeFor(told('drop', into, 64, FINALE), phrase * 16 + 4)) { if (add) later++; else first++; }
  assert.equal(first, 0); assert.ok(later > 20, 'strikes in later phrases: ' + later);
});

test('Rain Window: a DJ loops a bar of the first breakdown, stabs and all: the word is not taken back, and it is written on, never beyond what the story allows', function () {
  const bpm = 150, p = new Player(bpm), stabs: number[] = [];
  for (let i = 0; i < 60; i++) stabs.push((2 + i * 2) * 60 / bpm);
  const y = new Synth(stabs), frame = p.frame.bind(p);
  p.frame = function (s, dt) { y.step(DT); const f = frame(s, dt); Object.assign(f.audio, { mid: y.mid, high: y.high }); return f; };
  p.play('breakdown', 24, 0, { len: 164, dropAhead: 200 });
  let was = written(p);
  assert.ok(was > 0 && was < 0.5, 'begun: ' + was.toFixed(2));
  for (let turn = 0; turn < 8; turn++) p.play('breakdown', 4, 0, { into: 20, len: 164, dropAhead: 176, each: function () {
    const w = written(p), told_ = (p.scene as unknown as { told: Story }).told;
    assert.ok(w >= was - 1e-9, w + ' after ' + was); assert.ok(w <= penMost(told_) / STROKES + 1e-6, 'more than the story allows: ' + w); was = w;
  } });
});

test('Rain Window: by ear alone the fire takes the beat, few kicks as are heard; a deck that takes over leaves what is written; a cue back to the groove has a clean glass', function () {
  const p = new Player(140), frame = p.frame.bind(p); let on = 0, off = 0;
  p.frame = function (s, dt) { const f = frame(s, dt); Object.assign(f.audio, { onKick: false, kick: 0 }); return f; };
  p.play('groove', 40, 0, { mic: true, len: 64, each: function () { const ph = p.beat % 1, f = (inside(p.scene).w.uFire.value as THREE.Vector3).x; if (ph > 0.15 && ph < 0.4) on += f; else if (ph > 0.75) off += f; } });
  assert.ok(on > 1.2 * off, 'brighter after the beat: ' + (on / off).toFixed(2));
  const q = new Player(140);
  q.play('breakdown', 11, 0, { mic: true, len: 64 });
  const was = written(q);
  assert.ok(was > 0.2 && was < 1);
  q.play('breakdown', 6, 0, { into: 3, len: 164, dropAhead: 190, each: function () { assert.ok(written(q) >= was - 1e-9, 'taken back'); } });
  assert.equal((inside(q.scene).glass.uWord.value as THREE.Vector4).y, 1, 'and as clear');
  q.play('build', 30, 0, { len: 32, dropAhead: 32 });
  assert.equal(written(q), 1);
  q.play('groove', 16, 0, { into: 10, len: 64, dropAhead: 240 });
  assert.equal(written(q), 0, 'cued back to the groove');
});

// ---- One pixel that is no number is, through the mipmaps and the bloom, a black picture
test('Rain Window: no shader can hand out a pixel that is no number: what a triangle gives a pixel is taken inside it, and no power is taken of a hair under 0', function () {
  const scene = new RainWindow(), all = new Set<THREE.ShaderMaterial>();
  [scene.scene as THREE.Object3D].concat(scene.passScenes()).forEach(function (o) { o.traverse(function (q) { const m = (q as THREE.Mesh).material; if (m instanceof THREE.ShaderMaterial) all.add(m); }); });
  assert.ok(all.size > 40, all.size + ' materials');
  let handed = 0;
  all.forEach(function (m) {
    for (const glsl of [m.vertexShader, m.fragmentShader]) {
      const code = glsl.replace(GLSL_COMMON, '').replace(/\/\/.*|\/\*[^]*?\*\//g, ''), loose = code.match(/(?<!centroid )\bvarying\b[^;]*;/), twice = code.match(/centroid\s+centroid/), bare = code.match(/\bpow\(\s*1\.0 - [^;]{0,40}/);
      handed += (code.match(/centroid varying/g) || []).length;
      assert.equal(loose && !/^varying vec2 vUv;$/.test(loose[0]) ? loose[0] : null, null, 'taken at the pixel\'s middle, maybe outside the triangle');
      assert.equal(twice, null);
      assert.equal(bare ? bare[0] : null, null, 'edgeOn() has an answer where rounding makes the cosine more than 1');
    }
  });
  assert.ok(handed > 80, handed + ' declarations');
});

/** What a call hands over, one by one: `code` from its opening bracket on. */
function handedTo(code: string, from: number): string[] {
  const out: string[] = [];
  let depth = 0, one = '';
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === ')' && depth === 1) break;
    if (c === ',' && depth === 1) { out.push(one.trim()); one = ''; continue; }
    if (c === '(') depth++; else if (c === ')') depth--;
    if (i > from) one += c;
  }
  return out.concat(one.trim());
}
/** `code` from `from` to the end of the block that lies in. */
function blockFrom(code: string, from: number): string {
  let i = from;
  for (let depth = 0; i < code.length && depth >= 0; i++) depth += code[i] === '{' ? 1 : code[i] === '}' ? -1 : 0;
  return code.slice(from, i);
}
/** What plain normalize() may be given without a number in it: its name, how it is made, and why it is never (0, 0, 0). */
const HAS_LENGTH: Array<[string, RegExp, string]> = [
  ['KEY', /const vec3 KEY = vec3\(-0\.42, /, 'numbers: where the light on the storm\'s clouds comes from'],
  ['uK[i].xy', /uniform vec4 uK\[WAVES\]/, 'a wave of the lake: whole numbers, never both 0 (counted below)'],
  ['k', /vec2 k = uK\[i\]\.xy \* k1, u = normalize\(k\)/, 'the same wave, by the metre'],
];
test('Rain Window: no shader calls normalize(), or divides by a length, where that can be 0: a number stands in the vector, or it goes through unit(), or it is on a short list', function () {
  const scene = new RainWindow(), all = new Set<THREE.ShaderMaterial>(), sure = new Set<string>(), open = new Set<string>(), used = new Set<string>();
  [scene.scene as THREE.Object3D].concat(scene.passScenes()).forEach(function (o) { o.traverse(function (q) { const m = (q as THREE.Mesh).material; if (m instanceof THREE.ShaderMaterial) all.add(m); }); });
  let waves = 0;
  all.forEach(function (m) {
    for (const glsl of [m.vertexShader, m.fragmentShader]) {
      const code = glsl.replace(/\/\/.*|\/\*[^]*?\*\//g, '');
      for (const hit of code.matchAll(/\bnormalize\s*(?=\()/g)) {
        const what = handedTo(code, hit.index! + hit[0].length).join(', '), known = HAS_LENGTH.find(function (k) { return k[0] === what && k[1].test(code); });
        // vec3(anything, anything, -1.0): one of its numbers is written down, and is not 0 (one vector, not a sum of two)
        const parts = /^vec[23]\(/.test(what) ? handedTo(what, 4) : [], bare = function (t: string): string { return t.replace(/\s/g, ''); };
        const written = bare(what.slice(5)) === bare(parts.join(',') + ')') && parts.some(function (n) { return /^-?\d+\.\d*$/.test(n) && Number(n) !== 0; });
        if (known) used.add(known[0]); else (written ? sure : open).add('normalize(' + what + ')');
      }
      // the same by hand: v / length(v), v * inversesqrt(dot(v, v)), and float l = length(v); v / l
      for (const hit of code.matchAll(/(\/\s*(length|distance)|(\/\s*|inverse)sqrt\(\s*dot)\([^;]*/g)) open.add(hit[0]);
      for (const hit of code.matchAll(/\b(\w+)\s*=\s*(length|distance)\(/g)) {
        const by = blockFrom(code, hit.index!).match(new RegExp('[^;]{0,30}/\\s*' + hit[1] + '\\b[^;]{0,20}'));
        if (by) open.add(hit[0] + '...: ' + by[0].trim());
      }
    }
    if (m.uniforms.uK) (m.uniforms.uK.value as THREE.Vector4[]).slice(0, m.uniforms.uCount.value as number).forEach(function (k) { waves++; assert.ok(Number.isInteger(k.x) && Number.isInteger(k.y) && (k.x || k.y), 'a wave of the lake: ' + k.x + ', ' + k.y); });
  });
  assert.deepEqual([...open], [], 'unit() has an answer for a vector of length 0 too');
  assert.ok(sure.size > 10 && waves > 100, sure.size + ' vectors with a number in them, ' + waves + ' waves');
  assert.equal(used.size, HAS_LENGTH.length, 'and the list holds nothing the shaders do not: ' + [...used]);
});
test('Rain Window: every stretch of a flying piece\'s broken edge knows which way is outwards: its shader takes the edge\'s light from that', function () {
  const g = pieceGeometry(fracture()).flying, kind = g.getAttribute('position'), out = g.getAttribute('aOut');
  let edges = 0, least = Infinity;
  for (let i = 0; i < kind.count; i++) if (kind.getZ(i) === 1) { edges++; least = Math.min(least, Math.hypot(out.getX(i), out.getY(i))); }
  assert.ok(edges > 4000, edges + ' corners of edges');
  assert.ok(least > 0.5, 'the shortest: ' + least);
});

// ---- The files it is made of
const FILES = 'live/rain-window/';
test('Rain Window: every file it asks for is there, is credited with its source and its licence, and all of them together stay under 25 MB', function () {
  const asked = (new RainWindow() as unknown as Parts).stock.files, there = fs.readdirSync(FILES).filter(function (f) { return f !== 'CREDITS.md'; }), credits = fs.readFileSync(FILES + 'CREDITS.md', 'utf8').split('\n');
  assert.ok(asked.length > 10);
  asked.forEach(function (f) { assert.ok(there.includes(f), f + ' is asked for and not there'); });
  there.forEach(function (f) {
    assert.ok(asked.includes(f), f + ' is there and nobody asks for it');
    const row = credits.filter(function (l) { return l.startsWith('|') && l.includes('`' + f + '`'); });
    assert.equal(row.length, 1, f + ' has its row in CREDITS.md');
    assert.ok(/https:\/\/\S+/.test(row[0]) && /CC0|public domain/i.test(row[0]), f + ': its source and its licence');
  });
  const bytes = there.reduce(function (n, f) { return n + fs.statSync(FILES + f).size; }, 0);
  assert.ok(bytes < 25e6, (bytes / 1e6).toFixed(1) + ' MB');
});
test('Rain Window: a file that cannot be had at first is asked for again; one that never comes fails the load and is named', async function () {
  const waits: number[] = [], tries: { [url: string]: number } = {}, s = new Stock();
  s.picture('a.webp'); s.model('b.gz', function () { /* */ });
  const get = function (fail: (url: string, n: number) => boolean): (url: string) => Promise<Blob> {
    return function (url) { tries[url] = (tries[url] || 0) + 1; return fail(url, tries[url]) ? Promise.reject(new Error('404')) : Promise.resolve(new Blob([])); };
  };
  // (node has no createImageBitmap: a picture that came stands for itself)
  const g = globalThis as unknown as { createImageBitmap?: unknown };
  g.createImageBitmap = function () { return Promise.resolve({ width: 1, height: 1 }); };
  try {
    await assert.rejects(s.load(get(function (url, n) { return url.endsWith('b.gz') || n < 3; }), function (sec) { waits.push(sec); return Promise.resolve(); }), /b\.gz could not be had/);
  } finally { delete g.createImageBitmap; }
  assert.deepEqual(Object.keys(tries).map(function (u) { return tries[u]; }), [3, 3]);
  assert.deepEqual(waits.slice().sort(), [1, 1, 4, 4], 'it waits before it asks again');
});

test('Rain Window: past the first drop without its bang (a cue into the peak, a deck that takes over there) the word goes from the clouds to the glass in many frames, not in one', function () {
  for (const [from, mic] of [['groove', false], ['intro', false], ['breakdown', false], ['groove', true]] as Array<[Chapter, boolean]>) for (const to of ['peak', 'breakdown', 'groove'] as Chapter[]) {
    const p = new Player(150), what = from + (mic ? ' by ear' : '') + ' to the first ' + to + ' after the drop';
    p.play(from, 12, 0, { into: 1, len: 164, dropAhead: 200, mic });
    let was = written(p), cloud = inside(p.scene).uCloudWord.value.w, step = 0, fall = 0;
    assert.ok(was < 0.2, what + ': hardly begun');
    p.play(to, 6, 1, { into: 20, len: 64, dropAhead: 120, each: function () {
      const w = written(p), c = inside(p.scene).uCloudWord.value.w;
      step = Math.max(step, w - was); fall = Math.max(fall, cloud - c); was = w; cloud = c;
    } });
    assert.equal(was, 1, what + ': and then it is whole');
    assert.ok(step < 0.1, what + ': in one frame ' + step.toFixed(2) + ' of the word');
    assert.ok(fall < 0.06, what + ': the word in the clouds goes in one frame: ' + fall.toFixed(2));
  }
});

test('Rain Window: up in the storm the stabs change nothing: in its eye the lightning is its own, as bright as ever', function () {
  const bpm = 150, fly = function (stabs: boolean): number[][] {
    const p = new Player(bpm), y = new Synth(stabs ? faster(bpm) : []), frame = p.frame.bind(p), out: number[][] = [];
    p.frame = function (s, dt) { y.step(DT); const f = frame(s, dt); Object.assign(f.audio, { mid: y.mid, high: y.high }); return f; };
    p.beat = 0;
    for (const chapter of ['breakdown', 'build'] as Chapter[]) p.play(chapter, 64, 3, { len: 64, each: function () { out.push(v4(p.scene, 'uBolt').toArray().concat(inside(p.scene).uCloudWord.value.toArray())); } });
    return out;
  };
  const sung = fly(true), still = fly(false);
  assert.deepEqual(sung, still);
  // the strikes strikeFor asks for, from the eye's first phrase on
  let up = false, last = 0, hits = 0, first = -1, most = 0;
  still.slice(0, still.length / 2).forEach(function (q, i) { const w = q[3]; if (w > last + 1e-6 && !up) { up = true; hits++; if (first < 0) first = i * DT * bpm / 60; } else if (w < last) up = false; most = Math.max(most, w); last = w; });
  assert.ok(hits === 4 && first < 16, 'one in each phrase of the eye: ' + hits + ', the first at beat ' + first.toFixed(1));
  assert.ok(most > 0.3, 'as bright as ever: ' + most.toFixed(2));
});

test('Rain Window: the bolt in which the window breaks is as bright as its flash asks, not more', function () {
  const p = new Player(150), light = function (): number { const g = (p.scene as unknown as { boltGeo: THREE.BufferGeometry }).boltGeo.getAttribute('aHow'); let m = 0; for (let i = 0; i < 48; i++) m = Math.max(m, g.getY(i)); return m; };
  p.play('build', 16, 2, { dropAhead: 0.5 });
  let most = 0;
  p.play('drop', 2, 3, { len: 16, each: function () { most = Math.max(most, light() / Math.exp(-inside(p.scene).struck * 7)); } });
  const gain = (p.scene as unknown as { strike: { gain: number } }).strike.gain;
  assert.ok(gain > 0.5 && Math.abs(most - gain) < 0.01, 'asked for ' + gain + ': ' + most.toFixed(3));
});

// ---- What the reads of the scene found
test('Rain Window: the word drips on the music\'s beat, wherever between two beats the scene came in', function () {
  for (const [chapter, every] of [['breakdown', 2], ['build', 4]] as Array<[Chapter, number]>) for (const start of [100.5, 100, 99.9]) {
    const p = new Player(120), on: number[] = [], w = inside(p.scene).water, drip = w.drip.bind(w);
    p.beat = start;
    w.drip = function (strokes, hand) { on.push(p.beat); drip(strokes, hand); };
    p.play(chapter, 40, 0, { into: 90, len: 164, dropAhead: 60 });
    assert.ok(on.length >= 38 / every, chapter + ' from ' + start + ': ' + on.length + ' in 40 beats');
    on.forEach(function (b, i) { assert.ok(b % 1 < 2 * DT * 2, chapter + ' from ' + start + ': one begins at beat ' + b.toFixed(3)); if (i) assert.equal(Math.floor(b) - Math.floor(on[i - 1]), every); });
  }
});

test('Rain Window: a crack\'s step is not lost where the deck tells the chapter late in its first beat, or a beat is not told at all', function () {
  const crack = function (p: Player): number { return v4(p.scene, 'uAloft').z; };
  for (const late of [0, 0.1, 0.166, 0.2]) {   // (the page's clock confirms a chapter some 70 ms after its line)
    const p = new Player(150); p.beat = 96;
    p.play('breakdown', 16 + late, 2, { len: 16, dropAhead: 16 });
    const was = crack(p);
    while (p.beat < 112.4) p.step(told('build', p.beat - 112, 16, 2, { dropAhead: 128 - p.beat }));
    assert.ok(crack(p) > was + 0.02, 'told ' + late + ' of a beat late: the first beat has its step: ' + crack(p).toFixed(3) + ' after ' + was.toFixed(3));
  }
  const p = new Player(150), frame = p.frame.bind(p); p.beat = 112;
  p.frame = function (s, dt) { const f = frame(s, dt); if (Math.floor(p.beat) === 118) f.audio.onBeat = false; return f; };
  p.play('build', 6, 2, { len: 16, dropAhead: 16 });
  const was = crack(p);
  p.play('build', 0.5, 2, { into: 6, len: 16, dropAhead: 10 });
  assert.ok(crack(p) > was + 0.02, 'a beat nobody told of: ' + crack(p).toFixed(3) + ' after ' + was.toFixed(3));
});

test('Rain Window: a window that is hardly cracked yet cracks through before it breaks, and that within a tenth of a second of the hit', function () {
  for (const beats of [1, 2, 4]) {
    const p = new Player(150);
    p.play('breakdown', 16, 2, { mic: true }); p.play('build', beats, 2, { len: 16, mic: true });
    const at = v4(p.scene, 'uAloft').z, seen: number[] = [];
    assert.ok(at < 0.6, 'hardly cracked: ' + at.toFixed(2));
    let broke = -1, last = at;
    p.play('drop', 1, 3, { len: 16, mic: true, each: function () {
      const u = v4(p.scene, 'uAloft');
      if (broke < 0 && u.w === 0) { broke = p.time; assert.ok(last > 0.8, 'the cracks are through as it breaks: ' + last.toFixed(2)); }
      if (broke < 0) { assert.ok(!inside(p.scene).shards.visible, 'no piece flies while it stands'); assert.ok(u.z >= last - 1e-9); last = u.z; seen.push(p.time); } else assert.ok(inside(p.scene).shards.visible);
    } });
    assert.ok(broke > 0 && seen.length >= 3 && seen.length * DT < 0.1, beats + ' beats: it stands for ' + seen.length + ' frames');
  }
});

test('Rain Window: while the third drop is ahead no crack heals, not on a cue back either; and a cue into the middle of that drop goes through the window, not past it', function () {
  const p = new Player(150);
  p.play('build', 14, 2, { len: 16, dropAhead: 16 });
  let was = v4(p.scene, 'uAloft').z;
  assert.ok(was > 0.8);
  p.play('build', 6, 2, { into: 1, len: 16, dropAhead: 15, each: function () { const z = v4(p.scene, 'uAloft').z; assert.ok(z >= was - 1e-9, z + ' after ' + was); was = z; } });
  for (const into of [2, 6, 12]) {
    const q = new Player(150);
    q.play('peak', 8, 2, { into: 20, len: 56, dropAhead: 60 });
    let last = 0, first = 0, at = 0;
    q.play('drop', 1.5, 3, { into, len: 16, each: function () { const z = inside(q.scene).at.z; if (at++ === 0) assert.ok(z > 3, into + ' beats in: we stand before the glass: ' + z.toFixed(1)); else first = Math.max(first, last - z); last = z; } });
    assert.ok(first < 2.5, into + ' beats in: and are not outside in one frame: ' + first.toFixed(1));
    assert.ok(inside(q.scene).shards.visible && inside(q.scene).broke < 1.5 * 0.4 + 0.02, 'and the pieces fly: ' + inside(q.scene).broke.toFixed(2));
  }
});

test('Rain Window: up in the storm nothing that stands on the ground is drawn, the tree neither; down there, before and after, it is', function () {
  const p = new Player(150), parts = p.scene as unknown as { tree: { outside: THREE.Object3D[] }; land: { outside: THREE.Object3D[] }; lake: { outside: THREE.Object3D[] } };
  const drawn = function (): number[] { return [parts.tree, parts.land, parts.lake].map(function (q) { return q.outside.filter(function (o) { return o.visible; }).length; }); };
  p.play('groove', 1, 0, { into: 8, len: 64, dropAhead: 200 });
  const ground = drawn();
  assert.ok(ground.every(function (n) { return n > 0; }), 'on the ground: ' + ground);
  p.play('build', 16, 2, { dropAhead: 0.5 }); p.play('drop', 16, 3, { len: 16 });
  assert.deepEqual(drawn(), [0, 0, 0], 'the clouds have closed');
  p.play('peak', 8, 3, { len: 64 });
  assert.deepEqual(drawn(), [0, 0, 0]);
  p.play('groove', 12, 0, { len: 64, dropAhead: 200 });
  assert.ok(drawn().every(function (n) { return n > 0; }) && drawn()[0] === ground[0], 'cued back: ' + drawn());   // (how much of the grass is drawn hangs on where we stand)
  const q = new Player(150), of = q.scene as unknown as typeof parts;
  q.play('intro', 4, 0, { len: 32 });
  assert.ok(of.tree.outside.every(function (o) { return !o.visible; }), 'an intro begins in the clouds');
  q.play('intro', 27, 0, { into: 4, len: 32 });
  assert.ok(of.tree.outside.some(function (o) { return o.visible; }), 'and comes down');
});
