// Rain Window's story in its order, told on made-up tracks through the scene's own camera and what it hands to its shaders:
//  - the way in is one move: in the storm's clouds, down out of them, over the lake, back until we are behind the window;
//  - until the reveal nothing that stands on the sill is in the picture: not the photograph, not a cup, not the pot;
//  - the first breakdown: the whole window, to where the finger writes, with it; its build is one smooth move into the word;
//  - a hand comes on the glass once the word is whole, and the mist takes it after the first drop;
//  - the first drop is the storm's: a flash on the hit, and lightning through its peak; the third one comes in a flash too;
//  - the second round is the reveal: the cups and the pot, then the photograph, then the ray that finds it, and better and
//    better weather; the second drop is the sun's; at the third we go out through the window and up, faster and faster.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Chapter } from '../src/visualizer/story';
import { dayFor } from '../src/visualizer/scenes/rain-window';
import { BAR, LAKE, POST, shoreAt, WIN, WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';
import { CUPS } from '../src/visualizer/scenes/rain-window/indoors';
import { fewBeats, PHOTO_AT, TEA_AT } from '../src/visualizer/scenes/rain-window/way';
import { strokeTexture } from '../src/visualizer/scenes/rain-window/writing';
import { begins, dry, faster, Gait, inside, length, ONE_ROUND, Part, Player, seen, show, Showing, standing, Thing, THREE_ROUNDS, v4, wordIn, written } from './rain-window-player';

/** One scene for the whole file: enter() makes it a fresh one each time. */
const SCENE = dry(), LOOKS = new THREE.Vector3();
const PRIVATE = SCENE as unknown as { outside: THREE.PerspectiveCamera; reveal: number; from: number | undefined; glass: { uHand: { value: number } } };
const hand = function (): number { return PRIVATE.glass.uHand.value; };
const EARS = [false, true];
const by = function (ear?: boolean): string { return ear ? ', by ear' : ', by the decks'; };

/** Made-up tracks of every shape: long and short breakdowns, none, no groove, no build, one drop only. */
const SHORT: Part[] = [['intro', 16], ['groove', 32], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 32], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 32]];
const LONG_REVEAL: Part[] = [['intro', 16], ['groove', 24], ['breakdown', 40], ['build', 16], ['drop', 16], ['peak', 56], ['breakdown', 80], ['build', 32], ['drop', 16], ['peak', 48]];
const NO_GROOVE: Part[] = [['intro', 32], ['breakdown', 72], ['build', 32], ['drop', 16], ['peak', 32], ['breakdown', 48], ['build', 32], ['drop', 16], ['peak', 48]];
const NO_BREAKDOWN: Part[] = [['intro', 16], ['groove', 48], ['build', 32], ['drop', 16], ['peak', 48], ['build', 32], ['drop', 16], ['peak', 48]];
const NO_BUILD: Part[] = [['intro', 32], ['groove', 32], ['breakdown', 48], ['drop', 16], ['peak', 32], ['breakdown', 64], ['drop', 16], ['peak', 48]];
const DROPS_ONLY: Part[] = [['intro', 32], ['groove', 64], ['drop', 16], ['peak', 48], ['drop', 16], ['peak', 48]];
const STRAIGHT_OUT: Part[] = [['intro', 16], ['groove', 48], ['breakdown', 32], ['build', 32], ['drop', 16], ['outro', 64]];

let SILL: Thing[] = [];
test('Rain Window, the story: what stands on the sill is as large as its files say', async function () {
  SILL = await standing(SCENE);
  assert.deepEqual(SILL.map(function (t) { return t.name; }), ['the photograph', 'a cup', 'the other cup', 'the pot']);
  const LEAST = [[2.8, 0.1, 2.2], [1.4, 0.6, 1.4], [1.4, 0.6, 1.4], [1.7, 1.4, 1.5]];   // (wide, high, deep: a cup on its saucer, the pot with its spout, its handle and its lid)
  SILL.forEach(function (t, i) {
    const b = new THREE.Box3().setFromPoints(t.hull), size = b.getSize(new THREE.Vector3()).toArray();
    assert.ok(size.every(function (x, k) { return x >= LEAST[i][k] && x < LEAST[i][k] * 1.5 + 0.2; }) && Math.abs(b.min.y - WIN[2]) < 0.05, t.name + ': ' + size.map(function (x) { return x.toFixed(2); }).join(' x ') + ', on ' + b.min.y.toFixed(2));
  });
});

