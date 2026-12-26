// Flythrough on the decks (long-track.ts: the bridge's messages, Decks, the Director): the far logo goes behind the scene's
// own things from time to time and comes back: behind the wall of a bent tunnel, into the clouds of a long breakdown, behind
// a bank of cloud at dawn. It is wholly gone at moments, there for most of the track, and neither goes nor comes in one
// frame, in a track that plays and after ONE hot cue. Nor does a tunnel's wall or roof, wherever it is dug: it never passes
// through the camera to be seen. How much of all this is seen is worked out here as the shaders draw it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Flythrough, bankAt, sunk } from '../src/visualizer/scenes/flythrough';
import { STORY_AT_REST, Story } from '../src/visualizer/story';
import { TrackAnalysis } from '../src/visualizer/story/map';
import { chapters, play, tell, track } from './long-track';

type U1<T> = { value: T };
type Inner = { path: Float32Array; u: { uLight: U1<THREE.Vector3> }; shellU: { uTunnel: U1<number>; uShell?: U1<number> }; bgU: { uDest: U1<THREE.Vector4>; uBank: U1<THREE.Vector2> } };
const Z0 = 40, DZ = 4, WALL = 25.2, ROOF = 18.2;   // the road's path (a texel every 4 units, from 40 behind us on), half a tunnel's width and its height

/** How much of a tunnel is there to be seen, 0 to 1. */
function there(s: Flythrough): number { const u = (s as unknown as Inner).shellU; return u.uTunnel.value > 0.01 ? u.uShell ? u.uShell.value : 1 : 0; }
/** Does a look from the camera, so far to the right and up for each unit ahead, meet a tunnel's wall, its roof or its road (from inside or out)? */
function meets(s: Flythrough, right: number, up: number): boolean {
  const I = s as unknown as Inner, eye = s.camera.position, under = (1 - I.shellU.uTunnel.value) * 24;
  let was: boolean | null = null;
  for (let z = 0; z < 760; z += z < 48 ? 0.5 : DZ) { // (near us in short steps: a tunnel's mouth rushes past)
    const i = Math.floor((z + Z0) / DZ), q = (z + Z0) / DZ - i, at = function (k: number): number { return I.path[i * 4 + k] * (1 - q) + I.path[i * 4 + 4 + k] * q; };
    if (at(2) < 0.5) { was = null; continue; }
    const y = eye.y + up * z - at(1) + under, within = Math.abs(eye.x + right * z - at(0)) < WALL && y < ROOF && y > 0;
    if (was !== null && within !== was) return true;
    was = within;
  }
  return false;
}
/** What a tunnel covers of the picture, 0 to 1 at each of 13 places across it and 9 up. */
function covers(s: Flythrough): number[] {
  const out: number[] = [], v = new THREE.Vector3(), k = there(s);
  for (let y = -4; y <= 4; y++) for (let x = -6; x <= 6; x++) {
    v.set(x / 6.2, y / 4.2, 0.5).unproject(s.camera).sub(s.camera.position);
    out.push(k > 0 && v.z < 0 && meets(s, v.x / -v.z, v.y / -v.z) ? k : 0);
  }
  return out;
}
/** How much of the far logo is seen, 0 to 1: at 25 places across it and 9 up. */
function seen(s: Flythrough): number {
  const I = s as unknown as Inner, d = I.bgU.uDest.value, L = I.u.uLight.value, eye = s.camera.position, bank = I.bgU.uBank.value, tunnel = there(s);
  let n = 0;
  for (let k = 0; k < 25; k++) for (let row = 0; row < 9; row++) {
    const across = (k / 12 - 1) * d.x, up = 0.02 + row * 0.05, slope = (L.x - eye.x) / 900 + across;
    const open = tunnel > 0 && meets(s, slope, up * d.x) ? 1 - tunnel : 1;
    // (bankOf(): at half a slope from its middle it is as high as the letters)
    const q = Math.min(1, Math.max(0, (0.75 - Math.abs(across - bank.x)) / 0.3));
    n += open * (1 - bank.y * q * q * (3 - 2 * q));
  }
  return n / 225 * d.y;
}

