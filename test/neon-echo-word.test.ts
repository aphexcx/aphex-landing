// Neon Echo on the decks (long-track.ts: the bridge's messages, Decks, the Director): the sign goes away from time to time
// and comes back: a bank of fog swallows it in the groove, in a long breakdown it sinks to the drowned street and comes up
// before the far shore, in the peak its tubes die and lightning strikes them again. It is wholly gone at moments, there for
// most of the track, and neither goes nor comes in one frame, in a track that plays and after ONE hot cue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Look, WireEcho, fogAt, fogFor, outFor, sinkFor } from '../src/visualizer/scenes/neon-echo';
import { STORY_AT_REST, Story } from '../src/visualizer/story';
import { TrackAnalysis } from '../src/visualizer/story/map';
import { chapters, play, tell, track } from './long-track';

const GROUND = -2.25;
type Inner = { look: Look; body: THREE.Mesh; uTubeOn: { value: Float32Array }; uFog: { value: THREE.Vector2 } };
/** How much of the sign is seen, 0 to 1: how many of its tubes are on, how much of it is over the water, how much the fog leaves. */
function seen(s: WireEcho, v: THREE.Vector3): number {
  const I = s as unknown as Inner, on = I.uTubeOn.value.reduce(function (n, x) { return n + x; }, 0) / I.uTubeOn.value.length;
  let over = 0, clear = 0;
  for (let k = 0; k < 11; k++) for (let r = 0; r < 9; r++) if (v.set(k - 5, r / 4 - 1, 0).applyMatrix4(I.body.matrix).y > GROUND) over++;
  for (let k = 0; k < 11; k++) clear += 1 - fogAt(I.uFog.value.x, v.set(k - 5, 0, 0).applyMatrix4(I.body.matrix).project(s.camera).x / 2 + 0.5);
  return on * over / 99 * clear / 11;
}

interface Seen { ch: string; b: number; beat: number; see: number }
/** The sign through the track from beat `from` to `to`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`. */
function through(a: TrackAnalysis, from: number, to: number, cue: [number, number] | null = null): Seen[] {
  const s = new WireEcho(), out: Seen[] = [], v = new THREE.Vector3();
  play(s, 'neonecho', a, from, to, cue, function (at) { out.push({ ch: at.story.chapter, b: at.story.beatsIn, beat: at.beat, see: seen(s, v) }); });
  return out;
}
/** Where more of it goes or comes in one frame than two of its fourteen tubes (a drop is a cut; in an intro they catch as they always did). */
function jumps(run: Seen[]): string[] {
  const bad: string[] = [];
  for (let i = 1; i < run.length; i++) if (run[i].ch !== 'drop' && run[i].ch !== 'intro' && Math.abs(run[i].see - run[i - 1].see) > 0.15) bad.push(run[i].ch + ' ' + run[i].b.toFixed(2) + ': ' + run[i - 1].see.toFixed(2) + ' to ' + run[i].see.toFixed(2));
  return bad;
}
/** What was seen after the cue. */
function after(run: Seen[]): Seen[] { return run.slice(run.findIndex(function (x, i) { return i > 0 && Math.abs(x.beat - run[i - 1].beat) > 2; })); }
/** From beat a to beat b of the track: the least and the most of it that was seen. */
function range(run: Seen[], a: number, b: number): [number, number] {
  const v = run.filter(function (x) { return x.beat >= a && x.beat < b; }).map(function (x) { return x.see; });
  assert.ok(v.length > 10, 'seen between ' + a + ' and ' + b);
  return [Math.min.apply(null, v), Math.max.apply(null, v)];
}

const A = track('a long one', [['intro', 32], ['groove', 96], ['breakdown', 240], ['build', 32], ['drop', 112], ['outro', 48]]);
const CH = chapters(A), first = function (ch: string): { from: number; to: number } { return CH.filter(function (c) { return c.ch === ch; })[0]; };
const G = first('groove'), B = first('breakdown'), P = first('peak'), D = first('drop'), O = first('outro');

test('Neon Echo, on the decks: the track of these tests has the chapters they name', function () {
  assert.deepEqual(CH.map(function (c) { return c.ch + ' ' + (c.to - c.from); }), ['intro 32', 'groove 96', 'breakdown 240', 'build 32', 'drop 16', 'peak 96', 'outro 48']);
});