test('Rain Window, the story: the way in is one move, in 16 beats or in 32 and the groove after them: in the clouds, down out of them, over the lake, and back into the room, where the first breakdown finds the camera', function () {
  const at: number[][] = [];
  // (an intro of 16 beats has all of it; one of 32 only the half of it that is out there, and the groove has the other: rain-window-way.test.ts has every length)
  for (const [len, groove, ear] of [[16, 48, false], [16, 48, true], [32, 64, false]] as Array<[number, number, boolean]>) {
    const long = len === 32, way = long ? len + groove : len, what = 'an intro of ' + len + ' beats' + by(ear), eye = PRIVATE.outside.position, whole = new Gait(), line = new Gait(), places: number[] = [];
    let low = 99, back = -99, up = 0, away = 0, lake = false, room = false;
    show([['intro', len], ['groove', groove], ['breakdown', 96]], { ear, scene: SCENE, until: way + 16 }, function (s, b) {
      const l = inside(SCENE).look;
      if (b === 0) assert.ok(l.aloft > 0.99 && eye.y > 60 && inside(SCENE).at.z < -5, what + ': it begins in the clouds');
      // (behind the glass we walk as one does, back to the whole window: that is no part of it)
      if (b < way) { whole.see(eye.toArray(), 1 / 60, b.toFixed(2)); low = Math.min(low, eye.y); back = Math.max(back, eye.z); up = Math.max(up, eye.y - low); away = Math.max(away, back - eye.z); }
      if (b > way - 0.5 && b < way + (long ? 0.5 : 16)) line.see(inside(SCENE).at.toArray(), 1 / 60, b.toFixed(2));
      // over the lake: out of the clouds, high over the land and before the window, and what we look at is the water beyond the shore
      if (l.aloft < 0.1 && eye.y > 8 && eye.z < -5) { SCENE.camera.getWorldDirection(LOOKS); const far = (eye.y - LAKE) / Math.max(1e-6, -LOOKS.y); if (-(eye.z + LOOKS.z * far) > shoreAt(eye.x + LOOKS.x * far)) lake = true; }
      if (b > 0.97 * way && b < way && inside(SCENE).at.z > 3 && l.aloft < 0.01) room = true;
      if (!long) while (places.length < 20 && s.chapter === 'intro' && s.p >= places.length / 20) places.push(eye.z);
    });
    assert.ok(lake, what + ': it comes by over the lake');
    assert.ok(room, what + ': it ends in the room');
    assert.ok(up < 0.02 && away < 0.02, what + ': it only goes down, by ' + up.toFixed(3) + ' m up again, and only back, by ' + away.toFixed(3) + ' m out again');
    assert.ok(whole.jerk < 0.05, what + ': no jerk: its speed changes by ' + (100 * whole.jerk).toFixed(1) + ' percent in the frame at beat ' + whole.when);
    assert.ok(line.step < 0.25 && line.top < 2, what + ': into what comes next without a jump: ' + line.top.toFixed(2) + ' a second at most, ' + line.step.toFixed(2) + ' more in the frame at beat ' + line.when);
    if (!long) at.push(places);
  }
  assert.ok(at.length === 2 && at[0].length === 20 && at[1].length === 20);
  at[1].forEach(function (z, i) { assert.ok(Math.abs(z - at[0][i]) < 1.5, 'told by its share alone: by ear at ' + i / 20 + ' it is ' + z.toFixed(1) + ' m from the window, and by the decks ' + at[0][i].toFixed(1)); });
});

test('Rain Window, the story: until the reveal nothing that stands on the sill is in the picture, in no frame', function () {
  const TRACKS: Array<[string, Part[]]> = [['three rounds', THREE_ROUNDS], ['short breakdowns', SHORT], ['a breakdown of 40', LONG_REVEAL], ['no groove', NO_GROOVE], ['no breakdown', NO_BREAKDOWN], ['no build', NO_BUILD], ['nothing but drops', DROPS_ONLY], ['one drop', ONE_ROUND]];
  const found = new Set<string>();
  let frames = 0, room = 0;
  for (const [name, track] of TRACKS) for (const ear of EARS) for (const wide of [16 / 9, 4 / 3]) for (const clock of [0, 13, 26]) {   // (the camera sways with the weather's clock)
    const most = SILL.map(function () { return 0; }), at = SILL.map(function () { return ''; }), end = length(track);
    let over = false;
    show(track, { ear, wide, clock, scene: SCENE, fps: 30, until: end }, function (s) {
      over = over || (s.drops > 0 && s.chapter !== 'drop' && PRIVATE.reveal > 0) || s.drops > 1;
      if (over) return;
      frames++; if (inside(SCENE).at.z > 3) room++;
      SILL.forEach(function (t, i) { const k = seen(SCENE.camera, t); if (k > most[i]) { most[i] = k; at[i] = s.chapter + ' ' + s.drops + ', beat ' + s.beatsIn.toFixed(1); } });
    });
    SILL.forEach(function (t, i) { if (most[i] > 0) found.add(name + by(ear) + (wide > 1.5 ? ', 16:9: ' : ', 4:3: ') + (100 * most[i]).toFixed(1) + ' percent of ' + t.name + ' in the ' + at[i]); });
  }
  assert.ok(room > 0.7 * frames && frames > 100000, room + ' of ' + frames + ' frames are in the room');
  assert.deepEqual([...found], []);
});

/** Where on the glass the finger is, by how much of the word is written (writing.ts has it in its texture). */
const FINGER = (function (): THREE.Vector3[] {
  const t = strokeTexture().image as unknown as { data: Uint16Array; width: number; height: number }, half = THREE.DataUtils.fromHalfFloat, sum = Array.from({ length: 300 }, function () { return [0, 0, 0]; }), last = new THREE.Vector3();
  for (let i = 0; i < t.width * t.height; i++) {
    if (half(t.data[i * 4]) >= 0) continue;                                 // (beside the strokes)
    const q = sum[Math.min(299, Math.floor(half(t.data[i * 4 + 1]) * 300))];
    q[0] += ((i % t.width) + 0.5) / t.width - 0.5; q[1] += (Math.floor(i / t.width) + 0.5) / t.height - 0.5; q[2]++;
  }
  return sum.map(function (q) { if (q[2]) last.set(q[0] / q[2] * 1280 / 600 * WORD_W, WORD_Y + q[1] / q[2] * 320 / 600 * WORD_W, 0); return last.clone(); });
})();