interface Seen { ch: string; b: number; beat: number; see: number; bank: THREE.Vector2; covered: number[] }
/** The word through the track from beat `from` to `to`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`. */
function through(a: TrackAnalysis, from: number, to: number, cue: [number, number] | null = null, roll = 32): Seen[] {
  const s = new Flythrough(), out: Seen[] = [];
  play(s, 'flythrough', a, from, to, cue, function (at) { out.push({ ch: at.story.chapter, b: at.story.beatsIn, beat: at.beat, see: seen(s), bank: (s as unknown as Inner).bgU.uBank.value.clone(), covered: covers(s) }); }, roll);
  return out;
}
/** Where more of it goes or comes in one frame than a tunnel's end uncovers as it rushes past, in three or four; and where more
 *  of the picture is covered by a tunnel, or no more, than its mouth covers as it rushes past (a drop is a cut). */
function jumps(run: Seen[], most = 0.3): string[] {
  const bad: string[] = [];
  for (let i = 1; i < run.length; i++) if (run[i].ch !== 'drop' && run[i - 1].ch !== 'drop') {
    if (Math.abs(run[i].see - run[i - 1].see) > most) bad.push(run[i].ch + ' ' + run[i].b.toFixed(2) + ': ' + run[i - 1].see.toFixed(2) + ' to ' + run[i].see.toFixed(2));
    let moved = 0; run[i].covered.forEach(function (x, k) { moved += Math.abs(x - run[i - 1].covered[k]) / run[i].covered.length; });
    if (moved > MOUTH) bad.push(run[i].ch + ' ' + run[i].b.toFixed(2) + ': a tunnel covers or uncovers ' + (100 * moved).toFixed(0) + '% of the picture');
  }
  return bad;
}
const MOUTH = 0.27; // (up to 24% on the road as it always was)
/** What was seen after the cue. */
function after(run: Seen[]): Seen[] { return run.slice(run.findIndex(function (x, i) { return i > 0 && Math.abs(x.beat - run[i - 1].beat) > 2; })); }
/** From beat a to beat b of the track: the least and the most of it that was seen. */
function range(run: Seen[], a: number, b: number): [number, number] {
  const v = run.filter(function (x) { return x.beat >= a && x.beat < b; }).map(function (x) { return x.see; });
  assert.ok(v.length > 10, 'seen between ' + a + ' and ' + b);
  return [Math.min.apply(null, v), Math.max.apply(null, v)];
}

const A = track('a long one', [['intro', 32], ['groove', 64], ['breakdown', 96], ['build', 32], ['drop', 64], ['breakdown', 32], ['build', 32], ['drop', 64], ['outro', 48]]);
const CH = chapters(A), first = function (ch: string): { from: number; to: number } { return CH.filter(function (c) { return c.ch === ch; })[0]; };

test('Flythrough, on the decks: the track of these tests has the chapters they name', function () {
  assert.deepEqual(CH.map(function (c) { return c.ch + ' ' + (c.to - c.from); }), ['intro 32', 'groove 64', 'breakdown 96', 'build 32', 'drop 16', 'peak 48', 'breakdown 32', 'build 32', 'drop 16', 'peak 48', 'outro 48']);
});

test('Flythrough, on the decks: a tunnel\'s wall goes before the far logo, and it comes back where the tunnel opens', function () {
  const g = first('groove'), run = through(A, g.from - 4, g.to);
  assert.ok(range(run, g.from + 15, g.from + 21)[0] < 0.08, 'in the first tunnel it is gone: ' + range(run, g.from + 15, g.from + 21));
  assert.ok(range(run, g.from + 44, g.from + 52)[0] < 0.08, 'and in the long one: ' + range(run, g.from + 44, g.from + 52));
  assert.ok(range(run, g.from + 23, g.from + 26)[1] > 0.95 && range(run, g.from + 59, g.from + 63)[1] > 0.95, 'after each it is there again, whole');
  assert.deepEqual(jumps(run), []);
});
test('Flythrough, on the decks: a long breakdown sinks into the clouds, nothing is left of the far logo, and it comes back as we come out', function () {
  const b = first('breakdown'), run = through(A, b.from - 4, b.to);
  assert.ok(range(run, b.from + 40, b.from + 44)[1] < 0.01, 'gone: ' + range(run, b.from + 40, b.from + 44));
  assert.ok(range(run, b.from + 54, b.to - 2)[0] > 0.8, 'and back: ' + range(run, b.from + 54, b.to - 2));
  assert.deepEqual(jumps(run), []);
});
test('Flythrough, on the decks: at dawn a bank of cloud drifts over the far logo, and on', function () {
  const o = first('outro'), run = through(A, o.from, o.to - 1);
  assert.ok(range(run, o.from + 18, o.from + 23)[0] < 0.1, 'behind it: ' + range(run, o.from + 18, o.from + 23));
  assert.ok(range(run, o.from + 29, o.to - 2)[0] > 0.95, 'and out again to the end: ' + range(run, o.from + 29, o.to - 2));
  assert.deepEqual(jumps(run), []);
});
test('Flythrough, on the decks: the far logo is there for most of the track', function () {
  const run = through(A, 0, A.beats.length - 2).filter(function (x) { return x.ch !== 'drop'; });   // (there the great gate is the logo)
  const there = run.filter(function (x) { return x.see > 0.5; }).length / run.length, gone = run.filter(function (x) { return x.see < 0.05; }).length / run.length;
  assert.ok(there > 0.6 && gone > 0.05 && gone < 0.35, (100 * there).toFixed(0) + '% there, ' + (100 * gone).toFixed(0) + '% gone');
});