test('Neon Echo, on the decks: in the groove a bank of fog swallows the sign and lets it go', function () {
  const run = through(A, G.from + 30, G.to);
  assert.ok(range(run, G.from + 52, G.from + 56)[1] < 0.02, 'gone: ' + range(run, G.from + 52, G.from + 56));
  assert.ok(range(run, G.from + 31, G.from + 41)[0] > 0.95 && range(run, G.from + 68, G.to - 1)[0] > 0.95, 'there before it and after');
  assert.deepEqual(jumps(run), []);
});
test('Neon Echo, on the decks: over the drowned street the sign sinks to it, and comes up again before the far shore', function () {
  const run = through(A, B.from, B.to);
  assert.ok(range(run, B.from + 98, B.from + 120)[1] === 0, 'gone: ' + range(run, B.from + 98, B.from + 120));
  assert.ok(range(run, B.from + 10, B.from + 82)[0] > 0.95 && range(run, B.from + 146, B.to - 1)[0] > 0.95, 'there before that and after');
  assert.deepEqual(jumps(run), []);
});
test('Neon Echo, on the decks: in the peak the sign\'s tubes die one after another, and the strike of the next phrase lights them', function () {
  const run = through(A, P.from + 20, P.to);
  assert.ok(range(run, P.from + 42, P.from + 47)[1] < 0.02, 'gone: ' + range(run, P.from + 42, P.from + 47));
  assert.ok(range(run, P.from + 21, P.from + 35)[0] > 0.95 && range(run, P.from + 53, P.to - 1)[0] > 0.95, 'there before that, and lit again within five beats');
  assert.deepEqual(jumps(run), []);
});
test('Neon Echo, on the decks: the sign is there for most of the track', function () {
  const run = through(A, 0, A.beats.length - 2).filter(function (x) { return x.ch !== 'intro'; });   // (there its tubes catch one by one)
  const there = run.filter(function (x) { return x.see > 0.5; }).length / run.length, gone = run.filter(function (x) { return x.see < 0.05; }).length / run.length;
  assert.ok(there > 0.75 && gone > 0.05 && gone < 0.2, (100 * there).toFixed(0) + '% there, ' + (100 * gone).toFixed(0) + '% gone');
});

const CUES: Array<[string, number, number]> = [
  ['out of the fog back to the groove\'s first beat', G.from + 52, G.from], ['out of the fog onto the breakdown', G.from + 52, B.from], ['out of the fog onto the drop', G.from + 52, D.from],
  ['with the sign under water back to the breakdown\'s first beat', B.from + 104, B.from], ['with the sign under water back into the groove', B.from + 104, G.from], ['with the sign under water onto the drop', B.from + 104, D.from],
  ['with the sign dark back to the peak\'s first beat', P.from + 44, P.from], ['with the sign dark onto the outro', P.from + 44, O.from], ['with the sign dark back to the track\'s first beat', P.from + 44, 0],
];
for (const [what, at, to] of CUES) test('Neon Echo, on the decks: a cue ' + what + ': the sign neither goes nor comes in one frame', function () {
  const run = through(A, at - 10, to + 20, [at, to]);
  assert.deepEqual(jumps(run), []);
  const back = range(after(run), to + 12, to + 19);
  if (to) assert.ok(back[0] > 0.9, 'and it is there again within three bars: ' + back);
});

// ONE cue from inside a long chapter back to its first beat: what comes round in it comes on the track's own beat again
const ROUND: Array<[string, { from: number; to: number }, number, number, number]> = [['the fog', G, 85, 52, 56], ['the sinking', B, 205, 98, 120], ['the dying of its tubes', P, 77, 42, 47]];
for (const [what, c, at, from, to] of ROUND) test('Neon Echo, on the decks: after a cue back to its chapter\'s first beat, ' + what + ' comes on the beats the track says', function () {
  const run = through(A, c.from + at - 6, c.from + to + 30, [c.from + at, c.from]), now = after(run);
  assert.deepEqual(jumps(run), []);
  assert.ok(range(now, c.from + from, c.from + to)[1] < 0.02, 'gone: ' + range(now, c.from + from, c.from + to));
  assert.ok(range(now, c.from + 14, c.from + 34)[0] > 0.9 && range(now, c.from + to + 26, c.from + to + 29)[0] > 0.9, 'and not before nor long after');
});