test('Rain Window, the story: the first breakdown goes back to the whole window, to where the finger writes, and with it; no step of it is a jump, however long it is; and there is no sun in it', function () {
  assert.ok(FINGER[2].x < -2 && FINGER[298].x > 1.5, 'the finger goes from the left to the right');
  for (const len of [16, 24, 32, 48, 96, 160]) for (const ear of EARS) for (const bpm of len === 32 ? [120, 174] : [140]) {
    const what = 'a breakdown of ' + len + by(ear) + ', ' + bpm, before = 24, from = 16 + 48, eye = new Gait(), aim = new Gait(), look = new THREE.Vector3(), q = new THREE.Vector3();
    let groove = 0, wide = 0, whole = 0, first = -1, near = 99, off = 0, when = '';
    show([['intro', 16], ['groove', 48], ['breakdown', len], ['build', 32], ['drop', 16]], { ear, bpm, scene: SCENE, from: from - before, until: from + len, stabs: faster(bpm).map(function (s) { return s + before * 60 / bpm; }) }, function (s, b, p) {
      const z = inside(SCENE).at.z, l = inside(SCENE).look, w = written(p);
      if (s.chapter === 'groove') { groove = z; return; }
      eye.see(inside(SCENE).at.toArray(), 1 / 60, s.beatsIn.toFixed(2)); aim.see(SCENE.camera.getWorldDirection(look).toArray(), 1 / 60, s.beatsIn.toFixed(2));
      assert.ok(l.sun < 0.001 && l.ray < 0.001 && l.rain > 0.4 && l.wind > 0.3 && l.day < 0.2, what + ': fog, wind and rain at beat ' + s.beatsIn.toFixed(1) + ': sun ' + l.sun.toFixed(2) + ', rain ' + l.rain.toFixed(2) + ', day ' + l.day.toFixed(2));
      // (by ear the breakdown is noticed late, and the finger does not wait for the whole window: there it is looked for on all of the way back from it)
      if (first < 0 || ear) {
        wide = Math.max(wide, z);
        if ([-POST, POST].every(function (x) { q.set(x, BAR, 0).project(SCENE.camera); return Math.abs(q.x) < 0.9 && Math.abs(q.y) < 0.95; })) whole++;
        if (w > 0 && first < 0) first = s.beatsIn;
      }
      if (w >= 0.3 && near === 99) near = z;
      if (w > 0 && w < 1) { q.copy(FINGER[Math.min(299, Math.floor(w * 300))]).project(SCENE.camera); const k = Math.max(Math.abs(q.x), Math.abs(q.y)); if (k > off) { off = k; when = s.beatsIn.toFixed(1); } }
    });
    assert.ok(first > 0 && off < 0.85, what + ': the finger is well in the picture all the way: at beat ' + when + ' ' + off.toFixed(2) + ' of the way to its edge');
    if (len >= 96) assert.ok(wide > groove + 2.5 && whole > 30, what + ': back to the whole window: from ' + groove.toFixed(1) + ' to ' + wide.toFixed(1) + ', its posts and its bar are in the picture for ' + whole + ' frames');
    // (nobody hurries there: the first strokes are written while we come nearer)
    if (len >= 160 && !ear) assert.ok(near < 6, what + ': close to the glass before a third of the word is written: at ' + near.toFixed(1));
    assert.ok(eye.jerk < 0.1 && aim.jerk < 0.1, what + ': in one frame its speed changes by ' + (100 * eye.jerk).toFixed(0) + ' percent of the most it has (beat ' + eye.when + '), how fast it turns by ' + (100 * aim.jerk).toFixed(0) + ' (beat ' + aim.when + ')');
  }
});