// A long groove, and the scene coming on anywhere in it: its tunnels are dug anew once its travel has found the music's clock
const LONG = track('a long groove', [['intro', 32], ['groove', 144], ['breakdown', 32]]), LG = chapters(LONG)[1];
for (const part of [0, 1, 2, 3]) test('Flythrough, on the decks: it comes on anywhere in a groove, and no tunnel\'s roof or wall goes through the camera (' + (part + 1) + ' of 4)', function () {
  const bad: string[] = [];
  for (let at = 1 + 2 * part; at < 64; at += 8) for (const b of jumps(through(LONG, LG.from + at, LG.from + at + 44, null, 0))) bad.push('come on at beat ' + at + ', ' + b);
  assert.deepEqual(bad, []);
});
const B = first('breakdown'), G = first('groove'), O = first('outro'), P = first('peak'), D = first('drop');
const CUES: Array<[string, number, number]> = [
  ['out of the clouds back to the breakdown\'s first beat', B.from + 42, B.from], ['out of the clouds onto the drop', B.from + 42, D.from], ['out of the clouds back into the groove', B.from + 42, G.from],
  ['out of a tunnel onto the breakdown', G.from + 18, B.from], ['out of a tunnel back to the groove\'s first beat', G.from + 48, G.from], ['from a peak back into the groove', P.from + 20, G.from],
  ['inside the groove, eight beats back out of the long tunnel', G.from + 46, G.from + 38], ['from before a tunnel into the middle of the long one', G.from + 10, G.from + 50], ['from the breakdown into a tunnel', B.from + 20, G.from + 48], ['from the groove\'s first beats into a tunnel', G.from + 6, G.from + 17],
  ['from under the bank of cloud back to the outro\'s first beat', O.from + 20, O.from], ['from under the bank of cloud back to the track\'s first beat', O.from + 20, 0], ['from the groove onto the outro', G.from + 30, O.from],
];
for (const [what, at, to] of CUES) test('Flythrough, on the decks: a cue ' + what + ': the far logo neither goes nor comes in one frame', function () {
  const run = through(A, at - 10, to + 24, [at, to]);
  assert.deepEqual(jumps(run), []);
  for (let i = 1; i < run.length; i++) if (run[i].bank.y > 0.01) assert.ok(run[i].bank.x >= run[i - 1].bank.x - 1e-9 && run[i].bank.x - run[i - 1].bank.x < 0.1, run[i].ch + ' ' + run[i].b.toFixed(2) + ': the bank of cloud leaps or drifts back');
});

// ONE cue from inside a long chapter back to its first beat: what comes round in it comes on the track's own beat again
const ROUND: Array<[string, { from: number; to: number }, number, number, number]> = [['the tunnel', G, 34, 14.5, 20], ['the dive into the clouds', B, 82, 40, 44], ['the bank of cloud', O, 40, 18, 23]];
for (const [what, c, at, from, to] of ROUND) test('Flythrough, on the decks: after a cue back to its chapter\'s first beat, ' + what + ' hides the far logo on the beats the track says', function () {
  const run = through(A, c.from + at - 6, c.from + to + 12, [c.from + at, c.from]), now = after(run);
  assert.deepEqual(jumps(run), []);
  assert.ok(range(now, c.from + from, c.from + to)[0] < 0.1, 'hidden: ' + range(now, c.from + from, c.from + to));
  assert.ok(range(now, c.from + to + 9, c.from + to + 11.5)[0] > 0.8, 'and there again soon after: ' + range(now, c.from + to + 9, c.from + to + 11.5));
});