// A length that is lost or found in the middle (the decks fall silent, or come on), and a chapter nobody knows the end of
function told(ch: 'groove' | 'breakdown', from: number, to: number, len: (b: number) => number | null): Seen[] {
  const s = new WireEcho(), out: Seen[] = [], v = new THREE.Vector3();
  tell(s, ch, from, to, 0, len, function (b) { out.push({ ch, b, beat: b, see: seen(s, v) }); });
  return out;
}
test('Neon Echo: whether the fog comes is settled as it begins, and a length lost or found in the middle switches nothing', function () {
  for (const at of [43, 47, 52, 58]) {
    const under = told('groove', 30, 80, function (b) { return b < at ? null : 61; }), late = told('groove', 30, 80, function (b) { return b < at ? 61 : null; });
    assert.deepEqual(jumps(under), [], 'found at beat ' + at); assert.deepEqual(jumps(late), [], 'lost at beat ' + at);
    assert.ok(range(late, 43, 79)[0] > (at < 43.5 ? 0 : 0.95), 'no fog begins late: ' + range(late, 43, 79));
    assert.ok(range(under, 72, 79)[0] > 0.95, 'and what has begun is over: ' + range(under, 72, 79));
  }
  for (const at of [90, 104, 118, 130]) for (const [a, b] of [[null, 240], [240, null], [128, 240], [240, 128]]) assert.deepEqual(jumps(told('breakdown', at - 6, at + 12, function (x) { return x < at ? a : b; })), [], 'a breakdown of ' + a + ' turns out to have ' + b + ' at beat ' + at);
  const long = told('groove', 0, 330, function () { return null; });   // the microphone's groove, long past every line
  assert.deepEqual(jumps(long), []); for (const b of [53, 181, 309]) assert.ok(range(long, b, b + 2)[1] < 0.02, 'and it comes round at beat ' + b);
});
test('Neon Echo, on the decks: one hot cue of eight beats back: the length of the chapter stays what it is, and nothing switches', function () {
  for (const [at, to] of [[B.from + 90, B.from + 82], [B.from + 104, B.from + 96], [B.from + 134, B.from + 126], [G.from + 52, G.from + 44], [P.from + 46, P.from + 38]]) {
    const s = new WireEcho(), v = new THREE.Vector3(), run: Seen[] = [], lengths = new Set<number>();
    play(s, 'neonecho', A, at - 6, at + 14, [at, to], function (x) {
      run.push({ ch: x.story.chapter, b: x.story.beatsIn, beat: x.beat, see: seen(s, v) });
      const t = (s as unknown as { told: Story }).told; if (x.beat >= to) lengths.add(Math.round(t.beatsIn + t.beatsLeft!)); // (before that it may still be the chapter before)
    });
    assert.deepEqual(jumps(run), [], 'from beat ' + at); assert.equal(lengths.size, 1, 'the chapter is told as ' + Array.from(lengths) + ' beats long');
  }
});

/** The story `b` beats into a chapter of `len` beats (null: nobody knows). */
function tale(chapter: Story['chapter'], b: number, len: number | null): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: len ? b / len : 0.5, beatsLeft: len === null ? null : len - b });
}
test('Neon Echo: however long a chapter is, the sign is home before it ends', function () {
  for (let len = 8; len <= 480; len += 4) for (let b = 0; b <= len; b += 0.5) {
    const k = sinkFor(tale('breakdown', b, len)), f = fogFor(tale('groove', b, len));
    assert.ok(k >= 0 && k <= 1 && f >= 0 && f < 2);
    if (b <= 60 || b > len - 12 || len < 120) assert.equal(k, 0, 'a breakdown of ' + len + ' beats, at ' + b);
    if (b <= 40 || b > len - 2) assert.equal(f, 0, 'a groove of ' + len + ' beats, at ' + b);
  }
  for (const c of ['intro', 'groove', 'build', 'drop', 'peak', 'outro'] as const) assert.equal(sinkFor(tale(c, 90, 240)), 0, c);
  for (const c of ['intro', 'breakdown', 'build', 'drop', 'peak', 'outro'] as const) assert.equal(fogFor(tale(c, 52, 240)), 0, c);
  // the bank covers one side of the picture first, then all of it, and leaves the same way
  for (let x = 0; x <= 1.001; x += 0.1) { assert.equal(fogAt(0, x), 0); assert.equal(fogAt(1, Math.min(1, x)), 1); assert.ok(fogAt(2, x) < 1e-9); assert.ok(fogAt(0.4, x) <= fogAt(0.4, 0) && fogAt(1.4, x) >= fogAt(1.4, 0)); }
  // the peak: dark only between the strikes of two phrase lines, and never as a peak begins
  for (let b = 0; b < 640; b += 0.25) { const x = b % 64; if (x <= 36 || x >= 48) assert.ok(outFor(b) >= 15, 'at ' + b); else assert.ok(outFor(b) < 15); }
});