test('Rain Window, the story: the build is one smooth move into the word: no jump of place, direction or speed from before it until long after the drop, and on the drop\'s first frame the word is as wide as the picture', function () {
  const TRACKS: Array<[string, Part[]]> = [];
  for (const [calm, build] of [[128, 32], [72, 64], [40, 16], [24, 16], [16, 16], [40, 8]]) TRACKS.push(['a breakdown of ' + calm + ' and a build of ' + build, [['intro', 16], ['groove', 32], ['breakdown', calm], ['build', build], ['drop', 16], ['peak', 32]]]);
  TRACKS.push(['no breakdown', NO_BREAKDOWN], ['no build', NO_BUILD]);
  for (const [name, track] of TRACKS) for (const ear of EARS) for (const bpm of [124, 150, 174]) {
    const what = name + by(ear) + ', ' + bpm, drop = begins(track, 'drop'), last = track[track.findIndex(function (q) { return q[0] === 'drop'; }) - 1], begin = drop - last[1], built = last[0] === 'build';
    // (by ear a build of eight beats is over before the walk is: the word comes up to the picture's very edge, and the drop takes what is left of the way faster. It is a slow walk, a unit and a half a second at most, and the change is a sixth of that)
    const over = built && ear && last[1] < 16, jerk = over ? 0.16 : built ? 0.1 : 0.25, edge = over ? 1 : 0.99;
    const eye = new Gait(), aim = new Gait(), look = new THREE.Vector3();
    let near = 99, out = 0, on = 0;
    show(track, { ear, bpm, scene: SCENE, from: Math.max(0, drop - 200), until: drop + 16, stabs: faster(bpm) }, function (s, b, p) {
      if (b < (built ? begin : drop) - 16) return;
      const z = inside(SCENE).at.z, w = wordIn(SCENE);
      eye.see(inside(SCENE).at.toArray(), 1 / 60, s.chapter + ' ' + s.beatsIn.toFixed(2)); aim.see(SCENE.camera.getWorldDirection(look).toArray(), 1 / 60, s.chapter + ' ' + s.beatsIn.toFixed(2));
      if (s.chapter === 'build' && s.p > 0.3) { near = Math.min(near, z); out = Math.max(out, z - near); }
      if (s.chapter === 'drop' && on++ === (built ? 0 : Math.ceil(60 * 60 / bpm * 2))) {   // (without a build it is the hit that takes us there, within two beats)
        assert.ok((w.right - w.left) / 2 > 0.75, what + ': the word takes ' + (50 * (w.right - w.left)).toFixed(0) + ' percent of the picture\'s width');
        assert.ok(w.left > -edge && w.right < edge && w.y < 0.9, what + ': all of it is in the picture: from ' + w.left.toFixed(2) + ' to ' + w.right.toFixed(2));
        assert.equal(written(p), 1, what + ': the whole word');
      }
    });
    assert.ok(on > 100);
    if (built) show(track, { ear, bpm, scene: SCENE, from: drop, until: drop + 0.01, clock: drop }, function () { const w = wordIn(SCENE); assert.ok((w.right - w.left) / 2 > 0.75 && w.left > -0.99 && w.right < 0.99, what + ': and on a cue straight onto it: from ' + w.left.toFixed(2) + ' to ' + w.right.toFixed(2)); });
    assert.ok(out < 0.15, what + ': the build only goes nearer: ' + out.toFixed(2) + ' back');
    // (a build of a few beats, and the hit where there is none, pull harder: still over many frames)
    assert.ok(!over || eye.top < 1.7, what + ': a slow walk: ' + eye.top.toFixed(2) + ' a second');
    assert.ok(eye.jerk < jerk && aim.jerk < jerk, what + ': in one frame its speed changes by ' + (100 * eye.jerk).toFixed(0) + ' percent of the most it has (' + eye.when + '), how fast it turns by ' + (100 * aim.jerk).toFixed(0) + ' (' + aim.when + ')');
  }
});

test('Rain Window, the story: a hand comes slowly on the glass once the word is whole, is there before the first drop, and the mist takes it back after it, at any tempo and any frame rate', function () {
  const TRACKS: Array<[string, Part[]]> = [['three rounds', THREE_ROUNDS], ['short breakdowns', SHORT], ['a breakdown of 40', LONG_REVEAL], ['no groove', NO_GROOVE], ['no breakdown', NO_BREAKDOWN], ['no build', NO_BUILD]];
  for (const [name, track] of TRACKS) for (const ear of EARS) for (const [bpm, fps] of [[118, 60], [140, 60], [174, 60], [128, 120], [150, 30]]) for (const stabs of [false, true]) {
    const what = name + by(ear) + ', ' + bpm + ' at ' + fps + ' frames' + (stabs ? ', stabs' : ''), drop = begins(track, 'drop'), first = track.findIndex(function (q) { return q[0] === 'breakdown' || q[0] === 'build'; }), from = begins(track, track[first][0]) - 8;
    let whole = -1, last = 0, before = 0, jump = 0, gone = -1, came = 0, begun = -1;
    show(track, { ear, bpm, fps, scene: SCENE, from, until: drop + 40, stabs: stabs ? faster(bpm) : [] }, function (_s, b, p) {
      const h = hand(), w = written(p);
      if (w < 1) assert.equal(h, 0, what + ': none while the finger writes');
      if (whole < 0 && w === 1) whole = b;
      if (begun < 0 && h > 0) begun = b;
      if (b < drop) { assert.ok(h >= last, what + ': it does not go again'); jump = Math.max(jump, h - last); before = h; if (last < 1 && h === 1) came = b; }
      else if (h === 0 && gone < 0) gone = b - drop; else if (b > drop + 0.1) { assert.ok(h <= last, what + ': after the drop it only goes'); jump = Math.max(jump, last - h); }
      last = h;
    });
    if (drop - whole >= 6) { assert.ok(begun - whole < 1, what + ': it begins to come once the word is whole, not ' + (begun - whole).toFixed(1) + ' beats later'); assert.equal(before, 1, what + ': the word is whole ' + (drop - whole).toFixed(1) + ' beats before the drop, and of the hand there is ' + before.toFixed(2)); assert.ok(came - whole > 2, what + ': it comes slowly, in ' + (came - whole).toFixed(1) + ' beats'); }
    assert.ok(jump < 0.4 * (60 / fps) * 60 / 1000 * bpm / 60, what + ': in one frame ' + jump.toFixed(3));
    assert.ok(gone > 6 && gone < 24, what + ': gone ' + gone.toFixed(1) + ' beats after the drop');
  }
  // a cue straight onto the first drop finds it there; a cue back to before the word finds none, and it comes anew
  const p = show([['drop', 16], ['peak', 32]], { scene: SCENE, until: 0.01 }, function () { assert.equal(hand(), 1, 'a cue onto the first drop'); });
  p.play('drop', 3, 1, { into: 0.1, len: 16 });
  p.play('breakdown', 12, 0, { into: 2, len: 96, dropAhead: 126 });
  assert.equal(hand(), 0, 'cued back to the breakdown');
  p.play('breakdown', 82, 0, { into: 14, len: 96, dropAhead: 114 });
  assert.equal(hand(), 1, 'and there again once the word is');
  p.play('groove', 12, 0, { into: 20, len: 64, dropAhead: 172 });
  assert.equal(hand(), 0, 'cued back to the groove');
  p.play('peak', 2, 1, { into: 20, len: 48, dropAhead: 150 });
  assert.equal(hand(), 0, 'a cue past the drop has none');
});

