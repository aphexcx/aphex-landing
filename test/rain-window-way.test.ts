// Rain Window, THE WAY IN (way.ts: wayIn, TEASE; rain-window.ts: wayThere, fly; camera.ts: comingIn), on made-up tracks:
//  - out of the storm's clouds BACKWARDS and down, from the first frame on: never forwards, never up, neither over the land nor in the
//    storm's own world, and what flies there goes away from us too;
//  - clear of them by half of the intro, over the lake at its end, and all of the groove is still on the way: slower and slower, through
//    the glass near its end, at rest behind it where the vocal tease begins (TEASE, one number; here, but where it is told otherwise, 0);
//  - nothing jumps where one chapter goes over into the next; a DJ's loop does not turn it back, a cue finds us on it.
// Outside a camera's speed is measured in metres (RainWindow.outside): the room's own z counts longer and longer ones the further out we are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Chapter } from '../src/visualizer/story';
import { RainWindow } from '../src/visualizer/scenes/rain-window';
import { LAKE, shoreAt } from '../src/visualizer/scenes/rain-window/contract';
import { TEASE } from '../src/visualizer/scenes/rain-window/way';
import { begins, dry, faster, inside, length, Part, show, Showing, v4, written } from './rain-window-player';

const SCENE = dry();
const PRIVATE = SCENE as unknown as { outside: THREE.PerspectiveCamera; inn: number; tease: number; eye: { now: number[] }; air: { uWhirl: { value: THREE.Vector3 } } };
const by = function (ear: boolean): string { return ear ? ', by ear' : ', by the decks'; };

/** One frame of the way: the beat of the track; where the eye outside is (m), how fast it goes (m/s) and by how much that is another speed than a frame before; the room's z; how far on the way; and the storm's own world. */
interface Row { b: number; into: number; chapter: Chapter; y: number; z: number; x: number; v: number; dv: number; room: number; inn: number; aloft: number; pace: THREE.Vector4; fly: THREE.Vector4; streams: number; aim: THREE.Vector3; pen: number }
function played(track: Part[], o: Showing): Row[] {
  const rows: Row[] = [], eye = PRIVATE.outside.position, was = new THREE.Vector3(), step = new THREE.Vector3(), before = new THREE.Vector3(), fps = o.fps || 60;
  show(track, Object.assign({ scene: SCENE }, o), function (s, b, p) {
    step.copy(eye).sub(was).multiplyScalar(rows.length ? fps : 0);
    rows.push({ b, into: s.beatsIn, chapter: s.chapter, x: eye.x, y: eye.y, z: eye.z, v: step.length(), dv: rows.length > 1 ? step.distanceTo(before) : 0, room: PRIVATE.eye.now[2], inn: PRIVATE.inn, aloft: inside(SCENE).look.aloft,
      pace: v4(SCENE, 'uPace').clone(), fly: v4(SCENE, 'uFly').clone(), streams: PRIVATE.air.uWhirl.value.y, aim: SCENE.camera.getWorldDirection(new THREE.Vector3()), pen: written(p) });
    was.copy(eye); before.copy(step);
  });
  return rows;
}
/** An intro, a groove, and a breakdown long enough for whatever comes after it. */
function track(intro: number, groove: number, calm = 96): Part[] { return ([['intro', intro], ['groove', groove], ['breakdown', calm], ['build', 32], ['drop', 16]] as Part[]).filter(function (q) { return q[1] > 0; }); }
const at = function (rows: Row[], b: number): Row { return rows.find(function (r) { return r.b >= b; })!; };
/** What a list of numbers falls to: the most it is, later on, over the least it has been so far. */
function rises(rows: Row[], of: (r: Row) => number): { by: number; when: number } { let low = Infinity, by = 0, when = 0; for (const r of rows) { const x = of(r); low = Math.min(low, x); if (x - low > by) { by = x - low; when = r.b; } } return { by, when }; }