// A length that is lost or found in the middle (the decks fall silent, or come on), and a chapter nobody knows the end of
function told(ch: 'breakdown' | 'outro', from: number, to: number, len: (b: number) => number | null): Seen[] {
  const s = new Flythrough(), out: Seen[] = [];
  tell(s, ch, from, to, 1, len, function (b) { out.push({ ch, b, beat: b, see: seen(s), bank: (s as unknown as Inner).bgU.uBank.value.clone(), covered: [] }); });
  return out;
}
test('Flythrough: whether a dive or a bank comes is settled as it begins: a length lost or found in the middle of it switches nothing', function () {
  for (const at of [34, 38, 41, 47]) {
    const under = told('breakdown', 20, 70, function (b) { return b < at ? null : 50; }), late = told('breakdown', 20, 70, function (b) { return b < at ? 60 : null; });
    assert.deepEqual(jumps(under), [], 'found at beat ' + at); assert.deepEqual(jumps(late), [], 'lost at beat ' + at);
    assert.ok(range(under, 41, 43.5)[1] < 0.01, 'what has begun is played to its end'); assert.ok(range(late, 33, 69)[0] > 0.3, 'what has not begins no more: ' + range(late, 33, 69));
  }
  for (const at of [15, 20, 25]) {
    const under = told('outro', 0, 44, function (b) { return b < at ? null : 26; }), late = told('outro', 0, 44, function (b) { return b < at ? 26 : null; });
    assert.deepEqual(jumps(under), [], 'found at beat ' + at); assert.deepEqual(jumps(late), [], 'lost at beat ' + at);
    assert.ok(range(under, 19, 21)[0] < 0.1); assert.ok(range(late, 12, 43)[0] > 0.95, 'no bank begins late: ' + range(late, 12, 43));
  }
  const long = told('breakdown', 0, 260, function () { return null; });   // the microphone's breakdown, long past every line
  assert.deepEqual(jumps(long), []); for (const b of [41, 105, 169, 233]) assert.ok(range(long, b, b + 2)[1] < 0.01, 'and it comes round at beat ' + b);
});
test('Flythrough, on the decks: one hot cue of eight beats back inside a dive, or before the dawn\'s bank: nothing switches', function () {
  for (const [at, to, from, till] of [[B.from + 44, B.from + 36, B.from + 41, B.from + 43.5], [B.from + 38, B.from + 30, B.from + 41, B.from + 43.5], [O.from + 20, O.from + 12, O.from + 18, O.from + 23]]) {
    const run = through(A, at - 10, till + 12, [at, to]);
    assert.deepEqual(jumps(run), []);
    assert.ok(range(after(run), from, till)[0] < 0.1, 'it is played again, on its beats'); assert.ok(range(after(run), till + 10, till + 11.5)[0] > 0.8, 'and over');
  }
});

/** The story `b` beats into a chapter of `len` beats (null: nobody knows). */
function tale(chapter: Story['chapter'], b: number, len: number | null): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: len ? b / len : 0.5, beatsLeft: len === null ? null : len - b });
}
test('Flythrough: a breakdown sinks into the clouds only where it is up again a phrase before its end, whatever its length', function () {
  for (let len = 8; len <= 400; len += 4) for (let b = 0; b <= len; b += 0.5) {
    const k = sunk(tale('breakdown', b, len));
    assert.ok(k >= 0 && k <= 1);
    if (b <= 32 || b > len - 16) assert.equal(k, 0, 'a breakdown of ' + len + ' beats, at ' + b);
    if (b > len - 4) assert.equal(bankAt(tale('outro', b, len)), -1, 'an outro of ' + len + ' beats, at ' + b);
  }
  assert.equal(sunk(tale('breakdown', 42, 100)), 1);
  assert.equal(sunk(tale('breakdown', 42, null)), 1, 'nor does the microphone keep it up');
  for (const c of ['groove', 'build', 'peak'] as const) assert.equal(sunk(tale(c, 42, 100)), 0);
});