/** The strikes of a track: when each began, how bright it became, in how many frames. */
interface Hit { b: number; t: number; chapter: Chapter; drops: number; into: number; peak: number; rise: number }
function strikes(track: Part[], o: Showing, each?: Parameters<typeof show>[2]): Hit[] {
  const hits: Hit[] = [];
  let last = 0, up = 0;
  show(track, Object.assign({ scene: SCENE }, o), function (s, b, p) {
    const w = v4(SCENE, 'uBolt').w;
    if (w > last + 1e-6) {
      if (!up) hits.push({ b, t: p.time, chapter: s.chapter, drops: s.drops, into: s.beatsIn, peak: 0, rise: 0 });
      up++; hits[hits.length - 1].peak = w; hits[hits.length - 1].rise = up;
    } else up = 0;
    last = w;
    if (each) each(s, b, p);
  });
  return hits;
}
/** A strike that lights all of the sky; the others are a glow in the clouds. */
const FULL = 0.5;

test('Rain Window, the story: the first drop and the third come in a flash of lightning on the hit, one flash each, whatever struck just before; whole, but where the storm lit the sky less than a second and a half ago', function () {
  const SHAPES: Array<[string, Part[]]> = [['three rounds', THREE_ROUNDS], ['short breakdowns', SHORT.concat([['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 32]])], ['no build', NO_BUILD.concat([['breakdown', 48], ['drop', 16], ['peak', 32]])], ['nothing but drops', DROPS_ONLY.concat([['drop', 16], ['peak', 32]])]];
  for (const [name, track] of SHAPES) for (const n of [1, 3]) for (const ear of EARS) for (const bpm of [124, 150, 174]) for (const late of [-1, 0.3, 0.7, 1.2]) {
    // (the synth's last stab so many seconds before the drop, or none)
    const what = name + by(ear) + ', drop ' + n + ', ' + bpm + ', the last stab ' + late + ' s before', drop = begins(track, 'drop', n), from = drop - 24, end = 24 * 60 / bpm;
    const all = strikes(track, { ear, bpm, from, until: drop + 1.5 * bpm / 60, stabs: late < 0 ? [] : [end - late - 3, end - late] }), near = all.filter(function (h) { return h.b >= drop - 0.001; });
    assert.equal(near.length, 1, what + ': one flash in the first second and a half: ' + near.length);
    assert.ok((near[0].b - drop) * 60 / bpm < 5 / 60 + 1e-6 && near[0].rise <= 5, what + ': on the hit: ' + near[0].into.toFixed(2) + ' beats in, up in ' + near[0].rise + ' frames to ' + near[0].peak.toFixed(2));
    const soon = all.some(function (h) { return h.b < drop - 0.001 && h.peak > FULL && near[0].t - h.t < 1.5; });
    assert.ok(!soon || ear, what + ': the decks know the drop is coming, and the storm has kept away');
    assert.ok(soon ? near[0].peak > 0.25 && near[0].peak < FULL : near[0].peak > FULL, what + ': as bright as it may be: ' + near[0].peak.toFixed(2) + (soon ? ', so soon after another' : ''));
  }
});

test('Rain Window, the story: after the first drop the storm goes on through the whole peak: lightning, at most two strikes of the full sky in any sixteen beats, none close together, and no sun', function () {
  for (const len of [32, 48, 96]) for (const ear of EARS) for (const bpm of [120, 150, 174]) for (const early of [0, 16, 48]) {
    if (ear && len > 48) continue;                     // (by ear alone a long peak has to do for the reveal: from beat 56 on it clears)
    const track: Part[] = [['intro', 16 + early], ['groove', 32], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', len], ['breakdown', 32], ['build', 32], ['drop', 16]], drop = begins(track, 'drop'), end = drop + 16 + len, what = 'a peak of ' + len + by(ear) + ', ' + bpm + ', ' + early + ' beats later';
    const hits = strikes(track, { ear, bpm, from: drop - 16, until: end }, function (s) {
      if (s.drops !== 1) return;
      const l = inside(SCENE).look;
      assert.ok(dayFor(s) < 0.2 && l.day < 0.2 && l.sun < 0.001 && l.ray < 0.001 && l.rain > 0.7, what + ', ' + s.chapter + ' beat ' + s.beatsIn.toFixed(1) + ': the storm: day ' + l.day.toFixed(2) + ', sun ' + l.sun.toFixed(2) + ', rain ' + l.rain.toFixed(2));
    }).filter(function (h) { return h.drops === 1 && h.peak > FULL; });
    for (let b = drop; b < end; b += 16) assert.ok(hits.some(function (h) { return h.b >= b && h.b < b + 16; }), what + ': none in sixteen beats from ' + (b - drop) + ' on');
    hits.forEach(function (h, i) {
      if (i) assert.ok(h.t - hits[i - 1].t > 1.5, what + ': two within ' + (h.t - hits[i - 1].t).toFixed(2) + ' s');
      if (i > 1) assert.ok(h.b - hits[i - 2].b > 15.5, what + ': three from beat ' + (hits[i - 2].b - drop).toFixed(1) + ' to ' + (h.b - drop).toFixed(1));
    });
  }
});

test('Rain Window, the story: the second round is the reveal: the cups and the pot come into the picture, then the photograph, then the ray that finds it, and the weather gets better all the way; on every track', function () {
  // from where it is told, and where it has to be over
  const TRACKS: Array<[string, Part[], boolean[], number, number]> = [
    ['a breakdown of 64', THREE_ROUNDS, EARS, begins(THREE_ROUNDS, 'peak'), begins(THREE_ROUNDS, 'drop', 2)],
    ['a breakdown of 80', LONG_REVEAL, EARS, begins(LONG_REVEAL, 'peak'), begins(LONG_REVEAL, 'drop', 2)],
    ['a breakdown of 16', SHORT, EARS, begins(SHORT, 'peak'), begins(SHORT, 'drop', 2)],
    ['no groove', NO_GROOVE, EARS, 0, begins(NO_GROOVE, 'drop', 2)],
    ['a build straight after the peak', NO_BREAKDOWN, EARS, begins(NO_BREAKDOWN, 'peak'), begins(NO_BREAKDOWN, 'drop', 2)],
    ['one drop', ONE_ROUND, [false], begins(ONE_ROUND, 'peak'), length(ONE_ROUND)],
    ['one drop', [['intro', 16], ['groove', 48], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 128], ['outro', 16]], [true], 128, 288],   // (by ear a peak lasts 128 beats)
    ['one drop and straight out', STRAIGHT_OUT, [false], begins(STRAIGHT_OUT, 'drop'), length(STRAIGHT_OUT)],
  ];
  const wrong: string[] = [];
  for (const [name, track, ears, from, until] of TRACKS) for (const ear of ears) for (const bpm of [124, 150]) for (const clock of [0, 19]) {
    const what = name + by(ear) + ', ' + bpm + (clock ? ', later' : '') + ': ', say = function (ok: boolean, text: string): void { if (!ok) wrong.push(what + text); };
    let tea = -1, photo = -1, ray = -1, there = -1, find = 0, day = -1, beat = Math.floor(from), worse = '', cups = 1, china = 0;
    let corner = 0, when = 0;
    show(track, { ear, bpm, clock, from, until, scene: SCENE }, function (s, b) {
      const r = PRIVATE.reveal, l = inside(SCENE).look, k = SILL.map(function (t) { return seen(SCENE.camera, t); });
      if (s.drops !== 1) return;
      // the photograph: nothing of it (but for a hair of its frame) until it slides in: that begins some twelve beats before its moment, in a short breakdown fewer (camera.ts, revealWay)
      if (r < Math.max(TEA_AT + 0.38 * (PHOTO_AT - TEA_AT), PHOTO_AT - 3.1 * fewBeats(s, PRIVATE.from)) && k[0] > corner) { corner = k[0]; when = b; }
      if (tea < 0 && r >= TEA_AT) tea = b;
      if (photo < 0 && r >= PHOTO_AT) photo = b;
      if (tea >= 0 && photo < 0) { china = Math.min(k[1], k[2], k[3]); if (b > tea + 1) cups = Math.min(cups, china); }
      if (there < 0 && k[0] > 0.97) there = b;
      if (ray < 0 && l.find > 0.02) ray = b;
      find = Math.max(find, l.find);
      if (Math.floor(b) !== beat) { beat = Math.floor(b); if (l.day < day - 1e-6 || (r > 0.02 && r < PHOTO_AT && l.day < day + 1e-6)) worse = worse || 'at beat ' + (b - from).toFixed(1) + ' the weather is no better than a beat before: ' + l.day.toFixed(3) + ' after ' + day.toFixed(3); day = l.day; }
    });
    say(tea > 0 && photo > tea, 'both moments come');
    say(cups > 0.9, 'from their moment on until the photograph\'s all of the cups and the pot are in the picture: ' + (100 * cups).toFixed(0) + ' percent at the least');
    // (by ear, or with no breakdown, it begins in the middle of a walk through the storm's places: there a corner of the frame may come by at the picture's edge)
    say(corner < (ear || name === 'a build straight after the peak' ? 0.06 : 0.03), 'before it slides in ' + (100 * corner).toFixed(1) + ' percent of the photograph is in the picture, ' + (photo - when).toFixed(1) + ' beats before its moment');
    // by the decks it lies there whole at its moment, and the light comes two beats after it; by ear a chapter can begin late, and it may come some beats late itself
    say(there > 0 && there <= photo + (ear ? 3 : 0.3), 'at its moment (' + photo.toFixed(1) + ') all of the photograph is there: ' + there.toFixed(1));
    say(ray > there, 'the ray comes after that: at ' + ray.toFixed(1) + ', the photograph is there at ' + there.toFixed(1));
    say(find > 0.6, 'and is seen before the second drop: ' + find.toFixed(2));
    say(worse === '', worse);
    say(day > 0.75, 'it is a fair day by then: ' + day.toFixed(2));
  }
  assert.deepEqual(wrong, []);
});

test('Rain Window, the story: the second drop finds the whole word as wide as the picture, the open day and the sun, also on a cue straight onto it', function () {
  const check = function (p: Player, what: string): void {
    const w = wordIn(SCENE), l = inside(SCENE).look;
    assert.equal(written(p), 1, what + ': the word');
    assert.ok((w.right - w.left) / 2 > 0.75 && w.left > -0.99 && w.right < 0.99, what + ': as wide as the picture: from ' + w.left.toFixed(2) + ' to ' + w.right.toFixed(2));
    assert.ok(l.day > 0.85 && l.sun > 0.7 && l.rain < 0.01 && l.crack === 0 && l.aloft < 0.001, what + ': the open day: ' + l.day.toFixed(2) + ', the sun ' + l.sun.toFixed(2) + ', rain ' + l.rain.toFixed(3));
    assert.ok(v4(SCENE, 'uSunAt').z > 0.7, what + ': it is what the shaders get: ' + v4(SCENE, 'uSunAt').z.toFixed(2));
    // white on white nobody can read it: the sun stands clear over the word, and the word is a light of its own
    const S = v4(SCENE, 'uSunAt'), sun = new THREE.Vector3(S.x, S.y, -1).multiplyScalar(1000).add(SCENE.camera.position).project(SCENE.camera), top = new THREE.Vector3(1.0, WORD_Y + 0.25 * WORD_W, 0).project(SCENE.camera);
    assert.ok(sun.y > top.y + 0.12 && sun.y < 0.95 && Math.abs(sun.x) < 0.9, what + ': the sun over the word and in the picture: at ' + sun.x.toFixed(2) + ', ' + sun.y.toFixed(2) + ', the word up to ' + top.y.toFixed(2));
    assert.ok(l.burn > 0.7, what + ': the word burns: ' + l.burn.toFixed(2));
  };
  for (const [name, track] of [['three rounds', THREE_ROUNDS], ['a breakdown of 80', LONG_REVEAL], ['short breakdowns', SHORT], ['no groove', NO_GROOVE], ['no breakdown', NO_BREAKDOWN]] as Array<[string, Part[]]>) for (const ear of EARS) for (const bpm of [124, 174]) for (const clock of [0, 21]) {
    const drop = begins(track, 'drop', 2);
    let on = 0;
    let before = 99;
    show(track, { ear, bpm, clock, scene: SCENE, from: begins(track, 'peak'), until: drop + 4 }, function (s, b, p) {
      if (s.chapter === 'drop') { check(p, name + by(ear) + ', ' + bpm + ', frame ' + on); on++; } else if (b > drop - 1) before = Math.min(before, v4(SCENE, 'uSunAt').z);
    });
    // (against the sun that has climbed all through the build the lens has stopped down: what lies before it is dark, and the drop has all of the light)
    assert.ok(before > 0.15 && before < 0.75 * v4(SCENE, 'uSunAt').z, name + by(ear) + ', ' + bpm + ': the sun a beat before the drop: ' + before.toFixed(2) + ', after it ' + v4(SCENE, 'uSunAt').z.toFixed(2));
    assert.ok(on > 60);
    on = 0;
    show(track, { ear, bpm, clock, scene: SCENE, from: drop, until: drop + 4 }, function (_s, _b, p) { check(p, name + by(ear) + ', a cue onto it, frame ' + on++); });
    assert.ok(on > 60);
  }
});

test('Rain Window, the story: at the third drop we go out through the window and up, faster and faster until the clouds have closed', function () {
  for (const [name, track] of [['three rounds', THREE_ROUNDS], ['a build of 32', LONG_REVEAL.concat([['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 48]])]] as Array<[string, Part[]]>) for (const ear of EARS) for (const bpm of [124, 150, 174]) {
    const drop = begins(track, 'drop', 3), what = name + by(ear) + ', ' + bpm, eye = PRIVATE.outside.position, was = new THREE.Vector3();
    let glow = 99, speed = 0, top = 0, slower = 0, when = '', z = 99, up = 0, out = -1, closed = -1, y = 0, low = 0;
    show(track, { ear, bpm, scene: SCENE, from: drop - 24, until: drop + 16 }, function (s, b) {
      if (s.chapter === 'drop') {
        if (z === 99) { z = inside(SCENE).at.z; assert.ok(z > 3, what + ': it begins in the room: ' + z.toFixed(1)); y = eye.y; }
        assert.ok(inside(SCENE).at.z < z + 1e-6, what + ': it only goes out'); z = inside(SCENE).at.z;
        if (out < 0 && z < 0) out = b - drop;
        if (b - drop > 0.4 && b - drop < 6.5) glow = Math.min(glow, inside(SCENE).uCloudWord.value.w);
        if (closed < 0) {
          speed = eye.distanceTo(was) * 60; top = Math.max(top, speed);
          if (top - speed > slower) { slower = top - speed; when = (b - drop).toFixed(1); }
          y = Math.max(y, eye.y); low = Math.max(low, y - eye.y);
          if (inside(SCENE).look.aloft > 0.8) closed = b - drop;
        }
        up = Math.max(up, eye.y);
      }
      was.copy(eye);
    });
    assert.ok(glow > 0.8, what + ': the word burns from the hit until the clouds take us in: ' + glow.toFixed(2));
    assert.ok(out > 0 && out < 8, what + ': out through the window by beat ' + out.toFixed(1));
    assert.ok(closed > out && closed <= 16, what + ': the clouds have closed by beat ' + closed.toFixed(1));
    assert.ok(up > 20 && low < 0.1, what + ': up to ' + up.toFixed(0) + ' m, and never down again: ' + low.toFixed(2));
    assert.ok(slower < 0.05 * top, what + ': faster and faster: by beat ' + when + ' it is ' + slower.toFixed(1) + ' m a second slower than it was, of ' + top.toFixed(1));
  }
});

test('Rain Window, the story: the way to the photograph is one long breath: nothing on the sill shoots through the picture, and the whole word stays in it', function () {
  const q = new THREE.Vector3();
  for (const [calm, build] of [[64, 32], [80, 64], [96, 32]]) for (const bpm of [124, 150]) {
    const track: Part[] = [['intro', 16], ['groove', 32], ['breakdown', 32], ['build', 16], ['drop', 16], ['peak', 32], ['breakdown', calm], ['build', build], ['drop', 16]], from = begins(track, 'breakdown', 2), what = 'a breakdown of ' + calm + ', ' + bpm;
    let last = NaN, most = 0, when = 0, cut = 0;
    show(track, { bpm, scene: SCENE, from: from - 8, until: from + calm }, function (_s, b) {
      const r = PRIVATE.reveal;
      if (r < TEA_AT || r > PHOTO_AT + 0.02) return;
      q.set(CUPS[1][0], WIN[2], CUPS[1][1]).project(SCENE.camera);
      const fast = Number.isNaN(last) ? 0 : Math.abs(q.x - last) / 2 * 3600 / bpm; last = q.x;       // (picture widths a beat)
      if (fast > most) { most = fast; when = b - from; }
      if (r < PHOTO_AT - 0.06) cut = Math.min(cut, 1 + wordIn(SCENE).left);
    });
    assert.ok(most < 0.12, what + ': a cup goes ' + most.toFixed(3) + ' of the picture in a beat (at beat ' + when.toFixed(1) + ')');
    assert.ok(cut > -0.16, what + ': of the word there is so much beyond the edge: ' + cut.toFixed(2));
  }
});

test('Rain Window, the story: the decks loop and jump back in the reveal: in a loop nothing goes back, a cue back tells it anew, and the camera glides', function () {
  const what = function (n: number): string { return 'loop of ' + n; };
  for (const loop of [0.5, 2, 4]) {
    const eye = new Gait(), p = show([['peak', 16]], { scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
    p.play('peak', 24, 1, { into: 8, len: 32, dropAhead: 120 });
    p.play('breakdown', 48.5, 1, { len: 64, dropAhead: 96 });
    let r = PRIVATE.reveal, day = inside(SCENE).look.day;
    for (let turn = 0; turn < 6; turn++) p.play('breakdown', loop, 1, { into: 48.5 - loop, len: 64, dropAhead: 48, each: function () {
      assert.ok(PRIVATE.reveal >= r - 1e-9 && inside(SCENE).look.day >= day - 1e-9, what(loop) + ': it goes back'); r = PRIVATE.reveal; day = inside(SCENE).look.day;
      eye.see(inside(SCENE).at.toArray(), 1 / 60, String(turn));
    } });
    assert.ok(eye.top < 12 && eye.step < 1.5, what(loop) + ': the camera at ' + eye.top.toFixed(1) + ' a second at most, ' + eye.step.toFixed(2) + ' more in one frame');
    // back to the beginning of the breakdown: the photograph goes out of the picture and comes again, after the cups
    const back = new Gait();
    p.play('breakdown', 30, 1, { len: 64, dropAhead: 96, each: function () { back.see(inside(SCENE).at.toArray(), 1 / 60, ''); } });
    assert.ok(PRIVATE.reveal < 0.5 && inside(SCENE).look.find < 0.01, 'told anew: ' + PRIVATE.reveal.toFixed(2));
    assert.ok(back.top < 27 && back.step < 3, 'and we glide there: ' + back.top.toFixed(1) + ' a second at most, ' + back.step.toFixed(2) + ' more in one frame');
    assert.ok(seen(SCENE.camera, SILL[0]) < 0.5 && SILL.slice(1).every(function (t) { return seen(SCENE.camera, t) > 0.9; }), 'the cups and the pot, not the photograph');
    p.play('breakdown', 20, 1, { into: 30, len: 64, dropAhead: 66 });
    assert.ok(seen(SCENE.camera, SILL[0]) > 0.97, 'and then the photograph');
  }
});

test('Rain Window, the story: a long first peak in the storm does not stand still: the third phrase of its places is another view than the first', function () {
  const at: number[][] = [];
  for (const into of [2, 66, 130]) {
    const p = show([['peak', 1]], { scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
    p.beat = into;
    p.play('peak', 10, 1, { into, len: 144, dropAhead: 300 });
    at.push(inside(SCENE).at.toArray());
  }
  const apart = function (a: number[], b: number[]): number { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
  assert.ok(apart(at[0], at[1]) > 0.4 && apart(at[1], at[2]) > 0.4, 'the same place each time: ' + apart(at[0], at[1]).toFixed(2) + ' and ' + apart(at[1], at[2]).toFixed(2) + ' apart');
});