test('Rain Window, the way in: out of the clouds backwards and down from the first frame on: never forwards, never up, neither over the land nor in the storm\'s own world, and what flies there goes away from us', function () {
  for (const [intro, groove] of [[16, 48], [32, 32], [32, 64], [32, 128], [48, 64], [64, 32]]) for (const ear of [false, true]) for (const bpm of [124, 150, 174]) {
    const what = 'an intro of ' + intro + ', a groove of ' + groove + by(ear) + ', ' + bpm + ': ';
    const rows = played(track(intro, groove), { ear, bpm, until: intro + groove }), way = rows.filter(function (r) { return r.inn < 1; });
    assert.ok(rows[0].aloft > 0.99 && rows[0].y > 60 && rows[0].room < -5, what + 'it begins up in the clouds: ' + rows[0].y.toFixed(0) + ' m up');
    // over the land, in metres: from the second frame on it goes down and back, and never so much as a hand's width the other way (the sway in the hand is under a centimetre)
    const up = rises(way, function (r) { return r.y; }), on = rises(way, function (r) { return -r.z; });
    assert.ok(up.by < 0.02, what + 'up again by ' + up.by.toFixed(3) + ' m at beat ' + up.when.toFixed(1));
    assert.ok(on.by < 0.02, what + 'forwards by ' + on.by.toFixed(3) + ' m at beat ' + on.when.toFixed(1));
    assert.ok(rows[1].y < rows[0].y - 0.05 && rows[1].z > rows[0].z + 0.01, what + 'the second frame is further down and further back');
    // up in the storm: a speed under 0, a climb over 0 (run back it is the way down), and the place we are at goes that way in every frame
    let cloudy = 0;
    way.forEach(function (r, i) {
      if (r.aloft < 0.02) { assert.ok(r.pace.y <= 0 && r.pace.y > -0.05, what + 'at rest in it once we are out of it: ' + r.pace.y.toFixed(3) + ' at beat ' + r.b.toFixed(1)); return; }
      cloudy++;
      assert.ok(r.pace.y < 0 && r.pace.z > 0, what + 'beat ' + r.b.toFixed(2) + ': a speed of ' + r.pace.y.toFixed(3) + ', a climb of ' + r.pace.z.toFixed(2));
      if (!i) return;
      const w = way[i - 1], go = Math.sin(w.fly.w) * (r.fly.x - w.fly.x) - Math.cos(w.fly.w) * (r.fly.z - w.fly.z);
      assert.ok(go < 0 && r.fly.y < w.fly.y && r.streams < w.streams, what + 'beat ' + r.b.toFixed(2) + ': forwards by ' + go.toFixed(4) + ', up by ' + (r.fly.y - w.fly.y).toFixed(4) + ', what flies comes on by ' + (r.streams - w.streams).toFixed(3));
    });
    // and it is a flight, not a creep: at first some 45 m a second, back and down by about as much
    const first = way.filter(function (r) { return r.b > 0.5 && r.b < 0.2 * intro; }), mean = first.reduce(function (n, r) { return n + r.pace.y; }, 0) / first.length;
    assert.ok(cloudy > 200 && mean < -0.35 && mean > -0.6, what + 'in the clouds ' + (100 * mean).toFixed(0) + ' m a second');
  }
});

test('Rain Window, the way in: clear of the clouds by half of the intro, over the lake at its end; and all of the groove is still on the way', function () {
  for (const intro of [32, 48, 64]) for (const groove of [32, 64, 128]) for (const ear of [false, true]) for (const bpm of [124, 174]) {
    const what = 'an intro of ' + intro + ', a groove of ' + groove + by(ear) + ', ' + bpm + ': ', rows = played(track(intro, groove), { ear, bpm, until: intro + groove });
    assert.ok(at(rows, intro * 0.25).aloft > 0.6, what + 'a quarter in we are among them: ' + at(rows, intro * 0.25).aloft.toFixed(2));
    assert.ok(at(rows, intro * 0.5).aloft < 0.25 && at(rows, intro * 0.65).aloft < 0.05, what + 'clear of them by half of it: ' + at(rows, intro * 0.5).aloft.toFixed(2) + ', then ' + at(rows, intro * 0.65).aloft.toFixed(2));
    // at its end the lake lies open under us: no cloud, twenty metres up, before the window, and the middle of the picture meets the water, beyond the shore
    const end = at(rows, intro - 0.1), far = (end.y - LAKE) / Math.max(1e-6, -end.aim.y), hit = [end.x + end.aim.x * far, end.z + end.aim.z * far];
    assert.ok(end.aloft < 0.002 && end.y > 10 && end.y < 18 && end.z < -10, what + 'at the end of the intro ' + end.y.toFixed(1) + ' m up, ' + (-end.z).toFixed(1) + ' m before the window');
    assert.ok(-hit[1] > shoreAt(hit[0]) + 10 && -hit[1] < 200, what + 'the eye rests on the lake: ' + (-hit[1]).toFixed(0) + ' m out');
    assert.ok(Math.abs(end.inn - 0.5) < 0.01, what + 'half of the way: ' + end.inn.toFixed(3));
    // the groove: not there before its last beat, by the decks; by ear nobody knows when that is, and we are never there before it
    const late = at(rows, intro + groove * 0.98);
    assert.ok(late.inn < 1 && (ear || late.inn > 0.98), what + 'just before its end: ' + late.inn.toFixed(4));
  }
});

test('Rain Window, the way in: slower and slower through the groove, through the glass near its end, and at rest behind it as the tease begins; no jump of place or speed from the first chapter to the third', function () {
  const wrong: string[] = [], say = function (ok: boolean, text: string): void { if (!ok) wrong.push(text); };
  for (const [intro, groove] of [[16, 48], [32, 32], [32, 64], [32, 128], [64, 64]]) for (const ear of [false, true]) for (const bpm of [124, 150, 174]) {
    const what = 'an intro of ' + intro + ', a groove of ' + groove + by(ear) + ', ' + bpm + ': ', begin = intro + groove, rows = played(track(intro, groove), { ear, bpm, until: begin + 24 });
    // over both lines, a beat before to a beat after: no frame another speed than the one before by more than the walk itself changes it (metres a second)
    for (const line of [intro, begin]) {
      const near = rows.filter(function (r) { return Math.abs(r.b - line) < 1; }), worst = near.reduce(function (m, r) { return r.dv > m.dv ? r : m; });
      // (by ear what is left of the way is gone in a few beats once the breakdown is heard: it gathers speed fast, but no frame is a jump)
      say(worst.dv < (ear ? 0.15 : 0.1), what + 'at beat ' + (worst.b - line).toFixed(2) + ' from the line of beat ' + line + ' another speed by ' + worst.dv.toFixed(2) + ' m a second in one frame');
    }
    // an intro of 16 beats goes all of the way: in the groove we are behind the window, and stay
    if (intro === 16) { rows.forEach(function (r) { if (r.chapter === 'groove') say(r.inn === 1 && r.room > 5 && r.v < 0.05, what + 'behind the window from the groove\'s first beat on: ' + r.room.toFixed(1) + ' at beat ' + r.b.toFixed(1)); }); continue; }
    // how fast: in a tenth of a second each, so that what the hand sways is not asked
    const way = rows.filter(function (r) { return r.b >= intro && r.b < begin; }), n = 6, pace: Array<[number, number]> = [];
    for (let i = n; i < way.length; i += n) pace.push([way[i].b, Math.hypot(way[i].y - way[i - n].y, way[i].z - way[i - n].z) * 60 / n]);
    const first = pace[0][1], top = Math.max(...pace.map(function (q) { return q[1]; })), knee = pace.findIndex(function (q) { return q[1] === top; });
    // (a groove shorter than twice the intro is short for the fourteen metres that are left: there it first gathers a little more speed, by a third at most, and only then slows down)
    say(groove < 2 * intro && !ear ? top < 1.35 * first && pace[knee][0] < intro + 0.45 * groove : top < 1.02 * first, what + 'from ' + first.toFixed(2) + ' m a second up to ' + top.toFixed(2) + ' at beat ' + (pace[knee][0] - intro).toFixed(1));
    let slow = top, worst = 0, when = 0;
    for (const [b, v] of pace.slice(knee)) { if (v - slow > worst) { worst = v - slow; when = b; } slow = Math.min(slow, v); }
    say(worst < 0.02, what + 'faster again by ' + worst.toFixed(3) + ' m a second at beat ' + (when - intro).toFixed(1));
    if (ear) {
      // nobody knows when the breakdown comes: what is left of the way is gone within its first ten beats, about as long as it takes to be noticed
      const there = rows.find(function (r) { return r.inn === 1; })!;
      say(there.chapter === 'breakdown' && there.into < 10, what + 'there ' + (there.b - begin).toFixed(1) + ' beats after the breakdown\'s first');
      continue;
    }
    const glass = way.find(function (r) { return r.room > 0; })!.into / groove, there = at(rows, begin);
    say(glass > 0.75 && glass < 0.95, what + 'the glass is passed ' + (100 * glass).toFixed(0) + ' percent through the groove');
    say(there.inn > 0.995 && there.v < 0.02 && Math.abs(there.room - 6.8) < 0.05, what + 'at rest behind it at the tease: ' + there.room.toFixed(2) + ', ' + there.v.toFixed(3) + ' m a second');
    const soon = at(rows, begin - groove / 16).v * 60 / bpm;
    say(soon < 0.16, what + 'and it has settled there: ' + soon.toFixed(2) + ' m a beat a sixteenth of the groove before');
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
});

test('Rain Window, the way in: where the tease begins is ONE number: 32 beats sooner and the way ends 32 beats sooner; 32 beats later and it runs on into the breakdown, and the finger does not write before we are there', function () {
  assert.equal((new RainWindow() as unknown as typeof PRIVATE).tease, TEASE, 'the scene goes by it');
  const wrong: string[] = [], say = function (ok: boolean, text: string): void { if (!ok) wrong.push(text); };
  try {
    for (const tease of [-32, -16, 0, 16, 32]) for (const [intro, groove] of [[32, 64], [32, 128], [48, 64]]) for (const bpm of [124, 150]) {
      const what = 'the tease ' + tease + ' beats after the breakdown\'s first, a groove of ' + groove + ', ' + bpm + ': ', begin = intro + groove;
      PRIVATE.tease = tease;   // (the synth plays from the breakdown's first beat on: each stab would begin a stroke)
      const rows = played(track(intro, groove, 164), { bpm, until: begin + 80, stabs: faster(bpm).map(function (x) { return x + begin * 60 / bpm; }) }), there = rows.find(function (r) { return r.inn > 0.995; })!, before = at(rows, begin + tease - 6), then = at(rows, begin + tease);
      // (its last hair is nobody's to wait for: it counts as there from 0.995 on)
      say(Math.abs(there.b - (begin + tease)) < 0.06 * (groove + tease) + 0.1 && there.b <= begin + tease + 0.1, what + 'the way ends at beat ' + (there.b - begin).toFixed(1));
      say(before.inn < 0.995 && then.v < 0.02 && Math.abs(then.room - 6.8) < 0.1, what + 'at rest there: ' + then.room.toFixed(2) + ', ' + then.v.toFixed(3) + ' m a second, and six beats before still on it: ' + before.inn.toFixed(3));
      const glass = rows.find(function (r) { return r.room > 0; })!.b - intro;
      say(glass / (groove + tease) > 0.7, what + 'the glass is passed ' + (100 * glass / (groove + tease)).toFixed(0) + ' percent through what the groove leaves for it');
      // (the last half unit of the walk, from 0.97 of the way on, it need not wait for)
      const early = rows.find(function (r) { return r.inn < 0.97 && r.pen > 0; });
      say(!early, what + 'the finger writes at beat ' + (early ? early.b - begin : 0).toFixed(1) + ', and we are ' + (early ? early.inn : 0).toFixed(2) + ' of the way there');
      say(rows[rows.length - 1].pen > 0.2, what + 'and then it writes: ' + rows[rows.length - 1].pen.toFixed(2));
      const up = rises(rows.filter(function (r) { return r.inn < 1; }), function (r) { return r.y; });
      say(up.by < 0.02, what + 'up again by ' + up.by.toFixed(3) + ' m');
      const line = rows.filter(function (r) { return Math.abs(r.b - begin) < 1; }).reduce(function (m, r) { return Math.max(m, r.dv); }, 0);
      say(line < 0.1, what + 'over the breakdown\'s first beat another speed by ' + line.toFixed(2) + ' m a second in one frame');
    }
  } finally { PRIVATE.tease = 0; }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
});

test('Rain Window, the way in: the tease may begin anywhere from inside the intro to well into the first breakdown: we are behind the window on its beat, never in a run, and nothing of the breakdown\'s own story begins before', function () {
  const wrong: string[] = [], say = function (ok: boolean, text: string): void { if (!ok) wrong.push(text); };
  try {
    for (const tease of new Set([-80, -72, -64, -56, -48, -32, -8, 0, 8, 32, 64, 96, 108, TEASE])) for (const bpm of [124, 150]) {
      const what = 'the tease ' + tease + ' beats after the breakdown\'s first, ' + bpm + ': ', T = track(32, 64, 164), begin = 96, on = begin + tease;
      PRIVATE.tease = tease;
      const rows = played(T, { bpm, until: begin + 164 + 32 + 4, stabs: faster(bpm).map(function (x) { return x + begin * 60 / bpm; }) }), there = rows.find(function (r) { return r.inn > 0.995; })!, then = at(rows, on);
      say(there.b <= on + 0.1 && there.b > on - 0.06 * (on - Math.min(32, on - 24)) - 0.1, what + 'we are there at beat ' + there.b.toFixed(1) + ' of the track, and it begins on ' + on);
      say(then.v < 0.02 && Math.abs(then.room - 6.8) < 0.1, what + 'at rest there: ' + then.room.toFixed(2) + ', ' + then.v.toFixed(3) + ' m a second');
      // one way, on which no frame is another speed than the one before, and which never goes faster than in an intro that is all of it
      const way = rows.filter(function (r) { return r.b < on + 8; }), jolt = way.reduce(function (m, r) { return r.dv > m.dv ? r : m; }), up = rises(way.filter(function (r) { return r.b < on; }), function (r) { return r.y; });
      say(jolt.dv < 0.3, what + 'another speed by ' + jolt.dv.toFixed(2) + ' m a second in one frame, at beat ' + jolt.b.toFixed(1));
      say(up.by < 0.02, what + 'up again by ' + up.by.toFixed(3) + ' m at beat ' + up.when.toFixed(1));
      const late = way.filter(function (r) { return r.b > 32 && r.b < on; }).reduce(function (m, r) { return Math.max(m, r.v * 60 / bpm); }, 0);
      say(late < 1.2, what + 'from the lake on ' + late.toFixed(2) + ' m a beat');
      // the finger: not while we are outside, nor as we come in; whole well before the drop; and out of the breakdown's first look, back at the whole window, if there is any time for it
      const pen = rows.find(function (r) { return r.pen > 0; })!, whole = rows.find(function (r) { return r.pen >= 1; });
      say(pen.b > Math.max(begin, on) + 4, what + 'the finger writes from beat ' + pen.b.toFixed(1) + ' on, ' + (pen.b - on).toFixed(1) + ' after the tease');
      say(!!whole && whole.b < begin + 164 + 0.8 * 32, what + 'the word is whole at beat ' + (whole ? whole.b.toFixed(1) : 'never'));
      const back = rows.filter(function (r) { return r.b > on && r.b < pen.b + 8; }).reduce(function (m, r) { return Math.max(m, r.room); }, 0);
      say(tease < 0 || tease > 112 || back > 9.5, what + 'before it writes we step back to ' + back.toFixed(1));
    }
  } finally { PRIVATE.tease = 0; }
  assert.deepEqual(wrong.slice(0, 40), [], wrong.length + ' wrong');
});

test('Rain Window, the way in: the tease is one track\'s own: on every other shape of track, and by ear, whatever it is, we are in before the build, nobody runs over the land, and the word is whole before the drop', function () {
  const wrong: string[] = [], say = function (ok: boolean, text: string): void { if (!ok) wrong.push(text); };
  try {
    const heard = new Map<string, Row[]>();
    for (const tease of [0, -72, -32, 32, 96]) for (const [intro, groove, calm] of [[32, 32, 64], [32, 48, 96], [32, 128, 32], [16, 48, 64], [16, 128, 32], [16, 0, 96], [64, 64, 16], [32, 0, 96]]) for (const ear of [false, true]) {
      if (ear && intro > 16) continue;                   // (by ear a scene's intro is 16 beats: story.ts)
      const shape = 'an intro of ' + intro + ', a groove of ' + groove + ', a breakdown of ' + calm + by(ear), what = 'the tease at ' + tease + ', ' + shape + ': ', begin = intro + groove;
      PRIVATE.tease = tease;
      const rows = played(track(intro, groove, calm), { ear, bpm: 140, until: begin + calm + 32 }), there = rows.find(function (r) { return r.inn === 1; });
      say(!!there && there.b < begin + (ear ? 10 : Math.max(8.1, calm - 24)), what + 'we are there at beat ' + (there ? (there.b - begin).toFixed(1) : 'never') + ' of the breakdown');
      // (an intro that is all of the way takes the lake in its stride; from there on it is a walk)
      const run = rows.filter(function (r) { return r.b > intro && r.b < begin && r.inn < 1; }).reduce(function (m, r) { return Math.max(m, r.v * 60 / 140); }, 0);
      say(run < 1.3, what + 'in the groove we go ' + run.toFixed(2) + ' m a beat');
      const early = rows.find(function (r) { return r.inn < 0.97 && r.pen > 0; }), last = rows[rows.length - 1];
      say(ear || tease === 0 || !early, what + 'the finger writes at beat ' + (early ? early.b - begin : 0).toFixed(1) + ' of it, and we are ' + (early ? early.inn : 0).toFixed(2) + ' of the way there');
      say(last.pen >= 1, what + 'at the drop ' + last.pen.toFixed(2) + ' of the word is written');
      // by ear nobody knows where the breakdown will begin: there the number changes nothing
      if (!ear) continue;
      if (tease === 0) heard.set(shape, rows);
      else { const as = heard.get(shape)!, off = rows.find(function (r, i) { return Math.abs(r.inn - as[i].inn) > 1e-9 || Math.abs(r.pen - as[i].pen) > 1e-9; }); say(!off, what + 'it goes another way than with none, at beat ' + (off ? off.b.toFixed(1) : '')); }
    }
  } finally { PRIVATE.tease = 0; }
  assert.deepEqual(wrong.slice(0, 40), [], wrong.length + ' wrong');
});

test('Rain Window, the way in: wherever the tease begins, a cue into the groove finds us where the track itself would have', function () {
  try {
    for (const tease of [-72, -56, -48, -32, 0, 32, 96]) {
      PRIVATE.tease = tease;
      const T = track(32, 64, 164), all = played(T, { bpm: 150, until: 96 });
      // (behind the window we may be elsewhere on the groove's slow walk there)
      for (const b of [34, 44, 56, 80]) {
        const cued = played(T, { bpm: 150, from: b, until: b + 0.5 })[0], told = at(all, b);
        assert.ok(Math.hypot(cued.y - told.y, cued.z - told.z) < 0.3 && Math.abs(cued.room - told.room) < (told.inn < 1 ? 0.4 : 1.3), 'the tease at ' + tease + ', beat ' + b + ': ' + cued.y.toFixed(1) + ' m up and ' + cued.z.toFixed(1) + ' m out, and played through ' + told.y.toFixed(1) + ' and ' + told.z.toFixed(1));
      }
    }
  } finally { PRIVATE.tease = 0; }
});

test('Rain Window, the way in: a cue into the groove finds us where the track itself would have; a loop held in it does not turn us back', function () {
  const T = track(32, 64), all = played(T, { bpm: 150, until: 96 });
  for (const b of [34, 44, 56, 68, 80, 90]) {
    const cued = played(T, { bpm: 150, from: b, until: b + 0.5 })[0], told = at(all, b);
    assert.ok(Math.hypot(cued.y - told.y, cued.z - told.z) < 0.15 && Math.abs(cued.room - told.room) < 0.4, 'beat ' + b + ': ' + cued.y.toFixed(1) + ' m up and ' + cued.z.toFixed(1) + ' m out, and played through ' + told.y.toFixed(1) + ' and ' + told.z.toFixed(1));
  }
  for (const loop of [1, 4, 8]) {
    let low = Infinity, back = -Infinity, up = 0, on = 0;
    const p = show(T, { bpm: 150, scene: SCENE, until: 60 }, function () { /* half way over the land */ });
    for (let turn = 0; turn < 6; turn++) p.play('groove', loop, 0, { into: 28 - loop, len: 64, dropAhead: 164 + loop, each: function () {
      const e = PRIVATE.outside.position;
      low = Math.min(low, e.y); back = Math.max(back, e.z); up = Math.max(up, e.y - low); on = Math.max(on, back - e.z);
    } });
    assert.ok(up < 0.02 && on < 0.02, 'a loop of ' + loop + ': up by ' + up.toFixed(3) + ' m, forwards by ' + on.toFixed(3));
  }
  assert.equal(length(track(32, 64)), 240); assert.equal(begins(track(16, 48), 'breakdown'), 64);
});
